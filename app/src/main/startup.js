'use strict';

const path = require('node:path');
const { runProcess } = require('../providers/process');

const NAME = 'Quota Deck';
const POLICY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer';
const POLICY_VALUE = 'DisableCurrentUserRun';
const REG_TIMEOUT_MS = 5000;

/** A company policy can make Windows skip the per-user startup list even when an entry exists. */
async function policyBlocksStartup(run = runProcess) {
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  const answers = await Promise.all(['HKCU', 'HKLM'].map(async (hive) => {
    try {
      const { stdout } = await run(reg, ['query', `${hive}\\${POLICY}`, '/v', POLICY_VALUE], { timeoutMs: REG_TIMEOUT_MS });
      return /REG_DWORD\s+0x0*[1-9a-f]/i.test(stdout);
    } catch {
      return false; // Not readable, so there is nothing to report.
    }
  }));
  return answers.some(Boolean);
}

/**
 * Start with Windows. Windows holds the only copy of this setting, so a change made in the
 * Windows startup list is always visible here. Source runs never register themselves.
 */
function createStartup({ app, execPath = process.execPath, isBlocked = policyBlocksStartup, onError = () => {} }) {
  const available = app.isPackaged;
  const target = { path: execPath, args: [] };

  async function read() {
    if (!available) return { available, enabled: false, reason: 'source' };
    try {
      // openAtLogin only looks at Electron's default entry name, so it stays false for NAME.
      const { executableWillLaunchAtLogin, launchItems } = app.getLoginItemSettings(target);
      if (!executableWillLaunchAtLogin) return { available, enabled: false, reason: launchItems.length > 0 ? 'disabled' : null };
      return await isBlocked() ? { available, enabled: false, reason: 'policy' } : { available, enabled: true, reason: null };
    } catch (error) {
      onError(error);
      return { available, enabled: false, reason: 'unreadable' };
    }
  }

  /** Changes the entry, then reports what Windows really holds. */
  async function set(enabled) {
    if (!available) return { ...await read(), failed: true };
    try {
      app.setLoginItemSettings({ ...target, openAtLogin: enabled, enabled, name: NAME });
    } catch (error) {
      onError(error);
    }
    const state = await read();
    return { ...state, failed: state.enabled !== enabled || state.reason === 'unreadable' };
  }

  return { read, set };
}

module.exports = { createStartup, policyBlocksStartup };
