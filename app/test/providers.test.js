'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const claude = require('../src/providers/claude');
const codex = require('../src/providers/codex');
const antigravity = require('../src/providers/antigravity');
const { findOnPath, runProcess } = require('../src/providers/process');
const { readJson, writeJson } = require('../src/core/store');

const lines = (...messages) => messages.map((message) => JSON.stringify(message)).join('\n');
const limits = [
  { kind: 'session', percent: 4, resets_at: '2026-12-22T11:50:00+00:00' },
  { kind: 'weekly_all', percent: 6, resets_at: null },
  { kind: 'weekly_scoped', percent: 40, scope: { model: { display_name: 'Opus' } } },
];
const done = { type: 'result', num_turns: 0, total_cost_usd: 0 };

test('claude: reads the all-model limits and keeps scoped ones apart', () => {
  const result = claude.parseUsage(lines({ type: 'assistant', usage_report: { rate_limits: { limits } } }, done));
  const { fiveHour, weekly } = result.data.groups[0].windows;
  assert.equal(result.status, 'ok');
  assert.deepEqual([fiveHour.usedPercent, fiveHour.resetsAt], [4, Date.parse('2026-12-22T11:50:00Z')]);
  assert.deepEqual([weekly.usedPercent, weekly.resetsAt], [6, null]);
  assert.deepEqual(result.data.extras, [{ name: 'Opus weekly limit', usedPercent: 40 }]);
});

test('claude: stops automatic checks if one ever ran as a paid prompt', () => {
  const result = claude.parseUsage(lines({ type: 'assistant' }, { ...done, num_turns: 1, total_cost_usd: 0.5 }));
  assert.deepEqual([result.status, result.stop], ['unavailable', true]);
});

test('claude: reports sign-in, unavailable and missing states', async () => {
  assert.equal(claude.parseUsage(lines({ type: 'assistant', error: 'authentication_failed' }, done)).status, 'signin');
  assert.equal(claude.parseUsage(lines({ type: 'result', result: 'Please run /login' })).status, 'signin');
  assert.equal(claude.parseUsage(lines({ usage_report: { rate_limits: null } }, done)).status, 'unavailable');
  assert.equal(claude.parseUsage('{broken\nnoise').status, 'unavailable');
  assert.equal((await claude.createClaudeProvider({ find: () => null }).fetch()).status, 'missing');
});

test('claude: passes /usage as a plain argument', async () => {
  let args;
  const run = async (_file, given) => { args = given; return { stdout: lines(done) }; };
  await claude.createClaudeProvider({ cwd: '.', find: () => 'claude.exe', run }).fetch();
  assert.deepEqual(args.slice(0, 2), ['-p', '/usage']);
});

const codexLimits = (extra = {}) => ({ result: { rateLimits: { planType: 'plus', primary: { usedPercent: 15, windowDurationMins: 300, resetsAt: 100 }, secondary: { usedPercent: 8, windowDurationMins: 10080, resetsAt: 200 }, ...extra } } });
const account = { result: { account: { type: 'chatgpt' } } };

test('codex: matches windows by duration, not by position', () => {
  const weeklyFirst = codexLimits({ primary: { usedPercent: 8, windowDurationMins: 10080, resetsAt: 200 }, secondary: null });
  const { windows, label } = codex.parseLimits({ account, limits: weeklyFirst }).data.groups[0];
  assert.equal(windows.fiveHour, null);
  assert.deepEqual([windows.weekly.usedPercent, windows.weekly.resetsAt, label], [8, 200_000, 'Plus plan']);
});

test('codex: reports sign-in, errors and a missing program', async () => {
  assert.equal(codex.parseLimits({ account: { result: { account: null } }, limits: {} }).status, 'signin');
  assert.equal(codex.parseLimits({ account, limits: { error: { message: 'nope' } } }).detail, 'nope');
  assert.equal((await codex.createCodexProvider({ find: async () => null }).fetch()).status, 'missing');
});

function fakeServer(respond) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), killed: false, kill() { this.killed = true; } });
  child.stdin.on('data', (chunk) => String(chunk).trim().split('\n').map((line) => JSON.parse(line)).forEach((message) => respond(message, child)));
  return child;
}

test('codex: completes the app-server exchange and closes the process', async () => {
  const child = fakeServer((message, server) => {
    const answer = { 1: { id: 1, result: {} }, 2: { id: 2, ...account }, 3: { id: 3, ...codexLimits() } }[message.id];
    if (!answer) return;
    const text = `${JSON.stringify(answer)}\n`;
    server.stdout.write(text.slice(0, 5));
    server.stdout.write(text.slice(5));
  });
  const provider = codex.createCodexProvider({ find: async () => 'codex.exe', query: (file) => codex.queryAppServer(file, { spawnProcess: () => child }) });
  const result = await provider.fetch();
  assert.equal(result.data.groups[0].windows.fiveHour.usedPercent, 15);
  assert.equal(child.killed, true);
});

test('codex: rejects on timeout, bad output and early exit', async () => {
  const query = (respond, timeoutMs = 1000) => codex.queryAppServer('x', { spawnProcess: () => fakeServer(respond), timeoutMs });
  await assert.rejects(query(() => {}, 10), /in time/);
  await assert.rejects(query((_m, server) => server.stdout.write('nonsense\n')), SyntaxError);
  await assert.rejects(query((_m, server) => server.emit('exit')), /closed before/);
});

const agy = { command: { data: { groups: [
  { name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.36, reset_time: '2026-12-28T03:00:00Z' }, { id: 'gemini-5h', remaining_fraction: 0.91 }] },
  { name: 'Claude and GPT models', buckets: [{ id: '3p-weekly', window: 'weekly' }] },
] } } };

test('antigravity: reads the saved file, including the PowerShell byte order mark', () => {
  const [gemini, other] = antigravity.parseUsageFile(`\uFEFF${JSON.stringify(agy)}`);
  assert.deepEqual([gemini.shortLabel, Math.round(gemini.windows.weekly.usedPercent), Math.round(gemini.windows.fiveHour.usedPercent)], ['Gemini', 64, 9]);
  assert.deepEqual(other.windows, { fiveHour: null, weekly: null });
});

test('antigravity: distinguishes no file, a file without quotas and a damaged file', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-deck-'));
  const file = path.join(folder, 'antigravity.json');
  const provider = antigravity.createAntigravityProvider({ file });
  assert.equal((await provider.fetch()).status, 'setup');
  fs.writeFileSync(file, '{}');
  assert.match((await provider.fetch()).detail, /API-key/);
  fs.writeFileSync(file, '{');
  assert.equal((await provider.fetch()).status, 'unavailable');
  fs.writeFileSync(file, JSON.stringify(agy));
  assert.equal((await provider.fetch()).data.groups.length, 2);
  fs.rmSync(folder, { recursive: true });
  assert.match(antigravity.buildCommand("C:\\O'Neil\\a.json"), /'C:\\O''Neil\\a.json'$/);
});

test('process: searches PATH and handles exit codes and timeouts', async () => {
  const PATH = ['relative', 'C:\\one', 'C:\\two'].join(path.delimiter);
  assert.equal(findOnPath('a.exe', { PATH }, (file) => file === 'C:\\two\\a.exe'), 'C:\\two\\a.exe');
  assert.equal(findOnPath('a.exe', {}, () => true), null);
  assert.deepEqual(await runProcess(process.execPath, ['-e', 'console.log(1);process.exitCode=3'], { timeoutMs: 5000 }), { code: 3, stdout: '1\n' });
  await assert.rejects(runProcess(process.execPath, ['-e', 'setTimeout(()=>{},9000)'], { timeoutMs: 200 }), /in time/);
  await assert.rejects(runProcess('C:\\missing.exe', [], { timeoutMs: 200 }));
});

test('store: round-trips JSON and reports a damaged file', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-deck-'));
  const file = path.join(folder, 'nested', 'a.json');
  assert.equal(readJson(file, assert.fail), null);
  writeJson(file, { a: 1 });
  assert.deepEqual(readJson(file), { a: 1 });
  fs.writeFileSync(file, '{');
  let reported = null;
  assert.equal(readJson(file, (error) => { reported = error; }), null);
  assert.ok(reported);
  fs.rmSync(folder, { recursive: true });
});
