'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gj', {
  scanFolder: (root) => ipcRenderer.invoke('scan:folder', root),
  pickRoot: () => ipcRenderer.invoke('pick:root'),
  detectFile: (absPath) => ipcRenderer.invoke('detect:file', absPath),
  exportDeck: (payload) => ipcRenderer.invoke('export:deck', payload),
  openPath: (p) => ipcRenderer.invoke('open:path', p),
  revealPath: (p) => ipcRenderer.invoke('reveal:path', p)
});
