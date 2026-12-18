const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('electron', () => ({
  powerMonitor:new (require('node:events').EventEmitter)(),
  app: {getPath:jest.fn()},
  BrowserWindow:jest.fn(),
  screen:Object.assign(new (require('node:events').EventEmitter)(),{
    getPrimaryDisplay:()=>({id:1,workArea:{x:0,y:0,width:1280,height:800}}),
    getAllDisplays:()=>[]
  }),
  dialog:{showMessageBoxSync:jest.fn()}
}));
jest.mock('../src/store/config',()=>({getSettings:()=>({minimizeToTray:true})}));
jest.mock('../src/main/system-proxy',()=>({}));
const {app,BrowserWindow,screen,dialog} = require('electron');
const {state} = require('../src/main/state');
const desktop = require('../src/main/window');
const ipc = Object.assign(new EventEmitter(),{handle:jest.fn()});
desktop.registerIpc(ipc);
let win,dir;
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-window-'));
  app.getPath.mockReturnValue(dir);
  state.tray={isDestroyed:()=>false};
  win=Object.assign(new EventEmitter(),{
    hide:jest.fn(),show:jest.fn(),focus:jest.fn(),restore:jest.fn(),maximize:jest.fn(),
    isMinimized:jest.fn(()=>false),isMaximized:jest.fn(()=>false),isFullScreen:()=>false,
    getBounds:()=>({x:50,y:40,width:900,height:700}),getNormalBounds:()=>win.getBounds(),
    isDestroyed:()=>false,loadFile:jest.fn(),
    webContents:Object.assign(new EventEmitter(),{send:jest.fn(),setWindowOpenHandler:jest.fn()})
  });
  BrowserWindow.mockImplementation(()=>win);
  desktop.createWindow();
});
afterEach(()=>{
  win.emit('closed');
  expect(screen.listenerCount('display-removed')).toBe(0);
  expect(screen.listenerCount('display-metrics-changed')).toBe(0);
  fs.rmSync(dir,{recursive:true,force:true});
});
test('closing to tray retains draft, then a cancelled quit reveals the editor',()=>{
  ipc.emit('editor-dirty',{sender:win.webContents},true);
  const event={preventDefault:jest.fn()};
  win.emit('close',event);
  expect(event.preventDefault).toHaveBeenCalled();
  expect(win.hide).toHaveBeenCalled();
  dialog.showMessageBoxSync.mockReturnValueOnce(0).mockReturnValueOnce(1);
  expect(desktop.allowExit()).toBe(false);
  expect(win.show).toHaveBeenCalled();
  expect(desktop.allowExit()).toBe(true);
  expect(desktop.allowExit()).toBe(true);
  expect(dialog.showMessageBoxSync).toHaveBeenCalledTimes(2);
});
test('bringing back a minimized window restores it before focus',()=>{
  win.isMinimized.mockReturnValueOnce(true);
  desktop.showMainWindow();
  expect(win.restore.mock.invocationCallOrder[0]).toBeLessThan(win.focus.mock.invocationCallOrder[0]);
});
test('a missing tray does not strand a hidden window',()=>{
  state.tray=null;
  const event={preventDefault:jest.fn()};
  win.emit('close',event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(win.hide).not.toHaveBeenCalled();
});
test('hiding immediately after maximize saves normal bounds and maximized state',()=>{
  win.isMaximized.mockReturnValue(true);
  win.emit('maximize');
  win.emit('hide');
  expect(win.webContents.send).toHaveBeenCalledWith('window-maximized',true);
  expect(JSON.parse(fs.readFileSync(path.join(dir,'window.json'),'utf8')))
    .toEqual({...win.getBounds(),maximized:true});
});

test('a destroyed tray with an unsaved draft allows cancellation without hiding',()=>{
  state.tray={isDestroyed:()=>true};
  ipc.emit('editor-dirty',{sender:win.webContents},true);
  const event={preventDefault:jest.fn()};
  dialog.showMessageBoxSync.mockReturnValueOnce(0);
  win.emit('close',event);
  expect(win.hide).not.toHaveBeenCalled();
  expect(win.focus).toHaveBeenCalled();
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
});
