/* ============================================================
   admin.js — 新人後台
   ------------------------------------------------------------
   一個地方管九件事：
     1. 出席回覆   — 賓客送出的 RSVP：統計、篩選、匯出
     2. 悄悄話     — 賓客投進信箱的悄悄話（原本的 /inbox 頁已併進這裡）
     3. 大廳內容   — 地點、Dress Code、禮金說明、當日流程（寫回 sites 文件）
     4. 桌次       — 上傳桌次圖、匯入賓客名單
     4b. 排桌管理  — 把賓客排進桌位（js/seating-plan.js），存好之後
                     再由新人自己決定要不要同步到賓客的桌次查詢
     5. 給你的信   — 寫給特定賓客的電子信
     6. 首頁卡片   — Explore 區的自訂模組（連結型／彈窗型）
     7. 婚禮小卡   — 抽小卡頁的卡池：裁切上傳照片、設等級與說明
     8. 時光展     — 時光展的故事與章節分隔卡
     9. 新人隨堂考 — 「看你多了解我們」的題目、選項與正確答案

   門檻是 Google 登入，不是密碼：
   Security Rules 只讓 sites.ownerEmails 名單內、信箱已驗證的帳號讀寫，
   所以這裡沒有任何「純前端遮罩」——改了 DOM 也讀不到、寫不進去。
============================================================ */

const pwGate   = document.getElementById('pwGate');
const pwErr    = document.getElementById('pwErr');
const loginBtn = document.getElementById('ownerLoginBtn');
const adPage   = document.getElementById('adPage');

/* ============================================================
   小工具
============================================================ */

/* ---------- Toast（可以同時疊好幾則，各自獨立計時淡出） ---------- */
const toastStackEl = document.getElementById('adToastStack');

function showToast(msg, opts){
  opts = opts || {};
  const el = document.createElement('div');
  el.className = 'ad-toast' + (opts.isError ? ' is-error' : '');
  el.innerHTML = `<span class="ad-toast-msg"></span>` +
    (opts.actionLabel ? `<button type="button" class="ad-toast-action"></button>` : '');
  el.querySelector('.ad-toast-msg').textContent = msg;
  toastStackEl.appendChild(el);

  const duration = opts.duration ?? (opts.isError ? 5200 : 2600);
  let dismissed = false;
  function dismiss(){
    if(dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    el.classList.add('is-out');
    setTimeout(()=> el.remove(), 220);
  }
  const timer = setTimeout(dismiss, duration);

  if(opts.actionLabel){
    const btn = el.querySelector('.ad-toast-action');
    btn.textContent = opts.actionLabel;
    btn.addEventListener('click', ()=>{
      if(opts.onAction) opts.onAction();
      dismiss();
    });
  }
  return { dismiss };
}

/* 既有呼叫點都是 toast(msg, isError)，維持相容，不用逐一改 */
function toast(msg, isError){
  return showToast(msg, { isError: !!isError });
}

/* 寫入失敗多半是規則擋下來的，講清楚原因比丟 code 有用。
   retry 有傳進來時，toast 上會多一顆「重試」（弱網最需要的就是這一顆）。 */
function writeFailed(err, retry){
  console.warn('[admin] 寫入失敗', err);

  /* 逾時 ≠ 失敗：Firestore 把它排進本機佇列了，連線回來還是會送達。
     所以文案講的是「還沒送出去」，不要嚇到新人以為資料不見了。 */
  if(err && err.code === 'write-timeout'){
    showToast('網路好像不太穩，這一筆還沒送出去（連線回來會自己補送）', {
      isError: true,
      duration: 7000,
      actionLabel: retry ? '重試' : '',
      onAction: retry,
    });
    return;
  }

  /* 進得了後台就代表畫面這一側認得這個帳號 —— 寫入還被擋，
     多半是登入狀態在別的分頁被換掉、或過期了。給一顆「重新登入」，
     不要只丟一句話讓新人自己猜。 */
  if(err && err.code === 'permission-denied'){
    showToast('沒有寫入權限：登入狀態可能過期了，重新登入一次再試', {
      isError: true,
      duration: 9000,
      actionLabel: '重新登入',
      onAction: reloginOwner,
    });
  }else{
    showToast(`存檔失敗：${(err && err.message) || '請再試一次'}`, {
      isError: true,
      actionLabel: retry ? '重試' : '',
      onAction: retry,
    });
  }
}

/* ============================================================
   儲存的狀態
   ------------------------------------------------------------
   按下去之後如果畫面完全沒有反應，使用者會再按一次、再按一次。
   所以每一顆儲存鈕都走這裡：disabled ＋「儲存中…」，回來才恢復。
   失敗（含逾時）會附一顆「重試」，重試走的是同一段程式。
============================================================ */
async function runSave(btn, fn, opts){
  opts = opts || {};
  if(btn && btn._adBusy) return false;

  const origText = btn ? btn.textContent : '';
  if(btn){
    btn._adBusy = true;
    btn.disabled = true;
    btn.classList.add('is-saving');
    btn.textContent = opts.savingText || '儲存中…';
  }

  try{
    const out = await fn();
    if(opts.okText) toast(opts.okText);
    return out === undefined ? true : out;
  }catch(err){
    writeFailed(err, ()=> runSave(btn, fn, opts));
    return false;
  }finally{
    if(btn){
      btn._adBusy = false;
      btn.disabled = false;
      btn.classList.remove('is-saving');
      btn.textContent = origText;
    }
  }
}

/* ============================================================
   目前是不是窄螢幕
   ------------------------------------------------------------
   有幾張清單在手機上是完全不同的畫面（表格 → 卡片），
   不是 CSS 換個排版就好，所以要由 JS 決定畫哪一種，
   並在轉向／改變視窗大小時重畫。
============================================================ */
const narrowMq = window.matchMedia('(max-width: 899px)');
function isNarrow(){ return narrowMq.matches; }

/* 使用者在系統層關掉動畫時，JS 寫死的那幾段 transition 也要跟著關。
   CSS 的 @media (prefers-reduced-motion) 蓋不到 element.style。 */
const reduceMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
function reduceMotion(){ return reduceMotionMq.matches; }

const narrowHandlers = [];
function onNarrowChange(fn){ narrowHandlers.push(fn); }
narrowMq.addEventListener('change', ()=> narrowHandlers.forEach(fn => { try{ fn(); }catch{} }));

/* ============================================================
   sticky 的位移
   ------------------------------------------------------------
   頂列、子分頁列、篩選彙總在手機上是一層疊一層黏著的，
   高度寫死一定會對不準（頂列的信箱換一行就變了），所以量出來。
============================================================ */
function syncStickyMetrics(){
  const bar = document.getElementById('adBar');
  const off = document.getElementById('adOffline');
  const root = document.documentElement.style;

  const barH = bar ? Math.round(bar.getBoundingClientRect().height) : 63;
  const offH = (off && !off.hidden) ? Math.round(off.getBoundingClientRect().height) : 0;
  root.setProperty('--ad-bar-h', `${barH}px`);
  root.setProperty('--ad-stick-top', `${barH + offH}px`);

  const nav = document.querySelector('.ad-panel.is-on .ad-subtabs');
  root.setProperty('--ad-subtabs-h',
    `${nav && isNarrow() ? Math.round(nav.getBoundingClientRect().height) : 0}px`);
}
window.addEventListener('resize', syncStickyMetrics);
window.addEventListener('orientationchange', ()=> setTimeout(syncStickyMetrics, 220));

/* ============================================================
   離線偵測
   ------------------------------------------------------------
   navigator.onLine 只看得到「有沒有連上網路介面」，不保證連得到
   Firestore；但「飛航模式／進電梯」這種最常見的情況它抓得到，
   剩下的交給寫入逾時。兩層加起來就夠了。
============================================================ */
const offlineBarEl = document.getElementById('adOffline');

function syncOnlineState(){
  const off = !navigator.onLine;
  if(offlineBarEl) offlineBarEl.hidden = !off;
  syncStickyMetrics();
}
window.addEventListener('online', ()=>{
  syncOnlineState();
  toast('網路回來了，剛才排隊的改動會自己送出去');
});
window.addEventListener('offline', syncOnlineState);
syncOnlineState();

/* ============================================================
   橫向捲動的提示
   ------------------------------------------------------------
   子分頁列與寬表格都把捲軸藏起來了，「右邊還有東西」就沒有線索。
   捲得動的那一側掛上 class，由 CSS 把邊緣淡掉。
============================================================ */
function bindScrollHints(el){
  if(!el || el._adScrollHint) return;
  el._adScrollHint = true;
  el.classList.add('ad-scrollx');
  const sync = ()=>{
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle('can-left', el.scrollLeft > 4);
    el.classList.toggle('can-right', el.scrollLeft < max - 4);
  };
  el.addEventListener('scroll', sync, { passive:true });
  window.addEventListener('resize', sync);
  el._adSyncScrollHint = sync;
  requestAnimationFrame(sync);
}
function refreshScrollHints(root){
  (root || document).querySelectorAll('.ad-scrollx').forEach(el => {
    if(el._adSyncScrollHint) el._adSyncScrollHint();
  });
}

/* ============================================================
   彈窗層（背景鎖捲 ＋ 返回鍵）
   ------------------------------------------------------------
   兩件在手機上一定會踩到的事：
     1. 彈窗開著時背景照樣捲，關掉之後停在完全不同的位置
        （iOS 上 overflow:hidden 鎖不住，要 position:fixed）
     2. 使用者按返回鍵想關掉彈窗，結果直接離開後台，填到一半的表單全沒了

   實作刻意用 MutationObserver 監看 [hidden]／class，而不是去改
   十幾處 `mask.hidden = false`：開關彈窗的地方太多，漏掉一處就會
   留下一個鎖住的畫面。看「現在到底開著沒」最不會錯。
============================================================ */
const layerStack = [];       /* [{ el, close }]，最上面那一層在最後 */
let lockScrollY = 0;
let skipNextPop = false;

function lockBodyScroll(){
  lockScrollY = window.scrollY || window.pageYOffset || 0;
  document.body.style.top = `-${lockScrollY}px`;
  document.body.classList.add('ad-lock');
}
function unlockBodyScroll(){
  if(!document.body.classList.contains('ad-lock')) return;
  document.body.classList.remove('ad-lock');
  document.body.style.top = '';
  window.scrollTo(0, lockScrollY);
}

function pushLayer(el, close){
  if(layerStack.some(l => l.el === el)) return;
  if(!layerStack.length) lockBodyScroll();
  layerStack.push({ el, close });
  try{ history.pushState({ adLayer: layerStack.length }, ''); }catch{}
}

function popLayer(el){
  const i = layerStack.findIndex(l => l.el === el);
  if(i < 0) return;
  layerStack.splice(i, 1);
  if(!layerStack.length) unlockBodyScroll();
  /* 彈窗是被自己的按鈕關掉的 → 把當初推進去的那一格歷史紀錄退掉，
     不然使用者要按兩次返回才離得開這一頁。
     但只有在那一格仍然是「現在這一格」時才退 —— 中途換過分頁（hash 又推了
     一格）的話，退回去等於把使用者的分頁切換一起撤銷。 */
  if(history.state && history.state.adLayer === i + 1){
    skipNextPop = true;
    try{ history.back(); }catch{ skipNextPop = false; }
  }
}

window.addEventListener('popstate', ()=>{
  if(skipNextPop){ skipNextPop = false; return; }
  const top = layerStack[layerStack.length - 1];
  if(!top) return;
  /* 使用者按了返回鍵：關掉最上面那一層就好，不要離開後台。
     真正的關閉交給彈窗自己的 close（該問的還是會問） */
  layerStack.pop();
  if(!layerStack.length) unlockBodyScroll();
  try{ top.close(); }catch(err){ console.warn('[admin] 關閉彈窗失敗', err); }
});

/* el 顯示出來時推一層、收起來時退一層。
   isOpen 預設看 [hidden]，抽屜那種用 class 的自己傳。 */
function watchLayer(el, close, isOpen){
  if(!el || el._adLayerWatched) return;
  el._adLayerWatched = true;
  const open = isOpen || (() => !el.hidden);
  let was = open();
  const obs = new MutationObserver(()=>{
    const now = open();
    if(now === was) return;
    was = now;
    if(now) pushLayer(el, close);
    else popLayer(el);
  });
  obs.observe(el, { attributes:true, attributeFilter:['hidden', 'class', 'style'] });
  if(was) pushLayer(el, close);
}

/* 讓「按遮罩就關」的彈窗也能被返回鍵關掉：
   直接在遮罩上補一次 click，走的是它原本註冊的那條關閉路徑
   （該先問一句的（例如貼了一半的桌次名單）仍然會問） */
function closeViaMask(mask){
  return ()=> mask.dispatchEvent(new MouseEvent('click', { bubbles:true }));
}

/* 全站的彈窗都掛上去。cropper 是動態插入的，另外用一個 observer 接。 */
function bindAllLayers(){
  /* 排桌的賓客詳細資料本來是一個抽屜，要另外接一次；
     現在它也是 .ad-modal-mask，這一行就涵蓋得到了。 */
  document.querySelectorAll('.ad-modal-mask').forEach(mask => {
    watchLayer(mask, closeViaMask(mask));
  });
}

/* 裁切器（cropper.js）是 document.body.appendChild 進來的 */
new MutationObserver((records)=>{
  records.forEach(rec => {
    rec.addedNodes.forEach(node => {
      if(node.nodeType !== 1 || !node.classList.contains('cr-mask')) return;
      const cancel = node.querySelector('#crCancel');
      watchLayer(node, ()=>{ if(cancel) cancel.click(); });
    });
    rec.removedNodes.forEach(node => {
      if(node.nodeType !== 1 || !node.classList.contains('cr-mask')) return;
      popLayer(node);
    });
  });
}).observe(document.body, { childList:true });

/* ---------- 往下滑關掉 bottom sheet ----------
   手機上的彈窗是貼著底部出現的，那個手勢就該是「往下推走」。
   只從卡片最上緣那一段（drag handle 所在的 44px）起手 ——
   從內容區起手的話，會和表單本身的捲動、輸入打架。 */
(function bindSheetSwipe(){
  const sheetMq = window.matchMedia('(max-width: 560px)');
  let card = null, startY = 0, moved = 0, mask = null;

  document.addEventListener('pointerdown', (e)=>{
    if(!sheetMq.matches || e.pointerType === 'mouse') return;
    const c = e.target.closest('.ad-modal-card, .cr-card');
    if(!c) return;
    const r = c.getBoundingClientRect();
    if(e.clientY - r.top > 44) return;      /* 只認最上緣那一條 */
    if(c.scrollTop > 0) return;             /* 內容捲到一半時不接手 */
    card = c;
    mask = c.closest('.ad-modal-mask, .cr-mask');
    startY = e.clientY;
    moved = 0;
  }, true);

  document.addEventListener('pointermove', (e)=>{
    if(!card) return;
    moved = Math.max(0, e.clientY - startY);
    card.style.transform = `translateY(${moved}px)`;
    card.style.transition = 'none';
  }, { passive:true });

  function end(){
    if(!card) return;
    const c = card, m = mask, far = moved > 90;
    card = null; mask = null;
    /* CSS 那條 prefers-reduced-motion 管不到這裡（transition 是 JS 寫死的），
       所以自己問一次 —— 不然「不要動畫」的使用者仍然會看到卡片滑回去 */
    c.style.transition = reduceMotion() ? 'none' : 'transform var(--dur-btn) var(--ease)';
    c.style.transform = '';
    if(far && m) m.dispatchEvent(new MouseEvent('click', { bubbles:true }));
  }
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
})();

/* ============================================================
   就地回饋：欄位旁的「✓ 已更新」
   ------------------------------------------------------------
   Feedback 分兩層，不要用同一個元件：

     就地回饋（這裡）  單一欄位存好了 —— 1.5 秒淡出，不佔畫面、
                       不需要被看見也沒關係（值已經在欄位上了）
     Toast（保留機制） 錯誤、重試、復原、離線 —— 這幾件事必須可見、
                       可點、夠久，writeFailed() 的「重試」與
                       scheduleUndoDelete() 的「復原」都靠它

   文案維持安靜：「已更新」。不要「🎉 成功！您的資料已成功更新！」——
   一次成功的存檔不值得一次慶祝。
============================================================ */
function flashSaved(el, text){
  if(!el) return;
  const host = el.parentElement;
  if(!host) return;
  if(getComputedStyle(host).position === 'static') host.style.position = 'relative';

  let tip = el._adSavedTip;
  if(!tip || !tip.isConnected){
    tip = document.createElement('span');
    tip.className = 'ad-saved';
    tip.setAttribute('role', 'status');
    host.appendChild(tip);
    el._adSavedTip = tip;
  }
  tip.textContent = text || '✓ 已更新';
  clearTimeout(tip._adTimer);
  tip.classList.remove('is-out');
  /* reflow 一下，連續存兩次時動畫才會重新播 */
  void tip.offsetWidth;
  tip.classList.add('is-on');
  tip._adTimer = setTimeout(()=>{
    tip.classList.remove('is-on');
    tip.classList.add('is-out');
  }, 1500);
}

/* ============================================================
   Detail drawer（共用元件）
   ------------------------------------------------------------
   規格不重新設計：min(92vw,400px)、暖白底、左側 1px border、CTA 貼底。
   出席回覆與收禮明細用的都是這一支。
   （排桌的賓客詳細資料本來也是抽屜，後來改成彈窗 ——
     後台只有它一個是抽屜，同一件事有兩種開法，使用者就得學兩次。）

   為什麼一定要接進 pushLayer()／popLayer()
   ・Android 的實體返回鍵、iOS 的邊緣手勢：使用者的直覺是「關掉這一層」，
     不是「離開後台」。
   ・背景鎖捲：抽屜是可捲的，不鎖的話手指一滑就變成整頁在動。
   ・Esc 也走同一條路徑，桌機與手機的關法才是同一件事。

   遮罩只有 .2 —— 這個元件的前提是「背景頁面保持可見」，
   壓到 .42 就跟開一個 modal 沒兩樣了。
============================================================ */
const Drawer = (() => {
  let mask = null, box = null, titleEl, subEl, bodyEl, footEl;
  let onCloseCb = null;

  function build(){
    if(mask) return;
    mask = document.createElement('div');
    mask.className = 'ad-drawer-mask';
    mask.hidden = true;

    box = document.createElement('aside');
    box.className = 'ad-drawer';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `
      <div class="ad-drawer-head">
        <div>
          <div class="ad-drawer-title"></div>
          <div class="ad-drawer-sub"></div>
        </div>
        <button class="ad-drawer-close" type="button" aria-label="關閉">✕</button>
      </div>
      <div class="ad-drawer-body"></div>
      <div class="ad-drawer-foot" hidden></div>`;

    document.body.append(mask, box);
    titleEl = box.querySelector('.ad-drawer-title');
    subEl   = box.querySelector('.ad-drawer-sub');
    bodyEl  = box.querySelector('.ad-drawer-body');
    footEl  = box.querySelector('.ad-drawer-foot');

    mask.addEventListener('click', close);
    box.querySelector('.ad-drawer-close').addEventListener('click', close);
    document.addEventListener('keydown', (e)=>{
      if(e.key === 'Escape' && !box.hidden) close();
    });
  }

  function open(opts){
    build();
    const { title, sub, body, foot, onClose, mobile } = opts || {};
    /* 窄螢幕預設不開抽屜（出席回覆在手機上走卡片的「展開更多」）。
       mobile:true 的抽屜手機上照樣打開、整個鋪滿 —— 收禮明細要就地改金額，
       卡片上沒有別的地方改得了 */
    box.classList.toggle('is-mobile', !!mobile);
    mask.classList.toggle('is-mobile', !!mobile);
    titleEl.textContent = title || '';
    subEl.innerHTML = sub || '';
    subEl.hidden = !sub;
    bodyEl.innerHTML = body || '';
    footEl.innerHTML = foot || '';
    footEl.hidden = !foot;
    box.setAttribute('aria-label', title || '詳細資料');
    onCloseCb = onClose || null;

    mask.hidden = false;
    box.hidden = false;
    bodyEl.scrollTop = 0;
    pushLayer(box, close);
    /* 焦點交給關閉鈕：鍵盤使用者一按 Enter 就回得去，
       也讓螢幕閱讀器把焦點帶進這一層 */
    box.querySelector('.ad-drawer-close').focus();
  }

  function close(){
    if(!box || box.hidden) return;
    box.hidden = true;
    mask.hidden = true;
    popLayer(box);
    const cb = onCloseCb;
    onCloseCb = null;
    if(cb) try{ cb(); }catch(err){ console.warn('[admin] 抽屜收尾失敗', err); }
  }

  /* 資料變動時就地更新內容，不要整個重開（重開會把捲動位置與焦點都丟掉） */
  function isOpen(){ return !!box && !box.hidden; }
  function setBody(html){ if(isOpen()) bodyEl.innerHTML = html; }
  function setSub(html){ if(isOpen()){ subEl.innerHTML = html || ''; subEl.hidden = !html; } }
  function bodyEl_(){ return bodyEl; }

  return { open, close, isOpen, setBody, setSub, body: bodyEl_ };
})();

/* ============================================================
   一列一顆的「⋮ 更多」選單
   ------------------------------------------------------------
   為什麼要有這個東西：
     ・「編輯」和「刪除」原本只隔 10px，拇指一按很容易點錯
     ・可排序的清單在觸控裝置上完全沒有排序工具（拖曳觸控用不了）
   兩件事收在同一顆按鈕裡：危險的動作排最後、用危險色，
   排序改成「上移／下移／移到最前／移到最後」的選單。
============================================================ */
const rowMenuBuilders = {};

function registerRowMenu(key, build){ rowMenuBuilders[key] = build; }

function rowMenuBtn(key, id){
  return `<button class="ad-rowmenu-btn" type="button" data-rowmenu="${key}:${escapeHtml(id)}"
    aria-label="更多操作" aria-haspopup="true">⋮</button>`;
}

const rowMenuEl = document.createElement('div');
rowMenuEl.className = 'ad-rowmenu';
rowMenuEl.setAttribute('role', 'menu');
rowMenuEl.hidden = true;
document.body.appendChild(rowMenuEl);
let rowMenuOwner = null;
let rowMenuAt = 0;

function closeRowMenu(){
  rowMenuEl.hidden = true;
  rowMenuEl.innerHTML = '';
  if(rowMenuOwner) rowMenuOwner.classList.remove('is-open');
  rowMenuOwner = null;
}

function openRowMenu(btn){
  const [key, ...rest] = String(btn.dataset.rowmenu).split(':');
  const id = rest.join(':');
  const build = rowMenuBuilders[key];
  if(!build) return;
  const items = build(id) || [];
  if(!items.length) return;

  closeRowMenu();
  rowMenuOwner = btn;
  rowMenuAt = Date.now();
  btn.classList.add('is-open');
  rowMenuEl.innerHTML = items.map((it, i) => it === '-'
    ? '<div class="ad-rowmenu-sep"></div>'
    : `<button class="ad-rowmenu-item${it.danger ? ' is-danger' : ''}" type="button"
         role="menuitem" data-i="${i}"${it.disabled ? ' disabled' : ''}>${escapeHtml(it.label)}</button>`).join('');
  rowMenuEl.hidden = false;

  /* 貼著按鈕放；下面塞不下就翻到上面，右邊超出畫面就往內收 */
  const r = btn.getBoundingClientRect();
  const w = rowMenuEl.offsetWidth;
  const h = rowMenuEl.offsetHeight;
  let top = r.bottom + 4;
  if(top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
  let left = r.right - w;
  if(left < 8) left = 8;
  if(left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
  rowMenuEl.style.top = `${Math.round(top)}px`;
  rowMenuEl.style.left = `${Math.round(left)}px`;

  rowMenuEl._adItems = items;
}

rowMenuEl.addEventListener('click', (e)=>{
  const btn = e.target.closest('.ad-rowmenu-item');
  if(!btn) return;
  const it = (rowMenuEl._adItems || [])[Number(btn.dataset.i)];
  const owner = rowMenuOwner;
  closeRowMenu();
  /* 用鍵盤選的話，焦點現在在一個已經被移除的節點上 —— 交還給原本那顆按鈕 */
  if(owner && document.activeElement === document.body) owner.focus();
  if(it && it.run) it.run();
});

document.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-rowmenu]');
  if(btn){
    e.preventDefault();
    if(rowMenuOwner === btn){ closeRowMenu(); return; }
    openRowMenu(btn);
    /* detail === 0 ＝ 這一下 click 是鍵盤（Enter／空白）合成出來的，
       不是滑鼠 —— 那就把焦點帶進選單，不然按了等於什麼都沒發生 */
    if(e.detail === 0) requestAnimationFrame(()=> focusRowMenuItem(0));
    return;
  }
  if(!e.target.closest('.ad-rowmenu')) closeRowMenu();
});
/* ---------- 「⋮」選單的鍵盤導覽 ----------
   選單打開之後焦點必須進得去，而且方向鍵要能走 ——
   不然用鍵盤的人只能打開它，卻選不到任何一項（等於這個入口是壞的）。
   焦點鎖在選單裡（Tab 也在裡面繞），Esc／關閉時交還給原本那顆按鈕。 */
function rowMenuItems(){
  return Array.from(rowMenuEl.querySelectorAll('.ad-rowmenu-item:not(:disabled)'));
}
function focusRowMenuItem(i){
  const items = rowMenuItems();
  if(!items.length) return;
  const n = items.length;
  items[((i % n) + n) % n].focus();
}

document.addEventListener('keydown', (e)=>{
  if(rowMenuEl.hidden){
    /* 按鈕上按 Enter／空白／↓ 都是「打開並走進第一項」 */
    /* Enter／空白鍵在 <button> 上原生就會發一次 click，那條路徑已經會開選單了；
       這裡再開一次的話，接著那一下 click 會把它當成「再按一次」直接關掉。
       所以只接 ↓（原生不發 click 的那一顆），其餘交給 click handler。 */
    const btn = e.target.closest && e.target.closest('[data-rowmenu]');
    if(btn && e.key === 'ArrowDown'){
      e.preventDefault();
      openRowMenu(btn);
      requestAnimationFrame(()=> focusRowMenuItem(0));
    }
    return;
  }

  const items = rowMenuItems();
  const at = items.indexOf(document.activeElement);

  if(e.key === 'Escape'){
    const owner = rowMenuOwner;
    closeRowMenu();
    if(owner) owner.focus();
    return;
  }
  if(e.key === 'ArrowDown'){ e.preventDefault(); focusRowMenuItem(at + 1); return; }
  if(e.key === 'ArrowUp'){   e.preventDefault(); focusRowMenuItem(at - 1); return; }
  if(e.key === 'Home'){      e.preventDefault(); focusRowMenuItem(0); return; }
  if(e.key === 'End'){       e.preventDefault(); focusRowMenuItem(items.length - 1); return; }
  if(e.key === 'Tab'){
    /* focus trap：選單是一個 menu，Tab 不該把人丟回背後那張表 */
    e.preventDefault();
    focusRowMenuItem(at + (e.shiftKey ? -1 : 1));
  }
});
/* 捲動就收起來（選單是 fixed 的，跟著捲會離開它那一列）。
   但「按下去」本身常常會先把那一列捲進畫面，那一下的 scroll 不能算 ——
   不擋的話選單會在打開的同一瞬間又被關掉。 */
window.addEventListener('scroll', ()=>{
  if(Date.now() - rowMenuAt < 350) return;
  closeRowMenu();
}, true);

/* 一份清單的「上移／下移／移到最前／移到最後」。
   list 是目前的順序、id 是這一列，apply(newIds) 負責寫回去。 */
function reorderMenuItems(list, id, apply){
  const ids = list.map(x => (typeof x === 'string' ? x : x.id));
  const i = ids.indexOf(id);
  if(i < 0) return [];
  const move = (to)=>{
    const next = ids.slice();
    const [x] = next.splice(i, 1);
    next.splice(to, 0, x);
    apply(next, ids);
  };
  return [
    { label:'上移一位',   disabled: i === 0,                 run: ()=> move(i - 1) },
    { label:'下移一位',   disabled: i === ids.length - 1,    run: ()=> move(i + 1) },
    { label:'移到最前面', disabled: i === 0,                 run: ()=> move(0) },
    { label:'移到最後面', disabled: i === ids.length - 1,    run: ()=> move(ids.length - 1) },
  ];
}

function fmtTime(ts){
  const d = new Date(ts || Date.now());
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth()+1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- 匯出 CSV（出席回覆與悄悄話共用） ----------
   檔名一律是 {名稱}-{slug}-{日期}.csv。
   Excel 打開中文會亂碼，所以開頭加上 BOM。 */
function csvCell(v){
  return `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
}

function downloadCsv(name, header, rows){
  const csv  = '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type:'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `${name}-${window.SITE.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ============================================================
   匯出前先問要匯出什麼
   ------------------------------------------------------------
   出席回覆那一份有 23 欄，但多數時候新人只要其中三四欄：
   給飯店的是姓名／人數／葷素，印喜帖的是姓名／地址。
   先問一句，比事後在 Excel 裡刪 19 欄快得多。

   ⚠️ 欄位一定要由呼叫端「當下」算出來傳進來 ——
   出席回覆的欄位是動態的（標籤／聯絡資訊／喜帖／喜餅／留言
   五欄由表單設定決定在不在），寫死一組 checkbox 會匯出
   根本不存在的欄位。

   記住上次的選擇（localStorage）：同一場婚禮會匯出很多次，
   每次都要重勾一遍等於這個功能只幫了第一次。
============================================================ */
const csvMaskEl  = document.getElementById('adCsvMask');
const csvColsEl  = document.getElementById('adCsvCols');
const csvCountEl = document.getElementById('adCsvCount');
const csvNoteEl  = document.getElementById('adCsvNote');
const csvGoBtn   = document.getElementById('adCsvGo');

function csvPrefKey(name){ return `ad:csvcols:${name}`; }

function pickCsvColumns({ name, note, columns }){
  return new Promise(resolve => {
    let saved = null;
    try{
      const raw = localStorage.getItem(csvPrefKey(name));
      if(raw) saved = new Set(JSON.parse(raw));
    }catch{}

    csvNoteEl.textContent = note || '勾起來的會出現在檔案裡。';
    csvColsEl.innerHTML = columns.map((c, i) => {
      /* 上次沒存過就全選；存過的話照上次，但新增的欄位預設也是勾的
         （新欄位是新功能，預設不給他反而像壞了） */
      const on = !saved || saved.has(c.key) || !columns.some(x => saved.has(x.key));
      return `<label class="ad-check">
        <input type="checkbox" value="${escapeHtml(c.key)}"${on ? ' checked' : ''}
               data-i="${i}">
        <span>${escapeHtml(c.label)}</span>
      </label>`;
    }).join('');

    function syncCount(){
      const n = csvColsEl.querySelectorAll('input:checked').length;
      csvCountEl.textContent = `已選 ${n} / ${columns.length} 欄`;
      csvGoBtn.disabled = n === 0;
    }
    syncCount();

    function setAll(on){
      csvColsEl.querySelectorAll('input').forEach(i => { i.checked = on; });
      syncCount();
    }

    function finish(keys){
      csvMaskEl.hidden = true;
      csvColsEl.removeEventListener('change', syncCount);
      allBtn.removeEventListener('click', onAll);
      noneBtn.removeEventListener('click', onNone);
      csvGoBtn.removeEventListener('click', onGo);
      cancelBtn.removeEventListener('click', onCancel);
      csvMaskEl.removeEventListener('click', onMask);
      resolve(keys);
    }

    const allBtn    = document.getElementById('adCsvAll');
    const noneBtn   = document.getElementById('adCsvNone');
    const cancelBtn = document.getElementById('adCsvCancel');

    const onAll   = ()=> setAll(true);
    const onNone  = ()=> setAll(false);
    const onCancel= ()=> finish(null);
    const onMask  = (e)=>{ if(e.target === csvMaskEl) finish(null); };
    const onGo = ()=>{
      const keys = [...csvColsEl.querySelectorAll('input:checked')].map(i => i.value);
      if(!keys.length) return;
      try{ localStorage.setItem(csvPrefKey(name), JSON.stringify(keys)); }catch{}
      finish(keys);
    };

    csvColsEl.addEventListener('change', syncCount);
    allBtn.addEventListener('click', onAll);
    noneBtn.addEventListener('click', onNone);
    csvGoBtn.addEventListener('click', onGo);
    cancelBtn.addEventListener('click', onCancel);
    csvMaskEl.addEventListener('click', onMask);

    csvMaskEl.hidden = false;
  });
}

/* 選好的 key 對回欄位定義，只留下被勾的那幾欄 */
function csvSubset(columns, keys, rows){
  const keep = columns.map((c, i) => [c, i]).filter(([c]) => keys.includes(c.key));
  return {
    header: keep.map(([c]) => c.label),
    rows: rows.map(r => keep.map(([, i]) => r[i])),
  };
}

/* ============================================================
   表單即時驗證
   ------------------------------------------------------------
   離開欄位（blur）才第一次驗證；驗出錯之後，改成跟著 input 即時更新 ——
   使用者一開始打字不會馬上被罵，改到對為止才會立刻看到「對了」。
============================================================ */
function setFieldError(el, msg){
  el.classList.toggle('is-invalid', !!msg);
  let err = el._adErrEl;
  if(!err){
    err = document.createElement('div');
    err.className = 'ad-field-err';
    el.insertAdjacentElement('afterend', err);
    el._adErrEl = err;
  }
  err.textContent = msg || '';
}

/* 表單重置時用：連「動過沒」一起清掉，重開彈窗才是一張乾淨的表單 */
function clearFieldError(el){
  el._adTouched = false;
  setFieldError(el, '');
}

function liveValidate(el, validateFn){
  const run = ()=>{
    const msg = validateFn(el.value);
    setFieldError(el, msg);
    return !msg;
  };
  /* 沒動過的空欄位不會因為「路過」就變紅：一來剛打開彈窗就被罵很煩，
     二來錯誤訊息一冒出來會把底下的按鈕往下推，使用者按到一半的那一下就落空了。
     真的要送出時還是會整份驗一次（submit 各自呼叫 _adValidate）。 */
  el.addEventListener('blur', ()=>{ if(el._adTouched || el.value.trim()) run(); });
  el.addEventListener('input', ()=>{
    el._adTouched = true;
    if(el.classList.contains('is-invalid')) run();
  });
  el._adValidate = run;
  return run;
}

const notBlank = (label) => (v) => v.trim() ? '' : `${label}不能是空的`;
const urlOrBlank = (v) => (!v.trim() || /^https?:\/\//i.test(v.trim()))
  ? '' : '請輸入 http:// 或 https:// 開頭的網址';

/* ============================================================
   分頁筆數（RSVP／桌次名單／悄悄話清單共用）
============================================================ */
const PAGE_SIZES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

function pagerState(key){
  return { key, page: 1, size: LS.get(`pageSize.${key}`, 20) };
}

/* 在 listEl 後面插入／更新分頁列；total 是篩選後的筆數。
   onChange(state) 在頁碼或每頁筆數變動時呼叫，通常是重新呼叫對應的 renderXxx()。 */
function renderPager(listEl, state, total, onChange){
  const pages = Math.max(1, Math.ceil(total / state.size));
  if(state.page > pages) state.page = pages;
  if(state.page < 1) state.page = 1;

  let el = listEl._adPagerEl;
  if(!el){
    el = document.createElement('div');
    el.className = 'ad-pager';
    listEl.insertAdjacentElement('afterend', el);
    listEl._adPagerEl = el;
  }

  if(total <= PAGE_SIZES[0] && pages <= 1){
    el.innerHTML = '';
    return;
  }

  el.innerHTML = `
    <span>共 ${total} 筆・第 ${state.page} / ${pages} 頁</span>
    <div class="ad-pager-nav">
      <button class="ad-pager-btn" type="button" data-pg="prev" ${state.page <= 1 ? 'disabled' : ''}>上一頁</button>
      <button class="ad-pager-btn" type="button" data-pg="next" ${state.page >= pages ? 'disabled' : ''}>下一頁</button>
      <label class="ad-pager-size">每頁
        <select>${PAGE_SIZES.map(n => `<option value="${n}"${n === state.size ? ' selected' : ''}>${n}</option>`).join('')}</select>
      筆</label>
    </div>`;

  el.querySelector('[data-pg="prev"]').addEventListener('click', ()=>{
    state.page = Math.max(1, state.page - 1);
    onChange();
  });
  el.querySelector('[data-pg="next"]').addEventListener('click', ()=>{
    state.page = Math.min(pages, state.page + 1);
    onChange();
  });
  el.querySelector('select').addEventListener('change', (e)=>{
    state.size = Number(e.target.value) || 20;
    state.page = 1;
    LS.set(`pageSize.${state.key}`, state.size);
    onChange();
  });
}

/* ============================================================
   Loading skeleton
   ------------------------------------------------------------
   訂閱剛送出、Firestore 第一筆 snapshot 還沒回來時顯示，
   跟「真的沒有資料」的空狀態區分開，畫面才不會忽閃忽現。
============================================================ */
const loadedOnce = new Set();
['rsvps', 'letters', 'seating', 'seatingImages', 'dressImages', 'blessings', 'explore',
 'cards', 'exhibits', 'quiz', 'quizVotes', 'rsvpTags']
  .forEach(key => {
    document.addEventListener(`data:${key}`, ()=> loadedOnce.add(key));
    document.addEventListener(`data:${key}:denied`, ()=> loadedOnce.add(key));
  });

/* ============================================================
   正在打字時不要重畫
   ------------------------------------------------------------
   有幾份清單（婚禮小卡、桌次圖、標籤庫）是「欄位就長在清單上、
   離開欄位就存」。這種清單只要有任何一筆 snapshot 回來就會整份重畫 ——
   而重畫等於把使用者打到一半的那個 input 換成一個新的 DOM 節點：
   打的字沒了，接下來的 blur 也落在一個已經被丟掉的節點上，
   那一筆修改就這樣消失。手機上更明顯（改一個欄位就會觸發一次重畫）。

   所以：焦點還在這份清單的欄位裡時先不畫，等他離開欄位再補上。
============================================================ */
function guardedRender(hostEl, render){
  const typing = ()=>{
    const a = document.activeElement;
    return !!a && hostEl.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  };
  if(!typing()){ render(); return; }
  if(hostEl._adPendingRender) return;

  /* 等到焦點真的離開整份清單為止。
     只等「這一個欄位」的 blur 是不夠的 —— 使用者從卡名 tab 到說明時
     也會 blur，那時候重畫等於把他正要打的下一個欄位換掉，
     接著的 change 就落在一個已經被丟掉的節點上，那一筆修改直接消失。
     setTimeout(0) 是為了讓 activeElement 更新成新的焦點之後再判斷；
     欄位的 change 也已經在這之前同步跑完（值都是同步讀出來的）。 */
  hostEl._adPendingRender = true;
  const check = ()=> setTimeout(()=>{
    if(typing()) return;                       /* 還在這份清單裡打字，繼續等 */
    hostEl.removeEventListener('focusout', check);
    hostEl._adPendingRender = false;
    render();
  }, 0);
  hostEl.addEventListener('focusout', check);
}

function skeletonHtml(rows, widths){
  /* 一列三條（自訂規範 §3.20）：兩條看起來像「標題＋一行」，
     而真正載進來的每一列大多是三行，骨架和實體要長得像同一件事 */
  widths = widths || ['70%', '45%', '30%'];
  let out = '<div class="ad-skel">';
  for(let i = 0; i < rows; i++){
    out += '<div class="ad-skel-row">' +
      widths.map(w => `<div class="ad-skel-line" style="--w:${w}"></div>`).join('') +
      '</div>';
  }
  return out + '</div>';
}

/* 表格形狀的骨架
   ------------------------------------------------------------
   通用的兩行灰條在表格情境是錯的訊號：它長得像清單，
   但一秒後跳出來的是一張有 16 欄的表 —— 版面整個換掉。
   骨架要先把欄位的形狀站好，資料回來時只是「填進去」。

   cols 是欄寬（['22%','12%','18%']）；表頭有給就畫真的欄位名，
   那幾個字在載入時就已經是確定的資訊，沒有理由讓它也是灰條。 */
function skeletonTableHtml(rows, cols, heads){
  const body = [];
  for(let i = 0; i < rows; i++){
    body.push(`<tr>${cols.map(w =>
      `<td><div class="ad-skel-line" style="--w:${w}"></div></td>`).join('')}</tr>`);
  }
  const head = heads && heads.length
    ? `<thead><tr>${heads.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`
    : `<thead><tr>${cols.map(() =>
        '<th><div class="ad-skel-line" style="--w:60%"></div></th>').join('')}</tr></thead>`;
  return `<div class="ad-tablewrap is-skel" aria-hidden="true"><table class="ad-table ad-skel-table">
    ${head}<tbody>${body.join('')}</tbody>
  </table></div>`;
}

/* ============================================================
   空狀態
   ------------------------------------------------------------
   「目前沒有資料」只講了一件已經看得出來的事。一個好的空狀態要回答
   三個問題：這裡本來會有什麼、為什麼現在沒有、我接下來該做什麼。

   結構刻意做成 { title, body, action } 三格，強迫每個呼叫點都想過
   那三件事；只傳字串時退回原本的一行灰字（舊呼叫點不會壞）。
   Headline 用明朝體 20–24px —— 空畫面是少數可以給版面感的地方。
   不放 SaaS 插畫：這個品牌的空白就是它的樣子。
============================================================ */
function emptyState(opts){
  if(typeof opts === 'string') return `<div class="ad-empty">${opts}</div>`;
  const { title, body, action } = opts || {};
  const act = action
    ? `<div class="ad-empty-act"><button class="btn small ghost" type="button"${
        action.hash ? ` data-empty-hash="${escapeHtml(action.hash)}"` : ''}${
        action.id ? ` id="${escapeHtml(action.id)}"` : ''}${
        action.relogin ? ' data-relogin' : ''}>${escapeHtml(action.label)}</button></div>`
    : '';
  return `<div class="ad-empty is-rich">
    ${title ? `<div class="ad-empty-title">${escapeHtml(title)}</div>` : ''}
    ${body ? `<p class="ad-empty-body">${escapeHtml(body)}</p>` : ''}
    ${act}
  </div>`;
}

/* 空狀態上的 CTA 幾乎都是「去另一個分頁」，統一在這裡接住，
   每個呼叫點就不用各自綁一次 click */
document.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-empty-hash]');
  if(btn) location.hash = btn.dataset.emptyHash;
  /* 「讀不到」的空狀態都附一顆重新登入（見 reloginOwner） */
  if(e.target.closest('[data-relogin]')) reloginOwner();
});

/* 頁面標題底下那一行說明（「共 12 筆回覆」）。
   節點不在就靜靜跳過 —— 不是每一頁都有 */
function setPageSub(id, html){
  const el = document.getElementById(id);
  if(el) el.innerHTML = html || '';
}

/* ============================================================
   站內統一的確認 Modal（取代原生 confirm()）
   ------------------------------------------------------------
   requirePhrase 有值時，輸入框要完全比對才能按確定 —— 用在整批清空這類
   一旦按下去就回不來的操作；一般的單筆刪除只需要按一下確定。
============================================================ */
const modalMaskEl    = document.getElementById('adModalMask');
const modalCardEl    = modalMaskEl.querySelector('.ad-modal-card');
const modalTitleEl   = document.getElementById('adModalTitle');
const modalMsgEl     = document.getElementById('adModalMsg');
const modalPhraseEl  = document.getElementById('adModalPhrase');
const modalCancelBtn = document.getElementById('adModalCancel');
const modalConfirmBtn= document.getElementById('adModalConfirm');

function confirmModal({ title, message, danger, requirePhrase, confirmText, cancelText, input }){
  return new Promise(resolve => {
    modalTitleEl.textContent = title || '確定嗎？';
    modalMsgEl.textContent = message || '';
    modalCardEl.classList.toggle('is-danger', !!danger);
    modalConfirmBtn.textContent = confirmText || '確定';
    modalCancelBtn.textContent = cancelText || '取消';

    /* input 有值＝當成「請輸入一段文字」用（新增標籤這種），
       解析出來的是字串而不是 true／false */
    const asPrompt = !!input;
    modalPhraseEl.hidden = !requirePhrase && !asPrompt;
    modalPhraseEl.value = asPrompt ? (input.value || '') : '';
    modalPhraseEl.placeholder = asPrompt
      ? (input.placeholder || '')
      : (requirePhrase ? `輸入「${requirePhrase}」` : '');
    modalPhraseEl.maxLength = asPrompt ? (input.maxLength || 100) : 200;
    modalConfirmBtn.disabled = !!requirePhrase || (asPrompt && !modalPhraseEl.value.trim());

    function onPhraseInput(){
      modalConfirmBtn.disabled = asPrompt
        ? !modalPhraseEl.value.trim()
        : modalPhraseEl.value.trim() !== requirePhrase;
    }
    if(requirePhrase || asPrompt) modalPhraseEl.addEventListener('input', onPhraseInput);

    function close(result){
      modalMaskEl.hidden = true;
      modalPhraseEl.removeEventListener('input', onPhraseInput);
      modalConfirmBtn.removeEventListener('click', onConfirm);
      modalCancelBtn.removeEventListener('click', onCancel);
      modalMaskEl.removeEventListener('click', onMaskClick);
      document.removeEventListener('keydown', onKeydown);
      resolve(result);
    }
    function onConfirm(){
      if(!modalConfirmBtn.disabled) close(asPrompt ? modalPhraseEl.value.trim() : true);
    }
    function onCancel(){ close(false); }
    function onMaskClick(e){ if(e.target === modalMaskEl) close(false); }
    function onKeydown(e){
      if(e.key === 'Escape') close(false);
      /* 打完字直接按 Enter 就送出，不用再移到按鈕上 */
      if(e.key === 'Enter' && asPrompt && document.activeElement === modalPhraseEl) onConfirm();
    }

    modalConfirmBtn.addEventListener('click', onConfirm);
    modalCancelBtn.addEventListener('click', onCancel);
    modalMaskEl.addEventListener('click', onMaskClick);
    document.addEventListener('keydown', onKeydown);

    modalMaskEl.hidden = false;
    (requirePhrase || asPrompt ? modalPhraseEl : modalConfirmBtn).focus();
  });
}

/* 只要一行字的輸入視窗（新增標籤…）：取消回傳 false，確定回傳去頭尾空白的字串 */
function promptModal({ title, message, placeholder, maxLength, value, confirmText }){
  return confirmModal({
    title, message, confirmText,
    input:{ placeholder, maxLength, value },
  });
}

/* ============================================================
   表單彈窗（桌次名單、給你的信、時光展、隨堂考題目、自訂內容共用）
   ------------------------------------------------------------
   點灰底、按 Esc 都等於「取消」。要先問一句再關的彈窗（例如
   貼了一半的桌次名單）就自己傳 requestClose 進來接手。
   確認框自己也吃 Esc，兩層一起關掉會很怪，所以它開著的時候不動作。
============================================================ */
function registerFormModal(mask, requestClose){
  const close = requestClose || (()=>{ mask.hidden = true; });
  mask.addEventListener('click', (e)=>{ if(e.target === mask) close(); });
  document.addEventListener('keydown', (e)=>{
    if(e.key === 'Escape' && !mask.hidden && modalMaskEl.hidden) close();
  });
  return close;
}

/* ============================================================
   單筆刪除：復原 toast（5 秒內可以按「復原」）
   ------------------------------------------------------------
   confirm 完先在畫面上藏起來（不是真的刪），5 秒後才真的送出刪除；
   按「復原」就取消，畫面上的項目原地回來。
============================================================ */
const pendingDeletes = {}; // { colName: Set<id> }

function isPendingDelete(col, id){
  return !!(pendingDeletes[col] && pendingDeletes[col].has(id));
}

function scheduleUndoDelete(col, id, label, rerender){
  (pendingDeletes[col] || (pendingDeletes[col] = new Set())).add(id);
  rerender();
  const timer = setTimeout(async ()=>{
    pendingDeletes[col].delete(id);
    try{
      await DataStore.removeDoc(col, id);
    }catch(err){
      writeFailed(err);
      rerender();
    }
  }, 5000);

  showToast(`${label}已刪除`, {
    actionLabel: '復原',
    duration: 5000,
    onAction(){
      clearTimeout(timer);
      pendingDeletes[col].delete(id);
      rerender();
    },
  });
}

/* ============================================================
   登入
============================================================ */
function showError(msg){
  pwErr.textContent = msg;
  const card = document.querySelector('#pwGate .gate-card');
  if(card){
    card.animate(
      [{transform:'translateX(0)'},{transform:'translateX(-8px)'},
       {transform:'translateX(8px)'},{transform:'translateX(0)'}],
      { duration:300 }
    );
  }
}

/* ============================================================
   哪一個分頁對應到哪一個頁面開關
   ------------------------------------------------------------
   這組新人沒開的頁面，後台就不該出現那一區的編輯內容 ——
   關掉「抽小卡」卻還在後台傳婚禮小卡，傳完賓客也看不到。
   值是 null 代表「永遠都在」：大廳是必開的頁面。
============================================================ */
const TAB_PAGE = {
  /* 首頁沒有對應的對外頁面，永遠開著 */
  home:     null,
  /* 表單設定就是出席回覆那一頁的題目，開關跟著同一個 pages 走：
     沒開 rsvp 的站台，這一顆也不該長出來 */
  rsvpForm: 'rsvp',
  rsvp:     'rsvp',
  /* 婚禮資訊與自訂內容都是首頁上的內容，沒有自己的頁面開關，永遠開著 */
  lobby:    null,
  explore:  null,
  /* 賓客標籤的開關不在 pages 裡，是站台文件上的 guestTagsEnabled（新人改不動），
     所以它不走 TAB_PAGE，直接寫在 tabState() 裡 */
  guestTags: null,
  seating:  'seating',
  /* 排桌管理沒有對外網址，開關同樣放在 pages 裡（見 site-context.js 的
     ADMIN_FEATURES）—— 沒開的站台後台就不會長出這個分頁 */
  seatingPlan: 'seatingPlan',
  /* 收禮小幫手同樣沒有對外網址（工具在 /butler#{token}，不在 /w/{slug}/ 底下），
     開關一樣放在 pages 裡 —— 沒開的站台後台就不會長出這個分頁 */
  butler:   'butler',
  letters:  'letter',
  cards:    'draw',
  exhibits: 'exhibition',
  quiz:     'quiz',
  /* 頁面設定與常見問題是後台自己的兩頁（不對應任何賓客頁面），永遠開著 */
  pages:    null,
  help:     null,
};

/* 一個分頁有三種狀態：
     'on'     開著，正常用
     'locked' 沒開，但是可以加購 —— 側欄留著、掛鎖頭，點得進去看預覽
     'off'    沒開，而且功能本身還沒對外開放 —— 整顆收起來

   'locked' 與 'off' 的差別只有一件事：這個功能現在賣不賣得出去。
   判斷寫在 site-context.js 的 UNRELEASED_FEATURES（那是產品層級的事實，
   不是某一組新人的設定），這裡只負責把它翻成畫面。 */
function tabState(tab){
  /* 賓客標籤：站台文件上的 guestTagsEnabled 說了算。沒開的時候留在側欄、
     掛鎖頭、點得進去看預覽（可加購），和其他沒開的分頁同一套語彙。 */
  if(tab === 'guestTags') return guestTagsOn() ? 'on' : 'locked';
  const key = TAB_PAGE[tab];
  if(!key) return 'on';
  const S = window.SITE;
  if(!S) return 'off';
  /* 看的是 pages（我們幫這組新人開了哪幾頁），不是 isEnabled()——
     桌次功能被新人自己關起來時，賓客看不到那一頁，
     但後台的「桌次」分頁要留著，名單和桌次圖才有地方先整理。 */
  if(S.isPageOn ? S.isPageOn(key) : S.isEnabled(key)) return 'on';
  /* 舊版的 site-context 沒有 isUnreleased：當作「沒有還沒開放的功能」，
     全部落在可加購那一邊，跟這個欄位加進來之前的行為一致 */
  return (S.isUnreleased && S.isUnreleased(key)) ? 'off' : 'locked';
}

function tabEnabled(tab){
  return tabState(tab) === 'on';
}

/* ============================================================
   沒開的功能＝完整方案才有（鎖起來，但看得見）
   ------------------------------------------------------------
   原本沒開的分頁是整顆 hidden 掉的：新人只看得到自己買到的那幾件事，
   也就永遠不知道還有什麼可以加開。改成留在側欄、右邊掛一顆鎖頭，
   點得進去，內容區蓋一層遮罩，底下是模糊的預覽（見 lockPanel）。

   資料一筆都不會多讀 —— openAdmin 的訂閱本來就用 tabEnabled() 擋著，
   鎖起來的分頁不訂閱、也讀不到（Security Rules 那邊本來就不放行），
   所以遮罩底下看到的是空的骨架，那正好就是「這個功能長什麼樣子」。
============================================================ */
const LOCK_NOTE = '這是完整方案的功能。想開通再告訴我們，我們幫你打開，現有的資料都不會動。';

/* 官方帳號：要開通功能、改日期或網址，新人都從這裡找得到人。
   ★ 全站只有這一個地方寫這個網址 —— 常見問題最下面那顆按鈕、
     頁面設定裡沒開通那幾列的說明，讀的都是它。換帳號只改這一行。 */
const SUPPORT_LINE_URL = 'https://line.me/R/ti/p/@381tboky';

function lockIconHtml(cls){
  return `<svg class="ad-ic ${cls}" viewBox="0 0 48 48" aria-hidden="true">`
       + `<use href="#shin9-lock"/></svg>`;
}

/* 側欄按鈕：留著，右邊補一顆鎖頭。
   鎖頭刻意是 <svg> 而不是文字 —— 側欄 tooltip 的標題取的是 btn.textContent，
   多一個「鎖」字進去會變成「排桌管理鎖」。 */
function markTabLocked(btn, locked){
  btn.classList.toggle('is-locked', locked);
  const ic = btn.querySelector('.ad-ic-lock');
  if(locked && !ic) btn.insertAdjacentHTML('beforeend', lockIconHtml('ad-ic-lock'));
  if(!locked && ic) ic.remove();
  /* 讀螢幕的人看不到那顆鎖頭，所以名字要自己說清楚 */
  const label = btn.textContent.trim();
  if(locked) btn.setAttribute('aria-label', `${label}（完整方案）`);
  else btn.removeAttribute('aria-label');
}

/* 內容區（分頁或子分頁都一樣）：原本的骨架留著當預覽（模糊、不可點），
   上面蓋一張說明卡。inert 是給鍵盤的 —— pointer-events:none 擋得住滑鼠，
   擋不住 Tab。 */
function lockSection(el, locked, name, body){
  if(!el) return;
  el.classList.toggle('is-locked', locked);
  el.querySelectorAll(':scope > *:not(.ad-lock-cover)').forEach(x => { x.inert = locked; });

  const had = el.querySelector(':scope > .ad-lock-cover');
  if(!locked){ if(had) had.remove(); return; }
  if(had) return;

  const cover = document.createElement('div');
  cover.className = 'ad-lock-cover';
  cover.innerHTML = `
    <div class="ad-lock-card">
      ${lockIconHtml('ad-ic-lockbig')}
      <div class="ad-lock-title">${escapeHtml(name)}</div>
      <div class="ad-lock-body">${escapeHtml(body)}</div>
      <div class="ad-lock-note">${escapeHtml(LOCK_NOTE)}</div>
    </div>`;
  el.appendChild(cover);
}

function lockPanel(tab, locked){
  const btn = document.querySelector(`#adSide .ad-tab[data-tab="${tab}"]`);
  lockSection(document.querySelector(`.ad-panel[data-panel="${tab}"]`), locked,
    btn ? btn.textContent.trim() : '', NAV_TIPS[tab] || '');
}

function tabLocked(btn){
  return btn.classList.contains('is-locked');
}

/* 可加購的分頁鎖起來、還沒開放的分頁收起來
   （面板的顯示仍交給 activateTab 統一處理） */
function applyTabVisibility(){
  document.querySelectorAll('#adSide .ad-tab').forEach(btn => {
    const state = tabState(btn.dataset.tab);
    btn.hidden = state === 'off';
    markTabLocked(btn, state === 'locked');
    lockPanel(btn.dataset.tab, state === 'locked');
  });
  /* 一組裡的分頁有可能全部都還沒開放（全 hidden）——
     一個什麼都沒有的「婚禮管理」標題比沒有標題還糟，整組空了就一起收。
     鎖著的分頁不算空：那正是要讓新人看見的「還可以加開什麼」。 */
  document.querySelectorAll('#adSide .ad-navgroup').forEach(g => {
    const tabs = Array.from(g.querySelectorAll('.ad-tab'));
    g.hidden = tabs.length > 0 && tabs.every(b => b.hidden);
  });
  /* 桌次名單的「同步現在的排桌」要有排桌管理才有意義 */
  const seatSyncBtn = document.getElementById('adSeatSyncPlan');
  const seatSyncNote = document.getElementById('adSeatSyncNote');
  if(seatSyncBtn) seatSyncBtn.hidden = !tabEnabled('seatingPlan');
  if(seatSyncNote) seatSyncNote.hidden = !tabEnabled('seatingPlan');
}

let opened = false;
function openAdmin(){
  if(opened) return;
  opened = true;
  pwGate.style.display = 'none';
  adPage.hidden = false;

  const user = window.fb.auth.currentUser;
  const couple = (window.WED && window.WED.couple) || '';
  const email  = user ? (user.email || '') : '';

  /* 原本是一個字串塞兩件事。拆成兩個節點之後：
     新人姓名留在頂列（那是身分），email 降到帳號選單裡（那是「用哪個帳號登入」）。 */
  document.getElementById('adWho').textContent = couple;
  document.getElementById('adAcctPopName').textContent = couple || '新人帳號';
  document.getElementById('adAcctPopEmail').textContent = email;
  /* 頭像是 email 的第一個字元 —— 不放照片、不放 emoji，維持全站的克制 */
  document.getElementById('adAcctIc').textContent = (email[0] || '·').toUpperCase();
  document.getElementById('adAcctNm').textContent = email ? email.split('@')[0] : '帳號';
  document.getElementById('adAcctBtn').setAttribute('aria-label', `帳號：${email || '未登入'}`);

  /* 「查看網站」有兩份：頂列與帳號選單裡（抽屜裡那一份拿掉了 ——
     頂列一直看得到，抽屜再放一次只是讓選單變長）。
     兩份都指到同一個網址，也都是另開新分頁（target=_blank 寫在 admin.html 上） */
  ['adViewBtn', 'adViewBtnMobile'].forEach(id => {
    const a = document.getElementById(id);
    if(a) a.href = sitePath('lobby');
  });
  /* 表單設定裡的兩顆按鈕指的都是賓客那一頁（分享出去的就是這個網址） */
  document.getElementById('adRsvpViewForm').href = sitePath('rsvp');
  /* 首頁上的兩個出口：「賓客現在看到的樣子」與「賓客要填的那張表單」 */
  const homeSite = document.getElementById('adHomeViewSite');
  const homeForm = document.getElementById('adHomeViewForm');
  if(homeSite) homeSite.href = sitePath('lobby');
  if(homeForm) homeForm.href = sitePath('rsvp');
  /* 常見問題最下面那顆「用官方帳號聯繫」。網址只寫在 SUPPORT_LINE_URL 一個地方 */
  const support = document.getElementById('adSupportBtn');
  if(support) support.href = SUPPORT_LINE_URL;

  applyTabVisibility();

  /* 子分頁列：捲得動就把邊緣淡掉當提示；只有兩三顆時排成等寬的 segmented control，
     手機上就不用捲了（原本第三、四顆會被切在畫面外，而且沒有任何線索） */
  document.querySelectorAll('.ad-subtabs').forEach(nav => {
    nav.dataset.count = String(nav.querySelectorAll('.ad-subtab:not([hidden])').length);
    bindScrollHints(nav);
  });
  document.querySelectorAll('.ad-tablewrap').forEach(bindScrollHints);
  bindAllLayers();
  restoreNavGroups();
  syncStickyMetrics();

  renderHome();
  renderPageSettings();
  initRouter();

  /* 訂閱各份資料，畫面隨著資料變動重畫。
     沒開的頁面連訂閱都省下來，不做白工的讀取。 */
  if(tabEnabled('rsvp')){
    DataStore.subscribeRsvps();
    /* 沒開標籤功能就連訂閱都省下來 */
    if(guestTagsOn()) DataStore.subscribeRsvpTags();
    fillRsvpFormSettings();
    renderFormSettings();
    renderTags();
    renderRsvpTagChips();
    renderRsvps();
  }
  if(tabEnabled('seating')){
    DataStore.subscribeSeating();
    renderSeatList();
    renderImages();
    syncSeatSearchUI();
  }
  /* 排桌管理要讀 RSVP（賓客與人數）與賓客標籤，所以連它們一起訂閱 ——
     出席回覆那一頁被關掉時，這裡仍然需要同一份名單 */
  if(tabEnabled('seatingPlan')){
    DataStore.subscribeRsvps();
    if(guestTagsOn()) DataStore.subscribeRsvpTags();
    if(window.SeatingPlan) SeatingPlan.init();
  }
  /* 收禮小幫手：連結簿在 sites/{siteId}/butlerLinks，收禮紀錄在最上層的
     butlers/{bookId}。名單匯出要用到排桌與出席回覆，所以連它們一起訂閱 */
  if(tabEnabled('butler')){
    DataStore.subscribeRsvps();
    Butler.init();
  }
  if(tabEnabled('letters')){ DataStore.subscribeBlessings(); renderLetters(); }
  if(tabEnabled('cards')){ DataStore.subscribeCards(); renderCards(); }
  if(tabEnabled('exhibits')){ DataStore.subscribeExhibits(); renderExhibits(); }
  if(tabEnabled('quiz')){
    DataStore.subscribeQuiz();
    DataStore.subscribeQuizVotes();
    renderQuiz();
    renderQuizVotes();
  }
  /* 悄悄話與首頁卡片沒有對應的頁面開關，永遠都在：
     信是從祝福牆投進來的，就算祝福牆之後關掉，收到的信也要看得到 */
  DataStore.subscribeLetters();
  renderInbox();
  DataStore.subscribeExplore();
  renderExplore();

  /* 大廳文案不是子集合，是站台文件本身；載入時已經讀進 window.SITE.data。
     只有 Dress Code 的參考圖是子集合（整段 data URL，放不進站台文件） */
  DataStore.subscribeDressImages();
  syncGalleryUI();
  fillSiteForm();
  renderSchedule(siteSchedule());
  /* 婚禮流程的活動卡：沒開多活動的站台整段收起來（renderEvents 自己判斷） */
  renderEvents();
  syncVenueManagedUI();
  /* 上次沒存完的婚禮資訊（填完表單之後才問，不然會被 fillSiteForm 蓋掉） */
  offerSiteDraft();
}

/* ============================================================
   登入狀態的防呆
   ------------------------------------------------------------
   同一個網域底下所有分頁共用同一份登入：新人在另一個分頁登出、
   或是在賓客頁「用 Google 帶出名字」換成別的帳號，這一頁的身分
   也跟著被換掉 —— 畫面還開著，但之後的每一次讀寫都會被規則擋下。

   所以後台打開之後還要一直看著：身分不再是新人時把登入門蓋回來，
   重新登入成功就整頁重新載入（先前被擋下的訂閱不會自己復活）。
============================================================ */
let sessionLost = false;

function ownerReady(){
  if(sessionLost){ location.reload(); return; }
  openAdmin();
}

function showGate(msg){
  /* 抽屜疊得比登入門高，開著的話會蓋在門上面 */
  if(Drawer.isOpen()) Drawer.close();
  pwGate.style.display = '';
  if(msg) pwErr.textContent = msg;
}

/* 還沒進後台時，目前登入的是誰要講出來：
   「我明明登入了」最常見的原因就是登入的是另一個 Google 帳號 */
function gateHint(user){
  if(!user || user.isAnonymous || !user.email) return;
  pwErr.textContent = `目前登入的是 ${user.email}，這個帳號不在新人名單裡。請換一個帳號登入。`;
}

/* 規則擋下讀寫時給的那一顆「重新登入」（toast、空狀態都走這裡）。
   一定要由按鈕觸發：跳出 Google 視窗需要使用者手勢。 */
let reloginBusy = false;
async function reloginOwner(){
  if(reloginBusy) return;
  reloginBusy = true;
  try{
    const email = await signInAsOwner();
    if(isSiteOwner()){
      location.reload();
    }else{
      sessionLost = true;
      showGate('');
      showError(`${email || '這個帳號'} 不在這場婚禮的新人名單裡`);
    }
  }catch(e){
    if(!(e && e.code === 'auth/popup-closed-by-user')){
      toast('登入沒有成功，請再試一次', true);
    }
  }finally{
    reloginBusy = false;
  }
}

loginBtn.addEventListener('click', async ()=>{
  pwErr.innerHTML = '&nbsp;';
  loginBtn.disabled = true;
  try{
    const email = await signInAsOwner();
    if(isSiteOwner()){
      ownerReady();
    }else{
      showError(`${email || '這個帳號'} 不在這場婚禮的新人名單裡`);
    }
  }catch(e){
    if(e && e.code === 'auth/popup-closed-by-user'){
      pwErr.innerHTML = '&nbsp;';
    }else{
      showError('登入沒有成功，請再試一次');
    }
  }
  loginBtn.disabled = false;
});

async function ownerLogout(){
  try{ await window.fb.signOut(window.fb.auth); }catch{}
  location.reload();
}
document.getElementById('adLock').addEventListener('click', ownerLogout);
document.getElementById('adLockMobile').addEventListener('click', ownerLogout);

/* ============================================================
   帳號 popover
   ------------------------------------------------------------
   「登出」是一年按一次的動作，卻一直是頂列上最顯眼的兩顆之一。
   收進這裡之後，頂列剩下的都是每天會用到的東西。
============================================================ */
(function bindAcctPop(){
  const btn = document.getElementById('adAcctBtn');
  const pop = document.getElementById('adAcctPop');
  if(!btn || !pop) return;

  function close(){
    if(pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }
  function open(){
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    /* 打開就把焦點交出去：鍵盤使用者不用再 Tab 一次才進得來 */
    const first = pop.querySelector('.ad-acct-item');
    if(first) first.focus();
  }

  btn.addEventListener('click', (e)=>{
    e.stopPropagation();
    pop.hidden ? open() : close();
  });
  document.addEventListener('click', (e)=>{
    if(!pop.hidden && !e.target.closest('#adAcct')) close();
  });
  document.addEventListener('keydown', (e)=>{
    if(e.key === 'Escape' && !pop.hidden){ close(); btn.focus(); }
  });
  /* 選單裡按下任何一項就收起來
     （登出會整頁換掉；查看網站另開新分頁，回來時選單不該還開著） */
  pop.addEventListener('click', (e)=>{ if(e.target.closest('.ad-acct-item')) close(); });
})();

if(!ownerEmails().length){
  loginBtn.disabled = true;
  pwErr.textContent = '看起來還沒設定新人登入帳號，跟我們說一聲吧！';
}else{
  window.fb.onAuthStateChanged(window.fb.auth, (user)=>{
    if(isSiteOwner()){ ownerReady(); return; }
    if(opened){
      /* 已經在後台裡了，身分卻被換掉（別的分頁登出／換帳號） */
      if(!sessionLost){
        sessionLost = true;
        showGate('登入狀態改變了（可能在別的分頁登出或換了帳號），請重新登入。');
      }
      return;
    }
    gateHint(user);
  });
}

/* ============================================================
   分頁路由
   ------------------------------------------------------------
   網址格式：#tab 或 #tab/subtab（有橫向子分頁的分頁見 SUBTABS）。
   這樣重新整理、分享連結、瀏覽器上一頁都能回到原本開著的那一頁。
============================================================ */
const SUBTABS = {
  rsvp:    ['overview', 'replies'],
  seating: ['map', 'list'],
  seatingPlan: ['board', 'tables', 'io'],
  butler:  ['stats', 'entries', 'links'],
  quiz:    ['questions', 'votes'],
};

/* 搬過家的網址：新人書籤裡、我們寄出去的信裡都還留著舊的那幾個。
     rsvp/form    表單設定原本是「出席回覆」底下的子分頁
     rsvp/tags    設定賓客標籤同上，現在是側欄自己的一頁
     lobby/*      婚禮資訊原本有四顆子分頁，現在是總覽 ＋ 六個階段
                  （#lobby/01…06，見「4c. 婚禮資訊精靈」）——
                  舊網址一律落在總覽，那裡看得到六段各自填到哪裡了；
                  自訂內容則獨立成側欄自己的一頁 */
const LEGACY_HASH = {
  'rsvp/form':     { tab:'rsvpForm',  subtab:'' },
  'rsvp/tags':     { tab:'guestTags', subtab:'' },
  'lobby/info':     { tab:'lobby',   subtab:'' },
  'lobby/events':   { tab:'lobby',   subtab:'' },
  'lobby/schedule': { tab:'lobby',   subtab:'' },
  'lobby/explore':  { tab:'explore', subtab:'' },
};

function parseHash(){
  const raw = location.hash.replace(/^#/, '');
  const moved = LEGACY_HASH[raw];
  if(moved) return { ...moved };
  const [tab, subtab] = raw.split('/');
  return { tab: tab || '', subtab: subtab || '' };
}

function tabButtons(){
  return Array.from(document.querySelectorAll('#adSide .ad-tab'));
}

/* 對不上、或被收起來的子分頁一律退回第一個看得到的（清單的第一項就是預設）。
   「設定賓客標籤」在沒開標籤功能時是 hidden 的，用網址直接指過去也要退回去。 */
function activateSubtab(tab, subtab){
  const list = SUBTABS[tab];
  if(!list) return '';
  const btns = Array.from(
    document.querySelectorAll(`.ad-subtabs[data-subtabs="${tab}"] .ad-subtab`));
  const shown = list.filter(k => {
    const b = btns.find(x => x.dataset.subtab === k);
    return !b || !b.hidden;
  });
  /* 鎖著的子分頁指得到（網址直接指過去就是要看那張說明卡），
     但和分頁一樣不能當退路：預設要落在真的用得到的那一個 */
  const usable = shown.filter(k => {
    const b = btns.find(x => x.dataset.subtab === k);
    return !b || !tabLocked(b);
  });
  const valid = shown.includes(subtab) ? subtab : (usable[0] || shown[0] || list[0]);
  btns.forEach(b => b.classList.toggle('is-on', b.dataset.subtab === valid));
  document.querySelectorAll(`.ad-panel[data-panel="${tab}"] .ad-subpanel`).forEach(p =>
    p.classList.toggle('is-on', p.dataset.subpanel === valid));
  return valid;
}

/* 找不到的分頁就退回第一個「有開」的分頁；網址跟著修正，
   但用 replaceState 不佔用歷史紀錄，不會讓使用者按「上一頁」卡住。

   鎖起來的分頁指得到（那是刻意的，#seatingPlan 就是要看得到那張說明卡），
   但不能當退路 —— 一進後台就看到一張「這是完整方案的功能」，那是最差的開場。 */
function activateTab(tab, subtab){
  const btns = tabButtons();
  const target = btns.find(b => b.dataset.tab === tab && !b.hidden)
              || btns.find(b => !b.hidden && !tabLocked(b))
              || btns.find(b => !b.hidden);
  if(!target) return;

  btns.forEach(b => b.classList.toggle('is-on', b === target));
  document.querySelectorAll('.ad-panel').forEach(p =>
    p.classList.toggle('is-on', p.dataset.panel === target.dataset.tab));

  /* 收合狀態永遠不能贏過「現在在哪一頁」。
     activateTab 的 fallback 會在指定分頁被關掉時退回第一個看得到的分頁 ——
     如果那一組剛好是收起來的，使用者就被丟進一個看不見的群組裡了。 */
  openGroupOf(target);

  let wantHash = `#${target.dataset.tab}`;
  if(SUBTABS[target.dataset.tab]){
    const want = subtab || defaultSubtab(target.dataset.tab);
    wantHash = `#${target.dataset.tab}/${activateSubtab(target.dataset.tab, want)}`;
  }else if(target.dataset.tab === 'lobby'){
    /* 婚禮資訊沒有橫向子分頁，但有六個階段（#lobby/03）——
       那不是分頁，是「現在停在哪一步」，所以由精靈自己認 */
    wantHash = `#lobby${wzActivate(subtab)}`;
  }

  closeDrawer();
  window.scrollTo({ top:0, behavior:'instant' });

  /* 換了分頁＝換了一組子分頁列與表格，sticky 的高度、捲動提示、
     標籤那一排「要不要長出展開鈕」都得等它真的顯示出來才量得到 */
  requestAnimationFrame(()=>{
    syncStickyMetrics();
    refreshScrollHints();
    if(!tagFilterRowEl.hidden) syncTagChipsClamp();
  });

  if(location.hash !== wantHash) history.replaceState(null, '', wantHash);
}

function initRouter(){
  const { tab, subtab } = parseHash();
  activateTab(tab, subtab);
}

window.addEventListener('hashchange', ()=>{
  const { tab, subtab } = parseHash();
  activateTab(tab, subtab);
});

document.getElementById('adSide').addEventListener('click', (e)=>{
  const btn = e.target.closest('.ad-tab');
  if(!btn || btn.hidden) return;
  const tab = btn.dataset.tab;
  location.hash = SUBTABS[tab] ? `${tab}/${defaultSubtab(tab)}` : tab;
});

/* 大部分分頁的預設子分頁就是第一顆。收禮小幫手是例外：
   一組連結都還沒產生時，先落在「連結與名單」——
   那時候統計與明細都是空的，讓新人停在那裡等於什麼線索都沒給。 */
function defaultSubtab(tab){
  if(tab === 'butler' && Butler.needsLink()) return 'links';
  return SUBTABS[tab][0];
}

/* ============================================================
   側欄分組的收合
   ------------------------------------------------------------
   height:auto 不能 transition，所以 CSS 用 grid-template-rows 0fr → 1fr
   （見 .ad-navgroup-body）。這裡只負責掛 class 與記住狀態。

   記在 localStorage：新人一天會進來十幾次，「每次都要再收一遍」
   就等於這個功能不存在。
============================================================ */
const NAVGROUP_KEY = 'ad:navgroups';

function readClosedGroups(){
  try{
    const raw = localStorage.getItem(NAVGROUP_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  }catch{ return new Set(); }
}
function writeClosedGroups(set){
  try{ localStorage.setItem(NAVGROUP_KEY, JSON.stringify([...set])); }catch{}
}

function setGroupOpen(group, open){
  group.classList.toggle('is-closed', !open);
  const lab = group.querySelector('.ad-navgroup-lab');
  if(lab) lab.setAttribute('aria-expanded', String(open));
  const closed = readClosedGroups();
  const key = group.dataset.navgroup;
  open ? closed.delete(key) : closed.add(key);
  writeClosedGroups(closed);
}

/* 這一顆分頁所在的群組一定要是展開的（不寫回 localStorage：
   使用者刻意收起來的那一組，只是這一次被撐開，下次還是收著） */
function openGroupOf(tabBtn){
  const g = tabBtn && tabBtn.closest('.ad-navgroup');
  if(!g || !g.classList.contains('is-closed')) return;
  g.classList.remove('is-closed');
  const lab = g.querySelector('.ad-navgroup-lab');
  if(lab) lab.setAttribute('aria-expanded', 'true');
}

function restoreNavGroups(){
  const closed = readClosedGroups();
  document.querySelectorAll('#adSide .ad-navgroup').forEach(g => {
    const shut = closed.has(g.dataset.navgroup)
      && !g.querySelector('.ad-tab.is-on');   /* active 那一組永遠開著 */
    g.classList.toggle('is-closed', shut);
    const lab = g.querySelector('.ad-navgroup-lab');
    if(lab) lab.setAttribute('aria-expanded', String(!shut));
  });
}

document.getElementById('adSide').addEventListener('click', (e)=>{
  const lab = e.target.closest('.ad-navgroup-lab');
  if(!lab) return;
  const g = lab.closest('.ad-navgroup');
  setGroupOpen(g, g.classList.contains('is-closed'));
});

/* ============================================================
   側欄 tooltip
   ------------------------------------------------------------
   後台的分頁名稱都是兩到五個字（「桌次」「收禮小幫手」），
   第一次進來的人猜不出裡面裝了什麼。一句話講完就好，不要大型卡片。

   兩個定位前提：
     1. .ad-side 是 overflow-y:auto —— tooltip 放進側欄會被裁掉，
        所以 render 到 body 並 position:fixed（照 .sp-peek 那一套）。
     2. <900px 時側欄是觸控抽屜：整個關掉。
        「點一下跳出說明、再點一次才切分頁」是壞掉的互動。
============================================================ */
const NAV_TIPS = {
  home:        '幫你統整好的筆記都在這裡。',
  rsvpForm:    '決定出席表單要問賓客哪些事。',
  guestTags:   '分類賓客用的標籤（行動不便、大學同學…），排桌與篩名單都用得上。',
  rsvp:        '賓客填的出席回覆都在這裡，也可以篩選、貼標籤、匯出 CSV。',
  seating:     '婚宴當天貼在門口的那張桌次圖，加上賓客查自己坐哪一桌的名單。',
  seatingPlan: '把人拖到桌上的工作區，排完再一次送到賓客的找座位頁。',
  butler:      '產生連結交給幫忙收禮的親友，他們記的每一筆都會即時回到這裡。',
  lobby:       '賓客在首頁看見的婚禮資訊：時間地點、流程、交通、Dress Code、你們的故事。',
  explore:     '我們準備好的內容以外，你們自己想告訴賓客的事。',
  letters:     '寫給每位賓客的信，賓客輸入名字就會領到你們寫給他的那一封。',
  cards:       '賓客抽小卡時會抽到的婚禮小卡。',
  exhibits:    '一張照片配一段文字，賓客可以慢慢看完你們的故事。',
  inbox:       '賓客留給你們的悄悄話，只有你們讀得到。',
  quiz:        '「看你多了解我們」的隨堂考，也看得到大家答了什麼。',
  pages:       '現在讓賓客看到哪幾頁，也可以排一個時間讓它自己開。',
  help:        '大家最常問到的幾件事，照類別分好了。',
};

(function bindNavTips(){
  /* 能力判斷，不是寬度判斷 —— iPad 橫向有 1194px 但它是觸控裝置 */
  const fineMq = window.matchMedia('(hover:hover) and (pointer:fine)');
  const side = document.getElementById('adSide');
  if(!side) return;

  const tip = document.createElement('div');
  tip.className = 'ad-nav-tip';
  tip.hidden = true;
  document.body.appendChild(tip);

  let openFor = null, timer = 0;

  function hide(){
    clearTimeout(timer);
    openFor = null;
    tip.classList.remove('is-on');
    /* 等淡出跑完再收起來，不然下一次會從「上一則的位置」閃現 */
    timer = setTimeout(()=>{ tip.hidden = true; }, 200);
  }

  function show(btn){
    const text = NAV_TIPS[btn.dataset.tab];
    if(!text || openFor === btn) return;
    clearTimeout(timer);
    openFor = btn;
    tip.innerHTML =
      `<div class="ad-nav-tip-title">${escapeHtml(btn.textContent.trim())}</div>` +
      `<div class="ad-nav-tip-body">${escapeHtml(text)}</div>` +
      /* 鎖著的分頁多一行，滑過去就知道為什麼點進去是一張說明卡 */
      (tabLocked(btn) ? '<div class="ad-nav-tip-lock">完整方案功能</div>' : '');
    tip.hidden = false;

    /* 貼著側欄右緣放；下面塞不下就往上收，永遠不要跑出畫面 */
    const r = btn.getBoundingClientRect();
    const h = tip.offsetHeight;
    const w = tip.offsetWidth;
    let top = r.top - 2;
    if(top + h > window.innerHeight - 10) top = Math.max(10, window.innerHeight - h - 10);
    let left = r.right + 12;
    if(left + w > window.innerWidth - 10) left = Math.max(10, r.left - w - 12);
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
    requestAnimationFrame(()=> tip.classList.add('is-on'));
  }

  side.addEventListener('pointerover', (e)=>{
    if(!fineMq.matches || e.pointerType === 'touch') return;
    const btn = e.target.closest('.ad-tab');
    if(!btn || btn.hidden){ if(!e.target.closest('.ad-nav-tip')) hide(); return; }
    show(btn);
  });
  side.addEventListener('pointerleave', hide);
  /* 鍵盤走過去也要看得到說明（focus-within 只給了框，沒給內容） */
  side.addEventListener('focusin', (e)=>{
    if(!fineMq.matches) return;
    const btn = e.target.closest('.ad-tab');
    if(btn && !btn.hidden) show(btn);
  });
  side.addEventListener('focusout', hide);
  side.addEventListener('click', hide);
  window.addEventListener('scroll', hide, true);
  fineMq.addEventListener('change', hide);
})();

document.querySelectorAll('.ad-subtabs').forEach(nav => {
  nav.addEventListener('click', (e)=>{
    const btn = e.target.closest('.ad-subtab');
    if(!btn || btn.hidden) return;
    location.hash = `${nav.dataset.subtabs}/${btn.dataset.subtab}`;
  });
});

/* ---------- 手機／平板：側欄變抽屜 ---------- */
const adMenuBtn = document.getElementById('adMenuBtn');
const adSideEl  = document.getElementById('adSide');
const adBackdropEl = document.getElementById('adSideBackdrop');

function openDrawer(){
  adSideEl.classList.add('is-open');
  adBackdropEl.hidden = false;
  requestAnimationFrame(()=> adBackdropEl.classList.add('is-on'));
  adMenuBtn.setAttribute('aria-expanded', 'true');
  /* 返回鍵＝關掉抽屜（Android 的實體返回、iOS 的邊緣手勢都是這個直覺） */
  pushLayer(adSideEl, closeDrawer);
}
function closeDrawer(){
  if(!adSideEl.classList.contains('is-open')) return;
  adSideEl.classList.remove('is-open');
  adBackdropEl.classList.remove('is-on');
  adMenuBtn.setAttribute('aria-expanded', 'false');
  setTimeout(()=>{ adBackdropEl.hidden = true; }, 220);
  popLayer(adSideEl);
}
adMenuBtn.addEventListener('click', ()=>{
  adSideEl.classList.contains('is-open') ? closeDrawer() : openDrawer();
});
adBackdropEl.addEventListener('click', closeDrawer);
document.getElementById('adSideClose').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e)=>{ if(e.key === 'Escape') closeDrawer(); });

/* ============================================================
   0. 出席回覆
   ------------------------------------------------------------
   規則只讓 ownerEmails 名單內的帳號讀得到，賓客彼此看不到。
   這裡只看與匯出，不提供修改 —— 回覆是賓客送出的紀錄。
============================================================ */
const RSVP_LABEL = { yes:'熱情出席', maybe:'視情況而定', no:'無法出席' };

const rsvpListEl   = document.getElementById('adRsvpList');
const rsvpFilterEl = document.getElementById('adRsvpFilter');
const rsvpChartsEl = document.getElementById('adRsvpCharts');
let rsvpFilter = 'all';
let rsvpEventFilter = 'all';
let rsvpRelationFilter = 'all';
/* 標籤篩選：'all'＝不篩、'none'＝一個標籤都沒有、其他就是標籤 id */
let rsvpTagFilter = 'all';
let rsvpSort = { key:'', direction:'asc' };
const rsvpPager = pagerState('rsvp');
const rsvpStrokeCollator = new Intl.Collator('zh-Hant-u-co-stroke', {
  numeric:true,
  sensitivity:'base',
});

/* createdAt 是 Firestore 的 Timestamp（伺服器時間），不是數字 */
function rsvpTime(r){
  const t = r.createdAt;
  if(t && typeof t.toDate === 'function') return t.toDate().getTime();
  return 0;
}

/* 一位賓客身上的標籤 ＝ 他自己在表單選的那一個 ＋ 新人在後台掛的那些。
   賓客選的存在回覆裡（改不動），新人掛的存在 rsvpTags/{回覆 id}，
   這裡合起來當成同一份清單用（已經刪掉的標籤查不到名字，自動略過）。 */
function rsvpTagIds(r){
  const mine = DataStore.getRsvpTagMap()[r.id] || [];
  const all = [String(r.tag || ''), ...mine].filter(Boolean);
  return [...new Set(all)].filter(id => guestTagName(id));
}

function rsvpStatusForEvent(r, eventId = rsvpEventFilter){
  if(eventId === 'all') return DataStore.rsvpStatus(r);
  const res = eventResponse(r, eventId);
  if(!res || res.tentative) return 'maybe';
  return res.going ? 'yes' : 'no';
}

function rsvpCandidates({ status = false, relation = false, tag = false } = {}){
  return DataStore.getRSVPs().filter(r => {
    if(rsvpFilter !== 'all' && status
       && rsvpStatusForEvent(r) !== rsvpFilter) return false;
    if(rsvpRelationFilter !== 'all' && relation
       && r.relation !== rsvpRelationFilter) return false;
    if(guestTagsOn() && rsvpTagFilter !== 'all' && tag){
      const ids = rsvpTagIds(r);
      if(rsvpTagFilter === 'none' ? ids.length > 0 : !ids.includes(rsvpTagFilter)) return false;
    }
    return true;
  });
}

function visibleRsvps(){
  const q = normKey(rsvpFilterEl.value);
  const tagsOn = guestTagsOn();
  const rows = rsvpCandidates({ status:true, relation:true, tag:true }).filter(r => {
    if(!q) return true;
    /* 標籤名字也吃得到搜尋，「大學同學」打進去就找得到那一群 */
    const tagText = tagsOn ? rsvpTagIds(r).map(guestTagName).join(' ') : '';
    return normKey(r.name).includes(q)
        || normKey(r.message).includes(q)
        || normKey(r.note).includes(q)
        || normKey(tagText).includes(q);
  });
  if(!rsvpSort.key) return rows;
  const value = r => {
    if(rsvpSort.key === 'relation') return rsvpLabel('relation', r.relation);
    if(rsvpSort.key === 'card'){
      return r.cardType
        ? rsvpLabel('card', r.cardType)
          + (r.cardType === 'paper' && r.cardDelivery
              ? `（${rsvpLabel('cardDelivery', r.cardDelivery)}）` : '')
        : '';
    }
    if(rsvpSort.key === 'gift') return rsvpLabel('gift', r.giftDelivery);
    return rsvpTime(r);
  };
  const direction = rsvpSort.direction === 'desc' ? -1 : 1;
  return rows.sort((a, b) => {
    const av = value(a), bv = value(b);
    const order = rsvpSort.key === 'time'
      ? av - bv
      : rsvpStrokeCollator.compare(av, bv);
    return order * direction;
  });
}

/* ============================================================
   環狀圖
   ------------------------------------------------------------
   不引入圖表函式庫（第 1 節：原生 HTML/CSS/JS，無框架）。
   SVG 的圓半徑取 15.9155，圓周正好是 100，
   stroke-dasharray 就可以直接寫百分比，不用自己算弧長。
   dashoffset 從 25 起算，第一段才會從十二點鐘方向開始。
============================================================ */
const DONUT_R = 15.9155;

function donutSvg(slices, total){
  /* 一筆都沒有時畫一個完整的灰圈，比空白更看得懂 */
  if(!total){
    return `<svg class="ad-donut-svg" viewBox="0 0 42 42" aria-hidden="true">
      <circle class="ad-donut-seg" cx="21" cy="21" r="${DONUT_R}"
              stroke="var(--dn-na)" stroke-dasharray="100 0" stroke-dashoffset="25"></circle>
    </svg>`;
  }

  let acc = 0;
  const arcs = slices.map((s, i) => {
    if(!s.value) return '';
    const pct = (s.value / total) * 100;
    const offset = 25 - acc;
    acc += pct;
    /* 每段之間留 .6 的縫，分界看得出來又不會歪掉 */
    const len = Math.max(pct - 0.6, 0.4);
    return `<circle class="ad-donut-seg" cx="21" cy="21" r="${DONUT_R}"
              stroke="${donutColor(s.key, i)}"
              stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}"
              stroke-dashoffset="${offset.toFixed(2)}"></circle>`;
  }).join('');

  return `<svg class="ad-donut-svg" viewBox="0 0 42 42" aria-hidden="true">
    <circle class="ad-donut-track" cx="21" cy="21" r="${DONUT_R}"></circle>${arcs}
  </svg>`;
}

/* 顏色走同一條由深到淺的主題色階；「未填」固定用最淡的灰 */
function donutColor(key, i){
  return key === 'na' ? 'var(--dn-na)' : `var(--dn-${(i % 5) + 1})`;
}

function donutCard(chart){
  const total = chart.total || 0;
  const unit = chart.unit || '筆';
  const pct = (v) => total ? Math.round((v / total) * 100) : 0;

  const legend = chart.slices.map((s, i) => `
    <li class="ad-donut-item">
      <i class="ad-donut-dot" style="background:${donutColor(s.key, i)}"></i>
      <span class="ad-donut-name">${escapeHtml(s.label)}</span>
      <span class="ad-donut-val">${s.value}<small>${unit}</small> ・ ${pct(s.value)}%</span>
    </li>`).join('');

  return `
    <figure class="ad-donut">
      <figcaption class="ad-donut-title">
        ${escapeHtml(chart.title)}<small>${escapeHtml(chart.hint || '')}</small>
      </figcaption>
      <div class="ad-donut-body">
        <div class="ad-donut-chart">
          ${donutSvg(chart.slices, total)}
          <div class="ad-donut-center">
            <b>${total}</b><span>${unit}</span>
          </div>
        </div>
        <ul class="ad-donut-legend">${legend}</ul>
      </div>
    </figure>`;
}

/* ============================================================
   各活動出席統計
   ------------------------------------------------------------
   多活動的重點就是這張表：**每個活動各自算 headcount**。
   婚宴 126 人不代表證婚 126 人，也不代表派對 126 人。

   三個桶子加起來等於總回覆筆數：
     已確認   這一場明確說會來
     待回覆   還沒回答這一場（新活動加上去之前就回覆過的舊資料也在這裡）
     無法出席 這一場明確說不來
   ★ 「沒回答」和「說不來」一定要分開：新人看到「待回覆 21」才知道
     還要去催，看到「不出席 21」則會直接放棄。
============================================================ */
const evStatsEl = document.getElementById('adEvStats');

function renderEventStats(){
  if(!evStatsEl) return;
  const rows = rsvpEvents().length > 1 ? DataStore.getEventStatsTable() : [];
  if(!rows.length){ evStatsEl.hidden = true; evStatsEl.innerHTML = ''; return; }

  const anyHeads = rows.some(r => r.event.askCount);
  const anyGuestTypes = rows.some(r => r.event.askGuestTypes);
  evStatsEl.hidden = false;
  evStatsEl.innerHTML = `
    <h3 class="ad-evstats-title">各活動出席統計</h3>
    <p class="ad-evstats-note">
      每一場各自計算。<b>待回覆</b>包含還沒回答這一場的人
      （活動是後來才加的話，先前的回覆都會落在這裡）。
    </p>
    <div class="ad-tablewrap"><table class="ad-table ad-evstats-table">
      <thead><tr>
        <th class="is-name">活動</th>
        <th class="is-num">已確認</th>
        <th class="is-num">待回覆</th>
        <th class="is-num">無法出席</th>
        ${anyHeads ? '<th class="is-num">總人數</th>' : ''}
        ${anyGuestTypes ? '<th class="is-num">大人</th><th class="is-num">小孩</th>' : ''}
      </tr></thead>
      <tbody>${rows.map(r => `
        <tr>
          <td class="is-name">
            ${escapeHtml(r.event.name)}
            <span class="ad-evstats-when">${escapeHtml(evWhenText(r.event) || '')}</span>
          </td>
          <td class="is-num">${r.yes}</td>
          <td class="is-num${r.pending ? ' is-warn' : ''}">${r.pending}</td>
          <td class="is-num">${r.no}</td>
          ${anyHeads ? `<td class="is-num">${
            r.event.askCount ? `${r.heads} 位` : '<span class="ad-td-empty">—</span>'}</td>` : ''}
          ${anyGuestTypes ? (r.event.askGuestTypes ? `
            <td class="is-num">${r.adults} 位</td>
            <td class="is-num">${r.children} 位</td>`
            : '<td class="is-num"><span class="ad-td-empty">—</span></td><td class="is-num"><span class="ad-td-empty">—</span></td>') : ''}
        </tr>`).join('')}
      </tbody>
    </table></div>`;
  refreshScrollHints(evStatsEl);
  evStatsEl.querySelectorAll('.ad-tablewrap').forEach(bindScrollHints);
}

/* ============================================================
   環狀圖：多活動時一次看一場
   ------------------------------------------------------------
   頂層欄位（attending、葷素…）講的永遠是主要活動，所以原本那五張圖
   其實只是婚宴那一場。證婚、派對的人數與飲食各自不同，要能切過去看。
   預設停在主要活動 —— 和只辦一場的站台看到的是同一份數字。
============================================================ */
const chartEvRowEl = document.getElementById('adRsvpChartEvRow');
const chartEvsEl   = document.getElementById('adRsvpChartEvs');
let chartEventId = '';

function chartEvents(){
  return rsvpEvents().length > 1 ? rsvpEventsAsked() : [];
}

/* 只有一場要回覆時，表單問的是哪一個活動（和 rsvp-form.js 的 oneEvent() 同一套）。
   它的自訂題目沒有活動卡可以掛，統計、明細與 CSV 直接接在原本那幾塊後面。
   多活動時回 null —— 那時題目各自在每一場底下。 */
function singleRsvpEvent(){
  if(rsvpEvents().length > 1) return null;
  return rsvpEventsAsked()[0] || eventAsks(weddingEvents()[0] || {});
}

function singleQuestions(){
  const ev = singleRsvpEvent();
  return ev && Array.isArray(ev.questions) ? ev.questions : [];
}

function currentChartEvent(evs){
  return evs.find(ev => ev.id === chartEventId)
      || evs.find(ev => ev.id === primaryEventId())
      || evs[0] || null;
}

function renderChartEventChips(evs, cur){
  if(!chartEvRowEl) return;
  if(!evs.length || !cur){ chartEvRowEl.hidden = true; chartEvsEl.innerHTML = ''; return; }
  chartEvRowEl.hidden = false;
  chartEvsEl.innerHTML = evs.map(ev => `<button class="ad-chip${ev.id === cur.id ? ' is-on' : ''}"
      type="button" data-chart-ev="${escapeHtml(ev.id)}"
      aria-pressed="${ev.id === cur.id ? 'true' : 'false'}">${escapeHtml(ev.name)}</button>`).join('');
}

if(chartEvsEl){
  chartEvsEl.addEventListener('click', (e)=>{
    const chip = e.target.closest('[data-chart-ev]');
    if(!chip || chip.dataset.chartEv === chartEventId) return;
    chartEventId = chip.dataset.chartEv;
    renderRsvpCharts('');
  });
}

/* 某一場的圖：出席、飲食、這一場的自訂選擇題；
   兒童座椅只問主要活動（存在頂層），喜帖喜餅是整場婚禮的事 */
function eventChartCards(ev, c, cfg){
  const e = DataStore.getEventCharts(ev);
  const isPrimary = ev.id === primaryEventId();
  return [
    { ...e.attend, title:`出席・${ev.name}`, hint:'依回覆筆數' },
    ev.askMeal ? { ...e.meal, title:'飲食', hint:'依這一場的出席人數' } : null,
    ev.askGuestTypes ? { ...e.guestTypes, title:'大人／小孩・' + ev.name,
      hint:'依出席人數' } : null,
    ...e.questions.map(x => ({ ...x, title: x.q.label,
      hint: x.q.kind === 'multi' ? '可複選・依勾選次數' : '依這一場的出席筆數' })),
    isPrimary && ev.askChildSeat ? { ...c.child, title:'兒童座椅',
      hint: c.child.seats ? `共需 ${c.child.seats} 張` : '依回覆筆數' } : null,
    cfg.askCard ? { ...c.card, title:'喜帖', hint:'整場婚禮・依回覆筆數' } : null,
    cfg.askGift ? { ...c.gift, title:'喜餅', hint:'整場婚禮・依回覆筆數' } : null,
  ].filter(Boolean);
}

function renderRsvpCharts(state){
  /* 切換活動的那一排只在真的有圖的時候出現 */
  if(state) renderChartEventChips([], null);
  /* 載入中畫 skeleton，不要先畫五個空圓環 —— 那和「真的沒人回覆」長得一模一樣 */
  if(state === 'loading'){
    rsvpChartsEl.classList.remove('ad-donuts');
    rsvpChartsEl.innerHTML = skeletonHtml(2, ['46%', '70%', '58%']);
    return;
  }
  /* 一筆都還沒進來：與其畫一排 0，不如給下一步的入口 */
  if(state === 'empty'){
    rsvpChartsEl.classList.remove('ad-donuts');
    rsvpChartsEl.innerHTML = `
      <div class="ad-donuts-empty">
        等第一份回覆進來，這裡就會出現出席、飲食、兒童座椅的分布圖
        <div class="ad-row">
          <button class="btn small ghost" id="adRsvpCopyInvite" type="button">複製邀請函連結</button>
        </div>
      </div>`;
    return;
  }

  rsvpChartsEl.classList.add('ad-donuts');
  const c = DataStore.getRsvpCharts();
  const cfg = rsvpConfig();

  const evs = chartEvents();
  const cur = currentChartEvent(evs);
  renderChartEventChips(evs, cur);
  if(cur){
    rsvpChartsEl.innerHTML = eventChartCards(cur, c, cfg).map(donutCard).join('');
    return;
  }

  /* 新人關掉的題目就不畫圖 —— 一張全是「未填」的圖沒有任何資訊，
     只會讓人以為賓客都跳過不答。
     餐點與兒童座椅看的是站台那一份（見 common.js 的 eventAsks()）：
     只有某一場沒問時圖表照畫，那一場的人只是沒有答案。 */
  const cards = [
    { ...c.attend, title:'出席',     hint:'依回覆筆數' },
    cfg.askMeal ? { ...c.meal, title:'飲食', hint:'依出席人數' } : null,
    cfg.askChildSeat ? { ...c.child, title:'兒童座椅',
      hint: c.child.seats ? `共需 ${c.child.seats} 張` : '依回覆筆數' } : null,
    cfg.askCard ? { ...c.card, title:'喜帖', hint:'依回覆筆數' } : null,
    cfg.askGift ? { ...c.gift, title:'喜餅', hint:'依回覆筆數' } : null,
  ].filter(Boolean);
  /* 自訂的選擇題各一張（簡答題不做統計，只出現在明細與 CSV） */
  const one = singleQuestions().length ? singleRsvpEvent() : null;
  if(one){
    const eventCharts = DataStore.getEventCharts(one);
    if(one.askGuestTypes){
      cards.push({ ...eventCharts.guestTypes, title:`大人／小孩・${one.name}`,
        hint:'依出席人數' });
    }
    eventCharts.questions.forEach(x => cards.push({ ...x, title: x.q.label,
      hint: x.q.kind === 'multi' ? '可複選・依勾選次數' : '依出席筆數' }));
  }
  rsvpChartsEl.innerHTML = cards.map(donutCard).join('');
}

const rsvpTotalEl = document.getElementById('adRsvpTotal');
const rsvpSubEl   = document.getElementById('adRsvpSub');
const rsvpMetaEl  = document.getElementById('adRsvpMeta');

/* 子分頁上直接寫著「回覆（12）」：這一頁最常被問的問題就是「現在幾筆了」，
   本來要先點進去、捲到清單上方才看得到。
   載入完成前不掛數字 —— 掛 0 的話和「真的還沒有人回覆」長得一樣。 */
function renderRepliesSubtabLabel(n){
  const btn = document.getElementById('adRepliesSubtab');
  if(!btn) return;
  const next = Number.isFinite(n) ? `回覆（${n}）` : '回覆';
  if(btn.textContent === next) return;
  btn.textContent = next;
  /* 文字變寬變窄會改變這一列捲不捲得動，邊緣的淡出提示要跟著重算 */
  refreshScrollHints(btn.closest('.ad-subtabs'));
}

function renderRsvps(){
  /* 載入中的畫面要和「真的沒人回覆」分得開。
     這個檢查一定要在最前面 —— 先把 0 寫上去再檢查的話，行動網路的那 1–3 秒裡
     新人看到的就是一個大大的「0」加「還沒有人回覆」，和真的沒人一模一樣。 */
  if(!loadedOnce.has('rsvps')){
    renderRepliesSubtabLabel(null);
    rsvpTotalEl.textContent = '—';
    rsvpSubEl.innerHTML = '<li class="ad-hero-item is-note">讀取中…</li>';
    rsvpMetaEl.hidden = true;
    renderRsvpCharts('loading');
    /* 桌機等一下會長出一張表，骨架就要先站成表的形狀；
       手機等一下是卡片，維持原本的兩行灰條 */
    rsvpListEl.innerHTML = isNarrow()
      ? skeletonHtml(4)
      : skeletonTableHtml(5, ['20%','14%','12%','8%','8%','18%','20%'],
          ['姓名','出席回應','分類','人數','葷','素','填表時間']);
    setPageSub('adRsvpPageSub', '讀取中…');
    rsvpFilterSumEl.hidden = true;
    return;
  }

  const total = DataStore.getRSVPCount();
  const head  = DataStore.getAttendingCount();
  const tally = DataStore.getRsvpTally();

  renderRepliesSubtabLabel(total);
  rsvpTotalEl.textContent = total;
  /* 四個數字各自佔一列（右邊）。擠成一段長句的話會換行三次，
     而且「12 位」和「5 筆」混在同一行讀不出來誰是誰 */
  rsvpSubEl.innerHTML = total
    ? [
        ['確定出席', `${head} 位`],
        ['熱情出席', `${tally.yes} 筆`],
        ['視情況而定', `${tally.maybe} 筆`],
        ['無法出席', `${tally.no} 筆`],
      ].map(([lab, val]) =>
        `<li class="ad-hero-item"><span>${lab}</span><b>${val}</b></li>`).join('')
    : '<li class="ad-hero-item is-note">還沒有人回覆</li>';

  setPageSub('adRsvpOverviewSub', total
    ? `<b>${head}</b> 位確定出席・共 <b>${total}</b> 筆回覆`
    : '還沒有人回覆');
  renderRsvpMeta(total);
  renderEventStats();
  renderRsvpCharts(total ? '' : 'empty');

  renderRsvpFilterOptions();
  const all = visibleRsvps();
  renderRsvpFilterSum(all.length, total);
  setPageSub('adRsvpPageSub', all.length === total
    ? `共 <b>${total}</b> 筆回覆`
    : `<b>${all.length}</b> 筆符合條件（全部 ${total} 筆）`);

  if(!all.length){
    rsvpListEl.innerHTML = total
      ? emptyState({
          title: '沒有符合的回覆',
          body: '把篩選條件放寬一點，或清掉搜尋關鍵字再看一次。',
        })
      : emptyState({
          title: '還沒有人回覆',
          body: '賓客在邀請函上按下送出之後，回覆就會一筆一筆出現在這裡。'
              + '現在可以先去確認表單問了哪些問題。',
          action: { label:'去看表單設定', hash:'rsvpForm' },
        });
    renderPager(rsvpListEl, rsvpPager, 0, renderRsvps);
    return;
  }

  renderPager(rsvpListEl, rsvpPager, all.length, renderRsvps);
  const list = all.slice((rsvpPager.page - 1) * rsvpPager.size, rsvpPager.page * rsvpPager.size);
  /* 手機是一位一張卡，桌機是表格 —— 16 欄的表格在 390px 上要左右滑 3–4 個螢幕，
     而「人數／葷／素」正好排在最後面 */
  rsvpListEl.innerHTML = isNarrow() ? rsvpCardsHtml(list) : rsvpTableHtml(list);
  refreshScrollHints(rsvpListEl);
  document.querySelectorAll('#adRsvpList .ad-tablewrap').forEach(bindScrollHints);
}
onNarrowChange(renderRsvps);

/* 「這是到目前為止的全部回覆」要明講，並附上最後一筆進來的時間 ——
   現場對帳時，沒有這個時間就會開始懷疑是不是卡住了 */
function renderRsvpMeta(total){
  if(!total){ rsvpMetaEl.hidden = true; return; }
  const list = DataStore.getRSVPs();
  const times = list.map(rsvpTime).filter(Boolean);
  const last = times.length ? Math.max(...times) : 0;
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const fresh = times.filter(t => t >= weekAgo).length;

  rsvpMetaEl.innerHTML =
    `統計區間：<b>全部回覆</b>`
    + (last ? `・最後更新 <b>${escapeHtml(fmtTime(last))}</b>` : '')
    + (fresh ? `<br>近 7 天新增 <b>${fresh}</b> 筆` : '');
  rsvpMetaEl.hidden = false;
}

/* ---------- 篩選彙總 ----------
   手機上出席 chips、標籤 chips、搜尋框分三排，捲下去看名單時全部離開畫面，
   很容易忘記自己還開著篩選，然後以為資料不見了。 */
const rsvpFilterSumEl  = document.getElementById('adRsvpFilterSum');
const rsvpFilterSumTxt = document.getElementById('adRsvpFilterSumText');

function renderRsvpFilterSum(shown, total){
  const bits = [];
  if(rsvpEventFilter !== 'all'){
    const ev = rsvpEvents().find(item => item.id === rsvpEventFilter);
    if(ev) bits.push(ev.name);
  }
  if(rsvpFilter !== 'all') bits.push(RSVP_LABEL[rsvpFilter]);
  if(rsvpRelationFilter !== 'all'){
    const relation = RSVP_OPTIONS.relation.find(([key]) => key === rsvpRelationFilter);
    if(relation) bits.push(relation[1]);
  }
  if(guestTagsOn() && rsvpTagFilter !== 'all'){
    bits.push(rsvpTagFilter === 'none' ? '沒有標籤' : `標籤「${guestTagName(rsvpTagFilter)}」`);
  }
  const q = rsvpFilterEl.value.trim();
  if(q) bits.push(`搜尋「${q}」`);

  if(!bits.length){ rsvpFilterSumEl.hidden = true; return; }
  rsvpFilterSumTxt.innerHTML =
    `目前顯示：${bits.map(escapeHtml).join(' ・ ')} — <b>${shown}</b> / ${total} 筆`;
  rsvpFilterSumEl.hidden = false;
}

function filterChip(label, key, selected, attr, count, disabled = false){
  return `<button class="ad-chip${key === selected ? ' is-on' : ''}" type="button"
      data-${attr}="${escapeHtml(key)}"${disabled ? ' disabled' : ''}
      aria-pressed="${key === selected ? 'true' : 'false'}">${escapeHtml(label)}${count == null ? '' : ` <small>${count}</small>`}</button>`;
}

function renderRsvpFilterOptions(){
  const allRows = DataStore.getRSVPs();
  const events = rsvpEventsAsked();
  const eventRow = document.getElementById('adRsvpEventRow');
  const eventChips = document.getElementById('adRsvpEventChips');
  eventRow.hidden = events.length <= 1;
  if(events.length > 1){
    if(rsvpEventFilter !== 'all' && !events.some(ev => ev.id === rsvpEventFilter)){
      rsvpEventFilter = 'all';
    }
    const opts = [['all', '全部活動'], ...events.map(ev => [ev.id, ev.name])];
    eventChips.innerHTML = opts.map(([key, name]) =>
      filterChip(name, key, rsvpEventFilter, 'event-filter')).join('');
  }else{
    rsvpEventFilter = 'all';
    eventChips.innerHTML = '';
  }

  const statusCounts = Object.fromEntries(['yes','maybe','no'].map(key => [key, 0]));
  allRows.forEach(r => { statusCounts[rsvpStatusForEvent(r)]++; });
  if(rsvpFilter !== 'all' && !statusCounts[rsvpFilter]) rsvpFilter = 'all';
  document.querySelectorAll('#adRsvpChips [data-filter]').forEach(chip => {
    const key = chip.dataset.filter;
    const labels = {
      all:'全部', yes:'熱情出席',
      maybe: rsvpEventFilter === 'all' ? '視情況而定' : '待回覆',
      no:'無法出席',
    };
    chip.classList.toggle('is-on', key === rsvpFilter);
    chip.setAttribute('aria-pressed', String(key === rsvpFilter));
    chip.textContent = labels[key];
    if(key !== 'all'){
      chip.disabled = statusCounts[key] === 0;
      chip.innerHTML = `${escapeHtml(chip.textContent)} <small>${statusCounts[key]}</small>`;
    }else{
      chip.disabled = false;
    }
  });

  const relationRows = rsvpCandidates({ status:true });
  const relationCounts = Object.fromEntries(RSVP_OPTIONS.relation.map(([key]) => [key, 0]));
  relationRows.forEach(r => {
    if(r.relation in relationCounts) relationCounts[r.relation]++;
  });
  const relationChips = document.getElementById('adRsvpRelationChips');
  if(rsvpRelationFilter !== 'all' && !relationCounts[rsvpRelationFilter]) rsvpRelationFilter = 'all';
  relationChips.innerHTML = filterChip('全部分類', 'all', rsvpRelationFilter, 'relation-filter')
    + RSVP_OPTIONS.relation.map(([key, label]) =>
      filterChip(label, key, rsvpRelationFilter, 'relation-filter',
        relationCounts[key], relationCounts[key] === 0)).join('');

  renderRsvpTagChips();
}

document.getElementById('adRsvpFilterClear').addEventListener('click', ()=>{
  rsvpFilter = 'all';
  rsvpEventFilter = 'all';
  rsvpRelationFilter = 'all';
  rsvpTagFilter = 'all';
  rsvpFilterEl.value = '';
  rsvpPager.page = 1;
  renderRsvps();
});

/* ============================================================
   回覆名單的表格
   ------------------------------------------------------------
   本來一筆是一張堆疊的卡片，欄位一多就要一行一行讀。
   改成表格：同一欄從上到下對得起來，才比得出「誰吃素、誰要喜餅」。
   欄位多到一定會橫向捲，所以表頭 sticky（見 admin.css）。
   關掉的題目整欄不出現 —— 一整欄的「—」沒有任何資訊。
============================================================ */
function rsvpColumns(){
  const cfg = rsvpConfig();
  return {
    tags: guestTagsOn(),
    contact: cfg.contacts.length > 0,
    card: cfg.askCard,
    gift: cfg.askGift,
    message: cfg.askMessage,
  };
}

/* 一筆回覆對某個活動的那一格。
   ★ 「—」是「還沒回答這一場」，和「✗ 不來」是兩件事 —— 不能混成一個符號 */
function evCellText(r, ev){
  const res = eventResponse(r, ev.id);
  if(!res || res.tentative) return '<span class="ad-td-empty">—</span>';
  if(!res.going) return '<span class="ad-ev-no">✗</span>';
  if(!ev.askCount) return '✓';
  if(!ev.askGuestTypes) return `✓ ${res.count}`;
  const adults = res.adultCount == null ? '未提供' : res.adultCount;
  const children = res.childCount == null ? '未提供' : res.childCount;
  return `✓ ${res.count}<br><small>大人 ${adults}・小孩 ${children}</small>`;
}

/* 空的格子畫一條短破折號，不要留成一片空白讓人以為是漏讀 */
function td(html, cls){
  const c = cls ? ` class="${cls}"` : '';
  return `<td${c}>${html || '<span class="ad-td-empty">—</span>'}</td>`;
}

function rsvpSortHeader(label, key, cls = ''){
  const active = rsvpSort.key === key;
  const direction = active ? rsvpSort.direction : '';
  const arrow = direction === 'asc' ? '↑' : direction === 'desc' ? '↓' : '↕';
  const sortText = key === 'time'
    ? (direction === 'desc' ? '由新到舊' : '由舊到新')
    : (direction === 'desc' ? '筆畫遞減' : '筆畫遞增');
  const ariaSort = !active ? 'none' : direction === 'asc' ? 'ascending' : 'descending';
  return `<th${cls ? ` class="${cls}"` : ''} aria-sort="${ariaSort}">
    <button class="ad-rsvp-sort${active ? ' is-active' : ''}" type="button"
      data-rsvp-sort="${key}" aria-label="${label}，${sortText}，點擊切換排序">
      <span>${label}</span><span class="ad-rsvp-sort-icon" aria-hidden="true">${arrow}</span>
    </button>
  </th>`;
}

function rsvpTableHtml(list){
  const col = rsvpColumns();

  /* 姓名放第一欄並且 sticky：欄位多到一定會橫向捲，
     捲到「喜餅」那一欄時還看得到現在讀的是誰 */
  /* 多活動時每個活動一欄（✓ 2／✗／—），
     「出席回應」那一欄講的仍然是主要活動，維持既有語意 */
  const allEvs = rsvpEventsAsked();
  const evCols = allEvs.length > 1 ? allEvs : [];
  const singleAgeSplit = allEvs.length <= 1 && !!(allEvs[0] && allEvs[0].askGuestTypes);
  const showTotalCount = !evCols.some(ev => ev.askCount);
  const head = [
    '<th class="is-name">姓名</th>',
    col.tags ? `<th class="is-tags">標籤<button class="ad-th-link" type="button" id="adRsvpTagSetupHead">設定標籤</button></th>` : '',
    '<th class="is-status">出席回應</th>',
    ...evCols.map(ev => `<th class="is-num is-event">${escapeHtml(ev.name)}</th>`),
    rsvpSortHeader('分類', 'relation', 'is-relation'),
    col.contact ? '<th class="is-contact">聯絡資訊</th>' : '',
    showTotalCount ? '<th class="is-num">總人數</th>' : '',
    singleAgeSplit ? '<th class="is-num">大人</th><th class="is-num">小孩</th>' : '',
    '<th class="is-num">葷</th>',
    '<th class="is-num">素</th>',
    '<th class="is-num">兒童椅</th>',
    '<th class="is-diet">飲食習慣</th>',
    col.card ? rsvpSortHeader('喜帖', 'card', 'is-option') : '',
    col.gift ? rsvpSortHeader('喜餅', 'gift', 'is-option') : '',
    col.message ? '<th class="is-wide">給新人的話</th>' : '',
    '<th class="is-wide">備註</th>',
    rsvpSortHeader('填表時間', 'time', 'is-time'),
    '<th class="is-act"></th>',
  ].filter(Boolean).join('');

  const rows = list.map(r => {
    const st = DataStore.rsvpStatus(r);
    const t = rsvpTime(r);
    const going = st === 'yes';

    const tagCell = !col.tags ? '' : `<td class="is-tags"><div class="ad-tagcell">${
      rsvpTagIds(r).map(id =>
        `<span class="ad-tag ad-tag-guest">${escapeHtml(guestTagName(id))}</span>`).join('')
    }<button class="ad-edit" type="button" data-tag-edit="${r.id}">標籤</button></div></td>`;

    const contacts = [
      r.contactPhone && `電話 ${r.contactPhone}`,
      r.contactLine && `LINE ${r.contactLine}`,
      r.contactEmail && r.contactEmail,
    ].filter(Boolean);

    /* 喜帖／喜餅：選了什麼放第一行，寄去哪裡縮小放第二行 */
    const cardBits = [];
    if(r.cardType){
      cardBits.push(rsvpLabel('card', r.cardType)
        + (r.cardType === 'paper' && r.cardDelivery
            ? `（${rsvpLabel('cardDelivery', r.cardDelivery)}）` : ''));
    }
    const cardSub = [
      r.cardEmail,
      r.cardAddress && `${r.cardZip || ''} ${r.cardAddress}`.trim(),
    ].filter(Boolean);

    const giftBits = r.giftDelivery ? [rsvpLabel('gift', r.giftDelivery)] : [];
    const giftSub = r.giftAddress ? [`${r.giftZip || ''} ${r.giftAddress}`.trim()] : [];

    const stack = (main, sub) => {
      if(!main.length && !sub.length) return '';
      return `<div class="ad-td-lines">${
        main.map(x => `<span>${escapeHtml(x)}</span>`).join('')
      }${
        sub.map(x => `<span class="ad-td-sub">${escapeHtml(x)}</span>`).join('')
      }</div>`;
    };

    return `<tr data-rsvp="${r.id}" tabindex="0" aria-label="${
      escapeHtml(`${r.name || '（沒有名字）'}的回覆，按 Enter 看完整內容`)}">
      <td class="is-name">${escapeHtml(`${r.icon || ''} ${r.name || '（沒有名字）'}`.trim())}</td>
      ${tagCell}
      <td class="is-status"><span class="ad-tag ad-tag-${st}">${RSVP_LABEL[st]}</span></td>
      ${evCols.map(ev => `<td class="is-num is-event">${evCellText(r, ev)}</td>`).join('')}
      <td class="is-relation">${escapeHtml(rsvpLabel('relation', r.relation)) || '<span class="ad-td-empty">—</span>'}</td>
      ${col.contact ? `<td class="is-contact">${stack(contacts, []) || '<span class="ad-td-empty">—</span>'}</td>` : ''}
      ${showTotalCount ? td(going ? String(Number(r.guestCount) || 1) : '', 'is-num') : ''}
      ${singleAgeSplit ? `
        ${td(going ? (Number.isInteger(r.adultCount) ? String(r.adultCount) : '未提供') : '', 'is-num')}
        ${td(going ? (Number.isInteger(r.childCount) ? String(r.childCount) : '未提供') : '', 'is-num')}` : ''}
      ${td(going ? String(Number(r.mealMeat) || 0) : '', 'is-num')}
      ${td(going ? String(Number(r.mealVeg) || 0) : '', 'is-num')}
      ${td(going && Number(r.childSeat) > 0 ? String(Number(r.childSeat)) : '', 'is-num')}
      ${td(escapeHtml(r.dietaryNote || ''), 'is-diet')}
      ${col.card ? `<td class="is-option">${stack(cardBits, cardSub) || '<span class="ad-td-empty">—</span>'}</td>` : ''}
      ${col.gift ? `<td class="is-option">${stack(giftBits, giftSub) || '<span class="ad-td-empty">—</span>'}</td>` : ''}
      ${col.message ? td(escapeHtml(r.message || ''), 'is-wide') : ''}
      ${td(escapeHtml(r.note || ''), 'is-wide')}
      <td class="ad-td-sub is-time">${t ? fmtTime(t) : '時間未知'}</td>
      <td class="is-act">${rowMenuBtn('rsvp', r.id)}</td>
    </tr>`;
  }).join('');

  return `<div class="ad-tablewrap"><table class="ad-table ad-rsvp-table">
    <thead><tr>${head}</tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

/* ============================================================
   回覆的詳細抽屜
   ------------------------------------------------------------
   表格一列有 16 欄，橫著讀完一位賓客要滑三個螢幕。整列可 click、
   從右邊滑出來，背景名單保持可見 —— 不跳頁，關掉就回到原本的位置。

   只做桌機：<900px 走的是卡片上的「展開更多」（.ad-rcard-more），
   那已經是就地展開了，再疊一層抽屜只會多一個關法。
============================================================ */
function rsvpDrawerRow(label, value, mono){
  if(value === '' || value == null) return '';
  return `<div class="ad-drawer-row"><span>${escapeHtml(label)}</span>` +
    `<b${mono ? ' style="font-variant-numeric:tabular-nums"' : ''}>${value}</b></div>`;
}

/* 只辦一場時的自訂題目作答（多活動時答案在「各活動出席」那一段裡）。
   一題都沒答就整段不出現，不要留一個只有標題的空區塊 */
function singleAnswersHtml(r){
  const qs = singleQuestions();
  if(!qs.length) return '';
  const res = eventResponse(r, singleRsvpEvent().id);
  const answers = (res && res.answers) || {};
  const rows = qs.map(q =>
    rsvpDrawerRow(q.label, escapeHtml(questionAnswerText(q, answers[q.id])))).join('');
  if(!rows) return '';
  return `<div class="ad-drawer-sec">
      <div class="ad-drawer-sec-title">自訂題目</div>
      <div class="ad-drawer-rows">${rows}</div>
    </div>`;
}

function rsvpDrawerHtml(r){
  const col = rsvpColumns();
  const st = DataStore.rsvpStatus(r);
  const going = st === 'yes';
  const t = rsvpTime(r);
  const primary = rsvpEventsAsked().find(ev => ev.id === primaryEventId());

  const contacts = [
    r.contactPhone && `電話　${r.contactPhone}`,
    r.contactLine && `LINE　${r.contactLine}`,
    r.contactEmail && `Email　${r.contactEmail}`,
  ].filter(Boolean).join('\n');

  const card = [
    r.cardType ? rsvpLabel('card', r.cardType)
      + (r.cardType === 'paper' && r.cardDelivery ? `（${rsvpLabel('cardDelivery', r.cardDelivery)}）` : '') : '',
    r.cardEmail || '',
    r.cardAddress ? `${r.cardZip || ''} ${r.cardAddress}`.trim() : '',
  ].filter(Boolean).join('\n');

  const gift = [
    r.giftDelivery ? rsvpLabel('gift', r.giftDelivery) : '',
    r.giftAddress ? `${r.giftZip || ''} ${r.giftAddress}`.trim() : '',
  ].filter(Boolean).join('\n');

  const tags = col.tags ? rsvpTagIds(r) : [];

  return `
    <div class="ad-drawer-rows">
      ${rsvpDrawerRow('出席回應', `<span class="ad-tag ad-tag-${st}">${RSVP_LABEL[st]}</span>`)}
      ${rsvpDrawerRow('分類', escapeHtml(rsvpLabel('relation', r.relation)))}
      ${going ? rsvpDrawerRow('人數', `${Number(r.guestCount) || 1} 位`, true) : ''}
      ${going && primary && primary.askGuestTypes
        ? rsvpDrawerRow('大人／小孩',
          `大人 ${Number.isInteger(r.adultCount) ? r.adultCount : '未提供'}・小孩 ${Number.isInteger(r.childCount) ? r.childCount : '未提供'}・合計 ${Number(r.guestCount) || 1} 位`, true)
        : ''}
      ${going ? rsvpDrawerRow('葷／素',
          `葷 ${Number(r.mealMeat) || 0}　素 ${Number(r.mealVeg) || 0}`, true) : ''}
      ${going && Number(r.childSeat) > 0
          ? rsvpDrawerRow('兒童椅', `${Number(r.childSeat)} 張`, true) : ''}
      ${rsvpDrawerRow('飲食習慣', escapeHtml(r.dietaryNote || ''))}
      ${col.contact ? rsvpDrawerRow('聯絡資訊', escapeHtml(contacts)) : ''}
      ${col.card ? rsvpDrawerRow('喜帖', escapeHtml(card)) : ''}
      ${col.gift ? rsvpDrawerRow('喜餅', escapeHtml(gift)) : ''}
      ${col.message ? rsvpDrawerRow('給新人的話', escapeHtml(r.message || '')) : ''}
      ${rsvpDrawerRow('其他備註', escapeHtml(r.note || ''))}
      ${rsvpDrawerRow('填表時間', t ? escapeHtml(fmtTime(t)) : '時間未知')}
    </div>
    ${singleAnswersHtml(r)}
    ${rsvpEvents().length > 1 ? `<div class="ad-drawer-sec">
      <div class="ad-drawer-sec-title">各活動出席</div>
      <div class="ad-drawer-rows">${rsvpEventsAsked().map(ev => {
        const res = eventResponse(r, ev.id);
        const ans = !res || res.tentative ? '還沒回覆'
          : (res.going ? (ev.askCount ? `會參加・${res.count} 位` : '會參加') : '無法參加');
        const extras = res && res.going ? [
          ev.askGuestTypes
            ? `大人 ${res.adultCount == null ? '未提供' : res.adultCount}・小孩 ${res.childCount == null ? '未提供' : res.childCount}・合計 ${res.count} 位`
            : '',
          ev.askMeal && res.veg ? `素食 ${res.veg} 位` : '',
          res.note ? res.note : '',
          ...ev.questions.map(q => {
            const text = questionAnswerText(q, (res.answers || {})[q.id]);
            return text ? `${q.label}：${text}` : '';
          }),
        ].filter(Boolean) : [];
        return rsvpDrawerRow(ev.name,
          escapeHtml([ans, ...extras].join('\n')));
      }).join('')}</div>
    </div>` : ''}
    ${col.tags ? `<div class="ad-drawer-sec">
      <div class="ad-drawer-sec-title">標籤</div>
      <div class="ad-drawer-tags">${
        tags.length
          ? tags.map(id => `<span class="ad-tag ad-tag-guest">${escapeHtml(guestTagName(id))}</span>`).join('')
          : '<span class="ad-td-empty">還沒有貼標籤</span>'
      }</div>
      <div class="ad-row"><button class="btn small ghost" type="button"
        data-tag-edit="${escapeHtml(r.id)}">設定標籤</button></div>
    </div>` : ''}`;
}

let drawerRsvpId = '';

function markPeekingRow(id){
  document.querySelectorAll('#adRsvpList tr.is-peeking, #adBtTableWrap tr.is-peeking')
    .forEach(tr => tr.classList.remove('is-peeking'));
  if(!id) return;
  const tr = document.querySelector(`#adRsvpList tr[data-rsvp="${CSS.escape(id)}"]`);
  if(tr) tr.classList.add('is-peeking');
}

function openRsvpDrawer(id){
  const r = DataStore.getRSVPs().find(x => x.id === id);
  if(!r) return;
  drawerRsvpId = id;
  markPeekingRow(id);
  Drawer.open({
    title: `${r.icon || ''} ${r.name || '（沒有名字）'}`.trim(),
    sub: escapeHtml(RSVP_LABEL[DataStore.rsvpStatus(r)]),
    body: rsvpDrawerHtml(r),
    onClose(){ drawerRsvpId = ''; markPeekingRow(''); },
  });
}

/* 快照回來時抽屜要跟著更新（例如剛在抽屜裡改完標籤），
   但只換內容、不重開 —— 重開會把捲動位置與焦點都丟掉 */
function refreshRsvpDrawer(){
  if(!drawerRsvpId || !Drawer.isOpen()) return;
  const r = DataStore.getRSVPs().find(x => x.id === drawerRsvpId);
  if(!r){ Drawer.close(); return; }
  Drawer.setBody(rsvpDrawerHtml(r));
}

/* ============================================================
   回覆名單的卡片（手機）
   ------------------------------------------------------------
   16 欄的表格在 390px 的手機上實寬約 1400px：要左右滑 3–4 個螢幕寬
   才看得到「人數／葷／素」，而那正是新人最常看的三欄。
   所以手機改成一位一張卡：
     第一行 姓名 ＋ 出席狀態
     第二行 N 位・葷 X／素 Y・兒童椅 Z   ← 最常看的三個數字
   其餘（聯絡、喜帖、喜餅、留言、備註、時間）收進「展開更多」。
============================================================ */
function rsvpCardsHtml(list){
  const col = rsvpColumns();
  const primary = rsvpEventsAsked().find(ev => ev.id === primaryEventId());

  return `<ul class="ad-rcards">${list.map(r => {
    const st = DataStore.rsvpStatus(r);
    const going = st === 'yes';
    const t = rsvpTime(r);

    const keyBits = going
      ? [
          `${Number(r.guestCount) || 1} 位`,
          primary && primary.askGuestTypes
            ? `大人 ${Number.isInteger(r.adultCount) ? r.adultCount : '未提供'}・小孩 ${Number.isInteger(r.childCount) ? r.childCount : '未提供'}`
            : '',
          `葷 ${Number(r.mealMeat) || 0}／素 ${Number(r.mealVeg) || 0}`,
          Number(r.childSeat) > 0 ? `兒童椅 ${Number(r.childSeat)}` : '',
        ].filter(Boolean).join('・')
      : '';

    const tags = col.tags ? rsvpTagIds(r) : [];

    const contacts = [
      r.contactPhone && `電話 ${r.contactPhone}`,
      r.contactLine && `LINE ${r.contactLine}`,
      r.contactEmail && r.contactEmail,
    ].filter(Boolean).join('\n');

    const cardText = !col.card ? '' : [
      r.cardType ? rsvpLabel('card', r.cardType)
        + (r.cardType === 'paper' && r.cardDelivery
            ? `（${rsvpLabel('cardDelivery', r.cardDelivery)}）` : '') : '',
      r.cardEmail || '',
      r.cardAddress ? `${r.cardZip || ''} ${r.cardAddress}`.trim() : '',
    ].filter(Boolean).join('\n');

    const giftText = !col.gift ? '' : [
      r.giftDelivery ? rsvpLabel('gift', r.giftDelivery) : '',
      r.giftAddress ? `${r.giftZip || ''} ${r.giftAddress}`.trim() : '',
    ].filter(Boolean).join('\n');

    const row = (name, value) => value
      ? `<div class="ad-rcard-row"><span>${name}</span><b>${escapeHtml(value)}</b></div>` : '';

    const rest = [
      rsvpEventsAsked().length > 1 ? row('各活動', rsvpEventsAsked().map(ev => {
        const res = eventResponse(r, ev.id);
        if(!res || res.tentative) return `${ev.name}：還沒回覆`;
        if(!res.going) return `${ev.name}：無法參加`;
        const split = ev.askGuestTypes
          ? `・大人 ${res.adultCount == null ? '未提供' : res.adultCount}／小孩 ${res.childCount == null ? '未提供' : res.childCount}`
          : '';
        return `${ev.name}：${res.count} 位${split}`;
      }).join('\n')) : '',
      row('分類', rsvpLabel('relation', r.relation)),
      row('聯絡', contacts),
      row('飲食習慣', r.dietaryNote || ''),
      row('喜帖', cardText),
      row('喜餅', giftText),
      col.message ? row('給新人的話', r.message || '') : '',
      row('備註', r.note || ''),
    ].filter(Boolean).join('');

    /* 三行：
         第一行  姓名 …………………… 填表時間 ＋ 出席狀態
         第二行  N 位・葷 X／素 Y
         第三行  標籤 ……………………………… ＋ 展開更多
       「展開更多」本來自己佔一整行（第二行的右邊），底下標籤又佔一行 ——
       兩行都只用掉左半邊或右半邊，卡片白白長高一截。合成同一行之後，
       沒有標籤的人那一行也還在（只剩右邊那顆按鈕），
       每張卡片的高度才一致，掃過去不會忽高忽低。 */
    return `<li class="ad-rcard" data-rsvp="${r.id}">
      <div class="ad-rcard-head">
        <span class="ad-rcard-name">${escapeHtml(`${r.icon || ''} ${r.name || '（沒有名字）'}`.trim())}</span>
        <span class="ad-rcard-time">${t ? escapeHtml(fmtTime(t)) : '時間未知'}</span>
        <span class="ad-tag ad-tag-${st}">${RSVP_LABEL[st]}</span>
      </div>
      <div class="ad-rcard-line">
        ${keyBits
          ? `<span class="ad-rcard-key">${escapeHtml(keyBits)}</span>`
          : `<span class="ad-rcard-key is-off">${escapeHtml(rsvpLabel('relation', r.relation) || '—')}</span>`}
      </div>
      <div class="ad-rcard-tags">
        ${tags.map(id =>
          `<span class="ad-tag ad-tag-guest">${escapeHtml(guestTagName(id))}</span>`).join('')}
        <button class="ad-rcard-more" type="button" data-rcard-more="${r.id}"
                aria-expanded="false"><i aria-hidden="true">＋</i>展開更多</button>
      </div>
      <div class="ad-rcard-rest" hidden>
        ${rest || '<div class="ad-rcard-row"><span>其他</span><b>沒有其他內容</b></div>'}
        <div class="ad-rcard-acts">
          ${col.tags ? `<button class="ad-edit" type="button" data-tag-edit="${r.id}">設定標籤</button>` : ''}
          <button class="ad-del" type="button" data-del-rsvp="${r.id}">刪除這一筆</button>
        </div>
      </div>
    </li>`;
  }).join('')}</ul>`;
}

/* ============================================================
   刪除一筆回覆
   ------------------------------------------------------------
   回覆本來是「誰都改不動」的紀錄（規則仍然擋 update）。
   開放刪除只為了一件事：同一個人重複送出好幾份。
   所以要連過兩關 —— 先看清楚要刪的是哪一筆，再打字確認。

   刪之前先把排桌的自動編號釘住（見 SeatingPlan.freezeCodes）：
   編號是照回覆順序算出來的，少一筆就會讓後面每個人往前挪一號，
   而新人可能已經把 B06 寫在紙本名單上了。
============================================================ */
async function deleteRsvp(id){
  const r = DataStore.getRSVPs().find(x => x.id === id);
  if(!r) return;

  const t = rsvpTime(r);
  const st = DataStore.rsvpStatus(r);
  const who = r.name || '（沒有名字）';

  const first = await confirmModal({
    title: `刪除「${who}」這一筆回覆`,
    message: `${RSVP_LABEL[st]}・${st === 'yes' ? `${Number(r.guestCount) || 1} 位・` : ''}`
           + `${t ? fmtTime(t) : '時間未知'} 送出。`
           + '刪掉之後這筆回覆就找不回來了（統計、匯出、排桌名單都會少一筆）。',
    danger: true,
    confirmText: '繼續',
  });
  if(!first) return;

  const second = await confirmModal({
    title: '再確認一次',
    message: `真的要刪掉「${who}」的這筆回覆嗎？請輸入「刪除」。`,
    danger: true,
    requirePhrase: '刪除',
    confirmText: '刪除',
  });
  if(!second) return;

  /* 排桌編號先定住，其他人的號碼才不會跟著往前挪 */
  if(window.SeatingPlan && SeatingPlan.freezeCodes){
    try{ await SeatingPlan.freezeCodes(); }
    catch(err){ console.warn('[回覆] 排桌編號沒能先定住', err); }
  }

  try{
    await DataStore.removeDoc('rsvps', id);
    /* 新人幫他掛的標籤另外存一份，一起收掉，不然會留下一筆孤兒 */
    if(guestTagsOn() && (DataStore.getRsvpTagMap()[id] || []).length){
      await DataStore.removeDoc('rsvpTags', id).catch(()=>{});
    }
    toast('已刪除這筆回覆');
  }catch(err){ writeFailed(err); }
}

/* 常駐的「刪除」改成 ⋯ row menu：
   預設狀態乾淨，滑到那一列（或鍵盤 Tab 進去）才長出操作。
   婚禮小卡、時光展、桌次名單早就是這一套，這裡只是換掉入口 —— 
   registerRowMenu／rowMenuBtn 都是現成的。 */
registerRowMenu('rsvp', (id)=>{
  const r = DataStore.getRSVPs().find(x => x.id === id);
  if(!r) return [];
  const items = [];
  if(!isNarrow()) items.push({ label:'看完整內容', run: ()=> openRsvpDrawer(id) });
  if(guestTagsOn()) items.push({ label:'設定標籤', run: ()=> openTagPick(id) });
  if(items.length) items.push('-');
  items.push({ label:'刪除這筆回覆', danger:true, run: ()=> deleteRsvp(id) });
  return items;
});

/* ============================================================
   整列可 click
   ------------------------------------------------------------
   四個必要條件，少一個就會變成「明明想做別的事，卻跳出抽屜」：

   1. 列裡本來就有互動元素（標籤欄的按鈕、動作欄的「⋯」）——
      那幾顆自己 stopPropagation，不能被整列的 handler 接走。
   2. 使用者會選取儲存格文字 —— 備註、地址、給新人的話都是長文字，
      拖曳選字之後放開會是一次 click。selection 還在就不要開。
   3. 這是「看」的動作，不是「改」的動作，所以中鍵、Ctrl/Cmd 點擊
      （使用者想開新分頁的手勢）一律不接。
   4. 手機不是表格 —— isNarrow() 時走的是卡片上的「展開更多」。
============================================================ */
function rowClickShouldOpen(e){
  if(e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if(isNarrow()) return false;
  /* 列裡的按鈕、連結、輸入框各自有自己的事要做 */
  if(e.target.closest('button, a, input, select, textarea, label')) return false;
  const sel = window.getSelection && window.getSelection();
  if(sel && !sel.isCollapsed) return false;
  return true;
}

rsvpListEl.addEventListener('click', (e)=>{
  const sort = e.target.closest('[data-rsvp-sort]');
  if(sort){
    const key = sort.dataset.rsvpSort;
    const tableWrap = rsvpListEl.querySelector('.ad-tablewrap');
    const scrollLeft = tableWrap ? tableWrap.scrollLeft : 0;
    rsvpSort = {
      key,
      direction: rsvpSort.key === key && rsvpSort.direction === 'asc' ? 'desc' : 'asc',
    };
    rsvpPager.page = 1;
    renderRsvps();
    const nextTableWrap = rsvpListEl.querySelector('.ad-tablewrap');
    if(nextTableWrap) nextTableWrap.scrollLeft = scrollLeft;
    return;
  }
  const more = e.target.closest('[data-rcard-more]');
  if(more){
    const rest = more.closest('.ad-rcard').querySelector('.ad-rcard-rest');
    const open = rest.hidden;
    rest.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    more.innerHTML = open
      ? '<i aria-hidden="true">－</i>收起來'
      : '<i aria-hidden="true">＋</i>展開更多';
    return;
  }
  const del = e.target.closest('[data-del-rsvp]');
  if(del){ deleteRsvp(del.dataset.delRsvp); return; }
  if(e.target.id === 'adRsvpTagSetupHead'){ location.hash = 'guestTags'; return; }

  const tr = e.target.closest('tr[data-rsvp]');
  if(tr && rowClickShouldOpen(e)) openRsvpDrawer(tr.dataset.rsvp);
});

/* 鍵盤：走到那一列按 Enter／空白鍵，和用滑鼠點它是同一件事 */
rsvpListEl.addEventListener('keydown', (e)=>{
  if(e.key !== 'Enter' && e.key !== ' ') return;
  const tr = e.target.closest && e.target.closest('tr[data-rsvp]');
  if(!tr || e.target !== tr) return;
  e.preventDefault();
  openRsvpDrawer(tr.dataset.rsvp);
});

document.addEventListener('data:rsvps', ()=>{
  renderRsvps();
  refreshTagCounts();
  refreshRsvpDrawer();
});
/* ---------- 搜尋框：全站同一組事件 ----------
   後台所有搜尋框都是 type="search"（見 admin.html／butler.html），
   而 type="search" 右邊那顆原生清除鈕（✕）在 Safari 只發 `search`、
   不發 `input`。少接一個，就會出現「按了 ✕、字消失了、清單卻沒變回全部」
   ——使用者會以為資料不見了。
   所以規則是：**每一個 .ad-filter 都要同時接 input 與 search**。 */
rsvpFilterEl.addEventListener('input', ()=>{ rsvpPager.page = 1; renderRsvps(); });
rsvpFilterEl.addEventListener('search', ()=>{ rsvpPager.page = 1; renderRsvps(); });

document.getElementById('adRsvpChips').addEventListener('click', (e)=>{
  const chip = e.target.closest('.ad-chip');
  if(!chip) return;
  rsvpFilter = chip.dataset.filter;
  rsvpRelationFilter = 'all';
  rsvpTagFilter = 'all';
  rsvpPager.page = 1;
  renderRsvps();
});

document.getElementById('adRsvpEventChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-event-filter]');
  if(!chip || chip.disabled) return;
  rsvpEventFilter = chip.dataset.eventFilter;
  rsvpFilter = 'all';
  rsvpRelationFilter = 'all';
  rsvpTagFilter = 'all';
  rsvpPager.page = 1;
  renderRsvps();
});

document.getElementById('adRsvpRelationChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-relation-filter]');
  if(!chip || chip.disabled) return;
  rsvpRelationFilter = chip.dataset.relationFilter;
  rsvpTagFilter = 'all';
  rsvpPager.page = 1;
  renderRsvps();
});

/* 規則拒絕讀取時（例如帳號被移出 ownerEmails）講清楚，不要留一個空名單。
   統計也一起收起來 —— 一排 0 和五個空圓圈看起來像「真的沒人回覆」，
   但實際上是讀不到，兩件事不能長得一樣。 */
/* 空狀態變成下一步的入口：把邀請函連結複製起來去發給還沒回的人 */
rsvpChartsEl.addEventListener('click', async (e)=>{
  if(!e.target.closest('#adRsvpCopyInvite')) return;
  const url = new URL(sitePath('rsvp'), location.origin).href;
  try{
    await navigator.clipboard.writeText(url);
    toast('邀請函連結已複製');
  }catch{
    toast(url, { duration: 8000 });
  }
});

document.addEventListener('data:rsvps:denied', ()=>{
  renderChartEventChips([], null);
  rsvpSubEl.innerHTML = '<li class="ad-hero-item is-note">目前讀不到回覆</li>';
  document.getElementById('adRsvpTotal').textContent = '—';
  rsvpMetaEl.hidden = true;
  rsvpChartsEl.classList.remove('ad-donuts');
  rsvpChartsEl.innerHTML = '';
  loadedOnce.add('rsvps');
  rsvpListEl.innerHTML =
    emptyState({
      title: '讀不到出席回覆',
      body: '登入狀態可能過期了，或這個 Google 帳號不在新人帳號名單裡。'
          + '先重新登入一次；還是不行的話，告訴我們要加哪一個帳號。',
      action: { label:'重新登入', relogin:true },
    });
});

/* ---------- 匯出 CSV ----------
   欄位與 scripts/export-rsvps.js 對齊，兩邊拿到的檔案格式一致 */
/* ⚠️ 欄位是動態的：rsvpColumns() 依表單設定決定標籤／聯絡資訊／
   喜帖／喜餅／留言這五欄在不在。選擇器一定要從它生成，
   寫死一組 checkbox 會讓人勾到根本沒有的欄位。 */
function rsvpCsvColumns(){
  const col = rsvpColumns();
  return [
    { key:'name',     label:'稱呼',        val:(r)=> r.name || '' },
    { key:'status',   label:'是否出席',    val:(r)=> RSVP_LABEL[DataStore.rsvpStatus(r)] },
    { key:'relation', label:'與新人關係',  val:(r)=> rsvpLabel('relation', r.relation) },
    /* 多活動：每一場一欄出席、要問人數的再加一欄人數。
       欄位定義與 scripts/export-rsvps.js 對齊，兩邊拿到的檔案格式一致。 */
    ...evCsvColumns(),
    col.tags && { key:'tags', label:'標籤',
      val:(r)=> rsvpTagIds(r).map(guestTagName).join('／') },
    col.contact && { key:'phone', label:'電話', val:(r)=> r.contactPhone || '' },
    col.contact && { key:'line',  label:'LINE',  val:(r)=> r.contactLine || '' },
    col.contact && { key:'email', label:'Email', val:(r)=> r.contactEmail || '' },
    { key:'guestCount', label:'人數', val:(r, going)=> going ? (Number(r.guestCount) || 1) : '' },
    { key:'mealMeat',   label:'葷食', val:(r, going)=> going ? (Number(r.mealMeat) || 0) : '' },
    { key:'mealVeg',    label:'素食', val:(r, going)=> going ? (Number(r.mealVeg)  || 0) : '' },
    { key:'childSeat',  label:'兒童座椅', val:(r, going)=> going ? (Number(r.childSeat) || 0) : '' },
    { key:'dietaryNote', label:'飲食習慣', val:(r)=> r.dietaryNote || '' },
    col.card && { key:'card',        label:'喜帖', val:(r)=> rsvpLabel('card', r.cardType) },
    col.card && { key:'cardDelivery', label:'喜帖領取',
      val:(r)=> r.cardType === 'paper' ? rsvpLabel('cardDelivery', r.cardDelivery) : '' },
    col.card && { key:'cardZip',     label:'喜帖郵遞區號', val:(r)=> r.cardZip || '' },
    col.card && { key:'cardAddress', label:'喜帖地址',     val:(r)=> r.cardAddress || '' },
    col.card && { key:'cardEmail',   label:'喜帖 Email',   val:(r)=> r.cardEmail || '' },
    col.gift && { key:'gift',        label:'喜餅', val:(r)=> rsvpLabel('gift', r.giftDelivery) },
    col.gift && { key:'giftZip',     label:'喜餅郵遞區號', val:(r)=> r.giftZip || '' },
    col.gift && { key:'giftAddress', label:'喜餅地址',     val:(r)=> r.giftAddress || '' },
    col.message && { key:'message', label:'給新人的話', val:(r)=> r.message || '' },
    { key:'note', label:'其他備註', val:(r)=> r.note || '' },
    { key:'time', label:'回覆時間', val:(r)=> { const t = rsvpTime(r); return t ? fmtTime(t) : ''; } },
  ].filter(Boolean);
}

/* 多活動時多出來的那幾欄。單一活動回傳空陣列 ——
   CSV 的欄位和改版前逐字相同。 */
function evCsvColumns(){
  const evs = rsvpEventsAsked();
  /* 只有一場：只多出自訂題目那幾欄（沒有自訂題目就和改版前逐字相同） */
  if(evs.length <= 1){
    const one = singleRsvpEvent();
    const splitColumns = one && one.askGuestTypes ? [
      { key:`ev_${one.id}_adult`, label:`${one.name}・大人`, val:(r)=>{
        const res = eventResponse(r, one.id);
        return res && res.going ? (res.adultCount == null ? '未提供' : res.adultCount) : '';
      } },
      { key:`ev_${one.id}_child`, label:`${one.name}・小孩`, val:(r)=>{
        const res = eventResponse(r, one.id);
        return res && res.going ? (res.childCount == null ? '未提供' : res.childCount) : '';
      } },
    ] : [];
    return [...splitColumns, ...singleQuestions().map(q => ({ key:`q_${q.id}`, label:q.label, val:(r)=>{
      const res = eventResponse(r, one.id);
      return questionAnswerText(q, res && res.answers ? res.answers[q.id] : '');
    } }))];
  }
  const out = [];
  evs.forEach(ev => {
    out.push({ key:`ev_${ev.id}`, label:`${ev.name}・出席`, val:(r)=>{
      const res = eventResponse(r, ev.id);
      if(!res || res.tentative) return '還沒回覆';
      return res.going ? '會參加' : '無法參加';
    } });
    if(ev.askCount){
      out.push({ key:`ev_${ev.id}_n`, label:`${ev.name}・人數`, val:(r)=>{
        const res = eventResponse(r, ev.id);
        return res && res.going && !res.tentative ? res.count : '';
      } });
    }
    if(ev.askGuestTypes){
      out.push(
        { key:`ev_${ev.id}_adult`, label:`${ev.name}・大人`, val:(r)=>{
          const res = eventResponse(r, ev.id);
          return res && res.going && !res.tentative
            ? (res.adultCount == null ? '未提供' : res.adultCount) : '';
        } },
        { key:`ev_${ev.id}_child`, label:`${ev.name}・小孩`, val:(r)=>{
          const res = eventResponse(r, ev.id);
          return res && res.going && !res.tentative
            ? (res.childCount == null ? '未提供' : res.childCount) : '';
        } },
      );
    }
    if(ev.askMeal){
      out.push({ key:`ev_${ev.id}_veg`, label:`${ev.name}・素食`, val:(r)=>{
        const res = eventResponse(r, ev.id);
        return res && res.going && !res.tentative ? res.veg : '';
      } });
    }
    /* 選擇題才進 CSV 的固定欄位；簡答題也帶，只是不做統計。
       多選題一格裡會有好幾個答案，用「、」串起來（見 questionAnswerText） */
    ev.questions.forEach(q => {
      out.push({ key:`ev_${ev.id}_${q.id}`, label:`${ev.name}・${q.label}`, val:(r)=>{
        const res = eventResponse(r, ev.id);
        return questionAnswerText(q, res && res.answers ? res.answers[q.id] : '');
      } });
    });
  });
  return out;
}

document.getElementById('adRsvpExport').addEventListener('click', async ()=>{
  const rows = visibleRsvps();
  if(!rows.length){ toast('目前沒有可以匯出的回覆', true); return; }

  const columns = rsvpCsvColumns();
  const keys = await pickCsvColumns({
    name: 'rsvp',
    note: `這次會匯出 ${rows.length} 筆回覆，要帶上哪幾欄？`,
    columns,
  });
  if(!keys) return;

  const keep = columns.filter(c => keys.includes(c.key));
  /* 欄位與 scripts/export-rsvps.js 對齊，兩邊拿到的檔案格式一致 */
  downloadCsv(
    'rsvps',
    keep.map(c => c.label),
    rows.map(r => {
      const going = DataStore.rsvpStatus(r) === 'yes';
      return keep.map(c => c.val(r, going));
    }),
  );
  toast(`已匯出 ${rows.length} 筆回覆・${keep.length} 欄`);
});

/* ============================================================
   0b. 表單設定：活動場次
   ------------------------------------------------------------
   題目分成兩種，這一頁的資訊架構就是照這兩種排的：

     只屬於某一場   events[].ask*／events[].questions   → 活動卡上
     不分活動       sites.rsvpAsk*（喜帖、喜餅、備註…）  → ②③④ 那幾組

   ★ 一張卡只管一場，沒有第二層總開關
     「基本問題」的勾選框直接畫在卡上：勾了這一場就問，沒勾這一場就不問。
     不另外做一層「所有場次」的開關 —— 那要新人先分辨
     「我改的是全部還是只有這一場」，而那正是改版要解決的問題本身。

   ★ 那站台層的 rsvpAsk* 還在做什麼
     站台還沒有 events[] 時（只辦一場婚宴、從沒按過「儲存」的新人），
     活動卡是合成出來的，四題的開關沒有地方存 —— 那就存回站台文件。
     所以 setActAsk() 寫的是「存得下的那一份」，而 eventAsks() 把兩份疊起來
     算出效果值（全域關了，個別場次開不回來）。畫面上永遠只有一個勾選框。

   ★ 存的時候一律讀「資料庫現在的 events」而不是畫面上的快照 ——
     新人可能剛在「婚禮資訊」的婚禮流程那一段改過活動，用快照會把那邊的改動蓋掉。
============================================================ */

/* [欄位, 名稱, 說明]。順序＝賓客在活動卡上看到的順序。 */
const EV_ASK_ROWS = [
  ['askCount',     '出席人數',     '包含你，共幾位出席？'],
  ['askMeal',      '餐點分配',     '葷食／素食各幾位'],
  ['askChildSeat', '兒童座椅',     '需要幾張'],
  ['askDiet',      '飲食習慣補充', '簡答題，不吃牛、海鮮過敏、孕婦餐…'],
];

/* events[].askCount → sites.rsvpAskCount（站台那一份的欄位名） */
function globalAskField(key){
  return `rsvp${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

const actListEl = document.getElementById('adActList');

/* 這個活動的設定存得進 events[] 嗎 ——
   合成出來的那一個（站台還沒有 events）存不進去，它代表「這場婚禮」本身 */
function actSaved(ev){
  return !!ev && ev.id !== MAIN_EVENT_ID;
}

function siteEventRows(){
  return Array.isArray(siteData().events) ? siteData().events : [];
}

/* 整份 events 要寫進 sites 的 patch。
   主要活動的地點一起鏡像回站台文件：分享縮圖（build-og）與大廳的既有欄位
   讀的還是那一份，不鏡像回去的話兩邊會對不起來。 */
function eventsPatch(rows){
  const out = { events: rows };
  const primary = rows.find(e => e && e.type === 'reception')
               || rows.find(e => e && e.requiresRsvp) || rows[0];
  if(primary){
    out.venueName    = String(primary.venueName || '');
    out.venueAddress = String(primary.address || '');
    out.venueMapUrl  = String(primary.mapUrl || '');
  }
  return out;
}

/* 只改某一個活動的幾個欄位，其餘原封不動帶回去。
   回傳要寫進 sites 的 patch，找不到那個活動就回 null */
function eventPatchFields(id, patch){
  const rows = siteEventRows().map(ev => (ev && ev.id === id ? { ...ev, ...patch } : ev));
  if(!rows.some(ev => ev && ev.id === id)) return null;
  return eventsPatch(rows);
}

/* 自訂題目要寫去哪：有 events[] 的寫進那一個活動；
   合成出來的那一個（只辦一場、站台還沒有 events）存回站台文件的 rsvpQuestions
   —— 和基本問題的 rsvpAsk* 同一個道理（見 common.js 的 mainEventFromSite()） */
function questionsPatch(evId, questions){
  if(evId === MAIN_EVENT_ID) return { rsvpQuestions: questions };
  return eventPatchFields(evId, { questions });
}

/* ---------- 這一頁的重畫入口 ----------
   活動卡、預覽膠囊、條件顯示全部跟著同一份資料走，
   所以永遠一起重畫 —— 只更新一半才是畫面和資料說不一樣話的來源。 */
function renderFormSettings(){
  renderActCards();
  renderFormPreviews();
  syncRsvpFormReveals();
}

/* ---------- 活動卡 ---------- */

/* 卡上那一行時間：09/09（三）12:00–15:00。
   evWhenText() 是收合清單用的短版，這裡要完整一點（含星期與結束時間） */
function actWhenText(ev){
  if(!ev || !ev.date) return ev && ev.startTime ? ev.startTime : '';
  const w = eventWhen(ev);
  const md = w.md + (w.wdTw ? `（${w.wdTw}）` : '');
  return [md, w.range].filter(Boolean).join(' ');
}

function actAskRowsHtml(ev){
  const cfg = rsvpConfig();
  return `
    <div class="ad-askrow">
      <label class="ad-check is-fixed">
        <input type="checkbox" checked disabled>
        <span>能來參加嗎？<small>必填</small></span></label>
    </div>
    ${EV_ASK_ROWS.map(([key, label, note]) => {
      /* 勾選框代表「這一場要不要問」：效果值是站台層與這個活動疊起來的
         結果（見 common.js 的 eventAsks()），所以勾選框也照效果值畫 */
      const on = ev[key] !== false && cfg[key] !== false;
      return `
      <div class="ad-askrow" data-askrow="${key}">
        <label class="ad-check">
          <input type="checkbox" data-act-ask="${key}"${on ? ' checked' : ''}>
          <span>${escapeHtml(label)}<small>${escapeHtml(note)}</small></span></label>
      </div>`;
    }).join('')}`;
}

/* 一題自訂題目長什麼樣（一列，不是卡片 —— 見 UI-SPEC 3.10 的判準） */
function actQuestionRowHtml(ev, q){
  const opts = Array.isArray(q.opts) ? q.opts : [];
  const sub = questionNeedsOpts(q.kind)
    ? `${opts.length} 個選項：${opts.map(o => o.label).join('／')}`
    : (q.hint ? `提示：${q.hint}` : '賓客自己打字');
  return `
    <div class="ad-qrow" data-id="${escapeHtml(q.id)}">
      <button class="ad-drag-handle" type="button" aria-label="拖曳調整順序">⠿</button>
      <div class="ad-item-main">
        <span class="ad-item-title">${escapeHtml(q.label)}</span>
        <span class="ad-tag">${escapeHtml(QUESTION_KIND_LABEL[q.kind] || '單選')}</span>
        <span class="ad-item-sub">${escapeHtml(sub)}</span>
      </div>
      <div class="ad-item-actions">
        <button class="ad-edit ad-edit-inline" type="button"
                data-q-edit="${escapeHtml(q.id)}">編輯</button>
        <button class="ad-del ad-del-inline" type="button"
                data-q-del="${escapeHtml(q.id)}">刪除</button>
        ${rowMenuBtn('evq', `${ev.id}|${q.id}`)}
      </div>
    </div>`;
}

function actQuestionsHtml(ev){
  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  return `
 <div class="ad-sub-sec-title">自訂問題<small>最多 ${EVENT_QUESTION_MAX} 題，都是選填。</small></div>

    <div class="ad-sub-sec">

      <div class="ad-qlist" data-qlist="${escapeHtml(ev.id)}">${
        qs.map(q => actQuestionRowHtml(ev, q)).join('')
        || `<div class="ad-qrow-empty">${weddingEvents().length > 1
              ? '還沒有只問這一場的題目' : '還沒有自訂題目'}</div>`}</div>
      <div class="ad-row">
        ${qs.length < EVENT_QUESTION_MAX
          ? `<button class="btn small ghost" type="button"
                     data-q-add="${escapeHtml(ev.id)}">＋ 增加自訂題目</button>`
          : `<span class="ad-hint">已經到 ${EVENT_QUESTION_MAX} 題的上限了</span>`}
      </div>
    </div>`;
}

function actCardHtml(ev){
  const saved = actSaved(ev);
  const kind  = (EVENT_TYPES[ev.type] || {}).name || '自訂';
  const rsvp  = ev.requiresRsvp === true;
  return `
  <article class="ad-actcard${rsvp ? '' : ' is-off'}" data-act="${escapeHtml(ev.id)}">
    <!-- 「要不要回覆」排在最前面：它決定下面那些題目會不會存在 -->
    <div class="ad-actcard-head">
      <label class="ad-check ad-actcard-rsvp${saved ? '' : ' is-fixed'}">
        <input type="checkbox" data-act-rsvp${rsvp ? ' checked' : ''}${
          saved ? '' : ' disabled'}>
        <span>需要賓客回覆</span></label>
      <div class="ad-actcard-id">
        <span class="ad-actcard-name">${escapeHtml(ev.name || '（沒有名稱）')}</span>
        ${kind && kind !== ev.name ? `<span class="ad-badge">${escapeHtml(kind)}</span>` : ''}
        ${ev.id === primaryEventId()
          ? '<span class="ad-badge is-on">主要活動</span>' : ''}
      </div>
      <div class="ad-actcard-meta">
        <span class="ad-actcard-when">${escapeHtml(actWhenText(ev) || '時間未定')}</span>
      </div>
      <button class="btn small ghost" type="button" data-act-edit>編輯活動資訊</button>
    </div>

    ${rsvp ? `<div class="ad-actcard-body">
      <div class="ad-asklist">${actAskRowsHtml(ev)}</div>
      ${actQuestionsHtml(ev)}
    </div>`
    : `<p class="ad-actcard-note">
        這個行程<b>不會出現在出席表單</b>裡，賓客只會在首頁上看到它的時間與地點。</p>`}
  </article>`;
}

function renderActCards(){
  if(!actListEl) return;
  const evs = weddingEvents();

  const note = document.getElementById('adFormActNote');
  if(note){
    note.innerHTML = evs.length > 1
      ? `這場婚禮有 <b>${evs.length}</b> 個行程`
      : '行程的時間、地點與要問的題目都在這張卡上。'
        + '<b>時間與地點一改，賓客首頁會一起更新。</b>';
  }

  actListEl.innerHTML = evs.map(ev => actCardHtml(ev)).join('');

  /* 每一張卡上的題目清單各自接一份拖曳排序。
     卡片是整塊重畫的，所以這裡也要重新接 —— 舊的節點連同監聽一起被丟掉。 */
  actListEl.querySelectorAll('[data-qlist]').forEach(box => {
    const evId = box.dataset.qlist;
    setupDragSort(box, '.ad-qrow', (order)=> saveQuestionOrder(evId, order));
  });
}

/* ---------- 基本問題的開關 ----------
   一張卡只管一場，所以寫的就是「這一場」那一份（events[].askX）。
   站台還沒有 events[] 時（合成出來的那張卡）沒有地方存，寫回站台文件。

   ★ 開回來的時候，順手把站台層那一份也打開：
     兩份疊起來才是效果值（見 eventAsks()），站台層留著 false
     會讓勾選框說的和賓客看到的不一樣。 */
async function setActAsk(ev, key, on){
  await runSave(null, async ()=>{
    const patch = {};
    if(actSaved(ev)){
      const rows = eventPatchFields(ev.id, { [key]: on });
      if(!rows){ toast('這個活動已經不在了，重新整理看看', true); return; }
      Object.assign(patch, rows);
      /* 站台層預設就是開著，只有「以前被關掉過」才需要補回來 */
      if(on && rsvpConfig()[key] === false) patch[globalAskField(key)] = true;
    }else{
      patch[globalAskField(key)] = on;
    }
    await DataStore.saveSiteFields(patch);
    renderFormSettings();
    toast(on ? `「${ev.name}」會問這一題了（這一區不用按下面的儲存）`
             : `「${ev.name}」不問這一題了（這一區不用按下面的儲存）`);
  });
}

if(actListEl){
  actListEl.addEventListener('change', async (e)=>{
    const card = e.target.closest('[data-act]');
    if(!card) return;
    const ev = weddingEvents().find(x => x.id === card.dataset.act);
    if(!ev) return;

    /* 要不要請賓客回覆 */
    const rsvpBox = e.target.closest('[data-act-rsvp]');
    if(rsvpBox){
      if(!actSaved(ev)) return;
      const on = rsvpBox.checked;
      rsvpBox.disabled = true;
      await runSave(null, async ()=>{
        const patch = eventPatchFields(ev.id, { requiresRsvp: on });
        if(!patch){ toast('這個活動已經不在了，重新整理看看', true); return; }
        await DataStore.saveSiteFields(patch);
        renderFormSettings();
        toast(on ? `「${ev.name}」會出現在出席表單裡了`
                 : `「${ev.name}」不會再出現在出席表單裡`);
      });
      rsvpBox.disabled = false;
      return;
    }

    const askBox = e.target.closest('[data-act-ask]');
    if(askBox){
      askBox.disabled = true;
      await setActAsk(ev, askBox.dataset.actAsk, askBox.checked);
      askBox.disabled = false;
    }
  });

  actListEl.addEventListener('click', async (e)=>{
    const card = e.target.closest('[data-act]');

    /* 「＋ 增加自訂題目」帶的是活動 id，不必靠卡片推 */
    const add = e.target.closest('[data-q-add]');
    if(add){ openEvqModal(add.dataset.qAdd, ''); return; }

    if(!card) return;
    const ev = weddingEvents().find(x => x.id === card.dataset.act);
    if(!ev) return;

    if(e.target.closest('[data-act-edit]')){ openActModal(ev.id); return; }

    const edit = e.target.closest('[data-q-edit]');
    if(edit){ openEvqModal(ev.id, edit.dataset.qEdit); return; }

    const del = e.target.closest('[data-q-del]');
    if(del){ await deleteQuestion(ev.id, del.dataset.qDel); }
  });
}

/* 觸控裝置上「編輯／刪除」是收在「⋮」裡的（見 admin.css 的 hover:none），
   排序也只有這裡按得動 —— 拖曳在觸控上可以用，但把第三題拖到第一位仍然難按 */
registerRowMenu('evq', (raw)=>{
  const [evId, qId] = String(raw).split('|');
  const ev = weddingEvents().find(x => x.id === evId);
  if(!ev) return [];
  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  return [
    ...reorderMenuItems(qs, qId, (next)=> saveQuestionOrder(evId, next)),
    '-',
    { label:'編輯這一題', run: ()=> openEvqModal(evId, qId) },
    { label:'刪除這一題', danger:true, run: ()=> deleteQuestion(evId, qId) },
  ];
});

async function saveQuestionOrder(evId, order){
  const ev = weddingEvents().find(x => x.id === evId);
  if(!ev) return;
  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  const next = order.map(id => qs.find(q => q.id === id)).filter(Boolean);
  /* 順序沒變也要重畫一次：拖曳把 DOM 動過了，要回到資料的順序 */
  if(next.length !== qs.length || next.every((q, i) => q.id === qs[i].id)){
    renderFormSettings();
    return;
  }
  await runSave(null, async ()=>{
    const patch = questionsPatch(evId, next);
    if(!patch){ toast('這個活動已經不在了，重新整理看看', true); return; }
    await DataStore.saveSiteFields(patch);
    renderFormSettings();
    toast('題目順序已更新');
  });
}

async function deleteQuestion(evId, qId){
  const ev = weddingEvents().find(x => x.id === evId);
  if(!ev) return;
  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  const q = qs.find(x => x.id === qId);
  if(!q) return;

  const ok = await confirmModal({
    title: `刪除「${q.label}」`,
    message: '賓客不會再看到這一題。已經送出的回覆仍然保留，'
           + '只是這一題不會再出現在名單與匯出的 CSV 裡。',
    danger: true,
    confirmText: '刪除',
  });
  if(!ok) return;

  await runSave(null, async ()=>{
    const patch = questionsPatch(evId, qs.filter(x => x.id !== qId));
    if(!patch){ toast('這個活動已經不在了，重新整理看看', true); return; }
    await DataStore.saveSiteFields(patch);
    renderFormSettings();
    toast('題目已刪除');
  });
}

/* ============================================================
   0b-2. 活動資訊彈窗
   ------------------------------------------------------------
   為什麼是彈窗：新人改的是「這張卡上的那幾欄」。跳到另一個分頁再回來
   找剛剛那張卡，是改版前最大的操作成本（設定頁 → 子頁 → 再回設定頁）。

   合成出來的那一個活動（站台還沒有 events）走的是另一條路：
   它就是「這場婚禮」本身，所以寫回站台文件的 venueName／venueAddress／
   venueMapUrl 與 eventDate 的「幾點開始」—— 和「婚禮資訊」那一頁同一份欄位。
   日期本身仍然只有我們改得動（見 firestore.rules 的說明）。
============================================================ */
const actModalMask = document.getElementById('adActModalMask');
const af = {
  form:  document.getElementById('adActForm'),
  id:    document.getElementById('adActId'),
  type:  document.getElementById('adActType'),
  name:  document.getElementById('adActName'),
  date:  document.getElementById('adActDate'),
  start: document.getElementById('adActStart'),
  end:   document.getElementById('adActEnd'),
  venue: document.getElementById('adActVenue'),
  addr:  document.getElementById('adActAddr'),
  map:   document.getElementById('adActMap'),
  desc:  document.getElementById('adActDesc'),
  rsvp:  document.getElementById('adActRsvp'),
};
const closeActModal = actModalMask
  ? registerFormModal(actModalMask, ()=>{ actModalMask.hidden = true; })
  : ()=>{};

/* 換活動種類時要不要跟著換名稱，得知道「換之前是什麼」 */
let actTypeBefore = '';

function openActModal(id){
  if(!actModalMask) return;
  const ev = weddingEvents().find(x => x.id === id);
  if(!ev){ toast('這個活動已經不在了，重新整理看看', true); return; }
  const saved = actSaved(ev);

  af.id.value = ev.id;
  af.type.innerHTML = Object.entries(EVENT_TYPES).map(([key, def]) =>
    `<option value="${key}">${escapeHtml(def.name || '自訂')}</option>`).join('');
  af.type.value = ev.type;
  actTypeBefore = ev.type;
  af.name.value  = ev.name || '';
  af.date.value  = ev.date || '';
  af.start.value = ev.startTime || '';
  af.end.value   = ev.endTime || '';
  af.venue.value = ev.venueName || '';
  af.addr.value  = ev.address || '';
  af.map.value   = ev.mapUrl || '';
  af.desc.value  = ev.desc || '';
  af.rsvp.checked = ev.requiresRsvp === true;

  /* 存不進 events[] 的那一個活動：型別、名稱、結束時間、說明都沒有地方存，
     「需要賓客回覆」也不是它的開關（整站的回覆開關是 rsvpEnabled，我們設定） */
  document.getElementById('adActWhatBox').hidden = !saved;
  document.getElementById('adActEndBox').hidden  = !saved;
  document.getElementById('adActDescBox').hidden = !saved;
  af.date.readOnly = !saved;
  af.date.classList.toggle('is-locked', !saved);
  document.getElementById('adActDateNote').hidden = saved;
  af.rsvp.disabled = !saved;
  document.getElementById('adActRsvpRow').classList.toggle('is-fixed', !saved);
  /* 刪除：只有「存得進 events[] 而且不只一個」的活動刪得掉 —— 至少要留一場 */
  const del = document.getElementById('adActDelete');
  if(del) del.hidden = !saved || weddingEvents().length <= 1;
  document.getElementById('adActModalTitle').textContent = `「${ev.name}」的時間與地點`;
  document.getElementById('adActHint').innerHTML = saved
    ? '存好之後，<b>賓客首頁</b>上的活動會一起更新。'
    : '存好之後，<b>賓客首頁</b>上的活動會一起更新。'
      + '日期要透過我們才改得動。';

  actModalMask.hidden = false;
  af.venue.focus({ preventScroll:true });
}

/* 換種類時，名稱與「需要賓客回覆」跟著帶預設 ——
   但新人自己打過的名字不能被蓋掉（只有還是上一個種類的預設值才換）。
   文訂、迎娶那幾種預設就是不用回覆，換過去就該自己關起來。 */
af.type?.addEventListener('change', ()=>{
  const before = EVENT_TYPES[actTypeBefore] || EVENT_TYPES.custom;
  const after  = EVENT_TYPES[af.type.value] || EVENT_TYPES.custom;
  const name = af.name.value.trim();
  if(!name || name === before.name) af.name.value = after.name || '';
  if(!af.rsvp.disabled) af.rsvp.checked = after.requiresRsvp === true;
  actTypeBefore = af.type.value;
});

document.getElementById('adActCancel')?.addEventListener('click', ()=> closeActModal());

document.getElementById('adActDelete')?.addEventListener('click', async ()=>{
  const id = af.id.value;
  if(!id) return;
  /* 確認窗自己會問一次（含「已經有幾筆回覆」），真的刪掉了才關這一個 */
  if(await deleteEvent(id)) closeActModal();
});

af.form?.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const ev = weddingEvents().find(x => x.id === af.id.value);
  if(!ev){ toast('這個活動已經不在了，重新整理看看', true); return; }
  const saved = actSaved(ev);

  const type  = EVENT_TYPE_KEYS.includes(af.type.value) ? af.type.value : ev.type;
  const name  = af.name.value.trim().slice(0, EVENT_NAME_MAX)
             || (EVENT_TYPES[type] || {}).name || '';
  const venue = af.venue.value.trim().slice(0, 80);
  const addr  = af.addr.value.trim().slice(0, 200);
  const map   = af.map.value.trim().slice(0, 500);

  if(saved && !name){ toast('活動還沒填名稱', true); return; }
  if(map && !/^https?:\/\//i.test(map)){
    toast('地圖連結要以 https:// 開頭', true);
    return;
  }

  const btn = af.form.querySelector('button[type="submit"]');
  await runSave(btn, async ()=>{
    if(saved){
      const before = EVENT_TYPES[ev.type] || EVENT_TYPES.custom;
      const after  = EVENT_TYPES[type] || EVENT_TYPES.custom;
      const patch = eventPatchFields(ev.id, {
        type, name,
        /* 英文 kicker 是新人沒在管的那一欄：只有還留著舊型別的預設值時才跟著換 */
        nameEn: (!ev.nameEn || ev.nameEn === before.nameEn)
          ? after.nameEn : ev.nameEn,
        date:      af.date.value || '',
        startTime: af.start.value || '',
        endTime:   af.end.value || '',
        venueName: venue,
        address:   addr,
        mapUrl:    map,
        desc:      af.desc.value.trim().slice(0, 300),
        requiresRsvp: af.rsvp.checked,
      });
      if(!patch){ toast('這個活動已經不在了，重新整理看看', true); return; }
      await DataStore.saveSiteFields(patch);
    }else{
      /* 合成出來的那一個：寫回站台文件本身的幾欄 */
      const patch = { venueName: venue, venueAddress: addr, venueMapUrl: map };
      const d = siteData();
      const at = toJsDate(d.eventDate);
      if(at && af.start.value){
        const tz = d.timezone || 'Asia/Taipei';
        const dp = {};
        new Intl.DateTimeFormat('en-CA', {
          timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit',
        }).formatToParts(at).forEach(x => { dp[x.type] = x.value; });
        const [hh, mm] = af.start.value.split(':').map(Number);
        patch.eventDate = zonedTimeToDate(+dp.year, +dp.month, +dp.day, hh, mm, tz);
      }
      await DataStore.saveSiteFields(patch);
    }

    closeActModal();
    /* 這幾個地方讀的是同一份資料，存完一起重畫：
       婚禮資訊的婚禮流程那一段、表單設定的活動卡、表單上方的資訊列 */
    renderEventViews();
    toast('活動資訊已更新，用到這個時間地點的頁面都會一起調整');
  });
});

/* ============================================================
   0b-3. 本場次專屬問題的彈窗（新增／編輯共用）
   ------------------------------------------------------------
   題型用 Radio Group：三個選項只能選一個，而且選了哪一個會決定
   下面要不要出現「選項」那一段（Conditional Reveal）——
   一開始就把選項欄位全部攤開，等於要新人先看懂三種題型的差別。

   選項存的是 id 不是文字：新人日後改選項的字，已送出的作答還對得回來
   （和賓客標籤同一個理由）。
============================================================ */
const evqMask = document.getElementById('adEvqModalMask');
const evqForm = document.getElementById('adEvqForm');
const closeEvqModal = evqMask
  ? registerFormModal(evqMask, ()=>{ evqMask.hidden = true; })
  : ()=>{};
let evqOpts = [];      /* 彈窗裡的選項草稿：[{ id, label }] */

function evqKindValue(){
  const el = document.querySelector('#adEvqKind input:checked');
  return el ? el.value : 'choice';
}

function renderEvqOpts(){
  const box = document.getElementById('adEvqOpts');
  if(!box) return;
  box.innerHTML = evqOpts.map((o, i) => `
    <div class="ad-evq-opt" data-opt="${i}">
      <input class="ad-input" type="text" maxlength="20" data-opt-label
             value="${escapeHtml(o.label)}" placeholder="選項 ${i + 1}"
             aria-label="選項 ${i + 1}">
      <button class="ad-del" type="button" data-opt-del
              aria-label="刪除選項 ${i + 1}">✕</button>
    </div>`).join('');
  document.getElementById('adEvqOptCount').textContent =
    `${evqOpts.length} / ${EVENT_OPT_MAX} 個選項`;
  document.getElementById('adEvqOptAdd').disabled = evqOpts.length >= EVENT_OPT_MAX;
}

/* 題型決定下面出現什麼（Conditional Reveal） */
function syncEvqKind(){
  const kind = evqKindValue();
  const needOpts = questionNeedsOpts(kind);
  document.getElementById('adEvqOptsBox').hidden = !needOpts;
  document.getElementById('adEvqHintBox').hidden = kind !== 'text';
  if(needOpts && evqOpts.length < 2){
    while(evqOpts.length < 2) evqOpts.push({ id:`o${evqOpts.length + 1}`, label:'' });
  }
  if(needOpts) renderEvqOpts();
  document.getElementById('adEvqModalNote').textContent = kind === 'text'
    ? '簡答題不做統計，答案只出現在回覆明細與匯出的 CSV。'
    : (kind === 'multi' ? '多選題：賓客可以同時選好幾個選項。'
                        : '單選題：賓客只能選一個，再點一次可以取消。');
}

function openEvqModal(evId, qId){
  if(!evqMask) return;
  const ev = weddingEvents().find(x => x.id === evId);
  if(!ev) return;
  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  const q = qs.find(x => x.id === qId) || null;
  if(!q && qs.length >= EVENT_QUESTION_MAX){
    toast(`一個活動最多 ${EVENT_QUESTION_MAX} 題`, true);
    return;
  }

  document.getElementById('adEvqEvId').value = evId;
  document.getElementById('adEvqId').value = q ? q.id : '';
  document.getElementById('adEvqModalTitle').textContent =
    q ? `編輯「${q.label}」` : `在「${ev.name}」新增題目`;
  document.getElementById('adEvqLabel').value = q ? q.label : '';
  document.getElementById('adEvqHint').value = q ? (q.hint || '') : '';
  const kind = q ? q.kind : 'choice';
  document.querySelectorAll('#adEvqKind input').forEach(el => {
    el.checked = el.value === kind;
  });
  evqOpts = (q && Array.isArray(q.opts) ? q.opts : []).map(o => ({ ...o }));
  syncEvqKind();

  evqMask.hidden = false;
  document.getElementById('adEvqLabel').focus({ preventScroll:true });
}

document.getElementById('adEvqKind')?.addEventListener('change', syncEvqKind);
document.getElementById('adEvqCancel')?.addEventListener('click', ()=> closeEvqModal());

document.getElementById('adEvqOptAdd')?.addEventListener('click', ()=>{
  if(evqOpts.length >= EVENT_OPT_MAX) return;
  evqOpts.push({ id:`o${evqOpts.length + 1}`, label:'' });
  renderEvqOpts();
  const last = document.querySelector('#adEvqOpts .ad-evq-opt:last-child [data-opt-label]');
  if(last) last.focus({ preventScroll:true });
});

document.getElementById('adEvqOpts')?.addEventListener('input', (e)=>{
  const el = e.target.closest('[data-opt-label]');
  if(!el) return;
  const i = Number(el.closest('[data-opt]').dataset.opt);
  if(evqOpts[i]) evqOpts[i].label = el.value;
});

document.getElementById('adEvqOpts')?.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-opt-del]');
  if(!btn) return;
  if(evqOpts.length <= 1){ toast('選擇題至少要有一個選項', true); return; }
  evqOpts.splice(Number(btn.closest('[data-opt]').dataset.opt), 1);
  renderEvqOpts();
});

/* 選項存的是 id 不是文字 —— 新人日後改選項的字，已送出的作答還對得回來
   （和賓客標籤同一個理由）。id 從第一次輸入的文字推導，推不出來就給流水號。 */
function newOptId(label, used){
  const base = String(label || '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
  let id = base || `o${used.size + 1}`;
  let n = 2;
  while(used.has(id)){ id = `${base || 'o'}_${n++}`; }
  used.add(id);
  return id;
}

evqForm?.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const evId = document.getElementById('adEvqEvId').value;
  const qId  = document.getElementById('adEvqId').value;
  const ev = weddingEvents().find(x => x.id === evId);
  if(!ev){ toast('這個活動已經不在了，重新整理看看', true); return; }

  const label = document.getElementById('adEvqLabel').value.trim().slice(0, 30);
  if(!label){ toast('題目還沒填名稱', true); return; }
  const kind = evqKindValue();

  let row;
  if(kind === 'text'){
    row = { id: qId || newQuestionId(), kind:'text', label,
            hint: document.getElementById('adEvqHint').value.trim().slice(0, 30),
            opts: [] };
  }else{
    const used = new Set();
    const opts = evqOpts
      .map(o => ({ raw:o, label:String(o.label || '').trim().slice(0, 20) }))
      .filter(o => o.label)
      .slice(0, EVENT_OPT_MAX)
      .map(o => {
        /* 已經定下來的 id 不動（改一次選項文字就把已送出的作答對丟了才是真的糟）；
           還是流水號的才照文字重新推導一次 */
        const keep = o.raw.id && !/^o\d+$/.test(o.raw.id);
        const id = keep ? o.raw.id : newOptId(o.label, used);
        used.add(id);
        return { id, label: o.label };
      });
    if(!opts.length){ toast('選擇題至少要填一個選項', true); return; }
    row = { id: qId || newQuestionId(), kind, label, hint:'', opts };
  }

  const qs = Array.isArray(ev.questions) ? ev.questions : [];
  const next = qId
    ? qs.map(q => (q.id === qId ? row : q))
    : [...qs, row].slice(0, EVENT_QUESTION_MAX);

  await runSave(evqForm.querySelector('button[type="submit"]'), async ()=>{
    const patch = questionsPatch(evId, next);
    if(!patch){ toast('這個活動已經不在了，重新整理看看', true); return; }
    await DataStore.saveSiteFields(patch);
    closeEvqModal();
    renderFormSettings();
    toast(qId ? '題目已更新' : `已在「${ev.name}」新增題目`);
  });
});

function newQuestionId(){
  return `q_${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`;
}

/* ============================================================
   0a. 表單與頁面設定
   ------------------------------------------------------------
   決定邀請函那一頁要問什麼、要放什麼。寫回 sites 文件的幾個布林值
   （規則的白名單有放行 —— 它們只改變畫面，不是規則的判斷依據；
   rsvpEnabled／rsvpDeadline 那兩個仍然改不動）。

   一律「沒設定過就視為開著」，和 common.js 的 rsvpConfig() 同一套判斷 ——
   舊站台不會因為少了這幾個欄位就整塊消失。
============================================================ */
const RSVP_FORM_TOGGLES = {
  adAskCard:      'rsvpAskCard',
  /* 喜帖提供哪幾種：紙本（只做電子喜帖的新人關掉）、
     電子（網站本身就是電子喜帖的新人關掉）。至少留一種，見 syncCardTypeBoxes() */
  adAskPaper:     'rsvpPaperCardEnabled',
  adAskDigital:   'rsvpDigitalCardEnabled',
  adAskGift:      'rsvpAskGift',
  adAskMessage:   'rsvpAskMessage',
  adAskNote:      'rsvpAskNote',
  /* 有沒有「郵寄」這個選項；關掉時喜帖與喜餅各少一個選項。
     這一顆在畫面上是 Switch 而不是 Checkbox —— 它開的是一個服務
     （開了就會長出收件地址那一整段），不是「要不要收集這一欄」。 */
  adAskMail:      'rsvpMailEnabled',
};
const RSVP_CONTACT_BOXES = {
  adContactPhone: 'phone',
  adContactLine:  'line',
  adContactEmail: 'email',
};

/* 喜餅開放給哪幾種關係的賓客（順序照 RSVP_OPTIONS.relation） */
const RSVP_GIFT_BOXES = {
  adGiftGroom: 'groom',
  adGiftBride: 'bride',
  adGiftBoth:  'both',
  adGiftOther: 'other',
};

const contactBoxEls = ()=> Object.keys(RSVP_CONTACT_BOXES)
  .map(id => document.getElementById(id)).filter(Boolean);
const giftBoxEls = ()=> Object.keys(RSVP_GIFT_BOXES)
  .map(id => document.getElementById(id)).filter(Boolean);

function fillRsvpFormSettings(){
  const cfg = rsvpConfig();
  const on = {
    adAskCard: cfg.askCard, adAskPaper: cfg.allowPaperCard, adAskDigital: cfg.allowDigitalCard,
    adAskGift: cfg.askGift, adAskMessage: cfg.askMessage,
    adAskNote: cfg.askNote, adAskMail: cfg.allowMail,
  };
  Object.keys(RSVP_FORM_TOGGLES).forEach(id => {
    const el = document.getElementById(id);
    if(el) el.checked = on[id];
  });
  Object.entries(RSVP_CONTACT_BOXES).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if(el) el.checked = cfg.contacts.includes(key);
  });
  Object.entries(RSVP_GIFT_BOXES).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if(el) el.checked = cfg.giftRelations.includes(key);
  });
  syncContactBoxes();
  syncGiftBoxes();
  syncCardTypeBoxes();
  syncRsvpFormReveals();
  renderFormPreviews();
  markRsvpFormClean();
}

/* ---------- 聯絡方式至少要留一種 ----------
   三種都不勾＝賓客送出來的回覆上沒有任何聯絡方式，
   婚禮前要確認人數時完全找不到人。所以不是存的時候才擋（那太晚了），
   而是**最後一個勾選項自己變成關不掉的** —— 使用者不會先做錯再被罵。 */
function syncContactBoxes(){
  const boxes = contactBoxEls();
  const on = boxes.filter(b => b.checked);
  boxes.forEach(b => { b.disabled = on.length <= 1 && b.checked; });
}

/* 喜帖的紙本／電子也至少留一種：兩種都不提供＝賓客只剩「不需要喜帖」，
   那其實是「不問喜帖」，該關的是上面那一題 */
const cardTypeBoxEls = ()=> ['adAskPaper', 'adAskDigital']
  .map(id => document.getElementById(id)).filter(Boolean);
function syncCardTypeBoxes(){
  const boxes = cardTypeBoxEls();
  const on = boxes.filter(b => b.checked);
  boxes.forEach(b => { b.disabled = on.length <= 1 && b.checked; });
}

/* 喜餅開放的關係也一樣至少留一種：全部不勾＝喜餅這一題誰都看不到，
   那其實是「不問喜餅」，該關的是上面那一題 */
function syncGiftBoxes(){
  const boxes = giftBoxEls();
  const on = boxes.filter(b => b.checked);
  boxes.forEach(b => { b.disabled = on.length <= 1 && b.checked; });
}

/* ---------- 條件顯示 ----------
   喜帖／喜餅沒有要問時，它的選項預覽與郵寄服務都不該還在畫面上 ——
   「這一段什麼時候會出現」要靠看得出來，不是靠讀說明。 */
function syncRsvpFormReveals(){
  const card = document.getElementById('adAskCard');
  const gift = document.getElementById('adAskGift');
  if(!card || !gift) return;
  document.getElementById('adCardReveal').hidden = !card.checked;
  document.getElementById('adGiftReveal').hidden = !gift.checked;
  /* 兩題都不問的話，「要不要幫賓客郵寄」根本沒有東西可以寄 */
  document.getElementById('adMailSec').hidden = !card.checked && !gift.checked;
}

/* ---------- 預覽用的膠囊 ----------
   賓客會看到的選項就是這幾顆。刻意用不可點的 .ad-tag 而不是 .ad-chip ——
   這裡只是 Preview，看起來可以點就會有人按下去等它變色（見 UI-SPEC 3.5）。
   內容一律從 RSVP_OPTIONS 長出來，和賓客那一頁讀的是同一份。 */
function previewTags(labels){
  return labels.map(t => `<span class="ad-tag">${escapeHtml(t)}</span>`).join('');
}

function renderFormPreviews(){
  const set = (id, labels)=>{
    const el = document.getElementById(id);
    if(el) el.innerHTML = previewTags(labels);
  };
  const mailOn = !!document.getElementById('adAskMail')?.checked;
  /* 郵寄的預覽跟著畫面上的 Switch 走，不是跟著已經存好的設定 ——
     還沒按儲存就要看得到「開了會變成什麼樣」 */
  const opts = (group)=> RSVP_OPTIONS[group]
    .filter(([v]) => mailOn || v !== 'mail').map(([, label]) => label);

  set('adPreviewRelation', RSVP_OPTIONS.relation.map(([, l]) => l));
  /* 喜帖只列第一層的選項 —— 紙本要怎麼給、要不要郵寄是下一層的事，
     由郵寄那顆 Switch 的說明負責，堆在同一排膠囊裡只會讓人以為是五選一。
     紙本／電子同樣跟著畫面上的勾選走，不是跟著已經存好的設定 */
  const paperOn = !!document.getElementById('adAskPaper')?.checked;
  const digitalOn = !!document.getElementById('adAskDigital')?.checked;
  const hideNoCard = rsvpConfig().hideNoCard;
  set('adPreviewCard', RSVP_OPTIONS.card
    .filter(([v]) => (paperOn || v !== 'paper')
      && (digitalOn || v !== 'digital')
      && (v !== 'none' || !hideNoCard))
    .map(([, l]) => l));
  set('adPreviewGift', opts('gift'));

  renderFormTagPreview();
}

/* ---------- 「是哪一組關係」 ----------
   選項就是賓客標籤裡放在「賓客表單自選」那一組的那幾個，所以這一題會不會出現
   不是一個開關、而是一個**結果**：勾選框照現況打勾（點不動），
   旁邊那顆 tag 直接說出現況。 */
function renderFormTagPreview(){
  const sec = document.getElementById('adAskTagSec');
  if(!sec) return;
  const on = guestTagsOn();
  const list = on ? guestTagList().filter(t => t.onForm) : [];

  const box = document.getElementById('adAskTagBox');
  if(box) box.checked = list.length > 0;
  const chips = document.getElementById('adPreviewTags');
  if(chips){
    chips.innerHTML = list.length ? previewTags(list.map(t => t.name)) : '';
    chips.hidden = !list.length;
  }
  const hint = document.getElementById('adAskTagHint');
  if(hint){
    hint.innerHTML = on
      ? '放在「賓客自己選得到」的才會出現在這裡，改了立刻同步。'
        + '<button class="ad-linkbtn" type="button" id="adAskTagJump">去設定標籤 ↗</button>'
      : '這是進階功能，<b>還沒開通</b>，想用的話跟我們說一聲。';
  }
}

/* ---------- 有沒有還沒存的變更 ----------
   ②③④ 那幾組是一張表單、按了儲存才算數（活動卡上的設定則是一改就存）。
   兩種行為同時存在時，「現在到底存了沒」一定要看得出來。 */
function rsvpFormSnapshot(){
  return JSON.stringify([
    Object.keys(RSVP_FORM_TOGGLES).map(id => !!document.getElementById(id)?.checked),
    contactBoxEls().map(b => b.checked),
    giftBoxEls().map(b => b.checked),
  ]);
}
let rsvpFormBaseline = '';
function markRsvpFormClean(){
  rsvpFormBaseline = rsvpFormSnapshot();
  syncRsvpFormDirty();
}
function syncRsvpFormDirty(){
  const note = document.getElementById('adRsvpFormDirty');
  const btn  = document.getElementById('adRsvpFormSave');
  const dirty = rsvpFormSnapshot() !== rsvpFormBaseline;
  if(note){
    note.textContent = dirty ? '有還沒儲存的變更' : '目前都很好';
    note.classList.toggle('is-dirty', dirty);
  }
  if(btn) btn.classList.toggle('is-dirty', dirty);
}

/* 表單上的勾選一動：條件顯示、預覽、dirty 一起跟上 */
document.getElementById('adRsvpForm')?.addEventListener('change', (e)=>{
  if(!e.target.closest('#adRsvpForm')) return;
  /* 活動卡上的勾選是一改就存的，不算「未儲存的變更」（它們自己有 toast） */
  if(e.target.closest('#adActList')) return;
  if(e.target.closest('[id^="adContact"]')) syncContactBoxes();
  if(e.target.closest('[id^="adGift"]')) syncGiftBoxes();
  if(e.target.closest('#adAskPaper, #adAskDigital')) syncCardTypeBoxes();
  syncRsvpFormReveals();
  renderFormPreviews();
  syncRsvpFormDirty();
});

document.getElementById('adRsvpFormReset')
  .addEventListener('click', fillRsvpFormSettings);

/* ---------- 複製表單連結 ----------
   新人最常做的事是把連結貼給賓客，不是自己再看一遍表單 ——
   所以它排在「預覽」左邊。複製不到時（權限、舊瀏覽器）用 toast 把網址
   放出來，至少還選得到（和收禮小幫手的連結同一套做法）。 */
document.getElementById('adRsvpCopyLink')?.addEventListener('click', async ()=>{
  const url = new URL(sitePath('rsvp'), location.origin).href;
  try{
    await navigator.clipboard.writeText(url);
    toast('表單連結已複製，貼上就可以傳給賓客');
  }catch{
    toast(url, { duration: 8000 });
  }
});

/* ---------- 新增關係標籤 ----------
   在這一頁就開得起來，不必先跑去標籤那一頁 —— 新增完兩邊同時更新。
   還沒開通這個功能的新人，在按下去的那一刻就要知道原因，
   不是看到一個按了沒反應的按鈕。 */
document.getElementById('adAskTagAdd')?.addEventListener('click', async ()=>{
  if(!guestTagsOn()){
    await confirmModal({
      title: '賓客標籤還沒開通',
      message: '這些選項來自賓客標籤，目前還沒開通，跟我們說一聲就可以開。',
      confirmText: '知道了',
      cancelText: '關閉',
    });
    return;
  }
  const list = guestTagList();
  if(list.length >= GUEST_TAG_MAX){ toast(`標籤最多 ${GUEST_TAG_MAX} 個`, true); return; }

  const name = await promptModal({
    title: '新增關係標籤',
    message: '例如：大學同學、公司同事',
    placeholder: '標籤名稱',
    maxLength: GUEST_TAG_NAME_MAX,
    confirmText: '新增',
  });
  if(!name) return;
  if(list.some(t => t.name === name)){ toast('已經有同名的標籤了', true); return; }

  try{
    /* onForm:true —— 從這一頁新增的標籤，本來就是要給賓客自己選的 */
    await saveGuestTags([...list, { id:newTagId(), name, onForm:true }]);
    renderTagsAndList();
    renderFormPreviews();
    toast(`已新增「${name}」，賓客標籤那一頁也更新了`);
  }catch(err){ writeFailed(err); }
});

/* 「前往設定 ↗」是 renderFormTagPreview() 動態畫出來的，所以用委派 */
document.getElementById('adAskTagSec')?.addEventListener('click', (e)=>{
  if(e.target.closest('#adAskTagJump')) location.hash = 'guestTags';
});

/* ---------- 表單資訊 ----------
   題目以外，邀請函那一頁還會出現的內容：婚禮資訊那幾列、兩人的故事、「相遇之間」。
   內容本身都不在這裡編輯（婚禮資訊在隔壁分頁、照片在素材資料夾），
   所以這裡只把「現在填了什麼」列出來，再給一個過去填寫的入口 ——
   新人才不用自己在兩個分頁之間猜哪一列會出現在邀請函上。 */
const RSVP_INFO_CLIP = 40;

function clip(s){
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return [...t].length > RSVP_INFO_CLIP ? `${[...t].slice(0, RSVP_INFO_CLIP).join('')}…` : t;
}

/* 婚禮日期是我們設定的，後台只能改幾點開始；這裡照婚禮當地時區顯示 */
function weddingDateText(){
  const d = siteData();
  const ev = toJsDate(d.eventDate);
  if(!ev) return '';
  const p = {};
  new Intl.DateTimeFormat('zh-TW', {
    timeZone: d.timezone || 'Asia/Taipei', hour12:false,
    year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', weekday:'short',
  }).formatToParts(ev).forEach(x => { p[x.type] = x.value; });
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.year}.${p.month}.${p.day}（${(p.weekday || '').replace('週', '')}）${hour}:${p.minute}`;
}

/* 出席表單那一頁只剩「封面 → 表單 → hashtag」，
   所以這裡也只列封面那一段真的會出現的幾項 ——
   地點、交通、Dress Code、禮金那些只在首頁，列在這裡會讓新人
   以為表單上也看得到。 */
function rsvpInfoRows(){
  const d = siteData();
  const tags = Array.isArray(d.hashtags) ? d.hashtags.filter(Boolean) : [];
  const cover = d.coverImageUrl
    || ((window.SITE && window.SITE.assets && window.SITE.assets.cover) || '');
  return [
    { name:'日期與時間', value: weddingDateText(),
      empty:'婚禮日期還沒設定，請先找我們排定' },
    /* hashtag 是一串各自獨立的東西，不是一句話 —— 畫成膠囊比用空白串起來好讀 */
    { name:'婚禮 hashtag', value: clip(tags.join('　')),
      html: tags.length ? previewTags(tags) : '',
      empty:'留白就用預設的 #我們結婚了 #Married' },
    { name:'封面照',     value: cover ? '我們已經放好了' : '',
      empty:'還沒有封面照，把照片給我們就可以放上去' },
  ];
}

/* row.html 有值時直接用它（目前只有 hashtag 那一列要畫成膠囊）——
   其餘一律走 escapeHtml，唯讀清單不該是一個 HTML 注入點 */
function infoRowHtml(row){
  const empty = !row.value;
  const text = empty ? (row.empty || '還沒填，這一列就不會出現') : row.value;
  const val = (!empty && row.html) ? row.html : escapeHtml(text);
  const name = row.name ? `<span class="ad-info-name">${escapeHtml(row.name)}</span>` : '';
  return `<div class="ad-info-row">
    ${name}
    <span class="ad-info-val${empty ? ' is-empty' : ''}">${val}</span>
  </div>`;
}

function renderRsvpFormInfo(){
  const list = document.getElementById('adRsvpInfoList');
  if(!list) return;
  list.innerHTML = rsvpInfoRows().map(infoRowHtml).join('');

  const d = siteData();
  const photos = (Array.isArray(d.photos) ? d.photos : []).filter(Boolean);
  document.getElementById('adRsvpGalleryInfo').innerHTML = infoRowHtml({
    name:'', value: photos.length ? `${photos.length} 張` : '',
    empty:'還沒有照片，就算打開也不會出現這一塊',
  });
}

/* 內容要去「婚禮資訊」那一頁填：切過去之後把該填的欄位捲到畫面中間並游標對好，
   不然新人到了那一頁還要自己找是哪一欄。 */
function jumpToLobbyInfo(fieldId){
  const focus = ()=>{
    const el = document.getElementById(fieldId);
    if(!el) return;
    el.scrollIntoView({ block:'center', behavior:'smooth' });
    el.focus({ preventScroll:true });
  };
  if(location.hash === '#lobby'){ focus(); return; }
  /* activateTab 會在 hashchange 時把畫面捲回最上面，所以排在它之後才捲 */
  window.addEventListener('hashchange', ()=> setTimeout(focus, 0), { once:true });
  location.hash = 'lobby';
}

document.getElementById('adRsvpInfoJump')
  .addEventListener('click', ()=> jumpToLobbyInfo('adHashtags'));

/* ---------- Moments 相遇之間（首頁上自己的一段） ----------
   它不在「表單設定」那張表單裡，所以按下去就直接存 ——
   和交通圖片、Dress Code 色票同一套「不用按儲存」的做法。 */
const showGalleryEl = document.getElementById('adShowGallery');

function syncGalleryUI(){
  showGalleryEl.checked = rsvpConfig().showGallery;
}

showGalleryEl.addEventListener('change', async ()=>{
  const on = showGalleryEl.checked;
  try{
    await DataStore.saveSiteFields({ rsvpShowGallery: on });
    syncGalleryUI();
    toast(on ? '已在首頁放上「相遇之間」' : '已收起「相遇之間」');
  }catch(err){
    /* 存不進去就把開關扳回原本的狀態，畫面不要和資料庫說不一樣的話 */
    syncGalleryUI();
    writeFailed(err);
  }
});

document.getElementById('adRsvpForm').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const patch = {};
  Object.entries(RSVP_FORM_TOGGLES).forEach(([id, field]) => {
    patch[field] = document.getElementById(id).checked;
  });
  /* 順序固定照 RSVP_OPTIONS.contact 走，賓客看到的欄位順序才不會跟著勾選順序跑 */
  patch.rsvpContactMethods = Object.entries(RSVP_CONTACT_BOXES)
    .filter(([id]) => document.getElementById(id).checked)
    .map(([, key]) => key);
  patch.rsvpGiftRelations = Object.entries(RSVP_GIFT_BOXES)
    .filter(([id]) => document.getElementById(id).checked)
    .map(([, key]) => key);
  /* 和聯絡方式一樣，最後一個本來就關不掉；真的空了就不寫，讓 rsvpConfig() 用預設 */
  if(!patch.rsvpGiftRelations.length) delete patch.rsvpGiftRelations;

  /* 最後一個勾選項本來就關不掉（見 syncContactBoxes），所以走到這裡只剩
     一種情況：這個站台以前把三種都關掉了。那就在這裡講清楚，不要默默存下去。 */
  if(!patch.rsvpContactMethods.length){
    toast('聯絡方式至少要勾選一種', true);
    document.getElementById('adContactEmail')?.focus();
    return;
  }

  await runSave(document.getElementById('adRsvpFormSave'), async ()=>{
    await DataStore.saveSiteFields(patch);
    markRsvpFormClean();
    renderFormSettings();
    toast('表單設定已更新');
    /* 圖表跟著題目開關增減，存完就重畫 */
    renderRsvps();
  });
});

/* ============================================================
   0c. 賓客標籤
   ------------------------------------------------------------
   標籤庫存在站台文件的 guestTags（新人自己維護），
   掛在誰身上存在 rsvpTags/{回覆 id}（新人自己整理的分類）。
   賓客在表單上選的那一個存在回覆裡，改不動 —— 兩邊在畫面上合起來看。

   整個功能由 guestTagsEnabled 決定要不要出現，新人改不動：
   這是要配合排桌次一起用的進階功能，由我們決定哪一組新人要用
   （Firebase Console，或 `npm run set-pages -- --guest-tags on`）。
============================================================ */
const tagSecEl    = document.getElementById('adTagSec');
const tagGroupsEl = document.getElementById('adTagGroups');
const tagChipsEl  = document.getElementById('adRsvpTagChips');

/* 標籤存的是 id 不是名字，改名才不會讓已經掛好的分類對不到 */
function newTagId(){
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/* 寫回站台文件。規則只擋筆數與型別，每一筆的內容在這裡先切好 */
async function saveGuestTags(list){
  const clean = list
    .map(t => ({
      id:     String(t.id || '').slice(0, 40),
      name:   String(t.name || '').trim().slice(0, GUEST_TAG_NAME_MAX),
      onForm: t.onForm === true,
    }))
    .filter(t => t.id && t.name)
    .slice(0, GUEST_TAG_MAX);
  await DataStore.saveSiteFields({ guestTags: clean });
  return clean;
}

/* 每個標籤現在掛在幾位賓客身上（含賓客自己選的那一個） */
function tagUseCount(){
  const count = {};
  DataStore.getRSVPs().forEach(r => {
    rsvpTagIds(r).forEach(id => { count[id] = (count[id] || 0) + 1; });
  });
  return count;
}

/* ---------- 兩組 chip ----------
   賓客表單自選（onForm:true）／後台管理（onForm:false）。
   分組本身就是設定：把一顆標籤從下面那組搬到上面那組，
   等於原本那個「當表單選項」的勾選框 —— 只是現在看得出它的後果。 */
const TAG_GROUPS = [
  {
    onForm: true,
    title:  '賓客自己選得到',
    note:   '賓客填出席回覆時，可以自己勾這幾個。',
    empty:  '還沒有讓賓客自己選的標籤。比較適合的是賓客自己答得出來的分類（大學同學、公司同事…）。',
    add:    '＋ 新增表單選項',
  },
  {
    onForm: false,
    title:  '只有你們看得到',
    note:   '像 VIP、行動不便這種你們自己判斷的分類。',
    empty:  '還沒有只有你們看得到的標籤。像 VIP、行動不便這種你們自己判斷的分類，放這裡。',
    add:    '＋ 新增標籤',
  },
];

function tagChipHtml(t, count){
  return `<button class="ad-chip ad-tagchip" type="button" data-tag-edit-id="${escapeHtml(t.id)}">
      <span class="ad-tagchip-name">${escapeHtml(t.name)}</span>
      <span class="ad-tagchip-count">共 ${count} 位</span>
      <svg class="ad-ic" viewBox="0 0 48 48" aria-hidden="true"><use href="#shin9-pencil"/></svg>
    </button>`;
}

function renderTags(){
  const on = guestTagsOn();
  /* 標籤是側欄自己的一頁。沒開的時候那一頁是鎖著的（分頁鈕留著、掛鎖頭、
     裡面這一區當模糊的預覽），要不要掛鎖頭統一由 applyTabVisibility 決定 ——
     這裡只負責讓內容永遠在，遮罩底下才看得到「這個功能長什麼樣子」。 */
  tagSecEl.hidden = false;
  applyTabVisibility();
  /* 表單設定那一頁的「是哪一組關係」預覽跟著標籤走：
     沒有任何標籤當選項時，那一題在賓客那邊也不會出現 */
  renderFormTagPreview();
  if(!on) return;

  const list  = guestTagList();
  const count = tagUseCount();
  const onFormCount = list.filter(t => t.onForm).length;

  /* 標題底下那一句：新人一眼知道自己走到哪了 */
  setPageSub('adTagPageSub', list.length
    ? `目前有 <b>${list.length}</b> 個標籤，其中 <b>${onFormCount}</b> 個賓客可以自己選`
    : '還沒有任何標籤 —— 從「加入常用標籤」開始最快');

  tagGroupsEl.innerHTML = TAG_GROUPS.map(g => {
    const mine = list.filter(t => t.onForm === g.onForm);
    return `<section class="ad-formgroup">
      <div class="ad-formgroup-head">
        <h3 class="ad-formgroup-title">${escapeHtml(g.title)}</h3>
        <p class="ad-formgroup-note">${escapeHtml(g.note)}</p>
      </div>
      ${mine.length ? '' : `<p class="ad-taggroup-empty">${escapeHtml(g.empty)}</p>`}
      <div class="ad-chips ad-tagchips">
        ${mine.map(t => tagChipHtml(t, count[t.id] || 0)).join('')}
        <button class="ad-chip ad-chip-link ad-tagchip-add" type="button"
                data-tag-add-group="${g.onForm ? 'form' : 'admin'}">${escapeHtml(g.add)}</button>
      </div>
    </section>`;
  }).join('');
}

/* 回覆進來時只換數字，不重畫整排 —— 正在按的那一顆 chip 不會被抽掉 */
function refreshTagCounts(){
  if(tagSecEl.hidden) return;
  const count = tagUseCount();
  tagGroupsEl.querySelectorAll('[data-tag-edit-id]').forEach(chip => {
    const el = chip.querySelector('.ad-tagchip-count');
    if(el) el.textContent = `共 ${count[chip.dataset.tagEditId] || 0} 位`;
  });
}

/* 標籤一動，名單的標籤、篩選鈕、題目清單那一列都要跟著換 */
function renderTagsAndList(){
  renderTags();
  renderRsvpTagChips();
  renderRsvps();
}

/* ---------- 新增／編輯一個標籤 ----------
   新增和編輯是同一個彈窗（<560px 自動變 bottom sheet）：
   差別只有標題、有沒有「刪除標籤」、radio 預填哪一顆、有沒有「目前有 N 位」。
   分組用 radio 而不是勾選框 —— 兩個選項都寫出來，新人才不用自己推論
   「沒有勾的話會怎樣」。 */
const tagEditMask    = document.getElementById('adTagEditMask');
const tagEditFormEl  = document.getElementById('adTagEditForm');
const tagEditNameEl  = document.getElementById('adTagEditName');
const tagEditTitleEl = document.getElementById('adTagEditTitle');
const tagEditDelBtn  = document.getElementById('adTagEditDel');
const tagEditUsedEl  = document.getElementById('adTagEditUsed');
let tagEditId = '';
const closeTagEdit = registerFormModal(tagEditMask);

function tagEditGroup(){
  const hit = tagEditMask.querySelector('input[name="adTagEditGroup"]:checked');
  return hit ? hit.value : 'admin';
}

function openTagEdit(id, group){
  const tag  = id ? guestTagList().find(t => t.id === id) : null;
  const used = id ? (tagUseCount()[id] || 0) : 0;
  /* 上限擋在開彈窗之前：讓新人填完名字才說「滿了」是最差的一種 */
  if(!tag && guestTagList().length >= GUEST_TAG_MAX){
    toast(`標籤最多 ${GUEST_TAG_MAX} 個`, true);
    return;
  }

  tagEditId = tag ? tag.id : '';
  tagEditTitleEl.textContent = tag ? '編輯標籤' : '新增標籤';
  tagEditNameEl.value = tag ? tag.name : '';
  tagEditDelBtn.hidden = !tag;

  const want = tag ? (tag.onForm ? 'form' : 'admin') : (group || 'admin');
  tagEditMask.querySelectorAll('input[name="adTagEditGroup"]')
    .forEach(r => { r.checked = r.value === want; });

  /* 已經有人掛著的時候先講清楚：改分組不會動到他們的資料。
     不講的話新人會不敢按 —— 而不敢按的設定等於沒有這個設定。 */
  tagEditUsedEl.hidden = !used;
  if(used) tagEditUsedEl.innerHTML =
    `目前有 <b>${used}</b> 位賓客套用這個標籤，修改分類不會影響他們的資料。`;

  tagEditMask.hidden = false;
  /* 手機鍵盤一彈出來就把彈窗頂上去，所以只在桌機自動聚焦 */
  if(matchMedia('(pointer:fine)').matches) tagEditNameEl.focus();
}

tagGroupsEl.addEventListener('click', (e)=>{
  const add = e.target.closest('[data-tag-add-group]');
  if(add){ openTagEdit('', add.dataset.tagAddGroup); return; }
  const chip = e.target.closest('[data-tag-edit-id]');
  if(chip) openTagEdit(chip.dataset.tagEditId);
});

document.getElementById('adTagEditCancel').addEventListener('click', ()=> closeTagEdit());

tagEditFormEl.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const name = tagEditNameEl.value.trim();
  if(!name){ toast('標籤名稱不能空白', true); tagEditNameEl.focus(); return; }

  const list   = guestTagList();
  const onForm = tagEditGroup() === 'form';
  if(list.some(t => t.name === name && t.id !== tagEditId)){
    toast('已經有同名的標籤了', true);
    tagEditNameEl.focus();
    return;
  }

  const next = tagEditId
    ? list.map(t => (t.id === tagEditId ? { ...t, name, onForm } : t))
    : [...list, { id:newTagId(), name, onForm }];

  try{
    await saveGuestTags(next);
    closeTagEdit();
    toast(tagEditId ? '標籤已更新' : '標籤已新增');
    renderTagsAndList();
    renderFormPreviews();
  }catch(err){ writeFailed(err); }
});

tagEditDelBtn.addEventListener('click', async ()=>{
  const id = tagEditId;
  if(!id) return;
  const tag  = guestTagList().find(t => t.id === id);
  const used = tagUseCount()[id] || 0;

  const ok = await confirmModal({
    title: `刪除「${tag ? tag.name : '這個標籤'}」`,
    message: used
      ? `目前有 ${used} 位賓客掛著這個標籤，刪掉之後他們身上的這個標籤也會一起消失。`
      : '刪掉之後就找不回來了。',
    danger: true,
    confirmText: '刪除',
  });
  if(!ok) return;

  try{
    await saveGuestTags(guestTagList().filter(t => t.id !== id));
    /* 掛在賓客身上的那一份也要拔掉，不然篩選會留下一堆查不到名字的空標籤 */
    const map = DataStore.getRsvpTagMap();
    await Promise.all(Object.entries(map)
      .filter(([, ids]) => ids.includes(id))
      .map(([rsvpId, ids]) => DataStore.saveRsvpTags(rsvpId, ids.filter(x => x !== id))));
    closeTagEdit();
    toast('標籤已刪除');
    renderTagsAndList();
    renderFormPreviews();
  }catch(err){ writeFailed(err); }
});

/* 頁面頂部的「新增標籤」：預設落在後台那一組 —— 從這裡開始的新人
   通常還沒想到「要不要讓賓客自己選」，先建起來再改比較安全 */
document.getElementById('adTagAddBtn').addEventListener('click', ()=> openTagEdit('', 'admin'));

/* ---------- 加入常用標籤 ----------
   原本是一鍵把八個全部倒進去。多數新人只要其中兩三個，
   剩下的又得一個一個刪 —— 改成可複選，已經有同名的標成「已加入」並停用。 */
const tagPresetMask   = document.getElementById('adTagPresetMask');
const tagPresetListEl = document.getElementById('adTagPresetList');
const closeTagPreset  = registerFormModal(tagPresetMask);

document.getElementById('adTagPresetBtn').addEventListener('click', ()=>{
  const list = guestTagList();
  tagPresetListEl.innerHTML = DEFAULT_GUEST_TAGS.map(p => {
    const had = list.some(t => t.name === p.name);
    return `<label class="ad-check${had ? ' is-fixed' : ''}">
      <input type="checkbox" value="${escapeHtml(p.name)}"${had ? ' checked disabled' : ''}>
      <span>${escapeHtml(p.name)}${had ? '<small>已加入</small>' : ''}</span>
    </label>`;
  }).join('');
  tagPresetMask.hidden = false;
});

document.getElementById('adTagPresetCancel').addEventListener('click', ()=> closeTagPreset());

document.getElementById('adTagPresetSave').addEventListener('click', async ()=>{
  const names = [...tagPresetListEl.querySelectorAll('input:checked:not(:disabled)')]
    .map(el => el.value);
  if(!names.length){ toast('先勾要加入的標籤', true); return; }

  const list = guestTagList();
  const room = Math.max(GUEST_TAG_MAX - list.length, 0);
  if(!room){ toast(`標籤最多 ${GUEST_TAG_MAX} 個`, true); return; }
  const add = names.slice(0, room).map(name => ({ id:newTagId(), name, onForm:false }));

  try{
    await saveGuestTags([...list, ...add]);
    closeTagPreset();
    toast(add.length < names.length
      ? `標籤最多 ${GUEST_TAG_MAX} 個，只加入了前 ${add.length} 個`
      : `加入了 ${add.length} 個常用標籤`);
    renderTagsAndList();
    renderFormPreviews();
  }catch(err){ writeFailed(err); }
});

/* ---------- 名單上的標籤篩選 ----------
   最後一顆不是篩選條件，是一個出口：「設定標籤 ↗」直接跳到標籤那一頁。
   一個標籤都還沒建的時候整排也要留著 —— 不然新人根本找不到入口。 */
const tagFilterRowEl = document.getElementById('adRsvpTagRow');

function renderRsvpTagChips(){
  const list = guestTagList();
  const on = guestTagsOn();
  tagFilterRowEl.hidden = !on;
  if(!on){
    rsvpTagFilter = 'all';
    tagChipsEl.innerHTML = '';
    return;
  }
  /* 選著的標籤被刪掉時退回「全部標籤」，不然會篩出一個空名單 */
  if(rsvpTagFilter !== 'all' && rsvpTagFilter !== 'none'
     && !list.some(t => t.id === rsvpTagFilter)) rsvpTagFilter = 'all';

  const chips = list.length
    ? [{ id:'all', name:'全部標籤' }, ...list, { id:'none', name:'沒有標籤' }]
    : [];

  const candidates = rsvpCandidates({ status:true, relation:true });
  const counts = Object.fromEntries([...list.map(t => [t.id, 0]), ['none', 0]]);
  candidates.forEach(r => {
    const ids = rsvpTagIds(r);
    if(!ids.length) counts.none++;
    ids.forEach(id => { if(id in counts) counts[id]++; });
  });
  if(rsvpTagFilter !== 'all' && rsvpTagFilter !== 'none'
     && !(rsvpTagFilter in counts)) rsvpTagFilter = 'all';
  if(rsvpTagFilter !== 'all' && counts[rsvpTagFilter] === 0) rsvpTagFilter = 'all';

  tagChipsEl.innerHTML = chips
    .map(c => filterChip(c.name, c.id, rsvpTagFilter, 'tag',
      c.id === 'all' ? null : counts[c.id], c.id !== 'all' && counts[c.id] === 0)).join('')
    + `<button class="ad-chip ad-chip-link" type="button" data-tag-setup="1">設定標籤 ↗</button>`;
  syncTagChipsClamp();
}

/* ---------- 標籤只先露兩排 ----------
   標籤數量沒有上限（新人可以一直加），全部攤開的話光是篩選列就佔掉半個螢幕。
   量一下實際高度：真的超過兩排才長出「展開全部標籤」。 */
const tagMoreBtn = document.getElementById('adRsvpTagMore');
let tagChipsOpen = false;

function syncTagChipsClamp(){
  tagChipsEl.classList.toggle('is-open', tagChipsOpen);
  /* 先讓它回到收起來的高度才量得準 */
  const clamped = tagChipsEl.classList.contains('is-open');
  if(clamped) tagChipsEl.classList.remove('is-open');
  const boxH = tagChipsEl.clientHeight;
  const overflow = tagChipsEl.scrollHeight - boxH > 2;
  if(clamped) tagChipsEl.classList.add('is-open');

  /* 這一排住在「回覆」子分頁裡，而預設打開的是「總覽」——
     子分頁還沒顯示時量到的高度全是 0，這時候什麼都不要判斷，
     等 activateTab 切過來再量一次（見那裡的 requestAnimationFrame） */
  if(!boxH) return;

  tagMoreBtn.hidden = !overflow;
  tagMoreBtn.textContent = tagChipsOpen ? '收起來' : '展開全部';
  tagMoreBtn.setAttribute('aria-expanded', String(tagChipsOpen));
}

tagMoreBtn.addEventListener('click', ()=>{
  tagChipsOpen = !tagChipsOpen;
  syncTagChipsClamp();
});
window.addEventListener('resize', ()=>{ if(!tagFilterRowEl.hidden) syncTagChipsClamp(); });

tagChipsEl.addEventListener('click', (e)=>{
  const chip = e.target.closest('.ad-chip');
  if(!chip) return;
  if(chip.dataset.tagSetup){ location.hash = 'guestTags'; return; }
  if(chip.disabled) return;
  rsvpTagFilter = chip.dataset.tag;
  rsvpPager.page = 1;
  renderRsvpTagChips();
  renderRsvps();
});

/* ---------- 幫某一位賓客掛標籤 ---------- */
const tagPickMask   = document.getElementById('adTagPickMask');
const tagPickListEl = document.getElementById('adTagPickList');
const tagPickWhoEl  = document.getElementById('adTagPickWho');
const tagPickSaveBtn= document.getElementById('adTagPickSave');
let tagPickId = '';
const closeTagPick = registerFormModal(tagPickMask);

function openTagPick(rsvpId){
  const r = DataStore.getRSVPs().find(x => x.id === rsvpId);
  if(!r) return;
  const list = guestTagList();
  if(!list.length){ toast('還沒有標籤，先到「設定賓客標籤」建立幾個', true); return; }

  tagPickId = rsvpId;
  /* 賓客自己選的那一個是他送出的紀錄，後台改不動，所以畫成關不掉的勾勾 */
  const own = String(r.tag || '');
  const mine = DataStore.getRsvpTagMap()[rsvpId] || [];
  tagPickWhoEl.textContent = `${r.name || '（沒有名字）'}・可以複選`;
  tagPickListEl.innerHTML = list.map(t => {
    const isOwn = t.id === own;
    const checked = isOwn || mine.includes(t.id);
    return `<label class="ad-check${isOwn ? ' is-fixed' : ''}">
      <input type="checkbox" value="${escapeHtml(t.id)}"${checked ? ' checked' : ''}${isOwn ? ' disabled' : ''}>
      <span>${escapeHtml(t.name)}${isOwn ? '<small>賓客自己選的</small>' : ''}</span>
    </label>`;
  }).join('');
  tagPickMask.hidden = false;
}

/* data-tag-edit 出現在三個地方：表格的標籤欄、手機卡片、詳細抽屜。
   用 document 委派一次接完，不用每個容器各綁一份 */
document.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-tag-edit]');
  if(!btn) return;
  e.stopPropagation();          /* 不要順便把整列的 click 一起觸發 */
  openTagPick(btn.dataset.tagEdit);
});

document.getElementById('adTagPickCancel').addEventListener('click', ()=> closeTagPick());

tagPickSaveBtn.addEventListener('click', async ()=>{
  const ids = [...tagPickListEl.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)')]
    .map(el => el.value);
  tagPickSaveBtn.disabled = true;
  try{
    await DataStore.saveRsvpTags(tagPickId, ids);
    toast('標籤已更新');
    closeTagPick();
  }catch(err){ writeFailed(err); }
  tagPickSaveBtn.disabled = false;
});

document.addEventListener('data:rsvpTags', ()=>{
  renderRsvps();
  refreshTagCounts();
  refreshRsvpDrawer();
});

/* ============================================================
   0b. 悄悄話信箱
   ------------------------------------------------------------
   賓客從祝福牆投進來的信。原本是獨立的 /w/{slug}/inbox 頁面，
   門檻同樣是 Google 登入，等於後台的一個分頁多開一次登入 ——
   所以整個併進來，新人只要進後台就看得到。

   規則只讓 ownerEmails 名單內的帳號讀，所以訂閱寫在 openAdmin()：
   登入成功之後才會開始接收。
============================================================ */
const inboxListEl   = document.getElementById('adInboxList');
const inboxFilterEl = document.getElementById('adInboxFilter');
const inboxPager = pagerState('inbox');

/* 新的排前面，新人最關心的是剛投進來的那幾封 */
function allLetters(){
  return DataStore.getLetters().slice().reverse();
}

function visibleLetters(){
  const q = normKey(inboxFilterEl.value);
  if(!q) return allLetters();
  return allLetters().filter(l =>
    normKey(l.name).includes(q) || normKey(l.text).includes(q));
}

function renderInbox(){
  const all  = allLetters();
  const list = visibleLetters();

  document.getElementById('adInboxCount').textContent =
    list.length === all.length ? `目前 ${all.length} 封` : `${list.length} / ${all.length} 封`;
  setPageSub('adInboxPageSub', all.length
    ? `共 <b>${all.length}</b> 封悄悄話，只有你們讀得到`
    : '賓客寫給你們的信會出現在這裡');

  if(!loadedOnce.has('letters')){
    inboxListEl.innerHTML = skeletonHtml(3, ['50%', '90%']);
    return;
  }

  if(!list.length){
    inboxListEl.innerHTML = all.length
      ? emptyState({ title:'沒有符合的悄悄話', body:'換個關鍵字再找一次，或把篩選清掉。' })
      : emptyState({
          title: '還沒有人投信進來',
          body: '賓客可以在祝福牆寫一封只有你們讀得到的信。'
              + '信件內容不會出現在牆上，只會出現在這裡。',
          action: { label:'去看祝福牆長什麼樣', hash:'lobby' },
        });
    renderPager(inboxListEl, inboxPager, 0, renderInbox);
    return;
  }

  renderPager(inboxListEl, inboxPager, list.length, renderInbox);
  const page = list.slice((inboxPager.page - 1) * inboxPager.size, inboxPager.page * inboxPager.size);

  inboxListEl.innerHTML = page.map(l => `
    <article class="ad-msg">
      <div class="ad-msg-head">
        <span class="ad-msg-ic">${escapeHtml(l.icon || DEFAULT_ICON)}</span>
        <span class="ad-msg-name">${escapeHtml(l.name || '朋友')}</span>
        <span class="ad-msg-time">${fmtTime(l.time)}</span>
      </div>
      <div class="ad-msg-body">${escapeHtml(l.text || '')}</div>
    </article>`).join('');
}

document.addEventListener('data:letters', renderInbox);
inboxFilterEl.addEventListener('input', ()=>{ inboxPager.page = 1; renderInbox(); });
inboxFilterEl.addEventListener('search', ()=>{ inboxPager.page = 1; renderInbox(); });

/* 規則拒絕讀取時（例如帳號被移出 ownerEmails）講清楚，不要留一個空信箱 */
document.addEventListener('data:letters:denied', ()=>{
  loadedOnce.add('letters');
  inboxListEl.innerHTML =
    emptyState({
      title: '讀不到悄悄話',
      body: '登入狀態可能過期了，或這個 Google 帳號不在新人帳號名單裡。'
          + '先重新登入一次；還是不行的話，告訴我們要加哪一個帳號。',
      action: { label:'重新登入', relogin:true },
    });
});

document.getElementById('adInboxExport').addEventListener('click', ()=>{
  const rows = visibleLetters();
  if(!rows.length){ toast('目前沒有可以匯出的悄悄話', true); return; }

  downloadCsv(
    'letters',
    ['稱呼','記號','悄悄話','投進來的時間'],
    rows.map(l => [l.name || '', l.icon || '', l.text || '', fmtTime(l.time)]),
  );
  toast(`已匯出 ${rows.length} 封悄悄話`);
});

/* ============================================================
   1-2 桌次搜尋開關（「桌次 → 桌次搜尋及名單」最上面那顆 switch）
   ------------------------------------------------------------
   關掉的話，賓客的桌次頁只剩下新人上傳的桌次圖。
   沒設定過的舊站台一律視為開著，不會因為多了這個欄位就突然關掉。

   「這一整頁要不要讓賓客看到」是另一件事，統一在「頁面設定」那一頁
   （seatingFeatureEnabled，見 savePagePublish），這裡不重複放一顆。
============================================================ */
const seatSearchEl = document.getElementById('adSeatSearch');
const seatListOffEl = document.getElementById('adSeatListOff');

function seatSearchOn(){ return siteData().seatingSearchEnabled !== false; }

function syncSeatSearchUI(){
  const on = seatSearchOn();
  seatSearchEl.checked = on;
  seatListOffEl.hidden = on;
}

seatSearchEl.addEventListener('change', async ()=>{
  const on = seatSearchEl.checked;
  try{
    await DataStore.saveSiteFields({ seatingSearchEnabled: on });
    syncSeatSearchUI();
    toast(on ? '已開啟，賓客可以輸入名字查詢桌次'
             : '已關閉，賓客只能查看桌次圖');
  }catch(err){
    /* 存不進去就把開關扳回原本的狀態，畫面不要和資料庫說不一樣的話 */
    syncSeatSearchUI();
    writeFailed(err);
  }
});

/* ============================================================
   1-1 桌次圖上傳
   ------------------------------------------------------------
   Firestore 單一文件上限 1MB，所以上傳前先在瀏覽器縮圖：
   最長邊縮到 1800px、轉成 JPEG，還是太大就降畫質、再不行就再縮一輪。
   （不用 Firebase Storage：Storage 規則讀不到 Firestore，
     沒辦法用 ownerEmails 白名單判斷是不是新人本人。）
============================================================ */
const MAX_DATAURL = 900000;

async function shrinkImage(file, maxBytes, startEdge){
  maxBytes = maxBytes || MAX_DATAURL;
  const url = URL.createObjectURL(file);
  try{
    const img = await new Promise((resolve, reject)=>{
      const im = new Image();
      im.onload  = ()=> resolve(im);
      im.onerror = ()=> reject(new Error('這個檔案不是瀏覽器讀得懂的圖片'));
      im.src = url;
    });

    let edge = startEdge || 1800;   /* 桌次圖上有字，解析度不能砍太兇 */
    for(let round = 0; round < 6; round++){
      const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth  * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));

      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d');
      /* JPEG 沒有透明度，PNG 的透明區不鋪白底會變成黑塊 */
      cx.fillStyle = '#fff';
      cx.fillRect(0, 0, w, h);
      cx.drawImage(img, 0, 0, w, h);

      for(const q of [0.86, 0.74, 0.62]){
        const out = cv.toDataURL('image/jpeg', q);
        if(out.length <= maxBytes) return out;
      }
      edge = Math.round(edge * 0.75);
    }
    throw new Error('圖片太大，請先裁切或縮小再上傳');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ============================================================
   圖片上傳的共用零件
   ------------------------------------------------------------
   三件在手機上一定會踩到的事：
     1. iOS 從「檔案」App 選 HEIC 回來時 file.type 常常是空字串，
        `type.startsWith('image/')` 會把它靜默濾掉，只丟一句「請選圖片檔」
     2. 失敗只說「N 張失敗（可能是檔案太大或格式不支援）」——
        不說是哪一個檔案、也不說到底是哪一種原因
     3. 只有文字「處理中… 3 / 8」，沒有進度條；裁切完到下一張之間
        的 Firestore 寫入（弱網可能好幾秒）完全沒有指示
============================================================ */
const IMAGE_EXT_RE = /\.(heic|heif|jpe?g|png|webp|gif|bmp|avif)$/i;

function pickImageFiles(files){
  return Array.from(files).filter(f =>
    (f.type && f.type.startsWith('image/')) || IMAGE_EXT_RE.test(f.name || ''));
}

/* 失敗原因翻成人話。HEIC 是最常見的一種，所以直接告訴他怎麼改設定。 */
function uploadErrorText(file, err){
  const name = file && file.name ? file.name : '這個檔案';
  const heic = /\.(heic|heif)$/i.test(name);
  if(heic || (err && err.code === 'image-decode-failed')){
    return heic
      ? `${name}：這個格式瀏覽器讀不開。iPhone 可以到「設定 → 相機 → 格式」改成「最相容」後重拍，或先轉存成 JPG`
      : `${name}：這個檔案不是瀏覽器讀得懂的圖片`;
  }
  if(err && err.code === 'write-timeout') return `${name}：網路不穩，還沒送出去`;
  if(err && err.code === 'permission-denied') return `${name}：沒有寫入權限`;
  return `${name}：${(err && err.message) || '上傳失敗'}`;
}

/* 失敗清單 ＋「重新上傳這 N 張」。整批重來對 8 張照片來說太貴了 */
function reportUploadFails(fails, retry){
  if(!fails.length) return;
  const first = fails[0].text;
  showToast(
    fails.length === 1 ? first : `${first}（另外還有 ${fails.length - 1} 個檔案也失敗了）`,
    {
      isError: true,
      duration: 9000,
      actionLabel: retry ? `重新上傳這 ${fails.length} 張` : '',
      onAction: retry,
    },
  );
  fails.forEach(f => console.warn('[admin] 上傳失敗', f.text, f.err));
}

/* 進度：文字 ＋ 一條細長條。step 是「第幾個」，phase 是現在在做什麼 */
function setProgress(el, i, total, phase){
  if(!el) return;
  el.hidden = false;
  const txt = el.querySelector('.ad-progress-text');
  const bar = el.querySelector('.ad-progress-bar i');
  if(txt) txt.textContent = `${phase}　${i} / ${total}`;
  if(bar) bar.style.width = `${Math.round((i / Math.max(1, total)) * 100)}%`;
}

const fileInput  = document.getElementById('adFile');
const uploadBox  = document.getElementById('adUploadBox');
const progressEl = document.getElementById('adProgress');

async function uploadFiles(files){
  const list = pickImageFiles(files);
  if(!list.length){
    toast('這幾個檔案不是圖片（支援 JPG／PNG／WebP／HEIC）', true);
    return;
  }

  let done = 0;
  const fails = [];
  const base = DataStore.getSeatingImages().length;

  for(let i = 0; i < list.length; i++){
    const file = list[i];
    setProgress(progressEl, i + 1, list.length, '處理中…');
    try{
      const img = await shrinkImage(file);
      setProgress(progressEl, i + 1, list.length, '儲存中…');
      await DataStore.saveDoc('seatingImages', null, {
        img,
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 60),
        order: base + done + 1,
        time: Date.now(),
      });
      done++;
    }catch(err){
      fails.push({ file, err, text: uploadErrorText(file, err) });
    }
  }

  progressEl.hidden = true;
  fileInput.value = '';
  if(done) toast(`已上傳 ${done} 張桌次圖`);
  reportUploadFails(fails, ()=> uploadFiles(fails.map(f => f.file)));
}

fileInput.addEventListener('change', ()=> uploadFiles(fileInput.files));

['dragenter','dragover'].forEach(ev =>
  uploadBox.addEventListener(ev, (e)=>{ e.preventDefault(); uploadBox.classList.add('is-over'); }));
['dragleave','drop'].forEach(ev =>
  uploadBox.addEventListener(ev, (e)=>{ e.preventDefault(); uploadBox.classList.remove('is-over'); }));
uploadBox.addEventListener('drop', (e)=>{
  if(e.dataTransfer && e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
});

/* ---------- 已上傳的圖 ---------- */
const imgsEl = document.getElementById('adImgs');

function renderImages(){
  if(!loadedOnce.has('seatingImages')){
    imgsEl.innerHTML = skeletonHtml(2, ['100%']);
    return;
  }
  const list = DataStore.getSeatingImages().filter(it => !isPendingDelete('seatingImages', it.id));
  if(!list.length){
    imgsEl.innerHTML = emptyState({
      title: '還沒有桌次圖',
      body: '把會場給的座位圖上傳上來，賓客在桌次頁就能自己對照著找位子。',
    });
    return;
  }
  imgsEl.innerHTML = list.map((it, i) => `
    <figure class="ad-img">
      <img src="${escapeHtml(it.img)}" alt="${escapeHtml(it.title || '')}">
      <figcaption>
        <span class="ad-order">#${i + 1}</span>
        <input class="ad-img-title" data-id="${it.id}" type="text" maxlength="60"
               value="${escapeHtml(it.title || '')}" placeholder="這張圖的標題">
        <button class="ad-del ad-del-inline" type="button" data-del-img="${it.id}">刪除</button>
        ${rowMenuBtn('seatImg', it.id)}
      </figcaption>
    </figure>`).join('');
}

/* 桌次圖原本只能刪不能排序（賓客看到的順序就是這裡的順序）。
   拖曳在觸控上用不了，所以直接給選單。 */
function seatImgList(){
  return DataStore.getSeatingImages().filter(it => !isPendingDelete('seatingImages', it.id));
}

async function saveOrder(col, list, idsInOrder, rerender){
  const byId = new Map(list.map(it => [it.id, it]));
  /* Firestore 不收 undefined，而 DataStore 讀回來的每一筆都多掛了一個 id
     （那是文件本身的 id，不是欄位），寫回去之前要拿掉 */
  const fieldsOf = (it, order)=>{
    const out = { ...it, order };
    delete out.id;
    return out;
  };
  try{
    /* 只寫真的變了的那幾份，不必整包重寫 */
    await Promise.all(idsInOrder.map((id, k) => {
      const it = byId.get(id);
      if(!it || it.order === k + 1) return null;
      return DataStore.saveDoc(col, id, fieldsOf(it, k + 1));
    }).filter(Boolean));
    toast('順序已更新', {
      /* 排錯了就按一下退回去 —— 順序是很容易一口氣改壞的東西 */
      actionLabel: '復原',
      duration: 5000,
      onAction: ()=> saveOrder(col, list, list.map(x => x.id), rerender),
    });
  }catch(err){
    writeFailed(err, ()=> saveOrder(col, list, idsInOrder, rerender));
    rerender();
  }
}

registerRowMenu('seatImg', (id)=>{
  const list = seatImgList();
  return [
    ...reorderMenuItems(list, id, (next)=> saveOrder('seatingImages', list, next, renderImages)),
    '-',
    { label:'刪除這張圖', danger:true, run: async ()=>{
      const ok = await confirmModal({ title:'刪除桌次圖', message:'確定要刪掉這張桌次圖嗎？' });
      if(!ok) return;
      scheduleUndoDelete('seatingImages', id, '桌次圖', renderImages);
    } },
  ];
});
document.addEventListener('data:seatingImages', ()=> guardedRender(imgsEl, renderImages));

imgsEl.addEventListener('click', async (e)=>{
  const id = e.target.dataset.delImg;
  if(!id) return;
  const ok = await confirmModal({ title:'刪除桌次圖', message:'確定要刪掉這張桌次圖嗎？' });
  if(!ok) return;
  scheduleUndoDelete('seatingImages', id, '桌次圖', renderImages);
});

/* 標題改完（離開欄位）就存回去 */
imgsEl.addEventListener('change', async (e)=>{
  const el = e.target.closest('.ad-img-title');
  if(!el) return;
  const item = DataStore.getSeatingImages().find(i => i.id === el.dataset.id);
  if(!item) return;
  try{
    await DataStore.saveDoc('seatingImages', item.id, {
      img: item.img,
      title: el.value.trim().slice(0, 60),
      order: item.order || 0,
      time: item.time || Date.now(),
    });
    /* 就地編輯就該就地回饋：值已經在欄位上了，
       一則橫跨畫面的 toast 反而在說「發生了一件大事」 */
    flashSaved(el);
  }catch(err){ writeFailed(err); }
});

/* ============================================================
   1-2 桌次名單
============================================================ */
/* 一行一位：姓名, 桌次, 備註
   Excel 貼過來可能是 Tab 分隔，全形逗號也一併接受 */
function parseSeatRows(text){
  const rows = [], bad = [];
  text.split(/\r?\n/).forEach((line, i)=>{
    const raw = line.trim();
    if(!raw) return;
    const parts = raw.split(/[,\t，]/).map(s => s.trim());
    const name  = parts[0];
    const table = parts[1];
    if(!name || !table){ bad.push(i + 1); return; }
    rows.push({
      name:  name.slice(0, 40),
      table: table.slice(0, 40),
      note:  parts.slice(2).filter(Boolean).join(' ').slice(0, 100),
    });
  });
  return { rows, bad };
}

/* ---------- 匯入名單的彈窗 ----------
   「取消匯入」＝放棄剛剛貼進來的這一份，所以要再問一次才真的關掉。 */
const seatModalMask = document.getElementById('adSeatModalMask');
const bulkEl = document.getElementById('adSeatBulk');

function openSeatModal(){
  seatModalMask.hidden = false;
  bulkEl.focus();
}

async function cancelSeatImport(){
  if(bulkEl.value.trim()){
    const ok = await confirmModal({
      title: '取消匯入',
      message: '要放棄剛剛貼進來的這一份名單嗎？關掉之後內容不會留著。',
      danger: true,
      confirmText: '放棄這份名單',
      cancelText: '繼續編輯',
    });
    if(!ok) return;
  }
  bulkEl.value = '';
  seatModalMask.hidden = true;
}

registerFormModal(seatModalMask, cancelSeatImport);
document.getElementById('adSeatImportOpen').addEventListener('click', openSeatModal);

/* ---------- 從排桌管理同步過來 ----------
   排桌管理排好的結果整份換掉這份名單。同樣的動作在「排桌管理」那一頁
   也有一顆（儲存後會問），這裡只是讓人在桌次名單這邊也按得到。 */
const seatSyncPlanBtn = document.getElementById('adSeatSyncPlan');
seatSyncPlanBtn.addEventListener('click', async ()=>{
  if(!window.SeatingPlan){ toast('還沒有排好的桌可以同步', true); return; }
  seatSyncPlanBtn.disabled = true;
  try{ await SeatingPlan.syncNow(); }
  finally{ seatSyncPlanBtn.disabled = false; }
});
document.getElementById('adSeatCancel').addEventListener('click', cancelSeatImport);

document.getElementById('adSeatImport').addEventListener('click', async ()=>{
  const { rows, bad } = parseSeatRows(bulkEl.value);
  if(!rows.length){
    toast('沒有讀到任何一行有效的名單（每行至少要有「姓名, 桌次」）', true);
    return;
  }
  const ok = await confirmModal({
    title: '匯入名單',
    message: `要匯入 ${rows.length} 位賓客嗎？（原本的名單會保留，這次是「加上去」）`,
  });
  if(!ok) return;
  try{
    await DataStore.importSeating(rows);
    bulkEl.value = '';
    seatModalMask.hidden = true;
    toast(bad.length
      ? `已匯入 ${rows.length} 位；第 ${bad.join('、')} 行格式不完整，已略過`
      : `已匯入 ${rows.length} 位`);
  }catch(err){ writeFailed(err); }
});

document.getElementById('adSeatClear').addEventListener('click', async ()=>{
  const n = DataStore.getSeating().length;
  if(!n){ toast('名單本來就是空的'); return; }
  const ok = await confirmModal({
    title: '清空整份名單',
    message: `確定要清空整份名單嗎？共 ${n} 位，刪掉就回不來了。`,
    danger: true,
    requirePhrase: '確認刪除',
  });
  if(!ok) return;
  try{
    await DataStore.wipeCollection('seating');
    seatModalMask.hidden = true;
    toast('名單已清空');
  }catch(err){ writeFailed(err); }
});

const seatListEl   = document.getElementById('adSeatList');
const seatFilterEl = document.getElementById('adSeatFilter');
const seatPager = pagerState('seating');

function renderSeatList(){
  if(!loadedOnce.has('seating')){
    document.getElementById('adSeatCount').textContent = '目前 — 位';
    seatListEl.innerHTML = skeletonHtml(4);
    return;
  }

  const all = DataStore.getSeating().filter(r => !isPendingDelete('seating', r.id));
  document.getElementById('adSeatCount').textContent = `目前 ${all.length} 位`;
  setPageSub('adSeatPageSub', `名單上有 <b>${all.length}</b> 位賓客`);

  const q = normKey(seatFilterEl.value);
  const filtered = q
    ? all.filter(r => normKey(r.name).includes(q) || normKey(r.table).includes(q))
    : all;

  if(!filtered.length){
    seatListEl.innerHTML = all.length
      ? emptyState({ title:'沒有符合的賓客', body:'換個名字或桌次再找一次。' })
      : emptyState({
          title: '還沒有桌次名單',
          body: '賓客在桌次頁輸入自己的名字，就查得到坐第幾桌。'
              + '名單可以一次貼進來，也可以從排桌管理同步過來。',
          action: { label:'匯入名單', id:'adSeatEmptyImport' },
        });
    renderPager(seatListEl, seatPager, 0, renderSeatList);
    return;
  }

  renderPager(seatListEl, seatPager, filtered.length, renderSeatList);
  const list = filtered.slice((seatPager.page - 1) * seatPager.size, seatPager.page * seatPager.size);

  seatListEl.innerHTML = list.map(r => `
    <div class="ad-item">
      <div class="ad-item-main">
        <span class="ad-item-title">${escapeHtml(r.name)}</span>
        <span class="ad-tag">${escapeHtml(r.table)}</span>
        ${r.note ? `<span class="ad-item-sub">${escapeHtml(r.note)}</span>` : ''}
      </div>
      <button class="ad-del" data-del-seat="${r.id}" type="button">刪除</button>
    </div>`).join('');
}

document.addEventListener('data:seating', renderSeatList);
seatFilterEl.addEventListener('input', ()=>{ seatPager.page = 1; renderSeatList(); });
seatFilterEl.addEventListener('search', ()=>{ seatPager.page = 1; renderSeatList(); });

seatListEl.addEventListener('click', async (e)=>{
  if(e.target.id === 'adSeatEmptyImport'){ openSeatModal(); return; }
  const id = e.target.dataset.delSeat;
  if(!id) return;
  const ok = await confirmModal({ title:'刪除賓客', message:'確定要把這位賓客從桌次名單移除嗎？' });
  if(!ok) return;
  scheduleUndoDelete('seating', id, '這位賓客', renderSeatList);
});

/* ============================================================
   2. 給你的信
   ------------------------------------------------------------
   畫面上只看得到已經寫好的信；「寫一封信」與「編輯」都開同一個彈窗。
============================================================ */
const lf = {
  modalMask:  document.getElementById('adLetterModalMask'),
  modalTitle: document.getElementById('adLetterModalTitle'),
  form:    document.getElementById('adLetterForm'),
  id:      document.getElementById('adLetterId'),
  terms:   document.getElementById('adLetterTerms'),
  title:   document.getElementById('adLetterTitle'),
  body:    document.getElementById('adLetterBody'),
  sign:    document.getElementById('adLetterSign'),
  isDef:   document.getElementById('adLetterDefault'),
  len:     document.getElementById('adLetterLen'),
  list:    document.getElementById('adLetterList'),
  filter:  document.getElementById('adLetterFilter'),
};

lf.body.addEventListener('input', ()=>{ lf.len.textContent = lf.body.value.length; });
liveValidate(lf.body, notBlank('信的內容'));

function resetLetterForm(){
  lf.form.reset();
  lf.id.value = '';
  lf.len.textContent = '0';
  clearFieldError(lf.body);
  clearFieldError(lf.terms);
}

function openLetterModal(b){
  resetLetterForm();
  if(b){
    lf.modalTitle.textContent = '編輯這封信';
    lf.id.value      = b.id;
    lf.terms.value   = (b.terms || []).join(', ');
    lf.title.value   = b.title || '';
    lf.body.value    = b.body  || '';
    lf.sign.value    = b.sign  || '';
    lf.isDef.checked = b.isDefault === true;
    lf.len.textContent = lf.body.value.length;
  }else{
    lf.modalTitle.textContent = '寫一封信';
  }
  lf.modalMask.hidden = false;
  lf.terms.focus();
}
function closeLetterModal(){ lf.modalMask.hidden = true; }

registerFormModal(lf.modalMask, closeLetterModal);
document.getElementById('adLetterAddBtn').addEventListener('click', ()=> openLetterModal(null));
document.getElementById('adLetterCancelBtn').addEventListener('click', closeLetterModal);

lf.form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const body = lf.body.value.trim();
  if(!lf.body._adValidate()){ lf.body.focus(); return; }

  const terms = lf.terms.value
    .split(/[,，\n]/).map(s => s.trim()).filter(Boolean).slice(0, 20)
    .map(s => s.slice(0, 40));

  if(!terms.length && !lf.isDef.checked){
    setFieldError(lf.terms, '請填專屬詞彙，或把這封設為通用信');
    toast('請填專屬詞彙，或把這封設為通用信', true);
    lf.terms.focus();
    return;
  }
  setFieldError(lf.terms, '');

  try{
    await DataStore.saveDoc('blessings', lf.id.value || null, {
      terms,
      title: lf.title.value.trim().slice(0, 60),
      body:  body.slice(0, 2000),
      sign:  lf.sign.value.trim().slice(0, 60),
      isDefault: lf.isDef.checked,
      time: Date.now(),
    });
    closeLetterModal();
    resetLetterForm();
    toast('信已儲存');
  }catch(err){ writeFailed(err); }
});

/* 通用信與指定信是兩種完全不同的信，混在一張清單裡分不出來，
   所以上面用 chip 分流。all / default（通用信）/ personal（指定信） */
let letterKind = 'all';
const letterChipsEl = document.getElementById('adLetterChips');

function isDefaultLetter(b){ return b.isDefault === true; }

function renderLetterChips(all){
  const n = {
    all: all.length,
    default: all.filter(isDefaultLetter).length,
    personal: all.filter(b => !isDefaultLetter(b)).length,
  };
  letterChipsEl.querySelectorAll('[data-letter-kind]').forEach(btn => {
    const k = btn.dataset.letterKind;
    btn.classList.toggle('is-on', k === letterKind);
    const label = k === 'all' ? '全部' : (k === 'default' ? '通用信' : '指定信');
    btn.textContent = `${label}（${n[k]}）`;
  });
}

function renderLetters(){
  if(!loadedOnce.has('blessings')){
    lf.list.innerHTML = skeletonHtml(3);
    return;
  }
  const all = DataStore.getBlessings().filter(b => !isPendingDelete('blessings', b.id));
  renderLetterChips(all);

  if(!all.length){
    setPageSub('adLetterPageSub', '賓客領到的那一封信，寫在這裡');
    lf.list.innerHTML = emptyState({
      title: '還沒有寫任何一封信',
      body: '賓客輸入自己的名字或專屬詞彙，就會領到你們留給他的那一封。'
          + '先寫一封通用信，沒對到詞彙的人也接得住。',
      action: { label:'寫一封信', id:'adLetterEmptyAddBtn' },
    });
    return;
  }

  const byKind = letterKind === 'all' ? all
    : all.filter(b => (letterKind === 'default') === isDefaultLetter(b));

  /* 關鍵字吃三個欄位：標題、專屬詞彙、內文。
     「詞彙」是最常拿來找的 —— 新人記得寫過給「伴娘」的那一封，
     但想不起來標題叫什麼。 */
  const q = normKey(lf.filter ? lf.filter.value : '');
  const list = !q ? byKind : byKind.filter(b =>
    normKey(b.title).includes(q)
    || normKey(b.body).includes(q)
    || (Array.isArray(b.terms) && b.terms.some(t => normKey(t).includes(q))));

  setPageSub('adLetterPageSub', list.length === all.length
    ? `共 <b>${all.length}</b> 封信`
    : `<b>${list.length}</b> 封符合條件（全部 ${all.length} 封）`);

  /* 搜尋沒東西、和這個分類本來就沒東西，是兩件事：
     前者要說「換個關鍵字」，後者要說「去寫一封」。 */
  if(!list.length && q){
    lf.list.innerHTML = emptyState({
      title: '沒有符合的信',
      body: '換個關鍵字再找一次，或把搜尋清掉。標題、專屬詞彙、內文都找得到。',
    });
    return;
  }

  if(!list.length){
    lf.list.innerHTML = letterKind === 'default'
      ? emptyState({
          title: '還沒有通用信',
          body: '沒對到任何詞彙的賓客現在會撲空 —— 一封通用信就能接住他們。',
          action: { label:'寫一封通用信', id:'adLetterEmptyAddBtn' },
        })
      : emptyState({
          title: '還沒有指定信',
          body: '指定信要填「專屬詞彙」，賓客輸入對到才領得到。適合寫給伴郎伴娘、家人。',
          action: { label:'寫一封指定信', id:'adLetterEmptyAddBtn' },
        });
    return;
  }

  /* 一封信一張卡、桌機兩張並排。信是要「讀」的東西 ——
     排成一列一行的清單時，每一封都只剩前半句，
     根本認不出來哪一封是給誰的。 */
  lf.list.innerHTML = list.map(b => {
    const body = String(b.body || '');
    const excerpt = body.slice(0, 90);
    return `
    <article class="ad-letter-card${isDefaultLetter(b) ? ' is-default' : ''}">
      <header class="ad-letter-head">
        <h3 class="ad-letter-title">${escapeHtml(b.title || '（沒有標題）')}</h3>
        <span class="ad-tag">${isDefaultLetter(b) ? '通用信' : '指定信'}</span>
      </header>
      <p class="ad-letter-terms">
        ${(Array.isArray(b.terms) && b.terms.length)
          ? `詞彙：${escapeHtml(b.terms.join('、'))}`
          : (isDefaultLetter(b) ? '不用對詞彙，沒對到的賓客就領這一封' : '沒有專屬詞彙')}
      </p>
      <p class="ad-letter-body">${escapeHtml(excerpt)}${body.length > 90 ? '…' : ''}</p>
      <footer class="ad-letter-foot">
        <span class="ad-letter-time">${fmtTime(b.time)}</span>
        <span class="ad-letter-acts">
          <button class="ad-edit" data-edit-letter="${b.id}" type="button">編輯</button>
          <button class="ad-del"  data-del-letter="${b.id}"  type="button">刪除</button>
        </span>
      </footer>
    </article>`;
  }).join('');
}
document.addEventListener('data:blessings', renderLetters);

letterChipsEl.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-letter-kind]');
  if(!btn) return;
  letterKind = btn.dataset.letterKind;
  renderLetters();
});

if(lf.filter){
  lf.filter.addEventListener('input', renderLetters);
  lf.filter.addEventListener('search', renderLetters);
}

lf.list.addEventListener('click', async (e)=>{
  if(e.target.id === 'adLetterEmptyAddBtn'){
    /* 從「通用信／指定信」那一格按進來時，先幫他把勾勾設成對的那一種 */
    openLetterModal(null);
    if(letterKind !== 'all') lf.isDef.checked = (letterKind === 'default');
    return;
  }
  const editId = e.target.dataset.editLetter;
  const delId  = e.target.dataset.delLetter;

  if(editId){
    const b = DataStore.getBlessings().find(x => x.id === editId);
    if(b) openLetterModal(b);
    return;
  }

  if(delId){
    const ok = await confirmModal({ title:'刪除這封信', message:'確定要刪掉這封信嗎？' });
    if(!ok) return;
    if(lf.id.value === delId){ closeLetterModal(); resetLetterForm(); }
    scheduleUndoDelete('blessings', delId, '這封信', renderLetters);
  }
});

/* ============================================================
   3. 自訂內容（首頁 Explore 區）
   ------------------------------------------------------------
   畫面上只看得到清單＋「新增自訂內容」；新增／編輯都用同一個彈窗，
   刪除也移進彈窗裡（清單列只留「編輯」）。
============================================================ */
const ef = {
  modalMask: document.getElementById('adExpModalMask'),
  modalTitle: document.getElementById('adExpModalTitle'),
  form:  document.getElementById('adExpForm'),
  id:    document.getElementById('adExpId'),
  title: document.getElementById('adExpTitle'),
  sub:   document.getElementById('adExpSub'),
  kind:  document.getElementById('adExpKind'),
  url:   document.getElementById('adExpUrl'),
  body:  document.getElementById('adExpBody'),
  order: document.getElementById('adExpOrder'),
  urlBox:  document.getElementById('adExpUrlBox'),
  bodyBox: document.getElementById('adExpBodyBox'),
  list:  document.getElementById('adExpList'),
  cancelBtn: document.getElementById('adExpCancelBtn'),
  deleteBtn: document.getElementById('adExpDeleteBtn'),
};

/* 選了「開啟連結」就只問網址，選了「跳出說明」就只問內文 */
function syncKindFields(){
  const isLink = ef.kind.value === 'link';
  ef.urlBox.hidden  = !isLink;
  ef.bodyBox.hidden = isLink;
}
ef.kind.addEventListener('change', syncKindFields);
syncKindFields();

liveValidate(ef.title, notBlank('內容標題'));
liveValidate(ef.url, (v)=>{
  if(ef.kind.value !== 'link') return '';
  if(!v.trim()) return '連結網址不能是空的';
  return urlOrBlank(v);
});
liveValidate(ef.body, (v)=> ef.kind.value === 'popup' ? notBlank('彈出視窗內文')(v) : '');

function openExpModal(it){
  ef.form.reset();
  [ef.title, ef.url, ef.body].forEach(clearFieldError);

  if(it){
    ef.modalTitle.textContent = '編輯自訂內容';
    ef.id.value    = it.id;
    ef.title.value = it.title || '';
    ef.sub.value   = it.sub || '';
    ef.kind.value  = it.kind === 'link' ? 'link' : 'popup';
    ef.url.value   = it.url || '';
    ef.body.value  = it.body || '';
    ef.order.value = String(it.order ?? 0);
    ef.deleteBtn.hidden = false;
  }else{
    ef.modalTitle.textContent = '新增自訂內容';
    ef.id.value = '';
    ef.order.value = String(DataStore.getExplore().length + 1);
    ef.deleteBtn.hidden = true;
  }
  syncKindFields();
  ef.modalMask.hidden = false;
  ef.title.focus();
}
function closeExpModal(){ ef.modalMask.hidden = true; }

registerFormModal(ef.modalMask, closeExpModal);
document.getElementById('adExpAddBtn').addEventListener('click', ()=> openExpModal(null));
ef.cancelBtn.addEventListener('click', closeExpModal);

ef.deleteBtn.addEventListener('click', async ()=>{
  const id = ef.id.value;
  if(!id) return;
  const ok = await confirmModal({ title:'刪除自訂內容', message:'確定要刪掉這筆自訂內容嗎？' });
  if(!ok) return;
  closeExpModal();
  scheduleUndoDelete('explore', id, '這筆自訂內容', renderExplore);
});

ef.form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const title = ef.title.value.trim();

  const kind = ef.kind.value === 'link' ? 'link' : 'popup';
  const url  = ef.url.value.trim();
  const body = ef.body.value.trim();

  const checks = [ef.title, kind === 'link' ? ef.url : ef.body];
  const bad = checks.find(el => !el._adValidate());
  if(bad){ bad.focus(); return; }

  try{
    await DataStore.saveDoc('explore', ef.id.value || null, {
      title: title.slice(0, 40),
      sub:   ef.sub.value.trim().slice(0, 120),
      kind,
      url:   kind === 'link' ? url.slice(0, 500) : '',
      body:  kind === 'popup' ? body.slice(0, 2000) : '',
      order: Number(ef.order.value) || 0,
      time:  Date.now(),
    });
    closeExpModal();
    toast('已儲存');
  }catch(err){ writeFailed(err); }
});

function renderExplore(){
  if(!loadedOnce.has('explore')){
    ef.list.innerHTML = skeletonHtml(2);
    return;
  }
  const list = DataStore.getExplore().filter(it => !isPendingDelete('explore', it.id));
  if(!list.length){
    ef.list.innerHTML = emptyState({
      title: '還沒有自訂內容',
      body: '接駁車時刻、電子紅包連結、現場活動怎麼玩…我們沒問到的，都可以從這裡加上去，'
          + '它會出現在賓客首頁的下半部。',
      action: { label:'新增自訂內容', id:'adExpEmptyAddBtn' },
    });
    return;
  }
  ef.list.innerHTML = list.map(it => `
    <div class="ad-item">
      <div class="ad-item-main">
        <span class="ad-item-title">${escapeHtml(it.title)}</span>
        <span class="ad-tag">${it.kind === 'link' ? '連結' : '彈出視窗'}</span>
        ${it.sub ? `<span class="ad-item-sub">${escapeHtml(it.sub)}</span>` : ''}
        <span class="ad-item-sub">${escapeHtml(
          it.kind === 'link' ? (it.url || '') : (it.body || '').slice(0, 48)
        )}</span>
      </div>
      <div class="ad-item-actions">
        <span class="ad-order">#${it.order ?? 0}</span>
        <button class="ad-edit" data-edit-exp="${it.id}" type="button">編輯</button>
      </div>
    </div>`).join('');
}
document.addEventListener('data:explore', renderExplore);

ef.list.addEventListener('click', (e)=>{
  if(e.target.id === 'adExpEmptyAddBtn'){ openExpModal(null); return; }
  const editId = e.target.dataset.editExp;
  if(!editId) return;
  const it = DataStore.getExplore().find(x => x.id === editId);
  if(it) openExpModal(it);
});

/* ============================================================
   Dress Code：色票與參考圖
   ------------------------------------------------------------
   「大地色系」四個字，十個人會穿出十種顏色。所以這一區讓新人
   直接把顏色與照片指出來，賓客那一頁畫成色塊與參考圖。

   兩份資料分開放，理由是大小：
     色票  dressCodeColors  站台文件上的一個字串陣列（最多 4 個）
     參考圖 dressImages     子集合，一張一份文件（最多 5 張）
   五張 data URL 塞進站台文件會直接撞上 Firestore 的 1MB 上限，
   所以照 seatingImages 那一套辦。

   兩者都是「選好就存」，不進 adSiteForm 的未儲存追蹤 ——
   和旁邊的交通圖片同一個規矩，欄位旁邊也寫了同一句話。
============================================================ */
const DRESS_COLOR_MAX = 4;
const DRESS_IMG_MAX = 5;
/* 預設攤開三格白色，第四格是「＋」。
   一格都不給的話，新人不會知道這裡可以放顏色。 */
const DRESS_COLOR_DEFAULT = ['#FFFFFF', '#FFFFFF', '#FFFFFF'];
/* 站台文件跟一堆文字欄位共用，參考圖壓得比桌次圖小一點 */
const DRESS_IMG_MAX_BYTES = 300000;

const dressColorsEl = document.getElementById('adDressColors');
const dressImgsEl   = document.getElementById('adDressImgs');
const dressImgFile  = document.getElementById('adDressImgFile');
const dressImgCount = document.getElementById('adDressImgCount');

/* #abc → #AABBCC；認不得的一律當白色。
   顏色是要畫在賓客那一頁上的，格式在這裡就切乾淨，
   規則語言檢查不了陣列裡的每一格（見 firestore.rules）。 */
function normHex(v){
  const s = String(v || '').trim();
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if(short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();
  const full = /^#?([0-9a-f]{6})$/i.exec(s);
  return full ? `#${full[1].toUpperCase()}` : '#FFFFFF';
}

/* 存好的那一份；還沒存過就用預設的三格白 */
function dressColors(){
  const raw = siteData().dressCodeColors;
  if(!Array.isArray(raw) || !raw.length) return DRESS_COLOR_DEFAULT.slice();
  return raw.slice(0, DRESS_COLOR_MAX).map(normHex);
}

async function saveDressColors(list){
  const rows = list.slice(0, DRESS_COLOR_MAX).map(normHex);
  await runSave(null, async ()=>{
    await DataStore.saveSiteFields({ dressCodeColors: rows });
    renderDressColors();
    toast('顏色已更新（這一區不用按下面的儲存）');
  });
}

function renderDressColors(){
  if(!dressColorsEl) return;
  const list = dressColors();

  const swatches = list.map((hex, i) => `
    <div class="ad-swatch" data-swatch="${i}">
      <input class="ad-swatch-pick" type="color" value="${escapeHtml(hex)}"
             data-swatch-input="${i}" aria-label="第 ${i + 1} 個顏色">
      <span class="ad-swatch-hex">${escapeHtml(hex)}</span>
      ${list.length > 1
        ? `<button class="ad-swatch-del" type="button" data-swatch-del="${i}"
                   aria-label="移除第 ${i + 1} 個顏色">✕</button>`
        : ''}
    </div>`).join('');

  /* 四個用完之前，最後面永遠有一顆「＋」；點了直接跳顏色選擇器 */
  const add = list.length < DRESS_COLOR_MAX
    ? `<div class="ad-swatch is-add">
         <input class="ad-swatch-pick" type="color" value="#FFFFFF"
                data-swatch-add aria-label="新增一個顏色">
         <span class="ad-swatch-plus" aria-hidden="true">＋</span>
       </div>`
    : '';

  dressColorsEl.innerHTML = swatches + add;
}

if(dressColorsEl){
  /* change 而不是 input：拖曳選色時 input 會一路狂送，
     change 只在選擇器關起來（真的選定了）才觸發一次 */
  dressColorsEl.addEventListener('change', (e)=>{
    const el = e.target.closest('.ad-swatch-pick');
    if(!el) return;
    const list = dressColors();
    if(el.hasAttribute('data-swatch-add')){
      if(list.length >= DRESS_COLOR_MAX) return;
      saveDressColors([...list, el.value]);
      return;
    }
    const i = Number(el.dataset.swatchInput);
    if(!Number.isInteger(i) || !list[i]) return;
    list[i] = el.value;
    saveDressColors(list);
  });

  dressColorsEl.addEventListener('click', async (e)=>{
    const del = e.target.closest('[data-swatch-del]');
    if(!del) return;
    const list = dressColors();
    const i = Number(del.dataset.swatchDel);
    if(!Number.isInteger(i) || !list[i]) return;
    list.splice(i, 1);
    await saveDressColors(list);
  });
}

/* ---------- 參考圖 ---------- */
function dressImgList(){
  return DataStore.getDressImages().filter(it => !isPendingDelete('dressImages', it.id));
}

function renderDressImages(){
  if(!dressImgsEl) return;
  const list = dressImgList();

  dressImgsEl.innerHTML = list.length
    ? list.map((it, i) => `
      <figure class="ad-dressimg" data-dressimg="${escapeHtml(it.id)}">
        <img src="${escapeHtml(it.img)}" alt="Dress Code 參考圖 ${i + 1}">
        ${i === 0 ? '<figcaption class="ad-dressimg-tag">預設顯示</figcaption>' : ''}
        <div class="ad-dressimg-acts">
          <button class="ad-edit" type="button" data-dressimg-move="up"
                  aria-label="往前移"${i === 0 ? ' disabled' : ''}>←</button>
          <button class="ad-edit" type="button" data-dressimg-move="down"
                  aria-label="往後移"${i === list.length - 1 ? ' disabled' : ''}>→</button>
          <button class="ad-del" type="button" data-dressimg-del
                  aria-label="刪除這張參考圖">刪除</button>
        </div>
      </figure>`).join('')
    : '<div class="ad-empty">還沒有參考圖</div>';

  if(dressImgCount){
    dressImgCount.textContent = list.length
      ? `${list.length} / ${DRESS_IMG_MAX} 張`
      : '';
  }
  const addBtn = document.getElementById('adDressImgAdd');
  if(addBtn) addBtn.classList.toggle('is-disabled', list.length >= DRESS_IMG_MAX);
}

async function uploadDressImages(files){
  const picked = pickImageFiles(files);
  if(!picked.length){
    toast('這幾個檔案不是圖片（支援 JPG／PNG／WebP／HEIC）', true);
    return;
  }
  const room = DRESS_IMG_MAX - dressImgList().length;
  if(room <= 0){
    toast(`參考圖最多 ${DRESS_IMG_MAX} 張，先刪掉一張再上傳`, true);
    return;
  }
  const list = picked.slice(0, room);
  if(picked.length > room) toast(`最多 ${DRESS_IMG_MAX} 張，只會收前 ${room} 張`, true);

  const field = document.getElementById('adDressImgField');
  if(field) field.classList.add('is-saving');
  const busy = showToast('圖片上傳中…', { duration: 60000 });

  let done = 0;
  const fails = [];
  const base = dressImgList().length;
  for(const file of list){
    try{
      const img = await shrinkImage(file, DRESS_IMG_MAX_BYTES, 1200);
      await DataStore.saveDoc('dressImages', null, {
        img, order: base + done + 1, time: Date.now(),
      });
      done++;
    }catch(err){
      fails.push({ file, err, text: uploadErrorText(file, err) });
    }
  }

  busy.dismiss();
  if(field) field.classList.remove('is-saving');
  if(dressImgFile) dressImgFile.value = '';
  if(done) toast(`已上傳 ${done} 張參考圖（這一區不用按下面的儲存）`);
  reportUploadFails(fails, ()=> uploadDressImages(fails.map(f => f.file)));
  renderDressImages();
}

if(dressImgFile){
  dressImgFile.addEventListener('change', ()=> uploadDressImages(dressImgFile.files));
}

if(dressImgsEl){
  dressImgsEl.addEventListener('click', async (e)=>{
    const card = e.target.closest('[data-dressimg]');
    if(!card) return;
    const id = card.dataset.dressimg;

    const move = e.target.closest('[data-dressimg-move]');
    if(move){
      const list = dressImgList();
      const i = list.findIndex(x => x.id === id);
      const to = move.dataset.dressimgMove === 'up' ? i - 1 : i + 1;
      if(i < 0 || to < 0 || to >= list.length) return;
      const next = list.map(x => x.id);
      next.splice(to, 0, next.splice(i, 1)[0]);
      await saveOrder('dressImages', list, next, renderDressImages);
      return;
    }

    if(e.target.closest('[data-dressimg-del]')){
      const ok = await confirmModal({
        title: '刪除參考圖',
        message: '確定要刪掉這張 Dress Code 參考圖嗎？',
      });
      if(!ok) return;
      scheduleUndoDelete('dressImages', id, '參考圖', renderDressImages);
    }
  });
}

document.addEventListener('data:dressImages', ()=> renderDressImages());

/* ============================================================
   4. 大廳內容（寫回 sites/{siteId} 的文案欄位）
   ------------------------------------------------------------
   這一頁改的不是子集合，而是站台文件本身。
   規則只放行白名單內的欄位（地點、dress code、流程…），
   status／ownerEmails／pages 這些「規則自己拿來判斷的欄位」寫不進去 ——
   否則等於讓新人自己開後門。
============================================================ */
const sf = {
  form:      document.getElementById('adSiteForm'),
  title:     document.getElementById('adCoupleTitle'),
  titleLen:  document.getElementById('adCoupleTitleLen'),
  groomHost: document.getElementById('adGroomHost'),
  brideHost: document.getElementById('adBrideHost'),
  venue:     document.getElementById('adVenueName'),
  addr:      document.getElementById('adVenueAddress'),
  map:       document.getElementById('adVenueMapUrl'),
  eventTime: document.getElementById('adEventTime'),
  eventTimeOff: document.getElementById('adEventTimeOff'),
  transitPub:  document.getElementById('adTransportPublic'),
  transitPark: document.getElementById('adTransportParking'),
  dress:     document.getElementById('adDressCode'),
  gift:      document.getElementById('adGiftNote'),
  story:     document.getElementById('adStory'),
  tags:      document.getElementById('adHashtags'),
};

function siteData(){ return (window.SITE && window.SITE.data) || {}; }

const SITE_GUIDE_KEYS = ['transit', 'parking', 'dress', 'gift'];
const SITE_GUIDE_FLAGS = {
  transit: 'transportPublicEnabled',
  parking: 'transportParkingEnabled',
  dress: 'dressCodeEnabled',
  gift: 'giftNoteEnabled',
};
let wzGuideOn = null;

function siteGuideHasContent(key){
  const d = siteData();
  switch(key){
    case 'transit': return !!(d.transportPublic || d.transportPublicImg);
    case 'parking': return !!(d.transportParking || d.transportParkingImg);
    case 'dress': return !!(d.dressCode
      || (Array.isArray(d.dressCodeColors) && d.dressCodeColors.length)
      || dressImgList().length);
    case 'gift': return !!d.giftNote;
    default: return false;
  }
}

function siteGuideIsOn(key){
  const flag = siteData()[SITE_GUIDE_FLAGS[key]];
  return typeof flag === 'boolean' ? flag : siteGuideHasContent(key);
}

function siteGuideSnapshot(){
  if(wzGuideOn){
    return SITE_GUIDE_KEYS.map(key => wzGuideOn.has(key));
  }
  return SITE_GUIDE_KEYS.map(siteGuideIsOn);
}

/* eventDate 存回去之後，window.SITE.data.eventDate 會被就地換成一個
   一般的 JS Date（不是 Firestore Timestamp），兩種都可能出現，統一轉成 Date */
function toJsDate(v){
  if(!v) return null;
  if(typeof v.toDate === 'function') return v.toDate();
  if(v instanceof Date) return v;
  return null;
}

/* 把「某個時區裡的年月日時分」換算成正確的 UTC 時間點。
   先假設是 UTC，看它在目標時區實際幾點，再用差值修正一次 ——
   這樣就不用自己處理日光節約時間之類的偏移細節。 */
function zonedTimeToDate(y, m, d, hh, mm, tz){
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const p = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit',
  }).formatToParts(guess).forEach(x => { p[x.type] = x.value; });
  const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return new Date(guess.getTime() + (guess.getTime() - asIfUtc));
}

/* 大廳上的稱呼限 20 個「字」。
   emoji 之類的字元在 JS 裡佔兩格，用 [...str] 拆成字元陣列才數得準
   —— 和 Security Rules 的 size() 算法一致。 */
const COUPLE_TITLE_MAX = 20;
function clampTitle(s){
  return [...String(s || '').trim()].slice(0, COUPLE_TITLE_MAX).join('');
}

sf.title.addEventListener('input', ()=>{
  sf.titleLen.textContent = [...sf.title.value].length;
});
liveValidate(sf.map, urlOrBlank);

/* 標題留白的話，前台會退回兩位的名字 —— 直接把這個預設值填進欄位裡，
   新人一打開就看得到實際會顯示的內容，不用自己想像空白會變成什麼 */
function defaultCoupleTitle(){
  return clampTitle((window.WED && window.WED.couple) || '');
}

/* ---------- 交通資訊：大眾運輸／停車各可以配一張圖 ----------
   選了就馬上壓縮上傳、存回站台文件，跟桌次圖同一套邏輯，
   只是這裡跟很多文字欄位共用同一份文件，圖片刻意壓得更小一點。 */
const TRANSPORT_IMG_MAX_BYTES = 150000;

function setupTransportImageField(key, fileId, prevId, clearId){
  const fileEl  = document.getElementById(fileId);
  const prevEl  = document.getElementById(prevId);
  const clearEl = document.getElementById(clearId);

  function render(){
    const val = siteData()[key] || '';
    prevEl.src = val;
    prevEl.hidden = !val;
    clearEl.hidden = !val;
  }

  fileEl.addEventListener('change', async ()=>{
    const file = fileEl.files && fileEl.files[0];
    fileEl.value = '';
    if(!file) return;
    if(!pickImageFiles([file]).length){
      toast('這不是圖片檔（支援 JPG／PNG／WebP／HEIC）', true);
      return;
    }
    /* 這一顆是 <label>，裡面包著 <input type="file">，
       不能像一般按鈕那樣換 textContent（會把 input 一起砍掉），
       所以狀態走 toast 與欄位本身的 is-saving 樣式 */
    const field = fileEl.closest('.ad-img-field');
    if(field) field.classList.add('is-saving');
    const busy = showToast('圖片上傳中…', { duration: 60000 });
    await runSave(null, async ()=>{
      const img = await shrinkImage(file, TRANSPORT_IMG_MAX_BYTES, 1000);
      await DataStore.saveSiteFields({ [key]: img });
      render();
      toast('圖片已更新（這一欄不用按下面的儲存，選好就存起來了）');
    });
    busy.dismiss();
    if(field) field.classList.remove('is-saving');
  });

  clearEl.addEventListener('click', async (e)=>{
    await runSave(e.currentTarget, async ()=>{
      await DataStore.saveSiteFields({ [key]: '' });
      render();
      toast('已移除圖片');
    }, { savingText:'移除中…' });
  });

  return render;
}

const renderTransportPublicImg = setupTransportImageField(
  'transportPublicImg', 'adTransportPublicImgFile', 'adTransportPublicImgPrev', 'adTransportPublicImgClear');
const renderTransportParkingImg = setupTransportImageField(
  'transportParkingImg', 'adTransportParkingImgFile', 'adTransportParkingImgPrev', 'adTransportParkingImgClear');

function fillSiteForm(){
  const d = siteData();
  sf.title.value = d.coupleTitle || defaultCoupleTitle();
  sf.titleLen.textContent = [...sf.title.value].length;
  sf.groomHost.value = d.groomHost || '';
  sf.brideHost.value = d.brideHost || '';
  sf.venue.value = d.venueName    || '';
  sf.addr.value  = d.venueAddress || '';
  sf.map.value   = d.venueMapUrl  || '';

  const ev = toJsDate(d.eventDate);
  sf.eventTime.disabled = !ev;
  sf.eventTimeOff.hidden = !!ev;
  if(ev){
    const tp = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: d.timezone || 'Asia/Taipei', hour12:false, hour:'2-digit', minute:'2-digit',
    }).formatToParts(ev).forEach(x => { tp[x.type] = x.value; });
    sf.eventTime.value = `${tp.hour}:${tp.minute}`;
  }else{
    sf.eventTime.value = '';
  }

  sf.transitPub.value  = d.transportPublic  || '';
  sf.transitPark.value = d.transportParking || '';
  renderTransportPublicImg();
  renderTransportParkingImg();
  sf.dress.value = d.dressCode    || '';
  /* 色票與參考圖是「選好就存」，不進未儲存追蹤（和交通圖片同一個規矩），
     但每次重填表單時都要跟著畫成資料庫現在那一份 */
  renderDressColors();
  renderDressImages();
  sf.gift.value  = d.giftNote     || '';
  sf.story.value = d.story        || '';
  sf.tags.value  = Array.isArray(d.hashtags) ? d.hashtags.join(', ') : '';

  /* 出席回覆的「表單資訊」列的就是這些欄位，改完要跟著重畫；
     首頁的上手指南是拿同一份資料判斷「這一步做完了沒」，一起更新；
     婚禮資訊總覽的六張卡也是同一份資料算出來的 */
  renderRsvpFormInfo();
  renderHome();
  if(typeof wzRenderHome === 'function') wzRenderHome();
  siteFormBaseline = siteFormSnapshot();
  syncSiteDirtyUI();
}
/* 「還原成目前的內容」在改版後沒有自己的按鈕了：每一階段底部只有
   「上一步」與「儲存並繼續」兩顆，第三顆 ghost 只會稀釋主要動作。
   要丟掉沒存的內容，離開那一階段再回來就是（草稿仍在 localStorage，
   下次進後台時 offerSiteDraft() 會問要不要接回）。 */

/* ---------- 有沒有還沒存的變更 ----------
   這一頁在手機上要捲 5–6 個螢幕高，中途沒有自動存檔，
   切到別的分頁、重新整理都會直接消失。所以：
     1. 底部的儲存列會說「有 N 處還沒儲存」
     2. 切分頁／關頁面前問一句
     3. 每 1.5 秒把草稿寫進 localStorage，回來時可以接續
   （交通圖片是例外：選了就立刻上傳存檔，欄位旁邊有寫。） */
const SITE_DRAFT_KEY = 'siteForm.draft';
/* 多活動時，時間與地點是活動卡的（那幾欄整段收起來、只當鏡像），
   所以它們不進這張表單的未儲存追蹤，也不會被這張表單存回去 */
const siteFields = ()=> [sf.title, sf.groomHost, sf.brideHost,
  ...(multiEventOn() ? [] : [sf.venue, sf.addr, sf.map, sf.eventTime]),
  sf.transitPub, sf.transitPark, sf.dress, sf.gift, sf.story, sf.tags];

let siteFormBaseline = '';
let siteDraftTimer = 0;

function siteFormSnapshot(){
  return JSON.stringify([
    ...siteFields().map(el => (el ? el.value : '')),
    ...siteGuideSnapshot(),
  ]);
}
function siteFormDirty(){ return siteFormSnapshot() !== siteFormBaseline; }

function markSiteFormClean(){
  siteFormBaseline = siteFormSnapshot();
  LS.remove(SITE_DRAFT_KEY);
  syncSiteDirtyUI();
}

function syncSiteDirtyUI(){
  const note = document.getElementById('adSiteDirty');
  const btn  = document.getElementById('adSiteSave');
  const d = siteFormDirty();
  if(note){
    note.textContent = d ? '有還沒儲存的變更' : '目前都很好';
    note.classList.toggle('is-dirty', d);
  }
  if(btn) btn.classList.toggle('is-dirty', d);
  /* 新人看到的是階段底部那一列（<form> 本身在畫面上是收起來的） */
  if(typeof wzSyncStepBar === 'function') wzSyncStepBar();
}

function scheduleSiteDraft(){
  clearTimeout(siteDraftTimer);
  siteDraftTimer = setTimeout(()=>{
    if(siteFormDirty()) LS.set(SITE_DRAFT_KEY, { at: Date.now(), values: siteFormSnapshot() });
  }, 1500);
}

/* 欄位現在分散在六個階段裡，不再全部包在 <form> 裡面 ——
   所以 input 事件掛在整個分頁上，而不是 sf.form 上。
   （sf.form 只剩下 submit 與那顆儲存鈕，其餘一字未改。） */
const lobbyPanelEl = document.querySelector('.ad-panel[data-panel="lobby"]');
lobbyPanelEl?.addEventListener('input', ()=>{
  syncSiteDirtyUI();
  scheduleSiteDraft();
});

/* 切到別的分頁時提醒一聲 —— activateTab 原本只是換個 class，
   走掉就是走掉，一句話都沒有 */
window.addEventListener('hashchange', ()=>{
  if(!siteFormDirty()) return;
  /* 還留在同一頁（例如只是切到「當日流程」再切回來）就不用囉嗦 */
  const h = parseHash();
  if(h.tab === 'lobby') return;
  showToast('婚禮資訊還有沒儲存的變更，回去按「儲存並繼續」才會存進去', {
    isError: true,
    duration: 6000,
    actionLabel: '回去存',
    onAction(){ location.hash = 'lobby'; },
  });
});
window.addEventListener('beforeunload', (e)=>{
  if(!siteFormDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'hidden' && siteFormDirty()){
    LS.set(SITE_DRAFT_KEY, { at: Date.now(), values: siteFormSnapshot() });
  }
});

/* 上次沒存完的內容：填完表單之後才問，不然會被 fillSiteForm 蓋掉 */
async function offerSiteDraft(){
  const d = LS.get(SITE_DRAFT_KEY, null);
  if(!d || !d.values || d.values === siteFormBaseline) return;
  const ok = await confirmModal({
    title: '有一份沒存完的婚禮資訊',
    message: `這台裝置在 ${fmtTime(d.at)} 改過婚禮資訊但沒有儲存。要接回那一份嗎？`,
    confirmText: '接回來',
    cancelText: '用目前存好的',
  });
  if(!ok){ LS.remove(SITE_DRAFT_KEY); return; }
  try{
    const vals = JSON.parse(d.values);
    const fields = siteFields();
    /* 欄位數對不上＝那份草稿是在不同的設定下存的（例如後來開了多活動），
       照順序硬塞會把值填到別的欄位去 */
    if(!Array.isArray(vals)
      || (vals.length !== fields.length && vals.length !== fields.length + SITE_GUIDE_KEYS.length)) return;
    fields.forEach((el, i) => { if(el) el.value = vals[i] ?? el.value; });
    if(vals.length === fields.length + SITE_GUIDE_KEYS.length){
      wzGuideOn = new Set(SITE_GUIDE_KEYS.filter((_, i) => vals[fields.length + i] === true));
      if(wzStep === 5) wzRenderGuides();
    }
  }catch{ return; }
  syncSiteDirtyUI();
  toast('已接回上次沒存完的內容，記得按「儲存並繼續」');
}

/* 整張表單存回站台文件。
   欄位散在六個階段裡，但**存的一律是完整的一份**（每一欄都還在 DOM 上，
   只是隱藏著）—— 和改版前按一次「儲存婚禮資訊」寫進去的內容一模一樣，
   所以不管新人現在停在哪一個階段，存下去的結果都不會少一塊。
   回傳 true／false 給精靈判斷「可不可以進到下一階段」。 */
async function saveSiteForm(btn){
  const map = sf.map.value.trim();
  if(!sf.map._adValidate()){
    wzGoField(sf.map);
    return false;
  }

  /* hashtag 沒寫 # 就自動補上，大廳才不會出現光禿禿的字；最多 3 個 */
  const hashtags = sf.tags.value
    .split(/[,，\s]+/).map(s => s.trim()).filter(Boolean).slice(0, 3)
    .map(s => (s.startsWith('#') ? s : `#${s}`).slice(0, 40));

  const patch = {
    coupleTitle:      clampTitle(sf.title.value),
    groomHost:        sf.groomHost.value.trim().slice(0, 40),
    brideHost:        sf.brideHost.value.trim().slice(0, 40),
    transportPublic:  sf.transitPub.value.trim().slice(0, 500),
    transportParking: sf.transitPark.value.trim().slice(0, 500),
    dressCode:        sf.dress.value.trim().slice(0, 500),
    giftNote:         sf.gift.value.trim().slice(0, 500),
    story:            sf.story.value.trim().slice(0, 2000),
    hashtags,
  };
  const guideSnapshot = siteGuideSnapshot();
  SITE_GUIDE_KEYS.forEach((key, index) => {
    patch[SITE_GUIDE_FLAGS[key]] = guideSnapshot[index];
  });

  /* 多活動時，時間與地點在活動卡上改（那幾欄在這一頁只是鏡像），
     這張表單就不要再寫一次 —— 兩邊都寫得動的欄位一定會對不起來 */
  const d = siteData();
  if(!multiEventOn()){
    patch.venueName    = sf.venue.value.trim().slice(0, 80);
    patch.venueAddress = sf.addr.value.trim().slice(0, 200);
    patch.venueMapUrl  = map.slice(0, 500);
  }

  /* 只換「幾點開始」，日期沿用原本已經定好的那一天 */
  const ev = toJsDate(d.eventDate);
  if(ev && !multiEventOn() && sf.eventTime.value){
    const tz = d.timezone || 'Asia/Taipei';
    const dp = {};
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit',
    }).formatToParts(ev).forEach(x => { dp[x.type] = x.value; });
    const [hh, mm] = sf.eventTime.value.split(':').map(Number);
    patch.eventDate = zonedTimeToDate(+dp.year, +dp.month, +dp.day, hh, mm, tz);
  }

  return runSave(btn || document.getElementById('adSiteSave'), async ()=>{
    await DataStore.saveSiteFields(patch);
    fillSiteForm();
    markSiteFormClean();
  });
}

sf.form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  if(await saveSiteForm()) toast('婚禮資訊存好了，賓客那一頁重新整理就看得到');
});

/* ---------- 04 婚禮流程 ----------
   一筆一列的時間軸，順序就是大廳時間軸的顯示順序（不依時間重排）。

   ---------- 改版前後 ----------
   原本是「一列三個輸入框」整疊攤在畫面上：十筆流程就是三十個輸入框，
   新人要先看懂欄位長相才知道自己在填什麼，刪除鈕還和內容擠在同一列。

   現在畫面上是**讀得懂的時間軸**（10:00 賓客入場），要改內容才長出
   一組 inline form —— 新增與編輯共用同一組，所以同一時間最多一組輸入框。
   刪除收進 ⋯ 裡（和婚禮小卡、時光展同一套 rowMenu）。

   草稿仍然是「按了儲存並繼續才算數」：schDraft 是畫面上的那一份，
   siteSchedule() 是資料庫裡的那一份，兩份不一樣就是有未儲存的變更。 */
const schListEl = document.getElementById('adSchList');
const schEditEl = document.getElementById('adSchEdit');

function siteSchedule(){
  const s = siteData().schedule;
  return Array.isArray(s) ? s : [];
}

/* 一列的清洗：三欄各自的長度上限和送出前那一份一致 */
function cleanSchRow(r){
  return {
    time:  String((r && r.time)  || '').trim().slice(0, 20),
    title: String((r && r.title) || '').trim().slice(0, 40),
    desc:  String((r && r.desc)  || '').trim().slice(0, 80),
  };
}

/* 畫面上的那一份。id 只是拖曳與 ⋯ 選單要認得出「這是哪一列」，不寫進資料庫 */
let schRowSeq = 0;
let schDraft = [];
/* 正在編輯哪一列（null＝正在新增，undefined／''＝沒有在編輯） */
let schEditId = '';

function schSetDraft(list){
  schDraft = (Array.isArray(list) ? list : []).map(r => ({
    _id: `s${++schRowSeq}`, ...cleanSchRow(r),
  }));
}

function schDirty(){
  const saved = JSON.stringify(siteSchedule().map(cleanSchRow));
  const now   = JSON.stringify(schDraft.map(cleanSchRow));
  return saved !== now;
}

function schRowHtml(it){
  return `
    <div class="ad-sch-row" data-id="${escapeHtml(it._id)}" data-sch="${escapeHtml(it._id)}">
      <button class="ad-drag-handle" type="button" aria-label="拖曳調整順序">⠿</button>
      <div class="ad-sch-time">${escapeHtml(it.time || '—')}</div>
      <div class="ad-sch-dot" aria-hidden="true"></div>
      <div class="ad-sch-main">
        <div class="ad-sch-title">${escapeHtml(it.title || '（還沒填名稱）')}</div>
        ${it.desc ? `<div class="ad-sch-desc">${escapeHtml(it.desc)}</div>` : ''}
      </div>
      ${rowMenuBtn('sch', it._id)}
    </div>`;
}

/* 草稿載進來了沒。精靈重進 04 時要接回新人還沒存的那一份，
   而不是每次都從資料庫重讀（那等於把他剛打的東西洗掉） */
let schLoaded = false;

function renderSchedule(list){
  if(Array.isArray(list)){ schSetDraft(list); schLoaded = true; }
  if(!schListEl) return;
  schListEl.innerHTML = schDraft.length
    ? schDraft.map(schRowHtml).join('')
    : emptyState({
        title: '還沒有流程',
        body: '賓客那一頁現在會顯示「流程稍後公布，敬請期待」。',
      });
  syncSchDirty();
}

/* 流程也是「按了儲存才算數」，所以那顆按鈕要看得出來還沒存 */
function syncSchDirty(){
  if(typeof wzSyncStepBar === 'function') wzSyncStepBar();
}

/* ---------- 新增／編輯共用的 inline form ---------- */
const schF = {
  time:  document.getElementById('adSchTime'),
  title: document.getElementById('adSchTitle'),
  desc:  document.getElementById('adSchDesc'),
  ok:    document.getElementById('adSchOk'),
  addRow: document.getElementById('adSchAddRow'),
};

function openSchEdit(id){
  if(!schEditEl) return;
  const it = id ? schDraft.find(x => x._id === id) : null;
  schEditId = it ? it._id : null;
  schF.time.value  = it ? (it.time  || '') : '';
  schF.title.value = it ? (it.title || '') : '';
  schF.desc.value  = it ? (it.desc  || '') : '';
  schF.ok.textContent = it ? '儲存這一筆' : '加入流程';
  schEditEl.hidden = false;
  if(schF.addRow) schF.addRow.hidden = true;
  schF.time.focus({ preventScroll:true });
  schEditEl.scrollIntoView({ block:'nearest', behavior:'smooth' });
}

function closeSchEdit(){
  schEditId = '';
  if(schEditEl) schEditEl.hidden = true;
  if(schF.addRow) schF.addRow.hidden = false;
}

document.getElementById('adSchAdd')?.addEventListener('click', ()=> openSchEdit(null));
document.getElementById('adSchCancel')?.addEventListener('click', ()=> closeSchEdit());

schF.ok?.addEventListener('click', ()=>{
  const row = cleanSchRow({
    time: schF.time.value, title: schF.title.value, desc: schF.desc.value,
  });
  if(!row.title){ toast('這一筆還沒填活動名稱', true); schF.title.focus(); return; }
  if(schEditId){
    const hit = schDraft.find(x => x._id === schEditId);
    if(hit) Object.assign(hit, row);
  }else{
    if(schDraft.length >= SCHEDULE_MAX){
      toast(`流程最多 ${SCHEDULE_MAX} 筆`, true);
      return;
    }
    schDraft.push({ _id:`s${++schRowSeq}`, ...row });
  }
  closeSchEdit();
  renderSchedule();
});

/* Enter 直接送出：三個都是單行輸入框，不會誤觸 */
[schF.time, schF.title, schF.desc].forEach(el => el?.addEventListener('keydown', (e)=>{
  if(e.key === 'Enter'){ e.preventDefault(); schF.ok.click(); }
}));

/* ---------- 一列的 ⋯ 選單 ----------
   刪除不是主要按鈕：它和「上移／下移」一樣，是偶爾才會用到的東西。 */
registerRowMenu('sch', (id)=>{
  const i = schDraft.findIndex(x => x._id === id);
  const move = (to)=>{
    if(to < 0 || to >= schDraft.length) return;
    schDraft.splice(to, 0, schDraft.splice(i, 1)[0]);
    renderSchedule();
  };
  return [
    { label:'編輯', run: ()=> openSchEdit(id) },
    ...(i > 0 ? [{ label:'往上移', run: ()=> move(i - 1) }] : []),
    ...(i < schDraft.length - 1 ? [{ label:'往下移', run: ()=> move(i + 1) }] : []),
    '-',
    { label:'刪除這一筆', danger:true, run(){
      const gone = schDraft[i];
      schDraft.splice(i, 1);
      if(schEditId === id) closeSchEdit();
      renderSchedule();
      showToast(`已刪除「${(gone && gone.title) || '這一筆'}」`, {
        actionLabel:'復原', duration:5000,
        onAction(){ schDraft.splice(i, 0, gone); renderSchedule(); },
      });
    } },
  ];
});

/* 拖完的順序和打字一樣，是「畫面上改了、還沒存」 */
if(schListEl){
  setupDragSort(schListEl, '.ad-sch-row', (order)=>{
    const next = order.map(id => schDraft.find(x => x._id === id)).filter(Boolean);
    if(next.length === schDraft.length) schDraft = next;
    renderSchedule();
  });
}

/* 送出：整列都空白的就當作沒填，新人不用先刪乾淨才存得起來 */
async function saveSchedule(btn){
  const rows = schDraft.map(cleanSchRow)
    .filter(r => r.time || r.title || r.desc).slice(0, SCHEDULE_MAX);
  const bad = rows.findIndex(r => !r.title);
  if(bad >= 0){
    toast(`第 ${bad + 1} 筆還沒填活動名稱`, true);
    return false;
  }
  return runSave(btn, async ()=>{
    await DataStore.saveSiteFields({ schedule: rows });
    renderSchedule(rows);
    /* 首頁的「讓婚禮資訊更豐富」是拿這一份判斷的，存完要跟著打勾 */
    renderHome();
  });
}

/* ============================================================
   4b. 婚禮流程的活動（sites.events）
   ------------------------------------------------------------
   一場婚禮多個活動：文訂、迎娶、證婚、婚宴、派對。
   每個活動有自己的日期、時間與地點 —— 這就是「不限制地址數量」的做法：
   一個活動一個地點，不是 address1／address2／address3。

   ---------- 改版前後 ----------
   原本這是「婚禮資訊」底下自己一顆子分頁：整份清單先在畫面上改成草稿，
   ↑↓ 調順序，最後按一次「儲存」。三件事都要新人自己記著：
   我現在改的是草稿、我改了哪幾張、我還沒存。

   現在它是「婚禮資訊」頁上「婚禮流程」那一段的一部分：
     ・一個活動一張卡，順序用拖的（放開就存）
     ・內容點「編輯」在彈窗裡改（見 0b-2 活動資訊彈窗），按了儲存才算數
     ・沒有草稿、沒有第二顆儲存鈕 —— 畫面上看到的就是資料庫裡的

   ---------- 兩件事要特別小心 ----------

   1. **場地會鏡像回站台文件**：主要活動（婚宴）的地點存好之後，
      會一起寫回 venueName／venueAddress／venueMapUrl。
      分享縮圖（build-og）、大廳的既有欄位讀的還是那一份，
      不鏡像回去的話兩邊會對不起來。

   2. **不碰 eventDate**：婚禮主日期一改，倒數計時、分享縮圖都會跟著跑，
      所以維持「要透過我們才能改」的既有規矩（見 firestore.rules 的說明）。
      主要活動的日期和主日期對不上時，這裡只出一句提醒，不自動改。
============================================================ */
const evListEl = document.getElementById('adEvList');
const evBoxEl  = document.getElementById('adEvBox');

/* id 一旦產生就不再變 —— 已送出的回覆是靠它對回來的。
   帶上型別只是為了日後在 Firestore 裡看得懂，隨機碼才是唯一性來源。 */
function newEventId(type){
  return `ev_${type}_${Math.random().toString(36).slice(2, 6)}`;
}

/* 站台目前存好的那一份（清洗過） */
function savedEvents(){
  const raw = siteData().events;
  if(!Array.isArray(raw) || !raw.length) return [];
  /* weddingEvents() 在沒有 events 時會合成一個婚宴出來，
     那不是「存好的」，所以這裡自己清洗，不借用它 */
  return weddingEvents().filter(ev => ev.id !== MAIN_EVENT_ID);
}

/* 要寫進 events[] 之前的那一份：站台還沒有 events 時，
   先把合成出來的那一張婚宴（＝既有的婚禮資訊）落成真的一筆。 */
function materializedEvents(){
  const saved = savedEvents();
  if(saved.length) return saved;
  const main = weddingEvents()[0];
  return [{ ...main, id: newEventId('reception') }];
}

/* 一筆活動寫進資料庫前的清洗。規則和 common.js 的 normalizeQuestion 一致 */
function cleanEventRow(ev){
  return {
    id: ev.id,
    type: ev.type,
    name: String(ev.name || '').trim().slice(0, EVENT_NAME_MAX),
    nameEn: String(ev.nameEn || '').trim().slice(0, 30),
    date: ev.date || '',
    startTime: ev.startTime || '',
    endTime: ev.endTime || '',
    venueName: String(ev.venueName || '').trim().slice(0, 80),
    address: String(ev.address || '').trim().slice(0, 200),
    mapUrl: String(ev.mapUrl || '').trim().slice(0, 500),
    desc: String(ev.desc || '').trim().slice(0, 300),
    requiresRsvp: ev.requiresRsvp === true,
    askCount: ev.askCount === true,
    askMeal: ev.askMeal === true,
    askChildSeat: ev.askChildSeat === true,
    askDiet: ev.askDiet === true,
    questions: (Array.isArray(ev.questions) ? ev.questions : []).map(q => {
      const label = String(q.label || '').trim().slice(0, 30);
      if(!label) return null;
      if(q.kind === 'text'){
        return { id:q.id, kind:'text', label,
                 hint:String(q.hint || '').trim().slice(0, 30), opts:[] };
      }
      const opts = (q.opts || [])
        .map(o => ({ id:String(o.id || ''), label:String(o.label || '').trim().slice(0, 20) }))
        .filter(o => o.id && o.label).slice(0, EVENT_OPT_MAX);
      if(!opts.length) return null;
      /* 題型照原樣留著（單選／多選）—— 這裡只是清洗，不是改題型 */
      const kind = QUESTION_KINDS.includes(q.kind) ? q.kind : 'choice';
      return { id:q.id, kind, label, hint:'', opts };
    }).filter(Boolean).slice(0, EVENT_QUESTION_MAX),
  };
}

/* ---------- 主日期的提醒 ----------
   主要活動的日期和站台的 eventDate 不一樣時講一句。
   不自動改、也不擋儲存 —— 只是讓新人知道倒數計時看的是哪一個。 */
function syncEvDateWarn(){
  const box  = document.getElementById('adEvDateWarn');
  const text = document.getElementById('adEvDateWarnText');
  if(!box) return;
  const evs = savedEvents();
  const ev = toJsDate(siteData().eventDate);
  const primary = evs.find(e => e.type === 'reception')
               || evs.find(e => e.requiresRsvp) || evs[0];
  if(!ev || !primary || !primary.date){ box.hidden = true; return; }

  const tz = siteData().timezone || 'Asia/Taipei';
  const p = {};
  new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit',
  }).formatToParts(ev).forEach(x => { p[x.type] = x.value; });
  const siteDate = `${p.year}-${p.month}-${p.day}`;

  if(siteDate === primary.date){ box.hidden = true; return; }
  text.innerHTML = `婚禮主日期是 <b>${escapeHtml(siteDate)}</b>，`
    + `和「${escapeHtml(primary.name)}」的 <b>${escapeHtml(primary.date)}</b> 不一樣。<br>`
    + `倒數計時與分享縮圖仍然以<b>主日期</b>為準。要改主日期請告訴我們。`;
  box.hidden = false;
}

/* ---------- 一張活動卡 ----------
   收合的一行就是全部：名稱、什麼時候、在哪裡、要不要回覆。
   要改內容點「編輯」（彈窗），要換順序拖左邊的握把。 */
function evWhenText(ev){
  const bits = [];
  if(ev.date) bits.push(ev.date.slice(5).replace('-', '/'));
  if(ev.startTime) bits.push(ev.startTime);
  return bits.join(' ');
}

function evCardHtml(ev){
  const kind = (EVENT_TYPES[ev.type] || {}).name || '自訂';
  return `
  <div class="ad-ev" data-ev="${escapeHtml(ev.id)}" data-id="${escapeHtml(ev.id)}">
    <div class="ad-ev-head">
      <button class="ad-drag-handle" type="button" aria-label="拖曳調整順序">⠿</button>
      <div class="ad-ev-main">
        <div class="ad-ev-line">
          <span class="ad-ev-name">${escapeHtml(ev.name || '（沒有名稱）')}</span>
          ${kind && kind !== ev.name ? `<span class="ad-badge">${escapeHtml(kind)}</span>` : ''}
          <span class="ad-ev-flag${ev.requiresRsvp ? ' is-on' : ''}">${
            ev.requiresRsvp ? '需要回覆' : '不用回覆'}</span>
        </div>
        <div class="ad-ev-sub">
          <span class="ad-ev-when">${escapeHtml(evWhenText(ev) || '時間未定')}</span>
          <span class="ad-ev-where">${escapeHtml(ev.venueName || ev.address || '地點未定')}</span>
        </div>
      </div>
      <button class="btn small ghost" type="button" data-ev-edit>編輯</button>
    </div>
  </div>`;
}

function renderEvents(){
  if(!evListEl) return;
  const on = multiEventOn();
  if(evBoxEl) evBoxEl.hidden = !on;
  if(!on){ evListEl.innerHTML = ''; return; }

  const evs = weddingEvents();
  evListEl.innerHTML = evs.map(evCardHtml).join('');
  syncEvDateWarn();

  const add = document.getElementById('adEvAdd');
  if(add) add.hidden = evs.length >= EVENT_MAX;
  const hint = document.getElementById('adEvHint');
  if(hint){
    hint.textContent = evs.length >= EVENT_MAX
      ? `已經到 ${EVENT_MAX} 個活動的上限了`
      : '拖左邊的握把可以調整順序，改完立刻生效。';
  }
}

/* 活動一改，讀同一份資料的地方要一起重畫：
   婚禮資訊的場地欄位、表單設定的活動卡、表單上方的資訊列 */
function renderEventViews(){
  /* 活動變了（含在卡片彈窗裡新增／刪除），02 的勾選要重新從資料推一次 */
  wzActPicks = null;
  renderEvents();
  renderFormSettings();
  renderRsvpFormInfo();
  syncVenueManagedUI();
  /* 場地欄位是主要活動的鏡像。新人可能正在同一頁上打字（婚禮資訊還沒存），
     那就只換鏡像的那幾欄，不要把他還沒存的內容洗掉 */
  if(siteFormDirty()) refillVenueFields();
  else { fillSiteForm(); markSiteFormClean(); }
}

/* ---------- 互動 ---------- */
if(evListEl){
  evListEl.addEventListener('click', (e)=>{
    const card = e.target.closest('.ad-ev');
    if(!card) return;
    if(e.target.closest('[data-ev-edit]') || e.target.closest('.ad-ev-main')){
      openActModal(card.dataset.ev);
    }
  });

  /* 拖曳排序：放開就存（和時光展、隨堂考題目同一套） */
  setupDragSort(evListEl, '.ad-ev', (order)=> saveEventOrder(order));
}

async function saveEventOrder(order){
  const rows = materializedEvents();
  const next = order.map(id => rows.find(e => e.id === id)).filter(Boolean);
  /* 順序沒變也要重畫一次：拖曳把 DOM 動過了，要回到資料的順序 */
  if(next.length !== rows.length || next.every((e, i) => e.id === rows[i].id)){
    renderEvents();
    return;
  }
  await runSave(null, async ()=>{
    await DataStore.saveSiteFields(eventsPatch(next.map(cleanEventRow)));
    renderEventViews();
    toast('活動順序已更新');
  });
}

document.getElementById('adEvAdd')?.addEventListener('click', async ()=>{
  const rows = materializedEvents();
  if(rows.length >= EVENT_MAX){
    toast(`最多 ${EVENT_MAX} 個活動`, true);
    return;
  }
  /* 新的一個預設是「證婚」：會走到這裡的新人已經有婚宴了，
     再加的多半是證婚或派對，給一個要回覆的型別比較接近實際 */
  const def = EVENT_TYPES.ceremony;
  const ev = {
    id: newEventId('ceremony'), type:'ceremony',
    name: def.name, nameEn: def.nameEn,
    date: rows[0]?.date || '', startTime:'', endTime:'',
    venueName:'', address:'', mapUrl:'', desc:'',
    requiresRsvp: def.requiresRsvp,
    askCount: def.ask.count, askMeal: def.ask.meal,
    askChildSeat: def.ask.childSeat, askDiet: def.ask.diet,
    questions: [],
  };
  await runSave(null, async ()=>{
    await DataStore.saveSiteFields(
      eventsPatch(rows.concat([ev]).map(cleanEventRow)));
    renderEventViews();
    /* 新增完直接打開彈窗填內容 —— 一張只有「證婚」兩個字的空卡沒有用 */
    openActModal(ev.id);
  });
});

/* ---------- 刪除一個活動 ----------
   刪除鈕在活動資訊彈窗裡（清單上只留「編輯」，和自訂內容、給你的信同一套）。 */
async function deleteEvent(id){
  const rows = materializedEvents();
  const ev = rows.find(e => e.id === id);
  if(!ev) return false;
  if(rows.length <= 1){
    toast('至少要留一個活動', true);
    return false;
  }

  /* 已經存好、而且已經有人回覆過的活動，刪掉之前要講清楚會怎麼樣。
     回覆本身一個字都不會動（本來就改不動），只是不再顯示。 */
  const answered = savedEvents().some(x => x.id === ev.id)
    ? (DataStore.getEventStats(ev.id).yes + DataStore.getEventStats(ev.id).no)
    : 0;
  const okDel = await confirmModal({
    title: `刪除「${ev.name}」？`,
    message: answered
      ? `已經有 ${answered} 筆回覆包含這個活動。`
        + '刪掉之後那些回覆仍然保留（回覆本來就改不動），只是不會再顯示，'
        + '統計也不會再算這一場。'
      : '賓客不會再看到這個活動的時間與地點，出席表單上也不會再問這一場。',
    confirmText: '刪除',
    danger: true,
  });
  if(!okDel) return false;

  await runSave(null, async ()=>{
    await DataStore.saveSiteFields(
      eventsPatch(rows.filter(e => e.id !== id).map(cleanEventRow)));
    renderEventViews();
    toast(`已刪除「${ev.name}」`);
  });
  return true;
}

/* ---------- 03 時間與地點要重畫 ----------
   只辦一場婚宴時，時間與地點就是站台文件上的 venue* 那幾欄；
   有多個活動時改成一個活動一組欄位。兩種長相都由精靈那一段畫
   （見 wzRenderPlaces），這裡只是既有呼叫點的入口，名字保持不變。 */
function syncVenueManagedUI(){
  /* 呼叫點都在「活動剛存完」之後，所以一律用資料庫那一份重畫 */
  if(typeof wzRenderPlaces === 'function') wzRenderPlaces(true);
}

/* 活動卡存完之後，鏡像的那幾欄要跟著換。
   整張表單重畫（fillSiteForm）會把新人還沒存的內容洗掉，
   所以正在打字的時候只換這幾欄 —— 多活動時它們不算進未儲存追蹤。 */
function refillVenueFields(){
  const d = siteData();
  sf.venue.value = d.venueName    || '';
  sf.addr.value  = d.venueAddress || '';
  sf.map.value   = d.venueMapUrl  || '';
  const ev = toJsDate(d.eventDate);
  if(ev){
    const tp = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: d.timezone || 'Asia/Taipei', hour12:false, hour:'2-digit', minute:'2-digit',
    }).formatToParts(ev).forEach(x => { tp[x.type] = x.value; });
    sf.eventTime.value = `${tp.hour}:${tp.minute}`;
  }
  syncSiteDirtyUI();
}

/* ============================================================
   4c. 婚禮資訊精靈
   ------------------------------------------------------------
   這一段是「婚禮資訊」那一頁的外殼，不是新的資料層 ——
   一個欄位都沒有新增，寫回去的仍然是 sites/{siteId} 上原本那幾欄
   （見 firestore.rules 的 isValidSiteContentUpdate 白名單）。

   為什麼要重做外殼：改版前這一頁是一張捲 5–6 個螢幕高的長表單。
   欄位不缺，缺的是「我應該先填什麼、為什麼要填、填完會影響哪裡」。

   現在是一個總覽 ＋ 六個階段：
     #lobby      總覽（進度 ＋ 六張卡）
     #lobby/01…06  各階段

   ---------- 三件刻意的設計 ----------

   1. **一次只問一件事，而且用問句問。**
      「當天會有哪些活動？」而不是「設定場次」。新人腦子裡有的是
      婚禮，不是系統的資料模型。

   2. **選擇優先於輸入。** 02 先選活動；05 的勾選決定內容是否公開，
      未勾選的指南仍能在後台編輯與儲存。

   3. **存的一律是完整的一份。** 每一階段底部那顆「儲存並繼續」
      走的是同一個 saveSiteForm()（＝改版前那顆「儲存婚禮資訊」）。
      欄位藏起來不等於不存在，所以停在哪一階段存都不會少一塊。

   ---------- 相容性 ----------
   ・所有 input 的 id 維持原樣，fillSiteForm()／未儲存追蹤／localStorage
     草稿一字未改。
   ・02 在 multiEventEnabled 關著時只維持單一婚宴 —— 因為前台的
     weddingEvents() 不看那個旗標，只要 events[] 寫進去，賓客那一頁
     立刻就會變成多活動的樣子。所以那裡改成一句「請聯繫管理員」。
============================================================ */

const WZ_STEPS = [
  { no:'01', name:'基本資料',   note:'婚禮名稱、Hashtag' },
  { no:'02', name:'婚禮活動',   note:'證婚、婚宴、文訂、迎娶、After Party 等' },
  { no:'03', name:'時間與地點', note:'活動時間、地點地址' },
  { no:'04', name:'婚禮流程',   note:'當日婚禮的流程時間軸' },
  { no:'05', name:'賓客指南',   note:'交通與停車資訊、Dress Code、禮金' },
  { no:'06', name:'你們的故事', note:'文字故事、照片' },
];

const wzHomeEl  = document.getElementById('adWzHome');
const wzStepsEl = document.getElementById('adWzSteps');
const wzCardsEl = document.getElementById('adWzCards');

/* 0 ＝ 總覽，1…6 ＝ 各階段 */
let wzStep = 0;

function wzStepEl(n){
  return wzStepsEl ? wzStepsEl.querySelector(`.ad-wz-step[data-step="${n}"]`) : null;
}

/* ---------- 每一階段「做到哪裡了」 ----------
   選填的階段留白時說「選填」而不是「尚未填寫」：
   後者會讓人以為自己漏了什麼。 */
function wzDressFilled(){
  const d = siteData();
  return !!(d.dressCode
    || (Array.isArray(d.dressCodeColors) && d.dressCodeColors.length)
    || dressImgList().length);
}
function wzTransitFilled(){
  const d = siteData();
  return !!(d.transportPublic || d.transportPublicImg
         || d.transportParking || d.transportParkingImg);
}
function wzPlaceFilled(){
  if(!multiEventOn()) {
    const d = siteData();
    return !!(d.venueName || d.venueAddress);
  }
  return weddingEvents().every(ev => ev.venueName || ev.address);
}
function wzGalleryCount(){
  const p = siteData().photos;
  return Array.isArray(p) ? p.filter(Boolean).length : 0;
}

function wzStatus(n){
  const d = siteData();
  switch(n){
    case 1:
      return d.coupleTitle
        ? { done:true,  text:'已完成' }
        : { done:false, text:'還沒填' };
    case 2: {
      const evs = weddingEvents();
      return { done: evs.length > 0, text:`${evs.length} 個活動` };
    }
    case 3:
      return wzPlaceFilled()
        ? { done:true,  text:'已完成' }
        : { done:false, text:'還沒填' };
    case 4: {
      const n2 = siteSchedule().length;
      return n2
        ? { done:true,  text:`${n2} 個流程` }
        : { done:false, text:'選填', soft:true };
    }
    case 5: {
      const got = [wzTransitFilled(), wzDressFilled(), !!d.giftNote].filter(Boolean).length;
      return got
        ? { done:true,  text:'已完成' }
        : { done:false, text:'選填', soft:true };
    }
    default: {
      const on = !!d.story || (rsvpConfig().showGallery && wzGalleryCount() > 0);
      return on
        ? { done:true,  text:'已完成' }
        : { done:false, text:'選填', soft:true };
    }
  }
}

/* ---------- 總覽 ---------- */
function wzRenderHome(){
  if(!wzCardsEl) return;
  const states = WZ_STEPS.map((_, i) => wzStatus(i + 1));

  const dots = document.getElementById('adWzDots');
  if(dots){
    dots.innerHTML = states.map(st =>
      `<span class="ad-wz-dot${st.done ? ' is-on' : ''}"></span>`).join('');
  }
  const ptext = document.getElementById('adWzProgText');
  if(ptext){
    const done = states.filter(s => s.done).length;
    ptext.textContent = done >= WZ_STEPS.length
      ? '六個段落都填好了'
      : `已完成 ${done} / ${WZ_STEPS.length}`;
  }

  wzCardsEl.innerHTML = WZ_STEPS.map((s, i) => {
    const st = states[i];
    const cls = st.done ? ' is-done' : (st.soft ? ' is-soft' : '');
    return `
      <button class="ad-wz-card" type="button" data-wz-go="${i + 1}">
        <span class="ad-wz-card-no">${s.no}</span>
        <span class="ad-wz-card-main">
          <span class="ad-wz-card-name">${escapeHtml(s.name)}</span>
          <span class="ad-wz-card-note">${escapeHtml(s.note)}</span>
        </span>
        <span class="ad-wz-card-state${cls}">${st.done
          ? `<svg class="ad-state-ic is-vb48" viewBox="0 0 48 48" aria-hidden="true"><use href="#shin9-check"/></svg>`
          : ''}<span>${escapeHtml(st.text)}</span></span>
        <i class="ad-wz-card-go" aria-hidden="true">→</i>
      </button>`;
  }).join('');
}

/* ---------- 02 婚禮活動 ----------
   新人勾的是「我們有什麼活動」。順序照婚禮當天實際的先後排，
   不是照系統的型別順序。 */
const WZ_ACTS = [
  { type:'ceremony',   label:'證婚' },
  { type:'reception',  label:'婚宴', fixed:true },
  { type:'engagement', label:'文訂' },
  { type:'fetching',   label:'迎娶' },
  { type:'afterparty', label:'After Party' },
  { type:'custom',     label:'其他' },
];
/* 寫進 events[] 時的排列順序（＝婚禮當天的先後） */
const WZ_ACT_ORDER = ['engagement', 'fetching', 'ceremony', 'reception', 'afterparty', 'custom'];

/* 畫面上現在勾了哪幾種。第一次進來時由既有的 events[] 推出來 */
let wzActPicks = null;

function wzActPicksFromData(){
  const set = new Set(weddingEvents().map(ev => ev.type));
  set.add('reception');            /* 至少要留一場，婚宴永遠勾著 */
  return set;
}

/* 勾選以外會跟著變的兩塊：「其他」的名稱欄、還沒開通時的那一句提示。
   勾一下不重畫整組勾選框 —— 重畫會把使用者剛按下去的那一顆換掉，
   用鍵盤操作的人焦點就掉回頁面最上面了。 */
function wzSyncActExtras(){
  const customBox = document.getElementById('adWzActCustomBox');
  if(customBox){
    customBox.hidden = !wzActPicks.has('custom');
    const input = document.getElementById('adWzActCustom');
    if(input && !input.value){
      const hit = weddingEvents().find(ev => ev.type === 'custom');
      if(hit) input.value = hit.name || '';
    }
  }
  /* 沒開通多場次時，勾了第二項就出這一句（勾選本身會被打回去） */
  const lock = document.getElementById('adWzActLock');
  if(lock) lock.hidden = multiEventOn() || wzActPicks.size <= 1;
}

function wzRenderActs(){
  const box = document.getElementById('adWzActPicks');
  if(!box) return;
  if(!wzActPicks) wzActPicks = wzActPicksFromData();

  box.innerHTML = WZ_ACTS.map(a => {
    const on = wzActPicks.has(a.type);
    return `<label class="ad-check ad-wz-pick${a.fixed ? ' is-fixed' : ''}">
      <input type="checkbox" data-wz-act="${a.type}"${on ? ' checked' : ''}${a.fixed ? ' disabled' : ''}>
      <span>${escapeHtml(a.label)}</span>
      ${a.fixed ? '<small>一定會有</small>' : ''}
    </label>`;
  }).join('');

  wzSyncActExtras();
  renderEvents();
}

document.getElementById('adWzActPicks')?.addEventListener('change', (e)=>{
  const box = e.target.closest('[data-wz-act]');
  if(!box) return;

  if(box.checked && !multiEventOn()){
    /* 前台的 weddingEvents() 不看 multiEventEnabled —— 只要 events[] 寫進去，
       賓客那一頁立刻就變成多活動。所以旗標關著時這裡只能擋下來。 */
    box.checked = false;
    const lock = document.getElementById('adWzActLock');
    if(lock) lock.hidden = false;
    toast('一次辦好幾場是進階功能，想開的話跟我們說一聲', true);
    return;
  }

  box.checked ? wzActPicks.add(box.dataset.wzAct) : wzActPicks.delete(box.dataset.wzAct);
  wzSyncActExtras();
  wzSyncStepBar();
});

/* 勾選 → events[]。已經存在的同型別活動整筆留著（id、時間、地點都不動），
   只有新勾的才建立、只有取消勾選的才移除。 */
function wzNewEvent(type, name){
  const def = EVENT_TYPES[type] || EVENT_TYPES.custom;
  /* 日期預設落在婚禮當天，新人就不必在下一階段再填一次年月日 */
  return {
    id: newEventId(type), type,
    name: name || def.name || '', nameEn: def.nameEn,
    date: wzMainDate(), startTime:'', endTime:'',
    venueName:'', address:'', mapUrl:'', desc:'',
    requiresRsvp: def.requiresRsvp,
    askCount: def.ask.count, askMeal: def.ask.meal,
    askChildSeat: def.ask.childSeat, askDiet: def.ask.diet,
    questions: [],
  };
}

/* 婚禮主日期的 YYYY-MM-DD（照婚禮當地時區）。沒設定過就回空字串 */
function wzMainDate(){
  const d = siteData();
  const ev = toJsDate(d.eventDate);
  if(!ev) return '';
  const p = {};
  new Intl.DateTimeFormat('en-CA', {
    timeZone: d.timezone || 'Asia/Taipei',
    year:'numeric', month:'2-digit', day:'2-digit',
  }).formatToParts(ev).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}`;
}

/* 02 的勾選和資料庫現在那一份對不對得起來（含「其他」的名字） */
function wzActsDirty(){
  if(!multiEventOn() || !wzActPicks) return false;
  const now = wzActPicksFromData();
  if(now.size !== wzActPicks.size) return true;
  for(const t of wzActPicks){ if(!now.has(t)) return true; }
  if(wzActPicks.has('custom')){
    const typed = (document.getElementById('adWzActCustom')?.value || '').trim();
    const saved = weddingEvents().find(ev => ev.type === 'custom');
    if(typed && saved && typed !== saved.name) return true;
  }
  return false;
}

async function wzApplyActs(btn){
  if(!multiEventOn()) return true;          /* 單一婚宴：沒有 events[] 要寫 */
  if(!wzActPicks) wzActPicks = wzActPicksFromData();

  const custom = (document.getElementById('adWzActCustom')?.value || '').trim();
  if(wzActPicks.has('custom') && !custom){
    toast('「其他」還沒填名稱', true);
    wzGoField(document.getElementById('adWzActCustom'));
    return false;
  }

  const rows = materializedEvents();
  const keep = [];
  const drop = [];
  rows.forEach(ev => (wzActPicks.has(ev.type) ? keep : drop).push(ev));

  if(drop.length){
    const answered = drop.reduce((n, ev) => {
      const st = DataStore.getEventStats(ev.id);
      return n + (st ? st.yes + st.no : 0);
    }, 0);
    const ok = await confirmModal({
      title: `要移除「${drop.map(e => e.name).join('、')}」嗎？`,
      message: answered
        ? `已經有 ${answered} 筆回覆包含這些活動。移除之後那些回覆仍然保留，`
          + '只是不會再顯示。'
        : '賓客不會再看到這些活動的時間與地點，出席表單上也不會再問。',
      confirmText: '移除',
      danger: true,
    });
    if(!ok) return false;
  }

  /* 新勾的補上；同型別已經有的整筆留著 */
  const have = new Set(keep.map(ev => ev.type));
  wzActPicks.forEach(type => {
    if(!have.has(type)) keep.push(wzNewEvent(type, type === 'custom' ? custom : ''));
  });
  /* 「其他」的名字改了要跟著換 */
  if(custom){
    const hit = keep.find(ev => ev.type === 'custom');
    if(hit) hit.name = custom.slice(0, EVENT_NAME_MAX);
  }

  keep.sort((a, b) => WZ_ACT_ORDER.indexOf(a.type) - WZ_ACT_ORDER.indexOf(b.type));
  if(keep.length > EVENT_MAX){
    toast(`最多 ${EVENT_MAX} 個活動`, true);
    return false;
  }

  const same = JSON.stringify(savedEvents().map(cleanEventRow))
            === JSON.stringify(keep.map(cleanEventRow));
  if(same) return true;

  return runSave(btn, async ()=>{
    await DataStore.saveSiteFields(eventsPatch(keep.map(cleanEventRow)));
    renderEventViews();
  });
}

/* ---------- 03 時間與地點 ----------
   單一婚宴走站台文件上的 venue* 那幾欄（#adVenueFields，id 一字未改）。
   多活動則一個活動一組欄位，含「和其他活動使用相同地點」。

   ★「相同地點」不是新欄位：勾了就把主要活動的地點抄進這一筆再存。
     載入時反推（地址和主要活動一樣、或整個沒填 ＝ 勾著），
     所以舊資料不必 migration，前台也不知道有這件事。 */
const wzPlacesEl = document.getElementById('adWzPlaces');

function wzPrimaryEvent(){
  const list = weddingEvents();
  return list.find(e => e.type === 'reception')
      || list.find(e => e.requiresRsvp) || list[0];
}

function wzSameAsPrimary(ev, primary){
  if(!primary || ev.id === primary.id) return false;
  if(!ev.venueName && !ev.address) return true;          /* 還沒填 ＝ 跟著主場 */
  return ev.venueName === primary.venueName && ev.address === primary.address;
}

function wzPlaceHtml(ev, primary){
  const same = wzSameAsPrimary(ev, primary);
  const isPrimary = primary && ev.id === primary.id;
  return `
  <div class="ad-wz-place" data-wzp="${escapeHtml(ev.id)}">
    <div class="ad-wz-place-hd">${escapeHtml(ev.name || '這個活動')}</div>

    <label class="ad-label">時間</label>
    <input class="ad-input ad-input-time" type="time"
           data-wzp-f="startTime" value="${escapeHtml(ev.startTime || '')}">

    ${isPrimary ? '' : `
    <label class="ad-check">
      <input type="checkbox" data-wzp-same${same ? ' checked' : ''}>
      <span>和${escapeHtml(primary.name)}同一個地點</span>
    </label>`}

    <div class="ad-wz-place-loc" data-wzp-loc${!isPrimary && same ? ' hidden' : ''}>
      <label class="ad-label">地點名稱</label>
      <input class="ad-input" type="text" maxlength="80" data-wzp-f="venueName"
             value="${escapeHtml(ev.venueName || '')}"
             placeholder="台北婚宴大飯店・二樓宴會廳">

      <label class="ad-label">地址</label>
      <input class="ad-input" type="text" maxlength="200" data-wzp-f="address"
             value="${escapeHtml(ev.address || '')}"
             placeholder="台北市中山區中山北路二段 63 號">

      <label class="ad-label">地圖連結（選填）</label>
      <div class="ad-hint">沒填的話自動用地址開啟 Google 地圖。</div>
      <input class="ad-input" type="url" maxlength="500" data-wzp-f="mapUrl"
             value="${escapeHtml(ev.mapUrl || '')}">
    </div>

    <label class="ad-label">活動說明（選填）</label>
    <input class="ad-input" type="text" maxlength="300" data-wzp-f="desc"
           value="${escapeHtml(ev.desc || '')}"
           placeholder="例如：僅限雙方家人">
  </div>`;
}

/* ---------- 03 的活動切換 ----------
   多活動時一次只顯示一張卡。整疊往下攤的時候，第二個活動要捲下去才看得到 ——
   新人填完第一個就按「儲存並繼續」，根本不知道自己還有一個沒填。

   ★ 沒顯示的卡片**留在 DOM 裡**，只是 hidden。wzReadPlaces() 是掃
     [data-wzp] 讀 .value 的，所以切來切去不會弄丟打到一半的地址，
     儲存那一段也不必知道有這件事。

   停在哪一張用**活動 id** 記而不是 index：02 新增或刪掉一個活動之後
   回到 03，同一個活動還在的話就還是停在它身上。 */
let wzPlaceId = '';

function wzPlaceCards(){
  return wzPlacesEl ? Array.from(wzPlacesEl.querySelectorAll('[data-wzp]')) : [];
}

function wzPlaceIdx(){
  const cards = wzPlaceCards();
  const at = cards.findIndex(c => c.dataset.wzp === wzPlaceId);
  return at < 0 ? 0 : at;
}

/* 切到第 i 張（超出範圍就夾回來）。i 省略 ＝ 重新套用現在停的那一張 */
function wzShowPlace(i){
  const cards = wzPlaceCards();
  const bar = document.getElementById('adWzPlaceSwitch');
  if(bar) bar.hidden = cards.length <= 1;
  if(!cards.length) return;

  const at = Math.min(Math.max(i == null ? wzPlaceIdx() : i, 0), cards.length - 1);
  wzPlaceId = cards[at].dataset.wzp || '';
  cards.forEach((card, n) => { card.hidden = n !== at; });

  const count = document.getElementById('adWzPlaceCount');
  if(count) count.textContent = `共 ${cards.length} 個活動・第 ${at + 1} / ${cards.length} 個`;
  const prev = bar?.querySelector('[data-wzp-nav="prev"]');
  const next = bar?.querySelector('[data-wzp-nav="next"]');
  if(prev) prev.disabled = at <= 0;
  if(next) next.disabled = at >= cards.length - 1;
}

/* 切換列是靜態的（admin.html 裡就有），所以這一條掛一次就好。
   block:'nearest' —— 已經看得到切換列時不動，從長表單的底部按「下一個」
   才把畫面帶回卡片的開頭，不然會落在下一張卡的中間。 */
document.getElementById('adWzPlaceSwitch')?.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-wzp-nav]');
  if(!btn || btn.disabled) return;
  wzShowPlace(wzPlaceIdx() + (btn.dataset.wzpNav === 'next' ? 1 : -1));
  document.getElementById('adWzPlaceSwitch')
    ?.scrollIntoView({ block:'nearest', behavior:'smooth' });
});

/* 現在畫出來的是哪幾個活動。活動沒變就不重畫 ——
   重畫會把新人正在打、還沒存的地址洗掉（他可能只是切去 02 看一眼就回來）。
   存完之後由 renderEventViews() 帶 force 進來，畫面才會換成資料庫那一份。 */
let wzPlacesSig = '';

function wzRenderPlaces(force){
  const multi = multiEventOn();
  const fields = document.getElementById('adVenueFields');
  if(fields) fields.hidden = multi;
  if(wzPlacesEl) wzPlacesEl.hidden = !multi;

  const sub = document.getElementById('adWzPlaceSub');
  const mainName = document.getElementById('adWzMainName');

  const bar = document.getElementById('adWzPlaceSwitch');

  if(!multi){
    const p = wzPrimaryEvent();
    if(mainName) mainName.textContent = (p && p.name) || '婚宴';
    if(sub) sub.textContent = '';
    if(bar) bar.hidden = true;
    wzPlacesSig = '';
    return;
  }

  const list = weddingEvents();
  const primary = wzPrimaryEvent();
  /* 數量交給切換列那一行講，這裡只講怎麼操作 ——
     同一頁兩個地方講「你們有幾個活動」就是把同一件事說兩次 */
  if(sub){
    sub.textContent = list.length > 1
      ? '一個活動一組時間和地點，填完按「下一個」。'
      : '';
  }
  if(!wzPlacesEl) return;
  const sig = JSON.stringify(list.map(ev => [ev.id, ev.name]));
  if(!force && wzPlacesEl.innerHTML && sig === wzPlacesSig){
    wzShowPlace();
    return;
  }
  wzPlacesSig = sig;
  wzPlacesEl.innerHTML = list.map(ev => wzPlaceHtml(ev, primary)).join('');
  wzShowPlace();
}

/* ---------- 03 的畫面 → 一份新的 events[] ----------
   讀畫面、抄「相同地點」、擋掉不合法的地圖連結。
   wzPlacesDirty() 與 wzApplyPlaces() 走的是同一段程式，
   所以「說有沒有變」和「真的存下去什麼」不可能對不起來。 */
function wzReadPlaces(){
  const rows = materializedEvents();
  if(!multiEventOn() || !wzPlacesEl || !wzPlacesEl.innerHTML){
    return { rows, bad:null };
  }
  const byId = new Map(rows.map(ev => [ev.id, ev]));
  const cards = Array.from(wzPlacesEl.querySelectorAll('[data-wzp]'));
  if(!cards.length) return { rows, bad:null };

  const read = (card, key)=> (card.querySelector(`[data-wzp-f="${key}"]`)?.value || '').trim();
  /* 主要活動先算好，「相同地點」的那幾筆才有東西可以抄 */
  const primary = wzPrimaryEvent();
  const primaryCard = cards.find(c => primary && c.dataset.wzp === primary.id);
  const base = primaryCard
    ? { venueName: read(primaryCard, 'venueName'),
        address:   read(primaryCard, 'address'),
        mapUrl:    read(primaryCard, 'mapUrl') }
    : { venueName:'', address:'', mapUrl:'' };

  let bad = null;
  cards.forEach(card => {
    const ev = byId.get(card.dataset.wzp);
    if(!ev) return;
    const same = card.querySelector('[data-wzp-same]')?.checked;
    const loc = same ? base
      : { venueName: read(card, 'venueName'),
          address:   read(card, 'address'),
          mapUrl:    read(card, 'mapUrl') };
    if(!bad && loc.mapUrl && !/^https?:\/\//i.test(loc.mapUrl)){
      bad = card.querySelector('[data-wzp-f="mapUrl"]');
    }
    Object.assign(ev, loc, {
      startTime: read(card, 'startTime'),
      desc:      read(card, 'desc'),
      /* 沒設定過日期的活動，預設就落在婚禮當天 */
      date: ev.date || wzMainDate(),
    });
  });
  return { rows, bad };
}

function wzPlacesDirty(){
  if(!multiEventOn() || !wzPlacesEl || !wzPlacesEl.innerHTML) return false;
  const { rows } = wzReadPlaces();
  return JSON.stringify(savedEvents().map(cleanEventRow))
      !== JSON.stringify(rows.map(cleanEventRow));
}

wzPlacesEl?.addEventListener('change', (e)=>{
  const box = e.target.closest('[data-wzp-same]');
  if(!box) return;
  const loc = box.closest('.ad-wz-place')?.querySelector('[data-wzp-loc]');
  if(loc) loc.hidden = box.checked;
  /* 勾這一顆等於換了那一場的地點，底下那一列要跟著說有未儲存的變更 */
  wzSyncStepBar();
});

async function wzApplyPlaces(btn){
  if(!multiEventOn() || !wzPlacesEl || !wzPlacesEl.innerHTML) return true;

  const { rows, bad } = wzReadPlaces();
  if(bad){
    toast('地圖連結要以 https:// 開頭', true);
    wzGoField(bad);
    return false;
  }
  const unchanged = JSON.stringify(savedEvents().map(cleanEventRow))
                 === JSON.stringify(rows.map(cleanEventRow));
  if(unchanged) return true;

  return runSave(btn, async ()=>{
    await DataStore.saveSiteFields(eventsPatch(rows.map(cleanEventRow)));
    renderEventViews();
  });
}

/* ---------- 05 賓客指南 ----------
   勾選決定要不要公開給賓客；未勾選的內容仍可編輯與儲存。 */
const WZ_GUIDES = [
  { key:'transit', label:'交通方式：大眾運輸' },
  { key:'parking', label:'交通方式：停車資訊' },
  { key:'dress',   label:'Dress Code' },
  { key:'gift',    label:'禮金' },
];

/* 四項指南一次只顯示一項，用的是 03 那一支 .ad-pager。
   四段全攤開是一頁捲不完的 textarea，而每一段的小標長得一樣 ——
   捲到中間就分不出自己在填第幾段，也看不出後面還有幾段。
   勾選狀態只控制前台公開，四項都能在後台翻閱和編輯。

   停在哪一項用 key 記（不是 index）：勾選一變，仍留在同一項。 */
let wzGuideAt = '';

function wzGuideKeys(){
  return WZ_GUIDES.map(g => g.key);
}

/* 哪一段要展開。勾一下只走這一支，不重畫整組勾選框 ——
   重畫會把使用者剛按下去的那一顆換掉（同 02 的理由）。 */
function wzSyncGuideReveals(){
  const keys = wzGuideKeys();
  const bar = document.getElementById('adWzGuideSwitch');
  if(bar) bar.hidden = keys.length <= 1;

  let at = keys.indexOf(wzGuideAt);
  if(at < 0) at = 0;
  wzGuideAt = keys[at] || '';

  wzStepEl(5)?.querySelectorAll('[data-guide]').forEach(el => {
    const k = el.dataset.guide;
    el.hidden = k !== wzGuideAt;
  });

  const count = document.getElementById('adWzGuideCount');
  if(count) count.textContent = `共 ${keys.length} 項提醒・第 ${at + 1} / ${keys.length} 項`;
  const prev = bar?.querySelector('[data-wzg-nav="prev"]');
  const next = bar?.querySelector('[data-wzg-nav="next"]');
  if(prev) prev.disabled = at <= 0;
  if(next) next.disabled = at >= keys.length - 1;
}

function wzShowGuide(i){
  const keys = wzGuideKeys();
  if(!keys.length) return;
  wzGuideAt = keys[Math.min(Math.max(i, 0), keys.length - 1)];
  wzSyncGuideReveals();
}

document.getElementById('adWzGuideSwitch')?.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-wzg-nav]');
  if(!btn || btn.disabled) return;
  wzShowGuide(wzGuideKeys().indexOf(wzGuideAt) + (btn.dataset.wzgNav === 'next' ? 1 : -1));
  document.getElementById('adWzGuideSwitch')
    ?.scrollIntoView({ block:'nearest', behavior:'smooth' });
});

function wzRenderGuides(){
  const box = document.getElementById('adWzGuidePicks');
  if(!box) return;
  if(!wzGuideOn){
    wzGuideOn = new Set(WZ_GUIDES.filter(g => siteGuideIsOn(g.key)).map(g => g.key));
    wzGuideAt = WZ_GUIDES.find(g => wzGuideOn.has(g.key))?.key || WZ_GUIDES[0].key;
  }

  box.innerHTML = WZ_GUIDES.map(g => `
    <label class="ad-check ad-wz-pick">
      <input type="checkbox" data-wz-guide="${g.key}"${wzGuideOn.has(g.key) ? ' checked' : ''}>
      <span>顯示給賓客：${escapeHtml(g.label)}</span>
    </label>`).join('');

  wzSyncGuideReveals();
}

document.getElementById('adWzGuidePicks')?.addEventListener('change', async (e)=>{
  const box = e.target.closest('[data-wz-guide]');
  if(!box) return;
  const key = box.dataset.wzGuide;

  if(box.checked) wzGuideOn.add(key);
  else wzGuideOn.delete(key);
  if(box.checked) wzGuideAt = key;
  wzSyncGuideReveals();
  syncSiteDirtyUI();
  scheduleSiteDraft();
});

/* ---------- 階段切換 ---------- */

/* 有欄位擋下儲存時，先把那一欄捲到畫面上再對焦。
   那一欄可能住在別的階段（存的一律是完整的一份），
   所以要先切過去，不然新人只會看到一句錯誤卻找不到是哪一格。 */
function wzGoField(el){
  if(!el) return;
  /* 03 的欄位可能在沒顯示的那一張活動卡裡（例如第二個活動的地圖連結不合法）——
     先切過去，不然底下的 focus() 會落在一個 hidden 的元素上，什麼都不會發生 */
  const card = el.closest('[data-wzp]');
  if(card) wzShowPlace(wzPlaceCards().indexOf(card));
  /* 05 同理：欄位可能在沒顯示的那一項提醒裡 */
  const guide = el.closest('[data-guide]');
  if(guide) wzShowGuide(wzGuideKeys().indexOf(guide.dataset.guide));
  const owner = el.closest('.ad-wz-step');
  const n = owner ? Number(owner.dataset.step) : 0;
  if(n && n !== wzStep) wzGo(n);
  setTimeout(()=>{
    el.scrollIntoView({ block:'center', behavior:'smooth' });
    el.focus({ preventScroll:true });
  }, n && n !== wzStep ? 120 : 0);
}

/* 這一頁有沒有還沒存的東西。
   草稿放在四個不同的地方（表單欄位、流程、活動的勾選、多活動的地點），
   但新人看到的是同一句話 —— 而且「儲存並繼續」會把四份一起存掉，
   所以這裡就該把四份加起來看。 */
function wzDirty(){
  return siteFormDirty() || schDirty() || wzPlacesDirty() || wzActsDirty();
}

/* 階段底部那一列（「有還沒儲存的變更」＋ 按鈕上的紅點） */
function wzSyncStepBar(){
  if(!wzStepsEl) return;
  const d = wzDirty();
  wzStepsEl.querySelectorAll('.ad-wz-step').forEach(step => {
    const note = step.querySelector('[data-wz-note]');
    if(note){
      note.textContent = d ? '有還沒儲存的變更' : '目前都很好';
      note.classList.toggle('is-dirty', d);
    }
    const next = step.querySelector('[data-wz-next]');
    if(next) next.classList.toggle('is-dirty', d);
  });
}

/* 進到某一階段之前，把那一階段要用的畫面先畫好 */
function wzPrepareStep(n){
  if(n === 2) wzRenderActs();
  if(n === 3) wzRenderPlaces();
  if(n === 4) renderSchedule(schLoaded ? undefined : siteSchedule());
  if(n === 5) wzRenderGuides();
  if(n === 6) syncGalleryUI();
}

function wzShow(n){
  wzStep = Number(n) || 0;
  if(wzHomeEl)  wzHomeEl.hidden  = wzStep !== 0;
  if(wzStepsEl) wzStepsEl.hidden = wzStep === 0;
  if(wzStepsEl){
    wzStepsEl.querySelectorAll('.ad-wz-step').forEach(step => {
      step.hidden = Number(step.dataset.step) !== wzStep;
    });
  }
  if(wzStep === 0) wzRenderHome();
  else wzPrepareStep(wzStep);
  wzSyncStepBar();
}

/* 網址：#lobby ＝ 總覽、#lobby/03 ＝ 第三階段。
   activateTab() 會把回傳的字串接在 #lobby 後面。 */
function wzActivate(subtab){
  const n = /^0?([1-6])$/.test(String(subtab || ''))
    ? Number(String(subtab).replace(/^0/, '')) : 0;
  wzShow(n);
  return n ? `/${WZ_STEPS[n - 1].no}` : '';
}

function wzGo(n){
  location.hash = n ? `lobby/${WZ_STEPS[n - 1].no}` : 'lobby';
}

wzCardsEl?.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-wz-go]');
  if(btn) wzGo(Number(btn.dataset.wzGo));
});

wzStepsEl?.addEventListener('click', async (e)=>{
  if(e.target.closest('[data-wz-home]')){ wzGo(0); return; }
  if(e.target.closest('[data-wz-prev]')){ wzGo(Math.max(1, wzStep - 1)); return; }

  const next = e.target.closest('[data-wz-next]');
  if(!next) return;
  if(await wzSaveStep(wzStep, next)){
    if(wzStep >= WZ_STEPS.length) wzOpenDone();
    else wzGo(wzStep + 1);
  }
});

/* 「儲存並繼續」一律把整頁還沒存的東西一起存掉 ——
   停在哪一階段按，結果都一樣完整。沒有變動的那幾份直接跳過，
   不會每按一次就多寫幾個欄位回資料庫。 */
async function wzSaveStep(n, btn){
  if(n === 2 && !await wzApplyActs(btn)) return false;
  if(!await wzApplyPlaces(btn)) return false;
  if(schDirty() && !await saveSchedule(btn)) return false;
  if(siteFormDirty() && !await saveSiteForm(btn)) return false;
  return true;
}

/* ---------- 完成畫面 ----------
   「儲存成功」講的是系統做了什麼；這裡講的是新人準備好了什麼。
   還沒填的那幾項用「還有 N 個項目可以補充」，不用「尚未填寫」。 */
const WZ_DONE_ITEMS = [
  { label:'基本資訊',   has: ()=> !!siteData().coupleTitle },
  { label:'日期時間',   has: ()=> !!toJsDate(siteData().eventDate) },
  { label:'婚禮地點',   has: ()=> wzPlaceFilled() },
  { label:'交通資訊',   has: ()=> wzTransitFilled() },
  { label:'婚禮流程',   has: ()=> siteSchedule().length > 0 },
  { label:'Dress Code', has: ()=> wzDressFilled() },
  { label:'關於禮金',   has: ()=> !!siteData().giftNote },
  { label:'你們的故事', has: ()=> !!siteData().story },
];

const wzDoneMask = document.getElementById('adWzDoneMask');
const closeWzDone = wzDoneMask
  ? registerFormModal(wzDoneMask, ()=>{ wzDoneMask.hidden = true; wzGo(0); })
  : ()=>{};

function wzOpenDone(){
  if(!wzDoneMask){ wzGo(0); return; }
  const done = WZ_DONE_ITEMS.filter(x => { try{ return x.has(); }catch{ return false; } });
  const todo = WZ_DONE_ITEMS.filter(x => !done.includes(x));

  document.getElementById('adWzDoneList').innerHTML = done.map(x =>
    `<li class="ad-wz-done-i is-on"><span aria-hidden="true">✓</span>${escapeHtml(x.label)}</li>`).join('');

  const restBox = document.getElementById('adWzDoneRest');
  restBox.hidden = !todo.length;
  if(todo.length){
    document.getElementById('adWzDoneRestHd').textContent =
      `還有 ${todo.length} 個項目可以補充`;
    document.getElementById('adWzDoneRestList').innerHTML = todo.map(x =>
      `<li class="ad-wz-done-i"><span aria-hidden="true">○</span>${escapeHtml(x.label)}</li>`).join('');
  }

  const view = document.getElementById('adWzDoneView');
  if(view) view.href = sitePath('lobby');
  wzDoneMask.hidden = false;
  document.getElementById('adWzDoneClose')?.focus({ preventScroll:true });
}

document.getElementById('adWzDoneClose')?.addEventListener('click', ()=> closeWzDone());

/* ============================================================
   5. 婚禮小卡（抽小卡頁的卡池）
   ------------------------------------------------------------
   照片先讓新人自己裁成 2:3（cropper.js），再以 data URL 存進文件，
   理由與桌次圖相同：Firebase Storage 的規則讀不到 Firestore，
   沒辦法用 ownerEmails 白名單判斷是不是新人本人。
============================================================ */
const CARD_ASPECT   = 2/3;      /* 卡片是直式 2:3 */
const CARD_OUTWIDTH = 700;      /* 700×1050，手機上顯示寬度約 300px，這個解析度綽綽有餘 */
/* 抽小卡頁會一次載入整個卡池（要隨機抽，沒辦法只載一張），
   所以每張卡壓得比桌次圖更小 —— 30 張大約 4MB，手機用行動網路也還行。
   規則的上限仍是 950000，這裡是自我約束。 */
const CARD_MAX_BYTES = 200000;

const cardListEl  = document.getElementById('adCardList');
const cardFileEl  = document.getElementById('adCardFile');
const cardUpload  = document.getElementById('adCardUpload');
const cardProgEl  = document.getElementById('adCardProgress');

async function uploadCards(files){
  const list = pickImageFiles(files);
  if(!list.length){
    toast('這幾個檔案不是圖片（支援 JPG／PNG／WebP／HEIC）', true);
    return;
  }

  let done = 0, skipped = 0;
  const fails = [];
  let order = DataStore.getCards().length;

  for(let i = 0; i < list.length; i++){
    const file = list[i];
    setProgress(cardProgEl, i + 1, list.length, '裁切中…');
    try{
      const img = await cropImage(file, {
        aspect:   CARD_ASPECT,
        outWidth: CARD_OUTWIDTH,
        maxBytes: CARD_MAX_BYTES,
        title:    `裁切婚禮小卡（${i + 1} / ${list.length}）`,
        hint:     '直式 2:3・拖曳移動、滑桿或滾輪縮放',
      });
      if(!img){ skipped++; continue; }     /* 新人自己按了取消 */

      /* 裁切確認到下一張之間就是這一段 Firestore 寫入，弱網可能好幾秒 */
      setProgress(cardProgEl, i + 1, list.length, '儲存中…');
      order += 1;
      await DataStore.saveDoc('cards', null, {
        img,
        name:   file.name.replace(/\.[^.]+$/, '').slice(0, 60) || `婚禮小卡 ${order}`,
        rarity: 'N',
        desc:   '',
        order,
        time:   Date.now(),
      });
      done++;
    }catch(err){
      fails.push({ file, err, text: uploadErrorText(file, err) });
    }
  }

  cardProgEl.hidden = true;
  cardFileEl.value = '';
  if(done) toast(`已加入 ${done} 張婚禮小卡${skipped ? `（略過 ${skipped} 張）` : ''}`);
  else if(skipped && !fails.length) toast('沒有加入任何一張');
  reportUploadFails(fails, ()=> uploadCards(fails.map(f => f.file)));
}

cardFileEl.addEventListener('change', ()=> uploadCards(cardFileEl.files));

['dragenter','dragover'].forEach(ev =>
  cardUpload.addEventListener(ev, (e)=>{ e.preventDefault(); cardUpload.classList.add('is-over'); }));
['dragleave','drop'].forEach(ev =>
  cardUpload.addEventListener(ev, (e)=>{ e.preventDefault(); cardUpload.classList.remove('is-over'); }));
cardUpload.addEventListener('drop', (e)=>{
  if(e.dataTransfer && e.dataTransfer.files.length) uploadCards(e.dataTransfer.files);
});

const RARITIES = ['SSR', 'SR', 'R', 'N'];

function renderCards(){
  if(!loadedOnce.has('cards')){
    document.getElementById('adCardCount').textContent = '目前 — 張';
    cardListEl.innerHTML = skeletonHtml(2, ['100%']);
    return;
  }
  const list = DataStore.getCards().filter(c => !isPendingDelete('cards', c.id));
  document.getElementById('adCardCount').textContent = `目前 ${list.length} 張`;

  if(!list.length){
    cardListEl.innerHTML =
      emptyState({
        title: '還沒有婚禮小卡',
        body: '賓客抽到的就是這裡的照片。空著的話會先用你給過我們的照片，'
            + '兩邊都沒有時賓客會看到「等待新人上傳照片」。',
      });
    return;
  }

  cardListEl.innerHTML = list.map(c => `
    <figure class="ad-card" data-id="${c.id}">
      <img src="${escapeHtml(c.img)}" alt="${escapeHtml(c.name || '')}">
      <figcaption>
        <input class="ad-input ad-card-name" type="text" maxlength="60"
               value="${escapeHtml(c.name || '')}" placeholder="卡名">
        <select class="ad-input ad-card-rarity">
          ${RARITIES.map(r =>
            `<option value="${r}"${(c.rarity || 'N') === r ? ' selected' : ''}>${r}</option>`).join('')}
        </select>
        <input class="ad-input ad-card-desc" type="text" maxlength="200"
               value="${escapeHtml(c.desc || '')}" placeholder="說明（選填）">
        <!-- 「重新裁切／刪除」收進 ⋯ 裡：卡片本身就窄（桌機 180px、
             手機半個螢幕），兩顆文字按鈕擠在同一行時很容易點到旁邊那顆，
             而且它們都不是每天要按的東西 -->
        <div class="ad-card-actions">
          <span class="ad-order">#${c.order ?? 0}</span>
          ${rowMenuBtn('card', c.id)}
        </div>
      </figcaption>
    </figure>`).join('');
}
document.addEventListener('data:cards', ()=> guardedRender(cardListEl, renderCards));

/* 小卡原本的 #order 是唯讀的，完全沒辦法重排。抽小卡頁看的就是這個順序。 */
registerRowMenu('card', (id)=>{
  const list = DataStore.getCards().filter(c => !isPendingDelete('cards', c.id));
  return [
    ...reorderMenuItems(list, id, (next)=> saveOrder('cards', list, next, renderCards)),
    '-',
    { label:'重新裁切', run: ()=> recropCard(id) },
    { label:'刪除這張小卡', danger:true, run: async ()=>{
      const ok = await confirmModal({ title:'刪除婚禮小卡', message:'確定要刪掉這張小卡嗎？' });
      if(!ok) return;
      scheduleUndoDelete('cards', id, '這張婚禮小卡', renderCards);
    } },
  ];
});

/* 拿現有的圖再裁一次：只能往內縮，但對「當初切歪了」很夠用。
   只有 ⋯ 選單會叫到它（卡片上不再有「重新裁切」那顆按鈕）。 */
async function recropCard(id){
  const item = DataStore.getCards().find(c => c.id === id);
  if(!item) return;
  let img;
  try{
    img = await cropImage(item.img, {
      aspect:   CARD_ASPECT,
      outWidth: CARD_OUTWIDTH,
      maxBytes: CARD_MAX_BYTES,
      title:    '重新裁切婚禮小卡',
    });
  }catch(err){
    toast(uploadErrorText({ name:item.name || '這張小卡' }, err), true);
    return;
  }
  if(!img) return;
  try{
    await DataStore.saveDoc('cards', item.id, {
      img,
      name:   item.name || '',
      rarity: RARITIES.includes(item.rarity) ? item.rarity : 'N',
      desc:   item.desc || '',
      order:  item.order || 0,
      time:   item.time || Date.now(),
    });
    toast('已重新裁切');
  }catch(err){ writeFailed(err); }
}

/* 卡名／等級／說明改完（離開欄位）就存回去 */
cardListEl.addEventListener('change', async (e)=>{
  const box = e.target.closest('.ad-card');
  if(!box || e.target.matches('input[type="file"]')) return;
  const item = DataStore.getCards().find(c => c.id === box.dataset.id);
  if(!item) return;

  const rarity = box.querySelector('.ad-card-rarity').value;
  try{
    await DataStore.saveDoc('cards', item.id, {
      img:    item.img,
      name:   box.querySelector('.ad-card-name').value.trim().slice(0, 60),
      rarity: RARITIES.includes(rarity) ? rarity : 'N',
      desc:   box.querySelector('.ad-card-desc').value.trim().slice(0, 200),
      order:  item.order || 0,
      time:   item.time || Date.now(),
    });
    flashSaved(e.target);
  }catch(err){ writeFailed(err); }
});

/* ============================================================
   6. 時光展
   ------------------------------------------------------------
   兩種型態，用同一個彈窗填：
     kind='photo' → 時間軸上的一則故事（照片可留空，只放文字）
     kind='act'   → 章節分隔卡（title 是章節名、sub 是副標）
   排序欄位決定先後，章節卡要排在它底下那些故事前面。
   新人第一次打開這個分頁、內容還是空的時候，會把 EXHIBIT_DEFAULTS
   整份寫進來當起點（做法與測驗題目相同），之後改／刪都可以。
============================================================ */
const EXH_OUTWIDTH = 900;
/* 時光展也是整頁一次載完，同樣壓小一點（理由見婚禮小卡） */
const EXH_MAX_BYTES = 250000;

const xf = {
  modalMask:  document.getElementById('adExhModalMask'),
  modalTitle: document.getElementById('adExhModalTitle'),
  form:   document.getElementById('adExhForm'),
  id:     document.getElementById('adExhId'),
  img:    document.getElementById('adExhImg'),
  kind:   document.getElementById('adExhKind'),
  title:  document.getElementById('adExhTitle'),
  sub:    document.getElementById('adExhSub'),
  year:   document.getElementById('adExhYear'),
  act:    document.getElementById('adExhAct'),
  desc:   document.getElementById('adExhDesc'),
  order:  document.getElementById('adExhOrder'),
  ratio:  document.getElementById('adExhRatio'),
  file:   document.getElementById('adExhFile'),
  prev:   document.getElementById('adExhPrev'),
  descLen:document.getElementById('adExhDescLen'),
  list:   document.getElementById('adExhList'),
  photoBoxes: [document.getElementById('adExhPhotoBox'),
               document.getElementById('adExhPhotoBox2')],
};

xf.desc.addEventListener('input', ()=>{ xf.descLen.textContent = xf.desc.value.length; });

/* 章節卡只有名稱與副標，照片與年份那幾格就收起來 */
function syncExhKind(){
  const isAct = xf.kind.value === 'act';
  xf.photoBoxes.forEach(box => { box.hidden = isAct; });
  document.querySelectorAll('[data-kind-label]').forEach(el => {
    el.hidden = el.dataset.kindLabel !== (isAct ? 'act' : 'photo');
  });
}
xf.kind.addEventListener('change', syncExhKind);
syncExhKind();

liveValidate(xf.title, (v)=> notBlank(xf.kind.value === 'act' ? '章節名稱' : '故事標題')(v));

function setExhPreview(dataUrl){
  xf.img.value = dataUrl || '';
  xf.prev.innerHTML = dataUrl
    ? `<img src="${escapeHtml(dataUrl)}" alt="故事照片預覽">`
    : `<span>還沒有照片</span>`;
}

document.getElementById('adExhPickBtn').addEventListener('click', ()=> xf.file.click());
document.getElementById('adExhClearImg').addEventListener('click', ()=> setExhPreview(''));

xf.file.addEventListener('change', async ()=>{
  const file = xf.file.files && xf.file.files[0];
  xf.file.value = '';
  if(!file) return;
  if(!pickImageFiles([file]).length){
    toast('這不是圖片檔（支援 JPG／PNG／WebP／HEIC）', true);
    return;
  }
  try{
    const img = await cropImage(file, {
      aspect:   Number(xf.ratio.value) || 0.75,
      outWidth: EXH_OUTWIDTH,
      maxBytes: EXH_MAX_BYTES,
      title:    '裁切故事照片',
    });
    if(img) setExhPreview(img);
  }catch(err){
    console.warn('[admin] 故事照片裁切失敗', err);
    toast(uploadErrorText(file, err), true);
  }
});

function resetExhForm(){
  xf.form.reset();
  xf.id.value = '';
  setExhPreview('');
  xf.descLen.textContent = '0';
  xf.order.value = String(DataStore.getExhibits().length + 1);
  syncExhKind();
  clearFieldError(xf.title);
}

/* 開彈窗：新增時用按下的那顆按鈕決定是故事還是章節，編輯時帶原本那一筆 */
function openExhModal(kind, it){
  resetExhForm();
  if(it){
    xf.modalTitle.textContent = it.kind === 'act' ? '編輯章節' : '編輯故事';
    xf.id.value    = it.id;
    xf.kind.value  = it.kind === 'act' ? 'act' : 'photo';
    xf.title.value = it.title || '';
    xf.sub.value   = it.sub   || '';
    xf.year.value  = it.year  || '';
    xf.act.value   = it.act   || '';
    xf.desc.value  = it.desc  || '';
    xf.order.value = String(it.order ?? 0);
    xf.descLen.textContent = xf.desc.value.length;
    setExhPreview(it.img || '');
  }else{
    xf.modalTitle.textContent = kind === 'act' ? '新增章節' : '新增故事';
    xf.kind.value = kind === 'act' ? 'act' : 'photo';
  }
  syncExhKind();
  xf.modalMask.hidden = false;
  xf.title.focus();
}
function closeExhModal(){ xf.modalMask.hidden = true; }

registerFormModal(xf.modalMask, closeExhModal);
document.getElementById('adExhAddPhoto').addEventListener('click', ()=> openExhModal('photo', null));
document.getElementById('adExhAddAct').addEventListener('click', ()=> openExhModal('act', null));
document.getElementById('adExhCancelBtn').addEventListener('click', closeExhModal);

xf.form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const kind  = xf.kind.value === 'act' ? 'act' : 'photo';
  const title = xf.title.value.trim();

  if(!xf.title._adValidate()){ xf.title.focus(); return; }
  if(kind === 'photo' && !xf.img.value && !xf.desc.value.trim()){
    toast('故事至少要有一張照片或一段描述', true);
    return;
  }

  try{
    await DataStore.saveDoc('exhibits', xf.id.value || null, {
      kind,
      img:   kind === 'photo' ? xf.img.value : '',
      title: title.slice(0, 60),
      sub:   xf.sub.value.trim().slice(0, 60),
      desc:  kind === 'photo' ? xf.desc.value.trim().slice(0, 500) : '',
      year:  kind === 'photo' ? xf.year.value.trim().slice(0, 20) : '',
      act:   kind === 'photo' ? xf.act.value.trim().slice(0, 40) : '',
      order: Number(xf.order.value) || 0,
      time:  Date.now(),
    });
    closeExhModal();
    resetExhForm();
    toast('已儲存');
  }catch(err){ writeFailed(err); }
});

function renderExhibits(){
  if(!loadedOnce.has('exhibits')){
    xf.list.innerHTML = skeletonHtml(3);
    return;
  }
  const list = DataStore.getExhibits().filter(it => !isPendingDelete('exhibits', it.id));
  if(!list.length){
    xf.list.innerHTML = emptyState({
      title: '時光展還沒有內容',
      body: '一張照片配一段文字，賓客可以慢慢看完你們的故事。'
          + '先放著也沒關係 —— 賓客那一頁會先用我們準備好的範例。',
      action: { label:'載入預設內容來改', id:'adExhSeed' },
    });
    return;
  }
  /* 章節與故事長得要不一樣：章節是分段的標題（賓客那一頁會看到
     「第一幕・我們的相遇」整頁翻過去），故事是掛在它底下的一則。
     章節給底色與粗一級的字自己站成一條帶子，故事往內縮一格 ——
     這樣不用讀那顆「章節／故事」的標籤，掃過去就看得出結構。
     順序改用拖曳（和測驗題目同一套 setupDragSort）。 */
  xf.list.innerHTML = list.map(it => {
    const isAct = it.kind === 'act';
    const desc = String(it.desc || '');
    return `
    <div class="ad-exh-item ${isAct ? 'is-act' : 'is-photo'}" data-id="${it.id}">
      <button class="ad-drag-handle" type="button" aria-label="拖曳調整順序">⠿</button>
      ${!isAct
        ? (it.img
            ? `<img class="ad-exh-thumb" src="${escapeHtml(it.img)}" alt="">`
            : '<span class="ad-exh-thumb is-empty" aria-hidden="true">無圖</span>')
        : ''}
      <div class="ad-item-main">
        <span class="ad-exh-kind">${isAct ? '章節' : '故事'}</span>
        <span class="ad-item-title">${escapeHtml(it.title || '（沒有標題）')}</span>
        ${it.year ? `<span class="ad-tag">${escapeHtml(it.year)}</span>` : ''}
        ${it.sub ? `<span class="ad-item-sub">${escapeHtml(it.sub)}</span>` : ''}
        ${desc ? `<span class="ad-item-sub">${escapeHtml(desc.slice(0, 60))}${
          desc.length > 60 ? '…' : ''}</span>` : ''}
      </div>
      <div class="ad-item-actions">
        <button class="ad-edit" type="button" data-edit-exh="${it.id}">編輯</button>
        <button class="ad-del ad-del-inline" type="button" data-del-exh="${it.id}">刪除</button>
        ${rowMenuBtn('exh', it.id)}
      </div>
    </div>`;
  }).join('');
}

/* 拖曳只有桌機用得順，所以每一列也給一份「上移／下移／移到最前／最後」
   （做法與測驗題目相同） */
registerRowMenu('exh', (id)=>{
  const list = DataStore.getExhibits().filter(it => !isPendingDelete('exhibits', it.id));
  return [
    ...reorderMenuItems(list, id, (next)=> saveExhOrder(next)),
    '-',
    { label:'編輯這一則', run: ()=>{
      const it = DataStore.getExhibits().find(x => x.id === id);
      if(it) openExhModal(it.kind, it);
    } },
    { label:'刪除這一則', danger:true, run: async ()=>{
      const ok = await confirmModal({ title:'刪除時光展內容', message:'確定要刪掉這一則嗎？' });
      if(!ok) return;
      if(xf.id.value === id){ closeExhModal(); resetExhForm(); }
      scheduleUndoDelete('exhibits', id, '這一則', renderExhibits);
    } },
  ];
});

/* 把 order 整批重編成 1…n（只寫真的變了的那幾份）。
   不能用通用的 saveOrder()：規則只放行 exhibitFields() 那幾個欄位。 */
async function saveExhOrder(idsInOrder){
  const list = DataStore.getExhibits();
  const byId = new Map(list.map(it => [it.id, it]));
  try{
    await Promise.all(idsInOrder.map((id, k) => {
      const it = byId.get(id);
      if(!it || it.order === k + 1) return null;
      return DataStore.saveDoc('exhibits', it.id, exhibitFields(it, k + 1));
    }).filter(Boolean));
    toast('順序已更新', {
      actionLabel: '復原',
      duration: 5000,
      onAction: ()=> saveExhOrder(
        list.filter(it => !isPendingDelete('exhibits', it.id)).map(it => it.id)),
    });
  }catch(err){
    writeFailed(err, ()=> saveExhOrder(idsInOrder));
    renderExhibits();
  }
}

setupDragSort(xf.list, '.ad-exh-item', (newOrder)=>{
  const oldOrder = DataStore.getExhibits()
    .filter(it => !isPendingDelete('exhibits', it.id))
    .map(it => it.id);
  if(newOrder.join() !== oldOrder.join()) saveExhOrder(newOrder);
});

/* 規則只放行這幾個欄位，預設內容也走這裡組出來的物件（finale 這類旗標會被丟掉） */
function exhibitFields(it, order){
  const kind = it.kind === 'act' ? 'act' : 'photo';
  return {
    kind,
    img:   kind === 'photo' ? String(it.img || '') : '',
    title: String(it.title || '').slice(0, 60),
    sub:   String(it.sub   || '').slice(0, 60),
    desc:  kind === 'photo' ? String(it.desc || '').slice(0, 500) : '',
    year:  kind === 'photo' ? String(it.year || '').slice(0, 20)  : '',
    act:   kind === 'photo' ? String(it.act  || '').slice(0, 40)  : '',
    order: Number(order ?? it.order) || 0,
    time:  it.time || Date.now(),
  };
}

/* 第一次打開、時光展還空著 → 把預設內容寫進來當起點。
   exhibitSeeded 記在 localStorage（以 siteId 分隔）：
   新人自己把內容全刪掉之後，不會又被我們補回來。 */
let exhSeeding = false;
async function seedExhibits(force){
  if(exhSeeding) return;
  if(DataStore.getExhibits().length) return;
  if(!force && LS.get('exhibitSeeded', false)) return;
  exhSeeding = true;
  try{
    /* 一次全部送出，新人馬上關掉分頁也不會只寫進一半 */
    await Promise.all(EXHIBIT_DEFAULTS.map((d, i) =>
      DataStore.saveDoc('exhibits', null, exhibitFields(d, i + 1))));
    LS.set('exhibitSeeded', true);
    toast(`已載入 ${EXHIBIT_DEFAULTS.length} 筆預設內容，可以直接改`);
  }catch(err){
    writeFailed(err);
  }
  exhSeeding = false;
}

document.addEventListener('data:exhibits', ()=>{
  renderExhibits();
  seedExhibits(false);
});

xf.list.addEventListener('click', async (e)=>{
  if(e.target.id === 'adExhSeed'){ seedExhibits(true); return; }
  const editId = e.target.dataset.editExh;
  const delId  = e.target.dataset.delExh;

  if(editId){
    const it = DataStore.getExhibits().find(x => x.id === editId);
    if(it) openExhModal(it.kind, it);
    return;
  }

  if(delId){
    const ok = await confirmModal({ title:'刪除時光展內容', message:'確定要刪掉這一筆嗎？' });
    if(!ok) return;
    if(xf.id.value === delId){ closeExhModal(); resetExhForm(); }
    scheduleUndoDelete('exhibits', delId, '這一筆', renderExhibits);
  }
});

/* ============================================================
   7. 新人隨堂考（「看你多了解我們」的題目）
   ------------------------------------------------------------
   一題一份文件：type（單選／複選）、q（題目）、opts（固定四個選項）、
   answer（正確答案的索引陣列）、order（題號順序）。
   ・題目與上限來自 js/quiz-defaults.js，賓客那一頁共用同一份，
     兩邊的判斷（幾題、幾個選項、幾個字）才不會走鐘。
   ・新人第一次打開這個分頁、而題目還是空的時候，
     會把 QUIZ_DEFAULTS 的 3 題寫進來當起點，之後改／刪／調順序都可以。
============================================================ */
const qz = {
  modalMask:  document.getElementById('adQuizModalMask'),
  modalTitle: document.getElementById('adQuizModalTitle'),
  form:    document.getElementById('adQuizForm'),
  id:      document.getElementById('adQuizId'),
  type:    document.getElementById('adQuizType'),
  q:       document.getElementById('adQuizQ'),
  qLen:    document.getElementById('adQuizQLen'),
  list:    document.getElementById('adQuizList'),
  count:   document.getElementById('adQuizCount'),
  optEls:  Array.from(document.querySelectorAll('#adQuizOpts .ad-quiz-text')),
  ansEls:  Array.from(document.querySelectorAll('#adQuizOpts .ad-quiz-ans input')),
  voteCnt: document.getElementById('adQuizVoteCount'),
  voteAvg: document.getElementById('adQuizAvg'),
};

qz.q.addEventListener('input', ()=>{ qz.qLen.textContent = qz.q.value.length; });
liveValidate(qz.q, notBlank('題目'));
qz.optEls.forEach((el, oi) => liveValidate(el, notBlank(`選項 ${String.fromCharCode(65 + oi)}`)));

/* 單選用 radio、複選用 checkbox —— 同一組欄位換 type 就好 */
function syncQuizType(){
  const isMulti = qz.type.value === 'multi';
  const checked = qz.ansEls.filter(el => el.checked);
  qz.ansEls.forEach(el => { el.type = isMulti ? 'checkbox' : 'radio'; });
  /* 從複選切回單選：只留第一個，radio 才不會出現兩個被勾起來 */
  if(!isMulti && checked.length > 1){
    checked.slice(1).forEach(el => { el.checked = false; });
  }
}
qz.type.addEventListener('change', syncQuizType);
syncQuizType();

function quizAnswer(){
  return qz.ansEls.filter(el => el.checked).map(el => Number(el.dataset.oi));
}

function resetQuizForm(){
  qz.form.reset();
  qz.id.value = '';
  qz.qLen.textContent = '0';
  syncQuizType();
  clearFieldError(qz.q);
  qz.optEls.forEach(clearFieldError);
}

function openQuizModal(it){
  resetQuizForm();
  if(it){
    qz.modalTitle.textContent = '編輯題目';
    qz.id.value   = it.id;
    qz.type.value = it.type === 'multi' ? 'multi' : 'single';
    qz.q.value    = it.q || '';
    qz.qLen.textContent = qz.q.value.length;
    syncQuizType();
    const answer = Array.isArray(it.answer) ? it.answer : [];
    qz.optEls.forEach((el, oi) => { el.value = (it.opts || [])[oi] || ''; });
    qz.ansEls.forEach((el, oi) => { el.checked = answer.includes(oi); });
  }else{
    qz.modalTitle.textContent = '新增題目';
  }
  qz.modalMask.hidden = false;
  qz.q.focus();
}
function closeQuizModal(){ qz.modalMask.hidden = true; }

registerFormModal(qz.modalMask, closeQuizModal);
document.getElementById('adQuizAddBtn').addEventListener('click', ()=>{
  if(DataStore.getQuiz().length >= QUIZ_LIMITS.MAX_QUESTIONS){
    toast(`最多 ${QUIZ_LIMITS.MAX_QUESTIONS} 題，要新增請先刪掉一題`, true);
    return;
  }
  openQuizModal(null);
});
document.getElementById('adQuizCancelBtn').addEventListener('click', closeQuizModal);

/* 規則只放行這幾個欄位，寫入一律走這裡組出來的物件 */
function quizFields(it, order){
  return {
    type:   it.type === 'multi' ? 'multi' : 'single',
    q:      String(it.q || '').slice(0, QUIZ_LIMITS.Q_MAX),
    opts:   (it.opts || []).slice(0, QUIZ_LIMITS.OPT_COUNT)
              .map(o => String(o || '').slice(0, QUIZ_LIMITS.OPT_MAX)),
    answer: (it.answer || []).slice().sort((a, b) => a - b),
    order:  Number(order ?? it.order) || 0,
    time:   it.time || Date.now(),
  };
}

qz.form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const list = DataStore.getQuiz();
  const editing = qz.id.value;
  const type = qz.type.value === 'multi' ? 'multi' : 'single';

  const q = qz.q.value.trim();
  if(!qz.q._adValidate()){ qz.q.focus(); return; }

  const opts = qz.optEls.map(el => el.value.trim().slice(0, QUIZ_LIMITS.OPT_MAX));
  const badOpt = qz.optEls.find(el => !el._adValidate());
  if(badOpt){ badOpt.focus(); return; }

  const answer = quizAnswer();
  if(!answer.length){ toast('請勾選正確答案', true); return; }
  if(type === 'single' && answer.length !== 1){
    toast('單選題只能有一個正確答案', true);
    return;
  }

  if(!editing && list.length >= QUIZ_LIMITS.MAX_QUESTIONS){
    toast(`最多 ${QUIZ_LIMITS.MAX_QUESTIONS} 題，要新增請先刪掉一題`, true);
    return;
  }

  const cur   = editing ? list.find(x => x.id === editing) : null;
  const order = cur ? (cur.order || 0) : (list.length + 1);

  try{
    await DataStore.saveDoc('quiz', editing || null,
      quizFields({ type, q, opts, answer, time: cur && cur.time }, order));
    closeQuizModal();
    resetQuizForm();
    toast(editing ? '題目已更新' : '已新增一題');
  }catch(err){ writeFailed(err); }
});

function renderQuiz(){
  if(!loadedOnce.has('quiz')){
    qz.count.textContent = '目前 — 題';
    qz.list.innerHTML = skeletonHtml(3);
    return;
  }

  const list = DataStore.getQuiz().filter(it => !isPendingDelete('quiz', it.id));
  qz.count.textContent =
    `目前 ${list.length} 題（最多 ${QUIZ_LIMITS.MAX_QUESTIONS} 題）`;

  if(!list.length){
    qz.list.innerHTML = emptyState({
      title: '還沒有出題',
      body: `賓客那一頁現在用的是 ${QUIZ_DEFAULTS.length} 題預設題目。`
          + '載進來改成你們自己的故事，玩起來才有意思。',
      action: { label:'載入預設題目來改', id:'adQuizSeed' },
    });
    return;
  }

  qz.list.innerHTML = list.map((it, i) => {
    const answer = Array.isArray(it.answer) ? it.answer : [];
    const opts = (it.opts || []).map((o, oi) =>
      `${answer.includes(oi) ? '✓ ' : ''}${escapeHtml(o)}`).join('　／　');
    return `
      <div class="ad-quiz-item" data-id="${it.id}">
        <button class="ad-drag-handle" type="button" aria-label="拖曳調整順序">⠿</button>
        <div class="ad-item-main">
          <span class="ad-item-title">${i + 1}. ${escapeHtml(it.q || '（沒有題目）')}</span>
          <span class="ad-tag">${it.type === 'multi' ? '複選' : '單選'}</span>
          <span class="ad-item-sub">${opts}</span>
        </div>
        <div class="ad-item-actions">
          <button class="ad-edit ad-edit-inline" type="button" data-edit-quiz="${it.id}">編輯</button>
          <button class="ad-del ad-del-inline" type="button" data-del-quiz="${it.id}">刪除</button>
          ${rowMenuBtn('quiz', it.id)}
        </div>
      </div>`;
  }).join('');
}

/* 拖曳只有桌機用得順；50 題的清單就算能拖，也不可能把第 40 題拖到第 1 位。
   所以每一列都補一份「上移／下移／移到最前／移到最後」，
   刪除也一併收進來（原本它和「編輯」只隔 10px，很容易點錯）。 */
registerRowMenu('quiz', (id)=>{
  const list = DataStore.getQuiz().filter(it => !isPendingDelete('quiz', it.id));
  return [
    ...reorderMenuItems(list, id, (next)=> saveQuizOrder(next)),
    '-',
    { label:'編輯這一題', run: ()=> openQuizModal(DataStore.getQuiz().find(x => x.id === id)) },
    { label:'刪除這一題', danger:true, run: async ()=>{
      const ok = await confirmModal({ title:'刪除題目', message:'確定要刪掉這一題嗎？' });
      if(!ok) return;
      if(qz.id.value === id){ closeQuizModal(); resetQuizForm(); }
      scheduleUndoDelete('quiz', id, '這一題', renderQuiz);
    } },
  ];
});

/* 把 order 整批重編成 1…n（只寫真的變了的那幾份，不必整包重寫）。
   拖曳放開時呼叫一次，不是每移動一格就打一次 Firestore。 */
async function saveQuizOrder(idsInOrder){
  const list = DataStore.getQuiz();
  const byId = new Map(list.map(it => [it.id, it]));
  try{
    await Promise.all(idsInOrder.map((id, k) => {
      const it = byId.get(id);
      if(!it || it.order === k + 1) return null;
      return DataStore.saveDoc('quiz', it.id, quizFields(it, k + 1));
    }));
    toast('順序已更新', {
      /* 排錯了就按一下退回去 —— 拖曳很容易一口氣拖過頭 */
      actionLabel: '復原',
      duration: 5000,
      onAction: ()=> saveQuizOrder(list.filter(it => !isPendingDelete('quiz', it.id)).map(it => it.id)),
    });
  }catch(err){
    writeFailed(err, ()=> saveQuizOrder(idsInOrder));
    renderQuiz();
  }
}

/* ---------- 拖曳排序（Pointer Events，滑鼠與觸控通用） ----------
   隨堂考題目與時光展共用同一套。呼叫時給三樣東西：
   清單容器、一列的選擇器、放開時要做什麼（新順序、有沒有真的變）。 */
function setupDragSort(listEl, itemSel, onDrop){
  let dragEl = null, startY = 0;

  const rowsNow = ()=> Array.from(listEl.querySelectorAll(itemSel));

  listEl.addEventListener('pointerdown', (e)=>{
    const handle = e.target.closest('.ad-drag-handle');
    if(!handle || !listEl.contains(handle)) return;
    dragEl = handle.closest(itemSel);
    if(!dragEl) return;
    startY = e.clientY;
    dragEl.classList.add('is-dragging');
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  /* 邊緣自動捲動：不加這個的話，清單一長，拖到畫面邊緣就走不動了 */
  let edgeTimer = 0, edgeDir = 0, lastY = 0;
  function stopEdge(){ if(edgeTimer){ cancelAnimationFrame(edgeTimer); edgeTimer = 0; } edgeDir = 0; }
  function edgeStep(){
    edgeTimer = 0;
    if(!dragEl || !edgeDir) return;
    const before = window.scrollY;
    window.scrollBy(0, edgeDir * 12);
    /* 頁面捲動了多少，拖曳的起點就要補回多少，卡片才不會跟著飛走 */
    startY -= (window.scrollY - before);
    dragEl.style.transform = `translateY(${lastY - startY}px)`;
    edgeTimer = requestAnimationFrame(edgeStep);
  }

  listEl.addEventListener('pointermove', (e)=>{
    if(!dragEl) return;
    lastY = e.clientY;
    const EDGE = 80;
    const dir = e.clientY < EDGE ? -1
      : (e.clientY > window.innerHeight - EDGE ? 1 : 0);
    if(dir !== edgeDir){
      stopEdge();
      edgeDir = dir;
      if(dir) edgeTimer = requestAnimationFrame(edgeStep);
    }
    dragEl.style.transform = `translateY(${e.clientY - startY}px)`;

    /* 拖過相鄰項目的中點就跟它交換位置。
       DOM 順序換了之後，dragEl 沒被拖曳時「本來會在哪」也跟著往前／往後挪一列，
       所以交換的當下要把 startY 補回相同的量，讓 transform 疊上新的位置後
       視覺上不會跳一下 —— 也因為這樣，才不會在同一個 pointermove 裡
       因為「沒補償、位置估計爆掉」而一次連環跨過好幾列。 */
    const siblings = rowsNow().filter(el => el !== dragEl);
    for(const sib of siblings){
      const dragRect = dragEl.getBoundingClientRect();
      const dragMid = dragRect.top + dragRect.height / 2;
      const rect = sib.getBoundingClientRect();
      const sibMid = rect.top + rect.height / 2;
      if(dragEl.compareDocumentPosition(sib) & Node.DOCUMENT_POSITION_FOLLOWING && dragMid > sibMid){
        listEl.insertBefore(sib, dragEl);
        startY += rect.height;
      }else if(dragEl.compareDocumentPosition(sib) & Node.DOCUMENT_POSITION_PRECEDING && dragMid < sibMid){
        listEl.insertBefore(dragEl, sib);
        startY -= rect.height;
      }
      dragEl.style.transform = `translateY(${e.clientY - startY}px)`;
    }
  });

  function endDrag(){
    stopEdge();
    if(!dragEl) return;
    const el = dragEl;
    dragEl = null;
    el.classList.remove('is-dragging');
    el.style.transform = '';
    onDrop(rowsNow().map(x => x.dataset.id));
  }
  listEl.addEventListener('pointerup', endDrag);
  listEl.addEventListener('pointercancel', endDrag);
}

setupDragSort(qz.list, '.ad-quiz-item', (newOrder)=>{
  const oldOrder = DataStore.getQuiz()
    .filter(it => !isPendingDelete('quiz', it.id))
    .map(it => it.id);
  if(newOrder.join() !== oldOrder.join()) saveQuizOrder(newOrder);
  else renderQuiz(); // 位置沒變也要把題號（1. 2. 3.…）重畫回原狀
});

/* 第一次打開、題目還空著 → 把預設題目寫進來當起點。
   quizSeeded 記在 localStorage（以 siteId 分隔）：
   新人自己把題目全刪掉之後，不會又被我們補回來。 */
let quizSeeding = false;
async function seedQuiz(force){
  if(quizSeeding) return;
  if(DataStore.getQuiz().length) return;
  if(!force && LS.get('quizSeeded', false)) return;
  quizSeeding = true;
  try{
    /* 一次全部送出，新人馬上關掉分頁也不會只寫進一半 */
    await Promise.all(QUIZ_DEFAULTS.map((d, i) =>
      DataStore.saveDoc('quiz', null, quizFields(d, i + 1))));
    LS.set('quizSeeded', true);
    toast(`已載入 ${QUIZ_DEFAULTS.length} 題預設題目，可以直接改`);
  }catch(err){
    writeFailed(err);
  }
  quizSeeding = false;
}

document.addEventListener('data:quiz', ()=>{
  renderQuiz();
  seedQuiz(false);
});

qz.list.addEventListener('click', async (e)=>{
  const btn = e.target.closest('button');
  if(!btn) return;
  const d = btn.dataset;

  if(btn.id === 'adQuizSeed'){ seedQuiz(true); return; }

  if(d.editQuiz){
    const it = DataStore.getQuiz().find(x => x.id === d.editQuiz);
    if(it) openQuizModal(it);
    return;
  }

  if(d.delQuiz){
    const ok = await confirmModal({ title:'刪除題目', message:'確定要刪掉這一題嗎？' });
    if(!ok) return;
    if(qz.id.value === d.delQuiz){ closeQuizModal(); resetQuizForm(); }
    scheduleUndoDelete('quiz', d.delQuiz, '這一題', renderQuiz);
  }
});

/* ---------- 賓客的作答紀錄 ---------- */
function renderQuizVotes(){
  /* 第一筆 snapshot 回來之前顯示「—」，不要顯示 0 ——
     「0 人作答」和「還在讀」長得一樣，新人會以為真的沒人玩 */
  if(!loadedOnce.has('quizVotes')){
    qz.voteCnt.textContent = '—';
    qz.voteAvg.textContent = '—';
    return;
  }

  const votes = DataStore.getQuizVotes();
  qz.voteCnt.textContent = votes.length;

  const scored = votes.filter(v => Number(v.total) > 0);
  if(!scored.length){
    qz.voteAvg.textContent = '—';
    return;
  }
  const avg   = scored.reduce((s, v) => s + (Number(v.score) || 0), 0) / scored.length;
  /* 題數中途改過的話，以最多人作答的那個題數當分母 */
  const total = scored[scored.length - 1].total;
  qz.voteAvg.textContent = `${avg.toFixed(1)} / ${total}`;
}
document.addEventListener('data:quizVotes', renderQuizVotes);

document.getElementById('adQuizWipe').addEventListener('click', async ()=>{
  const n = DataStore.getQuizVotes().length;
  if(!n){ toast('目前還沒有人作答'); return; }
  const ok = await confirmModal({
    title: '清空作答紀錄',
    message: `確定要清空 ${n} 筆作答紀錄嗎？（題目不會被刪掉，但票數回不來）`,
    danger: true,
    requirePhrase: '確認刪除',
  });
  if(!ok) return;
  try{
    const removed = await DataStore.wipeCollection('quizVotes');
    toast(`已清空 ${removed} 筆作答紀錄`);
  }catch(err){ writeFailed(err); }
});

/* ============================================================
   後台首頁
   ------------------------------------------------------------
   第一次登入的新人看到的是十顆他沒看過的分頁名稱，
   沒有任何一句話說「先做哪一個」。這一頁補上那句話。

   三塊：
     1. 開場 —— 網站已經做好了，接下來要放什麼內容都在這裡改。
        兩個出口擺在最上面（查看婚禮網站／查看表單）
     2. 開始製作 —— 有順序的幾步，每一步右邊一顆直達的按鈕，
        已經填好的打勾
     3. 還有這兩個頁面 —— 指到「頁面設定」與「常見問題」

   「已經填好了嗎」一律用資料本身判斷，不另外記狀態 ——
   我們沒有辦法保證新人只用同一台裝置，也不該讓一個進度條
   在他換手機之後歸零。

   唯一的例外是第一步「把後台放到手機主畫面」：那件事問的本來就是
   「這一台裝置做過了沒」，資料庫裡沒有、也不該有它的答案，
   所以記在 localStorage（HOME_PIN_KEY，LS 以 siteId 分隔）——
   換一台手機就該再問一次，因為那台確實還沒放。
============================================================ */

/* 第一步的操作步驟。按「我已經完成」就收起來，按「再看一次」再打開。
   這是我們自己寫的說明文字（不是使用者資料），所以直接當 HTML 用。 */
const HOME_PIN_KEY = 'homePinned';
const HOME_PIN_GUIDE = `
  <div class="ad-step-guide-grp">
    <div class="ad-step-guide-hd">iPhone / iPad</div>
    <ol class="ad-step-guide-list">
      <li>用 Safari 打開這一頁的網址（要用 Safari，其他瀏覽器沒有這個選單）</li>
      <li>先登入一次</li>
      <li>按畫面下方中間的「分享」鍵（一個方框往上的箭頭）</li>
      <li>往下滑，找到「加入主畫面」</li>
      <li>名稱改成看得懂的，例如「婚禮後台」，按右上角「加入」</li>
    </ol>
  </div>
  <div class="ad-step-guide-grp">
    <div class="ad-step-guide-hd">Android</div>
    <ol class="ad-step-guide-list">
      <li>用 Chrome 打開這一頁的網址</li>
      <li>先登入一次</li>
      <li>按右上角的「⋮」</li>
      <li>選「加到主畫面」或「安裝應用程式」（看手機版本，兩個都對）</li>
      <li>名稱改成「婚禮後台」，按「新增」</li>
    </ol>
  </div>`;

/* 「婚禮前有空可以慢慢做」那一步涵蓋的四個功能。
   沒開通的不算在裡面（分母只數他真的有的東西），
   按鈕指向第一個還空著的那一頁 —— 「還沒做的下一件事」才是他要去的地方。
   給你的信存在 blessings（letters 是賓客投進來的悄悄話，不是同一份東西）。 */
const HOME_EXTRAS = [
  { tab:'letters',  hash:'letters',        has: () => DataStore.getBlessings().length > 0 },
  { tab:'quiz',     hash:'quiz/questions', has: () => DataStore.getQuiz().length      > 0 },
  { tab:'exhibits', hash:'exhibits',       has: () => DataStore.getExhibits().length  > 0 },
  { tab:'cards',    hash:'cards',          has: () => DataStore.getCards().length     > 0 },
];
const homeExtrasOn    = () => HOME_EXTRAS.filter(x => tabEnabled(x.tab));
const homeExtrasCount = () => homeExtrasOn().filter(x => x.has()).length;
function homeExtrasHash(){
  const on = homeExtrasOn();
  return (on.find(x => !x.has()) || on[0] || {}).hash || 'home';
}

const HOME_STEPS = [
  {
    tab: 'lobby', hash: 'lobby',
    title: '先把這一頁加到手機的主畫面',
    note: '之後打開就像一個 App，不用再找那串長長的網址。',
    guide: HOME_PIN_GUIDE,
    done: () => LS.get(HOME_PIN_KEY, false),
    doneText: '已經放到主畫面了',
  },
  {
    tab: 'lobby', hash: 'lobby',
    title: '把婚禮資訊填好',
    note: '六個段落，一次填一段就好：名稱、活動、時間地點、流程、賓客指南、你們的故事。',
    done: () => !!(siteData().venueName || siteData().venueAddress),
    doneText: '已經填好了',
  },
  {
    tab: 'rsvpForm', hash: 'rsvpForm',
    title: '想問賓客哪些事',
    note: '出席人數、素食幾份、要不要兒童座椅…想問的都可以打開。',
    done: () => 'rsvpContactMethods' in siteData(),
    doneText: '已經設定過了',
  },
  {
    /* 當日流程與自訂內容是同一件事的兩半（都是「大廳還能再放什麼」），
       所以合成一步。按鈕指到自訂內容 —— 流程那一頁多數人填完就不再回來 */
    tab: 'lobby', hash: 'lobby/explore',
    title: '再多放一點內容',
    note: '當天的流程、接駁車、電子紅包…想告訴賓客的都放得進去。',
    done: () => siteSchedule().length > 0 || DataStore.getExplore().length > 0,
    doneText: () => [
      siteSchedule().length ? '已經填寫當日流程' : '',
      DataStore.getExplore().length ? `自訂內容有 ${DataStore.getExplore().length} 項` : '',
    ].filter(Boolean).join('、'),
  },
  {
    /* 發連結之前的最後一關是「現在賓客看得到哪幾頁」，所以指到頁面設定；
       做完了沒有還是看回覆進來了沒 */
    tab: 'rsvp', hash: 'pages',
    title: '發送連結給賓客',
    note: '發之前先看一眼：現在想讓賓客看到哪幾頁。',
    done: () => DataStore.getRSVPCount() > 0,
    doneText: () => `已經收到 ${DataStore.getRSVPCount()} 份回覆`,
  },
  {
    tabs: ['letters', 'quiz', 'exhibits', 'cards'],
    hash: homeExtrasHash,
    title: '婚禮前有空可以慢慢做',
    note: '給你的信、新人隨堂考、時光展、婚禮小卡，有空再一樣一樣來。',
    done: () => homeExtrasCount() > 0,
    doneText: () => `已經完成 ${homeExtrasCount()} 項`,
  },
  {
    tab: 'seatingPlan', hash: 'seatingPlan/board',
    title: '開始安排座位',
    note: '已經回覆的賓客可以直接抓進來排，不用重打一次。',
  },
  {
    tab: 'butler', hash: 'butler/links',
    title: '婚宴當天的收禮',
    note: '產生連結交給幫忙的親友，他們記的每一筆都會即時回到這裡。',
  },
];

const homeStepsEl = document.getElementById('adHomeSteps');

/* 第一步的操作步驟現在是打開的嗎。
   打勾之後預設收起來，按「再看一次」才又打開 —— 只記在這一次瀏覽裡，
   重新整理就回到「做完了就收好」的樣子。 */
let homeGuideOpen = false;

function homeStepText(v){
  return typeof v === 'function' ? v() : v;
}

/* 這一步要不要出現。tabs 是「涵蓋好幾個功能」的那一步（婚禮前慢慢做）：
   只要其中一個開通了就該看得到，四個都沒開才整步收掉 */
function homeStepShown(s){
  if(Array.isArray(s.tabs)) return s.tabs.some(tabEnabled);
  return !s.tab || tabEnabled(s.tab);
}

/* 這一步「做完了沒有」。判斷不出來（例如排桌、收禮那種沒有明確終點的）
   就回 null —— 那不是「還沒做」，只是不該打勾 */
function homeStepDone(step){
  if(typeof step.done !== 'function') return null;
  try{ return !!step.done(); }
  catch{ return null; }
}

/* ============================================================
   頁面設定（側欄最下面那顆分頁）
   ------------------------------------------------------------
   「這一頁現在要不要讓賓客看到」由新人自己決定 —— 內容還沒寫完的
   先收起來、婚禮當天再打開，也可以排一個時間讓它自己開。

   和側欄的鎖頭是**兩層不同的開關**，不要混在一起看：

     sites.pages         我們幫這組新人開了哪幾頁（＝買了什麼）。
                         新人改不動，關著的那幾頁在這裡是灰的、掛鎖頭。
     sites.pagePublish   新人自己的「現在公開了沒」＋排程時間。
                         只影響賓客看不看得到入口，規則不讀它
                         （判斷在 js/wed-model.js 的 pageVisible()）。

   桌次是唯一的例外：它的開／關早就存在 seatingFeatureEnabled
   （前台與 check-site.js 都還讀那一欄），所以這裡寫的時候
   兩個欄位一起更新。這一列就是桌次唯一的開關，「桌次」分頁上
   不再另外放一顆。

   排程沒有後端：時間到了不會有人寫回資料庫，而是賓客每次開頁面
   都重新判斷一次「現在過了那個時間沒有」。所以新人排完就可以關掉後台。
============================================================ */
const pagesSecEl  = document.getElementById('adPagesSec');
const pageListEl  = document.getElementById('adPageList');
const pagePrevEl  = document.getElementById('adPagePreview');

/* 這一區要列哪幾頁：賓客看得到、而且可以關掉的那些。
   出席回覆（邀請函）不列 —— 那是對外分享的那個連結本身，
   要停止收回覆的話在「表單設定」設截止日，不是把整頁收起來。
   ★ 清單是從 site-context.js 的 PAGES 長出來的，
     之後新增的頁面會自己出現在這裡，不必回來改這一份。 */
function pageSettingRows(){
  const S = window.SITE;
  if(!S || !S.pages) return [];
  return Object.keys(S.pages)
    .filter(key => S.pages[key].optional && key !== 'rsvp')
    .map(key => {
      const open = S.isPageOn(key);
      /* 還沒對外開放的功能連鎖頭都不掛（和側欄的 'off' 同一個判斷）：
         賣不出去的東西不該出現在新人的清單上 */
      if(!open && S.isUnreleased && S.isUnreleased(key)) return null;
      const e = S.pagePublish(key);
      return {
        key,
        label:  S.pages[key].label,
        locked: !open,
        /* 沒開通的那一頁一律當成「關著」：pagePublish 沒設定過的預設是
           on:true（見 wed-model.js 的 pagePublishEntry），照著畫的話
           開關會亮著、右邊那支手機也會多列一行 —— 但賓客根本進不去
           （判斷先卡在 isPageOn）。畫面不能和賓客看到的說不一樣。 */
        on:     open ? e.on : false,
        at:     open ? e.at : null,
      };
    })
    .filter(Boolean);
}

function pageRowLive(row){
  return row.on || (row.at !== null && Date.now() >= row.at);
}

/* epoch ms ↔ <input type="datetime-local">。
   輸入框給的是「新人自己電腦上的牆上時間」，存進去的是絕對時間 ——
   排程是給新人自己看的（他就在婚禮現場），不換算婚禮時區。 */
function toLocalInput(ms){
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
       + `T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* 一列裡只留「標題 ＋ 排程 ＋ 開關」，狀態不再每一列都寫一句：
   開著沒開著開關自己就看得出來，鎖頭那一列旁邊有問號。
   剩下唯一沒地方講的是**排程的那個時間**，所以只有排了程的那幾列
   才長出這一行 —— 它是這一列裡唯一還有新資訊的一句話。 */
function pageStateText(row){
  if(row.locked || row.at === null) return '';
  return Date.now() >= row.at
    ? `已自動開啟（${fmtTime(row.at)}）`
    : `${fmtTime(row.at)} 自動開啟`;
}

/* 沒開通的那一列，開關是死的。死的開關按下去什麼都不發生，
   新人只會以為壞掉了 —— 所以按下去要有人回他一句話，並且說清楚要找誰。 */
const PAGE_LOCK_MSG = '這個功能還沒開通，用官方帳號跟我們說一聲就可以開';

/* 那一句話由旁邊的問號（Feather 的 help-circle）帶出來：
   桌機滑過去就看得到，觸控裝置點一下 —— 兩邊都不必先按下一顆看起來
   按不動的開關才知道發生什麼事。按鈕上刻意沒有文字：
   「為什麼不能開？」一整句會比頁名自己還長。

   形狀是**浮在上面的 tooltip**，不是長在那一列裡的一塊說明：
   說明如果撐開那一列，滑過去、滑開就會把下面整排往下推再收回來——
   只是想知道「為什麼不能開」，整頁跟著跳兩次。所以照側欄 tooltip
   （bindNavTips）那一套：render 到 body、position:fixed，開關收合
   都不動到版面。

   和側欄那一顆的差別是它**收得到滑鼠**：裡面有一顆「用官方帳號聯繫」，
   所以游標從問號滑進 tooltip 不算離開（pointer-events 是開的），
   點一下開起來的那次還會釘住，不會滑開就跑掉。 */
const pageLockTip = (function(){
  let el = null, forBtn = null, pinned = false, timer = 0;

  function build(){
    if(el) return el;
    el = document.createElement('div');
    el.className = 'ad-page-tip';
    el.id = 'adPageLockTip';
    el.setAttribute('role', 'tooltip');
    el.setAttribute('data-page-lock', '');
    el.hidden = true;
    el.innerHTML = `
      <p class="ad-page-lock-msg">${escapeHtml(PAGE_LOCK_MSG)}</p>
      <div class="ad-row">
        <a class="btn small" href="${escapeHtml(SUPPORT_LINE_URL)}"
           target="_blank" rel="noopener noreferrer">用官方帳號聯繫 ↗</a>
      </div>
      <div class="ad-hint">
        開通之後這一列就會活過來，換你自己決定什麼時候讓賓客看到。
        <b>現有的資料一筆都不會動。</b>
      </div>`;
    /* 游標停在 tooltip 上就不要收 —— 那顆連結是要點得到的 */
    el.addEventListener('pointerenter', ()=> clearTimeout(timer));
    el.addEventListener('pointerleave', ()=>{ if(!pinned) hide(); });
    document.body.appendChild(el);
    return el;
  }

  /* 貼在問號下面、對著它置中；下面塞不下就翻到上面去。
     兩邊各留 10px，窄螢幕上不會被切掉。 */
  function place(anchor){
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const gap = 10, edge = 10;

    let below = true;
    let top = r.bottom + gap;
    if(top + h > window.innerHeight - edge && r.top - gap - h > edge){
      below = false;
      top = r.top - gap - h;
    }
    top = Math.max(edge, Math.min(top, window.innerHeight - h - edge));

    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(edge, Math.min(left, window.innerWidth - w - edge));

    el.classList.toggle('is-below', below);
    el.classList.toggle('is-above', !below);
    /* 箭頭指回那顆問號 —— tooltip 被畫面邊緣推開時也還指得準 */
    const arrow = Math.max(14, Math.min(r.left + r.width / 2 - left, w - 14));
    el.style.setProperty('--tip-arrow', `${Math.round(arrow)}px`);
    el.style.top  = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
  }

  /* pin＝他自己點開的（或用鍵盤打開的）：滑開不收，要按 Esc、
     點別的地方、或再按一次那顆問號才收。滑過去帶出來的那次不釘。 */
  function show(btn, opts){
    if(!btn) return;
    clearTimeout(timer);
    build();
    const same = forBtn === btn;
    if(forBtn && !same) forget(forBtn);
    forBtn = btn;
    /* 滑過去（不帶 pin）不會把已經釘住的那一則解開 */
    pinned = !!(opts && opts.pin) || (pinned && same);
    el.hidden = false;
    place(btn);
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-describedby', el.id);
    requestAnimationFrame(()=> el.classList.add('is-on'));
  }

  function forget(btn){
    btn.setAttribute('aria-expanded', 'false');
    btn.removeAttribute('aria-describedby');
  }

  function hide(){
    clearTimeout(timer);
    pinned = false;
    if(forBtn){ forget(forBtn); forBtn = null; }
    if(!el || el.hidden) return;
    el.classList.remove('is-on');
    /* 等淡出跑完再收起來，不然下一次會從上一則的位置閃現
       （和側欄 tooltip 同一套） */
    timer = setTimeout(()=>{ el.hidden = true; }, 200);
  }

  /* 滑鼠離開問號之後留一點時間走到 tooltip 上（中間隔著 10px） */
  function hideSoon(){
    if(pinned) return;
    clearTimeout(timer);
    timer = setTimeout(hide, 140);
  }

  return {
    show, hide, hideSoon,
    isOpenFor: (btn) => !!el && !el.hidden && forBtn === btn,
    contains:  (node) => !!el && !!node && el.contains(node),
    /* 鍵盤打開的那次把焦點送進去，不然 tooltip 在 body 最後面，
       Tab 過去要先走完整頁 —— 那顆連結等於按不到 */
    focusIn(){ el && el.querySelector('a')?.focus(); },
  };
})();

function pageRowHtml(row){
  const live = pageRowLive(row);
  const schedFuture = !row.on && row.at !== null && Date.now() < row.at;
  const state = pageStateText(row);
  return `
  <div class="ad-page-row${row.locked ? ' is-locked' : ''}${
         !row.locked && live ? ' is-live' : ''}"
       data-page-row="${escapeHtml(row.key)}">
    <div class="ad-page-main">
      <div class="ad-page-name">
        <span class="ad-page-name-text">${escapeHtml(row.label)}</span>${
        row.locked ? lockIconHtml('ad-ic-lock') : ''}
        ${row.locked
          ? `<button class="ad-page-why" type="button" data-page-why
              aria-expanded="false" aria-label="為什麼不能開？">
              <svg class="ad-ic" viewBox="0 0 48 48" aria-hidden="true"><use href="#shin9-help"/></svg>
            </button>`
          : `<button class="ad-page-when" type="button" data-page-when
              aria-expanded="false">${schedFuture ? '改排程' : '設定自動打開'}</button>`}
      </div>
      ${state ? `<div class="ad-page-state${schedFuture ? ' is-sched' : ''}">${
        !row.locked && live
          ? `<svg class="ad-state-ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#shin9-eye"/></svg>`
          : ''}<span>${escapeHtml(state)}</span></div>` : ''}
    </div>

    <div class="ad-page-act">
      <label class="ad-toggle">
        <input type="checkbox" data-page-on
               ${!row.locked && live ? 'checked' : ''}
               ${row.locked ? 'disabled' : ''}
               aria-label="${escapeHtml(row.label)}要不要讓賓客看到">
        <span class="ad-toggle-track" aria-hidden="true"></span>
      </label>
    </div>

    ${row.locked ? '' : `
    <div class="ad-page-sched" data-page-sched hidden>
      <label class="ad-page-sched-lab">
        什麼時候自動開啟
        <input class="ad-input ad-input-when" type="datetime-local" data-page-at
               value="${row.at !== null ? escapeHtml(toLocalInput(row.at)) : ''}">
      </label>
      <div class="ad-row">
        <button class="btn small" type="button" data-page-sched-save>設定排程</button>
        ${row.at !== null
          ? '<button class="btn small ghost" type="button" data-page-sched-clear>取消排程</button>'
          : ''}
      </div>
      <div class="ad-hint">
        時間到了這一頁就會自己出現，<b>不用回來按任何東西</b>。
        時間以你現在這台裝置的時間為準。
      </div>
    </div>`}
  </div>`;
}

/* 手機示意：賓客現在打開首頁**真的看得到**的入口。
   收起來的那幾頁直接不出現 —— 這一支手機就是賓客的畫面，
   在上面畫一排賓客看不到的東西，等於在示意一件沒發生的事。
   「哪幾頁被我收起來了」左邊那一排每一列都寫著，不必在這裡再講一次。 */
function renderPagePreview(rows){
  if(!pagePrevEl) return;
  const live = rows.filter(pageRowLive);
  pagePrevEl.innerHTML = live.length
    ? live.map(row => `<li class="ad-phone-item">
        <span class="ad-phone-item-name">${escapeHtml(row.label)}</span>
      </li>`).join('')
    : '<li class="ad-phone-empty">目前全部收起來了，賓客只看得到首頁</li>';
}

function renderPageSettings(){
  if(!pageListEl || !pagesSecEl) return;
  /* 重畫會把問號整顆換掉，浮在上面的那一則先收起來（不然它會指著空氣） */
  pageLockTip.hide();

  /* 手機示意的標題就寫這組新人的名字，一眼看得出那是自己的網站 */
  const phoneTitle = document.getElementById('adPhoneTitle');
  const couple = (window.WED && window.WED.couple) || '';
  if(phoneTitle && couple) phoneTitle.textContent = couple;

  const rows = pageSettingRows();
  pagesSecEl.hidden = !rows.length;
  /* 一頁都沒得收的站台（理論上只有全部功能都還沒對外開放時才會發生），
     側欄那顆分頁也一起收起來 —— 點進去只有一片空白比沒有這顆按鈕更糟。
     這一支在 applyTabVisibility 之後才跑，所以蓋得過它的 hidden。 */
  const pagesTab = document.querySelector('#adSide .ad-tab[data-tab="pages"]');
  if(pagesTab) pagesTab.hidden = !rows.length;
  /* 首頁最下面那張「頁面設定」的出口卡同理，不要指向一顆不存在的分頁 */
  const pagesCta = document.querySelector('.ad-more-item[data-empty-hash="pages"]');
  if(pagesCta) pagesCta.hidden = !rows.length;
  pageListEl.innerHTML = rows.map(pageRowHtml).join('');
  renderPagePreview(rows);
}

/* 寫回資料庫：整份 pagePublish 一起送（Firestore 的 map 是整欄覆蓋）。
   只保留認得的頁面代號 —— 規則擋的是筆數，這裡負責不讓它長出垃圾。 */
async function savePagePublish(key, next){
  const S = window.SITE;
  const known = new Set(Object.keys((S && S.pages) || {}));
  const cur = siteData().pagePublish;
  const map = {};
  if(cur && typeof cur === 'object'){
    Object.keys(cur).forEach(k => {
      if(!known.has(k) || k === key) return;
      const row = cur[k] && typeof cur[k] === 'object' ? cur[k] : null;
      if(!row) return;
      const at = Number(row.at);
      map[k] = { on: row.on === true, at: Number.isFinite(at) && at > 0 ? at : null };
    });
  }
  map[key] = { on: next.on === true, at: next.at || null };

  const patch = { pagePublish: map };
  /* 桌次的開關本來就在 seatingFeatureEnabled，兩邊一起更新 */
  if(key === 'seating') patch.seatingFeatureEnabled = next.on === true;

  await DataStore.saveSiteFields(patch);
  renderPageSettings();
}

function pageRowKey(el){
  const box = el.closest('[data-page-row]');
  return box ? box.dataset.pageRow : '';
}

if(pageListEl){
  pageListEl.addEventListener('change', async (e)=>{
    const el = e.target.closest('[data-page-on]');
    if(!el) return;
    const key = pageRowKey(el);
    const on = el.checked;
    el.disabled = true;
    try{
      /* 打開＝現在就公開，排程沒有意義了；關掉也一併清掉排程，
         不然「關起來」過幾小時又自己開回來，那不是新人按下去的意思 */
      await savePagePublish(key, { on, at: null });
      toast(on ? '已開放，賓客現在看得到這一頁' : '已收起來，賓客看不到這一頁');
    }catch(err){
      /* 存不進去就把開關扳回原本的狀態，畫面不要和資料庫說不一樣的話 */
      renderPageSettings();
      writeFailed(err);
    }
  });

  pageListEl.addEventListener('click', async (e)=>{
    /* 沒開通的那一列。兩個入口，帶出來的是同一則 tooltip：
         問號  —— 「這是什麼？」（觸控靠點的；桌機滑過去就開了，見下面）
         開關  —— 「我要打開它」。開關是 disabled 的，按在它身上不會有
                   change 事件（CSS 把 disabled 的 input 設成
                   pointer-events:none，點擊才落到外層的 <label> 上、
                   冒泡到這裡），所以按下去的回應要在這裡給。
       tooltip 本身在 <body> 上，點裡面那顆連結不會走到這裡。 */
    const lockedRow = e.target.closest('.ad-page-row.is-locked');
    if(lockedRow){
      const why    = lockedRow.querySelector('[data-page-why]');
      const viaWhy = !!e.target.closest('[data-page-why]');
      /* 問號：點一下開、再點一下收（觸控就是這樣用的）。
         開關：他要的是「打開它」，一律給說明，不會不小心收掉。 */
      if(viaWhy && pageLockTip.isOpenFor(why)) pageLockTip.hide();
      else {
        pageLockTip.show(why, { pin:true });
        /* detail:0 ＝ 用鍵盤按下去的：焦點送進 tooltip，
           那顆「用官方帳號聯繫」才按得到 */
        if(viaWhy && e.detail === 0) pageLockTip.focusIn();
      }
      /* 按了那顆按不動的開關才吐 toast —— 問號是「我想知道」，
         浮出來那段說明就是答案，不必再有人在角落喊一次。 */
      if(!viaWhy) toast(PAGE_LOCK_MSG);
      return;
    }

    const openBtn = e.target.closest('[data-page-when]');
    if(openBtn){
      const box = openBtn.closest('[data-page-row]').querySelector('[data-page-sched]');
      const show = box.hidden;
      box.hidden = !show;
      openBtn.setAttribute('aria-expanded', String(show));
      if(show) box.querySelector('[data-page-at]').focus();
      return;
    }

    const saveBtn = e.target.closest('[data-page-sched-save]');
    if(saveBtn){
      const key = pageRowKey(saveBtn);
      const input = saveBtn.closest('[data-page-sched]').querySelector('[data-page-at]');
      const at = new Date(input.value).getTime();
      if(!input.value || !Number.isFinite(at)){
        toast('請先選一個日期與時間', true);
        return;
      }
      if(at <= Date.now()){
        toast('這個時間已經過了，直接把上面的開關打開就好', true);
        return;
      }
      await runSave(saveBtn, async ()=>{
        await savePagePublish(key, { on:false, at });
        toast(`已排程：${fmtTime(at)} 自動開啟`);
      });
      return;
    }

    const clearBtn = e.target.closest('[data-page-sched-clear]');
    if(clearBtn){
      const key = pageRowKey(clearBtn);
      await runSave(clearBtn, async ()=>{
        await savePagePublish(key, { on:false, at:null });
        toast('已取消排程，這一頁維持收起來');
      });
    }
  });

  /* 桌機：滑過問號就看得到那句話，不必先點。
     能力判斷不是寬度判斷 —— iPad 橫向有 1194px，但它是觸控裝置
     （和側欄 tooltip 的 bindNavTips 同一套判斷）。
     從問號滑進 tooltip 不算離開：那裡面有一顆「用官方帳號聯繫」，
     滑得到也點得到。 */
  const finePointer = window.matchMedia('(hover:hover) and (pointer:fine)');

  pageListEl.addEventListener('pointerover', (e)=>{
    if(!finePointer.matches || e.pointerType === 'touch') return;
    const why = e.target.closest('[data-page-why]');
    if(why) pageLockTip.show(why);
  });

  pageListEl.addEventListener('pointerout', (e)=>{
    if(!finePointer.matches || e.pointerType === 'touch') return;
    const why = e.target.closest('[data-page-why]');
    if(!why) return;
    /* 還在問號裡面移動、或正要滑進 tooltip，都不算離開 */
    const to = e.relatedTarget;
    if(to && (why.contains(to) || pageLockTip.contains(to))) return;
    pageLockTip.hideSoon();
  });

  /* 鍵盤：Tab 到問號上和滑過去是同一件事（Enter 按下去才釘住並把焦點
     送進 tooltip，見上面的 click）。 */
  pageListEl.addEventListener('focusin', (e)=>{
    const why = e.target.closest('[data-page-why]');
    if(why) pageLockTip.show(why);
  });

  pageListEl.addEventListener('focusout', (e)=>{
    const why = e.target.closest('[data-page-why]');
    if(!why) return;
    if(e.relatedTarget && pageLockTip.contains(e.relatedTarget)) return;
    /* 滑鼠還停在問號上時不收 —— 焦點離開不代表他不看了 */
    if(why.matches(':hover')) return;
    pageLockTip.hideSoon();
  });

  /* 浮層的通則：版面一動就指不準了，捲動、轉向、換分頁一律先收起來；
     Esc 與點別的地方也收（點開來釘住的那一則只剩這幾個出口）。 */
  window.addEventListener('scroll', ()=> pageLockTip.hide(), true);
  window.addEventListener('resize', ()=> pageLockTip.hide());
  window.addEventListener('hashchange', ()=> pageLockTip.hide());
  document.addEventListener('keydown', (e)=>{
    if(e.key === 'Escape') pageLockTip.hide();
  });
  document.addEventListener('click', (e)=>{
    /* 沒開通的那一列裡面點哪裡都是「我想知道為什麼」（問號、那顆按不動
       的開關都算），上面的 handler 剛開起來，別在這裡馬上關掉 */
    if(e.target.closest('.ad-page-row.is-locked')) return;
    if(pageLockTip.contains(e.target)) return;
    pageLockTip.hide();
  });
}

function renderHome(){
  if(!homeStepsEl) return;

  /* 沒開的功能不該出現在「開始製作」——
     叫新人去點一顆鎖著的分頁是最糟的第一步 */
  const steps = HOME_STEPS.filter(homeStepShown);

  homeStepsEl.innerHTML = steps.map((s, i) => {
    const done  = homeStepDone(s);
    const state = done ? homeStepText(s.doneText) : '';

    /* 有操作步驟的那一步（第一步）不跳去別的分頁，就在這一列裡展開／收起。
       做完之前一直開著，按了「我已經完成」才收 —— 那一刻他手上就拿著手機，
       收起來之後這一列只剩一行字，不會再擋著下面真正要填的東西。

       它的按鈕也不站在右邊那一欄：那一欄是垂直置中的，展開時會被拉到
       整疊操作步驟的中間，離「我已經完成」在講的那一行標題很遠。
       所以這一步的按鈕跟著標題走，就在標題右邊。 */
    const guideOn = !!s.guide && (!done || homeGuideOpen);
    const act = s.guide
      ? `<button class="btn small ${guideOn ? '' : 'ghost'}" type="button"
                data-home-guide="${guideOn ? 'done' : 'open'}">${
                  guideOn ? '我已經完成' : '再看一次'}</button>`
      : `<button class="btn small ${done ? 'ghost' : ''}" type="button"
                data-empty-hash="${escapeHtml(homeStepText(s.hash))}">${
                  done ? '再看一次' : '開始'}</button>`;

    return `<li class="ad-step${done ? ' is-done' : ''}">
      <span class="ad-step-no">${done
        ? `<svg class="ad-ic" viewBox="0 0 48 48" aria-hidden="true"><use href="#shin9-check"/></svg>`
        : String(i + 1)}</span>
      <div class="ad-step-main">
        <div class="ad-step-head">
          <div class="ad-step-title">${escapeHtml(s.title)}${
            state ? `<span class="ad-step-state">✓ ${escapeHtml(state)}</span>` : ''}</div>
          ${s.guide ? act : ''}
        </div>
        ${s.note ? `<p class="ad-step-note">${escapeHtml(s.note)}</p>` : ''}
        ${guideOn ? `<div class="ad-step-guide">${s.guide}</div>` : ''}
      </div>
      ${s.guide ? '' : `<div class="ad-step-act">${act}</div>`}
    </li>`;
  }).join('');

  /* 「還剩幾步」會讓人覺得自己落後了。改成說「已經完成幾件」——
     同一份進度，講的是他做到哪裡，不是他欠了什麼。 */
  const left = steps.filter(s => homeStepDone(s) === false).length;
  const done = steps.filter(s => homeStepDone(s) === true).length;
  setPageSub('adHomeSub', left
    ? `已經完成 <b>${done}</b> 件，剩下的不用急，隨時回來做`
    : '該做的都差不多了，隨時可以回來改');
}

/* 「我已經完成」＝打勾並把操作步驟收起來；「再看一次」＝再打開。
   再看一次不會把勾拿掉 —— 放到主畫面這件事做過就是做過了。 */
homeStepsEl?.addEventListener('click', (e)=>{
  const btn = e.target.closest('[data-home-guide]');
  if(!btn) return;
  homeGuideOpen = btn.dataset.homeGuide === 'open';
  if(!homeGuideOpen) LS.set(HOME_PIN_KEY, true);
  renderHome();
});

/* 資料進來之後，「這一步做完了沒」的答案會變，重畫一次。
   給你的信是 blessings，letters 是悄悄話（首頁不看它） */
['rsvps', 'blessings', 'cards', 'exhibits', 'quiz', 'explore']
  .forEach(key => document.addEventListener(`data:${key}`, renderHome));

/* 頂列的「新人後台」＝回首頁（和一般網站點 logo 回首頁一樣） */
document.getElementById('adHomeBtn')?.addEventListener('click', ()=>{
  location.hash = 'home';
});

/* ============================================================
   收禮小幫手（後台這一側）
   ------------------------------------------------------------
   工具本身是另一個網址：/butler#{token}，交給婚宴當天幫忙收禮的
   親友用（見 public/js/butler.js）。後台只做兩件事：

     1. 產生／收回那些連結，並把賓客名單「匯」過去
     2. 把現場記下來的每一筆與統計接回來給新人看

   為什麼名單是匯過去而不是接過去
   ------------------------------------------------------------
   收禮台在婚宴當天要的是「現在這一版」名單。如果直接讀排桌草稿，
   新人在休息室調一下桌次，收禮台的畫面就會跟著跳 ——
   而且排桌草稿與出席回覆都是 ownerEmails 才讀得到的資料，
   拿著連結的親友本來就不該讀得到整份 RSVP。
   所以匯入是「複製一份必要欄位過去」，兩件事因此都成立。

   連結與通行碼存在 sites/{siteId}/butlerLinks（只有新人讀得到），
   收禮簿本身在最上層的 butlers/{bookId}——
   bookId 是 token 與通行碼推導出來的（見 js/butler-key.js）。
============================================================ */
const Butler = (() => {
  const el = {
    sum:      document.getElementById('adBtSum'),
    sumSub:   document.getElementById('adBtSumSub'),
    stats:    document.getElementById('adBtStats'),
    count:    document.getElementById('adBtCount'),
    filter:   document.getElementById('adBtFilter'),
    byWho:    document.getElementById('adBtByWho'),
    links:    document.getElementById('adBtLinks'),
    newLink:  document.getElementById('adBtNewLink'),
    exportBtn:document.getElementById('adBtExport'),
    noLink:   document.getElementById('adBtNoLink'),
    banner:   document.getElementById('adBtNoLinkBanner'),
    bannerNew:document.getElementById('adBtBannerNew'),
    meta:     document.getElementById('adBtMeta'),
    tableWrap:document.getElementById('adBtTableWrap'),
  };

  /* 婚宴當天 300 筆全部一次畫出來，手機捲起來會卡；
     回覆名單／桌次名單／悄悄話都有分頁，這裡本來漏了 */
  const pager = pagerState('butler');
  /* 第一筆 snapshot 回來之前不要顯示「目前 0 筆」——
     那和「現場還沒有記下任何一筆」長得一模一樣 */
  let loaded = false;

  let started = false;
  let links = [];                 /* butlerLinks 的內容 */
  const books = new Map();        /* bookId → butlers/{bookId} 的內容 */
  const entriesOf = new Map();    /* bookId → 那一本的收禮紀錄 */
  const subscribed = new Set();   /* 已經訂閱過的 bookId */
  let filterText = '';

  /* 金額遮不遮，統計與明細各管各的：
       統計（stats）  預設遮起來（網路銀行的作法）。婚宴當天這一頁常常就開著
                      擺在收禮台上 —— 旁邊經過的人不該一眼看到今天收了多少。
       明細（entries）預設打開。會翻到這一頁的人就是要對帳、要改金額，
                      一筆一筆都是「$ ---」的話等於什麼都做不了。
     刻意「不」記進 localStorage：每次重新打開都回到預設才有意義。 */
  const moneyHidden = { stats: true, entries: false };
  /* 遮住時的樣子。字元之間夾 U+2060 word joiner、錢字號後面用不斷行空格 ——
     不然「$ ---」在窄欄位（手機的禮金欄）會被拆成「$ --」＋「-」兩行 */
  const MONEY_MASK = '$\u00A0-\u2060-\u2060-';

  const fb = () => window.fb;
  const siteId = () => window.SITE.siteId;

  function money(n, scope){
    if(moneyHidden[scope]) return MONEY_MASK;
    return '$' + (Number(n) || 0).toLocaleString('en-US');
  }

  /* 兩顆眼睛：data-money-eye 的值就是它管的那一頁（stats／entries） */
  function eyeButtons(){ return Array.from(document.querySelectorAll('[data-money-eye]')); }

  function syncEyes(){
    eyeButtons().forEach(btn => {
      const on = !moneyHidden[btn.dataset.moneyEye];
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? '遮住金額' : '顯示金額');
      const tx = btn.querySelector('.ad-eye-tx');
      if(tx) tx.textContent = on ? '遮住金額' : '顯示金額';
    });
  }

  function toggleMoney(scope){
    moneyHidden[scope] = !moneyHidden[scope];
    syncEyes();
    renderAll();
  }

  /* 所有連結的紀錄合起來看：四五個人共用同一組連結時就是同一本，
     真的分了兩組（收禮台／送客桌）也要加在一起才是這場婚禮的總數 */
  function allEntries(){
    const out = [];
    links.forEach(l => (entriesOf.get(l.bookId) || []).forEach(e => out.push(e)));
    return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function totals(list){
    let amount = 0, boxes = 0, people = 0, gifted = 0;
    list.forEach(e => {
      amount += Number(e.amount) || 0;
      boxes  += Number(e.boxes)  || 0;
      people += Number(e.people) || 0;
      if(e.gift === true) gifted += 1;
    });
    return { amount, boxes, people, gifted, count: list.length };
  }

  /* ---------- 訂閱 ---------- */
  function init(){
    if(started) return;
    started = true;

    const { db, collection, query, orderBy, onSnapshot } = fb();
    onSnapshot(
      query(collection(db, 'sites', siteId(), 'butlerLinks'), orderBy('createdAt', 'asc')),
      snap => {
        links = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        /* 一組連結都沒有 → 不會有任何 entries snapshot 回來，
           這時候「目前 0 筆」是真的，不是還在讀 */
        if(!links.length) loaded = true;
        links.forEach(watchBook);
        renderAll();
      },
      err => {
        console.warn('[admin] 收禮連結讀取失敗', err.code || err);
        loaded = true;
        el.links.innerHTML = emptyState({
          title: '讀不到收禮連結',
          body: '可能只是網路慢了一拍，或登入狀態過期了。先重新登入一次；'
              + '還是不行的話，確認這個帳號在新人帳號名單裡。',
          action: { label:'重新登入', relogin:true },
        });
        renderAll();
      },
    );

    renderAll();   /* 先畫 skeleton，不要留一張空表 */
  }

  /* 一組連結配一本收禮簿，兩份都要盯著：
     簿子本身有名單與停用狀態，entries 才是現場記下來的每一筆 */
  function watchBook(link){
    if(!link.bookId || subscribed.has(link.bookId)) return;
    subscribed.add(link.bookId);
    const { db, doc, collection, query, orderBy, onSnapshot } = fb();

    onSnapshot(doc(db, 'butlers', link.bookId), s => {
      if(s.exists()) books.set(link.bookId, s.data());
      else books.delete(link.bookId);
      renderAll();
    }, err => console.warn('[admin] 收禮簿讀取失敗', err.code || err));

    onSnapshot(
      query(collection(db, 'butlers', link.bookId, 'entries'), orderBy('createdAt', 'desc')),
      s => {
        entriesOf.set(link.bookId, s.docs.map(d => ({ id: d.id, bookId: link.bookId, ...d.data() })));
        loaded = true;
        renderAll();
      },
      err => console.warn('[admin] 收禮紀錄讀取失敗', err.code || err),
    );
  }

  /* 一組連結都沒有 → 統計與明細那兩頁做不了事，最上面橫一條提醒。
     「連結與名單」那一頁不掛：那裡本來就有一張完整的空狀態卡，
     兩個都出現的話，同一句話會在一個畫面上說三次。
     還在讀的時候也不出現：那會在每次進後台時閃一下「還沒有連結」。 */
  function currentButlerSubtab(){
    return document.querySelector('.ad-subtabs[data-subtabs="butler"] .ad-subtab.is-on')
      ?.dataset.subtab || '';
  }

  function syncNoLinkBanner(){
    if(!el.banner) return;
    el.banner.hidden = !loaded || links.length > 0 || currentButlerSubtab() === 'links';
  }
  window.addEventListener('hashchange', syncNoLinkBanner);

  /* 側欄的路由問得到：沒有連結時，點「收禮小幫手」直接落在「連結與名單」，
     而不是一張全是 0 的統計 */
  function needsLink(){ return loaded && !links.length; }

  /* ---------- 統計 ---------- */
  function renderAll(){
    syncNoLinkBanner();
    renderStats();
    renderRows();
    renderByWho();
    renderLinks();
    /* 抽屜開著時也要跟上最新的數字 —— 但正在打字就先不動它（見 guardedRender） */
    refreshEntryDrawer();
  }

  function renderStats(){
    if(!loaded){
      el.sum.textContent = '—';
      el.sumSub.textContent = '讀取中…';
      el.meta.hidden = true;
      el.stats.innerHTML = skeletonHtml(1, ['40%', '60%']);
      return;
    }

    const list = allEntries();
    const t = totals(list);
    const rosterSize = links.reduce((n, l) => {
      const b = books.get(l.bookId);
      return n + ((b && Array.isArray(b.guests)) ? b.guests.length : 0);
    }, 0);
    const done = new Set(list.filter(e => e.guestId).map(e => e.guestId)).size;

    el.sum.textContent = money(t.amount, 'stats');
    /* 台灣一場婚禮禮金破百萬很常見，字一多就會被 body{overflow-x:hidden} 切掉。
       超過 8 個字元就自動降一級（見 .ad-hero-num.is-long） */
    el.sum.classList.toggle('is-long', el.sum.textContent.length > 8);
    el.sumSub.textContent = t.count
      ? `共 ${t.count} 筆・平均 ${money(Math.round(t.amount / t.count), 'stats')}`
      : '還沒有任何紀錄';
    setPageSub('adBtPageSub', t.count
      ? `現場已經記下 <b>${t.count}</b> 筆・${links.length} 組連結`
      : '幫忙收禮的親友記下的每一筆，都會即時出現在這裡');

    /* 「數字是即時的」要有證據 —— 現場對帳時沒有這個時間就會懷疑是不是卡住了 */
    const last = list[0];
    if(last){
      el.meta.innerHTML = `統計區間：<b>全部紀錄</b>・最後更新 <b>${escapeHtml(fmtTime(last.createdAt))}</b>`
        + `<br>最近一筆：${escapeHtml(last.name || '（沒有名字）')}`
        + `${last.by ? `，由 ${escapeHtml(last.by)} 記錄` : ''}`;
      el.meta.hidden = false;
    }else{
      el.meta.hidden = true;
    }

    const tiles = [
      ['禮餅總盒數', t.boxes],
      ['發出禮餅', `${t.gifted} 筆`],
      ['到場人數', `${t.people} 位`],
      ['名單未收', `${Math.max(0, rosterSize - done)} 位`],
    ];
    el.stats.innerHTML = tiles.map(([lab, v]) =>
      `<div class="ad-stat"><div class="ad-stat-num">${escapeHtml(String(v))}</div>
       <div class="ad-stat-lab">${lab}</div></div>`).join('');

    el.noLink.hidden = links.length > 0;
  }

  function renderRows(){
    if(!loaded){
      el.count.textContent = '讀取中…';
      setPageSub('adBtEntryPageSub', '讀取中…');
      el.tableWrap.innerHTML = skeletonHtml(4);
      return;
    }

    const q = normKey(filterText);
    const all = allEntries().filter(e => !q
      || normKey(`${e.name}${e.code || ''}${e.table || ''}${e.note || ''}${e.by || ''}`).includes(q));

    el.count.textContent = `目前 ${all.length} 筆`;
    setPageSub('adBtEntryPageSub', allEntries().length
      ? `現場已經記下 <b>${allEntries().length}</b> 筆`
      : '現場記下來的每一筆都會出現在這裡');

    if(!all.length){
      el.tableWrap.innerHTML = allEntries().length
        ? emptyState({
            title: '沒有符合的紀錄',
            body: '換個關鍵字再找一次 —— 姓名、備註、記錄者都找得到。',
          })
        : emptyState({
            title: '現場還沒有記下任何一筆',
            body: '幫忙收禮的親友在 /butler 記下的每一筆，都會即時出現在這裡。',
            action: { label:'去產生收禮連結', hash:'butler/links' },
          });
      renderPager(el.tableWrap, pager, 0, renderRows);
      return;
    }

    renderPager(el.tableWrap, pager, all.length, renderRows);
    const list = all.slice((pager.page - 1) * pager.size, pager.page * pager.size);

    /* 手機是一筆一張卡（10 欄的表格一樣要橫滑），桌機維持表格。
       走 guardedRender：現場四五個人同時在記，快照一直進來，
       重畫會把使用者正在改的欄位整個換掉（見 guardedRender 的註解）。 */
    guardedRender(el.tableWrap, ()=>{
      el.tableWrap.innerHTML = isNarrow() ? btCardsHtml(list) : btTableHtml(list);
      if(!isNarrow()) bindScrollHints(el.tableWrap);
    });
  }

  function btTableHtml(list){
    return `<table class="ad-table">
      <thead>
        <tr>
          <th>編號</th><th class="is-name">姓名</th><th>桌次</th><th>禮金</th>
          <th>禮餅</th><th>盒數</th><th>人數</th><th>備註</th>
          <th>記錄者</th><th>時間</th>
        </tr>
      </thead>
      <tbody id="adBtRows">${list.map(e => `<tr data-entry="${escapeHtml(e.id)}" tabindex="0"
        aria-label="${escapeHtml(`${e.name || '（沒有名字）'} 的收禮紀錄，按 Enter 看細節`)}">
        <td>${escapeHtml(e.code || '—')}</td>
        <td class="is-name">${escapeHtml(e.name || '')}</td>
        <td>${escapeHtml(e.table || '—')}</td>
        <td>${money(e.amount, 'entries')}</td>
        <td>${e.gift ? '已發送' : '沒有發'}</td>
        <td>${Number(e.boxes) || 0}</td>
        <td>${Number(e.people) || 0}</td>
        <td class="ad-td-lines">${escapeHtml(e.note || '')}</td>
        <td>${escapeHtml(e.by || '—')}</td>
        <td class="ad-td-sub">${fmtTime(e.createdAt)}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  }

  function btCardsHtml(list){
    return `<ul class="ad-btcards">${list.map(e => {
      const sub = [
        /* table 存的已經是桌位的完整標籤（例如「01｜主桌」），
           不要再包一層「第 … 桌」，會變成「第 01｜主桌 桌」 */
        e.table || '',
        e.gift ? `禮餅 ${Number(e.boxes) || 0} 盒` : '',
        e.by || '',
        fmtTime(e.createdAt),
      ].filter(Boolean).join('・');
      /* 手機上整張卡就是那一顆「修改」：表格那邊是點一列開抽屜，
         卡片原本什麼都點不了，現場記錯的金額在手機上就改不動 */
      return `<li class="ad-btcard" data-entry="${escapeHtml(e.id)}" tabindex="0" role="button"
        aria-label="${escapeHtml(`${e.name || '（沒有名字）'} 的收禮紀錄，點一下看細節與修改`)}">
        <div class="ad-btcard-main">
          <div class="ad-btcard-name">${
            e.code ? `<i class="ad-btcard-code">${escapeHtml(e.code)}</i>` : ''
          }${escapeHtml(e.name || '（沒有名字）')}</div>
          <div class="ad-btcard-sub">${escapeHtml(sub)}</div>
          ${e.note ? `<div class="ad-btcard-sub">備註：${escapeHtml(e.note)}</div>` : ''}
        </div>
        <div class="ad-btcard-side">
          <div class="ad-btcard-amt">${money(e.amount, 'entries')}</div>
          <div class="ad-btcard-people">${Number(e.people) || 0} 位</div>
          <div class="ad-btcard-edit" aria-hidden="true">修改 ›</div>
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function renderByWho(){
    const map = new Map();
    allEntries().forEach(e => {
      const who = e.by || '（沒署名）';
      const cur = map.get(who) || { count:0, amount:0, boxes:0 };
      cur.count += 1;
      cur.amount += Number(e.amount) || 0;
      cur.boxes += Number(e.boxes) || 0;
      map.set(who, cur);
    });

    if(!map.size){
      el.byWho.innerHTML = emptyState({
        title: '還沒有人記過',
        body: '每一筆都會記下是誰收的，事後對帳時這一份就是「哪一位親友手上該有多少現金」。',
      });
      return;
    }
    el.byWho.innerHTML = [...map.entries()]
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([who, v]) => `<div class="ad-item">
        <div class="ad-item-main">
          <span class="ad-item-title">${escapeHtml(who)}</span>
          <span class="ad-item-sub">${v.count} 筆・禮餅 ${v.boxes} 盒</span>
        </div>
        <div class="ad-item-actions"><b>${money(v.amount, 'stats')}</b></div>
      </div>`).join('');
  }

  /* ---------- 連結 ---------- */
  function renderLinks(){
    /* 一場婚禮只要一組連結：四五個人共用，統計才會加在一起。
       已經有一組之後就把「產生新連結」收起來 —— 留著的話，
       新人很容易以為每個幫忙的人都要各自一組，結果統計被拆散。
       （還在讀的時候也先收著，不要閃一下又消失） */
    el.newLink.hidden = !loaded || links.length > 0;
    if(!links.length){
      el.links.innerHTML = emptyState({
        title: '還沒有收禮連結',
        body: '一組連結配一組通行碼，交給婚宴當天幫忙收禮的親友。'
            + '通常一場婚禮只要一組 —— 四五個人共用，統計才會加在一起。',
        action: { label:'產生第一組連結', id:'adBtEmptyNew' },
      });
      return;
    }

    setPageSub('adBtLinkPageSub', `目前有 <b>${links.length}</b> 組連結`);
    el.links.innerHTML = links.map(l => {
      const book = books.get(l.bookId);
      const roster = (book && Array.isArray(book.guests)) ? book.guests.length : 0;
      const got = (entriesOf.get(l.bookId) || []).length;
      const url = window.ButlerKey.urlFor(l.token);
      const dead = l.revoked === true || (book && book.revoked === true);
      const missing = !book;

      const state = missing
        ? '<span class="ad-tag ad-tag-no">收禮簿不見了</span>'
        : (dead ? '<span class="ad-tag ad-tag-no">已停用</span>'
                : '<span class="ad-tag ad-tag-yes">使用中</span>');

      const from = book && book.importedFrom === 'rsvp' ? '出席回覆'
        : (book && book.importedFrom === 'plan' ? '排桌名單' : '');

      /* 一組連結＝一張卡。這一頁上的東西（網址、通行碼、名單、四顆動作）
         全都是「這一組連結的」，混在一條 .ad-item 的分隔線裡時，
         第二組開始就看不出來上一組到哪裡結束了。 */
      return `<article class="ad-bt-link">
        <header class="ad-bt-link-head">
          <h3 class="ad-bt-link-title">${escapeHtml(l.label || '收禮台')}</h3>
          ${state}
        </header>
        <p class="ad-bt-link-meta">
          名單 ${roster} 位${from ? `（來自${from}${
            book.importedAt ? '・' + fmtTime(book.importedAt) : ''}）` : '・還沒匯入'}
          ・已記 ${got} 筆
        </p>

        <div class="ad-bt-key">
          <label class="ad-label">連結</label>
          <div class="ad-row">
            <input class="ad-input" type="text" readonly value="${escapeHtml(url)}"
                   data-url="${escapeHtml(l.id)}">
            <button class="btn small ghost" data-copy-url="${escapeHtml(l.id)}" type="button">複製</button>
          </div>
          <label class="ad-label">通行碼</label>
          <div class="ad-row">
            <span class="ad-bt-pass">${escapeHtml(l.passcode || '')}</span>
            <button class="btn small ghost" data-copy-both="${escapeHtml(l.id)}" type="button">複製連結＋通行碼</button>
          </div>
        </div>

        <footer class="ad-bt-acts">
          <button class="btn small" data-import-plan="${escapeHtml(l.id)}" type="button">匯入排桌名單</button>
          <button class="btn small ghost" data-import-rsvp="${escapeHtml(l.id)}" type="button">匯入出席回覆</button>
          <button class="btn small ghost" data-toggle="${escapeHtml(l.id)}" type="button">${dead ? '重新啟用' : '停用'}</button>
          <button class="ad-del" data-drop="${escapeHtml(l.id)}" type="button">刪除</button>
        </footer>
      </article>`;
    }).join('');

    /* 沒開排桌管理就沒有「排桌名單」這回事，那顆按鈕不要出現 */
    if(!tabEnabled('seatingPlan')){
      el.links.querySelectorAll('[data-import-plan]').forEach(b => b.remove());
    }
  }

  /* ---------- 產生連結 ---------- */
  async function createLink(){
    if(!window.ButlerKey || !window.ButlerKey.available()){
      toast('這個瀏覽器不支援產生連結（需要 https）', true);
      return;
    }
    const label = await confirmModal({
      title: '產生收禮連結',
      message: '幫這組連結取個名字，之後在清單上分得出來。'
        + '通常一場婚禮只要一組，四五個人共用同一組，統計才會加在一起。',
      confirmText: '產生',
      input: { placeholder: '例：收禮台', maxLength: 40, value: '收禮台' },
    });
    if(!label) return;

    const btn = el.newLink;
    btn.disabled = true;
    try{
      const token = window.ButlerKey.newToken();
      const passcode = window.ButlerKey.newPasscode();
      const bookId = await window.ButlerKey.derive(token, passcode);
      const now = Date.now();
      const { db, doc, setDoc, collection, addDoc } = fb();
      const wed = window.WED || {};

      /* 先建收禮簿本身，再登記連結 —— 反過來的話，
         中間斷掉會留下一組指向空氣的連結 */
      await setDoc(doc(db, 'butlers', bookId), {
        siteId: siteId(),
        slug: window.SITE.slug || '',
        couple: (wed.couple || '').slice(0, 80),
        label: String(label).slice(0, 40),
        guests: [],
        revoked: false,
        createdAt: now,
        updatedAt: now,
      });
      await addDoc(collection(db, 'sites', siteId(), 'butlerLinks'), {
        bookId, token, passcode,
        label: String(label).slice(0, 40),
        revoked: false,
        createdAt: now,
      });
      toast('連結產生好了，記得順手匯入賓客名單');
    }catch(err){ writeFailed(err); }
    btn.disabled = false;
  }

  /* ---------- 匯入名單 ---------- */

  /* 排桌名單有編號與桌號，收禮台核對最快；沒開排桌管理的站台就用出席回覆。
     出席回覆沒有桌號，但如果桌次名單已經整理好了，順手比對一下補上去。 */
  function rosterFromRsvps(){
    const RELATION = { groom:'男方親友', bride:'女方親友', both:'雙方親友', other:'其他' };
    const seats = new Map();
    (DataStore.getSeating() || []).forEach(s => {
      const k = normKey(s.name);
      if(k && !seats.has(k)) seats.set(k, s.table || '');
    });

    return DataStore.getRSVPs()
      .filter(r => DataStore.rsvpStatus(r) !== 'no')   /* 說了不來的人不會出現在收禮台 */
      .map(r => ({
        id: r.id,
        code: '',
        name: r.name || '（沒有名字）',
        table: seats.get(normKey(r.name)) || '',
        count: Number(r.guestCount) || 1,
        cat: RELATION[r.relation] || '',
        note: r.note || r.dietaryNote || '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  }

  async function importRoster(link, source){
    let list = [];
    try{
      list = source === 'plan'
        ? await window.SeatingPlan.roster()
        : rosterFromRsvps();
    }catch(err){
      console.warn('[admin] 取名單失敗', err);
      toast('讀不到名單，請先到那一個分頁看一下', true);
      return;
    }

    list = list.filter(g => g.name && String(g.name).trim());
    if(!list.length){
      toast(source === 'plan' ? '排桌名單目前是空的' : '還沒有任何出席回覆', true);
      return;
    }

    /* 規則擋 600 筆（和排桌草稿同一個上限），超過的話講清楚而不是整筆被拒 */
    const over = list.length - 600;
    if(over > 0) list = list.slice(0, 600);

    const book = books.get(link.bookId);
    const had = (book && Array.isArray(book.guests)) ? book.guests.length : 0;
    const ok = await confirmModal({
      title: '匯入賓客名單',
      message: `把「${source === 'plan' ? '排桌名單' : '出席回覆'}」的 ${list.length} 位賓客`
        + `匯到「${link.label || '收禮台'}」。`
        + (had ? `原本那 ${had} 位會被整份換掉，` : '')
        + '已經記好的收禮紀錄不受影響。'
        + (over > 0 ? `（超過上限，只會匯前 600 位，還有 ${over} 位沒帶進去）` : ''),
      confirmText: '匯入',
    });
    if(!ok) return;

    try{
      const { db, doc, updateDoc } = fb();
      const now = Date.now();
      await updateDoc(doc(db, 'butlers', link.bookId), {
        guests: list.map(g => ({
          id: String(g.id || '').slice(0, 60),
          code: String(g.code || '').slice(0, 12),
          name: String(g.name || '').slice(0, 40),
          table: String(g.table || '').slice(0, 40),
          count: Math.max(0, Math.min(99, Number(g.count) || 0)),
          cat: String(g.cat || '').slice(0, 20),
          note: String(g.note || '').slice(0, 100),
        })),
        importedAt: now,
        importedFrom: source,
        updatedAt: now,
      });
      toast(`已匯入 ${list.length} 位賓客`);
    }catch(err){ writeFailed(err); }
  }

  /* ---------- 停用／刪除 ---------- */
  async function toggleLink(link){
    const book = books.get(link.bookId);
    const dead = link.revoked === true || (book && book.revoked === true);
    if(!dead){
      const ok = await confirmModal({
        title: '停用這組連結',
        message: '停用之後，拿著連結與通行碼的人會看到「已停用」，也記不進新的資料。'
          + '已經記好的紀錄與統計都留著，隨時可以重新啟用。',
        confirmText: '停用',
        danger: true,
      });
      if(!ok) return;
    }
    try{
      const { db, doc, updateDoc } = fb();
      /* 兩份都要改：規則看的是收禮簿上的 revoked，
         連結簿上的那一份只是後台自己列清單時看的 */
      await updateDoc(doc(db, 'butlers', link.bookId), { revoked: !dead, updatedAt: Date.now() });
      await updateDoc(doc(db, 'sites', siteId(), 'butlerLinks', link.id), { revoked: !dead });
      toast(dead ? '已重新啟用' : '已停用這組連結');
    }catch(err){ writeFailed(err); }
  }

  async function dropLink(link){
    const got = (entriesOf.get(link.bookId) || []).length;
    const ok = await confirmModal({
      title: '刪除這組連結',
      message: got
        ? `這組連結底下有 ${got} 筆收禮紀錄，刪掉就一起沒了，救不回來。`
          + '只是不想再讓人用的話，選「停用」就好。'
        : '這組連結會整個刪掉，之後打開會顯示找不到。',
      danger: true,
      requirePhrase: '刪除',
      confirmText: '刪除',
    });
    if(!ok) return;

    try{
      const { db, doc, collection, getDocs, deleteDoc } = fb();
      /* 先清紀錄再刪簿子：規則靠簿子上的 siteId 判斷身分，
         簿子先不見的話那些紀錄就變成誰也刪不掉的孤兒 */
      const snap = await getDocs(collection(db, 'butlers', link.bookId, 'entries'));
      for(const d of snap.docs){
        await deleteDoc(doc(db, 'butlers', link.bookId, 'entries', d.id));
      }
      await deleteDoc(doc(db, 'butlers', link.bookId));
      await deleteDoc(doc(db, 'sites', siteId(), 'butlerLinks', link.id));
      subscribed.delete(link.bookId);
      books.delete(link.bookId);
      entriesOf.delete(link.bookId);
      toast('已刪除這組連結');
    }catch(err){ writeFailed(err); }
  }

  /* ---------- 匯出 ---------- */
  const BT_CSV_COLUMNS = [
    { key:'code',   label:'編號',   val:(e)=> e.code || '',  sum:'' },
    { key:'name',   label:'姓名',   val:(e)=> e.name || '',  sum:'總計' },
    { key:'table',  label:'桌次',   val:(e)=> e.table || '', sum:'' },
    { key:'amount', label:'禮金',   val:(e)=> Number(e.amount) || 0, sum:(t)=> t.amount },
    { key:'gift',   label:'禮餅',   val:(e)=> e.gift ? '已發送' : '沒有發', sum:'' },
    { key:'boxes',  label:'盒數',   val:(e)=> Number(e.boxes) || 0,  sum:(t)=> t.boxes },
    { key:'people', label:'人數',   val:(e)=> Number(e.people) || 0, sum:(t)=> t.people },
    { key:'note',   label:'備註',   val:(e)=> e.note || '',  sum:(t)=> `${t.count} 筆` },
    { key:'by',     label:'記錄者', val:(e)=> e.by || '',    sum:'' },
    { key:'time',   label:'時間',   val:(e)=> fmtTime(e.createdAt), sum:'' },
  ];

  async function exportCsv(){
    const list = allEntries();
    if(!list.length){ toast('現場還沒有記下任何一筆', true); return; }

    const keys = await pickCsvColumns({
      name: 'butler',
      note: `這次會匯出 ${list.length} 筆收禮紀錄，要帶上哪幾欄？`,
      columns: BT_CSV_COLUMNS,
    });
    if(!keys) return;

    const keep = BT_CSV_COLUMNS.filter(c => keys.includes(c.key));
    const t = totals(list);
    const rows = list.slice().reverse().map(e => keep.map(c => c.val(e)));
    /* 最後一行是總計 —— 只有被留下來的那幾欄才有總計可以放 */
    rows.push(keep.map(c => (typeof c.sum === 'function' ? c.sum(t) : c.sum)));
    downloadCsv('收禮紀錄', keep.map(c => c.label), rows);
    toast(`已匯出 ${list.length} 筆・${keep.length} 欄`);
  }

  /* ============================================================
     收禮明細的詳細抽屜 ＋ 就地編輯
     ------------------------------------------------------------
     為什麼這一份可以改：規則本來就允許（firestore.rules 的
     `allow create, update: if butlerOpen(bookId) && isValidButlerEntry()`），
     註解也明講「現場記錯金額是常態，能當場改掉比留一筆錯的有用」。

     兩個條件不做就會壞掉：

     1. ⚠️ 規則是 butlerOpen(bookId) —— 只在收禮簿「開著」的時候。
        新人把簿子停用（婚禮結束的常見狀態）之後，寫入會拿到
        permission-denied。所以 UI 必須先知道這件事，把欄位變唯讀，
        不要讓人打完一整段字才被退回來。
     2. ⚠️ isValidButlerEntry() 有型別與範圍檢查（amount/boxes/people
        是 int、盒數與人數上限 99）。送出前做同樣的驗證，
        不然使用者只會看到一句 permission-denied，完全不知道哪裡錯。

     還有一個技術陷阱：Firestore 的即時快照會把使用者正在打的字洗掉
     （guardedRender() 的註解有完整說明）。所以這裡的重畫一律走
     guardedRender()，不自己接 onSnapshot 直接重畫。
  ============================================================ */
  let drawerEntryId = '';

  function entryOf(id){
    for(const [bookId, list] of entriesOf){
      const hit = list.find(e => e.id === id);
      if(hit) return { entry: hit, bookId };
    }
    return null;
  }

  /* 這一本現在收不收得了禮 —— 和規則的 butlerOpen() 是同一組條件 */
  function bookEditable(bookId){
    const b = books.get(bookId);
    const link = links.find(l => l.bookId === bookId);
    if(!b) return false;
    if(b.revoked === true) return false;
    if(link && link.revoked === true) return false;
    const S = window.SITE;
    return !!(S && (S.isPageOn ? S.isPageOn('butler') : S.isEnabled('butler')));
  }

  const ENTRY_FIELDS = {
    amount: { label:'禮金',   type:'int', max:9999999, unit:'元' },
    boxes:  { label:'盒數',   type:'int', max:99,      unit:'盒' },
    people: { label:'人數',   type:'int', max:99,      unit:'位' },
    note:   { label:'備註',   type:'text', max:200 },
  };

  function entryDrawerHtml(e, bookId){
    const editable = bookEditable(bookId);
    const ro = editable ? '' : ' disabled';

    const field = (key)=>{
      const f = ENTRY_FIELDS[key];
      const val = f.type === 'int' ? (Number(e[key]) || 0) : (e[key] || '');
      const input = f.type === 'int'
        ? `<input class="ad-input ad-inline-input" type="number" inputmode="numeric"
             min="0" max="${f.max}" step="1" value="${escapeHtml(String(val))}"
             data-entry-field="${key}" aria-label="${escapeHtml(f.label)}"${ro}>`
        : `<textarea class="ad-textarea ad-inline-input" maxlength="${f.max}"
             data-entry-field="${key}" aria-label="${escapeHtml(f.label)}"${ro}
             rows="2">${escapeHtml(String(val))}</textarea>`;
      return `<div class="ad-inline-field">
        <label class="ad-label">${escapeHtml(f.label)}${f.unit ? `<small>（${f.unit}）</small>` : ''}</label>
        ${input}
      </div>`;
    };

    return `
      <div class="ad-drawer-rows">
        ${rsvpDrawerRow('編號', escapeHtml(e.code || '—'))}
        ${rsvpDrawerRow('桌次', escapeHtml(e.table || '—'))}
        ${rsvpDrawerRow('禮餅', e.gift ? '已發送' : '沒有發')}
        ${rsvpDrawerRow('記錄者', escapeHtml(e.by || '—'))}
        ${rsvpDrawerRow('記錄時間', escapeHtml(fmtTime(e.createdAt)))}
        ${e.updatedAt && e.updatedAt !== e.createdAt
            ? rsvpDrawerRow('最後修改', escapeHtml(fmtTime(e.updatedAt))) : ''}
      </div>

      <div class="ad-drawer-sec" data-entry-edit="${escapeHtml(e.id)}">
        <div class="ad-drawer-sec-title">就地修改</div>
        ${editable ? `<p class="ad-hint">現場記錯金額是常態。改完點一下別的地方（或按 Enter）就存起來了。</p>`
                   : `<p class="ad-hint">這本收禮簿已經<b>停用</b>了，所以改不動 ——
                        到「連結與名單」把它重新啟用，才改得回來。</p>`}
        ${field('amount')}
        ${field('boxes')}
        ${field('people')}
        ${field('note')}
      </div>`;
  }

  function entryDrawerSub(e){
    return `${escapeHtml(money(e.amount, 'entries'))}${
      e.gift ? `・禮餅 ${Number(e.boxes) || 0} 盒` : ''}`;
  }

  function openEntryDrawer(id){
    const hit = entryOf(id);
    if(!hit) return;
    drawerEntryId = id;
    Drawer.open({
      title: hit.entry.name || '（沒有名字）',
      sub: entryDrawerSub(hit.entry),
      body: entryDrawerHtml(hit.entry, hit.bookId),
      mobile: true,
      onClose(){ drawerEntryId = ''; },
    });
  }

  /* 快照回來時就地更新抽屜 —— 但使用者正在打字的話先不要動它。
     guardedRender() 就是為了這件事寫的：重畫等於把正在編輯的那個
     DOM 節點整個換掉，打的字會消失、接著的 change 也落在孤兒節點上。 */
  function refreshEntryDrawer(){
    if(!drawerEntryId || !Drawer.isOpen()) return;
    const hit = entryOf(drawerEntryId);
    if(!hit){ Drawer.close(); return; }
    /* 標題底下的金額也要跟上（剛在下面改了金額，上面還是舊的會讓人以為沒存到） */
    Drawer.setSub(entryDrawerSub(hit.entry));
    guardedRender(Drawer.body(), ()=>{
      Drawer.setBody(entryDrawerHtml(hit.entry, hit.bookId));
    });
  }

  /* 送出前做和規則一樣的驗證：擋在這裡，使用者看到的是
     「盒數最多 99 盒」，而不是一句 permission-denied */
  function normalizeEntryValue(key, raw){
    const f = ENTRY_FIELDS[key];
    if(!f) return { err:'不認得這個欄位' };
    if(f.type === 'int'){
      const n = Math.round(Number(String(raw).trim()));
      if(!Number.isFinite(n)) return { err:`${f.label}要填數字` };
      if(n < 0) return { err:`${f.label}不能是負數` };
      if(n > f.max) return { err:`${f.label}最多 ${f.max}${f.unit || ''}` };
      return { value:n };
    }
    const t = String(raw).slice(0, f.max);
    return { value:t };
  }

  async function saveEntryField(input){
    const sec = input.closest('[data-entry-edit]');
    if(!sec) return;
    const id  = sec.dataset.entryEdit;
    const key = input.dataset.entryField;
    const hit = entryOf(id);
    if(!hit) return;

    if(!bookEditable(hit.bookId)){
      toast('這本收禮簿已經停用了，改不動', true);
      return;
    }

    const cur = ENTRY_FIELDS[key].type === 'int'
      ? (Number(hit.entry[key]) || 0) : (hit.entry[key] || '');
    const out = normalizeEntryValue(key, input.value);
    if(out.err){
      setFieldError(input, out.err);
      return;
    }
    setFieldError(input, '');
    if(out.value === cur){ input.value = String(cur); return; }

    const { doc, updateDoc } = window.fb;
    try{
      await updateDoc(
        doc(fb().db, 'butlers', hit.bookId, 'entries', id),
        { [key]: out.value, updatedAt: Date.now() });
      /* 本機先更新，不要等快照 —— 抽屜上的數字要立刻對得起來 */
      hit.entry[key] = out.value;
      hit.entry.updatedAt = Date.now();
      /* 就地回饋：單一欄位存好了不值得一則橫跨畫面的 toast */
      flashSaved(input);
      if(drawerEntryId === id) Drawer.setSub(entryDrawerSub(hit.entry));
      renderStats();
      renderRows();
      renderByWho();
    }catch(err){
      /* 規則擋下來多半就是簿子被停用了，講清楚是哪一件事 */
      if(err && err.code === 'permission-denied'){
        toast('這本收禮簿已經停用了，改不動', true);
      }else{
        writeFailed(err, ()=> saveEntryField(input));
      }
      input.value = String(cur);
    }
  }

  /* Enter 存、Escape 取消。textarea 的 Enter 是換行，所以它靠 blur 存。 */
  document.addEventListener('keydown', (e)=>{
    const input = e.target.closest && e.target.closest('[data-entry-field]');
    if(!input) return;
    if(e.key === 'Enter' && input.tagName === 'INPUT'){
      e.preventDefault();
      input.blur();                 /* blur 會走 change → saveEntryField */
    }else if(e.key === 'Escape'){
      e.preventDefault();
      const sec = input.closest('[data-entry-edit]');
      const hit = sec && entryOf(sec.dataset.entryEdit);
      if(hit){
        const key = input.dataset.entryField;
        input.value = ENTRY_FIELDS[key].type === 'int'
          ? String(Number(hit.entry[key]) || 0) : (hit.entry[key] || '');
      }
      setFieldError(input, '');
      input.blur();
    }
  });
  document.addEventListener('change', (e)=>{
    const input = e.target.closest && e.target.closest('[data-entry-field]');
    if(input) saveEntryField(input);
  });

  el.tableWrap.addEventListener('click', (e)=>{
    /* 手機的卡片：rowClickShouldOpen() 在窄螢幕一律說不（那是給表格用的），
       卡片這邊只要確認不是在選字就好 */
    const card = e.target.closest('.ad-btcard[data-entry]');
    if(card){
      const sel = window.getSelection && window.getSelection();
      if(!sel || sel.isCollapsed) openEntryDrawer(card.dataset.entry);
      return;
    }
    const tr = e.target.closest('tr[data-entry]');
    if(tr && rowClickShouldOpen(e)) openEntryDrawer(tr.dataset.entry);
  });
  el.tableWrap.addEventListener('keydown', (e)=>{
    if(e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest && e.target.closest('[data-entry]');
    if(!row || e.target !== row) return;
    e.preventDefault();
    openEntryDrawer(row.dataset.entry);
  });

  /* ---------- 事件 ---------- */
  function linkOf(id){ return links.find(l => l.id === id) || null; }

  async function copyText(text, msg){
    try{
      await navigator.clipboard.writeText(text);
      toast(msg);
    }catch{
      /* iOS 沒有使用者手勢或非安全環境時會失敗，退回「選起來讓他自己複製」 */
      toast('複製不了，請長按網址自己複製', true);
    }
  }

  el.newLink.addEventListener('click', createLink);
  if(el.bannerNew) el.bannerNew.addEventListener('click', createLink);
  el.exportBtn.addEventListener('click', exportCsv);
  /* 兩顆眼睛各管各的那一頁 */
  eyeButtons().forEach(btn =>
    btn.addEventListener('click', () => toggleMoney(btn.dataset.moneyEye)));
  syncEyes();
  el.filter.addEventListener('input', e => { filterText = e.target.value; pager.page = 1; renderRows(); });
  el.filter.addEventListener('search', e => { filterText = e.target.value; pager.page = 1; renderRows(); });
  /* 轉向或改變視窗大小時，表格與卡片要換過來 */
  onNarrowChange(()=>{ if(started) renderRows(); });

  el.links.addEventListener('click', (e)=>{
    if(e.target.id === 'adBtEmptyNew'){ createLink(); return; }

    const btn = e.target.closest('button');
    if(!btn) return;
    const d = btn.dataset;
    const link = linkOf(d.copyUrl || d.copyBoth || d.importPlan || d.importRsvp || d.toggle || d.drop);
    if(!link) return;

    const url = window.ButlerKey.urlFor(link.token);
    if(d.copyUrl)    copyText(url, '連結複製好了');
    if(d.copyBoth)   copyText(`收禮小幫手\n${url}\n通行碼：${link.passcode}`, '連結與通行碼複製好了');
    if(d.importPlan) importRoster(link, 'plan');
    if(d.importRsvp) importRoster(link, 'rsvp');
    if(d.toggle)     toggleLink(link);
    if(d.drop)       dropLink(link);
  });

  return { init, needsLink };
})();
