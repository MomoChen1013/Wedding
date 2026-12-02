#!/usr/bin/env node
/* ============================================================
   set-pages.js — 修改「已經建好」的站台要開哪些頁面
   ------------------------------------------------------------
   建站時可以用 create-site.js 的 --pages 決定；
   站台建好之後要改，就用這支（也可以直接去 Firebase Console 改，
   但 pages 是一個 map，手動一格一格點很容易打錯字）。

   用法範例：
     # 只留抽小卡，其他全關（--pages 是整組覆蓋）
     node scripts/set-pages.js --slug ginny-one-20260919 --pages draw

     # 在現有設定上加減
     node scripts/set-pages.js --slug ginny-one-20260919 --disable quiz --enable rsvp

     # 只想看目前設定，不要改
     node scripts/set-pages.js --slug ginny-one-20260919 --dry-run

     # 順便補上新人後台的可用帳號（整組覆蓋，可重複給）
     node scripts/set-pages.js --slug ginny-one-20260919 \
       --owner-email groom@gmail.com --owner-email bride@gmail.com

     # 打開／關掉「賓客標籤」（配合排桌次用的進階功能，預設是關的）
     node scripts/set-pages.js --slug ginny-one-20260919 --guest-tags on

     # 打開「排桌管理」後台（沒有自己的網址，只是後台多一個分頁）
     # 排桌會用到標籤分組，通常兩個一起開
     node scripts/set-pages.js --slug ginny-one-20260919 \
       --enable seatingPlan --guest-tags on

     # 打開「入場登入」：賓客要先報上名來才進得了大廳
     # （預設是關的 —— 一進來就是大廳，要署名的動作才當場問名字。
     #   想做成「簽到簿」式的婚禮網站才需要打開這一項）
     node scripts/set-pages.js --slug ginny-one-20260919 --entry-login on

     # 打開「多活動」：這場婚禮不只一場（文訂／迎娶／證婚／婚宴／派對）
     # 打開之後後台才會長出「婚禮流程」，活動由新人自己維護
     node scripts/set-pages.js --slug ginny-one-20260919 --multi-event on

     # 關掉邀請函送出後的「回婚禮大廳」按鈕
     node scripts/set-pages.js --slug ginny-one-20260919 --rsvp-return-home off

   參數：
     --slug          必填，要修改的站台代稱
     --pages         逗號分隔的完整清單，沒列到的一律關掉
                     （seatingPlan 也吃這一組，它是後台功能不是頁面）
     --enable        加開某頁；可重複給多次
     --disable       關掉某頁；可重複給多次
     --owner-email   重設後台可用帳號；可重複給多次
     --guest-tags    on／off，賓客標籤功能的總開關（新人自己改不動）
     --entry-login   on／off，大廳入場登入（填名字才進得去）的總開關。
                     **預設 off**：賓客直接進大廳，需要名字的動作
                     （寫祝福、投一封信、送甜點）才從畫面下方當場問
     --multi-event   on／off，多活動的總開關（新人自己改不動）；
                     打開之後後台「婚禮資訊」才會長出「婚禮流程」分頁。
                     ⚠️ 打開不等於前台變複雜 —— 只要新人只留一個活動，
                     大廳與邀請函仍然是現在的單一活動樣子
     --rsvp-return-home on／off，控制邀請函送出回覆後是否顯示「回婚禮大廳」
     --dry-run       只印出結果，不寫入資料庫
     --project       覆寫 Firebase 專案 ID

   ▸ 這是改資料不是改程式，存檔後重新整理網頁就生效，
     不需要重新 firebase deploy。

   ▸ 舊站台如果根本沒有 pages 這個欄位，前端與安全規則都會
     當成「全部開啟」。所以第一次跑這支的起點是「全開」，
     跑完才會真的寫進一組明確的開關。

   連線方式與 create-site.js 相同（Admin SDK ／ emulator）。
============================================================ */

import { parseArgs } from 'node:util';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { resolveBaseUrl } from './site-url.js';
import { OPTIONAL_PAGES, ADMIN_PAGES, ALL_PAGE_KEYS, resolvePages, labelOf,
         isUnreleased } from './site-pages.js';

function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      slug:          { type: 'string' },
      pages:         { type: 'string' },
      enable:        { type: 'string', multiple: true },
      disable:       { type: 'string', multiple: true },
      'owner-email': { type: 'string', multiple: true },
      'guest-tags':  { type: 'string' },
      'entry-login': { type: 'string' },
      'multi-event': { type: 'string' },
      'rsvp-return-home': { type: 'string' },
      'dry-run':     { type: 'boolean', default: false },
      base:          { type: 'string' },
      project:       { type: 'string' },
    },
  });
  return values;
}

/* 讀出目前的開關；沒有 pages 欄位就視為全開，
   跟前端 site-context.js 和 firestore.rules 的行為一致 */
function currentPages(site) {
  const raw = site.pages && typeof site.pages === 'object' ? site.pages : null;
  return Object.fromEntries(
    ALL_PAGE_KEYS.map((k) => [k, raw ? raw[k] === true : true])
  );
}

function onKeys(pages) {
  return ALL_PAGE_KEYS.filter((k) => pages[k]);
}

async function main() {
  const values = parseCliArgs(process.argv.slice(2));
  if (!values.slug) {
    console.error('❌ 請用 --slug 指定要修改的站台');
    console.error('   例：node scripts/set-pages.js --slug ginny-one-20260919 --pages draw');
    process.exit(1);
  }

  const initOptions = { projectId: values.project || process.env.GOOGLE_CLOUD_PROJECT };
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    initOptions.credential = applicationDefault();
  }
  initializeApp(initOptions);

  const db = getFirestore();
  const slugSnap = await db.collection('slugs').doc(values.slug).get();
  if (!slugSnap.exists) {
    throw new Error(`找不到 slug「${values.slug}」，用 npm run check-site 看看有哪些站台`);
  }
  const siteId = slugSnap.data().siteId;
  const siteRef = db.collection('sites').doc(siteId);
  const siteSnap = await siteRef.get();
  if (!siteSnap.exists) {
    throw new Error(`slug「${values.slug}」指向一個不存在的站台（sites/${siteId}）`);
  }
  const site = siteSnap.data();

  const before = currentPages(site);
  const hadPagesField = site.pages && typeof site.pages === 'object';

  const owners = values['owner-email']
    ? values['owner-email'].map((e) => e.trim().toLowerCase()).filter(Boolean)
    : null;
  owners?.forEach((e) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      throw new Error(`--owner-email 「${e}」看起來不是有效的信箱`);
    }
  });

  /* 這些總開關由我們管理，新人不能在後台更改。 */
  const guestTags  = parseSwitch(values['guest-tags'], '--guest-tags');
  const entryLogin = parseSwitch(values['entry-login'], '--entry-login');
  const multiEvent = parseSwitch(values['multi-event'], '--multi-event');
  const rsvpReturnHome = parseSwitch(
    values['rsvp-return-home'], '--rsvp-return-home',
  );

  const touchesPages =
    values.pages !== undefined || values.enable?.length || values.disable?.length;

  if (!touchesPages && !owners && guestTags === null && entryLogin === null
      && multiEvent === null && rsvpReturnHome === null) {
    /* 什麼都沒指定就當成查詢 */
    console.log(`站台：${values.slug}（siteId: ${siteId}）`);
    console.log(hadPagesField ? '' : '⚠️ 這個站台還沒有 pages 欄位，目前等於「全部開啟」。');
    printPages(before);
    console.log(`   ${padDisplay('賓客標籤（排桌次用）', 28)}${
      site.guestTagsEnabled === true ? '✅ 開' : '⛔ 關'}`);
    console.log(`   ${padDisplay('入場登入（填名字進場）', 28)}${
      site.entryLoginEnabled === true ? '✅ 開' : '⛔ 關（預設）'}`);
    console.log(`   ${padDisplay('多活動（婚禮流程）', 28)}${
      site.multiEventEnabled === true ? '✅ 開' : '⛔ 關'}${
      Array.isArray(site.events) && site.events.length
        ? `（目前 ${site.events.length} 個活動）` : ''}`);
    const returnHomeLabel = site.rsvpReturnHomeEnabled === false
      ? '⛔ 關'
      : site.rsvpReturnHomeEnabled === true ? '✅ 開' : '✅ 開（預設）';
    console.log(`   ${padDisplay('邀請函回婚禮大廳按鈕', 28)}${returnHomeLabel}`);
    console.log('\n加上 --pages／--enable／--disable／--guest-tags／--entry-login'
              + '／--multi-event／--rsvp-return-home 才會實際修改。');
    return;
  }

  /* --pages 沒給的話，從「目前的設定」加減，而不是從預設值 */
  const after = touchesPages ? resolvePages(values, onKeys(before)) : before;

  console.log(`站台：${values.slug}（siteId: ${siteId}）`);
  if (!hadPagesField && touchesPages) {
    console.log('ℹ️ 這個站台原本沒有 pages 欄位（等於全開），這次會寫入明確的開關。');
  }
  console.log('');
  printPages(after, before);

  if (owners) {
    console.log('');
    console.log(`   後台可用 : ${owners.length ? owners.join('、') : '（清空，將沒有人進得去）'}`);
    if (Array.isArray(site.ownerEmails) && site.ownerEmails.length) {
      console.log(`   （原本   : ${site.ownerEmails.join('、')}）`);
    }
  } else if (!Array.isArray(site.ownerEmails) || !site.ownerEmails.length) {
    console.log('');
    console.log('⚠️ 這個站台沒有 ownerEmails，新人後台目前沒有人進得去。');
    console.log('   要修的話加上 --owner-email 新人的Gmail');
  }

  if (guestTags !== null) {
    console.log('');
    console.log(`   ${padDisplay('賓客標籤（排桌次用）', 28)}${guestTags ? '✅ 開' : '⛔ 關'}${
      site.guestTagsEnabled === guestTags ? '' : (guestTags ? '  ← 這次打開' : '  ← 這次關掉')}`);
  }

  if (entryLogin !== null) {
    console.log('');
    console.log(`   ${padDisplay('入場登入（填名字進場）', 28)}${entryLogin ? '✅ 開' : '⛔ 關'}${
      (site.entryLoginEnabled === true) === entryLogin
        ? '' : (entryLogin ? '  ← 這次打開' : '  ← 這次關掉')}`);
    if (!entryLogin) {
      console.log('     大廳不再出現入場畫面；寫祝福、送甜點時才會當場問名字（這是預設）。');
    } else {
      console.log('     賓客要先填名字才進得了大廳；子頁也會把沒報到的人請回大廳。');
    }
  }

  if (multiEvent !== null) {
    const events = Array.isArray(site.events) ? site.events : [];
    console.log('');
    console.log(`   ${padDisplay('多活動（婚禮流程）', 28)}${multiEvent ? '✅ 開' : '⛔ 關'}${
      site.multiEventEnabled === multiEvent
        ? '' : (multiEvent ? '  ← 這次打開' : '  ← 這次關掉')}`);
    if (multiEvent) {
      console.log('     後台「婚禮資訊」會長出「婚禮流程」，活動由新人自己新增。');
      console.log('     只留一個活動時，大廳與邀請函仍然是現在的單一活動樣子。');
    } else if (events.length > 1) {
      /* 關掉只是收起後台入口，events 一個字都不會動 —— 但前台會退回
         單一活動路徑，等於那幾個活動在賓客眼中消失了。這要講出來。 */
      console.log(`     ⚠️ 這個站台目前有 ${events.length} 個活動，資料不會被刪除，`);
      console.log('        但賓客只會看到主要活動（婚宴）。要保留就先別關。');
    }
  }

  if (rsvpReturnHome !== null) {
    console.log('');
    console.log(`   ${padDisplay('邀請函回婚禮大廳按鈕', 28)}${
      rsvpReturnHome ? '✅ 開' : '⛔ 關'}${
      (site.rsvpReturnHomeEnabled !== false) === rsvpReturnHome
        ? '' : (rsvpReturnHome ? '  ← 這次打開' : '  ← 這次關掉')}`);
  }

  if (values['dry-run']) {
    console.log('\n（--dry-run，沒有寫入資料庫）');
    return;
  }

  const patch = { updatedAt: FieldValue.serverTimestamp() };
  if (touchesPages) patch.pages = after;
  if (owners) patch.ownerEmails = owners;
  if (guestTags !== null) patch.guestTagsEnabled = guestTags;
  if (entryLogin !== null) patch.entryLoginEnabled = entryLogin;
  if (multiEvent !== null) patch.multiEventEnabled = multiEvent;
  if (rsvpReturnHome !== null) patch.rsvpReturnHomeEnabled = rsvpReturnHome;
  await siteRef.update(patch);

  console.log('\n✅ 已更新，重新整理網頁就會生效（不用重新 deploy）。');
  console.log(`   ${resolveBaseUrl(values.base)}/w/${values.slug}/`);
}

/* on／off 開關：沒給就回 null（代表這次不動它） */
function parseSwitch(raw, flag) {
  if (raw === undefined) return null;
  const v = String(raw).trim().toLowerCase();
  if (!['on', 'off', 'true', 'false'].includes(v)) {
    throw new Error(`${flag} 只接受 on 或 off`);
  }
  return v === 'on' || v === 'true';
}

/* 中日文字在終端機佔兩格，padEnd 會算錯，自己補空白才對得齊 */
function padDisplay(text, width) {
  let w = 0;
  for (const ch of text) w += /[⺀-￯]/.test(ch) ? 2 : 1;
  return text + ' '.repeat(Math.max(0, width - w));
}

/* 印出開關；有 before 就標出這次的變化 */
function printPages(after, before) {
  const line = (key) => {
    /* 關著的還要分兩種：新人在後台看得到鎖頭（可加購），還是完全看不到。
       這裡把它印出來，才不會改完之後還要去猜新人會看到什麼。 */
    const mark = after[key]
      ? '✅ 開'
      : (isUnreleased(key) ? '⛔ 關（還沒開放，後台看不到）' : '🔒 關（可加購，後台有鎖頭）');
    let change = '';
    if (before && before[key] !== after[key]) {
      change = after[key] ? '  ← 這次打開' : '  ← 這次關掉';
    }
    console.log(`   ${padDisplay(labelOf(key), 28)}${mark}${change}`);
  };

  console.log(`   ${padDisplay('大廳（首頁）', 28)}✅ 開（永遠開啟）`);
  OPTIONAL_PAGES.forEach(line);

  /* 後台功能沒有自己的網址，和賓客看得到的頁面分開列，才不會被誤會成「多一頁」 */
  console.log('   ── 只在新人後台出現 ──');
  ADMIN_PAGES.forEach(line);
}

main().catch((err) => {
  console.error(`❌ 修改失敗：${err.message}`);
  process.exit(1);
});
