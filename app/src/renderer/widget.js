'use strict';

const TRACK_WIDTH = 172;
const DRAG_THRESHOLD = 3;
const FIRST_ROW = { standard: 53, compact: 51 };
const ROW_HEIGHT = { standard: 76, compact: 44 };

const byId = (id) => document.getElementById(id);
const panel = byId('panel');
let layout = 'standard';

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderCell(cell, index, message) {
  const node = element('div', `cell cell-${index}`);
  node.title = cell.title;
  if (message === null) {
    const pending = cell.text === 'Pending' ? ' pending' : '';
    node.append(element('span', `at figure ${cell.level}${pending}`, cell.text));
    node.append(element('span', 'at small reset', cell.reset));
  } else if (index === 0) {
    node.append(element('span', 'at figure message', message));
  }
  const track = element('div', 'track');
  if (cell.fill !== null) {
    const fill = element('div', `fill ${cell.level}`);
    fill.style.width = `${cell.fill}%`;
    track.append(fill);
  }
  node.append(track);
  if (cell.tick !== null) {
    const tick = element('div', 'tick');
    tick.style.left = `${(cell.tick / 100) * TRACK_WIDTH - 1}px`;
    node.append(tick);
  }
  return node;
}

function renderScope(row) {
  if (!row.canChooseGroup) return element('span', 'at small scope', row.scope);
  const button = element('button', 'at small scope', row.scope);
  button.type = 'button';
  button.dataset.action = 'group';
  button.title = 'Choose model group';
  return button;
}

function renderRow(row, index) {
  const node = element('section', 'row');
  node.setAttribute('aria-label', row.name);
  node.style.top = `${FIRST_ROW[layout] + index * ROW_HEIGHT[layout]}px`;
  const mark = element('div', 'agent-mark');
  mark.style.background = row.color;
  const name = element('span', 'at name', layout === 'compact' ? row.shortName : row.name);
  node.append(mark, name, renderScope(row));
  node.append(...row.cells.map((cell, position) => renderCell(cell, position, row.message)));
  return node;
}

function render(view) {
  layout = view.layout;
  document.body.style.zoom = view.scale;
  panel.className = `panel ${layout}${view.fadeOnHover ? ' fades' : ''}`;
  panel.style.height = `${view.rows.length * ROW_HEIGHT[layout] + (layout === 'compact' ? 65 : 108)}px`;
  // A trace of alpha keeps the panel clickable when its background is fully transparent.
  panel.style.setProperty('--background-alpha', Math.max(view.backgroundOpacity, 0.01));
  panel.style.setProperty('--window-alpha', view.windowOpacity);
  byId('header').textContent = view.header;
  byId('updated').textContent = view.footer;
  byId('refresh').setAttribute('aria-disabled', String(view.refreshing));

  const groupHadFocus = document.activeElement?.dataset.action === 'group';
  byId('rows').replaceChildren(...view.rows.map(renderRow));
  if (groupHadFocus) document.querySelector('[data-action="group"]')?.focus();
}

function setUpButtons() {
  byId('refresh').addEventListener('click', (event) => {
    if (event.currentTarget.getAttribute('aria-disabled') !== 'true') window.quotaDeck.action('refresh');
  });
  byId('compact').addEventListener('click', () => window.quotaDeck.action('compact'));
  byId('settings').addEventListener('click', () => window.quotaDeck.action('settings'));
  byId('rows').addEventListener('click', (event) => {
    if (event.target.dataset.action === 'group') window.quotaDeck.action('group');
  });
  panel.addEventListener('contextmenu', () => window.quotaDeck.action('menu'));
  panel.addEventListener('dblclick', (event) => {
    if (layout === 'compact' && !event.target.closest('button')) window.quotaDeck.action('standard');
  });
}

function setUpDragging() {
  let start = null;
  let dragging = false;
  const finish = () => {
    if (dragging) window.quotaDeck.dragEnd();
    start = null;
    dragging = false;
  };

  panel.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return;
    start = { x: event.screenX, y: event.screenY };
    panel.setPointerCapture(event.pointerId);
    window.quotaDeck.dragStart();
  });
  panel.addEventListener('pointermove', (event) => {
    if (!start) return;
    if (!(event.buttons & 1)) { // The release was missed, for example over another window.
      finish();
      return;
    }
    const distance = Math.hypot(event.screenX - start.x, event.screenY - start.y);
    dragging ||= distance >= DRAG_THRESHOLD;
    if (dragging) window.quotaDeck.dragMove(event.shiftKey);
  });
  panel.addEventListener('pointerup', finish);
  panel.addEventListener('pointercancel', finish);
}

setUpButtons();
setUpDragging();
window.quotaDeck.onView(render);
window.quotaDeck.ready();
