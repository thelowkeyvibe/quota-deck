'use strict';

const os = require('node:os');
const path = require('node:path');
const { app, clipboard, ipcMain, Menu, nativeTheme, powerMonitor, screen } = require('electron');
const { AGENTS } = require('../core/agents');
const { DEFAULTS, PAGE_KEYS, pick } = require('../core/settings');
const { buildViewModel } = require('../core/view-model');
const { createAntigravityProvider, buildCommand } = require('../providers/antigravity');
const { createClaudeProvider } = require('../providers/claude');
const { createCodexProvider } = require('../providers/codex');
const { listenFrom } = require('./ipc');
const { buildMenuTemplate, groupItems } = require('./menu');
const { createQuotaService } = require('./quota-service');
const { createSettingsState } = require('./settings-state');
const { openSettingsWindow } = require('./settings-window');
const { createTray } = require('./tray');
const { createWidgetWindow } = require('./widget-window');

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
        render();
      },
    });
  };

  return {
    getSettingsWindow: () => settingsWindow,
    openSettings: () => (settingsWindow ? settingsWindow.focus() : showSettings()),
    change(patch) {
      state.save(patch, TRAY_KEYS);
      getWidget().applySize();
      render();
    },
    restoreMouse() {
      state.save({ clickThrough: false }, ['clickThrough']);
      getWidget().applyBehavior();
      settingsWindow?.webContents.send('settings:click-through-restored');
      render();
    },
    copyAntigravityCommand: () => clipboard.writeText(buildCommand(antigravityFile)),
    refresh: () => quotas.refresh(),
    resetPosition: () => getWidget().resetPosition(),
    quit: () => app.quit(),
  };
}

function connectWidget({ widget, actions, render, menus }) {
  const popUp = (template) => Menu.buildFromTemplate(template).popup({ window: widget.window });
  const buttons = {
    refresh: actions.refresh,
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

function connectSettings({ state, widget, actions, render, trayAvailable }) {
  listenFrom(actions.getSettingsWindow, {
    'settings:preview': (draft) => {
      state.setPreview(draft);
      render();
    },
    'settings:apply': (draft) => {
      state.save(draft, PAGE_KEYS);
      if (!trayAvailable) state.save({ clickThrough: false }, ['clickThrough']);
      widget.applyBehavior();
      actions.getSettingsWindow().close();
    },
    'settings:cancel': () => actions.getSettingsWindow().close(),
  });
  ipcMain.handle('settings:load', () => ({
    agents: AGENTS,
    settings: pick(state.saved, PAGE_KEYS),
    defaults: pick(DEFAULTS, PAGE_KEYS),
    trayAvailable,
  }));
}

function followSystem({ widget, quotas }) {
  ['display-removed', 'display-added', 'display-metrics-changed'].forEach(
    (event) => screen.on(event, () => widget.restorePlacement()),
  );
  ['resume', 'unlock-screen'].forEach((event) => powerMonitor.on(event, () => quotas.refreshAutomatically()));
  app.on('second-instance', () => widget.window.showInactive());
  app.on('before-quit', () => quotas.stop());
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
    onMoved: (placement) => state.save(placement, ['position', 'snapEdges']),
  });

  connectWidget({ widget, actions, render, menus });
  connectSettings({ state, widget, actions, render, trayAvailable: tray !== null });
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
