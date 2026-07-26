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
// a scan wipes every slide in memory, so it must not run under an open editor
function scanBlocked() {
  if (lbState && lbState.busy) { toast('AI編集の実行中です。終わってから再スキャンしてください', 'err'); return true; }
  return false;
}
async function pickFolder() {
  if (scanBlocked()) return;
  const res = await gj.pickRoot();
  if (res && res.ok) startScan(res.root, res.files);
}
async function rescan() {
  if (!currentRoot || scanBlocked()) return;
  const res = await gj.scanFolder(currentRoot);
  if (res && res.ok) startScan(res.root, res.files);
}

async function startScan(root, files) {
  if (lbState) closeLightbox(); // its slide is about to be replaced
  currentRoot = root;
  $('#rootPath').textContent = root;
  $('#rootPath').title = root;
  $('#btnRescan').disabled = false;
  $('#gridFilter').disabled = false;

  // folder tree for the left pane (reset selection on every scan)
  folderFilter = '';
  treeOpen.clear();
  treeOpen.add('');
  treeRoot = files.length ? buildFolderTree(files, basename(root) || root) : null;
  Object.values(treeRoot ? treeRoot.dirs : {}).forEach((d) => { if (Object.keys(d.dirs).length) treeOpen.add(d.path); });
  renderTree();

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

  // Fix the display order up front: folder hierarchy, ABC / あいうえお order.
  // Detection finishes out of order (3 workers), so the group elements are created
  // now, in order, and filled in as each deck is detected.
  files = files.slice().sort((a, b) => relCompare(a.rel || a.name, b.rel || b.name));
  files.forEach((f) => groupShell(f.path, f.rel));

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
        filesLoaded[res.file].rel = f.rel;
        renderGroup(res.file, f.rel);
      } else if (res) {
        filesLoaded[res.file] = { file: res.file, name: res.name || basename(res.file), error: (res && res.error) || 'unknown', rel: f.rel };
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
  updateSummaryForFilter();
  toast('スキャン完了：' + files.length + ' デッキ / ' + totalSlides + ' スライド');
}

function ingest(res) {
  res.slides.forEach((sl) => {
    const uid = res.file + '::' + sl.index;
    slides[uid] = {
      uid, file: res.file, name: res.name, dir: res.dir, baseHref: res.baseHref, fit: res.fit,
      sidecarMd: res.sidecarMd || null,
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
// Hierarchical path order: compare segment by segment, decks in a folder before
// its subfolders, names by localeCompare('ja') so ABC and あいうえお both sort
// naturally (numeric so 260709 < 261002 rather than lexicographic surprises).
function relCompare(a, b) {
  const A = String(a || '').split('/'), B = String(b || '').split('/');
  const n = Math.min(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const lastA = i === A.length - 1, lastB = i === B.length - 1;
    if (lastA !== lastB) return lastA ? -1 : 1;
    const c = A[i].localeCompare(B[i], 'ja', { numeric: true });
    if (c) return c;
  }
  return A.length - B.length;
}

// placeholder row so the grid keeps its sorted order while detection streams in
function groupShell(file, rel) {
  let group = groupEls[file];
  if (!group) {
    group = el('div', 'group');
    group.dataset.file = file;
    groupEls[file] = group;
    $('#grid').appendChild(group);
  }
  group.dataset.rel = rel || '';
  group.dataset.search = ((rel || '') + ' ' + basename(file)).toLowerCase();
  const head = el('div', 'group-head');
  const nameW = el('div');
  nameW.style.minWidth = '0'; nameW.style.overflow = 'hidden';
  nameW.append(el('div', 'gname', basename(file)), el('div', 'gpath', rel || ''));
  const meta = el('div', 'gmeta');
  meta.append(el('span', 'badge', '…'));
  head.append(el('span', 'gtw', ''), nameW, meta);
  group.innerHTML = '';
  group.append(head);
  return group;
}

function renderGroup(file, rel) {
  const info = filesLoaded[file];
  let group = groupEls[file];
  if (group) group.innerHTML = '';
  else { group = groupShell(file, rel); group.innerHTML = ''; }
  group.dataset.rel = rel || '';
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
  thumb.title = 'クリックで拡大（要素を選択してAI編集）';
  thumb.style.cursor = 'zoom-in';
  thumb.addEventListener('click', (e) => { e.stopPropagation(); openLightbox(uid); });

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

// Shift + wheel scrolls a deck row sideways (trackpads already scroll it
// horizontally; the row's own scrollbar is draggable either way).
$('#grid').addEventListener('wheel', (e) => {
  if (!e.shiftKey) return;
  const row = e.target.closest && e.target.closest('.cards');
  if (!row || row.scrollWidth <= row.clientWidth) return;
  row.scrollLeft += (e.deltaY || e.deltaX);
  e.preventDefault();
}, { passive: false });
// treeDeep on: everything under the selected folder. off: only decks sitting
// directly in it (its own subfolders are excluded).
function inFolder(rel) {
  if (treeDeep) return !folderFilter || rel === folderFilter || rel.startsWith(folderFilter + '/');
  const i = rel.lastIndexOf('/');
  return (i < 0 ? '' : rel.slice(0, i)) === folderFilter;
}
function applyFilter(q) {
  q = (q || '').trim().toLowerCase();
  Object.values(groupEls).forEach((group) => {
    if (!inFolder(group.dataset.rel || '')) { group.classList.add('hidden'); return; }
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

// ------------------------------------------------------------------ folder tree (left pane)
// Built from the slide files actually found, so counts are "slide decks under
// here" and folders with no slides never show up. Clicking a folder filters the
// grid; it composes with the text filter.
let treeRoot = null;
let folderFilter = '';
const treeOpen = new Set(['']);
let treeDeep = true;
try { treeDeep = localStorage.getItem('gj.treeDeep') !== '0'; } catch (e) {}
$('#treeDeep').checked = treeDeep;
$('#treeDeep').addEventListener('change', (e) => {
  treeDeep = e.target.checked;
  try { localStorage.setItem('gj.treeDeep', treeDeep ? '1' : '0'); } catch (er) {}
  renderTree();
  applyFilter($('#gridFilter').value);
  updateSummaryForFilter();
});

function buildFolderTree(files, rootName) {
  const root = { name: rootName || 'root', path: '', dirs: {}, count: 0, self: 0 };
  for (const f of files) {
    const parts = String(f.rel || f.name || '').split('/');
    parts.pop(); // drop the file name
    let node = root;
    node.count++;
    let acc = '';
    for (const p of parts) {
      if (!p) continue;
      acc = acc ? acc + '/' + p : p;
      if (!node.dirs[p]) node.dirs[p] = { name: p, path: acc, dirs: {}, count: 0, self: 0 };
      node = node.dirs[p];
      node.count++;
    }
    node.self++; // deck sitting directly in this folder
  }
  return root;
}

function renderTree() {
  const box = $('#tree');
  box.innerHTML = '';
  if (!treeRoot) {
    box.appendChild(el('div', 'empty-sub tree-note', 'フォルダを選択すると、配下のフォルダがここに並びます。'));
    $('#treeCount').classList.add('hidden');
    return;
  }
  $('#treeCount').classList.remove('hidden');
  $('#treeCount').textContent = String(treeDeep ? treeRoot.count : treeRoot.self);
  box.appendChild(treeNode(treeRoot, true));
}

function treeNode(node, isRoot) {
  const wrap = el('div', 'node');
  const kids = Object.values(node.dirs).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const open = treeOpen.has(node.path);
  const row = el('div', 'row dir' + (folderFilter === node.path ? ' active' : ''));
  const tw = el('span', 'tw' + (open ? ' open' : ''), kids.length ? '▶' : '');
  if (kids.length) {
    tw.addEventListener('click', (e) => {
      e.stopPropagation();
      if (open) treeOpen.delete(node.path); else treeOpen.add(node.path);
      renderTree();
    });
  }
  const nm = el('span', 'nm', isRoot ? node.name + '（すべて）' : node.name);
  row.title = (node.path || node.name) + '\n直下 ' + node.self + ' デッキ / 配下すべて ' + node.count + ' デッキ';
  row.append(tw, el('span', 'ic', isRoot ? '🏠' : open && kids.length ? '📂' : '📁'), nm,
    el('span', 'cnt', String(treeDeep ? node.count : node.self)));
  row.addEventListener('click', () => {
    folderFilter = node.path;
    if (kids.length) treeOpen.add(node.path);
    renderTree();
    applyFilter($('#gridFilter').value);
    updateSummaryForFilter();
  });
  wrap.appendChild(row);
  if (kids.length && open) {
    const ch = el('div', 'children');
    kids.forEach((k) => ch.appendChild(treeNode(k, false)));
    wrap.appendChild(ch);
  }
  return wrap;
}

function updateSummaryForFilter() {
  const s = $('#gridSummary');
  if (!treeRoot) return;
  let decks = 0, cards = 0;
  Object.values(groupEls).forEach((g) => {
    if (g.classList.contains('hidden')) return;
    decks++;
    cards += g.querySelectorAll('.card:not(.hidden)').length;
  });
  s.classList.remove('hidden');
  s.textContent = decks + ' デッキ / ' + cards + ' 枚' + (folderFilter ? '（' + folderFilter + '）' : '');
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
  th.title = 'クリックで拡大（要素を選択してAI編集）';
  th.style.cursor = 'zoom-in';
  th.addEventListener('click', () => openLightbox(item.uid));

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

// ------------------------------------------------------------------ pane resizers (folder tree / tray)
document.querySelectorAll('#layout > .resizer').forEach((rz) => {
  const id = rz.dataset.target;
  const target = $('#' + id);
  const growsRight = rz.dataset.side === 'left'; // a left pane widens as the mouse moves right
  const min = +(rz.dataset.min || 240), max = +(rz.dataset.max || 680);
  let saved = 0;
  try { saved = parseInt(localStorage.getItem('gj.w.' + id) || '0', 10); } catch (e) {}
  if (saved) target.style.width = Math.max(min, Math.min(max, saved)) + 'px';
  rz.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX, startW = target.getBoundingClientRect().width;
    const move = (ev) => {
      const w = Math.max(min, Math.min(max, startW + (growsRight ? ev.clientX - startX : startX - ev.clientX)));
      target.style.width = w + 'px';
      try { localStorage.setItem('gj.w.' + id, String(Math.round(w))); } catch (er) {}
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.style.cursor = ''; };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    document.body.style.cursor = 'col-resize';
  });
});

// ------------------------------------------------------------------ lightbox: enlarge + element selection + AI edit
// The enlarged slide is the same srcdoc iframe as the thumbnails (same-origin),
// so element hit-testing runs against iframe.contentDocument. A transparent
// overlay above the iframe captures marquee / click / right-click.
const EXCL_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'BR', 'TEMPLATE']);
let lbState = null; // { uid, scale, sel:[{el}], busy, doc, frame, overlay, panel, timer, elapsedEl, draft }
let aiBgFile = ''; // user-pinned background .md passed to claude (persisted)
try { aiBgFile = localStorage.getItem('gj.aiBgFile') || ''; } catch (e) {}

function openLightbox(uid) {
  const sl = slides[uid];
  if (!sl) return;
  if (lbState && lbState.busy) { toast('AI編集の実行中です', 'err'); return; }
  closeLightbox();
  lbState = { uid, scale: 1, sel: [], busy: false, doc: null, frame: null, overlay: null, panel: null, preview: null };
  $('#lightbox').classList.remove('hidden');
  const info = filesLoaded[sl.file];
  $('#lbTitle').textContent = sl.label + ' — ' + sl.name + '（' + (sl.index + 1) + ' / ' + ((info && info.count) || '?') + '枚目）';
  updateLbHint();
  showAiForm();
  clearAiLog();
  lbMount();
  loadHistory();
}

function closeLightbox() {
  if (!lbState) return;
  if (lbState.busy) { toast('AI編集の実行中です（中止してから閉じてください）', 'err'); return; }
  if (lbState.timer) clearInterval(lbState.timer);
  lbState = null;
  hideCtxMenu();
  $('#lbPanel').innerHTML = '';
  $('#lbRailList').innerHTML = '';
  $('#lbDesignBar').classList.add('hidden');
  $('#lbPrevBar').classList.add('hidden');
  $('#lbDesigns').classList.add('hidden');
  $('#lbDesignBar').classList.add('hidden');
  $('#lightbox').classList.add('hidden');
  $('#lbWrap').innerHTML = '';
  const stg = $('#lbStage');
  stg.style.paddingRight = stg.style.paddingBottom = stg.style.paddingTop = '';
}

// what the stage currently shows: the live slide, or a past version being previewed
function curSlide() {
  if (!lbState) return null;
  return lbState.preview ? lbState.preview.slide : slides[lbState.uid];
}

function lbMount() {
  const sl = curSlide();
  if (!sl) return;
  const wrap = $('#lbWrap');
  wrap.innerHTML = '';
  const f = document.createElement('iframe');
  f.setAttribute('scrolling', 'no');
  f.setAttribute('tabindex', '-1');
  f.style.width = sl.w + 'px';
  f.style.height = sl.h + 'px';
  f.srcdoc = liveSrcdoc(sl);
  const ov = el('div', 'lb-overlay');
  wrap.append(f, ov);
  lbState.frame = f;
  lbState.overlay = ov;
  lbState.doc = null;
  f.addEventListener('load', () => {
    if (!lbState || lbState.frame !== f) return;
    lbState.doc = f.contentDocument;
    if (lbState.design && lbState.design.id) applyDesignPreview(lbState.design.id);
    if (lbState.deco) applyDecoPreview();
  });
  bindOverlay(ov);
  lbLayout();
}

// The floating panels (design catalog, apply/cancel bar, version pill) sit over
// the stage. Reserve their footprint as stage padding so the slide is scaled to
// the space that is left — decorations live in the margins, and a panel covering
// them is exactly what you need to see.
function reserveStage() {
  const stage = $('#lbStage');
  const vis = (sel) => { const n = $(sel); return n.classList.contains('hidden') ? 0 : n; };
  const bar = vis('#lbDesignBar'), cat = vis('#lbDesigns'), pill = vis('#lbPrevBar');
  stage.style.paddingRight = bar ? (bar.offsetWidth + 26) + 'px' : '';
  stage.style.paddingBottom = cat ? (cat.offsetHeight + 10) + 'px' : '';
  stage.style.paddingTop = pill ? (pill.offsetHeight + 20) + 'px' : '';
  lbLayout();
}

function lbLayout() {
  if (!lbState) return;
  const sl = curSlide();
  if (!sl || !lbState.frame) return;
  const stage = $('#lbStage');
  const cs = getComputedStyle(stage);
  const pad = 28;
  const availW = stage.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
  const availH = stage.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);
  const s = Math.min((availW - pad * 2) / sl.w, (availH - pad * 2) / sl.h);
  lbState.scale = s;
  const wrap = $('#lbWrap');
  wrap.style.width = Math.round(sl.w * s) + 'px';
  wrap.style.height = Math.round(sl.h * s) + 'px';
  lbState.frame.style.transform = 'scale(' + s + ')';
  renderSelBoxes();
}
window.addEventListener('resize', () => {
  if (!lbState) return;
  if (lbState.design) fitDesignRows();
  reserveStage();
});

function lbRoot() {
  const d = lbState && lbState.doc;
  if (!d) return null;
  const st = d.querySelector('.gjs-stage');
  return st ? (st.firstElementChild || st) : (d.body.firstElementChild || d.body);
}

// ---- selection ----
function setSel(arr) {
  const uniq = [];
  for (const n of arr) { if (n && !uniq.includes(n)) uniq.push(n); }
  const top = uniq.filter((a) => !uniq.some((b) => b !== a && b.contains(a))); // keep outermost only
  lbState.sel = top.map((n) => ({ el: n }));
  renderSelBoxes();
  updateLbHint();
  updateAiFormStatus();
}
function toggleSel(n) {
  const cur = lbState.sel.map((o) => o.el);
  return cur.includes(n) ? cur.filter((x) => x !== n) : cur.concat(n);
}
function selDesc(n) {
  let s = n.tagName.toLowerCase();
  if (n.id) s += '#' + n.id;
  const cls = (typeof n.className === 'string' ? n.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (cls.length) s += '.' + cls.join('.');
  return s;
}
function renderSelBoxes() {
  if (!lbState || !lbState.overlay) return;
  const ov = lbState.overlay;
  ov.querySelectorAll('.lb-selbox').forEach((n) => n.remove());
  lbState.sel = lbState.sel.filter((o) => o.el && o.el.isConnected);
  const s = lbState.scale;
  for (const o of lbState.sel) {
    const b = o.el.getBoundingClientRect();
    const box = el('div', 'lb-selbox');
    box.style.left = (b.left * s) + 'px';
    box.style.top = (b.top * s) + 'px';
    box.style.width = (b.width * s) + 'px';
    box.style.height = (b.height * s) + 'px';
    box.appendChild(el('span', 'lb-seltag', selDesc(o.el)));
    ov.appendChild(box);
  }
}
function updateLbHint() {
  if (!lbState) return;
  if (lbState.preview) { $('#lbHint').textContent = '過去バージョンをプレビュー中（読み取り専用）'; return; }
  if (lbState.design) { $('#lbHint').textContent = 'デザインを選択中 — クリックでプレビュー、右の「デザイン変更」で確定'; return; }
  if (lbState.deco) { $('#lbHint').textContent = '装飾オブジェクトを調整中 — 右クリックまたは右のボタンで増減、「装飾を確定」で確定'; return; }
  $('#lbHint').textContent = lbState.sel.length
    ? lbState.sel.length + '個の要素を選択中 — 選択部分を右クリックで「変更・削除」（Shift+クリックで追加）'
    : 'クリック / ドラッグで要素を選択（スライド欄外からのドラッグも可）→ 右クリックで「変更・削除」';
}

// full-slide frames / background sheets must never be selectable
function isFullFrame(b) {
  const sl = curSlide();
  return !!sl && b.width >= sl.w * 0.95 && b.height >= sl.h * 0.95;
}
// The rect an element visually occupies. Block elements (h1/p/div) span the full
// row width even when their text is short, so a marquee drawn around what the
// user *sees* would miss them — for ink-less boxes, use the union of the inline
// content rects (tight around the text) instead of the layout box.
function visualRect(n) {
  const b = n.getBoundingClientRect();
  try {
    const doc = n.ownerDocument;
    const cs = doc.defaultView.getComputedStyle(n);
    const tag = n.tagName.toUpperCase();
    const hasInk = (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
      cs.backgroundImage !== 'none' ||
      parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 ||
      parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderRightWidth) > 0 ||
      (cs.boxShadow && cs.boxShadow !== 'none') ||
      tag === 'IMG' || tag === 'SVG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'PICTURE';
    if (hasInk) return b;
    const range = doc.createRange();
    range.selectNodeContents(n);
    let l = Infinity, t = Infinity, rr = -Infinity, bo = -Infinity;
    for (const rc of range.getClientRects()) {
      if (rc.width < 0.5 || rc.height < 0.5) continue;
      if (rc.left < l) l = rc.left;
      if (rc.top < t) t = rc.top;
      if (rc.right > rr) rr = rc.right;
      if (rc.bottom > bo) bo = rc.bottom;
    }
    if (l === Infinity) return b;
    return { left: l, top: t, right: rr, bottom: bo, width: rr - l, height: bo - t };
  } catch (e) { return b; }
}

function pickAt(x, y) {
  const root = lbRoot();
  if (!root) return null;
  const doc = lbState.doc;
  const list = (doc.elementsFromPoint ? doc.elementsFromPoint(x, y) : [])
    .filter((n) => n !== root && root.contains(n) && !EXCL_TAGS.has(n.tagName));
  let best = null, bestArea = Infinity;
  for (const n of list) {
    const b = n.getBoundingClientRect();
    if (isFullFrame(b)) continue;
    const a = b.width * b.height;
    if (a > 0 && a < bestArea) { bestArea = a; best = n; }
  }
  return best;
}
function marqueeSelect(r) {
  const root = lbRoot();
  if (!root) return [];
  const cand = [];
  for (const n of root.querySelectorAll('*')) {
    if (EXCL_TAGS.has(n.tagName)) continue;
    const b = n.getBoundingClientRect();
    if (b.width < 3 && b.height < 3) continue;
    if (isFullFrame(b)) continue;
    cand.push({ n, v: visualRect(n) });
  }
  // pass 1: visually contained in the marquee
  let hit = cand.filter((o) => o.v.left >= r.x0 - 2 && o.v.top >= r.y0 - 2 && o.v.right <= r.x1 + 2 && o.v.bottom <= r.y1 + 2);
  // pass 2: nothing fully inside → fall back to "visual centre inside the marquee"
  if (!hit.length) {
    hit = cand.filter((o) => {
      const cx = (o.v.left + o.v.right) / 2, cy = (o.v.top + o.v.bottom) / 2;
      return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1;
    });
  }
  const out = [];
  for (const o of hit) { if (!out.some((p) => p.contains(o.n))) out.push(o.n); }
  return out;
}

function bindOverlay(ov) {
  // right-click on the slide: pick / keep selection and open the context menu.
  // (click + marquee selection live on #lbStage so a drag can start OUTSIDE the slide)
  ov.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!lbState || lbState.busy || !lbState.doc || lbState.preview || lbState.design) return;
    const r = ov.getBoundingClientRect();
    const s = lbState.scale;
    const px = (e.clientX - r.left) / s, py = (e.clientY - r.top) / s;
    const inSel = lbState.sel.some((o) => {
      const b = o.el.getBoundingClientRect();
      return px >= b.left && px <= b.right && py >= b.top && py <= b.bottom;
    });
    if (!inSel) {
      const hit = pickAt(px, py);
      if (!hit) { setSel([]); hideCtxMenu(); return; }
      setSel([hit]);
    }
    showCtxMenu(e.clientX, e.clientY);
  });
}

// ---- context menu (with one level of submenu) ----
function ctxItem(menu, txt, cls, fn) {
  const it = el('div', 'ctx-item' + (cls ? ' ' + cls : ''), txt);
  it.addEventListener('mousedown', (e) => e.stopPropagation());
  it.addEventListener('click', () => { hideCtxMenu(); fn(); });
  menu.appendChild(it);
  return it;
}
function placeMenu(m, x, y) {
  m.classList.remove('hidden');
  m.style.left = Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 8)) + 'px';
}
function showCtxMenu(cx, cy) {
  const m = $('#ctxMenu');
  m.innerHTML = '';
  hideCtxSub();
  ctxItem(m, '✏️ 変更…', '', () => { showAiForm(); const ta = $('#lbTa'); if (ta) ta.focus(); });
  ctxItem(m, '🎨 デザイン変更…', '', () => openDesignPicker());

  // 装飾オブジェクト ▸ (submenu)
  const deco = el('div', 'ctx-item');
  deco.append(document.createTextNode('🎀 装飾オブジェクト'), el('span', 'arw', '▶'));
  deco.addEventListener('mousedown', (e) => e.stopPropagation());
  deco.addEventListener('mouseenter', () => {
    deco.classList.add('on');
    const r = deco.getBoundingClientRect();
    showCtxSub(r.right + 2, r.top - 5);
  });
  m.appendChild(deco);
  m.addEventListener('mouseleave', () => { if (!$('#ctxSub').matches(':hover')) { /* keep open; sub handles its own */ } });

  ctxItem(m, '🗑 削除', 'danger', () => showLbPanel('delete'));
  placeMenu(m, cx, cy);
}
function showCtxSub(x, y) {
  const s = $('#ctxSub');
  s.innerHTML = '';
  const n = (lbState && lbState.deco) ? lbState.deco.items.length : 0;
  const cur = el('div', 'ctx-item disabled', '現在 ' + n + ' 個' + (n >= GJDecos.MAX ? '（上限）' : ''));
  s.appendChild(cur);
  ctxItem(s, '➕ 装飾を増やす', n >= GJDecos.MAX ? 'disabled' : '', () => decoAdjust(2));
  ctxItem(s, '➖ 装飾を減らす', n <= 0 ? 'disabled' : '', () => decoAdjust(-2));
  ctxItem(s, '🎲 ランダム装飾', '', () => decoRandom());
  placeMenu(s, x, y);
}
function hideCtxSub() { $('#ctxSub').classList.add('hidden'); }
function hideCtxMenu() { $('#ctxMenu').classList.add('hidden'); hideCtxSub(); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctxMenu,#ctxSub')) hideCtxMenu(); });

// ---- design catalog: pick a bundled design, preview it live, apply to THIS slide ----
// Designs come from designs-data.js (built from the GridJapan catalogs by
// tools/build-designs.py), so no vault access is needed at runtime.
const dsgState = { q: '', group: '' };

function openDesignPicker() {
  if (!lbState || lbState.busy) return;
  if (lbState.preview) { toast('過去バージョンの表示中はデザインを変更できません（「現在に戻る」を押してください）', 'err'); return; }
  if (lbState.deco) closeDeco(false); // one picker at a time; the deco preview is dropped by lbMount below
  lbState.design = { id: null };
  setSel([]);
  const panel = $('#lbDesigns');
  panel.classList.remove('hidden', 'collapsed');
  $('#dsgToggle').textContent = '▼ 一覧を隠す';
  renderDesignTabs();
  renderDesignGrid();
  updateDesignBar();
  showAiForm();
  updateLbHint();
  requestAnimationFrame(reserveStage);
}

function closeDesignPicker(remount) {
  if (!lbState) return;
  lbState.design = null;
  $('#lbDesigns').classList.add('hidden');
  $('#lbDesignBar').classList.add('hidden');
  if (remount !== false) lbMount(); // rebuild the iframe to drop the preview CSS
  showAiForm();
  updateLbHint();
  reserveStage();
}

function renderDesignTabs() {
  const tabs = $('#dsgTabs');
  tabs.innerHTML = '';
  const mk = (id, label, n) => {
    const b = el('button', 'dsg-tab' + (dsgState.group === id ? ' on' : ''), label + '（' + n + '）');
    b.addEventListener('click', () => { dsgState.group = id; renderDesignTabs(); renderDesignGrid(); });
    tabs.appendChild(b);
  };
  mk('', 'すべて', GJDesigns.designs.length);
  GJDesigns.groups.forEach((g) => mk(g.id, g.label, GJDesigns.designs.filter((d) => d.group === g.id).length));
}

function renderDesignGrid() {
  const grid = $('#dsgGrid');
  grid.innerHTML = '';
  const q = dsgState.q.trim().toLowerCase();
  const list = GJDesigns.designs.filter((d) =>
    (!dsgState.group || d.group === dsgState.group) &&
    (!q || (d.name + ' ' + (d.nameEn || '') + ' ' + (d.note || '')).toLowerCase().includes(q)));
  if (!list.length) { grid.appendChild(el('div', 'dsg-sub', '該当するデザインがありません')); return; }
  const glab = {};
  GJDesigns.groups.forEach((g) => { glab[g.id] = g.label; });
  requestAnimationFrame(fitDesignRows);
  for (const d of list) {
    const card = el('div', 'dsg-card' + (lbState.design && lbState.design.id === d.id ? ' on' : ''));
    card.dataset.did = d.id;
    const sw = el('div', 'dsg-sw');
    const b = el('i', 'b'); b.style.background = d.bg;
    const p = el('i'); p.style.background = d.primary;
    const s = el('i'); s.style.background = d.secondary;
    sw.append(b, p, s);
    card.append(sw, el('div', 'dsg-nm', d.name), el('div', 'dsg-sub', d.nameEn || glab[d.group] || ''));
    card.title = d.name + '\n' + (glab[d.group] || '') + (d.note ? '\n' + d.note : '') + (d.fonts ? '\n推奨フォント: ' + d.fonts : '');
    card.addEventListener('click', () => selectDesign(d.id));
    grid.appendChild(card);
  }
}

// show exactly DSG_ROWS rows of cards; the rest scrolls
const DSG_ROWS = 2;
function fitDesignRows() {
  const g = $('#dsgGrid');
  const card = g.querySelector('.dsg-card');
  if (!card) { g.style.maxHeight = ''; return; }
  const cs = getComputedStyle(g);
  const gap = parseFloat(cs.rowGap) || 0;
  const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const h = card.getBoundingClientRect().height;
  if (!h) return;
  g.style.maxHeight = Math.round(h * DSG_ROWS + gap * (DSG_ROWS - 1) + pad) + 'px';
  reserveStage(); // the catalog's height just changed
}

function selectDesign(id) {
  if (!lbState || !lbState.design) return;
  lbState.design.id = id;
  document.querySelectorAll('#dsgGrid .dsg-card').forEach((c) => c.classList.toggle('on', c.dataset.did === id));
  applyDesignPreview(id);
  updateDesignBar();
}

// live preview: same CSS text that will be written into the file
function applyDesignPreview(id) {
  const d = GJDesigns.get(id);
  const doc = lbState && lbState.doc;
  const root = lbRoot();
  if (!d || !doc || !root) return false;
  let st = doc.getElementById('gjs-preview-theme');
  if (!st) { st = doc.createElement('style'); st.id = 'gjs-preview-theme'; (doc.head || doc.documentElement).appendChild(st); }
  st.textContent = GJDesigns.themeCSS(d);
  root.setAttribute(GJDesigns.ATTR, d.id);
  return true;
}

function updateDesignBar() {
  const bar = $('#lbDesignBar');
  bar.innerHTML = '';
  if (!lbState || !lbState.design) { bar.classList.add('hidden'); reserveStage(); return; }
  const d = lbState.design.id ? GJDesigns.get(lbState.design.id) : null;
  bar.append(el('div', 'dbar-t', d ? 'プレビュー中のデザイン' : 'デザインを選んでください'));
  bar.append(el('div', 'dbar-nm', d ? d.name : '（一覧からクリック）'));
  const apply = el('button', 'btn primary', '🎨 デザイン変更');
  apply.disabled = !d;
  apply.addEventListener('click', () => commitDesign());
  const cancel = el('button', 'btn ghost', 'キャンセル');
  cancel.addEventListener('click', () => closeDesignPicker());
  bar.append(apply, cancel);
  const foot = $('#dsgFoot');
  const g = d ? GJDesigns.groups.find((x) => x.id === d.group) : null;
  foot.textContent = g
    ? '意匠の出典: ' + g.src + '（' + g.license + '）／ 配色は GridJapan デザインカタログと同一データ'
    : 'デザインをクリックすると、中央のスライドにそのまま反映されます（このスライド1枚だけが対象）。';
  bar.classList.remove('hidden');
  reserveStage();
}

function commitDesign() {
  if (!lbState || !lbState.design || !lbState.design.id) return Promise.resolve();
  const d = GJDesigns.get(lbState.design.id);
  if (!d) return Promise.resolve();
  return runAiEdit('design', 'デザインを「' + d.name + '」に変更', d);
}

$('#dsgFilter').addEventListener('input', (e) => { dsgState.q = e.target.value; renderDesignGrid(); });
$('#dsgToggle').addEventListener('click', () => {
  const p = $('#lbDesigns');
  const col = p.classList.toggle('collapsed');
  $('#dsgToggle').textContent = col ? '▲ 一覧を表示' : '▼ 一覧を隠す';
});

// ---- decorative objects (装飾オブジェクト) ----
// Objects come from decos.js (a verified port of the vault's objlib.py). The set
// is built here, previewed live in the iframe, and the very same markup is what
// claude writes into the slide.
function decoSeed() { return Math.floor(Math.random() * 1e9) >>> 0; }

// colours for the objects: the applied design if there is one, else whatever the
// slide itself already uses (so the decorations never look bolted on)
function decoContext() {
  const root = lbRoot();
  const themeId = root && root.getAttribute(GJDesigns.ATTR);
  const d = themeId ? GJDesigns.get(themeId) : null;
  if (d) return { colors: [d.primary, d.secondary, d.accent], allowed: d.deco || null, dark: !!d.dark };
  const doc = lbState.doc;
  const seen = [], push = (c) => {
    if (!c || seen.length >= 4) return;
    const m = String(c).match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
    if (!m) return;
    const r = +m[1], g = +m[2], b = +m[3], a = m[4] == null ? 1 : +m[4];
    if (a < 0.5) return;
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (l > 0.93 || l < 0.06) return; // near-white / near-black are not accents
    const hex = '#' + [r, g, b].map((v) => ('0' + Math.round(v).toString(16)).slice(-2)).join('');
    if (!seen.includes(hex)) seen.push(hex);
  };
  const bodyBg = root ? getComputedStyle(root).backgroundColor : '';
  const dark = (() => {
    const m = String(bodyBg).match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
    if (!m) return false;
    return (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255 < 0.5;
  })();
  if (root) {
    root.querySelectorAll('h1,h2,h3,strong,b,em,[class*="accent"]').forEach((n) => push(getComputedStyle(n).color));
    root.querySelectorAll('*').forEach((n) => push(getComputedStyle(n).backgroundColor));
  }
  void doc;
  return { colors: seen, allowed: null, dark: dark };
}

function decoEnsure() {
  if (!lbState.deco) {
    const root = lbRoot();
    lbState.deco = {
      items: [],
      ctx: decoContext(),
      // keep whatever the slide already had, so "減らす" can remove existing ones
      hadLayer: !!(root && root.querySelector('.' + GJDecos.LAYER_CLASS))
    };
  }
  return lbState.deco;
}

function decoAdjust(delta) {
  if (!lbState || lbState.busy) return;
  if (lbState.preview) { toast('過去バージョンの表示中は装飾を変更できません', 'err'); return; }
  const st = decoEnsure();
  const sl = curSlide();
  if (delta > 0) {
    const used = st.items.map((i) => i.anchor);
    const add = GJDecos.scatter({
      seed: decoSeed(), colors: st.ctx.colors, allowed: st.ctx.allowed, dark: st.ctx.dark,
      count: delta, used, w: sl.w, h: sl.h
    });
    if (!add.length) { toast('これ以上は増やせません（配置できる余白がありません）', 'err'); return; }
    st.items = st.items.concat(add);
  } else {
    if (!st.items.length) return;
    st.items = st.items.slice(0, Math.max(0, st.items.length + delta));
  }
  applyDecoPreview();
  updateDecoBar();
}

function decoRandom() {
  if (!lbState || lbState.busy) return;
  if (lbState.preview) { toast('過去バージョンの表示中は装飾を変更できません', 'err'); return; }
  const st = decoEnsure();
  const sl = curSlide();
  const n = st.items.length || 4; // first roll: the catalog's default density
  st.ctx = decoContext();
  st.items = GJDecos.scatter({
    seed: decoSeed(), colors: st.ctx.colors, allowed: st.ctx.allowed, dark: st.ctx.dark,
    count: n, w: sl.w, h: sl.h
  });
  applyDecoPreview();
  updateDecoBar();
}

function applyDecoPreview() {
  const doc = lbState && lbState.doc;
  const root = lbRoot();
  if (!doc || !root) return;
  let st = doc.getElementById('gjs-preview-deco');
  if (!st) { st = doc.createElement('style'); st.id = 'gjs-preview-deco'; (doc.head || doc.documentElement).appendChild(st); }
  st.textContent = GJDecos.CSS;
  root.querySelectorAll(':scope > .' + GJDecos.LAYER_CLASS).forEach((n) => n.remove());
  const items = (lbState.deco && lbState.deco.items) || [];
  if (items.length) {
    root.setAttribute(GJDecos.ATTR, 'on');
    const wrap = doc.createElement('div');
    wrap.innerHTML = GJDecos.layerHTML(items);
    root.insertBefore(wrap.firstChild, root.firstChild);
  } else {
    root.removeAttribute(GJDecos.ATTR);
  }
}

function updateDecoBar() {
  const bar = $('#lbDesignBar');
  bar.innerHTML = '';
  if (!lbState || !lbState.deco) { bar.classList.add('hidden'); reserveStage(); return; }
  const n = lbState.deco.items.length;
  bar.append(el('div', 'dbar-t', '装飾オブジェクト'), el('div', 'dbar-nm', n + ' 個を配置中'));
  const apply = el('button', 'btn primary', '🎀 装飾を確定');
  apply.addEventListener('click', () => commitDeco());
  const more = el('div', 'lb-form-row');
  const plus = el('button', 'btn small', '➕');
  plus.title = '装飾を増やす';
  plus.addEventListener('click', () => decoAdjust(2));
  const minus = el('button', 'btn small', '➖');
  minus.title = '装飾を減らす';
  minus.addEventListener('click', () => decoAdjust(-2));
  const rnd = el('button', 'btn small', '🎲');
  rnd.title = 'ランダムに配置し直す';
  rnd.addEventListener('click', () => decoRandom());
  more.append(plus, minus, rnd);
  const cancel = el('button', 'btn ghost', 'キャンセル');
  cancel.addEventListener('click', () => closeDeco());
  bar.append(more, apply, cancel);
  bar.classList.remove('hidden');
  reserveStage(); // synchronous: the panel's size is known as soon as it is shown
}

function closeDeco(remount) {
  if (!lbState) return;
  lbState.deco = null;
  $('#lbDesignBar').classList.add('hidden');
  if (remount !== false) lbMount();
  showAiForm();
  updateLbHint();
  reserveStage();
}

function commitDeco() {
  if (!lbState || !lbState.deco) return Promise.resolve();
  const items = lbState.deco.items;
  return runAiEdit('deco', items.length ? '装飾オブジェクトを' + items.length + '個配置' : '装飾オブジェクトを削除', null, {
    attr: GJDecos.ATTR,
    layerClass: GJDecos.LAYER_CLASS,
    count: items.length,
    layerHTML: GJDecos.layerHTML(items),
    styleTag: GJDecos.styleTag()
  });
}

// ---- sidebar panel: permanent AI input form / delete confirm / AI log ----
// The input form is ALWAYS visible: the target is whatever is selected at the
// moment the send button is pressed; with no selection the whole slide is the
// scope. A request may be a question — claude edits only when asked to.
function showAiForm() {
  if (!lbState) return;
  const p = $('#lbPanel');
  p.innerHTML = '';
  lbState.panel = 'form';
  if (lbState.preview) {
    const box = el('div', 'lb-form');
    box.appendChild(el('div', 'lb-panel-empty',
      '過去バージョンをプレビュー中です。選択・編集はできません。左の「現在」を選ぶか、下のボタンで現在に戻ってください。'));
    const row = el('div', 'lb-form-row');
    const back = el('button', 'btn ghost', '現在に戻る');
    back.addEventListener('click', () => previewVersion(null));
    row.append(back);
    box.appendChild(row);
    p.appendChild(box);
    return;
  }
  if (lbState.deco) {
    const box = el('div', 'lb-form');
    box.appendChild(el('div', 'lb-panel-empty', lbState.busy
      ? '装飾オブジェクトをこのスライドに書き込んでいます…（下の実行ログを参照）'
      : '装飾オブジェクトを調整中です。スライドを右クリック（🎀 装飾オブジェクト）か、スライド右のボタンで ➕ ➖ 🎲。「🎀 装飾を確定」でこのスライド1枚だけに書き込みます。'));
    if (!lbState.busy) {
      const row = el('div', 'lb-form-row');
      const back = el('button', 'btn ghost', '装飾の変更をやめる');
      back.addEventListener('click', () => closeDeco());
      row.append(back);
      box.appendChild(row);
    }
    p.appendChild(box);
    return;
  }
  if (lbState.design) {
    const box = el('div', 'lb-form');
    const d = lbState.design.id ? GJDesigns.get(lbState.design.id) : null;
    if (lbState.busy) {
      box.appendChild(el('div', 'lb-panel-empty',
        '「' + (d ? d.name : '') + '」をこのスライドに適用しています…（下の実行ログを参照）'));
      p.appendChild(box);
      return;
    }
    box.appendChild(el('div', 'lb-panel-empty',
      'デザイン変更中です。下の一覧からデザインをクリックするとスライドに即反映され、スライド右の「🎨 デザイン変更」で、このスライド1枚だけに適用します。'));
    const row = el('div', 'lb-form-row');
    const back = el('button', 'btn ghost', 'デザイン変更をやめる');
    back.addEventListener('click', () => closeDesignPicker());
    row.append(back);
    box.appendChild(row);
    p.appendChild(box);
    return;
  }
  const box = el('div', 'lb-form');
  const info = el('div', 'lb-selinfo');
  info.id = 'lbSelInfo';
  const ta = document.createElement('textarea');
  ta.className = 'lb-ta';
  ta.id = 'lbTa';
  ta.rows = 4;
  ta.placeholder = 'AIへの依頼・質問。例:「文字をもっと大きく」「箇条書きを3つに要約」「このスライドの意図は？」（質問だけなら編集されません）';
  ta.value = lbState.draft || '';
  ta.addEventListener('input', () => { lbState.draft = ta.value; });
  const row = el('div', 'lb-form-row');
  const run = el('button', 'btn primary', '🤖 AIに依頼');
  run.id = 'lbSend';
  if (lbState.busy) { run.disabled = true; run.textContent = '実行中…'; }
  run.addEventListener('click', () => {
    const v = ta.value.trim();
    if (!v) { ta.focus(); return; }
    runAiEdit('modify', v);
  });
  ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') run.click(); });
  row.append(run, el('span', 'lb-form-hint', 'Command + Enter でも実行'));
  const bg = el('div', 'lb-bgrow');
  bg.append(el('span', '', '背景資料(.md):'));
  const bgname = el('span', 'lb-bgname', '');
  bgname.id = 'lbBgName';
  const pick = el('button', 'btn small', '選択…');
  pick.title = '依頼前に claude に読ませる背景資料(.md)を指定';
  pick.addEventListener('click', async () => {
    const r = await gj.pickMdFile();
    if (r && r.ok) {
      aiBgFile = r.path;
      try { localStorage.setItem('gj.aiBgFile', aiBgFile); } catch (e) {}
      updateAiFormStatus();
    }
  });
  const clr = el('button', 'btn small', '✕');
  clr.title = '背景資料の指定を解除';
  clr.addEventListener('click', () => {
    aiBgFile = '';
    try { localStorage.removeItem('gj.aiBgFile'); } catch (e) {}
    updateAiFormStatus();
  });
  bg.append(bgname, pick, clr);
  box.append(info, ta, row, bg);
  p.appendChild(box);
  updateAiFormStatus();
}

function updateAiFormStatus() {
  if (!lbState || lbState.panel !== 'form') return;
  const info = $('#lbSelInfo');
  if (!info) return;
  const sl = slides[lbState.uid];
  const n = lbState.sel.length;
  info.innerHTML = '';
  info.appendChild(el('div', 'lb-seltarget', n ? '対象: 選択中の' + n + '個の要素' : '対象: スライド全体（要素未選択）'));
  if (sl && sl.sidecarMd) info.appendChild(el('div', 'lb-selmd', '📄 同名md を自動参照: ' + basename(sl.sidecarMd)));
  const bgn = $('#lbBgName');
  if (bgn) { bgn.textContent = aiBgFile ? basename(aiBgFile) : 'なし'; bgn.title = aiBgFile || ''; }
}

function showLbPanel(kind) {
  if (!lbState) return;
  if (kind === 'delete' && !lbState.sel.length) return;
  const p = $('#lbPanel');
  p.innerHTML = '';
  lbState.panel = kind;
  const n = lbState.sel.length;
  const box = el('div', 'lb-form');

  if (kind === 'delete') {
    box.appendChild(el('div', 'lb-form-title', '選択した' + n + '個の要素をスライドから削除します。元のHTMLファイルを書き換えます。'));
    const row = el('div', 'lb-form-row');
    const run = el('button', 'btn danger', '🗑 削除を実行');
    const cancel = el('button', 'btn ghost', 'キャンセル');
    run.addEventListener('click', () => runAiEdit('delete', ''));
    cancel.addEventListener('click', showAiForm);
    row.append(run, cancel);
    box.append(row);
    p.appendChild(box);
  }
}

// ---- run log: permanent section at the BOTTOM of the right sidebar ----
function aiLog(ev) {
  const log = $('#lbLog');
  if (!log || !ev) return;
  const empty = log.querySelector('.lb-log-empty');
  if (empty) empty.remove();
  const line = el('div', 'lb-logline' + (ev.kind ? ' ' + ev.kind : ''));
  line.textContent = (ev.kind === 'tool' ? '⚒ ' : '') + (ev.text || '');
  log.appendChild(line);
  log.scrollTop = log.scrollHeight; // newest line stays at the bottom
}
function clearAiLog() {
  const log = $('#lbLog');
  log.innerHTML = '';
  log.appendChild(el('div', 'lb-log-empty', 'AIに依頼すると、ここに進捗が下へ流れます。'));
  $('#lbLogElapsed').textContent = '';
}
function setAiBusyUI(busy) {
  const spin = $('#lbLogSpin');
  spin.classList.toggle('hidden', !busy);
  spin.classList.toggle('off', !busy); // stop the animation as well as hide it
  $('#lbLogStop').classList.toggle('hidden', !busy);
  const send = $('#lbSend');
  if (send) { send.disabled = busy; send.textContent = busy ? '実行中…' : '🤖 AIに依頼'; }
}
$('#lbLogStop').addEventListener('click', () => gj.aiCancel());
$('#lbLogClear').addEventListener('click', clearAiLog);
gj.onAiProgress(aiLog);

// ---- run claude -p ----
function truncateStr(s, n) {
  s = String(s == null ? '' : s);
  return s.length > n ? s.slice(0, n) + '\n…（長いため省略）' : s;
}
function cssPathIn(n, root) {
  const parts = [];
  let cur = n;
  while (cur && cur !== root && cur.nodeType === 1) {
    let s = cur.tagName.toLowerCase();
    const cls = (typeof cur.className === 'string' ? cur.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    const par = cur.parentElement;
    if (par) {
      const same = Array.from(par.children).filter((c) => c.tagName === cur.tagName);
      if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
    }
    parts.unshift(s);
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}

async function runAiEdit(mode, instruction, design, deco) {
  if (!lbState || lbState.busy || lbState.preview) return;
  if (mode !== 'design' && lbState.design) return;
  if (mode !== 'deco' && lbState.deco) return;
  if (mode === 'delete' && !lbState.sel.length) return;
  const sl = slides[lbState.uid];
  if (!sl) return;
  const root = lbRoot();
  const MAX_ELS = 12;
  const sel = lbState.sel.slice(0, MAX_ELS);
  const payload = {
    file: sl.file,
    root: currentRoot,
    rel: (filesLoaded[sl.file] && filesLoaded[sl.file].rel) || '',
    slideIndex: sl.index,
    slideCount: (filesLoaded[sl.file] && filesLoaded[sl.file].count) || 1,
    slideLabel: sl.label,
    slideOpenTag: (String(sl.bodyHTML || '').match(/^\s*<[^>]{0,600}>/) || [''])[0].trim(),
    mode,
    instruction,
    bgFile: aiBgFile || null,
    design: design ? {
      id: design.id, name: design.name,
      attr: GJDesigns.ATTR,
      styleTag: GJDesigns.styleTag(design)
    } : null,
    deco: deco || null,
    omitted: Math.max(0, lbState.sel.length - MAX_ELS),
    elements: sel.map((o) => ({
      path: cssPathIn(o.el, root),
      html: truncateStr(o.el.outerHTML, 3500),
      text: truncateStr((o.el.textContent || '').replace(/\s+/g, ' ').trim(), 180)
    }))
  };

  lbState.busy = true;
  // the run has started: the pickers that led here must get out of the way
  // (design catalog + its apply/cancel buttons, delete confirmation)
  if (mode === 'design') { $('#lbDesigns').classList.add('hidden'); $('#lbDesignBar').classList.add('hidden'); }
  if (mode === 'deco') $('#lbDesignBar').classList.add('hidden');
  reserveStage();
  showAiForm();
  setAiBusyUI(true);
  const t0 = Date.now();
  lbState.timer = setInterval(() => {
    $('#lbLogElapsed').textContent = Math.round((Date.now() - t0) / 1000) + '秒';
  }, 1000);
  if ($('#lbLog').childElementCount && !$('#lbLog').querySelector('.lb-log-empty')) aiLog({ kind: 'sep', text: '────────────' });
  aiLog({
    kind: 'info',
    text: (mode === 'delete' ? '削除' : mode === 'design' ? 'デザイン変更' : mode === 'deco' ? '装飾オブジェクト' : '依頼') +
      ': ' + sl.name + ' の' + (sl.index + 1) + '枚目 / ' +
      (mode === 'design' ? '「' + design.name + '」'
        : mode === 'deco' ? deco.count + '個'
          : payload.elements.length ? '要素' + payload.elements.length + '個' : 'スライド全体')
  });

  const res = await gj.aiEdit(payload);

  clearInterval(lbState.timer);
  if (lbState) lbState.busy = false;
  setAiBusyUI(false);

  if (res && res.ok) {
    aiLog({ kind: 'done', text: '✅ 完了（' + (res.seconds != null ? res.seconds + '秒' : '') + '）' + (res.result ? '\n' + res.result : '') });
    if (res.historyError) aiLog({ kind: 'info', text: 'ℹ️ 履歴: ' + res.historyError });
    setStatus('スライドを再検出中…');
    await refreshFile(sl.file);
    setStatus('');
    if (lbState && slides[lbState.uid]) {
      lbState.sel = [];
      if (mode === 'modify') lbState.draft = '';
      if (lbState.design) closeDesignPicker(false); // the file now carries the theme
      if (lbState.deco) closeDeco(false);
      lbMount(); updateLbHint(); showAiForm();
    } else closeLightbox();
    loadHistory();
    toast(mode === 'delete' ? '要素を削除し、ファイルを更新しました'
      : mode === 'design' ? 'このスライドのデザインを変更しました'
        : mode === 'deco' ? (deco.count ? '装飾オブジェクトを' + deco.count + '個配置しました' : '装飾オブジェクトを削除しました')
          : res.historyError ? 'AIの回答が完了しました（ファイルは未変更）' : 'AIによる変更が完了しました');
  } else {
    if (res && res.canceled) aiLog({ kind: 'info', text: '⏹ 中止しました' });
    else {
      aiLog({ kind: 'err', text: '⚠️ 失敗: ' + ((res && res.error) || 'unknown error') });
      toast(mode === 'design' ? 'デザインの適用に失敗しました' : 'AI編集に失敗しました', 'err');
    }
    // failed / cancelled: put the picker back so the user can retry or cancel
    if (lbState && lbState.design) {
      $('#lbDesigns').classList.remove('hidden');
      updateDesignBar();
      reserveStage();
    }
    if (lbState && lbState.deco) updateDecoBar();
    if (lbState) showAiForm();
  }
}

// re-detect a single file after an AI edit and refresh grid cards / tray / lightbox
async function refreshFile(file) {
  const info = filesLoaded[file];
  if (!info) return;
  const rel = info.rel || '';
  const res = await gj.detectFile(file);
  if (!(res && res.ok)) { toast('変更後の再検出に失敗しました: ' + ((res && res.error) || ''), 'err'); return; }
  for (const k of Object.keys(slides)) { if (slides[k].file === file) delete slides[k]; }
  ingest(res);
  filesLoaded[file].rel = rel;
  renderGroup(file, rel);
  applyFilter($('#gridFilter').value);
  // rebuild tray nodes that reference this file (drop ones whose slide vanished)
  tray.slice().forEach((t) => {
    if (!t.uid.startsWith(file + '::')) return;
    const old = trayNodes[t.inst];
    if (slides[t.uid]) {
      buildTrayNode(t);
      if (old && old.parentNode) old.replaceWith(trayNodes[t.inst]);
    } else {
      tray = tray.filter((x) => x !== t);
      delete trayNodes[t.inst];
      if (old && old.parentNode) old.remove();
    }
  });
  renderTray();
}

// ---- left rail: version thumbnails + past-version preview ----
// The rail lists STATES, newest first: 現在 (the file as it is now), then the
// state just before each recorded edit. Clicking one renders that snapshot in
// the stage, so "変更 → すぐ前の版を見る" is one click.
// floating tooltip for the history rail: shows the AI instruction prompt on hover
let _railTip = null;
function showRailTip(node, anchor) {
  if (!_railTip) { _railTip = el('div', 'rail-tip'); document.body.appendChild(_railTip); }
  _railTip.innerHTML = '';
  _railTip.appendChild(node);
  _railTip.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const tw = _railTip.offsetWidth, tipH = _railTip.offsetHeight;
  let left = r.right + 10;
  if (left + tw > innerWidth - 8) left = Math.max(8, r.left - tw - 10); // flip to the left if no room on the right
  const top = Math.min(r.top, innerHeight - 8 - tipH);
  _railTip.style.left = Math.max(8, left) + 'px';
  _railTip.style.top = Math.max(8, top) + 'px';
}
function hideRailTip() { if (_railTip) _railTip.classList.add('hidden'); }
try { $('#lbRailList').addEventListener('scroll', hideRailTip, { passive: true }); } catch (e) {}

// thumbnails follow the rail's (resizable) width. clientWidth INCLUDES the list's
// horizontal padding and the .lb-rit border, so subtract them — otherwise the
// iframe is scaled a little wider than its container and gets clipped (badly so
// at narrow widths).
function railThumbW() {
  const list = $('#lbRailList');
  const cs = getComputedStyle(list);
  const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  return Math.max(80, (list.clientWidth || 150) - pad - 2); // -pad: list padding, -2: .lb-rit border L+R
}
const snapCache = {}; // "<id>:<which>:<slideIndex>" -> slide-like object

async function snapSlide(id, which, index) {
  const key = id + ':' + which + ':' + index;
  if (snapCache[key]) return snapCache[key];
  const res = await gj.historySnapshot({ root: currentRoot, id, which });
  if (!(res && res.ok) || !res.slides || !res.slides.length) return null;
  const i = Math.min(index, res.slides.length - 1);
  const s = res.slides[i];
  const obj = {
    uid: 'snap:' + key, file: res.file, name: res.name, dir: res.dir, baseHref: res.baseHref, fit: res.fit,
    headHTML: res.headHTML, bodyHTML: s.bodyHTML, w: s.w, h: s.h, label: s.label, index: i, historyId: id
  };
  snapCache[key] = obj;
  return obj;
}

const railIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const th = e.target;
    railIO.unobserve(th);
    mountRailThumb(th);
  }
}, { root: $('#lbRailList'), rootMargin: '300px' });

async function mountRailThumb(th) {
  if (th.dataset.mounted) return;
  th.dataset.mounted = '1';
  const id = th.dataset.hid;
  const index = Number(th.dataset.index);
  let sl;
  if (id === 'current') sl = slides[th.dataset.uid];
  else sl = await snapSlide(id, 'before', index);
  if (!sl) { th.innerHTML = ''; th.appendChild(el('div', 'ph', '表示できません')); return; }
  if (!th.isConnected) return;
  const maxH = sl.fit ? 0 : 200;
  th.dataset.maxh = String(maxH);
  mountFrame(th, sl, th.clientWidth || railThumbW(), maxH); // th.clientWidth = the exact box, so it never overflows
}

// re-scale mounted history thumbnails (and un-mounted placeholders) to the rail's
// current width — called live during resize so the preview never gets clipped by
// the narrower container.
function rescaleRailThumbs() {
  document.querySelectorAll('#lbRailList .lb-rit-thumb').forEach((th) => {
    const w = th.clientWidth || railThumbW();
    if (!w) return;
    const f = th.querySelector('iframe');
    if (f) {
      const sw = parseFloat(f.style.width) || 0;
      if (!sw) return;
      const sh = parseFloat(f.style.height) || 0;
      const maxH = Number(th.dataset.maxh) || 0;
      const s = w / sw;
      let dispH = Math.round(sh * s);
      if (maxH && dispH > maxH) dispH = maxH;
      f.style.transform = 'scale(' + s + ')';
      th.style.height = dispH + 'px';
    } else {
      const asp = parseFloat(th.dataset.aspect) || 0;
      if (asp) th.style.height = Math.round(w * asp) + 'px';
    }
  });
}

async function loadHistory() {
  hideRailTip();
  const list = $('#lbRailList');
  if (!lbState || !slides[lbState.uid]) { list.innerHTML = ''; $('#lbHistCount').textContent = '0'; return; }
  const sl = slides[lbState.uid];
  list.innerHTML = '';
  list.appendChild(el('div', 'lb-rail-empty', '読み込み中…'));
  const hist = await gj.historyList({ root: currentRoot, file: sl.file });
  if (!lbState || !slides[lbState.uid] || slides[lbState.uid].file !== sl.file) return; // lightbox moved on
  lbState.hist = hist;
  $('#lbHistCount').textContent = String(hist.length);
  list.innerHTML = '';
  list.appendChild(railItem(null, sl));
  hist.forEach((h) => list.appendChild(railItem(h, sl)));
  if (!hist.length) list.appendChild(el('div', 'lb-rail-empty', 'このファイルの編集履歴はまだありません'));
  markRailActive();
}

function railItem(h, sl) {
  const it = el('div', 'lb-rit' + (h ? (h.undoneBy ? ' undone' : '') : ' current'));
  it.dataset.hid = h ? h.id : 'current';
  const th = el('div', 'lb-rit-thumb');
  th.dataset.aspect = String(sl.h / sl.w);
  th.style.height = Math.round(sl.h * (railThumbW() / sl.w)) + 'px';
  th.appendChild(el('div', 'ph', '…'));
  th.dataset.hid = it.dataset.hid;
  th.dataset.index = String(sl.index);
  th.dataset.uid = sl.uid;
  railIO.observe(th);

  const meta = el('div', 'lb-rit-meta');
  const t = h ? new Date(h.time) : null;
  const pad = (n) => String(n).padStart(2, '0');
  const time = el('div', 'lb-rit-time');
  if (h) {
    time.append(
      el('span', '', { delete: '🗑', undo: '↩', design: '🎨', deco: '🎀' }[h.mode] || '✏️'),
      el('span', '', (t.getMonth() + 1) + '/' + t.getDate() + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes()) + ' の前')
    );
  } else {
    time.append(el('span', '', '●'), el('span', '', '現在'));
  }
  meta.append(time);
  if (h) {
    meta.appendChild(el('div', 'lb-rit-ins',
      (h.slideIndex != null && h.slideIndex !== sl.index ? '[' + (h.slideIndex + 1) + '枚目] ' : '') + (h.instruction || '')));
    // hover → float the AI instruction prompt (native title dropped to avoid a double tooltip)
    it.addEventListener('mouseenter', () => {
      const box = el('div', 'rail-tip-in');
      if (h.undoneBy) box.appendChild(el('div', 'rail-tip-note', '（取り消し済み）'));
      box.appendChild(el('div', 'rail-tip-label', 'AIへの指示プロンプト'));
      box.appendChild(el('div', 'rail-tip-body', h.instruction || '（指示なし）'));
      if (h.result) box.appendChild(el('div', 'rail-tip-result', h.result));
      showRailTip(box, it);
    });
    it.addEventListener('mouseleave', hideRailTip);
  } else {
    it.title = '現在のファイルの状態';
  }
  it.append(th, meta);
  it.addEventListener('click', () => { hideRailTip(); previewVersion(h ? h.id : null); });
  return it;
}

function markRailActive() {
  const cur = lbState && lbState.preview ? lbState.preview.id : 'current';
  document.querySelectorAll('#lbRailList .lb-rit').forEach((n) => n.classList.toggle('active', n.dataset.hid === cur));
}

async function previewVersion(id) {
  if (!lbState || lbState.busy) return;
  if (id && lbState.design) { toast('デザイン変更中は過去バージョンを表示できません（キャンセルしてください）', 'err'); return; }
  const sl = slides[lbState.uid];
  if (!sl) return;
  if (!id) {
    lbState.preview = null;
  } else {
    if (lbState.preview && lbState.preview.id === id) return;
    setStatus('過去バージョンを読み込み中…');
    const snap = await snapSlide(id, 'before', sl.index);
    setStatus('');
    if (!lbState || !slides[lbState.uid]) return;
    if (!snap) { toast('過去バージョンを表示できませんでした', 'err'); return; }
    lbState.preview = { id, slide: snap };
  }
  lbState.sel = [];
  lbMount();
  updateLbHint();
  updatePrevBar();
  markRailActive();
  showAiForm();
}

function updatePrevBar() {
  const bar = $('#lbPrevBar');
  bar.innerHTML = '';
  if (!lbState || !lbState.preview) { bar.classList.add('hidden'); reserveStage(); return; }
  const h = (lbState.hist || []).find((x) => x.id === lbState.preview.id);
  const t = h ? new Date(h.time) : null;
  const pad = (n) => String(n).padStart(2, '0');
  bar.append(el('span', '', '🕐'), el('span', 'pv-when',
    t ? (t.getMonth() + 1) + '/' + t.getDate() + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes()) + ' の変更前' : '過去バージョン'));
  const back = el('button', 'btn small', '現在に戻る');
  back.addEventListener('click', () => previewVersion(null));
  const restore = el('button', 'btn small', '↩ この状態に戻す');
  let armed = false, timer = null;
  restore.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      restore.textContent = h && h.matchesCurrent ? '本当に戻す？' : '⚠️ 後の変更ごと巻き戻す？';
      timer = setTimeout(() => { armed = false; restore.textContent = '↩ この状態に戻す'; }, 4000);
      return;
    }
    clearTimeout(timer);
    restore.disabled = true;
    await doUndo(lbState.preview.id);
  });
  bar.append(back, restore);
  bar.classList.remove('hidden');
  requestAnimationFrame(reserveStage);
}

async function doUndo(id) {
  if (!lbState || lbState.busy || !slides[lbState.uid]) return false;
  const sl = slides[lbState.uid];
  lbState.busy = true;
  const res = await gj.historyUndo({ root: currentRoot, id });
  lbState.busy = false;
  if (res && res.ok) {
    await refreshFile(sl.file);
    if (lbState && slides[lbState.uid]) {
      lbState.sel = [];
      lbState.preview = null;
      lbMount(); updateLbHint(); updatePrevBar(); showAiForm();
      loadHistory();
    } else closeLightbox();
    toast('元に戻しました' + (res.mismatch ? '（この編集より後の変更も巻き戻りました）' : ''));
    return true;
  }
  toast('元に戻せませんでした: ' + ((res && res.error) || ''), 'err');
  loadHistory();
  return false;
}

// ---- side panel resizers (left history rail / right AI sidebar) ----
const LB_RZ_MIN = 130, LB_RZ_MAX = 760;
function applyLbWidth(id, w) {
  w = Math.max(LB_RZ_MIN, Math.min(LB_RZ_MAX, Math.round(w)));
  $('#' + id).style.width = w + 'px';
  try { localStorage.setItem('gj.w.' + id, String(w)); } catch (e) {}
  return w;
}
['lbRail', 'lbSide'].forEach((id) => {
  let w = 0;
  try { w = parseInt(localStorage.getItem('gj.w.' + id) || '0', 10); } catch (e) {}
  if (w) applyLbWidth(id, w);
});
document.querySelectorAll('.lb-rz').forEach((rz) => {
  rz.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const id = rz.dataset.lbtarget;
    const target = $('#' + id);
    const growsRight = rz.dataset.side === 'left'; // panel on the left grows as the mouse moves right
    const startX = e.clientX, startW = target.getBoundingClientRect().width;
    rz.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    const move = (ev) => {
      applyLbWidth(id, startW + (growsRight ? ev.clientX - startX : startX - ev.clientX));
      if (lbState) reserveStage(); // keep the slide fitted to the shrinking/growing stage
      if (id === 'lbRail') rescaleRailThumbs(); // re-fit history previews live so they never clip
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      rz.classList.remove('dragging');
      document.body.style.cursor = '';
      if (lbState) { reserveStage(); renderSelBoxes(); if (id === 'lbRail') rescaleRailThumbs(); }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
});

// ---- lightbox chrome ----
// close only via the ✕ button or Escape — clicking the dark backdrop must NOT
// drop the user back to the list (misclicks while selecting were too easy)
$('#lbClose').addEventListener('click', closeLightbox);

// click + marquee selection, bound to the whole stage so a drag can start
// anywhere — including OUTSIDE the slide (easier to lasso edge elements)
$('#lbStage').addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !lbState || lbState.busy || !lbState.doc) return;
  if (lbState.preview || lbState.design || lbState.deco) return; // read-only while previewing / picking
  if (e.target.closest('.lb-prevbar,.lb-designs,.lb-designbar')) return; // UI over the stage
  hideCtxMenu();
  const stage = $('#lbStage');
  const stR = stage.getBoundingClientRect();
  const wrR = $('#lbWrap').getBoundingClientRect();
  const s = lbState.scale;
  const sx = e.clientX, sy = e.clientY;
  const band = el('div', 'lb-band');
  band.style.left = (sx - stR.left) + 'px';
  band.style.top = (sy - stR.top) + 'px';
  stage.appendChild(band);
  const toSlide = (cx, cy) => ({ x: (cx - wrR.left) / s, y: (cy - wrR.top) / s });
  const move = (mev) => {
    band.style.left = (Math.min(sx, mev.clientX) - stR.left) + 'px';
    band.style.top = (Math.min(sy, mev.clientY) - stR.top) + 'px';
    band.style.width = Math.abs(mev.clientX - sx) + 'px';
    band.style.height = Math.abs(mev.clientY - sy) + 'px';
  };
  const up = (uev) => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    band.remove();
    if (!lbState || !lbState.doc) return;
    const p1 = toSlide(sx, sy), p2 = toSlide(uev.clientX, uev.clientY);
    if (Math.hypot(uev.clientX - sx, uev.clientY - sy) < 5) {
      const hit = pickAt(p2.x, p2.y);
      if (hit) setSel(uev.shiftKey ? toggleSel(hit) : [hit]);
      else if (!uev.shiftKey) setSel([]);
    } else {
      const rect = {
        x0: Math.min(p1.x, p2.x), y0: Math.min(p1.y, p2.y),
        x1: Math.max(p1.x, p2.x), y1: Math.max(p1.y, p2.y)
      };
      const found = marqueeSelect(rect);
      setSel(uev.shiftKey ? lbState.sel.map((o) => o.el).concat(found) : found);
    }
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
  e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('#lightbox').classList.contains('hidden')) return;
  if (!$('#ctxMenu').classList.contains('hidden')) { hideCtxMenu(); return; }
  if (lbState && lbState.busy) return;
  if (lbState && lbState.preview) { previewVersion(null); return; }
  if (lbState && lbState.design) { closeDesignPicker(); return; }
  if (lbState && lbState.deco) { closeDeco(); return; }
  if (lbState && lbState.panel && lbState.panel !== 'form') { showAiForm(); return; }
  if (lbState && lbState.sel.length) { setSel([]); return; }
  closeLightbox();
});

// ------------------------------------------------------------------ boot
renderTray();
