import './pack.js';
import { label } from './strings.js';

const pack = globalThis.TAStPack;
const fail = (code, message = '') => { throw Object.assign(new Error(message || code), { code }); };
const sameBytes = (a, b) => a?.length === b?.length && a.every((value, index) => b[index] === value);
const state = (before, after) => before == null ? 'create' : pack.sameValue(before, after) ? 'unchanged' : 'update';
const plain = value => JSON.parse(JSON.stringify(value));
const fold = value => value.normalize('NFC').toLowerCase();
const stem = file => file.slice(0, file.lastIndexOf('.'));
// Boolean values are machine data. Progress and error messages identify
// these settings by localized names, including when a dependency was skipped.
const itemName = row => ['enableExtension', 'filterAvailable'].includes(row.type) ? label(row.type) : row.name;

function errorInfo(error) {
    const code = ['busy', 'stale', 'unavailable', 'quick-unavailable', 'invalid-preset', 'duplicate',
        'save-failed', 'invalid-image', 'sprite-restored', 'restore-failed', 'sprite-changed', 'sprite-skipped', 'saved-as',
        'folder-skipped', 'binding-skipped', 'preset-changed', 'invalid-card', 'replacement-required',
        'scope-skipped', 'active-scripts', 'active-sprite'].includes(error.code)
        ? error.code : 'request-failed';
    const issue = { code, message: error.message === code ? '' : error.message };
    if (error.backup) issue.backup = error.backup;
    return issue;
}

// A case-only collision can refer to a different file on a Linux server and
// the same file on Windows. Never infer an update in this situation.
function exists(names, name) {
    const matches = names.filter(value => typeof value === 'string' && fold(value) === fold(name));
    if (matches.length > 1 || (matches.length && matches[0] !== name)) fail('duplicate');
    return matches.length === 1;
}

async function request(ctx, url, body, output = 'json', signal) {
    if (!ctx.getRequestHeaders) fail('unavailable');
    const multipart = body instanceof FormData;
    const headers = new Headers(ctx.getRequestHeaders({ omitContentType: multipart || body === undefined }));
    // Older hosts ignore omitContentType. The browser owns the multipart boundary.
    if (multipart || body === undefined) headers.delete('Content-Type');
    const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers, cache: 'no-store', redirect: 'error', signal,
        body: multipart ? body : JSON.stringify(body),
    });
    if (!response.ok) fail('request-failed', url + ' · HTTP ' + response.status);
    if (output === 'bytes') return new Uint8Array(await response.arrayBuffer());
    if (output === 'empty') return; // Quick Reply returns plain text "OK".
    const result = await response.json();
    if (!result || result.error || result.ok === false) fail('request-failed', url);
    return result;
}

function emit(ctx, type, ...args) {
    if (type && ctx.eventSource?.emit) return ctx.eventSource.emit(type, ...args);
}

function form(image, fields, filename) {
    const body = new FormData();
    if (image) body.append('avatar', new Blob([image.base64 ? pack.bytes(image) : image.bytes], { type: image.mime }), filename);
    for (const [key, value] of Object.entries(fields)) {
        if (value == null) continue;
        if (Array.isArray(value)) {
            for (const item of value) body.append(key + '[]', item);
        } else body.append(key, value);
    }
    return body;
}

// Normalize ST's materialized defaults on both sides *after* merging. A
// supplied empty field still differs from its previous nonempty value.
function authoredData(card) {
    const data = { ...card.data }, ext = { ...data.extensions };
    delete ext.fav;
    if (ext.world === '') delete ext.world;
    if (Number(ext.talkativeness) === 0.5) delete ext.talkativeness;
    if (pack.sameValue(ext.depth_prompt, { prompt: '', depth: 4, role: 'system' })) delete ext.depth_prompt;
    data.extensions = ext;
    for (const key of ['personality', 'scenario', 'first_mes', 'mes_example', 'creator_notes', 'creator',
        'character_version', 'system_prompt', 'post_history_instructions']) if (data[key] === '' || data[key] == null) delete data[key];
    if (data.character_version != null) data.character_version = String(data.character_version);
    for (const key of ['tags', 'alternate_greetings']) if (data[key]?.length === 0) delete data[key];
    return data;
}

// SillyTavern may re-encode a PNG. Avoid a canvas decode if the portrait
// chunks are identical, even if it stripped private metadata on export.
async function samePortrait(bytes, incoming) {
    if (sameBytes(bytes, incoming) || sameBytes(pack.portraitBytes(bytes), pack.portraitBytes(incoming))) return true;
    if (!globalThis.createImageBitmap || !globalThis.OffscreenCanvas) return false;
    async function pixels(raw) {
        const image = await createImageBitmap(new Blob([raw], { type: 'image/png' }));
        try {
            const { width, height } = image;
            if (!width || !height || width * height > 16777216) fail('invalid-image');
            const canvas = new OffscreenCanvas(width, height);
            const graphics = canvas.getContext('2d');
            graphics.drawImage(image, 0, 0);
            return graphics.getImageData(0, 0, width, height);
        } finally { image.close(); }
    }
    const a = await pixels(bytes), b = await pixels(incoming);
    return a.width === b.width && a.height === b.height && sameBytes(a.data, b.data);
}

// /characters/export and /characters/import both strip private fields. Use
// the native edit route for an existing avatar so no intermediate write can
// replace its current chat or favourite. Do not ask ST to import a linked
// world over the embedded book. The link itself is kept in extensions.
function editCharacter(character, avatar, old, card) {
    const data = card.data, extensions = { ...data.extensions, fav: old.fav };
    const depth = extensions.depth_prompt;
    return form(character, {
        avatar_url: avatar, chat: old.chat, fav: old.fav, create_date: old.create_date,
        json_data: JSON.stringify(card), extensions: JSON.stringify(extensions),
        ch_name: data.name, description: data.description, personality: data.personality,
        scenario: data.scenario, first_mes: data.first_mes, mes_example: data.mes_example,
        creator_notes: data.creator_notes, system_prompt: data.system_prompt,
        post_history_instructions: data.post_history_instructions, tags: data.tags,
        creator: data.creator, character_version: data.character_version, alternate_greetings: data.alternate_greetings,
        talkativeness: extensions.talkativeness, depth_prompt_prompt: depth?.prompt,
        depth_prompt_depth: depth?.depth, depth_prompt_role: depth?.role,
    }, avatar);
}

const favorite = row => row.fav ?? row.data?.extensions?.fav ?? false;

async function readCharacter(host, avatar, occupied) {
    if (!host.getCharacters || !Array.isArray(host.characters)) fail('unavailable');
    const list = await request(host, '/api/characters/all', {});
    for (const row of list) if (typeof row.avatar === 'string') occupied.add(fold(row.avatar));
    const local = host.characters.find(row => row.avatar === avatar);
    if (!exists(list.map(row => row.avatar), avatar)) {
        if (local) fail('stale');
        return null;
    }
    const bytes = await request(host, '/api/characters/export', { avatar_url: avatar, format: 'png' }, 'bytes');
    const current = await request(host, '/api/characters/get', { avatar_url: avatar });
    if (current.avatar !== avatar || typeof current.chat !== 'string') fail('unavailable');
    const card = pack.cardData(bytes);
    const name = card?.data?.name;
    const names = new Set([name, card?.name, current.name, current.data?.name, local?.name, local?.data?.name]
        .filter(value => typeof value === 'string'));
    if (typeof name !== 'string' || !name.trim() || (card.name != null && card.name !== name)) {
        fail('invalid-card', [avatar, ...names].join(' · '));
    }
    if (names.size !== 1 || current.name !== name || current.data?.name !== name) fail('stale', [avatar, ...names].join(' · '));
    if (local && (local.chat !== current.chat || favorite(local) !== favorite(current))) fail('stale');
    return { bytes, card, data: current.data, chat: current.chat, fav: favorite(current), create_date: current.create_date };
}

async function verifiedCard(ctx, avatar, candidate, old, error = 'refresh-failed') {
    const stored = await request(ctx, '/api/characters/get', { avatar_url: avatar });
    const row = ctx.characters.find(item => item.avatar === avatar);
    const scripts = row?.data?.extensions?.regex_scripts;
    if (!row || stored.avatar !== avatar || stored.name !== candidate.data.name || row.name !== stored.name ||
        !pack.sameValue(authoredData(stored), authoredData(candidate)) ||
        ((!row.shallow || scripts !== undefined) && !pack.sameValue(scripts, candidate.data.extensions?.regex_scripts)) ||
        (!row.shallow && row.data?.description !== candidate.data.description) ||
        (old && [row, stored].some(item => item.chat !== old.chat || favorite(item) !== old.fav))) fail(error);
    return stored;
}

function presetRegistry(ctx) {
    const manager = ctx.getPresetManager?.('openai');
    const { presets, preset_names: indices, settings } = manager?.getPresetList?.() ?? {};
    const live = ctx.chatCompletionSettings ?? settings;
    const current = manager?.getSelectedPresetName?.() || live?.preset_settings_openai || '';
    const names = Object.keys(indices ?? {});
    if (current && !names.includes(current)) names.push(current);
    return { current, names, indices, presets, live, manager };
}

function readPreset(ctx, openai, name) {
    const { current, names, indices, presets, live } = presetRegistry(ctx);
    if (!name || name === '__proto__') fail('invalid-preset');
    if (!exists(names, name)) {
        if (!indices || !presets) fail('unavailable');
        return null;
    }
    const saved = indices && Object.hasOwn(indices, name) ? presets[indices[name]] : null;
    if (name !== current) {
        if (!saved) fail('unavailable');
        return { active: false, data: structuredClone(saved) };
    }
    if (!live || !Array.isArray(live.prompts)) fail('invalid-preset');
    // ST 1.19 uses temp_openai etc. in memory and temperature etc. on disk.
    // Retain the saved preset's third-party fields alongside the native mapping.
    const mapped = openai?.getChatCompletionPreset?.(live) ?? live;
    return { active: true, saved: structuredClone(saved), live: plain(live), data: { ...structuredClone(saved), ...plain(mapped) } };
}

async function registerPreset(getContext, openai, name, data, before) {
    const ctx = getContext();
    const { indices, presets, live, manager, current } = presetRegistry(ctx);
    const active = before?.active && current === name && live && pack.sameValue(plain(live), before.live);
    if (indices && presets) {
        if (!Object.hasOwn(indices, name)) {
            indices[name] = presets.length;
            // updateList() selects the new preset and would change the user's model.
            manager.select?.append(new Option(name, String(indices[name])));
        }
        presets[indices[name]] = structuredClone(data);
    }
    if (before?.active && !active) fail('preset-changed');
    if (active) {
        live.prompts = structuredClone(data.prompts);
        live.prompt_order = structuredClone(data.prompt_order);
        await ctx.saveSettingsDebounced?.();
        await openai?.promptManager?.render(false);
    }
    const check = presetRegistry(getContext());
    if (!check.names.includes(name) || !pack.sameValue(check.presets?.[check.indices?.[name]], data) ||
        (check.manager?.findPreset && check.manager.findPreset(name) == null) ||
        (active && (check.current !== name || !pack.sameValue(check.live?.prompts, data.prompts)
            || !pack.sameValue(check.live?.prompt_order, data.prompt_order)))) fail('refresh-failed');
}

// ST 1.19's color picker emits RGB strings for the first set in the
// localized list. Compare equivalent spellings on copies, never discard
// a real color difference or alter the authored reply metadata.
function quickSnapshot(set) {
    const data = plain(set);
    const color = data.color;
    if (color === '' || color === 'transparent') data.color = 'rgba(0, 0, 0, 0)';
    else if (typeof color === 'string' && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color)) {
        const hex = color.length === 4 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1);
        data.color = 'rgb(' + hex.match(/../g).map(pair => parseInt(pair, 16)).join(', ') + ')';
    }
    return data;
}

// Rebuilding the entire ST drawer reselects the first set and the color
// widget can save it without a user edit. Refresh only affected controls.
function refreshQuickUi(api, set) {
    const ui = api.settingsUi;
    if (!ui?.currentSet?.options || !ui.prepareCharacterSetList || !ui.prepareGlobalSetList || !ui.prepareChatSetList) {
        return ui?.rerender?.();
    }
    if (set) {
        const options = [...ui.currentSet.options];
        if (!options.some(item => item.value === set.name)) {
            const option = new Option(set.name, set.name);
            option.dataset.noTranslate = '';
            const next = options.find(item => item.value.toLowerCase().localeCompare(set.name.toLowerCase()) > 0);
            ui.currentSet.add(option, next ?? null);
        }
        // QuickReplySet caches the rendered editor even if its rows changed.
        if (set.settingsDom) set.settingsDom = null;
        if (ui.currentSet.value === set.name) ui.onQrSetChange();
        ui.prepareGlobalSetList();
        ui.prepareChatSetList();
    } else if (ui.isEnabled) ui.isEnabled.checked = api.settings.isEnabled;
    ui.prepareCharacterSetList();
}

async function quickRegistry(ctx, adapters) {
    const settings = ctx.extensionSettings;
    if (settings?.disabledExtensions?.includes('quick-reply')) fail('quick-unavailable');
    const api = ctx.quickReplyApi ?? globalThis.quickReplyApi;
    if (api?.getSetByName && api.listSets) {
        // Only load the host's classes after the extension has initialized.
        // createSet() would save an empty set before the complete one.
        const { QuickReplySet, QuickReply } = adapters.quickReply ?? {
            ...await import('../../quick-reply/src/QuickReplySet.js'),
            ...await import('../../quick-reply/src/QuickReply.js'),
        };
        function hydrate(source) {
            const set = QuickReplySet.from(structuredClone(source));
            if (set.color === '') set.color = 'transparent';
            set.qrList = source.qrList.map(item => QuickReply.from(structuredClone(item)));
            return set;
        }
        return {
            read(source) {
                const { name } = source;
                if (!exists(api.listSets(), name)) return null;
                // Both sides go through ST's toJSON methods. They add defaults
                // and omit workshop-only fields such as atelierColor.
                return { stored: quickSnapshot(api.getSetByName(name)), incoming: quickSnapshot(hydrate(source)) };
            },
            reserve(source) {
                let set = api.getSetByName(source.name);
                if (!set) {
                    set = QuickReplySet.from({ version: 2, name: source.name });
                    QuickReplySet.list.push(set);
                }
                // Native context links resolve names in QuickReply.from().
                // Reserve every successfully saved set before binding links,
                // including forward references and cycles between sets.
                return async () => {
                    const incoming = hydrate(source);
                    for (const key of ['disableSend', 'placeBeforeInput', 'injectInput', 'color', 'onlyBorderColor', 'idIndex', 'qrList']) {
                        set[key] = incoming[key];
                    }
                    set.init();
                    set.rerender?.();
                    await refreshQuickUi(api, set);
                };
            },
        };
    }
    const legacy = settings?.quickReply;
    const list = Array.isArray(legacy) ? legacy : legacy?.presets;
    if (!Array.isArray(list) || !ctx.saveSettingsDebounced) fail('quick-unavailable');
    return {
        read(source) {
            const { name } = source;
            if (!exists(list.map(item => item.name), name)) return null;
            return { stored: structuredClone(list.find(item => item.name === name)), incoming: source };
        },
        reserve: source => async () => {
            const index = list.findIndex(item => item.name === source.name);
            if (index < 0) list.push(source);
            else list[index] = source;
            await ctx.saveSettingsDebounced();
        },
    };
}

async function readWorld(ctx, name, cache) {
    // Legacy name-only hosts have neither a cache nor a loader. Never use a
    // local list as fallback for an unsuccessful server request on ST.
    if (!cache && !ctx.loadWorldInfo && ctx.getWorldInfoNames) {
        if (exists(ctx.getWorldInfoNames(), name)) fail('unavailable');
        return null;
    }
    const list = await request(ctx, '/api/worldinfo/list', {});
    const present = exists(list.map(item => item.file_id), name);
    const data = present ? await request(ctx, '/api/worldinfo/get', { name }) : null;
    if (present && !data?.entries) fail('unavailable');
    const local = cache ? cache.get(name) : present && ctx.loadWorldInfo ? await ctx.loadWorldInfo(name) : undefined;
    if (local != null && !pack.sameValue(local, data)) fail('stale');
    return data;
}

async function verifyImage(filename, image, prepared) {
    let timer;
    try {
        const bytes = prepared ?? pack.bytes(image);
        await pack.verifyImage(filename, bytes);
        if (!globalThis.createImageBitmap) return;
        const blob = new Blob([bytes], { type: image.mime });
        const decode = createImageBitmap(blob, { resizeWidth: 1, resizeHeight: 1, resizeQuality: 'low' })
            .then(bitmap => {
                try { if (!bitmap.width || !bitmap.height) fail('invalid-image'); }
                finally { bitmap.close(); }
            });
        await Promise.race([decode, new Promise((_, reject) => { timer = setTimeout(reject, 10000); })]);
    } catch { fail('invalid-image'); }
    finally { clearTimeout(timer); }
}

async function readSprite(ctx, image, folders) {
    const folder = image.character;
    if (!folders.has(folder)) folders.set(folder, request(ctx, '/api/sprites/get?name=' + encodeURIComponent(folder)));
    const list = await folders.get(folder);
    const prefix = '/characters/' + folder + '/';
    const files = list.map(row => {
        if (!row.path?.startsWith(prefix)) fail('unavailable');
        const filename = row.path.slice(prefix.length).split('?')[0];
        if (!filename || /[/\\]/.test(filename) || !/^.+\.[^.]+$/.test(filename)) fail('unavailable');
        return filename;
    });
    if (!exists(files.map(stem), stem(image.name))) return null;
    const filename = files.find(file => stem(file) === stem(image.name));
    // Construct our own same-origin URL. Never forward CSRF headers to a
    // server-supplied URL or an arbitrary path in an imported document.
    const url = '/characters/' + encodeURIComponent(folder) + '/' + encodeURIComponent(filename);
    return { filename, bytes: await request(ctx, url, undefined, 'bytes') };
}

const sameSprite = (a, b) => a === b || !!(a && b && a.filename === b.filename && sameBytes(a.bytes, b.bytes));

// The native endpoint deletes the other extension before copying a new sprite.
// A partial import or a later failed card edit would strand a live image URL.
function checkSpritePath(host, target, image, old) {
    if (!old || old.filename === image.name) return;
    const path = '/characters/' + encodeURIComponent(image.character) + '/' + encodeURIComponent(old.filename);
    const granted = host.extensionSettings?.character_allowed_regex ?? [];
    const uses = data => data?.extensions?.regex_scripts?.some(rule => pack.stickerParts(rule)?.paths.includes(path));
    if (granted.includes(target.avatar) && uses(target.saved?.data)) fail('active-sprite');
    for (const card of host.characters ?? []) {
        if (!granted.includes(card.avatar)) continue;
        if (uses(card.data) || (card.shallow && fold(stem(card.avatar)) === fold(image.character))) fail('active-sprite');
    }
}

async function writeSprite(host, image, old, ready) {
    const spriteName = stem(image.name);
    const fields = { name: image.character, spriteName, label: spriteName.split(/[-.]/)[0] || spriteName };
    const upload = (file, filename) => request(ready(), '/api/sprites/upload', form(file, fields, filename));
    try { await upload(image, image.name); }
    catch (error) {
        if (!old || error.code === 'busy') throw error;
        // ST deletes the original before copying the new file. A failed
        // response can also mean the write succeeded or another tab won.
        // Only restore into an observed vacancy, then verify the exact bytes.
        let code = 'restore-failed';
        try {
            const current = await readSprite(host, image, new Map());
            if (current) {
                code = sameSprite(current, old) ? 'request-failed' : 'sprite-changed';
            } else {
                await upload(old, old.filename);
                if (sameSprite(await readSprite(host, image, new Map()), old)) code = 'sprite-restored';
            }
        } catch { /* The original is still available for manual recovery. */ }
        if (code === 'sprite-changed' || code === 'restore-failed') error.backup = old;
        error.code = code;
        throw error;
    }
}

// QuickReplySettings.from() replaces nested records with classes and links to
// live sets. Snapshot just these settings through their native JSON contract.
function settingsSnapshot(ctx, adapters, patch, scope) {
    const settings = ctx.extensionSettings;
    if (!settings || !(adapters.saveSettings || ctx.saveSettings || ctx.saveSettingsDebounced)) fail('unavailable');
    const snapshot = {};
    if (patch.regex || scope) {
        snapshot.regex = settings.regex ?? [];
        if (Array.isArray(settings.regex_presets)) snapshot.regex_presets = settings.regex_presets;
    }
    if (scope) snapshot.character_allowed_regex = settings.character_allowed_regex ?? [];
    if (patch.expressionConfig) {
        snapshot.expressions = settings.expressions;
        if (patch.expressionConfig.folderOverride) snapshot.expressionOverrides = settings.expressionOverrides;
    }
    if (patch.quickReplyBindings) {
        snapshot.quickReplyV2 = settings.quickReplyV2;
        if (!settings.quickReplyV2?.config) snapshot.quickReply = settings.quickReply;
    }
    return plain(snapshot);
}

// The native expression picker sorts custom labels in place. Accept only a
// permutation, never a missing/extra label or changes to unrelated options.
function sameSetting(key, a, b) {
    if (a === undefined || b === undefined) return a === b;
    const normalize = value => key === 'expressions' && Array.isArray(value?.custom)
        ? { ...value, custom: [...value.custom].sort() } : value;
    return pack.sameValue(normalize(plain(a)), normalize(b));
}

// Preserve the live settings instance, global/chat lists and event handlers.
// settings.save() would rewrite chat metadata and enqueue a second settings save.
async function refreshBindings(ctx, adapters, avatar, next) {
    const api = ctx.quickReplyApi ?? globalThis.quickReplyApi;
    const live = api?.settings;
    if (!live) return;
    const list = next.characterConfigs?.[avatar]?.setList;
    const active = ctx.groupId == null && ctx.characters?.[ctx.characterId]?.avatar === avatar;
    let config;
    if (list) {
        const { QuickReplyConfig } = adapters.quickReply ?? await import('../../quick-reply/src/QuickReplyConfig.js');
        const expected = list.map(({ set, isVisible = true }) => ({ set, isVisible }));
        config = QuickReplyConfig.from({ setList: structuredClone(expected) });
        if (!pack.sameValue(plain(config).setList, expected)) fail('refresh-failed');
        config.scope = 'character';
        live.characterConfigs[avatar] = config;
        if (active) live.charConfig = config;
    }
    if (next.isEnabled !== undefined) live.isEnabled = next.isEnabled;
    await refreshQuickUi(api);
    await live.onSave?.();
    if ((next.isEnabled !== undefined && live.isEnabled !== next.isEnabled) ||
        (config && (live.characterConfigs[avatar] !== config || (active && live.charConfig !== config) ||
            config.setList.length !== list.length || list.some(({ set, isVisible = true }, i) =>
                config.setList[i].set !== api.getSetByName(set) || config.setList[i].isVisible !== isVisible)))) fail('refresh-failed');
}

// getExpressionsList() reads custom labels directly. Keep the host's native
// controls in sync without dispatching input events, executing chat automations
// or changing the classification API. ST clears its private sprite cache when
// the user reopens a chat.
function refreshExpressions(ctx, avatar, changed) {
    if (!globalThis.document) return;
    const { expressions } = ctx.extensionSettings;
    const custom = document.getElementById('expression_custom');
    const fallback = document.getElementById('expression_fallback');
    const filter = document.getElementById('expressions_filter_available');
    function add(select, name) {
        if (!select || [...select.options].some(option => option.value === name)) return;
        const option = new Option(name, name);
        option.dataset.noTranslate = '';
        select.add(option);
    }
    for (const item of changed) {
        if (item.type === 'customLabel') {
            if (custom?.options.length === 1 && custom.options[0].disabled) custom.options[0].remove();
            add(custom, item.name);
            add(fallback, item.name);
        }
        if (item.type === 'filterAvailable' && filter) filter.checked = expressions.filterAvailable;
        if (item.type === 'fallbackExpression' && fallback) fallback.value = expressions.fallback_expression;
        if (item.type === 'folderOverride' && ctx.groupId == null && ctx.characters?.[ctx.characterId]?.avatar === avatar) {
            const input = document.getElementById('expression_override');
            if (input) input.value = item.name;
        }
    }
}

// saveSettings() POSTs the complete native payload to /api/settings/save but
// catches HTTP failures internally. Neither a resolved promise nor an event
// proves that the server actually persisted the selected changes.
async function persistSettings(ctx, adapters, next, fields, progress) {
    const settings = ctx.extensionSettings;
    const previous = new Map(fields.map(key => [key, settings[key]]));
    const save = adapters.saveSettings ?? ctx.saveSettings;
    const event = ctx.eventTypes?.SETTINGS_UPDATED;
    const bus = ctx.eventSource;
    let timer, listener;
    const controller = new AbortController();
    try {
        if (!ctx.getRequestHeaders || (!save && (!event || !bus?.on || !bus.removeListener))) fail('save-failed');
        for (const key of fields) settings[key] = structuredClone(next[key]);
        progress();
        const persist = async () => {
            if (save) await save.call(ctx);
            else await new Promise(resolve => {
                listener = resolve;
                bus.on(event, listener);
                ctx.saveSettingsDebounced();
            });
            const { settings: raw } = await request(ctx, '/api/settings/get', {}, 'json', controller.signal);
            const stored = (typeof raw === 'string' ? JSON.parse(raw) : raw)?.extension_settings;
            if (!fields.every(key => sameSetting(key, stored?.[key], next[key]) && sameSetting(key, settings[key], next[key]))) {
                fail('save-failed');
            }
        };
        await Promise.race([persist(), new Promise((_, reject) => { timer = setTimeout(reject, adapters.saveTimeout ?? 10000); })]);
    } catch {
        // A concurrent editor owns any changes made while saving. Roll back
        // only our own unchanged values so a fresh preview can retry the save.
        for (const [key, value] of previous) {
            if (sameSetting(key, settings[key], next[key])) {
                if (value === undefined) delete settings[key];
                else settings[key] = value;
            }
        }
        fail('save-failed');
    } finally {
        clearTimeout(timer);
        controller.abort();
        if (listener) bus.removeListener(event, listener);
    }
}

function spriteFolder(target, folder) {
    return target.avatar && stem(target.avatar) !== target.original && fold(folder) === fold(target.original)
        ? stem(target.avatar) : folder;
}

function stickerScript(script) {
    return typeof script?.id === 'string' && script.id.startsWith('quilvori-sticker-')
        && script.markdownOnly && !script.promptOnly && script.substituteRegex === 0 && pack.sameValue(script.placement, [2])
        && script.findRegex.startsWith('/(\\[)(?:表情|sticker):') && script.findRegex.endsWith('\\]/gi');
}

function remapStickers(scripts, target) {
    // Match only complete workshop image tags referencing reviewed files.
    const files = new Map();
    for (const { image } of target.images) {
        const folder = spriteFolder(target, image.character);
        const path = name => '/characters/' + encodeURIComponent(name) + '/' + encodeURIComponent(image.name);
        if (folder !== image.character) files.set(path(image.character), path(folder));
    }
    const tag = /<img class="quilvori-sticker" src="(\/characters\/[^"/]+\/[^"/]+)" alt="[^"<>]*">/g;
    return scripts.map(script => !stickerScript(script) ? script : { ...script,
        replaceString: script.replaceString.replace(tag, (match, path) => files.has(path)
            ? match.replace(path, () => files.get(path)) : match),
    });
}

// A suffix is known only after creation. Re-read the newly allocated card
// before a metadata-only edit and change only paths in the verified rules.
async function followStickerSuffix(ready, target, avatar, saved) {
    const scripts = remapStickers(target.scope.scripts, { ...target, avatar });
    if (pack.sameValue(scripts, target.scope.scripts)) return;
    const current = await readCharacter(ready(), avatar, new Set());
    if (!current || current.chat !== saved.chat || current.fav !== favorite(saved) || current.create_date !== saved.create_date ||
        !pack.sameValue(current.data, saved.data) || !pack.sameValue(authoredData(current.card), authoredData(saved))) fail('stale');
    const updated = pack.mergeCard(current.card, { data: { extensions: { regex_scripts: scripts } } });
    const scope = { ...target.scope, scripts };
    pack.checkStickerScope(scope, updated);
    if (scope.manual !== target.scope.manual) fail('stale');
    await request(ready(), '/api/characters/edit', editCharacter(null, avatar, current, updated), 'empty');
    await ready().getCharacters();
    await verifiedCard(ready(), avatar, updated, current);
    target.candidate = updated;
    target.scope = scope;
}

function settingsPatch(source, target) {
    const patch = {};
    if (source.regexScripts?.length) patch.regex = source.regexScripts;
    if (source.expressionConfig) {
        patch.expressionConfig = { ...source.expressionConfig };
        const folder = patch.expressionConfig.folderOverride;
        if (folder) patch.expressionConfig.folderOverride = spriteFolder(target, folder);
    }
    if (source.quickReplyBindings) patch.quickReplyBindings = source.quickReplyBindings;
    if (target.avatar && (patch.expressionConfig || patch.quickReplyBindings || target.scope)) patch.avatar = target.avatar;
    if (target.avatar && patch.regex && stem(target.avatar) !== target.original) {
        patch.regex = remapStickers(patch.regex, target);
    }
    return patch;
}

function reviewSettings(ctx, adapters, source, target, items) {
    const patch = settingsPatch(source, target);
    const { scope } = target;
    const rows = pack.settings({}, patch, undefined, scope).items.map(({ key, kind, name, identifier }) =>
        ({ key: kind + '-' + key, type: kind, name, identifier, setting: key }));
    if (!rows.length) return;
    items.push(...rows);
    try {
        const before = settingsSnapshot(ctx, adapters, patch, scope);
        const review = pack.settings({ extension_settings: before }, patch, undefined, scope);
        for (const [i, row] of rows.entries()) {
            const { state, scoped, manual, migrations, conflicts } = review.items[i];
            row.state = state;
            if (scoped) Object.assign(row, { scoped, manual, migrations, conflicts });
            if (target.character?.state === 'create' && row.state === 'unchanged' &&
                (['folderOverride', 'quickReplySet'].includes(row.type) ||
                    (row.type === 'regex' && (scoped ? !manual : stickerScript(patch.regex[i]))))) {
                row.conditional = true;
            }
        }
        return { rows, before, source, target };
    } catch (error) {
        const { code, message } = errorInfo(error);
        for (const row of rows) Object.assign(row, { error: code, message });
    }
}

// Each group requires one available member. Use the same groups to guide
// checkbox selection and to verify the actual files after ST saves them.
function dependencies(target, settings, items, source) {
    const needs = target.needs = new Map();
    const { character, images, replies, scope } = target;
    const { rows = [] } = settings ?? {};
    const paths = new Map(), labels = new Map();
    const folder = rows.find(row => row.type === 'folderOverride');
    const custom = new Map(rows.filter(row => row.type === 'customLabel').map(row => [fold(row.name), row]));
    const bindings = rows.filter(row => row.type === 'quickReplySet');
    for (const { row, image } of images) {
        paths.set('/characters/' + encodeURIComponent(image.character) + '/' + encodeURIComponent(image.name), row);
        try {
            const label = fold(pack.expressionLabel(image.name));
            if (!labels.has(label)) labels.set(label, []);
            labels.get(label).push({ row, image });
        } catch { /* Legacy filenames can be valid sprites without a registrable label. */ }
    }
    if (target.activePaths?.length) {
        needs.set(character, target.activePaths.map(path => [paths.get(path)]));
    }
    for (const row of rows) {
        const groups = [];
        if (row.scoped) {
            groups.push([character]);
            for (const script of scope.scripts) {
                for (const path of pack.stickerParts(script).paths) groups.push([paths.get(path)]);
            }
        } else if (row.type === 'regex' && images.length) {
            const script = source.regexScripts[Number(row.setting.slice(1))];
            if (stickerScript(script)) {
                for (const [, url] of script.replaceString.matchAll(/<img class="quilvori-sticker" src="(\/characters\/[^/"]+\/[^/"]+)"/g)) {
                    groups.push([paths.get(url)]);
                }
            }
        } else if (row.type === 'folderOverride') {
            groups.push([character], images.filter(({ image }) => image.character === row.name).map(item => item.row));
        } else if (row.type === 'fallbackExpression' || row.type === 'customLabel') {
            const key = fold(row.name), matches = labels.get(key);
            if (matches) groups.push(matches.filter(({ image }) => row.type !== 'fallbackExpression' ||
                !folder || image.character === folder.name).map(item => item.row));
            if (row.type === 'fallbackExpression') {
                if (custom.has(key)) groups.push([custom.get(key)]);
                if (folder) groups.push([folder]);
            }
        } else if (row.type === 'filterAvailable' && images.length) groups.push(images.map(item => item.row));
        else if (row.type === 'quickReplySet') groups.push([character], [replies.get(row.name)?.row]);
        else if (row.type === 'enableExtension') groups.push(bindings);
        if (groups.length) needs.set(row, groups);
    }

    // A filename collision or unreadable card must not redirect any of its
    // resources. Independent presets, books and ordinary scripts stay usable.
    if (character?.replaceCard || character?.error) {
        const books = [target.original, ...[target.candidate, target.incoming, target.saved?.card].flatMap(card =>
            [card?.data?.extensions?.world, card?.data?.character_book?.name])];
        for (const row of items) {
            if (row.type === 'expression' || (row.type === 'world' && books.includes(row.name)) ||
                (row.type === 'quick' && source.quickReplyBindings?.sets.includes(row.name)) ||
                (row.setting && (row.type !== 'regex' || row.setting === 'scope' || stickerScript(source.regexScripts?.[Number(row.setting.slice(1))])))) {
                row.requiresReplacement = true;
                needs.set(row, [[character], ...(needs.get(row) ?? [])]);
            }
        }
    }
}

function dependencyIssue(row, target) {
    if (row.type === 'folderOverride') return 'folder-skipped';
    if (row.type === 'quickReplySet' || row.type === 'enableExtension') return 'binding-skipped';
    if (row.type === 'fallbackExpression' && target.needs.get(row)?.some(([dep]) => dep?.type === 'folderOverride')) {
        return 'fallback-skipped';
    }
    if (row.scoped || row.type === 'character') return 'scope-skipped';
    return 'resource-skipped';
}

// Verify each shared dependency once, stopping at the first usable variant.
// In particular an upload response alone is not evidence of a saved sprite.
async function eligibleSettings(ctx, adapters, job, chosen, result) {
    const { target } = job;
    const selected = new Set(chosen), cache = new Map(), checked = new Map();
    const sprites = new Map(target.images.map(item => [item.row, item.image]));
    const renamed = target.avatar && stem(target.avatar) !== target.original;
    async function verify(row) {
        if (!row || row.error) return false;
        const unchanged = row.state === 'unchanged' && !(renamed && row.conditional);
        if (row.setting) {
            if (!unchanged && !selected.has(row)) return false;
            for (const group of target.needs.get(row) ?? []) {
                let found = false;
                for (const member of group) if (await usable(member)) { found = true; break; }
                if (!found) return false;
            }
            return true;
        }
        if (!unchanged && !['packApplied', 'unchanged'].includes(row.outcome)) return false;
        if (row.type === 'character') {
            await verifiedCard(ctx, target.avatar, target.candidate, target.saved);
            return true;
        }
        if (row.type === 'quick') {
            if (!(ctx.quickReplyApi ?? globalThis.quickReplyApi)?.getSetByName) return false;
            const current = (await quickRegistry(ctx, adapters)).read(target.replies.get(row.name).set);
            return current && pack.sameValue(current.stored, current.incoming);
        }
        const image = sprites.get(row);
        const character = spriteFolder(target, image.character);
        const stored = await readSprite(ctx, { ...image, character }, cache);
        return stored?.filename === image.name && sameBytes(stored.bytes, pack.bytes(image));
    }
    function usable(row) {
        if (!checked.has(row)) checked.set(row, verify(row).catch(() => false));
        return checked.get(row);
    }
    // Bindings are reported before their shared enable switch.
    for (const row of [...chosen].sort((a, b) => Number(a.type === 'enableExtension') - Number(b.type === 'enableExtension'))) {
        if (!await usable(row)) {
            selected.delete(row);
            row.outcome = 'packSkipped';
            result.errors.push({ name: itemName(row), code: dependencyIssue(row, target) });
        } else if (row.type === 'folderOverride') row.name = spriteFolder(target, row.name);
    }
    return selected;
}

async function applySettings({ job, indices }, ready, adapters, result, onProgress) {
    const { source, target, before } = job;
    const chosen = indices.map(i => job.rows[i]);
    try {
        const selected = await eligibleSettings(ready(), adapters, job, chosen, result);
        if (!selected.size) return;
        // The image and reply checks may have awaited multiple requests.
        // Recheck card-wide consent against both the server and the live card.
        if ([...selected].some(row => row.scoped && !row.manual)) {
            await verifiedCard(ready(), target.avatar, target.candidate, target.saved, 'stale');
        }
        const ctx = ready();
        const patch = settingsPatch(source, target);
        const current = settingsSnapshot(ctx, adapters, patch, target.scope);
        const keys = new Set([...Object.keys(before), ...Object.keys(current)]);
        for (const key of keys) if (!sameSetting(key, current[key], before[key])) fail('stale');
        const selection = new Set([...selected].map(row => row.setting));
        const { data, items } = pack.settings({ extension_settings: current }, patch, selection, target.scope);
        const next = data.extension_settings;
        const fields = Object.keys(next).filter(key => next[key] !== current[key]);
        const changes = new Map(items.map(item => [item.key, item]));
        for (const row of selected) {
            const item = changes.get(row.setting);
            if (row.scoped) {
                if (item.manual !== row.manual || !pack.sameValue(item.conflicts, row.conflicts) ||
                    !pack.sameValue(item.migrations, row.migrations)) fail('stale');
            } else if (item.identifier !== row.identifier && item.state === 'update') fail('stale');
            row.identifier = item.identifier;
            if (item.state === 'unchanged') row.outcome = 'unchanged';
        }
        const changed = [...selected].filter(row => !row.outcome);
        if (!changed.length) return;
        await persistSettings(ctx, adapters, next, fields, () => onProgress?.({
            applied: result.applied, pending: changed.length, name: changed.map(itemName).join(', '),
        }));
        result.applied += changed.length;
        for (const row of changed) row.outcome = 'packApplied';
        async function refresh(types, update) {
            const affected = changed.filter(row => types.includes(row.type));
            if (!affected.length) return;
            try { await update(); }
            catch {
                for (const row of affected) row.outcome = 'refresh-failed';
                result.errors.push({ name: affected.map(itemName).join(', '), code: 'refresh-failed' });
            }
        }
        await refresh(['customLabel', 'folderOverride', 'fallbackExpression', 'filterAvailable'],
            () => refreshExpressions(ctx, target.avatar, changed));
        await refresh(['enableExtension', 'quickReplySet'], () => refreshBindings(ready(), adapters, target.avatar, next.quickReplyV2));
        await refresh(['regex'], async () => {
            const events = ctx.eventTypes ?? {};
            if (events.REGEX_SCRIPTS_UPDATED) await emit(ctx, events.REGEX_SCRIPTS_UPDATED);
            else if (events.MAIN_API_CHANGED && ctx.mainApi) await emit(ctx, events.MAIN_API_CHANGED, { apiId: ctx.mainApi });
            else await emit(ctx, events.SETTINGS_UPDATED);
        });
    } catch (error) {
        const issue = errorInfo(error);
        if (issue.code === 'busy') issue.code = 'busy-skipped';
        const failed = chosen.filter(row => !row.outcome);
        for (const row of failed) row.outcome = 'packSkipped';
        result.errors.push({ name: failed.map(itemName).join(', '), ...issue });
    }
}

export function createImporter(getContext, isBusy, adapters = {}) {
    const pending = new WeakMap();
    let applying = false;
    function ready() {
        const ctx = getContext();
        if (adapters.isGenerating?.() || isBusy() || ctx.isChatSaving === true || ctx.isGenerating === true ||
            (typeof ctx.isGenerating === 'function' && ctx.isGenerating())) fail('busy');
        return ctx;
    }
    function targets() {
        const { names, current } = presetRegistry(getContext());
        return { names, current };
    }

    // The panel passes only TAStPack.parse() results. Keep a private copy:
    // changing the visible rows or the input after review cannot change writes.
    async function preview(input, { mode = 'inject', target = targets().current } = {}) {
        const ctx = ready();
        const source = structuredClone(input);
        const items = [], jobs = [], folders = new Map();
        async function add(type, names, { read, diff, write, check, folder, equal = pack.sameValue, warning }) {
            const rows = names.map((name, index) => ({ type, name, key: type + '-' + (items.length + index) }));
            items.push(...rows);
            try {
                const before = await read(ctx, folders);
                const states = await diff(before);
                for (const [index, row] of rows.entries()) {
                    if (typeof states[index] === 'string') row.state = states[index];
                    else Object.assign(row, states[index]);
                    if (warning) row.warning = warning;
                }
                jobs.push({ rows, before, read, write, equal, check, folder });
            } catch (error) {
                const { code, message } = errorInfo(error);
                for (const row of rows) Object.assign(row, { error: code, message });
            }
            return rows[0];
        }

        const character = source.character;
        const resources = { original: character?.stem, images: [], replies: new Map() };
        const upload = character && { mime: character.mime, bytes: pack.bytes(character) };
        if (upload && source.expressions?.length) {
            const prepared = pack.scopeStickers(upload.bytes, source.regexScripts, source.expressions);
            source.regexScripts = prepared.regex;
            resources.scope = prepared.scope;
            upload.bytes = prepared.bytes;
        }
        const extended = !!(source.expressionConfig || source.quickReplyBindings || resources.scope || source.regexScripts?.some(stickerScript));
        if (character) {
            const avatar = character.stem + '.png';
            const occupied = new Set();
            const authorized = resources.isAuthorized = host => host.extensionSettings?.character_allowed_regex?.includes(avatar) === true;
            resources.avatar = avatar;
            resources.incoming = pack.cardData(upload.bytes);
            resources.character = await add('character', [character.name], {
                folder: character.stem,
                read: host => readCharacter(host, avatar, occupied),
                async diff(old) {
                    await verifyImage(avatar, character, upload.bytes);
                    const incoming = resources.incoming;
                    resources.saved = old;
                    if (incoming?.data?.name !== character.stem || character.name !== character.stem ||
                        (incoming.name != null && incoming.name !== character.stem)) fail('invalid-card');
                    const candidate = old ? pack.mergeCard(old.card, incoming) : incoming;
                    pack.checkStickerScope(resources.scope, candidate);
                    resources.candidate = candidate;
                    resources.authorized = authorized(ctx);
                    if (resources.authorized) {
                        const paths = pack.activeStickerPaths(old && { data: old.data }, candidate, resources.scope);
                        // Never upload to an ambiguous folder in order to replace another identity.
                        if (paths.length && old?.card.data.name !== incoming.data.name) fail('active-scripts');
                        resources.activePaths = paths;
                    }
                    if (!old) return ['create'];
                    const oldName = old.card.data.name;
                    if (oldName !== incoming.data.name) return [{ state: 'update', replaceCard: true, oldName, avatar }];
                    const same = pack.sameValue(authoredData(old.card), authoredData(candidate)) &&
                        await samePortrait(old.bytes, upload.bytes);
                    return [same ? 'unchanged' : 'update'];
                },
                equal: (a, b) => a === b || !!(a && b && a.chat === b.chat && a.fav === b.fav
                    && a.create_date === b.create_date && pack.sameValue(a.data, b.data) && sameBytes(a.bytes, b.bytes)),
                async write(host, old) {
                    if (authorized(host) !== resources.authorized) fail('stale');
                    let actual = avatar;
                    if (old) {
                        await request(host, '/api/characters/edit', editCharacter(upload, avatar, old, resources.candidate), 'empty');
                    } else {
                        const body = form(upload, { file_type: 'png' }, avatar);
                        const reply = await request(host, '/api/characters/import', body);
                        if (typeof reply.file_name !== 'string' || !reply.file_name) fail('request-failed', '/api/characters/import');
                        if (reply.file_name !== character.stem) {
                            actual = reply.file_name + '.png';
                            // ST 1.19 uses Rain1, some hosts use Rain 1. Follow
                            // only a newly allocated suffix, never another card.
                            const suffix = reply.file_name.slice(character.stem.length);
                            if (!extended || !reply.file_name.startsWith(character.stem) || !/^ ?[1-9]\d*$/.test(suffix)
                                || occupied.has(fold(actual))) {
                                return async () => {
                                    try { await host.getCharacters(); }
                                    finally { fail('saved-as', actual); }
                                };
                            }
                        }
                    }
                    return async () => {
                        await host.getCharacters();
                        const ctx = getContext();
                        if (actual !== avatar) pack.settings({}, { avatar: actual });
                        const stored = await verifiedCard(ctx, actual, resources.candidate, old);
                        if (actual !== avatar && resources.scope) await followStickerSuffix(ready, resources, actual, stored);
                        resources.avatar = actual;
                        resources.saved = stored;
                        if (actual !== avatar) resources.character.name = actual;
                    };
                },
            });
        }
        for (const image of source.expressions ?? []) {
            const folder = () => spriteFolder(resources, image.character);
            const resolved = () => ({ ...image, character: folder() });
            const row = await add('expression', [image.character + '/' + image.name], {
                folder: image.character,
                read: (host, cache) => readSprite(host, resolved(), cache),
                async diff(old) {
                    await verifyImage(image.name, image);
                    checkSpritePath(ctx, resources, resolved(), old);
                    return [!old ? 'create' : old.filename === image.name && sameBytes(old.bytes, pack.bytes(image)) ? 'unchanged' : 'update'];
                },
                // There is no preview approval to replace an existing image
                // in a different directory chosen by the server.
                equal: (before, current) => folder() === image.character ? sameSprite(before, current) : current === null,
                write(host, old) {
                    if (resources.isAuthorized && resources.isAuthorized(host) !== resources.authorized) fail('stale');
                    checkSpritePath(host, resources, resolved(), old);
                    row.name = folder() + '/' + image.name;
                    return writeSprite(host, resolved(), old, ready);
                },
            });
            if (extended && resources.character?.state === 'create' && row.state === 'unchanged' &&
                fold(image.character) === fold(resources.original)) row.conditional = true;
            resources.images.push({ row, image });
        }
        for (const { name, data } of source.worldBooks ?? []) {
            const cache = adapters.worldInfoCache;
            await add('world', [name], {
                read: host => readWorld(host, name, cache),
                diff: old => [state(old, data)],
                async write(host, old) {
                    await request(host, '/api/worldinfo/edit', { name, data });
                    return async () => {
                        if (cache?.has(name) && !pack.sameValue(cache.get(name), old)) fail('refresh-failed');
                        cache?.set(name, structuredClone(data));
                        await host.updateWorldInfoList?.();
                        await emit(host, host.eventTypes?.WORLDINFO_UPDATED, name, structuredClone(data));
                        await host.reloadWorldInfoEditor?.(name);
                        const ctx = getContext();
                        if ((ctx.getWorldInfoNames && !exists(ctx.getWorldInfoNames(), name))
                            || !pack.sameValue(await readWorld(ctx, name, cache), data)) fail('refresh-failed');
                    };
                },
            });
        }
        const settings = reviewSettings(ctx, adapters, source, resources, items);
        for (const set of source.quickReplySets ?? []) {
            // Only the private copy of a newly bound set needs a native color.
            // Old unbound v1 files keep their exact upload payload.
            if (set.color === '' && source.quickReplyBindings?.sets.includes(set.name)) set.color = 'transparent';
            const row = await add('quick', [set.name], {
                warning: ctx.extensionSettings?.quickReplyV2?.isEnabled === false &&
                    !(source.quickReplyBindings?.enableExtension && source.quickReplyBindings.sets.includes(set.name))
                    ? 'quick-unavailable' : undefined,
                read: async host => (await quickRegistry(host, adapters)).read(set),
                diff: old => [state(old?.stored, old?.incoming)],
                equal: (a, b) => pack.sameValue(a?.stored, b?.stored),
                async write(host) {
                    await request(host, '/api/quick-replies/save', set, 'empty');
                    return async () => {
                        const activate = (await quickRegistry(host, adapters)).reserve(set);
                        return async () => {
                            await activate();
                            const fresh = await quickRegistry(getContext(), adapters);
                            const check = fresh.read(set);
                            if (!check || !pack.sameValue(check.stored, check.incoming)) fail('refresh-failed');
                        };
                    };
                },
            });
            resources.replies.set(set.name, { row, set });
        }
        const presets = source.promptPresets ?? [];
        const groups = mode === 'inject' ? [presets] : presets.map(preset => [preset]);
        for (const group of groups) {
            if (!group.length) continue;
            const name = mode === 'inject' ? target : group[0].name;
            function merge(old, selection) {
                if (mode === 'standalone' && !old) return selection[0].data;
                return pack.preset(old?.data ?? null, selection, mode).data;
            }
            await add('preset', group.map(preset => preset.name), {
                read: host => readPreset(host, adapters.openai, name),
                diff: old => group.map(entry => {
                    // A protected marker in one source must not prevent the
                    // user from selecting other presets for the same target.
                    try { return state(old?.data, merge(old, [entry])); }
                    catch (error) {
                        const { code, message } = errorInfo(error);
                        return { error: code, message };
                    }
                }),
                check(old, indices) {
                    const selection = indices.map(i => group[i]);
                    const seen = new Map(), duplicate = new Set(), affected = new Set();
                    for (const [index, entry] of selection.entries()) {
                        const ids = entry.blocks.map(block => block.stIdentifier ?? block.id);
                        for (const id of [...ids, ...(entry.disabledIdentifiers ?? [])].map(String)) {
                            if (seen.has(id)) {
                                duplicate.add(id);
                                affected.add(seen.get(id)).add(indices[index]);
                            }
                            seen.set(id, indices[index]);
                        }
                    }
                    if (duplicate.size) throw Object.assign(new Error([...duplicate].join(', ')), { code: 'duplicate', affected });
                    merge(old, selection);
                },
                async write(host, old, indices) {
                    const preset = merge(old, indices.map(i => group[i]));
                    const saved = await request(host, '/api/presets/save', { apiId: 'openai', name, preset });
                    if (saved.name !== name) fail('request-failed', '/api/presets/save');
                    return () => registerPreset(getContext, adapters.openai, name, preset, old);
                },
            });
        }
        // Keep the v1.10 preview order. Save settings only after every
        // selected asset, including cyclic Quick Reply links, has settled.
        if (settings) jobs.push(settings);
        dependencies(resources, settings, items, source);
        ready();
        const plan = { items: structuredClone(items) };
        pending.set(plan, { jobs, resources });
        const selected = items.map(row => row.key);
        for (const issue of conflicts(plan, selected)) {
            for (const row of plan.items) {
                if (issue.keys.includes(row.key)) Object.assign(row, { action: row.state, state: 'conflict' });
            }
        }
        return plan;
    }

    function selection(plan, selected) {
        const jobs = pending.get(plan)?.jobs;
        if (!jobs) fail('stale');
        const keys = new Set(selected), groups = [];
        for (const job of jobs) {
            const indices = job.rows.flatMap((row, index) =>
                keys.has(row.key) && !row.error && (row.state !== 'unchanged' || row.conditional) ? [index] : []);
            if (indices.length) groups.push({ job, indices, name: indices.map(i => itemName(job.rows[i])).join(', ') });
        }
        return groups;
    }

    function conflicts(plan, selected) {
        const issues = [];
        for (const { job, indices } of selection(plan, selected)) {
            try { job.check?.(job.before, indices); }
            catch (error) {
                const rows = [...(error.affected ?? indices)].map(i => job.rows[i]);
                issues.push({ keys: rows.map(row => row.key), name: rows.map(row => row.name).join(', '), ...errorInfo(error) });
            }
        }
        return issues;
    }

    // Consent belongs to this exact preview. Neither selecting every row
    // programmatically nor mutating the public copy can authorize a replacement.
    function confirmReplacement(plan, confirmed) {
        const target = pending.get(plan)?.resources;
        if (!target?.character?.replaceCard) fail('stale');
        target.confirmed = confirmed === true;
    }

    function blockedItems(plan, selected) {
        const target = pending.get(plan)?.resources;
        if (!target) fail('stale');
        const keys = new Set(selected), blocked = new Map(), checked = new Set();
        function usable(row) {
            return row && !row.error && (row.state === 'unchanged' || keys.has(row.key)) &&
                (!row.replaceCard || target.confirmed) && !blockedRow(row);
        }
        function blockedRow(row) {
            if (!checked.has(row)) {
                checked.add(row);
                if (row.requiresReplacement && !usable(target.character)) blocked.set(row.key, 'replacement-required');
                else if (target.needs.get(row)?.some(group => !group.some(usable))) blocked.set(row.key, dependencyIssue(row, target));
            }
            return blocked.has(row.key);
        }
        for (const row of target.needs.keys()) blockedRow(row);
        return blocked;
    }

    async function apply(plan, selected, onProgress, onResults) {
        ready();
        if (applying) fail('busy');
        const keys = new Set(selected);
        const groups = selection(plan, keys);
        const { resources } = pending.get(plan);
        const settings = groups.at(-1)?.job.source ? groups.pop() : null;
        const result = { applied: 0, errors: conflicts(plan, keys) };
        const card = resources.character;
        const cardGroup = groups.find(group => group.job.rows[0] === card);
        const required = new Set((resources.needs.get(card) ?? []).flat());
        if (cardGroup && required.size) {
            if (blockedItems(plan, keys).has(card.key)) result.errors.push({ name: card.name, code: 'scope-skipped' });
            // An existing native grant applies immediately at edit time. Put
            // only the required uploads in front of this card, not its settings.
            groups.sort((a, b) => Number(required.has(b.job.rows[0])) - Number(required.has(a.job.rows[0])));
        }
        if (card?.replaceCard && keys.has(card.key) && !resources.confirmed) {
            result.errors.push({ name: card.avatar, code: 'replacement-required' });
        }
        pending.delete(plan);
        if (result.errors.length) return result;
        const replies = [];
        let blocked, interrupted = false;
        applying = true;
        try {
            if (cardGroup && required.size) {
                const job = cardGroup.job;
                try {
                    if (!job.equal(job.before, await job.read(ready(), new Map())) ||
                        resources.isAuthorized(ready()) !== resources.authorized) fail('stale');
                } catch (error) {
                    result.errors.push({ name: card.name, ...errorInfo(error) });
                    return result;
                }
            }
            for (const [index, { job, indices, name }] of groups.entries()) {
                let saved = false;
                const type = job.rows[0].type;
                try {
                    if (type === 'expression' && blocked === fold(job.folder)) fail('sprite-skipped');
                    if (job.rows[0].requiresReplacement && card.outcome !== 'packApplied') fail('replacement-required');
                    if (type === 'character' && required.size) {
                        const folders = new Map();
                        for (const { row, image } of resources.images) {
                            if (!required.has(row)) continue;
                            if (row.state !== 'unchanged' && row.outcome !== 'packApplied') fail('scope-skipped');
                            const savedImage = await readSprite(ready(), image, folders);
                            if (savedImage?.filename !== image.name || !sameBytes(savedImage.bytes, pack.bytes(image))) fail('scope-skipped');
                        }
                    }
                    // Never share a sprite directory across writes, even for
                    // consecutive images in the same character's folder.
                    const current = await job.read(ready(), new Map());
                    if (type === 'expression' && job.rows[0].conditional && sameSprite(job.before, current)) {
                        job.rows[0].outcome = 'unchanged';
                        continue;
                    }
                    if (!job.equal(job.before, current)) fail('stale');
                    const refresh = await job.write(ready(), current, indices);
                    saved = true;
                    result.applied += indices.length;
                    const activate = await refresh?.();
                    if (type === 'quick') replies.push({ name, activate, row: job.rows[0] });
                    else for (const i of indices) job.rows[i].outcome = 'packApplied';
                } catch (error) {
                    if (type === 'character') blocked = fold(job.folder);
                    const issue = errorInfo(error);
                    if (saved && !['preset-changed', 'saved-as'].includes(issue.code)) issue.code = 'refresh-failed';
                    if (issue.code === 'busy') {
                        for (const skipped of groups.slice(index)) result.errors.push({ name: skipped.name, code: 'busy-skipped' });
                        interrupted = true;
                        break;
                    }
                    if (saved) for (const i of indices) job.rows[i].outcome = issue.code;
                    result.errors.push({ name, ...issue });
                }
            }
            for (const { name, activate, row } of replies) {
                try { await activate(); row.outcome = 'packApplied'; }
                catch (error) {
                    row.outcome = 'refresh-failed';
                    result.errors.push({ name, code: 'refresh-failed', message: error.message });
                }
            }
            if (settings) {
                if (interrupted) result.errors.push({ name: settings.name, code: 'busy-skipped' });
                else await applySettings(settings, ready, adapters, result, onProgress);
            }
            if (settings) groups.push(settings);
            const ctx = getContext();
            const active = ctx.groupId == null && ctx.characters?.[ctx.characterId]?.avatar;
            const refreshSprites = active && active === resources.avatar && resources.images.some(({ row }) => row.outcome === 'packApplied');
            onResults?.(groups.flatMap(({ job, indices }) => indices.map(i => ({ ...job.rows[i] }))),
                { refreshSprites, quickEnabled: ctx.extensionSettings?.quickReplyV2?.isEnabled });
        } finally { applying = false; }
        return result;
    }
    return { targets, preview, conflicts, confirmReplacement, blockedItems, apply };
}
