// Static dependencies use the same outlet, keyword and cost rules as the world editor.
(() => {
  type Entry = LibraryEntry & {id: WorkId};
  type Book = Omit<LibraryBook, 'entries'> & {entries: Entry[]};
  type Flag = 'hub' | 'cycle' | 'budgetHot' | 'collision' | 'island';
  type Options = {budget?: number; maxGraphNodes?: number};
  type Relation = {from: Entry; to: Entry; key: string; explicit: boolean};
  type Edge = {fromId: WorkId; toId: WorkId; fromIndex: number; toIndex: number; key: string; explicit: boolean; inCycle: boolean};
  type Node = {index: number; id: WorkId; title: string; tokens: number; constant: boolean; position: string;
    inDegree: number; outDegree: number; reachableIds: WorkId[]; reachableCount: number; cascadeTokens: number;
    heat: number; flags: Flag[]; cycleIndex: number | null; level: number; groupOrder: number};
  type Network = {nodes: Node[]; edges: Edge[]; maxGraphNodes: number};
  const app = globalThis as typeof globalThis & {TAContext: {
    relations(book: Book, source: Entry): Relation[];
    entrySize(entry: Entry): {tokens: number};
    analyze(book: Book): {findings: {entry: Entry; reason: string}[]};
  }};
  const geometry = {nodeWidth: 168, nodeHeight: 58, gapX: 52, gapY: 36, padding: 30};
  const hottestFirst = (a: Node, b: Node) => b.heat - a.heat || a.index - b.index;

  function collisionEntries(book: Book) {
    const shared = '共用关键词，可细化或合并', partial = '短关键词也会匹配较长的触发词';
    const collisions = new Set<Entry>(), shorter = new Set<Entry>();
    for (const {entry, reason} of app.TAContext.analyze(book).findings) {
      if (reason === shared || reason === partial) collisions.add(entry);
      if (reason === partial) shorter.add(entry);
    }
    // The health report names the shorter owner only. Verify candidate partners
    // with that same analyzer so case, word boundaries and literal-key rules agree.
    const foldedKeys = (e: Entry) => (e.keys ?? []).map(key => String(key).trim().toLowerCase()).filter(Boolean);
    const candidates = Array.from(shorter, entry => ({entry, keys: foldedKeys(entry)}));
    for (const entry of book.entries) {
      if (entry.constant || collisions.has(entry) || !candidates.length) continue;
      const keys = foldedKeys(entry);
      for (const other of candidates) {
        if (!keys.some(long => other.keys.some(short => long.length > short.length && long.includes(short)))) continue;
        if (app.TAContext.analyze({entries: [other.entry, entry]}).findings.some(row => row.reason === partial)) {
          collisions.add(entry);
          break;
        }
      }
    }
    return collisions;
  }

  // Iterative Kosaraju. Component numbers follow the direction of the condensed DAG.
  function components(outgoing: number[][], incoming: number[][]) {
    const seen = new Set<number>(), finish: number[] = [];
    for (let start = 0; start < outgoing.length; start++) {
      if (seen.has(start)) continue;
      seen.add(start);
      const stack = [{node: start, next: 0}];
      while (stack.length) {
        const frame = stack[stack.length - 1]!, neighbour = outgoing[frame.node]![frame.next++];
        if (neighbour === undefined) { finish.push(frame.node); stack.pop(); }
        else if (!seen.has(neighbour)) { seen.add(neighbour); stack.push({node: neighbour, next: 0}); }
      }
    }
    const groups: number[][] = [], membership = new Int32Array(outgoing.length).fill(-1);
    for (const start of finish.reverse()) {
      if (membership[start] !== -1) continue;
      const group = groups.length, members: number[] = [], pending = [start];
      membership[start] = group;
      while (pending.length) {
        const node = pending.pop()!;
        members.push(node);
        for (const parent of incoming[node]!) {
          if (membership[parent] !== -1) continue;
          membership[parent] = group;
          pending.push(parent);
        }
      }
      groups.push(members.sort((a,b) => a-b));
    }
    return {groups, membership};
  }

  // Filter the whole book before taking a page. Each node keeps a readable,
  // fixed-size slot; long chains fold back across successive four-column bands.
  function project(model: Network, filter: Flag | 'all' = 'all', requestedPage = 0) {
    const ranked = model.nodes.filter(n => filter === 'all' || n.flags.includes(filter)).sort(hottestFirst);
    const pages = Math.max(1, Math.ceil(ranked.length / model.maxGraphNodes));
    const page = Math.min(pages - 1, Math.max(0, Math.trunc(requestedPage) || 0)), start = page * model.maxGraphNodes;
    const visible = ranked.slice(start, start + model.maxGraphNodes);
    const levels = new Map<number, Node[]>();
    for (const node of visible) {
      if (!levels.has(node.level)) levels.set(node.level, []);
      levels.get(node.level)!.push(node);
    }
    const columns: Node[][] = [], rowsPerColumn = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(visible.length))));
    for (const [, peers] of [...levels].sort(([a],[b]) => a-b)) {
      peers.sort((a,b) => a.groupOrder - b.groupOrder || a.index - b.index);
      for (let i = 0; i < peers.length; i += rowsPerColumn) columns.push(peers.slice(i, i + rowsPerColumn));
    }
    const {padding, nodeWidth, nodeHeight, gapX, gapY} = geometry;
    const nodes: (Node & {x: number; y: number})[] = [];
    let top = padding;
    for (let i = 0; i < columns.length; i += 4) {
      const band = columns.slice(i, i+4);
      band.forEach((column, j) => {
        const x = padding + (i % 8 ? band.length - 1 - j : j) * (nodeWidth + gapX);
        column.forEach((n, row) => nodes.push({...n, x, y: top + row * (nodeHeight + gapY)}));
      });
      top += Math.max(...band.map(column => column.length)) * (nodeHeight + gapY);
    }
    const shown = new Set(visible.map(n => n.index));
    return {nodes, edges: model.edges.filter(e => shown.has(e.fromIndex) && shown.has(e.toIndex)),
      width: padding * 2 + Math.min(4, columns.length) * (nodeWidth + gapX) - gapX,
      height: top + padding - gapY, page, pages, start, total: ranked.length, truncated: pages > 1};
  }

  function analyze(book: Partial<Book>, options: Options = {}) {
    const entries = (book.entries ?? []).filter(e => e.enabled !== false), enabledBook = {...book, entries};
    const value = Number(options.budget ?? book.stBookFields?.token_budget ?? 2048);
    const budget = Number.isFinite(value) && value >= 0 ? value : 2048;
    const limit = options.maxGraphNodes ?? 48;
    const maxGraphNodes = Number.isSafeInteger(limit) && limit > 0 ? limit : 48;
    const indexes = new Map(entries.map((entry, i) => [entry, i]));
    const targets = entries.map(() => new Set<number>()), parents = entries.map(() => new Set<number>());
    const outletTargets = new Set<number>(), edges: Edge[] = [];
    entries.forEach((source, fromIndex) => {
      for (const {to, key, explicit} of app.TAContext.relations(enabledBook, source)) {
        const toIndex = indexes.get(to)!;
        targets[fromIndex]!.add(toIndex);
        parents[toIndex]!.add(fromIndex);
        if (explicit) outletTargets.add(toIndex);
        edges.push({fromId: source.id, toId: to.id, fromIndex, toIndex, key, explicit, inCycle: false});
      }
    });
    const {groups, membership} = components(targets.map(s => [...s]), parents.map(s => [...s]));
    const next = groups.map(() => new Set<number>()), levels = groups.map(() => 0);
    const cycles: WorkId[][] = [];
    const cycleIndexes = groups.map(members => {
      if (members.length === 1 && !targets[members[0]!]!.has(members[0]!)) return null;
      return cycles.push(members.map(i => entries[i]!.id)) - 1;
    });
    for (const edge of edges) {
      const from = membership[edge.fromIndex]!, to = membership[edge.toIndex]!;
      if (from !== to) next[from]!.add(to);
      else edge.inCycle = cycleIndexes[from] != null;
    }
    next.forEach((children, group) => {
      for (const child of children) levels[child] = Math.max(levels[child]!, levels[group]! + 1);
    });
    const sizes = entries.map(e => app.TAContext.entrySize(e).tokens);
    const downstream = groups.map(() => new Set<number>());
    for (let group = groups.length - 1; group >= 0; group--) {
      for (const child of next[group]!) {
        downstream[group]!.add(child);
        for (const descendant of downstream[child]!) downstream[group]!.add(descendant);
      }
    }
    const collisions = collisionEntries(enabledBook), nodes: Node[] = [];
    groups.forEach((members, group) => {
      const closure = members.concat(Array.from(downstream[group]!, child => groups[child]!).flat()).sort((a,b) => a-b);
      const cascadeTokens = closure.reduce((sum, index) => sum + sizes[index]!, 0);
      for (const index of members) {
        const entry = entries[index]!, inDegree = parents[index]!.size, outDegree = targets[index]!.size;
        const reachableIds = closure.filter(i => i !== index).map(i => entries[i]!.id);
        const flags: Flag[] = [], cycleIndex = cycleIndexes[group] ?? null;
        if (outDegree >= 2 || inDegree >= 2 || reachableIds.length >= 3) flags.push('hub');
        if (cycleIndex !== null) flags.push('cycle');
        if (budget > 0 && cascadeTokens > budget) flags.push('budgetHot');
        if (collisions.has(entry)) flags.push('collision');
        if (!entry.constant && !entry.keys?.some(key => String(key).trim()) && !outletTargets.has(index)) flags.push('island');
        nodes[index] = {index, id: entry.id, title: entry.comment || '', tokens: sizes[index]!, constant: !!entry.constant,
          position: entry.position || 'before_char', inDegree, outDegree, reachableIds, reachableCount: reachableIds.length,
          cascadeTokens, flags, cycleIndex, heat: 0, level: levels[group]!, groupOrder: members[0]!};
      }
    });
    const maxOwn = nodes.reduce((m,n) => Math.max(m,n.tokens), 1);
    const maxChain = nodes.reduce((m,n) => Math.max(m,n.cascadeTokens), 1);
    const maxDegree = nodes.reduce((m,n) => Math.max(m,n.inDegree + n.outDegree), 1);
    for (const node of nodes) node.heat = .30 * node.tokens / maxOwn + .50 * node.cascadeTokens / maxChain
      + .20 * (node.inDegree + node.outDegree) / maxDegree;
    const peak = nodes.reduce((m,n) => Math.max(m,n.heat), 0);
    if (peak) for (const node of nodes) node.heat /= peak;
    const count = (flag: Flag) => nodes.filter(n => n.flags.includes(flag)).length;
    const summary = {enabled: nodes.length, edges: edges.length, cycles: cycles.length, cycleNodes: count('cycle'),
      hubs: count('hub'), budgetHot: count('budgetHot'), collisions: count('collision'), islands: count('island'),
      top: [...nodes].sort(hottestFirst).slice(0,5)};
    const model = {nodes, edges, cycles, budget, maxGraphNodes, summary};
    const graph = project(model);
    return {...model, graph, truncated: graph.truncated};
  }
  Object.assign(globalThis, {TALoreCascade: {analyze, project, geometry}});
})();
