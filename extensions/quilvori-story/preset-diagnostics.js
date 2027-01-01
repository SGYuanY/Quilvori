import { createScope, workScope } from './runtime.js';
import { label } from './strings.js';

const format = 'quilvori-preset-diagnostic';
const evidenceClaim = 'pre_network_client_observation';
const regular = new Set(['normal', 'continue', 'regenerate', 'swipe']);
const stages = ['generation_started', 'chat_completion_prompt_ready', 'chat_completion_settings_ready'];
const kinds = ['system_marker', 'preset_prompt', 'world_info', 'chat_history', 'other'];
const roles = ['system', 'developer', 'user', 'assistant', 'tool', 'other'];
const positions = ['relative', 'absolute', 'unknown'];
const reasons = new Set([
    'prompt_stage_missing', 'settings_stage_missing', 'third_party_mutation', 'squashed_system_messages',
    'missing_prompt_collection', 'collection_mismatch', 'concurrent_generation', 'non_openai_api', 'scope_missing',
    'candidate_changed', 'preset_dirty', 'ui_meta_invalid', 'regex_prompt_rewrite', 'custom_provider_active',
    'unsupported_message', 'variables_invalid', 'observation_failed',
]);
const limit = 12;
const maxItems = 4096;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && !!value.trim();
const count = n => Number.isSafeInteger(n) && n >= 0;
const idKey = id => Number.isSafeInteger(id) || text(id) ? String(id) : null;
const hasKeys = (value, keys) => object(value) && Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));

function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Reflect.ownKeys(a);
    return keys.length === Reflect.ownKeys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
    }
    return value;
}

function emptyVariables() {
    return { schemaVersion: 1, status: 'absent', counts: { total: 0, updated: 0, rejected: 0, invalid: 0 } };
}

function variablesSlot(slot) {
    if (slot === undefined) return emptyVariables();
    if (!hasKeys(slot, ['schemaVersion', 'status', 'counts']) || slot.schemaVersion !== 1) return null;
    const { status, counts } = slot;
    if (!['absent', 'available', 'partial', 'rejected'].includes(status) ||
        !hasKeys(counts, ['total', 'updated', 'rejected', 'invalid'])) return null;
    const { total, updated, rejected, invalid } = counts;
    if (![total, updated, rejected, invalid].every(count) || (status === 'absent' && (total || updated || rejected || invalid))) return null;
    return { schemaVersion: 1, status, counts: { total, updated, rejected, invalid } };
}

export function sanitizeVariablesSlot(slot) {
    try { return variablesSlot(slot) ?? emptyVariables(); }
    catch { return emptyVariables(); }
}

function requireField(ok) {
    if (!ok) throw Error('Invalid anonymous receipt');
}

const aliases = {
    scope: /^scope_[a-f0-9]{16}$/, preset: /^preset_[a-f0-9]{16}$/, item: /^item_[a-f0-9]{16}$/,
};
function aliasOf(type, value) {
    requireField(typeof value === 'string' && aliases[type].test(value));
    return value;
}

// Build a new JSON tree at the trust boundary. No caller-supplied object,
// array, summary, free-form string or toJSON method survives serialization.
export function exportAnonymousReceipt(entry, slot = entry.variables) {
    const { capturedAt, generationType, observedStage, scope, preset, items } = entry;
    requireField(entry.format === format && entry.version === 1 && entry.evidenceClaim === evidenceClaim &&
        count(capturedAt) && regular.has(generationType) && stages.includes(observedStage));
    const { kind } = scope, { hasUiMeta, uiMetaStatus } = preset;
    requireField(['global', 'character', 'unknown'].includes(kind) && typeof hasUiMeta === 'boolean' &&
        (hasUiMeta ? ['valid', 'invalid', 'unsupported'].includes(uiMetaStatus) : uiMetaStatus === 'absent'));
    requireField(Array.isArray(entry.reasons) && Array.isArray(items) && items.length <= maxItems);
    const flags = Array.from(new Set(entry.reasons));
    requireField(flags.every(reason => reasons.has(reason)));
    requireField(flags.includes('settings_stage_missing') === (observedStage !== stages[2]));
    if (observedStage === stages[0]) requireField(flags.includes('prompt_stage_missing') && !items.length);
    if (observedStage === stages[1]) requireField(!flags.includes('prompt_stage_missing'));
    let variables;
    try { variables = variablesSlot(slot); } catch { /* Unreadable extension slot. */ }
    if (!variables && !flags.includes('variables_invalid')) flags.push('variables_invalid');
    const confidence = flags.length ? 'unverified' : 'verified';
    requireField(confidence !== 'verified' || (observedStage === stages[2] && kind !== 'unknown' &&
        ['valid', 'absent'].includes(uiMetaStatus) && items.length > 0 && entry.confidence === 'verified'));
    let characters = 0;
    const rows = Array.from(items, (item, i) => {
        const { kind, role, injectionPosition, depth, charLength } = item;
        requireField(kinds.includes(kind) && roles.includes(role) && positions.includes(injectionPosition) &&
            (depth === null || count(depth)) && count(charLength));
        characters += charLength;
        requireField(count(characters));
        return { order: i + 1, alias: aliasOf('item', item.alias), kind, role, injectionPosition, depth, charLength,
            confidence, reasons: flags.slice() };
    });
    return {
        format, version: 1, capturedAt, generationType, observedStage, evidenceClaim, confidence, reasons: flags,
        scope: { kind, alias: aliasOf('scope', scope.alias) },
        preset: { alias: aliasOf('preset', preset.alias), hasUiMeta, uiMetaStatus },
        summary: { items: rows.length, characters, verified: flags.length ? 0 : rows.length, unverified: flags.length ? rows.length : 0 },
        items: rows, variables: variables ?? emptyVariables(),
    };
}

export function validateAnonymousReceipt(doc) {
    try { return same(doc, exportAnonymousReceipt(doc)); }
    catch { return false; }
}

const uiKey = 'quilvori_preset_ui';
function ids(list) {
    return Array.isArray(list) && list.every(id => idKey(id) !== null) && new Set(list.map(String)).size === list.length;
}
function named(rows) {
    return Array.isArray(rows) && rows.every(row => text(row?.name)) && ids(rows.map(row => row.id));
}
function uiStatus(extensions) {
    if (!extensions || !Object.hasOwn(extensions, uiKey)) return 'absent';
    const ui = extensions[uiKey];
    if (!object(ui) || !Object.hasOwn(ui, 'version')) return 'invalid';
    if (ui.version !== 1) return 'unsupported';
    const valid = Array.isArray(ui.scopes) && ids(ui.scopes.map(group => group?.scopeId)) &&
        ui.scopes.every(group => ids(group.toggleableIdentifiers) && named(group.groups) &&
            group.groups.every(row => Array.isArray(row.members) && row.members.length &&
                (row.exclusive === undefined || typeof row.exclusive === 'boolean')) &&
            ids(group.groups.flatMap(row => row.members)) && named(group.presets) &&
            group.presets.every(mode => Array.isArray(mode.enable) && Array.isArray(mode.disable) &&
                mode.enable.length + mode.disable.length && ids([...mode.enable, ...mode.disable])));
    return valid ? 'valid' : 'invalid';
}

function resolveScope(ctx, manager, orders) {
    const config = manager?.configuration;
    const strategy = config?.promptOrderStrategy ?? config?.promptOrder?.strategy;
    const unknown = { kind: 'unknown', id: null };
    if (!['character', 'global'].includes(strategy) || !Array.isArray(orders) ||
        !ids(orders.map(row => row?.character_id))) return unknown;
    const globalId = idKey(config.promptOrder?.dummyId ?? 100001);
    const character = strategy === 'character';
    if (character && (idKey(ctx.groupId) !== null || ('characterId' in ctx && idKey(ctx.characterId) === null))) return unknown;
    const selected = manager.activeCharacter;
    const id = idKey(character ? selected?.id ?? ctx.characterId : globalId);
    if (id === null) return unknown;
    let target = orders.find(row => idKey(row.character_id) === id);
    if (!target && character && manager.getPromptOrderForCharacter) {
        const shared = orders.find(row => idKey(row.character_id) === globalId);
        if (shared && manager.getPromptOrderForCharacter(selected ?? { id }) === shared.order) target = shared;
    }
    if (!Array.isArray(target?.order)) return unknown;
    return { kind: idKey(target.character_id) === globalId ? 'global' : 'character', id: idKey(target.character_id) };
}

function locationKey(ctx) {
    return JSON.stringify([idKey(ctx.profileId), workScope(ctx), idKey(ctx.getCurrentChatId?.() ?? ctx.chatId)]);
}

const parameters = {
    temperature: 'temp_openai', top_p: 'top_p_openai', top_k: 'top_k_openai', top_a: 'top_a_openai', min_p: 'min_p_openai',
    frequency_penalty: 'freq_pen_openai', presence_penalty: 'pres_pen_openai', repetition_penalty: 'repetition_penalty_openai',
    openai_max_tokens: 'openai_max_tokens', openai_max_context: 'openai_max_context', seed: 'seed', n: 'n',
    squash_system_messages: 'squash_system_messages', stream_openai: 'stream_openai',
};

function snapshot(ctx, { openai, regex }, flags) {
    const manager = ctx.getPresetManager?.('openai');
    const registry = manager?.getPresetList?.();
    const live = ctx.chatCompletionSettings ?? registry?.settings ?? openai?.oai_settings ?? {};
    const name = manager?.getSelectedPresetName?.() ?? live.preset_settings_openai;
    const names = registry?.preset_names ?? {};
    const index = text(name) && Object.hasOwn(names, name) ? idKey(names[name]) : null;
    const saved = index !== null && Array.isArray(registry?.presets) && Object.hasOwn(registry.presets, index)
        ? registry.presets[index] : null;
    const promptManager = openai?.promptManager;
    const scope = resolveScope(ctx, promptManager, live.prompt_order);
    const extensions = Object.hasOwn(live, 'extensions') ? live.extensions : saved?.extensions;
    const meta = uiStatus(extensions);
    if (ctx.mainApi !== 'openai') flags.add('non_openai_api');
    if (scope.kind === 'unknown') flags.add('scope_missing');
    if (live.squash_system_messages || openai?.oai_settings?.squash_system_messages) flags.add('squashed_system_messages');
    if (meta === 'invalid' || meta === 'unsupported') flags.add('ui_meta_invalid');
    if (!ctx.extensionSettings?.disabledExtensions?.includes('regex')) {
        if (regex === null) flags.add('observation_failed');
        const scripts = regex?.getRegexScripts?.({ allowedOnly: true }) ??
            [ctx.extensionSettings?.regex, extensions?.regex_scripts].flat().filter(Boolean);
        if (scripts.some(script => script?.promptOnly && !script.disabled)) flags.add('regex_prompt_rewrite');
    }
    const prompts = Array.isArray(live.prompts) ? live.prompts : [];
    if (!object(saved) || !Array.isArray(live.prompts) || Object.values(names).filter(value => idKey(value) === index).length !== 1 ||
        (live.preset_settings_openai !== undefined && name !== live.preset_settings_openai) ||
        !ids(prompts.map(row => row?.identifier)) || !same(live.prompts, saved.prompts) ||
        !same(live.prompt_order, saved.prompt_order) || !same(extensions?.[uiKey], saved.extensions?.[uiKey]) ||
        live.preset_dirty === true || ['isDirty', 'isPresetDirty'].some(key =>
            manager?.[key] === true || (typeof manager?.[key] === 'function' && manager[key]() === true))) flags.add('preset_dirty');
    // ST marks connection-specific settings in the fourth mapping column.
    // Compare applied preset fields in place, without copying device values.
    const hasSetting = key => saved && Object.hasOwn(saved, key) && saved[key] !== undefined;
    if (saved) for (const [key, mapping] of Object.entries(openai?.settingsToUpdate ?? {})) {
        if (mapping?.[3] || !hasSetting(key) || ['prompts', 'prompt_order', 'extensions'].includes(key)) continue;
        if (!same(live[mapping[1]], saved[key])) flags.add('preset_dirty');
    }
    // Never snapshot the host settings object, connection fields or headers.
    // Keep the candidate's prompt sequence only until the request settles.
    const candidate = { prompts, orders: live.prompt_order, ui: extensions?.[uiKey] };
    for (const [key, field] of Object.entries(parameters)) {
        const value = live[field] ?? live[key];
        if (typeof value !== 'number' && typeof value !== 'boolean') continue;
        candidate[key] = value;
        if (hasSetting(key) && saved[key] !== value) flags.add('preset_dirty');
    }
    return { scope, name: text(name) ? name : '', index, meta, candidate, api: ctx.mainApi };
}

const markers = new Set(['personaDescription', 'charDescription', 'charPersonality', 'scenario', 'dialogueExamples']);
function describe(source, prompts, order) {
    const { group, item } = source ?? {};
    const identifier = idKey(item?.identifier ?? group);
    const definition = prompts.get(identifier);
    let kind = 'other';
    if (identifier === 'worldInfoBefore' || identifier === 'worldInfoAfter') kind = 'world_info';
    else if (identifier === 'chatHistory' || (group === 'chatHistory' && !definition)) kind = 'chat_history';
    else if (definition?.marker || markers.has(identifier) || (!definition && markers.has(idKey(group)))) kind = 'system_marker';
    else if (definition) kind = 'preset_prompt';
    const position = definition?.injection_position ?? item?.injection_position;
    const depth = definition?.injection_depth ?? item?.injection_depth;
    return {
        key: [kind, identifier, kind === 'chat_history' || identifier === null ? order : null],
        label: text(definition?.name) ? definition.name : identifier,
        kind, injectionPosition: position === 1 ? 'absolute' : position === 0 ? 'relative' : 'unknown',
        depth: count(depth) ? depth : null,
    };
}

// ST flattens MessageCollections, skipping empty slots and retaining message
// content by reference. A partial match is not a source map.
function sourcesFor(chat, manager, flags) {
    if (flags.has('squashed_system_messages')) return [];
    const groups = manager?.messages?.getCollection?.();
    if (!Array.isArray(groups)) {
        flags.add('missing_prompt_collection');
        return [];
    }
    const sources = [];
    for (const group of groups) {
        if (!group) continue;
        const items = group.getCollection?.();
        if (!Array.isArray(items)) {
            flags.add('missing_prompt_collection');
            return [];
        }
        for (const item of items) {
            if (!item?.content && !item?.tool_calls) continue;
            const message = chat[sources.length];
            if (!message || item.role !== message.role || item.content !== message.content ||
                (item.name || undefined) !== message.name || (item.tool_calls || undefined) !== message.tool_calls ||
                (item.signature || undefined) !== message.signature || (item.reasoning || undefined) !== message.reasoning ||
                (item.role === 'tool' && item.identifier !== message.tool_call_id)) {
                flags.add('collection_mismatch');
                return [];
            }
            sources.push({ group: group.identifier, item });
        }
    }
    if (sources.length !== chat.length) {
        flags.add('collection_mismatch');
        return [];
    }
    return sources;
}

function capturePrompt(attempt, chat, manager) {
    const { flags, facts } = attempt;
    if (!Array.isArray(chat) || !chat.length || chat.length > maxItems) {
        flags.add('collection_mismatch');
        return;
    }
    const sources = sourcesFor(chat, manager, flags);
    const prompts = new Map();
    for (const row of facts.candidate.prompts) {
        if (!object(row)) continue;
        const id = idKey(row.identifier);
        if (id !== null) prompts.set(id, row);
    }
    attempt.rows = chat.map((message, i) => {
        const role = roles.includes(message.role) ? message.role : 'other';
        const content = message.content;
        if (role === 'other' || typeof content !== 'string') flags.add('unsupported_message');
        const charLength = typeof content === 'string' ? content.length : 0;
        return { ...describe(sources[i], prompts, i), role, charLength };
    });
    attempt.wire = chat.map(message => ({ ref: message, original: structuredClone(message) }));
}

function matchesWire(wire, messages) {
    return wire && Array.isArray(messages) && wire.length === messages.length &&
        wire.every(({ ref, original }, i) => ref === messages[i] && same(original, messages[i]));
}

function token(prefix) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return prefix + '_' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createPresetDiagnostics(options, changed = () => {}) {
    const { getContext, scope, openai, getVariables = options.host?.getVariablesSummary } = options;
    const { eventSource: bus, eventTypes: events = {} } = getContext();
    const history = [], aliasesByKey = new Map(), labels = new Map();
    let pending, location = locationKey(getContext());

    function discard() {
        if (!pending) return;
        for (const release of pending.signals.values()) release();
        pending.signals.clear();
        pending.facts = pending.wire = pending.rows = pending.staleProcessor = null;
        pending = undefined;
    }
    function reset() {
        discard();
        history.length = 0;
        aliasesByKey.clear();
        labels.clear();
    }
    scope.trackCleanup(reset);

    function watch(signal) {
        if (!signal || !pending) return;
        if (signal.aborted) return discard();
        if (!pending.signals.has(signal)) {
            const current = pending;
            pending.signals.set(signal, scope.onDom(signal, 'abort', () => {
                if (current === pending) discard();
            }, { once: true }));
        }
    }
    function active(ctx) {
        if (!scope.isActive() || (options.active && !options.active())) {
            reset();
            return;
        }
        const next = locationKey(ctx);
        if (location !== next) {
            reset();
            location = next;
            changed();
        }
        const processor = ctx.streamingProcessor;
        if (pending && processor && processor !== pending.staleProcessor) watch(processor.abortController?.signal);
        return pending;
    }

    function alias(type, identity, localLabel) {
        const key = JSON.stringify([type, identity]);
        if (!aliasesByKey.has(key)) aliasesByKey.set(key, token(type));
        const value = aliasesByKey.get(key);
        labels.set(value, localLabel);
        return value;
    }
    function prune() {
        const used = new Set();
        for (const doc of history) {
            used.add(doc.scope.alias);
            used.add(doc.preset.alias);
            for (const row of doc.items) used.add(row.alias);
        }
        for (const [key, value] of aliasesByKey) {
            if (used.has(value)) continue;
            aliasesByKey.delete(key);
            labels.delete(value);
        }
    }

    function commit(ctx) {
        const attempt = active(ctx);
        if (!attempt) return;
        const { type, facts, rows, flags, prompt, settings } = attempt;
        if (!prompt) flags.add('prompt_stage_missing');
        if (!settings) flags.add('settings_stage_missing');
        // From this point, only the observed metadata and local labels remain.
        const { name, meta, scope: target } = facts;
        discard();
        const items = rows.map(row => ({
            alias: alias('item', [name, row.key], row.label), kind: row.kind, role: row.role,
            injectionPosition: row.injectionPosition, depth: row.depth, charLength: row.charLength,
        }));
        let slot;
        try { slot = getVariables?.(); } catch { flags.add('variables_invalid'); }
        const receipt = exportAnonymousReceipt({
            format, version: 1, capturedAt: Date.now(), generationType: type,
            observedStage: settings ? stages[2] : prompt ? stages[1] : stages[0], evidenceClaim,
            confidence: flags.size ? 'unverified' : 'verified', reasons: Array.from(flags),
            scope: { kind: target.kind, alias: alias('scope', [target.kind, target.id], target.id) },
            preset: { alias: alias('preset', name, name), hasUiMeta: meta !== 'absent', uiMetaStatus: meta },
            items,
        }, slot);
        history.unshift(freeze(receipt));
        if (history.length > limit) history.pop();
        prune();
        changed();
    }

    function checkCandidate(ctx, attempt) {
        const facts = snapshot(ctx, options, attempt.flags);
        if (!same(attempt.facts, facts)) attempt.flags.add('candidate_changed');
    }
    // Never let malformed host data or an optional adapter break generation.
    function on(name, handler, mode) {
        scope.onBus(bus, events[name], (...args) => {
            try { handler(getContext(), ...args); }
            catch {
                if (pending?.facts) pending.flags.add('observation_failed');
                else discard();
            }
        }, mode);
    }
    on('CHAT_CHANGED', ctx => {
        discard();
        active(ctx);
    });
    on('GENERATION_STOPPED', discard, 'makeFirst');
    on('GENERATION_STARTED', (ctx, type, parameters, dryRun) => {
        if (dryRun === true || !regular.has(type) || (options.active && !options.active())) return;
        const competing = active(ctx);
        if (competing?.ended) commit(ctx);
        const flags = new Set();
        if (pending) flags.add('concurrent_generation');
        discard();
        const facts = structuredClone(snapshot(ctx, options, flags));
        // ST emits STARTED before creating this turn's processor, sometimes before clearing the last one.
        pending = { type, flags, rows: [], signals: new Map(), facts, staleProcessor: ctx.streamingProcessor ?? null };
        watch(parameters?.signal);
    }, 'makeFirst');
    on('CHAT_COMPLETION_PROMPT_READY', (ctx, payload) => {
        if (payload?.dryRun === true || (payload?.type && !regular.has(payload.type))) return;
        const attempt = active(ctx);
        if (!attempt || attempt.ended) return;
        if (attempt.prompt || attempt.settings || (payload?.type && payload.type !== attempt.type)) {
            attempt.flags.add('concurrent_generation');
        }
        attempt.prompt = true;
        if (attempt.flags.has('concurrent_generation')) return;
        checkCandidate(ctx, attempt);
        capturePrompt(attempt, payload?.chat, openai?.promptManager);
    }, 'makeFirst');
    on('GENERATE_AFTER_DATA', (ctx, data, dryRun) => {
        if (dryRun === true) return;
        const attempt = active(ctx);
        if (!attempt || attempt.ended || !attempt.wire) return;
        if (data?.prompt !== undefined && !matchesWire(attempt.wire, data.prompt)) attempt.flags.add('third_party_mutation');
    });
    on('CHAT_COMPLETION_SETTINGS_READY', (ctx, data, extra) => {
        if (data?.type && !regular.has(data.type)) return;
        const attempt = active(ctx);
        if (!attempt || attempt.ended) return;
        if (attempt.settings || data?.type !== attempt.type) attempt.flags.add('concurrent_generation');
        attempt.settings = true;
        if (extra?.customProviderId != null && extra.customProviderId !== '') attempt.flags.add('custom_provider_active');
        if (!attempt.prompt) attempt.flags.add('prompt_stage_missing');
        if (attempt.flags.has('concurrent_generation')) return;
        checkCandidate(ctx, attempt);
        if (attempt.wire && !matchesWire(attempt.wire, data?.messages)) attempt.flags.add('third_party_mutation');
        attempt.wire = null;
    }, 'makeLast');
    on('MESSAGE_RECEIVED', (ctx, index, type) => {
        const attempt = active(ctx);
        if (!attempt || (type && type !== attempt.type)) return;
        // A delayed message from a canceled request can precede the next
        // prompt. Only ENDED may close an entirely unobserved OpenAI turn.
        if (attempt.facts.api === 'openai' && !attempt.prompt && !attempt.settings) return;
        const reply = ctx.chat?.[index];
        if (!reply || reply.is_user || reply.is_system || reply.streaming || reply.extra?.is_streaming ||
            !text(reply.mes) || reply.mes === '...') return;
        commit(ctx);
    }, 'makeLast');
    on('GENERATION_ENDED', ctx => {
        const attempt = active(ctx);
        if (!attempt || attempt.ended) return;
        // ST can emit ENDED just before STOPPED on cancellation or before
        // MESSAGE_RECEIVED on stream completion. Let those events win.
        attempt.ended = true;
        scope.setTimeout(() => {
            if (pending === attempt) commit(getContext());
        }, 0);
    }, 'makeLast');
    return {
        get receipts() { return history.slice(); },
        localLabel: value => labels.get(value),
    };
}

function node(tag, value, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
}
function literal(tag, value) {
    const element = node(tag, value);
    element.dataset.noTranslate = '';
    return element;
}
function button(action, key) {
    const control = node('button', label(key), 'menu_button');
    control.type = 'button';
    control.dataset.action = action;
    return control;
}
function details(key) {
    const group = node('details');
    group.append(node('summary', label(key)));
    return group;
}

export function mountPresetDiagnostics(options) {
    const { scope = createScope() } = options;
    const id = 'quilvori-preset-diag';
    if (!scope.isActive() || document.getElementById(id + '-wand') || document.getElementById(id + '-settings')) return;
    const dialog = node('dialog'), header = node('header'), title = node('h3'), close = button('close', 'packClose');
    const warning = node('p', label('diagNotice'), 'qs-diag-notice'), body = node('div', undefined, 'qs-diag-body');
    const picker = node('select'), content = node('div'), footer = node('footer'), feedback = node('span');
    const copyButton = button('copy', 'diagCopy'), downloadButton = button('download', 'diagDownload');
    dialog.id = id;
    title.id = id + '-title';
    dialog.setAttribute('aria-labelledby', title.id);
    feedback.setAttribute('role', 'status');
    header.append(title, close);
    body.append(picker, content);
    footer.append(feedback, copyButton, downloadButton);
    dialog.append(header, warning, body, footer);
    const urls = new Set();
    let selected;
    const session = createPresetDiagnostics({ ...options, scope }, () => {
        if (dialog.open) paint();
    });

    function paint() {
        title.textContent = label('presetDiagnostics');
        close.textContent = label('packClose');
        copyButton.textContent = label('diagCopy');
        downloadButton.textContent = label('diagDownload');
        warning.textContent = label('diagNotice');
        picker.setAttribute('aria-label', label('diagRecent'));
        const receipts = session.receipts;
        // Opening always starts at the newest receipt. While browsing older
        // entries keep their identity even if two timestamps coincide.
        const keep = dialog.open && picker.selectedIndex > 0 ? receipts.indexOf(selected) : -1;
        picker.replaceChildren();
        for (const doc of receipts) {
            const option = node('option', new Date(doc.capturedAt).toLocaleString() + ' · ' + label('diag_' + doc.generationType));
            option.value = String(doc.capturedAt);
            picker.append(option);
        }
        picker.hidden = footer.hidden = !receipts.length;
        if (keep >= 0) picker.selectedIndex = keep;
        show();
    }
    function show() {
        feedback.textContent = '';
        const doc = session.receipts[picker.selectedIndex];
        selected = doc;
        content.replaceChildren();
        body.scrollTop = 0;
        if (!doc) {
            content.append(node('p', label('diagEmpty')));
            return;
        }
        const stage = node('div', undefined, 'qs-diag-stage');
        stage.dataset.stage = doc.observedStage;
        const badge = node('strong', label('diag_' + doc.confidence));
        badge.dataset.confidence = doc.confidence;
        stage.append(badge, node('span', label('diag_' + doc.observedStage)));
        content.append(stage);
        if (doc.reasons.length) {
            const list = node('ul');
            for (const reason of doc.reasons) {
                const row = node('li', label('diag_' + reason));
                row.dataset.reason = reason;
                list.append(row);
            }
            content.append(list);
        }
        const meta = node('div', undefined, 'qs-diag-meta');
        const local = details('diagLocal'), seen = new Set();
        function line(target, key, value) {
            const row = node('div', undefined, 'qs-diag-pair');
            row.append(key, value);
            target.append(row);
        }
        function identify(alias) {
            const name = session.localLabel(alias);
            if (seen.has(alias) || !name) return;
            seen.add(alias);
            line(local, literal('code', alias), literal('bdi', name));
        }
        line(meta, node('span', label('diag_' + doc.scope.kind)), literal('code', doc.scope.alias));
        line(meta, node('span', label('diagPreset')), literal('code', doc.preset.alias));
        identify(doc.scope.alias);
        identify(doc.preset.alias);
        const summary = label('diagSummary').replace('{count}', doc.summary.items).replace('{chars}', doc.summary.characters);
        const list = node('ol', undefined, 'qs-diag-items');
        for (const item of doc.items) {
            const row = node('li'), kind = node('span', label('diag_' + item.kind));
            row.append(kind, literal('code', item.alias), node('span', label('diagChars').replace('{chars}', item.charLength)));
            list.append(row);
            identify(item.alias);
        }
        const preview = details('diagPreview');
        const pre = literal('pre', JSON.stringify(exportAnonymousReceipt(doc), null, 2));
        pre.tabIndex = 0;
        preview.append(pre);
        content.append(meta, node('h4', summary), list, local, preview);
    }
    function open() {
        if (dialog.open) return;
        paint();
        document.body.append(dialog);
        dialog.showModal();
    }
    function revoke(url) {
        if (urls.delete(url)) URL.revokeObjectURL(url);
    }
    async function copy(pre, json) {
        const current = () => scope.isActive() && dialog.open && pre.isConnected;
        try {
            await navigator.clipboard.writeText(json);
            if (current()) feedback.textContent = label('diagCopied');
        } catch {
            if (!current()) return;
            pre.textContent = json;
            pre.parentElement.open = true;
            pre.focus();
            const selection = window.getSelection(), range = document.createRange();
            range.selectNodeContents(pre);
            selection.removeAllRanges();
            selection.addRange(range);
            feedback.textContent = label('diagManual');
        }
    }
    scope.onDom(picker, 'change', show);
    scope.onDom(close, 'click', () => dialog.close());
    scope.onDom(footer, 'click', event => {
        const pre = content.querySelector('pre'), action = event.target.closest('button')?.dataset.action;
        if (!dialog.open || !pre || !selected) return;
        const json = JSON.stringify(exportAnonymousReceipt(selected), null, 2);
        if (action === 'copy') return copy(pre, json);
        if (action !== 'download') return;
        const link = node('a');
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        urls.add(url);
        link.href = url;
        link.download = format + '.json';
        link.click();
        scope.setTimeout(() => revoke(url), 1000);
    });
    function removeDialog() {
        selected = undefined;
        content.replaceChildren();
        picker.replaceChildren();
        dialog.remove();
    }
    scope.onDom(dialog, 'close', () => { if (!dialog.open) removeDialog(); });
    scope.trackCleanup(() => {
        for (const url of urls) revoke(url);
        if (dialog.open) dialog.close();
        removeDialog();
    });
    const panel = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (panel) {
        const settings = scope.trackNode(button('open', 'presetDiagnostics'));
        settings.id = id + '-settings';
        settings.setAttribute('aria-haspopup', 'dialog');
        scope.onDom(settings, 'click', open);
        panel.append(settings);
    }
    const menu = document.getElementById('extensionsMenu');
    if (menu) {
        const wand = scope.trackNode(node('div', undefined, 'list-group-item flex-container flexGap5'));
        wand.id = id + '-wand';
        wand.tabIndex = 0;
        wand.setAttribute('role', 'button');
        wand.setAttribute('aria-haspopup', 'dialog');
        wand.append(node('i', undefined, 'fa-solid fa-list-check extensionsMenuExtensionButton'),
            node('span', label('presetDiagnostics')));
        scope.onDom(wand, 'click', open);
        scope.onDom(wand, 'keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                open();
            }
        });
        menu.append(wand);
    }
    return scope.dispose;
}
