'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.setPath('userData', process.env.RC_PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width:1120, height:760, useContentSize:true, show:false, webPreferences:{ backgroundThrottling:false } });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
  win.webContents.on('page-title-updated', (_, title) => {
    if (title === 'RC_READY') {
      const sample = () => {
        const all = app.getAppMetrics();
        const ticks = Math.round(all.reduce((n,m)=>n+m.cpu.cumulativeCPUUsage,0)*1e7);
        const bytes = all.reduce((n,m)=>n+m.memory.privateBytes,0)*1024;
        require('node:fs').appendFileSync(process.env.RC_PROFILE+'.csv',[Date.now(),ticks,bytes,all.length].join(',')+'\n');
      };
      for(let i=0;i<8;i++) setTimeout(sample,i*900);
    }
    if (title === 'RC_DONE' || title === 'RC_ERROR') app.exit(title === 'RC_DONE' ? 0 : 1);
  });
  win.showInactive();
  await win.loadFile(path.join(__dirname, 'ui', 'index.html'));
});
