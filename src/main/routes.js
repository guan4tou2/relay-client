// 多端口路由：每個本地埠 → 各自的上游代理或多跳串鏈。
const fs = require('fs');
const net = require('net');
const path = require('path');
const electron = require('electron');
const { dialog } = electron;
const config = require('../store/config');
const RouteManager = require('../proxy/route-manager');   // SocksRelay / HttpBridge 由它持有，這裡不直接碰
const RemoteRouteManager = require('../proxy/remote-route-manager');
const { state, send } = require('./state');
const { addLog } = require('./log');
const systemProxy = require('./system-proxy');
const win = require('./window');
const launcher = require('./launcher');

let routeManager = null;
const traffic = new Map();
module.exports.getTraffic = id => traffic.get(id);
const getRouteManager = () => routeManager;
// 正在跑的路由（系統代理、系統匣都依它判斷）
const runningRoutes = () => (routeManager ? routeManager.status().filter(r => r.running) : []);

// 檢查本地埠是否可用（能綁定 = 空的）
function checkPortFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => tester.close(() => resolve(true)));
    tester.listen(port, '127.0.0.1');
  });
}

// 彈出原生告警視窗（埠衝突）
function showPortConflictDialog(detail) {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    dialog.showMessageBox(state.mainWindow, {
      type: 'warning',
      title: '連接埠衝突',
      message: '偵測到本地連接埠衝突，已阻擋連線',
      detail,
      buttons: ['確定'],
      defaultId: 0,
      noLink: true
    });
  }
}

function serverToProxy(s) {
  if (!s) return null;
  return {
    host: s.host, port: s.port, type: s.type || 'socks5',
    username: s.username || undefined, password: s.password || undefined,
    tlsInsecure: !!s.tlsInsecure,
  };
}

// route.hops 存的是 serverId；解析成 relay 需要的 proxy 物件陣列
function resolveRoute(route) {
  const hops = (route.hops || []).map(id => serverToProxy(config.getServer(id))).filter(Boolean);
  return {
    id: route.id, localPort: route.localPort, kind: route.kind || 'socks5',
    hops, enabled: route.enabled !== false
  };
}

// 轉送跑在獨立的 utilityProcess（src/proxy/relay-host.js），不跟介面搶主行程的事件迴圈。
// 沒有 utilityProcess 的環境（單元測試）或設了 RELAY_IN_PROCESS=1（除錯用）就留在主行程。
function createRouteManager() {
  const { utilityProcess } = electron;
  if (!utilityProcess || process.env.RELAY_IN_PROCESS === '1') return new RouteManager();
  const rm = new RemoteRouteManager({
    spawn: () => utilityProcess.fork(path.join(__dirname, '..', 'proxy', 'relay-host.js'), [], { serviceName: 'RelayClient relays' }),
    fallback: () => new RouteManager(),   // 行程起不來就留在主行程轉送，不要讓所有路由都不能用
  });
  // 中繼行程當掉又重開（或放棄重開）之後，系統代理可能指著已經不在的埠
  rm.on('settled', () => { systemProxy.reconcileSystemProxy(); sendRouteStatus(); });
  return rm;
}

// Keep only the latest cumulative counters per route in a short IPC window.
const pendingStats = new Map();
let statsFlush;
function queueStats(routeId, stats) {
  traffic.set(routeId, stats);
  pendingStats.set(routeId, { routeId, ...stats });
  if (statsFlush) return;
  statsFlush = setTimeout(() => {
    statsFlush = null;
    if (pendingStats.size) send('route-stats', [...pendingStats.values()]);
    pendingStats.clear();
  }, 40);
  statsFlush.unref();
}

function setupRouteManager() {
  if (routeManager) return;
  routeManager = createRouteManager();
  require('./usage').attach(routeManager);
  routeManager.on('log', (routeId, level, msg, detail) => addLog(level, `route:${routeId}`, msg, detail));
  routeManager.on('error', (routeId, err) => addLog('error', `route:${routeId}`, err.message));
  routeManager.on('stats', queueStats);
  routeManager.on('started', id => { traffic.delete(id); sendRouteStatus(); });
  routeManager.on('stopped', id => { traffic.delete(id); pendingStats.delete(id); sendRouteStatus(); });
}

// 結束 app 時：先把路由都停掉（socket 收乾淨），再收掉中繼行程
async function disposeRouteManager() {
  if (!routeManager) return;
  try { await routeManager.stopAll(); } finally { if (routeManager.dispose) routeManager.dispose(); }
}

async function applyRoutes() {
  setupRouteManager();
  await routeManager.stopAll(); // 乾淨重來，便於重新做埠衝突檢查

  const enabled = config.getRoutes().filter(r => r.enabled !== false && r.autoStart !== false);

  // 先解析路由並剔除無跳點者（不算衝突，僅記錄）
  const resolved = [];
  for (const def of enabled) {
    const r = resolveRoute(def);
    r._name = def.label || r.id;
    if (r.hops.length === 0) { addLog('warn', `route:${r.id}`, 'no valid hops (server missing)'); continue; }
    resolved.push(r);
  }

  // 純邏輯偵測「路由間埠重複」（已抽成可測試的 RouteManager.detectPortConflicts）。
  // 第二個參數是「主連線占用的埠」——舊的單一主連線拿掉之後就沒有那種東西了，
  // 但函式簽名保留（有單元測試守著 primary 那條分支，將來要再加保留埠也用得上）。
  const { clear, conflicts: portConflicts } = RouteManager.detectPortConflicts(resolved, []);
  const nameOf = id => { const r = resolved.find(x => x.id === id); return r ? r._name : id; };
  const conflicts = portConflicts.map(c => c.reason === 'primary'
    ? `• ${nameOf(c.id)}：埠 ${c.port} 已被保留`
    : `• ${nameOf(c.id)}：埠 ${c.port} 與路由「${nameOf(c.with)}」重複`);

  const started = [];
  // 通過純邏輯檢查者，再做「外部程式占用」的 I/O 檢查與實際啟動
  for (const r of clear) {
    if (!(await checkPortFree(r.localPort))) { conflicts.push(`• ${r._name}：埠 ${r.localPort} 已被其他程式占用`); continue; }
    try {
      await routeManager.start(r);
      started.push(r.id);
    } catch (e) {
      conflicts.push(`• ${r._name}：埠 ${r.localPort} 啟動失敗（${e.message}）`);
    }
  }

  if (conflicts.length) {
    addLog('warn', 'route', `${conflicts.length} route(s) blocked by port conflict`);
    showPortConflictDialog('以下路由因連接埠衝突未啟動：\n\n' + conflicts.join('\n'));
  }
  sendRouteStatus();
  return { started, conflicts };
}

function sendRouteStatus() {
  send('route-status', routeManager ? routeManager.status() : []);
  // 系統匣的「路由執行中」與「啟用系統代理」是依路由狀態算的；只在切換代理時重建的話，
  // 開機後路由非同步起來，選單會一直停在「沒有路由在跑」、代理選項也一直是灰的。
  win.updateTrayMenu();
}

// 分流引擎需要它引用的路由是「活的」（本地端口在聽），否則 TUN 會把流量送往死掉的埠。
// 啟動引擎前先把 split 規則會用到的路由帶起來（與「啟動時自動套用路由」launch 開關無關）。
async function ensureSplitRoutesStarted() {
  setupRouteManager();
  const split = config.getSplit();
  // 規則模式要帶起規則表與預設走向用到的路由；全域模式只需要那一條
  const wanted = new Set((split.mode === 'global'
    ? [split.globalTarget]
    : split.mode === 'direct'
    ? []
    : [split.defaultTarget, ...split.rules.filter(r => r.on !== false).map(r => r.target)]
  ).filter(t => t && t !== 'direct' && t !== 'block'));
  for (const rid of wanted) {
    const def = config.getRoutes().find(r => r.id === rid);
    if (def && def.enabled !== false && !routeManager.isRunning(rid)) {
      const rr = resolveRoute(def);
      if (rr.hops.length && await checkPortFree(rr.localPort)) { try { await routeManager.start(rr); } catch (e) {} }
    }
  }
  sendRouteStatus();
}

function registerIpc(ipcMain) {
  require('./operations').register(ipcMain, { config, runningRoutes, checkPortFree, resolveRoute, getRouteManager, getTraffic:module.exports.getTraffic });
  ipcMain.handle('get-routes', () => config.getRoutes());
  ipcMain.handle('get-route-status', () => (routeManager ? routeManager.status() : []));

  // 啟動單一路由（runtime）；衝突時回傳 {ok:false, conflict:{title,body}} 讓 renderer 顯示 in-app alert
  ipcMain.handle('route-start', async (_e, id) => {
    setupRouteManager();
    const def = config.getRoutes().find(r => r.id === id);
    if (!def) return { ok: false, error: 'route not found' };
    if (def.enabled === false) return { ok: false, error: '請先在編輯路由中啟用此路由' };
    const r = resolveRoute(def);
    if (r.hops.length === 0) {
      return { ok: false, conflict: { kind: 'nohop', title: '路由缺少跳點', body: `「${def.label || id}」沒有任何上游跳點，無法建立連線。請至少加入一個伺服器作為出口。` } };
    }
    const hitInternal = routeManager.status().find(s => s.id !== id && s.localPort === r.localPort);
    if (hitInternal) {
      const other = config.getRoutes().find(x => x.id === hitInternal.id);
      return { ok: false, conflict: { kind: 'conflict', title: '本地端口衝突', body: `端口 ${r.localPort} 已被路由「${(other && other.label) || hitInternal.id}」占用。同一個端口無法同時服務兩條路由，請改用其他端口或先停止該路由。` } };
    }
    if (!routeManager.isRunning(id) && !(await checkPortFree(r.localPort))) {
      return { ok: false, conflict: { kind: 'conflict', title: '本地端口衝突', body: `端口 ${r.localPort} 已被其他程式占用，無法啟動。請改用其他端口，或關閉占用該埠的程式。` } };
    }
    try {
      await routeManager.start(r);
      addLog('info', `route:${id}`, `route started`, `127.0.0.1:${r.localPort} · ${r.hops.length} hop(s)`);
      sendRouteStatus();
      return { ok: true, status: routeManager.status() };
    } catch (e) {
      return { ok: false, conflict: { kind: 'conflict', title: '啟動失敗', body: `端口 ${r.localPort}：${e.message}` } };
    } finally { systemProxy.reconcileSystemProxy(); }
  });

  ipcMain.handle('route-stop', async (_e, id) => {
    if (routeManager) await routeManager.stop(id);
    systemProxy.reconcileSystemProxy();
    sendRouteStatus();
    return { ok: true, status: routeManager ? routeManager.status() : [] };
  });

  // 新增/更新單一路由（只 persist，不自動啟動；由 renderer 決定啟停）
  ipcMain.handle('save-route', (_e, input) => {
    const route = RouteManager.normalizeRouteDef(input);
    const routes = config.getRoutes();
    if (routes.some(r => r.id !== route.id && Number(r.localPort) === route.localPort)) throw new Error('本地端口已被其他路由使用');
    const i = routes.findIndex(r => r.id === route.id);
    if (i >= 0) routes[i] = route; else routes.push(route);
    config.setRoutes(routes);
    return routes;
  });

  ipcMain.handle('delete-route', async (_e, id, opts) => {
    const checkReferences = () => {
      const sp = config.getSplit(), settings = config.getSettings();
      const detour = settings.rulesetDetourRouteId === id;
      const referenced = sp.rules.some(r => r.target === id) || sp.defaultTarget === id || (sp.globalTarget === id && (sp.mode === 'global' || !opts?.clearInactiveGlobal));
      const replacement = opts?.replacement;
      if ((referenced || detour) && (!replacement || replacement === id ||
          !config.getRoutes().some(r => r.id === replacement && r.enabled !== false)))
        throw new Error('請先移轉分流規則、預設及全域走向');
      if (launcher.setupLauncher().list().some(i => i.routeId === id)) throw new Error('請先關閉使用此路由的瀏覽器實例');
      return { sp, replacement, detour, referenced };
    };
    checkReferences();
    if (routeManager) await routeManager.stop(id);
    systemProxy.reconcileSystemProxy();
    const { sp, replacement, referenced, detour } = checkReferences();
    const moved = referenced || sp.globalTarget === id;
    const split = moved ? { ...sp,
      rules: sp.rules.map(r => r.target === id ? { ...r, target: replacement } : r),
      defaultTarget: sp.defaultTarget === id ? replacement : sp.defaultTarget,
      globalTarget: sp.globalTarget === id ? (sp.mode === 'global' ? replacement : null) : sp.globalTarget
    } : sp;
    // One store commit for the route, rule targets and download preference.
    config.updateSettings({ routes: config.getRoutes().filter(r => r.id !== id),
      ...(moved ? { split } : {}), ...(detour ? { rulesetDetourRouteId: replacement } : {}) });
    const result = { routes: config.getRoutes(), split, detour: config.getSettings().rulesetDetourRouteId };
    if (referenced) {
      try {
        const outcome = await require('./engine').reloadEngineIfRunning();
        if (outcome && !outcome.ok) throw new Error(outcome.error || '引擎未套用');
      } catch (e) {
        sendRouteStatus();
        return { ...result, engineError: e.message, warning: '已移轉設定，分流未套用，已保留瀏覽器資料' };
      }
    }
    // 這條路由的瀏覽器 profile（cookie / 登入狀態）。MERGE §4：要問過才能刪，
    // 不問就刪等於連帶把使用者在那個視窗裡的登入狀態一起清掉。
    if (opts && opts.keepProfile) { sendRouteStatus(); return result; }
    try {
      if (!RouteManager.isValidRouteId(id)) throw new Error(`路由 id 不合法，不清除 profile：${String(id).slice(0, 80)}`);
      const dir = launcher.setupLauncher().profileDir(id);
      if (fs.existsSync(dir)) { await fs.promises.rm(dir, { recursive: true, force: true }); addLog('info', 'launch', `已清除路由 ${id} 的瀏覽器 profile`); }
    } catch (e) {
      addLog('warn', 'launch', e.message);
      sendRouteStatus();
      return { ...result, warning: '路由已刪除，瀏覽器資料清除失敗。請關閉相關視窗後檢查資料夾。' };
    }
    sendRouteStatus();
    return result;
  });
}

// 逐一掛在 module.exports 上、不重設它：模組之間互相 require（例如 engine ↔ killswitch），
// 重設的話先載入的那一方會拿到空物件。這種寫法 TypeScript（npm run typecheck）也推得出型別。
module.exports.serverToProxy = serverToProxy;
module.exports.resolveRoute = resolveRoute;
module.exports.setupRouteManager = setupRouteManager;
module.exports.getRouteManager = getRouteManager;
module.exports.disposeRouteManager = disposeRouteManager;
module.exports.runningRoutes = runningRoutes;
module.exports.applyRoutes = applyRoutes;
module.exports.sendRouteStatus = sendRouteStatus;
module.exports.checkPortFree = checkPortFree;
module.exports.ensureSplitRoutesStarted = ensureSplitRoutesStarted;
module.exports.registerIpc = registerIpc;
