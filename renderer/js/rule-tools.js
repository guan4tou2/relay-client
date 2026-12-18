'use strict';

let ruleSearchTimer, ruleUndo = null;
const ruleSelection = new Set(), ruleWarnings = new Map();

function commitRules(rules, undo = false) {
  ruleUndo = undo ? null : state.splitRules;
  ruleSelection.clear();
  state.splitRules = rules;
  updateSplit();
  return persistSplit({ rules });
}

function renderRuleTools() {
  const panel = $('ruleActions');
  const rules = state.splitRules;
  const active = rules.filter(r => r.on !== false);
  const targets = new Set(['direct', 'block', ...state.routes.filter(r => r.enabled !== false).map(r => r.id)]);
  const seen = new Map();
  const ids = new Set();
  ruleWarnings.clear();
  rules.forEach((r, i) => {
    ids.add(r.id);
    if (!targets.has(r.target)) ruleWarnings.set(r.id, '目標無效');
    if (r.on === false) return;
    if (missingTags(r).length) { ruleWarnings.set(r.id, '缺少規則庫'); return; }
    // At most four independent AND fields. A previous rule with a subset of
    // identical constraints also matches every request accepted by this one.
    const when = rWhen(r);
    const parts = ['app', 'dest', 'port', 'network'].filter(k => when[k]).map(k => {
      const v = when[k];
      return JSON.stringify([k, typeof v === 'object' ? [v.match, v.value] : v]);
    });
    if (!parts.length) return;
    const key = parts.join('|');
    let prior = seen.get(key);
    for (let mask = 1; mask < (1 << parts.length) - 1; mask++) {
      const subset = parts.filter((_, j) => mask & (1 << j)).join('|');
      const hit = seen.get(subset);
      if (hit && (!prior || hit < prior)) prior = hit;
    }
    if (prior && !ruleWarnings.has(r.id)) ruleWarnings.set(r.id, '第 ' + prior + ' 條已涵蓋');
    if (!seen.has(key)) seen.set(key, i + 1);
  });
  for (const id of ruleSelection) if (!ids.has(id)) ruleSelection.delete(id);
  const n = ruleSelection.size;
  const actions = n ? ['取消選取', '啟用', '停用', '移至頂端', '移至底部', '複製', '刪除'] : [];
  if (rules.length) actions.unshift('全選篩選結果');
  if (ruleUndo) actions.push('復原上次修改');
  panel.hidden = !actions.length;
  panel.innerHTML = `<span>共 ${rules.length} · 啟用 ${active.length} · 停用 ${rules.length - active.length} · 待處理 ${ruleWarnings.size} · 已選 ${n}</span>` +
    actions.map(a => '<button>' + a + '</button>').join('');
  panel.onclick = async e => {
    if (e.target.tagName !== 'BUTTON') return;
    const action = e.target.textContent;
    if (action === '復原上次修改') return commitRules(ruleUndo, true);
    if (action === '全選篩選結果' || action === '取消選取') {
      ruleSelection.clear();
      if (action === '全選篩選結果') splitVisibleRules().forEach(r => ruleSelection.add(r.id));
      return renderSplitRules();
    }
    const selected = rules.filter(r => ruleSelection.has(r.id));
    const rest = rules.filter(r => !ruleSelection.has(r.id));
    if (action === '刪除') {
      if (await askAction('刪除選取的 ' + n + ' 條規則？', '<p>包含篩選後隱藏的選取項目。可復原一次。</p>', '確認刪除')) {
        if (rules !== state.splitRules) return flash('規則已變更，請重新確認');
        commitRules(rest);
      }
    } else if (action === '移至頂端') commitRules(selected.concat(rest));
    else if (action === '移至底部') commitRules(rest.concat(selected));
    else if (action === '複製') commitRules(rules.concat(selected.map(r => ({
      ...r, id: 'r-' + crypto.randomUUID(), name: (r.name || '規則') + ' 副本', on: false
    }))));
    else commitRules(rules.map(r => ruleSelection.has(r.id) ? { ...r, on: action === '啟用' } : r));
  };
}
