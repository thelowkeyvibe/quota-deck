'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { snapRect, resizeRect, placeRect, overlaps } = require('../src/core/snap');

const area = { x: 0, y: 0, width: 1920, height: 1034 };
const left = { x: -1920, y: -522, width: 1920, height: 1040 };
const size = { width: 634, height: 336 };

test('snaps to all four corners within 12 DIP', () => {
  const cases = [
    [12, 12, 0, 0, 'left', 'top'],
    [1920 - 634 - 12, 12, 1286, 0, 'right', 'top'],
    [5, 1034 - 336 + 12, 0, 698, 'left', 'bottom'],
    [1290, 690, 1286, 698, 'right', 'bottom'],
  ];
  for (const [x, y, sx, sy, ex, ey] of cases) {
    assert.deepEqual(snapRect({ x, y, ...size }, area), { x: sx, y: sy, edges: { x: ex, y: ey } });
  }
});

test('resolves axes independently and leaves far rectangles alone', () => {
  assert.deepEqual(snapRect({ x: 13, y: 4, ...size }, area), { x: 13, y: 0, edges: { x: null, y: 'top' } });
});

test('holds an engaged edge until 20 DIP, so it does not jitter', () => {
  const engaged = { x: 'left', y: null };
  assert.equal(snapRect({ x: 20, y: 300, ...size }, area, engaged).x, 0);
  assert.equal(snapRect({ x: 21, y: 300, ...size }, area, engaged).x, 21);
});

test('works on a monitor with negative coordinates', () => {
  assert.deepEqual(snapRect({ x: -1915, y: -530, ...size }, left), { x: -1920, y: -522, edges: { x: 'left', y: 'top' } });
});

test('keeps the nearest or snapped corner when the size changes', () => {
  const compact = { width: 290, height: 197 };
  const none = { x: null, y: null };
  const bottomRight = { x: 1200, y: 600, ...size };
  assert.deepEqual(resizeRect(bottomRight, compact, area, none), { ...compact, x: 1544, y: 739 });
  assert.deepEqual(resizeRect({ x: 0, y: 0, ...compact }, size, area, { x: 'left', y: 'top' }), { ...size, x: 0, y: 0 });
  assert.deepEqual(resizeRect({ x: 1630, y: 837, ...compact }, size, area, { x: 'right', y: 'bottom' }), { ...size, x: 1286, y: 698 });
});

test('brings a widget from a removed monitor fully inside the primary one', () => {
  const lost = { x: -1900, y: -500, ...size };
  assert.equal(overlaps(lost, area), false);
  assert.equal(overlaps(lost, left), true);
  assert.deepEqual(placeRect(lost, area), { ...size, x: 0, y: 0 });
  assert.deepEqual(placeRect(lost, area, { x: 'right', y: 'bottom' }), { ...size, x: 1286, y: 698 });
});
