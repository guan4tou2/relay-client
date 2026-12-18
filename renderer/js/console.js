'use strict';

const consoleTabs = [
  ['home', '總覽', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',''],
  ['dashboard','路由','M3 7h18l-4-4M21 17H3l4 4','1'],
  ['split','分流規則','M5 3v11q0 5 5 5h10m-4-4 4 4-4 4M5 13q0-6 6-6h9m-4-4 4 4-4 4','2'],
  ['servers','伺服器','M3 3h18v7H3zM3 14h18v7H3zM7 6v1M7 17v1','3'],
  ['monitor','即時連線','M2 12h5l3-8 4 16 3-8h5',''],
  ['diagnostics','健康檢查','M9 3h6v4H9zM6 5H4v16h16V5h-2M8 14l3 3 5-6',''],
  ['usage','流量分析','M3 3v18h18M7 16v-5m5 5V4m5 12V8',''],
  ['logs','活動紀錄','M4 3h16v18H4zM8 8h8M8 12h8M8 16h5','4'],
  ['inbox','通知中心','M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',''],
  ['archive','設定備份','M3 12a9 9 0 1 1 3 7M3 5v7h7M12 6v7l4 2',''],
  ['creds','憑證庫','M14 13a6 6 0 1 0-4-4l-8 8v5h5v-3h3v-3zM16 7h1','5'],
  ['settings','設定','M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11M9 4h4v4H9zM14 10h4v4h-4zM6 16h4v4H6z','6'],
];
const notices = [];
const isTyping = e => e.target.closest('input,textarea,select,[contenteditable=true]');
function recordNotice(text, color) {
  if (!$('unread') || !text) return;
  const now = Date.now();
  const prior = notices.find(n => n.text === text && n.color === color && now - n.at < 60000);
  if (prior) notices.splice(notices.indexOf(prior), 1);
  notices.unshift({ text: String(text).slice(0, 500), color, at: now, count: (prior?.count || 0) + 1, read: false });
  if (notices.length > 150) notices.pop();
  $('unread').textContent = String(notices.filter(n => !n.read).length);
  updateBadges();
  if (state.tab === 'inbox') renderInbox();
  if (state.tab === 'home' && $('recentEvents')) $('recentEvents').innerHTML = noticeRows(notices.slice(0,4));
}
function noticeRows(list) {
  return list.map(n => `<div class="rc-item"><i class="notice" style="background:${n.color === 'var(--red)' ? 'var(--red)' : n.color === 'var(--amber)' ? 'var(--amber)' : 'var(--accent)'}"></i>
    <span>${esc(n.text)}${n.count > 1 ? ' × ' + n.count : ''}</span><small>${new Date(n.at).toLocaleTimeString('zh-TW')}</small></div>`).join('') || '<p class="rc-note">本次工作階段尚無通知</p>';
}
function renderInbox() {
  if (!$('noticeList')) {
    $('view-inbox').innerHTML = `<div class="rc-heading"><h2>通知中心</h2><div class="rc-tools">
      <button id="readAll">全部已讀</button><button id="inboxClear">清除通知</button></div></div>
      <div class="rc-box"><div class="rc-tools"><input type="search" id="noticeQuery" placeholder="搜尋通知" aria-label="搜尋通知">
      <select id="severity" aria-label="通知等級"><option value="">全部等級</option><option value="red">錯誤</option><option value="amber">警告</option><option value="info">一般</option></select>
      <label><input type="checkbox" id="onlyUnread"> 只看未讀</label></div><div id="noticeList"></div></div>`;
    $('inboxClear').onclick = () => { if (window.confirm('清除本次所有通知？')) { notices.length = 0; renderInbox(); } };
    $('readAll').onclick = () => { notices.forEach(n=>n.read=true); renderInbox(); };
    for (const id of ['noticeQuery','onlyUnread','severity']) $(id).oninput = renderInbox;
  }
  $('unread').textContent = String(notices.filter(n=>!n.read).length);
  updateBadges();
  const q = $('noticeQuery').value.trim().toLowerCase(), level = $('severity').value;
  const filtered = notices.filter(n=>{
    const severity = n.color==='var(--red)'?'red':n.color==='var(--amber)'?'amber':'info';
    return (!level || level===severity) && (!$('onlyUnread').checked || !n.read) && n.text.toLowerCase().includes(q);
  });
  const list = $('noticeList');
  list.innerHTML = filtered.length ? noticeRows(filtered) : '<p class="rc-note">沒有符合的通知</p>';
  [...list.querySelectorAll('.rc-item')].forEach((row,i)=>{
    const n = filtered[i], button = document.createElement('button');
    button.textContent = n.read ? '標為未讀' : '標為已讀';
    row.classList.toggle('seen',n.read);
    button.onclick = () => { n.read=!n.read; renderInbox(); };
    row.append(button);
  });
}

function applyAppearance() {
  const body = document.body;
  body.classList.toggle('compact', localStorage.rcDensity === 'compact');
  body.classList.toggle('expanded', localStorage.rcRail === 'large');
  body.classList.toggle('collapsed', localStorage.rcRail === 'small');
  body.dataset.hue = localStorage.rcHue || 'blue';
  $('collapseRail').setAttribute('aria-expanded', String($('rail').offsetWidth > 100));
}

function buildPreferences() {
  $('view-settings').insertAdjacentHTML('afterbegin', `<div class="rc-box rc-tools" id="appearance">
    <label>資訊密度 <select id="rcDensity"><option value="normal">舒適</option><option value="compact">緊湊</option></select></label>
    <label>主題色 <select id="rcHue"><option value="blue">藍</option><option value="green">綠</option><option value="violet">紫</option></select></label>
    <label>啟動頁面 <select id="rcStart"><option value="dashboard">路由</option><option value="home">總覽</option></select></label>
    <label>紀錄保留 <select id="logDays"><option value="0">僅依大小輪替</option><option value="1">1 天</option><option value="7">7 天</option><option value="30">30 天</option><option value="90">90 天</option></select></label>
    <button id="backupLink">設定備份</button></div>`);
  for (const k of ['rcDensity','rcHue','rcStart']) {
    if (localStorage[k]) $(k).value = localStorage[k];
    $(k).onchange = () => { localStorage[k] = $(k).value; applyAppearance(); };
  }
  $('logDays').onchange = async () => {
    const days = Number($('logDays').value);
    $('logDays').value = state.settings.logDays || 0;
    if (days && !await askAction('套用紀錄保留期限', '<p>超過期限的活動紀錄將永久清除。檔案仍依容量輪替，可能較早清除。</p>', '套用')) return;
    try {
      await window.api.updateSettings({ logDays: days });
      state.settings.logDays = days;
      $('logDays').value = days;
      if (days) state.logs = state.logs.filter(l => Date.parse(l.time) >= Date.now() - days * 86400000);
      flash('已更新紀錄保留期限');
    } catch (e) { flash(e.message, 'var(--red)'); }
  };
  $('backupLink').onclick = () => showTab('archive');
}

function initConsole() {
  const body = document.body;
  const width = n => {
    const size = Math.max(196, Math.min(400, window.innerWidth - 610, Number(n) || 250));
    body.style.setProperty('--list-width', size + 'px');
    $('resizeList').setAttribute('aria-valuenow', String(size));
  };
  applyAppearance(); width(localStorage.rcWidth);
  window.addEventListener('resize', () => width(localStorage.rcWidth));
  const narrow = matchMedia('(max-width:1050px)');
  const flyout = on => {
    body.classList.toggle('rail-open', on);
    $('collapseRail').setAttribute('aria-expanded', String($('rail').offsetWidth > 100));
  };
  $('collapseRail').onclick = () => {
    if (narrow.matches) return flyout(!body.classList.contains('rail-open'));
    localStorage.rcRail = $('rail').offsetWidth < 100 ? 'large' : 'small';
    applyAppearance();
  };
  document.addEventListener('pointerdown', e => {
    if (body.classList.contains('rail-open') && !$('rail').contains(e.target)) flyout(false);
  });
  $('tabseg').addEventListener('click', () => flyout(false));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && body.classList.contains('rail-open')) { flyout(false); $('collapseRail').focus(); }
  });
  narrow.addEventListener('change', () => flyout(false));
  $('tabseg').onkeydown = e => {
    if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
    const buttons = [...$('tabseg').querySelectorAll('button')];
    const index = buttons.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length-1 :
      (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    e.preventDefault(); buttons[next].focus();
  };
  $('resizeList').onpointerdown = e => { e.target.setPointerCapture(e.pointerId); };
  $('resizeList').onpointermove = e => {
    if (e.target.hasPointerCapture(e.pointerId)) width(e.clientX - $('sidebar').getBoundingClientRect().left);
  };
  $('resizeList').onpointerup = () => { localStorage.rcWidth = $('sidebar').offsetWidth; };
  $('resizeList').onkeydown = e => {
    if (['ArrowLeft','ArrowRight'].includes(e.key)) {
      width($('sidebar').offsetWidth + (e.key === 'ArrowLeft' ? -12 : 12));
      localStorage.rcWidth = $('sidebar').offsetWidth;
    }
  };
  $('quickSearch').onclick = () => openCommands();
  $('inboxBtn').onclick = () => showTab('inbox');
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || anyOverlayOpen() || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (matchesShortcut(e,'search')) { e.preventDefault(); openCommands(); }
    if (matchesShortcut(e,'settings')) { e.preventDefault(); showTab('settings'); }
    if (matchesShortcut(e,'privacy')) { e.preventDefault(); showSummary(false); }
    if (k === 'z' && !isTyping(e)) { e.preventDefault(); restoreStep(e.shiftKey ? 'redo' : 'undo'); }
  });
  document.addEventListener('contextmenu', e => {
    if (isTyping(e) || anyOverlayOpen() || document.querySelector('dialog[open]')) return;
    const row = /** @type {HTMLElement} */ (e.target).closest('[data-rid],[data-srid],[data-server]');
    if (!(row instanceof HTMLElement)) return;
    e.preventDefault();
    const { rid, srid, server } = row.dataset;
    openCommands(rid ? [['選取路由', () => selectRoute(rid)], ['編輯路由', () => openRoute(rid)], ['刪除路由…', () => deleteRoute(rid)]]
      : srid ? [['編輯規則', () => openSplitSheet(srid)], ['移到頂端', () => commitRules([...state.splitRules.filter(r => r.id === srid), ...state.splitRules.filter(r => r.id !== srid)])]]
      : [['編輯伺服器', () => openSrv(server)], ['刪除伺服器…', () => deleteServerRow(server)]]);
  });
}

function openCommands(context = null) {
  if (anyOverlayOpen() || document.querySelector('dialog[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'rc-dialog palette';
  dialog.setAttribute('aria-label', '指令面板');
  dialog.innerHTML = '<input id="cmdQuery" aria-label="搜尋" placeholder="輸入功能、名稱、位址或規則"><div id="cmdResults"></div>';
  document.body.append(dialog);
  if (!context && recentSearches.length) {
    const history = document.createElement('div');
    history.className = 'rc-tools history';
    for (const q of recentSearches) {
      const button = document.createElement('button');
      button.textContent = q;
      button.onclick = () => { $('cmdQuery').value = q; draw(); $('cmdQuery').focus(); };
      history.append(button);
    }
    $('cmdResults').before(history);
  }
  const commands = context || [
    ...recentCommands(),
    ...consoleTabs.map(([id,label]) => [label, () => showTab(id)]),
    ['設定健康檢查與修復', () => openCheckup()],
    ['新增路由', () => openRoute()], ['新增伺服器', () => openSrv()], ['新增規則', () => openSplitSheet()],
  ];
  // Stop building display strings as soon as the visible results are full.
  function* candidates() {
    yield* commands;
    if (context) return;
    for (const r of state.routes) yield ['路由 · ' + r.label + ' · ' + r.localPort, () => inspectRoute(r.id)];
    for (const s of state.servers) yield ['伺服器 · ' + s.name + ' · ' + s.host, () => openSrv(s.id)];
    for (const r of state.splitRules) yield ['規則 · ' + (r.name || condSummary(rWhen(r)).map(c => c.v).join(' ')), () => {
      if (showTab('split') !== false) openSplitSheet(r.id);
    }];
  }
  let index = 0, results;
  const run = i => { if (results[i]) {
    const query = $('cmdQuery').value.trim();
    if (!context && query) rememberRecent(recentSearches,query.slice(0,64));
    dialog.close(); results[i][1](); } };
  const draw = () => {
    const q = $('cmdQuery').value.trim().toLowerCase();
    results = [];
    for (const command of candidates()) {
      if (command[0].toLowerCase().includes(q)) results.push(command);
      if (results.length === 60) break;
    }
    index = 0;
    $('cmdResults').innerHTML = results.map(([label], i) => `<button data-cmd="${i}" aria-selected="${i === 0}">${esc(label)}</button>`).join('') || '沒有符合的項目';
  };
  $('cmdQuery').oninput = draw;
  $('cmdResults').onclick = e => { if (e.target.dataset.cmd != null) run(+e.target.dataset.cmd); };
  $('cmdQuery').onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); return run(index); }
    if (!results.length || !['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const rows = $('cmdResults').children;
    rows[index].setAttribute('aria-selected','false');
    index = (index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    rows[index].setAttribute('aria-selected','true'); rows[index].scrollIntoView({ block: 'nearest' });
  };
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onclose = () => dialog.remove();
  draw(); dialog.showModal();
}

const versionCounts = s => `${s.servers} 台伺服器 · ${s.routes} 條路由 · ${s.rules} 條規則 · ${s.creds} 筆憑證`;
async function restoreStep(mode, selected = '') {
  try {
    await splitQueue;
    const id = selected || (await window.api.history('list'))[mode];
    if (!id) return flash('沒有可復原或重做的設定');
    const p = await window.api.history('preview', { id });
    const accepted = await askAction('確認還原設定', `<p>目前 ${versionCounts(p.current)}</p><p>還原後 ${versionCounts(p.target)}</p>
      <p>變更範圍 ${esc(p.changes.join('、') || '無差異')}</p>${p.details?.length ? '<details><summary>查看 ' + p.details.length + ' 項異動</summary><ol class="diff">' + p.details.map(d => '<li>' + esc(d) + '</li>').join('') + '</ol></details>' : ''}<p>請先停止執行中的服務。還原後畫面將重新載入，未儲存的輸入將捨棄。瀏覽器檔案與使用量不會還原。</p>`, '還原並重新載入');
    if (!accepted) return;
    await window.api.history('restore', { id, mode, version: p.version });
    finishDraft(); location.reload();
  } catch (e) { flash(e.message, 'var(--red)'); }
}

async function showVersions() {
  const el = $('view-archive');
  try {
    const v = await window.api.history('list');
    if (state.tab !== 'archive') return;
    el.innerHTML = `<div class="rc-heading"><h2>設定備份</h2><div class="rc-tools">
      <button id="stepBack" ${v.undo ? '' : 'disabled'}>復原</button><button id="stepNext" ${v.redo ? '' : 'disabled'}>重做</button>
      <button class="rc-primary" id="saveVersion">儲存設定檔</button></div></div>
      <p class="rc-note">${versionCounts(v.current)}</p>
      <p class="rc-note">設定檔包含伺服器、憑證、路由、分流及程式偏好，以系統加密保存在本機。刪除憑證後，舊版備份仍可能保有副本。外觀與視窗配置由這台電腦共用。</p>
      ${[true,false].map(named => '<h3>' + (named ? '命名設定檔' : '最近 50 次變更前的設定') + '</h3><div class="rc-box">' +
        (v.items.filter(i => i.named === named).map(i => `<div class="rc-item"><span>${esc(i.label)}<small class="rc-sub">${new Date(i.at).toLocaleString()} · ${versionCounts(i)}</small></span>
          <div class="rc-tools"><button data-restore="${esc(i.id)}">比較與還原</button>${named ? '<button data-remove="' + esc(i.id) + '">刪除</button>' : ''}</div></div>`).join('') || '尚無備份') + '</div>').join('')}`;
    $('stepBack').onclick = () => restoreStep('undo');
    $('stepNext').onclick = () => restoreStep('redo');
    $('saveVersion').onclick = async () => {
      const form = await askAction('儲存設定檔', '<input name="name" aria-label="設定檔名稱" maxlength="64" required placeholder="例如 工作環境">', '儲存');
      if (form && String(form.get('name')).trim()) await changeVersion('save', { label: form.get('name') });
    };
    el.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => restoreStep('restore', b.dataset.restore));
    el.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
      if (await askAction('永久刪除這份設定檔？','<p>目前使用的設定不會變動。</p>','刪除')) await changeVersion('remove', { id: b.dataset.remove });
    });
  } catch (e) { el.textContent = e.message; }
}
async function changeVersion(command, options) {
  try { await window.api.history(command, options); await showVersions(); }
  catch (e) { flash(e.message, 'var(--red)'); }
}
