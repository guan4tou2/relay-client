// Runtime evidence is separate from structural validation. Only expose
// allowlisted outcomes, never the endpoint, app name, credentials or raw error.
const { failureCode } = require('../proxy/flows');
const probes = new Map();
function rememberProbe(route, outcome) {
  if (probes.size >= 512) probes.delete(probes.keys().next().value);
  probes.set(route.id, { hops:JSON.stringify(route.hops), at:Date.now(), ...outcome });
}
function runtimeHealth(config, routes) {
  const active = new Set(routes.runningRoutes().map(r=>r.id));
  const servers = new Map((config.getServerTests?.() || []).map(s=>[s.id,s]));
  const split = config.getSplit(false);
  const fallback = split.mode === 'global' ? split.globalTarget : split.mode === 'direct' ? 'direct' : split.defaultTarget;
  return config.getRoutes().map((r,i)=>{
    const running = active.has(r.id);
    const stats = running ? routes.getTraffic(r.id) : null;
    const attempt = stats?.lastAttempt;
    const probe = probes.get(r.id);
    let latest = null;
    const hops = Array.isArray(r.hops) ? r.hops : [];
    for (const id of hops) {
      const s = servers.get(id);
      if (s?.latency < 0 && s.lastTest > (latest?.at || 0))
        latest = {at:s.lastTest,ok:false,reason:failureCode({message:s.lastError}),source:'server_test'};
    }
    if (probe?.hops === JSON.stringify(hops) && probe.at >= (latest?.at || 0))
      latest = {at:probe.at,ok:probe.ok,reason:probe.reason,source:'chain_test'};
    if (attempt && attempt.at >= (latest?.at || 0))
      latest = {at:attempt.at,ok:attempt.ok,reason:attempt.reason,source:'connection'};
    return {route:'route-'+(i+1), defaultRoute:r.id===fallback, running,
      pending:stats?.pending || 0, established:stats?.established || 0,
      lastResult:latest ? (latest.ok?'connected':'failed') : 'unknown',
      source:latest?.source || null, at:latest?.at || null,
      reason:latest && !latest.ok ? (['timeout','refused','dns','auth'].includes(latest.reason)?latest.reason:'connect_failed') : null};
  });
}
module.exports = {rememberProbe,runtimeHealth};
