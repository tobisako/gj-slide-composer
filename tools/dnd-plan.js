'use strict';
// Electron side of the drag & drop recorder.
//
//   npx electron tools/dnd-plan.js --scene N --planfile /tmp/plan.json [--real]
//
// It hosts the real app, pins the window to a known rect, prepares the scene and
// then writes a PLAN: the gestures to perform, already converted to global screen
// coordinates. It performs no mouse input itself — see tools/dnd-driver.js for why
// (macOS attributes Accessibility to Electron.app when Electron spawns the tool,
// and that bundle is not granted; a plain-node parent inherits the terminal's
// grant instead). After writing the plan it just stays alive so the driver can
// drive the actual pointer.
const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SCENE_LIST = (arg('--scenes', arg('--scene', '1')) || '1').split(',').filter(Boolean).map(Number);
const ROOT = arg('--root', '');   // scan this folder instead of the generated demo set
const PLANFILE = arg('--planfile', path.join(os.tmpdir(), 'gj-dnd-plan.json'));
const WITH_REAL = argv.includes('--real');
const VAULT = arg('--vault', path.join(os.homedir(), 'claude/context/gj-context-vault'));
const SRC = path.join(os.tmpdir(), 'gj-demo-src');
// x is set so the capture can keep the SAME overshoot margin on both sides
// (the crop is clamped to the display, so a window hugging the left edge would
// end up with a narrow left margin and a wide right one).
const W = 1440, H = 900, WX = 300, WY = 90;

if (!ROOT && (!argv.includes('--keep-src') || !fs.existsSync(SRC))) {
  fs.rmSync(SRC, { recursive: true, force: true });
  fs.mkdirSync(SRC, { recursive: true });
  const fx = require('./demo-fixtures.js');
  fx.build(SRC);
  if (WITH_REAL && fs.existsSync(VAULT)) {
    fx.buildReal(SRC, VAULT);
    fx.buildVariants(SRC, VAULT, require('../designs.js'),
      ['beautiful-monochrome', 'pds-dark-academia', 'beautiful-sakura-chroma',
        'pds-swiss-international', 'beautiful-retro-zine', 'ppt-serious-blue-academic']);
  }
}
process.env.GJ_VAULT = SRC;
require('../main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win = null, content = null;
const ex = (js) => win.webContents.executeJavaScript(js, true);
const G = (p) => ({ x: Math.round(content.x + p.x), y: Math.round(content.y + p.y) }); // page -> screen

async function rect(sel) {
  return ex(`(() => { const n = ${sel}; if (!n) return null; const b = n.getBoundingClientRect();
    return { x:b.left, y:b.top, w:b.width, h:b.height, cx:b.left+b.width/2, cy:b.top+b.height/2 }; })()`);
}
const uid = (file, i) => JSON.stringify(path.join(SRC, file) + '::' + i);
const cardSel = (f, i) => 'document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + uid(f, i) + ') + \']\')';
async function uidByName(sub, i) {
  return ex('Object.keys(slides).find(k => k.includes(' + JSON.stringify(sub) + ') && k.endsWith("::' + i + '"))');
}
// grab point: near the top of the card, away from the ＋ button.
// Also records how far the dragged image sticks out around the pointer (macOS
// keeps the grab point fixed inside the image), so the recorder can size the
// capture to the real overshoot instead of guessing.
let lastImgOff = null;
async function grab(sel) {
  // scroll visibly: the recording should show the list moving to the next pick
  await ex(`(() => { const n = ${sel}; if (n) n.scrollIntoView({block:'center', inline:'center', behavior:'smooth'}); })()`);
  // …then wait for it to actually stop. Measuring mid-scroll hands the driver a
  // coordinate that is already wrong by the time the gesture runs, which is how
  // a drag ended up grabbing whatever card had slid into that spot.
  let prev = null, still = 0;
  for (let i = 0; i < 40; i++) {
    await sleep(90);
    const r0 = await rect(sel);
    const key = r0 ? Math.round(r0.x) + ',' + Math.round(r0.y) : 'none';
    if (key === prev) { if (++still >= 2) break; } else still = 0;
    prev = key;
  }
  await sleep(120);
  const r = await rect(sel);
  if (!r) { lastImgOff = null; return null; }
  const gx = r.cx - 30, gy = r.y + 26;
  lastImgOff = { l: Math.round(gx - r.x), r: Math.round(r.x + r.w - gx), t: Math.round(gy - r.y), b: Math.round(r.y + r.h - gy) };
  return G({ x: gx, y: gy });
}
function imgOff() { return lastImgOff; }

// The press must land on the intended card. Coordinates can go stale (scrolling,
// lazy thumbnails resizing a row), and a mis-aimed press grabs whatever card sits
// there now — which is how the same slide was dragged twice. So: measure, then
// ask the page what is actually under that point, and only accept a match.
async function hitUid(px, py) {
  return ex(`(() => { const el = document.elementFromPoint(${Math.round(px)}, ${Math.round(py)});
    const c = el && el.closest ? el.closest('.card') : null;
    return c ? c.dataset.uid : null; })()`);
}
async function grabVerified(sel, wantUid) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const g = await grab(sel);
    if (!g) return null;
    const px = g.x - content.x, py = g.y - content.y;   // back to page coords
    const hit = await hitUid(px, py);
    if (hit && hit === wantUid) return g;
    await sleep(350);   // let the grid settle and try again
  }
  return null;
}
function itemImgOff(r) {
  return { l: Math.round(r.w / 2), r: Math.round(r.w / 2), t: Math.round(r.h / 2), b: Math.round(r.h / 2) };
}
// Drop point for the k-th append: just under the items that will be there by
// then, so the pointer lands somewhere different (and sensible) every time
// instead of always poking the same spot at the bottom of the panel.
let appended = 0;
async function appendDrop() {
  const k = appended++;
  const r = await ex(`(() => {
    const t = document.querySelector('#tray'); const b = t.getBoundingClientRect();
    const it = t.querySelector('.titem');
    const ih = it ? it.getBoundingClientRect().height + 8 : 81;
    const y = Math.min(b.top + 52 + ${k} * ih, b.bottom - 34);
    return { x: b.left + b.width * (${k} % 2 ? 0.38 : 0.62), y: y };
  })()`);
  return G(r);
}
// drop just above item[index] to insert there (or under the last one)
async function trayDrop(index) {
  const r = await ex(`(() => { const t = document.querySelector('#tray'); const its = t.querySelectorAll('.titem');
    const b = t.getBoundingClientRect();
    if (!its.length) return { x: b.left + b.width/2, y: b.top + 60 };
    const it = its[Math.min(${index}, its.length - 1)].getBoundingClientRect();
    return { x: b.left + b.width/2, y: ${index} >= its.length ? Math.min(it.bottom + 30, b.bottom - 30) : it.top + 8 };
  })()`);
  return G(r);
}
async function fillTray(picks) {
  for (const [f, i] of picks) {
    const u = JSON.parse(uid(f, i));
    usedUids.add(u);
    await ex('addToTray(' + uid(f, i) + ')');
  }
  await sleep(400);
}

// Coordinates go stale: every grab() scrolls the grid, so a gesture measured
// during planning may point at where a card USED to be. Each drag therefore
// registers a re-measure closure, and the driver asks for fresh coordinates
// immediately before performing it.
const MEASURE = [];
const usedUids = new Set();   // a slide may be dragged at most once per video
async function uidOfSel(sel) {
  return ex(`(() => { const n = ${sel}; return n ? n.dataset.uid : null; })()`);
}
// measure closures: everything that can move (scroll position, tray contents) is
// read at execution time, not while planning
function mCard(sel, dropFn) {
  return async () => {
    const u = await uidOfSel(sel);
    if (!u || usedUids.has(u)) return null;   // already used → skip, never repeat
    const from = await grabVerified(sel, u);
    if (!from) return null;                   // could not aim at it → skip, don't grab a neighbour
    usedUids.add(u);
    return { from, to: await dropFn(), imgOff: imgOff(), uid: u };
  };
}
function mCardByName(sub, i, dropFn) {
  return async () => {
    const u = await uidByName(sub, i);
    if (!u || usedUids.has(u)) return null;
    const from = await grabVerified('document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(u) + ') + \']\')', u);
    if (!from) return null;
    usedUids.add(u);
    return { from, to: await dropFn(), imgOff: imgOff(), uid: u };
  };
}
function mItem(index, dropFn) {
  return async () => {
    const r = await rect('document.querySelectorAll("#tray .titem")[' + index + ']');
    if (!r) return null;
    return { from: G({ x: r.cx, y: r.cy }), to: await dropFn(), imgOff: itemImgOff(r) };
  };
}
function dragStep(S, measure, opts) {
  const i = MEASURE.length;
  MEASURE.push(measure);
  S.push({ drag: Object.assign({ measureId: i }, opts) });
  return i;
}

// ---------------------------------------------------------------- scenes
const PATHS = ['swoop', 'zigzag', 'loop', 'spiral', 'bounce', 'arcHigh', 'scurve'];
const SCENES = {
  1: {
    file: '16-D&D①カードをトレイへドラッグ.mp4', title: 'D&D 基本（実マウス・実画面録画）',
    build: async (S) => {
      S.push({ caption: 'カードをつまんで、右の出力トレイへドラッグ＆ドロップします' }, { wait: 1600 });
      dragStep(S, mCard(cardSel('01_サービス紹介.html', 0), appendDrop), { path: 'swoop', expectTray: 1 });
      S.push({ caption: 'ドロップした瞬間にトレイへ入り、通し番号が振られます' }, { wait: 1800 });
      dragStep(S, mCard(cardSel('02_はじめてガイド.html', 1), appendDrop), { path: 'loop', expectTray: 2 });
      S.push({ caption: '（＋ボタンやダブルクリックでも同じことができます）' }, { wait: 2000 });
    }
  },
  2: {
    file: '17-D&D②複数デッキから連続でドラッグ.mp4', title: 'D&D 横断（実マウス・実画面録画）',
    build: async (S) => {
      S.push({ caption: '別々のデッキから、1枚ずつ続けてドラッグできます' }, { wait: 1600 });
      const picks = [['01_サービス紹介.html', 1], ['資料/03_四半期レビュー.html', 1],
        ['05_イベント告知.html', 2], ['資料/勉強会/04_HTMLスライド入門.html', 3], ['資料/06_運用メモ.html', 1]];
      for (let k = 0; k < picks.length; k++) {
        dragStep(S, mCard(cardSel(picks[k][0], picks[k][1]), appendDrop), { path: PATHS[k % PATHS.length], expectTray: k + 1 });
        S.push({ wait: 500 });
      }
      S.push({ caption: '5つのデッキから集めた5枚が、拾った順に並びました' }, { wait: 2200 });
    }
  },
  3: {
    file: '18-D&D③トレイ内をドラッグで並べ替え.mp4', title: 'D&D 並べ替え（実マウス・実画面録画）',
    build: async (S) => {
      await fillTray([['01_サービス紹介.html', 0], ['02_はじめてガイド.html', 1],
        ['資料/03_四半期レビュー.html', 2], ['05_イベント告知.html', 0]]);
      S.push({ caption: 'トレイの中もドラッグで並べ替えられます' }, { wait: 1700 });
      S.push({ caption: '4番目を先頭へ' });
      dragStep(S, mItem(3, () => trayDrop(0)), { path: 'bounce', steps: 22, expectTray: 4 });
      S.push({ wait: 1200 }, { caption: '2番目を最後尾へ' });
      dragStep(S, mItem(1, () => trayDrop(4)), { path: 'bounce', steps: 22, expectTray: 4 });
      S.push({ caption: 'この並びが、そのまま出力されるページ順になります' }, { wait: 2200 });
    }
  },
  4: {
    file: '19-D&D④ドロップ位置を指定して割り込ませる.mp4', title: 'D&D 挿入位置（実マウス・実画面録画）',
    build: async (S) => {
      await fillTray([['01_サービス紹介.html', 0], ['資料/03_四半期レビュー.html', 1], ['05_イベント告知.html', 3]]);
      S.push({ caption: '末尾に足すだけでなく、好きな位置に割り込ませられます' }, { wait: 1900 });
      S.push({ caption: '1番目と2番目のあいだを狙ってドロップ' });
      dragStep(S, mCard(cardSel('02_はじめてガイド.html', 0), () => trayDrop(1)), { path: 'spiral', steps: 32, expectTray: 4 });
      S.push({ caption: '狙った位置に入り、以降の番号が繰り下がります' }, { wait: 2400 });
    }
  },
  5: {
    file: '20-D&D⑤実スライドをD&Dで集める.mp4', title: 'D&D 実スライド（実マウス・実画面録画）',
    build: async (S) => {
      S.push({ caption: '実物のスライドも、同じようにドラッグで集められます' }, { wait: 1700 });
      const picks = [['超知能', 0], ['リスキリング', 2], ['GridAIの取り組み', 1], ['セールスデッキ', 2], ['Sakura Chroma', 1]];
      let k = 0;
      for (const [sub, i] of picks) {
        const u = await uidByName(sub, i);
        if (!u) continue;
        const sel = 'document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(u) + ') + \']\')';
        if (!(await rect(sel))) continue;
        dragStep(S, mCard(sel, appendDrop), { path: PATHS[k % PATHS.length], expectTray: ++k });
        S.push({ wait: 500 });
      }
      S.push({ caption: '出自の違う5枚が揃いました。このまま1つのHTMLに出力できます' }, { wait: 2400 });
    }
  }
};

// ---------------------------------------------------------------- vault scenes
// Same five patterns, but on the folder actually used day to day. Cards are found
// by a fragment of their path, so this survives the vault being reorganised.
async function grabByName(sub, i) {
  const u = await uidByName(sub, i);
  if (!u) return null;
  return grab('document.querySelector(\'.card[data-uid=\' + JSON.stringify(' + JSON.stringify(u) + ') + \']\')');
}
async function fillTrayByName(picks) {
  for (const [sub, i] of picks) {
    const u = await uidByName(sub, i);
    if (u && !usedUids.has(u)) { usedUids.add(u); await ex('addToTray(' + JSON.stringify(u) + ')'); }
  }
  await sleep(400);
}
const VAULT_PICKS = [['超知能AI', 0], ['AI活用事例', 2], ['GridAIの取り組み', 1],
  ['リスキリング', 1], ['セールスデッキ', 2], ['章スライド', 0], ['セミナー', 1],
  ['マカセテ', 1], ['AI時代', 2], ['プレゼン', 1], ['まとめ', 0], ['スライド', 3]];

SCENES[6] = {
  file: '21-D&D⑥実データ（vault）から1枚.mp4', title: 'D&D 実データ・基本（実マウス・実画面録画）',
  build: async (S) => {
    S.push({ caption: '普段使っているフォルダ（gj-context-vault）をそのまま開いています' }, { wait: 1900 });
    let done = 0;
    for (const [sub, i] of VAULT_PICKS) {
      if (done >= 2) break;
      if (!(await uidByName(sub, i))) continue;
      dragStep(S, mCardByName(sub, i, appendDrop), { path: done ? 'loop' : 'swoop', expectTray: done + 1 });
      if (!done) S.push({ caption: '実物のスライドでも操作は同じです' }, { wait: 1700 });
      done++;
    }
    S.push({ caption: '拾った順にトレイへ積まれます' }, { wait: 2200 });
  }
};
SCENES[7] = {
  file: '22-D&D⑦実データから複数デッキを横断.mp4', title: 'D&D 実データ・横断（実マウス・実画面録画）',
  build: async (S) => {
    S.push({ caption: '別シリーズのデッキから、1枚ずつ集めます' }, { wait: 1700 });
    let k = 0;
    for (const [sub, i] of VAULT_PICKS) {
      if (k >= 5) break;
      if (!(await uidByName(sub, i))) continue;
      dragStep(S, mCardByName(sub, i, appendDrop), { path: PATHS[k % PATHS.length], expectTray: k + 1 });
      S.push({ wait: 450 });
      k++;
    }
    S.push({ caption: '出自の違う' + '5枚が1つのトレイに揃いました' }, { wait: 2400 });
  }
};
SCENES[8] = {
  file: '23-D&D⑧実データをトレイ内で並べ替え.mp4', title: 'D&D 実データ・並べ替え（実マウス・実画面録画）',
  build: async (S) => {
    await fillTrayByName(VAULT_PICKS.slice(0, 4));
    S.push({ caption: '集めたあと、トレイの中で順番を入れ替えます' }, { wait: 1700 });
    S.push({ caption: '4番目を先頭へ' });
    const it3 = await rect('document.querySelectorAll("#tray .titem")[3]');
    if (it3) dragStep(S, mItem(3, () => trayDrop(0)), { path: 'bounce', steps: 22, expectTray: 4 });
    S.push({ wait: 1100 }, { caption: '2番目を最後尾へ' });
    const it1 = await rect('document.querySelectorAll("#tray .titem")[1]');
    if (it1) dragStep(S, mItem(1, () => trayDrop(4)), { path: 'bounce', steps: 22, expectTray: 4 });
    S.push({ caption: 'この順番がそのまま出力のページ順になります' }, { wait: 2200 });
  }
};
SCENES[9] = {
  file: '24-D&D⑨実データで割り込み挿入.mp4', title: 'D&D 実データ・挿入位置（実マウス・実画面録画）',
  build: async (S) => {
    await fillTrayByName(VAULT_PICKS.slice(0, 3));
    S.push({ caption: '好きな位置に割り込ませることもできます' }, { wait: 1800 });
    S.push({ caption: '1番目と2番目のあいだを狙ってドロップ' });
    for (const [sub, i] of VAULT_PICKS.slice(3)) {
      if (!(await uidByName(sub, i))) continue;
      dragStep(S, mCardByName(sub, i, () => trayDrop(1)), { path: 'spiral', steps: 32, expectTray: 4 });
      break;
    }
    S.push({ caption: '狙った位置に入り、以降の番号が繰り下がります' }, { wait: 2400 });
  }
};
SCENES[10] = {
  file: '25-D&D⑩実データから5枚を一気に集める.mp4', title: 'D&D 実データ・まとめ取り（実マウス・実画面録画）',
  build: async (S) => {
    S.push({ caption: '実データから、使う5枚をまとめて集めます' }, { wait: 1700 });
    let k = 0;
    for (const [sub, i] of [['セールスデッキ', 1], ['超知能AI', 2], ['リスキリング', 3],
      ['GridAIの取り組み', 2], ['AI活用事例', 4], ['章スライド', 0], ['セミナー', 0]]) {
      if (k >= 5) break;
      if (!(await uidByName(sub, i))) continue;
      dragStep(S, mCardByName(sub, i, appendDrop), { path: PATHS[(k + 3) % PATHS.length], expectTray: k + 1 });
      S.push({ wait: 420 });
      k++;
    }
    S.push({ caption: 'このまま「1つのHTMLに出力」で1ファイルにまとまります' }, { wait: 2600 });
  }
};

app.whenReady().then(async () => {
  try {
    await sleep(900);
    win = BrowserWindow.getAllWindows()[0];
    const d = screen.getPrimaryDisplay();
    win.setContentBounds({ x: WX, y: WY, width: W, height: H });
    win.setAlwaysOnTop(false); // the drag image is drawn below elevated windows
    win.show();
    app.focus({ steal: true });
    win.focus();
    while (win.webContents.isLoading()) await sleep(200);
    await sleep(600);
    content = win.getContentBounds();

    const scanRoot = ROOT || SRC;
    // don't await the scan itself — it streams; wait for it to settle instead, so
    // the grid layout (and therefore every coordinate) has stopped moving
    ex('(async () => { const r = await gj.scanFolder(' + JSON.stringify(scanRoot) + '); startScan(r.root, r.files); })()');
    const t0 = Date.now();
    let last = -1, stable = 0;
    while (Date.now() - t0 < 900000) {
      await sleep(1000);
      const st = await ex('({ n: Object.keys(slides).length, busy: !document.querySelector("#progress").classList.contains("off") })');
      if (!st.busy && st.n === last && st.n > 0) { if (++stable >= 3) break; } else stable = 0;
      last = st.n;
    }
    console.log('SCAN DONE: ' + last + ' slides from ' + scanRoot);
    await ex('(() => { tray = []; trayNodes = {}; renderTray(); $("#grid").scrollTop = 0; })()');
    await sleep(600);

    // Publish live state so the driver can tell whether a drop actually landed
    // and whether a drag is still being held.
    setInterval(async () => {
      try {
        const s = await ex('({ tray: tray.length, dragging: document.querySelectorAll(".dragging").length })');
        s.ts = Date.now();   // the driver ignores anything written before its gesture
        fs.writeFileSync(PLANFILE + '.status', JSON.stringify(s));
      } catch (e) { /* window busy */ }
    }, 220);

    for (const SCENE of SCENE_LIST) {
    const sc = SCENES[SCENE];
    if (!sc) throw new Error('unknown scene: ' + SCENE);
    appended = 0;
    usedUids.clear();
    MEASURE.length = 0;
    await ex('(() => { tray = []; trayNodes = {}; renderTray(); $("#grid").scrollTop = 0; })()');
    await sleep(500);
    const steps = [];
    await sc.build(steps);
    fs.rmSync(PLANFILE + '.done', { force: true });
    fs.writeFileSync(PLANFILE, JSON.stringify({
      display: { w: d.size.width, h: d.size.height, scale: d.scaleFactor },
      // content = web area (coordinate origin); frame = what you actually see,
      // title bar included — the capture must be sized against the frame or the
      // title bar gets shaved off the top.
      window: { x: WX, y: WY, w: W, h: H }, content,
      frame: (() => { const b = win.getBounds(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })(),
      scene: { n: SCENE, file: sc.file, title: sc.title }, steps
    }, null, 1), 'utf8');
    console.log('PLAN READY: scene ' + SCENE + '  gestures=' + steps.filter((s) => s.drag).length);
    app.focus({ steal: true });
    win.focus();
    // serve re-measure requests until the driver says the scene is done
    while (!fs.existsSync(PLANFILE + '.done')) {
      if (fs.existsSync(PLANFILE + '.ask')) {
        let q = null;
        try { q = JSON.parse(fs.readFileSync(PLANFILE + '.ask', 'utf8')); } catch (e) {}
        fs.rmSync(PLANFILE + '.ask', { force: true });
        let ans = null;
        try { if (q && MEASURE[q.id]) ans = await MEASURE[q.id](); } catch (e) { ans = null; }
        fs.writeFileSync(PLANFILE + '.ans', JSON.stringify(ans || {}));
      }
      await sleep(80);
    }
    fs.rmSync(PLANFILE, { force: true });
    }

  } catch (e) {
    console.error('PLAN FAILED: ' + ((e && e.stack) || e));
    app.exit(1);
  }
});
