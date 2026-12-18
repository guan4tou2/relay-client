'use strict';

// Keep OS event listeners scoped to one window, including tray re-creations.
function watchDesktop(win, {powerMonitor, dialog, quitting, beforeReload, refit}) {
  let closed = false, asking = false, stalled = false, crashed = false;
  let suspendedAt = 0, wakeTimer, stallTimer, lastWake = -Infinity;
  const alive = () => !closed && !quitting() && !win.isDestroyed();
  const sleep = () => {
    suspendedAt = Date.now();
    clearTimeout(wakeTimer);
    clearTimeout(stallTimer);
  };
  const wake = () => {
    if (!alive() || (!suspendedAt && Date.now()-lastWake < 1500)) return;
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(()=>{
      if (!alive()) return;
      const now = Date.now();
      const gap = suspendedAt ? Math.max(0,now-suspendedAt) : 0;
      suspendedAt = 0;
      lastWake = now;
      refit();
      if (!crashed && !win.webContents.isDestroyed()) win.webContents.send('desktop-resumed',gap);
    },350);
  };
  const prompt = async () => {
    if (asking || !alive() || !win.isVisible() || win.isMinimized() || (!crashed && !stalled)) return;
    asking = true;
    const wasCrash = crashed;
    try {
      const result = await dialog.showMessageBox(win, {
        type:'warning',title:'RelayClient',
        message:wasCrash ? '工作區已意外停止' : '工作區暫時沒有回應',
        detail:'重新載入會回到主畫面，未儲存的修改可能遺失。背景服務維持原狀。',
        buttons:wasCrash ? ['重新載入','稍後再試'] : ['重新載入','繼續等待'],
        defaultId:wasCrash ? 0 : 1, cancelId:1
      });
      if (!alive() || (!crashed && !stalled)) return;
      if (result.response === 0) {
        beforeReload();
        stalled = crashed = false;
        win.webContents.reload();
      } else if (crashed) {
        win.minimize();
      }
    } catch {
      // The parent may have been destroyed while the native dialog was open.
    } finally { asking = false; }
  };
  const schedulePrompt = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(prompt,5000);
  };
  win.on('unresponsive',()=>{ stalled = true; schedulePrompt(); });
  win.on('responsive',()=>{ stalled = false; clearTimeout(stallTimer); });
  win.webContents.on('render-process-gone',(_,details)=>{
    if (!alive() || details.reason === 'clean-exit') return;
    crashed = true;
    clearTimeout(stallTimer);
    void prompt();
  });
  win.webContents.on('did-finish-load',()=>{ stalled = crashed = false; clearTimeout(stallTimer); });
  const onShow = () => { if (crashed) void prompt(); else if (stalled) schedulePrompt(); };
  win.on('show',onShow);
  win.on('restore',onShow);
  powerMonitor.on('suspend',sleep);
  powerMonitor.on('resume',wake);
  win.once('closed',()=>{
    closed = true;
    clearTimeout(wakeTimer);
    clearTimeout(stallTimer);
    powerMonitor.removeListener('suspend',sleep);
    powerMonitor.removeListener('resume',wake);
  });
}
module.exports = {watchDesktop};
