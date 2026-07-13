'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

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

// ---------------------------------------------------------------- lifecycle
app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
