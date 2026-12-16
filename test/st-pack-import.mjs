import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createImporter } from '../extensions/quilvori-story/importer.js';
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
    const saved = [native(), native()];
    const live = { ...native(), preset_settings_openai: 'Current', temp_openai: 0.47 };
    const registry = { presets: saved, preset_names: { Current: 0, Other: 1 }, settings: live };
    const manager = { getSelectedPresetName: () => 'Current', getPresetList: () => registry };
    let card, busy = false, reject = '';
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
        saveSettingsDebounced: () => events.push('save'),
        getCharacters() { ctx.characters = [{ avatar: 'Rain.png', name: 'Rain' }]; events.push('characters'); },
        getWorldInfoNames: () => [...worlds.keys()], loadWorldInfo: name => worlds.get(name),
        updateWorldInfoList: () => events.push('world-list'),
        reloadWorldInfoEditor: name => events.push('world-editor:' + name),
        eventSource: { emit: event => events.push(event) },
        eventTypes: { WORLDINFO_UPDATED: 'world-updated', MAIN_API_CHANGED: 'regex-refresh' },
        chatCompletionSettings: live, getPresetManager: name => name === 'openai' && manager,
    };
    const adapters = {
        worldInfoCache: worlds, quickReply: { QuickReplySet, QuickReply },
        openai: {
            getChatCompletionPreset: settings => ({
                temperature: settings.temp_openai, prompts: settings.prompts, prompt_order: settings.prompt_order,
            }),
            promptManager: { render: dryRun => { assert.equal(dryRun, false); events.push('prompts'); } },
        },
    };
    globalThis.SillyTavern = { getContext: () => ctx };
    t.after(() => { delete globalThis.SillyTavern; });
    const importer = createImporter(() => SillyTavern.getContext(), () => busy, adapters);
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.headers.get('X-CSRF-Token'), 'synthetic');
        const multipart = options.body instanceof FormData;
        if (multipart || options.method === 'GET') assert.equal(options.headers.has('Content-Type'), false);
        else assert.equal(options.headers.get('Content-Type'), 'application/json');
        const data = options.body && (multipart ? options.body : JSON.parse(options.body));
        if (url.startsWith('/api/sprites/get?name=')) {
            assert.equal(options.method, 'GET');
            const folder = decodeURIComponent(url.split('=')[1]);
            return Response.json([...sprites.keys()].map(file => ({ label: 'joy', path: '/characters/' + folder + '/' + file + '?t=0' })));
        }
        if (url.startsWith('/characters/')) {
            const [folder, file] = url.split('/').slice(2).map(decodeURIComponent);
            assert.equal(url, '/characters/' + encodeURIComponent(folder) + '/' + encodeURIComponent(file));
            assert.ok(sprites.has(file));
            return new Response(sprites.get(file));
        }
        if (url === '/api/characters/export') {
            assert.deepEqual(data, { avatar_url: 'Rain.png', format: 'png' });
            return new Response(card);
        }
        writes.push({ url, data });
        if (reject === url) return new Response(null, { status: 403 });
        if (url === '/api/characters/import') {
            card = new Uint8Array(await data.get('avatar').arrayBuffer());
            return Response.json({ file_name: 'Rain' });
        }
        if (url === '/api/sprites/upload') {
            sprites.set(data.get('avatar').name, new Uint8Array(await data.get('avatar').arrayBuffer()));
            return Response.json({ ok: true });
        }
        if (url === '/api/worldinfo/edit') return Response.json({ ok: true });
        if (url === '/api/quick-replies/save') return new Response('OK');
        if (url === '/api/presets/save') return Response.json({ name: data.name });
        assert.fail('Unexpected request: ' + url);
    });
    return { importer, ctx, registry, live, writes, events, worlds, api, QuickReply, sprites,
        setCard(bytes) { card = bytes; ctx.getCharacters(); },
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
    assert.equal(ctx.extensionSettings.regex[0].id, 0);
    assert.equal(ctx.extensionSettings.regex[0].vendor, 8);
    assert.equal(ctx.extensionSettings.regex[0].findRegex, '/z/');
    assert.equal(ctx.extensionSettings.regex[1].findRegex, '/b/');
    assert.deepEqual(ctx.extensionSettings.regex[2], doc.regexScripts[2]);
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
    assert.equal(writes[1].data.get('preserved_name'), 'Rain.png');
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
