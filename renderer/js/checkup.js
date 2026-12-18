'use strict';

// Home uses the existing per-route sampler. No network probes or background polling.
let homeLive = false, lastHomeDraw = 0;
let checkReport = null, checkSequence = 0;
function setupHomeStatus() {
  $('homeStatus').innerHTML = `<button id="healthSummary"></button>
    <button id="homeGuard" data-go="split"></button>
    <span class="home-speed"><span id="homeDown"></span><span id="homeUp"></span></span>`;
  $('healthSummary').onclick = openCheckup;
  $('homeStatus').insertAdjacentHTML('beforebegin','<button id="serviceSummary"></button>');
  $('serviceSummary').onclick = () => showTab('diagnostics');
  serviceSummary();
  $('checkNow').hidden = true;
  $('weekChart').querySelector('.rc-heading b')?.remove();
  const header = $('weekChart').querySelector('.rc-heading');
  if (header) {
    header.insertAdjacentHTML('afterbegin', `<div class="trend-switch" role="group" aria-label="流量時段">
      <button id="trendWeek">近七天用量</button><button id="trendLive">即時速率</button></div>`);
    $('weekChart').before(header);
    $('trendWeek').onclick = () => setHomeChart(false);
    $('trendLive').onclick = () => setHomeChart(true);
    setHomeChart(homeLive);
  }
  syncHomeStatus();
}
function setHomeChart(live) {
  homeLive = live;
  $('trendWeek').setAttribute('aria-pressed',String(!live));
  $('trendLive').setAttribute('aria-pressed',String(live));
  $('weekChart').hidden = live;
  $('liveChart').hidden = !live;
  updateHomeSpeed(true);
}
function updateHomeSpeed(force = false) {
  if (!$('homeDown') || (!force && performance.now()-lastHomeDraw < 950)) return;
  lastHomeDraw = performance.now();
  const sessions = runningRouteIds().map(id => ses(id));
  const speed = key => fmtBytes(sessions.reduce((sum,s) => sum + (s[key] || 0),0)) + '/s';
  $('homeDown').textContent = '↓ ' + speed('down');
  $('homeUp').textContent = '↑ ' + speed('up');
  if (!homeLive) return;
  const graph = $('liveChart');
  if (!sessions.length) {
    graph.innerHTML = '<div class="usage-empty">尚無執行中的路由，啟動後會顯示即時速率</div>';
    return;
  }
  const size = Math.round(60000/TICK_MS);
  const down = new Float64Array(size), up = new Float64Array(size);
  for (const s of sessions) {
    if (!(s.series instanceof TrafficHistory) || !s.series.values) continue;
    const samples = s.series.recent(size);
    const offset = size-samples.length;
    samples.forEach((v,i) => { down[offset+i] += v.down; up[offset+i] += v.up; });
  }
  const max = Math.max(1,...down,...up);
  function line(values,color) {
    const points = Array.from(values,(v,i) => (800*i/(size-1)).toFixed(1)+','+(129-116*v/max).toFixed(1)).join(' ');
    return `<polyline points="${points}" fill="none" stroke="var(--${color})" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  }
  graph.innerHTML = `<div class="trend"><div class="trend-scale"><span>${fmtBytes(max)}/s</span><span>0 B/s</span></div>
    <svg class="usage-graph" viewBox="0 0 800 142" preserveAspectRatio="none" role="img" aria-label="最近 60 秒所有路由的合計速率">
    <path d="M0 13H800M0 71H800M0 129H800" stroke="var(--sep)" stroke-dasharray="4 4"/>
    ${line(down,'good')}${line(up,'accent')}</svg>
    <div class="trend-labels"><small style="left:0">60 秒前</small><small style="left:50%">30 秒前</small><small style="left:100%">現在</small></div></div>`;
}
function syncHomeStatus() {
  const summary = $('healthSummary');
  if (!summary) return;
  const n = checkReport?.issues.length;
  summary.dataset.warn = n == null ? 'unknown' : String(!!n);
  summary.textContent = n == null ? '檢查設定 →' : n ? `⚠ ${n} 項設定待處理 →` : '✓ 設定健康檢查通過';
  serviceSummary();
  const guard = $('homeGuard');
  const tripped = state.killswitch?.tripped;
  guard.dataset.warn = String(!!tripped);
  guard.textContent = '斷線保護 · ' + (tripped ? '已觸發' : !state.settings.killSwitch ? '停用' : splitRunning() ? '就緒' : '待命');
  guard.title = state.settings.killSwitch && !splitRunning() && !tripped ? '分流引擎未啟動，斷線保護尚未生效' : '查看分流引擎狀態';
  updateHomeSpeed(true);
}

async function refreshCheckup() {
  const seq = ++checkSequence;
  try {
    await splitQueue;
    const [report] = await Promise.all([window.api.configHealth(),refreshRuntime()]);
    if (seq === checkSequence) checkReport = report;
    return report;
  } catch {
    if (seq === checkSequence) checkReport = null;
    return null;
  } finally {
    if (seq === checkSequence) {
      const n = checkReport?.issues.length;
      $('checkNow').textContent = n ? '健康檢查 · '+n : '健康檢查';
      $('checkNow').dataset.warn = String(!!n);
      syncHomeStatus();
      updateBadges();
    }
  }
}

function describeIssue(issue, report) {
  if (issue.route) {
    const index = Number(issue.route.slice(6))-1;
    const route = report.routes[index];
    const detail = {
      duplicate_port: '本機埠 '+route.localPort+' 與其他已啟用路由重複',
      empty_chain: '尚未指定上游伺服器',
      invalid_port: '本機埠必須介於 1 到 65535',
      missing_server: '串鏈中的伺服器已移除',
    }[issue.issue];
    return { title: route.label, detail, route: route.id };
  }
  const title = issue.rule ? '第 '+issue.rule+' 條分流規則' : issue.key === 'defaultTarget' ? '預設走向' : '全域走向';
  const detail = issue.issue.startsWith('disabled') ? '指定的路由已停用' : '找不到指定的路由';
  return { title, detail, route: null };
}

async function openCheckup() {
  if ($('checkDialog')) return;
  if (state.routeSheet || state.srvSheet || state.splitSheet || state.launchSheet || state.splitUac || state.alert || state.ksAlertOpen || state.credEdit) {
    flash('請先完成目前的編輯或處理提示，再開啟健康檢查','var(--amber)');
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'rc-dialog check-dialog';
  dialog.id = 'checkDialog';
  dialog.setAttribute('aria-labelledby','checkHeading');
  dialog.innerHTML = `<header><strong id="checkHeading">設定健康檢查</strong><button id="checkClose" aria-label="關閉健康檢查">✕</button></header>
    <div id="checkBody"></div><footer class="rc-tools" id="checkButtons"></footer>`;
  document.body.append(dialog);
  const body = $('checkBody'), footer = $('checkButtons'), close = $('checkClose');
  let report, busy = false;
  dialog.onclose = () => { dialog.remove(); if (state.tab==='diagnostics') renderDiagnostics(); };
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  close.onclick = () => dialog.close();
  dialog.showModal();
  function action(id,label,handler,primary = false) {
    const button = document.createElement('button');
    button.id = id; button.textContent = label; button.onclick = handler;
    if (primary) button.className = 'rc-primary';
    footer.append(button);
    return button;
  }
  function destination(id = null) {
    dialog.close();
    if (showTab('dashboard') !== false) openRoute(id);
  }
  async function scan(message = '') {
    body.textContent = '正在檢查…';
    footer.replaceChildren();
    report = await refreshCheckup();
    if (!dialog.open) return;
    if (!report) {
      body.textContent = '無法讀取目前設定。';
      action('rescan','重試',()=>scan());
      return;
    }
    const issues = report.issues;
    const fixable = issues.filter(p => p.key);
    const choices = report.choices;
    body.innerHTML = `<div class="check-summary" role="status" data-warn="${!!issues.length}">
      ${issues.length ? '有 '+issues.length+' 項設定需要處理' : '✓ 未發現設定異常'}
      <small>${report.routes.length} 條路由 · ${report.ruleCount} 條規則</small></div>
      ${message ? '<p class="check-result" role="status">'+esc(message)+'</p>' : ''}
      <p>檢查本機埠設定、上游串鏈與分流走向。未測試外部連線。</p>
      ${runtimeWarnings().map(w=>'<p class="runtime-failed">'+esc(w.label+' · '+w.message)+'</p>').join('')}
      <div class="issue-list"></div>`;
    const list = body.querySelector('.issue-list');
    if (!issues.length) {
      list.innerHTML = ['本機埠有效，啟用中的路由沒有重複埠','串鏈中的伺服器參照完整','分流規則與預設走向有效'].map(text =>
        '<div class="check-row"><span>✓　'+text+'</span></div>').join('');
      if (!report.routes.length) list.textContent = '尚未建立路由。可先新增一條路由，再設定程式分流。';
    }
    const selected = new Set();
    const editable = !!choices.length && !!fixable.length;
    if (editable) {
      list.insertAdjacentHTML('beforebegin', `<div class="check-controls"><label><input id="checkAll" type="checkbox"> 全選可修復項目（${fixable.length}）</label>
        <label>改用 ${routePicker(choices)}</label></div>`);
    } else if (fixable.length) {
      list.insertAdjacentHTML('beforebegin','<p class="check-result">沒有可替代的路由，請先新增路由，或編輯現有路由並啟用。</p>');
    }
    const limit = 80;
    let shown = 0;
    function more() {
      list.querySelector('.more-issues')?.remove();
      const end = Math.min(issues.length,shown+limit);
      for (;shown<end;shown++) {
        const item = issues[shown];
        const {title,detail,route} = describeIssue(item,report);
        const row = document.createElement(item.key && editable ? 'label' : 'div');
        row.className = 'check-row';
        row.innerHTML = `<span><b>${esc(title)}</b><small>${esc(detail)}</small></span>`;
        if (item.key && editable) {
          const input = document.createElement('input');
          input.type = 'checkbox'; input.value = item.key; input.checked = selected.has(item.key);
          input.onchange = () => {
            if (input.checked) selected.add(item.key); else selected.delete(item.key);
            sync();
          };
          row.prepend(input);
        } else if (route) {
          const edit = document.createElement('button');
          edit.textContent = '編輯路由'; edit.onclick = () => destination(route);
          row.append(edit);
        }
        list.append(row);
      }
      if (shown < issues.length) {
        const next = document.createElement('button');
        next.className = 'more-issues'; next.textContent = '顯示更多'; next.onclick = more; list.append(next);
      }
    }
    more();
    action('rescan','重新檢查',()=>scan());
    if (report.canUndo) action('repairUndo','復原上次修復',()=>preview([],null,true));
    if (fixable.length && !choices.length && report.routes.length) action('viewCheckRoutes','查看路由',()=>{
      dialog.close();
      showTab('dashboard');
    });
    if (!editable) {
      if (fixable.length || !report.routes.length) action('newCheckRoute','新增路由',()=>destination(),true);
      else action('checkDone','完成',()=>dialog.close(),true);
      return;
    }
    const picker = body.querySelector('select');
    const all = $('checkAll');
    const review = action('reviewRepair','預覽修復',()=>preview(fixable.filter(p=>selected.has(p.key)),choices.find(r=>r.id===picker.value),false),true);
    function sync() {
      all.checked = selected.size === fixable.length;
      all.indeterminate = selected.size > 0 && !all.checked;
      review.disabled = !selected.size || !picker.value;
      review.textContent = selected.size ? '預覽修復（'+selected.size+'）' : '預覽修復';
    }
    all.onchange = () => {
      selected.clear();
      if (all.checked) for (const p of fixable) selected.add(p.key);
      list.querySelectorAll('input').forEach(input => { input.checked = all.checked; });
      sync();
    };
    picker.onchange = sync;
    sync();
  }

  function preview(items, route, undo) {
    const previous = [...body.childNodes], buttons = [...footer.childNodes];
    const previousScroll = body.scrollTop;
    const label = undo ? '確認復原' : '套用修復';
    body.innerHTML = undo
      ? '<b>還原上一次修復前的走向？</b><p>之前的無效參照也會一併還原。</p>'
      : `<b>將 ${items.length} 個走向改至 ${esc(route.label)} · ${esc(String(route.localPort))}</b>
        <div class="issue-list">${items.slice(0,80).map(p=>{
          const d = describeIssue(p, report);
          return '<div class="check-row"><span>'+esc(d.title)+'<small>'+esc(d.detail)+'</small></span></div>';
        }).join('')}${items.length>80 ? '另有 '+(items.length-80)+' 項將套用相同路由' : ''}</div>
        <p>保留原有條件、規則順序與內網設定。未命中規則的流量會依預設走向處理。</p>`;
    body.scrollTop = 0;
    body.insertAdjacentHTML('beforeend','<p class="check-result">'+(splitRunning() ? '分流引擎將重新載入，連線可能短暫中斷。' : '目前引擎未執行，儲存後不會自動啟動。')+'</p>');
    footer.replaceChildren();
    action('backToCheck','返回',()=>{
      body.replaceChildren(...previous); body.scrollTop = previousScroll; footer.replaceChildren(...buttons);
      (undo ? $('repairUndo') : $('reviewRepair')).focus();
    }).focus();
    action('confirmRepair',label,async()=>{
      if (busy) return;
      busy = close.disabled = true;
      footer.replaceChildren();
      footer.textContent = '正在儲存…';
      const rev = ++splitRevision;
      const task = splitQueue.then(()=>window.api.repairTargets({ version:report.version, keys:items.map(p=>p.key), target:route?.id, undo }));
      splitQueue = task.then(()=>{},()=>{});
      let message;
      try {
        const { saved, engineError } = await task;
        ruleUndo = null;
        if (rev === splitRevision) {
          applySplit(saved);
          state.splitSim = null;
          renderSidebar();
          if (state.tab === 'split') updateSplit();
          updateOverview();
        }
        if (engineError) applyProblem('split','已儲存，分流未套用 · '+engineError,retrySplit);
        else if (splitRunning()) applyProblem('split');
        message = engineError ? '設定已儲存，請檢查分流引擎的套用錯誤。' : undo ? '已復原上次修復。' : '已修復 '+items.length+' 項走向。';
      } catch (e) { message = '未能確認修復結果，已重新檢查。'+e.message; }
      finally { busy = close.disabled = false; }
      await scan(message);
      close.focus();
    },true);
  }
  await scan();
}
