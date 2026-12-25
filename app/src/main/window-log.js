'use strict';

const { readJson, writeJson } = require('../core/store');

const MAX_ENTRIES = 60;

/**
 * Remembers what happened to the widget's own window, to explain a widget that went missing.
 * It never holds other windows, accounts or quotas. Only trouble is written to disk.
 */
function createWindowLog({ file, onError, now = () => new Date() }) {
  const stored = readJson(file, onError);
  let entries = Array.isArray(stored) ? stored : [];
  return {
    add(entry, { save = false } = {}) {
      entries = [...entries, { time: now().toISOString(), ...entry }].slice(-MAX_ENTRIES);
      if (!save) return;
      try {
        writeJson(file, entries);
      } catch (error) {
        onError(error);
      }
    },
  };
}

module.exports = { createWindowLog };
