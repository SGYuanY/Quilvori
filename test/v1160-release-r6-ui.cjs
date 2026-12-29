'use strict';
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const suite = require('./desktop-fixture.cjs');
const {poll} = require('./desktop-readiness.cjs');

suite('v1160-release-r6', async ({win, open, run, wait, click, input}) => {
  const requests = [], responses = [], external = [], violations = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    requests.push(body);
    const next = responses.shift();
    assert.ok(next, 'unexpected loopback request #' + requests.length);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(typeof next === 'function' ? next(body) : next));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/v1';
  const api = win.webContents.debugger;
  win.webContents.session.webRequest.onBeforeRequest((request, done) => {
    const outside = /^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin !== new URL(base).origin;
    if (outside) external.push(request.url);
    done({cancel: outside});
  });
  win.webContents.on('console-message', ({level, message}) => {
    if (level === 'error') violations.push(message);
  });
  const chat = (content, finish_reason = 'stop') => ({
    choices: [{message: {content: typeof content === 'string' ? content : JSON.stringify(content)}, finish_reason}],
  });
  const select = (sel, val) => run((s, v) => {
    const el = document.querySelector(s);
    el.value = v;
    el.dispatchEvent(new Event('change', {bubbles: true}));
  }, sel, val);

  try {
    await open('studio');
    api.attach('1.3');
    const [primaryId, backupId] = await run(async (baseUrl) => {
      await NIJANModel.ready;
      TAI18n.save({lang: 'zh', adult: true});
      NIJANModel.save({
        providerId: 'custom', protocol: 'chat', baseUrl, key: 'r6-key-a',
        model: 'writer-primary', contextWindow: 128000, maxOutputTokens: 0, reasoningEffort: 'none',
      });
      const firstId = NIJANModel.profiles().find(p => p.active).id;
      NIJANModel.newProfile('Backup Writer');
      const backupId = NIJANModel.profiles().find(p => p.active).id;
      NIJANModel.save({
        providerId: 'custom', protocol: 'chat', baseUrl, key: 'r6-key-b',
        model: 'writer-backup', contextWindow: 128000, maxOutputTokens: 0, reasoningEffort: 'none',
      });
      NIJANModel.selectProfile(firstId);
      await NIJANModel.flushCredentials();
      const lib = TAStore.emptyLibrary();
      lib.characters = [{
        ...TACharacterEditor.create(),
        id: 0, name: 'Seraphina', description: 'Adult gothic heroine.', scenario: 'Candlelit study.', tags: ['gothic'], embeddedBookId: 0,
      }];
      lib.worldBooks = [{
        id: 0, name: 'Velvet Court',
        entries: [{id: 0, comment: 'Study', content: 'Quiet velvet study.', keys: ['study'], secondaryKeys: ['extra'], constant: false}],
      }];
      const preset = {...TAAuthoringPresets.fromEntry({comment: 'Gothic Tone', content: 'Keep rich atmospheric prose.', keys: []}, []), id: 'p1'};
      lib.authoringPresets = [preset];
      await TAUI.commitLibrary(TAStore.verify(lib), [], true);
      TAUI.go('studio');
      return [firstId, backupId];
    }, base);

    // 1. Settings layout: #model-max-output is grouped inside a .qv-settings-card alongside #model-window, with presets & direct focus.
    assert.ok(await run(() => document.querySelector('#ai-model-details').textContent.includes('单次最大输出 · 跟随接口')));
    await run(() => TAUI.openSettings({focus: 'model-max-output'}));
    await wait(() => !!document.querySelector('#modal-root.show #model-max-output'), 'settings modal');
    const settingsLayout = await run(() => {
      const out = document.querySelector('#model-max-output');
      const winField = document.querySelector('#model-window');
      const card = out.closest('.qv-settings-card');
      const grid = out.closest('.qv-settings-grid');
      const presets = document.querySelector('#model-max-output-presets');
      return {
        focused: document.activeElement === out,
        inCard: !!card && card === winField.closest('.qv-settings-card'),
        inSameGrid: !!grid && grid === winField.closest('.qv-settings-grid'),
        presetsInSameCard: !!presets && presets.closest('.qv-settings-card') === card,
        presetCount: presets?.querySelectorAll('[data-output-preset]').length || 0,
        blankPressed: presets?.querySelector('[data-output-preset=""]')?.getAttribute('aria-pressed'),
      };
    });
    assert.deepEqual(settingsLayout, {
      focused: true, inCard: true, inSameGrid: true, presetsInSameCard: true, presetCount: 5, blankPressed: 'true',
    });

    // Clicking preset 65536 updates input, pressed state, saved config, and Studio header.
    await click('[data-output-preset="65536"]');
    await wait(() => NIJANModel.effectiveOutputLimit() === 65536, 'preset 65536 saved');
    assert.equal(await run(() => document.querySelector('#model-max-output').value), '65536');
    assert.equal(await run(() => document.querySelector('[data-output-preset="65536"]').getAttribute('aria-pressed')), 'true');
    await click('[data-output-preset=""]');
    await wait(() => NIJANModel.effectiveOutputLimit() === 0, 'preset blank saved');
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
    assert.ok(await run(() => document.querySelector('#ai-model-details').textContent.includes('单次最大输出 · 跟随接口')));

    // 2. Continuation safety-blocked preserves ancestor recovery buttons + model switcher + direct jump to output settings.
    await click('[data-mode=create]');
    await run(() => {
      for (const box of document.querySelectorAll('[data-module]')) {
        if ((box.dataset.module === 'world') !== box.checked) box.click();
      }
    });
    await input('#ai-brief', 'Write a small gothic world book.');
    const cutPrefix = '{"world":{"name":"Velvet Court","entries":[{"comment":"Foyer","content":"Marble hall."},{"comment":"Cut';
    responses.push(
      chat(cutPrefix, 'length'),
      {choices: [{message: {content: ''}, finish_reason: 'content_filter'}]},
      chat({world: {name: 'Velvet Court', entries: [{comment: 'Garden', content: 'Moonlit roses.'}]}}),
    );
    await click('#ai-create');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-failed-recovery] [data-continue-output]'), 'initial truncation');
    assert.equal(requests[0].max_completion_tokens, undefined, 'blank maxOutputTokens omits cap');
    const anchorId = await run(() => document.querySelector('[data-failed-recovery] [data-continue-output]').dataset.continueOutput);

    // Trigger continuation -> provider returns safety-blocked -> ancestor recovery controls MUST stay visible!
    await click('[data-failed-recovery] [data-continue-output]');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-recovery-preserved]'), 'safety-blocked preserves ancestor recovery');
    const afterBlock = await run((id) => ({
      status: document.querySelector('#ai-status').textContent,
      continueId: document.querySelector('[data-failed-recovery] [data-continue-output]')?.dataset.continueOutput,
      salvageId: document.querySelector('[data-failed-recovery] [data-salvage-output]')?.dataset.salvageOutput,
      hasModelPicker: !!document.querySelector('[data-failed-recovery] [data-recovery-model]'),
      hasOutputSettings: !!document.querySelector('[data-failed-recovery] [data-open-output-settings]'),
      matchesAnchor: document.querySelector('[data-failed-recovery] [data-continue-output]')?.dataset.continueOutput === id,
    }), anchorId);
    assert.match(afterBlock.status, /安全策略拦截/);
    assert.equal(afterBlock.matchesAnchor, true);
    assert.equal(afterBlock.salvageId, anchorId);
    assert.equal(afterBlock.hasModelPicker, true);
    assert.equal(afterBlock.hasOutputSettings, true);

    // Check responsive layout at 430px and 1280px with preserved recovery bar & picker.
    for (const width of [430, 1280]) {
      await api.sendCommand('Emulation.setDeviceMetricsOverride', {width, height: 850, deviceScaleFactor: 1, mobile: false});
      await wait(w => innerWidth === w, 'viewport ' + width, width);
      const fit = await run(w => {
        const el = document.querySelector('[data-failed-recovery]');
        return el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= w + 1;
      }, width);
      assert.equal(fit, true, 'recovery layout overflow at ' + width);
    }

    // Clicking "调整单次最大输出" jumps straight to #model-max-output.
    await click('[data-failed-recovery] [data-open-output-settings]');
    await wait(() => document.activeElement === document.querySelector('#model-max-output'), 'jump to #model-max-output');
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed after jump');

    // Switch continuation model to Backup Writer and complete the draft without losing Foyer!
    await select('[data-failed-recovery] [data-recovery-model] select', backupId);
    await click('[data-failed-recovery] [data-continue-output]');
    await wait(() => !NIJANStudio.running() && TAStudioDrafts.pending().some(({plan}) => plan.result?.world?.entries?.length === 2), 'switched continuation completed');
    assert.equal(requests[2].model, 'writer-backup');
    assert.equal(requests[2].max_completion_tokens, undefined);
    assert.match(requests[2].messages[2].content, /【虚构故事手稿续写】/);
    assert.deepEqual(
      await run(() => TAStudioDrafts.pending().find(({plan}) => plan.result?.world?.name === 'Velvet Court').plan.result.world.entries.map(e => e.comment)),
      ['Foyer', 'Garden'],
    );

    // 3. Pair-review retryOmitted preserves sessionMemoryDigest/authoringPresets, supports switching model & adding note, and localizes pair.invalidValue.
    await click('[data-mode=pair]');
    await run(() => {
      NIJANStudio.openPair('character', 0);
    });
    await wait(() => !!document.querySelector('[data-pair-note]'), 'pair panel mounted');
    // Attach memoryDigest & authoringPreset to current refine session so we verify retryOmitted preserves them.
    await run(async () => {
      const s = JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));
      if (s?.refineProject) {
        s.refineProject.memoryDigest = {toneAndGenre: 'Dark gothic romance (all adult characters)', lockedFacts: [], rejectedDirections: [], acceptedSummary: []};
        s.refineProject.presetIds = ['p1'];
        sessionStorage.setItem('realmweave-studio.v2', JSON.stringify(s));
      }
      // Update live in-memory session via UI panel inputs if mounted, or reload cleanly.
    });
    await win.webContents.reload();
    await wait(() => !!document.querySelector('[data-pair-note]'), 'reloaded pair panel');
    await input('[data-pair-note]', 'Refine study and clear redundant secondary keys.');
    responses.push(
      chat({
        summary: 'Two suggestions.',
        suggestions: [
          {
            title: 'Clean secondary keys', advice: 'Clear redundant secondary keys.',
            sources: [{target: 'entry', id: 0, field: 'content', quote: 'Quiet velvet study.'}],
            changes: [{target: 'entry', id: 0, field: 'secondaryKeys', value: []}],
          },
          {
            title: 'Refine scenario', advice: 'Deepen atmosphere.',
            sources: [{target: 'character', id: 0, field: 'scenario', quote: 'missing candle'}],
            changes: [{target: 'character', id: 0, field: 'scenario', value: 'BAD'}],
          },
        ],
      }),
      chat({
        summary: 'Fixed scenario.',
        suggestions: [{
          title: 'Refine scenario', advice: 'Deepen atmosphere.',
          sources: [{target: 'character', id: 0, field: 'scenario', quote: 'Candlelit study.'}],
          changes: [{target: 'character', id: 0, field: 'scenario', value: 'A candlelit gothic study at midnight.'}],
        }],
      }),
    );
    await click('[data-pair-action=revise]');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-pair-omitted]'), 'partial pair result');
    // Suggestion 1 with secondaryKeys: [] succeeded; Suggestion 2 is omitted with retry options.
    await click('[data-pair-omitted] > summary');
    await click('[data-pair-retry-options="2"] > summary');
    await select('[data-pair-retry-model="2"] select', backupId);
    await input('[data-pair-retry-note="2"]', 'Keep solemn literary style.');
    const beforeRetryCount = requests.length;
    await click('[data-pair-retry-send="2"]');
    await poll(() => requests.length === beforeRetryCount + 1, 'retryOmitted sent');
    await wait(() => !NIJANStudio.running() && !document.querySelector('[data-pair-omitted]'), 'retryOmitted merged');
    const retryWire = requests.at(-1);
    const retryContext = JSON.parse(retryWire.messages[1].content);
    assert.equal(retryWire.model, 'writer-backup');
    assert.equal(retryWire.max_completion_tokens, undefined);
    assert.equal(retryContext.sessionMemoryDigest?.toneAndGenre, 'Dark gothic romance (all adult characters)');
    assert.deepEqual(retryContext.authoringPresets?.map(p => p.name), ['Gothic Tone']);
    assert.deepEqual(retryContext.rewrite.changes, [{target: 'character', id: 0, field: 'scenario'}]);
    assert.match(retryContext.followUpInstruction, /【虚构文学局部校订】/);
    assert.match(retryContext.followUpInstruction, /Keep solemn literary style/);

    // 4. Total validation failure records localized message in System Messages instead of raw 'pair.invalidValue'.
    responses.push(chat({
      summary: 'Bad clear.',
      suggestions: [{
        title: 'Blank', advice: 'Oops',
        sources: [{target: 'character', id: 0, field: 'description', quote: 'Adult gothic heroine.'}],
        changes: [{target: 'character', id: 0, field: 'description', value: ''}],
      }],
    }));
    await click('[data-pair-action=revise]');
    await wait(() => !NIJANStudio.running() && NIJANModel.history().at(-1)?.status === 'error', 'validation error recorded');
    const lastError = await run(() => NIJANModel.history().at(-1).error);
    assert.doesNotMatch(lastError, /pair\.invalidValue/);
    assert.match(lastError, /模型建议清空栏位/);

    assert.deepEqual(external, []);
    assert.deepEqual(violations, []);
    console.log('Release R6 UI: max-output card & presets, preserved recovery on safety-blocked + model switch, retryOmitted context/model/note, localized pair.invalidValue. External requests: 0. Console errors: 0.');
  } finally {
    if (api.isAttached()) api.detach();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
