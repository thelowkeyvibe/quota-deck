'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SCALES, normalizeSettings } = require('../src/core/settings');
const { buildViewModel, widgetSize } = require('../src/core/view-model');
const quota = require('../src/core/quota');
const { TONES, MIN_CONTRAST, contrast, panelColors } = require('../src/core/panel-colors');

const now = new Date(2026, 11, 22, 14, 55).getTime();
const HOUR = 3_600_000;
const win = (remaining, tick, hours) => ({ usedPercent: 100 - remaining, resetsAt: now + (tick / 100) * hours * HOUR, durationMs: hours * HOUR });
const snap = (extra = {}) => ({
  status: 'ok', detail: '', failed: false, refreshing: false, manual: false,
  data: { fetchedAt: now, groups: [{ id: 'g', label: 'All models', scope: 'All', windows: { fiveHour: win(18, 45, 5), weekly: win(62, 16, 168) } }] },
  ...extra,
});
const build = (settings = {}, snapshots = {}, at = now) => buildViewModel({
  settings: normalizeSettings(settings),
  snapshots: { codex: snap(), claude: snap(), antigravity: snap({ manual: true }), ...snapshots },
  now: at,
});

test('uses green above 50, amber above 20 and red otherwise', () => {
  assert.deepEqual([51, 50, 21, 20, 0].map(quota.levelOf), ['good', 'warn', 'warn', 'low', 'low']);
});

test('shows tiny positive amounts as <1%', () => {
  assert.deepEqual([0, 0.4, 1, 78.4, 100].map(quota.formatPercent), ['0%', '<1%', '1%', '78%', '100%']);
});

test('flips number, fill and tick together but keeps the red warning', () => {
  const [remaining] = build().rows[1].cells;
  const [used] = build({ show: 'used' }).rows[1].cells;
  assert.deepEqual([remaining.text, remaining.fill, remaining.tick, remaining.level], ['18%', 18, 45, 'low']);
  assert.deepEqual([used.text, used.fill, used.tick, used.level], ['82%', 82, 55, 'low']);
  assert.equal(build({ show: 'used' }).header, 'Used');
});

test('describes pace, depletion and the full reset date in the tooltip', () => {
  assert.match(build().rows[1].cells[0].title, /faster than even[\s\S]*Scope: All[\s\S]*Last updated/);
  assert.match(build().rows[1].cells[1].title, /slower than even/);
  const empty = snap();
  empty.data.groups[0].windows.fiveHour = win(0, 45, 5);
  assert.match(build({}, { claude: empty }).rows[1].cells[0].title, /Depleted/);
});

test('shows an em dash for a missing window, without inventing 0 or 100', () => {
  const weeklyOnly = snap();
  weeklyOnly.data.groups[0].windows.fiveHour = null;
  const [five, week] = build({}, { codex: weeklyOnly }).rows[0].cells;
  assert.deepEqual([five.text, five.fill, five.tick], ['—', null, null]);
  assert.equal(week.text, '62%');
});

test('hides the tick when the reset time is unknown', () => {
  const rolling = snap();
  rolling.data.groups[0].windows.fiveHour = { usedPercent: 10, resetsAt: null, durationMs: 5 * HOUR };
  const [cell] = build({}, { codex: rolling }).rows[0].cells;
  assert.deepEqual([cell.text, cell.tick, cell.reset], ['90%', null, '']);
});

test('shows Pending after the reset until new figures arrive', () => {
  const [cell] = build({}, {}, now + 4 * HOUR).rows[0].cells;
  assert.deepEqual([cell.text, cell.fill], ['Pending', null]);
});

test('marks failed or old values with an asterisk and names the failing agent', () => {
  const view = build({}, { claude: snap({ status: 'unavailable', failed: true }) });
  assert.equal(view.rows[1].cells[0].text, '18%*');
  assert.equal(view.rows[0].cells[0].text, '18%');
  assert.equal(view.footer, 'Claude Code not updated');
  assert.equal(build({}, {}, now + 16 * 60_000).rows[0].cells[0].text, '18%*');
});

test('replaces figures with a message for each empty state', () => {
  const empty = (status) => snap({ status, data: null, failed: status === 'unavailable' });
  const message = (status) => build({}, { codex: empty(status) }).rows[0].message;
  assert.deepEqual(['loading', 'signin', 'missing', 'setup', 'unavailable'].map(message),
    ['…', 'Sign in', 'Not installed', 'Set up in tray', 'Unavailable']);
  assert.equal(build({}, { codex: snap({ status: 'signin' }) }).rows[0].message, 'Sign in');
});

test('asks for a group until chosen and never combines groups', () => {
  const group = (id, left) => ({ id, label: id, shortLabel: id, scope: id, windows: { fiveHour: win(left, 50, 5), weekly: win(left, 50, 168) } });
  const two = snap({ data: { fetchedAt: now, groups: [group('Gemini', 91), group('Claude', 36)] } });
  assert.equal(build({}, { antigravity: two }).rows[2].message, 'Select group');
  assert.equal(build({ antigravityGroup: 'Gone' }, { antigravity: two }).rows[2].message, 'Select group');
  const row = build({ antigravityGroup: 'Claude' }, { antigravity: two }).rows[2];
  assert.deepEqual([row.shortName, ...row.cells.map((cell) => cell.text)], ['AG · Claude', '36%', '36%']);
});

test('footer uses the oldest automatic refresh and ignores the manual file', () => {
  const older = snap();
  older.data.fetchedAt = now - 5 * 60_000;
  const manual = snap({ manual: true });
  manual.data.fetchedAt = now - 48 * HOUR;
  assert.equal(build({}, { claude: older, antigravity: manual }).footer, 'Updated 14:50');
  assert.equal(build({ visible: ['codex'] }, { claude: older }).footer, 'Updated 14:55');
});

test('footer does not claim to be updating when nothing is', () => {
  const missing = (refreshing) => snap({ status: 'missing', data: null, refreshing });
  const footer = (refreshing) => build({ visible: ['codex'] }, { codex: missing(refreshing) }).footer;
  assert.deepEqual([footer(true), footer(false)], ['Updating…', '']);
});

test('sizes match the design and shrink with hidden agents', () => {
  assert.deepEqual(widgetSize(normalizeSettings({})), { width: 634, height: 336 });
  assert.deepEqual(widgetSize(normalizeSettings({ layout: 'compact' })), { width: 290, height: 197 });
  assert.deepEqual(widgetSize(normalizeSettings({ visible: ['codex', 'claude'] })), { width: 634, height: 260 });
  assert.deepEqual(widgetSize(normalizeSettings({ scale: 150 })), { width: 951, height: 504 });
});

test('formats durations', () => {
  assert.deepEqual([0, 5 * 60_000, 2 * HOUR + 60_000, 50 * HOUR].map(quota.formatDuration), ['0m', '5m', '2h 1m', '2d 2h']);
});

test('only Codex has its own refresh button, and Compact is told when it is needed', () => {
  const [codex, claude, antigravity] = build().rows;
  assert.deepEqual([codex.refresh, claude.refresh, antigravity.refresh], [{ busy: false, needed: false }, null, null]);
  for (const status of ['unavailable', 'missing', 'signin']) {
    assert.equal(build({}, { codex: snap({ status }) }).rows[0].refresh.needed, true);
  }
});

test('shows the reason and the next step without cached figures', () => {
  const failure = { status: 'unavailable', failed: true, message: 'Timed out', hint: 'Try again.', detail: 'Slow\nTry again.' };
  const row = build({}, { codex: snap({ ...failure, data: null }) }).rows[0];
  assert.deepEqual([row.message, row.hint, row.cells[0].title], ['Timed out', 'Try again.', failure.detail]);
  const checking = build({}, { codex: snap({ ...failure, data: null, refreshing: true }) }).rows[0];
  assert.deepEqual([checking.message, checking.hint, checking.refresh.busy], ['Checking…', '', true]);
  const old = build({}, { codex: snap(failure) }).rows[0];
  assert.deepEqual([old.cells[0].text, old.scope], ['18%*', 'Timed out · older value']);
  assert.match(old.cells[0].title, /Older value[\s\S]*Slow/);
});

test('marks saved figures as old until the first check confirms them', () => {
  assert.equal(build({}, { codex: snap({ status: 'loading' }) }).rows[0].cells[0].text, '18%*');
  assert.equal(build({}, { antigravity: snap({ status: 'loading', manual: true }) }).rows[2].cells[0].text, '18%');
});

test('sizes follow every scale in both layouts', () => {
  for (const scale of SCALES) {
    for (const [layout, width, height] of [['standard', 634, 336], ['compact', 290, 197]]) {
      assert.deepEqual(widgetSize(normalizeSettings({ scale, layout })),
        { width: Math.round((width * scale) / 100), height: Math.round((height * scale) / 100) });
    }
  }
});

test('panel colors match the themes and stay readable on any background', () => {
  assert.equal(build().panelColors, null);
  const css = fs.readFileSync(path.join(__dirname, '../src/renderer/theme.css'), 'utf8');
  const [dark, light] = css.split('@media');
  for (const [tone, block] of [['dark', dark], ['light', light]]) {
    for (const [name, value] of Object.entries(TONES[tone])) assert.ok(block.includes(`--${name}: ${value}`), `${tone} ${name}`);
  }
  assert.deepEqual([panelColors('#1A212E')['--good'], panelColors('#FFFFFF')['--low']], [TONES.dark.good, TONES.light.low]);
  for (const background of ['#000000', '#1A212E', '#808080', '#777777', '#FFFF00', '#0000FF', '#FF0000', '#00FF00', '#FFFFFF']) {
    const colors = panelColors(background);
    for (const name of ['--text', '--muted', '--good', '--warn', '--low']) {
      assert.ok(contrast(colors[name], background) >= MIN_CONTRAST, `${name} on ${background}`);
    }
  }
});
