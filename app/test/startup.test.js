'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStartup, policyBlocksStartup } = require('../src/main/startup');

/** Stands in for Electron and Windows. Nothing here reaches the real startup list. */
function setup({ isPackaged = true, refuses = false, throws = false, blocked = false } = {}) {
  const windows = { registered: false, approved: true, calls: [] };
  const app = {
    isPackaged,
    getLoginItemSettings: () => {
      if (throws) throw new Error('denied');
      // As Electron 45 answers for an entry with its own name: openAtLogin is always false.
      const enabled = windows.registered && windows.approved;
      return { openAtLogin: false, executableWillLaunchAtLogin: enabled, launchItems: windows.registered ? [{ name: 'Quota Deck', enabled }] : [] };
    },
    setLoginItemSettings: (options) => {
      windows.calls.push(options);
      if (throws) throw new Error('denied');
      if (!refuses) Object.assign(windows, { registered: options.openAtLogin, approved: true });
    },
  };
  return { windows, startup: createStartup({ app, execPath: 'C:\\Quota Deck.exe', isBlocked: async () => blocked }) };
}

test('is off until turned on, then registers and removes the packaged program', async () => {
  const { windows, startup } = setup();
  assert.deepEqual(await startup.read(), { available: true, enabled: false, reason: null });
  assert.equal(windows.calls.length, 0, 'reading never registers anything');
  assert.deepEqual(await startup.set(true), { available: true, enabled: true, reason: null, failed: false });
  assert.deepEqual(windows.calls[0], { path: 'C:\\Quota Deck.exe', args: [], openAtLogin: true, enabled: true, name: 'Quota Deck' });
  assert.deepEqual([(await startup.set(false)).failed, windows.registered], [false, false]);
});

test('shows an entry that was turned off in Windows as off', async () => {
  const { windows, startup } = setup();
  await startup.set(true);
  windows.approved = false;
  assert.deepEqual(await startup.read(), { available: true, enabled: false, reason: 'disabled' });
  assert.equal((await startup.set(true)).failed, false, 'and it can be turned on again');
});

test('never reports a refused, failing or policy-blocked change as done', async () => {
  assert.equal((await setup({ refuses: true }).startup.set(true)).failed, true);
  assert.deepEqual(await setup({ throws: true }).startup.set(false), { available: true, enabled: false, reason: 'unreadable', failed: true });
  const { enabled, failed, reason } = await setup({ blocked: true }).startup.set(true);
  assert.deepEqual([enabled, failed, reason], [false, true, 'policy']);
});

test('a source run cannot register itself', async () => {
  const { windows, startup } = setup({ isPackaged: false });
  assert.equal((await startup.set(true)).failed, true);
  assert.deepEqual([windows.calls.length, (await startup.read()).available], [0, false]);
});

test('reads the policy from both registry hives', async () => {
  const answer = (hkcu, hklm) => async (_file, args) => ({ stdout: args[1].startsWith('HKCU') ? hkcu : hklm });
  const line = (value) => `    DisableCurrentUserRun    REG_DWORD    ${value}\r\n`;
  assert.equal(await policyBlocksStartup(answer('', line('0x1'))), true);
  assert.equal(await policyBlocksStartup(answer(line('0x0'), '')), false);
  assert.equal(await policyBlocksStartup(async () => { throw new Error('blocked'); }), false);
});
