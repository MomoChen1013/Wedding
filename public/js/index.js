/* ============================================================
   index.js — 首頁
   ------------------------------------------------------------
   流程：
     首次造訪 → gate（填名字 + 抽記號）→ 開場字幕 2 秒 → 開幕 → 進入首頁
     已入場   → 跳過 gate，直接顯示首頁
     入場登入關掉（站台文件 entryLoginEnabled: false）
              → 沒有 gate，一進來就播開場字幕（同一個分頁只播一次）
     開場期間右下角有「跳過」，任何時候都能直接進首頁
     這組新人有設定開場（sites.opening）→ 用那一套取代字幕＋簾幕，見 runOpening()

   內容（原本的 info 頁已併進本頁）：
     置中開場 → 婚禮資訊卡（含找我的座位）→ 當日流程 → 出席前的小提醒
     → 日期倒數 → RSVP
     → 卡片連結（兩欄）
============================================================ */

const W = window.WED || {};

const iconPick = document.getElementById('iconPick');
const nameInput= document.getElementById('nameInput');
const app      = document.getElementById('app');
const gate     = document.getElementById('gate');
let currentIcon = ICONS[Math.floor(Math.random()*ICONS.length)];

/* ============================================================
   固定背景：素材資料夾有影片就播影片，否則用大圖
   （兩者都是 position:fixed，滾動時不會跟著移動）
============================================================ */
(function applyLobbyBackground(){
  const a   = (window.SITE && window.SITE.assets) || {};
  const box = document.getElementById('siteBg');
  const img = document.getElementById('siteBgImg');
  const vid = document.getElementById('siteBgVideo');
  if(!box) return;

  const videoSrc = a.lobbyVideo || '';
  /* 只認這組新人真的有的素材；沒有就不設 src，瀏覽器不會去要一張不存在的圖 */
  const imgSrc   = a.lobby || a.cover || W.coverImageUrl || '';

  if(videoSrc && vid){
    vid.src = videoSrc;
    vid.hidden = false;
    if(img) img.remove();
    box.classList.remove('is-empty');
    /* 影片載不起來（格式不支援、檔案不在）就退回大圖 */
    vid.addEventListener('error', ()=>{
      vid.remove();
      if(imgSrc) box.insertAdjacentHTML('beforeend', `<img class="bg" src="${imgSrc}" alt="" aria-hidden="true">`);
      else box.classList.add('is-empty');
    }, { once:true });
    return;
  }

  if(vid) vid.remove();
  if(img && imgSrc){
    img.hidden = false;
    img.src = imgSrc;
    img.addEventListener('load',  ()=> box.classList.remove('is-empty'), { once:true });
    img.addEventListener('error', ()=>{ img.remove(); box.classList.add('is-empty'); }, { once:true });
  }else if(img){
    img.remove();
  }
})();

/* ============================================================
   入場 gate
   ------------------------------------------------------------
   ★ 預設**不出現**：賓客直接進大廳，一進來就播開場字幕。
     大部分人只是要看時間地點、找桌次，這些事都不需要名字；
     真的要署名的那一刻（寫祝福、送甜點）才由 common.js 的
     askName() 從畫面下方問，問完就記起來。
   只有站台文件把 entryLoginEnabled 設成 true 才會走 setupGate()，
   回到「先報上名來才進得去」的舊流程。
============================================================ */
function rollIcon(){
  currentIcon = ICONS[Math.floor(Math.random()*ICONS.length)];
  iconPick.textContent = currentIcon;
  iconPick.classList.remove('roll'); void iconPick.offsetWidth; iconPick.classList.add('roll');
}

function shake(){
  const c=document.querySelector('.gate-card');
  c.animate([{transform:'translateX(0)'},{transform:'translateX(-8px)'},
             {transform:'translateX(8px)'},{transform:'translateX(0)'}],{duration:300});
}

function enterSite(){
  app.style.display='block';
  app.classList.add('app-show');
  setNavVisible(true);
  syncNavUser();
}

/* ============================================================
   開場：兩句字幕（一句一秒）→ 拉開簾幕 → 首頁
   ------------------------------------------------------------
   本來是 5、4、3、2、1 的數字倒數；賓客在意的不是還剩幾秒，
   所以改成兩句話、共兩秒，把那兩秒拿來說要說的事。
   期間右下角有「跳過」，不想看的人不必等（timers 統一收在
   introTimers，跳過時一次清掉，才不會有殘留的 setTimeout 把
   已經收起來的畫面又叫出來）。
============================================================ */
/* 一個元素一句；字串裡的 \n 就是換行（.intro-line 是 white-space:pre-line，
   所以照樣走 textContent，不必為了換行改用 innerHTML） */
const INTRO_LINES = ['我們要結婚了', '邀請你，\n見證這一刻'];
const INTRO_BEAT_MS = 1000;                 /* 一句停留多久 */
const CURTAIN_MS = 1500;                    /* 簾幕拉開的時間，對齊 index.css */

const introBox  = document.getElementById('intro');
const introLine = document.getElementById('introLine');
const skipBtn   = document.getElementById('introSkip');
let introTimers = [];

/* 同一個分頁只播一次：賓客在大廳與子頁之間來回時不必每次都等兩秒。
   用 sessionStorage 而不是 localStorage —— 關掉分頁再回來還是看得到開場。 */
const INTRO_SEEN_KEY = `wed.${(window.SITE && window.SITE.siteId) || 'default'}.introSeen`;
function introSeen(){
  try{ return sessionStorage.getItem(INTRO_SEEN_KEY) === '1'; }catch{ return false; }
}
function markIntroSeen(){
  try{ sessionStorage.setItem(INTRO_SEEN_KEY, '1'); }catch{}
}

function runIntro(){
  markIntroSeen();
  introBox.style.display = 'flex';
  skipBtn.hidden = false;

  INTRO_LINES.forEach((text, i) => {
    introTimers.push(setTimeout(()=>{
      introLine.textContent = text;
      /* 重播進場動畫：不重設 animation 的話第二句會直接跳出來 */
      introLine.style.animation='none'; void introLine.offsetWidth;
      introLine.style.animation='introFade .9s ease';
    }, i * INTRO_BEAT_MS));
  });

  introTimers.push(setTimeout(()=>{
    introBox.style.display = 'none';
    openCurtain();
  }, INTRO_LINES.length * INTRO_BEAT_MS));
}

function openCurtain(){
  const cur=document.getElementById('curtain'); cur.style.display='block';
  requestAnimationFrame(()=>cur.classList.add('curtain-open'));
  introTimers.push(setTimeout(()=>{
    cur.style.display='none';
    endIntro();
    enterSite();
    goldFall();
  }, CURTAIN_MS));
}

/* 開場結束（不論是播完還是被跳過）：收掉字幕、簾幕與跳過按鈕 */
function endIntro(){
  introTimers.forEach(clearTimeout);
  introTimers = [];
  introBox.style.display = 'none';
  const cur = document.getElementById('curtain');
  cur.classList.remove('curtain-open');
  cur.style.display = 'none';
  skipBtn.hidden = true;
}

/* ============================================================
   版型自己的開場（sites.opening：信封、古書、推門、點燭……）
   ------------------------------------------------------------
   這組新人有設定開場（或版型有預設的開場），而且那一種已經由
   site-context.js 載好、向 LobbyMotion 登記了，就用它取代上面的
   兩句字幕＋簾幕；任何一個條件不成立就照舊。
   ・骨架裡沒有 #opener 的大廳（classic／korean／forest）自己補一個，
     所以任何版型都能用任何開場
   ・要賓客親手做的開場（拆信、推門、解絲帶…），那一下是使用者手勢，
     背景音樂在那時候開；自己演完的開場（花開、星圖）就不開
   ・看過開場的賓客不會再看到它（removeOpener），和字幕同一個判斷；
     但「看過」要等賓客真的動手（或看完）才算 —— 開場出現了還沒點
     就重新整理，回來應該還是同一個開場，而不是直接跳進內容
============================================================ */
function openingKeyForSite(){
  const key = window.SITE && window.SITE.opening;
  return key && window.LobbyMotion && window.LobbyMotion.has(key) ? key : null;
}
function runOpening(){
  const key = openingKeyForSite();
  if(!key){ removeOpener(); runIntro(); return; }

  let host = document.getElementById('opener');
  if(!host){
    host = document.createElement('div');
    host.id = 'opener';
    host.className = 'overlay';
    document.body.appendChild(host);
  }
  window.LobbyMotion.opening(host, key, {
    names: { a: W.groomEn || W.groom || '', b: W.brideEn || W.bride || '' },
    date: W.date || '',
    variant: document.body.dataset.template || '',
    onOpen(){
      markIntroSeen();
      try { startBGM(); } catch(e){ console.warn('BGM 啟動失敗', e); }
    },
    onReveal: enterSite,
    onDone(){ markIntroSeen(); goldFall(); },
  });
}
function removeOpener(){
  const host = document.getElementById('opener');
  if(host) host.remove();
}

/* 捲動編排（插圖繡出來、金線縫下去…）：版型有宣告才有東西可做，
   其他版型的骨架裡沒有 [data-reveal]／[data-scroll]，這一行等於沒事 */
if(window.LobbyMotion) window.LobbyMotion.init(document.getElementById('app') || document);

/* 跳過：直接進首頁。不放金箔 —— 那是簾幕拉開的收尾，沒看到簾幕就沒有收尾 */
skipBtn.addEventListener('click', ()=>{
  endIntro();
  enterSite();
});

function setupGate(){
  /* 已經報到過的賓客：gate 不必出現。CSS 預設就是藏著的，
     所以這裡不會閃一下登入畫面，直接進首頁。 */
  if(LS.get('user', null)){
    gate.remove();
    removeOpener();
    enterSite();
    return;
  }

  iconPick.textContent = currentIcon;
  iconPick.addEventListener('click', rollIcon);
  document.getElementById('rerollIcon').addEventListener('click', rollIcon);

  /* Google 登入：彈窗成功後自動填名字 + 進場
     （signInWithGoogleName() 在 common.js，底部問名字的視窗用的是同一支） */
  const googleBtn = document.getElementById('googleBtn');
  googleBtn.addEventListener('click', async ()=>{
    if(!window.fb || !window.fb.auth){
      console.warn('Firebase 尚未就緒'); shake(); return;
    }
    googleBtn.disabled = true;
    try{
      const dn = await signInWithGoogleName();
      nameInput.value = (dn || '朋友').slice(0, 12);   // input maxlength=12，超過裁掉
      document.getElementById('enterBtn').click();
    }catch(e){
      console.warn('Google 登入失敗或取消：', e);
      shake();
      googleBtn.disabled = false;
    }
  });

  /* 進場按鈕 */
  document.getElementById('enterBtn').addEventListener('click', ()=>{
    const n = nameInput.value.trim();
    if(!n){ nameInput.focus(); shake(); return; }
    try { saveUser({ name:n, icon:currentIcon }); } catch(e){ console.warn('saveUser failed', e); }
    syncNavUser();
    gate.style.display='none';                   // 先把入口畫面收掉
    runOpening();                                // 馬上開始開場（字幕，或版型自己的信封）
    try { startBGM(); } catch(e){ console.warn('BGM 啟動失敗', e); }  // 音樂掛掉也不影響流程
  });

  /* 都綁好了才顯示，畫面不會在還沒決定要不要出現時先閃一下 */
  gate.style.display='flex';
}

/* 預設的流程：整道 gate 從畫面上移除，一進來就播開場字幕。
   ・同一個分頁播過就不再播（子頁逛回大廳時不會每次都被兩秒的字幕擋住）
   ・**已經留過名字的賓客也不再播**：他一定來過，開場那兩句看過了。
     婚禮當天賓客會反覆點開這個網站找桌次、寫祝福，
     每次都先擋兩秒字幕，第三次就只剩下煩。
   ・BGM 不自動開 —— 沒有使用者手勢，瀏覽器本來就會擋掉自動播放，
     賓客想聽的話按右下角那顆音樂鈕（浮動控制照舊） */
function skipGate(){
  gate.remove();
  if(introSeen() || LS.get('user', null)){ removeOpener(); enterSite(); }
  else                                    runOpening();
}

/* 預設走 skipGate()（先進大廳）；只有明確打開入場登入的站台才擋一道 gate */
if(entryLoginOn()) setupGate();
else               skipGate();

/* ============================================================
   婚禮資訊（原 info.js；資料全部來自站台設定 window.WED）
============================================================ */
function setText(id, txt){
  const el = document.getElementById(id);
  if(el) el.textContent = txt || '';
}

/* 有填就顯示、沒填就整格收起來（回傳有沒有內容） */
function setOptionalText(id, boxId, txt){
  const val = (txt || '').trim();
  setText(id, val);
  const box = document.getElementById(boxId);
  if(box) box.hidden = !val;
  return !!val;
}

/* ---------- 新人姓名 ----------
   coupleTitle 是新人自己寫的稱呼（後台限 20 個字），沒填就用兩人的名字 */
setText('infoCouple',   W.coupleTitle || W.couple || '');
setText('infoCoupleCn', W.coupleCn || '');

/* ---------- 婚禮 hashtag ----------
   新人沒填的話用預設的兩個，開場不會空一排 */
const tagBox = document.getElementById('lobbyTags');
if(tagBox){
  tagBox.innerHTML = hashtagList()
    .map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('');
}

/* ---------- 基本資訊 ---------- */
setText('infoDate',  [W.date, W.weekday].filter(Boolean).join('・'));
setText('infoTime',  W.time || '');
setText('infoVenue', [W.city, W.venue].filter(Boolean).join('　'));
setText('infoAddr',  W.address || '');

/* ---------- 主婚人 ----------
   一列「主婚人」，男方、女方各一行；稱謂是新人自己寫的（陳大明 先生・林美麗 女士）。
   沒填的那一邊不出現，兩邊都沒填就整列收起來。
   位置在「時間」與「地點」之間；多活動時那兩列會被換成活動列（插在地點那一列的位置），
   這一列不分活動，排在所有活動列前面 */
(function renderHosts(){
  const row = document.getElementById('infoHostRow');
  const box = document.getElementById('infoHosts');
  if(!row || !box) return;
  const hosts = [['男方', W.groomHost], ['女方', W.brideHost]]
    .map(([side, name]) => [side, (name || '').trim()])
    .filter(([, name]) => name);
  box.innerHTML = hosts.map(([side, name]) =>
    `<div class="ir-val ir-host"><span class="ir-host-side">${side}</span><span>${escapeHtml(name)}</span></div>`
  ).join('');
  row.hidden = !hosts.length;
})();

/* ---------- 多活動：時間與地點兩列換成一組活動列 ----------
   一個活動一列、各自的地點與地圖連結，這就是「不限制地址數量」
   在大廳的長相。單一活動（＝目前全部的站台）走的還是上面那兩列。

   ★ 不需要回覆的活動（文訂、迎娶）也照樣列出來 ——
     大廳講的是「這場婚禮有哪些事」，不是「你要回覆什麼」。 */
const lobbyEvents = typeof weddingEvents === 'function' ? weddingEvents() : [];
const lobbyMulti = lobbyEvents.length > 1;

if(lobbyMulti){
  const timeRow  = document.getElementById('infoTimeRow');
  const venueRow = document.getElementById('infoVenueRow');
  const dateRow  = document.getElementById('infoDate')?.closest('.info-row');

  /* 全部同一天才在最上面留那一列日期，各活動只寫時間；
     跨日（文訂在前一個月）就收掉，每一列自己寫完整日期 */
  const sameDay = lobbyEvents.every(e => e.date)
    && new Set(lobbyEvents.map(e => e.date)).size === 1;
  if(dateRow && !sameDay) dateRow.hidden = true;

  const html = lobbyEvents.map(ev => {
    const w = eventWhen(ev);
    const when = sameDay
      ? w.range
      : [w.md ? `${w.md}${w.wdTw ? `（${w.wdTw}）` : ''}` : '', w.range]
          .filter(Boolean).join(' ');
    const map = eventMapUrl(ev);
    const addr = ev.address && ev.address !== ev.venueName ? ev.address : '';
    return `<div class="info-row info-ev">
      <div class="ir-label">${escapeHtml(ev.name)}</div>
      <div class="ir-body">
        ${when ? `<div class="ir-val ir-when">${escapeHtml(when)}</div>` : ''}
        ${ev.venueName ? `<div class="ir-val">${escapeHtml(ev.venueName)}</div>` : ''}
        ${addr ? `<div class="ir-sub">${escapeHtml(addr)}</div>` : ''}
        ${map ? `<a class="ir-jump" href="${escapeHtml(map)}" target="_blank"
                    rel="noopener noreferrer">開啟地圖 →</a>` : ''}
      </div>
    </div>`;
  }).join('');

  /* 直接插成 .info-rows 的兄弟，不另外包一層容器 ——
     包起來的話 .info-row:first-child 的 border-top 判斷會跑掉。
     插在地點那一列的位置：主婚人（時間與地點之間）才會排在所有活動列前面 */
  const anchor = venueRow || timeRow;
  if(anchor) anchor.insertAdjacentHTML('beforebegin', html);
  if(timeRow) timeRow.remove();
  if(venueRow) venueRow.remove();
}

/* ---------- 日期倒數 ---------- */
startCountdown(document.getElementById('cdGrid'), W.dateISO, 'grid');
/* 倒數永遠對著主要活動（婚宴）。多活動時要寫出是哪一場，
   不然賓客會不知道這個數字在數什麼 */
const cdName = lobbyMulti
  ? (typeof primaryEvent === 'function' ? (primaryEvent()?.name || '') : '') : '';
setText('cdTarget', W.date
  ? `${cdName ? cdName + '・' : ''}${W.date}（${W.weekday || ''}）${W.time || ''}` : '');

/* ---------- 地圖連結 ---------- */
const mapBtn = document.getElementById('mapBtn');
if(mapBtn){
  /* 多活動時每個活動各有一顆「開啟地圖」，全域這一顆就沒有意義了 ——
     留著只會讓人問「這是哪一個地點的地圖」 */
  if(lobbyMulti){
    mapBtn.remove();
  }else{
    const q = encodeURIComponent(W.address || W.venue || '');
    mapBtn.href = W.mapUrl || `https://www.google.com/maps/search/?api=1&query=${q}`;
  }
}

/* ---------- 加入行事曆（Google 日曆）---------- */
const calBtn = document.getElementById('calBtn');
if(calBtn){
  const fmt = iso => {
    const d = new Date(iso);
    if(isNaN(d)) return '';
    const p = n => String(n).padStart(2,'0');
    // 用 UTC 產生 Google Calendar 需要的 YYYYMMDDTHHMMSSZ 格式
    return `${d.getUTCFullYear()}${p(d.getUTCMonth()+1)}${p(d.getUTCDate())}T`
         + `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  };
  const start = fmt(W.dateISO);
  const end   = fmt(W.dateEndISO || W.dateISO);
  const title = encodeURIComponent(`${W.couple || ''} 婚禮`);
  const loc   = encodeURIComponent([W.venue, W.address].filter(Boolean).join(' '));
  const det   = encodeURIComponent('一起見證我們的幸福時刻');
  if(start && end){
    calBtn.href = `https://calendar.google.com/calendar/render?action=TEMPLATE`
                + `&text=${title}&dates=${start}/${end}&location=${loc}&details=${det}`;
  } else {
    calBtn.style.display = 'none';
  }
}

/* ---------- 當日流程 ---------- */
const sch = document.getElementById('schedule');
if(sch){
  const list = Array.isArray(W.schedule) ? W.schedule : [];

  /* 資訊卡「時間」那一列的捷徑：有流程可看才出現 */
  const jump = document.getElementById('infoTimeJump');
  if(jump){
    jump.hidden = !list.length;
    jump.addEventListener('click', (e)=>{
      const target = document.getElementById('scheduleBlock');
      if(!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior:'smooth', block:'start' });
    });
  }

  if(!list.length){
    sch.innerHTML = `<div class="tl-empty">流程稍後公布，敬請期待</div>`;
  } else {
    sch.innerHTML = list.map(s => `
      <div class="tl-item">
        <div class="tl-time">${escapeHtml(s.time || '')}</div>
        <div class="tl-dot"></div>
        <div class="tl-content">
          <div class="tl-t">${escapeHtml(s.title || '')}</div>
          ${s.desc ? `<div class="tl-d">${escapeHtml(s.desc)}</div>` : ''}
        </div>
      </div>`).join('');
  }
}

/* ---------- Dress code / 禮金 / 交通 / 兩人的故事 ----------
   新人沒寫的就不出現：一格都沒填的話整個區塊也收起來，
   大廳才不會出現一堆「我們幫你想好的」罐頭文案。 */
(function renderOptionalBlocks(){
  /* 兩格只填了一格時，讓它佔滿整列（沒填的那格是 hidden，還在 DOM 裡） */
  const layoutGrid = (blockId, filled) => {
    const block = document.getElementById(blockId);
    if(!block) return;
    block.hidden = !filled.some(Boolean);
    const grid = block.querySelector('.note-grid');
    if(grid) grid.classList.toggle('is-solo', filled.filter(Boolean).length === 1);
  };

  /* ---------- Dress Code 的色塊 ----------
     「溫柔大地色系」十個人會穿出十種顏色，一排實心的色塊才講得清楚。
     形狀刻意是不規則的圓（見 .dress-swatch 的 border-radius）——
     正圓看起來像色票工具，這裡要的是「一坨顏色」的感覺。
     四個一組，每一個的形狀都不一樣（nth-child 各給一組半徑）。 */
  function renderDressSwatches(){
    const box = document.getElementById('dressSwatches');
    if(!box) return false;
    const colors = (Array.isArray(W.dressCodeColors) ? W.dressCodeColors : [])
      .filter(c => /^#[0-9a-fA-F]{6}$/.test(String(c || '').trim()))
      .slice(0, 4);
    box.hidden = !colors.length;
    if(!colors.length){ box.innerHTML = ''; return false; }
    /* 顏色本身是新人選的十六進位碼，不是使用者輸入的自由文字，
       但仍然只透過 style 屬性寫進去，不拼進 innerHTML 的字串裡 */
    box.innerHTML = '';
    colors.forEach(hex => {
      const dot = document.createElement('span');
      dot.className = 'dress-swatch';
      dot.style.background = hex;
      box.appendChild(dot);
    });
    return true;
  }

  /* ---------- Dress Code 的參考圖 ----------
     預設只露第一張 —— 五張照片排在資訊卡裡會把整頁撐開。
     其餘的收在「查看更多」的彈窗裡（和交通資訊的「展開更多」同一個彈窗）。 */
  function renderDressRefs(){
    const box   = document.getElementById('dressRefs');
    const first = document.getElementById('dressRefFirst');
    const more  = document.getElementById('dressRefMore');
    if(!box || !first) return;

    const imgs = W.dressCodeEnabled === false ? [] : (DataStore.getDressImages() || [])
      .map(it => (it && typeof it.img === 'string' ? it.img : ''))
      .filter(Boolean);

    box.hidden = !imgs.length;
    if(!imgs.length) return;

    first.src = imgs[0];
    if(more){
      more.hidden = imgs.length < 2;
      more.onclick = () => openInfoModal({
        title: 'Dress Code',
        bodyText: (W.dressCode || '').trim(),
        imgSrc: imgs,
      });
    }

    /* 只設定了參考圖、文字與顏色都留白的新人：這一格原本是收起來的，
       圖片非同步到齊之後要自己把它打開（連同整個「小提醒」區塊） */
    const item = document.getElementById('dressCodeItem');
    if(item && item.hidden){
      item.hidden = false;
      const block = document.getElementById('noteBlock');
      if(block) block.hidden = false;
      const grid = block && block.querySelector('.note-grid');
      if(grid){
        const shown = [...block.querySelectorAll('.note-item')].filter(x => !x.hidden).length;
        grid.classList.toggle('is-solo', shown === 1);
      }
    }
  }

  /* Dress Code 現在有三種內容：色塊、文字、參考圖。
     只要其中一種有設定，這一格就要出現 —— 只填了顏色的新人
     不該因為沒打字而整格消失。 */
  const dressText = setOptionalText('dressCode', null, W.dressCode);
  const dressColors = renderDressSwatches();
  const dress = W.dressCodeEnabled !== false && (dressText || dressColors);
  const dressBox = document.getElementById('dressCodeItem');
  if(dressBox) dressBox.hidden = !dress;

  const giftText = setOptionalText('giftNote', 'giftNoteItem', W.giftNote);
  const gift = W.giftNoteEnabled !== false && giftText;
  const giftBox = document.getElementById('giftNoteItem');
  if(giftBox) giftBox.hidden = !gift;
  layoutGrid('noteBlock', [dress, gift]);

  /* 參考圖是子集合（可能有五張整段 data URL），非同步讀進來，
     所以不參與上面那一輪「這一格要不要出現」的判斷 ——
     到齊之後自己再決定一次（沒有圖就維持原樣）。 */
  DataStore.subscribeDressImages();
  document.addEventListener('data:dressImages', renderDressRefs);
  renderDressRefs();

  /* 文字太長，或是新人有放一張圖時，內文只先露出一小段，
     其餘要點「展開更多」才在彈窗裡看完整內容（含圖片） */
  const TRANSPORT_PREVIEW_LEN = 60;
  function setupTransportItem(textId, boxId, moreBtnId, label, text, imgSrc){
    const val = (text || '').trim();
    const box = document.getElementById(boxId);
    const hasContent = !!val || !!imgSrc;
    if(box) box.hidden = !hasContent;
    if(!hasContent) return false;

    const tooLong = val.length > TRANSPORT_PREVIEW_LEN;
    setText(textId, tooLong ? `${val.slice(0, TRANSPORT_PREVIEW_LEN)}…` : val);

    const moreBtn = document.getElementById(moreBtnId);
    if(moreBtn){
      const needsMore = tooLong || !!imgSrc;
      moreBtn.hidden = !needsMore;
      if(needsMore){
        moreBtn.onclick = () => openInfoModal({ title: label, bodyText: val, imgSrc });
      }
    }
    return true;
  }

  const pub  = W.transportPublicEnabled !== false && setupTransportItem(
    'transportPublic', 'transportPublicItem', 'transportPublicMore',
    '大眾運輸', W.transportPublic, W.transportPublicImg);
  const park = W.transportParkingEnabled !== false && setupTransportItem(
    'transportParking', 'transportParkingItem', 'transportParkingMore',
    '停車資訊', W.transportParking, W.transportParkingImg);
  layoutGrid('transportBlock', [pub, park]);

  /* 資訊卡「地點」那一列的捷徑：新人有寫交通資訊才出現，
     跟「時間」那一列的當日流程捷徑是同一套做法 */
  const venueJump = document.getElementById('infoVenueJump');
  if(venueJump){
    venueJump.hidden = !(pub || park);
    venueJump.addEventListener('click', (e)=>{
      const target = document.getElementById('transportBlock');
      if(!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior:'smooth', block:'start' });
    });
  }

  /* 故事只有一段文字，區塊本身就是那一格 */
  setOptionalText('storyText', 'storyBlock', W.story);
})();

/* ============================================================
   Explore：新人自訂的卡片
   ------------------------------------------------------------
   內建的那幾張是模板功能，這裡再補上新人自己寫的內容
   （這場婚禮規劃了什麼、要注意什麼、附上的連結…）。

   兩種類型：
     kind='link'  → 點了開外部連結（另開分頁）
     kind='popup' → 點了跳出彈窗顯示 body 的內文

   資料在 sites/{siteId}/explore，由新人後台 /w/{slug}/admin 維護。
============================================================ */
const linkGrid = document.getElementById('linkGrid');

/* HTML 裡寫死的那幾張是模板卡，重新渲染時要保留 */
const builtinCards = linkGrid
  ? Array.from(linkGrid.querySelectorAll('.link-card'))
  : [];

function renderExploreCards(){
  if(!linkGrid) return;

  /* 只清掉上一輪自訂的，內建的原地不動 */
  linkGrid.querySelectorAll('.link-card.is-custom').forEach(el => el.remove());

  const items = DataStore.getExplore().filter(it => it.title);
  items.forEach(it => {
    const isLink = it.kind === 'link' && /^https?:\/\//i.test(it.url || '');
    const el = document.createElement(isLink ? 'a' : 'button');
    el.className = 'link-card is-custom';

    if(isLink){
      el.href = it.url;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    }else{
      el.type = 'button';
      el.addEventListener('click', ()=> openExploreModal(it));
    }

    el.innerHTML =
      `<span class="lc-index"></span>` +
      `<span class="lc-title">${escapeHtml(it.title)}</span>` +
      (it.sub ? `<span class="lc-sub">${escapeHtml(it.sub)}</span>` : '') +
      `<span class="lc-go">${isLink ? '開啟連結' : '看內容'}</span>`;

    linkGrid.appendChild(el);
  });

  /* 內建的頁面全關、但新人寫了自訂卡片時，整個區塊要重新露出來 */
  const section = linkGrid.closest('.link-section');
  if(section) section.hidden = !(builtinCards.length || items.length);

  renumberLinkCards();
}

/* ============================================================
   Moments 相遇之間
   ------------------------------------------------------------
   本來是 Explore 的最後一張卡（點開才跳出一疊照片）。但照片不是
   「另一個可以去玩的活動」，它就是這場婚禮本身 —— 藏在一張卡後面，
   等於要賓客先猜到裡面有東西才看得到。所以現在它是首頁上自己的一段：
   往下捲，照片一張一張浮出來。

   ・照片是站台的 photos（沒填就是素材資料夾掃到的那些）
   ・新人可以在後台把它整塊關掉（rsvpShowGallery，和以前同一個開關）
   ・src 是「捲到附近」才填的（下面的 loadIO）：一進大廳不會同時發出
     十幾個圖片請求，那段頻寬留給封面與背景
   ・進場動畫是另一顆 observer（revealIO）：真的進到畫面裡才淡入 ＋ 上浮，
     同一批進來的依序錯開，不是整片一起亮
   ・點了用既有的彈窗放大，不另外做一套燈箱
   ・prefers-reduced-motion 不必在這裡判斷：common.css 那條全站規則
     會把 transition 壓成 1ms，等於直接到位
============================================================ */

/* 捲到距離畫面這麼近就開始下載（提前量夠大，正常速度捲下去時
   照片已經在那裡了，不會看到一格一格的空框） */
const RAIL_LOAD_MARGIN = '600px 0px';
/* 同一批進畫面的照片，彼此錯開的時間；錯太多會變成在等它演完 */
const RAIL_STAGGER_MS = 90;
const RAIL_STAGGER_MAX = 5;

function galleryPhotos(){
  if(!rsvpConfig().showGallery) return [];
  return (Array.isArray(W.photos) ? W.photos : [])
    .filter(p => typeof p === 'string' && p.trim());
}

/* 重畫時要把上一輪的 observer 收掉，否則它們還盯著已經移除的節點 */
let railObservers = [];

function renderPhotoGallery(){
  const section = document.getElementById('photoGallery');
  const rail = document.getElementById('photoRail');
  if(!section || !rail) return;

  railObservers.forEach(io => io.disconnect());
  railObservers = [];
  rail.innerHTML = '';

  const photos = galleryPhotos();
  section.hidden = !photos.length;
  if(!photos.length) return;

  photos.forEach((src, i) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pr-item';
    item.setAttribute('aria-label', `放大第 ${i + 1} 張照片`);

    const frame = document.createElement('span');
    frame.className = 'pr-frame';

    const img = document.createElement('img');
    img.className = 'pr-img';
    img.alt = '';
    /* 原生 lazy 也留著：observer 先填 src，實際要不要現在抓由瀏覽器再決定一次 */
    img.loading = 'lazy';
    img.decoding = 'async';
    img.dataset.src = src;
    img.addEventListener('load', () => item.classList.add('is-loaded'));
    /* 載不到的那一張整格收掉 —— 迴廊上不要留一個永遠在閃的空框 */
    img.addEventListener('error', () => item.remove());

    frame.appendChild(img);
    item.appendChild(frame);
    item.addEventListener('click', () => openInfoModal({
      title: '相遇之間',
      sub: photos.length > 1 ? `第 ${i + 1} 張，共 ${photos.length} 張` : '',
      imgSrc: src, photo: true,
    }));
    rail.appendChild(item);
  });

  observePhotoRail(rail);
}

function loadRailItem(el){
  const img = el.querySelector('.pr-img');
  /* img.src 在還沒指定前是空字串，指定後會變成絕對網址 —— 不會重複填 */
  if(img && !img.src && img.dataset.src) img.src = img.dataset.src;
}

function revealRailItem(el, delayMs){
  if(delayMs) el.style.transitionDelay = `${delayMs}ms`;
  el.classList.add('is-in');
}

function observePhotoRail(rail){
  const items = Array.from(rail.querySelectorAll('.pr-item'));
  if(!items.length) return;

  /* 沒有 IntersectionObserver 的瀏覽器：全部直接載、直接顯示。
     動畫是加分的，照片看不看得到不能賭在它身上。 */
  if(!('IntersectionObserver' in window)){
    items.forEach(el => { loadRailItem(el); revealRailItem(el, 0); });
    return;
  }

  const loadIO = new IntersectionObserver((entries, io) => {
    entries.forEach(e => {
      if(!e.isIntersecting) return;
      io.unobserve(e.target);
      loadRailItem(e.target);
    });
  }, { rootMargin: RAIL_LOAD_MARGIN });

  const revealIO = new IntersectionObserver((entries, io) => {
    /* 同一次回呼可能一次進來好幾張（開場結束、或捲得很快）：
       依序錯開，看起來是一張接一張走進來的 */
    let n = 0;
    entries.forEach(e => {
      if(!e.isIntersecting) return;
      io.unobserve(e.target);
      revealRailItem(e.target, Math.min(n++, RAIL_STAGGER_MAX) * RAIL_STAGGER_MS);
    });
  }, { threshold: 0.12 });

  items.forEach(el => { loadIO.observe(el); revealIO.observe(el); });
  railObservers = [loadIO, revealIO];
}

/* ---------- 彈窗（自訂內容的「跳出說明」跟交通資訊的「展開更多」共用） ---------- */
const lcModal = document.getElementById('lcModal');

function openInfoModal({ title, sub, bodyText, imgSrc, grid, photo }){
  document.getElementById('lcModalTitle').textContent = title || '';
  const subEl = document.getElementById('lcModalSub');
  subEl.textContent = sub || '';
  subEl.hidden = !sub;

  const bodyEl = document.getElementById('lcModalBody');
  bodyEl.innerHTML = '';
  /* 一次給一疊圖時排成兩欄（Dress Code 的「查看更多」）；交通資訊與
     「相遇之間」的單張放大是「一張圖配一段說明」，維持整欄一張 */
  bodyEl.classList.toggle('is-grid', !!grid);
  /* 迴廊點開的那一張是「把照片看清楚」：整張放進來、不裁切。
     交通圖與 Dress Code 是配著文字看的示意圖，維持原本的定高裁切。 */
  bodyEl.classList.toggle('is-photo', !!photo);
  /* imgSrc 可以是一張或一疊：交通資訊給一張，Dress Code 的「查看更多」
     給整組參考圖（第一張在卡片上已經看過了，這裡連它一起再列一次 ——
     少了它，彈窗裡的順序會對不上卡片上的那一張） */
  (Array.isArray(imgSrc) ? imgSrc : [imgSrc]).filter(Boolean).forEach(src => {
    const img = document.createElement('img');
    img.className = 'lc-modal-img';
    img.src = src;
    img.alt = '';
    bodyEl.appendChild(img);
  });
  if(bodyText){
    const p = document.createElement('p');
    p.className = 'lc-modal-text';
    p.textContent = bodyText;
    bodyEl.appendChild(p);
  }
  lcModal.classList.add('open');
}
function openExploreModal(it){
  openInfoModal({ title: it.title, sub: it.sub, bodyText: it.body });
}
function closeExploreModal(){ lcModal.classList.remove('open'); }

if(lcModal){
  document.getElementById('lcModalClose').addEventListener('click', closeExploreModal);
  lcModal.addEventListener('click', (e)=>{ if(e.target === lcModal) closeExploreModal(); });
  document.addEventListener('keydown', (e)=>{
    if(e.key === 'Escape') closeExploreModal();
  });
}

document.addEventListener('data:explore', renderExploreCards);
DataStore.subscribeExplore();
renderExploreCards();

/* 「相遇之間」的照片來自站台設定（同步就有），和 Explore 的自訂卡片
   是兩件事，所以自己畫自己的 */
renderPhotoGallery();

/* ============================================================
   卡片連結的編號
   HTML 裡寫死的號碼是「全部頁面都開」時的順序；
   這組新人關掉的頁面已經被 rewriteNavLinks 移掉，
   自訂卡片則是接在後面，所以每次都從 01 重編一次，
   不會跳號（例：01、04）。只剩一張時編號沒有意義，直接不顯示。
============================================================ */
function renumberLinkCards(){
  const cards = document.querySelectorAll('.link-grid .link-card');
  cards.forEach((cardEl, i) => {
    const idx = cardEl.querySelector('.lc-index');
    if(!idx) return;
    if(cards.length < 2) idx.remove();
    else idx.textContent = String(i + 1).padStart(2, '0');
  });
}

/* ============================================================
   收尾：站台沒開的頁面，rewriteNavLinks 已把連結整個移除，
   這裡把只剩空殼的區塊也一起收起來
   （自訂卡片是非同步讀進來的，到齊後 renderExploreCards 會再判斷一次）
============================================================ */
(function hideEmptySections(){
  const cta = document.querySelector('.rsvp-cta');
  if(cta && !cta.querySelector('a')) cta.closest('.info-block').hidden = true;

  /* 新人在「頁面設定」把「桌次」收起來 → 連結已被移掉，外框也一起收 */
  const seatCta = document.getElementById('infoSeatCta');
  if(seatCta && !seatCta.querySelector('a')) seatCta.hidden = true;

  const grid = document.querySelector('.link-grid');
  if(grid && !grid.querySelector('.link-card')) grid.closest('.link-section').hidden = true;
})();

renumberLinkCards();
