import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/store.js';
import '../js/text-analysis.js';
import '../js/context-tools.js';
import '../js/context-assembler.js';

const {analyze, project, geometry} = globalThis.TALoreCascade;
const C = globalThis.TAContext, {byId} = globalThis.TAStore;
const entry = (id, keys = [], content = '', fields = {}) =>
  ({id, keys, content, comment: 'Entry '+id, enabled: true, position: 'before_char', ...fields});
const tokens = entries => entries.reduce((sum, e) => sum + C.entrySize(e).tokens, 0);
const has = (model, id, flag) => byId(model.nodes,id).flags.includes(flag);

test('keyword → outlet chains preserve stored ID types and exact costs for both zero representations', () => {
  for (const zero of [0,'0']) {
    const rows = [entry(zero,['start'],'beacon'), entry('00',['beacon'],'{{outlet::wire}}'),
      entry(2,[],'最后的消息',{position:'outlet',outletName:'wire'}), entry(3,['beacon'],'',{enabled:false})];
    const book = {entries:rows}, before = structuredClone(book), model = analyze(book);
    assert.deepEqual(book,before);
    assert.deepEqual(model.edges.map(e => [e.fromId,e.toId,e.key,e.explicit,e.inCycle]),
      [[zero,'00','beacon',false,false],['00',2,'wire',true,false]]);
    const source = byId(model.nodes, typeof zero === 'string' ? 0 : '0');
    assert.equal(source.id,zero);
    assert.deepEqual(source.reachableIds,['00',2]);
    assert.equal(source.reachableCount,2);
    assert.equal(source.cascadeTokens,tokens(rows.slice(0,3)));
    assert.equal(byId(model.nodes,'00').cascadeTokens,tokens(rows.slice(1,3)));
    assert.equal(byId(model.nodes,2).tokens,C.entrySize(rows[2]).tokens);
    assert.equal(has(model,2,'island'),false);
    assert.equal(model.budget,2048);
    assert.equal(model.summary.enabled,3);
  }
});

test('cycles of two, three and a self-referencing outlet stay distinct and only internal edges carry cycle warnings', () => {
  const entries = [entry('a',['ka'],'kb kc'),entry('b',['kb'],'ka'),entry('c',['kc'],'kd'),
    entry('d',['kd'],'ke'),entry('e',['ke'],'kc end'),entry('z',['end'],'stop'),
    entry('self',[],'{{outlet::own}}',{position:'outlet',outletName:'own'})];
  const model = analyze({entries});
  const cycleKey = ids => ids.join('');
  assert.deepEqual(model.cycles.map(cycleKey).sort(),['ab','cde','self']);
  assert.equal(model.summary.cycles,3);
  assert.equal(model.summary.cycleNodes,6);
  assert.deepEqual(model.edges.filter(e => !e.inCycle).map(e => [e.fromId,e.toId]),[['a','c'],['e','z']]);
  for (const n of model.nodes.filter(n => n.cycleIndex !== null)) {
    assert.ok(n.flags.includes('cycle'));
    assert.ok(model.cycles[n.cycleIndex].includes(n.id));
    assert.ok(!n.reachableIds.includes(n.id));
  }
  assert.equal(byId(model.nodes,'a').cascadeTokens,tokens(entries.slice(0,6)));
  assert.equal(byId(model.nodes,'self').reachableCount,0);
  assert.equal(byId(model.nodes,'self').cascadeTokens,C.entrySize(entries[6]).tokens);
});

test('parallel mechanisms and reconverging branches do not double-count neighbours or budget; zero disables alerts', () => {
  const rows = [entry(0,['seed'],'left right {{outlet::wire}}'),entry('left',['left'],'last',{position:'outlet',outletName:'wire'}),
    entry('right',['right'],'last'),entry('last',['last'],'结尾'.repeat(24))];
  const total = tokens(rows), book = {entries:rows,stBookFields:{token_budget:total-1}};
  const model = analyze(book), first = byId(model.nodes,'0');
  assert.equal(model.edges.length,5);
  assert.equal(first.outDegree,2);
  assert.equal(first.reachableCount,3);
  assert.equal(first.cascadeTokens,total);
  assert.equal(byId(model.nodes,'last').inDegree,2);
  assert.deepEqual(model.nodes.filter(n => n.flags.includes('hub')).map(n => n.id),[0,'last']);
  assert.ok(has(model,0,'budgetHot'));
  assert.equal(analyze(book,{budget:total}).summary.budgetHot,0);
  assert.equal(analyze(book,{budget:0}).summary.budgetHot,0);
  assert.equal(analyze({...book,stBookFields:{token_budget:0}}).summary.budgetHot,0);
  assert.ok(has(analyze(book,{budget:1}),'last','budgetHot'));
  assert.ok(model.nodes.every(n => n.heat >= 0 && n.heat <= 1));
  assert.equal(model.summary.top[0].heat,1);
  assert.ok(model.summary.top.every((n,i,a) => !i || n.heat <= a[i-1].heat));
});

test('both owners of shared and contained literals are diagnosed using case, whole-word and unsupported-key rules', () => {
  const rows = [entry('dup1',['shared']),entry('dup2',['SHARED']),entry('short',['harbor']),
    entry('long1',['harbor light']),entry('long2',['Harbor bells']),entry('word',['cat'],'',{matchWholeWords:true}),
    entry('joined',['locate']),entry('case1',['RUNE'],'',{caseSensitive:true}),entry('case2',['rune'],'',{caseSensitive:true}),
    entry('regex1',['/hello/i']),entry('regex2',['/hello/i']),entry('constant',['shared'],'',{constant:true}),
    entry('off',['harbor'],'',{enabled:false}),entry('alone',['   ']),entry('out',[],'',{position:'outlet',outletName:'news'}),
    entry('caller',[],'{{outlet::news}}',{constant:true})];
  const model = analyze({entries:rows});
  assert.deepEqual(model.nodes.filter(n => n.flags.includes('collision')).map(n => n.id),['dup1','dup2','short','long1','long2']);
  assert.deepEqual(model.nodes.filter(n => n.flags.includes('island')).map(n => n.id),['alone']);
  assert.equal(model.summary.collisions,5);
  assert.equal(model.summary.islands,1);
});

test('all edges agree with the editor for blocked recursion, explicit outlets, case sensitivity and whole words', () => {
  const rows = [entry(0,[],'cat CAT fox {{outlet::wire}}',{stSettings:{preventRecursion:true}}),
    entry(1,[],'locate fox CAT'),entry(2,['cat'],'',{caseSensitive:true,matchWholeWords:true}),
    entry(3,['fox'],'',{stSettings:{excludeRecursion:true}}),entry(4,['cat'],'',{constant:true}),
    entry(5,[],'',{position:'outlet',outletName:'wire'}),entry(6,[],'cat',{enabled:false})];
  const book = {entries:rows}, expected = rows.flatMap(source => C.relations(book,source)).map(e => [e.from.id,e.to.id,e.key,e.explicit]);
  assert.deepEqual(expected,[[0,5,'wire',true]]);
  assert.deepEqual(analyze(book).edges.map(e => [e.fromId,e.toId,e.key,e.explicit]),expected);
});

test('120- and 240-entry books retain all dependencies; filters run before paging with deterministic, disjoint node boxes', () => {
  const key = i => 'key'+String(i).padStart(3,'0')+'z';
  for (const size of [120,240]) {
    const entries = Array.from({length:size}, (_,i) => entry(i, i === size-1 ? [] : [key(i)], i < size-2 ? key(i+1) : ''));
    const start = performance.now(), model = analyze({entries}), elapsed = performance.now() - start;
    console.log('Cascade analysis of '+size+' entries: '+elapsed.toFixed(1)+' ms');
    assert.ok(elapsed < 2500,'large book analysis took '+elapsed+' ms');
    assert.equal(model.nodes.length,size);
    assert.equal(model.edges.length,size-2);
    assert.equal(model.summary.hubs,size-4);
    assert.equal(model.truncated,true);
    assert.equal(model.graph.total,size);
    assert.equal(model.graph.nodes.length,48);
    assert.deepEqual(model.graph,project(model));
    assert.deepEqual(project(model,'island').nodes.map(n=>n.id),[size-1]);
    assert.deepEqual(project(model,'cycle').nodes,[]);
    assert.ok(!model.graph.nodes.some(n => n.id === size-1));
    const second = project(model,'all',1);
    assert.ok(second.nodes.every(n => !byId(model.graph.nodes,n.id)));
    const custom = analyze({entries},{maxGraphNodes:7});
    assert.equal(custom.graph.nodes.length,7);
    assert.equal(project(custom,'island').truncated,false);
    assert.deepEqual(custom.graph,analyze({entries},{maxGraphNodes:7}).graph);
    for (const [i,a] of model.graph.nodes.entries()) {
      assert.ok(a.x>=0 && a.y>=0 && a.x+geometry.nodeWidth<=model.graph.width && a.y+geometry.nodeHeight<=model.graph.height);
      for (const b of model.graph.nodes.slice(i+1)) assert.ok(Math.abs(a.x-b.x)>=geometry.nodeWidth || Math.abs(a.y-b.y)>=geometry.nodeHeight);
    }
  }
  const empty = analyze({entries:[]});
  assert.equal(empty.summary.enabled,0);
  assert.equal(empty.truncated,false);
  assert.deepEqual(analyze({}).summary,empty.summary);
});
