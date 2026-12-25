'use strict';

const OPAQUE_ENOUGH = 32;

/** Names the first reason a widget cannot be seen, or null. `state` comes from the widget window. */
function findProblem(state) {
  if (state.rendererGone) return 'renderer-gone';
  if (state.unresponsive) return 'unresponsive';
  if (state.minimized) return 'minimized';
  if (!state.visible) return 'hidden';
  if (!state.onScreen) return 'off-screen';
  if (state.wantsOnTop && !state.onTop) return 'not-on-top';
  return null;
}

/** Allows a few recoveries in a row, so a contest with another program always ends. */
function createLimit({ times, withinMs, now = Date.now }) {
  let used = [];
  return () => {
    used = used.filter((time) => now() - time < withinMs);
    if (used.length >= times) return false;
    used = [...used, now()];
    return true;
  };
}

/** True when a captured page has nothing in it. `pixels` holds four bytes each, alpha last. */
function isBlank(pixels) {
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] > OPAQUE_ENOUGH) return false;
  return true;
}

module.exports = { findProblem, createLimit, isBlank };
