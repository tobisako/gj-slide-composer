'use strict';
// Core logic shared by the Electron app (main.js) and the headless test harness.
// Requires the Electron main process (uses BrowserWindow for real layout/detection).

const { BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const url = require('url');

const { DETECTOR_SRC } = require('./detector');
const SlideDoc = require('./slidedoc');

// ---------------------------------------------------------------- fs tree
const SKIP_DIRS = new Set(['.git', 'node_modules', '.obsidian', '.trash', '.claude']);

function scanTree(root) {
  function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (e) { return null; }
    const dirs = [], files = [];
    for (const ent of entries) {
      const name = ent.name;
      if (name.startsWith('.')) continue;
      const full = path.join(dir, name);
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(name)) continue;
        const child = walk(full);
        if (child) dirs.push(child);
      } else if (ent.isFile() && /\.html?$/i.test(name)) {
        files.push({ type: 'file', name, path: full });
      }
    }
    dirs.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    files.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    const count = files.length + dirs.reduce((s, d) => s + d.htmlCount, 0);
    return { type: 'dir', name: path.basename(dir), path: dir, children: [...dirs, ...files], htmlCount: count };
  }
  return walk(root);
}

// ------------------------------------------------ recursive slide-file discovery
// A file is treated as a "slide HTML" (vs a scraped article/PDF page) when it
// contains one of the GridJapan slide-container markers.
const SLIDE_MARKER = /<deck-stage|data-screen-label|deck-viewport|class\s*=\s*["'][^"']*\bslide\b/i;
const MAX_SCAN_BYTES = 3 * 1024 * 1024; // ignore files larger than this when marker-testing

function findSlideFiles(root) {
  const out = [];
  (function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (SKIP_DIRS.has(ent.name)) continue; walk(full); }
      else if (ent.isFile() && /\.html?$/i.test(ent.name)) {
        let st; try { st = fs.statSync(full); } catch (e) { continue; }
        if (st.size > MAX_SCAN_BYTES) continue;
        let txt; try { txt = fs.readFileSync(full, 'utf8'); } catch (e) { continue; }
        if (SLIDE_MARKER.test(txt)) {
          out.push({
            path: full, name: ent.name, dir: path.dirname(full), size: st.size,
            rel: root && full.startsWith(root) ? full.slice(root.length).replace(/^[\/]/, '') : full
          });
        }
      }
    }
  })(root);
  out.sort((a, b) => a.rel.localeCompare(b.rel, 'ja'));
  return out;
}

// ---------------------------------------------------------------- detection (pool)
const POOL_SIZE = 3;
const pool = [];      // [{ win, busy }]
const waiters = [];   // resolve fns waiting for a free slot

function makeWin() {
  return new BrowserWindow({
    width: 1280, height: 720, show: false,
    webPreferences: {
      offscreen: false, contextIsolation: true, nodeIntegration: false, sandbox: false,
      javascript: true, images: false, webSecurity: false // images off: faster, layout unaffected
    }
  });
}
function acquire() {
  for (const p of pool) {
    if (!p.busy) { if (p.win.isDestroyed()) p.win = makeWin(); p.busy = true; return Promise.resolve(p); }
  }
  if (pool.length < POOL_SIZE) { const p = { win: makeWin(), busy: true }; pool.push(p); return Promise.resolve(p); }
  return new Promise((res) => waiters.push(res));
}
function release(p) {
  p.busy = false;
  const next = waiters.shift();
  if (next) { p.busy = true; next(p); }
}

function loadAndDetect(win, absPath) {
  const fileUrl = url.pathToFileURL(absPath).toString();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => { if (!settled) { settled = true; cleanup(); resolve(val); } };
    const onFail = (_e, code, desc, failedUrl) => { if (failedUrl === fileUrl) finish({ ok: false, error: 'load failed: ' + desc + ' (' + code + ')' }); };
    const onFinish = async () => {
      try {
        await new Promise((r) => setTimeout(r, 180));
        const res = await win.webContents.executeJavaScript(DETECTOR_SRC, true);
        finish(res || { ok: false, error: 'no result' });
      } catch (e) { finish({ ok: false, error: String(e && e.stack || e) }); }
    };
    function cleanup() {
      win.webContents.removeListener('did-finish-load', onFinish);
      win.webContents.removeListener('did-fail-load', onFail);
      clearTimeout(timer);
    }
    const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), 15000);
    win.webContents.on('did-fail-load', onFail);
    win.webContents.once('did-finish-load', onFinish);
    win.loadURL(fileUrl).catch((e) => finish({ ok: false, error: String(e) }));
  });
}

async function detectFile(absPath) {
  const p = await acquire();
  let res;
  try { res = await loadAndDetect(p.win, absPath); }
  finally { release(p); }
  if (res && res.ok) {
    res.file = absPath;
    res.dir = path.dirname(absPath);
    res.name = path.basename(absPath);
    res.baseHref = url.pathToFileURL(path.dirname(absPath) + path.sep).toString();
    res.fit = res.mode !== 'page';
    // sidecar md with the same basename = background notes for this deck
    const md = absPath.replace(/\.html?$/i, '.md');
    res.sidecarMd = (md !== absPath && fs.existsSync(md)) ? md : null;
  } else if (res) {
    res.file = absPath;
    res.name = path.basename(absPath);
  }
  return res;
}

// ---------------------------------------------------------------- asset inlining
const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.bmp': 'image/bmp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm'
};
const MAX_INLINE = 9 * 1024 * 1024;

function resolveLocal(ref, baseDir) {
  if (!ref) return null;
  ref = ref.trim();
  if (/^(https?:|data:|blob:|mailto:|#)/i.test(ref)) return null;
  let p;
  try {
    if (/^file:\/\//i.test(ref)) p = url.fileURLToPath(ref);
    else p = path.resolve(baseDir, decodeURI(ref.split('#')[0].split('?')[0]));
  } catch (e) { return null; }
  try { if (fs.statSync(p).isFile()) return p; } catch (e) {}
  return null;
}
function toDataUri(absPath) {
  const buf = fs.readFileSync(absPath);
  const mime = MIME[path.extname(absPath).toLowerCase()] || 'application/octet-stream';
  return 'data:' + mime + ';base64,' + buf.toString('base64');
}
function absFileUrl(absPath) { return url.pathToFileURL(absPath).toString(); }
function assetVal(local) { return fs.statSync(local).size <= MAX_INLINE ? toDataUri(local) : absFileUrl(local); }

function inlineCssUrls(cssText, baseDir) {
  return cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, ref) => {
    const local = resolveLocal(ref, baseDir);
    if (!local) return m;
    try { return 'url("' + assetVal(local) + '")'; } catch (e) { return m; }
  });
}

function inlineAssets(html, baseDir) {
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*(['"])[^'"]*stylesheet[^'"]*\1/i.test(tag)) return tag;
    const hrefM = tag.match(/href\s*=\s*(['"])([^'"]+)\1/i);
    if (!hrefM) return tag;
    const local = resolveLocal(hrefM[2], baseDir);
    if (!local) return tag;
    try { return '<style>\n' + inlineCssUrls(fs.readFileSync(local, 'utf8'), path.dirname(local)) + '\n</style>'; }
    catch (e) { return tag; }
  });
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (m, attrs, css) => '<style' + attrs + '>' + inlineCssUrls(css, baseDir) + '</style>');
  html = html.replace(/\b(src)\s*=\s*(['"])([^'"]+)\2/gi, (m, attr, q, ref) => {
    const local = resolveLocal(ref, baseDir);
    if (!local) return m;
    try { return attr + '=' + q + assetVal(local) + q; } catch (e) { return m; }
  });
  html = html.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, ref) => {
    if (/^(data:|https?:)/i.test(ref.trim())) return m;
    const local = resolveLocal(ref, baseDir);
    if (!local) return m;
    try { return 'url("' + assetVal(local) + '")'; } catch (e) { return m; }
  });
  return html;
}

// ---------------------------------------------------------------- export builder
function escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }
function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function buildDeckHtml(title, slides) {
  const pages = slides.map((s, i) => {
    const inlinedHead = inlineAssets(s.headHTML || '', s.dir);
    const inlinedBody = inlineAssets(s.bodyHTML || '', s.dir);
    const srcdoc = SlideDoc.buildSrcdoc({ headHTML: inlinedHead, bodyHTML: inlinedBody, w: s.w, h: s.h, fit: s.fit !== false });
    return (
      '<div class="gjs-page" data-w="' + s.w + '" data-h="' + s.h + '" data-i="' + i + '">' +
      '<iframe class="gjs-frame" scrolling="no" style="width:' + s.w + 'px;height:' + s.h + 'px" srcdoc="' + escAttr(srcdoc) + '"></iframe>' +
      '</div>'
    );
  }).join('\n');

  const chevL = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3L5 8l5 5"/></svg>';
  const chevR = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3l5 5-5 5"/></svg>';

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
  *{ box-sizing:border-box; }
  html,body{ margin:0; height:100%; background:#000; overflow:hidden;
    font-family:-apple-system,BlinkMacSystemFont,'Hiragino Kaku Gothic ProN','Noto Sans JP',Helvetica,Arial,sans-serif; }
  #stage{ position:fixed; inset:0; background:#000; overflow:hidden; }
  .gjs-page{ position:fixed; inset:0; visibility:hidden; }
  .gjs-frame{ border:0; display:block; transform-origin:0 0; background:#fff; }

  /* bottom-center floating nav pill (deck-stage style) */
  #pill{ position:fixed; left:50%; bottom:22px; transform:translateX(-50%);
    display:flex; align-items:center; gap:4px; padding:4px;
    background:#000; border-radius:999px; z-index:2147483000;
    font-size:12px; color:#fff; opacity:0; transition:opacity 260ms ease;
    user-select:none; box-shadow:0 6px 22px rgba(0,0,0,.5); border:1px solid rgba(255,255,255,.10); }
  #pill.show{ opacity:1; }
  #pill button{ appearance:none; -webkit-appearance:none; background:transparent; border:0; margin:0; padding:0;
    color:rgba(255,255,255,.72); cursor:pointer; display:inline-flex; align-items:center; justify-content:center;
    height:28px; min-width:28px; border-radius:999px; transition:background .14s ease, color .14s ease; font:inherit; }
  #pill button:hover{ background:rgba(255,255,255,.14); color:#fff; }
  #pill .cnt{ font-variant-numeric:tabular-nums; font-weight:500; padding:0 8px; min-width:52px; text-align:center; font-size:12px; color:#fff; }
  #pill .cnt .sl{ color:rgba(255,255,255,.45); margin:0 3px; }
  #pill .cnt .tot{ color:rgba(255,255,255,.55); }
  #pill .dv{ width:1px; height:14px; background:rgba(255,255,255,.18); margin:0 2px; }
  #pill .pdf{ font-size:11px; font-weight:500; letter-spacing:.02em; padding:0 12px; gap:5px; }

  @media print{
    @page{ margin:0; }
    html,body{ overflow:visible; background:#fff; height:auto; }
    #stage{ position:static; }
    #pill{ display:none !important; }
    .gjs-page{ position:static !important; inset:auto !important; visibility:visible !important;
      break-after:page; page-break-after:always; }
    .gjs-frame{ transform:none !important; }
  }
</style>
</head>
<body>
<div id="stage">
${pages}
</div>
<div id="pill">
  <button id="_prev" title="前へ (←)">${chevL}</button>
  <span class="cnt"><span id="_cur">1</span><span class="sl">/</span><span class="tot" id="_tot">1</span></span>
  <button id="_next" title="次へ (→)">${chevR}</button>
  <span class="dv"></span>
  <button class="pdf" id="_pdf" title="PDF / 印刷 (P)">⎙ PDF</button>
</div>
<script>
(function(){
  var pages = Array.prototype.slice.call(document.querySelectorAll('.gjs-page'));
  var pill = document.getElementById('pill');
  var cur = 0, ht = null;

  function flash(){ pill.classList.add('show'); clearTimeout(ht); ht = setTimeout(function(){ pill.classList.remove('show'); }, 1800); }
  function fit(){
    var p = pages[cur]; if(!p) return;
    var w = +p.dataset.w, h = +p.dataset.h;
    var s = Math.min(window.innerWidth / w, window.innerHeight / h);
    var f = p.querySelector('.gjs-frame');
    f.style.width = w + 'px'; f.style.height = h + 'px';
    f.style.transform = 'translate(' + ((window.innerWidth - w*s)/2) + 'px,' + ((window.innerHeight - h*s)/2) + 'px) scale(' + s + ')';
    pages.forEach(function(pp,i){ pp.style.visibility = i===cur ? 'visible' : 'hidden'; });
    document.getElementById('_cur').textContent = String(cur+1);
    document.getElementById('_tot').textContent = String(pages.length);
  }
  function go(i){ cur = Math.max(0, Math.min(pages.length-1, i)); fit(); flash(); }

  document.getElementById('_prev').onclick = function(){ go(cur-1); };
  document.getElementById('_next').onclick = function(){ go(cur+1); };
  document.getElementById('_pdf').onclick = function(){ window.print(); };
  window.addEventListener('mousemove', flash);
  window.addEventListener('resize', fit);
  window.addEventListener('keydown', function(e){
    if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown') go(cur+1);
    else if(e.key==='ArrowLeft'||e.key==='PageUp') go(cur-1);
    else if(e.key==='Home') go(0);
    else if(e.key==='End') go(pages.length-1);
    else if(e.key==='p'||e.key==='P') window.print();
    else return;
    e.preventDefault();
  });
  fit(); flash();
  window.addEventListener('load', fit);
  setTimeout(fit, 60); setTimeout(fit, 400);
})();
</script>
</body>
</html>`;
}

module.exports = { scanTree, findSlideFiles, detectFile, buildDeckHtml, inlineAssets };
