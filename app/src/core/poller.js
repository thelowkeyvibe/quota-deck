'use strict';

const POLL_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const AFTER_RESET_MS = 15_000;
const MIN_DELAY_MS = 15_000;

function nextResetDelay(data, now) {
  const resets = (data?.groups ?? [])
    .flatMap((group) => Object.values(group.windows))
    .map((window) => window?.resetsAt)
    .filter((time) => Number.isFinite(time) && time > now);
  return resets.length > 0 ? Math.min(...resets) - now + AFTER_RESET_MS : Infinity;
}

/** Five minutes normally, sooner after a reset, doubling up to 30 minutes on failures. */
function nextDelay({ data, failures, now }) {
  if (failures > 0) return Math.min(POLL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS);
  return Math.max(MIN_DELAY_MS, Math.min(POLL_MS, nextResetDelay(data, now)));
}

const initialSnapshot = (provider, cached) => ({
  status: 'loading', message: '', hint: '', detail: '', failed: false, refreshing: false,
  manual: Boolean(provider.manual), data: cached ?? null,
});

/** Old figures survive a failed check, but not a sign-out or a different account. */
function remainingData(data, result) {
  const otherAccount = Boolean(result.accountKey) && result.accountKey !== data?.accountKey;
  return result.status === 'signin' || otherAccount ? null : data;
}

/** Refreshes one provider on its own schedule and never runs two requests at once. */
function createPoller({ provider, cached = null, onChange, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let snapshot = initialSnapshot(provider, cached);
  let failures = 0;
  let timer = null;
  let running = null;
  let stopped = false;
  let halted = false; // Set when a provider asks for no more automatic checks.

  const update = (patch) => {
    snapshot = { ...snapshot, ...patch };
    onChange(snapshot);
  };

  const fetchResult = async () => {
    try {
      return await provider.fetch();
    } catch (error) {
      return { status: 'unavailable', detail: error.message };
    }
  };

  const run = async () => {
    clearTimer(timer);
    update({ refreshing: true });
    const result = await fetchResult();
    if (stopped) return;
    const ok = result.status === 'ok';
    const failed = result.status === 'unavailable';
    failures = failed ? failures + 1 : 0;
    update({
      status: result.status,
      message: result.message ?? '',
      hint: result.hint ?? '',
      detail: result.detail ?? '',
      failed,
      refreshing: false,
      data: ok ? { fetchedAt: now(), ...result.data } : remainingData(snapshot.data, result),
    });
    halted = Boolean(result.stop);
    if (!halted) timer = setTimer(refresh, nextDelay({ data: snapshot.data, failures, now: now() }));
  };

  function refresh() {
    if (!running && !stopped) running = run().finally(() => { running = null; });
    return running;
  }

  /** For wake-ups and timers. Unlike a refresh the user asked for, it respects a halt. */
  const refreshAutomatically = () => (halted ? null : refresh());

  const stop = () => {
    stopped = true;
    clearTimer(timer);
  };

  return { refresh, refreshAutomatically, stop, get snapshot() { return snapshot; } };
}

module.exports = { createPoller, nextDelay, POLL_MS, MAX_BACKOFF_MS };
