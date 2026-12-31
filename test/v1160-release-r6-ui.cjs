'use strict';
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const suite = require('./desktop-fixture.cjs');
const {poll, waitForWorkbench} = require('./desktop-readiness.cjs');

suite('v1160-release-r6', async ({win, open, run, wait, click, input}) => {
  const requests = [], responses = [], external = [], violations = [], paths = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    paths.push(req.url);
    requests.push(body);
    const next = responses.shift();
    assert.ok(next, 'unexpected loopback request #' + requests.length);
    if (typeof next === 'function' && next.raw) { next(body, res); return; }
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
  const reload = async () => {
    const loaded = once(win.webContents, 'did-finish-load', {signal: AbortSignal.timeout(30000)});
    win.webContents.reload();
    await loaded;
    await waitForWorkbench(run, 'studio');
  };
  const showHistory = async id => {
    await run(() => { document.querySelector('.ai-task-log').open = true; });
    await wait(() => !!document.querySelector('#ai-task-select'), 'task selector');
    await select('#ai-task-select', id);
  };
  const closeSettings = async () => {
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
  };
  const send = async (control, response) => {
    const count = requests.length;
    responses.push(chat(response));
    await click(control);
    await poll(() => requests.length > count, 'request from ' + control);
    await wait(() => !NIJANStudio.running(), 'finished ' + control);
    assert.equal(requests.length, count + 1);
    return requests.at(-1);
  };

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
        providerId: 'custom', protocol: 'chat', baseUrl: baseUrl + '/other', key: 'r6-key-b',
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

    // 1. Settings layout: #model-max-output is grouped inside a .qv-settings-card alongside #model-window, with presets & direct focus (both id and #id).
    assert.ok(await run(() => document.querySelector('#ai-model-details').textContent.includes('单次最大输出 · 跟随接口')));
    await run(() => TAUI.openSettings({focus: '#model-max-output'}));
    await wait(() => !!document.querySelector('#modal-root.show #model-max-output'), 'settings modal (#id focus)');
    assert.equal(await run(() => document.activeElement === document.querySelector('#model-max-output')), true);
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed after #id focus');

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

    // The context shortcuts edit only the selected profile's window.
    assert.deepEqual(await run(() => [...document.querySelectorAll('#model-window-presets [data-window-preset]')]
      .map(btn => btn.dataset.windowPreset)), ['', '32768', '65536', '128000', '200000']);
    assert.equal(await run(() => document.querySelector('[data-window-preset="128000"]').getAttribute('aria-pressed')), 'true');
    await click('[data-window-preset="200000"]');
    await wait(() => NIJANModel.load().contextWindow === 200000, 'context window saved');
    await click('[data-window-preset=""]');
    await wait(() => !NIJANModel.load().contextWindow, 'provider window restored');
    await input('#model-window', '128000');
    await wait(() => NIJANModel.load().contextWindow === 128000, 'manual context window saved');
    assert.equal(await run(() => document.querySelector('[data-window-preset="128000"]').getAttribute('aria-pressed')), 'true');
    assert.equal(await run(() => NIJANModel.effectiveOutputLimit()), 0);

    // Clicking preset 65536 updates input, pressed state, saved config, and Studio header.
    await click('[data-output-preset="65536"]');
    await wait(() => NIJANModel.effectiveOutputLimit() === 65536, 'preset 65536 saved');
    assert.equal(await run(() => document.querySelector('#model-max-output').value), '65536');
    assert.equal(await run(() => document.querySelector('[data-output-preset="65536"]').getAttribute('aria-pressed')), 'true');
    await click('[data-output-preset=""]');
    await wait(() => NIJANModel.effectiveOutputLimit() === 0, 'preset blank saved');
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
    await run(() => NIJANModel.flushCredentials());
    assert.ok(await run(() => document.querySelector('#ai-model-details').textContent.includes('单次最大输出 · 跟随接口')));

    // 2. Continuation safety-blocked preserves ancestor recovery buttons + model switcher + direct jump to output settings.
    await click('[data-mode=create]');
    await run(() => {
      for (const box of document.querySelectorAll('[data-module]')) {
        if ((box.dataset.module === 'world') !== box.checked) box.click();
      }
    });
    await input('#ai-brief', 'Write a small gothic world book.');
    const sseDrop = chunk => Object.assign((_body, res) => {
      res.writeHead(200, {'Content-Type': 'text/event-stream', 'Content-Length': '2500'});
      res.write('data: ' + JSON.stringify({choices: [{delta: {content: chunk}}]}) + '\n\n');
      setTimeout(() => res.destroy(), 40);
    }, {raw: true});
    const cutPrefix = '{"world":{"name":"Velvet Court","entries":[{"comment":"Foyer","content":"Marble hall."},{"comment":"Cut';
    responses.push(
      chat(cutPrefix, 'length'),
      sseDrop('{"world":'),
      {choices: [{message: {content: ''}, finish_reason: 'content_filter'}]},
      chat({world: {name: 'Velvet Court', entries: [{comment: 'Garden', content: 'Moonlit roses.'}]}}),
    );
    await click('#ai-create');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-failed-recovery] [data-continue-output]'), 'initial truncation');
    assert.equal(requests[0].max_completion_tokens, undefined, 'blank maxOutputTokens omits cap');
    const anchorId = await run(() => document.querySelector('[data-failed-recovery] [data-continue-output]').dataset.continueOutput);

    // Interrupted SSE stream drop with no new entries preserves anchor at round 0 and shows preserved notice!
    await click('[data-failed-recovery] [data-continue-output]');
    await poll(() => requests.length === 2, 'interrupted drop sent');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-recovery-preserved]'), 'interrupted drop preserves anchor');
    assert.deepEqual(await run(id => {
      const row = NIJANModel.history().find(r => r.id === id);
      return {round: row?.recovery?.round, nextId: row?.recovery?.nextId ?? null, anchor: document.querySelector('[data-failed-recovery] [data-continue-output]')?.dataset.continueOutput};
    }, anchorId), {round: 0, nextId: null, anchor: anchorId});

    // Trigger continuation -> provider returns safety-blocked -> ancestor recovery controls MUST stay visible!
    await click('[data-failed-recovery] [data-continue-output]');
    await poll(() => requests.length === 3, 'safety-blocked request sent');
    await wait(() => !NIJANStudio.running() && /安全策略拦截/.test(document.querySelector('#ai-status')?.textContent || '') && !!document.querySelector('[data-recovery-preserved]'), 'safety-blocked preserves ancestor recovery');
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

    // Reload after safety-blocked: preserved notice & recovery buttons MUST remain visible.
    await reload();
    await wait(() => !!document.querySelector('[data-recovery-preserved]') && !!document.querySelector('[data-failed-recovery] [data-continue-output]'), 'preserved notice survives reload');

    // Switch continuation model to Backup Writer, open output settings -> edits Backup Writer ONLY, keeping primary active!
    const mainPicker = '[data-failed-recovery] [data-recovery-model] select';
    const historyPicker = '[data-task-recovery] [data-recovery-model] select';
    const historyAdjust = '[data-task-recovery] [data-open-output-settings]';
    const historyContinue = '[data-task-recovery] [data-continue-output]';
    const selection = sel => run(s => document.querySelector(s)?.value, sel);
    await showHistory(anchorId);
    await select('[data-failed-recovery] [data-recovery-model] select', backupId);
    assert.equal(await selection(historyPicker), backupId);
    await select(historyPicker, '');
    assert.equal(await selection(mainPicker), '');
    await select(mainPicker, backupId);
    assert.equal(await selection(historyPicker), backupId);
    await click('[data-failed-recovery] [data-open-output-settings]');
    await wait(() => document.activeElement === document.querySelector('#model-max-output'), 'jump to backup #model-max-output');
    const targetEdit = await run(() => ({
      modelId: document.querySelector('#model-id').value,
      noteHidden: document.querySelector('#model-target-profile-note').hidden,
      noteText: document.querySelector('#model-target-profile-note').textContent,
    }));
    assert.equal(targetEdit.modelId, 'writer-backup');
    assert.equal(targetEdit.noteHidden, false);
    assert.match(targetEdit.noteText, /Backup Writer/);
    await click('[data-output-preset="32768"]');
    await wait(id => NIJANModel.effectiveOutputLimit(id) === 32768, 'backup preset 32768 saved', backupId);
    assert.equal(await run(id => NIJANModel.effectiveOutputLimit(id), primaryId), 0, 'primary profile cap remains untouched');
    assert.equal(await run(() => NIJANModel.profiles().find(p => p.active).id), primaryId, 'global active profile remains primary');
    // Each preference rebuilds the workbench while the same settings dialog is open.
    await click('#set-json');
    assert.equal(await selection(mainPicker), backupId);
    await click('#set-teach');
    assert.equal(await selection(mainPicker), backupId);
    await select('#set-lang', 'en');
    assert.equal(await selection(mainPicker), backupId);
    await select('#set-lang', 'zh');
    await click('#set-teach');
    await click('#set-json');
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed after target edit');
    await showHistory(anchorId);
    assert.equal(await selection(historyPicker), backupId);
    await click(historyAdjust);
    assert.equal(await selection('#model-id'), 'writer-backup');
    await closeSettings();
    await click('.ai-task-log > summary');

    // Recovery picker still targets Backup Writer; continuing sends to writer-backup with 32768 cap!
    await click('[data-failed-recovery] [data-continue-output]');
    await wait(() => !NIJANStudio.running() && TAStudioDrafts.pending().some(({plan}) => plan.result?.world?.entries?.length === 2), 'switched continuation completed');
    assert.equal(requests[3].model, 'writer-backup');
    assert.equal(paths[3], '/v1/other/chat/completions');
    assert.equal(requests[3].max_completion_tokens, 32768);
    assert.match(requests[3].messages[2].content, /【虚构故事手稿续写】/);
    assert.deepEqual(
      await run(() => TAStudioDrafts.pending().find(({plan}) => plan.result?.world?.name === 'Velvet Court').plan.result.world.entries.map(e => e.comment)),
      ['Foyer', 'Garden'],
    );
    // Settled initial record in Task History hides salvage & adjust buttons and rejects salvage.
    await click('.ai-task-log > summary');
    await select('#ai-task-select', anchorId);
    const settledState = await run(async (id) => {
      const row = NIJANModel.history().find(r => r.id === id);
      let rejected = false;
      try { await NIJANStudio.recoverOutput(row, 'salvage'); } catch { rejected = true; }
      return {
        hasSalvage: !!document.querySelector('#ai-task-record [data-salvage-output]'),
        hasAdjust: !!document.querySelector('#ai-task-record [data-open-output-settings]'),
        rejected,
      };
    }, anchorId);
    assert.deepEqual(settledState, {hasSalvage: false, hasAdjust: false, rejected: true});
    // Reset backup profile cap back to blank for subsequent pair-review assertions.
    await run(async id => { NIJANModel.save({maxOutputTokens: 0}, id); await NIJANModel.flushCredentials(); }, backupId);

    // 3. Pair-review retryOmitted preserves sessionMemoryDigest/authoringPresets, supports switching model & adding note, and localizes pair.invalidValue.
    await click('[data-mode=pair]');
    await run(() => {
      NIJANStudio.openPair('character', 0);
    });
    await wait(() => !!document.querySelector('[data-pair-note]'), 'pair panel mounted');
    // Attach valid memoryDigest (with updatedAt) & authoringPreset to current refine session so we verify retryOmitted preserves them cleanly.
    await run(async () => {
      const s = JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));
      if (s?.refineProject) {
        s.refineProject.memoryDigest = {
          toneAndGenre: 'Dark gothic romance (all adult characters)',
          lockedFacts: [], rejectedDirections: [], acceptedSummary: [],
          updatedAt: new Date().toISOString(),
        };
        s.refineProject.presetIds = ['p1'];
        sessionStorage.setItem('realmweave-studio.v2', JSON.stringify(s));
      }
    });
    await reload();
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
    // Locking Suggestion 1 MUST NOT discard the draft note or temporary model of Suggestion 2!
    await click('[data-pair-index="0"] button[aria-pressed="false"]');
    const afterLock = await run(() => ({
      open: document.querySelector('[data-pair-retry-options="2"]')?.open,
      note: document.querySelector('[data-pair-retry-note="2"]')?.value,
      model: document.querySelector('[data-pair-retry-model="2"] select')?.value,
    }));
    assert.deepEqual(afterLock, {open: true, note: 'Keep solemn literary style.', model: backupId});
    const beforeRetryCount = requests.length;
    await click('[data-pair-retry-send="2"]');
    await poll(() => requests.length === beforeRetryCount + 1, 'retryOmitted sent');
    await wait(() => !NIJANStudio.running() && !document.querySelector('[data-pair-omitted]'), 'retryOmitted merged');
    const toastTexts = await run(() => Array.from(document.querySelectorAll('.toast'), el => el.textContent));
    assert.equal(toastTexts.some(msg => msg.includes('创作会话格式无效')), false, 'no invalid-session toast');
    const retryWire = requests.at(-1);
    const retryContext = JSON.parse(retryWire.messages[1].content);
    assert.equal(retryWire.model, 'writer-backup');
    assert.equal(retryWire.max_completion_tokens, undefined);
    assert.equal(retryContext.sessionMemoryDigest?.toneAndGenre, 'Dark gothic romance (all adult characters)');
    assert.deepEqual(retryContext.authoringPresets?.map(p => p.name), ['Gothic Tone']);
    assert.deepEqual(retryContext.rewrite.changes, [{target: 'character', id: 0, field: 'scenario'}]);
    assert.match(retryContext.followUpInstruction, /【虚构文学局部校订】/);
    assert.match(retryContext.followUpInstruction, /Keep solemn literary style/);
    // Merged suggestion persists cleanly across reload.
    await reload();
    await wait(() => document.querySelectorAll('[data-pair-index]').length === 2, 'reloaded merged pair suggestions');

    // R8: a new omission can reuse the same plan, number and reason, but never the previous recipient or note.
    const scene = {
      title: 'Scene', advice: 'Add warmth.',
      sources: [{target: 'character', id: 0, field: 'scenario', quote: 'Candlelit study.'}],
      changes: [{target: 'character', id: 0, field: 'scenario', value: 'A warm study.'}],
    };
    const keys = {
      title: 'Dock keys', advice: 'Remove redundant words.',
      sources: [{target: 'entry', id: 0, field: 'content', quote: 'Quiet velvet study.'}],
      changes: [{target: 'entry', id: 0, field: 'secondaryKeys', value: []}],
    };
    const description = {
      title: 'New description', advice: 'Polish the portrait.',
      sources: [{target: 'character', id: 0, field: 'description', quote: 'Adult gothic heroine.'}],
      changes: [{target: 'character', id: 0, field: 'description', value: 'A quiet heroine.'}],
    };
    const omit = item => ({summary: 'Partial', suggestions: [scene, {...item, sources: [{...item.sources[0], quote: 'not in source'}]}]});
    for (const consume of [false, true]) {
      await send('[data-pair-action=revise]', omit(keys));
      await click('[data-pair-omitted] > summary');
      await click('[data-pair-retry-options="2"] > summary');
      await wait(() => !!document.querySelector('[data-pair-retry-model="2"] select'), 'retry picker');
      await select('[data-pair-retry-model="2"] select', backupId);
      await input('[data-pair-retry-note="2"]', 'Only the dock keys.');
      if (consume) {
        // A conflicting entry lock hides retry. Unlocking the very same detail restores its draft.
        for (const locked of [true, false]) {
          await run(value => { TAUI.state.lib.worldBooks[0].entries[0].locked = value; }, locked);
          await click('[data-pair-lock="0"]');
          assert.equal(await run(() => !!document.querySelector('[data-pair-retry-omitted="2"]')), !locked);
        }
        assert.equal(await selection('[data-pair-retry-model="2"] select'), backupId);
        const old = await send('[data-pair-retry-send="2"]', {summary: 'Keys', suggestions: [keys]});
        assert.equal(old.model, 'writer-backup');
        assert.match(old.messages[1].content, /Only the dock keys/);
        assert.equal(await run(() => !!document.querySelector('[data-pair-omitted]')), false);
      } else {
        // Simulate a formerly valid option disappearing before a lock refresh.
        const retryPicker = '[data-pair-retry-model="2"] select';
        await run(sel => document.querySelector(sel).add(new Option('Retired', 'retired')), retryPicker);
        await select(retryPicker, 'retired');
        await click('[data-pair-lock="0"]');
        assert.equal(await selection(retryPicker), 'retired');
        assert.equal(await run(sel => document.querySelector(sel).selectedOptions[0].disabled, retryPicker), true);
        const before = requests.length;
        await click('[data-pair-retry-omitted="2"]');
        await wait(() => !NIJANStudio.running() && [...document.querySelectorAll('.toast-message')]
          .some(el => el.textContent.includes('配置已不存在')), 'missing retry profile refused');
        assert.equal(requests.length, before);
        await click('[data-pair-lock="0"]');
        await select(retryPicker, backupId);
        await click('[data-pair-retry-options="2"] > summary');
      }
      await input('[data-pair-followup]', 'Now polish the description.');
      await send('[data-pair-refine]', omit(description));
      await click('[data-pair-omitted] > summary');
      assert.equal(await selection('[data-pair-retry-note="2"]'), '');
      assert.equal(await run(() => document.querySelector('[data-pair-retry-options="2"]').open), false);
      const fresh = await send('[data-pair-retry-omitted="2"]', {summary: 'Portrait', suggestions: [description]});
      assert.equal(fresh.model, 'writer-primary');
      assert.equal(paths.at(-1), '/v1/chat/completions');
      assert.doesNotMatch(JSON.stringify(fresh), /Only the dock keys/);
      assert.deepEqual(JSON.parse(fresh.messages[1].content).rewrite.changes, [{target: 'character', id: 0, field: 'description'}]);
    }

    // R11: an untouched retry follows the panel. An explicit choice (even '') belongs to this omission.
    const mainModel = '[data-pair-panel] [data-studio-request] select';
    const retryModel = '[data-pair-retry-model="2"] select', retryNote = '[data-pair-retry-note="2"]';
    for (const [from, to, override] of [
      ['', backupId], [backupId, ''], [primaryId, backupId], [backupId, primaryId],
      [primaryId, '', backupId], [primaryId, backupId, ''],
    ]) {
      await select(mainModel, from);
      await send('[data-pair-action=revise]', omit(description));
      await click('[data-pair-omitted] > summary');
      await click('[data-pair-retry-options="2"] > summary');
      await wait(s => !!document.querySelector(s), 'opened retry model', retryModel);
      assert.equal(await selection(retryModel), from);
      if (override !== undefined) await select(retryModel, override);
      await input(retryNote, 'Review only the portrait.');
      await select(mainModel, to);
      const expected = override ?? to, backup = expected === backupId;
      assert.equal(await selection(retryModel), expected, 'retry recipient after changing the main model');
      assert.equal(await selection(retryNote), 'Review only the portrait.');
      assert.equal(await run(() => document.querySelector('[data-pair-retry-options="2"]').open), true);
      if (override === backupId) {
        // Remove the target from the live menu without rebuilding the report or destroying the draft.
        const before = requests.length;
        const missing = await run(async (id, selector) => {
          const list = NIJANModel.listProfiles;
          try {
            NIJANModel.listProfiles = () => list().filter(row => row.id !== id);
            NIJANStudio.paintConnection();
            const option = document.querySelector(selector).selectedOptions[0];
            await document.querySelector('[data-pair-retry-send="2"]').onclick();
            return [option.value, option.disabled, [...document.querySelectorAll('.toast-message')]
              .some(el => el.textContent.includes('配置已不存在'))];
          } finally {
            NIJANModel.listProfiles = list;
            NIJANStudio.paintConnection();
          }
        }, backupId, retryModel);
        assert.deepEqual(missing, [backupId, true, true]);
        assert.equal(requests.length, before);
        assert.equal(await run(s => document.querySelector(s).selectedOptions[0].disabled, retryModel), false);
      }
      const button = to === '' ? '[data-pair-retry-omitted="2"]' : '[data-pair-retry-send="2"]';
      const wire = await send(button, {summary: 'Portrait', suggestions: [description]});
      assert.equal(wire.model, backup ? 'writer-backup' : 'writer-primary');
      assert.equal(paths.at(-1), backup ? '/v1/other/chat/completions' : '/v1/chat/completions');
      assert.match(JSON.parse(wire.messages[1].content).followUpInstruction, /Review only the portrait/);
      assert.equal(await run(() => NIJANModel.profiles().find(p => p.active).id), primaryId);
    }
    await select(mainModel, '');
    console.log('R11: six retry routes matched their visible profiles and notes. Missing target refused without a request.');

    // R11: numeric manuscript ID, string citation ID. Six dropped repeats must survive a real reload.
    const advice = {...description, sources: [{...description.sources[0], id: '0'}], changes: []};
    const prefix = '{"summary":"Review","suggestions":[' + JSON.stringify(advice) + ',{"title":"Cut';
    const resume = '[data-failed-recovery] [data-continue-output]';
    responses.push(chat(prefix, 'length'));
    await click('[data-pair-action=advice]');
    await wait(s => !NIJANStudio.running() && !!document.querySelector(s), 'advice truncated', resume);
    const adviceId = await run(s => document.querySelector(s).dataset.continueOutput, resume);
    for (let i = 0; i < 6; i++) {
      const before = requests.length;
      responses.push(sseDrop(prefix));
      await click(resume);
      await poll(() => requests.length === before + 1, 'repeated advice sent');
      await wait(() => !NIJANStudio.running(), 'repeated advice interrupted');
      assert.equal(await run(() => NIJANModel.history().at(-1).output), prefix);
    }
    await reload();
    await wait(s => !!document.querySelector(s), 'advice recovery restored', resume);
    assert.deepEqual(await run((s, id) => {
      const go = document.querySelector(s), row = NIJANModel.history().find(r => r.id === id);
      return [go.dataset.continueOutput, go.disabled, row.recovery.round, !!row.recovery.nextId,
        NIJANCreationOutput.salvage(row).count];
    }, resume, adviceId), [adviceId, false, 0, false, 1]);
    const beforeSalvage = requests.length;
    await click('[data-failed-recovery] [data-salvage-output]');
    await wait(() => !NIJANStudio.running() && !!document.querySelector('[data-pair-advice]'), 'advice salvaged');
    assert.equal(await run(() => document.querySelectorAll('[data-pair-advice]').length), 1);
    assert.equal(requests.length, beforeSalvage);
    console.log('R11: six mixed-ID drops, reload at round 0, continuation enabled and one offline suggestion.');

    // 4. Constant entry keys: [] manual preview edit succeeds while constant, and toggling constant off blocks atomic commit.
    await run(async () => {
      const lib = structuredClone(TAUI.state.lib);
      lib.worldBooks[0].entries[0].constant = true;
      await TAUI.commitLibrary(TAStore.verify(lib), [], false);
    });
    responses.push(chat({
      summary: 'Clear constant keys and update scenario.',
      suggestions: [{
        title: 'Constant keys cleanup', advice: 'Constant entry needs no primary keys.',
        sources: [
          {target: 'entry', id: 0, field: 'content', quote: 'Quiet velvet study.'},
          {target: 'character', id: 0, field: 'scenario', quote: 'Candlelit study.'},
        ],
        changes: [
          {target: 'entry', id: 0, field: 'keys', value: []},
          {target: 'character', id: 0, field: 'scenario', value: 'Morning light.'},
        ],
      }],
    }));
    await click('[data-pair-action=revise]');
    await wait(() => !NIJANStudio.running() && [...document.querySelectorAll('[data-plan]')].some(el => el.textContent.includes('Constant keys cleanup')), 'constant preview ready');
    const constPlanId = await run(() => {
      const plans = [...document.querySelectorAll('[data-plan]')];
      return plans.find(el => el.textContent.includes('Constant keys cleanup'))?.dataset.plan;
    });
    assert.ok(constPlanId, 'constant preview plan mounted');
    // Manual edit of keys: [] saves cleanly while entry is constant.
    await click(`[data-plan="${constPlanId}"] [data-edit-operation]`);
    await wait(() => !!document.querySelector('[data-save-operation]'), 'manual editor open');
    await click('[data-save-operation]');
    await wait(() => !document.querySelector('[data-operation-editor]'), 'manual edit saved cleanly');
    // Toggle constant off before apply -> atomic commit must fail and preserve both keys and scenario!
    await run(async () => {
      const lib = structuredClone(TAUI.state.lib);
      lib.worldBooks[0].entries[0].constant = false;
      await TAUI.commitLibrary(TAStore.verify(lib), [], false);
    });
    await click(`[data-plan="${constPlanId}"] [data-apply]`);
    await wait(() => Array.from(document.querySelectorAll('.toast'), el => el.textContent).some(t => /改变|重新审阅/.test(t)), 'stale constant rejected');
    assert.deepEqual(await run(() => ({
      constant: TAUI.state.lib.worldBooks[0].entries[0].constant,
      keys: TAUI.state.lib.worldBooks[0].entries[0].keys,
      scenario: TAUI.state.lib.characters[0].scenario,
    })), {constant: false, keys: ['study'], scenario: 'Candlelit study.'});

    // 5. Total validation failure records localized message in System Messages instead of raw 'pair.invalidValue'.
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

    // A thought-only failure has no continuation. Both the live workbench and
    // its history should edit the one-off B profile without another request.
    const priorModel=await selection(mainModel), beforeThought=requests.length;
    await run(async id=>{NIJANModel.save({reasoningEffort:'high'},id);await NIJANModel.flushCredentials();},backupId);
    await select(mainModel,backupId);
    responses.push({choices:[{message:{reasoning_content:'Plan only',content:''},finish_reason:'length'}]});
    await click('[data-pair-action=revise]');
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-failed-recovery] [data-lower-effort]'),'reasoning-only actions');
    assert.equal(requests.length,beforeThought+1);
    assert.equal(requests.at(-1).model,'writer-backup');
    const thought=await run(()=>{
      const record=NIJANModel.history().at(-1);
      const row=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).find(item=>item.taskId===record.id);
      return {id:record.id,profile:record.profileId,empty:record.emptyReason,code:record.errorCode,
        recovery:!!record.recovery,message:row.id,settings:row.settings,storedTarget:Object.hasOwn(row,'profileId')};
    });
    assert.equal(thought.profile,backupId);assert.equal(thought.empty,'reasoning');
    assert.equal(thought.code,'incomplete-output');assert.equal(thought.recovery,false);
    assert.ok(thought.settings && !thought.storedTarget);
    const checkFocus=async field=>{
      await wait(id=>document.activeElement?.id===id,'targeted field '+field,field);
      assert.equal(await selection('#model-id'),'writer-backup');
      await closeSettings();
    };
    await click('.toast-error[data-message-id="'+thought.message+'"] .toast-action:not([data-toast-details])');
    await checkFocus('set-reasoning');
    await run(id=>TASystemMessagePanel.open(id),thought.message);
    await click('[data-message-card][data-expanded=true] [data-message-settings]');
    await checkFocus('set-reasoning');
    await click('[data-failed-recovery] [data-open-output-settings]');
    await checkFocus('model-max-output');
    await showHistory(thought.id);
    const wording=new Set();
    for(const lang of ['en','ja','ru','ko','th','zh']){
      const labels=await run(lang=>{
        TAI18n.save({lang});window.dispatchEvent(new Event('nijan-task'));
        const host=document.querySelector('[data-task-recovery] [data-reasoning-recovery]');
        return [host.querySelector('p').textContent,host.querySelector('[data-lower-effort]').textContent,
          host.querySelector('[data-open-reasoning-settings]').textContent,host.querySelector('[data-open-output-settings]').textContent];
      },lang);
      assert.ok(labels.every(label=>label && !/\{level\}|undefined|model\./.test(label)));
      assert.match(labels[1],/medium/);
      if(lang==='zh')assert.match(labels[0],/用尽.*上限.*正文/);
      wording.add(labels.join('|'));
    }
    assert.equal(wording.size,6);
    await click('[data-task-recovery] [data-open-reasoning-settings]');
    await checkFocus('set-reasoning');
    await showHistory(thought.id);
    await click('[data-task-recovery] [data-lower-effort="medium"]');
    await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>/已将推理强度设为.*medium.*手动重试/.test(el.textContent)),'saved local effort');
    assert.deepEqual(await run(id=>[NIJANModel.load(id).reasoningEffort,NIJANModel.load().reasoningEffort,
      NIJANModel.profiles().find(p=>p.active).id,NIJANModel.history().at(-1).reasoningEffort,
      document.querySelector('[data-failed-recovery] [data-lower-effort]')?.dataset.lowerEffort],backupId),
      ['medium','none',primaryId,'high','low']);
    await run(async id=>{NIJANModel.save({reasoningEffort:'none'},id);await NIJANModel.flushCredentials();},backupId);
    assert.equal(await run(()=>!!document.querySelector('[data-task-recovery] [data-lower-effort]')),false);
    await select(mainModel,priorModel);
    assert.equal(requests.length,beforeThought+1);
    console.log('Reasoning-only length stop: six locales, targeted settings and lower effort on B, no automatic retry.');

    // R8: a history choice of '' overrides an explicit B, including across a settings repaint.
    const cutOnBackup = async name => {
      responses.push(chat(cutPrefix.replace('Velvet Court', name), 'length'));
      const id = await run(async (profileId, brief) => {
        try { await NIJANModel.runTask('create:world', {brief}, {profileId}); }
        catch (error) { if (error.code !== 'incomplete-output') throw error; }
        const row = NIJANModel.history().at(-1);
        if (row.recovery?.profileId === profileId) return row.id;
      }, backupId, name);
      assert.ok(id);
      await showHistory(id);
      assert.equal(await selection(historyPicker), backupId);
      return id;
    };
    const finishBook = name => ({world: {name, entries: [{comment: 'Garden', content: 'Moonlit roses.'}]}});
    const reverse = await cutOnBackup('Reverse');
    await select(historyPicker, '');
    await click(historyAdjust);
    assert.equal(await selection('#model-id'), 'writer-primary');
    await click('[data-output-preset="32768"]');
    await click('#set-json');
    await closeSettings();
    await showHistory(reverse);
    assert.equal(await selection(historyPicker), '');
    const followed = await send(historyContinue, finishBook('Reverse'));
    assert.equal(followed.model, 'writer-primary');
    assert.equal(followed.max_completion_tokens, 32768);
    assert.equal(await run(id => NIJANModel.load(id).maxOutputTokens, backupId), 0);

    // A stale explicit id is not the global choice, even if the settings API is called directly.
    assert.deepEqual(await run(() => {
      TAUI.openSettings({profileId: 'removed'});
      let code;
      try { TAModelSettingsPanel.mount(document.createElement('div'), {profileId: 'removed'}); }
      catch (error) { code = error.code; }
      return [!!document.querySelector('#modal-root.show'), NIJANModel.load().maxOutputTokens, code];
    }), [false, 32768, 'profile-missing']);

    // Rebuild only this fixture's isolated connections. Leave the real archived B record intact.
    const other = await cutOnBackup('Another book');
    const orphan = await cutOnBackup('Orphan');
    await run(async () => {
      await NIJANStudio.flushPersist();
      await NIJANModel.flushCredentials();
      localStorage.setItem('nijan-model', '{');
    });
    await reload();
    await wait(() => NIJANModel.credentialStatus().recoveryKind === 'rebuild', 'rebuild available');
    await run(() => TAUI.openSettings());
    await click('#model-key-rebuild');
    await click('#model-key-rebuild-confirm');
    await wait(() => !NIJANModel.credentialStatus().locked && document.querySelector('#add-profile')?.disabled === false, 'rebuilt');
    await closeSettings();
    await run(async url => {
      NIJANModel.save({providerId: 'custom', protocol: 'chat', baseUrl: url, key: 'r6-key-a',
        model: 'writer-restored', contextWindow: 128000, reasoningEffort: 'none'});
      await NIJANModel.flushCredentials();
    }, base);
    await showHistory(orphan);
    assert.equal(await selection(historyPicker), backupId);
    assert.deepEqual(await run((picker, adjust) => {
      const option = document.querySelector(picker).selectedOptions[0], button = document.querySelector(adjust);
      button.click();
      return [NIJANModel.profiles().length, option.disabled, option.textContent, button.disabled, button.title,
        !!document.querySelector('#modal-root.show'), NIJANModel.load().maxOutputTokens];
    }, historyPicker, historyAdjust), [1, true, '模型配置已失效', true, '本次选择的模型配置已不存在，请重新选择。', false, 0]);
    const count = requests.length;
    await click(historyContinue);
    await wait(() => [...document.querySelectorAll('.toast-message')].some(el => el.textContent.includes('配置已不存在')), 'choose another profile');
    assert.equal(requests.length, count);
    await select(historyPicker, '');
    await click(historyAdjust);
    assert.equal(await selection('#model-id'), 'writer-restored');
    await click('#set-json');
    await closeSettings();
    await showHistory(orphan);
    assert.equal(await selection(historyPicker), '');
    const recovered = await send(historyContinue, finishBook('Orphan'));
    assert.equal(requests.length, count + 1);
    assert.equal(recovered.model, 'writer-restored');
    assert.deepEqual(await run(() => TAStudioDrafts.pending().find(({plan}) =>
      plan.result?.world?.name === 'Orphan')?.plan.result.world.entries.map(e => e.comment)), ['Foyer', 'Garden']);
    // A second profile must not silently resolve another stale B record either.
    await run(async () => {
      const active = NIJANModel.profiles().find(row => row.active).id;
      NIJANModel.newProfile('Spare');
      NIJANModel.selectProfile(active);
      await NIJANModel.flushCredentials();
    });
    await showHistory(other);
    assert.equal(await selection(historyPicker), backupId);
    assert.equal(await run(s => document.querySelector(s).disabled, historyAdjust), true);
    const restoredId = await run(() => NIJANModel.profiles().find(row => row.active).id);
    await select(historyPicker, restoredId);
    await click(historyAdjust);
    assert.equal(await selection('#model-id'), 'writer-restored');
    await closeSettings();
    await run(() => { TACreativeRecovery.clear(); TAUI.renderStage(); });
    await showHistory(other);
    assert.equal(await selection(historyPicker), backupId, 'clearing the library forgets temporary targets');
    assert.equal(await run(s => document.querySelector(s).disabled, historyAdjust), true);
    assert.equal(responses.length, 0);
    assert.deepEqual(external, []);
    assert.deepEqual(violations, []);
    console.log('Release R6 UI: max-output card & presets, preserved recovery on safety-blocked + model switch, retryOmitted context/model/note, localized pair.invalidValue. External requests: 0. Console errors: 0.');
    console.log('Release R8 UI: new omission isolation, shared continuation target, explicit follow-global and single-profile rebuild passed.');
  } finally {
    if (api.isAttached()) api.detach();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
