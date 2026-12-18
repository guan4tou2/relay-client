'use strict';

let draftTimer, queuedDraft, draftFingerprint = '', draftWarning = false;
function flushDraftFields() {
  clearTimeout(draftTimer);
  if (queuedDraft === undefined || !window.api.recoveryDraft) return;
  const value = queuedDraft;
  queuedDraft = undefined;
  window.api.recoveryDraft(value).then(result=>{
    if (result?.initializing && !draftWarning) {
      draftWarning=true;
      flash('首次加密初始化中，請先儲存修改，避免立即斷電時遺失草稿。','var(--amber)');
    }
  }).catch(()=>{
    draftFingerprint = '';
    if (!draftWarning) flash('無法保存復原草稿，請檢查磁碟空間及系統加密。','var(--amber)');
    draftWarning = true;
  });
}
function clearDraftFields() {
  draftFingerprint = '';
  draftWarning = false;
  queuedDraft = null;
  flushDraftFields();
}
function saveDraftFields(key,initial,values) {
  if (!['rdSave','ssSave','spSheetSave'].includes(key)) return;
  const fields = {};
  for (const prop of (key==='rdSave'?['label']:key==='ssSave'?['name','group']:['name'])) {
    if (values[prop]!==initial[prop]) fields[prop]=values[prop];
  }
  const fingerprint = JSON.stringify(fields);
  if (fingerprint===draftFingerprint) return;
  if (!Object.keys(fields).length) {
    if (draftFingerprint) clearDraftFields();
    return;
  }
  draftFingerprint=fingerprint;
  const id = {rdSave:state.routeEditing,ssSave:state.srvEditing,spSheetSave:state.splitEditing}[key];
  queuedDraft={key,id,fields};
  clearTimeout(draftTimer);
  draftTimer=setTimeout(flushDraftFields,600);
}

async function recoverWorkspace() {
  if (!window.api.health) return;
  try {
    const data=await window.api.health('startup');
    for (const message of data?.notices || []) flash(message,'var(--amber)');
    if (data?.corrupt && !draftWatch && !anyOverlayOpen()) showTab('archive');
    if (!data?.draft || draftWatch || anyOverlayOpen() || document.querySelector('dialog[open]')) return;
    const {key,id,fields}=data.draft;
    const target = {
      rdSave:['dashboard',state.routes,openRoute,{label:'rdLabel'}],
      ssSave:['servers',state.servers,openSrv,{name:'fName',group:'fGroup'}],
      spSheetSave:['split',state.splitRules,openSplitSheet,{name:'spDraftName'}]
    }[key];
    if (!target || (id && !target[1].some(item=>item.id===id))) {
      flash('原項目不存在，未套用復原草稿。','var(--amber)'); return;
    }
    const accepted=await askAction('找到未儲存的草稿','<p>回填上次修改的名稱或群組？不會自動儲存或套用。取消會刪除這份草稿。</p>','回填草稿');
    if (!accepted) return clearDraftFields();
    if (showTab(target[0])===false) return;
    target[2](id || undefined);
    for (const [field,value] of Object.entries(fields)) {
      const input=$(target[3][field]);
      if (!input) continue;
      if (input.closest('details')) input.closest('details').open=true;
      input.value=value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    if (!checkDraft()) clearDraftFields();
  } catch { flash('無法讀取工作區復原資訊','var(--amber)'); }
}

function releaseWorkspace() {
  if (!document.hidden || releasedTab || draftWatch || anyOverlayOpen() || document.querySelector('dialog[open]') ||
    !['servers','logs','split','home','usage','inbox'].includes(state.tab)) return;
  releasedTab=state.tab;
  leaveView(releasedTab);
}
function trimWorkspace() {
  releaseWorkspace();
  for (const [id,s] of Object.entries(state.sessions)) {
    if (id!==state.sel && s.series instanceof TrafficHistory && s.series.silent>=s.series.length) s.series=[];
  }
  if (state.tab!=='logs') releaseLogRows();
  if (state.tab!=='usage' && state.tab!=='home') { report.rows=[]; report.ready=false; }
  if (state.tab!=='split' && !state.splitSheet) ruleWarnings.clear();
}

let debugTimer, debugUntil=0;
function syncDebugStatus() {
  clearInterval(debugTimer);
  if (!$('healthPanel')?.open || $('healthPanel').hidden || state.tab!=='settings' || document.hidden || $('summaryMode')) return;
  const refresh=()=>{
    const left=Math.max(0,Math.ceil((debugUntil-Date.now())/1000));
    $('toggleDebug').textContent=left?'停止診斷':'啟動診斷';
    $('debugState').textContent=left?'診斷中 · 剩餘 '+elapsedText(left):'診斷已關閉';
    if (!left) clearInterval(debugTimer);
  };
  refresh();
  if (debugUntil>Date.now()) debugTimer=setInterval(refresh,1000);
}
async function exportHealth() {
  const base=JSON.parse(diagnosticSummary());
  const detail=await window.api.health('snapshot');
  downloadText('RelayClient-diagnostics.json',JSON.stringify({...base,...detail},null,2),'application/json');
}
function initHealthPanel() {
  const control=async action=>{
    try {
      const data=await window.api.health(action);
      debugUntil=data.until || 0;
      syncDebugStatus();
    } catch { flash('無法更新診斷狀態','var(--amber)'); }
  };
  $('healthPanel').ontoggle=()=>control('snapshot');
  $('toggleDebug').onclick=()=>control(debugUntil>Date.now()?'stop':'start');
  $('clearDebug').onclick=()=>control('clear');
  $('saveDebug').onclick=()=>exportHealth().catch(()=>flash('無法匯出診斷報告','var(--amber)'));
  $('fixTray').onclick=async()=>{
    const ok=await window.api.repairTray().catch(()=>false);
    flash(ok?'已重建系統匣圖示':'系統匣暫時無法使用',ok?'var(--good)':'var(--amber)');
  };
  $('oldSetup').onclick=async()=>{
    try {
      if (!await window.api.previousInstaller()) flash('目前沒有可回復的安裝檔','var(--amber)');
    } catch { flash('安裝檔不完整，請重新下載','var(--amber)'); }
  };
  $('dropDraft').onclick=async()=>{
    try { await window.api.recoveryDraft(null); flash('已清除復原草稿'); }
    catch { flash('無法刪除草稿','var(--amber)'); }
  };
}
