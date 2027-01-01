import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { client, debugPort, until } from '../scripts/smoke-chromium.mjs';
import { createPresetSession } from '../extensions/quilvori-story/preset-drawer.js';
import { createOwnershipHub, createRuntime } from '../extensions/quilvori-story/runtime.js';
import { messages } from '../extensions/quilvori-story/strings.js';

const events = ['CHAT_CHANGED', 'OAI_PRESET_CHANGED_BEFORE', 'OAI_PRESET_CHANGED_AFTER', 'PRESET_CHANGED',
    'SETTINGS_LOADED', 'MAIN_API_CHANGED', 'OAI_PRESET_SAVED', 'SETTINGS_UPDATED'];
const eventTypes = Object.fromEntries(events.map(key => [key, key]));
const uiOf = data => data.extensions.quilvori_preset_ui.scopes[0];
const order = data => data.prompt_order[1].order;
const turn = () => new Promise(resolve => setImmediate(resolve));

function sample() {
    const prompts = [
        { identifier: 0, name: 'Calm', content: 'original words' },
        { identifier: '00', name: 'Bold', content: 'different words', enabled: false },
        { identifier: 'divider', name: '━━ Style ━━', content: '  ' },
        { identifier: 'main', name: 'Main <i>prose</i>', marker: false, content: 'keep this' },
        { identifier: 'lock', name: 'Locked' }, { identifier: 'custom', marker: true },
        ...['nsfw', 'jailbreak', 'enhanceDefinitions', 'worldInfoBefore', 'personaDescription', 'charDescription',
            'charPersonality', 'scenario', 'worldInfoAfter', 'dialogueExamples', 'chatHistory'].map(identifier => ({ identifier })),
    ];
    const scope = {
        scopeId: 100001, toggleableIdentifiers: ['0', '00', 'main', 'missing', 'divider', 'chatHistory', 'custom'],
        groups: [{ id: 0, name: 'Tone', members: [0, '00'], exclusive: true },
            { id: '00', name: 'Notes', members: ['lock', 'missing'] }],
        presets: [{ id: 0, name: 'Switch', enable: ['00'], disable: ['main'] },
            { id: 'both', name: 'Incompatible', enable: [0, '00'], disable: [] },
            ...['lock', 'divider', 'custom', 'chatHistory', 'missing'].map(id => ({ id, name: id, enable: ['00'], disable: [id] }))],
    };
    return {
        temperature: 0.38, custom_url: 'https://device.invalid', openai_model: 'saved-device', unknown: { version: 3 },
        prompts, prompt_order: [
            { character_id: '0', order: [{ identifier: 'main', enabled: true }] },
            { character_id: '100001', order: [
                { identifier: '0', enabled: true, vendor: 'keep' }, { identifier: '00' },
                ...prompts.slice(2).map(({ identifier }) => ({ identifier, enabled: true })),
                { identifier: 0, enabled: true }, { identifier: 'main', enabled: true },
            ] },
            { character_id: '00', order: [{ identifier: 'main', enabled: false }] },
        ],
        extensions: { quilvori_preset_ui: { version: 1, scopes: [scope], extra: true }, unrelated: { nested: [0] } },
    };
}

function fixture(t, configure, options = {}) {
    const disk = sample(), live = structuredClone(disk), bus = new EventEmitter();
    const registry = { presets: [structuredClone(disk)], preset_names: { Current: 0 }, settings: live };
    Object.assign(live, { temperature: 0.97, openai_model: 'unsaved-device', preset_settings_openai: 'Current' });
    const calls = [], posts = [], activity = {}, renders = [];
    const openai = { promptManager: { configuration: { promptOrder: { strategy: 'global' } }, render: value => renders.push(value) } };
    const manager = { getPresetList: () => registry, getSelectedPresetName: () => 'Current',
        savePreset() { throw Error('must not serialize live settings'); } };
    const ctx = { characterId: 0, characters: [{ avatar: 'Mate.png' }], chatId: 0, profileId: 'profile', mainApi: 'openai',
        chatCompletionSettings: live, getPresetManager: () => manager, getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
        eventSource: bus, eventTypes, saveSettingsDebounced() { data.saves++; bus.emit('SETTINGS_UPDATED'); } };
    const data = { ctx, live, disk, registry, manager, calls, posts, openai, bus, activity, renders, saves: 0, commits: 0 };
    configure?.(data);
    t.mock.method(globalThis, 'fetch', async (url, request) => {
        const body = JSON.parse(request.body);
        calls.push(url);
        if (url === '/api/settings/get') {
            await data.onRead?.(request.signal);
            return Response.json({ openai_setting_names: ['Other', 'Current'], openai_settings: [{}, JSON.stringify(data.disk)] });
        }
        if (url !== '/api/presets/save') throw Error('unexpected request');
        posts.push(body);
        if (data.onWrite) return data.onWrite(body, request.signal);
        data.disk = structuredClone(body.preset);
        return Response.json({ name: body.name });
    });
    data.options = { getContext: () => ctx, activity, openai, commitWrite: () => { data.commits++; return true; }, ...options };
    data.session = createPresetSession(data.options);
    t.after(() => data.session.dispose());
    data.session.check();
    return data;
}

function stage(session) {
    session.toggle('main', false);
    session.review();
    assert.equal(session.confirming, true);
}

async function save(session) {
    stage(session);
    await session.save();
}

test('explicit controls plan atomically on top of the draft and never write during review', async t => {
    const { session, live, registry, disk, calls } = fixture(t);
    const before = structuredClone({ live, registry, disk });
    const { draft } = session;
    assert.equal(draft.global, true);
    assert.equal(draft.scopeId, '100001');
    assert.equal(draft.groups[0].exclusive, true);
    assert.equal(draft.groups[2].title, 'drawerOther');
    assert.equal(draft.groups[2].items.filter(row => row.id === 'main').length, 1);
    session.toggle('00', true);
    assert.deepEqual([...draft.staged], [['00', true], ['0', false]]);
    session.toggle(0, true);
    assert.equal(draft.staged.size, 0);
    session.mode('0');
    assert.deepEqual([...draft.staged], [['00', true], ['main', false], ['0', false]]);
    session.discard();
    assert.equal(draft.staged.size, 0);
    for (const [id, reason] of Object.entries({ both: 'drawerConflict', lock: 'drawerRestricted', divider: 'drawerFixed',
        custom: 'drawerFixed', chatHistory: 'drawerFixed', missing: 'drawerMissing' })) {
        assert.equal(draft.modeReason(draft.modes.find(m => m.id === id)), reason);
        session.mode(id);
        assert.equal(session.notice, reason);
        assert.equal(draft.staged.size, 0);
        if (id !== 'both') {
            session.toggle(id, true);
            assert.equal(session.notice, reason);
            assert.equal(draft.staged.size, 0);
        }
    }
    session.toggle('main', false);
    await session.save();
    session.review();
    session.cancel();
    await session.save();
    assert.deepEqual({ live, registry, disk }, before);
    assert.deepEqual(calls, []);
});

for (const peer of ['lock', 'missing', 'chatHistory']) {
    test('exclusive switch cannot partly apply when a peer is blocked: ' + peer, t => {
        const { session } = fixture(t, ({ live }) => {
            const scope = uiOf(live);
            scope.groups.pop();
            scope.groups[0].members.push(peer);
        });
        const { draft } = session;
        assert.ok(draft.toggleReason(draft.lookup('00')));
        session.toggle('00', true);
        session.mode(0);
        assert.equal(draft.staged.size, 0);
    });
}

for (const [issue, corrupt] of Object.entries({
    future: ui => { ui.version = 2; },
    empty: ui => { delete ui.version; },
    invalidScope: ui => { ui.scopes[0].scopeId = ''; },
    duplicateScope: ui => ui.scopes.push({ ...ui.scopes[0], scopeId: '100001' }),
    duplicatePermission: ui => ui.scopes[0].toggleableIdentifiers.push(0),
    duplicateMember: ui => ui.scopes[0].groups[1].members.push('0'),
    invalidExclusive: ui => { ui.scopes[0].groups[0].exclusive = 'true'; },
    unnamed: ui => { ui.scopes[0].presets[0].name = ' '; },
    duplicateGroup: ui => { ui.scopes[0].groups[1].id = '0'; },
    duplicateMode: ui => { ui.scopes[0].presets[1].id = '0'; },
    emptyGroup: ui => { ui.scopes[0].groups[0].members = []; },
    emptyMode: ui => { ui.scopes[0].presets[0] = { id: 0, name: 'Empty', enable: [], disable: [] }; },
    conflictingMode: ui => ui.scopes[0].presets[0].disable.push('00'),
})) {
    test('invalid or future metadata is read-only: ' + issue, async t => {
        const { session, live, calls } = fixture(t, ({ live }) => corrupt(live.extensions.quilvori_preset_ui));
        const original = structuredClone(live);
        assert.equal(session.draft.reason, issue === 'future' ? 'drawerVersion' : 'drawerInvalid');
        session.toggle('main', false);
        session.review();
        await session.save();
        assert.deepEqual(calls, []);
        assert.deepEqual(live, original);
    });
}

test('generic mode preserves independent choices, first rows and all eight native markers', async t => {
    const { session, disk, live, registry, posts } = fixture(t, data => {
        for (const doc of [data.live, data.disk, data.registry.presets[0]]) delete doc.extensions;
    });
    const before = structuredClone(disk);
    const { draft } = session;
    assert.equal(draft.modes.length, 0);
    assert.equal(draft.groups[1].name, '━━ Style ━━');
    assert.ok(draft.groups.every(g => !g.exclusive));
    session.toggle('00', true);
    assert.deepEqual([...draft.staged], [['00', true]]);
    for (const id of ['main', 'nsfw', 'jailbreak', 'enhanceDefinitions']) {
        session.toggle(id, false);
        assert.equal(draft.staged.get(id), false);
    }
    for (const p of live.prompts.slice(-8)) assert.equal(draft.toggleReason(draft.lookup(p.identifier)), 'drawerFixed', p.identifier);
    assert.equal(draft.toggleReason(draft.lookup('divider')), 'drawerFixed');
    session.review();
    await session.save();
    assert.equal(posts.length, 1);
    for (const doc of [posts[0].preset, live, registry.presets[0]]) {
        assert.ok(!Object.hasOwn(doc, 'extensions'));
        assert.deepEqual(order(doc).slice(-2), order(before).slice(-2));
    }
});

for (const source of ['absent', 'own empty', 'different prompts', 'different order', 'other scope']) {
    test('registered metadata fallback: ' + source, t => {
        const { session } = fixture(t, ({ live }) => {
            if (source === 'other scope') uiOf(live).scopeId = 0;
            else if (source === 'own empty') live.extensions = {};
            else delete live.extensions;
            if (source === 'different prompts') live.prompts[0].content = 'dirty';
            if (source === 'different order') order(live).reverse();
        });
        assert.equal(session.draft.modes.length > 0, source === 'absent');
    });
}

for (const strategy of ['character', 'nested character', 'global active zero', 'explicit fallback', 'no manager']) {
    test('only the host-selected scope is changed: ' + strategy, async t => {
        const { session, posts, disk } = fixture(t, ({ openai, ctx }) => {
            const pm = openai.promptManager;
            if (strategy === 'no manager') delete openai.promptManager;
            else if (strategy === 'nested character') pm.configuration.promptOrder.strategy = 'character';
            else if (strategy !== 'global active zero') pm.configuration.promptOrderStrategy = 'character';
            if (strategy === 'character') pm.activeCharacter = { id: '00' };
            if (strategy === 'global active zero') pm.activeCharacter = { id: 0 };
            if (strategy === 'explicit fallback') {
                ctx.characterId = 5;
                pm.getPromptOrderForCharacter = char => char.id === 5 && order(ctx.chatCompletionSettings);
            }
        });
        const expected = structuredClone(disk);
        const index = strategy === 'character' ? 2 : ['explicit fallback', 'no manager'].includes(strategy) ? 1 : 0;
        assert.equal(session.draft.global, !['character', 'nested character'].includes(strategy));
        const row = expected.prompt_order[index].order.find(r => r.identifier === 'main');
        row.enabled = !row.enabled;
        session.toggle('main', row.enabled);
        session.review();
        await session.save();
        assert.deepEqual(posts, [{ apiId: 'openai', name: 'Current', preset: expected }]);
    });
}

for (const [issue, setup] of Object.entries({
    group: ({ ctx, openai }) => { ctx.groupId = 0; openai.promptManager.configuration.promptOrderStrategy = 'character'; },
    missing: ({ live }) => live.prompt_order.splice(1, 1),
    noCharacter: ({ ctx, openai }) => { delete ctx.characterId; openai.promptManager.configuration.promptOrderStrategy = 'character'; },
    cachedCharacter: ({ ctx, openai }) => {
        ctx.characterId = undefined;
        openai.promptManager.configuration.promptOrderStrategy = 'character';
        openai.promptManager.activeCharacter = { id: '0' };
    },
    noGlobalGuess: ({ ctx, openai }) => { ctx.characterId = 8; openai.promptManager.configuration.promptOrderStrategy = 'character'; },
    wrongApi: ({ ctx }) => { ctx.mainApi = 'textgenerationwebui'; },
    wrongName: ({ manager }) => { manager.getSelectedPresetName = () => 'Other'; },
    ambiguous: ({ registry }) => { registry.preset_names.Alias = 0; },
    duplicateScope: ({ live }) => live.prompt_order.push({ character_id: 100001, order: [] }),
})) {
    test('unsafe host context remains read-only: ' + issue, async t => {
        const { session, calls } = fixture(t, setup);
        assert.ok(session.draft.reason);
        session.toggle('main', false);
        session.review();
        await session.save();
        assert.deepEqual(calls, []);
    });
}

test('verified save and one undo touch only the first enabled flags and restore omitted fields', async t => {
    const data = fixture(t);
    const { session, registry, live, posts, calls, renders, bus, activity } = data;
    const original = structuredClone(data.disk), previous = structuredClone(live);
    const scopeRows = order(live), originalRow = scopeRows[0];
    const expected = structuredClone(original);
    const updated = structuredClone(live);
    for (const doc of [expected, updated]) {
        order(doc)[0].enabled = false;
        order(doc)[1].enabled = true;
        order(doc)[3].enabled = false;
    }
    session.mode(0);
    session.review();
    assert.equal(calls.length, 0);
    data.onWrite = body => {
        data.disk = body.preset;
        bus.emit('OAI_PRESET_SAVED', { presetName: 'Current', data: data.disk });
        return Response.json({ name: body.name });
    };
    const pending = session.save();
    assert.ok(activity.presetDrawer);
    await session.save();
    await pending;
    assert.equal(session.notice, 'drawerSaved');
    assert.equal(activity.presetDrawer, undefined);
    assert.deepEqual(posts, [{ apiId: 'openai', name: 'Current', preset: expected }]);
    assert.deepEqual(data.disk, expected);
    assert.deepEqual(registry.presets[0], expected);
    assert.notEqual(registry.presets[0], data.disk);
    assert.deepEqual(live, updated);
    assert.equal(order(live), scopeRows);
    assert.equal(order(live)[0], originalRow);
    assert.equal(data.saves, 1);
    assert.equal(data.commits, 1);
    assert.deepEqual(renders, [false]);
    assert.equal(session.canUndo, true);
    bus.emit('SETTINGS_UPDATED');
    assert.equal(session.canUndo, true);
    await session.undo();
    await session.undo();
    assert.equal(session.notice, 'drawerUndone');
    assert.equal(session.canUndo, false);
    assert.deepEqual(posts[1].preset, original);
    assert.deepEqual(data.disk, original);
    assert.deepEqual(registry.presets[0], original);
    assert.deepEqual(live, previous);
    assert.equal(data.saves, 2);
    assert.equal(data.commits, 2);
    assert.deepEqual(renders, [false, false]);
    assert.deepEqual(calls, Array(2).fill(['/api/settings/get', '/api/presets/save', '/api/settings/get']).flat());
});

for (const [issue, change] of Object.entries({
    prompt: doc => { doc.prompts[0].content = 'new words'; },
    order: doc => { order(doc).reverse(); },
    metadata: doc => { uiOf(doc).groups[0].name = 'different'; },
    scope: doc => { doc.prompt_order.splice(1, 1); },
})) {
    test('disk drift blocks saving and clears the draft: ' + issue, async t => {
        const data = fixture(t);
        change(data.disk);
        await save(data.session);
        assert.equal(data.session.notice, 'preset-dirty');
        assert.equal(data.session.draft.staged.size, 0);
        assert.equal(data.posts.length, 0);
        assert.equal(data.saves, 0);
    });
    test('silent live drift blocks confirmation before any request: ' + issue, async t => {
        const { live, session, calls } = fixture(t);
        stage(session);
        change(live);
        await session.save();
        assert.equal(session.notice, 'drawerChanged');
        assert.equal(session.draft.staged.size, 0);
        assert.deepEqual(calls, []);
    });
}

test('other disk fields are preserved from the newest disk version, never from the registry or the editor', async t => {
    const data = fixture(t);
    data.disk.extensions.unrelated.nested.push('other');
    data.disk.temperature = 0.25;
    const before = structuredClone(data.disk);
    await save(data.session);
    assert.equal(data.disk.temperature, 0.25);
    assert.deepEqual(data.disk.extensions, before.extensions);
    await data.session.undo();
    assert.deepEqual(data.disk, before);
});

for (const [issue, block] of Object.entries({
    generating: ({ ctx }) => { ctx.isGenerating = () => true; },
    saving: ({ ctx }) => { ctx.isChatSaving = true; },
    story: ({ activity }) => { activity.story = {}; },
    pack: ({ activity }) => { activity.packImport = {}; },
    transition: ({ openai }) => { openai.isCustomConnectionTransition = () => true; },
})) {
    test('busy gate before reading and after the async disk read: ' + issue, async t => {
        const data = fixture(t);
        const initial = { ...data.ctx };
        block(data);
        await save(data.session);
        assert.deepEqual(data.calls, []);
        assert.equal(data.session.notice, issue === 'transition' ? 'connection-transition' : 'drawerBusy');
        data.ctx.isGenerating = initial.isGenerating;
        data.ctx.isChatSaving = initial.isChatSaving;
        delete data.activity.story;
        delete data.activity.packImport;
        delete data.openai.isCustomConnectionTransition;
        data.onRead = () => block(data);
        data.session.review();
        await data.session.save();
        assert.deepEqual(data.calls, ['/api/settings/get']);
        assert.equal(data.activity.presetDrawer, undefined);
    });
}

for (const [result, code] of Object.entries({
    rejected: 'payload-too-large', timeout: 'request-timeout', completed: 'drawerSaved',
    unknown: 'save-unconfirmed', mismatched: 'save-unconfirmed', unreadable: 'save-unconfirmed',
})) {
    test('never repeats a POST after ' + result, async t => {
        const data = fixture(t, null, { requestTimeout: 10 });
        const before = structuredClone(data.live);
        data.onWrite = (body, signal) => {
            if (result === 'rejected') return new Response('', { status: 413 });
            if (result === 'mismatched') return Response.json({ name: 'Current' });
            if (result === 'unreadable') {
                data.onRead = () => { throw Error('disconnected'); };
                return Response.json({ name: 'Current' });
            }
            if (result === 'completed') data.disk = body.preset;
            if (result === 'unknown') data.disk.other = true;
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
        };
        await save(data.session);
        await data.session.save();
        assert.equal(data.session.notice, code);
        assert.equal(data.posts.length, 1);
        assert.equal(data.calls.length, result === 'rejected' ? 2 : 3);
        assert.equal(data.session.canUndo, result === 'completed');
        if (result !== 'completed') assert.deepEqual(data.live, before);
    });
}

for (const phase of ['read', 'write', 'readback']) {
    test('asynchronous live drift never overwrites current edits during ' + phase, async t => {
        const data = fixture(t);
        const change = () => { order(data.live)[3].foreign = true; };
        data.onRead = () => {
            if (phase === (data.posts.length ? 'readback' : 'read')) change();
        };
        data.onWrite = body => {
            data.disk = body.preset;
            if (phase === 'write') change();
            return Response.json({ name: 'Current' });
        };
        await save(data.session);
        assert.equal(data.session.notice, phase === 'read' ? 'drawerChanged' : 'preset-changed');
        assert.equal(data.posts.length, phase === 'read' ? 0 : 1);
        assert.equal(order(data.live)[3].foreign, true);
        assert.equal(order(data.live)[3].enabled, true);
        assert.equal(data.saves + data.commits, 0);
        assert.equal(data.session.canUndo, false);
    });
}

for (const event of events.filter(key => key !== 'SETTINGS_UPDATED')) {
    test(event + ' invalidates the undo token and any pending changes', async t => {
        const { session, bus, posts } = fixture(t);
        await save(session);
        assert.equal(session.canUndo, true);
        bus.emit(event);
        assert.equal(session.canUndo, false);
        assert.equal(session.notice, 'drawerChanged');
        await session.undo();
        assert.equal(posts.length, 1);
        session.toggle('main', true);
        assert.equal(session.draft.staged.size, 1);
        bus.emit(event);
        assert.equal(session.draft.staged.size, 0);
    });
}

for (const [issue, change] of Object.entries({
    character: d => { d.ctx.characterId = 1; },
    group: d => { d.ctx.groupId = '0'; },
    chat: d => { d.ctx.chatId = '00'; },
    mainApi: d => { d.ctx.mainApi = 'other'; },
    name: d => { d.manager.getSelectedPresetName = () => 'Other'; },
    definition: d => { d.live.prompts[0].content += ' changed'; },
    enabled: d => { order(d.live)[3].enabled = true; },
    scope: d => { d.openai.promptManager.activeCharacter = { id: 0 }; },
    extension: d => { uiOf(d.live).groups[0].exclusive = false; },
    disk: d => { d.disk.temperature += 0.1; },
    settings: d => { order(d.live)[0].vendor = 'edited'; d.bus.emit('SETTINGS_UPDATED'); },
})) {
    test('undo refuses a changed ' + issue + ' even without a preset event', async t => {
        const data = fixture(t);
        await save(data.session);
        assert.equal(data.session.canUndo, true);
        change(data);
        if (issue === 'settings') assert.equal(data.session.canUndo, false);
        const current = structuredClone(data.disk);
        await data.session.undo();
        assert.equal(data.session.canUndo, false);
        assert.equal(data.session.notice, issue === 'disk' ? 'preset-dirty' : 'drawerChanged');
        assert.equal(data.posts.length, 1);
        assert.deepEqual(data.disk, current);
    });
}

for (const phase of ['read', 'write', 'readback']) {
    test('disposal aborts an in-flight ' + phase + ' and drops late results', async t => {
        const data = fixture(t);
        const started = Promise.withResolvers(), late = Promise.withResolvers();
        const pause = signal => { started.resolve(signal); return late.promise; };
        data.onRead = signal => {
            if (phase === (data.posts.length ? 'readback' : 'read')) return pause(signal);
        };
        data.onWrite = async (body, signal) => {
            if (phase === 'write') await pause(signal);
            data.disk = body.preset;
            return Response.json({ name: 'Current' });
        };
        const pending = save(data.session);
        const signal = await started.promise;
        data.session.dispose();
        assert.equal(signal.aborted, true);
        await pending;
        late.resolve();
        await turn();
        assert.equal(data.activity.presetDrawer, undefined);
        assert.equal(order(data.live)[3].enabled, true);
        assert.equal(data.commits + data.saves, 0);
        assert.equal(data.calls.length, ['read', 'write', 'readback'].indexOf(phase) + 1);
    });
}

for (const event of ['storage', 'silent', 'switch work']) {
    test('runtime revokes undo on ' + event + ' without another POST', async t => {
        const data = fixture(t);
        data.session.dispose();
        const values = new Map(), target = new EventTarget();
        const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
        const hub = createOwnershipHub({ storage, window: target, tabId: 'first' });
        const other = createOwnershipHub({ storage, window: null, tabId: 'second' });
        let mounted;
        const runtime = createRuntime({ hub, getContext: data.options.getContext, modules: {
            presetDrawer: { featureId: 'preset-drawer', mount(context) {
                mounted = createPresetSession({ ...data.options, ...context });
                mounted.check();
            } },
        } });
        await runtime.mount();
        const old = mounted;
        await save(old);
        assert.ok(old.canUndo);
        if (event === 'switch work') {
            data.ctx.groupId = 0;
            data.bus.emit('CHAT_CHANGED');
            await runtime.ready;
            assert.notEqual(old, mounted);
        } else {
            const remote = other.acquire({ profileId: 'profile', workId: 'character:Mate.png', featureId: 'preset-drawer', right: 'write' });
            assert.equal(other.commitWriteVersion(remote), 'granted');
            if (event === 'storage') target.dispatchEvent(Object.assign(new Event('storage'), { storageArea: storage, key: null }));
        }
        if (event !== 'silent') assert.equal(old.canUndo, false);
        await old.undo();
        assert.equal(old.canUndo, false);
        if (event !== 'switch work') assert.equal(runtime.state('presetDrawer').reason, 'cross-tab-stale');
        assert.equal(data.posts.length, 1);
        runtime.dispose();
        other.dispose();
        assert.equal(hub.activeLeases + data.bus.eventNames().length, 0);
    });
}

test('a failed native repaint reports the verified save and keeps the undo', async t => {
    const { session, openai, posts, live } = fixture(t);
    openai.promptManager.render = async () => { throw Error('render failed'); };
    await save(session);
    assert.equal(posts.length, 1);
    assert.equal(session.notice, 'refresh-failed');
    assert.equal(order(live)[3].enabled, false);
    assert.equal(session.canUndo, true);
    delete openai.promptManager.render;
    await session.undo();
    assert.equal(session.notice, 'drawerUndone');
    assert.equal(order(live)[3].enabled, true);
});

test('an unannounced profile switch while reading disk cancels the write', async t => {
    const data = fixture(t);
    data.onRead = () => { data.ctx.profileId = 'second'; };
    await save(data.session);
    assert.equal(data.posts.length, 0);
    assert.equal(data.session.notice, 'drawerChanged');
    assert.equal(data.session.draft.staged.size, 0);
});

test('the verified undo is revoked if the host changes the order inside render', async t => {
    const data = fixture(t);
    data.openai.promptManager.render = () => { order(data.live).reverse(); };
    await save(data.session);
    assert.equal(data.session.canUndo, false);
    await data.session.undo();
    assert.equal(data.posts.length, 1);
    assert.equal(data.session.notice, 'drawerChanged');
});

test('a native preset event during the undo preflight cancels it even if values match again', async t => {
    const data = fixture(t);
    await save(data.session);
    data.onRead = () => data.bus.emit('OAI_PRESET_SAVED');
    await data.session.undo();
    assert.equal(data.posts.length, 1);
    assert.equal(data.session.notice, 'drawerChanged');
    assert.equal(data.session.canUndo, false);
});

test('six complete locales with matching placeholders', () => {
    const keys = Object.keys(messages.en).sort();
    assert.deepEqual(Object.keys(messages).sort(), ['en', 'ja', 'ko', 'ru', 'th', 'zh']);
    const placeholders = text => text.match(/\{[^{}]+\}/g)?.sort() ?? [];
    for (const dictionary of Object.values(messages)) {
        assert.deepEqual(Object.keys(dictionary).sort(), keys);
        for (const key of keys) {
            assert.ok(dictionary[key].trim());
            assert.deepEqual(placeholders(dictionary[key]), placeholders(messages.en[key]));
        }
    }
});

// Use the real extension entry, dialog, keyboard and HTTP routes. Only the
// host context, OpenAI exports and the server's single preset are fixtures.
test('Chrome: keyboard review, save, undo, read-only leases and ten clean restarts', async () => {
    const files = new Map();
    for (const file of ['index.js', 'runtime.js', 'pack.js', 'pack-panel.js', 'strings.js', 'preset-drawer.js', 'style.css']) {
        files.set('/' + file, await readFile(new URL('../extensions/quilvori-story/' + file, import.meta.url)));
    }
    files.set('/openai.js', 'export const promptManager = {render: flag => window.renders.push(flag)};');
    for (const file of ['script', 'user', 'extensions']) files.set('/' + file + '.js', 'export {};');
    const original = sample();
    let disk = structuredClone(original);
    const requests = [], writes = [];
    const server = createServer(async (req, res) => {
        if (req.url === '/') return res.end('<!doctype html><html lang="en"><link rel="stylesheet" href="/style.css">' +
            '<body><div id="extensions_settings2"></div><div id="extensionsMenu"></div><select id="settings_preset_openai"></select></body></html>');
        if (files.has(req.url)) return res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(files.get(req.url));
        if (req.method !== 'POST') return res.writeHead(404).end();
        let body = '';
        for await (const part of req) body += part;
        requests.push(req.url);
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/api/settings/get') return res.end(JSON.stringify({ openai_setting_names: ['Current'], openai_settings: [disk] }));
        if (req.url !== '/api/presets/save') return res.writeHead(404).end();
        const data = JSON.parse(body);
        writes.push(data);
        disk = data.preset;
        res.end(JSON.stringify({ name: data.name }));
    });
    const parent = await realpath(tmpdir()), profile = await mkdtemp(path.join(parent, 'quilvori-drawer-'));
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
        }, 'drawer page');
        tab = await client(page.webSocketDebuggerUrl);
        await until(() => tab.evaluate(() => !!document.getElementById('extensionsMenu')), 'fixture menu');
        const listeners = async () => (await tab.send('Runtime.evaluate', {
            expression: '[window,document,...(window.detached || [])].map(t=>Object.values(getEventListeners(t)).flat().length)',
            includeCommandLineAPI: true, returnByValue: true,
        })).result.value;
        const initial = await listeners();
        const key = async (key, code, windowsVirtualKeyCode) => {
            for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
        };
        const size = width => tab.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
        const capture = async name => {
            if (!process.env.QUILVORI_DRAWER_SAMPLE_DIR) return;
            const { data } = await tab.send('Page.captureScreenshot');
            await writeFile(path.join(process.env.QUILVORI_DRAWER_SAMPLE_DIR, name + '.png'), Buffer.from(data, 'base64'));
        };
        await size(390);
        await tab.evaluate(setupDrawer, original, eventTypes);
        await key('Enter', 'Enter', 13);
        await capture('drawer-mobile');
        await tab.evaluate(reviewDrawer);
        await capture('drawer-confirm');
        assert.deepEqual(requests, []);
        await key('Tab', 'Tab', 9);
        assert.equal(await tab.evaluate(() => document.activeElement.dataset.action), 'confirm');
        await key(' ', 'Space', 32);
        await until(() => tab.evaluate(() => {
            const state = window.dialog().querySelector('[data-state]').dataset.state;
            if (state && state !== 'drawerSaving' && state !== 'drawerSaved') throw Error(state);
            return state === 'drawerSaved';
        }), 'verified save', 5000);
        const changed = structuredClone(original);
        order(changed)[0].enabled = false;
        order(changed)[1].enabled = true;
        order(changed)[3].enabled = false;
        assert.deepEqual(writes, [{ apiId: 'openai', name: 'Current', preset: changed }]);
        assert.deepEqual(await tab.evaluate(() => window.registry.presets[0]), changed);
        assert.deepEqual(await tab.evaluate(() => window.live.prompt_order), changed.prompt_order);
        await tab.evaluate(() => window.action('undo').click());
        await until(() => tab.evaluate(() => !!window.dialog().querySelector('[data-state="drawerUndone"]')), 'verified undo');
        assert.deepEqual(writes[1].preset, original);
        assert.deepEqual(disk, original);
        assert.deepEqual(await tab.evaluate(() => window.renders), [false, false]);
        assert.deepEqual(requests, Array(2).fill(['/api/settings/get', '/api/presets/save', '/api/settings/get']).flat());
        await tab.evaluate(() => { window.action('close').click(); window.wand().focus(); });
        await key(' ', 'Space', 32);
        await tab.evaluate(inspectDrawer);
        await tab.evaluate(restartDrawer);
        await size(1440);
        await tab.evaluate(async () => {
            document.documentElement.lang = 'zh';
            window.live.prompts[0].name = 'Calm';
            await window.runtime.mount();
            await window.runtime.enableModule('presetDrawer');
            window.wand().click();
            window.block('00').click();
            window.check(window.dialog().open && window.action('review').disabled === false, 'desktop preview');
        });
        await capture('drawer-desktop');
        await tab.evaluate(() => window.runtime.dispose());
        assert.equal(requests.length, 6);
        const final = await listeners();
        assert.deepEqual(final.slice(0, 2), initial);
        assert.ok(final.length >= 32 && final.slice(2).every(count => count === 0));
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
        assert.match(path.basename(actual), /^quilvori-drawer-/);
        await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
});

async function setupDrawer(original, eventTypes) {
    document.body.style.cssText = 'background:#161a23;color:#f3f4f7;font:16px system-ui;--SmartThemeBlurTintColor:#262c38;' +
        '--SmartThemeBodyColor:#f3f4f7;--SmartThemeBorderColor:#ffffff30;--SmartThemeQuoteColor:#93e0ce';
    const listeners = new Map();
    const bus = {
        isReady: true,
        on(key, fn) { if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
        removeListener(key, fn) { listeners.get(key)?.delete(fn); },
        emit(key) { for (const fn of [...listeners.get(key) ?? []]) fn(); },
        count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    };
    window.live = { ...structuredClone(original), preset_settings_openai: 'Current', temperature: 0.8 };
    window.registry = { presets: [structuredClone(original)], preset_names: { Current: 0 }, settings: window.live };
    window.renders = [];
    window.detached = [];
    window.check = (value, message) => { if (!value) throw Error(message); };
    window.ctx = { profileId: 'fixture', eventSource: bus, eventTypes, mainApi: 'openai', chatCompletionSettings: window.live,
        getRequestHeaders: () => ({ 'Content-Type': 'application/json' }), getCurrentLocale: () => document.documentElement.lang,
        getPresetManager: () => ({ getSelectedPresetName: () => 'Current', getPresetList: () => window.registry }),
        extensionSettings: { quilvoriStory: { modules: { story: false, packImport: false, clicheRadar: false } } },
        saveSettingsDebounced: () => bus.emit(eventTypes.SETTINGS_UPDATED) };
    window.SillyTavern = { getContext: () => window.ctx };
    window.promptManager = (await import('/openai.js')).promptManager;
    window.runtime = (await import('/index.js')).companion;
    await window.runtime.ready;
    window.label = (await import('/strings.js')).label;
    window.wand = () => document.querySelector('#quilvori-preset-drawer-wand');
    window.dialog = () => document.querySelector('#quilvori-preset-drawer');
    window.action = name => window.dialog().querySelector('[data-action="' + name + '"]');
    window.block = id => window.dialog().querySelector('[data-block="' + id + '"]');
    window.wand().focus();
}

function reviewDrawer() {
    const { dialog, check, action, block, label } = window;
    check(dialog().open && document.activeElement.type === 'search', 'keyboard open and focus');
    check(dialog().querySelector('.qs-preset-target bdi[data-no-translate]').textContent === 'Current', 'preset name');
    check(dialog().querySelector('summary bdi[data-no-translate]').textContent === 'Tone', 'group name');
    check(dialog().querySelector('[data-mode="0"] bdi[data-no-translate]').textContent === 'Switch', 'mode name');
    check(dialog().querySelector('[data-mode="both"]').disabled && block('lock').disabled && block('missing').disabled, 'invalid controls');
    check(block('main').nextElementSibling.textContent === 'Main <i>prose</i>' && block('main').nextElementSibling.hasAttribute('data-no-translate'), 'block markup');
    const first = dialog().querySelector('details[data-group]');
    first.querySelector('summary').click();
    check(!first.open, 'fold');
    first.querySelector('summary').click();
    block('00').click();
    check(block('00').checked && !block(0).checked, 'exclusive selection');
    action('discard').click();
    check(!block('00').checked && block(0).checked, 'discard');
    dialog().querySelector('[data-mode="0"]').click();
    check(!block('main').checked && !block(0).checked && block('00').checked, 'shortcut');
    check(window.live.prompt_order[1].order[0].enabled && window.registry.presets[0].prompt_order[1].order[0].enabled, 'draft leaked');
    check(dialog().scrollWidth <= dialog().clientWidth, 'mobile overflow');
    action('review').click();
    check(!dialog().querySelector('.qs-preset-tools').getClientRects().length, 'search is hidden during review');
    check(dialog().textContent.includes(label('drawerGlobalHint')) && dialog().textContent.includes(label('drawerOnly')), 'confirmation');
    check(dialog().querySelectorAll('li bdi[data-no-translate]').length === 3, 'change names');
    check(document.activeElement === action('cancel'), 'safe confirmation focus');
}

function inspectDrawer() {
    const { ctx, block, dialog, check, action, label } = window;
    check(dialog()?.open, 'Space on menu item');
    block('main').click();
    document.getElementById('settings_preset_openai').dispatchEvent(new Event('change', { bubbles: true }));
    check(action('review').disabled && block('main').checked, 'native dropdown changed');
    delete window.live.extensions.quilvori_preset_ui;
    ctx.eventSource.emit(ctx.eventTypes.PRESET_CHANGED);
    check(!dialog().querySelector('[data-mode]') && !dialog().querySelector('summary .qs-preset-badge'), 'guessed shortcuts');
    check(dialog().querySelectorAll('details').length === 2 && !block('divider'), 'divider grouping');
    block('00').click();
    check(block('00').checked && block(0).checked, 'unexpected exclusive behavior');
    action('discard').click();
    action('expand').click();
    check([...dialog().querySelectorAll('details')].every(el => el.open), 'expand all');
    action('collapse').click();
    check(!dialog().querySelector('details[open]'), 'collapse all');
    const input = dialog().querySelector('input[type=search]');
    input.value = 'PrOSE';
    input.dispatchEvent(new Event('input'));
    check(block('main') && !block(0) && dialog().querySelectorAll('details[open]').length === 1, 'search');
    ctx.mainApi = 'novel';
    ctx.eventSource.emit(ctx.eventTypes.MAIN_API_CHANGED);
    check(dialog().textContent.includes(label('drawerApi')) && block('main').disabled && action('review').disabled, 'wrong API');
    ctx.mainApi = 'openai';
    window.live.extensions.quilvori_preset_ui = { version: 2 };
    ctx.eventSource.emit(ctx.eventTypes.SETTINGS_UPDATED);
    check(dialog().textContent.includes(label('drawerVersion')) && block('main').disabled, 'future metadata');
    window.live.extensions = structuredClone(window.registry.presets[0].extensions);
    ctx.characterId = 0;
    window.promptManager.configuration = { promptOrder: { strategy: 'character' } };
    ctx.eventSource.emit(ctx.eventTypes.SETTINGS_UPDATED);
    block('main').click();
    action('review').click();
    check(dialog().textContent.includes(label('drawerCharacterHint')) &&
        dialog().querySelector('.qs-preset-badge bdi').textContent === '0', 'character scope confirmation');
    action('cancel').click();
    delete window.promptManager.configuration;
    delete ctx.characterId;
    window.live.prompts[0].name = 'LongName'.repeat(50);
    ctx.eventSource.emit(ctx.eventTypes.SETTINGS_UPDATED);
    check(dialog().scrollWidth <= dialog().clientWidth && dialog().querySelector('.qs-preset-body').scrollWidth <=
        dialog().querySelector('.qs-preset-body').clientWidth, 'long text overflow');
}

async function restartDrawer() {
    const { runtime, wand, dialog, ctx, check, label, block, action } = window;
    const hub = window.QuilvoriCompanionHub;
    const settings = () => document.querySelector('#quilvori-preset-drawer-settings');
    const disable = async () => {
        window.detached.push(wand(), settings(), dialog(), dialog().querySelector('input[type=search]'));
        await runtime.disableModule('presetDrawer');
        check(!dialog() && !wand() && !settings(), 'UI residue');
        check(hub.activeLeases === 1, 'only the settings drawer should keep a lease');
    };
    await disable();
    const listeners = ctx.eventSource.count();
    for (let i = 0; i < 10; i++) {
        document.documentElement.lang = ['en', 'zh', 'ru', 'ja', 'ko', 'th'][i % 6];
        await runtime.enableModule('presetDrawer');
        settings().click();
        check(hub.activeLeases === 3 && dialog().open && dialog().querySelector('h3').textContent === label('presetDrawer'), 'reopen');
        check(document.querySelectorAll('#quilvori-preset-drawer-wand').length === 1, 'duplicate menu');
        await disable();
        check(ctx.eventSource.count() === listeners, 'feature bus residue');
    }
    for (const protocolVersion of [1, 2]) {
        const foreign = hub.acquire({ profileId: 'fixture', workId: 'global', featureId: 'preset-drawer',
            ownerId: 'other', right: 'write', protocolVersion });
        await runtime.enableModule('presetDrawer');
        wand().click();
        const reason = protocolVersion === 1 ? 'owner-conflict' : 'protocol-mismatch';
        check(dialog().textContent.includes(label(reason)) && block('main').disabled && action('review').disabled &&
            action('undo').disabled && dialog().querySelector('[data-mode="0"]').disabled, 'read-only ' + reason);
        hub.release(foreign);
        await runtime.ready;
        settings().click();
        check(!block('main').disabled, 'failed takeover');
        await disable();
    }
    const versionKey = Object.keys(localStorage).find(key => key.startsWith('quilvori.companion.rev.'));
    check(versionKey, 'missing revision');
    const raw = localStorage.getItem(versionKey);
    localStorage.setItem(versionKey, '{');
    await runtime.enableModule('presetDrawer');
    wand().click();
    check(dialog().textContent.includes(label('cross-tab-stale')) && block('main').disabled &&
        action('review').disabled && action('undo').disabled, 'unverifiable revision must permit viewing only');
    await disable();
    localStorage.setItem(versionKey, raw);
    await runtime.enableModule('presetDrawer');
    wand().click();
    runtime.dispose();
    check(!dialog() && !wand() && !settings() && !hub.activeLeases && !ctx.eventSource.count(), 'runtime residue');
}
