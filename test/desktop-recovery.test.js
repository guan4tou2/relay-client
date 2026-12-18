const {EventEmitter} = require('node:events');
const {watchDesktop} = require('../src/main/desktop-recovery');
let win, powerMonitor, dialog, beforeReload, refit;
beforeEach(()=>{
  jest.useFakeTimers();
  win = Object.assign(new EventEmitter(),{
    webContents:Object.assign(new EventEmitter(),{send:jest.fn(),reload:jest.fn(),isDestroyed:()=>false}),
    isDestroyed:()=>false,isMinimized:()=>false,isVisible:jest.fn(()=>true),minimize:jest.fn()
  });
  powerMonitor = new EventEmitter();
  beforeReload = jest.fn();
  refit = jest.fn();
  dialog = {showMessageBox:jest.fn(async()=>({response:0}))};
  watchDesktop(win,{powerMonitor,dialog,quitting:()=>false,beforeReload,refit});
});
afterEach(()=>{ win.emit('closed'); jest.useRealTimers(); });
test('coalesces duplicate wake events after sleep',()=>{
  powerMonitor.emit('suspend');
  jest.advanceTimersByTime(900000);
  powerMonitor.emit('resume');
  powerMonitor.emit('resume');
  jest.advanceTimersByTime(500);
  powerMonitor.emit('resume');
  jest.advanceTimersByTime(500);
  expect(win.webContents.send).toHaveBeenCalledWith('desktop-resumed',900350);
  expect(refit).toHaveBeenCalledTimes(1);
});
test('closing releases power hooks and delayed actions',()=>{
  powerMonitor.emit('resume');
  win.emit('unresponsive');
  win.emit('closed');
  jest.advanceTimersByTime(8000);
  expect(powerMonitor.listenerCount('resume')).toBe(0);
  expect(powerMonitor.listenerCount('suspend')).toBe(0);
  expect(refit).not.toHaveBeenCalled();
  expect(dialog.showMessageBox).not.toHaveBeenCalled();
});
test('transient stalls do not interrupt editing',()=>{
  win.emit('unresponsive');
  jest.advanceTimersByTime(4500);
  win.emit('responsive');
  jest.advanceTimersByTime(5000);
  expect(dialog.showMessageBox).not.toHaveBeenCalled();
});
test('hidden crashes wait until shown and require an explicit reload',async()=>{
  win.isVisible.mockReturnValueOnce(false);
  win.webContents.emit('render-process-gone',{}, {reason:'crashed'});
  expect(dialog.showMessageBox).not.toHaveBeenCalled();
  win.emit('show'); win.emit('restore');
  await Promise.resolve();
  expect(beforeReload).toHaveBeenCalledTimes(1);
  expect(win.webContents.reload).toHaveBeenCalledTimes(1);
});
test('declining recovery preserves the stopped view for retry',async()=>{
  dialog.showMessageBox.mockResolvedValueOnce({response:1});
  win.webContents.emit('render-process-gone',{}, {reason:'oom'});
  await Promise.resolve();
  expect(win.minimize).toHaveBeenCalled();
  expect(win.webContents.reload).not.toHaveBeenCalled();
  win.emit('restore');
  await Promise.resolve();
  expect(win.webContents.reload).toHaveBeenCalledTimes(1);
});
test('a response arriving after recovery cannot wipe an active form',async()=>{
  win.emit('unresponsive');
  jest.advanceTimersByTime(5000);
  win.emit('responsive');
  await Promise.resolve();
  expect(win.webContents.reload).not.toHaveBeenCalled();
});

test('closing while a recovery prompt is open cannot reload a destroyed window',async()=>{
  let answer;
  dialog.showMessageBox.mockReturnValueOnce(new Promise(resolve=>{answer=resolve;}));
  win.webContents.emit('render-process-gone',{}, {reason:'crashed'});
  win.emit('closed');
  answer({response:0});
  await Promise.resolve();
  expect(beforeReload).not.toHaveBeenCalled();
  expect(win.webContents.reload).not.toHaveBeenCalled();
});
