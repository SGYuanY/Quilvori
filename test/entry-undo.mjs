import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/store.js';
import '../js/record-edits.js';

const undo=globalThis.TAEntryUndo;
const a={id:0,stUid:0,content:'Alpha'},b={id:'00',stUid:1,content:'Beta'},c={id:2,stUid:2,content:'Gamma'};
const clash=/lore\.undoConflict/;

test('undo deletion uses a surviving neighbour and keeps incoming contents and order',()=>{
  const stack=[];undo.removed(stack,[a,b,c],b);
  const updated={...a,content:'New text'},added={id:'d',stUid:3};
  assert.deepEqual(undo.undo([added,updated,c],stack[0]),[added,updated,b,c]);
  assert.deepEqual(undo.undo([added,updated],stack[0]),[added,updated,b]);
  assert.deepEqual(undo.undo([added],stack[0]),[added,b]);
  const already=[c,b,a];assert.equal(undo.undo(already,stack[0]),already);
  assert.throws(()=>undo.undo([{...b,content:'Different entry'}],stack[0]),clash);
  assert.throws(()=>undo.undo([{id:'another',stUid:'1'}],stack[0]),clash);
});

test('undo creation removes only its unchanged entry and refuses a modified or reused ID',()=>{
  const stack=[];undo.added(stack,a);
  const updated={...c,content:'Incoming'};assert.deepEqual(undo.undo([updated,a,b],stack[0]),[updated,b]);
  const gone=[updated,b];assert.equal(undo.undo(gone,stack[0]),gone);
  assert.throws(()=>undo.undo([{...a,content:'New'},b],stack[0]),clash);
  assert.throws(()=>undo.undo([{...a,id:'0',stUid:9}],stack[0]),clash);
});

test('a multi-field edit rebases onto unrelated fields and checks all conflicts before altering anything',()=>{
  const stack=[],old={...a,constant:true,keys:['A']};
  undo.edited(stack,old,[{key:'constant',before:true,after:false},{key:'keys',before:['A'],after:['B']}]);
  const live={...old,constant:false,keys:['B'],content:'Edited elsewhere',extra:{nested:1}};
  assert.deepEqual(undo.undo([live,c],stack[0]),[{...live,constant:true,keys:['A']},c]);
  const conflict={...live,keys:['C']};assert.throws(()=>undo.undo([conflict],stack[0]),clash);
  assert.equal(conflict.constant,false);assert.deepEqual(conflict.keys,['C']);
  assert.deepEqual(undo.undo([conflict],stack[0],true),[{...conflict,constant:true,keys:['A']}]);
  assert.throws(()=>undo.undo([{...live,stUid:5}],stack[0],true),clash);
  assert.throws(()=>undo.undo([b],stack[0],true),clash);
});

test('typing coalesces per focus session, preserves missing fields and respects a discontinuous edit',()=>{
  const stack=[],entry={...a};
  const one=undo.edited(stack,entry,[{key:'category',before:undefined,after:'H'}]);
  const two=undo.edited(stack,entry,[{key:'category',before:'H',after:'History'}],one);
  assert.equal(one,two);assert.equal(stack.length,1);
  assert.deepEqual(undo.undo([{...entry,category:'History'}],one),[entry]);
  undo.edited(stack,entry,[{key:'category',before:'Other',after:'Later'}],one);
  assert.equal(stack.length,2);
  const inner=[];const step=undo.edited(inner,entry,[{key:'content',before:'A',after:'B'}]);
  undo.edited(inner,entry,[{key:'content',before:'B',after:'A'}],step);
  assert.deepEqual(inner,[]);
});

test('undo a single extension value while another extension has changed',()=>{
  const rule={version:1,id:'harbor'},stack=[];
  undo.edited(stack,a,[{group:'stExtensions',key:'quilvori_story',before:undefined,after:rule}]);
  const live={...a,stExtensions:{quilvori_story:rule,vendor:{newer:true}}};
  assert.deepEqual(undo.undo([live],stack[0]),[{...a,stExtensions:{vendor:{newer:true}}}]);
  const revised={...live,stExtensions:{...live.stExtensions,quilvori_story:{...rule,id:'revised'}}};
  assert.throws(()=>undo.undo([revised],stack[0]),clash);
  assert.deepEqual(undo.undo([revised],stack[0],true),[{...a,stExtensions:{vendor:{newer:true}}}]);
  assert.deepEqual(undo.undo([{...a,stExtensions:{quilvori_story:rule}}],stack[0]),[a]);
});

test('forty flag changes retain the flags and identities, independent of the size of the book',()=>{
  const stack=[];const big={id:0,content:'x'.repeat(1_000_000),enabled:true};
  for(let i=0;i<42;i++){undo.edited(stack,big,[{key:'enabled',before:big.enabled,after:!big.enabled}]);big.enabled=!big.enabled;}
  assert.equal(stack.length,40);assert.ok(JSON.stringify(stack).length<10_000);
});

test('outline edits revert as one committed step before earlier typing and preserve other fields',()=>{
  const stack=[],before=[{...a,content:'Handwritten',enabled:true},b,c];
  undo.edited(stack,a,[{key:'content',before:a.content,after:before[0].content}]);
  const after=before.map((entry,i)=>i===2 ? entry : {...entry,enabled:false,order:i*5});
  const publish=undo.prepareOutline(stack,before,after);
  assert.equal(stack.length,1,'no step before the transaction commits');
  publish();assert.equal(stack.length,2);
  assert.doesNotMatch(JSON.stringify(stack.at(-1)),/Handwritten/);
  const newer={...after[1],content:'Newer text',vendor:{extra:0}};
  const live=[c,{...after[0],id:'0',stUid:'0'},newer],original=structuredClone(live);
  for(const conflict of [{id:9},{stUid:9},{stUid:undefined},{order:888},{enabled:true}]){
    const changed=[...live.slice(0,2),{...newer,...conflict}];
    assert.throws(()=>undo.undo(changed,stack.at(-1),true),clash);
    assert.deepEqual(changed[1],original[1],'a later conflict left the first entry unchanged');
  }
  const prior=undo.undo(live,stack.pop());
  assert.deepEqual(prior,[c,{...before[0],id:'0',stUid:'0'},{...b,content:'Newer text',vendor:{extra:0}}]);
  assert.equal(undo.undo(prior,stack.pop())[1].content,'Alpha');
  assert.deepEqual(live,original);
});

test('outline moves require both the landing neighbours and the original gap, including native UIDs',()=>{
  const d={id:3,stUid:33},e={id:4},extra={id:5};
  const before=[a,b,c,d,e],after=[a,c,d,b,e],stack=[];
  undo.prepareOutline(stack,before,after,b.id)();
  const updated={...b,content:'Edited in place'},first={...a,id:'0',stUid:'0'};
  assert.deepEqual(undo.undo([extra,first,c,d,updated,e],stack[0]),[extra,first,updated,c,d,e]);
  for(const changed of [[a,c,b,d,e],[a,extra,c,d,b,e],[a,c,d,b,extra,e],[a,c,d,{...b,stUid:0},e],
    [a,{...c,stUid:22},d,b,e],[a,c,{...d,stUid:23},b,e],[a,c,d,b,{...e,stUid:4}],[a,c,d,e]]){
    assert.throws(()=>undo.undo(changed,stack[0],true),clash);
  }
  for(const [from,to] of [[[a,b,c],[b,c,a]],[[b,c,a],[a,b,c]],[[a,b],[b,a]]]){
    undo.prepareOutline(stack,from,to,'0')();
    assert.deepEqual(undo.undo(to,stack.pop()),from);
  }
});
