'use strict';
// Sample decks used by the demo recorder. Plain GridJapan-style slides
// (deck-stage + section, 1080x720) with invented content — nothing from the vault.
const fs = require('fs');
const path = require('path');

const HEAD = `<meta charset="utf-8">
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:'Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif}
  deck-stage{display:block}
  section.sl{width:1080px;height:720px;position:relative;display:block;background:#fff;overflow:hidden;
    padding:64px 72px;color:#1a1a1a}
  .kick{font:600 14px/1 ui-monospace,Menlo,monospace;letter-spacing:.18em;color:#2f9fde;margin-bottom:20px}
  h1{font-size:56px;line-height:1.25;margin:0 0 22px;letter-spacing:.01em}
  h2{font-size:34px;margin:0 0 20px}
  .lede{font-size:22px;line-height:1.7;color:#333;margin:0 0 26px;max-width:820px}
  ul{margin:0;padding-left:26px}
  li{font-size:20px;line-height:2.0}
  .sh{display:flex;align-items:center;gap:16px;border-bottom:3px solid #2f9fde;padding-bottom:14px;margin-bottom:28px}
  .sh .no{font:700 15px ui-monospace,Menlo,monospace;color:#2f9fde}
  .sh .tag{margin-left:auto;font:600 14px ui-monospace,Menlo,monospace;letter-spacing:.14em;color:#8a92a0}
  .cards{display:flex;gap:20px;margin-top:8px}
  .card{flex:1;background:#f2f6fb;border:1px solid #d8e3ef;border-radius:14px;padding:22px}
  .card .n{font:700 30px ui-monospace,Menlo,monospace;color:#2f9fde}
  .card p{font-size:18px;line-height:1.7;margin:8px 0 0;color:#333}
  .sf{position:absolute;left:72px;bottom:38px;font-size:13px;color:#8a92a0}
  .src{position:absolute;right:72px;bottom:38px;font-size:13px;color:#8a92a0}
  .hero{position:absolute;right:-60px;top:-60px;width:420px;height:420px;border-radius:50%;
    background:linear-gradient(135deg,#2f9fde,#77cbc9);opacity:.16}
</style>`;

const cover = (kick, title, lede, brand) => `<section class="sl" data-screen-label="${title}">
  <div class="hero"></div>
  <div class="kick">${kick}</div>
  <h1>${title}</h1>
  <p class="lede">${lede}</p>
  <div class="sf">${brand}</div>
</section>`;

const body = (no, tag, h, lede, items, brand) => `<section class="sl" data-screen-label="${h}">
  <div class="sh"><span class="no">${no}</span><h2>${h}</h2><span class="tag">${tag}</span></div>
  <p class="lede">${lede}</p>
  <ul>${items.map((t) => '<li>' + t + '</li>').join('')}</ul>
  <div class="sf">${brand}</div>
</section>`;

const cards = (no, tag, h, lede, cs, brand) => `<section class="sl" data-screen-label="${h}">
  <div class="sh"><span class="no">${no}</span><h2>${h}</h2><span class="tag">${tag}</span></div>
  <p class="lede">${lede}</p>
  <div class="cards">${cs.map((c) => '<div class="card"><div class="n">' + c[0] + '</div><p>' + c[1] + '</p></div>').join('')}</div>
  <div class="sf">${brand}</div>
</section>`;

function deck(title, sections) {
  return `<!doctype html>
<html lang="ja"><head>${HEAD}<title>${title}</title></head>
<body><deck-stage>
${sections.join('\n')}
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
    cover('SERVICE', 'スライドを1枚単位で組み直す', '複数のHTMLスライドから必要な1枚だけを拾い、1つのファイルにまとめ直すためのデモ資料です。', B),
    body('01', 'PROBLEM', '資料が増えるほど探せなくなる', 'デモ用に用意した課題の一覧です。', ['過去のデッキがフォルダに散らばる', '使いたいのは1枚だけなのに開き直す', 'コピペで体裁が崩れる'], B),
    cards('02', 'SOLUTION', '3つの機能でまとめ直す', 'デモ用に用意した機能の一覧です。', [['01', '全スライドをサムネイル表示'], ['02', '欲しい1枚だけをトレイへ'], ['03', '1ファイルに書き出す']], B),
    body('03', 'FLOW', '使い方は4ステップ', 'デモ用に用意した手順の一覧です。', ['フォルダを選ぶ', 'サムネイルから選抜する', '並び順を整える', 'HTMLに出力する'], B)
  ]));

  w('02_導入の流れ.html', deck('導入の流れ', [
    cover('ONBOARDING', '導入は最短で当日から', 'デモ資料のため、記載の内容はすべて架空です。', B),
    body('01', 'STEP', '初日にやること', 'デモ用に用意した作業の一覧です。', ['対象フォルダを決める', '既存デッキをスキャンする', '出力先を決める'], B),
    cards('02', 'SUPPORT', 'サポート体制', 'デモ用に用意した体制の一覧です。', [['A', '導入時の初期設定'], ['B', '運用中の相談窓口'], ['C', '改善要望の受付']], B)
  ]));

  w('資料/03_四半期レビュー.html', deck('四半期レビュー', [
    cover('REVIEW', '四半期のふりかえり', 'デモ資料のため、記載の数値はすべて架空です。', B),
    cards('01', 'RESULT', '3つの指標', 'デモ用に用意した架空の指標です。', [['128', '作成したデッキ数（架空）'], ['42', '再利用した枚数（架空）'], ['15', '短縮した作業時間/月（架空）']], B),
    body('02', 'NEXT', '次にやること', 'デモ用に用意した予定の一覧です。', ['テンプレートを1本に統合する', '出力の命名規則を決める', '共有の手順を整える'], B)
  ]));

  w('資料/勉強会/04_HTMLスライド入門.html', deck('HTMLスライド入門', [
    cover('WORKSHOP', 'HTMLでスライドを作る', 'デモ資料のため、記載の内容はすべて架空です。', B),
    body('01', 'BASIC', '3つの構成要素', 'デモ用に用意した構成の一覧です。', ['固定サイズのcanvas', 'ページ送りのナビゲーション', '印刷用のページ設定'], B),
    body('02', 'TIPS', '崩れないための約束', 'デモ用に用意した注意点の一覧です。', ['本文は18px以上にする', '1枚に詰め込みすぎない', '出典をそのページに書く'], B)
  ]));

  // sidecar md: picked up automatically as background for the deck next to it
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

module.exports = { build, buildReal, buildVariants, REAL };
