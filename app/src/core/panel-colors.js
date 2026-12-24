'use strict';

/** Text colors for the widget panel. They match the two themes in theme.css. */
const TONES = Object.freeze({
  dark: Object.freeze({ text: '#f1f5fc', muted: '#adbbce', good: '#74e6c2', warn: '#ffd078', low: '#ff938e', hover: 'rgb(173 187 206 / 14%)' }),
  light: Object.freeze({ text: '#152338', muted: '#506178', good: '#00755e', warn: '#945900', low: '#bd3535', hover: 'rgb(80 97 120 / 12%)' }),
});
const MIN_CONTRAST = 4.5;
const MIX_STEP = 0.05;
const LINE_SHARE = 0.18;

const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const toHex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
const mix = (from, to, share) => toHex(toRgb(from).map((value, i) => value + (toRgb(to)[i] - value) * share));

function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, from 1 to 21. */
function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Shifts a color toward black or white only as far as it needs to be readable. */
function readable(color, background, extreme) {
  for (let share = 0; share < 1; share += MIX_STEP) {
    const candidate = mix(color, extreme, share);
    if (contrast(candidate, background) >= MIN_CONTRAST) return candidate;
  }
  return extreme;
}

/** CSS variables for a chosen background, or null to follow the theme. */
function panelColors(background) {
  if (!background) return null;
  const onLight = contrast('#000000', background) >= contrast('#ffffff', background);
  const { hover, ...inks } = TONES[onLight ? 'light' : 'dark'];
  const extreme = onLight ? '#000000' : '#ffffff';
  const colors = Object.fromEntries(Object.entries(inks).map(([name, color]) => [`--${name}`, readable(color, background, extreme)]));
  return { '--panel-rgb': toRgb(background).join(' '), ...colors, '--line': mix(background, colors['--text'], LINE_SHARE), '--hover': hover };
}

module.exports = { TONES, MIN_CONTRAST, contrast, panelColors };
