'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { findOnPath, runProcess } = require('./process');

const TIMEOUT_MS = 30_000;
const FIVE_HOUR_MINS = 300;
const WEEK_MINS = 10_080;
const APPX_QUERY = '(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation';

let cachedPath = null;

/** Prefers a CLI on PATH, then the copy inside the Codex desktop app. */
async function findCodex() {
  if (cachedPath && fs.existsSync(cachedPath)) return cachedPath;
  cachedPath = findOnPath('codex.exe') ?? await findInDesktopApp();
  return cachedPath;
}

async function findInDesktopApp() {
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await runProcess(powershell, ['-NoProfile', '-NonInteractive', '-Command', APPX_QUERY], { timeoutMs: TIMEOUT_MS });
  const folder = stdout.trim();
  if (!folder) return null;
  const file = path.join(folder, 'app', 'resources', 'codex.exe');
  return fs.existsSync(file) ? file : null;
}

/** Starts a short-lived app-server and asks for the account and its limits. */
function queryAppServer(file, { spawnProcess = spawn, timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(file, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const answers = {};
    let buffer = '';
    let settled = false;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      settle(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('Codex did not answer in time')), timeoutMs);
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);

    const handle = (message) => {
      if (message.id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/read', params: { refreshToken: false } });
        send({ id: 3, method: 'account/rateLimits/read' });
      } else if (message.id === 2 || message.id === 3) {
        answers[message.id === 2 ? 'account' : 'limits'] = message;
      }
      if (answers.account && answers.limits) finish(resolve, answers);
    };

    child.stdin.on('error', (error) => finish(reject, error));
    child.on('error', (error) => finish(reject, error));
    child.on('exit', () => finish(reject, new Error('Codex closed before answering')));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      try {
        lines.filter((line) => line.trim()).map((line) => JSON.parse(line)).forEach(handle);
      } catch (error) {
        finish(reject, error);
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'quota_deck', title: 'Quota Deck', version: '0.1.0' } } });
  });
}

function toWindow(limits, minutes) {
  const match = [limits.primary, limits.secondary].find((window) => window?.windowDurationMins === minutes);
  if (!match || !Number.isFinite(match.usedPercent)) return null;
  return {
    usedPercent: match.usedPercent,
    resetsAt: Number.isFinite(match.resetsAt) ? match.resetsAt * 1000 : null,
    durationMs: minutes * 60_000,
  };
}

function planLabel(planType) {
  if (typeof planType !== 'string' || !/^[a-z_ ]+$/i.test(planType) || planType === 'unknown') return 'Codex limits';
  return `${planType.charAt(0).toUpperCase()}${planType.slice(1).replaceAll('_', ' ')} plan`;
}

function parseLimits({ account, limits }) {
  if (account.result && account.result.account === null) {
    return { status: 'signin', detail: 'Sign in to Codex, then refresh.' };
  }
  const current = limits.result?.rateLimitsByLimitId?.codex ?? limits.result?.rateLimits;
  if (!current) {
    return { status: 'unavailable', detail: limits.error?.message ?? 'Codex did not report limits for this account.' };
  }
  const windows = { fiveHour: toWindow(current, FIVE_HOUR_MINS), weekly: toWindow(current, WEEK_MINS) };
  return {
    status: 'ok',
    data: { groups: [{ id: 'codex', label: planLabel(current.planType), scope: 'Codex usage on this account', windows }] },
  };
}

function createCodexProvider({ find = findCodex, query = queryAppServer } = {}) {
  return {
    id: 'codex',
    async fetch() {
      const file = await find();
      if (!file) return { status: 'missing', detail: 'Codex was not found on this PC.' };
      return parseLimits(await query(file));
    },
  };
}

module.exports = { createCodexProvider, parseLimits, queryAppServer };
