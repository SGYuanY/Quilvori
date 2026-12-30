/* Generated from the chat preset formats, history and synchronization modules. */
(() => {
  'use strict';
"use strict";
// Native Chat Completion documents. The same decoder runs before the store
// loads, in backup workers and in the desktop process without a renderer.
var TAChatPresets;
(function (TAChatPresets) {
    const app = globalThis;
    TAChatPresets.SYSTEM_MARKER_IDS = Object.freeze(['worldInfoBefore', 'personaDescription', 'charDescription',
        'charPersonality', 'scenario', 'worldInfoAfter', 'dialogueExamples', 'chatHistory']);
    TAChatPresets.BUILTIN_EDITABLE_IDS = Object.freeze(['main', 'nsfw', 'jailbreak', 'enhanceDefinitions']);
    const reserved = new Set(['id', 'schemaVersion', 'meta', 'rawParams', 'prompts', 'prompt_order']);
    const text = (v) => typeof v === 'string';
    const strings = (v) => Array.isArray(v) && v.every(text);
    const object = (v) => v !== null && typeof v === 'object' &&
        !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]';
    TAChatPresets.isId = (v) => text(v) ? !!v.trim() : Number.isSafeInteger(v);
    TAChatPresets.sameId = (a, b) => app.TAStore?.sameId(a, b) ??
        (TAChatPresets.isId(a) && TAChatPresets.isId(b) && String(a) === String(b));
    function uid(prefix) {
        return app.TAStore?.uid(prefix) ?? prefix + '_' + (app.crypto?.randomUUID?.() ??
            Date.now().toString(36) + '_' + Math.random().toString(36).slice(2));
    }
    TAChatPresets.uid = uid;
    function invalid(field) {
        const key = '提示词预设字段格式无效';
        throw Object.assign(Error(app.TAI18n?.t(key) ?? key), { presetField: field });
    }
    const pem = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
    const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
    // Normalize only for classification. All retained keys keep their spelling.
    function privateField(key) {
        if (unsafe.has(key))
            return 'unsafe_key';
        if (pem.test(key))
            return 'private_key';
        const k = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        if (/(?:^|_)tokens$/.test(k) || /^(?:token_padding|token_budget|tokenizer|token_count|(?:bos|eos|pad|stop)_token)$/.test(k))
            return;
        if (/(?:^|_)(?:reverse_proxy|proxy|proxy_url|custom_url|api_url|base_url|api_base|endpoint)$/.test(k))
            return 'proxy';
        if (/(?:^|_)headers?$/.test(k))
            return 'headers';
        if (/(?:^|_)model(?:_?id)?$/.test(k) || k === 'chat_completion_source')
            return 'model';
        if (/^custom_(?:include|exclude)_body$/.test(k))
            return 'request_body';
        if (/(?:^|_)(?:api_?key|secret|password|passwd|private_?key|access_key|secret_key|authorization|bearer|cookies?|service_?account|credentials?|token)$/.test(k) ||
            /(?:^|_)(?:api_?key|access_key|private_?key|service_?account|access_token|refresh_token)_(?:json|file|path|id|key|pem)$/.test(k))
            return 'credential';
    }
    // A rejected subtree is never visited for diagnostics. The report contains
    // field addresses only, even when a header value is itself a nested object.
    function scan(input, report) {
        const stack = new Set();
        function visit(value, path, depth) {
            if (depth > 256)
                invalid('depth');
            if (value === null || typeof value === 'boolean' || Number.isFinite(value))
                return value;
            if (text(value)) {
                if (!pem.test(value))
                    return value;
                if (!report)
                    invalid('private_key');
                report.push({ key: '', path, reason: 'private_key' });
                return '';
            }
            if (!Array.isArray(value) && !object(value) || stack.has(value))
                invalid('json');
            stack.add(value);
            let result;
            if (Array.isArray(value)) {
                const list = [];
                if (Object.keys(value).length !== value.length)
                    invalid('array');
                for (let i = 0; i < value.length; i++) {
                    const item = visit(value[i], report ? path + '[' + i + ']' : '', depth + 1);
                    if (report)
                        list.push(item);
                }
                result = list;
            }
            else {
                const out = {};
                for (const [key, child] of Object.entries(value)) {
                    const reason = privateField(key) ?? (text(child) && pem.test(child) ? 'private_key' : undefined);
                    const field = report && pem.test(key) ? '[redacted]' : key;
                    const address = report ? path + '.' + field : '';
                    if (reason) {
                        if (!report)
                            invalid('private');
                        report.push({ path: address, key: field, reason });
                        if (key === 'content' && reason === 'private_key')
                            out[key] = '';
                        continue;
                    }
                    const item = visit(child, address, depth + 1);
                    if (report)
                        out[key] = item;
                }
                result = out;
            }
            stack.delete(value);
            return result;
        }
        return visit(input, '$', 0);
    }
    function stripSensitiveFields(raw) {
        const stripped = [];
        return { sanitized: scan(raw, stripped), stripped };
    }
    TAChatPresets.stripSensitiveFields = stripSensitiveFields;
    function hasSensitiveData(value) {
        try {
            scan(value);
            return false;
        }
        catch {
            return true;
        }
    }
    TAChatPresets.hasSensitiveData = hasSensitiveData;
    const ownKeys = (row, allowed) => Object.keys(row).every(key => allowed.includes(key));
    const flag = (v) => typeof v === 'boolean';
    const timestamp = (v) => text(v) && Number.isFinite(Date.parse(v));
    function prompt(row) {
        return object(row) && TAChatPresets.isId(row.identifier) &&
            ['name', 'role', 'content'].every(k => !Object.hasOwn(row, k) || text(row[k])) &&
            ['marker', 'enabled', 'system_prompt', 'forbid_overrides'].every(k => !Object.hasOwn(row, k) || flag(row[k])) &&
            ['injection_position', 'injection_depth', 'injection_order'].every(k => !Object.hasOwn(row, k) || Number.isSafeInteger(row[k])) &&
            (!Object.hasOwn(row, 'injection_trigger') || strings(row.injection_trigger));
    }
    function scope(row) {
        return object(row) && TAChatPresets.isId(row.character_id) && Array.isArray(row.order) &&
            row.order.every(item => object(item) && TAChatPresets.isId(item.identifier) && (!Object.hasOwn(item, 'enabled') || flag(item.enabled)));
    }
    const unique = (values) => new Set(values.map(String)).size === values.length;
    function diagnose(value) {
        if (!object(value) || !ownKeys(value, ['id', 'name', 'schemaVersion', 'rawParams', 'prompts', 'prompt_order', 'meta']) ||
            value.schemaVersion !== 1 || !TAChatPresets.isId(value.id) || !text(value.name) || !value.name.trim())
            return ['document'];
        if (hasSensitiveData(value))
            return ['private'];
        if (!object(value.rawParams) || Object.keys(value.rawParams).some(k => reserved.has(k)))
            return ['rawParams'];
        if (!Array.isArray(value.prompts) || !value.prompts.every(prompt))
            return ['prompts'];
        const ids = new Set(value.prompts.map(p => String(p.identifier)));
        if (ids.size !== value.prompts.length)
            return ['prompts.identifier'];
        if (!Array.isArray(value.prompt_order) || !value.prompt_order.every(scope))
            return ['prompt_order'];
        const scopes = value.prompt_order.map(s => s.character_id);
        if (!unique(scopes))
            return ['prompt_order.character_id'];
        const m = value.meta;
        const refs = (list) => Array.isArray(list) && list.every(id => TAChatPresets.isId(id) && ids.has(String(id))) && unique(list);
        if (!object(m) || !ownKeys(m, ['tags', 'group', 'notes', 'lockedIdentifiers', 'noSendIdentifiers',
            'derivedFrom', 'activeScopeId', 'createdAt', 'updatedAt']) || !strings(m.tags) || !text(m.group) || !text(m.notes) ||
            !refs(m.lockedIdentifiers) || !refs(m.noSendIdentifiers) || !(m.derivedFrom === null || TAChatPresets.isId(m.derivedFrom)) ||
            !(m.activeScopeId === null || scopes.some(id => TAChatPresets.sameId(id, m.activeScopeId))) ||
            !timestamp(m.createdAt) || !timestamp(m.updatedAt))
            return ['meta'];
        return [];
    }
    TAChatPresets.diagnose = diagnose;
    function valid(value) {
        return !diagnose(value).length;
    }
    TAChatPresets.valid = valid;
    function importNativePreset(raw, options = {}) {
        const { sanitized, stripped } = stripSensitiveFields(raw);
        if (!object(sanitized))
            invalid('document');
        const { prompts, prompt_order = [], ...rawParams } = sanitized;
        const warnings = [];
        for (const key of reserved)
            if (Object.hasOwn(rawParams, key)) {
                delete rawParams[key];
                warnings.push('reserved.' + key);
            }
        if (!Array.isArray(prompts) || !prompts.every(prompt))
            invalid('prompts');
        if (!Array.isArray(prompt_order) || !prompt_order.every(scope))
            invalid('prompt_order');
        const ids = new Set(prompts.map(row => String(row.identifier)));
        for (const [i, group] of prompt_order.entries()) {
            for (const [j, item] of group.order.entries())
                if (!ids.has(String(item.identifier)))
                    warnings.push('prompt_order[' + i + '].order[' + j + '].identifier');
        }
        const activeScopeId = options.activeScopeId ?? prompt_order.find(s => TAChatPresets.sameId(s.character_id, 100001))?.character_id ??
            prompt_order[0]?.character_id ?? null;
        const now = new Date().toISOString();
        const preset = {
            id: options.id ?? uid('chat'), name: options.name ?? (text(rawParams.name) && rawParams.name.trim() ? rawParams.name : 'Chat'),
            schemaVersion: 1, rawParams, prompts, prompt_order,
            meta: { tags: [], group: '', notes: '', lockedIdentifiers: [], noSendIdentifiers: [], derivedFrom: null,
                activeScopeId, createdAt: now, updatedAt: now },
        };
        const [problem] = diagnose(preset);
        if (problem)
            invalid(problem);
        return { preset, stripped, warnings };
    }
    TAChatPresets.importNativePreset = importNativePreset;
    function exportNativePreset(doc) {
        const [problem] = diagnose(doc);
        if (problem)
            invalid(problem);
        return structuredClone({ ...doc.rawParams, prompts: doc.prompts, prompt_order: doc.prompt_order });
    }
    TAChatPresets.exportNativePreset = exportNativePreset;
    const params = {
        temperature: 1, frequency_penalty: 0, presence_penalty: 0, top_p: 1, top_k: 0, top_a: 0, min_p: 0, repetition_penalty: 1,
        max_context_unlocked: false, openai_max_context: 4095, openai_max_tokens: 300, stream_openai: true, seed: -1, n: 1,
        names_behavior: 0, send_if_empty: '', assistant_prefill: '', assistant_impersonation: '', use_sysprompt: false,
        squash_system_messages: false, media_inlining: true, continue_prefill: false,
    };
    const names = {
        main: 'Main Prompt', nsfw: 'Auxiliary Prompt', jailbreak: 'Post-History Instructions', enhanceDefinitions: 'Enhance Definitions',
        worldInfoBefore: 'World Info (before)', personaDescription: 'Persona Description', charDescription: 'Char Description',
        charPersonality: 'Char Personality', scenario: 'Scenario', worldInfoAfter: 'World Info (after)',
        dialogueExamples: 'Chat Examples', chatHistory: 'Chat History',
    };
    function marker(identifier) {
        return { identifier, name: names[identifier], system_prompt: true, marker: true };
    }
    function createDefaultChatPreset(name) {
        // Keep the native prompt list independent of both injection sequences.
        const editable = (identifier, content = '') => ({
            identifier, name: names[identifier], system_prompt: true, role: 'system', marker: false, content,
        });
        const prompts = [
            editable('main', "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}."),
            editable('nsfw'), marker('dialogueExamples'), editable('jailbreak'), marker('chatHistory'),
            marker('worldInfoAfter'), marker('worldInfoBefore'),
            editable('enhanceDefinitions', 'Add details consistent with the description of {{char}}.'),
            marker('charDescription'), marker('charPersonality'), marker('scenario'), marker('personaDescription'),
        ];
        const sequence = ['main', 'worldInfoBefore', 'personaDescription', 'charDescription', 'charPersonality', 'scenario',
            'enhanceDefinitions', 'nsfw', 'worldInfoAfter', 'dialogueExamples', 'chatHistory', 'jailbreak'];
        const prompt_order = [100000, 100001].map(character_id => ({ character_id, order: sequence
                .filter(id => character_id === 100001 || id !== 'personaDescription')
                .map(identifier => ({ identifier, enabled: identifier !== 'enhanceDefinitions' })) }));
        return importNativePreset({ ...params, prompts, prompt_order }, { name }).preset;
    }
    TAChatPresets.createDefaultChatPreset = createDefaultChatPreset;
    function convertLegacyPromptPreset(legacy, options = {}) {
        const { sanitized: source, stripped } = stripSensitiveFields(legacy);
        if (!object(source) || !Array.isArray(source.blocks))
            invalid('blocks');
        const character_id = source.stOrderCharacterId ?? 100001;
        if (!TAChatPresets.isId(character_id))
            invalid('stOrderCharacterId');
        const prompts = [], order = [], renamed = [];
        const taken = new Set(TAChatPresets.SYSTEM_MARKER_IDS);
        const originalIds = new Set(source.blocks.map(b => String(b?.stIdentifier ?? b?.id)));
        for (const [index, block] of source.blocks.entries()) {
            if (!object(block))
                invalid('blocks');
            const native = block.stSettings ?? {};
            if (!object(native))
                invalid('stSettings');
            let identifier = block.stIdentifier ?? block.id;
            if (!TAChatPresets.isId(identifier) || taken.has(String(identifier))) {
                let replacement = 'atelier_' + index;
                while (taken.has(replacement) || originalIds.has(replacement))
                    replacement += '~';
                identifier = replacement;
                renamed.push({ index, identifier: replacement });
            }
            taken.add(String(identifier));
            const author = block.kind === 'author_note', enabled = block.enabled !== false, role = block.role || 'system';
            const row = { system_prompt: role === 'system', forbid_overrides: false, injection_position: author ? 1 : 0,
                injection_depth: author ? 4 : 0, ...native, identifier, role, name: block.name ?? '', content: block.content ?? '',
                enabled, marker: false, atelier_kind: block.kind ?? 'custom' };
            if (!prompt(row))
                invalid('blocks');
            prompts.push(row);
            if (!block.stOrderOmitted || enabled)
                order.push({ identifier: row.identifier, enabled });
        }
        for (const id of TAChatPresets.SYSTEM_MARKER_IDS) {
            prompts.push(marker(id));
            order.push({ identifier: id, enabled: true });
        }
        const name = options.name ?? (text(source.name) && source.name.trim() ? source.name : 'Chat');
        const { preset } = importNativePreset({ ...params, prompts, prompt_order: [{ character_id, order }] }, { ...options, name });
        return { preset, changes: { addedMarkers: [...TAChatPresets.SYSTEM_MARKER_IDS], parameters: { ...params }, renamed, stripped } };
    }
    TAChatPresets.convertLegacyPromptPreset = convertLegacyPromptPreset;
})(TAChatPresets || (TAChatPresets = {}));
"use strict";
// Portable preset history is separate from work snapshots. The latter have a
// closed set of owner kinds in older releases. Sync baselines never enter it.
var TAChatPresetHistory;
(function (TAChatPresetHistory) {
    const app = globalThis;
    const { isId, sameId } = TAChatPresets;
    TAChatPresetHistory.empty = () => ({ version: 1, snapshots: [], limits: [] });
    const exact = (row, keys) => !!row && typeof row === 'object' &&
        !Array.isArray(row) && Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row, k));
    function invalid() {
        const key = '工作状态备份内容无效';
        throw Error((app.TAI18n?.t(key) ?? key) + ' (chatPresetHistory)');
    }
    function normalize(input) {
        if (!exact(input, ['version', 'snapshots', 'limits']) || input.version !== 1 ||
            !Array.isArray(input.snapshots) || !Array.isArray(input.limits))
            invalid();
        const ids = new Set(), limits = new Set();
        for (const row of input.snapshots) {
            if (!exact(row, ['id', 'presetId', 'time', 'reason', 'label', 'value']) || !isId(row.id) || ids.has(String(row.id)) ||
                !isId(row.presetId) || typeof row.time !== 'number' || !Number.isSafeInteger(row.time) || row.time < 0 ||
                typeof row.reason !== 'string' || typeof row.label !== 'string' ||
                !TAChatPresets.valid(row.value) || !sameId(row.value.id, row.presetId) ||
                TAChatPresets.hasSensitiveData([row.id, row.presetId, row.label, row.reason]))
                invalid();
            ids.add(String(row.id));
        }
        for (const row of input.limits) {
            if (!exact(row, ['presetId', 'keep']) || !isId(row.presetId) || limits.has(String(row.presetId)) ||
                typeof row.keep !== 'number' || !Number.isSafeInteger(row.keep) || row.keep < 1 ||
                TAChatPresets.hasSensitiveData(row.presetId))
                invalid();
            limits.add(String(row.presetId));
        }
        const state = structuredClone(input);
        state.snapshots.sort((a, b) => a.time - b.time || (String(a.id) < String(b.id) ? -1 : 1));
        return state;
    }
    TAChatPresetHistory.normalize = normalize;
    function createSnapshot(value, reason, label = value.name, time = Date.now()) {
        const row = { id: TAChatPresets.uid('snapshot'), presetId: value.id, time, reason, label, value };
        return normalize({ ...TAChatPresetHistory.empty(), snapshots: [row] }).snapshots[0];
    }
    TAChatPresetHistory.createSnapshot = createSnapshot;
    function retain(state) {
        const keep = new Map(state.limits.map(row => [String(row.presetId), row.keep]));
        state.snapshots = state.snapshots.reverse().filter(row => {
            const key = String(row.presetId), remaining = keep.get(key);
            if (remaining === undefined)
                return true;
            keep.set(key, remaining - 1);
            return remaining > 0;
        }).reverse();
        return state;
    }
    function trim(input) { return retain(normalize(input)); }
    TAChatPresetHistory.trim = trim;
    // The value, not a device's snapshot ID or the ordering of extension keys,
    // identifies an already imported version.
    function stable(value) {
        if (Array.isArray(value))
            return value.map(stable);
        if (!value || typeof value !== 'object')
            return value;
        const row = value;
        return Object.fromEntries(Object.keys(row).sort().map(k => [k, stable(row[k])]));
    }
    const signature = (v) => JSON.stringify(stable({ ...v, id: String(v.id) }));
    function merge(local, incoming, presetIdMap) {
        const result = normalize(local), source = normalize(incoming);
        const ids = new Set(result.snapshots.map(v => String(v.id)));
        const seen = new Set(result.snapshots.map(v => signature(v.value)));
        const limits = new Map(result.limits.map(row => [String(row.presetId), row]));
        const owners = new Map([...result.limits, ...result.snapshots].map(row => [String(row.presetId), row.presetId]));
        const destination = (id) => presetIdMap?.get(String(id)) ?? owners.get(String(id)) ?? id;
        for (const row of source.snapshots) {
            row.value.id = row.presetId = destination(row.presetId);
            const key = signature(row.value);
            if (seen.has(key))
                continue;
            seen.add(key);
            while (ids.has(String(row.id)))
                row.id = TAChatPresets.uid('snapshot');
            ids.add(String(row.id));
            result.snapshots.push(row);
        }
        for (const row of source.limits) {
            row.presetId = destination(row.presetId);
            const key = String(row.presetId), old = limits.get(key);
            if (old)
                old.keep = Math.max(old.keep, row.keep);
            else {
                limits.set(key, row);
                result.limits.push(row);
            }
        }
        return trim(result);
    }
    TAChatPresetHistory.merge = merge;
    function apply(state, change) {
        const next = normalize(state);
        if (change.clear !== undefined) {
            if (!isId(change.clear))
                invalid();
            next.snapshots = next.snapshots.filter(row => !sameId(row.presetId, change.clear));
            next.limits = next.limits.filter(row => !sameId(row.presetId, change.clear));
        }
        if (change.limit) {
            next.limits = next.limits.filter(row => !sameId(row.presetId, change.limit.presetId));
            next.limits.push(change.limit);
        }
        next.snapshots.push(...change.snapshots);
        return trim(next);
    }
    TAChatPresetHistory.apply = apply;
    let memory = TAChatPresetHistory.empty(), owner;
    function temporary() {
        if (app.indexedDB)
            invalid();
        const current = app.TAStore?.legacyIdentity();
        if (current !== owner) {
            memory = TAChatPresetHistory.empty();
            owner = current;
        }
        return memory;
    }
    async function read() {
        const db = app.TALibraryDB;
        return db?.database() ? db.readChatPresetHistory() : structuredClone(temporary());
    }
    TAChatPresetHistory.read = read;
    async function write(change) {
        const db = app.TALibraryDB;
        if (db?.database())
            return db.updateChatPresetHistory(change);
        memory = apply(temporary(), change);
        return structuredClone(memory);
    }
    TAChatPresetHistory.append = (snapshot) => write({ snapshots: [snapshot] });
    TAChatPresetHistory.setLimit = (presetId, keep) => write({ snapshots: [], limit: { presetId, keep } });
    TAChatPresetHistory.clear = (presetId) => write({ snapshots: [], clear: presetId });
})(TAChatPresetHistory || (TAChatPresetHistory = {}));
"use strict";
// Pure operations on native prompts. Order rows belong to a single scope,
// while the definitions referenced by those rows are shared by all scopes.
var TAChatPresetStitch;
(function (TAChatPresetStitch) {
    const { sameId, isId, valid, hasSensitiveData } = TAChatPresets;
    const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    function check(condition, code = 'chatPreset.invalid') {
        if (!condition)
            throw Object.assign(Error(code), { code });
    }
    TAChatPresetStitch.isMarker = (p) => p.marker === true || TAChatPresets.SYSTEM_MARKER_IDS.some(id => sameId(id, p.identifier));
    const includes = (ids, id) => ids.some(value => sameId(value, id));
    function scopeOf(doc, id = doc.meta.activeScopeId) {
        const scope = doc.prompt_order.find(row => sameId(row.character_id, id ?? doc.prompt_order[0]?.character_id));
        check(scope, 'chatPreset.scope');
        return scope;
    }
    TAChatPresetStitch.scopeOf = scopeOf;
    function extractSourceBlocks(source) {
        if (typeof source === 'string') {
            try {
                source = JSON.parse(source);
            }
            catch {
                check(false);
            }
        }
        const { sanitized: raw, stripped } = TAChatPresets.stripSensitiveFields(source);
        check(object(raw));
        const sourceName = typeof raw.name === 'string' ? raw.name : '';
        let doc;
        if (valid(raw))
            doc = raw;
        else if (!Array.isArray(raw.prompts) && Array.isArray(raw.blocks)) {
            const original = raw.blocks;
            doc = TAChatPresets.convertLegacyPromptPreset(raw).preset;
            // Conversion renames reserved IDs and adds placeholders. Only the
            // original blocks are eligible, and their marker status still applies.
            doc.prompts = doc.prompts.slice(0, original.length);
            doc.prompts.forEach((prompt, i) => {
                const block = original[i];
                if (block.marker === true || block.stSettings?.marker === true ||
                    TAChatPresetStitch.isMarker({ identifier: block.stIdentifier ?? block.id }))
                    prompt.marker = true;
            });
        }
        else if (!Array.isArray(raw.prompts) && (raw.targetKind === 'world_entry' || raw.targetKind === 'character_field')) {
            check(isId(raw.id) && typeof raw.content === 'string');
            const meta = raw.targetKind === 'world_entry' ? raw.entryMeta : null;
            check(meta == null || object(meta));
            // Fragment IDs belong to the author's library, not to ST's marker namespace.
            const identifier = TAChatPresetStitch.isMarker({ identifier: raw.id }) ? 'fragment_' + raw.id : raw.id;
            const prompt = { identifier, name: sourceName, role: 'system', content: raw.content, marker: false,
                ...(meta ? { injection_position: meta.position === 'at_depth' ? 1 : 0, injection_depth: meta.depth ?? 4,
                    injection_order: meta.order ?? 100, enabled: meta.enabled !== false, quilvori_world_entry: meta } : {}) };
            doc = TAChatPresets.importNativePreset({ prompts: [prompt] }).preset;
        }
        else
            doc = TAChatPresets.importNativePreset(raw).preset;
        const order = doc.prompt_order.length ? scopeOf(doc).order : [];
        const blocks = [], markers = [];
        for (const prompt of doc.prompts) {
            if (TAChatPresetStitch.isMarker(prompt)) {
                markers.push(prompt);
                continue;
            }
            const row = order.find(r => sameId(r.identifier, prompt.identifier));
            blocks.push({ prompt, source: sourceName, enabled: row?.enabled ?? prompt.enabled ?? true,
                locked: includes(doc.meta.lockedIdentifiers, prompt.identifier), noSend: includes(doc.meta.noSendIdentifiers, prompt.identifier) });
        }
        return { blocks, markers, stripped };
    }
    TAChatPresetStitch.extractSourceBlocks = extractSourceBlocks;
    function planStitch(target, blocks, options) {
        check(valid(target) && Array.isArray(blocks) && blocks.length && !hasSensitiveData(blocks));
        const { scopeId, anchor, anchorId, depth = 4, order = 100, conflictPolicy = 'rename' } = options;
        check(isId(scopeId) && ['before', 'after', 'at_depth'].includes(anchor) && ['rename', 'overwrite'].includes(conflictPolicy));
        if (anchor === 'at_depth')
            check(Number.isSafeInteger(depth) && depth >= 0 && Number.isSafeInteger(order));
        const next = structuredClone(target), scope = scopeOf(next, scopeId);
        const occupied = new Set([...target.prompts.map(p => String(p.identifier)),
            ...target.prompt_order.flatMap(s => s.order.map(r => String(r.identifier))), ...blocks.map(b => String(b.prompt.identifier))]);
        const inserted = new Set();
        const changes = blocks.map(block => {
            const { prompt, source } = block;
            check(isId(prompt.identifier) && typeof source === 'string');
            check(!TAChatPresetStitch.isMarker(prompt), 'chatPreset.marker');
            const from = prompt.identifier;
            let id = from;
            const prior = next.prompts.find(p => sameId(p.identifier, id));
            const overwrite = !!prior && conflictPolicy === 'overwrite';
            if (overwrite) {
                check(!TAChatPresetStitch.isMarker(prior), 'chatPreset.marker');
                check(!includes(next.meta.lockedIdentifiers, id), 'chatPreset.locked');
                check(!inserted.has(String(id)) && (anchor === 'at_depth' || !sameId(id, anchorId)), 'chatPreset.collision');
                id = prior.identifier;
            }
            else if (prior || target.prompt_order.some(s => s.order.some(row => sameId(row.identifier, id)))) {
                let suffix = 2;
                do {
                    id = String(from) + '_' + suffix++;
                } while (occupied.has(id));
            }
            occupied.add(String(id));
            inserted.add(String(id));
            const after = { ...structuredClone(prompt), identifier: id, injection_position: anchor === 'at_depth' ? 1 : 0,
                ...(anchor === 'at_depth' ? { injection_depth: depth, injection_order: order } : {}),
                ...(source ? { quilvori_stitch_source: { name: source, identifier: from } } : {}) };
            const before = overwrite ? prior : null;
            if (before)
                next.prompts[next.prompts.indexOf(before)] = after;
            else
                next.prompts.push(after);
            if (block.locked && !includes(next.meta.lockedIdentifiers, id))
                next.meta.lockedIdentifiers.push(id);
            if (block.noSend && !includes(next.meta.noSendIdentifiers, id))
                next.meta.noSendIdentifiers.push(id);
            const old = scope.order.find(row => sameId(row.identifier, id));
            return { source, from, id, before, after, row: { ...old, identifier: id, enabled: block.enabled } };
        });
        scope.order = scope.order.filter(row => !inserted.has(String(row.identifier)));
        let position = scope.order.length;
        if (anchor !== 'at_depth') {
            position = scope.order.findIndex(row => sameId(row.identifier, anchorId));
            check(position >= 0, 'chatPreset.anchor');
            if (anchor === 'after')
                position++;
        }
        scope.order.splice(position, 0, ...changes.map(c => c.row));
        check(valid(next));
        return { scopeId, anchor, changes, original: JSON.stringify(target), next };
    }
    TAChatPresetStitch.planStitch = planStitch;
    function applyStitch(target, plan) {
        check(JSON.stringify(target) === plan.original, 'chatPreset.stale');
        check(valid(plan.next));
        for (const p of target.prompts)
            if (TAChatPresetStitch.isMarker(p) || includes(target.meta.lockedIdentifiers, p.identifier)) {
                const updated = plan.next.prompts.find(row => sameId(row.identifier, p.identifier));
                check(JSON.stringify(updated) === JSON.stringify(p), 'chatPreset.locked');
            }
        return structuredClone(plan.next);
    }
    TAChatPresetStitch.applyStitch = applyStitch;
    const roleIndex = (role) => role === 'assistant' ? 0 : role === 'user' ? 1 : 2;
    function analyzePresetStructure(preset, scopeId) {
        check(valid(preset));
        const scope = scopeOf(preset, scopeId);
        const definitions = new Map(preset.prompts.map(p => [String(p.identifier), p]));
        const seen = new Set();
        const items = [];
        function describe(p, index, enabled) {
            const id = p.identifier, chars = Array.from(p.content ?? '').length;
            const triggers = [...p.injection_trigger ?? []];
            const reasons = [...(index < 0 ? ['omitted'] : !enabled ? ['disabled'] : []), ...(triggers.length ? ['conditional'] : [])];
            return { identifier: id, name: p.name ?? String(id), index, enabled, marker: TAChatPresetStitch.isMarker(p), triggers, reasons,
                depth: p.injection_depth != null && p.injection_depth >= 0 ? p.injection_depth : 4,
                order: p.injection_order ?? 100, role: p.role ?? 'system',
                position: p.injection_position ?? 0, locked: includes(preset.meta.lockedIdentifiers, id),
                noSend: includes(preset.meta.noSendIdentifiers, id), chars, tokens: Math.ceil(chars / 3), share: 0 };
        }
        const missing = [];
        for (const [i, row] of scope.order.entries()) {
            const p = definitions.get(String(row.identifier));
            if (!p) {
                missing.push(row.identifier);
                continue;
            }
            seen.add(String(p.identifier));
            items.push(describe(p, i, row.enabled ?? p.enabled ?? true));
        }
        for (const p of preset.prompts)
            if (!seen.has(String(p.identifier)))
                items.push(describe(p, -1, false));
        const tokens = items.reduce((n, item) => n + item.tokens, 0);
        const lanes = [], depth = [], bypass = [];
        const leading = [];
        let lane = leading;
        for (const row of items) {
            row.share = tokens ? Math.round(1000 * row.tokens / tokens) / 10 : 0;
            if (row.reasons.length)
                bypass.push(row);
            else if (row.marker) {
                lane = [];
                lanes.push({ marker: row, blocks: lane });
            }
            else if (row.position === 1)
                depth.push(row);
            else
                lane.push(row);
        }
        depth.sort((a, b) => b.depth - a.depth || a.order - b.order || roleIndex(a.role) - roleIndex(b.role));
        return { scopeId: scope.character_id, leading, lanes, depth, bypass, missing, tokens, items };
    }
    TAChatPresetStitch.analyzePresetStructure = analyzePresetStructure;
    // Only this allowlisted, unmodified projection may enter the model layer.
    // Never copy arbitrary ST extensions, metadata, or disabled private references.
    const projections = new WeakMap();
    function sanitizeForModel(preset, options = {}) {
        const { sanitized } = TAChatPresets.stripSensitiveFields(preset);
        check(valid(sanitized), 'chatPreset.private');
        const scope = scopeOf(sanitized, options.scopeId);
        const { noSendIdentifiers, lockedIdentifiers } = sanitized.meta;
        const privateIds = new Set(noSendIdentifiers.map(String));
        const hidden = sanitized.prompts.filter(p => privateIds.has(String(p.identifier)));
        const visible = new Map(sanitized.prompts.filter(p => !privateIds.has(String(p.identifier))).map(p => [String(p.identifier), p]));
        const prompts = [...visible.values()].map(p => ({
            identifier: p.identifier, name: p.name ?? '', role: p.role ?? 'system', marker: TAChatPresetStitch.isMarker(p),
            content: TAChatPresetStitch.isMarker(p) ? '' : p.content ?? '', locked: includes(lockedIdentifiers, p.identifier),
            injection_position: p.injection_position ?? 0, injection_depth: p.injection_depth ?? 4,
            injection_order: p.injection_order ?? 100, injection_trigger: [...p.injection_trigger ?? []],
        }));
        check(options.selectedIdentifiers === undefined || Array.isArray(options.selectedIdentifiers), 'chatPreset.private');
        const selectedIdentifiers = [...options.selectedIdentifiers ?? []];
        check(selectedIdentifiers.every(id => isId(id) && prompts.some(p => sameId(id, p.identifier) && !p.locked && !p.marker)) &&
            new Set(selectedIdentifiers.map(String)).size === selectedIdentifiers.length, 'chatPreset.private');
        const order = scope.order.flatMap(row => {
            const p = visible.get(String(row.identifier));
            return p ? [{ identifier: p.identifier, enabled: row.enabled ?? p.enabled ?? true }] : [];
        });
        const input = { prompts, order, selectedIdentifiers, instruction: options.instruction ?? '' };
        check(typeof input.instruction === 'string' && !hasSensitiveData(input), 'chatPreset.private');
        // Privacy is per block. Only guard an accidental paste into the instruction
        // when the text is distinctive and not already shared by a visible body.
        for (const { content } of hidden) {
            const text = content?.trim();
            if (!text || text.length < 8 || /^\{\{[^{}]+\}\}$/.test(text) || !input.instruction.includes(text))
                continue;
            check(prompts.some(p => p.content.includes(text)), 'chatPreset.private');
        }
        projections.set(input, JSON.stringify(input));
        return input;
    }
    TAChatPresetStitch.sanitizeForModel = sanitizeForModel;
    function checkInput(task, input) {
        check(projections.has(input) && !hasSensitiveData(input) && projections.get(input) === JSON.stringify(input) &&
            (task === 'chat-preset:explain' || task === 'chat-preset:revise' && input.selectedIdentifiers.length > 0), 'chatPreset.private');
        return input;
    }
    TAChatPresetStitch.checkInput = checkInput;
    function validateResponse(task, raw, input) {
        checkInput(task, input);
        check(object(raw) && !hasSensitiveData(raw) && Object.keys(raw).length === 1, 'chatPreset.response');
        if (task === 'chat-preset:explain') {
            check(typeof raw.explanation === 'string' && raw.explanation.trim(), 'chatPreset.response');
            return { explanation: raw.explanation };
        }
        check(Array.isArray(raw.changes) && raw.changes.length, 'chatPreset.response');
        const seen = new Set();
        const changes = raw.changes.map((row) => {
            check(object(row) && Object.keys(row).length === 2 && isId(row.identifier) &&
                typeof row.content === 'string' && row.content.trim() && !/[\ud800-\udfff]/u.test(row.content), 'chatPreset.response');
            const id = row.identifier;
            check(includes(input.selectedIdentifiers, id) && !seen.has(String(id)) &&
                input.prompts.some(p => sameId(p.identifier, id) && !p.marker && !p.locked), 'chatPreset.response');
            seen.add(String(id));
            return { identifier: id, content: row.content };
        });
        return { changes };
    }
    TAChatPresetStitch.validateResponse = validateResponse;
})(TAChatPresetStitch || (TAChatPresetStitch = {}));
"use strict";
// Three-way comparison operates exclusively on portable preset documents.
// The caller owns the device-specific file binding and revision.
var TAChatPresetSync;
(function (TAChatPresetSync) {
    const { sameId, valid } = TAChatPresets;
    function check(value, code = 'chatPreset.invalid') {
        if (!value)
            throw Object.assign(Error(code), { code });
    }
    function canonical(value) {
        if (Array.isArray(value))
            return value.map(canonical);
        if (!value || typeof value !== 'object')
            return value;
        const record = value;
        return Object.fromEntries(Object.keys(record).sort().map(k => [k, canonical(record[k])]));
    }
    // Normalize only the identifiers defined by ST, never vendor extensions.
    function comparable(section, value) {
        if (value === undefined || section === 'rawParams')
            return value;
        if (section === 'prompts') {
            const row = value;
            return { ...row, identifier: String(row.identifier) };
        }
        const scope = value;
        return { ...scope, character_id: String(scope.character_id),
            order: scope.order.map(row => ({ ...row, identifier: String(row.identifier) })) };
    }
    function collect(doc, section) {
        if (section === 'rawParams')
            return new Map(Object.entries(doc.rawParams));
        if (section === 'prompts')
            return new Map(doc.prompts.map(p => [String(p.identifier), p]));
        return new Map(doc.prompt_order.map(row => [String(row.character_id), row]));
    }
    function plan(local, disk, base = null) {
        check(valid(local) && valid(disk) && (base === null || valid(base)));
        const changes = [];
        for (const section of ['rawParams', 'prompts', 'prompt_order']) {
            const signature = (value) => JSON.stringify(canonical(comparable(section, value)));
            const left = collect(local, section), right = collect(disk, section), ancestor = base ? collect(base, section) : new Map();
            for (const id of new Set([...left.keys(), ...right.keys()])) {
                const a = left.get(id), b = right.get(id), c = ancestor.get(id);
                const first = signature(a), second = signature(b);
                if (first === second)
                    continue;
                const locked = section === 'prompts' && local.meta.lockedIdentifiers.some(key => sameId(key, id));
                const common = signature(c), kind = first === common ? 'disk' : second === common ? 'local' : 'conflict';
                changes.push({ key: section + '/' + id, section, id, local: a, disk: b, base: c, kind, locked });
            }
        }
        return structuredClone({ local, disk, base, changes });
    }
    TAChatPresetSync.plan = plan;
    function merge(preview, choices = {}) {
        const { local, disk, changes } = plan(preview.local, preview.disk, preview.base);
        const result = structuredClone(local);
        for (const change of changes) {
            const { section, id, key, kind, locked } = change;
            const choice = Object.hasOwn(choices, key) ? choices[key] : locked && kind !== 'conflict' ? 'local' : kind;
            check(choice === 'local' || choice === 'disk', 'sync.unresolved');
            if (choice === 'local')
                continue;
            check(!locked, 'chatPreset.locked');
            if (section === 'rawParams') {
                if (change.disk === undefined)
                    delete result.rawParams[id];
                else
                    result.rawParams[id] = change.disk;
            }
            else if (section === 'prompts') {
                const i = result.prompts.findIndex(p => sameId(p.identifier, id));
                const next = disk.prompts.find(p => sameId(p.identifier, id));
                if (!next)
                    result.prompts.splice(i, 1);
                else if (i < 0)
                    result.prompts.push(next);
                else
                    result.prompts[i] = next;
            }
            else {
                const i = result.prompt_order.findIndex(s => sameId(s.character_id, id));
                const next = disk.prompt_order.find(s => sameId(s.character_id, id));
                if (!next)
                    result.prompt_order.splice(i, 1);
                else if (i < 0)
                    result.prompt_order.push(next);
                else
                    result.prompt_order[i] = next;
            }
        }
        const retained = (id) => result.prompts.some(p => sameId(p.identifier, id));
        result.meta.noSendIdentifiers = result.meta.noSendIdentifiers.filter(retained);
        for (const id of disk.meta.noSendIdentifiers)
            if (retained(id) && !result.meta.noSendIdentifiers.some(key => sameId(key, id)))
                result.meta.noSendIdentifiers.push(id);
        if (!result.prompt_order.some(s => sameId(s.character_id, result.meta.activeScopeId)))
            result.meta.activeScopeId = result.prompt_order[0]?.character_id ?? null;
        check(valid(result));
        return result;
    }
    TAChatPresetSync.merge = merge;
})(TAChatPresetSync || (TAChatPresetSync = {}));
  const api = {TAChatPresets,TAChatPresetHistory,TAChatPresetStitch,TAChatPresetSync};
  Object.assign(globalThis,api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
