import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const scripts=['resource-source','prompt-presets','formats','store','png','context-tools','entry-impact','library-actions',
  'authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-output','creative-batch',
  'creation-records','pair-review','studio-drafts','work-outcomes','work-backup','model-providers','model']
  .map(name=>new vm.Script(read('js/'+name+'.js'),{filename:name}));
const copy=v=>JSON.parse(JSON.stringify(v));
const config={protocol:'chat',providerId:'custom',baseUrl:'https://fixture.invalid/v1',model:'writer',key:'offline-only',
  contextWindow:128000,maxOutputTokens:65536,reasoningEffort:'medium'};
const reply=(data,finish_reason='stop',tokens)=>Response.json({choices:[{message:{
  content:typeof data==='string'?data:JSON.stringify(data)},finish_reason}],...(tokens && {usage:{completion_tokens:tokens}})});
function fixture(changes={}){
  const storage=new Map([['nijan-model',JSON.stringify({...config,...changes})]]);
  const events=new EventTarget(),requests=[],answers=[],writes=[],alerts=[],languages={};
  const t=(key,vars)=>Object.entries(vars ?? {}).reduce((text,[k,v])=>text.replaceAll('{'+k+'}',v),languages[key]?.en || key);
  const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,
    AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,
    dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),
    removeEventListener:(...args)=>events.removeEventListener(...args),
    TAI18n:{prefs:{lang:'en'},t,add:(a,b)=>Object.assign(languages,a,b)},
    localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(_url,{body,signal})=>{
      const wire=JSON.parse(body);requests.push(wire);
      assert.ok(answers.length,'unexpected request '+requests.length);
      const answer=answers.shift();
      if(changes.protocol==='anthropic')return Response.json(answer);
      return typeof answer==='function'?answer(JSON.parse(wire.messages.at(-1).content),signal):reply(answer);
    }});
  for(const script of scripts)script.runInContext(app);
  const lib=app.TAStore.emptyLibrary(),model=app.NIJANModel;
  app.TAUI={state:{lib,route:'studio',save:'saved'},t,editingRevision:()=>0,toast:message=>alerts.push(message)};
  app.TALibraryDB={database:()=>null,identity:()=>'local',revision:()=>1,clearEpoch:()=>0};
  app.TAStudioDrafts.keep=async plan=>{plan.draftRevision='rev'+writes.length;writes.push(copy(plan));};
  return {app,lib,model,answers,requests,writes,storage,languages,alerts};
}
function creation(f,kind,option,initial){
  const {app,lib}=f,batchId='draft-0';
  const s=initial || {creationBatchId:batchId,plans:[],adaptive:{[kind]:{enabled:true,...option}}};
  const controller=new AbortController(),checkpoints=[];
  const host={s,batchId,inputs:{brief:'Harbor',modules:[kind]},signal:controller.signal,enabled:true,lib:()=>lib,
    draftGuard:active=>({active}),refresh(){},persist(){checkpoints.push(copy(s));return true;}};
  const options={modules:[kind],active:()=>!controller.signal.aborted,settle(){},
    contextFor:()=>({brief:host.inputs.brief,instruction:host.instruction,modules:[kind],reference:{card:{name:'Pilot'}},
      previousDrafts:host.previousDrafts,currentDraft:host.previousDrafts[kind],created:host.created}),
    request:(module,input,workKinds)=>f.model.runTask('create:'+module,input,{
      signal:host.signal,workBatch:batchId,collectWorks:true,workKinds,creationInput:host.inputs}),
    async deliver(module,result,context,sourceKey,recordId){
      const previous=s.plans.find(row=>row.task==='create:'+module);
      const plan=app.TACreativeBatch.plan(host.virtual,module,result,context,{previous,batchId,inputs:host.inputs,sourceKey,recordId});
      await app.TAStudioDrafts.keep(plan,!!previous);
      s.plans=s.plans.filter(row=>row!==previous).concat(plan);
    }};
  const run=()=>{
    Object.assign(host,app.NIJANCreation.stageDrafts(lib,s.plans,[kind]));
    return app.TACreationAdaptive.run(options,host);
  };
  return {s,run,host,checkpoints,controller,options};
}
const title=i=>'Port '+i,entry=comment=>({comment,content:'Passage '+comment,keys:[comment]});
const outline=count=>({name:'Harbor',rows:Array.from({length:count},(_,i)=>title(i))});
const full=({worldBatch})=>reply({world:{name:'Harbor',entries:worldBatch.titles.map(entry)}});
const cut=(n,usage)=>(input)=>reply('{"world":{"name":"Harbor","entries":['+
  input.worldBatch.titles.slice(0,n).map(t=>JSON.stringify(entry(t))+',').join('')+'{"comment":"broken','length',usage);
const payloads=f=>f.requests.map(wire=>JSON.parse(wire.messages.at(-1).content));
test('A queue exposes only the active signal and releases it on stop',async()=>{
  const f=fixture(),bp=f.app.TAWorldBlueprint;
  const p=bp.project({rows:[{id:0,comment:'Port',keys:['port']}]}),q=bp.queue(p,()=>f.lib);
  let started;
  const pending=new Promise(resolve=>{started=resolve;});
  f.answers.push((_,signal)=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});started();
  }));
  const job=q.run();await pending;
  const signal=q.signal;
  assert.equal(f.model.recordFor(signal).task,'world-blueprint:entry');
  assert.equal(f.model.recordFor(new AbortController().signal),undefined);
  q.stop();await job;
  assert.equal(signal.aborted,true);assert.equal(q.signal,undefined);assert.equal(p.rows[0].state,'idle');
});
function review(f,saved){
  const {app,lib}=f;
  const card={id:0,name:'Pilot',description:'East gate.',scenario:'Harbor.',first_mes:'A bell.',lockedFields:['name']};
  lib.characters=[card];
  const s=saved ?? {libraryIdentity:'local',plans:[],writingSelections:[],pairSelection:{
    note:'Polish',entries:null,profileId:'default',cardId:'0',bookId:'',batchMode:true}};
  const p=s.pairSelection;
  const profiles=[];
  const host={s,persist:()=>true,refresh(){},sessionGuidance:()=>({}),
    execute:async(_,op,_batch,id)=>{profiles.push(id);return op(new AbortController().signal,()=>true);}};
  const ctx={...app.TAPairReview.manuscripts(card,null),intent:'revise',instruction:p.note,language:'en'};
  const api=app.TAPairBatchPanel;
  return {s,p,card,ctx,profiles,host,plan:(input=ctx)=>api.plan(p,input,p.profileId,[],host.execute,()=>true,host.persist),
    act:(action,value)=>api.act(p,host,action,value)};
}
const group=(...fields)=>({title:fields[0],rationale:'Consistency',cardFields:fields,entryIds:[],allowAddEntries:false});
const report=field=>({summary:field,suggestions:[{title:'Link',advice:'Align',sources:[
  {target:'character',id:0,field:'description',quote:'East gate.'}],changes:[{target:'character',id:'0',field,value:'Fog.'}]}]});
test('B planning is free of draft requests until confirmed and restores only the unfinished split',async()=>{
  const f=fixture(),a=review(f);
  f.answers.push({summary:'Two groups',groups:[group('description','name'),group('description','scenario','first_mes')]});
  await a.plan();
  assert.equal(f.requests.length,1);assert.equal(a.p.batch.filtered,2);
  assert.equal(a.p.batch.snapshot.status,'awaiting_confirm');
  const [first,second]=a.p.batch.snapshot.groups;
  await a.act('order',[second.id,first.id]);assert.equal(a.p.batch.snapshot.groups[0].id,second.id);
  await a.act('order',[first.id,second.id]);await a.act('toggle',{id:first.id,enabled:false});
  assert.equal(a.p.batch.snapshot.groups[0].enabled,false);await a.act('toggle',{id:first.id,enabled:true});
  assert.equal(f.requests.length,1);
  f.answers.push(report('description'),()=>reply('{"suggestions":[','length',4096));
  await a.act('confirm');
  assert.equal(a.p.batch.snapshot.status,'failed',JSON.stringify(f.alerts));
  assert.equal(a.s.plans[0].operations.length,1);assert.equal(a.card.description,'East gate.');
  assert.doesNotMatch(JSON.stringify(a.p.batch),/offline-only|data:image|rawReply/);
  const b=review(f,copy(a.s));assert.equal(f.requests.length,3);
  f.answers.push(report('scenario'),report('first_mes'));
  await b.act('split',second.id);
  assert.equal(b.p.batch.snapshot.status,'completed',JSON.stringify(f.alerts));
  assert.equal(b.s.plans.length,1);assert.equal(b.s.plans[0].operations.length,3);
  assert.deepEqual(payloads(f).slice(3).map(v=>v.writeScope.cardFields),[['scenario'],['first_mes']]);
  const receipt=f.app.NIJANAI.commit(f.lib,b.s.plans[0]);
  assert.equal(b.card.scenario,'Fog.');f.app.NIJANAI.undo(f.lib,receipt,b.s.plans[0]);
  assert.equal(b.card.scenario,'Harbor.');
});
test('B large selections opt in automatically, and a changed manuscript rejects an old confirmation',async()=>{
  const f=fixture(),a=review(f),api=f.app.TAPairBatchPanel;
  assert.equal(api.wants({},a.ctx),false);
  assert.equal(api.wants({}, {...a.ctx,card:{...a.ctx.card,description:'山'.repeat(40000)}}),true);
  f.answers.push({summary:'Review',groups:[group('description')]});
  await a.plan();a.card.description='Changed';
  await a.act('confirm');assert.equal(f.requests.length,1);assert.ok(f.alerts.length);
  await a.act('discard');assert.equal(a.p.batch,undefined);
});
test('B a short unmetered fragment keeps small reviews editable without weakening hard limits or large-book confirmation',async()=>{
  const f=fixture(),a=review(f),api=f.app.TAPairBatchPanel;
  const card=Object.fromEntries(f.app.TAPairReview.fields.character.map(k=>[k,['tags','alternate_greetings'].includes(k)?[]:'']));
  Object.assign(card,{id:0,name:'雾',description:'她住在月港。'});
  const book={id:0,name:'夜航',entries:[{id:0,comment:'港口',content:'她住在月港。',keys:['月港']}]};
  const input={...a.ctx,...f.app.TAPairReview.manuscripts(card,book),lockedCardFields:[]};
  const cutReview=async tokens=>{
    f.answers.push(()=>reply('{"summary":"早期","suggestions":[{"title":"未完','length',tokens));
    await assert.rejects(f.model.runTask('pair-review',input),{code:'incomplete-output'});
  };
  assert.equal(api.wants({},input),false);
  await cutReview();
  const estimate=f.model.observedOutputLimit();
  assert.ok(estimate>0 && estimate<512);
  assert.equal(f.model.outputBudget('pair-review').safeOutputTokens,1024);
  assert.equal(api.wants({},input),false);
  assert.equal(f.model.observedOutputLimit(),estimate);
  assert.equal(api.wants({batchMode:true},input),true);
  const larger={...input,book:{...input.book,entries:[...input.book.entries,{id:1,content:'海'.repeat(1800)}]}};
  assert.equal(api.wants({},larger),true);
  await cutReview(1024);
  assert.equal(api.wants({},input),true);
  f.model.save({maxOutputTokens:1024});
  await cutReview();
  assert.equal(api.wants({},input),true);
});
test('Release R5 a tiny unmetered fragment cannot inflate confirmed batches or bypass a small manual cap',async()=>{
  const f=fixture(),a=review(f);
  f.answers.push(()=>reply('{"summary":"Cut','length'));
  await assert.rejects(f.model.runTask('pair-review',a.ctx),{code:'incomplete-output'});
  f.answers.push({summary:'Plan',groups:[group('description')]});
  await a.plan();
  assert.equal(a.p.batch.snapshot.groups[0].safeOutputTokens,1024);
  f.answers.push(report('description'));
  await a.act('confirm');
  assert.equal(payloads(f).at(-1).batch.safeOutputTokens,1024);
  f.model.save({maxOutputTokens:1024});
  assert.equal(f.model.outputBudget('pair-review').safeOutputTokens,512);
});
test('B a 52-entry manuscript over 350k characters plans before drafting and rejects a truncated out-of-contract plan',async()=>{
  const f=fixture({active:'default',profiles:[{id:'default',name:'Writer',config:{...config,contextWindow:0,maxOutputTokens:32768},
    models:[{id:'writer',context:1048576,maxTokens:32768}]}]}),a=review(f);
  const book={id:0,name:'Port',entries:Array.from({length:52},(_,id)=>({id,comment:'Beacon '+id,
    content:'Log '+id+' '+'at dawn. '.repeat(810),keys:['Signal-'+id]}))};
  f.lib.worldBooks=[book];a.p.bookId='0';a.p.batchMode=false;
  Object.assign(a.ctx,f.app.TAPairReview.manuscripts(a.card,book));
  assert.equal(f.app.TAPairBatchPanel.wants(a.p,a.ctx),true);
  const partial='{"summary":"Keep the watch.","suggestions":['+JSON.stringify(report('description').suggestions[0])+',{"title":"Later';
  f.answers.push(()=>reply(partial,'length'));
  await assert.rejects(a.plan(),{code:'incomplete-output'});
  assert.equal(f.model.history().at(-1).task,'pair-review:plan');
  assert.equal(f.model.history().at(-1).output,partial);
  assert.equal(a.s.plans.length,0);assert.equal(a.p.batch,undefined);
  f.answers.push({summary:'Keeper duty',groups:[group('description'),group('scenario')]});
  await a.plan();
  assert.equal(a.p.batch.snapshot.status,'awaiting_confirm');
  assert.equal(f.requests.length,2);assert.match(f.requests[1].messages[0].content,/pair-review:plan/);
  assert.equal(payloads(f)[1].book.entries.length,52);assert.ok(JSON.stringify(f.requests[1]).length>350000);
  f.answers.push(report('description'),()=>reply(partial,'length',8192));
  await a.act('confirm');
  assert.equal(a.p.batch.snapshot.status,'failed');
  assert.equal(a.s.plans.length,1,JSON.stringify([a.p.batch.error,a.p.batch.snapshot.groups,f.alerts]));
  assert.equal(a.s.plans[0].operations.length,1);
  assert.equal(f.model.history().at(-1).task,'pair-review');
  assert.equal(f.model.history().at(-1).output,partial);
  f.answers.push(report('scenario'));await a.act('retry',a.p.batch.snapshot.groups[1].id);
  assert.equal(a.s.plans[0].operations.length,2);assert.equal(a.p.batch.snapshot.status,'completed');
  assert.deepEqual(copy(f.lib.worldBooks[0]),book);assert.equal(a.card.description,'East gate.');
});
test('B pause keeps the in-flight result and retry sends just the failed group',async()=>{
  const f=fixture(),a=review(f);
  f.answers.push({summary:'Two groups',groups:[group('description'),group('scenario')]});
  await a.plan();
  const started=Promise.withResolvers(),done=Promise.withResolvers();
  f.answers.push(()=>{started.resolve();return done.promise;});
  const job=a.act('confirm');await started.promise;
  await a.act('pause');done.resolve(reply(report('description')));await job;
  assert.equal(a.p.batch.snapshot.status,'paused');assert.equal(f.requests.length,2);
  assert.equal(a.s.plans[0].operations.length,1);
  f.answers.push(()=>reply('{"suggestions":[','length',8192));await a.act('resume');
  assert.equal(a.p.batch.snapshot.status,'failed');
  f.answers.push(report('scenario'));await a.act('retry',a.p.batch.snapshot.groups[1].id);
  assert.equal(a.p.batch.snapshot.status,'completed');
  assert.deepEqual(payloads(f).slice(1).map(p=>p.writeScope.cardFields),[['description'],['scenario'],['scenario']]);
  assert.equal(a.s.plans[0].operations.length,2);
});
const twoWriters=()=>fixture({active:'default',profiles:[
  {id:'default',name:'A',config:{...config,maxOutputTokens:8192}},
  {id:'b',name:'B',config:{...config,model:'writer-b',maxOutputTokens:32768}}]});
test('B changing model before confirmation runs the approved scope with the selected budget',async()=>{
  const f=twoWriters(),a=review(f);
  f.answers.push({summary:'Review',groups:[group('description')]});
  await a.plan();
  a.p.profileId='b';
  f.answers.push(report('description'));await a.act('confirm');
  assert.equal(a.p.batch.snapshot.status,'completed',JSON.stringify(f.alerts));
  assert.deepEqual(a.profiles,['default','b']);
  assert.deepEqual(f.requests.map(r=>r.model),['writer','writer-b']);
  assert.equal(payloads(f)[1].batch.safeOutputTokens,f.model.outputBudget('pair-review','b').safeOutputTokens);
  assert.equal(f.requests[1].max_completion_tokens,32768);
});
test('B switching model after failure preserves completed previews and disabled groups on retry',async()=>{
  const f=twoWriters(),a=review(f);
  f.answers.push({summary:'Review',groups:[group('description'),group('scenario'),group('first_mes')]});
  await a.plan();
  const [,second,third]=a.p.batch.snapshot.groups;
  await a.act('toggle',{id:third.id,enabled:false});
  f.answers.push(report('description'),()=>reply('{"suggestions":[','length',4096));
  await a.act('confirm');assert.equal(a.p.batch.snapshot.status,'failed');
  const first=copy(a.s.plans[0].operations[0]),prior=copy(a.p.batch.snapshot.groups[0]);
  const b=review(f,copy(a.s));b.p.profileId='b';
  assert.equal(f.requests.length,3);
  f.answers.push(report('scenario'));await b.act('retry',second.id);
  assert.equal(b.p.batch.snapshot.status,'completed',JSON.stringify(f.alerts));
  assert.deepEqual(b.profiles,['b']);
  assert.deepEqual(f.requests.map(r=>r.model),['writer','writer','writer','writer-b']);
  assert.equal(f.requests[3].max_completion_tokens,32768);
  assert.equal(payloads(f)[3].batch.safeOutputTokens,f.model.outputBudget('pair-review','b').safeOutputTokens);
  assert.deepEqual(payloads(f)[3].writeScope.cardFields,['scenario']);
  assert.deepEqual(copy(b.p.batch.snapshot.groups[0]),prior);
  assert.equal(b.p.batch.snapshot.groups[2].enabled,false);
  assert.equal(b.s.plans[0].operations.length,2);
  assert.deepEqual(copy(b.s.plans[0].operations[0]),first);
  assert.deepEqual(f.alerts,[]);
});
test('16.5B per-group diagnostics, model selection and notes survive sibling repairs and prior adoption',async()=>{
  const f=twoWriters(),a=review(f);
  f.answers.push({summary:'Three',groups:[group('description'),group('scenario'),group('first_mes')]},
    report('description'),report('unknown_field'),()=>reply('{"suggestions":[','length',4096));
  await a.plan();await a.act('confirm');
  const card=a.p.batch,[first,second,third]=card.snapshot.groups;
  assert.deepEqual(copy(card.snapshot.groups.map(g=>g.status)),['completed','failed','failed']);
  const error=card.groupErrors[second.id],other=copy(card.groupErrors[third.id]);
  assert.equal(error.code,'pair-validation');assert.equal(other.code,'incomplete-output');
  assert.notEqual(error.id,other.id);
  assert.match(error.detail,/changes\[0\] · character \/ 0 \/ unknown_field/);
  assert.doesNotMatch(JSON.stringify(card.groupErrors),/East gate|Fog\.|offline-only|suggestions"/);
  const preview=a.s.plans[0],key=preview.operations[0].key;
  const receipt=f.app.NIJANAI.commit(f.lib,preview);
  a.host.sessionGuidance=()=>({sessionMemoryDigest:{toneAndGenre:'',lockedFacts:[],rejectedDirections:[],
    acceptedSummary:['description'],updatedAt:'today'}});
  await a.act('skip',third.id);
  assert.equal(card.snapshot.groups[2].status,'skipped');assert.deepEqual(copy(card.groupErrors[third.id]),other);
  const success=field=>{
    const next=report(field);next.suggestions[0].sources[0].quote='Fog.';return next;
  };
  f.answers.push(success('scenario'));await a.act('retry',{id:second.id,profileId:'b',note:'  One change  '});
  assert.equal(a.p.profileId,'default');assert.equal(f.requests.at(-1).model,'writer-b');
  const retry=payloads(f).at(-1);
  assert.equal(retry.batch.note,'One change');assert.equal(retry.batch.retryDetail,error.detail);
  assert.equal(retry.batch.retryReason,'pair-validation');assert.equal(retry.instruction,'Polish');
  assert.equal(retry.card.description,'Fog.');assert.equal(a.s.plans.length,1);
  assert.deepEqual(copy(card.groupErrors[third.id]),other);assert.equal(card.groupErrors[second.id],undefined);
  assert.equal(card.snapshot.status,'completed');assert.deepEqual(copy(card.snapshot.groups[0]),copy(first));
  assert.equal(preview.operations[0].key,key);assert.equal(preview.operations[0].applied,true);
  f.answers.push(success('first_mes'));await a.act('retry',third.id);
  assert.equal(f.requests.at(-1).model,'writer');assert.equal(payloads(f).at(-1).batch.note,undefined);
  assert.deepEqual(copy(card.groupErrors),{});assert.equal(preview.operations.length,3);
  const secondReceipt=f.app.NIJANAI.commit(f.lib,preview);
  f.app.NIJANAI.undo(f.lib,secondReceipt,preview);f.app.NIJANAI.undo(f.lib,receipt,preview);
  assert.equal(a.card.description,'East gate.');assert.equal(a.card.scenario,'Harbor.');
  assert.deepEqual(f.alerts,[]);
});

async function failedBookBatch(f,selected){
  const a=review(f),book={id:0,name:'Port',entries:[{id:0,content:'Dock'},{id:1,content:'Ferry'}]};
  f.lib.worldBooks=[book];
  a.p.bookId='0';
  if(selected)a.p.entries=['0',1];
  else a.p.writeScope={cardFields:[],entryIds:['0',1],allowAddEntries:false};
  const manuscripts=f.app.TAPairReview.manuscripts(a.card,book,a.p.entries,false,a.p.writeScope);
  const {intent,instruction,language}=a.ctx;
  const groups=book.entries.map(({id})=>({title:'Batch '+id,rationale:'Edit',cardFields:[],entryIds:[id],allowAddEntries:false}));
  const remove={summary:'Remove',suggestions:[{title:'Dock',advice:'Merge',
    sources:[{target:'entry',id:'0',field:'content',quote:'Dock'}],deleteEntries:[{id:0,reason:'Duplicate'}]}]};
  f.answers.push({summary:'Plan',groups},remove,()=>reply('{"suggestions":[','length',4096));
  await a.plan({...manuscripts,intent,instruction,language});await a.act('confirm');
  assert.deepEqual(copy(a.p.batch.snapshot.groups.map(g=>g.status)),['completed','failed']);
  return {...a,book,retry:()=>a.act('retry',a.p.batch.snapshot.groups[1].id)};
}

test('16.5B R1 direct retry filters only accepted deletions from a stale explicit write scope',async()=>{
  const f=fixture(),a=await failedBookBatch(f,false);
  const scope=copy(a.p.writeScope);
  f.app.NIJANAI.commit(f.lib,a.s.plans[0]);
  assert.deepEqual(a.book.entries.map(e=>e.id),[1]);
  const outside=a.book.entries.pop();
  await a.retry();
  assert.equal(f.requests.length,3);assert.equal(f.alerts.pop(),f.app.TAUI.t('pair.outsideWriteScope'));
  a.book.entries.push(outside);
  const change={target:'entry',id:'1',field:'content'};
  f.answers.push({summary:'Revise',suggestions:[{title:'Ferry',advice:'Polish',
    sources:[{...change,quote:'Ferry'}],changes:[{...change,value:'New ferry'}]}]});
  await a.retry();
  assert.deepEqual(f.alerts,[]);assert.equal(f.requests.length,4);
  assert.deepEqual(payloads(f).at(-1).writeScope.entryIds,[1]);
  assert.deepEqual(copy(a.p.writeScope),scope);
  assert.equal(a.p.batch.snapshot.status,'completed');
  assert.equal(a.s.plans[0].operations[1].after,'New ferry');
});

test('16.5B R1 a missing selected book gives a localized stale warning before a retry request',async()=>{
  const f=fixture(),a=await failedBookBatch(f,true);
  f.lib.worldBooks=[];
  await a.retry();
  assert.deepEqual(f.alerts,[f.app.TAUI.t('pair.stale')]);assert.equal(f.requests.length,3);
  assert.equal(a.p.batch.snapshot.groups[1].status,'failed');
});

test('16.5B a failed checkpoint prevents spending on this and subsequent groups, then resumes only pending work',async()=>{
  const f=fixture(),a=review(f);
  f.answers.push({summary:'Two',groups:[group('description'),group('scenario')]});
  await a.plan();
  a.host.persist=async()=>false;
  await a.act('confirm');
  const batch=a.p.batch,first=batch.snapshot.groups[0].id;
  assert.equal(batch.snapshot.status,'paused');assert.equal(batch.groupErrors[first].code,'session-save-failed');
  assert.equal(f.requests.length,1);
  a.host.persist=async()=>true;
  f.answers.push(report('scenario'));await a.act('resume');
  assert.equal(f.requests.length,2);assert.equal(batch.snapshot.status,'failed');
  assert.equal(batch.snapshot.groups[1].status,'completed');
  f.answers.push(report('description'));await a.act('retryFailed');
  assert.equal(batch.snapshot.status,'completed');assert.equal(a.s.plans[0].operations.length,2);
});

test('16.5B adopted sessions retain an active empty preview, not unrelated or superseded empty plans',()=>{
  const {app}=fixture();
  const keep=vm.runInContext('(function(root,sessions,sameChoice,studioSession={}){'+read('src/studio/review.js')+
    '\nreturn keepPendingReview;})',app)(app,()=>({editFor:()=>false,editForm:()=>({})}),app.TAStore.sameId);
  for(const status of ['stopped','failed','completed']){
    const p={cardId:0,bookId:'1',entries:null,note:'',batch:{previewId:'0',snapshot:{status}}};
    const plan={id:0,task:'pair-review',pair:{cardId:'0',bookId:1,intent:'revise'},operations:[],
      result:{suggestions:[],scopeSkipped:[{}],rawReply:'private'}};
    const messages=[];
    keep({pairSelection:p,plans:[plan,{...plan,id:1},{...plan,pair:{...plan.pair,bookId:2}}]},messages);
    assert.equal(messages.length,1);assert.equal(messages[0].batch.snapshot.status,status);
    assert.deepEqual(copy(messages[0].plans.map(row=>row.id)),[0]);
    assert.doesNotMatch(JSON.stringify(messages),/private/);
  }
});

test('16.5C explicit opt-out wins for both large direct revisions and checked advice, until re-enabled',()=>{
  const f=fixture({maxOutputTokens:1024}),a=review(f),{wants,controls}=f.app.TAPairBatchPanel;
  a.card.description='海'.repeat(6000);
  const input={...a.ctx,card:a.card},advice={...input,selectedAdvice:report('description').suggestions};
  assert.equal(wants({batchMode:true},{...input,selectedAdvice:[]}),false);
  for(const context of [input,advice]){
    assert.equal(wants({batchMode:false},context),true);
    assert.equal(wants({batchMode:true,batchOff:true},context),false);
    assert.equal(wants({batchMode:false,batchOff:true},context),false);
  }
  const elements=[];
  f.app.document={createElement(){const el={dataset:{},append(){}};elements.push(el);return el;}};
  f.app.TAWorkLocks={matching:()=>[]};
  a.p.batchMode=false;a.s.busy=false;
  const update=controls({append(){}},a.p,f.lib,a.host);
  const [toggle,,hint]=elements;
  const change=checked=>{toggle.checked=checked;toggle.onchange();};
  assert.ok(toggle.checked && !toggle.disabled);
  change(false);
  assert.deepEqual([a.p.batchMode,a.p.batchOff,toggle.checked,hint.hidden],[false,true,false,false]);
  assert.ok(hint.textContent.includes(f.languages['pair.batchOffHint'].en.split('{count}')[0]));
  assert.doesNotMatch(hint.textContent,/\{count\}/);
  a.s.busy=true;update();assert.equal(toggle.disabled,true);
  a.s.busy=false;change(true);
  assert.ok(!('batchOff' in a.p) && !a.p.batchMode && toggle.checked);
  a.card.description='East gate.';update();
  assert.ok(!toggle.checked && hint.hidden);
  change(true);assert.ok(a.p.batchMode && !('batchOff' in a.p));
  change(false);assert.ok(!a.p.batchMode && !('batchOff' in a.p) && hint.hidden);
});
test('16.5C pending opt-out alone survives adoption and refresh, but never follows another target',()=>{
  const f=fixture(),a=review(f),{app,lib}=f,{p,s}=a;
  const sessions=()=>({editFor:()=>false,editForm:()=>({}),restoreEditor(){},switchWriting(){}});
  const api=vm.runInContext('(function(root,sessions,sameChoice,studioSession={}){'+read('src/studio/review.js')+
    '\nreturn {keepPendingReview,restorePendingReview};})',app)(app,sessions,app.TAStore.sameId);
  const messages=[];
  p.note='';p.batchMode=false;api.keepPendingReview(s,messages);assert.equal(messages.length,0);
  p.batchOff=true;api.keepPendingReview(s,messages);assert.equal(messages[0].batchOff,true);
  delete p.batchOff;api.restorePendingReview(s,{messages:copy(messages)},a.card,null);
  assert.equal(p.batchOff,true);
  const panel=app.TAPairReviewPanel;
  panel.openWork(s,lib,'character',0);assert.equal(p.batchOff,true);
  lib.worldBooks=[{id:0,entries:[]}];a.card.embeddedBookId='0';
  panel.selection(s,lib);assert.equal(p.bookId,0);assert.ok(!('batchOff' in p));
  p.batchOff=true;panel.selection(s,lib);assert.equal(p.batchOff,true);
  lib.characters.push({id:'00',name:'Other'});
  panel.openWork(s,lib,'character','00');assert.ok(!('batchOff' in p));
  p.batchOff=true;s.refineProject={boundWorks:{characterId:0}};s.mode='edit';
  const sync=vm.runInContext('(function(root,sessions,sameChoice,lib,studioSession={}){'+read('src/studio/edit.js')+
    '\nreturn syncPairSelection;})',app)(app,sessions,app.TAStore.sameId,()=>lib);
  sync(s,p);assert.ok(!('batchOff' in p));
  p.batchOff=true;lib.characters.pop();panel.selection(s,lib);assert.ok(!('batchOff' in p));
});
test('16.5C backup merge retains the override only for a restored pair with both references intact',()=>{
  const f=fixture(),{app,lib}=f;
  const boundWorks={characterId:'0',bookId:0},pairSelection={cardId:0,bookId:'0',batchOff:true};
  const drafts=app.TACreationSessions.create({kind:'pair-refine',status:'drafting',boundWorks,drafts:{pairSelection}});
  const adopted=app.TACreationSessions.create({kind:'pair-refine',status:'adopted',boundWorks,
    messages:[{kind:'pending',text:'Keep',batchOff:true,plans:[]}]});
  const empty={drafts:[],versions:[],limits:[],records:[]};
  for(const missing of [null,'characters','worldBooks']){
    const ids={characters:new Set(['0']),worldBooks:new Set(['0'])};
    if(missing)ids[missing].clear();
    const next=app.TAWorkBackup.merge(empty,{...empty,creationSessions:[drafts,adopted]},lib,new Map(),undefined,ids).state.creationSessions;
    const pending=next.find(row=>row.status==='adopted').messages[0];
    assert.equal(pending.text,'Keep');
    assert.equal(pending.batchOff,missing?undefined:true);
    assert.equal(next.find(row=>row.status==='drafting').drafts.pairSelection.batchOff,missing?undefined:true);
  }
});
test('B detaching an adopted session removes pending review batches from the old library',()=>{
  const sessions=fixture().app.TACreationSessions;
  const saved=sessions.create({kind:'pair-refine',status:'adopted',messages:[
    {kind:'pending',batchOff:true,batch:{snapshot:{groups:[{entryIds:[0]}]}},plans:[]},{kind:'note',text:'Keep'}]});
  assert.ok(saved.messages[0].batch);
  assert.equal(saved.messages[0].batchOff,true);
  sessions.detach(saved,'new-library');
  assert.equal(Object.hasOwn(saved.messages[0],'batchOff'),false);
  assert.equal(Object.hasOwn(saved.messages[0],'batch'),false);
  assert.equal(saved.messages[1].text,'Keep');
});
test('B a paused plan and its failed split can each resume with a different profile',async()=>{
  const f=twoWriters(),a=review(f);
  f.answers.push({summary:'Review',groups:[group('description'),group('scenario','first_mes')]});
  await a.plan();
  const second=a.p.batch.snapshot.groups[1];
  f.answers.push(async()=>{
    await a.act('pause');return reply(report('description'));
  });
  await a.act('confirm');
  assert.equal(a.p.batch.snapshot.status,'paused');
  a.p.profileId='b';
  f.answers.push(()=>reply('{"suggestions":[','length',4096));
  await a.act('resume');assert.equal(a.p.batch.snapshot.status,'failed');
  a.p.profileId='default';
  f.answers.push(report('scenario'),report('first_mes'));
  await a.act('split',second.id);
  assert.equal(a.p.batch.snapshot.status,'completed',JSON.stringify(f.alerts));
  assert.deepEqual(a.profiles,['default','default','b','default']);
  assert.deepEqual(f.requests.map(r=>r.model),['writer','writer','writer-b','writer','writer']);
  assert.deepEqual(payloads(f).slice(3).map(p=>p.writeScope.cardFields),[['scenario'],['first_mes']]);
  const limit=f.model.outputBudget('pair-review','default').safeOutputTokens;
  assert.deepEqual(payloads(f).slice(3).map(p=>p.batch.safeOutputTokens),[limit,limit]);
  assert.equal(a.s.plans[0].operations.length,3);
});
test('C world batches save complete prefixes, halve 4 to 2 to 1, then resume after a cold restart',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),cut(1),cut(0),cut(0));
  const outcome=await a.run();
  assert.equal(outcome.paused,true,JSON.stringify(outcome));
  assert.deepEqual(payloads(f).slice(1).map(v=>v.worldBatch.count),[4,2,1]);
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].result.world.entries.length,1);
  const saved=copy(a.s),first=saved.plans[0].operations[0].value.entries[0];
  first.content='My manual paragraph';first.locked=true;saved.plans[0].lockedEntryIds=[first.id];
  saved.adaptive.world.length='standard';
  const b=creation(f,'world',{},saved);assert.equal(f.requests.length,4);
  f.answers.push(full,full,full);
  const result=await b.run();assert.deepEqual(copy(result.issues),[]);
  assert.equal(f.writes.length,4);assert.deepEqual(payloads(f).slice(4).map(v=>v.worldBatch.count),[1,2,2]);
  const final=f.writes.at(-1).operations[0].value;
  assert.equal(final.entries.length,6);assert.deepEqual(final.entries[0],first);
  for(const sent of payloads(f).slice(2)){
    assert.ok(sent.append.existing.length);assert.doesNotMatch(JSON.stringify(sent),/My manual paragraph|Passage Port/);
  }
});
test('C a four-pass card retains earlier text on invalid fields and writes each successful pass before continuing',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:3,includeInstructions:true});
  f.answers.push({character:{name:'Pilot',description:'Body.'}},{character:{name:'Wrong',first_mes:'Ignored'}});
  const failure=await a.run();
  assert.equal(failure.issues.length,1);assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].operations[0].value.name,'Pilot');
  const b=creation(f,'character',{},copy(a.s));
  f.answers.push({character:{first_mes:'Hello',mes_example:'Wave'}},{character:{alternate_greetings:['A','B']}},
    {character:{alternate_greetings:['C']}},{character:{system_prompt:'Guide',post_history_instructions:'Close'}});
  const ok=await b.run();
  assert.deepEqual(copy(ok.issues),[]);assert.equal(f.writes.length,5);
  assert.deepEqual(payloads(f).map(v=>v.characterPass.pass),[1,2,2,3,3,4]);
  assert.deepEqual(payloads(f).at(-1).currentDraft.alternate_greetings,['A','B','C']);
  const card=f.writes.at(-1).result.character;
  assert.equal(card.name,'Pilot');assert.equal(card.first_mes,'Hello');assert.equal(card.system_prompt,'Guide');
  assert.equal(new Set(f.writes.map(p=>p.operations[0].value.id)).size,1);
});
for(const kind of ['world','character'])test('C completed '+kind+' batches accept a real revision and a new brief without reviving the cursor',async()=>{
  const f=fixture(),world=kind==='world';
  const a=creation(f,kind,world?{count:6,length:'short'}:{alternateCount:2,includeInstructions:true});
  if(world)f.answers.push(outline(6),full,full);
  else f.answers.push({character:{name:'Pilot'}},{character:{first_mes:'Hello'}},
    {character:{alternate_greetings:['A','B']}},{character:{system_prompt:'Guide'}});
  assert.deepEqual(copy((await a.run()).issues),[]);
  const before=f.writes.at(-1),completed=copy(a.s);
  assert.equal(before.adaptive.done,true);
  if(world)assert.equal(before.result.world.entries.length,6);
  else assert.deepEqual(payloads(f).map(p=>p.characterPass.pass),[1,2,3,4]);
  const revision=name=>({[kind]:{...before.result[kind],name}});
  const b=creation(f,kind,{},completed);
  b.host.instruction='Change the name';
  const count=f.requests.length;
  f.answers.push(revision('Renamed'));
  assert.deepEqual(copy((await b.run()).delivered),[kind]);
  assert.equal(f.requests.length,count+1);
  assert.equal(payloads(f).at(-1).instruction,b.host.instruction);
  assert.equal(payloads(f).at(-1).currentDraft.name,before.result[kind].name);
  assert.equal(f.writes.at(-1).operations[0].value.name,'Renamed');
  assert.equal(b.s.adaptive[kind].progress,undefined);
  assert.equal(b.s.plans[0].adaptive,undefined);
  for(const state of [copy(a.s),copy(b.s)]){
    const c=creation(f,kind,{},state),sent=f.requests.length;
    c.host.inputs.brief='New brief';f.answers.push(revision('New brief'));
    assert.deepEqual(copy((await c.run()).delivered),[kind]);
    assert.equal(f.requests.length,sent+1);
    assert.equal(payloads(f).at(-1).brief,'New brief');
    assert.equal(f.writes.at(-1).result[kind].name,'New brief');
    assert.equal(f.writes.at(-1).adaptive,undefined);
    assert.equal(c.s.adaptive[kind].progress,undefined);
  }
});
test('C a directed revision of a paused draft preserves the checkpoint on error and clears it on delivery',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:0});
  f.answers.push({character:{name:'Pilot'}},{character:{name:'Wrong pass'}});
  assert.equal((await a.run()).issues.length,1);
  const before=copy(a.s.adaptive.character.progress);
  a.host.instruction='Revise the skeleton';
  f.answers.push({character:{}});
  assert.equal((await a.run()).issues.length,1);
  assert.deepEqual(copy(a.s.adaptive.character.progress),before);
  f.answers.push({character:{name:'Captain'}});
  assert.deepEqual(copy((await a.run()).delivered),['character']);
  assert.equal(a.s.plans[0].result.character.name,'Captain');
  assert.equal(a.s.adaptive.character.progress,undefined);
});
test('C a failed disk write blocks all further requests, and ordinary creation still uses one call',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:1});
  f.app.TAStudioDrafts.keep=async()=>{throw Error('Disk full');};
  f.answers.push({character:{name:'Pilot'}});
  const result=await a.run();
  assert.equal(result.issues[0].reason,'Disk full');assert.equal(f.requests.length,1);assert.equal(a.s.plans.length,0);
  f.answers.push({character:{name:'Ordinary'}});
  assert.equal((await f.model.runTask('create:character',{brief:'one'})).character.name,'Ordinary');
  assert.equal(payloads(f)[1].characterPass,undefined);
});
test('C converting a short single response saves its complete entries before requesting the missing titles',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'deep'});
  f.answers.push(()=>reply('{"world":{"name":"Harbor","entries":['+JSON.stringify(entry('Earlier'))+',{"comment":"Cut','length',8192));
  await assert.rejects(f.model.runTask('create:world',{brief:'Harbor'},{workBatch:'draft-0',collectWorks:true}),{code:'incomplete-output'});
  a.s.adaptive.world.fromId=f.model.history().at(-1).id;
  f.answers.push(input=>{
    assert.equal(f.writes.length,1);assert.equal(input.worldOutline.count,5);
    assert.equal(input.worldOutline.offset,1);
    assert.deepEqual(input.worldOutline.existing,['Earlier']);
    return reply(outline(5));
  },...Array(5).fill(full));
  const result=await a.run();
  assert.deepEqual(copy(result.issues),[]);assert.equal(f.writes.length,6);
  assert.ok(payloads(f).slice(2).every(row=>row.worldBatch.count===1));
  assert.equal(f.writes.at(-1).result.world.entries[0].comment,'Earlier');
});
for(const [count,saved,pages] of [[6,4,[[4,2]]],[20,4,[[4,12],[16,4]]],[60,0,[[0,12],[12,12],[24,12],[36,12],[48,12]]]]){
  test('Release R5 world outline starts after '+saved+' saved entries and reaches '+count+' without repeating titles',async()=>{
    const f=fixture(),a=creation(f,'world',{count,length:'short'}),titles=outline(count).rows;
    if(saved){
      const prefix=titles.slice(0,saved).map(entry);
      f.answers.push(()=>reply('{"world":{"name":"Harbor","entries":['+prefix.map(e=>JSON.stringify(e)).join(',')+',{"comment":"Cut','length',8192));
      await assert.rejects(f.model.runTask('create:world',{brief:'Harbor'},{workBatch:'draft-0',collectWorks:true}),{code:'incomplete-output'});
      a.s.adaptive.world.fromId=f.model.history().at(-1).id;
    }
    const page=({worldOutline:{offset,count}})=>reply({name:'Harbor',rows:titles.slice(offset,offset+count)});
    f.answers.push(...pages.map(()=>page),...Array(Math.ceil((count-saved)/4)).fill(full));
    const result=await a.run(),calls=payloads(f);
    const outlines=calls.filter(c=>c.worldOutline).map(c=>c.worldOutline);
    assert.deepEqual(outlines.map(p=>[p.offset,p.count]),pages);
    for(const p of outlines)assert.deepEqual(p.existing,titles.slice(0,p.offset));
    assert.deepEqual(copy(result.issues),[]);
    assert.equal(calls.find(c=>c.worldBatch).worldBatch.offset,0);
    assert.deepEqual(copy(a.s.plans[0].result.world.entries.map(e=>e.comment)),titles);
    if(count===6){
      deleteFirst(f,a);
      f.answers.push({name:'Harbor',rows:[title(6)]},full);
      await controls(f,a).action('refill').onclick();
      const [{worldOutline},append]=payloads(f).slice(calls.length);
      assert.deepEqual([worldOutline.offset,worldOutline.count,worldOutline.existing],[5,1,titles.slice(1)]);
      assert.deepEqual(append.worldBatch.titles,[title(6)]);
      assert.deepEqual(copy(a.s.plans[0].result.world.entries.map(e=>e.comment)),outline(7).rows.slice(1));
    }
  });
}
test('Release R5 the world outline prompt forbids reusing existing titles',()=>{
  const {app}=fixture();
  const prompt=app.NIJANAI.prompt('create:world',{worldOutline:{offset:4,count:2,existing:outline(4).rows}});
  assert.match(prompt,/worldOutline\.existing.*严禁重复/);
  assert.match(prompt,/rows 数量须恰好等于 worldOutline\.count/);
});
test('C pausing during an append checkpoints it once, and a later abort cannot deliver a late response',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'standard'});
  f.answers.push(outline(6),input=>{a.s.adaptive.world.progress.status='paused';return full(input);});
  assert.equal((await a.run()).paused,true);assert.equal(f.requests.length,2);assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].adaptive.cursor,2);
  const b=creation(f,'world',{},copy(a.s));
  f.answers.push((input,signal)=>{
    b.controller.abort();
    assert.equal(signal.aborted,true);
    return full(input);
  });
  await b.run();assert.equal(f.writes.length,1);
  assert.equal(b.s.plans[0].result.world.entries.length,2);
});
test('C pausing during a zero-entry truncation persists the reduced next request across reload',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),input=>{
    a.s.adaptive.world.progress.status='paused';a.host.persist();
    return cut(0,8192)(input);
  });
  assert.equal((await a.run()).paused,true);
  const saved=a.checkpoints.at(-1),progress=saved.adaptive.world.progress;
  assert.equal(progress.size,4);assert.equal(progress.cut,true);assert.equal(progress.cursor,0);
  assert.equal(progress.status,'paused');assert.equal(f.writes.length,0);
  const b=creation(f,'world',{},saved);
  f.answers.push(full,full,full);
  assert.deepEqual(copy((await b.run()).issues),[]);
  assert.deepEqual(payloads(f).slice(1).map(p=>p.worldBatch.count),[4,2,3,1]);
  assert.equal(f.writes.at(-1).result.world.entries.length,6);
});
test('C skipping a failed last pass waits for validation and durably completes the same draft',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:0,includeInstructions:true});
  f.answers.push({character:{name:'Pilot'}},{character:{first_mes:'Hello'}},{character:{name:'Wrong pass'}});
  assert.equal((await a.run()).issues.length,1);
  const before=copy(a.s.plans[0]),nodes=[];
  f.app.document={createElement(){
    const el={dataset:{},append(){},setAttribute(){},add(){}};
    nodes.push(el);return el;
  }};
  f.app.Option=class {};
  const stage={querySelector:()=>({parentElement:{before(){}}})};
  let args;
  f.app.TACreationAdaptive.mount(stage,a.s,{generateCreation(...values){args=values;return false;}});
  const skip=nodes.find(el=>el.dataset.createBatchAction==='skip');
  assert.equal(await skip.onclick(),false);
  assert.equal(a.s.adaptive.character.progress.cursor,2);
  assert.deepEqual(args.slice(4),['character',true]);
  const b=creation(f,'character',{},copy(a.s));
  b.host.resumeKind=args[4];b.host.skip=args[5];
  const keep=f.app.TAStudioDrafts.keep;
  f.app.TAStudioDrafts.keep=async()=>{throw Error('Disk full');};
  assert.equal((await b.run()).issues[0].reason,'Disk full');
  assert.equal(b.s.adaptive.character.progress.cursor,2);
  assert.deepEqual(copy(b.s.plans[0]),before);
  f.app.TAStudioDrafts.keep=keep;
  assert.deepEqual(copy((await b.run()).delivered),['character']);
  assert.equal(f.requests.length,3);assert.equal(f.writes.length,3);
  const final=f.writes.at(-1);
  assert.equal(final.id,before.id);assert.deepEqual(final.operations,before.operations);
  assert.equal(final.adaptive.cursor,3);assert.equal(final.adaptive.done,true);
  assert.equal(final.adaptive.status,'completed');assert.ok(final.adaptive.step>before.adaptive.step);
  const cold=copy(a.s);cold.plans=[final];
  f.app.TACreationAdaptive.mount(stage,cold,{});
  assert.equal(cold.adaptive.character.progress.done,true);
  assert.equal(f.requests.length,3);
});
test('C world outlines reject title collisions before writing within a page, across pages and against existing entries',async()=>{
  for(const mode of ['page','pages','existing']){
    const f=fixture(),a=creation(f,'world',{count:mode==='pages'?13:6,length:'short'});
    const first=outline(mode==='pages'?12:6);
    if(mode==='page'){
      first.rows[1]='  PORT 0 ';f.answers.push(first);
    }else if(mode==='pages'){
      f.answers.push(first,{name:'Harbor',rows:['  PORT 0 ']});
    }else{
      f.answers.push(()=>reply('{"world":{"name":"Harbor","entries":['+JSON.stringify(entry('PORT 0'))+',{"comment":"Cut','length',8192));
      await assert.rejects(f.model.runTask('create:world',{brief:'Harbor'},{workBatch:'draft-0',collectWorks:true}),{code:'incomplete-output'});
      a.s.adaptive.world.fromId=f.model.history().at(-1).id;
      f.answers.push(outline(5));
    }
    assert.equal((await a.run()).issues.length,1,mode);
    assert.equal(f.requests.length,mode==='page'?1:2,mode);
    assert.ok(payloads(f).every(input=>!input.worldBatch),mode);
    assert.equal(a.s.adaptive.world.progress.rows.length,mode==='pages'?12:0,mode);
    assert.equal(f.writes.length,mode==='existing'?1:0,mode);
  }
});
test('C a concurrent manual edit or lock stops a late pass and preserves the saved skeleton',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:3,includeInstructions:true});
  f.answers.push({character:{name:'Pilot',description:'Body.'}},()=>{
    const draft=a.s.plans[0];
    draft.lockedFields=['first_mes'];draft.operations[0].value.first_mes='Handwritten.';
    return reply({character:{first_mes:'Model.'}});
  });
  assert.equal((await a.run()).issues.length,1);assert.equal(f.requests.length,2);
  assert.equal(a.s.plans[0].operations[0].value.first_mes,'Handwritten.');assert.equal(f.writes.length,1);
});
test('C a masked earlier pass is a stable prefix and the current pass stays in the dynamic tail',async()=>{
  const f=fixture({protocol:'anthropic'}),secret='LOCAL WORDS';
  const doc={...f.app.TAWritingReferences.fromText('Source',secret),id:0,edition:'e'};
  const selection=f.app.TAWorldBlueprint.selectDocument(doc,'verbatim');
  f.answers.push({content:[{type:'text',text:'{"character":{"first_mes":"Hello"}}'}],stop_reason:'end_turn'});
  await f.model.runTask('create:character',{brief:'Ship',currentDraft:{name:'Pilot',description:secret+'海'.repeat(2000)},
    characterPass:{pass:2,fields:['first_mes','mes_example'],outputCap:8192}},{writingSelections:[selection]});
  const blocks=f.requests[0].messages[0].content;
  assert.equal(blocks[0].cache_control.type,'ephemeral');
  assert.match(blocks[0].text,/currentDraft.*QV_PIN/);assert.doesNotMatch(JSON.stringify(blocks),/LOCAL WORDS/);
  assert.match(blocks[1].text,/characterPass/);assert.equal(blocks[1].cache_control,undefined);
});
test('D observed budget is transient, resets on model change, and all new copy has matching variables in six languages',async()=>{
  const f=fixture(),before=f.storage.get('nijan-model');
  f.answers.push(()=>reply('{"character":{"name":"Cut','length',6000));
  await assert.rejects(f.model.runTask('create:character',{brief:'one'}),{code:'incomplete-output'});
  assert.equal(f.model.outputBudget('pair-review').source,'observed');
  assert.equal(f.storage.get('nijan-model'),before);
  f.model.save({model:'other'});assert.equal(f.model.observedOutputLimit(),0);
  for(const key of ['bp.bytes','bp.cache','bp.options','bp.partial','回到蓝图工作台','继续续写','分批规划精修','pair.batchFilter',
    'pair.batchHint','pair.batchCost','折半拆批重试','分阶段创作角色卡','分批创作世界书','重试本阶段','转为 AIMD 分批续写',
    'model.batchBudget','model.observedPeak','本会话实测上限','adaptive.progressActual','adaptive.refill','重试保存会话',
    '分批断点与草稿不符或已损坏。请清除断点后再试，已有稿件会保留。']){
    const row=f.languages[key],vars=text=>text.match(/\{\w+\}/g)?.sort() || [];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(row?.[lang]?.trim(),key+'/'+lang);
      assert.deepEqual(vars(row[lang]),vars(row.zh),key+'/'+lang);
    }
  }
});

test('Release R1 an unmetered 10-token cut can neither cap the wire nor override a measured 1024-token stop',async()=>{
  const f=fixture({reasoningEffort:'none'}),{model,app,lib}=f;
  const stop=async(text,usage)=>{
    f.answers.push(()=>reply('{"character":{"name":"'+text,'length',usage));
    await assert.rejects(model.runTask('create:character',{brief:'Sample'}),{code:'incomplete-output'});
  };
  await stop('cut');
  assert.deepEqual(copy(model.observedOutput()),{kind:'estimated',tokens:10,estimated:10,measured:0});
  const budget=model.outputBudget('create:world');
  assert.equal(budget.source,'estimated');assert.equal(budget.safeOutputTokens,2048);
  assert.equal(budget.effectiveMaxOutput,2048);assert.equal(budget.wireMaxOutput,65536);
  assert.equal(model.outputBudget('create:world',undefined,{measuredOnly:true}).effectiveMaxOutput,65536);
  const bp=app.TAWorldBlueprint,p=bp.project({rows:[{id:0,comment:'Slot'}]});
  f.answers.push({rows:[{category:'Bay',comment:'Dock',keys:['Bell'],constant:false,position:'at_depth',
    depth:1,order:0,length:'short',summary:'Tide'}]});
  await bp.outline(p,lib);assert.equal(p.rows[0].comment,'Dock');
  const a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),...Array(6).fill(full));
  assert.deepEqual(copy((await a.run()).issues),[]);
  const sent=payloads(f);
  assert.equal(a.s.plans[0].operations[0].value.entries.length,6);
  for(const [i,{worldBatch}] of sent.entries())if(worldBatch){
    assert.equal(worldBatch.outputCap,16384);
    assert.equal(worldBatch.safeOutputTokens,2048);
    assert.equal(f.requests[i].max_completion_tokens ?? f.requests[i].max_tokens,16384);
  }
  assert.ok(sent.some(input=>input.worldBatch));f.answers.length=0;
  await stop('metered',1024);await stop('波'.repeat(8000));
  const info=model.observedOutput();
  assert.equal(info.kind,'measured');assert.equal(info.measured,1024);assert.equal(info.estimated,11210);
  assert.equal(model.observedOutputLimit(),1024);
  const hard=model.outputBudget('pair-review');
  assert.equal(hard.effectiveMaxOutput,1024);assert.equal(hard.wireMaxOutput,1024);assert.equal(hard.source,'observed');
  assert.equal(app.TAPairBatchPanel.wants({},{card:{id:0,description:'界'.repeat(1200)}}),true);
  f.answers.push({content:'A short scene.'});
  await bp.queue(p,()=>lib).run();
  assert.equal(p.rows[0].content,'A short scene.');
  assert.equal(f.requests.at(-1).max_completion_tokens,1024);
});

test('Release R1 a manual rename consumes a future title and only the missing outline slot is replaced',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),input=>{a.s.adaptive.world.progress.status='paused';return full(input);});
  assert.equal((await a.run()).paused,true);
  const plan=a.s.plans[0],result=copy(plan.result);
  assert.equal(result.world.entries.length,4);
  Object.assign(result.world.entries[0],{comment:'PORT 4',content:'My own dock'});
  a.s.plans[0]=f.app.NIJANCreation.editDraft(f.lib,plan,result);
  f.answers.push({name:'Harbor',rows:[title(6)]},full);
  assert.deepEqual(copy((await a.run()).issues),[]);
  const [refill,append]=payloads(f).slice(2);
  assert.equal(refill.worldOutline.count,1);assert.equal(refill.worldOutline.offset,5);
  assert.ok(refill.worldOutline.existing.includes('PORT 4'));
  assert.deepEqual(refill.worldOutline.existing,['PORT 4',title(1),title(2),title(3),title(0),title(5)]);
  assert.deepEqual(append.worldBatch.titles,[title(5),title(6)]);
  const saved=a.s.plans[0],entries=saved.operations[0].value.entries;
  assert.deepEqual(copy(entries.map(e=>e.comment)),['PORT 4',title(1),title(2),title(3),title(5),title(6)]);
  assert.equal(entries[0].content,'My own dock');assert.equal(saved.adaptive.cursor,entries.length);
  assert.equal(saved.adaptive.status,'completed');
});

test('Release R1 a partial append only advances by actual saved entries and pauses',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  const api=f.app.NIJANCreation,append=api.appendWorld;
  api.appendWorld=(lib,plan,result,receipt)=>append(lib,plan,{world:{...result.world,entries:result.world.entries.slice(0,1)}},receipt);
  f.answers.push(outline(6),full,full);
  assert.equal((await a.run()).paused,true);
  const saved=a.s.plans[0];
  assert.equal(saved.operations[0].value.entries.length,5);assert.equal(saved.adaptive.cursor,5);
  assert.equal(saved.adaptive.status,'paused');assert.equal(a.s.adaptive.world.progress.done,false);
  api.appendWorld=append;f.answers.push(full);await a.run();
  assert.deepEqual(payloads(f).at(-1).worldBatch.titles,[title(5)]);
  assert.equal(a.s.plans[0].operations[0].value.entries.length,6);
});

test('Release R1 a legacy session with no draft cursor blocks replacement until explicit revision',async()=>{
  const f=fixture(),a=creation(f,'character',{alternateCount:0});
  f.answers.push({character:{name:'Pilot'}},{character:{name:'Wrong pass'}});
  assert.equal((await a.run()).issues.length,1);
  const state=copy(a.s);delete state.plans[0].adaptive;
  const before=copy(state),b=creation(f,'character',{},state);
  await assert.rejects(b.run(),/no batch checkpoint/);
  assert.equal(f.requests.length,2);assert.deepEqual(copy(b.s),before);
  b.host.instruction='Rename to Captain';f.answers.push({character:{name:'Captain'}});
  assert.deepEqual(copy((await b.run()).delivered),['character']);
  assert.equal(b.s.plans[0].result.character.name,'Captain');
  assert.equal(b.s.adaptive.character.progress,undefined);
});

test('Release R1 changed instructions block confirm, resume and retry even through direct action calls',async()=>{
  const f=fixture(),a=review(f);
  f.answers.push({summary:'Polish',groups:[group('description'),group('scenario')]});
  await a.plan();
  const stale=async(action,id)=>{
    const count=f.requests.length,before=copy(a.p.batch);
    a.p.note='Only revise the scenario';await a.act(action,id);
    assert.equal(f.requests.length,count);assert.deepEqual(copy(a.p.batch),before);
    assert.match(f.alerts.at(-1),/instructions changed/);
    a.p.note='  Polish  ';
  };
  await stale('confirm');
  f.answers.push(async()=>{await a.act('pause');return reply(report('description'));});
  await a.act('confirm');assert.equal(a.p.batch.snapshot.status,'paused');
  await stale('resume');
  f.answers.push(()=>reply('{"suggestions":[','length',8192));await a.act('resume');
  assert.equal(a.p.batch.snapshot.status,'failed');
  const id=a.p.batch.snapshot.groups[1].id;
  await stale('retry',id);
  f.answers.push(report('scenario'));await a.act('retry',id);assert.equal(a.p.batch.snapshot.status,'completed');
  assert.ok(payloads(f).slice(1).every(p=>p.instruction==='Polish'));
});

test('Release R1 checkpoints exclude pin text and connection data while the author keeps the local draft',async()=>{
  const f=fixture(),{app}=f,pin='The author keeps this entire private passage offline.';
  const doc={...app.TAWritingReferences.fromText('Local',pin),id:0,edition:'A'};
  const selected=[app.TAWorldBlueprint.selectDocument(doc,'verbatim')];
  const writingReferences=app.TAWritingSourceSession.request(selected);
  const a=creation(f,'character',{alternateCount:0});
  a.host.inputs.writingSelections=selected;
  const context=a.options.contextFor;
  a.options.contextFor=()=>({...context(),writingReferences});
  f.answers.push({character:{name:'Pilot',description:'[[QV_PIN:1]]'}},{character:{first_mes:'Hello'}});
  assert.deepEqual(copy((await a.run()).issues),[]);
  assert.equal(a.s.plans[0].operations[0].value.description,pin);
  assert.equal(payloads(f)[1].currentDraft.description,'[[QV_PIN:1]]');
  const b=review(f);
  b.s.writingSelections=selected;b.ctx.writingReferences=writingReferences;
  f.answers.push({summary:'Plan',groups:[group('scenario')]},report('scenario'));
  await b.plan();await b.act('confirm');assert.equal(b.p.batch.snapshot.status,'completed');
  const captured=JSON.stringify([f.requests,a.checkpoints.map(s=>s.adaptive),f.writes.map(p=>p.adaptive),b.p.batch]);
  assert.ok(!captured.includes(pin));assert.doesNotMatch(captured,/offline-only|data:image|apiKey|authorization/i);
});

function controls(f,a){
  const nodes=[];
  f.app.document={createElement(){
    const node={dataset:{},children:[],append(...items){this.children.push(...items);},setAttribute(){},add(){},
      replaceChildren(){this.children=[];},querySelector(selector){
        if(selector==='[data-profile-id]')return this.children.find(child=>child.dataset.profileId!==undefined);
      }};
    nodes.push(node);return node;
  }};
  f.app.Option=class {};
  f.app.TACreationAdaptive.mount({querySelector:()=>({parentElement:{before(){}}})},a.s,
    {...a.host,generateCreation:async(_note,_plan,_count,_retry,resumeKind,skip)=>{
      Object.assign(a.host,{resumeKind,skip});
      try{return await a.run();}finally{delete a.host.skip;delete a.host.resumeKind;}
    }});
  return {action:name=>nodes.find(n=>n.dataset.createBatchAction===name),profile:nodes.find(n=>n.dataset.profileId!==undefined),
    text:nodes.map(n=>n.textContent).join(' ')};
}
function backupState(f,s,includeSessions){
  const {creationBatchId,adaptive}=s;
  const drafts=s.plans.map(plan=>({time:1,plan})),packet={drafts,records:[],versions:[],limits:[]};
  if(includeSessions)packet.creationSessions=[f.app.TACreationSessions.create({drafts:{creationBatchId,adaptive}})];
  return packet;
}
function backup(f,s){
  for(const include of [false,true]){
    const result=f.app.TAWorkBackup.normalize(backupState(f,s,include));
    assert.equal(result.drafts.length,s.plans.length);
  }
}
test('Release R2 a corrupt draft alone blocks ordinary generation until a successful explicit clear',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),cut(1),cut(0),cut(0));await a.run();
  const keep=f.app.TAStudioDrafts.keep;
  for(const patch of [{batchId:'old'},{planId:'old'},{cursor:-1},{rows:null},{settings:{}},{status:'completed'},{step:62},
    {rows:['data:image/png;base64,AA']}]){
    const s=copy(a.s),b=creation(f,'world',{},s);
    Object.assign(s.plans[0].adaptive,patch);delete s.adaptive;
    await assert.rejects(b.run(),/checkpoint/);
    const clear=controls(f,b).action('clear');
    assert.ok(clear);assert.equal(f.requests.length,4);
    const before=copy(s);
    f.app.TAStudioDrafts.keep=async()=>{throw Error('Disk full');};
    await clear.onclick();
    assert.deepEqual(copy(s),before);assert.equal(f.alerts.at(-1),'Disk full');
    f.app.TAStudioDrafts.keep=keep;
    await clear.onclick();
    assert.equal(f.writes.at(-1).adaptive,undefined);
    assert.equal(s.plans[0].adaptive,undefined);assert.equal(s.adaptive.world.progress,undefined);
    assert.deepEqual(copy(s.plans[0].operations),before.plans[0].operations);
    backup(f,s);
  }
});

for(const kind of ['world','character'])test('Release R2 a failed terminal '+kind+' session write retries storage only',async()=>{
  const f=fixture(),world=kind==='world';
  const a=creation(f,kind,world?{count:6,length:'short'}:{alternateCount:0,includeInstructions:true});
  if(world)f.answers.push(outline(6),full,full);
  else f.answers.push({character:{name:'Pilot'}},{character:{first_mes:'Hello'}},{character:{system_prompt:'Guide'}});
  const persist=a.host.persist;
  let offline=true;
  a.host.persist=()=>{
    if(a.s.adaptive[kind].progress?.done && offline){
      if(world)return false;
      throw Error('Disk full');
    }
    return persist();
  };
  assert.equal((await a.run()).issues.length,1);
  const plan=a.s.plans[0],progress=a.s.adaptive[kind].progress;
  assert.equal(progress.done,true);assert.equal(progress.status,'completed');
  assert.equal(plan.adaptive.status,'completed');assert.ok(progress.error);backup(f,a.s);
  await controls(f,a).action('retry-save').onclick();
  assert.ok(a.s.adaptive[kind].progress.error);
  offline=false;
  const stale=controls(f,a).action('retry-save');plan.adaptive.step++;
  const count=a.checkpoints.length;
  await stale.onclick();assert.equal(a.checkpoints.length,count);
  plan.adaptive.step--;
  await controls(f,a).action('retry-save').onclick();
  assert.equal(a.checkpoints.at(-1).adaptive[kind].progress.error,undefined);
  assert.equal(controls(f,a).action('retry-save'),undefined);backup(f,a.s);
  const cold=creation(f,kind,{},copy(a.s));
  Object.assign(cold.s.adaptive[kind].progress,{status:'failed',error:'old failure'});
  controls(f,cold);
  assert.deepEqual(copy(cold.s.adaptive[kind].progress),copy(plan.adaptive));
  backup(f,cold.s);assert.equal(f.requests.length,3);assert.equal(f.writes.length,world?2:3);
});

test('Release R2 deletion leaves planned titles intact, explicit refill saves before requesting only the gap',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),input=>{a.s.adaptive.world.progress.status='paused';return full(input);});
  assert.equal((await a.run()).paused,true);
  const first=a.s.plans[0],entryId=first.operations[0].value.entries[0].id;
  a.s.plans[0]=f.app.NIJANCreation.changeDraft(first,{remove:true,entryId});
  const b=creation(f,'world',{},copy(a.s));
  const actual=(done,n)=>f.app.TAUI.t('adaptive.progressActual',{phase:f.app.TAUI.t(done===6?'已完成':'已暂停'),done,total:6,actual:n});
  assert.ok(controls(f,b).text.includes(actual(4,3)));assert.ok(controls(f,b).action('refill'));backup(f,b.s);
  f.answers.push(full);await b.run();
  assert.deepEqual(payloads(f).at(-1).worldBatch.titles,[title(4),title(5)]);
  assert.ok(controls(f,b).text.includes(actual(6,5)));backup(f,b.s);
  b.s.plans[0].locked=true;assert.equal(controls(f,b).action('refill'),undefined);b.s.plans[0].locked=false;
  const before=copy(b.s),keep=f.app.TAStudioDrafts.keep;
  f.app.TAStudioDrafts.keep=async()=>{throw Error('Disk full');};
  await controls(f,b).action('refill').onclick();
  assert.equal(f.requests.length,3);assert.deepEqual(copy(b.s),before);assert.equal(f.alerts.at(-1),'Disk full');
  f.app.TAStudioDrafts.keep=keep;
  f.answers.push(input=>{
    assert.equal(input.worldOutline.count,1);assert.equal(input.worldOutline.offset,5);
    assert.deepEqual(input.worldOutline.existing,outline(6).rows.slice(1));
    assert.equal(f.writes.at(-1).adaptive.status,'paused');assert.equal(f.writes.at(-1).adaptive.cursor,5);
    backup(f,b.s);return reply({name:'Harbor',rows:[title(6)]});
  },full);
  await controls(f,b).action('refill').onclick();
  assert.equal(f.requests.length,5);assert.deepEqual(payloads(f).at(-1).worldBatch.titles,[title(6)]);
  assert.deepEqual(copy(b.s.plans[0].operations[0].value.entries.map(e=>e.comment)),outline(7).rows.slice(1));
  assert.equal(controls(f,b).action('refill'),undefined);backup(f,b.s);
});

test('Release R2 concurrent refill clicks, a late session switch and repeated refills respect the draft owner and step bound',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),full,full);await a.run();
  const plan=a.s.plans[0],progress=a.s.adaptive.world.progress;
  // A 60-entry book can already have used all 61 portable draft steps.
  plan.adaptive.step=progress.step=61;
  const removeFirst=()=>{
    const draft=a.s.plans[0],entryId=draft.operations[0].value.entries[0].id;
    a.s.plans[0]=f.app.NIJANCreation.changeDraft(draft,{remove:true,entryId});
  };
  for(const replacement of [6,7]){
    removeFirst();
    const refill=controls(f,a).action('refill');
    f.answers.push({name:'Harbor',rows:[title(replacement)]},full);
    await Promise.all([refill.onclick(),refill.onclick()]);
    const saved=a.s.plans[0];
    assert.equal(saved.adaptive.done,true);
    assert.equal(saved.operations[0].value.entries.at(-1).comment,title(replacement));
    assert.equal(saved.operations[0].value.entries.length,6);
    backup(f,a.s);
  }
  assert.equal(f.requests.length,7);
  removeFirst();
  const entered=Promise.withResolvers(),saved=Promise.withResolvers();
  a.host.persist=()=>{entered.resolve();return saved.promise;};
  const task=controls(f,a).action('refill').onclick();
  await entered.promise;
  a.s.creationBatchId='other';saved.resolve(true);await task;
  assert.equal(f.requests.length,7);
});

test('Release R3 a masked title echo is validated by index and never replaces a local title',async()=>{
  for(const echo of ['masked','original','wrong']){
    const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
    const doc={...f.app.TAWritingReferences.fromText('Local','0'),id:0,edition:'A'};
    a.host.inputs.writingSelections=[f.app.TAWorldBlueprint.selectDocument(doc,'verbatim')];
    f.answers.push(outline(6),input=>{
      const entries=input.worldBatch.titles.map(entry);
      if(echo==='original')entries[0].comment=title(0);
      if(echo==='wrong')entries[0].comment=title(1);
      return reply({world:{name:'Harbor',entries}});
    },full);
    const result=await a.run(),sent=payloads(f)[1].worldBatch;
    assert.equal(sent.titles[0],'Port [[QV_PIN:1]]');assert.equal(sent.offset,0);
    if(echo==='wrong'){
      assert.equal(result.issues.length,1);assert.equal(f.writes.length,0);continue;
    }
    assert.deepEqual(copy(result.issues),[]);
    const plan=a.s.plans[0],rows=plan.operations[0].value.entries;
    assert.deepEqual(copy(rows.map(r=>r.comment)),outline(6).rows);
    assert.equal(rows[0].locked,true);assert.equal(rows[0].content,'Passage Port 0');
    assert.deepEqual(copy(plan.adaptive.rows),outline(6).rows);backup(f,a.s);
  }
});

test('Release R3 a failed clear keeps the bad session retryable across reload without a second draft write',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),full,full);await a.run();
  for(const failure of ['return','throw']){
    const s=copy(a.s),draft=s.plans[0],opt=s.adaptive.world;
    for(const p of [draft.adaptive,opt.progress])Object.assign(p,{batchId:'old',planId:'old'});
    opt.fromId=0;
    const disk=copy(opt),b=creation(f,'world',{},s),writes=f.writes.length;
    b.host.persist=()=>{if(failure==='throw')throw Error('Disk full');return false;};
    await controls(f,b).action('clear').onclick();
    assert.equal(s.plans[0].adaptive,undefined);
    assert.deepEqual(opt,disk);assert.ok(controls(f,b).action('clear'));assert.ok(f.alerts.length);
    const cold=creation(f,'world',{},copy(s));
    cold.s.adaptive.world=disk;
    await assert.rejects(cold.run(),/checkpoint/);
    await controls(f,cold).action('clear').onclick();
    assert.equal(controls(f,cold).action('clear'),undefined);
    assert.equal(cold.checkpoints.at(-1).adaptive.world.progress,undefined);
    assert.equal(cold.s.adaptive.world.fromId,undefined);
    assert.deepEqual(cold.s.plans[0].operations,draft.operations);
    assert.equal(f.writes.length,writes+1);assert.equal(f.requests.length,3);backup(f,cold.s);
  }
});

test('Release R3 only a matching completed draft repairs an old session at the step ceiling',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),full,full);await a.run();
  a.s.plans[0].adaptive.step=a.s.adaptive.world.progress.step=61;
  for(const patch of [{status:'failed'},{status:'paused',cursor:5,done:false}]){
    const b=creation(f,'world',{},copy(a.s));
    Object.assign(b.s.adaptive.world.progress,patch);
    assert.equal(controls(f,b).action('clear'),undefined);
    assert.deepEqual(copy(b.s.adaptive.world.progress),copy(b.s.plans[0].adaptive));backup(f,b.s);
  }
  for(const patch of [{batchId:'old',done:false,status:'paused'},{planId:'old'},{rows:null},{}]){
    const b=creation(f,'world',{},copy(a.s));
    Object.assign(b.s.adaptive.world.progress,patch);
    if(!Object.keys(patch).length)delete b.s.plans[0].adaptive;
    assert.ok(controls(f,b).action('clear'));
    await assert.rejects(b.run(),/checkpoint/);
  }
  assert.equal(f.requests.length,3);
});

for(const count of [6,60])test('Release R3 refill writes just one missing entry at 4/'+count+' and persists the pause until explicit resume',async()=>{
  const f=fixture(),a=creation(f,'world',{count,length:'short'});
  for(let i=0;i<count;i+=12)f.answers.push({name:'Harbor',rows:outline(count).rows.slice(i,i+12)});
  f.answers.push(input=>{a.s.adaptive.world.progress.status='paused';return full(input);});
  assert.equal((await a.run()).paused,true);
  const plan=a.s.plans[0],entryId=plan.operations[0].value.entries[0].id;
  a.s.plans[0]=f.app.NIJANCreation.changeDraft(plan,{remove:true,entryId});
  const before=f.requests.length,refill=controls(f,a).action('refill');
  f.answers.push(full);
  await Promise.all([refill.onclick(),refill.onclick()]);
  assert.deepEqual(payloads(f).slice(before).map(r=>r.worldBatch?.titles),[[title(4)]]);
  const saved=a.checkpoints.at(-1),progress=saved.adaptive.world.progress;
  assert.equal(progress.status,'paused');assert.equal(progress.cursor,4);assert.equal(progress.target,count);
  assert.deepEqual(progress,saved.plans[0].adaptive);
  assert.equal(saved.plans[0].operations[0].value.entries.length,4);backup(f,saved);
  const b=creation(f,'world',{},copy(saved));
  assert.equal(controls(f,b).action('refill'),undefined);
  f.answers.push({name:'Harbor',rows:[title(count)]},...Array(count-4).fill(full));
  await controls(f,b).action('resume').onclick();
  const more=payloads(f).slice(before+1);
  assert.equal(more[0].worldOutline.count,1);assert.equal(more[0].worldOutline.offset,count-1);
  assert.deepEqual(more[0].worldOutline.existing,outline(count).rows.slice(1));
  assert.deepEqual(more.slice(1).flatMap(r=>r.worldBatch.titles),outline(count+1).rows.slice(5));
  assert.equal(b.s.adaptive.world.progress.status,'completed');
  assert.deepEqual(copy(b.s.plans[0].operations[0].value.entries.map(e=>e.comment)),outline(count+1).rows.slice(1));
  backup(f,b.s);
});

test('Release R3 refill from a failed run requests no more directory rows than its current gap',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),full,{world:{name:'Harbor',entries:[entry('Wrong')]}});
  assert.equal((await a.run()).issues.length,1);
  const plan=a.s.plans[0],entryId=plan.operations[0].value.entries[0].id;
  const progress=a.s.adaptive.world.progress;
  assert.equal(progress.status,'failed');
  progress.rows=progress.rows.slice(0,4);plan.adaptive.rows=progress.rows.slice();
  a.s.plans[0]=f.app.NIJANCreation.changeDraft(plan,{remove:true,entryId});
  f.answers.push({name:'Harbor',rows:[title(6)]},full);
  await controls(f,a).action('refill').onclick();
  assert.deepEqual(payloads(f).slice(3).map(r=>r.worldOutline?.count ?? r.worldBatch.titles),[1,[title(6)]]);
  assert.equal(progress.cursor,4);
  assert.equal(a.s.adaptive.world.progress.status,'paused');assert.equal(a.s.adaptive.world.progress.cursor,4);
  assert.equal(a.s.plans[0].operations[0].value.entries.length,4);backup(f,a.s);
});

const wrongTitle={world:{name:'Harbor',entries:[entry('Wrong')]}};
test('16.5B skipping a blocked world title saves the cursor first and refill restores the requested count',async()=>{
  const f=fixture(),a=creation(f,'world',{count:7,length:'short'});
  f.answers.push(outline(7),full,wrongTitle);
  assert.equal((await a.run()).issues.length,1);
  const before=copy(a.s.plans[0]),keep=f.app.TAStudioDrafts.keep;
  f.app.TAStudioDrafts.keep=async()=>{throw Error('No space');};
  const refused=await controls(f,a).action('skip').onclick();
  assert.equal(refused.issues[0].reason,'No space');
  assert.equal(a.s.adaptive.world.progress.cursor,4);assert.deepEqual(copy(a.s.plans[0]),before);
  assert.equal(f.requests.length,3);
  f.app.TAStudioDrafts.keep=keep;
  f.answers.push(input=>{
    assert.equal(f.writes.at(-1).adaptive.cursor,5);
    assert.deepEqual(input.worldBatch.titles,[title(5),title(6)]);
    return full(input);
  });
  await controls(f,a).action('skip').onclick();
  assert.equal(a.s.adaptive.world.progress.done,true);
  assert.deepEqual(a.s.plans[0].operations[0].value.entries.map(e=>e.comment).join('|'),
    [0,1,2,3,5,6].map(title).join('|'));
  backup(f,a.s);
  const b=creation(f,'world',{},copy(a.s));
  f.answers.push({name:'Harbor',rows:[title(4)]},full);
  await controls(f,b).action('refill').onclick();
  assert.equal(payloads(f).at(-2).worldOutline.count,1);
  assert.equal(b.s.adaptive.world.progress.cursor,7);assert.equal(b.s.adaptive.world.progress.done,true);
  assert.equal(b.s.plans[0].operations[0].value.entries.length,7);assert.equal(controls(f,b).action('refill'),undefined);
  assert.ok(f.writes.every(row=>row.adaptive.step<=61));backup(f,b.s);
});

test('16.5B skipping the last world title charges nothing and remains refillable at step 61',async()=>{
  const f=fixture(),a=creation(f,'world',{count:6,length:'deep'});
  f.answers.push(outline(6),full,full,full,full,full,wrongTitle);
  await a.run();
  a.s.adaptive.world.progress.step=a.s.plans[0].adaptive.step=61;
  await controls(f,a).action('skip').onclick();
  assert.equal(f.requests.length,7);assert.equal(a.s.plans[0].adaptive.step,61);
  assert.equal(a.s.plans[0].adaptive.done,true);assert.equal(a.s.plans[0].adaptive.cursor,6);
  assert.ok(controls(f,a).action('refill'));backup(f,a.s);
});

for(const action of ['retry-model','halve'])test('16.5B world '+action+' affects only the failed request and never persists a model override',async()=>{
  const f=twoWriters(),a=creation(f,'world',{count:10,length:'short'});
  a.s.profileId=a.host.profileId='default';
  f.answers.push(outline(10),full,wrongTitle);
  assert.equal((await a.run()).issues.length,1);
  assert.equal(a.s.adaptive.world.progress.size,4);
  const panel=controls(f,a);
  panel.profile.value='b';panel.profile.onchange();
  f.answers.push(full,full,...action==='halve'?[full]:[]);
  await panel.action(action).onclick();
  assert.deepEqual(f.requests.map(w=>w.model),['writer','writer','writer','writer-b','writer',...action==='halve'?['writer']:[]]);
  const sizes=payloads(f).slice(3).map(r=>r.worldBatch.count);
  assert.deepEqual(sizes,action==='halve'?[2,3,1]:[4,2]);
  assert.equal(a.s.adaptive.world.progress.done,true);
  assert.equal(a.s.profileId,'default');assert.equal(f.model.load().model,'writer');
  assert.doesNotMatch(JSON.stringify(a.s.adaptive),/writer-b|profileId|offline-only/);
  backup(f,a.s);
});

function deleteFirst(f,a){
  const plan=a.s.plans[0],entryId=plan.operations[0].value.entries[0].id;
  a.s.plans[0]=f.app.NIJANCreation.changeDraft(plan,{remove:true,entryId});
}
async function failedRefill(f){
  const a=creation(f,'world',{count:6,length:'short'});
  f.answers.push(outline(6),input=>{a.s.adaptive.world.progress.status='paused';return full(input);});
  assert.equal((await a.run()).paused,true);
  deleteFirst(f,a);
  f.answers.push(wrongTitle);
  await controls(f,a).action('refill').onclick();
  assert.equal(a.s.adaptive.world.progress.status,'failed');
  assert.deepEqual(payloads(f).at(-1).worldBatch.titles,[title(4)]);
  return a;
}

for(const includeSessions of [false,true])test('Release R4 a failed refill keeps its limit through backup, sessions='+includeSessions,async()=>{
  const f=fixture(),a=await failedRefill(f),{TAFormats:formats}=f.app;
  const read=s=>formats.readBackup(copy(formats.backupOf(f.lib,backupState(f,s,includeSessions)))).workState;
  const state=read(a.s),plan=state.drafts[0].plan;
  assert.equal(plan.adaptive.stopAt,4);assert.equal(plan.adaptive.cursor,3);
  assert.equal(!!state.creationSessions,includeSessions);
  if(includeSessions)assert.equal(state.creationSessions[0].drafts.adaptive.world.progress.stopAt,4);
  const b=creation(f,'world',{},{creationBatchId:plan.batchId,plans:[plan],adaptive:state.creationSessions?.[0].drafts.adaptive});
  const before=f.requests.length;
  f.answers.push(full);
  await controls(f,b).action('resume').onclick();
  assert.deepEqual(payloads(f).slice(before).map(c=>c.worldBatch?.titles),[[title(4)]]);
  const p=b.s.adaptive.world.progress;
  assert.equal(p.status,'paused');assert.equal(p.cursor,4);assert.ok(!Object.hasOwn(p,'stopAt'));
  assert.deepEqual(copy(p),copy(b.s.plans[0].adaptive));
  assert.ok(!Object.hasOwn(read(b.s).drafts[0].plan.adaptive,'stopAt'));
  f.answers.push({name:'Harbor',rows:[title(6)]},full);
  await controls(f,b).action('resume').onclick();
  assert.equal(p.status,'completed');assert.equal(p.cursor,6);
  assert.deepEqual(copy(b.s.plans[0].operations[0].value.entries.map(e=>e.comment)),outline(7).rows.slice(1));
  backup(f,b.s);
});

test('Release R4 another deletion adds to the unfinished refill and a partial save consumes only its own row',async()=>{
  const f=fixture(),a=await failedRefill(f);
  deleteFirst(f,a);
  const before=f.requests.length;
  f.answers.push(cut(1),wrongTitle);
  await controls(f,a).action('refill').onclick();
  assert.deepEqual(payloads(f).slice(before).map(c=>c.worldBatch?.titles),[[title(4),title(5)],[title(5)]]);
  const run=a.s.adaptive.world.progress;
  assert.equal(run.status,'failed');assert.equal(run.cursor,3);assert.equal(run.stopAt,4);
  assert.equal(a.s.plans[0].adaptive.stopAt,4);backup(f,a.s);
  const b=creation(f,'world',{},copy(a.s));
  f.answers.push(full);
  await controls(f,b).action('resume').onclick();
  assert.deepEqual(payloads(f).slice(before+2).map(c=>c.worldBatch?.titles),[[title(5)]]);
  const saved=b.s.plans[0];
  assert.equal(saved.adaptive.status,'paused');assert.equal(saved.adaptive.cursor,4);
  assert.ok(!Object.hasOwn(saved.adaptive,'stopAt'));
  assert.deepEqual(copy(saved.operations[0].value.entries.map(e=>e.comment)),outline(6).rows.slice(2));
  assert.deepEqual(copy(b.s.adaptive.world.progress),copy(saved.adaptive));backup(f,b.s);
});

test('Release R4 an already reached boundary settles without a model request, even before the first draft',async()=>{
  const f=fixture(),a=await failedRefill(f),before=f.requests.length;
  for(const hasDraft of [false,true]){
    const s=copy(a.s),p=s.adaptive.world.progress;
    if(hasDraft)p.stopAt=s.plans[0].adaptive.stopAt=p.cursor;
    else{
      s.plans=[];delete p.planId;
      Object.assign(p,{cursor:0,step:0,rows:[],stopAt:0});
    }
    const b=creation(f,'world',{},s);
    const result=await controls(f,b).action('resume').onclick();
    assert.equal(result.paused,true);assert.equal(f.requests.length,before);
    assert.equal(p.status,'paused');assert.ok(!Object.hasOwn(p,'stopAt'));
    if(hasDraft)assert.deepEqual(copy(s.plans[0].adaptive),copy(p));
    backup(f,s);
  }
});

test('Release R4 the draft owns the refill boundary across a stale step-61 session and failed writes',async()=>{
  const f=fixture(),a=await failedRefill(f),keep=f.app.TAStudioDrafts.keep,before=f.requests.length;
  a.s.plans[0].adaptive.step=a.s.adaptive.world.progress.step=61;
  delete a.s.adaptive.world.progress.stopAt;
  const retry=controls(f,a).action('resume'),run=a.s.adaptive.world.progress;
  assert.equal(run.stopAt,4);
  f.app.TAStudioDrafts.keep=async()=>{throw Error('Disk full');};
  f.answers.push(full);await retry.onclick();
  assert.equal(run.status,'failed');assert.equal(run.cursor,3);assert.equal(run.stopAt,4);
  assert.equal(a.s.plans[0].adaptive.stopAt,4);
  f.app.TAStudioDrafts.keep=keep;
  const persist=a.host.persist;
  let failed=false;
  a.host.persist=()=>{
    if(!failed && run.cursor===4){failed=true;return false;}
    return persist();
  };
  f.answers.push(full);await controls(f,a).action('resume').onclick();
  assert.equal(failed,true);assert.equal(run.status,'paused');assert.equal(run.cursor,4);
  assert.ok(!Object.hasOwn(run,'stopAt') && !Object.hasOwn(a.s.plans[0].adaptive,'stopAt'));
  assert.deepEqual(payloads(f).slice(before).map(c=>c.worldBatch?.titles),[[title(4)],[title(4)]]);
  backup(f,a.s);
});

test('R5-P3-01 retry at step 61 saves only the matching paused session, without a new draft or model call',async()=>{
  const f=fixture(),a=await failedRefill(f),plan=a.s.plans[0],opt=a.s.adaptive.world;
  plan.adaptive.step=opt.progress.step=61;
  assert.equal(controls(f,a).action('retry-save'),undefined,'a model error still needs a normal retry');
  const requests=f.requests.length,writes=f.writes.length;
  a.host.persist=()=>false;
  await controls(f,a).action('resume').onclick();
  const failed=opt.progress;
  assert.equal(failed.status,'failed');assert.equal(failed.cursor,plan.adaptive.cursor);
  await controls(f,a).action('retry-save').onclick();
  assert.equal(opt.progress,failed,'a second failure stays retryable');
  a.host.persist=()=>{a.checkpoints.push(copy(a.s));return true;};
  await controls(f,a).action('retry-save').onclick();
  assert.deepEqual(a.checkpoints.at(-1).adaptive.world.progress,copy(plan.adaptive));
  assert.equal(opt.progress.stopAt,4);assert.equal(opt.progress.step,61);
  assert.ok(controls(f,a).action('resume'));assert.equal(controls(f,a).action('retry-save'),undefined);
  assert.equal(f.requests.length,requests);assert.equal(f.writes.length,writes);backup(f,a.s);
});

test('R5-P3-01 a cold restart uses the durable two-row refill after natural saturation at step 61',async()=>{
  const f=fixture(),a=creation(f,'world',{count:60,length:'deep'});
  const prefix=outline(6).rows.map(entry);
  f.answers.push(()=>reply('{"world":{"name":"Harbor","entries":['+prefix.map(e=>JSON.stringify(e)).join(',')+',{"comment":"Cut','length',8192));
  await assert.rejects(f.model.runTask('create:world',{brief:'Harbor'},{workBatch:'draft-0',collectWorks:true}),{code:'incomplete-output'});
  a.s.adaptive.world.fromId=f.model.history().at(-1).id;
  let next=6;
  const page=({worldOutline})=>reply({name:'Harbor',rows:Array.from({length:worldOutline.count},()=>title(next++))});
  f.answers.push(...Array(5).fill(page),...Array(51).fill(full),input=>{
    a.s.adaptive.world.progress.status='paused';return full(input);
  });
  assert.equal((await a.run()).paused,true);
  assert.equal(a.s.plans[0].adaptive.step,53);
  for(let i=0;i<4;i++){
    deleteFirst(f,a);
    if(i>=2)f.answers.push(page);
    f.answers.push(full);await controls(f,a).action('refill').onclick();
    assert.equal(a.s.plans[0].operations[0].value.entries.length,58);
  }
  deleteFirst(f,a);f.answers.push(page,wrongTitle);
  await controls(f,a).action('refill').onclick();
  const session=copy(a.s),old=session.adaptive.world.progress;
  assert.deepEqual([old.step,old.cursor,old.stopAt,old.target],[61,56,57,59]);
  deleteFirst(f,a);
  a.host.persist=()=>false;
  const before=f.requests.length;
  await controls(f,a).action('refill').onclick();
  session.plans=copy(a.s.plans);
  const saved=session.plans[0].adaptive;
  assert.deepEqual([saved.step,saved.cursor,saved.stopAt,saved.target],[61,56,58,60]);
  const cold=creation(f,'world',{},session),resume=controls(f,cold).action('resume');
  assert.equal(f.requests.length,before);
  assert.deepEqual(cold.checkpoints.at(-1)?.adaptive.world.progress,saved);
  f.answers.push(page,full,full);await resume.onclick();
  const progress=cold.s.adaptive.world.progress;
  assert.equal(progress.cursor,58);assert.equal(progress.status,'paused');assert.equal(progress.stopAt,undefined);
  assert.deepEqual(payloads(f).slice(before).flatMap(p=>p.worldBatch?.titles || []),[title(62),title(63)]);
  f.answers.push(page,full,full);await controls(f,cold).action('resume').onclick();
  assert.equal(progress.done,true);assert.equal(progress.step,61);
  assert.deepEqual(copy(cold.s.plans[0].operations[0].value.entries.map(e=>e.comment)),outline(66).rows.slice(6));
  backup(f,cold.s);
});

test('Release R4 both checkpoint readers reject invalid limits, completed refills and character limits',async()=>{
  const f=fixture(),a=await failedRefill(f),card=creation(f,'character',{alternateCount:0,includeInstructions:false});
  f.answers.push(input=>{card.s.adaptive.character.progress.status='paused';return reply({character:{name:'Pilot'}});});
  assert.equal((await card.run()).paused,true);
  const before=f.requests.length;
  for(const kind of ['world','character']){
    const source=kind==='world'?a:card;
    const cases=kind==='world'?[{stopAt:2},{stopAt:7},{stopAt:3.5},{stopAt:'4'},{stopAt:null},
      {target:undefined,stopAt:4},{target:3,rows:outline(3).rows,stopAt:3,done:true,status:'completed'}]:[{stopAt:1}];
    for(const patch of cases)for(const side of ['session','draft']){
      const s=copy(source.s),b=creation(f,kind,{},s);
      Object.assign(side==='session'?s.adaptive[kind].progress:s.plans[0].adaptive,patch);
      assert.throws(()=>f.app.TAWorkBackup.normalize(backupState(f,s,true)));
      assert.ok(controls(f,b).action('clear'));
      await assert.rejects(b.run(),/checkpoint/);
    }
  }
  assert.equal(f.requests.length,before);
  for(const stopAt of [3,6]){
    const s=copy(a.s);
    s.adaptive.world.progress.stopAt=s.plans[0].adaptive.stopAt=stopAt;
    backup(f,s);assert.equal(controls(f,creation(f,'world',{},s)).action('clear'),undefined);
  }
});

test('Release R3 Russian actual counts use a number-independent label',()=>{
  const {languages}=fixture();
  assert.match(languages['adaptive.progressActual'].ru,/Записей в черновике:? \{actual\}$/);
});
