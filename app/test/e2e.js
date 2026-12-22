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

async function until(check, label) {
  for (let i = 0; i < 60; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  throw new Error(`Timed out: ${label}`);
}

async function launch() {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [ROOT, `--force-device-scale-factor=${displayScale}`],
    colorScheme: null, // Playwright forces light otherwise.
    env: { ...process.env, QUOTA_DECK_PROFILE: profile, QUOTA_DECK_FIXTURE: path.join(__dirname, 'fixture.js') },
  });
  app.context().setDefaultTimeout(5000);
  const widget = await app.firstWindow();
  await widget.waitForSelector('.row');
  // The real pointer is never moved: the app is told where it is, and menus are captured.
  await app.evaluate(({ screen, Menu }) => {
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
    await page.waitForSelector('.swatch');
    return page;
  };
  return { app, widget, bounds, menu, settings };
}

// Windows rounds to whole pixels, which can add one DIP at 125% and 150% display scale.
const tolerance = Number.isInteger(Number(displayScale)) ? 0 : 1;
const near = (a, b) => Math.abs(a - b) <= tolerance;
const sizeIs = async (bounds, width, height) => {
  const box = await bounds();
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
    if (shift) await widget.keyboard.down('Shift');
    await setPointer(before.x + 100 + dx, before.y + 20 + dy);
    await widget.mouse.move(110, 26);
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
  await menu('Restore mouse input');
  await until(() => !saved().clickThrough, 'tray restores the mouse');
  await shot(widget, 'standard-light');
  assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'light');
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
    for (const check of [checkWidget, checkMenu, checkDragging, checkSettings]) {
      await check(session);
      console.log(`ok ${check.name}`);
    }
    await session.app.close();
    session = await launch();
    assert.equal(await session.widget.locator('.figure').nth(5).textContent(), '36%', 'group survives a restart');
    console.log('ok restart');
    await checkLostMonitor(session);
    console.log('ok checkLostMonitor');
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
