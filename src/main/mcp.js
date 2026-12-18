const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { listen } = require('./mcp-server');

function createMcp(app, deps) {
  const { config } = deps;
  let server = null;
  let key = '';
  let quitting = false;
  let pending = Promise.resolve({ enabled: false, failed: false });
  const state = () => ({ enabled: !!server, failed: !server && !!config.getMcpKey() });

  function stop() {
    server?.close();
    server = null;
    key = '';
  }

  function change(enabled, restoring = false, rotate = false) {
    pending = pending.catch(() => {}).then(async () => {
      if (quitting) return state();
      if (!enabled) {
        stop();
        config.setMcpKey(null);
      } else if (!server || rotate) {
        if (rotate && !server) throw new Error('MCP disabled');
        const next = restoring ? config.getMcpKey() : crypto.randomBytes(32).toString('hex');
        if (typeof next !== 'string' || !/^[a-f0-9]{64}$/.test(next)) return state();
        const opened = await listen(next, { ...deps, version: app.getVersion() });
        if (quitting) { opened.close(); return state(); }
        try { if (!restoring) config.setMcpKey(next); }
        catch (err) { opened.close(); throw err; }
        server?.close();
        server = opened;
        key = next;
      }
      return state();
    });
    return pending;
  }

  function clientConfig() {
    if (!server) throw new Error('MCP disabled');
    const source = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'src', 'main', 'mcp-stdio.js')
      : path.join(__dirname, 'mcp-stdio.js');
    // 可攜版與 AppImage 解壓目錄每次會變，使用穩定路徑與外部 Node。
    const temporary = process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE;
    const entry = temporary ? path.join(app.getPath('userData'), 'mcp-stdio.cjs') : source;
    if (temporary) fs.copyFileSync(source, entry);
    return { mcpServers: { relayclient: {
      command: temporary ? 'node' : process.execPath, args: [entry],
      env: { ...(!temporary && { ELECTRON_RUN_AS_NODE: '1' }), RELAY_MCP_KEY: key },
    } } };
  }

  return {
    start: () => change(true, true),
    shutdown() { quitting = true; stop(); },
    registerIpc(ipc) {
      ipc.handle('mcp-state', async () => { await pending.catch(() => {}); return state(); });
      ipc.handle('mcp-enable', (_event, enabled) => {
        if (typeof enabled !== 'boolean') throw new Error('Invalid switch');
        return change(enabled);
      });
      ipc.handle('mcp-config', clientConfig);
      ipc.handle('mcp-rotate', () => change(true, false, true));
      ipc.handle('mcp-activity', () => ({
        ...state(), clients: 0, recent: [], ...server?.activity(),
        tools: require('./mcp-tools').tools.map(t => t.name),
      }));
      ipc.handle('mcp-test', async () => {
        if (!server) return false;
        const { command, args, env } = clientConfig().mcpServers.relayclient;
        const request = JSON.stringify({ jsonrpc:'2.0', id:1, method:'ping' }) + '\n';
        return new Promise(resolve => {
          const child = require('node:child_process').spawn(command, args, {
            cwd: app.isPackaged ? path.dirname(process.execPath) : __dirname,
            env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe','pipe','ignore'],
          });
          const timer = setTimeout(() => finish(false), 6000);
          function finish(ok) { clearTimeout(timer); resolve(ok); child.kill(); }
          child.once('error', () => finish(false));
          child.once('exit', () => { clearTimeout(timer); resolve(false); });
          child.stdin.on('error', () => finish(false));
          let buf = '';
          child.stdout.on('data', chunk => {
            buf += chunk;
            if (buf.includes('\n')) {
              try { const r = JSON.parse(buf); finish(r.id === 1 && !!r.result); }
              catch { finish(false); }
            }
          });
          child.stdin.write(request);
        });
      });
    },
  };
}
module.exports = { createMcp };
