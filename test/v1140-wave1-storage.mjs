import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const copy=structuredClone;
const empty=()=>({drafts:[],versions:[],limits:[],records:[]});
const modules=['resource-source','prompt-presets','formats','store','entry-impact','library-actions','creation',
  'authoring-preview','writing-references','record-edits','creation-records','pair-review','ai-tasks','work-backup',
  'backup-review','history','library-db','restore-verification','png','world-sync','card-sync']
  .map(name=>new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
function runtime(extra={}){
  const env=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL,atob,btoa,
    AbortController,Event,CustomEvent,setTimeout,clearTimeout,IDBKeyRange:{bound:key=>({prefix:key[0]})},
    createImageBitmap:async()=>({close(){}}),...extra});
  for(const script of modules)script.runInContext(env);
  return env;
}

// Exercise the real commit, replacement and fresh-read code against typed
// stores shared by multiple windows. Only the asynchronous IDB API is faked.
function device(){
  const tables=Object.fromEntries(['library','libraryRecords','drafts','versions','versionInfo','versionLimits',
    'creationRecords','creationSessions'].map(name=>[name,new Map()]));
  const storage=new Map();
  const db={name:'quilvori-library',objectStoreNames:{contains:name=>Object.hasOwn(tables,name)},transaction(names){
    const jobs=[];
    let aborted=false;
    function read(get){
      const req={};jobs.push(()=>{req.result=copy(get());req.onsuccess?.();});return req;
    }
    const tx={abort(){aborted=true;},addEventListener(){},objectStoreNames:{contains:key=>names.includes(key)},
      objectStore(name){
        assert.ok(names.includes(name),name);
        const rows=tables[name],all=range=>[...rows].filter(([key])=>!range || Array.isArray(key) && key[0]===range.prefix);
        const cursor=range=>{
          const list=all(range),req={};
          function next(){
            const pair=list.shift();
            req.result=pair?{key:pair[0],value:copy(pair[1]),continue(){jobs.push(next);}}:null;
            req.onsuccess();
          }
          jobs.push(next);return req;
        };
        const put=(value,key=value.key ?? value.id)=>{const snapshot=copy(value);jobs.push(()=>rows.set(key,snapshot));};
        return {put,add:put,delete:key=>jobs.push(()=>rows.delete(key)),clear:()=>jobs.push(()=>rows.clear()),openCursor:cursor,openKeyCursor:cursor,
          index:()=>({openCursor:cursor}),get:key=>read(()=>rows.get(key)),getKey:key=>read(()=>rows.has(key)?key:undefined),
          getAll:range=>read(()=>all(range).map(([,v])=>v)),getAllKeys:range=>read(()=>all(range).map(([key])=>key))};
      }};
    setImmediate(()=>{while(!aborted && jobs.length)jobs.shift()();if(aborted)tx.onabort();else tx.oncomplete?.();});
    return tx;
  }};
  const indexedDB={open(){const req={result:db};setImmediate(()=>req.onsuccess());return req;}};
  const localStorage={getItem:key=>storage.get(key) ?? null,setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)};
  return {tables,async open(){
    const env=runtime({indexedDB,localStorage});
    const {TAStore:store,TALibraryDB:db,TACreationSessions:sessions,TAWorkBackup:backup}=env;
    if(!tables.library.has('current'))storage.set(store.KEY,JSON.stringify(store.verify({characters:[{id:0,name:'林微'}]})));
    let loaded;
    env.TAUI={state:{},mount:(_,data)=>{loaded=data;env.TAUI.state.lib=data.library;}};
    await db.start({});
    assert.ok(!loaded.unavailable,loaded.message);
    const replace=async(library,transfer)=>{
      if(loaded.corrupt)await store.recover(loaded.raw,library,transfer);
      else await store.save(library,null,[],null,null,null,transfer,[],{reset:true},[],true);
      env.TAUI.state.lib=library;
    };
    return {env,store,db,sessions,backup,replace,loaded};
  }};
}

test('Q01 startup recovery keeps sessions by default and distinguishes explicit empty replacement from omission',async()=>{
  for(const choice of ['default','replace','nonempty','omit','cancel']){
    const disk=device(),prior=await disk.open();
    await prior.sessions.save(prior.sessions.create({id:0,memoryDigest:{lockedFacts:['灯塔在东岸。']}}));
    disk.tables.libraryRecords.set('layout',{key:'layout',value:'损坏'});
    const {env,db,store,backup,replace,loaded,sessions}=await disk.open();
    assert.equal(loaded.corrupt,true);
    const nonempty=choice==='nonempty',overwrite=choice==='replace' || nonempty;
    const incoming=nonempty?[sessions.create({title:'新会话'}),sessions.create({title:'新记录'})]:[];
    const state=choice==='omit'?empty():{...empty(),creationSessions:incoming};
    env.document={createElement:tag=>({tag,dataset:{},children:[],append(...items){this.children.push(...items);}})};
    let prompts=0;
    env.TAUI.t=(key,vars)=>key+(vars?' '+vars.count:'');
    env.TAUI.ask=async({content})=>{
      prompts++;
      const box=content.children[0].children[0];
      assert.equal(box.checked,false);
      assert.match(content.children[1].textContent,nonempty?/replaceSessions 2/:/emptySessions 0/);
      box.checked=overwrite;
      return choice==='cancel'?'no':'continue';
    };
    const accepted=await env.TABackupRehearsalPanel.startupSessions(state);
    assert.equal(prompts,choice==='omit'?0:1);
    if(choice==='cancel'){assert.equal(accepted,null);assert.equal((await sessions.list()).length,1);continue;}
    assert.equal(Object.hasOwn(accepted.state,'creationSessions'),overwrite);
    if(overwrite)assert.match(accepted.warning,nonempty?/replaceSessions 2/:/emptySessions 0/);
    const transfer=backup.transfer(await db.replacementGuard(),accepted.state,'replace'),lib=store.emptyLibrary();
    await replace(lib,transfer);
    const expected=backup.expectedState(accepted.state,transfer,db.identity());
    const read=await db.workingState(true,false,{includeSessions:!!expected.creationSessions});
    const report=env.TARecoveryVerification.compare(lib,read.library,{state:expected,diskState:read.state});
    assert.deepEqual(copy(report.differences),[]);
    assert.equal(report.checked.creationSessions,overwrite?incoming.length:undefined);
    const reopened=await disk.open(),rows=await reopened.sessions.list();
    assert.equal(rows.length,overwrite?incoming.length:1);
    if(overwrite)assert.equal(await reopened.sessions.get(0),null);
    else assert.equal(rows[0].memoryDigest.lockedFacts[0],'灯塔在东岸。');
  }
});

test('Q01 recovery warnings are complete in all six locales, including counts for an empty backup',()=>{
  const phrases={},templates={};
  vm.runInNewContext(readFileSync(new URL('../src/restore/rehearsal-panel.js',import.meta.url),'utf8'),
    {TAI18n:{add(p,t){Object.assign(phrases,p);Object.assign(templates,t);}}});
  assert.ok(phrases['保留本机的创作会话和记忆。']);
  assert.match(templates['rehearse.emptySessions'].zh,/清空/);
  for(const row of [...Object.values(phrases),templates['rehearse.emptySessions'],templates['rehearse.replaceSessions']]){
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh']);
    for(const value of Object.values(row)){
      assert.ok(value.trim());assert.deepEqual(value.match(/\{\w+\}/g),row.zh.match(/\{\w+\}/g));
    }
  }
});

function proposal(app,lib,kind,value,id){
  const result={[kind]:value},plan=app.NIJANAI.proposal(lib,'create:'+kind,result,{brief:'雾港'});
  plan.batchId='batch';plan.id=kind;plan.result=result;plan.operations[0].value.id=id;
  return plan;
}

test('Q02 a copied adopted card and its pending world and quick replies retain the same owner through bundle adoption',()=>{
  for(const split of [true,false]){
    const app=runtime(),{TAStore:store,TAWorkBackup:backup,TABackupReview:review}=app;
    const lib=store.emptyLibrary(),local=store.emptyLibrary();
    const card=proposal(app,lib,'character',{name:'林微',description:'远航。'},0);
    const world=proposal(app,lib,'world',{name:'雾港',entries:[{comment:'港口',content:'起航。',keys:['港口']}]},0);
    const quick=proposal(app,lib,'quick',{name:'航程',replies:[{label:'出发',message:'出发。'}]},'quick');
    quick.operations[0].value.workSource={characterId:'0',bookId:'0',entryIds:[world.operations[0].value.entries[0].id]};
    app.NIJANAI.commit(lib,card);
    const session=app.TACreationSessions.create({status:'draft_ready',boundWorks:{characterId:0},
      drafts:{plans:[card,quick],creationBatchId:'batch',writingDraftId:'world'}});
    const incoming=backup.normalize({...empty(),drafts:[{time:1,plan:world}],creationSessions:[session]});
    const prior={...empty(),creationSessions:[]};
    if(split){
      local.characters.push({id:'0',name:'苏岚',description:'守灯。'});
      local.worldBooks.push({id:'0',name:'原书',entries:[]});
      local.quickReplySets.push({id:'quick',name:'原回复',replies:[]});
      prior.drafts=copy(incoming.drafts);prior.drafts[0].plan.operations[0].value.name='旧稿';
    }
    const preview=review.plan(local,lib),maps=new Map();
    const choices=new Map(preview.conflicts.filter(c=>c.owner?.collection==='characters').map(c=>[c.key,'copy']));
    const merged=review.apply(preview,choices,preview.current,maps),original=copy(store.byId(merged.characters,0));
    const state=backup.merge(prior,incoming,merged,maps).state,restored=backup.transfer({},state,'merge').data;
    const row=restored.creationSessions[0],form=row.drafts,[adopted,reply]=form.plans;
    const draft=restored.drafts.find(d=>d.plan.id===form.writingDraftId).plan;
    const owner=split?maps.get('characters').get('0'):0,bookId=draft.operations[0].value.id;
    if(split){assert.notEqual(form.creationBatchId,'batch');assert.notEqual(String(bookId),'0');}
    assert.equal(adopted.operations[0].value.id,owner);
    assert.equal(row.boundWorks.characterId,owner);
    assert.equal(reply.operations[0].value.workSource.characterId,owner);
    assert.equal(reply.operations[0].value.workSource.bookId,bookId);
    assert.equal(store.byId(merged.characters,owner).embeddedBookId,undefined);
    const {next}=app.TACreationBundle.prepare(merged,[adopted,draft,reply],form.creationBatchId,key=>key);
    assert.equal(store.byId(next.characters,owner).embeddedBookId,bookId);
    const source=store.byId(next.quickReplySets,reply.operations[0].value.id).workSource;
    assert.equal(source.characterId,owner);assert.equal(source.bookId,bookId);
    if(split){
      assert.deepEqual(copy(store.byId(next.characters,'0')),original);
      assert.equal(store.byId(next.quickReplySets,'quick').workSource,undefined);
    }
    assert.equal(card.operations[0].value.id,0);
  }
});

test('Q02 copied targets travel with pending field edits, scopes and hand-picked book references',()=>{
  const {TAStore:store,TACreationSessions:sessions,TAWorkBackup:backup}=runtime();
  const selection={id:0,text:'微',field:'description',start:1,end:2};
  const scope=JSON.stringify(['character',0,'0',[],['description'],[],selection,'selected',[0]]);
  const edit={task:'edit',scope,editSelection:selection,editBookId:0,result:{changes:[{target:'character',id:'0'}]},
    operations:[{path:['characters'],id:'0'},{path:['worldBooks'],id:0,entryId:0}]};
  const pending={kind:'pending',editKind:'character',editReferences:{bookId:'0',selectedIds:[0]},selection,plans:[edit]};
  const row=sessions.create({status:'adopted',boundWorks:{characterId:'0',bookId:0},messages:[pending,{scope,text:'修改选段'}]});
  const maps=new Map([['characters',new Map([['0','card-copy']])],['worldBooks',new Map([['0','book-copy']])]]);
  const result=backup.merge(empty(),{...empty(),creationSessions:[row]},store.emptyLibrary(),maps).state.creationSessions[0];
  const [message,history]=result.messages,[plan]=message.plans;
  for(const value of [message.selection.id,plan.editSelection.id,plan.operations[0].id,plan.result.changes[0].id])
    assert.equal(value,'card-copy');
  assert.equal(plan.editBookId,'book-copy');assert.equal(plan.operations[1].id,'book-copy');
  assert.equal(plan.operations[1].entryId,0);
  assert.deepEqual(copy(message.editReferences),{bookId:'book-copy',selectedIds:[0]});
  assert.equal(history.scope,plan.scope);
  assert.deepEqual(JSON.parse(plan.scope),['character','card-copy','book-copy',[],['description'],[],{...selection,id:'card-copy'},'selected',[0]]);
});

test('Q03 replacing a library invalidates preloaded and cross-window owners without deleting the old conversation',async()=>{
  for(const id of [0,'0']){
    const disk=device(),a=await disk.open(),b=await disk.open();
    const original=await a.sessions.save(a.sessions.create({id,status:'adopted',boundWorks:{characterId:id},
      memoryDigest:{acceptedSummary:['林微守灯。']}}));
    const prior=await a.sessions.reopen(id);
    assert.equal(prior.card.id,0);assert.equal(original.libraryIdentity,a.db.identity());
    const library=b.store.verify({characters:[{id:id===0?'0':0,name:'苏岚'}]});
    await b.replace(library);
    assert.notEqual(b.db.identity(),original.libraryIdentity);
    await assert.rejects(a.sessions.save(original),/变化/);
    const cold=await disk.open(),reopened=await cold.sessions.reopen(id);
    assert.ok(reopened.session.updatedAt>original.updatedAt);
    assert.equal(reopened.session.libraryIdentity,cold.db.identity());
    assert.equal(reopened.card,null);assert.equal(reopened.memoryDigest.acceptedSummary[0],'林微守灯。');
    assert.equal(cold.sessions.currentWorks(prior.session).card,null);
    await assert.rejects(cold.sessions.save(original,reopened.session.updatedAt),{code:'library-revision'});
    await cold.sessions.save({...reopened.session,title:'旧记录'});
    assert.equal(await cold.sessions.exportMemoryDigestFor('character',id),null);
    assert.equal(await cold.sessions.linkFor('characters',id),null);
  }
});

function pin(app){
  const doc={...app.TAWritingReferences.fromText('雾港.txt','第一缕潮声。'),id:0,edition:'one'};
  return app.TAWorldBlueprint.selectDocument(doc,'verbatim');
}

test('Q04 detached drafts keep authored excerpts and completed rows, while explicit restores keep valid sources',async()=>{
  const disk=device(),{env,db,store,sessions,replace,backup}=await disk.open(),bp=env.TAWorldBlueprint;
  const entry={id:'0',comment:'雾港',keys:['潮'],content:'新库的潮汐。'};
  const library=store.verify({characters:[{id:'0',name:'苏岚'}],worldBooks:[{id:'0',name:'新书',entries:[entry]}],
    authoringPresets:[{...env.TAAuthoringPresets.fromEntry(entry),id:'0'}],
    writingReferences:[{...env.TAWritingReferences.fromText('新文.txt','新库的灯塔。'),id:'0',edition:'one'}]});
  const source=pin(env),blueprint=bp.project({cardId:0,bookId:'0',materials:[source],rows:[
    {comment:'潮汐',source:'inherit',sourceBookId:0,sourceEntryId:0},
    {comment:'预设',source:'preset',presetId:0},{comment:'原文',source:'verbatim',referenceId:'0'},
    {comment:'已完成',source:'inherit',sourceBookId:'0',sourceEntryId:0,content:'旧书正文。',state:'done',locked:true},
  ]});
  const original=await sessions.save(sessions.create({kind:'world',boundWorks:{bookId:0},presetIds:[0],
    writingSelections:[source],blueprint,drafts:{creationReferences:{cardId:0,bookId:'0'},creationCast:[0],
      creationRefOptions:{bookId:0,mode:'selected',selectedIds:['0']}}}));
  await replace(library);
  const {session:row}=await sessions.reopen(original.id),form=row.drafts;
  assert.deepEqual(copy(form.creationReferences),{cardId:'',bookId:''});
  assert.deepEqual(copy(form.creationCast),[]);assert.deepEqual(copy(row.presetIds),[]);
  assert.deepEqual([...form.detachedReferences].sort(),['book','card','cast','preset']);
  assert.deepEqual(copy(form.creationRefOptions.selectedIds),[]);
  assert.equal(row.writingSelections[0].parts[0].text,'第一缕潮声。');
  const p=bp.project(row.blueprint);
  assert.equal(p.bookId,null);assert.equal(p.cardId,null);
  assert.equal(store.byId(library.writingReferences,p.materials[0].id),null);
  for(const slot of p.rows)for(const key of ['sourceBookId','sourceEntryId','presetId','referenceId'])assert.equal(slot[key],null);
  await bp.queue(p,()=>library).run();
  for(const slot of p.rows.slice(0,3)){assert.equal(slot.state,'error');assert.match(slot.error,/重新选择/);assert.equal(slot.content,'');}
  assert.equal(p.rows[3].state,'done');assert.equal(p.rows[3].content,'旧书正文。');
  const state={...empty(),creationSessions:[original]},transfer=backup.transfer(await db.replacementGuard(),state,'replace');
  await replace(library,transfer);
  const restored=(await sessions.reopen(original.id)).session;
  assert.equal(restored.presetIds[0],0);assert.equal(restored.drafts.creationReferences.cardId,0);
  const enabled=bp.project(restored.blueprint);
  await bp.queue(enabled,()=>library).run();
  assert.equal(enabled.rows[0].content,entry.content);
  assert.equal(enabled.rows[1].content,entry.content);
  assert.equal(enabled.rows[2].content,'第一缕潮声。');
  assert.equal(enabled.rows[3].content,'旧书正文。');
});

test('Q04 replacing works twice isolates the durable draft and keeps excerpt IDs bounded and requirements readable',async()=>{
  const disk=device(),{env,store,sessions,replace,backup,db}=await disk.open();
  const library=store.verify({characters:[{id:0,name:'苏岚'}]});
  const plan=proposal(env,library,'character',{name:'林微',description:'旧稿。'},'draft');
  const selections=[pin(env),{...pin(env),id:'snapshot:library_0000000000000000:0',name:'灯塔.txt'}];
  plan.creationInput={modules:['character'],cardId:0,bookId:0,castIds:['0'],writingSelections:selections};
  const transfer=backup.transfer(await db.replacementGuard(),{...empty(),drafts:[{plan,time:0}]},'replace');
  await replace(library,transfer);
  const original=await sessions.save(sessions.create({writingSelections:selections,drafts:{creationBatchId:'batch',
    creationMessage:'待补写雾港。',writingDraftId:plan.id,writingDraftRevision:transfer.data.drafts[0].revision}}));
  let previous;
  for(let i=0;i<3;i++){
    await replace(copy(library));
    const doc=await sessions.get(original.id),saved=disk.tables.drafts.get('batch|create:character');
    const input=saved.plan.creationInput,ids=copy(doc.writingSelections.map(item=>item.id));
    assert.equal(new Set(ids).size,2);
    assert.deepEqual(ids,copy(input.writingSelections.map(item=>item.id)));
    if(previous){assert.notEqual(ids[0],previous[0]);assert.equal(ids[0].length,previous[0].length);}
    previous=ids;
    assert.deepEqual([input.cardId,input.bookId,copy(input.castIds)],['','',[]]);
    assert.deepEqual(copy(input.detachedReferences),['card','book','cast']);
    assert.equal(doc.drafts.creationMessage,'待补写雾港。');
    assert.equal(doc.drafts.writingDraftRevision,saved.revision);
  }
  const fresh=backup.transfer(await db.replacementGuard(),empty(),'replace');
  await replace(copy(library),fresh);
  const retained=await sessions.get(original.id);
  assert.equal(retained.drafts.creationBatchId,undefined);assert.equal(retained.drafts.writingDraftId,undefined);
  assert.equal(retained.drafts.creationMessage,'待补写雾港。');
  assert.equal(retained.writingSelections[0].parts[0].text,'第一缕潮声。');
});

test('Q05 new draft revisions preserve the first removal of a verbatim source and kept pins still expand exactly',async()=>{
  const disk=device(),{env,db,store,sessions,backup,replace}=await disk.open(),writing=env.TAWritingSourceSession;
  const library=store.emptyLibrary(),source=pin(env);
  const plan=proposal(env,library,'character',{name:'林微',description:'起航。'},'new');
  plan.id='0';plan.batchId='0';plan.creationInput={modules:['character'],writingSelections:[source]};
  const session=sessions.create({status:'draft_ready',writingSelections:[source],
    drafts:{creationBatchId:0,writingDraftId:0,writingDraftRevision:'old',writingSelectionEdited:false}});
  const state=backup.normalize({...empty(),drafts:[{plan,time:1}],creationSessions:[session]});
  const transfer=backup.transfer(await db.replacementGuard(),state,'replace');
  await replace(library,transfer);
  assert.equal((await sessions.get(session.id)).drafts.writingDraftRevision,transfer.data.drafts[0].revision);
  const expected=backup.expectedState(state,transfer,db.identity());
  const read=await db.workingState(true,false,{includeSessions:true});
  const report=env.TARecoveryVerification.compare(library,read.library,{state:expected,diskState:read.state});
  assert.deepEqual(copy(report.differences),[]);assert.equal(report.checked.creationSessions,1);
  assert.equal(state.creationSessions[0].drafts.writingDraftRevision,'old');
  assert.equal(backup.merge(read.state,state,library).state.creationSessions.length,1);
  const draft=disk.tables.drafts.get('0|create:character').plan;
  for(const keep of [false,true]){
    const {session:restored}=await sessions.reopen(session.id);
    const editor={...restored.drafts,writingSelections:keep?restored.writingSelections:[]};
    assert.equal(editor.writingDraftRevision,draft.draftRevision);assert.notEqual(editor.writingDraftRevision,'old');
    writing.edited(editor,draft);
    assert.equal(editor.writingSelectionEdited,!keep);
    assert.equal(writing.reconcile(editor,draft),true);
    const request=writing.request(editor.writingSelections);
    assert.equal(request.length,Number(keep));
    const next=proposal(env,library,'character',{name:'林微',description:'归航。'},'new');
    writing.restorePins(next,{modules:['character'],writingSelections:editor.writingSelections});
    assert.equal(next.operations[0].value.description,keep?'归航。\n\n第一缕潮声。':'归航。');
  }
  state.creationSessions[0].drafts.writingSelectionEdited=true;
  const updated=backup.transfer({},state,'merge').data;
  assert.equal(updated.creationSessions[0].drafts.writingSelectionEdited,true);
  state.creationSessions[0].drafts.creationBatchId='other';
  assert.equal(backup.transfer({},state,'merge').data.creationSessions[0].drafts.writingDraftRevision,'old');
});

const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
async function linkedFile(extension){
  const app=runtime(),{TAFormats:formats,TACardSyncSession:sync,TAFileSync:files}=app;
  const state={lib:app.TAStore.verify({characters:[{id:0,name:'林微',description:'领航。',embeddedBookId:'0'},
    {id:'1',name:'苏岚',embeddedBookId:0}],worldBooks:[{id:0,name:'雾港',entries:[{id:0,comment:'渡口',content:'清晨。',keys:['渡口']}]}]})};
  let record=null,binding=null,file;
  async function exportFile(){
    const raw=JSON.stringify(formats.characterToCard(state.lib.characters[0],state.lib.worldBooks[0]));
    const bytes=extension==='json'?new TextEncoder().encode(raw):app.TAPng.embedChara(pixel,raw);
    file={target:'fixture',name:'雾港.'+extension,bytes,hash:await files.digest(bytes)};
    return JSON.parse(raw).data.character_book.entries[0].id;
  }
  const commit=async(next,...args)=>{
    const {fileBinding}=args.at(-1);
    assert.equal(fileBinding.expected,record?.stamp ?? null);state.lib=next;record=copy(fileBinding.next);
  };
  app.nijanDesktop={cardSyncPick:async()=>file,cardSyncRead:async()=>file};
  app.TAUI={state,flush:async()=>true,t:key=>key,commitLibrary:commit};
  app.TALibraryDB={database:()=>true,workBinding:async()=>record,worldBinding:async()=>binding};
  app.TAHistory={commitWorks:commit};
  app.TACardPortraits.makeAsset=async(id,name)=>({id,name,kind:'avatar',dataUrl:'data:image/png;base64,'+pixel.toString('base64')});
  return {state,sync,exportFile,compare:async()=>sync.prepare(await sync.inspect('0')),relink:value=>{binding=value;}};
}
for(const ext of ['json','png'])test('Q06 '+ext+' manual match saves UID zero without splitting the shared book, and two later edits merge once',async()=>{
  const {state,sync,exportFile,compare}=await linkedFile(ext);
  const uid=await exportFile(),view=await compare();
  assert.equal(uid,0);assert.equal(state.lib.worldBooks[0].entries[0].stUid,undefined);
  assert.equal(await sync.apply(view,Object.fromEntries(view.rows.map(row=>[row.key,'disk']))),'sync.matched');
  assert.equal(state.lib.worldBooks.length,1);
  const book=state.lib.worldBooks[0];
  assert.equal(book.entries[0].stUid,uid);assert.equal(book.entries[0].id,0);
  assert.equal(state.lib.characters[0].embeddedBookId,'0');assert.equal(state.lib.characters[1].embeddedBookId,0);
  book.entries[0].content='文件版。';await exportFile();book.entries[0].content='本地版。';
  const next=await compare(),conflicts=next.rows.filter(row=>row.kind==='conflict');
  assert.equal(conflicts.length,1);assert.equal(conflicts[0].uid,uid);
  await sync.apply(next,{bookMode:'update',[conflicts[0].key]:'disk'});
  assert.equal(state.lib.worldBooks.length,1);
  assert.deepEqual(copy(state.lib.worldBooks[0].entries.map(row=>[row.stUid,row.content])),[[uid,'文件版。']]);
});

test('Q06 recording only a UID still checks co-readers and in-flight world writes before saving the baseline',async()=>{
  for(const pending of [false,true]){
    const {state,sync,exportFile,compare,relink}=await linkedFile('json');
    await exportFile();const view=await compare();
    if(pending)relink({pending:{},stamp:'new'});else state.lib.characters[1].embeddedBookId='';
    await assert.rejects(sync.apply(view,Object.fromEntries(view.rows.map(row=>[row.key,'disk']))),{code:'sync.staleWork'});
    assert.equal(await sync.binding(0),null);assert.equal(state.lib.worldBooks[0].entries[0].stUid,undefined);
  }
});
