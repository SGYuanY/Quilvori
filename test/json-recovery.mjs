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
  assert.deepEqual(plain(saved),{result:{character:{name:'June',tags:['a','b'],description:'day\nnight'}},count:3,discarded:1});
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
  await assert.rejects(model.continueOutput(first),{code:'incomplete-output'});
  const second=last();
  assert.equal(second.output,prefix+' over the harbor');
  assert.equal(second.recovery.round,1);
  await assert.rejects(model.continueOutput(first));
  const result=await model.continueOutput(second);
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

test('manual continuations stop after two rounds and cannot bypass business validation',async()=>{
  const {env,model,calls,responses,last}=setup();
  responses.push(chat(prefix),chat(' at dusk'),chat(' near the pier','length'));
  await assert.rejects(model.runTask('create:character',brief));
  for(const round of [1,2]){
    const row=last();
    await assert.rejects(model.continueOutput(row));
    assert.equal(last().recovery.round,round);
  }
  await assert.rejects(model.continueOutput(last()));
  assert.equal(calls.length,3);
  assert.equal(env.NIJANCreationOutput.salvage(last()).count,1);
  responses.push(chat(world+',{"comment":"Dark","content":"','length'),chat('"}]}}'));
  await assert.rejects(model.runTask('create:world',brief));
  await assert.rejects(model.continueOutput(last()));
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
  const {record,result}=await model.continueOutput(last());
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
