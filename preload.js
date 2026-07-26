'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gj', {
  scanFolder: (root) => ipcRenderer.invoke('scan:folder', root),
  pickRoot: () => ipcRenderer.invoke('pick:root'),
  detectFile: (absPath) => ipcRenderer.invoke('detect:file', absPath),
  exportDeck: (payload) => ipcRenderer.invoke('export:deck', payload),
  openPath: (p) => ipcRenderer.invoke('open:path', p),
  revealPath: (p) => ipcRenderer.invoke('reveal:path', p),
  aiEdit: (payload) => ipcRenderer.invoke('ai:edit', payload),
  aiCancel: () => ipcRenderer.invoke('ai:cancel'),
  onAiProgress: (cb) => { ipcRenderer.on('ai:progress', (_e, data) => cb(data)); },
  historyList: (q) => ipcRenderer.invoke('history:list', q),
  historyUndo: (q) => ipcRenderer.invoke('history:undo', q),
  historySnapshot: (q) => ipcRenderer.invoke('history:snapshot', q),
  pickMdFile: () => ipcRenderer.invoke('pick:mdfile')
});
