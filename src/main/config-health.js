'use strict';
const { createHash } = require('node:crypto');

// Shared by MCP and the desktop. Diagnostics contain positions, never names,
// addresses, app paths, or raw IDs. No DNS requests or connection tests.
function inspectConfig(routes, split, serverIds) {
  const servers = new Set(serverIds);
  const enabled = new Set();
  const byId = new Set();
  const ports = new Map();
  const issues = [];
  const invalid = new Set();
  const report = (i, issue) => {
    invalid.add(i);
    issues.push({ issue, route: 'route-' + (i + 1) });
  };
  routes.forEach((r, i) => {
    byId.add(r.id);
    if (!Array.isArray(r.hops) || !r.hops.length) report(i, 'empty_chain');
    else if (r.hops.some(id => !servers.has(id))) report(i, 'missing_server');
    if (!Number.isInteger(r.localPort) || r.localPort < 1 || r.localPort > 65535) {
      report(i, 'invalid_port');
    } else if (r.enabled !== false) {
      const first = ports.get(r.localPort);
      if (first !== undefined) {
        invalid.add(first);
        report(i, 'duplicate_port');
      } else ports.set(r.localPort, i);
    }
    if (r.enabled !== false && r.id && !['direct','block'].includes(r.id)) enabled.add(r.id);
  });
  const check = (id, kind, rule = 0) => {
    if (kind !== 'global_route' && (id === 'direct' || (rule && id === 'block'))) return;
    if (enabled.has(id)) return;
    const issue = (byId.has(id) ? 'disabled_' : 'missing_') + kind;
    issues.push(rule ? { issue, rule } : { issue });
  };
  split.rules.forEach((r,i) => check(r.target, 'route', i+1));
  check(split.defaultTarget, 'default_route');
  if (split.mode === 'global' || split.globalTarget) check(split.globalTarget, 'global_route');
  const choices = routes.filter((r,i) => enabled.has(r.id) && !invalid.has(i));
  return { issues, choices };
}

function repairKey(problem) {
  if (problem.rule) return 'rule-' + problem.rule;
  if (problem.issue.endsWith('_default_route')) return 'defaultTarget';
  if (problem.issue.endsWith('_global_route')) return 'globalTarget';
  return null;
}

function createConfigHealth(config, reload) {
  let undo = null;
  let busy = false;
  function snapshot() {
    const routes = config.getRoutes();
    const split = config.getSplit(false);
    const servers = config.getServerIds();
    const version = createHash('sha256').update(JSON.stringify([routes, split, servers])).digest('hex');
    return { routes, split, version, ...inspectConfig(routes, split, servers) };
  }
  function scan() {
    const { issues, choices, routes, split, version } = snapshot();
    const brief = ({ id, label, localPort }) => ({ id, label: String(label || '未命名路由'), localPort: Number(localPort) });
    return {
      version, choices: choices.map(brief), routes: routes.map(brief), ruleCount: split.rules.length,
      canUndo: undo?.version === version,
      issues: issues.map(problem => ({ ...problem, key: repairKey(problem) })),
    };
  }
  async function repair(request) {
    if (busy) throw new Error('正在套用修復');
    const current = snapshot();
    if (request?.version !== current.version) throw new Error('設定已有變動，請重新檢查');
    const { split, choices, issues } = current;
    let patch;
    if (request.undo === true) {
      if (undo?.version !== current.version) throw new Error('已無可復原的修復');
      patch = undo.patch;
    } else {
      const keys = new Set(issues.map(repairKey).filter(Boolean));
      const selected = request.keys;
      if (!Array.isArray(selected) || !selected.length || selected.some(k => !keys.has(k)) ||
          !choices.some(r => r.id === request.target)) throw new Error('請重新檢查修復項目與替代路由');
      const changes = new Set(selected);
      patch = {
        rules: split.rules.map((r,i) => changes.has('rule-' + (i+1)) ? { ...r, target: request.target } : r),
        defaultTarget: changes.has('defaultTarget') ? request.target : split.defaultTarget,
        globalTarget: changes.has('globalTarget') ? request.target : split.globalTarget,
      };
    }
    busy = true;
    try {
      const saved = config.saveSplit(patch);
      undo = request.undo ? null : {
        version: snapshot().version,
        patch: { rules: split.rules, defaultTarget: split.defaultTarget, globalTarget: split.globalTarget },
      };
      let engineError = '';
      try {
        const result = await reload();
        if (result && !result.ok) engineError = result.error || result.message || '引擎未套用';
      } catch (e) { engineError = e.message || '引擎未套用'; }
      return { saved, engineError };
    } finally { busy = false; }
  }
  return { scan, repair };
}

module.exports = { inspectConfig, createConfigHealth };
