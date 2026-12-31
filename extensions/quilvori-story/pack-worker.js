/* Classic, same-origin worker. Only this scope owns the decoded pack. */
'use strict';
importScripts('./pack.js');

(() => {
    const entries = new Map();
    let handle;
    function describe(kind, value, index) {
        const key = kind + ':' + index;
        entries.set(key, value);
        const item = { key, kind, name: value.name ?? value.scriptName, bytes: TAStPack.jsonBytes(value) };
        if (kind === 'character') item.stem = value.stem;
        if (kind === 'expressions') item.character = value.character;
        if (kind === 'promptPresets') {
            // Group conflict checks need identity, scope and order, never prose.
            item.blocks = value.blocks.map(({ id, stIdentifier, enabled, stOrderOmitted }) =>
                ({ id: stIdentifier ?? id, enabled, stOrderOmitted }));
            item.stOrderCharacterId = value.stOrderCharacterId;
            item.disabledIdentifiers = value.disabledIdentifiers;
        }
        if (kind === 'chatPresets') item.globalRegexRefs = value.globalRegexRefs ?? [];
        return item;
    }
    async function open(file) {
        if (handle || !file || file.size > TAStPack.maxBytes) throw { code: handle ? 'stale' : 'size' };
        handle = crypto.getRandomValues(new Uint32Array(4)).join('-');
        const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        const pack = TAStPack.parse(source);
        const summary = { format: pack.format };
        for (const kind of ['character', 'expressionConfig', 'quickReplyBindings']) {
            if (pack[kind]) summary[kind] = describe(kind, pack[kind], 0);
        }
        for (const kind of ['expressions', 'worldBooks', 'quickReplySets', 'regexScripts', 'promptPresets', 'chatPresets']) {
            if (pack[kind]) summary[kind] = pack[kind].map((value, index) => describe(kind, value, index));
        }
        return { handle, summary };
    }
    self.onmessage = async ({ data }) => {
        const { id, op, key } = data;
        try {
            if (op === 'open') {
                const value = await open(data.file);
                self.postMessage({ id, value });
                return;
            }
            if (!handle || data.handle !== handle) throw { code: 'stale' };
            if (op === 'dispose') {
                entries.clear();
                handle = null;
                self.close();
                return;
            }
            if (!entries.has(key)) throw { code: 'stale' };
            if (op === 'get') self.postMessage({ id, value: entries.get(key) });
            else if (op === 'release') {
                entries.delete(key);
                self.postMessage({ id });
            } else throw { code: 'stale' };
        } catch (error) {
            if (op === 'open') entries.clear();
            self.postMessage({ id, error: error.code || 'invalid-file' });
        }
    };
})();
