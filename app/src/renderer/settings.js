'use strict';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const SWITCHES = ['alwaysOnTop', 'snap', 'clickThrough', 'fadeOnHover'];
const PAGE_STEPS = { backgroundOpacity: 5, windowOpacity: 5, scale: 10 };
const SLIDERS = Object.keys(PAGE_STEPS);
const STARTUP_NOTE = 'Open the widget when you sign in to Windows.';
const STARTUP_REASONS = {
  source: 'Available in the packaged app only.',
  disabled: 'Turned off in the Windows startup list.',
  policy: 'A policy on this PC blocks startup apps.',
  unreadable: 'Windows did not report the startup setting.',
};

const byId = (id) => document.getElementById(id);
const form = byId('form');
const picker = byId('picker');
let agents = [];
let defaults = null;
let draft = null;
let startup = null; // What Windows holds now.
let startWithWindows = false; // What the switch shows.
let editing = null;

function renderSlider(name) {
  const input = form.elements[name];
  const share = (draft[name] - input.min) / (input.max - input.min);
  input.value = draft[name];
  input.style.setProperty('--fill', `calc(8px + ${share} * (100% - 16px))`);
  input.nextElementSibling.value = `${draft[name]}%`;
}

function renderSwatch(id, color, text = color) {
  const swatch = byId(`swatch-${id}`);
  swatch.querySelector('i').style.background = color;
  swatch.querySelector('small').textContent = text;
}

function renderStartup(problem = null) {
  const input = form.elements.startWithWindows;
  input.checked = startWithWindows;
  input.disabled = !startup.available;
  byId('startup-note').textContent = problem ?? STARTUP_REASONS[startup.reason] ?? STARTUP_NOTE;
  byId('startup-note').classList.toggle('problem', problem !== null);
}

function render() {
  form.elements.theme.value = draft.theme;
  form.elements.show.value = draft.show;
  SLIDERS.forEach(renderSlider);
  SWITCHES.forEach((name) => { form.elements[name].checked = draft[name]; });
  agents.forEach(({ id }) => renderSwatch(id, draft.colors[id]));
  renderSwatch('background', draft.backgroundColor ?? 'rgb(var(--panel-rgb))', draft.backgroundColor ?? 'Theme color');
}

function change(patch) {
  draft = { ...draft, ...patch };
  render();
  window.quotaDeck.preview(draft);
}

function createSwatch({ id, name }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = `swatch-${id}`;
  button.className = 'swatch';
  button.setAttribute('aria-haspopup', 'dialog');
  const text = document.createElement('span');
  const label = document.createElement('b');
  label.textContent = name;
  text.append(label, document.createElement('small'));
  button.append(document.createElement('i'), text);
  button.addEventListener('click', () => openPicker(agentColor(id, name), button));
  return button;
}

const agentColor = (id, name) => ({
  title: `${name} color`,
  resetLabel: 'Reset color',
  get: () => draft.colors[id],
  set: (color) => change({ colors: { ...draft.colors, [id]: color } }),
  reset: () => change({ colors: { ...draft.colors, [id]: defaults.colors[id] } }),
});

/** The theme's own panel color, shown as a starting point until a color is chosen. */
function themeColor() {
  const parts = getComputedStyle(document.documentElement).getPropertyValue('--panel-rgb').trim().split(/\s+/);
  return `#${parts.map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

const backgroundColor = {
  title: 'Background color',
  resetLabel: 'Theme color',
  get: () => draft.backgroundColor ?? themeColor(),
  set: (color) => change({ backgroundColor: color }),
  reset: () => change({ backgroundColor: defaults.backgroundColor }),
};

function showPickerColor() {
  byId('picker-color').value = editing.get();
  byId('picker-hex').value = editing.get();
  setPickerError(false);
}

function setPickerError(invalid) {
  byId('picker-hex').setAttribute('aria-invalid', String(invalid));
  byId('picker-error').textContent = invalid ? 'Enter # and six digits, like #539BFF.' : '';
}

function openPicker(target, anchor) {
  editing = target;
  byId('picker-title').textContent = target.title;
  byId('picker-reset').textContent = target.resetLabel;
  showPickerColor();
  picker.showPopover();
  const box = anchor.getBoundingClientRect();
  const above = box.top - picker.offsetHeight - 8;
  picker.style.left = `${Math.min(box.left, window.innerWidth - picker.offsetWidth - 16)}px`;
  picker.style.top = `${above >= 8 ? above : box.bottom + 8}px`;
  byId('picker-hex').focus();
}

function setUpPicker() {
  byId('picker-color').addEventListener('input', (event) => {
    editing.set(event.target.value.toUpperCase());
    showPickerColor();
  });
  byId('picker-hex').addEventListener('input', (event) => {
    const valid = HEX_COLOR.test(event.target.value);
    setPickerError(!valid);
    if (!valid) return;
    byId('picker-color').value = event.target.value;
    editing.set(event.target.value.toUpperCase());
  });
  byId('picker-hex').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); // Otherwise the same key press reopens the picker from its swatch.
    if (HEX_COLOR.test(event.target.value)) picker.hidePopover();
  });
  byId('picker-reset').addEventListener('click', () => {
    editing.reset();
    showPickerColor();
  });
  byId('picker-done').addEventListener('click', () => picker.hidePopover());
  byId('swatch-background').addEventListener('click', (event) => openPicker(backgroundColor, event.currentTarget));
}

/** Sends the startup switch only when it was moved, so Apply never undoes a change made in Windows. */
async function apply() {
  const moved = startup.available && startWithWindows !== startup.enabled;
  const result = await window.quotaDeck.apply({ draft, startWithWindows: moved ? startWithWindows : undefined });
  if (!result?.failed) return;
  startup = result;
  startWithWindows = result.enabled;
  renderStartup(`Windows did not accept this change. ${STARTUP_REASONS[result.reason] ?? ''}`.trim());
  form.elements.startWithWindows.scrollIntoView({ block: 'nearest' });
}

/** Someone may have changed the Windows startup list while this window was in the background. */
async function followStartup() {
  const untouched = startWithWindows === startup.enabled;
  const latest = await window.quotaDeck.readStartup();
  if (!latest || (latest.enabled === startup.enabled && latest.reason === startup.reason)) return;
  startup = latest;
  if (untouched) startWithWindows = latest.enabled;
  renderStartup();
}

function setUpForm() {
  form.addEventListener('input', ({ target }) => {
    if (target.name === 'startWithWindows') {
      startWithWindows = target.checked;
      renderStartup();
    } else if (SLIDERS.includes(target.name)) change({ [target.name]: Number(target.value) });
    else if (SWITCHES.includes(target.name)) change({ [target.name]: target.checked });
    else if (target.name) change({ [target.name]: target.value });
  });
  form.addEventListener('keydown', (event) => {
    const direction = { PageUp: 1, PageDown: -1 }[event.key];
    if (!direction || !SLIDERS.includes(event.target.name)) return;
    event.preventDefault();
    const { min, max, name } = event.target;
    change({ [name]: Math.min(Number(max), Math.max(Number(min), draft[name] + direction * PAGE_STEPS[name])) });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    apply();
  });
  byId('reset').addEventListener('click', () => {
    startWithWindows = false;
    renderStartup();
    change(defaults);
  });
  byId('cancel').addEventListener('click', () => window.quotaDeck.cancel());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !picker.matches(':popover-open')) window.quotaDeck.cancel();
  });
  window.addEventListener('focus', followStartup);
}

async function start() {
  const loaded = await window.quotaDeck.load();
  ({ agents, defaults, startup } = loaded);
  draft = loaded.settings;
  startWithWindows = startup.enabled;
  const [smallest, next] = loaded.scales;
  Object.assign(form.elements.scale, { min: smallest, max: loaded.scales.at(-1), step: next - smallest });
  byId('swatches').append(...agents.map(createSwatch));
  if (!loaded.trayAvailable) {
    form.elements.clickThrough.disabled = true;
    byId('click-through-note').textContent = 'Unavailable because the tray icon could not be created.';
  }
  setUpPicker();
  setUpForm();
  window.quotaDeck.onChanged(change);
  render();
  renderStartup();
  form.inert = false;
}

start();
