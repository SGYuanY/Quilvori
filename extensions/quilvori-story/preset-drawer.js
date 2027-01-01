import './pack.js';
import { label } from './strings.js';
import { createScope, isHostGenerating, isHostSaving, workScope } from './runtime.js';

const { sameValue } = globalThis.TAStPack;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && !!value.trim();
const isId = value => text(value) || Number.isSafeInteger(value);
const sameId = (a, b) => isId(a) && isId(b) && String(a) === String(b);
const idKey = id => isId(id) ? String(id) : null;
const fail = code => { throw Object.assign(Error(code), { code }); };
const uiKey = 'quilvori_preset_ui';
const globalId = 100001;

// Match the native workbench. The legacy pack treats "main" as a marker.
const markers = new Set(['worldInfoBefore', 'personaDescription', 'charDescription', 'charPersonality',
    'scenario', 'worldInfoAfter', 'dialogueExamples', 'chatHistory']);
const isMarker = p => p.marker === true || markers.has(p.identifier);
const isSeparator = p => !isMarker(p) && !(p.content ?? '').trim() && /(?:[━═─]{2,}|={3,}|-{3,}|\*{3,})/.test(p.name ?? '');

function unique(ids) {
    return Array.isArray(ids) && ids.every(isId) && new Set(ids.map(String)).size === ids.length;
}

function named(rows) {
    return Array.isArray(rows) && rows.every(row => object(row) && text(row.name)) && unique(rows.map(row => row.id));
}

function validScope(scope) {
    return object(scope) && isId(scope.scopeId) && unique(scope.toggleableIdentifiers) &&
        named(scope.groups) && scope.groups.every(group => Array.isArray(group.members) && group.members.length &&
            (group.exclusive === undefined || typeof group.exclusive === 'boolean')) &&
        unique(scope.groups.flatMap(group => group.members)) && named(scope.presets) &&
        scope.presets.every(mode => Array.isArray(mode.enable) && Array.isArray(mode.disable) &&
            mode.enable.length + mode.disable.length && unique([...mode.enable, ...mode.disable]));
}

function metadata(preset) {
    const ext = preset?.extensions;
    if (ext === undefined) return;
    if (!object(ext)) return null;
    if (Object.hasOwn(ext, uiKey)) return ext[uiKey] ?? null;
}

function configError(ui) {
    if (ui === undefined) return '';
    if (!object(ui) || !Object.hasOwn(ui, 'version')) return 'drawerInvalid';
    if (ui.version !== 1) return 'drawerVersion';
    return Array.isArray(ui.scopes) && ui.scopes.every(validScope) && unique(ui.scopes.map(s => s.scopeId)) ? '' : 'drawerInvalid';
}

function targetScope(ctx, manager, orders) {
    const config = manager?.configuration;
    // ST 1.20.2 nests the strategy under promptOrder.
    const character = (config?.promptOrderStrategy ?? config?.promptOrder?.strategy) === 'character';
    const selected = manager?.activeCharacter;
    const id = selected?.id ?? (character ? ctx.characterId : globalId);
    if (!isId(id) || !Array.isArray(orders)) return {};
    // A character can still be cached in the prompt manager on the home page.
    if (character && (isId(ctx.groupId) || (Object.hasOwn(ctx, 'characterId') && !isId(ctx.characterId)))) return {};
    let target = orders.find(row => sameId(row?.character_id, id));
    if (!target && character && manager?.getPromptOrderForCharacter) {
        // Only the actual global list is evidence of a host fallback. Equal
        // contents (in particular, two empty arrays) are not sufficient.
        const shared = orders.find(row => sameId(row?.character_id, globalId));
        if (shared && manager.getPromptOrderForCharacter(selected ?? { id }) === shared.order) target = shared;
    }
    if (!Array.isArray(target?.order)) return {};
    return { scopeId: target.character_id, global: !character || sameId(target.character_id, globalId) };
}

function validOrder(prompts, orders) {
    const flag = value => value === undefined || typeof value === 'boolean';
    return Array.isArray(prompts) && prompts.every(p => object(p) && flag(p.enabled) && flag(p.marker) &&
        (p.content == null || typeof p.content === 'string') && (p.name == null || typeof p.name === 'string')) &&
        unique(prompts.map(p => p.identifier)) && Array.isArray(orders) && unique(orders.map(s => s?.character_id)) &&
        orders.every(s => Array.isArray(s.order) && s.order.every(r => isId(r?.identifier) && flag(r.enabled)));
}

function sameSequence(a, b) {
    return sameValue(a?.prompts, b.prompts) && sameValue(a?.prompt_order, b.prompt_order);
}

function readHost(ctx, openai) {
    const manager = ctx.getPresetManager?.('openai');
    const { presets, preset_names: indices, settings } = manager?.getPresetList?.() ?? {};
    const live = ctx.chatCompletionSettings ?? settings ?? openai?.oai_settings ?? {};
    const selected = manager?.getSelectedPresetName?.();
    const name = selected ?? live.preset_settings_openai;
    const index = text(name) && indices && Object.hasOwn(indices, name) ? indices[name] : undefined;
    const registered = Array.isArray(presets) && isId(index) && /^(0|[1-9]\d*)$/.test(index) &&
        Object.hasOwn(presets, index) ? presets[index] : null;
    const source = !Object.hasOwn(live, 'extensions') && registered && sameSequence(registered, live) ? registered : live;
    const ui = metadata(source);
    const { scopeId, global } = targetScope(ctx, openai?.promptManager, live.prompt_order);
    let reason = '';
    if (ctx.mainApi !== undefined && ctx.mainApi !== 'openai') reason = 'drawerApi';
    else if (!text(name) || (live.preset_settings_openai !== undefined && live.preset_settings_openai !== name)) reason = 'preset-dirty';
    else if (!isId(scopeId)) reason = 'drawerScopeMissing';
    else if (!object(registered) || Object.values(indices).filter(i => String(i) === String(index)).length !== 1 ||
        !validOrder(live.prompts, live.prompt_order)) reason = 'drawerUnavailable';
    else reason = configError(ui);
    const facts = {
        name, index, scopeId, global, reason, mainApi: ctx.mainApi, workId: workScope(ctx), profileId: idKey(ctx.profileId),
        characterId: idKey(ctx.characterId), groupId: idKey(ctx.groupId), chatId: idKey(ctx.getCurrentChatId?.() ?? ctx.chatId),
        prompts: live.prompts, prompt_order: live.prompt_order, ui,
    };
    return { facts, live, presets };
}

// Bind the first occurrence only. All actions (including exclusive groups)
// are planned against the draft and checked in full before changing any bit.
function createDraft(facts, readOnlyReason) {
    const { prompts, prompt_order: orders, scopeId, ui } = facts;
    const reason = readOnlyReason || facts.reason;
    const scope = configError(ui) ? undefined : ui?.scopes.find(row => sameId(row.scopeId, scopeId));
    const allowed = scope && new Set(scope.toggleableIdentifiers.map(String));
    const definitions = new Map(), rows = new Map(), staged = new Map(), groups = [], exclusive = new Map();
    if (validOrder(prompts, orders)) {
        for (const prompt of prompts) definitions.set(String(prompt.identifier), prompt);
        const target = orders.find(s => sameId(s.character_id, scopeId));
        for (const row of target?.order ?? []) {
            const key = String(row.identifier);
            if (rows.has(key)) continue;
            const p = definitions.get(key);
            const separator = !!p && isSeparator(p);
            const blocked = !p ? 'drawerMissing' : separator || isMarker(p) ? 'drawerFixed' :
                allowed && !allowed.has(key) ? 'drawerRestricted' : '';
            rows.set(key, { id: key, name: p?.name || key, separator, blocked, enabled: row.enabled ?? p?.enabled ?? true });
        }
    }
    const lookup = id => rows.get(String(id)) ?? { id: String(id), name: String(id), blocked: 'drawerMissing', enabled: false };
    if (scope) {
        const used = new Set();
        for (const group of scope.groups) {
            const items = group.members.map(lookup);
            groups.push({ name: group.name, exclusive: group.exclusive, items });
            for (const item of items) {
                used.add(item.id);
                if (group.exclusive) exclusive.set(item.id, items);
            }
        }
        const others = [...allowed].filter(id => !used.has(id)).map(lookup);
        if (others.length) groups.push({ title: 'drawerOther', items: others });
    } else {
        for (const item of rows.values()) {
            if (item.separator) groups.push({ name: item.name, items: [] });
            else {
                if (!groups.length) groups.push({ title: 'drawerBlocks', items: [] });
                groups.at(-1).items.push(item);
            }
        }
    }
    const enabled = item => staged.get(item.id) ?? item.enabled;
    function plan(enable, disable) {
        if (reason) fail(reason);
        const changes = new Map();
        function set(id, value) {
            const item = lookup(id);
            if (item.blocked) fail(item.blocked);
            changes.set(item.id, value);
        }
        for (const id of enable) set(id, true);
        for (const id of disable) set(id, false);
        for (const id of enable) {
            for (const peer of exclusive.get(String(id)) ?? []) {
                if (sameId(peer.id, id)) continue;
                if (changes.get(peer.id)) fail('drawerConflict');
                if (peer.blocked) fail(peer.blocked);
                if (enabled(peer)) set(peer.id, false);
            }
        }
        return changes;
    }
    function apply(changes) {
        for (const [key, value] of changes) {
            if (value === rows.get(key).enabled) staged.delete(key);
            else staged.set(key, value);
        }
    }
    function blocked(enable, disable) {
        try { plan(enable, disable); return ''; }
        catch (error) { return error.code || 'drawerInvalid'; }
    }
    return {
        name: facts.name, scopeId, global: facts.global, reason, groups, modes: scope?.presets ?? [], staged, lookup, enabled,
        toggleReason: item => item.blocked || reason || (enabled(item) ? '' : blocked([item.id], [])),
        modeReason: mode => blocked(mode.enable, mode.disable),
        toggle(id, on) {
            if (typeof on !== 'boolean' || !isId(id)) fail('drawerInvalid');
            apply(on ? plan([id], []) : plan([], [id]));
        },
        mode(id) {
            const mode = scope?.presets.find(p => sameId(p.id, id));
            if (!mode) fail('drawerInvalid');
            apply(plan(mode.enable, mode.disable));
        },
    };
}

// Link the deadline and the feature lifetime. A late response must never
// reach a replacement mount, even when the request ignores its signal.
async function request(ctx, scope, url, body, timeout) {
    if (!ctx.getRequestHeaders) fail('drawerUnavailable');
    const controller = new AbortController();
    let timer, abort;
    const interrupted = new Promise((_, reject) => {
        abort = () => {
            reject(new DOMException('Interrupted', scope.isActive() ? 'TimeoutError' : 'AbortError'));
            controller.abort();
        };
        timer = setTimeout(abort, timeout);
        scope.signal.addEventListener('abort', abort, { once: true });
    });
    async function send() {
        const response = await fetch(url, {
            method: 'POST', headers: ctx.getRequestHeaders(), cache: 'no-store', redirect: 'error',
            body: JSON.stringify(body), signal: controller.signal,
        });
        if (response.status === 413) fail('payload-too-large');
        if (!response.ok) fail('request-failed');
        const result = await response.json();
        if (!result || result.error || result.ok === false) fail('request-failed');
        return result;
    }
    try { return await Promise.race([send(), interrupted]); }
    finally {
        clearTimeout(timer);
        scope.signal.removeEventListener('abort', abort);
    }
}

async function readDisk(ctx, scope, name, timeout) {
    const { openai_setting_names: names, openai_settings: presets } =
        await request(ctx, scope, '/api/settings/get', {}, timeout);
    const fold = s => s.normalize('NFC').toLowerCase();
    if (!Array.isArray(names) || !Array.isArray(presets) || names.length !== presets.length ||
        !names.every(text) || names.filter(n => fold(n) === fold(name)).length !== 1 || !names.includes(name)) fail('preset-dirty');
    const data = presets[names.indexOf(name)];
    try { return typeof data === 'string' ? JSON.parse(data) : data; }
    catch { fail('preset-dirty'); }
}

async function writeDisk(ctx, scope, name, before, after, timeout, readback) {
    let timedOut = false;
    try {
        const result = await request(ctx, scope, '/api/presets/save', { apiId: 'openai', name, preset: after }, timeout);
        if (result.name !== name) fail('save-unconfirmed');
    } catch (error) {
        if (error.code === 'payload-too-large' || error.code === 'save-unconfirmed') throw error;
        timedOut = ['TimeoutError', 'AbortError'].includes(error.name);
        if (!timedOut && error.code === 'request-failed') throw error;
    }
    // Never replay the POST. A lost response is recoverable only by reading
    // the complete preset back from the server, including unknown fields.
    if (!scope.isActive()) fail('stale');
    let saved;
    try { saved = await readDisk(ctx, scope, name, readback); }
    catch { fail('save-unconfirmed'); }
    if (sameValue(saved, after)) return;
    if (timedOut && sameValue(saved, before)) fail('request-timeout');
    fail('save-unconfirmed');
}

function orderOf(preset, id) {
    return preset.prompt_order.find(s => sameId(s.character_id, id)).order;
}

function prepareSave(disk, baseline, staged) {
    if (!sameSequence(disk, baseline) || !sameValue(metadata(disk), baseline.ui)) fail('preset-dirty');
    const afterDisk = structuredClone(disk), remaining = new Map(staged), edits = [];
    orderOf(afterDisk, baseline.scopeId).forEach((row, index) => {
        const key = String(row.identifier);
        if (!remaining.has(key)) return;
        row.enabled = remaining.get(key);
        remaining.delete(key);
        edits.push(index);
    });
    if (remaining.size || !edits.length) fail('preset-dirty');
    return { beforeDisk: disk, afterDisk, edits };
}

function synchronize({ live, presets, facts }, disk, edits) {
    const order = orderOf(live, facts.scopeId), source = orderOf(disk, facts.scopeId);
    for (const index of edits) {
        if (Object.hasOwn(source[index], 'enabled')) order[index].enabled = source[index].enabled;
        else delete order[index].enabled; // Undo also restores inherited defaults.
    }
    presets[facts.index] = structuredClone(disk);
}

// A session survives closing the dialog, but never a change of work. Keep
// the disk original only in memory for the single verified undo.
export function createPresetSession(options, changed = () => {}) {
    const { getContext, openai, host = {}, scope = createScope(), activity = {}, active = scope.isActive,
        readOnly = false, reason, canWrite = () => !readOnly, commitWrite = () => true,
        requestTimeout = 30000, readbackTimeout = 10000 } = options;
    let denied = readOnly ? reason || 'owner-conflict' : '';
    let baseline, draft, undoRecord, writing, syncing = false, confirming = false, notice = '';

    function current() {
        try { return readHost(getContext(), openai); }
        catch { return { facts: { reason: 'drawerUnavailable' } }; }
    }
    function reset(code = '') {
        undoRecord = null;
        confirming = false;
        notice = code;
        try { baseline = structuredClone(current().facts); }
        catch { baseline = { reason: 'drawerUnavailable' }; }
        draft = createDraft(baseline, denied);
    }
    function invalidate(code) {
        reset(code);
        changed();
    }
    function check() {
        if (!scope.isActive()) return false;
        if (!draft) reset();
        if (!active() || !sameValue(current().facts, baseline)) {
            invalidate('drawerChanged');
            return false;
        }
        if (!draft.reason && !canWrite()) {
            if (scope.isActive()) {
                denied = 'cross-tab-stale';
                invalidate('');
            }
            return false;
        }
        return true;
    }
    function edit(fn) {
        if (writing || !check() || draft.reason) return;
        notice = '';
        confirming = false;
        try { fn(); }
        catch (error) { notice = error.code || 'drawerInvalid'; }
        changed();
    }
    function guard(expected) {
        if (!active() || baseline !== expected || !canWrite()) fail('drawerChanged');
        const ctx = getContext(), state = readHost(ctx, openai);
        if (!sameValue(state.facts, expected)) fail('drawerChanged');
        if (activity.story || activity.packImport || isHostGenerating(ctx, host.legacy) ||
            isHostSaving(ctx, host.legacy)) fail('drawerBusy');
        if (openai?.isCustomConnectionTransition?.()) fail('connection-transition');
        return { ctx, state };
    }
    function release() {
        if (activity.presetDrawer === scope) delete activity.presetDrawer;
    }
    async function refreshHost(ctx) {
        const written = baseline;
        try {
            syncing = true;
            const saved = ctx.saveSettingsDebounced?.();
            syncing = false;
            if (saved?.then) await saved;
            if (!active() || written !== baseline) return;
            await openai?.promptManager?.render?.(false);
        } catch {
            // The disk and live values were verified. A failed repaint must
            // not replay the write or discard a still-valid undo.
            if (scope.isActive() && written === baseline) notice = 'refresh-failed';
        } finally { syncing = false; }
        if (scope.isActive() && written === baseline) check();
    }
    async function persist(undo) {
        if (writing || !check() || draft.reason) return;
        if (undo ? !undoRecord || draft.staged.size : !confirming || !draft.staged.size) return;
        const expected = undo ? undoRecord.after : baseline;
        const { name } = expected;
        const operation = {};
        writing = operation;
        activity.presetDrawer = scope;
        confirming = false;
        notice = 'drawerSaving';
        changed();
        let afterWriteError;
        try {
            const { ctx } = guard(expected);
            const disk = await readDisk(ctx, scope, name, readbackTimeout);
            const before = guard(expected);
            const record = undo ? undoRecord : prepareSave(disk, expected, draft.staged);
            if (undo && (!record || !sameValue(disk, record.afterDisk))) fail('preset-dirty');
            const next = operation.next = undo ? record.beforeDisk : record.afterDisk;
            await writeDisk(before.ctx, scope, name, disk, next, requestTimeout, readbackTimeout);
            afterWriteError = 'preset-changed';
            const { state, ctx: latest } = guard(expected);
            afterWriteError = 'refresh-failed';
            synchronize(state, next, record.edits);
            if (!commitWrite()) fail('cross-tab-stale');
            reset(undo ? 'drawerUndone' : 'drawerSaved');
            if (!sameValue(baseline, { ...expected, prompt_order: next.prompt_order }) ||
                !sameValue(state.presets[expected.index], next)) fail('refresh-failed');
            if (!undo) undoRecord = { ...record, after: baseline };
            await refreshHost(latest);
        } catch (error) {
            if (!scope.isActive()) return;
            const code = afterWriteError || (typeof error.code === 'string' ? error.code : 'request-failed');
            if (afterWriteError || ['drawerChanged', 'preset-dirty', 'save-unconfirmed', 'cross-tab-stale'].includes(code)) reset(code);
            else notice = code;
        } finally {
            writing = null;
            release();
            if (scope.isActive()) changed();
        }
    }

    const { eventSource: bus, eventTypes: events = {} } = getContext();
    function switched() {
        if (draft) invalidate('drawerChanged');
    }
    for (const name of ['CHAT_CHANGED', 'OAI_PRESET_CHANGED_BEFORE', 'OAI_PRESET_CHANGED_AFTER', 'PRESET_CHANGED',
        'SETTINGS_LOADED', 'MAIN_API_CHANGED']) scope.onBus(bus, events[name], switched);
    scope.onBus(bus, events.OAI_PRESET_SAVED, event => {
        if (syncing || (writing?.next && event?.presetName === baseline.name && sameValue(event.data, writing.next))) return;
        switched();
    });
    scope.onBus(bus, events.SETTINGS_UPDATED, () => { if (draft && !syncing) check(); });
    scope.onDom(globalThis.document, 'change', event => {
        if (event.target?.id === 'settings_preset_openai') switched();
    }, true);
    scope.trackCleanup(() => {
        release();
        baseline = draft = undoRecord = null;
    });
    return {
        get draft() { return draft; },
        get notice() { return notice; },
        get confirming() { return confirming; },
        get busy() { return !!writing; },
        get canUndo() { return !!undoRecord && !draft.staged.size && !writing; },
        check,
        toggle: (id, on) => edit(() => draft.toggle(id, on)),
        mode: id => edit(() => draft.mode(id)),
        discard: () => edit(() => draft.staged.clear()),
        review: () => edit(() => { confirming = draft.staged.size > 0; }),
        cancel() { confirming = false; changed(); },
        save: () => persist(false),
        undo: () => persist(true),
        dispose: scope.dispose,
    };
}

function node(tag, className, value) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (value !== undefined) el.textContent = value;
    return el;
}
function authored(value) {
    const el = node('bdi', '', value);
    el.dataset.noTranslate = '';
    return el;
}
function button(action, key) {
    const el = node('button', 'menu_button', label(key));
    el.type = 'button';
    el.dataset.action = action;
    return el;
}
function icon(name) {
    const el = node('i', 'fa-solid ' + name);
    el.setAttribute('aria-hidden', 'true');
    return el;
}

export function mountPresetDrawer(options) {
    const scope = options.scope ?? createScope();
    const id = 'quilvori-preset-drawer';
    const dialog = node('dialog');
    dialog.id = id;
    dialog.setAttribute('aria-labelledby', id + '-title');
    const heading = node('h3', '', label('presetDrawer'));
    heading.id = id + '-title';
    const header = node('header'), target = node('div', 'qs-preset-target');
    const close = button('close', 'packClose');
    header.append(icon('fa-sliders'), heading, close);
    const note = node('div', 'qs-preset-notice'), status = node('div', 'qs-preset-status');
    status.setAttribute('role', 'status');
    const tools = node('div', 'qs-preset-tools'), search = node('input', 'text_pole');
    search.type = 'search';
    search.placeholder = label('drawerSearch');
    search.setAttribute('aria-label', search.placeholder);
    tools.append(search, button('expand', 'drawerExpand'), button('collapse', 'drawerCollapse'));
    const body = node('div', 'qs-preset-body'), summary = node('div', 'qs-preset-summary'), footer = node('footer');
    dialog.append(header, target, note, status, tools, body, summary, footer);
    let rendered;
    const session = createPresetSession({ ...options, scope }, paint);

    function renderGroups(draft, expanded) {
        if (draft.modes.length) {
            const modes = node('section', 'qs-preset-modes');
            modes.append(node('strong', '', label('drawerModes')));
            const blocked = node('details', 'qs-preset-blocked');
            const blockedTitle = node('summary', '', label('drawerBlockedModes'));
            blocked.append(blockedTitle);
            for (const mode of draft.modes) {
                const choice = button('mode', 'drawerModes');
                choice.replaceChildren(authored(mode.name));
                choice.dataset.mode = mode.id;
                const reason = draft.modeReason(mode);
                choice.disabled = session.busy || !!reason;
                if (reason && !draft.reason) {
                    choice.append(node('small', '', label(reason)));
                    blocked.append(choice);
                } else modes.append(choice);
            }
            body.append(modes);
            if (blocked.childElementCount > 1) {
                blockedTitle.append(' · ' + (blocked.childElementCount - 1));
                blocked.open = expanded.get('blocked') ?? false;
                body.append(blocked);
            }
        }
        const query = search.value.trim().toLocaleLowerCase();
        let visible = 0;
        draft.groups.forEach((group, i) => {
            const title = group.title ? label(group.title) : group.name;
            const matches = name => name.toLocaleLowerCase().includes(query);
            const items = !query || matches(title) ? group.items : group.items.filter(item => matches(item.name));
            if (!items.length && (query || !group.name)) return;
            visible += items.length;
            const panel = node('details'), head = node('summary');
            panel.dataset.group = i;
            panel.open = expanded.get(String(i)) ?? (!!query || i === 0);
            head.append(group.title ? node('span', '', title) : authored(title));
            if (group.exclusive) head.append(node('small', 'qs-preset-badge', label('drawerExclusive')));
            head.append(node('small', 'qs-preset-count', items.filter(draft.enabled).length + ' / ' + items.length));
            panel.append(head);
            for (const item of items) {
                const row = node('label', 'qs-preset-row'), check = node('input');
                check.type = 'checkbox';
                check.setAttribute('role', 'switch');
                check.dataset.block = item.id;
                check.checked = draft.enabled(item);
                const reason = draft.toggleReason(item);
                check.disabled = session.busy || !!reason;
                row.append(check, authored(item.name));
                if (reason && reason !== draft.reason) row.append(node('small', '', label(reason)));
                else if (draft.staged.has(item.id)) row.append(node('small', 'qs-preset-badge', label('drawerPending')));
                panel.append(row);
            }
            body.append(panel);
        });
        if (!visible && !draft.reason) body.append(node('p', '', label('drawerEmpty')));
    }
    function changes(draft) {
        const list = node('ul');
        for (const [key, on] of draft.staged) {
            const item = node('li');
            item.append(node('strong', '', label(on ? 'packOn' : 'packOff')), authored(draft.lookup(key).name));
            list.append(item);
        }
        return list;
    }
    function paint() {
        if (!scope.isActive() || !dialog.open) return;
        const draft = session.draft, confirm = session.confirming;
        const previous = document.activeElement;
        const key = previous?.dataset;
        const same = rendered === draft;
        const expanded = new Map();
        if (same) {
            for (const group of body.querySelectorAll('details')) expanded.set(group.dataset.group ?? 'blocked', group.open);
        } else search.value = '';
        rendered = draft;
        const scroll = same && !confirm ? body.scrollTop : 0;
        target.replaceChildren();
        if (text(draft.name)) target.append(authored(draft.name));
        if (isId(draft.scopeId)) {
            const badge = node('span', 'qs-preset-badge', label(draft.global ? 'drawerGlobal' : 'drawerCharacter'));
            badge.append(' · ', authored(draft.scopeId));
            target.append(badge);
        }
        note.textContent = label(draft.reason || (confirm ? (draft.global ? 'drawerGlobalHint' : 'drawerCharacterHint') : 'drawerStaging'));
        note.classList.toggle('qs-preset-warning', !!draft.reason || confirm);
        status.dataset.state = session.notice;
        status.textContent = session.notice ? label(session.notice === 'payload-too-large' ? 'drawerLarge' : session.notice) : '';
        tools.hidden = confirm;
        close.disabled = search.disabled = session.busy;
        body.replaceChildren();
        summary.replaceChildren();
        footer.replaceChildren();
        const count = draft.staged.size;
        const total = node('strong', '', label('drawerChanges') + ' · ' + count);
        if (confirm) {
            body.append(total, changes(draft), node('p', '', label('drawerOnly')));
            footer.append(button('cancel', 'drawerCancel'), button('confirm', 'drawerConfirm'));
        } else {
            renderGroups(draft, expanded);
            if (count) summary.append(total, changes(draft));
            const undo = button('undo', 'drawerUndo'), discard = button('discard', 'drawerDiscard');
            const review = button('review', 'drawerReview');
            undo.disabled = !!draft.reason || !session.canUndo;
            discard.disabled = review.disabled = session.busy || !count || !!draft.reason;
            footer.append(undo, discard, review);
        }
        body.scrollTop = scroll;
        if (confirm) footer.firstElementChild.focus();
        else if (!session.busy && key) {
            const control = [...dialog.querySelectorAll('[data-block], [data-mode]')].find(el =>
                (key.block !== undefined && el.dataset.block === key.block) || (key.mode !== undefined && el.dataset.mode === key.mode));
            if (control) control.focus({ preventScroll: true });
            else if (key.action === 'cancel') footer.lastElementChild.focus();
        }
    }
    function open() {
        if (dialog.open) return;
        session.check();
        if (!scope.isActive()) return;
        document.body.append(dialog);
        dialog.showModal();
        paint();
        search.focus();
    }
    scope.onDom(search, 'input', () => {
        if (!session.check()) return;
        paint();
        for (const panel of body.querySelectorAll('details[data-group]')) panel.open = true;
    });
    scope.onDom(dialog, 'change', event => {
        const input = event.target;
        if (input.dataset.block !== undefined && !input.disabled) session.toggle(input.dataset.block, input.checked);
    });
    scope.onDom(dialog, 'click', event => {
        if (event.target.closest('summary') && !session.check()) event.preventDefault();
        const control = event.target.closest('button');
        if (!control || control.disabled || session.busy) return;
        const action = control.dataset.action;
        if (action === 'close') dialog.close();
        else if (action === 'expand' || action === 'collapse') {
            if (session.check()) for (const group of body.querySelectorAll('details')) group.open = action === 'expand';
        } else if (action === 'mode') session.mode(control.dataset.mode);
        else if (action === 'review') session.review();
        else if (action === 'cancel' && session.check()) session.cancel();
        else if (action === 'discard') session.discard();
        else if (action === 'confirm') return session.save();
        else if (action === 'undo') return session.undo();
    });
    scope.onDom(dialog, 'cancel', event => { if (session.busy) event.preventDefault(); });
    scope.onDom(dialog, 'close', () => {
        if (dialog.open) return;
        session.cancel();
        dialog.remove();
    });
    scope.trackCleanup(() => {
        if (dialog.open) dialog.close();
        dialog.remove();
    });

    const settings = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (settings) {
        const entry = scope.trackNode(button('open', 'presetDrawer'));
        entry.id = id + '-settings';
        entry.prepend(icon('fa-sliders'));
        scope.onDom(entry, 'click', open);
        settings.append(entry);
    }
    const menu = document.getElementById('extensionsMenu');
    if (menu) {
        const wand = scope.trackNode(node('div', 'list-group-item flex-container flexGap5'));
        wand.id = id + '-wand';
        wand.tabIndex = 0;
        wand.setAttribute('role', 'button');
        wand.setAttribute('aria-haspopup', 'dialog');
        wand.append(icon('fa-sliders extensionsMenuExtensionButton'), node('span', '', label('presetDrawer')));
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
