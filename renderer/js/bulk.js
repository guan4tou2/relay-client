'use strict';

const serverSelection = new Set();
let selectionAnchor = '', draggedServers = [];
async function saveServerBatch(rows) {
  if (!rows.length) return;
  try {
    state.servers = await window.api.batchServers(rows);
    serverSelection.clear();
    if (state.tab === 'servers') renderServers();
    renderSidebar(); flash('已更新 ' + rows.length + ' 台伺服器');
  } catch (e) { flash('未套用批次修改 · ' + e.message, 'var(--red)'); }
}
function bindServerBulk(list, groups) {
  const root = $('view-servers');
  const all = new Set(state.servers.map(s => s.id));
  for (const id of serverSelection) if (!all.has(id)) serverSelection.delete(id);
  const toolbar = $('serverBulk');
  const selected = () => state.servers.filter(s => serverSelection.has(s.id));
  const refresh = () => {
    root.querySelectorAll('[data-pick]').forEach(input => {
      input.checked = serverSelection.has(input.dataset.pick);
      input.closest('[data-server]').setAttribute('aria-selected', String(input.checked));
    });
    toolbar.innerHTML = `<button data-bulk="all">全選結果</button>` + (serverSelection.size ?
      `<span>已選 ${serverSelection.size} 台（含隱藏項目）</span><button data-bulk="none">取消選取</button>
      <button data-bulk="edit">批次編輯</button><button data-bulk="export">匯出選取項目</button>` : '');
  };
  refresh();
  toolbar.onclick = async e => {
    const action = e.target.dataset.bulk;
    const rows = selected();
    if (action === 'export') return doExport(rows, [], false);
    if (action === 'none' || action === 'all') {
      serverSelection.clear();
      if (action === 'all') list.forEach(s => serverSelection.add(s.id));
      return refresh();
    }
    if (action !== 'edit') return;
    const form = await askAction('批次編輯 ' + rows.length + ' 台伺服器', `
      <small>空白欄位維持原值。重新命名會依原清單順序加上編號。</small>
      <input name="prefix" aria-label="名稱前綴" maxlength="80" placeholder="名稱前綴">
      <input name="group" aria-label="群組" maxlength="48" placeholder="新群組">
      <input name="note" aria-label="備註" maxlength="500" placeholder="新備註">
      <label><input type="checkbox" name="clear"> 移除群組</label>
      <label><input type="checkbox" name="clearNote"> 清除備註</label>`, '套用');
    if (!form) return;
    const prefix = String(form.get('prefix')).trim();
    const group = String(form.get('group')).trim(), note = String(form.get('note')).trim();
    await saveServerBatch(rows.map((s,i) => ({ id:s.id,
      ...(prefix ? { name: prefix + ' ' + String(i+1).padStart(2,'0') } : {}),
      ...(group || form.has('clear') ? { group: form.has('clear') ? '' : group } : {}),
      ...(note || form.has('clearNote') ? { note: form.has('clearNote') ? '' : note } : {})
    })));
  };
  const targets = $('groupTargets');
  const drawTargets = () => {
    targets.innerHTML = ['', ...groups].map(g => '<button data-group="' + esc(g) + '">' + esc(g || '未分組') + '</button>').join('');
  };
  targets.ondragover = e => e.preventDefault();
  targets.ondrop = e => {
    e.preventDefault();
    if (e.target.dataset.group == null) return;
    saveServerBatch(draggedServers.map(id => ({ id, group: e.target.dataset.group })));
    targets.innerHTML = ''; draggedServers = [];
  };
  root.ondragstart = e => {
    const id = e.target.closest('[data-server]')?.dataset.server;
    if (!id) return;
    draggedServers = serverSelection.has(id) ? [...serverSelection] : [id];
    drawTargets();
  };
  root.ondragend = () => { targets.innerHTML = ''; draggedServers = []; };
  root.onclick = e => {
    const row = e.target.closest('[data-server]');
    if (!row || (e.target.closest('button') && !e.shiftKey && !e.ctrlKey)) return;
    const id = row.dataset.server;
    if (!e.target.matches('[data-pick]') && !e.ctrlKey && !e.shiftKey && !e.metaKey) return;
    const i = list.findIndex(s => s.id === selectionAnchor), j = list.findIndex(s => s.id === id);
    if (e.shiftKey && i >= 0) list.slice(Math.min(i,j), Math.max(i,j)+1).forEach(s => serverSelection.add(s.id));
    else if (serverSelection.has(id)) serverSelection.delete(id); else serverSelection.add(id);
    selectionAnchor = id;
    refresh();
  };
}

function diagnosticSummary() {
  // Only include fixed categories and counts. Raw log text may contain private values.
  const counts = { error:0, warn:0, info:0, debug:0 };
  for (const l of logShown()) if (Object.hasOwn(counts, l.level)) counts[l.level]++;
  return JSON.stringify({ generated: new Date().toISOString(), levels: counts,
    routes: state.routes.length, running: runningRouteIds().length, servers: state.servers.length,
    rules: state.splitRules.length, boot: Object.fromEntries(
      ['start','mounted','coreStart','coreLoaded','firstPaint','restLoaded','tick50','ipc_settings','ipc_routes','ipc_servers','ipc_routeStatus']
        .filter(k=>Number.isFinite(window.__boot[k])).map(k=>[k,window.__boot[k]])) }, null, 2);
}
function logTools() {
  $('logList').insertAdjacentHTML('beforebegin', `<div class="rc-tools" id="logExtras">
    <input aria-label="紀錄開始日" type="date" id="logFrom"><input aria-label="紀錄結束日" type="date" id="logTo">
    <button id="logPause">暫停捲動</button><button id="logMerge">合併錯誤</button>
    <button id="logSummary">複製摘要</button><button id="logReport">診斷報告</button></div>`);
  $('logFrom').onchange = $('logTo').onchange = renderLogList;
  $('logPause').onclick = () => {
    pauseLog = !pauseLog;
    $('logPause').textContent = pauseLog ? '恢復捲動' : '暫停捲動';
    if (!pauseLog) $('logList').scrollTop = $('logList').scrollHeight;
  };
  $('logMerge').onclick = () => {
    mergeLog = !mergeLog;
    $('logMerge').textContent = mergeLog ? '展開錯誤' : '合併錯誤';
    renderLogList();
  };
  $('logSummary').onclick = () => copyText(diagnosticSummary(), '已複製統計摘要');
  $('logReport').onclick = () => exportHealth().catch(()=>flash('無法匯出診斷報告','var(--amber)'));
}
let pauseLog = false, mergeLog = false;
function groupedLogRows(rows) {
  if (!mergeLog) return rows;
  const groups = new Map(), output = [];
  for (const row of rows) {
    if (row.level !== 'error') { output.push(row); continue; }
    const key = JSON.stringify([row.source,row.message]);
    const prior = groups.get(key);
    if (prior) { prior.count++; prior.message = row.message + ' × ' + prior.count; }
    else { const first = { ...row, count: 1 }; groups.set(key, first); output.push(first); }
  }
  return output;
}
