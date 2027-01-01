// One lifetime per installation or feature mount. An event emitter can still
// call a removed listener from the copy it took before dispatch.
export const PROTOCOL_VERSION = 1;
let generation = 0;
const noop = () => {};
const present = id => id !== undefined && id !== null && id !== '';
const sameId = (a, b) => present(a) && present(b) && String(a) === String(b);

export function createScope() {
    const controller = new AbortController(), { signal } = controller;
    const cleanups = new Set();
    const isActive = () => !signal.aborted;
    function trackCleanup(fn) {
        const remove = () => {
            if (!cleanups.delete(remove)) return;
            try { fn(); } catch { /* Keep releasing independent resources. */ }
        };
        cleanups.add(remove);
        if (signal.aborted) remove();
        return remove;
    }
    function guard(fn) {
        return function (...args) {
            if (signal.aborted) return;
            const result = fn.apply(this, args);
            if (result?.then) return result.then(value => isActive() ? value : undefined, error => {
                if (isActive()) throw error;
            });
            if (isActive()) return result;
        };
    }
    function onBus(bus, event, handler, mode = 'on') {
        if (!isActive() || !bus || !present(event)) return noop;
        const callback = guard(handler);
        const remove = trackCleanup(() => (bus.removeListener ?? bus.off)?.call(bus, event, callback));
        (bus[mode] ?? bus.on).call(bus, event, callback);
        return remove;
    }
    function onDom(target, type, handler, options) {
        if (!isActive() || !target?.addEventListener) return noop;
        const callback = guard(handler);
        target.addEventListener(type, callback, options);
        return trackCleanup(() => target.removeEventListener(type, callback, options));
    }
    function timeout(fn, delay) {
        if (!isActive()) return;
        const id = setTimeout(guard(() => { cancel(); return fn(); }), delay);
        const cancel = trackCleanup(() => clearTimeout(id));
        return id;
    }
    function interval(fn, delay) {
        if (!isActive()) return;
        const id = setInterval(guard(fn), delay);
        trackCleanup(() => clearInterval(id));
        return id;
    }
    function dispose() {
        if (!isActive()) return;
        controller.abort();
        for (const remove of [...cleanups].reverse()) remove();
    }
    const scope = {
        generation: ++generation, signal, guard, isActive, trackCleanup, onBus, onDom, dispose,
        setTimeout: timeout, setInterval: interval,
        observe(observer) { trackCleanup(() => observer.disconnect()); return observer; },
        trackNode(node) { trackCleanup(() => node.remove()); return node; },
        whenAppReady: (bus, events, fn) => whenAppReady(bus, events, fn, scope),
    };
    return scope;
}

export function whenAppReady(bus, events, fn, scope = createScope()) {
    const event = events?.APP_READY;
    let done = false, remove = noop;
    const ready = scope.guard(() => {
        if (done) return;
        done = true;
        remove();
        return fn();
    });
    if (!event || bus?.autoFireLastArgs?.has?.(event) || bus?.isReady === true) ready();
    else {
        remove = scope.onBus(bus, event, ready);
        if (done) remove(); // Some older emitters replay synchronously in on().
    }
    return remove;
}

export function isHostGenerating(ctx, legacy) {
    const generating = ctx?.isGenerating;
    const active = generating === undefined ? legacy?.isGenerating?.() :
        typeof generating === 'function' ? generating.call(ctx) : generating === true;
    return Boolean(active || legacy?.is_send_press === true || globalThis.document?.body?.hasAttribute?.('data-generating'));
}

export function isHostSaving(ctx, legacy) {
    return (ctx?.isChatSaving ?? legacy?.isChatSaving) === true;
}

function character(ctx) {
    const id = ctx.characterId;
    if (!present(id) || present(ctx.groupId)) return;
    return ctx.characters?.[id] ?? ctx.characters?.find?.(row => sameId(row?.id, id));
}

export function workScope(ctx) {
    if (present(ctx.groupId)) return 'group:' + ctx.groupId;
    const avatar = character(ctx)?.avatar;
    return present(avatar) ? 'character:' + avatar : 'global';
}

function identity(ctx, host) {
    const profile = host.getProfileId?.(ctx) ?? ctx.profileId ?? ctx.currentUser?.handle ?? ctx.user?.handle ?? ctx.userId;
    return { profileId: present(profile) ? String(profile) : 'default-user', workId: workScope(ctx) };
}

function names(list) {
    return Object.freeze((Array.isArray(list) ? list : []).map(row => row?.name ?? row).filter(name => typeof name === 'string'));
}

function hostFacts(ctx, host) {
    const card = character(ctx), settings = ctx.extensionSettings;
    const allowed = settings?.character_allowed_regex ?? [];
    const manager = ctx.getPresetManager?.('openai');
    const chatId = ctx.getCurrentChatId?.() ?? ctx.chatId;
    const preset = manager?.getSelectedPresetName?.() || ctx.chatCompletionSettings?.preset_settings_openai;
    const world = card?.data?.extensions?.world ?? card?.extensions?.world;
    return Object.freeze({
        ...identity(ctx, host), isGroup: present(ctx.groupId),
        chatId: typeof chatId === 'string' || typeof chatId === 'number' ? chatId : null,
        isGenerating: isHostGenerating(ctx, host.legacy), isChatSaving: isHostSaving(ctx, host.legacy),
        activePreset: typeof preset === 'string' ? preset : '',
        disabledExtensions: names(settings?.disabledExtensions),
        installedExtensions: names(host.getExtensionNames?.() ?? ctx.extensionNames ?? ctx.installedExtensions),
        characterRegexAllowed: !!card && allowed.some?.(id => sameId(id, card.avatar) || sameId(id, ctx.characterId)) === true,
        worldBook: typeof world === 'string' ? world : '',
        quickReplySets: names((ctx.quickReplyApi ?? globalThis.quickReplyApi)?.listSets?.()),
    });
}

// Stable opaque storage keys avoid putting account handles or avatar names
// into browser storage. The collision-free JSON tuple stays in memory.
function versionKey(tuple) {
    let a = 2166136261, b = 5381;
    for (let i = 0; i < tuple.length; i++) {
        const unit = tuple.charCodeAt(i);
        a = Math.imul(a ^ unit, 16777619);
        b = Math.imul(b, 33) ^ unit;
    }
    return 'quilvori.companion.rev.' + (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
}

function browserStorage() {
    try { return globalThis.localStorage; } catch { return null; }
}

const unique = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
const readOnly = reason => Object.freeze({ status: 'read-only', reason });

export function createOwnershipHub(options = {}) {
    const { getContext = () => globalThis.SillyTavern?.getContext?.() ?? {}, storage = browserStorage(),
        window: target = globalThis.window, tabId = unique(), protocolVersion = PROTOCOL_VERSION } = options;
    const leases = new Map(), subscribers = new Set();
    let watch, closed = false;
    function notify(lease, reason) {
        const { profileId, workId, featureId, right } = lease;
        for (const fn of [...subscribers]) {
            try { fn({ profileId, workId, featureId, right, reason }); } catch { /* Isolate other companions. */ }
        }
    }
    function read(key) {
        try {
            const raw = storage?.getItem(key);
            if (raw == null) return { rev: 0, protocolVersion: 0 };
            const record = JSON.parse(raw);
            if (Number.isSafeInteger(record?.rev) && record.rev >= 1 &&
                Number.isSafeInteger(record.protocolVersion) && record.protocolVersion >= 1 &&
                typeof record.tabId === 'string' && record.tabId.length > 0) return record;
        } catch { /* Do not overwrite an unreadable revision. */ }
        return null;
    }
    function check(slot, record) {
        if (record?.protocolVersion > slot.lease.protocolVersion) return 'protocol-mismatch';
        // Clearing storage can restart the sequence below our last revision.
        if (!record || record.rev !== slot.rev || record.tabId !== slot.tabId) return 'cross-tab-stale';
        return 'granted';
    }
    function invalidate(slot, reason) {
        if (!slot.reason) {
            slot.reason = reason;
            notify(slot.lease, reason);
        }
        return slot.reason;
    }
    function watchStorage() {
        if (watch || !storage) return;
        watch = createScope();
        watch.onDom(target, 'storage', event => {
            if (event.storageArea && event.storageArea !== storage) return;
            for (const slot of [...leases.values()]) {
                if (slot.lease.right !== 'write' || (event.key !== null && slot.key !== event.key)) continue;
                const status = check(slot, read(slot.key));
                if (status !== 'granted') invalidate(slot, status);
            }
        });
    }
    function acquire({ profileId, workId, featureId, right, ownerId = unique(), protocolVersion: version = protocolVersion }) {
        if (closed || ![profileId, workId, featureId].every(present) || !['display', 'write'].includes(right) ||
            !Number.isSafeInteger(version) || version < 1) return readOnly('protocol-mismatch');
        const tuple = JSON.stringify([String(profileId), String(workId), String(featureId)]);
        const id = tuple + right;
        const occupant = leases.get(id)?.lease;
        if (occupant) return readOnly(occupant.protocolVersion === version ? 'owner-conflict' : 'protocol-mismatch');
        const key = versionKey(tuple);
        const record = right === 'write' ? read(key) : { rev: 0 };
        if (!record) return readOnly('cross-tab-stale');
        if (record.protocolVersion > version) return readOnly('protocol-mismatch');
        const lease = Object.freeze({ id, profileId: String(profileId), workId: String(workId), featureId: String(featureId),
            right, ownerId, protocolVersion: version, status: 'granted', token: unique() });
        leases.set(id, { lease, key, rev: record.rev, tabId: record.tabId });
        if (right === 'write') watchStorage();
        return lease;
    }
    function release(lease) {
        if (!lease || leases.get(lease.id)?.lease !== lease) return false;
        leases.delete(lease.id);
        if (watch && ![...leases.values()].some(slot => slot.lease.right === 'write')) {
            watch.dispose();
            watch = null;
        }
        notify(lease, 'released');
        return true;
    }
    function verifyWriteVersion(lease) {
        const slot = leases.get(lease?.id);
        if (!slot || slot.lease !== lease || lease.right !== 'write') return 'owner-conflict';
        if (slot.reason) return slot.reason;
        // Without storage, only the same-page lease can be verified.
        if (!storage) return 'granted';
        const status = check(slot, read(slot.key));
        return status === 'granted' ? status : invalidate(slot, status);
    }
    function commitWriteVersion(lease) {
        const status = verifyWriteVersion(lease);
        if (status !== 'granted' || !storage) return status;
        const slot = leases.get(lease.id);
        const record = { rev: slot.rev + 1, tabId, ownerId: lease.ownerId, protocolVersion: lease.protocolVersion, updatedAt: Date.now() };
        try { storage.setItem(slot.key, JSON.stringify(record)); }
        catch { return invalidate(slot, 'cross-tab-stale'); }
        slot.rev = record.rev;
        slot.tabId = tabId;
        return 'granted';
    }
    const hub = Object.freeze({
        protocolVersion, acquire, release, verifyWriteVersion, commitWriteVersion,
        getHostFacts: () => hostFacts(getContext(), options),
        get activeLeases() { return leases.size; },
        subscribe(fn) { if (!closed) subscribers.add(fn); return () => subscribers.delete(fn); },
        dispose() {
            closed = true;
            watch?.dispose();
            watch = null;
            leases.clear();
            subscribers.clear();
            if (globalThis.QuilvoriCompanionHub === hub) delete globalThis.QuilvoriCompanionHub;
        },
    });
    return hub;
}

export function sharedHub(options) {
    return globalThis.QuilvoriCompanionHub ??= createOwnershipHub(options);
}

// The shell owns settings and work changes. Each feature owns its imports,
// listeners and UI, with a fresh scope even when re-entering the same work.
export function createRuntime(options = {}) {
    const { getContext = () => globalThis.SillyTavern.getContext(), modules = {}, ownerId = unique(),
        protocolVersion = PROTOCOL_VERSION } = options;
    const slots = new Map(), listeners = new Set();
    let root, hub, host, current, drawer;
    let ready = Promise.resolve();
    // A second installation may have changed the preference since mount.
    const enabled = id => (options.moduleSettings ?? getContext().extensionSettings?.quilvoriStory?.modules)?.[id] !== false;
    const state = id => {
        const slot = slots.get(id);
        return { enabled: enabled(id), status: slot?.status ?? (enabled(id) ? 'inactive' : 'disabled'), reason: slot?.reason };
    };
    function publish() {
        for (const fn of listeners) fn();
    }
    function trackReady(task) {
        ready = Promise.all([ready, task]).then(noop);
    }
    function schedule(fn) {
        // Include renegotiations in ready even before their microtask runs.
        trackReady(Promise.resolve().then(root.guard(fn)));
    }
    function stop(id, slot = slots.get(id)) {
        if (!slot) return;
        if (slots.get(id) === slot) slots.delete(id);
        slot.scope.dispose();
        hub.release(slot.write);
        hub.release(slot.display);
    }
    function sameWork() {
        const next = identity(getContext(), host);
        return current?.profileId === next.profileId && current?.workId === next.workId;
    }
    function start(id) {
        const definition = modules[id];
        if (!root?.isActive() || !current || !enabled(id) || slots.has(id) || definition.supports?.(current) === false) return;
        const scope = createScope();
        // An import cannot be aborted. A stopped generation must not hold up
        // readiness of its replacement while the old import is still pending.
        const cancelled = new Promise(resolve => scope.trackCleanup(resolve));
        return Promise.race([mountFeature(id, definition, scope), cancelled]);
    }
    async function mountFeature(id, definition, scope) {
        const claim = { ...current, ownerId, protocolVersion, featureId: definition.featureId ?? id };
        const display = hub.acquire({ ...claim, right: 'display' });
        const slot = { scope, display, status: 'loading' };
        slots.set(id, slot);
        if (display.status !== 'granted') {
            slot.status = 'read-only';
            slot.reason = display.reason;
            publish();
            return;
        }
        const write = slot.write = hub.acquire({ ...claim, right: 'write' });
        const readOnly = write.status !== 'granted';
        slot.reason = write.reason;
        const active = () => scope.isActive() && sameWork();
        const canWrite = () => active() && !readOnly && hub.verifyWriteVersion(write) === 'granted';
        const commitWrite = () => active() && !readOnly && hub.commitWriteVersion(write) === 'granted';
        function keepMount() {
            if (!scope.isActive()) return false;
            if (sameWork()) return true;
            // ST may have changed the context before dispatching CHAT_CHANGED.
            stop(id, slot);
            publish();
            return false;
        }
        try {
            const mount = definition.load ? await definition.load(host) : definition.mount;
            if (!keepMount()) return;
            const mounted = mount({ scope, getContext, host, hub, readOnly, canWrite, commitWrite, active });
            const cleanup = mounted?.then ? await mounted : mounted;
            if (typeof cleanup === 'function') scope.trackCleanup(cleanup);
            if (!keepMount()) return;
            slot.status = readOnly ? 'read-only' : 'granted';
        } catch {
            if (!scope.isActive()) return;
            scope.dispose();
            slot.status = 'unavailable';
            slot.reason = 'moduleUnavailable';
            hub.release(write);
            hub.release(display);
        }
        publish();
    }
    function refreshWork() {
        if (sameWork()) {
            // ST can reload extension settings without a change of work.
            for (const id of [...slots.keys()]) if (!enabled(id)) stop(id);
            trackReady(Promise.all(Object.keys(modules).map(start)));
            publish();
            return ready;
        }
        for (const id of [...slots.keys()]) stop(id);
        const next = identity(getContext(), host);
        if (next.profileId !== current?.profileId) {
            drawer?.dispose();
            drawer = null;
        }
        current = next;
        ready = Promise.all(Object.keys(modules).map(start));
        mountSettings();
        publish();
        return ready;
    }
    function onChange(change) {
        if (change.profileId !== current?.profileId) return;
        if (change.featureId === 'companion-settings' && change.reason === 'released' && !drawer && options.mountSettings) {
            schedule(() => {
                mountSettings();
                if (drawer) return Promise.all(Object.keys(modules).map(start));
            });
        }
        if (change.workId !== current.workId) return;
        const work = current;
        for (const [id, definition] of Object.entries(modules)) {
            if (change.featureId !== (definition.featureId ?? id)) continue;
            const slot = slots.get(id);
            if (change.reason === 'released') {
                // A shared setting may have been switched off and back on by
                // another installation, leaving this standby without a slot.
                if (slot) {
                    if (slot.status === 'unavailable' || slot[change.right]?.status !== 'read-only') continue;
                } else if (!enabled(id) || definition.supports?.(work) === false) continue;
                schedule(() => {
                    if (current !== work || slots.get(id) !== slot || !sameWork()) return;
                    if (slot) stop(id);
                    return start(id);
                });
            } else if (change.right === 'write' && slot?.write?.status === 'granted') {
                // Keep this stale lease until an explicit re-enable or work
                // change. Re-acquiring here would silently accept a new rev.
                slot.status = 'read-only';
                slot.reason = change.reason;
                slot.scope.dispose();
                publish();
            }
        }
    }
    function mountSettings() {
        if (drawer || !options.mountSettings) return;
        const display = hub.acquire({ profileId: current.profileId, workId: 'global', featureId: 'companion-settings',
            ownerId, protocolVersion, right: 'display' });
        if (display.status !== 'granted') return;
        drawer = createScope();
        drawer.trackCleanup(() => hub.release(display));
        const cleanup = options.mountSettings(runtime);
        if (cleanup) drawer.trackCleanup(cleanup);
    }
    async function initialize(scope, ctx) {
        const loaded = options.loadHost ? await options.loadHost() : options.host ?? {};
        if (!scope.isActive()) return;
        host = loaded;
        hub = options.hub ?? sharedHub({ ...host, getContext });
        scope.trackCleanup(hub.subscribe(scope.guard(onChange)));
        for (const event of [ctx.eventTypes?.CHAT_CHANGED, ctx.eventTypes?.CHARACTER_EDITED, ctx.eventTypes?.SETTINGS_LOADED]) {
            scope.onBus(ctx.eventSource, event, refreshWork);
        }
        await refreshWork();
    }
    function mount() {
        if (root?.isActive()) return ready;
        const scope = root = createScope(), ctx = getContext();
        scope.onDom(globalThis.window, 'pagehide', dispose);
        scope.whenAppReady(ctx.eventSource, ctx.eventTypes, () => {
            ready = initialize(scope, ctx);
            return ready;
        });
        return ready;
    }
    function dispose() {
        if (!root?.isActive()) return;
        root.dispose();
        drawer?.dispose();
        drawer = null;
        for (const id of [...slots.keys()]) stop(id);
        listeners.clear();
        current = null;
    }
    function toggleModule(id, value) {
        if (!root?.isActive() || !current || !Object.hasOwn(modules, id)) return;
        if (enabled(id) === value) return value ? ready : undefined;
        const ctx = getContext();
        let settings = options.moduleSettings;
        if (!settings) {
            const config = (ctx.extensionSettings ??= {}).quilvoriStory ??= {};
            settings = config.modules ??= {};
        }
        settings[id] = value;
        if (value) trackReady(start(id));
        else stop(id);
        publish();
        if (options.saveModuleSettings) options.saveModuleSettings(settings);
        else ctx.saveSettingsDebounced?.();
        if (value) return ready;
    }
    const runtime = {
        mount, dispose, state, toggleModule,
        enableModule: id => toggleModule(id, true),
        disableModule: id => toggleModule(id, false),
        get ready() { return ready; },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
    return runtime;
}
