'use strict';

const { AGENTS, AGENT_IDS } = require('./agents');

const SCALES = Object.freeze([50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]);
/** Scales offered by 0.1.0 that are no longer in the list. */
const LEGACY_SCALES = Object.freeze({ 75: 80, 125: 130 });
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const DEFAULTS = Object.freeze({
  theme: 'system',
  show: 'remaining',
  backgroundOpacity: 85,
  windowOpacity: 100,
  alwaysOnTop: true,
  snap: true,
  clickThrough: false,
  fadeOnHover: true,
  colors: Object.freeze(Object.fromEntries(AGENTS.map((agent) => [agent.id, agent.color]))),
  layout: 'standard',
  locked: false,
  scale: 100,
  visible: AGENT_IDS,
  backgroundColor: null, // null follows the theme.
  antigravityGroup: null,
  position: null,
  snapEdges: Object.freeze({ x: null, y: null }),
});

/** Keys edited in the Settings window. The tray menu owns the rest and shares the scale. */
const PAGE_KEYS = Object.freeze([
  'theme', 'show', 'backgroundOpacity', 'windowOpacity', 'alwaysOnTop',
  'snap', 'clickThrough', 'fadeOnHover', 'colors', 'scale', 'backgroundColor',
]);

/** Page keys the widget shows before Apply is pressed. */
const PREVIEW_KEYS = Object.freeze(['theme', 'show', 'backgroundOpacity', 'windowOpacity', 'colors', 'scale', 'backgroundColor']);

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isHexColor = (value) => typeof value === 'string' && HEX_COLOR.test(value);
const oneOf = (...allowed) => (value) => allowed.includes(value);
const isBoolean = (value) => typeof value === 'boolean';
const intBetween = (min, max) => (value) => Number.isInteger(value) && value >= min && value <= max;

const VALIDATORS = Object.freeze({
  theme: oneOf('system', 'light', 'dark'),
  show: oneOf('remaining', 'used'),
  backgroundOpacity: intBetween(0, 100),
  windowOpacity: intBetween(20, 100),
  alwaysOnTop: isBoolean,
  snap: isBoolean,
  clickThrough: isBoolean,
  fadeOnHover: isBoolean,
  layout: oneOf('standard', 'compact'),
  locked: isBoolean,
  scale: oneOf(...SCALES),
  backgroundColor: (value) => value === null || isHexColor(value),
  antigravityGroup: (value) => value === null || (typeof value === 'string' && value.length <= 200),
  position: (value) => value === null
    || (isObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y)),
  snapEdges: (value) => isObject(value)
    && oneOf(null, 'left', 'right')(value.x) && oneOf(null, 'top', 'bottom')(value.y),
});

function normalizeColors(raw) {
  const source = isObject(raw) ? raw : {};
  return Object.fromEntries(AGENT_IDS.map((id) => {
    const value = source[id];
    return [id, isHexColor(value) ? value.toUpperCase() : DEFAULTS.colors[id]];
  }));
}

function normalizeVisible(raw) {
  const visible = Array.isArray(raw) ? AGENT_IDS.filter((id) => raw.includes(id)) : [];
  return visible.length > 0 ? visible : [...AGENT_IDS];
}

const currentScale = (scale) => LEGACY_SCALES[scale] ?? scale;

/** Returns a complete settings object. Each invalid field falls back on its own. */
function normalizeSettings(raw) {
  const given = isObject(raw) ? raw : {};
  const source = { ...given, scale: currentScale(given.scale) };
  const checked = Object.fromEntries(Object.entries(VALIDATORS).map(
    ([key, isValid]) => [key, isValid(source[key]) ? source[key] : DEFAULTS[key]],
  ));
  return {
    ...checked,
    backgroundColor: checked.backgroundColor?.toUpperCase() ?? null,
    colors: normalizeColors(source.colors),
    visible: normalizeVisible(source.visible),
  };
}

const pick = (source, keys) => Object.fromEntries(
  keys.filter((key) => key in source).map((key) => [key, source[key]]),
);

function validColors(raw) {
  const source = isObject(raw) ? raw : {};
  return pick(source, AGENT_IDS.filter((id) => isHexColor(source[id])));
}

/** Merges only `keys` from an untrusted patch. Invalid values keep the current setting. */
function mergeSettings(current, patch, keys) {
  const allowed = isObject(patch) ? pick(patch, keys) : {};
  const valid = pick(allowed, Object.keys(allowed).filter((key) => VALIDATORS[key]?.(allowed[key])));
  const visible = Array.isArray(allowed.visible) ? allowed.visible : current.visible;
  return normalizeSettings({
    ...current, ...valid, visible, colors: { ...current.colors, ...validColors(allowed.colors) },
  });
}

module.exports = {
  DEFAULTS, SCALES, LEGACY_SCALES, PAGE_KEYS, PREVIEW_KEYS, HEX_COLOR, normalizeSettings, mergeSettings, pick,
};
