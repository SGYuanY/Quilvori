import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const secret='local-credential-do-not-store';
const brief={brief:'A port',reference:{card:{id:0,name:'Pilot'},book:null}};
const fence=String.fromCharCode(96).repeat(3);
const block=body=>fence+'json\n'+body+'\n'+fence;
const prefix='{"character":{"name":"Harper","description":"First light';
const entry={comment:'Pier',content:'The sign reads "A,}]" and {opens}.'};
const world='{"world":{"name":"Bay","entries":['+JSON.stringify(entry);
const chat=(content,finish_reason='stop')=>({choices:[{message:{content},finish_reason}]});
function setup(protocol='chat'){
  const store=new Map([['nijan-model',JSON.stringify({protocol,baseUrl:'https://example.invalid/v1',model:'fixture',key:secret})]]);
  const calls=[],responses=[];
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,AbortController,setTimeout,clearTimeout,TextEncoder,TextDecoder,URL,
    localStorage:{getItem:key=>store.get(key) ?? null,setItem:(key,value)=>store.set(key,value)},
    fetch:async(url,{body})=>{
      calls.push(JSON.parse(body));
      assert.ok(responses.length,'unexpected request');
      const data=responses.shift();
      return data instanceof Response ? data : Response.json(data);
    }});
  for(const name of ['formats','store','context-tools','authoring-preview','pair-review','work-outcomes','ai-tasks','creation-output','creation-records','model-providers','model'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  return {env,model:env.NIJANModel,calls,responses,last:()=>env.NIJANModel.history().at(-1)};
}

test('repair preserves authored escapes, literal newlines and punctuation, and refuses ambiguous envelopes',()=>{
  const {env,model}=setup();
  const text='{"character":{"name":"June","description":"a\nb\r\nc\td,}\\\"x,]","tags":["sea",],},}';
  const raw='\uFEFF<think>ignore {"name":"other"}</think><analysis>two</analysis>[说明] <tag>\n'+block(text)+'\n<标签> [note]';
  const card={name:'June',description:'a\nb\r\nc\td,}"x,]',tags:['sea']};
  assert.deepEqual(plain(model.parseJson(raw).character),card);
  assert.deepEqual(plain(env.NIJANCreationOutput.collect(raw,'character').results.character.character),card);
  assert.deepEqual(plain(model.parseJson('{"list":[true,false,null,1,],}')),{list:[true,false,null,1]});
  for(const candidate of ['{}','[0]','[false]','[]','[null]','["note"]','{"second":',block('{}'),'~~~json\n{}\n~~~']){
    for(const value of [candidate+'\n'+block(text),block(text)+'\n'+candidate])assert.throws(()=>model.parseJson(value),/JSON/);
  }
  for(const value of ['{,}','[,]','{"a":1,,}','{"b":undefined}','{"x":"bad\\q"}','{"x":','{"a":"1","b":}',
    '<thinking>'+block(text)+'</thinking>',block('{"character":{"name":"A"}}')+'\n'+block('{"character":{"name":"B"}}')]){
    assert.throws(()=>model.parseJson(value),/JSON/);
    assert.equal(env.NIJANCreationOutput.collect(value,'character').code,'invalid-output');
  }
});

test('only closed elements of the correct array and individually closed card fields can be salvaged',()=>{
  const {env}=setup();
  const rescue=(task,output,context=brief)=>env.NIJANCreationOutput.salvage({task,output,recovery:{context}});
  for(const raw of [world+',{"comment":"Not complete","content":"cut',fence+'json\n'+world+',{"comment":"open','<analysis>idea</analysis>'+world+',{"comment":']){
    const saved=rescue('create:world',raw);
    assert.deepEqual(plain(saved),{result:{world:{name:'Bay',entries:[entry]}},count:1,discarded:1});
  }
  assert.equal(rescue('create:world',world).discarded,0);
  const partial='{"character":{"name":"June","tags":["a","b"],"description":"day\nnight","alternate_greetings":["a","b"';
  const saved=rescue('create:character',partial);
  assert.deepEqual(plain(saved),{result:{character:{name:'June',tags:['a','b'],description:'day\nnight',alternate_greetings:['a','b']}},
    count:4,discarded:1,incompleteField:'alternate_greetings'});
  for(const raw of [world+']}} {}',world+',,',world+',{"bad":"\\q',world+',{"x":0,"x":',
    '{"wrapper":{"entries":['+JSON.stringify(entry)+',', '{"error":"failure","entries":['+JSON.stringify(entry),
    '{"world":{"entries":[{"comment":"lost","content":"x"', '{"world":{"entries":[{"comment":"no body"},']){
    assert.equal(rescue('create:world',raw),null,raw);
  }
  assert.equal(rescue('create:character','{"character":{"name":"x","name":"y","scenario":'),null);
  assert.equal(rescue('create:character','{"character":{"name":"unclosed'),null);
  assert.equal(rescue('create:character','{"character":{"name":"A","tags":["unfinished"}'),null);
  const context={...env.TAPairReview.manuscripts({id:0,name:'Sam',description:'a sailor'},{id:0,name:'Bay',entries:[]},null),intent:'advice'};
  const suggestion={title:'Role',advice:'Mention the ship.',sources:[{target:'character',id:'0',field:'description',quote:'sailor'}]};
  const report='{"summary":"Check role","suggestions":['+JSON.stringify(suggestion)+',{"title":"next';
  const review=rescue('pair-review',report,context);
  assert.equal(review.count,1);assert.equal(review.discarded,1);
  assert.equal(rescue('pair-review',report.replace('sailor','not in the source'),context),null);
});

test('all protocols separate embedded thoughts and preserve partial text without accepting truncation',async()=>{
  const content='<think>reason</think><thinking>again</thinking>'+prefix;
  for(const [protocol,response] of [
    ['chat',chat(content,'length')],
    ['responses',{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output_text:content}],
    ['anthropic',{content:[{type:'text',text:content}],stop_reason:'max_tokens'}],
    ['gemini',{candidates:[{content:{parts:[{text:content}]},finishReason:'MAX_TOKENS'}]}],
  ]){
    const {model,env,responses,last}=setup(protocol);
    responses.push(response);
    const input=structuredClone(brief);
    await assert.rejects(model.runTask('create:character',input),{code:'incomplete-output'});
    const row=last();
    assert.equal(row.status,'error');assert.equal(row.result,undefined);
    assert.equal(row.output,prefix);assert.equal(row.reasoning,'reason\nagain');
    assert.deepEqual(plain(row.recovery.context),brief);
    input.reference.card.name='edited';assert.equal(row.recovery.context.reference.card.name,'Pilot');
    assert.equal(env.TACreationRecords.portable(row).recovery,undefined);
    assert.equal(JSON.stringify(row).includes(secret),false);
  }
});

test('the original request and accumulated anchor survive a second truncation and exact overlap',async()=>{
  const {env,model,calls,responses,last}=setup();
  responses.push(chat(prefix,'length'),chat('First light over the harbor','length'),chat('the harbor."}}'));
  await assert.rejects(model.runTask('create:character',brief),{code:'incomplete-output'});
  const first=last();
  await assert.rejects(model.continueOutput(first,{mode:'fragment'}),{code:'incomplete-output'});
  const second=last();
  assert.equal(second.output,prefix+' over the harbor');
  assert.equal(second.recovery.round,1);
  await assert.rejects(model.continueOutput(first));
  const result=await model.continueOutput(second,{mode:'fragment'});
  assert.equal(result.result.character.description,'First light over the harbor.');
  assert.equal(result.record.status,'validated');
  assert.equal(calls.length,3);
  for(const [i,row] of [first,second].entries()){
    const req=calls[i+1];
    assert.deepEqual(req.messages.slice(0,2),calls[0].messages);
    assert.deepEqual(req.messages[2],{role:'assistant',content:row.output});
    assert.equal(req.response_format,undefined);
  }
  assert.equal(env.TAJsonRecovery.join('prefix}}','}}'),'prefix}}}}');
  assert.deepEqual(plain(model.parseJson(env.TAJsonRecovery.join(fence+'json\n'+prefix,'light!"}}'))),
    {character:{name:'Harper',description:'First light!'}});
});

test('manual continuations stop after six rounds and cannot bypass business validation',async()=>{
  const {env,model,calls,responses,last}=setup();
  responses.push(chat(prefix),chat(' at dusk'),chat(' near the pier','length'),...Array(4).fill(chat(' still incomplete','length')));
  await assert.rejects(model.runTask('create:character',brief));
  for(const round of [1,2,3,4,5,6]){
    const row=last();
    await assert.rejects(model.continueOutput(row,{mode:'fragment'}));
    assert.equal(last().recovery.round,round);
  }
  await assert.rejects(model.continueOutput(last()));
  assert.equal(calls.length,7);
  assert.equal(env.NIJANCreationOutput.salvage(last()).count,1);
  responses.push(chat(world+',{"comment":"Dark","content":"','length'),chat('"}]}}'));
  await assert.rejects(model.runTask('create:world',brief));
  await assert.rejects(model.continueOutput(last(),{mode:'fragment'}));
  assert.equal(last().status,'error');assert.equal(last().recovery,undefined);
  assert.equal(last().result,undefined);
});

test('failure snapshots exclude credentials and refuse multi-payload, malformed and blocked responses',async()=>{
  const {env,model,responses,last}=setup();
  responses.push(chat(prefix+' '+secret,'length'));
  await assert.rejects(model.runTask('create:character',{brief:secret,apiKey:'a second secret'},
    {creationInput:{brief:secret,authorization:'a third secret'}}));
  assert.doesNotMatch(JSON.stringify(last()),/local-credential|second secret|third secret/);
  assert.ok(last().recovery);
  for(const content of [prefix+'\\q','{} '+prefix,block('{}')+'\n'+prefix]){
    responses.push(chat(content,'length'));
    await assert.rejects(model.runTask('create:character',brief));
    assert.equal(last().recovery,undefined);
  }
  model.save({protocol:'responses'});
  const events=[
    {type:'response.output_item.done',item:{type:'message',status:'incomplete',content:[{type:'output_text',text:prefix+'."}}'}]}},
    {type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'content_filter'}}},
  ];
  responses.push(new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}}));
  await assert.rejects(model.runTask('create:character',brief),{code:'safety-blocked'});
  assert.equal(last().recovery,undefined);
  assert.equal(env.TAWorkOutcomes.interrupted(last()),true);
});

test('short local credential placeholders never rewrite property names or authored words',async()=>{
  const {model,env,last,responses}=setup();
  model.save({key:'a'});
  responses.push(chat(prefix,'length'));
  await assert.rejects(model.runTask('create:character',brief));
  assert.equal(last().output,prefix);
  assert.equal(env.NIJANCreationOutput.salvage(last()).result.character.name,'Harper');
  const join=env.TAJsonRecovery.join;
  assert.equal(join('{"name":"A"','"}'),'{"name":"A"}');
  assert.equal(join('{"name":"A",',',"tags":[]}'),'{"name":"A","tags":[]}');
  assert.equal(join('{"name":"','"}'),'{"name":""}');
});

test('oversized anchors retain the full input and local fragment while fitting the escaped request limit',async()=>{
  const {model,calls,last,responses}=setup();
  const input={brief:'A'.repeat(335000)};
  const answer=prefix+'🌊\\n'.repeat(8500)+'the landmark';
  responses.push(chat(answer,'length'),chat('landmark!"}}'));
  await assert.rejects(model.runTask('create:character',input));
  const {record,result}=await model.continueOutput(last(),{mode:'fragment'});
  assert.match(record.transportNote,/末段/);
  assert.deepEqual(calls[1].messages.slice(0,2),calls[0].messages);
  const anchor=calls[1].messages[2].content;
  assert.ok(anchor.length<answer.length && answer.endsWith(anchor));
  assert.ok(JSON.stringify(calls[1]).length<=350000 && anchor.isWellFormed());
  assert.equal(result.character.description,'First light'+'🌊\n'.repeat(8500)+'the landmark!');
});

test('a resumed edit still obeys the original target fields and typed IDs',async()=>{
  const {model,last,responses}=setup();
  const input={instruction:'Change',targets:[{target:'character',id:0,fields:['name'],value:{id:0,name:'Sam'}}]};
  for(const [field,ok] of [['name',true],['description',false]]){
    responses.push(chat('{"changes":[{"id":"0","target":"character","fields":{"','length'),chat(field+'":"Harper"}}]}'));
    await assert.rejects(model.runTask('edit',input));
    const resumed=model.continueOutput(last());
    if(ok)assert.equal((await resumed).result.changes[0].fields.name,'Harper');
    else await assert.rejects(resumed);
  }
});

test('C09 keeps deliberate short overlap by code point and repairs only unambiguous short JSON seams',async()=>{
  const {env,model,responses,last}=setup();
  for(const repeated of ['🐾','咚咚','🐾🐾','🌊🐾🌊🐾','重复两次']){
    const first='{"memory":{"html":"<p>起航'+repeated,tail=repeated+'</p>"}}';
    responses.push(chat(first,'length'),chat(tail));
    await assert.rejects(model.runTask('create:memory',brief),{code:'incomplete-output'});
    const {result,record}=await model.continueOutput(last());
    assert.equal(result.memory.html,'<section class="mem-section"><h2>HTML 记忆</h2><p>起航'+repeated+repeated+'</p></section>');
    assert.equal(record.output,first+tail);
  }
  const {join}=env.TAJsonRecovery;
  assert.equal(join('{"v":"a",','","w":1}'),'{"v":"a","w":1}');
  assert.equal(join(fence+'json\n{"v":"a"','"}'),'{"v":"a"}');
  assert.equal(join(fence+'json\n{"v":"a",',',"w":1}'),'{"v":"a","w":1}');
  assert.equal(join(fence+'json\n{"v":"','"}'),'{"v":""}');
  assert.equal(join('{"v":"🐾','🐾'),'{"v":"🐾🐾');
  assert.equal(join('{"v":"开船🚢去远方','开船🚢去远方！"}'),'{"v":"开船🚢去远方！"}');
});

test('C07 partial idle timeout and declined draft delivery leave the original prefix usable',async()=>{
  const {model,responses,last,calls}=setup();
  const first='{"memory":{"html":"<p>原稿';
  const fragment='data: '+JSON.stringify({choices:[{delta:{content:'新片段'}}]})+'\n\n';
  const stalled=new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(fragment));}}),
    {headers:{'content-type':'text/event-stream'}});
  responses.push(chat(first,'length'),stalled,chat('未交付</p>"}}'),chat('交付</p>"}}'));
  await assert.rejects(model.runTask('create:memory',brief),{code:'incomplete-output'});
  const original=last();
  await assert.rejects(model.continueOutput(original,{timeoutMs:35}),{code:'idle-timeout'});
  assert.equal(last().output,'新片段');
  assert.equal(original.recovery.nextId,undefined);
  assert.equal(original.recovery.round,0);
  const pending=await model.continueOutput(original,{deferDelivery:true});
  assert.equal(original.recovery.nextId,undefined);
  await pending.finishContinuation(false);
  assert.equal(original.recovery.nextId,undefined);
  const delivered=await model.continueOutput(original);
  assert.equal(delivered.record.output,first+'交付</p>"}}');
  assert.equal(original.recovery.delivered,true,'a session-only preview leaves a receipt without an archive link');
  assert.equal(original.recovery.nextId,undefined);
  for(const call of calls.slice(1))assert.equal(call.messages[2].content,first);
  await assert.rejects(model.continueOutput(original));
  assert.equal(calls.length,4);
});

test('C07 a live-only follow-up can be used once but its link cannot be persisted without the child',async()=>{
  const {model,responses,last,calls}=setup();
  responses.push(chat(prefix,'length'),chat(' over','length'),chat(' the bay."}}'));
  await assert.rejects(model.runTask('create:character',brief),{code:'incomplete-output'});
  const original=last();
  await assert.rejects(model.continueOutput(original,{mode:'fragment'}),{code:'incomplete-output'});
  const next=last();
  assert.ok(next.archiveWarning);
  assert.equal(original.recovery.nextId,next.id,'resolve the active session only');
  assert.equal(structuredClone(original.recovery).nextId,undefined,'IndexedDB must not store a dangling link');
  await assert.rejects(model.continueOutput(original));
  assert.equal((await model.continueOutput(next,{mode:'fragment'})).result.character.description,'First light over the bay.');
  assert.equal(next.recovery.delivered,true);
  assert.equal(next.recovery.nextId,undefined);
  assert.equal(calls.length,3);
});

test('C16 authored titles and long identifiers survive status generation, continuation and compilation',async()=>{
  const {env,model,responses,last}=setup();
  for(const value of ['Bearer of Light','A'.repeat(104)]){
    const spec=structuredClone(env.TAStatusAI.example);
    spec.status.fields[0].value=value;
    const raw=JSON.stringify(spec);
    for(const task of ['create:status','status:design']){
      responses.push(chat(raw));
      const {status}=await model.runTask(task,brief);
      assert.equal(status.fields[0].value,value);
      assert.equal(last().output,raw);
      assert.ok(env.TAStatusBuilder.compileStatusBar(status).greetingBlock.includes(value));
      assert.ok(!env.TASystemMessages.redact(raw).includes(value),'the diagnostic log still uses strict masking');
    }
    const split=raw.indexOf(value)+value.length;
    responses.push(chat(raw.slice(0,split),'length'),chat(raw.slice(split)));
    await assert.rejects(model.runTask('create:status',{brief:value}),{code:'incomplete-output'});
    const source=last();
    assert.equal(source.recovery.context.brief,value);
    assert.equal(source.output,raw.slice(0,split));
    assert.equal((await model.continueOutput(source)).result.status.fields[0].value,value);
  }
  const sensitive='synthetic-header-token';
  model.save({customHeaders:{'X-Token':sensitive}});
  const spec=structuredClone(env.TAStatusAI.example);
  spec.status.fields[0].value=[secret,sensitive].join(' ');
  responses.push(chat(JSON.stringify(spec)));
  const result=await model.runTask('status:design',brief);
  assert.equal(result.status.fields[0].value,'[redacted] [redacted]');
  assert.equal(last().status,'validated');
  assert.doesNotMatch(JSON.stringify(last()),/local-credential|synthetic-header-token/);
});

test('D03 route echoes never become works, portable records, raw reviews or resumable prefixes',async()=>{
  const {env,model,responses,last}=setup();
  const route='regional-writer',token='synthetic-header-token';
  const config={customHeaders:{'X-Route':route,'X-Token':token}};
  const original=env.fetch;
  const seen=[];
  env.CustomEvent=class {constructor(type,{detail}){this.type=type;this.detail=detail;}};
  env.dispatchEvent=event=>{if(event.type==='nijan-task')seen.push(JSON.stringify(event.detail));};
  const card={id:0,name:'Pilot',description:'Old pier'};
  const context={...env.TAPairReview.manuscripts(card,{id:0,name:'Harbor',entries:[]},null),intent:'advice'};
  const review={summary:'Check',suggestions:[{title:'Role',advice:'Check the pier',
    sources:[{target:'character',id:'0',field:'description',quote:'pier'}]}],notes:route};
  const payload=JSON.stringify({character:{name:'June',description:[secret,token,route].join(' ')}});
  for(const [task,input,answer] of [
    ['create:character',brief,chat(payload)],
    ['create:character',brief,chat(payload.replace(route,'\\u0072egional-writer'))],
    ['create:character',brief,chat(prefix+route,'length')],
    ['pair-review',context,chat(JSON.stringify(review))],
    ['create:memory',brief,chat('{"memory":{"html":"<p>'+route+'</p>"}}')],
  ]){
    model.save(config);
    env.fetch=async(...args)=>{
      // The response belongs to the profile used on the wire, even when
      // the user has switched to another connection before the first byte.
      model.save({key:'different-key',customHeaders:{'X-Route':'different-route'}});
      return original(...args);
    };
    responses.push(answer);
    await assert.rejects(model.runTask(task,input),error=>error.code==='header-echo' && error.message.includes('自定义请求头'));
    assert.equal(last().output,'');
    assert.equal(last().result,undefined);
    assert.equal(last().recovery,undefined);
    assert.doesNotMatch(JSON.stringify([last(),env.TACreationRecords.portable(last())]),/regional-writer|synthetic-header-token|local-credential/);
  }
  assert.doesNotMatch(seen.join(''),/regional-writer|synthetic-header-token|local-credential/);
  env.fetch=original;
  model.save({...config,key:secret});
  responses.push(chat(prefix+'regional-','length'),chat('writer."}}'));
  await assert.rejects(model.runTask('create:character',brief),{code:'incomplete-output'});
  const originalPrefix=last();
  await assert.rejects(model.continueOutput(originalPrefix),{code:'header-echo'});
  assert.equal(originalPrefix.recovery.nextId,undefined);
  assert.equal(last().output,'');
  responses.push(chat('writer."}}'));
  await assert.rejects(model.continueOutput(originalPrefix,{mode:'fragment'}),{code:'header-echo'});
  assert.equal(originalPrefix.recovery.nextId,undefined);
  assert.equal(last().output,'');
  responses.push(chat(prefix,'length'));
  await assert.rejects(model.runTask('create:character',{brief:route},{creationInput:{brief:route}}),{code:'incomplete-output'});
  assert.equal(last().recovery,undefined);
  assert.match(last().snapshotOmitted,/核对连接设置/);
  assert.doesNotMatch(JSON.stringify(env.TACreationRecords.portable(last())),/regional-writer/);
});

test('D03 short ASCII headers next to unspaced prose are guarded without eating words',async()=>{
  const {env,model,responses,last}=setup();
  model.save({customHeaders:{'X-Route':'East7','X-Token':'K5t3'}});
  const text=description=>chat(JSON.stringify({character:{name:'Mara',description}}));
  responses.push(text('从East7出发'),text('駅にK5t3がある'),text('East7th and K5t3rd'));
  await assert.rejects(model.runTask('create:character',brief),{code:'header-echo'});
  assert.doesNotMatch(JSON.stringify(env.TACreationRecords.portable(last())),/East7/);
  const safe=await model.runTask('create:character',brief);
  assert.equal(safe.character.description,'駅に[redacted]がある');
  assert.doesNotMatch(JSON.stringify(env.TACreationRecords.portable(last())),/K5t3/);
  assert.equal((await model.runTask('create:character',brief)).character.description,'East7th and K5t3rd');
});

test('D03 protocol field names and local work-kind enums do not count as header echoes',async()=>{
  const {env,model,responses,last}=setup();
  const headers={'X-Route':'character','X-Region':'description','X-Token':'tiny'};
  model.save({customHeaders:headers});
  const valid=JSON.stringify({character:{name:'Harper',description:'At sea'}});
  responses.push(chat(valid),chat(valid.replace('At sea','description')));
  const result=await model.runTask('create:character',{brief:'tiny.'});
  assert.equal(result.character.description,'At sea');
  assert.equal(last().output,valid);
  assert.deepEqual(plain(last().workKinds),['character']);
  assert.doesNotMatch(JSON.stringify(env.TACreationRecords.portable(last())),/tiny/);
  await assert.rejects(model.runTask('create:character',brief),{code:'header-echo'});
  assert.equal(last().output,'');
});
