import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const scripts=['resource-source','prompt-presets','formats','store','png','context-tools','entry-impact','library-actions',
  'authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-output','creative-batch',
  'creation-records','pair-review','studio-drafts','work-outcomes','model-providers','model']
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
  const options={modules:[kind],active:()=>!controller.signal.aborted,settle(){},
    contextFor:()=>({brief:'Harbor',modules:[kind],reference:{card:{name:'Pilot'}},previousDrafts:{},created:{}})};
  const host={s,batchId,inputs:{brief:'Harbor',modules:[kind]},signal:controller.signal,enabled:true,lib:()=>lib,
    draftGuard:active=>({active}),refresh(){},persist(){checkpoints.push(copy(s));return true;}};
  const run=()=>app.TACreationAdaptive.run(options,{...host,...app.NIJANCreation.stageDrafts(lib,s.plans,[kind])});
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
  const host={s,persist:()=>true,refresh(){},sessionGuidance:()=>({}),
    execute:async(_,op)=>op(new AbortController().signal,()=>true)};
  const ctx={...app.TAPairReview.manuscripts(card,null),intent:'revise',instruction:p.note,language:'en'};
  const api=app.TAPairBatchPanel;
  return {s,p,card,ctx,plan:()=>api.plan(p,ctx,p.profileId,[],host.execute,()=>true,host.persist),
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
    assert.deepEqual(input.worldOutline.existing,['Earlier']);
    return reply(outline(5));
  },...Array(5).fill(full));
  const result=await a.run();
  assert.deepEqual(copy(result.issues),[]);assert.equal(f.writes.length,6);
  assert.ok(payloads(f).slice(2).every(row=>row.worldBatch.count===1));
  assert.equal(f.writes.at(-1).result.world.entries[0].comment,'Earlier');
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
    'model.batchBudget','model.observedPeak','本会话实测上限']){
    const row=f.languages[key],vars=text=>text.match(/\{\w+\}/g)?.sort() || [];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(row?.[lang]?.trim(),key+'/'+lang);
      assert.deepEqual(vars(row[lang]),vars(row.zh),key+'/'+lang);
    }
  }
});
