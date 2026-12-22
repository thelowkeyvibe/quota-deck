'use strict';

const LEVEL_GOOD_ABOVE = 50;
const LEVEL_WARN_ABOVE = 20;
const PACE_TOLERANCE = 1;
const MINUTE = 60_000;

const clampPercent = (value) => Math.min(100, Math.max(0, value));

/** Color level. It always follows remaining capacity, in both display modes. */
function levelOf(remaining) {
  if (remaining > LEVEL_GOOD_ABOVE) return 'good';
  return remaining > LEVEL_WARN_ABOVE ? 'warn' : 'low';
}

function formatPercent(value) {
  return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`;
}

/** Share of the window still ahead, or null when the timing is unknown. */
function timeRemainingPercent(window, now) {
  if (window.resetsAt === null || !window.durationMs) return null;
  return clampPercent(((window.resetsAt - now) / window.durationMs) * 100);
}

function paceOf(remaining, timeRemaining) {
  if (timeRemaining === null) return null;
  if (Math.abs(remaining - timeRemaining) <= PACE_TOLERANCE) return 'even';
  return remaining < timeRemaining ? 'faster' : 'slower';
}

function formatClock(time) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
}

function formatWeekdayClock(time) {
  return `${new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(time)} ${formatClock(time)}`;
}

function formatFullDate(time) {
  const date = new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  }).format(time);
  return `${date} ${formatClock(time)}`;
}

function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

module.exports = {
  clampPercent, levelOf, formatPercent, timeRemainingPercent, paceOf,
  formatClock, formatWeekdayClock, formatFullDate, formatDuration,
};
