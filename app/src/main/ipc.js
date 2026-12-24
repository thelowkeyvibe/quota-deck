'use strict';

const { ipcMain } = require('electron');

const isFrom = (event, getWindow) => {
  const window = getWindow();
  return Boolean(window) && event.sender === window.webContents;
};

/** Routes messages to handlers and ignores any sender other than the expected window. */
function listenFrom(getWindow, handlers) {
  Object.entries(handlers).forEach(([channel, handler]) => {
    ipcMain.on(channel, (event, value) => { if (isFrom(event, getWindow)) handler(value); });
  });
}

/** The same for requests that expect an answer. */
function answerFrom(getWindow, handlers) {
  Object.entries(handlers).forEach(([channel, handler]) => {
    ipcMain.handle(channel, (event, value) => (isFrom(event, getWindow) ? handler(value) : null));
  });
}

module.exports = { listenFrom, answerFrom };
