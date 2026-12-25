'use strict';

const path = require('node:path');
const { BrowserWindow, screen } = require('electron');
const { snapRect, resizeRect, placeRect, cornerOf, overlaps, displayAt, centerOf } = require('../core/snap');
const { widgetSize } = require('../core/view-model');
const { findProblem, createLimit, isBlank } = require('../core/window-health');

const RENDERER = path.join(__dirname, '..', 'renderer');
const DEFAULT_MARGIN = 24;
const NO_EDGES = Object.freeze({ x: null, y: null });
const RECOVERY_PAUSE_MS = 1000;
const RECOVERY_LIMIT = Object.freeze({ times: 3, withinMs: 10_000 });
const CAPTURE_TIMEOUT_MS = 1000;
const WM_SHOWWINDOW = 0x0018;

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
function createWidgetWindow({ getSettings, getShown, previousScale, onMoved, onRaised, log }) {
  const initial = initialPlacement(getSettings(), previousScale);
  let base = initial.bounds;
  let shown = base;
  let corner = cornerOf(base, areaOf(base)); // Kept while the size changes, so toggling never drifts.
  let drag = null;
  let recoveredAt = 0;
  let rendererGone = false;
  let unresponsive = false;
  let stopped = false;
  let checking = false;
  let showAfterLoad = false;
  const mayReveal = createLimit(RECOVERY_LIMIT);
  const mayReload = createLimit(RECOVERY_LIMIT);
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
    if (window.isMinimized()) return; // Windows then reports where the minimized window is parked.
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
    onRaised(true);
  };

  const applyBehavior = () => {
    const { alwaysOnTop, clickThrough } = getSettings();
    window.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? ON_TOP_LEVEL : 'normal');
    window.setMinimizable(!alwaysOnTop); // There is no taskbar button to bring it back with.
    window.setIgnoreMouseEvents(clickThrough);
    if (alwaysOnTop) onRaised(true);
  };

  const restorePlacement = () => place(savedPlacement(getSettings()));
  const resetPosition = () => place(defaultPlacement(widgetSize(getSettings())));

  const readState = () => {
    const bounds = window.getBounds();
    const { alwaysOnTop, clickThrough } = getSettings();
    return {
      visible: window.isVisible(), minimized: window.isMinimized(), onTop: window.isAlwaysOnTop(), wantsOnTop: alwaysOnTop,
      onScreen: screen.getAllDisplays().some((display) => overlaps(shown, display.workArea)),
      opacity: window.getOpacity(), clickThrough, rendererGone, unresponsive, bounds,
    };
  };

  /** Records the state as it is, before anything repairs it. */
  const note = (event, options) => {
    const state = readState();
    const problem = findProblem(state);
    log.add({ event, problem, ...state }, options);
    return problem;
  };

  /** Loads the page again. A visible window would take the keyboard focus, so it is hidden meanwhile. */
  const reload = (showAfter = showAfterLoad || (window.isVisible() && !window.isMinimized())) => {
    drag = null;
    showAfterLoad = showAfter;
    if (showAfter) window.hide();
    window.webContents.reload();
  };

  /** Raises the widget once without turning on Always on top. */
  const raiseOnce = () => {
    window.setAlwaysOnTop(true, ON_TOP_LEVEL);
    window.setAlwaysOnTop(false);
    onRaised(false);
  };

  /** Repairs only what is wrong. Never focuses the widget or changes a valid position. */
  const repair = (problem) => {
    if (problem === 'renderer-gone') reload(true);
    if (problem === 'unresponsive') window.webContents.forcefullyCrashRenderer(); // Its exit reloads the page.
    if (!showAfterLoad && (window.isMinimized() || !window.isVisible())) window.showInactive();
    if (!readState().onScreen) restorePlacement();
    window.webContents.invalidate();
  };

  /** A window can look healthy to Windows while its page draws nothing. */
  const reloadIfBlank = async () => {
    const timeout = new Promise((resolve) => { setTimeout(resolve, CAPTURE_TIMEOUT_MS, null); });
    const image = await Promise.race([window.webContents.capturePage().catch(() => null), timeout]);
    if (stopped || window.isDestroyed() || !image || image.isEmpty() || !isBlank(image.toBitmap())) return;
    note('blank-page', { save: true });
    reload();
  };

  /** Brings the widget back because someone asked for it. */
  const reveal = (event) => {
    if (stopped || window.isDestroyed()) return;
    const problem = note(event, { save: true });
    repair(problem);
    if (getSettings().alwaysOnTop) keepOnTop();
    else raiseOnce();
    if (problem !== 'renderer-gone' && problem !== 'unresponsive') reloadIfBlank();
  };

  /** After waking or unlocking. With Always on top off, Windows decides what is visible. */
  const checkVisible = (event) => {
    if (stopped || window.isDestroyed()) return;
    const problem = note(event);
    if (!getSettings().alwaysOnTop) return;
    repair(problem);
    keepOnTop();
  };

  const stop = () => { stopped = true; };

  /** One disappearance can be reported twice, so it is handled once, after Windows is done with it. */
  const onDisappeared = (event) => {
    if (stopped || checking || showAfterLoad) return;
    checking = true;
    setImmediate(() => {
      checking = false;
      if (stopped || window.isDestroyed()) return;
      if (window.isVisible() && !window.isMinimized()) return;
      note(event, { save: true });
      if (!getSettings().alwaysOnTop || !mayReveal()) return;
      window.showInactive();
      keepOnTop();
    });
  };

  ['minimize', 'hide'].forEach((event) => window.on(event, () => onDisappeared(event)));
  // Electron sends no hide event when another program hides the window.
  window.hookWindowMessage(WM_SHOWWINDOW, (shows) => { if (shows.readUInt32LE(0) === 0) onDisappeared('hide'); });
  ['show', 'restore'].forEach((event) => window.on(event, () => note(event)));
  window.on('unresponsive', () => {
    unresponsive = true;
    note('unresponsive', { save: true });
  });
  window.on('responsive', () => { unresponsive = false; });
  window.webContents.on('did-finish-load', () => {
    rendererGone = false;
    unresponsive = false;
    if (!showAfterLoad) return;
    showAfterLoad = false;
    window.showInactive();
    keepOnTop();
  });
  window.webContents.on('render-process-gone', (_event, { reason }) => {
    if (stopped) return;
    rendererGone = true;
    note(`renderer-gone: ${reason}`, { save: true });
    if (mayReload()) setImmediate(() => { if (!stopped && !window.isDestroyed()) reload(); });
  });
  window.on('close', stop);
  window.on('always-on-top-changed', (_event, onTop) => {
    if (!onTop && getSettings().alwaysOnTop && !stopped) note('lost-on-top', { save: true });
    // The pause stops an endless contest with another program that keeps removing the flag.
    if (onTop || !getSettings().alwaysOnTop || Date.now() - recoveredAt < RECOVERY_PAUSE_MS) return;
    recoveredAt = Date.now();
    setImmediate(keepOnTop);
  });
  window.once('ready-to-show', () => window.showInactive());
  window.loadFile(path.join(RENDERER, 'widget.html'));
  applyBehavior();
  if (previousScale) save(initial.snapEdges);
  return {
    window, applySize, applyBehavior, keepOnTop, reveal, checkVisible, stop,
    startDrag, moveDrag, endDrag, restorePlacement, resetPosition,
  };
}

module.exports = { createWidgetWindow, areaOf, ON_TOP_LEVEL };
