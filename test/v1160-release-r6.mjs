import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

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
      calls.push({url, body: JSON.parse(init.body)});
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
  assert.equal(last().error, '模型建议清空栏位或写入了错误的格式，请重新拟稿。');
  assert.doesNotMatch(last().error, /pair\.invalidValue/);
  const msg = history.list('ai').find(row => row.taskId === last().id);
  assert.ok(msg && !msg.error.includes('pair.invalidValue') && msg.error.includes('模型建议清空栏位'));
});

test('R6 Fix 5: all new user-facing phrases have six matching translations with consistent placeholders', () => {
  const {translations} = fixture();
  const keys = [
    '单次最大输出',
    '跟随接口',
    '快捷填入单次最大输出',
    '调整单次最大输出',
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
});
