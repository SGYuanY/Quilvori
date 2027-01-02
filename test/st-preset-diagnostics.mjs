import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { client, debugPort, until } from '../scripts/smoke-chromium.mjs';
import { browserDownloads } from '../scripts/smoke-browser-downloads.mjs';
import { verifyNativeCompanion } from '../scripts/smoke-story-tavern.mjs';
import { createScope } from '../extensions/quilvori-story/runtime.js';
import { createPresetDiagnostics, exportAnonymousReceipt, validateAnonymousReceipt, sanitizeVariablesSlot }
    from '../extensions/quilvori-story/preset-diagnostics.js';
import { messages } from '../extensions/quilvori-story/strings.js';

const events = Object.fromEntries(['GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED', 'CHAT_CHANGED',
    'CHAT_COMPLETION_PROMPT_READY', 'GENERATE_AFTER_DATA', 'CHAT_COMPLETION_SETTINGS_READY', 'MESSAGE_RECEIVED',
    'CHARACTER_MESSAGE_RENDERED'].map(key => [key, key]));
const canaries = ['PRIVATE_PROFILE', 'PRIVATE_CHARACTER', 'PRIVATE_AVATAR.png', 'PRIVATE_CHAT', 'PRIVATE_PRESET',
    'PRIVATE_BLOCK', 'PRIVATE_PROMPT', 'PRIVATE_ID', 'PRIVATE_MODEL', 'https://private.invalid', 'sk-PRIVATE_KEY',
    'PRIVATE_HEADER', 'PRIVATE_PROVIDER', 'PRIVATE_VARIABLE', 'PRIVATE_VALUE', 'PRIVATE_MESSAGE'];
const empty = { schemaVersion: 1, status: 'absent', counts: { total: 0, updated: 0, rejected: 0, invalid: 0 } };
const valid = { schemaVersion: 1, status: 'available', counts: { total: 9, updated: 6, rejected: 2, invalid: 1 } };

function legacyHash(value) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < value.length; i++) {
        a = Math.imul(a ^ value.charCodeAt(i), 2654435761);
        b = Math.imul(b ^ value.charCodeAt(i), 1597334677);
    }
    const mix = (x, y) => Math.imul(x ^ (x >>> 16), 2246822507) ^ Math.imul(y ^ (y >>> 13), 3266489909);
    a = mix(a, b);
    return (mix(b, a) & 0x1fffff) * 2 ** 32 + (a >>> 0);
}
function anonymous(doc) {
    assert.equal(validateAnonymousReceipt(doc), true);
    const json = JSON.stringify(doc);
    for (const value of [...canaries, '0', '00']) {
        assert.ok(!json.includes(JSON.stringify(value)), value);
        if (value.length > 2) assert.ok(!json.includes(value), value);
        assert.ok(!json.includes(createHash('sha256').update(value).digest('hex')));
        assert.ok(!json.includes(String(legacyHash(value))));
    }
    assert.doesNotMatch(json, /PRIVATE|identifier|character_id|customProviderId|quilvori_story_trace|chatCompletionSettings/);
    assert.deepEqual(exportAnonymousReceipt(doc), doc);
}

class Bus extends EventEmitter {
    makeFirst(key, fn) { this.prependListener(key, fn); }
    makeLast(key, fn) { this.on(key, fn); }
}

function fixture(t, config = {}) {
    const scope = createScope(), bus = new Bus();
    const prompts = [
        { identifier: 0, name: 'PRIVATE_BLOCK', content: 'PRIVATE_PROMPT', injection_position: 1, injection_depth: 4 },
        { identifier: '00', name: 'Other', content: 'Other', injection_position: 0 },
        { identifier: 'PRIVATE_ID', name: 'N', content: 'Text' },
        { identifier: 'charDescription', marker: true },
    ];
    const live = { preset_settings_openai: 'PRIVATE_PRESET', prompts, temp_openai: 0.7,
        prompt_order: [0, '00', 100001].map(character_id => ({ character_id, order: prompts.map(({ identifier }) =>
            ({ identifier, enabled: true })) })), extensions: { quilvori_preset_ui: { version: 1, scopes: [] } } };
    const saved = structuredClone(live);
    const registry = { presets: [saved], preset_names: { PRIVATE_PRESET: 0 }, settings: live };
    const manager = { getPresetList: () => registry, getSelectedPresetName: () => live.preset_settings_openai };
    const ctx = { profileId: 'PRIVATE_PROFILE', characterId: 0, characters: [{ avatar: 'PRIVATE_AVATAR.png', name: 'PRIVATE_CHARACTER' }],
        chatId: 'PRIVATE_CHAT', mainApi: 'openai', eventTypes: events, eventSource: bus, getPresetManager: () => manager,
        chatCompletionSettings: live, chat: [{ mes: 'PRIVATE_MESSAGE', extra: { preserved: true } }],
        extensionSettings: { unrelated: true }, saveChat: () => assert.fail('saved chat'), saveSettingsDebounced: () => assert.fail('settings') };
    const original = structuredClone([ctx.chat, ctx.extensionSettings]);
    const sources = [...prompts.map(p => ({ role: 'system', identifier: p.identifier, content: p.content ?? 'Description' })),
        { role: 'system', identifier: 'worldInfoBefore', content: 'World' },
        { role: 'user', identifier: 'chatHistory', content: 'PRIVATE_MESSAGE', name: 'PRIVATE_CHARACTER' },
        { role: 'assistant', identifier: 'other', content: 'Reply' }];
    const groups = sources.map(item => ({ identifier: item.identifier, getCollection: () => [item] }));
    const promptManager = { configuration: { promptOrder: { strategy: 'character' } }, activeCharacter: { id: '0' },
        messages: { getCollection: () => groups } };
    const openai = { promptManager, oai_settings: live };
    const regex = { getRegexScripts: () => [] };
    const chat = sources.map(({ identifier, ...message }) => message);
    const settings = { type: 'normal', messages: chat.slice(), model: 'PRIVATE_MODEL', custom_url: 'https://private.invalid',
        headers: { PRIVATE_HEADER: 'sk-PRIVATE_KEY' } };
    config.before?.(bus);
    const session = createPresetDiagnostics({ getContext: () => ctx, scope, openai, regex, getVariables: config.getVariables });
    t.after(() => {
        scope.dispose();
        assert.deepEqual([ctx.chat, ctx.extensionSettings], original);
        assert.equal(session.receipts.length, 0);
    });
    const emit = (event, ...args) => bus.emit(event, ...args);
    const start = (type = 'normal', dry = false, parameters = {}) => emit('GENERATION_STARTED', type, parameters, dry);
    const prompt = () => emit('CHAT_COMPLETION_PROMPT_READY', { chat, dryRun: false });
    const prepared = () => emit('GENERATE_AFTER_DATA', { prompt: chat }, false);
    const ready = (extra = {}) => emit('CHAT_COMPLETION_SETTINGS_READY', settings, extra);
    const finish = () => emit('MESSAGE_RECEIVED', 0, settings.type);
    const run = () => { start(settings.type); prompt(); prepared(); ready(); finish(); return session.receipts[0]; };
    return { scope, bus, session, ctx, live, saved, manager, chat, settings, sources, promptManager, openai, regex,
        emit, start, prompt, prepared, ready, finish, run };
}

test('verified means only the two client stages matched, including ST filtered arrays and mixed IDs', t => {
    const f = fixture(t);
    const doc = f.run();
    anonymous(doc);
    assert.equal(doc.format, 'quilvori-preset-diagnostic');
    assert.equal(doc.version, 1);
    assert.equal(doc.confidence, 'verified');
    assert.equal(doc.observedStage, 'chat_completion_settings_ready');
    assert.equal(doc.evidenceClaim, 'pre_network_client_observation');
    assert.deepEqual(doc.scope.kind, 'character');
    assert.equal(doc.preset.uiMetaStatus, 'valid');
    assert.deepEqual(doc.variables, empty);
    assert.equal(doc.summary.verified, f.chat.length);
    assert.deepEqual(doc.items.map(item => item.kind), ['preset_prompt', 'preset_prompt', 'preset_prompt', 'system_marker',
        'world_info', 'chat_history', 'other']);
    assert.deepEqual(doc.items.map(item => item.charLength), f.chat.map(item => item.content.length));
    assert.equal(doc.items[0].depth, 4);
    assert.equal(doc.items[0].injectionPosition, 'absolute');
    assert.equal(f.session.localLabel(doc.items[0].alias), 'PRIVATE_BLOCK');
    assert.notEqual(doc.items[0].alias, doc.items[1].alias);
    assert.ok(Object.isFrozen(doc) && Object.isFrozen(doc.items[0].reasons) && Object.isFrozen(doc.variables.counts));
    assert.throws(() => { doc.items[0].kind = 'other'; }, TypeError);
    f.chat[0].content = 'changed later';
    assert.equal(doc.items[0].charLength, 'PRIVATE_PROMPT'.length);
    f.chat[0].content = 'PRIVATE_PROMPT';
    f.promptManager.activeCharacter.id = 0;
    for (const type of ['swipe', 'regenerate', 'continue']) {
        f.settings.type = type;
        const next = f.run();
        assert.equal(next.generationType, type);
        assert.equal(next.confidence, 'verified');
        assert.deepEqual(next.scope, doc.scope);
        assert.deepEqual(next.preset, doc.preset);
        assert.deepEqual(next.items, doc.items);
    }
    f.promptManager.activeCharacter.id = '00';
    assert.notEqual(f.run().scope.alias, doc.scope.alias);
    f.promptManager.configuration = { promptOrderStrategy: 'global' };
    assert.equal(f.run().scope.kind, 'global');
    f.scope.dispose();
    assert.equal(f.session.localLabel(doc.items[0].alias), undefined);
    assert.deepEqual(f.bus.eventNames(), []);
    assert.notEqual(fixture(t).run().preset.alias, doc.preset.alias);
});

for (const [why, configure] of [
    ['squashed_system_messages', f => { f.live.squash_system_messages = true; }],
    ['missing_prompt_collection', f => { delete f.promptManager.messages; }],
    ['collection_mismatch', f => { f.sources.pop(); f.chat.pop(); }],
    ['collection_mismatch', f => { f.sources[1].content = 'not an exact match'; }],
    ['collection_mismatch', f => { f.chat[0].name = 'PRIVATE_CHARACTER'; }],
    ['non_openai_api', f => { f.ctx.mainApi = 'other'; }],
    ['scope_missing', f => { f.promptManager.activeCharacter.id = 'missing'; }],
    ['scope_missing', f => { f.ctx.groupId = 0; }],
    ['preset_dirty', f => { f.live.prompts[0].content = 'edited'; }],
    ['preset_dirty', f => { f.saved.temperature = 0.7; f.live.temp_openai = 0.4; }],
    ['preset_dirty', f => { f.saved.presence_penalty = 0; f.live.pres_pen_openai = 0.9; }],
    ['preset_dirty', f => { f.saved.top_k = 8; f.live.top_k_openai = 4; }],
    ['preset_dirty', f => { f.manager.isPresetDirty = true; }],
    ['preset_dirty', f => { delete f.saved.prompts; delete f.live.prompts; }],
    ['preset_dirty', f => { f.live.preset_settings_openai = 'unknown'; }],
    ['ui_meta_invalid', f => { f.live.extensions.quilvori_preset_ui.version = 99; }],
    ['ui_meta_invalid', f => { f.live.extensions.quilvori_preset_ui.scopes = [{ scopeId: 0 }]; }],
    ['regex_prompt_rewrite', f => { f.regex.getRegexScripts = () => [{ promptOnly: true }]; }],
]) {
    test('unverified ' + why + ' — ' + configure, t => {
        const f = fixture(t);
        configure(f);
        const doc = f.run();
        anonymous(doc);
        assert.ok(doc.reasons.includes(why));
        assert.equal(doc.confidence, 'unverified');
        assert.ok(doc.items.every(item => item.confidence === 'unverified' && item.reasons.includes(why)));
    });
}

test('saving a presence penalty during generation changes the candidate even when the live and saved values match', t => {
    const f = fixture(t);
    f.openai.settingsToUpdate = {
        presence_penalty: ['#pres_pen_openai', 'pres_pen_openai', false, false],
        temperature: ['#temp_openai', 'temp_openai', false, false],
    };
    f.saved.presence_penalty = f.live.pres_pen_openai = 0;
    f.start(); f.prompt(); f.prepared();
    f.saved.presence_penalty = f.live.pres_pen_openai = 0.9;
    f.ready(); f.finish();
    const [doc] = f.session.receipts;
    assert.equal(doc.confidence, 'unverified');
    assert.deepEqual(doc.reasons, ['candidate_changed']);
    assert.equal(f.run().confidence, 'verified', 'the next turn starts with the newly saved penalty');
});

test('undefined preset fields are not applied by ST in either the mapped or fallback comparisons', t => {
    const f = fixture(t);
    f.saved.temperature = undefined;
    assert.equal(f.run().confidence, 'verified');
    f.openai.settingsToUpdate = {
        temperature: ['#temp_openai', 'temp_openai', false, false],
        wi_format: ['#wi_format_textarea', 'wi_format', false, false],
    };
    f.saved.wi_format = undefined;
    f.live.wi_format = '{0}';
    assert.equal(f.run().confidence, 'verified');
    f.saved.wi_format = '';
    assert.deepEqual(f.run().reasons, ['preset_dirty'], 'an explicit empty string is still applied');
});

test('malformed prompt definitions downgrade confidence without losing aligned message metadata', t => {
    const f = fixture(t);
    const [valid] = f.live.prompts;
    f.live.prompts = [null];
    const doc = f.run();
    assert.equal(doc.confidence, 'unverified');
    assert.deepEqual(doc.reasons, ['preset_dirty']);
    assert.deepEqual(doc.items.map(row => row.charLength), f.chat.map(message => message.content.length));
    assert.ok(doc.items.every(row => row.confidence === 'unverified'));
    anonymous(doc);
    f.live.prompts = [null, 42, {}, { identifier: '' }, valid];
    const mixed = f.run();
    assert.deepEqual(mixed.reasons, ['preset_dirty']);
    assert.equal(mixed.items[0].kind, 'preset_prompt');
    assert.equal(mixed.items[0].depth, 4);
});

test('ST dialogue example children inherit system markers without overriding their own definitions', t => {
    const f = fixture(t);
    const examples = [
        { identifier: 'newChat', role: 'system', content: 'Begin examples' },
        { identifier: 'dialogueExamples 0-0', role: 'system', name: 'example_user', content: 'PRIVATE_MESSAGE' },
        { identifier: 'dialogueExamples 0-1', role: 'system', name: 'example_assistant', content: 'PRIVATE_PROMPT' },
    ];
    const groups = f.promptManager.messages.getCollection();
    groups.push({ identifier: 'dialogueExamples', getCollection: () => examples });
    const messages = examples.map(({ identifier, ...message }) => message);
    f.chat.push(...messages);
    f.settings.messages.push(...messages);
    const doc = f.run(), rows = doc.items.slice(-3);
    assert.equal(doc.confidence, 'verified');
    assert.deepEqual(rows.map(row => row.kind), Array(3).fill('system_marker'));
    assert.equal(new Set(rows.map(row => row.alias)).size, 3);
    assert.deepEqual(f.run().items.slice(-3), rows);
    anonymous(doc);
    f.promptManager.messages.getCollection = () => [{ identifier: 'charPersonality', getCollection: () => [...f.sources, ...examples] }];
    assert.deepEqual(f.run().items.slice(0, 7).map(row => row.kind), ['preset_prompt', 'preset_prompt', 'preset_prompt',
        'system_marker', 'world_info', 'chat_history', 'system_marker']);
});

for (const [operation, mutate] of Object.entries({
    insert: items => items.push({ role: 'user', content: 'PRIVATE_MESSAGE' }),
    remove: items => items.splice(1, 1),
    reorder: items => items.reverse(),
    replace: items => { items[1] = { ...items[1] }; },
    role: items => { items[0].role = 'assistant'; },
    content: items => { items[0].content = 'PRIVATE_VALUE'; },
    field: items => { items[0].name = 'PRIVATE_PROFILE'; },
})) {
    test('makeFirst to makeLast detects a third-party ' + operation, t => {
        const f = fixture(t, { before(bus) {
            bus.on('CHAT_COMPLETION_SETTINGS_READY', data => mutate(data.messages));
        } });
        const doc = f.run();
        assert.deepEqual(doc.reasons, ['third_party_mutation']);
        assert.equal(doc.confidence, 'unverified');
        anonymous(doc);
    });
}

test('the first observer snapshots the original before another prompt handler can rewrite it', t => {
    const f = fixture(t, { before(bus) {
        bus.on('CHAT_COMPLETION_PROMPT_READY', payload => {
            payload.chat[0].content = f.sources[0].content = 'edited after assembly';
        });
    } });
    const doc = f.run();
    assert.equal(doc.items[0].charLength, 'PRIVATE_PROMPT'.length);
    assert.deepEqual(doc.reasons, ['third_party_mutation']);
});

test('incomplete or unrelated message notifications cannot commit a pending request', t => {
    const f = fixture(t);
    f.start(); f.prompt(); f.ready();
    f.emit('MESSAGE_RECEIVED', 42, 'normal');
    f.ctx.chat[0].extra.is_streaming = true;
    f.finish();
    delete f.ctx.chat[0].extra.is_streaming;
    assert.equal(f.session.receipts.length, 0);
    f.emit('GENERATION_STOPPED');
    assert.equal(f.session.receipts.length, 0);
});

test('an absent settings type cannot prove a normal generation, and absent prompt evidence does not prove mutation', t => {
    const f = fixture(t);
    f.start(); f.prompt(); f.prepared();
    delete f.settings.type;
    f.ready(); f.finish();
    assert.equal(f.session.receipts[0].confidence, 'unverified');
    f.settings.type = 'normal';
    f.start(); f.ready(); f.finish();
    assert.deepEqual(f.session.receipts[0].reasons, ['prompt_stage_missing']);
});

test('two history entries sharing a collection identifier have distinct stable aliases', t => {
    const f = fixture(t);
    f.sources.at(-1).identifier = 'chatHistory';
    const first = f.run().items.slice(-2).map(row => row.alias);
    assert.notEqual(first[0], first[1]);
    assert.deepEqual(f.run().items.slice(-2).map(row => row.alias), first);
});

test('the settings observer checks candidate, scope, generation type and the separate custom provider argument', t => {
    for (const change of ['scope', 'preset', 'type', 'provider']) {
        const f = fixture(t);
        f.start(); f.prompt(); f.prepared();
        if (change === 'scope') f.promptManager.activeCharacter.id = '00';
        if (change === 'preset') {
            f.saved.prompts[0].content = f.live.prompts[0].content = 'simultaneously replaced';
        }
        if (change === 'type') f.settings.type = 'continue';
        f.ready(change === 'provider' ? { customProviderId: 'PRIVATE_PROVIDER' } : {});
        f.emit('MESSAGE_RECEIVED', 0, 'normal');
        const [doc] = f.session.receipts;
        const expected = { scope: 'candidate_changed', preset: 'candidate_changed',
            type: 'concurrent_generation', provider: 'custom_provider_active' };
        assert.ok(doc.reasons.includes(expected[change]), change);
        assert.equal(doc.confidence, 'unverified');
        anonymous(doc);
    }
});

test('missing stages, competing requests and a changed prepared prompt never establish a match', async t => {
    const f = fixture(t);
    f.start(); f.prompt(); f.emit('GENERATION_ENDED');
    await delay(10);
    const [partial] = f.session.receipts;
    assert.equal(partial.observedStage, 'chat_completion_prompt_ready');
    assert.deepEqual(partial.reasons, ['settings_stage_missing']);
    anonymous(partial);
    f.start(); f.ready(); f.finish();
    assert.ok(f.session.receipts[0].reasons.includes('prompt_stage_missing'));
    f.start(); f.prompt(); f.start(); f.ready(); f.finish();
    const [conflict] = f.session.receipts;
    assert.ok(conflict.reasons.includes('concurrent_generation'));
    assert.equal(conflict.items.length, 0);
    f.start(); f.prompt(); f.emit('GENERATE_AFTER_DATA', { prompt: structuredClone(f.chat) }, false); f.ready(); f.finish();
    assert.ok(f.session.receipts[0].reasons.includes('third_party_mutation'));
    f.start(); f.prompt(); f.prompt(); f.ready(); f.finish();
    assert.ok(f.session.receipts[0].reasons.includes('concurrent_generation'));
    f.start(); f.prompt(); f.ready(); f.emit('GENERATION_ENDED'); f.finish();
    await delay(10);
    assert.equal(f.session.receipts.length, 6);
    assert.equal(f.session.receipts[0].confidence, 'verified');
});

test('previews and quiet/impersonation events leave the active request untouched', t => {
    const f = fixture(t);
    for (const type of ['quiet', 'impersonate', 'other', 'normal']) {
        f.start(type, type === 'normal');
        f.prompt(); f.ready(); f.finish();
    }
    assert.equal(f.session.receipts.length, 0);
    f.start();
    f.start('normal', true); f.start('quiet'); f.start('impersonate');
    f.emit('CHAT_COMPLETION_PROMPT_READY', { chat: [], dryRun: true });
    f.emit('CHAT_COMPLETION_SETTINGS_READY', { messages: [], type: 'quiet' });
    f.prompt();
    f.emit('GENERATE_AFTER_DATA', { prompt: [] }, true);
    f.ready(); f.finish();
    assert.equal(f.session.receipts[0].confidence, 'verified');
});

test('a delayed reply from a canceled turn cannot settle the next turn before its prompt', t => {
    const f = fixture(t);
    f.start(); f.prompt(); f.emit('GENERATION_STOPPED');
    f.start(); f.finish();
    assert.equal(f.session.receipts.length, 0);
    f.prompt(); f.ready(); f.finish();
    assert.deepEqual(f.session.receipts.map(row => row.confidence), ['verified']);
});

for (const next of ['cleared', 'replaced', 'still visible']) {
    test('a stopped stream cannot cancel the next generation when its processor is ' + next, t => {
        const f = fixture(t), old = new AbortController();
        f.start(); f.prompt();
        f.ctx.streamingProcessor = { abortController: old };
        f.ready();
        old.abort();
        f.emit('GENERATION_STOPPED');
        assert.equal(f.session.receipts.length, 0);

        // ST starts the next generation before disposing the previous processor.
        f.start();
        if (next === 'cleared') f.ctx.streamingProcessor = null;
        if (next === 'replaced') f.ctx.streamingProcessor = { abortController: new AbortController() };
        f.prompt(); f.prepared(); f.ready(); f.finish();
        assert.deepEqual(f.session.receipts.map(doc => doc.confidence), ['verified']);
    });
}

test('a late abort of a superseded processor cannot cancel the new streaming processor', t => {
    const f = fixture(t), previous = new AbortController();
    f.ctx.streamingProcessor = { abortController: previous };
    f.start(); f.prompt();
    f.ctx.streamingProcessor = { abortController: new AbortController() };
    f.ready();
    previous.abort();
    f.finish();
    assert.deepEqual(f.session.receipts.map(doc => doc.confidence), ['verified']);
});

test('the new streaming processor and explicit request signal can still cancel a retry', t => {
    const f = fixture(t);
    f.ctx.streamingProcessor = { abortController: new AbortController() };
    f.start(); f.prompt();
    const current = new AbortController();
    f.ctx.streamingProcessor = { abortController: current };
    f.ready();
    current.abort();
    f.ctx.streamingProcessor = null;
    f.finish();
    assert.equal(f.session.receipts.length, 0);
    f.start('normal', false, { signal: current.signal });
    f.prompt(); f.ready(); f.finish();
    assert.equal(f.session.receipts.length, 0);
});

test('abort, ENDED before STOPPED, chat change and late events discard all pending references', async t => {
    for (const how of ['stop', 'chat', 'signal', 'stream', 'aborted', 'dispose']) {
        const f = fixture(t);
        const controller = new AbortController();
        f.start('normal', false, how === 'signal' ? { signal: controller.signal } : {});
        f.prompt();
        if (how === 'stream') f.ctx.streamingProcessor = { abortController: controller };
        f.ready();
        const late = f.bus.listeners('MESSAGE_RECEIVED')[0];
        f.emit('GENERATION_ENDED');
        if (how === 'stop') f.emit('GENERATION_STOPPED');
        if (how === 'chat') f.emit('CHAT_CHANGED');
        if (how === 'signal' || how === 'stream') controller.abort();
        if (how === 'aborted') f.ctx.streamingProcessor = { abortController: { signal: { aborted: true } } };
        if (how === 'dispose') f.scope.dispose();
        f.prompt(); f.ready(); late(0, 'normal');
        await delay(5);
        assert.equal(f.session.receipts.length, 0, how);
        delete f.ctx.streamingProcessor;
        if (how !== 'dispose') assert.equal(f.run().confidence, 'verified');
    }
});

test('the memory window evicts aliases and drops all records when the chat changes', t => {
    const f = fixture(t), first = f.run();
    for (let i = 1; i <= 12; i++) {
        f.live.prompts[0].identifier = f.saved.prompts[0].identifier = f.sources[0].identifier = 'new-' + i;
        f.run();
    }
    assert.equal(f.session.receipts.length, 12);
    assert.equal(f.session.localLabel(first.items[0].alias), undefined);
    assert.equal(f.session.localLabel(first.preset.alias), 'PRIVATE_PRESET');
    f.ctx.chatId = 'different';
    f.emit('CHAT_CHANGED');
    assert.equal(f.session.receipts.length, 0);
    assert.equal(f.session.localLabel(first.preset.alias), undefined);
});

test('only a closed, versioned set of safe variable counts can leave the device', t => {
    assert.deepEqual(sanitizeVariablesSlot(), empty);
    const f = fixture(t, { getVariables: () => valid });
    const doc = f.run();
    assert.deepEqual(doc.variables, valid);
    assert.notEqual(doc.variables.counts, valid.counts);
    assert.equal(doc.confidence, 'verified');
    anonymous(doc);
    for (const bad of [null, 'PRIVATE_VARIABLE', { ...valid, schemaVersion: 2 }, { ...valid, status: 'PRIVATE_VALUE' },
        { ...valid, name: 'PRIVATE_VARIABLE' }, { ...valid, counts: { ...valid.counts, key: 'PRIVATE_KEY' } },
        ...[-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '3', { nested: 'PRIVATE_VALUE' }, ['PRIVATE_VALUE']]
            .map(total => ({ ...valid, counts: { ...valid.counts, total } }))]) {
        assert.deepEqual(sanitizeVariablesSlot(bad), empty);
        const safe = exportAnonymousReceipt(doc, bad);
        assert.deepEqual(safe.variables, empty);
        assert.ok(safe.reasons.includes('variables_invalid'));
        anonymous(safe);
        assert.equal(validateAnonymousReceipt({ ...doc, variables: bad }), false);
    }
});

test('export rebuilds every level, rejects arbitrary enum and alias payloads and refuses false verified claims', t => {
    const doc = fixture(t).run();
    const contradictory = structuredClone(doc);
    contradictory.observedStage = 'chat_completion_prompt_ready';
    contradictory.confidence = 'unverified';
    contradictory.reasons = ['third_party_mutation'];
    contradictory.summary.unverified = contradictory.summary.items;
    contradictory.summary.verified = 0;
    for (const row of contradictory.items) {
        row.confidence = 'unverified';
        row.reasons = ['third_party_mutation'];
    }
    assert.equal(validateAnonymousReceipt(contradictory), false, 'a missing settings stage must be explicit');
    const polluted = structuredClone(doc);
    for (const row of [polluted, polluted.scope, polluted.preset, polluted.items[0], polluted.summary]) {
        row.private = 'PRIVATE_KEY';
        row.toJSON = () => 'PRIVATE_VARIABLE';
    }
    assert.deepEqual(exportAnonymousReceipt(polluted), doc);
    assert.equal(validateAnonymousReceipt(polluted), false);
    for (const change of [
        value => { value.format = 'quilvori-story-turn'; }, value => { value.version = 2; },
        value => { value.evidenceClaim = 'provider_received'; }, value => { value.observedStage = 'generation_started'; },
        value => { value.scope.alias = 'PRIVATE_PROFILE'; }, value => { value.preset.alias = 'PRIVATE_PRESET'; },
        value => { value.items[0].role = 'PRIVATE_MODEL'; }, value => { value.items[0].charLength = -1; },
        value => { value.items[0].alias = 'PRIVATE_ID'; }, value => { value.reasons.push('PRIVATE_MESSAGE'); },
        value => { value.summary.verified++; }, value => { value.items[0].confidence = 'unverified'; },
    ]) {
        const copy = structuredClone(doc);
        change(copy);
        assert.equal(validateAnonymousReceipt(copy), false, String(change));
    }
});

test('all six companion translations cover every diagnostic reason with matching placeholders', () => {
    const keys = Object.keys(messages.en).filter(key => key.startsWith('diag') || key === 'presetDiagnostics').sort();
    for (const reason of ['prompt_stage_missing', 'settings_stage_missing', 'third_party_mutation', 'squashed_system_messages',
        'missing_prompt_collection', 'collection_mismatch', 'concurrent_generation', 'non_openai_api', 'scope_missing',
        'candidate_changed', 'preset_dirty', 'ui_meta_invalid', 'regex_prompt_rewrite', 'custom_provider_active',
        'unsupported_message', 'variables_invalid', 'observation_failed']) assert.ok(keys.includes('diag_' + reason), reason);
    const placeholders = value => value.match(/\{[^{}]+\}/g)?.sort() ?? [];
    assert.deepEqual(Object.keys(messages).sort(), ['en', 'ja', 'ko', 'ru', 'th', 'zh']);
    for (const phrases of Object.values(messages)) {
        assert.deepEqual(Object.keys(phrases).filter(key => key.startsWith('diag') || key === 'presetDiagnostics').sort(), keys);
        for (const key of keys) {
            assert.ok(phrases[key].trim(), key);
            assert.deepEqual(placeholders(phrases[key]), placeholders(messages.en[key]), key);
        }
    }
});

// Only the shared host acceptance flow can use the synthetic disk and provider.
// Diagnostic traffic consists solely of the initial extension script loads.
test('Chrome: read-only diagnostics, real downloads, ten clean toggles and the shared ST acceptance flow', async () => {
    const files = new Map(), unexpected = [], writes = [], loads = [], disk = new Map();
    let integration = false, answer, hold = false, held;
    const mock = {
        requests: [],
        answerNext(value) { answer = value; },
        holdNext() { hold = true; },
        release() { held?.destroy(); held = null; },
    };
    for (const file of ['index.js', 'runtime.js', 'pack-panel.js', 'strings.js', 'preset-diagnostics.js', 'style.css',
        'pack.js', 'pack-worker.js', 'importer.js', 'preset-drawer.js', 'cliche-radar.js', 'text-analysis.js']) {
        files.set('/' + file, await readFile(new URL('../extensions/quilvori-story/' + file, import.meta.url)));
    }
    files.set('/openai.js', 'export const promptManager=window.pm, oai_settings=window.ctx.chatCompletionSettings,' +
        'settingsToUpdate={stream_openai:["","stream_openai",true,false],squash_system_messages:["","squash_system_messages",true,false]},' +
        'getPresetApplicationPromise=async()=>{};');
    files.set('/scripts/openai.js', 'export * from "/openai.js";');
    files.set('/script.js', 'export const is_send_press=false,isChatSaving=false,' +
        'sendMessageAsUser=async mes=>window.ctx.chat.push({mes,is_user:true});');
    files.set('/regex/engine.js', 'export const getRegexScripts=()=>[];');
    files.set('/world-info.js', 'export const worldInfoCache=new Map();');
    const server = createServer(async (req, res) => {
        if (req.url === '/') return res.end('<!doctype html><html lang="zh"><link rel="stylesheet" href="/style.css">' +
            '<body><div id="extensions_settings2"></div><div id="extensionsMenu"></div><select id="settings_preset_openai" hidden></select></body></html>');
        if (req.method === 'GET' && files.has(req.url)) {
            loads.push(req.url);
            return res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(files.get(req.url));
        }
        if (integration && req.method === 'POST') {
            res.setHeader('Content-Type', 'application/json');
            if (req.url === '/fixture-generation') {
                let body = '';
                for await (const part of req) body += part;
                mock.requests.push(JSON.parse(body));
                res.setHeader('Connection', 'close');
                if (hold) {
                    hold = false;
                    held = res;
                    res.on('close', () => { if (held === res) held = null; });
                    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'close' });
                    res.flushHeaders();
                    return;
                }
                res.end(JSON.stringify({ answer }));
                answer = undefined;
                return;
            }
            if (req.url === '/api/settings/get') return res.end(JSON.stringify({
                openai_setting_names: [...disk.keys()], openai_settings: [...disk.values()],
            }));
            if (req.url === '/api/presets/save') {
                let body = '';
                for await (const part of req) body += part;
                const write = JSON.parse(body);
                writes.push(write);
                disk.set(write.name, write.preset);
                return res.end(JSON.stringify({ name: write.name }));
            }
        }
        if (req.url !== '/favicon.ico') unexpected.push([req.method, req.url]);
        res.writeHead(404).end();
    });
    const parent = await realpath(tmpdir()), profile = await mkdtemp(path.join(parent, 'quilvori-diagnostics-'));
    let chrome, tab;
    try {
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        const origin = 'http://127.0.0.1:' + server.address().port + '/';
        const binary = process.env.CHROME_BIN || (process.platform === 'win32'
            ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
            : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
        const port = await debugPort();
        chrome = spawn(binary, ['--headless=new', '--no-first-run', '--disable-gpu', '--no-default-browser-check',
            '--disable-background-networking', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, origin],
        { windowsHide: true, stdio: 'ignore' });
        let failed;
        chrome.on('error', error => { failed = error; });
        const page = await until(async () => {
            if (failed) throw failed;
            if (chrome.exitCode !== null) throw Error('Chrome exited early');
            const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null);
            return response?.ok && (await response.json()).find(target => target.url === origin);
        }, 'diagnostic page');
        const downloads = await mkdtemp(path.join(profile, 'downloads-'));
        const transfers = browserDownloads(downloads);
        tab = await client(page.webSocketDebuggerUrl, transfers);
        await tab.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: downloads, eventsEnabled: true });
        await until(() => tab.evaluate(() => !!document.getElementById('extensionsMenu')), 'fixture menu');
        const listeners = async () => (await tab.send('Runtime.evaluate', {
            expression: '[window,document,...(window.detached || [])].map(t=>Object.values(getEventListeners(t)).flat().length)',
            includeCommandLineAPI: true, returnByValue: true,
        })).result.value;
        const initial = await listeners();
        const key = async (key, code, windowsVirtualKeyCode) => {
            for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
        };
        const size = width => tab.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
        const capture = async name => {
            if (!process.env.QUILVORI_DIAG_SAMPLE_DIR) return;
            const { data } = await tab.send('Page.captureScreenshot');
            await writeFile(path.join(process.env.QUILVORI_DIAG_SAMPLE_DIR, name + '.png'), Buffer.from(data, 'base64'));
        };
        await size(390);
        await tab.evaluate(setupDiagnostics, events);
        assert.ok(!loads.includes('/preset-diagnostics.js'));
        await tab.evaluate(enableDiagnostics);
        assert.equal(loads.filter(url => url === '/preset-diagnostics.js').length, 1);
        await key('Enter', 'Enter', 13);
        await tab.evaluate(inspectDiagnostics, 390);
        await capture('diagnostics-mobile');
        await tab.evaluate(() => { window.action('close').click(); window.wand().focus(); });
        await size(1440);
        await key(' ', 'Space', 32);
        await tab.evaluate(inspectDiagnostics, 1440);
        await capture('diagnostics-desktop');
        const expected = await tab.evaluate(exerciseDiagnostics);
        const doc = JSON.parse(await readFile(await transfers.nextPath('quilvori-preset-diagnostic.json'), 'utf8'));
        anonymous(doc);
        assert.deepEqual(doc, expected);
        await size(390);
        await tab.evaluate(restartDiagnostics);
        assert.deepEqual(writes, []);
        assert.deepEqual(unexpected, []);
        await size(1440);
        await tab.evaluate(async () => {
            for (const id of ['packImport', 'presetDrawer', 'clicheRadar']) await window.runtime.enableModule(id);
        });
        integration = true;
        try {
            await verifyNativeCompanion({ tab, transfers }, mock);
        } catch (error) {
            throw new Error(await tab.evaluate(() => document.body.innerText.slice(-1200)), { cause: error });
        }
        assert.deepEqual(mock.requests.map(row => row.type), ['normal', 'continue', 'normal']);
        assert.equal(writes.length, 3);
        assert.equal(writes[0].preset.prompt_order[0].order[0].enabled, true);
        assert.equal(writes[1].preset.prompt_order[0].order[0].enabled, false);
        assert.deepEqual(writes[0], writes[2]);
        await tab.evaluate(() => {
            window.runtime.dispose();
            window.check(!window.hub.activeLeases && !window.bus.count() && !window.dialog() && !window.wand() &&
                !window.settings() && !window.urls.size, 'residue after runtime disposal');
        });
        const final = await listeners();
        assert.deepEqual(final.slice(0, 2), initial);
        assert.ok(final.length >= 62 && final.slice(2).every(count => count === 0));
        assert.deepEqual(unexpected, []);
        assert.deepEqual(tab.exceptions, []);
    } finally {
        if (tab) {
            await tab.send('Browser.close').catch(() => {});
            tab.socket.close();
        }
        if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
            await new Promise(resolve => { chrome.once('exit', resolve); chrome.kill(); });
        }
        server.closeAllConnections();
        server.close();
        const actual = await realpath(profile);
        assert.equal(path.dirname(actual), parent);
        assert.match(path.basename(actual), /^quilvori-diagnostics-/);
        await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
});

async function setupDiagnostics(eventTypes) {
    document.body.style.cssText = 'background:#161a23;color:#f3f4f7;font:16px system-ui;--SmartThemeBlurTintColor:#262c38;' +
        '--SmartThemeBodyColor:#f3f4f7;--SmartThemeBorderColor:#ffffff30;--SmartThemeQuoteColor:#93e0ce';
    const { mountCompanion } = await import('/index.js');
    window.check = (value, why) => { if (!value) throw Error(why); };
    const listeners = new Map();
    window.bus = {
        isReady: true,
        on(key, fn) { if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
        makeLast(key, fn) { this.on(key, fn); },
        makeFirst(key, fn) { listeners.set(key, new Set([fn, ...listeners.get(key) ?? []])); },
        removeListener(key, fn) { listeners.get(key)?.delete(fn); },
        emit(key, ...args) { for (const fn of [...listeners.get(key) ?? []]) fn(...args); },
        count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    };
    const name = 'PRIVATE_PRESET', payload = '<img src=x onerror=window.pwned=1>';
    const saved = {
        prompts: [{ identifier: 'main', name: 'PRIVATE_BLOCK ' + payload, role: 'system', content: 'PRIVATE_PROMPT' },
            { identifier: 'charDescription', marker: true }, { identifier: 'worldInfoBefore', marker: true },
            { identifier: 'chatHistory', marker: true }],
        prompt_order: [{ character_id: 100001, order: ['main', 'charDescription', 'worldInfoBefore', 'chatHistory']
            .map(identifier => ({ identifier, enabled: true })) }],
        extensions: {}, squash_system_messages: false,
    };
    const live = { ...structuredClone(saved), preset_settings_openai: name };
    const registry = { presets: [saved], preset_names: { [name]: 0 }, settings: live };
    const select = document.querySelector('#settings_preset_openai');
    select.append(new Option(name, '0'));
    const manager = {
        select, findPreset: key => registry.preset_names[key], getPresetList: () => registry,
        getSelectedPresetName: () => select.selectedOptions[0].textContent,
        selectPreset(value) {
            select.value = String(value);
            Object.assign(live, structuredClone(registry.presets[value]), { preset_settings_openai: this.getSelectedPresetName() });
        },
    };
    window.hostWrites = [];
    window.ctx = {
        mainApi: 'openai', profileId: 'PRIVATE_PROFILE', characters: [{ name: 'PRIVATE_CHARACTER', avatar: 'PRIVATE_AVATAR.png' }],
        characterId: 0, chatId: 0, getCurrentChatId() { return this.chatId; },
        eventSource: bus, eventTypes, extensionSettings: { other: true },
        chatCompletionSettings: live, getPresetManager: () => manager, getCurrentLocale: () => document.documentElement.lang,
        chat: [{ mes: 'PRIVATE_MESSAGE', extra: { preserved: true } }],
        getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
        saveChat: () => window.hostWrites.push('chat'), saveSettingsDebounced: () => window.hostWrites.push('settings'),
    };
    window.pm = { configuration: { promptOrder: { strategy: 'global' } }, render() {} };
    let controller;
    ctx.generate = (type, options, dryRun) => window.generate(dryRun ? 'dry' : type === 'continue' ? 'hold' : 'reply');
    ctx.stopGeneration = () => {
        controller.abort();
        ctx.isGenerating = false;
        bus.emit('GENERATION_ENDED');
        bus.emit('GENERATION_STOPPED');
    };
    window.generate = async mode => {
        const type = mode === 'hold' ? 'continue' : 'normal', dry = mode === 'dry';
        ctx.isGenerating = !dry;
        const collection = live.prompts.map(p => ({ identifier: p.identifier, role: p.role || 'system',
            content: p.content || 'PRIVATE_MESSAGE ' + p.identifier }));
        collection.push({ identifier: 'chatHistory', role: 'assistant', content: 'PRIVATE_MESSAGE' });
        pm.messages = { getCollection: () => collection.map(item => ({ identifier: item.identifier, getCollection: () => [item] })) };
        const chat = collection.map(({ role, content }) => ({ role, content }));
        bus.emit('GENERATION_STARTED', type, {}, dry);
        bus.emit('CHAT_COMPLETION_PROMPT_READY', { chat, dryRun: dry });
        bus.emit('GENERATE_AFTER_DATA', { prompt: chat }, dry);
        if (dry) return;
        bus.emit('CHAT_COMPLETION_SETTINGS_READY', { type, messages: chat.slice(), model: 'PRIVATE_MODEL',
            headers: { Authorization: 'sk-PRIVATE_KEY' } }, { customProviderId: null });
        if (mode === 'hold' || mode === 'reply') {
            controller = new AbortController();
            const response = await fetch('/fixture-generation', {
                method: 'POST', body: JSON.stringify({ type }), signal: controller.signal,
            });
            ctx.chat.push({ mes: (await response.json()).answer, extra: {} });
        }
        ctx.isGenerating = false;
        bus.emit('MESSAGE_RECEIVED', ctx.chat.length - 1, type);
        bus.emit('GENERATION_ENDED');
    };
    window.detached = [];
    window.before = JSON.stringify([ctx.chat, ctx.extensionSettings, registry]);
    window.originalFetch = window.fetch;
    window.originalXHR = window.XMLHttpRequest;
    window.urls = new Set();
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => { const url = create(blob); urls.add(url); return url; };
    URL.revokeObjectURL = url => { urls.delete(url); revoke(url); };
    window.SillyTavern = { getContext: () => ctx };
    const options = { moduleSettings: { story: false, packImport: false, presetDrawer: false, clicheRadar: false, presetDiagnostics: false },
        saveModuleSettings() {}, loaders: { host: async () => ({}) } };
    window.runtime = mountCompanion(options);
    await runtime.ready;
    window.duplicate = () => mountCompanion(options);
    window.hub = window.QuilvoriCompanionHub;
    window.wand = () => document.querySelector('#quilvori-preset-diag-wand');
    window.settings = () => document.querySelector('#quilvori-preset-diag-settings');
    window.dialog = () => document.querySelector('#quilvori-preset-diag');
    window.action = name => dialog().querySelector('[data-action="' + name + '"]');
    window.baseCount = bus.count();
    window.label = (await import('/strings.js')).label;
    check(!wand() && !settings() && !dialog() && hub.activeLeases === 1, 'disabled diagnostic UI or lease');
    window.fit = () => {
        const rect = dialog().getBoundingClientRect();
        check(rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight, 'outside viewport');
        for (const el of [dialog(), ...dialog().querySelectorAll('.qs-diag-body, .qs-diag-pair, pre, li, footer')]) {
            check(el.scrollWidth <= el.clientWidth + 1, 'overflow ' + el.tagName + '.' + el.className);
        }
    };
}

async function enableDiagnostics() {
    const { hub, runtime, wand, check, bus, settings } = window;
    const right = { profileId: 'PRIVATE_PROFILE', featureId: 'preset-diagnostics', workId: 'character:PRIVATE_AVATAR.png' };
    const access = [];
    const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) { access.push(key); return get.call(this, key); };
    Storage.prototype.setItem = function (key, text) { access.push(key); return set.call(this, key, text); };
    await runtime.enableModule('presetDiagnostics');
    check(runtime.state('presetDiagnostics').status === 'read-only' && !access.length, 'diagnostic revision access');
    Storage.prototype.getItem = get;
    Storage.prototype.setItem = set;
    check(hub.activeLeases === 2 && wand() && settings(), 'owner');
    const writer = hub.acquire({ ...right, right: 'write' });
    check(writer.status === 'granted', 'consumed a write lease');
    const duplicate = window.duplicate();
    await duplicate.ready;
    check(duplicate.state('presetDiagnostics').reason === 'owner-conflict' &&
        document.querySelectorAll('#quilvori-preset-diag-wand').length === 1, 'second owner');
    window.generate('sample');
    duplicate.dispose();
    const original = wand();
    hub.release(writer);
    await runtime.ready;
    check(wand() === original && bus.count() === window.baseCount + 8, 'writer release or listener count');
    wand().focus();
}

function inspectDiagnostics(width) {
    const { check, dialog, label, fit } = window;
    check(innerWidth === width && dialog()?.open, 'keyboard open');
    check(dialog().querySelectorAll('option').length === 1, 'duplicate capture');
    check(dialog().querySelector('[data-confidence=verified]') && dialog().querySelector('[data-stage=chat_completion_settings_ready]'),
        'verified stage');
    check(dialog().textContent.includes(label('diagNotice')), 'claim');
    fit();
}

async function exerciseDiagnostics() {
    const { check, dialog, action, label, ctx } = window;
    const local = dialog().querySelector('details');
    local.open = true;
    check(local.querySelector('bdi[data-no-translate]') && local.textContent.includes('PRIVATE_BLOCK <img') &&
        !dialog().querySelector('img') && !window.pwned, 'unsafe label');
    const pre = dialog().querySelector('pre[data-no-translate]'), clean = pre.textContent;
    const clipboard = value => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
    let copied;
    clipboard({ writeText: async text => { copied = text; } });
    pre.textContent = 'PRIVATE_VALUE';
    action('copy').click();
    await Promise.resolve();
    check(copied === clean && dialog().textContent.includes(label('diagCopied')), 'copied mutable DOM');
    action('download').click();
    check(window.urls.size === 1, 'missing blob URL');
    for (const value of [undefined, { writeText: async () => { throw Error('denied'); } }]) {
        clipboard(value);
        window.getSelection().removeAllRanges();
        action('copy').click();
        await Promise.resolve();
        check(window.getSelection().toString() === clean && dialog().textContent.includes(label('diagManual')), 'manual copy');
    }
    check(!window.hostWrites.length && !localStorage.length && window.originalFetch === window.fetch &&
        window.originalXHR === window.XMLHttpRequest && window.before === JSON.stringify([ctx.chat, ctx.extensionSettings,
            ctx.getPresetManager().getPresetList()]), 'host side effects');
    return JSON.parse(clean);
}

async function restartDiagnostics() {
    const { runtime, bus, baseCount, hub, check, dialog, wand, settings, fit } = window;
    const previous = dialog().querySelector('pre').textContent;
    window.generate('sample');
    check(dialog().querySelectorAll('option').length === 2, 'recent history');
    const picker = dialog().querySelector('select');
    picker.selectedIndex = 1;
    picker.dispatchEvent(new Event('change'));
    check(dialog().querySelector('pre').textContent === previous, 'previous receipt');
    picker.selectedIndex = 0;
    picker.dispatchEvent(new Event('change'));
    check(dialog().querySelector('pre').textContent !== previous, 'history selection');
    for (const lang of ['en', 'zh', 'ja', 'ko', 'ru', 'th']) {
        document.documentElement.lang = lang;
        window.action('close').click();
        settings().click();
        check(window.action('download').textContent === window.label('diagDownload') &&
            window.action('copy').textContent === window.label('diagCopy') &&
            dialog().textContent.includes(window.label('diagNotice')), 'locale ' + lang);
        for (const details of dialog().querySelectorAll('details')) details.open = true;
        fit();
    }
    for (let i = 0; i < 10; i++) {
        const current = dialog();
        window.detached.push(wand(), settings(), current, current.querySelector('select'), window.action('close'), current.querySelector('footer'));
        await runtime.disableModule('presetDiagnostics');
        check(!wand() && !settings() && !dialog() && !current.open && !current.querySelector('pre') && !window.urls.size, 'DOM or blob residue');
        check(hub.activeLeases === 1 && bus.count() === baseCount, 'lease or listener residue');
        await runtime.enableModule('presetDiagnostics');
        settings().click();
        check(dialog().open && !dialog().querySelector('option') && hub.activeLeases === 2 &&
            bus.count() === baseCount + 8, 'history or listener residue after remount');
        window.generate('sample');
        check(dialog().querySelectorAll('option').length === 1, 'stale capture');
    }
    window.action('close').click();
    check(!localStorage.length && !window.hostWrites.length, 'unexpected persistence');
}
