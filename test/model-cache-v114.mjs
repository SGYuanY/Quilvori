import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const read=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const key='nijan-model';
const chat=(content='{}',usage,finish_reason='stop')=>({choices:[{message:{content},finish_reason}],usage});
const gemini=(text='{}',usageMetadata)=>({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}],usageMetadata});
const claude=(text='{}',usage)=>({content:[{type:'text',text}],stop_reason:'end_turn',usage});
const sse=frames=>new Response(frames.map(frame=>'data: '+(typeof frame==='string'?frame:JSON.stringify(frame))+'\n\n').join(''),
  {headers:{'content-type':'text/event-stream'}});
const messages=[{role:'user',content:'Report'}];
const base={baseUrl:'https://example.invalid/v1',key:'default-fixture-secret',model:'global',protocol:'chat'};
function setup(stored=base,extra={}) {
  const values=new Map([[key,JSON.stringify(stored)]]),writes=[],requests=[],responses=[],events=new EventTarget();
  const translations={},lang='zh';
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,URL,AbortController,ReadableStream,Response,Uint8Array,
    TextEncoder,TextDecoder,atob,btoa,setTimeout,clearTimeout,Event,CustomEvent,
    addEventListener:(...args)=>events.addEventListener(...args),removeEventListener:(...args)=>events.removeEventListener(...args),
    dispatchEvent:e=>events.dispatchEvent(e),localStorage:{getItem:k=>values.get(k) ?? null,setItem:(k,v)=>{writes.push(k);values.set(k,v);}},
    TAI18n:{prefs:{lang},add(phrases,templates){Object.assign(translations,phrases,templates);},
      t(k,vars){return (translations[k]?.[lang] || k).replace(/\{(\w+)\}/g,(m,name)=>vars?.[name] ?? m);}},
    fetch:async(url,{body,headers})=>{
      requests.push({url,body:JSON.parse(body),headers});
      assert.ok(responses.length,'Unexpected model request');
      const reply=responses.shift();
      return reply instanceof Response ? reply : Response.json(reply);
    },...extra});
  for (const name of ['prompt-presets','story-rules','story-turn','formats','store','png','st-bundle','st-sync-merge',
    'text-analysis','context-tools','pair-review','authoring-preview','personas','dialogue-tests','context-assembler','playtest',
    'work-outcomes','ai-tasks','creation-output','creation-records','creative-dialogue','writing-references','model-providers','model'])
    vm.runInContext(read(name),env,{filename:name+'.js'});
  const api=env.NIJANModel,history=env.TASystemMessages.create();
  events.addEventListener('nijan-task',e=>history.task(e.detail));
  return {env,api,requests,responses,history,values,writes,translations,last:()=>api.history().at(-1)};
}

test('named requests open their own sealed keys, extra headers and model limits without selecting a profile',async()=>{
  const stored={format:2,active:'global',storageRevision:'saved',profiles:[
    {id:'global',name:'Main',config:{providerId:'openai',model:'',protocol:'chat'}},
    {id:'one',name:'First draft',config:{providerId:'deepseek',model:'deepseek-chat',protocol:'chat'},models:[
      {id:'deepseek-chat',context:400000,maxTokens:12345}],sealedKey:'one-key',sealedCustomHeaders:'one-headers'},
    {id:'no-key',name:'Missing key',config:{providerId:'openai',model:'no-key'}},
    {id:'no-model',name:'Missing model',config:{providerId:'openai',model:''},sealedKey:'no-model-key'},
  ]};
  const vault=new Map([['one',['one-key','selected-secret']],['no-model',['no-model-key','missing-model-secret']],
    [JSON.stringify(['one','customHeaders']),['one-headers',JSON.stringify([{name:'X-Special',value:'route-secret'}])]]]);
  const {api,requests,responses,history,values,writes,last}=setup(stored,{TAModelKeyCodec:{
    registryState:read=>({...read(),revision:'saved'}),publishRegistry:()=>assert.fail('Unexpected registry write'),
    async open(id,sealed){const [expected,value]=vault.get(id);assert.equal(sealed,expected);return value;},
  }});
  await api.ready;
  assert.equal(api.configured(),false);
  assert.equal(api.configured('one'),true);
  assert.equal(api.capabilities('one').maxTokens,12345);
  assert.equal(api.requestLimit(undefined,'one'),1200000);
  assert.equal(api.requestLimit(),350000);
  const choices=api.listProfiles();
  assert.deepEqual(Object.keys(choices[1]),['id','name','providerId','providerLabel','protocol','model','ready']);
  assert.deepEqual(plain(choices[1]),{id:'one',name:'First draft',providerId:'deepseek',providerLabel:'DeepSeek',
    protocol:'chat',model:'deepseek-chat',ready:true});
  assert.doesNotMatch(JSON.stringify(choices),/secret|sealed|header|one-key/i);
  const options={profileId:'one'};
  responses.push(chat('a'),chat('b'),chat('{"ok":true}'),chat('{"character":{"name":"Pilot"}}'));
  assert.equal((await api.complete(messages,options)).text,'a');
  assert.equal((await api.chat(messages,options)).text,'b');
  assert.ok((await api.askJson('utility',{instruction:'c'},undefined,options)).ok);
  const result=await api.runTask('create:character',{brief:'Draft'},options);
  assert.equal(result.character.name,'Pilot');
  assert.equal(requests[3].body.max_tokens,12345);
  for (const {url,headers,body} of requests) {
    assert.equal(url,'https://api.deepseek.com/v1/chat/completions');
    assert.ok(!Object.hasOwn(body,'max_completion_tokens'));
    assert.equal(headers.Authorization,'Bearer selected-secret');assert.equal(headers['X-Special'],'route-secret');
    assert.equal(body.model,'deepseek-chat');assert.equal(body.stream_options.include_usage,true);
    assert.ok(body.messages.every(row=>typeof row.content==='string'));
  }
  for (const row of [...api.history(),...history.list('ai')]) {
    assert.equal(row.provider,'DeepSeek');assert.equal(row.profileName,'First draft');assert.equal(row.model,'deepseek-chat');
    assert.doesNotMatch(JSON.stringify(row),/route-secret|selected-secret/);
  }
  for (const [profileId,code] of [['gone','profile-missing'],['no-key','invalid-key'],['no-model','no-model']]) {
    assert.equal(api.configured(profileId),false);
    await assert.rejects(api.complete(messages,{profileId}),err=>err.code===code && /[\u4e00-\u9fff]/.test(err.message));
    await assert.rejects(api.askJson('Check','x',undefined,{profileId}),{code});
    await assert.rejects(api.chat(messages,{profileId}),{code});
    await assert.rejects(api.runTask('create:character',{brief:'Test'},{profileId}),{code});
  }
  assert.equal(requests.length,4);assert.equal(last().profileName,'First draft');
  assert.equal(api.profiles().find(row=>row.active).id,'global');
  assert.equal(values.get(key),JSON.stringify(stored));assert.deepEqual(writes,[]);
});

test('picker labels suppress connection values even when a profile label repeats a custom header',async()=>{
  const {api}=setup({active:'fixture',profiles:[{id:'fixture',name:'Writer secret-route',
    config:{...base,customHeaders:[{name:'X-Special',value:'secret-route'}]}}]});
  await api.ready;
  const [choice]=api.listProfiles();
  assert.equal(choice.id,'fixture');assert.equal(choice.ready,true);
  assert.match(choice.name,/Writer/);
  assert.doesNotMatch(JSON.stringify(choice),/secret-route|X-Special/);
});

test('a Vertex Full choice signs only through its own desktop service account and redacts the temporary access token',async()=>{
  const account=JSON.stringify({project_id:'fixture',client_email:'writer@example.invalid',
    private_key:'-----BEGIN PRIVATE KEY-----\nfixture-only\n-----END PRIVATE KEY-----'});
  const token='ephemeral-fixture-value',calls=[];
  const {api,requests,writes,history}=setup({active:'global',profiles:[
    {id:'global',name:'Main',config:base},{id:'vertex',name:'Vertex writer',config:{
      providerId:'vertexai',model:'gemini-writer',vertexAuthMode:'full',vertexServiceAccount:account}},
  ]},{nijanDesktop:{
    async vertexAccessToken({serviceAccount,requestId}){
      assert.equal(account,serviceAccount);calls.push(requestId);return {ok:true,accessToken:token,projectId:'fixture'};
    },
    async modelRequest(request,send){
      assert.equal(request.requestId,calls[0]);assert.equal(request.headers.Authorization,'Bearer '+token);
      assert.match(request.url,/aiplatform\.googleapis\.com\/v1\/projects\/fixture\/locations\/global\//);
      assert.doesNotMatch(JSON.stringify(request),/PRIVATE KEY|default-fixture/);
      send({type:'headers',status:200,headers:{'content-type':'application/json'}});
      send({type:'chunk',bytes:new TextEncoder().encode(JSON.stringify(gemini('answer '+token,
        {promptTokenCount:57,candidatesTokenCount:7,cachedContentTokenCount:42})))});
      return {ok:true};
    },async cancelModelRequest(){},
  }});
  const response=await api.chat(messages,{profileId:'vertex'});
  assert.equal(response.text,'answer [redacted]');
  assert.equal(response.record.profileName,'Vertex writer');
  assert.equal(response.record.usageStats.cachedInputTokens,42);
  assert.doesNotMatch(JSON.stringify([api.listProfiles(),api.history(),history.list()]),/PRIVATE KEY|fixture-only|ephemeral-fixture/);
  assert.equal(calls.length,1);assert.equal(api.load().model,'global');assert.deepEqual(writes,[]);assert.deepEqual(requests,[]);
});

test('canonical creation prefixes retain byte order, omit request metadata and preserve numeric IDs and array order',async()=>{
  const {api,requests,responses}=setup();
  assert.equal(api.canonicalJson({z:2,10:'ten',2:'two',a:[{y:0,x:false,requestId:'omit'},'last']}),
    '{"10":"ten","2":"two","a":[{"x":false,"y":0},"last"],"z":2}');
  for (const [protocol,providerId] of [['chat','custom'],['chat','openai'],['chat','deepseek'],['chat','ollama'],['responses','openai'],['cohere','cohere']]) {
    api.save({providerId,protocol,baseUrl:'https://fixture.invalid/v1',key:'writer-fixture',model:'fixture'});
    const answer='{"character":{"name":"Pilot"}}';
    const result=protocol==='responses'?{status:'completed',output_text:answer}:
      protocol==='cohere'?{finish_reason:'COMPLETE',message:{content:answer}}:chat(answer);
    const sent=[];
    for (const i of [0,1]) {
      const card=i ? {updatedAt:2,name:'港',id:0} : {id:0,name:'港',updatedAt:1};
      const context={reference:{card},brief:'Pilot',instruction:'Round '+i,requestId:'random-'+i,
        history:[i],clarifications:{answer:i},rewrite:i,followUpInstruction:'follow '+i,previousProposal:i,
        targetSlot:'slot-'+i,selectedAdvice:i,pinnedVerbatim:[{id:'0'}],lockedTargets:['name'],sessionMemoryDigest:'Keep'};
      const before=JSON.stringify(context);
      responses.push(result);
      await api.runTask('create:character',context);
      assert.equal(JSON.stringify(context),before);
      const body=requests.at(-1).body, rows=body.messages || body.input;
      assert.ok(rows.every(row=>typeof row.content==='string'));
      const [prefix,tail]=rows[1].content.split('\n\n');
      assert.match(prefix,/"card":\{"id":0,"name":"港"\}/);
      assert.match(prefix,/"sessionMemoryDigest":"Keep"/);
      assert.doesNotMatch(prefix,/timestamp|updatedAt|requestId|history|instruction|selectedAdvice|targetSlot/);
      assert.match(tail,/followUpInstruction/);assert.equal(JSON.parse(rows[1].content).rewrite,i);
      sent.push([rows[0].content,prefix]);
    }
    assert.deepEqual(sent[0],sent[1]);
  }
  api.save({providerId:'openai',protocol:'chat'});
  responses.push(chat('ok'));
  await api.complete([{role:'user',content:[{type:'text',text:'one'},{type:'text',text:'two'}]}]);
  assert.equal(requests.at(-1).body.messages[0].content,'onetwo');
});

test('only reusable Claude scenes with at least 1,024 static tokens opt into ephemeral writes',async()=>{
  const {api,requests,responses,env,last}=setup({...base,protocol:'anthropic'});
  const estimate=text=>env.TAContext.estimate(text,'claude').tokens;
  const below='界'.repeat(818),above=below+'a';
  assert.equal(estimate(below),1023);assert.equal(estimate(above),1023);
  const edge=below+'aa';
  assert.equal(estimate(edge),1024);
  const check=async(task,staticPrefix,expected,extra={})=>{
    responses.push(claude());
    await api.askJson('JSON only',{instruction:'界'.repeat(3000)},undefined,{task,staticPrefix,...extra});
    const body=requests.at(-1).body;
    const count=(JSON.stringify(body).match(/"cache_control"/g) || []).length;
    assert.equal(count,expected,task);assert.ok(count<=4);
    assert.equal(last().cacheMetadata.breakpoints,count);
    assert.equal(last().cacheMetadata.estimatedPrefixTokens,estimate(staticPrefix));
    if (count) {
      assert.deepEqual(body.system[0].cache_control,{type:'ephemeral'});
      const [prefix,tail]=body.messages[0].content;
      assert.deepEqual(prefix,{type:'text',text:staticPrefix,cache_control:{type:'ephemeral'}});
      assert.equal(tail.cache_control,undefined);
      assert.ok(JSON.parse(tail.text).instruction);
    }
  };
  assert.equal(api.load().prefixCache,true);
  await check('edit',below,0);
  for (const task of ['edit','pair-review','create:character','discuss','copilot:revise','continuation','world-blueprint'])
    await check(task,edge,2);
  for (const task of ['test','testMessage','vision:card','extract:lore','regex:revise','utility','verbatim-patch'])
    await check(task,edge,0);
  api.save({prefixCache:false});
  await check('pair-review',edge,0);
  api.save({prefixCache:true,protocol:'chat'});
  responses.push(chat());
  await api.askJson('JSON only',{n:3},undefined,{task:'edit',staticPrefix:{z:2,a:1}});
  assert.equal(requests.at(-1).body.messages[1].content,'{"a":1,"z":2}\n\n{"n":3}');
  assert.doesNotMatch(JSON.stringify(requests.at(-1).body),/cache_control/);
});

test('a truncated extract:lore reply gets Claude continuation caching at exactly 1,024 static tokens',()=>{
  const {env}=setup({...base,protocol:'anthropic'});
  const staticPart='界'.repeat(818)+'aa',dynamicPart='{"page":2}';
  const turns=[{role:'system',content:'JSON only'},{role:'user',content:staticPart+'\n\n'+dynamicPart},
    {role:'assistant',content:'{"entries":['},{role:'user',content:'Continue'}];
  const record={task:'extract:lore',reasoningEffort:'auto'};
  const body=env.TAModelProviders.transportBody('anthropic',turns,base,record,false,0,true,{staticPart,dynamicPart},true);
  assert.deepEqual(plain(record.cacheMetadata),{scene:'continuation',enabled:true,estimatedPrefixTokens:1024,breakpoints:2});
  assert.deepEqual(plain(body.system[0].cache_control),{type:'ephemeral'});
  assert.deepEqual(plain(body.messages[0].content),[
    {type:'text',text:staticPart,cache_control:{type:'ephemeral'}},{type:'text',text:dynamicPart}]);
  assert.deepEqual(plain(body.messages.slice(1)),turns.slice(2));
});

test('native Gemini separates the static text from the current instruction; a continuation retains its profile and prefix',async()=>{
  const {api,requests,responses,last}=setup({active:'g',profiles:[
    {id:'g',name:'Global',config:{...base,protocol:'gemini'}},
    {id:'draft',name:'Draft',config:{...base,protocol:'anthropic',model:'claude-writer',key:'closed-fixture'}},
  ]});
  const context={brief:'A story',reference:{card:{id:0,name:'Pilot',description:'港'.repeat(1300)}},instruction:'Draft'};
  responses.push(gemini('{"character":{"name":"Pilot"}}'));
  await api.runTask('create:character',context);
  const geminiBody=requests[0].body;
  assert.ok(geminiBody.systemInstruction.parts[0].text);
  const [a,b]=geminiBody.contents[0].parts;
  assert.deepEqual(JSON.parse(a.text),{reference:context.reference});
  assert.deepEqual(JSON.parse(b.text),{brief:'A story',instruction:'Draft'});
  assert.doesNotMatch(JSON.stringify(geminiBody),/cache_control/);
  const incomplete={...claude('{"character":{"name":"Pi'),stop_reason:'max_tokens'};
  responses.push(incomplete,claude('lot"}}',{input_tokens:8,output_tokens:3,cache_read_input_tokens:1500}));
  await assert.rejects(api.runTask('create:character',context,{profileId:'draft'}),{code:'incomplete-output'});
  const source=last();
  assert.deepEqual(plain(source.recovery.context),context);
  const {record,result}=await api.continueOutput(source);
  assert.equal(result.character.name,'Pilot');assert.equal(record.profileName,'Draft');
  assert.equal(record.cacheMetadata.scene,'continuation');assert.equal(record.usageStats.cachedInputTokens,1500);
  assert.deepEqual(requests[1].body.system,requests[2].body.system);
  assert.deepEqual(requests[1].body.messages[0],requests[2].body.messages[0]);
  assert.equal(requests[2].body.messages.length,3);
  assert.equal(requests[2].headers['x-api-key'],'closed-fixture');
  assert.equal(api.load().model,'global');
});

test('resuming a masked draft keeps the immutable local source and never sends expanded pin text',async()=>{
  const {api,env,responses,requests,last}=setup();
  const body='A'.repeat(3000)+'Private ending';
  const writingSelections=[{id:0,edition:'v1',name:'notes.txt',use:'facts',priority:'verbatim',note:'',
    parts:[{key:'description',label:'Portrait',text:body}]}];
  const input={brief:'Pilot',writingReferences:env.TAWritingSourceSession.request(writingSelections),
    currentDraft:{name:'Pilot',description:body}};
  responses.push(chat('{"character":{"name":"Pi',undefined,'length'),chat('lot"}}'));
  const pending=api.runTask('create:character',input,{writingSelections});
  input.brief='Changed during the call';
  await assert.rejects(pending,{code:'incomplete-output'});
  assert.equal(last().recovery.context.brief,'Pilot');
  assert.equal(last().recovery.context.currentDraft.description,body);
  const {result}=await api.continueOutput(last());
  assert.equal(result.character.name,'Pilot');
  assert.deepEqual(requests[1].body.messages.slice(0,2),requests[0].body.messages);
  for (const {body:wire} of requests) {
    assert.doesNotMatch(JSON.stringify(wire),/Private ending/);
    assert.equal(JSON.parse(wire.messages[1].content).currentDraft.description,'[[QV_PIN:1]]');
  }
});

test('ST before_char, after_char, @D and post-history stay in sequence through playtest and A/B calls',async()=>{
  const {api,env,requests,responses}=setup({active:'main',profiles:[
    {id:'main',name:'Global',config:base},{id:'ab',name:'Pair',config:{...base,model:'same-model'}},
    {id:'native',name:'Native',config:{...base,protocol:'anthropic'}},
    {id:'gem',name:'Gemini',config:{...base,protocol:'gemini'}},
  ]});
  const card={id:0,name:'Pilot',description:'CARD '+ '海'.repeat(1000),post_history_instructions:'POST',first_mes:'GREETING'};
  const book={id:'0',name:'Shore',entries:['before_char','after_char','at_depth'].map((position,id)=>({
    id,comment:position,content:position,constant:true,depth:1,position,
  }))};
  const lib={...env.TAStore.emptyLibrary(),characters:[card],worldBooks:[book]};
  const p=env.TAPlaytest;
  const state=p.appendUser(p.createSession({bookId:0},card),'LATEST');
  const {modelMessages}=p.buildTurn(state,lib),before=plain(modelMessages);
  const sequence=['before_char','CARD','after_char','GREETING','at_depth','LATEST','POST'];
  const ordered=wire=>{
    const indexes=sequence.map(label=>wire.indexOf(label));
    assert.ok(indexes.every((n,i)=>n>=0 && (!i || n>indexes[i-1])),JSON.stringify(indexes));
  };
  ordered(JSON.stringify(before));
  responses.push(chat('online'),claude('online'),gemini('online'));
  await api.chat(modelMessages);assert.deepEqual(requests[0].body.messages,before);
  const native=await api.chat(modelMessages,{profileId:'native'});
  ordered(JSON.stringify(requests[1].body));
  assert.equal(native.record.cacheMetadata.breakpoints,2);
  assert.equal(native.record.cacheMetadata.scene,'playtest');
  assert.doesNotMatch(JSON.stringify(requests[1].body.messages.at(-1)),/cache_control/);
  await api.chat(modelMessages,{profileId:'gem'});ordered(JSON.stringify(requests[2].body));
  assert.deepEqual(plain(modelMessages),before);
  env.TAUI={t:k=>k};
  const runner=env.TAAbPlaytestPanel.createRunner(),comparison={a:{modelMessages},b:{modelMessages}};
  responses.push(chat('A'),chat('B'));
  const out=await runner.run(comparison,()=>{},()=>true,'ab');
  assert.equal(out.state,'complete');assert.equal(out.a,'A');assert.equal(out.b,'B');
  for(const {body} of requests.slice(3)) {
    assert.equal(body.model,'same-model');assert.deepEqual(body.messages,before);
  }
  assert.equal(api.load().model,'global');
});

test('measured cache counts survive JSON and split SSE, persist in task messages, and never invent cache hits',async()=>{
  const {api,env,history,responses}=setup();
  const input=38200,output=45,hit=35400;
  const expected={inputTokens:input,outputTokens:output,cachedInputTokens:hit};
  const usage={prompt_tokens:input,completion_tokens:output,prompt_tokens_details:{cached_tokens:hit}};
  const claudeUsage={input_tokens:1800,cache_read_input_tokens:hit,cache_creation_input_tokens:1000};
  const geminiUsage={promptTokenCount:input,candidatesTokenCount:output,cachedContentTokenCount:hit};
  const cases=[
    ['chat',chat('a',usage)],
    ['chat',sse([{choices:[{delta:{content:'a'},finish_reason:'stop'}],usage:{prompt_tokens:input}},
      {choices:[],usage:{completion_tokens:output,prompt_cache_hit_tokens:hit}},'[DONE]'])],
    ['chat',sse([{choices:[{delta:{content:'a'},finish_reason:'stop'}]},{choices:[],usage},'[DONE]'])],
    ['responses',{status:'completed',output_text:'a',usage:{input_tokens:input,output_tokens:output,input_tokens_details:{cached_tokens:hit}}}],
    ['anthropic',claude('a',{...claudeUsage,output_tokens:output})],
    ['anthropic',sse([{type:'message_start',message:{usage:{...claudeUsage,output_tokens:0}}},
      {type:'content_block_delta',delta:{type:'text_delta',text:'a'}},
      {type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:output}},{type:'message_stop'}])],
    ['gemini',gemini('a',geminiUsage)],
    ['gemini',sse([gemini('a',{promptTokenCount:input}),{usageMetadata:{candidatesTokenCount:output,cachedContentTokenCount:hit}}])],
  ];
  for (const [protocol,response] of cases) {
    api.save({protocol});responses.push(response);
    const {record}=await api.chat(messages);
    const counts=protocol==='anthropic'?{...expected,cacheWriteTokens:1000}:expected;
    assert.deepEqual(plain(record.usageStats),counts);
    const row=history.list('ai').find(row=>row.taskId===record.id);
    assert.deepEqual(JSON.parse(row.usage),counts);
    assert.match(api.usageLabel(row.usage),/输入 38,200 Token · 命中缓存 35,400 Token/);
    if(protocol==='anthropic')assert.match(api.usageLabel(record.usage),/写入缓存 1,000 Token/);
  }
  api.save({protocol:'chat'});
  responses.push(chat('a',{prompt_tokens:7,completion_tokens:2}));
  const {record}=await api.chat(messages);
  assert.deepEqual(plain(record.usageStats),{inputTokens:7,outputTokens:2});
  assert.doesNotMatch(api.usageLabel(record.usageStats),/缓存/);
  assert.equal(api.usageLabel(undefined),'');
  assert.equal(env.TAModelProviders.normalizeUsage({prompt_cache_hit_tokens:0}).cachedInputTokens,0);
  assert.deepEqual(plain(env.TAModelProviders.normalizeUsage({prompt_cache_hit_tokens:-8,cache_creation_input_tokens:'bad'})),{});
});

test('Claude caches a stable system independently, keeping generation and counting blocks aligned',()=>{
  const {env,api}=setup({...base,protocol:'anthropic'});
  const providers=env.TAModelProviders,config=api.load();
  const below='海'.repeat(818),edge=below+'aa';
  const run=(task,system,prefix,expected,enabled=true)=>{
    const turns=[{role:'system',content:system},{role:'user',content:'draft'},{role:'system',content:'夜'.repeat(1000)}];
    const opts={...config,prefixCache:enabled},record={task,reasoningEffort:'auto'};
    const body=providers.transportBody('anthropic',turns,opts,record,false,0,true,prefix,false,120000,undefined,true);
    assert.equal(record.cacheMetadata.breakpoints,expected,task);
    assert.equal((JSON.stringify(body).match(/"cache_control"/g)||[]).length,expected);
    if(expected===1){
      assert.equal(record.cacheMetadata.estimatedPrefixTokens,1024);
      assert.deepEqual(plain(body.system),[{type:'text',text:edge,cache_control:{type:'ephemeral'}}]);
      assert.equal(typeof body.messages[0].content,'string');
    }
    const counted=providers.countBody(turns,opts,true,1,prefix,task);
    const wire=JSON.parse(JSON.stringify({model:config.model,system:body.system,messages:body.messages},
      (key,value)=>key==='cache_control'?undefined:value));
    assert.deepEqual(plain(counted),wire);
  };
  const short={staticPart:below,dynamicPart:'changing'};
  for(const task of ['first-card:draft','first-card:revise','world-blueprint:entry','persona-revise','preset:adapt',
    'edit','create:character','pair-review','copilot:revise']){
    run(task,edge,undefined,1);run(task,edge,short,1);
  }
  run('edit',below,short,0);run('edit',edge,short,0,false);
  run('edit',edge,{...short,staticPart:edge},2);
  for(const task of ['test','vision:card','extract:lore','regex:revise','utility','verbatim-patch'])run(task,edge,short,0);
});

test('a long mounted rule qualifies even when the creation task has no manuscript prefix',async()=>{
  const {env,api,requests,responses,last}=setup({...base,protocol:'anthropic'});
  const rule='街灯'.repeat(510);
  const binding={enabled:true,presetId:'0',scopeId:null,blockMode:'all_enabled',blockIds:[]};
  env.TAUI={state:{lib:{settings:{authoringBasePreset:{version:1,default:binding,byProfile:{}}},
    chatPresets:[{id:0,name:'Scene',meta:{noSendIdentifiers:[]},prompts:[{identifier:'light',role:'system',content:rule}],
      prompt_order:[{character_id:0,order:[{identifier:'light',enabled:true}]}]}]}}};
  responses.push(claude('{"character":{"name":"Pilot"}}'));
  await api.runTask('create:character',{brief:'At the airport'});
  const {system,messages}=requests[0].body;
  assert.ok(system[0].text.endsWith(rule));
  assert.deepEqual(system[0].cache_control,{type:'ephemeral'});
  assert.equal(last().cacheMetadata.breakpoints,1);
  assert.equal(last().cacheMetadata.estimatedPrefixTokens,env.TAContext.estimate(system[0].text,'claude').tokens);
  assert.doesNotMatch(JSON.stringify(messages),/cache_control|街灯/);
});
