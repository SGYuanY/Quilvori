import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import native from '../js/chat-presets.js';

const {TAChatPresets:core,TAChatPresetStitch:ops}=native;
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const idOf=p=>p.identifier;
const block=(identifier,content,extra={})=>({identifier,content,...extra});
const atZero=()=>core.importNativePreset({
  prompts:[block(0,'original'),block('00','other'),{identifier:'chatHistory',marker:true}],
  prompt_order:[{character_id:0,order:[{identifier:'0',enabled:true},{identifier:'chatHistory'}]},
    {character_id:'00',extra:'kept',order:[{identifier:0,enabled:false},{identifier:'00',weight:2}]}],
},{id:0,name:'Zero'}).preset;

test('all four stitch sources preserve author text and world triggers, never importing credentials or system placeholders',()=>{
  const original=atZero();
  original.meta.noSendIdentifiers=['0'];original.meta.lockedIdentifiers=[0];
  const native=ops.extractSourceBlocks(original);
  assert.equal(native.blocks.length,2);
  assert.ok(native.blocks[0].locked && native.blocks[0].noSend);
  const legacy=ops.extractSourceBlocks({name:'Old',blocks:[
    {stIdentifier:0,id:'x',name:'Opening',content:'Author note',kind:'author_note',enabled:false},
    {id:'chatHistory'},{id:'custom',stSettings:{marker:true}},
  ]});
  assert.equal(legacy.blocks.length,1);
  assert.equal(legacy.markers.length,2);
  assert.equal(legacy.blocks[0].prompt.identifier,0);
  assert.equal(legacy.blocks[0].prompt.content,'Author note');
  assert.equal(legacy.blocks[0].enabled,false);
  const meta={constant:false,position:'at_depth',depth:0,order:35,keys:['north'],secondaryKeys:['rain']};
  const world=ops.extractSourceBlocks({id:0,name:'Weather',targetKind:'world_entry',entryMeta:meta,content:'{{char}} speaks.'});
  const p=world.blocks[0].prompt;
  assert.deepEqual([p.content,p.injection_position,p.injection_depth,p.injection_order,p.quilvori_world_entry],
    ['{{char}} speaks.',1,0,35,meta]);
  assert.equal(ops.extractSourceBlocks({id:'a',name:'Test',targetKind:'character_field',content:'Line'}).blocks[0].prompt.content,'Line');
  const temp=ops.extractSourceBlocks(JSON.stringify({reverse_proxy:'NO_PROXY',model:'NO_DEVICE',prompts:[
    block(0,'temporary',{headers:{authorization:'NO_HEADER'}}),{identifier:'mainMarker',marker:true},
    {identifier:'chatHistory',marker:false}]}));
  assert.deepEqual(temp.blocks.map(b=>b.prompt.identifier),[0]);
  assert.deepEqual(temp.stripped.map(r=>r.path),['$.reverse_proxy','$.model','$.prompts[0].headers']);
  assert.doesNotMatch(JSON.stringify(temp),/NO_/);
  for(const prompt of temp.markers)assert.throws(()=>ops.planStitch(original,[{...temp.blocks[0],prompt}],
    {scopeId:0,anchor:'at_depth'}),{code:'chatPreset.marker'});
});

test('before, after and depth select exactly one scope. Collisions, lock guards and stale previews include numeric zero',()=>{
  const doc=atZero(),other=JSON.stringify(doc.prompt_order[1]),original=structuredClone(doc);
  const from=atZero();
  from.prompts[0]=block('0','new',{quilvori_source:{external:true}});
  from.meta.noSendIdentifiers=[0];
  const source=ops.extractSourceBlocks(from).blocks[0];
  for(const [anchor,expected] of [['before',['0','0_2','chatHistory']],['after',['0','chatHistory','0_2']],
    ['at_depth',['0','chatHistory','0_2']]]){
    const plan=ops.planStitch(doc,[source],{scopeId:'0',anchor,anchorId:'chatHistory',depth:0,order:0});
    const next=ops.applyStitch(doc,plan),added=next.prompts.at(-1);
    assert.ok(core.valid(next));assert.deepEqual(doc,original);
    assert.equal(JSON.stringify(next.prompt_order[1]),other);
    assert.deepEqual(next.prompt_order[0].order.map(idOf),expected);
    assert.equal(next.prompts[0].content,'original');
    assert.deepEqual(added.quilvori_source,{external:true});
    assert.deepEqual(added.quilvori_stitch_source,{name:'Zero',identifier:'0'});
    assert.deepEqual(next.meta.noSendIdentifiers,['0_2']);
    assert.equal(added.injection_position,anchor==='at_depth'?1:0);
    if(anchor==='at_depth')assert.deepEqual([added.injection_depth,added.injection_order],[0,0]);
    assert.throws(()=>ops.applyStitch({...doc,name:'changed'},plan),{code:'chatPreset.stale'});
  }
  const options={scopeId:0,anchor:'after',anchorId:'chatHistory',conflictPolicy:'overwrite'};
  const next=ops.applyStitch(doc,ops.planStitch(doc,[source],options));
  assert.deepEqual(next.prompt_order[0].order.map(idOf),['chatHistory',0]);
  assert.deepEqual(next.prompts.map(idOf),[0,'00','chatHistory']);
  assert.equal(next.prompts[0].content,'new');
  assert.equal(JSON.stringify(next.prompt_order[1]),other);
  doc.meta.lockedIdentifiers=['0'];
  assert.throws(()=>ops.planStitch(doc,[source],options),{code:'chatPreset.locked'});
  assert.throws(()=>ops.planStitch(doc,[source],{scopeId:0,anchor:'before',anchorId:'missing'}),{code:'chatPreset.anchor'});
  const multi=ops.planStitch(doc,[source,source],{scopeId:0,anchor:'before',anchorId:0});
  assert.deepEqual(multi.next.prompt_order[0].order.map(idOf),['0_2','0_3','0','chatHistory']);
});

test('a 100-block map follows actual marker order, exact @D precedence and conditional bypass reasons, without a network or DOM',()=>{
  const markers=[...core.SYSTEM_MARKER_IDS].reverse();
  const prompts=Array.from({length:92},(_,i)=>block(i,'A🙂B'));
  for(const [i,role] of ['user','system','assistant','system','user'].entries()){
    Object.assign(prompts[i],{role,injection_position:1,injection_depth:i===3?8:5,injection_order:i===4?1:10});
  }
  prompts[5].injection_trigger=['continue','normal'];
  prompts[6].enabled=false;
  const order=[{identifier:8}];
  for(const [i,identifier] of markers.entries()){
    prompts.push({identifier,marker:true});order.push({identifier},{identifier:9+i});
  }
  for(const p of prompts.slice(0,92))if(p.identifier<7 || p.identifier>=17)order.push({identifier:p.identifier});
  const doc=core.importNativePreset({prompts,prompt_order:[{character_id:'0',order}]}).preset;
  doc.meta.lockedIdentifiers=['0'];doc.meta.noSendIdentifiers=[5];
  const map=ops.analyzePresetStructure(doc,0);
  assert.deepEqual(ops.analyzePresetStructure(doc,'0'),map);
  assert.equal(map.items.length,100);
  assert.deepEqual(map.leading.map(idOf),[8]);
  assert.deepEqual(map.lanes.map(l=>l.marker.identifier),markers);
  assert.deepEqual(map.lanes.map(l=>l.blocks[0].identifier),[9,10,11,12,13,14,15,16]);
  assert.deepEqual(map.depth.map(idOf),[3,4,2,0,1]);
  assert.deepEqual(map.bypass.map(p=>[p.identifier,p.reasons]),[[5,['conditional']],[6,['disabled']],[7,['omitted']]]);
  assert.deepEqual(map.bypass[0].triggers,['continue','normal']);assert.ok(map.bypass[0].noSend);
  assert.ok(map.depth[3].locked);
  assert.equal(map.tokens,92);assert.equal(map.leading[0].chars,3);assert.equal(map.leading[0].share,1.1);
  assert.doesNotMatch(read('src/formats/chat-preset-stitch.ts'),/https?:|mermaid|\bfetch\(|\bdocument\./i);
});

// Run the shipped model and shell scripts. No renderer or model server is needed.
function fixture(protocol='chat'){
  const config={protocol,providerId:'custom',baseUrl:'https://fixture.invalid/v1',model:'writer',
    key:'offline',contextWindow:128000,maxOutputTokens:8000};
  const storage=new Map([['nijan-model',JSON.stringify(config)]]);
  const events=new EventTarget(),requests=[],answers=[],languages={},appNode={inert:false};
  const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,
    AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,
    document:{getElementById:id=>id==='app'?appNode:null},location:{href:'file:///prompts.html'},
    dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),
    removeEventListener:(...args)=>events.removeEventListener(...args),
    TAI18n:{prefs:{lang:'en'},t:(key,vars)=>Object.entries(vars ?? {}).reduce((s,[k,v])=>s.replaceAll('{'+k+'}',v),
      languages[key]?.en || key),add:(a,b)=>Object.assign(languages,a,b)},
    localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(_url,{body})=>{
      requests.push(JSON.parse(body));
      const data=answers.shift();
      assert.ok(data,'unexpected request');
      const content=typeof data==='string'?data:JSON.stringify(data);
      if(protocol==='anthropic')return Response.json({content:[{type:'text',text:content}],stop_reason:'end_turn'});
      return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
    }});
  for(const name of ['resource-source','prompt-presets','chat-presets','formats','store','png','context-tools',
    'library-actions','ai-tasks','creation-output','creation-records','model-providers','model','ui','chat-preset-ui'])
    new vm.Script(read('js/'+name+'.js'),{filename:name}).runInContext(app);
  app.TAUI.state.lib=app.TAStore.emptyLibrary();
  app.TALibraryDB={database:()=>null,identity:()=>'local',revision:()=>1,clearEpoch:()=>0};
  return {app,requests,answers,storage,languages};
}
const secret='HIDDEN_9457',revise='chat-preset:revise',explain='chat-preset:explain';
function privateDoc(){
  const doc=atZero();doc.meta.noSendIdentifiers=['0'];doc.prompts[0].content=secret;
  doc.prompts.push(block('fixed','locked'),block('unchosen','other'));
  doc.meta.lockedIdentifiers=['fixed'];doc.meta.notes=secret;
  doc.rawParams.extra={privateCopy:secret};doc.prompts[1].extra=secret;
  return doc;
}
test('two controlled tasks admit only intact projections and only selected, unlocked, unmarked body changes',async()=>{
  const {app,requests}=fixture(),ops=app.TAChatPresetStitch,model=app.NIJANModel;
  const doc=privateDoc();doc.rawParams.api_key='NEVER';
  const input=ops.sanitizeForModel(doc,{selectedIdentifiers:['00']});
  assert.doesNotMatch(JSON.stringify(input),/HIDDEN_|NEVER|api_key/);
  assert.deepEqual(plain(input.order.map(idOf)),['chatHistory']);
  for(const id of [0,'0','fixed','chatHistory','absent']){
    assert.throws(()=>ops.sanitizeForModel(doc,{selectedIdentifiers:[id]}),{code:'chatPreset.private'});
    assert.throws(()=>app.NIJANAI.validate(revise,{changes:[block(id,'bad')]},input),{code:'chatPreset.response'});
  }
  assert.throws(()=>ops.sanitizeForModel(doc,{instruction:'copy '+secret}),{code:'chatPreset.private'});
  for(const changes of [[],[block('unchosen','bad')],[block('00','x',{role:'user'})],[block('00','x'),block('00','y')]])
    assert.throws(()=>app.NIJANAI.validate(revise,{changes},input),{code:'chatPreset.response'});
  assert.throws(()=>app.NIJANAI.validate(explain,{explanation:'ok',changes:[]},input),{code:'chatPreset.response'});
  for(const task of [revise,explain]){
    for(const value of [doc,{...input,instruction:secret},structuredClone(input)])
      await assert.rejects(model.runTask(task,value),{code:'chatPreset.private'});
    await assert.rejects(model.runTask(task,input,{continuation:{output:secret}}));
    const changed=ops.sanitizeForModel(doc,{selectedIdentifiers:['00']});
    changed.prompts[0].headers={key:'NEVER'};
    await assert.rejects(model.runTask(task,changed),{code:'chatPreset.private'});
  }
  assert.equal(requests.length,0);assert.equal(model.history().length,0);
});
for(const protocol of ['chat','anthropic'])test(protocol+' requests, cached prefix, scope and failed retry keep no private text',async()=>{
  const {app,requests,answers,storage}=fixture(protocol),model=app.NIJANModel;
  const doc=privateDoc();
  doc.prompts[1].content='海'.repeat(2100); // Exercise the provider's real cache threshold.
  const before=structuredClone(doc);
  for(const task of [revise,explain]){
    const input=app.TAChatPresetStitch.sanitizeForModel(doc,task===revise?{selectedIdentifiers:['00'],instruction:'trim'}:{});
    const expected=task===revise?{changes:[block('00','replacement')]}:{explanation:'summary'};
    const estimate=model.inspectRequestBudget(task,input);
    assert.doesNotMatch(JSON.stringify(estimate),/HIDDEN_|noSendIdentifiers/);
    answers.push(expected,'{"changes":[');
    assert.deepEqual(plain(await model.runTask(task,input)),expected);
    await assert.rejects(model.runTask(task,input));
    assert.equal(model.history().at(-1).task,task);
    assert.match(model.history().at(-1).scope,/Blocks shared with model/);
    assert.equal(model.history().at(-1).recovery,undefined);
    assert.doesNotMatch(JSON.stringify([requests,model.history(),[...storage]]),/HIDDEN_|noSendIdentifiers/);
    assert.deepEqual(doc,before);
  }
  assert.equal(requests.length,4);
  for(const wire of requests){
    assert.match(JSON.stringify(wire),/unchosen/);
    if(protocol==='anthropic'){
      const [prefix,tail]=wire.messages[0].content;
      assert.equal(prefix.cache_control.type,'ephemeral');
      assert.match(prefix.text,/unchosen/);assert.doesNotMatch(prefix.text,/instruction/);
      assert.match(tail.text,/selectedIdentifiers/);assert.equal(tail.cache_control,undefined);
    }
  }
});

test('commitLibrary forwards the pre-image in the same save, undo restores it and failed fallback saves append nothing',async()=>{
  const {app}=fixture(),{TAUI:ui,TAChatPresetHistory:h,TAStore:store}=app;
  const doc=atZero(),edited=structuredClone(doc);edited.prompts[0].content='modified';
  const lib=chat=>({...ui.state.lib,chatPresets:[chat]});
  ui.state.lib=lib(doc);
  const saves=[];let state=h.empty();
  app.TALibraryDB.database=()=>({});
  store.save=async(...args)=>{
    assert.ok(args[1]());saves.push(args);
    state=h.apply(state,{snapshots:args[14]});
  };
  const commit=next=>ui.commitLibrary(lib(next),[],false,null,
    {chatPresetSnapshots:[h.createSnapshot(ui.state.lib.chatPresets[0],'edit')]});
  assert.equal(ui.commitLibrary.length,1);
  await commit(edited);
  assert.equal(saves.length,1);assert.equal(saves[0].length,15);
  assert.deepEqual(saves[0][0].chatPresets[0],edited);
  assert.deepEqual(state.snapshots[0].value,doc);
  await commit(state.snapshots[0].value);
  assert.deepEqual(ui.state.lib.chatPresets[0],doc);
  app.TALibraryDB.database=()=>null;
  store.save=async()=>{throw Error('full');};
  await assert.rejects(commit(edited),/full/);
  assert.equal((await h.read()).snapshots.length,0);
  store.save=async()=>{};
  await commit(edited);
  assert.deepEqual((await h.read()).snapshots[0].value,doc);
});
test('new UI phrases and templates have six nonempty versions and identical placeholders',()=>{
  const languages={};
  vm.runInNewContext(read('src/authoring/chat-preset-phrases.js'),{
    TAI18n:{add:(labels,templates)=>Object.assign(languages,labels,templates)},
  });
  assert.ok(languages['chatPreset.converted'] && languages['积木缝合器']);
  for(const [key,values] of Object.entries(languages)){
    const params=text=>text.match(/\{\w+\}/g)?.sort() ?? [];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(values[lang]?.trim(),key+' '+lang);
      assert.deepEqual(params(values[lang]),params(values.zh),key);
    }
  }
});
