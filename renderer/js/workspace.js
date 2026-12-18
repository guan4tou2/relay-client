'use strict';

// Native modal keeps focus and Escape handling inside the current decision.
function askAction(title, body, confirmLabel) {
  const dialog = document.createElement('dialog');
  dialog.className = 'rc-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<form method="dialog"><strong>${esc(title)}</strong>${body}
    <div class="rc-tools"><button value="cancel" formnovalidate>取消</button>
    ${confirmLabel ? '<button value="ok" class="rc-primary">' + esc(confirmLabel) + '</button>' : ''}</div></form>`;
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.onclose = () => {
      const data = dialog.returnValue === 'ok' ? new FormData(dialog.querySelector('form')) : null;
      dialog.remove(); resolve(data);
    };
    dialog.showModal();
  });
}

function routePicker(routes, selected = null) {
  return '<select name="target" required><option value="">選擇路由</option>' + routes.map(r =>
    `<option value="${esc(r.id)}" ${selected === r.id ? 'selected' : ''}>${esc(r.label)} · ${r.localPort}</option>`).join('') + '</select>';
}

let proxyVersion = 0;
function acceptProxy(snapshot) {
  if (!snapshot) return;
  proxyVersion++;
  state.sys = !!snapshot.enabled;
  state.sysPort = snapshot.targetPort;
  state.sysRoute = snapshot.routeId;
  if (snapshot.notice) flash(snapshot.notice, 'var(--amber)');
  if (state.tab === 'dashboard') updateDashboard();
  else updateOverview();
}

function updateOverview() {
  if (!$('proxyNow')) return;
  if (state.tab === 'home') syncHomeStatus();
  const route = state.routes.find(r => r.id === state.sysRoute);
  const current = curRoute();
  const proxy = $('proxyNow');
  const label = route?.label || '已啟用';
  const address = '127.0.0.1:' + state.sysPort;
  const summary = !proxyVersion ? '系統代理 · 查詢中' : state.sys
    ? `系統代理 · ${label} · ${address}` : '系統代理 · 未啟用';
  if (proxy.textContent !== summary) {
    if (proxyVersion && state.sys) {
      const name = document.createElement('span');
      name.textContent = label;
      proxy.replaceChildren('系統代理 · ', name, ' · ' + address);
    } else proxy.textContent = summary;
    proxy.title = summary;
  }
  $('proxyNow').classList.toggle('rc-on', state.sys);
  $('proxyMove').hidden = state.tab !== 'dashboard' || !state.sys || !current || current.id === state.sysRoute || ses(current.id).status !== 'running';
  if ($('sysToggle')) $('sysToggle').disabled = state.sysBusy;
  $('proxyMove').disabled = state.sysBusy;
  $('engineNow').textContent = '分流 · ' + (splitRunning() ? ({ rule: '規則', global: '全域', direct: '直連' }[state.splitMode] || '執行中') : state.splitEngine === 'starting' ? '啟動中' : '未執行');
  $('engineNow').classList.toggle('rc-on', splitRunning());
}

const pendingApplies = new Map();
function applyProblem(key, reason = '', retry = null) {
  if (reason) pendingApplies.set(key, { reason, retry });
  else pendingApplies.delete(key);
  const next = pendingApplies.values().next().value;
  $('applyNotice').hidden = !next;
  $('applyReason').textContent = next?.reason || '';
}
async function retryApply() {
  $('applyRetry').disabled = true;
  try { await pendingApplies.values().next().value?.retry(); }
  finally { $('applyRetry').disabled = false; }
}

const applyingRoutes = new Set();
async function reapplyRoute(id) {
  if (applyingRoutes.has(id)) return;
  applyingRoutes.add(id);
  flash('已儲存，正在套用…');
  try {
    const r = await window.api.routeStart(id);
    if (!r?.ok) throw new Error(r?.conflict?.body || r?.error || '啟動失敗');
    applyProblem(id);
    flash('路由設定已生效');
  } catch (e) {
    applyProblem(id, '路由已儲存，尚未套用 · ' + e.message, () => reapplyRoute(id));
  } finally { applyingRoutes.delete(id); refreshRouteStatus(); }
}

let historyLoaded = false;
async function loadHistory() {
  if (historyLoaded) return;
  historyLoaded = true;
  const start = logSeq;
  try {
    const history = await window.api.getLogs();
    const keys = new Set(history.map(l => l.seq));
    const tail = state.logs.filter(l => l.id > start && !keys.has(l.seq));
    state.logs = history.concat(tail).slice(-300).map(l => ({ ...l, id: ++logSeq }));
    if (state.tab === 'logs') renderLogList();
  } catch { historyLoaded = false; flash('讀取紀錄失敗，請重新開啟紀錄頁', 'var(--red)'); }
}

// Reuse unchanged rows across single-rule edits. The container delegates events.
const renderedRows = new WeakMap();
function reconcileRows(container, chunks) {
  chunks.forEach((html, i) => {
    const old = container.children[i];
    if (old && renderedRows.get(old) === html) {
      const box = old.querySelector('[data-sact="pick"]');
      if (box) box.checked = ruleSelection.has(old.dataset.srid);
      return;
    }
    if (old) old.outerHTML = html;
    else container.insertAdjacentHTML('beforeend', html);
    renderedRows.set(container.children[i], html);
  });
  while (container.childElementCount > chunks.length) container.lastElementChild.remove();
}
