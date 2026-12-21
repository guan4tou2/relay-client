'use strict';

let activeMonitor = null;
function startMonitor() {
  const root = $('view-monitor');
  let masked = localStorage.maskFlows === '1', paused = false, history = false;
  let data = { rows:[], hits:[] }, page = 0;
  root.innerHTML = `<div class="rc-heading"><h2>即時連線</h2><div class="rc-tools">
    <button id="flowHistory">引擎命中</button><button id="flowPause">暫停更新</button><button id="flowPrivacy">隱私遮蔽</button></div></div>
    <div class="rc-tools"><input type="search" id="flowSearch" aria-label="篩選連線" placeholder="搜尋程式、目的地、路由">
    <select id="flowRoute" aria-label="路由篩選"></select><span id="flowCount"></span>
    <button id="flowPrev">上一頁</button><button id="flowNext">下一頁</button></div>
    <p class="rc-note" id="flowNote"></p>
    <div class="rc-box" id="flowList"></div>`;
  const list = $('flowList'), query = $('flowSearch'), route = $('flowRoute');
  const labels = new Map(state.routes.map(r=>[r.id,r.label || '未命名路由']));
  labels.set('direct','直連'); labels.set('block','封鎖');
  function filters() {
    $('flowPrivacy').setAttribute('aria-pressed',String(masked));
    query.value = ''; query.disabled = route.disabled = masked;
    route.innerHTML = '<option value="">全部走向</option>'+(masked?'':[...labels].map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join(''));
  }
  function draw() {
    if (!list.isConnected) return;
    const text = query.value.trim().toLowerCase();
    const rows = (history?data.hits:data.rows).map(x=>{
      const hit = history?x:x.related;
      const app = hit?.exe || x.exe || '未知';
      const address = history?x.dest:x.host?x.host+':'+x.port:'等待目的地';
      const name = labels.get(x.route) || '未知';
      const match = !hit?'—':(history?'':'可能 · ')+(hit.builtin?'內網':hit.rule?'第 '+hit.rule+' 條':'預設');
      const traffic = history?new Date(x.at).toLocaleTimeString('zh-TW'):
        x.phase==='handshake'?'本機握手中':x.phase==='connecting'?'連線上游中':fmtBytes(x.down)+' ↓ / '+fmtBytes(x.up)+' ↑';
      const duration = Math.max(0,Math.floor((Date.now()-(history?x.at:x.start))/1000))+' 秒';
      return {x,app,address,name,match,traffic,duration};
    }).filter(r=>(!route.value||r.x.route===route.value) && (!text||[r.app,r.address,r.name].some(v=>v.toLowerCase().includes(text))));
    page = Math.min(page,Math.max(0,Math.ceil(rows.length/60)-1));
    $('flowPrev').disabled = page===0; $('flowNext').disabled = (page+1)*60>=rows.length;
    $('flowCount').textContent = rows.length+' 筆 · 第 '+(page+1)+' 頁';
    $('flowNote').textContent = history?'最近 5 分鐘的引擎決策，最多 300 筆。':'包含握手、等待上游及已建立的連線，最多 2,000 筆。可能命中依時間、走向與目的地比對。右鍵複製欄位。';
    if (!history && !masked && !text) {
      const warning = runtimeWarnings().filter(x=>!route.value || route.value===x.id);
      if (warning.length) $('flowNote').textContent = warning.map(x=>x.label+' · '+x.message).join('　');
    }
    const shown = rows.slice(page*60,page*60+60);
    list.innerHTML = shown.length ? '<table><thead><tr><th>程式</th><th>目的地</th><th>走向</th><th>命中</th><th>'+(history?'時間':'狀態 / 流量')+'</th><th>'+(history?'距今':'持續')+'</th><th>操作</th></tr></thead><tbody>'+
      shown.map((r,i)=>'<tr>'+[...(masked?['•••','•••','•••','—']:[r.app,r.address,r.name,r.match]),r.traffic,r.duration].map(v=>'<td title="'+esc(v)+'">'+esc(v)+'</td>').join('')+
        '<td><button data-create="'+i+'" '+(masked||(!history&&!r.x.host)?'disabled':'')+'>建立規則</button></td></tr>').join('')+'</tbody></table>' :
      '<p>'+(text||route.value?'沒有符合的項目':'目前沒有'+(history?'引擎命中紀錄':'執行中的連線'))+'</p><button id="flowAction">'+(text||route.value?'清除篩選':history?'查看分流規則':'查看路由狀態')+'</button>';
    if ($('flowAction')) $('flowAction').onclick = () => {
      if (text || route.value) { filters(); draw(); } else showTab(history?'split':'diagnostics');
    };
    list.querySelectorAll('[data-create]').forEach(b=>b.onclick = () => {
      if (masked) return;
      const r = shown[Number(b.dataset.create)];
      const host = (history?r.address.replace(/:\d+$/,''):r.x.host).replace(/^\[|\]$/g,'');
      if (!host || /[\s,;]/.test(host)) return flash('無法辨識目的地，請手動建立規則');
      const when = { dest:{ match:host.includes(':') || /^\d+(\.\d+){3}$/.test(host)?'ip':'domain',value:host } };
      if (r.app!=='未知' && !/^sing-box(\.exe)?$/i.test(r.app)) when.app = { match:'name',value:r.app };
      if (showTab('split')!==false) openSplitSheet(null,{when,target:labels.has(r.x.route)?r.x.route:'direct'});
    });
  }
  list.oncontextmenu = e=>{
    e.preventDefault(); e.stopPropagation();
    if (!masked && e.target.matches('td:not(:last-child)')) copyText(e.target.textContent,'已複製欄位');
  };
  query.oninput = route.onchange = () => { page = 0; draw(); };
  $('flowPrev').onclick = ()=>{ page--; draw(); };
  $('flowNext').onclick = ()=>{ page++; draw(); };
  $('flowPrivacy').onclick = ()=>{ masked = !masked; localStorage.maskFlows = masked?'1':'0'; filters(); draw(); };
  $('flowPause').onclick = e=>{
    paused = !paused;
    e.currentTarget.textContent = paused?'繼續更新':'暫停更新';
    refresh();
  };
  $('flowHistory').onclick = e=>{ history = !history; page=0; e.currentTarget.textContent=history?'返回即時連線':'引擎命中'; draw(); };
  // Background timers may be suspended. Consume zero-count events locally
  // and invalidate any older IPC snapshot still in flight.
  let timer, revision = 0, reading = false, queued = false;
  const closedRoutes = new Set();
  let runningDuringRead = null;
  const visible = () => list.isConnected && !paused && !document.hidden && !$('summaryMode');
  function refresh() {
    clearTimeout(timer);
    revision++;
    queued = visible();
    if (queued && !reading) void poll();
  }
  async function poll() {
    if (!visible() || reading) return;
    const current = revision;
    closedRoutes.clear();
    runningDuringRead = null;
    reading = true;
    queued = false;
    try {
      const next = await window.api.connections();
      if (current === revision && visible()) {
        // A late response must not resurrect closed rows or discard other routes.
        data = { ...next, rows:next.rows.filter(row=>!closedRoutes.has(row.route) &&
          (!runningDuringRead || runningDuringRead.has(row.route))) };
        draw();
      }
    } catch {
      if (current === revision && visible()) {
        $('flowNote').textContent='讀取失敗，正在重試…';
      }
    } finally {
      reading = false;
      if (visible()) {
        if (queued) void poll();
        else timer = setTimeout(poll,1500);
      }
    }
  }
  function prune(keep) {
    if (paused) return;
    const rows = data.rows.filter(keep);
    if (rows.length !== data.rows.length) {
      data.rows = rows;
      if (!history) draw();
    }
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('focus',refresh);
  activeMonitor = {
    refresh,
    empty(id) {
      if (reading) closedRoutes.add(id);
      prune(row=>row.route!==id);
    },
    routes(ids) {
      if (reading) runningDuringRead = ids;
      prune(row=>ids.has(row.route));
    },
    dispose() {
      clearTimeout(timer);
      revision++;
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('focus',refresh);
      activeMonitor = null;
    }
  };
  refreshRuntime(); filters(); draw(); refresh();
}
