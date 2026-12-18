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

  function change(enabled, restoring = false) {
    pending = pending.catch(() => {}).then(async () => {
      if (quitting) return state();
      if (!enabled) {
        stop();
        config.setMcpKey(null);
      } else if (!server) {
        const next = restoring ? config.getMcpKey() : crypto.randomBytes(32).toString('hex');
        if (typeof next !== 'string' || !/^[a-f0-9]{64}$/.test(next)) return state();
        const opened = await listen(next, { ...deps, version: app.getVersion() });
        if (quitting) { opened.close(); return state(); }
        try { if (!restoring) config.setMcpKey(next); }
        catch (err) { opened.close(); throw err; }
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
    },
  };
}
module.exports = { createMcp };
