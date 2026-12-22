'use strict';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PAGE_STEP = 5;
const SWITCHES = ['alwaysOnTop', 'snap', 'clickThrough', 'fadeOnHover'];
const SLIDERS = ['backgroundOpacity', 'windowOpacity'];

const byId = (id) => document.getElementById(id);
const form = byId('form');
const picker = byId('picker');
let agents = [];
let defaults = null;
let draft = null;
let editingId = null;

function renderSlider(name) {
  const input = form.elements[name];
  const share = (draft[name] - input.min) / (input.max - input.min);
  input.value = draft[name];
  input.style.setProperty('--fill', `calc(8px + ${share} * (100% - 16px))`);
  input.nextElementSibling.value = `${draft[name]}%`;
}

function render() {
  form.elements.theme.value = draft.theme;
  form.elements.show.value = draft.show;
  SLIDERS.forEach(renderSlider);
  SWITCHES.forEach((name) => { form.elements[name].checked = draft[name]; });
  agents.forEach(({ id }) => {
    const swatch = byId(`swatch-${id}`);
    swatch.querySelector('i').style.background = draft.colors[id];
    swatch.querySelector('small').textContent = draft.colors[id];
  });
}

function change(patch) {
  draft = { ...draft, ...patch };
  render();
  window.quotaDeck.preview(draft);
}

const changeColor = (id, color) => change({ colors: { ...draft.colors, [id]: color.toUpperCase() } });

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
  button.addEventListener('click', () => openPicker(id, name, button));
  return button;
}

function showPickerColor(color) {
  byId('picker-color').value = color;
  byId('picker-hex').value = color;
  setPickerError(false);
}

function setPickerError(invalid) {
  byId('picker-hex').setAttribute('aria-invalid', String(invalid));
  byId('picker-error').textContent = invalid ? 'Enter # and six digits, like #539BFF.' : '';
}

function openPicker(id, name, anchor) {
  editingId = id;
  byId('picker-title').textContent = `${name} color`;
  showPickerColor(draft.colors[id]);
  const box = anchor.getBoundingClientRect();
  picker.style.left = `${box.left}px`;
  picker.style.bottom = `${window.innerHeight - box.top + 8}px`;
  picker.showPopover();
  byId('picker-hex').focus();
}

function setUpPicker() {
  byId('picker-color').addEventListener('input', (event) => {
    changeColor(editingId, event.target.value);
    showPickerColor(draft.colors[editingId]);
  });
  byId('picker-hex').addEventListener('input', (event) => {
    const valid = HEX_COLOR.test(event.target.value);
    setPickerError(!valid);
    if (!valid) return;
    byId('picker-color').value = event.target.value;
    changeColor(editingId, event.target.value);
  });
  byId('picker-hex').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); // Otherwise the same key press reopens the picker from its swatch.
    if (HEX_COLOR.test(event.target.value)) picker.hidePopover();
  });
  byId('picker-reset').addEventListener('click', () => {
    changeColor(editingId, defaults.colors[editingId]);
    showPickerColor(draft.colors[editingId]);
  });
  byId('picker-done').addEventListener('click', () => picker.hidePopover());
}

function setUpForm() {
  form.addEventListener('input', ({ target }) => {
    if (SLIDERS.includes(target.name)) change({ [target.name]: Number(target.value) });
    else if (SWITCHES.includes(target.name)) change({ [target.name]: target.checked });
    else if (target.name) change({ [target.name]: target.value });
  });
  form.addEventListener('keydown', (event) => {
    const direction = { PageUp: 1, PageDown: -1 }[event.key];
    if (!direction || !SLIDERS.includes(event.target.name)) return;
    event.preventDefault();
    const { min, max, name } = event.target;
    change({ [name]: Math.min(Number(max), Math.max(Number(min), draft[name] + direction * PAGE_STEP)) });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    window.quotaDeck.apply(draft);
  });
  byId('reset').addEventListener('click', () => change(defaults));
  byId('cancel').addEventListener('click', () => window.quotaDeck.cancel());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !picker.matches(':popover-open')) window.quotaDeck.cancel();
  });
}

async function start() {
  const loaded = await window.quotaDeck.load();
  ({ agents, defaults } = loaded);
  draft = loaded.settings;
  byId('swatches').append(...agents.map(createSwatch));
  if (!loaded.trayAvailable) {
    form.elements.clickThrough.disabled = true;
    byId('click-through-note').textContent = 'Unavailable because the tray icon could not be created.';
  }
  setUpPicker();
  setUpForm();
  window.quotaDeck.onClickThroughRestored(() => change({ clickThrough: false }));
  render();
}

start();
