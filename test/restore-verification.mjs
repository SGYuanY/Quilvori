import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone,Date});
for(const file of ['store','journal','entry-impact','work-backup','restore-verification','work-restore']){
  vm.runInContext(readFileSync(new URL('../js/'+file+'.js',import.meta.url),'utf8'),env);
}
const {TAStore:store,TARecoveryVerification:verify,TAWorkRestore:one}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture(){
  return store.verify({
    characters:[{id:0,name:'Keeper',avatarAssetId:0,embeddedBookId:'0'},{id:7,name:'Keeper',avatarAssetId:7,embeddedBookId:0}],
    worldBooks:[{id:0,name:'Harbor',entries:[{id:0,stUid:0,comment:'Ferry',keys:['pier'],content:'Private tide schedule.'}]}],
    assets:[{id:0,name:'Red',dataUrl:'data:private,portrait-only'},{id:7,name:'Blue',dataUrl:'data:private,blue'}],
    dialogueTests:[{id:0,bookId:0,name:'Same title',dialogue:'Wait at the pier.',budget:512,recursion:false,scanDepth:2,expectations:[{id:'0',name:'Ferry',active:true}]}],
    settings:{backupNote:'Private device note'},
  });
}
const obj=(x)=>structuredClone(x);
test('group members, graph endpoints and journal items report exact readback owners and IDs',()=>{
  const source=store.verify({characters:[{id:0,name:'Keeper'}],groups:[{id:0,name:'Crew',members:[{characterId:'0'}]}],
    chats:[{id:0,name:'Log',messages:[]},{id:'07',name:'Other log',messages:[]}],
    graph:{nodes:[{id:0,label:'Alone'},{id:'00',label:'Peer',characterId:'0'}],edges:[{id:0,label:'Ferry',from:'0',to:'00'}]},
    timeline:{notes:[{id:0,title:'Independent'},{id:'00',title:'From log',chatId:'0'}],beats:[{id:0,title:'Crossing',chatId:0}]}});
  assert.deepEqual(plain(verify.compare(source,source).attention),[]);
  const disk=obj(source);
  disk.groups[0].members.push({characterId:'00'});disk.graph.nodes[1].characterId='gone';disk.graph.edges[0].to='missing-node';
  disk.timeline.notes[1].chatId='07';disk.timeline.beats[0].chatId='gone-chat';
  const seen=report=>plain(report.attention.map(({reason,target,field,relatedId})=>[reason,target.kind,target.name,field,relatedId]));
  assert.deepEqual(seen(verify.compare(source,disk)),[
    ['memberCharacter','groups','Crew','members[1].characterId','00'],['nodeCharacter','graph.nodes','Peer','characterId','gone'],
    ['edgeNode','graph.edges','Ferry','to','missing-node'],['journalChat','timeline.beats','Crossing','chatId','gone-chat']
  ]);
  assert.deepEqual(seen(verify.compare(source,disk,{scope:[{kind:'characters',id:0}]})),[]);
  assert.deepEqual(seen(verify.compare(source,disk,{scope:[{kind:'groups',id:'0'}]})),[['memberCharacter','groups','Crew','members[1].characterId','00']]);
  // A numeric link belongs to its original numeric chat. This mirrors the journal's own Open source button.
  disk.chats[0].id='0';disk.timeline.beats[0].chatId=0;
  assert.ok(verify.compare(source,disk).attention.some(f=>f.reason==='journalChat' && f.relatedId===0));
});
test('image checks decode only referenced images in scope, once per asset and one at a time',async()=>{
  const lib=store.verify({characters:[{id:0,name:'First',avatarAssetId:'0',expressionAssetIds:['00']},{id:'00',name:'Second',avatarAssetId:0}],
    worldBooks:[{id:0,name:'Atlas',coverAssetId:'00',entries:[]}],themes:[{id:'night',backgroundAssetId:'duplicate',vars:{}}],
    assets:[{id:0,dataUrl:'bad'},{id:'00',dataUrl:'good'},{id:1,dataUrl:'unused'},{id:'duplicate',dataUrl:'bad'}]});
  let busy=false;const called=[];
  env.TAPortraitImage={readable:async data=>{
    assert.equal(busy,false);busy=true;called.push(data);await Promise.resolve();busy=false;return data==='good';
  }};
  const warnings=async scope=>(await verify.readback(lib,lib,{scope})).attention;
  const full=await warnings();
  assert.deepEqual(called,['bad','good']);assert.deepEqual(plain(full.map(f=>[f.target.id,f.field,f.relatedId,f.reason])),
    [[0,'avatarAssetId',0,'imageUnreadable'],['00','avatarAssetId',0,'imageUnreadable'],['night','backgroundAssetId','duplicate','imageUnreadable']]);
  called.length=0;assert.deepEqual(plain(await warnings([{kind:'worldBooks',id:0}])),[]);
  assert.deepEqual(called,['good']);
  called.length=0;lib.assets[0].dataUrl='';
  assert.deepEqual(plain((await warnings([{kind:'assets',id:0}])).map(f=>f.reason)),['imageEmpty','imageEmpty']);
  assert.deepEqual(called,[]);
});
test('D12 embedded stickers are verified serially in scope with one decode per payload and exact owners',async()=>{
  const good='data:image/png;base64,QUJD',bad='data:image/png;base64,AAAA';
  const lib=store.verify({characters:[{id:0,name:'Card',stickerPackId:'0'}],
    worldBooks:[{id:'00',name:'Book',entries:[],stickerPackId:0}],
    stickerPacks:[{id:0,name:'Private pack',stickers:[{name:'happy.png',dataUrl:good},{name:'void.png',dataUrl:''},
      {name:'joy.png',dataUrl:bad},{name:'copy.png',dataUrl:bad},{name:'also.png',dataUrl:good}]},
      {id:'00',name:'Elsewhere',stickers:[{name:'unrelated.png',dataUrl:'elsewhere'}]}]});
  const original=obj(lib),called=[];
  let active=0;
  env.TAPortraitImage={readable:async data=>{
    assert.equal(++active,1);called.push(data);await Promise.resolve();active--;return data===good;
  }};
  for(const scope of [[{kind:'characters',id:'0'}],[{kind:'worldBooks',id:'00'}],[{kind:'stickerPacks',id:0}],
    [{kind:'characters',id:0},{kind:'worldBooks',id:'00'},{kind:'stickerPacks',id:'0'}]]){
    called.length=0;
    const report=await verify.readback(lib,lib,{scope});
    assert.deepEqual(called,[good,bad]);assert.equal(report.links.images,5);
    assert.deepEqual(plain(report.differences),[]);
    assert.deepEqual(plain(report.attention),[
      ['imageEmpty',1,'void.png'],['imageUnreadable',2,'joy.png'],['imageUnreadable',3,'copy.png'],
    ].map(([reason,i,fileName])=>({reason,target:{kind:'stickerPacks',id:0,name:'Private pack'},field:'stickers['+i+']',fileName})));
    assert.doesNotMatch(JSON.stringify(report),/data:image|unrelated/);
  }
  called.length=0;
  const full=await verify.readback(lib,lib);
  assert.deepEqual(called,[good,bad,'elsewhere']);assert.equal(full.links.images,6);assert.equal(full.attention.length,4);
  assert.deepEqual(plain(lib),plain(original),'failed decoding must not remove any record');
  const clean=obj(lib);clean.stickerPacks[0].stickers.splice(1,3);
  clean.assets=[{id:0,name:'Portrait',dataUrl:good}];clean.characters[0].avatarAssetId='0';
  called.length=0;
  const scoped=await verify.readback(clean,clean,{scope:[{kind:'characters',id:0}]});
  assert.equal(scoped.links.images,3);assert.deepEqual(plain(scoped.attention),[]);assert.deepEqual(called,[good]);
});

test('D12 startup navigation retains sticker field coordinates but no private names or bytes',async()=>{
  const library=store.verify({stickerPacks:[{id:0,name:'SECRET-PACK',stickers:[{name:'SECRET-IMAGE.png',dataUrl:'SECRET-BYTES'}]}]});
  const db={database:()=>true,clearEpoch:()=>2,revision:()=>3,assertCurrent:async()=>3,replacementGuard:async()=>({token:'fixture'}),
    readCommittedLibrary:async()=>({library,revision:3,token:'fixture',boundWorks:[]})};
  const history={state:{},replaceState(state){this.state=state;}};
  Object.assign(env,{history,AbortController,TALibraryDB:db,TAUI:{state:{lib:library,save:'saved'}},
    document:{getElementById:()=>null},TAPortraitImage:{readable:async()=>false}});
  const panel=env.TARestoreVerificationPanel;
  await panel.verify(library,{mode:'startup'});
  assert.equal(panel.stageStartup(),true);
  const raw=history.state.quilvoriRestoreCheck;
  assert.doesNotMatch(raw,/SECRET-|fileName/);
  assert.deepEqual(JSON.parse(raw).result.attention,[{reason:'imageUnreadable',target:{kind:'stickerPacks',id:0},field:'stickers[0]'}]);
});

test('Quick Reply findings come from the stored owner, respect the restore scope and distinguish 0 from 00',()=>{
  const library=fixture();library.worldBooks.push({id:'00',name:'Harbor',entries:[{id:'00',comment:'Other entry'}]});
  const set=(id,characterId,bookId,entryIds)=>({id,name:'Signals',replies:[],workSource:{characterId,bookId,entryIds}});
  library.quickReplySets=[set(0,'0',0,[0]),set('00',0,'00',['00']),set(7,'','lost-book',[]),set(8,'','','')];
  const disk=obj(library);
  disk.worldBooks[0].name='Read from storage';
  disk.quickReplySets[0].workSource={characterId:'00',bookId:'0',bookName:'Old citation',entryIds:['00','00',0,'0',1,'1']};
  disk.quickReplySets[2].workSource={bookId:'lost-book',bookName:'Former guide',entryIds:[0]};
  disk.quickReplySets[1].workSource.entryIds=['00',0,'0'];disk.quickReplySets[3].workSource.entryIds=[0,'0'];
  const summary=report=>plain(report.attention.map(f=>[f.target.id,f.reason,f.relatedId]));
  const full=verify.compare(library,disk);
  assert.deepEqual(summary(full),[[0,'replyCard','00'],[0,'replyEntry','00'],[0,'replyEntry',1],['00','replyEntry',0],
    [7,'replyBook','lost-book'],[7,'replyEntry',0],[8,'replyEntry',0]]);
  assert.deepEqual(plain(full.attention.filter(row=>row.reason==='replyEntry').map(row=>row.sourceBook)),[
    {id:0,name:'Read from storage'},{id:0,name:'Read from storage'},{id:'00',name:'Harbor'},{id:'lost-book',name:'Former guide'},null]);
  delete disk.quickReplySets[2].workSource.bookName;
  assert.deepEqual(plain(verify.compare(library,disk,{scope:[{kind:'quickReplySets',id:7}]}).attention[1].sourceBook),{id:'lost-book',name:''});
  assert.deepEqual(summary(verify.compare(library,disk,{scope:[{kind:'worldBooks',id:'0'}]})),[[0,'replyEntry','00'],[0,'replyEntry',1]]);
  assert.deepEqual(summary(verify.compare(library,disk,{scope:[{kind:'quickReplySets',id:'00'}]})),[['00','replyEntry',0]]);
  assert.deepEqual(summary(verify.compare(library,disk,{scope:[{kind:'assets',id:0}]})),[]);
  assert.ok(full.differences.some(item=>item.target.kind==='quickReplySets' && item.target.id===0));
});
test('verifies persisted content, shared attachments and numeric IDs separately from genuine reconnect hints',()=>{
  const expected=fixture(),saved=obj(expected);
  saved.meta.updatedAt='another save';
  saved.assets[0]=Object.fromEntries(Object.entries(saved.assets[0]).reverse());
  const hints=[{kind:'characters',id:0,name:'Keeper.png'},{kind:'worldBooks',id:'0',name:'Harbor.json'}];
  const report=verify.compare(expected,saved,{hints,diskHints:[hints[0]],boundWorks:[{kind:'worldBooks',id:0}]});
  assert.deepEqual(plain(report.differences),[]);assert.deepEqual(plain(report.attention),[]);
  assert.deepEqual(plain(report.links),{books:2,images:2,packs:0,cases:1,sharedBooks:1});
  assert.deepEqual(plain(report.caseBooks),[{id:0,name:'Harbor',count:1}]);
  assert.deepEqual(plain(report.relink),[{kind:'characters',id:0,name:'Keeper'}]);
  assert.equal(report.checked.characters,2);assert.equal(verify.compare(expected,saved).relink.length,0);
  assert.doesNotMatch(JSON.stringify(report),/portrait-only|Private tide|Private device|Wait at/);
  assert.equal(verify.compare(expected,saved,{hints:[hints[0]],diskHints:[]}).differences[0].reason,'missingHint');
  const prior=[{...hints[0],name:'Prior.png'}];
  assert.equal(verify.compare(expected,saved,{hints:[hints[0]],diskHints:prior}).differences[0].reason,'changedHint');
  assert.deepEqual(plain(verify.compare(expected,saved,{hints:[{...hints[0],mayKeepExisting:true}],diskHints:prior}).differences),[]);
});
test('same row counts cannot hide a changed portrait, manuscript, case assertion or library metadata',()=>{
  const expected=fixture(),saved=obj(expected);
  saved.characters.reverse();saved.worldBooks[0].entries[0].content='Different body';saved.assets[0].dataUrl+='x';
  saved.dialogueTests[0].expectations[0].active=false;saved.settings.backupNote='Changed note';
  const result=verify.compare(expected,saved);
  assert.deepEqual(plain(result.differences.map(d=>[d.reason,d.target.kind,d.field||''])),[
    ['order','characters',''],['changed','worldBooks','entries[0].content'],['changed','dialogueTests','expectations[0].active'],
    ['changed','assets','dataUrl'],['changed','library','settings.backupNote'],
  ]);
});
test('detached cases, missing expected entries and dangling references are separate from readback differences',()=>{
  const source=fixture();source.characters[1].avatarAssetId='lost-art';
  source.dialogueTests[0].expectations.push({id:55,name:'Former bell',active:false});
  source.dialogueTests.push({...source.dialogueTests[0],id:7,bookId:null,detachedBookId:'previous-book'});
  const result=verify.compare(source,obj(source));
  assert.equal(result.differences.length,0);
  assert.deepEqual(plain(result.attention.map(i=>[i.reason,i.target.kind,i.target.id,i.relatedId])),[
    ['reference','characters',7,'lost-art'],['expectation','dialogueTests',0,55],['detached','dialogueTests',7,'previous-book']
  ]);
});
test('work-state verification checks actual draft and reply text, policy and duplicate snapshot multiplicity by owner',()=>{
  const library=fixture(),book=library.worldBooks[0];
  const snapshot={kind:'worldBooks',id:0,time:100,reason:'Manual',label:'Before',value:book};
  const state={drafts:[{time:33,plan:{id:'draft',operations:[{value:{id:'preview',name:'Preview',description:'Draft text'}}]}}],
    versions:[snapshot,snapshot],limits:[{kind:'worldBooks',id:0,keep:3}],records:[{id:'model',label:'Response',output:'body'}]};
  const disk=obj(state);disk.drafts[0].plan.operations[0].value.description='another';disk.records[0].output='different';
  disk.limits[0].keep=2;disk.versions.pop();
  const result=verify.compare(library,library,{state,diskState:disk});assert.equal(result.differences.length,4);
  assert.deepEqual(plain(result.differences.map(d=>[d.reason,d.target.kind,d.target.id])),[
    ['changed','drafts','draft'],['changed','records','model'],['changed','worldBooks',0],['missingVersion','worldBooks',0]
  ]);
  assert.equal(result.checked.versions,2);
  assert.equal(verify.compare(library,library,{snapshots:[snapshot],diskSnapshots:[...state.versions,snapshot]}).differences.length,0);
});
test('checks sticker links on their actual card and book, including present and absent zero IDs',()=>{
  const library=fixture();library.characters[0].stickerPackId=0;library.worldBooks[0].stickerPackId='0';
  const check=()=>verify.compare(library,structuredClone(library));
  assert.deepEqual(plain(check().attention.map(i=>[i.target.kind,i.target.id,i.field,i.relatedId])),[
    ['characters',0,'stickerPackId',0],['worldBooks',0,'stickerPackId','0']]);
  library.stickerPacks=[{id:0,name:'Harbor greetings',stickers:[]}];
  assert.equal(check().attention.length,0);assert.equal(check().links.packs,2);
  library.worldBooks[0].stickerPackId='lost';
  const single=verify.compare(library,structuredClone(library),{scope:[{kind:'characters',id:0}]});
  assert.equal(single.links.packs,1);assert.equal(single.attention.length,0);
});
test('a retained or directly restored book lists all of its card readers without including unrelated books or problems',()=>{
  const library=fixture();
  delete library.characters[1].embeddedBookId;library.characters[1].source={embeddedBookId:0};library.characters[1].stickerPackId='existing defect';
  library.worldBooks.push({id:'other',name:'Cabin',entries:[]});
  for(const id of [10,11])library.characters.push({id,name:'Keeper',embeddedBookId:'other'});
  for(const scope of [[{kind:'characters',id:0}],[{kind:'worldBooks',id:0}],[{kind:'dialogueTests',id:0}]]){
    const report=verify.compare(library,structuredClone(library),{scope});
    assert.equal(report.links.sharedBooks,1);assert.deepEqual(plain(report.sharedReaders),[{bookId:0,id:0},{bookId:0,id:7}]);
    assert.deepEqual(plain(report.attention),[]);assert.deepEqual(plain(report.checked),{[scope[0].kind]:1});
  }
  const report=verify.compare(library,structuredClone(library));
  assert.equal(report.links.sharedBooks,2);assert.equal(report.sharedReaders.length,4);assert.equal(report.attention.length,1);
});
test('single-work verification scopes repeated case imports and all selected attachments to their final owners',()=>{
  const file=fixture(),live=fixture(),key=(kind,id)=>JSON.stringify([kind,String(id)]);let seq=0;
  live.characters[1].avatarAssetId='previously-missing';file.dialogueTests[0].dialogue='New edition';
  const options={mode:'replace',snapshots:new Set(),dependencies:new Set([key('dialogueTests',0)])};
  const build=lib=>one.materialize(lib,one.review(lib,file,null,'worldBooks',0),options,kind=>kind+(++seq));
  const first=build(live),again=build(first.candidate);
  assert.equal(first.addedCases,1);assert.equal(again.addedCases,0);
  assert.deepEqual(plain(first.scope),plain(again.scope));
  const scope=first.scope,caseId=scope.find(x=>x.kind==='dialogueTests').id;assert.notEqual(caseId,0);
  const disk=obj(again.candidate);
  const old=disk.dialogueTests.find(d=>d.id===0);old.dialogue='unrelated local case';
  const result=verify.compare(again.candidate,disk,{scope});
  assert.equal(result.differences.length,0);assert.equal(result.attention.length,0);assert.equal(result.checked.dialogueTests,1);
  disk.dialogueTests.find(d=>d.id===caseId).bookId=7;
  assert.equal(verify.compare(again.candidate,disk,{scope}).differences[0].target.id,caseId);
});

test('scoped shared readers reflect bindings read back from disk even when a sibling was outside the selection',()=>{
  const expected=fixture(),disk=obj(expected),scope=[{kind:'characters',id:0}];
  disk.characters[1].embeddedBookId='';
  disk.characters[1].source={embeddedBookId:0};
  const detached=verify.compare(expected,disk,{scope});
  assert.equal(detached.links.sharedBooks,0);assert.deepEqual(plain(detached.differences),[]);
  disk.characters.push({id:'new',name:'Keeper',source:{embeddedBookId:'0'}});
  const actual=verify.compare(expected,disk,{scope});
  assert.deepEqual(plain(actual.checked),{characters:1});
  assert.deepEqual(plain(actual.sharedReaders),[{bookId:0,id:0},{bookId:0,id:'new'}]);
});

test('A05 readback verifies card-to-entry, entry-to-card and private or global script links even when bytes match',()=>{
  const source=fixture(),card=source.characters[0],book=source.worldBooks[0];
  card.statusBar={version:1,bookId:'0',worldEntryId:'0',writeWorldEntry:true,scriptId:'0'};
  card.stMetadata={extensions:{regex_scripts:[{id:0}]}};
  book.entries[0].workSource={statusBar:true,bookId:'0',characterId:'0'};
  const issues=()=>plain(verify.compare(source,source).attention.map(x=>x.field));
  assert.deepEqual(issues(),[]);
  card.stMetadata.extensions.regex_scripts.length=0;
  assert.deepEqual(issues(),['statusBar.scriptId']);
  source.regexScripts.push({id:0});assert.deepEqual(issues(),[]);
  book.entries[0].workSource.characterId=7;
  assert.deepEqual(issues(),['entries[0].workSource.characterId','statusBar.worldEntryId']);
  book.entries[0].workSource.characterId=0;card.statusBar.bookId=2;
  assert.deepEqual(issues(),['entries[0].workSource.characterId','statusBar.bookId','statusBar.worldEntryId']);
  assert.equal(verify.compare(source,source,{scope:[{kind:'assets',id:'0'}]}).attention.length,0);
});
