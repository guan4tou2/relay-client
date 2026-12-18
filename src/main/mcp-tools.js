// 僅輸出白名單欄位。用位置代號關聯路由，避免轉交使用者自訂名稱、路徑與目的地。
const { inspectConfig } = require('./config-health');
const simulation = {
  host: { type: 'string', minLength: 1, maxLength: 253, description: 'Domain or IP, without scheme or port' },
  exe: { type: 'string', maxLength: 512 },
  port: { type: 'integer', minimum: 1, maximum: 65535 },
  network: { type: 'string', enum: ['tcp', 'udp'] },
};

const descriptions = {
  get_status: 'Read engine, system proxy and kill switch status.',
  list_routes: 'List configured routes by position, local port and running state.',
  get_traffic_stats: 'Read connection counts and bytes for the current run of each active route.',
  list_rules: 'List rule order, condition types and targets. Private values are omitted.',
  simulate_rule: 'Predict the configured path for a domain or IP without connecting to it.',
  get_diagnostics: 'Check running routes, pending and established counts, last known upstream outcomes, inactive routes and kill switch state.',
  validate_config: 'Check configuration only. Use get_diagnostics for observed upstream failures.',
};
const tools = Object.entries(descriptions).map(([name, description]) => ({
  name, description,
  inputSchema: { type: 'object', additionalProperties: false,
    ...(name === 'simulate_rule' ? { properties: simulation, required: ['host'] } : { properties: {} }) },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}));

function validArgs(name, a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return false;
  if (name !== 'simulate_rule') return !Object.keys(a).length;
  return Object.keys(a).every(k => Object.hasOwn(simulation, k))
    && typeof a.host === 'string' && /^[\p{L}\p{N}_:][\p{L}\p{N}_.:-]{0,252}$/u.test(a.host)
    && (a.exe === undefined || (typeof a.exe === 'string' && a.exe.length <= 512))
    && (a.port === undefined || (Number.isInteger(a.port) && a.port > 0 && a.port <= 65535))
    && (a.network === undefined || simulation.network.enum.includes(a.network));
}

async function query(name, args, { config, routes, engine, ks, systemProxy }) {
  const split = config.getSplit(false);
  const defs = config.getRoutes();
  const active = new Map(routes.runningRoutes().map(r => [r.id, r]));
  const ids = new Map(defs.map((r, i) => [r.id, 'route-' + (i + 1)]));
  const target = id => ['direct', 'block'].includes(id) ? id : ids.get(id) || 'missing';
  const status = () => ({
    engine: engine.getEngine()?.state || 'off', mode: split.mode, systemProxy: !!systemProxy.isEnabled(),
    killSwitchConfigured: !!config.getSettings().killSwitch, tripped: !!ks.getState().tripped,
    blocking: !!ks.getState().blocking, runningRoutes: active.size,
  });
  const list = defs.map(r => ({
    route: ids.get(r.id), localPort: Number(r.localPort), kind: r.kind === 'http' ? 'http' : 'socks5',
    hops: Array.isArray(r.hops) ? r.hops.length : 0, enabled: r.enabled !== false, running: active.has(r.id),
  }));
  switch (name) {
    case 'get_status': return status();
    case 'list_routes': return list;
    case 'get_traffic_stats': return [...active.keys()].map(id => {
      const s = routes.getTraffic(id) || {};
      return { route: ids.get(id), connections: Number(s.connections || 0),
        pending:Number(s.pending || 0), established:Number(s.established || 0),
        bytesUp: Number(s.bytesUp || 0), bytesDown: Number(s.bytesDown || 0) };
    });
    case 'list_rules': return {
      mode: split.mode, lanDirect: split.lanDirect, defaultTarget: target(split.defaultTarget),
      globalTarget: split.globalTarget ? target(split.globalTarget) : null,
      rules: split.rules.map((r, i) => ({
        rule: i + 1, enabled: r.on !== false, target: target(r.target),
        conditions: ['app', 'dest', 'port', 'network'].filter(k => !!r.when?.[k]),
      })),
    };
    case 'simulate_rule': {
      const useRules = split.mode === 'rule';
      const hit = await engine.simulateRule(useRules ? split : { ...split, rules: [] }, args);
      const dest = hit.builtin || useRules ? hit.target : split.mode === 'global' ? split.globalTarget : 'direct';
      return { mode: split.mode, builtin: !!hit.builtin, target: target(dest),
        rule: hit.ruleId == null ? null : split.rules.findIndex(r => r.id === hit.ruleId) + 1 };
    }
    case 'get_diagnostics': return { ...status(), routeHealth:require('./runtime-health').runtimeHealth(config,routes), inactiveEnabledRoutes: list.filter(r => r.enabled && !r.running) };
    case 'validate_config': return { issues: inspectConfig(defs, split, config.getServerIds()).issues };
    default: throw new Error('Unknown tool');
  }
}
module.exports = { tools, validArgs, query };
