import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const canary='PRIVATE_BLOCK_4025',answer='{"character":{"name":"Pilot"}}';
const context={brief:'Write a scene',reference:{card:{id:0,name:'Pilot',description:'港'.repeat(1500)}},instruction:'Draft'};
const binding={enabled:true,presetId:'0',scopeId:null,blockMode:'all_enabled',blockIds:[]};
const markers=['worldInfoBefore','personaDescription','charDescription','charPersonality','scenario','worldInfoAfter','dialogueExamples','chatHistory'];
const chat=(content,finish_reason='stop')=>({choices:[{message:{content},finish_reason}]});
const scripts=new Map();
function load(env,names){
  for(const name of names){
    if(!scripts.has(name))scripts.set(name,new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
    scripts.get(name).runInContext(env);
  }
}
function fixture(protocol='chat',effort='auto'){
  const config={baseUrl:'https://fixture.invalid/v1',model:'fixture-model',key:'fixture-access-secret',protocol,
    reasoningEffort:effort,contextWindow:120000,maxOutputTokens:16384};
  const requests=[],responses=[],translations={};
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,URL,AbortController,ReadableStream,Response,Uint8Array,
    TextEncoder,TextDecoder,atob,btoa,setTimeout,clearTimeout,Event,CustomEvent,
    localStorage:{getItem:k=>k==='nijan-model'?JSON.stringify(config):null},
    TAI18n:{prefs:{lang:'zh'},add(phrases,templates){Object.assign(translations,phrases,templates);},
      t(key,vars){return (translations[key]?.zh || key).replace(/\{(\w+)\}/g,(m,k)=>vars?.[k] ?? m);}},
    fetch:async(url,{body})=>{
      requests.push(JSON.parse(body));
      const replies={chat:chat(answer),responses:{status:'completed',output_text:answer},
        cohere:{finish_reason:'COMPLETE',message:{content:answer}},
        gemini:{candidates:[{content:{parts:[{text:answer}]},finishReason:'STOP'}]},
        anthropic:{content:[{type:'text',text:answer}],stop_reason:'end_turn'}};
      return Response.json(responses.shift() ?? replies[protocol]);
    }});
  load(env,['prompt-presets','chat-presets','story-rules','story-turn','formats','store','backup-review','text-analysis',
    'context-tools','pair-review','authoring-preview','context-assembler','work-outcomes','ai-tasks','creation-output',
    'creation-records','creative-dialogue','writing-references','model-providers','model']);
  const lib=env.TAStore.emptyLibrary(),api=env.NIJANModel;
  env.TAUI={state:{lib,route:'studio'}};
  const prompts=[
    {identifier:0,role:'system',content:'FIRST_RULE'},
    {identifier:'00',role:'user',content:'SECOND_RULE'},
    {identifier:'hidden',content:canary},{identifier:'disabled',enabled:false,content:'DISABLED_RULE'},
    {identifier:'empty',content:' '},{identifier:'extra',marker:true,content:'UNKNOWN_MARKER'},
    ...markers.map(identifier=>({identifier,content:'MARKER_PAYLOAD'})),
    {identifier:'post',content:'POST_RULE'},
    {identifier:'tail',role:'assistant',content:'TAIL_RULE',injection_position:1,injection_depth:0},
    {identifier:'B',content:'DEPTH_SYSTEM',injection_position:1,injection_depth:1},
    {identifier:'A',role:'assistant',content:'DEPTH_ASSISTANT',injection_position:1,injection_depth:1},
    {identifier:'C',content:'DEPTH_EARLY',injection_position:1,injection_depth:1,injection_order:2},
  ];
  const order=prompts.map(({identifier})=>({identifier}));
  order.push({identifier:'0'});
  const doc=env.TAChatPresets.importNativePreset({prompts,prompt_order:[{character_id:0,order},
    {character_id:'00',order:[{identifier:'00'},{identifier:'post'}]}]},{id:0,name:'Local sample'}).preset;
  doc.meta.noSendIdentifiers=['hidden'];
  lib.chatPresets.push(doc);
  lib.settings.authoringBasePreset={version:1,default:structuredClone(binding),byProfile:{}};
  return {api,doc,env,lib,config,requests,responses,engine:env.TAAuthoringPreset,settings:lib.settings.authoringBasePreset};
}

test('strict, optional reference settings normalize mixed IDs and follow copied backup presets',()=>{
  const {lib,settings,env,doc}=fixture(),store=env.TAStore;
  const original=store.emptyLibrary();
  assert.ok(!Object.hasOwn(store.normalize(original).settings,'authoringBasePreset'));
  settings.default.blockIds=[0,'0','00'];
  settings.byProfile['0']={...binding,presetId:0,scopeId:'0'};
  const normalized=store.normalize(lib);
  assert.deepEqual(plain(normalized.settings.authoringBasePreset.default.blockIds),[0,'00']);
  for(const bad of [null,[],{...settings,version:2},{...settings,byProfile:[]},
    ...['constructor','prototype','__proto__'].map(key=>({...settings,byProfile:{[key]:binding}})),
    ...[{presetId:''},{scopeId:false},{blockMode:'everything'},{blockIds:[{}]},{enabled:1},
      {includeWritingTasks:0},{includePlanningTasks:'true'},{includePresetTasks:1},{content:'secret'}].map(value=>({...settings,default:{...binding,...value}}))]){
    assert.throws(()=>store.normalize({settings:{authoringBasePreset:bad}}),/authoringBasePreset/);
  }
  const copy={...doc,id:'copy'};
  normalized.chatPresets.push(copy);
  store.remapBackupReferences(normalized,original,new Map([['chatPresets',new Map([['0',copy.id]])]]),lib);
  assert.equal(normalized.settings.authoringBasePreset.default.presetId,'copy');
  assert.equal(normalized.settings.authoringBasePreset.byProfile['0'].presetId,'copy');
  assert.equal(settings.default.presetId,'0');
  // Exercise the same duplicate decision as the backup review screen.
  original.chatPresets.push({...doc,id:'0',name:'Keep my preset'});
  const review=env.TABackupReview.plan(original,lib);
  const conflict=review.conflicts.find(c=>c.owner?.collection==='chatPresets');
  const merged=env.TABackupReview.apply(review,new Map([[conflict.key,'copy']]));
  const copied=merged.chatPresets.find(p=>p.name===doc.name);
  assert.equal(merged.chatPresets.length,2);
  assert.notEqual(copied.id,'0');
  assert.equal(merged.settings.authoringBasePreset.default.presetId,copied.id);
  assert.equal(merged.settings.authoringBasePreset.byProfile['0'].presetId,copied.id);
  assert.equal(store.byId(merged.chatPresets,0).name,'Keep my preset');
  original.settings.authoringBasePreset=structuredClone(settings);
  const local=env.TABackupReview.plan(original,lib);
  const withBindings=env.TABackupReview.apply(local,new Map([[conflict.key,'copy']]));
  assert.equal(withBindings.settings.authoringBasePreset.default.presetId,'0');
});

test('explicit task scope, profile overrides, marker boundaries, depth order and no-send selection',()=>{
  const {engine,lib,settings,doc}=fixture();
  const planning=['first-card:brief','world-blueprint:outline','pair-review:plan','copilot:clarify','discuss','ideas','questions'];
  for(const task of planning)assert.equal(engine.resolve(lib,task).active,false,task);
  assert.ok(engine.resolve(lib,'create:world').active);
  settings.default.includePlanningTasks=true;
  for(const task of ['create:character','first-card:brief','first-card:draft','first-card:revise','world-blueprint:outline',
    'world-blueprint:entry','world-blueprint:entry-continue','edit','pair-review','pair-review:plan','copilot:clarify',
    'copilot:revise','discuss','ideas','questions','persona-revise','preset:adapt'])
    assert.equal(engine.resolve(lib,task).active,true,task);
  for(const task of ['create:regex','create:status','create:backup','create:graph','create:memory','create:unknown',
    'review','linked-review','source-review','organize','organize:world','test','playtest','utility',
    'vision:card','extract:lore','regex:revise','status:design','verbatim-patch','chat-preset:diagnose','unknown'])
    assert.equal(engine.resolve(lib,task).active,false,task);
  settings.default.includeWritingTasks=false;
  for(const task of ['create:character','create:world','first-card:draft','first-card:revise','edit',
    'world-blueprint:entry','world-blueprint:entry-continue','pair-review','copilot:revise','persona-revise','preset:adapt'])
    assert.equal(engine.resolve(lib,task).active,false,task);
  for(const task of planning)assert.ok(engine.resolve(lib,task).active);
  assert.deepEqual(plain(engine.bindingsForPreset(lib,0)),['']);
  assert.deepEqual(plain(engine.bindingsForPreset(lib,'00')),[]);
  settings.default.includeWritingTasks=true;
  const result=engine.resolve(lib,'edit');
  assert.deepEqual(plain(result.pre.map(m=>m.content)),['FIRST_RULE','SECOND_RULE']);
  assert.deepEqual(plain(result.post.map(m=>m.content)),['POST_RULE','DEPTH_EARLY','DEPTH_ASSISTANT','DEPTH_SYSTEM','TAIL_RULE']);
  assert.equal(result.skippedPrivateCount,1);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_BLOCK|DISABLED_RULE|MARKER/);
  settings.byProfile['0']={...binding,blockMode:'selected',blockIds:['0','hidden']};
  assert.deepEqual(plain(engine.bindingsForPreset(lib,'0')),['','0']);
  const custom=engine.resolve(lib,'edit',{profileId:'0'});
  assert.equal(custom.count,1);
  assert.deepEqual(plain(custom.pre),[{role:'system',content:'FIRST_RULE'}]);
  assert.doesNotMatch(JSON.stringify(custom),/PRIVATE_BLOCK/);
  settings.default.scopeId='00';
  const relative=engine.resolve(lib,'edit');
  assert.equal(relative.pre.length,2);assert.equal(relative.post.length,0);
  settings.default.enabled=false;
  assert.equal(engine.resolve(lib,'edit').active,false);
  assert.equal(engine.resolve(lib,'edit',{profileId:'0'}).active,true);
  settings.default={...binding,blockMode:'selected',blockIds:['post']};
  const post=engine.resolve(lib,'edit');
  assert.equal(engine.assemble(post,[]).messages.at(-1).role,'system');
  assert.equal(engine.assemble(post,[],{json:false}).messages.at(-1).content,'POST_RULE');
  assert.deepEqual(plain(engine.assemble(post,[{role:'system'},{role:'user'},{role:'user',content:'resume'}]).messages.map(m=>m.role)),
    ['system','user','user','system','system']);
  assert.equal(doc.meta.noSendIdentifiers.length,1);
});

test('the real projection retains local provenance only, never self-mounting a document',()=>{
  const {api,settings,env,doc}=fixture(),task='chat-preset:diagnose';
  settings.default.includePresetTasks=true;
  const input=env.TAChatPresetAI.projectDiagnose(doc);
  const before=JSON.stringify(input);
  const report=api.inspectRequestBudget(task,input);
  assert.match(report.scope,/已跳过底层创作预设/);
  assert.doesNotMatch(report.scope,/已挂载/);
  assert.equal(JSON.stringify(input),before);
  assert.doesNotMatch(before,/PRIVATE_BLOCK|presetId/);
  const other=env.TAChatPresetAI.projectDiagnose({...doc,id:'00'});
  assert.match(api.inspectRequestBudget(task,other).scope,/已挂载 7 块/);
});

test('missing targets pause preflight, and privacy changes while waiting prevent a late dispatch',async()=>{
  const {api,settings,requests,doc}=fixture();
  settings.default.presetId='lost';
  const report=api.inspectRequestBudget('create:character',context);
  assert.equal(report.fits,false);assert.equal(report.status,'pause');assert.match(report.reason,/已失效/);
  await assert.rejects(api.runTask('create:character',context),{code:'authoring-preset-missing'});
  settings.default.presetId=0;
  await assert.rejects(api.runTask('create:character',context,{onAttempt:()=>doc.meta.noSendIdentifiers.push('0')}),
    {code:'authoring-preset-changed'});
  assert.equal(requests.length,0);
});

for(const [protocol,effort] of [['chat'],['responses'],['cohere'],['anthropic'],['anthropic','high'],['gemini']]){
  test('ordered authoring wire, budget, preview and privacy · '+protocol+' '+(effort ?? 'auto'),async()=>{
    const {env,api,settings,lib,requests,engine,config}=fixture(protocol,effort);
    const task='create:character',before=api.inspectRequestBudget(task,context);
    const size=api.editEnvelopeSize(context,task);
    settings.default.enabled=false;
    assert.ok(before.inputTokens>api.inspectRequestBudget(task,context).inputTokens);
    assert.ok(size>api.editEnvelopeSize(context,task));
    settings.default.enabled=true;
    assert.match(before.scope,/Local sample.*已挂载 7 块/);
    const result=await api.runTask(task,context);
    assert.equal(result.character.name,'Pilot');
    assert.equal(requests.length,1);
    const [body]=requests,record=api.history().at(-1),json=JSON.stringify(body);
    assert.equal(record.scope,before.scope);
    assert.doesNotMatch(JSON.stringify([body,before,record]),/PRIVATE_BLOCK|MARKER_PAYLOAD|UNKNOWN_MARKER|DISABLED_RULE/);
    const positions=['FIRST_RULE','SECOND_RULE','Write a scene','POST_RULE','DEPTH_EARLY','DEPTH_ASSISTANT','DEPTH_SYSTEM',
      '只按本次任务','TAIL_RULE'].map(text=>json.indexOf(text));
    assert.ok(positions.every((n,i)=>n!==-1 && (!i || n>positions[i-1])),JSON.stringify(positions));
    const preview=engine.previewWireSequence(engine.resolve(lib,task),protocol,config);
    const roles=[...(body.system || body.systemInstruction?['system']:[]),...(body.messages ?? body.input ?? body.contents).map(m=>m.role)];
    assert.deepEqual(plain(preview.roles),roles);
    if(protocol==='gemini'){
      const top=body.systemInstruction.parts[0].text;
      assert.ok(top.startsWith(api.systemPrompt(env.NIJANAI.prompt(task,context),task)));
      assert.ok(top.indexOf('FIRST_RULE')>top.indexOf('JSON') && !top.includes('SECOND_RULE'));
      assert.deepEqual(JSON.parse(body.contents[0].parts.find(part=>part.text.startsWith('{"reference":')).text),{reference:context.reference});
      assert.equal(body.generationConfig.responseMimeType,'application/json');
    }
    if(protocol==='anthropic'){
      assert.ok(body.system[0].text.startsWith(api.systemPrompt(env.NIJANAI.prompt(task,context),task)));
      assert.ok(body.system[0].text.indexOf('FIRST_RULE')>body.system[0].text.indexOf('JSON'));
      const blocks=body.messages[0].content;
      const cached=blocks.filter(part=>part.cache_control);
      assert.equal(cached.length,1);assert.deepEqual(JSON.parse(cached[0].text),{reference:context.reference});
      assert.equal(!!body.thinking,!!effort);
    }
    if(protocol==='gemini' || effort){
      assert.equal(roles.at(-1),'user');
      assert.equal(record.transportNote,preview.note);
      assert.match(preview.note,/助手预填/);
    }else assert.equal(roles.at(-1),'assistant');
  });
}

test('fragment recovery retains the core, clips only the partial output and ends with the resume pair',async()=>{
  const {api,env,requests,responses}=fixture();
  const start='{"character":{"name":"Pi';
  const head='T'.repeat(2800),tail='KnownTail';
  responses.push(chat(start+head+tail,'length'),chat('lot"}}'));
  await assert.rejects(api.runTask('create:character',context),{code:'incomplete-output'});
  const source=api.history().at(-1);
  const initial=requests[0].messages;
  assert.equal(source.recovery.instruction,initial[0].content);
  assert.match(initial[1].content,/FIRST_RULE/);
  assert.deepEqual(plain(source.recovery.context),context);
  assert.doesNotMatch(JSON.stringify(source.recovery),/FIRST_RULE|PRIVATE_BLOCK|TAIL_RULE/);
  const limit=JSON.stringify(requests[0]).length+1280;
  env.TAReferenceScope={...env.TAReferenceScope,effectiveRequestLimit:()=>limit};
  const {result,record}=await api.continueOutput(source,{mode:'fragment'});
  assert.match(source.scope,/已挂载 7 块/);
  assert.match(record.scope,/已挂载 6 块/);
  assert.equal(result.character.name,'Pi'+head+tail+'lot');
  const next=requests[1].messages;
  assert.deepEqual(next.slice(0,4),initial.slice(0,4));
  assert.ok(JSON.stringify(requests[1]).length<=limit);
  assert.equal(next.at(-2).role,'assistant');
  assert.ok(next.at(-2).content.endsWith(tail));
  assert.ok(next.at(-2).content.length<head.length);
  assert.equal(next.at(-1).role,'user');
  assert.match(next.at(-1).content,/续写/);
  assert.doesNotMatch(JSON.stringify(next),/TAIL_RULE|只按本次任务|PRIVATE_BLOCK/);
  assert.ok(next.some(m=>m.content==='POST_RULE'));
});

test('fast-profile overrides and one-off recipients agree in the budget, size and actual request',async()=>{
  const {api,env,settings,requests,responses}=fixture();
  const local=new Map([['nijan-model',env.localStorage.getItem('nijan-model')]]);
  env.localStorage={getItem:k=>local.get(k) ?? null,setItem:(key,value)=>local.set(key,value)};
  const fast=api.duplicateProfile('default','Light');
  api.save({model:'quick'});
  api.selectProfile('default');
  api.setFastProfile(fast);
  settings.default.includePlanningTasks=true;
  settings.byProfile[fast]={...binding,includePlanningTasks:true,blockMode:'selected',blockIds:['00']};
  const input={brief:'Write a scene'};
  const quick=api.inspectRequestBudget('ideas',input);
  assert.match(quick.scope,/已挂载 1 块/);
  assert.equal(quick.model,'quick');
  assert.equal(api.editEnvelopeSize(input,'ideas'),api.editEnvelopeSize(input,'ideas',fast));
  assert.ok(api.editEnvelopeSize(input,'ideas')<api.editEnvelopeSize(input,'ideas','default'));
  const result=chat('{"ideas":["Look at the stars."]}');
  responses.push(result,result);
  await api.runTask('ideas',input);
  await api.runTask('ideas',input,{profileId:'default'});
  assert.equal(requests[0].model,'quick');
  assert.equal(requests[0].messages[0].role,'system');
  assert.equal(requests[0].messages[1].content,'SECOND_RULE');
  assert.equal(requests[0].messages.length,4);
  assert.match(requests[0].messages.at(-1).content,/只按本次任务/);
  assert.match(requests[1].messages[1].content,/FIRST_RULE$/);
  assert.equal(requests[1].model,'fixture-model');
});

test('standalone provider and model bundles can resolve without a shell, store or native preset module',()=>{
  const env=vm.createContext({structuredClone,crypto:webcrypto,localStorage:{getItem:()=>null}});
  load(env,['model-providers','model']);
  assert.equal(env.NIJANModel.fastProfileId(),'');
  const {lib}=fixture();
  const base=env.TAAuthoringPreset.resolve(lib,'edit');
  assert.equal(base.count,7);assert.equal(base.skippedPrivateCount,1);
  assert.equal(env.TAAuthoringPreset.resolve(undefined,'edit').active,false);
});

test('pre-only rules cannot displace the contract or change the recovery payload',async()=>{
  for(const protocol of ['gemini','anthropic']){
    const {engine,lib,settings,doc,api,requests}=fixture(protocol);
    Object.assign(settings.default,{blockMode:'selected',blockIds:[0,'00','third','fourth']});
    doc.prompts[0].content='<ta_plan>';
    doc.prompts.push({identifier:'third',role:'assistant',content:'A'},{identifier:'fourth',role:'system',content:'B'});
    doc.prompt_order[0].order.splice(2,0,{identifier:'third'},{identifier:'fourth'});
    const resolution=engine.resolve(lib,'create:character');
    assert.equal(resolution.post.length,0);
    const core=[{role:'system',content:'CORE'},{role:'user',content:'PAYLOAD'}];
    const order=engine.assemble(resolution,core);
    assert.equal(order.coreInstructionIndex,0);assert.equal(order.payloadIndex,5);
    assert.equal(order.messages[0].content,'CORE');
    assert.deepEqual(plain(order.messages.map(m=>m.role)),['system','system','system','user','assistant','user','system']);
    assert.equal(order.messages[order.payloadIndex].content,'PAYLOAD');
    assert.equal(resolution.pre[0].content,'<ta_plan>');
    assert.match(order.messages[1].content,/JSON[\s\S]*<ta_plan>/);
    assert.match(order.messages.at(-1).content,/只按本次任务/);
    assert.equal(engine.assemble(resolution,core.slice(1)).payloadIndex,4);
    assert.equal(engine.assemble(resolution,[],{json:false}).messages.length,4);
    const fragment=engine.assemble(resolution,[...core,{role:'assistant',content:'PART'},{role:'user',content:'MORE'}],{fragment:true});
    assert.equal(fragment.payloadIndex,5);assert.equal(fragment.anchorIndex,6);
    assert.equal(fragment.messages[fragment.anchorIndex].content,'PART');
    assert.doesNotMatch(JSON.stringify(fragment),/只按本次任务/);
    await api.runTask('create:character',context);
    const body=requests[0],top=body.systemInstruction?.parts[0].text || body.system[0].text;
    assert.match(top,/JSON[\s\S]*<ta_plan>\n\nB$/);
    assert.match(JSON.stringify(body.messages ?? body.contents),/SECOND_RULE[\s\S]*Write a scene[\s\S]*只按本次任务/);
  }
});

test('the conflict scan does not read local-only bodies or mistake writing wrappers for output locks',()=>{
  const {engine,doc}=fixture();
  const risks=(content,role='system')=>plain(engine.inspectBlock({content,role}).risks);
  for(const text of ['<ta_plan>','<ta_zh>','<ta_source>','<ta_hub>','<ta_record>','<UpdateVariable>',
    '首个字符必须是 <','以<状态栏>开头','必须以状态栏开头','Start with XML','Begin with <scene>','First character must be "<"',
    '必须输出 XML','禁止使用 JSON 格式','不要输出 JSON','Never return JSON','No JSON'])
    assert.deepEqual(risks(text),['format_lock'],text);
  for(const token of ['roll 1d100','getvar::foo','setvar name value','lastGenerationType','user','char','random::a::b',
    'time','date','idle_duration','custom.key:x-z'])assert.deepEqual(risks('{{'+token+'}}'),['st_macro']);
  assert.deepEqual(risks('<% echo(a) %>'),['st_macro']);
  assert.deepEqual(risks('<writing_voice>Keep action concrete.</writing_voice>\n<rule_xxx>Active verbs</rule_xxx>'),[]);
  for(const text of ['<writing_voice>开头写人物动作。</writing_voice>','<rule_xxx>不要改变 JSON 字段。</rule_xxx>',
    'Do not alter JSON field names.','Do not invent facts. Return valid JSON.'])
    assert.deepEqual(risks(text),[],text);
  assert.deepEqual(risks('tail','assistant'),['assistant_prefill']);
  assert.deepEqual(risks('a'.repeat(6000)),[]);
  assert.deepEqual(risks('a'.repeat(6001)),['large_block']);
  const secret=doc.prompts.find(p=>p.identifier==='hidden');
  Object.defineProperty(secret,'content',{get(){throw Error('Private text read');}});
  assert.deepEqual(plain(engine.inspectBlock({privateBlock:true,get content(){throw Error();}})),{tokens:0,risks:[]});
  doc.prompts.find(p=>p.identifier==='post').content='<ta_plan>';
  doc.prompts.find(p=>p.identifier==='B').content='{{user}}';
  assert.deepEqual(plain(engine.compatibleBlockIds(doc,'0')),[0,'00','C']);
  assert.deepEqual(plain(engine.compatibleBlockIds(doc,'00')),['00']);
});

test('format and budget errors identify only the mounted writing preset, with credential redaction',async()=>{
  for(const enabled of [true,false])for(const code of ['invalid-output','budget-exceeded']){
    const {api,env,config,settings,requests,responses,doc}=fixture();
    settings.default.enabled=enabled;
    doc.name='Local '+config.key;
    if(code==='budget-exceeded')env.NIJANModel.capabilities=()=>({manual:1600,maxTokens:1024});
    else responses.push(chat('<unexpected>'));
    await assert.rejects(api.runTask('create:character',context),error=>{
      assert.equal(error.code,code);
      assert.equal(error.message.includes('底层创作预设'),enabled);
      return true;
    });
    const record=api.history().at(-1);
    assert.equal(requests.length,code==='budget-exceeded'?0:1);
    assert.equal(record.errorCode,code);
    assert.equal(Object.hasOwn(record,'basePreset'),enabled);
    assert.equal(record.error.includes('底层创作预设'),enabled);
    assert.ok(!JSON.stringify(record).includes(config.key));
    if(!enabled)continue;
    assert.deepEqual(Object.keys(record.basePreset).sort(),['count','name','profileId','tokens']);
    assert.equal(record.basePreset.count,7);assert.ok(record.basePreset.tokens>0);
    assert.equal(record.basePreset.profileId,'default');
    assert.match(record.error,code==='invalid-output'?/JSON.*冲突/:/精简/);
    assert.doesNotMatch(JSON.stringify(record),/FIRST_RULE|PRIVATE_BLOCK|TAIL_RULE/);
  }
});

test('collected creation errors carry the same safe preset hint as the history record',async()=>{
  const {api,config,doc,responses}=fixture();
  doc.name='Local '+config.key;
  responses.push(chat('<unexpected>'));
  const report=await api.runTask('create:character',context,{collectWorks:true,workKinds:['character','world']});
  const record=api.history().at(-1);
  assert.equal(report.code,'invalid-output');
  assert.equal(record.errorCode,report.code);
  assert.equal(record.id,report.recordId);
  for(const error of [record.error,report.errors.character,report.errors.world]){
    assert.match(error,/底层创作预设.*JSON.*冲突/);
    assert.ok(!error.includes(config.key));
    assert.doesNotMatch(error,/FIRST_RULE|PRIVATE_BLOCK|TAIL_RULE/);
  }
});

test('an uncertain first-card budget identifies the preset without sending the request',async()=>{
  const {api,env,doc,requests}=fixture();
  env.NIJANModel.capabilities=()=>({manual:0,context:0,maxTokens:6144});
  doc.prompts[0].content='writing'.repeat(6000);
  await assert.rejects(api.runTask('first-card:draft',{idea:'A pilot'}),error=>
    error.code==='budget-uncertain' && /底层创作预设.*精简/.test(error.message));
  const record=api.history().at(-1);
  assert.equal(requests.length,0);
  assert.equal(record.basePreset.name,doc.name);
  assert.equal(record.errorCode,'budget-uncertain');
  assert.doesNotMatch(record.error,/writingwriting|PRIVATE_BLOCK/);
});
