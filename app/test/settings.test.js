'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, PAGE_KEYS, normalizeSettings, mergeSettings } = require('../src/core/settings');

test('returns the documented defaults for missing or damaged data', () => {
  for (const raw of [null, undefined, [], 'x', {}]) {
    const settings = normalizeSettings(raw);
    assert.deepEqual(settings, normalizeSettings(DEFAULTS));
    assert.equal(settings.theme, 'system');
    assert.equal(settings.backgroundOpacity, 85);
    assert.equal(settings.clickThrough, false);
    assert.equal(settings.colors.codex, '#539BFF');
  }
});

test('replaces only the invalid fields', () => {
  const settings = normalizeSettings({ theme: 'pink', windowOpacity: 5, backgroundOpacity: 0, colors: { codex: '#abc', claude: '#00ff00' } });
  assert.equal(settings.theme, 'system');
  assert.equal(settings.windowOpacity, 100);
  assert.equal(settings.backgroundOpacity, 0);
  assert.deepEqual(settings.colors, { codex: '#539BFF', claude: '#00FF00', antigravity: '#AE8AFF' });
});

test('keeps at least one agent visible and the fixed order', () => {
  assert.equal(normalizeSettings({ visible: [] }).visible.length, 3);
  assert.deepEqual(normalizeSettings({ visible: ['claude', 'nope', 'codex'] }).visible, ['codex', 'claude']);
});

test('merges only allowed keys and keeps current values for invalid input', () => {
  const current = normalizeSettings({ theme: 'dark', scale: 125, colors: { codex: '#111111' } });
  const merged = mergeSettings(current, { theme: 'bad', show: 'used', scale: 75, colors: { codex: 'red', claude: '#222222' } }, PAGE_KEYS);
  assert.equal(merged.theme, 'dark');
  assert.equal(merged.show, 'used');
  assert.equal(merged.scale, 125);
  assert.equal(merged.colors.codex, '#111111');
  assert.equal(merged.colors.claude, '#222222');
  assert.deepEqual(mergeSettings(current, null, PAGE_KEYS), current);
});
