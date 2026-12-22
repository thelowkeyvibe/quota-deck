'use strict';

const path = require('node:path');
const { BrowserWindow, screen } = require('electron');
const { snapRect, resizeRect, placeRect, overlaps } = require('../core/snap');
const { widgetSize } = require('../core/view-model');

const RENDERER = path.join(__dirname, '..', 'renderer');
const DEFAULT_MARGIN = 24;
const NO_EDGES = Object.freeze({ x: null, y: null });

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
  const area = screen.getDisplayMatching(saved).workArea;
  const snapped = settings.snapEdges.x || settings.snapEdges.y;
  return { bounds: snapped ? placeRect(saved, area, settings.snapEdges) : saved, snapEdges: settings.snapEdges };
}

/** Owns the widget window: size, position, dragging and snapping. `onMoved` saves the position. */
function createWidgetWindow({ getSettings, onMoved }) {
  const initial = savedPlacement(getSettings()).bounds;
  const window = new BrowserWindow({
    ...initial,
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
  let drag = null;
  let size = { width: initial.width, height: initial.height };
  window.setBounds(initial); // At 125% or 150% display scale the constructor rounds the size up.

  /** Windows rounds sizes at fractional display scales, so the intended size is kept here. */
  const currentBounds = () => {
    const { x, y } = window.getBounds();
    return { ...size, x, y };
  };

  const place = ({ bounds, snapEdges }) => {
    size = { width: bounds.width, height: bounds.height };
    window.setBounds(bounds);
    onMoved({ position: { x: bounds.x, y: bounds.y }, snapEdges });
  };

  const applySize = () => {
    const settings = getSettings();
    const current = currentBounds();
    const next = widgetSize(settings);
    if (current.width === next.width && current.height === next.height) return;
    const area = screen.getDisplayMatching(current).workArea;
    place({ bounds: resizeRect(current, next, area, settings.snapEdges), snapEdges: settings.snapEdges });
  };

  const startDrag = () => {
    const { locked, snapEdges } = getSettings();
    drag = locked ? null : { cursor: screen.getCursorScreenPoint(), from: currentBounds(), edges: snapEdges };
  };

  const moveDrag = (bypassSnap) => {
    if (!drag) return;
    const settings = getSettings();
    const cursor = screen.getCursorScreenPoint();
    const free = {
      ...size,
      x: drag.from.x + cursor.x - drag.cursor.x,
      y: drag.from.y + cursor.y - drag.cursor.y,
    };
    const area = screen.getDisplayNearestPoint(cursor).workArea;
    const target = settings.snap && !bypassSnap ? snapRect(free, area, drag.edges) : { ...free, edges: NO_EDGES };
    drag = { ...drag, edges: target.edges, moved: true };
    window.setBounds({ ...free, x: Math.round(target.x), y: Math.round(target.y) });
  };

  const endDrag = () => {
    if (drag?.moved) {
      const { x, y } = window.getBounds();
      onMoved({ position: { x, y }, snapEdges: drag.edges });
    }
    drag = null;
  };

  const applyBehavior = () => {
    const { alwaysOnTop, clickThrough } = getSettings();
    window.setAlwaysOnTop(alwaysOnTop);
    window.setIgnoreMouseEvents(clickThrough);
  };

  const restorePlacement = () => place(savedPlacement(getSettings()));
  const resetPosition = () => place(defaultPlacement(widgetSize(getSettings())));

  window.once('ready-to-show', () => window.showInactive());
  window.loadFile(path.join(RENDERER, 'widget.html'));
  applyBehavior();
  return { window, applySize, applyBehavior, startDrag, moveDrag, endDrag, restorePlacement, resetPosition };
}

module.exports = { createWidgetWindow };
