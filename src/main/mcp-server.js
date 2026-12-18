const net = require('node:net');
const crypto = require('node:crypto');
const { tools, validArgs, query } = require('./mcp-tools');

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function session(deps) {
  let initialized = false;
  return async line => {
    let req;
    const error = (code, message, id = null) => ({ jsonrpc: '2.0', id, error: { code, message } });
    try { req = JSON.parse(line); } catch { return error(-32700, 'Parse error'); }
    if (req?.jsonrpc !== '2.0' || typeof req.method !== 'string') return error(-32600, 'Invalid request');
    const { id, method, params = {} } = req;
    if (id === undefined) return;
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(-32600, 'Invalid id');
    const ok = result => ({ jsonrpc: '2.0', id, result });
    if (method === 'ping') return ok({});
    if (method === 'initialize') {
      if (initialized || typeof params?.protocolVersion !== 'string') return error(-32602, 'Invalid initialization', id);
      initialized = true;
      return ok({
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {} }, serverInfo: { name: 'RelayClient', version: deps.version },
      });
    }
    if (!initialized) return error(-32002, 'Not initialized', id);
    if (method === 'tools/list') return ok({ tools });
    if (method !== 'tools/call') return error(-32601, 'Method not found', id);
    const name = params?.name;
    const args = params?.arguments === undefined ? {} : params.arguments;
    if (!tools.some(t => t.name === name) || !validArgs(name, args)) return error(-32602, 'Invalid tool or arguments', id);
    try {
      const data = await query(name, args, deps);
      deps.record?.(name, true);
      return ok({ content: [{ type: 'text', text: JSON.stringify(data) }] });
    } catch {
      deps.record?.(name, false);
      return ok({ isError: true, content: [{ type: 'text', text: 'Query failed' }] });
    }
  };
}

// 每條連線先做雙向驗證，再逐行處理 stdio JSON-RPC。限制輸入與並行數。
async function serve(socket, key, deps) {
  const dispatch = session(deps);
  const challenge = crypto.randomBytes(32).toString('hex');
  const sign = value => crypto.createHmac('sha256', key).update(value).digest('hex');
  socket.setTimeout(5000, () => socket.destroy());
  socket.write(challenge + '\n');
  socket.setEncoding('utf8');
  let authorized = false;
  let pending = '';
  for await (const chunk of socket) {
    pending += chunk;
    let end;
    while ((end = pending.indexOf('\n')) >= 0) {
      if (end > 65536 || socket.destroyed) return;
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      if (!authorized) {
        const [nonce, proof] = line.split(' ');
        if (!/^[a-f0-9]{64}$/.test(nonce) || proof !== sign('client' + challenge + nonce)) return;
        socket.write(sign('server' + challenge + nonce) + '\n');
        socket.setTimeout(0);
        deps.connected?.(socket);
        authorized = true;
        continue;
      }
      const response = await dispatch(line);
      if (response && !socket.destroyed) {
        await new Promise(resolve => socket.write(JSON.stringify(response) + '\n', resolve));
      }
    }
    if (pending.length > 65536) return;
  }
}

function listen(key, deps) {
  const id = 'relay-mcp-' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : '\0' + id;
  const sockets = new Set();
  const clients = new Set();
  const recent = [];
  deps = { ...deps, connected(socket) {
    clients.add(socket);
    socket.once('close', () => clients.delete(socket));
  }, record(name, ok) {
    recent.unshift({ name, ok, at: Date.now() });
    if (recent.length > 30) recent.pop();
  } };
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    serve(socket, key, deps).catch(() => {}).finally(() => socket.destroy());
  });
  server.maxConnections = 8;
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(endpoint, () => resolve({
      id,
      activity: () => ({ clients: clients.size, recent: recent.slice() }),
      close() {
        server.close();
        for (const socket of sockets) socket.destroy();
      },
    }));
  });
}
module.exports = { listen, session };
