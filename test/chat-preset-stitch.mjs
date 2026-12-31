import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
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

test('explicit and visual groups use source order and never select markers or dividers implicitly',()=>{
  const doc=atZero();
  doc.prompts.push({identifier:'title',name:'━━ Voice',content:''},{identifier:'empty',name:'=== End'});
  doc.prompt_order[0].order=['title','00','0','chatHistory','empty'].map(identifier=>({identifier}));
  const ids=group=>group.blocks.map(b=>b.prompt.identifier);
  const visual=ops.extractSourceBlocks(doc);
  assert.deepEqual(visual.groups.map(g=>[g.id,g.name,ids(g)]),[['title','━━ Voice',['00',0]]]);
  assert.ok(visual.groups[0].blocks.every(b=>visual.blocks.includes(b)));
  assert.equal(visual.groups[0].exclusive,undefined);
  doc.rawParams.extensions={quilvori_preset_ui:{version:1,scopes:[{scopeId:'0',
    groups:[{id:0,name:'Author group',members:[0,'missing','00','chatHistory','title'],exclusive:true}],
    presets:[],toggleableIdentifiers:[0,'00']}]}};
  const grouped=ops.extractSourceBlocks(doc);
  assert.deepEqual(grouped.groups.map(g=>[g.id,g.name,ids(g)]),[[0,'Author group',['00',0]]]);
  assert.equal(grouped.groups[0].exclusive,undefined);
  const target=atZero(),opts={scopeId:'0',anchor:'at_depth',conflictPolicy:'overwrite'};
  target.prompts[0].name='Original';
  const plan=ops.planStitch(target,grouped.groups[0].blocks,opts);
  assert.deepEqual(plan.changes.map(c=>c.id),['00',0]);
  assert.deepEqual(plan.crossScopeImpacts,[{id:'00',name:'00',scopeIds:['00']},{id:0,name:'Original',scopeIds:['00']}]);
  assert.deepEqual(ops.applyStitch(target,plan).prompt_order[1],target.prompt_order[1]);
  assert.deepEqual(ops.planStitch(target,grouped.groups[0].blocks,{...opts,conflictPolicy:'rename'}).crossScopeImpacts,[]);
});

test('authoring fragment IDs never turn a character field or world entry into a system marker',()=>{
  const doc=core.createDefaultChatPreset('Target');
  const meta={constant:false,keys:['fog'],secondaryKeys:['rain'],position:'at_depth',depth:2,order:17};
  for(const [id,targetKind] of [['scenario','character_field'],['chatHistory','world_entry']]){
    const source={id,targetKind,name:'Snippet',content:'Author text',
      ...(targetKind==='world_entry'?{entryMeta:meta}:{targetField:'scenario'})};
    const {blocks,markers}=ops.extractSourceBlocks(source);
    assert.deepEqual(markers,[]);assert.equal(blocks.length,1);
    const {prompt}=blocks[0];
    assert.equal(prompt.identifier,'fragment_'+id);
    assert.equal(prompt.marker,false);assert.equal(prompt.content,source.content);
    if(targetKind==='world_entry'){
      assert.deepEqual(prompt.quilvori_world_entry,meta);
      assert.deepEqual([prompt.injection_position,prompt.injection_depth,prompt.injection_order],[1,2,17]);
    }
    const options={scopeId:doc.meta.activeScopeId,anchor:'before',anchorId:id};
    const next=ops.applyStitch(doc,ops.planStitch(doc,blocks,options));
    assert.ok(core.valid(next));
    const order=ops.scopeOf(next).order.map(idOf);
    assert.equal(order[order.indexOf(id)-1],prompt.identifier);
    assert.equal(next.prompts.find(p=>p.identifier===id).marker,true);
    assert.equal(next.prompts.at(-1).content,source.content);
    const twice=ops.applyStitch(next,ops.planStitch(next,blocks,options));
    assert.equal(twice.prompts.at(-1).identifier,prompt.identifier+'_2');
  }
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

const meta=native.TAChatPresetUIMeta;
const settings=()=>({scopeId:'00',groups:[{id:0,name:'Voice',exclusive:true,members:['0','00'],vendor:2}],
  presets:[{id:'0',name:'First',enable:[0],disable:[]},{id:'00',name:'Second',enable:['00'],disable:['0']}],
  toggleableIdentifiers:['0','00'],extra:'untouched'});

test('decorated blank headings are visual only. Editing an unconfigured preset never writes the namespace',()=>{
  for(const line of ['━━','══','──','===','---','***']){
    const header=block(0,'  ',{name:line+' Weather '+line});
    assert.ok(ops.isSeparator(header));
    assert.ok(!ops.isSeparator({...header,content:' x '}));
    assert.ok(!ops.isSeparator({...header,marker:true}));
    assert.ok(!ops.isSeparator({...header,identifier:'chatHistory'}));
  }
  assert.ok(!ops.isSeparator(block(0,'',{name:'Blank'})));
  const doc=atZero(),before=structuredClone(doc);
  assert.equal(meta.read(doc).status,'absent');
  assert.equal(meta.configure(doc,0,null),doc);
  const edited=meta.controls(doc,'0').toggle(0,false);
  assert.equal(edited.prompt_order[0].order[0].enabled,false);
  assert.ok(!Object.hasOwn(core.exportNativePreset(edited),'extensions'));
  assert.deepEqual(doc,before);
});

test('clearing the last configured scope restores an extension-free native preset exactly',()=>{
  const doc=atZero(),before=structuredClone(doc);
  const zero={scopeId:'0',groups:[],presets:[],toggleableIdentifiers:[0]};
  const configured=meta.configure(meta.configure(doc,0,zero),'00',settings());
  const one=meta.configure(configured,'00',null);
  assert.deepEqual(meta.read(one,0).config.scopes,[zero]);
  const cleared=meta.configure(one,0,null);
  assert.ok(!Object.hasOwn(cleared.rawParams,'extensions'));
  assert.ok(!Object.hasOwn(core.exportNativePreset(cleared),'extensions'));
  assert.deepEqual(cleared,before);
  assert.deepEqual(doc,before);
  assert.equal(meta.read(configured).config.scopes.length,2);
});

for(const [id,code] of [['chatHistory','fixedBlock'],['sep','fixedBlock'],['missing','dangling']])
  test('configuration rejects '+id+' as a group member outside the toggle allowlist',()=>{
    const doc=atZero();
    doc.prompts.push(block('sep','  ',{name:'━━ Plot ━━'}));
    doc.prompt_order[0].order.push({identifier:'sep'});
    const before=structuredClone(doc);
    for(const exclusive of [false,true]){
      const group={id:0,name:'Group',members:['0',id],exclusive};
      assert.throws(()=>meta.configure(doc,'0',{scopeId:0,groups:[group],presets:[],toggleableIdentifiers:[0]}),
        {code:'chatPreset.'+code});
    }
    assert.deepEqual(doc,before);
  });

test('shortcut IDs match native scope and block IDs. Changing modes leaves shared definitions and other scopes untouched',()=>{
  const doc=atZero(),config=settings();
  doc.rawParams.extensions={vendor:[42]};
  const first=meta.configure(doc,'00',config);
  const zero={scopeId:0,groups:[],presets:[],toggleableIdentifiers:[]};
  const second=meta.configure(first,'0',zero);
  assert.equal(meta.read(second,'0').scope.scopeId,0);
  assert.deepEqual(meta.read(second,'00').scope,config);
  const before=structuredClone(second),actions=meta.controls(second,'00');
  const byHand=actions.toggle('0',true),mode=actions.applyPreset(0);
  assert.deepEqual(byHand,mode);
  assert.deepEqual(mode.prompt_order[1].order,[{identifier:0,enabled:true},{identifier:'00',weight:2,enabled:false}]);
  assert.deepEqual(mode.prompt_order[0],second.prompt_order[0]);
  assert.deepEqual(mode.prompts,second.prompts);
  assert.equal(mode.rawParams,second.rawParams);
  const other=meta.controls(mode,'00').applyPreset('00');
  assert.deepEqual(other.prompt_order[1].order.map(r=>r.enabled),[false,true]);
  assert.deepEqual(second,before);
  assert.throws(()=>meta.controls(second,0).toggle(0,false),{code:'chatPreset.notAllowed'});
  assert.throws(()=>actions.applyPreset('missing'));
  const ext=second.rawParams.extensions.quilvori_preset_ui;
  ext.custom={arbitrary:1};
  const changed=structuredClone(config);changed.groups[0].name='New';
  const renamed=meta.configure(second,'00',changed),stored=meta.read(renamed).config;
  assert.deepEqual(stored.custom,{arbitrary:1});assert.deepEqual(stored.scopes,[changed,zero]);
  const removed=meta.configure(renamed,'0',null);
  assert.deepEqual(meta.read(removed).config.scopes,[changed]);
  assert.deepEqual(meta.configure(removed,'00',null).rawParams.extensions,{vendor:[42]});
});

test('an exclusive peer or a preset target cannot escape locks, the allowlist, missing definitions or marker guards',()=>{
  const original=meta.configure(atZero(),'00',settings());
  for(const [code,mutate] of [
    ['chatPreset.locked',(doc)=>doc.meta.lockedIdentifiers=['00']],
    ['chatPreset.notAllowed',(_,s)=>s.toggleableIdentifiers=[0]],
    ['chatPreset.fixedBlock',doc=>doc.prompts[1].marker=true],
    ['chatPreset.dangling',doc=>doc.prompt_order[1].order.pop()],
    ['chatPreset.dangling',doc=>doc.prompts.splice(1,1)],
  ]){
    const doc=structuredClone(original);
    mutate(doc,meta.read(doc,'00').scope);
    const before=structuredClone(doc),controls=meta.controls(doc,'00');
    assert.equal(controls.toggleReason(0),code);
    assert.equal(controls.presetReason('0'),code);
    assert.throws(()=>controls.toggle('0',true),{code});
    assert.throws(()=>controls.applyPreset(0),{code});
    assert.deepEqual(doc,before);
  }
  const conflict=structuredClone(original);
  meta.read(conflict,'00').scope.presets[0].enable.push('00');
  assert.throws(()=>meta.controls(conflict,'00').applyPreset('0'),{code:'chatPreset.exclusiveConflict'});
  assert.throws(()=>meta.controls(atZero(),0).toggle('chatHistory',false),{code:'chatPreset.fixedBlock'});
  assert.throws(()=>meta.configure(atZero(),'00',{...settings(),toggleableIdentifiers:['deleted']}));
});

test('invalid v1 and future shortcut versions are non-destructive across ordinary edits',()=>{
  const scope=settings();
  for(const entry of [
    {version:2,scopes:[scope],custom:[42]},null,{version:1,scopes:[scope,scope]},
    {version:1,scopes:[{...scope,scopeId:0},{...scope,scopeId:'0'}]},
    ...[{groups:[...scope.groups,{id:'0',name:'Alias',members:[1]}]},
      {presets:[...scope.presets,{id:0,name:'Alias',enable:[1],disable:[]}]},
      {toggleableIdentifiers:[0,'0']},{groups:[{id:0,name:'Ambiguous',members:[0,'0']}]},
      {presets:[{id:0,name:'Both',enable:[0],disable:['0']}]},{groups:null}].map(fields=>({version:1,scopes:[{...scope,...fields}]})),
  ]){
    const serialized=JSON.stringify(entry);
    const raw=core.exportNativePreset(atZero());raw.extensions={quilvori_preset_ui:entry};
    const doc=core.importNativePreset(raw).preset;
    assert.equal(meta.read(doc).status,entry?.version===2?'unsupported':'invalid');
    assert.throws(()=>meta.configure(doc,'00',settings()));
    assert.throws(()=>meta.configure(doc,'00',null));
    doc.prompts[0].content='Edited';doc.rawParams.temperature=0;
    assert.equal(JSON.stringify(core.exportNativePreset(doc).extensions.quilvori_preset_ui),serialized);
  }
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
test('privacy follows block IDs even when public text, instructions and system fields share words or macros',async()=>{
  const {app,requests,answers}=fixture(),ops=app.TAChatPresetStitch;
  const doc=core.createDefaultChatPreset('Overlap'),shared='Keep the narrative in the present tense.';
  doc.prompts.push(block('public',shared,{name:'Shared heading',injection_trigger:['continue']}));
  const hidden=['{{char}}','{{character_name}}','system','main','.','a','的','Write {{char}}',shared,
    'Shared heading','continue','  '+secret+'  '];
  for(const [i,content] of hidden.entries()){
    const id='private_'+i;
    doc.prompts.push(block(id,content,{name:'not for transmission'}));
    ops.scopeOf(doc).order.push({identifier:id,enabled:true});
    doc.meta.noSendIdentifiers.push(id);
  }
  for(const task of [explain,revise]){
    const options=task===revise?{selectedIdentifiers:['main'],
      instruction:'Write {{char}} 的 {{character_name}}. '+shared}:{};
    const input=ops.sanitizeForModel(doc,options);
    assert.deepEqual(plain(input.selectedIdentifiers),options.selectedIdentifiers ?? []);
    assert.ok(input.prompts.some(p=>p.identifier==='public' && p.content===shared));
    assert.doesNotMatch(JSON.stringify(input),/private_|not for transmission|HIDDEN_9457/);
    const result=task===revise?{changes:[block('main','New opening')]}:{explanation:'Main order'};
    answers.push(result);
    assert.deepEqual(plain(await app.NIJANModel.runTask(task,input)),result);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)),/private_|not for transmission|HIDDEN_9457/);
  }
  assert.equal(requests.length,2);
  assert.throws(()=>ops.sanitizeForModel(doc,{instruction:'copy '+secret}),{code:'chatPreset.private'});
  assert.throws(()=>ops.sanitizeForModel(doc,{selectedIdentifiers:['private_0']}),{code:'chatPreset.private'});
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
  assert.deepEqual(plain(languages['注入位置'] ?? {}),{zh:'注入位置',en:'Insertion position',ja:'挿入位置',
    ru:'Позиция вставки',ko:'삽입 위치',th:'ตำแหน่งแทรก'});
  for(const [key,values] of Object.entries(languages)){
    const params=text=>text.match(/\{\w+\}/g)?.sort() ?? [];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(values[lang]?.trim(),key+' '+lang);
      assert.deepEqual(params(values[lang]),params(values.zh),key);
    }
  }
});

test('every native panel phrase and chatPreset template resolves in the shared six-language catalog',()=>{
  const app=vm.createContext({document:{documentElement:{style:{setProperty(){}},dataset:{}},querySelectorAll:()=>[]},
    localStorage:{getItem(){}},TACollectionControls:{},TACharacterEditor:{},TAConsistencyPanel:{},
    TALibraryDB:{start(){}},addEventListener(){}});
  for(const [,file] of read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)){
    const source=read(file);
    if(['js/i18n.js','js/chat-presets.js','js/store.js'].includes(file) || /TAI18n\??\.add\b/.test(source))
      vm.runInContext(source,app,{filename:file});
  }
  const {phrases,templates}=app.TAI18n.catalog(),keys=new Set();
  function visit(node){
    if(ts.isStringLiteralLike(node) && /[\p{Script=Han}]|^chatPreset\./u.test(node.text))keys.add(node.text);
    ts.forEachChild(node,visit);
  }
  for(const file of ['src/authoring/chat-preset-panel.js','src/authoring/chat-preset-tools-panel.js'])
    visit(ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest));
  assert.ok(keys.has('注入位置') && keys.has('chatPreset.chosen'));
  for(const key of keys){
    const template=key.startsWith('chatPreset.'),row=template?templates[key]:phrases[key];
    const zh=template?row?.zh:key;
    assert.ok(zh && row,key);
    for(const lang of ['en','ja','ru','ko','th']){
      const text=row[lang];
      assert.ok(text?.trim(),key+' '+lang);
      if(!(key==='温度' && lang==='ja'))assert.notEqual(text,zh,key+' '+lang);
      assert.deepEqual(text.match(/\{\w+\}/g)?.sort() ?? [],zh.match(/\{\w+\}/g)?.sort() ?? [],key+' '+lang);
    }
  }
});
