'use strict';
// Headless verification: run detection on representative vault files, then build
// a cross-deck export and write it out. Run with: electron test/harness.js
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../core');

// Point GJ_VAULT at a folder of GridJapan slide decks to run these checks.
const VAULT = process.env.GJ_VAULT || path.join(os.homedir(), 'claude/context/gj-context-vault');
const OUT = os.tmpdir();

const TESTS = [
  ['deck-stage 9sec', 'output/マカセテAIシリーズ/260606-営業用のプレゼンテーション資料/年配社長版_v2.html'],
  ['deck-stage seminar', 'output/260710-AIセミナー/260710-スライド.html'],
  ['class-slide +img', 'draft/Reboot-AI-Camp/セールスコンテンツ/260606-Reboot-AI-Camp-サービス概要スライド集/概要_apple.html'],
  ['concept multi', 'draft/Reboot-AI-Camp/セールスコンテンツ/260606-Reboot-AI-Camp-サービス概要スライド集/概要.html'],
  ['ai-neta handmade', 'draft/AIネタスライド/超知能AI/260706-超知能AIは人類を滅ぼすか_signal版.html']
];

function log(...a) { process.stdout.write(a.join(' ') + '\n'); }

app.whenReady().then(async () => {
  const results = {};
  log('\n================ DETECTION ================');
  for (const [tag, rel] of TESTS) {
    const abs = path.join(VAULT, rel);
    if (!fs.existsSync(abs)) { log(`\n[${tag}] MISSING: ${rel}`); continue; }
    const res = await core.detectFile(abs);
    results[tag] = res;
    if (!res.ok) { log(`\n[${tag}] ERROR: ${res.error}`); continue; }
    log(`\n[${tag}] ${res.name}`);
    log(`  mode=${res.mode}  count=${res.count}  canvas=${res.canvasW}x${res.canvasH}  headHTML=${(res.headHTML||'').length}b`);
    res.slides.slice(0, 4).forEach((s) => log(`   · #${s.index} ${s.w}x${s.h}  "${(s.label||'').slice(0,42)}"  body=${s.bodyHTML.length}b`));
    if (res.slides.length > 4) log(`   … +${res.slides.length - 4} more`);
  }

  // ---- build a cross-deck export (mixed sizes + image inlining + isolation) ----
  log('\n================ EXPORT ================');
  const pick = [];
  const grab = (tag, idx) => {
    const r = results[tag];
    if (r && r.ok && r.slides[idx]) {
      const s = r.slides[idx];
      pick.push({ file: r.file, dir: r.dir, headHTML: r.headHTML, bodyHTML: s.bodyHTML, w: s.w, h: s.h, label: s.label, fit: r.fit });
    }
  };
  grab('deck-stage 9sec', 0);
  grab('class-slide +img', 0);   // has img/brand_apple.png -> tests inlining
  grab('class-slide +img', 1);
  grab('deck-stage seminar', 0);
  grab('ai-neta handmade', 0);

  const html = core.buildDeckHtml('検証まとめデッキ', pick);
  const outFile = path.join(OUT, 'verify-export.html');
  fs.writeFileSync(outFile, html, 'utf8');

  const dataUris = (html.match(/data:image\//g) || []).length;
  const remainingRelImg = (html.match(/src=&quot;(?!data:|https?:)[^&]*\.(png|jpg|jpeg|gif|svg|webp)/gi) || []).length;
  log(`  picked ${pick.length} slides`);
  log(`  output: ${outFile}  (${(Buffer.byteLength(html)/1024).toFixed(0)} KB)`);
  log(`  inlined image data-URIs: ${dataUris}`);
  log(`  remaining un-inlined relative <img>: ${remainingRelImg}`);
  log('\nDONE');
  app.quit();
}).catch((e) => { log('FATAL ' + (e && e.stack || e)); app.quit(); });
