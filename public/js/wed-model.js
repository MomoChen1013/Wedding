/* ============================================================
   wed-model.js — 站台資料模型（瀏覽器與 Node 共用的唯一一份）
   ------------------------------------------------------------
   這支被兩個地方 import：

     瀏覽器  js/site-context.js  → 執行期組出 window.WED
     Node    scripts/build-og.js → 建置期把同一組值烤進靜態 HTML

   **為什麼一定要共用而不是各寫一份**：
   build-og 會在 HTML 裡先把新人的姓名、日期填好，讓賓客第一次繪製
   看到的就是成品。但如果建置期算出來的字跟執行期 fillTemplates()
   算出來的差一個字，賓客就會看到「名字閃一下換成另一個名字」——
   那只是把 {{couple}} 的閃爍換個地方發作，沒有解決任何事。
   兩邊 import 同一個 buildWed()，這件事才不可能發生。

   這裡只放**純資料**：不碰 document、不碰 window、不發請求，
   Node 才 import 得動。DOM 的部分留在 site-context.js。

   ▸ 什麼可以烤、什麼不行（firestore.rules 的 isValidSiteContentUpdate）
     新人在後台**改不動**的欄位才可以烤進靜態檔：
       groomName／brideName／groomNameEn／brideNameEn／template／
       balloonPalette／pages／status／eventDate 的年月日
     這些只有我們用 Admin SDK 改得動，所以靜態檔不可能過期。
     反過來，新人改得動的（hashtags／schedule／dressCode／story／
     giftNote／transportPublic／coupleTitle…）一律留在執行期填，
     烤了只會在新人改完之後製造新的閃爍。
     TPL_KEYS 就是這條線的程式碼版本。
============================================================ */

/* ============================================================
   版型（sites.template）
   ------------------------------------------------------------
   一份婚禮資料，多套視覺。key 就是寫進 <body data-template> 的值，
   對得上 css/common.css 的 body[data-template="…"] 色票。

   ・**新開的站台一律是 classic**：沒有 template 欄位、值不認得、
     或是拼錯了，都會落回 classic，不會變成沒有樣式的白畫面。
   ・要換版型只能到 Firestore 改 sites/{siteId}.template ——
     它不在 firestore.rules 的可更新白名單裡，新人自己改不動，
     和 pages、entryLoginEnabled 是同一個層級的設定。
   ・賓客也沒有切換的入口：版型是我們幫這組新人挑好的樣子，
     不是賓客的偏好。

   ▸ fonts：整個版型都要用，每一頁都載。
   ▸ lobbyCss：**只有大廳要**。lobby-korean.css／lobby-forest.css 裡
     每一條規則都收在 .k-* ／ .f-* 這些大廳容器底下，對子頁一條都不生效
     —— 「給你的信」載它等於白白多擋一次首次繪製（korean 那份 10KB）。
     所以名字寫成 lobbyCss，作用域直接寫在名字上，兩端才不會各自解讀。

   ▸ lobbyJs：**只有大廳要**的動作腳本（例如 tapestry 的信封開場與捲動編排）。
     版型的 HTML 不能帶 <script>（site-context.js 用 innerHTML 換骨架時不會執行），
     所以動作寫成一支獨立的腳本，由 site-context.js 排在 index.js 之前載入；
     index.js 看得到它提供的 window.LobbyMotion 才走那一套，看不到就照舊。
     這一支 build-og 不必處理：lobbyFile 自己的 <head> 已經 preload 了。

   fonts／lobbyCss 由 build-og 直接寫進產出頁面的 <head>（讓瀏覽器的 preload
   scanner 掃得到），沒預產到的頁面才由 site-context.js 在執行期補上。
============================================================ */
export const TEMPLATES = {
  'classic':       { label:'Classic 香檳金' },
  'classic-blush': { label:'Classic 霧玫瑰' },
  'classic-sage':  { label:'Classic 鼠尾草綠' },
  'classic-dusk':  { label:'Classic 霧霾藍' },
  /* korean／forest 的大廳有自己的版面結構（lobbyFile）：
     由 scripts/build-og.js 產出 public/w/{slug}/index.html 時選用，
     Hosting 的靜態檔優先於 /w/** 的 rewrite 所以會命中它；
     沒跑過 build-og 的站台落回 index.html（Classic 骨架＋版型色票）。
     其餘子頁全部共用，靠色票與字體換裝。 */
  'korean':        { label:'Korean Modern', lobbyFile:'lobby-korean.html',
                     lobbyCss:['/css/lobby-korean.css'],
                     fonts:['https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400;500&family=Noto+Sans+TC:wght@300;400;500&display=swap'] },
  /* forest：滿版照片 ＋ 整頁可愛的手繪森林小物（橡實、松果、香菇、葉子、小熊、兔子、小鳥） */
  'forest':        { label:'Forest Botanical', lobbyFile:'lobby-forest.html',
                     lobbyCss:['/css/lobby-forest.css','/css/lobby-trail.css'], lobbyJs:['/js/lobby-motion.js'],
                     fonts:['https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400;500&family=Noto+Sans+TC:wght@300;400;500&display=swap'] },
  /* 中古刺繡：開場是一封蓋了封蠟的信（取代兩句字幕＋簾幕），
     內容是刺繡插圖 ＋ 捲動編排（見 css/lobby-tapestry.css 開頭的說明） */
  'tapestry':      { label:'Tapestry 中古刺繡', lobbyFile:'lobby-tapestry.html',
                     lobbyCss:['/css/lobby-tapestry.css'],
                     lobbyJs:['/js/lobby-motion.js'], opening:'envelope-emboss',
                     fonts:['https://fonts.googleapis.com/css2?family=Cinzel:wght@400;500;600&family=Cinzel+Decorative:wght@400;700&family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* ---- 場景版型：每一個都有自己的大廳骨架、自己的預設開場，畫面用真的照片。
     （幾個版型要共用一副骨架時，寫 lobbyKey：那副骨架的名字，寫在 <body data-lobby>） ---- */
  /* 植物信箋：一本植物標本冊 —— 真的棉紙、描圖紙、壓花標本的照片、標本標籤 */
  'botanical-letter': { label:'Botanical Letter 植物信箋', lobbyFile:'lobby-botanical.html',
                     lobbyCss:['/css/lobby-botanical.css'], lobbyJs:['/js/lobby-motion.js'], opening:'pressed',
                     fonts:['https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Courier+Prime&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* 秘密花園：真的照片與手繪水彩 —— 開滿玫瑰的拱門小徑、常春藤、水彩的花、蝴蝶；
     推開常春藤牆上的玻璃門（開場）走進拱門。整套做完，有自己的骨架 */
  'secret-garden':  { label:'Secret Garden 秘密花園', lobbyFile:'lobby-garden.html',
                     lobbyCss:['/css/lobby-garden.css'], lobbyJs:['/js/lobby-motion.js'], opening:'door',
                     fonts:['https://fonts.googleapis.com/css2?family=Italiana&family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* 春日溫室：真的玻璃溫室照片、花影、斜射的陽光；開場是一整面綠籬開滿白玫瑰 */
  'spring-orangerie': { label:'Spring Orangerie 春日溫室', lobbyFile:'lobby-orangerie.html',
                     lobbyCss:['/css/lobby-orangerie.css'], lobbyJs:['/js/lobby-motion.js'], opening:'bloom',
                     fonts:['https://fonts.googleapis.com/css2?family=Marcellus&family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Sans+TC:wght@300;400;500&family=Noto+Serif+TC:wght@400;500&display=swap'] },
  /* 現代星空：星塵、月亮、流星；開場的星圖最後縮成首頁的裝飾 */
  'night-sky':   { label:'Night Sky 現代星空', lobbyFile:'lobby-night.html',
                     lobbyCss:['/css/lobby-night.css'], lobbyJs:['/js/lobby-motion.js'], opening:'stars',
                     fonts:['https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Josefin+Sans:wght@300;400&family=Noto+Sans+TC:wght@300;400;500&family=Noto+Serif+TC:wght@400;500&display=swap'] },
  /* 南法莊園：南法金色午後的莊園 —— 在莊園裡推開一扇灰藍的百葉窗，窗外就是山坡上的露台；
     灑滿樹影的灰泥牌、燭台與餐盤、紅酒、薰衣草、橄欖枝（真的照片） */
  'french-manor': { label:'French Manor 南法莊園', lobbyFile:'lobby-manor.html',
                     lobbyCss:['/css/lobby-manor.css'], lobbyJs:['/js/lobby-motion.js'], opening:'shutters',
                     fonts:['https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Pinyon+Script&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* 莫內花園・流動油畫：美術館牆上一幅莫內的日本橋，點一下被吸進畫裡（開場）；
     hero 就是那一幅畫的裡面，整頁的畫都是程式一筆一筆畫的油畫、水面一直流動。
     畫畫的那一支（window.MonetPaint）就住在開場 painting.js 裡，所以 lobbyJs 也掛它 ——
     就算這組新人換成別種開場，大廳的畫照樣畫得出來 */
  'monet-garden': { label:'Monet Garden 莫內花園流動油畫', lobbyFile:'lobby-monet.html',
                     lobbyCss:['/css/lobby-monet.css'], lobbyJs:['/js/lobby-motion.js', '/js/openers/painting.js'], opening:'painting',
                     fonts:['https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;1,300;1,400&family=Parisienne&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* 美式戶外婚禮派對：滿滿一畫面的氣球慢慢升空（開場），露出底下的藍天與草地；
     白色帳篷、串燈、三角旗、野餐格紋 */
  'outdoor-party': { label:'Outdoor Party 美式戶外婚禮派對', lobbyFile:'lobby-party.html',
                     lobbyCss:['/css/lobby-party.css'], lobbyJs:['/js/lobby-motion.js'], opening:'balloons',
                     fonts:['https://fonts.googleapis.com/css2?family=Yellowtail&family=Bebas+Neue&family=Noto+Sans+TC:wght@300;400;500;700&family=Noto+Serif+TC:wght@500&display=swap'] },
  /* 晨光房間：真的紗簾與窗光、一張早餐桌（洗出來的照片、去背的咖啡與可頌）；拉開紗簾，早晨照進來 */
  'morning-window': { label:'Morning Window 晨光房間', lobbyFile:'lobby-window.html',
                     lobbyCss:['/css/lobby-window.css'], lobbyJs:['/js/lobby-motion.js'], opening:'curtain',
                     fonts:['https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
  /* 白色教堂：午夜一根一根點亮蠟燭，天一亮是一座純白的教堂 —— 真的照片、厚玻璃相片、毛玻璃 */
  'white-church': { label:'White Church 白色教堂', lobbyFile:'lobby-chapel.html',
                     lobbyCss:['/css/lobby-chapel.css'], lobbyJs:['/js/lobby-motion.js'], opening:'candle',
                     fonts:['https://fonts.googleapis.com/css2?family=Cinzel:wght@400;500;600&family=UnifrakturMaguntia&family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+TC:wght@400;500;600&display=swap'] },
};
export const DEFAULT_TEMPLATE = 'classic';

/* ============================================================
   開場（sites.opening）
   ------------------------------------------------------------
   賓客打開大廳的那幾秒 —— 和版型、敘事模組一樣是**獨立的一軸**：

     template     站台長什麼樣子
     opening      進站那一刻怎麼演（拆信、翻書、推門、點燭……）
     storyLayout  「時光展」那一頁怎麼說

   ・版型可以宣告自己的預設開場（TEMPLATES[x].opening）；
     sites.opening 有填而且認得就用它，否則用版型的預設，
     都沒有就是原本的兩句字幕＋簾幕（null）—— 既有站台一律不變。
   ・任何版型都能用任何開場：骨架裡沒有開場容器的大廳
     （classic／korean／forest），index.js 會自己補一個。
   ・和 template 同一個權限層級：不在 firestore.rules 的可更新白名單裡，
     新人自己改不動，只有我們用 Admin SDK 改得動。

   每一種開場是一支 js/openers/{file}.js ＋ 一份 css/openers/{file}.css，
   只有大廳載、只載用到的那一種（見 site-context.js）。
   file：幾種開場共用同一支腳本（同一封信的不同款式）時寫它，沒寫就是代號本身。
   auto：自己演完就進站的開場（點畫面可以跳過）；
         其他的都等賓客親手做那個動作，那一下也順便開背景音樂。
============================================================ */
export const OPENINGS = {
  'envelope': { label:'拆信・封蠟' },
  /* 同一封信的另外五款（js/openers/envelope.js 的 STYLES）：白色信封，各自的封蠟與拆開的小動作 */
  'envelope-emboss':  { label:'拆信・壓紋金邊', file:'envelope' },
  'envelope-feather': { label:'拆信・鵝毛絨', file:'envelope' },
  'envelope-silk':    { label:'拆信・緞帶絲綢', file:'envelope' },
  'envelope-regal':   { label:'拆信・華麗紅封蠟', file:'envelope' },
  'envelope-pure':    { label:'拆信・端莊金封蠟', file:'envelope' },
  'book':     { label:'翻頁・古書' },
  'bloom':    { label:'花朵盛開', auto:true },
  'curtain':  { label:'窗簾拉開' },
  'candle':   { label:'燭光點亮' },
  'stars':    { label:'星圖展開', auto:true },
  'door':     { label:'門／拱門' },
  'shutters': { label:'推開百葉窗' },
  'pressed':  { label:'摘下壓花' },
  'painting': { label:'走進油畫' },
  'balloons': { label:'氣球升空', auto:true },
};

/* 改過名字的開場：舊代號 → 新代號。
   sites.opening 已經寫了舊代號的站台照樣認得，不會落回版型預設 */
const RENAMED_OPENINGS = {
  'ribbon': 'pressed',   /* 緞帶蝴蝶結換成紙膠帶貼住的壓花之後改名 */
};

/* 這組新人的開場：sites.opening → 版型預設 → null（原本的字幕＋簾幕）。
   用 hasOwn 的理由和 templateKey() 一樣 —— 'toString' 不能被當成一種開場，
   否則會去載一支不存在的 /js/openers/toString.js */
export function openingKey(name, template) {
  if (Object.hasOwn(RENAMED_OPENINGS, name)) name = RENAMED_OPENINGS[name];
  if (Object.hasOwn(OPENINGS, name)) return name;
  const t = TEMPLATES[templateKey(template)];
  return t.opening && Object.hasOwn(OPENINGS, t.opening) ? t.opening : null;
}

/* 這一種開場要載哪一支 js／css（js/openers/{file}.js、css/openers/{file}.css） */
export function openingFile(key) {
  return OPENINGS[key].file || key;
}

/* ============================================================
   氣球配色（sites.balloonPalette）
   ------------------------------------------------------------
   氣球升空開場（balloons）滿滿一畫面的氣球、美式戶外派對大廳裡
   飄上去的那幾顆、小貨車上綁的三顆，用的是同一組配色：

     rainbow   彩色派對：七種粉彩平均混在一起（預設）
     其他       主色＋白色當底＋一點點綴色（大約 6：3：1）

   ・和 template、opening 同一個權限層級：不在 firestore.rules 的可更新
     白名單裡，新人自己改不動，只有我們用 Admin SDK 改得動。
   ・沒填、值不認得 → rainbow，既有站台一律不變。
   ・寫在大廳的 <body data-balloons>（site-context.js 執行期寫、
     build-og 預產時就先烤好），開場（js/openers/balloons.js）與
     大廳（css/lobby-party.css）都只讀這個屬性 —— 各種顏色怎麼配、
     比例多少，寫在那兩支裡，這裡只放代號與名字。
============================================================ */
export const BALLOON_PALETTES = {
  'rainbow':  { label:'彩色派對（七色混搭）' },
  'lavender': { label:'薰衣草（紫＋白，點綴粉藍）' },
  'blush':    { label:'腮紅（粉＋白，點綴蜜桃）' },
  'sky':      { label:'晴空（粉藍＋白，點綴薄荷）' },
  'sage':     { label:'鼠尾草（薄荷＋白，點綴奶油黃）' },
  'peach':    { label:'蜜桃暖陽（蜜桃＋白，點綴奶油黃）' },
};
export const DEFAULT_BALLOON_PALETTE = 'rainbow';

/* 用 hasOwn 的理由和 templateKey() 一樣 */
export function balloonPaletteKey(name) {
  return Object.hasOwn(BALLOON_PALETTES, name) ? name : DEFAULT_BALLOON_PALETTE;
}

/* 改過名字的版型：舊代號 → 新代號。
   sites.template 已經寫了舊代號的站台照樣認得，不會落回 classic */
const RENAMED_TEMPLATES = {
  'midnight-chapel': 'white-church',   /* 大廳改成白天的純白教堂之後改名 */
};

/* 認不得的版型一律落回 classic。
   用 hasOwn 而不是 TEMPLATES[name] —— 'toString'、'__proto__' 這些
   原型上的屬性是 truthy，直接判斷會讓它們通過，然後寫出一個
   CSS 對不上的 data-template，整站只剩 :root 的預設值（沒有 --bg1／
   --primary），畫面會壞掉。 */
export function templateKey(name) {
  if (Object.hasOwn(RENAMED_TEMPLATES, name)) name = RENAMED_TEMPLATES[name];
  return Object.hasOwn(TEMPLATES, name) ? name : DEFAULT_TEMPLATE;
}

/* ============================================================
   敘事模組（sites.storyLayout）
   ------------------------------------------------------------
   和版型（sites.template）**是兩軸**，不是同一件事的兩半：

     template     這組新人的站台長什麼樣子 —— 顏色、字體、線與留白
     storyLayout  「時光展」那一頁怎麼說 —— 照片與文字的編排節奏

   所以 korean ＋ chapters、forest ＋ chapters 都成立，不必為了換一種
   說故事的方式再寫一整套版型；反過來也一樣，換了敘事模組不會動到
   站台其他任何一頁的樣子。

   ・**吃的是同一份 exhibits**：後台「時光展」那一份資料不動，
     每個模組只是把同樣的 kind／title／sub／desc／year／act／img
     畫成不同的樣子。換模組不會要新人重填任何東西。
   ・**新開的站台一律是 timeline**（現在的橫向時間軸）：沒有欄位、
     值不認得、拼錯了都落回它，既有站台不會因為多了這個欄位就改變。
   ・和 template 同一個權限層級：不在 firestore.rules 的可更新白名單裡，
     新人自己改不動，只有我們用 Admin SDK 改得動。

   ▸ css：這個模組自己的版面。**只有「時光展」那一頁要**，
     和 TEMPLATES.lobbyCss 是同一個道理 —— 每一條規則都收在模組自己的
     前綴底下（.sc-* …），其他頁面載它只是白白多擋一次首次繪製。
   ▸ js ：頁面腳本的檔名。site-context.js 載入頁面 JS 時用它取代預設的
     exhibition.js —— 不同的編排是不同的 DOM 與不同的捲動行為，
     不是同一支腳本加一堆 if。
============================================================ */
export const STORY_LAYOUTS = {
  /* 橫向時間軸：現在就在線上的那一版，所以它是預設值 */
  'timeline': { label:'橫向時間軸', js:'exhibition' },
  /* 章節式故事：依 kind:'act' 分章，一章一種版面節奏（見 css/story-chapters.css） */
  'chapters': { label:'章節式故事', js:'story-chapters',
                css:['/css/story-chapters.css'] },
};
export const DEFAULT_STORY_LAYOUT = 'timeline';

/* 認不得的模組一律落回 timeline。
   用 hasOwn 的理由和 templateKey() 一樣：'toString'、'__proto__'
   這些原型上的屬性是 truthy，直接判斷會讓它們通過，
   然後去載一支不存在的 /js/toString.js，整頁停在載入失敗。 */
export function storyLayoutKey(name) {
  return Object.hasOwn(STORY_LAYOUTS, name) ? name : DEFAULT_STORY_LAYOUT;
}

/* ============================================================
   頁面公開狀態（sites.pagePublish）
   ------------------------------------------------------------
   `pages` 是**我們**幫這組新人開了哪幾頁（規則的判斷依據，新人改不動）。
   這裡這一份是再往下一層：**新人自己決定「現在要不要讓賓客看到」**。

     pagePublish = {
       wall:       { on: true,  at: null },
       quiz:       { on: false, at: null },          // 關著
       exhibition: { on: false, at: 1774000000000 }, // 排程：時間到了自己打開
     }

   ・沒有這個欄位、或某一頁沒有自己的那一筆 → **視為公開**
     （舊站台不會因為多了這個欄位就整站消失）
   ・`on: true` → 現在就看得到
   ・`on: false` ＋ `at` → 到了 `at`（epoch ms）自動公開。
     刻意不做「時間到了寫回資料庫」那一套：沒有後端排程，
     而且賓客每次開頁面都會重新判斷一次，比較誰都不會漏。
   ・桌次比較特別：它的開關早就存在 `seatingFeatureEnabled`
     （後台「頁面設定」那一列寫的就是它），所以這裡只接手它的排程時間，
     開／關仍然讀那一個欄位 —— 兩個地方不會各自記一份然後對不起來。

   和 `pages` 的差別還有一個：**它不參與 Security Rules 的判斷**。
   規則只認我們開了哪幾頁（`pageOn()`），新人把某一頁收起來
   只是賓客看不到入口、直接打網址會被導回大廳 —— 和
   `seatingFeatureEnabled` 一樣是「畫面層」的開關。
============================================================ */
export function pagePublishEntry(site, key) {
  const map = site && typeof site.pagePublish === 'object' && site.pagePublish
    ? site.pagePublish : {};
  const row = map && typeof map[key] === 'object' && map[key] ? map[key] : null;

  const raw = row ? Number(row.at) : NaN;
  const at = Number.isFinite(raw) && raw > 0 ? raw : null;

  /* 桌次的開／關仍然是 seatingFeatureEnabled 那一個欄位 */
  const on = key === 'seating'
    ? site.seatingFeatureEnabled !== false
    : (row ? row.on === true : true);

  return { on, at };
}

/* 賓客現在看不看得到這一頁（只看新人這一層，`pages` 另外判斷） */
export function pageVisible(site, key, now) {
  const e = pagePublishEntry(site, key);
  if (e.on) return true;
  return e.at !== null && (now == null ? Date.now() : now) >= e.at;
}

/* ---------- 把站台設定攤平成各頁看得懂的 WED ---------- */
const WEEKDAYS = ['日','一','二','三','四','五','六'];

export function buildWed(site) {
  const tz = site.timezone || 'Asia/Taipei';
  const ev = site.eventDate && typeof site.eventDate.toDate === 'function'
    ? site.eventDate.toDate() : null;

  /* 以婚禮當地時區取出年月日時分，海外賓客才不會看到換算後的時間 */
  let parts = {};
  if (ev) {
    for (const p of new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hour12: false,
      year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', weekday:'short',
    }).formatToParts(ev)) parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  const wdIdx = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);

  const groom = site.groomName || '';
  const bride = site.brideName || '';

  /* 英文名（選填，由 create-site.js 寫入）：只給 hero 這種想走拉丁字的地方用。
     沒填就各自退回中文名，所以舊站台什麼都不會變。
     兩邊都有英文名才算「這組新人的 hero 是英文的」—— 只有一邊填的話，
     一行裡會出現「Ginny & 宜庭」這種中英混排，不如整行維持中文。 */
  const groomEn = (site.groomNameEn || '').trim();
  const brideEn = (site.brideNameEn || '').trim();
  const heroNameLang = groomEn && brideEn ? 'en' : 'cn';

  /* dateISO 給倒數計時用；帶上時區位移才不會被瀏覽器當成本地時間 */
  const isoOffset = ev ? tzOffsetString(ev, tz) : '';

  return {
    groom, groomCn: groom, groomEn: groomEn || groom,
    bride, brideCn: bride, brideEn: brideEn || bride,
    couple: groom && bride ? `${groom} & ${bride}` : (groom || bride),
    coupleCn: groom && bride ? `${groom} ♡ ${bride}` : (groom || bride),
    coupleEn: groomEn && brideEn ? `${groomEn} & ${brideEn}`
      : (groom && bride ? `${groom} & ${bride}` : (groom || bride)),
    /* 'en'／'cn'：寫成 <body data-hero-name>，版型的 hero 字級靠它分兩套 */
    heroNameLang,
    /* 新人自己寫的稱呼（後台限 20 個字），沒填就沿用上面的 couple */
    coupleTitle: site.coupleTitle || '',
    /* 主婚人（後台限 40 個字，稱謂由新人自己寫），沒填的那一邊不顯示 */
    groomHost: site.groomHost || '',
    brideHost: site.brideHost || '',

    date: ev ? `${parts.year}.${parts.month}.${parts.day}` : '',
    dateISO: ev ? `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:00${isoOffset}` : '',
    dateEndISO: site.eventEndDate && typeof site.eventEndDate.toDate === 'function'
      ? site.eventEndDate.toDate().toISOString() : '',
    weekday: wdIdx >= 0 ? `星期${WEEKDAYS[wdIdx]}` : '',
    time: ev ? `${hour}:${parts.minute} 開始` : '',

    venue: site.venueName || '',
    city: '',
    address: site.venueAddress || '',
    mapUrl: site.venueMapUrl || '',

    dressCode: site.dressCode || '',
    dressCodeEnabled: site.dressCodeEnabled !== false,
    /* Dress Code 的色票：最多四個 #RRGGBB，後台切好才寫進來。
       這裡再擋一次格式 —— 資料庫裡的舊資料不保證乾淨，
       而這幾個值是直接當成 CSS 顏色用的。
       參考圖不在這裡：那是子集合 dressImages（見 DataStore）。 */
    dressCodeColors: (Array.isArray(site.dressCodeColors) ? site.dressCodeColors : [])
      .map((c) => String(c || '').trim())
      .filter((c) => /^#[0-9a-fA-F]{6}$/.test(c))
      .slice(0, 4),
    schedule: Array.isArray(site.schedule) ? site.schedule : [],
    giftNote: site.giftNote || '',
    giftNoteEnabled: site.giftNoteEnabled !== false,
    transportPublic: site.transportPublic || '',
    transportPublicEnabled: site.transportPublicEnabled !== false,
    transportParking: site.transportParking || '',
    transportParkingEnabled: site.transportParkingEnabled !== false,
    transportPublicImg: site.transportPublicImg || '',
    transportParkingImg: site.transportParkingImg || '',
    /* 入場登入（大廳那道 gate）：**預設關著**，只有明確寫 true 才擋在門口。
       賓客先進大廳，真的要留名字的那一刻才問（見 common.js 的 askName()）。
       想回到「先報上名來才進得去」的站台，把 entryLoginEnabled 設成 true。 */
    entryLogin: site.entryLoginEnabled === true,
    /* 沒設定過就視為開著，舊站台的桌次搜尋不會突然消失 */
    seatingSearch: site.seatingSearchEnabled !== false,
    /* 桌次功能的總開關，同樣是沒設定過就視為開著；
       新人排了「幾點自動開啟」的話，時間到了也算開著 */
    seatingFeature: pageVisible(site, 'seating'),
    story: site.story || '',
    coverImageUrl: site.coverImageUrl || '',
    photos: Array.isArray(site.photos) ? site.photos : [],
    hashtags: Array.isArray(site.hashtags) ? site.hashtags : [],

    ownerKey: '#couple',
  };
}

/* 取得某時區在該時間點的 UTC 位移，例如 "+08:00" */
function tzOffsetString(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false,
    year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit',
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  const asUtc = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  const mins = Math.round((asUtc - date.getTime()) / 60000);
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(mins);
  const pad = (n) => String(n).padStart(2, '0');
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/* ============================================================
   文字樣板
   ------------------------------------------------------------
   頁面上要填新人資料的地方，寫法是一個空的載體：

     <span data-tpl="couple"></span>          文字節點
     <input data-tpl-placeholder="親愛的 {{couple}}…">  屬性

   **為什麼不直接把 {{couple}} 寫在 HTML 裡**：
   那樣賓客在 JS 跑完之前會真的看到「{{couple}}」四個大括號，
   看起來就是一個壞掉的網站。改成空載體之後，最壞情況是
   「空白」——那只是還沒載完，不是壞掉。
   而預產過的頁面連空白都不會有，build-og 已經先填好了。

   屬性型的樣板字串留在 data-tpl-* 裡（不是 placeholder 本身），
   所以大括號永遠不會被瀏覽器渲染出來給人看到。
============================================================ */

/* 婚禮 hashtag：新人沒在後台填的話用這兩個當預設，
   大廳與各頁的 hashtag 都走這裡，兩邊不會一個有、一個沒有 */
export const DEFAULT_HASHTAGS = ['#我們結婚了', '#Married'];

export function hashtagList(wed) {
  const tags = ((wed && wed.hashtags) || [])
    .map((t) => String(t).trim()).filter(Boolean);
  return tags.length ? tags : DEFAULT_HASHTAGS.slice();
}

/* 一個 token 的值。key 對不上就回空字串，畫面不會露出半截樣板。 */
export function tplValue(wed, key) {
  const W = wed || {};
  if (key === 'hashtag') return hashtagList(W)[0];
  return W[key] != null ? String(W[key]) : '';
}

/* 把一段文字裡的 {{key}} 全部換掉（給 data-tpl-* 的屬性樣板用） */
export function swapTokens(text, wed) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, k) => tplValue(wed, k));
}

/* ============================================================
   可以在建置期烤進靜態 HTML 的 token
   ------------------------------------------------------------
   判準只有一條：**新人在後台改不動的，才可以烤**
   （firestore.rules 的 isValidSiteContentUpdate 白名單）。

   在名單內  → build-og 先填好，賓客第一次繪製就是成品
   不在名單內→ 留空，等執行期 fillTemplates() 填

   刻意排除的幾個：
     hashtag  新人在後台改得動，烤了會在他改完之後閃一下
     time     eventDate 的「幾點開始」是後台改得動的
              （admin.js 只送時分，年月日沿用原值，所以 date／weekday 安全）
============================================================ */
export const BAKEABLE_TPL_KEYS = new Set([
  'couple', 'coupleCn', 'coupleEn',
  'groom', 'groomCn', 'groomEn',
  'bride', 'brideCn', 'brideEn',
  'date', 'weekday',
]);
