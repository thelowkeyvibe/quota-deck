'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quotaDeck', {
  ready: () => ipcRenderer.send('widget:ready'),
  action: (name) => ipcRenderer.send('widget:action', name),
  dragStart: () => ipcRenderer.send('widget:drag-start'),
  dragMove: (bypassSnap) => ipcRenderer.send('widget:drag-move', bypassSnap),
  dragEnd: () => ipcRenderer.send('widget:drag-end'),
  onView: (callback) => ipcRenderer.on('widget:view', (_event, view) => callback(view)),
});
