'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMenuTemplate, groupItems } = require('../src/main/menu');
const { SCALES, normalizeSettings } = require('../src/core/settings');

function build(settings = {}, extra = {}) {
  const changes = [];
  const actions = { change: (patch) => changes.push(patch), restoreMouse: () => changes.push('restore') };
  const menu = buildMenuTemplate({ settings: normalizeSettings(settings), groups: [], refreshing: false, actions, ...extra });
  return { menu, changes, item: (label) => menu.find((entry) => entry.label === label) };
}

test('restore mouse input is always first and active only during click-through', () => {
  assert.deepEqual([build().menu[0].label, build().menu[0].enabled], ['Restore mouse input', false]);
  const { menu, changes } = build({ clickThrough: true });
  assert.equal(menu[0].enabled, true);
  menu[0].click();
  assert.deepEqual(changes, ['restore']);
});

test('the tray can bring a missing widget back', () => {
  let shown = 0;
  const { item } = build({}, { actions: { showWidget: () => { shown += 1; } } });
  item('Show widget').click();
  assert.equal(shown, 1);
});

test('the last visible agent cannot be hidden', () => {
  const agents = build({ visible: ['claude'] }).item('Visible agents').submenu;
  assert.deepEqual(agents.map((entry) => [entry.checked, entry.enabled]), [[false, true], [true, false], [false, true]]);
  const { item, changes } = build();
  item('Visible agents').submenu[0].click();
  assert.deepEqual(changes, [{ visible: ['claude', 'antigravity'] }]);
});

test('refresh is disabled while one is running', () => {
  assert.equal(build({}, { refreshing: true }).item('Refresh').enabled, false);
});

test('group choices show when nothing is selected', () => {
  const groups = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
  const checked = (antigravityGroup, list = groups) => groupItems({ settings: { antigravityGroup }, groups: list, actions: {} })
    .filter((entry) => entry.checked).map((entry) => entry.label);
  assert.deepEqual(checked(null), ['Not selected']);
  assert.deepEqual(checked('b'), ['B']);
  assert.deepEqual(checked(null, [groups[0]]), ['A']);
});

test('the scale menu offers the same list as Settings and marks the saved one', () => {
  const { item, changes } = build({ scale: 80 });
  const { submenu } = item('Scale');
  assert.deepEqual(submenu.map((entry) => entry.label), SCALES.map((scale) => `${scale}%`));
  assert.deepEqual(submenu.filter((entry) => entry.checked).map((entry) => entry.label), ['80%']);
  submenu[0].click();
  assert.deepEqual(changes, [{ scale: 50 }]);
});
