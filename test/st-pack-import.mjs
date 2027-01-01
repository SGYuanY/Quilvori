import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createImporter } from '../extensions/quilvori-story/importer.js';
import { messages } from '../extensions/quilvori-story/strings.js';
import '../js/formats.js';

const require = createRequire(import.meta.url);
const workshop = require('../js/st-pack');
const companion = globalThis.TAStPack;
const parse = assets => companion.parse(workshop.serialize(assets));
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const png = description => TAPng.embedChara(pixel, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0',
    data: { name: 'Rain', description } }));
const script = (id, scriptName, findRegex) => TAFormats.regexToExport([{ id, scriptName, findRegex, placement: [2] }])[0];
const preset = { id: 0, name: 'Scenes', stOrderCharacterId: 0, disabledIdentifiers: ['pause'],
    blocks: [{ id: '0', name: 'Voice', role: 'system', content: 'Quiet', enabled: true }] };
const quick = TAFormats.qrToExport({ name: 'Replies', replies: [{ stSettings: { id: 0 }, label: 'Go', message: 'Continue' }] });
const world = { name: 'Rain', data: { entries: { 0: { uid: '0', content: 'Fog', extensions: {
    quilvori_story: { id: 0 }, thirdParty: false,
} } } } };
const files = [
    { path: 'characters/Rain.png', bytes: png('Weather') },
    { path: 'characters/Rain/joy-1.png', bytes: pixel },
];
const all = plan => new Set(plan.items.map(item => item.key));
const native = () => ({
    temperature: 0.27, custom_model: 'fixture', extra: { keep: true },
    prompts: [{ identifier: 'chatHistory', marker: true, untouched: 0 }, { identifier: 'foreign', marker: true },
        { identifier: 0, content: 'old', keep: true }, { identifier: 'pause', content: 'author', enabled: true }],
    prompt_order: [{ character_id: '0', order: [{ identifier: 'pause', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
});

// Mirror the public Context and the additional module exports used by ST 1.19.1.
function host(t, expectedAvatar = 'Rain.png') {
    const writes = [], events = [], worlds = new Map(), sprites = new Map();
    const cache = new Map(), cards = new Map(), listeners = new EventEmitter();
    const state = { expectedAvatar, current: 'Current', group: false, copyFailures: 0, worldNames: [], settings: {} };
    const saved = [native(), native()];
    const live = { ...native(), preset_settings_openai: 'Current', temp_openai: 0.47 };
    const registry = { presets: saved, preset_names: { Current: 0, Other: 1 }, settings: live };
    const manager = { getSelectedPresetName: () => state.current, getPresetList: () => registry };
    let busy = false, reject = '';
    const save = () => {
        events.push('save');
        if (state.saveFails) return; // ST logs the error and resolves.
        state.settings = structuredClone(ctx.extensionSettings);
        listeners.emit('settings-saved');
    };
    function metadata(bytes, fields = {}) {
        const { data } = companion.cardData(bytes);
        const { avatar = 'Rain.png', chat = 'Rain - new timestamp', fav = false, create_date = 'stamp' } = fields;
        return { avatar, chat, fav, create_date, name: data.name, data: { ...data, extensions: { ...data.extensions, fav } } };
    }
    class QuickReplySet {
        static list = [];
        static from(data) { return Object.assign(new this(), data); }
        init() { events.push('quick-init'); }
        rerender() { events.push('quick-render'); }
    }
    class QuickReply {
        static from(data) {
            if (data.contextList) data.contextList = data.contextList.map(link =>
                ({ ...link, set: QuickReplySet.list.find(set => set.name === link.set) }));
            return Object.assign(new this(), data);
        }
        toJSON() {
            const { atelierColor, ...native } = this;
            if (native.contextList) native.contextList = native.contextList.map(link => ({ ...link, set: link.set?.name }));
            return native;
        }
    }
    const api = {
        listSets: () => QuickReplySet.list.map(set => set.name),
        getSetByName: name => QuickReplySet.list.find(set => set.name === name),
        settingsUi: { rerender() { events.push('quick-ui'); } },
    };
    const ctx = {
        characters: [], mainApi: 'openai', quickReplyApi: api,
        getRequestHeaders: () => ({ 'X-CSRF-Token': 'synthetic', 'Content-Type': 'application/json' }),
        extensionSettings: { regex: [{ ...script(0, 'Old', '/a/'), vendor: 8 }, script(1, 'Other', '/b/')] },
        saveSettingsDebounced() {
            clearTimeout(state.timer);
            state.timer = setTimeout(save, 5);
        },
        getCharacters() {
            if (!state.skipRefresh) ctx.characters = [...cards.values()].map(item => structuredClone(item.meta));
            events.push('characters');
        },
        getWorldInfoNames: () => [...state.worldNames],
        loadWorldInfo(name) {
            if (!cache.has(name)) cache.set(name, structuredClone(worlds.get(name)));
            return cache.get(name);
        },
        updateWorldInfoList() {
            events.push('world-list');
            if (!state.skipRefresh) state.worldNames = [...worlds.keys()];
        },
        reloadWorldInfoEditor: name => events.push('world-editor:' + name),
        eventSource: { emit: event => events.push(event), on: listeners.on.bind(listeners), removeListener: listeners.removeListener.bind(listeners) },
        eventTypes: { WORLDINFO_UPDATED: 'world-updated', MAIN_API_CHANGED: 'regex-refresh', SETTINGS_UPDATED: 'settings-saved' },
        chatCompletionSettings: live, getPresetManager: name => name === 'openai' && manager,
    };
    const adapters = {
        worldInfoCache: cache, quickReply: { QuickReplySet, QuickReply },
        isGenerating: () => state.group, saveSettings: save, saveTimeout: 100,
        openai: {
            getChatCompletionPreset: settings => ({
                temperature: settings.temp_openai, prompts: settings.prompts, prompt_order: settings.prompt_order,
            }),
            promptManager: { render: dryRun => { assert.equal(dryRun, false); events.push('prompts'); } },
        },
    };
    globalThis.SillyTavern = { getContext: () => ctx };
    t.after(() => { clearTimeout(state.timer); delete globalThis.SillyTavern; });
    const importer = createImporter(() => SillyTavern.getContext(), () => busy, adapters);
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.headers.get('X-CSRF-Token'), 'synthetic');
        assert.equal(options.redirect, 'error');
        const multipart = options.body instanceof FormData;
        if (multipart || options.method === 'GET') assert.equal(options.headers.has('Content-Type'), false);
        else assert.equal(options.headers.get('Content-Type'), 'application/json');
        const data = options.body && (multipart ? options.body : JSON.parse(options.body));
        if (url === '/api/settings/get') return Response.json({ settings: JSON.stringify({ extension_settings: state.settings }),
            openai_setting_names: [...(state.native?.keys() ?? [])],
            openai_settings: [...(state.native?.values() ?? [])].map(value => JSON.stringify(value)),
            quickReplyPresets: state.quick ?? [] });
        if (url === '/api/worldinfo/list') {
            if (reject === url) return new Response(null, { status: 503 });
            return Response.json([...worlds.keys()].map(file_id => ({ file_id })));
        }
        if (url === '/api/worldinfo/get') return Response.json(worlds.get(data.name) ?? { entries: {} });
        if (url.startsWith('/api/sprites/get?name=')) {
            assert.equal(options.method, 'GET');
            const folder = decodeURIComponent(url.split('=')[1]);
            const images = state.folders?.get(folder) ?? sprites;
            return Response.json([...images.keys()].map(file => ({ label: 'joy', path: '/characters/' + folder + '/' + file + '?t=0' })));
        }
        if (url.startsWith('/characters/')) {
            const [folder, file] = url.split('/').slice(2).map(decodeURIComponent);
            assert.equal(url, '/characters/' + encodeURIComponent(folder) + '/' + encodeURIComponent(file));
            const images = state.folders?.get(folder) ?? sprites;
            assert.ok(images.has(file));
            state.onSpriteRead?.();
            return new Response(images.get(file));
        }
        if (url === '/api/characters/all') return Response.json([...cards.values()].map(item => item.meta));
        if (url === '/api/characters/get') return Response.json(cards.get(data.avatar_url).meta);
        if (url === '/api/characters/export') {
            assert.deepEqual(data, { avatar_url: state.expectedAvatar, format: 'png' });
            return new Response(cards.get(data.avatar_url).bytes);
        }
        writes.push({ url, data });
        if (reject === url) return new Response(null, { status: 403 });
        if (url === '/api/characters/import') {
            const bytes = new Uint8Array(await data.get('avatar').arrayBuffer());
            // Even a preserved_name import clears chat/fav in ST 1.19.1.
            const name = state.saveAs ?? 'Rain', avatar = name + '.png';
            cards.set(avatar, { bytes, meta: metadata(bytes, { avatar }) });
            return Response.json({ file_name: name });
        }
        if (url === '/api/characters/edit') {
            const avatar = data.get('avatar_url');
            assert.ok(cards.has(avatar));
            if (!data.has('avatar')) assert.equal(avatar, state.saveAs + '.png', 'metadata-only suffix edit');
            const bytes = data.has('avatar') ? new Uint8Array(await data.get('avatar').arrayBuffer()) : cards.get(avatar).bytes;
            const meta = metadata(bytes, {
                avatar, chat: data.get('chat'), fav: data.get('fav') === 'true', create_date: data.get('create_date'),
            });
            meta.data = { ...JSON.parse(data.get('json_data')).data, creator: data.get('creator'), extensions: JSON.parse(data.get('extensions')) };
            cards.set(avatar, { bytes, meta });
            return new Response('OK');
        }
        if (url === '/api/sprites/upload') {
            const images = state.folders?.get(data.get('name')) ?? sprites;
            for (const name of images.keys()) {
                if (name.slice(0, name.lastIndexOf('.')) === data.get('spriteName')) images.delete(name);
            }
            state.onUpload?.(data);
            if (state.copyFailures > 0) {
                state.copyFailures--;
                return new Response(null, { status: 500 });
            }
            images.set(data.get('avatar').name, new Uint8Array(await data.get('avatar').arrayBuffer()));
            return Response.json({ ok: true });
        }
        if (url === '/api/worldinfo/edit') {
            worlds.set(data.name, structuredClone(data.data));
            state.onWorldSave?.();
            return Response.json({ ok: true });
        }
        if (url === '/api/quick-replies/save') {
            state.quick?.push(structuredClone(data));
            return new Response('OK');
        }
        if (url === '/api/presets/save') {
            state.native?.set(data.name, structuredClone(data.preset));
            await state.onPresetSave?.(data);
            return Response.json({ name: data.name });
        }
        assert.fail('Unexpected request: ' + url);
    });
    return { importer, ctx, registry, live, writes, events, worlds, cache, api, QuickReply, sprites, cards, state, adapters, listeners,
        setCard(bytes, fields) {
            cards.set(state.expectedAvatar, { bytes, meta: metadata(bytes, { avatar: state.expectedAvatar, ...fields }) });
            ctx.getCharacters();
        },
        setBusy(value) { busy = value; }, reject(url) { reject = url; } };
}

// Run the shipped classic worker behind an in-process message boundary. The
// Chrome suite also exercises the same protocol using a real File and Worker.
const workerSource = readFileSync(new URL('../extensions/quilvori-story/pack-worker.js', import.meta.url), 'utf8');
const chatItem = (name = 'Current') => ({ name, data: { prompts: [{ identifier: 0, content: 'ORIGINAL_BODY' }],
    prompt_order: [{ character_id: 0, order: [{ identifier: '0' }] }], openai_token_limit_parameter: 'auto',
    extensions: { regex_scripts: [{ id: '00', scriptName: 'Snow', findRegex: '/snow/g', disabled: true }] } },
    globalRegexRefs: ['extensions.regex_scripts:0'] });
function workerHost(t) {
    const fixture = host(t), { adapters, state, importer } = fixture;
    state.native = new Map([['Current', native()]]);
    state.quick = [];
    const workers = [];
    adapters.createWorker = () => {
        const worker = {
            calls: [], terminated: 0,
            postMessage(data) {
                worker.calls.push({ op: data.op, key: data.key, handle: data.handle });
                void self.onmessage({ data });
            },
            terminate() { worker.terminated++; },
        };
        const self = { close() {}, postMessage(data) { worker.onmessage({ data: structuredClone(data) }); } };
        vm.runInNewContext(workerSource, { self, crypto, TextDecoder, TAStPack: companion,
            importScripts: url => assert.equal(url, './pack.js') });
        workers.push(worker);
        return worker;
    };
    const open = (assets, signal) => importer.open(new File([workshop.serialize(assets)], 'Test.quilvori-st.json'), signal);
    return { ...fixture, workers, open };
}

test('only the active worker ticket and original private rows can authorize a native save-as', async t => {
    const { importer, open, workers, writes, registry, live, state } = workerHost(t);
    const original = structuredClone(live), doc = chatItem(), current = structuredClone(state.native.get('Current'));
    const ticket = await open({ chatPresets: [doc, chatItem('Other')] });
    const [worker] = workers;
    assert.deepEqual(worker.calls.map(c => c.op), ['open']);
    assert.doesNotMatch(JSON.stringify(ticket), /ORIGINAL_BODY|snow|handle/);
    assert.equal(ticket.summary.chatPresets[0].bytes, Buffer.byteLength(JSON.stringify(doc)));
    await assert.rejects(importer.preview(structuredClone(ticket)), { code: 'stale' });
    await assert.rejects(importer.preview({ handle: 'fake' }), { code: 'stale' });
    ticket.summary.chatPresets[0].key = 'chatPresets:1';
    ticket.summary.chatPresets[0].name = 'Fake';
    ticket.summary.chatPresets[0].data = { prompts: [] };
    const first = await importer.preview(ticket);
    const plan = await importer.preview(ticket);
    await assert.rejects(importer.apply(first, all(first)), { code: 'stale' });
    await assert.rejects(importer.apply(structuredClone(plan), all(plan)), { code: 'stale' });
    assert.doesNotMatch(JSON.stringify(plan), /ORIGINAL_BODY|snow|Fake/);
    assert.deepEqual(plan.items.map(row => row.type), ['chatPreset', 'chatPreset']);
    const row = plan.items[0], name = row.name, key = row.key;
    assert.ok(name.startsWith('Current ('));assert.notEqual(name, 'Current');
    assert.deepEqual(row.sizes, workshop.presetSizes(name, doc.data));
    row.name = 'Current';row.globalRegexRefs.length = 0;row.data = { prompts: [] };row.key = 'other';
    worker.calls.length = 0;
    let outcomes;
    const result = await importer.apply(plan, [key], undefined, rows => { outcomes = rows; });
    assert.deepEqual(result, { applied: 1, errors: [] });
    assert.deepEqual(outcomes.map(row => row.outcome), ['packApplied', 'packSkipped']);
    assert.deepEqual(worker.calls.map(c => [c.op, c.key]), [
        ['get', 'chatPresets:0'], ['release', 'chatPresets:0'], ['dispose', undefined],
    ]);
    assert.ok(worker.calls[0].handle.length > 16);
    assert.equal(worker.terminated, 1);
    assert.deepEqual(writes, [{ url: '/api/presets/save', data: { apiId: 'openai', name, preset: doc.data } }]);
    assert.deepEqual(state.native.get(name), doc.data);
    assert.deepEqual(state.native.get('Current'), current);
    assert.deepEqual(registry.presets[registry.preset_names[name]], doc.data);
    assert.deepEqual(live, original);
    await assert.rejects(importer.preview(ticket), { code: 'stale' });
    await assert.rejects(importer.apply(plan, [key]), { code: 'stale' });
    const second = await open({ chatPresets: [doc] });
    const review = await importer.preview(second);
    assert.notEqual(workers[1].calls.find(c => c.op === 'get').handle, worker.calls[0].handle);
    importer.dispose(second);importer.dispose(second);
    await assert.rejects(importer.apply(review, all(review)), { code: 'stale' });
    assert.equal(workers[1].terminated, 1);assert.equal(writes.length, 1);
});

// The subset of ST 1.20.2 settingsToUpdate exercised here. Private provider
// metadata and additional request parameters are deliberately absent.
const presetSettings = {
    prompts: ['', 'prompts', false, false],
    prompt_order: ['', 'prompt_order', false, false],
    temperature: ['#temp_openai', 'temp_openai', false, false],
    extensions: ['#NULL_SELECTOR', 'extensions', false, false],
    ...Object.fromEntries(['chat_completion_source', 'openai_model', 'custom_model', 'custom_url', 'custom_include_headers',
        'custom_prompt_post_processing', 'openai_token_limit_parameter', 'reverse_proxy'].map(key => [key, ['', key, false, true]])),
};

// Model the separate 1.20.2 select, async change handler and live settings
// mapper. Put the inactive target in slot 0, including the jQuery select shape.
function nativeHost(t, value = 0) {
    const fixture = workerHost(t);
    const { ctx, registry, live, state, adapters, importer, open, events } = fixture;
    const manager = ctx.getPresetManager('openai');
    const original = { ...native(), api_key: 'LOCAL_ONLY', custom_url: 'LOCAL_ONLY_URL', custom_model: 'LOCAL_ONLY_MODEL',
        custom_include_headers: 'LOCAL_ONLY_HEADER', additional_parameters: { custom: { x: 'LOCAL_ONLY_BODY' } },
        custom_provider_state: { active: null, drafts: { test: 'LOCAL_ONLY_DRAFT' } } };
    registry.preset_names = { Other: 0, Current: 1 };
    registry.presets[0] = structuredClone(original);
    state.native.set('Other', structuredClone(original));
    Object.assign(live, { temp_openai: 0.27, bind_preset_to_connection: false, openai_token_limit_parameter: 'max_tokens',
        chat_completion_source: 'openai', openai_model: 'current', custom_url: 'live-only',
        additional_parameters: { openai: { body: 'live-only' } }, custom_provider_state: { active: null } });
    const item = chatItem('Other');
    Object.assign(item.data, { temperature: 0.75, custom_prompt_post_processing: 'merge' });
    const options = [{ text: 'Other', value: '0' }, { text: 'Current', value: '1' }];
    const selections = [];
    Object.assign(manager, {
        select: { 0: { options }, append: option => options.push(option) },
        findPreset: name => name === 'Other' ? value : registry.preset_names[name],
        updateList: () => assert.fail('save must not switch presets'),
        async selectPreset(choice) {
            selections.push(choice);
            await Promise.resolve();
            events.push('selected');
        },
    });
    adapters.openai.getPresetApplicationPromise = async () => {
        assert.equal(events.at(-1), 'selected');
        await new Promise(resolve => setImmediate(resolve));
        const data = structuredClone(registry.presets[Number(selections.at(-1))]);
        state.current = live.preset_settings_openai = options.find(o => o.value === String(selections.at(-1))).text;
        for (const [key, [, field, , connection]] of Object.entries(adapters.openai.settingsToUpdate ?? presetSettings)) {
            if (connection && !live.bind_preset_to_connection) continue;
            if (key === 'extensions') live.extensions = data.extensions || {};
            else if (data[key] !== undefined) live[field] = data[key];
        }
        events.push('applied');
        state.afterActivation?.();
    };
    const preview = async () => importer.preview(await open({ chatPresets: [item] }));
    const save = async () => {
        const plan = await preview(), { key } = plan.items[0];
        importer.setChatPresetMode(plan, key, 'overwrite');
        assert.deepEqual(await importer.apply(plan, [key]), { applied: 1, errors: [] });
        return { plan, key, activate: () => importer.activatePreset(plan, key) };
    };
    return { ...fixture, manager, options, selections, item, original, preview, save };
}

test('only explicit consent on the current plan can replace a trusted preset with disk-only local fields', async t => {
    const { importer, open, item, original, registry, live, state, selections, writes, events } = nativeHost(t);
    const ticket = await open({ chatPresets: [item] }), stale = await importer.preview(ticket);
    const plan = await importer.preview(ticket), row = plan.items[0], copy = row.name;
    assert.equal(row.mode, 'copy');
    assert.equal(row.canOverwrite, true);
    for (const invalid of [stale, structuredClone(plan)])
        assert.throws(() => importer.setChatPresetMode(invalid, row.key, 'overwrite'), { code: 'stale' });
    assert.throws(() => importer.setChatPresetMode(plan, 'Other', 'overwrite'), { code: 'stale' });
    assert.throws(() => importer.setChatPresetMode(plan, row.key, 'automatic'), { code: 'invalid-preset' });
    importer.setChatPresetMode(plan, row.key, 'overwrite');
    assert.deepEqual([row.name, row.mode, row.state], ['Other', 'overwrite', 'update']);
    importer.setChatPresetMode(plan, row.key, 'copy');
    assert.deepEqual([row.name, row.mode, row.state], [copy, 'copy', 'create']);
    importer.setChatPresetMode(plan, row.key, 'overwrite');
    const before = structuredClone(live);
    const expected = { ...item.data };
    for (const field of ['api_key', 'custom_url', 'custom_model', 'custom_include_headers', 'additional_parameters', 'custom_provider_state'])
        expected[field] = original[field];
    assert.deepEqual(row.sizes, workshop.presetSizes('Other', expected));
    let rows;
    const result = await importer.apply(plan, [row.key], undefined, values => { rows = values; });
    assert.deepEqual(result, { applied: 1, errors: [] });
    assert.deepEqual(writes, [{ url: '/api/presets/save', data: { name: 'Other', apiId: 'openai', preset: expected } }]);
    assert.deepEqual(state.native.get('Other'), expected);
    assert.deepEqual(registry.presets[0], expected);
    assert.deepEqual(live, before);
    assert.deepEqual([events, selections], [[], []]);
    assert.equal(rows[0].outcome, 'packApplied');
    assert.doesNotMatch(JSON.stringify([result, plan, ticket, rows]), /LOCAL_ONLY|live-only|ORIGINAL_BODY/);
    assert.throws(() => importer.setChatPresetMode(plan, row.key, 'copy'), { code: 'stale' });
});

test('mutating the public overwrite choice does not authorize it even for a valid original', async t => {
    const { preview, importer, original, state, manager, writes } = nativeHost(t);
    delete manager.select;
    const plan = await preview(), row = plan.items[0], name = row.name;
    Object.assign(row, { mode: 'overwrite', name: 'Other', state: 'update', canOverwrite: true });
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
    assert.deepEqual(state.native.get('Other'), original);
    assert.equal(writes[0].data.name, name);
    assert.doesNotMatch(JSON.stringify(writes), /LOCAL_ONLY/);
});

for (const [cause, reason] of [['missing', 'packNoOriginal'], ['ambiguous', 'packUntrusted'], ['invalid', 'packUntrusted'],
    ['malformed', 'packUntrusted'], ['vendor rows', 'unalignable-device-fields'], ['oversize', 'packOverwriteSize'],
    ['shared registry slot', 'packUntrusted'], ['active edit', 'preset-dirty'], ['unverifiable active', 'preset-dirty'],
    ['active extension missing', 'preset-dirty']]) {
    test('native overwrite falls back to a clean copy for ' + cause, async t => {
        const { preview, item, live, manager, importer, state, registry, writes } = nativeHost(t);
        delete manager.select;
        if (cause === 'missing') state.native.delete('Other');
        if (cause === 'ambiguous') state.native.set('OTHER', native());
        if (cause === 'shared registry slot') registry.preset_names.Other = registry.preset_names.Current;
        if (cause === 'invalid') state.native.get('Other').prompts = [{ identifier: null }];
        if (cause === 'malformed') state.native.set('Other', 'LOCAL_ONLY');
        if (cause === 'vendor rows') state.native.get('Other').vendor = [{ headers: ['LOCAL_ONLY'] }];
        if (cause === 'oversize') state.native.get('Other').api_key = '字'.repeat(Math.ceil(workshop.maxPresetBytes / 3));
        if (cause.includes('active')) {
            item.name = 'Current';
            if (cause === 'active edit') live.temp_openai = 1.01;
            else if (cause === 'active extension missing') state.native.get('Current').extensions = { local: 'LOCAL_ONLY' };
            else delete live.prompts;
        }
        const plan = await preview(), row = plan.items[0];
        assert.deepEqual([row.canOverwrite, row.overwriteReason, row.mode], [false, reason, 'copy']);
        assert.doesNotMatch(JSON.stringify(plan), /LOCAL_ONLY|字/);
        row.canOverwrite = true;
        assert.throws(() => importer.setChatPresetMode(plan, row.key, 'overwrite'), { code: reason });
        assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
        assert.equal(writes.length, 1);
        assert.notEqual(writes[0].data.name, item.name);
        assert.deepEqual(writes[0].data.preset, item.data);
    });
}

for (const change of ['disk edit', 'case collision', 'registry edit', 'dirty', 'switch', 'target became active']) {
    test('overwrite stops before POST on concurrent ' + change, async t => {
        const { preview, item, importer, live, state, registry, writes } = nativeHost(t);
        if (['dirty', 'switch'].includes(change)) item.name = 'Current';
        const plan = await preview();
        importer.setChatPresetMode(plan, plan.items[0].key, 'overwrite');
        if (change === 'disk edit') state.native.get('Other').api_key = 'changed';
        if (change === 'case collision') state.native.set('OTHER', native());
        if (change === 'registry edit') registry.presets[0].temperature++;
        if (change === 'dirty') live.prompts[0].marker = false;
        if (['target became active', 'switch'].includes(change)) live.preset_settings_openai = state.current = 'Other';
        const result = await importer.apply(plan, all(plan));
        assert.deepEqual(result.errors.map(error => error.code), ['stale']);
        assert.deepEqual(writes, []);
    });
}

for (const value of [0, '0']) {
    test('activate a saved receipt with ' + typeof value + ' zero, waiting for ST and respecting binding', async t => {
        const { save, importer, live, ctx, adapters, manager, state, writes, selections, events } = nativeHost(t, value);
        const bind = live.bind_preset_to_connection = typeof value === 'string';
        if (bind) {
            manager.getPresetApplicationPromise = adapters.openai.getPresetApplicationPromise;
            delete adapters.openai.getPresetApplicationPromise;
        }
        const before = structuredClone(live), regex = structuredClone(ctx.extensionSettings);
        const { plan, key, activate } = await save();
        assert.deepEqual(live, before);
        await assert.rejects(importer.activatePreset(structuredClone(plan), key), { code: 'stale' });
        await assert.rejects(importer.activatePreset(plan, 'Other'), { code: 'stale' });
        plan.items[0].name = 'Current';
        const pending = activate();
        await assert.rejects(activate(), { code: 'busy' });
        assert.equal(await pending, 'packActivated');
        assert.deepEqual(events, ['selected', 'applied']);
        await assert.rejects(activate(), { code: 'stale' });
        assert.deepEqual(selections, [value]);
        assert.equal(live.preset_settings_openai, 'Other');
        const target = state.native.get('Other');
        for (const field of ['prompts', 'prompt_order', 'extensions']) assert.deepEqual(live[field], target[field]);
        for (const key of ['openai_token_limit_parameter', 'custom_model', 'custom_url', 'custom_include_headers'])
            assert.deepEqual(live[key], (bind ? target : before)[key]);
        for (const key of ['additional_parameters', 'custom_provider_state']) {
            assert.notDeepEqual(target[key], before[key]);
            assert.deepEqual(live[key], before[key]);
        }
        assert.equal(live.temp_openai, target.temperature);
        assert.deepEqual(ctx.extensionSettings, regex);
        assert.equal(writes.length, 1);
    });
}

for (const mapped of [true, false]) {
    const host = mapped ? 'host mapping' : '1.20.2 fallback';
    test('bound activation preserves local metadata after a same-name overwrite with ' + host, async t => {
        const { save, state, live, adapters, writes, selections } = nativeHost(t);
        if (mapped) adapters.openai.settingsToUpdate = presetSettings;
        live.bind_preset_to_connection = true;
        Object.assign(live, { legacy_vendor_model: 'live model', legacy_vendor_endpoint: 'live endpoint' });
        const disk = state.native.get('Other');
        Object.assign(disk, { legacy_vendor_model: 'disk model', legacy_vendor_endpoint: 'disk endpoint' });
        const before = structuredClone(live);
        const { activate } = await save();
        assert.equal(await activate(), 'packActivated');
        for (const field of ['additional_parameters', 'custom_provider_state', 'legacy_vendor_model', 'legacy_vendor_endpoint']) {
            assert.deepEqual(state.native.get('Other')[field], disk[field]);
            assert.deepEqual(live[field], before[field]);
        }
        assert.equal(live.custom_url, disk.custom_url);
        assert.deepEqual(selections, [0]);
        assert.equal(writes.length, 1);
    });

    test('private disk fields do not dirty the selected preset with ' + host, async t => {
        const { preview, item, state, registry, live, adapters, importer, writes } = nativeHost(t);
        if (mapped) adapters.openai.settingsToUpdate = presetSettings;
        live.bind_preset_to_connection = true;
        Object.assign(state.native.get('Current'), { additional_parameters: { openai: { body: 'disk only' } },
            custom_provider_state: { active: null, drafts: {} }, custom_provider_id: 'disk id', legacy_vendor_model: 'disk model' });
        registry.presets[1] = structuredClone(state.native.get('Current'));
        item.name = 'Current';
        const plan = await preview(), row = plan.items[0];
        assert.equal(row.canOverwrite, true);
        importer.setChatPresetMode(plan, row.key, 'overwrite');
        assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
        assert.equal(await importer.activatePreset(plan, row.key), 'packActivated');
        assert.equal(live.additional_parameters.openai.body, 'live-only');
        assert.equal(writes.length, 1);
    });
}

test('the host mapping takes precedence over standard connection fields', async t => {
    const { save, live, adapters, writes } = nativeHost(t);
    adapters.openai.settingsToUpdate = { ...presetSettings };
    delete adapters.openai.settingsToUpdate.custom_url;
    live.bind_preset_to_connection = true;
    const { activate } = await save();
    assert.equal(await activate(), 'packActivated');
    assert.equal(live.custom_url, 'live-only');
    assert.equal(live.custom_model, 'LOCAL_ONLY_MODEL');
    assert.equal(writes.length, 1);
});

for (const change of ['in-place edit', 'replaced by disk data']) {
    test('bound activation rejects changes to private request overrides on ' + change, async t => {
        const { save, adapters, live, state, writes, selections } = nativeHost(t);
        adapters.openai.settingsToUpdate = presetSettings;
        live.bind_preset_to_connection = true;
        const disk = state.native.get('Other');
        if (change === 'in-place edit') delete disk.additional_parameters;
        delete disk.custom_provider_state;
        const { activate } = await save();
        state.afterActivation = () => {
            if (change === 'in-place edit') live.additional_parameters.openai.body = 'unexpected';
            else live.additional_parameters = structuredClone(disk.additional_parameters);
        };
        await assert.rejects(activate(), { code: 'activate-unverified' });
        assert.deepEqual(selections, [0]);
        assert.equal(writes.length, 1);
    });
}

for (const bind of [true, false]) {
    test('checks the host connection destination when binding is ' + bind, async t => {
        const { save, adapters, item, live, state, writes } = nativeHost(t);
        adapters.openai.settingsToUpdate = { ...presetSettings, provider_choice: ['', 'live_choice', false, true] };
        live.bind_preset_to_connection = bind;
        live.live_choice = 'before';
        item.data.provider_choice = 'after';
        const { activate } = await save();
        if (!bind) state.afterActivation = () => { live.live_choice = 'unexpected'; };
        if (bind) {
            assert.equal(await activate(), 'packActivated');
            assert.equal(live.live_choice, 'after');
        } else await assert.rejects(activate(), { code: 'activate-unverified' });
        assert.equal(writes.length, 1);
    });
}

for (const clear of [true, false]) {
    for (const applied of [true, false]) {
        test('activation verifies extensions when ' + (clear ? 'clearing' : 'adding') + ' vendor data, applied=' + applied, async t => {
            const { save, item, registry, live, state, selections, writes, adapters } = nativeHost(t);
            const old = { oldVendor: { a: 1 } };
            if (clear) {
                adapters.openai.settingsToUpdate = presetSettings;
                live.extensions = structuredClone(old);
                registry.presets[1].extensions = structuredClone(old);
                delete item.data.extensions;
                delete item.globalRegexRefs;
            } else {
                assert.equal(Object.hasOwn(live, 'extensions'), false);
                assert.equal(adapters.openai.settingsToUpdate, undefined);
            }
            const { activate } = await save();
            if (!applied) state.afterActivation = () => {
                if (clear) live.extensions = old;
                else delete live.extensions;
            };
            if (applied) {
                assert.equal(await activate(), 'packActivated');
                assert.deepEqual(live.extensions, clear ? {} : item.data.extensions);
            } else {
                await assert.rejects(activate(), { code: 'activate-unverified' });
                await assert.rejects(activate(), { code: 'stale' });
            }
            assert.deepEqual(selections, [0]);
            assert.equal(writes.length, 1);
        });
    }
}

test('omitted prompt_order retains live order and allows another activation in the same pack', async t => {
    const { importer, open, item, live, writes, selections, adapters } = nativeHost(t);
    adapters.openai.settingsToUpdate = presetSettings;
    const initialOrder = structuredClone(live.prompt_order);
    assert.ok(initialOrder.length);
    const second = structuredClone(item);
    second.name = 'Current';
    delete item.data.prompt_order;
    const plan = await importer.preview(await open({ chatPresets: [item, second] }));
    for (const row of plan.items) importer.setChatPresetMode(plan, row.key, 'overwrite');
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 2, errors: [] });
    assert.equal(await importer.activatePreset(plan, plan.items[0].key), 'packActivated');
    assert.deepEqual(live.prompt_order, initialOrder);
    assert.equal(await importer.activatePreset(plan, plan.items[1].key), 'packActivated');
    assert.deepEqual(live.prompt_order, second.data.prompt_order);
    assert.deepEqual(selections, [0, 1]);
    assert.equal(writes.length, 2);
});

for (const explicit of [true, false]) {
    test('active overwrite and activation respect ' + (explicit ? 'an explicitly empty' : 'an omitted') + ' prompt_order', async t => {
        const { open, save, item, state, registry, importer, writes, selections } = nativeHost(t);
        if (explicit) state.native.get('Current').prompt_order = [];
        else delete state.native.get('Current').prompt_order;
        registry.presets[1] = structuredClone(state.native.get('Current'));
        const ticket = await open({ chatPresets: [{ ...item, name: 'Current' }] });
        const review = await importer.preview(ticket);
        assert.equal(review.items[0].canOverwrite, !explicit);
        if (explicit) assert.equal(review.items[0].overwriteReason, 'preset-dirty');
        importer.dispose(ticket);
        const { activate } = await save();
        if (explicit) await assert.rejects(activate(), { code: 'preset-dirty' });
        else assert.equal(await activate(), 'packActivated');
        assert.deepEqual(selections, explicit ? [] : [0]);
        assert.equal(writes.length, 1);
    });
}

test('overwriting the active slot leaves live settings untouched and catches edits before explicit activation', async t => {
    const { save, item, live, state, writes, selections, registry } = nativeHost(t);
    item.name = 'Current';
    const prior = structuredClone(live);
    const { activate } = await save();
    assert.deepEqual(live, prior);
    assert.deepEqual(registry.presets[1], state.native.get('Current'));
    assert.notDeepEqual(live.prompts, registry.presets[1].prompts);
    live.prompt_order[0].order.reverse();
    await assert.rejects(activate(), { code: 'preset-dirty' });
    live.prompt_order[0].order.reverse();
    assert.equal(await activate(), 'packActivated');
    assert.deepEqual(selections, [1]);
    assert.deepEqual(live.prompts, item.data.prompts);
    assert.equal(writes.length, 1);
});

test('only a verified switch can advance the remaining receipts when one save replaced the active slot', async t => {
    const { importer, open, item, live, writes, selections } = nativeHost(t);
    const second = structuredClone(item);
    second.name = 'Current';
    second.data.temperature = 0.51;
    const plan = await importer.preview(await open({ chatPresets: [item, second] }));
    for (const row of plan.items) importer.setChatPresetMode(plan, row.key, 'overwrite');
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 2, errors: [] });
    live.uiCallback = () => {}; // Not a serializable connection or preset parameter.
    for (const row of plan.items) assert.equal(await importer.activatePreset(plan, row.key), 'packActivated');
    assert.deepEqual(selections, [0, 1]);
    assert.equal(live.temp_openai, 0.51);
    assert.equal(writes.length, 2);
});

test('a manual switch after saving invalidates the activation target even when the new selection is clean', async t => {
    const { save, registry, live, state, writes, selections } = nativeHost(t);
    const { activate } = await save();
    registry.preset_names.Manual = 2;
    registry.presets.push(native());
    state.current = live.preset_settings_openai = 'Manual';
    await assert.rejects(activate(), { code: 'stale' });
    assert.deepEqual(selections, []);
    assert.equal(writes.length, 1);
});

test('activation checks sampling aliases missing from a partial host mapper', async t => {
    const { save, item, live, registry, writes, selections } = nativeHost(t);
    registry.presets[1].top_p = 0.7;
    live.top_p_openai = 0.9;
    item.data.top_p = 0.8;
    const { activate } = await save();
    await assert.rejects(activate(), { code: 'preset-dirty' });
    live.top_p_openai = 0.7;
    await assert.rejects(activate(), { code: 'activate-unverified' });
    assert.deepEqual(selections, [0]);
    assert.equal(writes.length, 1);
});

test('bound activation must not claim success after the active managed provider disappears', async t => {
    const { save, state, live, item, writes, selections } = nativeHost(t);
    const provider = { active: { provider: { id: 'managed' } } };
    const disk = state.native.get('Other');
    disk.custom_provider_state = structuredClone(provider);
    delete disk.custom_model;
    delete disk.custom_url;
    delete disk.custom_include_headers;
    Object.assign(live, { chat_completion_source: 'custom', bind_preset_to_connection: true,
        custom_provider_state: provider, custom_prompt_post_processing: item.data.custom_prompt_post_processing });
    const { activate } = await save();
    state.afterActivation = () => { live.chat_completion_source = 'openai'; };
    await assert.rejects(activate(), { code: 'activate-unverified' });
    assert.deepEqual(selections, [0]);
    assert.equal(writes.length, 1);
});

for (const [cause, code] of [
    ['busy', 'busy'], ['adapter generating', 'busy'], ['generating', 'busy'], ['generating function', 'busy'], ['chat saving', 'busy'],
    ['transition', 'connection-transition'], ['adapter transition', 'connection-transition'],
    ['edited prompts', 'preset-dirty'], ['edited order', 'preset-dirty'], ['edited sampling', 'preset-dirty'],
    ['edited extensions', 'preset-dirty'], ['changed disk', 'stale'], ['changed memory', 'stale'],
    ['missing select', 'activate-unavailable'], ['missing find', 'activate-unavailable'], ['empty value', 'activate-unavailable'],
    ['lookup error', 'activate-unavailable'],
    ['duplicate option', 'activate-unavailable'], ['missing option', 'activate-unavailable'], ['wrong value', 'activate-unavailable'],
    ['custom post processing', 'custom-provider-conflict'], ['custom URL', 'custom-provider-conflict'],
    ['registered source', 'custom-provider-conflict'],
]) {
    test('explicit activation refuses ' + cause + ' without selecting or saving again', async t => {
        const { save, item, setBusy, ctx, adapters, live, state, manager, options, registry, writes, selections } = nativeHost(t);
        if (cause === 'custom post processing') {
            // A clean copy has no URL/model overrides. This public field alone can evict a provider.
            for (const key of ['custom_url', 'custom_model', 'custom_include_headers']) delete state.native.get(item.name)[key];
        }
        const { activate } = await save();
        if (cause === 'busy') setBusy(true);
        if (cause === 'adapter generating') state.group = true;
        if (cause === 'generating') ctx.isGenerating = true;
        if (cause === 'generating function') ctx.isGenerating = () => true;
        if (cause === 'chat saving') ctx.isChatSaving = true;
        if (cause === 'transition') adapters.openai.isCustomConnectionTransition = () => true;
        if (cause === 'adapter transition') adapters.isCustomConnectionTransition = () => true;
        if (cause === 'edited prompts') live.prompts[0].marker = false;
        if (cause === 'edited order') live.prompt_order[0].order.reverse();
        if (cause === 'edited sampling') live.temp_openai = 0.99;
        if (cause === 'edited extensions') live.extensions = { vendor: { edited: 0 } };
        if (cause === 'changed disk') state.native.get('Other').custom_url = 'changed';
        if (cause === 'changed memory') registry.presets[0].extensions.regex_scripts = [];
        if (cause === 'missing select') delete manager.selectPreset;
        if (cause === 'missing find') delete manager.findPreset;
        if (cause === 'empty value') manager.findPreset = () => '';
        if (cause === 'lookup error') manager.findPreset = () => { throw Error('LOCAL_ONLY'); };
        if (cause === 'duplicate option') options.push({ text: 'Other', value: '2' });
        if (cause === 'missing option') options.shift();
        if (cause === 'wrong value') options[0].value = '42';
        if (code === 'custom-provider-conflict') {
            live.bind_preset_to_connection = true;
            live.chat_completion_source = 'custom';
            if (cause === 'registered source') {
                live.chat_completion_source = 'registered';
                ctx.customProviders = { get: id => id === 'registered' && { id } };
            } else if (cause === 'custom URL') {
                adapters.openai.isCustomProviderActive = () => true;
                live.custom_prompt_post_processing = item.data.custom_prompt_post_processing;
            } else live.custom_provider_state.active = { provider: { id: 'managed' } };
        }
        await assert.rejects(activate(), { code });
        assert.deepEqual(selections, []);
        assert.equal(writes.length, 1);
    });
}

for (const change of ['busy', 'edit', 'switch', 'memory', 'transition']) {
    test('the final activation guard catches ' + change + ' during disk readback', async t => {
        const { save, ctx, live, state, registry, adapters, writes, selections } = nativeHost(t);
        const { activate } = await save(), send = globalThis.fetch;
        t.mock.method(globalThis, 'fetch', async (url, options) => {
            const response = await send(url, options);
            if (change === 'busy') ctx.isGenerating = true;
            if (change === 'edit') live.temp_openai++;
            if (change === 'switch') live.preset_settings_openai = state.current = 'Other';
            if (change === 'memory') registry.presets[0].temperature++;
            if (change === 'transition') adapters.isCustomConnectionTransition = () => true;
            return response;
        });
        const code = { busy: 'busy', edit: 'preset-dirty', switch: 'stale', memory: 'stale', transition: 'connection-transition' }[change];
        await assert.rejects(activate(), { code });
        assert.deepEqual(selections, []);
        assert.equal(writes.length, 1);
    });
}

for (const change of ['name', 'prompts', 'order', 'temperature', 'extensions', 'token limit', 'bound token limit',
    'additional parameters', 'provider state', 'source', 'model', 'reverse proxy', 'host connection field',
    'bound custom URL', 'transition', 'changed context', 'application error', 'selection error']) {
    test('selection remains saved but unverified on unexpected ' + change, async t => {
        const { save, live, state, writes, selections, ctx, manager, adapters } = nativeHost(t);
        live.bind_preset_to_connection = change.startsWith('bound');
        adapters.openai.settingsToUpdate = { ...presetSettings, new_provider_flag: ['#control', 'new_provider_flag', false, true] };
        const { activate } = await save();
        if (change === 'selection error') manager.selectPreset = value => { selections.push(value); throw Error('LOCAL_ONLY'); };
        state.afterActivation = () => {
            if (change === 'name') state.current = 'Current';
            if (change === 'prompts') live.prompts[0].content = 'altered';
            if (change === 'order') live.prompt_order = [];
            if (change === 'temperature') live.temp_openai++;
            if (change === 'extensions') live.extensions.regex_scripts = [];
            if (change.endsWith('token limit')) live.openai_token_limit_parameter = 'unexpected';
            if (change === 'additional parameters') live.additional_parameters.openai.body = 'changed';
            if (change === 'provider state') live.custom_provider_state.active = { provider: null };
            if (change === 'source') live.chat_completion_source = 'custom';
            if (change === 'model') live.openai_model = 'changed';
            if (change === 'reverse proxy') live.reverse_proxy = 'changed';
            if (change === 'host connection field') live.new_provider_flag = true;
            if (change === 'bound custom URL') live.custom_url = 'wrong';
            if (change === 'transition') adapters.openai.isCustomConnectionTransition = () => true;
            if (change === 'changed context') SillyTavern.getContext = () => ({ ...ctx, chatCompletionSettings: { ...live, prompts: [] } });
            if (change === 'application error') throw Error('LOCAL_ONLY');
        };
        await assert.rejects(activate(), { code: 'activate-unverified', message: 'activate-unverified' });
        await assert.rejects(activate(), { code: 'stale' });
        assert.deepEqual(selections, [0]);
        assert.equal(writes.length, 1);
        assert.deepEqual(state.native.get('Other'), writes[0].data.preset);
    });
}

for (const stop of ['abort', 'worker crash', 'crash during release', 'failed release send']) {
    test('native import preserves the first save and blocks the next write after ' + stop, async t => {
        const { importer, open, workers, ctx, registry, state, writes } = workerHost(t);
        const controller = new AbortController();
        const ticket = await open({ chatPresets: [chatItem('Alpha'), chatItem('Beta')] }, controller.signal);
        const plan = await importer.preview(ticket), [first, second] = plan.items, [worker] = workers;
        if (stop === 'abort' || stop === 'worker crash') {
            // The registry has accepted Alpha. Close the session during the
            // final refresh check, just before the importer releases its key.
            ctx.getPresetManager('openai').findPreset = name => {
                const index = registry.preset_names[name];
                if (stop === 'abort') controller.abort();
                else worker.onerror();
                return index;
            };
        } else {
            const post = worker.postMessage.bind(worker);
            worker.postMessage = data => {
                if (data.op !== 'release') return post(data);
                if (stop === 'failed release send') throw Error('Transport closed');
                worker.onerror();
            };
        }
        const reports = [];
        const result = await importer.apply(plan, all(plan), undefined, rows => reports.push(rows.map(row => row.outcome)));
        assert.equal(result.applied, 1);
        assert.deepEqual(result.errors.map(({ name, code }) => [name, code]), [[second.name, 'stale']]);
        assert.deepEqual(reports, [['packApplied', 'stale']]);
        assert.deepEqual(writes.map(({ url, data }) => [url, data.name]), [['/api/presets/save', first.name]]);
        assert.deepEqual(state.native.get(first.name), chatItem('Alpha').data);
        assert.deepEqual(registry.presets[registry.preset_names[first.name]], chatItem('Alpha').data);
        assert.equal(state.native.has(second.name), false);
        assert.equal(worker.terminated, 1);
        await assert.rejects(importer.preview(ticket), { code: 'stale' });
    });
}

test('worker refuses an invalid token and a released item key before either can be used for writing', async t => {
    const { open, workers, importer, writes } = workerHost(t);
    const ticket = await open({ chatPresets: [chatItem()] });
    await importer.preview(ticket);
    const [worker] = workers, { handle, key } = worker.calls.find(call => call.op === 'get');
    const send = data => new Promise(resolve => {
        worker.onmessage = event => resolve(event.data);
        worker.postMessage({ id: 50, op: 'get', handle, key, ...data });
    });
    assert.equal((await send({ handle: 'forged' })).error, 'stale');
    assert.equal((await send({ key: 'chatPresets:999' })).error, 'stale');
    assert.deepEqual((await send({})).value, chatItem());
    await send({ op: 'release' });
    assert.equal((await send({})).error, 'stale');
    importer.dispose(ticket);
    assert.deepEqual(writes, []);
});

test('a competing server create, failed validation or cancellation cannot publish a worker item', async t => {
    const { importer, open, workers, state, writes } = workerHost(t);
    const assets = { chatPresets: [chatItem()] };
    const ticket = await open(assets), plan = await importer.preview(ticket);
    const name = plan.items[0].name;
    state.native.set(name, native());
    const result = await importer.apply(plan, all(plan));
    assert.equal(result.errors[0].code, 'stale');
    assert.deepEqual(state.native.get(name), native());
    await assert.rejects(importer.open(new File(['{'], 'Bad.json')));
    const abort = new AbortController(), another = await open(assets, abort.signal);
    abort.abort();
    await assert.rejects(importer.preview(another), { code: 'stale' });
    assert.deepEqual(workers.map(w => w.terminated), [1, 1, 1]);
    await assert.rejects(importer.open({ size: 256 * 1024 * 1024 + 1 }), { code: 'size' });
    assert.equal(workers.length, 3);
    assert.deepEqual(writes, []);
});

test('mixed v2 worker plans fetch original v1 resources by key and preserve grouped injection and settings', async t => {
    const { importer, open, workers, writes, worlds, api, ctx, state, live } = workerHost(t);
    const assets = { files, worldBooks: [world], quickReplySets: [quick], presets: [preset],
        regex: [script('new', 'Test', '/rain/')], chatPresets: [chatItem()] };
    const ticket = await open(assets), preview = await importer.preview(ticket);
    assert.doesNotMatch(JSON.stringify([ticket, preview]), /ORIGINAL_BODY|Quiet|Fog|Continue|base64/);
    const result = await importer.apply(preview, all(preview));
    assert.deepEqual(result, { applied: 7, errors: [] });
    assert.equal(worlds.get('Rain').entries[0].content, 'Fog');
    assert.equal(api.getSetByName('Replies').qrList[0].message, 'Continue');
    assert.equal(live.prompts.find(row => row.identifier === '0').content, 'Quiet');
    assert.equal(ctx.extensionSettings.regex.at(-1).findRegex, '/rain/');
    assert.equal(writes.length, 6);
    assert.equal(state.native.size, 2);
    assert.equal(workers[0].terminated, 1);
});

for (const outcome of ['saved', 'refresh-failed', 'request-timeout', 'save-unconfirmed', 'different', 'payload-too-large']) {
    test('native POST ' + outcome + ' reports one outcome and never retries', async t => {
        const { importer, open, adapters, state, registry, live, workers } = workerHost(t);
        const original = structuredClone(live);
        adapters.requestTimeout = 10;
        const ticket = await open({ chatPresets: [chatItem()] }), plan = await importer.preview(ticket);
        const send = globalThis.fetch, calls = [];
        let posted = false;
        if (outcome === 'refresh-failed') registry.presets = new Proxy(registry.presets, { set: () => true });
        t.mock.method(globalThis, 'fetch', async (url, options) => {
            if (posted || url === '/api/presets/save') calls.push(url);
            if (url === '/api/presets/save') {
                posted = true;
                if (outcome === 'payload-too-large') return new Response(null, { status: 413 });
                if (outcome !== 'request-timeout') await send(url, options);
                if (outcome === 'different') state.native.set(plan.items[0].name, native());
                return new Promise((_, reject) => options.signal.addEventListener('abort',
                    () => reject(new DOMException('stopped', 'AbortError')), { once: true }));
            }
            if (posted && outcome === 'save-unconfirmed') return new Response(null, { status: 503 });
            return send(url, options);
        });
        let rows;
        const result = await importer.apply(plan, all(plan), undefined, items => { rows = items; });
        const expected = outcome === 'different' ? 'save-unconfirmed' : outcome;
        assert.deepEqual(calls, outcome === 'payload-too-large' ? ['/api/presets/save'] : ['/api/presets/save', '/api/settings/get']);
        assert.equal(result.applied, ['saved', 'refresh-failed'].includes(outcome) ? 1 : 0);
        assert.deepEqual(result.errors.map(error => error.code), outcome === 'saved' ? [] : [expected]);
        assert.equal(rows[0].outcome, outcome === 'saved' ? 'packApplied' : expected);
        if (outcome !== 'saved') await assert.rejects(importer.activatePreset(plan, rows[0].key), { code: 'stale' });
        assert.equal(workers[0].terminated, 1);
        assert.deepEqual(live, original);
    });
}

for (const change of ['returned name', 'stored body', 'malformed readback']) {
    test('native success response with a different ' + change + ' cannot refresh or overwrite a local preset', async t => {
        const { importer, open, registry, live, state, writes } = workerHost(t);
        const before = structuredClone(registry), ticket = await open({ chatPresets: [chatItem()] });
        const plan = await importer.preview(ticket), send = globalThis.fetch;
        state.onPresetSave = ({ name }) => {
            if (change === 'stored body') state.native.set(name, native());
            if (change === 'malformed readback') state.native.set(name, 'NOT_JSON_WITH_LOCAL_SECRET');
        };
        t.mock.method(globalThis, 'fetch', async (url, options) => {
            const response = await send(url, options);
            return change === 'returned name' && url === '/api/presets/save' ? Response.json({ name: 'Other' }) : response;
        });
        const result = await importer.apply(plan, all(plan));
        assert.equal(result.applied, 0);assert.equal(result.errors[0].code, 'save-unconfirmed');
        assert.doesNotMatch(JSON.stringify(result), /LOCAL_SECRET/);
        assert.deepEqual(registry, before);assert.equal(live.preset_settings_openai, 'Current');
        assert.equal(writes.length, 1);
    });
}

test('timeouts on legacy assets check server content instead of resending or inferring from the UI', async t => {
    const { importer, writes, adapters, state, worlds, cards, api, sprites } = workerHost(t);
    const doc = parse({ files, worldBooks: [world], quickReplySets: [quick], presets: [preset] });
    const plan = await importer.preview(doc, { mode: 'standalone' });
    adapters.requestTimeout = 100;
    const send = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const response = await send(url, options);
        if (['/api/characters/import', '/api/sprites/upload', '/api/quick-replies/save', '/api/worldinfo/edit',
            '/api/presets/save'].includes(url)) throw new DOMException('aborted', 'AbortError');
        return response;
    });
    const result = await importer.apply(plan, all(plan));
    assert.deepEqual(result, { applied: 5, errors: [] });
    assert.equal(writes.length, 5);assert.equal(new Set(writes.map(entry => entry.url)).size, 5);
    assert.equal(worlds.size, 1);assert.equal(cards.size, 1);assert.equal(sprites.size, 1);
    assert.equal(api.listSets().length, 1);
    assert.ok(state.native.has('Scenes'));
});

test('the companion validates a real workshop pack and previews each change before filtered hot import', async t => {
    const { importer, ctx, registry, live, writes, worlds, events, api, QuickReply } = host(t);
    const doc = parse({ files, worldBooks: [world], quickReplySets: [quick], presets: [preset], regex: [
        script('0', 'New', '/z/'), script('x', 'Other', '/changed/'), script(2, 'New script', '/n/'),
    ] });
    assert.throws(() => companion.parse(JSON.stringify({ ...doc, expressions: [{ ...doc.expressions[0], name: '../joy.png' }] })));
    assert.deepEqual(importer.targets(), { current: 'Current', names: ['Current', 'Other'] });
    const original = structuredClone(live);
    const plan = await importer.preview(doc);
    assert.deepEqual(plan.items.map(row => [row.type, row.state]), [
        ['character', 'create'], ['expression', 'create'], ['world', 'create'], ['regex', 'update'],
        ['regex', 'update'], ['regex', 'create'], ['quick', 'create'], ['preset', 'update'],
    ]);
    assert.deepEqual(writes, []); assert.deepEqual(events, []); assert.deepEqual(live, original);
    const keys = all(plan);
    keys.delete(plan.items.find(row => row.name === 'Other').key);
    assert.deepEqual(await importer.apply(plan, keys), { applied: 7, errors: [] });
    assert.equal(ctx.extensionSettings.regex[0].id, '0');
    assert.equal(ctx.extensionSettings.regex[0].vendor, 8);
    assert.equal(ctx.extensionSettings.regex[0].findRegex, '/z/');
    assert.equal(ctx.extensionSettings.regex[1].findRegex, '/b/');
    assert.deepEqual(ctx.extensionSettings.regex[2], { ...doc.regexScripts[2], id: '2' });
    assert.deepEqual(worlds.get('Rain'), world.data);
    const [card, sprite, book, replies, prompts] = writes.map(item => item.data);
    assert.equal(card.get('file_type'), 'png');
    assert.equal(card.get('avatar').type, 'image/png');
    assert.equal(card.has('preserved_name'), false);
    assert.equal(sprite.get('name'), 'Rain'); assert.equal(sprite.get('spriteName'), 'joy-1');
    assert.equal(sprite.get('label'), 'joy');
    assert.deepEqual(book, world); assert.deepEqual(replies, quick);
    assert.ok(api.getSetByName('Replies').qrList[0] instanceof QuickReply);
    assert.equal(api.getSetByName('Replies').qrList[0].id, 0);
    assert.equal(prompts.apiId, 'openai'); assert.equal(prompts.name, 'Current');
    assert.equal(prompts.preset.temperature, 0.47);
    assert.equal(prompts.preset.custom_model, 'fixture');
    assert.deepEqual(prompts.preset.extra, { keep: true });
    assert.deepEqual(registry.presets[0], prompts.preset);
    assert.deepEqual(live.prompts.filter(row => row.marker), original.prompts.filter(row => row.marker));
    const byIdentifier = new Map(live.prompts.map(row => [row.identifier, row]));
    assert.equal(byIdentifier.get('0').content, 'Quiet');
    assert.equal(byIdentifier.get('0').keep, true);
    assert.equal(byIdentifier.has(0), false);
    const order = live.prompt_order[0].order.map(row => row.identifier);
    assert.ok(order.includes('0'));
    assert.ok(order.every(id => byIdentifier.has(String(id))), 'DOM order resolves every prompt after import');
    assert.equal(live.prompts.find(row => row.identifier === 'pause').enabled, false);
    assert.equal(live.prompt_order[0].order.find(row => row.identifier === 'pause').enabled, false);
    for (const event of ['characters', 'save', 'world-list', 'world-updated', 'world-editor:Rain', 'regex-refresh', 'quick-ui', 'prompts']) {
        assert.ok(events.includes(event), event);
    }
    await assert.rejects(importer.apply(plan, keys), { code: 'stale' });
    const again = await importer.preview(doc);
    assert.deepEqual(again.items.filter(row => row.name !== 'Other').map(row => row.state), Array(7).fill('unchanged'));
    assert.deepEqual(await importer.apply(again, all(again)), { applied: 1, errors: [] });
    assert.equal(ctx.extensionSettings.regex[1].findRegex, '/changed/');
    assert.equal(writes.length, 5);
});

test('updates preserve avatar filenames, live QR references and all nine independent marker slots', async t => {
    const { importer, writes, setCard, registry, live, api, sprites } = host(t);
    setCard(png('Previous'));
    sprites.set('joy-1.jpg', pixel);
    const old = structuredClone(live);
    const setup = await importer.preview(parse({ quickReplySets: [{ ...quick, qrList: [] }] }));
    await importer.apply(setup, all(setup));
    const existing = api.getSetByName(quick.name);
    const doc = parse({ files, presets: [preset], quickReplySets: [quick] });
    const review = await importer.preview(doc, { mode: 'standalone' });
    assert.deepEqual(review.items.map(row => row.state), ['update', 'update', 'update', 'create']);
    assert.deepEqual(await importer.apply(review, all(review)), { applied: 4, errors: [] });
    assert.equal(writes[1].url, '/api/characters/edit');
    assert.equal(writes[1].data.get('avatar_url'), 'Rain.png');
    assert.equal(api.getSetByName(quick.name), existing);
    assert.equal(existing.qrList[0].label, 'Go');
    const saved = registry.presets[registry.preset_names.Scenes];
    assert.deepEqual(saved, doc.promptPresets[0].data);
    assert.equal(saved.prompts.filter(item => item.marker).length, 9);
    assert.deepEqual(old, live);
    const other = await importer.preview(parse({ presets: [preset] }), { mode: 'inject', target: 'Other' });
    assert.deepEqual(await importer.apply(other, all(other)), { applied: 1, errors: [] });
    assert.deepEqual(old, live);
    assert.equal(registry.presets[1].temperature, 0.27);
    assert.equal(registry.presets[1].prompts.find(p => p.identifier === '0').content, 'Quiet');
});

test('busy state, stale previews, disabled Quick Reply and HTTP errors never become silent writes', async t => {
    const { importer, ctx, writes, worlds, setBusy, reject } = host(t);
    const doc = parse({ regex: [script(0, 'Old', '/updated/')], quickReplySets: [quick], worldBooks: [world] });
    delete ctx.quickReplyApi;
    setBusy(true);
    await assert.rejects(importer.preview(doc), { code: 'busy' });
    setBusy(false);
    const preview = await importer.preview(doc);
    assert.equal(preview.items.find(row => row.type === 'quick').error, 'quick-unavailable');
    ctx.isChatSaving = true;
    await assert.rejects(importer.apply(preview, all(preview)), { code: 'busy' });
    ctx.isChatSaving = false;
    assert.deepEqual(writes, []);
    reject('/api/worldinfo/edit');
    ctx.extensionSettings.regex[0].vendor = 'later edit';
    const result = await importer.apply(preview, all(preview));
    assert.equal(result.applied, 0);
    assert.deepEqual(result.errors.map(error => error.code), ['request-failed', 'stale']);
    assert.match(result.errors[0].message, /403/);
    assert.equal(worlds.size, 0);
    assert.equal(ctx.extensionSettings.regex[0].findRegex, '/a/');
    assert.equal(writes.length, 1);
    ctx.extensionSettings.quickReply = { presets: [] };
    const legacy = await importer.preview(parse({ quickReplySets: [quick] }));
    assert.deepEqual(await importer.apply(legacy, all(legacy)), { applied: 1, errors: [] });
    assert.deepEqual(ctx.extensionSettings.quickReply.presets, [quick]);
});

test('native marker collisions cannot overwrite the current preset, and Unicode sprite URLs stay local', async t => {
    const { importer, live, sprites, writes } = host(t);
    live.prompts.push({ identifier: 'main', marker: true, content: 'Keep this text' });
    const block = { ...preset.blocks[0], stIdentifier: 'main' };
    const character = '雨 霁', file = '微笑 #1.png';
    sprites.set(file, pixel);
    const doc = parse({ presets: [{ ...preset, blocks: [block] }],
        files: [{ path: 'characters/' + character + '/' + file, bytes: pixel }] });
    const plan = await importer.preview(doc);
    assert.equal(plan.items[0].state, 'unchanged');
    assert.equal(plan.items[1].error, 'invalid-preset');
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 0, errors: [] });
    assert.deepEqual(writes, []);
    assert.equal(live.prompts.at(-1).content, 'Keep this text');
    const standalone = await importer.preview(doc, { mode: 'standalone' });
    assert.equal(standalone.items[1].state, 'create');
});

test('a blocked main slot does not block another checked preset or lose the selection on mode change', async t => {
    const { importer, live } = host(t);
    live.prompts.push({ identifier: 'main', marker: true, content: 'Keep' });
    const protectedSource = { name: 'Protected', blocks: [{ ...preset.blocks[0], stIdentifier: 'main' }] };
    const doc = parse({ presets: [protectedSource, preset] });
    const standalone = await importer.preview(doc, { mode: 'standalone' });
    const plan = await importer.preview(doc);
    assert.deepEqual(all(plan), all(standalone));
    assert.equal(plan.items[0].error, 'invalid-preset');
    assert.equal(plan.items[1].state, 'update');
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
    assert.equal(live.prompts.find(row => row.identifier === 'main').content, 'Keep');
    assert.equal(live.prompts.find(row => row.identifier === '0').content, 'Quiet');
});

test('Quick Reply v2 binds both directions of a cyclic context link without installing unchecked sets', async t => {
    const { importer, api } = host(t);
    const link = (name, target) => ({ ...quick, name, qrList: [
        { ...quick.qrList[0], contextList: [{ set: target, isChained: false }] },
    ] });
    const doc = parse({ quickReplySets: [link('Early', 'Late'), link('Late', 'Early'), quick] });
    const plan = await importer.preview(doc);
    const keys = new Set(plan.items.slice(0, 2).map(item => item.key));
    assert.deepEqual(await importer.apply(plan, keys), { applied: 2, errors: [] });
    const early = api.getSetByName('Early'), late = api.getSetByName('Late');
    assert.equal(early.qrList[0].contextList[0].set, late);
    assert.equal(late.qrList[0].contextList[0].set, early);
    assert.deepEqual(api.listSets(), ['Early', 'Late']);
    const again = await importer.preview(doc);
    assert.deepEqual(again.items.map(item => item.state), ['unchanged', 'unchanged', 'create']);
});

const applyAll = async (importer, input, progress) => {
    const plan = await importer.preview(input);
    return importer.apply(plan, all(plan), progress);
};

test('server updates, pending cache edits and concurrent world creation all invalidate a preview', async t => {
    const { importer, worlds, cache, ctx, writes, reject } = host(t);
    const data = content => ({ entries: { 0: { uid: 0, content } } });
    const doc = parse({ worldBooks: [world] });
    const absent = await importer.preview(doc);
    worlds.set('Rain', data('other tab'));
    assert.equal((await importer.apply(absent, all(absent))).errors[0].code, 'stale');
    const cached = ctx.loadWorldInfo('Rain');
    const update = await importer.preview(doc);
    assert.equal(update.items[0].state, 'update');
    worlds.set('Rain', data('second save'));
    assert.equal((await importer.apply(update, all(update))).errors[0].code, 'stale');
    assert.deepEqual(worlds.get('Rain'), data('second save'));
    assert.deepEqual(cached, data('other tab'));
    assert.equal((await importer.preview(doc)).items[0].error, 'stale');
    cache.clear();
    ctx.loadWorldInfo('Rain');
    const beforeTyping = await importer.preview(doc);
    cache.set('Rain', data('unsaved'));
    assert.equal((await importer.apply(beforeTyping, all(beforeTyping))).errors[0].code, 'stale');
    assert.deepEqual(cache.get('Rain'), data('unsaved'));
    reject('/api/worldinfo/list');
    assert.equal((await importer.preview(doc)).items[0].error, 'request-failed');
    assert.deepEqual(writes, []);
});

for (const change of ['switch', 'type']) {
    test('the saved preset changes without clobbering a ' + change + ' during the request', async t => {
        const { state, importer, live, registry, events } = host(t);
        let edited;
        const other = structuredClone(registry.presets[1]);
        state.onPresetSave = async data => {
            await Promise.resolve();
            assert.equal(data.name, 'Current');
            if (change === 'switch') live.preset_settings_openai = state.current = 'Other';
            live.prompts[3].content = 'typed during save';
            edited = structuredClone(live);
        };
        const result = await applyAll(importer, parse({ presets: [preset] }));
        assert.equal(result.applied, 1);
        assert.equal(result.errors[0].code, 'preset-changed');
        assert.deepEqual(registry.presets[1], other);
        assert.equal(registry.presets[0].prompts.find(row => row.identifier === '0').content, 'Quiet');
        assert.deepEqual(live, edited);
        assert.deepEqual(events, []);
        assert.equal(state.timer, undefined);
    });
}

test('a second sprite in the same folder sees a concurrent creation during the first upload', async t => {
    const { state, sprites, importer, writes } = host(t);
    state.onUpload = () => sprites.set('next.png', Buffer.from('other tab'));
    const result = await applyAll(importer, parse({ files: [files[1], { path: 'characters/Rain/next.png', bytes: pixel }] }));
    assert.equal(result.applied, 1);
    assert.equal(result.errors[0].code, 'stale');
    assert.equal(writes.length, 1);
    assert.equal(sprites.get('next.png').toString(), 'other tab');
});

for (const outcome of ['restore', 'restore failure', 'another writer']) {
    test('a delete-before-copy error protects the original image and any new writer — ' + outcome, async t => {
        const { state, sprites, importer, writes } = host(t);
        const old = new Uint8Array([1, 2, 3, 4]);
        sprites.set('joy-1.jpg', old);
        state.copyFailures = outcome === 'restore failure' ? 2 : 1;
        if (outcome === 'another writer') state.onUpload = () => sprites.set('joy-1.png', pixel);
        const result = await applyAll(importer, parse({ files: [files[1]] }));
        assert.equal(result.applied, 0);
        const [issue] = result.errors;
        if (outcome === 'restore') {
            assert.equal(issue.code, 'sprite-restored');
            assert.deepEqual(sprites.get('joy-1.jpg'), old);
            assert.equal(writes.length, 2);
            assert.equal(writes[1].data.get('avatar').name, 'joy-1.jpg');
        } else {
            assert.deepEqual(issue.backup, { filename: 'joy-1.jpg', bytes: old });
            if (outcome === 'another writer') {
                assert.equal(issue.code, 'sprite-changed');
                assert.equal(writes.length, 1);
                assert.deepEqual(sprites.get('joy-1.png'), pixel);
            } else {
                assert.equal(issue.code, 'restore-failed');
                assert.equal(writes.length, 2);
                assert.equal(sprites.size, 0);
            }
        }
    });
}

test('bad image structure or a failed browser decode keeps the original in place', async t => {
    const { importer, sprites, writes } = host(t);
    const old = Buffer.from('original');
    sprites.set('joy-1.jpg', old);
    const valid = parse({ files: [files[1]] });
    const invalid = structuredClone(valid);
    invalid.expressions[0].base64 = pixel.subarray(0, 20).toString('base64');
    assert.equal((await importer.preview(invalid)).items[0].error, 'invalid-image');
    let attempts = 0;
    const original = globalThis.createImageBitmap;
    globalThis.createImageBitmap = async (_blob, options) => {
        attempts++;
        assert.equal(options.resizeWidth, 1);
        throw Error('undecodable');
    };
    t.after(() => {
        if (original) globalThis.createImageBitmap = original;
        else delete globalThis.createImageBitmap;
    });
    const review = await importer.preview(valid);
    assert.equal(review.items[0].error, 'invalid-image');
    assert.equal(attempts, 1);
    assert.equal((await importer.apply(review, all(review))).applied, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(sprites.get('joy-1.jpg'), old);
});

test('a character update edits in place, retaining private metadata and checking concurrent chat changes', async t => {
    const { importer, cards, setCard, writes, ctx } = host(t);
    const existing = TAPng.embedChara(pixel, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0',
        data: { name: 'Rain', description: 'Before', creator: 'Native author', extensions: { privateKey: 'native', vendor: { keep: 0 } } },
    }));
    setCard(existing, { chat: 'chapter-3', fav: true, create_date: 'old stamp' });
    const doc = parse({ files: [files[0]] });
    const result = await applyAll(importer, doc);
    assert.deepEqual(result, { applied: 1, errors: [] });
    assert.equal(writes[0].url, '/api/characters/edit');
    for (const row of [cards.get('Rain.png').meta, ctx.characters[0]]) {
        assert.equal(row.chat, 'chapter-3');
        assert.equal(row.fav, true);
        assert.equal(row.data.extensions.fav, true);
        assert.equal(row.data.creator, 'Native author');
        assert.equal(row.data.extensions.privateKey, 'native');
        assert.deepEqual(row.data.extensions.vendor, { keep: 0 });
        assert.equal(row.create_date, 'old stamp');
        assert.equal(row.data.description, 'Weather');
    }
    const plan = await importer.preview(parse({ files: [{ ...files[0], bytes: png('Later') }] }));
    cards.get('Rain.png').meta.chat = 'new chat';
    assert.equal((await importer.apply(plan, all(plan))).errors[0].code, 'stale');
    assert.equal(writes.length, 1);
});

test('a delayed settings save must finish and read back correctly before reporting success', async t => {
    const { importer, adapters, state, listeners, ctx, events } = host(t);
    const doc = parse({ regex: [script(0, 'New', '/next/')] });
    const original = structuredClone(ctx.extensionSettings);
    delete adapters.saveSettings;
    adapters.saveTimeout = 60;
    state.saveFails = true;
    const progress = [];
    const failed = await applyAll(importer, doc, event => progress.push(event));
    assert.ok(events.includes('save'));
    assert.deepEqual(progress, [{ applied: 0, pending: 1, name: 'New' }]);
    assert.equal(failed.applied, 0);
    assert.equal(failed.errors[0].code, 'save-failed');
    assert.equal(listeners.listenerCount('settings-saved'), 0);
    assert.deepEqual(ctx.extensionSettings, original);
    state.saveFails = false;
    adapters.saveTimeout = 1000;
    assert.deepEqual(await applyAll(importer, doc), { applied: 1, errors: [] });
    assert.equal(state.settings.regex[0].scriptName, 'New');
    assert.equal(listeners.listenerCount('settings-saved'), 0);
});

test('a missing native settings callback triggers readback without repeating the save', async t => {
    const { importer, ctx, adapters, state, events } = host(t);
    let calls = 0;
    adapters.saveTimeout = 10;
    adapters.saveSettings = () => {
        calls++;
        state.settings = structuredClone(ctx.extensionSettings);
        return new Promise(() => {});
    };
    const result = await applyAll(importer, parse({ regex: [script(0, 'Changed', '/new/')] }));
    assert.equal(calls, 1);assert.deepEqual(result, { applied: 1, errors: [] });
    assert.equal(state.settings.regex[0].scriptName, 'Changed');assert.ok(events.includes('regex-refresh'));
});

test('a resolved save without a disk change or editing while saving does not report success', async t => {
    const { importer, adapters, ctx, state } = host(t);
    const doc = parse({ regex: [script(0, 'New', '/next/')] });
    state.saveFails = true;
    assert.equal((await applyAll(importer, doc)).errors[0].code, 'save-failed');
    assert.equal(ctx.extensionSettings.regex[0].scriptName, 'Old');
    adapters.saveSettings = () => { ctx.extensionSettings.regex[0].scriptName = 'typed during save'; };
    assert.equal((await applyAll(importer, doc)).errors[0].code, 'save-failed');
    assert.equal(ctx.extensionSettings.regex[0].scriptName, 'typed during save');
});

test('numeric script IDs and global references remain linked across ST startup migration and rename', async t => {
    const { importer, ctx, state } = host(t);
    ctx.extensionSettings = { regex: [], regex_presets: [{ global: [{ id: 0 }], scoped: [{ id: 0 }] }] };
    const doc = name => parse({ regex: [script(0, name, '/x/'), script(4, 'Four', '/z/')] });
    assert.deepEqual(await applyAll(importer, doc('Zero')), { applied: 2, errors: [] });
    const restart = () => {
        ctx.extensionSettings = structuredClone(state.settings);
        for (const row of ctx.extensionSettings.regex) if (!row.id) row.id = 'reassigned-uuid';
    };
    restart();
    assert.deepEqual(ctx.extensionSettings.regex.map(row => row.id), ['0', '4']);
    assert.deepEqual(ctx.extensionSettings.regex_presets[0], { global: [{ id: '0' }], scoped: [{ id: 0 }] });
    const rename = await importer.preview(doc('Renamed'));
    assert.deepEqual(rename.items.map(item => item.state), ['update', 'unchanged']);
    assert.deepEqual(await importer.apply(rename, all(rename)), { applied: 1, errors: [] });
    restart();
    assert.equal(ctx.extensionSettings.regex.length, 2);
    assert.equal(ctx.extensionSettings.regex[0].scriptName, 'Renamed');
});

test('silent refresh failures retain saved counts for worlds, characters, presets and quick replies', async t => {
    const { state, importer, registry, api, worlds, cards } = host(t);
    state.skipRefresh = true;
    registry.presets = new Proxy(registry.presets, { set: () => true });
    api.settingsUi.rerender = () => { api.getSetByName(quick.name).qrList.length = 0; };
    const result = await applyAll(importer, parse({
        files: [files[0]], worldBooks: [world], presets: [preset], quickReplySets: [quick],
    }));
    assert.equal(result.applied, 4);
    assert.deepEqual(result.errors.map(error => error.code), Array(4).fill('refresh-failed'));
    assert.deepEqual(result.errors.map(error => error.name), ['Rain', 'Rain', 'Scenes', 'Replies']);
    assert.deepEqual(worlds.get('Rain'), world.data);
    assert.ok(cards.has('Rain.png'));
});

test('selection preflight blocks every asset before any write if two selected presets share an ID', async t => {
    const { importer, writes } = host(t);
    const doc = parse({ worldBooks: [world], presets: [preset, {
        name: 'Overlap', blocks: [{ id: 'other', stIdentifier: 0, content: 'second' }],
    }] });
    const plan = await importer.preview(doc);
    const chosen = all(plan);
    const [issue] = importer.conflicts(plan, chosen);
    assert.equal(issue.code, 'duplicate');
    assert.equal(issue.message, '0');
    assert.deepEqual(issue.keys, plan.items.slice(1).map(item => item.key));
    assert.deepEqual(plan.items.map(item => item.state), ['create', 'conflict', 'conflict']);
    chosen.delete(plan.items[2].key);
    assert.deepEqual(importer.conflicts(plan, chosen), []);
    assert.equal((await importer.apply(plan, all(plan))).applied, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(await importer.apply(await importer.preview(doc), chosen), { applied: 2, errors: [] });
});

test('the group queue is busy before any send button flag and prevents later batch writes', async t => {
    const { state, importer, writes } = host(t);
    const doc = parse({ worldBooks: [world], regex: [script(0, 'Next', '/x/')], quickReplySets: [quick] });
    const plan = await importer.preview(doc);
    state.group = true;
    await assert.rejects(importer.preview(doc), { code: 'busy' });
    await assert.rejects(importer.apply(plan, all(plan)), { code: 'busy' });
    assert.deepEqual(writes, []);
    state.group = false;
    state.onWorldSave = () => { state.group = true; };
    const result = await importer.apply(plan, all(plan));
    assert.equal(result.applied, 1);
    assert.deepEqual(result.errors.map(issue => issue.code), ['busy-skipped', 'busy-skipped']);
    assert.equal(writes.length, 1);
});

test('a newly occupied character or an unexpected file_name never redirects dependent expressions', async t => {
    const { state, importer, writes, cards, setCard } = host(t);
    const doc = parse({ files });
    const plan = await importer.preview(doc);
    setCard(png('another tab'));
    const stale = await importer.apply(plan, all(plan));
    assert.deepEqual(stale.errors.map(item => item.code), ['stale', 'sprite-skipped']);
    assert.deepEqual(writes, []);
    cards.clear();
    const ctx = SillyTavern.getContext();
    ctx.getCharacters();
    state.saveAs = 'Rain1';
    const result = await applyAll(importer, doc);
    assert.equal(result.applied, 1);
    assert.deepEqual(result.errors.map(error => error.code), ['saved-as', 'sprite-skipped']);
    assert.equal(result.errors[0].message, 'Rain1.png');
    assert.equal(writes.length, 1);
    assert.equal(cards.has('Rain1.png'), true);
});

const expressionConfig = { customLabels: ['joy', 'Cloud', 'mist', 'mist'], folderOverride: 'Rain',
    fallbackExpression: 'mist', filterAvailable: false };
const quickReplyBindings = { enableExtension: true, sets: ['Replies'] };
const complete = { files, expressionConfig, quickReplySets: [quick], quickReplyBindings };
const json = value => JSON.parse(JSON.stringify(value));

// ST's live settings contain class instances, callbacks and references to sets.
// JSON.stringify is the native settings/save boundary, not structuredClone.
function liveQuickReplies({ api, adapters, ctx, events }) {
    const { QuickReplySet } = adapters.quickReply;
    for (const name of ['Global', 'Before', 'Other']) QuickReplySet.list.push(QuickReplySet.from({ ...quick, name }));
    class QuickReplyConfig {
        static from(props) {
            const instance = new this();
            instance.setList = props.setList.map(row => ({ set: api.getSetByName(row.set), isVisible: row.isVisible }))
                .filter(row => row.set);
            instance.onUpdate = () => assert.fail('Do not trigger a native metadata save');
            return instance;
        }
        toJSON() { return { setList: this.setList.map(row => ({ set: row.set.name, isVisible: row.isVisible })) }; }
    }
    adapters.quickReply.QuickReplyConfig = QuickReplyConfig;
    const config = name => QuickReplyConfig.from({ setList: [{ set: name, isVisible: false }] });
    const characterConfigs = { 'Rain.png': config('Before'), 'Else.png': config('Other') };
    const settings = { isEnabled: false, isCombined: true, config: config('Global'), characterConfigs };
    ctx.extensionSettings.quickReplyV2 = settings;
    ctx.characterId = 0;
    api.settings = { ...settings, charConfig: characterConfigs['Rain.png'], chatConfig: config('Other'),
        onSave: () => events.push('buttons-refreshed') };
    return api.settings;
}

test('an unmodified v1.10 JSON pack without settings still imports without enabling Quick Reply', async t => {
    const { importer, api, ctx, events } = host(t);
    ctx.extensionSettings.quickReplyV2 = { isEnabled: false };
    const doc = companion.parse('{"format":"quilvori.st-pack.v1","quickReplySets":[{"version":2,"name":"Legacy","qrList":[]}]}');
    const review = await importer.preview(doc);
    assert.deepEqual(review.items.map(row => [row.type, row.warning]), [['quick', 'quick-unavailable']]);
    assert.deepEqual(await importer.apply(review, all(review)), { applied: 1, errors: [] });
    assert.deepEqual(api.listSets(), ['Legacy']);
    assert.deepEqual(ctx.extensionSettings.quickReplyV2, { isEnabled: false });
    assert.ok(!events.includes('save'));
});

test('sprite and Quick Reply imports precede a single verified settings save and immediate native activation', async t => {
    const fixture = host(t);
    const { importer, api, ctx, state, events, adapters, writes } = fixture;
    const live = liveQuickReplies(fixture);
    const { config, chatConfig } = live;
    const other = live.characterConfigs['Else.png'];
    ctx.extensionSettings.expressions = { custom: ['zulu', 'Cloud'], api: 3, fallback_expression: 'joy', filterAvailable: true, vendor: 0 };
    ctx.extensionSettings.expressionOverrides = [{ name: 'Else', path: 'Other' }, { name: 'Rain', path: 'Previous', keep: true }];
    const originalSave = adapters.saveSettings;
    adapters.saveSettings = () => {
        assert.equal(writes.at(-1).url, '/api/quick-replies/save');
        assert.ok(events.includes('quick-init'));
        originalSave();
        state.settings.expressions.custom.sort();
    };
    const doc = parse({ ...complete, regex: [script(0, 'New', '/x/')] });
    const plan = await importer.preview(doc);
    assert.deepEqual(plan.items.map(row => [row.type, row.state]), [
        ['character', 'create'], ['expression', 'create'], ['regex', 'update'], ['customLabel', 'unchanged'],
        ['customLabel', 'create'], ['folderOverride', 'update'], ['fallbackExpression', 'update'], ['filterAvailable', 'update'],
        ['enableExtension', 'update'], ['quickReplySet', 'create'], ['quick', 'create'],
    ]);
    assert.equal(plan.items.find(row => row.type === 'quick').warning, undefined);
    assert.deepEqual(writes, []);
    const outcomes = [];
    assert.deepEqual(await importer.apply(plan, all(plan), undefined, rows => outcomes.push(...rows)), { applied: 10, errors: [] });
    assert.ok(outcomes.every(row => row.outcome === 'packApplied'));
    assert.equal(events.filter(event => event === 'save').length, 1);
    assert.ok(events.indexOf('buttons-refreshed') > events.indexOf('save'));
    assert.equal(state.settings.regex[0].id, '0');
    assert.deepEqual(state.settings.expressions, { custom: ['Cloud', 'mist', 'zulu'], api: 3, fallback_expression: 'mist',
        filterAvailable: false, vendor: 0 });
    assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Else', path: 'Other' }, { name: 'Rain', path: 'Rain', keep: true }]);
    assert.deepEqual(state.settings.quickReplyV2, { isEnabled: true, isCombined: true, config: json(config),
        characterConfigs: { 'Rain.png': { setList: [{ set: 'Before', isVisible: false }, { set: 'Replies', isVisible: true }] },
            'Else.png': json(other) } });
    assert.equal(api.settings, live);
    assert.equal(live.config, config);
    assert.equal(live.chatConfig, chatConfig);
    assert.equal(live.characterConfigs['Else.png'], other);
    assert.equal(live.isEnabled, true);
    assert.equal(live.charConfig, live.characterConfigs['Rain.png']);
    assert.equal(live.charConfig.scope, 'character');
    assert.equal(live.charConfig.setList[1].set, api.getSetByName('Replies'));
    assert.deepEqual(json(live.charConfig), state.settings.quickReplyV2.characterConfigs['Rain.png']);
    assert.deepEqual(await applyAll(importer, doc), { applied: 0, errors: [] });
});

for (const suffix of ['Rain1', 'Rain 1']) {
    test('verified avatar suffix follows the actual filename without replacing original resources — ' + suffix, async t => {
        const fixture = host(t);
        const { importer, state, ctx, sprites, writes } = fixture;
        const live = liveQuickReplies(fixture);
        const original = live.charConfig;
        ctx.characterId = '0';
        ctx.extensionSettings.expressionOverrides = [{ name: 'Rain', path: 'Old' }];
        state.saveAs = suffix;
        state.folders = new Map([[suffix, new Map()]]);
        sprites.set('joy-1.jpg', Buffer.from('old'));
        const image = '<img class="quilvori-sticker" src="/characters/Rain/joy-1.png" alt="joy">';
        const sticker = { ...script('quilvori-sticker-0', 'Sticker', '/(\\[)(?:表情|sticker):joy\\]/gi'), replaceString: image,
            markdownOnly: true, promptOnly: false, substituteRegex: 0 };
        const doc = parse({ ...complete, regex: [sticker, { ...sticker, id: 'author', scriptName: 'Original' }] });
        const plan = await importer.preview(doc);
        const rows = [];
        const result = await importer.apply(plan, all(plan), undefined, items => rows.push(...items));
        assert.deepEqual(result.errors, []);
        assert.equal(writes[1].data.get('name'), suffix);
        assert.equal(sprites.get('joy-1.jpg').toString(), 'old');
        assert.ok(state.folders.get(suffix).has('joy-1.png'));
        assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Rain', path: 'Old' }, { name: suffix, path: suffix }]);
        assert.deepEqual(state.settings.quickReplyV2.characterConfigs['Rain.png'], json(original));
        assert.deepEqual(state.settings.quickReplyV2.characterConfigs[suffix + '.png'].setList, [{ set: 'Replies', isVisible: true }]);
        assert.equal(live.charConfig, live.characterConfigs[suffix + '.png']);
        assert.equal(live.characterConfigs['Rain.png'], original);
        assert.equal(rows.find(row => row.type === 'folderOverride').identifier, suffix);
        assert.equal(rows.find(row => row.type === 'quickReplySet').identifier, suffix + '.png');
        assert.equal(state.settings.regex.find(row => row.id === sticker.id).replaceString, image.replace('Rain', encodeURIComponent(suffix)));
        assert.equal(state.settings.regex.find(row => row.id === 'author').replaceString, image);
    });
}

for (const reason of ['unchecked', 'failed', 'missing after upload', 'occupied suffix']) {
    test('skip directory mapping when the target sprites cannot be proved present — ' + reason, async t => {
        const { importer, state, sprites, ctx } = host(t);
        if (reason === 'failed') state.copyFailures = 1;
        if (reason === 'missing after upload') t.mock.method(sprites, 'set', () => sprites);
        if (reason === 'occupied suffix') {
            state.saveAs = 'Rain1';
            state.folders = new Map([['Rain1', new Map([['joy-1.png', Buffer.from('another writer')]])]]);
        }
        ctx.extensionSettings.expressionOverrides = [{ name: 'Else', path: 'Other' }];
        const plan = await importer.preview(parse({ files, expressionConfig: { folderOverride: 'Rain' } }));
        const keys = all(plan);
        if (reason === 'unchecked') keys.delete(plan.items.find(row => row.type === 'expression').key);
        const result = await importer.apply(plan, keys);
        assert.ok(result.errors.some(error => error.code === 'folder-skipped'));
        assert.deepEqual(ctx.extensionSettings.expressionOverrides, [{ name: 'Else', path: 'Other' }]);
        assert.deepEqual(state.settings, {});
        if (state.folders) assert.equal(state.folders.get('Rain1').get('joy-1.png').toString(), 'another writer');
    });
}

test('failed reply uploads never enable or bind missing sets, and unchecked expression options stay intact', async t => {
    const { importer, state, ctx, reject } = host(t);
    ctx.extensionSettings.quickReplyV2 = { isEnabled: false, characterConfigs: {} };
    ctx.extensionSettings.expressions = { api: 4, fallback_expression: 'joy', filterAvailable: true };
    reject('/api/quick-replies/save');
    const plan = await importer.preview(parse(complete));
    const keys = plan.items.filter(row => !['filterAvailable', 'fallbackExpression'].includes(row.type)).map(row => row.key);
    const result = await importer.apply(plan, keys);
    assert.ok(result.errors.some(issue => issue.code === 'binding-skipped'));
    assert.deepEqual(state.settings.quickReplyV2, { isEnabled: false, characterConfigs: {} });
    assert.deepEqual(state.settings.expressions, { api: 4, fallback_expression: 'joy', filterAvailable: true, custom: ['Cloud', 'mist'] });
    assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Rain', path: 'Rain' }]);
});

for (const section of ['expressions', 'expressionOverrides', 'quickReplyV2']) {
    test('missing ' + section + ' on read-back rolls back the entire live patch and leaves native bindings alone', async t => {
        const fixture = host(t);
        const { importer, ctx, state, events, adapters } = fixture;
        const live = liveQuickReplies(fixture);
        const original = json(ctx.extensionSettings);
        const settings = ctx.extensionSettings.quickReplyV2;
        const save = adapters.saveSettings;
        adapters.saveSettings = () => { save(); delete state.settings[section]; };
        const result = await applyAll(importer, parse({ ...complete, regex: [script(0, 'New', '/x/')] }));
        assert.equal(result.applied, 3);
        assert.equal(result.errors[0].code, 'save-failed');
        assert.deepEqual(json(ctx.extensionSettings), original);
        assert.equal(ctx.extensionSettings.quickReplyV2, settings);
        assert.equal(live.isEnabled, false);
        assert.equal(live.charConfig.setList.length, 1);
        assert.ok(!events.includes('buttons-refreshed'));
    });
}

test('already matching original resources are copied only when the reviewed character is actually saved under a suffix', async t => {
    const { importer, state, ctx, sprites, writes } = host(t);
    state.saveAs = 'Rain1';
    state.folders = new Map([['Rain1', new Map()]]);
    sprites.set('joy-1.png', pixel);
    ctx.extensionSettings.expressionOverrides = [{ name: 'Rain', path: 'Rain' }];
    ctx.extensionSettings.quickReplyV2 = { config: { setList: [] }, isEnabled: true,
        characterConfigs: { 'Rain.png': { setList: [{ set: 'Replies', isVisible: true }] } } };
    const plan = await importer.preview(parse(complete));
    assert.deepEqual(plan.items.filter(row => row.conditional).map(row => row.type), ['expression', 'folderOverride', 'quickReplySet']);
    const result = await importer.apply(plan, all(plan));
    assert.deepEqual(result.errors, []);
    assert.equal(writes[1].data.get('name'), 'Rain1');
    assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Rain', path: 'Rain' }, { name: 'Rain1', path: 'Rain1' }]);
    const { characterConfigs } = state.settings.quickReplyV2;
    assert.deepEqual(characterConfigs['Rain1.png'], characterConfigs['Rain.png']);
});

test('a returned filename outside the native suffix pattern cannot redirect settings or sprites', async t => {
    const { importer, state, writes, ctx } = host(t);
    state.saveAs = 'Other';
    const result = await applyAll(importer, parse(complete));
    assert.ok(result.errors.some(issue => issue.code === 'saved-as'));
    assert.ok(result.errors.some(issue => issue.code === 'binding-skipped'));
    assert.ok(result.errors.some(issue => issue.code === 'folder-skipped'));
    assert.ok(!writes.some(item => item.url === '/api/sprites/upload'));
    assert.equal(ctx.extensionSettings.expressionOverrides, undefined);
    assert.equal(ctx.extensionSettings.quickReplyV2, undefined);
});

for (const skip of ['character', 'quick']) {
    test('skipping the ' + skip + ' upload never binds it, even when its settings were checked', async t => {
        const { importer, state } = host(t);
        const plan = await importer.preview(parse(complete));
        const chosen = plan.items.filter(row => row.type !== skip).map(row => row.key);
        const result = await importer.apply(plan, chosen);
        assert.ok(result.errors.some(issue => issue.code === 'binding-skipped'));
        assert.equal(state.settings.quickReplyV2, undefined);
        if (skip === 'character') assert.equal(state.settings.expressionOverrides, undefined);
    });
}

test('a changed live setting invalidates the preview without overwriting the latest edit', async t => {
    const { importer, ctx, events } = host(t);
    ctx.extensionSettings.expressions = { custom: ['before'], api: 4 };
    const plan = await importer.preview(parse(complete));
    ctx.extensionSettings.expressions.custom.push('during preview');
    const result = await importer.apply(plan, all(plan));
    assert.equal(result.errors.at(-1).code, 'stale');
    assert.ok(!events.includes('save'));
    assert.deepEqual(ctx.extensionSettings.expressions, { custom: ['before', 'during preview'], api: 4 });
});

test('the native Quick Reply UI is checked after rendering without misreporting verified expression settings', async t => {
    const fixture = host(t);
    const { importer, state } = fixture;
    const live = liveQuickReplies(fixture);
    live.onSave = () => { live.charConfig.setList.pop(); };
    const plan = await importer.preview(parse(complete));
    let rows;
    const result = await importer.apply(plan, all(plan), undefined, items => { rows = items; });
    assert.equal(result.errors[0].code, 'refresh-failed');
    assert.equal(rows.find(row => row.type === 'quickReplySet').outcome, 'refresh-failed');
    assert.equal(rows.find(row => row.type === 'folderOverride').outcome, 'packApplied');
    assert.equal(state.settings.quickReplyV2.characterConfigs['Rain.png'].setList[1].set, 'Replies');
});

for (const skip of ['sprite', 'customLabel', 'missing after upload']) {
    test('a fallback and a generated display rule require the reviewed images, independent scripts still apply — ' + skip, async t => {
        const { importer, state, sprites } = host(t);
        const image = { path: 'characters/Rain/mist.png', bytes: pixel };
        const sticker = { ...script('quilvori-sticker-rain', 'Mist', '/(\\[)(?:表情|sticker):mist\\]/gi'),
            replaceString: '<img class="quilvori-sticker" src="/characters/Rain/mist.png" alt="mist">',
            markdownOnly: true, promptOnly: false, substituteRegex: 0 };
        if (skip === 'missing after upload') t.mock.method(sprites, 'set', () => sprites);
        const doc = parse({ files: [files[0], image], expressionConfig: { customLabels: ['mist'], fallbackExpression: 'mist' },
            regex: [sticker, script('regular', 'Ordinary rule', '/text/g')] });
        const plan = await importer.preview(doc);
        const keys = plan.items.filter(row => row.type !== (skip === 'sprite' ? 'expression' : skip)).map(row => row.key);
        const result = await importer.apply(plan, keys);
        assert.ok(result.errors.some(row => row.code === 'resource-skipped' && row.name === 'mist'));
        assert.equal(state.settings.expressions, undefined);
        assert.equal(state.settings.regex.some(row => row.id === sticker.id), skip === 'customLabel');
        assert.ok(state.settings.regex.some(row => row.id === 'regular'));
    });
}

for (const [color, rendered] of [['', 'rgba(0, 0, 0, 0)'], ['#c6A15A', 'rgb(198, 161, 90)']]) {
    test('the first sorted Quick Reply keeps its intended color, verified binding and rescan — ' + (color || 'unset'), async t => {
        const fixture = host(t);
        const { importer, api, state, writes } = fixture;
        const live = liveQuickReplies(fixture);
        const name = '000 港口问候';
        const doc = parse({ files: [files[0]], quickReplySets: [{ ...quick, name, color }],
            quickReplyBindings: { sets: [name], enableExtension: true } });
        // ST's drawer selects the first set on rerender. The native color
        // picker turns an empty string into black, and serializes CSS as RGB.
        api.settingsUi.rerender = () => {
            const set = api.getSetByName(name);
            if (set.color === '') set.color = 'rgb(0, 0, 0)';
            else if (set.color === 'transparent' || set.color === color) set.color = rendered;
        };
        assert.deepEqual(await applyAll(importer, doc), { applied: 4, errors: [] });
        assert.equal(api.getSetByName(name).color, rendered);
        assert.equal(doc.quickReplySets[0].color, color, 'never mutate the parsed input');
        assert.equal(writes.find(row => row.url === '/api/quick-replies/save').data.color, color || 'transparent');
        assert.equal(live.isEnabled, true);
        assert.deepEqual(state.settings.quickReplyV2.characterConfigs['Rain.png'].setList.at(-1), { set: name, isVisible: true });
        assert.deepEqual(await applyAll(importer, doc), { applied: 0, errors: [] });
        const review = async () => (await importer.preview(doc)).items.find(row => row.type === 'quick').state;
        api.getSetByName(name).color = 'rgb(0, 0, 0)';
        assert.equal(await review(), 'update', 'actual black and the intended color differ');
        api.getSetByName(name).color = rendered;
        api.getSetByName(name).qrList[0].message = 'Edited by the user';
        assert.equal(await review(), 'update', 'still compare the entire set');
    });
}

test('native binding refresh preserves the open Quick Reply editor and avoids its implicit color save', async t => {
    const fixture = host(t);
    const { importer, api, events } = fixture;
    liveQuickReplies(fixture);
    const editor = api.getSetByName('Other');
    const options = [{ value: 'Other' }];
    const ui = api.settingsUi = {
        currentSet: { value: 'Other', options, add(option) { options.push(option); } },
        currentQrSet: editor, isEnabled: { checked: false },
        prepareGlobalSetList() { events.push('global-list'); },
        prepareCharacterSetList() { events.push('character-list'); },
        prepareChatSetList() { events.push('chat-list'); },
        onQrSetChange() { assert.fail('must not replace the selected set'); },
        rerender() { assert.fail('full rerender changes the selected set and saves the first color'); },
    };
    const option = globalThis.Option;
    globalThis.Option = class { constructor(text, value) { Object.assign(this, { text, value, dataset: {} }); } };
    t.after(() => { if (option === undefined) delete globalThis.Option; else globalThis.Option = option; });
    const doc = parse({ files: [files[0]], quickReplySets: [quick], quickReplyBindings });
    assert.deepEqual(await applyAll(importer, doc), { applied: 4, errors: [] });
    assert.equal(ui.currentQrSet, editor);
    assert.equal(ui.currentSet.value, 'Other');
    assert.deepEqual(options.map(row => row.value), ['Other', 'Replies']);
    assert.equal(options[1].dataset.noTranslate, '');
    assert.equal(ui.isEnabled.checked, true);
    assert.ok(['global-list', 'character-list', 'chat-list'].every(event => events.includes(event)));
    assert.deepEqual(await applyAll(importer, doc), { applied: 0, errors: [] });
    assert.equal(options.length, 2);
});

test('status names localize boolean settings and preserve authored Quick Reply names on partial imports', async t => {
    const { importer, ctx, reject } = host(t);
    ctx.getCurrentLocale = () => 'th-TH';
    ctx.extensionSettings.quickReplyV2 = { isEnabled: false, characterConfigs: {} };
    reject('/api/quick-replies/save');
    const progress = [];
    const result = await applyAll(importer, parse(complete), event => progress.push(event));
    const skipped = result.errors.filter(row => row.code === 'binding-skipped');
    assert.deepEqual(skipped.map(row => row.name), ['Replies', messages.th.enableExtension]);
    assert.equal(progress.length, 1);
    assert.ok(progress[0].name.includes(messages.th.filterAvailable));
    assert.doesNotMatch(progress[0].name, /\b(true|false)\b/);
});

const cardPng = (data, header = {}) => TAPng.embedChara(pixel, JSON.stringify({
    spec: 'chara_card_v2', spec_version: '2.0', data: { name: 'Rain', description: 'Weather', ...data }, ...header,
}));
const cardFile = (data, header) => ({ path: 'characters/' + (data.name ?? 'Rain') + '.png', bytes: cardPng(data, header) });
function sticker(person, file = 'joy.png', tag = 'joy') {
    const rule = { ...script('quilvori-sticker-' + person + '-' + tag, person + ' ' + tag, '/(\\[)(?:表情|sticker):' + tag + '\\]/gi'),
        markdownOnly: true, promptOnly: false, substituteRegex: 0, runOnEdit: true,
        replaceString: '<img class="quilvori-sticker" src="/characters/' + encodeURIComponent(person) + '/' + file + '" alt="' + tag + '">' };
    assert.ok(companion.stickerParts(rule));
    return rule;
}

// D01. ST has already allocated Rain1.png to another character named Rain.
function collision(fixture) {
    fixture.setCard(cardPng({ description: 'Original role', extensions: { vendor: { keep: 0 } } }),
        { chat: 'Chapter 5', fav: true, create_date: '2020' });
    return parse({
        files: [cardFile({ name: 'Rain1', description: 'New role', extensions: { world: 'Harbor' } }),
            { path: 'characters/Rain1/mist.png', bytes: pixel }],
        worldBooks: [{ ...world, name: 'Harbor' }], quickReplySets: [quick], quickReplyBindings,
        regex: [sticker('Rain1', 'mist.png', 'mist')],
        expressionConfig: { folderOverride: 'Rain1', customLabels: ['mist'], filterAvailable: true, fallbackExpression: 'mist' },
    });
}

for (const scenario of ['default', 'all keys', 'unchecked card', 'revoked', 'stale', 'failed edit', 'failed refresh', 'confirmed']) {
    test('D01 protects the occupied avatar, its chat and dependent resources — ' + scenario, async t => {
        const fixture = host(t, 'Rain1.png');
        const { importer, cards, writes, ctx, state, events, worlds, sprites } = fixture;
        const doc = collision(fixture);
        const plan = await importer.preview(doc);
        const [card, ...dependents] = plan.items;
        assert.deepEqual([card.name, card.oldName, card.avatar, card.replaceCard], ['Rain1', 'Rain', 'Rain1.png', true]);
        assert.ok(dependents.length >= 10 && dependents.every(row => row.requiresReplacement));
        const keys = all(plan);
        assert.deepEqual([...importer.blockedItems(plan, keys).keys()].sort(), dependents.map(row => row.key).sort());
        if (scenario === 'default') keys.clear();
        else if (scenario === 'all keys') {
            card.replaceCard = false;
            for (const row of dependents) row.requiresReplacement = false;
        } else if (scenario === 'unchecked card') keys.delete(card.key);
        else {
            importer.confirmReplacement(plan, true);
            assert.equal(importer.blockedItems(plan, keys).size, 0);
            if (scenario === 'revoked') importer.confirmReplacement(plan, false);
            if (scenario === 'stale') fixture.setCard(cardPng({ description: 'Other editor' }),
                { chat: 'Chapter 5', fav: true, create_date: '2020' });
            if (scenario === 'failed edit') fixture.reject('/api/characters/edit');
            if (scenario === 'failed refresh') state.skipRefresh = true;
        }
        const before = structuredClone(cards.get('Rain1.png').meta);
        const result = await importer.apply(plan, keys);
        const saved = cards.get('Rain1.png').meta;
        if (scenario === 'confirmed') {
            assert.deepEqual(result.errors, []);
            assert.equal(result.applied, keys.size);
            assert.equal(writes[0].url, '/api/characters/edit');
            assert.equal(writes[0].data.get('avatar_url'), 'Rain1.png');
            assert.deepEqual([saved.name, saved.data.description, saved.chat, saved.fav, saved.create_date],
                ['Rain1', 'New role', 'Chapter 5', true, '2020']);
            assert.deepEqual(saved.data.extensions.vendor, { keep: 0 });
            assert.deepEqual(state.settings.character_allowed_regex, ['Rain1.png']);
            assert.equal(worlds.size, 1);
        } else {
            assert.equal(result.applied, scenario === 'failed refresh' ? 1 : 0);
            if (scenario !== 'failed refresh') assert.deepEqual(saved, before);
            if (scenario === 'stale') assert.equal(result.errors[0].code, 'stale');
            if (scenario === 'default') assert.deepEqual(result.errors, []);
            else assert.ok(result.errors.length);
            assert.equal(writes.length, scenario.startsWith('failed') ? 1 : 0);
            assert.equal(sprites.size + worlds.size, 0);
            assert.deepEqual(state.settings, {});
            assert.equal(events.includes('save'), false);
            assert.equal(ctx.extensionSettings.expressions, undefined);
        }
    });
}

test('D01 refuses contradictory names within the old card and during the pre-write check', async t => {
    const { importer, setCard, cards, writes } = host(t);
    setCard(cardPng({}, { name: 'Different header' }));
    const doc = parse({ files });
    const invalid = await importer.preview(doc);
    assert.equal(invalid.items[0].error, 'invalid-card');
    assert.equal((await importer.apply(invalid, all(invalid))).applied, 0);
    setCard(png('Prior'));
    const review = await importer.preview(doc);
    cards.get('Rain.png').meta.data.name = 'Else';
    assert.equal((await importer.apply(review, all(review))).errors[0].code, 'stale');
    assert.deepEqual(writes, []);
});

test('D02 merges native entries by stable identity across reorder, updates and removal', async t => {
    const { importer, setCard, writes, cards } = host(t);
    setCard(cardPng({ character_book: { vendor: 9, entries: [
        { id: 0, content: 'Original', extensions: { vendor: { author: 'local', edit: 1 }, realmweave_category: 'existing' } },
        { uid: '1', content: 'Second', extra: { keep: 0 } }, { id: 2, content: 'Remove' },
    ] } }));
    const entries = [{ id: 1, content: 'Next' }, { uid: '0', content: 'Edited', extensions: { vendor: { edit: 2 } } }];
    const doc = parse({ files: [cardFile({ character_book: { entries } })] });
    const plan = await importer.preview(doc);
    assert.equal(plan.items[0].state, 'update');
    doc.character.base64 = '';
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
    const submitted = JSON.parse(writes[0].data.get('json_data')).data.character_book;
    assert.deepEqual(submitted, { vendor: 9, entries: [
        { uid: '1', id: 1, content: 'Next', extra: { keep: 0 } },
        { id: 0, uid: '0', content: 'Edited', extensions: { vendor: { author: 'local', edit: 2 }, realmweave_category: 'existing' } },
    ] });
    assert.deepEqual(cards.get('Rain.png').meta.data.character_book, submitted);
});

for (const bad of [[{ id: '0' }, { uid: 0 }], [{}], [{ id: 0, uid: 1 }]]) {
    test('D02 rejects ambiguous identities on either side — ' + JSON.stringify(bad), async t => {
        const { importer, setCard, writes } = host(t);
        const good = [{ id: 0, content: 'Text' }];
        for (const [before, after] of [[bad, good], [good, bad]]) {
            setCard(cardPng({ character_book: { entries: before } }));
            const review = await importer.preview(parse({ files: [cardFile({ character_book: { entries: after } }), files[1]] }));
            assert.equal(review.items[0].error, 'invalid-card');
            assert.equal((await importer.apply(review, all(review))).applied, 0);
        }
        assert.deepEqual(writes, []);
    });
}

for (const [field, existing, blank] of [
    ['scenario', 'Original plot', ''], ['first_mes', 'Welcome', ''], ['tags', ['native'], []],
    ['alternate_greetings', ['Hello'], []],
]) {
    test('D03 distinguishes a single explicit empty ' + field + ' from an omitted value', async t => {
        const { importer, setCard, writes, cards } = host(t);
        setCard(cardPng({ [field]: existing }));
        assert.deepEqual(await applyAll(importer, parse({ files: [files[0]] })), { applied: 0, errors: [] });
        const plan = await importer.preview(parse({ files: [cardFile({ [field]: blank })] }));
        assert.equal(plan.items[0].state, 'update');
        assert.deepEqual(await importer.apply(plan, all(plan)), { applied: 1, errors: [] });
        assert.deepEqual(JSON.parse(writes[0].data.get('json_data')).data[field], blank);
        assert.deepEqual(cards.get('Rain.png').meta.data[field], blank);
    });
}

test('D03 preserves native links and depth on a description edit while accepting supplied replacements', async t => {
    const { importer, setCard, writes, cards } = host(t);
    const original = { world: 'LinkedWorld', depth_prompt: { prompt: 'My prompt', depth: 12, role: 'user' }, vendor: { keep: true } };
    const nativeFile = (description, extra = {}) => ({
        ...files[0], bytes: TAPng.embedChara(pixel, JSON.stringify(TAFormats.characterToCard({
            name: 'Rain', description, stMetadata: { extensions: extra },
        }))),
    });
    setCard(nativeFile('Author', original).bytes);
    assert.deepEqual(await applyAll(importer, parse({ files: [nativeFile('Author')] })), { applied: 0, errors: [] });
    assert.deepEqual(await applyAll(importer, parse({ files: [nativeFile('Changed')] })), { applied: 1, errors: [] });
    const form = writes[0].data;
    assert.deepEqual(JSON.parse(form.get('extensions')), { ...JSON.parse(form.get('json_data')).data.extensions, fav: false });
    for (const [key, value] of Object.entries(original)) assert.deepEqual(cards.get('Rain.png').meta.data.extensions[key], value);
    assert.equal(form.get('depth_prompt_prompt'), 'My prompt');
    assert.equal(form.get('depth_prompt_depth'), '12');
    assert.equal(form.get('depth_prompt_role'), 'user');
    assert.equal(form.get('world'), null, 'never ask ST to replace the embedded book from a local file');
    setCard(nativeFile('Changed', original).bytes);
    const next = { world: 'Other', depth_prompt: { prompt: 'New', depth: 2, role: 'assistant' } };
    assert.deepEqual(await applyAll(importer, parse({ files: [nativeFile('Changed', next)] })), { applied: 1, errors: [] });
    for (const [key, value] of Object.entries(next)) assert.deepEqual(cards.get('Rain.png').meta.data.extensions[key], value);
});

for (const variant of ['one selected', 'first upload fails', 'one unchanged', 'skip folder', 'skip both', 'missing after upload',
    'stale unchanged folder', 'unchanged sprite replaced', 'other folder only']) {
    test('S06 folder and fallback require a verified sprite in the reviewed folder — ' + variant, async t => {
        const { importer, ctx, sprites, state, writes, setCard } = host(t);
        const images = ['mist-1.png', 'mist-2.png'].map(name => ({ path: 'characters/Rain/' + name, bytes: pixel }));
        if (variant === 'other folder only') {
            images[1].path = 'characters/Else/mist-2.png';
            state.folders = new Map([['Else', new Map()]]);
        }
        if (variant === 'one unchanged' || variant === 'unchanged sprite replaced') sprites.set('mist-1.png', pixel);
        if (variant === 'missing after upload') t.mock.method(sprites, 'set', () => sprites);
        if (variant === 'first upload fails') state.copyFailures = 1;
        setCard(png('Weather'));
        const settings = ctx.extensionSettings;
        settings.expressions = { custom: [], fallback_expression: 'neutral' };
        settings.expressionOverrides = [{ name: 'Rain', path: variant === 'stale unchanged folder' ? 'Rain' : 'Previous' }];
        const doc = parse({ files: [files[0], ...images],
            expressionConfig: { folderOverride: 'Rain', fallbackExpression: 'mist', customLabels: ['mist'] } });
        const review = await importer.preview(doc);
        const [first, second] = review.items.filter(row => row.type === 'expression');
        const folder = review.items.find(row => row.type === 'folderOverride');
        const fallback = review.items.find(row => row.type === 'fallbackExpression');
        const keys = new Set(review.items.filter(row => row.state !== 'unchanged').map(row => row.key));
        if (variant !== 'first upload fails' && variant !== 'other folder only') keys.delete(second.key);
        if (variant === 'skip both' || variant === 'other folder only') keys.delete(first.key);
        if (variant === 'skip folder') keys.delete(folder.key);
        const blocked = importer.blockedItems(review, keys);
        assert.equal(blocked.has(folder.key), ['skip both', 'other folder only'].includes(variant));
        assert.equal(blocked.has(fallback.key), ['skip both', 'skip folder', 'other folder only'].includes(variant));
        if (variant === 'stale unchanged folder') settings.expressionOverrides[0].path = 'Other editor';
        if (variant === 'unchanged sprite replaced') sprites.set('mist-1.png', Buffer.from('newer'));
        const result = await importer.apply(review, keys);
        if (['one selected', 'one unchanged', 'first upload fails'].includes(variant)) {
            assert.deepEqual(result.errors.map(error => error.code), variant === 'first upload fails' ? ['request-failed'] : []);
            assert.equal(state.settings.expressionOverrides[0].path, 'Rain');
            assert.equal(state.settings.expressions.fallback_expression, 'mist');
            assert.deepEqual(state.settings.expressions.custom, ['mist']);
        } else {
            const code = variant === 'stale unchanged folder' ? 'stale' : 'fallback-skipped';
            assert.ok(result.errors.some(item => item.code === code), JSON.stringify(result.errors));
            assert.equal(settings.expressions.fallback_expression, 'neutral');
            assert.equal(settings.expressionOverrides[0].path, variant === 'stale unchanged folder' ? 'Other editor' : 'Previous');
        }
        const uploads = writes.filter(item => item.url === '/api/sprites/upload').map(item => item.data.get('spriteName'));
        assert.deepEqual(uploads, [first, second].filter(row => keys.has(row.key)).map(row => row.name.split('/')[1].split('.')[0]));
    });
}

function stickerDoc(name, file, embedded, others = []) {
    const rule = sticker(name, file);
    const scripts = embedded ? [...others, rule] : others;
    return parse({ files: [cardFile({ name, extensions: scripts.length ? { regex_scripts: scripts } : {} }),
        { path: 'characters/' + name + '/' + file, bytes: pixel }], regex: embedded ? [] : [rule] });
}

for (const cause of ['deselected', '403', 'missing on readback', 'manual', 'regenerated', 'granted during preview', 'valid']) {
    test('S01/S06 existing avatar permission never publishes unavailable or unreviewed scripts — ' + cause, async t => {
        const { importer, ctx, cards, sprites, state, writes, reject } = host(t);
        assert.deepEqual((await applyAll(importer, stickerDoc('Rain', 'joy.png', true))).errors, []);
        assert.deepEqual(ctx.extensionSettings.character_allowed_regex, ['Rain.png']);
        const original = structuredClone(cards.get('Rain.png').meta.data);
        if (cause === 'granted during preview') ctx.extensionSettings.character_allowed_regex = [];
        const others = cause === 'manual' ? [script('foreign', 'Other script', '/other/g')] : [];
        const doc = cause === 'regenerated' ? parse({ files: [cardFile({ extensions: { regex_scripts: [
            { ...sticker('Rain', 'joy-2.png'), id: 'quilvori-sticker-regenerated' },
        ] } }), { path: 'characters/Rain/joy-2.png', bytes: pixel }] }) : stickerDoc('Rain', 'joy-2.png', true, others);
        const review = await importer.preview(doc), card = review.items.find(row => row.type === 'character');
        const selected = all(review);
        writes.length = 0;
        if (cause === 'deselected') {
            selected.delete(review.items.find(row => row.type === 'expression').key);
            assert.equal(importer.blockedItems(review, selected).get(card.key), 'scope-skipped');
        } else if (cause === '403') reject('/api/sprites/upload');
        else if (cause === 'missing on readback') state.onSpriteRead = () => sprites.set('joy-2.png', Uint8Array.of(0));
        else if (cause === 'granted during preview') ctx.extensionSettings.character_allowed_regex = ['Rain.png'];
        else if (cause === 'manual' || cause === 'regenerated') {
            assert.equal(card.error, 'active-scripts');
            card.error = undefined; // a public preview mutation must not change the private selection
        }
        const result = await importer.apply(review, selected);
        const now = cards.get('Rain.png').meta.data;
        if (cause === 'valid') {
            assert.deepEqual(result.errors, []);
            assert.deepEqual(writes.map(item => item.url), ['/api/sprites/upload', '/api/characters/edit']);
            assert.match(now.extensions.regex_scripts[0].replaceString, /joy-2\.png/);
            assert.ok(sprites.has('joy-2.png'));
        } else {
            assert.deepEqual(now, original);
            assert.ok(!writes.some(item => item.url === '/api/characters/edit'));
            if (!['manual', 'regenerated'].includes(cause)) assert.ok(result.errors.length);
        }
        assert.deepEqual(ctx.extensionSettings.character_allowed_regex, ['Rain.png']);
    });
}

test('S01/S06 native extension changes cannot strand an authorized sticker even with only the image selected', async t => {
    const { importer, cards, sprites, writes, reject, ctx } = host(t);
    await applyAll(importer, stickerDoc('Rain', 'joy.png', true));
    const original = structuredClone(cards.get('Rain.png').meta.data);
    const gif = Buffer.from('R0lGODdhAQABAIEAAP+AAQAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==', 'base64');
    const doc = parse({ files: [cardFile({ extensions: { regex_scripts: [sticker('Rain', 'joy.gif')] } }),
        { path: 'characters/Rain/joy.gif', bytes: gif }] });
    writes.length = 0;
    reject('/api/characters/edit');
    for (const onlyImage of [true, false]) {
        const review = await importer.preview(doc);
        const image = review.items.find(row => row.type === 'expression');
        assert.equal(image.error, 'active-sprite');
        assert.equal(importer.blockedItems(review, all(review)).get('character-0'), 'scope-skipped');
        assert.equal((await importer.apply(review, onlyImage ? [image.key] : all(review))).applied, 0);
        assert.deepEqual([...sprites.keys()], ['joy.png']);
        assert.deepEqual(cards.get('Rain.png').meta.data, original);
    }
    const review = await importer.preview(stickerDoc('Rain','joy-2.png',true));
    ctx.extensionSettings.character_allowed_regex = [];
    assert.equal((await importer.apply(review, all(review))).errors[0].code, 'stale');
    assert.deepEqual(writes, []);
});

test('D02/D03 null extension containers in external v1 cards do not erase local data', async t => {
    const { importer, setCard, cards } = host(t);
    const extensions = { world: 'World', vendor: { original: 9 }, depth_prompt: { prompt: 'Depth', depth: 12, role: 'user' } };
    const entry = { id: 0, content: 'old', extensions: { realmweave_category: 'local', vendor: { original: 10 } } };
    for (const book of [null, { extensions: null, entries: [{ id: '0', content: 'edit', extensions: null }] }]) {
        setCard(cardPng({ extensions, character_book: { extensions: { keep: 7 }, entries: [entry] } }), { fav: true });
        const doc = parse({ files: [cardFile({ description: 'Changed', extensions: null, character_book: book })] });
        assert.deepEqual(await applyAll(importer, doc), { applied: 1, errors: [] });
        const data = cards.get('Rain.png').meta.data;
        assert.equal(data.description, 'Changed');
        assert.deepEqual(data.extensions, { ...extensions, fav: true });
        assert.deepEqual(data.character_book.extensions, { keep: 7 });
        assert.deepEqual(data.character_book.entries[0].extensions, entry.extensions);
        assert.equal(data.character_book.entries[0].content, book ? 'edit' : 'old');
    }
});

for (const names of [['Alice', 'Bob'], ['Bob', 'Alice']]) {
    test('S01 isolates matching sticker tags and one-card updates in either order — ' + names.join(' then '), async t => {
        const { importer, cards, state, ctx } = host(t);
        const globals = structuredClone(ctx.extensionSettings.regex);
        state.folders = new Map(names.map(name => [name, new Map()]));
        async function install(name, file, embedded) {
            state.saveAs = name;
            state.expectedAvatar = name + '.png';
            const doc = stickerDoc(name, file, embedded), original = structuredClone(doc);
            const review = await importer.preview(doc);
            const regex = review.items.filter(row => row.type === 'regex');
            assert.equal(regex.length, 1);
            assert.deepEqual([regex[0].identifier, regex[0].scoped, regex[0].manual], [name + '.png', true, false]);
            const result = await importer.apply(review, all(review));
            assert.deepEqual(result.errors, []);
            assert.ok(result.applied >= 2);
            assert.deepEqual(doc, original, 'conversion is private');
            assert.deepEqual(ctx.extensionSettings.regex, globals, 'no new global rules');
            assert.deepEqual(await applyAll(importer, doc), { applied: 0, errors: [] });
        }
        await install(names[0], 'joy.png', true);
        await install(names[1], 'joy.png', false);
        const scripts = name => cards.get(name + '.png').meta.data.extensions.regex_scripts;
        const first = structuredClone(scripts(names[0]));
        await install(names[1], 'joy-2.png', false);
        assert.deepEqual(scripts(names[0]), first);
        assert.deepEqual(state.settings.character_allowed_regex, names.map(name => name + '.png'));
        for (const [index, name] of names.entries()) {
            const [rule] = scripts(name);
            assert.equal(scripts(name).length, 1);
            assert.equal('[表情:joy]'.replace(new RegExp(rule.findRegex.slice(1, -3), 'gi'), rule.replaceString),
                '<img class="quilvori-sticker" src="/characters/' + name + '/' + (index ? 'joy-2.png' : 'joy.png') + '" alt="joy">');
        }
    });
}

test('S01 shows migration names and disables only matching global workshop rules, retaining native metadata', async t => {
    const { importer, ctx, state } = host(t);
    const old = { ...sticker('Rain', 'joy-1.png'), vendor: 7 };
    const conflict = sticker('Other'), different = sticker('Other', 'mist.png', 'mist');
    const ordinary = { ...old, id: 'author', scriptName: 'Author' };
    ctx.extensionSettings.regex = [old, conflict, different, ordinary];
    const doc = stickerDoc('Rain', 'joy.png', false);
    const review = await importer.preview(doc);
    const row = review.items.find(item => item.scoped);
    assert.deepEqual(row.migrations, [old.scriptName]);
    assert.deepEqual(row.conflicts, [conflict.scriptName]);
    assert.equal(row.state, 'update');
    const keys = all(review);
    keys.delete(row.key);
    assert.deepEqual(await importer.apply(review, keys), { applied: 2, errors: [] });
    assert.deepEqual(ctx.extensionSettings.regex, [old, conflict, different, ordinary]);
    assert.equal(ctx.extensionSettings.character_allowed_regex, undefined);
    const confirmed = await importer.preview(doc);
    assert.deepEqual(await importer.apply(confirmed, [row.key]), { applied: 1, errors: [] });
    assert.deepEqual(state.settings.character_allowed_regex, ['Rain.png']);
    assert.deepEqual(state.settings.regex, [{ ...old, disabled: true }, { ...conflict, disabled: true }, different, ordinary]);
    assert.deepEqual(await applyAll(importer, doc), { applied: 0, errors: [] });
});

for (const reason of ['other embedded', 'preserved local', 'injected after write', 'live card changed',
    'permission changed', 'global changed']) {
    test('S01 does not grant card-wide access to unknown scripts or overwrite concurrent settings — ' + reason, async t => {
        const { importer, setCard, state, ctx, cards, events } = host(t);
        const foreign = script('foreign', 'Other script', '/other/g');
        if (reason === 'preserved local') setCard(cardPng({ extensions: { regex_scripts: [foreign] } }));
        const manual = reason === 'other embedded' || reason === 'preserved local';
        const doc = stickerDoc('Rain', 'joy.png', true, reason === 'other embedded' ? [foreign] : []);
        const plan = await importer.preview(doc);
        const row = plan.items.find(item => item.scoped);
        assert.equal(row.manual, manual);
        if (manual) { assert.equal(row.state, 'unchanged'); assert.ok(!row.conditional); }
        if (reason === 'injected after write') state.onUpload = () => cards.get('Rain.png').meta.data.extensions.regex_scripts.push(foreign);
        if (reason === 'live card changed') state.onSpriteRead = () => ctx.characters[0].data.extensions.regex_scripts.push(foreign);
        if (reason === 'permission changed') state.onUpload = () => { ctx.extensionSettings.character_allowed_regex = ['Other.png']; };
        if (reason === 'global changed') state.onUpload = () => { ctx.extensionSettings.regex[0].vendor = 9; };
        const result = await importer.apply(plan, all(plan));
        if (manual) {
            assert.deepEqual(result.errors, []);
            assert.ok(cards.get('Rain.png').meta.data.extensions.regex_scripts.some(rule => rule.id === foreign.id));
        } else assert.equal(result.errors.at(-1).code, reason === 'injected after write' ? 'scope-skipped' : 'stale');
        assert.equal(events.includes('save'), false);
        assert.deepEqual(ctx.extensionSettings.character_allowed_regex, reason === 'permission changed' ? ['Other.png'] : undefined);
    });
}

test('S01 requires every referenced image even when one image satisfies the folder requirement', async t => {
    const { importer, ctx, state } = host(t);
    const doc = parse({ files: [...files, { path: 'characters/Rain/mist.png', bytes: pixel }],
        regex: [sticker('Rain', 'joy-1.png'), sticker('Rain', 'mist.png', 'mist')], expressionConfig: { folderOverride: 'Rain' } });
    const plan = await importer.preview(doc);
    const keys = new Set(plan.items.filter(row => row.name !== 'Rain/mist.png').map(row => row.key));
    const scope = plan.items.find(row => row.scoped);
    assert.deepEqual([...importer.blockedItems(plan, keys)], [[scope.key, 'scope-skipped']]);
    const result = await importer.apply(plan, keys);
    assert.deepEqual(result.errors, [{ name: scope.name, code: 'scope-skipped' }]);
    assert.equal(ctx.extensionSettings.character_allowed_regex, undefined);
    assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Rain', path: 'Rain' }]);
});

test('S01 verifies a separate native sprite folder and the avatar independently, then rescans unchanged', async t => {
    const { importer, state, cards } = host(t);
    const folder = 'Quilvori Harbor 海', file = 'mist-1.png';
    const doc = parse({ files: [files[0], { path: 'characters/' + folder + '/' + file, bytes: pixel }],
        regex: [sticker(folder, file, 'mist')], expressionConfig: { folderOverride: folder, customLabels: ['mist'], fallbackExpression: 'mist' } });
    const plan = await importer.preview(doc);
    assert.equal(plan.items.filter(row => row.type === 'regex' && row.scoped).length, 1);
    assert.equal(importer.blockedItems(plan, all(plan)).size, 0);
    assert.deepEqual(await importer.apply(plan, all(plan)), { applied: plan.items.length, errors: [] });
    assert.deepEqual(state.settings.character_allowed_regex, ['Rain.png']);
    assert.deepEqual(state.settings.expressionOverrides, [{ name: 'Rain', path: folder }]);
    assert.equal(state.settings.expressions.fallback_expression, 'mist');
    const [rule] = cards.get('Rain.png').meta.data.extensions.regex_scripts;
    assert.deepEqual(companion.stickerParts(rule).paths, ['/characters/' + encodeURIComponent(folder) + '/' + file]);
    assert.ok((await importer.preview(doc)).items.every(row => row.state === 'unchanged'));
});

test('S01 uses only verified image paths for a newly assigned native suffix', async t => {
    const { importer, state, cards, writes } = host(t, 'Rain 1.png');
    state.saveAs = 'Rain 1';
    state.folders = new Map([['Rain 1', new Map()]]);
    const doc = stickerDoc('Rain', 'joy.png', true);
    const result = await applyAll(importer, doc);
    assert.deepEqual(result, { applied: 3, errors: [] });
    assert.deepEqual(writes.map(row => row.url), ['/api/characters/import', '/api/characters/edit', '/api/sprites/upload']);
    assert.equal(writes[1].data.has('avatar'), false);
    assert.equal(writes[1].data.get('avatar_url'), 'Rain 1.png');
    assert.equal(writes[2].data.get('name'), 'Rain 1');
    const [rule] = cards.get('Rain 1.png').meta.data.extensions.regex_scripts;
    assert.deepEqual(companion.stickerParts(rule).paths, ['/characters/Rain%201/joy.png']);
    assert.deepEqual(state.settings.character_allowed_regex, ['Rain 1.png']);
});
