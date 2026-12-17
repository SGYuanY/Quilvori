import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const brief={brief:'为海港守夜人设计一套互动设定。',availableCharacters:[{id:0,name:'临海'}]};
const fence=String.fromCharCode(96).repeat(3);
const polite=value=>'好的，这是整理后的结果。\n'+fence+'json\n'+JSON.stringify(value)+'\n'+fence+'\n希望对写作有帮助。';
const chat=(content,finish_reason='stop')=>({choices:[{message:{content},finish_reason}]});
const secret='synthetic-pass-for-testing';
function fixture(protocol='chat'){
  const storage=new Map([['nijan-model',JSON.stringify({protocol,baseUrl:'https://example.invalid/v1',model:'fixture',key:secret})]]);
  const calls=[],queue=[];
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,AbortController,setTimeout,clearTimeout,TextEncoder,TextDecoder,URL,atob,btoa,
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
    fetch:async(_url,{body})=>{
      calls.push(JSON.parse(body));
      assert.ok(queue.length,'unexpected billed request');
      const response=queue.shift();
      if(response instanceof Error)throw response;
      return response instanceof Response ? response : Response.json(response);
    }});
  for(const name of ['formats','store','context-tools','library-actions','entry-impact','authoring-preview','organize','pair-review',
    'work-outcomes','ai-tasks','creative-dialogue','creation-output','creation-records','creation','creative-batch','model-providers','model']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  }
  env.TARegexRunner={createRunner:()=>({run:async(pattern,samples,replacement)=>
    samples.map(sample=>env.TAFormats.regexTrial(pattern,sample,replacement)),cancel(){}})};
  const model=env.NIJANModel;
  const send=(task,raw,context=brief,options={})=>{
    queue.push(chat(typeof raw==='string'?raw:JSON.stringify(raw)));
    return model.runTask(task,context,options);
  };
  return {env,model,send,queue,calls,last:()=>model.history().at(-1)};
}

const status=()=>({title:'港口值勤表',tagName:'harbor',theme:'aurora',
  fields:[{type:'meter',label:'信任',value:'30',min:'0',max:'100',note:'仅作说明'}]});
const regex={name:'潮声',pattern:'/bell/g',replacement:'chime'};
const metadata={placement:[1,2],markdownOnly:true,promptOnly:false,trimStrings:['x',' y '],disabled:true,
  runOnEdit:true,substituteRegex:1,minDepth:0,maxDepth:8};

test('only the model boundary repairs optional status presentation, never executable fields or invalid data',async()=>{
  const {env,send,last}=fixture();
  for(const task of ['create:status','status:design']){
    const original=structuredClone(env.TAStatusAI.example);
    for(const update of [s=>delete s.status.motion,s=>s.status.accentColor='#8df',s=>s.summary='附注',s=>s.status.findRegex='x']){
      const raw=structuredClone(original);update(raw);
      assert.throws(()=>env.NIJANAI.validate(task,raw));
    }
    const raw={结果:{status:{...status(),description:'说明'},summary:'摘要',world:{name:'忽略'}}};
    const before=structuredClone(raw);
    const checked=await send(task,polite(raw));
    assert.deepEqual(plain(checked.status),{title:'港口值勤表',tagName:'harbor',theme:'aurora',
      motion:'shimmer',layout:'double',ornament:'star',accentColor:'#83d6ca',fields:[{type:'meter',label:'信任',value:30,min:0,max:100}]});
    assert.ok(last().ignored.includes('summary') && last().ignored.includes('world'));
    assert.equal(last().output,polite(before));
    env.NIJANCreationOutput.normalizeModule(task,raw,brief);
    assert.deepEqual(raw,before);
    assert.equal((await send(task,{...status(),accentColor:'#8df'})).status.accentColor,'#88ddff');
    const meter=status();
    Object.assign(meter.fields[0],{min:'0.000',value:'3e1',max:'1e2',stepLimit:'1.25',
      stages:[{min:'0',max:'49.999',label:'谨慎'},{min:'50',max:'100',label:'信赖'}]});
    assert.deepEqual(plain((await send(task,meter)).status.fields[0]),{type:'meter',label:'信任',value:30,min:0,max:100,
      stepLimit:1.25,stages:[{min:0,max:49.999,label:'谨慎'},{min:50,max:100,label:'信赖'}]});
    for(const update of [s=>s.status.motion=null,s=>s.status.layout='invalid',s=>s.status.tagName='script',
      s=>s.status.fields[0].value='101',s=>s.status.fields[0].value='1e500',s=>s.status.fields[0].value='',
      s=>s.status.fields[0].value='100.0000000000000001',s=>s.status.fields[0].value='-1e-500',
      s=>s.status.fields[0].replaceString='x',s=>s.status.findRegex='x',s=>s.findRegex='x',
      s=>s.status.title='<b>title</b>',s=>s.status.fields[0].label='<script>x</script>']){
      const invalid={status:status()};update(invalid);
      await assert.rejects(send(task,invalid));
      assert.equal(last().status,'error');assert.equal(last().result,undefined);
    }
  }
});

test('one fenced reply with prose is usable for copilot and regex, while extraction remains strict',async()=>{
  const {env,send}=fixture(),lib=env.TAStore.emptyLibrary();
  lib.characters=[{id:0,name:'临海',description:'每晚沿着海岸巡逻。'}];
  const input=env.TAEditorCopilot.build(lib,{page:'character',cardId:'0',bookId:null,cardFields:['description'],
    bookRange:'none',mode:'auto',selectedIds:[]},{instruction:'精简',language:'zh'},()=>500).input;
  const address={target:'character',id:0,field:'description'};
  const op={kind:'set',...address,value:'每晚巡海。',sources:[{...address,quote:'沿着海岸巡逻'}]};
  const checked=await send('copilot:revise',polite({summary:'压缩原句',suggestions:[op]}),input);
  assert.equal(checked.suggestions[0].value,op.value);
  const clarification={understanding:'精简描述',scopeNote:'角色',assumptions:[],questions:[]};
  assert.equal((await send('copilot:clarify',polite(clarification),input)).understanding,clarification.understanding);
  const edit=await send('regex:revise',polite({output:{regex:{...regex,...metadata,id:0},notes:'ST'}}),
    {brief:'全局替换',regex:{scriptName:'声响',findRegex:'bell',replaceString:'ding'},sample:'bell bell'});
  assert.deepEqual(plain(edit.regex),{findRegex:'/bell/g',replaceString:'chime'});
  assert.equal(edit.trial.after,'chime chime');
  assert.throws(()=>env.NIJANAI.validate('regex:revise',{regex:{...edit.regex,id:0}}));
  const pixel={type:'image',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA/gAAAAASUVORK5CYII='};
  for(const [task,result,context,options] of [
    ['vision:card',{description:'红色斗篷'},{fields:['description']},{images:[pixel]}],
    ['extract:lore',{entries:[{comment:'渡口',content:'日落通航',keys:['渡口']}]},{sourceText:'渡口日落通航。',character:false,world:true},{}],
  ]){
    await assert.rejects(send(task,polite(result),context,options),{code:'invalid-output'});
    await assert.rejects(send(task,polite(result)+'\n'+polite(result),context,options),{code:'invalid-output'});
  }
  await assert.rejects(send('create:status',polite(status())+'\n'+polite(status())),{code:'invalid-output'});
});

test('bare JSON admits bracketed notes and tags without consuming extra payloads, invalid escapes or open thoughts',()=>{
  const {model}=fixture(),body='{"summary":"[说明] <标签> {原文}"}';
  for(const text of ['[说明] <标签>\n'+body+'\n</标签> [附注]','[说明]'+body+'[完]','<标签>'+body+'</标签>','以下为结果：'+body+' [完成]']){
    assert.deepEqual(plain(model.parseJson(text)),JSON.parse(body));
  }
  for(const other of ['{}','[0]','["note"]','[null]','[]','[false]','{"x":','<think>未闭合','</analysis>',fence+'json\n{}\n'+fence]){
    for(const text of [other+'\n'+body,body+'\n'+other])assert.throws(()=>model.parseJson(text),/JSON/);
  }
  for(const broken of ['{"x":"\\q"}','{"x":true,,}','{"x":[}','{"x":undefined}','{"x":','prefix '+body]){
    assert.throws(()=>model.parseJson(broken),/JSON/);
  }
});

test('native regex flags reach a fresh script and aliases resolve through the actual creation proposal',async()=>{
  const {env,send,last}=fixture(),lib=env.TAStore.emptyLibrary();
  lib.regexScripts.push({id:0,scriptName:'existing'});
  const reply={result:{regex:{id:'0',...regex,...metadata,explanation:'仅供参考'},summary:'完成',character:{name:'不应创建'}}};
  const result=await send('create:regex',reply);
  assert.ok(last().ignored.includes('summary') && last().ignored.includes('character'));
  const plan=env.NIJANAI.proposal(lib,'create:regex',result,brief);
  assert.equal(plan.operations.length,1);
  const script=plan.operations[0].value;
  assert.equal(script.scriptName,'潮声');assert.equal(script.findRegex,'/bell/g');assert.equal(script.replaceString,'chime');
  for(const [key,value] of Object.entries(metadata))assert.deepEqual(plain(script[key]),value,key);
  assert.ok(!env.TAStore.sameId(script.id,0));assert.equal(lib.regexScripts.length,1);
  assert.equal((await send('create:regex',regex)).regex.scriptName,'潮声');
  await assert.rejects(send('create:regex',{...regex,pattern:'/[/g'}));
});

test('sections, memory, quick replies and prompt blocks accept unambiguous aliases but still enforce content rules',async()=>{
  const {send}=fixture();
  const result=await send('create:sections',{data:{style:{text:'  克制  '},pov:{custom:'第一人称'},bond:{content:'旧友'},notes:'解释'}});
  assert.deepEqual(plain(result.sections),{style:'  克制  ',pov:'第一人称',bond:'旧友'});
  const quick=await send('create:quick',{output:{name:'问候',items:[{title:'靠岸',content:'请靠岸。'}]}});
  assert.deepEqual(plain(quick.quick),{name:'问候',replies:[{label:'靠岸',message:'请靠岸。'}]});
  const prompt=await send('create:prompt',{name:'港湾',prompts:[{title:'场景',message:'薄雾弥漫。',role:'user'}]});
  assert.deepEqual(plain(prompt.prompt),{name:'港湾',blocks:[{name:'场景',content:'薄雾弥漫。',role:'user'}]});
  await assert.rejects(send('create:prompt',{name:'港湾',prompts:[{name:'场景',content:'薄雾',role:'tool'}]}));
  for(const key of ['html','body','content']){
    const {memory}=await send('create:memory',{[key]:'<p>上次见面在渡口。</p>'});
    assert.match(memory.html,/<section class="mem-section">.*<h2>.+?<\/h2>.*<p>上次见面在渡口。<\/p>.*<\/section>/s);
  }
  for(const body of ['<script>x()</script>','<p onclick="bad()">x</p>','<a href="JavaScript:x()">x</a>','<iframe src="about:blank"></iframe>']){
    for(const html of [body,'<section><h2>标题</h2>'+body+'</section>'])await assert.rejects(send('create:memory',{memory:{html}}));
  }
});

test('the remaining creation tasks unwrap envelopes without losing real notes or bypassing scoped IDs',async()=>{
  const {send}=fixture();
  for(const [kind,value] of Object.entries({
    chat:{name:'靠岸',messages:[{name:'临海',mes:'午安',is_user:false}]},
    group:{name:'渡口',members:[{characterId:'0',talkativeness:0.5}]},
    timeline:{notes:[{title:'雾',body:'误航',floor:0}],beats:[{title:'灯',summary:'回港'}]},
    graph:{nodes:[{label:'临海',characterId:0},'领航员'],edges:[{from:'临海',to:'领航员',label:'搭档'}]},
    script:{name:'相遇',beats:[{speaker:'narrator',line:'船到了。'}]},
    backup:{note:'保存于本机。'},
  })){
    assert.deepEqual(plain((await send('create:'+kind,{data:{[kind]:value,summary:'忽略'}}))[kind]),value);
    assert.deepEqual(plain((await send('create:'+kind,{result:value}))[kind]),value);
  }
  await assert.rejects(send('create:group',{name:'未知',members:[{characterId:1}]}));
  await assert.rejects(send('create:graph',{nodes:['甲'],edges:[{from:'甲',to:'乙',label:'未知'}]}));
});

async function batch(f,modules){
  const {env,model}=f,b=env.TACreativeBatch,delivered=[];
  const summary=await b.run({modules,active:()=>true,contextFor:()=>brief,
    request:(kind,context,offered)=>model.runTask('create:'+kind,context,{workKinds:offered,collectWorks:b.isWork(kind)}),
    deliver:async(kind,result)=>{assert.ok(result[kind]);delivered.push(kind);}});
  assert.deepEqual(plain(summary.delivered),delivered);
  return plain(summary);
}

test('C05 nested clarification suspends billing before any placeholder can reach a draft or subsequent context',async()=>{
  const ask={status:'needs_input',question:'请补充姓名？'};
  for(const [kind,payload] of [
    ['character',{character:{...ask,name:'示例'}}],
    ['character',{result:{spec:'chara_card_v3',data:{...ask,name:'示例'}}}],
    ['world',{world:{data:{...ask,name:'示例',entries:[{comment:'A',content:'B'}]}}}],
    ['sections',{sections:{style:{...ask,text:'示例'}}}],
  ]){
    const f=fixture();f.queue.push(chat(JSON.stringify(payload)),chat('{"note":"不应发送"}'));
    await assert.rejects(batch(f,[kind,'backup']),{code:'needs-input',message:ask.question});
    assert.equal(f.calls.length,1);assert.equal(f.last().status,'needs_input');assert.equal(f.last().result,undefined);
  }
  const f=fixture();f.queue.push(chat(JSON.stringify({character:{name:'示例'},world:ask})));
  await assert.rejects(batch(f,['character','world','backup']),{code:'needs-input'});
  assert.equal(f.calls.length,1);assert.equal(f.last().result,undefined);
});

test('C05 nested module errors stay independent and dialogue envelopes never validate error text as an answer',async()=>{
  const f=fixture();
  f.queue.push(chat('{"character":{"name":"海遥"},"world":{"error":"未完成","name":"示例","entries":[{"comment":"A","content":"B"}]}}'),
    chat('{"sections":{"style":{"error":"未完成","text":"示例"}}}'),chat('{"note":"完成"}'));
  const result=await batch(f,['character','world','sections','backup']);
  assert.deepEqual(result.delivered,['character','backup']);
  assert.deepEqual(result.issues.map(({kind,reason})=>[kind,reason]),[['world','未完成'],['sections','未完成']]);
  assert.equal(f.calls.length,3);assert.equal(f.model.history()[0].status,'partial');
  assert.equal(f.model.history()[1].errorCode,'model-error');
  for(const [task,body] of [['ideas',{ideas:['占位']}],['questions',{questions:['Which port?']}],['discuss',{reply:'占位'}]]){
    for(const [status,code] of [['error','model-error'],['needs_input','needs-input']]){
      await assert.rejects(f.send(task,{data:{status,question:'Which port?',...body}},{...brief,instruction:'继续'}),{code});
      assert.equal(f.last().status,status);assert.equal(f.last().result,undefined);
    }
  }
  const okay=await f.send('create:character',{character:{name:'海遥',description:{error:'作者原句',status:'needs_input'},
    extensions:{vendor:{status:'error'}}}});
  assert.match(okay.character.description,/作者原句/);
  assert.equal((await f.send('create:sections',{sections:{style:{text:'error: a line',meta:{error:'vendor'}}}})).sections.style,'error: a line');
  assert.equal((await f.send('discuss',{reply:'保留原句',extensions:{vendor:{status:'error'}}},{instruction:'继续'})).reply,'保留原句');
});

test('C06 module settlement is immediate, ordered and silent for a cancelled or superseded delivery',async()=>{
  const {env}=fixture(),events=[];
  let current=true;
  const run=env.TACreativeBatch.run;
  const summary=await run({modules:['sections','prompt','memory'],contextFor:()=>brief,active:()=>current,
    settle:(kind,row)=>events.push([kind,row?.reason ?? 'delivered']),
    async request(kind){
      if(kind==='sections')throw Object.assign(Error('review original'),{code:'invalid-result',recordId:0});
      assert.deepEqual(events[0],['sections','review original']);
      if(kind==='memory'){
        assert.deepEqual(events[1],['prompt','delivered']);
        current=false;throw new DOMException('Stopped','AbortError');
      }
      return {};
    },deliver:async()=>{}});
  assert.equal(summary.issues[0].recordId,0);
  assert.deepEqual(plain(summary.delivered),['prompt']);
  assert.deepEqual(events,[['sections','review original'],['prompt','delivered']]);
  current=true;
  const late=await run({modules:['sections'],active:()=>current,contextFor:()=>brief,
    request:async()=>({}),deliver:async()=>{current=false;},settle:()=>assert.fail('cancelled in the save queue')});
  assert.deepEqual(plain(late.delivered),[]);
});

test('failed first, middle and last modules retain their own records without discarding later drafts',async()=>{
  const f=fixture(),modules=['status','sections','regex','memory','quick','backup'];
  f.queue.push(chat('{"status":'),chat('{"style":"克制"}'),chat(JSON.stringify({...regex,pattern:'/[/g'})),
    chat('{"html":"<p>归港</p>"}'),chat('{"name":"值班","items":[{"title":"出发","content":"出海！"}]}'),
    chat('{"backup":{"note":"未完','length'));
  const result=await batch(f,modules);
  assert.deepEqual(result.delivered,['sections','memory','quick']);
  assert.deepEqual(result.issues.map(issue=>issue.kind),['status','regex','backup']);
  assert.equal(f.calls.length,modules.length);
  for(const issue of result.issues){
    const record=f.model.history().find(row=>row.id===issue.recordId);
    assert.equal(record.task,'create:'+issue.kind);
    assert.equal(record.error,issue.reason);
    assert.ok(record.output && record.status==='error');
  }
  const allBad=fixture();
  allBad.queue.push(chat('{"status":{"title":"无字段"}}'),chat('{"error":"没写完"}'));
  const failed=await batch(allBad,['status','quick']);
  assert.deepEqual(failed.delivered,[]);assert.equal(failed.issues.length,2);
});

test('a bad work or model error does not stop peers, and a combined reply is not billed twice',async()=>{
  const f=fixture();
  f.queue.push(chat('{"character":{"name":"海遥"},"world":{"name":"空书","entries":[]}}'),chat('{"note":"已备份"}'));
  const mixed=await batch(f,['character','world','backup']);
  assert.deepEqual(mixed.delivered,['character','backup']);
  assert.deepEqual(mixed.issues.map(issue=>issue.kind),['world']);
  assert.equal(mixed.issues[0].recordId,f.model.history()[0].id);assert.equal(f.calls.length,2);
  for(const code of ['invalid-output','incomplete-output','invalid-work','invalid-result','model-error']){
    const seen=[];
    const summary=await f.env.TACreativeBatch.run({modules:['regex','memory'],active:()=>true,contextFor:()=>brief,
      request:async kind=>{seen.push(kind);if(kind==='regex')throw Object.assign(new Error(code),{code});return {};},
      deliver:async()=>{}});
    assert.deepEqual(seen,['regex','memory']);assert.deepEqual(plain(summary.delivered),['memory']);
    assert.equal(summary.issues[0].reason,code);
  }
});

test('connection, HTTP, authentication, cancellation and explicit questions stop before any further billed work',async()=>{
  for(const broken of [
    ()=>new TypeError('Failed to fetch'),...([401,403,429,503].map(status=>()=>new Response('Rejected',{status}))),
    ()=>chat('{"status":"needs_input","question":"下一站在哪里？"}'),
    ()=>chat('{"status":"needs_input","question":"缺少哪段？","error":"信息不足"}'),
    ()=>sse([{choices:[{delta:{content:'{"status":'}}]}]),
  ]){
    for(const earlier of [false,true]){
      const f=fixture();
      if(earlier)f.queue.push(chat('{"style":"轻快"}'));
      f.queue.push(broken(),chat('{"note":"不应请求"}'));
      const pending=batch(f,earlier?['sections','status','backup']:['status','backup']);
      if(!earlier)await assert.rejects(pending);
      else{
        const summary=await pending;
        assert.deepEqual(summary.delivered,['sections']);
        assert.deepEqual(summary.issues.map(issue=>issue.kind),['status']);
        assert.ok(summary.issues[0].reason);
      }
      assert.equal(f.calls.length,earlier?2:1);assert.equal(f.queue.length,1);
    }
  }
  const {env}=fixture(),seen=[];
  await assert.rejects(env.TACreativeBatch.run({modules:['regex','memory'],active:()=>true,contextFor:()=>brief,
    request:async kind=>{seen.push(kind);throw new DOMException('Stopped','AbortError');},deliver:async()=>assert.fail('cancelled')}),
    {name:'AbortError'});
  assert.deepEqual(seen,['regex']);
});

const cutExamples={
  status:{status:status()},regex:{regex},sections:{style:{text:'沉着、简短的小句'}},
  memory:{html:'<p>前往港口</p>'},quick:{name:'常用',replies:[{label:'出航',message:'该出发了'}]},
  prompt:{name:'近岸',blocks:[{name:'语气',content:'白描'}]},
};
test('all six auxiliary drafts can continue a length-limited reply once, with original context and no saved credentials',async()=>{
  for(const [kind,value] of Object.entries(cutExamples)){
    const f=fixture(),raw=JSON.stringify(value),task='create:'+kind;
    const cut=raw.lastIndexOf('"')-1;
    f.queue.push(chat(raw.slice(0,cut),'length'),chat(raw.slice(cut)));
    await assert.rejects(f.model.runTask(task,brief,{workBatch:'round1',creationInput:{...brief,apiKey:secret}}),{code:'incomplete-output'});
    const row=f.last();
    assert.equal(row.status,'error');assert.equal(row.stopReason,'length');assert.equal(row.result,undefined);
    assert.match(row.error,/单次输出/);assert.match(row.error,/思考/);assert.match(row.error,/上下文/);
    assert.match(row.error,/续写|补全/);assert.match(row.error,/原稿/);
    assert.equal(row.recovery.batch,'round1');assert.deepEqual(plain(row.recovery.context),brief);
    assert.equal(f.env.TACreationRecords.portable(row).recovery,undefined);
    assert.ok(!JSON.stringify(row).includes(secret));assert.equal(f.env.NIJANCreationOutput.salvage(row),null);
    const completed=await f.model.continueOutput(row);
    assert.ok(completed.result[kind]);assert.equal(completed.record.status,'validated');
    assert.deepEqual(f.calls[1].messages.slice(0,2),f.calls[0].messages);
    assert.deepEqual(f.calls[1].messages[2],{role:'assistant',content:raw.slice(0,cut)});
    await assert.rejects(f.model.continueOutput(row));
    assert.equal(f.calls.length,2);
  }
});

const sse=events=>new Response(events.map(frame=>'data: '+JSON.stringify(frame)+'\n\n').join(''),
  {headers:{'content-type':'text/event-stream'}});
test('provider finish reasons distinguish generation caps from dropped streams, tool calls and oversized requests',async()=>{
  const prefix='{"memory":{"html":"<p>沿岸';
  for(const [protocol,reason,reply] of [
    ['gemini','MAX_TOKENS',{candidates:[{content:{parts:[{text:prefix}]},finishReason:'MAX_TOKENS'}]}],
    ['anthropic','max_tokens',{content:[{type:'text',text:prefix}],stop_reason:'max_tokens'}],
    ['responses','max_output_tokens',{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output_text:prefix}],
    ['responses','max_output_tokens',sse([{type:'response.output_text.delta',delta:prefix},
      {type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'max_output_tokens'}}}])],
    ['chat','length',sse([{choices:[{delta:{content:prefix},finish_reason:'length'}]}])],
  ]){
    const f=fixture(protocol);f.queue.push(reply);
    await assert.rejects(f.model.runTask('create:memory',brief),{code:'incomplete-output'});
    const row=f.last();
    assert.equal(row.stopReason,reason);assert.equal(row.output,prefix);assert.ok(row.recovery);
    assert.match(row.error,/单次输出/);assert.match(row.error,/思考/);assert.match(row.error,/上下文/);
  }
  for(const broken of [sse([{choices:[{delta:{content:prefix}}]}]),chat(prefix,'tool_calls')]){
    const f=fixture();f.queue.push(broken);
    await assert.rejects(f.model.runTask('create:memory',brief),{code:'incomplete-output'});
    assert.doesNotMatch(f.last().error,/单次输出/);
  }
  const f=fixture();
  await assert.rejects(f.model.runTask('create:memory',{brief:'字'.repeat(350001)}),/请求超过/);
  assert.equal(f.calls.length,0);
  for(const invalid of ['{} '+prefix,'{"memory":{"html":"\\q','<think>'+prefix]){
    f.queue.push(chat(invalid,'length'));
    await assert.rejects(f.model.runTask('create:memory',brief));
    assert.equal(f.last().recovery,undefined);
  }
  f.queue.push(chat(prefix,'length'),chat('<script>bad()</script></p>"}}'));
  await assert.rejects(f.model.runTask('create:memory',brief));
  await assert.rejects(f.model.continueOutput(f.last()));
  assert.equal(f.last().status,'error');assert.equal(f.last().result,undefined);
});

test('a rejected revision restores the virtual draft before its peers run and leaves adopted work untouched',async()=>{
  const {env}=fixture();
  const {TACreativeBatch:b,NIJANAI:ai,NIJANCreation:creation}=env;
  for(const adopted of [false,true]){
    const lib=env.TAStore.emptyLibrary(),result={regex:{scriptName:'夜航',findRegex:'bell',replaceString:'ring',...metadata}};
    const original={...ai.proposal(lib,'create:regex',result),result,batchId:0};
    original.operations[0].value.id=0;
    if(adopted)ai.commit(lib,original);
    const before=plain([lib,original]),{virtual}=creation.stageDrafts(lib,[original],['regex']);
    const expected=plain(virtual);
    const resultOf=await b.run({
      modules:['regex','backup'],active:()=>true,contextFor:()=>brief,
      request:async kind=>{
        if(kind==='regex')return {regex:{...result.regex,findRegex:'/[/g'}};
        assert.deepEqual(plain(virtual),expected,'a failed regex does not vanish from later requests');
        return {backup:{note:'保留前稿'}};
      },
      deliver:async(kind,value,context)=>b.plan(virtual,kind,value,context,{previous:kind==='regex'?original:undefined,batchId:'0'}),
    });
    assert.deepEqual(plain(resultOf.delivered),['backup']);
    assert.deepEqual(plain(resultOf.issues.map(issue=>issue.kind)),['regex']);
    assert.deepEqual(plain([lib,original]),before);
    assert.equal(virtual.regexScripts[0].id,0);assert.equal(virtual.regexScripts[0].replaceString,'ring');
  }
});

test('an empty or unchanged section rerun leaves pending text in the virtual library for later modules',async()=>{
  const {env}=fixture(),{TACreativeBatch:batch,NIJANCreation:creation,TAStore:store}=env;
  const lib=store.emptyLibrary();
  Object.assign(lib.sections.style,{on:true,text:'已入库',custom:'已入库'});
  const prior=batch.plan(structuredClone(lib),'sections',{sections:{style:'手改文风'}},brief,{batchId:0});
  const untouched=plain(prior);
  for(const style of ['', '   \n ', '已入库']){
    const {virtual}=creation.stageDrafts(lib,[prior],['sections','memory']);
    const summary=await batch.run({modules:['sections','memory'],active:()=>true,contextFor:()=>brief,
      request:async kind=>kind==='sections'?{sections:{style}}:{memory:{html:'<section><h2>档案</h2><p>记忆</p></section>'}},
      deliver:async(kind,result,context)=>{
        if(kind==='memory')assert.equal(virtual.sections.style.custom,'手改文风');
        return batch.plan(virtual,kind,result,context,{previous:kind==='sections'?prior:undefined,batchId:'0'});
      }});
    assert.deepEqual(plain(summary.delivered),['memory']);
    assert.deepEqual(plain(summary.issues.map(issue=>issue.kind)),['sections']);
    assert.deepEqual(plain(prior),untouched);assert.equal(lib.sections.style.custom,'已入库');
  }
  const {virtual}=creation.stageDrafts(lib,[prior],['sections']);
  const partial=batch.plan(virtual,'sections',{sections:{style:' ',pov:'第一人称'}},brief,{previous:prior,batchId:'0'});
  assert.deepEqual(plain(partial.result.sections),{style:'手改文风',pov:'第一人称'});
  assert.equal(virtual.sections.style.custom,'手改文风');assert.equal(virtual.sections.pov.custom,'第一人称');
});

test('retries and skipped peers cannot mislabel local memory or move another batch into a transfer',()=>{
  const {env}=fixture(),bundle=env.TACreationBundle;
  const plan=(kind,batchId,flags={})=>({task:'create:'+kind,batchId,operations:[{kind:'add',...flags}]});
  const plans=[plan('memory','0'),plan('quick',0),plan('world',0,{rejected:true}),plan('character','0'),plan('regex','elsewhere')];
  const receipt={plans:[plan('status','0'),plan('prompt','elsewhere')]};
  assert.deepEqual(plain(bundle.destinations(plans,0,receipt)),{
    pending:['character','quick','memory'],pack:['character','status','quick'],local:['memory'],
  });
  const completed=plans.map(p=>({...p,operations:p.operations.map(op=>op.rejected?op:{...op,applied:true})}));
  assert.deepEqual(plain(bundle.destinations(completed,'0',receipt)),{
    pending:[],pack:['character','status','quick'],local:['memory'],
  });
});

test('an actual read interruption stops the batch even after a recoverable output error',async()=>{
  const f=fixture();
  const dropped=new Response(new ReadableStream({
    start(controller){controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"{"}}]}\n\n'));},
    pull(controller){controller.error(new Error('read lost'));},
  }),{headers:{'content-type':'text/event-stream'}});
  f.queue.push(chat('{"style":false}'),dropped,chat('{"note":"do not bill"}'));
  await assert.rejects(batch(f,['sections','status','backup']),error=>{
    assert.equal(error.interrupted,true);assert.equal(error.code,'incomplete-output');
    assert.deepEqual(plain(error.issues.map(issue=>issue.kind)),['sections','status']);
    return true;
  });
  assert.equal(f.calls.length,2);assert.equal(f.queue.length,1);
  assert.doesNotMatch(f.last().error,/单次输出/);
});

test('a single oversized local projection skips transport without blocking smaller modules',async()=>{
  for(const large of [{...brief,created:{world:{scope:{overLimit:true,fitEntries:0}}}},{brief:'海'.repeat(350001)}]){
    const f=fixture();
    f.queue.push(chat('{"note":"已归档"}'));
    const summary=await f.env.TACreativeBatch.run({modules:['status','backup'],active:()=>true,contextFor:k=>k==='status'?large:brief,
      request:(k,input)=>f.model.runTask('create:'+k,input),deliver:async(k,result)=>assert.equal(result.backup.note,'已归档')});
    assert.equal(f.calls.length,1);assert.deepEqual(plain(summary.delivered),['backup']);
    assert.equal(summary.issues[0].kind,'status');assert.equal(summary.issues[0].recordId,undefined);
    assert.doesNotMatch(summary.issues[0].reason,/单次输出/);
  }
});

test('zero survives the creation record, continuation and final delivery as the same batch',async()=>{
  for(const [kind,prefix,tail] of [['character','{"character":{"name":"海','遥"}}'],['quick','{"quick":{"name":"海','风","items":[{"title":"灯","content":"潮水退了"}]}}']]){
    const f=fixture();
    f.queue.push(chat(prefix,'length'),chat(tail));
    await assert.rejects(f.model.runTask('create:'+kind,brief,{workBatch:0}),{code:'incomplete-output'});
    const prior=f.last();
    assert.ok(f.env.TAStore.sameId(prior.workBatch,'0') && f.env.TAStore.sameId(prior.recovery.batch,0));
    const {result,record}=await f.model.continueOutput(prior);
    assert.ok(result[kind]);assert.ok(f.env.TAStore.sameId(record.workBatch,0));
  }
});
