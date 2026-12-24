'use strict';

// Design sample values, so screenshots can be compared with the SVG sources.
const HOUR = 3_600_000;

function window(remaining, tick, hours) {
  return { usedPercent: 100 - remaining, resetsAt: Date.now() + (tick / 100) * hours * HOUR, durationMs: hours * HOUR };
}
const group = (label, five, week, extra = {}) => ({
  id: label, label, scope: label, windows: { fiveHour: window(...five, 5), weekly: window(...week, 168) }, ...extra,
});
/** e2e sets `globalThis.codexReply` to a result, or to a promise that keeps the check running. */
function codexProvider(groups) {
  globalThis.codexCalls = 0;
  return {
    fetch: async () => {
      globalThis.codexCalls += 1;
      return await globalThis.codexReply ?? { status: 'ok', data: { groups: groups() } };
    },
  };
}

/** Stands in for Windows, so tests never touch the real startup list. */
function createLoginItems() {
  const windows = { registered: false, approved: true, refuses: false, writes: 0 };
  globalThis.loginItems = windows;
  return {
    isPackaged: true,
    getLoginItemSettings: () => ({
      executableWillLaunchAtLogin: windows.registered && windows.approved,
      launchItems: windows.registered ? [{ name: 'Quota Deck', enabled: windows.approved }] : [],
    }),
    setLoginItemSettings: ({ openAtLogin }) => {
      windows.writes += 1;
      if (!windows.refuses) Object.assign(windows, { registered: openAtLogin, approved: true });
    },
  };
}

const provider = (groups, manual = false) => ({ manual, fetch: async () => ({ status: 'ok', data: { groups: groups() } }) });

function createProviders() {
  return {
    codex: codexProvider(() => [group('Shared quota', [78, 77], [54, 40])]),
    claude: provider(() => [group('All models', [18, 45], [62, 16])]),
    antigravity: provider(() => [
      group('Gemini Pro', [91, 82], [36, 70], { shortLabel: 'Pro' }),
      group('Claude and GPT', [40, 82], [80, 70], { shortLabel: 'Claude' }),
    ], true),
  };
}

module.exports = { createProviders, createLoginItems };
