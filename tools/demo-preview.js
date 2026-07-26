'use strict';
// Renders the generated demo slides to PNGs so the look can be checked without
// recording a video:  npx electron tools/demo-preview.js [outDir]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2]
  : path.join(os.tmpdir(), 'gj-demo-preview');
const SRC = path.join(os.tmpdir(), 'gj-demo-preview-src');
fs.rmSync(SRC, { recursive: true, force: true });
fs.mkdirSync(SRC, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
require('./demo-fixtures.js').build(SRC);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1080, height: 720, show: false, backgroundColor: '#05060a' });
  win.setContentSize(1080, 720);
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/\.html$/i.test(e.name)) files.push(p);
    }
  })(SRC);
  files.sort();
  for (const f of files) {
    await win.loadFile(f);
    await sleep(500);
    const n = await win.webContents.executeJavaScript('document.querySelectorAll("section.sl").length', true);
    for (let i = 0; i < n; i++) {
      await win.webContents.executeJavaScript(`(() => {
        const ss = document.querySelectorAll('section.sl');
        ss.forEach((s,k)=>{ s.style.display = k===${i} ? 'block' : 'none'; });
        window.scrollTo(0,0);
      })()`, true);
      await sleep(280);
      const img = await win.webContents.capturePage();
      const name = path.basename(f, '.html') + '_' + String(i + 1).padStart(2, '0') + '.png';
      fs.writeFileSync(path.join(OUT, name), img.resize({ width: 1080, height: 720 }).toPNG());
    }
    console.log(path.basename(f) + ': ' + n + ' slides');
  }
  console.log('→ ' + OUT);
  app.exit(0);
});
