'use strict';

const fs = require('node:fs/promises');

const FIVE_HOURS_MS = 5 * 60 * 60_000;
const WEEK_MS = 7 * 24 * 60 * 60_000;

/**
 * Google does not support other programs calling `agy` on consumer plans, so this
 * provider never starts it. It only reads a file the user saved from their own terminal.
 */
const SETUP_DETAIL = 'Google does not support automatic checks by other apps on personal plans.\n'
  + 'Use "Copy Antigravity command" in the tray menu and run it in PowerShell.';

function buildCommand(file) {
  return `agy usage --json | Out-File -Encoding utf8 '${file.replaceAll("'", "''")}'`;
}

function toWindow(buckets, cadence, durationMs) {
  const bucket = buckets.find((item) => item?.window === cadence || String(item?.id ?? '').endsWith(`-${cadence}`));
  if (!bucket || !Number.isFinite(bucket.remaining_fraction)) return null;
  const resetsAt = Date.parse(bucket.reset_time ?? '');
  return {
    usedPercent: Math.min(100, Math.max(0, 100 - bucket.remaining_fraction * 100)),
    resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
    durationMs,
  };
}

function toGroup(group) {
  const name = String(group?.name ?? '').trim();
  const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
  if (!name || buckets.length === 0) return [];
  return [{
    id: name,
    label: name,
    shortLabel: name.split(/\s+/)[0],
    scope: `${name} (shared by the models in this group)`,
    windows: {
      fiveHour: toWindow(buckets, '5h', FIVE_HOURS_MS),
      weekly: toWindow(buckets, 'weekly', WEEK_MS),
    },
  }];
}

function parseUsageFile(text) {
  const report = JSON.parse(text.replace(/^\uFEFF/, ''));
  const groups = report?.command?.data?.groups;
  return Array.isArray(groups) ? groups.flatMap(toGroup) : [];
}

function createAntigravityProvider({ file, files = fs }) {
  return {
    id: 'antigravity',
    manual: true,
    async fetch() {
      try {
        const [text, info] = await Promise.all([files.readFile(file, 'utf8'), files.stat(file)]);
        const groups = parseUsageFile(text);
        if (groups.length > 0) return { status: 'ok', data: { fetchedAt: info.mtimeMs, groups } };
        return { status: 'unavailable', detail: 'The saved file has no quota groups. An API-key sign-in does not report them.' };
      } catch (error) {
        if (error.code === 'ENOENT') return { status: 'setup', detail: SETUP_DETAIL };
        return { status: 'unavailable', detail: `The saved Antigravity file could not be read (${error.message}).` };
      }
    },
  };
}

module.exports = { createAntigravityProvider, parseUsageFile, buildCommand };
