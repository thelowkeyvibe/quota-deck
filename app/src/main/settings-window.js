'use strict';

const path = require('node:path');
const { BrowserWindow, nativeTheme } = require('electron');
const { areaOf, ON_TOP_LEVEL } = require('./widget-window');

const RENDERER = path.join(__dirname, '..', 'renderer');
const SIZE = Object.freeze({ width: 760, height: 950 });
const TITLE_BAR_ALLOWANCE = 48;

/** Opens Settings on the widget's monitor. It scrolls when the screen is too short. */
function openSettingsWindow({ near, alwaysOnTop, onClosed }) {
  const area = areaOf(near);
  const height = Math.min(SIZE.height, area.height - TITLE_BAR_ALLOWANCE);
  const window = new BrowserWindow({
    width: SIZE.width,
    height,
    x: Math.round(area.x + (area.width - SIZE.width) / 2),
    y: Math.round(area.y + (area.height - height - TITLE_BAR_ALLOWANCE) / 2),
    useContentSize: true,
    title: 'Quota Deck Settings',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.ico'),
    show: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#10151e' : '#e9eef5',
    webPreferences: { preload: path.join(RENDERER, 'settings-preload.js'), sandbox: true, contextIsolation: true },
  });
  // The same level as the widget, so the window in use is the one in front.
  if (alwaysOnTop) window.setAlwaysOnTop(true, ON_TOP_LEVEL);
  window.once('ready-to-show', () => window.show());
  window.on('closed', onClosed);
  window.loadFile(path.join(RENDERER, 'settings.html'));
  return window;
}

module.exports = { openSettingsWindow };
