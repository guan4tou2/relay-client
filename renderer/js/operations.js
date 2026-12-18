'use strict';

let runtimeRows = [], runtimeSeq = 0, runtimeTimer;
const reasons = {timeout:'連線逾時',refused:'連線被拒',dns:'名稱解析失敗',auth:'驗證失敗',connect_failed:'連線失敗'};
function runtimeWarnings() {
  return runtimeRows.filter(x=>x.lastResult==='failed').map(x=>{
    const route = state.routes.find(r=>r.id===x.id);
    const source = {server_test:'上游測試',chain_test:'串鏈測試',connection:'上次代理請求'}[x.source];
    return {...x,label:route?.label || '未命名路由',message:source+' · '+reasons[x.reason]};
  });
}
function paintRuntime() {
  const warnings = runtimeWarnings();
  const el = $('serviceSummary');
  if (el) {
    el.dataset.warn = String(!!warnings.length);
    el.querySelector('b').textContent = warnings.length ? warnings.length+' 條路由最近連線失敗' :
      runningRouteIds().length?'本機路由監聽中':'路由服務未啟動';
  }
  const notes = document.querySelectorAll('[data-runtime-id]');
  notes.forEach(el=>{
    const x = runtimeRows.find(row=>row.id===el.getAttribute('data-runtime-id'));
    const warning = warnings.find(w=>w.id===x?.id);
    const at = x?.at ? ' · '+new Date(x.at).toLocaleString('zh-TW') : '';
    el.textContent = warning ? warning.message+at : x?.lastResult==='connected' ? '上次通道建立成功'+at : '尚無通道建立紀錄';
    el.classList.toggle('runtime-failed',!!warning);
  });
  if ($('runtimeSummary')) $('runtimeSummary').textContent = warnings.length ?
    warnings.length+' 條路由最近連線失敗' : '未發現近期失敗紀錄';
}
async function refreshRuntime() {
  const seq = ++runtimeSeq;
  try {
    const rows = await window.api.runtimeHealth();
    if (seq===runtimeSeq) {
      runtimeRows = rows;
      updateBadges();
      paintRuntime();
    }
    return rows;
  } catch {
    if ($('runtimeSummary')) $('runtimeSummary').textContent = '無法讀取連線紀錄';
    return [];
  }
}
function scheduleRuntime() {
  if (runtimeTimer) return;
  runtimeTimer = setTimeout(()=>{runtimeTimer=null; refreshRuntime();},250);
}

const chainTests = new Map();
function chainKey(r) {
  return JSON.stringify([r.hops?.map(id => {
    const s = state.servers.find(x=>x.id===id);
    return [id,s?.host,s?.port,s?.type,s?.username];
  }),state.settings.testTarget]);
}
function chainLabel(r) {
  const t = chainTests.get(r.id);
  if (!t || t.key !== chainKey(r)) return '串鏈未測';
  return t.error ? '串鏈測試失敗' : '上次串鏈 '+t.ms+' ms';
}
function serviceSummary() {
  const el = $('serviceSummary');
  if (!el) return;
  const enabled = state.routes.filter(r=>r.enabled !== false).length;
  const active = runningRouteIds().length;
  const summary = [active,enabled,splitRunning()].join('/');
  if (el.dataset.summary === summary) return;
  el.dataset.summary = summary;
  el.innerHTML = '<b>'+(active ? '路由服務執行中' : '路由服務未啟動')+'</b><span>已啟用 '+enabled+'　執行中 '+active+
    '　分流引擎 '+(splitRunning()?'執行中':'未執行')+'</span><span>查看健康狀態 →</span>';
  el.dataset.live = String(active>0);
  paintRuntime();
}
function updateBadges() {
  serviceSummary();
  const issues = checkReport?.issues || [];
  const counts = { diagnostics:issues.length+runtimeWarnings().length, dashboard:issues.filter(x=>x.route).length,
    servers:state.servers.filter(s=>s.latency<0).length, split:issues.filter(x=>!x.route).length,
    inbox:notices.filter(x=>!x.read).length };
  for (const [tab,n] of Object.entries(counts)) {
    const btn = document.querySelector('#tabseg [data-tab="'+tab+'"]');
    if (!btn) continue;
    let badge = btn.querySelector('small');
    if (!n) { badge?.remove(); continue; }
    if (!badge) { badge = document.createElement('small'); btn.append(badge); }
    badge.textContent = String(n);
    badge.title = tab==='servers'?'最近測試失敗':tab==='inbox'?'未讀通知':tab==='diagnostics'?'設定或連線異常':'設定異常';
  }
}
function sampleGraph(s) {
  const values = (Array.isArray(s.samples)?s.samples:[]).filter(x=>Number.isFinite(x?.ms)&&Number.isFinite(x.at)).slice(-20);
  if (!values.length) return '';
  const peak = Math.max(1,...values.map(x=>x.ms));
  const text = values.map(x=>new Date(x.at).toLocaleString('zh-TW')+' · '+(x.ms<0?'失敗':x.ms+' ms')).join('\n');
  return '<span class="samples" title="'+esc(text)+'" aria-label="最近 '+values.length+' 次測試">'+values.map(x=>
    '<i style="height:'+(x.ms<0?100:Math.max(14,Math.round(100*x.ms/peak)))+'%;background:var(--'+(x.ms<0?'red':'accent')+')"></i>').join('')+'</span>';
}
function openOpsSettings(category) {
  if (showTab('settings')===false) return;
  $('settingsQuery').value = '';
  $('settingsQuery').dispatchEvent(new Event('input'));
  for (const b of $('settingsCategories').querySelectorAll('button')) if (b.textContent===category) b.click();
  if (category!=='MCP') $('setTestHost').focus();
}
let diagRevision = 0;
async function renderDiagnostics() {
  const rev = ++diagRevision;
  const root = $('view-diagnostics');
  root.innerHTML = '<div class="rc-heading"><h2>健康檢查</h2><button id="rescanOps">重新檢查</button></div><div id="diagList" aria-live="polite">檢查設定與本機埠中…</div>';
  $('rescanOps').onclick = renderDiagnostics;
  const [report,ports,mcp] = await Promise.all([refreshCheckup(),window.api.portHealth().catch(()=>null),window.api.getMcpState().catch(()=>null)]);
  if (state.tab!=='diagnostics' || rev!==diagRevision) return;
  const target = state.settings.testTarget;
  const box = $('diagList');
  box.innerHTML = `<section class="rc-box">
    <div class="oprow"><strong>路由與規則</strong><span>${!report?'讀取失敗':report.issues.length?report.issues.length+' 項異常':'設定檢查通過'}</span><button id="repairOpen">檢視與修復</button></div>
    <div class="oprow"><strong>代理連線</strong><span id="runtimeSummary"></span><button id="diagServers">檢查上游</button></div>
    <div class="oprow"><strong>分流引擎</strong><span>${splitRunning()?'執行中':'未執行'}</span><button id="diagSplit">分流規則</button></div>
    <div class="oprow"><strong>唯讀 MCP</strong><span>${!mcp?'無法讀取':mcp.failed?'啟動失敗':mcp.enabled?'服務運作中':'已關閉'}</span><button id="diagMcp">MCP 設定</button></div>
    </section><div class="rc-heading"><h3>本機埠與完整串鏈</h3><button id="diagTarget">${target?'測試目標 · '+esc(target.host)+':'+esc(target.port):'設定測試目標'}</button></div>
    <section class="rc-box" id="portRows"></section>`;
  $('diagTarget').onclick = () => openOpsSettings('連線與保護');
  $('repairOpen').onclick = openCheckup;
  $('diagMcp').onclick = () => openOpsSettings('MCP');
  $('diagServers').onclick = () => showTab('servers');
  paintRuntime();
  $('diagSplit').onclick = () => showTab('split');
  const list = $('portRows');
  if (!ports) { list.textContent = '無法檢查本機埠，請重新檢查。'; return; }
  if (!ports.length) {
    list.innerHTML = '<button>新增第一條路由</button>';
    list.firstChild.onclick = () => { if(showTab('dashboard')!==false) openRoute(); };
  }
  for (const p of ports) {
    const r = state.routes.find(x=>x.id===p.id);
    if (!r) continue;
    const row = document.createElement('div');
    row.className = 'oprow';
    const status = { free:'未啟動 · 埠可用',running:'監聽中',invalid:'埠號無效',occupied:'埠被占用或不可用' }[p.status];
    row.innerHTML = `<strong>${esc(r.label||'未命名路由')}<small>${r.enabled===false?'已停用':'已啟用'} · ${r.hops?.length||0} 跳</small></strong>
      <span class="${p.status}">${esc(p.port)} · ${status}<small></small><small data-runtime-id="${esc(r.id)}"></small></span>
      <button class="probe">${target?'測試串鏈':'指定目標'}</button><button class="edit">編輯</button>`;
    list.append(row);
    const display = () => {
      const t = chainTests.get(r.id);
      const ok = t?.key===chainKey(r);
      row.querySelector('span small').textContent = (ok && t.error || chainLabel(r)) + (ok?' · '+new Date(t.at).toLocaleTimeString('zh-TW'):'');
    };
    display();
    const probe = /** @type {HTMLButtonElement} */ (row.querySelector('.probe'));
    probe.title = target ? '透過全部上游連至 '+target.host+':'+target.port : '在連線設定中指定測試目標';
    probe.onclick = async () => {
      if (!target) return openOpsSettings('連線與保護');
      const key = chainKey(r);
      probe.disabled = true; probe.textContent = '測試中…';
      const result = await window.api.testChain(r.id).catch(()=>({error:'無法測試，請重試'}));
      chainTests.set(r.id,{...result,key,at:Date.now()});
      probe.disabled = false; probe.textContent = '再測一次'; display(); await refreshRuntime();
    };
    row.querySelector('.edit').addEventListener('click', () => { if(showTab('dashboard')!==false) openRoute(r.id); });
  }
  paintRuntime();
}

function bindActivity() {
  $('pingMcp').onclick = async () => {
    if ($('pingMcp').dataset.pending) return;
    $('pingMcp').dataset.pending = '1';
    $('pingMcp').disabled = true;
    $('pingResult').textContent = '測試中…';
    const ok = await window.api.mcpTest().catch(()=>false);
    delete $('pingMcp').dataset.pending;
    $('pingResult').textContent = ok?'連線成功':'連線失敗，請檢查服務及執行環境';
    refreshActivity();
  };
  $('rotateMcp').onclick = async () => {
    if (!await askAction('重新產生 MCP 金鑰','<p>現有用戶端會斷線。請重新複製設定並更新 Codex。</p>','確認換鑰')) return;
    try { await window.api.mcpRotate(); $('pingResult').textContent = '已換鑰，請重新複製設定'; }
    catch { $('pingResult').textContent = '換鑰失敗，請重試'; }
    updateMcp();
  };
}
async function refreshActivity() {
  if (!$('activity')) return;
  const data = await window.api.mcpActivity().catch(()=>null);
  if (!$('activity')) return;
  $('pingMcp').disabled = $('rotateMcp').disabled = !data?.enabled || !!$('pingMcp').dataset.pending;
  if (!data) { $('activityStatus').textContent = '暫時無法讀取活動'; return; }
  if (!data.enabled) $('pingResult').textContent = '';
  const last = data.recent[0];
  $('activityStatus').textContent = '唯讀 · '+data.tools.length+' 個工具 · '+data.clients+' 個已驗證連線 · '+
    (last?'最近呼叫 '+Math.max(0,Math.floor((Date.now()-last.at)/1000))+' 秒前':'尚無呼叫');
  $('toolNames').textContent = data.tools.join('　');
  $('toolCalls').innerHTML = data.recent.map(x=>'<div>'+new Date(x.at).toLocaleTimeString('zh-TW')+'　'+esc(x.name)+'　'+(x.ok?'成功':'失敗')+'</div>').join('') || '沒有近期呼叫';
}
setInterval(()=>{ if (state.tab==='settings' && !document.hidden && $('activity')?.offsetWidth) refreshActivity(); },3000);
