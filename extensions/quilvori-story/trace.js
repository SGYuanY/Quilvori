import { createScope } from './runtime.js';

// Existing receipts use ST's seed-zero cyrb53 checksum. Keep the synchronous
// reader usable before a story mount and without importing host UI modules.
function getStringHash(text) {
    if (typeof text !== 'string') return 0;
    let low = 0xdeadbeef, high = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        low = Math.imul(low ^ unit, 2654435761);
        high = Math.imul(high ^ unit, 1597334677);
    }
    const mix = (a, b) => Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    low = mix(low, high);
    high = mix(high, low);
    return (high & 0x1fffff) * 2 ** 32 + (low >>> 0);
}

export const TRACE = 'quilvori_story_trace';
const EVENT = 'quilvori_story_event';
const FORMAT = 'quilvori-story-turn';
const EVIDENCE_SOURCE = 'st-world-info-message';
const regular = new Set(['normal', 'regenerate', 'swipe']);
const address = entry => JSON.stringify([entry.world, String(entry.uid)]);
const historyHash = history => getStringHash(JSON.stringify(history));

export function assess(entries, messages, speaker) {
    const rules = globalThis.TAStoryRules;
    const gated = entries.filter(entry => rules.hasRule(entry)).map(entry => ({ entry, rule: rules.rule(entry) }));
    if (!gated.length) return [];
    const evaluate = rules.evaluator(messages, speaker);
    const counts = new Map();
    for (const { rule } of gated) {
        if (rule) counts.set(rule.id, (counts.get(rule.id) || 0) + 1);
    }
    return gated.map(({ entry, rule }) => {
        let status;
        if (!rule || counts.get(rule.id) !== 1) status = 'invalid';
        else if (!rules.authoredEnabled(entry)) status = 'disabled';
        else if (!speaker) status = 'other-speaker';
        const decision = status ? { status, choice: null, turn: null } : evaluate(rule);
        return { entry, rule, ...decision };
    });
}

function entryRecord(row) {
    return {
        world: String(row.entry.world ?? ''), uid: row.entry.uid, ruleId: row.rule?.id || '',
        title: String(row.entry.comment || ''), status: row.status, choice: row.choice, turn: row.turn,
        activation: 'unverified', injection: 'unverified', evidence: '',
    };
}

// Keep only manuscript text and explicit story choices. Chat objects also contain
// tool invocations, attachment data, reasoning, other extensions and provider metadata.
function transcript(chat, end) {
    return chat.slice(0, end).map(message => {
        const line = {
            name: String(message.name ?? ''), is_user: message.is_user === true, is_system: message.is_system === true,
            mes: message.is_system ? '' : String(message.mes ?? ''),
        };
        const mark = globalThis.TAStoryRules.event(message);
        if (mark) line.extra = { [EVENT]: mark };
        return line;
    });
}

// ST 1.18 keeps the source collection and identifier on its itemized messages.
// Its flattened wire messages omit both. Match the complete sequence before
// binding a named WI message to the actual object that will go to the provider.
function worldInfoMessages(chat, { promptManager, oai_settings }) {
    const groups = promptManager?.messages?.getCollection?.();
    if (!Array.isArray(groups) || oai_settings.squash_system_messages) return null;
    const slots = new Map();
    let index = 0;
    for (const group of groups) {
        if (!group) continue;
        const items = group.getCollection?.();
        if (!Array.isArray(items)) return null;
        for (const item of items) {
            if (!item.content && !item.tool_calls) continue;
            const message = chat[index++];
            if (!message || message.role !== item.role || message.content !== item.content
                || message.name !== (item.name || undefined) || message.tool_calls !== (item.tool_calls || undefined)) return null;
            if (item.identifier === group.identifier && ['worldInfoBefore', 'worldInfoAfter'].includes(item.identifier)) {
                if (slots.has(item.identifier)) return null;
                slots.set(item.identifier, message);
            }
        }
    }
    return index === chat.length ? slots : null;
}

function injectionSources(native, chat, ctx, { openai, worldInfo, regex }) {
    if (!openai || !worldInfo || !regex) return null;
    const { oai_settings, formatWorldInfo } = openai;
    const { world_info_position } = worldInfo;
    const { getRegexScripts, regex_placement } = regex;
    const slots = worldInfoMessages(chat, openai);
    if (!slots?.size) return null;
    const format = oai_settings.wi_format;
    if (typeof format !== 'string' || (format.trim() && !format.includes('{0}'))) return null;
    // Never run a macro or a regex again to guess what it produced. The scan
    // has already expanded entry macros. A later rewrite has no per-entry map.
    if (!ctx.extensionSettings?.disabledExtensions?.includes('regex') && getRegexScripts({allowedOnly:true}).some(
        script => !script.disabled && script.promptOnly && script.placement?.includes(regex_placement.WORLD_INFO))) return null;
    const sources = new Map();
    for (const [position, identifier] of [[world_info_position.before,'worldInfoBefore'], [world_info_position.after,'worldInfoAfter']]) {
        const message = slots.get(identifier);
        if (typeof message?.content !== 'string') continue;
        const rows = [...native.values()].filter(entry => entry.position === position && typeof entry.content === 'string' && entry.content);
        // ST sorts in descending order and prepends each entry, including ties.
        rows.sort((a,b) => b.order - a.order).reverse();
        const block = rows.map(entry => entry.content).join('\n');
        if (!block || /{{|}}/.test(block) || message.content !== formatWorldInfo(block)) continue;
        for (const entry of rows) {
            const text = entry.content.trim();
            if (text && globalThis.TAStoryRules.hasRule(entry)) sources.set(address(entry), {message, content:message.content, text});
        }
    }
    return sources;
}

export function recorded(message) {
    const receipt = message?.extra?.[TRACE];
    const swipe = message?.swipe_id ?? 0;
    return receipt?.format === FORMAT && receipt.version === 1 && Array.isArray(receipt.entries)
        && receipt.swipe === swipe && receipt.replyHash === getStringHash(message.mes) ? receipt : null;
}

function exportEntry(entry) {
    return {
        world: String(entry.world ?? ''), uid: typeof entry.uid === 'number' ? entry.uid : String(entry.uid ?? ''),
        ruleId: String(entry.ruleId || ''), title: String(entry.title || ''), status: entry.status,
        choice: entry.choice === 'reveal' || entry.choice === 'alternative' ? entry.choice : null,
        turn: Number.isInteger(entry.turn) ? entry.turn : null, activation: entry.activation,
        injection: entry.injection, evidence: typeof entry.evidence === 'string' ? entry.evidence : '',
        ...(entry.reason === 'budget' ? { reason: 'budget' } : {}),
    };
}

export function exportTurn(ctx, index, catalogue, speaker) {
    const message = ctx.chat[index];
    const history = transcript(ctx.chat, index);
    const receipt = recorded(message);
    const entries = receipt ? receipt.entries.map(exportEntry) : assess(catalogue, history, speaker).map(entryRecord);
    // Older locally stored receipts only searched the entire prompt for text.
    if (receipt && receipt.evidenceSource !== EVIDENCE_SOURCE) {
        for (const entry of entries) if (entry.injection === 'confirmed') {
            entry.injection = 'unverified';
            entry.legacyExcerpt = entry.evidence;
            entry.evidence = '';
        }
    }
    return {
        format: FORMAT, version: 1, origin: receipt ? 'captured' : 'reconstructed',
        ...(receipt?.evidenceSource === EVIDENCE_SOURCE ? {evidenceSource:EVIDENCE_SOURCE} : {}),
        historyStatus: receipt ? (receipt.historyHash === historyHash(history) ? 'captured' : 'changed') : 'reconstructed',
        speaker: String(receipt?.speaker || message.name || ''), model: String(receipt?.model || message.extra?.model || ''),
        turn: index + 1, swipe: message.swipe_id ?? 0, reply: String(message.mes ?? ''), messages: history, entries,
    };
}

// Generation events have no common request ID in ST. Associate the final scan
// with its prompt and the outbound message objects, then require the matching
// response slot. A competing scan without a provable identity loses its verdict.
export function mountCapture(getContext, chatKey, speakerFor, adapters = {}) {
    const scope = createScope();
    const { canWrite = () => true, commitWrite = () => {} } = adapters;
    const { eventSource: bus, eventTypes: events } = getContext();
    let active = null;
    const here = () => active && active.key === chatKey(getContext()) ? active : null;
    scope.onBus(bus, events.GENERATION_STARTED, (type = 'normal', options, dryRun) => {
        if (dryRun || !regular.has(type)) {
            if (active && !active.prepared) active.uncertain = true;
            return;
        }
        const ctx = getContext();
        const key = chatKey(ctx);
        const competing = !!(active?.outbound && !active.ended);
        active = key && (ctx.groupId == null || ctx.groupId === '') ? { key, type, uncertain: competing, scan: null, prepared: null, outbound: null } : null;
    });
    scope.onBus(bus, events.CHAT_CHANGED, () => { active = null; });
    scope.onBus(bus, events.GENERATION_STOPPED, () => { active = null; });
    scope.onBus(bus, events.GENERATION_ENDED, () => {
        const attempt = here();
        if (attempt) {
            // ST unlocks the streaming UI immediately before emitting MESSAGE_RECEIVED.
            attempt.ended = true;
            scope.setTimeout(() => { if (active === attempt) active = null; }, 0);
        }
    });
    scope.onBus(bus, events.WORLDINFO_SCAN_DONE, args => {
        const attempt = here();
        if (!attempt || attempt.prepared || !Array.isArray(args?.sortedEntries)) return;
        if (attempt.scan && attempt.scan !== args.sortedEntries) attempt.uncertain = true;
        attempt.scan = args.sortedEntries;
        // In ST 1.18 this collection has passed native selection, group and
        // probability checks. Its remaining omissions on overflow are budget skips.
        if (args.budget?.overflowed) {
            attempt.budgetSkipped ||= new Set();
            for (const entry of args.new?.successful || []) {
                if (!entry.ignoreBudget && globalThis.TAStoryRules.hasRule(entry)) attempt.budgetSkipped.add(address(entry));
            }
        }
        if (args.state?.next !== 0) return;
        const ctx = getContext();
        attempt.speaker = speakerFor(ctx);
        attempt.rows = assess(args.sortedEntries, ctx.chat, attempt.speaker);
        attempt.native = new Map(Array.from(args.activated.entries.values(), row => [address(row), row]));
    });
    scope.onBus(bus, events.WORLD_INFO_ACTIVATED, entries => {
        const attempt = here();
        if (!attempt?.native || attempt.prepared) return;
        // A real scan publishes this event only for nonempty activations.
        if (!Array.isArray(entries) || entries.length !== attempt.native.size
            || entries.some(entry => attempt.native.get(address(entry)) !== entry)) attempt.uncertain = true;
    });
    scope.onBus(bus, events.CHAT_COMPLETION_PROMPT_READY, ({chat,dryRun}) => {
        const attempt = here();
        if (dryRun || !attempt?.native?.size || attempt.prepared || !Array.isArray(chat)
            || !attempt.rows.some(row => row.status === 'eligible' && attempt.native.has(address(row.entry)))) return;
        attempt.prompt = chat;
        attempt.sources = injectionSources(attempt.native, chat, getContext(), adapters);
    }, 'makeFirst');
    scope.onBus(bus, events.GENERATE_AFTER_DATA, (data, dryRun) => {
        const attempt = here();
        if (dryRun || !attempt || !attempt.rows?.length || attempt.prepared) return;
        const ctx = getContext();
        attempt.index = ctx.chat.length - (attempt.type === 'swipe' ? 1 : 0);
        attempt.prepared = data;
        attempt.history = transcript(ctx.chat, attempt.index);
        attempt.historyHash = historyHash(attempt.history);
    });
    scope.onBus(bus, events.CHAT_COMPLETION_SETTINGS_READY, data => {
        const attempt = here();
        const prompt = attempt?.prepared?.prompt;
        if (!Array.isArray(prompt) || !Array.isArray(data?.messages) || !data.messages.length) return;
        const expected = prompt.filter(item => item && typeof item === 'object');
        // ST filters the array while keeping each message object. Other extensions'
        // independent requests and raw/quiet calls must never supply our evidence.
        if ((data.type || 'normal') !== attempt.type || expected.length !== data.messages.length
            || data.messages.some((message, i) => expected[i] !== message)) return;
        const sent = new Set(data.messages);
        const evidence = new Map();
        if (prompt === attempt.prompt) for (const [key,source] of attempt.sources || []) {
            if (sent.has(source.message) && source.message.content === source.content) evidence.set(key,source);
        }
        attempt.outbound = { data, evidence, model: String(data.model || '') };
    }, 'makeLast');
    scope.onBus(bus, events.MESSAGE_RECEIVED, (index, type = 'normal') => {
        const ctx = getContext(), attempt = here(), message = ctx.chat[index];
        if (!attempt?.prepared || !regular.has(type) || index !== attempt.index || !message || message.is_user
            || message.is_system || !message.mes || message.mes === '...' || ctx.streamingProcessor?.abortController?.signal.aborted) return;
        if (ctx.mainApi === 'openai' && !attempt.outbound) return;
        active = null;
        if (attempt.uncertain) return;
        const sent = new Set(Array.isArray(attempt.outbound?.data.messages) ? attempt.outbound.data.messages : []);
        const entries = attempt.rows.map(row => {
            const result = entryRecord(row);
            const key = address(row.entry), native = attempt.native?.get(key);
            result.activation = native ? 'activated' : 'not-activated';
            if (!native) {
                result.injection = 'not-injected';
                if (result.status === 'eligible' && attempt.budgetSkipped?.has(key)) result.reason = 'budget';
                return result;
            }
            const source = attempt.outbound?.evidence.get(key);
            if (result.status === 'eligible' && source && sent.has(source.message) && source.message.content === source.content) {
                result.injection = 'confirmed';
                result.evidence = source.text.slice(0, 320);
            }
            return result;
        });
        const swipe = message.swipe_id ?? 0;
        const receipt = { format: FORMAT, version: 1, evidenceSource: EVIDENCE_SOURCE, speaker: attempt.speaker, model: attempt.outbound?.model || message.extra?.model || '',
            swipe, historyHash: attempt.historyHash, replyHash: getStringHash(message.mes), entries };
        if (!scope.isActive() || !canWrite()) return;
        (message.extra ||= {})[TRACE] = receipt;
        const variant = message.swipe_info?.[swipe];
        if (variant) (variant.extra ||= {})[TRACE] = structuredClone(receipt);
        // ST's normal/streamed completion path saves the message after this callback.
        commitWrite();
    }, 'makeFirst');
    scope.trackCleanup(() => { active = null; });
    return scope.dispose;
}
