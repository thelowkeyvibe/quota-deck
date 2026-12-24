'use strict';

const SNAP_IN = 12;
const RELEASE_OUT = 20;

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

/** Resolves one axis. An engaged edge holds until the pointer moves past RELEASE_OUT. */
function snapAxis(position, size, start, end, names, engaged) {
  const edges = [
    { name: names[0], at: start },
    { name: names[1], at: end - size },
  ];
  const held = edges.find((edge) => edge.name === engaged && Math.abs(position - edge.at) <= RELEASE_OUT);
  if (held) return { position: held.at, edge: held.name };

  const [nearest] = [...edges].sort((a, b) => Math.abs(position - a.at) - Math.abs(position - b.at));
  return Math.abs(position - nearest.at) <= SNAP_IN
    ? { position: nearest.at, edge: nearest.name }
    : { position, edge: null };
}

/** Snaps a rectangle to a monitor work area. Both axes are independent, so corners work. */
function snapRect(rect, area, engaged = { x: null, y: null }) {
  const x = snapAxis(rect.x, rect.width, area.x, area.x + area.width, ['left', 'right'], engaged.x);
  const y = snapAxis(rect.y, rect.height, area.y, area.y + area.height, ['top', 'bottom'], engaged.y);
  return { x: x.position, y: y.position, edges: { x: x.edge, y: y.edge } };
}

/** Names the corner of the work area that is nearest to the widget. */
function cornerOf(rect, area) {
  return {
    x: rect.x + rect.width / 2 > area.x + area.width / 2 ? 'right' : 'left',
    y: rect.y + rect.height / 2 > area.y + area.height / 2 ? 'bottom' : 'top',
  };
}

/** Keeps one corner fixed while the widget changes size. Snapped edges take precedence. */
function resizeRect(rect, size, area, edges, corner = cornerOf(rect, area)) {
  const right = (edges.x ?? corner.x) === 'right';
  const bottom = (edges.y ?? corner.y) === 'bottom';
  const moved = {
    ...size,
    x: right ? rect.x + rect.width - size.width : rect.x,
    y: bottom ? rect.y + rect.height - size.height : rect.y,
  };
  return placeRect(moved, area, edges);
}

/** Puts a rectangle on its snapped edges and fully inside the work area. */
function placeRect(rect, area, edges = { x: null, y: null }) {
  const maxX = area.x + area.width - rect.width;
  const maxY = area.y + area.height - rect.height;
  const x = { left: area.x, right: maxX }[edges.x] ?? clamp(rect.x, area.x, maxX);
  const y = { top: area.y, bottom: maxY }[edges.y] ?? clamp(rect.y, area.y, maxY);
  return { ...rect, x: Math.round(x), y: Math.round(y) };
}

function overlaps(rect, area) {
  return rect.x < area.x + area.width && rect.x + rect.width > area.x
    && rect.y < area.y + area.height && rect.y + rect.height > area.y;
}

/**
 * Picks the monitor whose work area holds a point, or else the nearest monitor. Work areas come
 * first because Electron reports wrong monitor bounds when a device scale factor is forced.
 */
function displayAt(point, displays) {
  const distance = (area) => Math.hypot(
    point.x - clamp(point.x, area.x, area.x + area.width),
    point.y - clamp(point.y, area.y, area.y + area.height),
  );
  return displays.find((display) => distance(display.workArea) === 0)
    ?? displays.reduce((best, display) => (distance(display.bounds) < distance(best.bounds) ? display : best));
}

const centerOf = (rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

module.exports = {
  SNAP_IN, RELEASE_OUT, snapRect, resizeRect, placeRect, cornerOf, overlaps, displayAt, centerOf,
};
