#!/usr/bin/env node
'use strict';
// Driver for the drag & drop demos — run with PLAIN NODE, from the terminal:
//
//   node tools/dnd-driver.js [--scenes 1,2,3,4,5] [--real] [--out DIR]
//
// It launches tools/dnd-plan.js (Electron) to host the app and publish gesture
// coordinates, then performs the gestures with the REAL pointer (cliclick) while
// recording the REAL screen (ffmpeg). Both of those need macOS permissions that
// are granted to the *terminal*: a process started by Electron inherits
// Electron.app as its responsible process and gets denied, while a plain-node
// child of the terminal inherits the terminal's grant. Hence this split.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = arg('--out', path.join(os.homedir(), 'Downloads/gj-html-slide-demo'));
const SCENES = (arg('--scenes', '1,2,3,4,5')).split(',').filter(Boolean).map(Number);
const WITH_REAL = argv.includes('--real');
const ROOT = arg('--root', '');
const VERIFY = argv.includes('--verify');   // no recording: just measure whether drops land
const APP = path.dirname(__dirname);
const FFMPEG = '/opt/homebrew/bin/ffmpeg';
const CLICLICK = '/opt/homebrew/bin/cliclick';
const MOUSE = path.join(__dirname, 'mouse-drag');   // our own event poster (see mouse-drag.c)
const SCREEN_DEV = arg('--screen', '4');
const PLANFILE = path.join(os.tmpdir(), 'gj-dnd-plan.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

// cliclick must be launched through the shell so it inherits the terminal's
// Accessibility grant, and asynchronously so nothing blocks in here either.
const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
function cliclick(args) {
  return new Promise((res) => {
    const p = spawn('/bin/zsh', ['-c', [CLICLICK].concat(args).map(shq).join(' ')], { stdio: 'ignore' });
    p.on('close', res);
    p.on('error', res);
  });
}
// cliclick spends ~100ms inside every single command no matter what flags you
// pass, which made the travel crawl. mouse-drag posts the same CGEvents at the
// pace we specify (60 points in ~0.4s), so the motion is both fast and smooth.
function mouse(script) {
  return new Promise((res) => {
    const p = spawn('/bin/zsh', ['-c', shq(MOUSE)], { stdio: ['pipe', 'ignore', 'ignore'] });
    p.on('close', res);
    p.on('error', res);
    try { p.stdin.end(script); } catch (e) { res(); }
  });
}

function cursorPos() {
  const r = spawnSync('/bin/zsh', ['-c', CLICLICK + ' p'], { encoding: 'utf8' });
  return (r.stdout || '').trim();
}

// ---------------------------------------------------------------- trajectories
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function perp(a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: -dy / L, y: dx / L }; }
const step = (n, f) => { const o = []; for (let i = 1; i <= n; i++) o.push(f(i / n)); return o; };
const ez = (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t);
// Every gesture takes a visibly different route. All of them end with the last
// stretch aimed straight at the target and slowing down — no twitching on the
// spot, which read as a stutter in the recording.
function settle(from, to, n) { // decelerating approach, monotonic, no jitter
  return step(n, (t) => lerp(from, to, 1 - Math.pow(1 - t, 3)));
}
const PATHS = {
  ease: (a, b, n) => step(n, (t) => lerp(a, b, ez(t))),
  // wide, high sweep — like tossing it over
  swoop: (a, b, n) => step(n, (t) => {
    const p = lerp(a, b, ez(t)), v = perp(a, b), k = Math.sin(Math.PI * ez(t)) * 230;
    return { x: p.x + v.x * k, y: p.y + v.y * k - Math.sin(Math.PI * t) * 90 };
  }),
  arcHigh: (a, b, n) => step(n, (t) => {
    const p = lerp(a, b, ez(t)), v = perp(a, b), k = Math.sin(Math.PI * ez(t)) * -190;
    return { x: p.x + v.x * k, y: p.y + v.y * k };
  }),
  // rolling wave — same idea as a zigzag but with rounded turns, and the swing
  // fades to zero at the end so it lands on the target without a corner
  zigzag: (a, b, n) => step(n, (t) => {
    const p = lerp(a, b, ez(t)), v = perp(a, b);
    const k = Math.sin(t * Math.PI * 3) * 130 * Math.pow(1 - t, 0.8);
    return { x: p.x + v.x * k, y: p.y + v.y * k };
  }),
  // a full loop-the-loop midway
  loop: (a, b, n) => {
    const mid = lerp(a, b, 0.5), v = perp(a, b), R = 120;
    return step(Math.round(n * 0.3), (t) => lerp(a, mid, ez(t)))
      .concat(step(Math.round(n * 0.4), (t) => {
        const g = t * Math.PI * 2 - Math.PI / 2;
        return { x: mid.x + Math.cos(g) * R + v.x * (Math.sin(g) + 1) * R * 0.4,
          y: mid.y + Math.sin(g) * R * 0.85 };
      }))
      .concat(settle(mid, b, Math.round(n * 0.3)));
  },
  // spirals inward onto the target
  spiral: (a, b, n) => {
    const turns = 1.4;
    return step(n, (t) => {
      const p = lerp(a, b, ez(t)), v = perp(a, b);
      const g = t * Math.PI * 2 * turns, R = 150 * Math.pow(1 - t, 1.2);
      return { x: p.x + Math.cos(g) * R * 0.8 + v.x * Math.sin(g) * R * 0.5,
        y: p.y + Math.sin(g) * R * 0.7 };
    });
  },
  // decaying hops that flatten out before landing
  bounce: (a, b, n) => step(n, (t) => {
    const p = lerp(a, b, ez(t));
    const hop = Math.abs(Math.sin(t * Math.PI * 2.5)) * 130 * Math.pow(1 - t, 1.3);
    return { x: p.x, y: p.y - hop };
  }),
  scurve: (a, b, n) => step(n, (t) => {
    const p = lerp(a, b, t), v = perp(a, b), k = Math.sin(t * Math.PI * 2) * 130;
    return { x: p.x + v.x * k, y: p.y + v.y * k };
  })
};
const PATH_KEYS = Object.keys(PATHS);
let gestureNo = 0;

// One gesture = one cliclick invocation: press, creep past the drag threshold,
// travel, hover on the target so the drop hint shows, release.
function readStatus() {
  try { return JSON.parse(fs.readFileSync(PLANFILE + '.status', 'utf8')); } catch (e) { return null; }
}

// One travel burst, then the RELEASE AS A SEPARATE CALL. Sending mouse-up inside
// the same burst let it arrive before Chromium had run dragover for the final
// position, which cancels the drop instead of performing it — the drag then stays
// held and bleeds into the next gesture.
async function gesture(from, to, kind, n, stepMs) {
  const pts = PATHS[kind](from, to, n);
  const L = [];
  L.push('p ' + from.x + ' ' + from.y + ' 200');
  L.push('d ' + from.x + ' ' + from.y + ' 120');
  // creep past the drag threshold so Chromium starts a real drag session
  for (const d of [2, 4, 7, 11, 16, 22]) L.push('m ' + (from.x + d) + ' ' + (from.y + Math.round(d * 0.4)) + ' 12');
  for (const p of pts) L.push('m ' + Math.round(p.x) + ' ' + Math.round(p.y) + ' ' + stepMs);
  // hold on the target so the drop target definitely processes dragover…
  for (let i = 0; i < 6; i++) L.push('m ' + to.x + ' ' + to.y + ' 45');
  // …then release in place (a release carrying coordinates was measured to leave
  // the drag session running and the drop unperformed)
  L.push('u 0 0 0');
  await mouse(L.join('\n') + '\n');
  await sleep(420);
  const s1 = readStatus();
  if (s1 && s1.dragging) { await mouse('u 0 0 0\n'); await sleep(360); }
  await sleep(160);
}

// poll the app's published state until it settles (a drop is processed a few
// frames after the release, so a single immediate read can miss it)
async function waitStatus(pred, ms, after) {
  const t0 = Date.now(), since = after || t0;
  let st = null, fresh = null;
  while (Date.now() - t0 < (ms || 1500)) {
    st = readStatus();
    if (st && st.ts && st.ts >= since) {      // stale files from earlier runs are ignored
      fresh = st;
      if (pred(st)) return { st, ms: Date.now() - t0, stale: false };
    }
    await sleep(100);
  }
  return { st: fresh, ms: Date.now() - t0, stale: !fresh };
}

async function measureNow(id) {
  fs.rmSync(PLANFILE + '.ans', { force: true });
  fs.writeFileSync(PLANFILE + '.ask', JSON.stringify({ id }));
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (fs.existsSync(PLANFILE + '.ans')) {
      let a = null;
      try { a = JSON.parse(fs.readFileSync(PLANFILE + '.ans', 'utf8')); } catch (e) {}
      fs.rmSync(PLANFILE + '.ans', { force: true });
      return (a && a.from) ? a : null;
    }
    await sleep(80);
  }
  return null;
}

async function doDrag(g) {
  // coordinates are measured now, not at planning time: the grid scrolls between
  // gestures, and a stale point would grab whatever card moved into that spot —
  // which is how the same slide ended up being dragged twice
  if (g.measureId != null) {
    const m = await measureNow(g.measureId);
    if (!m) { if (VERIFY) console.log('    [skip] 対象なし（重複または見つからず）'); return; }
    g = Object.assign({}, g, m);
  }
  const from = g.from, to = g.to;
  const kind = (g.path && PATHS[g.path]) ? g.path : PATH_KEYS[gestureNo % PATH_KEYS.length];
  gestureNo++;
  const n = (g.steps || 26) * 2;   // dense sampling = smooth; the pace comes from stepMs
  // 3-6ms per sample: ~55 samples land in roughly a third of a second
  const base = g.stepMs || (4 + (gestureNo % 3));
  await gesture(from, to, kind, n, base);
  const releasedAt = Date.now() - 500;   // the release happened just before this

  // verify: did the drop land, and is the button really up?
  let st = readStatus();
  if (g.expectTray != null) {
    const w = await waitStatus((x) => x.tray >= g.expectTray && !x.dragging, 2000, releasedAt);
    st = w.st;
    if (VERIFY) {
      console.log('    [' + kind + '] tray=' + (st ? st.tray : '?') + '/' + g.expectTray +
        ' dragging=' + (st ? st.dragging : '?') + ' 反映まで' + w.ms + 'ms' + (w.stale ? ' ※状態未取得' : ''));
    }
  }
  if (st && st.dragging) {           // still held → force release, never carry over
    await mouse('u 0 0 0\n');
    await sleep(400);
    st = readStatus();
    if (VERIFY) console.log('    → 強制解放後 dragging=' + (st && st.dragging) + ' tray=' + (st && st.tray));
  }
  if (g.expectTray != null && st && st.tray < g.expectTray) {
    console.log('    ドロップ不成立（tray=' + st.tray + '/' + g.expectTray + '）→ 低速で1回リトライ');
    await sleep(500);
    await gesture(from, to, 'ease', 20, 26);
    st = readStatus();
    if (st && st.dragging) { await mouse('u 0 0 0\n'); await sleep(300); }
    if (st && st.tray < g.expectTray) console.log('    リトライも不成立（tray=' + st.tray + '）');
  }
}

// ---------------------------------------------------------------- recording
// The dragged thumbnail is drawn by the OS, so it happily travels OUTSIDE the app
// window — which is the nicest part of the shot. Capture a region wider than the
// window (mostly to the right, where the tray is) so that overshoot stays in frame.
// How far the dragged image actually leaves the window: replay every gesture's
// path and grow a box by the image bounds around each pointer position. The crop
// is then that overshoot plus a small margin — enough for the thumbnail to be
// seen poking out, and no more.
function overshoot(plan) {
  const w = plan.frame || plan.window;
  const R = w.x + w.w, Bm = w.y + w.h;
  const o = { l: 0, r: 0, t: 0, b: 0 };
  let measured = 0;
  for (const s of plan.steps) {
    const g = s.drag;
    if (!g || !g.from || !g.to) continue;   // coordinates are resolved at run time now
    measured++;
    const io = g.imgOff || { l: 104, r: 164, t: 26, b: 200 };
    const kind = (g.path && PATHS[g.path]) ? g.path : 'ease';
    const pts = PATHS[kind](g.from, g.to, g.steps || 30).concat([g.from, g.to]);
    for (const p of pts) {
      o.l = Math.max(o.l, w.x - (p.x - io.l));
      o.r = Math.max(o.r, (p.x + io.r) - R);
      o.t = Math.max(o.t, w.y - (p.y - io.t));
      o.b = Math.max(o.b, (p.y + io.b) - Bm);
    }
  }
  // Nothing to replay (gestures are measured at run time): fall back to what the
  // same gestures actually measured when coordinates were known — right edge 35px,
  // everything else inside the window.
  if (!measured) return { l: 20, r: 40, t: 0, b: 0 };
  return o;
}

function cropRect(plan) {
  const w = plan.frame || plan.window, d = plan.display;
  const o = overshoot(plan);
  const MARGIN = 18; // breathing room beyond the furthest overshoot
  // left = right, and top = bottom: whatever the display actually allows
  const side = Math.max(0, Math.min(Math.ceil(Math.max(o.l, o.r)) + MARGIN, w.x, d.w - (w.x + w.w)));
  const vert = Math.max(0, Math.min(Math.ceil(Math.max(o.t, o.b)) + MARGIN, w.y, d.h - (w.y + w.h)));
  const c = {
    x: w.x - side, y: w.y - vert,
    w: (w.w + side * 2) & ~1,
    h: (w.h + vert * 2) & ~1
  };
  console.log('    はみ出し実測 左' + Math.round(o.l) + ' 右' + Math.round(o.r) +
    ' 上' + Math.round(o.t) + ' 下' + Math.round(o.b) +
    ' → 余白 横' + side + ' 縦' + vert + '（枠 ' + w.w + '×' + w.h + ' → ' + c.w + '×' + c.h + '）');
  return c;
}

function startFfmpeg(plan, raw) {
  const c = cropRect(plan);
  const p = spawn(FFMPEG, ['-y', '-loglevel', 'error',
    '-f', 'avfoundation', '-capture_cursor', '1', '-framerate', '30', '-i', SCREEN_DEV,
    '-vf', 'crop=' + c.w + ':' + c.h + ':' + c.x + ':' + c.y,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', raw],
  { stdio: ['pipe', 'ignore', 'pipe'] });
  p.crop = c;
  p.err = '';
  p.stderr.on('data', (d) => { p.err += d; });
  return p;
}

function writeSubs(entries) {
  const p = path.join(OUT, '説明テキスト.md');
  const blocks = {};
  if (fs.existsSync(p)) {
    for (const part of fs.readFileSync(p, 'utf8').split(/\n## /).slice(1)) {
      const nl = part.indexOf('\n');
      blocks[part.slice(0, nl).trim()] = part.slice(nl + 1).replace(/\s+$/, '');
    }
  }
  for (const e of entries) {
    const body = [e.title ? '*' + e.title + '*' : '', ''].filter((x, i) => !(i === 0 && !x));
    if (!e.lines.length) body.push('（説明テキストなし）');
    else for (const l of e.lines) body.push('- `' + l.at + '` ' + l.text);
    blocks[e.file] = body.join('\n');
  }
  const md = ['# デモ動画の説明テキスト', '',
    '各MP4の映像には字幕を焼き込んでいません。以下が、そのぶんの説明文です。',
    '時刻は各動画の再生位置。', ''];
  const files = Object.keys(blocks).filter((f) => fs.existsSync(path.join(OUT, f)))
    .sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  for (const f of files) md.push('## ' + f, '', blocks[f], '');
  fs.writeFileSync(p, md.join('\n'), 'utf8');
  console.log('  → 説明テキスト.md（' + files.length + '本ぶん / 今回更新 ' + entries.length + '本）');
}

// ---------------------------------------------------------------- run
(async () => {
  for (const bin of [FFMPEG, CLICLICK]) {
    if (!fs.existsSync(bin)) { console.error('見つかりません: ' + bin); process.exit(1); }
  }
  // build the event poster on demand (the binary is not in the repo)
  const src = MOUSE + '.c';
  const stale = !fs.existsSync(MOUSE) ||
    (fs.existsSync(src) && fs.statSync(src).mtimeMs > fs.statSync(MOUSE).mtimeMs);
  if (stale) {
    const r = spawnSync('/usr/bin/clang', ['-O2', '-framework', 'ApplicationServices', '-o', MOUSE, src],
      { encoding: 'utf8' });
    if (r.status !== 0 || !fs.existsSync(MOUSE)) {
      console.error('mouse-drag のビルドに失敗しました:\n' + (r.stderr || ''));
      process.exit(1);
    }
    console.log('built: ' + path.basename(MOUSE));
  }
  // move RELATIVE to wherever the cursor is: a fixed target would look like a
  // failure whenever the pointer already happens to sit there
  // Release first: a drag session left over from an aborted run swallows pointer
  // moves, which looks exactly like a missing permission. Then try a few times.
  let moved = false, a = '', b = '';
  for (let i = 0; i < 3 && !moved; i++) {
    await mouse('u 0 0 0\n');
    await sleep(200);
    a = cursorPos();
    const [ax, ay] = a.split(',').map(Number);
    const probe = { x: (Number.isFinite(ax) ? ax : 500) + (i % 2 ? -60 : 60), y: (Number.isFinite(ay) ? ay : 500) - 40 };
    await mouse('p ' + probe.x + ' ' + probe.y + ' 0\n');
    await sleep(300);
    b = cursorPos();
    moved = !!b && b !== a;
    if (!moved) console.error('  カーソル移動を確認できず（' + (i + 1) + '/3）: ' + a + ' → 目標 ' + probe.x + ',' + probe.y + ' → ' + b);
  }
  if (!moved) {
    console.error('実カーソルが動きません。iTerm2 のアクセシビリティ権限を確認してください。');
    process.exit(1);
  }

  // The capture is wider than the app window on purpose, so whatever else is on
  // screen shows up in the margins (a Finder window did, in the first vault take).
  // Hide every other app first; the desktop picture is all that should be behind.
  await new Promise((res) => {
    const p = spawn('/usr/bin/osascript', ['-e',
      'tell application "System Events" to set visible of (every process whose visible is true and name is not "Electron") to false'],
    { stdio: 'ignore' });
    p.on('close', res); p.on('error', res);
  });
  await sleep(900);

  const subs = [];
  fs.rmSync(PLANFILE, { force: true });
  fs.rmSync(PLANFILE + '.done', { force: true });
  fs.rmSync(PLANFILE + '.status', { force: true });   // never trust a previous run's state
  const elArgs = ['electron', path.join('tools', 'dnd-plan.js'),
    '--scenes', SCENES.join(','), '--planfile', PLANFILE]
    .concat(WITH_REAL ? ['--real'] : []).concat(ROOT ? ['--root', ROOT] : []);
  const el = spawn('npx', elArgs, { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] });
  let elOut = '';
  el.stdout.on('data', (d) => { elOut += d; process.stdout.write(String(d).replace(/^/gm, '  | ')); });
  el.stderr.on('data', (d) => { elOut += d; });

  for (const n of SCENES) {
    const t0 = Date.now();
    while (!fs.existsSync(PLANFILE) && Date.now() - t0 < 1200000) await sleep(500);
    if (!fs.existsSync(PLANFILE)) {
      console.error('[' + n + '] プランが出ませんでした:\n' + elOut.slice(-800));
      break;
    }
    const plan = JSON.parse(fs.readFileSync(PLANFILE, 'utf8'));
    console.log('[' + n + '] ' + plan.scene.title + ' … gestures=' + plan.steps.filter((s) => s.drag).length);
    await sleep(1200);

    const raw = path.join(os.tmpdir(), 'gj-dnd-raw.mkv');
    let ff = null;
    if (!VERIFY) {
      fs.rmSync(raw, { force: true });
      ff = startFfmpeg(plan, raw);
      await sleep(1800); // let the capture settle before anything moves
    } else {
      console.log('  [verify] 録画なしでドラッグ検証');
    }

    const recStart = Date.now();
    const lines = [];
    for (const s of plan.steps) {
      if (s.caption) lines.push({ ms: Date.now() - recStart, text: s.caption });
      if (s.wait) await sleep(s.wait);
      if (s.drag) await doDrag(s.drag);
    }
    await sleep(900);

    if (ff) {
      try { ff.stdin.write('q'); ff.stdin.end(); } catch (e) {}
      await new Promise((res) => { ff.on('close', res); setTimeout(res, 9000); });
    }
    fs.rmSync(PLANFILE + '.status', { force: true });
    fs.writeFileSync(PLANFILE + '.done', '1');   // hand back to the plan process
    await sleep(400);

    if (VERIFY) { const fin = readStatus(); console.log('  [verify] シーン終了 tray=' + (fin && fin.tray) + ' dragging=' + (fin && fin.dragging)); continue; }
    if (!fs.existsSync(raw) || fs.statSync(raw).size < 20000) {
      console.error('  録画に失敗: ' + (ff.err || '').slice(0, 300));
      continue;
    }
    const out = path.join(OUT, plan.scene.file);
    spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-i', raw,
      '-vf', 'scale=1600:-2:flags=lanczos',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', out], { stdio: 'inherit' });
    fs.rmSync(raw, { force: true });
    const mmss = (ms) => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
    subs.push({ file: plan.scene.file, title: plan.scene.title, lines: lines.map((l) => ({ at: mmss(l.ms), text: l.text })) });
    console.log('  → ' + plan.scene.file + '（' + Math.round(fs.statSync(out).size / 1024).toLocaleString() + ' KB）');
    await sleep(800);
  }
  el.kill('SIGTERM');
  await mouse('u 0 0 0\n'); // never leave the button held
  if (subs.length) writeSubs(subs);
  console.log('DONE → ' + OUT);
})();
