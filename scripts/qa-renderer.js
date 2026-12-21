'use strict';

// The actual sandboxed preload and renderer with in-memory data. No OS changes.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'relay-ui-'));
app.setPath('userData', profile);
const routes = ['工作', '個人'].map((label, i) => ({
  id: 'r' + i, label, kind: 'http', hops: ['s1'], enabled: true, localPort: 10810 + i
}));
const split = { mode: 'rule', rules: Array.from({ length: 5000 }, (_, i) => ({
  id: 'x' + i, name: '目的地 ' + i, target: 'r0', when: { dest: { match: 'suffix', value: i + '.example.org' } }
})) };
let starts = 0, logReads = 0;
const healthTools = require('../src/main/health');
const qaDraft = healthTools.draftStore(profile, require('electron').safeStorage);
const qaDebug = healthTools.diagnostics(()=>app.getAppMetrics());
const healthCheck = require('../src/main/config-health').createConfigHealth({
  getRoutes:()=>routes, getServerIds:()=>['s1'], getSplit:()=>structuredClone(split),
  saveSplit:patch=>Object.assign(split,patch),
},async()=>null);
const handlers = {
  'list-processes':()=>[],
  'runtime-health':()=>[{id:'r0',defaultRoute:true,lastResult:'failed',source:'connection',reason:'timeout',at:Date.now()}],
  'port-health':()=>routes.map((r,i)=>({id:r.id,port:r.localPort,status:i?'occupied':'running'})),
  'test-chain':()=>({ms:42}),
  'live-connections':()=>({rows:[{phase:'connecting',host:'demo.example',port:443,exe:'sample.exe',route:'r0',up:128,down:2048,start:Date.now()-3000}],
    hits:[{dest:'demo.example:443',exe:'sample.exe',route:'r0',rule:2,at:Date.now()}]}),
  'mcp-activity':()=>({enabled:false,clients:0,tools:require('../src/main/mcp-tools').tools.map(t=>t.name),recent:[]}),
  'config-health':()=>healthCheck.scan(),
  'repair-targets':(_,request)=>healthCheck.repair(request),
  'mcp-state': () => ({ enabled: false, failed: false }),
  'mcp-enable': (_,enabled) => ({ enabled, failed: false }),
  'mcp-config': () => ({ mcpServers: { relayclient: { command: 'node', args: ['C:\\QA Test\\relay.cjs'], env: { QA: 'demo' } } } }),
  'workspace-draft':(_,value)=>qaDraft.save(value),
  'desktop-health':(_,action)=>action==='startup'?{notices:[],draft:qaDraft.read()}:qaDebug.control(action),
  'get-routes': () => routes,
  'get-servers': () => [{ id: 's1', name: '測試', host: 'proxy.example', port: 8080, type: 'http' }],
  'get-route-status': () => [{ ...routes[0], running: true }],
  'get-settings': () => ({}), 'get-app-info': () => ({ version: 'test', portable: true }),
  'get-system-proxy': () => ({ enabled: true, routeId: 'r0', targetPort: 10810 }),
  'get-engine-status': () => ({ state: 'off' }), 'get-split': () => split,
  'get-login-item': () => false, 'get-killswitch': () => ({ tripped: false }),
  'get-creds': () => [], 'list-instances': () => [], 'browser-info': () => null,
  'ruleset-catalog': () => [], 'ruleset-list': () => [],
  'usage-read': () => ({ days:30, rows:[{id:'r0',time:Date.now(),up:1200,down:2500,ms:1000}] }),
  'settings-history': () => ({ items:[], current:{servers:1,routes:2,rules:5000,creds:0} }),
  'get-logs': () => { logReads++; return []; },
  'route-stop': () => ({ ok: false, error: '測試停止失敗' }),
  'route-start': () => { starts++; return { ok: true }; },
  'save-split': (_, patch) => Object.assign(split, patch),
  'save-route': (_, route) => { Object.assign(routes.find(r => r.id === route.id), route); return routes; }
};
for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, fn);

// Storage round-trip in this script's disposable profile only.
function storageTest() {
  const { safeStorage } = require('electron');
  const config = require('../src/store/config');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('System storage unavailable');
  config.setCipher({encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b)});
  config.beginHistory(path.join(profile, 'versions'));
  const s = config.addServer({ name:'fixture-unique-sample', host:'sample.invalid', port:8080 });
  for (let i=0;i<22;i++) config.updateServer(s.id,{latency:i,lastTest:100+i});
  const samples = config.getServer(s.id).samples;
  assert.equal(samples.length,20);
  assert.deepEqual(samples[0],{ms:2,at:102});
  config.setRoutes([{id:'r-test', hops:[s.id]}]);
  const history = config.history();
  const saved = history.save('fixture', true);
  assert(!fs.readFileSync(path.join(profile,'versions', saved.id + '.bin')).includes('fixture-unique-sample'));
  config.batchServers([{id:s.id,group:'A'}]);
  assert.equal(config.getServer(s.id).group, 'A');
  config.deleteServer(s.id);
  assert.equal(config.getRoutes()[0].hops.length,0);
  history.restore(saved.id,'restore',history.version);
  assert.equal(config.getServer(s.id).name, 'fixture-unique-sample');
  assert.deepEqual(config.getRoutes()[0].hops,[s.id]);
  console.log('Isolated encrypted restore passed');
  config.setRoutes([{id:'local',hops:[s.id],kind:'socks5',localPort:12345}]);
  config.saveSplit({rules:[{id:'r',when:{app:{match:'name',value:'example.exe'}},target:'gone'}],defaultTarget:'gone'});
  const {createConfigHealth}=require('../src/main/config-health');
  const service=createConfigHealth(config,async()=>null);
  const report=service.scan();
  assert.equal(report.issues.length,2);
  return service.repair({version:report.version,keys:report.issues.map(p=>p.key),target:'local'}).then(async()=>{
    const disk=JSON.parse(fs.readFileSync(path.join(profile,'config.json'),'utf8'));
    assert.equal(disk.settings.split.rules[0].target,'local');
    assert.equal(disk.settings.split.defaultTarget,'local');
    const reopened=createConfigHealth(config,async()=>null);
    assert.equal(reopened.scan().issues.length,0);
    assert.equal(reopened.scan().canUndo,false);
    const {query}=require('../src/main/mcp-tools');
    const deps={config,routes:{runningRoutes:()=>[]}};
    assert.deepEqual(await query('validate_config',{},deps),{issues:[]});
    await service.repair({version:service.scan().version,undo:true});
    assert.equal((await query('validate_config',{},deps)).issues.length,2);
    console.log('Isolated health repair, persisted targets, MCP and undo passed');
  });
}

// Timed idle runs use the same read-only IPC fixtures, without the interactive QA workload.
async function measureIdle(win, read) {
  const { Tray } = require('electron');
  const tray = new Tray(path.resolve(__dirname, '../assets/tray.png'));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const n = Math.ceil(idle / 20);
  try {
    for (const mode of ['visible', 'visible', 'tray', 'tray']) {
      if (mode === 'tray') win.hide(); else win.showInactive();
      await wait(5000);
      assert.equal(await read('document.hidden'), mode === 'tray');
      for (let i=0; i<=n; i++) {
        if (i) await wait(5000);
        const processes = app.getAppMetrics().map(p => ({
          id:p.pid, type:p.type, cpu:p.cpu.cumulativeCPUUsage,
          priv:p.memory.privateBytes == null ? null : p.memory.privateBytes/1024,
          rss:p.memory.workingSetSize/1024,
        }));
        console.log(JSON.stringify({ mode, i, t:Date.now(), visible:win.isVisible(), processes }));
      }
      assert.equal(await read('document.hidden'), mode === 'tray');
    }
  } finally { tray.destroy(); }
}

// Opt-in only. Crash the test renderer in this process's isolated profile.
// Keep the native window hidden; simulate showing it and accepting recovery.
async function verifyRendererRecovery(win, read) {
  const { EventEmitter, once } = require('node:events');
  const { watchDesktop } = require('../src/main/desktop-recovery');
  const events = new EventEmitter();
  let visible = false, prompts = 0, reloads = 0;
  const view = Object.assign(events, {
    webContents:win.webContents, isVisible:()=>visible, isMinimized:()=>false, isDestroyed:()=>win.isDestroyed()
  });
  watchDesktop(view,{
    powerMonitor:new EventEmitter(), quitting:()=>false, refit:()=>{},
    beforeReload:()=>{ reloads++; },
    dialog:{showMessageBox:async()=>{ prompts++; return {response:0}; }}
  });
  const wc = win.webContents;
  for (let i=1;i<=2;i++) {
    visible = false;
    const old = wc.getOSProcessId();
    await read("showTab('settings'); $('settingsQuery').value='temporary draft'");
    await read("showTab('dashboard'); openRoute('r1'); $('rdLabel').value='unsaved demo'; $('rdLabel').dispatchEvent(new Event('input',{bubbles:true})); flushDraftFields()");
    for(let n=0;n<50 && !qaDraft.read();n++) await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(qaDraft.read()?.fields.label,'unsaved demo');
    const gone = once(wc,'render-process-gone');
    wc.forcefullyCrashRenderer();
    const [,details] = await gone;
    assert.equal(prompts,i-1);
    const loaded = once(wc,'did-finish-load');
    visible = true;
    events.emit('show');
    events.emit('restore');
    await loaded;
    for (let n=0;n<100 && !await read('!!window.__boot?.restLoaded');n++) await new Promise(resolve=>setTimeout(resolve,30));
    assert(await read("!!window.__boot.restLoaded && !!$('btnMax') && !!$('quickSearch')"));
    for(let n=0;n<50 && !await read("!!document.querySelector('dialog[open]')");n++) await new Promise(resolve=>setTimeout(resolve,20));
    await read("document.querySelector('dialog[open]').close('ok')");
    for(let n=0;n<50 && !await read("!!$('rdLabel')");n++) await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(await read("$('rdLabel').value"),'unsaved demo');
    await read("finishDraft(); closeRouteSheet()");
    assert(await read("showTab('settings'); $('settingsQuery').value===''"));
    assert.equal(prompts,i);
    assert.equal(reloads,i);
    assert.notEqual(wc.getOSProcessId(),old);
    console.log(JSON.stringify({attempt:i,reason:details.reason,old,newPid:wc.getOSProcessId(),prompts,reloads}));
  }
  events.emit('closed');
}

async function verifyBackground(win, read) {
  const net = require('node:net');
  const Manager = require('../src/proxy/route-manager');
  const manager = new Manager();
  const listen = server => new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
  const upstream = net.createServer();
  const proxyPort = await listen(upstream);
  const spare = net.createServer();
  const routePort = await listen(spare);
  await new Promise(resolve=>spare.close(resolve));
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  async function until(condition) {
    for (let n=0;n<100;n++) { if (await read(condition)) return; await wait(40); }
    throw Error('Not observed: '+condition);
  }
  let reads = 0, client, peer, lastStats;
  ipcMain.removeHandler('live-connections');
  ipcMain.handle('live-connections',()=>{
    reads++;
    return {rows:manager.connections(),hits:[]};
  });
  manager.on('stats',(routeId,stats)=>{
    lastStats=stats;
    win.webContents.send('route-stats',[{routeId,...stats}]);
  });
  try {
    await manager.start({id:'r0',kind:'http',localPort:routePort,hops:[{type:'socks5',host:'127.0.0.1',port:proxyPort}]});
    const pending = new Promise(resolve=>upstream.once('connection',sock=>sock.once('data',()=>resolve(sock))));
    client = net.connect(routePort,'127.0.0.1');
    client.on('error',()=>{});
    client.write('CONNECT demo.example:443 HTTP/1.1\r\nHost: demo.example:443\r\n\r\n');
    peer = await pending;
    win.showInactive();
    await until('!document.hidden');
    await read("showTab('monitor')");
    await until("$('flowList').textContent.includes('連線上游中')");
    win.hide();
    await until('document.hidden');
    const before = reads;
    peer.destroy();
    await wait(1850);
    const hidden = await read("$('flowCount').textContent");
    console.log({hidden,backend:manager.connections().length,connections:lastStats.connections,hiddenPolls:reads-before});
    assert.equal(lastStats.connections,0);
    assert.equal(manager.connections().length,0);
    assert.match(hidden,/^0 /);
    assert.equal(reads,before);
    win.showInactive();
    await until("!document.hidden && $('flowCount').textContent.startsWith('0 ')");
    await wait(250);
    assert(reads>before,'no immediate foreground refresh');
    console.log('Fresh foreground snapshot, background zero verified');

    // Hold one response while one of two routes closes.
    const sample = id=>({route:id,host:id+'.example',port:443,phase:'connecting',start:Date.now()});
    let release, snapshot = [sample('r0'),sample('r1')];
    ipcMain.removeHandler('live-connections');
    ipcMain.handle('live-connections',()=>new Promise(resolve=>{
      const rows = snapshot.slice();
      release = ()=>resolve({rows,hits:[]});
    }));
    const request = async () => {
      release = null;
      await read("window.dispatchEvent(new Event('focus'))");
      for (let n=0;!release && n<100;n++) await wait(20);
      assert(release);
    };
    await request();
    win.webContents.send('route-stats',[{routeId:'r0',connections:0}]);
    release();
    await until("$('flowList').textContent.includes('r1.example')");
    assert(!await read("$('flowList').textContent.includes('r0.example')"));
    await read("$('flowPause').click()");
    win.hide();
    await until('document.hidden');
    snapshot = [];
    win.webContents.send('route-stats',[{routeId:'r1',connections:0}]);
    win.showInactive();
    await until('!document.hidden');
    assert(await read("$('flowList').textContent.includes('r1.example')"));
    ipcMain.removeHandler('live-connections');
    ipcMain.handle('live-connections',()=>({rows:snapshot,hits:[]}));
    await read("$('flowPause').click()");
    await until("$('flowCount').textContent.startsWith('0 ')");
    snapshot = [sample('r0'),sample('r1')];
    await read("window.dispatchEvent(new Event('focus'))");
    await until("$('flowCount').textContent.startsWith('2 ')");
    win.webContents.send('route-status',[{id:'r0',running:true}]);
    await until("$('flowCount').textContent.startsWith('1 ')");
    assert(await read("$('flowList').textContent.includes('r0.example')"));
    console.log('Late responses, multiple routes, manual pause and route stop passed');
  } finally {
    client?.destroy(); peer?.destroy(); upstream.close(); await manager.stopAll(); win.hide();
  }
}

async function run() {
  if (!idle) await storageTest();
  const backgroundQA = process.env.RELAY_MONITOR_QA === '1';
  const size = idle ? { width:1120, height:760, frame:false } : { width:900, height:700, frame:false };
  const win = new BrowserWindow({ ...size, show: false, skipTaskbar:backgroundQA, focusable:!backgroundQA, paintWhenInitiallyHidden: !backgroundQA && !process.env.RELAY_HIDDEN_ONLY,
    webPreferences: { preload: path.resolve(__dirname, '../preload.js'), backgroundThrottling: !!idle || backgroundQA, sandbox: true, offscreen: !idle && !backgroundQA }
  });
  if (!idle) {
    // Keep hidden-window resize frames flowing on headless Windows runners.
    win.webContents.on('paint', () => {});
    require('../src/main/state').state.mainWindow = win;
    require('../src/main/window').registerIpc(ipcMain);
  }
  const read = expression => win.webContents.executeJavaScript(expression);
  const errors = [];
  win.webContents.on('console-message', (_, detail) => { if (detail.level === 'error') errors.push(detail.message); });
  await win.loadFile(path.resolve(__dirname, '../renderer/index.html'));
  for (let i = 0; i < 100 && !await read('!!window.__boot.restLoaded'); i++) await new Promise(resolve => setTimeout(resolve, 30));
  assert(await read('!!window.__boot.restLoaded'));
  if (backgroundQA) {
    await verifyBackground(win,read);
    assert.deepEqual(errors,[]);
    return;
  }
  if (!idle && process.env.RELAY_CRASH_QA === '1') {
    await verifyRendererRecovery(win,read);
    assert.deepEqual(errors,[]);
    return;
  }
  if (idle && process.env.RELAY_HIDDEN_ONLY) {
    assert.equal(await read('document.hidden'),true);
    const started = Date.now(), samples = [];
    const milestones = [24,48].filter(h=>h*3600<idle);
    for (let i = 0; ; i++) {
      const processes = app.getAppMetrics().map(p => ({
        id:p.pid, cpu:p.cpu.cumulativeCPUUsage, privateKiB:p.memory.privateBytes, rssKiB:p.memory.workingSetSize
      }));
      const sample = {i,elapsed:Date.now()-started,processes,errors:errors.length};
      samples.push(sample);
      console.log(JSON.stringify(sample));
      assert.deepEqual(errors, []);
      if (process.env.RELAY_IDLE_REPORT && milestones.length && sample.elapsed>=milestones[0]*3600000) {
        const hours=milestones.shift();
        const report=require('./idle-report').summarizeIdle(samples);
        fs.writeFileSync(process.env.RELAY_IDLE_REPORT+'.'+hours+'h.json',JSON.stringify(report,null,2),{flag:'wx'});
      }
      if (Date.now()-started >= idle*1000) break;
      if (i && i % 10 === 0) await read("['home','servers','logs','settings','inbox','dashboard'].forEach(tab=>showTab(tab))");
      await new Promise(resolve => setTimeout(resolve, 60000));
    }
    if (process.env.RELAY_IDLE_REPORT) {
      const report = require('./idle-report').summarizeIdle(samples);
      fs.writeFileSync(process.env.RELAY_IDLE_REPORT,JSON.stringify(report,null,2),{flag:'wx'});
    }
    return;
  }
  if (idle) {
    await measureIdle(win, read);
    assert.deepEqual(errors, []);
    return;
  }
  assert.match(await read("$('proxyNow').textContent"), /工作.*10810/);
  const headerGeometry = () => read(`['quickSearch','inboxBtn','btnTheme','btnMin','btnMax'].map(id=>{
    const box=$(id).getBoundingClientRect();
    return [box.x,box.y,box.width,box.height];
  })`);
  await read("window.__boot.privateValue='secret sample';window.api.health('start')");
  assert(await read("window.api.health('snapshot').then(d=>d.samples.length===1 && d.until>Date.now())"));
  assert(!await read("diagnosticSummary().includes('secret sample')"));
  await read("delete window.__boot.privateValue;ruleWarnings.set('stale','sample');report.rows=[{}]");
  win.webContents.send('desktop-memory-pressure');
  assert(await read("!ruleWarnings.has('stale') && !report.rows.length"));
  assert(await read("window.api.health('clear').then(d=>!d.samples.length && !d.until)"));
  const initialHeader = await headerGeometry();
  await read("ses('r0').series=new TrafficHistory(10); ses('r0').series.add(8,9); ses('r0').upT=9000");
  win.webContents.send('desktop-resumed',120000);
  assert(await read("ses('r0')._pu===9000 && ses('r0').series.values===null && ses('r0').up===0"));
  win.webContents.send('window-maximized',true);
  assert.equal(await read("$('btnMax').getAttribute('aria-label')"),'還原視窗');
  win.webContents.send('window-maximized',false);
  assert.equal(await read("$('btnMax').title"),'最大化');

  assert(initialHeader.every(([,y,,h]) => Math.abs(y+h/2-28) <= 1));
  assert(await read(`(() => {
    const centers = ['.app-brand svg','#collapseRail svg','#tabseg button svg'].map(selector=>{
      const box=document.querySelector(selector).getBoundingClientRect();
      return box.x + box.width/2;
    });
    return Math.max(...centers)-Math.min(...centers) <= 1;
  })()`));
  assert.equal(logReads, 0);
  assert(await read("!$('logList') && !$('spEngineBtn') && !$('setTestHost')"));
  assert.equal(await read("$('powerBtn').dataset.state"), 'running');
  assert(await read(`(() => {
    const list = $('routeList'), row = list.firstElementChild, button = row.querySelector('[data-act=edit]');
    button.focus();
    renderSidebar();
    return row === list.firstElementChild && document.activeElement === button;
  })()`));
  assert.deepEqual(await read(`(() => {
    const list = $('routeList'), row = list.lastElementChild;
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',bubbles:true,cancelable:true}));
    const result = [state.sel, document.activeElement.dataset.rid, list.querySelectorAll('[aria-pressed=true]').length];
    list.firstElementChild.click();
    return result;
  })()`), ['r1','r1',1]);
  assert.deepEqual(await read(`(() => {
    const s = ses(state.sel), original = s.series;
    s.series = new TrafficHistory(10);
    for (const value of [0,0,0,65536,0,0,0]) s.series.add(0,value);
    updateTraffic();
    const points = $('lineDown').getAttribute('points').split(' ').map(point => Number(point.split(',')[1]));
    s.series = original;
    updateTraffic();
    return points;
  })()`), [88,88,10,88,88]);
  assert.equal(await read("document.getAnimations().filter(a=>a.effect.getTiming().iterations===Infinity).length"), 0);
  assert.deepEqual(await read("var seriesTest=new TrafficHistory(3); for(let i=0;i<7;i++) seriesTest.add(i,0); seriesTest.recent(3).map(p=>p.up)"), [4,5,6]);
  assert.deepEqual(await read(`var quietTest=new TrafficHistory(3);
    quietTest.add(10,0); quietTest.add(0,0); quietTest.add(0,0); quietTest.add(0,0);
    [quietTest.silent,...quietTest.recent(3).map(p=>p.up)]`), [3,0,0,0]);
  assert.deepEqual(await read(`quietTest.add(7,0);
    [quietTest.silent,...quietTest.recent(3).map(p=>p.up)]`), [0,0,0,7]);
  assert.deepEqual(await read(`(() => {
    const s=ses(state.sel), original=s.status, states=[];
    for (const status of ['connecting','running','closing','connecting','failing',original]) {
      s.status=status;
      updatePower();
      states.push($('powerBtn').hasAttribute('data-feedback'));
    }
    return states;
  })()`), [false,true,false,false,true,false]);
  await read("togglePower('r0')");
  assert(await read("ses('r0').status === 'running' && state.sys"));
  await read("openRoute('r1'); $('rdLabel').value='草稿'; $('rdLabel').dispatchEvent(new Event('input',{bubbles:true}))");
  assert(await read("checkDraft() && $('rdSave').classList.contains('modified')"));
  assert(await read(`(() => {
    const original = window.confirm;
    try {
      window.confirm = () => false;
      return showTab('settings') === false && state.routeSheet && $('rdLabel').value === '草稿';
    } finally { window.confirm = original; }
  })()`), 'Cancelled navigation should preserve the draft');
  await read("$('rdLabel').value='改名'; saveRouteSheet()");
  assert(await read("!draftWatch && !state.routeSheet"));
  assert.equal(routes[1].label, '改名');
  assert.equal(starts, 0);
  await read("showTab('split'); if(refreshSplit()!==refreshSplit()) throw Error('duplicate view load'); refreshSplit()");
  const count = await read("document.querySelectorAll('[data-srid]').length");
  assert(count > 0 && count < 60);
  assert(await read("var wrapTest=$('spTableWrap'); wrapTest.scrollTop=wrapTest.scrollHeight; wrapTest.onscroll(); !!document.querySelector('[data-srid=x4999]')"));
  const ms = await read("var beginTest=performance.now(); state.splitSearch='目的地 4789'; renderSplitRules(); performance.now()-beginTest");
  assert(await read("!!document.querySelector('[data-srid=x4789]')"));
  await read("document.querySelector('[data-sact=pick]').click(); [...$('ruleActions').children].find(b=>b.textContent==='複製').click(); splitQueue");
  assert.equal(split.rules.length, 5001);
  assert.equal(split.rules.at(-1).on, false);
  await read("[...$('ruleActions').children].find(b=>b.textContent==='復原上次修改').click(); splitQueue");
  assert.equal(split.rules.length, 5000);
  await read("showTab('servers'); showTab('settings')");
  assert(await read("document.querySelector('[data-sw=mcp]')?.getAttribute('aria-checked')==='false' && $('mcpCopy').disabled"));
  for (let i=0; i<50 && !await read("$('setUpdate').hidden"); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert(await read("$('setUpdate').hidden && $('setVersion').textContent.includes('免安裝版')"));
  await read("[...$('settingsCategories').children].find(b=>b.textContent==='MCP').click()");
  assert(await read("$('appearance').hidden && !$('mcpCopy').closest('.settings-group').hidden && $('healthPanel').hidden"));
  const copied = await read(`(async()=>{
    const original = copyText;
    let text;
    try {
      copyText = async value => { text = value; };
      await updateMcp(true);
      $('mcpFormat').value = 'toml';
      await $('mcpCopy').onclick();
      await updateMcp(false);
      return text;
    } finally { copyText = original; }
  })()`);
  assert.equal(copied, '[mcp_servers.relayclient]\ncommand = "node"\nargs = ["C:\\\\QA Test\\\\relay.cjs"]\n\n[mcp_servers.relayclient.env]\nQA = "demo"');
  assert(await read("$('mcpCopy').disabled && $('mcpFormat').disabled"));
  await read("$('settingsQuery').value='no-results-qa'; $('settingsQuery').dispatchEvent(new Event('input'))");
  assert(await read("!$('settingsEmpty').hidden && !document.querySelector('.settings-group:not([hidden])')"));
  await read("$('settingsEmpty').querySelector('button').click()");
  assert(await read("$('settingsEmpty').hidden && !$('appearance').hidden && $('settingsQuery').value===''"));
  await read("$('settingsQuery').value='快捷鍵'; $('settingsQuery').dispatchEvent(new Event('input'))");
  assert(await read("$('appearance').hidden && !$('keyRows').parentElement.hidden"));
  await read("$('settingsQuery').value=''; $('settingsQuery').dispatchEvent(new Event('input'))");
  await read("showTab('logs'); showTab('dashboard')");
  assert(await read("!insightsTimer"));
  assert.equal(logReads, 1);
  assert(await read("!$('logList').childElementCount && !logView && !$('view-servers').childElementCount && !$('spRulesTable').childElementCount"));
  await read("showTab('home'); displayInsights('home')");
  assert(await read("!!$('details')"), await read("$('view-home').textContent.slice(0,120)"));
  assert(await read("document.querySelectorAll('#view-home .metric-link').length===4 && $('tabseg').querySelector('[aria-selected=true]').dataset.short==='總覽'"));
  await read("document.querySelector('[data-card=nodes] button').click()");
  assert.equal(await read('state.tab'), 'servers');
  const snap = async name => {
    if (!process.env.RELAY_QA_SHOTS) return;
    await new Promise(resolve=>setTimeout(resolve,200));
    fs.writeFileSync(path.join(process.env.RELAY_QA_SHOTS,name+'.png'),(await win.webContents.capturePage()).toPNG());
  };
  await read("$('srvMode').click()");
  assert(await read("!!document.querySelector('#serverGrid.cards [data-server]')"));
  await snap('cards');
  await read("$('srvMode').click(); showTab('diagnostics'); renderDiagnostics()");
  assert(await read("$('portRows').textContent.includes('占用')"));
  assert(await read("$('portRows').textContent.includes('連線逾時') && $('runtimeSummary').textContent.includes('1 條路由')"));
  await snap('checks');
  await read('void attemptSplitEngineStart()');
  for(let i=0;i<50 && !await read("!!document.querySelector('dialog[open]')");i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert(await read("document.querySelector('dialog[open]').textContent.includes('預設代理最近連線失敗')"));
  await read("document.querySelector('dialog[open] button[value=cancel]').click()");
  assert.equal(await read("state.splitEngine"),'off');
  await read("state.settings.testTarget={host:'example.org',port:443};renderDiagnostics()");
  await read("document.querySelector('.probe').onclick()");
  assert(await read("$('portRows').textContent.includes('42 ms')"));
  await read("showTab('monitor')");
  await new Promise(resolve=>setTimeout(resolve,150));
  assert(await read("$('flowList').textContent.includes('sample.exe')"));
  assert(await read("$('flowList').textContent.includes('連線上游中')"));
  await snap('monitor');
  await read("$('flowSearch').value='no-match'; $('flowSearch').dispatchEvent(new Event('input'))");
  assert(await read("!!$('flowAction')"));
  await read("$('flowAction').click();$('flowPrivacy').click()");
  assert(await read("!$('view-monitor').innerHTML.includes('sample.exe') && ! $('view-monitor').innerHTML.includes('demo.example')"));
  await read("$('flowPrivacy').click(); $('flowHistory').click()");
  assert(await read("$('flowList').textContent.includes('第 2 條')"));
  await read("document.querySelector('[data-create]').click()");
  assert(await read("state.splitDraft.when.dest.value==='demo.example' && state.splitDraft.when.app.value==='sample.exe'"));
  await read("closeSplitSheet();showTab('home'); displayInsights('home')");
  assert(await read("$('serviceSummary').textContent.includes('最近連線失敗')"));
  await snap('summary');
  if (process.env.RELAY_QA_SHOTS) {
    win.setSize(1280,800);
    await read("setTheme('淺色');showTab('home');displayInsights('home')");
    await snap('wide');
    await read("openOpsSettings('MCP')");
    await snap('mcp');
    win.setSize(800,550);
    await read("showTab('monitor')");
    await snap('narrow');
    win.setSize(900,700);
    await read("setTheme('深色');showTab('home');displayInsights('home')");
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.deepEqual(await headerGeometry(), initialHeader);
  await read("ses('r0').series=new TrafficHistory(200);ses('r0').series.add(512,1024);$('trendLive').click()");
  assert(await read("$('liveChart').textContent.includes('1.0 KB/s')"));
  assert(await read("!$('liveChart').hidden && $('weekChart').hidden && !!$('liveChart').querySelector('svg')"));
  await read("$('trendWeek').click()");
  const originalSplit = structuredClone(split);
  split.rules = [{id:'broken',target:'old',when:{app:{match:'name',value:'demo.exe'}}}];
  split.defaultTarget = 'old';
  await read("openCheckup()");
  assert.equal(await read("document.querySelectorAll('#checkBody .check-row').length"),2);
  await read(`$('checkAll').click(); const targetQA = document.querySelector('#checkBody select');
    targetQA.value='r0';targetQA.dispatchEvent(new Event('change'));$('reviewRepair').click()`);
  assert.equal(split.defaultTarget,'old');
  assert(await read("$('checkBody').textContent.includes('10810')"));
  await read("$('backToCheck').click(); $('reviewRepair').click(); $('confirmRepair').onclick()");
  assert.equal(split.defaultTarget,'r0');
  assert.equal(split.rules[0].target,'r0');
  assert(await read("$('healthSummary').textContent.includes('通過') && !!$('repairUndo')"));
  await read("$('repairUndo').click();$('confirmRepair').onclick()");
  assert.equal(split.rules[0].target,'old');
  assert.equal(split.defaultTarget,'old');
  assert(await read("$('healthSummary').textContent.includes('2 項')"));
  await read("$('checkClose').click()");
  await new Promise(resolve=>setTimeout(resolve,50));
  const beforeRoutes = routes.splice(0);
  await read('openCheckup()');
  assert(await read("!!$('newCheckRoute') && !$('reviewRepair') && !$('checkAll')"));
  await read("$('checkClose').click()");
  routes.push(...beforeRoutes);
  delete split.defaultTarget;
  delete split.globalTarget;
  Object.assign(split,originalSplit);
  await read("window.api.getSplit().then(applySplit); refreshCheckup()");
  await read("document.querySelector('#homeRoutes [data-inspect=r1]').click()");
  assert.equal(await read("state.sel"), 'r1');
  assert.equal(await read("$('routeQuery').value='10810';renderSidebar();$('routeList').querySelectorAll('[data-rid]').length"), 1);
  await read("clearRouteQuery(); renderSidebar()");
  await read("showTab('usage'); displayInsights('usage')");
  assert.match(await read("$('view-usage').textContent"), /工作/);
  await read(`document.querySelector('#view-usage [data-span="1"]').click()`);
  assert.equal(await read("$('reportUnit').value"), 'hour');
  assert.equal(await read(`var areaQA=document.querySelector('#view-usage .trend-area');
    areaQA.dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}));
    areaQA.getAttribute('aria-valuenow')`), '1');
  await read("showTab('archive'); showVersions()");
  assert(await read("!!$('saveVersion')"));
  await read("openCommands(); $('cmdQuery').value = '工作'; $('cmdQuery').oninput(); $('cmdResults').firstElementChild.click()");
  assert.equal(await read("state.tab"), 'dashboard');
  const loadMs = await read(`var tLoad = performance.now();
    state.servers = Array.from({length:1000}, (_,i) => ({id:'s'+i,name:'server '+i,host:'example.org',port:80}));
    showTab('servers'); performance.now()-tLoad`);
  assert.equal(await read("document.querySelectorAll('[data-server]').length"),60);
  assert.equal(await read("document.querySelector('[data-bulk=all]').click();serverSelection.size"),1000);
  const ruleMs = await read(`var tRules = performance.now(); state.splitSearch='';
    state.splitRules = Array.from({length:10000}, (_,i) => ({id:'large'+i,name:'rule '+i,target:'direct', when:{port:String(i+1)}}));
    renderSplitRules(); performance.now()-tRules`);
  assert(await read("document.querySelectorAll('[data-srid]').length < 60"));
  assert(loadMs < 2500 && ruleMs < 2500, 'Excessive large-list latency');
  console.log(JSON.stringify({ server1000Ms: loadMs, rule10000Ms: ruleMs }));
  await read("showTab('inbox'); recordNotice('test'); recordNotice('test')");
  assert.equal(await read('notices[0].count'), 2);
  await read("recordNotice('warning','var(--amber)');$('severity').value='amber';renderInbox()");
  assert.equal(await read("document.querySelectorAll('#noticeList .rc-item').length"),1);
  await read("document.querySelector('#noticeList button').click();$('onlyUnread').checked=true;renderInbox()");
  assert.equal(await read("document.querySelectorAll('#noticeList .rc-item').length"),0);
  await read("state.logs=[{time:new Date().toISOString(),message:'private text',source:'system',level:'error'}]");
  assert(!await read("diagnosticSummary().includes('private text')"));
  await read(`state.splitRules = [
    {id:'a',target:'direct',when:{port:'443'}},
    {id:'b',target:'block',when:{port:'443',network:'tcp'}},
    {id:'c',target:'gone',when:{port:'80'}}
  ]; renderRuleTools()`);
  assert.match(await read("ruleWarnings.get('b')"), /第 1 條已涵蓋/);
  assert.equal(await read("ruleWarnings.get('c')"), '目標無效');
  await read("state.routes=[]; state.servers=[]; renderSidebar(); showTab('dashboard'); $('goalPick').children[1].click()");
  assert.match(await read("$('goalHelp').textContent"), /新增程式規則/);
  assert.deepEqual(errors, []);
  await read('showSummary(true)');
  assert.deepEqual(win.getSize(), [340,132]);
  assert(win.isAlwaysOnTop());
  assert(await read("!!$('miniMin') && $('miniMin').getAttribute('aria-label')==='最小化'"));
  assert(await read("getComputedStyle($('app')).display === 'none' && !$('summaryMode').innerText.includes('10810')"));
  await read("$('showWorkspace').onclick()");
  assert.deepEqual(win.getSize(), [900,700]);
  assert(!win.isAlwaysOnTop());
  assert(await read('window.api.resources().then(m=>m.memory>0 && m.uptime>0)'));
  for (let i = 0; i < 60 && await read('window.innerWidth') !== 900; i++) {
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(await read("document.querySelector('.titlebar').offsetWidth"),900);
  assert.deepEqual(errors, []);
  if (soak) {
    await read("state.routes=Array.from([0,1],i=>({id:'r'+i,label:'QA '+i,hops:['s1'],localPort:10810+i}));state.sel='r0'");
    const deadline = Date.now() + soak * 1000;
    let iteration = 0;
    while (Date.now() < deadline) {
      await read("showTab('dashboard'); showTab('servers'); showTab('logs'); showTab('split'); refreshSplit()");
      if (++iteration % 30 === 1 || deadline - Date.now() <= 1100) {
        const metrics = app.getAppMetrics().map(p => ({
          type:p.type, cpu:p.cpu.percentCPUUsage, kb:p.memory.workingSetSize, privateKB:p.memory.privateBytes
        }));
        const privateMiB = metrics.every(p => p.privateKB != null)
          ? metrics.reduce((sum, p) => sum + p.privateKB, 0) / 1024 : null;
        const nodes = await read("document.getElementsByTagName('*').length");
        const heap = await read("performance.memory?.usedJSHeapSize");
        console.log(JSON.stringify({ iteration, metrics, privateMiB, nodes, heap }));
        assert.deepEqual(errors, []);
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  console.log(JSON.stringify({ boot: await read('window.__boot'), rows: count, filterRenderMs: ms }));
}

const soak = Math.max(0, Math.min(259200, Number(process.env.RELAY_QA_SECONDS) || 0));
const idle = Math.max(0, Math.min(259200, Number(process.env.RELAY_IDLE_SECONDS) || 0));
const timeout = setTimeout(() => app.exit(1), idle ? 65000 + idle * 1100 : 40000 + soak * 1000);
app.whenReady().then(run).then(() => { clearTimeout(timeout); app.exit(0); })
  .catch(err => { console.error(err); app.exit(1); });
