// Select complete entries once, then describe the same object that the transport serializes.
(() => {
  type Id = string | number;
  type Entry = {id: Id; comment?: string; content?: string; keys?: string[]; secondaryKeys?: string[]; enabled?: boolean; constant?: boolean};
  type Book = {id: Id; name: string; entries: Entry[]; [key: string]: unknown};
  type Mode = 'auto' | 'full' | 'selected';
  type Selection = {mode?: Mode; selectedIds?: Id[]};
  type Options = Selection & {fullBudget?: number; wireBudget?: number; onlyRelevant?: boolean;
    requestLimit?: number; mirrorIds?: boolean};
  const app = globalThis as unknown as {
    TAStore: {sameId(a: unknown, b: unknown): boolean};
    TAWritingSourceSession?: {maskPins?<T>(input:T,selections:unknown):T};
    TAContext: {estimate(value: string): {chars: number; tokens: number}};
    NIJANModel: {requestLimit(tokens?:number,profileId?:string): number; editEnvelopeSize(context: unknown, task: string,profileId?:string): number};
    TAReferenceScope: unknown;
  };
  const includes = (ids: Id[], id: Id) => ids.some(value => app.TAStore.sameId(value, id));
  const budget = (value: number | undefined, fallback: number) =>
    Number.isFinite(value) ? Math.max(0, Math.floor(value!)) : fallback;
  const FULL_LIMIT = 260000, REQUEST_LIMIT = 350000, MAX_REQUEST = 1200000;
  // Character budgets are estimates. Reserve output room before expanding the
  // wire ceiling and keep the legacy limits for unreported or small windows.
  function effectiveRequestLimit(contextTokens?: number) {
    const tokens = budget(contextTokens, 0);
    return tokens < 128000 ? REQUEST_LIMIT : Math.min(MAX_REQUEST, Math.floor((tokens - 16384) * 3.2));
  }
  // The context itself is a JSON string inside the protocol's request body.
  const escapedLength = (json: string) => JSON.stringify(json).length - 2;

  function referenceBook(book: Book | null, query = '', targetIds: Id[] = [],
                         limitOrOptions: number | Options = 80000, extra: Options = {}) {
    if (!book) return null;
    const options = typeof limitOrOptions === 'number' ? extra : limitOrOptions;
    const autoLimit = typeof limitOrOptions === 'number' ? budget(limitOrOptions, 80000) : 80000;
    const mode = options.mode || 'auto';
    const {entries = [], ...header} = book;
    const targets = entries.filter(entry => includes(targetIds, entry.id));
    const available = entries.filter(entry => !includes(targetIds, entry.id));
    const wanted = options.selectedIds || [];
    const rows = available.filter(entry => mode === 'selected' ? includes(wanted, entry.id) :
      mode !== 'auto' || !options.onlyRelevant || entry.enabled !== false)
      .map((entry, index) => {
        const json = JSON.stringify(entry);
        return {entry, index, size:json.length, wireSize:options.wireBudget === undefined ? 0 : escapedLength(json)};
      });
    let chosen = rows;
    let overLimit = false;
    const targetEntryIds = targets.map(entry => entry.id);
    function scope(count: number, limited: boolean) {
      return {mode: 'reference', referenceMode: mode, totalEntries: entries.length,
        availableEntries: available.length, targetOriginalsIn: 'targets', targetEntryIds,
        includedEntryIds: [] as Id[], omittedEntries: available.length - count, overLimit: limited, fitEntries: count};
    }
    if (mode === 'auto' && (options.onlyRelevant || rows.reduce((n, row) => n + row.size + 1, 1) > autoLimit)) {
      const terms = targets.flatMap(entry => [entry.comment, ...(entry.keys || [])]).filter((s): s is string => !!s && s.length >= 2);
      const text = String(query).toLowerCase();
      const score = (entry: Entry) =>
        (entry.constant && entry.enabled !== false ? 2 : 0) +
        10 * [entry.comment, ...(entry.keys || []), ...(entry.secondaryKeys || [])]
          .filter(word => word && word.length >= 2 && text.includes(word.toLowerCase())).length +
        10 * terms.filter(word => (entry.content || '').includes(word)).length;
      let used = 2;
      chosen = rows.map(row => ({...row, score: score(row.entry)})).filter(row => row.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .filter(row => {
          const next = used + row.size + (used > 2 ? 1 : 0);
          if (next > autoLimit) return false;
          used = next;
          return true;
        }).sort((a, b) => a.index - b.index);
    }
    if (mode !== 'auto' || options.fullBudget !== undefined || options.wireBudget !== undefined) {
      const request = Math.min(MAX_REQUEST, budget(options.requestLimit, REQUEST_LIMIT));
      const cap = mode === 'full' && request <= REQUEST_LIMIT ? FULL_LIMIT : request;
      const limit = Math.min(cap, budget(options.fullBudget, cap));
      const wireLimit = budget(options.wireBudget, Infinity);
      // The projection contains each ID twice. Count the exact JSON envelope as well as entry text.
      const envelopeJson = JSON.stringify({...header, entries: [], scope: scope(0, false)});
      const envelope = envelopeJson.length, wireEnvelope = escapedLength(envelopeJson);
      let payload = 0, wirePayload = 0, fit = 0;
      for (const row of chosen) {
        const count = fit + 1;
        const id = JSON.stringify(row.entry.id), commas = fit ? 2 : 0;
        const next = payload + row.size + id.length + commas;
        // quickSource.entryIds is a second list outside the book itself.
        const wireId = escapedLength(id);
        const nextWire = wirePayload + row.wireSize + wireId + commas + (options.mirrorIds ? wireId + (fit ? 1 : 0) : 0);
        const digits = String(count).length - 1 + String(available.length - count).length - String(available.length).length;
        if (envelope + digits + next > limit || wireEnvelope + digits + nextWire > wireLimit) break;
        wirePayload = nextWire;
        fit = count;
        payload = next;
      }
      overLimit = fit < chosen.length || envelope > limit || wireEnvelope > wireLimit;
      if (overLimit) chosen = chosen.slice(0, fit);
    }
    const resultScope = scope(chosen.length, overLimit);
    resultScope.includedEntryIds = chosen.map(row => row.entry.id);
    return JSON.parse(JSON.stringify({...header, entries: chosen.map(row => row.entry), scope: resultScope})) as
      Book & {scope: typeof resultScope};
  }

  // Call with a null placeholder for the book in the otherwise complete request.
  // This counts system instructions, protocol wrapping and escaping exactly once.
  function requestBook(book: Book | null, query: string, targetIds: Id[], selection: Selection,
                       task: string, context: unknown, profileId?:string, writingSelections?:unknown) {
    if (!book) return null;
    const model = app.NIJANModel, requestLimit = model.requestLimit(undefined,profileId);
    // The editor keeps the expanded manuscript. Estimate only what the
    // selected provider will receive, with local excerpts masked.
    const outgoing=writingSelections ? app.TAWritingSourceSession?.maskPins?.(context,writingSelections) ?? context : context;
    const empty = JSON.stringify(outgoing);
    const fullBudget = requestLimit - empty.length + 'null'.length;
    const wireBudget = requestLimit - model.editEnvelopeSize(outgoing, task, profileId) - escapedLength(empty) + 'null'.length;
    // The same local passage can also appear inside the referenced book.
    const projected=writingSelections ? app.TAWritingSourceSession?.maskPins?.({reference:{book}},writingSelections).reference.book ?? book : book;
    return referenceBook(projected, query, targetIds, {mode:selection.mode, selectedIds:selection.selectedIds,
      fullBudget, wireBudget, requestLimit, mirrorIds:task === 'create:quick'});
  }

  function describeReference(reference: {card: {id: Id; name?: string} | null; book: ReturnType<typeof referenceBook>}) {
    const {card, book} = reference;
    const size = (value: unknown) => app.TAContext.estimate(value ? JSON.stringify(value) : '');
    return {
      card: {selected: !!card, name: card?.name || '', ...size(card)},
      book: {selected: !!book, name: book?.name || '', mode: book?.scope.referenceMode || 'auto',
        included: book?.entries.length || 0, total: book?.scope.totalEntries || 0, available: book?.scope.availableEntries || 0,
        omitted: book?.scope.omittedEntries || 0, targets: book?.scope.targetEntryIds.length || 0,
        overLimit: !!book?.scope.overLimit, fitEntries: book?.scope.fitEntries || 0, ...size(book),
        entries: (book?.entries || []).map(({id, comment}) => ({id, name: comment || ''}))},
    };
  }
  app.TAReferenceScope = {referenceBook, requestBook, describeReference, escapedLength, effectiveRequestLimit, requestLimit: REQUEST_LIMIT};
})();
