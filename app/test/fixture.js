'use strict';

// Design sample values, so screenshots can be compared with the SVG sources.
const HOUR = 3_600_000;

function window(remaining, tick, hours) {
  return { usedPercent: 100 - remaining, resetsAt: Date.now() + (tick / 100) * hours * HOUR, durationMs: hours * HOUR };
}
const group = (label, five, week, extra = {}) => ({
  id: label, label, scope: label, windows: { fiveHour: window(...five, 5), weekly: window(...week, 168) }, ...extra,
});
const provider = (groups, manual = false) => ({ manual, fetch: async () => ({ status: 'ok', data: { groups: groups() } }) });

function createProviders() {
  return {
    codex: provider(() => [group('Shared quota', [78, 77], [54, 40])]),
    claude: provider(() => [group('All models', [18, 45], [62, 16])]),
    antigravity: provider(() => [
      group('Gemini Pro', [91, 82], [36, 70], { shortLabel: 'Pro' }),
      group('Claude and GPT', [40, 82], [80, 70], { shortLabel: 'Claude' }),
    ], true),
  };
}

module.exports = { createProviders };
