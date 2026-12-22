'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Reads JSON. A missing or damaged file yields null and the damaged one is reported. */
function readJson(file, onError = () => {}) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') onError(error);
    return null;
  }
}

/** Writes to a temporary file first, so a crash cannot leave half a file. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, file);
}

module.exports = { readJson, writeJson };
