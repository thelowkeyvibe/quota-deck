'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findProblem, createLimit, isBlank } = require('../src/core/window-health');
const { createWindowLog } = require('../src/main/window-log');

const HEALTHY = Object.freeze({
  rendererGone: false, unresponsive: false, minimized: false, visible: true, onScreen: true, wantsOnTop: true, onTop: true,
});

test('each way of going missing has its own name', () => {
  const problem = (change) => findProblem({ ...HEALTHY, ...change });
  assert.equal(problem({}), null);
  assert.equal(problem({ rendererGone: true }), 'renderer-gone');
  assert.equal(problem({ unresponsive: true }), 'unresponsive');
  assert.equal(problem({ minimized: true }), 'minimized');
  assert.equal(problem({ visible: false }), 'hidden');
  assert.equal(problem({ onScreen: false }), 'off-screen');
  assert.equal(problem({ onTop: false }), 'not-on-top');
  assert.equal(problem({ onTop: false, wantsOnTop: false }), null, 'turned off is not a problem');
});

test('recovery stops after a few tries in a row and works again later', () => {
  let time = 0;
  const may = createLimit({ times: 3, withinMs: 10_000, now: () => time });
  assert.deepEqual([may(), may(), may(), may()], [true, true, true, false]);
  time = 10_000;
  assert.equal(may(), true);
});

test('only a page with nothing drawn is blank', () => {
  assert.equal(isBlank(Buffer.alloc(400)), true);
  const drawn = Buffer.alloc(400);
  drawn[399] = 255;
  assert.equal(isBlank(drawn), false);
});

test('the window log is short, saves only trouble and survives a damaged file', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-deck-log-'));
  const file = path.join(folder, 'window-log.json');
  try {
    fs.writeFileSync(file, '{"not":"a list"}');
    const log = createWindowLog({ file, onError: assert.fail, now: () => new Date(0) });
    log.add({ event: 'show' });
    assert.equal(fs.readFileSync(file, 'utf8'), '{"not":"a list"}', 'ordinary events stay in memory');
    for (let i = 0; i < 80; i += 1) log.add({ event: 'show' });
    log.add({ event: 'minimize' }, { save: true });
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(stored.length, 60);
    assert.deepEqual(stored.at(-1), { time: '1970-01-01T00:00:00.000Z', event: 'minimize' });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
