'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {atomicWrite,beginSession} = require('../store/durable');

function sanitizeDraft(value) {
  if (!value || !['rdSave','ssSave','spSheetSave'].includes(value.key)) return null;
  const fields = {};
  for (const key of (value.key==='rdSave' ? ['label'] : value.key==='ssSave' ? ['name','group'] : ['name'])) {
    if (typeof value.fields?.[key] === 'string') fields[key] = value.fields[key].slice(0,128);
  }
  if (!Object.keys(fields).length) return null;
  return {key:value.key,id:typeof value.id==='string'?value.id.slice(0,128):null,fields};
}

function draftStore(dir,safe) {
  const file = path.join(dir,'workspace-draft.bin');
  function clear() { fs.rmSync(file,{force:true}); }
  function save(input) {
    const draft = sanitizeDraft(input);
    if (!draft) { clear(); return; }
    if (!safe.isEncryptionAvailable()) throw new Error('系統加密不可用，未保存草稿');
    atomicWrite(file,safe.encryptString(JSON.stringify({...draft,at:Date.now()})));
  }
  function read() {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(safe.decryptString(fs.readFileSync(file)));
    if (!Number.isFinite(data.at) || Date.now()-data.at>86400000) { clear(); return null; }
    return sanitizeDraft(data);
  }
  return {save,read,clear};
}

function diagnostics(metrics,clock=Date.now) {
  const events = [], samples = [];
  let until = 0, timer;
  const stop = () => { clearInterval(timer); until=0; };
  const sample = () => {
    if (clock()>=until) return stop();
    const list = metrics();
    const cpu = list.reduce((n,p)=>n+p.cpu.percentCPUUsage,0);
    const mib = list.reduce((n,p)=>n+(p.memory.privateBytes ?? p.memory.workingSetSize),0)/1024;
    samples.push({at:clock(),cpu:+cpu.toFixed(2),mib:+mib.toFixed(1)});
    if (samples.length>60) samples.shift();
  };
  const record = kind => {
    if (clock()>=until || !['resume','suspend','renderer-exit','unresponsive','low-memory','tray-repair','main-error','update-error'].includes(kind)) return;
    events.push({kind,at:clock()});
    if (events.length>100) events.shift();
  };
  const control = action => {
    if (action==='stop' || action==='clear') stop();
    if (action==='start' || action==='clear') { events.length=0; samples.length=0; }
    if (action==='start') {
      stop(); until=clock()+600000; sample();
      timer=setInterval(sample,10000); timer.unref?.();
    }
    if (clock()>=until) stop();
    return {until,events:[...events],samples:[...samples]};
  };
  return {record,control};
}

function startHealth({app,ipcMain,powerMonitor,safeStorage},state,desktop,usage,log,config) {
  const dir=app.getPath('userData');
  // At this point the single-instance lock belongs to this process.
  for (const folder of [dir,path.join(dir,'versions')]) {
    try {
      for (const name of fs.readdirSync(folder)) {
        if (/^\.relay-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.tmp$/.test(name)) {
          fs.unlinkSync(path.join(folder,name));
        }
      }
    } catch { /* Optional directory or a file still in use. */ }
  }
  const draft=draftStore(dir,safeStorage);
  const debug=diagnostics(()=>app.getAppMetrics());
  const notices=[];
  let session;
  try {
    session=beginSession(dir,app.getVersion());
    if (session.previous) notices.push('上次未正常結束。請檢查設定，必要時可從「設定備份」還原。');
  } catch { notices.push('無法寫入啟動紀錄，請檢查磁碟空間及資料夾權限。'); }
  if (config.recoveredFrom()) notices.push('設定檔已損毀，原檔已保留。請至「設定備份」檢視並還原可用版本。');
  const version=app.getVersion();
  ipcMain.handle('desktop-health',(_,action)=>{
    if (action==='startup') {
      let saved=null;
      try { saved=draft.read(); } catch { notices.push('無法解密上次的草稿。'); }
      return {notices:notices.splice(0),draft:saved,corrupt:!!config.recoveredFrom()};
    }
    return {version,...debug.control(action)};
  });
  ipcMain.handle('workspace-draft',(_,data)=>{
    if (state.quitting) return;
    draft.save(data);
    return {initializing:!!data && process.platform==='win32' && !fs.existsSync(path.join(dir,'Local State'))};
  });
  const flush=()=>{ usage.flush(); log.flushLog(); };
  const suspend=()=>{ debug.record('suspend'); flush(); };
  const resume=()=>{ debug.record('resume'); desktop.repairTray(); };
  const unlocked=()=>{ desktop.repairTray(true); };
  powerMonitor.on('unlock-screen',unlocked);
  powerMonitor.on('suspend',suspend);
  powerMonitor.on('resume',resume);
  let missingIcon=0;
  const check = () => {
    if (state.quitting) return;
    if (!state.tray || state.tray.isDestroyed()) {
      debug.record('tray-repair'); desktop.repairTray(); missingIcon=0;
    } else if (process.platform==='win32') {
      // Electron normally re-adds the icon after TaskbarCreated. Give Explorer
      // time to restart. Retry once per outage, including when the handle survives.
      let bounds;
      try { bounds=state.tray.getBounds(); } catch {}
      if (bounds?.width && bounds?.height) missingIcon=0;
      else if (++missingIcon===2) { debug.record('tray-repair'); desktop.repairTray(true); }
    }
    if (os.freemem()<Math.min(os.totalmem()*0.08,1024**3)) {
      debug.record('low-memory');
      const win=state.mainWindow;
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('desktop-memory-pressure');
    }
  };
  const timer=setInterval(check,60000); timer.unref();
  function attach(win) {
    win.on('unresponsive',()=>debug.record('unresponsive'));
    win.webContents.on('render-process-gone',()=>debug.record('renderer-exit'));
    win.on('query-session-end',flush);
    win.on('session-end',()=>{ flush(); finish(); });
  }
  function finish() {
    clearInterval(timer);
    debug.control('stop');
    powerMonitor.removeListener('unlock-screen',unlocked);
    powerMonitor.removeListener('suspend',suspend);
    powerMonitor.removeListener('resume',resume);
    try { session?.finish(); } catch {}
  }
  return {attach,finish,check,record:debug.record,clearDraft:()=>{ try { draft.clear(); } catch {} }};
}
module.exports={startHealth,diagnostics,sanitizeDraft,draftStore};
