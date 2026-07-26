'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const crypto = require('crypto');

const core = require('./core');

// Starting folder for the picker. Override with GJ_VAULT, else default to the
// GridJapan context vault under the home dir, else the home dir itself.
const VAULT_GUESS = path.join(os.homedir(), 'claude/context/gj-context-vault');
const DEFAULT_ROOT = process.env.GJ_VAULT || (fs.existsSync(VAULT_GUESS) ? VAULT_GUESS : os.homedir());
let mainWin = null;

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1500, height: 950, minWidth: 1000, minHeight: 640,
    title: 'GJ Slide Composer', backgroundColor: '#0f1115',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      // local-only tool: allow live-preview iframes to load the user's own
      // file:// slide assets (images/fonts) via <base href>
      webSecurity: false
    }
  });
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (process.argv.includes('--dev')) mainWin.webContents.openDevTools({ mode: 'detach' });
  mainWin.on('closed', () => { mainWin = null; });
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('scan:tree', async (_e, root) => {
  const r = root || DEFAULT_ROOT;
  try { return { ok: true, root: r, tree: core.scanTree(r) }; }
  catch (e) { return { ok: false, error: String(e) }; }
});

ipcMain.handle('pick:root', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'], defaultPath: DEFAULT_ROOT });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const root = r.filePaths[0];
  return { ok: true, root, files: core.findSlideFiles(root) };
});

ipcMain.handle('pick:mdfile', async () => {
  const r = await dialog.showOpenDialog(mainWin, {
    title: '背景資料(.md)を選択',
    properties: ['openFile'],
    filters: [{ name: 'Markdown / テキスト', extensions: ['md', 'markdown', 'txt'] }]
  });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  return { ok: true, path: r.filePaths[0] };
});

// recursively find slide-HTML files under a folder (no dialog)
ipcMain.handle('scan:folder', async (_e, root) => {
  const r = root || DEFAULT_ROOT;
  try { return { ok: true, root: r, files: core.findSlideFiles(r) }; }
  catch (e) { return { ok: false, error: String(e) }; }
});

ipcMain.handle('detect:file', async (_e, absPath) => {
  try { return await core.detectFile(absPath); }
  catch (e) { return { ok: false, error: String(e && e.stack || e), file: absPath }; }
});

ipcMain.handle('export:deck', async (_e, payload) => {
  try {
    const title = (payload && payload.title) || 'まとめスライド';
    const slides = (payload && payload.slides) || [];
    if (!slides.length) return { ok: false, error: 'スライドが選択されていません' };
    const html = core.buildDeckHtml(title, slides);
    const defDir = fs.existsSync(path.join(DEFAULT_ROOT, 'output')) ? path.join(DEFAULT_ROOT, 'output') : app.getPath('desktop');
    const safe = title.replace(/[\/\\:*?"<>|]/g, '_').slice(0, 60);
    const r = await dialog.showSaveDialog(mainWin, {
      title: 'まとめスライドを保存',
      defaultPath: path.join(defDir, safe + '.html'),
      filters: [{ name: 'HTML', extensions: ['html'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, html, 'utf8');
    return { ok: true, path: r.filePath, bytes: Buffer.byteLength(html) };
  } catch (e) { return { ok: false, error: String(e && e.stack || e) }; }
});

ipcMain.handle('open:path', async (_e, p) => {
  try { await shell.openPath(p); return { ok: true }; } catch (e) { return { ok: false, error: String(e) }; }
});
ipcMain.handle('reveal:path', async (_e, p) => {
  try { shell.showItemInFolder(p); return { ok: true }; } catch (e) { return { ok: false, error: String(e) }; }
});

// ---------------------------------------------------------------- AI edit (claude -p)
// Modifies "only that element of that slide" in the source HTML file by driving
// the Claude Code CLI headlessly. The serialized DOM snippet from the preview
// may not textually match the source file — bridging that gap fuzzily is
// exactly what the model is for.
const DESIGN_GUIDE = path.join(os.homedir(), 'claude/context/gj-context-vault/スライドデザインガイド/スライドデザインガイド.md');
let aiChild = null;

// ---------------------------------------------------------------- edit history
// One history vault per scan root:  <root>/.gj-html-slide/
//   history/index.json                          machine-readable index
//   history/snapshots/<id>_before.html /_after  FULL copies — restore is exact,
//                                               no diff reconstruction needed
//   CHANGELOG.md                                human-readable digest
// Slide HTMLs live scattered across the vault, so history is keyed by absolute
// file path in the index rather than one store per file.
const HIST_DIRNAME = '.gj-html-slide';

function histPaths(root) {
  const base = path.join(root, HIST_DIRNAME);
  return {
    base,
    snaps: path.join(base, 'history', 'snapshots'),
    index: path.join(base, 'history', 'index.json'),
    changelog: path.join(base, 'CHANGELOG.md')
  };
}
function sha1(s) { return crypto.createHash('sha1').update(s).digest('hex'); }
function histId() {
  const d = new Date(), p = (n, w) => String(n).padStart(w, '0');
  return p(d.getFullYear(), 4) + p(d.getMonth() + 1, 2) + p(d.getDate(), 2) + '-' +
    p(d.getHours(), 2) + p(d.getMinutes(), 2) + p(d.getSeconds(), 2) + '-' + crypto.randomBytes(3).toString('hex');
}
function readIndex(hp) {
  try { const v = JSON.parse(fs.readFileSync(hp.index, 'utf8')); return Array.isArray(v) ? v : []; }
  catch (e) { return []; }
}
function writeIndex(hp, arr) { fs.writeFileSync(hp.index, JSON.stringify(arr, null, 2)); }

function recordHistory(root, meta, beforeContent, afterContent) {
  const hp = histPaths(root);
  fs.mkdirSync(hp.snaps, { recursive: true });
  const id = histId();
  const beforeRel = 'history/snapshots/' + id + '_before.html';
  const afterRel = 'history/snapshots/' + id + '_after.html';
  fs.writeFileSync(path.join(hp.base, beforeRel), beforeContent);
  fs.writeFileSync(path.join(hp.base, afterRel), afterContent);
  const rec = Object.assign({
    id,
    time: new Date().toISOString(),
    before: beforeRel,
    after: afterRel,
    beforeHash: sha1(beforeContent),
    afterHash: sha1(afterContent)
  }, meta);
  const idx = readIndex(hp);
  idx.push(rec);
  writeIndex(hp, idx);
  const kind = { delete: '削除', undo: '取り消し', design: 'デザイン変更', deco: '装飾オブジェクト' }[meta.mode] || '変更';
  const when = new Date().toLocaleString('ja-JP', { hour12: false });
  if (!fs.existsSync(hp.changelog)) fs.writeFileSync(hp.changelog, '# GJ Slide Composer 編集履歴\n');
  fs.appendFileSync(hp.changelog, [
    '',
    '## ' + when + ' — ' + kind + ' — ' + (meta.rel || meta.file),
    meta.slideIndex != null ? '- スライド: ' + (meta.slideIndex + 1) + '枚目' + (meta.slideLabel ? '「' + meta.slideLabel + '」' : '') : null,
    meta.instruction ? '- 指示: ' + meta.instruction : null,
    '- id: ' + id
  ].filter(Boolean).join('\n') + '\n');
  return rec;
}

ipcMain.handle('history:list', async (_e, q) => {
  try {
    const root = q && q.root, file = q && q.file;
    if (!root || !file) return [];
    const hp = histPaths(root);
    let cur = null;
    try { cur = sha1(fs.readFileSync(file, 'utf8')); } catch (e) {}
    return readIndex(hp)
      .filter((r) => r.file === file)
      .slice(-200)
      .reverse()
      .map((r) => ({
        id: r.id, time: r.time, mode: r.mode, slideIndex: r.slideIndex, slideLabel: r.slideLabel,
        instruction: r.instruction, seconds: r.seconds, result: r.result,
        undoneBy: r.undoneBy || null,
        matchesCurrent: !!cur && r.afterHash === cur
      }));
  } catch (e) { return []; }
});

// Render a past version: detect slides inside a snapshot copy. The snapshot sits
// in .gj-html-slide/history/snapshots/, so images/fonts are resolved against the
// ORIGINAL file's directory instead (baseHref override).
ipcMain.handle('history:snapshot', async (_e, q) => {
  try {
    const root = q && q.root, id = q && q.id, which = (q && q.which) === 'after' ? 'after' : 'before';
    if (!root || !id) return { ok: false, error: 'root / id が指定されていません' };
    const hp = histPaths(root);
    const entry = readIndex(hp).find((r) => r.id === id);
    if (!entry) return { ok: false, error: '履歴エントリが見つかりません' };
    const snap = path.join(hp.base, entry[which]);
    if (!fs.existsSync(snap)) return { ok: false, error: 'スナップショットが見つかりません' };
    const res = await core.detectFile(snap);
    if (res && res.ok) {
      const origDir = path.dirname(entry.file);
      res.dir = origDir;
      res.baseHref = require('url').pathToFileURL(origDir + path.sep).toString();
      res.file = entry.file;
      res.name = path.basename(entry.file);
      res.snapshotPath = snap;
      res.historyId = id;
    }
    return res;
  } catch (e) { return { ok: false, error: String((e && e.stack) || e) }; }
});

ipcMain.handle('history:undo', async (_e, q) => {
  if (aiChild) return { ok: false, error: 'AI編集の実行中です' };
  try {
    const root = q && q.root, id = q && q.id;
    if (!root || !id) return { ok: false, error: 'root / id が指定されていません' };
    const hp = histPaths(root);
    const idx = readIndex(hp);
    const entry = idx.find((r) => r.id === id);
    if (!entry) return { ok: false, error: '履歴エントリが見つかりません: ' + id };
    const restored = fs.readFileSync(path.join(hp.base, entry.before), 'utf8');
    const current = fs.readFileSync(entry.file, 'utf8');
    if (sha1(current) === entry.beforeHash) return { ok: false, error: 'ファイルは既にこの時点の内容です' };
    const mismatch = sha1(current) !== entry.afterHash; // edits happened after this entry
    fs.writeFileSync(entry.file, restored, 'utf8');
    const rec = recordHistory(root, {
      file: entry.file,
      rel: entry.rel,
      mode: 'undo',
      slideIndex: entry.slideIndex,
      slideLabel: entry.slideLabel,
      instruction: '「' + (entry.instruction || entry.mode) + '」を取り消し',
      undoOf: entry.id
    }, current, restored);
    const idx2 = readIndex(hp);
    const orig = idx2.find((r) => r.id === id);
    if (orig) { orig.undoneBy = rec.id; writeIndex(hp, idx2); }
    return { ok: true, mismatch, historyId: rec.id };
  } catch (e) { return { ok: false, error: String((e && e.stack) || e) }; }
});

function findClaudeBin() {
  const cands = [
    process.env.CLAUDE_BIN,
    path.join(os.homedir(), '.local/bin/claude'),
    path.join(os.homedir(), '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude'
  ].filter(Boolean);
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch (e) {} }
  return 'claude'; // fall back to PATH resolution
}

function aiSend(ev) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('ai:progress', ev);
}

function describeToolUse(name, input) {
  input = input || {};
  let hint = input.file_path || input.path || input.pattern || input.command || '';
  if (typeof hint !== 'string') hint = '';
  if (hint.includes('/')) hint = hint.split('/').pop();
  hint = hint.replace(/\s+/g, ' ').slice(0, 60);
  return name + (hint ? '（' + hint + '）' : '');
}

function buildEditPrompt(p) {
  const els = p.elements || [];
  const n = els.length;
  const parts = [];
  parts.push('あなたはHTMLスライドについての依頼を処理するエージェントです。スライド管理アプリの拡大プレビューから呼ばれています。');
  parts.push('');
  parts.push('対象ファイル: ' + p.file);
  parts.push('対象スライド: ' + (p.slideIndex + 1) + '枚目（全' + (p.slideCount || '?') + '枚）　ラベル: ' + (p.slideLabel || '(なし)'));
  if (p.slideOpenTag) parts.push('対象スライドの開始タグ（目印）: ' + p.slideOpenTag);

  // background material: a sidecar md next to the html (same basename) is
  // picked up automatically; the user can also pin an arbitrary md file
  if (p.mode !== 'delete') {
    const bg = [];
    const sidecar = String(p.file).replace(/\.html?$/i, '.md');
    if (fs.existsSync(sidecar)) bg.push('- このHTMLの背景説明ファイル（同名md）: ' + sidecar);
    if (p.bgFile && fs.existsSync(p.bgFile)) bg.push('- ユーザー指定の背景資料: ' + p.bgFile);
    if (bg.length) {
      parts.push('');
      parts.push('背景情報（依頼に取りかかる前に Read して前提を把握すること）:');
      bg.forEach((line) => parts.push(line));
    }
  }

  if (n) {
    parts.push('');
    parts.push('対象として選択された要素は以下の' + n + '個。これはブラウザでレンダリング後のDOMをシリアライズしたHTMLなので、');
    parts.push('ソースファイル中の記述と属性の順序・空白・エンティティ表記が完全一致しない可能性がある。');
    parts.push('タグ名・class・id・テキスト内容を手がかりに、ソース内の対応箇所をファジーに特定すること。');
    els.forEach((s, i) => {
      parts.push('');
      parts.push('--- 選択要素 ' + (i + 1) + '/' + n + '　スライド内パス: ' + (s.path || '(root)') + ' ---');
      if (s.text) parts.push('テキスト: ' + s.text);
      parts.push(s.html || '');
    });
    if (p.omitted) parts.push('\n（ほかに' + p.omitted + '個の近接する要素が選択されているが、長くなるため省略）');
  } else {
    parts.push('');
    parts.push('特定の要素は選択されていない。対象はこのスライド全体。');
  }

  parts.push('');
  if (p.mode === 'design' && p.design) {
    const d = p.design;
    return [
      'あなたはHTMLスライドのデザイン適用を行うエージェントです。以下を機械的に実行してください。',
      '',
      '対象ファイル: ' + p.file,
      '対象スライド: ' + (p.slideIndex + 1) + '枚目（全' + (p.slideCount || '?') + '枚）　ラベル: ' + (p.slideLabel || '(なし)'),
      p.slideOpenTag ? '対象スライドの開始タグ（目印）: ' + p.slideOpenTag : '',
      '',
      '【依頼】' + (p.slideIndex + 1) + '枚目のスライドだけを、デザイン「' + d.name + '」に変更する。',
      '',
      '手順（この2つだけを行う。CSSの中身は一字一句変更しない）:',
      '1. ' + (p.slideIndex + 1) + '枚目のスライドのルート要素に属性 ' + d.attr + '="' + d.id + '" を追加する。',
      '   - すでに ' + d.attr + ' が付いていれば、その値を "' + d.id + '" に置き換える。',
      '   - 他のスライドのルート要素には絶対に追加しない。',
      '2. </head> の直前に、次の <style> ブロックをそのまま貼り付ける。',
      '   - 同じ ' + d.attr + '-css="' + d.id + '" を持つ <style> が既にあれば、それを置き換える。',
      '   - 他の ' + d.attr + '-css を持つ <style> は、そのidをどのスライドも使っていない場合に限り削除してよい。',
      '',
      d.styleTag,
      '',
      'ルール（厳守）:',
      '- 上記1と2以外は一切変更しない。既存のCSS・他のスライド・本文・画像・スクリプトには触れない。',
      '- 貼り付けるCSSを整形・改変・要約しない（セレクタや !important を落とさない）。',
      '- 完了したら「N枚目に <デザイン名> を適用した」と1行で報告する。'
    ].filter(Boolean).join('\n');
  }
  if (p.mode === 'deco' && p.deco) {
    const k = p.deco;
    const head = [
      'あなたはHTMLスライドの装飾オブジェクト適用を行うエージェントです。以下を機械的に実行してください。',
      '',
      '対象ファイル: ' + p.file,
      '対象スライド: ' + (p.slideIndex + 1) + '枚目（全' + (p.slideCount || '?') + '枚）　ラベル: ' + (p.slideLabel || '(なし)'),
      p.slideOpenTag ? '対象スライドの開始タグ（目印）: ' + p.slideOpenTag : ''
    ].filter(Boolean);
    if (!k.count) {
      return head.concat([
        '',
        '【依頼】' + (p.slideIndex + 1) + '枚目のスライドから装飾オブジェクトを取り除く。',
        '',
        '手順（この2つだけ）:',
        '1. そのスライドの直下にある <div class="' + k.layerClass + '"> … </div> を丸ごと削除する。',
        '2. そのスライドのルート要素から ' + k.attr + ' 属性を削除する。',
        '',
        'ルール（厳守）:',
        '- 他のスライド・本文・CSS・スクリプトには一切触れない。',
        '- どのスライドも ' + k.attr + ' を使っていない状態になったら、' + k.attr + '-css の <style> ブロックも削除してよい。',
        '- 完了したら1行で報告する。'
      ]).join('\n');
    }
    return head.concat([
      '',
      '【依頼】' + (p.slideIndex + 1) + '枚目のスライドに、装飾オブジェクト' + k.count + '個を配置する。',
      '',
      '手順（この3つだけを行う。HTML/CSSは一字一句変更しない）:',
      '1. ' + (p.slideIndex + 1) + '枚目のスライドのルート要素に属性 ' + k.attr + '="on" を追加する（他のスライドには追加しない）。',
      '2. そのスライドの直下に既存の <div class="' + k.layerClass + '"> … </div> があれば削除し、',
      '   代わりに次のブロックを、そのスライドの**最初の子要素**として貼り付ける（一字一句そのまま）。',
      '',
      k.layerHTML,
      '',
      '3. ' + k.attr + '-css の <style> がまだ無ければ、</head> の直前に次をそのまま貼り付ける（既にあれば何もしない）。',
      '',
      k.styleTag,
      '',
      'ルール（厳守）:',
      '- 上記1〜3以外は一切変更しない。本文・既存CSS・他のスライド・スクリプトには触れない。',
      '- 貼り付けるHTML/CSSを整形・省略・改変しない（座標・色・SVGのパスをそのまま保つ）。',
      '- 完了したら1行で報告する。'
    ]).join('\n');
  }
  if (p.mode === 'delete') {
    parts.push('【依頼】上記の選択要素' + (n > 1 ? '（全' + n + '個）' : '') + 'を、対象スライドから完全に削除する（タグごと取り除く）。');
  } else {
    parts.push('【依頼】' + String(p.instruction || '').trim());
    parts.push('');
    parts.push('この依頼は必ずしも編集指示とは限らない。');
    parts.push('- 質問・相談・確認であれば、ファイルを一切変更せず、回答だけを簡潔に返す。');
    parts.push('- 編集の依頼であれば、以下の編集ルールに従って対象ファイルを書き換える。');
  }
  parts.push('');
  parts.push('編集する場合のルール（厳守）:');
  let no = 1;
  if (p.mode !== 'delete' && fs.existsSync(DESIGN_GUIDE)) {
    parts.push((no++) + '. 編集前に必ずデザインガイドを Read する: ' + DESIGN_GUIDE + '（回答のみで編集しない場合は不要）');
  }
  parts.push((no++) + '. 対象ファイルを Read し、' + (p.slideIndex + 1) + '枚目のスライド' + (n ? 'の中で選択要素に対応する箇所' : 'の範囲') + 'を特定する。');
  parts.push((no++) + '. 変更してよいのは' + (n ? '選択要素（とその内部）だけ。同じスライドの他の要素・' : 'このスライドの範囲だけ。') + '他のスライド・共通CSS（:root変数や複数スライドで共有されるクラス定義）・<head>・<script> は一切変更しない。');
  parts.push((no++) + '. 見た目の変更が必要な場合は、共通クラスを書き換えるのではなく、該当要素への inline style またはその要素専用の新しいclassで行う。');
  parts.push((no++) + '. 最小差分で編集する。ファイル全体の再整形・インデント変更・並べ替えは禁止。');
  parts.push((no++) + '. 文字サイズを変える場合の下限: 本文18px / リード文20px / スライド見出し28px。');
  parts.push((no++) + '. 元データに無い「決めゼリフ」「格言風コピー」を新たに創作しない。');
  parts.push((no++) + '. 編集した場合は、変更内容を1〜3行で簡潔に報告する。編集しなかった場合は依頼への回答のみを返す。');
  return parts.join('\n');
}

ipcMain.handle('ai:edit', async (_e, payload) => {
  if (aiChild) return { ok: false, error: '別のAI編集が実行中です' };
  const file = payload && payload.file;
  if (!file || !fs.existsSync(file)) return { ok: false, error: '対象ファイルが見つかりません: ' + file };
  // delete needs a concrete target; modify/chat may address the whole slide
  if (payload.mode === 'delete' && (!payload.elements || !payload.elements.length)) {
    return { ok: false, error: '削除する要素が選択されていません' };
  }

  let beforeContent;
  try { beforeContent = fs.readFileSync(file, 'utf8'); }
  catch (e) { return { ok: false, error: '対象ファイルを読み込めません: ' + e }; }

  const prompt = buildEditPrompt(payload);
  const bin = findClaudeBin();
  // slide edits are worth the strongest model: Opus 5 at max reasoning effort
  const AI_MODEL = process.env.GJ_AI_MODEL || 'claude-opus-5';
  const AI_EFFORT = process.env.GJ_AI_EFFORT || 'max';
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits',
    '--model', AI_MODEL, '--effort', AI_EFFORT];
  // only free-form edits need the design guide / background material
  if (payload.mode === 'modify' && fs.existsSync(DESIGN_GUIDE)) args.push('--add-dir', path.dirname(DESIGN_GUIDE));
  if (payload.mode === 'modify' && payload.bgFile && fs.existsSync(payload.bgFile)) args.push('--add-dir', path.dirname(payload.bgFile));

  return await new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { cwd: path.dirname(file), env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { resolve({ ok: false, error: 'claude CLI の起動に失敗しました: ' + e }); return; }
    aiChild = child;
    const t0 = Date.now();
    let buf = '', errBuf = '', resultText = '', resultErr = '', killedByUser = false, sawResult = false;
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} }, 10 * 60 * 1000);
    const finish = (out) => { clearTimeout(timer); aiChild = null; resolve(out); };

    child._gjKill = () => { killedByUser = true; try { child.kill('SIGTERM'); } catch (e) {} };

    child.on('error', (e) => {
      finish({
        ok: false,
        error: (e && e.code === 'ENOENT')
          ? 'claude CLI が見つかりません。PATH を確認するか、環境変数 CLAUDE_BIN でパスを指定してください。'
          : 'claude CLI エラー: ' + e
      });
    });

    child.stderr.on('data', (d) => { errBuf += d; if (errBuf.length > 20000) errBuf = errBuf.slice(-20000); });

    child.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch (e) { continue; }
        try {
          if (ev.type === 'system' && ev.subtype === 'init') {
            aiSend({ kind: 'info', text: 'claude 起動（model: ' + (ev.model || '?') + '）' });
          } else if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
            for (const b of ev.message.content) {
              if (b.type === 'text' && b.text && b.text.trim()) aiSend({ kind: 'text', text: b.text.trim() });
              else if (b.type === 'tool_use') aiSend({ kind: 'tool', text: describeToolUse(b.name, b.input) });
            }
          } else if (ev.type === 'result') {
            sawResult = true;
            if (ev.is_error) resultErr = String(ev.result || ev.error || ev.subtype || 'error');
            else resultText = String(ev.result == null ? '' : ev.result);
          }
        } catch (e) {}
      }
    });

    child.on('close', (code) => {
      const seconds = Math.round((Date.now() - t0) / 1000);
      if (killedByUser) { finish({ ok: false, canceled: true }); return; }
      if (code === 0 && sawResult && !resultErr) {
        let historyId = null, historyError = null;
        try {
          const afterContent = fs.readFileSync(file, 'utf8');
          if (afterContent === beforeContent) {
            historyError = 'ファイル内容に変更はありませんでした';
          } else if (payload.root && fs.existsSync(payload.root)) {
            historyId = recordHistory(payload.root, {
              file,
              rel: payload.rel || path.relative(payload.root, file),
              mode: ['delete', 'design', 'deco'].includes(payload.mode) ? payload.mode : 'modify',
              slideIndex: payload.slideIndex,
              slideLabel: payload.slideLabel,
              designId: (payload.design && payload.design.id) || undefined,
              instruction: payload.mode === 'delete' ? '選択要素を削除' : String(payload.instruction || ''),
              elements: (payload.elements || []).map((s) => ({ path: s.path, text: String(s.text || '').slice(0, 120) })),
              seconds,
              result: String(resultText || '').slice(0, 2000)
            }, beforeContent, afterContent).id;
          } else {
            historyError = 'スキャンルート不明のため履歴を保存できませんでした';
          }
        } catch (e) { historyError = '履歴の保存に失敗: ' + e; }
        finish({ ok: true, result: resultText, seconds, historyId, historyError });
      }
      else finish({ ok: false, error: resultErr || ('claude が異常終了しました (exit ' + code + ')\n' + errBuf.slice(-1500)) });
    });

    child.stdin.on('error', () => {}); // EPIPE if the child dies before reading the prompt
    child.stdin.write(prompt);
    child.stdin.end();
  });
});

ipcMain.handle('ai:cancel', async () => {
  if (aiChild && aiChild._gjKill) { aiChild._gjKill(); return { ok: true }; }
  return { ok: false };
});

// ---------------------------------------------------------------- lifecycle
app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
// never leave a claude -p child running after the app goes away
app.on('before-quit', () => { if (aiChild) { try { aiChild.kill('SIGTERM'); } catch (e) {} } });
