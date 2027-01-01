import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, getEventListeners } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { companion, mountCompanion } from '../extensions/quilvori-story/index.js';
import { createOwnershipHub, createRuntime, createScope, isHostGenerating, isHostSaving, PROTOCOL_VERSION,
    sharedHub, whenAppReady, workScope } from '../extensions/quilvori-story/runtime.js';
import { mountStory } from '../extensions/quilvori-story/story-module.js';
import { exportTurn, mountCapture, recorded, TRACE } from '../extensions/quilvori-story/trace.js';

const eventTypes = Object.fromEntries([
    'APP_READY', 'CHAT_CHANGED', 'CHARACTER_EDITED', 'SETTINGS_LOADED', 'GENERATION_STARTED', 'GENERATION_STOPPED',
    'GENERATION_ENDED', 'WORLDINFO_SCAN_DONE', 'WORLD_INFO_ACTIVATED', 'CHAT_COMPLETION_PROMPT_READY',
    'GENERATE_AFTER_DATA', 'CHAT_COMPLETION_SETTINGS_READY', 'MESSAGE_RECEIVED', 'WORLDINFO_ENTRIES_LOADED',
    'MESSAGE_SENT', 'USER_MESSAGE_RENDERED', 'WORLDINFO_UPDATED', 'WORLDINFO_SETTINGS_UPDATED', 'PERSONA_CHANGED',
    'CHARACTER_MESSAGE_RENDERED', 'MORE_MESSAGES_LOADED', 'MESSAGE_SWIPED', 'MESSAGE_SWIPE_DELETED',
    'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_UPDATED',
].map(key => [key, key.toLowerCase()]));

class Bus extends EventEmitter {
    autoFireLastArgs = new Map();
    makeFirst(event, handler) { this.prependListener(event, handler); }
    makeLast(event, handler) { this.on(event, handler); }
    count() { return this.eventNames().reduce((count, event) => count + this.listenerCount(event), 0); }
    async fire(event, ...args) {
        for (const handler of this.listeners(event)) await handler(...args);
        if (event === eventTypes.APP_READY) this.autoFireLastArgs.set(event, args);
    }
}
class Storage extends Map {
    getItem(key) { return this.get(key) ?? null; }
    setItem(key, value) { this.set(key, value); }
    notify(target, key) {
        target.dispatchEvent(Object.assign(new Event('storage'), { storageArea: this, key, newValue: this.get(key) }));
    }
}

function install(t, key, value) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => {
        if (before) Object.defineProperty(globalThis, key, before);
        else delete globalThis[key];
    });
}

function fixture(t) {
    const bus = new Bus(), storage = new Storage(), target = new EventTarget();
    const ctx = { eventTypes, eventSource: bus, profileId: 'account-A', characterId: 0, characters: [
        { name: 'Mate', avatar: 'Private.png', data: { extensions: { world: 'Secret book' } } },
    ], chatId: 0, getCurrentChatId() { return this.chatId; }, chat: [], extensionSettings: {} };
    const getContext = () => ctx;
    install(t, 'window', target);
    const hub = createOwnershipHub({ getContext, storage, window: target, tabId: 'tab-a' });
    return { ctx, bus, storage, target, getContext, hub };
}
const claim = { profileId: 'account-A', workId: 'character:Private.png', featureId: 'story', ownerId: 'first' };
const first = { ...claim, right: 'write' };
const turn = () => new Promise(resolve => setImmediate(resolve));

test('the single entry point can be imported outside ST without starting anything', () => {
    assert.equal(companion, null);
    assert.equal(globalThis.QuilvoriCompanionHub, undefined);
    assert.equal(PROTOCOL_VERSION, 1);
});

test('missing optional ST modules leave the public context and companion features available', async t => {
    const { bus, ctx, storage, getContext } = fixture(t);
    install(t, 'QuilvoriCompanionHub', undefined);
    install(t, 'localStorage', storage);
    // Keep the entry's relative ST imports inside an isolated mock installation.
    const root = await mkdtemp(path.join(tmpdir(), 'quilvori-host-'));
    t.after(() => {
        assert.equal(path.dirname(path.resolve(root)), path.resolve(tmpdir()));
        assert.match(path.basename(root), /^quilvori-host-/);
        return rm(root, { recursive: true, force: true, maxRetries: 4 });
    });
    const dir = path.join(root, 'scripts', 'extensions', 'third-party', 'quilvori-story');
    await mkdir(dir, { recursive: true });
    for (const file of ['index.js', 'runtime.js', 'pack-panel.js', 'strings.js']) {
        await copyFile(new URL('../extensions/quilvori-story/' + file, import.meta.url), path.join(dir, file));
    }
    await writeFile(path.join(root, 'script.js'), 'export const isChatSaving = true;');
    const entry = await import(pathToFileURL(path.join(dir, 'index.js')));
    await bus.fire(eventTypes.APP_READY);
    Object.assign(ctx, { isGenerating: true, extensionNames: ['public'] });
    const mounted = [];
    const runtime = entry.mountCompanion({ getContext, mountSettings: null, loaders: {
        story: async () => () => { mounted.push('story'); },
        packImport: async () => () => { mounted.push('pack'); },
        presetDrawer: async () => () => { mounted.push('drawer'); },
        clicheRadar: async () => () => { mounted.push('radar'); },
        presetDiagnostics: async () => () => { mounted.push('diagnostics'); },
    } });
    await runtime.ready;
    const hub = globalThis.QuilvoriCompanionHub;
    t.after(() => { runtime.dispose(); hub.dispose(); });
    const facts = hub.getHostFacts();
    assert.equal(facts.profileId, ctx.profileId);
    assert.equal(facts.isGenerating, true);
    assert.equal(facts.isChatSaving, true, 'one missing helper must not discard other exports');
    assert.deepEqual(facts.installedExtensions, ['public']);
    assert.deepEqual(mounted.sort(), ['diagnostics', 'drawer', 'pack', 'radar', 'story']);
});

test('companion hub uses the live host when two loads settle together after a remount', async t => {
    const { bus, getContext, storage } = fixture(t);
    install(t, 'QuilvoriCompanionHub', undefined);
    install(t, 'localStorage', storage);
    await bus.fire(eventTypes.APP_READY);
    const old = Promise.withResolvers(), current = Promise.withResolvers();
    const loads = [old, current];
    const runtime = mountCompanion({ getContext, mountSettings: null, loaders: { host: () => loads.shift().promise },
        moduleSettings: { story: false, packImport: false, presetDrawer: false, clicheRadar: false, presetDiagnostics: false } });
    t.after(() => { runtime.dispose(); globalThis.QuilvoriCompanionHub?.dispose(); });
    const pending = runtime.ready;
    runtime.dispose();
    const live = runtime.mount();
    current.resolve({ getProfileId: () => 'current' });
    old.resolve({ getProfileId: () => 'old' });
    await Promise.all([live, pending]);
    assert.equal(globalThis.QuilvoriCompanionHub.getHostFacts().profileId, 'current');
});

test('scopes honor listener priority, drop delayed results and release everything despite failing cleanups', async t => {
    const { bus, target } = fixture(t), scope = createScope();
    const calls = [], event = eventTypes.MESSAGE_SENT;
    const retained = () => calls.push('retained');
    bus.on(event, retained);
    scope.onBus(bus, event, () => calls.push('last'), 'makeLast');
    scope.onBus(bus, event, () => calls.push('first'), 'makeFirst');
    scope.onBus(bus, event, () => calls.push('on'));
    const snapshot = bus.listeners(event);
    scope.onDom(target, 'click', () => calls.push('click'), { capture: true });
    await bus.fire(event);
    target.dispatchEvent(new Event('click'));
    assert.deepEqual(calls, ['first', 'retained', 'last', 'on', 'click']);
    const cleanup = [];
    scope.observe({ disconnect: () => cleanup.push('observer') });
    scope.trackNode({ remove: () => cleanup.push('node') });
    scope.trackCleanup(() => { throw Error('single broken cleanup'); });
    const timers = new Set();
    for (const type of ['Timeout', 'Interval']) {
        t.mock.method(globalThis, 'set' + type, fn => { timers.add(fn); return fn; });
        t.mock.method(globalThis, 'clear' + type, fn => timers.delete(fn));
    }
    scope.setTimeout(() => assert.fail('late timeout'), 0);
    scope.setInterval(() => assert.fail('late interval'), 5);
    assert.equal(timers.size, 2);
    const late = Promise.withResolvers();
    const pending = scope.guard(() => late.promise)();
    scope.dispose();
    scope.dispose();
    late.resolve('old');
    assert.equal(await pending, undefined);
    assert.equal(scope.guard(() => assert.fail('late call'))(), undefined);
    assert.equal(scope.isActive(), false);
    assert.equal(scope.signal.aborted, true);
    assert.equal(timers.size, 0);
    assert.deepEqual(cleanup, ['node', 'observer']);
    assert.deepEqual(bus.listeners(event), [retained]);
    assert.equal(getEventListeners(target, 'click').length, 0);
    for (const listener of snapshot) listener();
    assert.deepEqual(calls.slice(5), ['retained']);
    assert.ok(createScope().generation > scope.generation);
});

test('APP_READY is once-only before, after, on synchronous replay and on early cancellation with off()', async () => {
    const bus = new Bus(), scope = createScope();
    let count = 0;
    scope.whenAppReady(bus, eventTypes, () => count++);
    assert.equal(bus.count(), 1);
    await bus.fire(eventTypes.APP_READY);
    await bus.fire(eventTypes.APP_READY);
    assert.equal(bus.count(), 0);
    assert.equal(count, 1);
    whenAppReady(bus, eventTypes, () => count++, scope);
    assert.equal(count, 2);
    const callbacks = new Set();
    const legacy = { on(_, fn) { callbacks.add(fn); fn(); }, off(_, fn) { callbacks.delete(fn); } };
    scope.whenAppReady(legacy, eventTypes, () => count++);
    assert.equal(callbacks.size, 0);
    legacy.on = (_, fn) => callbacks.add(fn);
    scope.whenAppReady(legacy, eventTypes, () => count++);
    assert.equal(callbacks.size, 1);
    scope.dispose();
    assert.equal(callbacks.size, 0);
    assert.equal(count, 3);
});

test('public busy flags take priority and retain the send and body guards', t => {
    const legacy = { isGenerating: () => assert.fail('legacy export consulted'), isChatSaving: true };
    for (const [value, expected] of [[true, true], [false, false], [() => true, true], [() => false, false]]) {
        assert.equal(isHostGenerating({ isGenerating: value }, legacy), expected);
    }
    assert.equal(isHostGenerating({}, { isGenerating: () => true }), true);
    assert.equal(isHostGenerating({}, { isGenerating: () => false }), false);
    assert.equal(isHostGenerating({ isGenerating: false }, { is_send_press: true }), true);
    install(t, 'document', { body: { hasAttribute: key => key === 'data-generating' } });
    assert.equal(isHostGenerating({ isGenerating: false }), true);
    assert.equal(isHostSaving({}, legacy), true);
    assert.equal(isHostSaving({ isChatSaving: false }, legacy), false);
    assert.equal(isHostSaving({ isChatSaving: true }, { isChatSaving: false }), true);
});

test('leases are isolated by profile, work, feature and right, never by protocol', t => {
    const { hub, target } = fixture(t), notifications = [];
    const remove = hub.subscribe(event => notifications.push(event));
    const lease = hub.acquire(first);
    assert.equal(lease.status, 'granted');
    const challenger = { ...first, ownerId: 'second' };
    assert.deepEqual(hub.acquire(challenger), { status: 'read-only', reason: 'owner-conflict' });
    assert.deepEqual(hub.acquire({ ...challenger, protocolVersion: 2 }), { status: 'read-only', reason: 'protocol-mismatch' });
    for (const change of [{ profileId: 0 }, { workId: 'group:0' }, { featureId: 'pack-import' }, { right: 'display' }]) {
        const other = hub.acquire({ ...challenger, ...change });
        assert.equal(other.status, 'granted');
        if (change.right) assert.notEqual(hub.verifyWriteVersion(other), 'granted');
        assert.equal(hub.release(other), true);
    }
    assert.equal(hub.release({ ...lease }), false);
    assert.equal(hub.release({ ...lease, token: 'fake' }), false);
    assert.equal(hub.verifyWriteVersion(lease), 'granted');
    assert.equal(hub.release(lease), true);
    remove();
    assert.equal(notifications.length, 5);
    const next = hub.acquire({ ...challenger, protocolVersion: 2 });
    assert.notEqual(lease.token, next.token);
    assert.equal(hub.release(lease), false);
    assert.equal(hub.verifyWriteVersion(next), 'granted');
    assert.equal(hub.acquire(first).reason, 'protocol-mismatch');
    assert.equal(hub.release(next), true);
    assert.equal(hub.activeLeases, 0);
    assert.equal(getEventListeners(target, 'storage').length, 0);
});

for (const storage of [null, undefined]) {
    const mode = storage === null ? 'storage is null' : 'the localStorage getter throws SecurityError';
    test('repeated writes still require the live same-page lease when ' + mode, t => {
        const target = new EventTarget();
        let reads = 0;
        install(t, 'localStorage', undefined);
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            get() { reads++; throw new DOMException('Storage blocked', 'SecurityError'); },
        });
        const hub = createOwnershipHub({ window: target, storage });
        t.after(() => hub.dispose());
        const lease = hub.acquire(first);
        assert.equal(lease.status, 'granted');
        assert.equal(reads, storage === null ? 0 : 1);
        assert.equal(getEventListeners(target, 'storage').length, 0);
        for (let i = 0; i < 3; i++) {
            assert.equal(hub.commitWriteVersion(lease), 'granted');
            assert.equal(hub.verifyWriteVersion(lease), 'granted');
        }
        const other = { ...first, ownerId: 'second' };
        assert.deepEqual(hub.acquire(other), { status: 'read-only', reason: 'owner-conflict' });
        assert.equal(hub.acquire({ ...other, protocolVersion: 2 }).reason, 'protocol-mismatch');
        function assertWriteDenied(handle) {
            assert.equal(hub.verifyWriteVersion(handle), 'owner-conflict');
            assert.equal(hub.commitWriteVersion(handle), 'owner-conflict');
        }
        const display = hub.acquire({ ...other, right: 'display' });
        assert.equal(display.status, 'granted');
        assertWriteDenied(display);
        const forged = { ...lease };
        assertWriteDenied(forged);
        assert.equal(hub.release(forged), false);
        assert.equal(hub.release(lease), true);
        const next = hub.acquire(other);
        assert.equal(next.status, 'granted');
        assertWriteDenied(lease);
        assert.equal(hub.commitWriteVersion(next), 'granted');
    });
}

test('two tabs verify before each commit, block stale and incompatible leases and persist only version metadata', t => {
    const { hub: a, storage, target } = fixture(t);
    const bWindow = new EventTarget(), b = createOwnershipHub({ storage, window: bWindow, tabId: 'tab-b' });
    const privateClaim = { ...first, prompt: 'PRIVATE_PROMPT', apiKey: 'CREDENTIAL', message: 'PRIVATE_CHAT' };
    const left = a.acquire(privateClaim), right = b.acquire(privateClaim);
    const events = [];
    b.subscribe(event => events.push(event.reason));
    assert.equal(a.commitWriteVersion(left), 'granted');
    const [[key, raw]] = storage;
    assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['ownerId', 'protocolVersion', 'rev', 'tabId', 'updatedAt']);
    assert.equal(JSON.parse(raw).rev, 1);
    assert.doesNotMatch(key + raw, /Private.png|account-A|PRIVATE_|CREDENTIAL/);
    storage.notify(bWindow, key);
    assert.deepEqual(events, ['cross-tab-stale']);
    assert.equal(b.verifyWriteVersion(right), 'cross-tab-stale');
    assert.equal(b.commitWriteVersion(right), 'cross-tab-stale');
    b.release(right);
    const renewed = b.acquire(first);
    assert.equal(a.commitWriteVersion(left), 'granted');
    assert.equal(JSON.parse(storage.get(key)).rev, 2);
    assert.equal(b.verifyWriteVersion(renewed), 'cross-tab-stale', 'must also work without a storage event');
    storage.setItem(key, JSON.stringify({ ...JSON.parse(raw), protocolVersion: 2, rev: 3 }));
    storage.notify(target, key);
    assert.equal(a.verifyWriteVersion(left), 'protocol-mismatch');
    assert.equal(a.commitWriteVersion(left), 'protocol-mismatch');
    b.release(renewed);
    assert.equal(b.acquire(first).reason, 'protocol-mismatch');
    assert.equal(JSON.parse(storage.get(key)).rev, 3);
    a.dispose();
    b.dispose();
    assert.equal(getEventListeners(target, 'storage').length + getEventListeners(bWindow, 'storage').length, 0);
});

for (const change of ['clear', 'same-tab rollback', 'restart', 'same revision from another tab']) {
    test('a writer cannot overwrite storage after ' + change, t => {
        const { hub, storage, target } = fixture(t);
        const lease = hub.acquire(first);
        assert.equal(hub.commitWriteVersion(lease), 'granted');
        const [[key, original]] = storage;
        assert.equal(hub.commitWriteVersion(lease), 'granted');
        storage.clear();
        if (change === 'clear') {
            const reasons = [];
            hub.subscribe(event => reasons.push(event.reason));
            storage.notify(target, null);
            assert.deepEqual(reasons, ['cross-tab-stale']);
        } else if (change === 'same-tab rollback') storage.setItem(key, original);
        else {
            // No storage event arrived before the original tab tries to write.
            const other = createOwnershipHub({ storage, window: null, tabId: 'tab-b' });
            const fresh = other.acquire(first);
            assert.equal(other.commitWriteVersion(fresh), 'granted');
            if (change !== 'restart') assert.equal(other.commitWriteVersion(fresh), 'granted');
            other.dispose();
        }
        const before = storage.getItem(key);
        assert.equal(hub.verifyWriteVersion(lease), 'cross-tab-stale');
        assert.equal(hub.commitWriteVersion(lease), 'cross-tab-stale');
        assert.equal(storage.getItem(key), before);
        hub.dispose();
    });
}

test('only a missing record can initialize a revision and a newer protocol takes precedence over rollback', t => {
    const { storage, hub } = fixture(t);
    const lease = hub.acquire(first);
    hub.commitWriteVersion(lease);
    hub.commitWriteVersion(lease);
    const [key] = storage.keys();
    const record = { rev: 1, protocolVersion: 1, tabId: 'tab-b' };
    storage.setItem(key, JSON.stringify({ ...record, protocolVersion: 2 }));
    assert.equal(hub.verifyWriteVersion(lease), 'protocol-mismatch');
    hub.release(lease);
    for (const fields of [{ rev: 0 }, { rev: -1 }, { rev: 1.5 }, { protocolVersion: 0 }, { protocolVersion: -1 },
        { protocolVersion: 1.5 }, { tabId: undefined }, { tabId: '' }, { tabId: 0 }]) {
        const raw = JSON.stringify({ ...record, ...fields });
        storage.setItem(key, raw);
        assert.deepEqual(hub.acquire(first), { status: 'read-only', reason: 'cross-tab-stale' }, raw);
        assert.equal(storage.getItem(key), raw);
    }
    assert.equal(hub.activeLeases, 0);
});

test('disposing the shared hub detaches its watcher and allows a new hub to take over', t => {
    const { storage, target } = fixture(t);
    install(t, 'QuilvoriCompanionHub', undefined);
    const old = sharedHub({ storage });
    assert.equal(old.acquire(first).status, 'granted');
    assert.equal(getEventListeners(target, 'storage').length, 1);
    old.dispose();
    assert.equal(getEventListeners(target, 'storage').length, 0);
    assert.equal(old.activeLeases, 0);
    const next = sharedHub({ storage });
    assert.notEqual(next, old);
    old.dispose();
    assert.equal(sharedHub(), next);
    assert.equal(next.acquire(first).status, 'granted');
    assert.equal(getEventListeners(target, 'storage').length, 1);
    next.dispose();
    assert.equal(getEventListeners(target, 'storage').length, 0);
});

test('the shared inspector reads fresh immutable host facts without owning story or pack rights', t => {
    const { ctx, bus, storage, getContext, target } = fixture(t);
    install(t, 'QuilvoriCompanionHub', undefined);
    const hub = sharedHub({ getContext, window: target, storage });
    assert.equal(hub, sharedHub({ getContext: () => assert.fail('duplicate host') }));
    Object.assign(ctx, {
        isGenerating: () => false, isChatSaving: true,
        extensionSettings: { disabledExtensions: ['disabled'], character_allowed_regex: ['0'] },
        extensionNames: ['a', 'disabled'], getPresetManager: () => ({ getSelectedPresetName: () => 'Native' }),
        quickReplyApi: { listSets: () => ['A', 'B'] },
    });
    for (const featureId of ['story', 'pack-import', 'inspector']) assert.equal(hub.acquire({ ...first, featureId }).status, 'granted');
    assert.equal(getEventListeners(target, 'storage').length, 1);
    const facts = hub.getHostFacts();
    assert.deepEqual(facts, { profileId: 'account-A', workId: 'character:Private.png', chatId: 0, isGroup: false,
        isGenerating: false, isChatSaving: true, activePreset: 'Native', disabledExtensions: ['disabled'],
        installedExtensions: ['a', 'disabled'], characterRegexAllowed: true, worldBook: 'Secret book', quickReplySets: ['A', 'B'] });
    assert.throws(() => { facts.workId = 'changed'; }, TypeError);
    assert.throws(() => facts.installedExtensions.push('changed'), TypeError);
    assert.deepEqual(ctx.extensionNames, ['a', 'disabled']);
    ctx.characterId = '0';
    ctx.extensionSettings.character_allowed_regex = [0];
    assert.equal(hub.getHostFacts().characterRegexAllowed, true);
    ctx.extensionSettings.character_allowed_regex = ['00'];
    assert.equal(hub.getHostFacts().characterRegexAllowed, false);
    ctx.extensionSettings.character_allowed_regex = ['Private.png'];
    assert.equal(hub.getHostFacts().characterRegexAllowed, true);
    ctx.characters[0].data.extensions.world = { private: 'not a name' };
    assert.equal(hub.getHostFacts().worldBook, '');
    ctx.groupId = 0;
    assert.equal(hub.getHostFacts().workId, 'group:0');
    assert.equal(hub.getHostFacts().characterRegexAllowed, false);
    assert.equal(hub.getHostFacts().worldBook, '');
    assert.equal(bus.count(), 0);
    hub.dispose();
    assert.equal(hub.activeLeases, 0);
});

test('storage exceptions and malformed versions fail closed without leaking a watcher', t => {
    const { target, storage, hub } = fixture(t);
    const lease = hub.acquire(first);
    storage.setItem = () => { throw Error('storage quota'); };
    assert.equal(hub.commitWriteVersion(lease), 'cross-tab-stale');
    assert.equal(hub.verifyWriteVersion(lease), 'cross-tab-stale');
    hub.release(lease);
    storage.getItem = () => '{';
    assert.equal(hub.acquire(first).reason, 'cross-tab-stale');
    storage.getItem = () => { throw Error('unavailable'); };
    assert.equal(hub.acquire(first).reason, 'cross-tab-stale');
    assert.equal(getEventListeners(target, 'storage').length + hub.activeLeases, 0);
});

test('a failed feature mount cleans up without disabling siblings, then follows settings reload in the same chat', async t => {
    const { ctx, getContext, hub, bus } = fixture(t);
    let attempts = 0, calls = 0, sibling = 0;
    const runtime = createRuntime({ getContext, hub, modules: {
        story: { mount({ scope }) {
            scope.onBus(bus, eventTypes.MESSAGE_SENT, () => calls++);
            if (++attempts === 1) throw Error('mount failed');
        } },
        packImport: { mount: () => { sibling++; } },
    } });
    runtime.mount();
    await bus.fire(eventTypes.APP_READY);
    assert.equal(runtime.state('story').reason, 'moduleUnavailable');
    assert.equal(hub.activeLeases, 2);
    assert.equal(bus.listenerCount(eventTypes.MESSAGE_SENT), 0);
    ctx.extensionSettings.quilvoriStory = { modules: { story: false } };
    await bus.fire(eventTypes.SETTINGS_LOADED);
    assert.equal(runtime.state('story').status, 'disabled');
    ctx.extensionSettings.quilvoriStory.modules = { story: true };
    await bus.fire(eventTypes.SETTINGS_LOADED);
    await bus.fire(eventTypes.MESSAGE_SENT);
    assert.equal(sibling, 1);
    assert.equal(calls, 1);
    assert.equal(hub.activeLeases, 4);
    runtime.dispose();
    assert.equal(hub.activeLeases + bus.count(), 0);
});

// Exercise real scopes and independent modules on a single long-lived host.
for (const alreadyReady of [false, true]) {
    test('10 clean runtime cycles, APP_READY already sent = ' + alreadyReady, async t => {
        const { ctx, bus, getContext, target, hub, storage } = fixture(t);
        const doc = new EventTarget();
        install(t, 'document', doc);
        const nodes = new Set(), timers = new Set(), observers = new Set();
        for (const type of ['Timeout', 'Interval']) {
            t.mock.method(globalThis, 'set' + type, fn => { timers.add(fn); return fn; });
            t.mock.method(globalThis, 'clear' + type, fn => timers.delete(fn));
        }
        let clicks = 0, events = 0, saves = 0;
        ctx.saveSettingsDebounced = () => saves++;
        const packImport = async () => ({ scope, canWrite, commitWrite }) => {
            const node = scope.trackNode({ remove: () => nodes.delete(node) });
            nodes.add(node);
            const observer = scope.observe({ disconnect: () => observers.delete(observer) });
            observers.add(observer);
            scope.onBus(bus, eventTypes.MESSAGE_RECEIVED, () => events++);
            scope.onDom(doc, 'click', () => {
                assert.equal(canWrite(), true);
                clicks++;
                assert.equal(commitWrite(), true);
            });
            scope.setTimeout(() => {}, 100);
            scope.setInterval(() => {}, 100);
        };
        if (alreadyReady) await bus.fire(eventTypes.APP_READY);
        const runtime = mountCompanion({ hub, getContext, mountSettings: null, loaders: {
            host: async () => ({}), story: async () => () => {}, packImport, presetDrawer: async () => () => {},
            clicheRadar: async () => ({ readOnly, canWrite }) => {
                assert.equal(readOnly, true);
                assert.equal(canWrite(), false);
            },
            presetDiagnostics: async () => ({ readOnly, canWrite }) => {
                assert.equal(readOnly, true);
                assert.equal(canWrite(), false);
            },
        } });
        for (let i = 0; i < 10; i++) {
            runtime.mount();
            if (!bus.autoFireLastArgs.size) {
                assert.equal(bus.count(), 1);
                assert.equal(hub.activeLeases, 0);
                await bus.fire(eventTypes.APP_READY);
            }
            await runtime.ready;
            await bus.fire(eventTypes.APP_READY);
            assert.equal(nodes.size, 1);
            assert.equal(timers.size, 2);
            assert.equal(runtime.state('clicheRadar').status, 'read-only');
            assert.equal(runtime.state('presetDiagnostics').status, 'read-only');
            assert.equal(hub.activeLeases, 8);
            await runtime.disableModule('packImport');
            await runtime.disableModule('packImport');
            assert.equal(hub.activeLeases, 6);
            assert.equal(runtime.state('presetDrawer').status, 'granted');
            assert.equal(nodes.size + observers.size + timers.size, 0);
            assert.equal(getEventListeners(doc, 'click').length, 0);
            assert.equal(ctx.extensionSettings.quilvoriStory.modules.packImport, false);
            await runtime.enableModule('packImport');
            await runtime.enableModule('packImport');
            await bus.fire(eventTypes.MESSAGE_RECEIVED);
            doc.dispatchEvent(new Event('click'));
            assert.equal(clicks, i + 1);
            assert.equal(events, i + 1);
            assert.equal(saves, (i + 1) * 2);
            assert.equal(JSON.parse([...storage.values()][0]).rev, i + 1);
            runtime.dispose();
            runtime.dispose();
            assert.equal(bus.count() + hub.activeLeases + nodes.size + observers.size + timers.size, 0);
            for (const event of ['pagehide', 'storage']) assert.equal(getEventListeners(target, event).length, 0);
            assert.equal(getEventListeners(doc, 'click').length, 0);
        }
    });
}

test('disposal before readiness or during a lazy import cannot revive a replaced module', async t => {
    const { bus, hub, getContext } = fixture(t);
    const late = Promise.withResolvers();
    let loads = 0, mounts = 0, disposals = 0;
    const mount = () => { mounts++; return () => disposals++; };
    const runtime = createRuntime({ hub, getContext, modules: {
        story: { load: () => ++loads === 1 ? late.promise : Promise.resolve(mount) },
    } });
    runtime.mount();
    runtime.dispose();
    assert.equal(bus.count(), 0);
    await bus.fire(eventTypes.APP_READY);
    assert.equal(loads, 0);
    const pending = runtime.mount();
    assert.equal(loads, 1);
    runtime.disableModule('story');
    await runtime.enableModule('story');
    assert.equal(mounts, 1);
    late.resolve(mount);
    await pending;
    assert.equal(mounts, 1);
    assert.equal(hub.activeLeases, 2);
    runtime.dispose();
    assert.equal(disposals, 1);
    assert.equal(bus.count() + hub.activeLeases, 0);
});

for (const phase of ['load', 'mount']) {
    test('work changes during async ' + phase + ' release the old scope before CHAT_CHANGED', async t => {
        const { bus, hub, getContext, ctx, target } = fixture(t);
        await bus.fire(eventTypes.APP_READY);
        const late = Promise.withResolvers();
        let scope, calls = 0, removed = 0, cleanups = 0;
        function mount(context) {
            scope = context.scope;
            scope.onBus(bus, eventTypes.MESSAGE_SENT, () => calls++);
            scope.trackNode({ remove: () => removed++ });
            return late.promise;
        }
        const story = phase === 'load' ? { load: () => late.promise } : { mount };
        const runtime = createRuntime({ hub, getContext, modules: { story } });
        const states = [];
        runtime.subscribe(() => states.push(runtime.state('story').status));
        const pending = runtime.mount();
        assert.equal(runtime.state('story').status, 'loading');
        assert.equal(hub.activeLeases, 2);
        ctx.characterId = undefined;
        late.resolve(phase === 'load' ? mount : () => cleanups++);
        await pending;
        await turn();
        assert.equal(runtime.state('story').status, 'inactive');
        assert.equal(states.at(-1), 'inactive');
        assert.equal(hub.activeLeases, 0);
        assert.equal(getEventListeners(target, 'storage').length, 0);
        assert.equal(bus.listenerCount(eventTypes.MESSAGE_SENT), 0);
        await bus.fire(eventTypes.MESSAGE_SENT);
        assert.equal(calls, 0);
        if (phase === 'load') assert.equal(scope, undefined);
        else {
            assert.equal(scope.signal.aborted, true);
            assert.equal(removed, 1);
            assert.equal(cleanups, 1);
        }
        runtime.dispose();
        assert.equal(bus.count(), 0);
    });
}

test('a late host load after remount cannot change the effective profile or install more listeners', async t => {
    const { bus, hub, getContext } = fixture(t);
    await bus.fire(eventTypes.APP_READY);
    const late = Promise.withResolvers();
    let loads = 0, mounts = 0;
    const runtime = createRuntime({ hub, getContext, loadHost: () => ++loads === 1 ? late.promise : {},
        modules: { story: { mount: ({ canWrite }) => { assert.ok(canWrite()); mounts++; } } } });
    const pending = runtime.mount();
    runtime.dispose();
    await runtime.mount();
    const count = bus.count();
    late.resolve({ getProfileId: () => 'old' });
    await pending;
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.equal(bus.count(), count);
    assert.equal(mounts, 1);
    runtime.dispose();
    assert.equal(bus.count() + hub.activeLeases, 0);
});

test('two runtimes yield contested display, keep read-only on write conflict and renegotiate on release', async t => {
    const { bus, hub, getContext } = fixture(t);
    await bus.fire(eventTypes.APP_READY);
    const reads = new Set(), writes = new Set();
    const create = id => createRuntime({ hub, getContext, ownerId: id, modules: {
        story: { mount({ readOnly, canWrite, scope }) {
            reads.add(id);
            if (!readOnly && canWrite()) writes.add(id);
            scope.trackCleanup(() => { reads.delete(id); writes.delete(id); });
        } },
    } });
    const foreign = hub.acquire({ ...first, protocolVersion: 2 });
    const a = create('a'), b = create('b');
    await a.mount();
    await b.mount();
    assert.equal(a.state('story').reason, 'protocol-mismatch');
    assert.equal(b.state('story').reason, 'owner-conflict');
    assert.deepEqual([...reads], ['a']);
    assert.equal(writes.size, 0);
    hub.release(foreign);
    await turn();
    assert.deepEqual([...writes], ['a']);
    assert.equal(reads.size, 1);
    a.dispose();
    await turn();
    assert.deepEqual([...writes], ['b']);
    assert.equal(b.state('story').status, 'granted');
    b.dispose();
    assert.equal(reads.size + writes.size + hub.activeLeases + bus.count(), 0);
});

test('a standby without a settings drawer can take over after a disable and re-enable cycle', async t => {
    const { bus, hub, getContext } = fixture(t);
    await bus.fire(eventTypes.APP_READY);
    const owners = new Set();
    const create = ownerId => createRuntime({ hub, getContext, ownerId, mountSettings: null, modules: {
        story: { mount({ scope }) {
            owners.add(ownerId);
            scope.trackCleanup(() => owners.delete(ownerId));
        } },
    } });
    const a = create('a'), b = create('b');
    await a.mount();
    await b.mount();
    assert.equal(b.state('story').reason, 'owner-conflict');
    await a.disableModule('story');
    await turn();
    assert.equal(b.state('story').status, 'disabled');
    assert.equal(owners.size + hub.activeLeases, 0);
    await a.enableModule('story');
    assert.deepEqual([...owners], ['a']);
    a.dispose();
    await turn();
    assert.equal(b.state('story').status, 'granted');
    assert.deepEqual([...owners], ['b']);
    assert.equal(hub.activeLeases, 2);
    b.dispose();
    assert.equal(owners.size + hub.activeLeases + bus.count(), 0);
});

for (const mode of ['enable', 'release']) {
    test('runtime.ready waits for both concurrent starts on ' + mode, async t => {
        const { bus, hub, getContext } = fixture(t);
        await bus.fire(eventTypes.APP_READY);
        const late = Promise.withResolvers();
        const modules = { story: { load: () => late.promise }, packImport: { featureId: 'pack-import', mount() {} } };
        const moduleSettings = { story: mode === 'release', packImport: mode === 'release' };
        const held = mode === 'release' ? ['story', 'pack-import'].map(featureId =>
            hub.acquire({ ...first, featureId, right: 'display' })) : [];
        const runtime = createRuntime({ hub, getContext, modules, moduleSettings });
        await runtime.mount();
        if (mode === 'release') held.forEach(hub.release);
        else {
            runtime.enableModule('story');
            runtime.enableModule('packImport');
        }
        let done = false;
        const ready = runtime.ready.then(() => { done = true; });
        await turn();
        assert.equal(runtime.state('packImport').status, 'granted');
        assert.equal(runtime.state('story').status, 'loading');
        assert.equal(done, false);
        late.resolve(() => {});
        await ready;
        assert.equal(runtime.state('story').status, 'granted');
        runtime.dispose();
        assert.equal(hub.activeLeases, 0);
    });
}

test('cross-tab stale is sticky until a deliberate re-enable, and does not affect an independent module', async t => {
    const { ctx, bus, hub, storage, getContext, target } = fixture(t);
    const other = createOwnershipHub({ storage, window: new EventTarget(), tabId: 'other' });
    const right = other.acquire(first);
    let story, pack;
    const runtime = createRuntime({ getContext, hub, modules: {
        story: { mount: resource => { story = resource; } },
        packImport: { featureId: 'pack-import', mount: resource => { pack = resource; } },
    } });
    runtime.mount();
    await bus.fire(eventTypes.APP_READY);
    assert.ok(story.canWrite() && pack.canWrite());
    other.commitWriteVersion(right);
    storage.notify(target, [...storage.keys()][0]);
    assert.equal(runtime.state('story').reason, 'cross-tab-stale');
    assert.equal(story.scope.signal.aborted, true);
    assert.equal(story.canWrite(), false);
    assert.equal(story.commitWrite(), false);
    assert.equal(pack.canWrite(), true);
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.equal(story.canWrite(), false);
    await runtime.disableModule('story');
    await runtime.enableModule('story');
    assert.equal(story.canWrite(), true);
    assert.equal(ctx.extensionSettings.quilvoriStory.modules.story, true);
    runtime.dispose();
    other.dispose();
});

test('group zero and the homepage mount the importer and independent modules without story or a single chat', async t => {
    const { bus, hub, getContext, ctx } = fixture(t);
    ctx.groupId = 0;
    delete ctx.getCurrentChatId;
    const scopes = [], features = new Set();
    const module = id => ({ scope }) => {
        features.add(id);
        scopes.push(id + '/' + workScope(ctx));
        scope.trackCleanup(() => features.delete(id));
    };
    const runtime = mountCompanion({ hub, getContext, mountSettings: null, loaders: {
        host: async () => ({}), story: async () => module('story'), packImport: async () => module('pack'),
        presetDrawer: async () => module('drawer'), clicheRadar: async () => module('radar'),
        presetDiagnostics: async () => module('diagnostics'),
    }, modules: { inspector: { mount: module('inspector') } } });
    await bus.fire(eventTypes.APP_READY);
    assert.equal(runtime.state('story').status, 'inactive');
    assert.deepEqual(features, new Set(['pack', 'drawer', 'radar', 'diagnostics', 'inspector']));
    const diag = { ...first, workId: 'group:0', featureId: 'preset-diagnostics' };
    assert.equal(hub.acquire({ ...diag, right: 'display' }).reason, 'owner-conflict');
    const diagWriter = hub.acquire(diag);
    assert.equal(diagWriter.status, 'granted');
    hub.release(diagWriter);
    const radar = { ...first, workId: 'group:0', featureId: 'cliche-radar' };
    assert.equal(hub.acquire({ ...radar, right: 'display' }).reason, 'owner-conflict');
    const writer = hub.acquire(radar);
    assert.equal(writer.status, 'granted');
    hub.release(writer);
    await runtime.ready;
    assert.equal(hub.acquire({ ...first, workId: 'group:0', featureId: 'preset-drawer' }).reason, 'owner-conflict');
    assert.equal(hub.acquire({ ...first, workId: 'group:0', featureId: 'pack-import' }).reason, 'owner-conflict');
    ctx.groupId = '0';
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.equal(scopes.length, 5);
    ctx.groupId = '00';
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.equal(scopes.length, 10);
    ctx.groupId = '';
    ctx.characterId = undefined;
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.equal(workScope(ctx), 'global');
    assert.equal(hub.acquire({ ...first, workId: 'global', featureId: 'inspector' }).reason, 'owner-conflict');
    assert.deepEqual(features, new Set(['pack', 'drawer', 'radar', 'diagnostics', 'inspector']));
    ctx.characterId = '0';
    await bus.fire(eventTypes.CHAT_CHANGED);
    assert.deepEqual(features, new Set(['pack', 'drawer', 'radar', 'diagnostics', 'inspector', 'story']));
    ctx.profileId = 'account-B';
    await bus.fire(eventTypes.SETTINGS_LOADED);
    assert.equal(hub.acquire({ ...first, profileId: 'account-B' }).reason, 'owner-conflict');
    runtime.dispose();
    assert.equal(features.size + hub.activeLeases + bus.count(), 0);
});

const rule = { version: 1, id: 'gate', speaker: 'Mate', reveal: 'Read the letter' };
const entry = { world: 'Book', uid: 0, position: 0, order: 10, content: 'A secret',
    extensions: { quilvori_story_enabled: true, quilvori_story: rule } };

test('trace capture unregisters all ten listeners and the streaming timer, including callbacks copied before disposal', async t => {
    const { ctx, bus, getContext } = fixture(t);
    const timers = new Set();
    t.mock.method(globalThis, 'setTimeout', fn => { timers.add(fn); return fn; });
    t.mock.method(globalThis, 'clearTimeout', fn => timers.delete(fn));
    const mount = () => mountCapture(getContext, () => 'chat', () => 'Mate');
    const prepare = async () => {
        ctx.chat = [];
        await bus.fire(eventTypes.GENERATION_STARTED, 'normal', {}, false);
        await bus.fire(eventTypes.WORLDINFO_SCAN_DONE, { sortedEntries: [entry], state: { next: 0 }, activated: { entries: new Map() } });
        await bus.fire(eventTypes.GENERATE_AFTER_DATA, {}, false);
        await bus.fire(eventTypes.GENERATION_ENDED);
        ctx.chat.push({ mes: 'A reply 📖', swipe_id: 0, swipe_info: [{}] });
    };
    for (let i = 0; i < 10; i++) {
        const dispose = mount();
        assert.equal(bus.count(), 10);
        const [late] = bus.listeners(eventTypes.MESSAGE_RECEIVED);
        await prepare();
        assert.equal(timers.size, 1);
        dispose();
        dispose();
        assert.equal(bus.count() + timers.size, 0);
        await bus.fire(eventTypes.MESSAGE_RECEIVED, 0);
        late(0);
        assert.equal(ctx.chat[0].extra, undefined);
        assert.equal(ctx.chat[0].swipe_info[0].extra, undefined);
    }
    const dispose = mount();
    await prepare();
    await bus.fire(eventTypes.MESSAGE_RECEIVED, 0);
    const msg = ctx.chat[0], receipt = recorded(msg);
    assert.equal(receipt.replyHash, 5332810951075461); // ST 1.20.2 getStringHash
    assert.equal(receipt.historyHash, 5946306953645214);
    assert.deepEqual(msg.swipe_info[0].extra[TRACE], receipt);
    assert.equal(exportTurn(ctx, 0, [], 'Mate').origin, 'captured');
    msg.mes += 'changed';
    assert.equal(recorded(msg), null);
    dispose();
    assert.equal(timers.size + bus.count(), 0);
});

test('trace keeps native message provenance, guards write access and never fabricates evidence from other messages', async t => {
    const { ctx, bus, getContext } = fixture(t);
    ctx.mainApi = 'openai';
    const user = { name: 'Me', is_user: true, mes: rule.reveal, extra: {
        quilvori_story_event: TAStoryRules.marker(rule, 'reveal', rule.reveal),
    } };
    const message = { role: 'system', content: entry.content }, identifier = 'worldInfoBefore';
    const openai = { oai_settings: { wi_format: '{0}' }, formatWorldInfo: value => value, promptManager: {
        messages: { getCollection: () => [{ identifier, getCollection: () => [{ ...message, identifier }] }] },
    } };
    let writes = 0, writable = false;
    const dispose = mountCapture(getContext, () => 'chat', () => 'Mate', { openai,
        worldInfo: { world_info_position: { before: 0, after: 1 } }, regex: { getRegexScripts: () => [] },
        canWrite: () => writable, commitWrite: () => writes++ });
    for (const result of ['blocked', 'unrelated', 'confirmed']) {
        writable = result !== 'blocked';
        ctx.chat = [user];
        const prompt = [message];
        await bus.fire(eventTypes.GENERATION_STARTED, 'normal');
        await bus.fire(eventTypes.WORLDINFO_SCAN_DONE, { sortedEntries: [entry], state: { next: 0 },
            activated: { entries: new Map([[0, entry]]) } });
        await bus.fire(eventTypes.WORLD_INFO_ACTIVATED, [entry]);
        await bus.fire(eventTypes.CHAT_COMPLETION_PROMPT_READY, { chat: prompt });
        await bus.fire(eventTypes.GENERATE_AFTER_DATA, { prompt });
        await bus.fire(eventTypes.CHAT_COMPLETION_SETTINGS_READY, { messages: result === 'unrelated' ? [{ ...message }] : prompt });
        ctx.chat.push({ mes: 'Reply' });
        await bus.fire(eventTypes.MESSAGE_RECEIVED, 1);
        if (result === 'confirmed') {
            const [proof] = exportTurn(ctx, 1, [], 'Mate').entries;
            assert.equal(proof.injection, 'confirmed');
            assert.equal(proof.evidence, entry.content);
        } else assert.equal(ctx.chat[1].extra, undefined);
    }
    assert.equal(writes, 1);
    dispose();
});

test('a disposed catalogue refresh and an in-flight choice cannot write to the next mount', async t => {
    const { ctx, bus, getContext } = fixture(t);
    const doc = new EventTarget(), nodes = new Set();
    let paints = 0, saves = 0, bar;
    const create = tag => ({
        tag, dataset: {}, setAttribute() {}, hasAttribute: key => key === 'data-qs-choice',
        closest() { return this; },
        replaceChildren(...items) { paints++; this.children = items; },
        remove() { nodes.delete(this); },
    });
    const form = { prepend(node) { nodes.add(node); bar = node; } };
    Object.assign(doc, { getElementById: id => id === 'send_form' ? form : id === 'quilvori-story-actions' && nodes.has(bar) ? bar : null,
        querySelectorAll: () => [], createElement: create });
    install(t, 'document', doc);
    Object.assign(ctx, { name1: 'Me', chatMetadata: {}, onlineStatus: 'no_connection', addOneMessage() {}, saveChat: () => saves++ });
    const pending = Promise.withResolvers(), choose = Promise.withResolvers();
    let reads = 0;
    const mount = () => mountStory({ getContext, worldInfo: { getSortedEntries() {
        reads++;
        if (reads === 1) return pending.promise;
        if (reads === 3) return choose.promise;
        return [entry];
    } } });
    const cancel = mount();
    cancel();
    const prior = paints;
    pending.resolve([entry]);
    await turn();
    assert.equal(paints, prior);
    assert.equal(nodes.size + bus.count() + getEventListeners(doc, 'click').length, 0);
    const stop = mount();
    await turn();
    const click = () => {
        const [handler] = getEventListeners(doc, 'click');
        const button = bar.children.find(child => child.dataset.qsChoice);
        assert.equal(button.textContent, rule.reveal);
        return handler({ target: button });
    };
    const late = click();
    stop();
    const finish = mount();
    await turn();
    const before = paints;
    choose.resolve([entry]);
    await late;
    assert.equal(paints, before);
    assert.equal(ctx.chat.length + saves, 0);
    await click();
    assert.equal(saves, 1);
    assert.equal(ctx.chat.length, 1);
    assert.equal(ctx.chat[0].extra.quilvori_story_event.ruleId, 'gate');
    finish();
    assert.equal(nodes.size + bus.count() + getEventListeners(doc, 'click').length, 0);
});
