'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

/** Finds an .exe on PATH without starting a shell. */
function findOnPath(name, env = process.env, exists = fs.existsSync) {
  const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(path.isAbsolute);
  return folders.map((folder) => path.join(folder, name)).find((file) => exists(file)) ?? null;
}

/** Runs a program with a time limit. Resolves with its output even on a non-zero exit. */
function runProcess(file, args, { cwd, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true },
      (error, stdout) => {
        if (error?.killed) reject(new Error(`${path.basename(file)} did not answer in time`));
        else if (error && typeof error.code !== 'number') reject(error);
        else resolve({ code: error?.code ?? 0, stdout });
      },
    );
    child.stdin.on('error', () => { /* The program may exit before stdin closes. */ });
    child.stdin.end();
  });
}

module.exports = { findOnPath, runProcess };
