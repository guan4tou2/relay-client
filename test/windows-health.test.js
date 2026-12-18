const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {atomicWrite,parseConfig,beginSession}=require('../src/store/durable');
const {diagnostics,draftStore,sanitizeDraft,startHealth}=require('../src/main/health');
const {retainInstaller,findInstaller}=require('../src/main/previous-installer');
let dir;
beforeEach(()=>{ dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-desktop-')); });
afterEach(()=>{
  jest.restoreAllMocks();
  jest.useRealTimers();
  fs.rmSync(dir,{recursive:true,force:true});
});
test.each([['writeFileSync','ENOSPC'],['fsyncSync','EDQUOT'],['renameSync','EPERM'],['renameSync','EXDEV']])('failure at %s with %s preserves live data', (method,code)=>{
  const file=path.join(dir,'config.json');
  atomicWrite(file,'old');
  jest.spyOn(fs,method).mockImplementationOnce(()=>{throw Object.assign(new Error(code),{code});});
  expect(()=>atomicWrite(file,'new')).toThrow(/ENOSPC|磁碟|EXDEV|EPERM/);
  expect(fs.readFileSync(file,'utf8')).toBe('old');
  expect(fs.readdirSync(dir)).toEqual(['config.json']);
});
test.each(['null','[]','{"servers":{}}','{"settings":{"routes":[null]}}'])('invalid configuration cannot replace settings: %s',text=>{
  expect(()=>parseConfig(text)).toThrow(SyntaxError);
});
test('session marker distinguishes crashes from a clean exit',()=>{
  expect(beginSession(dir,'1').previous).toBe(false);
  const next=beginSession(dir,'2');
  expect(next.previous).toBe(true);
  next.finish();
  expect(beginSession(dir,'2').previous).toBe(false);
});
test('credentials and raw form data cannot enter the draft',()=>{
  expect(sanitizeDraft({key:'cdSave',fields:{name:'secret'}})).toBeNull();
  expect(sanitizeDraft({key:'ssSave',fields:{name:'test',host:'private',password:'secret',note:'secret'}}))
    .toEqual({id:null,key:'ssSave',fields:{name:'test'}});
  const drafts=draftStore(dir,{isEncryptionAvailable:()=>false});
  expect(()=>drafts.save({key:'ssSave',fields:{name:'test'}})).toThrow();
  expect(fs.readdirSync(dir)).toHaveLength(0);
});
test('draft expires after 24 hours',()=>{
  jest.useFakeTimers();
  const drafts=draftStore(dir,{isEncryptionAvailable:()=>true,encryptString:v=>Buffer.from(v),decryptString:b=>b.toString()});
  drafts.save({key:'rdSave',fields:{label:'abc'}});
  jest.advanceTimersByTime(86400001);
  expect(drafts.read()).toBeNull();
  expect(fs.readdirSync(dir)).toHaveLength(0);
});
test('debug is opt-in, bounded, redacted and stops after ten minutes',()=>{
  jest.useFakeTimers();
  const metrics=jest.fn(()=>[{cpu:{percentCPUUsage:1},memory:{privateBytes:1024},extra:'private'}]);
  const debug=diagnostics(metrics);
  expect(debug.control('snapshot').samples).toHaveLength(0);
  debug.control('start');
  debug.record('private');
  for(let i=0;i<110;i++) debug.record('resume');
  jest.advanceTimersByTime(600001);
  const report=debug.control('snapshot');
  expect(report.until).toBe(0);
  expect(report.events).toHaveLength(100);
  expect(report.samples).toHaveLength(60);
  expect(JSON.stringify(report)).not.toContain('private');
  expect(jest.getTimerCount()).toBe(0);
  expect(debug.control('clear').samples).toHaveLength(0);
});
test('session shutdown flushes data and stops memory and tray checks',()=>{
  jest.useFakeTimers();
  const powerMonitor=new EventEmitter(), win=Object.assign(new EventEmitter(),{
    isDestroyed:()=>false,webContents:Object.assign(new EventEmitter(),{send:jest.fn(),isDestroyed:()=>false})
  });
  const desktop={repairTray:jest.fn()},usage={flush:jest.fn()},log={flushLog:jest.fn()};
  const health=startHealth({app:{getPath:()=>dir,getVersion:()=>'1'},powerMonitor,ipcMain:{handle:jest.fn()}},
    {mainWindow:win,tray:{isDestroyed:()=>true}},desktop,usage,log,{recoveredFrom:()=>null});
  health.attach(win);
  jest.spyOn(os,'freemem').mockReturnValue(100);
  health.check();
  expect(win.webContents.send).toHaveBeenCalledWith('desktop-memory-pressure');
  expect(desktop.repairTray).toHaveBeenCalledTimes(1);
  win.emit('query-session-end');
  win.emit('session-end');
  expect(usage.flush).toHaveBeenCalledTimes(2);
  expect(log.flushLog).toHaveBeenCalledTimes(2);
  expect(jest.getTimerCount()).toBe(0);
  expect(beginSession(dir,'1').previous).toBe(false);
});
test('rollback preserves one installer, detects tampering and never executes it',async()=>{
  expect(await retainInstaller(dir,dir,'1.0.0')).toBe(false);
  const source=path.join(dir,'installer.exe');
  fs.writeFileSync(source,'first');
  await retainInstaller(dir,dir,'1.0.0');
  const first=await findInstaller(dir);
  fs.writeFileSync(source,'second');
  expect(fs.readFileSync(first,'utf8')).toBe('first');
  await retainInstaller(dir,dir,'1.1.0');
  expect(fs.existsSync(first)).toBe(false);
  fs.writeFileSync(await findInstaller(dir),'modified');
  await expect(findInstaller(dir)).rejects.toThrow(/校驗/);
});
