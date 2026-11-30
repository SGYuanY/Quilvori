import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone,Date,TextEncoder,TextDecoder});
for(const name of ['work-restore','store','entry-impact','library-actions','work-backup','backup-review','formats','pair-review']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env);
}
const {TAStore:store,TALibraryActions:actions,TABackupReview:merge,TAFormats:formats,TAPairReview:ai,TAWorkRestore:history}=env;
const json=value=>JSON.parse(JSON.stringify(value));
const entry=(id,name)=>({id,comment:name,keys:[name],content:'Departures at '+name});
const book=(id=0)=>({id,name:'Harbor',entries:[entry(0,'North quay'),entry('bell','Harbor bell')]});
const fixture=(id=0,bookId=0)=>({
  id,bookId,name:'Morning crossing',dialogue:'Private fixture dialogue at the north quay.',
  budget:180,scanDepth:2,recursion:false,expectations:[
    {id:'0',name:'Original quay name',active:true},{id:'bell',name:'Harbor bell',active:false},
  ],
});
const library=(tests,books=[book()])=>store.verify({worldBooks:books,dialogueTests:tests});
const choices=(preview,decide)=>new Map(preview.conflicts.map(c=>[c.key,decide(c)]));

test('legacy libraries load and full replacements retain scoped tests, settings and former entry names',()=>{
  const older={worldBooks:[book()]};
  assert.deepEqual(json(store.verify(older).dialogueTests),[]);
  assert.equal(Object.hasOwn(older,'dialogueTests'),false);
  const testCase=fixture('east','0');
  const lib=library([testCase]);
  assert.equal(lib.dialogueTests[0].bookId,0);
  assert.equal(lib.dialogueTests[0].expectations[0].id,0);
  assert.equal(testCase.bookId,'0');
  assert.equal(testCase.expectations[0].id,'0');
  const packet=formats.backupOf(lib,{drafts:[],records:[],limits:[],versions:[]});
  const restored=store.verify(formats.readBackup(json(packet)).library);
  assert.deepEqual(json(restored.dialogueTests),json(lib.dialogueTests));
  const earlier={...restored.worldBooks[0],entries:[]};
  const manuscript=history.restoreSnapshot(restored,'worldBooks',earlier,restored.worldBooks[0]);
  const rewound=store.verify({...restored,worldBooks:[manuscript]});
  assert.deepEqual(json(rewound.dialogueTests),json(restored.dialogueTests));
  assert.equal(rewound.worldBooks[0].entries.length,0);
  for(const wire of [formats.bookToWorldInfo(manuscript),formats.bookToCharacterBook(manuscript),
    ai.manuscripts({id:'keeper',name:'Keeper'},manuscript,null)]){
    assert.ok(!JSON.stringify(wire).includes('Private fixture dialogue'));
    assert.ok(!JSON.stringify(wire).includes('dialogueTests'));
  }
});

test('validate stable IDs, ownership, booleans, text and the settings the simulator can represent',()=>{
  assert.ok(library([{...fixture(),budget:0,scanDepth:0,expectations:[]}]));
  assert.ok(library([{...fixture(),scanDepth:1000,expectations:[{id:7,name:'',active:false}]}]));
  for(const change of [{bookId:null},{bookId:null,detachedBookId:''},{bookId:0,detachedBookId:1},{id:''},{name:'  '},{dialogue:'\n '},{budget:0.5},{budget:-1},
    {scanDepth:1001},{scanDepth:'2'},{recursion:0},{expectations:null},{expectations:[{id:0,name:'a',active:1}]},
    {expectations:[{id:0,active:true}]},{expectations:[{id:0,name:'a',active:true},{id:'0',name:'b',active:false}]}]){
    assert.throws(()=>library([{...fixture(),...change}]),/dialogueTests/);
  }
  for(const key of ['name','dialogue','bookId','budget','scanDepth','recursion','expectations']){
    const row=fixture();delete row[key];assert.throws(()=>library([row]),/dialogueTests/);
  }
  assert.throws(()=>library([fixture(),fixture('0')]),/dialogueTests/);
});

test('recover a case left by an older deletion, retaining its authorship, identity, expectations and settings',()=>{
  const incoming={worldBooks:[book(7)],dialogueTests:[fixture('missing','0'),fixture('live',7)],
    chats:[{id:0,name:'Unrelated chat',messages:[{mes:'Keep this chat.'}]}]};
  const recovered=store.verify(incoming);
  assert.deepEqual(json(recovered.dialogueTests[0]),{...incoming.dialogueTests[0],bookId:null,detachedBookId:'0'});
  assert.equal(incoming.dialogueTests[0].bookId,'0');
  assert.deepEqual(json(recovered.worldBooks.map(x=>x.id)),[7]);
  assert.equal(recovered.chats[0].messages[0].mes,'Keep this chat.');
  const saved=store.verify(formats.readBackup(json(formats.backupOf(recovered))).library);
  assert.deepEqual(json(saved.dialogueTests),json(recovered.dialogueTests));
  const removed=actions.remove(saved,actions.plan(saved,'dialogueTests','missing'));
  assert.deepEqual(json(actions.undo(removed.library,removed.receipt).dialogueTests),json(saved.dialogueTests));
  // The other library's similarly named book even has the original numeric ID.
  const local=library([fixture('local',0)],[book(0),book(7)]);
  for(const merged of [store.merge(local,incoming),merge.apply(merge.plan(local,incoming),new Map()),
    store.merge(saved,{worldBooks:[book(0)]})]){
    const testCase=store.byId(merged.dialogueTests,'missing');
    assert.deepEqual(json(testCase),json(saved.dialogueTests[0]));
    assert.ok(store.byId(merged.worldBooks,0));
    assert.ok(!actions.plan(merged,'worldBooks',0).refs.some(ref=>ref.path[1]?.value==='missing'));
  }
});

test('a detached ownership conflict is resolved as a whole case even when the old ID matches the live book',()=>{
  const local=library([fixture(0,0)]);
  const incoming={worldBooks:[],dialogueTests:[{...fixture('0','0'),dialogue:'Unassigned scene.'}]};
  const preview=merge.plan(local,incoming);
  assert.equal(preview.conflicts.length,1);
  assert.deepEqual(json(merge.apply(preview,new Map()).dialogueTests),json(local.dialogueTests));
  const detached=merge.apply(preview,choices(preview,()=>'backup')).dialogueTests;
  assert.equal(detached[0].bookId,null);assert.equal(detached[0].detachedBookId,'0');
  const copied=merge.apply(preview,choices(preview,()=>'copy'));
  assert.deepEqual(json(copied.dialogueTests.map(test=>test.bookId)),[0,null]);
  assert.equal(copied.dialogueTests[1].dialogue,'Unassigned scene.');
  const changed={worldBooks:[],dialogueTests:[{...detached[0],name:'New name'}]};
  const detachedReview=merge.plan({worldBooks:[],dialogueTests:detached},changed);
  assert.deepEqual(json(detachedReview.conflicts.map(c=>c.path.at(-1))),['name']);
});

test('delete and undo a book with all its test cases and keep same-name books independent',()=>{
  const lib=library([fixture(0,'0'),fixture('other',7),fixture('second',0)],[book(0),book(7)]);
  const plan=actions.plan(lib,'worldBooks','0');
  assert.deepEqual(json(plan.refs.map(ref=>ref.type)),['dialogueCase','dialogueCase']);
  const deletion=actions.remove(lib,plan);
  assert.deepEqual(json(deletion.library.dialogueTests.map(t=>t.id)),['other']);
  assert.deepEqual(json(actions.undo(deletion.library,deletion.receipt)),json(lib));
  const standalone=actions.remove(lib,actions.plan(lib,'dialogueTests','0'));
  assert.deepEqual(json(actions.undo(standalone.library,standalone.receipt)),json(lib));
  const withoutBook=actions.remove(standalone.library,actions.plan(standalone.library,'worldBooks',0)).library;
  assert.throws(()=>actions.undo(withoutBook,standalone.receipt));
  const received=[{kind:'add',path:['worldBooks'],value:lib.worldBooks[0]}];
  assert.equal(actions.undoReferences(lib,received).length,2);
  for(const row of lib.dialogueTests.filter(row=>row.bookId===0))received.push({kind:'add',path:['dialogueTests'],value:row});
  assert.deepEqual(json(actions.undoReferences(lib,received)),[]);
  lib.dialogueTests[0].name='Edited while deleting';
  assert.throws(()=>actions.remove(lib,plan));
});

test('keep, accept and copy edits to a case, including explicitly cleared and removed assertions',()=>{
  const local=library([fixture()]);
  const incoming=library([{...fixture('0','0'),dialogue:'Revised dialogue',expectations:[]}]);
  const before=JSON.stringify([local,incoming]);
  const preview=merge.plan(local,incoming);
  assert.deepEqual(json(preview.conflicts.map(c=>[c.owner?.collection,c.path.at(-1)])),[['dialogueTests','dialogue'],['dialogueTests','expectations']]);
  const keep=merge.apply(preview,new Map());
  assert.deepEqual(json(keep.dialogueTests),json(local.dialogueTests));
  const accepted=merge.apply(preview,choices(preview,()=>'backup'));
  assert.deepEqual(json(accepted.dialogueTests),[{...json(incoming.dialogueTests[0]),id:0}]);
  const duplicated=merge.apply(preview,choices(preview,()=>'copy'));
  assert.deepEqual(json(duplicated.dialogueTests[0]),json(local.dialogueTests[0]));
  assert.equal(duplicated.dialogueTests[1].bookId,0);
  assert.deepEqual(json(duplicated.dialogueTests[1].expectations),[]);
  assert.equal(duplicated.dialogueTests[1].backupCopyOf,0);
  assert.equal(JSON.stringify([local,incoming]),before);
  const another=structuredClone(incoming);another.dialogueTests[0].expectations=[{id:'bell',name:'New bell name',active:true}];
  assert.deepEqual(json(store.merge(local,another).dialogueTests[0].expectations),another.dialogueTests[0].expectations);
});

test('a case ID collision across different books offers whole cases with the matching assertions',()=>{
  const local=library([fixture()],[book(0),book(7)]);
  const incoming=library([{...fixture('0',7),dialogue:'A different manuscript',expectations:[]}],[book(0),book(7)]);
  const preview=merge.plan(local,incoming);
  assert.equal(preview.conflicts.length,1);
  const conflict=preview.conflicts[0];
  assert.equal(conflict.owner.collection,'dialogueTests');
  assert.deepEqual(json(merge.apply(preview,new Map()).dialogueTests),json(local.dialogueTests));
  const accepted=merge.apply(preview,new Map([[conflict.key,'backup']]));
  assert.deepEqual(json(accepted.dialogueTests),[{...json(incoming.dialogueTests[0]),id:0}]);
  const copied=merge.apply(preview,new Map([[conflict.key,'copy']]));
  assert.equal(copied.dialogueTests[0].bookId,0);assert.equal(copied.dialogueTests[1].bookId,7);
  assert.equal(copied.dialogueTests[0].expectations.length,2);assert.equal(copied.dialogueTests[1].expectations.length,0);
});

test('splitting a world book carries its incoming test cases exactly once and preserves local-only cases',()=>{
  const local=library([fixture(),fixture('local only'),fixture('shared unchanged')]);
  const incoming=library([{...fixture('0','0'),dialogue:'Older draft'},fixture('incoming only','0'),fixture('shared unchanged','0')],[{...book('0'),name:'Revised Harbor'}]);
  const preview=merge.plan(local,incoming);
  for(const caseChoice of ['keep','backup','copy']){
    const copies=new Map(),result=merge.apply(preview,choices(preview,c=>c.owner?.collection==='worldBooks'?'copy':caseChoice),local,copies);
    const sibling=copies.get('worldBooks').get('0');
    const cases=result.dialogueTests.filter(t=>t.bookId===sibling);
    assert.equal(cases.length,3);
    assert.deepEqual(json(cases.map(row=>row.backupCopyOf ?? row.id).map(String).sort()),['0','incoming only','shared unchanged']);
    assert.equal(cases.find(row=>String(row.backupCopyOf)==='0').dialogue,'Older draft');
    assert.deepEqual(json(result.dialogueTests.filter(t=>t.bookId===0).map(t=>t.id)),[0,'local only','shared unchanged']);
    assert.equal(result.dialogueTests[0].dialogue,caseChoice==='backup'?'Older draft':local.dialogueTests[0].dialogue);
    assert.deepEqual(json(store.verify(formats.readBackup(json(formats.backupOf(result))).library).dialogueTests),json(result.dialogueTests));
  }
});
