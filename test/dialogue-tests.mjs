import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/store.js';
import '../js/formats.js';
import '../js/text-analysis.js';
import '../js/context-tools.js';
import '../js/dialogue-tests.js';

const {run, compare} = globalThis.TADialogueTests;
const {simulate, estimate} = globalThis.TAContext;
const entry = (id, fields = {}) => ({id, comment: 'Ferry rules', content: 'Next sailing at noon.', keys: ['quay'], ...fields});
const book = (...entries) => ({id: 0, name: 'Harbor', entries});
const example = (expectations = [], settings = {}) => ({id: 'wait', name: 'Wait at the quay', bookId: '0',
  dialogue: 'I am waiting at the north quay.', budget: 2048, scanDepth: 2, recursion: false, expectations, ...settings});
const expect = (id, active, name = 'Stored title') => ({id, active, name});
const ids = rows => rows.map(row => row.id);

test('same-name entries with numeric and string IDs show exactly which expectations regressed', () => {
  const draft = book(entry(0, {keys: ['北码头']}), entry('closed', {keys: ['南码头']}));
  const scenario = example([expect('0', true), expect('closed', false)], {dialogue: '我在北码头等渡船。'});
  const prior = run(draft, scenario);
  assert.equal(prior.status, 'pass');
  assert.deepEqual(ids(prior.active), [0]);
  const revision = structuredClone(draft);
  revision.entries[0].id = '0'; revision.entries[0].keys = ['南码头'];
  revision.entries[1].keys = ['北码头']; revision.entries[1].content = '改稿中新加的渡船停运细则。';
  const after = run(revision, scenario), delta = compare(prior, after);
  assert.equal(after.status, 'fail');
  assert.deepEqual(ids(after.missed), ['0']); assert.equal(after.missed[0].reason, '主关键词未命中');
  assert.deepEqual(ids(after.unexpected), ['closed']);
  assert.equal(after.missed[0].name, after.unexpected[0].name);
  assert.deepEqual(ids(delta.removed), [0]); assert.deepEqual(ids(delta.added), ['closed']);
  assert.deepEqual(delta.checkChanges.map(({before, after}) => [before.verdict, after.verdict]), [['pass','missed'],['pass','unexpected']]);
  assert.equal(delta.tokenDelta, estimate(revision.entries[1].content).tokens - estimate(draft.entries[0].content).tokens);
  assert.deepEqual(draft.entries[0].keys, ['北码头']);
});

test('a deleted or unknown expectation remains visible even when it was expected to stay quiet', () => {
  const draft = book(entry('different', {comment: 'Cargo ledger'}));
  for (const wanted of [true, false]) {
    const report = run(draft, example([expect(0, wanted, 'Cargo ledger')]));
    assert.equal(report.status, 'review');
    assert.deepEqual(report.missing[0], {id: 0, name: 'Cargo ledger', expected: wanted, actual: null, verdict: 'missing', reason: ''});
    assert.deepEqual(report.missed, []); assert.deepEqual(report.unexpected, []);
  }
  const exploratory = run(draft, example());
  assert.equal(exploratory.status, 'unasserted'); assert.deepEqual(ids(exploratory.active), ['different']);
});

test('regex keywords and probability yield local predictions with outstanding runtime checks', () => {
  const draft = book(entry('regex', {keys: ['/quay/i']}), entry('coin', {stSettings: {probability: 25}}),
    entry('off', {enabled: false, stSettings: {probability: 50}}));
  const report = run(draft, example([expect('regex', true), expect('coin', false), expect('off', false)]));
  assert.equal(report.status, 'review');
  assert.deepEqual(report.checks.map(row => [row.id, row.verdict, row.actual]),
    [['regex','verify',false],['coin','verify',true],['off','pass',false]]);
  assert.deepEqual(report.missed, []); assert.deepEqual(report.unexpected, []);
  assert.deepEqual(report.verify.map(row => [row.id, ...row.reasons]), [['coin','概率抽取'],['regex','正则或宏关键词']]);
  assert.equal(run(draft, example()).status, 'unasserted');
  const failed = run(draft, example([expect('regex', false), expect('off', true)]));
  assert.equal(failed.status, 'fail'); assert.deepEqual(ids(failed.missed), ['off']);
});

test('unresolved recursive sources propagate to missed and quiet predictions while independent checks stay decisive', () => {
  const draft = book(entry(0, {keys: ['/harbor/i'], content: 'ferry', stSettings: {excludeRecursion: true}}),
    entry('child', {keys: ['ferry'], content: 'painted hull'}), entry('next', {keys: ['hull']}),
    entry('direct', {keys: ['harbor','ferry']}), entry('absent', {keys: ['submarine']}),
    entry('both', {keys: ['ferry'], selective: true, selectiveLogic: 3, secondaryKeys: ['missing manifest']}),
    entry('initial', {keys: ['ferry'], stSettings: {excludeRecursion: true}}));
  for (const expected of [true, false]) {
    const scenario = example([expect('child', expected), expect('next', expected), expect('direct', true),
      expect('absent', false), expect('both', false), expect('initial', false)], {dialogue: 'We are at the harbor', recursion: true});
    const report = run(draft, scenario);
    assert.equal(report.status, 'review');
    assert.deepEqual(report.checks.map(row => row.verdict), ['verify','verify','pass','pass','pass','pass']);
    assert.equal(report.checks[0].reason, '递归触发取决于酒馆运行时');
    assert.equal(report.checks[0].actual, false);
    assert.deepEqual(ids(report.active), ['direct']);
    assert.deepEqual(new Set(ids(report.verify)), new Set([0,'child','next']));
    assert.deepEqual(run(draft, {...scenario, recursion: false}).verify.map(row => row.id), [0]);
  }
  draft.entries[0].stSettings.preventRecursion = true;
  const suppressed = run(draft, example([expect('child', true)], {dialogue: 'harbor', recursion: true}));
  assert.deepEqual(ids(suppressed.missed), ['child']);
});

test('a selected probability parent can also disappear, independently supported children stay definite', () => {
  const draft = book(entry(0, {keys: ['harbor'], content: 'ferry', stSettings: {probability: 35}}),
    entry('child', {keys: ['ferry']}), entry('unrelated', {keys: ['barn']}),
    entry('safe', {keys: ['harbor'], content: 'harbormaster'}), entry('either', {keys: ['harbormaster', 'ferry']}),
    entry('secondary', {keys: ['harbormaster'], secondaryKeys: ['ferry'], selective: true, selectiveLogic: 2}));
  for (const expected of [true, false]) {
    const scenario = example([expect('child', expected), expect('unrelated', true), expect('either', true), expect('secondary', false)],
      {dialogue: 'harbor', recursion: true});
    const report = run(draft, scenario);
    assert.deepEqual(report.checks.map(row => [row.verdict,row.actual]),
      [['verify',true],['missed',false],['pass',true],['verify',false]]);
    assert.deepEqual(ids(report.missed), ['unrelated']); assert.deepEqual(report.unexpected, []);
    assert.deepEqual(report.active.map(row => row.id).sort(), [0,'child','either','safe'].sort());
  }
});

test('a possible over-budget source cannot stop another independent possible recursive path', () => {
  const draft = book(entry('large', {keys: ['/port/i'], content: 'x'.repeat(400), order: 900}),
    entry('affordable', {keys: ['/port/i'], content: 'ferry', order: 100}), entry('child', {keys: ['ferry'], content: 'short'}));
  const report = run(draft, example([expect('child', true)], {dialogue: 'port', recursion: true, budget: 20}));
  assert.deepEqual(report.active, []); assert.equal(report.checks[0].verdict, 'verify');
});

test('rank follows injected group order, with separate depth, role, outlet and token budgets', () => {
  const draft = book(entry('late', {order: 230}), entry('early', {order: 10}),
    entry('deep', {position: 'at_depth', depth: 0, stSettings: {role: 2}}),
    entry('out-low', {position: 'outlet', outletName: 'letters', order: 12}),
    entry('out-high', {position: 'outlet', outletName: 'letters', order: 97}));
  const scenario = example([expect('deep', true)]), report = run(draft, scenario);
  assert.deepEqual(report.active.filter(row => row.position === 'before_char').map(row => [row.id, row.rank]), [['early',1],['late',2]]);
  assert.deepEqual(report.active.filter(row => row.position === 'outlet').map(row => [row.id, row.rank]), [['out-low',1],['out-high',2]]);
  const deep = report.active.find(row => row.id === 'deep');
  assert.deepEqual([deep.depth, deep.role, deep.rank], [0,2,1]);
  const revision = structuredClone(draft);
  revision.entries[0].order = 1;
  revision.entries[2].depth = 6; revision.entries[2].stSettings.role = 0;
  revision.entries[3].content += ' Additional letters travel by post.';
  const after = run(revision, scenario), diff = compare(report, after);
  assert.deepEqual(diff.added, []); assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed.map(({after}) => after.id).sort(), ['deep','early','late','out-low']);
  const moved = diff.changed.find(row => row.after.id === 'deep');
  assert.deepEqual([moved.before.depth, moved.after.depth, moved.after.role], [0,6,0]);
  assert.equal(diff.tokenDelta, 0); assert.ok(diff.outletTokenDelta > 0);
  assert.equal(diff.budgetDelta, after.budgetUsed - report.budgetUsed);
  const control = simulate(revision, scenario.dialogue, scenario);
  assert.deepEqual([after.tokens, after.outletTokens, after.budgetUsed, after.limit],
    [control.spent, control.outletTokens, control.budgetUsed, control.limit]);
});

test('a probability roll can free or consume budget without recursion and only dependent expectations need review',()=>{
  const fixture=book(entry('early',{order:400,content:'E'}),
    entry('optional',{order:300,content:'Lengthy harbor record. '.repeat(25),stSettings:{probability:50}}),
    entry('short',{order:200,content:'Ferry.'}),entry('permanent',{order:100,content:'Exempt.',stSettings:{ignoreBudget:true}}),
    entry('absent',{keys:['unrelated'],order:10}));
  const scenario=example([expect('early',true),expect('short',false),expect('permanent',true),expect('absent',false)],{budget:32});
  const report=run(fixture,scenario);
  assert.equal(report.status,'review');
  assert.deepEqual(report.checks.map(r=>r.verdict),['pass','verify','pass','pass']);
  assert.equal(report.checks[1].reason,'可用预算取决于其他条目的运行结果');
  // Two limiting rolls independently predict opposite activations of the short entry.
  for(const [probability,outcome] of [[0,'unexpected'],[100,'pass']]){
    const fixed=structuredClone(fixture);fixed.entries[1].stSettings.probability=probability;
    assert.equal(run(fixed,scenario).checks[1].verdict,outcome);
  }
  fixture.entries[1].content='Fits comfortably.';
  assert.equal(run(fixture,scenario).checks[1].verdict,'unexpected');
  // Once the first affordable mandatory entry consumes the remaining budget,
  // the next mandatory entry cannot fit on any path, even if the roll fails.
  const tight=book(entry('maybe',{order:300,content:'x'.repeat(80),stSettings:{probability:20}}),
    entry('one',{order:200,content:'x'.repeat(20)}),entry('two',{order:100,content:'x'.repeat(20)}));
  assert.deepEqual(run(tight,example([expect('one',true),expect('two',false)],{budget:10})).checks.map(r=>r.verdict),['verify','pass']);
});
test('activation decorators and delayed levels produce definite corrected expectations; empty injected text keeps its activation',()=>{
  const draft=book(entry('force',{keys:[],content:'@@activate\nBell.'}),
    entry('quiet',{constant:true,content:'@@dont_activate\nHush.'}),
    entry('empty',{keys:[],content:'@@activate\n'}),entry('late',{keys:['quay'],stSettings:{delayUntilRecursion:1}}),
    entry('later',{keys:['quay'],stSettings:{delayUntilRecursion:2}}));
  const report=run(draft,example([expect('force',false),expect('quiet',true),expect('empty',true),expect('late',false),expect('later',false)]));
  assert.deepEqual(report.checks.map(row=>row.verdict),['unexpected','missed','pass','unexpected','unexpected']);
  assert.equal(report.verify.length,0);
  assert.equal(report.active.find(row=>row.id==='force').tokens,estimate('Bell.').tokens);
  assert.equal(report.active.some(row=>row.id==='empty'),false);
});

test('optional external activations can consume a later budget while unrelated runtime filters cannot',()=>{
  for(const [settings,dependent] of [[{vectorized:true},true],[{sticky:2,probability:0},true],[{matchPersonaDescription:true},true],
    [{matchPersonaDescription:true,scanDepth:0},false],[{characterFilter:{names:['Pilot']}},false],
    [{characterFilter:[{type:'character',name:'Pilot',state:'oneOf'}]},false],
    [{characterFilter:[{type:'tag',name:'Crew',state:'required'}]},false],
    [{characterFilter:[{type:'persona',name:'Captain',state:'excluded'}]},false]]){
    const draft=book(entry('external',{order:200,content:'s'.repeat(250),keys:['absent name'],stSettings:settings}),
      entry('short',{order:100,content:'Bell.'}));
    const result=run(draft,example([expect('short',true)],{budget:32}));
    assert.equal(result.checks[0].verdict,dependent?'verify':'pass',JSON.stringify(settings));
    assert.deepEqual(ids(result.active),['short']);
    if(settings.characterFilter){
      assert.deepEqual(ids(result.verify),['external']);
      assert.ok(result.verify[0].reasons.includes('运行环境与外部上下文'));
    }
  }
});

test('a change between same-rank outlets is visible and enumeration of independent slots is immaterial', () => {
  const draft = book(entry('slot', {position: 'outlet', outletName: 'day'}), entry('body', {position: 'after_char'}));
  const scenario = example(), before = run(draft, scenario);
  const reversed = book(...draft.entries.toReversed());
  assert.deepEqual(compare(before, run(reversed, scenario)).changed, []);
  const revision = structuredClone(draft);
  revision.entries[0].outletName = 'night';
  const [row] = compare(before, run(revision, scenario)).changed;
  assert.deepEqual([row.before.outlet, row.after.outlet, row.before.rank, row.after.rank], ['day','night',1,1]);
});

test('zero budget, scan depth and recursion are taken from each saved case', () => {
  const draft = book(entry('seed', {content: 'bell', keys: ['ferry']}), entry('bell', {keys: ['bell']}));
  const scenario = example([expect('bell', true)], {dialogue: 'ferry\nwaiting', recursion: true});
  assert.deepEqual(ids(run(draft, scenario).active).sort(), ['bell','seed']);
  assert.deepEqual(ids(run(draft, {...scenario, recursion: false}).active), ['seed']);
  for (const scanDepth of [0,1]) assert.deepEqual(run(draft, {...scenario, scanDepth}).active, []);
  const noBudget = run(draft, {...scenario, budget: 0, expectations: [expect('seed', true)]});
  assert.deepEqual(noBudget.active, []); assert.equal(noBudget.missed[0].reason, '超出预算');
});

test('case comparisons guard book identity, dialogue, settings and assertions', () => {
  const draft = book(entry('bell')), scenario = example([expect('bell', true)]), before = run(draft, scenario);
  assert.throws(() => run({...draft, id: 'other'}, scenario));
  for (const edit of [{id: 'other'}, {dialogue: 'Another turn'}, {budget: 12}, {recursion: true}, {scanDepth: 1},
    {expectations: [expect('bell', false)]}, {expectations: []}]) {
    assert.throws(() => compare(before, run(draft, {...scenario, ...edit})));
  }
  assert.deepEqual(compare(before, run({...draft, id: '0'}, scenario)).checkChanges, []);
});
