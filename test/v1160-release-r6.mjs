import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {uiRuns} from '../scripts/test-ui.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const chat = (content, finish_reason = 'stop', usage) => ({
  choices: [{message: {content: typeof content === 'string' ? content : JSON.stringify(content)}, finish_reason}],
  ...(usage && {usage}),
});

function fixture(stored = {
  protocol: 'chat',
  providerId: 'custom',
  baseUrl: 'https://fixture.invalid/v1',
  model: 'writer',
  key: 'r6-fixture-key',
  reasoningEffort: 'auto',
}, extraPrefs = {}) {
  const storage = new Map([['nijan-model', JSON.stringify(stored)]]);
  const calls = [], queue = [], translations = {}, templates = {};
  const prefs = {lang: 'zh', adult: true, replyLength: 'medium', replyChars: 600, ...extraPrefs};
  const events = new EventTarget();
  const env = vm.createContext({
    console, structuredClone, crypto: webcrypto, AbortController, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, URL, atob, btoa, Response, ReadableStream, Uint8Array, Event, CustomEvent,
    addEventListener: (...args) => events.addEventListener(...args),
    removeEventListener: (...args) => events.removeEventListener(...args),
    dispatchEvent: e => events.dispatchEvent(e),
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
    TAI18n: {
      prefs,
      add(phrases, tpl) {
        Object.assign(translations, phrases || {});
        Object.assign(templates, tpl || {});
      },
      t(key, vars = {}) {
        const lang = prefs.lang || 'zh';
        const template = (lang === 'zh' ? templates[key]?.zh : (translations[key]?.[lang] || templates[key]?.[lang])) ||
          (lang === 'zh' ? key : translations[key]?.[lang] || key);
        return String(template).replace(/\{(\w+)\}/g, (m, name) => vars?.[name] ?? m);
      },
    },
    fetch: async (url, init) => {
      calls.push({url, body: init.method === 'GET' ? null : JSON.parse(init.body)});
      assert.ok(queue.length, 'unexpected fetch call ' + calls.length);
      const next = queue.shift();
      return next instanceof Response ? next : Response.json(next);
    },
  });
  for (const name of [
    'prompt-presets', 'formats', 'store', 'png', 'st-bundle', 'st-sync-merge', 'context-tools',
    'library-actions', 'entry-impact', 'authoring-preview', 'organize', 'pair-review', 'linked-review',
    'personas', 'writing-references', 'work-outcomes', 'ai-tasks', 'creative-dialogue',
    'creation-output', 'creation-records', 'creation', 'model-providers', 'model-status-phrases',
    'recovery-phrases', 'model',
  ]) {
    vm.runInContext(read('js/' + name + '.js'), env, {filename: name + '.js'});
  }
  const lib = env.TAStore.emptyLibrary();
  env.TAUI = {state: {lib, route: 'studio'}, t: (k, v) => env.TAI18n.t(k, v)};
  const history = env.TASystemMessages.create();
  events.addEventListener('nijan-task', e => history.task(e.detail));
  return {
    env, lib, model: env.NIJANModel, ai: env.NIJANAI, pair: env.TAPairReview,
    providers: env.TAModelProviders, calls, queue, prefs, translations, templates, history,
    last: () => env.NIJANModel.history().at(-1),
  };
}

test('UI shards partition the full schedule once and keep every restart pair in order', () => {
  const all = uiRuns([]), shards = [1, 2, 3, 4].map(i => uiRuns(['--shard', i + '/4']));
  assert.deepEqual(shards.flat().sort(), all.slice().sort());
  assert.equal(new Set(all.map(([phase]) => phase)).size, all.length);
  const entries = Map.groupBy(all, ([, entry]) => entry);
  let index = 0;
  for (const [entry, group] of entries) {
    assert.deepEqual(shards[index++ % 4].filter(([, file]) => file === entry), group);
  }
  for (const name of ['first-card', 'v1140-wave1', 'v1160-batch16c']) {
    assert.deepEqual(uiRuns([name]).map(([phase]) => phase), [name, name + '-restart']);
  }
  assert.deepEqual(uiRuns(['--shard=2/4', '--force-prefers-reduced-motion']), shards[1]);
  for (const args of [['--shard'], ['--shard=0/4'], ['--shard=2/1'], ['--shard=-1/4'], ['--shard=1/0'],
    ['--shard=1/2/3'], ['--shard', 'a/b'], ['--shard=1/4', '--shard=2/4'], ['first-card', '--shard=1/4']])
    assert.throws(() => uiRuns(args), /shard/);
});

test('unknown context permits automatic long pair planning but a stripped cap or a small known window blocks it', async () => {
  const {env, model, pair, providers, queue, calls, history} = fixture();
  const card = {id: 0, name: 'Pilot', description: '海'.repeat(9000)};
  const ctx = {...pair.manuscripts(card, null), intent: 'revise', instruction: 'Polish', language: 'zh'};
  const selection = {};
  assert.ok(providers.estimatePayload(card.description) > 10316);
  assert.equal(env.TAPairBatchPanel.wants(selection, ctx), true);
  assert.equal(model.requestLimit(), 350000);
  queue.push(chat({summary: 'Review', groups: [{title: 'One', rationale: 'Style', cardFields: ['description'],
    entryIds: [], allowAddEntries: false}]}));
  await env.TAPairBatchPanel.plan(selection, ctx, undefined, [], (_, op) => op(new AbortController().signal, () => true),
    () => true, () => true);
  assert.equal(selection.batch.snapshot.status, 'awaiting_confirm');
  assert.equal(calls.length, 1);
  assert.ok(JSON.stringify(calls[0].body).includes(card.description));
  queue.push(Response.json({error: {message: 'max_completion_tokens unsupported'}}, {status: 400}));
  await assert.rejects(model.runTask('pair-review:plan', ctx), {code: 'budget-uncertain'});
  assert.equal(calls.length, 2);
  model.save({contextWindow: 8192});
  await assert.rejects(model.runTask('pair-review:plan', ctx), {code: 'budget-exceeded'});
  assert.equal(calls.length, 2);
  assert.deepEqual(plain(history.list().slice(0, 2).map(row => row.settings)), [true, true]);
  assert.equal(history.task({id: 'unrelated', status: 'error', errorCode: 'bad-output'}).settings, false);
});

test('blueprint shrinking releases input capacity without weakening sample and known-window guards', () => {
  const {providers: p} = fixture();
  const report = (task, measuredInputTokens, cap, capabilities = {manual: 0, context: 0}) =>
    p.checkRequestBudget({protocol: 'chat', task, measuredInputTokens, body: {max_tokens: cap}, capabilities});
  const outline = 'world-blueprint:outline', entry = 'world-blueprint:entry';
  for (const task of [outline, entry, 'world-blueprint:entry-continue']) {
    assert.equal(report(task, 10000, 8192).fits, true);
    assert.equal(report(task, 10000, 0).status, 'pause');
    assert.equal(report(task, 10000, 8192, {context: 16384}).fits, false);
  }
  const large = report(outline, 119000, p.outlineAllowance(12));
  assert.equal(large.windowTokens, 131072);assert.equal(large.status, 'shrink');
  assert.equal(report(outline, 119000, p.outlineAllowance(p.outlineBatch(12))).fits, true);
  const reduced = p.smallerEntryLimit(report(entry, 119000, 16384));
  assert.ok(reduced >= 4096 && reduced < 16384);
  assert.equal(report(entry, 119000, reduced).remainingTokens, 0);
  assert.equal(report('pair-review:plan', 20000, 8192).windowTokens, null);
  assert.equal(report('pair-review:plan', 20000, 8192, {context: 16384}).fits, false);
  assert.equal(report('first-card:draft', 9000, 4096).windowTokens, 12288);
  assert.equal(report('first-card:draft', 9000, 4096).fits, false);
  assert.equal(report('first-card:draft', 1000, 0).status, 'pause');
});

test('large unknown-window blueprints plan every slot and shrink the wire reply at the 128K boundary', async () => {
  const {env, model, lib, providers} = fixture();
  vm.runInContext(read('js/record-edits.js'), env);
  env.TALibraryDB = {identity: () => 'blueprint', database: () => null};
  model.save({contextWindow: 0, maxOutputTokens: 65536, reasoningEffort: 'none'});
  const bp = env.TAWorldBlueprint, sent = [];
  const rows = Array.from({length: 12}, (_, id) => ({id, category: 'Port', comment: 'Port ' + id, constant: false,
    keys: ['pier' + id], position: 'before_char', depth: 4, order: id, length: 'deep', summary: 'Tide'}));
  const project = bp.project({title: 'Bay', overview: '海'.repeat(84000), rows});
  env.fetch = async (_, {body}) => {
    const wire = JSON.parse(body), {reference, current} = JSON.parse(wire.messages.at(-1).content);
    sent.push({current, cap: wire.max_completion_tokens, input: providers.estimatePayload(body)});
    assert.equal(reference.directory.length, rows.length);
    assert.equal(reference.overview, project.overview);
    const reply = current.stage === 'outline'
      ? {rows: reference.directory.slice(current.offset, current.offset + current.count)}
      : {content: 'Completed'};
    return Response.json(chat(reply));
  };
  await bp.outline(project, lib);
  assert.ok(sent[0].current.count < 12);
  assert.equal(sent.reduce((n, row) => n + row.current.count, 0), 12);
  for (const row of project.rows.slice(0, -1))Object.assign(row, {state: 'done', content: 'Earlier'});
  await bp.queue(project, () => lib).run();
  assert.equal(project.rows.at(-1).content, 'Completed', project.rows.at(-1).error);
  assert.ok(sent.at(-1).cap >= 4096 && sent.at(-1).cap < 16384);
  for (const {input, cap} of sent)assert.ok(input > 8000 && input + Math.ceil(input * .05) + cap <= 131072);
});

test('Studio offers the failed profile window setting only when budget preflight received no answer', async () => {
  const {env} = fixture();
  let toast, opened, record;
  Object.assign(env.TAUI, {toast: (_, options) => { toast = options; }, openSettings: opts => { opened = opts; }});
  Object.assign(env, {TALibraryDB: {identity: () => 'lib'}, sessionStorage: {setItem() {}}, queueSession() {},
    document: {getElementById: () => null, querySelectorAll: () => []}, NIJANModel: {recordFor: () => record}});
  const execute = vm.runInContext('const root=globalThis;\n' + read('src/studio/state.js') +
    '\nstudioSession.state={...initial(),mode:"edit"};execute', env);
  for (const code of ['budget-uncertain', 'budget-exceeded']) {
    for (record of [undefined, {id: 'preflight'}, {id: 'partial', output: 'text'}, {id: 'reasoning', reasoning: 'note'}]) {
      await execute('Review', () => { throw Object.assign(Error('Limit'), {code}); }, '', 'other');
      assert.equal(toast.taskId, record?.id);
      if (record?.output || record?.reasoning)assert.equal(toast.action.label, '原始结果（排查用）');
      else {
        assert.equal(toast.action.label, '打开模型设置');
        opened = null;toast.action.onClick();
        assert.deepEqual(plain(opened), {focus: 'model-window', profileId: 'other'});
      }
    }
  }
});

test('reasoning-only failures offer the actual profile in Studio and a settings route in system messages',async()=>{
  const {env,history}=fixture();
  let toast,opened,record;
  Object.assign(env.TAUI,{toast:(_,options)=>{toast=options;},openSettings:opts=>{opened=opts;}});
  Object.assign(env,{TALibraryDB:{identity:()=>'lib'},sessionStorage:{setItem(){}},queueSession(){},
    document:{getElementById:()=>null,querySelectorAll:()=>[]},NIJANModel:{recordFor:()=>record}});
  const execute=vm.runInContext('const root=globalThis;\n'+read('src/studio/state.js')+
    '\nstudioSession.state={...initial(),mode:"edit"};execute',env);
  for(const code of ['empty-output','incomplete-output']){
    record={id:code,status:'error',errorCode:code,profileId:'specific',emptyReason:'reasoning',output:'',reasoning:'Plan'};
    const row=history.task(record);
    assert.equal(row.settings,true);
    assert.equal(JSON.stringify(row).includes('specific'),false);
    await execute('Review',()=>{throw Object.assign(Error('Plan'),{code});},'','other');
    assert.equal(toast.settings,true);assert.equal(toast.action.label,'调整推理强度');
    toast.action.onClick();
    assert.deepEqual(plain(opened),{focus:'set-reasoning',profileId:'specific'});
  }
  record=undefined;
  await execute('Review',()=>{throw Object.assign(Error('Plan'),{suggestLowerEffort:true});},'','other');
  toast.action.onClick();assert.deepEqual(plain(opened),{focus:'set-reasoning',profileId:'other'});
  assert.equal(history.task({id:'bad',status:'error',errorCode:'bad-output'}).settings,false);
});

test('R10-P3-01 pending refine receipts settle independently of the shared active session pointer', async () => {
  for (const scenario of ['background', 'active', 'changed-before', 'changed-during']) {
    const {env, lib} = fixture(), pointer = 'quilvori.creation.active.v1', receipts = new Map();
    env.sessionStorage = {getItem: key => receipts.get(key) ?? null, setItem: (key, value) => receipts.set(key, value)};
    env.TALibraryDB = {identity: () => 'lib'};
    vm.runInContext(read('src/storage/creation-sessions-panel.js'), env);
    const panel = env.TACreationSessionsPanel, pending = Promise.withResolvers();
    const stamp = '2026-06-01T00:00:00.000Z', project = {id: 0, stamp}, refineProject = {id: 'pair'};
    const s = {project, refineProject, active: 'refineProject'}, ctx = {state: s, historyEpoch: 1};
    const slot = row => row.active, payload = {id: 'pair', title: 'Refine'};
    const durable = {...payload, updatedAt: '2026-06-01T00:00:01.000Z'};
    env.TACreationSessions = {normalize: row => row, save: () => pending.promise, reopen: async id => {
      if (scenario === 'changed-during')env.localStorage.setItem(pointer, 'other');
      return {session: id === 0 ? {id: 0, updatedAt: stamp} : durable};
    }};
    env.localStorage.setItem(pointer, '0');
    const write = panel.commitQueued(ctx, s, refineProject, payload, pointer, slot, 1, 'lib', assert.fail);
    const restored = plain(s);
    if (scenario === 'background')restored.active = 'project';
    if (scenario === 'changed-before')env.localStorage.setItem(pointer, 'other');
    ctx.historyEpoch++;
    await panel.restorePointer(ctx, lib, restored, pointer, slot, assert.fail);
    pending.resolve(durable);await write;
    const receipt = JSON.parse(receipts.get(pointer));
    assert.equal(receipt.refineProject.pending, undefined);
    assert.equal(receipt.refineProject.stamp, durable.updatedAt);
    assert.equal(restored.refineProject.stamp, durable.updatedAt);
    assert.equal(receipt.project.stamp, stamp);
    assert.equal(env.localStorage.getItem(pointer), scenario === 'active' ? 'pair' : scenario === 'background' ? '0' : 'other');
  }
});

test('shared draft separation waits for this tab’s view save and still rejects a newer peer revision', async () => {
  for (const scenario of ['pending', 'debounced', 'peer', 'switched']) {
    const {env} = fixture(), gate = Promise.withResolvers();
    env.TALibraryDB = {identity: () => 'lib'};
    vm.runInContext(read('src/storage/creation-sessions-panel.js'), env);
    const panel = env.TACreationSessionsPanel, meta = {id: 0, stamp: 'before'};
    const s = {project: meta, plans: [], creationBatchId: 0};
    const ctx = {state: s, historyEpoch: 1, revision: 1, sessionDirty: scenario === 'debounced'};
    let live = {id: 0, updatedAt: 'before', messages: []}, writes = 0;
    env.TACreationSessions = {
      normalize: row => row, get: async () => live,
      async save(row, expected) {
        assert.equal(expected, live.updatedAt);
        live = {...row, updatedAt: ++writes === 1 ? 'view' : 'split'};
        if (writes === 1)await gate.promise;
        return live;
      },
    };
    const flushPersist = () => {
      ctx.sessionDirty = false;
      return ctx.pendingSession ??= panel.commitQueued(ctx, s, meta, live, 'ptr', () => 'project', 1, 'lib', assert.fail);
    };
    env.NIJANStudio = {flushPersist};
    if (!ctx.sessionDirty)flushPersist();
    if (scenario === 'peer')ctx.pendingSession.then(() => { live = {...live, updatedAt: 'peer'}; });
    const action = panel.separate(ctx, s, meta, next => ({id: 0, drafts: {creationBatchId: next.creationBatchId}}));
    if (scenario === 'switched')ctx.revision++;
    gate.resolve();
    if (scenario === 'peer' || scenario === 'switched') {
      await assert.rejects(action, scenario === 'peer' ? {code: 'session-conflict'} : /资料库已变化/);
      assert.equal(s.creationBatchId, 0);assert.equal(writes, 1);
    } else {
      assert.equal(await action, true);
      assert.equal(meta.stamp, 'split');assert.equal(writes, 2);assert.notEqual(s.creationBatchId, 0);
    }
  }
});

test('R6 Fix 1: blank maxOutputTokens omits artificial ceilings on long tasks and continuations across protocols and efforts', async () => {
  const protocols = [
    ['chat', 'max_completion_tokens', body => chat(body)],
    ['responses', 'max_output_tokens', body => ({status: 'completed', output_text: typeof body === 'string' ? body : JSON.stringify(body)})],
    ['gemini', 'maxOutputTokens', body => ({candidates: [{content: {parts: [{text: typeof body === 'string' ? body : JSON.stringify(body)}]}, finishReason: 'STOP'}]})],
    ['cohere', 'max_tokens', body => ({finish_reason: 'COMPLETE', message: {content: typeof body === 'string' ? body : JSON.stringify(body)}})],
  ];
  for (const [protocol, field, wrap] of protocols) {
    for (const effort of protocol === 'cohere' ? ['auto', 'none'] : ['auto', 'high', 'none']) {
      for (const contextWindow of [0, 128000]) {
        const {model, calls, queue, pair} = fixture({
          protocol, providerId: 'custom', baseUrl: 'https://fixture.invalid/v1',
          model: 'writer', key: 'r6-fixture-key', reasoningEffort: effort, contextWindow,
        });
        const card = {id: 0, name: 'Pilot', description: 'Night watch.'};
        const book = {id: 0, name: 'Harbor', entries: [{id: 0, comment: 'Pier', content: 'Low tide.', keys: ['pier']}]};
        const pairCtx = {...pair.manuscripts(card, book, null), intent: 'revise', instruction: 'Polish', language: 'zh'};
        const editCtx = {instruction: 'Polish', targets: [{target: 'character', id: 0, fields: ['description'], value: card}]};
        queue.push(
          wrap({world: {name: 'Harbor', entries: [{comment: 'Pier', content: 'Low tide.'}]}}),
          wrap({changes: [{target: 'character', id: 0, fields: {description: 'Dawn watch.'}}]}),
          wrap({summary: 'OK', suggestions: []}),
        );
        await model.runTask('create:world', {brief: 'Small book'});
        await model.runTask('edit', editCtx);
        await model.runTask('pair-review', pairCtx);
        for (const call of calls) {
          const params = protocol === 'gemini' ? call.body.generationConfig : call.body;
          assert.equal(params[field], undefined, `${protocol} ${effort} win=${contextWindow} should omit ${field}`);
        }
      }
    }
  }

  // Continuation also omits the artificial ceiling when maxOutputTokens is blank.
  const {model, calls, queue, last} = fixture({
    protocol: 'chat', providerId: 'custom', baseUrl: 'https://fixture.invalid/v1',
    model: 'writer', key: 'r6-fixture-key', reasoningEffort: 'none', contextWindow: 128000,
  });
  queue.push(
    chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'),
    chat({world: {name: 'Bay', entries: [{comment: 'Beacon', content: 'Second.'}]}}),
  );
  await assert.rejects(model.runTask('create:world', {brief: 'Small bay'}), {code: 'incomplete-output'});
  assert.equal(calls[0].body.max_completion_tokens, undefined);
  const {result} = await model.continueOutput(last());
  assert.equal(calls[1].body.max_completion_tokens, undefined);
  assert.deepEqual(plain(result.world.entries.map(e => e.comment)), ['Pier', 'Beacon']);
});

test('R6 Fix 1: small windows (<32K), Anthropic, and explicit limits still enforce caps; stripped cap on ordinary task does not false-pause', async () => {
  const {providers, model, calls, queue} = fixture({
    protocol: 'chat', providerId: 'custom', baseUrl: 'https://fixture.invalid/v1',
    model: 'writer', key: 'r6-fixture-key', contextWindow: 0, maxOutputTokens: 0,
  });
  // Small window < 32K protects half-window budget.
  const smallBody = providers.transportBody('chat', [{role: 'user', content: 'Write'}], model.load(),
    {task: 'create:world', reasoningEffort: 'none'}, true, 0, true, undefined, false, 16384);
  assert.equal(smallBody.max_completion_tokens, 8192);
  // Anthropic still emits required max_tokens.
  const claudeBody = providers.transportBody('anthropic', [{role: 'user', content: 'Write'}],
    {...model.load(), protocol: 'anthropic'}, {task: 'create:world', reasoningEffort: 'none'}, true, 0, true, undefined, false, 128000);
  assert.equal(claudeBody.max_tokens, 16384);
  // Non-scoped task whose output cap was stripped on retry still fits inside 131K safety window.
  const stripped = providers.checkRequestBudget({
    task: 'pair-review', protocol: 'chat', body: {messages: [{role: 'user', content: '短稿精修'}]},
    capabilities: {}, previousOutputCap: 16384,
  });
  assert.equal(stripped.outputCapOmitted, true);
  assert.equal(stripped.fits, true);
  // Scoped task with stripped cap and unknown window still pauses safely.
  const scoped = providers.checkRequestBudget({
    task: 'first-card:revise', protocol: 'chat', body: {messages: [{role: 'user', content: '短稿'}]},
    capabilities: {}, previousOutputCap: 2048,
  });
  assert.equal(scoped.fits, false);
  // Explicit manual cap still passes through verbatim.
  model.save({maxOutputTokens: 48000});
  queue.push(chat({character: {name: 'Pilot'}}));
  await model.runTask('create:character', {brief: 'Pilot'});
  assert.equal(calls[0].body.max_completion_tokens, 48000);
});

test('R6 Fix 2 & 3: continuations add fictional literary framing, support profile switching, and refresh adult tone on new profile', async () => {
  const saved = {
    active: 'strict',
    profiles: [
      {id: 'strict', name: 'Strict', config: {protocol: 'chat', baseUrl: 'https://fixture.invalid/v1', model: 'model-a', key: 'k1', profile: 'strict'}},
      {id: 'open', name: 'Open', config: {protocol: 'chat', baseUrl: 'https://fixture.invalid/v1', model: 'model-b', key: 'k2', profile: 'default'}},
    ],
  };
  const {model, calls, queue, last} = fixture(saved, {adult: true});
  // Round 0 truncates on strict profile (no adult tone in system prompt).
  queue.push(chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'));
  await assert.rejects(model.runTask('create:world', {brief: 'Adult dark fantasy'}), {code: 'incomplete-output'});
  const anchor = last();
  assert.doesNotMatch(calls[0].body.messages[0].content, /虚构成年角色/);

  // Round 1 fails with safety-blocked on strict profile: anchor remains untouched and reusable.
  queue.push({choices: [{message: {content: ''}, finish_reason: 'content_filter'}]});
  await assert.rejects(model.continueOutput(anchor), {code: 'safety-blocked'});
  assert.equal(anchor.recovery.nextId, undefined);
  assert.match(calls[1].body.messages[2].content, /【虚构故事手稿续写】/);
  assert.equal(calls[1].body.messages[0].content, calls[0].body.messages[0].content, 'same profile preserves cached system prompt');

  // Round 2 switches global active profile to open and passes profileId: '' ("follow global profile"):
  // must STILL refresh system prompt with adult literary tone (never reuse strict profile's cached prompt).
  model.selectProfile('open');
  queue.push(chat({world: {name: 'Bay', entries: [{comment: 'Lantern', content: 'Second.'}]}}));
  const {result} = await model.continueOutput(anchor, {profileId: ''});
  assert.equal(calls[2].body.model, 'model-b');
  assert.match(calls[2].body.messages[0].content, /虚构成年角色/);
  assert.match(calls[2].body.messages[2].content, /【虚构故事手稿续写】/);
  assert.deepEqual(plain(result.world.entries.map(e => e.comment)), ['Pier', 'Lantern']);

  // Fragment continuation also carries fictional literary framing in its user turn.
  queue.push(
    chat('{"character":{"name":"Cut', 'length'),
    chat('Name"}}'),
  );
  await assert.rejects(model.runTask('create:character', {brief: 'Story'}, {profileId: 'open'}), {code: 'incomplete-output'});
  const fragAnchor = last();
  const frag = await model.continueOutput(fragAnchor, {mode: 'fragment'});
  assert.equal(frag.result.character.name, 'CutName');
  assert.match(calls.at(-1).body.messages.at(-1).content, /【虚构故事手稿续写】/);
});

test('R6 Fix 3: retryOmitted omits duplicated value, adds literary framing, and Studio preserves session guidance', () => {
  const {pair, ai, lib} = fixture();
  const card = {id: 0, name: 'Seraphina', description: 'An adult noblewoman in a dark gothic novel.', tags: ['gothic']};
  const book = {id: 0, name: 'Velvet Court', entries: [{id: 0, comment: 'Ballroom', content: 'Intimate gothic romance scene.', keys: ['ballroom']}]};
  lib.characters = [card];
  lib.worldBooks = [book];
  const ctx = {...pair.manuscripts(card, book, null), intent: 'revise', instruction: 'Deepen atmosphere.', language: 'zh'};
  const raw = {
    summary: 'Two edits.',
    suggestions: [
      {title: 'Keep card', advice: 'Good.', sources: [{target: 'character', id: 0, field: 'description', quote: 'dark gothic'}],
        changes: [{target: 'character', id: 0, field: 'description', value: 'Revised gothic description.'}]},
      {title: 'Refine ballroom', advice: 'Refine dialogue.', sources: [{target: 'entry', id: 0, field: 'content', quote: 'missing quote'}],
        changes: [{target: 'entry', id: 0, field: 'content', value: 'REJECTED'}]},
    ],
  };
  const plan = ai.proposal(lib, 'pair-review', raw, ctx);
  const [omitted] = plan.result.omittedDetails;
  const retry = pair.retryOmitted(plan, omitted, 'Keep literary tone.', ctx);
  // rewrite.changes contains only the target address, never duplicating the full raw entry text.
  assert.deepEqual(plain(retry.rewrite.changes), [{target: 'entry', id: 0, field: 'content'}]);
  assert.equal(Object.hasOwn(retry.rewrite.changes[0], 'value'), false);
  // followUpInstruction carries explicit fictional literary local-revision framing and work title.
  assert.match(retry.followUpInstruction, /【虚构文学局部校订】/);
  assert.match(retry.followUpInstruction, /Seraphina \/ Velvet Court/);
  // retryEditOmission also carries fictional literary framing.
  const partialEditCtx = {bookId: 0, instruction: 'Refine', targets: [{target: 'entry', id: 0, fields: ['comment', 'content'], value: structuredClone(book.entries[0])}]};
  const partialEdit = ai.proposal(lib, 'edit', {changes: [{target: 'entry', id: 0, fields: {comment: 'Grand Ballroom', content: 42}}]}, partialEditCtx);
  const editRetry = ai.retryEditOmission(lib, partialEdit, partialEdit.omitted[0]);
  assert.match(editRetry.instruction, /【虚构文学局部校订】/);
});

test('R6 Fix 4: replacement allows empty arrays for optional array fields and record.error is localized without breaking thrown keys', async () => {
  const {pair, ai, lib, model, queue, last, history} = fixture();
  const card = {id: 0, name: 'Alder', description: 'Harbor pilot.', tags: ['old'], alternate_greetings: ['Hi']};
  const book = {
    id: 0, name: 'Almanac',
    entries: [
      {id: 0, comment: 'Rules', content: 'Always on.', keys: ['unused'], secondaryKeys: ['extra'], constant: true},
      {id: 1, comment: 'Pier', content: 'Selective entry.', keys: ['pier'], secondaryKeys: ['dock'], constant: false},
    ],
  };
  lib.characters = [card];
  lib.worldBooks = [book];
  const ctx = {...pair.manuscripts(card, book, null), intent: 'revise', instruction: 'Clean up redundant keywords and tags.', language: 'zh'};
  const valid = ai.validate('pair-review', {
    summary: 'Cleaned optional arrays.',
    suggestions: [{
      title: 'Clean optional arrays',
      advice: 'Remove redundant secondary keys, tags, and keys on constant entry.',
      sources: [
        {target: 'character', id: 0, field: 'description', quote: 'Harbor pilot.'},
        {target: 'entry', id: 0, field: 'content', quote: 'Always on.'},
        {target: 'entry', id: 1, field: 'content', quote: 'Selective entry.'},
      ],
      changes: [
        {target: 'character', id: 0, field: 'tags', value: []},
        {target: 'entry', id: 0, field: 'keys', value: []},
        {target: 'entry', id: 0, field: 'secondaryKeys', value: []},
        {target: 'entry', id: 1, field: 'secondaryKeys', value: []},
      ],
    }],
  }, ctx);
  assert.equal(valid.suggestions.length, 1);
  assert.equal(valid.omitted, undefined);

  // Non-constant entry keys: [] and alternate_greetings: [] are still rejected.
  assert.throws(() => ai.validate('pair-review', {
    summary: 'Bad clear',
    suggestions: [{
      title: 'Clear non-constant keys', advice: 'Oops',
      sources: [{target: 'entry', id: 1, field: 'content', quote: 'Selective entry.'}],
      changes: [{target: 'entry', id: 1, field: 'keys', value: []}],
    }],
  }, ctx), /pair\.invalidValue/);
  assert.throws(() => ai.validate('pair-review', {
    summary: 'Bad clear',
    suggestions: [{
      title: 'Clear greetings', advice: 'Oops',
      sources: [{target: 'character', id: 0, field: 'description', quote: 'Harbor pilot.'}],
      changes: [{target: 'character', id: 0, field: 'alternate_greetings', value: []}],
    }],
  }, ctx), /pair\.invalidValue/);

  // Validation error in model.runTask localizes record.error and System Messages (no raw pair.invalidValue).
  queue.push(chat({
    summary: 'Bad value',
    suggestions: [{
      title: 'Clear description', advice: 'Oops',
      sources: [{target: 'character', id: 0, field: 'description', quote: 'Harbor pilot.'}],
      changes: [{target: 'character', id: 0, field: 'description', value: ''}],
    }],
  }));
  await assert.rejects(model.runTask('pair-review', ctx), /pair\.invalidValue/);
  assert.equal(last().error, '模型建议清空栏位或写入了错误的格式，请重新拟稿。 · changes[0] · character / 0 / description');
  assert.doesNotMatch(last().error, /Harbor pilot|Oops|Clear description/);
  assert.doesNotMatch(last().error, /pair\.invalidValue/);
  const msg = history.list('ai').find(row => row.taskId === last().id);
  assert.ok(msg && !msg.error.includes('pair.invalidValue') && msg.error.includes('模型建议清空栏位'));
  assert.equal(msg.error,last().error);
});

test('R6 Fix 5: all new user-facing phrases have six matching translations with consistent placeholders', () => {
  const {translations, templates} = fixture();
  const keys = [
    '单次最大输出',
    '跟随接口',
    '快捷填入单次最大输出',
    '调整单次最大输出',
    '调整推理强度',
    '推理已用尽本次输出上限，没有生成正文。请降低推理强度或提高单次最大输出后手动重试。',
    '留空时由模型接口按原生上限输出；遇到截断可手动设为 32768 / 65536 或点下方快捷值。',
    '续写模型',
    '本轮续写未成功，已保留上一轮可恢复成果。可更换模型继续补全，或直接抢救已完成部分为草稿。',
    '调整模型或补充说明',
    '按以上设置重拟',
  ];
  for (const key of keys) {
    const row = translations[key];
    assert.ok(row, 'Missing phrase: ' + key);
    for (const lang of ['en', 'ja', 'ru', 'ko', 'th']) {
      assert.ok(typeof row[lang] === 'string' && row[lang].trim(), `Missing ${lang} for ${key}`);
    }
  }
  const tpl = templates['model.editingTargetProfile'];
  assert.ok(tpl, 'Missing template: model.editingTargetProfile');
  for (const lang of ['zh', 'en', 'ja', 'ru', 'ko', 'th']) {
    for(const key of ['model.lowerEffort','model.effortLowered']){
      assert.deepEqual(templates[key][lang].match(/\{[^}]+\}/g),['{level}'],key+' '+lang);
    }
    assert.ok(typeof tpl[lang] === 'string' && tpl[lang].includes('{name}'), `Missing {name} in ${lang}`);
  }
});

test('R7 Fix: stale constant toggle blocks atomic commit, focused retry/rewrite and editOperation respect constant keys: []', () => {
  const {pair, ai, lib} = fixture();
  for (const id of [0, '0']) {
    for (const quoteField of ['content', 'keys']) {
      const card = {id: 0, name: 'Seraphina', description: 'Gothic heroine.', scenario: 'Candlelit study.'};
      const book = {
        id: 0, name: 'Velvet Court',
        entries: [{id, comment: 'Study', content: 'Quiet velvet study.', keys: ['study'], secondaryKeys: ['extra'], constant: true}],
      };
      lib.characters = [card];
      lib.worldBooks = [book];
      const ctx = {...pair.manuscripts(card, book, null), intent: 'revise', instruction: 'Clean keys and scenario.', language: 'zh'};
      const quote = quoteField === 'content' ? 'Quiet velvet study.' : 'study';
      const raw = {
        summary: 'Joint edit.',
        suggestions: [{
          title: 'Clear constant keys and update scenario', advice: 'Constant entry needs no keys.',
          sources: [
            {target: 'entry', id, field: quoteField, quote},
            {target: 'character', id: 0, field: 'scenario', quote: 'Candlelit study.'},
          ],
          changes: [
            {target: 'entry', id, field: 'keys', value: []},
            {target: 'character', id: 0, field: 'scenario', value: 'Morning light.'},
          ],
        }],
      };
      const plan = ai.proposal(lib, 'pair-review', raw, ctx);
      // Manual preview edit succeeds while entry is constant.
      const keysOp = plan.operations.find(op => op.field === 'keys');
      ai.editOperation(plan, keysOp, [], lib);
      // Toggle constant off after preview -> atomic commit MUST reject whole transaction!
      book.entries[0].constant = false;
      assert.throws(() => ai.commit(lib, plan), /pair\.stale|原稿在预览后发生了变化/);
      assert.deepEqual(plain(book.entries[0].keys), ['study']);
      assert.equal(card.scenario, 'Candlelit study.');
      // Manual preview edit also rejects keys: [] once constant is false.
      assert.throws(() => ai.editOperation(plan, keysOp, [], lib), /pair\.invalidValue/);

      // Re-enable constant -> commit succeeds and undo restores cleanly.
      book.entries[0].constant = true;
      ai.editOperation(plan, keysOp, [], lib);
      const receipt = ai.commit(lib, plan);
      assert.deepEqual(plain(book.entries[0].keys), []);
      assert.equal(card.scenario, 'Morning light.');
      ai.undo(lib, receipt);
      assert.deepEqual(plain(book.entries[0].keys), ['study']);
      assert.equal(card.scenario, 'Candlelit study.');

      // retryOmitted and rewrite on constant entry preserve constant: true in focused context.
      const omittedRaw = {
        summary: 'One good, one bad quote.',
        suggestions: [
          {title: 'Update scenario', advice: 'Good.', sources: [{target: 'character', id: 0, field: 'scenario', quote: 'Candlelit study.'}],
            changes: [{target: 'character', id: 0, field: 'scenario', value: 'Morning light.'}]},
          {title: 'Clear keys', advice: 'Constant entry.', sources: [{target: 'entry', id, field: 'content', quote: 'bad quote'}],
            changes: [{target: 'entry', id, field: 'keys', value: []}]},
        ],
      };
      const partial = ai.proposal(lib, 'pair-review', omittedRaw, ctx);
      const retryCtx = {...pair.retryOmitted(partial, partial.result.omittedDetails[0], '', ctx), intent: 'revise', instruction: ctx.instruction, language: 'zh'};
      assert.equal(retryCtx.book.entries[0].constant, true);
      const retried = ai.proposal(lib, 'pair-review', {
        summary: 'Retried.',
        suggestions: [{title: 'Clear keys', advice: 'Constant.', sources: [{target: 'entry', id, field: 'content', quote: 'Quiet velvet study.'}],
          changes: [{target: 'entry', id, field: 'keys', value: []}]}],
      }, retryCtx);
      assert.equal(retried.operations.length, 1);
      // Mid-flight toggle of constant during retryOmitted is detected as pair.stale.
      book.entries[0].constant = false;
      assert.throws(() => ai.proposal(lib, 'pair-review', {
        summary: 'Retried.',
        suggestions: [{title: 'Clear keys', advice: 'Constant.', sources: [{target: 'entry', id, field: 'content', quote: 'Quiet velvet study.'}],
          changes: [{target: 'entry', id, field: 'keys', value: []}]}],
      }, retryCtx), /pair\.stale/);
      book.entries[0].constant = true;
      // Targeted rewrite of a keys suggestion also preserves constant: true.
      const basePlan = ai.proposal(lib, 'pair-review', {
        summary: 'Keys edit.',
        suggestions: [{title: 'Adjust keys', advice: 'Update.', sources: [{target: 'entry', id, field: 'content', quote: 'Quiet velvet study.'}],
          changes: [{target: 'entry', id, field: 'keys', value: ['hall']}]}],
      }, ctx);
      const rewriteCtx = {...pair.rewrite(basePlan, 0, 'Actually clear keys.', ctx), intent: 'revise', instruction: ctx.instruction, language: 'zh'};
      assert.equal(rewriteCtx.book.entries[0].constant, true);
      const rewritten = ai.proposal(lib, 'pair-review', {
        summary: 'Cleared.',
        suggestions: [{title: 'Clear keys', advice: 'Constant.', sources: [{target: 'entry', id, field: 'content', quote: 'Quiet velvet study.'}],
          changes: [{target: 'entry', id, field: 'keys', value: []}]}],
      }, rewriteCtx);
      assert.deepEqual(plain(rewritten.operations[0].after), []);
    }
  }
});

test('R7 Fix: interrupted SSE stream drops without new content do not exhaust continuation rounds', async () => {
  const {model, queue, last} = fixture({
    protocol: 'chat', providerId: 'custom', baseUrl: 'https://fixture.invalid/v1',
    model: 'writer', key: 'r7-key', reasoningEffort: 'none', contextWindow: 128000,
  });
  const sseDrop = chunk => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({choices: [{delta: {content: chunk}}]}) + '\n\n'));
      controller.close();
    },
  }), {headers: {'content-type': 'text/event-stream'}});

  queue.push(chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'));
  await assert.rejects(model.runTask('create:world', {brief: 'Harbor'}), {code: 'incomplete-output'});
  const anchor = last();
  assert.equal(anchor.recovery.round, 0);

  // Six consecutive mid-stream disconnects with no complete new entry must NOT consume rounds.
  for (let i = 0; i < 6; i++) {
    queue.push(sseDrop('{"world":'));
    await assert.rejects(model.continueOutput(anchor), {code: 'incomplete-output', interrupted: true});
    assert.equal(anchor.recovery.nextId, undefined);
    assert.equal(anchor.recovery.round, 0);
    assert.equal(last().recovery, undefined);
  }
  // An interrupted stream that DOES deliver a complete new entry advances and saves it.
  queue.push(sseDrop('{"world":{"name":"Bay","entries":[{"comment":"Tower","content":"Stone."},{"comment":"Cut'));
  await assert.rejects(model.continueOutput(anchor), {code: 'incomplete-output', interrupted: true});
  const advanced = last();
  assert.equal(anchor.recovery.nextId, advanced.id);
  assert.equal(advanced.recovery.round, 1);
  // Final healthy continuation finishes cleanly with all three entries.
  queue.push(chat({world: {name: 'Bay', entries: [{comment: 'Rose', content: 'Garden.'}]}}));
  const {result} = await model.continueOutput(advanced);
  assert.deepEqual(plain(result.world.entries.map(e => e.comment)), ['Pier', 'Tower', 'Rose']);
});

test('R7 Fix: tightening or relaxing content policy on the same profile refreshes continuation system prompt', async () => {
  const {model, calls, queue, prefs, last} = fixture({
    protocol: 'chat', providerId: 'custom', baseUrl: 'https://fixture.invalid/v1',
    model: 'writer', key: 'r7-key', profile: 'default',
  }, {adult: true});

  queue.push(chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'));
  await assert.rejects(model.runTask('create:world', {brief: 'Story'}), {code: 'incomplete-output'});
  const anchor = last();
  assert.match(calls[0].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);

  // Tightening prefs.adult to false on same profile rebuilds system prompt without adult tone.
  prefs.adult = false;
  queue.push(chat({world: {name: 'Bay', entries: [{comment: 'Garden', content: 'Second.'}]}}));
  await model.continueOutput(anchor);
  assert.doesNotMatch(calls[1].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);
  assert.match(calls[1].body.messages[0].content, /常规出版级虚构文学/);

  // Tightening same profile's profile setting to 'strict' also strips adult tone even with prefs.adult = true.
  prefs.adult = true;
  queue.push(chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'));
  await assert.rejects(model.runTask('create:world', {brief: 'Story 2'}), {code: 'incomplete-output'});
  const anchor2 = last();
  assert.match(calls[2].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);
  model.save({profile: 'strict'});
  queue.push(chat({world: {name: 'Bay', entries: [{comment: 'Beacon', content: 'Third.'}]}}));
  await model.continueOutput(anchor2);
  assert.doesNotMatch(calls[3].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);
  assert.match(calls[3].body.messages[0].content, /常规出版级虚构文学/);

  // Relaxing same profile from strict back to default restores adult tone on continuation.
  queue.push(chat('{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut', 'length'));
  await assert.rejects(model.runTask('create:world', {brief: 'Story 3'}), {code: 'incomplete-output'});
  const anchor3 = last();
  assert.doesNotMatch(calls[4].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);
  model.save({profile: 'default'});
  queue.push(chat({world: {name: 'Bay', entries: [{comment: 'Cove', content: 'Fourth.'}]}}));
  await model.continueOutput(anchor3);
  assert.match(calls[5].body.messages[0].content, /本稿件为成年人向虚构文学与互动叙事手稿/);
});

test('R7 Fix: target-profile save/load preserves global active profile and blueprint entry-continue keeps tiered cap contract', () => {
  const saved = {
    active: 'primary',
    profiles: [
      {id: 'primary', name: 'Primary', config: {protocol: 'chat', baseUrl: 'https://fixture.invalid/v1', model: 'writer-a', key: 'k1', maxOutputTokens: 0}},
      {id: 'backup', name: 'Backup', config: {protocol: 'chat', baseUrl: 'https://fixture.invalid/v1', model: 'writer-b', key: 'k2', maxOutputTokens: 0}},
    ],
  };
  const {model, providers} = fixture(saved);
  model.save({maxOutputTokens: 32768}, 'backup');
  assert.equal(model.profiles().find(p => p.active).id, 'primary');
  assert.equal(model.load().maxOutputTokens, 0);
  assert.equal(model.load('backup').maxOutputTokens, 32768);
  // Blueprint entry-continue remains tiered at transport layer (Batch 16A exception).
  const bpBody = providers.transportBody('chat', [{role: 'user', content: 'Continue'}], model.load(),
    {task: 'world-blueprint:entry-continue', reasoningEffort: 'none'}, true, 0, true, undefined, true, 128000);
  assert.equal(bpBody.max_completion_tokens, 4096);
});

// A data frame followed by EOF, without a provider completion event.
const streamDrop = frame => new Response('data: ' + JSON.stringify(frame) + '\n\n', {
  headers: {'content-type': 'text/event-stream'},
});
const cardCut = '{"character":{"name":"Sam","description":"Pier","scenario":"Day","tags":["bay"],"first_mes":"Cut';
const cardFrames = {
  chat: text => ({choices: [{delta: {content: text}}]}),
  responses: text => ({type: 'response.output_text.delta', delta: text}),
  anthropic: text => ({type: 'content_block_delta', delta: {type: 'text_delta', text}}),
  gemini: text => ({candidates: [{content: {parts: [{text}]}}]}),
  cohere: text => ({type: 'content-delta', delta: {message: {content: {type: 'text', text}}}}),
};
const cardEnd = {
  chat: text => chat(text),
  responses: text => ({status: 'completed', output_text: text}),
  anthropic: text => ({content: [{type: 'text', text}], stop_reason: 'end_turn'}),
  gemini: text => ({candidates: [{content: {parts: [{text}]}, finishReason: 'STOP'}]}),
  cohere: text => ({finish_reason: 'COMPLETE', message: {content: text}}),
};
const interrupted = {code: 'incomplete-output', interrupted: true};

for (const [providerId, protocol] of [
  ['deepseek', 'chat'], ['openai', 'responses'], ...Object.keys(cardFrames).map(name => ['custom', name]),
]) {
  test('R8: six interrupted repeats of a card field keep the same continuation on ' + providerId + '/' + protocol, async () => {
    const frame = cardFrames[protocol];
    for (const field of ['"tags":["bay"]', '"scenario":"Day"']) {
      const {model, calls, queue, last} = fixture({
        protocol, providerId, baseUrl: 'https://fixture.invalid/v1',
        model: 'writer', key: 'fixture-only', reasoningEffort: 'none', contextWindow: 128000,
      });
      queue.push(streamDrop(frame(cardCut)));
      await assert.rejects(model.runTask('create:character', {brief: 'Harbor'}), interrupted);
      const anchor = last();
      for (let i = 0; i < 6; i++) {
        queue.push(streamDrop(frame('{"character":{' + field + ',"first_mes":"Cut')));
        await assert.rejects(model.continueOutput(anchor), interrupted);
        assert.equal(anchor.recovery.nextId, undefined, field);
        assert.equal(anchor.recovery.round, 0);
        assert.equal(last().recovery, undefined);
      }
      queue.push(cardEnd[protocol]('{"character":{"first_mes":"Hello."}}'));
      const {result} = await model.continueOutput(anchor);
      assert.equal(calls.length, 8);
      assert.deepEqual(plain(result.character), {name: 'Sam', description: 'Pier', scenario: 'Day', tags: ['bay'], first_mes: 'Hello.'});
    }
  });
}

test('R8: adding a tag and a new field advances once, reordering persisted fields never advances', async () => {
  const {env, model, queue, last} = fixture();
  queue.push(chat(cardCut, 'length'));
  await assert.rejects(model.runTask('create:character', {brief: 'Harbor'}), {code: 'incomplete-output'});
  const anchor = last();
  const next = '{"character":{"tags":["bay","night"],"personality":"Warm","first_mes":"Cut';
  queue.push(streamDrop(cardFrames.chat(next)));
  await assert.rejects(model.continueOutput(anchor), interrupted);
  const advanced = last(), character = JSON.parse(advanced.output).character;
  assert.equal(anchor.recovery.nextId, advanced.id);
  assert.equal(advanced.recovery.round, 1);
  assert.deepEqual(Object.keys(character), ['name', 'description', 'scenario', 'tags', 'personality']);
  assert.deepEqual(character.tags, ['bay', 'night']);
  assert.equal(character.personality, 'Warm');

  // Exercise the protocol comparison separately from the card merger's insertion order.
  const output = env.NIJANCreationOutput;
  env.NIJANCreationOutput = {...output, mergeContinued(...args) {
    const merged = output.mergeContinued(...args);
    return {character: Object.fromEntries(Object.entries(merged.character).reverse())};
  }};
  for (const useStore of [true, false]) {
    if (!useStore) env.TAStore = {...env.TAStore, sameValue: undefined};
    queue.push(streamDrop(cardFrames.chat(next)));
    await assert.rejects(model.continueOutput(advanced), interrupted);
    assert.equal(advanced.recovery.nextId, undefined);
    assert.equal(advanced.recovery.round, 1);
    assert.equal(last().recovery, undefined);
  }
  queue.push(streamDrop(cardFrames.chat('{"character":{"tags":["fog"],"first_mes":"Cut')));
  await assert.rejects(model.continueOutput(advanced), interrupted);
  assert.equal(advanced.recovery.nextId, last().id);
  assert.equal(last().recovery.round, 2);
  assert.deepEqual(JSON.parse(last().output).character.tags, ['bay', 'night', 'fog']);
});

test('R8: interrupted world, edit and review continuations compare only the saved protocol content', async () => {
  const {model, pair, last, queue} = fixture();
  const card = {id: 0, name: 'Sam', description: 'A keeper.'};
  const edit = {target: 'character', id: 0, fields: {description: 'A watchman.'}};
  const advice = {title: 'Keeper', advice: 'Clarify.',
    sources: [{target: 'character', id: '0', field: 'description', quote: 'keeper'}],
    changes: [{target: 'character', id: 0, field: 'description', value: 'A watchman.'}]};
  for (const [task, input, prefix] of [
    ['create:world', {brief: 'Harbor'}, '{"world":{"name":"Bay","entries":[{"comment":"Pier","content":"First."},{"comment":"Cut'],
    ['edit', {instruction: 'Polish', targets: [{target: 'character', id: 0, fields: ['description'], value: card}]},
      '{"changes":[' + JSON.stringify(edit) + ',{"target":"Cut'],
    ['pair-review', {...pair.manuscripts(card, null, null), intent: 'revise', instruction: 'Polish'},
      '{"summary":"Review","suggestions":[' + JSON.stringify(advice) + ',{"title":"Cut'],
  ]) {
    queue.push(chat(prefix, 'length'));
    await assert.rejects(model.runTask(task, input), {code: 'incomplete-output'});
    const anchor = last();
    assert.equal(anchor.recovery.round, 0);
    queue.push(streamDrop(cardFrames.chat(prefix)));
    await assert.rejects(model.continueOutput(anchor), interrupted);
    assert.equal(anchor.recovery.nextId, undefined, task);
    assert.equal(last().recovery, undefined, task);
  }
});

async function repeatPrefix({model, queue, last, env, calls}, task, input, prefixes, count, finish) {
  const before = calls.length;
  queue.push(chat(prefixes[0], 'length'));
  await assert.rejects(model.runTask(task, input), {code: 'incomplete-output'});
  const anchor = last();
  for (let i = 0; i < 6; i++) {
    queue.push(streamDrop(cardFrames.chat(prefixes[i % prefixes.length])));
    await assert.rejects(model.continueOutput(anchor), interrupted);
    assert.equal(anchor.recovery.nextId, undefined);
    assert.equal(anchor.recovery.round, 0);
    assert.equal(last().recovery, undefined);
    assert.equal(env.NIJANCreationOutput.salvage(anchor).count, count);
  }
  queue.push(chat(finish));
  const {result} = await model.continueOutput(anchor);
  assert.equal(calls.length - before, 8);
  return plain(result);
}

test('R11: repeated advice citations use the manuscript ID and never consume an interrupted round', async () => {
  const fx = fixture();
  for (const id of [0, '0', 37, '37']) {
    const other = typeof id === 'string' ? Number(id) : String(id);
    const card = {id, name: 'Sam', description: 'A keeper.'};
    const book = {id, name: 'Bay', description: 'A port.', entries: [{id, content: 'At dusk.', keys: ['dusk']}]};
    const input = {...fx.pair.manuscripts(card, book), intent: 'advice', instruction: 'Review'};
    for (const [target, field, quote] of [
      ['character', 'description', 'keeper'], ['book', 'description', 'port'],
      ['entry', 'content', 'dusk'], ['entry', 'keys', 'dusk'],
    ]) {
      const citation = {target, id: other, field, quote};
      const advice = sources => ({title: 'Watch', advice: 'Expand.', sources, changes: []});
      const prefix = source => '{"summary":"Review","suggestions":[' + JSON.stringify(advice([source])) + ',{"title":"Cut';
      const next = {...citation, quote: quote.slice(1)};
      const result = await repeatPrefix(fx, 'pair-review', input, [prefix(citation), prefix({...citation, extra: true})],
        1, {summary: 'More', suggestions: [advice([next])]});
      assert.deepEqual(result.suggestions, [advice([{...citation, id}]), advice([{...next, id}])]);
    }
  }
});

test('R11: advice deduplication preserves source order, different fields and validation diagnostics', () => {
  const {env, pair, ai} = fixture();
  const input = {...pair.manuscripts({id: 0, description: 'A keeper.', scenario: 'A keeper.'}, null), intent: 'advice'};
  const a = {target: 'character', id: 0, field: 'description', quote: 'keeper'}, b = {...a, field: 'scenario'};
  const advice = {title: 'Watch', advice: 'Expand.', sources: [a, b], changes: []};
  const base = ai.validate('pair-review', {summary: 'Review', suggestions: [advice]}, input);
  const merge = (suggestions, context = input) =>
    env.NIJANCreationOutput.mergeContinued('pair-review', base, {summary: 'More', suggestions}, context);
  const reversed = {...advice, sources: [b, a]}, changed = {...advice, sources: [a, a]};
  assert.deepEqual(plain(merge([reversed, changed]).suggestions), [advice, reversed, changed]);
  assert.throws(() => merge([{...advice, operations: [{field: 'description'}]}]), /pair\.adviceOnly/);
  assert.throws(() => merge([{...advice, changes: [{...a, value: 'New'}]}]), /pair\.adviceOnly/);
  const invalid = merge([{...advice, sources: [{...a, quote: 'Missing'}, b]}]);
  assert.deepEqual(plain(invalid.omitted), [{number: 2, reason: 'pair.badQuote'}]);
  const rewrite = {sources: [a, b], changes: [], addEntries: [], deleteEntries: []};
  assert.throws(() => merge([advice, advice], {...input, rewrite}), /pair\.invalid/);
});

test('R11: split, reversed and grouped edits for one target do not spend interrupted rounds', async () => {
  const fx = fixture();
  const input = {instruction: 'Polish', targets: [{target: 'character', id: 0,
    fields: ['description', 'scenario', 'personality'], value: {description: 'Keeper', scenario: 'Day', personality: 'Kind'}}]};
  const change = (id, fields) => ({target: 'character', id, fields});
  const a = change(0, {description: 'Watchman'}), b = change('0', {scenario: 'Dusk'});
  const grouped = change('0', {...a.fields, ...b.fields}), next = change(0, {personality: 'Calm'});
  const cut = list => '{"changes":' + JSON.stringify(list).slice(0, -1) + ',{"target":"Cut';
  for (const first of [[a, b], [b, a], [grouped]]) {
    const result = await repeatPrefix(fx, 'edit', input, [cut(first), cut([b, a]), cut([grouped])],
      first.length, {changes: [next]});
    assert.deepEqual(result.changes, [change(0, {...grouped.fields, ...next.fields})]);
  }
  assert.throws(() => fx.env.NIJANCreationOutput.mergeContinued('edit', {changes: [a]},
    {changes: [b, change(0, {scenario: 'Night'})]}, input), /同一个栏位出现了多份修改/);
});

test('R11: comparing grouped edits still detects a change in the order of field values', async () => {
  const {model, queue, last, env} = fixture();
  const input = {instruction: 'Update', targets: [{target: 'entry', id: 0, fields: ['keys'], value: {keys: ['old']}}]};
  const cut = '{"changes":[{"target":"entry","id":"0","fields":{"keys":["a","b"]}},{"target":"Cut';
  queue.push(chat(cut, 'length'));
  await assert.rejects(model.runTask('edit', input), {code: 'incomplete-output'});
  const anchor = last(), output = env.NIJANCreationOutput;
  // The merger normally keeps saved fields. Exercise comparison of the validated result independently.
  env.NIJANCreationOutput = {...output, mergeContinued(...args) {
    const result = output.mergeContinued(...args);
    result.changes[0].fields.keys.reverse();
    return result;
  }};
  queue.push(streamDrop(cardFrames.chat(cut)));
  await assert.rejects(model.continueOutput(anchor), interrupted);
  assert.equal(anchor.recovery.nextId, last().id);
  assert.equal(last().recovery.round, 1);
  assert.deepEqual(JSON.parse(last().output).changes[0].fields.keys, ['b', 'a']);
});

test('R8: missing explicit profiles never read, edit, or contact the active profile', async () => {
  const row = id => ({id, name: id, models: [id + '-known'], config: {
    protocol: 'chat', providerId: 'custom', baseUrl: 'https://fixture.invalid/' + id, model: id, key: 'fixture-only',
  }});
  const {model, calls, queue} = fixture({active: 'primary', profiles: [row('primary'), row('backup')]});
  const missing = {code: 'profile-missing'};
  assert.throws(() => model.load('removed'), missing);
  assert.throws(() => model.save({maxOutputTokens: 32768}, 'removed'), missing);
  await assert.rejects(model.listModels({profileId: 'removed'}), missing);
  await assert.rejects(model.connect({profileId: 'removed'}), missing);
  await assert.rejects(model.testMessage('Hello', {profileId: 'removed'}), missing);
  assert.deepEqual(plain(model.rememberedModels({profileId: 'removed'})), []);
  assert.deepEqual(plain(model.rememberedModels({profileId: 'removed', current: true})), []);
  assert.equal(calls.length, 0);
  assert.equal(model.load.length, 0);
  assert.equal(model.load().maxOutputTokens, 0);
  assert.deepEqual(plain(model.rememberedModels()), ['primary-known']);
  for (const profileId of [undefined, '', 'backup']) {
    const target = profileId || 'primary';
    assert.equal(model.load(profileId).model, target);
    queue.push({data: [{id: target + '-listed'}]}, chat('OK'));
    const connection = await model.connect({profileId});
    assert.equal(connection.selectedModel, target);
    assert.deepEqual(plain(model.rememberedModels({profileId})), [target + '-listed']);
    assert.equal(await model.testMessage('Hello', {profileId}), 'OK');
    assert.equal(calls.at(-1).body.model, target);
    assert.ok(calls.at(-2).url.includes('/' + target + '/models'));
  }
  assert.equal(model.load().model, 'primary');
});
