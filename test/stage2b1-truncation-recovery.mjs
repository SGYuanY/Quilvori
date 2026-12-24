import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const config={protocol:'chat',baseUrl:'https://example.invalid/v1',model:'writer',key:'fixture-credential-only'};
const brief={brief:'A harbor at dusk'};
const chat=(value,finish_reason='stop')=>({choices:[{message:{content:typeof value==='string'?value:JSON.stringify(value)},finish_reason}]});
const character=(fields,id=0)=>({target:'character',id,fields});
const edit={instruction:'Polish',targets:[{target:'character',id:0,fields:['description','scenario','name'],
  value:{id:0,name:'Guard',description:'Duty',scenario:'Night',lockedFields:['name']}},
  {target:'entry',id:'0',fields:['content'],value:{id:'0',comment:'Dock',content:'Old pier'}}],bookId:0};
const entry=(comment,content='Body of '+comment)=>({comment,content});
const worldPart=(name='Pier')=>'{"world":{"name":"Bay","entries":['+JSON.stringify(entry(name))+',{"comment":"unclosed';
const advice={title:'Duty',advice:'Change the watch.',sources:[{target:'character',id:'0',field:'description',quote:'keeper'}]};
const change=(field,value,id=0)=>({target:'character',id,field,value});
const reportPart=(key,item,initial=advice)=>'{"summary":"Review","suggestions":['+JSON.stringify(initial).slice(0,-1)+
  ',"'+key+'":['+JSON.stringify(item)+',{"unfinished":"tail';
function setup(saved=config){
  const values=new Map([['nijan-model',JSON.stringify(saved)]]),calls=[],responses=[],writes=[],labels={};
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,URL,AbortController,setTimeout,clearTimeout,
    TextEncoder,TextDecoder,Response,ReadableStream,atob,btoa,
    localStorage:{getItem:key=>values.get(key) ?? null,setItem:(key,value)=>{writes.push(key);values.set(key,value);}},
    TAI18n:{prefs:{lang:'zh'},add:(phrases,templates)=>Object.assign(labels,phrases,templates),t:key=>key},
    fetch:async(url,{body})=>{
      calls.push(JSON.parse(body));
      assert.ok(responses.length,'unexpected model call');
      return Response.json(responses.shift());
    }});
  for(const name of ['formats','store','context-tools','creation','creative-batch','writing-references','pair-review',
    'authoring-preview','work-outcomes','ai-tasks','creation-output','creation-records','authoring-phrases','model-providers','model'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  const model=env.NIJANModel,last=()=>model.history().at(-1);
  const cut=async(task,prefix,context=brief,options={})=>{
    responses.push(chat(prefix,'length'));
    await assert.rejects(model.runTask(task,context,options),{code:'incomplete-output'});
    const source=last();
    assert.equal(source.recovery.round,0);
    return source;
  };
  const pair=()=>({...env.TAPairReview.manuscripts({id:0,name:'Sam',description:'An old keeper.',scenario:'Day',lockedFields:['name']},
    {id:'0',name:'Bay',entries:[{id:0,...entry('Jetty')}]},null,false,
    {cardFields:['name','description','scenario'],entryIds:[],allowAddEntries:true}),intent:'revise',instruction:'Check'});
  return {env,model,cut,last,calls,responses,writes,values,labels,pair,output:env.NIJANCreationOutput};
}
function semanticRequest(calls){
  const {messages,response_format}=calls.at(-1);
  assert.deepEqual(messages.slice(0,2),calls[0].messages);
  assert.deepEqual(messages.map(m=>m.role),['system','user','user']);
  assert.equal(response_format.type,'json_object');
  assert.match(messages[2].content,/JSON/);
  return messages[2].content;
}

test('Claude long output uses the reported limit up to 64K, with a safe fallback and a bounded thinking share',()=>{
  const {env}=setup();
  for(const [limit,expected] of [[32768,32768],[64000,64000],[100000,65536],[0,16384],[-1,16384],[1500,1500]]){
    const payload=env.TAModelProviders.transportBody('anthropic',[{role:'user',content:'Write'}],config,
      {task:'pair-review',reasoningEffort:'high'},false,limit,true);
    assert.equal(payload.max_tokens,expected);
    assert.ok((payload.thinking?.budget_tokens ?? 0)<=Math.floor(expected/4));
  }
});
test('old profiles are read without rewriting, manual output caps reset by recipient and match the actual wire size',async()=>{
  const {model,calls,responses,values,writes,env}=setup();
  assert.equal(model.load().maxOutputTokens,0);
  assert.equal(values.get('nijan-model'),JSON.stringify(config));
  assert.deepEqual(writes,[]);
  for(const [value,expected] of [[1,1024],[900000,131072],[4096.7,4096],[-3,0],['',0],['32768',32768]])
    assert.equal(model.save({maxOutputTokens:value}).maxOutputTokens,expected);
  for(const patch of [{model:'another'},{baseUrl:'https://gateway.invalid/v1'},{providerId:'openai'}]){
    model.save({maxOutputTokens:32768});
    assert.equal(model.save(patch).maxOutputTokens,0);
  }
  const old={active:'main',profiles:[{id:'main',name:'Main',config,models:[{id:config.model,maxTokens:8192}]},
    {id:'second',name:'Second',config:{...config,maxOutputTokens:52100}}]};
  const f=setup(old);
  assert.equal(f.model.effectiveOutputLimit(),8192);
  assert.deepEqual(f.writes,[]);
  f.model.save({maxOutputTokens:35000});
  assert.equal(f.model.capabilities().maxTokens,8192);
  for(const [profileId,limit] of [['main',35000],['second',52100]]){
    f.responses.push(chat({character:{name:'Guard'}}));
    await f.model.runTask('create:character',brief,{profileId});
    const body=f.calls.at(-1);
    assert.equal(body.max_completion_tokens,limit);
    assert.equal(JSON.stringify(body).length,f.model.editEnvelopeSize(brief,'create:character',profileId)+
      env.TAReferenceScope.escapedLength(JSON.stringify(brief)));
  }
  assert.equal(f.model.save({maxOutputTokens:0}).maxOutputTokens,0);
  assert.equal(f.model.effectiveOutputLimit(),8192);
  model.save({...config,providerId:'custom',protocol:'anthropic',maxOutputTokens:64000});
  responses.push({content:[{type:'text',text:'{"character":{"name":"Port"}}'}],stop_reason:'end_turn'});
  await model.runTask('create:character',brief);
  assert.equal(calls.at(-1).max_tokens,64000);
});

test('only committed child values survive EOF, never a malformed escape, duplicate key, or control response',()=>{
  const {env,output,pair}=setup();
  const {inspect}=env.TAJsonRecovery;
  const first=change('description','Sailor');
  for(const [key,item] of [['changes',first],['addEntries',entry('Wind')]]){
    const raw=reportPart(key,item);
    const prefix=inspect('pair-review',raw);
    assert.equal(prefix.discarded,1);
    assert.deepEqual(plain(prefix.payload.suggestions),[{...advice,[key]:[item]}]);
    assert.equal(output.salvage({task:'pair-review',output:raw,recovery:{context:pair()}}).count,1);
    assert.equal(inspect('pair-review',raw.replace('"advice"','"note"')).payload.suggestions.length,0);
    assert.equal(output.salvage({task:'pair-review',output:raw.replace('keeper','not quoted'),recovery:{context:pair()}}),null);
  }
  const greetings=inspect('create:character','{"character":{"name":"Sam","alternate_greetings":["hi","a\\"b","cut');
  assert.deepEqual(plain(greetings.payload.character.alternate_greetings),['hi','a"b']);
  assert.equal(greetings.incompleteField,'alternate_greetings');assert.equal(greetings.discarded,1);
  assert.equal(inspect('edit','{"other":{"changes":[').payload,null);
  for(const field of ['"error":"oops"','"unsure":true','"status":"needs_input"','"needs_input":true','"x":1,"x":2']){
    assert.throws(()=>inspect('edit','{'+field+',"changes":[{}'),{name:'SyntaxError'});
  }
  for(const suffix of ['"error":"oops','"changes":[','"name":"x\\q','"name":"\\u00gc'])
    assert.throws(()=>inspect('edit','{"changes":[{}],'+suffix),{name:'SyntaxError'});
});
test('fragment repair unwraps reasoning and redundant fences without confusing entries, short echoes or multiple documents',()=>{
  const {env}=setup(),{join,parse}=env.TAJsonRecovery;
  const fence=String.fromCharCode(96).repeat(3),prefix='{"memory":{"html":"<p>Start';
  for(const thought of ['think','thinking','thought','reasoning','analysis']){
    for(const marker of [fence,'~~~']){
      const tail='<'+thought+'>note</'+thought+'>Here you go:\n'+marker+'json\n end</p>"}}\n'+marker;
      for(const head of [prefix,fence+'json\n'+prefix])assert.equal(parse(join(head,tail)).memory.html,'<p>Start end</p>');
    }
  }
  const full='{"world":{"name":"Bay","entries":[]}}';
  assert.equal(join(worldPart(),'<analysis>idea</analysis>~~~json\n'+full+'\n~~~'),full);
  assert.equal(join(worldPart(),'Here is the result: '+fence+'json'+full+fence),full);
  assert.equal(join('{"status":{"title":"x','{"status":{"title":"restart"}}'),'{"status":{"title":"restart"}}');
  for(const wrong of ['{"comment":"inner"}','{"world":{}} {}','{"world":{},"world":{}}','{"world":{},"unsure":true}'])
    assert.notEqual(join(worldPart(),wrong),wrong);
  const report='{"summary":"Check","suggestions":[{"title":"cut';
  assert.notEqual(join(report,'{"suggestions":[]}'),'{"suggestions":[]}');
  assert.equal(join('prefix}}','}}'),'prefix}}}}');
  assert.equal(join('{"name":"A"','"}'),'{"name":"A"}');
  assert.equal(join('{"name":"','"}'),'{"name":""}');
});

test('semantic world continuations accumulate through six cuts including missing stop signals and zero progress',async()=>{
  const {cut,last,model,calls,responses,output,env}=setup();
  let source=await cut('create:world',worldPart(),brief,{workBatch:0});
  const first=source,expected=['Pier'];
  assert.equal(model.MAX_CONTINUATION_ROUNDS,6);
  for(let i=1;i<=6;i++){
    const before=source.output;
    const next='New '+i;
    responses.push(chat(i===3?'{"world":{"entries":[{"comment":"cut':worldPart(next),i%2?'length':'stop'));
    await assert.rejects(model.continueOutput(source));
    const prompt=semanticRequest(calls);
    for(const name of expected)assert.ok(prompt.includes(name));
    assert.doesNotMatch(prompt,/Body of|unclosed/);
    if(i!==3)expected.push(next);
    assert.equal(source.output,before);
    assert.equal(source.recovery.nextId,last().id);
    source=last();
    assert.equal(source.recovery.origin,first.id);assert.equal(source.recovery.round,i);
    assert.equal(source.workBatch,'0');
    assert.equal(source.sourceKey,await env.TACreationRecords.sourceKey(source.output));
    assert.deepEqual(JSON.parse(source.output).world.entries.map(item=>item.comment),expected);
    assert.equal(output.salvage(source).count,expected.length);
  }
  await assert.rejects(model.continueOutput(source));
  assert.equal(calls.length,7);
});
test('a full world delta preserves the first book and contents, de-duplicates titles and stamps only the merged work',async()=>{
  const {cut,model,calls,responses,env}=setup();
  const source=await cut('create:world',worldPart());
  responses.push(chat({world:{name:'Other',entries:[entry(' PIER ','overwrite'),entry('Bell'),entry('bell')]}}));
  const {result,record}=await model.continueOutput(source);
  semanticRequest(calls);
  assert.deepEqual(plain(result),{world:{name:'Bay',entries:[entry('Pier'),entry('Bell')]}});
  assert.deepEqual(JSON.parse(record.output),plain(result));
  assert.equal(record.sourceKey,await env.TACreationRecords.sourceKey(record.output));
  assert.equal(env.TACreationRecords.portable(record).recovery,undefined);
});

test('draft locks stop both altered prefixes and attempts to fill a missing protected field from a delta',()=>{
  const {output}=setup();
  const original={name:'Sam',description:'Keep this.',tags:['old']};
  const context={...brief,currentDraft:original,lockedFields:['description','tags']};
  assert.equal(output.salvage({task:'create:character',output:'{"character":{"name":"Sam","description":"Changed","scenario":"',
    recovery:{context}}),null);
  const base={character:{name:'Sam',tags:['old']}};
  for(const field of [{description:'Replace it.'},{tags:['new']}]){
    assert.throws(()=>output.mergeContinued('create:character',base,{character:field},context),/只读锁/);
  }
  assert.deepEqual(base.character.tags,['old']);
  const first=entry('Dock'),locked=entry('Light');
  const book={currentDraft:{name:'Bay',entries:[first,locked]},lockedEntries:[{id:0,index:1,comment:'Light'}]};
  assert.throws(()=>output.mergeContinued('create:world',{world:{name:'Bay',entries:[first]}},
    {world:{entries:[entry('Light','overwrite')]}},book),/只读锁/);
  assert.deepEqual(plain(output.mergeContinued('create:world',{world:{name:'Bay',entries:[first]}},
    {world:{entries:[locked,entry('Bridge')]}},book).world.entries),[first,locked,entry('Bridge')]);
});

test('a card delta needs no new name, adds only new greetings and tags and keeps exact pin text local',async()=>{
  const {cut,model,calls,responses,last,env}=setup();
  const body='Harbor manuscript '.repeat(100)+'Unpublished exact passage';
  const writingSelections=[{id:0,edition:'v1',name:'notes.txt',use:'facts',priority:'verbatim',note:'',
    parts:[{key:'description',label:'Portrait',text:body}]}];
  const input={...brief,writingReferences:env.TAWritingSourceSession.request(writingSelections),currentDraft:{name:'Sam',description:body}};
  const source=await cut('create:character','{"character":{"name":"Sam","description":"[[QV_PIN:1]]","tags":["sea"],"alternate_greetings":["welcome","incomplete',
    input,{creationInput:{writingSelections,modules:['character']},writingSelections});
  responses.push(chat('{"character":{"alternate_greetings":["welcome","second"],"scenario":"cut','length'));
  await assert.rejects(model.continueOutput(source),{code:'incomplete-output'});
  assert.match(semanticRequest(calls),/"alternate_greetings":1/);
  assert.match(semanticRequest(calls),/"incompleteField":"alternate_greetings"/);
  responses.push(chat({character:{name:'Someone',description:'overwrite',tags:['sea','boat'],alternate_greetings:['second','third'],scenario:'Dusk'}}));
  const {result,record}=await model.continueOutput(last());
  assert.match(semanticRequest(calls),/"incompleteField":"scenario"/);
  assert.doesNotMatch(semanticRequest(calls),/welcome|second|incomplete"/);
  assert.doesNotMatch(JSON.stringify(calls),/Unpublished exact passage/);
  for(const call of calls)assert.equal(JSON.parse(call.messages[1].content).currentDraft.description,'[[QV_PIN:1]]');
  assert.deepEqual(plain(result.character),{name:'Sam',description:'[[QV_PIN:1]]',tags:['sea','boat'],
    alternate_greetings:['welcome','second','third'],scenario:'Dusk'});
  const plan=env.TACreativeBatch.plan(env.TAStore.emptyLibrary(),'character',result,input,
    {inputs:{writingSelections,modules:['character']},batchId:'0',sourceKey:record.sourceKey,recordId:record.id});
  assert.equal(plan.operations[0].value.description,body);
});

test('nested pair continuations keep cited edits with zero IDs and block scope and locked-field violations',async()=>{
  const {cut,model,calls,responses,pair,output,last}=setup();
  const ctx=pair(),source=await cut('pair-review',reportPart('changes',change('description','New keeper')),ctx);
  const before=plain(output.salvage(source).result);
  responses.push(chat(reportPart('addEntries',entry('Pier')),'length'));
  await assert.rejects(model.continueOutput(source),{code:'incomplete-output'});
  assert.match(semanticRequest(calls),/character:0:description/);
  assert.doesNotMatch(semanticRequest(calls),/New keeper|Change the watch/);
  const next=last();
  assert.equal(output.salvage(next).result.suggestions[1].addEntries[0].comment,'Pier');
  responses.push(chat({summary:'More',suggestions:[{...advice,changes:[change('description','overwrite','0'),
    change('scenario','Night','0'),change('name','locked'),{target:'entry',field:'content',id:'0',value:'outside'}],
    addEntries:[entry('Pier')]}]}));
  const {result,record}=await model.continueOutput(next);
  const items=plain(result.suggestions);
  assert.deepEqual(items[0],before.suggestions[0]);
  assert.deepEqual(items.flatMap(s=>s.changes),[change('description','New keeper'),change('scenario','Night')]);
  assert.deepEqual(items.flatMap(s=>s.addEntries ?? []),[entry('Pier')]);
  assert.equal(result.scopeSkipped.length,1);assert.equal(result.lockedSkipped.length,1);
  assert.equal(record.status,'partial');
  assert.deepEqual(JSON.parse(record.output).suggestions,items);
});
test('pair deletion collisions cannot displace saved edits and a single rewrite must still cite the original',()=>{
  const {pair,output,env}=setup(),context=pair();
  delete context.writeScope;
  const first={target:'entry',id:0,field:'content',value:'Revised jetty'};
  const base=env.NIJANAI.validate('pair-review',{summary:'A',suggestions:[{...advice,changes:[first]}]},context);
  const next={...advice,changes:[change('scenario','Night')],deleteEntries:[{id:'0',reason:'Replace the jetty'}]};
  const combined=output.mergeContinued('pair-review',base,{summary:'B',suggestions:[next]},context);
  assert.deepEqual(plain(combined.suggestions.flatMap(s=>s.changes)),[first,change('scenario','Night')]);
  assert.ok(!combined.suggestions.some(s=>s.deleteEntries));
  const rewrite={...context,rewrite:{sources:advice.sources,changes:[first,change('scenario','Night')],addEntries:[],deleteEntries:[]}};
  const delta={summary:'B',suggestions:[{...advice,changes:[change('scenario','Night')]}]};
  const merged=output.mergeContinued('pair-review',base,delta,rewrite);
  assert.equal(merged.suggestions.length,1);
  assert.deepEqual(plain(merged.suggestions[0].changes),[first,change('scenario','Night')]);
  delta.suggestions[0].sources=[];
  assert.throws(()=>output.mergeContinued('pair-review',base,delta,rewrite));
  assert.deepEqual(plain(base.suggestions[0].changes),[first]);
});

test('semantic edit groups mixed IDs per target, keeps first fields and rechecks locks, duplicates and selection boundaries',async()=>{
  const {cut,model,calls,responses,last,output}=setup();
  const first=character({description:'Saved',name:'locked'},'0');
  const source=await cut('edit','{"changes":['+JSON.stringify(first)+',{"target":"entry","id":0,"fields":{"content":"cut',edit);
  const saved=output.salvage(source);
  assert.equal(saved.count,1);assert.equal(saved.discarded,1);
  assert.deepEqual(plain(saved.result.changes),[character({description:'Saved'})]);
  const next={target:'entry',id:0,fields:{content:'Tide'}};
  responses.push(chat('{"changes":['+JSON.stringify(next)+',{"target":','length'));
  await assert.rejects(model.continueOutput(source),{code:'incomplete-output'});
  assert.match(semanticRequest(calls),/character:0:description/);
  assert.doesNotMatch(semanticRequest(calls),/Saved/);
  const row=last();
  responses.push(chat({changes:[character({description:'replace',scenario:'New night',name:'locked'},'0')]}));
  const {result,record}=await model.continueOutput(row);
  assert.deepEqual(plain(result.changes),[character({description:'Saved',scenario:'New night'}),{...next,id:'0'}]);
  assert.deepEqual(JSON.parse(record.output).changes,plain(result.changes));
  assert.equal(result.lockedSkipped.length,1);
  assert.throws(()=>output.mergeContinued('edit',saved.result,{changes:[character({tags:['unauthorized']})]},edit),/未选中/);
  assert.throws(()=>output.mergeContinued('edit',saved.result,{changes:[character({scenario:'A'}),character({scenario:'B'})]},edit),/多份/);
  assert.throws(()=>output.mergeContinued('edit',{changes:[]},{changes:[character({description:'Other'})]},
    {...edit,selection:{id:'0',field:'description',start:1,end:3,text:'ut'}}),/选区外/);
});
test('failed or quarantined semantic responses leave the original reusable, including after deferred delivery is declined',async()=>{
  const {model,cut,responses,last,output,calls}=setup();
  model.save({customHeaders:{'X-Route':'regional-writer','X-Token':'synthetic-token'}});
  const source=await cut('create:world',worldPart());
  const original=source.output;
  const valid={world:{name:'Bay',entries:[entry('Jetty')]}};
  for(const [reply,code] of [[chat('{"world":{"entries":[{"comment":"regional-writer','length'),'header-echo'],
    [chat({world:{entries:[entry('Break','regional-writer')]}}),'header-echo'],
    [chat('{"world":{"entries":[{"comment":"\\q','length'),'incomplete-output'],
    [chat({world:{entries:[{comment:'Missing'}]}}),null],[chat({status:'needs_input',question:'Which?'}),'needs-input']]){
    responses.push(reply);
    await assert.rejects(model.continueOutput(source),e=>!code || e.code===code);
    if(code==='header-echo')assert.equal(last().output,'');
    assert.equal(source.output,original);assert.equal(source.recovery.nextId,undefined);
    assert.equal(last().recovery,undefined);assert.equal(output.salvage(source).count,1);
    assert.doesNotMatch(JSON.stringify(last()),/regional-writer|synthetic-token|fixture-credential-only/);
  }
  responses.push(chat(valid),chat(valid));
  const attempt=await model.continueOutput(source,{deferDelivery:true});
  await assert.rejects(model.continueOutput(source));
  await attempt.finishContinuation(false);
  assert.equal(source.recovery.nextId,undefined);
  assert.equal((await model.continueOutput(source)).result.world.entries.length,2);
  await assert.rejects(model.continueOutput(source));
  assert.equal(calls.length,8);
});
test('a semantic request that receives a split header echo instead of a document never hands off its source',async()=>{
  const {model,cut,calls,responses,last}=setup();
  model.save({customHeaders:{'X-Route':'regional-writer'}});
  const source=await cut('create:character','{"character":{"name":"Sam","description":"regional-');
  responses.push(chat('writer."}}'));
  await assert.rejects(model.continueOutput(source),{code:'header-echo'});
  semanticRequest(calls);
  assert.equal(last().output,'');
  assert.equal(source.recovery.nextId,undefined);
});
test('fragment mode uses the original anchor only without a usable result and blocks even a split header echo',async()=>{
  const {model,cut,calls,responses,last}=setup();
  model.save({customHeaders:{'X-Route':'regional-writer'}});
  const source=await cut('create:character','{"character":{"name":"regional-');
  responses.push(chat('writer"}}'));
  await assert.rejects(model.continueOutput(source),{code:'header-echo'});
  assert.equal(last().output,'');assert.equal(source.recovery.nextId,undefined);
  assert.equal(calls[1].messages[2].role,'assistant');
  assert.equal(calls[1].response_format,undefined);
  assert.match(calls[1].messages[0].content,/只写剩余片段/);
  responses.push(chat('<think>thought</think>Here:\n~~~json\n{"character":{"name":"New"}}\n~~~'));
  assert.equal((await model.continueOutput(source)).result.character.name,'New');
});
test('all recovery notes use consistent six-language template placeholders and the output field is translated',()=>{
  const {labels}=setup();
  for(const [name,slots] of Object.entries({'recovery.limit':['max','round'],'recovery.changes':['count','discarded'],
    'recovery.semantic':['count','max','round'],'recovery.fragment':['max','round'],'单次最大输出（手动，token）':[],'留空跟随接口':[]})){
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const phrase=labels[name]?.[lang];assert.ok(phrase,name+' '+lang);
      assert.deepEqual([...phrase.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),slots);
    }
  }
});
