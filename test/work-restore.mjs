import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone, Date});
for(const name of ['store','entry-impact','work-backup','work-restore']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env);
}
const {TAStore:S, TAWorkRestore:R}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const key=(kind,id)=>JSON.stringify([kind,String(id)]);
const uid=()=>{let n=0;return kind=>kind+'-'+(++n);};
const asset=(id,name,dataUrl)=>({id,name,kind:'avatar',dataUrl});
const book=(id,name,cover)=>({id,name,entries:[{id:0,stUid:44,comment:'Harbor',content:'Tide signal',keys:['quay']}],coverAssetId:cover});
function fixture(){
  const local=S.verify({
    characters:[{id:0,name:'Revised Keeper',description:'Current manuscript',creationSource:'local source',creationRecordKeys:['local receipt'],creationPeerKeys:['local companion']}],
    worldBooks:[book(0,'Current atlas',0)],assets:[asset(0,'Current portrait','current'),asset('shared','Shared illustration','shared'),asset('missing','Unrelated local image','other')],
    stickerPacks:[{id:0,name:'Modern pack',stickers:[]}],
    chats:[{id:0,name:'Local chat',messages:[{mes:'Private local dialogue'}]}],settings:{backupNote:'keep'},
  });
  const incoming=S.verify({
    characters:[{id:0,name:'Keeper',description:'Older manuscript',personality:'A careful navigator',avatarAssetId:0,
      expressionAssetIds:['shared','missing'],stickerPackId:0,embeddedBookId:0,source:{embeddedBookId:0,author:'Fixture author'},
      creationSource:'file source',creationRecordKeys:['file receipt'],creationPeerKeys:['file companion'],folderTextHash:'device hash',extra:{native:true}}],
    worldBooks:[book(0,'Old atlas','cover'),book('historic','Lost tides','old-cover')],assets:[
      asset(0,'Old portrait','old'),asset('shared','Shared illustration','shared'),asset('cover','Old cover','cover'),
      asset('old-cover','Past cover','past'),asset('past','Former portrait','earlier'),asset('unrelated','Unused media','outside'),
    ],
    stickerPacks:[{id:0,name:'Old pack',stickers:[{name:'smile',dataUrl:'fixture image'}]}],
    chats:[{id:'outside',name:'Outside',messages:[]}],settings:{backupNote:'outside'},
  });
  const earlier={...incoming.characters[0],name:'First edition',avatarAssetId:'past',embeddedBookId:'historic',expressionAssetIds:[]};
  const state={versions:[
    {kind:'characters',id:0,time:1,label:'Earlier',reason:'手动快照',value:earlier},
    {kind:'characters',id:'0',time:2,label:'Deleted other edition',reason:'手动快照',value:{id:'0',name:'Different identity'}},
  ]};
  return {local,incoming,state};
}
function choices(plan,snapshots=[],omit=[],mode='copy'){
  const history=new Set(snapshots);
  return {mode,snapshots:history,dependencies:new Set(R.dependencies(plan,history).filter(d=>d.row&&!omit.includes(d.key)).map(d=>d.key))};
}
test('finds cards and books by name, ID, text and keywords without indexing outside works',()=>{
  const {incoming}=fixture();
  assert.deepEqual(plain(R.search(incoming,'KEEPER navigator')),[{kind:'characters',id:0,name:'Keeper'}]);
  assert.deepEqual(Array.from(R.search(incoming,'ATLAS quai')),[]);
  assert.equal(R.search(incoming,'atlas Quay')[0].kind,'worldBooks');
  assert.equal(R.search(incoming,'outside').length,0);
  assert.equal(R.search(incoming,'0').length,2);
});
test('independent copies remap colliding assets, books, packs, null references and numeric IDs',()=>{
  const {local,incoming,state}=fixture(),before=JSON.stringify(local),source=JSON.stringify(incoming);
  const plan=R.review(local,incoming,state,'characters',0);
  const selected=choices(plan);
  const {candidate,work,importSnapshots,previous}=R.materialize(local,plan,selected,uid());
  assert.equal(previous,null);
  assert.equal(work.backupCopyOf,0);assert.notEqual(work.id,0);
  assert.equal(work.name,'Keeper');assert.equal(work.extra.native,true);assert.equal(work.source.author,'Fixture author');
  assert.ok(!('creationSource' in work)&&!('creationRecordKeys' in work)&&!('creationPeerKeys' in work)&&!('folderTextHash' in work));
  assert.equal(candidate.assets.find(a=>a.id===0).dataUrl,'current');
  assert.equal(candidate.assets.find(a=>a.id===work.avatarAssetId).dataUrl,'old');
  assert.deepEqual(Array.from(work.expressionAssetIds),['shared']);
  const linked=candidate.worldBooks.find(b=>b.id===work.embeddedBookId);
  assert.equal(linked.name,'Old atlas');assert.notEqual(linked.id,0);assert.equal(work.source.embeddedBookId,linked.id);
  assert.equal(candidate.assets.find(a=>a.id===linked.coverAssetId).name,'Old cover');
  assert.equal(candidate.stickerPacks.find(p=>p.id===work.stickerPackId).name,'Old pack');
  assert.equal(candidate.characters[0],local.characters[0]);assert.equal(candidate.chats,local.chats);assert.equal(candidate.settings,local.settings);
  assert.equal(importSnapshots.length,0);assert.equal(candidate.worldBooks.length,2);
  assert.equal(candidate.assets.some(a=>a.name==='Unused media' || a.name==='Former portrait'),false);
  assert.equal(JSON.stringify(local),before);assert.equal(JSON.stringify(incoming),source);
});
test('selecting a snapshot includes only its chosen historical dependencies under the restored ID',()=>{
  const {local,incoming,state}=fixture();
  const plan=R.review(local,incoming,state,'characters',0);
  assert.equal(plan.versions.length,1);
  const selected=choices(plan,[0],[key('worldBooks',0),key('assets',0),key('assets','old-cover')]);
  const {candidate,work,importSnapshots:[rev]}=R.materialize(local,plan,selected,uid());
  assert.equal(work.avatarAssetId,null);assert.equal(work.embeddedBookId,null);assert.ok(!('embeddedBookId' in work.source));
  assert.equal(rev.id,work.id);assert.equal(rev.value.id,work.id);assert.equal(rev.entity,JSON.stringify(['characters',work.id]));
  assert.equal(rev.value.name,'First edition');assert.equal(rev.time,1);assert.equal(rev.label,'Earlier');
  assert.ok(!('creationRecordKeys' in rev.value));assert.equal(rev.value.source.embeddedBookId,undefined);
  const referenced=candidate.worldBooks.find(row=>row.id===rev.value.embeddedBookId);
  assert.equal(referenced.name,'Lost tides');assert.equal(referenced.coverAssetId,null);
  assert.equal(candidate.assets.find(a=>a.id===rev.value.avatarAssetId).name,'Former portrait');
  assert.ok(!candidate.assets.some(a=>['Old portrait','Old cover','Past cover'].includes(a.name)));
});
test('replacing preserves local work identity and rejects a stale review while keeping unrelated edits',()=>{
  const {local,incoming,state}=fixture(),plan=R.review(local,incoming,state,'characters',0);
  const selected=choices(plan,[0],[],'replace');
  const independent=structuredClone(local);independent.chats[0].name='Later chat edit';
  const result=R.materialize(independent,plan,selected,uid());
  assert.equal(result.work.id,0);assert.equal(result.work.creationSource,'local source');
  assert.deepEqual(Array.from(result.work.creationRecordKeys),['local receipt']);assert.equal(result.work.backupCopyOf,undefined);
  assert.deepEqual(Array.from(result.work.creationPeerKeys),['local companion']);
  assert.equal(result.importSnapshots[0].value.creationSource,'local source');assert.equal(result.candidate.chats[0].name,'Later chat edit');
  assert.equal(result.previous.description,'Current manuscript');
  local.characters[0].description='Later card edit';
  assert.throws(()=>R.materialize(local,plan,selected,uid()),/资料库已变化/);
  local.characters[0].id='0';
  const mismatched=R.review(local,incoming,state,'characters',0);
  assert.equal(mismatched.blocked,'restore.differentIds');
  assert.throws(()=>R.materialize(local,mismatched,selected,uid()),/资料库已变化/);
});
test('only safe world-book replacements are offered, including links added after the review',()=>{
  const {local,incoming}=fixture();
  const plan=R.review(local,incoming,null,'worldBooks',0);
  assert.equal(plan.blocked,'');
  local.quickReplySets.push({workSource:{bookId:0,entryIds:['other']}});
  assert.equal(R.review(local,incoming,null,'worldBooks',0).blocked,'restore.linkedEntries');
  assert.throws(()=>R.materialize(local,plan,choices(plan,[],[],'replace'),uid()),/资料库已变化/);
  local.quickReplySets[0].workSource.entryIds=[0];
  assert.equal(R.review(local,incoming,null,'worldBooks',0).blocked,'');
  incoming.worldBooks[0].entries[0].stUid=99;
  assert.equal(R.review(local,incoming,null,'worldBooks',0).blocked,'restore.linkedEntries');
  local.quickReplySets=[];local.graph.exportBookId=0;
  assert.equal(R.review(local,incoming,null,'worldBooks',0).blocked,'restore.managedBook');
  incoming.worldBooks[0].graphSource={kind:'relationship-graph',bookId:0};
  incoming.worldBooks[0].entries[0].graphSource={edgeId:0};
  const result=R.materialize(local,plan,choices(plan),uid());
  assert.equal(result.work.graphSource,undefined);assert.equal(result.work.entries[0].graphSource,undefined);
  assert.equal(result.candidate.graph,local.graph);
});
test('unchecked replacement attachments preserve the local links while imported snapshots remain independent',()=>{
  const {local,incoming,state}=fixture(),live=local.characters[0];
  Object.assign(live,{avatarAssetId:0,stickerPackId:0,source:{embeddedBookId:0},expressionAssetIds:[0,'shared']});
  const plan=R.review(local,incoming,state,'characters',0);
  const options={mode:'replace',snapshots:new Set([0]),dependencies:new Set()};
  const kept=R.materialize(local,plan,options,uid());
  assert.equal(kept.work.avatarAssetId,0);assert.equal(kept.work.stickerPackId,0);
  assert.ok(!Object.hasOwn(kept.work,'embeddedBookId'));assert.equal(kept.work.source.embeddedBookId,0);
  assert.equal(kept.work.source.author,'Fixture author');assert.deepEqual(Array.from(kept.work.expressionAssetIds),[0,'shared']);
  const old=kept.importSnapshots[0].value;
  assert.equal(old.avatarAssetId,null);assert.equal(old.stickerPackId,null);assert.equal(old.embeddedBookId,null);
  assert.ok(!Object.hasOwn(old.source,'embeddedBookId'));assert.equal(old.expressionAssetIds.length,0);
  live.embeddedBookId='';incoming.characters[0].expressionAssetIds.push('past');
  const partial=R.materialize(local,R.review(local,incoming,state,'characters',0),{
    ...options,dependencies:new Set([key('assets','shared'),key('assets','past')]),
  },uid());
  assert.equal(partial.work.embeddedBookId,'');assert.equal(partial.work.source.embeddedBookId,0);
  assert.deepEqual(Array.from(partial.work.expressionAssetIds).slice(0,2),[0,'shared']);
  assert.equal(partial.work.expressionAssetIds.length,3);
  assert.equal(partial.candidate.assets.find(a=>a.id===partial.work.expressionAssetIds[2]).name,'Former portrait');
  const oldBook=R.review(local,incoming,null,'worldBooks',0);
  const restored=R.materialize(local,oldBook,{...options,snapshots:new Set()},uid());
  assert.equal(restored.work.coverAssetId,0);
});
test('a repeated replacement reuses its unchanged linked works and media without reclaiming a later edit',()=>{
  const {local,incoming,state}=fixture(),allocate=uid();
  function restore(library){
    const p=R.review(library,incoming,state,'characters',0);
    return R.materialize(library,p,choices(p,[0],[],'replace'),allocate);
  }
  const first=restore(local),again=restore(first.candidate);
  assert.equal(again.changed,false);
  assert.equal(again.candidate.worldBooks.length,first.candidate.worldBooks.length);
  assert.equal(again.candidate.assets.length,first.candidate.assets.length);
  assert.deepEqual(plain(again.importSnapshots),plain(first.importSnapshots));
  const localBook=again.candidate.worldBooks.find(b=>b.id===again.work.embeddedBookId);
  localBook.description='Revised after restore';
  const revised=restore(again.candidate);
  assert.equal(revised.changed,true);assert.notEqual(revised.work.embeddedBookId,localBook.id);
  assert.equal(revised.candidate.worldBooks.find(b=>b.id===localBook.id).description,'Revised after restore');
});
test('A14 legacy card rollback normalizes the editable copy without rewriting the snapshot or its extensions',()=>{
  const {local}=fixture(),saved={id:0,name:'First edition',description:'Original text',vendor:{unknown:[false,0]}};
  const before=structuredClone(saved);
  const next=R.restoreSnapshot(local,'characters',saved,local.characters[0]);
  assert.deepEqual(plain(next),{...before,tags:[],alternate_greetings:[],expressionAssetIds:[]});
  next.tags.push('Edited');next.vendor.unknown.push('Edited');
  assert.deepEqual(saved,before);
  assert.throws(()=>R.restoreSnapshot(local,'characters',{...saved,tags:[false]},local.characters[0]),/tags/);
});
test('local snapshot rollback reviews each missing link and applies only the confirmed choices',()=>{
  const {local}=fixture(), current=local.characters[0];
  Object.assign(current,{avatarAssetId:0,expressionAssetIds:['shared','0','absent'],source:{embeddedBookId:'0'},stickerPackId:0});
  const saved={...current,avatarAssetId:'lost',expressionAssetIds:['lost','shared','lost'],stickerPackId:'lost',
    embeddedBookId:'missing book',source:{embeddedBookId:'former source',author:'Original credit'}};
  const before=JSON.stringify([local,saved]);
  const {missing}=R.snapshotReview(local,'characters',saved,current);
  const options=new Map(missing.map(link=>[link.field,link]));
  assert.deepEqual(plain(options.get('embeddedBookId').currentIds),[0]);
  assert.deepEqual(plain(options.get('expressionAssetIds').currentIds),['shared',0]);
  assert.equal(missing.length,5);
  const decisions=new Map(missing.map(link=>[link.key,{mode:'unlink'}]));
  for(const field of ['expressionAssetIds','embeddedBookId']) {
    const link=options.get(field);decisions.set(link.key,{mode:'keep',ids:link.currentIds});
  }
  decisions.set(options.get('avatarAssetId').key,{mode:'replace',id:'0'});
  assert.throws(()=>R.restoreSnapshot(local,'characters',saved,current),/history.reviewLinks/);
  const next=R.restoreSnapshot(local,'characters',saved,current,decisions);
  assert.equal(next.avatarAssetId,0);assert.equal(next.embeddedBookId,0);
  assert.deepEqual(plain(next.expressionAssetIds),['shared',0]);assert.equal(next.stickerPackId,null);
  assert.deepEqual(next.source,{author:'Original credit'});
  assert.equal(JSON.stringify([local,saved]),before);
  const missingTarget=structuredClone(local);missingTarget.assets=missingTarget.assets.filter(r=>r.id!==0);
  assert.throws(()=>R.restoreSnapshot(missingTarget,'characters',saved,current,decisions),/history.reviewLinks/);
  local.worldBooks.push(book('missing book','Restored elsewhere'));
  assert.throws(()=>R.restoreSnapshot(local,'characters',saved,current,decisions),/history.reviewLinks/);
});
test('unlinking the effective legacy book leaves the original attribution and no fallback to the missing ID',()=>{
  const {local}=fixture(),current=local.characters[0],saved={...current,source:{embeddedBookId:'missing book',credit:'studio'}};
  const {missing}=R.snapshotReview(local,'characters',saved,current);
  assert.equal(missing.length,1);
  const next=R.restoreSnapshot(local,'characters',saved,current,new Map([[missing[0].key,{mode:'unlink'}]]));
  assert.equal(next.embeddedBookId,'');assert.deepEqual(next.source,{credit:'studio'});
});
test('local world-book rollback resolves missing covers and packs and preserves live quick-reply entry links',()=>{
  const {local}=fixture(),current=local.worldBooks[0];
  const saved={...current,coverAssetId:'former-cover',stickerPackId:'former-pack'};
  const {missing}=R.snapshotReview(local,'worldBooks',saved,current);
  assert.deepEqual(Array.from(missing,link=>link.field),['coverAssetId','stickerPackId']);
  const options=new Map(missing.map(link=>[link.key,{mode:'replace',id:'0'}]));
  const next=R.restoreSnapshot(local,'worldBooks',saved,current,options);
  assert.equal(next.coverAssetId,0);assert.equal(next.stickerPackId,0);
  local.quickReplySets.push({workSource:{bookId:'0',entryIds:['0']}});
  assert.throws(()=>R.restoreSnapshot(local,'worldBooks',{...saved,entries:[]},current,options),/history.linkedEntries/);
  assert.throws(()=>R.restoreSnapshot(local,'worldBooks',{...saved,entries:[{...saved.entries[0],stUid:11}]},current,options),/history.linkedEntries/);
});
test('entry changes identify only affected saved sets and active choices, including zero IDs',()=>{
  const current={id:0,entries:[{id:0,stUid:3},{id:'active',stUid:4},{id:2,stUid:5}]};
  const set={id:0,name:'Dock replies',workSource:{bookId:'0',entryIds:['0',0,'broken',2]}};
  const lib={quickReplySets:[set,{id:1,workSource:{bookId:1,entryIds:[0]}}]};
  const selection={bookId:0,entryIds:['active'],scope:'selected'};
  const proposed=[{id:'active',stUid:9},{id:2,stUid:5,content:'Edited text'}];
  const before=JSON.stringify([lib,current,proposed,selection]);
  assert.deepEqual(plain(R.entryReferenceChanges(lib,current,proposed,selection)),[
    {set,entryIds:[0]},{set:null,entryIds:['active']},
  ]);
  assert.equal(R.entryReferenceChanges(lib,current,proposed,{...selection,scope:'relevant'}).length,1);
  assert.equal(R.entryReferenceChanges(lib,current,current.entries,selection).length,0);
  assert.equal(JSON.stringify([lib,current,proposed,selection]),before);
});

const dialogueCase=(id,bookId,dialogue)=>({id,bookId,name:'Morning watch',dialogue,budget:320,scanDepth:2,recursion:false,
  expectations:[{id:0,name:'Harbor',active:true},{id:'missing',name:'Former pier',active:false}]});
test('only selected dialogue cases follow a book copy, including its numeric and former entry IDs',()=>{
  const {local,incoming}=fixture();
  incoming.dialogueTests=[dialogueCase(0,0,'Incoming crossing'),dialogueCase('omit',0,'Omitted'),dialogueCase(4,'historic','Other book')];
  local.dialogueTests=[dialogueCase('0',0,'Local crossing')];
  const before=JSON.stringify([local,incoming]),plan=R.review(local,incoming,null,'worldBooks','0');
  const offers=Array.from(R.dependencies(plan,new Set())).filter(row=>row.bucket==='dialogueTests');
  assert.deepEqual(offers.map(row=>[row.id,row.book.id]),[[0,0],['omit',0]]);
  const restored=R.materialize(local,plan,choices(plan,[],[key('dialogueTests','omit')]),uid());
  assert.equal(restored.addedCases,1);assert.equal(restored.candidate.dialogueTests[0],local.dialogueTests[0]);
  const saved=restored.candidate.dialogueTests[1];
  assert.equal(saved.bookId,restored.work.id);assert.notEqual(String(saved.id),'0');assert.equal(saved.backupCopyOf,0);
  assert.deepEqual(plain(saved.expectations),plain(incoming.dialogueTests[0].expectations));
  assert.equal(JSON.stringify([local,incoming]),before);
  assert.equal(S.verify(restored.candidate).dialogueTests.length,2);
});
test('replacing a manuscript keeps local tests, recognizes repeated imports and can restore only missing cases',()=>{
  const {local,incoming}=fixture(),allocate=uid();
  incoming.dialogueTests=[dialogueCase(0,0,'Incoming'),dialogueCase('next',0,'Incoming')];
  local.dialogueTests=[dialogueCase(0,0,'Current')];
  function restore(library,omit=[]){
    const plan=R.review(library,incoming,null,'worldBooks',0);
    return R.materialize(library,plan,choices(plan,[],omit,'replace'),allocate);
  }
  const first=restore(local,[key('dialogueTests','next')]);
  const next=restore(first.candidate);
  assert.equal(next.changed,false);assert.equal(next.addedCases,1);
  assert.deepEqual(plain(next.candidate.dialogueTests.map(row=>[row.bookId,row.dialogue])),[[0,'Current'],[0,'Incoming'],[0,'Incoming']]);
  assert.equal(next.candidate.dialogueTests[2].id,'next');
  const again=restore(next.candidate);
  assert.equal(again.addedCases,0);assert.equal(again.candidate.dialogueTests,next.candidate.dialogueTests);
  const edited=structuredClone(again.candidate);
  edited.dialogueTests[1].dialogue='Local edit after restoring';
  const fork=restore(edited);
  assert.equal(fork.addedCases,1);assert.equal(fork.candidate.dialogueTests[1].dialogue,'Local edit after restoring');
  assert.equal(restore(fork.candidate).addedCases,0);
  assert.equal(S.verify(fork.candidate).dialogueTests.length,4);
});
test('a companion book and a selected snapshot offer only their own dialogue cases',()=>{
  const {local,incoming,state}=fixture(),plan=R.review(local,incoming,state,'characters',0);
  incoming.dialogueTests=[dialogueCase(0,0,'Current companion case'),dialogueCase(1,'historic','Historic companion case')];
  assert.deepEqual(Array.from(R.dependencies(plan,new Set())).filter(row=>row.bucket==='dialogueTests').map(row=>row.id),[0]);
  const selected=choices(plan,[0],[key('worldBooks',0)]);
  const result=R.materialize(local,plan,selected,uid());
  assert.equal(result.addedCases,1);
  assert.equal(result.candidate.dialogueTests[0].bookId,result.importSnapshots[0].value.embeddedBookId);
  assert.equal(result.candidate.dialogueTests[0].dialogue,'Historic companion case');
});

test('copied cards and their selected historical books remap only the complete matching sticker owner',()=>{
  const {local,incoming,state}=fixture();
  const other={characterId:'reader',stickerPackId:'0',bookId:'0'};
  const source={characterId:'0',stickerPackId:'0',bookId:'0',vendor:{untouched:true}};
  incoming.worldBooks[0].entries[0].workSource=source;
  incoming.worldBooks[0].entries.push({id:'peer',workSource:other,content:'Other reader'},
    {id:'wrong',workSource:{...source,bookId:'unrelated'}},{id:'manual',content:'Own draft'});
  incoming.worldBooks[1].entries[0].workSource={...source,bookId:'historic'};
  const before=plain(incoming),plan=R.review(local,incoming,state,'characters','0');
  const result=R.materialize(local,plan,choices(plan,[0]),uid());
  for(const card of [result.work,result.importSnapshots[0].value]){
    const book=S.byId(result.candidate.worldBooks,card.embeddedBookId);
    assert.deepEqual(plain(book.entries[0].workSource),{...source,characterId:card.id,bookId:book.id,stickerPackId:card.stickerPackId});
    assert.equal(book.entries[0].id,0);
  }
  const linked=S.byId(result.candidate.worldBooks,result.work.embeddedBookId);
  assert.deepEqual(plain(linked.entries[1].workSource),other);
  assert.equal(linked.entries[2].workSource.bookId,'unrelated');
  assert.equal(linked.entries[3].workSource,undefined);
  const skipped=R.materialize(local,plan,choices(plan,[],[key('stickerPacks',0)]),uid());
  assert.equal(skipped.work.stickerPackId,null);
  assert.equal(skipped.candidate.stickerPacks.length,local.stickerPacks.length);
  const detached=S.byId(skipped.candidate.worldBooks,skipped.work.embeddedBookId);
  assert.ok(!S.sameId(detached.entries[0].workSource?.characterId,skipped.work.id));
  assert.deepEqual(plain(incoming),before);
});

test('standalone book copies and selected book snapshots retarget their own generated entries together',()=>{
  const {local,incoming}=fixture(),original=incoming.worldBooks[0];
  original.stickerPackId='0';
  original.entries[0].workSource={characterId:'0',bookId:'0',stickerPackId:'0',future:7};
  const earlier=structuredClone(original);earlier.entries[0].content='Old instruction';
  const state={versions:[{kind:'worldBooks',id:0,time:1,label:'Earlier',reason:'Snapshot',value:earlier}]};
  const plan=R.review(local,incoming,state,'worldBooks',0),result=R.materialize(local,plan,choices(plan,[0]),uid());
  assert.notEqual(String(result.work.stickerPackId),'0');
  for(const book of [result.work,result.importSnapshots[0].value]){
    assert.deepEqual(plain(book.entries[0].workSource),{
      characterId:'0',bookId:result.work.id,stickerPackId:result.work.stickerPackId,future:7});
  }
  assert.equal(result.importSnapshots[0].value.entries[0].content,'Old instruction');
  assert.equal(earlier.entries[0].workSource.bookId,'0');
});

test('A05 one restored card and its selected history share only their own book, rule and private script',()=>{
  for(const [owner,alias] of [[0,'0'],['0',0]]){
    const local=S.verify({regexScripts:[{id:alias,scriptName:'Do not claim',findRegex:'local'}]});
    const incoming=S.verify({characters:[{id:owner,name:'Reader',embeddedBookId:alias,
      statusBar:{version:1,scriptId:alias,bookId:alias,worldEntryId:alias,writeWorldEntry:true,worldEntrySnapshot:{content:'Rule'}},
      stMetadata:{extensions:{regex_scripts:[{id:owner,scriptName:'Status',vendor:[false]},{id:'other'}]}}}],
      worldBooks:[{id:owner,name:'Atlas',entries:[
        {id:owner,content:'Rule',workSource:{statusBar:true,bookId:alias,characterId:alias}},
        {id:1,content:'Other',workSource:{statusBar:true,bookId:alias,characterId:'peer'}}]}]});
    const earlier={...structuredClone(incoming.characters[0]),name:'Earlier'};
    const state={versions:[{kind:'characters',id:owner,time:1,label:'V1',reason:'Snapshot',value:earlier}]};
    const original=plain({incoming,state,local});
    const plan=R.review(local,incoming,state,'characters',alias);
    for(const include of [true,false]){
      const selected=choices(plan,[0],include?[]:[key('worldBooks',owner)]);
      const {candidate,work,importSnapshots:[version]}=R.materialize(local,plan,selected,uid());
      const restored=R.restoreSnapshot(candidate,'characters',version.value,work);
      for(const card of [work,version.value,restored]){
        const bar=card.statusBar;
        assert.equal(bar.scriptId,work.statusBar.scriptId);
        assert.ok(bar.scriptId && !S.sameId(bar.scriptId,owner));
        assert.equal(S.byId(candidate.regexScripts,bar.scriptId),null);
        assert.deepEqual(plain(card.stMetadata.extensions.regex_scripts),[{id:bar.scriptId,scriptName:'Status',vendor:[false]},{id:'other'}]);
        if(include){
          const target=S.byId(candidate.worldBooks,card.embeddedBookId);
          assert.equal(bar.bookId,target.id);assert.equal(bar.worldEntryId,owner);
          assert.deepEqual(plain(target.entries[0].workSource),{statusBar:true,characterId:card.id,bookId:target.id});
          assert.equal(target.entries[1].enabled,false);assert.equal(target.entries[1].workSource,undefined);
        }else{
          assert.equal(bar.writeWorldEntry,false);
          for(const field of ['worldEntryId','worldEntrySnapshot','bookId'])assert.equal(Object.hasOwn(bar,field),false);
        }
      }
    }
    assert.deepEqual(plain({incoming,state,local}),original);
  }
});

test('A05 full-library copy remaps the three snapshot namespaces before either history is restored',()=>{
  for(const [oldId,incomingId] of [[0,'0'],['0',0]]){
    const make=(id,name)=>S.verify({characters:[{id,name,embeddedBookId:id,
      statusBar:{version:1,bookId:id,worldEntryId:id,writeWorldEntry:true,scriptId:id},
      stMetadata:{extensions:{regex_scripts:[{id,scriptName:name}]}}}],
      worldBooks:[{id,name,entries:[{id,content:name,workSource:{statusBar:true,bookId:id,characterId:id}}]}],
      regexScripts:[{id,scriptName:name,findRegex:name}]});
    const local=make(oldId,'Local'),incoming=make(incomingId,'Imported');
    const state={versions:[],drafts:[],records:[],limits:[]},data=structuredClone(state);
    for(const kind of ['characters','worldBooks'])data.versions.push({kind,id:incomingId,time:5,reason:'Backup',label:'V1',
      value:{...structuredClone(incoming[kind][0]),name:'V1'}});
    const original=plain(data);
    const maps=new Map(),context=vm.createContext({structuredClone,Date});
    for(const name of ['store','entry-impact','backup-review','work-backup'])
      vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),context);
    const preview=context.TABackupReview.plan(local,incoming);
    const result=context.TABackupReview.apply(preview,new Map(preview.conflicts.map(item=>[item.key,'copy'])),preview.current,maps);
    const isolate=context.TAWorkBackup.isolateStatusCopies(result,preview.current,maps);
    const merged=context.TAWorkBackup.merge(state,data,result,maps,isolate).state;
    for(const row of merged.versions){
      const active=S.byId(result[row.kind],row.id);
      assert.equal(active.name,'Imported');
      const restored=R.restoreSnapshot(result,row.kind,row.value,active);
      assert.equal(restored.name,'V1');
      if(row.kind==='characters'){
        assert.deepEqual(plain(restored.statusBar),plain(active.statusBar));
        assert.equal(restored.stMetadata.extensions.regex_scripts[0].id,active.statusBar.scriptId);
        assert.equal(S.byId(result.regexScripts,restored.statusBar.scriptId).scriptName,'Imported');
      }else{
        assert.deepEqual(plain(restored.entries[0].workSource),plain(active.entries[0].workSource));
        assert.equal(S.byId(result.characters,restored.entries[0].workSource.characterId).name,'Imported');
      }
    }
    assert.equal(merged.versions.length,2);
    const partial=new Map(),onlyCard=context.TABackupReview.apply(preview,
      new Map(preview.conflicts.filter(c=>c.owner?.collection==='characters').map(c=>[c.key,'copy'])),preview.current,partial);
    const detach=context.TAWorkBackup.isolateStatusCopies(onlyCard,preview.current,partial);
    const imported=context.TAWorkBackup.merge(state,data,onlyCard,partial,detach).state;
    const history=imported.versions.find(row=>row.kind==='characters').value;
    const duplicate=S.byId(onlyCard.characters,history.id);
    for(const card of [duplicate,history]){
      assert.equal(card.statusBar.scriptId,duplicate.statusBar.scriptId);
      assert.ok(!S.sameId(card.statusBar.scriptId,oldId));
      assert.equal(card.statusBar.scriptId,card.stMetadata.extensions.regex_scripts[0].id);
      assert.equal(card.statusBar.writeWorldEntry,false);assert.equal(card.statusBar.worldEntryId,undefined);
    }
    assert.deepEqual(plain(data),original);
  }
});
