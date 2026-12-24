'use strict';

const path = require('node:path');
const { BrowserWindow, screen } = require('electron');
const { snapRect, resizeRect, placeRect, cornerOf, overlaps, displayAt, centerOf } = require('../core/snap');
const { widgetSize } = require('../core/view-model');

const RENDERER = path.join(__dirname, '..', 'renderer');
const DEFAULT_MARGIN = 24;
const NO_EDGES = Object.freeze({ x: null, y: null });
const RECOVERY_PAUSE_MS = 1000;

/**
 * Electron's default level places the window directly behind the taskbar. The taskbar stops being
 * topmost while an app is full screen, and a window placed behind it then loses topmost for good.
 * This level does not depend on the taskbar.
 */
const ON_TOP_LEVEL = 'pop-up-menu';

const sameSize = (a, b) => a.width === b.width && a.height === b.height;
const areaOf = (rect) => displayAt(centerOf(rect), screen.getAllDisplays()).workArea;

function defaultPlacement(size) {
  const area = screen.getPrimaryDisplay().workArea;
  const x = area.x + area.width - size.width - DEFAULT_MARGIN;
  return { bounds: placeRect({ ...size, x, y: area.y + DEFAULT_MARGIN }, area), snapEdges: NO_EDGES };
}

/** Restores the saved position, or moves the widget to the primary monitor if its own is gone. */
function savedPlacement(settings) {
  const size = widgetSize(settings);
  if (!settings.position) return defaultPlacement(size);
  const saved = { ...size, ...settings.position };
  const home = screen.getAllDisplays().some((display) => overlaps(saved, display.workArea));
  if (!home) return { bounds: placeRect(saved, screen.getPrimaryDisplay().workArea), snapEdges: NO_EDGES };
  const area = areaOf(saved);
  const snapped = settings.snapEdges.x || settings.snapEdges.y;
  return { bounds: snapped ? placeRect(saved, area, settings.snapEdges) : saved, snapEdges: settings.snapEdges };
}

/** A saved scale that is no longer offered changes the size, so the nearest corner is kept. */
function initialPlacement(settings, previousScale) {
  if (!previousScale) return savedPlacement(settings);
  const { bounds, snapEdges } = savedPlacement({ ...settings, scale: previousScale });
  return { bounds: resizeRect(bounds, widgetSize(settings), areaOf(bounds), snapEdges), snapEdges };
}

/**
 * Owns the widget window: size, position, dragging and snapping. `onMoved` saves the position.
 * `base` is the saved rectangle. `shown` differs from it only while Settings previews a scale.
 */
function createWidgetWindow({ getSettings, getShown, previousScale, onMoved, onRaised }) {
  const initial = initialPlacement(getSettings(), previousScale);
  let base = initial.bounds;
  let shown = base;
  let corner = cornerOf(base, areaOf(base)); // Kept while the size changes, so toggling never drifts.
  let drag = null;
  let recoveredAt = 0;
  const window = new BrowserWindow({
    ...base,
    title: 'Quota Deck',
    type: 'toolbar',
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    webPreferences: { preload: path.join(RENDERER, 'widget-preload.js'), sandbox: true, contextIsolation: true },
  });
  window.setBounds(base); // At 125% or 150% display scale the constructor rounds the size up.

  const resized = (rect, size) => resizeRect(rect, size, areaOf(rect), getSettings().snapEdges, corner);
  const save = (snapEdges) => onMoved({ position: { x: base.x, y: base.y }, snapEdges });

  const show = () => {
    const size = widgetSize(getShown());
    const next = sameSize(base, size) ? base : resized(base, size);
    if (sameSize(next, shown) && next.x === shown.x && next.y === shown.y) return;
    shown = next;
    window.setBounds(shown);
  };

  /** Takes over a move made by Windows. One DIP is only rounding at fractional display scales. */
  const adoptMove = () => {
    const { x, y } = window.getBounds();
    if (Math.abs(x - shown.x) <= 1 && Math.abs(y - shown.y) <= 1) return;
    shown = { ...shown, x, y };
    corner = cornerOf(shown, areaOf(shown));
    base = sameSize(base, shown) ? shown : resized(shown, { width: base.width, height: base.height });
  };

  const place = ({ bounds, snapEdges }) => {
    if (bounds.x !== base.x || bounds.y !== base.y) corner = cornerOf(bounds, areaOf(bounds));
    base = bounds;
    save(snapEdges);
    const size = widgetSize(getShown());
    shown = sameSize(base, size) ? base : resized(base, size);
    window.setBounds(shown);
  };

  /** Fits the window to the saved settings, or to a scale being previewed without saving it. */
  const applySize = () => {
    adoptMove();
    const size = widgetSize(getSettings());
    if (!sameSize(base, size)) {
      base = resized(base, size);
      save(getSettings().snapEdges);
    }
    show();
  };

  const startDrag = () => {
    adoptMove();
    const { locked, snapEdges } = getSettings();
    drag = locked ? null : { cursor: screen.getCursorScreenPoint(), from: shown, edges: snapEdges };
  };

  const moveDrag = (bypassSnap) => {
    if (!drag) return;
    const settings = getSettings();
    const cursor = screen.getCursorScreenPoint();
    const free = {
      ...drag.from,
      x: drag.from.x + cursor.x - drag.cursor.x,
      y: drag.from.y + cursor.y - drag.cursor.y,
    };
    const area = displayAt(cursor, screen.getAllDisplays()).workArea;
    const target = settings.snap && !bypassSnap ? snapRect(free, area, drag.edges) : { ...free, edges: NO_EDGES };
    drag = { ...drag, edges: target.edges, moved: true };
    shown = { ...free, x: Math.round(target.x), y: Math.round(target.y) };
    window.setBounds(shown);
  };

  const endDrag = () => {
    if (drag?.moved) {
      const size = widgetSize(getSettings());
      const area = areaOf(shown);
      corner = cornerOf(shown, area);
      base = sameSize(shown, size) ? shown : resizeRect(shown, size, area, drag.edges, corner);
      save(drag.edges);
    }
    drag = null;
  };

  /** Puts the widget back above other windows without focusing it. Does nothing when turned off. */
  const keepOnTop = () => {
    if (window.isDestroyed() || !getSettings().alwaysOnTop) return;
    window.setAlwaysOnTop(true, ON_TOP_LEVEL);
    onRaised();
  };

  const applyBehavior = () => {
    const { alwaysOnTop, clickThrough } = getSettings();
    window.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? ON_TOP_LEVEL : 'normal');
    window.setIgnoreMouseEvents(clickThrough);
    if (alwaysOnTop) onRaised();
  };

  const restorePlacement = () => place(savedPlacement(getSettings()));
  const resetPosition = () => place(defaultPlacement(widgetSize(getSettings())));

  window.on('always-on-top-changed', (_event, onTop) => {
    // The pause stops an endless contest with another program that keeps removing the flag.
    if (onTop || !getSettings().alwaysOnTop || Date.now() - recoveredAt < RECOVERY_PAUSE_MS) return;
    recoveredAt = Date.now();
    setImmediate(keepOnTop);
  });
  window.once('ready-to-show', () => window.showInactive());
  window.loadFile(path.join(RENDERER, 'widget.html'));
  applyBehavior();
  if (previousScale) save(initial.snapEdges);
  return { window, applySize, applyBehavior, keepOnTop, startDrag, moveDrag, endDrag, restorePlacement, resetPosition };
}

module.exports = { createWidgetWindow, areaOf, ON_TOP_LEVEL };
