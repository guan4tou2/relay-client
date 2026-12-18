// Test main.js logic that can be tested without full Electron runtime:
// - addLog buffer management
// - stopProxyServers guard logic
// - tray icon SVG generation
//
// We extract testable functions by partially loading main.js with mocked Electron.

// 系統代理換成假的。理由有兩個，都不只是「讓測試好寫」：
//   - 真的打下去會有副作用：Windows 上寫使用者的 HKCU、Linux 上呼叫 gsettings。
//     單元測試不該改執行它的那台機器的設定。
//   - 會變成看主機臉色：CI 的 ubuntu runner 沒有 GNOME schema，
//     真的 gsettings 直接拋 "No such schema"，測試就紅了（實際發生過）。
// adapter 其餘部分保持真的，這裡只換掉會碰到系統狀態的那一塊。
jest.mock('../src/platform', () => {
  const actual = jest.requireActual('../src/platform');
  return {
    ...actual,
    current: {
      ...actual.current,
      systemProxy: {
        get: () => ({ enabled: false, server: '' }),
        enable: jest.fn((port) => ({ enabled: true, server: `127.0.0.1:${port}` })),
        disable: jest.fn(() => ({ enabled: false, server: '' })),
      },
      // 斷線保護的防火牆層：換成假的（真的會在 Windows runner 上呼叫 netsh 改防火牆）
      killSwitchFirewall: {
        ruleName: 'RelayClient-KillSwitch',
        sameName: (a, b) => String(a).toLowerCase() === String(b).toLowerCase(),
        addRule: jest.fn(async () => {}),
        removeAll: jest.fn(async () => {}),
        hasRules: jest.fn(async () => false),
      },
      listProcessesAsync: jest.fn(async () => []),
    },
  };
});

// Mock Electron modules
const mockWebContents = { send: jest.fn() };
const mockWindow = {
  isDestroyed: () => false,
  webContents: mockWebContents,
  loadFile: jest.fn(),
  on: jest.fn(),
  hide: jest.fn(),
  show: jest.fn(),
  focus: jest.fn(),
  minimize: jest.fn(),
  maximize: jest.fn(),
  unmaximize: jest.fn(),
  isMaximized: jest.fn(() => false),
  close: jest.fn()
};

jest.mock('electron', () => ({
  app: {
    whenReady: () => new Promise(() => {}), // never resolves to prevent startup
    on: jest.fn(),
    exit: jest.fn(),
    quit: jest.fn(),
    // 單一實例鎖：測試環境一律視為「拿到鎖」，main.js 才會走正常的初始化路徑
    requestSingleInstanceLock: jest.fn(() => true),
    getPath: jest.fn(() => require('os').tmpdir()),
    getVersion: jest.fn(() => '0.0.0-test'),
  },
  BrowserWindow: jest.fn(() => mockWindow),
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  Tray: jest.fn(() => ({
    setImage: jest.fn(),
    setToolTip: jest.fn(),
    setContextMenu: jest.fn(),
    on: jest.fn()
  })),
  Menu: { buildFromTemplate: jest.fn(() => ({})) },
  nativeImage: { createFromDataURL: jest.fn(() => 'mock-image') }
}));

jest.mock('electron-store', () => {
  const data = new Map();
  data.set('servers', []);
  data.set('activeServerId', null);
  data.set('settings', { httpPort: 10808, socksPort: 10809, autoStart: false, autoConnect: false, minimizeToTray: true });
  return jest.fn(() => ({
    get: (k) => JSON.parse(JSON.stringify(data.get(k))),
    set: (k, v) => data.set(k, JSON.parse(JSON.stringify(v)))
  }));
});

jest.mock('../src/proxy/connect', () => ({
  connectViaProxy: jest.fn(),
  openSocketToProxy: jest.fn()
}));

// Collect IPC handlers registered by main.js
const ipcHandlers = {};
const { ipcMain } = require('electron');
ipcMain.handle.mockImplementation((channel, handler) => {
  ipcHandlers[channel] = handler;
});

// Now load main.js — it registers IPC handlers synchronously
require('../main');

describe('main.js — IPC handler registration', () => {
  test('registers all expected IPC channels', () => {
    const expected = [
      'get-servers', 'add-server', 'update-server', 'delete-server',
      'toggle-system-proxy',
      'test-server', 'get-logs', 'clear-logs', 'open-logs-folder',
      'get-settings', 'update-settings',
      'get-routes', 'save-route', 'route-start', 'route-stop', 'get-route-status',
      'window-minimize', 'window-maximize', 'window-close'
    ];
    for (const ch of expected) {
      expect(ipcHandlers[ch]).toBeDefined();
    }
  });

  // 拿掉的那些：舊的「單一主連線」（start-proxy / stop-proxy / get-proxy-status）
  // 與幾個 renderer 從來沒叫過的。留著只會讓人以為還有一條主連線。
  test('舊的單一主連線相關 channel 已經不存在', () => {
    for (const ch of ['start-proxy', 'stop-proxy', 'get-proxy-status',
                      'get-system-proxy-state', 'save-routes', 'reorder-servers', 'launch-browser']) {
      expect(ipcHandlers[ch]).toBeUndefined();
    }
  });
});

describe('main.js — get-logs / clear-logs', () => {
  test('get-logs returns array', async () => {
    const logs = await ipcHandlers['get-logs']();
    expect(Array.isArray(logs)).toBe(true);
  });

  test('clear-logs empties and returns true', async () => {
    const result = await ipcHandlers['clear-logs']();
    expect(result).toBe(true);
    const logs = await ipcHandlers['get-logs']();
    expect(logs).toHaveLength(0);
  });
});

describe('main.js — test-server', () => {
  test('returns error for unknown server id', async () => {
    const result = await ipcHandlers['test-server'](null, 'bad-id');
    expect(result.success).toBe(false);
    expect(result.error).toContain('not found');
  });

  test('uses connectViaProxy when testTarget is provided', async () => {
    const { connectViaProxy } = require('../src/proxy/connect');
    const server = await ipcHandlers['add-server'](null, { host: '1.2.3.4', port: 1080 });
    connectViaProxy.mockResolvedValue({ destroy: jest.fn() });
    const result = await ipcHandlers['test-server'](null, server.id, { host: '10.0.0.1', port: 80 });
    expect(result.success).toBe(true);
    expect(result.latency).toBeGreaterThanOrEqual(0);
    expect(connectViaProxy).toHaveBeenCalled();
  });
});

describe('main.js — settings IPC', () => {
  test('get-settings returns settings object', async () => {
    const settings = await ipcHandlers['get-settings']();
    expect(settings).toHaveProperty('httpPort');
    expect(settings).toHaveProperty('socksPort');
  });

  test('update-settings persists changes', async () => {
    await ipcHandlers['update-settings'](null, { httpPort: 12345 });
    const settings = await ipcHandlers['get-settings']();
    expect(settings.httpPort).toBe(12345);
  });
});

describe('main.js — server CRUD IPC', () => {
  test('add-server and get-servers round-trip', async () => {
    const server = await ipcHandlers['add-server'](null, { host: 'test.host', port: 2222, name: 'TestSrv' });
    expect(server.id).toBeTruthy();
    expect(server.host).toBe('test.host');

    const servers = await ipcHandlers['get-servers']();
    expect(servers.some(s => s.id === server.id)).toBe(true);
  });

  test('update-server via IPC', async () => {
    const server = await ipcHandlers['add-server'](null, { host: 'old', port: 1 });
    await ipcHandlers['update-server'](null, server.id, { name: 'Updated' });
    const servers = await ipcHandlers['get-servers']();
    const found = servers.find(s => s.id === server.id);
    expect(found.name).toBe('Updated');
  });

  test('delete-server via IPC', async () => {
    const server = await ipcHandlers['add-server'](null, { host: 'del', port: 1 });
    const before = (await ipcHandlers['get-servers']()).length;
    await ipcHandlers['delete-server'](null, server.id);
    const after = (await ipcHandlers['get-servers']()).length;
    expect(after).toBe(before - 1);
  });
});

// 系統代理指向哪個埠，是「會不會整台機器上不了網」等級的事。
// 以前系統匣寫死 settings.httpPort（舊主連線的 10808），主視窗卻用當下路由的埠，
// 兩邊定義不一樣 —— 從系統匣按下去就把機器指到一個沒人在聽的埠。
describe('main.js — toggle-system-proxy 的埠來源', () => {
  test('沒有路由在跑時不動手，而且明講原因', async () => {
    const r = await ipcHandlers['toggle-system-proxy'](null, true);
    expect(r.systemProxyEnabled).toBe(false);
    expect(r.error).toBeTruthy();
  });

  test('關閉不需要路由在跑（殘留的設定一定要關得掉）', async () => {
    const r = await ipcHandlers['toggle-system-proxy'](null, false);
    expect(r.systemProxyEnabled).toBe(false);
  });
});

describe('main.js — save-route / delete-route 的路由 id 防護', () => {
  const fs = require('fs');

  test('save-route 擋掉 id 是 `..` 的路由', async () => {
    expect(() => ipcHandlers['save-route'](null, { id: '..', localPort: 10808, kind: 'socks5', hops: [] })).toThrow(/id/);
  });

  test('save-route 擋掉不合法的埠', async () => {
    expect(() => ipcHandlers['save-route'](null, { id: 'r-x', localPort: 99999, kind: 'socks5', hops: [] })).toThrow();
  });

  test('delete-route 對不合法的 id 絕不呼叫非同步 rm', async () => {
    const rm = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);
    const ex = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    try {
      await ipcHandlers['delete-route'](null, '..', {});
      expect(rm).not.toHaveBeenCalled();
    } finally { rm.mockRestore(); ex.mockRestore(); }
  });

  test('delete-route 對合法的 id 只刪 browser-profiles 底下那一層', async () => {
    const path = require('path');
    const rm = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);
    const ex = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    try {
      await ipcHandlers['delete-route'](null, 'r-123', {});
      expect(rm).toHaveBeenCalledTimes(1);
      const target = rm.mock.calls[0][0];
      expect(path.basename(path.dirname(target))).toBe('browser-profiles');
      expect(path.basename(target)).toBe('r-123');
    } finally { rm.mockRestore(); ex.mockRestore(); }
  });
});

describe('main.js — toggle-system-proxy 不信任 renderer 傳來的埠', () => {
  test('帶一個不是路由的埠（或注入字串）也不會寫進系統設定', async () => {
    const { systemProxy } = require('../src/platform').current;
    systemProxy.enable.mockClear();
    const r = await ipcHandlers['toggle-system-proxy'](null, true, '1" & calc & "');
    expect(systemProxy.enable).not.toHaveBeenCalled();
    expect(r.error).toBeTruthy();
  });
});

// SingBoxEngine 在 main.js 裡是單例：第一次 setupEngine() 掛上的事件處理器要記下來給之後的測試用。
// 照常註冊（呼叫原本的 on），只是順便抄一份。
const engineHandlers = {};
{
  const SingBoxEngine = require('../src/engine/singbox');
  const realOn = SingBoxEngine.prototype.on;
  jest.spyOn(SingBoxEngine.prototype, 'on').mockImplementation(function (ev, fn) { engineHandlers[ev] = fn; return realOn.call(this, ev, fn); });
}

// 斷線保護觸發後使用者按「停止」：以前 engine-stop 不清重試計時器，
// 4 秒內計時器看到 tripped 還是 true，就違背使用者的意思把引擎重新拉起來。
describe('main.js — engine-stop 會解除斷線保護與重試計時器', () => {
  test('觸發 → 停止 → tripped 歸零，而且計時器到期也不會再 start', async () => {
    jest.useFakeTimers();
    const SingBoxEngine = require('../src/engine/singbox');
    const handlers = engineHandlers;
    const startBlock = jest.spyOn(SingBoxEngine.prototype, 'startBlock').mockResolvedValue({ ok: true });
    const start = jest.spyOn(SingBoxEngine.prototype, 'start').mockResolvedValue({ ok: true });
    const stop = jest.spyOn(SingBoxEngine.prototype, 'stop').mockResolvedValue({ ok: true });
    try {
      await ipcHandlers['update-settings'](null, { killSwitch: true, killSwitchAutoReconnect: true });
      ipcHandlers['get-engine-status']();          // setupEngine() → 掛上 exit handler
      expect(typeof handlers.exit).toBe('function');
      handlers.exit(1);
      await Promise.resolve(); await Promise.resolve();
      expect((await ipcHandlers['get-killswitch']()).tripped).toBe(true);

      await ipcHandlers['engine-stop']();
      expect((await ipcHandlers['get-killswitch']()).tripped).toBe(false);

      start.mockClear();
      await jest.advanceTimersByTimeAsync(10000);
      expect(start).not.toHaveBeenCalled();
    } finally {
      startBlock.mockRestore(); start.mockRestore(); stop.mockRestore();
      await ipcHandlers['update-settings'](null, { killSwitch: false });
      jest.useRealTimers();
    }
  });
});

describe('main.js — 斷線保護重連失敗要回到封鎖模式', () => {
  test('自動重連 start 失敗 → 再次 startBlock，blocking 仍為 true', async () => {
    jest.useFakeTimers();
    const SingBoxEngine = require('../src/engine/singbox');
    const handlers = engineHandlers;
    const startBlock = jest.spyOn(SingBoxEngine.prototype, 'startBlock').mockResolvedValue({ ok: true });
    const start = jest.spyOn(SingBoxEngine.prototype, 'start').mockResolvedValue({ ok: false, error: 'boom' });
    const stop = jest.spyOn(SingBoxEngine.prototype, 'stop').mockResolvedValue({ ok: true });
    try {
      await ipcHandlers['update-settings'](null, { killSwitch: true, killSwitchAutoReconnect: true });
      ipcHandlers['get-engine-status']();
      handlers.exit(1);
      await Promise.resolve(); await Promise.resolve();
      expect(startBlock).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(4100);   // 第一次自動重連
      expect(start).toHaveBeenCalled();
      expect(startBlock).toHaveBeenCalledTimes(2); // 失敗後回封鎖模式
      const ks = await ipcHandlers['get-killswitch']();
      expect(ks.tripped).toBe(true);
      expect(ks.blocking).toBe(true);
      await ipcHandlers['engine-stop']();
    } finally {
      startBlock.mockRestore(); start.mockRestore(); stop.mockRestore();
      await ipcHandlers['update-settings'](null, { killSwitch: false });
      jest.useRealTimers();
    }
  });
});

describe('main.js — 啟動途中按停止', () => {
  test('engine-start 還在帶路由時按了停止，之後不會再呼叫 engine.start', async () => {
    const SingBoxEngine = require('../src/engine/singbox');
    const start = jest.spyOn(SingBoxEngine.prototype, 'start').mockResolvedValue({ ok: true });
    try {
      const p = ipcHandlers['engine-start']();
      await ipcHandlers['engine-stop']();
      const r = await p;
      expect(r.cancelled).toBe(true);
      expect(start).not.toHaveBeenCalled();
    } finally { start.mockRestore(); }
  });
});


// issue #3：引擎在跑、斷線保護開著時預先布防；使用者停止時解除；觸發中不能拆（那時規則正在擋）
describe('main.js — 斷線保護的防火牆層', () => {
  const SingBoxEngine = require('../src/engine/singbox');
  const { current } = require('../src/platform');
  const fw = current.killSwitchFirewall;
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };
  let start, stop, startBlock;
  beforeEach(async () => {
    fw.addRule.mockClear(); fw.removeAll.mockClear();
    start = jest.spyOn(SingBoxEngine.prototype, 'start').mockImplementation(async function () { this.state = 'running'; this._blocking = false; return { ok: true }; });
    stop = jest.spyOn(SingBoxEngine.prototype, 'stop').mockImplementation(async function () { this._gen = (this._gen || 0) + 1; this.state = 'off'; return { ok: true }; });
    startBlock = jest.spyOn(SingBoxEngine.prototype, 'startBlock').mockImplementation(async function () { this.state = 'running'; this._blocking = true; return { ok: true }; });
    await ipcHandlers['save-split'](null, { mode: 'rule', rules: [{ id: 'k1', on: true, target: 'r-x', when: { app: { match: 'path', value: 'C:\\Apps\\tg.exe' } } }] });
    await ipcHandlers['update-settings'](null, { killSwitch: true, killSwitchScope: 'all', killSwitchAutoReconnect: false });
    await flush();
  });
  afterEach(async () => {
    await ipcHandlers['engine-stop']();
    await ipcHandlers['update-settings'](null, { killSwitch: false });
    await flush();
    start.mockRestore(); stop.mockRestore(); startBlock.mockRestore();
  });

  test('引擎啟動成功 → 對受保護程式加防火牆規則；使用者停止 → 全部移除', async () => {
    const r = await ipcHandlers['engine-start']();
    expect(r.ok).toBe(true);
    await flush();
    expect(fw.addRule).toHaveBeenCalledWith('C:\\Apps\\tg.exe');
    fw.removeAll.mockClear();
    await ipcHandlers['engine-stop']();
    await flush();
    expect(fw.removeAll).toHaveBeenCalled();
  });

  test('引擎異常中止（觸發斷線保護）時不會拆掉規則', async () => {
    await ipcHandlers['engine-start']();
    await flush();
    fw.removeAll.mockClear();
    engineHandlers.exit(1);            // sing-box 當掉
    await flush();
    expect((await ipcHandlers['get-killswitch']()).tripped).toBe(true);
    // 觸發期間改設定也不能動到規則
    await ipcHandlers['update-settings'](null, { killSwitchScope: 'apps', killSwitchApps: ['x.exe'] });
    await flush();
    expect(fw.removeAll).not.toHaveBeenCalled();
  });

  test('斷線保護關掉 → 解除', async () => {
    await ipcHandlers['engine-start']();
    await flush();
    fw.removeAll.mockClear();
    await ipcHandlers['update-settings'](null, { killSwitch: false });
    await flush();
    expect(fw.removeAll).toHaveBeenCalled();
  });
});


describe('路由與系統狀態同步', () => {
  test('初始查詢與推送使用相同的代理欄位', async () => {
    await ipcHandlers['toggle-system-proxy'](null, false);
    expect(ipcHandlers['get-system-proxy']()).toMatchObject({ enabled: false, routeId: null, targetPort: null });
  });
  test('無法切換到已停止的指定路由時不會改選另一條', async () => {
    const routes = require('../src/main/routes');
    const running = jest.spyOn(routes, 'runningRoutes').mockReturnValue([{ id: 'test-a', localPort: 19001 }]);
    try {
      const result = await ipcHandlers['toggle-system-proxy'](null, true, 19001);
      expect(result).toMatchObject({ enabled: true, routeId: 'test-a', targetPort: 19001 });
      const rejected = await ipcHandlers['toggle-system-proxy'](null, true, 19002);
      expect(rejected.error).toBeTruthy();
      expect(rejected.targetPort).toBe(19001);
    } finally { running.mockRestore(); await ipcHandlers['toggle-system-proxy'](null, false); }
  });
  test('編輯時保留自動啟動偏好並拒絕重複埠', () => {
    const config = require('../src/store/config');
    const before = config.getRoutes();
    try {
      const item = { id: 'pref-1', localPort: 19003, kind: 'http', hops: ['s'], autoStart: false };
      const saved = ipcHandlers['save-route'](null, item);
      expect(saved.find(r => r.id === item.id).autoStart).toBe(false);
      expect(() => ipcHandlers['save-route'](null, { ...item, id: 'pref-2' })).toThrow(/端口/);
    } finally { config.setRoutes(before); }
  });
  test.each([{ globalTarget: 'keep' }, { defaultTarget: 'keep' }, { rules: [{ target: 'keep', on: false }] }])(
    '刪除前會檢查所有分流引用 %j', async patch => {
      const config = require('../src/store/config');
      const before = config.getSplit();
      try {
        config.saveSplit(patch);
        await expect(ipcHandlers['delete-route'](null, 'keep', { keepProfile: true })).rejects.toThrow(/移轉/);
      } finally { config.saveSplit(before); }
    });
});


test('移轉引用後一次更新路由、規則與下載偏好', async () => {
  const config = require('../src/store/config');
  const before = config.getSettings();
  try {
    config.updateSettings({ routes: [{id:'old'},{id:'new'}], rulesetDetourRouteId:'old',
      split:{ schema:2, mode:'rule', defaultTarget:'old', rules:[{id:'demo',target:'old',on:false}] } });
    const saved = await ipcHandlers['delete-route'](null, 'old', { replacement:'new',keepProfile:true });
    expect(saved.routes).toEqual([{id:'new'}]);
    expect(saved.split.rules[0].target).toBe('new');
    expect(saved.split.defaultTarget).toBe('new');
    expect(saved.detour).toBe('new');
  } finally { config.updateSettings(before); }
});

test('紀錄保留期限只移除已過期且可辨識時間的紀錄', () => {
  const { pruneLogText } = require('../src/main/log');
  expect(pruneLogText('2026-01-01T00:00:00.000Z old\nunknown\n2026-12-01T00:00:00.000Z new\n', Date.parse('2026-10-01')))
    .toBe('unknown\n2026-12-01T00:00:00.000Z new\n');
});
