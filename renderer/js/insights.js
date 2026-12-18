'use strict';
const dateKey = time => {
  const d = new Date(time);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
};
const report = { from: '', to: '', unit: 'day', rows: [], days: 30, ready: false };
let reportRevision = 0;
function downloadText(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function exportUsage(rows, labels) {
  const quote = v => '"' + String(v).replace(/^([\s]*[=+@-])/, "'$1").replace(/"/g, '""') + '"';
  const lines = rows.map(r => [new Date(r.time).toISOString(), labels.get(r.id) || r.id, r.up, r.down, Math.round(r.ms/1000)].map(quote).join(','));
  downloadText('usage.csv', '\ufeffUTC,路由,上傳位元組,下載位元組,執行秒數\r\n' + lines.join('\r\n'), 'text/csv');
}
function usageChart(rows, unit, start, end, scope) {
  const totals = new Map();
  const key = t => unit === 'hour' ? dateKey(t) + ' ' + String(new Date(t).getHours()).padStart(2,'0') + ':00'
    : unit === 'month' ? dateKey(t).slice(0,7) : dateKey(t);
  const step = unit === 'hour' ? 3600000 : 86400000;
  for (let n = +new Date(start + 'T00:00'); n <= +new Date(end + 'T23:59'); n += step) totals.set(key(n), { up:0, down:0 });
  for (const r of rows) {
    const k = key(r.time), v = totals.get(k) || { up: 0, down: 0 };
    v.up += r.up; v.down += r.down; totals.set(k,v);
  }
  const values = [...totals].sort(([a],[b]) => a.localeCompare(b));
  if (!values.length) return { html:'<p>此期間沒有紀錄</p>', values, scale:1 };
  const peak = Math.max(...values.map(([,v]) => Math.max(v.down, v.up)));
  const scale = peak || 1;
  const x = i => values.length === 1 ? 400 : 800*i/(values.length-1);
  const y = v => 129-116*v/scale;
  const curve = (k,color) => {
    const points = values.map(([,v],i) => x(i).toFixed(2) + ',' + y(v[k]).toFixed(2)).join(' ');
    const fill = values.length > 1 ? `<polygon fill="url(#${scope}-${color})" points="0,129 ${points} 800,129"/>` : '';
    return `<defs><linearGradient id="${scope}-${color}" x2="0" y2="1">
      <stop stop-color="var(--${color})" stop-opacity=".18"/><stop offset="1" stop-color="var(--${color})" stop-opacity=".01"/>
      </linearGradient></defs>${fill}
      <polyline fill="none" points="${points}" stroke="var(--${color})" stroke-linejoin="round" stroke-width="2" vector-effect="non-scaling-stroke"/>` +
      (values.length <= 31 ? values.map(([,v],i) => `<circle cx="${x(i)}" cy="${y(v[k])}" r="3" fill="var(--${color})" stroke="var(--card)"/>`).join('') : '');
  };
  const labels = [...new Set(Array.from({length: Math.min(values.length, 7)}, (_,i) =>
    Math.round(i*(values.length-1)/Math.max(1,Math.min(values.length,7)-1))))];
  const short = label => unit === 'day' ? label.slice(5).replace('-', '/') : unit === 'hour' ? (start === end ? label.slice(11) : label.slice(5,13)+'h') : label;
  const html = `<div class="rc-heading"><b>${scope === 'home' ? '近七天用量' : '用量趨勢'}</b><span class="rc-note trend-key"><b class="rc-on">↓ 下載</b><b style="color:var(--accent)">↑ 上傳</b></span></div>
    ${!rows.length ? '<div class="usage-empty">所選日期尚無用量資料</div>' :
    `<div class="trend"><div class="trend-scale"><span>${fmtBytes(peak)}</span><span>${fmtBytes(peak/2)}</span><span>0 B</span></div>
    <div class="trend-area" tabindex="0" role="slider" aria-label="時間點，使用左右方向鍵查看用量" aria-valuemin="1" aria-valuemax="${values.length}">
    <svg class="usage-graph" viewBox="0 0 800 142" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 13H800M0 71H800M0 129H800" stroke="var(--sep)" stroke-dasharray="4 4"/>
    ${curve('down','good')}${curve('up','accent')}</svg>
    <div class="trend-cursor" hidden><i></i><i></i><output></output></div></div>
    <div class="trend-labels">${labels.map(i => `<small style="left:${x(i)/8}%">${short(values[i][0])}</small>`).join('')}</div></div>`}`;
  return { html, values, scale };
}

function bindTrend(root, chart) {
  const area = root.querySelector('.trend-area');
  if (!area) return;
  const cursor = area.querySelector('.trend-cursor'), dots = cursor.querySelectorAll('i');
  const last = chart.values.length-1;
  let index = last;
  const show = i => {
    index = Math.max(0, Math.min(last, i));
    const [label,v] = chart.values[index];
    const ratio = last ? index/last : 0.5;
    cursor.hidden = false;
    cursor.style.left = ratio*100 + '%';
    cursor.classList.toggle('flip', ratio > .5);
    ['down','up'].forEach((k,n) => { dots[n].style.top = ((129-116*v[k]/chart.scale)/142*100) + '%'; });
    const desc = label + ' · 下載 ' + fmtBytes(v.down) + ' · 上傳 ' + fmtBytes(v.up);
    cursor.querySelector('output').innerHTML = `<strong>${label}</strong><span>↓ 下載 ${fmtBytes(v.down)}</span><span>↑ 上傳 ${fmtBytes(v.up)}</span>`;
    area.setAttribute('aria-valuenow', String(index+1));
    area.setAttribute('aria-valuetext', desc);
  };
  show(last); cursor.hidden = true;
  area.onfocus = () => show(index);
  let anchor = null;
  const brush = document.createElement('div');
  brush.className = 'brush';
  area.append(brush);
  area.onpointermove = area.onpointerdown = e => {
    const bounds = area.getBoundingClientRect();
    show(Math.round((e.clientX - bounds.left) * last / bounds.width));
    if (!last || chart.values[0][0].length !== 10) return;
    if (e.type === 'pointerdown' && e.button === 0) {
      anchor = index;
      area.setPointerCapture(e.pointerId);
    }
    if (anchor != null) {
      brush.style.left = Math.min(index,anchor)*100/last + '%';
      brush.style.width = Math.abs(index-anchor)*100/last + '%';
    }
  };
  area.onpointercancel = () => { anchor = null; brush.style.width = '0'; };
  area.onpointerup = () => {
    const start = anchor;
    anchor = null; brush.style.width = '0';
    if (start == null || index === start) return;
    report.from = chart.values[Math.min(start,index)][0];
    report.to = chart.values[Math.max(start,index)][0];
    report.unit = 'day';
    if (state.tab === 'home') showTab('usage'); else drawInsights('usage');
  };
  area.onblur = area.onpointerleave = () => { cursor.hidden = true; };
  area.onkeydown = e => {
    if (e.key === 'Escape') { cursor.hidden = true; return; }
    const target = { ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:last }[e.key];
    if (target != null) { e.preventDefault(); show(target); }
  };
}

function homeRoutes() {
  const routes = state.routes.slice().sort((a,b) => Number(ses(b.id).status === 'running') - Number(ses(a.id).status === 'running')).slice(0,4);
  return routes.map(r => {
    const status = ses(r.id).status;
    const last = state.servers.find(s => s.id === r.hops?.[0]);
    const text = {running:'執行中', closing:'停止中', connecting:'啟動中', failing:'啟動失敗'}[status] || (r.enabled === false ? '已停用' : '未啟動');
    return `<button class="home-route" title="${esc(r.label || '未命名路由')}" data-inspect="${esc(r.id)}"><span>${esc(r.label || '未命名路由')}<small>${r.kind === 'http' ? 'HTTP' : 'SOCKS5'} · 127.0.0.1:${esc(String(r.localPort))}</small></span>
      ${last?.lastTest ? `<small class="last-probe" title="首跳伺服器上次測試 · ${esc(new Date(last.lastTest).toLocaleString('zh-TW'))}">首跳 ${last.latency != null && last.latency >= 0 ? Number(last.latency)+' ms' : '失敗'}</small>` : ''}
      <span class="route-health ${status === 'running' ? 'live' : status === 'failing' ? 'failed' : ''}">${text}<small>${esc(chainLabel(r))}</small></span></button>`;
  }).join('') || '<button class="home-route" data-go="dashboard">建立第一條路由 →</button>';
}

function checkQuota(rows) {
  const month = dateKey(Date.now()).slice(0,7);
  const bytes = rows.filter(r => dateKey(r.time).startsWith(month)).reduce((n,r) => n+r.up+r.down,0);
  const quota = +localStorage.rcQuota;
  if (quota > 0 && bytes >= quota*1024**3 && localStorage.rcWarned !== month + quota) {
    localStorage.rcWarned = month + quota;
    flash('本月累積用量已達 ' + fmtBytes(bytes), 'var(--amber)');
  }
}
async function displayInsights(tab) {
  const rev = ++reportRevision;
  try {
    const data = await window.api.usage();
    if (rev !== reportRevision || state.tab !== tab) return;
    report.days = data.days; report.rows = data.rows; report.ready = true;
    checkQuota(report.rows); drawInsights(tab);
  } catch (e) {
    if (rev !== reportRevision || state.tab !== tab) return;
    if (tab === 'home') $('checkNow').hidden = false;
    $('view-' + tab).textContent = '統計載入失敗 · ' + e.message;
  }
}
function drawInsights(tab) {
  const home = tab === 'home';
  const now = Date.now(), day = 86400000;
  const start = home ? dateKey(now - day*6) : report.from || dateKey(now - day*6);
  const end = home ? dateKey(now) : report.to || dateKey(now);
  const unit = home ? 'day' : report.unit;
  const rows = report.rows.filter(r => { const d = dateKey(r.time); return d >= start && d <= end; });
  const sum = k => rows.reduce((n,r) => n + r[k],0);
  const names = new Map(state.routes.map(r => [r.id, r.label]));
  const rank = new Map();
  for (const r of rows) {
    const total = rank.get(r.id) || { up: 0, down: 0, ms: 0 };
    total.up += r.up; total.down += r.down; total.ms += r.ms; rank.set(r.id, total);
  }
  const metrics = home ? [['執行路由', runningRouteIds().length + ' / ' + state.routes.length], ['伺服器', state.servers.length],
    ['連線數', runningRouteIds().reduce((n,id) => n+(ses(id).conns || 0),0)], ['近七天流量', fmtBytes(sum('up') + sum('down'))]]
    : [['下載',fmtBytes(sum('down'))],['上傳',fmtBytes(sum('up'))],['合計',fmtBytes(sum('up')+sum('down'))],['使用路由',rank.size]];
  const chart = usageChart(rows,unit,start,end,tab);
  const tools = home ? '<button id="details">查看流量分析 →</button>' :
    `<input type="date" aria-label="開始日" id="reportFrom" value="${start}" max="${end}">
    <input type="date" aria-label="結束日" id="reportTo" value="${end}" min="${start}" max="${dateKey(now)}">
    <select id="reportUnit" aria-label="時間單位"><option value="hour">每小時</option><option value="day">每日</option><option value="month">每月</option></select><button id="reportCSV">匯出 CSV</button>`;
  $('view-' + tab).innerHTML = `<div class="rc-heading"><h2>${home ? '系統總覽' : '流量分析'}</h2><div class="rc-tools">${tools}</div></div>
    ${home ? '<div id="homeStatus"></div>' : ''}
    <div class="summary-grid">${metrics.map(([label,value], i) => `<div class="rc-box"><small>${label}</small><strong data-metric="${i}">${value}</strong></div>`).join('')}</div>
    <div class="rc-box trend-panel">${home ? '<div id="weekChart">' + chart.html + '</div><div id="liveChart" hidden></div>' : chart.html}</div>
    ${home ? `<div class="home-columns">
      <section class="rc-box"><div class="rc-heading"><b>路由健康</b><button data-go="diagnostics">檢查串鏈</button><button data-go="dashboard">全部路由 →</button></div>
      <div id="homeRoutes">${homeRoutes()}</div></section>
      <section class="rc-box"><div class="rc-heading"><b>最近活動</b><button data-go="inbox">全部通知 →</button></div>
      <div id="recentEvents">${noticeRows(notices.slice(0,4))}</div></section></div>` :
      `<div class="rc-box"><b>路由用量排行</b>
      <table class="usage-table"><thead><tr><th>路由</th><th>下載</th><th>上傳</th><th>執行時間</th></tr></thead><tbody>
      ${[...rank].sort(([,a],[,b]) => b.up+b.down-a.up-a.down).map(([id,r]) =>
        `<tr><td>${esc(names.get(id) || '已移除 · ' + id)}</td><td>${fmtBytes(r.down)}</td><td>${fmtBytes(r.up)}</td><td>${Math.floor(r.ms/3600000)} 時 ${Math.floor(r.ms/60000)%60} 分</td></tr>`).join('')}</tbody></table></div>
      <div class="rc-tools rc-box"><label>保留統計 <select id="reportDays">${[7,30,90,365].map(n => '<option value="' + n + '">' + n + ' 天</option>').join('')}</select></label>
      <label>本月用量提醒 <input id="quota" type="number" min="0" step="any" placeholder="0" value="${+localStorage.rcQuota || 0}"> GiB</label><button id="reportSave">儲存</button>
      <small>只計算保留期間內的資料。設為 0 可關閉提醒。</small></div>`}`;
  bindTrend($('view-' + tab), chart);
  if (home) {
    setupHome(rows,rank,names);
    setupHomeStatus();
    $('details').onclick = () => showTab('usage');
    $('view-home').onclick = e => {
      const button = e.target.closest('button');
      if (button?.dataset.inspect) inspectRoute(button.dataset.inspect);
      else if (button?.dataset.go) showTab(button.dataset.go);
    };
    return;
  }
  $('reportFrom').parentElement.insertAdjacentHTML('beforebegin', '<div class="rc-tools periods"><button data-span="1">今天</button><button data-span="7">近 7 天</button><button data-span="30">近 30 天</button></div>');
  $('view-usage').querySelectorAll('[data-span]').forEach(b => {
    const n = Number(b.dataset.span);
    const begin = new Date(now); begin.setDate(begin.getDate()-n+1);
    b.setAttribute('aria-pressed', String(start === dateKey(begin) && end === dateKey(now)));
    b.onclick = () => { report.from = dateKey(begin); report.to = dateKey(now); report.unit = n === 1 ? 'hour' : 'day'; drawInsights(tab); };
  });
  $('reportUnit').value = unit; $('reportDays').value = report.days;
  for (const id of ['reportUnit','reportFrom','reportTo']) $(id).onchange = () => {
    if (!$('reportFrom').value || !$('reportTo').value || $('reportFrom').value > $('reportTo').value ||
      +new Date($('reportTo').value) - +new Date($('reportFrom').value) > 366*day) return flash('請選擇一年內的有效日期區間');
    report.from = $('reportFrom').value; report.to = $('reportTo').value; report.unit = $('reportUnit').value;
    drawInsights(tab);
  };
  $('reportCSV').onclick = () => exportUsage(rows, names);
  $('reportSave').onclick = async () => {
    const days = +$('reportDays').value, quota = +$('quota').value;
    if (days < report.days && !await askAction('縮短保留期限', '<p>超過期限的流量統計將被移除。</p>', '確認')) return;
    try {
      await window.api.retainUsage(days);
      localStorage.rcQuota = Math.max(0, quota);
      scheduleInsights();
      await displayInsights(tab); flash('已更新統計設定');
    } catch (e) { flash(e.message, 'var(--red)'); }
  };
}

let insightsTimer;
function scheduleInsights() {
  const needed = !document.hidden && (state.tab === 'home' || +localStorage.rcQuota > 0);
  if (needed && !insightsTimer) insightsTimer = setInterval(refreshInsights, 60000);
  if (!needed && insightsTimer) {
    clearInterval(insightsTimer);
    insightsTimer = null;
  }
}
function refreshInsights() {
  if (document.hidden || $('summaryMode')) return;
  if (state.tab === 'home' && !document.querySelector('dialog[open]') && !anyOverlayOpen() && !$('view-home').contains(document.activeElement)) displayInsights('home');
  else if (+localStorage.rcQuota > 0) window.api.usage().then(r => checkQuota(r.rows)).catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  scheduleInsights();
  if (insightsTimer) refreshInsights();
});

let homeMetricsTimer;
function queueHomeMetrics() {
  if (document.hidden || state.tab !== 'home' || homeMetricsTimer) return;
  homeMetricsTimer = setTimeout(() => {
    homeMetricsTimer = null;
    if (document.hidden || state.tab !== 'home') return;
    const values = [0,1,2].map(i=>$('view-home').querySelector(`[data-metric="${i}"]`));
    if (!values[0]) return;
    const ids = runningRouteIds();
    const counts = [ids.length + ' / ' + state.routes.length, String(state.servers.length),
      String(ids.reduce((n,id) => n + (ses(id).conns || 0), 0))];
    counts.forEach((value,i) => {
      if (values[i].textContent !== value) values[i].textContent = value;
    });
  }, 1500);
}
