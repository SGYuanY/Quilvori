import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const asJSON=value=>JSON.parse(JSON.stringify(value));
const windowKey='realmweave-studio.v2',pointer='quilvori.creation.active.v1';
function storage(){
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
}
const fragments=['state','create','edit','review','render','index'].map(name=>source('src/studio/'+name+'.js')).join('\n');
function fixture(){
  const notes=[],calls=[],rows=new Map(),localStorage=storage(),sessionStorage=storage();
  const env=vm.createContext({structuredClone,crypto,Date,TextEncoder,TextDecoder,URL,AbortController,
    setTimeout,clearTimeout,Event,dispatchEvent(){},CSS:{escape:String},localStorage,sessionStorage,
    document:{getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],documentElement:{lang:'zh'}}});
  for(const name of ['formats','store','entry-impact','library-actions','ai-tasks','pair-review','history','record-edits',
      'writing-references','studio-drafts','creation','creative-batch','work-outcomes','creative-dialogue'])
    vm.runInContext(source('js/'+name+'.js'),env,{filename:name});
  for(const file of ['src/storage/creation-sessions-panel.js','src/creation/creation-bundle.js'])
    vm.runInContext(source(file),env,{filename:file});
  const lib=env.TAStore.emptyLibrary();
  lib.characters=[{id:0,name:'林微',description:'林微在雾港',embeddedBookId:'1'},{id:'1',name:'苏岚',description:'苏岚走过渡口'}];
  lib.worldBooks=[{id:'0',name:'渡口',entries:[]},{id:1,name:'雾港',entries:[
    {id:0,comment:'潮汐',content:'日出退潮。',keys:['潮汐']},{id:'1',comment:'岸边',content:'春日多雾。',keys:['岸边']}]}];
  const ui=env.TAUI={state:{route:'studio',lib,sel:{character:'0',book:0},save:'saved'},t:key=>key,
    toast:(message,options={})=>notes.push({message,...options}),ask:async()=> 'cancel',
    go:route=>{ui.state.route=route;},commitLibrary:async next=>{ui.state.lib=next;}};
  const api=env.TACreationSessions;
  // Count real session writes independently of synchronous window snapshots.
  const db=env.TALibraryDB={owner:'library-A',identity:()=>db.owner,database:()=>null,workRevision:'restore',
    getCreationSession:async id=>structuredClone(rows.get(String(id)) ?? null),
    listCreationSessions:async()=>structuredClone([...rows.values()]),
    async saveCreationSession(input,stamp){
      const row=api.normalize(input),prior=rows.get(row.id);
      if((prior?.updatedAt ?? null)!==stamp || input.libraryIdentity && db.owner!==input.libraryIdentity)
        throw Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
      db.workRevision=env.TAStore.uid('state');
      rows.set(row.id,structuredClone(row));return structuredClone(row);
    }};
  const model=env.NIJANModel={configured:()=>true,requestLimit:()=>1000000,editEnvelopeSize:()=>0,recordFor(){},history:()=>[],
    async runTask(task,context,options){
      calls.push({task,context:structuredClone(context),writingSelections:structuredClone(options.writingSelections)});
      if(model.hold){model.started.resolve();await model.hold.promise;}
      if(task==='edit')return {changes:[{target:'character',id:'0',fields:{description:'林云在雾港'}}]};
      if(task==='create:character')return {present:['character'],results:{character:{character:{name:'林微月',description:'新稿。'}}},errors:{}};
      if(task==='create:world')return {present:['world'],results:{world:{world:{name:'雾港规则',
        entries:[{comment:'渡口',keys:['渡口'],content:'天亮开渡。'}]}}},errors:{}};
      const {id,description}=context.card;
      return env.NIJANAI.validate(task,{summary:'核对雾港细节。',suggestions:[{
        title:'补充天气',advice:'加上天气。',sources:[{target:'character',id,field:'description',quote:description}],
        changes:[{target:'character',id,field:'description',value:description+'，天色晴朗。'}]}]},context);
    }};
  // Inspect the private factories without adding any test API to NIJANStudio.
  const studio=vm.runInContext('(function(root){"use strict";\n'+fragments+
    '\nreturn {ctx:studioSession,data,initial,persist,execute,requestPair,revise,generateCreation,adoptBundle,apply,undo,'+
    'bindAdoption,ensureProject,currentPair,syncPairSelection,creationAuthoringOptions,continueProject,'+
    'start:kind=>switchSession(studioSession,null,kind)};})(globalThis)',env);
  const open=id=>env.TACreationSessionsPanel.open(id);
  const flush=()=>env.NIJANStudio.flushPersist();
  const keep=seed=>api.save(api.create(seed));
  const pin=(name,id=0)=>env.TAWorldBlueprint.selectDocument({
    ...env.TAWritingReferences.fromText(name,'潮来时起航。','world'),edition:'one',id},'verbatim');
  const held=()=>{
    const start=model.started=Promise.withResolvers(),gate=model.hold=Promise.withResolvers();
    return {started:start.promise,release(){gate.resolve();model.hold=null;}};
  };
  const original=()=>keep({id:0,title:'雾港',kind:'character',status:'adopted',
    boundWorks:{characterId:'0'},memoryDigest:{toneAndGenre:'观潮笔记'},writingSelections:[pin('林微.txt')]});
  return {env,studio,ui,api,db,model,calls,notes,open,flush,keep,pin,held,original,localStorage,sessionStorage};
}

test('Q02 adoption refuses mismatched accepted work or Quick Reply IDs before touching the original',async()=>{
  const {env,ui}=fixture(),lib=ui.state.lib;
  lib.characters.push({id:'copy_0',name:'林微月',description:'新稿。'});
  const original=structuredClone(lib);
  const add=(kind,collection,value,applied=false)=>({task:'create:'+kind,batchId:0,result:{},
    operations:[{kind:'add',key:kind,path:[collection],value,applied}]});
  const plans=[add('character','characters',{id:'0'},true),add('world','worldBooks',{id:'new-book',name:'新港',entries:[]}),
    add('quick','quickReplySets',{id:'replies',name:'雾港',replies:[],workSource:{characterId:'0'}})];
  const prepare=()=>env.TACreationBundle.prepareForAdoption(lib,plans,'0',ui.t,{characterId:'copy_0',regexIds:[]});
  await assert.rejects(prepare,/资料库已变化/);
  plans[0].operations[0].value.id='copy_0';
  await assert.rejects(prepare,/资料库已变化/);
  plans[2].operations[0].value.workSource.characterId='copy_0';
  const {next}=await prepare();
  assert.deepEqual(structuredClone(lib),original);
  assert.deepEqual(next.characters[0],original.characters[0]);
  assert.equal(next.characters.at(-1).embeddedBookId,'new-book');
  assert.equal(next.quickReplySets[0].workSource.characterId,'copy_0');
  assert.equal(next.quickReplySets[0].workSource.bookId,'new-book');
});

test('Q03 the same window retains an unsent form only in its library, including late save receipts',async()=>{
  const {env,studio,ui,db,api,open,original,sessionStorage}=fixture();
  const first=await original();await open(0);
  const current=studio.data();current.pairSelection.note='本窗未提交';await studio.persist();
  const snapshot=JSON.parse(sessionStorage.getItem(windowKey)),receipt=JSON.parse(sessionStorage.getItem(pointer));
  assert.equal(snapshot.libraryIdentity,db.owner);assert.equal(receipt.project.libraryIdentity,db.owner);
  snapshot.pairSelection.note='等潮水退去。';sessionStorage.setItem(windowKey,JSON.stringify(snapshot));
  const refresh=async()=>{
    studio.ctx.state=null;
    await env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
    return studio.data();
  };
  assert.equal((await refresh()).pairSelection.note,'等潮水退去。');
  db.owner='library-B';ui.state.lib.characters[0]={id:'0',name:'林微月',description:'夜航。'};
  const detached=await api.get(first.id);
  detached.boundWorks.characterId=null;detached.libraryIdentity=db.owner;
  db.getCreationSession=async()=>structuredClone(detached);
  const latest=await refresh();
  assert.equal(latest.cardId,'');assert.equal(latest.pairSelection.cardId,'');
  assert.notEqual(latest.pairSelection.note,'等潮水退去。');
  assert.equal(sessionStorage.getItem(pointer),null);
  env.NIJANStudio.openPair('character',0);
  assert.notEqual(studio.data().refineProject.id,first.id);
  assert.equal(studio.data().refineProject.memoryDigest.toneAndGenre,'');
});

// Capture the tab exactly when the database receives the write. The new page
// can see the transaction's result, but none of the old page's callbacks.
async function reloadDuringSave({first=false,blueprint=false,queued=false,abort=false,peer,foreign=false}={}){
  const {env,studio,ui,db,keep,open,sessionStorage,localStorage}=fixture();
  if(!first){
    await keep({id:0,kind:'world',brief:'旧稿'});
    await open('0');
  }
  const s=studio.data();
  s.mode='create';
  const meta=studio.ensureProject(s);
  // execute() persists the failure and recoverOutput() immediately queues the
  // preserved anchor. Both window snapshots precede the first acknowledgement.
  if(queued)studio.persist();
  if(blueprint)meta.blueprint={title:'航线',rows:[{id:0,title:'雾港'}]};
  Object.assign(s,{brief:'港口初稿',recoveryRecordId:'anchor',recoveryPreserved:true,failedRecordId:'attempt',status:'断流'});
  const write=db.saveCreationSession;
  let tab;
  db.saveCreationSession=async(row,stamp)=>{
    tab={form:JSON.parse(sessionStorage.getItem(windowKey)),receipts:sessionStorage.getItem(pointer),
      last:localStorage.getItem(pointer),stamp,attempted:row.updatedAt};
    if(abort)throw Error('transaction aborted');
    return write(peer?peer(row):row,stamp);
  };
  assert.equal(await studio.persist(),!abort);
  db.saveCreationSession=write;
  tab.form.creationMessage='尚未发送的补充';
  sessionStorage.setItem(windowKey,JSON.stringify(tab.form));
  if(tab.receipts===null)sessionStorage.removeItem(pointer);else sessionStorage.setItem(pointer,tab.receipts);
  if(tab.last===null)localStorage.removeItem(pointer);else localStorage.setItem(pointer,tab.last);
  if(foreign){
    db.owner='library-B';
    const read=db.getCreationSession;
    db.getCreationSession=async id=>({...await read(id),libraryIdentity:db.owner});
  }
  studio.ctx.state=null;
  await env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
  return {tab,s:studio.data(),row:await db.getCreationSession(meta.id),last:localStorage.getItem(pointer),
    receipt:JSON.parse(sessionStorage.getItem(pointer))?.project};
}

test('R9 reload recognizes the committed draft before its callback, including a reopened blueprint',async()=>{
  for(const blueprint of [false,true]){
    const {s,tab,row,receipt}=await reloadDuringSave({blueprint,queued:true});
    assert.equal(s.recoveryRecordId,'anchor');
    assert.equal(s.recoveryPreserved,true);
    assert.equal(s.failedRecordId,'attempt');
    assert.equal(s.status,'断流');
    assert.equal(s.creationMessage,'尚未发送的补充');
    assert.equal(s.project.stamp,row.updatedAt);
    assert.equal(s.project.updatedAt,row.updatedAt);
    assert.notEqual(row.updatedAt,tab.stamp);
    assert.notEqual(tab.form.project.stamp,tab.stamp);
    assert.equal(JSON.parse(tab.receipts).project.pending.expected,tab.stamp);
    assert.ok(!tab.receipts.includes('港口初稿'));
    assert.deepEqual(receipt,{id:'0',stamp:row.updatedAt,libraryIdentity:'library-A'});
  }
});

test('R9 first save is acknowledged only on commit and an aborted write never deletes the unsaved form',async()=>{
  for(const first of [true,false])for(const abort of [false,true]){
    const {tab,s,row,last,receipt}=await reloadDuringSave({first,abort});
    assert.equal(s.creationMessage,'尚未发送的补充');
    assert.equal(s.recoveryRecordId,'anchor');
    assert.equal(s.project.stamp,row?.updatedAt ?? null);
    assert.equal(last,row?.id ?? null);
    assert.equal(receipt?.pending,undefined);
    if(first){
      assert.equal(tab.last,null);
      assert.equal(JSON.parse(tab.receipts).project.stamp,null);
    }
    if(abort)assert.equal(s.project.stamp,tab.stamp);
  }
});

test('R9 a peer writing different content in the same or a later millisecond wins on reload',async()=>{
  for(const delay of [0,1]){
    const {s,row,receipt,tab}=await reloadDuringSave({peer:input=>({...input,title:'另一窗口',
      updatedAt:new Date(Date.parse(input.updatedAt)+delay).toISOString()})});
    assert.equal(Date.parse(row.updatedAt)-Date.parse(tab.attempted),delay);
    assert.equal(s.project.title,'另一窗口');
    assert.equal(s.project.stamp,row.updatedAt);
    assert.equal(s.recoveryRecordId,undefined);
    assert.equal(s.creationMessage,'');
    assert.equal(receipt?.pending,undefined);
  }
});

test('R9 a rejected queued save clears only the pending receipt and preserves both confirmed slots',async()=>{
  const {studio,api,sessionStorage}=fixture(),s=studio.data();
  s.mode='create';studio.ensureProject(s);s.brief='初稿';await studio.persist();
  s.mode='pair';studio.currentPair(s);studio.ensureProject(s);s.pairSelection.note='补充';await studio.persist();
  const receipts=()=>JSON.parse(sessionStorage.getItem(pointer)),confirmed=receipts();
  const peer=await api.save({...await api.get(s.refineProject.id),brief:'另一窗口'});
  assert.deepEqual(receipts(),confirmed);
  let during;
  const save=api.save;
  api.save=(row,stamp)=>{during=receipts();return save(row,stamp);};
  assert.equal(await studio.persist(),false);
  assert.equal(s.refineProject.conflict,true);
  assert.deepEqual(during.project,confirmed.project);
  assert.equal(during.refineProject.pending.expected,confirmed.refineProject.stamp);
  assert.deepEqual(receipts(),confirmed);
  assert.deepEqual(await api.get(peer.id),peer);
});

test('R9 replacing the library invalidates a matching pending write even with identical session content',async()=>{
  const {s,row,receipt}=await reloadDuringSave({foreign:true});
  assert.equal(s.project.libraryIdentity,'library-B');
  assert.equal(s.project.stamp,row.updatedAt);
  assert.equal(s.recoveryRecordId,undefined);
  assert.equal(s.creationMessage,'');
  assert.equal(receipt,undefined);
});

for(const mode of ['context','playtest','create']){
  test('R11 a pending refinement settles in its original slot after switching to '+mode,async()=>{
    for(const outcome of ['conflict','reject','commit','first-reject']){
      const {env,studio,db,ui,api,sessionStorage,localStorage}=fixture(),s=studio.data();
      s.mode='create';studio.ensureProject(s);s.brief='世界书';await studio.persist();
      s.mode='pair';studio.currentPair(s);const meta=studio.ensureProject(s);
      if(outcome!=='first-reject'){s.pairSelection.note='初稿';await studio.persist();}
      const receipts=()=>JSON.parse(sessionStorage.getItem(pointer)),before=receipts();
      const started=Promise.withResolvers(),gate=Promise.withResolvers(),write=db.saveCreationSession;
      db.saveCreationSession=async(row,stamp)=>{
        started.resolve();await gate.promise;
        if(outcome==='conflict')await write({...row,brief:'另一窗口',drafts:{...row.drafts,
          pairSelection:{...row.drafts.pairSelection,note:'另一窗口'}}},stamp);
        if(outcome.endsWith('reject'))throw Error('transaction aborted');
        return write(row,stamp);
      };
      s.pairSelection.note='本地修改';
      const saving=studio.persist();await started.promise;
      assert.ok(receipts().refineProject.pending);
      // Switch the active view without queuing a second write that could mask a stale receipt.
      s.mode=mode;localStorage.setItem(pointer,s.project.id);
      const form=JSON.parse(sessionStorage.getItem(windowKey));
      sessionStorage.setItem(windowKey,JSON.stringify({...form,mode}));
      gate.resolve();assert.equal(await saving,outcome==='commit');
      db.saveCreationSession=write;
      const row=await api.get(meta.id),after=receipts();
      assert.equal(localStorage.getItem(pointer),s.project.id);
      assert.deepEqual(after.project,before.project);
      assert.deepEqual(after.refineProject,outcome==='commit'?
        {...before.refineProject,stamp:row.updatedAt}:before.refineProject);
      assert.equal(row?.brief,({conflict:'另一窗口',reject:'初稿',commit:'本地修改'})[outcome]);
      studio.ctx.state=null;await env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
      const restored=studio.data();restored.mode='pair';studio.currentPair(restored);
      assert.equal(restored.pairSelection.note,'本地修改');
      assert.equal(!!restored.refineProject.conflict,outcome==='conflict');
      assert.equal(restored.refineProject.stamp,after.refineProject?.stamp ?? null);
      assert.deepEqual(receipts(),after);
      assert.deepEqual(await api.get(meta.id),row);
    }
  });
}

test('R11 a late save only settles its own intent, even when the active slot or history epoch changed',async()=>{
  for(const changed of ['project','owner','id','digest','expected','epoch']){
    const {studio,api,sessionStorage}=fixture(),s=studio.data();
    s.mode='create';studio.ensureProject(s);s.brief='草稿';await studio.persist();
    s.mode='pair';studio.currentPair(s);studio.ensureProject(s);s.pairSelection.note='重写';
    let expected;
    api.save=async()=>{
      s.mode='context';
      expected=JSON.parse(sessionStorage.getItem(pointer));
      const row=expected.refineProject;
      if(changed==='project')expected.project.stamp='2030-01-01T00:00:00.000Z';
      if(changed==='owner')row.libraryIdentity='library-B';
      if(changed==='id')row.id='another-session';
      if(changed==='digest')row.pending.digest='later';
      if(changed==='expected')row.pending.expected='2030-01-01T00:00:00.000Z';
      sessionStorage.setItem(pointer,JSON.stringify(expected));
      if(changed==='epoch'){studio.ctx.historyEpoch=1;return {updatedAt:'2030-01-01T00:00:00.000Z'};}
      throw Error('transaction aborted');
    };
    assert.equal(await studio.persist(),false);
    if(changed==='project' || changed==='epoch')delete expected.refineProject;
    assert.deepEqual(JSON.parse(sessionStorage.getItem(pointer)),expected,changed);
  }
});

test('Q03 a works-only replacement revokes cold prefetch even when an earlier read resolves late',async()=>{
  for(const late of [false,true]){
    const {env,studio,ui,api,db,original,localStorage,sessionStorage}=fixture();
    const first=await original();localStorage.setItem(pointer,first.id);
    const gate=Promise.withResolvers(),read=api.reopen;
    api.reopen=async(...args)=>{const row=await read(...args);if(late)await gate.promise;return row;};
    const pending=env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
    if(!late)await pending;
    db.owner='library-B';ui.state.lib.characters[0].id='0';env.NIJANStudio.resetAfterClear({worksOnly:true});
    gate.resolve();await pending;
    assert.equal(localStorage.getItem(pointer),null);assert.equal(sessionStorage.getItem(pointer),null);
    const s=studio.data();studio.currentPair(s);
    assert.equal(s.project,undefined);assert.equal(studio.ensureProject(s).memoryDigest.toneAndGenre,'');
    assert.equal((await api.get(first.id)).memoryDigest.toneAndGenre,'观潮笔记');
  }
});

test('Q04 detached card, book and cast require reselection, but a retired preset never blocks or rebinds',async()=>{
  const {env,studio,open,api,db,ui,notes,calls,flush}=fixture();
  const old=api.create({kind:'world',brief:'整理雾港规则。',presetIds:[0],
    drafts:{modules:['world'],creationReferences:{cardId:0,bookId:'0'},creationCast:[1]}});
  db.owner='library-B';
  const row=await api.save(api.detach(old,db.owner));
  ui.state.lib.authoringPresets=[{...env.TAAuthoringPresets.fromCard({name:'新库',system_prompt:'同号预设不可带入'},'system_prompt'),id:'0'}];
  assert.equal(env.TAAuthoringPresets.byId(ui.state.lib,0).content,'同号预设不可带入');
  await open(row.id);const s=studio.data();
  assert.deepEqual(asJSON(s.detachedReferences),['card','book','cast','preset']);
  for(const update of [()=>{s.creationReferences.cardId='0';},()=>{s.creationReferences.bookId=0;},()=>{s.creationCast=['1'];}]){
    const before=notes.length;
    assert.equal(await studio.generateCreation(''),false);
    assert.equal(notes.length,before+1);
    assert.match(notes.at(-1).message,/资料库已更换/);assert.equal(calls.length,0);update();
  }
  assert.equal(env.TACreationSessionsPanel.checkReferences(s),true);
  assert.equal(s.detachedReferences,undefined);
  assert.deepEqual(asJSON(s.project.presetIds),[]);
  assert.equal(await studio.generateCreation(''),true);
  await flush();
  assert.equal(calls.length,1);
  assert.equal(calls[0].task,'create:world');
  assert.equal(calls[0].context.authoringPresets,undefined);
  assert.doesNotMatch(JSON.stringify(calls[0].context),/同号预设不可带入/);
  assert.equal(s.plans[0].result.world.name,'雾港规则');
});

test('Q05 historical drafts align the revision before the first edit and preserve explicit removal of a pin',async()=>{
  for(const clear of [true,false]){
    const {env,studio,open,keep,pin,calls,flush,ui}=fixture();
    const writingSelections=[pin('雾港.txt')],batchId='tide';
    const plan=env.TACreativeBatch.plan(structuredClone(ui.state.lib),'character',{character:{name:'林微月',description:'旧稿。'}},{},
      {batchId,inputs:{modules:['character'],writingSelections}});
    env.TAStudioDrafts.replace([{id:batchId+'|create:character',time:1,revision:'restored',plan}]);
    env.TAStudioDrafts.keep=async next=>{next.draftRevision='revised';};
    const row=await keep({brief:'写一篇观潮记录。',status:'draft_ready',writingSelections,
      drafts:{modules:['character'],creationBatchId:batchId,writingDraftId:plan.id,writingDraftRevision:'before-restore'}});
    await open(row.id);const s=studio.data();
    assert.equal(s.writingDraftRevision,'restored');
    if(clear){s.writingSelections=[];env.TAWritingSourceSession.edited(s,s.plans[0]);assert.equal(s.writingSelectionEdited,true);}
    assert.equal(await studio.generateCreation('修改首段。'),true);
    await flush();
    assert.equal(calls.length,1);
    assert.equal(calls[0].writingSelections?.length ?? 0,clear?0:1);
    assert.equal(calls[0].context.writingReferences?.length ?? 0,clear?0:1);
    assert.equal(s.plans[0].operations[0].value.description,clear?'新稿。':'新稿。\n\n潮来时起航。');
  }
});

test('Q08 retargeting a continuation never replaces its excerpts, follow-up or pending plans with another card’s',async()=>{
  for(const secondFile of [false,true]){
    const {env,studio,original,api,open,flush,pin}=fixture();
    const first=await original();await open(first.id);
    const s=studio.data();
    s.pairSelection.note='补充天气。';
    await studio.requestPair('revise');await flush();
    const before=await api.get(first.id);
    assert.equal(before.messages.find(m=>m.kind==='pending').plans.length,1);
    s.pairSelection.cardId=1;s.pairSelection.note='';studio.syncPairSelection(s,s.pairSelection);
    assert.deepEqual(asJSON(s.writingSelections),[]);
    s.pairSelection.note='核对苏岚。';
    if(secondFile)s.writingSelections=[pin('苏岚.txt',1)];
    const second=s.refineProject.id;await studio.persist();
    s.mode='create';await studio.persist();
    assert.deepEqual(asJSON(s.writingSelections),asJSON(before.writingSelections));
    const after=await api.get(first.id);
    assert.deepEqual(after.writingSelections,before.writingSelections);
    assert.deepEqual(after.messages,before.messages);
    assert.equal((await api.get(second)).writingSelections.length,secondFile?1:0);
    studio.continueProject(s);await flush();
    assert.equal(s.pairSelection.note,'补充天气。');assert.equal(s.pairSelection.cardId,0);
    await open(first.id);
    assert.equal(studio.data().plans[0].id,before.messages.find(m=>m.kind==='pending').plans[0].id);
    assert.equal(studio.data().writingSelections[0].name,'林微.txt');
    const reopened=studio.data();
    reopened.pairSelection.cardId='1';studio.syncPairSelection(reopened,reopened.pairSelection);
    reopened.mode='create';await studio.persist();
    assert.deepEqual((await api.get(first.id)).messages,before.messages);
    assert.equal(env.NIJANStudio.running(),false);
  }
});

test('Q09 late results switch to the requesting session after a second review without rebinding the other card',async()=>{
  const {env,studio,open,api,held,notes,flush}=fixture();
  env.NIJANStudio.openPair('character','0');
  const s=studio.data();s.pairSelection.note='核对林微。';
  const a=s.refineProject.id;
  const pause=held(),first=studio.requestPair('revise');await pause.started;
  env.NIJANStudio.openPair('character',1);
  const b=s.refineProject.id;
  assert.notEqual(a,b);
  s.refineProject.memoryDigest.toneAndGenre='只属于苏岚。';s.pairSelection.note='核对苏岚。';
  await studio.persist();pause.release();await first;await flush();
  const notification=notes.find(row=>row.id==='pair-review-result');
  assert.ok(notification?.action);
  await studio.requestPair('revise');await flush();
  const retained=await api.get(b);assert.equal(retained.drafts.plans.length,1);
  assert.equal(retained.boundWorks.characterId,'1');
  assert.equal(retained.drafts.plans[0].pair.cardId,'1');
  await notification.action.onClick();await flush();
  const active=studio.data();
  assert.equal(active.refineProject.id,a);
  assert.deepEqual([active.cardId,active.pairSelection.cardId,active.bookId,active.pairSelection.bookId],[0,0,1,1]);
  assert.equal(active.plans.length,1);assert.equal(active.plans[0].pair.cardId,0);
  await open(b);
  assert.deepEqual(await api.get(b),retained);
  assert.equal(studio.data().refineProject.memoryDigest.toneAndGenre,'只属于苏岚。');
  assert.equal(studio.data().plans[0].id,retained.drafts.plans[0].id);
});

test('Q10 a blueprint checkpoint retains the accepted card, and Undo restores only the prior bindings',async()=>{
  const {studio,api,open,original,flush}=fixture();
  const first=await original();await open(first.id);
  const s=studio.data();s.mode='create';await studio.persist();
  const panel=studio.creationAuthoringOptions(s),project={title:'雾港志'};
  const pending=panel.onBlueprint(project,null,'save');
  await flush();assert.equal(await pending,true);
  const draft=await api.get(first.id);
  assert.equal(draft.status,'adopted');assert.equal(draft.kind,'character');
  assert.deepEqual(draft.boundWorks,first.boundWorks);
  assert.equal(await api.linkFor('character',0),first.id);
  assert.equal(draft.blueprint.title,'雾港志');
  assert.equal(await panel.onBlueprint(null,{bookId:0,operations:[{path:['worldBooks']}]},'adopt'),true);
  const adopted=await api.get(first.id);
  assert.equal(adopted.boundWorks.bookId,0);assert.equal(adopted.boundWorks.characterId,'0');
  assert.equal(await panel.onBlueprint(project,null,'undo'),true);
  const undone=await api.get(first.id);
  assert.deepEqual(undone.boundWorks,first.boundWorks);
  assert.deepEqual(undone.memoryDigest,first.memoryDigest);
  assert.equal(undone.status,'adopted');assert.equal(await api.linkFor('characters','0'),first.id);
});

test('Q11 a pending precise edit restores the second character and exactly entry zero, or blocks stale scope',async()=>{
  for(const adopted of [false,true]){
    const {env,studio,api,open,flush,calls,keep,ui,notes}=fixture();
    const row=await keep({kind:adopted?'character':'pair-refine',status:adopted?'adopted':'drafting',
      boundWorks:{characterId:'0',bookId:'1'}});
    await open(row.id);
    const s=studio.data();
    Object.assign(s,{kind:'character',focusField:'description',instruction:'改第二个字。',preciseOpen:true,
      selection:{id:0,field:'description',start:1,end:2,text:'微'},selectionSource:'林微在雾港',
      editReferences:{bookId:1,mode:'selected',selectedIds:[0]}});
    await studio.revise();await flush();
    assert.equal(s.plans.length,1);assert.equal(s.plans[0].task,'edit');
    const planId=s.plans[0].id;
    assert.equal(await studio.start('world'),true);assert.equal(await open(row.id),true);
    const again=studio.data(),context=env.NIJANStudio.editContext(again.instruction);
    assert.equal(again.plans.length,1);assert.equal(again.plans[0].id,planId);
    assert.deepEqual(asJSON(context.selection),{id:0,field:'description',start:1,end:2,text:'微'});
    assert.deepEqual(asJSON(context.reference.book.entries.map(e=>e.id)),[0]);
    assert.deepEqual(asJSON(again.editReferences),{bookId:1,mode:'selected',selectedIds:[0]});
    assert.equal(context.previousProposal.changes[0].fields.description,'林云在雾港');
    if(adopted)assert.deepEqual((await api.get(row.id)).drafts,[]);
    // The exact selected character still matches. Another part of the field changed.
    ui.state.lib.characters[0].description='林微在渡口';
    studio.ctx.state=null;const refreshed=studio.data();
    assert.equal(refreshed.selection,null);assert.equal(refreshed.selectionStale,true);
    await open(row.id);const changed=studio.data();
    assert.equal(changed.selection,null);assert.equal(changed.plans.length,0);
    assert.match(changed.status,/重新选择/);
    await studio.revise();
    assert.equal(calls.length,1);assert.match(notes.at(-1).message,/重新选择/);
  }
});

test('Q12 a delayed history read cannot replace a newer review, in either order of completion',async()=>{
  for(const readFirst of [false,true]){
    const {env,studio,api,open,held,original,flush}=fixture();
    const first=await original();studio.data();
    const gate=Promise.withResolvers(),entered=Promise.withResolvers(),reopen=api.reopen;
    api.reopen=async(...args)=>{entered.resolve();await gate.promise;return reopen(...args);};
    const reading=open(first.id);await entered.promise;
    env.NIJANStudio.openPair('character',1);
    const s=studio.data();s.pairSelection.note='补充天气。';
    const pause=held(),review=studio.requestPair('revise');await pause.started;
    assert.equal(env.NIJANStudio.running(),true);
    if(readFirst){gate.resolve();assert.equal(await reading,false);assert.equal(env.NIJANStudio.running(),true);}
    pause.release();await review;
    if(!readFirst){gate.resolve();assert.equal(await reading,false);}
    assert.equal(studio.data(),s);assert.equal(s.cardId,'1');
    assert.equal(s.busy,false);assert.equal(env.NIJANStudio.running(),false);
    assert.equal(await studio.execute('pair.running',async()=>{}),true);
    assert.equal(await flush(),true);
  }
});

test('Q12 a finally block releases its own controller after state replacement and leaves the next request alone',async()=>{
  const {studio,env,flush}=fixture();
  const s=studio.data(),gate=Promise.withResolvers();
  const pending=studio.execute('pair.running',()=>gate.promise);
  studio.ctx.state=studio.initial();studio.ctx.revision++;gate.resolve();
  assert.equal(await pending,false);assert.equal(s.busy,false);assert.equal(env.NIJANStudio.running(),false);
  const newer=Promise.withResolvers(),again=studio.execute('pair.running',()=>newer.promise);
  const other=new AbortController();studio.ctx.controller=other;studio.ctx.revision++;
  newer.resolve();await again;assert.equal(studio.ctx.controller,other);await flush();
});

test('Q19 refreshing the merged draft shelf updates the window without making verification stale',async()=>{
  const {studio,env,db,original,open,flush,api,sessionStorage}=fixture();
  const row=await original();await open(row.id);await studio.persist();
  db.workRevision='restore-preserved';
  env.NIJANStudio.refreshSavedDrafts();await flush();
  assert.equal(db.workRevision,'restore-preserved');
  assert.equal(JSON.parse(sessionStorage.getItem(windowKey)).project.id,row.id);
  await api.save({...await api.get(row.id),title:'其他窗口的标题'});
  assert.notEqual(db.workRevision,'restore-preserved');
});

test('Q20 adopting the regex or card first converges, with pending, skipped and undone states distinguished',async()=>{
  for(const regexFirst of [false,true]){
    const {env,studio,ui,flush,api,open}=fixture();
    await studio.start('character');const s=studio.data(),id=s.project.id;s.creationBatchId=0;
    const plan=(kind,value)=>({...env.NIJANAI.proposal(ui.state.lib,'create:'+kind,{[kind]:value}),batchId:'0',result:{[kind]:value}});
    const card=plan('character',{name:'林微月',description:'雾港的领航员。'});
    const regex=plan('regex',{scriptName:'潮汐',findRegex:'/潮汐/g',replaceString:'潮水'});
    regex.operations[0].value.id=0;
    s.plans=[card,regex];await studio.persist();
    const [first,second]=regexFirst?[regex,card]:[card,regex];
    await studio.apply(first,undefined,undefined,true);await flush();
    const partial=await api.get(id);assert.equal(partial.status,'draft_ready');
    assert.deepEqual(partial.boundWorks.regexIds,regexFirst?[0]:[]);
    if(!regexFirst){
      second.operations[0].rejected=true;studio.bindAdoption(s,'0');assert.equal(s.project.status,'adopted');
      second.operations[0].rejected=false;studio.bindAdoption(s,'0');assert.equal(s.project.status,'draft_ready');
    }
    await studio.apply(second,undefined,undefined,true);await flush();
    const completed=await api.get(id);
    assert.equal(completed.status,'adopted');assert.equal(completed.boundWorks.characterId,card.operations[0].value.id);
    assert.deepEqual(completed.boundWorks.regexIds,[0]);
    await studio.undo();await flush();
    assert.equal((await api.get(id)).status,'draft_ready');
    assert.deepEqual((await api.get(id)).boundWorks.regexIds,regexFirst?[0]:[]);
    await studio.apply(second,undefined,undefined,true);await flush();
    await open(id);assert.equal(studio.data().project.status,'adopted');
    assert.deepEqual(asJSON(studio.data().project.boundWorks.regexIds),[0]);
  }
});

test('Q21 a failed save preserves the local copy across refresh and can be discarded only after confirmation',async()=>{
  const {studio,api,keep,open,flush,ui,env}=fixture();
  const row=await keep({kind:'world',brief:'雾港初稿。'});await open(row.id);
  const newer=await api.save({...await api.get(row.id),brief:'另一窗口的版本。'});
  studio.data().brief='当前窗口的版本。';assert.equal(await studio.persist(),false);
  assert.equal(await flush(),false);assert.equal(studio.data().project.conflict,true);
  studio.ctx.state=null;await env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
  assert.equal(studio.data().brief,'当前窗口的版本。');
  assert.equal(await open(row.id),false);assert.equal(studio.data().brief,'当前窗口的版本。');
  ui.ask=async()=> 'yes';
  assert.equal(await open(row.id),true);
  assert.equal(studio.data().brief,newer.brief);assert.deepEqual(await api.get(row.id),newer);
  assert.equal(await studio.start('character'),true);await flush();
});

test('Q21 the asynchronous blueprint checkpoint reports a conflict, then forks without overwriting the peer',async()=>{
  const {studio,api,keep,open,flush,env}=fixture();
  const row=await keep({kind:'world',brief:'雾港初稿。'});await open(row.id);
  const newer=await api.save({...await api.get(row.id),title:'另一窗口的标题'});
  const panel=studio.creationAuthoringOptions(studio.data()),core=env.TAWorldBlueprint;
  let pending;
  const release=core.sessionCheckpoint(null,next=>{pending=panel.onBlueprint(next,null,'save');});
  const p=core.project({title:'雾港'});core.save(p);
  p.title='雾港潮汐表';core.save(p);
  await flush();assert.equal(await pending,false);assert.equal(panel.conflicted(),true);
  assert.equal(await panel.onFork(),true);release();
  const fork=studio.data().project.id;assert.notEqual(fork,row.id);
  assert.equal((await api.get(fork)).blueprint.title,'雾港潮汐表');assert.deepEqual(await api.get(row.id),newer);
  await open(row.id);await open(fork);
  assert.equal(studio.data().project.blueprint.title,'雾港潮汐表');
  assert.equal(await studio.start('character'),true);await flush();
});

test('Q22 initial linked book and explicit manual book zero are identical in both editors',async()=>{
  const {studio,env,ui}=fixture();
  const s=studio.data();assert.equal(s.bookId,'0');
  const p=studio.currentPair(s);
  assert.deepEqual([p.bookId,s.bookId,env.NIJANStudio.editContext('').reference.book.id],[1,1,1]);
  s.selection={id:0,field:'content',start:0,end:1,text:'日'};
  p.manualBook=true;p.bookId=0;
  studio.syncPairSelection(s,p);await studio.persist();
  assert.equal(s.selection,null);assert.equal(studio.currentPair(s).bookId,'0');
  assert.equal(env.NIJANStudio.editContext('').reference.book.id,'0');
  studio.ctx.state=null;await env.NIJANStudio.migrateSessionDrafts(ui.state.lib);
  const again=studio.data();assert.equal(studio.currentPair(again).bookId,'0');assert.equal(again.bookId,'0');
});

test('Q08 fresh pair tab inherits an independent clone from an unadopted create tab without leaking adopted sessions',async()=>{
  const {studio,pin}=fixture();
  const s=studio.data();
  // Studio starts in Pair mode with an untouched refineProject, then visits Create.
  studio.currentPair(s);await studio.persist();
  s.mode='create';await studio.persist();
  s.writingSelections=[pin('林微.txt',0)];await studio.persist();
  s.mode='pair';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections.map(row=>row.name)),['林微.txt']);
  s.writingSelections=[pin('苏岚.txt',1)];await studio.persist();
  s.mode='create';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections.map(row=>row.name)),['林微.txt']);
  s.mode='pair';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections.map(row=>row.name)),['苏岚.txt']);
  // Explicitly clearing Pair selections must not be overwritten on the next tab switch.
  s.writingSelections=[];s.writingSelectionEdited=true;await studio.persist();
  s.mode='create';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections.map(row=>row.name)),['林微.txt']);
  s.mode='pair';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections),[]);
});

test('Q08 clearing inherited excerpts before the first Pair save keeps the tab empty',async()=>{
  const {env,studio,pin}=fixture();
  await studio.start('character');
  const s=studio.data();
  s.writingSelections=[pin('林微.txt',0)];await studio.persist();
  s.mode='pair';await studio.persist();
  studio.currentPair(s);studio.ensureProject(s);
  assert.equal(s.refineProject.stamp,null);
  const source=s.inactiveWriting.writingSelections;
  assert.equal(s.writingSelections[0].name,'林微.txt');
  assert.notStrictEqual(s.writingSelections,source);
  assert.notStrictEqual(s.writingSelections[0].parts[0],source[0].parts[0]);
  // Match the panel's clear-file callback while there is no draft to compare against.
  s.writingSelections=[];
  env.TAWritingSourceSession.edited(s,env.TAStore.byId(s.plans,s.writingDraftId));
  await studio.persist();
  s.mode='create';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections.map(row=>row.name)),['林微.txt']);
  s.mode='pair';await studio.persist();
  assert.deepEqual(asJSON(s.writingSelections),[]);
});

test('Output recovery stays busy until the continued preview is acknowledged',async()=>{
  const {env,studio,model}=fixture();
  const api=env.NIJANStudio;
  api.openFor({kind:'character',cardId:0,fields:['description']});
  const record={id:'part',task:'edit',recovery:{context:api.editContext('补全描写。')}};
  env.TACreationRecords={isWork:()=>false};
  model.history=()=>[record];
  const saved=Promise.withResolvers(),ack=Promise.withResolvers();
  model.continueOutput=async()=>({
    record:{id:'continued'},result:{changes:[{target:'character',id:0,fields:{description:'雾港起风了。'}}]},
    finishContinuation:delivered=>{saved.resolve(delivered);return ack.promise;},
  });
  const pending=api.recoverOutput(record,'continue');
  assert.equal(await Promise.race([saved.promise,pending]),true);
  assert.equal(studio.data().plans.length,1);
  assert.equal(api.running(),true);
  ack.resolve();await pending;
  assert.equal(api.running(),false);
});
