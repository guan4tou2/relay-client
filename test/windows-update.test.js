jest.mock('electron',()=>({app:{isPackaged:true,quit:jest.fn()}}));
jest.mock('electron-updater',()=>({autoUpdater:Object.assign(new (require('node:events').EventEmitter)(),{
  checkForUpdates:jest.fn(),downloadUpdate:jest.fn(),quitAndInstall:jest.fn()
})}));
jest.mock('../src/main/log',()=>({addLog:jest.fn()}));
jest.mock('../src/main/state',()=>({send:jest.fn()}));
const fs = require('node:fs');
const root = process.resourcesPath, portable = process.env.PORTABLE_EXECUTABLE_FILE;
let updater,auto,actions,app,send;
beforeEach(()=>{
  jest.resetModules();
  process.resourcesPath = __dirname;
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  updater = require('../src/main/updater');
  auto = require('electron-updater').autoUpdater;
  app = require('electron').app;
  send = require('../src/main/state').send;
  actions = {};
  updater.registerIpc({handle:(name,fn)=>{actions[name]=fn;}});
  jest.spyOn(fs,'existsSync').mockReturnValue(true);
});
afterEach(()=>{
  jest.restoreAllMocks();
  process.resourcesPath=root;
  if (portable==null) delete process.env.PORTABLE_EXECUTABLE_FILE;
  else process.env.PORTABLE_EXECUTABLE_FILE=portable;
});
test('duplicate checks and downloads share the pending request',async()=>{
  await Promise.all([actions['check-for-updates'](),actions['check-for-updates']()]);
  expect(auto.checkForUpdates).toHaveBeenCalledTimes(1);
  auto.emit('update-available',{version:'2.0.0'});
  await Promise.all([actions['download-update'](),actions['download-update']()]);
  expect(auto.downloadUpdate).toHaveBeenCalledTimes(1);
  auto.emit('download-progress',{percent:10.1});
  auto.emit('download-progress',{percent:10.2});
  expect(send).toHaveBeenCalledTimes(3);
  expect(updater.snapshot()).toMatchObject({version:'2.0.0',percent:10});
});
test('cancelled shutdown never launches an installer and successful shutdown installs once',async()=>{
  await actions['check-for-updates']();
  expect(actions['quit-and-install']().ok).toBe(false);
  auto.emit('update-downloaded',{version:'2.0.0'});
  actions['quit-and-install']();
  expect(app.quit).toHaveBeenCalledTimes(1);
  updater.cancelInstall();
  updater.finishInstall();
  expect(auto.quitAndInstall).not.toHaveBeenCalled();
  actions['quit-and-install']();
  updater.finishInstall();
  updater.finishInstall();
  expect(auto.quitAndInstall).toHaveBeenCalledTimes(1);
});
test('a failed download allows a fresh check and retry',async()=>{
  await actions['check-for-updates']();
  auto.emit('update-available',{version:'2.0.0'});
  auto.downloadUpdate.mockRejectedValueOnce(new Error('offline'));
  expect(await actions['download-update']()).toEqual({ok:false,error:'offline'});
  expect(updater.snapshot().status).toBe('error');
  expect((await actions['check-for-updates']()).ok).toBe(true);
  expect(auto.checkForUpdates).toHaveBeenCalledTimes(2);
});

test('interrupted transfer cannot install partial data and a retry can complete',async()=>{
  await actions['check-for-updates']();
  auto.emit('update-available',{version:'2.0.0'});
  let interrupt;
  auto.downloadUpdate.mockImplementationOnce(()=>new Promise((resolve,reject)=>{interrupt=reject;}));
  const pending = actions['download-update']();
  auto.emit('download-progress',{percent:63});
  expect(updater.snapshot().percent).toBe(63);
  expect(actions['quit-and-install']().ok).toBe(false);
  const offline = new Error('connection interrupted');
  auto.emit('error',offline);
  interrupt(offline);
  expect((await pending).ok).toBe(false);
  expect(updater.snapshot().status).toBe('error');
  expect(app.quit).not.toHaveBeenCalled();
  expect(auto.quitAndInstall).not.toHaveBeenCalled();
  await actions['check-for-updates']();
  auto.emit('update-available',{version:'2.0.0'});
  const retry = actions['download-update']();
  expect(updater.snapshot().percent).toBe(0);
  auto.emit('update-downloaded',{version:'2.0.0'});
  expect((await retry).ok).toBe(true);
  expect(updater.snapshot().status).toBe('downloaded');
});
