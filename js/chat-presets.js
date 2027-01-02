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
    // ST 1.20 stores request overrides as a single per-provider object. Never
    // export any of its body, header or provider-specific children separately.
    const cloudFields = new Set(['vertexai_region', 'vertexai_express_project_id', 'azure_deployment_name', 'workers_ai_account_id',
        'additional_parameters', 'custom_provider_state']);
    // Normalize only for classification. All retained keys keep their spelling.
    function privateField(key, legacy) {
        if (unsafe.has(key))
            return 'unsafe_key';
        if (pem.test(key))
            return 'private_key';
        const k = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        if (cloudFields.has(k))
            return 'cloud_config';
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
        // Only the newly recognized vendor keys can be migrated. The original
        // custom_* fields above remain forbidden even inside legacy subtrees.
        if (/(?:^|_)(?:include|exclude)_body$/.test(k))
            return legacy ? 'cloud_config' : 'request_body';
        if (/(?:^|_)(?:api_?key|secret|password|passwd|private_?key|access_key|secret_key|authorization|bearer|cookies?|service_?account|credentials?|token)$/.test(k) ||
            /(?:^|_)(?:api_?key|access_key|private_?key|service_?account|access_token|refresh_token)_(?:json|file|path|id|key|pem)$/.test(k))
            return 'credential';
    }
    // A rejected subtree is never visited for diagnostics. The report contains
    // field addresses only, even when a header value is itself a nested object.
    function scan(input, report, legacy = false) {
        const stack = new Set();
        function visit(value, path, depth) {
            if (depth > 256)
                invalid('depth');
            if (value === null || typeof value === 'boolean' || Number.isFinite(value))
                return value;
            if (text(value)) {
                if (!pem.test(value))
                    return value;
                if (!report || legacy)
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
                    if (report || legacy)
                        list.push(item);
                }
                result = list;
            }
            else {
                const out = {};
                for (const [key, child] of Object.entries(value)) {
                    const reason = privateField(key, legacy) ?? (text(child) && pem.test(child) ? 'private_key' : undefined);
                    const field = report && pem.test(key) ? '[redacted]' : key;
                    const address = report ? path + '.' + field : '';
                    if (reason) {
                        if (legacy && reason === 'cloud_config') {
                            // A new device field must not hide a previously forbidden subtree.
                            visit(child, '', depth + 1);
                            continue;
                        }
                        if (!report)
                            invalid('private');
                        report.push({ path: address, key: field, reason });
                        if (key === 'content' && reason === 'private_key')
                            out[key] = '';
                        continue;
                    }
                    const item = visit(child, address, depth + 1);
                    if (report || legacy)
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
    // Only for stored documents, never for validating a new write or an ST import.
    function stripLegacyCloudFields(doc) {
        return scan(doc, undefined, true);
    }
    TAChatPresets.stripLegacyCloudFields = stripLegacyCloudFields;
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
    // In prose, "Secret:" and "Token:" can introduce story facts or length
    // limits. Keep the stricter structured-key checks in privateField.
    const credentialAssignment = /\b(?:api[_ -]?key|(?:access|refresh|auth)[_ -]?token|(?:private|secret)[_ -]?key|client[_ -]?secret|passwd)["']?\s*[:=]\s*["']?\S+/i;
    function safeLocalText(value) {
        return text(value) && !/[\ud800-\udfff\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) &&
            !/-----BEGIN [\w ]+-----|\bBearer\s+[\w./+=~-]+|\b(?:sk-|ghp_|AIza)[\w-]{8,}/i.test(value) &&
            !credentialAssignment.test(value);
    }
    TAChatPresets.safeLocalText = safeLocalText;
    function linkedWorks(value) {
        return object(value) && ownKeys(value, ['characterIds', 'worldBookIds', 'personaIds']) &&
            Object.values(value).every(ids => Array.isArray(ids) && ids.length <= 32 && ids.every(id => TAChatPresets.isId(id) && !unsafe.has(String(id)) && safeLocalText(String(id))) && unique(ids));
    }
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
            'isTemplate', 'templateSummary', 'linkedWorks', 'derivedFrom', 'activeScopeId', 'createdAt', 'updatedAt']) || !strings(m.tags) || !text(m.group) || !text(m.notes) ||
            (Object.hasOwn(m, 'isTemplate') && !flag(m.isTemplate)) ||
            (Object.hasOwn(m, 'templateSummary') && (!safeLocalText(m.templateSummary) || m.templateSummary.length > 400)) ||
            (Object.hasOwn(m, 'linkedWorks') && !linkedWorks(m.linkedWorks)) ||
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
        if (!object(sanitized) || sanitized.type === 'script')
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
    // </st-pack> The companion only needs the native decoder above.
    const helperKeys = new Set(['tavern_helper', 'tavernhelper', 'tavernhelper_scripts', 'tavern_helper_scripts',
        'tavern_helper_console', 'tavernhelper_console', 'transam_console']);
    const scriptKey = (key) => helperKeys.has(key.toLowerCase());
    const byteCount = (value) => TAChatPresetHistory.jsonBytes(value);
    function scriptAssets(raw) {
        const ext = object(raw.extensions) ? raw.extensions : {};
        return [raw, ext].flatMap((owner, i) => Object.entries(owner).filter(([key]) => scriptKey(key)).map(([key, value]) => {
            const scripts = Array.isArray(value) ? value : object(value) && Array.isArray(value.scripts) ? value.scripts : [];
            return { key, path: (i ? 'extensions.' : '') + key, bytes: byteCount(value), count: scripts.length };
        }));
    }
    TAChatPresets.scriptAssets = scriptAssets;
    function classifyImport(raw, options = {}) {
        if (!object(raw))
            return { kind: 'invalid' };
        try {
            if (raw.type === 'script') {
                const name = text(raw.name) && !pem.test(raw.name) ? raw.name : '';
                return { kind: 'script', name, type: 'script', bytes: byteCount(raw) };
            }
            const decoded = importNativePreset(raw, options), { preset } = decoded;
            const ext = preset.rawParams.extensions;
            const rules = new Map(preset.prompts.map(p => [String(p.identifier), p]));
            const scope = preset.prompt_order.find(s => TAChatPresets.sameId(s.character_id, preset.meta.activeScopeId));
            const seen = new Set();
            let active = 0;
            for (const row of scope?.order ?? []) {
                const id = String(row.identifier), p = rules.get(id);
                if (!p || seen.has(id))
                    continue;
                seen.add(id);
                if ((row.enabled ?? p.enabled ?? true) && !p.marker && !TAChatPresets.SYSTEM_MARKER_IDS.some(key => TAChatPresets.sameId(key, id)) &&
                    p.content?.trim() && (!p.injection_trigger?.length || p.injection_trigger.includes('normal')))
                    active++;
            }
            const regex = (object(ext) && Array.isArray(ext.regex_scripts) ? ext.regex_scripts.length : 0) +
                (Array.isArray(preset.rawParams.regex_scripts) ? preset.rawParams.regex_scripts.length : 0);
            return { kind: 'preset', ...decoded, active, regex, scripts: scriptAssets(preset.rawParams) };
        }
        catch {
            return { kind: 'invalid' };
        }
    }
    TAChatPresets.classifyImport = classifyImport;
    function removeScripts(raw) {
        for (const owner of [raw, raw.extensions])
            if (object(owner))
                for (const key of Object.keys(owner))
                    if (scriptKey(key))
                        delete owner[key];
    }
    function stripExtensionScripts(doc) {
        if (!valid(doc))
            invalid('document');
        const preset = structuredClone(doc), removed = scriptAssets(doc.rawParams);
        removeScripts(preset.rawParams);
        return { preset, removed };
    }
    TAChatPresets.stripExtensionScripts = stripExtensionScripts;
    // Inspect each vendor field as a unit. Leave public authored prose untouched.
    // Never put a copied private value (even as a property name) in the report.
    function project(doc, options) {
        const [problem] = diagnose(doc);
        if (problem)
            invalid(problem);
        const { includePrivate = false, stripScripts = false, excludeUnsafeExtensions = false } = options;
        const raw = structuredClone({ ...doc.rawParams, prompts: doc.prompts, prompt_order: doc.prompt_order });
        if (stripScripts)
            removeScripts(raw);
        const removed = [];
        const hidden = new Set(doc.meta.noSendIdentifiers.map(String));
        if (includePrivate === true || !hidden.size)
            return { raw, removed };
        const privateRow = (row) => hidden.has(String(row.identifier));
        const secrets = raw.prompts.filter(privateRow).map(p => p.content?.trim()).filter(text).filter(Boolean);
        raw.prompts = raw.prompts.filter(p => !privateRow(p));
        for (const scope of raw.prompt_order)
            scope.order = scope.order.filter(row => !privateRow(row));
        if (!excludeUnsafeExtensions)
            return { raw, removed };
        // Count the original text, not the JSON escape sequences. Short placeholders
        // like "0" and "normal" only identify a copy when they fill the entire field.
        const exact = new Set(), embedded = new Set();
        const normalize = (s) => s.replace(/\r\n?/g, '\n');
        const escaped = (s) => JSON.stringify(s).slice(1, -1);
        for (const secret of secrets) {
            const body = normalize(secret), long = body.length >= 8 || new TextEncoder().encode(body).length >= 8;
            const variants = [body, escaped(body)];
            if (body !== secret)
                variants.push(escaped(secret));
            for (const variant of variants) {
                exact.add(variant);
                if (long)
                    embedded.add(variant);
            }
        }
        const copies = (value) => {
            const normalized = normalize(value).trim();
            if (exact.has(normalized))
                return true;
            for (const body of embedded)
                if (normalized.includes(body))
                    return true;
            return false;
        };
        // Bound inspection per vendor field. Opaque data is never decoded or run.
        function risk(value, group, budget, depth = 0, reference = false) {
            if (--budget.nodes < 0 || depth > 32)
                return 'opaque';
            if (reference && TAChatPresets.isId(value) && hidden.has(String(value)))
                return 'private_reference';
            if (text(value)) {
                if ((budget.chars -= value.length) < 0 || /^data:|^[A-Za-z\d+/]{512}/i.test(value))
                    return 'opaque';
                if (copies(value))
                    return 'private_copy';
            }
            else if (value && typeof value === 'object') {
                const array = Array.isArray(value);
                for (const [key, item] of Object.entries(value)) {
                    if (!array && copies(key))
                        return 'private_copy';
                    const linked = group && (array ? reference :
                        ['identifiers', 'identifier', 'members', 'enable', 'disable', 'promptIds', 'toggleableIdentifiers'].includes(key));
                    const reason = risk(item, group || key === 'quilvori_preset_ui', budget, depth + 1, linked);
                    if (reason)
                        return reason;
                }
            }
        }
        function inspect(owner, path, except) {
            for (const [key, value] of Object.entries(owner)) {
                if (except.includes(key))
                    continue;
                const copied = copies(key);
                const reason = copied ? 'private_copy' : scriptKey(key) ? 'opaque' :
                    risk(value, key === 'quilvori_preset_ui', { nodes: 8192, chars: 262144 });
                if (!reason)
                    continue;
                const label = copied ? '[redacted]' : key;
                removed.push({ path: path + '.' + label, key: label, reason });
                delete owner[key];
            }
        }
        if (object(raw.extensions)) {
            inspect(raw.extensions, '$.extensions', []);
            inspect(raw, '$', ['prompts', 'prompt_order', 'extensions']);
        }
        else
            inspect(raw, '$', ['prompts', 'prompt_order']);
        raw.prompts.forEach((p, i) => inspect(p, '$.prompts[' + i + ']', ['identifier', 'name', 'role', 'content', 'marker', 'enabled',
            'system_prompt', 'forbid_overrides', 'injection_position', 'injection_depth', 'injection_order', 'injection_trigger']));
        raw.prompt_order.forEach((s, i) => {
            const path = '$.prompt_order[' + i + ']';
            inspect(s, path, ['character_id', 'order']);
            s.order.forEach((row, j) => inspect(row, path + '.order[' + j + ']', ['identifier', 'enabled']));
        });
        return { raw, removed };
    }
    function inspectExportPrivacy(doc) {
        return { privateCount: doc.meta.noSendIdentifiers.length, scripts: scriptAssets(doc.rawParams),
            removed: project(doc, { excludeUnsafeExtensions: true }).removed };
    }
    TAChatPresets.inspectExportPrivacy = inspectExportPrivacy;
    function exportNativePreset(doc, options = {}) {
        return project(doc, options).raw;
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
    const timestamp = (t) => typeof t === 'number' && Number.isSafeInteger(t) && t >= 0;
    function validHeader(row) {
        return isId(row.id) && isId(row.presetId) && timestamp(row.time) &&
            typeof row.reason === 'string' && typeof row.label === 'string' &&
            !TAChatPresets.hasSensitiveData([row.id, row.presetId, row.label, row.reason]);
    }
    function validateSnapshot(row, stored = false) {
        if (!exact(row, ['id', 'presetId', 'time', 'reason', 'label', 'value']) || !validHeader(row))
            invalid();
        const value = stored ? TAChatPresets.stripLegacyCloudFields(row.value) : row.value;
        if (!TAChatPresets.valid(value) || !sameId(value.id, row.presetId))
            invalid();
        return { ...row, value };
    }
    TAChatPresetHistory.validateSnapshot = validateSnapshot;
    function validateLimit(row) {
        if (!exact(row, ['presetId', 'keep']) || !isId(row.presetId) || !timestamp(row.keep) ||
            !row.keep || TAChatPresets.hasSensitiveData(row.presetId))
            invalid();
        return row;
    }
    TAChatPresetHistory.validateLimit = validateLimit;
    // UTF-8 size of compact, validated JSON. Count escaped strings in place so
    // a large script does not require both a JSON copy and an encoded buffer.
    function stringBytes(s) {
        let bytes = 2 + s.length;
        if (!/["\\\x00-\x1f\u0080-\uffff]/.test(s))
            return bytes;
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            if (c === 34 || c === 92)
                bytes++;
            else if (c < 32)
                bytes += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 1 : 5;
            else if (c >= 0xd800 && c <= 0xdfff) {
                if ((s.codePointAt(i) ?? c) > 0xffff) {
                    i++;
                    bytes += 2;
                }
                else
                    bytes += 5;
            }
            else if (c > 127)
                bytes += c < 2048 ? 1 : 2;
        }
        return bytes;
    }
    function jsonBytes(value) {
        if (typeof value === 'string')
            return stringBytes(value);
        if (!value || typeof value !== 'object')
            return String(value).length;
        let size = 2;
        if (Array.isArray(value)) {
            for (const item of value)
                size += jsonBytes(item) + 1;
        }
        else {
            for (const key of Object.keys(value))
                size += stringBytes(key) + jsonBytes(value[key]) + 2;
        }
        return size > 2 ? size - 1 : size;
    }
    TAChatPresetHistory.jsonBytes = jsonBytes;
    function summary({ id, presetId, time, reason, label, value }) {
        return { id, presetId, time, reason, label, bodyKey: ['chatPresetHistory', String(presetId), id],
            bytes: jsonBytes(value) };
    }
    TAChatPresetHistory.summary = summary;
    function validateSummary(row) {
        if (!exact(row, ['id', 'presetId', 'time', 'reason', 'label', 'bodyKey', 'bytes']) || !validHeader(row) ||
            !timestamp(row.bytes) || !Array.isArray(row.bodyKey) || row.bodyKey.length !== 3 ||
            row.bodyKey[0] !== 'chatPresetHistory' || row.bodyKey[1] !== String(row.presetId) || row.bodyKey[2] !== row.id)
            invalid();
        return row;
    }
    TAChatPresetHistory.validateSummary = validateSummary;
    TAChatPresetHistory.metaKey = (row) => ['chatPresetHistoryMeta', String(row.presetId), row.time, String(row.id)];
    const chronological = (a, b) => a.time - b.time || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
    function normalize(input, { stored = false } = {}) {
        if (!exact(input, ['version', 'snapshots', 'limits']) || input.version !== 1 ||
            !Array.isArray(input.snapshots) || !Array.isArray(input.limits))
            invalid();
        const ids = new Set(), limits = new Set();
        const snapshots = input.snapshots.map(row => validateSnapshot(row, stored));
        for (const row of snapshots) {
            if (ids.has(String(row.id)))
                invalid();
            ids.add(String(row.id));
        }
        for (const row of input.limits) {
            validateLimit(row);
            if (limits.has(String(row.presetId)))
                invalid();
            limits.add(String(row.presetId));
        }
        const state = structuredClone({ ...input, snapshots });
        state.snapshots.sort(chronological);
        return state;
    }
    TAChatPresetHistory.normalize = normalize;
    function createSnapshot(value, reason, label = value.name, time = Date.now()) {
        const row = { id: TAChatPresets.uid('snapshot'), presetId: value.id, time, reason, label, value };
        return normalize({ ...TAChatPresetHistory.empty(), snapshots: [row] }).snapshots[0];
    }
    TAChatPresetHistory.createSnapshot = createSnapshot;
    // Prune headers only. Commit order takes priority over clocks, including
    // several edits to the same owner within one transaction.
    function excess(rows, keep, priority) {
        if (rows.length <= keep)
            return [];
        const rank = new Map(priority.map((id, i) => [String(id), i + 1]));
        return rows.slice().sort((a, b) => (rank.get(String(b.id)) ?? 0) - (rank.get(String(a.id)) ?? 0) ||
            chronological(b, a)).slice(keep);
    }
    TAChatPresetHistory.excess = excess;
    function retain(state, priority) {
        const dropped = new Set(), groups = new Map();
        for (const { presetId } of state.limits)
            groups.set(String(presetId), []);
        for (const row of state.snapshots)
            groups.get(String(row.presetId))?.push(row);
        for (const { presetId, keep } of state.limits)
            for (const row of excess(groups.get(String(presetId)), keep, priority))
                dropped.add(String(row.id));
        state.snapshots = state.snapshots.filter(r => !dropped.has(String(r.id)));
        return state;
    }
    function trim(input) { return retain(normalize(input), []); }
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
    function applyTo(next, change, priority) {
        if (change.clear !== undefined) {
            if (!isId(change.clear))
                invalid();
            next.snapshots = next.snapshots.filter(row => !sameId(row.presetId, change.clear));
            next.limits = next.limits.filter(row => !sameId(row.presetId, change.clear));
        }
        if (change.limit) {
            next.limits = next.limits.filter(row => !sameId(row.presetId, change.limit.presetId));
            next.limits.push(structuredClone(validateLimit(change.limit)));
        }
        const ids = new Set(next.snapshots.map(r => String(r.id)));
        for (const row of change.snapshots) {
            if (ids.has(String(row.id)))
                invalid();
            ids.add(String(row.id));
            next.snapshots.push(structuredClone(validateSnapshot(row)));
        }
        next.snapshots.sort(chronological);
        return retain(next, priority.concat(change.snapshots.map(r => r.id)));
    }
    function apply(state, change) { return applyTo(normalize(state), change, []); }
    TAChatPresetHistory.apply = apply;
    let memory = TAChatPresetHistory.empty(), owner, serial = 0;
    const pointers = new Map(), headers = new Map();
    function temporary() {
        if (app.indexedDB)
            invalid();
        const current = app.TAStore?.legacyIdentity();
        if (current !== owner) {
            memory = TAChatPresetHistory.empty();
            owner = current;
            headers.clear();
            pointers.clear();
            serial++;
        }
        return memory;
    }
    async function read() {
        const db = app.TALibraryDB;
        return db?.database() ? db.readChatPresetHistory() : structuredClone(temporary());
    }
    TAChatPresetHistory.read = read;
    function checkMemory(revision) {
        temporary();
        const seq = app.TAStore?.legacyRevision ? app.TAStore.legacyRevision() : 0;
        if (seq === null || revision && (owner !== revision.identity || revision.seq !== seq || revision.workRevision !== serial))
            throw Object.assign(Error('chatPreset.stale'), { code: 'library-revision' });
        return { identity: owner, seq, workRevision: serial };
    }
    async function checkRevision(revision) {
        const db = app.TALibraryDB;
        if (db?.database())
            return db.checkChatPresetRevision(revision);
        checkMemory(revision);
    }
    TAChatPresetHistory.checkRevision = checkRevision;
    function validateQuery(id, query = {}) {
        const { size = 5, before, revision } = query;
        if (!isId(id) || !Number.isSafeInteger(size) || size < 1 || size > 100 || before != null &&
            (!revision || !Array.isArray(before) || before.length !== 4 || before[0] !== 'chatPresetHistoryMeta' ||
                before[1] !== String(id) || !timestamp(before[2]) || typeof before[3] !== 'string' || !isId(before[3])))
            invalid();
        return structuredClone({ size, before, revision });
    }
    TAChatPresetHistory.validateQuery = validateQuery;
    async function page(id, query = {}) {
        const db = app.TALibraryDB;
        if (db?.database())
            return db.readChatPresetPage(id, query);
        const { size, before, revision } = validateQuery(id, query);
        const current = checkMemory(revision);
        const available = memory.snapshots.filter(row => sameId(row.presetId, id) &&
            (!before || chronological(row, { time: before[2], id: before[3] }) < 0)).reverse();
        const rows = available.slice(0, size).map(r => headers.get(String(r.id)));
        return structuredClone({ rows, keep: memory.limits.find(r => sameId(r.presetId, id))?.keep,
            next: available.length > size ? TAChatPresetHistory.metaKey(rows[rows.length - 1]) : null, revision: current });
    }
    TAChatPresetHistory.page = page;
    async function load(item, revision) {
        validateSummary(item);
        if (!revision)
            invalid();
        const db = app.TALibraryDB;
        if (db?.database())
            return db.readChatPresetSnapshot(item, revision);
        checkMemory(revision);
        const row = memory.snapshots.find(r => r.id === item.id && sameId(r.presetId, item.presetId) && r.time === item.time);
        if (!row)
            invalid();
        return structuredClone(row);
    }
    TAChatPresetHistory.load = load;
    async function latest(id) {
        if (!isId(id))
            invalid();
        const db = app.TALibraryDB;
        if (db?.database())
            return db.latestChatPresetSnapshot(id);
        checkMemory();
        const rows = memory.snapshots.filter(r => sameId(r.presetId, id));
        return structuredClone(rows.find(r => r.id === pointers.get(String(id))) ?? rows[rows.length - 1] ?? null);
    }
    TAChatPresetHistory.latest = latest;
    // The legacy store must reject a bad preimage before saving the manuscript.
    // Its existing rows are private validated copies, so only inspect incoming rows.
    function checkAppend(snapshots) {
        checkMemory();
        const ids = new Set();
        for (const row of snapshots) {
            const id = String(validateSnapshot(row).id);
            if (headers.has(id) || ids.has(id))
                invalid();
            ids.add(id);
        }
    }
    TAChatPresetHistory.checkAppend = checkAppend;
    async function write(change, revision) {
        const db = app.TALibraryDB;
        if (db?.database())
            return db.updateChatPresetHistory(change, revision);
        checkMemory(revision);
        const next = applyTo({ ...memory, snapshots: memory.snapshots.slice() }, change, Array.from(pointers.values()));
        const kept = new Set(next.snapshots.map(r => String(r.id)));
        for (const key of headers.keys())
            if (!kept.has(key))
                headers.delete(key);
        if (change.clear !== undefined)
            pointers.delete(String(change.clear));
        for (const row of change.snapshots)
            if (kept.has(String(row.id))) {
                headers.set(String(row.id), summary(row));
                pointers.set(String(row.presetId), row.id);
            }
        memory = next;
        serial++;
    }
    TAChatPresetHistory.append = (snapshot) => write({ snapshots: [snapshot] });
    TAChatPresetHistory.setLimit = (presetId, keep, revision) => write({ snapshots: [], limit: { presetId, keep } }, revision);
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
    // A decorated title is only a visual divider when it has no authored body.
    TAChatPresetStitch.isSeparator = (p) => !TAChatPresetStitch.isMarker(p) && !(p.content ?? '').trim() &&
        /(?:[━═─]{2,}|={3,}|-{3,}|\*{3,})/.test(p.name ?? '');
    const includes = (ids, id) => ids.some(value => sameId(value, id));
    function scopeOf(doc, id = doc.meta.activeScopeId) {
        const scope = doc.prompt_order.find(row => sameId(row.character_id, id ?? doc.prompt_order[0]?.character_id));
        check(scope, 'chatPreset.scope');
        return scope;
    }
    TAChatPresetStitch.scopeOf = scopeOf;
    function referencingScopes(id, ...documents) {
        const ids = [];
        for (const doc of documents)
            for (const row of doc?.prompt_order ?? []) {
                if (!includes(ids, row.character_id) && row.order.some(ref => sameId(ref.identifier, id)))
                    ids.push(row.character_id);
            }
        return ids;
    }
    TAChatPresetStitch.referencingScopes = referencingScopes;
    // Selection follows the source order, independent of the order of prompt
    // definitions in the JSON. Visual headings never imply exclusive behavior.
    function sourceGroups(doc, blocks) {
        const config = TAChatPresetUIMeta.read(doc).scope;
        const byId = new Map(blocks.map(b => [String(b.prompt.identifier), b]));
        const groups = [], members = new Map();
        for (const { id, name, members: ids } of config?.groups ?? []) {
            const group = { id, name, blocks: [] };
            for (const member of ids)
                members.set(String(member), group);
            groups.push(group);
        }
        let visual;
        const order = doc.prompt_order.length ? scopeOf(doc).order : doc.prompts;
        for (const ref of order) {
            const key = String(ref.identifier), block = byId.get(key);
            if (!block)
                continue;
            byId.delete(key);
            if (TAChatPresetStitch.isSeparator(block.prompt)) {
                if (!config) {
                    visual = { id: block.prompt.identifier, name: block.prompt.name, blocks: [] };
                    groups.push(visual);
                }
            }
            else
                (config ? members.get(key) : visual)?.blocks.push(block);
        }
        return groups.filter(g => g.blocks.length);
    }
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
        return { blocks, markers, stripped, groups: sourceGroups(doc, blocks), rawParams: doc.rawParams };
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
        const crossScopeImpacts = changes.flatMap(({ id, before }) => {
            if (!before)
                return [];
            const scopeIds = referencingScopes(id, target).filter(other => !sameId(other, scopeId));
            return scopeIds.length ? [{ id, name: before.name || String(id), scopeIds }] : [];
        });
        return { scopeId, anchor, changes, crossScopeImpacts, original: JSON.stringify(target), next };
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
    // Preserve the original editing API. Projection authority lives in one registry.
    function sanitizeForModel(preset, options = {}) {
        return TAChatPresetAI.projectLegacy(preset, options);
    }
    TAChatPresetStitch.sanitizeForModel = sanitizeForModel;
    function checkInput(task, input) {
        check(task === 'chat-preset:explain' || task === 'chat-preset:revise', 'chatPreset.private');
        return TAChatPresetAI.checkInput(task, input);
    }
    TAChatPresetStitch.checkInput = checkInput;
    function validateResponse(task, raw, input) {
        checkInput(task, input);
        return TAChatPresetAI.validateResponse(task, raw, input);
    }
    TAChatPresetStitch.validateResponse = validateResponse;
})(TAChatPresetStitch || (TAChatPresetStitch = {}));
"use strict";
// Model inputs are capabilities, not arbitrary JSON. Only these projectors
// can mint one. Nothing about its authority travels in the wire object.
var TAChatPresetAI;
(function (TAChatPresetAI) {
    const { sameId, isId, valid, hasSensitiveData } = TAChatPresets;
    const { scopeOf, isMarker, isSeparator } = TAChatPresetStitch;
    const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const wellFormed = (v) => typeof v === 'string' && !/[\ud800-\udfff]/u.test(v);
    const text = (v) => wellFormed(v) && !!v.trim();
    function check(condition, code = 'chatPreset.private') {
        if (!condition)
            throw Object.assign(Error(code), { code });
    }
    const architect = 'chat-preset:architect', reconcile = 'chat-preset:reconcile', organize = 'organize_ui', revise = 'chat-preset:revise';
    const prescribe = 'chat-preset:prescribe', advisor = 'stitch_advisor';
    const explainBlock = 'chat-preset:explain_block';
    TAChatPresetAI.symptoms = Object.freeze({
        impersonation: '替玩家说话或行动', cliche: '套话反复出现', ooc: '人设跑偏', conflict: '指令相互冲突',
        pacing: '节奏拖沓', format_drift: '格式或状态栏漂移', token_bloat: '规则过于冗长', macro_issue: '宏或变量异常',
    });
    TAChatPresetAI.reviseModes = Object.freeze({
        slim: '精简瘦身', positive: '正向改写', sharpen: '具体化去空话', adapt_style: '改配文风或题材', split: '长块拆分', custom: '自定义改稿',
    });
    const isReviseMode = (mode) => typeof mode === 'string' && Object.hasOwn(TAChatPresetAI.reviseModes, mode);
    const levels = { concise: 4096, standard: 8192, detailed: 12288 };
    const detailNames = { concise: '精简骨架', standard: '标准骨架', detailed: '详细骨架' };
    const legacyKeys = ['prompts', 'order'];
    const tasks = [
        { task: 'chat-preset:explain', format: 'legacy', label: 'AI 分组解说', stable: legacyKeys, cap: 4096, minimum: 512 },
        { task: explainBlock, format: 'explain_block', label: 'AI 单块白话解读', stable: ['scopeId', 'target'], cap: 2048, minimum: 256 },
        { task: revise, format: 'legacy', label: 'AI 局部改稿', stable: legacyKeys, cap: 16384, minimum: 1024 },
        ...Object.keys(TAChatPresetAI.reviseModes).map((mode) => ({ task: revise, mode, format: mode === 'split' ? 'split' : 'revise',
            label: 'AI 局部改稿', stable: ['scopeId', 'order', 'catalog'], cap: reviseBudget, minimum: 1024 })),
        { task: 'chat-preset:diagnose', format: 'diagnose', label: 'AI 体检诊断', stable: ['scopeId', 'order', 'prompts', 'catalog'], cap: 6144, minimum: 1024 },
        { task: architect, format: 'architect', label: 'AI 搭骨架', stable: [], cap: levels, minimum: 1024 },
        { task: reconcile, mode: organize, format: organize, label: 'AI 整理分组与档位', stable: ['scopeId', 'catalog', 'current'], cap: 6144, minimum: 1024 },
        { task: prescribe, format: 'prescribe', label: 'AI 症状处方', stable: ['scopeId', 'order', 'prompts', 'catalog'], cap: 8192, minimum: 1024 },
        { task: reconcile, mode: advisor, format: advisor, label: 'AI 缝合顾问', stable: ['scopeId', 'order', 'catalog'], cap: 8192, minimum: 1024 },
    ];
    const lookup = (task, mode) => tasks.find(item => item.task === task && item.mode === mode);
    // Task-wide transport policy also applies before a mode is available.
    TAChatPresetAI.hasTask = (task) => tasks.some(item => item.task === task);
    TAChatPresetAI.isPresetTask = (task, mode) => !!lookup(task, mode);
    TAChatPresetAI.taskLabel = (task, mode) => (mode === undefined ? tasks.find(item => item.task === task) : lookup(task, mode))?.label;
    TAChatPresetAI.format = (task, mode) => lookup(task, mode)?.format;
    function descriptor(task, mode) {
        const item = lookup(task, mode);
        check(item);
        return item;
    }
    function stableKeys(task, mode, input) {
        const keys = [...descriptor(task, mode).stable];
        if (input?.workContext && [architect, revise, prescribe].includes(task))
            keys.push('workContext');
        return keys;
    }
    TAChatPresetAI.stableKeys = stableKeys;
    function level(value) {
        if (value === undefined)
            return 'standard';
        check(typeof value === 'string' && Object.hasOwn(levels, value));
        return value;
    }
    const app = globalThis;
    function measure(content) {
        if (app.TAContext?.estimate)
            return app.TAContext.estimate(content);
        const chars = Array.from(content).length;
        return { chars, tokens: typeof TAModelProviders !== 'undefined' ? TAModelProviders.estimatePayload(content) : Math.ceil(chars / 3) };
    }
    function reviseBudget(input) {
        check(Array.isArray(input.targets) && input.targets.length);
        // Estimate the escaped output, including per-block explanations and
        // additional names and roles when one source becomes several parts.
        const bodies = input.targets.map(({ identifier, content }) => ({ identifier, content }));
        const cost = measure(JSON.stringify(bodies)).tokens + 64 + (input.mode === 'split' ? 320 : 48 * bodies.length);
        return cost <= 1500 ? 4096 : cost <= 3500 ? 8192 : 16384;
    }
    function outputBudget(task, input = {}) {
        const { cap } = descriptor(task, input?.mode);
        if (typeof cap === 'function')
            return cap(input);
        return typeof cap === 'number' ? cap : cap[level(object(input?.brief) ? input.brief.detailLevel : undefined)];
    }
    TAChatPresetAI.outputBudget = outputBudget;
    TAChatPresetAI.minimumText = (task, mode) => descriptor(task, mode).minimum;
    TAChatPresetAI.isDiagnostic = (task) => TAChatPresetAI.format(task) === 'diagnose';
    function describeScope(task, input, tr) {
        const base = taskScope(task, input, tr), work = input.workContext;
        if (!object(work) || !object(work.summary))
            return base;
        const summary = work.summary;
        const notes = [base, tr(work.mode === 'genre_generic' ? '同题材通用' : '作品专配')];
        if (object(work.card))
            notes.push(tr('chatPreset.workCard', { name: text(work.card.name) ? work.card.name : '—' }));
        if (work.book)
            notes.push(tr('chatPreset.workBook', { name: text(summary.bookName) ? summary.bookName : '—',
                included: Number(summary.includedEntries), total: Number(summary.totalEntries) }));
        if (object(work.persona))
            notes.push(tr('chatPreset.workPersona', { name: text(work.persona.name) ? work.persona.name : '—' }));
        if (summary.truncated)
            notes.push(tr('参考内容已节选'));
        return notes.join(' · ');
    }
    TAChatPresetAI.describeScope = describeScope;
    function taskScope(task, input, tr) {
        const kind = descriptor(task, input?.mode).format;
        if (kind === 'architect')
            return tr(input.workContext ? 'chatPreset.architectWithWork' : 'chatPreset.architectScope', {
                level: tr(detailNames[level(object(input?.brief) ? input.brief.detailLevel : undefined)])
            });
        const scope = isId(input?.scopeId) ? input.scopeId : '—';
        if (kind === 'explain_block')
            return tr('chatPreset.blockScope', { scope });
        if ((kind === 'revise' || kind === 'split') && isReviseMode(input.mode))
            return tr('chatPreset.reviseScope', {
                scope, mode: tr(TAChatPresetAI.reviseModes[input.mode]), count: Array.isArray(input.targets) ? input.targets.length : 0,
                catalog: Array.isArray(input.catalog) ? input.catalog.length : 0
            });
        if (kind === organize)
            return tr('chatPreset.organizeScope', { scope, count: Array.isArray(input.catalog) ?
                    input.catalog.filter(p => !p.marker && !p.separator).length : 0 });
        const count = Array.isArray(input?.prompts) ? input.prompts.length : 0;
        const catalog = Array.isArray(input.catalog) ? input.catalog.length : 0;
        if (kind === 'prescribe')
            return tr('chatPreset.prescribeScope', { scope, count, catalog,
                symptoms: Array.isArray(input.symptoms) ? input.symptoms.length : 0, samples: Array.isArray(input.chatSamples) ? input.chatSamples.length : 0 });
        if (kind === advisor)
            return tr('chatPreset.stitchAdvisorScope', { scope, catalog,
                count: Array.isArray(input.candidates) ? input.candidates.length : 0 });
        if (kind !== 'diagnose')
            return tr('chatPreset.sent', { count });
        return tr('chatPreset.diagnosticScope', { scope, count, catalog: Array.isArray(input?.catalog) ? input.catalog.length : 0 });
    }
    const projections = new WeakMap();
    function revision(doc, scopeId, task, mode) {
        // A writable proposal is only valid for the exact document reviewed,
        // including drafts that changed before updatedAt was advanced.
        if (task === explainBlock || task === prescribe || task === reconcile || isReviseMode(mode))
            return JSON.stringify(doc);
        const { id, meta, prompts, prompt_order } = doc;
        const scope = prompt_order.find(row => sameId(row.character_id, scopeId));
        return JSON.stringify([id, meta.updatedAt, meta.activeScopeId, meta.noSendIdentifiers, meta.lockedIdentifiers,
            prompts.map(p => p.identifier), scope?.order.map(row => [row.identifier, row.enabled])]);
    }
    // Compare text values, not the serialized envelope. A private block named
    // "identifier" must not match every key in the public schema.
    function checkCopies(value, privateText, code = 'chatPreset.private') {
        if (!privateText.length)
            return;
        if (typeof value === 'string')
            check(!privateText.some(s => value.includes(s)), code);
        else if (value && typeof value === 'object') {
            for (const item of Object.values(value))
                checkCopies(item, privateText, code);
        }
    }
    // Local change detector only. Never persist the document or use its digest
    // as authority to write. Restoration still needs a new projection receipt.
    function documentFingerprint(doc) {
        const source = JSON.stringify(doc);
        let a = 0x811c9dc5, b = 0x9e3779b9;
        for (let i = 0; i < source.length; i++) {
            const unit = source.charCodeAt(i);
            a = Math.imul(a ^ unit, 0x01000193);
            b = Math.imul(b ^ unit, 0x85ebca6b);
            b ^= b >>> 13;
        }
        return [source.length, doc.prompts.length, a >>> 0, b >>> 0].map(n => n.toString(16)).join('-');
    }
    TAChatPresetAI.documentFingerprint = documentFingerprint;
    function source(preset, options, mode) {
        check(options.mode === undefined || options.mode === mode);
        const { sanitized } = TAChatPresets.stripSensitiveFields(preset);
        check(valid(sanitized), 'chatPreset.private');
        const scope = scopeOf(sanitized, options.scopeId);
        const { noSendIdentifiers, lockedIdentifiers } = sanitized.meta;
        const privateIds = new Set(noSendIdentifiers.map(String));
        const hidden = sanitized.prompts.filter(p => privateIds.has(String(p.identifier)));
        const visible = new Map(sanitized.prompts.filter(p => !privateIds.has(String(p.identifier))).map(p => [String(p.identifier), p]));
        const order = scope.order.flatMap(row => {
            const p = visible.get(String(row.identifier));
            return p ? [{ identifier: p.identifier, enabled: row.enabled ?? p.enabled ?? true }] : [];
        });
        // Common short words and isolated macros are not evidence of a paste.
        const distinctive = hidden.map(p => p.content?.trim() ?? '').filter(s => s.length >= 8 && !/^\{\{[^{}]+\}\}$/.test(s));
        function bind(task, input, writable, privateText, targets) {
            check(!hasSensitiveData(input));
            projections.set(input, { task, mode: descriptor(task, mode).mode, revision: revision(preset, scope.character_id, task, mode), scopeId: scope.character_id,
                visibleIds: new Set(visible.keys()), ...targets, writableIds: new Set(writable.map(String)),
                serialized: JSON.stringify(input), source: preset, privateText });
            return input;
        }
        function privateOnly() {
            // A private backup does not make the original private. Compare with
            // complete public definitions before clipping or omitting their bodies.
            const definitions = [...visible.values()];
            return distinctive.filter(s => !definitions.some(p => p.content?.includes(s) || p.name?.includes(s)));
        }
        return { sanitized, scope, lockedIdentifiers, visible, order, distinctive, privateOnly, bind };
    }
    function projectExplainBlock(doc, options) {
        check(object(options) && Object.keys(options).every(k => k === 'scopeId' || k === 'identifier') &&
            isId(options.identifier) && (options.scopeId === undefined || isId(options.scopeId)));
        const { scope, visible, order, privateOnly, bind } = source(doc, options);
        const prompt = visible.get(String(options.identifier));
        check(prompt && !isMarker(prompt) && !isSeparator(prompt));
        const seen = new Set();
        const rows = order.filter(row => {
            const key = String(row.identifier);
            if (seen.has(key))
                return false;
            seen.add(key);
            return true;
        });
        const index = rows.findIndex(row => sameId(row.identifier, prompt.identifier));
        let marker = null;
        const before = [], after = [];
        if (index !== -1)
            for (const [i, row] of rows.entries()) {
                const p = visible.get(String(row.identifier));
                if (isMarker(p)) {
                    if (i < index)
                        marker = String(p.identifier);
                    continue;
                }
                if (i === index || isSeparator(p))
                    continue;
                const info = { name: (p.name ?? '').slice(0, 160).replace(/[\ud800-\udbff]$/, ''),
                    position: p.injection_position ?? 0, depth: p.injection_depth ?? 4, enabled: row.enabled };
                if (i < index) {
                    before.push(info);
                    if (before.length > 2)
                        before.shift();
                }
                else {
                    after.push(info);
                    if (after.length === 2)
                        break;
                }
            }
        const body = prompt.content ?? '', content = body.slice(0, 12000).replace(/[\ud800-\udbff]$/, '');
        const target = { identifier: prompt.identifier, name: prompt.name ?? '', role: prompt.role || 'system', content,
            ...(content.length < body.length ? { truncated: true } : {}), enabled: rows[index]?.enabled ?? false,
            position: prompt.injection_position ?? 0, depth: prompt.injection_depth ?? 4, order: prompt.injection_order ?? 100,
            triggers: [...prompt.injection_trigger ?? []] };
        const input = { scopeId: scope.character_id, target, location: { marker, unlisted: index < 0, before, after } };
        check([target.name, target.content, target.role, ...target.triggers, ...before.map(p => p.name), ...after.map(p => p.name)]
            .every(TAChatPresets.safeLocalText));
        const privateText = privateOnly();
        checkCopies(input, privateText);
        return bind(explainBlock, input, [], privateText);
    }
    TAChatPresetAI.projectExplainBlock = projectExplainBlock;
    function explanation(raw) {
        exact(raw, ['summary', 'whatItControls', 'impactIfDisabled', 'tips']);
        function sentence(value, max) {
            const result = shortText(value, max);
            check(TAChatPresets.safeLocalText(result) && !/[\u202a-\u202e\u2066-\u2069]/u.test(result), responseError);
            return result;
        }
        const { summary, whatItControls, impactIfDisabled, tips } = raw;
        check(tips === undefined || Array.isArray(tips) && tips.length <= 6, responseError);
        return { summary: sentence(summary, 500), whatItControls: sentence(whatItControls, 2000),
            impactIfDisabled: sentence(impactIfDisabled, 1600), ...(tips ? { tips: tips.map(item => sentence(item, 400)) } : {}) };
    }
    function projectLegacy(preset, options = {}) {
        const { lockedIdentifiers, visible, order, distinctive, bind } = source(preset, options);
        const locks = new Set(lockedIdentifiers.map(String));
        const prompts = [...visible.values()].map(p => ({
            identifier: p.identifier, name: p.name ?? '', role: p.role ?? 'system', marker: isMarker(p),
            content: isMarker(p) ? '' : p.content ?? '', locked: locks.has(String(p.identifier)),
            injection_position: p.injection_position ?? 0, injection_depth: p.injection_depth ?? 4,
            injection_order: p.injection_order ?? 100, injection_trigger: [...p.injection_trigger ?? []],
        }));
        check(options.selectedIdentifiers === undefined || Array.isArray(options.selectedIdentifiers), 'chatPreset.private');
        const selectedIdentifiers = [...options.selectedIdentifiers ?? []];
        check(selectedIdentifiers.every(id => isId(id) && prompts.some(p => sameId(id, p.identifier) && !p.locked && !p.marker)) &&
            new Set(selectedIdentifiers.map(String)).size === selectedIdentifiers.length, 'chatPreset.private');
        const input = { prompts, order, selectedIdentifiers, instruction: options.instruction ?? '' };
        // Public authored bodies may deliberately share a phrase or macro.
        const privateText = distinctive.filter(s => !prompts.some(p => p.content.includes(s)));
        check(typeof input.instruction === 'string' && !privateText.some(s => input.instruction.includes(s)));
        return bind(selectedIdentifiers.length ? 'chat-preset:revise' : 'chat-preset:explain', input, selectedIdentifiers, privateText);
    }
    TAChatPresetAI.projectLegacy = projectLegacy;
    // This report has no numeric response fields. Only explicitly declared
    // counters may be converted. Never reinterpret an identifier or a quote.
    function safeCount(value) {
        const count = typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : value;
        return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
    }
    function statistics(value) {
        const summary = {};
        if (object(value))
            for (const key of ['blocks', 'matches', 'hits', 'total']) {
                const n = safeCount(value[key]);
                if (n !== undefined)
                    summary[key] = n;
            }
        return summary;
    }
    const excerptLimit = 4096;
    function projectDiagnose(preset, options = {}) {
        const { sanitized, scope, visible, order, privateOnly, bind } = source(preset, options);
        const { trigger = 'normal', instruction = '', focus = '' } = options;
        check(text(trigger) && typeof instruction === 'string' && typeof focus === 'string');
        const privateText = privateOnly();
        checkCopies({ trigger, focus, instruction }, privateText);
        // Resolve the optional assembly module only on this path. Library and
        // backup workers also load the preset decoder without the assembler.
        const scopeId = scope.character_id;
        const { effective, bypass, separators, lanes } = TAChatPresetAssembly.analyzeEffectiveStructure(sanitized, { scopeId, trigger });
        const enabled = new Map();
        for (const row of order)
            if (!enabled.has(String(row.identifier)))
                enabled.set(String(row.identifier), row.enabled);
        function metadata(item, catalogOnly = false) {
            const { identifier, name, role, marker, position, depth, order, triggers, chars, tokens, reasons } = item;
            const p = visible.get(String(identifier));
            // In the local flow excluded blocks contribute zero. The catalog
            // describes their authored size, without transmitting their bodies.
            const size = catalogOnly && !marker && p.content ? app.TAContext?.estimate(p.content) : undefined;
            return { identifier, name, role, enabled: enabled.get(String(identifier)) ?? p.enabled ?? true, marker,
                position, depth, order, triggers: [...triggers], chars: size?.chars ?? chars, tokens: size?.tokens ?? tokens,
                reasons: reasons.length ? [...reasons] : isSeparator(p) ? ['separator'] : marker ? ['marker'] : [] };
        }
        const prompts = effective.map(item => {
            const body = visible.get(String(item.identifier)).content ?? '';
            const content = body.slice(0, excerptLimit).replace(/[\ud800-\udbff]$/, '');
            return { ...metadata(item), content, ...(content.length < body.length ? { truncated: true } : {}) };
        });
        const sent = new Set(prompts.map(p => String(p.identifier)));
        const catalog = [...bypass, ...separators, ...lanes.map(l => l.marker)].filter(item => {
            const id = String(item.identifier);
            if (!visible.has(id) || sent.has(id) || item.reasons.includes('duplicate'))
                return false;
            sent.add(id);
            return true;
        }).map(item => metadata(item, true));
        const input = { scopeId, order, prompts, catalog, trigger, focus, instruction, clicheSummary: statistics(options.clicheSummary) };
        return bind('chat-preset:diagnose', input, [], privateText);
    }
    TAChatPresetAI.projectDiagnose = projectDiagnose;
    const responseError = 'chatPreset.response';
    function exact(row, keys) {
        check(object(row) && Object.keys(row).every(k => keys.includes(k)), responseError);
    }
    const languages = ['en_strong', 'bilingual', 'zh_only'];
    const families = ['claude', 'gemini', 'deepseek', 'openai', 'local', 'general'];
    const painPoints = ['impersonation', 'cliche', 'ooc', 'omniscience', 'summary_ending', 'repetition',
        'wall_of_text', 'translationese', 'pacing_slow', 'format_drift'];
    const lengths = ['short', 'medium', 'long', 'adaptive'];
    const briefLimits = { name: 120, genre: 300, tone: 300, pov: 200, pacing: 300, rules: 4000, freeNote: 2000 };
    function sanitizeArchitectBrief(raw) {
        const bad = 'chatPreset.badBrief';
        const enums = { ruleLanguage: languages, targetModelFamily: families, lengthFeel: lengths };
        check(object(raw) && !hasSensitiveData(raw) && Object.hasOwn(raw, 'genre') && text(raw.genre) &&
            Object.keys(raw).every(key => key === 'detailLevel' || key === 'painPoints' ||
                Object.hasOwn(enums, key) || Object.hasOwn(briefLimits, key)), bad);
        const brief = { detailLevel: level(raw.detailLevel) };
        for (const [key, max] of Object.entries(briefLimits)) {
            if (!Object.hasOwn(raw, key))
                continue;
            const value = raw[key];
            check(TAChatPresets.safeLocalText(value) && value.length <= max, bad);
            if (value.trim())
                brief[key] = value.trim();
        }
        // Omit absent switches from legacy briefs. The prompt defaults to en_strong.
        for (const [key, list] of Object.entries(enums))
            if (Object.hasOwn(raw, key)) {
                const value = raw[key];
                check(text(value) && list.includes(value), bad);
                brief[key] = value;
            }
        if (Object.hasOwn(raw, 'painPoints')) {
            const points = raw.painPoints;
            check(Array.isArray(points) && points.length <= 10 && points.every(item => painPoints.includes(item)), bad);
            brief.painPoints = [...new Set(points)];
        }
        return brief;
    }
    TAChatPresetAI.sanitizeArchitectBrief = sanitizeArchitectBrief;
    const references = new WeakMap();
    // Generic briefs use only a closed vocabulary of observations. Deleting
    // names alone would still disclose places and names embedded in the prose.
    const cues = {
        mystery: /悬疑|推理|线索|侦探|mystery|detective|clue/i, fantasy: /魔法|奇幻|仙侠|fantasy|magic/i,
        modern: /现代|日常|都市|contemporary|urban/i, historical: /古风|古代|朝廷|historical/i,
        science_fiction: /科幻|星际|太空|science fiction|sci-fi/i, romance: /恋爱|爱情|情感|romance/i,
        dialogue: /对白|对话|dialogue|[「“]/i, restrained: /留白|克制|restrained/i,
        fast: /快节奏|紧凑|fast.paced|brisk/i, slow: /慢热|舒缓|slow.burn/i, player_agency: /代演|抢话|impersonat/i,
        limited_knowledge: /限知|全知|omniscien/i, status_display: /状态栏|status.bar/i,
    };
    function projectWorkContext(options) {
        check(object(options) && Object.keys(options).every(k => ['mode', 'card', 'book', 'persona', 'bookEntryIds'].includes(k)));
        const { mode = 'dedicated', card, book, persona, bookEntryIds } = options;
        check(mode === 'dedicated' || mode === 'genre_generic');
        check([card, book, persona].every(row => row == null || object(row)) && (card || book || persona));
        check(bookEntryIds === undefined || (book && Array.isArray(bookEntryIds) && bookEntryIds.every(isId)));
        const generic = mode === 'genre_generic', wanted = bookEntryIds && new Set(bookEntryIds.map(String));
        const entries = book?.entries ?? [];
        check(Array.isArray(entries));
        const total = object(book?.scope) ? book.scope.totalEntries : undefined;
        const summary = { bookName: '', includedEntries: 0, totalEntries: typeof total === 'number' && Number.isSafeInteger(total) ?
                Math.max(entries.length, total) : entries.length, truncated: false };
        const result = { mode, summary };
        let remaining = 20000;
        function clip(value, max) {
            if (typeof value !== 'string')
                return '';
            let part = value.slice(0, Math.min(max, remaining)).replace(/[\ud800-\udbff]$/, '');
            if (part.length < value.length)
                summary.truncated = true;
            check(TAChatPresets.safeLocalText(part) && !/data:\s*(?:image|audio|video)\//i.test(part));
            if (generic)
                return part;
            // Reserve space for object keys and charge the JSON-escaped text.
            while (JSON.stringify(part).length - 2 > remaining) {
                part = part.slice(0, Math.floor(part.length / 2)).replace(/[\ud800-\udbff]$/, '');
                summary.truncated = true;
            }
            remaining -= JSON.stringify(part).length - 2;
            return part;
        }
        function strings(values, limit) {
            if (!Array.isArray(values))
                return [];
            if (values.length > limit)
                summary.truncated = true;
            return values.slice(0, limit).map(v => clip(v, 100)).filter(Boolean);
        }
        function traits(parts) {
            const sample = JSON.stringify(parts);
            return Object.keys(cues).filter(key => cues[key].test(sample));
        }
        if (card) {
            const ext = object(card.stMetadata) ? card.stMetadata.extensions : undefined;
            const depth = card.depthPromptState === 'cleared' ? null : card.depth_prompt ?? (object(ext) ? ext.depth_prompt : undefined);
            const directives = { system_prompt: clip(card.system_prompt, 2000), post_history_instructions: clip(card.post_history_instructions, 2000),
                ...(object(depth) && text(depth.prompt) ? { depth_prompt: { prompt: clip(depth.prompt, 1200),
                        depth: typeof depth.depth === 'number' && Number.isSafeInteger(depth.depth) && depth.depth >= 0 ? depth.depth : 4,
                        role: depth.role === 'user' || depth.role === 1 ? 'user' :
                            depth.role === 'assistant' || depth.role === 2 ? 'assistant' : 'system' } } : {}) };
            const fields = { tags: strings(card.tags, 12), description: clip(card.description, 2400), personality: clip(card.personality, 1200),
                scenario: clip(card.scenario, 1400), first_mes: clip(card.first_mes, 1000) };
            if (generic)
                result.card = { traits: traits([fields, directives]) };
            else {
                result.card = { name: clip(card.name, 160), ...fields };
                result.cardDirectives = directives;
            }
        }
        if (persona) {
            result.persona = generic ? { traits: traits([clip(persona.description, 1400)]) } :
                { name: clip(persona.name, 160), title: clip(persona.title, 160), description: clip(persona.description, 1400) };
        }
        if (book) {
            const rows = [];
            result.book = { entries: rows };
            if (!generic)
                summary.bookName = clip(book.name, 160);
            let room = 24000 - JSON.stringify(result).length - 12;
            for (const entry of entries) {
                if (!object(entry) || (wanted && (!isId(entry.id) || !wanted.has(String(entry.id)))))
                    continue;
                if (room < 100 || !remaining) {
                    summary.truncated = true;
                    break;
                }
                const comment = clip(entry.comment, 160), keys = strings(entry.keys, 8), content = clip(entry.content, 1200);
                const row = { constant: entry.constant === true, enabled: entry.enabled !== false,
                    ...(generic ? { traits: traits([comment, keys, content]) } : { comment, keys, content }) };
                const size = JSON.stringify(row).length + 1;
                if (size > room) {
                    summary.truncated = true;
                    break;
                }
                room -= size;
                rows.push(row);
            }
            summary.includedEntries = rows.length;
            if (rows.length < summary.totalEntries)
                summary.truncated = true;
        }
        const wire = JSON.stringify(result);
        check(wire.length <= 24000 && !hasSensitiveData(result));
        references.set(result, wire);
        return result;
    }
    TAChatPresetAI.projectWorkContext = projectWorkContext;
    function writingOptions({ workContext, ruleLanguage }, privateText = []) {
        if (ruleLanguage !== undefined)
            check(languages.includes(ruleLanguage));
        if (workContext !== undefined) {
            check(object(workContext) && references.has(workContext) && references.get(workContext) === JSON.stringify(workContext));
            checkCopies(workContext, privateText);
            // A clipped card or entry can contain only the beginning of a private
            // block. A full-text comparison alone would miss a long pasted rule.
            if (object(workContext.summary) && workContext.summary.truncated) {
                checkCopies(workContext, privateText.filter(s => s.length > 96).map(s => s.slice(0, 96)));
            }
        }
        return { ...(workContext ? { workContext } : {}), ...(ruleLanguage ? { ruleLanguage } : {}) };
    }
    function projectArchitect(raw, options = {}) {
        check(object(options) && Object.keys(options).every(key => key === 'workContext'));
        const input = { brief: sanitizeArchitectBrief(raw), ...writingOptions(options) };
        projections.set(input, { task: architect, mode: undefined, serialized: JSON.stringify(input),
            visibleIds: new Set(), writableIds: new Set(), privateText: [] });
        return input;
    }
    TAChatPresetAI.projectArchitect = projectArchitect;
    const placements = ['main', 'before_world', 'after_world', 'after_char', 'before_history', 'after_history', 'at_depth'];
    const triggers = ['normal', 'continue', 'regenerate', 'impersonate', 'quiet'];
    const sampling = {
        temperature: [0, 2], top_p: [0, 1], top_k: [0, 500], frequency_penalty: [-2, 2], presence_penalty: [-2, 2],
        min_p: [0, 1], repetition_penalty: [0, 2],
    };
    // Only schema-declared numbers may be converted. No loose coercion of
    // booleans, empty strings, hexadecimal values or rounded large integers.
    function numberIn(value, min, max, integer = false) {
        if (typeof value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value.trim()) &&
            value.trim().replace(/[-.]/g, '').length <= 15)
            value = Number(value);
        check(typeof value === 'number' && value >= min && value <= max && (!integer || Number.isSafeInteger(value)), responseError);
        return value;
    }
    function shortText(value, max = 120) {
        check(text(value) && value.length <= max, responseError);
        return value;
    }
    function samplingHint(raw) {
        exact(raw, [...Object.keys(sampling), 'note']);
        const hint = {};
        for (const [key, value] of Object.entries(raw)) {
            if (key === 'note') {
                if (value != null)
                    hint.note = shortText(value, 500);
            }
            else
                hint[key] = numberIn(value, ...sampling[key], key === 'top_k');
        }
        return hint;
    }
    // Null is allowed only for inapplicable position fields. At depth,
    // default an omitted number but reject an explicit null.
    function depthFields(item) {
        return { depth: item.depth !== undefined ? numberIn(item.depth, 0, 16, true) : 4,
            order: item.order !== undefined ? numberIn(item.order, 0, 1000, true) : 100 };
    }
    function architecture(raw) {
        exact(raw, ['name', 'summary', 'blocks', 'samplingHint']);
        check(!hasSensitiveData(raw) && Array.isArray(raw.blocks) && raw.blocks.length > 0 && raw.blocks.length <= 24, responseError);
        const blocks = raw.blocks.map((item) => {
            exact(item, ['name', 'role', 'content', 'placement', 'depth', 'order', 'enabled', 'triggers']);
            const { role, placement, enabled = true, triggers: when = [] } = item;
            check(text(role) && ['system', 'user', 'assistant'].includes(role) && text(placement) && placements.includes(placement) &&
                typeof enabled === 'boolean' && Array.isArray(when) && when.every(k => triggers.includes(k)) &&
                new Set(when).size === when.length, responseError);
            const depth = placement === 'at_depth';
            check(depth || (item.depth == null && item.order == null), responseError);
            return { name: shortText(item.name), role, content: shortText(item.content, 12000), placement, enabled, triggers: [...when],
                ...(depth ? depthFields(item) : {}) };
        });
        return { name: shortText(raw.name), summary: shortText(raw.summary, 2000), blocks,
            ...(raw.samplingHint != null ? { samplingHint: samplingHint(raw.samplingHint) } : {}) };
    }
    function checkIndices(indices, length) {
        check(Array.isArray(indices) && indices.every(i => Number.isSafeInteger(i) && i >= 0 && i < length) &&
            new Set(indices).size === indices.length, responseError);
    }
    function selected(items, indices) {
        if (indices === undefined)
            return items;
        checkIndices(indices, items.length);
        const keep = new Set(indices);
        return items.filter((_, i) => keep.has(i));
    }
    const blueprints = new WeakMap();
    function buildArchitectPreset(proposal, options = {}) {
        // Revalidate before materializing. IDs, marker placement, defaults and
        // the optional private slot have no model-supplied representation.
        const result = architecture(proposal), receipt = object(proposal) && blueprints.get(proposal);
        if (receipt) {
            checkInput(architect, receipt.input);
            check(receipt.serialized === JSON.stringify(proposal), 'chatPreset.stale');
        }
        const blocks = selected(result.blocks, options.selectedIndices);
        check(blocks.length, 'chatPreset.selectProposal');
        const doc = TAChatPresets.createDefaultChatPreset(result.name);
        const markers = doc.prompts.filter(isMarker);
        const prompts = [];
        if (options.includePrivateSlot === true) {
            const identifier = TAChatPresets.uid('prompt'), key = '自留空白块';
            const app = globalThis;
            prompts.push({ identifier, name: app.TAI18n?.t(key) ?? key, role: 'system', content: '', marker: false, enabled: false });
            doc.meta.noSendIdentifiers.push(identifier);
        }
        function insert(placement) {
            for (const block of blocks)
                if (block.placement === placement) {
                    const { name, content, role, enabled, triggers, depth, order } = block;
                    prompts.push({ identifier: TAChatPresets.uid('prompt'), name, content, role, enabled, marker: false,
                        injection_trigger: triggers, injection_position: depth === undefined ? 0 : 1,
                        ...(depth === undefined ? {} : { injection_depth: depth, injection_order: order }) });
                }
        }
        insert('main');
        for (const id of TAChatPresets.SYSTEM_MARKER_IDS) {
            if (id === 'worldInfoBefore')
                insert('before_world');
            if (id === 'chatHistory')
                insert('before_history');
            prompts.push(markers.find(p => sameId(p.identifier, id)));
            if (id === 'charPersonality')
                insert('after_char');
            if (id === 'worldInfoAfter')
                insert('after_world');
        }
        insert('after_history');
        insert('at_depth');
        doc.prompts = prompts;
        doc.prompt_order = [{ character_id: 100001, order: prompts.map(p => ({ identifier: p.identifier, enabled: p.enabled ?? true })) }];
        doc.meta.activeScopeId = 100001;
        if (options.applySamplingHint === true && result.samplingHint) {
            for (const [key, value] of Object.entries(result.samplingHint))
                if (Object.hasOwn(sampling, key))
                    doc.rawParams[key] = value;
        }
        check(valid(doc), responseError);
        return doc;
    }
    TAChatPresetAI.buildArchitectPreset = buildArchitectPreset;
    // Imported ST blocks can spell the default role as either absent or empty.
    TAChatPresetAI.canSplitRole = (role) => ['system', 'user', 'assistant'].includes(role || 'system');
    const validReference = (value) => isId(value) && (typeof value !== 'string' || wellFormed(value));
    function otherScopes(doc, scopeId, id) {
        return TAChatPresetStitch.referencingScopes(id, doc).filter(other => !sameId(other, scopeId));
    }
    function snippet(p, marker, separator) {
        const body = marker || separator ? '' : p.content ?? '';
        const excerpt = body.slice(0, 160).replace(/[\ud800-\udbff]$/, '');
        return { excerpt, ...(excerpt.length < body.length ? { truncated: true } : {}) };
    }
    function projectRevise(preset, options) {
        check(object(options) && !hasSensitiveData(options) &&
            Object.keys(options).every(key => ['scopeId', 'mode', 'selectedIdentifiers', 'instruction', 'styleTarget', 'workContext', 'ruleLanguage'].includes(key)));
        const { mode, selectedIdentifiers: ids, instruction = '', styleTarget = '' } = options;
        check(isReviseMode(mode) && (options.scopeId === undefined || validReference(options.scopeId)) &&
            Array.isArray(ids) && ids.length && ids.every(validReference) && new Set(ids.map(String)).size === ids.length);
        check(wellFormed(instruction) && instruction.length <= 2000 && (mode !== 'custom' || instruction.trim()) &&
            wellFormed(styleTarget) && styleTarget.length <= 500 &&
            (mode === 'adapt_style' ? styleTarget.trim() || instruction.trim() : !('styleTarget' in options)));
        const { sanitized, scope, visible, order, lockedIdentifiers, privateOnly, bind } = source(preset, options, mode);
        const scopeId = scope.character_id, privateText = privateOnly(), locks = new Set(lockedIdentifiers.map(String));
        checkCopies({ instruction, styleTarget }, privateText);
        // The catalog is independent of selection. A duplicate order row never
        // changes the effective enabled flag or adds another reference target.
        const listed = new Map();
        for (const row of order)
            if (!listed.has(String(row.identifier)))
                listed.set(String(row.identifier), row);
        function metadata(p) {
            const { identifier, name = '' } = p;
            return { identifier, name, role: p.role || 'system', enabled: listed.get(String(identifier))?.enabled ?? p.enabled ?? true,
                position: p.injection_position ?? 0, depth: p.injection_depth ?? 4, order: p.injection_order ?? 100,
                triggers: [...p.injection_trigger ?? []] };
        }
        const catalog = [...new Set([...listed.keys(), ...visible.keys()])].map(key => {
            const p = visible.get(key), marker = isMarker(p), separator = isSeparator(p);
            return { ...metadata(p), marker, separator, locked: locks.has(key), unlisted: !listed.has(key), ...snippet(p, marker, separator) };
        });
        if (mode === 'split')
            check(ids.length === 1);
        const targets = ids.map(id => {
            const key = String(id), p = visible.get(key);
            check(p && !locks.has(key) && !isMarker(p) && !isSeparator(p) && wellFormed(p.content ?? ''));
            if (mode === 'split') {
                check(listed.has(key), 'chatPreset.anchor');
                check(TAChatPresetAI.canSplitRole(p.role), 'chatPreset.splitRole');
                check(text(p.content));
            }
            return { ...metadata(p), content: p.content ?? '', sharedScopeCount: otherScopes(sanitized, scopeId, id).length };
        });
        const input = { scopeId, order: [...listed.values()], catalog, mode, targets, instruction,
            ...writingOptions(options, privateText), ...(mode === 'adapt_style' ? { styleTarget } : {}) };
        return bind(revise, input, ids, privateText);
    }
    TAChatPresetAI.projectRevise = projectRevise;
    // EJS compiles each message separately. Delimiters may span scriptlets
    // within a message, but never use a later message to close a control block.
    function checkEjsDelimiters(code, fault) {
        const stack = [], closers = { '(': ')', '[': ']', '{': '}' };
        // Recognize regex literals only where an operand can start. Escapes
        // and character classes can contain slashes as well as delimiters.
        const pattern = /\/(?:\\.|\[(?:\\.|[^\]\\\r\n\u2028\u2029])*\]|[^/\\[\r\n\u2028\u2029])+\/[a-z]*/y;
        const word = /[\w$]+/y;
        let quote = '', operand = true;
        for (let i = 0; i < code.length; i++) {
            const c = code[i], next = code[i + 1];
            if (quote) {
                if (c === '\\')
                    i++;
                else if (c === quote) {
                    quote = '';
                    operand = false;
                }
                else if (quote === '\x60' && c === '$' && next === '{') {
                    // Resume the surrounding template after the interpolation, even
                    // when its expression contains nested strings or templates.
                    stack.push('interpolation');
                    quote = '';
                    operand = true;
                    i++;
                }
                continue;
            }
            if (c === '"' || c === "'" || c === '\x60') {
                quote = c;
                continue;
            }
            if (c === '/' && next === '/') {
                while (i < code.length && !/[\r\n\u2028\u2029]/.test(code[i]))
                    i++;
                continue;
            }
            if (c === '/' && next === '*') {
                const end = code.indexOf('*/', i + 2);
                if (end < 0) {
                    fault('ejs:comment');
                    break;
                }
                i = end + 1;
                continue;
            }
            if (/\s/.test(c))
                continue;
            if (c === '/' && operand) {
                pattern.lastIndex = i;
                if (pattern.test(code)) {
                    i = pattern.lastIndex - 1;
                    operand = false;
                    continue;
                }
            }
            word.lastIndex = i;
            const token = word.exec(code);
            if (token) {
                operand = /^(?:return|throw|case|typeof|void|delete|yield|await|in|of|instanceof)$/.test(token[0]);
                i = word.lastIndex - 1;
                continue;
            }
            operand = '([{=,:;!?&|%^~*<>+-/'.includes(c);
            if (closers[c])
                stack.push(closers[c]);
            else if (c === '}' && stack.at(-1) === 'interpolation') {
                stack.pop();
                quote = '\x60';
            }
            else if (c === ')' || c === ']' || c === '}') {
                if (stack.at(-1) === c)
                    stack.pop();
                else
                    fault('ejs:extra:' + c);
            }
        }
        if (quote)
            fault('ejs:quote:' + quote);
        for (const expected of stack)
            fault('ejs:missing:' + expected);
    }
    // Parse each part independently: concatenation could silently repair a
    // macro, code fence or protocol tag torn at a new message boundary.
    function splitStructure(bodies, originalPairs) {
        const faults = new Map(), pairs = new Map();
        const state = new Map(), dynamic = new Set();
        const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
        function remember(key, value) {
            const values = state.get(key) ?? [];
            values.push(value);
            state.set(key, values);
        }
        for (const body of bodies) {
            const tree = TATextSpans.parse(body, undefined, undefined, { templates: true, fullText: true });
            check(!tree.limited, responseError);
            for (const error of tree.errors)
                count(faults, error.code);
            const comments = new Set();
            for (const node of tree.nodes) {
                if (node.kind === 'comment' || (node.parentStart !== undefined && comments.has(node.parentStart))) {
                    comments.add(node.start);
                    continue;
                }
                if (node.incomplete)
                    continue;
                const name = TATextSpans.macroName(node).toLowerCase(), raw = body.slice(node.start, node.end);
                if (/^(?:set|get|add|inc|dec)(?:global)?var$/.test(name)) {
                    // Preserve multiplicity and read/write order for each variable,
                    // without imposing an order on unrelated variables.
                    const variable = node.parts[1]?.map(p => typeof p === 'string' ? p : body.slice(p.start, p.end)).join('').trim();
                    remember((name.includes('global') ? 'global:' : 'local:') + (variable ?? ''), raw);
                }
                else if (name === 'outlet')
                    remember('outlet:' + raw, raw);
                else
                    dynamic.add(raw);
            }
            const scriptlets = [];
            for (const item of tree.templates)
                if (!item.incomplete) {
                    const raw = body.slice(item.start, item.end);
                    remember('ejs', raw);
                    if (!raw.startsWith('<%#') && !raw.startsWith('<%%'))
                        scriptlets.push(raw.slice(2, -2));
                }
            if (scriptlets.length)
                checkEjsDelimiters(scriptlets.join('\n'), key => count(faults, key));
            const code = TATextSpans.markdown(body);
            for (const span of code)
                if (span.incomplete)
                    count(faults, 'fence');
            // Mask examples, macro arguments and EJS before looking for paired
            // tags. A quoted attribute can itself contain angle brackets.
            const skip = [...tree.atoms, ...code].sort((a, b) => a.start - b.start);
            const prose = Array.from(TATextSpans.outside(body, skip), ([, text]) => text).join(' ');
            const tags = /<(\/?)([\p{L}_:][\p{L}\p{N}_.:-]*)(?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?>|\[(\/?)(initvar|mvu_update)\]/giu;
            // Even an HTML void name such as input can be a paired protocol tag.
            const closing = new Set(Array.from(prose.matchAll(/<\/([\p{L}_:][\p{L}\p{N}_.:-]*)\s*>/gu), m => m[1]));
            const pending = new Map(), stack = [];
            for (const hit of prose.matchAll(tags)) {
                const key = hit[2] ? 'xml:' + hit[2] : 'section:' + hit[4].toLowerCase();
                if (/\/>$/.test(hit[0]))
                    continue;
                if (!originalPairs?.has(key) && !closing.has(hit[2]) && /^(?:br|hr|img|input|meta|link|wbr)$/i.test(hit[2] ?? ''))
                    continue;
                const open = pending.get(key) ?? 0;
                if (!hit[1] && !hit[3]) {
                    stack.push(key);
                    pending.set(key, open + 1);
                }
                else if (open) {
                    // An unclosed inner tag cannot cross the end of its parent.
                    while (stack.at(-1) !== key) {
                        const inner = stack.pop();
                        pending.set(inner, pending.get(inner) - 1);
                        count(faults, 'open:' + inner);
                    }
                    stack.pop();
                    pending.set(key, open - 1);
                    count(pairs, key);
                }
                else
                    count(faults, 'close:' + key);
            }
            for (const key of stack)
                count(faults, 'open:' + key);
        }
        return { faults, pairs, state, dynamic };
    }
    function verifySplit(original, parts) {
        const before = splitStructure([original]), after = splitStructure(parts, before.pairs);
        for (const [key, n] of after.faults)
            check(n <= (before.faults.get(key) ?? 0), responseError);
        for (const [key, n] of before.pairs)
            check(n <= (after.pairs.get(key) ?? 0), responseError);
        check(before.state.size === after.state.size, responseError);
        for (const [key, values] of before.state)
            check(JSON.stringify(after.state.get(key)) === JSON.stringify(values), responseError);
        for (const macro of before.dynamic)
            check(after.dynamic.has(macro), responseError);
    }
    const revisions = new WeakMap();
    function rationale(item) {
        return 'rationale' in item ? { rationale: shortText(item.rationale, 2000) } : {};
    }
    function reviseProposal(raw, input, binding) {
        const mode = input.mode;
        check(!('mode' in raw) || raw.mode === mode, responseError);
        const summary = 'summary' in raw ? { summary: shortText(raw.summary, 2000) } : {};
        if (mode === 'split') {
            exact(raw, ['mode', 'summary', 'target', 'parts']);
            const source = input.targets[0];
            check(isId(raw.target) && sameId(raw.target, source.identifier) && Array.isArray(raw.parts) &&
                raw.parts.length >= 2 && raw.parts.length <= 12, responseError);
            const parts = raw.parts.map((item) => {
                exact(item, ['name', 'role', 'content', 'rationale']);
                check(item.role === source.role, responseError);
                return { name: shortText(item.name), role: source.role, content: shortText(item.content, 12000), ...rationale(item) };
            });
            verifySplit(source.content, parts.map(p => p.content));
            const proposal = { mode, ...summary, target: raw.target, parts };
            const partIds = parts.map(() => TAChatPresets.uid('prompt'));
            const used = new Set(binding.source.prompts.map(p => String(p.identifier)));
            // A dangling reference in another scope must not become a live one.
            for (const scope of binding.source.prompt_order)
                for (const row of scope.order)
                    used.add(String(row.identifier));
            check(new Set(partIds).size === parts.length && partIds.every(id => !used.has(id) && !isMarker({ identifier: id })), responseError);
            revisions.set(proposal, { input, serialized: JSON.stringify(proposal), partIds });
            return proposal;
        }
        exact(raw, ['mode', 'summary', 'changes']);
        check(Array.isArray(raw.changes) && raw.changes.length, responseError);
        const seen = new Set(), locked = new Set(binding.source.meta.lockedIdentifiers.map(String));
        const changes = [], omitted = [];
        for (const [index, item] of raw.changes.entries()) {
            exact(item, ['identifier', 'content', 'rationale']);
            const { identifier, content } = item;
            check(validReference(identifier) && text(content), responseError);
            const key = String(identifier), why = rationale(item);
            check(!seen.has(key), responseError);
            seen.add(key);
            if (!binding.writableIds.has(key)) {
                omitted.push({ index, reason: binding.visibleIds.has(key) && locked.has(key) ? 'locked' : 'scope' });
            }
            else
                changes.push({ identifier, content, ...why });
        }
        check(changes.length, responseError);
        const proposal = { mode, ...summary, changes, ...(omitted.length ? { omitted } : {}) };
        revisions.set(proposal, { input, serialized: JSON.stringify(proposal) });
        return proposal;
    }
    function reviewed(doc, proposal, split, scopeId) {
        const receipt = revisions.get(proposal);
        check(receipt && !!receipt.partIds === split && !hasSensitiveData(proposal) &&
            receipt.serialized === JSON.stringify(proposal), responseError);
        const { input } = receipt, binding = projections.get(input);
        check((scopeId === undefined || sameId(scopeId, binding.scopeId)) && binding.revision === JSON.stringify(doc) &&
            (doc === binding.source || binding.revision === JSON.stringify(binding.source)), 'chatPreset.stale');
        check(binding.serialized === JSON.stringify(input) && !hasSensitiveData(input));
        return receipt;
    }
    function summarizeReviseChanges(doc, proposal) {
        const { input } = reviewed(doc, proposal, false);
        const originals = new Map(input.targets.map(p => [String(p.identifier), p]));
        const percent = (a, b) => a ? Math.round((b - a) * 1000 / a) / 10 : null;
        return proposal.changes.map(({ identifier, content }) => {
            const before = measure(originals.get(String(identifier)).content), after = measure(content);
            return { identifier, before, after, charChangePercent: percent(before.chars, after.chars),
                tokenChangePercent: percent(before.tokens, after.tokens), scopeIds: otherScopes(doc, input.scopeId, identifier) };
        });
    }
    TAChatPresetAI.summarizeReviseChanges = summarizeReviseChanges;
    function applyRevise(doc, scopeId, selection) {
        const { proposal, changeIndices } = selection;
        check(isId(scopeId), 'chatPreset.stale');
        reviewed(doc, proposal, false, scopeId);
        const changes = selected(proposal.changes, changeIndices);
        check(changes.length, 'chatPreset.selectProposal');
        const replacements = new Map(changes.map(c => [String(c.identifier), c.content]));
        const next = { ...doc, prompts: doc.prompts.map(p => {
                const content = replacements.get(String(p.identifier));
                return content === undefined ? p : { ...p, content };
            }) };
        check(valid(next), responseError);
        const crossScopeImpacts = changes.flatMap(({ identifier: id }) => {
            const scopeIds = otherScopes(doc, scopeId, id);
            return scopeIds.length ? [{ id, scopeIds }] : [];
        });
        return { next, crossScopeImpacts };
    }
    TAChatPresetAI.applyRevise = applyRevise;
    function applyReviseSplit(doc, scopeId, { proposal }) {
        check(isId(scopeId), 'chatPreset.stale');
        const { partIds } = reviewed(doc, proposal, true, scopeId);
        const { target, parts } = proposal, scope = scopeOf(doc, scopeId);
        const source = doc.prompts.find(p => sameId(p.identifier, target));
        const shared = otherScopes(doc, scopeId, target);
        // Replace the effective row once, discarding only its shadowed duplicates.
        const first = scope.order.findIndex(row => sameId(row.identifier, target));
        check(first >= 0, 'chatPreset.anchor');
        const order = scope.order.flatMap((row, i) => i === first ? partIds.map(identifier => ({ ...structuredClone(row), identifier })) :
            sameId(row.identifier, target) ? [] : [row]);
        const prompt_order = doc.prompt_order.map(s => s === scope ? { ...s, order } : s);
        const retained = prompt_order.some(s => s.order.some(row => sameId(row.identifier, target)));
        check(retained === (shared.length > 0), responseError);
        const children = parts.map(({ name, role, content }, i) => structuredClone({ ...source, identifier: partIds[i], name, role, content }));
        const prompts = doc.prompts.flatMap(p => p !== source ? [p] : retained ? [p, ...children] : children);
        const next = { ...doc, prompts, prompt_order };
        check(valid(next) && doc.prompt_order.every((s, i) => s === scope || next.prompt_order[i] === s), responseError);
        return { next, otherScopes: shared };
    }
    TAChatPresetAI.applyReviseSplit = applyReviseSplit;
    function adviceSource(doc, options, mode) {
        const allowed = mode === advisor ? ['scopeId', 'instruction'] :
            ['scopeId', 'instruction', 'symptoms', 'trigger', 'selectedIdentifiers', 'chatSamples', 'clicheHits', 'workContext', 'ruleLanguage'];
        check(object(options) && !hasSensitiveData(options) && Object.keys(options).every(key => allowed.includes(key)) &&
            (options.scopeId === undefined || validReference(options.scopeId)));
        const { instruction = '' } = options;
        check(wellFormed(instruction) && instruction.length <= 2000);
        const { scope, sanitized, order: rows, visible, lockedIdentifiers, privateOnly, bind } = source(doc, options, mode);
        const privateText = privateOnly(), locked = new Set(lockedIdentifiers.map(String));
        checkCopies(options, privateText);
        const listed = new Map();
        for (const row of rows)
            if (!listed.has(String(row.identifier)))
                listed.set(String(row.identifier), row);
        function metadata(p) {
            const key = String(p.identifier);
            return { identifier: p.identifier, name: p.name ?? '', role: p.role || 'system', marker: isMarker(p),
                separator: isSeparator(p), locked: locked.has(key), enabled: listed.get(key)?.enabled ?? p.enabled ?? true,
                position: p.injection_position ?? 0, depth: p.injection_depth ?? 4, order: p.injection_order ?? 100,
                triggers: [...p.injection_trigger ?? []] };
        }
        return { scopeId: scope.character_id, sanitized, visible, order: [...listed.values()], metadata, privateText, instruction, bind };
    }
    function clipped(p) {
        const body = p.content ?? '', content = body.slice(0, excerptLimit).replace(/[\ud800-\udbff]$/, '');
        return { content, ...(body.length > content.length ? { truncated: true } : {}) };
    }
    function projectPrescribe(preset, options) {
        const { scopeId, sanitized, visible, order, metadata, privateText, instruction, bind } = adviceSource(preset, options);
        const { symptoms: issues = [], trigger = 'normal', selectedIdentifiers: ids = [], chatSamples = [], clicheHits = [] } = options;
        check(Array.isArray(issues) && issues.every(item => text(item) && Object.hasOwn(TAChatPresetAI.symptoms, item)) &&
            new Set(issues).size === issues.length && (issues.length || instruction.trim()) && triggers.includes(trigger));
        check(Array.isArray(ids) && ids.every(id => validReference(id) && visible.has(String(id))) &&
            new Set(ids.map(String)).size === ids.length);
        check(Array.isArray(chatSamples) && chatSamples.length <= 4 && chatSamples.every(s => text(s) && s.length <= 4000));
        check(Array.isArray(clicheHits) && clicheHits.length <= 128);
        // A summary must be attributable to an explicit sample. Never attach
        // the radar's surrounding prose, offsets, or other conversation turns.
        if (clicheHits.length) {
            check(chatSamples.length && typeof TAClicheRadar !== 'undefined');
            const counts = TAClicheRadar.scanMany(chatSamples).counts;
            const seen = new Set();
            for (const hit of clicheHits) {
                check(object(hit) && Object.keys(hit).every(k => ['term', 'count', 'category'].includes(k)) &&
                    !seen.has(hit.term) && counts.some(c => c.term === hit.term && c.count === hit.count &&
                    (hit.category === undefined || c.category === hit.category)));
                seen.add(hit.term);
            }
        }
        const { effective } = TAChatPresetAssembly.analyzeEffectiveStructure(sanitized, { scopeId, trigger });
        const focus = new Set(ids.map(String)), sent = new Set([...effective.map(p => String(p.identifier)), ...focus]);
        const rows = [...visible.values()].map(metadata);
        const prompts = rows.filter(p => sent.has(String(p.identifier)) && !p.marker && !p.separator)
            .map(p => ({ ...p, ...clipped(visible.get(String(p.identifier))), ...(focus.has(String(p.identifier)) ? { focused: true } : {}) }));
        const catalog = rows.filter(p => !sent.has(String(p.identifier)) || p.marker || p.separator)
            .map(p => ({ ...p, ...snippet(visible.get(String(p.identifier)), p.marker, p.separator) }));
        const input = { scopeId, order, prompts, catalog, trigger, symptoms: [...issues], instruction,
            ...writingOptions(options, privateText),
            chatSamples: [...chatSamples], clicheHits: clicheHits.map(hit => ({ ...hit })) };
        checkCopies(input, privateText);
        // An edit replaces the entire body. Catalog excerpts and clipped text
        // are context only, even when the author explicitly focused a long rule.
        const writable = prompts.filter(p => !p.locked && !p.truncated).map(p => p.identifier);
        return bind(prescribe, input, writable, privateText);
    }
    TAChatPresetAI.projectPrescribe = projectPrescribe;
    function projectStitchAdvisor(target, blocks, options = {}) {
        check(Array.isArray(blocks) && blocks.length >= 1 && blocks.length <= 24 && !hasSensitiveData(blocks));
        const { scopeId, visible, order, metadata, privateText, instruction, bind } = adviceSource(target, options, advisor);
        const catalog = [...visible.values()].map(p => ({ ...metadata(p), ...snippet(p, isMarker(p), isSeparator(p)) }));
        checkCopies(blocks, privateText);
        const candidates = blocks.map((block, candidateIndex) => {
            check(object(block) && block.noSend === false && typeof block.locked === 'boolean' && typeof block.enabled === 'boolean' &&
                wellFormed(block.source) && object(block.prompt));
            const { prompt: p, source, enabled } = block;
            check(!isMarker(p), 'chatPreset.marker');
            check(validReference(p.identifier) && wellFormed(p.content ?? '') && wellFormed(p.name ?? '') &&
                wellFormed(p.role ?? '') && [p.injection_position, p.injection_depth, p.injection_order].every(n => n === undefined || Number.isSafeInteger(n)) &&
                (p.injection_trigger === undefined || Array.isArray(p.injection_trigger) && p.injection_trigger.every(wellFormed)));
            return { candidateIndex, identifier: p.identifier, name: p.name ?? '', role: p.role || 'system', source, enabled,
                position: p.injection_position ?? 0, depth: p.injection_depth ?? 4, order: p.injection_order ?? 100,
                triggers: [...p.injection_trigger ?? []], ...clipped(p) };
        });
        const input = { scopeId, order, catalog, mode: advisor, candidates, instruction };
        checkCopies(input, privateText);
        return bind(reconcile, input, [], privateText, { blocks: structuredClone(blocks) });
    }
    TAChatPresetAI.projectStitchAdvisor = projectStitchAdvisor;
    const adviceReceipts = new WeakMap();
    function reviewAdvice(doc, scopeId, proposal, task) {
        const receipt = adviceReceipts.get(proposal);
        check(receipt && !hasSensitiveData(proposal) && receipt.serialized === JSON.stringify(proposal), responseError);
        const { input } = receipt, binding = projections.get(input);
        check(binding.task === task && isId(scopeId) && sameId(scopeId, binding.scopeId) &&
            binding.revision === JSON.stringify(doc), 'chatPreset.stale');
        checkInput(task, input);
        return { binding, ids: receipt.ids };
    }
    function location(item, anchor, anchors) {
        if (anchor === 'at_depth') {
            check(item.anchorId == null, responseError);
            return { anchor, ...depthFields(item) };
        }
        check((anchor === 'before' || anchor === 'after') && item.depth == null && item.order == null &&
            validReference(item.anchorId), responseError);
        return anchors.has(String(item.anchorId)) ? { anchor, anchorId: item.anchorId } : null;
    }
    function prescriptionProposal(raw, input, binding) {
        exact(raw, ['summary', 'prescriptions']);
        check(Array.isArray(raw.prescriptions) && raw.prescriptions.length >= 1 && raw.prescriptions.length <= 4, responseError);
        const summary = shortText(raw.summary, 2000), prescriptions = [], omitted = [];
        const anchors = new Set(input.order.map(p => String(p.identifier)));
        const fixed = new Set(input.catalog.filter(p => p.marker || p.separator).map(p => String(p.identifier)));
        const locked = new Set(binding.source.meta.lockedIdentifiers.map(String)), edits = new Set();
        const tuned = new Set(), toggles = new Set();
        const evidenceSources = [...input.prompts.filter(p => !p.truncated).map(p => p.content), ...input.chatSamples];
        const common = ['action', 'title', 'reason', 'evidence', 'evidenceStatus'];
        for (const [index, item] of raw.prescriptions.entries()) {
            check(object(item), responseError);
            const { action, evidence, evidenceStatus } = item;
            check((evidence == null || wellFormed(evidence) && evidence.length <= excerptLimit) &&
                (evidenceStatus === undefined || evidenceStatus === 'observed' || evidenceStatus === 'unverified'), responseError);
            const observed = evidenceStatus === 'observed' && text(evidence) && evidenceSources.some(body => body.includes(evidence));
            const detail = { title: shortText(item.title), reason: shortText(item.reason, 2000), ...(text(evidence) ? { evidence } : {}),
                evidenceStatus: observed ? 'observed' : 'unverified' };
            if (action === 'sampling_hint') {
                exact(item, [...common, 'samplingHint']);
                const hint = samplingHint(item.samplingHint), keys = Object.keys(hint).filter(key => Object.hasOwn(sampling, key));
                check(keys.length && keys.every(key => !tuned.has(key)), responseError);
                for (const key of keys)
                    tuned.add(key);
                prescriptions.push({ ...detail, action, samplingHint: hint });
            }
            else if (action === 'add') {
                exact(item, [...common, 'name', 'role', 'content', 'placement', 'anchorId', 'depth', 'order', 'enabled', 'triggers']);
                const { role, enabled = true, triggers: when = [] } = item;
                check(text(role) && TAChatPresetAI.canSplitRole(role) && typeof enabled === 'boolean' && Array.isArray(when) &&
                    when.every(key => triggers.includes(key)) && new Set(when).size === when.length, responseError);
                const name = shortText(item.name), content = shortText(item.content, 12000);
                const where = location(item, item.placement, anchors);
                if (!where) {
                    omitted.push({ index, reason: 'scope' });
                    continue;
                }
                const { anchor: placement, ...position } = where;
                prescriptions.push({ ...detail, action, name, role, content, enabled, triggers: [...when], placement, ...position });
            }
            else {
                check(action === 'edit' || action === 'toggle_hint', responseError);
                exact(item, [...common, 'target', action === 'edit' ? 'content' : 'suggestedEnabled']);
                const { target, suggestedEnabled } = item;
                check(validReference(target), responseError);
                const key = String(target);
                if (action === 'edit') {
                    check(!edits.has(key), responseError);
                    edits.add(key);
                    const content = shortText(item.content, 12000);
                    if (!binding.writableIds.has(key)) {
                        omitted.push({ index, reason: binding.visibleIds.has(key) && locked.has(key) ? 'locked' : 'scope' });
                        continue;
                    }
                    prescriptions.push({ ...detail, action, target, content });
                }
                else {
                    check(typeof suggestedEnabled === 'boolean' && !toggles.has(key), responseError);
                    toggles.add(key);
                    if (!anchors.has(key) || fixed.has(key)) {
                        omitted.push({ index, reason: 'scope' });
                        continue;
                    }
                    prescriptions.push({ ...detail, action, target, suggestedEnabled });
                }
            }
        }
        check(prescriptions.length, responseError);
        const proposal = { summary, prescriptions, ...(omitted.length ? { omitted } : {}) };
        // A preview and its final selection must use the same locally minted IDs.
        const ids = new Map(), doc = binding.source;
        const used = new Set(doc.prompts.map(p => String(p.identifier)));
        for (const scope of doc.prompt_order)
            for (const row of scope.order)
                used.add(String(row.identifier));
        prescriptions.forEach((p, i) => {
            if (p.action !== 'add')
                return;
            const identifier = TAChatPresets.uid('prompt');
            check(validReference(identifier) && !used.has(String(identifier)) && !isMarker({ identifier }), responseError);
            ids.set(i, identifier);
            used.add(String(identifier));
        });
        adviceReceipts.set(proposal, { input, serialized: JSON.stringify(proposal), ids });
        return proposal;
    }
    function applyPrescribe(doc, scopeId, { proposal, indices }) {
        const { ids } = reviewAdvice(doc, scopeId, proposal, prescribe);
        check(indices != null, 'chatPreset.selectProposal');
        const items = selected(proposal.prescriptions, indices).filter(p => p.action !== 'toggle_hint');
        check(items.length, 'chatPreset.selectProposal');
        const next = structuredClone(doc), { order } = scopeOf(next, scopeId), tails = new Map();
        const crossScopeImpacts = [];
        for (const item of items) {
            if (item.action === 'edit') {
                const id = item.target, scopeIds = otherScopes(doc, scopeId, id);
                next.prompts.find(p => sameId(p.identifier, id)).content = item.content;
                if (scopeIds.length)
                    crossScopeImpacts.push({ id, scopeIds });
            }
            else if (item.action === 'sampling_hint') {
                for (const [key, value] of Object.entries(item.samplingHint))
                    if (Object.hasOwn(sampling, key))
                        next.rawParams[key] = value;
            }
            else if (item.action === 'add') {
                const identifier = ids.get(proposal.prescriptions.indexOf(item));
                const { name, role, content, enabled, triggers: when, placement, anchorId, depth, order: priority } = item;
                next.prompts.push({ identifier, name, role, content, enabled, marker: false, injection_trigger: [...when],
                    injection_position: placement === 'at_depth' ? 1 : 0, ...(placement === 'at_depth' ? { injection_depth: depth, injection_order: priority } : {}) });
                let position = order.length;
                if (placement !== 'at_depth') {
                    const anchor = placement === 'after' ? tails.get(String(anchorId)) ?? anchorId : anchorId;
                    position = order.findIndex(p => sameId(p.identifier, anchor));
                    check(position >= 0, 'chatPreset.anchor');
                    if (placement === 'after') {
                        position++;
                        tails.set(String(anchorId), identifier);
                    }
                }
                order.splice(position, 0, { identifier, enabled });
            }
        }
        check(valid(next), responseError);
        return { next, crossScopeImpacts };
    }
    TAChatPresetAI.applyPrescribe = applyPrescribe;
    function advisorProposal(raw, input, binding) {
        exact(raw, ['mode', 'summary', 'placements', 'conflicts']);
        check((!('mode' in raw) || raw.mode === advisor) && Array.isArray(raw.placements) &&
            raw.placements.length > 0 && raw.placements.length <= input.candidates.length &&
            (!('conflicts' in raw) || Array.isArray(raw.conflicts)), responseError);
        const anchors = new Set(input.order.map(p => String(p.identifier))), seen = new Set();
        const placements = [], conflicts = [], omitted = [];
        const doc = binding.source, locked = new Set(doc.meta.lockedIdentifiers.map(String));
        for (const [index, item] of raw.placements.entries()) {
            exact(item, ['candidateIndex', 'anchor', 'anchorId', 'depth', 'order', 'conflictPolicy', 'rationale']);
            const candidateIndex = numberIn(item.candidateIndex, 0, input.candidates.length - 1, true);
            const { conflictPolicy = 'rename' } = item;
            check(!seen.has(candidateIndex) && (conflictPolicy === 'rename' || conflictPolicy === 'overwrite'), responseError);
            seen.add(candidateIndex);
            const where = location(item, item.anchor, anchors), why = rationale(item);
            const id = input.candidates[candidateIndex].identifier, prior = doc.prompts.find(p => sameId(p.identifier, id));
            const overwrite = prior && conflictPolicy === 'overwrite';
            if (!where || overwrite && (!binding.visibleIds.has(String(id)) || sameId(where.anchorId, id))) {
                omitted.push({ section: 'placements', index, reason: 'scope' });
                continue;
            }
            if (overwrite && (locked.has(String(id)) || isMarker(prior))) {
                omitted.push({ section: 'placements', index, reason: 'locked' });
                continue;
            }
            placements.push({ candidateIndex, ...where, conflictPolicy, ...why });
        }
        check(placements.length, responseError);
        const reported = Array.isArray(raw.conflicts) ? raw.conflicts : [];
        for (const [index, item] of reported.entries()) {
            exact(item, ['candidateIndex', 'targetIdentifiers', 'severity', 'detail', 'suggestion']);
            const { targetIdentifiers: ids, severity } = item;
            check(Array.isArray(ids) && ids.length && ids.every(validReference) && new Set(ids.map(String)).size === ids.length &&
                text(severity) && severities.has(severity), responseError);
            const candidateIndex = numberIn(item.candidateIndex, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, true);
            const detail = shortText(item.detail, 2000), suggestion = shortText(item.suggestion, 2000);
            if (candidateIndex < 0 || candidateIndex >= input.candidates.length || !ids.every(id => binding.visibleIds.has(String(id)))) {
                omitted.push({ section: 'conflicts', index, reason: 'scope' });
                continue;
            }
            conflicts.push({ candidateIndex, targetIdentifiers: [...ids], severity, detail, suggestion });
        }
        const proposal = { mode: advisor, ...('summary' in raw ? { summary: shortText(raw.summary, 2000) } : {}),
            placements, conflicts, ...(omitted.length ? { omitted } : {}) };
        adviceReceipts.set(proposal, { input, serialized: JSON.stringify(proposal) });
        return proposal;
    }
    function applyStitchAdvisor(doc, scopeId, { proposal, indices, policyOverrides = {} }) {
        const { binding } = reviewAdvice(doc, scopeId, proposal, reconcile);
        // Both selection and overrides refer to displayed (non-omitted) placement
        // indices. Only candidateIndex can address a source, even for equal IDs.
        const rows = proposal.placements;
        check(indices?.length, 'chatPreset.selectProposal');
        checkIndices(indices, rows.length);
        check(policyOverrides && typeof policyOverrides === 'object' &&
            Object.keys(policyOverrides).every(k => /^(0|[1-9]\d*)$/.test(k) && Number(k) < rows.length &&
                ['overwrite', 'rename'].includes(policyOverrides[Number(k)])), responseError);
        const changes = [], crossScopeImpacts = [];
        const inserted = new Set(), tails = new Map();
        let next = doc;
        for (const i of indices) {
            const row = rows[i], block = binding.blocks[row.candidateIndex], key = String(block.prompt.identifier);
            const conflictPolicy = Object.hasOwn(policyOverrides, i) ? policyOverrides[i] : row.conflictPolicy;
            if (conflictPolicy === 'overwrite') {
                check(!inserted.has(key), 'chatPreset.collision');
                check(!doc.meta.noSendIdentifiers.some(id => sameId(id, block.prompt.identifier)));
                check(!sameId(row.anchorId, block.prompt.identifier), 'chatPreset.collision');
            }
            const anchorId = row.anchor === 'after' ? tails.get(String(row.anchorId)) ?? row.anchorId : row.anchorId;
            const plan = TAChatPresetStitch.planStitch(next, [block], { scopeId, anchor: row.anchor, anchorId,
                depth: row.depth, order: row.order, conflictPolicy });
            next = plan.next;
            changes.push(...plan.changes);
            crossScopeImpacts.push(...plan.crossScopeImpacts);
            const id = plan.changes[0].id;
            inserted.add(String(id));
            if (row.anchor === 'after')
                tails.set(String(row.anchorId), id);
        }
        check(valid(next), responseError);
        return { scopeId, changes, crossScopeImpacts, next };
    }
    TAChatPresetAI.applyStitchAdvisor = applyStitchAdvisor;
    function projectOrganizeUI(preset, options = {}) {
        const { sanitized, scope, visible, order, lockedIdentifiers, privateOnly, bind } = source(preset, options, organize);
        const scopeId = scope.character_id, previous = TAChatPresetUIMeta.read(sanitized, scopeId);
        check(previous.status === 'valid' || previous.status === 'absent', 'chatPreset.badConfig');
        // read() intentionally tolerates stale references for manual cleanup.
        // Check the complete local scope before hiding private rows or spending a request.
        const prior = previous.scope;
        if (prior)
            TAChatPresetUIMeta.configure(sanitized, scopeId, prior);
        const { instruction = '' } = options, privateText = privateOnly();
        check(wellFormed(instruction) && instruction.length <= 2000);
        checkCopies(instruction, privateText);
        const seen = new Set(), members = new Set(), locked = new Set(lockedIdentifiers.map(String));
        const catalog = order.flatMap(({ identifier, enabled }) => {
            const key = String(identifier);
            if (seen.has(key))
                return [];
            seen.add(key);
            const p = visible.get(key), marker = isMarker(p), separator = TAChatPresetStitch.isSeparator(p);
            if (!marker && !separator)
                members.add(key);
            return [{ identifier, name: p.name ?? '', role: p.role ?? 'system', enabled, marker, separator, locked: locked.has(key),
                    position: p.injection_position ?? 0, depth: p.injection_depth ?? 4, order: p.injection_order ?? 100,
                    ...snippet(p, marker, separator) }];
        });
        check(members.size, 'chatPreset.noCandidates');
        const allowed = (id) => members.has(String(id)), toggle = (id) => allowed(id) && !locked.has(String(id));
        // Keep the exact editable IDs local. Names need not be unique in an
        // existing scope and may also belong to shortcuts hidden from the model.
        const publicName = (name) => !privateText.some(s => name.includes(s));
        const groups = prior?.groups.filter(g => publicName(g.name) && g.members.every(allowed)) ?? [];
        const presets = prior?.presets.filter(p => publicName(p.name) && [...p.enable, ...p.disable].every(toggle)) ?? [];
        const organizer = { members, locked, groupIds: new Set(groups.map(g => String(g.id))), presetIds: new Set(presets.map(p => String(p.id))) };
        const current = prior && {
            groups: groups.map(g => ({ name: g.name, members: [...g.members], exclusive: g.exclusive ?? false })),
            presets: presets.map(p => ({ name: p.name, enable: [...p.enable], disable: [...p.disable] })),
            toggleableIdentifiers: prior.toggleableIdentifiers.filter(toggle),
        };
        const input = { mode: organize, scopeId, catalog, ...(current ? { current } : {}), instruction };
        return bind(reconcile, input, [], privateText, { visibleIds: seen, organizer });
    }
    TAChatPresetAI.projectOrganizeUI = projectOrganizeUI;
    const proposals = new WeakMap();
    function idList(value) {
        check(Array.isArray(value) && value.every(id => isId(id) && (typeof id !== 'string' || wellFormed(id))) &&
            new Set(value.map(String)).size === value.length, responseError);
        return [...value];
    }
    function organizeProposal(raw, input, binding) {
        exact(raw, ['mode', 'summary', 'groups', 'presets', 'toggleableIdentifiers']);
        check(!('mode' in raw) || raw.mode === organize, responseError);
        const { groups = [], presets = [], toggleableIdentifiers = [] } = raw;
        check(Array.isArray(groups) && Array.isArray(presets), responseError);
        const { members, locked, groupIds, presetIds } = binding.organizer;
        const omitted = [];
        function allowed(section, index, ids) {
            const reason = ids.some(id => !members.has(String(id))) ? 'scope' :
                section !== 'groups' && ids.some(id => locked.has(String(id))) ? 'locked' : '';
            if (reason)
                omitted.push({ section, index, reason });
            return !reason;
        }
        const assigned = new Set(), names = new Set();
        function uniqueName(value) {
            const name = shortText(value).trim();
            check(!names.has(name), responseError);
            names.add(name);
            return name;
        }
        const proposed = groups.map((item) => {
            exact(item, ['name', 'members', 'exclusive']);
            const name = uniqueName(item.name), members = idList(item.members), exclusive = item.exclusive ?? false;
            check(members.length && (!('exclusive' in item) || typeof item.exclusive === 'boolean'), responseError);
            for (const id of members) {
                check(!assigned.has(String(id)), responseError);
                assigned.add(String(id));
            }
            return { name, members, exclusive: exclusive === true };
        });
        names.clear();
        const modes = presets.map((item) => {
            exact(item, ['name', 'enable', 'disable']);
            const name = uniqueName(item.name), enable = idList(item.enable), disable = idList(item.disable);
            const on = new Set(enable.map(String));
            check(enable.length + disable.length > 0 && !disable.some(id => on.has(String(id))), responseError);
            for (const group of proposed)
                if (group.exclusive)
                    check(group.members.filter(id => on.has(String(id))).length < 2, responseError);
            return { name, enable, disable };
        });
        const result = {
            mode: organize, ...('summary' in raw ? { summary: shortText(raw.summary, 2000) } : {}),
            groups: proposed.filter((g, i) => allowed('groups', i, g.members)),
            presets: modes.filter((p, i) => allowed('presets', i, [...p.enable, ...p.disable])),
            toggleableIdentifiers: idList(toggleableIdentifiers).filter((id, i) => allowed('toggleableIdentifiers', i, [id])),
            ...(omitted.length ? { omitted } : {}),
        };
        check(result.groups.length || result.presets.length || result.toggleableIdentifiers.length, responseError);
        const listed = new Set([...input.current?.toggleableIdentifiers ?? [], ...result.toggleableIdentifiers].map(String));
        for (const preset of result.presets) {
            // Missing permissions become explicit review options. Never grant
            // them automatically behind an unchecked box at adoption time.
            for (const id of [...preset.enable, ...preset.disable])
                if (!listed.has(String(id))) {
                    listed.add(String(id));
                    result.toggleableIdentifiers.push(id);
                }
        }
        // Resolve names once against the original public rows. Keep the local
        // IDs and snapshot out of the wire response, history and editable preview.
        const doc = binding.source, old = TAChatPresetUIMeta.read(doc, input.scopeId).scope;
        const local = structuredClone({
            groups: result.groups.map(g => ({ ...g, id: old?.groups.find(row => groupIds.has(String(row.id)) &&
                    row.name === g.name)?.id ?? TAChatPresets.uid('group') })),
            presets: result.presets.map(p => ({ ...p, id: old?.presets.find(row => presetIds.has(String(row.id)) &&
                    row.name === p.name)?.id ?? TAChatPresets.uid('mode') })),
            toggleableIdentifiers: result.toggleableIdentifiers,
        });
        // Validate all retained and proposed shortcuts together. Never disclose
        // which local (possibly hidden) row made the proposal inconsistent.
        try {
            mergeShortcuts(doc, input.scopeId, binding.organizer, local);
        }
        catch {
            check(false, responseError);
        }
        proposals.set(result, { input, serialized: JSON.stringify(result), local });
        return result;
    }
    function applyOrganizeUI(doc, scopeId, selection) {
        const { proposal, groupIndices, presetIndices, toggleIndices } = selection;
        const receipt = proposals.get(proposal);
        check(receipt && !hasSensitiveData(proposal) && receipt.serialized === JSON.stringify(proposal), responseError);
        const { input, local } = receipt, binding = projections.get(input);
        check(sameId(binding.scopeId, scopeId) && binding.revision === revision(doc, scopeId, reconcile, organize) &&
            (doc === binding.source || binding.revision === revision(binding.source, scopeId, reconcile, organize)), 'chatPreset.stale');
        check(binding.serialized === JSON.stringify(input) && !hasSensitiveData(input));
        const groups = selected(local.groups, groupIndices), presets = selected(local.presets, presetIndices);
        const toggleableIdentifiers = selected(local.toggleableIdentifiers, toggleIndices);
        check(groups.length || presets.length || toggleableIdentifiers.length, 'chatPreset.selectProposal');
        const before = JSON.stringify([doc.prompts, doc.prompt_order]);
        const result = mergeShortcuts(doc, input.scopeId, binding.organizer, { groups, presets, toggleableIdentifiers });
        check(before === JSON.stringify([result.prompts, result.prompt_order]), responseError);
        return result;
    }
    TAChatPresetAI.applyOrganizeUI = applyOrganizeUI;
    function mergeShortcuts(doc, scopeId, editable, { groups, presets, toggleableIdentifiers }) {
        const old = TAChatPresetUIMeta.read(doc, scopeId).scope;
        const moved = new Set(groups.flatMap(g => g.members.map(String)));
        // A mixed private group stays intact. configure() rejects any attempt to
        // assign one of its public members to a second group.
        const next = { ...old, scopeId: old?.scopeId ?? scopeId,
            groups: (old?.groups ?? []).map(g => editable.groupIds.has(String(g.id)) ?
                { ...g, members: g.members.filter(id => !moved.has(String(id))) } : g),
            presets: [...old?.presets ?? []], toggleableIdentifiers: [...old?.toggleableIdentifiers ?? []] };
        for (const group of groups) {
            const match = next.groups.find(g => editable.groupIds.has(String(g.id)) && sameId(g.id, group.id));
            if (match) {
                match.members.push(...group.members);
                match.exclusive = group.exclusive;
            }
            else
                next.groups.push(group);
        }
        next.groups = next.groups.filter(g => g.members.length);
        for (const preset of presets) {
            const index = next.presets.findIndex(p => editable.presetIds.has(String(p.id)) && sameId(p.id, preset.id));
            if (index >= 0)
                next.presets[index] = { ...next.presets[index], ...preset };
            else
                next.presets.push(preset);
        }
        const permitted = new Set(next.toggleableIdentifiers.map(String));
        for (const id of toggleableIdentifiers) {
            if (permitted.has(String(id)))
                continue;
            permitted.add(String(id));
            next.toggleableIdentifiers.push(id);
        }
        return TAChatPresetUIMeta.configure(doc, scopeId, next);
    }
    function checkInput(task, input, mode) {
        const binding = projections.get(input);
        check(binding && binding.task === task && TAChatPresetAI.isPresetTask(task, binding.mode) && (mode === undefined || mode === binding.mode) &&
            (binding.mode === undefined ? !('mode' in input) : 'mode' in input && input.mode === binding.mode) &&
            !hasSensitiveData(input) && binding.serialized === JSON.stringify(input));
        if (binding.source)
            check(binding.revision === revision(binding.source, binding.scopeId, task, binding.mode), task === prescribe || binding.mode === advisor || isReviseMode(binding.mode) ? 'chatPreset.stale' : 'chatPreset.private');
        return input;
    }
    TAChatPresetAI.checkInput = checkInput;
    // Also check the original envelope, before discarding explanatory notes.
    function checkResponse(task, raw, input) {
        checkInput(task, input);
        check(object(raw) && !hasSensitiveData(raw), 'chatPreset.response');
        checkCopies(raw, projections.get(input).privateText, task === prescribe || task === reconcile || 'targets' in input ? responseError : 'chatPreset.private');
    }
    TAChatPresetAI.checkResponse = checkResponse;
    // A literal hash-prefixed private ID must not be redirected to a public target.
    function hasLiteralId(input, id) {
        return projections.get(input)?.source?.prompts.some(p => sameId(p.identifier, id));
    }
    TAChatPresetAI.hasLiteralId = hasLiteralId;
    const fields = new Set(['severity', 'category', 'title', 'detail', 'identifiers', 'evidence', 'evidenceStatus', 'suggestion']);
    const severities = new Set(['high', 'medium', 'low', 'info']);
    const categories = new Set(['conflict', 'redundancy', 'order', 'macro', 'token_bloat', 'cliche', 'other']);
    function report(raw, input, binding) {
        check(Object.keys(raw).length === 2 && text(raw.summary) && Array.isArray(raw.findings), 'chatPreset.response');
        const findings = [], omitted = [];
        const bodies = new Map(input.prompts.filter(p => !p.truncated).map(p => [String(p.identifier), p.content]));
        for (const [index, row] of raw.findings.entries()) {
            if (!object(row) || !Object.keys(row).every(key => fields.has(key)) ||
                !text(row.severity) || !severities.has(row.severity) || !text(row.category) || !categories.has(row.category) ||
                !text(row.title) || !text(row.detail) || !text(row.suggestion) ||
                (row.evidence != null && !wellFormed(row.evidence)) ||
                ('evidenceStatus' in row && row.evidenceStatus !== 'observed' && row.evidenceStatus !== 'unverified') ||
                ('identifiers' in row && !Array.isArray(row.identifiers))) {
                omitted.push({ index, reason: 'format' });
                continue;
            }
            const ids = Array.isArray(row.identifiers) ? row.identifiers : [];
            if (!ids.every(id => isId(id) && binding.visibleIds.has(String(id))) || new Set(ids.map(String)).size !== ids.length) {
                omitted.push({ index, reason: 'scope' });
                continue;
            }
            // A cropped excerpt or a title in the catalog cannot substantiate a
            // claim about the full text. Only a verbatim quote can be observed.
            const { evidence: quote, ...finding } = row;
            const quoted = text(quote);
            const observed = row.evidenceStatus === 'observed' && quoted && ids.length > 0 &&
                ids.every(id => bodies.has(String(id))) && ids.some(id => bodies.get(String(id)).includes(quote));
            if (quoted)
                finding.evidence = quote;
            finding.evidenceStatus = observed ? 'observed' : 'unverified';
            findings.push(finding);
        }
        check(!raw.findings.length || findings.length, 'chatPreset.response');
        return { summary: raw.summary, findings, ...(omitted.length ? { omitted } : {}) };
    }
    // Saved content crosses a storage boundary. Reject embedded credentials as
    // well as credential fields, even in display text and omitted diagnostics.
    function safeProposalData(value, doc) {
        if (hasSensitiveData(value))
            return false;
        const privateIds = new Set(doc?.meta.noSendIdentifiers.map(String));
        const hidden = doc?.prompts.filter(p => privateIds.has(String(p.identifier)))
            .map(p => p.content?.trim()).filter((body) => !!body) ?? [];
        function safe(item) {
            if (typeof item === 'string')
                return TAChatPresets.safeLocalText(item) && !hidden.some(body => item.includes(body));
            return !item || typeof item !== 'object' || Object.values(item).every(safe);
        }
        return safe(value);
    }
    TAChatPresetAI.safeProposalData = safeProposalData;
    function restoreArchitectProposal(raw) {
        check(safeProposalData(raw), responseError);
        return architecture(raw);
    }
    TAChatPresetAI.restoreArchitectProposal = restoreArchitectProposal;
    // Serialized proposals have no write authority. Replay the minimal parameters
    // against the current document, never a stored projection or old permissions.
    function restoreTargetProposal(kind, doc, params, raw) {
        check(object(params) && object(raw) && safeProposalData({ params, raw }, doc), responseError);
        const { omitted, ...response } = raw;
        if (kind === 'revise') {
            exact(params, ['scopeId', 'mode', 'selectedIdentifiers', 'instruction', 'styleTarget']);
            return validateResponse(revise, response, projectRevise(doc, params));
        }
        if (kind === 'prescribe') {
            exact(params, ['scopeId', 'symptoms', 'trigger', 'instruction', 'selectedIdentifiers', 'chatSamples', 'clicheHits']);
            return validateResponse(prescribe, response, projectPrescribe(doc, params));
        }
        check(kind === 'organize', responseError);
        exact(params, ['scopeId', 'instruction']);
        return validateResponse(reconcile, response, projectOrganizeUI(doc, params));
    }
    TAChatPresetAI.restoreTargetProposal = restoreTargetProposal;
    function validateResponse(task, raw, input) {
        checkResponse(task, raw, input);
        const binding = projections.get(input);
        check(object(raw), 'chatPreset.response');
        if ('target' in input)
            return explanation(raw);
        if ('brief' in input) {
            const proposal = architecture(raw);
            blueprints.set(proposal, { input, serialized: JSON.stringify(proposal) });
            return proposal;
        }
        if ('targets' in input)
            return reviseProposal(raw, input, binding);
        if ('symptoms' in input)
            return prescriptionProposal(raw, input, binding);
        if ('candidates' in input)
            return advisorProposal(raw, input, binding);
        if ('mode' in input)
            return organizeProposal(raw, input, binding);
        if ('catalog' in input)
            return report(raw, input, binding);
        check(Object.keys(raw).length === 1, 'chatPreset.response');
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
            check(binding.writableIds.has(String(id)) && !seen.has(String(id)), 'chatPreset.response');
            seen.add(String(id));
            return { identifier: id, content: row.content };
        });
        return { changes };
    }
    TAChatPresetAI.validateResponse = validateResponse;
})(TAChatPresetAI || (TAChatPresetAI = {}));
"use strict";
// Optional author-defined shortcuts. Reading an external preset never materializes defaults.
var TAChatPresetUIMeta;
(function (TAChatPresetUIMeta) {
    const { isId, sameId } = TAChatPresets;
    const { isMarker, isSeparator, scopeOf } = TAChatPresetStitch;
    const key = 'quilvori_preset_ui';
    const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const has = (list, id) => list.some(other => sameId(other, id));
    function unique(ids) {
        if (!Array.isArray(ids))
            return false;
        const seen = new Map();
        for (const id of ids) {
            if (!isId(id) || sameId(seen.get(String(id)), id))
                return false;
            seen.set(String(id), id);
        }
        return true;
    }
    function named(rows) {
        return Array.isArray(rows) && rows.every(r => object(r) && typeof r.name === 'string' && r.name.trim()) &&
            unique(rows.map(r => r.id));
    }
    function validScope(value) {
        if (!object(value) || !isId(value.scopeId) || !unique(value.toggleableIdentifiers) ||
            !named(value.groups) || !named(value.presets))
            return false;
        const members = [];
        for (const group of value.groups) {
            if (!unique(group.members) || !group.members.length ||
                (group.exclusive !== undefined && typeof group.exclusive !== 'boolean'))
                return false;
            for (const id of group.members)
                members.push(id);
        }
        // A block has a single group in its scope. Modes may reuse those blocks.
        return unique(members) && value.presets.every(p => unique(p.enable) && unique(p.disable) &&
            p.enable.length + p.disable.length > 0 && unique([...p.enable, ...p.disable]));
    }
    function read(doc, id = doc.meta.activeScopeId) {
        const ext = doc.rawParams.extensions;
        if (ext === undefined)
            return { status: 'absent' };
        if (!object(ext))
            return { status: 'invalid' };
        if (!Object.hasOwn(ext, key))
            return { status: 'absent' };
        const value = ext[key];
        if (!object(value) || !Object.hasOwn(value, 'version'))
            return { status: 'invalid' };
        if (value.version !== 1)
            return { status: 'unsupported' };
        if (!Array.isArray(value.scopes) || !value.scopes.every(validScope) ||
            !unique(value.scopes.map(s => s.scopeId)))
            return { status: 'invalid' };
        const config = value;
        return { status: 'valid', config, scope: config.scopes.find(s => sameId(s.scopeId, id ?? doc.prompt_order[0]?.character_id)) };
    }
    TAChatPresetUIMeta.read = read;
    function fail(code = 'chatPreset.badConfig') {
        throw Object.assign(Error(code), { code });
    }
    // Bind IDs to their first order row, exactly as the prompt sequence does.
    // The editor can keep stale references visible for explicit removal.
    function controls(doc, id = doc.meta.activeScopeId) {
        const target = scopeOf(doc, id), { status, scope } = read(doc, target.character_id);
        const definitions = new Map(doc.prompts.map(p => [String(p.identifier), p]));
        const rows = new Map();
        for (const row of target.order)
            if (!rows.has(String(row.identifier)))
                rows.set(String(row.identifier), row);
        function resolve(id) {
            const prompt = definitions.get(String(id)), row = rows.get(String(id));
            if (prompt && row && sameId(prompt.identifier, id) && sameId(row.identifier, id))
                return { prompt, row };
        }
        function enabled(id) {
            const match = resolve(id);
            return !!match && (match.row.enabled ?? match.prompt.enabled ?? true);
        }
        function reason(id) {
            const p = resolve(id)?.prompt;
            if (!p)
                return 'chatPreset.dangling';
            if (isMarker(p) || isSeparator(p))
                return 'chatPreset.fixedBlock';
            if (has(doc.meta.lockedIdentifiers, id))
                return 'chatPreset.locked';
            if (status === 'invalid' || status === 'unsupported' || scope && !has(scope.toggleableIdentifiers, id))
                return 'chatPreset.notAllowed';
            return '';
        }
        function plan(enable, disable) {
            const changes = new Map();
            function set(id, on) {
                const error = reason(id);
                if (error)
                    fail(error);
                changes.set(String(id), on);
            }
            for (const id of enable)
                set(id, true);
            for (const id of disable)
                set(id, false);
            for (const group of scope?.groups ?? []) {
                if (!group.exclusive)
                    continue;
                const chosen = group.members.filter(id => changes.get(String(id)));
                if (!chosen.length)
                    continue;
                if (chosen.length > 1)
                    fail('chatPreset.exclusiveConflict');
                for (const id of group.members) {
                    if (!resolve(id))
                        fail('chatPreset.dangling');
                    if (!sameId(id, chosen[0]) && enabled(id))
                        set(id, false);
                }
            }
            return changes;
        }
        // Validate the entire operation before producing a new scope. Never clone
        // the heavy vendor payload or change shared prompt defaults.
        function apply(changes) {
            const order = target.order.map(row => {
                const name = String(row.identifier), on = changes.get(name);
                return on === undefined || rows.get(name) !== row ? row : { ...row, enabled: on };
            });
            return { ...doc, prompt_order: doc.prompt_order.map(s => s === target ? { ...s, order } : s) };
        }
        function toggle(id, on) {
            if (typeof on !== 'boolean')
                fail();
            return apply(plan(on ? [id] : [], on ? [] : [id]));
        }
        function presetPlan(id) {
            const preset = scope?.presets.find(p => sameId(p.id, id));
            if (!preset)
                fail();
            return plan(preset.enable, preset.disable);
        }
        // The UI preflights the same operation that is checked again on click.
        function blocked(test) {
            try {
                test();
                return '';
            }
            catch (error) {
                if (error instanceof Error && 'code' in error && typeof error.code === 'string')
                    return error.code;
                throw error;
            }
        }
        function toggleReason(id) {
            const direct = reason(id);
            return direct || (enabled(id) ? '' : blocked(() => plan([id], [])));
        }
        return { status, scope, resolve, enabled, toggle, toggleReason,
            presetReason: (id) => blocked(() => presetPlan(id)), applyPreset: (id) => apply(presetPlan(id)) };
    }
    TAChatPresetUIMeta.controls = controls;
    // Only the explicit configuration dialog calls this path. Keep unknown
    // fields and other scopes intact, including the native spelling of IDs.
    function configure(doc, id, settings) {
        const { character_id } = scopeOf(doc, id), { status, config, scope } = read(doc, id);
        if (status === 'unsupported' || status === 'invalid')
            fail();
        if (settings === null && !scope)
            return doc;
        const scopes = config?.scopes.slice() ?? [];
        if (settings === null)
            scopes.splice(scopes.indexOf(scope), 1);
        else {
            if (!validScope(settings) || !sameId(settings.scopeId, character_id) || TAChatPresets.hasSensitiveData(settings))
                fail();
            const copy = structuredClone(settings);
            if (scope)
                scopes[scopes.indexOf(scope)] = copy;
            else
                scopes.push(copy);
        }
        const extensions = { ...doc.rawParams.extensions };
        if (scopes.length)
            extensions[key] = { ...config, version: 1, scopes };
        else
            delete extensions[key];
        const next = { ...doc, rawParams: { ...doc.rawParams } };
        if (Object.keys(extensions).length)
            next.rawParams.extensions = extensions;
        else
            delete next.rawParams.extensions;
        if (settings) {
            const bound = controls(next, id);
            function checkMember(member) {
                const p = bound.resolve(member)?.prompt;
                if (!p)
                    fail('chatPreset.dangling');
                if (isMarker(p) || isSeparator(p))
                    fail('chatPreset.fixedBlock');
            }
            for (const group of settings.groups)
                group.members.forEach(checkMember);
            settings.toggleableIdentifiers.forEach(checkMember);
            for (const p of settings.presets) {
                for (const member of [...p.enable, ...p.disable])
                    if (!has(settings.toggleableIdentifiers, member))
                        fail('chatPreset.notAllowed');
                for (const group of settings.groups)
                    if (group.exclusive && group.members.filter(i => has(p.enable, i)).length > 1)
                        fail('chatPreset.exclusiveConflict');
            }
        }
        return next;
    }
    TAChatPresetUIMeta.configure = configure;
})(TAChatPresetUIMeta || (TAChatPresetUIMeta = {}));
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
    // Compare validated JSON without copying large script strings into signatures.
    function equal(a, b) {
        if (a === b)
            return true;
        if (Array.isArray(a))
            return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
        if (!record(a) || !record(b))
            return false;
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
    }
    // Legacy simple keys remain stable. A literal slash goes in a disjoint
    // namespace so even a raw parameter named "extensions/x" is unambiguous.
    const address = (path) => path.some(k => k.includes('/')) ? '@' + JSON.stringify(path) : path.join('/');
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
        if (section === 'extensions')
            return new Map(Object.entries(doc.rawParams.extensions ?? {}));
        if (section === 'rawParams')
            return new Map(Object.entries(doc.rawParams));
        if (section === 'prompts')
            return new Map(doc.prompts.map(p => [String(p.identifier), p]));
        return new Map(doc.prompt_order.map(row => [String(row.character_id), row]));
    }
    const contains = (ids, id) => ids.some(key => sameId(key, id));
    function canUseDisk({ locked, protection, disk }) {
        return !locked && protection !== 'anchor' && (!protection || protection === 'relocated' || disk !== undefined);
    }
    TAChatPresetSync.canUseDisk = canUseDisk;
    function anchors(doc) {
        const hidden = new Set(doc.meta.noSendIdentifiers.map(String)), rows = [];
        for (const scope of doc.prompt_order) {
            let before = null, start = rows.length;
            for (const [index, row] of scope.order.entries()) {
                if (hidden.has(String(row.identifier))) {
                    rows.push({ scopeId: scope.character_id, identifier: row.identifier, index, before, after: null });
                }
                else {
                    for (; start < rows.length; start++)
                        rows[start].after = row.identifier;
                    before = row.identifier;
                }
            }
        }
        return rows;
    }
    // The baseline is the sanitized ST payload, never the local document or its notes.
    function binding(doc, raw, options = {}) {
        check(valid(doc));
        const base = TAChatPresets.importNativePreset(raw, { id: doc.id }).preset;
        const includePrivate = options.includePrivate === true, stripScripts = options.stripScripts === true;
        const privateIdentifiers = [...doc.meta.noSendIdentifiers];
        const identifiers = privateIdentifiers.filter(id => !base.prompts.some(p => sameId(p.identifier, id)));
        const excluded = { identifiers, anchors: anchors(doc).filter(item => contains(identifiers, item.identifier)) };
        return { projectionVersion: 1, base, privateIdentifiers, excluded, includePrivate, stripScripts };
    }
    TAChatPresetSync.binding = binding;
    function publicView(doc, policy) {
        if (!doc.meta.noSendIdentifiers.length && !policy.stripScripts)
            return doc;
        const { prompts, prompt_order, ...rawParams } = TAChatPresets.exportNativePreset(doc, {
            stripScripts: policy.stripScripts, includePrivate: policy.includePrivate, excludeUnsafeExtensions: true
        });
        return { prompts, prompt_order, rawParams };
    }
    function reinsert(scope, incoming, refs) {
        if (!refs.length)
            return incoming;
        if (!incoming)
            return;
        // A full, explicitly chosen disk scope may already contain the protected rows.
        const order = incoming.order.slice();
        const privateRows = order.filter(p => refs.some(a => sameId(a.identifier, p.identifier)));
        if (privateRows.length)
            return privateRows.length === refs.length &&
                privateRows.every((r, i) => sameId(r.identifier, refs[i].identifier)) ? incoming : undefined;
        const locate = (id) => {
            const i = order.findIndex(r => sameId(r.identifier, id));
            return i >= 0 && !order.some((r, j) => j !== i && sameId(r.identifier, id)) ? i : -1;
        };
        const insertions = [];
        for (const ref of refs) {
            const prev = ref.before === null ? -1 : locate(ref.before), next = ref.after === null ? order.length : locate(ref.after);
            if ((ref.before !== null && prev < 0) || next <= prev || (ref.before === null && ref.after === null && order.length))
                return;
            insertions.push({ index: ref.after !== null ? next : prev + 1, row: scope.order[ref.index] });
        }
        // Insert from right to left, retaining order inside each private run.
        for (const { index, row } of insertions.reverse().sort((a, b) => b.index - a.index))
            order.splice(index, 0, row);
        return { ...incoming, order };
    }
    // Only the current anchors locate the private rows. Losing a previous anchor
    // still requires confirmation, even if the new location is unambiguous.
    function anchorConflicts(local, disk, base, refs, saved) {
        const prompts = new Map(), scopes = new Map();
        if (!refs.length)
            return { prompts, scopes };
        const deleted = new Set([...local.prompts, ...(base?.prompts ?? [])].map(p => String(p.identifier)));
        for (const p of disk.prompts)
            deleted.delete(String(p.identifier));
        const neighbors = (rows) => rows.flatMap(r => [r.before, r.after]).filter(TAChatPresets.isId).map(String);
        for (const scope of local.prompt_order) {
            const id = String(scope.character_id), here = refs.filter(r => sameId(r.scopeId, id));
            if (!here.length)
                continue;
            const current = neighbors(here);
            const previous = neighbors(saved.filter(a => sameId(a.scopeId, id) && here.some(r => sameId(r.identifier, a.identifier))));
            const destination = disk.prompt_order.find(s => sameId(s.character_id, id));
            const present = new Set(destination?.order.map(r => String(r.identifier)));
            const missing = (key) => deleted.has(key) || !present.has(key);
            const currentLost = current.some(missing);
            if (!currentLost && !previous.some(missing))
                continue;
            const reason = currentLost || !reinsert(scope, destination, here) ? 'anchor' : 'relocated';
            scopes.set(id, reason);
            // A definition may still be required in a different scope.
            for (const key of [...current, ...previous])
                if (deleted.has(key) && prompts.get(key) !== 'anchor')
                    prompts.set(key, reason);
        }
        return { prompts, scopes };
    }
    const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    function splitExtensions(...docs) {
        const [local, disk] = docs;
        const populated = (doc) => record(doc?.rawParams.extensions) && Object.keys(doc.rawParams.extensions).length > 0;
        // With no remaining children, missing vs {} is itself a parent change.
        return (populated(local) || populated(disk)) &&
            docs.every(doc => !doc || !Object.hasOwn(doc.rawParams, 'extensions') || record(doc.rawParams.extensions));
    }
    TAChatPresetSync.splitExtensions = splitExtensions;
    // Restore only keys deliberately absent from the public projection. A vendor
    // edit in the same object must not erase a locally excluded console or copy.
    function preserveFields(local, visible, next) {
        for (const [key, value] of Object.entries(local))
            if (!Object.hasOwn(visible, key) && !Object.hasOwn(next, key))
                next[key] = value;
    }
    function collides(local, visible, disk) {
        if (local === undefined || disk === undefined || local === visible)
            return false;
        if (visible === undefined)
            return true;
        if (!record(local) || !record(visible))
            return false;
        return Object.keys(local).some(k => !Object.hasOwn(visible, k) && (!record(disk) || Object.hasOwn(disk, k)));
    }
    // Projection only removes rows and fields. Walk that subsequence in order,
    // then match a possibly reordered disk row by its unique ID within the scope.
    function* excludedRows(local, visible, next) {
        const targets = new Map();
        for (const row of next?.order ?? []) {
            const id = String(row.identifier);
            targets.set(id, targets.has(id) ? undefined : row);
        }
        const seen = new Set();
        for (const row of visible.order) {
            const id = String(row.identifier);
            if (seen.has(id))
                targets.delete(id);
            seen.add(id);
        }
        let i = 0;
        for (const row of local.order) {
            const shown = visible.order[i];
            if (!shown || !sameId(row.identifier, shown.identifier))
                continue;
            i++;
            if (Object.keys(row).some(k => !Object.hasOwn(shown, k)))
                yield { row, shown, target: targets.get(String(row.identifier)) };
        }
    }
    function preserveExcluded(local, visible, result) {
        preserveFields(local.rawParams, visible.rawParams, result.rawParams);
        const ext = local.rawParams.extensions, shown = visible.rawParams.extensions;
        if (record(ext) && record(shown) && Object.keys(ext).some(key => !Object.hasOwn(shown, key))) {
            if (!Object.hasOwn(result.rawParams, 'extensions'))
                result.rawParams.extensions = {};
            const target = result.rawParams.extensions;
            if (record(target))
                preserveFields(ext, shown, target);
        }
        for (const dst of result.prompts) {
            const before = local.prompts.find(p => sameId(p.identifier, dst.identifier));
            const shown = visible.prompts.find(p => sameId(p.identifier, dst.identifier));
            if (before && shown)
                preserveFields(before, shown, dst);
        }
        for (const dst of result.prompt_order) {
            const before = local.prompt_order.find(s => sameId(s.character_id, dst.character_id));
            const shown = visible.prompt_order.find(s => sameId(s.character_id, dst.character_id));
            if (!before || !shown)
                continue;
            preserveFields(before, shown, dst);
            for (const { row, shown: projected, target } of excludedRows(before, shown, dst))
                if (target)
                    preserveFields(row, projected, target);
        }
    }
    function compare(local, disk, base, options) {
        check(valid(local) && valid(disk) && (base === null || valid(base)));
        const { projectionVersion, privateIdentifiers, includePrivate = false, stripScripts = false, excluded } = options;
        check(projectionVersion === undefined || projectionVersion === 1);
        check(typeof includePrivate === 'boolean' && typeof stripScripts === 'boolean' &&
            (privateIdentifiers === undefined || Array.isArray(privateIdentifiers) && privateIdentifiers.every(TAChatPresets.isId)) &&
            (excluded === undefined || record(excluded) && Array.isArray(excluded.identifiers) && excluded.identifiers.every(TAChatPresets.isId) &&
                Array.isArray(excluded.anchors) && excluded.anchors.every(a => record(a) && TAChatPresets.isId(a.scopeId) &&
                TAChatPresets.isId(a.identifier) && [a.before, a.after].every(key => key === null || TAChatPresets.isId(key)))));
        const policy = { projectionVersion, privateIdentifiers, includePrivate, stripScripts, excluded };
        const hidden = local.meta.noSendIdentifiers, prior = privateIdentifiers ?? excluded?.identifiers ?? base?.meta.noSendIdentifiers ?? [];
        const visible = publicView(local, policy);
        // An old binding may contain a complete, private local document. Project
        // that ancestor too. Native JSON baselines do not have private metadata.
        const common = base && base.meta.noSendIdentifiers.length ? publicView(base, policy) : base;
        const refs = anchors(local), changes = [];
        const hasPrompt = (doc, id) => doc?.prompts.some(p => sameId(p.identifier, id));
        const conflicts = anchorConflicts(local, disk, base, refs, excluded?.anchors ?? []);
        const split = splitExtensions(local, disk, base);
        for (const level of ['rawParams', 'extensions', 'prompts', 'prompt_order']) {
            if (level === 'extensions' && !split)
                continue;
            const section = level === 'extensions' ? 'rawParams' : level;
            const left = collect(visible, level), right = collect(disk, level), ancestor = common ? collect(common, level) : new Map();
            const original = collect(local, level);
            for (const id of new Set([...original.keys(), ...right.keys()])) {
                if (split && level === 'rawParams' && id === 'extensions')
                    continue;
                const a = left.get(id), b = right.get(id), c = ancestor.get(id);
                const first = comparable(section, a), second = comparable(section, b), different = !equal(first, second);
                const locked = section === 'prompts' && contains(local.meta.lockedIdentifiers, id);
                let protection;
                if (section === 'prompts') {
                    const secret = contains(hidden, id), wasPrivate = contains(prior, id);
                    if (secret !== wasPrivate && (wasPrivate || hasPrompt(base, id)))
                        protection = 'visibility';
                    else if (secret && (b !== undefined || includePrivate && c !== undefined) && different)
                        protection = 'private';
                    else
                        protection = conflicts.prompts.get(id);
                }
                else if (section === 'prompt_order') {
                    const scope = original.get(id);
                    const destination = b;
                    const anchor = conflicts.scopes.get(id);
                    const here = refs.filter(r => sameId(r.scopeId, id));
                    if (anchor === 'anchor' || !anchor && scope && different && here.length &&
                        !reinsert(scope, destination, here))
                        protection = 'anchor';
                    if (!protection && destination?.order.some(r => contains(hidden, r.identifier)) && different)
                        protection = 'private';
                    if (!protection && scope && scope !== a && different) {
                        for (const { row, shown, target } of excludedRows(scope, a, destination)) {
                            if (!target || collides(row, shown, target)) {
                                protection = 'omitted';
                                break;
                            }
                        }
                    }
                    if (!protection)
                        protection = anchor;
                }
                if (!protection && different && collides(original.get(id), a, b))
                    protection = 'omitted';
                if (!different && !protection)
                    continue;
                const parent = comparable(section, c);
                const kind = !base || protection ? 'conflict' : equal(first, parent) ? 'disk' : equal(second, parent) ? 'local' : 'conflict';
                const path = level === 'extensions' ? ['rawParams', 'extensions', id] : [section, id];
                changes.push({ key: address(path), path, section, id, local: original.get(id), disk: b, base: c, kind, locked,
                    localPresent: original.has(id), diskPresent: right.has(id), basePresent: ancestor.has(id),
                    ...(section === 'prompts' && { affectedScopes: TAChatPresetStitch.referencingScopes(id, local, disk, base) }),
                    ...(protection && { protection }) });
            }
        }
        return { local, disk, base, policy, changes };
    }
    function plan(local, disk, base = null, options = {}) {
        return structuredClone(compare(local, disk, base, options));
    }
    TAChatPresetSync.plan = plan;
    // A valid ST file can still contain references to deleted or retyped
    // definitions. Only prune known v1 fields, and only on explicit request.
    function references(doc, clean, shortcutScope) {
        check(valid(doc));
        const issues = [], result = clean ? structuredClone(doc) : doc;
        const byId = new Map(result.prompts.map(p => [String(p.identifier), p]));
        const scopes = new Map(result.prompt_order.map(s => [String(s.character_id), s]));
        // A split reviews only existing shortcuts in one scope. Keep all order
        // rows and unrelated scopes, even if they already have broken references.
        if (shortcutScope === undefined)
            for (const row of result.prompt_order) {
                const order = row.order.filter(({ identifier }) => {
                    if (byId.has(String(identifier)))
                        return true;
                    issues.push({ scopeId: row.character_id, identifier, field: 'order', reason: 'missing' });
                    return false;
                });
                if (clean)
                    row.order = order;
            }
        const { config } = TAChatPresetUIMeta.read(result);
        if (config) {
            const retained = config.scopes.filter(settings => {
                const { scopeId } = settings, scope = scopes.get(String(scopeId));
                if (shortcutScope !== undefined && (!scope || !sameId(scopeId, shortcutScope)))
                    return true;
                if (!scope) {
                    issues.push({ scopeId, field: 'scope', reason: 'scope' });
                    return false;
                }
                const listed = new Set(scope.order.map(r => String(r.identifier)));
                function inspect(ids, field, ownerId) {
                    return ids.filter(identifier => {
                        const id = String(identifier), p = byId.get(id);
                        const reason = !p ? 'missing' : !listed.has(id) ? 'unlisted' :
                            TAChatPresetStitch.isMarker(p) || TAChatPresetStitch.isSeparator(p) ? 'fixed' : null;
                        if (!reason)
                            return true;
                        issues.push({ scopeId, identifier, field, ownerId, reason });
                        return false;
                    });
                }
                const allowed = inspect(settings.toggleableIdentifiers, 'toggleableIdentifiers');
                for (const g of settings.groups) {
                    const members = inspect(g.members, 'members', g.id);
                    if (clean)
                        g.members = members;
                }
                for (const p of settings.presets) {
                    const enable = inspect(p.enable, 'enable', p.id), disable = inspect(p.disable, 'disable', p.id);
                    if (clean) {
                        p.enable = enable;
                        p.disable = disable;
                    }
                }
                if (clean) {
                    settings.toggleableIdentifiers = allowed;
                    settings.groups = settings.groups.filter(g => g.members.length);
                    settings.presets = settings.presets.filter(p => p.enable.length || p.disable.length);
                }
                return true;
            });
            if (clean)
                config.scopes = retained;
        }
        if (clean && shortcutScope !== undefined)
            check(valid(result));
        return { result, issues };
    }
    TAChatPresetSync.auditReferences = (doc, shortcutScope) => references(doc, false, shortcutScope).issues;
    TAChatPresetSync.cleanReferences = (doc, shortcutScope) => references(doc, true, shortcutScope).result;
    function merge(preview, choices = {}) {
        const { local, disk, policy, changes } = compare(preview.local, preview.disk, preview.base, preview.policy);
        const result = structuredClone(local), refs = anchors(local);
        for (const change of changes) {
            const { section, id, key, kind, locked } = change;
            const choice = Object.hasOwn(choices, key) ? choices[key] : locked && kind !== 'conflict' ? 'local' : kind;
            check(choice === 'local' || choice === 'disk', 'sync.unresolved');
            if (choice === 'local')
                continue;
            check(!locked, 'chatPreset.locked');
            // Without a stable location, require local order or a new preview after
            // the user has moved the private rows. Never guess a replacement slot.
            check(canUseDisk(change), 'sync.unresolved');
            if (section === 'rawParams') {
                const fields = change.path.length === 3 ? (result.rawParams.extensions ??= {}) : result.rawParams;
                if (!change.diskPresent)
                    delete fields[id];
                else
                    fields[id] = structuredClone(change.disk);
            }
            else if (section === 'prompts') {
                const i = result.prompts.findIndex(p => sameId(p.identifier, id));
                const next = structuredClone(disk.prompts.find(p => sameId(p.identifier, id)));
                if (!next) {
                    check(!contains(local.meta.noSendIdentifiers, id), 'sync.unresolved');
                    if (i >= 0)
                        result.prompts.splice(i, 1);
                }
                else if (i < 0)
                    result.prompts.push(next);
                else
                    result.prompts[i] = next;
            }
            else {
                const i = result.prompt_order.findIndex(s => sameId(s.character_id, id));
                const next = structuredClone(disk.prompt_order.find(s => sameId(s.character_id, id)));
                if (i < 0) {
                    if (next)
                        result.prompt_order.push(next);
                }
                else if (!next)
                    result.prompt_order.splice(i, 1);
                else {
                    const restored = reinsert(result.prompt_order[i], next, refs.filter(r => sameId(r.scopeId, id)));
                    check(restored, 'sync.unresolved');
                    result.prompt_order[i] = restored;
                }
            }
        }
        if (record(result.rawParams.extensions) && !Object.keys(result.rawParams.extensions).length &&
            !Object.hasOwn(disk.rawParams, 'extensions') && changes.some(c => c.path.length === 3))
            delete result.rawParams.extensions;
        if (local.meta.noSendIdentifiers.length || policy.stripScripts)
            preserveExcluded(local, publicView(local, policy), result);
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
"use strict";
// Native regex assets are data. Only the workshop's disposable Worker may
// evaluate a pattern. Opaque helper/console fields never leave the inventory.
var TAChatPresetAssets;
(function (TAChatPresetAssets) {
    const app = globalThis;
    const { sameId, isId } = TAChatPresets;
    const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const integer = (v) => Number.isSafeInteger(v) ||
        typeof v === 'string' && /^-?\d+$/.test(v) && Number.isSafeInteger(Number(v));
    // The generic importer filters nonnumeric placements. Reject malformed
    // rows before extraction or referring to one by its address in a pack.
    function validRegex(value) {
        if (!object(value) || typeof value.findRegex !== 'string' || !value.findRegex.trim())
            return false;
        const placement = value.placement;
        return (placement == null || (Array.isArray(placement) ? placement.every(integer) : integer(placement))) &&
            ['minDepth', 'maxDepth', 'substituteRegex'].every(key => value[key] == null || value[key] === '' || integer(value[key])) &&
            ['scriptName', 'name', 'replaceString'].every(key => value[key] == null || typeof value[key] === 'string') &&
            ['disabled', 'markdownOnly', 'promptOnly', 'runOnEdit'].every(key => value[key] == null || typeof value[key] === 'boolean') &&
            (value.id == null || isId(value.id)) && (value.trimStrings == null ||
            Array.isArray(value.trimStrings) && value.trimStrings.every(s => typeof s === 'string'));
    }
    TAChatPresetAssets.validRegex = validRegex;
    // </st-pack> No workshop conversion, history or extraction in the companion.
    function check(ok, key = 'chatPreset.stale') {
        if (!ok)
            throw Error(key);
    }
    function owners(raw) {
        const list = [{ path: 'regex_scripts', owner: raw }];
        if (object(raw.extensions))
            list.unshift({ path: 'extensions.regex_scripts', owner: raw.extensions });
        return list;
    }
    function inspect(path, value, index) {
        const item = { path, index, key: path + ':' + index, bytes: TAChatPresetHistory.jsonBytes(value) };
        if (index < 0)
            return { ...item, error: 'chatPreset.badRegexList' };
        if (!object(value))
            return { ...item, error: 'chatPreset.badRegex' };
        const name = value.scriptName || value.name;
        if (typeof name === 'string')
            item.name = name;
        if (typeof value.findRegex !== 'string' || !value.findRegex.trim())
            return { ...item, error: 'chatPreset.noPattern' };
        try {
            check(validRegex(value));
            const [script] = app.TAFormats.regexFromImport([value]);
            check(script && script.placement.every(Number.isSafeInteger) && Number.isFinite(script.substituteRegex));
            return { ...item, script: structuredClone(script) };
        }
        catch {
            return { ...item, error: 'chatPreset.badRegex' };
        }
    }
    function regexAssets(raw) {
        const items = [];
        for (const { path, owner } of owners(raw)) {
            if (!Object.hasOwn(owner, 'regex_scripts'))
                continue;
            const list = owner.regex_scripts;
            if (!Array.isArray(list))
                items.push(inspect(path, list, -1));
            else
                list.forEach((value, i) => items.push(inspect(path, value, i)));
        }
        return items;
    }
    function inventory(raw) {
        return { items: regexAssets(raw), scripts: TAChatPresets.scriptAssets(raw) };
    }
    TAChatPresetAssets.inventory = inventory;
    function duplicates(script, existing) {
        return existing.filter(row => isId(script.stId) && sameId(script.stId, row.stId) ||
            row.findRegex === script.findRegex && row.replaceString === script.replaceString);
    }
    TAChatPresetAssets.duplicates = duplicates;
    // Resolve selections against the document again. The UI passes only source
    // addresses and explicit decisions, never a replacement script body.
    function planExtraction(doc, existing, choices, remove = false) {
        check(TAChatPresets.valid(doc), 'chatPreset.invalid');
        const items = new Map(regexAssets(doc.rawParams).map(item => [item.key, item]));
        const edits = [], taken = new Set(), accepted = new Set();
        for (const { key, action, target } of choices) {
            if (action === 'skip')
                continue;
            const script = items.get(key)?.script;
            check(script && !accepted.has(key), 'chatPreset.badRegex');
            accepted.add(key);
            const before = action === 'overwrite' ? duplicates(script, existing).find(row => sameId(row.id, target)) : undefined;
            check(action === 'new' || before);
            const id = before?.id ?? TAChatPresets.uid('rx');
            check(!taken.has(String(id)), 'chatPreset.repeatTarget');
            check(before || !existing.some(row => sameId(row.id, id)));
            taken.add(String(id));
            const after = { ...before, ...script, id, stExtras: { ...before?.stExtras, ...script.stExtras } };
            edits.push({ before, after });
        }
        check(edits.length, 'chatPreset.noExtraction');
        const preset = remove ? structuredClone(doc) : doc;
        if (remove) {
            for (const { path, owner } of owners(preset.rawParams)) {
                if (Array.isArray(owner.regex_scripts))
                    owner.regex_scripts = owner.regex_scripts.filter((_, i) => !accepted.has(path + ':' + i));
            }
            preset.meta.updatedAt = new Date().toISOString();
        }
        const replacements = new Map(edits.map(edit => [String(edit.after.id), edit.after]));
        const regexScripts = existing.map(row => replacements.get(String(row.id)) ?? row);
        for (const edit of edits)
            if (!edit.before)
                regexScripts.push(edit.after);
        // Detached pre/post images catch in-place edits as well as replacements.
        const receipt = structuredClone({ edits, expected: preset, previous: remove ? doc : null });
        return { preset, regexScripts, receipt };
    }
    TAChatPresetAssets.planExtraction = planExtraction;
    function undoExtraction(doc, existing, receipt) {
        const { edits, expected, previous } = receipt;
        check(app.TAStore.sameValue(doc, expected));
        const changed = new Map(edits.map(edit => [String(edit.after.id), edit]));
        const regexScripts = [];
        for (const row of existing) {
            const key = String(row.id), edit = changed.get(key);
            if (!edit) {
                regexScripts.push(row);
                continue;
            }
            check(app.TAStore.sameValue(row, edit.after));
            changed.delete(key);
            if (edit.before)
                regexScripts.push(structuredClone(edit.before));
        }
        check(!changed.size);
        return { regexScripts, preset: previous ? structuredClone(previous) : doc };
    }
    TAChatPresetAssets.undoExtraction = undoExtraction;
})(TAChatPresetAssets || (TAChatPresetAssets = {}));
"use strict";
// Bounded text inspection only. Never import a helper script as a preset,
// evaluate its source, load a URL, or decode media embedded in it.
var TAStScriptInspector;
(function (TAStScriptInspector) {
    const ceiling = 8 * 1024 * 1024;
    const bounded = (value, limit, otherwise) => Number.isSafeInteger(value) ?
        Math.max(0, Math.min(value, limit)) : otherwise;
    // Read own data properties only, even for a non-JSON caller.
    const field = (value, key) => value && typeof value === 'object' ?
        Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
    function isStandaloneScript(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            return false;
        const proto = Object.getPrototypeOf(raw);
        return (!proto || Object.getPrototypeOf(proto) === null) && field(raw, 'type') === 'script';
    }
    TAStScriptInspector.isStandaloneScript = isStandaloneScript;
    function source(raw, options) {
        if (!isStandaloneScript(raw))
            throw Error('chatPreset.notScript');
        const value = field(raw, 'content');
        const text = typeof value === 'string' ? value : '';
        const max = bounded(options.maxBytes, ceiling, ceiling);
        const chars = Math.min(text.length, bounded(options.maxChars, ceiling, ceiling));
        let bytes = 0, end = 0;
        // Avoid allocating a second, unbounded buffer for UTF-8 measurement.
        while (end < chars) {
            const n = text.codePointAt(end), width = n > 65535 ? 2 : 1;
            const size = n <= 127 ? 1 : n <= 2047 ? 2 : width === 2 ? 4 : 3;
            if (bytes + size > max || end + width > chars)
                break;
            bytes += size;
            end += width;
        }
        return { text: text.slice(0, end), bytes, charCount: end, truncated: end < text.length };
    }
    function* lines(text) {
        let start = 0, line = 1;
        for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
            yield { line: line++, text: text.slice(start, match.index) };
            start = match.index + match[0].length;
        }
        yield { line, text: text.slice(start) };
    }
    const media = /data:((?:image|audio|video)\/[\w.+-]+);base64,([A-Za-z0-9+/]*={0,2})/gi;
    const address = /\bhttps?:\/\/[^\s"'<>\\/]+/gi;
    function hostname(url) {
        const authority = url.slice(url.indexOf('//') + 2).split(/[/?#]/, 1)[0];
        const host = authority.slice(authority.lastIndexOf('@') + 1).replace(/:\d+$/, '').toLowerCase();
        return host.length <= 253 && !/[a-z\d-]{64}/.test(host) && /^(?:[a-z\d.-]+|\[[a-f\d:]+\])$/.test(host) &&
            TAChatPresets.safeLocalText(host) ? host : '';
    }
    function redactKeys(text) {
        return text.replace(/-----BEGIN [\w ]+-----[\s\S]*?(?:-----END [\w ]+-----|$)/gi, block => '[redacted]' + block.replace(/[^\r\n]+/g, ''));
    }
    function redact(text) {
        return redactKeys(text).replace(media, '[embedded-data]')
            .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, url => hostname(url) || '[redacted]')
            .replace(/\bBearer[ \t]+[\w./+=~-]+/gi, 'Bearer [redacted]')
            .replace(/((?:api[ _-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret|authorization|token|key)["']?[ \t]*[:=][ \t]*)(?:"[^"\r\n]*"?|'[^'\r\n]*'?|\x60[^\x60\r\n]*\x60?|[^"'\s,;})]+)/gi, '$1[redacted]')
            .replace(/\b(?:sk-|AIza|ghp_)[\w-]{6,}/gi, '[redacted]')
            .replace(/[a-z\d+/_-]{128,}={0,2}/gi, '[embedded-data]');
    }
    const label = (value) => typeof value === 'string' ? redact(value.slice(0, 2048)).trim().slice(0, 160).replace(/[\ud800-\udbff]$/, '') : '';
    function buttonsOf(raw) {
        const group = field(raw, 'button'), items = field(group, 'buttons') ?? field(raw, 'buttons') ?? group;
        const buttons = [];
        if (Array.isArray(items))
            for (let i = 0; i < Math.min(items.length, 64); i++) {
                const button = field(items, String(i)), name = label(field(button, 'name') ?? field(button, 'label'));
                if (name)
                    buttons.push({ name, enabled: field(group, 'enabled') !== false && field(button, 'enabled') !== false && field(button, 'visible') !== false });
            }
        return buttons;
    }
    const patterns = {
        floatingUi: /\b(?:createElement|append|appendChild|insertBefore|insertAdjacentHTML|createRoot|mount|attachShadow|appendTo)\s*\(|\bposition\s*:\s*fixed\b|悬浮(?:窗|面板)/gi,
        networkIntercept: /\bfetch(?:['"]\])?\s*(?:\(|=)|\bXMLHttpRequest\b|\baxios(?:\.|\()/gi,
        presetAccess: /\b(?:(?:get|set|read|write|replace|update|load|import|export|select|save|delete|create|switch|find|list)\w*Preset\w*|presetManager|preset_names|oai_settings)\b/gi,
        regexAccess: /\b(?:\w*Regex(?:Script|Preset|Extension)\w*|regex_scripts?|(?:get|set|replace|run|update)(?:Tavern)?Regex(?:es)?)\b/gi,
        localStorage: /\b(?:localStorage|indexedDB)\b/gi,
        externalHosts: address,
    };
    function heading(text) {
        const m = /^\s*(?:\/\/+|\/\*+|\*)\s*(.{1,360})$/u.exec(text);
        if (!m)
            return '';
        const comment = m[1].replace(/\s*\*\/$/, '').trim();
        if (!/^(?:[=\-─━#*]{2,}|#\s|第.{1,12}[章节部分]|[\d一二三四五六七八九十]+[.、)．]\s*|\[.{1,60}\]|【.+】)/u.test(comment) &&
            !/^[\p{Script=Han}].{0,44}$/u.test(comment))
            return '';
        return comment.replace(/^[=\-─━#*\s]+|[=\-─━#*\s]+$/gu, '').slice(0, 120);
    }
    function inspect(raw, options = {}) {
        const { text, ...size } = source(raw, options);
        const embeddedMedia = { count: 0, estimatedBytes: 0, byMime: Object.create(null) };
        for (const match of text.matchAll(media)) {
            const mime = match[1].length <= 127 ? match[1].toLowerCase() : 'other', payload = match[2];
            embeddedMedia.count++;
            embeddedMedia.byMime[mime] = (embeddedMedia.byMime[mime] ?? 0) + 1;
            embeddedMedia.estimatedBytes += Math.floor(payload.replace(/=+$/, '').length * 3 / 4);
        }
        const kinds = Object.keys(patterns);
        const capabilities = {};
        for (const kind of kinds)
            capabilities[kind] = { found: false, count: 0, lines: [] };
        const externalHosts = new Set(), seen = new Set(), outline = [];
        let lineCount = 0;
        for (const { line, text: row } of lines(redactKeys(text).replace(media, '[embedded-data]'))) {
            lineCount = line;
            if (!row)
                continue;
            for (const kind of kinds) {
                const hit = capabilities[kind];
                for (const match of row.matchAll(patterns[kind])) {
                    if (kind === 'externalHosts') {
                        const host = hostname(match[0]);
                        if (!host || /^(?:localhost|127\.|\[::1\])/.test(host))
                            continue;
                        if (externalHosts.size < 32)
                            externalHosts.add(host);
                    }
                    hit.found = true;
                    hit.count++;
                    if (hit.lines.length < 5 && hit.lines.at(-1) !== line)
                        hit.lines.push(line);
                }
            }
            if (outline.length < 300 && row.length <= 400) {
                const title = heading(redact(row));
                if (title && !seen.has(title)) {
                    seen.add(title);
                    outline.push({ line, title });
                }
            }
        }
        const id = field(raw, 'id');
        const app = globalThis;
        const reason = '这是酒馆助手脚本，不能作为含 prompts 和 prompt_order 的对话预设导入。';
        return { name: label(field(raw, 'name')), ...(TAChatPresets.isId(id) ? { id: typeof id === 'string' ? label(id) : id } : {}),
            enabled: field(raw, 'enabled') === true, ...size, lineCount, whyNotPreset: app.TAI18n?.t(reason) ?? reason,
            buttons: buttonsOf(raw), embeddedMedia, capabilities, externalHosts: [...externalHosts], outline };
    }
    TAStScriptInspector.inspect = inspect;
    function snippet(text, start = 0) {
        return text.slice(start, start + 240).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '');
    }
    function search(raw, query, options = {}) {
        const results = [];
        const limit = bounded(options.limit, 100, 20), radius = bounded(options.contextLines, 5, 0);
        const term = typeof query === 'string' ? query.trim().toLowerCase() : '';
        const from = typeof query === 'number' ? query : typeof query === 'object' && query ? ('from' in query ? query.from : query.startLine) : 0;
        const to = typeof query === 'number' ? query : typeof query === 'object' && query ? ('to' in query ? query.to : query.endLine) : 0;
        if (!limit || (!term && !(Number.isSafeInteger(from) && from > 0 && Number.isSafeInteger(to) && to >= from)))
            return results;
        const preceding = [];
        // Redact before cropping: a snippet starting inside a key or a long
        // embedded file must not expose a suffix of the original value.
        for (const { line, text } of lines(redact(source(raw, options).text))) {
            const context = radius ? { line, text: snippet(text) } : undefined;
            if (context)
                for (let i = results.length - 1; i >= 0 && line - results[i].line <= radius; i--)
                    results[i].context.push(context);
            const at = term ? text.toLowerCase().indexOf(term) : line >= from && line <= to ? 0 : -1;
            if (at >= 0 && results.length < limit) {
                const start = Math.max(0, at - 70);
                results.push({ line, text: snippet(text, start), ...(radius ? { context: preceding.slice() } : {}) });
            }
            if (context) {
                preceding.push(context);
                if (preceding.length > radius)
                    preceding.shift();
            }
            if ((results.length === limit && line >= results.at(-1).line + radius) || (!term && line >= to + radius))
                break;
        }
        return results;
    }
    TAStScriptInspector.search = search;
})(TAStScriptInspector || (TAStScriptInspector = {}));
"use strict";
// Original offline writing rules. No author data or native extension payloads
// are needed to build a preset from the catalog.
var TAChatPresetRecipes;
(function (TAChatPresetRecipes) {
    const { isId, sameId, valid, safeLocalText, hasSensitiveData } = TAChatPresets;
    const { isMarker, isSeparator, scopeOf, planStitch } = TAChatPresetStitch;
    const names = { pov: '视角与主权', guardrails: '叙事边界', prose: '文风与质感', dialogue: '对白与节奏', layout: '篇幅与排版' };
    const groups = { pov_mode: 'pov', prose_flavor: 'prose', reply_pace: 'layout' };
    function rule(id, category, name, content, placement = 'before_history', exclusiveGroup) {
        return Object.freeze({ id, name, category, role: 'system', placement, content: '<rule_' + id + '>\n' + content + '\n</rule_' + id + '>',
            ...(exclusiveGroup ? { exclusiveGroup } : {}), ...(placement === 'at_depth' ? { depth: 1, order: 100 } : {}) });
    }
    const official = Object.freeze([
        rule('limited_third', 'pov', '第三人称限知', 'Follow {{char}} in third person. Describe a closed room only after the viewpoint character enters it. Let a mistaken inference stand until new evidence arrives.', 'main', 'pov_mode'),
        rule('second_person', 'pov', '第二人称沉浸', 'Address {{user}} as “你”. Show what reaches the player through the senses. Leave interpretations, choices and voluntary movement to the player.', 'main', 'pov_mode'),
        rule('first_person', 'pov', '第一人称贴身', 'Narrate as {{char}} using “我”. Anchor each observation in my location, memory or present concern. Render other minds through words and visible conduct.', 'main', 'pov_mode'),
        rule('player_agency', 'pov', '把选择留给玩家', 'Never supply a new action, thought, reply or agreement for {{user}}. Let the world react to their last confirmed action. Stop before the next player decision.', 'at_depth'),
        rule('knowledge', 'guardrails', '角色知情边界', 'Before a speaker uses a fact, identify how they learned it. Keep unseen events and private narration outside their knowledge. Let guesses sound uncertain.', 'at_depth'),
        rule('physical_space', 'guardrails', '动作与空间连续', 'Track occupied hands, support, reach, facing and obstacles. Show the necessary release, step or turn before touching an object outside that reach.'),
        rule('no_echo', 'guardrails', '从新反应接续', 'Start with the first consequence of the latest line. Do not replay that line or paraphrase its stage directions. Add a response that changes the situation.', 'at_depth'),
        rule('character_anchor', 'guardrails', '人物动机锚点', 'Choose an immediate want and a cost from established character facts. When conduct breaks a habit, show the pressure that forced this exception.'),
        rule('scene_end', 'guardrails', '停在现场', 'End on a concrete sound, unfinished action or spoken line. Leave the theme implicit. Omit the closing lesson and any recap of the scene.', 'at_depth'),
        rule('idiomatic', 'prose', '自然中文语序', 'Build Chinese sentences around the active verb. Drop recoverable subjects, repeated possessives and literal translations of English filler phrases.'),
        rule('specific_detail', 'prose', '替换惯用套话', 'Replace a stock gesture with one action tied to this setting and this speaker’s occupation. Remove comparisons that would fit every other scene.', 'at_depth'),
        rule('senses', 'prose', '感官与微动作', 'Pick one sensory change the viewpoint character would notice. Let it alter a small physical task, such as folding a damp letter or testing hot porcelain.'),
        rule('restraint', 'prose', '冷峻留白', 'Keep verbs exact and modifiers scarce. Let a skipped routine or an object left untouched carry the emotional turn. Leave its meaning unstated.', 'before_history', 'prose_flavor'),
        rule('classical', 'prose', '古风意境', 'Use period-appropriate address, distance and material detail. Set a restrained image beside a decisive verb. Keep dialogue intelligible without ornamental archaism.', 'before_history', 'prose_flavor'),
        rule('brisk', 'prose', '轻快爽利', 'Lead with the changing situation. Alternate a quick exchange with a visible consequence. Cut connective explanation when the reader can follow the action.', 'before_history', 'prose_flavor'),
        rule('spoken', 'dialogue', '口语与停顿', 'Give each reply a social purpose. Let a speaker stop, correct a word or talk over a noise when the situation calls for it. Use pauses sparingly.'),
        rule('ensemble', 'dialogue', '群像声线区分', 'Assign each speaker a distinct rhythm, vocabulary and blind spot. In a group, let only people with a stake in the moment respond.'),
        rule('beats', 'dialogue', '动作穿插对白', 'Place a physical beat where a speaker changes tactics. Keep the action and the line it qualifies together so attribution stays clear.'),
        rule('open_hook', 'dialogue', '留下互动入口', 'Offer one actionable opening through an offer, obstacle or contradiction. Stop while {{user}} can still affect its outcome. Avoid a menu of suggested replies.', 'after_history'),
        rule('mobile', 'layout', '手机短段落', 'Break at a change of speaker, focus or action. Keep one beat per paragraph. Reserve a one-line paragraph for a turn that deserves extra weight.'),
        rule('compact', 'layout', '紧凑中短回复', 'Use two to four short paragraphs for a single exchange. Spend the space on a reaction and a changed circumstance. Stop before a second exchange begins.', 'before_history', 'reply_pace'),
        rule('expanded', 'layout', '展开细节长回复', 'Expand one meaningful beat through setting, gesture, dialogue and consequence. Give each paragraph new information while preserving the next player decision.', 'before_history', 'reply_pace'),
        rule('direct', 'layout', '直入正文', 'Open inside the scene. Return only story text and any required in-world display. Omit greetings, planning notes and explanations of writing choices.', 'at_depth'),
        rule('chinese', 'layout', '中文输出', 'Write the story and spoken lines in idiomatic Simplified Chinese. Keep required markup, variable names and exact identifiers unchanged.', 'at_depth'),
    ]);
    TAChatPresetRecipes.categories = () => Object.entries(names).map(([id, name]) => ({ id, name }));
    TAChatPresetRecipes.listOfficial = () => official;
    function check(ok, code = 'chatPreset.badRecipe') {
        if (!ok)
            throw Object.assign(Error(code), { code });
    }
    const reserved = (id) => ['constructor', 'prototype', '__proto__'].includes(String(id)) ||
        isMarker({ identifier: id }) || official.some(row => sameId(row.id, id));
    const fields = ['id', 'name', 'category', 'role', 'content', 'placement', 'depth', 'order', 'exclusiveGroup'];
    function validateCustomRecipe(raw) {
        check(raw && typeof raw === 'object' && !Array.isArray(raw));
        const proto = Object.getPrototypeOf(raw);
        check((!proto || Object.getPrototypeOf(proto) === null) && Reflect.ownKeys(raw).every(key => typeof key === 'string' && fields.includes(key) && 'value' in Object.getOwnPropertyDescriptor(raw, key)));
        const row = raw;
        const { id, name, category, content, role = 'system', placement = 'before_history', exclusiveGroup } = row;
        check(isId(id) && !reserved(id) && safeLocalText(String(id)) && String(id).length <= 160 &&
            safeLocalText(name) && name.trim() && name.length <= 120 && safeLocalText(content) && content.trim() && content.length <= 12000 &&
            typeof category === 'string' && Object.hasOwn(names, category) && ['system', 'user', 'assistant'].includes(role) &&
            ['main', 'before_history', 'after_history', 'at_depth'].includes(placement) && !hasSensitiveData(raw));
        if (exclusiveGroup !== undefined)
            check(typeof exclusiveGroup === 'string' && Object.hasOwn(groups, exclusiveGroup) &&
                groups[exclusiveGroup] === category);
        const item = { id, name: name.trim(), category, content, role, placement, ...(exclusiveGroup ? { exclusiveGroup } : {}) };
        if (placement === 'at_depth') {
            const { depth = 1, order = 100 } = row;
            check(Number.isSafeInteger(depth) && depth >= 0 && depth <= 16 && Number.isSafeInteger(order) && order >= 0 && order <= 1000);
            Object.assign(item, { depth, order });
        }
        else
            check(!('depth' in row || 'order' in row));
        return item;
    }
    TAChatPresetRecipes.validateCustomRecipe = validateCustomRecipe;
    function fromPromptBlock(prompt, options) {
        // Privacy is document metadata, not a property of the native prompt.
        const doc = options?.doc;
        check(options && Object.keys(options).every(key => ['doc', 'id', 'name', 'category'].includes(key)) &&
            (options.id === undefined || isId(options.id)) && (options.name === undefined || safeLocalText(options.name)) &&
            (options.category === undefined || Object.hasOwn(names, options.category)));
        check(doc && valid(doc) && prompt && !hasSensitiveData(prompt) && !isMarker(prompt) && !isSeparator(prompt) &&
            !doc.meta.noSendIdentifiers.some(id => sameId(id, prompt.identifier)), 'chatPreset.private');
        const source = doc.prompts.find(p => sameId(p.identifier, prompt.identifier));
        check(source && !isMarker(source) && !isSeparator(source) && source.content === prompt.content &&
            Object.keys(prompt).every(key => Object.hasOwn(source, key)) && source.name === prompt.name && source.role === prompt.role, 'chatPreset.private');
        const depth = source.injection_position === 1;
        return validateCustomRecipe({ id: options.id ?? TAChatPresets.uid('recipe'), name: options.name ?? source.name,
            category: options.category ?? 'prose', content: source.content, role: source.role || 'system',
            placement: depth ? 'at_depth' : 'before_history', ...(depth ? { depth: source.injection_depth ?? 4, order: source.injection_order ?? 100 } : {}) });
    }
    TAChatPresetRecipes.fromPromptBlock = fromPromptBlock;
    function normalizeCustomRecipes(customRecipes) {
        check(Array.isArray(customRecipes) && customRecipes.length <= 200 && !hasSensitiveData(customRecipes));
        const rows = customRecipes.map(validateCustomRecipe);
        check(new Set(rows.map(row => String(row.id))).size === rows.length);
        return rows;
    }
    TAChatPresetRecipes.normalizeCustomRecipes = normalizeCustomRecipes;
    function listAll(customRecipes = []) {
        return [...official, ...normalizeCustomRecipes(customRecipes)];
    }
    TAChatPresetRecipes.listAll = listAll;
    function resolveSelection(selectedIds, customRecipes = []) {
        const available = new Map(listAll(customRecipes).map(row => [String(row.id), row]));
        const chosen = new Map(), exclusive = new Map(), replaced = [];
        check(Array.isArray(selectedIds));
        for (const id of selectedIds) {
            check(isId(id));
            const key = String(id), item = available.get(key);
            check(item);
            if (item.exclusiveGroup) {
                const prior = exclusive.get(item.exclusiveGroup);
                if (prior !== undefined && prior !== key) {
                    replaced.push(chosen.get(prior));
                    chosen.delete(prior);
                }
                exclusive.set(item.exclusiveGroup, key);
            }
            chosen.set(key, item);
        }
        return { items: [...chosen.values()], replaced };
    }
    TAChatPresetRecipes.resolveSelection = resolveSelection;
    function assemblePreset(selectedIds, options) {
        const { items } = resolveSelection(selectedIds, options.customRecipes);
        check(items.length);
        return PresetLayout.create(items, options);
    }
    TAChatPresetRecipes.assemblePreset = assemblePreset;
    function appendToPreset(doc, scopeId, selectedIds, options = {}) {
        const { items } = resolveSelection(selectedIds, options.customRecipes);
        check(items.length && valid(doc));
        const { conflictPolicy = 'rename' } = options;
        if (conflictPolicy === 'overwrite')
            for (const row of items) {
                check(!doc.meta.noSendIdentifiers.some(id => sameId(id, row.id)), 'chatPreset.private');
            }
        const changes = [], crossScopeImpacts = [];
        let next = doc;
        // Stitch each placement as a group. Never reorder the other scopes.
        for (const placement of PresetLayout.layers) {
            const rows = items.filter(row => row.placement === placement);
            if (!rows.length)
                continue;
            const blocks = rows.map(item => ({ prompt: PresetLayout.prompt(item), source: '', enabled: true, locked: false, noSend: false }));
            const order = scopeOf(next, scopeId).order;
            // An overwritten row cannot also anchor its own insertion. A scope
            // with no remaining rows uses the stitcher's anchor-free end position.
            const anchors = conflictPolicy === 'overwrite' ? order.filter(row => !rows.some(item => sameId(row.identifier, item.id))) : order;
            const history = anchors.find(row => sameId(row.identifier, 'chatHistory'));
            const anchorId = placement === 'main' ? anchors[0]?.identifier : history?.identifier ?? anchors.at(-1)?.identifier;
            const anchor = placement === 'at_depth' || anchorId === undefined ? 'at_depth' :
                placement === 'main' || (placement === 'before_history' && history) ? 'before' : 'after';
            const plan = planStitch(next, blocks, { scopeId, anchor, anchorId, conflictPolicy });
            // planStitch uses one depth per call. Restore each recipe's own
            // placement, including ordinary prompts in a previously empty scope.
            if (anchor === 'at_depth')
                plan.changes.forEach(({ after }, i) => {
                    if (placement === 'at_depth') {
                        after.injection_depth = rows[i].depth;
                        after.injection_order = rows[i].order;
                    }
                    else {
                        after.injection_position = 0;
                        delete after.injection_depth;
                        delete after.injection_order;
                    }
                });
            next = TAChatPresetStitch.applyStitch(next, plan);
            changes.push(...plan.changes);
            crossScopeImpacts.push(...plan.crossScopeImpacts);
        }
        return { next, changes, crossScopeImpacts };
    }
    TAChatPresetRecipes.appendToPreset = appendToPreset;
})(TAChatPresetRecipes || (TAChatPresetRecipes = {}));
// Shared by the two offline builders, private to the formats bundle.
var PresetLayout;
(function (PresetLayout) {
    PresetLayout.layers = ['main', 'before_history', 'after_history', 'at_depth'];
    const labels = { pov_mode: '叙事视角', reply_pace: '回复篇幅', prose_flavor: '文风偏好' };
    const tr = (key) => globalThis.TAI18n?.t(key) ?? key;
    function prompt(item) {
        return { identifier: item.id, name: item.name, role: item.role, content: item.content, marker: false,
            injection_position: item.placement === 'at_depth' ? 1 : 0,
            ...(item.placement === 'at_depth' ? { injection_depth: item.depth, injection_order: item.order } : {}) };
    }
    PresetLayout.prompt = prompt;
    function create(items, options, off = new Set()) {
        if (!TAChatPresets.safeLocalText(options.name) || !options.name.trim())
            throw Error('chatPreset.invalid');
        const doc = TAChatPresets.createDefaultChatPreset(options.name.trim()), scopeId = 100001;
        const markers = TAChatPresets.SYSTEM_MARKER_IDS.map(id => doc.prompts.find(p => p.identifier === id));
        const layer = (key) => items.filter(item => item.placement === key).map(prompt);
        doc.prompts = [...layer('main'), ...markers.slice(0, -1), ...layer('before_history'), markers.at(-1),
            ...layer('after_history'), ...layer('at_depth')];
        doc.prompt_order = [{ character_id: scopeId, order: doc.prompts.map(({ identifier }) => ({ identifier, enabled: !off.has(String(identifier)) })) }];
        doc.meta.activeScopeId = scopeId;
        if (options.asTemplate) {
            doc.meta.isTemplate = true;
            if (options.templateSummary !== undefined)
                doc.meta.templateSummary = options.templateSummary;
        }
        if (!TAChatPresets.valid(doc))
            throw Error('chatPreset.invalid');
        if (!items.length)
            return doc;
        const categories = new Map(TAChatPresetRecipes.categories().map(c => [c.id, c.name]));
        const groups = new Map();
        for (const item of items) {
            const id = item.exclusiveGroup ?? item.category;
            if (!groups.has(id))
                groups.set(id, { id, name: tr(labels[id] ?? categories.get(id)), exclusive: !!item.exclusiveGroup, members: [] });
            groups.get(id).members.push(item.id);
        }
        const enable = [], disable = [];
        for (const row of items)
            (off.has(String(row.id)) ? disable : enable).push(row.id);
        const presets = [{ id: 'default', name: tr('恢复推荐组合'), enable, disable }];
        for (const group of groups.values())
            if (group.exclusive && group.members.length > 1) {
                for (const id of group.members)
                    presets.push({ id: 'use_' + id, name: items.find(row => row.id === id).name,
                        enable: [id], disable: group.members.filter(value => value !== id) });
            }
        return TAChatPresetUIMeta.configure(doc, scopeId, { scopeId, groups: [...groups.values()], presets,
            toggleableIdentifiers: items.map(row => row.id) });
    }
    PresetLayout.create = create;
})(PresetLayout || (PresetLayout = {}));
"use strict";
// The catalog consists of original, local example documents. A user always
// edits a fresh copy, never the shared document used to create it.
var TAChatPresetCatalog;
(function (TAChatPresetCatalog) {
    const designs = [
        { id: 'modern_immersive', name: '现代日常 · 沉浸互动版', summary: '让生活里的小事自然引出下一次选择，适合日常相处与慢热关系。',
            tags: ['现代', '日常', '互动'], temperature: .82, limit: 1100, pov: 'second_person', pace: 'compact',
            focus: '日常里的小转折', rule: 'Give the scene a practical clock: a bus about to leave, a pot coming to a boil, a shop closing. Let a routine choice expose a preference. Carry one changed detail into the next exchange.',
            selected: ['physical_space', 'senses', 'spoken', 'beats', 'open_hook', 'mobile'] },
        { id: 'epic_fantasy', name: '奇幻古风 · 大世界史诗版', summary: '把行程、阵营与力量的代价写进场景，适合异域冒险和古风群像。',
            tags: ['奇幻', '古风', '群像'], temperature: .87, limit: 2400, pov: 'limited_third', pace: 'expanded',
            focus: '世界法则与代价', rule: 'Reveal a law of the setting through its price in time, material or allegiance. Track distance and the speed of news. Give a faction a local representative with a concrete interest before describing its reach.',
            selected: ['knowledge', 'character_anchor', 'classical', 'ensemble', 'physical_space', 'scene_end'] },
        { id: 'intimate_emotion', name: '细腻情感 · 人物张力版', summary: '从停顿、言外之意和反常习惯看关系变化，适合双人戏与内心戏。',
            tags: ['情感', '留白', '人物'], temperature: .78, limit: 1700, pov: 'first_person', pace: 'expanded',
            focus: '说出口和没说出口的事', rule: 'Give the speaker a private wish and a public reason for speaking. Let the gap show in a choice of address or an interrupted familiar gesture. Move trust by one observable step. Leave the other person free to disagree.',
            selected: ['restraint', 'spoken', 'character_anchor', 'senses', 'specific_detail', 'scene_end'] },
        { id: 'mystery_pacing', name: '快节奏剧情 · 悬疑推理版', summary: '把线索与推断分开，按可追溯的因果推进，适合调查、追踪与反转。',
            tags: ['悬疑', '推理', '快节奏'], temperature: .68, limit: 1400, pov: 'limited_third', pace: 'compact',
            focus: '可复查的线索', rule: 'Let a clue change one plausible hypothesis. Separate the witness claim from the physical trace. Preserve prior evidence across turns. Reveal the next contradiction through a test the player can choose to pursue.',
            selected: ['knowledge', 'physical_space', 'brisk', 'no_echo', 'open_hook', 'direct'] },
        { id: 'lite_fast', name: '极简轻量 · 省 Token 直出版', summary: '用简短的回应推进一个动作，适合移动端和短上下文模型。',
            tags: ['轻量', '短回复'], temperature: .72, limit: 680, pov: 'second_person', pace: 'compact',
            focus: '单拍推进', rule: 'Answer the latest action with one change and a clear opening. Omit setup that both participants already know.',
            selected: ['direct', 'no_echo'] },
    ];
    function freeze(value) {
        if (value && typeof value === 'object' && !Object.isFrozen(value)) {
            for (const child of Object.values(value))
                freeze(child);
            Object.freeze(value);
        }
        return value;
    }
    const descriptions = freeze(designs.map(({ id, name, summary, tags }) => ({ id, name, summary, tags })));
    const app = globalThis;
    const docs = new Map();
    function list() { return descriptions; }
    TAChatPresetCatalog.list = list;
    function get(id) {
        const design = designs.find(d => d.id === id);
        if (!design)
            return;
        // PresetLayout resolves group and mode labels when it builds the document.
        const key = (app.TAI18n?.prefs?.lang ?? 'zh') + ':' + id;
        const cached = docs.get(key);
        if (cached)
            return cached;
        const { pov, pace, selected, focus, rule, summary, name, tags, limit, temperature } = design;
        const rules = TAChatPresetRecipes.listOfficial().filter(item => item.exclusiveGroup === 'pov_mode' || item.exclusiveGroup === 'reply_pace' ||
            ['player_agency', 'chinese', ...selected].includes(String(item.id)));
        const off = new Set(rules.filter(item => (item.exclusiveGroup === 'pov_mode' && item.id !== pov) ||
            (item.exclusiveGroup === 'reply_pace' && item.id !== pace)).map(item => String(item.id)));
        const doc = PresetLayout.create([{ id: 'scene_' + id, name: focus, category: 'prose', placement: 'main', role: 'system',
                content: '<scene_contract>\nWrite the next scene in Chinese with {{char}} and {{user}}. ' + rule + '\n</scene_contract>' }, ...rules], { name, asTemplate: true, templateSummary: summary }, off);
        doc.id = id;
        doc.meta.tags = [...tags];
        Object.assign(doc.rawParams, { temperature, top_p: .95, openai_max_tokens: limit, openai_max_context: 16384 });
        docs.set(key, freeze(doc));
        return doc;
    }
    TAChatPresetCatalog.get = get;
    function instantiate(id, options = {}) {
        const original = get(id);
        if (!original)
            throw Error('chatPreset.invalid');
        return copyDesign(original, options);
    }
    TAChatPresetCatalog.instantiate = instantiate;
    function copyDesign(original, options) {
        const doc = saveAsTemplate(original, { name: options.name, summary: options.templateSummary });
        if (!options.asTemplate) {
            delete doc.meta.isTemplate;
            delete doc.meta.templateSummary;
        }
        return doc;
    }
    function saveAsTemplate(doc, options = {}) {
        if (!TAChatPresets.valid(doc))
            throw Error('chatPreset.invalid');
        const copy = structuredClone(doc);
        copy.id = TAChatPresets.uid('chat');
        if (options.name !== undefined)
            copy.name = options.name;
        const meta = copy.meta;
        meta.createdAt = meta.updatedAt = new Date().toISOString();
        meta.derivedFrom = null;
        delete meta.linkedWorks;
        meta.isTemplate = true;
        if (options.summary !== undefined)
            meta.templateSummary = options.summary;
        if (!TAChatPresets.valid(copy))
            throw Error('chatPreset.invalid');
        return copy;
    }
    TAChatPresetCatalog.saveAsTemplate = saveAsTemplate;
    // Writing presets are independent from the five interactive chat designs.
    // The rule bodies are authored material, kept verbatim across UI languages.
    const writingDesigns = [
        { id: 'authoring_clean_craft', name: '写卡专用 · 质感与去套话通用版',
            summary: '用职业动作、个人选择与说话习惯写出人物差异。',
            rules: [
                ['具体的生活细节', '先找出材料里最能区分这个人的一件事。把性格落在一次有代价的选择上，写清他当时想得到什么，怕失去什么，最后为谁让了一步。人物有彼此矛盾的习惯时，交代各自出现的条件。把职业写进手上的步骤、经常检查的地方、特别在意的差错。材料没有给出具体履历时，保留不确定处，别用凭空补出的往事解释一切。'],
                ['自然的语言', '用原文语言的自然语序。让动作找到具体的主语和对象，删去翻译腔的连接词、抽象的程度副词以及可以套在任何人身上的赞美。每处感官描写都要能改变判断或行动。例如潮湿让纸张粘住，他会先分开纸角再翻页。选一处最贴切的触觉、声音或气味，给读者留下辨认的空间。相邻两段换一个观察角度，避免重复解释同一件事。'],
                ['对白与动机', '给每个人一套说话习惯。谁爱先报数字，谁先问对方来意，谁遇到难题会改用敬称，都应随处境自然显露。对白里让此刻的目的先行，关系远近从称呼和省略里透出。写世界设定时，说明规矩由谁执行，普通人如何发现规矩变了，违反它会付出什么。沿用已有专名、时间、视角和因果，只在任务指定的栏位里展开。'],
            ] },
        { id: 'authoring_literary_restraint', name: '写卡专用 · 冷峻白描与克制张力版',
            summary: '让精确的动词、物件位置和未说出口的话承载张力。',
            rules: [
                ['动作与空间', '从已有材料中挑出一个能看见的动作，用最准确的动词写下。先弄清屋里有哪些人，门朝哪里开，光从哪一侧来。盯住手里的东西，从谁手里交到谁手里，放下以后还在原处。下一步动作要接得上距离、姿势与时间。换场时留一个可以确认方位的物件或声音。只写当前视角能知道的事实，保留材料里的未知。'],
                ['留白与张力', '紧要处用短句，一句只落一个动作。需要交代因果时，允许句子慢下来。人物犹豫，可以写他把已经收好的工具又摆回桌面。让读者自己发现这一步多余。情绪藏在反常的次序、停顿和改变的称呼里。删去替人物宣告心情的旁白，删去重复描画同一种气氛的比喻。动静之间留一点时间，让先前的选择显出后果。'],
                ['克制的叙述', '每句对白都有具体对象，保留他们各自的词汇、身份和知情范围。面对同一件事，有人追问时间，有人只问钥匙在哪。容许答非所问，前提是读者能从细节辨出回避的是什么。写世界规则时，先写一条限制，再写它如何改变日常做法。收束在确实发生的变化上，省去说教、感叹和抒情总结。既有事实与字段用途始终优先。'],
            ] },
    ];
    const writingDescriptions = freeze(writingDesigns.map(({ id, name, summary }) => ({ id, name, summary })));
    function listAuthoring() { return writingDescriptions; }
    TAChatPresetCatalog.listAuthoring = listAuthoring;
    function getAuthoring(id) {
        const design = writingDesigns.find(item => item.id === id);
        if (!design)
            return;
        const key = (app.TAI18n?.prefs?.lang ?? 'zh') + ':' + id;
        const cached = docs.get(key);
        if (cached)
            return cached;
        const prompts = design.rules.map(([name, content], index) => ({ identifier: id + '_' + index,
            name: app.TAI18n?.t?.(name) ?? name, role: 'system', content }));
        const order = prompts.map(({ identifier }) => ({ identifier, enabled: true }));
        const { preset } = TAChatPresets.importNativePreset({ prompts, prompt_order: [{ character_id: 100001, order }] }, { id, name: design.name });
        preset.meta.isTemplate = true;
        preset.meta.templateSummary = design.summary;
        docs.set(key, freeze(preset));
        return preset;
    }
    TAChatPresetCatalog.getAuthoring = getAuthoring;
    function instantiateAuthoring(id, options = {}) {
        const doc = getAuthoring(id);
        if (!doc)
            throw Error('chatPreset.invalid');
        return copyDesign(doc, options);
    }
    TAChatPresetCatalog.instantiateAuthoring = instantiateAuthoring;
    function createBlankTemplate(name, summary) {
        return PresetLayout.create([], { name, asTemplate: true, templateSummary: summary });
    }
    TAChatPresetCatalog.createBlankTemplate = createBlankTemplate;
})(TAChatPresetCatalog || (TAChatPresetCatalog = {}));
  const api = {TAChatPresets,TAChatPresetHistory,TAChatPresetStitch,TAChatPresetAI,TAChatPresetUIMeta,TAChatPresetSync,TAChatPresetAssets,TAStScriptInspector,TAChatPresetCatalog,TAChatPresetRecipes};
  Object.assign(globalThis,api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
