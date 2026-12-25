'use strict';

// Drives the real app with design sample data.
// Usage: node test/e2e.js [screenshot folder] [display scale, such as 1.5]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const shots = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'quota-deck-shots'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-deck-e2e-'));
const displayScale = process.argv[3] ?? '1';
fs.mkdirSync(shots, { recursive: true });

const saved = () => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`), omitBackground: true });

/** Closing the window can interrupt the key press or click that caused it. */
const closes = (page, act) => Promise.all([page.waitForEvent('close'), act().catch(() => {})]);

/** Lets the app handle one pointer event before the test moves its fake pointer again. */
const DRAG_STEP_MS = 25;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function until(check, label) {
  for (let i = 0; i < 60; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  throw new Error(`Timed out: ${label} (last size ${lastSize})`);
}

async function launch() {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [ROOT, `--force-device-scale-factor=${displayScale}`],
    colorScheme: null, // Playwright forces light otherwise.
    env: { ...process.env, QUOTA_DECK_PROFILE: profile, QUOTA_DECK_FIXTURE: path.join(__dirname, 'fixture.js') },
  });
  app.context().setDefaultTimeout(5000);
  app.process().once('exit', (code) => console.log(`app exited with code ${code}`));
  const widget = await app.firstWindow();
  await widget.waitForSelector('.row');
  // The real pointer is never moved: the app is told where it is, and menus are captured.
  // The widget also ignores it, because a window passing under it would end a simulated drag.
  await app.evaluate(({ screen, Menu, BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    window.setIgnoreMouseEvents(true);
    window.setIgnoreMouseEvents = (ignored) => { globalThis.clickThrough = ignored; };
    globalThis.pointer = { x: 0, y: 0 };
    screen.getCursorScreenPoint = () => globalThis.pointer;
    Menu.prototype.popup = function popup() { globalThis.menu = this; };
  });
  const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Quota Deck').getBounds());
  const menu = async (...labels) => {
    await widget.evaluate(() => window.quotaDeck.action('menu'));
    await until(() => app.evaluate(() => Boolean(globalThis.menu)), 'menu');
    await app.evaluate((_electron, names) => {
      const item = names.reduce((level, name) => (level.submenu ?? level).items.find((entry) => entry.label === name), globalThis.menu);
      globalThis.menu = null;
      item.click();
    }, labels);
  };
  const settings = async () => {
    const [page] = await Promise.all([app.waitForEvent('window', { timeout: 5000 }), widget.click('#settings')]);
    await page.waitForSelector('form:not([inert])');
    return page;
  };
  return { app, widget, bounds, menu, settings };
}

// Windows rounds to whole pixels, on both sides, which can add up to two DIP at 125% and 150% display scale.
const tolerance = Number.isInteger(Number(displayScale)) ? 0 : 2;
const near = (a, b) => Math.abs(a - b) <= tolerance;
let lastSize = '';
const sizeIs = async (bounds, width, height) => {
  const box = await bounds();
  lastSize = `${box.width}x${box.height}`;
  return near(box.width, width) && near(box.height, height);
};
const assertBox = (actual, expected) => Object.keys(expected).forEach(
  (key) => assert.ok(near(actual[key], expected[key]), `${key}: ${actual[key]} is not ${expected[key]}`),
);

async function checkWidget({ app, widget, bounds, menu }) {
  assert.ok(await sizeIs(bounds, 634, 336));
  assert.equal(await widget.locator('.message').textContent(), 'Select group');
  await menu('Antigravity', 'Gemini Pro');
  await until(async () => (await widget.locator('.figure').allTextContents()).join() === '78%,54%,18%,62%,91%,36%', 'six figures');
  await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; });
  await widget.mouse.move(100, 20); // Hovering makes the panel opaque, like the design.
  await new Promise((resolve) => { setTimeout(resolve, 250); });
  await shot(widget, 'standard-dark');

  await widget.locator('#refresh').focus();
  const order = [];
  for (let i = 0; i < 3; i += 1) {
    order.push(await widget.evaluate(() => document.activeElement.id));
    await widget.keyboard.press('Tab');
  }
  assert.deepEqual(order, ['refresh', 'compact', 'settings']);

  await widget.locator('#compact').focus();
  await widget.keyboard.press('Enter');
  await until(() => sizeIs(bounds, 290, 197), 'compact size');
  await shot(widget, 'compact-dark');
  await widget.locator('#header').dblclick();
  await until(() => sizeIs(bounds, 634, 336), 'double-click restores Standard');
}

async function checkMenu({ bounds, menu }) {
  await menu('Scale', '150%');
  await until(() => sizeIs(bounds, 951, 504), 'scale 150%');
  await menu('Scale', '100%');
  await menu('Visible agents', 'Codex');
  await until(() => sizeIs(bounds, 634, 260), 'hidden agent');
  await menu('Visible agents', 'Codex');
  await until(() => sizeIs(bounds, 634, 336), 'agent shown again');
}

async function checkDragging({ app, widget, bounds, menu }) {
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  const move = async (dx, dy, shift = false) => {
    const before = await bounds();
    const setPointer = (x, y) => app.evaluate((_e, point) => { globalThis.pointer = point; }, { x, y });
    await setPointer(before.x + 100, before.y + 20);
    await widget.mouse.move(100, 20);
    await widget.mouse.down();
    await pause(DRAG_STEP_MS);
    if (shift) await widget.keyboard.down('Shift');
    await setPointer(before.x + 100 + dx, before.y + 20 + dy);
    await widget.mouse.move(110, 26);
    await pause(DRAG_STEP_MS);
    await widget.mouse.up();
    if (shift) await widget.keyboard.up('Shift');
    await new Promise((resolve) => { setTimeout(resolve, 80); });
    return { before, after: await bounds() };
  };
  const goTo = async (x, y, shift) => {
    const { x: fromX, y: fromY } = await bounds();
    return (await move(x - fromX, y - fromY, shift)).after;
  };

  const right = area.x + area.width - 634;
  const bottom = area.y + area.height - 336;
  await goTo(area.x + 500, area.y + 300);
  assertBox(await goTo(right - 10, bottom - 9), { x: right, y: bottom, width: 634, height: 336 });
  assert.deepEqual(saved().snapEdges, { x: 'right', y: 'bottom' });

  await menu('Compact');
  await until(() => sizeIs(bounds, 290, 197), 'compact while snapped');
  assertBox(await bounds(), { x: right + 344, y: bottom + 139, width: 290, height: 197 });
  await menu('Standard');
  await until(() => sizeIs(bounds, 634, 336), 'standard while snapped');
  assertBox(await bounds(), { x: right, y: bottom, width: 634, height: 336 });

  await goTo(area.x + 500, area.y + 300);
  assertBox(await goTo(area.x + 8, area.y + 300, true), { x: area.x + 8 }); // Shift bypasses snapping.
  await menu('Lock position');
  const locked = await move(200, 50);
  assertBox(locked.after, locked.before);
  await menu('Lock position');
}

async function checkSettings({ app, widget, menu, settings }) {
  const alpha = () => widget.evaluate(() => document.getElementById('panel').style.getPropertyValue('--background-alpha'));
  let page = await settings();
  await page.locator('label:has([value="dark"])').click();
  await shot(page, 'settings-dark');
  await page.locator('#backgroundOpacity').focus();
  await page.keyboard.press('PageDown');
  await page.keyboard.press('ArrowLeft');
  await until(async () => await alpha() === '0.79', 'opacity preview');
  await page.locator('label:has([value="used"])').click();
  await until(async () => (await widget.locator('.figure').nth(2).textContent()) === '82%', 'used preview');
  assert.ok(await widget.locator('.figure').nth(2).evaluate((node) => node.classList.contains('low')));

  await page.locator('#swatch-codex').click();
  await page.locator('#picker-hex').fill('#12');
  assert.equal(await page.locator('#picker-hex').getAttribute('aria-invalid'), 'true');
  await page.locator('#picker-hex').fill('#00ff00');
  await until(async () => (await widget.locator('.agent-mark').first().evaluate((node) => node.style.background)) === 'rgb(0, 255, 0)', 'color preview');
  await shot(page, 'settings-picker');
  await page.keyboard.press('Enter');
  await closes(page, () => page.keyboard.press('Escape'));
  await until(async () => await alpha() === '0.85', 'Escape restores opacity');
  assert.equal(await widget.locator('.figure').nth(2).textContent(), '18%');
  assert.equal(await widget.locator('.agent-mark').first().evaluate((node) => node.style.background), 'rgb(83, 155, 255)');

  page = await settings();
  await page.locator('label:has([value="light"])').click();
  await page.locator('[name="clickThrough"]').click();
  await shot(page, 'settings-light');
  assert.equal(saved().clickThrough, false, 'click-through waits for Apply');
  await closes(page, () => page.locator('#apply').click());
  await until(() => saved().clickThrough && saved().theme === 'light', 'apply saves');
  assert.equal(await app.evaluate(() => globalThis.clickThrough), true);
  await menu('Restore mouse input');
  await until(() => !saved().clickThrough, 'tray restores the mouse');
  assert.equal(await app.evaluate(() => globalThis.clickThrough), false);
  await shot(widget, 'standard-light');
  assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'light');
}

const sameBox = (a, b) => ['x', 'y', 'width', 'height'].every((key) => near(a[key], b[key]));

/** Drags so the widget lands on `x`, `y`. Only the app's idea of the pointer moves. */
async function dragTo({ app, widget, bounds }, x, y) {
  const from = await bounds();
  const point = (px, py) => app.evaluate((_e, at) => { globalThis.pointer = at; }, { x: px, y: py });
  await point(from.x, from.y);
  await widget.mouse.move(30, 8);
  await widget.mouse.down();
  await pause(DRAG_STEP_MS);
  await point(from.x + 40, from.y + 40); // Leaves the current edge first.
  await widget.mouse.move(36, 12);
  await pause(DRAG_STEP_MS);
  await point(x, y);
  await widget.mouse.move(42, 16);
  await pause(DRAG_STEP_MS);
  await widget.mouse.up();
  await pause(60);
  return bounds();
}

async function checkCodexRefresh({ app, widget, bounds, menu }) {
  const calls = () => app.evaluate(() => globalThis.codexCalls);
  const hold = () => app.evaluate(() => { globalThis.codexReply = new Promise((resolve) => { globalThis.finishCodex = resolve; }); });
  const finish = (reply) => app.evaluate((_e, value) => { globalThis.codexReply = null; globalThis.finishCodex(value); }, reply);
  const button = widget.locator('[data-action="refresh-codex"]');
  const busy = () => button.getAttribute('aria-disabled');
  const failure = { status: 'unavailable', message: 'Timed out', hint: 'Check the connection, then refresh.', detail: 'Slow' };

  assert.deepEqual([await button.count(), await button.getAttribute('title'), await button.getAttribute('aria-label')], [1, 'Refresh Codex', 'Refresh Codex']);
  const before = await calls();
  await hold();
  await button.click();
  await until(async () => await busy() === 'true', 'progress is shown');
  for (let i = 0; i < 4; i += 1) await button.click({ force: true });
  assert.equal(await calls(), before + 1, 'repeated clicks send one request');
  await finish(failure);
  await until(async () => (await widget.locator('.figure').first().textContent()) === '78%*', 'old value is marked');
  assert.equal(await widget.locator('.scope').first().textContent(), 'Timed out · older value');
  await shot(widget, 'codex-older-value');

  await hold();
  await button.click(); // Works while the automatic retry is waiting.
  assert.equal(await calls(), before + 2);
  await finish({ status: 'signin', message: 'Sign in', hint: 'Sign in to Codex, then refresh.', detail: 'Signed out' });
  await until(async () => (await widget.locator('.message').first().textContent()) === 'Sign in', 'sign-in message');
  assert.equal(await widget.locator('.hint').first().textContent(), 'Sign in to Codex, then refresh.');
  await shot(widget, 'codex-sign-in');

  await menu('Compact');
  await until(() => sizeIs(bounds, 290, 197), 'compact with an error');
  await shot(widget, 'codex-compact-error');
  await hold();
  await button.click();
  await until(async () => (await widget.locator('.message').first().textContent()) === 'Checking…', 'compact progress');
  await finish({ ...failure });
  await until(async () => (await widget.locator('.message').first().textContent()) === 'Timed out', 'no account data returns after sign-out');
  await button.click();
  await until(async () => (await widget.locator('.figure').first().textContent()) === '78%', 'recovers in one press');
  assert.equal(await button.count(), 0, 'Compact hides the button when all is well');
  await menu('Standard');
  await until(() => sizeIs(bounds, 634, 336), 'standard again');
}

async function checkDoubleClick(session) {
  const { app, widget, bounds, menu } = session;
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  const toggle = async (layout) => {
    await widget.locator('#header').dblclick();
    await until(() => (layout === 'compact' ? sizeIs(bounds, 290, 197) : sizeIs(bounds, 634, 336)), `double-click to ${layout}`);
    assert.equal(saved().layout, layout);
    await pause(60);
    assert.equal(saved().layout, layout, 'switches once');
  };
  // Right of center when compact and left of it when standard, which used to make it drift.
  await menu('Compact');
  await dragTo(session, area.x + Math.round(area.width / 2) - 80, area.y + 300);
  const start = await bounds();
  for (let i = 0; i < 3; i += 1) {
    await toggle('standard');
    await toggle('compact');
    assert.ok(sameBox(await bounds(), start), 'returns to the same place');
  }
  await menu('Lock position');
  await toggle('standard');
  await toggle('compact');
  assert.ok(sameBox(await bounds(), start), 'a locked widget keeps its corner');
  await menu('Lock position');
  await toggle('standard');

  await widget.locator('[data-action="refresh-codex"]').dblclick();
  await widget.locator('.scope[data-action="group"]').dblclick();
  await app.evaluate(() => { globalThis.menu = null; });
  await widget.mouse.move(100, 20);
  await widget.mouse.down();
  await widget.mouse.move(112, 26);
  await widget.mouse.up();
  await widget.mouse.down({ clickCount: 2 }); // The second half of a double-click.
  await widget.mouse.up({ clickCount: 2 });
  await pause(150);
  assert.equal(saved().layout, 'standard', 'buttons and drags never switch the layout');
}

async function checkScales(session) {
  const { app, widget, bounds, menu } = session;
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  for (const rows of [3, 1]) {
    if (rows === 1) for (const name of ['Claude Code', 'Antigravity']) await menu('Visible agents', name);
    for (const layout of ['Standard', 'Compact']) {
      await menu(layout);
      for (const scale of [50, 100, 150]) {
        const label = `${layout} ${scale}% with ${rows} rows`;
        await menu('Scale', `${scale}%`);
        const [w, chrome, row] = layout === 'Standard' ? [634, 108, 76] : [290, 65, 44];
        const size = [Math.round((w * scale) / 100), Math.round(((chrome + row * rows) * scale) / 100)];
        await until(() => sizeIs(bounds, ...size), label);
        await until(() => widget.evaluate((zoom) => Number(document.body.style.zoom) === zoom, scale / 100), `${label} zoom`);
        const measure = () => widget.evaluate(() => {
          const box = document.getElementById('panel').getBoundingClientRect();
          return [box.width - window.innerWidth, box.height - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth];
        });
        let gap = [];
        // The page hears about its new size a moment after the window has it.
        await until(async () => { gap = await measure(); return gap.every((value) => Math.abs(value) <= 1 + tolerance); }, `${label} fills the window`)
          .catch((error) => { throw new Error(`${error.message}: ${gap}`); });
        for (const [right, bottom] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const x = right ? area.x + area.width - size[0] : area.x;
          const y = bottom ? area.y + area.height - size[1] : area.y;
          const box = await dragTo(session, x + (right ? -7 : 7), y + (bottom ? -7 : 7));
          assertBox(box, { x, y });
        }
        if (layout === 'Standard') {
          const before = await app.evaluate(() => globalThis.codexCalls);
          const at = await widget.locator('[data-action="refresh-codex"]').boundingBox();
          await widget.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
          await until(() => app.evaluate((_e, count) => globalThis.codexCalls === count + 1, before), `${label} button is where it looks`);
        }
        if (rows === 3) await shot(widget, `scale-${layout.toLowerCase()}-${scale}`);
      }
      await menu('Scale', '100%');
    }
  }
  for (const name of ['Claude Code', 'Antigravity']) await menu('Visible agents', name);
  await menu('Standard');
  await until(() => sizeIs(bounds, 634, 336), 'three rows again');
}

async function checkScalePreview(session) {
  const { app, bounds, menu, settings } = session;
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  const corner = [area.x + area.width - 634, area.y + area.height - 336];
  await dragTo(session, corner[0] - 5, corner[1] - 5);
  const start = await bounds();
  const stored = JSON.stringify(saved());

  let page = await settings();
  await page.locator('#scale').focus();
  await page.keyboard.press('End');
  await until(() => sizeIs(bounds, 951, 504), 'scale preview');
  assertBox(await bounds(), { x: area.x + area.width - 951, y: area.y + area.height - 504 });
  assert.equal(await page.locator('output[for="scale"]').textContent(), '150%');
  await page.keyboard.press('Home');
  await until(() => sizeIs(bounds, 317, 168), 'smallest preview');
  assert.equal(JSON.stringify(saved()), stored, 'a preview saves nothing');
  await closes(page, () => page.locator('#cancel').click());
  await until(async () => sameBox(await bounds(), start), 'Cancel restores size and place');
  assert.equal(JSON.stringify(saved()), stored);

  page = await settings();
  await menu('Scale', '60%');
  await until(async () => (await page.locator('output[for="scale"]').textContent()) === '60%', 'the draft follows the tray');
  await closes(page, () => page.locator('#apply').click());
  await until(() => saved().scale === 60, 'Apply keeps the tray scale');
  await menu('Scale', '100%');
  await until(async () => sameBox(await bounds(), start), 'back at the corner');
}

async function checkBackground({ widget, menu, settings }) {
  const panel = (name) => widget.evaluate((key) => getComputedStyle(document.getElementById('panel')).getPropertyValue(key).trim(), name);
  const background = () => widget.evaluate(() => getComputedStyle(document.getElementById('panel')).backgroundColor);
  const mark = () => widget.locator('.agent-mark').first().evaluate((node) => node.style.background);
  const agentColor = await mark();
  let page = await settings();
  const board = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panel-rgb').trim());
  const [themeColor, settingsColor] = [await panel('--panel-rgb'), await board()];
  await page.locator('#swatch-background').click();
  await page.locator('#picker-hex').fill('#ffff');
  assert.equal(await page.locator('#picker-hex').getAttribute('aria-invalid'), 'true');
  assert.equal(await panel('--panel-rgb'), themeColor, 'an invalid color changes nothing');
  await page.locator('#picker-hex').fill('#fff4c2');
  await until(async () => await panel('--panel-rgb') === '255 244 194', 'background preview');
  await shot(page, 'settings-background');
  await page.keyboard.press('Enter');
  await widget.mouse.move(100, 20);
  await until(async () => await background() === 'rgb(255, 244, 194)', 'hover only makes the chosen color opaque');
  await shot(widget, 'background-light');
  assert.deepEqual([await board(), await mark()], [settingsColor, agentColor], 'Settings and agent colors stay');
  await closes(page, () => page.keyboard.press('Escape'));
  await until(async () => await panel('--panel-rgb') === themeColor, 'Escape restores the theme color');
  assert.equal(saved().backgroundColor, null);

  page = await settings();
  await page.locator('#swatch-background').click();
  await page.locator('#picker-hex').fill('#3b0764');
  await page.keyboard.press('Enter');
  await page.locator('label:has([value="light"])').click();
  await until(async () => await panel('--panel-rgb') === '59 7 100', 'a theme change keeps the chosen color');
  await closes(page, () => page.locator('#apply').click());
  assert.equal(saved().backgroundColor, '#3B0764');
  await menu('Compact');
  await shot(widget, 'background-dark-compact');
  await menu('Standard');
  await shot(widget, 'background-dark');
}

async function checkStartup({ app, settings }) {
  const windows = () => app.evaluate(() => ({ ...globalThis.loginItems }));
  const refuse = (value) => app.evaluate((_e, refuses) => { globalThis.loginItems.refuses = refuses; }, value);
  const toggle = '[name="startWithWindows"]';
  let page = await settings();
  assert.equal(await page.locator(toggle).isChecked(), false, 'off by default');
  await page.locator(toggle).click();
  await closes(page, () => page.locator('#cancel').click());
  assert.equal((await windows()).writes, 0, 'Cancel never reaches Windows');

  page = await settings();
  await closes(page, () => page.locator('#apply').click());
  assert.equal((await windows()).writes, 0, 'an untouched switch is not written');

  await refuse(true);
  page = await settings();
  await page.locator(toggle).click();
  await page.locator('#apply').click();
  await until(async () => /did not accept/.test(await page.locator('#startup-note').textContent()), 'a refusal is shown');
  assert.equal(await page.locator(toggle).isChecked(), false);
  await shot(page, 'settings-startup-refused');
  await refuse(false);
  await page.locator(toggle).click();
  await closes(page, () => page.locator('#apply').click());
  assert.equal((await windows()).registered, true);

  await app.evaluate(() => { globalThis.loginItems.approved = false; });
  page = await settings();
  assert.equal(await page.locator(toggle).isChecked(), false, 'turned off in Windows');
  assert.match(await page.locator('#startup-note').textContent(), /Windows startup list/);
  await closes(page, () => page.keyboard.press('Escape'));
  assert.equal(Object.hasOwn(saved(), 'startWithWindows'), false, 'Windows holds the only copy');
}

async function checkOnTop({ app, settings }) {
  const onTop = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Quota Deck').isAlwaysOnTop());
  const drop = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Quota Deck').setAlwaysOnTop(false));
  assert.equal(await onTop(), true);
  await drop();
  await until(onTop, 'comes back after losing the flag');
  await drop(); // Inside the pause, so only a system event may restore it.
  await pause(100);
  assert.equal(await onTop(), false);
  await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('unlock-screen'); });
  assert.equal(await onTop(), true, 'unlocking restores it');

  const setSwitch = async () => {
    const page = await settings();
    await page.locator('[name="alwaysOnTop"]').click();
    await closes(page, () => page.locator('#apply').click());
  };
  await setSwitch();
  assert.equal(await onTop(), false);
  await app.evaluate(({ powerMonitor, screen }) => { powerMonitor.emit('resume'); screen.emit('display-added'); });
  await pause(100);
  assert.equal(await onTop(), false, 'stays off when turned off');
  await setSwitch();
  assert.equal(await onTop(), true);
}

async function checkRecovery(session) {
  const { app, bounds, menu, settings } = session;
  const act = (name) => app.evaluate(({ BrowserWindow }, method) => { BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Quota Deck')[method](); }, name);
  const state = () => app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Quota Deck');
    return { shown: window.isVisible() && !window.isMinimized(), onTop: window.isAlwaysOnTop(), minimizable: window.isMinimizable() };
  });
  const isBack = async () => { const { shown, onTop } = await state(); return shown && onTop; };
  const start = await bounds();
  const before = JSON.stringify(saved());
  assert.equal((await state()).minimizable, false, 'an on-top widget cannot be minimized');
  for (const way of ['minimize', 'hide']) {
    await act(way);
    await until(isBack, `comes back after ${way}`);
    assert.ok(sameBox(await bounds(), start), `same place after ${way}`);
  }
  for (let i = 0; i < 4; i += 1) { await act('hide'); await pause(60); }
  assert.equal((await state()).shown, false, 'an endless contest is given up');
  await menu('Show widget');
  await until(isBack, 'Show widget brings it back');
  await act('hide');
  await app.evaluate(({ app: electronApp }) => { electronApp.emit('second-instance'); });
  await until(isBack, 'running it again brings it back');
  assert.ok(sameBox(await bounds(), start));
  assert.equal(JSON.stringify(saved()), before, 'recovery changes no setting');
  const log = JSON.parse(fs.readFileSync(path.join(profile, 'window-log.json'), 'utf8'));
  assert.ok(log.some((entry) => entry.event === 'show-widget' && entry.problem === 'hidden'), 'the state is recorded before the repair');

  const setSwitch = async () => {
    const page = await settings();
    await page.locator('[name="alwaysOnTop"]').click();
    await closes(page, () => page.locator('#apply').click());
  };
  await setSwitch();
  assert.equal((await state()).minimizable, true, 'turning it off restores the original window');
  await act('minimize');
  await pause(200);
  assert.equal((await state()).shown, false, 'left to Windows when turned off');
  await menu('Show widget');
  await until(async () => (await state()).shown, 'Show widget works when turned off');
  assert.equal((await state()).onTop, false, 'and stays off');
  await act('showInactive');
  await setSwitch();
}

/** Last in its session, because Playwright cannot use a page that crashed. */
async function checkCrashedPage({ app, bounds }) {
  const start = await bounds();
  // A page that is just being replaced rejects the question, which means not yet.
  const rows = () => app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    if (webContents.isCrashed() || webContents.isLoading()) return 0;
    return webContents.executeJavaScript("document.querySelectorAll('.row').length");
  }).catch(() => 0);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
  const isShown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  await until(async () => await rows() === 3 && await isShown(), 'the page is loaded again');
  await app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    globalThis.crashes = 0;
    webContents.on('render-process-gone', () => { globalThis.crashes += 1; });
    webContents.once('dom-ready', () => setImmediate(() => webContents.forcefullyCrashRenderer()));
    webContents.forcefullyCrashRenderer();
  });
  await until(async () => await app.evaluate(() => globalThis.crashes) === 2 && await rows() === 3 && await isShown(), 'survives a crash while loading');
  assert.ok(sameBox(await bounds(), start));
}

async function checkSmallScreen({ app, settings }) {
  await app.evaluate(({ screen }) => {
    globalThis.realDisplays = screen.getAllDisplays;
    screen.getAllDisplays = () => globalThis.realDisplays.call(screen)
      .map((display) => ({ ...display, workArea: { ...display.workArea, height: 560 } }));
  });
  const page = await settings();
  const visible = await page.locator('#apply').evaluate((node) => node.getBoundingClientRect().bottom <= window.innerHeight);
  await closes(page, () => page.keyboard.press('Escape'));
  await app.evaluate(({ screen }) => { screen.getAllDisplays = globalThis.realDisplays; });
  assert.ok(visible, 'Apply stays visible on a short screen');
}

async function checkLostMonitor({ app, bounds }) {
  await app.evaluate(({ screen, BrowserWindow }) => {
    const [primary] = screen.getAllDisplays().filter((display) => display.id === screen.getPrimaryDisplay().id);
    const far = { ...primary, workArea: { ...primary.workArea, x: -9000 } };
    screen.getAllDisplays = () => [far];
    BrowserWindow.getAllWindows()[0].setBounds({ x: -8000, y: 100, width: 634, height: 336 });
    screen.emit('display-removed');
  });
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  const box = await bounds();
  assert.ok(box.x >= area.x && box.x + box.width <= area.x + area.width + tolerance, 'inside the primary monitor');
}

async function main() {
  let session = await launch();
  const errors = [];
  session.widget.on('pageerror', (error) => errors.push(error));
  try {
    for (const check of [
      checkWidget, checkMenu, checkCodexRefresh, checkDragging, checkDoubleClick, checkScales,
      checkScalePreview, checkSettings, checkStartup, checkOnTop, checkRecovery, checkSmallScreen, checkBackground,
    ]) {
      await check(session);
      console.log(`ok ${check.name}`);
    }
    await session.app.close();
    session = await launch();
    assert.equal(await session.widget.evaluate(() => document.getElementById('panel').style.getPropertyValue('--panel-rgb')), '59 7 100', 'background survives a restart');
    assert.equal(await session.widget.locator('.figure').nth(5).textContent(), '36%', 'group survives a restart');
    console.log('ok restart');
    await checkLostMonitor(session);
    console.log('ok checkLostMonitor');
    await checkCrashedPage(session);
    console.log('ok checkCrashedPage');
    assert.deepEqual(errors, []);
  } finally {
    await session.app.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
