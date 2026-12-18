'use strict';

// Only the child launched here can be terminated. Never touch a real profile.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {beginSession,atomicWrite} = require('../src/store/durable');
const {once} = require('node:events');

if (process.versions.electron) {
  const {app,safeStorage} = require('electron');
  const dir=process.env.RELAY_FAULT_PROFILE;
  assert(dir && path.dirname(dir)===path.resolve(os.tmpdir()) && path.basename(dir).startsWith('relay-qa-fault-'));
  app.setPath('userData',dir);
  app.whenReady().then(async()=>{
    const session=beginSession(dir,'test');
    const config=require('../src/store/config');
    const drafts=require('../src/main/health').draftStore(dir,safeStorage);
    if (process.argv.includes('--interrupt') || process.argv.includes('--early')) {
      assert(!session.previous);
      config.updateSettings({logDays:7});
      drafts.save({key:'ssSave',fields:{name:'demo',host:'excluded',pass:'secret'}});
      if (!process.argv.includes('--early')) for(let n=0;n<110 && !fs.existsSync(path.join(dir,'Local State'));n++) await new Promise(resolve=>setTimeout(resolve,100));
      console.log('Local State ready',fs.existsSync(path.join(dir,'Local State')));
      const original=fs.renameSync;
      fs.renameSync=(source,target)=>{
        if (target===path.join(dir,'config.json')) {
          fs.writeFileSync(path.join(dir,'ready'),'staged');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20000);
          throw Error('test termination timeout');
        }
        return original(source,target);
      };
      config.updateSettings({logDays:30});
    } else if (process.argv.includes('--early-check')) {
      assert(session.previous);
      assert.equal(config.getSettings().logDays,7);
      let recovered=false;
      try { recovered=drafts.read()?.fields.name==='demo'; } catch {}
      console.log('First-start immediate interruption, settings intact, draft readable:',recovered);
      drafts.clear(); session.finish(); app.exit(0);
    } else if (process.argv.includes('--recover')) {
      assert(session.previous);
      assert.equal(config.getSettings().logDays,7);
      assert.deepEqual(drafts.read(),{key:'ssSave',id:null,fields:{name:'demo'}});
      assert(!fs.readFileSync(path.join(dir,'workspace-draft.bin')).includes('demo'));
      drafts.clear();
      const win=require('../src/main/window'), {state}=require('../src/main/state');
      assert(win.repairTray());
      const first=state.tray;
      first.destroy();
      assert(win.repairTray());
      assert(!state.tray.isDestroyed() && state.tray!==first);
      state.tray.destroy();
      session.finish();
      console.log('PASS real Electron restart, old configuration, encrypted draft and native tray recreation');
      app.exit(0);
    } else {
      assert(!session.previous);
      assert(config.recoveredFrom());
      assert.equal(fs.readFileSync(config.recoveredFrom(),'utf8'),'{bad json');
      assert.deepEqual(config.getServers(),[]);
      session.finish();
      console.log('PASS corrupted configuration isolated');
      app.exit(0);
    }
  }).catch(error=>{console.error(error);app.exit(1);});
} else {
  const dir=fs.mkdtempSync(path.join(path.resolve(os.tmpdir()),'relay-qa-fault-'));
  async function run(mode) {
    const child=spawn(require('electron'),[__filename,mode],{
      env:{...process.env,RELAY_FAULT_PROFILE:dir},windowsHide:true,stdio:'inherit'
    });
    const done=once(child,'exit');
    const timer=setTimeout(()=>child.kill(),30000);
    try {
      if (mode==='--interrupt' || mode==='--early') {
        for (let i=0; i<300 && !fs.existsSync(path.join(dir,'ready')) && child.exitCode==null; i++) {
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert(fs.existsSync(path.join(dir,'ready')));
        assert(child.kill());
        await done;
        console.log('PASS terminated isolated main process between fsync and rename');
      } else assert.equal((await done)[0],0);
    } finally {
      if (child.exitCode==null && child.signalCode==null) {child.kill(); await done;}
      clearTimeout(timer);
    }
  }
  (async()=>{
    await run('--early');
    await run('--early-check');
    fs.unlinkSync(path.join(dir,'ready'));
    await run('--interrupt');
    await run('--recover');
    atomicWrite(path.join(dir,'config.json'),'{bad json');
    await run('--corrupt');
  })().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  });
}
