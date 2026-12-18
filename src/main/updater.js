// 自動更新（electron-updater → GitHub Releases）。
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const updateCache = require('../update-cache');
const { send, state } = require('./state');
const {retainInstaller,findInstaller} = require('./previous-installer');
const { addLog } = require('./log');

// 延遲載入：electron-updater 一 require 就會實例化並呼叫 app.getVersion()，
// 在非 Electron 環境（單元測試 require main.js）會炸。故只在實際用到時才載入。
let autoUpdater = null;
let latest = {status:'idle', version:'', percent:0};
let checking, downloading, requested = false;
function snapshot() { return {...latest}; }
function sendUpdateStatus(payload) {
  if (payload.status === 'downloading' && latest.status === 'downloading' && latest.percent === payload.percent) return;
  if (payload.status==='error') state?.health?.record('update-error');
  latest = {version:latest.version,percent:0,...payload};
  send('update-status',latest);
}
function ensureAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = false;         // 讓使用者決定何時下載
  autoUpdater.autoInstallOnAppQuit = true;  // 下載後於結束時安裝
  autoUpdater.on('checking-for-update', () => sendUpdateStatus({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => sendUpdateStatus({ status: 'available', version: info.version }));
  autoUpdater.on('update-not-available', () => sendUpdateStatus({ status: 'none' }));
  autoUpdater.on('error', (err) => { addLog('error', 'update', String((err && err.message) || err)); sendUpdateStatus({ status: 'error', error: String((err && err.message) || err) }); });
  autoUpdater.on('download-progress', (p) => sendUpdateStatus({ status: 'downloading', percent: Math.min(100,Math.max(0,Math.round(p.percent || 0))) }));
  autoUpdater.on('update-downloaded', (info) => { addLog('info', 'update', `更新已下載 v${info.version}，將於結束時安裝`); sendUpdateStatus({ status: 'downloaded', version: info.version }); });
  return autoUpdater;
}

// 兩種 Windows 產物共用同一套資源，不能僅用 app-update.yml 判別免安裝版。
function isPortable() {
  return !!process.env.PORTABLE_EXECUTABLE_FILE;
}

function updateUnavailable() {
  if (isPortable()) return '免安裝版請手動下載新版並替換原檔';
  if (!app.isPackaged) return '開發模式不檢查更新（需安裝版）';
  if (!process.resourcesPath || !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return '此版本未包含更新設定';
  return '';
}

function checkUpdatesOnStartup() {
  if (updateUnavailable()) return;
  setTimeout(() => { if (latest.status === 'idle') void check(); }, 4000);
}

// 更新裝完之後，pending 底下那支一百多 MB 的安裝檔會一直留著。
// 實測過它不會害使用者「關掉 app 又裝一次」——下次啟動檢查到已是最新版，
// 就不會把它排進 will-quit 的安裝流程 —— 但一直佔著磁碟也沒有道理。
function sweepStaleUpdateCache() {
  try {
    if (!app.isPackaged || isPortable()) return;
    const dir = updateCache.cacheDirFrom(
      path.join(process.resourcesPath, 'app-update.yml'), process.env.LOCALAPPDATA);
    const removed = updateCache.clearStaleUpdateCache(dir, app.getVersion());
    if (removed.length) addLog('info', 'update', `清掉已安裝完成的更新快取（${removed.length} 個檔案）`);
  } catch (e) { /* 清不掉不影響任何功能 */ }
}

function failed(e) {
  const error = String(e?.message || e);
  if (latest.status !== 'error' || latest.error !== error) sendUpdateStatus({status:'error',error});
  return {ok:false,error};
}

function check() {
  const error = updateUnavailable();
  if (error) return Promise.resolve({ok:false,error});
  if (checking) return checking;
  if (downloading || latest.status === 'downloaded') return Promise.resolve({ok:false,error:'已有進行中或待安裝的更新'});
  try {
    checking = Promise.resolve(ensureAutoUpdater().checkForUpdates())
      .then(r=>({ok:true,version:r?.updateInfo?.version}),failed)
      .finally(()=>{ checking = null; });
    return checking;
  } catch (e) { return Promise.resolve(failed(e)); }
}

function download() {
  const error = updateUnavailable();
  if (error) return {ok:false,error};
  if (downloading) return downloading;
  if (latest.status !== 'available') return {ok:false,error:'請先檢查是否有新版'};
  sendUpdateStatus({status:'downloading',percent:0});
  try {
    const cache = updateCache.cacheDirFrom(path.join(process.resourcesPath,'app-update.yml'),process.env.LOCALAPPDATA);
    const start = ()=>ensureAutoUpdater().downloadUpdate();
    const task = cache ? retainInstaller(app.getPath('userData'),cache,app.getVersion()).then(saved=>{
      if (!saved) addLog('warn','update','找不到舊版安裝快取，請保留原始安裝檔');
      return start();
    }) : start();
    downloading = Promise.resolve(task)
      .then(()=>({ok:true}),failed).finally(()=>{ downloading = null; });
    return downloading;
  } catch (e) { return failed(e); }
}

function registerIpc(ipcMain) {
  ipcMain.handle('previous-installer',async()=>{
    if (!app.isPackaged || isPortable()) return false;
    const file=await findInstaller(app.getPath('userData'));
    if (!file) return false;
    require('electron').shell.showItemInFolder(file);
    return true;
  });
  ipcMain.handle('check-for-updates',check);
  ipcMain.handle('download-update',download);
  ipcMain.handle('quit-and-install', () => {
    const error = updateUnavailable();
    if (error) return {ok:false,error};
    if (latest.status !== 'downloaded' || requested) return {ok:false,error:'目前沒有可安裝的更新'};
    // Let before-quit validate drafts and finish normal cleanup first.
    requested = true;
    try { app.quit(); return {ok:true}; }
    catch (e) { requested = false; return failed(e); }
  });
}

function cancelInstall() { requested = false; }
function finishInstall() {
  if (!requested) return;
  requested = false;
  try { autoUpdater.quitAndInstall(); }
  catch (e) { addLog('error','update',String(e.message || e)); }
}
module.exports.snapshot = snapshot;
module.exports.cancelInstall = cancelInstall;
module.exports.finishInstall = finishInstall;

// 逐一掛在 module.exports 上、不重設它：模組之間互相 require（例如 engine ↔ killswitch），
// 重設的話先載入的那一方會拿到空物件。這種寫法 TypeScript（npm run typecheck）也推得出型別。
module.exports.checkUpdatesOnStartup = checkUpdatesOnStartup;
module.exports.sweepStaleUpdateCache = sweepStaleUpdateCache;
module.exports.registerIpc = registerIpc;
module.exports.isPortable = isPortable;
