'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quotaDeck', {
  load: () => ipcRenderer.invoke('settings:load'),
  preview: (draft) => ipcRenderer.send('settings:preview', draft),
  apply: (request) => ipcRenderer.invoke('settings:apply', request),
  readStartup: () => ipcRenderer.invoke('settings:read-startup'),
  cancel: () => ipcRenderer.send('settings:cancel'),
  onChanged: (callback) => ipcRenderer.on('settings:changed', (_event, patch) => callback(patch)),
});
