'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('persona-ai', async ({open, run, wait, click, input, win}) => {
  await open('personas');
  await run(async () => {
    const lib = TAStore.emptyLibrary();
    const row = {...TAPersonas.create('test-profile', () => 'pilot'), id: 0, name: 'Mira', title: 'Pilot', description: 'Flies by day.'};
    lib.personas = [row, {...row, id: 'twin', avatarKey: 'separate.png', description: 'another identity'}];
    lib.chats.push({id: 'unrelated-chat', name: 'unrelated data', messages: []});
    await TAUI.commitLibrary(lib, [], true);
    TAUI.openAddress(TASearch.href({kind: 'persona', id: 0, field: 'description'}));
    await NIJANModel.ready;
    NIJANModel.save({baseUrl: 'https://persona.example.invalid/v1', model: 'fixture', key: 'fixture-key', protocol: 'chat'});
    await NIJANModel.flushCredentials();
    window.attempts = [];
    window.holdPersona = true;
    window.fetch = async (url, options) => {
      if (url !== 'https://persona.example.invalid/v1/chat/completions') throw Error('Unexpected model destination');
      const messages = JSON.parse(options.body).messages;
      attempts.push(JSON.parse(messages.at(-1).content));
      if (window.holdPersona) await new Promise(resolve => { window.finishPersona = resolve; });
      const changes = window.badPersona ? {avatarKey: 'other.png'} : {title: 'Navigator', description: 'Keeps a night watch for {{user}}.'};
      return new Response(JSON.stringify({choices: [{message: {content: JSON.stringify({changes})}, finish_reason: 'stop'}]}),
        {headers: {'content-type': 'application/json'}});
    };
  });
  assert.equal(await run(() => document.activeElement.dataset.field), 'description');
  await input('[data-persona-ai-prompt]', 'Keep the name and specify night duties.');
  await click('[data-persona-ai=request]');
  await wait(() => typeof window.finishPersona === 'function', 'a real model transport request in flight');
  await click('[data-nav=quick]');
  await run(() => { window.holdPersona = false; window.finishPersona(); });
  await wait(() => !!document.querySelector('.toast-action') && !TATaskActivity.pending(), 'background persona result');
  await click('.toast-action');
  await wait(() => !!document.querySelector('[data-persona-ai=apply]'), 'the exact saved persona');
  assert.deepEqual(await run(() => window.attempts[0]), {
    persona: {name: 'Mira', title: 'Pilot', description: 'Flies by day.'}, instruction: 'Keep the name and specify night duties.',
  });
  await click('[data-persona-ai-field=title]');
  await click('[data-persona-ai=apply]');
  await wait(() => TAUI.state.lib.personas[0].description.includes('{{user}}') && !TATaskActivity.pending(), 'a field edit and snapshot');
  assert.deepEqual(await run(async () => [TAUI.state.lib.personas[0].title, TAUI.state.lib.personas[1].description,
    (await TAHistory.list('personas', 0))[0].value.description]), ['Pilot', 'another identity', 'Flies by day.']);
  await input('#persona-form [data-field=description]', 'A newer manual edit.');
  await click('[data-persona-ai=apply]');
  await wait(() => document.querySelector('[data-persona-ai-host]').innerText.includes(TAUI.t('persona.formatStale')), 'stale proposal reported');
  assert.equal(await run(() => TAUI.state.lib.personas[0].title), 'Pilot');
  await run(() => { window.badPersona = true; });
  await click('[data-persona-ai=request]');
  await wait(() => document.querySelector('[data-persona-ai-host]').innerText.includes(TAUI.t('persona.aiInvalid')), 'invalid model data is reported');
  assert.equal(await run(() => document.querySelector('[data-persona-ai=apply]') === null), true);
  await run(() => TAUI.flush());
  await win.webContents.reload();
  await wait(() => !!window.TAUI?.state.lib && !!document.querySelector('#persona-form'), 'the edited persona after restart');
  assert.equal(await run(() => TAUI.state.lib.personas[0].description), 'A newer manual edit.');
  console.log('Persona AI uses only selected writing fields, survives navigation, previews and applies checked edits with a restorable snapshot, and rejects stale or invalid output.');
});
