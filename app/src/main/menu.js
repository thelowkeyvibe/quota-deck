'use strict';

const { AGENTS } = require('../core/agents');
const { SCALES } = require('../core/settings');

function groupItems({ settings, groups, actions }) {
  const choices = groups.map((group) => ({
    label: group.label,
    type: 'radio',
    checked: groups.length === 1 || settings.antigravityGroup === group.id,
    click: () => actions.change({ antigravityGroup: group.id }),
  }));
  // Electron marks the first radio item when none is checked, so say that nothing is chosen.
  const chosen = choices.some((choice) => choice.checked);
  const none = { label: 'Not selected', type: 'radio', checked: true, enabled: false };
  return groups.length === 0 || chosen ? choices : [none, ...choices];
}

/** Menu template shared by the tray icon and the widget's right-click menu. */
function buildMenuTemplate({ settings, groups, refreshing, actions }) {
  const layoutItem = (label, layout) => ({
    label, type: 'radio', checked: settings.layout === layout, click: () => actions.change({ layout }),
  });
  const toggleAgent = (id) => actions.change({
    visible: settings.visible.includes(id)
      ? settings.visible.filter((visible) => visible !== id)
      : [...settings.visible, id],
  });

  return [
    { label: 'Restore mouse input', enabled: settings.clickThrough, click: actions.restoreMouse },
    { label: 'Show widget', click: actions.showWidget },
    { type: 'separator' },
    layoutItem('Standard', 'standard'),
    layoutItem('Compact', 'compact'),
    { type: 'separator' },
    { label: 'Settings…', click: actions.openSettings },
    { label: 'Lock position', type: 'checkbox', checked: settings.locked, click: () => actions.change({ locked: !settings.locked }) },
    {
      label: 'Scale',
      submenu: SCALES.map((scale) => ({
        label: `${scale}%`, type: 'radio', checked: settings.scale === scale, click: () => actions.change({ scale }),
      })),
    },
    {
      label: 'Visible agents',
      submenu: AGENTS.map(({ id, name }) => ({
        label: name,
        type: 'checkbox',
        checked: settings.visible.includes(id),
        enabled: !(settings.visible.length === 1 && settings.visible[0] === id),
        click: () => toggleAgent(id),
      })),
    },
    {
      label: 'Antigravity',
      submenu: [
        ...groupItems({ settings, groups, actions }),
        ...(groups.length > 0 ? [{ type: 'separator' }] : []),
        { label: 'Copy Antigravity command', click: actions.copyAntigravityCommand },
      ],
    },
    { type: 'separator' },
    { label: 'Refresh', enabled: !refreshing, click: actions.refresh },
    { label: 'Reset position', click: actions.resetPosition },
    { type: 'separator' },
    { label: 'Quit', click: actions.quit },
  ];
}

module.exports = { buildMenuTemplate, groupItems };
