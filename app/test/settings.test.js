'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULTS, PAGE_KEYS, PREVIEW_KEYS, SCALES, normalizeSettings, mergeSettings } = require('../src/core/settings');
const { createSettingsState } = require('../src/main/settings-state');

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
  const current = normalizeSettings({ theme: 'dark', scale: 120, colors: { codex: '#111111' } });
  const merged = mergeSettings(current, { theme: 'bad', show: 'used', scale: 75, backgroundColor: 'red', colors: { codex: 'red', claude: '#222222' } }, PAGE_KEYS);
  assert.equal(merged.theme, 'dark');
  assert.equal(merged.show, 'used');
  assert.equal(merged.scale, 120);
  assert.equal(merged.backgroundColor, null);
  assert.equal(merged.colors.codex, '#111111');
  assert.equal(merged.colors.claude, '#222222');
  assert.deepEqual(mergeSettings(current, null, PAGE_KEYS), current);
});

/** Runs `check` with a settings state backed by a real file. */
function withState(stored, check) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-deck-'));
  const file = path.join(folder, 'settings.json');
  const open = () => createSettingsState({ file, onError: assert.fail });
  if (stored) fs.writeFileSync(file, JSON.stringify(stored));
  try {
    check(open(), open);
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
}

test('offers eleven scales and saves and reloads each one', () => {
  assert.deepEqual(SCALES, [50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]);
  withState(null, (state, open) => SCALES.forEach((scale) => {
    state.save({ scale }, ['scale']);
    assert.equal(open().saved.scale, scale);
  }));
});

test('reads a 0.1.0 settings file, converts its scale and keeps everything else', () => {
  const old = {
    theme: 'dark', show: 'remaining', backgroundOpacity: 60, windowOpacity: 50, alwaysOnTop: true, snap: true,
    clickThrough: false, fadeOnHover: true, layout: 'compact', locked: true, antigravityGroup: null,
    position: { x: 1666, y: 870 }, snapEdges: { x: null, y: null }, visible: ['codex', 'claude', 'antigravity'],
    colors: { codex: '#539BFF', claude: '#F18C62', antigravity: '#AE8AFF' },
  };
  for (const [scale, expected, previous] of [[75, 80, 75], [125, 130, 125], [90, 90, null], [77, 100, null]]) {
    withState({ ...old, scale }, (state) => {
      assert.deepEqual(state.saved, { ...old, scale: expected, backgroundColor: null });
      assert.equal(state.previousScale, previous);
    });
  }
});

test('stores a background color or the theme default', () => {
  const chosen = mergeSettings(normalizeSettings({}), { backgroundColor: '#aabbcc' }, PAGE_KEYS);
  assert.equal(chosen.backgroundColor, '#AABBCC');
  for (const invalid of ['#abc', 'red', 5, undefined]) {
    assert.equal(mergeSettings(chosen, { backgroundColor: invalid }, PAGE_KEYS).backgroundColor, '#AABBCC');
    assert.equal(normalizeSettings({ backgroundColor: invalid }).backgroundColor, null);
  }
  assert.equal(mergeSettings(chosen, { theme: 'light' }, PAGE_KEYS).backgroundColor, '#AABBCC', 'a theme change keeps it');
  assert.equal(mergeSettings(chosen, { backgroundColor: null }, PAGE_KEYS).backgroundColor, null);
});

test('previews without saving, and a tray change replaces the previewed value', () => {
  assert.ok(['scale', 'backgroundColor'].every((key) => PAGE_KEYS.includes(key) && PREVIEW_KEYS.includes(key)));
  withState(null, (state, open) => {
    state.setPreview({ scale: 150, backgroundColor: '#112233' });
    assert.deepEqual([state.shown.scale, state.saved.scale, open().saved.scale], [150, 100, 100]);
    state.saveOutside({ scale: 60 }, ['scale']);
    assert.deepEqual([state.shown.scale, state.saved.scale, state.shown.backgroundColor], [60, 60, '#112233']);
    state.clearPreview();
    assert.equal(state.shown.backgroundColor, null);
  });
});
