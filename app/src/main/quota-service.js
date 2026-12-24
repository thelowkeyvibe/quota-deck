'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { AGENT_IDS } = require('../core/agents');
const { createPoller } = require('../core/poller');
const { readJson, writeJson } = require('../core/store');

const FILE_SETTLE_MS = 500;

const isUsable = (data) => Number.isFinite(data?.fetchedAt)
  && Array.isArray(data.groups) && data.groups.every((group) => group?.windows);

/** Runs one poller per agent and keeps the last quota summaries for the next start. */
function createQuotaService({ providers, cacheFile, watchedFile, onChange, onError }) {
  const cached = readJson(cacheFile, onError) ?? {};
  const pollers = Object.fromEntries(AGENT_IDS.map((id) => [id, createPoller({
    provider: providers[id],
    cached: isUsable(cached[id]) ? cached[id] : null,
    onChange: handleChange,
  })]));
  let settleTimer = null;
  let watcher = null;

  const snapshots = () => Object.fromEntries(AGENT_IDS.map((id) => [id, pollers[id].snapshot]));

  function handleChange(snapshot) {
    // Saving an empty summary too keeps a signed-out account from returning after a restart.
    if (!snapshot.refreshing && (snapshot.status === 'ok' || snapshot.data === null)) saveCache();
    onChange();
  }

  function saveCache() {
    const summaries = Object.fromEntries(AGENT_IDS.map((id) => [id, pollers[id].snapshot.data]));
    try {
      writeJson(cacheFile, summaries);
    } catch (error) {
      onError(error);
    }
  }

  const refresh = (ids = AGENT_IDS) => ids.forEach((id) => pollers[id].refresh());

  const refreshAutomatically = () => AGENT_IDS.forEach((id) => pollers[id].refreshAutomatically());

  function start() {
    try {
      fs.mkdirSync(path.dirname(watchedFile), { recursive: true });
      watcher = fs.watch(path.dirname(watchedFile), () => {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => refresh(['antigravity']), FILE_SETTLE_MS);
      });
      watcher.on('error', onError);
    } catch (error) {
      onError(error); // The five-minute check still reads the file.
    }
    refresh();
  }

  const stop = () => {
    clearTimeout(settleTimer);
    watcher?.close();
    Object.values(pollers).forEach((poller) => poller.stop());
  };

  return { start, stop, refresh, refreshAutomatically, snapshots };
}

module.exports = { createQuotaService };
