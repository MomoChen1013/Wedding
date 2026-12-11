# 婚禮網站模板

みなと製作所 Minato Studio 的婚禮網站模板。
多組新人共用**同一套程式碼與同一個 Firebase 專案**，
靠 `siteId` 做資料分層，靠 Security Rules 做權限隔離。

每組新人有自己的網址、內容、照片，還能**各自決定要開哪些頁面**。

| 網址 | 內容 |
|---|---|
| `/w/{slug}/` | 首頁（入場 gate + 婚禮資訊 + 卡片連結）**一定有** |
| `/w/{slug}/wall` | 祝福牆 |
| `/w/{slug}/cake` | 集氣送祝福（甜點桌） |
| `/w/{slug}/draw` | 抽小卡 |
| `/w/{slug}/exhibition` | 時光展 |
| `/w/{slug}/quiz` | 新人隨堂考（題目由新人在後台出） |
| `/w/{slug}/seating` | 找座位（當天輸入名字查桌次 + 桌次圖） |
| `/w/{slug}/letter` | 給你的信（新人寫的電子祝福信） |
| `/w/{slug}/invitation` | 出席回覆（婚禮資訊＋表單收在同一頁） |
| `/w/{slug}/admin` | 新人後台（Google 登入）**一定有・不對外連結** |
| `/butler#{代號}` | 收禮小幫手（婚宴當天收禮金／發禮餅）**和站台網址無關** |
| `/s/{code}` | 短連結 |

除了首頁以外，每一頁都可以個別開關。關掉的頁面：首頁與導覽列不會出現入口，
直接輸入網址也會被導回首頁。

> 婚禮資訊原本是獨立的 `/w/{slug}/info`，現在已經併進首頁。
> 舊網址由 Hosting 的 301 轉址導回首頁，先前發出去的連結不會壞掉。
>
> 悄悄話信箱原本是獨立的 `/w/{slug}/inbox`，門檻與後台一樣是 Google 登入，
> 等於同一個帳號要登入兩次，所以已經併成新人後台的「悄悄話」分頁。
> 舊網址一進來就會被帶到 `/w/{slug}/admin`。
>
> 出席回覆原本有兩頁：`/w/{slug}/rsvp` 與 `/w/{slug}/invitation`。
> 兩頁問的是同一件事、寫進同一個 `rsvps` 子集合，所以已經合併成一頁。
> 網址留下 **`/invitation`**（對外分享的是這個連結），
> 舊的 `/rsvp` 由 Hosting 301 導過去；`sites.pages` 的開關代號仍然是
> **`rsvp`**（規則、後台分頁、`set-pages` CLI 都靠它，改 key 會讓既有設定失效）。

---

## 版面與風格

- **導覽列**：每一頁最上方都有，依序是「新人名稱（首頁）、出席回覆、找座位、祝福牆、
  給你的信、時光展、隨堂考、抽小卡、集氣、User」。
  由 `js/common.js` 統一注入，站台沒開的頁面不會出現在列上；
  還沒留下名字的訪客，最後那塊 User 會換成一顆很輕的「留下名字」
  （按了就是同一張底部問名字的卡片）。
  **開到 3 個功能以上，手機（≤720px）會收成漢堡＋左側抽屜**
  （`NAV_DRAWER_MIN`），列上改成「新人名稱／當前頁名」。
  原因是量過的：七項要 312px，手機實際分得到的只有 135–229px，
  第 3 項開始就可能得橫捲（功能名稱改成三個字之後，三項就要 167px）—— 而捲軸是藏起來的，看不到的那幾項賓客根本
  不知道存在，連結熱區又只有 31.5px，擺在橫捲容器裡手指一斜就變成捲動。
  抽屜裡每一項都是 44px 的整條熱區。2 項照舊橫排，桌機永遠橫排。
- **入場登入**：**預設關著** —— 賓客一點進來就是大廳，門口不擋人。
  需要署名的動作（寫祝福、投一封信、送甜點）才在按下送出的那一刻，
  從畫面**下方**升起一張小卡片問名字（`common.js` 的 `askName()`）。
  想回到「先報上名來才進得去」的入場畫面（`#gate`），把站台文件的
  `entryLoginEnabled` 設成 `true`，見〈入場登入〉。
- **開場**：進場後播兩句字幕（`我們要結婚了` → `邀請你，／見證這一刻`，
  一句一秒）再拉開簾幕，右下角一直有「跳過」。
  文案與秒數寫在 `js/index.js` 的 `INTRO_LINES`／`INTRO_BEAT_MS`；
  文案裡的 `\n` 就是換行（`.intro-line` 是 `white-space:pre-line`）。
- **首頁**：固定背景（一張圖或一段影片，滾動時不動）→ 置中開場（`h1` + `.cn`）→
  婚禮資訊卡 → 當日流程 → Dress Code → 交通資訊 → 兩人的故事 →
  **Moments 相遇之間** → 日期倒數 → RSVP → 卡片連結（兩欄，內建七張＋
  新人在後台自訂的卡片）。
  **Dress Code、交通資訊、兩人的故事沒填的話那一塊就不出現**，
  不會留下一個空標題（見〈新人後台〉的「大廳內容」）。
- **每頁的 `.scene-hero`** 固定 50vh。
- **出席回覆**（`/w/{slug}/invitation`）走的是同一套版型 ——
  同樣的導覽列、`.scene-hero`、`.section-title`、`.cardbox` 與主題色票，
  只多一份放專屬元件（封面、hashtag）的 `css/invitation.css`。
  它原本自帶一整套 CSS／JS，和其他頁長得完全不一樣，現在已經收斂進來。
  **那一頁只做一件事：收下回覆** —— 婚禮資訊、兩人的故事、「相遇之間」都在首頁，
  在那裡再放一次只會把要填的東西往下推。送出後的結果卡上有
  「回婚禮大廳」與「進入時光展」兩個出口。
  > 代價是 `themeColor`（每站一個主色）不再套用在這一頁 ——
  > 其他頁面本來就只吃 `data-theme` 的四組色票，要一致就得放掉它。
  >
  > 這一頁**不需要先在大廳報到**（沒有 `requireUser()`）：它是對外分享的連結，
  > 賓客點進來就該看得到表單，不必先看入場動畫、填名字。
  > 沒報到過的訪客，導覽列上也不會出現「朋友 ▾／登出」那一塊。
- **風格**：極簡線條。全站單一字族 **Noto Serif TC**（Google Fonts CDN），
  無陰影、無 emoji，靠 1px 線條與留白分層。
- **BGM**：預設播內建的 `public/audio/bgm.mp3`，新人放了自己的音檔就換成他們的。
  想換全站的預設曲目，直接換掉這個檔案（路徑寫在 `js/common.js` 的 `DEFAULT_BGM`）。
  音檔真的載不起來時，最後才退回 Web Audio 合成的〈愛的禮讚 Salut d'Amour〉。
- **不讓搜尋引擎收錄**：婚禮網站上有新人的姓名、日期、場地地址，只該給拿到連結的人看。
  `firebase.json` 對**所有**回應都加上 `X-Robots-Tag: noindex, nofollow, noarchive`，
  Google 等搜尋引擎就不會把任何一頁（包括 `/lobby-*.html` 這些版型原始檔）放進搜尋結果。
  LINE、Facebook 貼連結時的預覽卡片不受影響（它們不看這個標頭）。
  刻意**不放** `robots.txt` 擋爬蟲：被擋掉的爬蟲讀不到 noindex，
  網址反而可能因為別處的連結被收錄成一條沒有內容的搜尋結果。
- **分頁圖示**：`public/favicon.png`（512×512 正方形）。**所有站台共用同一張** ——
  它是工作室的識別，不是某一組新人的。要換就直接覆蓋這個檔案，
  12 個 HTML 都指到同一個路徑，不用改任何一行標記。
  同一張也當 `apple-touch-icon`（iOS「加到主畫面」的圖示），iOS 會自己縮。

  > 換完看不到新的？`firebase.json` 的 `no-cache` 只涵蓋 `html|js|css|json`，
  > **圖檔不在裡面**，瀏覽器會把舊的圖示快取住。硬重新整理，
  > 或直接開 `/favicon.png` 確認換上去了。分頁圖示是快取最兇的東西之一，
  > 有時要關掉分頁重開才會換。

---

## 目錄結構

```
/
├─ SPEC.md                    # 規格書
├─ README.md                  # 本文件
├─ docs/
│   ├─ UI-SPEC.md             # 後台 UI 設計規範（元件目錄與規格）
│   ├─ RSVP-FORM-UX.md        # 後台「表單設定」的 UX review ＋ 資訊架構
│   └─ RSVP-MULTI-EVENT.md    # 多活動 RSVP 的架構研究（歷史提案）
├─ firebase.json              # Hosting rewrite 與 emulator 設定
├─ .firebaserc                # 預設 Firebase 專案
├─ firestore.rules            # 安全規則（權限邊界都在這裡）
├─ firestore.indexes.json
├─ public/
│   ├─ index.html             # 大廳
│   ├─ lobby-korean.html  lobby-forest.html  lobby-tapestry.html
│   │                         # 版型自己的大廳骨架（見 js/wed-model.js 的 TEMPLATES）
│   ├─ lobby-botanical.html  lobby-garden.html  lobby-orangerie.html  lobby-night.html
│   │  lobby-manor.html  lobby-window.html  lobby-chapel.html  lobby-monet.html  lobby-party.html
│   │                         # 場景版型，各有自己的大廳（長相見 css/lobby-*.css）
│   ├─ wall.html  cake.html
│   ├─ draw.html  exhibition.html  quiz.html
│   ├─ seating.html           # 找座位（婚禮當天查桌次 + 桌次圖）
│   ├─ letter.html            # 給你的信（新人寫的電子祝福信）
│   ├─ admin.html             # 新人後台（回覆／悄悄話／婚禮資訊／桌次／排桌管理／給你的信／卡片／婚禮小卡／時光展／隨堂考）
│   ├─ invitation.html        # 出席回覆（對外分享的那個連結，只放表單）
│   ├─ butler.html            # 收禮小幫手（婚宴當天收禮金／發禮餅，獨立網址 /butler）
│   ├─ shortlink.html         # 短連結轉址頁
│   ├─ 404.html
│   ├─ favicon.png            # 全站共用的分頁圖示 ＋ iOS 主畫面圖示（512×512）
│   ├─ og-default.jpg         # ⚙️ 共用的社群縮圖（沒放照片的站台用這張）
│   ├─ w/{slug}/              # ⚙️ 每個站台專屬的大廳／邀請函 HTML（只為了 og 標籤）
│   ├─ s/{code}.html          # ⚙️ 每個短連結專屬的轉址頁（只為了 og 標籤）
│   ├─ assets/{slug}/         # 每組新人的照片
│   ├─ samples/               # 版型展示頁 /samples（給客人挑版型，見〈版型展示頁〉）
│   │   ├─ index.html                # ⚙️ 總覽，由 build-samples 產出
│   │   ├─ thumbs/{版型}.jpg         # ⚙️ 由 build-sample-thumbs 截圖
│   │   ├─ videos/{版型}.webm／.mp4  # ⚙️ 卡片上的開場循環影片，由 build-sample-videos 錄
│   │   ├─ features/letter.jpg       # ⚙️ 方案說明裡「給你的信」的截圖，由 build-sample-features 截
│   │   ├─ samples.js                # 總覽頁的互動：預覽 popup、影片、底部 LINE 按鈕、PostHog 事件
│   │   ├─ demos.js                  # 總覽頁裡可以操作的後台示範（出席表單、統計、排桌、自訂內容／顯示、收禮）
│   │   ├─ config.js                 # LINE 連結、PostHog 的設定常數
│   │   ├─ analytics.js              # PostHog 載入器（沒填 key 就不載入）
│   │   ├─ sample-site.js  photos/   # 虛構的新人（站台資料＋示範內容）與示範照片
│   │   ├─ demo-extras.js            # 示範模式才載入：示範列、預覽模式、PostHog
│   │   ├─ demo-bar.css              # 示範頁左下角那一條
│   │   └─ _r/  {版型}/              # ⚙️ 示範網站的壓縮／混淆副本（build-sample-shield，不進版控）
│   ├─ robots.txt             # 擋 AI 爬蟲；一般搜尋引擎照常
│   ├─ audio/bgm.mp3          # 全站共用的預設背景音樂（新人沒放自己的就播這首）
│   ├─ css/
│   └─ js/
│       ├─ site-context.js    # ★ 每頁唯一進入點：解析 slug、載設定、注入其他 JS
│       ├─ demo-firebase.js   # /samples 示範模式用的假 Firebase（資料只在記憶體裡）
│       ├─ common.js          # 資料層 DataStore、導覽、特效、樣板文字
│       ├─ lobby-motion.js    # 大廳的開場（登記＋播放）與捲動編排
│       ├─ openers/{key}.js   # 十種開場，各一支（css/openers/{key}.css 是它的樣子；信封的六款共用 envelope.js）
│       ├─ cropper.js         # 後台專用的照片裁切器（只有 admin.html 載入）
│       ├─ seating-plan.js    # 後台專用的排桌工作台（只有 admin.html 載入）
│       ├─ xlsx-lite.js       # 極小的 Excel 讀寫器（排桌的匯入匯出用，無外部函式庫）
│       ├─ quiz-defaults.js   # 測驗的預設題目與上限（quiz.html 與 admin.html 共用）
│       ├─ exhibit-defaults.js # 時光展的預設故事與章節（exhibition.html 與 admin.html 共用）
│       ├─ butler.js          # 收禮小幫手本體（自己一支，不吃 site-context）
│       ├─ butler-key.js      # 收禮簿位置的推導（butler.html 與 admin.html 共用）
│       ├─ rsvp-form.js       # 出席回覆表單（題目依後台設定增減）
│       └─ index.js invitation.js …     # 各頁邏輯
├─ scripts/
│   ├─ create-site.js         # 建立客戶站台（slug transaction）
│   ├─ site-pages.js          # 頁面／後台功能開關的共用定義
│   ├─ set-pages.js           # 改已建站台的開關
│   ├─ sync-assets.js         # 掃描素材資料夾產生 manifest.json
│   ├─ build-og.js            # 產生社群分享縮圖與各站專屬的 og 標籤
│   ├─ build-previews.js      # 從正式的大廳骨架產出 preview/ 底下各版型的示範頁
│   ├─ build-samples.js       # 產出 /samples 總覽（卡片文案 sample-catalog.js、模板 sample-index.html）
│   ├─ build-sample-thumbs.js # 幫 /samples 每個版型截一張手機首屏當縮圖
│   ├─ build-sample-videos.js # 幫 /samples 每個版型錄一支開場循環影片（WebM＋MP4）
│   ├─ build-sample-features.js # 方案說明的示意圖（截示範網站的畫面）
│   ├─ build-sample-shield.js # 示範網站專用的壓縮／混淆副本（predeploy 會跑）
│   ├─ sample-server.js       # 截圖、錄影用的小型靜態伺服器
│   ├─ check-site.js          # 檢查某站台為什麼打不開
│   ├─ export-rsvps.js        # 匯出某站台的 RSVP 成 CSV
│   └─ create-short-link.js

⚙️ ＝ 由指令產生的檔案，不要手改（改來源再重跑指令）
└─ tests/
    ├─ rules.test.mjs         # Security Rules 測試
    ├─ e2e.mjs                # 出席回覆那一頁的瀏覽器測試
    ├─ multipage.mjs          # 多頁面站台的瀏覽器測試
    ├─ butler.mjs             # 收禮小幫手的瀏覽器測試
    └─ ui-consistency.mjs     # 後台元件庫的一致性測試（見 docs/UI-SPEC.md）
```

### 一頁是怎麼跑起來的

每個 HTML 只掛一支 `<script type="module" src="/js/site-context.js">`，
`<body data-page="cake">` 標明自己是哪一頁。site-context 依序做：

1. 從 `/w/{slug}/xxx` 解析 slug
2. 查 `slugs/{slug}` → 讀 `sites/{siteId}`
3. 站台不存在／未發布 → 顯示中文找不到畫面
4. 這頁沒開啟 → 導回大廳
5. 把設定攤成 `window.SITE`（siteId、slug、pathFor…）與 `window.WED`（新人名字、日期…）
6. **這時才**依序注入 `common.js` 與該頁自己的 JS

第 6 步是關鍵：各頁 JS 一載入就會讀 `window.WED`、操作畫面，
所以必須等設定到齊。全部就緒後會在 `<html>` 標上 `data-site-ready="1"`。

### 頁面上的文字怎麼換成客戶的

HTML 裡直接寫 `{{couple}}`、`{{date}}`、`{{hashtag}}` 這類 token，
`common.js` 的 `fillTemplates()` 會在載入時換成這組新人的資料
（文字節點與 `placeholder`／`alt`／`title`／`content` 屬性都會處理）。

可用 token：`couple`、`coupleCn`、`coupleEn`、`groom`、`groomCn`、`groomEn`、
`bride`、`brideCn`、`brideEn`、`date`、`weekday`、`time`、
`venue`、`address`、`dressCode`、`giftNote`、`story`、`hashtag`。

`groomEn`／`brideEn`／`coupleEn` 讀站台的 `groomNameEn`／`brideNameEn`，
沒填就退回中文名。目前只有 korean 與 tapestry 版型的大廳 hero 用它
（`public/lobby-korean.html`、`public/lobby-tapestry.html`），頁面其他地方仍然是中文名 —— 想讓某一塊
走英文，就把那一行的 token 換成 `En` 那組，不必再改資料。

`{{hashtag}}` 取新人填的第一個 hashtag；一個都沒填時用預設的 `#我們結婚了`
（大廳開場那一排則是 `#我們結婚了`、`#Married` 兩個）。

### 版型、開場、敘事模組：三軸

一組新人的站台長什麼樣子，拆成三個互相獨立的設定（都在 `sites/{siteId}`，
都只有我們用 Admin SDK 改得動，新人改不動）：

| 欄位 | 決定什麼 | 沒設定時 |
|---|---|---|
| `template` | 整站的色票、字體、大廳的版面 | `classic` |
| `opening` | 賓客打開大廳那幾秒怎麼演 | 版型的預設開場；版型也沒有就是兩句字幕＋簾幕 |
| `storyLayout` | 「時光展」那一頁怎麼說 | `timeline` |
| `balloonPalette` | 氣球的配色（氣球升空開場、美式戶外派對大廳飄上去的氣球、小貨車上的氣球） | `rainbow` |

清單都在 `public/js/wed-model.js`（`TEMPLATES`／`OPENINGS`／`STORY_LAYOUTS`／`BALLOON_PALETTES`）。

**氣球配色**（`balloonPalette`）有六種：`rainbow` 彩色派對（七色混搭）、`lavender` 薰衣草（紫＋白，點綴粉藍）、`blush` 腮紅（粉＋白，點綴蜜桃）、`sky` 晴空（粉藍＋白，點綴薄荷）、`sage` 鼠尾草（薄荷＋白，點綴奶油黃）、`peach` 蜜桃暖陽（蜜桃＋白，點綴奶油黃）。除了 rainbow，比例都是主色 6、白 3、點綴 1。開站時用 `create-site.js --balloons lavender`，之後到 Firestore 改 `sites/{siteId}.balloonPalette`。寫在大廳的 `<body data-balloons>`（預產時就烤好），開場（`js/openers/balloons.js` 的 `PALETTES`）與派對大廳（`css/lobby-party.css`）都只讀這個屬性；示範頁的面板可以切換。

**開場**（`opening`）有十種（拆信另有五款白色信封，一共十五個代號），任何版型都能用任何一種：

| 代號 | 開場 | 怎麼動 | 誰的預設 |
|---|---|---|---|
| `envelope` | 拆信・封蠟 | 點封蠟 → 封蠟沿著鋸齒裂成兩半、封口掀起 → 信封四散。封蠟是一枚真的香檳金封蠟（[Diana Light／Unsplash](https://unsplash.com/photos/eLEebyVItmk)，去背；保留外圈的蠟、把中間的印面整平，再壓上 `favicon.png` logo 的雙戒指；`img/envelope/wax-seal.webp`）。拆開前蓋著一枚完整的封蠟，看不出裂縫 | （可選） |
| `envelope-emboss` | 拆信・壓紋金邊 | **圖片版**：象牙白厚紙上的白色浮雕（一對天鵝、玫瑰與卷草，AI 生成的整封照片）、金封蠟；沒有光效，點下去封蠟裂開、封口掀起、信封四散 | tapestry |
| `envelope-feather` | 拆信・鵝毛絨 | **圖片版**：整封信封是一張 AI 生成的照片（封口滾一圈白色羽毛），沿著照片裡的摺線切成四片；粉紅封蠟；點下去羽毛（也是生成的照片，黑底去背）從封蠟那裡飛散、飄落 | （可選） |
| `envelope-silk` | 拆信・緞帶絲綢 | **圖片版**：象牙白緞面信封（AI 生成的照片）、一條緞帶（照片，黑底去背）橫過紅封蠟底下；點下去緞帶先被抽走，才裂封蠟、掀封口，裡面是酒紅絲緞內襯 | （可選） |
| `envelope-regal` | 拆信・華麗紅封蠟 | **圖片版**：白紙燙金雙線框、四角花飾、上下兩枚大馬士革徽章（AI 生成的照片）、紅封蠟；封口掀開是酒紅底燙金大馬士革內襯 | （可選） |
| `envelope-pure` | 拆信・端莊金封蠟 | **圖片版**：純白棉紙、手撕毛邊的封口與一條細金線（AI 生成的照片）、金封蠟；裁切線沿著毛邊外緣，撕邊整片跟著封口掀起 | （可選） |
| `book` | 翻頁・古書 | 點封面 → 翻開 → 扉頁 → 翻過扉頁 | （可選） |
| `bloom` | 花朵盛開 | 自己演：一整面綠籬 → 到處冒出小花苞 → 從中間往外一波波開成白玫瑰 → 名字（綠籬與玫瑰都是真的照片） | spring-orangerie |
| `curtain` | 窗簾拉開 | 點一下 → 布幕收到兩側 → 光進來（晨光房間：真的白紗簾，後面是窗台上一瓶鬱金香的窗） | morning-window |
| `candle` | 燭光點亮 | 點一下 → 三根蠟燭一根根亮（蠟燭與火焰都是真的照片）；白色教堂：燭火熄掉、天亮，變成大廳那座純白的哥德式教堂 | white-church |
| `stars` | 星圖展開 | 自己演：星星 → 連線成一顆心 → 名字 | night-sky |
| `door` | 門／拱門 | 晴朗的早上站在門口，點一下 → 門往內開 → 陽光湧出來、穿過門口。莊園全部是真的照片：南法小鎮的街角，石灰岩牆上一扇灰藍的木門，木門從照片分離出來繞著右邊的鉸鍊往裡推開，門後就是大廳那座莊園的中庭（教堂／刺繡用程式畫的尖拱鐵門），秘密花園是常春藤牆上一扇白框玻璃門（牆、垂下來的藤、牆腳的花、門後的玫瑰拱門小徑都是真的照片） | secret-garden |
| `shutters` | 推開百葉窗 | 南法莊園裡的一扇窗（新人提供的 AI 圖）：厚厚的石灰岩窗台上一罐薰衣草、一枝橄欖、一封綁藍緞帶的信，灰藍的百葉窗關著，光從葉片縫透進來一明一暗、光裡飄著灰塵。點一下 → 兩扇百葉窗（從照片切出來的兩層，擋在前面的薰衣草、陶罐、橄欖枝留在房間那一層）繞外側的鉸鍊往外推開、紗簾被風吹進來 → 窗外就是大廳第一個畫面那張莊園露台 → 低頭看窗台上那封信（第二張新人提供的圖），兩個人的名字用 Pinyon Script 一筆一筆寫在信封上 → 一片暖光進到大廳 | french-manor |
| `pressed` | 摘下壓花 | 一小束真的壓花橫跨卡片中縫、用兩段紙膠帶貼住（卡片就是被它封起來的）。點一下（或按住壓花往外拉，膠帶會跟著翹起來）→ 兩段紙膠帶從一端撕起、往回折、被拿走 → 那束壓花被拿起來（離開紙面、影子變大）、拿走 → 卡片打開。紙膠帶半透明、看得到纖維與細點點、兩端手撕的鋸齒，顏色跟版型走（植物信箋鼠尾草綠、南法莊園灰藍、其他霧玫瑰）；卡片與桌面是真的棉紙、纖維紙。舊代號 `ribbon`（拉開絲帶）照樣認得，已經存好的網站不用改 | botanical-letter |
| `painting` | 走進油畫 | 鼠尾草綠錦緞壁紙的展間，牆上一幅真的金框（照片做的九宮格）裡掛著莫內的《日本橋》（美國國家藝廊館藏的掃描），畫是活的（池水起伏、水面光點閃）；像首爾的沉浸式美術館，畫裡的東西跑到框外面來：大理花與蜀葵從框邊一筆刷出來、蝴蝶從畫裡飛到牆上、花瓣飄出畫面。點一下 → 牆往外退、畫框往前衝、畫裡的筆觸捲成漩渦，四周的顏料點被吸進畫裡 → 掉進畫裡 | monet-garden |
| `balloons` | 氣球升空 | 自己演：滿滿一畫面一顆一顆霧面的乳膠氣球（顏色看 `balloonPalette`；遠中近三層，近的帶一點景深的糊）在原地晃 → 每一顆各自被放開、各自的速度與方向慢慢升空 → 露出底下藍天下的後院婚宴（白色尖頂帳篷、長桌、串燈） → 名字浮在天空上 | outdoor-party |

> 五款白色信封和 `envelope` 是同一支 `js/openers/envelope.js`（`OPENINGS` 裡寫 `file:'envelope'`），
> 差別都在 `css/openers/envelope.css` 的 `.env[data-env="…"]` 與 `js/openers/envelope.js` 的 `ART`。
>
> **圖片版信封**（五款白色信封都是；`envelope` 復古那一款還是 CSS 畫的）：素材在 `public/img/envelope/{款}/`，用 AI 生成
> （規格與提示詞見 `docs/envelope-art-brief.md`）——`portrait.webp`（手機）、`landscape.webp`（桌機）、
> `liner.webp`（內襯）、`plume-*.webp`（飛散的羽毛）、`ribbon.webp`（緞帶）。
> 每張照片的摺線位置不同，裁切的多邊形寫在 `js/openers/envelope.js` 的 `ART`（照片的 %）；換照片要重量一次。
> 封蠟三色共用（`img/envelope/seal-{red,pink,gold}.webp`）：AI 生成的空白蠟，再用
> `node scripts/build-envelope-seals-rings.js <紅> <粉紅> <金>` 把 `favicon.png` 的雙戒指壓成浮雕（光從左上來）。
> 鵝毛絨目前的內襯是從第一批拼圖裡切出來的（約 470px），之後換成單張大圖。

> **秘密花園的照片素材**（`public/img/secret-garden/`，開場的玻璃門與 `lobby-garden.html` 共用）：
> 全部來自 [Unsplash](https://unsplash.com)，授權是 [Unsplash License](https://unsplash.com/license)：
> 可以免費商用、可以修改、不必標示出處（這裡還是記下來，方便日後換圖或查來源）；
> 不能把原圖原封不動拿去賣，也不能拿去做一個跟 Unsplash 一樣的圖庫服務 —— 當成婚禮網站的版面素材沒有問題。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `garden-arch.webp` | 大廳 hero、開場門後的花園 | [玫瑰拱門的小徑](https://unsplash.com/photos/ZYNbJcl4mAo)・Annie Spratt | 縮圖 |
> | `gravel.webp` | 開場門前的碎石地 | 同上 | 從小徑取一塊，接成可以無縫平鋪 |
> | `ivy-wall.webp` | 開場的常春藤牆 | [常春藤牆](https://unsplash.com/photos/mKO1pBtEOhQ)・Declan Sun | 接成可以無縫平鋪 |
> | `ivy-hang.webp` | hero 上緣、門楣、故事的拱窗 | [白牆上垂下來的藤](https://unsplash.com/photos/75SIR7nqvlc)・Dinah Liu | 去背（白牆依顏色扣掉） |
> | `ivy-strand.webp` | 左右兩條跟著捲動長下去的藤 | 同上 | 取一條藤，接成可以上下一直接下去 |
> | `ivy-dark.webp` | 「我們的故事」的底 | [常春藤葉](https://unsplash.com/photos/zBuw8hSSpMk)・Nadiia Shuran | 縮圖 |
> | `dusk-meadow.webp` | 倒數的底 | [黃昏的野花草地](https://unsplash.com/photos/LN_jo4rABWE)・Liana S | 縮圖 |
> | `flowers-row.webp` | hero 鏡頭前的花、開場牆腳的花 | [一排粉白的花](https://unsplash.com/photos/_SytRmqOjuQ)・Marianne Krohn | 去背 |
> | `butterfly-queen.webp`、`butterfly-swallowtail.webp` | 飛來飛去的蝴蝶 | [橘色蝴蝶](https://unsplash.com/photos/E3R1aMOpLYc)、[鳳蝶](https://unsplash.com/photos/kUPqTVW5gLY)・James Lee | 去背；畫面上從身體中間切成兩半，各自往後翻 |
> | `wc-poppy.webp`、`wc-daisy.webp`、`wc-calla.webp`、`wc-tulip.webp` | 區塊標題上的花 | 水彩插畫 [罌粟](https://unsplash.com/illustrations/KKCcFLpo4Gs)、[藍雛菊](https://unsplash.com/illustrations/8YZ4EO547xM)、[海芋](https://unsplash.com/illustrations/yiX-mVR9bOU)、[鬱金香](https://unsplash.com/illustrations/viOZo9iOEkY)・ibtihel ben salah | 原本就是透明底，縮圖 |
> | `wc-peony.webp` | R.S.V.P. 標題上的花 | 水彩插畫 [牡丹](https://unsplash.com/illustrations/aJuiDXbIp2k)・Viktoriya Lissachenko | 白底轉透明 |
>
> 要換圖：檔名不變直接蓋過去就好（去背的那幾張要是透明底的 webp）。

> **春日溫室與植物信箋的照片素材**（`public/img/orangerie/`、`public/img/botanical/`）：
> 一樣全部來自 [Unsplash](https://unsplash.com)，[Unsplash License](https://unsplash.com/license)（可以免費商用、可以修改、不必標示出處；
> 不能把原圖原封不動拿去賣）。Europeana、紐約公共圖書館那兩張是館藏老標本、老插畫的掃描，在 Unsplash 上一樣是這個授權。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `orangerie/greenhouse.webp` | 溫室大廳 hero | [明亮的玻璃溫室](https://unsplash.com/photos/ywAtdnYPwR4)・Annie Spratt | 裁掉底部、縮圖 |
> | `orangerie/glass-roof.webp` | 溫室「我們的故事」的底 | [溫室的玻璃屋頂](https://unsplash.com/photos/jihTT_05_tk)・Annie Spratt | 縮圖 |
> | `orangerie/white-rose.webp` | hero 名字上面那一朵 | [白玫瑰](https://unsplash.com/photos/ZzTFupfsL4I)・Fiona Murray-deGraaff | 去背 |
> | `orangerie/white-roses.webp` | R.S.V.P. | [一束白玫瑰](https://unsplash.com/photos/NUX8vT_lkWI)・Evie S. | 去背 |
> | `orangerie/tulip.webp` | 婚禮資訊 | [紅色鬱金香](https://unsplash.com/photos/62saZ_T5AP0)・Ananthu Selvam | 去背、裁掉花瓶 |
> | `orangerie/lemon.webp` | 當日流程 | [檸檬枝](https://unsplash.com/photos/OvC1Bojh_Fw)・Rafael Albaladejo | 去背 |
> | `orangerie/fern.webp` | 小提醒 | [蕨葉](https://unsplash.com/photos/lPikxQg6SWQ)・Shovit Chettri | 去背 |
> | `orangerie/can.webp` | 交通資訊 | [澆水壺](https://unsplash.com/photos/VENhzgCW5eg)・Hitomi Bremmer | 去背 |
> | `orangerie/prince-rose.webp` | 倒數（像小王子星球上的那一朵，捲到的時候亮起一圈暖光） | [一枝長莖紅玫瑰](https://unsplash.com/illustrations/EkvQiOsNJas)・Ifeolu Kayode | 去背 |
> | `orangerie/leaf-shadow.webp` | 溫室整頁的底（白牆上的葉影，跟著捲動慢慢移） | [白牆上的楓葉影子](https://unsplash.com/photos/HeLGgUTzIhM)・Akira | 縮圖；multiply 疊在底色上 |
> | `orangerie/leaf-wall.webp` | 開場（bloom）的綠籬 | [綠籬](https://unsplash.com/photos/rDIo23uIQrY)・Wyxina Tresse | 縮圖 |
> | `orangerie/bloom-rose1.webp` | 開場開出來的玫瑰 | [帶水珠的白玫瑰](https://unsplash.com/photos/B2oNSGZbUnU)・Wyxina Tresse | 去背 |
> | `orangerie/bloom-rose3a.webp` | 開場開出來的玫瑰 | [白玫瑰](https://unsplash.com/photos/Xh4TROIQM3A)・Gomezgai Jere | 去背（照片裡完整的那一朵） |
> | `botanical/herbarium-sheet.webp` | 植物信箋 hero 的標本台紙 | [老標本台紙](https://unsplash.com/photos/qimVDE-EDpg)・Europeana | 縮圖 |
> | `botanical/fern.webp` | Plate I | [壓過的蕨](https://unsplash.com/photos/t7aBfsmat8Y)・Anton Maksimov | 去背 |
> | `botanical/veronica.webp`、`bit0.webp`、`bit1.webp` | Plate II、飄的壓花 | [一圈壓花與花瓣](https://unsplash.com/photos/GJULNloj0g4)・Polina Zimenkova | 一朵一朵各自完整地去背（碰到照片邊緣的不用） |
> | `botanical/daisy.webp` | Plate III | [壓花雛菊](https://unsplash.com/photos/TzlcQPHoZ6g)・Cary Bates | 去背 |
> | `botanical/bit2.webp` | 飄的壓花 | [乾燥的小花與枝](https://unsplash.com/photos/MiHSjIRlvPg)・Victoria Strukovskaya | 同上 |
> | `botanical/bit3.webp` | 飄的壓花 | [紫色壓花](https://unsplash.com/photos/3CzmpDADnno)・Ksenia Pixelesse | 同上 |
> | `botanical/pressed-tulip.webp` | hero 台紙上壓著的鬱金香 | [壓過的鬱金香](https://unsplash.com/photos/vP6xTMH7Uo0)・Birgitte Heiberg | 去背 |
> | `botanical/pressed-leaf.webp` | hero 台紙上壓著的葉子 | [壓過的天竺葵葉](https://unsplash.com/photos/cd05Lc5N7tE)・Evie S. | 去背 |
> | `botanical/olive.webp` | Plate IV | [橄欖枝](https://unsplash.com/photos/9viBtYo_gsM)・The New York Public Library | 去背 |
> | `botanical/globe-amaranth.webp` | 郵票、頁尾 | [壓花](https://unsplash.com/photos/aTLMgabd9b8)・Evie S. | 完整的一枝去背 |
> | `botanical/dandelion.webp`、`seed.webp` | 倒數（種子一撮一撮被吹走） | [蒲公英](https://unsplash.com/photos/uff5ce89Ggs)・Josie Weiss | 黑底轉透明，花莖被照片切到的地方淡出；seed 是剪下來的一撮冠毛 |
> | `botanical/paper.webp` | 植物信箋整頁的底、開場（pressed）的卡片 | [棉紙](https://unsplash.com/photos/cqhXfrRHCPo)・Kiwihug | 接成可以無縫平鋪 |
> | `botanical/fibre-paper.webp` | 「我們的故事」的底、開場（pressed）的桌面 | [纖維紙](https://unsplash.com/photos/2nKcZGDHpEs)・360floralflaves | 縮圖 |
> | `botanical/pressed-posy.webp` | 開場（pressed）貼在卡片中縫的那一束壓花 | 用上面的 `fern`、`pressed-leaf`、`veronica`、`daisy`、`pressed-tulip` 拼成一束 | 各自轉一個角度、花莖收在同一點，疊成一張透明底的圖 |

> **南法莊園的照片素材**（`public/img/manor/`，開場的木門與 `lobby-manor.html` 共用）：Unsplash 的照片一樣是 Unsplash License；標「新人提供」的是新人給的圖。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `manor/opener/room.webp`、`leaf-l.webp`、`leaf-r.webp` | 開場（推開百葉窗）：莊園裡的一扇窗 | 新人提供（AI 生成） | 兩扇百葉窗沿著窗洞（上緣是一道弧）切成各自一層；擋在左扇前面的薰衣草、陶罐、橄欖枝只在它們所在的範圍裡依顏色找出來，留在房間那一層；左扇被擋住的那一塊用右扇左右翻過來補（邊緣淡淡混合） |
> | `manor/opener/letter.webp` | 開場：窗台上那封信的特寫，名字寫在信封上 | 新人提供（AI 生成） | 轉成 webp |
> | `manor/door-scene.webp`、`manor/door-leaf.webp` | 開場：南法小鎮街角，石灰岩牆上一扇灰藍的木門 | [石屋上一扇質樸的藍色木門](https://unsplash.com/photos/VJBz5nvw0j0)・eliza cemme | 裁掉上緣的三角旗；門板依顏色量出範圍，切成自己的一層（door-leaf，可以推開），門洞在 door-scene 裡挖成透明 |
> | `manor/manor.webp` | 開場：木門推開後，門後看到的那一座莊園 | [前庭有修剪整齊樹木的莊園](https://unsplash.com/photos/aYA0TKXxcyw)・Shalev Cohen | 縮圖 |
> | `manor/terrace.webp` | 大廳 hero：山坡上的莊園露台、柏樹、一張鋪好亞麻的長桌 | 新人提供 | 轉成 webp |
> | `manor/shadow-wall.webp` | 整頁的底：灑滿樹影的灰泥牆（慢慢晃） | 新人提供 | 轉成 webp；頁面上再疊一層暖色（soft-light） |
> | `manor/long-table.webp` | 頁尾：黃昏時的長禮桌 | 新人提供 | 轉成 webp |
> | `manor/shadow-band.webp` | 「我們的故事」那一條的底 | [米白牆上的樹影](https://unsplash.com/photos/tgcWzSKauUY)・Suhyeon Choi | 縮圖 |
> | `manor/plates.webp` | 婚禮資訊：一組餐盤（金邊的米白盤、亞麻餐巾、麻繩餐巾環） | [金邊餐盤與亞麻餐巾](https://unsplash.com/photos/pzm3zne5Hes)・Mel Poole | 盤子是正圓、餐巾露出來的上下兩段照著輪廓描，沿著這個形狀去背 |
> | `manor/wine.webp` | 倒數：一瓶紅酒、一杯斟好的酒 | [紅酒與酒杯](https://unsplash.com/photos/UzMCaINvNAo)・Brett Jordan | 裁掉桌面；酒標的字用酒標本身的底色蓋掉（只留上下兩道金線）；依「比窗光暗多少、彩度多高」去背，玻璃杯留半透明 |
> | `manor/lavender.webp` | hero、R.S.V.P.：一束乾燥薰衣草 | [兩枝乾燥薰衣草](https://unsplash.com/photos/GIeXiksXs6E)・Susan Wilkinson | 去背後轉不同角度疊五次，花莖收在同一點，成一束 |
> | `manor/olive.webp` | hero、「我們的故事」：插在照片後面的一枝橄欖 | [開花的橄欖枝](https://unsplash.com/photos/ylonQpiecVg)・Sixteen Miles Out | 只認「比牆綠、比牆黃」的顏色去背（藍灰色的影子不算），再去掉零星的雜點 |
> | `manor/herbs.webp` | 出席前的小提醒：一把香草 | [迷迭香](https://unsplash.com/photos/9AOZGBEqyOs)・Jocelyn Morales、[百里香](https://unsplash.com/photos/BSq321oDVoM)・Jiawen Liu、[鼠尾草](https://unsplash.com/photos/fPyE0Xl-C2g)・Paulina S. | 各自去背，疊成一把 |
> | `manor/candle.webp`、`manor/clock.webp` | 婚禮資訊的燭台、當日流程的座鐘 | 新人提供（黑底） | 依亮度去背、去掉台座的灰邊 |
> | `manor/key.webp` | 交通資訊 | [一把古董鑰匙](https://unsplash.com/photos/GJY1eAw6tn8)・Everyday basics | 依「比周圍暗多少」去背 |

> **白色教堂的素材**（`public/img/chapel/`，開場的蠟燭與 `lobby-chapel.html` 共用）：除了 hero 的教堂（新人提供）與程式畫的紋理、線描，一樣是 Unsplash License。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `chapel/nave.webp` | 大廳 hero、頁尾（照片的下半，一排一排的長椅）、開場（candle）的房間（午夜壓暗、天亮變回白天） | 純白的哥德式教堂（尖拱、肋拱、走道通到祭壇的尖頂窗），新人提供 | 轉成 webp |
> | `chapel/plaster.webp` | 整頁的牆：有抹刀痕的乳白灰泥（上面再平鋪一層 SVG 雜訊當細顆粒，寫在 lobby-chapel.css） | — | 程式畫的：低頻的深淺 ＋ 一道道彎弧的抹刀痕（一側是比較利的刀口），720px 可無縫平鋪 |
> | `chapel/olive-line.svg`、`eucalyptus-line.svg` | 卡片角落伸出來的橄欖／尤加利（霧面香檳金線描） | — | 程式畫的向量線條 |
> | `chapel/bloom-arch.webp`、`bloom-shoulder.webp` | hero 窗框左下腳邊的一大簇、窗框右上肩膀的一小簇 | 拼起來的花藝，用到：[黑底上的白芍藥](https://unsplash.com/photos/-2gyq6wt-3I)・Maria Nikolova、[黑底上的滿天星](https://unsplash.com/photos/FolJQXGJ7FE)・After Exposure Studio、[黑底上的白繡球](https://unsplash.com/photos/aDl_GZ-ETec)・valentin hintikka、[暗底上的三朵淡粉白玫瑰](https://unsplash.com/photos/Xh4TROIQM3A)・Gomezgai Jere、[白底上的尤加利](https://unsplash.com/photos/hX_hf2lPpUU)・Annie Spratt，再加上春日溫室的白玫瑰（`orangerie/white-roses`、`white-rose`、`bloom-rose1`）、秘密花園的粉色洋桔梗（`secret-garden/flowers-row` 拆成一枝一枝）、植物信箋的橄欖枝 | 黑底的依亮度去背（芍藥補洞、底部被畫框切平的地方淡掉、偏黃綠的白拉回暖白；滿天星只留清楚的小花、顏色拉回乳白；繡球補暖、提亮）、白底的依「離背景多遠」去背；洋牡丹與洋桔梗切掉花梗只留花頭；每一枝加一層很淡的影子再疊起來 |
> | `chapel/posy-1`～`posy-4.webp`、`bloom-corner.webp`、`fall-daisy.webp`、`fall-daisy-2.webp` | 往下捲看到的花：當日流程（一束小雛菊）、小提醒（小玻璃瓶裡的三朵淡粉波斯菊）、交通資訊（一把白色波斯菊）、出席回覆（一大團白色滿天星）標題上的花，倒數卡角上的一朵波斯菊和一朵小雛菊，一路飄下來的小雛菊 | [藍灰底上的一束雛菊](https://unsplash.com/photos/Njk60oi4m0M)・Mustafa akın、[白底上玻璃瓶裡的粉色波斯菊](https://unsplash.com/photos/6tpYmwa0Mh8)・Natalie Kinnear、[暗綠底上的一把白色波斯菊](https://unsplash.com/photos/jmGT6YV7lLw)・Anita Austvika、[黑底上的滿天星](https://unsplash.com/photos/pjt40oGp2mk)・After Exposure Studio、[白底上的淡粉波斯菊](https://unsplash.com/photos/l7B7VjYL7pk)・Katriona McCarthy、[一片小雛菊](https://unsplash.com/photos/CoG1AXUsylg)・Wyxina Tresse | 每一束都是整張照片直接去背，不另外拼花、不畫莖：先依「離背景多遠」標出一定是花／一定是背景的地方，中間那圈交給 closed-form matting（pymatting）算透明度並把背景色從邊緣扣掉，花瓣邊緣不會被咬掉；雛菊的綠莖一律算花；花莖被畫框切到的底部、滿天星底下的木桌淡掉；玻璃瓶留著，透明的地方自然透出牆；暗綠底反到白花瓣上的綠扣掉；偏冷的白拉回暖白、波斯菊的粉調淡一點。飄落的小雛菊是那片小雛菊拆出來的一朵一朵 |
> | `chapel/divider.svg` | 每個區塊標題底下：兩條細線、中間一顆菱形、兩邊各一小枝橄欖葉 | — | 程式畫的向量線條 |
> | `chapel/candle-top.webp`、`candle-base.webp`、`candle-body.webp` | 開場的三根蠟燭（不管哪個版型用燭光開場都是這根） | [一根白蠟燭](https://unsplash.com/photos/DfGYqdUl2WY)・KaLisa Veer | 去背，擦掉燭芯以上的火、重畫燒過的燭芯；再切成燭頂、燭身下半、一段燭身，疊起來高矮都不會拉長 |
> | `chapel/flame.webp` | 開場點亮的火焰 | [黑底裡的一根蠟燭](https://unsplash.com/photos/Fqqrfvq0Zgg)・PhotographyCourse | 只取火焰，依亮度轉成透明度 |
> | `chapel/rings.webp` | 婚禮資訊的標題 | [一對戒指](https://unsplash.com/photos/Vyy8tY3D3nk)・Deena Englard | 去背 |
> | `chapel/tulle.webp` | 整頁兩旁垂下來、被風吹動的白紗 | [垂墜的白紗](https://unsplash.com/photos/hM7P386VIOg)・Kristina Tochilko | 縮圖 |
>
> hero 鏡頭前失焦的橄欖枝、牆上晃動的橄欖枝影子借用植物信箋的 `botanical/olive.webp`（壓成全黑、柔焦、很淡的 multiply 就是影子）。

> **晨光房間的照片素材**（`public/img/window/`，開場的紗簾與 `lobby-window.html` 共用）：一樣是 Unsplash License。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `window/sheer.webp` | 開場（curtain）的紗簾、大廳 hero 左邊被風吹的紗簾 | [垂到地上的白紗簾](https://unsplash.com/photos/don7oK9K6us)・sander traa | 只取上半的布 |
> | `window/tulips.webp` | 開場紗簾後面的窗、大廳 hero（同一張） | [白框窗前的一瓶鬱金香](https://unsplash.com/photos/YH1h9tN8_ac)・Zoe Richardson | 縮圖 |
> | `window/sun-patch.webp` | 整頁牆上窗格形狀的陽光、「我們的故事」上滑過去的光 | [白牆上的窗光](https://unsplash.com/photos/X8sWlFdQElQ)・H&CO | 轉成灰階、拉開明暗，做成 multiply 用的光影 |
> | `window/linen.webp` | 「我們的故事」的亞麻布（也是桌巾） | [米色的布紋](https://unsplash.com/photos/QFQ6vsou7XA)・Safwan Thottoli | 縮圖 |
> | `window/sheer-light.webp` | 倒數（陽光跟著捲動移過來） | [陽光斜斜照在白紗簾上](https://unsplash.com/photos/VUu9rAmb9R0)・Mila Albrecht | 縮圖 |
> | `window/dried-rose.webp` | 婚禮資訊、「我們的故事」的桌巾上（躺著） | [一枝乾燥的玫瑰](https://unsplash.com/photos/YwcNYE2DYCI)・Sixteen Miles Out | 去背（連影子一起去掉）、轉成直立 |
> | `window/croissant.webp` | 「我們的故事」的桌巾上 | [白色檯面上的可頌](https://unsplash.com/photos/lB8t-vLGC2Q)・Olga Petnyunene | 取中間那一個、去背 |
> | `window/notebook.webp` | 「我們的故事」的筆記本 | [攤開的筆記本與筆](https://unsplash.com/photos/IZj7vckPGiw)・engin akyurt | 去背 |
> | `window/plant.webp` | 「我們的故事」的桌巾上 | [白色條紋盆裡的一盆草](https://unsplash.com/photos/zbQ3vh9zLwo)・Ceyda Çiftci | 去背 |
> | `window/cushion.webp` | 「我們的故事」的桌巾上、小提醒 | [一顆白色方枕](https://unsplash.com/photos/zTY9OwAfOrg)・Mediamodifier | 去背、去掉旁邊的毯子，調成米白 |
> | `window/book.webp` | 交通資訊 | [攤開的書與一枝小草](https://unsplash.com/photos/H1G1fa_UIkA)・Olga Tutunaru | 去背 |
> | `window/white-vase.webp` | 當日流程 | [一只白色花瓶](https://unsplash.com/photos/aFvxASlms2A)・Sixteen Miles Out | 去背 |
> | `window/tulip-stem.webp` | R.S.V.P. | [一枝粉白鬱金香](https://unsplash.com/photos/d3C86xPipVs)・Sabina Hassan | 去背 |
> | `window/seedhead.webp` | 倒數照片旁 | [一枝乾燥的種子花](https://unsplash.com/photos/mpt2pljjzf4)・Stacy | 去背 |
> | `window/plaster.webp` | 整頁的灰泥牆 | [米色灰泥牆](https://unsplash.com/photos/hyVwWTaGsxI)・Pawel Czerwinski | 調淡成燕麥白 |

> **莫內花園的素材**（`public/img/monet/`，開場 `painting` 與 `lobby-monet.html` 共用）：一樣是 [Unsplash License](https://unsplash.com/license)。
> 七幅畫是美國國家藝廊（National Gallery of Art）與芝加哥藝術博物館（Art Institute of Chicago）上傳到 Unsplash 的館藏掃描，
> 莫內（1840–1926）的作品本身也早就是公共領域。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `footbridge.webp` | 開場牆上那一幅、大廳 hero | [《日本橋》1899](https://unsplash.com/photos/Z-S0resW6gQ)・National Gallery of Art | 縮圖 |
> | `seine.webp` | 婚禮資訊 | [《吉維尼的塞納河》1897](https://unsplash.com/photos/SDxGWcz1zLA)・National Gallery of Art | 縮圖 |
> | `poppies.webp` | 當日流程 | [罌粟花田](https://unsplash.com/photos/dynKVvbZ-5Q)・Art Institute of Chicago | 縮圖 |
> | `willows.webp` | 小提醒 | [《柳樹》1880](https://unsplash.com/photos/8x00ZK5WxlY)・National Gallery of Art | 縮圖 |
> | `garden-path.webp` | 交通資訊（直的那一幅） | [《維特伊的畫家花園》1881](https://unsplash.com/photos/OfxgFy2Vo0Q)・National Gallery of Art | 縮圖 |
> | `parliament.webp` | 倒數的底 | [《國會大廈・日落》1903](https://unsplash.com/photos/UAL6ps2g7I0)・National Gallery of Art | 縮圖 |
> | `argenteuil.webp` | R.S.V.P. 的明信片 | [《阿讓特伊的畫家花園》1873](https://unsplash.com/photos/E-fUZYaqFRs)・National Gallery of Art | 縮圖 |
> | `frame.webp` | 開場與大廳每一幅畫的金框 | [金色雕花畫框的一角](https://unsplash.com/photos/WbH2fNjw1UA)・Adam Kring | 拉正；取角落、上緣、左緣，兩端交疊漸變成可以一直接下去的一段，鏡射拼成九宮格（`border-image` 用，角 149px） |
> | `linen.webp` | 大廳整頁的底 | [米色亞麻布紋](https://unsplash.com/photos/xTaOPMa6wAE)・Annie Spratt | 取中間一塊、縮圖 |
> | `damask.webp` | 開場的展牆、「我們的故事」的展牆 | [淺灰錦緞壁紙樣本，約 1843](https://unsplash.com/photos/WkKcFljs7g0)・Smithsonian | 縮圖；multiply 疊在牆色上 |
> | `dahlias.webp` | 開場畫框左下長出來的花、hero 左下、婚禮資訊與 R.S.V.P. 卡片後面、流程那幅小畫旁 | [《阿讓特伊的畫家花園》1873](https://unsplash.com/photos/E-fUZYaqFRs)・National Gallery of Art | 取大理花那一叢；依顏色留下飽和的花與葉、丟掉天空與房子，邊緣用雜訊做成乾筆的破口 |
> | `hollyhocks.webp`、`poppies-wc.webp` | 開場畫框右下、hero 右下、小畫旁、卡片後面 | [Childe Hassam《盛開的花園》1892（水彩）](https://unsplash.com/photos/2QYSr3RQ3dM)・Smithsonian | 取右邊的蜀葵、左下的罌粟與金盞花；同上的方法去掉紙色 |
> | `bouquet.webp` | 「我們的故事」展牆角落的一瓶花 | [Paul Cézanne《洛可可花瓶裡的花》約 1876](https://unsplash.com/photos/DRlIvJvY8eA)・National Gallery of Art | 去背 |
> | `butterfly-*.webp`（blue、rose、lemon、lilac） | 開場從畫裡飛出來、hero 與小畫上的蝴蝶 | [一組彩色蝴蝶](https://unsplash.com/photos/sKDtBiU0vLk)・Slimane-Kadi | 挑四隻去背；稍微化開、降一點彩度、加紙的顆粒，像水彩 |
> | `petals.webp` | 開場與 hero 飄的花瓣 | 上面三幅畫 | 各取兩小塊紅、粉的顏料，做成 6×1 的小圖 |
> | `brush-mask.webp` | 花「一筆刷出來」的遮罩 | 程式產生 | 寬是高的三倍：左段不透明、中段一道橫刷的乾筆邊、右段透明（`mask-position` 從右滑到左） |

> **美式戶外派對的素材**（`public/img/party/`，開場 `balloons` 與 `lobby-party.html` 共用）：一樣是 [Unsplash License](https://unsplash.com/license)。
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `tent.webp` | 開場氣球飛走後露出來的那片、大廳 hero | AI 生成（不是 Unsplash）：美式後院婚宴，草坪上一頂白色尖頂帳篷、長桌與白色折疊椅、三角旗、串燈，後面是紅色穀倉與白色農舍，上半部留天空給名字 | 原尺寸 1264×848 轉 webp |
> | `balloon-*.webp`（white、blush、peach、butter、mint、lilac、sky） | 開場滿滿的氣球、hero 漏網的氣球、小貨車上綁的三顆 | AI 生成（不是 Unsplash）：同一顆 12 吋霧面乳膠氣球、同一個角度與光線，一個顏色一張 | white～mint 原圖是把棋盤格畫進去的 JPG，依顏色飽和度扣出氣球；lilac、sky 是黑底，依亮度扣，邊多收 2px 去掉黑邊、暗面提亮一點跟其他顆一致。氣球本體取凸包、五張投票出同一個外框（亮面不會被當成背景咬掉），結各自保留；邊往內收 2px 去掉殘邊。放在 480×622（＝300:389）的透明底上，結貼著底邊正中（線用 SVG／CSS 另外畫） |
> | `truck.webp` | 交通資訊的小貨車 | [米白色的老福特 F-100](https://unsplash.com/photos/YE3vIwURtY8)・Danny Greenberg | 去背（isnet），手動清掉車斗後面的磚牆與鐵窗、車頭旁的樹枝與地上的影子，車窗裡透出去的磚牆換成淡淡的玻璃反光 |
> | `basket.webp` | hero 草地上的籐籃、R.S.V.P. 旁的野餐籃 | [野餐墊上的籐編野餐籃](https://unsplash.com/photos/5zqM9t-4BLc)・Eugenia Pan'kiv | 去背 |
> | `apples.webp` | hero 草地上的一籃蘋果 | [一籃紅蘋果](https://unsplash.com/photos/4Bj27zMqNSE)・Vera De | 去背 |
> | `daisies.webp` | hero 草地上的一瓶雛菊 | [玻璃瓶裡的雛菊](https://unsplash.com/photos/V1s3WECCzM8)・Natalie Kinnear | 去背 |
> | `mug.webp`、`mug-red.webp` | hero 的白琺瑯杯、流程旁的紅琺瑯杯 | [白琺瑯杯](https://unsplash.com/photos/YkVodmPWi0o)・Cute Mock Ups And Things、[紅琺瑯杯](https://unsplash.com/photos/HVVqiaPDR6g)・Mario Gogh | 去背 |
> | `cutlery.webp` | 流程字母板旁的老銀餐具 | [亞麻餐巾上的銀餐具](https://unsplash.com/photos/joKme0a_XV8)・Debby Hudson | 去背；CSS 再暖一點 |
> | `sprig-1~4.webp` | 卡片後面探出來的野花、hero 的黑心金光菊 | [白底上的幾枝野花](https://unsplash.com/photos/wUc2nzHiI1I)・Danielle Suijkerbuijk | 去背後一枝一枝分開 |
> | `barn.webp` | 倒數的底 | [黃昏亮著串燈的穀倉](https://unsplash.com/photos/hXprYkqi9bs)・Troy Olson | 縮圖 |
> | `reception.webp` | 「我們的故事」的底 | [草地上掛著白紗的戶外婚宴](https://unsplash.com/photos/Zi_NOBHIk9A)・Vidit Goswami | 縮圖 |
> | `banquet.webp` | 婚禮資訊的拍立得 | [草地上的長桌派對](https://unsplash.com/photos/7PuxGo267Bw)・Malia Moore | 裁成正方形 |
> | `wildflowers.webp` | 小提醒的拍立得 | [一罐野花](https://unsplash.com/photos/WyT5NTvNT7k)・Rebecca Winter | 裁成正方形 |
> | `gingham.webp` | 白卡上緣的格紋、拍立得的紙膠帶 | [紅白格紋布](https://unsplash.com/photos/KzJunPli4VA)・Meg | 取中間一塊，鏡射成可以無縫平鋪 |

> **捲動軌跡**（`public/css/lobby-trail.css`）：跟著捲動沿左緣一路畫下去，每個版型用自己的素材，
> 經過的地方會留下小東西（Korean Modern、White Church、Morning Window 維持乾淨的版面，沒有放）：
>
> | 版型 | 線 | 領頭 | 沿路留下 |
> |---|---|---|---|
> | Forest Botanical | 一根藤蔓（CSS） | `forest/sprig.webp` 新芽 | 葉子、橡實、莓果（森林小物） |

> **Forest Botanical 的手繪森林小物**（`public/img/forest/`，`lobby-forest.html`）：全部來自同一張 Unsplash 插畫
> [森林小物貼紙](https://unsplash.com/illustrations/2EwBPCpvWA4)・Kamara Rahmat（Unsplash License）。
> 只留下原圖深色的外框線、拿掉上色，換成同一種森林墨水色、透明底，再一個一個切開（照片上的那幾個用 CSS filter 換成白墨水）。
>
> | 檔案 | 用在哪裡 |
> |---|---|
> | `forest/acorn.webp`、`acorns.webp` | hero 底下一排、婚禮資訊標題、照片帶上的白墨水、頁邊 |
> | `forest/pinecone.webp` | hero 底下一排、小提醒標題、頁邊 |
> | `forest/mushroom*.webp`（4 種） | hero 底下一排、頁尾、頁邊 |
> | `forest/oak-leaf.webp`、`oak-leaf2.webp`、`ginkgo.webp`、`maple.webp`、`leaf.webp` | hero 底下一排、故事照片帶、頁邊飄落的葉子 |
> | `forest/fern.webp`、`sprig*.webp`（3 種） | hero 底下一排、頁尾、頁邊 |
> | `forest/berries.webp`、`blueberries.webp`、`flower.webp` | 頁邊 |
>
> 小動物來自另外幾張 Unsplash 插畫（一樣是 Unsplash License），處理成同一種墨水色的線稿：
>
> | 檔案 | 用在哪裡 | 原圖 | 怎麼處理的 |
> |---|---|---|---|
> | `forest/bear.webp` | hero 底下一排、交通資訊標題 | [抱著蜂蜜罐的小熊](https://unsplash.com/illustrations/CA-ggcjOo4I)・Shazia Asif | 只留外框線，換成墨水色 |
> | `forest/bunny.webp` | hero 底下一排（會跳）、Moments 標題、倒數照片帶、頁尾 | [小動物線稿](https://unsplash.com/illustrations/Dn0GNJk0SyU)・Mila Okta Safitri | 切出兔子，線條加粗一點 |
> | `forest/bird.webp`、`squirrel.webp` | 當日流程／Explore 標題、故事照片帶、頁尾 | [秋天小物貼紙](https://unsplash.com/illustrations/0UefjX8SdlQ)・godsfavoriteart | 只留外框線 |
> | `forest/dove.webp`、`dove2.webp`、`dove3.webp` | hero 上方飛的白鴿、R.S.V.P. 標題、頁邊 | [一群飛鳥](https://unsplash.com/illustrations/usjlgy7I5wY)・remapstudio | 一隻一隻切開 |

同一種開場在不同版型可以長得不一樣（門：南法莊園是南法小鎮街角一扇灰藍的木門、秘密花園是爬滿植物的玻璃門、
白色教堂與中古刺繡是尖拱的鍛鐵大門）。要賓客親手做的開場，那一下也會開始播背景音樂。
每一種開場單獨看：`preview/openings.html`。

**場景版型**：`botanical-letter`、`secret-garden`、`spring-orangerie`、`night-sky`、
`french-manor`、`monet-garden`、`outdoor-party`、`morning-window`、`white-church`。每一個都有自己的色票、字體、預設開場與大廳骨架：

| 版型 | 進度 | 大廳 |
|---|---|---|
| botanical-letter | ✅ 真的照片（一整張老標本台紙、壓過的鬱金香／葉子／蕨／穗花／雛菊／橄欖枝、蒲公英、棉紙與纖維紙、郵票裡的千日紅）＋ 新人的照片（hero 是封面，四頁圖版是照片牆的前四張，每張旁邊壓一枝乾燥花）＋ 捲動編排，素材見上面〈春日溫室與植物信箋的照片素材〉 | `lobby-botanical.html` |
| secret-garden | ✅ 真的照片 ＋ 手繪水彩（玫瑰拱門的小徑、垂下來的常春藤、鏡頭前的花、水彩的罌粟／藍雛菊／海芋／鬱金香／牡丹、去背的蝴蝶、常春藤牆、黃昏草地的螢火蟲）＋ 捲動編排，素材見上面〈秘密花園的照片素材〉 | `lobby-garden.html` |
| spring-orangerie | ✅ 真的照片（明亮的玻璃溫室、白玫瑰、鬱金香、檸檬枝、蕨葉、澆水壺、溫室屋頂、小王子的那一朵紅玫瑰、白牆上的葉影、一束白玫瑰）＋ 捲動編排（葉影隨捲動移動、斜射的光、倒數區的紅玫瑰捲到時亮起暖光），素材見上面〈春日溫室與植物信箋的照片素材〉 | `lobby-orangerie.html` |
| night-sky | ✅ 整套插圖（現代星空：開場那張心形星圖停在 hero、寫實的月亮、三層山稜、亮燈的帳篷、坐著看星星的兩個人、細金線星座）＋ 捲動編排（三層星星視差、星圖外環跟著轉、星座一條一條連起來、望遠鏡視野的軌道、倒數的月亮越捲越圓、頁尾天快亮了） | `lobby-night.html` |
| french-manor | ✅ 南法金色的午後，山坡上的莊園：開場推開一扇灰藍的木門；hero 是莊園的露台（遠處的山谷、柏樹、石屋、一張鋪好亞麻的長桌）＋ 白邊相片裡的新人照片（後面插一枝橄欖、前面一束薰衣草）；整頁是一面灑滿樹影的灰泥牆（慢慢晃）；跟植物信一樣每一段一張新人照片（白邊、細金線，左右交錯），旁邊擺普羅旺斯的真東西（燭台與餐盤、座鐘、香草、古董鑰匙、橄欖枝、紅酒、薰衣草，去背）；亞麻色的卡片、膠囊按鈕；Playfair Display ＋ Pinyon Script；頁尾是黃昏的長禮桌，素材見上面〈南法莊園的照片素材〉 | `lobby-manor.html` |
| monet-garden | ✅ 莫內花園・流動油畫：莫內真跡的掃描（日本橋、塞納河、罌粟花田、柳樹、維特伊的花園小徑、國會大廈日落、阿讓特伊的花園），水面在 canvas 上一直流動；真的金框（照片做成九宮格）、真的亞麻畫布、錦緞壁紙的展牆、美術館說明卡、黃銅名牌、阿讓特伊的明信片；畫裡的東西跑到框外面來（大理花、哈森的蜀葵與罌粟從畫框與卡片邊一筆刷出來，蝴蝶在飛、花瓣在飄，故事展牆的角落一瓶塞尚的花） ＋ 捲動編排（hero 的池水一直流動、往下捲畫慢慢沉下去；每一幅小畫捲到時從釘子上擺進來、再一筆一筆刷上去；故事展牆的投射燈隨捲動滑過；倒數時夕陽的光越捲越暖），素材見上面〈莫內花園的素材〉 | `lobby-monet.html` |
| outdoor-party | ✅ 美式戶外婚禮派對：開場露出來的那片藍天、綠地、遠山就是 hero，草地上擺著野餐（籐籃、一瓶雛菊、琺瑯杯、一籃蘋果），幾顆漏網的霧面粉彩氣球一直往上飄；三角旗資訊卡（上緣是真的紅白格紋布、後面探出野花）、長桌派對與野花玻璃罐的拍立得、字母板的流程（旁邊老銀餐具與紅琺瑯杯）、綁著三顆粉彩氣球的「Just Married」老福特小貨車、真的戶外婚宴當故事的底、黃昏亮燈的穀倉當倒數的底、入場券、彩色園遊券 ＋ 捲動編排（草原往上退；野花從卡片後面長出來；三角旗一面一面翻下來；小貨車從右邊開進來；拍立得跟著捲動擺；倒數的串燈一顆一顆亮、穀倉越來越亮，全亮了就放煙火），素材見上面〈美式戶外派對的素材〉 | `lobby-party.html` |
| morning-window | ✅ 侘寂（Wabi-Sabi）：真的照片（窗前的一瓶鬱金香、灰泥牆、牆上窗格形狀的陽光、亞麻布、照著陽光的紗簾），顏色都是褪過的大地色 ＋ 「我們的故事」是一本攤開的筆記本，接著一張早餐桌巾：去背的可頌／一枝乾燥的玫瑰／素色抱枕／一盆室內植物（這一帶不放新人照片，免得跟下一區「相遇之間」重複）＋ 區塊標題上是去背的小物（乾燥的玫瑰、白色花瓶、素色抱枕、攤開的書、一枝粉色鬱金香，不放在框裡）＋ 新人照片 1 處（倒數旁）＋ 捲動編排（小物一樣樣落到桌上、窗光滑過桌面、倒數時紗簾越捲越暖），素材見上面〈晨光房間的照片素材〉 | `lobby-window.html` |
| white-church | ✅ 神聖、純淨、通透：開場在午夜的教堂點亮三根真的蠟燭 → 燭火熄掉、天亮 → 大廳是同一座純白的哥德式教堂，新人的封面照放進一扇尖拱窗框，站在走道盡頭；側窗的光束、光裡飄的微塵、彩繪玻璃落在長椅上的幾彩光暈；整頁從頭到尾同一片有抹刀痕與細顆粒的乳白灰泥牆（中間不穿插別的背景照片），偶爾有窗外的光打進來（窗格形狀的光斑、斜斜的光束，牆上橄欖枝的影子跟著變清楚），最底下回到同一座教堂、看見一排一排的長椅；兩旁被風吹動的白紗、鏡頭前失焦的橄欖枝；霧面香檳金的細線（窗框、卡片內框、標題下的橄欖葉分隔、卡片角落的尤加利與橄欖線描）；鮮花：窗框左下腳邊一大簇、右上肩膀一小簇（洋牡丹、洋桔梗、白玫瑰、滿天星、尤加利）；往下捲看到的都是小雛菊與淡粉波斯菊（區塊標題上一束一束，出席回覆是一大團白色滿天星；倒數卡角上一朵），一路飄著雛菊瓣、淡粉波斯菊瓣與一整朵小雛菊；玻璃感：照片壓在厚玻璃裡（反光隨捲動滑過）、毛玻璃的卡；婚禮資訊的標題是一對去背的戒指；新人照片共 7 處，素材見上面〈白色教堂的素材〉 | `lobby-chapel.html` |

只有 Night Sky 的大廳是深色的，子頁暫時還是淺色版（見 common.css）。
每個版型各有一頁示範（`preview/botanical-letter.html`、`preview/secret-garden.html`、`preview/spring-orangerie.html`、`preview/night-sky.html`、`preview/french-manor.html`、`preview/monet-garden.html`、`preview/outdoor-party.html`、`preview/morning-window.html`、`preview/white-church.html`）。右下角都可以切換開場。

`preview/` 底下 tapestry、botanical-letter、secret-garden、spring-orangerie、night-sky、french-manor、monet-garden、outdoor-party、morning-window、white-church 這幾頁是 `npm run build-previews` 從
`public/lobby-*.html` 產出來的，改了大廳骨架記得重跑。

### 版型展示頁（`/samples`）

給還在挑版型的客人看的公開頁面，用 LINE 傳 `https://<網域>/samples/` 就能開：

- **總覽** `/samples/`：每一段只回答新人的一個疑慮，由上到下是
  首屏（「從這些風格，找到最像你們的婚禮。」、品牌句「好看之餘，也讓每一個來的人，都覺得自己被在乎。」、三支手機播完整方案版型的開場、「你可能想問」的對話框：三個連到 01／02／03，最後一個「LINE 真人聊聊」）
  → 01 網站版型（`#templates`）→ 02 賓客名單（`#admin`：出席表單 → 出席統計 → 排桌，三支**可以操作**的後台手機）
  → 03 賓客怎麼玩（`#play`：給你的信、抽小卡、祝福牆、隨堂考、時光展、找座位的小卡片，每張都連到白色教堂的示範網站）
  → 04 手機隨時都能改（`#easy`：自訂內容、自訂顯示、收禮小幫手三支可以操作的手機）
  → 05 方案（`#plans`：方案表、買了以後的協助）→ 開站流程（「查看方案並開始製作」）→ 常見問題。
  兩個方案叫「經典方案」「完整方案」（英文 CLASSIC／PREMIUM）；只有完整方案才有的功能，標題後面接一個灰色的「完整版」小標籤（兩個方案都有的不標）。
  功能名稱統一成：出席回覆、找座位、祝福牆、抽小卡（卡片叫婚禮小卡）、時光展（大廳那一段文字才叫我們的故事）、新人隨堂考、給你的信、排桌管理、收禮小幫手
  （總覽頁、賓客那一側與後台都用這一套）；
  可以操作的按鈕（或手機）正上方有一行手寫的「動手操作看看」（辰宇落雁體 Thin；「等待開席」小卡片最上面那一句寫給新人的話也用它，只切這兩處用到的字，見下面〈總覽頁的中文字〉）。
  後台示範全是假資料、不連任何帳號，互動在 `public/samples/demos.js`。
  手機版底部另有固定的「LINE 詢問」。整頁用白色教堂的灰泥牆、兩旁被風吹動的白紗、牆上偶爾清楚起來的橄欖枝影子、
  分隔線與毛玻璃卡，按鈕是白色教堂的深色按鈕；減少動態時白紗與影子都不動。
  每個版型一張卡片 —— 完整方案的版型是開場的循環影片、經典方案的是首屏縮圖（開場太短，按預覽再看）、一句氣質、「X 人喜歡這個版型」、色票、右上角一顆愛心，
  以及三顆按鈕：**預覽**、**看完整範例 ↗**（另開分頁）、**♡ 我想用這款 ↗**（開 LINE、預填「我想詢問『版型名』版型」）。
  **預覽**在同一頁打開：白色手機外框（9:16）裡是真的示範網站在演開場（預覽不放背景音樂），演完蓋上一層遮罩，
  上面是「看完整範例 ↗」「開始製作 ↗」（和我想用這款同一個 LINE 連結）與「再看一次開場」；
  旁邊（手機上是下面）是這一款的介紹、同樣兩顆按鈕，以及一張分段切換的說明卡：
  網站內容（標籤）／包含項目（你們的故事、相片集、即時的資訊更新、背景音樂）／合作方式（一次付清、真人設計師、照自己的步調）。
  方案比較的功能名稱（多場活動連動、時光展・祝福牆・抽小卡、找座位、排桌管理、收禮小幫手、新人隨堂考、給你的信）
  點了會跳出說明與示意圖；示意圖的內容放在 `scripts/sample-index.html` 的 `<template id="fx-…">`。
- **示範站台** `/samples/{版型}/`（例如 `/samples/white-church/`）：**正式網站同一套頁面**，
  大廳、出席回覆（`/samples/{版型}/invitation`）、祝福牆、抽小卡、時光展、隨堂考、找座位、給你的信都點得進去、填得了。
  左下角的示範列有「← 版型總覽」，大廳另外有「重播開場動畫」；開場不給客人挑，每個版型照它自己的預設開場演。
  示範列、預覽模式、PostHog 都在 `public/samples/demo-extras.js`，只有示範模式才載入，正式網站一個位元組都不會抓。
  Classic 示範的是香檳金（其他三種配色的網址 `/samples/classic-blush/` 這些仍然打得開，但沒有入口）。
  新人後台不開放，集氣送祝福還沒開賣所以不放。

**示範模式怎麼運作**（`js/site-context.js` 的 `DEMO`）：網址是 `/samples/{版型}/…` 時——

- **不連 Firebase**：`window.fb` 換成 `js/demo-firebase.js`，函式簽名跟 Firebase 一樣，所以各頁程式一行都不用改。
  資料只在這個分頁的記憶體裡：賓客送出的出席回覆、祝福、作答**不會寫進正式資料庫**，重新整理就回到示範資料的原樣。
- **一律是沒登入的訪客**：每次載入都清掉這個示範站台存在瀏覽器裡的名字與收藏；問名字的卡片上不出現「使用 Google 登入」。
  要署名的動作（寫祝福）照樣會問名字，那是正式網站的訪客本來就會看到的樣子。
- **站台資料**是 `public/samples/sample-site.js`：站台文件、素材清單、祝福牆／桌次／給你的信的示範內容。
  新人是虛構的（Ethan & Claire、2027.05.22、星光花園酒店），這是公開連結，**不要換成任何一位客人的資料**。
  想讓客人試查桌次，可以輸入「王小安」；給你的信輸入「小安」會拆到專屬的那一封，其他名字拿到通用信。
- **網址**由 `firebase.json` 的 `/samples/*/{頁面}` 改寫到各頁的 HTML，其餘 `/samples/**` 都到 `index.html`；
  總覽、照片、縮圖是真的檔案，優先於改寫規則。部署前跑過 `build-sample-shield` 的話，
  `/samples/{版型}/` 也有實體檔案（保護過的副本，見下面），一樣優先於改寫規則。

**預覽模式**（`?preview=1`，給總覽頁的「預覽」popup 用）：只有網址帶 `?preview=1`、是大廳、**而且被同網域的 `/samples/` 用 iframe 嵌著**時才生效，
直接開網址加參數沒有任何作用。生效時跳過「在進場前，先報上名來」、開場每次從頭演（要動手的開場自動按下去）、
畫面停在第一屏不能捲、連結不跟、示範列與音樂鈕不出現、不載入 PostHog；開場演完用 `postMessage`（只送給同網域）通知外層，
外層也會檢查 `origin` 與來源 iframe，才顯示「關閉／查看完整示範網站」。

**LINE 與 PostHog 的設定**都在 `public/samples/config.js`：
`LINE_URL`（一般的 LINE 按鈕）、`LINE_OA_ID`（`@381tboky`，「我想用這款」與預覽裡的「開始製作」用 `line.me/R/oaMessage/` 預填訊息，ID 與訊息都用 `encodeURIComponent`）、
`POSTHOG_KEY`、`POSTHOG_HOST`（**兩個都填了才會載入 PostHog**，空字串就完全不載入）。
PostHog 只在總覽頁與示範模式載入（autocapture、heatmaps 開著），預覽 iframe 裡不載入，不會重複算 pageview。自訂事件：

| 事件 | 屬性 | 在哪裡觸發 |
|---|---|---|
| `template_preview_open` | `template` | 總覽頁按卡片的「預覽」（`samples.js` 的 `openPreview`） |
| `template_preview_complete` | `template` | 預覽裡的開場演完，收到示範網站的 `postMessage` |
| `template_demo_open` | `template`, `position`（`card`／`popup`） | 卡片與預覽裡的「看完整範例」 |
| `line_click` | `position`（`hero`／`template_card`／`preview`／`flow`／`sticky`）、`template`（卡片與預覽裡才有） | 任何 `a[data-line]`，以及預覽裡的「開始製作」 |
| `feature_info_open` | `feature` | 方案比較點開功能說明 |
| `ask_click` | `ask`（`design`／`admin`／`play`） | 首屏「你可能想問」的對話框 |
| `play_demo_open` | `game`（`seating`／`letter`／`quiz`／`draw`／`wall`／`exhibition`） | 「看看賓客怎麼玩」連到示範網站 |
| `play_more_open` | `game`（同上） | 「等待開席」小卡片點開隱藏的說明（閃爍光點蓋著的那段；看過的記在 localStorage，下次直接顯示） |
| `demo_try` | `demo`（`form`／`stats`／`seat`／`content`／`pages`／`butler`） | 第一次操作某一支後台示範 |

漏斗：`$pageview`（`/samples/`）→ `template_preview_open` → `template_demo_open` → `line_click`。
另外還有 `template_like`（`template`、`source`：`heart`／`want`／`start`），是這個瀏覽器第一次喜歡這一款的時候。

**「X 人喜歡這個版型」**：卡片右上的愛心、「我想用這款」、預覽裡的「開始製作」都算一次，
同一個瀏覽器、同一款只算一次（記在瀏覽器的 localStorage）。數字存在 Firestore 的 `sampleLikes/{版型}`（`{ count }`），
規則只准沒登入的人每次 +1、不能刪、不能多帶欄位（見〈安全性設計〉）。總覽頁用 Firestore 的 REST API 讀寫，不載入 Firebase SDK。
沒登入就能按，有心人寫程式還是灌得了票 —— 這個數字是氣氛，不是可以對帳的資料。
本機 `npm run samples` 只開 Hosting 模擬器，讀不到數字，那一行就不顯示（愛心照樣按得下去）；
要在本機試，改開 `npx firebase emulators:start --only hosting,firestore`（需要 Java）。
想歸零某一款，到 Firebase Console 刪掉 `sampleLikes` 裡那一份文件。

**示範網站的保護**（`scripts/build-sample-shield.js`，`firebase.json` 的 predeploy 會跑）：
前端程式碼只要瀏覽器執行得了就一定看得到，這裡做的是提高抄的成本。示範網站用的是正式網站同一套檔案，
直接壓縮那一套會連正式網站一起改到，所以另外產一份副本到 `public/samples/_r/`（不進版控）：
JS 用 terser 壓縮與混淆變數名，開場（`js/openers/`）與 `lobby-motion.js` 再用 javascript-obfuscator 輕度混淆
（只做字串陣列與改名，不做控制流程攤平 —— 量過開場的幀率，和原始檔在誤差範圍內）；CSS、HTML 壓縮並拿掉註解；
`public/img/` 的圖檔全部改成雜湊檔名；不輸出 source map。執行期組出來的路徑（開場的圖檔、版面 CSS）用路徑的雜湊查表換成新檔名。
開場的寫法改了、副本改不到的時候，這支會直接報錯，不會默默壞掉。
不擋右鍵、不偵測開發者工具、不擋選取 —— 那些對同行沒用，只會讓長輩和讀螢幕軟體不好用。

**照片**：Unsplash 上 [Vino Li](https://unsplash.com/@vinomamba24) 拍的同一對新人，
[Unsplash License](https://unsplash.com/license)（可商用、可修改、不必標示；總覽頁尾仍有標示）。

| 檔案 | 照片 |
|---|---|
| `photos/cover.webp` | [dSe8sD9Y8vk](https://unsplash.com/photos/dSe8sD9Y8vk) |
| `photos/01.webp`～`06.webp` | [KiKn-FCXu_o](https://unsplash.com/photos/KiKn-FCXu_o)、[PkWk1kMiTPo](https://unsplash.com/photos/PkWk1kMiTPo)、[cnO9IQzhUbI](https://unsplash.com/photos/cnO9IQzhUbI)、[752QZG5n-PQ](https://unsplash.com/photos/752QZG5n-PQ)、[_m2w7OBAnsc](https://unsplash.com/photos/_m2w7OBAnsc)、[J4JjsFJKhpI](https://unsplash.com/photos/J4JjsFJKhpI) |

**本機預覽**：`npm run samples`（第一次先 `npm install`），瀏覽器開 `http://localhost:5000/samples/`，
看完在終端機按 Ctrl+C 關掉。
直接雙擊 HTML 檔、或用 VS Code 的 Live Server 都打不開：圖片與連結的路徑是從網站根目錄開始的，
點進版型也要靠 `firebase.json` 的改寫規則，這兩件事只有 Firebase 的本機伺服器做得到。

**改了什麼要重跑什麼**

| 改了 | 重跑 |
|---|---|
| 卡片文案 `scripts/sample-catalog.js`、總覽模板 `scripts/sample-index.html` | `npm run build-samples` |
| 大廳的長相（CSS、照片、開場、骨架）——縮圖要跟著換 | `npm run build-sample-thumbs`（截圖後會自己再跑一次 build-samples） |
| 開場的長相——卡片上的循環影片要跟著換 | `npm run build-sample-videos`（用預覽模式錄、ffmpeg 轉 WebM＋MP4，每支 300KB 以內，印出大小表，最後會自己再跑一次 build-samples；需要 ffmpeg） |
| 方案說明裡「給你的信」的截圖（示範網站的信改了） | `npm run build-sample-features`（截白色教堂示範網站拆開的信，存到 `public/samples/features/letter.jpg`；其他功能說明都是 `scripts/sample-index.html` 裡用 HTML 畫的示意，不用重跑） |
| 新增一個版型 | 先在 `scripts/sample-catalog.js` 補一筆（沒補 build 會直接報錯），再跑 `npm run build-sample-thumbs` 與 `npm run build-sample-videos` |
| 總覽頁的中文字（任何文案改動之後） | `npm run build-samples` 之後再跑 `python3 scripts/build-sample-font.py <源樣明體 otf 資料夾> [ChenYuluoyan-2.0-Thin.ttf]`：總覽頁的中文是源樣明體，只切了頁面用到的字（`public/samples/fonts/`）；漏跑的話新字會退回思源宋體。第二個參數順便切手寫字 `hand.woff2`（辰宇落雁體，只有「動手操作看看」與小卡片最上面那一句，改了這兩處的字才需要） |

示範站台本身不用重產：它就是正式的頁面，改了就生效（保護過的副本由 predeploy 在部署前重產）。
總覽、縮圖與循環影片是產出的檔案，要 commit，`firebase deploy` 不會幫你產。

> **莫內花園的畫怎麼來的**：`js/openers/painting.js` 同時是開場與一具「油畫繪製器」（`window.MonetPaint`）。
> 大廳與開場掛的都是莫內真跡的掃描（見上面〈莫內花園的素材〉），掛在 `<canvas data-monet="場景">` 上；
> 「流動」是把畫切成橫帶、依高度左右錯開（水面錯得多、樹叢錯得少），看不到的畫不動，減少動態時完全不動。
> 圖載不到的時候，同一個場景會退回程式畫的那一幅（先用色塊打底稿，再取色疊幾萬筆短筆觸，固定種子）。
> 因為大廳的畫要靠這一支，這個版型的 `lobbyJs` 也掛了 painting.js —— 換成別種開場，大廳的畫照樣在。
>
> **派對的氣球**：開場的氣球是一顆一顆的（AI 生成的霧面乳膠氣球，粉彩各一張、外框一模一樣），`js/openers/balloons.js` 依當下的視窗大小排成遠、中、近三層，每一顆各自的放開時間、速度與飄的方向都不一樣
> （遠的小、淡，近的大、有一點景深的糊），亂數有固定種子，每一次打開都是同一批。

---

## 資料模型

```
sites/{siteId}
  slug, ownerEmail, status(draft|published|archived)
  groomName, brideName
  groomNameEn, brideNameEn  # 選填，英文名；只有 hero 用得到，兩個都填才生效
                            # 沒填就退回中文名，新人後台改不動（見 create-site.js）
  coupleTitle           # 選填，大廳資訊卡上的稱呼（≤20 字），留白就用兩人的名字
  groomHost, brideHost  # 選填，男方／女方主婚人（各 ≤40 字，稱謂由新人自己寫）
                        # 大廳資訊卡「主婚人」那一列；兩邊都沒填就不出現
  eventDate(timestamp), eventEndDate(timestamp|null)
  timezone(IANA，預設 Asia/Taipei)
  venueName, venueAddress, venueMapUrl
  transportPublic, transportParking   # 交通資訊，留白則大廳不出現這一塊
  themeColor(hex), coverImageUrl, story
  photos(string[]), hashtags(string[])
  entryLoginEnabled(bool) # 大廳入場登入的總開關，新人改不動；**沒這個欄位＝關**
                          # 關（預設）：一進來就是大廳，要署名的動作才當場問名字
                          # true    ：回到「先填名字才進得去」的入場畫面
  guestTagsEnabled(bool)  # 賓客標籤的總開關，新人改不動；沒有這個欄位＝關
  guestTags(map[])        # 標籤庫 { id, name, onForm }，新人自己維護
  dressCode, giftNote
  schedule(map[])       # 當日流程，每筆 { time, title, desc? }
  rsvpDeadline(timestamp), rsvpEnabled(bool)
  seatingSearchEnabled(bool)   # 桌次頁的搜尋開關，沒這個欄位視為 true
  seatingFeatureEnabled(bool)  # 桌次功能的總開關，沒這個欄位視為 true；
                               # false 時大廳不出現「找我的座位」、導覽列也沒有找座位
  rsvpAskCard / rsvpAskGift / rsvpAskMessage(bool)   # 出席回覆要問哪些題目
  rsvpMailEnabled(bool)         # 要不要提供「郵寄」（喜帖怎麼給、喜餅怎麼領）
  rsvpPaperCardEnabled(bool)    # 喜帖要不要有「需要紙本喜帖」這個選項
  rsvpDigitalCardEnabled(bool)  # 喜帖要不要有「需要電子喜帖」這個選項
  rsvpGiftRelations(string[])   # 喜餅開放給哪幾種關係（groom/bride/both/other）；
                               # 例外：沒設定過＝女方親友＋雙方親友
  rsvpContactMethods(string[])  # 要問哪幾種聯絡方式（phone/line/email）
  rsvpShowGallery(bool)         # 首頁要不要放「Moments 相遇之間」
  rsvpShowStory(bool)           # 舊欄位，前端已不再讀
                               # 以上沒設定過一律視為「開著」，舊站台不受影響
  pages(map)            # 每個頁面開關，如 { wall:true, cake:false, … }
                        # 另外含一個沒有網址的後台功能開關 seatingPlan（排桌管理）
                        # ★ 這一份是「我們開了哪幾頁」，新人改不動
  pagePublish(map)      # 「這一頁現在公開了沒」——**新人自己**在後台首頁的
                        # 「頁面設定」開關／排程：key → { on(bool), at(number|null) }
                        # 沒有這個欄位、或某一頁沒有那一筆＝公開；
                        # on:false ＋ at（epoch ms）＝時間到了自動公開
  ownerEmails(string[]) # 新人的 Google 信箱；決定誰進得了後台（RSVP 與悄悄話都靠它）
  createdAt, updatedAt

  # ↓ 各功能的資料都掛在這組新人底下，站台之間完全看不到彼此
  rsvps/{autoId}       name, attending(bool), tentative(bool), guestCount(1–10),
                       relation('groom'|'bride'|'both'|'other'),
                       contactPhone, contactLine, contactEmail,   # 至少填一種
                       mealMeat(0–10), mealVeg(0–10),   # 相加＝guestCount
                       childSeat(0–10), dietaryNote,
                       cardType('paper'|'digital'|'none'),
                       cardDelivery('pickup'|'mail'), cardZip, cardAddress,
                       cardEmail,                                  # 電子喜帖寄到哪
                       giftDelivery('pickup'|'mail'), giftZip, giftAddress,
                       message, note, icon, createdAt,
                       tag                    # 賓客自己選的標籤（單選、選填）
                       # 只有新人讀得到；後台可看可匯出，但不能改不能刪
                       # 核心欄位以外全是選填，舊版表單送出的回覆仍然收得下
  wishes/{autoId}      name, icon, text, time          # 祝福牆
  letters/{autoId}     name, icon, text, time          # 悄悄話（後台的悄悄話分頁）
  cakes/{autoId}       name, icon, cake, emoji, img, time
  quizVotes/{autoId}   picks(map 題目id→選項索引[]), score, total, time
                       # 隨堂考的作答；key 用題目 id，新人調順序也不會對錯題
  collected/{autoId}   uid, userName, art, name, rarity, desc, cardId, time
                       # cardId：後台上傳的卡圖太長塞不進 art，改記 id
  meta/hearts          count                           # 愛心計數器
  meta/letterCount     count                           # 公開的信件數量

  # ↓ 這九個集合由新人在 /w/{slug}/admin 自己維護（規則只認 ownerEmails 名單）
  rsvpTags/{回覆 id}     tags(string[]), updatedAt   # 新人幫賓客掛的標籤
                                                     # 只有新人讀得到；文件 id ＝ 那筆回覆的 id
  seatingPlan/draft      tables(map[] ≤60)     # 桌位 { id, no, name, cap, type, order }
                         guests(map[] ≤600)    # 排桌時補的欄位（編號、類別、人數…）
                         assign(map ≤600)      # 賓客 id → 桌位 id ＝ 排桌關係
                         savedAt, syncedAt     # 兩個時間相比＝同步狀態
                         # 排桌管理的草稿，只有新人讀得到（上面有姓名與備註）。
                         # 按「同步」才會整份寫進下面的 seating
  seating/{autoId}       name, table, note, time       # 桌次名單（賓客查得到的那一份）
  seatingImages/{autoId} img(data URL), title, order, time   # 桌次圖
  blessings/{autoId}     terms[], title, body, sign, isDefault, time  # 新人寫的「給你的信」
  explore/{autoId}       title, sub, kind(link|popup), url, body, order, time
  cards/{autoId}         img(data URL), name, rarity(SSR|SR|R|N), desc, order, time
                                                       # 婚禮小卡卡池（抽小卡頁）
  exhibits/{autoId}      kind(photo|act), img(data URL), title, sub,
                         desc, year, act, order, time  # 時光展的故事與章節
  quiz/{autoId}          type(single|multi), q, opts[4], answer[],
                         order, time                   # 隨堂考的題目（最多 50 題）

slugs/{slug}                # 文件 ID 就是 slug 本身
  siteId, createdAt

short/{code}                # 6 碼短連結
  target, createdAt, hits
```

**為什麼要有 `slugs` 集合**：Firestore 沒有「欄位唯一性」約束，
用 slug 當文件 ID 的獨立集合，才能靠 transaction 保證不撞名。

**關於 `timezone`**：婚禮時間一律以**婚禮當地時區**顯示。
若不存這個欄位，海外賓客打開邀請函會看到自己時區換算後的時間（例如台灣的
12:00 婚宴，日本賓客會看到 13:00）。

**關於 `schedule`**：大廳的當日流程時間軸，長這樣：

```json
[
  { "time": "11:30", "title": "入場迎賓", "desc": "簽到、拍照" },
  { "time": "12:00", "title": "婚宴開始" },
  { "time": "14:30", "title": "送客" }
]
```

`desc` 選填，沒有就不顯示那一行；陣列順序即顯示順序，不會依 `time` 重排；
整個欄位沒填就顯示「流程稍後公布，敬請期待」。

這個欄位**沒有對應的 CLI 參數**（`create-site.js` 不會寫入），
但新人可以在後台「大廳內容」分頁自己編（見下面的〈新人後台〉）。
`coupleTitle`、`groomHost`、`brideHost`、`dressCode`、`giftNote`、`venueName`、`venueAddress`、
`transportPublic`、`transportParking`、`story`、`hashtags` 也一樣 ——
`create-site.js` 的參數只在建站當下有效，之後要改文案就進後台。
改完重新整理網頁就生效，不需要重新 deploy，也不用進 Firebase Console。

---

## 前置作業（只需做一次）

1. 到 [Firebase Console](https://console.firebase.google.com) 建立專案
   （目前使用 `wedding-22b94`，已寫在 `.firebaserc`）。
2. 左側啟用 **Firestore Database**（正式模式）與 **Hosting**。
3. 產生管理端金鑰：專案設定 → 服務帳戶 → 產生新的私密金鑰，下載 JSON。
4. 安裝相依套件：

   ```bash
   npm install
   ```

5. 設定金鑰路徑（每次開新終端機都要，或寫進 `~/.zshrc`）：

   ```bash
   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
   ```

   > ⚠️ 這個 JSON 有完整資料庫權限，**絕對不要 commit 進 git**。

---

## 部署

> ### ⚠️ 合併到 main 不會更新網站
> Git 的 merge 只是把程式碼合進分支，**網站不會自己更新**。
> 每次改完都要重新部署，順序是：
>
> ```
> merge → git pull → npx firebase deploy
> ```
>
> 只改 Firestore 裡的資料（例如 `status`、`pages`）則**不需要**部署，
> 重整網頁就生效。

> 改過 `public/*.html`、換過照片、或新增站台之後，
> deploy 之前要先重跑 **`npm run build-og`**（見〈社群分享縮圖〉），
> 否則分享出去的縮圖與標題會停在舊的那一版。

> **搜尋引擎**：全站送 `X-Robots-Tag: noindex`，唯一的例外是版型總覽 `/samples/`（`firebase.json` 的 headers 用正規表示式排除它）；
> `public/robots.txt` 擋 GPTBot、ClaudeBot、CCBot、Google-Extended 這些 AI 爬蟲，一般搜尋引擎照常。
> 每一頁的 `<head>` 都有版權宣告與 `tdm-reservation`，Hosting 也送 `tdm-reservation: 1` 標頭。

```bash
# 部署安全規則（改完 firestore.rules 一定要跑）
npx firebase deploy --only firestore:rules

# 部署網站
npx firebase deploy --only hosting

# 兩個一起
npx firebase deploy
```

---

## 新增一組客戶

```bash
node scripts/create-site.js \
  --slug chen-lin-0315 \
  --groom 陳彥廷 \
  --bride 林佳蓉 \
  --date 2026-03-15
```

成功會印出：

```
✅ 站台建立成功！
   siteId : gSUcido0TA8v4tlNhYbN
   slug   : chen-lin-0315
   網址   : https://minato-studio-wedding.web.app/w/chen-lin-0315/
   已開頁面 : 首頁（固定）、rsvp、wall
```

### 完整參數

| 參數 | 必填 | 說明 |
|---|---|---|
| `--slug` | ✅ | 網址代稱，小寫英數與連字號，3–40 字，全域唯一 |
| `--groom` | ✅ | 新郎姓名 |
| `--bride` | ✅ | 新娘姓名 |
| `--groom-en` | | 新郎英文名；korean／tapestry／場景版型的 hero 會改用它 |
| `--bride-en` | | 新娘英文名；**兩個都填才生效**，只填一邊 hero 整行維持中文 |
| `--date` | ✅ | 婚禮日期 `YYYY-MM-DD` |
| `--time` | | 婚禮時間 `HH:mm`，預設 `12:00` |
| `--timezone` | | 婚禮所在時區（IANA），預設 `Asia/Taipei` |
| `--venue` | | 場地名稱 |
| `--address` | | 場地地址 |
| `--map-url` | | 自訂 Google Maps 連結；留空會自動用地址搜尋 |
| `--theme-color` | | 主題色 hex，預設 `#3D9AD1` |
| `--cover` | | 封面圖片網址 |
| `--story` | | 兩人的故事，支援換行 |
| `--photo` | | 照片牆圖片；**可重複給多次**，順序即顯示順序 |
| `--hashtag` | | 婚禮 hashtag；**可重複給多次**，沒寫 `#` 會自動補 |
| `--dress-code` | | 服裝建議 |
| `--gift-note` | | 禮金說明 |
| `--end-time` | | 婚宴結束時間 `HH:mm`（加入行事曆用），預設開始後 3 小時 |
| `--owner-email` | | 新人的 Google 信箱，**新人後台要靠它登入**；可重複給多次 |
| `--status` | | `draft`／`published`／`archived`；A／B 方案預設 `published`，未選方案預設 `draft` |
| `--rsvp-deadline` | | RSVP 截止日 `YYYY-MM-DD`，預設同婚禮日期 |
| `--rsvp-enabled` | | `true`／`false`，預設 `true` |
| `--rsvp-return-home` | | 送出回覆後是否顯示「回婚禮大廳」按鈕，`on`／`off`，預設 `on` |
| `--plan` | | 建站方案 `A`／`B`；方案頁面可用 `--pages` 覆寫 |
| `--pages` | | 逗號分隔，直接指定要開哪些頁。不給則預設 `rsvp,wall` |
| `--enable` | | 在預設之外加開某頁；**可重複給多次** |
| `--disable` | | 關掉某頁；**可重複給多次** |

方案內容：

| 方案 | 開啟頁面／後台功能 | 額外開關 | 建站狀態 |
|---|---|---|---|
| A | `rsvp`、`wall`、`draw`、`exhibition`、`seating` | 賓客標籤關、多活動關 | `published` |
| B | A 方案＋`letter`、`quiz`、`butler`、`seatingPlan` | 賓客標籤開、多活動開 | `published` |

```bash
# 選擇 A 或 B；--pages 可以覆寫該方案的頁面清單
node scripts/create-site.js --plan A ...
node scripts/create-site.js --plan B ...
```

方案 A／B 建站時狀態預設為 `published`；可用 `--status` 明確覆寫。未指定 `--plan` 時，
維持原本的預設頁面設定與 `draft` 狀態。

### 頁面開關

可開關的頁面：`rsvp` `wall` `cake` `draw` `exhibition` `quiz`
`seating` `letter`
（大廳 `lobby` 與新人後台 `admin` 一定存在，不能關）。

同一組開關裡還有一個**沒有網址的後台功能**：

| 代號 | 是什麼 | 預設 |
|---|---|---|
| `seatingPlan` | 新人後台的「排桌管理」分頁（見下面的說明） | ✅ 開 |
| `butler` | 新人後台的「收禮小幫手」分頁 ＋ 獨立網址 `/butler`（見下面的說明） | 🔒 關（可加購） |

它們都不是站台的一頁，不會出現在導覽列。`butler` 有自己的網址，
但那個網址和 slug 無關，所以對 `pages` 來說一樣只是
「後台要不要長出那個分頁」＋「規則放不放行收禮紀錄的寫入」。

#### 新人自己也能收起某一頁（後台的「頁面設定」分頁）

`pages` 是**我們**開了哪幾頁（他買了什麼），新人改不動。
但「買了」不等於「現在就要讓賓客看到」—— 時光展的照片還沒挑完、
隨堂考想留到婚宴當天才開。所以新人在後台側欄最下面的
「**頁面設定**」有自己的一層開關：一列一頁、一顆 toggle，
旁邊還可以排一個時間讓它自己開（存在 `sites.pagePublish`）。

| | `pages` | `pagePublish` |
|---|---|---|
| 誰改得動 | 只有我們（`set-pages`／Console） | 新人自己 |
| 規則讀不讀 | 讀（決定寫入放不放行） | **不讀**，只影響賓客看不看得到入口 |
| 沒設定時 | 全開 | 公開 |
| 後台 | 沒開的分頁掛鎖頭 | 收起來的頁面照樣編輯得動 |

所以我們這一側完全不用管它：新人把某一頁收起來時，
`pages` 沒有被動到，`set-pages` 印出來的也還是我們開的那一份。
桌次是唯一沿用舊欄位的（`seatingFeatureEnabled`），
後台兩個地方的開關指的是同一件事。

#### 「關」有兩種

關掉的功能在新人後台不一定是消失，要看它**開賣了沒**：

| | 新人在後台看到 | 什麼時候用 |
|---|---|---|
| **可加購**（預設） | 側欄留著、掛一顆鎖頭，點得進去看模糊的預覽與說明卡 | 功能做好了，只是這組新人還沒買 |
| **還沒開放** | 整顆收起來，完全看不到 | 功能還在做／還沒開賣 |

分界是 `scripts/site-pages.js` 的 `UNRELEASED_PAGES`
（瀏覽器那邊是 `public/js/site-context.js` 的 `UNRELEASED_FEATURES`，
兩份要一起改）：

```js
export const UNRELEASED_PAGES = [
  'cake',   // ← 集氣送祝福還沒開賣，先不要出現在任何地方
];
```

目前的分配：

| | 功能 |
|---|---|
| **預設開**（`DEFAULT_PAGES`） | `rsvp` `wall` `draw` `exhibition` `seating` `seatingPlan` |
| **可加購**（掛鎖頭） | `letter` `quiz` `butler`、以及子分頁層級的 `guestTagsEnabled` |
| **還沒開放**（收起來） | `cake`、以及子分頁層級的 `multiEventEnabled` |

`cake`（集氣送祝福）沒有後台分頁，所以「還沒開放」對它來說只差在
賓客端進不去，以及這兩支 CLI 印出來的字。

代號放進去＝還沒開放，沒放＝可加購。開賣的那天把代號刪掉就好，
**站台資料一個都不用動**。要先給某一組新人試用也不受影響 ——
`--enable` 打開之後它就是開著的，這份清單只管「沒開的時候要不要被看見」。
`npm run check-site` 與 `set-pages` 都會把兩種關法分開印出來。

```bash
# 全套都要
--pages rsvp,wall,cake,draw,exhibition,quiz,seating,letter

# 只要標準款（不給 --pages 時的預設）
# → rsvp, wall, draw, exhibition, seating, seatingPlan

# 預設之外再加抽小卡與隨堂考
--enable draw --enable quiz

# 預設裡不要祝福牆
--disable wall
```

#### 站台建好之後要改開關

用 `set-pages`，不用重新部署，存檔後重新整理網頁就生效：

```bash
# 先看目前開了哪些（不加開關參數＝純查詢）
npm run set-pages -- --slug ginny-one-20260919

# 只留抽小卡，其他全關（--pages 是整組覆蓋，沒列到的一律關掉）
npm run set-pages -- --slug ginny-one-20260919 --pages draw

# 在現有設定上加減
npm run set-pages -- --slug ginny-one-20260919 --disable quiz --enable rsvp

# 先看看會變成什麼樣，不寫入
npm run set-pages -- --slug ginny-one-20260919 --pages draw --dry-run

# 順便設定新人後台的可用帳號（整組覆蓋）
npm run set-pages -- --slug ginny-one-20260919 \
  --owner-email groom@gmail.com --owner-email bride@gmail.com

# 打開／關掉「賓客標籤」（配合排桌次的進階功能，預設是關的）
npm run set-pages -- --slug ginny-one-20260919 --guest-tags on

# 打開「排桌管理」後台（排桌會用到標籤分組，通常兩個一起開）
npm run set-pages -- --slug ginny-one-20260919 \
  --enable seatingPlan --guest-tags on

# 打開「收禮小幫手」（婚宴當天收禮金／發禮餅的獨立小工具）
npm run set-pages -- --slug ginny-one-20260919 --enable butler

# 打開／關掉「入場登入」（賓客要不要先報上名來，**預設是關的**）
npm run set-pages -- --slug ginny-one-20260919 --entry-login on

# 關掉／打開邀請函送出回覆後的「回婚禮大廳」按鈕（預設顯示）
npm run set-pages -- --slug ginny-one-20260919 --rsvp-return-home off
```

也可以直接去 Firebase Console → Firestore → 該筆 `sites` 文件 → `pages` 欄位
把對應的 boolean 改掉；`pages` 是一個 **map**，如果文件裡還沒有這個欄位，
要先「新增欄位 → 名稱 `pages` → 類型 map」再一格一格加 boolean 子欄位。
手動點很容易打錯字，建議用上面的指令。

> **舊站台沒有 `pages` 欄位＝全部頁面都開啟**（前端與安全規則都這樣處理，
> 這樣早期建立的站台才不會突然壞掉）。跑一次 `set-pages` 就會寫入明確的開關。

> **注意**：預設是 `draft`，賓客會看到 404。
> 內容確認好之後，到 Firebase Console 把 `status` 改成 `published` 才會對外公開。

---

### 入場登入

**預設是關的：賓客一點進來就是大廳。**

以前這裡有一道門：第一次打開大廳要先填名字、抽一個記號才進得去（`#gate`）。
問題是**絕大多數賓客第一件事只是想看時間、地點、找自己的桌次**，
這些事一件都不需要名字 —— 先擋一道「輸入你的名字」，
等於在人還沒決定要不要留下的時候先要他表態，
而那正是最容易直接關掉頁面的一刻。

所以問名字的時機整個往後挪：

| 時機 | 做法 |
|---|---|
| 進大廳 | 不問。直接播開場字幕 → 開幕簾 → 大廳（留過名字的賓客連字幕都跳過，他來過了） |
| 找座位、邀請函、抽小卡、隨堂考、時光展 | 不問，本來就不需要名字 |
| 寫祝福、投一封信、送甜點 | **按下送出的那一刻才問**（`common.js` 的 `askName()`），填過一次就記在 localStorage，之後不再打擾 |
| 想主動署名 | 導覽列右邊有一顆很輕的「留下名字」（`#navSignInBtn`），按了就是同一張卡片 |

#### 問名字的那張卡片長什麼樣

是一張**從畫面下方升起的 bottom sheet**（`.id-sheet`），不是蓋掉整頁的對話框。
手機貼齊螢幕底，桌機在下緣置中。三件事是刻意的：

- **看得到後面**：沒有壓黑整頁的遮罩，只在底部鋪一層很淡的漸層，
  讓卡片浮得起來而已。賓客剛剛在看的祝福牆還在原地。
- **只佔下方**：上半部的閱讀區完全不動，手機上鍵盤跳出來也不會把輸入框頂掉。
- **不鎖畫面**：外層是 `pointer-events:none`，底下照樣捲得動、點得到。
  想先滑上去確認自己在留言給誰，再回來填名字，都可以。
  不想填就按「再等等」、右上角 ✕ 或 Esc，剛剛打的字會留在原地。

卡片上有三條路：直接打名字、用 Google 帶入名字、再等等。
Google 那條用 `linkWithPopup()` **接在賓客現有的匿名帳號上**，
uid 不變，之前抽到的卡不會因為登入就消失。

#### 想要「先報上名來」的站台

有些新人就是想要一本簽到簿 —— 那就把門打開：

```bash
# 打開（回到 #gate：填名字、抽記號才進得了大廳）
npm run set-pages -- --slug ginny-one-20260919 --entry-login on

# 再關掉（預設）
npm run set-pages -- --slug ginny-one-20260919 --entry-login off
```

也可以直接去 Firebase Console → Firestore → 該筆 `sites` 文件，
把 `entryLoginEnabled`（boolean）設成 `true`。
**沒有這個欄位＝視為關著。**

打開之後：大廳出現入場畫面，填完名字才播開場字幕；
子頁（祝福牆、抽小卡…）也會把還沒報到的賓客請回大廳（`requireUser()`）。

> 這個開關和 `pages`、`guestTagsEnabled` 一樣**新人在後台改不動**
> （Security Rules 的白名單裡沒有它），要開要關都由我們下指令。

> **不要靠這道門當權限**：它只是入場儀式，資料的讀寫權限一律由
> Security Rules 決定（見〈安全性設計〉）。

---

## 新人後台：婚禮資訊、找座位、排桌管理、給你的信、卡片、婚禮小卡、時光展、隨堂考

這些內容**不走 CLI、也不用進 Firebase Console**，
新人自己在後台就能維護，改完重新整理網頁就生效（不必重新 deploy）。

```
https://{網域}/w/{slug}/admin
```

**進得去的條件**：用 **Google 帳號登入**，而且信箱要在 `sites.ownerEmails` 名單內。
還沒設定的話先跑：

```bash
npm run set-pages -- --slug ginny-one-20260919 \
  --owner-email groom@gmail.com --owner-email bride@gmail.com
```

> 側欄最上面是**首頁**（見下面〈後台首頁〉），底下十個固定分頁：
> **表單設定**、**出席回覆**、**悄悄話**、**婚禮資訊**、**桌次**、
> **給你的信**、**婚禮小卡**、**時光展**、**新人隨堂考**，
> 另外兩個要另外打開：**排桌管理**與**收禮小幫手**。
> 「表單設定」排在「出席回覆」**上面** —— 先決定要問什麼，才會有回覆可以看。
> 手機上分頁列可以左右滑（捲得動的那一側邊緣會淡掉，就是還有東西的意思）。
> 出席回覆、找座位、新人隨堂考底下還有橫向子分頁（例如出席回覆分成
> 「出席回覆總覽」「回覆資訊」）；「自訂內容」是側欄自己的一頁。
> **婚禮資訊沒有子分頁**，它是一個總覽 ＋ 六個階段（`#lobby/01`…`#lobby/06`），見下面〈婚禮資訊〉。
>
> **分頁會跟著這組新人開了哪些頁面**，而「沒開」有兩種：
>
> | | 新人在後台看到 | 用在什麼時候 |
> |---|---|---|
> | **可加購** | 留在側欄、右邊掛一顆鎖頭。點得進去，內容區蓋一張說明卡，底下是模糊的預覽 | 功能已經做好、只是這組新人還沒買 |
> | **還沒開放** | 整顆收起來，完全看不到 | 功能本身還在做／還沒開賣 |
>
> 分界是 `public/js/site-context.js` 的 `UNRELEASED_FEATURES`（`scripts/site-pages.js`
> 有同一份給 CLI 用的 `UNRELEASED_PAGES`）：**代號放進去＝還沒開放，沒放＝可加購**。
> 那是「這個功能開賣了沒」的事實，對所有站台都一樣，所以寫在程式裡，
> 不是每個站台各自的設定；開賣的那天把代號刪掉就好，站台資料一個都不用動。
> 鎖著的分頁不會辛苦上傳完才發現賓客看不到 —— 它連資料訂閱都省下來，
> Security Rules 那邊本來就不放行。
> 出席回覆與表單設定↔`rsvp`（同一個開關）、找座位↔`seating`、給你的信↔`letter`、婚禮小卡↔`draw`、
> 時光展↔`exhibition`、新人隨堂考↔`quiz`、
> 排桌管理↔`seatingPlan`、收禮小幫手↔`butler`；
> 「首頁」「婚禮資訊」與「首頁卡片」永遠都在。
> 要打開某個頁面請跑 `npm run set-pages`（見上面〈頁面開關〉）。

> 這個網址不會出現在導覽列，也沒有任何頁面連過去（`noindex`），
> 但真正的保護是 **Security Rules**：不在名單內的帳號就算打開這一頁、
> 甚至改了畫面上的 HTML，也一個字都寫不進去。

#### 在手機上用後台

後台不是「桌機版的縮小版」。新人真正在用它的時間多半是通勤、睡前躺著、
婚宴當天站在會場裡，所以這幾件事是刻意做的：

- **左上角的漢堡鈕**打開分頁抽屜，抽屜左上角有 ✕ 可以關掉，
  按手機的**返回鍵**也會關掉抽屜或彈窗，**不會**直接離開後台
  把你填到一半的表單丟掉。
- **彈窗從畫面底部升起來**，上緣有一條短短的握把，從那裡往下滑就推走了。
  「儲存」永遠黏在彈窗最下面，就算鍵盤升起來也看得到。
- **回覆名單與收禮明細在手機上是一位一張卡**，不是要左右滑三四個螢幕的表格。
  最常看的那幾個數字（幾位、葷幾素幾、兒童椅幾張）排在第二行，
  其餘收進「展開更多」。桌機維持表格（同一欄上下對得起來才比得出差異）。
- **「刪除」不會和「編輯」並排**：手機上收進每一列右邊的 **⋮**，
  排在最後、紅字，不會被拇指掃到。可以排序的清單（隨堂考題目、時光展、
  婚禮小卡、桌次圖、桌位）也在同一顆裡：上移／下移／移到最前／移到最後。
  **婚禮小卡的「重新裁切」與「刪除」只收在這一顆裡** ——
  卡片本身只有 180px 寬，兩顆文字按鈕擠在同一行很容易點錯。
- **「儲存」會浮在畫面最下面**（婚禮資訊的每一個階段、表單設定），
  有還沒存的變更時旁邊會寫「有還沒儲存的變更」，切到別的分頁也會提醒一聲。
  改到一半關掉分頁的話，下次進來會問你要不要接回上次沒存完的內容。
- **離線的時候畫面會告訴你**：頂列底下壓一條「目前離線，改動不會存進去」。
  按了儲存但網路卡住的話，按鈕會停在「儲存中…」最多 8 秒，
  然後跳出「網路好像不太穩，這一筆還沒送出去」＋一顆「重試」——
  資料仍然排在手機的佇列裡，連線回來會自己補送，不會不見。

> **iPad 橫向**也算觸控裝置：雖然螢幕跟筆電一樣寬，
> 但排桌那一頁不會給你「拖得動」的假暗示（拖曳在觸控上完全不會觸發），
> 一律走「⇄ → 選桌位」那條路。

---

### 0. 後台首頁（側欄最上面那一顆）

新人第一次登入時，看到的是十顆他沒看過的分頁名稱，沒有一句話說「先做哪一個」。
首頁補上那句話，也是**頂列「新人後台」點下去會回到的地方**（和一般網站點 logo 回首頁一樣）。

| 這一塊 | 內容 |
|---|---|
| 開場 | 網站已經做好了，接下來要放什麼內容都在這裡改。右上角兩個出口：**查看婚禮網站**（賓客現在打開連結看到的樣子）與**查看表單**（賓客要填的那一頁） |
| 給你的製作筆記 | 一張**預設收起來**的卡（`<details>`），只露出標題與副標題。展開是**建議的節奏**：拿到後台的第一週／有空的時候慢慢做／婚禮前一到兩週／婚禮前一天／結束後 —— 下面那幾步講「做什麼」，這一段講「什麼時候做」，所以擺在步驟前面：先給節奏，再給清單 |
| 開始製作 | 有順序的幾步，每一步右邊一顆直達那一頁的按鈕。**已經填好的自動打勾**（判斷是拿資料本身算的，不另外記進度 —— 換一台裝置也不會歸零），完成訊息接在標題後面省一行，沒開的功能不會出現在清單裡 |
| 還有這兩個頁面 | 兩張卡指到側欄最下面的「**頁面設定**」與「**常見問題**」—— 兩者原本是首頁最下面的兩段，現在各自是一顆分頁 |

第一步是唯一的例外：「**把後台放到手機主畫面**」不跳分頁，
就在那一列裡展開 iPhone 與 Android 的操作步驟，按「**我已經完成**」才收起來。
它問的是「這一台裝置做過了沒」，資料庫裡沒有答案，
所以打勾記在 localStorage（`HOME_PIN_KEY`，以 siteId 分隔）——
換一台手機就該再問一次，因為那台確實還沒放。

#### 側欄最下面的兩顆分頁

「頁面設定」與「常見問題」和「首頁」同一層（都不是在編輯某一塊賓客內容），
所以不進婚禮管理／婚禮內容／賓客互動任何一組，用一道淡線隔在側欄最底下。

搬出首頁的理由只有一個：**埋在「開始製作」那幾步下面的東西，要用的時候找不到**。
婚禮當天要把抽小卡打開的人，不會記得那個開關在首頁最底下；
卡住想找答案的人，也不會想到要回首頁往下捲。
首頁最後留兩張卡指過去，第一次照著走完的人才接得上下一步。

| 分頁 | 內容 |
|---|---|
| **頁面設定** | 一列一頁，右邊一顆 toggle 決定**賓客現在看不看得到**；旁邊的「排程開啟」可以設一個時間讓它自己開。右邊一支手機示意賓客現在打開首頁看到的入口（**收起來的就不會出現在上面**） |
| **常見問題** | 十四則問答，分成五類（開始使用／頁面與功能開關／照片與內容／出席回覆與名單／婚禮當天），最下面一塊是 **LINE 官方帳號** —— 這一頁回答不了的，一鍵去問人 |

官方帳號的網址全站只寫在 `public/js/admin.js` 的 `SUPPORT_LINE_URL` 一個地方
（常見問題那顆按鈕、頁面設定裡沒開通那幾列的說明，讀的都是它），
換帳號只改那一行。

#### 頁面設定怎麼運作

- **一列一頁**：祝福牆、給你的信、時光展、隨堂考、抽小卡、找座位…
  清單是從 `public/js/site-context.js` 的 `PAGES` 長出來的，
  **之後新增的頁面會自己出現在這一區**，不必回來改一份清單
- **沒開通的頁面是灰的、掛一顆鎖頭**，toggle 按不動（那是我們那一層的開關）；
  還沒對外開放的功能整列不出現
- **按不動的那一列會自己說明白**：開關旁邊有一顆**問號**——
  桌機滑過去就看得到，手機點一下 —— 展開「這個功能需要管理員才能開啟，
  請透過官方帳號聯繫」，加一顆直接連到 LINE 官方帳號的按鈕，
  外加一句「現有的資料一筆都不會動」。
  直接按那顆按不動的開關也會展開同一段（死掉的開關按下去什麼都不發生，
  新人只會以為是壞的），而且多吐一則 toast
- **收起來 ≠ 資料不見**：後台照樣編輯得動，賓客那邊只是沒有入口、
  直接打網址會被帶回首頁
- **排程沒有後端**：時間到了不會有任何程序去改資料，而是每個賓客開頁面時
  重新判斷一次「現在過了那個時間沒有」。所以新人排完就可以關掉後台
- **打開或關掉都會順手清掉排程** —— 不清的話「我明明關起來了」
  過幾小時又自己開回來
- **桌次沿用舊欄位** `seatingFeatureEnabled`：「桌次」分頁上那一顆開關
  和這裡這一列講的是同一件事，兩邊怎麼按都同步

---

### 0b. 表單設定（後台「表單設定」分頁）

決定 `/w/{slug}/invitation` 那一頁要問什麼、放什麼，
右上角的**「查看表單」**直接開賓客看到的那一頁（就是分享出去的網址）。

> 這一頁原本是「出席回覆」底下的第三顆子分頁，實測時新人找不到 ——
> 他要找的是「我的表單長什麼樣」，那不是「已經收到的回覆」的一部分。
> 現在它是側欄自己的一顆，而且排在「出席回覆」上面。
> 舊網址 `#rsvp/form` 仍然會自動帶到新的位置。

| 設定 | 內容 |
|---|---|
| 題目 | 依表單順序列出目前所有題目。喜帖發送方式／喜餅領取方式／想對新人說的話可以個別關掉；**固定題目用打勾但關不掉（disabled）的勾選框列出來**，讓新人一眼看到表單上實際會有哪些題目 |
| 要不要提供「郵寄」 | 關掉的話，喜帖的「紙本要怎麼給你？」與喜餅的領取方式各少一個**郵寄**，也就不會問地址。不寄送的新人不該讓賓客填了地址才發現沒有這回事 |
| 聯絡方式 | 電話號碼／LINE ID／Email，**可複選**；勾了幾種，賓客就要至少填其中一種 |
| 封面那一段 | 表單上面那一段會出現的內容（名字、日期與倒數、hashtag），只是列出目前填了什麼，按「去填寫婚禮資訊」跳到那一頁 |

> **那一頁只剩出席回覆**：地點、交通、Dress Code、禮金、兩人的故事與「相遇之間」
> 都只出現在首頁，出席表單不再放第二次 —— 會拿到那個連結的人是來回覆的，
> 那幾塊擺在表單前面只會把要填的東西往下推。
> 賓客送出之後，結果卡預設有「**回婚禮大廳**」與「**進入時光展**」兩個出口。
> 「回婚禮大廳」可在建站時用 `--rsvp-return-home off` 關掉，或建站後用
> `npm run set-pages -- --slug {slug} --rsvp-return-home off` 修改；舊站台未設定時維持顯示。
> 照片的開關在「婚禮資訊 → 06 你們的故事」（它現在是首頁上自己的一段，
> 見〈Moments 相遇之間〉）；照片本身放在素材資料夾（見〈素材資料夾〉），
> 後台不能自己上傳。

稱呼、出席與否、與新人的關係、出席人數、餐點分配、兒童座椅與其他備註是固定題目。

**沒設定過一律視為開著**，舊站台不會因為少了這幾個欄位就整塊消失。
關掉的題目在名單與 CSV 裡留白，已經送出的回覆不受影響；
儀表板上那一題的環狀圖也會跟著收起來（一張全是「未填」的圖沒有任何資訊）。

---

### 0c. 出席回覆（後台「出席回覆」分頁）

分成三個子分頁：**出席回覆總覽**、**回覆資訊**、**設定賓客標籤**
（最後一個只有開了標籤功能的站台才看得到）。

「出席回覆總覽」最上面是一個大數字：**總回覆人數**（收到幾份回覆），
底下那行小字補上「確定出席 N 位」與三種回覆各幾筆。
再往下是五張環狀圖，一張對應表單上的一個題目：

| 環狀圖 | 分成幾段 | 單位 |
|---|---|---|
| 出席 | 熱情出席／視情況而定／誠摯祝福但無法出席 | 回覆筆數 |
| 飲食 | 葷食／素食 | **人**（把每筆回覆的葷素分配加總） |
| 兒童座椅 | 需要／不需要（標題附上共需幾張） | 回覆筆數 |
| 喜帖 | 紙本・自行領取／紙本・郵寄／電子喜帖／不需要 | 回覆筆數 |
| 喜餅 | 現場領取／自行領取／郵寄 | 回覆筆數 |

只有「飲食」以人為單位，因為葷素是分配到每個人身上的；
其餘四題都是一筆回覆一個決定。舊資料沒填到的欄位會歸進「未填」那一段，
加起來仍然等於總回覆數，不會有人憑空消失。

圖是純 SVG 畫的（沒有引入任何圖表函式庫），手機上一行一張、
圓環與圖例左右並排，色階跟著目前的主題色走。

#### 回覆資訊

收到的回覆名單，畫成一張**表格**：一列一筆回覆，一欄一件事
（標籤、姓名、出席回應、分類、聯絡資訊、人數、葷、素、兒童椅、飲食習慣、
喜帖、喜餅、給新人的話、備註、填表時間）。同一欄從上到下對得起來，
才比得出「誰吃素、誰要寄喜餅」。欄位多到一定會橫向捲，所以**表頭固定在上面**，
捲到第 40 列還看得到自己在看哪一欄。**關掉的題目整欄不出現** ——
一整欄的「—」沒有任何資訊。

最上面是一條篩選列，出席狀態、標籤、搜尋收在同一塊裡：

| 這一排 | 做什麼 |
|---|---|
| 出席 | 全部／熱情出席／視情況而定／無法出席 |
| 標籤 | 全部標籤／各個標籤／沒有標籤，最後一顆是「**設定標籤 ↗**」，直接跳去改標籤 |
| 搜尋 | 名字、留言、備註、標籤名字都吃得到 |

右上角是**匯出 CSV**（欄位與 `npm run export-rsvps` 一致，含 BOM，
Excel 開中文不會亂碼；匯出的是「目前篩選出來的那些」，不是全部）。

#### 刪掉重複的回覆

同一個人手滑送出好幾份是很常見的事，所以每一列右邊有「**刪除**」。
回覆的**內容仍然改不動**（規則擋 update），能做的只有把整筆拿掉。

要連過兩關：第一關把那筆的狀態、人數、送出時間列出來讓你看清楚，
第二關要**打字輸入「刪除」**才按得下去。

> **編號不會重複使用。**排桌管理的自動編號（A01、B02…）是照回覆順序算的，
> 刪掉一筆本來會讓後面每個人往前挪一號 —— 但新人可能已經把 B06
> 寫在紙本名單、桌卡上了。所以刪除前會先把現在的編號**釘住**：
>
> - 原本 B01～B08，刪掉 B05 → 其他人**原地不動**（B01～B04、B06～B08）
> - 下一筆新回覆拿到 **B09**，不會把 B05 撿回去用
>
> 空號沒有成本，重號有 —— 兩個不同的人在不同時間都叫 B05，
> 紙本名單和匯出的 CSV 就對不起來了。

#### 賓客標籤（配合之後的排桌次）

給新人自己把賓客分群用的。按「加入常用標籤」可以複選帶進來：**長輩、行動不便、
孕婦、同事、大學同學、高中同學、國小同學、小孩**（已經有同名的會標「已加入」
並停用），也可以自己新增。**一位賓客可以有好幾個標籤。**

設定那一頁是**兩組 chip**：

- **賓客表單自選標籤** —— 賓客填回覆時可以自己勾的
- **後台管理標籤** —— 只有新人和工作人員看得到

一顆 chip 上就是「名稱 ＋ 共 N 位 ＋ 一支鉛筆」，點哪裡都是打開底部彈窗
（新增與編輯共用同一個）：改名、用 radio 換組、刪除。**換組就是搬一顆 chip，
不用刪掉重建**；已經有人套用時彈窗會先說一句「修改分類不會影響他們的資料」。

| 在哪裡 | 可以做什麼 |
|---|---|
| 婚禮內容 →「設定賓客標籤」 | 新增／改名／換組／刪除標籤，看每個標籤用在幾位賓客身上。這是側欄自己的一頁，沒開標籤功能的站台那一頁會掛鎖頭 |
| 賓客那一頁 | 「與新人的關係」下面多一題**單選、選填**的「更具體是哪一種？」，選項就是放在「賓客表單自選標籤」那一組的標籤 |
| 回覆資訊 | 名單多一排**標籤篩選**（含「沒有標籤」），搜尋框也吃得到標籤名字；每一筆右邊的「標籤」可以幫那位賓客加掛（可複選） |
| 匯出 CSV | 多一欄「標籤」，後台與 `npm run export-rsvps` 都有 |

賓客自己選的那一個存在回覆裡（**送出後誰都改不動**，包括新人），
新人掛上去的存在另一份 `rsvpTags`，畫面上合起來顯示。
標籤存的是代號不是名字，改名不會讓已經分好的類跑掉。

> **這個功能預設是關的**，和頁面開關 `pages` 一樣由我們決定哪一組新人要用
> （排桌次是進階功能，操作有一定複雜度）。要打開：
>
> ```bash
> npm run set-pages -- --slug ginny-one-20260919 --guest-tags on
> ```
>
> 也可以直接去 Firebase Console 把站台文件的 `guestTagsEnabled` 設成 `true`。
> 關掉的話後台不會出現標籤設定、名單不會有標籤篩選，賓客表單也不會多那一題
> （已經存下來的標籤不會被刪掉，之後再打開就都還在）。

**兩個「同上」的捷徑**：勾了 Email 當聯絡方式時，賓客選「需要電子喜帖」可以直接
勾「同上」帶入同一個信箱；喜帖選了郵寄之後，喜餅那一題也會出現「同上」帶入同一個地址。
帶進來的欄位會轉成唯讀（看得到、改不動），要改就把勾勾取消。

> **後台改不動回覆的內容。**
> 規則對 `rsvps` 開放的是 `read` 與 `delete`，`update` 仍然是 `false` ——
> 回覆是賓客送出的紀錄，不該在後台被改掉。
> 重複送出的那幾筆可以整筆刪掉（「回覆資訊」那一頁，要連按兩次確認），
> 留下來的每一筆都還是賓客當初寫的原文。

> **誰讀得到**：只有 `ownerEmails` 名單內、信箱已驗證的 Google 帳號。
> 賓客彼此看不到誰要來、留了什麼話、有什麼飲食禁忌。

---

### 0b. 悄悄話（後台「悄悄話」分頁）

賓客在**祝福牆**點「寫悄悄話」投進來的悄悄話，全部列在這裡：
一封一段，看得到記號、名字、時間與內容，新的排在最前面。
清單上方會標目前有幾封，名字或內容都可以搜尋，
也可以**匯出 CSV**（匯出的是目前搜尋出來的那些）。

> 這一份原本是獨立的 `/w/{slug}/inbox` 頁面，
> 門檻同樣是新人的 Google 登入 —— 等於同一個帳號要在兩個地方各登入一次，
> 所以整個併進後台。舊網址（含書籤）會自動導到 `/w/{slug}/admin`。

> **後台只能看與匯出，不能修改。**
> 規則對 `letters` 只開 `read`（限 `ownerEmails`）與 `create`（賓客投信），
> `update`／`delete` 都是 `false`。

---

### 1. 找座位（`/w/{slug}/seating`）

婚禮當天賓客輸入名字就知道自己坐哪一桌，下面再附上桌次圖。
**只顯示自己的桌號** —— 名單是新人整理的資料，
查自己的位子不必連帶看到同桌其他人的名字。

**整個功能要不要開**（後台「桌次 → 桌次圖」最上面那一顆，
也在**後台的「頁面設定」分頁**列了一列，兩邊是同一顆開關）：
關掉時大廳不出現「找我的座位」、導覽列也沒有找座位。
在「頁面設定」那一列還可以**排一個時間**讓它婚禮當天自己開。

**搜尋要不要開**（後台「桌次」分頁 →「桌次搜尋及名單」子分頁最上面）
預設是開著的。關掉之後，賓客那一頁**只會出現你上傳的桌次圖**，沒有輸入名字的欄位 ——
名單還沒整理好、或本來就打算讓大家自己看圖找位子時很適合。
關掉時名單還留著（也還能繼續匯入），之後再打開就會生效。
搜尋關著、圖也還沒上傳的話，賓客會看到一句「座位表還沒公布」而不是一片空白。

**上傳桌次圖**（後台「桌次」分頁 →「桌次圖」子分頁）
可以一次選多張，或直接把圖拖進虛線框。圖片會在**瀏覽器端先縮圖**
（最長邊 1800px、轉 JPEG），再存進這場婚禮自己的 Firestore。

> **為什麼不用 Firebase Storage**：Storage 的安全規則讀不到 Firestore，
> 沒辦法用 `ownerEmails` 白名單判斷「是不是新人本人」。
> 存成 data URL 就能沿用同一套身分判斷，也不必多設一份規則與 CORS。
> 代價是單張上限約 900KB（Firestore 文件上限 1MB），縮圖流程會自動處理。

桌次圖也可以走素材資料夾，適合圖比較多、想版控的情況：

```
public/assets/{slug}/seating/
  01.jpg  02.jpg …
  meta.json      # 選填：{ "01": { "title": "一樓宴會廳" } }
```

放好之後跑 `npm run sync-assets -- --slug {slug}` 再 deploy。
兩邊的圖會一起顯示，後台上傳的排前面。

**匯入桌次名單**（「桌次搜尋及名單」子分頁 → 按「匯入名單」開視窗）
一行一位賓客，逗號分開 —— 直接從 Excel 複製貼上就可以
（逗號、全形逗號、Tab 分隔都認得）：

```
王小明, 第 3 桌
林美美, 第 3 桌, 素食
陳大同, 主桌
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| 姓名 | ✅ | 賓客要輸入的名字 |
| 桌次 | ✅ | 顯示在結果卡上的大字，寫「第 3 桌」或「玫瑰廳 A5」都可以 |
| 備註 | | 選填，例如素食、行動不便 |

匯入是**加上去**，不會蓋掉原本的名單；要重來就先按視窗左下角的「清空」。
貼到一半想放棄就按「取消匯入」（會再問一次，確定了才把貼上的內容丟掉）。

**比對規則**（由寬到嚴，先找到就用）：
完全相同 → 名單的名字包含輸入的字（打「小明」找得到「王小明」）→
輸入的字包含名單的名字（打「王小明先生」也找得到「王小明」）。
空白、大小寫、全形半形都會先正規化，賓客怎麼打都找得到。

查到之後只顯示**自己的桌號**：那份名單是新人整理的資料，
查自己的位子不必連帶看到同桌其他人的名字。

**和給你的信串在一起**：如果這場婚禮也開了「給你的信」，
查到桌次的同時會出現一條入口 —— 有專屬信寫「新人寫了一封信給你」，
只有通用信則寫「新人寫了一封信給大家」。
點下去會帶著名字跳到信件頁並**直接開信**，賓客不用再打一次名字。
關掉 `letter` 頁的站台不會出現這個入口，也不會多做一次讀取。

---

### 1b. 排桌管理（後台「排桌管理」分頁）

> 這是**要另外打開**的功能：`npm run set-pages -- --slug {slug} --enable seatingPlan`
> （建議連 `--guest-tags on` 一起開，排桌的分組是用賓客標籤做的）。

原本用 Excel 排桌的那件事，整套搬進後台。重點不是把表格搬上網，
而是讓新人排得更快、而且**不會漏掉人**。

#### 畫面長怎樣

整頁只講一句話：**「還沒坐下的人在左邊，可以坐的桌子在右邊。」**

三個子分頁：

| 子分頁 | 做什麼 |
|---|---|
| 排桌工作區 | 左邊「待安排」、右邊「我的桌位」，拖曳就能排 |
| 桌位管理 | 新增／刪除／改桌名、桌號、容量、類型、順序 |
| 匯入匯出 | 「匯出」在上面（名單排好之後最常做的事），底下才是「從出席表單匯入」與 Excel／CSV 匯入 |

工作區最上面永遠看得到三個數字 —— **待安排**（幾組）、總人數、總桌數 ——
接著是發布狀態與「儲存／發布」，再來是提醒，最後才是左右兩欄。
統計刻意只留三個：沒有人是看著「平均一桌幾人」決定誰坐哪一桌的，
那個數字只會把真正要盯的「待安排」擠小。還有人沒排時，那一格整格轉成警示色。
**「待安排」那一欄是黏著的**，捲到第 24 桌也還看得到還有誰沒排。

#### 沒有資料的時候也是同一副骨架

第一次進來不會看到一頁「四個步驟」的教學。**版面完全一樣**，
只是把缺掉的那一塊換成一張提示卡，長在它本來就該在的那一欄裡：

| 現在的狀況 | 左邊（待安排） | 右邊（我的桌位） |
|---|---|---|
| 什麼都還沒有 | 「你想如何匯入賓客名單？」 | 同一張 ＋「當天預計有幾桌呢？」＋ 建立標籤的小技巧 |
| 有賓客、沒桌位 | 正常的賓客清單 | 「當天預計有幾桌呢？」 |
| 有桌位、沒賓客 | 「你想如何匯入賓客名單？」 | 正常的桌位 |
| 都有，還沒排 | 正常的賓客清單 | 正常的桌位 |
| 全部排完 | ✓ 沒有人在等位子了 | 正常的桌位 |

提示卡刻意**不編號**：先建標籤、先匯名單、先開桌子都可以，
寫成「第一步／第二步」只是在替新人決定順序。

#### 賓客從哪裡來

- **出席回覆**（`rsvps`）：填過表單的人自動出現，人數用他填的「共幾位」
- **匯入／手動**：沒填表單的長輩、臨時加的親友，從「匯入」進來

標籤沿用既有的**賓客標籤**（後台「出席回覆 → 設定賓客標籤」），
不是另外一套分類。**賓客送出的回覆一個字都不會被改動** ——
排桌時補的資料（編號、類別、人數覆寫、喜餅數量、確認收到）另外存一份。

#### 容量算的是「人」不是「筆」

一筆「王小明｜2 位」排進某桌，那一桌就 +2。

桌卡上寫的是**容量與空位**，不是「現在坐了幾個」——
排桌時要判斷的是「這一桌還放不放得下」，「3 / 10 人」要新人自己減一次才有答案。

| 桌況 | 桌卡上寫 |
|---|---|
| 容量 10、已坐 8 | `10 人・剩 2 位` |
| 容量 10、已坐 10 | `10 人・已滿`（綠框） |
| 容量 10、已坐 12 | `10 人・超過 2 位`（紅框） |

**超過容量不會被擋下來**。婚宴當天本來就會臨時擠人進去，
系統的立場是「可以做，但一定講清楚」。

#### 桌號與桌名

桌號從 `01` 開始，畫面上一律是兩位數（`01`、`02`…`10`、`11`）。
桌名選填，沒填就只顯示 `01`，不會出現「01｜（桌名）」這種空殼。
**調整順序不會影響已經排好的賓客** —— 賓客記的是桌位本身，不是桌號。

桌位類型有主桌／親友桌／同學桌／同事桌／預備桌／自訂（舊資料的家人桌、VIP 也還在）。
它講的是「這張桌子的用途」，和賓客標籤（「這位賓客的特徵」）是兩件事。

#### 一次加好幾桌

「新增多個桌位」不是問「你要加幾桌」，而是**照類別一列一列問**：

```
主桌    −  1  ＋ 桌
親友桌  −  2  ＋ 桌
同學桌  −  2  ＋ 桌
同事桌  −  1  ＋ 桌
預備桌  −  0  ＋ 桌
                       ＋ 自訂類別
```

新人心裡想的從來不是一個總數，而是「主桌一桌、同學大概三桌、同事兩桌」。
上面會先算好：「目前 33 人，10 人桌大約需要 4 桌。會從第 01 桌接著編號，
容量預設 10 人，之後都可以改。」主桌預設 1，其餘把建議桌數平均分掉，
預備桌留 0（那是「怕人多」才加的，不該替新人決定）。
每一列都可以按加減鈕，也可以直接打字；「＋ 自訂類別」可以自己開一列（招待桌、廠商桌…）。

#### 怎麼排

**桌機**：直接把賓客卡拖到桌上。拖到哪就寫「放入第 05 桌」，
會爆容量就寫「⚠️ 此桌將超過容量」。支援：

- 待安排 → 桌位
- 桌位 A → 桌位 B
- 賓客拖到另一位賓客身上 → **兩人交換位子**
- 桌位 → 待安排
- 拖桌子的標題列 → 調整桌位順序

**手機／平板**不複製這一套（HTML5 的拖曳在觸控裝置根本不會觸發）：
每張賓客卡右邊直接有一顆 **⇄**，按下去是一張列出所有桌位
（現在幾人、會不會超過）的清單，選一下就座位就換好了。
點卡片本身則是展開那個人的完整資料。

手機上賓客卡是**兩行**的：

```
姓名　　（N 人）　　⇄
編號　[標籤][標籤]
```

第一行是「誰、幾位」（排桌時要盯的），第二行是「對紙本名單用的編號」與標籤。
兩欄的格子在 390px 的螢幕上只有一百五十幾 px 寬，
原本一整行要塞「編號 ＋ 姓名 ＋（N 人）」、右邊還要讓出位置給 ⇄，
留給名字的只剩二十幾 px —— 中文名字只看得到一個字加刪節號。
排桌從頭到尾都是在對名字，那是這張卡上唯一不能被犧牲的東西。

畫面最下面有一條**固定的底列**：上面一行是「現在存了沒、發布了沒」，
下面是 **⋮**、「N 待安排」（點下去回到待安排區）與**儲存**。
右邊的 **⋮** 收著發布、復原、重做與三個統計。
一場 30 桌的婚禮要按幾十次儲存，那顆按鈕不該每次都要捲回最上面找；
狀態那一句也一樣 —— 它本來只寫在頁面最上面，手機上等於看不到，
「已經改好了但沒存」就這樣被帶去婚宴現場。

> 底列有了之後，**頂列那一份狀態與那四顆按鈕在 ≤960px 就收起來**：
> 同一句話在同一個畫面上講兩次，第二次不會讓人比較放心。

> **排到一半被打斷也不會不見**：每次有改動就會在這台裝置上留一份草稿
> （切到別的 App、手機自己把分頁回收掉都來得及存）。
> 下次進來如果那份草稿比雲端新，會問你「上次有一份還沒存的排桌，要接續嗎？」。
> 說「重新開始」也**不會**把草稿刪掉 —— 誤觸的代價太高了。

**每一步都可以復原**（上限 60 步）：移動、交換、移除、
新增／刪除／修改桌位、批次匯入，全部都救得回來。

#### 賓客詳細資料

點賓客卡（桌機直接開，觸控是先展開完整樣貌、再按「賓客資料」）會開一個**彈窗**。
後台其他「看一筆的完整內容」都是彈窗，這一頁本來是唯一的抽屜 ——
同一件事有兩種開法，使用者就得學兩次。

裡面的欄位盡量是「選的」而不是「打字的」，因為排桌從頭到尾都在分組，
而打字打出來的「女方朋友」「女方的朋友」永遠分不到同一組：

| 欄位 | 長怎樣 |
|---|---|
| 編號 / 顯示名稱 | 一般輸入框（出席回覆來的賓客姓名改不動） |
| 類別 | 出席表單上那四個固定選項（男方親友／女方親友／雙方親友／其他） |
| 會不會來 | 會來／保留席（還不確定）／無法出席 |
| 人數・兒童椅・喜餅 | `−  N  ＋`（也可以直接打字） |
| 餐點 | 葷食／素食 |
| 標籤 | 和「設定賓客標籤」那一頁同一組 chip，分成「賓客自己選得到」「只有你們看得到」兩群，點一下就切換 |
| 備註・目前桌位 | 照舊 |

> 兩種標籤後台改不動，會掛一把 🔒：賓客自己在表單上選的那一個，
> 以及從回覆推出來的（葷素分配填了素食、要了兒童座椅）。
>
> 餐點那一組**沒被動過就不會寫進草稿**。出席回覆可能填的是
> 「3 位裡面有 1 位吃素」，直接存一個「素食」會把那個數字蓋掉。

#### 找人與分群

九成的時候使用者只是要找一個人，所以**只有搜尋是一直看得到的輸入框**，
篩選與排序收成它旁邊兩顆圖示鈕（漏斗、上下箭頭）。

- **搜尋**：姓名、編號、類別、桌號、標籤都吃得到。打「B05」找得到那個人，打「王小明」直接看到他在第 06 桌
- **篩選**（漏斗鈕 → 彈窗）：出席（全部／已確認／保留席）、賓客標籤（**可多選**，VIP＋素食）、特殊需求（素食／兒童座椅）、要不要列出「無法出席」
- **排序**（箭頭鈕 → 選單）：依編號（預設）／優先按照標籤分組／依姓名／人數多→少／人數少→多

套了幾個條件會標在漏斗鈕上，搜尋框底下也會寫「素食・顯示 3 組　清除」——
名單少了人卻看不出原因，是這一頁最容易讓人以為「資料不見了」的地方。

選「優先按照標籤分組」時，待安排區會依標籤分成一群一群，
排序選單裡也會多一項**標籤優先順序**：一位賓客可能同時有
「女方好友＋VIP＋素食」，由上往下第一個對到的標籤就是他的組，
**不會有人重複出現在兩組裡**，原本的標籤也全部保留。

#### 特殊需求會自己浮出來

標籤名字裡有「素」「行動不便」「小孩」「VIP」的，
會被認成特殊需求，桌上直接寫：

```
🥬 2 位素食    🪑 2 個兒童椅    🔖 4 個保留席    ♿ 1 位行動不便
```

**保留席**就是「還不確定會不會來」的那幾位（本來叫「待確認」）。
他們在桌上仍然佔著位子，所以和素食、兒童椅並排 ——
它們是同一種東西：「這一桌要跟飯店講的話」。
匯出的**桌位排桌表**也會標：`王大明（保留席）`。那張表沒有 RSVP 欄，
而印出來交給宴會廳的人必須看得出「這個位子是留的、人不一定會到」。
（賓客明細本來就有 RSVP 欄，不會再標一次。）

上方的提醒區也會列出來：「還有 1 組，共 3 位賓客待安排」
「第 05 桌超過容量 2 位」「B18 還沒確認會不會來（保留席）」這一類。
**這些都只是提醒，不會擋住你**。
全部排完之後那一條會換成一句輕輕的「**✓ 所有賓客都已安排**」，
不會再留一條紅色的東西在那裡。

#### 儲存與發布是兩件事

```
排桌（在瀏覽器裡改，可以無限復原）
  → 按「儲存」→ 存成草稿（只有你們看得到）
  → 按「發布給賓客」→ 賓客的「找座位」才會更新
```

本來這兩件事混在一起講（「儲存排桌」「再送一次」「送到賓客的座位位置」
三種說法在講兩件事，而最長的那一句沒有人會這樣講話）。
現在就是兩個詞、兩顆按鈕：

| 說法 | 意思 |
|---|---|
| **儲存** | 保存目前的排桌結果（只有你們看得到） |
| **發布給賓客** | 讓賓客看到最新這一版 |

> **不會自動發布**，這是刻意的。新人排桌一定會反覆調整，
> 賓客那一頁不該因為後台還在整理座位就一直跟著跳。

**主要動作最多只有一顆**，而且可能一顆都沒有。
狀態一直寫在旁邊（手機是寫在底列上，就貼在「儲存」上面）：

| # | 情境 | 徽章 | 說明 | 主要動作 |
|---|---|---|---|---|
| 1 | 全新，尚未排桌 | 尚未排桌 | 還沒有安排賓客。 | — |
| 2 | 有排桌，但尚未儲存 | 尚未儲存 | 排桌有變更。 | 儲存 |
| 3 | 已儲存，但從未發布 | 尚未發布 | 賓客目前無法查詢桌次。 | 發布給賓客 |
| 4 | 已儲存後再次修改，尚未儲存 | 尚未儲存 | 排桌有變更。 | 儲存 |
| 5 | 已發布，沒有新變更 | 已發布 | 賓客可查詢桌次。<br>8/25 16:10 發布 | — |
| 6 | 已發布 → 修改 → 儲存，尚未重新發布 | 有未發布的變更 | 賓客目前看到 8/25 16:10 發布的版本。 | 發布給賓客 |
| 7 | 已發布 → 修改，但尚未儲存 | 尚未儲存 | 排桌有變更。<br>賓客目前看到 8/25 16:10 發布的版本。 | 儲存 |
| 8 | 已發布 → 修改 → 儲存 → 再修改，尚未儲存 | 尚未儲存 | 排桌有變更。<br>賓客目前看到 8/25 16:10 發布的版本。 | 儲存 |

> **「沒存」永遠最先講**（狀態 2、4、7、8 的徽章都是「尚未儲存」）。
> 存檔是唯一一件「關掉分頁就消失」的事，其餘狀態都還有下一次機會。
>
> 狀態 1 與 5 沒有主要動作：沒有東西要存、也沒有新版本要發布，
> 這時候不該有人被叫去按什麼。兩顆按鈕都還按得動，只是都不搶眼。

發布是**整份換掉**「找座位」那份名單，所以後台排桌與賓客查到的
永遠是同一份資料，不會有兩套真相。

> 發布之後，「桌次」分頁的桌次名單就是排桌的結果。
> 如果你原本已經在那裡手動匯入過名單，發布會把它整份換掉（會先問一次）。

反過來也走得通：「桌次 → 桌次搜尋及名單」的「**同步現在的排桌**」是同一個動作，
在整理名單的當下就按得到。這顆按鈕只有開了 `seatingPlan` 的站台才會出現；
還沒把任何人排進桌位的話會提示「**尚無排桌資料**」，不會把名單清空。

#### 從出席表單匯入

排桌名單的第一個來源就是**出席回覆**：賓客一送出，左邊的「待安排」就會多一位，
姓名、人數、葷素、兒童座椅、賓客自己選的標籤都跟著回覆走。
這是**接進來**、不是複製一份 —— 不會有兩份各自過期的名單。

「匯入匯出 →**從出席表單匯入**」把這件事攤開來看：現在接進來幾筆、幾人、
已確認／待確認／無法出席各幾筆、還有幾筆沒排到桌位，並列出前 12 筆。
如果有**和回覆同名的手動賓客**（先匯了 Excel、那個人後來又自己填了表單，
同一個人佔兩張卡），這裡會點出來，一鍵清掉（清完仍然可以「復原」）。

#### 匯入 Excel / CSV

給手上那份名單用的（沒填回覆的長輩、公司桌…）。
五個步驟：**選擇檔案 → 預覽資料 → 欄位對應 → 檢查資料 → 確認匯入**。

欄位對應會先自動猜一次（「賓客姓名」→「姓名」、「數量」→「人數」、
「桌號」→「桌位」），對不上再自己挑。

檢查不過的那幾筆**不會被匯進來**，而且會逐筆講清楚：

```
第 12 筆資料：人數不是有效數字（讀到「兩位」）
第 15 筆資料：編號「B01」已經有人用了
第 21 筆資料：找不到桌號「09」，請先在「桌位管理」建立
第 24 筆資料：標籤「伴娘」不存在，請先在「設定賓客標籤」建立
```

#### 匯出

| 格式 | 內容 |
|---|---|
| Excel | 一個檔案兩張工作表：**賓客明細** ＋ **桌位排桌表** |
| CSV（賓客明細） | 一列一位賓客 |
| CSV（桌位排桌表） | 依桌位分組，每桌結尾附小計 |

賓客明細的欄位：類別、編號、桌號、桌名、賓客姓名、人數、RSVP、Tags、備註。

桌位排桌表一桌一段，欄位是**姓名、人數、素食、兒童椅、備註**，
每一桌結尾一列「**小計**」，最後再一列「**全部合計**」——
婚宴當天要跟飯店講的就是「第 3 桌兩份素食、一張兒童椅」，一個總數幫不上忙。
素食與兒童椅的算法和排桌板上的桌卡提醒共用同一份程式碼
（回覆填過葷素分配的用實際人數，只有標籤沒有數字的才整筆算），兩邊不會對不起來。

> Excel 的讀寫是自己寫的（`public/js/xlsx-lite.js`），沒有引入任何函式庫 ——
> `.xlsx` 就是一包 ZIP 裡的 XML，用瀏覽器內建的解壓縮與 XML 解析就夠了。
>
> ⚠️ 寫進 XML 的每一格都要跳脫 `&`、`<`、`>`：備註裡一個「王小明 & 陳小美」
> 沒跳脫，整份工作表就不是合法的 XML，Excel 打開只會說「檔案毀損」，
> 而且不會告訴你是哪一格。`tests/multipage.mjs` 會把匯出的檔案讀回來，
> 逐份工作表丟給 `DOMParser` 驗一次。

---

### 2. 給你的信（`/w/{slug}/letter`）

新人寫好一封封信，賓客輸入名字或專屬暗號就能拆開來看。
畫面是一個信封，輸入正確後封蠟消失、封口掀開、信紙滑出來。
信紙下面有「**儲存下載**」，把這封信存成一張 **JPG**
（用 canvas 重畫一次同一張信紙，沒有引入 html2canvas 之類的函式庫）。
**在手機上存的是相簿、不是下載資料夾**：先叫系統的分享單，選「儲存影像」
（Android 是「儲存到相簿」）就收進相簿；分享單不支援帶檔案的瀏覽器，
會把圖攤成一張全螢幕的圖，長按存下來。桌機維持原本的下載檔案。

在後台「給你的信」分頁按「寫一封信」，在跳出來的視窗裡填：

| 欄位 | 說明 |
|---|---|
| 專屬詞彙 | 賓客要輸入的通關密語，用逗號分開可以寫好幾個（名字、綽號、只有你們懂的暗號） |
| 信的標題 | 顯示在信紙最上面 |
| 信的內容 | 最多 2000 字，換行會保留 |
| 署名 | 留白就用新人的名字 |
| 通用信 | 勾起來的話，沒對到任何詞彙的賓客就領到這一封。**可以寫好幾封**（給同事一封、給遠道而來的親友一封…），系統依輸入的名字挑一封 —— 同一個名字每次拿到的都是同一封 |

清單上方用 chip 分成「**全部／通用信／指定信**」，每一顆帶著自己的封數；
每一列也標出自己是哪一種。指定信要填專屬詞彙，通用信不用。

> **詞彙不要寫太短**：比對允許「互相包含」，所以單字詞很容易被別人誤中。
> 建議至少兩個字，最保險是直接用全名。

> **信件內容是公開可讀的**。比對在瀏覽器端做，Firestore 的讀取請求
> 不帶條件，規則沒辦法「只讓對得上的人讀到那一封」。
> 這裡適合寫給某人的祝福，**不適合放不能被別人看到的祕密**
> —— 那種內容請用悄悄話信箱（祝福牆上的信箱，只有新人在後台讀得到）。

---

### 3. 首頁 Explore 自訂卡片

首頁 Explore 區原本都是模板功能（祝福牆、抽小卡…）。
新人可以在後台「首頁卡片」分頁補上自己的內容，接在內建卡片後面。

兩種類型：

| 類型 | 點下去會 | 適合 |
|---|---|---|
| 文字＋連結（`link`） | 另開分頁到你給的網址 | 直播連結、Google 相簿、共乘表單 |
| 文字＋popup（`popup`） | 原地跳出一段文字 | 接駁車時間、停車資訊、注意事項 |

| 欄位 | 說明 |
|---|---|
| 卡片標題 | 卡片上的大字 |
| 一句話說明 | 標題下方的小字，選填 |
| 連結網址 | 只收 `http://` 或 `https://` 開頭（規則層也會擋，`javascript:` 之類寫不進去） |
| 彈窗內文 | 最多 2000 字，換行會保留 |
| 排序 | 數字小的排前面 |

卡片左上角的編號會**含自訂卡一起重編**，不會跳號。

#### Moments 相遇之間

照片**不在 Explore 裡**：Explore 是「還可以去哪裡」，照片不是另一個活動，
它就是這場婚禮本身。藏在一張卡後面，等於要賓客先猜到裡面有東西才看得到。

所以它是首頁上**自己的一段**（`Moments／相遇之間`，排在兩人的故事之後、
倒數之前）：兩欄瀑布流保留照片原始比例、不裁切，捲到哪一張才載哪一張，
進到畫面裡才淡入 ＋往上浮一小段，同一批進來的依序錯開。點任何一張原地放大。

開關在「婚禮資訊 → **06 你們的故事**」的「照片集（相遇之間）」那一區，**按下去就存**
（欄位沿用 `rsvpShowGallery`，已經關掉的站台不會因為搬家又被打開）；
照片本身放在素材資料夾的 `gallery/`，後台不能自己上傳。

---

### 4. 婚禮資訊（後台「婚禮資訊」分頁）

大廳（首頁）上的內容，新人自己改。

這一頁**不是一張長表單**，是一個總覽 ＋ 六個階段。原本的問題不是欄位不夠，
而是「資訊很多，但不知道應該先填什麼、為什麼要填、填完之後會影響哪裡」——
十幾組欄位平鋪在同一個平面上，捲五六個螢幕才走得完。

```
#lobby        總覽：進度圓點 ＋ 六張卡
  ├ #lobby/01  基本資料    先告訴我，你們的婚禮名稱是什麼？
  ├ #lobby/02  婚禮活動    當天會有哪些活動？
  ├ #lobby/03  時間與地點  設定每個活動的時間和地點
  ├ #lobby/04  婚禮流程    婚禮當天，流程是怎麼安排的？
  ├ #lobby/05  賓客指南    想提醒賓客什麼？
  └ #lobby/06  你們的故事  最後，留一點你們的故事
```

總覽上每一張卡都寫著現在的狀態：**已完成**／**N 個活動**／**N 個流程**／
**尚未設定**（前三段）／**選填**（後三段）。
後三段刻意不寫「尚未填寫」—— 它們本來就可以不填，那句話只會讓人以為自己漏了東西。

> **資料結構一個欄位都沒有新增。** 寫回去的仍然是 `sites/{siteId}` 上原本那幾欄
> （見 `firestore.rules` 的 `isValidSiteContentUpdate` 白名單），
> 所有輸入欄位的 `id` 也維持原樣。舊站台打開就是自己原本的內容，
> 不需要任何 migration。

#### 01 基本資料

| 欄位 | 說明 |
|---|---|
| 婚禮名稱 | 資訊卡最上面那行字，**最多 20 個字**；一打開就預先填好兩位的名字（留白也是用它） |
| 婚禮 Hashtag | 空格或逗號分開，最多 3 個；沒寫 `#` 會自動補上。**留白就用 `#我們結婚了`、`#Married`** |

#### 02 婚禮活動

不問「要建立幾個場次」，直接問**當天會有哪些活動**：
證婚／婚宴／文訂／迎娶／After Party／其他，複選。
**婚宴永遠勾著而且取消不了**（至少要留一場）。
勾完按「儲存並繼續」，系統自己把對應的活動建起來，順序照婚禮當天的先後排
（文訂 → 迎娶 → 證婚 → 婚宴 → After Party → 其他）。
已經存在的同型別活動整筆留著，id、時間、地點都不會被動到；
取消勾選要移除某一場時會先問一句（而且會講清楚已經有幾筆回覆包含它）。

> **多場次是進階功能。** `multiEventEnabled` 沒開的站台，勾第二項會被打回去，
> 並顯示「多場次為進階功能，請聯繫管理員」。
> 這不是為了推銷 —— 前台的 `weddingEvents()` 不看那個旗標，
> 只要 `events[]` 寫進去，賓客那一頁**立刻**就會變成多活動的樣子。

建好的活動在同一個階段下面列成一張一張的卡：順序用左邊的 **⠿** 拖（放開就存），
內容點「編輯」在彈窗裡改（含活動種類、結束時間、要不要請賓客回覆、本場次專屬問題）。

#### 03 時間與地點

只辦一場婚宴時，就是站台文件上的那幾欄：

| 欄位 | 說明 |
|---|---|
| 時間 | **只改得動幾點開始**，日期要透過我們（見下面〈改不動的欄位〉） |
| 地點名稱 | 資訊卡上的大字 |
| 地址 | 地點下方的小字，也是「開啟地圖」的預設搜尋字串 |
| 地圖連結 | 選填，只收 `http(s)://` 開頭；**留白就用地址自動開 Google 地圖** |

有多個活動時改成**一個活動一組欄位**，而且第二個以後多一顆
**「和婚宴同一個地點」**（沒填過地點、或地址和主要活動一樣時預設勾著）。
勾著就不用重複輸入 —— 存下去的時候會把主要活動的地點抄過去，
所以賓客那一頁每一場都看得到完整地址。

> **「相同地點」不是新欄位**：它是從資料推出來的（地址和主要活動一樣＝勾著），
> 存的仍然是每一場自己的 `venueName`／`address`／`mapUrl`。
> 舊資料不必 migration，前台也不知道有這件事。

主要活動（婚宴）的地點會**鏡像回站台文件**的 `venueName`／`venueAddress`／`venueMapUrl` ——
分享縮圖（`build-og`）與加入行事曆讀的還是那一份。

#### 04 婚禮流程

一條讀得懂的**時間軸**（`10:00　賓客入場`），不是一疊輸入框。
要新增或修改才長出一組 inline 表單（時間／活動名稱／說明），
**新增和編輯共用同一組**，所以畫面上同一時間最多一組輸入框。
排序用左邊的 **⠿** 拖；編輯與刪除收在每一列右邊的 **⋮** 裡（刪掉有 5 秒可以復原）。

由上到下就是時間軸的顯示順序 —— **不會依時間重新排**，
所以「11:30 起」這種寫法也沒問題。一列都沒有時，大廳顯示「流程稍後公布，敬請期待」。
有填流程時，大廳資訊卡的「時間」那一列底下會多一個文字連結，點了直接捲到當日流程。

#### 05 賓客指南

先問**想提醒賓客什麼**（大眾運輸／停車資訊／Dress Code／禮金），
勾起來才展開那一段。已經有內容的項目一進來就是勾著的，舊資料不會被藏起來；
要收起一段已經寫了東西的內容時會先問一句。

| 勾了之後 | 要填什麼 |
|---|---|
| 大眾運輸 | 「大眾運輸怎麼到？」文字 ＋ 一張圖 |
| 停車資訊 | 「在哪邊可以停車？」文字 ＋ 一張圖 |
| Dress Code | 「想讓賓客穿什麼顏色？」色票（最多 4 個）＋ 一句說明 ＋ 參考圖（最多 5 張） |
| 禮金 | 「有什麼想跟賓客說禮金怎麼預備？」 |

> 交通與 Dress Code 這兩塊在賓客那一頁都是左右兩格，只填一格時那一格會佔滿整列。

##### Dress Code 的顏色與參考圖

「溫柔大地色系」四個字，十個賓客會穿出十種顏色。所以這一區可以直接把顏色與照片指出來：

| 在後台 | 賓客那一頁 |
|---|---|
| **顏色**：一排色塊，點一個就跳出系統原生的顏色選擇器。還沒設定過時預設攤開 **3 格白色（#FFFFFF）**，最後面一顆「**＋**」，點了直接選色補上第四個；補滿 4 個之後「＋」就不再出現。每一個色塊右上角有 ✕ 可以移除 | 大廳的「出席前的小提醒」多一排**實心的不規則圓**，就是那幾個顏色 |
| **參考圖**：最多 5 張，可以用 ←／→ 排順序、單張刪除。第一張標著「預設顯示」 | 卡片上**只露第一張**，其餘要點「**查看更多**」才在彈窗裡看完整的一疊 |

顏色、參考圖與交通圖片都是**選好就存**，不必等「儲存並繼續」（欄位旁邊也寫了）。
Dress Code 的三樣（文字、顏色、參考圖）**任何一樣有設定，大廳就會出現這一塊**。

> **顏色與參考圖存在不同地方**：顏色是站台文件上的 `dressCodeColors`（最多 4 個 `#RRGGBB`），
> 參考圖是子集合 `sites/{siteId}/dressImages`（一張一份文件，和桌次圖 `seatingImages` 同一套做法）。
> 五張 data URL 塞進站台文件會直接撞上 Firestore 單一文件 1MB 的上限，所以圖一定要分出去。

#### 06 你們的故事

兩人的故事（大廳的 Our Story，留白則不出現）＋「相遇之間」的照片開關。
照片本身放在**這場婚禮的素材資料夾**裡，後台只說現在有幾張 ——
要新增或刪除請聯繫管理員。

#### 儲存

每一個階段底部都是同一列：**上一步** ＋ **儲存並繼續**（06 是「儲存並完成」）。
那一顆會把整頁還沒存的東西一起存掉（表單欄位、流程、多活動的地點），
所以停在哪一階段按，結果都一樣完整。沒有變動的部分會直接跳過，不會多寫回資料庫。

離開一個階段再回來，還沒存的內容**不會不見**（草稿留在畫面上，
也每 1.5 秒寫一份進 localStorage）；切到別的分頁會提醒一聲，
下次進後台會問要不要接回上次沒存完的那一份。

06 存完會跳出**完成畫面**：列出已經準備好的項目（✓ 基本資訊、日期時間、婚禮地點、
交通資訊、婚禮流程、Dress Code），還沒填的用「**還有 N 個項目可以補充**」
（○ 關於禮金、你們的故事），底下一顆「查看我的婚禮」。

> **改不動的欄位**：新人姓名、婚禮日期、頁面開關、入場登入的開關、
> 出席回覆的開關與截止時間、多場次的總開關 `multiEventEnabled`。
> 這些是 Security Rules 自己拿來判斷的依據（或會影響網址與倒數計時），
> 規則層只放行文案欄位的 `update`，其他欄位連夾帶都會被整筆拒絕。
> 要改這些請跑 `npm run set-pages` 或找我們。

---

### 5. 婚禮小卡（後台「婚禮小卡」分頁）

抽小卡頁（`/w/{slug}/draw`）的卡池。

選好照片會**先跳出裁切框**：拖曳移動、滾輪／滑桿／兩指縮放，
框裡看到的就是最後存下來的樣子（卡片是直式 2:3）。
一次可以選很多張，會一張一張輪流裁切；按「取消」就跳過那一張。

裁好之後每張卡可以改：

| 欄位 | 說明 |
|---|---|
| 卡名 | 顯示在卡片下方，預設用檔名 |
| 等級 | `SSR`／`SR` 抽到時有彩虹光膜與煙火；`R`／`N` 是一般卡 |
| 說明 | 選填，顯示在大卡下方的小紙條 |

改完離開欄位就自動存檔，不用另外按儲存。想重切構圖就按「重新裁切」。

> **每張卡被抽到的機率相同**。想讓稀有卡難抽，就少放幾張 SSR、多放幾張 N。

> **只要這裡有任何一張卡，抽小卡頁就整批用它**，不再讀素材資料夾
> （全有或全無，不會混在一起）。這裡空著的時候才退回 `assets/{slug}/cards/`。

> **沒有內建範例卡**：兩邊都沒有圖的時候，抽小卡頁的按鈕是**停用**的，
> 底下寫一行「等待新人上傳照片」。以前這裡會退回一組寫死在 `js/draw.js`
> 的生活照，新開的站台等於讓賓客抽到別人的照片。

#### 賓客的收藏可以放大看、可以存下來

抽小卡頁下面「你的收藏」裡的小卡只有指甲大，看不清楚照片。
**點一下**（鍵盤 Enter 也可以）會蓋上一張大卡。

大卡上**只有照片**，`SSR`／`SR` 多一層會動的彩虹光膜 ——
等級、卡名、說明都不疊上去，放大看的重點就是那張照片。
（那些字在小卡上停留就看得到。）

大卡下面有「**儲存下載**」，存成一張 **JPG**：照片，底下一行**新人名字・日期**，
其餘什麼都不加。按 Esc、點卡片以外的地方、或右上角的 ✕ 都關得掉。
存去哪裡和給你的信同一套：**手機進相簿**（系統分享單，或長按存圖），桌機才是下載檔案。

> 卡圖如果指到**外部網址**（不是後台上傳、也不在素材資料夾裡），
> 瀏覽器不一定讓網頁把它畫成圖檔。這種情況會提示改用長按（電腦按右鍵）另存。

---

### 6. 時光展（後台「時光展」分頁）

時光展（`/w/{slug}/exhibition`）那條橫向時間軸，兩種東西：

| 型態 | 是什麼 | 要填 |
|---|---|---|
| 故事 | 時間軸上的一張拍立得 | 照片（可留空）、標題、年份、時間補充、章節、描述 |
| 章節 | 分隔段落，例如「第一幕・我們的相遇」 | 章節名稱、副標 |

清單上兩種**長得不一樣**：章節是一條有底色、左邊帶色帶的橫幅，
故事往內縮一格掛在它底下 —— 不用讀標籤就看得出來分段在哪裡。

順序用左邊的 **⠿ 直接拖曳**（和測驗題目同一套），
或按每一列的 **⋯** 上移／下移／移到最前／移到最後。
放開之後會把整份重新編成 1…n，改錯了 toast 上有「復原」。

照片一樣會跳出裁切框，比例可以選直式 3:4／方形 1:1／橫式 4:3。
沒有照片的故事也存得起來，可以先把文字寫完之後再補圖。

第一次打開這個分頁時，會把 `js/exhibit-defaults.js` 那份預設的時光展內容
（4 個章節、17 則故事）寫進來當起點，直接改文字、換照片或刪掉都可以。

> 和婚禮小卡一樣：**只要這裡有任何一筆，時光展就整批用它**，
> 都沒有時才退回 `assets/{slug}/exhibition/` → 內建範例。

> **照片為什麼要存成 data URL**：和桌次圖同一個理由 ——
> Firebase Storage 的規則讀不到 Firestore，沒辦法用 `ownerEmails`
> 判斷「是不是新人本人」。存進文件就能沿用同一套身分判斷。
> 代價是有大小上限，裁切器會自動把畫質與尺寸壓到符合。

> **卡圖與展品壓得比桌次圖更小**（約 150KB／190KB，桌次圖是 900KB）：
> 抽小卡是隨機抽、時間軸是整條滑，兩者都沒辦法「只載一張」——
> 賓客一進頁面就會把整批圖載下來。所以婚禮小卡建議控制在 30 張以內。

---

### 7. 新人隨堂考（後台「新人隨堂考」分頁）

「看你多了解我們」（`/w/{slug}/quiz`）的題目。整份測驗是**一頁式**：
賓客一次看到所有題目，單選題選完會自動捲到下一題，
全部作答完才送得出去，送出後看到自己的**分數**與每題的長條圖。

按右上角「新增題目」會跳出視窗，每一題要填的東西：

| 欄位 | 說明 |
|---|---|
| 題型 | **單選**（選完自動跳下一題）／**複選**（全對才得分） |
| 題目 | 最多 60 字 |
| 四個選項 | 固定四個，每個最多 40 字 |
| 正確答案 | 在選項左邊勾起來；單選一個、複選可以勾好幾個 |

順序用清單左邊的 **⠿** 拖曳調整，數字會自動重編成 1…n。**最多 50 題**，
刪掉一題就能再加一題。

> **新人不用自己作答**。正確答案在這裡就設好了，
> 所以長條圖上只會有賓客自己的「**你**」，不會出現第二種標籤。
> 選項太長時，長條裡的文字會以「…」收尾，不會溢出長條也不會壓到「你」。

> **一開始就有 3 題預設題目**：第一次打開這個分頁時，
> 系統會把 `js/quiz-defaults.js` 裡的 3 題寫進這場婚禮自己的 `quiz` 集合，
> 直接改就好。整份刪光之後不會再自動補回來（同一個瀏覽器內），
> 想要的話按清單上的「載入預設題目來改」。
> 新人還沒進後台時，賓客那一頁也是先看到同一份預設題目。

切到「作答記錄」子分頁看得到作答人數與平均分數，
按「清空所有作答紀錄」只會刪票（`quizVotes`），題目不會被動到 ——
測試完歸零、或婚禮當天重新統計都用它。

> **票為什麼用「題目 id」當 key**：作答存成
> `picks = { 題目id: [選項索引] }`。用題號的話，新人之後調順序或刪題目，
> 舊票就會對到別題去；綁 id 則是「對不到的題目就不顯示」，不會算錯。
> （Firestore 的陣列不能再放陣列，複選題也因此必須包在 map 裡。）

---

### 8. 收禮小幫手（`/butler` ＋ 後台「收禮小幫手」分頁）

> 這是**要另外打開**的功能：`npm run set-pages -- --slug {slug} --enable butler`

婚宴當天在收禮台收禮金、發禮餅用的工具。
它是**另一個網址**、和站台網址無關：

```
https://{網域}/butler#{一串代號}
```

幫忙收禮的親友（通常四五位）點連結、輸入一組**六位數通行碼**就能用，
不必辦 Google 帳號、不必進後台、也看不到出席回覆與悄悄話。

#### 現場長怎樣

畫面和**新人後台是同一套**（同樣的字族、色票、1px 線條與元件），
所以新人看得懂、小幫手也不必重新學。上面三個分頁：

| 分頁 | 做什麼 |
|---|---|
| **收禮台** | 賓客名單。搜尋名字／編號／桌次，點一下就開記帳表單。已收的那幾位帶著「已收」標記、右邊直接寫著收了多少 |
| **紀錄** | 所有人記過的每一筆，新的在最前面。點進去可以改、可以刪 |
| **統計** | 禮金總額、禮餅總盒數、發出禮餅筆數、到場人數、還有幾位沒收到，以及**誰記了多少** |

記帳表單問的就是那幾件事：**禮金金額**（一排常見金額點一下就填好：1200、1600、
2000、2200、2600、3600、6000、12000）、**禮餅發了沒**、**共幾盒**、**共幾人**、**備註**。
盒數與人數是加減按鈕，不用叫鍵盤出來。

名單上沒有的賓客按「**＋ 名單外**」直接記，姓名自己打就好。

每個人第一次用會被問一次「你叫什麼名字」（存在自己手機裡），
之後每一筆都會記下是誰收的 —— 事後對帳時，「誰手上該有多少現金」一看就知道。

> **幾個人同時收也不會打架**：每一筆收禮是資料庫裡自己一份文件，
> 不是塞在同一份裡，所以四五個人同時按儲存不會互相蓋掉。
> 大家的畫面與後台都是即時訂閱：阿華記的那一筆，
> 小真的手機和新人的後台**當下**就看得到，不必等誰把資料交回來。

> **會場網路很爛也沒關係**：Firestore 會把寫入排進手機自己的佇列，
> 斷線時照樣按得下「儲存」，恢復連線自己送出去。
> 頂列那顆小圓點只是告知連線狀態，不會擋住任何操作。

#### 跟後台的關係

只有兩件事，其他完全分開：

| 方向 | 內容 |
|---|---|
| 後台 → butler | **匯入賓客名單**（一份快照） |
| butler → 後台 | 現場記下的**每一筆與統計**，即時出現在後台 |

後台這一側分成三個子分頁：

| 子分頁 | 做什麼 |
|---|---|
| **收禮統計** | 禮金總額、禮餅總盒數、發出禮餅、到場人數、名單未收，以及**誰記了多少** |
| **收禮明細** | 現場記下來的每一筆（桌機是表格、手機是一筆一張卡），可以搜尋、匯出 CSV |
| **連結與名單** | 產生／停用／刪除連結，把賓客名單匯過去 |

> **一組連結都還沒產生時，這個分頁其實什麼都做不了**：統計是 0、明細是空的、
> 名單也匯不出去。所以那時候點「收禮小幫手」會**直接落在「連結與名單」**，
> 而不是一張全是 0 的統計；另外兩個子分頁最上面橫一條提醒，
> 上面就有「產生第一組連結」。（「連結與名單」那一頁本來就有一張完整的空狀態卡，
> 不重複再掛一條。）

> **金額預設是遮起來的**（像網路銀行那樣顯示 `$ ---`），按「顯示金額」才會露出來。
> 婚宴當天這一頁常常就開著擺在收禮台上、或拿在手上給家人看，
> 旁邊經過的人不該一眼看到今天收了多少。
> 這個開關**不會被記住**，每次重新打開後台都回到遮住的狀態；
> 匯出的 CSV 不受影響（要匯出就是要看數字）。

到後台「**收禮小幫手 → 連結與名單**」按「產生新連結」，會拿到一組網址加一組通行碼，
兩個一起傳給幫忙的親友（有一顆「複製連結＋通行碼」直接複製成一則訊息）。

> **通常一場婚禮只要一組**。四五個人共用同一組，統計才會加在一起。
> 真的要分（收禮台一組、送客桌一組）也可以，後台會把所有連結的數字加總。

名單從哪裡來，匯入時自己選：

| 來源 | 帶得到什麼 | 什麼時候用 |
|---|---|---|
| **排桌名單** | 編號（A01）、姓名、桌次、人數、類別、備註 | 有開排桌管理時最推薦，收禮台核對最快 |
| **出席回覆** | 姓名、人數、與新人的關係、備註（桌次會盡量從桌次名單比對補上） | 沒開排桌管理時用 |

> **名單是「匯過去的一份快照」，不是接上去的即時資料。**
> 婚禮當天收禮台要的是「現在這一版」，不該因為新人在休息室回頭調了一下桌次
> 就跟著跳。名單改了就再按一次匯入（整份換掉），**已經記好的收禮不受影響**。
> 說了不來的人不會被匯進去。上限 600 位。

「**停用**」會讓拿著連結的人看到「已停用」、也記不進新的資料，
但紀錄與統計都留著，隨時可以重新啟用 —— 婚禮結束後按一下就好。
「**刪除**」則是連紀錄一起刪掉，要打字確認。

#### 通行碼是真的有用，不是畫面上的一道門

一般的「密碼框」在這套架構下是假的：Firestore 的讀取請求不帶 payload，
Security Rules 沒有辦法驗證使用者輸入的密碼（見下面〈安全性設計〉）。

所以這裡換了個作法 —— **讓通行碼算得出資料在哪裡**：

```
收禮簿的位置 = PBKDF2-SHA256(通行碼, salt = 網址上的代號, 20 萬次)
```

| 拿到的東西 | 結果 |
|---|---|
| 只有連結 | 少了通行碼，算不出位置，讀不到任何東西 |
| 只有通行碼 | 少了連結上的代號，同樣算不出來 |
| 兩個都有 | 才走得到那份資料 |

規則那邊只做一件對應的事：**單筆讀取全開、列出整個集合一律拒絕** ——
能列出集合的話，上面那道門就整個白做了。
20 萬次迭代不是為了防連結被猜到（那串代號有 110 bits，猜不到），
是為了讓「拿到連結之後再慢慢試通行碼」變得不划算。

> **所以連結與通行碼要當成鑰匙看待**：兩個都外流，禮金資料就外流了。
> 傳給幫忙的親友就好，不要貼在群組裡；婚禮結束後順手按「停用」。
> 真正需要綁身分才讀得到的資料（出席回覆、悄悄話）一律不在這裡。

同一支手機開過一次就記住，不必再輸入通行碼 ——
婚宴當天不會有人想輸入第二次。

---

## 素材（照片）怎麼放

**用站台的 slug 當資料夾名稱，把圖丟進去，跑一個指令就好**，
不必一張一張填網址。

### 1. 建立資料夾骨架

```bash
npm run sync-assets -- --init --slug ginny-one-20260919
```

會建好 `gallery/` `exhibition/` `cards/` `cakes/` `seating/` 五個子資料夾，
外加一份說明用的 `README.md`（不會被部署上線）。

### 2. 放圖

```
public/assets/{slug}/
├─ cover.jpg          封面大圖（各頁的背景）
├─ share.jpg          只作社群分享縮圖來源（選填；沒放就用 cover 合成）
├─ og.jpg             ⚙️ 合成好的社群縮圖，由 build-og 產生，不要手改
├─ lobby.jpg          首頁固定背景（圖片）
├─ lobby.mp4          首頁固定背景（影片，選填；放了就優先用影片）
├─ lobby-blur.jpg     大廳背景的模糊版（選填）
├─ gallery/           Moments 相遇之間（首頁上自己的一段）
│   ├─ 01.jpg
│   ├─ 02.jpg
│   └─ 03.jpg
├─ exhibition/        時光展的展品
│   ├─ 01.jpg
│   └─ meta.json      （選填）每張的年份／標題／說明
├─ cards/             婚禮小卡
│   ├─ 01.png
│   └─ meta.json      （選填）卡片名稱／稀有度／描述
├─ cakes/             甜點桌
│   ├─ 01.png
│   └─ meta.json      （選填）甜點名稱／emoji
└─ seating/           桌次圖（找座位那頁下半部）
    ├─ 01.jpg
    └─ meta.json      （選填）每張圖的 title
```

**檔名排序就是顯示順序**，建議用 `01`、`02`、`03` 這種前綴。

| 類型 | 支援格式 |
|---|---|
| 圖片 | `.jpg` `.jpeg` `.png` `.webp` `.gif` `.avif` `.svg` |
| 影片（首頁背景） | `.mp4` `.webm` `.mov` |
| 音樂 | `.mp3` `.m4a` `.aac` `.ogg` `.wav` |

> ⚠️ **同一個名字只留一個副檔名。**
> `cover.jpg` 跟 `cover.jpeg` 同時存在時只會用到 `.jpg`（依上表的順序），
> 換圖換到另外那一個就會「怎麼傳都沒變」。`sync-assets` 會把這種重複
> 單獨列出來（跟「檔名沒對上」分開講），照它說的把多的刪掉就好。

### 背景音樂

把音檔命名成 **`bgm.mp3`**（或上表其他音訊格式）放進站台資料夾，
**跑一次 `npm run sync-assets`**，再 deploy，右下角的音符按鈕就會播它並自動循環。

> ⚠️ **只把檔案丟進資料夾是不夠的。**
> 網頁讀的是 `manifest.json`，沒跑 `sync-assets` 就不會更新，
> 畫面上會繼續播內建的預設音樂。順序是：
> **放檔案 → `npm run sync-assets` → `npx firebase deploy --only hosting`**

檔名不分大小寫（`BGM.MP3` 也認得）。如果檔名沒對上，
`sync-assets` 會直接把「這些檔案不會被使用」列出來，不會安靜地忽略。

- **沒放音檔的站台**會用內建的預設背景音樂 `public/audio/bgm.mp3`，
  全站共用同一首；要換掉整批站台的預設曲目就換這個檔案。
- 連預設音檔都載不起來時（離線、格式不支援），會再退一層到程式即時合成的
  艾爾加〈愛的禮讚〉音樂盒版，不會變成沒聲音。
- 音樂**不會自動播放**，一定要賓客按下按鈕才會響（瀏覽器的規定，擋不掉）。

> ⚠️ **版權**：放自己的音檔前請確認你有權使用。
> 商業用途的婚禮網站播放流行歌是需要授權的，
> 建議用免版稅音樂或公共領域曲目。

### 3. 跑掃描指令

```bash
npm run sync-assets                        # 掃描全部站台
npm run sync-assets -- --slug chen-lin-0315   # 只掃一組
```

會在每個資料夾產生 `manifest.json`，並印出掃到什麼：

```
✅ chen-lin-0315
   封面、大廳背景、照片牆 12 張、時光展 8 張、婚禮小卡 20 張、甜點桌 6 張
```

### 4. 產生社群縮圖並部署

```bash
npm run build-og
npx firebase deploy --only hosting
```

`build-og` 是**分享到 LINE／FB 時看到的那張縮圖**，細節見下一節。

網頁載入時會自動抓 `manifest.json`，把封面、大廳背景、照片牆、
展品、婚禮小卡、甜點全部換成這組新人的素材。
**沒放素材的站台會沿用內建的預設圖，不會壞掉。**

白色教堂版型可在 `manifest.json` 的 `decorations` 設定個別固定裝飾：
`chapelHeroBase`、`chapelHeroShoulder`、`chapelInfoRings`（婚禮資訊戒指）
、`chapelNotePosy`（出席提醒標題上方花束），以及 `chapelCountdownPosy`
（「Until the bells ring」倒數卡上方花束）。設為 `false` 會隱藏裝飾，
設為 `null` 會沿用版型預設；也可指定同站台 `/assets/{slug}/` 內的圖片路徑替換。
替換圖建議使用透明背景。

> 婚禮小卡與時光展還有更上面一層：新人在後台上傳的內容會**整批蓋過**
> 這裡的素材資料夾。素材資料夾適合圖多、想版控的情況；
> 後台適合新人自己隨時換。兩邊都有時以後台為準。

### meta.json：幫圖片加文字說明

放在子資料夾裡，用**檔名（可含或不含副檔名）當 key**：

`public/assets/{slug}/exhibition/meta.json`
```json
{
  "01": { "year": "2019", "title": "第一次見面", "desc": "朋友的聚會上", "act": "第一幕" },
  "02": { "year": "2023", "title": "求婚那天", "desc": "在海邊", "act": "第二幕" }
}
```

`public/assets/{slug}/cards/meta.json`
```json
{
  "01": { "name": "戀愛中的新娘", "rarity": "SSR", "desc": "笑起來有酒窩" },
  "02": { "name": "認真工作的新郎", "rarity": "N" }
}
```

`public/assets/{slug}/cakes/meta.json`
```json
{
  "01": { "name": "草莓千層", "emoji": "🍓" },
  "02": { "name": "抹茶生乳捲", "emoji": "🍵" }
}
```

沒寫 `meta.json` 也能用，只是名稱會變成「小卡 1」「甜點 2」這種預設值。

### 範例資料夾

`public/assets/demo-wedding-2027/` 是一份可以直接照抄的範例
（含三種 `meta.json`）。它被列在 `firebase.json` 的 `ignore` 裡，
**不會被部署上線**，只是留在 repo 當參考。

### 也可以手動指定

`--cover` 與 `--photo` 仍然有效，而且**優先於資料夾掃描的結果**——
Firestore 裡有填就用填的，沒填才用素材資料夾。

建議事先壓到寬度 1600px 以內、單張 300KB 左右；照片牆是 4:5 直式裁切。

### 保留字

以下 slug 不能使用：`admin`、`api`、`www`、`app`、`w`、`s`、`assets`、`static`

---

## 社群分享縮圖（分享到 LINE／FB 時的那張圖）

### 為什麼原本都是工作室的 logo

分享連結時，對方的 App 會派一隻爬蟲來抓 `og:` 標籤，**而爬蟲不執行 JS**。
我們的站台是多租戶的：`firebase.json` 把 `/w/{slug}/...` 全部 rewrite 到
同一份 `index.html`／`invitation.html`，新人資料是 `site-context.js`
在瀏覽器端才填進去的 —— 爬蟲完全看不到。

再加上原本這幾頁沒有 `og:image`，LINE 抓不到圖就退而用 `favicon.png`，
也就是工作室的 logo。所有站台長得一模一樣。

### 解法：建置時就把 HTML 產出來

`npm run build-og` 會針對每個站台，實際寫出

```
public/w/{slug}/index.html        ← /w/{slug}/
public/w/{slug}/invitation.html   ← /w/{slug}/invitation
public/s/{code}.html              ← /s/{code}（短連結也要有，不然前面都白做）
```

各自帶正確的 `og:image`／`og:title`／`og:url`。
**Firebase Hosting 的靜態檔優先權高於 rewrite**，有實體檔就命中它；
沒產過的站台自動走回原本的 `/w/**`，維持現狀不會壞掉。

> 只做大廳與邀請函兩頁 —— 其他頁是進站之後才點的，沒有分享情境。
> 大廳永遠會產（它是最常被分享的那一個網址）；
> 邀請函則跟著 `pages.rsvp` 開關走，關掉的站台不產。

### 要幫哪些站台產？

站台清單是**素材資料夾 ∪ Firestore 的 `slugs` 集合**：

- 兩邊都有 → 用照片合成
- 只有 Firestore（新人還沒給照片）→ 照樣產 HTML，掛共用的 `og-default.jpg`
- 只有資料夾、Firestore 裡沒有 → 會產，但**印出警告**：
  資料夾名稱必須跟 slug 一模一樣，否則賓客走的網址不會命中產出來的檔案

> 沒設 Admin 憑證時讀不到 Firestore，清單就只剩素材資料夾 ——
> 沒放照片的站台會整個被漏掉，連結仍然停在工作室 logo。
> 這是另一個「跑 build-og 前先設好憑證」的理由。

### 縮圖怎麼決定

| 站台資料夾裡有 | 縮圖 |
|---|---|
| `share.jpg` | 用它合成 → `og.jpg` |
| 只有 `cover.jpg` | 用封面合成 → `og.jpg` |
| 都沒有（含沒有素材資料夾的站台） | 指向全站共用的 `/og-default.jpg`（品牌底色 ＋ 置中 logo） |

**`share.jpg` 是給新人指定「跟封面不一樣的分享圖」用的。**
封面常常是直式人像，硬裁成 1200×630 容易切到頭；
想要分享圖用另一張橫式的，就放 `share.jpg`。

合成出來的 1200×630 長這樣：

```
照片鋪底（智慧裁切，會自動對焦到人臉那一區）
  └ 疊一層漸層遮罩壓暗（上淺下深 ＋ 左側再壓一層）
      └ 左下角：文字（見下面「圖上的字」）
      └ 右下角：工作室 logo，切成圓形、外圈一道半透明白邊
```

### 圖上的字：`--text`

```bash
npm run build-og                    # couple（預設）
npm run build-og -- --text latin
npm run build-og -- --text none
```

| 模式 | 圖上的字 | 需要中文字型 | og.jpg 實測大小 |
|---|---|---|---|
| `couple`（預設） | 新人姓名 ＋ `2026.09.19（六）` | 要 | 93,378 bytes |
| `latin` | `WEDDING` ＋ `2026.09.19` | **不用** | 91,393 bytes |
| `none` | 不壓字 | 不用 | 86,669 bytes |

**三種差不到 3KB，所以這是版面問題、不是容量問題。**
真正的差別在建置端：`couple` 需要一份中文字型，
`build-og` 會自動從 Google Fonts 抓 Noto Serif TC（約 10MB）快取在
`scripts/.fontcache/`，只下載一次、不進 git、也不會被部署。
`--text latin` 全是西文與數字，系統內建的襯線字型就夠，**完全不連網**。

> 選 `latin` 不代表看不到新人姓名 —— LINE／FB 的預覽卡本來就會把
> `og:title`（含姓名與日期）顯示在縮圖旁邊。

找不到中文字型時不會整個失敗，會自動降級成 `latin` 並提示。
想指定自己的字型：

```bash
npm run build-og -- --font /path/to/NotoSerifTC.otf
# 或設環境變數 WEDDING_OG_FONT
```

### 新人姓名與日期從哪來

從 Firestore 的 `sites` 文件讀（`groomName`／`brideName`／`coupleTitle`／
`eventDate`／`venueName`），連線方式跟 `create-site.js` 一樣。

**讀不到也不會停下來**：圖與 og 標籤照樣產生，只是不帶姓名，
標題沿用通用文案。要帶姓名就先設好 Admin 憑證：

```bash
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
```

`pages.rsvp` 被關掉的站台不會產邀請函那一份。

### ⚠️ LINE／FB 會把縮圖快取很久

換了照片但網址沒變的話，賓客看到的還是舊圖。
`og:image` 已經自動帶上內容雜湊當版本號（`og.jpg?v=975795ea`），
照片一換版本號就跟著換，新的分享會抓到新圖。

> **已經發出去的舊訊息不會跟著更新**，這是平台行為，改不掉。
> 所以正式發送前先確認縮圖是對的。

### 什麼時候要重跑

- 換了 `share.jpg`／`cover.jpg`
- 改了 `public/index.html`、`public/invitation.html`、`public/shortlink.html`
- 新增站台、改了新人姓名／日期／場地、開關了邀請函那一頁
- 建了新的短連結

不確定的話用 `--check`，它只比對不寫檔，有東西過期就列出來並回傳 exit code 1：

```bash
npm run build-og -- --check
```

### 換掉共用的預設縮圖或 logo

`og-default.jpg` 與圓形 logo 都是從 `public/favicon.png` 現產的，
換掉 `favicon.png` 再重跑 `npm run build-og` 就整批換好，
沒有第二個地方要改。

---

## 站台打不開？先跑診斷

```bash
node scripts/check-site.js --slug ginny-one-20260919
node scripts/check-site.js                    # 不加參數 = 列出全部站台
```

會一路檢查 `slugs` → `sites` → `status` → `pages` → RSVP → `ownerEmails`，
把問題直接指出來，並印出所有可用的網址。

### 兩種「找不到」長得不一樣，先分清楚

| 畫面 | 意思 | 怎麼修 |
|---|---|---|
| **「404 找不到這個頁面」** | Hosting 層級：請求連 `index.html` 都沒進到 | 網域或部署的問題，見下 |
| **「找不到這張邀請函」** | 網頁有載入，但 Firestore 查不到這個站台 | 資料問題，跑上面的診斷指令 |

### Hosting 層級的 404

先用 Firebase 的**預設網域**測，把自訂網域的變因排除掉：

```
https://wedding-22b94.web.app/w/{slug}/
```

- **預設網域打得開、自訂網域不行** → `minato.3udesign.website` 還沒指到這個專案。
  到 Firebase Console → Hosting → 新增自訂網域，照指示在網域商加 A／TXT 記錄。
  新專案是空的，網域不會自己跟過來。
- **兩個都打不開** → hosting 沒部署成功，重跑 `npx firebase deploy --only hosting`。

---

## 匯出 RSVP

有兩條路，看你手邊有什麼：

| 方式 | 需要什麼 | 適合 |
|---|---|---|
| 後台「出席回覆」分頁 | 新人的 Google 帳號 | 平常查看、隨手匯出，新人自己就能做 |
| `npm run export-rsvps` | 管理端金鑰 | 排程、批次，或新人的帳號還沒設好 |

**賓客彼此永遠讀不到別人的回覆** —— 規則只放行 `ownerEmails` 名單內的帳號。

CLI 走 Admin SDK，以服務帳戶連線會略過 Security Rules，不需要任何登入：

```bash
# 印到畫面
node scripts/export-rsvps.js --slug chen-lin-0315

# 存成檔案
node scripts/export-rsvps.js --slug chen-lin-0315 --out chen-lin.csv
```

輸出範例：

```
✅ 匯出完成！
   站台   : 陳彥廷 & 林佳蓉
   回覆數 : 3 筆
   出席   : 2 組・共 5 位
   檔案   : chen-lin.csv
```

CSV 帶 UTF-8 BOM，Excel 直接打開不會亂碼；時間以婚禮當地時區顯示。
欄位依序是：

```
稱呼、是否出席、與新人關係、電話、LINE、Email、
人數、葷食、素食、兒童座椅、飲食習慣、
喜帖、喜帖領取、喜帖郵遞區號、喜帖地址、喜帖 Email、
喜餅、喜餅郵遞區號、喜餅地址、給新人的話、其他備註、回覆時間
```

代號都已經換成中文（`groom` → 男方親友、`paper` → 需要紙本喜帖…），
和後台名單、儀表板上寫的是同一組字。
沒出席的那幾筆，人數與餐點欄位留空而不是填 0 —— 0 會被誤讀成「來了但不吃」。

---

## 短連結

```bash
# 用 slug 自動組網址
node scripts/create-short-link.js --slug chen-lin-0315

# 直接指定目標
node scripts/create-short-link.js --target https://example.com/some/page

# 指定代號
node scripts/create-short-link.js --slug chen-lin-0315 --code abc123
```

代號為 6 碼隨機英數（已排除 `0/o/l/1` 等易混淆字元），建立時用 transaction 確認未撞號。

> **已知限制**：`hits` 欄位目前**不會自動累加**。
> 規則禁止前端寫入 `short/`（否則任何人都能竄改轉址目標），
> 而累加需要伺服器端寫入。若之後真的需要點擊統計，
> 得加一支 Cloud Function 才能做，目前先保留欄位不啟用。

---

## 自訂網域

客人若想用自己的網域（例如 `chen-lin-wedding.com`），
需要到 **Firebase Hosting → 新增自訂網域**逐一手動設定，並請客人在網域商
那邊加上 Firebase 指定的 A／TXT 記錄。10 組以內的規模這樣做是可以接受的。

**不要嘗試 wildcard 子網域方案**（`*.minato.3udesign.website`）：
Firebase Hosting 不支援 wildcard 子網域，做不到。

另外，**Firebase Dynamic Links 已於 2025-08 停止服務**，
本專案的短連結是自建的，沒有用到該服務。

---

## 測試

### Security Rules 測試

```bash
npm run test:rules
```

預期輸出：

```
 Test Files  1 passed (1)
      Tests  19 passed (19)
```

涵蓋：合法 RSVP 可建立、RSVP 不可讀取／修改／刪除、
`sites` 與 `slugs` 不可被前端寫入、夾帶額外欄位會被拒、
`guestCount: 99` 會被拒、過了 `rsvpDeadline` 會被拒、
`rsvpEnabled: false` 與非 `published` 站台會被拒。

### 多頁面站台測試

```bash
npm run test:multipage
```

會種兩組測試站台（一組全開、一組只開 rsvp），用 Chromium 跑完整流程：

```
[1]  每個頁面都能正常載入      # 9 頁 × 載入/siteId/無 console 錯誤
[2]  站內連結已 slug 化        # 沒有殘留 xxx.html
[2b] 新人名字有套進畫面        # 兩組站台各自顯示自己的名字與日期
[3]  頁面開關                  # 未啟用不出現在大廳、直接開網址導回大廳
[4]  祝福牆寫入隔離            # 寫進本站台，另一組看不到
[5]  RSVP 寫入                 # attending 為 boolean、guestCount、meal
[6]  未定回覆                  # maybe → attending:false + tentative:true
[7]  不存在的 slug             # 中文找不到畫面
[8]  手機版無水平捲動          # 含後台（分頁列可橫向滑動）
[9]  素材資料夾自動載入        # manifest、大廳背景、甜點、婚禮小卡、展品
[10] 信箱權限                  # 賓客寫得進、讀不到；舊網址導到後台；後台讀得到
[11] 桌次查詢                  # 名字比對、信件入口
[12] 新人的給你的信             # 專屬詞彙、通用信
[13] Explore 自訂卡片          # 連結型／彈窗型、編號重編
[14] 新人後台                  # Google 登入、外人進不去也寫不進去
[14c] 後台開關表單題目         # 關掉的題目賓客那邊真的不見、儀表板也少一張圖
[15] 後台改大廳文案            # 地點／Dress Code／流程寫回 sites，大廳同步
[16] 後台上傳婚禮小卡與時光展  # 裁切器、預設內容、卡池整批取代、收藏只記 cardId
```

### 收禮小幫手測試

```bash
npm run test:butler
```

用 iPhone 尺寸的 Chromium 跑完整場：

```
[1] 通行碼        # 錯的進不去、對的進得去、網址少了代號直接擋下來
[2] 記一筆禮金    # 搜尋 → 金額捷徑 → 禮餅盒數 → 儲存 → 真的寫進 Firestore
[3] 統計          # 不同小幫手記的加在一起，看得出誰記了多少
[4] 名單外的賓客  # 自己填名字，不會掛到名單上任何一位身上
[5] 停用          # 新人收回連結之後就進不去了
```

> 測試裡的 `deriveBookId()` 用 Node 的 `pbkdf2Sync` 重算一次收禮簿的位置，
> 和瀏覽器端 `js/butler-key.js` 的 `derive()` **必須算出同一個值** ——
> 那一行就是兩邊的契約，改了參數（迭代次數、salt 格式）兩邊要一起改，
> 不然「通行碼對了也進不去」。

### 單頁邀請函測試

```bash
npm run test:e2e
```

會自動寫入測試資料並用 Chromium 跑完整流程，預期全部 ✅：

```
[1]  /w/{slug}/invitation   # 內容、時區、倒數、hashtag，以及「那一頁只剩表單」
                            # 以及「與其他頁共用版型」：導覽列、浮動控制、common.css
[1a] 出席回覆的題目         # 三個出席選項、關係／聯絡方式／喜帖／喜餅、
                            # 條件欄位、葷素連動、兩個「同上」捷徑
[2]  /w/wu-yang-1220        # 另一組 slug，內容互不干擾
[3]  /w/does-not-exist      # 中文找不到畫面，非白畫面且無 console 錯誤
[4]  draft 站台             # 未發布顯示找不到畫面
[4b] RSVP 截止與關閉
[5]  RSVP 送出流程          # 不跳頁、成功狀態、寫入欄位正確、結果卡的兩個出口
[5b] 新人關掉郵寄           # 喜帖與喜餅都不出現郵寄那個選項
[6]  honeypot 擋機器人      # 畫面顯示成功但確認未寫入 Firestore，並逐一驗證新欄位
[8]  短連結 /s/{code}       # 正常轉址、不存在代號、javascript: 協定被擋
[9]  舊的 /rsvp 網址        # 301 導到 /invitation，導過去之後表單正常
[7]  手機版 RWD（375px）    # 無水平捲動
```

### 後台 UI 一致性測試

```bash
npm run test:ui
```

新人後台與收禮小幫手用的是**同一組 `.ad-*` 元件**（規格見
[`docs/UI-SPEC.md`](docs/UI-SPEC.md)）。這一支守的就是那句話：

```
雙軌字體      # 同一顆 .btn／.ad-filter 在兩頁是同一種字
--ink-soft    # 對比修正兩頁一致（5.53:1）
焦點框        # 收禮台也要有，不然鍵盤使用者在那一頁是盲走的
搜尋框        # 八個地方一份 HTML 樣板（type/inputmode/enterkeyhint/
              # autocomplete/aria-label/placeholder 格式）
抽屜          # .ad-drawer 的規格（尺寸、層級、dialog 語意、
              # 遮罩、✕ 的字級、CTA 貼底）
遮罩          # 側欄／彈窗／抽屜全部收在同一支冷灰
```

只需要 hosting emulator，不用 Firestore —— 量的是 CSS 與 HTML 屬性，
頁面停在登入門也跑得完。

### 全部一起跑

```bash
npm run test:all
```

### 本機預覽

```bash
npm run emulators
```

頁面偵測到 `localhost`／`127.0.0.1` 時，**預設會連本機的 Firestore emulator**，
不會碰到正式資料。有兩種用法：

**A. 用 emulator 的假資料試版型**

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
  node scripts/create-site.js --slug test-site --groom 測 --bride 試 \
  --date 2027-01-01 --status published
```

開 <http://127.0.0.1:5000/w/test-site/>

**B. 預覽正式資料庫裡真實的站台** —— 網址加上 `?live=1`

```
http://127.0.0.1:5000/w/你的slug/?live=1
http://127.0.0.1:5000/w/你的slug/cake?live=1
```

沒加 `?live=1` 的話會去讀空的 emulator，你會看到 404 而不是站台內容。
改完模板要上線就跑 `npx firebase deploy --only hosting`。

---

## 安全性設計

權限邊界完全靠 `firestore.rules`，不靠專案隔離：

| 路徑 | read | create | update | delete |
|---|---|---|---|---|
| `sites/{siteId}` | ✅ | ❌ | ❌ | ❌ |
| `sites/{siteId}/rsvps` | ❌ | ✅（需通過驗證） | ❌ | ❌ |
| `sites/{siteId}/rsvpTags` | 只有新人 | 只有新人 | 只有新人 | 只有新人 |
| `sites/{siteId}/wishes` | ✅ | ✅（需通過驗證） | ❌ | ❌ |
| `sites/{siteId}/letters` | 只有 `ownerEmails` 名單內的已驗證 Google 帳號 | ✅（需通過驗證） | ❌ | ❌ |
| `sites/{siteId}/cakes` | ✅ | ✅（需通過驗證） | ❌ | ❌ |
| `sites/{siteId}/quiz` | ✅ | 只有新人 | 只有新人 | 只有新人 |
| `sites/{siteId}/quizVotes` | ✅ | ✅（需通過驗證） | ❌ | 只有新人（重置票數） |
| `sites/{siteId}/collected` | 只能讀自己的 | ✅（需登入且 uid 相符） | ❌ | ❌ |
| `sites/{siteId}/meta/hearts` | ✅ | 只能一次 +1 | | |
| `sites/{siteId}/meta/letterCount` | ✅ | 只能一次 +1 | | |
| `sites/{siteId}/butlerLinks` | 只有新人 | 只有新人 | 只有新人 | 只有新人 |
| `butlers/{bookId}` | ✅ 單筆讀取・**不准列出集合** | 只有新人 | 只有新人 | 只有新人 |
| `butlers/{bookId}/entries` | ✅ | 拿著連結與通行碼的小幫手 | 同左 | 同左／新人 |
| `slugs/{slug}` | ✅ | ❌ | ❌ | ❌ |
| `sampleLikes/{版型}` | ✅ | 任何人，只能是 1 | 任何人，每次只能 +1 | ❌ |
| `short/{code}` | ✅ | ❌ | ❌ | ❌ |

所有寫入都會再檢查：**站台必須是 `published`**，且**該頁面必須是開啟的**。
關掉的頁面連 API 都寫不進去，不只是畫面藏起來而已。

> `butlers/{bookId}` 那兩列是這份表裡唯一不靠 Auth 身分的保護：
> 文件的位置本身是「連結上的代號 ＋ 通行碼」推導出來的，
> 兩樣都有才走得到（見〈收禮小幫手〉）。所以那裡**只放收禮台當下需要的欄位**，
> 需要綁身分才讀得到的資料（出席回覆、悄悄話、排桌草稿）一律不進去。
> `allow list: if false` 是這套設計唯一的單點 —— 能列出集合就等於門沒關。

### 悄悄話信箱：用 Google 帳號保護

`letters` 的讀取由規則檢查 **Google 帳號的已驗證信箱**是否在
`sites.ownerEmails` 名單內。這是伺服器端驗證，前端偽造不了。

```bash
node scripts/create-site.js --slug chen-lin-0315 … \
  --owner-email groom@gmail.com \
  --owner-email bride@gmail.com
```

新人到 `/w/{slug}/admin` 按「用 Google 帳號登入」，
在「悄悄話」分頁讀信；名單內的帳號才進得去，其他人（含賓客）連 API 都讀不到。

- 賓客**寫得進去、讀不出來**
- 祝福牆上的「已有 N 封信」用另一個公開計數器 `meta/letterCount`，
  只看得到數量、看不到內容
- 沒設定 `--owner-email` 的站台，後台會直接說「還沒設定新人的 Google 信箱」

> **為什麼不用密碼？**
> Firestore 的讀取請求不帶 payload，規則無法驗證「使用者輸入的密碼」。
> 密碼門只能擋住畫面，資料仍可透過 API 取得，等於沒有保護。
> 要真的保密就必須用 Auth 身分，所以這裡改成 Google 登入。

RSVP 建立時必須全數通過：

- 欄位集合必須落在允許清單內，不可夾帶額外欄位
- 核心欄位（`name` `attending` `guestCount` `dietaryNote` `message` `createdAt`）必填，
  其餘一律選填，舊版表單送出的回覆仍然收得下
- `name` 為 string，長度 1–40
- `attending` 為 boolean
- `guestCount` 為 int，1–10
- `dietaryNote`、`message`、`note` 為 string，長度 ≤ 300
- `relation`／`cardType`／`cardDelivery`／`giftDelivery` 只收列舉值
- `mealMeat`／`mealVeg`／`childSeat` 為 int，0–10
- `cardZip`／`giftZip` ≤ 10 字，`cardAddress`／`giftAddress` ≤ 200 字
- `contactPhone` ≤ 30 字、`contactLine` ≤ 60 字、`contactEmail`／`cardEmail` ≤ 120 字
- `createdAt` 必須等於 `request.time`（防止偽造時間）
- 對應的 `sites/{siteId}` 存在、`status == "published"`、`rsvpEnabled == true`
- 尚未超過 `rsvpDeadline`

> 規則不驗「選了郵寄就一定要有地址」這類跨欄位條件 ——
> 那等於把整份表單邏輯複製一份到規則裡，日後兩邊會走鐘。
> 這些檢查在 `public/js/rsvp-form.js` 送出前擋好。

所有寫入 `sites`／`slugs`／`short` 的操作都走 **Admin SDK**（`scripts/` 底下的腳本），
Admin SDK 以服務帳戶連線，會略過 Security Rules，因此不需要為管理端在規則裡開後門。

前端另有 honeypot 隱藏欄位擋機器人：機器人填了該欄位時，
畫面照樣顯示成功，但實際不寫入資料庫。
