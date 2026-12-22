'use strict';

const { PREVIEW_KEYS, mergeSettings, normalizeSettings, pick } = require('../core/settings');
const { readJson, writeJson } = require('../core/store');

/** Saved settings plus the unsaved preview from the Settings window. */
function createSettingsState({ file, onError }) {
  let saved = normalizeSettings(readJson(file, onError));
  let preview = {};

  const save = (patch, keys) => {
    saved = mergeSettings(saved, patch, keys);
    try {
      writeJson(file, saved);
    } catch (error) {
      onError(error);
    }
  };

  return {
    save,
    setPreview: (draft) => { preview = pick(mergeSettings(saved, draft, PREVIEW_KEYS), PREVIEW_KEYS); },
    clearPreview: () => { preview = {}; },
    get saved() { return saved; },
    get shown() { return { ...saved, ...preview }; },
  };
}

module.exports = { createSettingsState };
