import assert from 'node:assert/strict';

// Use the packaged workbench for both the projected activation and the native
// JSON. The two named exports keep ST's world cache independent across revisions.
function capture() {
  const entry = (id, name, key, order, content) => ({id, stUid: id, comment: name, keys: [key], order, content});
  const before = {id: 0, name: 'Quilvori dialogue baseline', entries: [
    entry(0, 'Timetable', 'north quay', 20, 'The timetable hangs on the gate.'),
    entry(1, 'Ramp closure', 'south jetty', 15, 'The southern ramp is closed.'),
    entry(2, 'Flag', 'ferry', 60, 'Raise the flag before boarding.'),
    entry(3, 'Tide mark', 'ferry', 90, 'Read the painted tide marks.'),
    {...entry(4, 'Bell', 'ferry', 100, 'The bell sounds twice.'), position: 'at_depth', depth: 2, stSettings: {role: 2}},
  ]};
  const after = structuredClone(before);
  after.name = 'Quilvori dialogue revision';
  after.entries[0].keys = ['eastern docks']; after.entries[1].keys = ['north quay'];
  after.entries[3].order = 10;
  after.entries[4].depth = 5; after.entries[4].stSettings.role = 1;
  const sample = {id: 'waiting', name: 'Waiting for the ferry', bookId: '0', scanDepth: 1, budget: 2048, recursion: false,
    dialogue: 'Yesterday I walked along the south jetty.\nToday I am waiting at North Quay for the ferry.',
    expectations: [{id: '0', name: 'Timetable', active: true}, {id: 1, name: 'Ramp closure', active: false}]};
  const books = [before, after], runs = books.map(book => TADialogueTests.run(book, sample));
  const delta = TADialogueTests.compare(...runs);
  return {sample, added: delta.added.map(row => row.id), removed: delta.removed.map(row => row.id),
    variants: books.map((book, index) => {
      const run = runs[index], find = row => TAStore.byId(book.entries, row.id);
      const depth = run.active.filter(row => row.position === 'at_depth');
      return {document: TAFormats.bookToWorldInfo(book), status: run.status,
        missed: run.missed.map(row => find(row).stUid), unexpected: run.unexpected.map(row => find(row).stUid),
        expected: {uids: run.active.map(row => find(row).stUid).sort((a, b) => a - b),
          before: run.active.filter(row => row.position === 'before_char').map(row => find(row).content).join('\n'),
          after: '', depth: depth.map(row => ({depth: row.depth, role: row.role, entries: [find(row).content]}))}};
    })};
}

export function nativeDialogueFixture(write) {
  let captureResult, verified = false;
  return {
    async captureDialogue(read) {
      const result = await read(capture);
      assert.deepEqual(result.variants.map(row => row.status), ['pass', 'fail']);
      assert.deepEqual([result.added, result.removed], [[1], [0]]);
      for (const row of result.variants) await write(row.document.name, row.document);
      captureResult = result;
    },
    async verifyDialogue(tab) {
      if (verified) return;
      assert.ok(captureResult, 'the package supplied dialogue reports and world-book exports');
      const {sample, variants} = captureResult;
      const results = await tab.evaluate(async (names, sample) => {
        const wi = await import('/scripts/world-info.js');
        const saved = wi.getWorldInfoSettings(), worlds = [...wi.selected_world_info];
        const settings = {world_info_depth: sample.scanDepth, world_info_recursive: sample.recursion,
          world_info_budget: 100, world_info_budget_cap: sample.budget, world_info_min_activations: 0,
          world_info_case_sensitive: false, world_info_match_whole_words: false};
        // ST takes the newest message first; the saved workbench dialogue is chronological.
        const messages = sample.dialogue.split('\n').reverse();
        const results = [];
        try {
          for (const name of names) {
            wi.updateWorldInfoSettings(settings, [name]);
            const run = await wi.checkWorldInfo(messages, sample.budget, true);
            results.push({worlds: [...new Set([...run.allActivatedEntries].map(row => row.world))],
              uids: [...run.allActivatedEntries].map(row => row.uid).sort((a, b) => a - b),
              before: run.worldInfoBefore, after: run.worldInfoAfter, depth: run.WIDepthEntries});
          }
        } finally {
          wi.updateWorldInfoSettings(saved, worlds);
        }
        return results;
      }, variants.map(row => row.document.name), sample);
      for (const [index, {worlds, ...actual}] of results.entries()) {
        const row = variants[index], name = row.document.name;
        assert.deepEqual(worlds, [name], 'only the synthetic world contributes to '+name);
        assert.deepEqual(actual, row.expected, name+' activated IDs, injected text order, role and depth');
        const active = new Set(actual.uids);
        const missed = sample.expectations.filter(e => e.active && !active.has(Number(e.id))).map(e => Number(e.id));
        const unexpected = sample.expectations.filter(e => !e.active && active.has(Number(e.id))).map(e => Number(e.id));
        assert.deepEqual([missed, unexpected], [row.missed, row.unexpected], name+' dialogue expectations');
      }
      verified = true;
      console.log('Compared two packaged world-book revisions against native SillyTavern dry-runs. Activated IDs, missed and unexpected entries, injection order, roles and depths matched.');
    },
  };
}
