'use strict';
const {setTimeout: delay} = require('node:timers/promises');

async function poll(check, description, attempts = 150) {
  for (let i = 0; i < attempts; i++) {
    if (await check()) return;
    await delay(35);
  }
  throw Error('Timed out waiting for ' + description);
}

// A cold IndexedDB open on a hosted desktop can outlast an ordinary interaction.
async function waitForWorkbench(run, page) {
  await poll(async () => {
    const state = await run(() => ({
      ready: !!window.TAUI?.state.lib && !!document.querySelector('#stage > *'),
      recovery: document.querySelector('#app > .recovery h1')?.textContent,
      reason: document.querySelector('#app > .recovery [role="alert"]')?.textContent,
    }));
    if (state.recovery) throw Error('Opening ' + page + ' entered recovery: ' + [state.recovery, state.reason].filter(Boolean).join(' — '));
    return state.ready;
  }, 'page ' + page, 800);
}

module.exports = {poll, waitForWorkbench};
