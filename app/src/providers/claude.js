'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { findOnPath, runProcess } = require('./process');

const TIMEOUT_MS = 45_000;
const FIVE_HOURS_MS = 5 * 60 * 60_000;
const WEEK_MS = 7 * 24 * 60 * 60_000;

/**
 * `/usage` runs locally and does not call a model. The remaining flags limit the damage
 * if a future version ever treats it as a prompt: cheapest model, one-cent cap, no
 * plugins, hooks, MCP servers or saved session.
 */
const USAGE_ARGS = Object.freeze([
  '-p', '/usage', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
  '--model', 'haiku', '--max-budget-usd', '0.01', '--strict-mcp-config', '--setting-sources', '',
]);

function findClaude() {
  const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
  return findOnPath('claude.exe') ?? (fs.existsSync(local) ? local : null);
}

function parseLines(stdout) {
  return stdout.split('\n').filter((line) => line.trim().startsWith('{')).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return []; // Not a complete JSON message. The checks below handle a missing report.
    }
  });
}

function toWindow(row, durationMs) {
  if (!row || !Number.isFinite(row.percent)) return null;
  const resetsAt = Date.parse(row.resets_at ?? '');
  return { usedPercent: row.percent, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null, durationMs };
}

function toData(limits) {
  const byKind = (kind) => limits.find((row) => row.kind === kind);
  const extras = limits
    .filter((row) => row.kind === 'weekly_scoped' && Number.isFinite(row.percent))
    .map((row) => ({
      name: `${row.scope?.model?.display_name ?? row.scope?.surface?.display_name ?? 'Other'} weekly limit`,
      usedPercent: row.percent,
    }));
  const windows = {
    fiveHour: toWindow(byKind('session'), FIVE_HOURS_MS),
    weekly: toWindow(byKind('weekly_all'), WEEK_MS),
  };
  return { groups: [{ id: 'all', label: 'All models', scope: 'All Claude models on this account', windows }], extras };
}

function parseUsage(stdout) {
  const messages = parseLines(stdout);
  const result = messages.find((message) => message.type === 'result');
  if (result && (result.num_turns > 0 || result.total_cost_usd > 0)) {
    return {
      status: 'unavailable',
      stop: true,
      detail: 'Claude Code treated the usage check as a prompt. Automatic checks are off until you refresh.',
    };
  }
  const report = messages.map((message) => message.usage_report ?? message.message?.usage_report).find(Boolean);
  if (Array.isArray(report?.rate_limits?.limits)) return { status: 'ok', data: toData(report.rate_limits.limits) };

  const signedOut = messages.some((message) => message.error === 'authentication_failed')
    || /\/login|not logged in/i.test(String(result?.result ?? ''));
  return signedOut
    ? { status: 'signin', detail: 'Sign in to Claude Code, then refresh.' }
    : { status: 'unavailable', detail: 'Claude Code did not report plan limits for this account.' };
}

function createClaudeProvider({ cwd, find = findClaude, run = runProcess }) {
  return {
    id: 'claude',
    async fetch() {
      const file = find();
      if (!file) return { status: 'missing', detail: 'Claude Code was not found on this PC.' };
      const { stdout } = await run(file, USAGE_ARGS, { cwd, timeoutMs: TIMEOUT_MS });
      return parseUsage(stdout);
    },
  };
}

module.exports = { createClaudeProvider, parseUsage, USAGE_ARGS };
