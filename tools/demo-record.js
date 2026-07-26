'use strict';
// Records feature demos of the real app as MP4s.
//
//   npx electron tools/demo-record.js [--out DIR] [--only 1,3,7] [--no-ai]
//
// It drives the actual UI (no mock screens), captures the window frame by frame
// and encodes with ffmpeg. A synthetic pointer + click ripple + caption strip are
// injected so the video reads without a real cursor being captured.
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = arg('--out', path.join(os.homedir(), 'Downloads/gj-html-slide-demo'));
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean).map(Number);
const NO_AI = argv.includes('--no-ai');
// captions are written to 字幕.md instead of being burned into the video;
// pass --caption to overlay them on the frames as well
const BURN_CAPTIONS = argv.includes('--caption');
const SRC = path.join(os.tmpdir(), 'gj-demo-src');
const WORK = path.join(os.tmpdir(), 'gj-demo-frames');
const W = 1440, H = 900;

const WITH_REAL = argv.includes('--real');
const VAULT = arg('--vault', path.join(os.homedir(), 'claude/context/gj-context-vault'));
const VARIANT_THEMES = ['beautiful-monochrome', 'pds-dark-academia', 'beautiful-sakura-chroma',
  'pds-swiss-international', 'beautiful-retro-zine', 'ppt-serious-blue-academic'];

fs.rmSync(SRC, { recursive: true, force: true });
fs.mkdirSync(SRC, { recursive: true });
const fixtures = require('./demo-fixtures.js');
fixtures.build(SRC);
if (WITH_REAL) {
  if (!fs.existsSync(VAULT)) { console.error('vault not found: ' + VAULT); app.exit(1); }
  const copied = fixtures.buildReal(SRC, VAULT);
  const variants = fixtures.buildVariants(SRC, VAULT, require('../designs.js'), VARIANT_THEMES);
  console.log('real decks copied: ' + copied.length + ', variants generated: ' + variants.length);
}
fs.mkdirSync(OUT, { recursive: true });
process.env.GJ_VAULT = SRC;

require('../main.js');
const core = require('../core.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win = null;
const ex = (js) => win.webContents.executeJavaScript(js, true);

// ---------------------------------------------------------------- overlay (pointer / ripple / caption)
const OVERLAY = `(() => {
  if (document.getElementById('gjdemo')) return;
  const st = document.createElement('style');
  st.textContent = \`
  #gjdemo-cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483000;
    display:flex;align-items:center;gap:12px;background:rgba(10,12,17,.92);border:1px solid #333c4d;
    border-radius:999px;padding:11px 22px;font:600 17px/1.4 'Hiragino Kaku Gothic ProN',sans-serif;
    color:#e7ebf2;box-shadow:0 14px 44px rgba(0,0,0,.6);opacity:0;transition:opacity .28s;max-width:78vw}
  #gjdemo-cap.on{opacity:1}
  #gjdemo-cap i{width:9px;height:9px;border-radius:50%;background:#19d359;flex:0 0 auto}
  #gjdemo-ptr{position:fixed;z-index:2147483001;width:20px;height:20px;margin:-10px 0 0 -10px;
    border-radius:50%;background:rgba(255,255,255,.92);box-shadow:0 0 0 2px rgba(0,0,0,.55),0 4px 14px rgba(0,0,0,.5);
    opacity:0;transition:left .42s cubic-bezier(.4,.1,.2,1),top .42s cubic-bezier(.4,.1,.2,1),opacity .2s;pointer-events:none}
  #gjdemo-ptr.on{opacity:1}
  #gjdemo-ghost{position:fixed;z-index:2147483000;opacity:0;pointer-events:none;transition:opacity .18s;
    background:rgba(16,20,28,.96);border:2px solid #19d359;border-radius:10px;padding:0;overflow:hidden;
    font:600 12px/1.3 'Hiragino Kaku Gothic ProN',sans-serif;color:#e7ebf2;width:214px;
    box-shadow:0 18px 44px rgba(0,0,0,.66);transform:rotate(-3deg)}
  #gjdemo-ghost img{display:block;width:100%;height:auto}
  #gjdemo-ghost .lb{padding:7px 10px;border-top:1px solid rgba(25,211,89,.5);
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .gjdemo-rip{position:fixed;z-index:2147483001;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
    border:2px solid #19d359;pointer-events:none;animation:gjdemorip .55s ease-out forwards}
  @keyframes gjdemorip{from{transform:scale(.5);opacity:.95}to{transform:scale(2.6);opacity:0}}\`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = 'gjdemo-cap'; c.innerHTML = '<i></i><span></span>';
  const p = document.createElement('div'); p.id = 'gjdemo-ptr';
  const g = document.createElement('div'); g.id = 'gjdemo-ghost';
  const box = document.createElement('div'); box.id = 'gjdemo';
  document.body.append(c, p, g, box);
  window.__demo = {
    cap(t){ const e=document.getElementById('gjdemo-cap'); e.querySelector('span').textContent=t||'';
            e.classList.toggle('on', !!t); },
    move(x,y){ const e=document.getElementById('gjdemo-ptr'); e.classList.add('on'); e.style.left=x+'px'; e.style.top=y+'px';
               const gh=document.getElementById('gjdemo-ghost');
               if (gh && gh.style.opacity === '1') { gh.style.left=(x+18)+'px'; gh.style.top=(y+16)+'px'; } },
    hide(){ document.getElementById('gjdemo-ptr').classList.remove('on'); },
    ghost(t){ const gh=document.getElementById('gjdemo-ghost');
              gh.innerHTML='<div class="lb"></div>'; gh.querySelector('.lb').textContent=t; gh.style.opacity='1'; },
    // the dragged card, captured from the actual screen, so the ghost shows the slide itself
    ghostImg(src,t){ const gh=document.getElementById('gjdemo-ghost');
              gh.innerHTML='<img><div class="lb"></div>';
              gh.querySelector('img').src=src; gh.querySelector('.lb').textContent=t||''; gh.style.opacity='1'; },
    dropGhost(){ document.getElementById('gjdemo-ghost').style.opacity='0'; },
    rip(x,y){ const r=document.createElement('div'); r.className='gjdemo-rip'; r.style.left=x+'px'; r.style.top=y+'px';
              document.body.appendChild(r); setTimeout(()=>r.remove(), 600); }
  };
})()`;

// Captions are logged against the frame counter, so their timecode matches the
// finished video even where the capture rate was lowered (AI waits).
let capLog = [];
function logCaption(t) {
  if (!t) return;
  capLog.push({ frame: rec ? rec.n : 0, text: t });
}
async function caption(t) {
  logCaption(t);
  if (BURN_CAPTIONS) await ex('__demo.cap(' + JSON.stringify(t) + ')');
}
async function point(sel, dx, dy) {
  await ex(`(() => { const n = ${sel}; if(!n) return null; const b = n.getBoundingClientRect();
    const x = b.left + b.width/2 + ${dx || 0}, y = b.top + b.height/2 + ${dy || 0};
    __demo.move(x,y); return [x,y]; })()`);
  await sleep(480);
}
async function clickSel(sel, dx, dy) {
  await point(sel, dx, dy);
  await ex(`(() => { const n = ${sel}; if(!n) return; const b = n.getBoundingClientRect();
    __demo.rip(b.left+b.width/2+${dx || 0}, b.top+b.height/2+${dy || 0}); n.click(); })()`);
  await sleep(420);
}
async function moveTo(x, y) { await ex('__demo.move(' + x + ',' + y + ')'); await sleep(430); }

// The drag ghost is a screenshot of the card being dragged, so the thumbnail the
// user grabbed is what travels with the pointer. capturePage takes a rect, so the
// card is grabbed straight off the rendered window.
async function grabGhost(sel, label) {
  const r = await ex(`(() => { const n = ${sel}; if (!n) return null;
    const b = n.getBoundingClientRect();
    return { x: Math.max(0, Math.round(b.left)), y: Math.max(0, Math.round(b.top)),
             width: Math.round(b.width), height: Math.round(b.height) }; })()`);
  if (!r || r.width < 4 || r.height < 4) { await ex('__demo.ghost(' + JSON.stringify(label) + ')'); return; }
  try {
    const shot = await win.webContents.capturePage(r);
    const uri = shot.resize({ width: 210 }).toDataURL();
    await ex('__demo.ghostImg(' + JSON.stringify(uri) + ',' + JSON.stringify(label) + ')');
  } catch (e) {
    await ex('__demo.ghost(' + JSON.stringify(label) + ')');
  }
}

// Real HTML5 drag & drop: the app listens for dragstart/dragover/drop with a
// DataTransfer, so the demo fires those very events (not a shortcut through
// addToTray) and animates the pointer + a drag ghost along the way.
async function dragToTray(fromSel, label, dropY) {
  const from = await ex(`(() => { const n = ${fromSel}; if (!n) return null;
    n.scrollIntoView({block:'center',behavior:'smooth'});
    const b = n.getBoundingClientRect(); return [b.left+b.width/2, b.top+b.height/2]; })()`);
  if (!from) return false;
  await sleep(700);
  await moveTo(Math.round(from[0]), Math.round(from[1]));
  await grabGhost(fromSel, label);
  await ex(`(() => { const n = ${fromSel};
    const dt = new DataTransfer();
    n.dispatchEvent(new DragEvent('dragstart', {bubbles:true, cancelable:true, dataTransfer:dt}));
    window.__dt = dt; })()`);
  await sleep(320);
  const tray = await ex('(() => { const b = document.querySelector("#tray").getBoundingClientRect(); return [b.left+b.width/2, b.top, b.bottom]; })()');
  const ty = dropY == null ? Math.round(tray[1] + 120) : dropY;
  const steps = 5;
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(from[0] + (tray[0] - from[0]) * i / steps);
    const y = Math.round(from[1] + (ty - from[1]) * i / steps);
    await ex(`(() => { __demo.move(${x},${y});
      document.querySelector('#tray').dispatchEvent(new DragEvent('dragover',
        {bubbles:true, cancelable:true, clientX:${x}, clientY:${y}, dataTransfer:window.__dt})); })()`);
    await sleep(200);
  }
  await sleep(260);
  await ex(`(() => { const x = ${Math.round(tray[0])}, y = ${ty};
    document.querySelector('#tray').dispatchEvent(new DragEvent('drop',
      {bubbles:true, cancelable:true, clientX:x, clientY:y, dataTransfer:window.__dt}));
    const n = ${fromSel}; if (n) n.dispatchEvent(new DragEvent('dragend', {bubbles:true, dataTransfer:window.__dt}));
    __demo.dropGhost(); })()`);
  await sleep(520);
  return true;
}

// drag a tray item onto another position inside the tray (reordering)
async function dragTrayItem(fromIndex, toIndex) {
  const pos = await ex(`(() => {
    const its = Array.from(document.querySelectorAll('#tray .titem'));
    const a = its[${fromIndex}], b = its[${toIndex}];
    if (!a || !b) return null;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return [ra.left+ra.width/2, ra.top+ra.height/2, rb.left+rb.width/2, rb.top + 6,
            (a.querySelector('.tlbl')||{}).textContent || ''];
  })()`);
  if (!pos) return false;
  await moveTo(Math.round(pos[0]), Math.round(pos[1]));
  await grabGhost('document.querySelectorAll("#tray .titem")[' + fromIndex + ']', String(pos[4]).slice(0, 26));
  await ex(`(() => { const it = document.querySelectorAll('#tray .titem')[${fromIndex}];
    const dt = new DataTransfer();
    it.dispatchEvent(new DragEvent('dragstart', {bubbles:true, cancelable:true, dataTransfer:dt}));
    window.__dt = dt; })()`);
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(pos[0] + (pos[2] - pos[0]) * i / steps);
    const y = Math.round(pos[1] + (pos[3] - pos[1]) * i / steps);
    await ex(`(() => { __demo.move(${x},${y});
      document.querySelector('#tray').dispatchEvent(new DragEvent('dragover',
        {bubbles:true, cancelable:true, clientX:${x}, clientY:${y}, dataTransfer:window.__dt})); })()`);
    await sleep(240);
  }
  await ex(`(() => { document.querySelector('#tray').dispatchEvent(new DragEvent('drop',
      {bubbles:true, cancelable:true, clientX:${Math.round(pos[2])}, clientY:${Math.round(pos[3])}, dataTransfer:window.__dt}));
    const it = document.querySelectorAll('#tray .titem')[${fromIndex}];
    if (it) it.dispatchEvent(new DragEvent('dragend', {bubbles:true, dataTransfer:window.__dt}));
    __demo.dropGhost(); })()`);
  await sleep(600);
  return true;
}
async function ripAt(x, y) { await ex('__demo.rip(' + x + ',' + y + ')'); await sleep(180); }

// ---------------------------------------------------------------- recorder
let rec = null;
const SUBS = []; // { file, title, lines: [{ at: 'm:ss', text }] }
function startRec(name, fps) {
  const dir = path.join(WORK, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  capLog = [];
  rec = { dir, n: 0, fps: fps || 10, stop: false, done: null };
  rec.done = (async () => {
    while (!rec.stop) {
      const t0 = Date.now();
      try {
        const img = await win.webContents.capturePage();
        const r = img.getSize().width !== W ? img.resize({ width: W, height: H }) : img;
        fs.writeFileSync(path.join(rec.dir, 'f' + String(rec.n++).padStart(5, '0') + '.jpg'), r.toJPEG(88));
      } catch (e) { /* window busy; skip the frame */ }
      const wait = Math.max(0, Math.round(1000 / rec.fps) - (Date.now() - t0));
      if (wait) await sleep(wait);
    }
  })();
}
function recFps(n) { if (rec) rec.fps = n; }
async function stopRec(file, outFps, title) {
  if (!rec) return;
  rec.stop = true;
  await rec.done;
  const dir = rec.dir, n = rec.n;
  rec = null;
  const fps = outFps || 12;
  const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  SUBS.push({ file, title, lines: capLog.map((c) => ({ at: mmss(c.frame / fps), text: c.text })) });
  capLog = [];
  if (!n) { console.log('  (no frames)'); return; }
  const out = path.join(OUT, file);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(outFps || 12),
    '-i', path.join(dir, 'f%05d.jpg'),
    '-vf', 'scale=' + W + ':-2:flags=lanczos,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-movflags', '+faststart', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  const kb = Math.round(fs.statSync(out).size / 1024);
  console.log('  → ' + file + '  (' + n + ' frames, ' + kb.toLocaleString() + ' KB)');
}

// ---------------------------------------------------------------- app helpers
async function resetApp() {
  await ex('(() => { if (typeof lbState !== "undefined" && lbState) { lbState.busy = false; closeLightbox(); } })()');
  await ex('(async () => { const r = await gj.scanFolder(' + JSON.stringify(SRC) + '); await startScan(r.root, r.files); })()');
  await ex('(() => { tray = []; trayNodes = {}; renderTray(); $("#grid").scrollTop = 0; })()');
  await ex(OVERLAY);
  await caption('');
  await sleep(400);
}
const uidOf = (file, i) => JSON.stringify(path.join(SRC, file) + '::' + i);
async function openSlide(file, i) {
  await ex('openLightbox(' + uidOf(file, i) + ')');
  await ex('(async () => { for (let i=0;i<40 && !(lbState && lbState.doc && lbRoot()); i++) await new Promise(r=>setTimeout(r,100)); })()');
  await sleep(700);
}
async function waitIdle(maxMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (maxMs || 300000)) {
    if (!(await ex('!!(lbState && lbState.busy)'))) return true;
    await sleep(500);
  }
  return false;
}

// ---------------------------------------------------------------- scenes
const SCENES = [];
const scene = (n, file, title, fn) => SCENES.push({ n, file, title, fn });

scene(1, '01-フォルダをスキャンして全スライドを一覧.mp4', 'スキャン', async () => {
  await ex('(() => { $("#grid").innerHTML = ""; $("#tree").innerHTML = ""; updateSummary(); })()');
  await caption('フォルダを1つ選ぶと、配下のスライドHTMLを再帰スキャンします');
  await sleep(2200);
  await ex('(async () => { const r = await gj.scanFolder(' + JSON.stringify(SRC) + '); startScan(r.root, r.files); })()');
  await sleep(1500);
  await caption('検出できたスライドから順に、生きたサムネイルが並びます');
  await sleep(4000);
  await caption('デッキごとにグルーピング。枚数・実寸も表示されます');
  await sleep(3500);
  await ex('$("#grid").scrollTo({top:420,behavior:"smooth"})');
  await sleep(2600);
  await ex('$("#grid").scrollTo({top:0,behavior:"smooth"})');
  await caption('');
  await sleep(1200);
});

scene(2, '02-左のフォルダツリーで絞り込む.mp4', 'フォルダツリー', async () => {
  await caption('左のツリーはスライドが入っているフォルダだけを表示します');
  await sleep(2600);
  await clickSel('Array.from(document.querySelectorAll("#tree .row")).find(r=>r.querySelector(".nm").textContent==="資料")');
  await caption('フォルダをクリックすると、その配下だけに絞り込まれます');
  await sleep(2800);
  await clickSel('Array.from(document.querySelectorAll("#tree .row")).find(r=>r.querySelector(".nm").textContent==="勉強会")');
  await sleep(2600);
  await caption('「フォルダ以下を一覧表示」をオフにすると、直下のデッキだけ');
  await clickSel('document.querySelector("#treeDeep")');
  await sleep(2600);
  await clickSel('document.querySelector("#treeDeep")');
  await clickSel('document.querySelectorAll("#tree .row")[0]');
  await caption('先頭の「（すべて）」で絞り込みを解除できます');
  await sleep(2400);
  await caption('');
  await sleep(800);
});

scene(3, '03-1デッキ1行・横スクロール.mp4', '1行表示', async () => {
  await caption('1つのデッキは常に1行。折り返さないので比較しやすい');
  await sleep(2800);
  await caption('入りきらない分は、行の下のスライダーで横に送ります');
  const row = 'document.querySelectorAll("#grid .group .cards")[0]';
  const rect = await ex('(() => { const b = ' + row + '.getBoundingClientRect(); return [b.left+b.width/2, b.bottom-6]; })()');
  await moveTo(Math.round(rect[0]), Math.round(rect[1]));
  await ripAt(Math.round(rect[0]), Math.round(rect[1]));
  for (const x of [260, 520, 780, 1040]) {
    await ex(row + '.scrollTo({left:' + x + ',behavior:"smooth"})');
    await sleep(900);
  }
  await sleep(800);
  await ex(row + '.scrollTo({left:0,behavior:"smooth"})');
  await caption('Shift + ホイールでも横に流せます');
  await sleep(2400);
  await ex('__demo.hide()');
  await caption('');
  await sleep(700);
});

scene(4, '04-出力トレイに集めて並べ替え.mp4', 'トレイ', async () => {
  await caption('欲しい1枚だけを右の出力トレイへ集めます');
  await sleep(2400);
  const picks = [['01_サービス紹介.html', 0], ['01_サービス紹介.html', 2], ['02_導入の流れ.html', 1],
    ['資料/03_四半期レビュー.html', 1], ['資料/勉強会/04_HTMLスライド入門.html', 2]];
  for (const [f, i] of picks) {
    const sel = 'document.querySelector(\'.card[data-uid="' + path.join(SRC, f) + '::' + i + '"] .add\')';
    await ex('(() => { const c = document.querySelector(\'.card[data-uid="' + path.join(SRC, f) + '::' + i + '"]\'); if (c) c.scrollIntoView({block:"center",behavior:"smooth"}); })()');
    await sleep(700);
    await clickSel(sel);
  }
  await caption('別々のデッキから横断的に1枚ずつ拾えます');
  await sleep(2400);
  await caption('トレイの中はドラッグで並べ替え。順番がそのまま出力順です');
  await ex('(() => { const t = tray[0]; moveInst(t.inst, null); })()');
  await sleep(1600);
  await ex('(() => { const t = tray[tray.length-1]; moveInst(t.inst, tray[0].inst); })()');
  await sleep(1800);
  await clickSel('document.querySelector("#deckTitle")');
  await ex('(() => { const i = $("#deckTitle"); i.value = ""; })()');
  for (const ch of 'デモ用まとめスライド') {
    await ex('$("#deckTitle").value += ' + JSON.stringify(ch));
    await sleep(90);
  }
  await caption('タイトルを入れて「1つのHTMLに出力」で書き出します');
  await point('document.querySelector("#btnExport")');
  await sleep(2400);
  await ex('__demo.hide()');
  await caption('');
  await sleep(800);
});

scene(5, '05-拡大表示で要素を選択.mp4', '要素選択', async () => {
  await caption('サムネイルをクリックすると全画面で拡大表示になります');
  await sleep(2000);
  await clickSel('document.querySelector(\'.card[data-uid="' + path.join(SRC, '01_サービス紹介.html') + '::1"] .thumb\')');
  await sleep(1400);
  await caption('スライド上の要素をクリックすると、その要素だけを選択します');
  const h2 = '(() => { const n = lbRoot().querySelector("h2"); const b = n.getBoundingClientRect(); const w = document.querySelector("#lbWrap").getBoundingClientRect(); const s = lbState.scale; return [w.left + (b.left+b.width/2)*s, w.top + (b.top+b.height/2)*s]; })()';
  const p1 = await ex(h2);
  await moveTo(Math.round(p1[0]), Math.round(p1[1]));
  await ripAt(Math.round(p1[0]), Math.round(p1[1]));
  await ex('(() => { const n = lbRoot().querySelector("h2"); setSel([n]); })()');
  await sleep(2600);
  await caption('ドラッグで囲めば、複数の要素をまとめて選択できます');
  await ex('setSel([])');
  const box = await ex('(() => { const ul = lbRoot().querySelector("ul"); const b = ul.getBoundingClientRect(); const w = document.querySelector("#lbWrap").getBoundingClientRect(); const s = lbState.scale; return [w.left+(b.left-18)*s, w.top+(b.top-14)*s, w.left+(b.right+18)*s, w.top+(b.bottom+14)*s]; })()');
  await moveTo(Math.round(box[0]), Math.round(box[1]));
  await ex('(() => { const stage=document.querySelector("#lbStage"); const mk=(t,x,y)=>new MouseEvent(t,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}); stage.dispatchEvent(mk("mousedown",' + Math.round(box[0]) + ',' + Math.round(box[1]) + ')); })()');
  for (let k = 1; k <= 5; k++) {
    const x = Math.round(box[0] + (box[2] - box[0]) * k / 5), y = Math.round(box[1] + (box[3] - box[1]) * k / 5);
    await ex('(() => { const mk=(t,x,y)=>new MouseEvent(t,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}); document.dispatchEvent(mk("mousemove",' + x + ',' + y + ')); __demo.move(' + x + ',' + y + '); })()');
    await sleep(230);
  }
  await ex('(() => { const mk=(t,x,y)=>new MouseEvent(t,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}); document.dispatchEvent(mk("mouseup",' + Math.round(box[2]) + ',' + Math.round(box[3]) + ')); })()');
  await sleep(2600);
  await caption('選択部分を右クリックすると、変更・デザイン・装飾・削除が開きます');
  await ex('showCtxMenu(' + Math.round(box[2]) + ',' + Math.round(box[3]) + ')');
  await sleep(2800);
  await ex('hideCtxMenu(); __demo.hide()');
  await caption('');
  await sleep(800);
});

scene(6, '06-AIに部分編集を依頼.mp4', 'AI編集', async () => {
  await openSlide('01_サービス紹介.html', 1);
  await caption('右の入力欄はいつでも使えます。押した時の選択が編集対象です');
  await sleep(2600);
  await ex('(() => { const n = lbRoot().querySelector("ul"); setSel([n]); })()');
  await sleep(1600);
  await caption('選択した箇条書きだけを、日本語で指示して直してもらいます');
  await clickSel('document.querySelector("#lbTa")');
  const instr = '箇条書きの3項目を、意味を変えずにそれぞれ15文字以内に短くして';
  for (const ch of instr) {
    await ex('(() => { const t = $("#lbTa"); t.value += ' + JSON.stringify(ch) + '; lbState.draft = t.value; })()');
    await sleep(55);
  }
  await sleep(900);
  await point('document.querySelector("#lbSend")');
  await caption('claude -p（Opus 5 / effort max）が実ファイルを書き換えます');
  await ex('(() => { const b = document.querySelector("#lbSend"); const r = b.getBoundingClientRect(); __demo.rip(r.left+r.width/2, r.top+r.height/2); b.click(); })()');
  await sleep(1500);
  await ex('__demo.hide()');
  await caption('進捗（読んだファイル・使ったツール）は右下のログに流れます');
  recFps(4); // the wait is played back ~3x faster
  await waitIdle(300000);
  recFps(10);
  await sleep(600);
  await caption('完了すると自動で再検出され、サムネイルまで更新されます');
  await sleep(3800);
  await caption('');
  await sleep(800);
});

scene(7, '07-デザインを1枚だけ変更.mp4', 'デザイン変更', async () => {
  await openSlide('01_サービス紹介.html', 2);
  await caption('右クリックの「デザイン変更」で、138テーマの一覧が開きます');
  await sleep(2400);
  await ex('openDesignPicker()');
  await sleep(1800);
  await caption('クリックするたびに、中央のスライドへその場で反映されます');
  for (const id of ['pds-nordic-minimalism', 'beautiful-editorial-forest', 'pds-dark-academia', 'beamer-annarbor-beaver']) {
    const sel = 'document.querySelector(\'.dsg-card[data-did="' + id + '"]\')';
    const has = await ex('!!' + sel);
    if (!has) continue;
    await ex('(() => { const c = ' + sel + '; if (c) c.scrollIntoView({block:"nearest",behavior:"smooth"}); })()');
    await sleep(500);
    await clickSel(sel);
    await sleep(1700);
  }
  await caption('気に入ったら「デザイン変更」。このスライド1枚だけに適用されます');
  await sleep(2200);
  await ex('__demo.hide()');
  if (NO_AI) { await caption(''); await sleep(600); return; }
  await ex('commitDesign()');
  await sleep(1200);
  recFps(4);
  await waitIdle(300000);
  recFps(10);
  await caption('プレビューと同じCSSがそのまま書き込まれます（他の枚には影響なし）');
  await sleep(3600);
  await caption('');
  await sleep(800);
});

scene(8, '08-装飾オブジェクトを足す.mp4', '装飾', async () => {
  await openSlide('02_導入の流れ.html', 1);
  await caption('右クリック →「装飾オブジェクト」で、余白に飾りを散らせます');
  await sleep(2400);
  await ex('(() => { showCtxMenu(560,420); const p = Array.from(document.querySelectorAll("#ctxMenu .ctx-item")).find(n=>n.textContent.includes("装飾")); p.dispatchEvent(new MouseEvent("mouseenter")); })()');
  await sleep(2600);
  await ex('hideCtxMenu()');
  await caption('「増やす」を押すたびに、テイストに合う装飾が2個ずつ増えます');
  await ex('decoAdjust(2)');
  await sleep(1700);
  await ex('decoAdjust(2)');
  await sleep(1700);
  await ex('decoAdjust(2)');
  await sleep(2000);
  await caption('「ランダム」で、種類・色・位置・角度を引き直せます');
  for (let i = 0; i < 3; i++) { await ex('decoRandom()'); await sleep(1600); }
  await caption('「減らす」で戻せます。色はスライド自身の配色から拾っています');
  await ex('decoAdjust(-2)');
  await sleep(2000);
  await caption('確定すると、本文の背面に入るので文字には被りません');
  await sleep(2000);
  if (NO_AI) { await caption(''); await sleep(600); return; }
  await ex('commitDeco()');
  await sleep(1200);
  recFps(4);
  await waitIdle(300000);
  recFps(10);
  await sleep(2600);
  await caption('');
  await sleep(800);
});

scene(9, '09-変更履歴とUNDO.mp4', '履歴', async () => {
  await openSlide('01_サービス紹介.html', 1);
  await caption('左のレールに、編集するたびのバージョンがサムネイルで並びます');
  await sleep(3000);
  const rows = await ex('document.querySelectorAll("#lbRailList .lb-rit").length');
  if (rows > 1) {
    await caption('クリックすると、その時点のスライドをそのまま見られます');
    await clickSel('document.querySelectorAll("#lbRailList .lb-rit")[1]');
    await sleep(3000);
    await caption('「この状態に戻す」でUNDO。取り消し自体も履歴に残ります');
    await sleep(2600);
    await clickSel('document.querySelectorAll("#lbPrevBar .btn")[0]');
    await sleep(2000);
  }
  await caption('履歴は スキャンルート/.gj-html-slide/ に前後のフルコピーで保存されます');
  await sleep(3000);
  await ex('__demo.hide()');
  await caption('');
  await sleep(800);
});

scene(10, '10-1つのHTMLに出力してページ送り.mp4', '出力', async () => {
  await caption('選んだスライドを1つのHTMLに書き出します');
  await sleep(2000);
  const payload = await ex(`(() => {
    const files = [${JSON.stringify(path.join(SRC, '01_サービス紹介.html'))}, ${JSON.stringify(path.join(SRC, '02_導入の流れ.html'))}, ${JSON.stringify(path.join(SRC, '資料/03_四半期レビュー.html'))}];
    const picks = [[0,0],[0,2],[1,1],[2,1]];
    return picks.map(([f,i]) => { const s = slides[files[f] + '::' + i];
      return { file:s.file, dir:s.dir, headHTML:s.headHTML, bodyHTML:s.bodyHTML, w:s.w, h:s.h, label:s.label, fit:s.fit }; });
  })()`);
  const html = core.buildDeckHtml('デモ用まとめスライド', payload);
  const outHtml = path.join(OUT, 'デモ用まとめスライド.html');
  fs.writeFileSync(outHtml, html, 'utf8');
  await caption('画像はdata URIで埋め込み、1ファイルで完結します');
  await sleep(2400);

  const v = await openViewer(outHtml);
  await v.cap('書き出したHTMLは、そのままページ送りビューアになります');
  await sleep(2600);
  for (let i = 0; i < 3; i++) { await v.next(); await sleep(1700); }
  await v.cap('← → / Space でめくれます。⎙ PDF で1スライド＝1ページ出力');
  await sleep(2600);
  await v.prev();
  await sleep(1400);
  await v.close();
});

// open an exported deck in its own window and record that instead
async function openViewer(file) {
  const viewer = new BrowserWindow({ width: W, height: H, show: true, backgroundColor: '#000' });
  viewer.setContentSize(W, H);
  await viewer.loadFile(file);
  const prev = win;
  win = viewer;
  await sleep(1600);
  const vex = (js) => viewer.webContents.executeJavaScript(js, true);
  await vex(OVERLAY);
  return {
    cap: async (t) => { logCaption(t); if (BURN_CAPTIONS) await vex('__demo.cap(' + JSON.stringify(t) + ')'); },
    next: () => vex('document.getElementById("_next").click()'),
    prev: () => vex('document.getElementById("_prev").click()'),
    close: async () => { await sleep(500); win = prev; viewer.destroy(); }
  };
}

// ---------------------------------------------------------------- scenes on the user's own decks (--real)
async function uidByName(sub, i) {
  return ex('Object.keys(slides).find(k => k.includes(' + JSON.stringify(sub) + ') && k.endsWith("::' + i + '"))');
}
async function openByName(sub, i) {
  const uid = await uidByName(sub, i);
  if (!uid) throw new Error('slide not found: ' + sub + '::' + i);
  await ex('openLightbox(' + JSON.stringify(uid) + ')');
  await ex('(async () => { for (let i=0;i<40 && !(lbState && lbState.doc && lbRoot()); i++) await new Promise(r=>setTimeout(r,100)); })()');
  await sleep(700);
  return uid;
}

scene(11, '11-自分の既存スライドをそのまま読み込む.mp4', '実スライド読み込み', async () => {
  await caption('普段作っている実物のHTMLスライドを、そのまま読み込みます');
  await sleep(2600);
  await clickSel('Array.from(document.querySelectorAll("#tree .row")).find(r=>r.querySelector(".nm").textContent==="実スライド")');
  await sleep(2400);
  await caption('イラスト・背景画像もそのままレンダリングされます');
  for (const top of [0, 500, 1000, 1500]) {
    await ex('$("#grid").scrollTo({top:' + top + ',behavior:"smooth"})');
    await sleep(1700);
  }
  await caption('デッキをまたいで1枚単位で扱えるので、作り直しが要りません');
  await sleep(2600);
  await ex('$("#grid").scrollTo({top:0,behavior:"smooth"})');
  await caption('');
  await sleep(900);
});

scene(12, '12-実スライドに多パターンのデザインを当てる.mp4', '実スライド×デザイン', async () => {
  await openByName('リスキリング', 2);
  await caption('実物のスライドに、内蔵138テーマを次々あててみます');
  await sleep(2200);
  await ex('openDesignPicker()');
  await sleep(1500);
  const ids = ['beautiful-monochrome', 'pds-dark-academia', 'beautiful-sakura-chroma', 'pds-swiss-international',
    'beautiful-blockframe', 'pds-editorial-magazine', 'beautiful-retro-zine', 'pds-nordic-minimalism',
    'beamer-annarbor-beaver', 'ppt-chinese-traditional-culture'];
  for (const id of ids) {
    const sel = 'document.querySelector(\'.dsg-card[data-did="' + id + '"]\')';
    if (!(await ex('!!' + sel))) continue;
    await ex('(() => { const c = ' + sel + '; c.scrollIntoView({block:"nearest",behavior:"smooth"}); })()');
    await sleep(420);
    await clickSel(sel);
    await sleep(1250);
  }
  await ex('__demo.hide()');
  await caption('元のHTMLは触らずに、見た目だけを何通りも比べられます');
  await sleep(2600);
  if (!NO_AI) {
    await caption('確定すると、このスライド1枚だけにCSSが書き込まれます');
    await ex('commitDesign()');
    await sleep(1200);
    recFps(4);
    await waitIdle(300000);
    recFps(10);
    await sleep(2600);
  }
  await caption('');
  await sleep(800);
});

scene(13, '13-実スライドに装飾を多パターン.mp4', '実スライド×装飾', async () => {
  await openByName('GridAIの取り組み', 1);
  await caption('実物のスライドにも、余白へ装飾を足せます');
  await sleep(2200);
  for (let i = 0; i < 3; i++) { await ex('decoAdjust(2)'); await sleep(1500); }
  await caption('ランダムで何通りも試せます（色はスライド自身の配色から）');
  for (let i = 0; i < 5; i++) { await ex('decoRandom()'); await sleep(1400); }
  await ex('decoAdjust(-2)');
  await sleep(1600);
  await caption('本文の背面に入るので、文字に被りません');
  await sleep(2400);
  if (!NO_AI) {
    await ex('commitDeco()');
    await sleep(1200);
    recFps(4);
    await waitIdle(300000);
    recFps(10);
    await sleep(2400);
  }
  await caption('');
  await sleep(800);
});

scene(14, '14-同じ原稿から多数のバリエーションを作る.mp4', 'バリエーション比較', async () => {
  await caption('1本の原稿をコピーして、テーマ違いのバリエーションを用意しました');
  await sleep(2600);
  await clickSel('Array.from(document.querySelectorAll("#tree .row")).find(r=>r.querySelector(".nm").textContent==="バリエーション")');
  await sleep(2000);
  await caption('同じ中身が、6通りの見た目で並びます');
  for (const top of [0, 420, 840, 1260, 1680]) {
    await ex('$("#grid").scrollTo({top:' + top + ',behavior:"smooth"})');
    await sleep(1700);
  }
  await caption('気に入った版から1枚ずつ拾って、1本にまとめ直せます');
  await ex('$("#grid").scrollTo({top:0,behavior:"smooth"})');
  await sleep(900);
  const groups = await ex('Array.from(document.querySelectorAll("#grid .group")).filter(g=>!g.classList.contains("hidden")).map(g=>g.dataset.file)');
  for (let i = 0; i < Math.min(4, groups.length); i++) {
    const uid = JSON.stringify(groups[i] + '::' + (i + 1));
    await ex('(() => { const c = document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + uid + ') + \']\'); if (c) c.scrollIntoView({block:"center",behavior:"smooth"}); })()');
    await sleep(600);
    const sel = '(() => { const c = document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + uid + ') + \']\'); return c ? c.querySelector(".add") : null; })()';
    if (await ex('!!' + sel)) await clickSel(sel);
  }
  await caption('原稿は1つ、見せ方は相手ごとに——という組み替えができます');
  await sleep(3000);
  await ex('__demo.hide()');
  await caption('');
  await sleep(800);
});

scene(15, '15-既存スライド5枚をつないで1ファイルに.mp4', '実スライド5枚を結合', async () => {
  await caption('別々のデッキから、使いたい1枚だけを横断的に拾います');
  await sleep(2600);
  // one slide from five different real decks
  const picks = [['超知能', 0], ['リスキリング', 2], ['GridAIの取り組み', 1], ['セールスデッキ', 2], ['Sakura Chroma', 1]];
  const chosen = [];
  for (const [sub, i] of picks) {
    const uid = await uidByName(sub, i);
    if (!uid) continue;
    chosen.push(uid);
    await ex('(() => { const c = document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(uid) + ') + \']\'); if (c) c.scrollIntoView({block:"center",behavior:"smooth"}); })()');
    await sleep(800);
    const sel = '(() => { const c = document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(uid) + ') + \']\'); return c ? c.querySelector(".add") : null; })()';
    if (await ex('!!' + sel)) await clickSel(sel);
    await sleep(400);
  }
  await caption('出自の違う5枚が、トレイに並びました');
  await sleep(2600);
  await clickSel('document.querySelector("#deckTitle")');
  await ex('$("#deckTitle").value = ""');
  for (const ch of '既存スライド5枚まとめ') {
    await ex('$("#deckTitle").value += ' + JSON.stringify(ch));
    await sleep(90);
  }
  await caption('タイトルを付けて「1つのHTMLに出力」');
  await point('document.querySelector("#btnExport")');
  await ex('(() => { const b = document.querySelector("#btnExport"); const r = b.getBoundingClientRect(); __demo.rip(r.left+r.width/2, r.top+r.height/2); })()');
  await sleep(1600);
  await ex('__demo.hide()');

  const payload = await ex('(() => tray.map(t => { const s = slides[t.uid]; return { file:s.file, dir:s.dir, headHTML:s.headHTML, bodyHTML:s.bodyHTML, w:s.w, h:s.h, label:s.label, fit:s.fit }; }))()');
  const outHtml = path.join(OUT, '既存スライド5枚まとめ.html');
  fs.writeFileSync(outHtml, core.buildDeckHtml('既存スライド5枚まとめ', payload), 'utf8');
  const mb = (fs.statSync(outHtml).size / 1024 / 1024).toFixed(1);
  await caption('画像もdata URIで埋め込み、この1ファイル（' + mb + 'MB）で完結します');
  await sleep(2800);

  const v = await openViewer(outHtml);
  await v.cap('出自の違うスライドが、CSSの干渉なく1本につながっています');
  await sleep(2600);
  for (let i = 0; i < 4; i++) { await v.next(); await sleep(2000); }
  await v.cap('そのままPDFにも書き出せます（1スライド＝1ページ）');
  await sleep(2400);
  await v.close();
});

// ---------------------------------------------------------------- drag & drop (5 patterns)
const cardSel = (file, i) =>
  'document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(path.join(SRC, file) + '::' + i) + ') + \']\')';
const labelOf = (file, i) => ex('(() => { const s = slides[' + JSON.stringify(path.join(SRC, file) + '::' + i) + ']; return s ? s.label : ""; })()');
async function fillTray(picks) { // setup only — the demonstrated action is the drag itself
  for (const [f, i] of picks) await ex('addToTray(' + JSON.stringify(path.join(SRC, f) + '::' + i) + ')');
  await sleep(500);
}
const trayCount = () => ex('tray.length');

scene(16, '16-D&D①カードをトレイへドラッグ.mp4', 'D&D 基本', async () => {
  await caption('カードをつまんで、右の出力トレイへドラッグ＆ドロップします');
  await sleep(2400);
  const lbl = await labelOf('01_サービス紹介.html', 0);
  await dragToTray(cardSel('01_サービス紹介.html', 0), lbl, null);
  await caption('ドロップした瞬間にトレイへ入り、通し番号が振られます');
  await sleep(2600);
  const lbl2 = await labelOf('01_サービス紹介.html', 2);
  await dragToTray(cardSel('01_サービス紹介.html', 2), lbl2, null);
  await caption('（＋ボタンやダブルクリックでも同じことができます）');
  await sleep(2600);
  await ex('__demo.hide()');
  await caption('');
  await sleep(700);
});

scene(17, '17-D&D②複数デッキから連続でドラッグ.mp4', 'D&D 横断', async () => {
  await caption('別々のデッキから、1枚ずつ続けてドラッグできます');
  await sleep(2400);
  const picks = [['01_サービス紹介.html', 1], ['02_導入の流れ.html', 2],
    ['資料/03_四半期レビュー.html', 1], ['資料/勉強会/04_HTMLスライド入門.html', 3]];
  for (const [f, i] of picks) {
    const lbl = await labelOf(f, i);
    await dragToTray(cardSel(f, i), lbl, null);
  }
  const n = await trayCount();
  await caption('4つのデッキから集めた' + n + '枚が、拾った順に並びました');
  await sleep(3000);
  await ex('__demo.hide()');
  await caption('');
  await sleep(700);
});

scene(18, '18-D&D③トレイ内をドラッグで並べ替え.mp4', 'D&D 並べ替え', async () => {
  await fillTray([['01_サービス紹介.html', 0], ['02_導入の流れ.html', 1],
    ['資料/03_四半期レビュー.html', 2], ['資料/勉強会/04_HTMLスライド入門.html', 0]]);
  await caption('トレイの中もドラッグで並べ替えられます');
  await sleep(2400);
  await caption('4番目を先頭へ');
  await dragTrayItem(3, 0);
  await sleep(1600);
  await caption('2番目を最後尾へ');
  await dragTrayItem(1, 3);
  await sleep(1800);
  await caption('この並びが、そのまま出力されるページ順になります');
  await sleep(2800);
  await ex('__demo.hide()');
  await caption('');
  await sleep(700);
});

scene(19, '19-D&D④ドロップ位置を指定して割り込ませる.mp4', 'D&D 挿入位置', async () => {
  await fillTray([['01_サービス紹介.html', 0], ['02_導入の流れ.html', 1], ['資料/03_四半期レビュー.html', 2]]);
  await caption('末尾に足すだけでなく、好きな位置に割り込ませられます');
  await sleep(2600);
  const y = await ex('(() => { const its = document.querySelectorAll("#tray .titem"); const b = its[1].getBoundingClientRect(); return Math.round(b.top + 6); })()');
  await caption('1番目と2番目のあいだを狙ってドロップ');
  const lbl = await labelOf('資料/勉強会/04_HTMLスライド入門.html', 1);
  await dragToTray(cardSel('資料/勉強会/04_HTMLスライド入門.html', 1), lbl, y);
  await caption('狙った位置に入り、以降の番号が繰り下がります');
  await sleep(3000);
  await ex('__demo.hide()');
  await caption('');
  await sleep(700);
});

scene(20, '20-D&D⑤実スライドをD&Dで集めて1ファイルに.mp4', 'D&D 実スライド→出力', async () => {
  await caption('実物のスライドも、同じようにドラッグで集められます');
  await sleep(2400);
  const picks = [['超知能', 0], ['リスキリング', 2], ['GridAIの取り組み', 1], ['セールスデッキ', 2], ['Sakura Chroma', 1]];
  for (const [sub, i] of picks) {
    const uid = await uidByName(sub, i);
    if (!uid) continue;
    const sel = 'document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(uid) + ') + \']\')';
    const lbl = await ex('(() => { const s = slides[' + JSON.stringify(uid) + ']; return s ? s.label : ""; })()');
    await dragToTray(sel, lbl, null);
  }
  await ex('__demo.hide()');
  await caption('出自の違う5枚が揃いました。1つのHTMLに書き出します');
  await sleep(2600);
  await clickSel('document.querySelector("#deckTitle")');
  await ex('$("#deckTitle").value = ""');
  for (const ch of 'D&Dで集めた5枚') {
    await ex('$("#deckTitle").value += ' + JSON.stringify(ch));
    await sleep(90);
  }
  await point('document.querySelector("#btnExport")');
  await ex('(() => { const b = document.querySelector("#btnExport"); const r = b.getBoundingClientRect(); __demo.rip(r.left+r.width/2, r.top+r.height/2); })()');
  await sleep(1400);
  await ex('__demo.hide()');
  const payload = await ex('(() => tray.map(t => { const s = slides[t.uid]; return { file:s.file, dir:s.dir, headHTML:s.headHTML, bodyHTML:s.bodyHTML, w:s.w, h:s.h, label:s.label, fit:s.fit }; }))()');
  const outHtml = path.join(OUT, 'D&Dで集めた5枚.html');
  fs.writeFileSync(outHtml, core.buildDeckHtml('D&Dで集めた5枚', payload), 'utf8');
  const mb = (fs.statSync(outHtml).size / 1024 / 1024).toFixed(1);
  await caption('1ファイル（' + mb + 'MB）に結合されました');
  await sleep(2400);
  const v = await openViewer(outHtml);
  await v.cap('ドラッグで拾った順に、そのままページ送りできます');
  await sleep(2400);
  for (let i = 0; i < 4; i++) { await v.next(); await sleep(1900); }
  await v.close();
});

// The narration that used to be burned into the frames now lands here, with the
// playback position of each line.
// Merges with whatever is already there, so re-recording a few scenes does not
// wipe the narration of the ones that were not re-run. Entries whose MP4 no
// longer exists are dropped.
function writeSubs() {
  if (!SUBS.length) return;
  const p = path.join(OUT, '説明テキスト.md');
  const blocks = {};
  if (fs.existsSync(p)) {
    for (const part of fs.readFileSync(p, 'utf8').split(/\n## /).slice(1)) {
      const nl = part.indexOf('\n');
      blocks[part.slice(0, nl).trim()] = part.slice(nl + 1).replace(/\s+$/, '');
    }
  }
  for (const s of SUBS) {
    const body = [];
    if (s.title) body.push('', '*' + s.title + '*');
    body.push('');
    if (!s.lines.length) body.push('（説明テキストなし）');
    else for (const l of s.lines) body.push('- `' + l.at + '` ' + l.text);
    blocks[s.file] = body.join('\n').replace(/^\n/, '');
  }
  const md = ['# デモ動画の説明テキスト', '',
    '各MP4の映像には字幕を焼き込んでいません。以下が、そのぶんの説明文です。',
    '時刻は各動画の再生位置。', ''];
  const files = Object.keys(blocks)
    .filter((f) => fs.existsSync(path.join(OUT, f)))
    .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  for (const f of files) md.push('## ' + f, '', blocks[f], '');
  fs.writeFileSync(p, md.join('\n'), 'utf8');
  console.log('  → ' + path.basename(p) + '（' + files.length + '本ぶん / 今回更新 ' + SUBS.length + '本）');
}

// ---------------------------------------------------------------- run
app.whenReady().then(async () => {
  try {
    await sleep(900);
    win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(W, H);
    win.show();
    while (win.webContents.isLoading()) await sleep(200);
    await sleep(600);
    await resetApp();

    const list = SCENES.filter((s) => !ONLY.length || ONLY.includes(s.n));
    for (const s of list) {
      console.log('[' + s.n + '] ' + s.title + ' …');
      await resetApp();
      startRec('s' + s.n, 10);
      await sleep(500);
      try { await s.fn(); }
      catch (e) { console.error('  scene failed: ' + ((e && e.stack) || e)); }
      await stopRec(s.file, 12, s.title);
    }
    writeSubs();
    console.log('DONE → ' + OUT);
  } catch (e) {
    console.error('RECORDER FAILED:', (e && e.stack) || e);
  }
  app.exit(0);
});
