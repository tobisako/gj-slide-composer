'use strict';
/* global gj, SlideDoc */

// ------------------------------------------------------------------ state
const slides = {};        // uid -> slide data
const filesLoaded = {};   // file -> group info
const groupEls = {};      // file -> group DOM element
let tray = [];            // [{inst, uid}]
let trayNodes = {};       // inst -> DOM node
let nextInst = 1;
let drag = null;          // {kind:'card'|'titem', uid?, inst?}
let currentRoot = '';
let scanToken = 0;        // invalidates in-flight scans when a new folder is picked

const CARD_W = 268;

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
const basename = (p) => p.split('/').pop();

// ------------------------------------------------------------------ toast / status / progress
let toastTimer = null;
function toast(msg, kind) {
  const t = $('#toast');
  t.innerHTML = '';
  if (typeof msg === 'string') t.textContent = msg; else t.appendChild(msg);
  t.className = 'toast show' + (kind === 'err' ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'err' ? 6000 : 4500);
}
function setStatus(s) { $('#status').textContent = s || ''; }

// ------------------------------------------------------------------ modal
function showModal(opts) {
  const m = $('#modal');
  $('#modalIcon').textContent = opts.icon || '✅';
  $('#modalTitle').textContent = opts.title || '';
  $('#modalName').textContent = opts.name || '';
  $('#modalPath').textContent = opts.path || '';
  m.classList.toggle('err', !!opts.err);
  const act = $('#modalActions');
  act.innerHTML = '';
  (opts.actions || []).forEach((a) => {
    const b = el('button', 'btn ' + (a.cls || 'ghost'), a.label);
    b.addEventListener('click', a.onClick);
    act.appendChild(b);
  });
  m.classList.remove('hidden');
}
function hideModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', (e) => { if (e.target === $('#modal')) hideModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) hideModal(); });
function setProgress(done, total) {
  const box = $('#progress');
  if (total == null) { box.classList.add('off'); $('#progressFill').style.width = '0%'; $('#progressTxt').textContent = ''; return; }
  box.classList.remove('off');
  const pct = total ? Math.round((done / total) * 100) : 0;
  $('#progressFill').style.width = pct + '%';
  $('#progressTxt').textContent = done + ' / ' + total;
}

// ------------------------------------------------------------------ live srcdoc
function liveSrcdoc(sl) {
  return SlideDoc.buildSrcdoc({ headHTML: sl.headHTML, bodyHTML: sl.bodyHTML, w: sl.w, h: sl.h, fit: sl.fit, baseHref: sl.baseHref });
}
function mountFrame(container, sl, targetW, maxH) {
  container.innerHTML = '';
  const s = targetW / sl.w;
  let dispH = Math.round(sl.h * s);
  if (maxH && dispH > maxH) dispH = maxH;
  container.style.height = dispH + 'px';
  const f = document.createElement('iframe');
  f.setAttribute('scrolling', 'no');
  f.setAttribute('tabindex', '-1');
  f.style.width = sl.w + 'px';
  f.style.height = sl.h + 'px';
  f.style.transform = 'scale(' + s + ')';
  f.srcdoc = liveSrcdoc(sl);
  container.appendChild(f);
  return dispH;
}

// lazy mounting via IntersectionObserver
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) {
      const c = e.target;
      const sl = slides[c.dataset.uid];
      if (sl && !c.dataset.mounted) { c.dataset.mounted = '1'; mountFrame(c, sl, CARD_W - 2, sl.fit ? 0 : 360); }
      io.unobserve(c);
    }
  }
}, { root: $('#grid'), rootMargin: '400px' });

// ------------------------------------------------------------------ folder scan + streaming detection
async function pickFolder() {
  const res = await gj.pickRoot();
  if (res && res.ok) startScan(res.root, res.files);
}
async function rescan() {
  if (!currentRoot) return;
  const res = await gj.scanFolder(currentRoot);
  if (res && res.ok) startScan(res.root, res.files);
}

async function startScan(root, files) {
  currentRoot = root;
  $('#rootPath').textContent = root;
  $('#rootPath').title = root;
  $('#btnRescan').disabled = false;
  $('#gridFilter').disabled = false;

  // reset grid + loaded state (tray is kept)
  const myToken = ++scanToken;
  for (const k of Object.keys(filesLoaded)) delete filesLoaded[k];
  for (const k of Object.keys(groupEls)) delete groupEls[k];
  for (const k of Object.keys(slides)) delete slides[k];
  const grid = $('#grid');
  grid.innerHTML = '';

  if (!files.length) {
    grid.innerHTML = '';
    grid.appendChild(emptyState('スライドHTMLが見つかりませんでした', 'このフォルダ以下に deck-stage / .slide 形式のスライドがありません。'));
    updateSummary();
    return;
  }

  const summary = $('#gridSummary');
  summary.classList.remove('hidden');
  setStatus(basename(root) + ' をスキャン中…');

  let done = 0, totalSlides = 0;
  setProgress(0, files.length);
  // detect sequentially so thumbnails stream in reading order; pool gives concurrency in main
  const CONC = 3;
  let idx = 0;
  async function worker() {
    while (idx < files.length) {
      const my = idx++;
      const f = files[my];
      const res = await gj.detectFile(f.path);
      if (myToken !== scanToken) return; // superseded by a new scan
      done++;
      if (res && res.ok) {
        totalSlides += res.count;
        ingest(res);
        renderGroup(res.file, f.rel);
      } else if (res) {
        filesLoaded[res.file] = { file: res.file, name: res.name || basename(res.file), error: (res && res.error) || 'unknown' };
        renderGroup(res.file, f.rel);
      }
      setProgress(done, files.length);
      updateSummary(files.length, totalSlides);
      setStatus('検出中：' + basename(f.path));
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, files.length) }, worker));
  if (myToken !== scanToken) return;
  setProgress(null);
  setStatus('');
  applyFilter($('#gridFilter').value);
  toast('スキャン完了：' + files.length + ' デッキ / ' + totalSlides + ' スライド');
}

function ingest(res) {
  res.slides.forEach((sl) => {
    const uid = res.file + '::' + sl.index;
    slides[uid] = {
      uid, file: res.file, name: res.name, dir: res.dir, baseHref: res.baseHref, fit: res.fit,
      headHTML: res.headHTML, bodyHTML: sl.bodyHTML, w: sl.w, h: sl.h, label: sl.label, index: sl.index
    };
  });
  filesLoaded[res.file] = {
    file: res.file, name: res.name, dir: res.dir, mode: res.mode, count: res.count,
    uids: res.slides.map((s) => res.file + '::' + s.index)
  };
}

function emptyState(title, sub) {
  const box = el('div', 'empty');
  box.append(el('div', 'empty-icon', '🖼️'), el('div', 'empty-title', title), el('div', 'empty-sub', sub));
  return box;
}
function updateSummary(nFiles, nSlides) {
  const s = $('#gridSummary');
  if (nFiles == null) { s.classList.add('hidden'); return; }
  s.classList.remove('hidden');
  s.textContent = nFiles + ' デッキ / ' + nSlides + ' 枚';
}

// ------------------------------------------------------------------ grid groups
function renderGroup(file, rel) {
  const info = filesLoaded[file];
  let group = groupEls[file];
  if (group) group.innerHTML = '';
  else { group = el('div', 'group'); group.dataset.file = file; groupEls[file] = group; $('#grid').appendChild(group); }
  group.dataset.search = ((rel || '') + ' ' + (info.name || '')).toLowerCase();

  const head = el('div', 'group-head');
  const tw = el('span', 'gtw open', '▶');
  const nameW = el('div');
  nameW.style.minWidth = '0'; nameW.style.overflow = 'hidden';
  nameW.append(el('div', 'gname', info.name));
  nameW.append(el('div', 'gpath', rel || ''));
  const meta = el('div', 'gmeta');
  head.append(tw, nameW, meta);
  group.append(head);

  if (info.error) {
    meta.append(el('span', 'group-err', '検出失敗'));
    group.append(el('div', 'group-err', String(info.error).slice(0, 200)));
    return;
  }

  meta.append(el('span', 'badge', info.count + '枚'));
  const addAll = el('button', 'btn small', 'すべて追加');
  addAll.addEventListener('click', () => { info.uids.forEach((u) => addToTray(u)); toast(info.count + '枚を追加しました'); });
  meta.append(addAll);

  const cards = el('div', 'cards');
  group.append(cards);
  info.uids.forEach((uid, i) => {
    const sl = slides[uid];
    group.dataset.search += ' ' + (sl.label || '').toLowerCase();
    cards.appendChild(makeCard(uid, i));
  });

  tw.addEventListener('click', () => { const hidden = cards.classList.toggle('hidden'); tw.classList.toggle('open', !hidden); });
}

function makeCard(uid, i) {
  const sl = slides[uid];
  const card = el('div', 'card');
  card.dataset.uid = uid;
  card.dataset.search = (sl.label || '').toLowerCase();
  card.draggable = true;
  card.style.setProperty('--card-w', CARD_W + 'px');

  const thumb = el('div', 'thumb');
  thumb.dataset.uid = uid;
  thumb.appendChild(el('div', 'ph', '…'));
  io.observe(thumb);

  const add = el('div', 'add', '＋');
  add.title = 'トレイに追加';
  add.addEventListener('click', (e) => { e.stopPropagation(); addToTray(uid); flashCard(card); });

  const meta = el('div', 'meta');
  meta.append(el('span', 'num', String(i + 1).padStart(2, '0')));
  meta.append(el('span', 'lbl', sl.label));
  meta.append(el('span', 'dim', sl.w + '×' + sl.h));
  card.append(thumb, add, meta);

  card.addEventListener('dragstart', (e) => { drag = { kind: 'card', uid }; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', sl.label); card.classList.add('dragging'); });
  card.addEventListener('dragend', () => { card.classList.remove('dragging'); drag = null; clearHints(); });
  card.addEventListener('dblclick', () => { addToTray(uid); flashCard(card); });
  return card;
}
function flashCard(card) { card.classList.add('added'); setTimeout(() => card.classList.remove('added'), 500); }

// ------------------------------------------------------------------ filter
$('#gridFilter').addEventListener('input', (e) => applyFilter(e.target.value));
function applyFilter(q) {
  q = (q || '').trim().toLowerCase();
  Object.values(groupEls).forEach((group) => {
    if (!q) { group.classList.remove('hidden'); group.querySelectorAll('.card').forEach((c) => c.classList.remove('hidden')); return; }
    const groupMatch = (group.dataset.search || '').includes(q);
    let anyCard = false;
    group.querySelectorAll('.card').forEach((c) => {
      const m = groupMatch || (c.dataset.search || '').includes(q);
      c.classList.toggle('hidden', !m);
      if (m) anyCard = true;
    });
    group.classList.toggle('hidden', !anyCard);
  });
}

// ------------------------------------------------------------------ tray
function addToTray(uid, beforeInst) {
  if (!slides[uid]) return;
  const item = { inst: 'i' + (nextInst++), uid };
  if (beforeInst == null) tray.push(item);
  else { const idx = tray.findIndex((t) => t.inst === beforeInst); if (idx < 0) tray.push(item); else tray.splice(idx, 0, item); }
  buildTrayNode(item);
  renderTray();
}
function removeInst(inst) { tray = tray.filter((t) => t.inst !== inst); delete trayNodes[inst]; renderTray(); }
function moveInst(inst, beforeInst) {
  if (inst === beforeInst) return;
  const cur = tray.find((t) => t.inst === inst); if (!cur) return;
  tray = tray.filter((t) => t.inst !== inst);
  if (beforeInst == null) tray.push(cur);
  else { const idx = tray.findIndex((t) => t.inst === beforeInst); if (idx < 0) tray.push(cur); else tray.splice(idx, 0, cur); }
  renderTray();
}

function buildTrayNode(item) {
  const sl = slides[item.uid];
  const node = el('div', 'titem');
  node.dataset.inst = item.inst;
  node.draggable = true;

  const num = el('span', 'tnum', '');
  const th = el('div', 'tthumb');
  const tw = 104;
  th.style.height = Math.round(sl.h * (tw / sl.w)) + 'px';
  mountFrame(th, sl, tw, sl.fit ? 0 : 120);

  const info = el('div', 'tinfo');
  info.append(el('div', 'tlbl', sl.label));
  info.append(el('div', 'tsrc', sl.name));
  const rm = el('button', 'trm', '✕');
  rm.addEventListener('click', () => removeInst(item.inst));

  node.append(num, th, info, rm);
  node.addEventListener('dragstart', (e) => { drag = { kind: 'titem', inst: item.inst }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', sl.label); node.classList.add('dragging'); });
  node.addEventListener('dragend', () => { node.classList.remove('dragging'); drag = null; clearHints(); });
  trayNodes[item.inst] = node;
}

function renderTray() {
  const trayEl = $('#tray');
  const empty = $('#trayEmpty');
  if (!tray.length) {
    trayEl.innerHTML = '';
    const e = empty || el('div', 'tray-empty', 'ここにスライドをドラッグ&ドロップ');
    e.id = 'trayEmpty';
    trayEl.appendChild(e);
  } else {
    if (empty) empty.remove();
    tray.forEach((t, i) => { const node = trayNodes[t.inst]; node.querySelector('.tnum').textContent = String(i + 1); trayEl.appendChild(node); });
  }
  $('#trayCount').textContent = String(tray.length);
  $('#btnExport').disabled = tray.length === 0;
  const active = new Set(tray.map((t) => t.uid));
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('added', active.has(c.dataset.uid)));
}

// tray drop handling
function clearHints() {
  document.querySelectorAll('.titem.dropbefore,.titem.dropafter').forEach((n) => n.classList.remove('dropbefore', 'dropafter'));
  $('#tray').classList.remove('drop-hint');
}
function insertRef(e) {
  const items = Array.from($('#tray').querySelectorAll('.titem'));
  for (const it of items) { const r = it.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return it.dataset.inst; }
  return null;
}
const trayEl = $('#tray');
trayEl.addEventListener('dragover', (e) => {
  if (!drag) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = drag.kind === 'card' ? 'copy' : 'move';
  clearHints();
  trayEl.classList.add('drop-hint');
  const ref = insertRef(e);
  if (ref) { const n = trayNodes[ref]; if (n) n.classList.add('dropbefore'); }
  else { const items = trayEl.querySelectorAll('.titem'); if (items.length) items[items.length - 1].classList.add('dropafter'); }
});
trayEl.addEventListener('dragleave', (e) => { if (e.target === trayEl) clearHints(); });
trayEl.addEventListener('drop', (e) => {
  if (!drag) return;
  e.preventDefault();
  const ref = insertRef(e);
  if (drag.kind === 'card') addToTray(drag.uid, ref);
  else if (drag.kind === 'titem') moveInst(drag.inst, ref);
  clearHints();
  drag = null;
});

// ------------------------------------------------------------------ export
$('#btnExport').addEventListener('click', doExport);
async function doExport() {
  if (!tray.length) { toast('スライドが選択されていません', 'err'); return; }
  const title = ($('#deckTitle').value || '').trim() || 'まとめスライド';
  const payload = {
    title,
    slides: tray.map((t) => { const s = slides[t.uid]; return { file: s.file, dir: s.dir, headHTML: s.headHTML, bodyHTML: s.bodyHTML, w: s.w, h: s.h, label: s.label, fit: s.fit }; })
  };
  $('#btnExport').disabled = true;
  setStatus('出力中… (' + tray.length + '枚)');
  const res = await gj.exportDeck(payload);
  setStatus('');
  $('#btnExport').disabled = false;
  if (res && res.ok) {
    const kb = res.bytes ? Math.round(res.bytes / 1024) : 0;
    showModal({
      icon: '✅',
      title: '出力が完了しました',
      name: basename(res.path) + '（' + payload.slides.length + '枚' + (kb ? ' / ' + kb.toLocaleString() + ' KB' : '') + '）',
      path: res.path,
      actions: [
        { label: '開く', cls: 'primary', onClick: () => { gj.openPath(res.path); hideModal(); } },
        { label: 'Finderで表示', cls: 'ghost', onClick: () => gj.revealPath(res.path) },
        { label: '閉じる', cls: 'ghost', onClick: hideModal }
      ]
    });
  } else if (res && res.canceled) { /* silent */ }
  else {
    showModal({
      icon: '⚠️', title: '出力に失敗しました', name: String((res && res.error) || 'unknown error'), err: true,
      actions: [{ label: '閉じる', cls: 'ghost', onClick: hideModal }]
    });
  }
}

$('#btnClear').addEventListener('click', () => { if (!tray.length) return; tray = []; trayNodes = {}; renderTray(); });

// ------------------------------------------------------------------ topbar
$('#btnRoot').addEventListener('click', pickFolder);
$('#btnRootBig') && $('#btnRootBig').addEventListener('click', pickFolder);
$('#btnRescan').addEventListener('click', rescan);
document.addEventListener('click', (e) => { if (e.target && e.target.id === 'btnRootBig') pickFolder(); });

// ------------------------------------------------------------------ pane resizer (tray only)
document.querySelectorAll('.resizer').forEach((rz) => {
  const target = $('#' + rz.dataset.target);
  rz.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX, startW = target.getBoundingClientRect().width;
    const move = (ev) => { let w = startW + (startX - ev.clientX); w = Math.max(240, Math.min(680, w)); target.style.width = w + 'px'; };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.style.cursor = ''; };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    document.body.style.cursor = 'col-resize';
  });
});

// ------------------------------------------------------------------ boot
renderTray();
