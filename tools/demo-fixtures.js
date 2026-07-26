'use strict';
// Sample decks used by the demo recorder.
//
// Every slide picks a random palette from the bundled catalog (dark/neon subset)
// and a random layout archetype — full-bleed, split, band, offset, diagonal, HUD
// grid — so nothing shares the same margins twice. Decorations come from the same
// library the app uses. Content is invented; nothing here comes from the vault.
const fs = require('fs');
const path = require('path');

const DESIGNS = require('../designs.js');
const DECOS = require('../decos.js');

// deterministic RNG so a given deck always regenerates identically
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// flashy, dark, cyber-leaning palettes out of the bundled catalog
const POOL = ['pds-cyberpunk-outline', 'pds-scifi-holographic-data', 'pds-aurora-neon-glow',
  'pds-dark-neon-miami', 'pds-vaporwave', 'pds-retro-y2k', 'pds-glassmorphism',
  'pds-gradient-mesh', 'pds-liquid-blob-morphing', 'pds-architectural-blueprint',
  'beautiful-8-bit-orbit', 'pds-stained-glass-mosaic']
  .map((id) => DESIGNS.get(id)).filter(Boolean);

const rgba = (hex, a) => {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
};

const HEAD = `<meta charset="utf-8">
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:'Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif;background:#05060a}
  deck-stage{display:block}
  section.sl{width:1080px;height:720px;position:relative;display:block;overflow:hidden;
    background:var(--bg);color:var(--ink);isolation:isolate}

  /* atmosphere: glows, grid, scanlines — all bleed past the edges on purpose */
  .glow{position:absolute;border-radius:50%;filter:blur(38px);pointer-events:none;z-index:0}
  .mesh{position:absolute;inset:-2px;pointer-events:none;z-index:0;
    background-image:linear-gradient(var(--gridline) 1px,transparent 1px),linear-gradient(90deg,var(--gridline) 1px,transparent 1px);
    background-size:48px 48px;mask-image:radial-gradient(120% 90% at 50% 40%,#000 35%,transparent 100%)}
  .scan{position:absolute;inset:0;pointer-events:none;z-index:3;opacity:.30;
    background:repeating-linear-gradient(180deg,rgba(255,255,255,.055) 0 1px,transparent 1px 3px)}
  .edge{position:absolute;z-index:2;background:linear-gradient(180deg,var(--p),var(--s))}
  .hud{position:absolute;z-index:4;font:600 13px/1 ui-monospace,Menlo,monospace;letter-spacing:.22em;
    color:var(--p);opacity:.9;text-transform:uppercase}
  .brk{position:absolute;width:46px;height:46px;z-index:4;border:2px solid var(--p);opacity:.55}
  .brk.tl{border-right:0;border-bottom:0}.brk.br{border-left:0;border-top:0}

  .kick{font:700 15px/1 ui-monospace,Menlo,monospace;letter-spacing:.3em;color:var(--p);
    text-transform:uppercase;text-shadow:0 0 18px var(--glowp)}
  h1{margin:0;font-size:74px;line-height:1.1;letter-spacing:-.01em;font-weight:800;
    background:linear-gradient(92deg,#fff 18%,var(--p) 62%,var(--s) 100%);
    -webkit-background-clip:text;background-clip:text;color:transparent;
    filter:drop-shadow(0 0 26px var(--glowp))}
  h2{margin:0;font-size:42px;line-height:1.24;font-weight:800;color:#fff;
    text-shadow:0 0 24px var(--glowp)}
  h3{margin:0;font-size:26px;line-height:1.35;font-weight:700;color:var(--p)}
  .lede{font-size:22px;line-height:1.75;color:var(--sub);margin:18px 0 0}
  ul{margin:22px 0 0;padding:0;list-style:none}
  li{font-size:21px;line-height:1.6;color:var(--ink);padding:12px 0 12px 30px;position:relative;
    border-bottom:1px solid var(--hair)}
  li:before{content:"";position:absolute;left:2px;top:22px;width:12px;height:12px;
    background:var(--p);box-shadow:0 0 14px var(--glowp);transform:rotate(45deg)}
  .glass{background:var(--panel);border:1px solid var(--hair);border-radius:16px;
    backdrop-filter:blur(6px);box-shadow:0 0 40px rgba(0,0,0,.45), inset 0 0 0 1px rgba(255,255,255,.03)}
  .num{font:800 62px/1 ui-monospace,Menlo,monospace;
    background:linear-gradient(180deg,var(--p),var(--s));-webkit-background-clip:text;background-clip:text;
    color:transparent;filter:drop-shadow(0 0 18px var(--glowp))}
  .tag{font:700 12px/1 ui-monospace,Menlo,monospace;letter-spacing:.2em;color:var(--bg);
    background:var(--p);padding:7px 11px;border-radius:3px;text-transform:uppercase}
  .sf{position:absolute;font-size:13px;color:var(--sub);opacity:.85;z-index:4;letter-spacing:.04em}
  .huge{position:absolute;font:800 300px/1 ui-monospace,Menlo,monospace;color:transparent;
    -webkit-text-stroke:2px var(--hair);z-index:1;pointer-events:none;user-select:none}
</style>`;

function vars(d) {
  return [
    '--bg:' + d.bg, '--ink:' + d.ink, '--p:' + d.primary, '--s:' + d.secondary,
    '--sub:' + rgba(d.ink, 0.68), '--hair:' + rgba(d.primary, 0.28),
    '--panel:' + rgba(d.primary, 0.07), '--glowp:' + rgba(d.primary, 0.45),
    '--gridline:' + rgba(d.primary, 0.10)
  ].join(';');
}

function atmosphere(d, r) {
  const g1 = 'left:' + Math.round(-160 + r() * 240) + 'px;top:' + Math.round(-190 + r() * 180) +
    'px;width:520px;height:520px;background:' + rgba(d.primary, 0.5);
  const g2 = 'right:' + Math.round(-200 + r() * 200) + 'px;bottom:' + Math.round(-220 + r() * 200) +
    'px;width:600px;height:600px;background:' + rgba(d.secondary, 0.42);
  return '<div class="mesh"></div><div class="glow" style="' + g1 + '"></div>' +
    '<div class="glow" style="' + g2 + '"></div><div class="scan"></div>';
}

function decoLayer(d, r) {
  const items = DECOS.scatter({
    seed: Math.floor(r() * 1e9), colors: [d.primary, d.secondary, d.heading],
    allowed: d.deco, dark: true, count: 3 + Math.floor(r() * 3), w: 1080, h: 720
  });
  return DECOS.layerHTML(items);
}

// ---------------------------------------------------------------- layouts
// Each archetype uses a different grid: full-bleed, split, banded, offset,
// diagonal, tiled. Nothing shares the same left/right inset.
const LAYOUTS = {
  // 1) type bleeding off the left edge, giant ghost numeral on the right
  bleed: (d, r, c) => `
  <div class="edge" style="left:0;top:0;width:7px;height:100%"></div>
  <div class="huge" style="right:-58px;bottom:-140px;font-size:380px">${c.ghost || 'AI'}</div>
  <div style="position:absolute;left:44px;top:96px;bottom:150px;z-index:4;width:790px;
    display:flex;flex-direction:column;justify-content:center">
    <div class="kick">${c.kick}</div>
    <h1 style="margin-top:22px">${c.title}</h1>
    <p class="lede" style="max-width:620px">${c.lede}</p>
  </div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:118px;z-index:4;display:flex;align-items:center;
    gap:0;border-top:1px solid var(--hair);background:${rgba(d.bg, .55)};backdrop-filter:blur(4px)">
    ${(c.strip || ['SCAN', 'PICK', 'EXPORT']).map((t, i) => `<div style="flex:1;padding:0 30px;
      border-left:${i ? '1px solid var(--hair)' : '0'}">
      <div class="num" style="font-size:24px">${String(i + 1).padStart(2, '0')}</div>
      <div style="font-size:16px;color:var(--sub);margin-top:6px;letter-spacing:.08em">${t}</div></div>`).join('')}
  </div>
  <div class="hud" style="right:38px;top:40px">${c.hud || 'SYSTEM // ONLINE'}</div>
  <div class="sf" style="left:48px;bottom:${'' + 138}px">${c.brand}</div>`,

  // 2) hard 46/54 split, both halves running edge to edge
  split: (d, r, c) => `
  <div style="position:absolute;left:0;top:0;width:47%;height:100%;z-index:2;
    background:${rgba(d.primary, 0.09)};border-right:1px solid var(--hair);padding:70px 46px 70px 56px;
    display:flex;flex-direction:column;justify-content:center">
    <span class="tag" style="align-self:flex-start">${c.tag}</span>
    <h2 style="margin-top:26px;font-size:40px">${c.title}</h2>
    <p class="lede" style="font-size:20px">${c.lede}</p>
  </div>
  <div style="position:absolute;right:0;top:0;width:53%;height:100%;z-index:2;padding:70px 56px 70px 52px;
    display:flex;flex-direction:column;justify-content:center">
    ${(c.items || []).map((t, i) => `<div style="display:flex;gap:20px;align-items:flex-start;margin-bottom:26px">
      <div class="num" style="font-size:34px;min-width:56px">${String(i + 1).padStart(2, '0')}</div>
      <div style="font-size:20px;line-height:1.65;color:var(--ink);padding-top:6px">${t}</div></div>`).join('')}
  </div>
  <div class="sf" style="right:44px;bottom:30px">${c.brand}</div>`,

  // 3) full-width band across the top, tiles below touching both edges
  band: (d, r, c) => `
  <div style="position:absolute;left:0;top:0;width:100%;height:172px;z-index:2;
    background:linear-gradient(100deg,${d.primary},${d.secondary});display:flex;align-items:center;padding:0 56px">
    <div>
      <div style="font:700 13px/1 ui-monospace,Menlo,monospace;letter-spacing:.28em;color:${rgba(d.bg, 0.85)}">${c.kick}</div>
      <h2 style="margin-top:12px;color:${d.bg};text-shadow:none;font-size:38px">${c.title}</h2>
    </div>
    <div style="margin-left:auto;font:800 15px ui-monospace,Menlo,monospace;letter-spacing:.2em;color:${rgba(d.bg, 0.8)}">${c.tag}</div>
  </div>
  <div style="position:absolute;left:0;right:0;top:200px;bottom:64px;z-index:2;display:flex;gap:3px">
    ${(c.cards || []).map((x, i) => `<div class="glass" style="flex:1;border-radius:0;padding:44px 32px;
      display:flex;flex-direction:column;justify-content:center;
      background:${rgba(i % 2 ? d.secondary : d.primary, .07)}">
      <div class="num">${x[0]}</div>
      <div style="font-size:20px;line-height:1.7;color:var(--ink);margin-top:16px">${x[1]}</div></div>`).join('')}
  </div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:64px;z-index:4;display:flex;align-items:center;
    padding:0 56px;border-top:1px solid var(--hair)">
    <span class="hud" style="position:static">${c.hud || 'MODULES // ' + (c.cards || []).length}</span>
    <span class="sf" style="position:static;margin-left:auto">${c.brand}</span>
  </div>`,

  // 4) narrow vertical rail on the far left, content pushed right and ragged
  offset: (d, r, c) => `
  <div style="position:absolute;left:0;top:0;width:96px;height:100%;z-index:2;
    background:${rgba(d.secondary, 0.14)};border-right:1px solid var(--hair)">
    <div style="position:absolute;left:34px;bottom:44px;transform:rotate(180deg);writing-mode:vertical-rl;
      font:700 13px ui-monospace,Menlo,monospace;letter-spacing:.34em;color:var(--p);text-transform:uppercase">${c.hud || 'DATA STREAM'}</div>
  </div>
  <div style="position:absolute;left:158px;right:64px;top:74px;bottom:74px;z-index:4;
    display:flex;flex-direction:column;justify-content:center">
    <h2>${c.title}</h2>
    <p class="lede" style="max-width:700px">${c.lede}</p>
    <ul style="margin-top:26px">${(c.items || []).map((t) => '<li style="padding:20px 0 20px 30px">' + t + '</li>').join('')}</ul>
  </div>
  <div class="brk tl" style="left:126px;top:48px"></div>
  <div class="brk br" style="right:34px;bottom:30px"></div>
  <div class="sf" style="right:96px;bottom:34px">${c.brand}</div>`,

  // 5) diagonal colour field, heading straddling the seam
  diag: (d, r, c) => `
  <div style="position:absolute;inset:0;z-index:1;background:linear-gradient(120deg,${rgba(d.secondary, 0.22)},${rgba(d.primary, 0.12)});
    clip-path:polygon(38% 0,100% 0,100% 100%,14% 100%)"></div>
  <div style="position:absolute;left:56px;top:70px;bottom:130px;z-index:4;width:500px;
    display:flex;flex-direction:column;justify-content:center">
    <span class="tag" style="align-self:flex-start">${c.tag}</span>
    <h2 style="margin-top:24px;font-size:46px">${c.title}</h2>
    <p class="lede">${c.lede}</p>
  </div>
  <div style="position:absolute;right:52px;top:70px;bottom:130px;z-index:4;width:400px;
    display:flex;flex-direction:column;justify-content:center;gap:18px">
    ${(c.cards || []).map((x) => `<div class="glass" style="padding:28px 26px">
      <div style="display:flex;align-items:baseline;gap:16px">
        <div class="num" style="font-size:40px">${x[0]}</div>
        <div style="font-size:19px;line-height:1.6;color:var(--ink)">${x[1]}</div></div></div>`).join('')}
  </div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:76px;z-index:4;display:flex;align-items:center;
    gap:34px;padding:0 56px;background:${rgba(d.primary, 0.10)};border-top:1px solid var(--hair)">
    <span class="hud" style="position:static">${c.hud || 'STATUS // NOMINAL'}</span>
    <span class="sf" style="position:static;margin-left:auto">${c.brand}</span>
  </div>`,

  // 6) 2x2 tiles bleeding to every edge, HUD readout floating on top
  tiles: (d, r, c) => `
  <div style="position:absolute;inset:0;z-index:2;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:2px">
    ${(c.cards || []).slice(0, 4).map((x, i) => `<div style="padding:56px 46px;background:${rgba(i % 3 === 0 ? d.primary : d.secondary, 0.08 + (i % 2) * 0.05)};
      border:1px solid ${rgba(d.primary, 0.16)};display:flex;flex-direction:column;justify-content:center">
      <div class="num" style="font-size:${44 + (i % 2) * 14}px">${x[0]}</div>
      <div style="font-size:20px;line-height:1.65;color:var(--ink);margin-top:12px">${x[1]}</div></div>`).join('')}
  </div>
  <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:5;
    background:var(--bg);border:1px solid var(--hair);border-radius:999px;padding:14px 30px;
    box-shadow:0 0 46px ${rgba(d.primary, 0.35)}">
    <span style="font:800 22px/1 'Hiragino Kaku Gothic ProN',sans-serif;color:#fff">${c.title}</span>
  </div>
  <div class="hud" style="left:40px;top:32px">${c.hud || 'GRID // 04'}</div>
  <div class="sf" style="right:40px;bottom:28px">${c.brand}</div>`
};

const ORDER = ['bleed', 'split', 'band', 'offset', 'diag', 'tiles'];

function section(d, r, kind, c) {
  const label = (c.title || '').replace(/<[^>]*>/g, '').slice(0, 40);
  return '<section class="sl" data-screen-label="' + label + '" data-gjs-deco="on" style="' + vars(d) + '">' +
    decoLayer(d, r) + atmosphere(d, r) + LAYOUTS[kind](d, r, c) + '</section>';
}

function deck(title, slides, seed) {
  const r = rng(seed);
  const secs = slides.map((c, i) => {
    const d = POOL[Math.floor(r() * POOL.length)];
    const kind = c.kind || ORDER[(i + Math.floor(r() * ORDER.length)) % ORDER.length];
    return section(d, r, kind, c);
  });
  return `<!doctype html>
<html lang="ja"><head>${HEAD}
<style>${DECOS.CSS}</style>
<title>${title}</title></head>
<body><deck-stage>
${secs.join('\n')}
</deck-stage></body></html>`;
}

const B = 'デモ資料 ／ GJ Slide Composer';

function build(root) {
  const w = (rel, html) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, html, 'utf8');
  };

  w('01_サービス紹介.html', deck('サービス紹介', [
    { kind: 'bleed', kick: 'SLIDE COMPOSER', ghost: '01', hud: 'DECK // ASSEMBLY',
      title: 'スライドを<br>1枚単位で組み直す', lede: '複数のHTMLスライドから必要な1枚だけを拾い、1つのファイルにまとめ直すためのデモ資料です。', brand: B },
    { kind: 'offset', tag: 'PROBLEM', hud: 'PROBLEM // 03', title: '資料が増えるほど探せなくなる',
      lede: 'デモ用に用意した課題の一覧です。',
      items: ['過去のデッキがフォルダに散らばる', '使いたいのは1枚だけなのに開き直す', 'コピペで体裁が崩れる'], brand: B },
    { kind: 'band', kick: 'SOLUTION', tag: '03 FEATURES', title: '3つの機能でまとめ直す',
      cards: [['01', '全スライドをサムネイルで一覧表示'], ['02', '欲しい1枚だけをトレイへ集める'], ['03', '1ファイルのHTMLに書き出す']], brand: B },
    { kind: 'tiles', hud: 'FLOW // 04', title: '4ステップ',
      cards: [['01', 'フォルダを選ぶ'], ['02', 'サムネイルから選抜する'], ['03', '並び順を整える'], ['04', 'HTMLに出力する']], brand: B },
    { kind: 'diag', tag: 'RESULT', hud: 'OUTPUT // SINGLE FILE', title: '成果物は1ファイル',
      lede: 'デモ用に用意した架空の効果です。',
      cards: [['1', 'ファイルで完結する'], ['0', '追加インストール不要'], ['∞', '組み替えは何度でも']], brand: B }
  ], 7311));

  w('02_導入の流れ.html', deck('導入の流れ', [
    { kind: 'bleed', kick: 'ONBOARDING', ghost: '00', hud: 'SETUP // DAY 1',
      title: '導入は<br>最短で当日から', lede: 'デモ資料のため、記載の内容はすべて架空です。', brand: B },
    { kind: 'split', tag: 'STEP', title: '初日にやること', lede: 'デモ用に用意した作業の一覧です。',
      items: ['対象フォルダを決める', '既存デッキをスキャンする', '出力先を決める'], brand: B },
    { kind: 'tiles', hud: 'SUPPORT // 04',
      title: 'サポート体制',
      cards: [['A', '導入時の初期設定'], ['B', '運用中の相談窓口'], ['C', '改善要望の受付'], ['D', '定期のふりかえり']], brand: B },
    { kind: 'diag', tag: 'COST', hud: 'PRICING // DEMO', title: '費用の考え方', lede: 'デモ用に用意した架空の内訳です。',
      cards: [['0', '初期費用（架空）'], ['1', 'ライセンス本数（架空）'], ['12', 'サポート月数（架空）']], brand: B }
  ], 20260726));

  w('資料/03_四半期レビュー.html', deck('四半期レビュー', [
    { kind: 'bleed', kick: 'QUARTERLY REVIEW', ghost: 'Q3', hud: 'REPORT // Q3',
      title: '四半期の<br>ふりかえり', lede: 'デモ資料のため、記載の数値はすべて架空です。', brand: B },
    { kind: 'band', kick: 'RESULT', tag: 'FIGURES', title: '3つの指標（すべて架空）',
      cards: [['128', '作成したデッキ数'], ['42', '再利用した枚数'], ['15h', '短縮した作業時間 / 月']], brand: B },
    { kind: 'offset', hud: 'NEXT // 03', title: '次にやること', lede: 'デモ用に用意した予定の一覧です。',
      items: ['テンプレートを1本に統合する', '出力の命名規則を決める', '共有の手順を整える'], brand: B },
    { kind: 'split', tag: 'RISK', title: '気をつけること', lede: 'デモ用に用意した注意点です。',
      items: ['数値は必ず出典を添える', '1枚に詰め込みすぎない', '流用時は文脈を確認する'], brand: B }
  ], 4242));

  w('資料/勉強会/04_HTMLスライド入門.html', deck('HTMLスライド入門', [
    { kind: 'bleed', kick: 'WORKSHOP', ghost: '</>', hud: 'SESSION // 01',
      title: 'HTMLで<br>スライドを作る', lede: 'デモ資料のため、記載の内容はすべて架空です。', brand: B },
    { kind: 'tiles', hud: 'BASICS // 04', title: '4つの構成要素',
      cards: [['01', '固定サイズのcanvas'], ['02', 'ページ送りのナビ'], ['03', '印刷用のページ設定'], ['04', '画像の埋め込み']], brand: B },
    { kind: 'offset', hud: 'TIPS // 03', title: '崩れないための約束', lede: 'デモ用に用意した注意点の一覧です。',
      items: ['本文は18px以上にする', '1枚に詰め込みすぎない', '出典をそのページに書く'], brand: B },
    { kind: 'diag', tag: 'DEMO', hud: 'LIVE // PREVIEW', title: 'その場で確認する', lede: 'デモ用に用意した架空の手順です。',
      cards: [['1', 'ブラウザで開く'], ['2', 'サイズを合わせる'], ['3', 'PDFに書き出す']], brand: B }
  ], 999));

  fs.writeFileSync(path.join(root, '01_サービス紹介.md'),
    '# 01_サービス紹介 の背景\n\n- 想定読者: 初めてこのツールを触る社内メンバー\n- トーン: 説明的すぎず、機能が伝わればよい\n- 数値・社名はすべて架空（デモ用）\n', 'utf8');
  return root;
}

// ---------------------------------------------------------------- real decks
// Copies of the user's own slide HTMLs (with their assets) so the demo shows the
// tool working on real material. Originals are never touched — everything below
// happens on the copies inside the demo workspace.
const REAL = [
  ['draft/AIネタスライド/超知能AI/260706-超知能AIは人類を滅ぼすか_手作りスライド.html', '実スライド/AIネタ'],
  ['draft/AIネタスライド/リスキリング/260708-AI時代のリスキリング.html', '実スライド/AIネタ'],
  ['draft/GridJapan宣伝スライド/GridAIの取り組み/260710-GridAIの取り組み.html', '実スライド/宣伝'],
  ['output/マカセテAIシリーズ/260606-営業用のプレゼンテーション資料/01_セールスデッキ.html', '実スライド/営業']
];

function copyDeck(vault, rel, destDir) {
  const src = path.join(vault, rel);
  if (!fs.existsSync(src)) return null;
  fs.mkdirSync(destDir, { recursive: true });
  const dst = path.join(destDir, path.basename(rel));
  fs.copyFileSync(src, dst);
  const assets = path.join(path.dirname(src), 'assets');
  if (fs.existsSync(assets)) fs.cpSync(assets, path.join(destDir, 'assets'), { recursive: true });
  return dst;
}

function buildReal(root, vault) {
  const out = [];
  for (const [rel, sub] of REAL) {
    // one folder per deck: sibling decks can have same-named files under assets/
    const own = path.basename(rel).replace(/\.html?$/i, '');
    const d = copyDeck(vault, rel, path.join(root, sub, own));
    if (d) out.push(d);
  }
  return out;
}

// One deck, many looks: the same copy with a different bundled design applied to
// every slide. Writes exactly what the app writes (attribute + scoped <style>).
function buildVariants(root, vault, designs, themeIds) {
  const src = path.join(vault, REAL[0][0]);
  if (!fs.existsSync(src)) return [];
  const dir = path.join(root, 'バリエーション');
  fs.mkdirSync(dir, { recursive: true });
  const assets = path.join(path.dirname(src), 'assets');
  if (fs.existsSync(assets)) fs.cpSync(assets, path.join(dir, 'assets'), { recursive: true });
  const base = fs.readFileSync(src, 'utf8');
  const made = [];
  themeIds.forEach((id, i) => {
    const d = designs.get(id);
    if (!d) return;
    let html = base
      .replace(/\s+data-gjs-theme="[^"]*"/g, '')
      .replace(/<style data-gjs-theme-css="[^"]*">[\s\S]*?<\/style>\s*/g, '');
    html = html.replace(/<section\b/g, '<section data-gjs-theme="' + d.id + '"');
    html = html.replace('</head>', designs.styleTag(d) + '\n</head>');
    const p = path.join(dir, String(i + 1).padStart(2, '0') + '_' + d.name.replace(/[\/\\:*?"<>|]/g, '-') + '版.html');
    fs.writeFileSync(p, html, 'utf8');
    made.push(p);
  });
  return made;
}

module.exports = { build, buildReal, buildVariants, REAL, POOL, LAYOUTS };
