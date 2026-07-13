'use strict';
// Verify recursive slide-file discovery + pooled concurrent detection.
const { app } = require('electron');
const path = require('path');
const core = require('../core');

const os = require('os');
const VAULT = process.env.GJ_VAULT || require('path').join(os.homedir(), 'claude/context/gj-context-vault');
const target = process.argv[3] || VAULT; // electron test/scan-test.js [folder]
function log(...a) { process.stdout.write(a.join(' ') + '\n'); }

app.whenReady().then(async () => {
  const t0 = Date.now();
  const files = core.findSlideFiles(target);
  log(`\nfindSlideFiles("${path.basename(target)}") -> ${files.length} candidate slide HTMLs  (${Date.now() - t0}ms)`);
  files.slice(0, 12).forEach((f) => log('  · ' + f.rel));
  if (files.length > 12) log('  … +' + (files.length - 12) + ' more');

  const t1 = Date.now();
  let ok = 0, fail = 0, totalSlides = 0;
  const modes = {};
  const N = Math.min(files.length, 40); // cap for the test run
  const shared = { idx: 0 };
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (true) {
      const my = shared.idx++;
      if (my >= N) return;
      const res = await core.detectFile(files[my].path);
      if (res && res.ok) { ok++; totalSlides += res.count; modes[res.mode] = (modes[res.mode] || 0) + 1; }
      else { fail++; log('  FAIL ' + files[my].rel + ' :: ' + (res && res.error)); }
    }
  }));
  log(`\ndetected ${ok}/${N} files ok, ${fail} fail, ${totalSlides} slides total  (${Date.now() - t1}ms, pool=3)`);
  log('modes: ' + JSON.stringify(modes));
  log('\nDONE');
  app.quit();
}).catch((e) => { log('FATAL ' + (e && e.stack || e)); app.quit(); });
