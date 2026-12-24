'use strict';

const { LEGACY_SCALES, PREVIEW_KEYS, mergeSettings, normalizeSettings, pick } = require('../core/settings');
const { readJson, writeJson } = require('../core/store');

/** Saved settings plus the unsaved preview from the Settings window. */
function createSettingsState({ file, onError }) {
  const stored = readJson(file, onError);
  let saved = normalizeSettings(stored);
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
    /** The scale the saved position was made for, when an update replaced it. */
    previousScale: LEGACY_SCALES[stored?.scale] ? stored.scale : null,
    /** Saves a change made outside the Settings window, which also replaces its preview. */
    saveOutside(patch, keys) {
      preview = pick(preview, Object.keys(preview).filter((key) => !(key in patch)));
      save(patch, keys);
    },
    setPreview: (draft) => { preview = pick(mergeSettings(saved, draft, PREVIEW_KEYS), PREVIEW_KEYS); },
    clearPreview: () => { preview = {}; },
    get saved() { return saved; },
    get shown() { return { ...saved, ...preview }; },
  };
}

module.exports = { createSettingsState };
