'use strict';

// Keep an in-memory snapshot only while the editor is open.
let draftWatch;
function draftValues(key) {
  if (key === 'ssSave') {
    syncForm();
    return {...state._form, proto:state.proto, auth:state.authOpen, tls:state.tlsInsecure, save:!!$('fSaveCred')?.checked};
  }
  if (key === 'cdSave') return Object.fromEntries(['cdName','cdUser','cdPass','cdNote'].map(id => [id,$(id)?.value]));
  if (key === 'rdSave') return state.draft;
  if (key === 'spSheetSave') return {...state.splitDraft, error:''};
  return state.launchDraft;
}
function trackDraft(key) {
  draftWatch = { key, initial:structuredClone(draftValues(key)), dirty:false };
}
function checkDraft() {
  if (!draftWatch) return false;
  const {key, initial} = draftWatch;
  const values = draftValues(key);
  const dirty = JSON.stringify(initial) !== JSON.stringify(values);
  if (dirty !== draftWatch.dirty) window.api.editorDirty?.(dirty);
  draftWatch.dirty = dirty;
  saveDraftFields(key,initial,values);
  const save = $(key);
  if (save) {
    save.classList.toggle('modified',dirty);
    if (key !== 'lsGo') save.title = (dirty ? '尚未儲存 · ' : '') + 'Ctrl+S';
  }
  const fields = {rdLabel:'label',rdPort:'localPort',fHost:'host',fName:'name',fPort:'port',fGroup:'group',fNote:'note',fPass:'pass',fUser:'user',spDraftName:'name',lsArgs:'exeArgs',lsPath:'exePath'};
  for (const id of [...Object.keys(fields),'cdName','cdUser','cdPass','cdNote']) {
    const field = fields[id] || id;
    $(id)?.classList.toggle('modified',initial[field] !== values[field]);
  }
  return dirty;
}
function finishDraft() {
  if (draftWatch) clearDraftFields();
  if (draftWatch?.dirty) window.api.editorDirty?.(false);
  draftWatch = null;
}
function discardDraft() {
  if (!draftWatch) return true;
  if ((draftWatch.key !== 'lsGo' && $(draftWatch.key)?.disabled) || state.launchBusy && draftWatch.key === 'lsGo' || (checkDraft() && !window.confirm('尚有未儲存的修改，確定捨棄？'))) return false;
  finishDraft();
  return true;
}

const shortcutDefaults = {search:'Ctrl+K', add:'Ctrl+N', settings:'Ctrl+,', privacy:'Ctrl+Shift+P'};
const shortcut = id => localStorage['key.'+id] || shortcutDefaults[id];
const keyChord = e => 'Ctrl+' + (e.shiftKey ? 'Shift+' : '') + e.key.toUpperCase();
const matchesShortcut = (e,id) => (e.ctrlKey || e.metaKey) && !e.altKey && keyChord(e) === shortcut(id);
const recentPages = [], recentEdits = [], recentSearches = [];
function rememberRecent(list,value) {
  if (list.includes(value)) list.splice(list.indexOf(value),1);
  list.unshift(value);
  list.length = Math.min(4,list.length);
}
function rememberEdit(tab,id) { rememberRecent(recentEdits,tab+'|'+id); }
function recentCommands() {
  const commands = recentPages.filter(k => k !== state.tab).map(k => ['最近瀏覽 · '+consoleTabs.find(t=>t[0]===k)[1],()=>{ showTab(k); }]);
  for (const item of recentEdits) {
    const [tab,id] = item.split('|');
    const row = ({dashboard:state.routes,servers:state.servers,split:state.splitRules})[tab]?.find(r=>r.id===id);
    if (row) commands.push(['最近編輯 · '+(row.name || row.label || '未命名'),()=> {
      if (showTab(tab) !== false) ({dashboard:openRoute,servers:openSrv,split:openSplitSheet})[tab](id);
    }]);
  }
  return commands;
}
const navGroups = [['工作區','home','dashboard','servers','split'],['監控','monitor','usage','logs','inbox'],['管理','diagnostics','creds','archive']];
function layoutOrder(key,ids) {
  const prior = {'工作區':'工作','監控':'分析與紀錄'}[key];
  const saved = (localStorage[key] || (prior && localStorage[prior]) || '').split(',');
  return [...new Set([...saved.filter(id=>ids.includes(id)),...ids])];
}
function orderedTabs() {
  const ids = navGroups.flatMap(([group,...keys]) => layoutOrder(group,keys));
  return [...ids,'settings'].filter(id => !localStorage['hide.'+id] || id === state.tab).map(id => consoleTabs.find(t=>t[0]===id));
}
function redrawTabs() {
  $('tabseg').replaceChildren();
  renderTabs();
}
function layoutControls(root,key,labels,apply) {
  const ids = layoutOrder(key,Object.keys(labels));
  root.innerHTML = ids.map((id,i)=>`<div class="rc-tools layout-row"><label><input type="checkbox" ${localStorage['hide.'+id]?'':'checked'}> ${labels[id]}</label>
    <button aria-label="上移${labels[id]}" ${i?'':'disabled'}>↑</button><button aria-label="下移${labels[id]}" ${i===ids.length-1?'disabled':''}>↓</button></div>`).join('');
  [...root.children].forEach((el,i)=>{
    el.querySelector('input').onchange = e => { localStorage['hide.'+ids[i]] = e.target.checked ? '' : '1'; apply(); };
    el.querySelectorAll('button').forEach((b,j)=>b.onclick=()=>{
      ids.splice(i+(j?1:-1),0,...ids.splice(i,1));
      localStorage[key] = ids.join(',');
      layoutControls(root,key,labels,apply); apply();
    });
  });
}

let monitorTimer, summaryTimer, releaseTimer, releasedTab;
function elapsedText(n) {
  return [Math.floor(n/3600), Math.floor(n/60)%60, Math.floor(n)%60].map(v=>String(v).padStart(2,'0')).join(':');
}
function updateStudio(tab) {
  syncDebugStatus();
  if (recentPages[0] !== tab && (localStorage['hide.'+tab] || localStorage['hide.'+recentPages[0]])) redrawTabs();
  rememberRecent(recentPages,tab);
  clearInterval(monitorTimer);
  const output = $('resources');
  if (output?.hidden || !output?.open || tab !== 'settings' || document.hidden || $('summaryMode')) return;
  const refresh = async () => {
    try {
      const m = await window.api.resources();
      output.querySelector('output').textContent = 'CPU '+m.cpu.toFixed(1)+'%　記憶體 '+m.memory.toFixed(1)+' MiB　執行 '+elapsedText(m.uptime);
    } catch { output.querySelector('output').textContent = '目前無法讀取資源用量'; }
  };
  refresh(); monitorTimer = setInterval(refresh,5000);
}
function buildStudioSettings() {
  const root = $('view-settings');
  const categories = {
    '全部': [], '一般': ['外觀','行為'], '連線與保護': ['連線','斷線保護','規則庫'],
    'MCP': ['MCP 整合'], '資料與更新': ['資料','關於'], '進階': [],
  };
  root.insertAdjacentHTML('afterbegin', `<header class="settings-find">
    <div class="rc-heading"><h2>設定</h2><div class="rc-tools">
      <span id="settingsCount" role="status"></span>
      <input type="search" placeholder="搜尋所有設定" aria-label="搜尋所有設定" id="settingsQuery">
    </div></div>
    <div id="settingsCategories" role="group" aria-label="設定類別">${Object.keys(categories).map((name,i) =>
      `<button aria-pressed="${i===0}">${name}</button>`).join('')}</div>
    </header><div id="settingsEmpty" class="rc-box" hidden>找不到符合的設定<button>清除搜尋</button></div>`);
  root.insertAdjacentHTML('beforeend',`<section class="rc-box studio-group">
    <details><summary>快捷鍵</summary><p class="rc-note">點選欄位，再按 Ctrl 加英文字母，可搭配 Shift。</p>
    <div id="keyRows" class="rc-tools"></div><p role="status" id="keyMessage"></p></details>
    <details><summary>側欄順序與顯示</summary><div id="navLayout"></div></details>
    <details id="resources"><summary>資源監視器</summary><output></output></details>
    <details id="healthPanel"><summary>診斷模式 DEBUG 與復原</summary>
    <p>開啟後記錄 10 分鐘的 CPU、記憶體及異常類別。只保留在記憶體，不會自動上傳。</p>
    <div class="rc-tools"><button id="toggleDebug">啟動診斷</button><button id="saveDebug">匯出診斷報告</button><button id="clearDebug">清除資料</button></div>
    <p role="status" id="debugState"></p>
    <div class="rc-tools"><button id="fixTray">重建系統匣圖示</button><button id="oldSetup">顯示先前安裝檔</button><button id="dropDraft">清除復原草稿</button></div>
    <p>僅加密保存編輯中的名稱與群組，最多 24 小時。更新前若有安裝快取，保留一份供手動回復。</p></details>
    <details><summary>版本更新紀錄 · 1.9.2</summary><p>1.9.2 · 即時連線在背景收到路由歸零或停止通知時會移除對應項目，回到前景立即更新。手動暫停仍保留當時的畫面。</p><p>1.9.1 · 即時連線顯示握手與等待上游的請求。健康檢查和 MCP 區分設定有效、本機監聽及最近連線結果。</p><p>1.9.0 · 新增健康檢查頁、串鏈測試、即時連線與命中紀錄。伺服器支援卡片、測試趨勢，MCP 可查看活動、測試及換鑰。</p><p>1.7.0 · 總覽可切換即時速率與七日用量。健康檢查可預覽、批次修復和復原失效的分流走向。</p><p>1.6.1 · 總覽卡片可開啟相關頁面，精簡側欄顯示文字。設定支援分類篩選及複製 Codex 用的 TOML。</p><p>1.6.0 · 新增唯讀 MCP，可查詢路由與流量、模擬分流。預設關閉。</p><p>1.5.0 · 新增限時診斷、草稿及異常復原、低記憶體處理。</p><p>1.4.2 · 改善睡眠喚醒、工作區異常復原和版本更新提示。</p><p>1.4.1 · Windows 會記住最大化狀態，移除螢幕後可找回視窗。改善從系統匣返回與草稿保護。</p><p>1.4.0 · 新增未儲存提醒、逐項還原預覽、通知篩選、隱私畫面、迷你視窗及可調整的總覽。背景閒置時會釋放大型清單。</p></details>
    <div class="rc-tools"><button id="clearRecent">清除本次最近瀏覽、編輯與搜尋</button></div></section>`);
  initHealthPanel();
  $('resources').ontoggle = () => updateStudio(state.tab);
  $('clearRecent').onclick = () => { recentPages.length = recentSearches.length = recentEdits.length = 0; flash('已清除最近紀錄'); };
  for (const [group,...ids] of navGroups) {
    const block = document.createElement('section');
    block.innerHTML = '<b>'+group+'</b><div></div>';
    $('navLayout').append(block);
    layoutControls(block.lastChild,group,Object.fromEntries(ids.map(id=>[id,consoleTabs.find(t=>t[0]===id)[1]])),redrawTabs);
  }
  const actions = {search:'全域搜尋',add:'新增',settings:'設定',privacy:'隱私畫面'};
  for (const [id,label] of Object.entries(actions)) {
    const field = document.createElement('label');
    field.innerHTML = label+' <input readonly size="13">';
    const input = field.querySelector('input');
    input.value = shortcut(id);
    input.onkeydown = e => {
      if (!e.ctrlKey || ['Control','Shift'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const chord = keyChord(e);
      const reserved = ['S','Z','L','C','V','X','A','W','R','T','F','Y','Q','P'];
      if (e.altKey || !/^[a-z,]$/i.test(e.key) || reserved.includes(e.key.toUpperCase()) && chord !== 'Ctrl+Shift+P' ||
        Object.keys(actions).some(k=>k!==id && shortcut(k)===chord)) {
        $('keyMessage').textContent='快捷鍵重複或已保留'; return;
      }
      input.value = localStorage['key.'+id] = chord;
      $('keyMessage').textContent='已儲存';
      $('quickSearch').querySelector('kbd').textContent=shortcut('search'); syncAddButton();
    };
    $('keyRows').append(field);
  }
  const reset = document.createElement('button');
  reset.textContent = '還原快捷鍵';
  reset.onclick = () => {
    Object.keys(actions).forEach((id,i)=>{
      localStorage.removeItem('key.'+id);
      $('keyRows').querySelectorAll('input')[i].value = shortcut(id);
    });
    $('quickSearch').querySelector('kbd').textContent=shortcut('search');
    $('keyMessage').textContent = '已還原預設快捷鍵';
  };
  $('keyRows').append(reset);
  const groups = [...root.querySelectorAll('#appearance,.settings-group,.studio-group > *')];
  const search = $('settingsQuery');
  const filters = [...$('settingsCategories').children];
  function filterSettings(category) {
    const q = search.value.trim().toLowerCase();
    for (const button of filters) button.setAttribute('aria-pressed',String(button.textContent === category));
    let count = 0;
    for (const group of groups) {
      const section = group.dataset.section || (group.id === 'appearance' ? '外觀' : '進階');
      const included = category === '全部' || category === section || categories[category].includes(section);
      const tips = [...group.querySelectorAll('[data-tip]')].map(el => el.dataset.tip);
      group.hidden = !included || ![group.textContent,...tips].join(' ').toLowerCase().includes(q);
      if (!group.hidden) count++;
    }
    root.querySelector('.studio-group').hidden = !root.querySelector('.studio-group > :not([hidden])');
    $('settingsEmpty').hidden = !!count;
    $('settingsCount').textContent = q && count ? count+' 個符合項目' : '';
    $('content').scrollTop = 0;
    updateStudio(state.tab);
  }
  for (const button of filters) button.onclick = () => {
    search.value = '';
    filterSettings(button.textContent);
  };
  search.oninput = () => filterSettings('全部');
  $('settingsEmpty').querySelector('button').onclick = () => {
    filters[0].click();
    search.focus();
  };
}

async function showSummary(mini) {
  if ($('summaryMode') || anyOverlayOpen() || document.querySelector('dialog[open]')) return;
  closeMenu(); hideTip();
  const panel = document.createElement('section');
  panel.id = 'summaryMode';
  panel.className = mini ? 'mini' : 'private';
  panel.innerHTML = `<div class="summary-card"><div class="rc-heading"><b>RelayClient · ${mini?'迷你視窗':'隱私畫面'}</b><div class="summary-actions"><button class="studio-icon" id="miniMin" aria-label="最小化" title="最小化">—</button><button id="showWorkspace" title="返回工作區 (Esc)">返回 ↗</button></div></div>
    <div class="rc-heading"><span id="miniStatus"></span><span id="miniTime"></span></div>
    <div class="rc-heading"><strong id="miniDown"></strong><strong id="miniUp"></strong></div></div>`;
  document.body.append(panel);
  $('miniMin').onclick = () => window.api.windowMinimize();
  $('app').inert = true;
  document.body.classList.add('summary-only'); scheduleRates();
  updateStudio(state.tab);
  const draw = () => {
    const sessions = runningRouteIds().map(id=>ses(id));
    const total = k => fmtBytes(sessions.reduce((n,s)=>n+(s[k]||0),0))+'/s';
    const values = {
      miniStatus:sessions.length ? sessions.length+' 條執行中' : '目前閒置',
      miniTime:elapsedText(sessions.reduce((n,s)=>Math.max(n,s.uptime||0),0)),
      miniDown:'↓ '+total('down'), miniUp:'↑ '+total('up')
    };
    for (const [id,value] of Object.entries(values)) {
      if ($(id).textContent !== value) $(id).textContent = value;
    }
  };
  const refresh = () => {
    clearInterval(summaryTimer);
    if (!document.hidden) {
      draw();
      summaryTimer = setInterval(draw,1000);
    }
  };
  const exit = async () => {
    const back = $('showWorkspace');
    if (!back || back.disabled) return;
    back.disabled = true;
    if (mini) {
      try { await window.api.setMini(false); }
      catch {
        back.disabled = false;
        back.textContent = '還原失敗，重試';
        return;
      }
    }
    document.removeEventListener('visibilitychange',refresh);
    clearInterval(summaryTimer);
    panel.remove(); $('app').inert = false;
    activeMonitor?.refresh();
    document.body.classList.remove('summary-only'); scheduleRates();
    updateStudio(state.tab);
    $(mini?'miniBtn':'privacyBtn').focus({preventScroll:true});
  };
  draw();
  if (mini) {
    try { await window.api.setMini(true); }
    catch { mini = false; await exit(); flash('無法開啟迷你視窗','var(--red)'); return; }
  }
  $('showWorkspace').onclick = exit;
  $('showWorkspace').focus();
  document.addEventListener('visibilitychange',refresh);
  refresh();
}
function initStudio() {
  $('quickSearch').querySelector('kbd').textContent = shortcut('search');
  for (const [id,title,path] of [['privacyBtn','隱私畫面','M3 3l18 18M9 5Q17 3 22 12l-3 4M5 7l-3 5Q8 21 16 18M9 9a4 4 0 0 0 6 6'],['miniBtn','迷你置頂視窗','M3 4h18v16H3zM11 11h8v7h-8z']]) {
    $('btnTheme').insertAdjacentHTML('beforebegin',`<button class="studio-icon" title="${title}" aria-label="${title}" id="${id}">${iconSvg([path],16)}</button>`);
    $(id).onclick = () => showSummary(id === 'miniBtn');
  }
  document.addEventListener('keydown', e=>{
    if ($('summaryMode')) {
      if (e.key === 'Escape' || matchesShortcut(e,'privacy')) { e.preventDefault(); $('showWorkspace').click(); }
      e.stopImmediatePropagation(); return;
    }
    if (e.isComposing || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='s' && draftWatch && draftWatch.key !== 'lsGo') {
      e.preventDefault(); if (!e.repeat && !state.alert && !state.splitUac) $(draftWatch.key)?.click();
    }
  },true);
  document.addEventListener('input', e=>{
    if (!draftWatch) return;
    const f = /** @type {HTMLInputElement} */ (e.target);
    if (draftWatch.key==='cdSave' && ['cdName','cdUser','cdPass','cdNote'].includes(f.id)) state.cdraft[f.id.slice(2).toLowerCase()] = f.value;
    if (['fPort','fHost'].includes(f.id)) {
      const invalid = f.id==='fHost' ? !f.value.trim() : !validPortStr(f.value);
      f.setAttribute('aria-invalid',String(invalid));
      f.title = invalid ? (f.id==='fHost' ? '請輸入主機位址' : '連接埠範圍 1–65535') : '';
    }
    checkDraft();
  });
  document.addEventListener('click',()=>{ if (draftWatch) setTimeout(checkDraft,0); },true);
  document.addEventListener('change',()=>{ if (draftWatch) checkDraft(); });
  window.api.onMemoryPressure?.(trimWorkspace);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && draftWatch) flushDraftFields();
    clearTimeout(releaseTimer);
    if (document.hidden) {
      checkDraft();
      releaseTimer = setTimeout(releaseWorkspace,120000);
    } else if (releasedTab) {
      if (releasedTab===state.tab) showTab(state.tab);
      releasedTab = null;
    }
    updateStudio(state.tab);
  });
}

function setupHome(rows,rank,names) {
  const root = $('view-home'), grid = root.querySelector('.summary-grid');
  const labels = {active:'執行路由',nodes:'伺服器',connections:'連線數',week:'近七天流量'};
  const cards = Object.fromEntries(Object.keys(labels).map((key,i)=>[key,grid.children[i]]));
  const links = {active:'dashboard', nodes:'servers', connections:'monitor', week:'usage'};
  for (const [id,card] of Object.entries(cards)) {
    const [tab,label,icon] = consoleTabs.find(item => item[0] === links[id]);
    card.dataset.card = id;
    card.insertAdjacentHTML('beforeend', `<button class="metric-link" data-go="${tab}" title="前往${label}" aria-label="前往${label}">${iconSvg([icon],16)}</button>`);
  }
  const apply = () => {
    for (const id of layoutOrder('homeCards',Object.keys(labels))) {
      cards[id].hidden = !!localStorage['hide.'+id];
      grid.append(cards[id]);
    }
  };
  apply();
  for (const [id,el] of Object.entries(cards)) {
    el.draggable = true;
    el.ondragstart = e => e.dataTransfer.setData('application/x-card',id);
    el.ondragover = e => e.preventDefault();
    el.ondrop = e => {
      e.preventDefault();
      const from = e.dataTransfer.getData('application/x-card');
      const ids = layoutOrder('homeCards',Object.keys(labels)), target = ids.indexOf(id);
      if (!ids.includes(from)) return;
      ids.splice(target,0,...ids.splice(ids.indexOf(from),1));
      localStorage.homeCards = ids.join(','); apply();
    };
  }
  $('details').insertAdjacentHTML('beforebegin','<button id="cardsBtn">自訂卡片</button>');
  $('cardsBtn').onclick = () => {
    const dlg = document.createElement('dialog');
    dlg.className = 'rc-dialog';
    dlg.innerHTML = '<h3>總覽卡片</h3><p>也可以在總覽拖曳卡片調整順序。</p><div></div><form method="dialog" class="rc-tools"><button>完成</button></form>';
    document.body.append(dlg);
    dlg.onclose = () => dlg.remove();
    layoutControls(dlg.querySelector('div'),'homeCards',labels,apply); dlg.showModal();
  };
  const today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate()-1);
  const total = date => {
    const day = dateKey(+date);
    return rows.reduce((n,r)=>dateKey(r.time)===day ? n+r.up+r.down : n,0);
  };
  const current = total(today), previous = total(yesterday), diff = current-previous;
  const top = [...rank].sort(([,a],[,b])=>b.down+b.up-a.down-a.up).slice(0,3);
  root.querySelector('.trend-panel').insertAdjacentHTML('beforeend',`<section class="usage-strip">
    <div><b>今日 ${fmtBytes(current)}</b> <small>昨日 ${fmtBytes(previous)} · ${diff===0?'持平':(diff>0?'增加 ':'減少 ')+fmtBytes(Math.abs(diff))}</small></div>
    <div><small>七日用量排行</small> ${top.map(([id,r],i)=>'<span>'+(i+1)+' '+esc(names.get(id)||'已移除')+' · '+fmtBytes(r.up+r.down)+'</span>').join('') || '尚無紀錄'}</div></section>`);
}
