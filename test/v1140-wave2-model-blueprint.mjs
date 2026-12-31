import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const scripts=['prompt-presets','story-rules','story-turn','formats','store','personas','text-analysis','context-tools',
  'entry-impact','library-actions','creation','creation-output','writing-references','work-outcomes',
  'creative-batch','record-edits','creation-records','work-backup','context-assembler','pair-review',
  'authoring-preview','ai-tasks','history','model-providers','model']
  .map(name=>new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
function setup(config={}){
  const profile={baseUrl:'https://example.invalid/v1',providerId:'custom',protocol:'chat',model:'fixture',
    key:'offline-fixture-only',...config};
  const storage=new Map([['nijan-model',JSON.stringify(profile)]]);
  const app=vm.createContext({structuredClone,crypto:webcrypto,URL,AbortController,TextEncoder,TextDecoder,Uint8Array,
    Response,ReadableStream,DOMException,Event,CustomEvent,Blob,atob,btoa,performance,setTimeout,clearTimeout,
    localStorage:{getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    fetch:()=>assert.fail('unexpected provider request')});
  for(const script of scripts)script.runInContext(app);
  const lib=app.TAStore.emptyLibrary();
  app.TALibraryDB={identity:()=>'local',database:()=>({})};
  app.TAUI={state:{lib},async commitLibrary(next){app.TAUI.state.lib=next;}};
  return {app,lib,storage,bp:app.TAWorldBlueprint,model:app.NIJANModel,live:()=>app.TAUI.state.lib};
}
const sse=data=>'data: '+JSON.stringify(data)+'\n\n';
const usage={prompt_tokens:2010,completion_tokens:352,prompt_tokens_details:{cached_tokens:1800}};
const stats={inputTokens:2010,outputTokens:352,cachedInputTokens:1800};
const lengthFrame=sse({choices:[{delta:{content:'雾港',reasoning_content:'潮汐'},finish_reason:'length'}]});
function streamed(chunks,type='text/event-stream'){
  return new Response(new ReadableStream({start(controller){
    for(const chunk of chunks)controller.enqueue(new TextEncoder().encode(chunk));
    controller.close();
  }}),{headers:{'content-type':type}});
}

test('Q28 Chat freezes truncated text and counts cumulative usage in the same or a later SSE chunk',async()=>{
  const {app,model}=setup();
  const tail=sse({choices:[],usage})+sse({choices:[],usage});
  const late=sse({choices:[{delta:{content:'多余正文',reasoning_content:'额外思考'},finish_reason:'stop'}]});
  for(const chunks of [[lengthFrame+tail+'data: [DONE]\n\n'],[lengthFrame,late,tail.slice(0,25),tail.slice(25)]]){
    app.fetch=async()=>streamed(chunks);
    await assert.rejects(model.testMessage('雾港'),{code:'incomplete-output'});
    const record=model.history().at(-1);
    assert.deepEqual(structuredClone(record.usageStats),stats);
    assert.deepEqual([record.output,record.reasoning,record.stopReason,record.status],['雾港','潮汐','length','error']);
  }
  assert.equal(model.history().length,2);
});

test('Q28 a missing trailer ends on the existing accounting deadline and cancellation still wins',async()=>{
  for(const cancel of [false,true]){
    const {app,model}=setup(),stop=new AbortController();
    const timers=new Map();
    let cancelled=false;
    app.setTimeout=(fn,ms)=>{timers.set(fn,ms);return fn;};
    app.clearTimeout=fn=>timers.delete(fn);
    app.fetch=async()=>new Response(new ReadableStream({
      start(controller){controller.enqueue(new TextEncoder().encode(lengthFrame));},
      cancel(){cancelled=true;},
    }),{headers:{'content-type':'text/event-stream'}});
    const result=assert.rejects(model.testMessage('雾港',{signal:stop.signal}),{code:cancel?'cancelled':'incomplete-output'});
    await new Promise(resolve=>setImmediate(resolve));
    const expire=[...timers.keys()].find(fn=>timers.get(fn)===2000);
    assert.equal(typeof expire,'function');assert.equal(cancelled,false);
    if(cancel)stop.abort();else expire();
    await result;assert.equal(timers.size,0);
    const record=model.history().at(-1);
    assert.equal(record.output,'雾港');assert.equal(record.usageStats,undefined);assert.equal(cancelled,true);
  }
});

test('Q28 Ollama retains final token counters before reporting length and accepts a separate accounting frame',async()=>{
  const {app,model}=setup({providerId:'ollama'});
  const ending={done:true,done_reason:'length',message:{content:'雾港'},prompt_eval_count:2010,eval_count:352};
  for(const extra of [[],[{usage}]]){
    app.fetch=async()=>streamed([ending,...extra].map(row=>JSON.stringify(row)+'\n'),'application/x-ndjson');
    await assert.rejects(model.testMessage('雾港'),{code:'incomplete-output'});
    const record=model.history().at(-1);
    assert.deepEqual(structuredClone(record.usageStats),extra.length?stats:{inputTokens:2010,outputTokens:352});
    assert.equal(record.stopReason,'length');assert.equal(record.output,'雾港');
  }
});

test('Q29 real local validation stops the five-row queue once, then a repaired profile can resume the idle rows',async()=>{
  for(const [invalid,code] of [[{key:''},'invalid-key'],[{baseUrl:''},'invalid-url'],[{model:''},'no-model']]){
    const {app,bp,model,lib}=setup(invalid),p=bp.project(),queue=bp.queue(p,()=>lib);
    assert.equal(p.rows.length,5);
    let calls=0;
    app.fetch=async()=>{
      calls++;
      return Response.json({choices:[{message:{content:JSON.stringify({content:'雾港'})},finish_reason:'stop'}]});
    };
    await assert.rejects(model.testMessage('预检'),{code});
    await queue.run();
    assert.equal(calls,0);assert.equal(queue.running,false);
    assert.deepEqual(Array.from(p.rows,r=>r.state),['error','idle','idle','idle','idle']);
    model.save({model:'fixture',baseUrl:'https://example.invalid/v1',key:'offline-fixture-only'});
    await queue.run();
    assert.equal(calls,4);assert.deepEqual(Array.from(p.rows,r=>r.state),['error','done','done','done','done']);
    await queue.rewrite(p.rows[0].id);
    assert.equal(calls,5);assert.ok(p.rows.every(r=>r.state==='done'));
  }
});

test('Q29 required configuration errors halt, while a single invalid entry does not halt later rows',async()=>{
  for(const code of ['no-endpoint','invalid-key','no-model','auth-failed','missing-key',401,'403','invalid-output','protocol-error']){
    const {model,bp,lib}=setup(),p=bp.project();
    let calls=0;
    model.runTask=async()=>{if(!calls++)throw Object.assign(Error(String(code)),{code});return {content:'雾港'};};
    await bp.queue(p,()=>lib).run();
    const local=code==='invalid-output' || code==='protocol-error';
    assert.equal(calls,local?5:1);assert.equal(p.rows[0].state,'error');
    assert.ok(p.rows.slice(1).every(r=>r.state===(local?'done':'idle')));
  }
});

const hits=(app,entry,...texts)=>texts.map(text=>app.TAContext.simulate({entries:[entry]},text).selected.length);
test('Q30 inherited NOT ANY, matching options and outlets survive checkpoints, adoption, expansion and ST export',async()=>{
  const {app,bp,lib,live}=setup();
  const gate={id:0,comment:'雾港',keys:['港口'],secondaryKeys:['封锁'],constant:false,selective:true,
    selectiveLogic:2,caseSensitive:true,matchWholeWords:false,content:'潮汐'};
  const outlet={id:1,comment:'晴天',position:'outlet',outletName:'setting',constant:true,content:'海面晴朗。',
    selective:false,selectiveLogic:3,caseSensitive:false,matchWholeWords:true};
  lib.worldBooks=[{id:0,name:'雾港',entries:[gate,outlet]}];
  const p=bp.project({title:'雾港副本',rows:bp.extract(lib,'0').map(row=>({...row,source:'inherit'}))});
  await bp.queue(p,()=>lib).run();
  bp.save(p);
  const restored=bp.load();
  await bp.commit(restored);
  const book=live().worldBooks.at(-1),formats=app.TAFormats;
  for(const copy of [book,formats.worldInfoToBook(formats.bookToWorldInfo(book)),
    formats.worldInfoToBook(formats.bookToCharacterBook(book),'',true)]){
    const [a,b]=copy.entries;
    assert.deepEqual(hits(app,a,'港口','港口封锁'),[1,0]);
    for(const [source,entry] of [[gate,a],[outlet,b]])
      for(const k of ['selective','selectiveLogic','caseSensitive','matchWholeWords','outletName'])
        assert.equal(entry[k],source[k] ?? '',k);
    const assembled=app.TAContextAssembler.assemble({book:copy,card:{description:'{{outlet::setting}}'}});
    assert.equal(assembled.blocks[0].text,outlet.content);
  }
  assert.deepEqual(hits(app,gate,'港口','港口封锁'),[1,0]);
});

test('Q30 old checkpoints keep safe defaults, invalid trigger metadata and unnamed outlets cannot enter the library',async()=>{
  const {bp,storage,live}=setup();
  const p=bp.project({title:'雾港',rows:[{comment:'海岸',position:'outlet',state:'done',content:'潮汐'}]});
  bp.save(p);
  const old=JSON.parse(storage.get(bp.key)),r=old.project.rows[0];
  delete r.selectiveLogic;delete r.caseSensitive;delete r.matchWholeWords;
  storage.set(bp.key,JSON.stringify(old));
  const restored=bp.load(),row=restored.rows[0];
  assert.deepEqual([row.selectiveLogic,row.caseSensitive,row.matchWholeWords],[0,null,null]);
  await assert.rejects(bp.commit(restored),/出口/);
  assert.equal(live().worldBooks.length,0);
  for(const wrong of [{selectiveLogic:4},{caseSensitive:'false'},{matchWholeWords:1}]){
    storage.set(bp.key,JSON.stringify({...old,project:{...old.project,rows:[{...r,...wrong}]}}));
    assert.throws(()=>bp.load(),/蓝图/);
  }
});

test('Q30 direct and blueprint application of the same imported preset agree on native trigger metadata',async()=>{
  for(const legacy of [false,true]){
    const {app,bp,lib,live}=setup(),presets=app.TAAuthoringPresets;
    lib.worldBooks=[{id:0,name:'雾港',entries:[]}];
    const source={id:0,comment:'航线',content:'航道开放。',keys:['港口'],secondaryKeys:['封锁'],constant:false,
      ...(!legacy && {selective:true,selectiveLogic:2,caseSensitive:true,matchWholeWords:false,position:'outlet',outletName:'setting'})};
    const pack=presets.exportPackage(presets.fromEntry(source));
    if(legacy)delete pack.presets[0].entryMeta.selective;
    const [preset]=presets.readPackage(JSON.stringify(pack));
    lib.authoringPresets=[preset];
    await presets.apply(preset,await presets.adapt(preset),{targetKind:'world_entry',bookId:'0',expected:lib.worldBooks[0]});
    const slot=bp.row();bp.attachPreset(slot,preset);
    const p=bp.project({title:'雾港副本',rows:[slot]});
    await bp.queue(p,live).run();await bp.commit(p);
    const [direct,viaBlueprint]=live().worldBooks.map(book=>Object.values(app.TAFormats.bookToWorldInfo(book).entries)[0]);
    for(const key of ['selective','selectiveLogic','caseSensitive','matchWholeWords','outletName'])
      assert.equal(viaBlueprint[key],direct[key],key);
    assert.deepEqual(hits(app,live().worldBooks[1].entries[0],'港口','港口封锁'),legacy?[0,1]:[1,0]);
  }
});

test('Q31 secondary keys gate new nonconstant slots by default and respect a persisted explicit opt-out',async()=>{
  const {app,bp,live}=setup();
  const slot={keys:['小岛'],secondaryKeys:['清晨'],comment:'航道',content:'晨雾',state:'done'};
  const p=bp.project({title:'雾港',rows:[slot,{...slot,selective:false}]});
  bp.save(p);await bp.commit(bp.load());
  const book=live().worldBooks[0];
  for(const copy of [book,app.TAFormats.worldInfoToBook(app.TAFormats.bookToWorldInfo(book))]){
    assert.deepEqual(Array.from(copy.entries,e=>e.selective),[true,false]);
    assert.deepEqual(hits(app,copy.entries[0],'小岛','小岛清晨'),[0,1]);
    assert.deepEqual(hits(app,copy.entries[1],'小岛','小岛清晨'),[1,1]);
  }
});

test('Q32 detaching a partial pin cannot promote it to the whole document on rewrite, including after reload',async()=>{
  const {app,bp,lib}=setup();
  const text='第一段。\n\n第二段从未选择。';
  const doc={...app.TAWritingReferences.fromText('雾港.txt',text,'world'),id:0,edition:'a'};
  lib.writingReferences=[doc];
  const first=app.TAWritingSourceSession.select(doc,[doc.parts[0].key],{priority:'verbatim'});
  const p=bp.project({materials:[first],rows:[{id:0,comment:'雾港',source:'verbatim',referenceId:'0'}]});
  await bp.queue(p,()=>lib).run();
  assert.equal(p.rows[0].content,'第一段。');
  p.materials=[];bp.save(p);
  const resumed=bp.load(),r=resumed.rows[0],queue=bp.queue(resumed,()=>lib);
  r.locked=false;await queue.rewrite('0');
  assert.equal(r.content,'第一段。');assert.equal(r.state,'done');assert.equal(r.locked,false);
  assert.match(r.warning,/重新选择/);
  resumed.materials=[bp.selectDocument(doc,'verbatim')];
  await queue.rewrite(0);
  assert.equal(r.content,text);assert.equal(r.warning,'');assert.equal(r.locked,true);
});

test('Q37 Gemini, Vertex and Claude count the assembled playtest turns in place without adding cache markers',async()=>{
  const scenes=[[true,true,true],[false,true,true],[true,false,true],[false,false,false]];
  for(const [providerId,protocol] of [['custom','gemini'],['vertexai','gemini'],['custom','anthropic']]){
    const claude=protocol==='anthropic',vertex=providerId==='vertexai';
    const {app,model}=setup({providerId,protocol,vertexProjectId:'fixture',vertexAuthMode:'express'});
    const assembler=app.TAContextAssembler,requests=[];
    app.fetch=async(url,init)=>{
      requests.push(JSON.parse(init.body));
      if(url.endsWith(claude?'count_tokens':':countTokens'))return Response.json(claude?{input_tokens:10}:{totalTokens:10});
      return Response.json(claude?{content:[{type:'text',text:'雾港'}],stop_reason:'end_turn'}:
        {candidates:[{content:{parts:[{text:'雾港'}]},finishReason:'STOP'}]});
    };
    for(const [depth,post,history] of scenes){
      const card={id:0,name:'林微',description:history?'HEAD':'',first_mes:'GREETING',post_history_instructions:post?'POST':''};
      const book={id:0,entries:depth?[{id:0,content:'@D',constant:true,position:'at_depth',depth:1}]:[]};
      const assembled=assembler.assemble({card,book,...(history?{dialogue:'assistant: GREETING\nuser: LATEST'}:{greetingIndex:0})});
      const turns=assembler.toModelMessages(assembled);
      assert.deepEqual(Array.from(turns,t=>t.content),[...(history?['HEAD']:[]),'GREETING',...(depth?['@D']:[]),...(history?['LATEST']:[]),...(post?['POST']:[])]);
      const count=await model.countTokens(turns,{preserveOrder:true});
      assert.equal(count.tokens,10,count.message);
      await model.chat(turns);
      const [body,chat]=requests.splice(0);
      assert.doesNotMatch(JSON.stringify(body),/cache_control/);
      if(claude)assert.deepEqual(body,{model:chat.model,...(history?{system:chat.system}:{}),messages:chat.messages});
      else {
        const expected={contents:chat.contents,...(history?{systemInstruction:chat.systemInstruction}:{})};
        if(vertex)assert.deepEqual(body,{...expected,model:'projects/fixture/locations/global/publishers/google/models/fixture'});
        else assert.deepEqual(body,history?{generateContentRequest:{model:'models/fixture',...expected}}:expected);
      }
      if(depth && post){
        await model.countTokens(turns);
        const normal=requests.shift();
        assert.match(claude?normal.system:(normal.generateContentRequest ?? normal).systemInstruction.parts[0].text,/@D\n\nPOST/);
      }
    }
  }
});

test('Q37 a long Claude prefix keeps the same text blocks as playtest without any cache control in the count',async()=>{
  const {app,model}=setup({protocol:'anthropic'}),assembler=app.TAContextAssembler;
  const requests=[];
  app.fetch=async(url,init)=>{
    requests.push(JSON.parse(init.body));
    return Response.json(url.endsWith('count_tokens')?{input_tokens:1400}:
      {content:[{type:'text',text:'雾港'}],stop_reason:'end_turn'});
  };
  const turns=assembler.toModelMessages(assembler.assemble({
    card:{description:'海'.repeat(2000),post_history_instructions:'POST'},
    book:{id:0,entries:[{id:0,content:'@D',constant:true,position:'at_depth',depth:1}]},
    dialogue:'assistant: GREETING\nuser: LATEST',
  }));
  for(const prefixCache of [true,false]){
    model.save({prefixCache});
    assert.equal((await model.countTokens(turns,{preserveOrder:true})).tokens,1400);
    await model.chat(turns);
    const [count,{model:id,system,messages}]=requests.splice(0);
    assert.equal(!!system[0].cache_control,prefixCache);
    const expected=JSON.parse(JSON.stringify({model:id,system,messages},(key,value)=>key==='cache_control'?undefined:value));
    assert.deepEqual(count,expected);
  }
});
