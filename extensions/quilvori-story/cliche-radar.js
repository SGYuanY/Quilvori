import { createScope, isHostGenerating, workScope } from './runtime.js';
import { currentLanguage, label } from './strings.js';

const languages = ['zh', 'en', 'ja', 'ru', 'ko', 'th', 'custom'];
const preferenceKey = 'quilvori.companion.cliche-radar.v1';
const temporary = new WeakMap();
const radar = () => globalThis.TAClicheRadar;
const idKey = id => Number.isSafeInteger(id) || (typeof id === 'string' && id.trim()) ? String(id) : null;
const hasCalls = value => Array.isArray(value) ? value.length > 0 : !!value;

function branch(ctx) {
    const work = workScope(ctx), id = idKey(ctx.getCurrentChatId?.() ?? ctx.chatId);
    return work === 'global' || id === null ? null : JSON.stringify([work, id]);
}

// Keep empty slots so floor numbers and cache keys stay aligned with ST.
// Never forward a host message, reasoning, inactive swipe or tool payload.
export function projectChat(ctx, generating = false, branchId = branch(ctx)) {
    if (!branchId || !Array.isArray(ctx.chat)) return [];
    const chat = ctx.chat, limit = radar().limits.floors;
    // One extra empty slot preserves the core's truncation notice.
    const messages = new Array(Math.min(chat.length, limit + 1));
    for (let floor = 0; floor < Math.min(chat.length, limit); floor++) {
        const m = chat[floor];
        if (!m || typeof m !== 'object' || Array.isArray(m) || m.is_user === true || m.is_system === true ||
            m.role === 'user' || m.role === 'system' || m.role === 'tool' || m.extra?.is_tool === true ||
            [m.toolCalls, m.tool_calls, m.extra?.tool_calls, m.extra?.tool_invocations].some(hasCalls) ||
            typeof m.mes !== 'string') continue;
        const swipeIndex = Number.isSafeInteger(m.swipe_id) ? m.swipe_id : 0;
        messages[floor] = m.streaming === true || m.extra?.is_streaming === true || (generating && floor === chat.length - 1)
            ? { role: 'assistant', swipeIndex, streaming: true }
            : { role: 'assistant', swipeIndex, content: m.mes };
    }
    return messages;
}

export function excerpt(content, { start, end, prose }) {
    let left = Math.max(prose.start, start - 30), right = Math.min(prose.end, end + 30);
    if (left < start && /[\udc00-\udfff]/.test(content[left])) left++;
    if (right > end && /[\ud800-\udbff]/.test(content[right - 1])) right--;
    return [content.slice(left, start), content.slice(start, end), content.slice(end, right)];
}

function preferences() {
    const { defaults, terms, key } = radar();
    const builtIn = new Map(defaults.map(entry => [key(entry.term), entry.lang]));
    const data = { version: 1, ignoreQuotes: true, customTerms: [],
        whitelistByLang: Object.fromEntries(languages.map(lang => [lang, []])) };
    let storage;
    try { storage = globalThis.localStorage; } catch { /* Storage can be disabled by browser policy. */ }
    const page = storage ?? globalThis;
    function fallback() { temporary.set(page, data); }
    try {
        const raw = temporary.has(page) ? null : storage.getItem(preferenceKey);
        if (temporary.has(page) || raw !== null) {
            const saved = temporary.get(page) ?? JSON.parse(raw);
            if (saved?.version !== 1 || typeof saved.ignoreQuotes !== 'boolean' || !Array.isArray(saved.customTerms) ||
                !saved.whitelistByLang || !languages.every(lang => Array.isArray(saved.whitelistByLang[lang]))) {
                throw Error('Invalid preferences');
            }
            data.ignoreQuotes = saved.ignoreQuotes;
            data.customTerms = terms(saved.customTerms).filter(term => !builtIn.has(key(term)));
            const custom = new Set(data.customTerms.map(key));
            // Only known terms in their original bucket can survive a reload.
            for (const lang of languages) {
                data.whitelistByLang[lang] = terms(saved.whitelistByLang[lang], defaults.length + radar().limits.terms)
                    .filter(term => lang === 'custom' ? custom.has(key(term)) : builtIn.get(key(term)) === lang);
            }
        }
    } catch { fallback(); }
    return {
        data,
        get temporary() { return temporary.has(page); },
        save() {
            if (temporary.has(page)) return fallback();
            try { storage.setItem(preferenceKey, JSON.stringify(data)); } catch { fallback(); }
        },
    };
}

export function createChatRadar({ getContext, scope, host = {} }, changed = () => {}) {
    const { createTracker, key, defaults, limits, terms } = radar();
    const tracker = createTracker(), prefs = preferences(), { data } = prefs;
    const whitelist = () => Object.values(data.whitelistByLang).flat();
    let messages = [], report = tracker.snapshot(), generation;
    function observeIgnored(busy, ready = false) {
        if (!generation?.ignored) return;
        if (busy) generation.seenBusy = true;
        else if (generation.seenBusy || ready) generation = undefined;
    }
    function sync() {
        const ctx = getContext(), branchId = branch(ctx);
        const busy = isHostGenerating(ctx, host.legacy);
        if (generation?.branchId !== branchId || (generation?.ended && !busy)) generation = undefined;
        // Neither a preview nor impersonation appends an assistant reply.
        // A new floor can arrive before the idle flag was observed.
        if (generation?.ignored && ctx.chat?.length > generation.floors) generation = undefined;
        observeIgnored(busy);
        const generating = generation ? !generation.ignored : busy;
        messages = projectChat(ctx, generating, branchId);
        report = tracker.sync(messages, { branchId, customTerms: data.customTerms, ignoreQuotes: data.ignoreQuotes,
            whitelist: whitelist() });
        changed();
        return report;
    }
    function updateWhitelist() {
        prefs.save();
        report = tracker.setWhitelist(whitelist());
        changed();
    }
    function start(type, _options, dryRun) {
        const ignored = type === 'impersonate' || dryRun === true;
        if (ignored && generation && !generation.ignored) return;
        const ctx = getContext();
        if (dryRun === true && !isHostGenerating(ctx, host.legacy)) {
            observeIgnored(false);
            return;
        }
        const current = { branchId: branch(ctx), type, ignored, floors: ctx.chat?.length ?? 0 };
        generation = current;
        sync();
        // ST may never emit GENERATION_ENDED for these operations. Watch
        // the host flag alone, including when it rises after the start event.
        if (ignored) scope.setTimeout(function check() {
            if (generation !== current) return;
            observeIgnored(isHostGenerating(getContext(), host.legacy));
            if (generation === current) scope.setTimeout(check, 50);
        }, 0);
    }
    function finish() {
        // ST can clear its generating flag just after dispatching the event.
        // Check only that flag while waiting, never rescan streaming tokens.
        const ending = { branchId: branch(getContext()), ignored: generation?.ignored, ended: true };
        generation = ending;
        function settle() {
            if (generation !== ending) return;
            if (isHostGenerating(getContext(), host.legacy)) return scope.setTimeout(settle, 50);
            sync();
        }
        sync();
        if (generation === ending) scope.setTimeout(settle, 0);
    }
    const { eventSource: bus, eventTypes: events = {} } = getContext();
    for (const name of ['CHAT_CHANGED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_RECEIVED', 'MESSAGE_EDITED',
        'MESSAGE_UPDATED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_SWIPE_DELETED', 'MORE_MESSAGES_LOADED',
        'SETTINGS_LOADED']) scope.onBus(bus, events[name], () => { sync(); });
    scope.onBus(bus, events.GENERATION_STARTED, start);
    scope.onBus(bus, events.IMPERSONATE_READY, () => {
        if (generation?.type === 'impersonate') observeIgnored(isHostGenerating(getContext(), host.legacy), true);
    });
    scope.onBus(bus, events.GENERATION_ENDED, finish);
    scope.onBus(bus, events.GENERATION_STOPPED, finish);
    scope.trackCleanup(() => {
        tracker.clear();
        messages = [];
        report = tracker.snapshot();
    });
    return {
        sync, prefs,
        get report() { return report; },
        excerpt: hit => excerpt(messages[hit.floor].content, hit),
        ignoreQuotes(value) {
            data.ignoreQuotes = value;
            prefs.save();
            sync();
        },
        add(value) {
            const [term] = terms([value]);
            if (!term || data.customTerms.length >= limits.terms || defaults.some(entry => key(entry.term) === key(term)) ||
                data.customTerms.some(item => key(item) === key(term))) return false;
            data.customTerms.push(term);
            prefs.save();
            sync();
            return true;
        },
        remove(term) {
            data.customTerms = data.customTerms.filter(item => item !== term);
            data.whitelistByLang.custom = data.whitelistByLang.custom.filter(item => key(item) !== key(term));
            prefs.save();
            sync();
        },
        allow(id) {
            const entry = report.counts.find(item => item.id === id);
            const allowed = whitelist();
            if (!entry || allowed.length >= defaults.length + limits.terms ||
                allowed.some(item => key(item) === key(entry.term))) return;
            data.whitelistByLang[entry.lang].push(entry.term);
            updateWhitelist();
        },
        restore(lang, term) {
            data.whitelistByLang[lang] = data.whitelistByLang[lang].filter(item => item !== term);
            updateWhitelist();
        },
    };
}

function node(tag, text, className) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function authored(tag, text) {
    const el = node(tag, text);
    el.dataset.noTranslate = '';
    return el;
}

function button(action, title) {
    const control = node('button', label(title), 'menu_button');
    control.type = 'button';
    control.dataset.action = action;
    return control;
}

function renderResults(target, session) {
    const { counts, hits } = session.report;
    const matches = new Map(counts.map(entry => [entry.id, []]));
    for (const hit of hits) matches.get(hit.entry.id).push(hit);
    const categories = { reaction: 'radarReaction', atmosphere: 'radarAtmosphere', transition: 'radarTransition',
        rhythm: 'radarRhythm', custom: 'radarCustom' };
    target.replaceChildren();
    function append(article, limit) {
        const list = matches.get(article.dataset.term);
        const more = article.querySelector('[data-action="more"]');
        const start = article.querySelectorAll('blockquote').length;
        for (const hit of list.slice(start, start + limit)) {
            const [before, word, after] = session.excerpt(hit);
            const quote = authored('blockquote');
            quote.append(authored('small', '#' + (hit.floor + 1)), authored('span', before),
                authored('mark', word), authored('span', after));
            article.insertBefore(quote, more);
        }
        if (start + limit >= list.length) more?.remove();
        else if (!more) article.append(button('more', 'radarMore'));
    }
    for (const [category, title] of Object.entries(categories)) {
        const entries = counts.filter(row => row.category === category);
        if (!entries.length) continue;
        const group = node('section');
        group.dataset.category = category;
        const heading = node('h4', label(title));
        heading.append(node('small', entries.reduce((n, row) => n + row.count, 0)));
        group.append(heading);
        for (const entry of entries) {
            const article = node('article'), row = node('div', undefined, 'qs-radar-row');
            article.dataset.term = entry.id;
            row.append(authored('bdi', entry.term), node('strong', '× ' + entry.count), button('allow', 'radarAllow'));
            article.append(row);
            append(article, 2);
            group.append(article);
        }
        target.append(group);
    }
    return article => append(article, 10);
}

export function mountClicheRadar({ scope = createScope(), getContext, host }) {
    const id = 'quilvori-cliche-radar';
    if (!scope.isActive() || document.getElementById(id + '-wand') || document.getElementById(id + '-settings')) return;
    const dialog = node('dialog'), header = node('header'), title = node('h3'), close = button('close', 'packClose');
    dialog.id = id;
    title.id = id + '-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const hint = node('p'), summary = node('div', undefined, 'qs-radar-row'), total = node('strong');
    total.setAttribute('role', 'status');
    const generate = button('draft', 'radarDraft'), limited = node('p'), notice = node('p');
    notice.setAttribute('role', 'status');
    header.append(title, close);
    summary.append(total, generate);
    const scroll = node('div', undefined, 'qs-radar-scroll'), columns = node('div', undefined, 'qs-radar-columns');
    const options = node('aside'), quotes = node('label'), checkbox = node('input'), caption = node('span');
    checkbox.type = 'checkbox';
    quotes.append(checkbox, caption);
    const custom = node('details'), customTitle = node('summary'), input = node('textarea');
    const tools = node('div', undefined, 'qs-radar-row'), add = button('add', 'radarAdd'), error = node('p');
    input.rows = 1;
    error.setAttribute('role', 'alert');
    const terms = node('div'), allowed = node('details'), allowedTitle = node('summary'), buckets = node('div');
    tools.append(input, add);
    custom.append(customTitle, tools, error, terms);
    allowed.append(allowedTitle, buckets);
    options.append(quotes, custom, allowed, notice);
    const results = node('div', undefined, 'qs-radar-results');
    const draft = node('section', undefined, 'qs-radar-draft'), output = authored('pre'), copy = button('copy', 'radarCopy');
    const feedback = node('span');
    feedback.setAttribute('role', 'status');
    output.tabIndex = 0;
    draft.hidden = true;
    draft.append(output, copy, feedback);
    columns.append(options, results);
    scroll.append(hint, summary, limited, draft, columns);
    dialog.append(header, scroll);
    const session = createChatRadar({ getContext, host, scope }, paint);
    let showMore, wand, settings;
    function entryLabels() {
        if (wand) wand.lastElementChild.textContent = label('clicheRadar');
        if (settings) settings.textContent = label('clicheRadar');
    }
    function list(parent, items, lang) {
        items.forEach((term, index) => {
            const row = node('div', undefined, 'qs-radar-row');
            const remove = lang ? button('restore', 'radarRestore') : button('remove', 'radarRemove');
            remove.dataset.index = index;
            if (lang) remove.dataset.bucket = lang;
            row.append(authored('bdi', term), remove);
            parent.append(row);
        });
    }
    function paint() {
        entryLabels();
        if (!dialog.open) return;
        const { report, prefs } = session;
        const { customTerms, ignoreQuotes, whitelistByLang } = prefs.data;
        title.textContent = label('clicheRadar');
        close.textContent = label('packClose');
        hint.textContent = label('radarHint');
        total.dataset.total = report.total;
        total.textContent = report.total ? label('radarTotal').replace('{count}', report.total).replace('{terms}', report.counts.length)
            : label(branch(getContext()) ? 'radarEmpty' : 'radarNoChat');
        limited.hidden = !report.limited;
        limited.textContent = label('radarLimited');
        notice.hidden = !prefs.temporary;
        notice.textContent = label('radarMemory');
        checkbox.checked = ignoreQuotes;
        caption.textContent = label('radarQuotes');
        customTitle.textContent = label('radarCustom') + ' · ' + customTerms.length;
        input.setAttribute('aria-label', label('radarCustom'));
        add.textContent = label('radarAdd');
        terms.replaceChildren();
        list(terms, customTerms);
        const count = Object.values(whitelistByLang).flat().length;
        allowedTitle.textContent = label('radarWhitelist') + ' · ' + count;
        buckets.replaceChildren();
        if (!count) buckets.append(node('p', label('radarNone')));
        for (const lang of languages) {
            const items = whitelistByLang[lang];
            if (!items.length) continue;
            buckets.append(node('strong', lang === 'custom' ? label('radarCustom') : lang.toUpperCase()));
            list(buckets, items, lang);
        }
        generate.hidden = !report.total;
        generate.textContent = label('radarDraft');
        copy.textContent = label('radarCopy');
        draft.hidden = true;
        output.textContent = feedback.textContent = error.textContent = '';
        showMore = renderResults(results, session);
    }
    function open() {
        if (dialog.open) return;
        session.sync();
        document.body.append(dialog);
        dialog.showModal();
        paint();
        scroll.scrollTop = 0;
    }
    function addTerm() {
        if (session.add(input.value)) input.value = '';
        else error.textContent = label('radarInvalid').replace('{length}', radar().limits.termLength)
            .replace('{limit}', radar().limits.terms);
        input.focus();
    }
    async function copyDraft() {
        const text = output.textContent;
        const current = () => scope.isActive() && dialog.open && !draft.hidden && output.textContent === text;
        try {
            await navigator.clipboard.writeText(text);
            if (current()) feedback.textContent = label('radarCopied');
        } catch {
            if (!current()) return;
            output.focus();
            const range = document.createRange();
            range.selectNodeContents(output);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            feedback.textContent = label('radarManual');
        }
    }
    scope.onDom(checkbox, 'change', () => session.ignoreQuotes(checkbox.checked));
    scope.onDom(input, 'keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            addTerm();
        }
    });
    scope.onDom(dialog, 'click', event => {
        const control = event.target.closest('button');
        if (!control || !dialog.open) return;
        const { action, index, bucket } = control.dataset;
        const { customTerms, whitelistByLang } = session.prefs.data;
        if (action === 'close') dialog.close();
        else if (action === 'add') addTerm();
        else if (action === 'remove') session.remove(customTerms[index]);
        else if (action === 'restore') session.restore(bucket, whitelistByLang[bucket][index]);
        else if (action === 'allow') session.allow(control.closest('article').dataset.term);
        else if (action === 'more') showMore(control.closest('article'));
        else if (action === 'draft') {
            output.textContent = radar().buildRuleDraft(session.report, currentLanguage());
            draft.hidden = false;
            output.focus();
        } else if (action === 'copy') return copyDraft();
    });
    scope.onDom(dialog, 'close', () => {
        if (dialog.open) return;
        showMore = null;
        results.replaceChildren();
        output.textContent = '';
        dialog.remove();
    });
    scope.trackCleanup(() => {
        if (dialog.open) dialog.close();
        dialog.remove();
    });

    const panel = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (panel) {
        settings = scope.trackNode(button('open', 'clicheRadar'));
        settings.id = id + '-settings';
        settings.setAttribute('aria-haspopup', 'dialog');
        scope.onDom(settings, 'click', open);
        panel.append(settings);
    }
    const menu = document.getElementById('extensionsMenu');
    if (menu) {
        wand = scope.trackNode(node('div', undefined, 'list-group-item flex-container flexGap5'));
        wand.id = id + '-wand';
        wand.tabIndex = 0;
        wand.setAttribute('role', 'button');
        wand.setAttribute('aria-haspopup', 'dialog');
        wand.append(node('i', undefined, 'fa-solid fa-magnifying-glass extensionsMenuExtensionButton'),
            node('span', label('clicheRadar')));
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
