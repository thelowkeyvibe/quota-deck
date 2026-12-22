'use strict';

/** Fixed row order and names. Each agent keeps its position in the widget. */
const AGENTS = Object.freeze([
  Object.freeze({ id: 'codex', name: 'Codex', shortName: 'Codex', color: '#539BFF' }),
  Object.freeze({ id: 'claude', name: 'Claude Code', shortName: 'Claude', color: '#F18C62' }),
  Object.freeze({ id: 'antigravity', name: 'Antigravity', shortName: 'AG', color: '#AE8AFF' }),
]);

const AGENT_IDS = Object.freeze(AGENTS.map((agent) => agent.id));

module.exports = { AGENTS, AGENT_IDS };
