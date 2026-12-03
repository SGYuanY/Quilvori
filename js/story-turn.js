/* Generated from src/story/turn.ts. */
"use strict";
// Data exchanged by the ST companion. Imported receipts are local, untrusted JSON.
(() => {
    const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const string = (v) => typeof v === 'string';
    const index = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
    const invalid = () => { throw Error('storyTurn.invalid'); };
    const oneOf = (v, values) => typeof v === 'string' && values.includes(v);
    const app = globalThis;
    function event(value, text) {
        if (!record(value) || value.version !== 1 || !string(value.ruleId) || !value.ruleId ||
            (value.choice !== 'reveal' && value.choice !== 'alternative') || value.text !== text || !text)
            return;
        return { version: 1, ruleId: value.ruleId, choice: value.choice, text };
    }
    function message(value) {
        if (!record(value) || !string(value.mes) || !string(value.name) || typeof value.is_user !== 'boolean')
            return invalid();
        const marker = value.is_user && value.is_system !== true && record(value.extra) && event(value.extra.quilvori_story_event, value.mes);
        return { mes: value.mes, name: value.name, is_user: value.is_user, ...(marker ? { extra: { quilvori_story_event: marker } } : {}) };
    }
    function entry(value, sourced) {
        if (!record(value) || !string(value.world) || !(string(value.uid) || index(value.uid)) ||
            !string(value.ruleId) || !string(value.title) || !string(value.evidence) ||
            !oneOf(value.status, ['locked', 'eligible', 'other-speaker', 'disabled', 'invalid']) ||
            !oneOf(value.activation, ['activated', 'not-activated', 'unverified']) ||
            !oneOf(value.injection, ['confirmed', 'not-injected', 'unverified']) ||
            (value.injection === 'confirmed' && (value.activation !== 'activated' || value.status !== 'eligible' || !value.evidence)) ||
            !(value.choice === null || value.choice === 'reveal' || value.choice === 'alternative') ||
            !(value.turn === null || index(value.turn) && value.turn > 0))
            return invalid();
        const legacyClaim = !sourced && value.injection === 'confirmed';
        const legacyExcerpt = legacyClaim ? value.evidence : value.legacyExcerpt;
        return { world: value.world, uid: value.uid, ruleId: value.ruleId, title: value.title, status: value.status,
            choice: value.choice, turn: value.turn, activation: value.activation, injection: legacyClaim ? 'unverified' : value.injection,
            evidence: legacyClaim ? '' : value.evidence, ...(string(legacyExcerpt) && legacyExcerpt ? { legacyExcerpt } : {}),
            ...(value.reason === 'budget' && value.status === 'eligible' && value.activation === 'not-activated' ? { reason: 'budget' } : {}) };
    }
    function read(value) {
        if (!record(value) || value.format !== 'quilvori-story-turn' || value.version !== 1 ||
            !(value.origin === 'captured' || value.origin === 'reconstructed') ||
            !(value.historyStatus === 'captured' || value.historyStatus === 'changed' || value.historyStatus === 'reconstructed') ||
            (value.origin === 'reconstructed') !== (value.historyStatus === 'reconstructed') ||
            !string(value.speaker) || !string(value.model) || !string(value.reply) ||
            !index(value.turn) || value.turn < 1 || !index(value.swipe) || !Array.isArray(value.entries) ||
            !Array.isArray(value.messages))
            return invalid();
        const sourced = value.origin === 'captured' && value.evidenceSource === 'st-world-info-message';
        return { format: 'quilvori-story-turn', version: 1, origin: value.origin, historyStatus: value.historyStatus,
            ...(sourced ? { evidenceSource: 'st-world-info-message' } : {}),
            speaker: value.speaker, model: value.model, turn: value.turn, swipe: value.swipe, reply: value.reply,
            entries: value.entries.map(row => entry(row, sourced)), messages: value.messages.map(message) };
    }
    function captureScene(trace) {
        const events = [];
        const lengths = trace.messages.map((line, index) => {
            const marker = line.extra?.quilvori_story_event;
            if (marker)
                events.push({ index, marker: { ...marker } });
            return line.mes.length;
        });
        return { version: 1, speaker: trace.speaker, lengths, events };
    }
    // The dialogue is already stored in the case. Store message boundaries and
    // explicit actions only. This preserves multiline turns without a second transcript.
    function restoreScene(scene, dialogue) {
        if (!record(scene) || scene.version !== 1 || !string(scene.speaker) || !Array.isArray(scene.lengths) ||
            !Array.isArray(scene.events))
            return null;
        const messages = [];
        let offset = 0;
        for (const length of scene.lengths) {
            if (!index(length) || (messages.length && dialogue[offset++] !== '\n') || length > dialogue.length - offset)
                return null;
            messages.push({ mes: dialogue.slice(offset, offset + length) });
            offset += length;
        }
        if (offset !== dialogue.length)
            return null;
        for (const item of scene.events) {
            if (!record(item) || !index(item.index))
                return null;
            const row = messages[item.index], marker = row && event(item.marker, row.mes);
            if (!row || row.extra || !marker)
                return null;
            row.is_user = true;
            row.extra = { quilvori_story_event: marker };
        }
        return { speaker: scene.speaker, messages };
    }
    function matches(trace, book) {
        const local = new Map(), byId = new Map(), result = new Map();
        for (const entry of book.entries) {
            const id = app.TAStoryRules.rule(entry)?.id;
            if (id)
                local.set(id, local.has(id) ? null : entry);
        }
        for (const entry of trace.entries) {
            const rows = byId.get(entry.ruleId);
            if (rows)
                rows.push(entry);
            else
                byId.set(entry.ruleId, [entry]);
        }
        for (const [id, entry] of local) {
            if (!entry)
                continue;
            const found = byId.get(id) || [], sameWorld = found.filter(row => row.world === book.name);
            const row = sameWorld.length === 1 ? sameWorld[0] : found.length === 1 ? found[0] : null;
            if (row)
                result.set(entry, row);
        }
        return result;
    }
    function expectations(trace, book) {
        if (trace.origin !== 'captured' || trace.historyStatus !== 'captured')
            return [];
        return [...matches(trace, book)].flatMap(([local, row]) => {
            if (row.activation === 'unverified' || row.status === 'invalid')
                return [];
            return [{ id: local.id, name: local.comment || row.title, active: row.activation === 'activated' }];
        });
    }
    Object.assign(globalThis, { TAStoryTurn: { read, captureScene, restoreScene, matches, expectations } });
})();
