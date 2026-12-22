'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quotaDeck', {
  load: () => ipcRenderer.invoke('settings:load'),
  preview: (draft) => ipcRenderer.send('settings:preview', draft),
  apply: (draft) => ipcRenderer.send('settings:apply', draft),
  cancel: () => ipcRenderer.send('settings:cancel'),
  onClickThroughRestored: (callback) => ipcRenderer.on('settings:click-through-restored', () => callback()),
});
