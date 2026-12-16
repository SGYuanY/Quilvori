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
        'folder-skipped', 'binding-skipped', 'preset-changed'].includes(error.code)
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
    body.append('avatar', new Blob([image.base64 ? pack.bytes(image) : image.bytes], { type: image.mime }), filename);
    for (const [key, value] of Object.entries(fields)) {
        if (value == null) continue;
        if (Array.isArray(value)) {
            for (const item of value) body.append(key + '[]', item);
        } else body.append(key, value);
    }
    return body;
}

// Native edits rebuild many fields. Preserve metadata omitted by the pack,
// including unknown nested extension fields, without merging arrays by index.
function overlay(original, incoming) {
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!record(incoming)) return incoming;
    const result = record(original) ? { ...original } : {};
    for (const [key, value] of Object.entries(incoming)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) fail('unavailable');
        result[key] = overlay(result[key], value);
    }
    return result;
}

// SillyTavern re-encodes the PNG and fills in private/session fields on import.
// Compare the authored card data and actual pixels before offering an update.
async function sameCharacter(bytes, incoming) {
    if (sameBytes(bytes, incoming)) return true;
    if (!globalThis.createImageBitmap || !globalThis.OffscreenCanvas) return false;
    function data(raw) {
        const { data } = pack.cardData(raw);
        // The native edit route materializes default fields even when omitted.
        if (data.extensions) {
            delete data.extensions.fav;
            if (data.extensions.world === '') delete data.extensions.world;
            if (Number(data.extensions.talkativeness) === 0.5) delete data.extensions.talkativeness;
            if (pack.sameValue(data.extensions.depth_prompt, { prompt: '', depth: 4, role: 'system' })) delete data.extensions.depth_prompt;
            if (!Object.keys(data.extensions).length) delete data.extensions;
        }
        for (const key of ['personality', 'scenario', 'first_mes', 'mes_example', 'creator_notes', 'creator',
            'character_version', 'system_prompt', 'post_history_instructions']) if (data[key] === '') delete data[key];
        for (const key of ['tags', 'alternate_greetings']) if (data[key]?.length === 0) delete data[key];
        return data;
    }
    const before = data(bytes);
    if (!pack.sameValue(before, overlay(before, data(incoming)))) return false;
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
function editCharacter(character, avatar, old) {
    const card = overlay(pack.cardData(old.bytes), pack.cardData(pack.bytes(character)));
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
    if (local && (local.chat !== current.chat || favorite(local) !== favorite(current))) fail('stale');
    return { bytes, chat: current.chat, fav: favorite(current), create_date: current.create_date };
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

async function verifyImage(filename, image) {
    let timer;
    try {
        const bytes = pack.bytes(image);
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
function settingsSnapshot(ctx, adapters, patch) {
    const settings = ctx.extensionSettings;
    if (!settings || !(adapters.saveSettings || ctx.saveSettings || ctx.saveSettingsDebounced)) fail('unavailable');
    const snapshot = {};
    if (patch.regex) {
        snapshot.regex = settings.regex ?? [];
        if (Array.isArray(settings.regex_presets)) snapshot.regex_presets = settings.regex_presets;
    }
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
    return typeof script.id === 'string' && script.id.startsWith('quilvori-sticker-')
        && script.markdownOnly && !script.promptOnly && script.substituteRegex === 0 && pack.sameValue(script.placement, [2])
        && script.findRegex.startsWith('/(\\[)(?:表情|sticker):') && script.findRegex.endsWith('\\]/gi');
}

function remapStickers(scripts, target) {
    // Match only complete workshop image tags referencing reviewed files.
    const folder = encodeURIComponent(target.original);
    const replacement = encodeURIComponent(stem(target.avatar));
    const files = new Set(target.images.filter(({ image }) => image.character === target.original)
        .map(({ image }) => encodeURIComponent(image.name)));
    const tag = /<img class="quilvori-sticker" src="\/characters\/([^"/]+)\/([^"/]+)" alt="[^"<>]*">/g;
    return scripts.map(script => !stickerScript(script) ? script : { ...script,
        replaceString: script.replaceString.replace(tag, (match, dir, file) => dir === folder && files.has(file)
            ? match.replace('/characters/' + folder + '/', () => '/characters/' + replacement + '/') : match),
    });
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
    if (target.avatar && (patch.expressionConfig || patch.quickReplyBindings)) patch.avatar = target.avatar;
    if (target.avatar && patch.regex && stem(target.avatar) !== target.original) {
        patch.regex = remapStickers(patch.regex, target);
    }
    return patch;
}

function reviewSettings(ctx, adapters, source, target, items) {
    const patch = settingsPatch(source, target);
    const rows = pack.settings({}, patch).items.map(({ key, kind, name, identifier }) =>
        ({ key: kind + '-' + key, type: kind, name, identifier, setting: key }));
    if (!rows.length) return;
    items.push(...rows);
    try {
        const before = settingsSnapshot(ctx, adapters, patch);
        const review = pack.settings({ extension_settings: before }, patch);
        for (const [i, row] of rows.entries()) {
            row.state = review.items[i].state;
            if (target.character?.state === 'create' && row.state === 'unchanged' &&
                (['folderOverride', 'quickReplySet'].includes(row.type) || (row.type === 'regex' && stickerScript(patch.regex[i])))) {
                row.conditional = true;
            }
        }
        return { rows, before, source, target };
    } catch (error) {
        const { code, message } = errorInfo(error);
        for (const row of rows) Object.assign(row, { error: code, message });
    }
}

const available = row => row && !row.error && (row.state === 'unchanged' || row.outcome === 'packApplied');

// A sprite can back a label, a fallback, the folder mapping and one or more
// generated sticker tags. Check its bytes once after uploads, including when
// the user declined the mapping but kept individual display rules.
function spriteChecks(ctx, target) {
    const cache = new Map(), verified = new Map(), files = new Map(), labels = new Map();
    for (const entry of target.images) {
        const { character, name } = entry.image;
        files.set('/characters/' + encodeURIComponent(character) + '/' + encodeURIComponent(name), entry);
        try {
            const label = fold(pack.expressionLabel(name));
            if (!labels.has(label)) labels.set(label, []);
            labels.get(label).push(entry);
        } catch { /* A legacy image may not be registrable as a custom label. */ }
    }
    async function present(entry) {
        if (!entry || !available(entry.row)) return false;
        if (!verified.has(entry)) {
            const { image } = entry;
            const character = spriteFolder(target, image.character);
            const stored = await readSprite(ctx, { ...image, character }, cache);
            verified.set(entry, stored?.filename === image.name && sameBytes(stored.bytes, pack.bytes(image)));
        }
        return verified.get(entry);
    }
    async function folder(name) {
        const images = target.images.filter(({ image }) => spriteFolder(target, image.character) === name);
        for (const image of images) if (!await present(image)) return false;
        return images.length > 0;
    }
    async function any(images) {
        for (const image of images) if (await present(image)) return true;
        return false;
    }
    async function display(script) {
        for (const [, url] of script.replaceString.matchAll(/<img class="quilvori-sticker" src="(\/characters\/[^/"]+\/[^/"]+)"/g)) {
            if (!await present(files.get(url))) return false;
        }
        return true;
    }
    return { labels, folder, any, display };
}

async function verifyAvatar(ctx, target) {
    if (!available(target.character)) return false;
    const avatar = target.avatar;
    const row = ctx.characters.find(item => item.avatar === avatar);
    const stored = await request(ctx, '/api/characters/get', { avatar_url: avatar });
    return row && stored.avatar === avatar && stored.name === target.original && stored.data?.description === target.description
        && (row.shallow || row.data?.description === target.description);
}

// Revalidate even unchanged dependencies. An unchecked update, a failed
// upload or a stale preview must never result in a new dangling reference.
async function eligibleSettings(ctx, adapters, job, chosen, result) {
    const { target, rows } = job;
    const selected = new Set(chosen);
    const skip = (row, code) => {
        selected.delete(row);
        row.outcome = 'packSkipped';
        result.errors.push({ name: itemName(row), code });
    };
    const sprites = spriteChecks(ctx, target);
    if (target.images.length) {
        const custom = new Map(rows.filter(row => row.type === 'customLabel').map(row => [fold(row.name), row]));
        for (const row of chosen) {
            if (row.type === 'regex') {
                const script = job.source.regexScripts[Number(row.setting.slice(1))];
                if (stickerScript(script) && !await sprites.display(script)) skip(row, 'resource-skipped');
            } else if (row.type === 'fallbackExpression' || row.type === 'customLabel') {
                const key = fold(row.name), images = sprites.labels.get(key);
                const label = custom.get(key);
                if ((images && !await sprites.any(images)) || (label && !available(label) && !selected.has(label))) {
                    skip(row, 'resource-skipped');
                }
            } else if (row.type === 'filterAvailable' && !await sprites.any(target.images)) skip(row, 'resource-skipped');
        }
    }
    const folder = chosen.find(row => row.type === 'folderOverride');
    const enable = chosen.find(row => row.type === 'enableExtension');
    const bindings = rows.filter(row => row.type === 'quickReplySet' &&
        (selected.has(row) || (enable && row.state === 'unchanged' && row.identifier === target.avatar)));
    if (!folder && !enable && !bindings.length) return selected;
    const verified = await verifyAvatar(ctx, target);
    if (folder) {
        folder.name = spriteFolder(target, folder.name);
        if (!verified || !await sprites.folder(folder.name)) skip(folder, 'folder-skipped');
    }
    let bound = false;
    for (const row of bindings) {
        const entry = target.replies.get(row.name);
        if (verified && available(entry?.row) && (ctx.quickReplyApi ?? globalThis.quickReplyApi)?.getSetByName) {
            const current = (await quickRegistry(ctx, adapters)).read(entry.set);
            if (current && pack.sameValue(current.stored, current.incoming)) {
                bound = true;
                continue;
            }
        }
        if (selected.has(row)) skip(row, 'binding-skipped');
    }
    if (enable && !bound) skip(enable, 'binding-skipped');
    return selected;
}

async function applySettings({ job, indices }, ready, adapters, result, onProgress) {
    const { source, target, before } = job;
    const chosen = indices.map(i => job.rows[i]);
    try {
        const selected = await eligibleSettings(ready(), adapters, job, chosen, result);
        if (!selected.size) return;
        const ctx = ready();
        const patch = settingsPatch(source, target);
        const current = settingsSnapshot(ctx, adapters, patch);
        const keys = new Set([...Object.keys(before), ...Object.keys(current)]);
        for (const key of keys) if (!sameSetting(key, current[key], before[key])) fail('stale');
        const selection = new Set([...selected].map(row => row.setting));
        const { data, items } = pack.settings({ extension_settings: current }, patch, selection);
        const next = data.extension_settings;
        const fields = Object.keys(next).filter(key => next[key] !== current[key]);
        const changes = new Map(items.map(item => [item.key, item]));
        for (const row of selected) {
            const item = changes.get(row.setting);
            if (item.identifier !== row.identifier && item.state === 'update') fail('stale');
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
        const extended = !!(source.expressionConfig || source.quickReplyBindings || source.regexScripts?.some(stickerScript));
        const resources = { original: character?.stem, images: [], replies: new Map() };
        if (character) {
            const avatar = character.stem + '.png';
            const occupied = new Set();
            resources.avatar = avatar;
            resources.character = await add('character', [character.name], {
                folder: character.stem,
                read: host => readCharacter(host, avatar, occupied),
                async diff(old) {
                    await verifyImage(avatar, character);
                    resources.description = pack.cardData(pack.bytes(character)).data.description;
                    return [old == null ? 'create' : await sameCharacter(old.bytes, pack.bytes(character)) ? 'unchanged' : 'update'];
                },
                equal: (a, b) => a === b || !!(a && b && a.chat === b.chat && a.fav === b.fav
                    && a.create_date === b.create_date && sameBytes(a.bytes, b.bytes)),
                async write(host, old) {
                    let actual = avatar;
                    if (old) {
                        await request(host, '/api/characters/edit', editCharacter(character, avatar, old), 'empty');
                    } else {
                        const body = form(character, { file_type: 'png' }, avatar);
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
                        const row = ctx.characters.find(item => item.avatar === actual);
                        const stored = await request(ctx, '/api/characters/get', { avatar_url: actual });
                        const description = resources.description;
                        if (!row || stored.avatar !== actual || stored.data?.description !== description ||
                            (actual !== avatar && (row.name !== character.name || stored.name !== character.name)) ||
                            (!row.shallow && row.data?.description !== description) ||
                            (old && [row, stored].some(item => item.chat !== old.chat || favorite(item) !== old.fav))) fail('refresh-failed');
                        resources.avatar = actual;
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
                    return [!old ? 'create' : old.filename === image.name && sameBytes(old.bytes, pack.bytes(image)) ? 'unchanged' : 'update'];
                },
                // There is no preview approval to replace an existing image
                // in a different directory chosen by the server.
                equal: (before, current) => folder() === image.character ? sameSprite(before, current) : current === null,
                write(host, old) {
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

    async function apply(plan, selected, onProgress, onResults) {
        ready();
        if (applying) fail('busy');
        const keys = new Set(selected);
        const groups = selection(plan, keys);
        const { resources } = pending.get(plan);
        const settings = groups.at(-1)?.job.source ? groups.pop() : null;
        const result = { applied: 0, errors: conflicts(plan, keys) };
        pending.delete(plan);
        if (result.errors.length) return result;
        const replies = [];
        let blocked, interrupted = false;
        applying = true;
        try {
            for (const [index, { job, indices, name }] of groups.entries()) {
                let saved = false;
                const type = job.rows[0].type;
                try {
                    if (type === 'expression' && blocked === fold(job.folder)) fail('sprite-skipped');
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
    return { targets, preview, conflicts, apply };
}
