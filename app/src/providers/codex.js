'use strict';

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../../package.json');
const { findOnPath, runProcess } = require('./process');

const TIMEOUT_MS = 30_000;
const FIVE_HOUR_MINS = 300;
const WEEK_MINS = 10_080;
const APPX_QUERY = '(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation';

/** What the row says for each problem. Raw replies, paths and account details never go in here. */
const PROBLEMS = Object.freeze({
  missing: { status: 'missing', message: 'Not installed', cause: 'Codex was not found on this PC.', hint: 'Install Codex, then refresh.' },
  signin: { status: 'signin', message: 'Sign in', cause: 'Codex is signed out.', hint: 'Sign in to Codex, then refresh.' },
  start: { status: 'unavailable', message: 'Can’t start', cause: 'Windows could not start Codex.', hint: 'Open the Codex app once, then refresh.' },
  timeout: { status: 'unavailable', message: 'Timed out', cause: 'Codex did not answer in time.', hint: 'Check the connection, then refresh.' },
  closed: { status: 'unavailable', message: 'Codex closed', cause: 'Codex closed before answering.', hint: 'Update or reopen Codex, then refresh.' },
  rejected: { status: 'unavailable', message: 'Codex error', cause: 'Codex could not read the limits.', hint: 'Open Codex to check it, then refresh.' },
  noLimits: { status: 'unavailable', message: 'No limits', cause: 'Codex reported no 5-hour or weekly limit for this account.', hint: 'Check usage inside Codex.' },
  format: { status: 'unavailable', message: 'Bad response', cause: 'Codex answered in a form this version cannot read.', hint: 'Update Quota Deck or Codex, then refresh.' },
});

/** `code` is a short error code, never a message from the system or from Codex. */
function problem(kind, { code, accountKey } = {}) {
  const { status, message, cause, hint } = PROBLEMS[kind];
  const suffix = /^-?\w{1,24}$/.test(String(code ?? '')) ? ` (${code})` : '';
  return { status, message, hint, detail: `${cause}${suffix}\n${hint}`, ...(accountKey ? { accountKey } : {}) };
}

class CodexError extends Error {
  constructor(kind, extra = {}) {
    super(kind);
    Object.assign(this, { kind, ...extra });
  }
}

/**
 * Codex programs, best first: a CLI on PATH, then the copies the desktop app unpacks for the
 * current user. Each app version uses its own folder, so the newest one comes first.
 */
function findPrograms({ env = process.env, files = fs } = {}) {
  const modified = (file) => {
    try {
      return files.statSync(file).mtimeMs;
    } catch {
      return null; // This folder holds another tool, or an update just removed it.
    }
  };
  const root = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin') : null;
  let folders = [];
  try {
    if (root) folders = files.readdirSync(root);
  } catch { /* The desktop app is not installed. */ }
  const unpacked = [root, ...folders.map((folder) => path.join(root, folder))].filter(Boolean)
    .map((folder) => path.join(folder, 'codex.exe'))
    .map((file) => ({ file, time: modified(file) }))
    .filter(({ time }) => time !== null)
    .sort((a, b) => b.time - a.time)
    .map(({ file }) => file);
  return [...new Set([findOnPath('codex.exe', env, files.existsSync), ...unpacked].filter(Boolean))];
}

/** Last resort. Windows usually refuses to start this copy from outside the package. */
async function findPackaged({ run = runProcess, exists = fs.existsSync } = {}) {
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', APPX_QUERY], { timeoutMs: TIMEOUT_MS });
    const file = stdout.trim() && path.join(stdout.trim(), 'app', 'resources', 'codex.exe');
    return file && exists(file) ? [file] : [];
  } catch {
    return [];
  }
}

/** Identifies the account without storing who it is. */
function accountKeyOf(reply) {
  const { account, userId, workspaceRouting } = reply?.result ?? {};
  const identity = [account?.type, userId ?? account?.email, workspaceRouting?.chatgptAccountId];
  if (!identity[1]) return undefined;
  return crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0, 16);
}

/** Starts a short-lived app-server and asks for the account and its limits. */
function queryAppServer(file, { spawnProcess = spawn, timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnProcess(file, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (error) { // Windows reports a blocked program here instead of through the error event.
      reject(new CodexError('start', { code: error.code }));
      return;
    }
    const answers = {};
    let initialized = false;
    let buffer = '';
    let settled = false;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      settle(value);
    };
    const fail = (kind, code) => finish(reject, new CodexError(kind, { code, initialized, accountKey: accountKeyOf(answers.account) }));
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);

    const handle = (message) => {
      if (settled) return;
      if (message.id === 1) {
        if (message.error || !message.result) {
          fail('rejected', message.error?.code);
          return;
        }
        initialized = true;
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/read', params: { refreshToken: false } });
        send({ id: 3, method: 'account/rateLimits/read' });
      } else if (message.id === 2 || message.id === 3) {
        answers[message.id === 2 ? 'account' : 'limits'] = message;
      }
      if (answers.account && answers.limits) finish(resolve, answers);
    };

    child.stdin.on('error', () => fail('closed'));
    child.on('error', (error) => fail('start', error.code));
    child.on('exit', () => fail('closed'));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      try {
        lines.filter((line) => line.trim()).map((line) => JSON.parse(line)).forEach(handle);
      } catch {
        fail('format');
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'quota_deck', title: 'Quota Deck', version } } });
  });
}

function toWindow(limits, minutes) {
  const match = [limits.primary, limits.secondary].find((window) => window?.windowDurationMins === minutes);
  if (!match) return null;
  if (!Number.isFinite(match.usedPercent)) throw new CodexError('format');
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

function explainRefusal({ account, error, accountKey }) {
  const type = account.result?.account?.type;
  if (type && type !== 'chatgpt') return problem('noLimits', { accountKey }); // Such as an API key.
  if (/authentication required|unauthorized|\b401\b/i.test(String(error.message ?? ''))) return problem('signin');
  return problem('rejected', { code: error.code, accountKey });
}

function parseLimits({ account, limits }) {
  if (account.result?.account === null) return problem(account.result.requiresOpenaiAuth === false ? 'noLimits' : 'signin');
  const accountKey = accountKeyOf(account);
  if (limits.error) return explainRefusal({ account, error: limits.error, accountKey });
  if (typeof limits.result !== 'object' || limits.result === null) return problem('format', { accountKey });

  const current = limits.result.rateLimitsByLimitId?.codex ?? limits.result.rateLimits;
  if (!current) return problem('noLimits', { accountKey });
  try {
    const windows = { fiveHour: toWindow(current, FIVE_HOUR_MINS), weekly: toWindow(current, WEEK_MINS) };
    if (!windows.fiveHour && !windows.weekly) return problem('noLimits', { accountKey });
    const groups = [{ id: 'codex', label: planLabel(current.planType), scope: 'Codex usage on this account', windows }];
    return { status: 'ok', data: { groups, ...(accountKey ? { accountKey } : {}) } };
  } catch (error) {
    return problem(error.kind ?? 'format', { accountKey });
  }
}

/** A program that never got going says nothing about the others, so the next one gets a try. */
const triesNext = (error) => error.kind === 'start' || (error.kind === 'closed' && !error.initialized);

function createCodexProvider({ find = findPrograms, findLast = findPackaged, query = queryAppServer } = {}) {
  let failure = null;
  const tryEach = async (files) => {
    for (const file of files) {
      try {
        return parseLimits(await query(file));
      } catch (error) {
        failure = error;
        if (!triesNext(error)) break;
      }
    }
    return null;
  };

  return {
    id: 'codex',
    async fetch() {
      failure = null;
      const result = await tryEach(await find());
      if (result) return result;
      if (!failure || triesNext(failure)) {
        const packaged = await tryEach(await findLast());
        if (packaged) return packaged;
      }
      return failure ? problem(failure.kind ?? 'rejected', failure) : problem('missing');
    },
  };
}

module.exports = { createCodexProvider, parseLimits, queryAppServer, findPrograms, findPackaged };
