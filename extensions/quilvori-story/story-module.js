import './rules.js';
import { label } from './strings.js';
import { assess, exportTurn, mountCapture, recorded } from './trace.js';
import { createScope, isHostGenerating, isHostSaving } from './runtime.js';

const rules = globalThis.TAStoryRules;
const isGroup = ctx => ctx.groupId !== undefined && ctx.groupId !== null && ctx.groupId !== '';
function chatKey(ctx) {
    if (isGroup(ctx)) return '';
    const id = ctx.getCurrentChatId?.() ?? ctx.chatId, avatar = ctx.characters?.[ctx.characterId]?.avatar;
    return avatar && id !== undefined && id !== null && id !== '' ? JSON.stringify([avatar, id]) : '';
}
function speakerFor(ctx) {
    return chatKey(ctx) ? String(ctx.characters[ctx.characterId]?.name || ctx.name2 || '') : '';
}

export function mountStory({ getContext, scope = createScope(), host = {}, worldInfo, openai, regex, chats, bookmarks, utils,
    activity = {}, readOnly = false, canWrite = () => !readOnly, commitWrite = () => true, active = scope.isActive }) {
    const { eventSource: bus, eventTypes: events } = getContext();
    const { getSortedEntries } = worldInfo;
    const generating = () => isHostGenerating(getContext(), host.legacy);
    const saving = () => isHostSaving(getContext(), host.legacy);
    const hasDraft = () => Boolean(document.getElementById('send_textarea')?.value || chats.hasPendingFileAttachment());
    const notice = scope.guard((key, error = false) => {
        const toast = globalThis.toastr;
        if (toast) toast[error ? 'error' : 'info'](label(key));
    });

    let catalogue = [];
    let catalogueKey = '';
    let refreshId = 0;
    let busy = false;
    let hiddenSpeaker = false;
    const tools = new Set();
    scope.trackCleanup(() => {
        if (activity.story === scope) delete activity.story;
        for (const button of tools) button.remove();
        tools.clear();
    });

    if (!readOnly) {
        // Only the per-scan candidate copies change. ST retains its normal
        // keyword, recursion, probability and budget rules after a gate opens.
        scope.onBus(bus, events.WORLDINFO_ENTRIES_LOADED, buckets => {
            const ctx = getContext();
            if (!chatKey(ctx) || !canWrite()) return;
            const lists = [buckets.globalLore, buckets.characterLore, buckets.chatLore, buckets.personaLore].filter(Array.isArray);
            const rows = assess(lists.flat(), ctx.chat, hiddenSpeaker ? '' : speakerFor(ctx));
            for (const row of rows) row.entry.disable = row.status !== 'eligible';
        }, 'makeLast');
        scope.onBus(bus, events.GENERATION_STARTED, (type, _options, dryRun) => {
            if (!dryRun) hiddenSpeaker = type === 'impersonate';
        });
        scope.trackCleanup(mountCapture(getContext, chatKey, speakerFor, { openai, worldInfo, regex, canWrite, commitWrite }));
    }

    function afterGeneration() {
        hiddenSpeaker = false;
        // The host removes body[data-generating] after dispatching this event.
        queueMicrotask(scope.guard(redraw));
    }
    scope.onBus(bus, events.GENERATION_ENDED, afterGeneration);
    scope.onBus(bus, events.GENERATION_STOPPED, afterGeneration);

    function actionButton(text, ruleId, choice) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu_button';
        button.textContent = text;
        button.dataset.qsRule = ruleId;
        button.dataset.qsChoice = choice;
        button.disabled = readOnly || busy || generating();
        button.dataset.noTranslate = '';
        return button;
    }

    function renderChoices() {
        const ctx = getContext();
        const form = document.getElementById('send_form');
        if (!form) return;
        let bar = document.getElementById('quilvori-story-actions');
        if (!bar) {
            bar = scope.trackNode(document.createElement('div'));
            bar.id = 'quilvori-story-actions';
            bar.setAttribute('role', 'group');
            bar.setAttribute('aria-label', label('choices'));
            form.prepend(bar);
        }
        const children = [];
        if (catalogueKey && catalogueKey === chatKey(ctx)) {
            const rows = assess(catalogue, ctx.chat, speakerFor(ctx));
            for (const { rule, status, choice } of rows) {
                if (status !== 'locked' || choice) continue;
                children.push(actionButton(rule.reveal, rule.id, 'reveal'));
                if (rule.alternative) children.push(actionButton(rule.alternative, rule.id, 'alternative'));
            }
            if (children.length) {
                const heading = document.createElement('span');
                heading.className = 'qs-caption';
                heading.textContent = label('choices');
                children.unshift(heading);
            }
            if (rows.some(row => row.status === 'invalid')) {
                const warning = document.createElement('span');
                warning.className = 'qs-caption qs-warning';
                warning.textContent = label('invalid');
                children.push(warning);
            }
        }
        bar.hidden = !children.length;
        bar.replaceChildren(...children);
    }

    async function refreshCatalogue() {
        const key = chatKey(getContext()), serial = ++refreshId;
        if (catalogueKey !== key) {
            catalogueKey = ''; catalogue = []; renderChoices();
        }
        if (!key) return;
        let entries;
        try { entries = await getSortedEntries(); }
        catch { entries = []; }
        if (!active() || serial !== refreshId || chatKey(getContext()) !== key) return;
        catalogue = entries.filter(entry => rules.hasRule(entry));
        catalogueKey = key;
        redraw();
    }

    function tool(container, kind, text, hint, icon) {
        let button = container.querySelector('[data-qs-' + kind + ']');
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.className = 'mes_button quilvori-story-tool';
            button.setAttribute('data-qs-' + kind, '');
            const symbol = document.createElement('i');
            symbol.className = 'fa-solid ' + icon;
            symbol.setAttribute('aria-hidden', 'true');
            button.append(symbol, document.createElement('span'));
            tools.add(button);
            container.append(button);
        }
        button.title = label(hint);
        button.disabled = kind === 'replay' && (readOnly || busy || generating());
        button.lastElementChild.textContent = label(text);
    }

    function renderTools() {
        for (const button of tools) if (button.isConnected === false) tools.delete(button);
        const ctx = getContext();
        if (!chatKey(ctx)) return;
        for (const row of document.querySelectorAll('#chat .mes[mesid]')) {
            const id = Number(row.getAttribute('mesid')), message = ctx.chat[id];
            if (!message || message.is_user || message.is_system) continue;
            const controls = row.querySelector('.extraMesButtons');
            if (!controls) continue;
            const hasReceipt = !!recorded(message);
            tool(controls, 'trace', 'trace', 'traceHint', 'fa-file-arrow-down');
            tool(controls, 'replay', hasReceipt ? 'replay' : 'reconstruct', 'replayHint', 'fa-code-branch');
        }
    }

    async function generateIfReady(key, choice) {
        const ctx = getContext();
        if (!key || !active() || chatKey(ctx) !== key || !canWrite()) return;
        if (ctx.onlineStatus === 'no_connection' || hasDraft() || generating()) {
            if (choice) notice('added');
            return;
        }
        // The current user turn already exists. Prevent a duplicate default user
        // message (ST's send_if_empty) and never feed rule labels into slash commands.
        await ctx.generate('normal', { automatic_trigger: true });
    }

    async function choose(button) {
        const key = chatKey(getContext());
        if (!key || catalogueKey !== key) return notice('changed');
        if (generating() || saving()) return notice('busy');
        const before = getContext();
        const lane = { last: before.chat.at(-1), length: before.chat.length, swipe: before.chat.at(-1)?.swipe_id };
        const entries = await getSortedEntries();
        if (!active() || !canWrite()) return;
        const ctx = getContext();
        if (chatKey(ctx) !== key || generating() || saving() || ctx.chat.length !== lane.length
            || ctx.chat.at(-1) !== lane.last || ctx.chat.at(-1)?.swipe_id !== lane.swipe) return notice('changed');
        const choice = button.dataset.qsChoice;
        if (choice !== 'reveal' && choice !== 'alternative') return;
        const row = assess(entries, ctx.chat, speakerFor(ctx)).find(item => item.rule?.id === button.dataset.qsRule);
        if (!row || row.status !== 'locked' || row.choice || row.rule[choice] !== button.textContent) {
            await refreshCatalogue();
            return notice('changed');
        }
        const text = row.rule[choice];
        const marker = rules.marker(row.rule, choice, text);
        if (!marker || !text) return notice('changed');
        // Persist the author-approved action and its exact visible text together.
        // An unrelated typed message with identical text cannot unlock a rule.
        const message = {
            name: ctx.name1, is_user: true, is_system: false, send_date: new Date().toISOString(),
            mes: text, extra: { quilvori_story_event: marker },
        };
        const user_avatar = host.legacy?.user_avatar;
        if (user_avatar && Object.hasOwn(ctx.powerUserSettings?.personas || {}, user_avatar)) {
            message.force_avatar = ctx.getThumbnailUrl('persona', user_avatar);
        }
        ctx.chatMetadata.tainted = true;
        const index = ctx.chat.push(message) - 1;
        ctx.addOneMessage(message);
        await ctx.saveChat();
        if (!active() || !commitWrite() || chatKey(getContext()) !== key || ctx.chat[index] !== message) return;
        await bus.emit(events.MESSAGE_SENT, index);
        if (!active() || !canWrite() || chatKey(getContext()) !== key || ctx.chat[index] !== message) return;
        await bus.emit(events.USER_MESSAGE_RENDERED, index);
        if (active() && ctx.chat.at(-1) === message) await generateIfReady(key, true);
    }

    async function handleReply(button) {
        const ctx = getContext(), key = chatKey(ctx), element = button.closest('.mes[mesid]');
        if (!key || !element) return notice('single');
        const index = Number(element.getAttribute('mesid')), message = ctx.chat[index];
        if (!message || message.is_user || message.is_system) return notice('changed');
        if (button.hasAttribute('data-qs-trace')) {
            const entries = recorded(message) ? [] : await getSortedEntries();
            if (!active()) return;
            if (chatKey(getContext()) !== key || ctx.chat[index] !== message) return notice('changed');
            const trace = exportTurn(ctx, index, entries, speakerFor(ctx));
            utils.download(JSON.stringify(trace, null, 2), 'quilvori-story-turn-' + (index + 1) + '.json', 'application/json');
            return;
        }
        if (generating() || saving()) return notice('busy');
        if (!ctx.chat[index - 1]?.is_user || ctx.chat[index - 1].is_system) return notice('preceding');
        if (hasDraft()) return notice('draft');
        if (ctx.onlineStatus === 'no_connection') return notice('offline');
        const character = ctx.characters[ctx.characterId]?.avatar;
        const branch = await bookmarks.branchChat(index - 1);
        if (!active() || (branch && !commitWrite())) return;
        const next = getContext();
        if (!branch || next.getCurrentChatId() !== branch || next.characters[next.characterId]?.avatar !== character) return notice('changed');
        await generateIfReady(chatKey(next), false);
    }

    scope.onDom(document, 'click', async event => {
        const button = event.target.closest?.('#quilvori-story-actions [data-qs-choice], #chat [data-qs-trace], #chat [data-qs-replay]');
        if (!button || !active()) return;
        if (button.hasAttribute('data-qs-trace')) {
            try { await handleReply(button); }
            catch (error) {
                if (active()) console.error('[Quilvori] Could not export the turn', error);
                notice('failed', true);
            }
            return;
        }
        if (readOnly || !canWrite()) return;
        if (busy) return notice('busy');
        busy = true;
        activity.story = scope;
        renderChoices(); renderTools();
        try {
            if (button.hasAttribute('data-qs-choice')) await choose(button);
            else await handleReply(button);
        } catch (error) {
            if (active()) console.error('[Quilvori] Story action failed', error);
            notice('failed', true);
        } finally {
            busy = false;
            if (activity.story === scope) delete activity.story;
            redraw();
        }
    });

    function redraw() {
        if (!active()) return;
        renderChoices();
        renderTools();
    }
    function reload() {
        hiddenSpeaker = false;
        return refreshCatalogue();
    }
    for (const event of [events.CHAT_CHANGED, events.WORLDINFO_UPDATED, events.WORLDINFO_SETTINGS_UPDATED,
        events.PERSONA_CHANGED, events.CHARACTER_EDITED]) {
        scope.onBus(bus, event, reload);
    }
    for (const event of [events.USER_MESSAGE_RENDERED, events.CHARACTER_MESSAGE_RENDERED, events.MORE_MESSAGES_LOADED,
        events.MESSAGE_SWIPED, events.MESSAGE_SWIPE_DELETED, events.MESSAGE_EDITED, events.MESSAGE_DELETED, events.MESSAGE_UPDATED]) {
        scope.onBus(bus, event, redraw);
    }
    void refreshCatalogue();
    return scope.dispose;
}
