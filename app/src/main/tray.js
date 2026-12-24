'use strict';

const path = require('node:path');
const { app, Menu, Tray } = require('electron');

const ICON = path.join(__dirname, '..', '..', 'assets', 'tray.png');

/** Returns null when Windows cannot show a tray icon. Click-through is then disabled. */
function createTray({ getTemplate, onError }) {
  try {
    const tray = new Tray(ICON);
    // Built on demand, so a refresh never replaces a menu that is open.
    const openMenu = () => tray.popUpContextMenu(Menu.buildFromTemplate(getTemplate()));
    tray.setToolTip(`Quota Deck ${app.getVersion()}`);
    tray.on('click', openMenu);
    tray.on('right-click', openMenu);
    return tray;
  } catch (error) {
    onError(error);
    return null;
  }
}

module.exports = { createTray };
