import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/store.js';
import '../js/entry-impact.js';
import actions from '../js/library-actions.js';

const {inspect,changedEntries}=globalThis.TAEntryImpact;
const book={id:0,name:'Almanac',entries:[{id:0,content:'Private tide schedule'},{id:'00'},{id:'dock'}]};
const library={
  worldBooks:[book,{id:'00',name:'Almanac',entries:[{id:0}]}],
  characters:[{id:0,name:'Keeper',source:{embeddedBookId:'0'}},
    {id:'twin',name:'Keeper',embeddedBookId:0,source:{embeddedBookId:'0'}},
    {id:'elsewhere',name:'Keeper',embeddedBookId:'00',source:{embeddedBookId:0}},
    {id:'detached',name:'Keeper',embeddedBookId:'',source:{embeddedBookId:0}}],
  personas:[{id:0,name:'Keeper',worldBookId:'0'},{id:1,name:'Keeper',lorebook:'Almanac'},
    {id:2,name:'Keeper',worldBookId:'00'}],
  quickReplySets:[{id:0,name:'Signal',workSource:{bookId:'0',entryIds:['0',0,'00']}},
    {id:1,name:'Signal',workSource:{bookId:0,entryIds:['dock']}},
    {id:2,name:'Unscoped',workSource:{bookId:'0'}},
    {id:3,name:'Elsewhere',workSource:{bookId:'00',entryIds:[0]}},
    {id:4,name:'Keeper',workSource:{characterId:0,bookName:'Almanac',entryIds:[0]}}],
  dialogueTests:[{id:0,name:'Tide',bookId:0,expectations:[{id:'0',active:false},{id:'dock',active:true}]},
    {id:1,name:'Tide',bookId:'00',expectations:[{id:0,active:true}]},
    {id:2,name:'Detached',bookId:null,detachedBookId:0,expectations:[{id:0,active:true}]},
    {id:3,name:'Unasserted',bookId:'0',expectations:[]}],
};
const readers={characters:[{id:0,name:'Keeper'},{id:'twin',name:'Keeper'}],personas:[{id:0,name:'Keeper'}]};

test('finds the exact book and entry, including negative assertions, and returns only labels and IDs',()=>{
  const before=structuredClone(library);
  assert.deepEqual(inspect(library,'0',['0',0]),{
    quickReplies:[{id:0,name:'Signal',entryIds:[0]}],cases:[{id:0,name:'Tide',entryIds:[0]}],...readers,
  });
  assert.deepEqual(inspect(library,0,['00','dock']),{
    quickReplies:[{id:0,name:'Signal',entryIds:['00']},{id:1,name:'Signal',entryIds:['dock']}],
    cases:[{id:0,name:'Tide',entryIds:['dock']}],...readers,
  });
  assert.deepEqual(inspect(library,'00',[0]),{
    quickReplies:[{id:3,name:'Elsewhere',entryIds:[0]}],cases:[{id:1,name:'Tide',entryIds:[0]}],
    characters:[{id:'elsewhere',name:'Keeper'}],personas:[{id:2,name:'Keeper'}],
  });
  assert.deepEqual(library,before);
});

test('keeps book-wide and empty entry selections distinct and retains missing explicit targets',()=>{
  const all=inspect(library,0,null);
  assert.deepEqual(all.quickReplies,[{id:0,name:'Signal',entryIds:[0,'00']},
    {id:1,name:'Signal',entryIds:['dock']},{id:2,name:'Unscoped',entryIds:[]}]);
  assert.deepEqual(all.cases,[{id:0,name:'Tide',entryIds:[0,'dock']},{id:3,name:'Unasserted',entryIds:[]}]);
  assert.deepEqual(inspect(library,0,[]),{quickReplies:[],cases:[],...readers});
  const live={...library,dialogueTests:[{id:'old',name:'Prior expectation',bookId:0,expectations:[{id:'gone',active:true}]}]};
  assert.deepEqual(inspect(live,'0',['gone']).cases,[{id:'old',name:'Prior expectation',entryIds:['gone']}]);
});

test('book removal also cleans inactive legacy source slots and undo restores the exact original owners',()=>{
  const original=structuredClone(library),plan=actions.plan(library,'worldBooks','0');
  const cards=plan.refs.filter(ref=>ref.type==='embedded');
  assert.deepEqual(cards.map(ref=>[ref.path[1].value,ref.path[2] || 'card',ref.active]),[
    [0,'source',true],['twin','card',true],['twin','source',false],['elsewhere','source',false],['detached','source',false],
  ]);
  const next=actions.remove(library,plan);
  assert.equal(next.library.characters.find(row=>row.id==='elsewhere').embeddedBookId,'00');
  assert.equal(next.library.characters.find(row=>row.id==='elsewhere').source.embeddedBookId,null);
  assert.equal(next.library.quickReplySets.find(row=>row.id===3).workSource.bookId,'00');
  assert.deepEqual(actions.undo(next.library,next.receipt),original);
  assert.deepEqual(library,original);
});

test('detects content and relative-order changes without counting shifts caused by insertion or deletion',()=>{
  const a={id:0,text:'A',extra:{left:1,right:[2,3]}},b={id:'00',text:'B'},c={id:'dock',text:'C'};
  const baseline={id:0,entries:[a,b,c]};
  const diff=rows=>changedEntries(baseline,{id:'0',entries:rows});
  assert.deepEqual(diff([{extra:{right:[2,3],left:1},text:'A',id:0},b,c]),[]);
  assert.deepEqual(diff([b,c]),[0]);
  assert.deepEqual(diff([{id:'new'},a,b,c]),['new']);
  assert.deepEqual(diff([a,{...b,text:'Revised'},c]),['00']);
  assert.deepEqual(diff([a,{...b,id:9},c]),['00',9]);
  assert.deepEqual(diff([b,a,c]),[0,'00']);
  assert.deepEqual(diff([c,b,a]),[0,'00','dock']);
  assert.deepEqual(diff([{...a,id:'0'},b,c]),[0]);
  assert.throws(()=>changedEntries(baseline,{id:'another',entries:[a,b,c]}));
});
