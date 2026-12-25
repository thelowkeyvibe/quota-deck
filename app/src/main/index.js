'use strict';

const os = require('node:os');
const path = require('node:path');
const { app, clipboard, Menu, nativeTheme, powerMonitor, screen } = require('electron');
const { AGENTS } = require('../core/agents');
const { DEFAULTS, PAGE_KEYS, SCALES, pick } = require('../core/settings');
const { buildViewModel } = require('../core/view-model');
const { createAntigravityProvider, buildCommand } = require('../providers/antigravity');
const { createClaudeProvider } = require('../providers/claude');
const { createCodexProvider } = require('../providers/codex');
const { answerFrom, listenFrom } = require('./ipc');
const { buildMenuTemplate, groupItems } = require('./menu');
const { createQuotaService } = require('./quota-service');
const { createStartup } = require('./startup');
const { createSettingsState } = require('./settings-state');
const { openSettingsWindow } = require('./settings-window');
const { createTray } = require('./tray');
const { createWidgetWindow, ON_TOP_LEVEL } = require('./widget-window');
const { createWindowLog } = require('./window-log');

const MINUTE_MS = 60_000;
const TRAY_KEYS = ['layout', 'locked', 'scale', 'visible', 'antigravityGroup'];

// Test hooks. Packaged builds ignore them.
const testProfile = app.isPackaged ? undefined : process.env.QUOTA_DECK_PROFILE;
const testFixture = app.isPackaged ? undefined : process.env.QUOTA_DECK_FIXTURE;
if (testProfile) app.setPath('userData', testProfile);

app.disableHardwareAcceleration(); // A small static panel does not need a GPU process.

const logError = (error) => console.error('[quota-deck]', error);

function createProviders(antigravityFile) {
  if (testFixture) return require(path.resolve(testFixture)).createProviders();
  return {
    codex: createCodexProvider(),
    claude: createClaudeProvider({ cwd: app.getPath('userData') }),
    antigravity: createAntigravityProvider({ file: antigravityFile }),
  };
}

function createStartupSwitch() {
  const fake = testFixture ? require(path.resolve(testFixture)).createLoginItems() : null;
  return fake ? createStartup({ app: fake, isBlocked: async () => false }) : createStartup({ app, onError: logError });
}

/** Everything the tray, the right-click menu and the widget buttons can do. */
function createActions({ state, quotas, getWidget, render, antigravityFile }) {
  let settingsWindow = null;

  const showSettings = () => {
    settingsWindow = openSettingsWindow({
      near: getWidget().window.getBounds(),
      alwaysOnTop: state.saved.alwaysOnTop,
      onClosed: () => {
        settingsWindow = null;
        state.clearPreview();
        // Undoing a theme preview while Windows is still destroying the window crashes Electron.
        setImmediate(() => {
          if (getWidget().window.isDestroyed()) return;
          getWidget().applySize();
          getWidget().keepOnTop();
          render();
        });
      },
    });
  };

  /** Saves a change from outside the Settings window and updates its unsaved draft. */
  const changeOutside = (patch, keys) => {
    state.saveOutside(patch, keys);
    settingsWindow?.webContents.send('settings:changed', pick(state.saved, PAGE_KEYS.filter((key) => key in patch)));
  };

  return {
    getSettingsWindow: () => settingsWindow,
    openSettings: () => (settingsWindow ? settingsWindow.focus() : showSettings()),
    change(patch) {
      changeOutside(patch, TRAY_KEYS);
      getWidget().applySize();
      getWidget().keepOnTop();
      render();
    },
    restoreMouse() {
      changeOutside({ clickThrough: false }, ['clickThrough']);
      getWidget().applyBehavior();
      getWidget().keepOnTop();
      render();
    },
    showWidget: () => getWidget().reveal('show-widget'),
    copyAntigravityCommand: () => clipboard.writeText(buildCommand(antigravityFile)),
    refresh: () => quotas.refresh(),
    refreshCodex: () => quotas.refresh(['codex']),
    resetPosition: () => getWidget().resetPosition(),
    quit: () => app.quit(),
  };
}

function connectWidget({ widget, actions, render, menus }) {
  const popUp = (template) => Menu.buildFromTemplate(template).popup({ window: widget.window });
  const buttons = {
    refresh: actions.refresh,
    'refresh-codex': actions.refreshCodex,
    settings: actions.openSettings,
    compact: () => actions.change({ layout: 'compact' }),
    standard: () => actions.change({ layout: 'standard' }),
    menu: () => popUp(menus.main()),
    group: () => popUp(menus.groups()),
  };
  listenFrom(() => widget.window, {
    'widget:ready': render,
    'widget:action': (name) => { if (Object.hasOwn(buttons, name)) buttons[name](); },
    'widget:drag-start': widget.startDrag,
    'widget:drag-move': (bypassSnap) => widget.moveDrag(bypassSnap === true),
    'widget:drag-end': widget.endDrag,
  });
}

function connectSettings({ state, widget, actions, render, trayAvailable, startup }) {
  /** Touches the Windows startup entry only when the switch was moved, and says if that failed. */
  const applyStartup = async (wanted) => (typeof wanted === 'boolean' ? startup.set(wanted) : null);

  listenFrom(actions.getSettingsWindow, {
    'settings:preview': (draft) => {
      state.setPreview(draft);
      widget.applySize();
      render();
    },
    'settings:cancel': () => actions.getSettingsWindow().close(),
  });
  answerFrom(actions.getSettingsWindow, {
    'settings:load': async () => ({
      agents: AGENTS,
      scales: SCALES,
      settings: pick(state.saved, PAGE_KEYS),
      defaults: pick(DEFAULTS, PAGE_KEYS),
      startup: await startup.read(),
      trayAvailable,
    }),
    'settings:read-startup': () => startup.read(),
    'settings:apply': async ({ draft, startWithWindows } = {}) => {
      state.save(draft, PAGE_KEYS);
      if (!trayAvailable) state.save({ clickThrough: false }, ['clickThrough']);
      state.clearPreview();
      widget.applySize();
      widget.applyBehavior();
      render();
      const result = await applyStartup(startWithWindows);
      if (result?.failed) return result; // Settings stays open and shows the reason.
      actions.getSettingsWindow()?.close();
      return result;
    },
  });
}

function followSystem({ widget, quotas }) {
  ['display-removed', 'display-added', 'display-metrics-changed'].forEach(
    (event) => screen.on(event, () => {
      widget.restorePlacement();
      widget.keepOnTop();
    }),
  );
  ['resume', 'unlock-screen'].forEach((event) => powerMonitor.on(event, () => {
    widget.checkVisible(event);
    quotas.refreshAutomatically();
  }));
  app.on('second-instance', () => widget.reveal('run-again'));
  app.on('before-quit', () => {
    widget.stop();
    quotas.stop();
  });
  widget.window.on('closed', () => app.quit());
}

function startApp() {
  Menu.setApplicationMenu(null);
  const antigravityFile = path.join(testProfile ?? path.join(os.homedir(), '.quota-deck'), 'antigravity.json');
  const state = createSettingsState({ file: path.join(app.getPath('userData'), 'settings.json'), onError: logError });
  let widget = null;

  const quotas = createQuotaService({
    providers: createProviders(antigravityFile),
    cacheFile: path.join(app.getPath('userData'), 'quota-cache.json'),
    watchedFile: antigravityFile,
    onChange: () => render(),
    onError: logError,
  });

  function render() {
    if (!widget || widget.window.isDestroyed()) return;
    nativeTheme.themeSource = state.shown.theme;
    const view = buildViewModel({ settings: state.shown, snapshots: quotas.snapshots(), now: Date.now() });
    widget.window.webContents.send('widget:view', view);
  }

  const actions = createActions({ state, quotas, getWidget: () => widget, render, antigravityFile });
  const antigravityGroups = () => quotas.snapshots().antigravity.data?.groups ?? [];
  const isRefreshing = () => state.saved.visible.some((id) => quotas.snapshots()[id].refreshing);
  const menus = {
    main: () => buildMenuTemplate({ settings: state.saved, groups: antigravityGroups(), refreshing: isRefreshing(), actions }),
    groups: () => groupItems({ settings: state.saved, groups: antigravityGroups(), actions }),
  };

  const tray = createTray({ getTemplate: menus.main, onError: logError });
  if (!tray) state.save({ clickThrough: false }, ['clickThrough']);
  nativeTheme.themeSource = state.saved.theme;
  widget = createWidgetWindow({
    getSettings: () => state.saved,
    getShown: () => state.shown,
    previousScale: state.previousScale,
    onMoved: (placement) => state.save(placement, ['position', 'snapEdges']),
    onRaised: (onTop) => {
      const settingsWindow = actions.getSettingsWindow();
      if (!settingsWindow?.isVisible() || settingsWindow.isMinimized()) return;
      settingsWindow.setAlwaysOnTop(true, ON_TOP_LEVEL);
      if (!onTop) settingsWindow.setAlwaysOnTop(false);
    },
    log: createWindowLog({ file: path.join(app.getPath('userData'), 'window-log.json'), onError: logError }),
  });

  connectWidget({ widget, actions, render, menus });
  connectSettings({ state, widget, actions, render, trayAvailable: tray !== null, startup: createStartupSwitch() });
  followSystem({ widget, quotas });
  setInterval(render, MINUTE_MS);
  quotas.start();
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(startApp).catch((error) => {
    logError(error);
    app.exit(1);
  });
} else {
  app.quit();
}
