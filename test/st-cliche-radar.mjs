import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { client, debugPort, until } from '../scripts/smoke-chromium.mjs';
import { createChatRadar, excerpt, projectChat } from '../extensions/quilvori-story/cliche-radar.js';
import { createScope } from '../extensions/quilvori-story/runtime.js';
import { currentLanguage, messages } from '../extensions/quilvori-story/strings.js';
import '../extensions/quilvori-story/text-analysis.js';

const radar = globalThis.TAClicheRadar;
const preferenceKey = 'quilvori.companion.cliche-radar.v1';
const languages = ['zh', 'en', 'ja', 'ru', 'ko', 'th'];
const eventTypes = Object.fromEntries([
    'CHAT_CHANGED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_UPDATED',
    'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_SWIPE_DELETED', 'MORE_MESSAGES_LOADED', 'GENERATION_STARTED',
    'GENERATION_ENDED', 'GENERATION_STOPPED', 'IMPERSONATE_READY', 'SETTINGS_LOADED', 'STREAM_TOKEN_RECEIVED',
].map(name => [name, name.toLowerCase()]));
const ai = (mes, extra = {}) => ({ mes, ...extra });
const word = '瞳孔骤缩';
const sample = '瞳孔骤缩，IN THAT MOMENT、その瞬間。 В ЭТОТ МОМЕНТ 그 순간 ทันใดนั้น';
const plain = value => JSON.parse(JSON.stringify(value));

class Storage extends Map {
    getItem(key) { return this.get(key) ?? null; }
    setItem(key, value) { this.set(key, value); }
}

function install(t, key, descriptor) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, ...descriptor });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, key, original);
        else delete globalThis[key];
    });
}

function fixture(t, chat, storage = new Storage()) {
    const bus = new EventEmitter(), host = { legacy: {} };
    const writes = [];
    const ctx = { chat, eventSource: bus, eventTypes, characterId: 0, characters: [{ avatar: 'Private.png' }],
        chatId: 0, getCurrentChatId() { return this.chatId; }, extensionSettings: { other: 'secret' },
        saveChat: () => writes.push('chat'), saveSettingsDebounced: () => writes.push('settings') };
    const settings = structuredClone(ctx.extensionSettings);
    install(t, 'localStorage', storage instanceof Storage ? { value: storage } : storage);
    install(t, 'fetch', { value: url => writes.push(url) });
    function mount() {
        const scope = createScope();
        const session = createChatRadar({ scope, getContext: () => ctx, host });
        t.after(scope.dispose);
        return { session, scope };
    }
    t.after(() => {
        assert.deepEqual(ctx.extensionSettings, settings);
        assert.deepEqual(writes, []);
    });
    return { ctx, bus, host, storage, mount, ...mount(), emit: (name, ...args) => bus.emit(eventTypes[name], ...args) };
}

test('ST projects only completed AI text, preserving floors and keeping tools, hidden fields and protected spans out', async t => {
    const blocks = ['think', 'thinking', 'thought', 'reasoning', 'analysis', 'tool_call', 'tool_response', 'function_calls', 'invoke']
        .map(tag => '<' + tag + '>PRIVATE ' + word + '</' + tag + '>');
    blocks.push('\x60\x60\x60js\nPRIVATE ' + word + '\n\x60\x60\x60', '\x60PRIVATE ' + word + '\x60',
        '{{pick::PRIVATE::' + word + '}}', '---\nPRIVATE: ' + word + '\n---', 'dock:\n  PRIVATE: ' + word,
        '[{"op":"add","path":"/PRIVATE","value":"' + word + '"}]', '<% getvar("PRIVATE ' + word + '") %>', '“PRIVATE ' + word + '”');
    const excluded = [null, undefined, word, 5, [], { mes: [word] }, { mes: 42 }, { is_user: true }, { is_system: true },
        { role: 'user' }, { role: 'system' }, { role: 'tool' }, { toolCalls: [{}] }, { tool_calls: {} },
        { extra: { tool_calls: [1] } }, { extra: { tool_invocations: ['x'] } }, { extra: { is_tool: true } },
        { streaming: true }, { extra: { is_streaming: true } }]
        .map(item => item?.constructor === Object && !('mes' in item) ? ai(word, item) : item);
    const chat = [...excluded, ...blocks.map(block => ai(block + '\n' + word + '\n' + block)),
        ai(sample, { reasoning: word, extra: { reasoning: word, tool_calls: [] }, toolCalls: [], swipe_id: '7', swipes: [word] })];
    const before = structuredClone(chat);
    const { ctx, session } = fixture(t, chat);
    const projected = projectChat(ctx);
    assert.equal(projected.length, chat.length);
    assert.deepEqual(projected.at(-1), { role: 'assistant', content: sample, swipeIndex: 0 });
    const report = session.sync();
    assert.equal(report.total, blocks.length + 6);
    for (const [index, block] of blocks.entries()) {
        const hit = report.hits[index];
        assert.deepEqual([hit.floor, hit.start], [excluded.length + index, block.length + 1], block);
        assert.equal(session.excerpt(hit).join('').trim(), word, block);
    }
    assert.deepEqual(report.hits.slice(-6).map(hit => hit.entry.lang), languages);
    const studio = {};
    vm.runInNewContext(await readFile(new URL('../js/text-analysis.js', import.meta.url), 'utf8'), studio);
    assert.deepEqual(report, plain(studio.TAClicheRadar.recompute(projected)));
    assert.deepEqual(chat, before);
});

test('excerpt never crosses a prose boundary or splits an emoji to fill the 30 UTF-16 units', () => {
    for (const n of [0, 1, 28, 29, 30, 31]) {
        const text = '<think>SECRET</think>🌒' + '甲'.repeat(n) + word + '乙'.repeat(n) + '🌔<tool_call>SECRET</tool_call>';
        const [hit] = radar.scan(text).hits;
        const [left, match, right] = excerpt(text, hit);
        assert.equal(match, word);
        assert.ok(left.length <= 30 && right.length <= 30 && left.isWellFormed() && right.isWellFormed());
        assert.equal(left, (n <= 28 ? '🌒' : '') + '甲'.repeat(Math.min(n, 30)));
        assert.equal(right, '乙'.repeat(Math.min(n, 30)) + (n <= 28 ? '🌔' : ''));
    }
});

test('oversized chats preserve the shared limit warning without reading past the last supported floor', t => {
    const chat = new Array(radar.limits.floors + 1);
    chat[radar.limits.floors - 1] = ai(word);
    Object.defineProperty(chat, radar.limits.floors, { get() { throw Error('outside floor budget'); } });
    const { session } = fixture(t, chat);
    const report = session.sync();
    assert.equal(report.limited, true);
    assert.deepEqual(report.hits.map(hit => hit.floor), [radar.limits.floors - 1]);
});

test('incremental sync equals a full pass after each edit, branch, swipe, reroll, delete and history load', t => {
    const chat = [ai(word), ai('就在这时', { swipe_id: 0 })];
    const { ctx, session, emit, scope, bus } = fixture(t, chat);
    const scans = t.mock.method(globalThis.TATextSpans, 'scan').mock;
    const step = (event, expected, ...args) => {
        scans.resetCalls();
        if (event) emit(event, ...args);
        else session.sync();
        assert.equal(scans.callCount(), expected, event);
        assert.deepEqual(session.report, radar.recompute(projectChat(ctx, event === 'GENERATION_STARTED')), event);
    };
    step(null, 2);
    step('CHARACTER_MESSAGE_RENDERED', 0);
    chat.push(ai('心头一紧'));
    step('MESSAGE_RECEIVED', 1);
    chat[1] = ai('下一秒', { swipe_id: 1 });
    step('MESSAGE_SWIPED', 1);
    assert.equal(session.report.hits[1].swipe, 1);
    chat[1] = ai('就在这时', { swipe_id: 0 });
    step('MESSAGE_SWIPE_DELETED', 0);
    chat[1].mes = 'just then';
    step('MESSAGE_EDITED', 1);
    chat[1].mes = 'revised';
    step('MESSAGE_UPDATED', 1);
    chat.splice(1, 1);
    step('MESSAGE_DELETED', 1);
    step('GENERATION_STARTED', 0, 'regenerate');
    chat[1] = ai('呼吸一滞', { swipe_id: 2 });
    step('GENERATION_ENDED', 1);
    ctx.chatId = '0';
    step('CHAT_CHANGED', 0);
    ctx.chatId = '00';
    step('CHAT_CHANGED', 2);
    ctx.groupId = 0;
    step('CHAT_CHANGED', 2);
    ctx.groupId = '0';
    step('SETTINGS_LOADED', 0);
    delete ctx.groupId;
    ctx.chatId = 0;
    step('CHAT_CHANGED', 0);
    chat.push(ai('不得不说'));
    step('MORE_MESSAGES_LOADED', 1);
    delete ctx.characterId;
    step('CHAT_CHANGED', 0);
    assert.equal(session.report.total, 0);
    ctx.groupId = 0;
    ctx.chatId = '';
    step('CHAT_CHANGED', 0);
    assert.equal(session.report.total, 0);
    scope.dispose();
    assert.deepEqual(bus.eventNames(), []);
    assert.deepEqual(session.report, radar.recompute([]));
});

function deferredChecks(t) {
    const timers = new Set();
    t.mock.method(globalThis, 'setTimeout', fn => { timers.add(fn); return fn; });
    t.mock.method(globalThis, 'clearTimeout', fn => timers.delete(fn));
    return { timers, tick() { for (const fn of [...timers]) if (timers.delete(fn)) fn(); } };
}

test('an idle dry run without an end event leaves the next host-only stream excluded', t => {
    const { timers } = deferredChecks(t);
    const { ctx, session, emit } = fixture(t, [ai(word), ai('心头一紧')]);
    ctx.isGenerating = false;
    assert.equal(session.sync().total, 2);
    emit('GENERATION_STARTED', 'normal', {}, true);
    assert.equal(session.report.total, 2);
    assert.equal(timers.size, 0);
    ctx.isGenerating = true;
    ctx.chat.push(ai('就在这时'));
    emit('CHARACTER_MESSAGE_RENDERED');
    assert.equal(session.report.total, 2);
    ctx.isGenerating = false;
    assert.equal(session.sync().total, 3);
});

for (const type of ['impersonate', 'dry run']) {
    test(type + ' clears on idle without an end or chat event, with no extra scans', t => {
        const { timers, tick } = deferredChecks(t);
        const { ctx, host, session, emit } = fixture(t, [ai(word), ai('心头一紧')]);
        const scans = t.mock.method(globalThis.TATextSpans, 'scan').mock;
        session.sync();
        scans.resetCalls();
        ctx.isGenerating = true;
        emit('GENERATION_STARTED', type === 'impersonate' ? type : 'normal', {}, type === 'dry run');
        tick();
        emit('MESSAGE_UPDATED');
        assert.equal(session.report.total, 2, 'both completed replies stay visible while busy');
        const previous = session.report;
        ctx.isGenerating = false;
        tick();
        assert.equal(timers.size, 0);
        assert.equal(session.report, previous, 'flag checks must not refresh the report');
        host.legacy.is_send_press = true;
        assert.equal(session.sync().total, 1, 'a new flag-only continuation must hide the last floor');
        ctx.chat.push(ai('就在这时'));
        emit('CHARACTER_MESSAGE_RENDERED');
        assert.equal(session.report.total, 2);
        assert.equal(scans.callCount(), 0);
        host.legacy.is_send_press = false;
        assert.equal(session.sync().total, 3);
        assert.equal(scans.callCount(), 1);
    });
}

test('impersonation can end with only IMPERSONATE_READY before the flag was observed', t => {
    const { timers, tick } = deferredChecks(t);
    const { ctx, session, emit } = fixture(t, [ai(word), ai('心头一紧')]);
    ctx.isGenerating = false;
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    assert.equal(session.report.total, 2);
    emit('IMPERSONATE_READY');
    tick();
    assert.equal(timers.size, 0);
    ctx.isGenerating = true;
    assert.equal(session.sync().total, 1);
});

test('an idle sync clears impersonation after a late host flag, before the next timer fires', t => {
    const { timers, tick } = deferredChecks(t);
    const { session, emit } = fixture(t, [ai(word), ai('心头一紧')]);
    let generating = false;
    install(t, 'document', { value: { body: { hasAttribute: name => name === 'data-generating' && generating } } });
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    generating = true;
    tick();
    assert.equal(session.report.total, 2);
    generating = false;
    assert.equal(session.sync().total, 2);
    generating = true;
    assert.equal(session.sync().total, 1);
    tick();
    assert.equal(timers.size, 0);
});

test('a new assistant floor is excluded even when generation resumes between flag checks', t => {
    const { timers, tick } = deferredChecks(t);
    const { ctx, host, session, emit } = fixture(t, [ai(word), ai('心头一紧')]);
    ctx.isGenerating = true;
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    assert.equal(session.report.total, 2);
    ctx.isGenerating = false;
    host.legacy.is_send_press = true;
    ctx.chat.push(ai('就在这时'));
    emit('CHARACTER_MESSAGE_RENDERED');
    assert.equal(session.report.total, 2);
    tick();
    assert.equal(timers.size, 0);
});

test('concurrent previews cannot override a regular generation and disposal cancels pending flag checks', t => {
    const { timers, tick } = deferredChecks(t);
    const { session, ctx, emit, scope, bus } = fixture(t, [ai(word), ai('心头一紧')]);
    session.sync();
    ctx.isGenerating = true;
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    emit('GENERATION_STARTED', 'continue', {}, false);
    emit('GENERATION_STARTED', 'normal', {}, true);
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    emit('IMPERSONATE_READY');
    ctx.isGenerating = false;
    tick();
    assert.equal(session.sync().total, 1, 'a stale check must not end the continuation');
    ctx.isGenerating = true;
    emit('GENERATION_ENDED');
    tick();
    assert.equal(session.report.total, 1);
    ctx.isGenerating = false;
    tick();
    assert.equal(session.report.total, 2);
    assert.equal(timers.size, 0);
    ctx.isGenerating = true;
    emit('GENERATION_STARTED', 'impersonate', {}, false);
    tick();
    assert.equal(timers.size, 1);
    scope.dispose();
    assert.equal(timers.size, 0);
    assert.deepEqual(bus.eventNames(), []);
});

test('generation ignores half replies and token events, waits for the host flag, and keeps dry runs and impersonation intact', async t => {
    const chat = [ai('心头一紧'), ai(word)];
    const { session, bus, host, ctx, emit, scope } = fixture(t, chat);
    const scans = t.mock.method(globalThis.TATextSpans, 'scan').mock;
    const check = (generating, total) => {
        assert.deepEqual(session.report, radar.recompute(projectChat(ctx, generating)));
        assert.equal(session.report.total, total);
    };
    session.sync();
    for (const [type, dry] of [['normal', true], ['impersonate', false]]) {
        ctx.isGenerating = true;
        emit('GENERATION_STARTED', type, {}, dry);
        emit('MESSAGE_UPDATED');
        check(false, 2);
        ctx.isGenerating = false;
        emit('GENERATION_ENDED');
        check(false, 2);
    }
    for (const type of ['normal', 'continue', 'regenerate', 'swipe']) {
        emit('GENERATION_STARTED', type, {}, false);
        check(true, 1);
        assert.equal(bus.listenerCount(eventTypes.STREAM_TOKEN_RECEIVED), 0);
        scans.resetCalls();
        for (let n = 0; n < 100; n++) {
            chat[1].mes = word + type + n;
            emit('STREAM_TOKEN_RECEIVED');
        }
        emit('MESSAGE_RECEIVED');
        assert.equal(scans.callCount(), 0);
        check(true, 1);
        ctx.isGenerating = true;
        emit('GENERATION_STOPPED');
        check(true, 1);
        ctx.isGenerating = false;
        await until(() => session.report.total === 2, 'deferred completion', 1500);
        check(false, 2);
    }
    emit('GENERATION_STARTED', 'continue');
    ctx.isGenerating = true;
    emit('GENERATION_ENDED');
    ctx.isGenerating = false;
    emit('CHARACTER_MESSAGE_RENDERED');
    check(false, 2); // The render can arrive before the deferred flag check.
    chat.push(ai(word, { is_user: true }));
    host.legacy.is_send_press = true;
    session.sync();
    check(true, 2);
    chat.push(ai(word));
    emit('CHARACTER_MESSAGE_RENDERED');
    check(true, 2);
    host.legacy.is_send_press = false;
    emit('GENERATION_ENDED');
    check(false, 3);
    ctx.isGenerating = true;
    emit('GENERATION_STARTED', 'normal');
    emit('GENERATION_ENDED');
    scope.dispose();
    ctx.isGenerating = false;
    await new Promise(resolve => setTimeout(resolve, 75));
    assert.equal(session.report.total, 0);
});

test('allowlist uses the matched language, updates with zero scans and only persists local preferences', t => {
    const chat = [ai(sample + ' Café “瞳孔骤缩” PRIVATE', { name: 'Secret', extra: { reasoning: 'password' } })];
    const before = structuredClone(chat);
    const { session, scope, mount, storage, ctx } = fixture(t, chat);
    assert.equal(session.sync().total, 6);
    for (const value of ['', ' ', 'bad\n', 'z\ry', 'IN THAT MOMENT', 'a'.repeat(radar.limits.termLength + 1)]) {
        assert.equal(session.add(value), false);
    }
    assert.equal(session.add('  Cafe\u0301 '), true);
    assert.equal(session.add('CAFÉ'), false);
    session.ignoreQuotes(false);
    assert.equal(session.report.total, 8);
    const entries = session.report.counts;
    const scans = t.mock.method(globalThis.TATextSpans, 'scan').mock;
    function compare(model) {
        const { whitelistByLang, customTerms, ignoreQuotes } = model.prefs.data;
        assert.deepEqual(model.report, radar.recompute(projectChat(ctx),
            { ignoreQuotes, customTerms, whitelist: Object.values(whitelistByLang).flat() }));
    }
    for (const entry of entries) {
        scans.resetCalls();
        session.allow(entry.id);
        session.allow(entry.id);
        assert.equal(scans.callCount(), 0);
        assert.deepEqual(session.prefs.data.whitelistByLang[entry.lang], [entry.term]);
        for (const lang of languages) {
            assert.ok(!radar.buildRuleDraft(session.report, lang).includes('• ' + entry.term));
        }
        compare(session);
    }
    assert.equal(session.report.total, 0);
    assert.deepEqual([...storage.keys()], [preferenceKey]);
    const json = storage.get(preferenceKey);
    assert.doesNotMatch(json, /Secret|PRIVATE|password|Private\.png/);
    const saved = JSON.parse(json);
    assert.deepEqual(Object.keys(saved).sort(), ['customTerms', 'ignoreQuotes', 'version', 'whitelistByLang']);
    assert.deepEqual(Object.keys(saved.whitelistByLang), [...languages, 'custom']);
    assert.equal(saved.version, 1);
    assert.equal(saved.ignoreQuotes, false);
    assert.deepEqual(saved.customTerms, ['Café']);
    scope.dispose();
    const next = mount().session;
    assert.deepEqual(next.prefs.data, saved);
    assert.equal(next.sync().total, 0);
    for (const { lang, term } of entries) {
        scans.resetCalls();
        next.restore(lang, term);
        assert.equal(scans.callCount(), 0);
        compare(next);
    }
    assert.equal(next.report.total, 8);
    next.allow(entries.find(item => item.lang === 'custom').id);
    next.remove('Café');
    assert.deepEqual(next.prefs.data.whitelistByLang.custom, []);
    assert.equal(next.report.total, 7);
    assert.deepEqual(chat, before);
});

test('the custom list and allowlist stop at the shared limits and stay reversible', t => {
    const { terms, termLength } = radar.limits;
    const custom = Array.from({ length: terms }, (_, i) => '[' + i + ']'.padStart(termLength - String(i).length - 1, 'x'));
    const { session, ctx, mount } = fixture(t, []);
    for (const term of custom) assert.ok(session.add(term));
    assert.equal(session.add('one extra'), false);
    ctx.chat = [...radar.defaults.map(entry => ai(entry.term)), ...custom.map(term => ai(term))];
    const entries = session.sync().counts;
    assert.equal(entries.length, radar.defaults.length + terms);
    for (const entry of entries) session.allow(entry.id);
    assert.equal(session.report.total, 0);
    const restored = mount().session;
    assert.equal(restored.sync().total, 0);
    restored.restore('custom', custom.at(-1));
    assert.equal(restored.report.total, 1);
    restored.remove(custom.at(-1));
    assert.equal(restored.report.total, 0);
    assert.ok(restored.add('one extra'));
});

for (const mode of ['SecurityError', 'QuotaExceededError', 'invalid JSON', 'invalid shape']) {
    test('storage failure keeps edits in page memory across remounts — ' + mode, t => {
        const storage = new Storage();
        if (mode === 'QuotaExceededError') storage.setItem = () => { throw new DOMException('full', mode); };
        if (mode === 'invalid JSON') storage.set(preferenceKey, '{');
        if (mode === 'invalid shape') storage.set(preferenceKey, '{"version":1,"customTerms":"bad"}');
        const before = [...storage];
        const { session, scope, mount } = fixture(t, [ai('“' + word + '” bright')],
            mode === 'SecurityError' ? { get() { throw new DOMException('denied', mode); } } : storage);
        session.ignoreQuotes(false);
        assert.ok(session.add('bright'));
        assert.equal(session.prefs.temporary, true);
        session.allow('zh.pupils');
        assert.equal(session.report.total, 1);
        scope.dispose();
        const next = mount().session;
        assert.equal(next.prefs.temporary, true);
        assert.deepEqual(next.sync(), radar.scan('“' + word + '” bright',
            { customTerms: ['bright'], ignoreQuotes: false, whitelist: [word] }));
        assert.deepEqual([...storage], before);
    });
}

test('all labels have the same keys and placeholders and UI locale selects deterministic positive drafts', t => {
    let locale;
    install(t, 'SillyTavern', { value: { getContext: () => ({ getCurrentLocale: () => locale }) } });
    const drafts = new Set(), report = radar.scan(sample);
    const placeholders = value => value.match(/\{[^{}]+\}/g)?.sort() ?? [];
    for (const lang of languages) {
        locale = lang.toUpperCase() + '_test';
        assert.equal(currentLanguage(), lang);
        assert.deepEqual(Object.keys(messages[lang]).sort(), Object.keys(messages.en).sort());
        for (const key of Object.keys(messages.en)) {
            assert.ok(messages[lang][key].trim());
            assert.deepEqual(placeholders(messages[lang][key]), placeholders(messages.en[key]), key);
        }
        const draft = radar.buildRuleDraft(report, currentLanguage());
        assert.equal(draft, radar.buildRuleDraft(report, lang));
        drafts.add(draft);
    }
    assert.equal(drafts.size, 6);
    locale = 'other';
    assert.equal(currentLanguage(), 'en');
});

// Real Chromium and the shipped entry, with a loopback-only fixture, a
// disposable browser profile and an in-memory clipboard instead of user data.
test('Chrome: lazy scripts, read-only ownership, keyboard, safe excerpts, draft copying and ten clean toggles', async () => {
    const files = new Map(), loads = [], unexpected = [];
    for (const file of ['index.js', 'runtime.js', 'pack-panel.js', 'strings.js', 'cliche-radar.js', 'text-analysis.js', 'style.css']) {
        files.set('/' + file, await readFile(new URL('../extensions/quilvori-story/' + file, import.meta.url)));
    }
    const server = createServer((req, res) => {
        if (req.url === '/') return res.end('<!doctype html><html lang="zh"><link rel="stylesheet" href="/style.css">' +
            '<body><div id="extensions_settings2"></div><div id="extensionsMenu"></div></body></html>');
        if (req.method === 'GET' && files.has(req.url)) {
            if (/^\/(text-analysis|cliche-radar)\.js$/.test(req.url)) loads.push(req.url);
            return res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(files.get(req.url));
        }
        if (req.url !== '/favicon.ico') unexpected.push([req.method, req.url]);
        res.writeHead(404).end();
    });
    const parent = await realpath(tmpdir()), profile = await mkdtemp(path.join(parent, 'quilvori-radar-'));
    let chrome, tab;
    try {
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        const origin = 'http://127.0.0.1:' + server.address().port + '/';
        const binary = process.env.CHROME_BIN || (process.platform === 'win32'
            ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
            : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
        const port = await debugPort();
        chrome = spawn(binary, ['--headless=new', '--no-first-run', '--disable-gpu', '--no-default-browser-check',
            '--disable-background-networking', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, origin],
        { windowsHide: true, stdio: 'ignore' });
        let failed;
        chrome.on('error', error => { failed = error; });
        const page = await until(async () => {
            if (failed) throw failed;
            if (chrome.exitCode !== null) throw Error('Chrome exited early');
            const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null);
            return response?.ok && (await response.json()).find(target => target.url === origin);
        }, 'radar page');
        tab = await client(page.webSocketDebuggerUrl);
        await until(() => tab.evaluate(() => !!document.getElementById('extensionsMenu')), 'fixture menu');
        const listeners = async () => (await tab.send('Runtime.evaluate', {
            expression: '[window,document,...(window.detached || [])].map(t=>Object.values(getEventListeners(t)).flat().length)',
            includeCommandLineAPI: true, returnByValue: true,
        })).result.value;
        const initial = await listeners();
        const key = async (key, code, windowsVirtualKeyCode) => {
            for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
        };
        const size = width => tab.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
        const capture = async name => {
            if (!process.env.QUILVORI_RADAR_SAMPLE_DIR) return;
            const { data } = await tab.send('Page.captureScreenshot');
            await writeFile(path.join(process.env.QUILVORI_RADAR_SAMPLE_DIR, name + '.png'), Buffer.from(data, 'base64'));
        };
        await size(390);
        await tab.evaluate(setupRadar, eventTypes);
        assert.deepEqual(loads, []);
        await tab.evaluate(enableRadar);
        assert.deepEqual(loads.sort(), ['/cliche-radar.js', '/text-analysis.js']);
        await key('Enter', 'Enter', 13);
        await tab.evaluate(inspectRadar, 390);
        await capture('radar-mobile');
        await tab.evaluate(() => { window.action('close').click(); window.wand().focus(); });
        await size(1440);
        await key(' ', 'Space', 32);
        await tab.evaluate(inspectRadar, 1440);
        await capture('radar-desktop');
        await tab.evaluate(exerciseRadar, languages, preferenceKey);
        await size(390);
        await tab.evaluate(stressRadar, preferenceKey);
        await tab.evaluate(restartRadar, preferenceKey);
        const final = await listeners();
        assert.deepEqual(final.slice(0, 2), initial);
        assert.ok(final.length >= 52 && final.slice(2).every(count => count === 0));
        assert.deepEqual(unexpected, []);
        assert.deepEqual(tab.exceptions, []);
    } finally {
        if (tab) {
            await tab.send('Browser.close').catch(() => {});
            tab.socket.close();
        }
        if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
            await new Promise(resolve => { chrome.once('exit', resolve); chrome.kill(); });
        }
        server.closeAllConnections();
        server.close();
        const actual = await realpath(profile);
        assert.equal(path.dirname(actual), parent);
        assert.match(path.basename(actual), /^quilvori-radar-/);
        await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
});

async function setupRadar(eventTypes) {
    document.body.style.cssText = 'background:#161a23;color:#f3f4f7;font:16px system-ui;--SmartThemeBlurTintColor:#262c38;' +
        '--SmartThemeBodyColor:#f3f4f7;--SmartThemeBorderColor:#ffffff30;--SmartThemeQuoteColor:#93e0ce';
    const { mountCompanion } = await import('/index.js');
    const listeners = new Map();
    const bus = {
        isReady: true,
        on(key, fn) { if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
        removeListener(key, fn) { listeners.get(key)?.delete(fn); },
        async emit(key, ...args) { for (const fn of [...listeners.get(key) ?? []]) await fn(...args); },
        count: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    };
    window.check = (ok, message) => { if (!ok) throw Error(message); };
    window.detached = [];
    window.writes = [];
    window.originalFetch = window.fetch;
    window.ctx = {
        profileId: 'fixture', eventSource: bus, eventTypes, getCurrentLocale: () => document.documentElement.lang,
        characterId: 0, characters: [{ avatar: 'Private.png' }], chatId: 0,
        chat: [
            { is_user: true, mes: 'PRIVATE 心头一紧' },
            { mes: '<think>PRIVATE 嘴角勾起</think>她心头一紧，收起了桌上的信。<tool_call>PRIVATE 下一秒</tool_call>',
                extra: { reasoning: 'PRIVATE 眼底闪过' } },
            { is_user: true, mes: '是谁在敲门？' },
            { mes: '楼梯上响起了脚步声。她心头一紧，呼吸一滞。' },
            { mes: '就在这时，门缝里滑进来一张船票。房间里落针可闻。' },
            { mes: '“下一秒呢？”她心头一紧，认出了船票上的日期。' },
        ],
        extensionSettings: { private: 'SECRET' }, saveChat: () => writes.push('chat'), saveSettingsDebounced: () => writes.push('settings'),
    };
    window.before = JSON.stringify([ctx.chat, ctx.extensionSettings]);
    window.SillyTavern = { getContext: () => ctx };
    const options = { moduleSettings: { story: false, presetDrawer: false, packImport: false, clicheRadar: false },
        saveModuleSettings() {}, loaders: { host: async () => ({}) } };
    window.runtime = mountCompanion(options);
    await runtime.ready;
    window.duplicate = () => mountCompanion(options);
    window.label = (await import('/strings.js')).label;
    window.wand = () => document.querySelector('#quilvori-cliche-radar-wand');
    window.settings = () => document.querySelector('#quilvori-cliche-radar-settings');
    window.dialog = () => document.querySelector('#quilvori-cliche-radar');
    window.action = name => dialog().querySelector('[data-action="' + name + '"]');
    window.total = () => Number(dialog().querySelector('[data-total]').dataset.total);
    window.baseCount = bus.count();
    window.hub = window.QuilvoriCompanionHub;
    check(!wand() && !settings() && !window.TAClicheRadar && !window.TATextSpans && hub.activeLeases === 1, 'eager load');
    window.fit = () => {
        const rect = dialog().getBoundingClientRect();
        check(rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight, 'outside viewport');
        for (const el of [dialog(), ...dialog().querySelectorAll('.qs-radar-scroll, aside, article, blockquote, pre, .qs-radar-row')]) {
            check(el.scrollWidth <= el.clientWidth + 1, 'overflow in ' + el.tagName + '.' + el.className);
        }
    };
}

async function enableRadar() {
    const { check, hub, runtime, wand, settings } = window;
    const right = { profileId: 'fixture', workId: 'character:Private.png', featureId: 'cliche-radar', right: 'write' };
    const writer = hub.acquire(right);
    check(writer.status === 'granted', 'fixture writer');
    await runtime.enableModule('clicheRadar');
    check(runtime.state('clicheRadar').status === 'read-only' && !runtime.state('clicheRadar').reason, 'not read-only');
    check(wand()?.parentNode.id === 'extensionsMenu' && settings()?.parentNode.id === 'extensions_settings2', 'entry points');
    const other = window.duplicate();
    await other.ready;
    check(other.state('clicheRadar').reason === 'owner-conflict' && document.querySelectorAll('#quilvori-cliche-radar-wand').length === 1,
        'duplicate display');
    other.dispose();
    const original = wand();
    hub.release(writer);
    await runtime.ready;
    check(hub.activeLeases === 2 && wand() === original, 'writer release remounted radar');
    wand().focus();
}

function inspectRadar(width) {
    const { check, dialog, total, fit } = window;
    check(innerWidth === width && dialog()?.open && total() === 6, 'keyboard open at ' + width);
    check(!dialog().textContent.includes('PRIVATE'), 'private excerpt');
    const rows = [...dialog().querySelectorAll('[data-category="reaction"] article')];
    check(rows.map(row => row.dataset.term).join() === 'zh.heart,zh.breath', 'frequency order');
    check(rows[0].querySelector('small').textContent === '#2' && rows[0].querySelectorAll('blockquote').length === 2, 'floor and paging');
    check([...dialog().querySelectorAll('bdi,blockquote,mark,pre')].every(el => el.dataset.noTranslate === ''), 'translation boundary');
    fit();
}

async function exerciseRadar(languages, key) {
    const { ctx, check, dialog, total, action, label, fit } = window;
    const emit = name => ctx.eventSource.emit(ctx.eventTypes[name]);
    action('more').click();
    check(dialog().querySelectorAll('[data-term="zh.heart"] blockquote').length === 3 && !action('more'), 'load more');
    action('allow').click();
    check(total() === 3 && !dialog().querySelector('[data-term="zh.heart"]'), 'filtered');
    check(JSON.parse(localStorage.getItem(key)).whitelistByLang.zh[0] === '心头一紧', 'wrong language');
    const blocked = dialog().querySelectorAll('details')[1];
    blocked.open = true;
    check(blocked.querySelector('bdi[data-no-translate]').textContent === '心头一紧', 'whitelist term');
    const pre = dialog().querySelector('pre');
    const clipboard = value => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
    const copied = [];
    clipboard({ writeText: async text => copied.push(text) });
    const report = TAClicheRadar.recompute(ctx.chat.map(m => ({ role: m.is_user ? 'user' : 'assistant', content: m.mes })),
        { whitelist: ['心头一紧'] });
    for (const lang of [...languages, 'other']) {
        document.documentElement.lang = lang;
        await emit('SETTINGS_LOADED');
        check(dialog().querySelector('h3').textContent === label('clicheRadar'), lang);
        action('draft').click();
        const expected = TAClicheRadar.buildRuleDraft(report, lang === 'other' ? 'en' : lang);
        check(pre.dataset.noTranslate === '' && pre.textContent === expected && !pre.textContent.includes('心头一紧'), 'draft ' + lang);
        action('copy').click();
        await Promise.resolve();
        check(copied.at(-1) === expected && dialog().textContent.includes(label('radarCopied')), 'copy ' + lang);
        fit();
    }
    for (const value of [undefined, { writeText: async () => { throw Error('denied'); } }]) {
        clipboard(value);
        window.getSelection().removeAllRanges();
        action('copy').click();
        await Promise.resolve();
        check(window.getSelection().toString() === pre.textContent && dialog().textContent.includes(label('radarManual')), 'manual copy');
    }
    action('restore').click();
    check(total() === 6 && !pre.textContent && !action('restore'), 'undo allow');
    blocked.open = false;
    const quotes = dialog().querySelector('input[type=checkbox]');
    quotes.click();
    check(total() === 7, 'include dialogue');
    quotes.click();
    check(total() === 6, 'skip dialogue');
    check(JSON.stringify([ctx.chat, ctx.extensionSettings]) === window.before, 'mutated host state');
    check(localStorage.length === 1 && !/PRIVATE|SECRET|门缝|Private\.png/.test(localStorage.getItem(key)), 'leaked data');
}

async function stressRadar(key) {
    const { ctx, check, dialog, action, total, label, fit } = window;
    const original = ctx.chat, payload = '<img src=x onerror=window.pwned=1>', long = 'a'.repeat(64);
    const text = payload + ' ' + long;
    ctx.chat = [{ mes: text }];
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    dialog().querySelector('details').open = true;
    const input = dialog().querySelector('textarea');
    for (const value of [' ', 'IN THAT MOMENT', 'two\nlines', long + 'b']) {
        input.value = value;
        action('add').click();
        check(dialog().querySelector('[role=alert]').textContent && total() === 0, 'accepted invalid custom expression');
    }
    for (const value of [long, payload]) {
        input.value = value;
        action('add').click();
    }
    check(total() === 2 && dialog().querySelector('[data-category=custom]') && dialog().textContent.includes(payload), 'custom expressions');
    check(dialog().querySelectorAll('aside bdi[data-no-translate]').length === 2, 'custom term boundary');
    action('draft').click();
    check(dialog().querySelector('pre').textContent.includes(payload) && !dialog().querySelector('img') && !window.pwned, 'unsafe markup');
    for (const lang of ['ru', 'th', 'ko', 'en', 'ja', 'zh']) {
        document.documentElement.lang = lang;
        await ctx.eventSource.emit(ctx.eventTypes.SETTINGS_LOADED);
        action('draft').click();
        fit();
    }
    action('allow').click();
    check(total() === 1 && JSON.parse(localStorage.getItem(key)).whitelistByLang.custom[0] === payload, 'custom allow');
    dialog().querySelectorAll('details')[1].open = true;
    fit();
    action('restore').click();
    action('remove').click();
    action('remove').click();
    check(!total() && !action('remove'), 'custom delete');
    ctx.chat = original;
    ctx.chatId = null;
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    check(!total() && dialog().textContent.includes(label('radarNoChat')), 'no chat');
    check(!action('draft').getClientRects().length, 'empty report must hide draft controls');
    ctx.chatId = 0;
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    check(total() === 6, 'chat zero');
    ctx.groupId = 0;
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    window.settings().click();
    check(dialog().open && total() === 6, 'group zero');
    delete ctx.groupId;
    const characterId = ctx.characterId;
    delete ctx.characterId;
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    window.settings().click();
    check(!total() && dialog().textContent.includes(label('radarNoChat')), 'homepage');
    ctx.characterId = characterId;
    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    window.settings().click();
    check(total() === 6, 'settings entry');
}

async function restartRadar(key) {
    const { runtime, ctx, hub, baseCount, check, dialog, action, settings, wand, total, label } = window;
    const active = ctx.eventSource.count();
    check(active === baseCount + 14, 'event subscriptions');
    localStorage.setItem(key, '{');
    for (let i = 0; i < 10; i++) {
        window.detached.push(wand(), settings(), dialog(), dialog().querySelector('input'), dialog().querySelector('textarea'));
        await runtime.disableModule('clicheRadar');
        check(!wand() && !settings() && !dialog() && !window.detached.at(-3).open, 'residual controls');
        check(hub.activeLeases === 1 && ctx.eventSource.count() === baseCount, 'residual leases or listeners');
        await runtime.enableModule('clicheRadar');
        check(hub.activeLeases === 2 && ctx.eventSource.count() === active, 'duplicate subscription');
        settings().click();
        check(dialog().open && dialog().querySelector('aside [role=status]').innerText === label('radarMemory'), 'missing storage notice');
        if (!i) action('allow').click();
        check(total() === 3 && localStorage.getItem(key) === '{', 'failed temporary preferences');
    }
    let reject;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: () => new Promise((_, fail) => { reject = fail; }),
    } });
    action('draft').click();
    action('copy').click();
    const previous = dialog();
    runtime.dispose();
    reject(Error('denied'));
    await Promise.resolve();
    check(!previous.open && !previous.textContent.includes(label('radarManual')), 'late clipboard callback');
    check(!wand() && !settings() && !dialog() && !hub.activeLeases && !ctx.eventSource.count(), 'dispose');
    check(window.originalFetch === window.fetch && !window.writes.length && !window.pwned, 'side effects');
    check(JSON.stringify([ctx.chat, ctx.extensionSettings]) === window.before, 'mutated chat or settings');
}
