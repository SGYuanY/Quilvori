// Compare the same dialogue and assertions across revisions of one world book.
(() => {
  type Id = string | number;
  type Settings = {budget: number; scanDepth: number; recursion: boolean};
  type Entry = {id: Id; comment?: string; position?: string; order?: number; depth?: number;
    outletName?: string; stSettings?: {role?: number}};
  type Book = {id: Id; entries: Entry[]};
  type Expectation = {id: Id; name: string; active: boolean};
  type Case = Settings & {id: Id; name: string; bookId: Id; dialogue: string; expectations: Expectation[]};
  type Simulation = {
    groups: Map<string, {entry: Entry; cost: number}[]>;
    selected: {entry: Entry; conditional?: boolean}[];
    skipped: {entry: Entry; reason: string}[];
    verifyInST: {entry: Entry; reasons: string[]}[];
    spent: number; outletTokens: number; budgetUsed: number; limit: number;
  };
  const app = globalThis as typeof globalThis & {
    TAContext: {simulate(book: Book, dialogue: string, options: Settings & {probeRecursion?: boolean}): Simulation};
    TAStore: {sameId(a: Id, b: Id): boolean};
  };

  type Named = {id: Id; name: string};
  type Injection = Named & {position: string; slot: string; rank: number; order: number;
    depth: number | null; role: number | null; outlet: string; tokens: number};
  type Check = Named & {expected: boolean; actual: boolean | null;
    verdict: 'pass' | 'missed' | 'unexpected' | 'missing' | 'verify'; reason: string};
  function named(entry: Entry): Named {
    return {id: entry.id, name: entry.comment || String(entry.id)};
  }

  function run(book: Book, testCase: Case) {
    if (!app.TAStore.sameId(book.id, testCase.bookId)) throw new Error('资料库已变化，请重新打开。');
    const {budget, scanDepth, recursion, dialogue} = testCase;
    const settings = {budget, scanDepth, recursion};
    const simulation = app.TAContext.simulate(book, dialogue, settings);
    const active: Injection[] = [];
    // The simulator's selected list is in budget-allocation order. Its groups
    // contain the rendered order, independently for each ST injection slot.
    for (const [slot, hits] of simulation.groups) {
      for (const [index, {entry, cost}] of hits.entries()) {
        const position = entry.position || 'before_char';
        active.push({...named(entry), position, slot, rank: index + 1, order: entry.order ?? 100,
          depth: position === 'at_depth' ? entry.depth ?? 4 : null,
          role: position === 'at_depth' ? entry.stSettings?.role ?? 0 : null,
          outlet: position === 'outlet' ? entry.outletName || '' : '', tokens: cost});
      }
    }
    // Library validation guarantees one entry per stringified ID, including 0.
    const entries = new Map(book.entries.map(entry => [String(entry.id), entry]));
    const selected = new Set(active.map(row => String(row.id)));
    const skipped = new Map(simulation.skipped.map(row => [String(row.entry.id), row.reason]));
    const verify = simulation.verifyInST.map(({entry, reasons}) => ({...named(entry), reasons}));
    const uncertain = new Map(verify.map(row => [String(row.id), row.reasons]));
    if (recursion && uncertain.size) {
      const probe = app.TAContext.simulate(book, dialogue, {...settings, probeRecursion: true});
      const possibleIds = new Set(probe.selected.map(row => String(row.entry.id)));
      const dependent = probe.selected.filter(row => row.conditional).concat(
        simulation.selected.filter(row => !possibleIds.has(String(row.entry.id))));
      for (const {entry} of dependent) {
        const id = String(entry.id);
        if (uncertain.has(id)) continue;
        const reasons = ['递归触发取决于酒馆运行时'];
        uncertain.set(id, reasons); verify.push({...named(entry), reasons});
      }
    }
    const checks = testCase.expectations.map(({id, name, active: expected}): Check => {
      const key = String(id), entry = entries.get(key);
      if (!entry) return {id, name: name || key, expected, actual: null, verdict: 'missing', reason: ''};
      const actual = selected.has(key), reasons = uncertain.get(key);
      const verdict = reasons ? 'verify' : actual === expected ? 'pass' : expected ? 'missed' : 'unexpected';
      return {...named(entry), expected, actual, verdict, reason: reasons?.[0] || skipped.get(key) || ''};
    });
    const missed = checks.filter(row => row.verdict === 'missed');
    const unexpected = checks.filter(row => row.verdict === 'unexpected');
    const missing = checks.filter(row => row.verdict === 'missing');
    let status: 'pass' | 'fail' | 'review' | 'unasserted' = 'pass';
    if (!checks.length) status = 'unasserted';
    else if (missed.length || unexpected.length) status = 'fail';
    else if (missing.length || checks.some(row => row.verdict === 'verify')) status = 'review';
    const input = {bookId: testCase.bookId, caseId: testCase.id, dialogue, budget, scanDepth, recursion};
    return {input, status, active, checks, missed, unexpected, missing, verify, tokens: simulation.spent,
      outletTokens: simulation.outletTokens, budgetUsed: simulation.budgetUsed, limit: simulation.limit};
  }

  type Run = ReturnType<typeof run>;
  function compare(before: Run, after: Run) {
    const a = before.input, b = after.input;
    const priorChecks = new Map(before.checks.map(row => [String(row.id), row]));
    if (!app.TAStore.sameId(a.bookId, b.bookId) || String(a.caseId) !== String(b.caseId) ||
      a.dialogue !== b.dialogue || a.budget !== b.budget || a.scanDepth !== b.scanDepth || a.recursion !== b.recursion ||
      priorChecks.size !== after.checks.length || after.checks.some(row => priorChecks.get(String(row.id))?.expected !== row.expected)) {
      throw new Error('资料库已变化，请重新打开。');
    }
    const prior = new Map(before.active.map(row => [String(row.id), row]));
    const live = new Set(after.active.map(row => String(row.id)));
    const added = after.active.filter(row => !prior.has(String(row.id)));
    const removed = before.active.filter(row => !live.has(String(row.id)));
    const changed: {before: Injection; after: Injection}[] = [];
    for (const row of after.active) {
      const old = prior.get(String(row.id));
      if (old && (old.slot !== row.slot || old.order !== row.order || old.rank !== row.rank || old.tokens !== row.tokens)) {
        changed.push({before: old, after: row});
      }
    }
    const checkChanges: {before: Check; after: Check}[] = [];
    for (const row of after.checks) {
      const old = priorChecks.get(String(row.id))!;
      if (old.verdict !== row.verdict || old.actual !== row.actual) checkChanges.push({before: old, after: row});
    }
    return {added, removed, changed, checkChanges, tokenDelta: after.tokens - before.tokens,
      outletTokenDelta: after.outletTokens - before.outletTokens, budgetDelta: after.budgetUsed - before.budgetUsed};
  }
  Object.assign(globalThis, {TADialogueTests: {run, compare}});
})();
