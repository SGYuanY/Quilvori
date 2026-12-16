import './pack.js';

const pack = globalThis.TAStPack;
const fail = (code, message = '') => { throw Object.assign(new Error(message || code), { code }); };
const sameBytes = (a, b) => a?.length === b?.length && a.every((value, index) => b[index] === value);
const state = (before, after) => before == null ? 'create' : pack.sameValue(before, after) ? 'unchanged' : 'update';
const plain = value => JSON.parse(JSON.stringify(value));
const fold = value => value.normalize('NFC').toLowerCase();
const stem = file => file.slice(0, file.lastIndexOf('.'));

function errorInfo(error) {
    const code = ['busy', 'stale', 'unavailable', 'quick-unavailable', 'invalid-preset', 'duplicate',
        'save-failed', 'invalid-image', 'sprite-restored', 'restore-failed', 'sprite-changed', 'sprite-skipped', 'saved-as', 'preset-changed'].includes(error.code)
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

async function readCharacter(host, avatar) {
    if (!host.getCharacters || !Array.isArray(host.characters)) fail('unavailable');
    const list = await request(host, '/api/characters/all', {});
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
            set.qrList = source.qrList.map(item => QuickReply.from(structuredClone(item)));
            return set;
        }
        return {
            read(source) {
                const { name } = source;
                if (!exists(api.listSets(), name)) return null;
                // Both sides go through ST's toJSON methods. They add defaults
                // and omit workshop-only fields such as atelierColor.
                return { stored: plain(api.getSetByName(name)), incoming: plain(hydrate(source)) };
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
                    await api.settingsUi?.rerender?.();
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

// saveSettings() catches HTTP failures internally. A debounce timer, a resolved
// save promise and even a SETTINGS_UPDATED event are not proof of persistence.
async function persistRegex(ctx, adapters, next, progress) {
    const settings = ctx.extensionSettings;
    const fields = ['regex', ...('regex_presets' in next ? ['regex_presets'] : [])];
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
            if (!fields.every(key => pack.sameValue(stored?.[key], next[key]))) fail('save-failed');
        };
        await Promise.race([persist(), new Promise((_, reject) => { timer = setTimeout(reject, adapters.saveTimeout ?? 10000); })]);
    } catch {
        // A concurrent editor owns any changes made while saving. Roll back
        // only our own unchanged values so a fresh preview can retry the save.
        for (const [key, value] of previous) {
            if (pack.sameValue(settings[key], next[key])) {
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
        }

        const character = source.character;
        if (character) {
            const avatar = character.stem + '.png';
            await add('character', [character.name], {
                folder: character.stem,
                read: host => readCharacter(host, avatar),
                async diff(old) {
                    await verifyImage(avatar, character);
                    return [old == null ? 'create' : await sameCharacter(old.bytes, pack.bytes(character)) ? 'unchanged' : 'update'];
                },
                equal: (a, b) => a === b || !!(a && b && a.chat === b.chat && a.fav === b.fav
                    && a.create_date === b.create_date && sameBytes(a.bytes, b.bytes)),
                async write(host, old) {
                    if (old) {
                        await request(host, '/api/characters/edit', editCharacter(character, avatar, old), 'empty');
                    } else {
                        const body = form(character, { file_type: 'png' }, avatar);
                        const reply = await request(host, '/api/characters/import', body);
                        if (typeof reply.file_name !== 'string' || !reply.file_name) fail('request-failed', '/api/characters/import');
                        if (reply.file_name !== character.stem) {
                            return async () => {
                                try { await host.getCharacters(); }
                                finally { fail('saved-as', reply.file_name + '.png'); }
                            };
                        }
                    }
                    return async () => {
                        await host.getCharacters();
                        const ctx = getContext();
                        const row = ctx.characters.find(item => item.avatar === avatar);
                        const stored = await request(ctx, '/api/characters/get', { avatar_url: avatar });
                        const description = pack.cardData(pack.bytes(character)).data.description;
                        if (!row || stored.avatar !== avatar || stored.data?.description !== description ||
                            (!row.shallow && row.data?.description !== description) ||
                            (old && [row, stored].some(item => item.chat !== old.chat || favorite(item) !== old.fav))) fail('refresh-failed');
                    };
                },
            });
        }
        for (const image of source.expressions ?? []) {
            await add('expression', [image.character + '/' + image.name], {
                folder: image.character,
                read: (host, cache) => readSprite(host, image, cache),
                async diff(old) {
                    await verifyImage(image.name, image);
                    return [!old ? 'create' : old.filename === image.name && sameBytes(old.bytes, pack.bytes(image)) ? 'unchanged' : 'update'];
                },
                equal: sameSprite,
                write: (host, old) => writeSprite(host, image, old, ready),
            });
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
        const scripts = source.regexScripts ?? [];
        if (scripts.length) {
            const merge = (settings, selected) => pack.regex({ extension_settings: settings }, scripts, selected);
            await add('regex', scripts.map(script => script.scriptName), {
                read(host) {
                    const settings = host.extensionSettings;
                    if (!settings || !(adapters.saveSettings || host.saveSettings || host.saveSettingsDebounced)) fail('unavailable');
                    const snapshot = { regex: settings.regex ?? [] };
                    if (Array.isArray(settings.regex_presets)) snapshot.regex_presets = settings.regex_presets;
                    return structuredClone(snapshot);
                },
                diff: old => merge(old).items.map(item => item.state),
                async write(host, old, indices, progress) {
                    const result = merge(old, new Set(indices.map(i => 'r' + i)));
                    await persistRegex(host, adapters, result.data.extension_settings, progress);
                    return async () => {
                        const events = host.eventTypes ?? {};
                        if (events.REGEX_SCRIPTS_UPDATED) await emit(host, events.REGEX_SCRIPTS_UPDATED);
                        else if (events.MAIN_API_CHANGED && host.mainApi) await emit(host, events.MAIN_API_CHANGED, { apiId: host.mainApi });
                        else await emit(host, events.SETTINGS_UPDATED);
                    };
                },
            });
        }
        for (const set of source.quickReplySets ?? []) {
            await add('quick', [set.name], {
                warning: ctx.extensionSettings?.quickReplyV2?.isEnabled === false ? 'quick-unavailable' : undefined,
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
        ready();
        const plan = { items: structuredClone(items) };
        pending.set(plan, jobs);
        const selected = items.map(row => row.key);
        for (const issue of conflicts(plan, selected)) {
            for (const row of plan.items) {
                if (issue.keys.includes(row.key)) Object.assign(row, { action: row.state, state: 'conflict' });
            }
        }
        return plan;
    }

    function selection(plan, selected) {
        const jobs = pending.get(plan);
        if (!jobs) fail('stale');
        const keys = new Set(selected), groups = [];
        for (const job of jobs) {
            const indices = job.rows.flatMap((row, index) =>
                keys.has(row.key) && !row.error && row.state !== 'unchanged' ? [index] : []);
            if (indices.length) groups.push({ job, indices, name: indices.map(i => job.rows[i].name).join(', ') });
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

    async function apply(plan, selected, onProgress) {
        ready();
        if (applying) fail('busy');
        const keys = new Set(selected);
        const groups = selection(plan, keys);
        const result = { applied: 0, errors: conflicts(plan, keys) };
        pending.delete(plan);
        if (result.errors.length) return result;
        const replies = [];
        let blocked;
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
                    if (!job.equal(job.before, current)) fail('stale');
                    const progress = () => onProgress?.({ applied: result.applied, pending: indices.length, name });
                    const refresh = await job.write(ready(), current, indices, progress);
                    saved = true;
                    result.applied += indices.length;
                    const activate = await refresh?.();
                    if (type === 'quick') replies.push({ name, activate });
                } catch (error) {
                    if (type === 'character') blocked = fold(job.folder);
                    const issue = errorInfo(error);
                    if (saved && !['preset-changed', 'saved-as'].includes(issue.code)) issue.code = 'refresh-failed';
                    if (issue.code === 'busy') {
                        for (const skipped of groups.slice(index)) result.errors.push({ name: skipped.name, code: 'busy-skipped' });
                        break;
                    }
                    result.errors.push({ name, ...issue });
                }
            }
            for (const { name, activate } of replies) {
                try { await activate(); }
                catch (error) { result.errors.push({ name, code: 'refresh-failed', message: error.message }); }
            }
        } finally { applying = false; }
        return result;
    }
    return { targets, preview, conflicts, apply };
}
