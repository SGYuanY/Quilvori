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
        'payload-too-large', 'request-timeout', 'save-unconfirmed', 'refresh-failed',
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
    if (response.status === 413) fail('payload-too-large');
    if (!response.ok) fail('request-failed', url + ' · HTTP ' + response.status);
    if (output === 'bytes') return new Uint8Array(await response.arrayBuffer());
    if (output === 'empty') return; // Quick Reply returns plain text "OK".
    let result;
    try { result = await response.json(); }
    catch (error) {
        if (['AbortError', 'TimeoutError'].includes(error.name)) throw error;
        fail('request-failed', url); // Never echo part of a settings response.
    }
    if (!result || result.error || result.ok === false) fail('request-failed', url);
    return result;
}

// A response can disappear after the server committed a POST. Only a fresh
// server read can resolve that ambiguity. Never replay the write on timeout.
async function timed(ms, run) {
    const controller = new AbortController();
    let timer;
    try {
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
                controller.abort();
                reject(new DOMException('Timeout', 'TimeoutError'));
            }, ms);
        });
        return await Promise.race([run(controller.signal), timeout]);
    } finally { clearTimeout(timer); }
}

async function writeRequest(ctx, adapters, url, body, output, observe) {
    try {
        return await timed(adapters.requestTimeout ?? 30000, signal => request(ctx, url, body, output, signal));
    } catch (error) {
        if (!['AbortError', 'TimeoutError'].includes(error.name)) throw error;
        let result;
        try { result = await timed(adapters.readbackTimeout ?? 10000, observe); }
        catch { fail('save-unconfirmed'); }
        if (result === false) fail('request-timeout');
        if (!result) fail('save-unconfirmed');
        return result;
    }
}

function observed(stored, expected, previous) {
    if (pack.sameValue(stored, expected)) return true;
    if (pack.sameValue(stored, previous)) return false;
    // A different version could be a concurrent edit. It is unsafe to retry.
    return undefined;
}

async function diskPresets(ctx, signal) {
    const { openai_setting_names: names, openai_settings: presets } =
        await request(ctx, '/api/settings/get', {}, 'json', signal);
    if (!Array.isArray(names) || !names.every(name => typeof name === 'string') ||
        !Array.isArray(presets) || names.length !== presets.length) fail('unavailable');
    return { names, presets };
}

function storedPreset({ names, presets }, name) {
    if (!exists(names, name)) return null;
    const value = presets[names.indexOf(name)];
    let data;
    try { data = typeof value === 'string' ? JSON.parse(value) : value; }
    catch { fail('unavailable'); }
    if (!data || !Array.isArray(data.prompts)) fail('unavailable');
    return data;
}

async function diskPreset(ctx, name, signal) {
    return storedPreset(await diskPresets(ctx, signal), name);
}

async function savePreset(ctx, adapters, name, preset, previous) {
    let verified = false;
    const saved = await writeRequest(ctx, adapters, '/api/presets/save', { apiId: 'openai', name, preset }, 'json',
        async signal => {
            const match = observed(await diskPreset(ctx, name, signal), preset, previous);
            verified = match === true;
            return verified ? { name } : match;
        });
    if (saved.name !== name) fail('save-unconfirmed');
    return verified;
}

// ST has no exclusive-create route. Use a fresh suffix even for apparently
// free names and check both the registry and server again just before saving.
function copyName(name) {
    const nonce = crypto.getRandomValues(new Uint32Array(3));
    const suffix = ' (' + Array.from(nonce, n => n.toString(16).padStart(8, '0')).join('') + ')';
    const encoder = new TextEncoder();
    let stem = '';
    for (const char of name) {
        if (encoder.encode(stem + char + suffix + '.json').length > 255) break;
        stem += char;
    }
    return stem.trimEnd() + suffix;
}

async function diskWorld(ctx, name, signal) {
    const list = await request(ctx, '/api/worldinfo/list', {}, 'json', signal);
    const present = exists(list.map(item => item.file_id), name);
    const data = present ? await request(ctx, '/api/worldinfo/get', { name }, 'json', signal) : null;
    if (present && !data?.entries) fail('unavailable');
    return data;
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

async function saveCard(ctx, adapters, avatar, body, candidate, old, occupied) {
    const create = !old;
    return writeRequest(ctx, adapters, create ? '/api/characters/import' : '/api/characters/edit', body,
        create ? 'json' : 'empty', async signal => {
            const list = await request(ctx, '/api/characters/all', {}, 'json', signal);
            const names = list.map(row => row.avatar);
            if (!exists(names, avatar)) {
                // Import may have allocated an unexpected suffix.
                if (!create || names.some(name => !occupied.has(fold(name)))) return;
                return false;
            }
            const key = { avatar_url: avatar };
            const stored = await request(ctx, '/api/characters/get', key, 'json', signal);
            const bytes = await request(ctx, '/api/characters/export', { ...key, format: 'png' }, 'bytes', signal);
            if (stored.avatar !== avatar || (old && (stored.chat !== old.chat || favorite(stored) !== old.fav))) return;
            const file = body.get('avatar');
            if (pack.sameValue(authoredData(stored), authoredData(candidate)) &&
                (!file || await samePortrait(bytes, new Uint8Array(await file.arrayBuffer())))) return { file_name: stem(avatar) };
            if (old && sameBytes(bytes, old.bytes) && pack.sameValue(stored.data, old.data)) return false;
        });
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

function registered({ indices, presets }, name) {
    return indices && Object.hasOwn(indices, name) ? presets?.[indices[name]] : undefined;
}

// ST 1.20.2 publishes the binding flag as the fourth settingsToUpdate
// column. Use its standard connection fields only when that table is absent.
const customFields = ['custom_url', 'custom_model', 'custom_include_headers', 'custom_include_body',
    'custom_exclude_body', 'custom_prompt_post_processing'];
const presetConnectionKeys = new Set([...customFields, 'chat_completion_source', 'openai_token_limit_parameter',
    'openai_model', 'claude_model', 'openrouter_model', 'ai21_model', 'mistralai_model', 'cohere_model',
    'perplexity_model', 'groq_model', 'chutes_model', 'siliconflow_model', 'siliconflow_endpoint',
    'minimax_model', 'minimax_endpoint', 'electronhub_model', 'nanogpt_model', 'deepseek_model', 'aimlapi_model',
    'xai_model', 'pollinations_model', 'pollinations_endpoint', 'moonshot_model', 'fireworks_model', 'cometapi_model',
    'google_model', 'vertexai_model', 'zai_model', 'zai_endpoint', 'workers_ai_model', 'azure_openai_model',
    'reverse_proxy', 'proxy_password',
    'group_models', 'sort_models', 'show_external_models', 'bypass_status_check', 'openrouter_use_fallback',
    'openrouter_providers', 'openrouter_quantizations', 'openrouter_allow_fallbacks', 'openrouter_middleout',
    'nanogpt_provider', 'nanogpt_payg_override', 'vertexai_auth_mode', 'vertexai_region', 'vertexai_express_project_id',
    'azure_base_url', 'azure_deployment_name', 'azure_api_version', 'workers_ai_account_id']);
// These additional live fields need protection even though ST does not
// apply them from the preset. They can differ from the saved device data.
const localConnectionKey = key => presetConnectionKeys.has(key) || /_(model|endpoint)$/.test(key) ||
    ['additional_parameters', 'custom_provider_state', 'custom_provider_id'].includes(key);
const bound = (ctx, live, openai) => (live?.bind_preset_to_connection ?? ctx.bind_preset_to_connection ??
    openai?.oai_settings?.bind_preset_to_connection ?? openai?.bind_preset_to_connection) === true;

function connectionSnapshot(live, openai) {
    const fields = new Set();
    for (const [key, mapping] of Object.entries(openai?.settingsToUpdate ?? {})) {
        if (mapping?.[3] === true) fields.add(mapping[1] ?? key);
    }
    const entries = Object.entries(live).filter(([key]) => fields.has(key) || localConnectionKey(key));
    return structuredClone(Object.fromEntries(entries));
}

function customProvider(ctx, live, openai) {
    const source = live?.chat_completion_source ?? ctx.chat_completion_source ?? openai?.oai_settings?.chat_completion_source;
    const state = live?.custom_provider_state ?? ctx.custom_provider_state ?? openai?.oai_settings?.custom_provider_state;
    const id = openai?.getActiveCustomProviderId?.() ?? ctx.customProviders?.active?.() ??
        state?.active?.provider?.id ?? live?.custom_provider_id ?? ctx.custom_provider_id;
    if (id != null && id !== '') return id;
    if (openai?.isCustomProviderActive?.() || ctx.isCustomProviderActive?.()) return source || true;
    if (source === 'custom') {
        // In 1.20.2 manual Custom also has a state object, with a null provider.
        return state && (!Object.hasOwn(state, 'active') || (state.active && state.active.provider !== null)) ? source : null;
    }
    return source && ctx.customProviders?.get?.(source) ? source : null;
}

function transitioning(adapters) {
    return adapters.openai?.isCustomConnectionTransition?.() === true || adapters.isCustomConnectionTransition?.() === true;
}

const samplingAliases = {
    temperature: 'temp_openai', frequency_penalty: 'freq_pen_openai', presence_penalty: 'pres_pen_openai',
    top_p: 'top_p_openai', top_k: 'top_k_openai', top_a: 'top_a_openai', min_p: 'min_p_openai',
    repetition_penalty: 'repetition_penalty_openai', openai_max_tokens: 'openai_max_tokens',
    openai_max_context: 'openai_max_context', seed: 'seed', n: 'n',
};

// Only compare preset fields that ST applies. In particular, vendor-only
// metadata need not appear in oai_settings, and unbound models can differ.
function matchesPreset(live, expected, openai, includeConnection) {
    if (!expected || !Array.isArray(live?.prompts) || !pack.sameValue(live.prompts, expected.prompts)) return false;
    // ST keeps the current order when omitted, but always replaces extensions.
    if (Object.hasOwn(expected, 'prompt_order') && !pack.sameValue(live.prompt_order, expected.prompt_order)) return false;
    if (!pack.sameValue(live.extensions || {}, expected.extensions || {})) return false;
    const settings = openai?.settingsToUpdate;
    const mapped = openai?.getChatCompletionPreset?.(live) ?? {};
    for (const [key, value] of Object.entries(expected)) {
        if (key === 'prompts' || key === 'prompt_order' || key === 'extensions') continue;
        const mapping = settings && Object.hasOwn(settings, key) ? settings[key] : undefined;
        if (settings ? mapping?.[3] === true : presetConnectionKeys.has(key)) {
            if (includeConnection && !pack.sameValue(live[mapping?.[1] ?? key], value)) return false;
        } else if (!mapping && localConnectionKey(key)) {
            continue;
        } else if (Object.hasOwn(mapped, key)) {
            if (!pack.sameValue(mapped[key], value)) return false;
        } else if (mapping || Object.hasOwn(samplingAliases, key) || Object.hasOwn(live, key)) {
            const field = mapping?.[1] ?? samplingAliases[key];
            if (!pack.sameValue(live[field && Object.hasOwn(live, field) ? field : key], value)) return false;
        }
    }
    return true;
}

function cleanPreset(ctx, registry, expected, openai) {
    const { current, live } = registry;
    if (!current || !expected || (live?.preset_settings_openai && live.preset_settings_openai !== current)) return false;
    try {
        return matchesPreset(live, expected, openai, bound(ctx, live, openai));
    } catch { return false; }
}

function overwriteSlot(registry, name) {
    const { names, indices, current, live } = registry;
    if (live?.preset_settings_openai === name && current !== name) fail('stale');
    if (!exists(names, name)) return undefined;
    const index = indices?.[name];
    if (!Object.hasOwn(indices, name) || !registered(registry, name) ||
        Object.values(indices).filter(value => String(value) === String(index)).length !== 1) fail('stale');
    return registered(registry, name);
}

function reviewOverwrite(ctx, adapters, disk, name, incoming) {
    try {
        const original = storedPreset(disk, name);
        if (!original) return { reason: 'packNoOriginal' };
        const registry = presetRegistry(ctx);
        const active = registry.current === name;
        const saved = overwriteSlot(registry, name);
        if (active && transitioning(adapters)) return { reason: 'connection-transition' };
        if (active && (!saved || !cleanPreset(ctx, registry, original, adapters.openai))) {
            return { reason: 'preset-dirty' };
        }
        const restored = pack.restorePresetDeviceFields(original, incoming);
        return { original, active, saved: structuredClone(saved), sizes: pack.presetSizes(name, restored) };
    } catch (error) {
        const reason = error.code === 'size' ? 'packOverwriteSize' :
            error.code === 'unalignable-device-fields' ? error.code : 'packUntrusted';
        return { reason };
    }
}

function checkOverwrite(ctx, adapters, name, review) {
    const registry = presetRegistry(ctx);
    if (review.active !== (registry.current === name) || !pack.sameValue(overwriteSlot(registry, name), review.saved) ||
        (review.active && (transitioning(adapters) || !cleanPreset(ctx, registry, review.original, adapters.openai)))) fail('stale');
}

function activationChoice(manager, name) {
    if (typeof manager?.findPreset !== 'function' || typeof manager.selectPreset !== 'function') fail('activate-unavailable');
    let value;
    try { value = manager.findPreset(name); }
    catch { fail('activate-unavailable'); }
    if (value === undefined || value === null || value === '') fail('activate-unavailable');
    if (manager.select) {
        const select = manager.select;
        const options = Array.from(select.options ?? select[0]?.options ?? select.querySelectorAll?.('option') ?? []);
        const matches = options.filter(option => (option.textContent ?? option.text) === name);
        if (matches.length !== 1 || matches[0].disabled || String(matches[0].value) !== String(value) ||
            options.filter(option => String(option.value) === String(value)).length !== 1) fail('activate-unavailable');
    }
    return value;
}

function verifiedActivation(ctx, adapters, receipt, before) {
    const { openai } = adapters, { name, data } = receipt;
    const registry = presetRegistry(ctx), { live, current } = registry;
    if (current !== name || (live?.preset_settings_openai && live.preset_settings_openai !== name) ||
        transitioning(adapters) || !pack.sameValue(registered(registry, name), data) ||
        bound(ctx, live, openai) !== before.bound || !matchesPreset(live, data, openai, before.bound)) return false;
    if (before.provider != null && (customProvider(ctx, live, openai) !== before.provider ||
        before.connection.chat_completion_source !== live.chat_completion_source)) return false;
    return before.bound
        ? pack.sameValue(before.connection.additional_parameters, live.additional_parameters)
        : pack.sameValue(before.connection, connectionSnapshot(live, openai));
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
            reserve(name) {
                let set = api.getSetByName(name);
                if (!set) {
                    set = QuickReplySet.from({ version: 2, name });
                    QuickReplySet.list.push(set);
                }
                // Native context links resolve names in QuickReply.from().
                // Reserve every successfully saved set before binding links,
                // including forward references and cycles between sets.
                return async source => {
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
        reserve: () => async source => {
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
    const data = await diskWorld(ctx, name);
    const local = cache ? cache.get(name) : data && ctx.loadWorldInfo ? await ctx.loadWorldInfo(name) : undefined;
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

async function readSprite(ctx, image, folders, signal) {
    const folder = image.character;
    if (!folders.has(folder)) folders.set(folder, request(ctx, '/api/sprites/get?name=' + encodeURIComponent(folder), undefined, 'json', signal));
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
    return { filename, bytes: await request(ctx, url, undefined, 'bytes', signal) };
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

async function writeSprite(host, image, old, ready, adapters) {
    const spriteName = stem(image.name);
    const fields = { name: image.character, spriteName, label: spriteName.split(/[-.]/)[0] || spriteName };
    const upload = (file, filename) => writeRequest(ready(), adapters, '/api/sprites/upload', form(file, fields, filename),
        'json', async signal => {
            const current = await readSprite(host, image, new Map(), signal);
            if (sameSprite(current, { filename, bytes: file.bytes ?? pack.bytes(file) })) return true;
            return sameSprite(current, old) ? false : undefined;
        });
    try { await upload(image, image.name); }
    catch (error) {
        if (!old || ['busy', 'payload-too-large', 'request-timeout', 'save-unconfirmed'].includes(error.code)) throw error;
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
    let listener;
    try {
        if (!ctx.getRequestHeaders || (!save && (!event || !bus?.on || !bus.removeListener))) fail('save-failed');
        for (const key of fields) settings[key] = structuredClone(next[key]);
        progress();
        try {
            await timed(adapters.saveTimeout ?? 10000, () => save ? save.call(ctx) : new Promise(resolve => {
                listener = resolve;
                bus.on(event, listener);
                ctx.saveSettingsDebounced();
            }));
        } catch (error) {
            // A missing native save event is not proof that the write failed.
            if (!['AbortError', 'TimeoutError'].includes(error.name)) throw error;
        }
        let stored;
        try {
            const { settings: raw } = await timed(adapters.readbackTimeout ?? 10000,
                signal => request(ctx, '/api/settings/get', {}, 'json', signal));
            stored = (typeof raw === 'string' ? JSON.parse(raw) : raw)?.extension_settings;
            if (!stored) fail('save-unconfirmed');
        } catch { fail('save-unconfirmed'); }
        if (!fields.every(key => sameSetting(key, stored[key], next[key]) && sameSetting(key, settings[key], next[key]))) {
            fail('save-failed');
        }
    } catch (error) {
        // A concurrent editor owns any changes made while saving. Roll back
        // only our own unchanged values so a fresh preview can retry the save.
        for (const [key, value] of previous) {
            if (sameSetting(key, settings[key], next[key])) {
                if (value === undefined) delete settings[key];
                else settings[key] = value;
            }
        }
        fail(error?.code === 'save-unconfirmed' ? 'save-unconfirmed' : 'save-failed');
    } finally {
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
async function followStickerSuffix(ready, target, avatar, saved, adapters) {
    const scripts = remapStickers(target.scope.scripts, { ...target, avatar });
    if (pack.sameValue(scripts, target.scope.scripts)) return;
    const current = await readCharacter(ready(), avatar, new Set());
    if (!current || current.chat !== saved.chat || current.fav !== favorite(saved) || current.create_date !== saved.create_date ||
        !pack.sameValue(current.data, saved.data) || !pack.sameValue(authoredData(current.card), authoredData(saved))) fail('stale');
    const updated = pack.mergeCard(current.card, { data: { extensions: { regex_scripts: scripts } } });
    const scope = { ...target.scope, scripts };
    pack.checkStickerScope(scope, updated);
    if (scope.manual !== target.scope.manual) fail('stale');
    await saveCard(ready(), adapters, avatar, editCharacter(null, avatar, current, updated), updated, current);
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
            const current = (await quickRegistry(ctx, adapters)).read(await target.replies.get(row.name).load());
            return current && pack.sameValue(current.stored, current.incoming);
        }
        const image = sprites.get(row);
        const character = spriteFolder(target, image.character);
        const stored = await readSprite(ctx, { ...image, character }, cache);
        return stored?.filename === image.name && sameBytes(stored.bytes, pack.bytes(await target.item(image)));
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
        for (const row of failed) row.outcome = issue.code;
        result.errors.push({ name: failed.map(itemName).join(', '), ...issue });
    }
}

// Only a ticket issued by this importer has a worker, a private manifest and
// an active generation. Neither the handle nor the RPC transport enters the UI.
function packSession(worker, signal, invalidate) {
    const requests = new Map();
    let handle, serial = 0, closed = false;
    function dispose() {
        if (closed) return;
        closed = true;
        invalidate();
        signal?.removeEventListener('abort', dispose);
        globalThis.removeEventListener?.('pagehide', dispose);
        try { if (handle) worker.postMessage({ op: 'dispose', handle }); }
        catch { /* A crashed worker has no remaining source to release. */ }
        worker.terminate();
        for (const { reject } of requests.values()) reject(Object.assign(Error('stale'), { code: 'stale' }));
        requests.clear();
    }
    worker.onmessage = ({ data }) => {
        const rpc = requests.get(data.id);
        if (!rpc) return;
        requests.delete(data.id);
        if (data.error) {
            rpc.reject(Object.assign(Error(data.error), { code: data.error }));
            dispose();
        } else rpc.resolve(data.value);
    };
    worker.onerror = worker.onmessageerror = dispose;
    globalThis.addEventListener?.('pagehide', dispose);
    signal?.addEventListener('abort', dispose, { once: true });
    function call(op, args) {
        if (closed || signal?.aborted) fail('stale');
        return new Promise((resolve, reject) => {
            const id = ++serial;
            requests.set(id, { resolve, reject });
            worker.postMessage({ id, op, handle, ...args });
        });
    }
    return {
        async open(file) {
            const response = await call('open', { file });
            handle = response.handle;
            if (closed || !handle) fail('stale');
            this.summary = response.summary;
        },
        get: item => call('get', { key: item.key }),
        async release(item) {
            // Termination releases every key. A failed cleanup must stop
            // further writes without discarding already recorded outcomes.
            if (closed || signal?.aborted) return;
            try { await call('release', { key: item.key }); }
            catch { dispose(); }
        },
        check() { if (closed) fail('stale'); },
        dispose,
    };
}

export function createImporter(getContext, isBusy, adapters = {}) {
    const pending = new WeakMap();
    const sessions = new WeakMap();
    const savedPresets = new WeakMap();
    async function open(file, signal) {
        if (file.size > pack.maxBytes) fail('size');
        if (signal?.aborted) fail('stale');
        const worker = adapters.createWorker?.() ?? new Worker(new URL('./pack-worker.js', import.meta.url));
        const session = packSession(worker, signal, () => {
            if (session.plan) pending.delete(session.plan);
            session.plan = null;
        });
        try {
            await session.open(file);
            const ticket = { summary: structuredClone(session.summary) };
            sessions.set(ticket, session);
            return ticket;
        } catch (error) {
            session.dispose();
            throw error;
        }
    }
    function dispose(ticket) {
        sessions.get(ticket)?.dispose();
        sessions.delete(ticket);
    }
    let applying = false;
    function activeContext(session) {
        session?.check();
        const ctx = getContext();
        if (adapters.isGenerating?.() || isBusy() || ctx.isChatSaving === true || ctx.isGenerating === true ||
            (typeof ctx.isGenerating === 'function' && ctx.isGenerating())) fail('busy');
        return ctx;
    }
    function reviewed(plan) {
        const record = pending.get(plan);
        if (!record) fail('stale');
        record.session?.check();
        return record;
    }
    function targets() {
        const { names, current } = presetRegistry(getContext());
        return { names, current };
    }

    async function preview(input, options) {
        const session = sessions.get(input);
        // Retain the v1 parsed-document API for hosts without a file picker.
        // A copied ticket, raw v2 object or expired plan is never a capability.
        if (!session && (input?.format !== pack.format || 'summary' in input || 'chatPresets' in input)) fail('stale');
        if (session?.reviewing || session?.writing) fail('stale');
        try {
            session?.check();
            if (session?.plan) pending.delete(session.plan);
            if (session) session.reviewing = true;
            const plan = await review(session ? { ...session.summary } : structuredClone(input), session, options);
            session?.check();
            if (session) session.plan = plan;
            return plan;
        } catch (error) {
            if (session) dispose(input);
            throw error;
        } finally { if (session) session.reviewing = false; }
    }
    async function review(source, session, { mode = 'inject', target = targets().current } = {}) {
        const ready = () => activeContext(session);
        const ctx = ready();
        const item = entry => session ? session.get(entry) : entry;
        if (source.expressionConfig) source.expressionConfig = await item(source.expressionConfig);
        if (source.quickReplyBindings) source.quickReplyBindings = await item(source.quickReplyBindings);
        const items = [], jobs = [], folders = new Map();
        async function add(type, names, { read, diff, write, check, folder, equal = pack.sameValue, warning, release }) {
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
                jobs.push({ rows, before, read, write, equal, check, folder, release });
            } catch (error) {
                const { code, message } = errorInfo(error);
                for (const row of rows) Object.assign(row, { error: code, message });
            }
            return rows[0];
        }

        const character = source.character;
        const resources = { original: character?.stem, images: [], replies: new Map(), item };
        let upload;
        // Only a card and its associated settings can require a joint merge.
        // Drop this temporary working set between the review and the write.
        async function prepare() {
            if (session && session.summary.regexScripts) {
                source.regexScripts = [];
                for (const entry of session.summary.regexScripts) source.regexScripts.push(await item(entry));
            }
            if (!character) return;
            const image = await item(character);
            upload = { mime: image.mime, bytes: pack.bytes(image) };
            if (source.expressions?.length) {
                const prepared = pack.scopeStickers(upload.bytes, source.regexScripts, source.expressions);
                source.regexScripts = prepared.regex;
                resources.scope = prepared.scope;
                upload.bytes = prepared.bytes;
            }
            resources.incoming = pack.cardData(upload.bytes);
        }
        await prepare();
        const extended = !!(source.expressionConfig || source.quickReplyBindings || resources.scope || source.regexScripts?.some(stickerScript));
        if (character) {
            const avatar = character.stem + '.png';
            const occupied = new Set();
            const authorized = resources.isAuthorized = host => host.extensionSettings?.character_allowed_regex?.includes(avatar) === true;
            resources.avatar = avatar;
            resources.character = await add('character', [character.name], {
                folder: character.stem,
                read: host => readCharacter(host, avatar, occupied),
                async diff(old) {
                    await verifyImage(avatar, upload, upload.bytes);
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
                    const body = old ? editCharacter(upload, avatar, old, resources.candidate) : form(upload, { file_type: 'png' }, avatar);
                    const reply = await saveCard(host, adapters, avatar, body, resources.candidate, old, occupied);
                    if (!old) {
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
                        if (actual !== avatar && resources.scope) await followStickerSuffix(ready, resources, actual, stored, adapters);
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
                    const incoming = await item(image);
                    await verifyImage(image.name, incoming);
                    checkSpritePath(ctx, resources, resolved(), old);
                    return [!old ? 'create' : old.filename === image.name && sameBytes(old.bytes, pack.bytes(incoming)) ? 'unchanged' : 'update'];
                },
                // There is no preview approval to replace an existing image
                // in a different directory chosen by the server.
                equal: (before, current) => folder() === image.character ? sameSprite(before, current) : current === null,
                async write(host, old) {
                    if (resources.isAuthorized && resources.isAuthorized(host) !== resources.authorized) fail('stale');
                    checkSpritePath(host, resources, resolved(), old);
                    row.name = folder() + '/' + image.name;
                    return writeSprite(host, { ...await item(image), character: folder() }, old, ready, adapters);
                },
            });
            if (extended && resources.character?.state === 'create' && row.state === 'unchanged' &&
                fold(image.character) === fold(resources.original)) row.conditional = true;
            resources.images.push({ row, image });
        }
        for (const entry of source.worldBooks ?? []) {
            const { name } = entry;
            const cache = adapters.worldInfoCache;
            await add('world', [name], {
                release: session && (() => session.release(entry)),
                read: host => readWorld(host, name, cache),
                diff: async old => [state(old, (await item(entry)).data)],
                async write(host, old) {
                    const { data } = await item(entry);
                    await writeRequest(ready(), adapters, '/api/worldinfo/edit', { name, data }, 'json',
                        async signal => observed(await diskWorld(host, name, signal), data, old));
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
        for (const entry of source.quickReplySets ?? []) {
            const { name } = entry;
            const bound = source.quickReplyBindings?.sets.includes(name);
            async function load() {
                const set = await item(entry);
                if (set.color === '' && bound) set.color = 'transparent';
                return set;
            }
            const row = await add('quick', [name], {
                warning: ctx.extensionSettings?.quickReplyV2?.isEnabled === false &&
                    !(source.quickReplyBindings?.enableExtension && bound)
                    ? 'quick-unavailable' : undefined,
                async read(host) {
                    const current = (await quickRegistry(host, adapters)).read(await load());
                    return { stored: current?.stored, state: state(current?.stored, current?.incoming) };
                },
                diff: old => [old.state],
                equal: (a, b) => pack.sameValue(a?.stored, b?.stored),
                async write(host, old) {
                    const set = await load();
                    await writeRequest(ready(), adapters, '/api/quick-replies/save', set, 'empty', async signal => {
                        const { quickReplyPresets: list } = await request(host, '/api/settings/get', {}, 'json', signal);
                        if (!Array.isArray(list)) fail('unavailable');
                        const found = exists(list.map(item => item.name), name);
                        const stored = found ? quickSnapshot(list.find(item => item.name === name)) : undefined;
                        return observed(stored, quickSnapshot(set), old.stored);
                    });
                    return async () => {
                        const activate = (await quickRegistry(host, adapters)).reserve(name);
                        return async () => {
                            const incoming = await load();
                            await activate(incoming);
                            const fresh = await quickRegistry(getContext(), adapters);
                            const check = fresh.read(incoming);
                            if (!check || !pack.sameValue(check.stored, check.incoming)) fail('refresh-failed');
                        };
                    };
                },
            });
            resources.replies.set(name, { row, load });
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
                async diff(old) {
                    const states = [];
                    for (const entry of group) {
                        // A protected marker in one source must not prevent
                        // selection of other presets for the same target.
                        try { states.push(state(old?.data, merge(old, [await item(entry)]))); }
                        catch (error) {
                            const { code, message } = errorInfo(error);
                            states.push({ error: code, message });
                        }
                    }
                    return states;
                },
                check(old, indices) {
                    const selection = indices.map(i => group[i]);
                    const seen = new Map(), duplicate = new Set(), affected = new Set();
                    for (const [index, entry] of selection.entries()) {
                        const ids = entry.blocks.map(block => block.stIdentifier ?? block.id).concat(entry.disabledIdentifiers ?? []);
                        for (const id of ids.map(String)) {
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
                release: session && (async () => {
                    for (const entry of group) await session.release(entry);
                }),
                async write(host, old, indices) {
                    const selection = [];
                    for (const i of indices) {
                        const entry = await item(group[i]);
                        if (session && mode === 'inject') delete entry.data;
                        selection.push(entry);
                    }
                    const preset = merge(old, selection);
                    await savePreset(ready(), adapters, name, preset, old?.saved ?? old?.data ?? null);
                    return () => registerPreset(getContext, adapters.openai, name, preset, old);
                },
            });
        }
        // Keep only the originals needed for an explicitly requested overwrite.
        // The preview read never authorizes a write without a fresh server read.
        let disk;
        const receipts = new Map();
        resources.presetModes = new Map();
        for (const entry of source.chatPresets ?? []) {
            const copy = copyName(entry.name);
            let overwrite, copySizes;
            const row = await add('chatPreset', [copy], {
                read: () => null,
                async diff() {
                    disk ??= timed(adapters.readbackTimeout ?? 10000, signal => diskPresets(ctx, signal));
                    const stored = await disk;
                    if (exists(stored.names, copy) || readPreset(ctx, adapters.openai, copy)) fail('stale');
                    const { data, globalRegexRefs = [] } = await item(entry);
                    copySizes = pack.presetSizes(copy, data);
                    overwrite = reviewOverwrite(ready(), adapters, stored, entry.name, data);
                    const hasScripts = [data, data.extensions].some(source => Object.keys(source ?? {}).some(key =>
                        /^(?:regex_scripts|tavern_?helper(?:_scripts|_console)?|transam_console|scripts)$/i.test(key)));
                    return [{ state: 'create', mode: 'copy', originalName: entry.name, sizes: copySizes,
                        globalRegexRefs, hasScripts, canOverwrite: !overwrite.reason, overwriteReason: overwrite.reason }];
                },
                async write(host) {
                    const { name, key, mode } = row;
                    const replacing = mode === 'overwrite';
                    const { data: incoming } = await item(entry);
                    const data = replacing ? pack.restorePresetDeviceFields(overwrite.original, incoming) : incoming;
                    let prior;
                    try {
                        prior = await timed(adapters.readbackTimeout ?? 10000, signal => diskPreset(host, name, signal));
                        if (replacing) {
                            if (!pack.sameValue(prior, overwrite.original)) fail('stale');
                            checkOverwrite(ready(), adapters, name, overwrite);
                        } else if (prior || readPreset(ready(), adapters.openai, name)) fail('stale');
                    } catch (error) {
                        if (error.code === 'busy') throw error;
                        fail('stale');
                    }
                    const verified = await savePreset(ready(), adapters, name, data, prior);
                    if (!verified) {
                        let stored;
                        try { stored = await timed(adapters.readbackTimeout ?? 10000, signal => diskPreset(host, name, signal)); }
                        catch { fail('save-unconfirmed'); }
                        if (!pack.sameValue(stored, data)) fail('save-unconfirmed');
                    }
                    return async () => {
                        try {
                            if (replacing) checkOverwrite(getContext(), adapters, name, overwrite);
                            else if (readPreset(getContext(), adapters.openai, name)) fail('refresh-failed');
                            // Passing no active merge target deliberately leaves live settings alone.
                            await registerPreset(getContext, adapters.openai, name, data, null);
                        } catch { fail('refresh-failed'); }
                        const { current } = presetRegistry(getContext());
                        receipts.set(key, { name, data, current, previous: replacing && overwrite.active ? prior : null });
                    };
                },
                release: () => session.release(entry),
            });
            if (!row.error) resources.presetModes.set(row.key, choice => {
                if (choice === 'overwrite') {
                    if (overwrite.reason) fail(overwrite.reason);
                    Object.assign(row, { mode: choice, state: 'update', name: entry.name, sizes: overwrite.sizes });
                } else if (choice === 'copy') {
                    Object.assign(row, { mode: choice, state: 'create', name: copy, sizes: copySizes });
                } else fail('invalid-preset');
                return structuredClone(row);
            });
        }
        disk = null;
        // Keep the v1.10 preview order. Save settings only after every
        // selected asset, including cyclic Quick Reply links, has settled.
        if (settings) jobs.push(settings);
        dependencies(resources, settings, items, source);
        if (session) {
            source.regexScripts = upload = resources.scope = resources.incoming = resources.candidate = undefined;
            resources.prepare = async () => {
                await prepare();
                if (!character || resources.character.error) return;
                resources.candidate = resources.saved ? pack.mergeCard(resources.saved.card, resources.incoming) : resources.incoming;
                pack.checkStickerScope(resources.scope, resources.candidate);
            };
        }
        ready();
        const plan = { items: structuredClone(items) };
        pending.set(plan, { jobs, resources, session });
        if (resources.presetModes.size) savedPresets.set(plan, receipts);
        const selected = items.map(row => row.key);
        for (const issue of conflicts(plan, selected)) {
            for (const row of plan.items) {
                if (issue.keys.includes(row.key)) Object.assign(row, { action: row.state, state: 'conflict' });
            }
        }
        return plan;
    }

    function selection(plan, selected) {
        const { jobs } = reviewed(plan);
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
        const target = reviewed(plan).resources;
        if (!target?.character?.replaceCard) fail('stale');
        target.confirmed = confirmed === true;
    }

    function setChatPresetMode(plan, key, mode) {
        const setMode = reviewed(plan).resources.presetModes.get(key);
        if (!setMode) fail('stale');
        const row = setMode(mode);
        const item = plan.items.find(item => item.key === key);
        if (item) Object.assign(item, row);
        return row;
    }

    function activationTarget(receipt, receipts) {
        const { name, data } = receipt, { openai } = adapters;
        const ctx = activeContext();
        if (transitioning(adapters)) fail('connection-transition');
        const registry = presetRegistry(ctx), { manager, current, live } = registry;
        if (!manager) fail('activate-unavailable');
        if (current !== receipt.current || (live?.preset_settings_openai && live.preset_settings_openai !== current)) fail('stale');
        if (!pack.sameValue(registered(registry, name), data)) fail('stale');
        const provider = customProvider(ctx, live, openai);
        const bind = bound(ctx, live, openai);
        if (bind && provider != null && [...customFields, 'chat_completion_source'].some(key =>
            Object.hasOwn(data, key) && !pack.sameValue(data[key], live?.[key]))) fail('custom-provider-conflict');
        // Saving over the selected preset changes its registry entry, never
        // its live values. Until activation those still belong to the old file.
        const replaced = [...receipts.values()].find(item => item.name === current && item.previous);
        if (replaced && !pack.sameValue(registered(registry, current), replaced.data)) fail('stale');
        const baseline = replaced?.previous ?? registered(registry, current);
        if (!cleanPreset(ctx, registry, baseline, openai)) fail('preset-dirty');
        return { live, provider, bound: bind, manager, value: activationChoice(manager, name) };
    }

    async function activatePreset(plan, key) {
        const receipts = savedPresets.get(plan), receipt = receipts?.get(key);
        if (!receipt) fail('stale');
        if (applying) fail('busy');
        applying = true;
        try {
            activationTarget(receipt, receipts);
            let stored;
            try {
                stored = await timed(adapters.readbackTimeout ?? 10000, signal => diskPreset(getContext(), receipt.name, signal));
            } catch { fail('stale'); }
            if (!pack.sameValue(stored, receipt.data)) fail('stale');
            // Disk reads yield to user edits and to other extensions.
            const { manager, value, provider, bound, live } = activationTarget(receipt, receipts);
            const before = { connection: connectionSnapshot(live, adapters.openai), provider, bound };
            receipts.delete(key);
            try {
                await manager.selectPreset(value);
                if (adapters.openai?.getPresetApplicationPromise) await adapters.openai.getPresetApplicationPromise();
                else await manager.getPresetApplicationPromise?.();
                if (!verifiedActivation(getContext(), adapters, receipt, before)) fail('activate-unverified');
            } catch { fail('activate-unverified'); }
            for (const other of receipts.values()) other.current = receipt.name;
            return 'packActivated';
        } finally { applying = false; }
    }

    function blockedItems(plan, selected) {
        const target = reviewed(plan).resources;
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
        const { session } = reviewed(plan);
        activeContext(session);
        if (applying) fail('busy');
        if (session) session.writing = true;
        try { return await commit(plan, selected, onProgress, onResults); }
        finally { session?.dispose(); }
    }
    async function commit(plan, selected, onProgress, onResults) {
        const keys = new Set(selected);
        const groups = selection(plan, keys);
        const { resources, session, jobs } = reviewed(plan);
        const ready = () => activeContext(session);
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
            if (cardGroup || settings) await resources.prepare?.();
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
                            if (savedImage?.filename !== image.name || !sameBytes(savedImage.bytes, pack.bytes(await resources.item(image)))) fail('scope-skipped');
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
                    for (const i of indices) job.rows[i].outcome = issue.code;
                    result.errors.push({ name, ...issue });
                } finally { await job.release?.(); }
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
            const ctx = getContext();
            const active = ctx.groupId == null && ctx.characters?.[ctx.characterId]?.avatar;
            const refreshSprites = active && active === resources.avatar && resources.images.some(({ row }) => row.outcome === 'packApplied');
            onResults?.(jobs.flatMap(job => job.rows.filter(row => !row.error && (row.state !== 'unchanged' || row.conditional))
                .map(row => ({ ...row, outcome: row.outcome ?? 'packSkipped' }))),
                { refreshSprites, quickEnabled: ctx.extensionSettings?.quickReplyV2?.isEnabled });
        } finally { applying = false; }
        return result;
    }
    return { open, dispose, targets, preview, conflicts, confirmReplacement, setChatPresetMode, blockedItems, apply, activatePreset };
}
