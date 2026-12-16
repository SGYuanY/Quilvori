import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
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
function host(t) {
    const writes = [], events = [], worlds = new Map(), sprites = new Map();
    const cache = new Map(), cards = new Map(), listeners = new EventEmitter();
    const state = { current: 'Current', group: false, copyFailures: 0, worldNames: [], settings: {} };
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
        if (url === '/api/settings/get') return Response.json({ settings: JSON.stringify({ extension_settings: state.settings }) });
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
            return new Response(images.get(file));
        }
        if (url === '/api/characters/all') return Response.json([...cards.values()].map(item => item.meta));
        if (url === '/api/characters/get') return Response.json(cards.get(data.avatar_url).meta);
        if (url === '/api/characters/export') {
            assert.deepEqual(data, { avatar_url: 'Rain.png', format: 'png' });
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
            const bytes = new Uint8Array(await data.get('avatar').arrayBuffer());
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
        if (url === '/api/quick-replies/save') return new Response('OK');
        if (url === '/api/presets/save') {
            await state.onPresetSave?.(data);
            return Response.json({ name: data.name });
        }
        assert.fail('Unexpected request: ' + url);
    });
    return { importer, ctx, registry, live, writes, events, worlds, cache, api, QuickReply, sprites, cards, state, adapters, listeners,
        setCard(bytes, fields) { cards.set('Rain.png', { bytes, meta: metadata(bytes, fields) }); ctx.getCharacters(); },
        setBusy(value) { busy = value; }, reject(url) { reject = url; } };
}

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
