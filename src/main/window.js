// 主視窗與系統匣。
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Tray, Menu, nativeImage } = require('electron');
const config = require('../store/config');
const { fitBounds } = require('./window-layout');
const { state } = require('./state');
const systemProxy = require('./system-proxy');

const ROOT = path.join(__dirname, '..', '..');   // app 根目錄（assets/、preload.js 在這層）

let normalWindow, dirty = false;
function workAreas() {
  const { screen } = require('electron');
  const primary = screen.getPrimaryDisplay();
  return [primary.workArea, ...screen.getAllDisplays().filter(d=>d.id!==primary.id).map(d=>d.workArea)];
}
function fitWindow(win) {
  if (win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
  const b = win.getBounds(), areas = workAreas();
  // Preserve deliberate positioning across monitors if the title bar is reachable.
  if (areas.some(a=>b.y>=a.y && b.y+b.height<=a.y+a.height && b.width<=a.width &&
    b.x+b.width<=a.x+a.width && b.x+b.width>=a.x+160)) return;
  const next = fitBounds(b,areas,!!normalWindow);
  win.setMinimumSize(Math.min(800,next.width),Math.min(550,next.height));
  win.setBounds(next);
}
function allowExit() {
  if (!dirty || !state.mainWindow || state.mainWindow.isDestroyed()) return true;
  showMainWindow();
  const result = require('electron').dialog.showMessageBoxSync(state.mainWindow, {
    type:'warning', message:'尚有未儲存的修改，確定離開？',
    buttons:['繼續編輯','捨棄並離開'], defaultId:0, cancelId:0
  });
  if (result === 1) { dirty = false; state.health?.clearDraft(); }
  return !dirty;
}
module.exports.allowExit = allowExit;

function createWindow() {
  normalWindow = null;
  dirty = false;
  const { screen } = require('electron');
  const boundsFile = path.join(app.getPath('userData'), 'window.json');
  let saved;
  try { saved = JSON.parse(fs.readFileSync(boundsFile,'utf8')); } catch {}
  const bounds = fitBounds(saved,workAreas());
  state.mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: Math.min(800,bounds.width),
    minHeight: Math.min(550,bounds.height),
    frame: false,
    backgroundColor: '#f2f2f7',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true // preload 僅用 contextBridge/ipcRenderer，可在 sandbox 下運作
    }
  });

  const window = state.mainWindow;
  state.health?.attach(window);
  let saveTimer, displayTimer, pending;
  const flush = () => {
    clearTimeout(saveTimer);
    if (!pending) return;
    try { require('../store/durable').atomicWrite(boundsFile,JSON.stringify(pending)); } catch {}
    pending = null;
  };
  const remember = () => {
    if (normalWindow || window.isMinimized() || window.isFullScreen()) return;
    pending = {...window.getNormalBounds(),maximized:window.isMaximized()};
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush,350);
  };
  const onDisplay = () => {
    clearTimeout(displayTimer);
    displayTimer = setTimeout(()=>fitWindow(window),250);
  };
  const notifySize = () => {
    window.webContents.send('window-maximized', window.isMaximized());
    remember();
  };
  window.on('resize',remember);
  window.on('move',remember);
  window.on('maximize',notifySize);
  window.on('unmaximize',notifySize);
  window.on('unmaximize',onDisplay);
  window.on('restore',onDisplay);
  window.on('hide',flush);
  window.on('focus',()=>{ if (state.tray?.isDestroyed()) repairTray(); });
  screen.on('display-removed',onDisplay);
  screen.on('display-metrics-changed',onDisplay);
  window.once('closed',()=>{
    clearTimeout(displayTimer);
    screen.removeListener('display-removed',onDisplay);
    screen.removeListener('display-metrics-changed',onDisplay);
    flush();
  });
  require('./desktop-recovery').watchDesktop(window,{
    powerMonitor:require('electron').powerMonitor,dialog:require('electron').dialog,
    quitting:()=>state.quitting, refit:onDisplay,
    beforeReload:()=>{ setMini(false); dirty = false; }
  });
  window.webContents.on('did-finish-load',notifySize);
  if (saved?.maximized === true) window.maximize();
  state.mainWindow.loadFile('renderer/index.html');

  // 安全性：本 app 只載入本地頁面 → 擋掉所有新視窗開啟與離開本頁的導覽，
  // 避免被注入內容導向外部 URL 後在 app context 執行（縱深防禦）。
  state.mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  state.mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());

  state.mainWindow.on('close', (e) => {
    const settings = config.getSettings();
    if (state.quitting) return;

    if (settings.minimizeToTray && state.tray && !state.tray.isDestroyed()) {
      e.preventDefault();
      state.mainWindow.hide();
      return;
    }
    if (!allowExit()) e.preventDefault();
  });
}

function createTrayIcon(active = false) {
  // 用 PNG（SVG data URL 在 Windows nativeImage 不 render）。
  // 關鍵：createFromPath 讀不到 asar 封裝內的檔（回傳空圖）→ 用 fs.readFileSync（asar-aware）
  // 讀成 buffer 再 createFromBuffer，才能在打包後正常顯示 tray icon。
  const files = [active ? 'tray-active.png' : 'tray.png', 'tray.png', 'icon.png'];
  for (const f of files) {
    try {
      const buf = fs.readFileSync(path.join(ROOT, 'assets', f));
      const img = nativeImage.createFromBuffer(buf);
      if (img && !img.isEmpty()) return img;
    } catch (e) { /* try next */ }
  }
  return nativeImage.createEmpty();
}

const trayIcons = new Map();
function trayIcon(active) {
  if (!trayIcons.has(active)) trayIcons.set(active,createTrayIcon(active));
  return trayIcons.get(active);
}
function repairTray(force = false) {
  if (state.quitting) return false;
  try {
    if (force && state.tray && !state.tray.isDestroyed()) state.tray.destroy();
    if (!state.tray || state.tray.isDestroyed()) createTray();
    return true;
  } catch {
    if (state.tray && !state.tray.isDestroyed()) state.tray.destroy();
    state.tray=null;
    if (state.mainWindow && !state.mainWindow.isDestroyed() && !state.mainWindow.isVisible()) state.mainWindow.show();
    return false;
  }
}
module.exports.repairTray = repairTray;
function createTray() {
  const icon = trayIcon(false);
  state.tray = new Tray(icon);
  updateTrayMenu();
  state.tray.setToolTip('RelayClient');
  state.tray.on('double-click', () => showMainWindow());
}

function updateTrayMenu() {
  if (!state.tray || state.tray.isDestroyed()) return;   // 匣還沒建好就被呼叫（啟動早期 / 測試）——下面每一行都要 tray
  const port = systemProxy.systemProxyPort();
  const proxyOn = systemProxy.isEnabled();
  state.tray.setImage(trayIcon(!!port));
  const menu = Menu.buildFromTemplate([
    { label: 'RelayClient', enabled: false },
    { type: 'separator' },
    {
      label: port ? `⬤ 路由執行中 · 127.0.0.1:${port}` : '○ 沒有路由在跑',
      enabled: false
    },
    {
      label: proxyOn ? '關閉系統代理' : '啟用系統代理',
      // 沒有路由在跑就不給開——跟主視窗那句「請先啟動路由」是同一個規則
      enabled: proxyOn || !!port,
      click: () => systemProxy.toggleFromTray(),
    },
    { type: 'separator' },
    {
      label: '顯示主視窗',
      click: () => showMainWindow()
    },
    {
      label: '結束',
      click: () => app.quit() // 走 before-quit 做完整清理（引擎 / 路由 / 系統代理），別用 app.exit 跳過
    }
  ]);
  state.tray.setContextMenu(menu);
}

// 顯示主視窗：若視窗已被銷毀（minimizeToTray 關閉時關窗會銷毀它）就重建，避免 show() 一個已銷毀物件而拋錯。
function showMainWindow() {
  if (!state.mainWindow || state.mainWindow.isDestroyed()) createWindow();
  else {
    const win = state.mainWindow;
    if (win.isMinimized()) win.restore();
    fitWindow(win);
    win.show();
    win.focus();
  }
}

function setMini(on) {
  const win = state.mainWindow;
  if (on && !normalWindow) {
    normalWindow = {bounds:win.getNormalBounds(), maximized:win.isMaximized()};
    if (normalWindow.maximized) win.unmaximize();
    win.setMinimumSize(340, 132);
    win.setSize(340, 132);
    win.setResizable(false);
    win.setAlwaysOnTop(true);
  } else if (!on && normalWindow) {
    win.setAlwaysOnTop(false);
    win.setResizable(true);
    const bounds = fitBounds(normalWindow.bounds,workAreas());
    win.setMinimumSize(Math.min(800,bounds.width),Math.min(550,bounds.height));
    win.setBounds(bounds);
    if (normalWindow.maximized) win.maximize();
    normalWindow = null;
  }
  return !!normalWindow;
}

function registerIpc(ipcMain) {
  ipcMain.handle('repair-tray',()=>repairTray(true));
  ipcMain.on('editor-dirty', (event, value) => {
    if (event.sender === state.mainWindow?.webContents) dirty = value === true;
  });
  ipcMain.handle('app-resources', () => {
    const metrics = app.getAppMetrics();
    return {
      cpu: metrics.reduce((n,p) => n + p.cpu.percentCPUUsage, 0),
      memory: metrics.reduce((n,p) => n + (p.memory.privateBytes ?? p.memory.workingSetSize), 0) / 1024,
      uptime: process.uptime()
    };
  });
  ipcMain.handle('window-mini', (_, on) => setMini(on));
  // Window controls
  ipcMain.handle('window-minimize', () => state.mainWindow.minimize());
  ipcMain.handle('window-maximize', () => {
    if (normalWindow) return;
    if (state.mainWindow.isMaximized()) state.mainWindow.unmaximize();
    else state.mainWindow.maximize();
  });
  ipcMain.handle('window-close', () => state.mainWindow.close());
}

// 逐一掛在 module.exports 上、不重設它：模組之間互相 require（例如 engine ↔ killswitch），
// 重設的話先載入的那一方會拿到空物件。這種寫法 TypeScript（npm run typecheck）也推得出型別。
module.exports.createWindow = createWindow;
module.exports.showMainWindow = showMainWindow;
module.exports.createTray = createTray;
module.exports.updateTrayMenu = updateTrayMenu;
module.exports.registerIpc = registerIpc;
