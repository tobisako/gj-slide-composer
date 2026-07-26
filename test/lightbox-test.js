'use strict';
// E2E test: lightbox element-selection + AI edit pipeline.
//   stub mode (default):  npx electron test/lightbox-test.js
//   real mode:            REAL_CLAUDE=1 npx electron test/lightbox-test.js
// Stub mode swaps the claude CLI for a script that records the prompt/args,
// performs the edit itself, and emits stream-json — so the whole ai:edit IPC,
// spawn plumbing, stream parsing and single-file re-detection run for real.
const path = require('path');
const fs = require('fs');
const os = require('os');

const REAL = !!process.env.REAL_CLAUDE;
const BASE = process.env.GJ_TEST_TMP || os.tmpdir();
const TMP = fs.mkdtempSync(path.join(BASE, 'gj-lb-test-'));
const SLIDES = path.join(TMP, 'slides');
fs.mkdirSync(SLIDES, { recursive: true });
const SAMPLE = path.join(SLIDES, 'sample.html');

fs.writeFileSync(SAMPLE, [
  '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>サンプルデッキ</title>',
  '<style>',
  'deck-stage{display:block}',
  'section.sl{width:1080px;height:720px;display:block;position:relative;background:#fff;font-family:sans-serif;overflow:hidden}',
  'h1{font-size:52px} .lede{font-size:20px} .note{font-size:16px}',
  '.box{position:absolute;left:60px;top:300px;width:400px;height:120px;background:#e8f1fb;padding:12px}',
  '.bgframe{position:absolute;inset:0;background:#f6f6f2}',
  '</style></head>',
  '<body>',
  '<deck-stage>',
  '<section class="sl" data-screen-label="表紙">',
  '  <div class="bgframe"></div>',
  '  <h1 id="titleA">見出しA</h1>',
  '  <p class="lede">リード文サンプル</p>',
  '  <div class="box"><p class="note">ボックス内テキスト</p></div>',
  '</section>',
  '<section class="sl" data-screen-label="本編">',
  '  <h1>見出しB</h1>',
  '  <ul><li>項目1</li><li>項目2</li></ul>',
  '</section>',
  '</deck-stage>',
  '</body></html>'
].join('\n'));

// extra decks: a nested folder for the tree, plus names that only sort correctly
// when the comparator walks path segments (and sorts numerically)
const SUBDIR = path.join(SLIDES, 'sub', 'deep');
fs.mkdirSync(SUBDIR, { recursive: true });
const mkDeck = (p, label, n) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, [
    '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>' + label + '</title>',
    '<style>section.sl{width:1080px;height:720px;display:block;position:relative;background:#fff}</style></head>',
    '<body><deck-stage>',
    Array.from({ length: n || 1 }, (_, i) =>
      '<section class="sl" data-screen-label="' + label + (i + 1) + '"><h1>' + label + (i + 1) + '</h1></section>').join(''),
    '</deck-stage></body></html>'
  ].join('\n'));
};
mkDeck(path.join(SUBDIR, 'other.html'), '別デッキ');
mkDeck(path.join(SLIDES, 'zz-last.html'), 'あとの方');
mkDeck(path.join(SLIDES, 'あ-kana.html'), 'かな');
mkDeck(path.join(SLIDES, 'sub', '02-b.html'), 'サブB');
mkDeck(path.join(SLIDES, 'sub', '10-c.html'), 'サブC');
mkDeck(path.join(SLIDES, 'sub', '2-a.html'), 'サブA');
mkDeck(path.join(SLIDES, 'wide.html'), 'よこ', 8); // 8 slides: forces the row to overflow

// sidecar md (same basename as the html) + a user-pinned background md
const SAMPLE_MD = path.join(SLIDES, 'sample.md');
fs.writeFileSync(SAMPLE_MD, '# サンプルデッキの背景\nこれはE2Eテスト用のダミーデッキ。\n');
const BGMD = path.join(TMP, 'bg.md');
fs.writeFileSync(BGMD, '# 背景資料\nテスト用の背景資料ファイル。\n');

const EXPECT = REAL ? '実AI変更済み' : '変更済み見出し';
const INSTR = REAL ? '見出しのテキストを「実AI変更済み」に変える' : '見出しを「変更済み見出し」に変える';

const FAKE = path.join(TMP, 'fake-claude');
const PROMPT_LOG = path.join(TMP, 'prompt.txt');
const FAKE_DESIGN = path.join(TMP, 'apply-design.py');
if (!REAL) {
  // stands in for claude's mechanical work in design mode: tag the FIRST slide and
  // paste the <style> block from the prompt verbatim before </head>
  fs.writeFileSync(FAKE_DESIGN, [
    'import re, sys',
    'prompt = open(sys.argv[1], encoding="utf-8").read()',
    'target = open(sys.argv[2], encoding="utf-8").read()',
    'deco = len(sys.argv) > 3 and sys.argv[3] == "deco"',
    'OPEN = \'<section class="sl" data-screen-label="表紙"\'',
    'def strip_layer(s):',
    '    i = s.find(\'<div class="gjs-deco-layer"\')',
    '    if i < 0: return s',
    '    depth = 0; j = i',
    '    while j < len(s):',
    '        if s.startswith("<div", j): depth += 1; j += 4',
    '        elif s.startswith("</div>", j):',
    '            depth -= 1; j += 6',
    '            if depth == 0: return s[:i] + s[j:]',
    '        else: j += 1',
    '    return s',
    'def set_attr(s, attr, val):',
    '    i = s.find(OPEN)',
    '    if i < 0: return s',
    '    j = s.find(">", i)',
    '    tag = re.sub(r\'\\s\' + attr + r\'="[^"]*"\', "", s[i:j])',
    '    if val is not None: tag += \' %s="%s"\' % (attr, val)',
    '    return s[:i] + tag + s[j:]',
    'if deco:',
    '    target = set_attr(strip_layer(target), "data-gjs-deco", None)',
    '    layer = next((l for l in prompt.split("\\n") if l.startswith(\'<div class="gjs-deco-layer"\')), None)',
    '    st = re.search(r\'(<style data-gjs-deco-css="1">[\\s\\S]*?</style>)\', prompt)',
    '    if layer:',
    '        target = set_attr(target, "data-gjs-deco", "on")',
    '        k = target.find(">", target.find(OPEN)) + 1',
    '        target = target[:k] + layer + target[k:]',
    '        if st and "data-gjs-deco-css" not in target:',
    '            target = target.replace("</head>", st.group(1) + "\\n</head>", 1)',
    '    open(sys.argv[2], "w", encoding="utf-8").write(target)',
    '    raise SystemExit',
    'm = re.search(r\'data-gjs-theme="([^"]+)"\', prompt)',
    's = re.search(r\'(<style data-gjs-theme-css="[^"]+">[\\s\\S]*?</style>)\', prompt)',
    'if m and s:',
    '    target = set_attr(target, "data-gjs-theme", m.group(1))',
    '    target = target.replace("</head>", s.group(1) + "\\n</head>", 1)',
    '    open(sys.argv[2], "w", encoding="utf-8").write(target)'
  ].join('\n'));
  fs.writeFileSync(FAKE, [
    '#!/bin/bash',
    '# stub claude CLI: record args+prompt, edit the target file, emit stream-json',
    'PROMPT=$(cat)',
    'printf "%s\\n" "$@" > "' + PROMPT_LOG + '.args"',
    'printf "%s" "$PROMPT" > "' + PROMPT_LOG + '"',
    'FILE=$(printf "%s" "$PROMPT" | grep -m1 "^対象ファイル: " | sed "s/^対象ファイル: //")',
    '# key off the *-css markers: they only appear in design/deco prompts, never in a',
    '# plain request that merely quotes a slide tag carrying those attributes',
    'if printf "%s" "$PROMPT" | grep -q "data-gjs-deco-css"; then',
    '  /usr/bin/python3 "' + FAKE_DESIGN + '" "' + PROMPT_LOG + '" "$FILE" deco',
    'elif printf "%s" "$PROMPT" | grep -q "data-gjs-theme-css"; then',
    '  /usr/bin/python3 "' + FAKE_DESIGN + '" "' + PROMPT_LOG + '" "$FILE"',
    '# chat-style requests must not edit the file',
    'elif ! printf "%s" "$PROMPT" | grep -q "チャットテスト"; then',
    '/usr/bin/python3 -c "import sys; p=sys.argv[1]; s=open(p,encoding=\'utf-8\').read(); open(p,\'w\',encoding=\'utf-8\').write(s.replace(\'見出しA\',\'変更済み見出し\'))" "$FILE"',
    'fi',
    'echo \'{"type":"system","subtype":"init","model":"fake-model"}\'',
    'echo \'{"type":"assistant","message":{"content":[{"type":"text","text":"編集します"},{"type":"tool_use","name":"Edit","input":{"file_path":"sample.html"}}]}}\'',
    'echo \'{"type":"result","subtype":"success","is_error":false,"result":"見出しAを変更済み見出しに変更しました"}\'',
    'exit 0'
  ].join('\n'), { mode: 0o755 });
  process.env.CLAUDE_BIN = FAKE;
}
process.env.GJ_VAULT = SLIDES;

const { app, BrowserWindow } = require('electron');
require('../main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, iv) {
  timeout = timeout || 15000; iv = iv || 250;
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('timeout waiting');
    await sleep(iv);
  }
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    await sleep(400);
    const win = BrowserWindow.getAllWindows()[0];
    await waitFor(async () => !win.webContents.isLoading());
    const ex = (js) => win.webContents.executeJavaScript(js, true);

    // 1) scan
    await ex('(async()=>{ const r = await gj.scanFolder(' + JSON.stringify(SLIDES) + '); await startScan(r.root, r.files); })()');
    const n = await waitFor(() => ex('Object.keys(slides).length'), 40000);
    console.log('[test] slides detected:', n);
    if (n !== 16) throw new Error('expected 16 slides across 8 decks, got ' + n);

    // 1a) display order: folder hierarchy, decks before subfolders, ABC/あいうえお + numeric
    const order = await ex('Array.from(document.querySelectorAll("#grid .group")).map(g=>g.dataset.rel)');
    const want = ['sample.html', 'wide.html', 'zz-last.html', 'あ-kana.html',
      'sub/2-a.html', 'sub/02-b.html', 'sub/10-c.html', 'sub/deep/other.html'];
    if (JSON.stringify(order) !== JSON.stringify(want)) {
      throw new Error('grid order wrong:\n  got  ' + JSON.stringify(order) + '\n  want ' + JSON.stringify(want));
    }
    console.log('[test] deck order follows the folder hierarchy, sorted naturally');

    // 1a2) every deck renders as ONE row that scrolls sideways when it overflows
    const rows = await ex([
      '(()=>{',
      '  const out = [];',
      "  document.querySelectorAll('#grid .cards').forEach(c=>{",
      '    const cs = getComputedStyle(c);',
      "    const tops = new Set(Array.from(c.querySelectorAll('.card')).map(k=>Math.round(k.getBoundingClientRect().top)));",
      '    out.push({ wrap: cs.flexWrap, ox: cs.overflowX, lines: tops.size, over: c.scrollWidth > c.clientWidth });',
      '  });',
      '  return out;',
      '})()'
    ].join('\n'));
    if (!rows.length) throw new Error('no card rows rendered');
    for (const r of rows) {
      if (r.wrap !== 'nowrap' || r.ox !== 'auto') throw new Error('cards row is not a single scrollable line: ' + JSON.stringify(r));
      if (r.lines !== 1) throw new Error('cards wrapped onto ' + r.lines + ' lines');
    }
    if (!rows.some((r) => r.over)) throw new Error('the 8-slide deck should overflow its row (scrollbar case untested)');
    const scrolled = await ex([
      '(()=>{',
      "  const row = Array.from(document.querySelectorAll('#grid .cards')).find(c=>c.scrollWidth>c.clientWidth);",
      '  row.scrollLeft = 250;',
      '  return row.scrollLeft;',
      '})()'
    ].join('\n'));
    if (scrolled < 1) throw new Error('overflowing row did not scroll horizontally');
    console.log('[test] each deck is a single row + horizontal scroll works');

    // 1b) folder tree: nested folders with deck counts; clicking one filters the grid
    const tree = await ex([
      '(()=>{',
      "  const rows = Array.from(document.querySelectorAll('#tree .row'));",
      '  return {',
      "    labels: rows.map(r=>r.querySelector('.nm').textContent + '=' + r.querySelector('.cnt').textContent),",
      "    total: document.querySelector('#treeCount').textContent };",
      '})()'
    ].join('\n'));
    if (tree.total !== '8') throw new Error('tree root count should be 8 decks: ' + JSON.stringify(tree));
    if (!tree.labels.some((l) => l.startsWith('sub=4')) || !tree.labels.some((l) => l.startsWith('deep=1'))) {
      throw new Error('nested folder counts wrong: ' + JSON.stringify(tree.labels));
    }
    const filtered = await ex([
      '(()=>{',
      "  const rows = Array.from(document.querySelectorAll('#tree .row'));",
      "  const sub = rows.find(r=>r.querySelector('.nm').textContent === 'sub');",
      '  sub.click();',
      '  const vis = Array.from(document.querySelectorAll(".group")).filter(g=>!g.classList.contains("hidden")).map(g=>g.dataset.rel);',
      "  return { folderFilter, vis, summary: document.querySelector('#gridSummary').textContent };",
      '})()'
    ].join('\n'));
    if (filtered.folderFilter !== 'sub' || filtered.vis.length !== 4 || !filtered.vis.every((r) => r.startsWith('sub/'))) {
      throw new Error('folder click did not filter the grid: ' + JSON.stringify(filtered));
    }
    await ex('(()=>{ const r = Array.from(document.querySelectorAll("#tree .row"))[0]; r.click(); })()'); // back to すべて
    const back = await ex('Array.from(document.querySelectorAll(".group")).filter(g=>!g.classList.contains("hidden")).length');
    if (back !== 8) throw new Error('root folder should show all decks, got ' + back);

    // 1c) "フォルダ以下を一覧表示" checkbox: off = only decks directly in the folder
    const shallow = await ex([
      '(()=>{',
      "  const cb = document.querySelector('#treeDeep');",
      "  cb.checked = false; cb.dispatchEvent(new Event('change'));",
      '  const vis = Array.from(document.querySelectorAll(".group")).filter(g=>!g.classList.contains("hidden")).map(g=>g.dataset.rel);',
      "  const counts = Array.from(document.querySelectorAll('#tree .row')).map(r=>r.querySelector('.nm').textContent+'='+r.querySelector('.cnt').textContent);",
      '  return { vis, counts };',
      '})()'
    ].join('\n'));
    if (shallow.vis.length !== 4 || shallow.vis.some((r) => r.includes('/'))) {
      throw new Error('shallow mode must show only root-level decks: ' + JSON.stringify(shallow.vis));
    }
    if (!shallow.counts.some((c) => c.startsWith('sub=3'))) throw new Error('counts should switch to direct-only: ' + JSON.stringify(shallow.counts));
    const deepAgain = await ex([
      '(()=>{',
      "  const cb = document.querySelector('#treeDeep');",
      "  cb.checked = true; cb.dispatchEvent(new Event('change'));",
      '  return Array.from(document.querySelectorAll(".group")).filter(g=>!g.classList.contains("hidden")).length;',
      '})()'
    ].join('\n'));
    if (deepAgain !== 8) throw new Error('deep mode should show all decks again, got ' + deepAgain);
    console.log('[test] folder tree + 「フォルダ以下を一覧表示」 toggle OK (' + tree.labels.join(', ') + ')');

    const uid = JSON.stringify(SAMPLE + '::0');

    // 2) lightbox opens; iframe doc reachable; input form always visible; sidecar md detected
    await ex('openLightbox(' + uid + ')');
    await waitFor(() => ex('!!(lbState && lbState.doc && lbRoot())'));
    if (!(await ex("!!document.querySelector('#lbTa')"))) throw new Error('AI input form not visible on open');
    const sc = await ex('slides[' + uid + '].sidecarMd');
    if (sc !== SAMPLE_MD) throw new Error('sidecar md not detected: ' + sc);
    await ex('aiBgFile = ' + JSON.stringify(BGMD)); // pin background md for this run
    console.log('[test] lightbox open, permanent form + sidecar md OK');

    // 3) selection APIs (same code paths the mouse handlers call)
    const selOk = await ex("(()=>{ const h = lbRoot().querySelector('#titleA'); setSel([h]); return lbState.sel.length === 1 && !!document.querySelector('.lb-selbox'); })()");
    if (!selOk) throw new Error('setSel / selection box failed');
    const mq = await ex([
      '(()=>{',
      '  const f = marqueeSelect({x0:0,y0:0,x1:1080,y1:720});',
      "  const frameIn = f.some(n => String(n.className||'').includes('bgframe'));",
      '  const p = pickAt(80,80);',
      '  const pEmpty = pickAt(540,700);',
      "  const h = lbRoot().querySelector('#titleA');",
      '  const v = visualRect(h);',
      "  const tight = marqueeSelect({x0:v.left-4,y0:v.top-4,x1:v.right+4,y1:v.bottom+4}).some(n=>n.id==='titleA');",
      "  const half = marqueeSelect({x0:v.left-4,y0:v.top-4,x1:v.left+(v.right-v.left)*0.6,y1:v.bottom+4}).some(n=>n.id==='titleA');",
      '  return { found:f.length, frameIn, pick:p?p.tagName:null, pickEmpty:pEmpty?pEmpty.tagName:null, tight, half };',
      '})()'
    ].join('\n'));
    console.log('[test] marquee(all)=' + mq.found + ', frameIn=' + mq.frameIn + ', pick=' + mq.pick +
      ', pickEmpty=' + mq.pickEmpty + ', inkContain=' + mq.tight + ', centerFallback=' + mq.half);
    if (mq.found !== 3) throw new Error('marquee over whole slide should find 3 elements, got ' + mq.found);
    if (mq.frameIn) throw new Error('full-slide frame must not be selectable');
    if (mq.pick !== 'H1') throw new Error('pickAt(80,80) should hit H1, got ' + mq.pick);
    if (mq.pickEmpty !== null) throw new Error('pickAt on empty area should hit nothing (frame excluded), got ' + mq.pickEmpty);
    if (!mq.tight) throw new Error('ink-rect containment failed: marquee around visible text must select the block element');
    if (!mq.half) throw new Error('centre fallback failed: partial marquee over text must still select the element');

    // 3c) real mouse-event path: marquee starting OUTSIDE the slide (on the stage)
    const drag = await ex([
      '(()=>{',
      '  setSel([]);',
      "  const stage = document.querySelector('#lbStage');",
      "  const wrR = document.querySelector('#lbWrap').getBoundingClientRect();",
      '  const s = lbState.scale;',
      '  const mk = (t, x, y) => new MouseEvent(t, { bubbles:true, cancelable:true, button:0, clientX:Math.round(x), clientY:Math.round(y) });',
      "  stage.dispatchEvent(mk('mousedown', wrR.left - 18, wrR.top - 18));",
      "  document.dispatchEvent(mk('mousemove', wrR.left + 600*s, wrR.top + 200*s));",
      "  document.dispatchEvent(mk('mouseup',   wrR.left + 600*s, wrR.top + 200*s));",
      "  return lbState.sel.map(o=>o.el.tagName).join(',');",
      '})()'
    ].join('\n'));
    if (!drag.includes('H1')) throw new Error('stage-origin marquee failed, selected: [' + drag + ']');
    console.log('[test] marquee starting outside the slide works: [' + drag + ']');

    // 4) AI edit through the real ai:edit IPC
    await ex("(()=>{ const h = lbRoot().querySelector('#titleA'); setSel([h]); runAiEdit('modify', " + JSON.stringify(INSTR) + '); })()');
    await waitFor(() => ex('!!(lbState && lbState.busy)'), 10000);
    console.log('[test] claude ' + (REAL ? '(REAL)' : '(stub)') + ' running…');
    await waitFor(() => ex('!lbState || !lbState.busy'), REAL ? 480000 : 60000, 1000);

    const after = fs.readFileSync(SAMPLE, 'utf8');
    if (!after.includes(EXPECT)) throw new Error('source file was not edited (missing: ' + EXPECT + ')');
    if (!after.includes('見出しB')) throw new Error('slide 2 was damaged');
    if (!after.includes('リード文サンプル')) throw new Error('sibling element was damaged');
    console.log('[test] source file edited; other elements intact');

    // 5) re-detection refreshed the in-memory slide
    await waitFor(() => ex('!!(slides[' + uid + '] && slides[' + uid + '].bodyHTML.includes(' + JSON.stringify(EXPECT) + '))'), 20000);
    console.log('[test] slide re-detected with new content');

    // 5b) run log sits at the BOTTOM of the right sidebar; the input form stays visible
    const logState = await ex([
      '(()=>({',
      "  hasForm: !!document.querySelector('#lbTa'),",
      "  inSideBottom: !!document.querySelector('.lb-side .lb-side-sec:last-child #lbLog'),",
      "  lines: document.querySelectorAll('#lbLog .lb-logline').length,",
      "  hasDone: !!document.querySelector('#lbLog .lb-logline.done'),",
      "  sendEnabled: !document.querySelector('#lbSend').disabled,",
      "  spinnerShown: document.querySelector('#lbLogSpin').offsetParent !== null,",
      "  spinnerAnimating: getComputedStyle(document.querySelector('#lbLogSpin')).animationName !== 'none',",
      "  stopShown: document.querySelector('#lbLogStop').offsetParent !== null",
      '}))()'
    ].join('\n'));
    if (logState.spinnerShown || logState.spinnerAnimating) {
      throw new Error('spinner must stop and hide when the run finishes: ' + JSON.stringify(logState));
    }
    if (logState.stopShown) throw new Error('⏹ 中止 must disappear when the run finishes');
    if (!logState.hasForm) throw new Error('input form must stay visible during/after a run');
    if (!logState.inSideBottom) throw new Error('log must be the last section of the right sidebar');
    if (logState.lines < 2 || !logState.hasDone) throw new Error('log lines missing: ' + JSON.stringify(logState));
    if (!logState.sendEnabled) throw new Error('send button should be re-enabled after the run');
    console.log('[test] run log at sidebar bottom + form stays visible OK');

    // 5c) both side panels resize by dragging their divider
    // (widths persist in localStorage across runs — reset to the CSS defaults first)
    await ex("['lbRail','lbSide'].forEach(id=>{ try{localStorage.removeItem('gj.w.'+id);}catch(e){} document.querySelector('#'+id).style.width=''; })");
    for (const [id, dir] of [['lbRail', 1], ['lbSide', -1]]) {
      const rz = await ex([
        '(()=>{',
        "  const pane = document.querySelector('#" + id + "');",
        '  const before = pane.getBoundingClientRect().width;',
        "  const h = document.querySelector('.lb-rz[data-lbtarget=\"" + id + "\"]');",
        '  const r = h.getBoundingClientRect();',
        "  const mk = (t,x) => new MouseEvent(t,{bubbles:true,cancelable:true,button:0,clientX:Math.round(x),clientY:Math.round(r.top+5)});",
        "  h.dispatchEvent(mk('mousedown', r.left+3));",
        "  document.dispatchEvent(mk('mousemove', r.left+3+(" + dir + '*60)));',
        "  document.dispatchEvent(mk('mouseup', r.left+3+(" + dir + '*60)));',
        "  return { before, after: pane.getBoundingClientRect().width, saved: localStorage.getItem('gj.w." + id + "') };",
        '})()'
      ].join('\n'));
      if (!(rz.after > rz.before + 40)) throw new Error(id + ' resize failed: ' + JSON.stringify(rz));
      if (!rz.saved) throw new Error(id + ' width not persisted');
    }
    console.log('[test] left rail + right sidebar are drag-resizable (persisted)');

    // 6) history: snapshots + index.json + CHANGELOG.md in <root>/.gj-html-slide/
    const HDIR = path.join(SLIDES, '.gj-html-slide');
    const idxPath = path.join(HDIR, 'history', 'index.json');
    if (!fs.existsSync(idxPath)) throw new Error('history index.json not created');
    let idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (idx.length !== 1) throw new Error('expected 1 history entry, got ' + idx.length);
    const ent = idx[0];
    if (ent.file !== SAMPLE || ent.mode !== 'modify') throw new Error('bad history entry: ' + JSON.stringify(ent));
    if (!fs.readFileSync(path.join(HDIR, ent.before), 'utf8').includes('見出しA')) throw new Error('before snapshot wrong');
    if (!fs.readFileSync(path.join(HDIR, ent.after), 'utf8').includes(EXPECT)) throw new Error('after snapshot wrong');
    if (!fs.existsSync(path.join(HDIR, 'CHANGELOG.md'))) throw new Error('CHANGELOG.md missing');
    const hl = await ex('gj.historyList({ root: currentRoot, file: ' + JSON.stringify(SAMPLE) + ' })');
    if (!hl.length || hl[0].id !== ent.id || !hl[0].matchesCurrent) throw new Error('historyList wrong: ' + JSON.stringify(hl));
    console.log('[test] history recorded: snapshots + index + changelog OK');

    // 6b) left rail: 現在 + 1 version, thumbnail renders, click previews the old state
    await ex('loadHistory()');
    const rail = await ex([
      '(()=>{',
      "  const its = Array.from(document.querySelectorAll('#lbRailList .lb-rit'));",
      "  return { n: its.length, ids: its.map(n=>n.dataset.hid), activeIsCurrent: its[0].classList.contains('active') };",
      '})()'
    ].join('\n'));
    if (rail.n !== 2 || rail.ids[0] !== 'current' || rail.ids[1] !== ent.id) {
      throw new Error('rail items wrong: ' + JSON.stringify(rail));
    }
    if (!rail.activeIsCurrent) throw new Error('rail should start with 現在 active');
    const thumbOk = await ex([
      '(async()=>{',
      "  const th = document.querySelectorAll('#lbRailList .lb-rit-thumb')[1];",
      '  await mountRailThumb(th);',
      "  return !!th.querySelector('iframe');",
      '})()'
    ].join('\n'));
    if (!thumbOk) throw new Error('history thumbnail did not render');
    await ex('previewVersion(' + JSON.stringify(ent.id) + ')');
    const pv = await ex([
      '(()=>({',
      '  id: lbState.preview && lbState.preview.id,',
      "  hasOld: !!(curSlide() && curSlide().bodyHTML.includes('見出しA')),",
      "  barShown: !document.querySelector('#lbPrevBar').classList.contains('hidden'),",
      "  activeId: (document.querySelector('#lbRailList .lb-rit.active')||{}).dataset.hid,",
      "  fileUnchanged: true })",
      ')()'
    ].join('\n'));
    if (pv.id !== ent.id || !pv.hasOld || !pv.barShown || pv.activeId !== ent.id) {
      throw new Error('preview state wrong: ' + JSON.stringify(pv));
    }
    if (!fs.readFileSync(SAMPLE, 'utf8').includes(EXPECT)) throw new Error('preview must not touch the file');
    await ex('previewVersion(null)');
    if (await ex('!!(lbState && lbState.preview)')) throw new Error('returning to current failed');
    console.log('[test] rail (現在 + versions) + thumbnail + past-version preview OK');

    // 7) undo restores the original content and is itself recorded
    const un = await ex('doUndo(' + JSON.stringify(ent.id) + ')');
    if (!un) throw new Error('doUndo returned false');
    const restored = fs.readFileSync(SAMPLE, 'utf8');
    if (!restored.includes('見出しA') || restored.includes(EXPECT)) throw new Error('undo did not restore the file');
    await waitFor(() => ex('!!(slides[' + uid + '] && slides[' + uid + "].bodyHTML.includes('見出しA'))"), 20000);
    idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (idx.length !== 2 || idx[1].mode !== 'undo' || idx[0].undoneBy !== idx[1].id) {
      throw new Error('undo entry not recorded correctly: ' + JSON.stringify(idx.map((r) => ({ mode: r.mode, undoneBy: r.undoneBy }))));
    }
    console.log('[test] undo restored the file and was recorded in history');

    // 8) prompt / CLI-flag content (stub mode only)
    if (!REAL) {
      const prompt = fs.readFileSync(PROMPT_LOG, 'utf8');
      const args = fs.readFileSync(PROMPT_LOG + '.args', 'utf8');
      for (const m of ['対象ファイル: ' + SAMPLE, '対象スライド: 1枚目（全2枚）', '選択要素 1/1', '【依頼】' + INSTR, 'titleA',
        '背景情報', SAMPLE_MD, BGMD, '必ずしも編集指示とは限らない']) {
        if (!prompt.includes(m)) throw new Error('prompt missing marker: ' + m);
      }
      for (const m of ['-p', 'stream-json', 'acceptEdits', path.dirname(BGMD), '--model', 'claude-opus-5', '--effort', 'max']) {
        if (!args.includes(m)) throw new Error('CLI args missing: ' + m);
      }
      console.log('[test] prompt (bg md + sidecar md + chat allowance) + CLI flags (opus-5 / max) OK');
    }

    // 8b) design catalog: bundled list, live preview, apply to THIS slide only (stub mode)
    if (!REAL) {
      const DID = 'pds-glassmorphism';
      const menu = await ex([
        '(()=>{',
        '  showCtxMenu(200,200);',
        "  const items = Array.from(document.querySelectorAll('#ctxMenu .ctx-item')).map(n=>n.textContent);",
        '  hideCtxMenu();',
        '  return items;',
        '})()'
      ].join('\n'));
      if (!menu.some((t) => t.includes('デザイン変更'))) throw new Error('context menu missing デザイン変更: ' + JSON.stringify(menu));

      const picker = await ex([
        '(()=>{',
        '  openDesignPicker();',
        "  return { open: !document.querySelector('#lbDesigns').classList.contains('hidden'),",
        "           cards: document.querySelectorAll('#dsgGrid .dsg-card').length,",
        "           tabs: document.querySelectorAll('#dsgTabs .dsg-tab').length,",
        '           total: GJDesigns.designs.length,',
        "           bar: !document.querySelector('#lbDesignBar').classList.contains('hidden') };",
        '})()'
      ].join('\n'));
      if (!picker.open || !picker.bar) throw new Error('design picker did not open: ' + JSON.stringify(picker));
      if (picker.total < 100 || picker.cards !== picker.total) throw new Error('design list wrong: ' + JSON.stringify(picker));
      if (picker.tabs !== 5) throw new Error('expected すべて + 4 groups tabs, got ' + picker.tabs);

      // cards must keep their natural height in BOTH the overflowing "すべて" list
      // and a small group (an auto-row grid inside a flex scroll container collapsed
      // them to ~2px, clipping the swatch and the name)
      const cardH = async (group) => ex([
        '(()=>{',
        '  dsgState.group = ' + JSON.stringify(group) + '; renderDesignTabs(); renderDesignGrid();',
        "  const g = document.querySelector('#dsgGrid');",
        "  const c = g.querySelector('.dsg-card');",
        "  const sw = c.querySelector('.dsg-sw');",
        "  const nm = c.querySelector('.dsg-nm');",
        '  const cb = c.getBoundingClientRect(), nb = nm.getBoundingClientRect();',
        '  return { card: Math.round(cb.height), sw: Math.round(sw.getBoundingClientRect().height),',
        '           nameInside: nb.bottom <= cb.bottom + 0.5, scrolls: g.scrollHeight > g.clientHeight,',
        "           n: g.querySelectorAll('.dsg-card').length };",
        '})()'
      ].join('\n'));
      for (const grp of ['', 'ppt']) {
        const m = await cardH(grp);
        const label = grp || 'すべて';
        if (m.card < m.sw + 20) throw new Error('design card collapsed in ' + label + ': ' + JSON.stringify(m));
        if (!m.nameInside) throw new Error('design name clipped in ' + label + ': ' + JSON.stringify(m));
      }
      const all = await cardH('');
      if (!all.scrolls) throw new Error('the full list should scroll, not squeeze: ' + JSON.stringify(all));

      // the catalog shows exactly 2 rows of cards; the rest scrolls
      const twoRows = await ex([
        '(()=>{',
        "  const g = document.querySelector('#dsgGrid');",
        "  const c = g.querySelector('.dsg-card');",
        '  const h = c.getBoundingClientRect().height;',
        '  const cs = getComputedStyle(g);',
        '  const pad = parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom);',
        '  const gap = parseFloat(cs.rowGap);',
        '  return { visH: g.clientHeight, want: Math.round(h*2+gap+pad), rowH: Math.round(h) };',
        '})()'
      ].join('\n'));
      if (Math.abs(twoRows.visH - twoRows.want) > 4) {
        throw new Error('design list should be exactly 2 rows tall: ' + JSON.stringify(twoRows));
      }
      console.log('[test] design list shows 2 rows (' + twoRows.visH + 'px for ' + twoRows.rowH + 'px cards)');

      // neither the catalog nor the apply/cancel panel may cover the slide
      const clearD = await ex([
        '(()=>{',
        '  const r = (s) => document.querySelector(s).getBoundingClientRect();',
        "  const w = r('#lbWrap'), cat = r('#lbDesigns'), bar = r('#lbDesignBar');",
        '  const ov = (a,b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);',
        '  return { catalog: ov(w,cat), bar: ov(w,bar), h: Math.round(w.height) };',
        '})()'
      ].join('\n'));
      if (clearD.catalog || clearD.bar) throw new Error('design UI covers the slide: ' + JSON.stringify(clearD));
      console.log('[test] slide stays fully visible beside/above the design panels');

      const beforeApply = fs.readFileSync(SAMPLE, 'utf8');
      const prev = await ex([
        '(()=>{',
        '  selectDesign(' + JSON.stringify(DID) + ');',
        '  const root = lbRoot();',
        "  const st = lbState.doc.getElementById('gjs-preview-theme');",
        '  return { attr: root.getAttribute(GJDesigns.ATTR),',
        '           cssLen: st ? st.textContent.length : 0,',
        "           bg: lbState.doc.defaultView.getComputedStyle(root).backgroundColor };",
        '})()'
      ].join('\n'));
      if (prev.attr !== DID || prev.cssLen < 100) throw new Error('live preview not applied: ' + JSON.stringify(prev));
      if (prev.bg !== 'rgb(26, 26, 78)') throw new Error('preview bg not the design bg: ' + prev.bg);
      if (fs.readFileSync(SAMPLE, 'utf8') !== beforeApply) throw new Error('preview must not touch the file');
      console.log('[test] design catalog: ' + picker.total + ' designs bundled, live preview OK');

      // the picker + apply/cancel buttons must disappear the moment the run starts
      const during = await ex([
        '(()=>{',
        '  const p = commitDesign();',
        "  const shot = { list: document.querySelector('#lbDesigns').classList.contains('hidden'),",
        "                 bar: document.querySelector('#lbDesignBar').classList.contains('hidden'),",
        '                 busy: !!(lbState && lbState.busy) };',
        '  return p.then(()=>shot);',
        '})()'
      ].join('\n'));
      if (!during.busy) throw new Error('design run did not start');
      if (!during.list || !during.bar) throw new Error('design picker must be hidden while applying: ' + JSON.stringify(during));
      console.log('[test] design picker + buttons hidden as soon as the run starts');
      const after = fs.readFileSync(SAMPLE, 'utf8');
      if (!after.includes('data-gjs-theme="' + DID + '"')) throw new Error('theme attribute not written to the slide');
      if (!after.includes('<style data-gjs-theme-css="' + DID + '">')) throw new Error('theme style block not written');
      const tagged = (after.match(/<section[^>]*\sdata-gjs-theme=/g) || []).length;
      if (tagged !== 1) throw new Error('theme must be applied to exactly one slide, tagged=' + tagged);
      if (!/<section class="sl" data-screen-label="本編">/.test(after)) throw new Error('the other slide must be untouched');
      const cssInFile = await ex('GJDesigns.themeCSS(' + JSON.stringify(DID) + ')');
      if (!after.includes(cssInFile)) throw new Error('file CSS differs from the previewed CSS');
      const idxD = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
      const dEnt = idxD[idxD.length - 1];
      if (dEnt.mode !== 'design' || dEnt.designId !== DID) throw new Error('design history entry wrong: ' + JSON.stringify(dEnt));
      if (await ex('!!(lbState && lbState.design)')) throw new Error('design picker should close after applying');
      console.log('[test] design applied to this slide only + recorded in history (preview CSS == file CSS)');
    }

    // 8c) decorative objects: submenu → add / remove / re-roll, live preview, apply (stub mode)
    if (!REAL) {
      const sub = await ex([
        '(()=>{',
        '  showCtxMenu(200,200);',
        "  const parent = Array.from(document.querySelectorAll('#ctxMenu .ctx-item')).find(n=>n.textContent.includes('装飾オブジェクト'));",
        "  parent.dispatchEvent(new MouseEvent('mouseenter'));",
        "  const items = Array.from(document.querySelectorAll('#ctxSub .ctx-item')).map(n=>n.textContent);",
        '  hideCtxMenu();',
        '  return items;',
        '})()'
      ].join('\n'));
      for (const want of ['装飾を増やす', '装飾を減らす', 'ランダム装飾']) {
        if (!sub.some((t) => t.includes(want))) throw new Error('deco submenu missing "' + want + '": ' + JSON.stringify(sub));
      }

      const before = fs.readFileSync(SAMPLE, 'utf8');
      const st1 = await ex([
        '(()=>{',
        '  decoAdjust(2); decoAdjust(2);',
        '  const root = lbRoot();',
        "  const layer = root.querySelector(':scope > .' + GJDecos.LAYER_CLASS);",
        '  return { n: lbState.deco.items.length,',
        "           inDom: layer ? layer.children.length : 0,",
        '           attr: root.getAttribute(GJDecos.ATTR),',
        "           barShown: !document.querySelector('#lbDesignBar').classList.contains('hidden'),",
        "           anchors: lbState.deco.items.map(i=>i.anchor) };",
        '})()'
      ].join('\n'));
      if (st1.n !== 4 || st1.inDom !== 4 || st1.attr !== 'on' || !st1.barShown) {
        throw new Error('deco add failed: ' + JSON.stringify(st1));
      }
      // the floating panel must never sit on top of the slide: decorations live in
      // the margins, so an overlapping panel hides exactly what you are judging
      const clear = await ex([
        '(()=>{',
        '  const r = (s) => document.querySelector(s).getBoundingClientRect();',
        "  const wrap = r('#lbWrap'), bar = r('#lbDesignBar');",
        '  const overlap = !(wrap.right <= bar.left || wrap.left >= bar.right || wrap.bottom <= bar.top || wrap.top >= bar.bottom);',
        '  return { overlap, wrapRight: Math.round(wrap.right), barLeft: Math.round(bar.left) };',
        '})()'
      ].join('\n'));
      if (clear.overlap) throw new Error('deco panel overlaps the slide: ' + JSON.stringify(clear));
      if (new Set(st1.anchors).size !== st1.anchors.length) throw new Error('decorations stacked on the same anchor: ' + JSON.stringify(st1.anchors));
      if (fs.readFileSync(SAMPLE, 'utf8') !== before) throw new Error('deco preview must not touch the file');

      const st2 = await ex("(()=>{ decoAdjust(-2); return { n: lbState.deco.items.length, inDom: lbRoot().querySelector(':scope > .'+GJDecos.LAYER_CLASS).children.length }; })()");
      if (st2.n !== 2 || st2.inDom !== 2) throw new Error('deco remove failed: ' + JSON.stringify(st2));

      const st3 = await ex([
        '(()=>{',
        '  const was = lbState.deco.items.map(i=>i.html).join("");',
        '  decoRandom();',
        '  return { n: lbState.deco.items.length, changed: lbState.deco.items.map(i=>i.html).join("") !== was };',
        '})()'
      ].join('\n'));
      if (st3.n !== 2 || !st3.changed) throw new Error('random re-roll did not change the set: ' + JSON.stringify(st3));

      await ex('commitDeco()');
      const afterDeco = fs.readFileSync(SAMPLE, 'utf8');
      if (!/<section class="sl"[^>]*\sdata-gjs-deco="on"[^>]*>/.test(afterDeco)) throw new Error('deco attribute not written');
      if ((afterDeco.match(/<section[^>]*\sdata-gjs-deco=/g) || []).length !== 1) throw new Error('deco must tag exactly one slide');
      if (!afterDeco.includes('<style data-gjs-deco-css="1">')) throw new Error('deco style block not written');
      if ((afterDeco.match(/class="gjs-deco-layer"/g) || []).length !== 1) throw new Error('expected exactly one deco layer');
      if ((afterDeco.match(/class="gjs-deco"/g) || []).length !== 2) throw new Error('expected 2 decoration objects in the file');
      if (!afterDeco.includes('見出しB')) throw new Error('the other slide must be untouched');
      const idxK = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
      if (idxK[idxK.length - 1].mode !== 'deco') throw new Error('deco history entry missing');
      if (await ex('!!(lbState && lbState.deco)')) throw new Error('deco mode should end after applying');
      console.log('[test] decorations: submenu, add/remove/random preview, applied to this slide only');
    }

    // 9) chat mode: no selection, question only → no edit, no history entry (stub mode)
    if (!REAL) {
      const nBefore = JSON.parse(fs.readFileSync(idxPath, 'utf8')).length;
      const fileBefore = fs.readFileSync(SAMPLE, 'utf8');
      // executeJavaScript awaits the returned promise, so this resolves after the full run
      await ex("setSel([]); runAiEdit('modify', 'チャットテスト: このスライドは何のためのもの？')");
      if (fs.readFileSync(SAMPLE, 'utf8') !== fileBefore) throw new Error('chat run must not modify the file');
      idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
      if (idx.length !== nBefore) throw new Error('chat run must not add a history entry: ' + nBefore + ' -> ' + idx.length);
      const chatPrompt = fs.readFileSync(PROMPT_LOG, 'utf8');
      for (const m of ['対象はこのスライド全体', 'チャットテスト']) {
        if (!chatPrompt.includes(m)) throw new Error('chat prompt missing marker: ' + m);
      }
      console.log('[test] chat mode (no selection / no edit / no history) OK');
    }

    console.log('ALL TESTS PASSED ' + (REAL ? '(real claude)' : '(stub claude)'));
    code = 0;
  } catch (e) {
    console.error('TEST FAILED:', (e && e.stack) || e);
  }
  app.exit(code);
});
