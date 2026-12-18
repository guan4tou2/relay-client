const { connectViaChain } = require('../proxy/connect');
const { rememberProbe, runtimeHealth } = require('./runtime-health');
const hits = [];
function hit(conn, route, rule) {
  hits.unshift({ at:Date.now(), dest:conn.host.slice(0,300), exe:conn.exe || '', route, rule,
    builtin:conn.info?.kind === 'lan' });
  if (hits.length > 300) hits.pop();
}
async function ports({config, runningRoutes, checkPortFree}) {
  const active = runningRoutes();
  const result = [];
  const checked = new Map();
  for (const r of config.getRoutes()) {
    const port = Number(r.localPort);
    const owner = active.find(a => Number(a.localPort) === port);
    let status = 'invalid';
    if (owner) status = owner.id === r.id ? 'running' : 'occupied';
    else if (Number.isInteger(port) && port > 0 && port <= 65535) {
      if (!checked.has(port)) checked.set(port, await checkPortFree(port));
      status = checked.get(port) ? 'free' : 'occupied';
    }
    result.push({ id:r.id, port, status });
  }
  return result;
}
async function testChain({config, resolveRoute}, id, connect = connectViaChain) {
  const route = config.getRoutes().find(r => r.id === id);
  if (!route || !route.hops?.length) return { error:'請先設定路由串鏈' };
  const target = config.getSettings().testTarget;
  if (!target?.host || !Number.isInteger(target.port) || target.port < 1 || target.port > 65535)
    return { error:'請先在設定中指定測試目標與連接埠' };
  const {hops} = resolveRoute(route);
  if (hops.length !== route.hops.length) return { error:'串鏈缺少伺服器，請編輯路由' };
  const start = Date.now();
  try {
    const socket = await connect(hops, target);
    socket.destroy();
    rememberProbe(route,{ok:true});
    return { ms:Date.now()-start };
  } catch (err) {
    rememberProbe(route,{ok:false,reason:require('../proxy/flows').failureCode(err)});
    return { error:/timeout|timed out|逾時/i.test(err.message) ? '連線逾時' : '連線失敗，請檢查上游與目標' };
  }
}

// Only resolve loopback clients for the open connections view. Never request command lines.
let owners = new Map(), updated = 0, pending = false;
function localApps(rows) {
  if (process.platform !== 'win32' || !rows.length || pending || Date.now()-updated < 5000) return;
  const ports = [...new Set(rows.map(r => r.localPort).filter(Number.isInteger))];
  if (!ports.length) return;
  pending = true;
  const script = 'Get-NetTCPConnection -RemoteAddress 127.0.0.1 -RemotePort '+ports.join(',')+
    ' -State Established -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if($p){ Write-Output ($_.LocalPort.ToString()+"/"+$_.RemotePort.ToString()+" "+$p.ProcessName+".exe") } }';
  require('node:child_process').execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    { windowsHide:true, timeout:8000 }, (_err,out) => {
      const next = new Map();
      for (const line of out.split(/\r?\n/)) {
        const match = line.match(/^(\d+\/\d+) (.+)$/);
        if (match) next.set(match[1],match[2]);
      }
      owners = next; updated = Date.now(); pending = false;
    });
}
function register(ipc, deps) {
  ipc.handle('runtime-health', () => {
    const defs = deps.config.getRoutes();
    return runtimeHealth(deps.config,deps).map((row,i)=>({...row,id:defs[i].id}));
  });
  ipc.handle('port-health', () => ports(deps));
  ipc.handle('test-chain', (_e,id) => testChain(deps,id));
  ipc.handle('live-connections', async () => {
    const rows = await deps.getRouteManager()?.connections() || [];
    const now = Date.now();
    while (hits.length && now-hits[hits.length-1].at>300000) hits.pop();
    const listeners = new Map(deps.runningRoutes().map(r=>[r.id,r.localPort]));
    for (const row of rows) row.localPort = listeners.get(row.route);
    localApps(rows);
    for (const row of rows) {
      row.exe = Date.now()-updated < 12000 ? owners.get(row.source+'/'+row.localPort) || '' : '';
      const candidates = hits.filter(h => h.route === row.route && h.dest === row.host+':'+row.port &&
        Math.abs(h.at-row.start) < 3000);
      if (candidates.length === 1 && (!row.exe || /^sing-box(\.exe)?$/i.test(row.exe))) row.related = candidates[0];
    }
    return { rows, hits:hits.slice() };
  });
}
module.exports = { register, hit, ports, testChain };
