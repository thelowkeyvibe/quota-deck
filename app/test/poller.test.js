'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPoller, nextDelay, POLL_MS, MAX_BACKOFF_MS } = require('../src/core/poller');

const data = (resetsAt = null) => ({ groups: [{ windows: { fiveHour: { resetsAt }, weekly: null } }] });
function setup(results, extra = {}) {
  const delays = [];
  let calls = 0;
  const provider = { fetch: async () => { const r = results[Math.min(calls++, results.length - 1)]; if (r instanceof Error) throw r; return r; } };
  const poller = createPoller({ provider, onChange: () => {}, now: () => 1000, setTimer: (fn, ms) => delays.push(ms), clearTimer: () => {}, ...extra });
  return { poller, delays, calls: () => calls };
}

test('polls every five minutes, or shortly after the next reset', () => {
  assert.equal(nextDelay({ data: data(), failures: 0, now: 0 }), POLL_MS);
  assert.equal(nextDelay({ data: data(60_000), failures: 0, now: 0 }), 75_000);
  assert.equal(nextDelay({ data: null, failures: 0, now: 0 }), POLL_MS);
});

test('backs off after failures up to 30 minutes', () => {
  assert.deepEqual([1, 2, 3, 4, 9].map((failures) => nextDelay({ data: null, failures, now: 0 })),
    [POLL_MS, POLL_MS * 2, POLL_MS * 4, MAX_BACKOFF_MS, MAX_BACKOFF_MS]);
});

test('ignores a duplicate refresh while one is running', async () => {
  const { poller, calls } = setup([{ status: 'ok', data: data() }]);
  await Promise.all([poller.refresh(), poller.refresh()]);
  assert.equal(calls(), 1);
  assert.equal(poller.snapshot.data.fetchedAt, 1000);
});

test('keeps the last good data after a failure and recovers', async () => {
  const { poller } = setup([{ status: 'ok', data: data() }, new Error('boom'), { status: 'ok', data: data() }]);
  await poller.refresh();
  await poller.refresh();
  assert.deepEqual([poller.snapshot.failed, poller.snapshot.detail, poller.snapshot.data !== null], [true, 'boom', true]);
  await poller.refresh();
  assert.equal(poller.snapshot.failed, false);
});

test('does not schedule another check when the provider asks to stop', async () => {
  const { poller, delays, calls } = setup([{ status: 'unavailable', stop: true }, { status: 'ok', data: data() }]);
  await poller.refresh();
  await poller.refreshAutomatically();
  assert.deepEqual([delays.length, calls()], [0, 1], 'waking the PC must not run it again');
  await poller.refresh();
  await poller.refreshAutomatically();
  assert.equal(calls(), 3, 'a manual refresh that works turns automatic checks back on');
});

test('stop prevents later refreshes', async () => {
  const { poller, calls } = setup([{ status: 'ok', data: data() }]);
  poller.stop();
  await poller.refresh();
  assert.equal(calls(), 0);
});

test('a manual refresh runs at once during a back-off and restores the normal schedule', async () => {
  const { poller, delays, calls } = setup([{ status: 'unavailable', message: 'Timed out', hint: 'Retry.', detail: 'Slow' }, { status: 'ok', data: data() }]);
  await poller.refresh();
  assert.deepEqual([poller.snapshot.message, poller.snapshot.hint, poller.snapshot.data], ['Timed out', 'Retry.', null]);
  await poller.refresh();
  assert.deepEqual([poller.snapshot.status, poller.snapshot.message, calls(), delays.at(-1)], ['ok', '', 2, POLL_MS]);
});

test('a failure keeps the time of the last success', async () => {
  let time = 1000;
  const { poller } = setup([{ status: 'ok', data: data() }, new Error('boom')], { now: () => time });
  await poller.refresh();
  time = 9000;
  await poller.refresh();
  assert.equal(poller.snapshot.data.fetchedAt, 1000);
});

test('drops old figures after a sign-out or an account change, but not after other failures', async () => {
  const good = { status: 'ok', data: { ...data(), accountKey: 'a' } };
  const after = async (result) => {
    const { poller } = setup([good, result]);
    await poller.refresh();
    await poller.refresh();
    return poller.snapshot.data !== null;
  };
  assert.equal(await after({ status: 'signin' }), false);
  assert.equal(await after({ status: 'unavailable', accountKey: 'b' }), false);
  assert.equal(await after({ status: 'unavailable', accountKey: 'a' }), true);
  assert.equal(await after({ status: 'unavailable' }), true);
});
