#!/usr/bin/env node
/* ============================================================
   sync-assets.js — 掃描各站台的素材資料夾，產生 manifest.json
   ------------------------------------------------------------
   用法：
     node scripts/sync-assets.js                          # 掃描全部站台
     node scripts/sync-assets.js --slug ginny-one-20260919
     node scripts/sync-assets.js --init --slug 新的slug    # 建立空的資料夾骨架

   資料夾長這樣（資料夾名稱＝站台的 slug）：

     public/assets/{slug}/
       cover.jpg              封面大圖；也作為大廳與子頁背景的預設圖片
       share.jpg              社群分享縮圖的來源（選填；沒放就用 cover）
       lobby.jpg              首頁固定背景（圖片）
       lobby.mp4              首頁固定背景（影片；放了就優先用影片）
       lobby-blur.jpg         大廳背景的模糊版（選填）
       paper.jpg              korean 版型的紙質紋理（選填，可平鋪）
       deco.png               korean／forest 的植物線稿（選填，透明底）
       bgm.mp3                背景音樂（沒放就用內建預設 public/audio/bgm.mp3）
       gallery/               照片牆
         01.jpg  02.jpg …
       exhibition/            戀愛時光的展品
         01.jpg …
         meta.json            選填，每張的年份／標題／說明
       cards/                 婚禮小卡（抽小卡的卡池）
         01.png …
         meta.json            選填，卡片名稱／稀有度／描述
       cakes/                 甜點桌
         01.png …
         meta.json            選填，甜點名稱／emoji
       seating/               桌次圖（賓客查桌次那頁下半部）
         01.jpg …
         meta.json            選填，每張圖的 title

   跑完會在 public/assets/{slug}/manifest.json 產生清單，
   網頁載入時會自動抓，不必手動一張一張填網址。

   manifest.decorations 可客製白色教堂固定裝飾：
   chapelHeroBase、chapelHeroShoulder、chapelInfoRings、chapelNotePosy、
   chapelCountdownPosy
   可設為 false 隱藏、null 沿用版型預設，或填入同站台 /assets/{slug}/
   內的圖片路徑替換。sync-assets 會保留這個手動設定。

   ▸ 檔名排序即顯示順序，建議用 01、02、03 這種前綴。
   ▸ meta.json 是「選填」的說明檔，格式見 README。
   ▸ 換圖或加圖之後記得重新 deploy hosting 才會生效。
============================================================ */

import { parseArgs } from 'node:util';
import { readdirSync, existsSync, statSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSETS_ROOT = fileURLToPath(new URL('../public/assets/', import.meta.url));

/* 順序有意義：同一個名字有好幾種副檔名時，排在前面的優先
   （cover.jpg 與 cover.jpeg 並存時固定用 .jpg，不看資料夾的排列順序） */
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.svg'];
const VIDEO_EXTS = ['.mp4', '.webm', '.mov'];
const AUDIO_EXTS = ['.mp3', '.m4a', '.aac', '.ogg', '.wav'];

const IMAGE_EXT = new Set(IMAGE_EXTS);
const VIDEO_EXT = new Set(VIDEO_EXTS);
const AUDIO_EXT = new Set(AUDIO_EXTS);

/* 單張圖片的「特別檔名」→ manifest 的欄位 */
const SINGLE_FILES = {
  cover: 'cover',
  lobby: 'lobby',
  'lobby-blur': 'lobbyBlur',
  /* 社群分享縮圖的來源。沒放就由 build-og.js 沿用 cover，
     想讓分享出去的圖跟封面不一樣時才需要另外放 */
  share: 'share',
  /* korean 版型的紙質紋理（可平鋪的淡色紋理；只有 korean 會用） */
  paper: 'paper',
  /* korean／forest 的植物線稿。沒放就用程式畫的預設線稿（會慢慢長出來）；
     放了就用新人自己的圖（建議透明底 png 或 svg 線稿） */
  deco: 'deco',
};

/* scripts/build-og.js 產生的檔案。
   不是新人放的素材，所以不列進 manifest，也不該被當成「檔名沒對上」 */
const GENERATED_FILES = new Set(['og']);

/* 版型自己的圖：CSS 直接寫死路徑吃它，不經過 manifest
   （例如 public/css/lobby-korean.css 的 .rsvp-cta 吃 rsvp-satin）。
   換圖只要覆蓋同一個檔名，所以這些也不該被當成「檔名沒對上」。 */
const TEMPLATE_FILES = new Set(['rsvp-satin']);

/* 單支影片的「特別檔名」→ manifest 的欄位（首頁固定背景用） */
const SINGLE_VIDEOS = {
  lobby: 'lobbyVideo',
};

/* 單支音檔的「特別檔名」→ manifest 的欄位（背景音樂） */
const SINGLE_AUDIO = {
  bgm: 'bgm',
};

/* 子資料夾 → manifest 的欄位 */
const FOLDERS = {
  gallery: 'gallery',
  exhibition: 'exhibition',
  cards: 'cards',
  cakes: 'cakes',
  seating: 'seating',
};

function isImage(name) {
  return IMAGE_EXT.has(extname(name).toLowerCase());
}

function isVideo(name) {
  return VIDEO_EXT.has(extname(name).toLowerCase());
}

function isAudio(name) {
  return AUDIO_EXT.has(extname(name).toLowerCase());
}

/* 依檔名自然排序：01 < 02 < 10（而不是字串排序的 1 < 10 < 2） */
function naturalSort(a, b) {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

function listImages(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir).filter(isImage).sort(naturalSort);
}

/* 讀取選填的 meta.json；壞掉就當作沒有，不要讓整個流程停下來 */
function readMeta(dir) {
  const file = join(dir, 'meta.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.warn(`   ⚠️ ${file} 不是有效的 JSON，已略過：${err.message}`);
    return {};
  }
}

/* 把一個子資料夾整理成 [{ src, ...meta }]
   meta.json 可以用檔名（含或不含副檔名）當 key 描述每張圖 */
function buildList(slug, folder, key) {
  const dir = join(ASSETS_ROOT, slug, folder);
  const files = listImages(dir);
  if (!files.length) return [];

  const meta = readMeta(dir);
  return files.map((file, i) => {
    const stem = basename(file, extname(file));
    const info = meta[file] || meta[stem] || {};
    return {
      src: `/assets/${slug}/${folder}/${file}`,
      order: i + 1,
      ...info,
    };
  });
}

/* 找出所有叫這個名字的檔案（不分大小寫：BGM.mp3、Cover.JPG 都認得）。
   回傳的第一個就是會用的那一個：先照 exts 的順序，同副檔名再照檔名排。
   之所以要「全部」而不是「第一個」—— cover.jpg 與 cover.jpeg 並存時，
   沒被選上的那個以前會混進「檔名沒對上」的清單，
   讓人以為檔名打錯，其實是重複，方向完全相反。 */
function matchStem(files, stem, exts) {
  const rank = (f) => {
    const i = exts.indexOf(extname(f).toLowerCase());
    return i === -1 ? exts.length : i;
  };
  return files
    .filter((f) => basename(f, extname(f)).toLowerCase() === stem.toLowerCase())
    .sort((a, b) => rank(a) - rank(b) || naturalSort(a, b));
}

function buildManifest(slug) {
  const dir = join(ASSETS_ROOT, slug);
  /* 不放時間戳記：內容沒變時重跑不會產生 git 差異，
     才不會在 pull 的時候擋路 */
  const manifest = { slug };
  const manifestFile = join(dir, 'manifest.json');
  if (existsSync(manifestFile)) {
    const previous = JSON.parse(readFileSync(manifestFile, 'utf8'));
    if (previous && typeof previous === 'object' && previous.decorations) {
      /* 版型裝飾客製設定不是由素材掃描產生；保留它，避免同步素材時覆蓋。 */
      manifest.decorations = previous.decorations;
    }
  }
  const used = new Set();

  const duplicates = [];

  const take = (files, map, exts) => {
    for (const [stem, field] of Object.entries(map)) {
      const [hit, ...extra] = matchStem(files, stem, exts);
      if (!hit) continue;
      manifest[field] = `/assets/${slug}/${hit}`;
      used.add(hit);
      /* 重複的也算「認得」：它不是檔名沒對上，是同一個名字放了好幾份 */
      for (const f of extra) used.add(f);
      if (extra.length) duplicates.push({ hit, extra });
    }
  };

  const rootFiles  = readdirSync(dir).filter(isImage);
  const rootVideos = readdirSync(dir).filter(isVideo);
  const rootAudio  = readdirSync(dir).filter(isAudio);

  take(rootFiles,  SINGLE_FILES,  IMAGE_EXTS);   /* 封面、大廳背景 */
  take(rootVideos, SINGLE_VIDEOS, VIDEO_EXTS);   /* 首頁背景影片 */
  take(rootAudio,  SINGLE_AUDIO,  AUDIO_EXTS);   /* 背景音樂 */

  manifest._duplicates = duplicates;

  /* 檔名沒對上的素材會被忽略，這是最容易踩的坑，明確講出來 */
  manifest._ignored = [...rootFiles, ...rootVideos, ...rootAudio]
    .filter((f) => !used.has(f))
    .filter((f) => {
      const stem = basename(f, extname(f)).toLowerCase();
      return !GENERATED_FILES.has(stem) && !TEMPLATE_FILES.has(stem);
    });

  /* 子資料夾 */
  for (const [folder, field] of Object.entries(FOLDERS)) {
    const list = buildList(slug, folder, field);
    if (list.length) manifest[field] = list;
  }

  return manifest;
}

function describe(manifest) {
  const bits = [];
  for (const [key, label] of [
    ['cover', '封面'], ['lobby', '首頁背景圖'], ['lobbyVideo', '首頁背景影片'],
    ['lobbyBlur', '大廳模糊背景'], ['bgm', '背景音樂'],
    ['paper', '紙質紋理'], ['deco', '植物線稿'],
  ]) {
    if (manifest[key]) bits.push(label);
  }
  for (const [key, label] of [
    ['gallery', '照片牆'], ['exhibition', '戀愛時光'],
    ['cards', '婚禮小卡'], ['cakes', '甜點桌'], ['seating', '桌次圖'],
  ]) {
    if (manifest[key]) bits.push(`${label} ${manifest[key].length} 張`);
  }
  return bits.length ? bits.join('、') : '（資料夾是空的）';
}

/* 建立一份空的資料夾骨架，讓客戶的圖直接丟進來就好 */
function initFolder(slug) {
  const dir = join(ASSETS_ROOT, slug);
  if (existsSync(dir)) {
    console.log(`ℹ️  public/assets/${slug}/ 已經存在，只補上缺少的子資料夾。`);
  }
  mkdirSync(dir, { recursive: true });

  for (const folder of Object.keys(FOLDERS)) {
    const sub = join(dir, folder);
    mkdirSync(sub, { recursive: true });
    /* git 不會追蹤空資料夾，放個佔位檔；部署時會被 ignore 掉 */
    const keep = join(sub, '.gitkeep');
    if (!existsSync(keep)) writeFileSync(keep, '', 'utf8');
  }

  const readme = join(dir, 'README.md');
  if (!existsSync(readme)) {
    writeFileSync(readme, `# ${slug} 的素材

把檔案放進來之後，在專案根目錄執行：

    npm run sync-assets -- --slug ${slug}
    npm run build-og -- --slug ${slug}
    npx firebase deploy --only hosting

## 放這一層（檔名要一模一樣，副檔名不拘）

| 檔名 | 用途 |
|---|---|
| \`cover.jpg\` | 封面大圖；大廳與子頁背景也會使用（子頁有專屬素材時依頁面類型優先） |
| \`share.jpg\` | **只用於** LINE／FB 分享縮圖（選填，沒放就用 \`cover\` 合成） |
| \`lobby.jpg\` | 首頁固定背景（圖片） |
| \`lobby.mp4\` | 首頁固定背景（影片，放了就優先用影片） |
| \`bgm.mp3\` | 背景音樂，沒放就用內建的預設背景音樂 |

## 放進子資料夾（檔名排序＝顯示順序，建議 01、02、03）

| 資料夾 | 用途 |
|---|---|
| \`gallery/\` | 照片牆 |
| \`exhibition/\` | 戀愛時光的展品 |
| \`cards/\` | 婚禮小卡（抽小卡） |
| \`cakes/\` | 甜點桌 |
| \`seating/\` | 桌次圖 |

子資料夾可以放選填的 \`meta.json\` 補上文字，用檔名當 key：

\`\`\`json
{ "01": { "year": "2019", "title": "第一次見面", "desc": "朋友的聚會上" } }
\`\`\`

沒放的部分會用內建預設，不會壞掉。

## 抽小卡的婚禮小卡（\`cards/\`）

### 1. 卡圖放哪裡

放進 \`cards/\`，檔名建議 \`01\`、\`02\`、\`03\`…（檔名排序＝卡片順序）：

    public/assets/${slug}/cards/
      01.jpg
      02.jpg
      03.png
      meta.json

・副檔名可用 \`.jpg\` \`.jpeg\` \`.png\` \`.webp\` \`.gif\` \`.avif\` \`.svg\`
・建議直式 2:3、800×1200 以上
・\`meta.json\` 不是圖片，不會被當成一張卡
・**只要 \`cards/\` 裡有任何一張圖，抽小卡頁就整批用它**（全有或全無，不會混在一起）
・這裡與後台都沒有卡片時，抽小卡頁的按鈕會停用，底下寫「等待新人上傳照片」（沒有內建的範例卡）

### 2. 改文字說明與星級

在 \`cards/meta.json\` 裡用檔名當 key（含不含副檔名都可以）：

\`\`\`json
{
  "01": { "name": "求婚那天", "rarity": "SSR", "desc": "手抖到快拿不穩戒指" },
  "02": { "name": "第一次一起旅行", "rarity": "R" },
  "03": { "name": "看海的下午", "rarity": "N" }
}
\`\`\`

| 欄位 | 說明 | 沒填的話 |
|---|---|---|
| \`name\` | 卡名，顯示在卡片下方 | 變成「小卡 1」「小卡 2」… |
| \`rarity\` | 星級：\`SSR\` / \`SR\` / \`R\` / \`N\` | 當作 \`N\` |
| \`desc\` | 一句話說明，顯示在大卡下方的小紙條 | 不顯示小紙條 |

### 3. 星級會影響什麼

・\`SSR\`、\`SR\`：卡面有彩虹光膜，抽到時放煙火
・\`R\`、\`N\`：一般卡，沒有光膜也沒有煙火
・**每張卡被抽中的機率都一樣**。想做「越稀有越難抽」，就讓高星級的卡少放幾張、\`N\` 卡多放幾張

### 4. 改完記得重跑

\`\`\`
npm run sync-assets -- --slug ${slug}
npx firebase deploy --only hosting
\`\`\`

\`meta.json\` 改字、改星級也一樣要重跑一次 \`sync-assets\`，因為網頁讀的是產生出來的 \`manifest.json\`。
`, 'utf8');
  }

  console.log(`✅ 已建立 public/assets/${slug}/`);
  console.log('   gallery/  exhibition/  cards/  cakes/  seating/');
  console.log('   放好檔案後再跑一次（不加 --init）產生清單。');
}

function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      slug: { type: 'string' },
      init: { type: 'boolean', default: false },
    },
  });

  if (values.init) {
    if (!values.slug) {
      console.error('❌ --init 需要搭配 --slug 指定站台代稱');
      process.exit(1);
    }
    initFolder(values.slug);
    return;
  }

  if (!existsSync(ASSETS_ROOT)) {
    console.error(`❌ 找不到素材資料夾：${ASSETS_ROOT}`);
    process.exit(1);
  }

  let slugs = readdirSync(ASSETS_ROOT)
    .filter((name) => statSync(join(ASSETS_ROOT, name)).isDirectory())
    .filter((name) => !name.startsWith('.') && name !== 'e2e')
    .sort();

  if (values.slug) {
    if (!slugs.includes(values.slug)) {
      console.error(`❌ 找不到資料夾：public/assets/${values.slug}/`);
      console.error(`   目前有：${slugs.join('、') || '（沒有任何站台資料夾）'}`);
      process.exit(1);
    }
    slugs = [values.slug];
  }

  if (!slugs.length) {
    console.log('沒有找到任何站台素材資料夾。');
    console.log('建立 public/assets/{slug}/ 並放進圖片後再跑一次。');
    return;
  }

  /* 提示文字直接從對照表長出來，才不會改了對照表卻忘了改說明 */
  const rootNames = [...new Set([
    ...Object.keys(SINGLE_FILES), ...Object.keys(SINGLE_VIDEOS), ...Object.keys(SINGLE_AUDIO),
  ])].join(' / ');

  for (const slug of slugs) {
    const manifest = buildManifest(slug);
    const ignored = manifest._ignored || [];
    const duplicates = manifest._duplicates || [];
    delete manifest._ignored;
    delete manifest._duplicates;

    writeFileSync(
      join(ASSETS_ROOT, slug, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    console.log(`✅ ${slug}`);
    console.log(`   ${describe(manifest)}`);

    /* 重複要先講：換了圖卻沒變，十之八九是吃到同名的另一個副檔名 */
    for (const { hit, extra } of duplicates) {
      console.log(`   ⚠️ 同一個名字放了好幾個檔案：只會用 ${hit}，${extra.join('、')} 不會被用到。`);
      console.log(`      換圖請直接覆蓋 ${hit}，或把多出來的那幾個刪掉。`);
    }

    if (ignored.length) {
      console.log(`   ⚠️ 這些檔案的檔名沒對上，不會被使用：${ignored.join('、')}`);
      console.log(`      放在這一層的檔案必須命名為 ${rootNames}，`);
      console.log('      其他圖片請放進 gallery／exhibition／cards／cakes／seating 子資料夾。');
    }
  }

  console.log('');
  console.log('素材清單已更新。接著重新產生社群縮圖，再部署：');
  console.log('  npm run build-og');
  console.log('  npx firebase deploy --only hosting');
}

main();
