// 獨立 stdio 入口，只依賴 Node 內建模組。stdout 專供 MCP 使用。
const net = require('node:net');
const crypto = require('node:crypto');
const key = process.env.RELAY_MCP_KEY || '';
const id = 'relay-mcp-' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
const sign = value => crypto.createHmac('sha256', key).update(value).digest('hex');
const nonce = crypto.randomBytes(32).toString('hex');
const socket = net.connect(process.platform === 'win32' ? '\\\\.\\pipe\\' + id : '\0' + id);
function fail() {
  process.stderr.write('RelayClient MCP unavailable. Check the app and MCP settings.\n');
  process.exit(1);
}
socket.on('error', fail);
socket.on('close', () => process.stdin.destroy());
socket.setTimeout(5000, fail);
let challenge = '';
let pending = '';
function handshake(chunk) {
  pending += chunk.toString('ascii');
  if (pending.length > 65) return fail();
  if (!pending.endsWith('\n')) return;
  const line = pending.trim();
  pending = '';
  if (!challenge) {
    if (!/^[a-f0-9]{64}$/.test(line)) return fail();
    challenge = line;
    socket.write(nonce + ' ' + sign('client' + challenge + nonce) + '\n');
    return;
  }
  if (line !== sign('server' + challenge + nonce)) return fail();
  socket.off('data', handshake);
  socket.setTimeout(0);
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
}
socket.on('data', handshake);
