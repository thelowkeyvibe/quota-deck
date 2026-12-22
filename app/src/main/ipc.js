'use strict';

const { ipcMain } = require('electron');

/** Routes messages to handlers and ignores any sender other than the expected window. */
function listenFrom(getWindow, handlers) {
  Object.entries(handlers).forEach(([channel, handler]) => {
    ipcMain.on(channel, (event, value) => {
      const window = getWindow();
      if (window && event.sender === window.webContents) handler(value);
    });
  });
}

module.exports = { listenFrom };
