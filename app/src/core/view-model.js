'use strict';

const { AGENTS } = require('./agents');
const { panelColors } = require('./panel-colors');
const quota = require('./quota');

const STALE_AFTER_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const WINDOWS = Object.freeze([
  Object.freeze({ key: 'fiveHour', label: '5-hour window', formatReset: quota.formatClock }),
  Object.freeze({ key: 'weekly', label: 'Weekly window', formatReset: quota.formatWeekdayClock }),
]);

/** Statuses that replace the figures. "unavailable" only does so without cached data. */
const MESSAGES = Object.freeze({
  signin: 'Sign in',
  missing: 'Not installed',
  setup: 'Set up in tray',
  unavailable: 'Unavailable',
});

const PACE_TEXT = Object.freeze({
  faster: 'Pace: faster than even use',
  slower: 'Pace: slower than even use',
  even: 'Pace: even use',
});

const EMPTY_CELL = Object.freeze({ text: '—', level: 'none', reset: '', fill: null, tick: null });

/** Agents whose row has its own refresh button. */
const CAN_REFRESH = Object.freeze(['codex']);

/** Figures kept from an earlier run count as old until the first check confirms the account. */
function isStale(snapshot, now) {
  const unconfirmed = snapshot.status === 'loading' && !snapshot.manual;
  return snapshot.failed || unconfirmed || now - snapshot.data.fetchedAt > STALE_AFTER_MS;
}

/** Picks the quota group to show. Groups are never combined. */
function selectGroup(data, selectedId) {
  if (data.groups.length === 1) return data.groups[0];
  return data.groups.find((group) => group.id === selectedId) ?? null;
}

function describeWindow({ heading, window, remaining, tick, scope, extras, snapshot, now }) {
  const age = quota.formatDuration(now - snapshot.data.fetchedAt);
  const amount = remaining === 0
    ? 'Depleted'
    : `${quota.formatPercent(remaining)} remaining, ${quota.formatPercent(100 - remaining)} used`;
  return [
    heading,
    amount,
    window.resetsAt === null
      ? 'Reset time unknown'
      : `Resets ${quota.formatFullDate(window.resetsAt)} (in ${quota.formatDuration(window.resetsAt - now)})`,
    PACE_TEXT[quota.paceOf(remaining, tick)],
    `Scope: ${scope}`,
    ...extras,
    `Last updated ${quota.formatFullDate(snapshot.data.fetchedAt)} (${age} ago)`,
    isStale(snapshot, now) ? '* Older value. The latest refresh did not succeed or is overdue.' : null,
  ].filter(Boolean).join('\n');
}

function buildCell({ spec, agent, group, snapshot, show, now }) {
  const heading = `${agent.name}, ${spec.label.toLowerCase()}`;
  const window = group.windows[spec.key];
  if (!window) return { ...EMPTY_CELL, title: `${heading}\nNot reported for this account` };
  if (window.resetsAt !== null && now >= window.resetsAt) {
    return { ...EMPTY_CELL, text: 'Pending', title: `${heading}\nThe window has reset. Waiting for new figures.` };
  }

  const remaining = quota.clampPercent(100 - window.usedPercent);
  const tick = quota.timeRemainingPercent(window, now);
  const flip = (value) => (value !== null && show === 'used' ? 100 - value : value);
  const extras = (snapshot.data.extras ?? []).map(
    (extra) => `${extra.name}: ${quota.formatPercent(100 - extra.usedPercent)} remaining`,
  );
  return {
    text: quota.formatPercent(flip(remaining)) + (isStale(snapshot, now) ? '*' : ''),
    level: quota.levelOf(remaining),
    reset: window.resetsAt === null ? '' : spec.formatReset(window.resetsAt),
    fill: flip(remaining),
    tick: flip(tick),
    title: describeWindow({ heading, window, remaining, tick, scope: group.scope, extras, snapshot, now }),
  };
}

function messageRow(base, message, detail, hint = '') {
  return { ...base, message, hint, cells: WINDOWS.map(() => ({ ...EMPTY_CELL, title: detail || message })) };
}

function buildRow(agent, snapshot, settings, now) {
  const base = {
    id: agent.id,
    name: agent.name,
    shortName: agent.shortName,
    scope: '',
    color: settings.colors[agent.id],
    canChooseGroup: false,
    message: null,
    hint: '',
    refresh: null,
  };
  const { data, status, detail } = snapshot;
  const message = snapshot.message || MESSAGES[status];
  if (CAN_REFRESH.includes(agent.id)) base.refresh = { busy: snapshot.refreshing, needed: Boolean(MESSAGES[status]) };
  if (MESSAGES[status] && (status !== 'unavailable' || !data)) {
    if (base.refresh?.busy) return messageRow(base, 'Checking…', detail);
    return messageRow(base, message, detail, snapshot.hint);
  }
  if (!data) return messageRow(base, '…', 'Loading');

  const group = selectGroup(data, settings.antigravityGroup);
  const canChooseGroup = data.groups.length > 1;
  if (!group) {
    return messageRow({ ...base, canChooseGroup, scope: 'Select group' }, 'Select group', 'Choose a model group from this row or the tray menu');
  }
  const failure = snapshot.failed && snapshot.message ? snapshot.message : null;
  const explain = (cell) => (failure ? { ...cell, title: `${cell.title}\n${detail}` } : cell);
  return {
    ...base,
    canChooseGroup,
    scope: failure ? `${failure} · older value` : group.label,
    shortName: group.shortLabel ? `${agent.shortName} · ${group.shortLabel}` : agent.shortName,
    cells: WINDOWS.map((spec) => explain(buildCell({ spec, agent, group, snapshot, show: settings.show, now }))),
  };
}

/** Names a failing agent, or shows the oldest automatic refresh among visible agents. */
function buildFooter(agents, snapshots, now) {
  const automatic = agents.filter((agent) => !snapshots[agent.id].manual);
  const failing = automatic.find((agent) => snapshots[agent.id].failed);
  if (failing) return `${failing.name} not updated`;
  const times = automatic.map((agent) => snapshots[agent.id].data?.fetchedAt).filter(Number.isFinite);
  if (times.length === 0) return automatic.some((agent) => snapshots[agent.id].refreshing) ? 'Updating…' : '';
  const oldest = Math.min(...times);
  return `Updated ${now - oldest < DAY_MS ? quota.formatClock(oldest) : quota.formatWeekdayClock(oldest)}`;
}

function buildViewModel({ settings, snapshots, now }) {
  const agents = AGENTS.filter((agent) => settings.visible.includes(agent.id));
  return {
    layout: settings.layout,
    scale: settings.scale / 100,
    header: settings.show === 'used' ? 'Used' : 'Remaining',
    backgroundOpacity: settings.backgroundOpacity / 100,
    windowOpacity: settings.windowOpacity / 100,
    panelColors: panelColors(settings.backgroundColor),
    fadeOnHover: settings.fadeOnHover && !settings.clickThrough,
    rows: agents.map((agent) => buildRow(agent, snapshots[agent.id], settings, now)),
    footer: buildFooter(agents, snapshots, now),
    refreshing: agents.some((agent) => snapshots[agent.id].refreshing),
  };
}

const LAYOUTS = Object.freeze({
  standard: Object.freeze({ width: 634, chrome: 108, row: 76 }),
  compact: Object.freeze({ width: 290, chrome: 65, row: 44 }),
});

/** Widget size in DIP. Hidden agents make it shorter. */
function widgetSize(settings) {
  const { width, chrome, row } = LAYOUTS[settings.layout];
  const factor = settings.scale / 100;
  return {
    width: Math.round(width * factor),
    height: Math.round((chrome + row * settings.visible.length) * factor),
  };
}

module.exports = { buildViewModel, widgetSize, selectGroup, STALE_AFTER_MS };
