'use strict';
// 骨架（mount）、標題列分頁、側邊欄路由清單、無路由時的導引。
// renderer 的各檔都是一般 <script>（不是 module），最外層的宣告在各檔之間共用；載入順序見 index.html。

// =====================================================================================
// 骨架（建一次）
// =====================================================================================
function mount() {
  app.innerHTML = `
  <div style="width:100%;height:100%;display:flex;flex-direction:column;background:var(--bg);color:var(--text);overflow:hidden;font-size:14px;-webkit-font-smoothing:antialiased">

    <div class="titlebar">
      <div class="app-brand">
        <svg width="28" height="28" viewBox="0 0 256 256" style="border-radius:7px;flex-shrink:0">
          <rect x="0" y="0" width="256" height="256" rx="56" fill="var(--accent)"></rect>
          <circle cx="128" cy="128" r="76" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="18"></circle>
          <path d="M128 52 A76 76 0 0 1 204 128" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round"></path>
          <path id="markArc" d="M52 128 A76 76 0 0 0 128 204" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="18" stroke-linecap="round"></path>
          <circle cx="128" cy="128" r="20" fill="#fff"></circle>
        </svg>
        <div style="display:flex;flex-direction:column;line-height:1.3;gap:1px;min-width:0">
          <span style="font-size:13.5px;font-weight:600;letter-spacing:-.2px;white-space:nowrap">RelayClient</span>
          <span id="status" style="font-size:11px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">未執行</span>
        </div>
      </div>
      <button id="quickSearch" aria-label="全域搜尋">搜尋功能、路由與規則 <kbd>Ctrl K</kbd></button>
      <div class="title-actions">
        <button id="btnAdd" class="hvBright" title="新增路由 (Ctrl+N)" style="display:flex;align-items:center;justify-content:center;gap:5px;border:none;cursor:pointer;height:30px;min-width:104px;padding:0 11px;border-radius:8px;background:var(--accent);color:var(--on-accent);font-size:12.5px;font-weight:600;white-space:nowrap">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>新增路由
        </button>
        <button id="inboxBtn" title="通知中心" aria-label="通知中心">通知 <span id="unread">0</span></button>
        <button id="btnTheme" class="hvFill2" title="切換深淺色" aria-label="切換深淺色" style="width:28px;height:28px;border:none;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"></circle><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"></path></svg>
        </button>
        <div class="window-actions">
          <button id="btnMin" class="hvFill2" title="最小化" aria-label="最小化" style="width:26px;height:26px;border:none;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center"><svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.4"><line x1="2" y1="6" x2="10" y2="6"></line></svg></button>
          <button id="btnMax" class="hvFill2" title="最大化" aria-label="最大化" style="width:26px;height:26px;border:none;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center"><svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="8" height="8" rx="1.5"></rect></svg></button>
          <button id="btnClose" class="hvRed" title="關閉" aria-label="關閉" style="width:26px;height:26px;border:none;border-radius:7px;background:transparent;color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center"><svg width="11" height="11" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.5"><line x1="2.5" y1="2.5" x2="9.5" y2="9.5"></line><line x1="9.5" y1="2.5" x2="2.5" y2="9.5"></line></svg></button>
        </div>
      </div>
    </div>

    <div class="rc-bar" role="status">
      <span id="proxyNow"></span><button id="proxyMove" hidden>切換至所選路由</button>
      <button id="engineNow"></button><button id="checkNow" title="檢查路由與分流設定">健康檢查</button>
    </div>
    <div id="applyNotice" class="rc-bar" hidden><span id="applyReason"></span><button id="applyRetry">重新套用</button></div>
    <div id="banner" style="display:none;flex-shrink:0;align-items:center;gap:10px;padding:9px 16px;background:var(--accent-dim);border-bottom:1px solid var(--sep);font-size:12.5px;animation:toastIn .22s ease-out">
      <span style="width:7px;height:7px;border-radius:50%;background:var(--accent);flex-shrink:0"></span>
      <span id="bannerText" style="flex:1"></span>
      <button id="bannerDismiss" class="hvFill2" style="border:none;background:transparent;color:var(--text2);cursor:pointer;font-size:12px;padding:2px 6px;border-radius:6px">關閉</button>
    </div>

    <div id="ksBar"></div>

    <div style="flex:1;display:flex;overflow:hidden;position:relative">
      <nav id="rail" aria-label="主選單">
        <button id="collapseRail" title="收合或展開導覽" aria-label="收合或展開導覽"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>收合導覽</span></button>
        <div id="tabseg"></div>
      </nav>
      <div id="sidebar" style="width:264px;flex-shrink:0;display:flex;flex-direction:column;background:var(--panel);border-right:1px solid var(--sep)">
        <div class="route-heading">
          <span id="sideCount" style="font-size:12px;font-weight:600;color:var(--text2);letter-spacing:.2px">路由 · 0</span>
          <span id="sideRunning" style="margin-left:auto;font-size:11px;color:var(--text3);font-family:'JetBrains Mono','Cascadia Mono',Consolas,monospace"></span>
        </div>
        <div class="route-tools"><input type="search" id="routeQuery" placeholder="名稱、端口或節點" aria-label="搜尋路由">
          <button id="onlyLive" aria-pressed="false" title="只顯示執行中的路由">執行中</button></div>
        <div id="routeList" style="flex:1;overflow-y:auto;padding:0 10px 12px;display:flex;flex-direction:column;gap:8px"></div>
      </div>

      <div id="resizeList" role="separator" aria-label="路由清單寬度" aria-orientation="vertical" tabindex="0"></div>
      <div id="content" style="flex:1;overflow-y:auto;padding:18px 22px 24px;min-width:0">
        <div id="view-monitor" class="ops" hidden></div>
        <div id="view-diagnostics" class="ops" hidden></div>
        <div id="view-home" hidden></div>
        <div id="view-usage" hidden></div>
        <div id="view-archive" hidden></div>
        <div id="view-inbox" hidden></div>
        <div id="view-guide" style="height:100%;display:none"></div>
        <div id="view-dash" style="display:none"></div>
        <div id="view-servers" style="display:none"></div>
        <div id="view-logs" style="height:100%;display:none"></div>
        <div id="view-creds" style="display:none"></div>
        <div id="view-settings" style="display:none"></div>
        <div id="view-split" style="display:none"></div>
      </div>

      <div id="sheetMount"></div>
      <div id="srvSheetMount"></div>
      <div id="splitSheetMount"></div>
      <div id="launchSheetMount"></div>
      <div id="splitUacMount"></div>
      <div id="alertMount"></div>
      <div id="ksMount"></div>
      <div id="menuMount"></div>
      <div id="toast" role="status" aria-live="polite" aria-atomic="true" style="display:none;position:absolute;bottom:18px;left:0;right:0;margin:0 auto;width:max-content;max-width:calc(100% - 32px);z-index:80;padding:10px 15px;background:var(--panelq);backdrop-filter:blur(20px);border:1px solid var(--sep);border-radius:11px;box-shadow:var(--shadow);font-size:12.5px;animation:toastIn .2s ease-out;align-items:center;gap:8px">
        <span id="toastDot" style="width:7px;height:7px;border-radius:50%;background:var(--accent)"></span><span id="toastText"></span>
      </div>
    </div>
  </div>`;

  buildDashboard();
  initConsole();

  const routeList = $('routeList');
  routeList.onclick = e => {
    const row = e.target.closest('[data-rid]');
    if (!row) return;
    const id = row.dataset.rid;
    switch (e.target.closest('[data-act]')?.dataset.act) {
      case 'power': return togglePower(id);
      case 'browser': return openLaunchSheet(id);
      case 'edit': return openRoute(id);
      case 'del': return deleteRoute(id);
      default: selectRoute(id);
    }
  };
  routeList.onkeydown = e => {
    if (!e.target.matches('[data-rid]') || (e.key !== 'Enter' && e.code !== 'Space')) return;
    e.preventDefault();
    selectRoute(e.target.dataset.rid);
  };
  $('routeQuery').oninput = renderSidebar;
  $('onlyLive').onclick = () => {
    const b = $('onlyLive');
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    renderSidebar();
  };
  $('routeQuery').onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const first = $('routeList').querySelector('[data-rid]');
    if (first) { selectRoute(first.dataset.rid); $('routeList').querySelector('[data-rid]')?.focus(); }
  };
  $('proxyMove').onclick = () => toggleSys(true);
  $('engineNow').onclick = () => showTab('split');
  $('applyRetry').onclick = retryApply;
  $('btnTheme').onclick = () => setTheme(state.theme === 'dark' ? '淺色' : '深色');
  $('btnAdd').onclick = () => { const a = tabAdd(); if (a) a.go(); };
  $('btnMin').onclick = () => window.api.windowMinimize();
  const maximize = $('btnMax'), maximizeIcon = maximize.innerHTML;
  maximize.onclick = () => window.api.windowMaximize();
  window.api.onMaximized?.(on => {
    maximize.title = on ? '還原視窗' : '最大化';
    maximize.setAttribute('aria-label',maximize.title);
    maximize.innerHTML = on ? iconSvg(['M4 8h12v12H4zM8 8V4h12v12h-4'],15) : maximizeIcon;
  });
  $('btnClose').onclick = () => window.api.windowClose();
  $('bannerDismiss').onclick = () => { state.banner = ''; state.sysHintSeen = true; showBanner(); };

  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.defaultPrevented) return;
    if (matchesShortcut(e,'add')) {
      e.preventDefault();
      const a = tabAdd(); if (a) a.go();   // 沒有新增動作的分頁（紀錄、設定）就不做事
    }
    // Ctrl+1–6 切分頁；Ctrl+L 用選取的路由開瀏覽器
    if ((e.metaKey || e.ctrlKey) && /^[1-6]$/.test(e.key)) {
      e.preventDefault();
      const order = ['dashboard', 'split', 'servers', 'logs', 'creds', 'settings'];
      showTab(order[Number(e.key) - 1]);
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      const rid = state.sel || (state.routes[0] || {}).id;
      if (rid) openLaunchSheet(rid); else flash('請先建立一條路由', 'var(--amber)');
    }
    if (e.code === 'Space' && state.tab !== 'split' && !anyOverlayOpen() && e.target === document.body) { e.preventDefault(); togglePower(); }
    // 一次只關最上面那一層：以前選單跟底下的面板會一起被關掉，填到一半的表單就沒了
    if (e.key === 'Escape' && state.menu) { e.preventDefault(); closeMenu(); return; }
    if (e.key === 'Escape' && $('ksBox')) return;   // 斷線保護對話框必須做出選擇
    if (e.key === 'Escape' && $('tipBox')) { hideTip(); return; }
    // 順序照疊放：告警 > 權限說明 > 各面板（斷線保護對話框刻意不能用 Esc 關）
    if (e.key === 'Escape') { if (state.alert) closeAlert(); else if (state.splitUac) closeSplitUac(); else if (state.launchSheet) closeLaunchSheet(); else if (state.splitSheet) closeSplitSheet(); else if (state.srvSheet) closeSrvSheet(); else if (state.routeSheet) closeRouteSheet(); }
  });
  document.addEventListener('click', () => closeMenu(), true);
  initDialogFocus(); initStudio();
}

// =====================================================================================
// 標題列分頁 + 狀態
// =====================================================================================
function renderTabs() {
  const tabs = orderedTabs();
  if ($('tabseg').childElementCount) {
    const old = $('tabseg').querySelector('[aria-selected=true]');
    if (old?.dataset.tab !== state.tab) {
      old?.setAttribute('aria-selected','false');
      $('tabseg').querySelector(`[data-tab="${CSS.escape(state.tab)}"]`)?.setAttribute('aria-selected','true');
    }
    return;
  }
  $('tabseg').setAttribute('role', 'tablist');
  $('tabseg').setAttribute('aria-orientation', 'vertical');
  const compactNames = {monitor:'連線',diagnostics:'檢查',split:'分流',servers:'伺服器',usage:'流量',logs:'紀錄',inbox:'通知',archive:'備份',creds:'憑證'};
  $('tabseg').innerHTML = tabs.map(([k, label, icon, key]) =>
    `<button data-tab="${k}" data-short="${compactNames[k] || label}" role="tab" aria-selected="${state.tab === k}" aria-label="${label}" title="${label}${key ? ' (Ctrl+' + key + ')' : ''}">${iconSvg([icon], 17)}<span>${label}</span></button>`).join('');
  for (const [group,...keys] of navGroups) {
    const first = [...$('tabseg').children].find(b=>keys.includes(b.dataset.tab));
    first?.insertAdjacentHTML('beforebegin','<span class="nav-group" aria-hidden="true">'+group+'</span>');
  }
  $('tabseg').querySelectorAll('button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

}

function syncTitlebar() {
  updateOverview();
  renderTabs();
  updateBadges();
  syncAddButton();
  if (state.tab === 'split') { syncSplitTitlebar(); return; }
  const runIds = runningRouteIds(), actIds = activeRouteIds();
  const st = $('status'); if (!st) return;

  // 標題列只顯示路由執行摘要。
  const first = runIds.length === 1 ? (state.routes.find(r => r.id === runIds[0]) || {}) : null;
  st.textContent = runIds.length > 1 ? `${runIds.length} 條路由執行中`
    : first ? `執行中 · ${first.label || '未命名路由'}`
    : actIds.length ? '正在啟動…' : '未執行';
  st.title = st.textContent;
  st.style.color = runIds.length ? 'var(--good)' : actIds.length ? 'var(--amber)' : 'var(--text3)';

  renderDashStatus(runIds, actIds);
  $('markArc').setAttribute('stroke', runIds.length ? '#7fe3bd' : 'rgba(255,255,255,.55)');
}

// 儀表板首列顯示路由與斷線保護狀態，並提供分流引擎開關。
// 各段自己著色、可點跳分頁。
function renderDashStatus(runIds, actIds) {
  const st = $('dashStatus'); if (!st || state.tab !== 'dashboard') return;
  const key = [runIds.length, actIds.length, !!state.killswitch?.tripped, !!state.settings.killSwitch, state.splitEngine].join('/');
  if (st.dataset.summary === key) return;
  st.dataset.summary = key;
  const segs = [
    { label: runIds.length ? `${runIds.length} 條路由執行中` : actIds.length ? '路由連線中' : '沒有路由執行',
      color: runIds.length ? 'var(--good)' : actIds.length ? 'var(--amber)' : 'var(--text2)', tab: 'dashboard' },
    state.killswitch && state.killswitch.tripped
      ? { label: '斷線保護已觸發', color: 'var(--red)', tab: 'split' }
      // 斷線保護只在分流引擎執行時才有作用；引擎沒開時寫「就緒」會讓人以為有保護
      : { label: !state.settings.killSwitch ? '斷線保護停用' : splitRunning() ? '斷線保護就緒' : '斷線保護待命',
          tip: state.settings.killSwitch && !splitRunning() ? '分流引擎沒有執行，斷線保護目前不起作用；啟動引擎後才會保護' : '',
          color: state.settings.killSwitch && splitRunning() ? 'var(--good)' : 'var(--text2)', tab: state.settings.killSwitch && !splitRunning() ? 'split' : 'settings' },
  ];
  // 末端的分流引擎開關：設計稿是「迷你開關 + 文字」包在一顆有框的鈕裡，
  // 不是徽章。開關本身 32×18、鈕 26 高，狀態靠顏色與撥桿位置表達。
  const engOn = splitRunning(), engBusy = state.splitEngine === 'starting';
  const engTip = engOn ? '停止引擎：程式與網域規則將失效' : '啟動引擎：依程式與網域規則自動分流（需管理員權限）';
  const pill = `<button id="stEnginePill" class="hvFill2" role="switch" aria-checked="${engOn}" aria-label="分流引擎" title="${engTip}" style="display:flex;align-items:center;gap:7px;border:1px solid var(--sep);background:var(--card);padding:0 9px 0 6px;height:26px;border-radius:13px;cursor:pointer;color:${engOn ? 'var(--good)' : engBusy ? 'var(--amber)' : 'var(--text2)'};font-weight:500;font-size:12px;white-space:nowrap">
    <span style="width:32px;height:18px;border-radius:9px;position:relative;background:${engOn ? 'var(--good)' : 'var(--fill)'};transition:background .22s;flex-shrink:0"><span style="position:absolute;top:2px;left:${engOn ? '16px' : '2px'};width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .22s cubic-bezier(.32,.72,0,1)"></span></span>${engBusy ? '分流引擎啟動中' : engOn ? '分流引擎執行中' : '分流引擎未執行'}
  </button>`;
  st.innerHTML = segs.map((g, i) =>
    `${i ? '<span style="color:var(--text3);margin:0 6px">·</span>' : ''}<button data-stseg="${g.tab}"${g.tip ? ` data-tip="${esc(g.tip)}"` : ''} style="border:none;background:transparent;padding:0;cursor:pointer;font-weight:500;font-size:12.5px;white-space:nowrap;color:${g.color}">${esc(g.label)}</button>`).join('') + pill;
  st.querySelectorAll('[data-stseg]').forEach(b => b.onclick = () => showTab(b.dataset.stseg));
  $('stEnginePill').onclick = () => toggleSplitEngine();
}

// 保留篩選欄位和編輯狀態，離頁時釋放可從資料重建的內容。
function leaveView(tab) {
  if (['home','usage','archive','inbox','servers'].includes(tab)) $('view-' + tab).replaceChildren();
  if (tab === 'logs') releaseLogRows();
  if (tab === 'split') {
    const wrap = $('spTableWrap');
    if (wrap) wrap.onscroll = null;
    $('spRulesTable')?.replaceChildren();
  }
  if (tab === 'home' || tab === 'usage') {
    report.rows = [];
    report.ready = false;
  }
}

function showTab(tab) {
  if (tab !== state.tab && !closeAllSheets()) return false;   // 面板屬於原本那一頁的情境，換頁就收掉
  if (state.tab !== tab) {
    leaveView(state.tab);
    $('content').scrollTop = 0;
  }
  if (tab === 'logs' && !$('logList')) buildLogs();
  if (tab === 'split' && !$('spEngineBtn')) buildSplit();
  if (tab === 'settings' && !$('setTestHost')) {
    buildSettings();
    buildPreferences(); buildStudioSettings();
  }
  state.tab = tab; updateStudio(tab);
  for (const name of ['monitor','diagnostics']) $('view-'+name).hidden = name !== tab;
  if (tab === 'diagnostics') renderDiagnostics();
  activeMonitor?.dispose();
  if (tab === 'monitor') startMonitor();
  else $('view-monitor').replaceChildren();
  if (tab === 'settings') refreshActivity();
  $('checkNow').hidden = false;
  if (tab === 'home') refreshCheckup();
  scheduleInsights();
  for (const name of ['home','usage','archive','inbox']) $('view-' + name).hidden = tab !== name;
  if (tab === 'home' || tab === 'usage') displayInsights(tab);
  if (tab === 'archive') showVersions();
  if (tab === 'inbox') renderInbox();
  const noRoutes = state.routes.length === 0;
  const showGuide = tab === 'dashboard' && noRoutes;
  const showDash = tab === 'dashboard' && !noRoutes;
  setDisp('view-guide', showGuide); setDisp('view-dash', showDash);
  setDisp('view-servers', tab === 'servers'); setDisp('view-logs', tab === 'logs');
  setDisp('view-creds', tab === 'creds'); setDisp('view-settings', tab === 'settings');
  setDisp('view-split', tab === 'split');
  // 路由側欄只跟「路由」與「紀錄」（依選取的路由篩紀錄）有關；其他頁全寬，
  // 否則 800px 最小視窗下伺服器表格會被擠到要橫向捲動、看不到操作鈕
  const sb = $('sidebar'); if (sb) sb.style.display = (tab === 'dashboard' || tab === 'logs') ? 'flex' : 'none';
  $('resizeList').hidden = sb.style.display === 'none';
  if (showGuide) renderGuide();
  if (showDash) updateDashboard();
  if (showDash) renderInstances();
  if (tab === 'servers') renderServers();
  if (tab === 'logs') { loadHistory(); renderLogList(); }
  if (tab === 'creds') renderCreds();
  if (tab === 'settings') refreshSettings();
  if (tab === 'split') enterSplit();
  syncTitlebar();
}

// =====================================================================================
// 側邊欄：路由清單
// =====================================================================================
// 這條路由被幾條分流規則指到（MERGE §3-3）。刪除時要提醒影響範圍。
// MERGE §3-3：路由列尾端的引用數「2 條規則 · 1 個實例」（沒引用就不顯示）
function countBy(items, key) {
  const counts = new Map();
  for (const item of items) counts.set(item[key], (counts.get(item[key]) || 0) + 1);
  return counts;
}

// 只追蹤目前畫面上的列，已移除的 DOM 不需要另行清理快取。
const routeKeys = new WeakMap();
function renderSidebar() {
  const runIds = runningRouteIds();
  $('sideCount').textContent = `路由 · ${state.routes.length}`;
  $('sideRunning').textContent = runIds.length ? runIds.length + ' 執行中' : '';
  const list = $('routeList');
  // 重繪後將焦點還給原路由或操作鈕。
  const fa = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  const ridEl = fa && /** @type {HTMLElement} */ (fa.closest('[data-rid]'));
  const focusRid = ridEl ? ridEl.dataset.rid : null;
  const focusAct = fa && fa.dataset ? fa.dataset.act : null;
  if (state.routes.length === 0) {
    list.innerHTML = `<div style="padding:20px 10px;text-align:center;color:var(--text3);font-size:12.5px;line-height:1.7">還沒有路由<br>從右側開始新增</div>`;
    return;
  }
  const rules = countBy(state.splitRules.filter(r => r.on !== false), 'target');
  const instances = countBy(state.instances, 'routeId');
  const names = new Map(state.servers.map(s => [s.id, s.name]));
  const q = $('routeQuery').value.trim().toLowerCase();
  const liveOnly = $('onlyLive').getAttribute('aria-pressed') === 'true';
  const visible = state.routes.filter(r => (!liveOnly || ses(r.id).status === 'running') &&
    (!q || [r.label, r.localPort, r.kind, ...r.hops.map(id => names.get(id))].join(' ').toLowerCase().includes(q)));
  if (q || liveOnly) $('sideCount').textContent = '路由 · ' + visible.length + ' / ' + state.routes.length;
  if (!visible.length) {
    list.innerHTML = '<div class="rc-note">找不到符合的路由</div><div class="rc-tools"><button id="resetRouteQuery">清除篩選</button></div>';
    $('resetRouteQuery').onclick = clearRouteQuery;
    return;
  }
  const previous = Array.from(list.children);
  const keys = [];
  let append = '';
  visible.forEach((r,index) => {
    const st = ses(r.id).status, conn = st === 'running', busy = st === 'connecting', fail = st === 'failing';
    const active = state.sel === r.id;
    const old = previous[index];
    const key = JSON.stringify([r.id, r.label, r.kind, r.localPort, r.enabled === false, r.hops.length,
      names.get(r.hops.at(-1)), rules.get(r.id), instances.get(r.id), active, st]);
    keys.push(key);
    if (old && routeKeys.get(old) === key) return;
    const dot = conn ? 'var(--good)' : busy ? 'var(--amber)' : fail ? 'var(--red)' : 'var(--text3)';
    const chained = r.hops.length > 1;
    const exitName = r.hops.length ? (names.get(r.hops.at(-1)) || '未命名') : '未設跳點';
    const refs = [rules.has(r.id) && rules.get(r.id) + ' 條規則', instances.has(r.id) && instances.get(r.id) + ' 個實例',
      r.enabled === false && '已停用'].filter(Boolean).join(' · ');   // 「2 條規則」——被分流規則引用時取代出口名顯示
    // 側欄只有 264px，這欄常被截：讓它吃掉剩餘寬度，出口與引用完整內容放懸浮提示
    const powerBg = conn ? 'var(--good)' : busy ? 'var(--amber)' : 'var(--fill2)';
    const powerColor = conn ? 'var(--on-good)' : busy ? 'var(--on-amber)' : 'var(--text2)';
    const powerTip = conn ? '停止這條路由' : busy ? '正在啟動…' : '啟動這條路由';
    const delIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path></svg>';
    const html = `<div class="hvFill2" data-rid="${esc(r.id)}" role="button" tabindex="0" aria-pressed="${active}" aria-label="${esc(r.label || '未命名路由')}" style="padding:11px 12px;border-radius:12px;cursor:pointer;background:${active ? 'var(--fill2)' : 'transparent'};border:1px solid ${active ? 'var(--accent)' : conn ? 'var(--good)' : 'var(--sep)'};display:flex;flex-direction:column;gap:7px;transition:background .16s,border-color .16s">
      <div style="display:flex;align-items:center;gap:7px">
        <span style="width:8px;height:8px;border-radius:50%;flex-shrink:0;background:${dot};box-shadow:${conn ? '0 0 0 3px rgba(47,158,120,.22)' : 'none'}"></span>
        <span title="${esc(r.label || '未命名路由')}" style="font-size:13.5px;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.label || '未命名路由')}</span>
        ${chained ? `<span style="font-size:9.5px;font-weight:700;letter-spacing:.3px;padding:2px 5px;border-radius:5px;background:var(--accent-dim);color:var(--accent);flex-shrink:0">${r.hops.length} 跳</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <span style="font-size:9.5px;font-weight:700;letter-spacing:.4px;padding:2px 5px;border-radius:5px;background:var(--fill2);color:var(--text2);flex-shrink:0">${r.kind === 'http' ? 'HTTP' : 'SOCKS5'}</span>
        <span style="font-size:11.5px;color:var(--text2);font-family:'JetBrains Mono','Cascadia Mono',Consolas,monospace">127.0.0.1:${esc(String(r.localPort))}</span>
        <span data-tip="${esc('出口：' + exitName + (refs ? '\n使用中：' + refs : ''))}" style="margin-left:auto;flex:1 0 60px;min-width:0;text-align:right;font-size:11px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(refs || exitName)}</span>
      </div>
      ${active ? `<div style="display:flex;gap:6px;padding-top:2px">
        <button class="hvBright" data-act="power" title="${powerTip}（空白鍵）" aria-label="${powerTip}" style="flex:1;height:26px;border:none;border-radius:7px;background:${powerBg};color:${powerColor};cursor:pointer;display:flex;align-items:center;justify-content:center">${POWER_ICON}</button>
        <button class="hvAcc" data-act="edit" title="編輯路由" aria-label="編輯路由" style="flex:1;height:26px;border:none;border-radius:7px;background:var(--fill2);color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L20 8l-4-4L4 16v4z"></path></svg></button>
        <button class="hvAcc" data-act="browser" title="以此路由啟動程式（Ctrl+L）" aria-label="以此路由啟動程式（Ctrl+L）" style="flex:1;height:26px;border:none;border-radius:7px;background:var(--fill2);color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"></path></svg></button>
        <button class="hvRed" data-act="del" title="刪除路由" aria-label="刪除路由" style="flex:1;height:26px;border:none;border-radius:7px;background:var(--fill2);color:var(--red);cursor:pointer;display:flex;align-items:center;justify-content:center">${delIcon}</button>
      </div>` : ''}
    </div>`;
    if (old) old.outerHTML = html;
    else append += html;
  });
  if (append) list.insertAdjacentHTML('beforeend', append);
  for (let i = visible.length; i < previous.length; i++) previous[i].remove();
  for (let i = 0; i < keys.length; i++) {
    const row = list.children[i];
    if (row !== previous[i]) routeKeys.set(row, keys[i]);
  }
  if (focusRid) {
    const row = list.querySelector(`[data-rid="${CSS.escape(focusRid)}"]`);
    const t = row && (focusAct ? row.querySelector(`[data-act="${focusAct}"]`) : row);
    if (t) t.focus({ preventScroll: true }); else if (row) row.focus({ preventScroll: true });
  }
}

function clearRouteQuery() {
  $('routeQuery').value = '';
  $('onlyLive').setAttribute('aria-pressed','false');
  renderSidebar();
}
function inspectRoute(id) {
  if (!state.routes.some(r => r.id === id)) return;
  if (state.tab !== 'dashboard' && !closeAllSheets()) return;
  clearRouteQuery();
  selectRoute(id);
  showTab('dashboard');
  $('routeList').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block:'nearest' });
}
function selectRoute(id) {
  state.sel = id;
  renderSidebar();
  if (state.tab === 'dashboard') showTab('dashboard');
}


async function deleteRoute(id) {
  try {
    await splitQueue;
    const [sp, instances, info] = await Promise.all([window.api.getSplit(), window.api.listInstances(),
      window.api.routeProfileInfo(id).catch(() => ({ exists: true }))]);
    const count = sp.rules.filter(r => r.target === id).length;
    const live = instances.filter(i => i.routeId === id).length;
    const defaults = Number(sp.defaultTarget === id) + Number(sp.mode === 'global' && sp.globalTarget === id);
    const route = state.routes.find(r => r.id === id);
    if (!route) return;
    const choices = state.routes.filter(r => r.id !== id && r.enabled !== false);
    const detour = state.settings.rulesetDetourRouteId === id;
    const used = count + defaults > 0 || detour;
    const revision = splitRevision;
    const action = await askAction('刪除「' + route.label + '」？',
      `<p>${count} 條規則 · ${defaults} 個預設或全域目標 · ${live} 個瀏覽器實例</p>
      ${detour ? '<p>規則庫下載也使用這條路由。</p>' : ''}
      ${state.sysRoute === id ? '<p>停止這條路由會關閉系統代理。</p>' : ''}
      ${live ? '<p>請先關閉使用這條路由的瀏覽器實例。</p>' : ''}
      ${used && !choices.length ? '<p>請先新增替代路由，或在分流與規則庫設定中移除引用。</p>' : ''}
      ${used && choices.length ? '<label>先將所有引用移至 ' + routePicker(choices) + '</label>' : ''}
      ${info?.exists ? '<label><input name="keep" type="checkbox" checked> 保留瀏覽器資料及登入狀態</label>' : ''}`,
      live || (used && !choices.length) ? '' : '確認刪除');
    if (!action) return;
    if (revision !== splitRevision) return flash('分流設定已更新，請重新確認');
    const result = await window.api.deleteRoute(id, { keepProfile: !!action.get('keep'), replacement: action.get('target'), clearInactiveGlobal: sp.mode !== 'global' });
    splitRevision++;
    if (result.split) applySplit(result.split);
    if ('detour' in result) state.settings.rulesetDetourRouteId = result.detour;
    if (result.engineError) applyProblem('split', '分流未套用 · ' + result.engineError, retrySplit);
    dropSes(id); applyProblem(id);
    state.routes = result.routes || result;
    refreshCheckup();
    if (state.sel === id) state.sel = state.routes[0]?.id || null;
    ruleUndo = null;
    renderSidebar(); showTab(state.tab);
    flash(result.warning || '已刪除路由', result.warning ? 'var(--amber)' : 'var(--good)');
  } catch (e) { refreshRouteStatus(); flash('未刪除路由 · ' + e.message, 'var(--red)'); }
}

// 刪除失敗時 session 已經丟了，跟主行程對一次帳把真實狀態拿回來
function refreshRouteStatus() {
  window.api.getRouteStatus().then(list => reconcileStatus(list)).catch(() => {});
}

// =====================================================================================
// 導引（無路由）
// =====================================================================================
// 空狀態接力：無伺服器 → 無路由 → 有路由無規則。每段只給「下一步」，不列全部。
// 儀表板的空狀態只有兩階；第三階「還沒有規則」在分流頁的 spEmpty，
// 因為路由建好之後儀表板要顯示路由列表，不再是空的。
function guideStage() {
  return state.servers.length ? 'route' : 'server';
}

function renderGuide() {
  const stage = guideStage();
  const firstServer = state.servers[0];
  const G = {
    server: {
      icon: '<path d="M4 6h16v5H4zM4 13h16v5H4zM7.5 8.5h.01M7.5 15.5h.01"></path>',
      title: '先新增一台伺服器',
      body: '伺服器就是你手上的 SOCKS / HTTP 代理。路由再從這裡挑跳點組成鏈路。',
      primary: '新增伺服器', onPrimary: () => openSrv(),
      secondary: '匯入', onSecondary: () => importData(),
    },
    route: {
      icon: '<circle cx="5" cy="12" r="2.5"></circle><circle cx="19" cy="12" r="2.5"></circle><circle cx="12" cy="5" r="2.5"></circle><path d="M7.5 12h2M14.5 12h2M12 7.5v2"></path>',
      title: firstServer ? `用「${firstServer.name || firstServer.host}」建一條路由` : '建立第一條路由',
      body: '一條路由 = 一個本地端口 + 一串上游跳點。多條路由可同時執行，各自綁不同端口與線路。',
      primary: '新增路由', onPrimary: () => openRoute(),
      secondary: '匯入', onSecondary: () => importData(),
    },
  }[stage];

  $('view-guide').innerHTML = `
    <div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;text-align:center;animation:fadeUp .3s ease-out">
      <div style="width:62px;height:62px;border-radius:18px;background:var(--accent-dim);display:flex;align-items:center;justify-content:center;color:var(--accent)">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${G.icon}</svg>
      </div>
      <div style="display:flex;flex-direction:column;gap:7px;max-width:360px">
        <span style="font-size:19px;font-weight:700;letter-spacing:-.3px">${esc(G.title)}</span>
        <span style="font-size:13px;color:var(--text2);line-height:1.65;text-wrap:pretty">${esc(G.body)}</span>
      </div>
      <div style="display:flex;gap:10px">
        <button id="guideAdd" class="hvBright" style="height:38px;padding:0 20px;border:none;border-radius:10px;background:var(--accent);color:var(--on-accent);font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap">${esc(G.primary)}</button>
        <button id="guideAlt" class="hvFill2" style="height:38px;padding:0 20px;border:1px solid var(--sep);border-radius:10px;background:var(--card);color:var(--text);font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap">${esc(G.secondary)}</button>
      </div>
      <span style="font-size:11.5px;color:var(--text3)">Ctrl + N 新增 · 空白鍵啟動選取的路由</span>
    </div>`;
  $('guideAdd').parentElement.insertAdjacentHTML('beforebegin', '<div class="rc-tools" id="goalPick"><button>系統代理</button><button>指定程式</button><button>本地端口</button></div><div id="goalHelp" class="rc-note" aria-live="polite">選擇用途，查看設定步驟</div>');
  $('goalPick').querySelectorAll('button').forEach((b, i) => b.onclick = () => {
    $('goalPick').querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === b)));
    sessionStorage.setItem('guideGoal', String(i));
    $('goalHelp').textContent = ['新增伺服器 → 建立路由 → 啟動後開啟系統代理', '新增伺服器 → 建立路由 → 分流頁新增程式規則 → 啟動引擎', '新增伺服器 → 建立路由 → 複製本地位址至應用程式'][i];
  });
  const goal = sessionStorage.getItem('guideGoal');
  if (goal !== null) $('goalPick').children[Number(goal)]?.click();
  $('guideAdd').onclick = G.onPrimary;
  $('guideAlt').onclick = G.onSecondary;
}
