import './pack.js';

const pack = globalThis.TAStPack;
const fail = (code, message = '') => { throw Object.assign(new Error(message || code), { code }); };
const sameBytes = (a, b) => a?.length === b?.length && a.every((value, index) => b[index] === value);
const state = (before, after) => before == null ? 'create' : pack.sameValue(before, after) ? 'unchanged' : 'update';
const plain = value => JSON.parse(JSON.stringify(value));
const fold = value => value.normalize('NFC').toLowerCase();
const stem = file => file.slice(0, file.lastIndexOf('.'));

function errorInfo(error) {
    const code = ['busy', 'stale', 'unavailable', 'quick-unavailable', 'invalid-preset', 'duplicate'].includes(error.code)
        ? error.code : 'request-failed';
    return { code, message: error.message === code ? '' : error.message };
}

// A case-only collision can refer to a different file on a Linux server and
// the same file on Windows. Never infer an update in this situation.
function exists(names, name) {
    const matches = names.filter(value => typeof value === 'string' && fold(value) === fold(name));
    if (matches.length > 1 || (matches.length && matches[0] !== name)) fail('duplicate');
    return matches.length === 1;
}

async function request(ctx, url, body, output = 'json') {
    if (!ctx.getRequestHeaders) fail('unavailable');
    const multipart = body instanceof FormData;
    const headers = new Headers(ctx.getRequestHeaders({ omitContentType: multipart || body === undefined }));
    // Older hosts ignore omitContentType. The browser owns the multipart boundary.
    if (multipart || body === undefined) headers.delete('Content-Type');
    const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers, cache: 'no-store', redirect: 'error',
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
    body.append('avatar', new Blob([pack.bytes(image)], { type: image.mime }), filename);
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    return body;
}

// SillyTavern re-encodes the PNG and fills in private/session fields on import.
// Compare the authored card data and actual pixels before offering an update.
async function sameCharacter(bytes, incoming) {
    if (sameBytes(bytes, incoming)) return true;
    if (!globalThis.createImageBitmap || !globalThis.OffscreenCanvas) return false;
    function data(raw) {
        const { data } = pack.cardData(raw);
        if (data.extensions) delete data.extensions.fav;
        return data;
    }
    if (!pack.sameValue(data(bytes), data(incoming))) return false;
    async function pixels(raw) {
        const image = await createImageBitmap(new Blob([raw], { type: 'image/png' }));
        try {
            const { width, height } = image;
            const canvas = new OffscreenCanvas(width, height);
            const graphics = canvas.getContext('2d');
            graphics.drawImage(image, 0, 0);
            return graphics.getImageData(0, 0, width, height);
        } finally { image.close(); }
    }
    const a = await pixels(bytes), b = await pixels(incoming);
    return a.width === b.width && a.height === b.height && sameBytes(a.data, b.data);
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
    return { active: true, data: { ...structuredClone(saved), ...plain(mapped) } };
}

async function registerPreset(ctx, openai, name, data, active) {
    const { indices, presets, live, manager } = presetRegistry(ctx);
    if (indices && presets) {
        if (!Object.hasOwn(indices, name)) {
            indices[name] = presets.length;
            // updateList() selects the new preset and would change the user's model.
            manager.select?.append(new Option(name, String(indices[name])));
        }
        presets[indices[name]] = structuredClone(data);
    }
    if (active) {
        live.prompts = data.prompts;
        live.prompt_order = data.prompt_order;
        await ctx.saveSettingsDebounced?.();
        openai?.promptManager?.render(false);
    }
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

async function readWorld(ctx, name) {
    const names = ctx.getWorldInfoNames?.() ?? (await request(ctx, '/api/worldinfo/list', {})).map(item => item.file_id);
    if (!exists(names, name)) return null;
    const data = ctx.loadWorldInfo ? await ctx.loadWorldInfo(name) : await request(ctx, '/api/worldinfo/get', { name });
    if (!data?.entries) fail('unavailable');
    return structuredClone(data);
}

async function readSprite(ctx, image, folders) {
    const folder = image.character;
    if (!folders.has(folder)) folders.set(folder, request(ctx, '/api/sprites/get?name=' + encodeURIComponent(folder)));
    const list = await folders.get(folder);
    const prefix = '/characters/' + folder + '/';
    const files = list.map(row => {
        if (!row.path?.startsWith(prefix)) fail('unavailable');
        return row.path.slice(prefix.length).split('?')[0];
    });
    if (!exists(files.map(stem), stem(image.name))) return null;
    const filename = files.find(file => stem(file) === stem(image.name));
    // Construct our own same-origin URL. Never forward CSRF headers to a
    // server-supplied URL or an arbitrary path in an imported document.
    const url = '/characters/' + encodeURIComponent(folder) + '/' + encodeURIComponent(filename);
    return { filename, bytes: await request(ctx, url, undefined, 'bytes') };
}

export function createImporter(getContext, isBusy, adapters = {}) {
    const pending = new WeakMap();
    let applying = false;
    function ready() {
        const ctx = getContext();
        if (isBusy() || ctx.isChatSaving === true || ctx.isGenerating === true ||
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
        async function add(type, names, { read, diff, write, equal = pack.sameValue, warning }) {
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
                jobs.push({ rows, before, read, write, equal });
            } catch (error) {
                const { code, message } = errorInfo(error);
                for (const row of rows) Object.assign(row, { error: code, message });
            }
        }

        const character = source.character;
        if (character) {
            const avatar = character.stem + '.png';
            await add('character', [character.name], {
                async read(host) {
                    if (!host.getCharacters || !Array.isArray(host.characters)) fail('unavailable');
                    if (!exists(host.characters.map(item => item.avatar), avatar)) return null;
                    return request(host, '/api/characters/export', { avatar_url: avatar, format: 'png' }, 'bytes');
                },
                async diff(old) {
                    return [old == null ? 'create' : await sameCharacter(old, pack.bytes(character)) ? 'unchanged' : 'update'];
                },
                equal: (a, b) => a === b || !!(a && b && sameBytes(a, b)),
                async write(host, old) {
                    const fields = { file_type: 'png' };
                    if (old) fields.preserved_name = avatar;
                    const reply = await request(host, '/api/characters/import', form(character, fields, avatar));
                    if (!reply.file_name) fail('request-failed', '/api/characters/import');
                    return () => host.getCharacters();
                },
            });
        }
        for (const image of source.expressions ?? []) {
            await add('expression', [image.character + '/' + image.name], {
                read: (host, cache) => readSprite(host, image, cache),
                diff: old => [!old ? 'create' : old.filename === image.name && sameBytes(old.bytes, pack.bytes(image)) ? 'unchanged' : 'update'],
                equal: (a, b) => a === b || !!(a && b && a.filename === b.filename && sameBytes(a.bytes, b.bytes)),
                async write(host) {
                    const spriteName = stem(image.name);
                    const fields = { name: image.character, spriteName, label: spriteName.split(/[-.]/)[0] || spriteName };
                    await request(host, '/api/sprites/upload', form(image, fields, image.name));
                },
            });
        }
        for (const { name, data } of source.worldBooks ?? []) {
            await add('world', [name], {
                read: host => readWorld(host, name),
                diff: old => [state(old, data)],
                async write(host) {
                    await request(host, '/api/worldinfo/edit', { name, data });
                    return async () => {
                        adapters.worldInfoCache?.set(name, data);
                        await host.updateWorldInfoList?.();
                        await emit(host, host.eventTypes?.WORLDINFO_UPDATED, name, data);
                        await host.reloadWorldInfoEditor?.(name);
                    };
                },
            });
        }
        const scripts = source.regexScripts ?? [];
        if (scripts.length) {
            const merge = (regex, selected) => pack.regex({ extension_settings: { regex } }, scripts, selected);
            await add('regex', scripts.map(script => script.scriptName), {
                read(host) {
                    if (!host.extensionSettings || !host.saveSettingsDebounced) fail('unavailable');
                    return structuredClone(host.extensionSettings.regex ?? []);
                },
                diff: old => merge(old).items.map(item => item.state),
                async write(host, old, indices) {
                    const result = merge(old, new Set(indices.map(i => 'r' + i)));
                    const original = host.extensionSettings.regex;
                    host.extensionSettings.regex = result.data.extension_settings.regex;
                    try {
                        await host.saveSettingsDebounced();
                    } catch (error) {
                        host.extensionSettings.regex = original;
                        throw error;
                    }
                    return async () => {
                        const events = host.eventTypes ?? {};
                        if (events.REGEX_SCRIPTS_UPDATED) await emit(host, events.REGEX_SCRIPTS_UPDATED);
                        // ST 1.19's private regex list renderer listens for an API refresh.
                        else if (events.MAIN_API_CHANGED && host.mainApi) {
                            // Its renderer assigns a UUID to falsy IDs. Give it
                            // the equivalent string for the duration of rendering.
                            const zeroes = host.extensionSettings.regex.filter(row => row?.id === 0);
                            for (const row of zeroes) row.id = '0';
                            try { await emit(host, events.MAIN_API_CHANGED, { apiId: host.mainApi }); }
                            finally { for (const row of zeroes) row.id = 0; }
                        }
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
                    return async () => (await quickRegistry(host, adapters)).reserve(set);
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
                async write(host, old, indices) {
                    const preset = merge(old, indices.map(i => group[i]));
                    const saved = await request(host, '/api/presets/save', { apiId: 'openai', name, preset });
                    if (saved.name !== name) fail('request-failed', '/api/presets/save');
                    return () => registerPreset(host, adapters.openai, name, preset, old?.active);
                },
            });
        }
        ready();
        const plan = { items: structuredClone(items) };
        pending.set(plan, jobs);
        return plan;
    }

    async function apply(plan, selected) {
        ready();
        if (applying) fail('busy');
        const jobs = pending.get(plan);
        if (!jobs) fail('stale');
        pending.delete(plan);
        const keys = new Set(selected), folders = new Map(), replies = [];
        const result = { applied: 0, errors: [] };
        applying = true;
        try {
            for (const job of jobs) {
                const indices = job.rows.flatMap((row, index) =>
                    keys.has(row.key) && !row.error && row.state !== 'unchanged' ? [index] : []);
                if (!indices.length) continue;
                const name = indices.map(i => job.rows[i].name).join(', ');
                let saved = false;
                try {
                    const current = await job.read(ready(), folders);
                    if (!job.equal(job.before, current)) fail('stale');
                    const refresh = await job.write(ready(), current, indices);
                    saved = true;
                    result.applied += indices.length;
                    const activate = await refresh?.();
                    if (job.rows[0].type === 'quick') replies.push({ name, activate });
                } catch (error) {
                    const { code, message } = errorInfo(error);
                    result.errors.push({ name, code: saved ? 'refresh-failed' : code, message });
                    if (code === 'busy') break;
                }
            }
            for (const { name, activate } of replies) {
                try { await activate(); }
                catch (error) { result.errors.push({ name, code: 'refresh-failed', message: error.message }); }
            }
        } finally { applying = false; }
        return result;
    }
    return { targets, preview, apply };
}
