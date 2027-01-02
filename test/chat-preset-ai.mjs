import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const diagnose='chat-preset:diagnose',explain='chat-preset:explain',revise='chat-preset:revise';
const hidden='PRIVATE_BODY_7462',bad='UNTRUSTED_VALUE_4578';
const plain=value=>JSON.parse(JSON.stringify(value));
const clean=value=>assert.doesNotMatch(JSON.stringify(value),/PRIVATE_BODY|UNTRUSTED_VALUE|HIDDEN_ID|DEVICE_ONLY|EXTENSION_PAYLOAD|noSendIdentifiers/);
const scripts=['prompt-presets','chat-presets','formats','store','story-rules','story-turn','text-analysis','context-tools',
  'context-assembler','ai-tasks','creation-output','creation-records','model-providers','model','chat-preset-ui'].map(name=>
  new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));

// Use real requests to one loopback-only server. Each fixture has its own
// queue so a retry cannot accidentally consume a later test's response.
function fixture(t,config={}){
  const calls=[],answers=[],events=[],logs=[],budgets=[];
  const server=http.createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    calls.push({url:req.url,body:JSON.parse(Buffer.concat(chunks))});
    const answer=answers.shift();
    if(typeof answer==='function')return answer(res);
    res.writeHead(answer?.statusCode ?? (answer?200:500),{'Content-Type':'application/json'});
    res.end(JSON.stringify(answer?.payload ?? answer ?? {error:'Unexpected retry'}));
  });
  server.listen(0,'127.0.0.1');
  t.after(()=>{server.close();server.closeAllConnections();});
  return once(server,'listening').then(()=>{
    const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
    const initial={protocol:'chat',providerId:'custom',model:'fixture',baseUrl,key:'local-only',useDesktopProxy:false,
      reasoningEffort:'none',contextWindow:128000,...config};
    const storage=new Map([['nijan-model',JSON.stringify(initial)]]),translations={};
    const log=(...args)=>logs.push(args);
    const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,
      AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,fetch,
      console:{log,error:log,warn:log,info:log},dispatchEvent:event=>events.push(plain(event.detail ?? null)),
      TAI18n:{prefs:{lang:'en'},t:(key,vars)=>Object.entries(vars ?? {}).reduce((s,[k,v])=>s.replaceAll('{'+k+'}',v),
        translations[key]?.en || key),add:(a,b)=>Object.assign(translations,a,b)},
      localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
    for(const script of scripts){
      script.runInContext(app);
      if(app.TAModelProviders && !app.NIJANModel){
        const check=app.TAModelProviders.checkRequestBudget;
        app.TAModelProviders={...app.TAModelProviders,checkRequestBudget(request){
          const report=check(request);
          budgets.push({protocol:request.protocol,report,payload:request.payload});
          return report;
        }};
      }
    }
    const {NIJANModel:model,TAChatPresetAI:ai,TAChatPresetStitch:ops,TAModelProviders:providers}=app;
    const doc=app.TAChatPresets.createDefaultChatPreset('Fixture');
    doc.prompts=[{identifier:0,name:'Zero',role:'user',content:'Watch the tide.',extensions:{extra:'EXTENSION_PAYLOAD'}},
      {identifier:'00',name:'Double',content:'RULE_DISABLED',enabled:false},
      {identifier:'conditional',content:'RULE_TRIGGER',injection_trigger:['continue']},
      {identifier:'chatHistory',marker:true,content:'RULE_MARKER'},
      {identifier:'sep',name:'=== title ===',content:''},
      {identifier:'HIDDEN_ID',name:'Do not send',content:hidden},
      {identifier:'unlisted',content:'RULE_UNLISTED'}];
    doc.prompt_order=[{character_id:0,order:doc.prompts.slice(0,-1).map(({identifier})=>({identifier}))},
      {character_id:'00',order:[{identifier:'00',enabled:true}]}];
    Object.assign(doc.meta,{activeScopeId:0,noSendIdentifiers:['HIDDEN_ID'],lockedIdentifiers:['00'],notes:hidden});
    doc.rawParams={api_key:'DEVICE_ONLY',extensions:{large:'EXTENSION_PAYLOAD',privateCopy:hidden}};
    const project=options=>ai.projectDiagnose(doc,options);
    return {app,model,ai,ops,providers,doc,project,calls,answers,budgets,last:()=>model.history().at(-1),
      checkPrivacy:()=>clean([calls,events,logs,[...storage],model.history()])};
  });
}
const finding={severity:'medium',category:'order',title:'Check priority',detail:'A visible rule',suggestion:'Check this block',
  identifiers:['0'],evidence:'Watch the tide.',evidenceStatus:'observed'};
const ok={summary:'No issues',findings:[]};
const chat=content=>({choices:[{message:{content:typeof content==='string'?content:JSON.stringify(content)},finish_reason:'stop'}]});
const blocked={code:'chatPreset.private'};
const invalid={code:'chatPreset.response'};

const architect='chat-preset:architect',reconcile='chat-preset:reconcile',mode='organize_ui';
const prescribe='chat-preset:prescribe',advisor='stitch_advisor';
const remedy={title:'Focus',reason:'Give the player a choice'};
const edit={...remedy,action:'edit',target:0,content:'Listen.',evidenceStatus:'unverified'};
const add={...remedy,action:'add',name:'Wait',role:'system',placement:'after',anchorId:'0',content:'Wait for a reply.'};
const toggle={...remedy,action:'toggle_hint',target:'00',suggestedEnabled:true};
const tune={...remedy,action:'sampling_hint',samplingHint:{temperature:0.65,note:'Try a lower value.'}};
const rx={summary:'Make room',prescriptions:[edit]};
const place={candidateIndex:0,anchor:'before',anchorId:'chatHistory',conflictPolicy:'rename'};
const advice={mode:advisor,summary:'Put it first',placements:[place],conflicts:[]};
const sourceBlock=(id=0,source='Coast')=>({prompt:{identifier:id,name:'Source',role:'system',content:source+' original.',
  vendor:{keep:'EXTENSION_PAYLOAD'}},enabled:true,source,locked:false,noSend:false});
test('the original benchmark checks real scorers offline and cannot implicitly dispatch paid requests',async()=>{
  const {evaluate}=await import('../scripts/eval-preset-ai.mjs');
  const result=await evaluate(['--check'],{});
  assert.equal(await evaluate([],{}),result);assert.match(result,/Offline only: 5\/5.*No network or model quality verdict/);
  await assert.rejects(evaluate(['--live'],{}),/--live requires/);
  await assert.rejects(evaluate(['--check','--live'],{}),/Usage/);
});

test('the AI panel and feature catalog resolve every phrase and placeholder in six locales',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const env=vm.createContext({document:{documentElement:{style:{setProperty(){}},dataset:{}},querySelectorAll:()=>[]},
    localStorage:{getItem(){}},TACollectionControls:{},TACharacterEditor:{},TAConsistencyPanel:{},
    TALibraryDB:{start(){}},addEventListener(){}});
  for(const [,file] of read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)){
    const source=read(file);
    if(['js/i18n.js','js/chat-presets.js','js/store.js'].includes(file) || /TAI18n\??\.add\b/.test(source))
      vm.runInContext(source,env,{filename:file});
  }
  const {phrases,templates}=env.TAI18n.catalog(),keys=new Set(),declared=new Set();
  function visit(node){
    if(ts.isStringLiteralLike(node) && /[\p{Script=Han}]|^chatPreset\./u.test(node.text))keys.add(node.text);
    ts.forEachChild(node,visit);
  }
  for(const name of ['chat-preset-ai-panel','chat-preset-tools-panel','chat-preset-panel']){
    const file='src/authoring/'+name+'.js';
    visit(ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest));
  }
  assert.ok(keys.has('chatPreset.splitRole'));
  assert.ok(keys.has('AI 搭骨架') && keys.has('AI 整理分组与档位') && keys.has('chatPreset.omittedShortcut'));
  const catalog='src/authoring/chat-preset-phrases.js';
  function inspect(node){
    if(ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && ts.isArrayLiteralExpression(node.initializer)){
      const key=node.name.text;
      assert.ok(!declared.has(key),key);declared.add(key);
      assert.equal(node.initializer.elements.length,6,key);
      keys.add(key);
    }
    ts.forEachChild(node,inspect);
  }
  inspect(ts.createSourceFile(catalog,read(catalog),ts.ScriptTarget.Latest));
  assert.ok(declared.has('chatPreset.architectScope') && declared.has('chatPreset.organizeScope'));
  assert.ok(declared.has('chatPreset.reviseScope') && keys.has('chatPreset.reviseSize') && keys.has('chatPreset.sharedSplit'));
  for(const name of Object.values(env.TAChatPresetAI.reviseModes))assert.ok(declared.has(name),name);
  for(const name of Object.values(env.TAChatPresetAI.symptoms))assert.ok(declared.has(name),name);
  for(const key of ['chatPreset.prescribeScope','chatPreset.stitchAdvisorScope','AI 症状处方','AI 缝合顾问'])
    assert.ok(declared.has(key),key);
  for(const key of keys){
    const template=/^(chatPreset|sampling)\./.test(key),entry=template?templates[key]:phrases[key];
    const zh=template?entry?.zh:key;
    assert.ok(zh && entry,key);
    for(const lang of ['en','ja','ru','ko','th']){
      const value=entry[lang];
      assert.ok(value?.trim(),key+' '+lang);
      if(/[\p{Script=Han}]/u.test(zh) && !(key==='温度' && lang==='ja'))assert.notEqual(value,zh,key+' '+lang);
      assert.deepEqual(value.match(/\{\w+\}/g)?.sort() ?? [],zh.match(/\{\w+\}/g)?.sort() ?? [],key+' '+lang);
    }
  }
});
const brief={name:'Harbor',genre:'Mystery',tone:'Dry',pov:'Third person',pacing:'Slow',rules:'Listen first.'};
const rule={name:'Rule',role:'system',placement:'main',content:'Wait for high tide.'};
const plan={name:'Harbor',summary:'Viewpoint',blocks:[rule]};
const arrangement={mode,summary:'Shortcuts',groups:[{name:'Voice',members:['0'],exclusive:true}],
  presets:[{name:'First',enable:[0],disable:[]}],toggleableIdentifiers:[0]};
test('registered input and option modes are bound together before preflight or dispatch',async t=>{
  const {ai,model,doc,calls,ops,checkPrivacy}=await fixture(t);
  const create=ai.projectArchitect(brief),organize=ai.projectOrganizeUI(doc);
  assert.ok(ai.isPresetTask(architect));assert.ok(ai.isPresetTask(reconcile,mode));
  assert.equal(ai.isPresetTask(reconcile),false);
  assert.equal(ai.isPresetTask(reconcile,advisor),true);
  assert.equal(ai.isPresetTask(reconcile,'unknown'),false);
  assert.equal(ai.minimumText(reconcile,mode),1024);assert.equal(ai.minimumText(architect),1024);
  assert.equal(ai.checkInput(reconcile,organize,mode),organize);
  assert.throws(()=>ai.projectOrganizeUI(doc,{mode:'stitch_advisor'}),blocked);
  const edit=ops.sanitizeForModel(doc,{selectedIdentifiers:[0]});
  const missing=ai.projectOrganizeUI(doc);delete missing.mode;
  const altered=ai.projectArchitect(brief);altered.brief.genre='Changed';
  for(const [task,input,options] of [
    [architect,create,{mode}],[architect,altered],[architect,structuredClone(create)],[architect,organize],
    [reconcile,missing],[reconcile,structuredClone(organize)],[reconcile,create,{mode}],
    [reconcile,organize,{mode:'stitch_advisor'}],[reconcile,organize,{mode:null}],
    [revise,edit,{mode:'custom'}],['chat-preset:prescribe',organize],
  ]){
    assert.throws(()=>model.inspectRequestBudget(task,input,options),blocked);
    await assert.rejects(model.runTask(task,input,options),blocked);
  }
  assert.equal(calls.length,0);assert.equal(model.history().length,0);checkPrivacy();
});

test('architect accepts only a bounded brief, reports the actual tier and sends no local switches',async t=>{
  const {model,ai,answers,calls,last,checkPrivacy}=await fixture(t,{contextWindow:0});
  for(const invalidBrief of [{},{genre:' '},{genre:1},{...brief,genre:'\ud800'},{...brief,detailLevel:'pro'},
    {...brief,includePrivateSlot:true},{...brief,extensions:{}},{...brief,apiKey:hidden},{...brief,rules:'x'.repeat(4001)},
    {...brief,pov:'-----BEGIN PRIVATE KEY-----'},{...brief,role:'system'}]){
    assert.throws(()=>ai.sanitizeArchitectBrief(invalidBrief));
    assert.throws(()=>ai.projectArchitect(invalidBrief));
  }
  assert.equal(ai.sanitizeArchitectBrief({genre:'  Mystery  '}).detailLevel,'standard');
  for(const [detailLevel,cap] of [['concise',4096],['standard',8192],['detailed',12288]]){
    const input=ai.projectArchitect({...brief,detailLevel});
    const budget=model.inspectRequestBudget(architect,input);
    assert.equal(budget.outputCap,cap);assert.equal(budget.windowTokens,8192+cap);
    assert.match(budget.scope,/brief/i);assert.doesNotMatch(budget.scope,/0 blocks|Watch the tide|Mystery|Blocks shared/);
    assert.equal(input.prompts,undefined);
    answers.push(chat({note:bad,result:plan}));
    const proposal=await model.runTask(architect,input);
    assert.equal(proposal.blocks[0].content,rule.content);assert.deepEqual(plain(last().ignored),['note']);
    const sent=calls.at(-1).body;
    assert.deepEqual(JSON.parse(sent.messages.at(-1).content),{brief:{...brief,detailLevel}});
    assert.doesNotMatch(JSON.stringify(sent),/includePrivateSlot|applySamplingHint|noSend|quilvori_preset_ui/);
  }
  assert.equal(calls.length,3);checkPrivacy();
});

test('architect rebuilds a selected plan locally in marker order, with opt-in sampling and a blank private slot',async t=>{
  const {app,ai,model,answers,checkPrivacy}=await fixture(t);
  const core=app.TAChatPresets,placements=['after_history','before_history','main','at_depth','after_world','before_world','after_char'];
  const blocks=placements.map(placement=>({...rule,name:placement,placement,
    ...(placement==='at_depth'?{depth:'0',order:'1000',triggers:['continue'],enabled:false}:{})}));
  const samplingHint={temperature:'0.72',top_p:'0.9',top_k:'32',min_p:'0.05',repetition_penalty:'1.1',
    frequency_penalty:'-0.2',presence_penalty:'0',note:'Suggestion only'};
  answers.push(chat({result:{...plan,blocks,samplingHint},explanation:bad}));
  const proposal=await model.runTask(architect,ai.projectArchitect(brief));
  const all=ai.buildArchitectPreset(proposal);
  assert.ok(core.valid(all));assert.equal(all.meta.activeScopeId,100001);
  assert.deepEqual(plain(all.meta.noSendIdentifiers),[]);
  assert.deepEqual(plain(all.rawParams),plain(core.createDefaultChatPreset('Defaults').rawParams));
  assert.deepEqual(plain(all.prompts.map(p=>p.marker?p.identifier:p.name)),[
    'main','before_world','worldInfoBefore','personaDescription','charDescription','charPersonality',
    'after_char','scenario','worldInfoAfter','after_world','dialogueExamples','before_history','chatHistory','after_history','at_depth']);
  assert.deepEqual(plain(all.prompt_order[0].order.map(r=>r.identifier)),plain(all.prompts.map(p=>p.identifier)));
  assert.ok(all.prompts.filter(p=>!p.marker).every(p=>!placements.includes(p.identifier) && !core.SYSTEM_MARKER_IDS.includes(p.identifier)));
  const deep=all.prompts.at(-1);
  assert.deepEqual([deep.injection_position,deep.injection_depth,deep.injection_order,deep.enabled],[1,0,1000,false]);
  assert.deepEqual(plain(deep.injection_trigger),['continue']);
  const doc=ai.buildArchitectPreset(proposal,{selectedIndices:[2,3],includePrivateSlot:true,applySamplingHint:true});
  assert.ok(core.valid(doc));assert.equal(doc.prompts.length,11);
  assert.deepEqual(plain(doc.prompts.filter(p=>p.marker).map(p=>p.identifier)),plain(core.SYSTEM_MARKER_IDS));
  const first=doc.prompts[0];
  assert.equal(first.content,'');assert.equal(first.enabled,false);
  assert.deepEqual(plain(doc.meta.noSendIdentifiers),[first.identifier]);
  assert.equal(doc.prompt_order[0].order[0].identifier,first.identifier);
  assert.equal(doc.rawParams.temperature,.72);assert.equal(doc.rawParams.top_k,32);
  assert.equal(doc.rawParams.frequency_penalty,-.2);assert.equal(doc.rawParams.note,undefined);
  assert.equal(doc.rawParams.openai_max_tokens,all.rawParams.openai_max_tokens);
  assert.ok(!ai.projectOrganizeUI(doc).catalog.some(p=>p.identifier===first.identifier));
  for(const selectedIndices of [[],[-1],[2,2],[8]])assert.throws(()=>ai.buildArchitectPreset(proposal,{selectedIndices}));
  proposal.blocks[0].content='Changed after review';
  assert.throws(()=>ai.buildArchitectPreset(proposal),{code:'chatPreset.stale'});
  checkPrivacy();
});

test('architect rejects extra fields, bad numbers, controls, model IDs and forged markers wholesale',async t=>{
  const {ai,model,answers,calls,last,checkPrivacy}=await fixture(t);
  const input=ai.projectArchitect(brief);
  const invalidPlans=[{...plan,blocks:[]},{...plan,blocks:Array(25).fill(rule)},
    ...['identifier','id','marker','noSendIdentifiers','extensions','api_key','unknown'].map(key=>({...plan,[key]:bad})),
    ...[{identifier:'main'},{id:0},{marker:true},{content:'\ud800'},{role:'tool'},{enabled:'true'},{placement:'top'},
      {depth:4},{order:9},{triggers:['invalid']},{triggers:['quiet','quiet']},
      {placement:'at_depth',depth:17},{placement:'at_depth',order:'-1'},{placement:'at_depth',depth:'1.5'}]
      .map(overrides=>({...plan,blocks:[rule,{...rule,...overrides}]})),
    ...[{temperature:'2.1'},{top_p:1.2},{top_k:'1.2'},{frequency_penalty:'-3'},{min_p:'1e-4'},{top_k:null},
      {repetition_penalty:false},{top_p:'0x1'},{max_tokens:1000},{openai_max_context:1024},{model:'id'},
      {proxy:bad},{headers:{}},{apiKey:bad},{note:'\udc00'}].map(samplingHint=>({...plan,samplingHint})),
    {result:plan,identifier:bad},{result:plan,error:bad},{result:{...plan,unsure:true,question:bad}}];
  for(const item of invalidPlans){
    answers.push(chat(item));
    await assert.rejects(model.runTask(architect,input),error=>{
      clean(error.message);return ['chatPreset.response','model-error','needs-input'].includes(error.code);
    });
    assert.equal(last().recovery,undefined);assert.equal(last().output,'');
  }
  const p=ai.validateResponse(architect,{...plan,blocks:[{...rule,placement:'at_depth'}]},input);
  assert.deepEqual([p.blocks[0].depth,p.blocks[0].order],[4,100]);
  p.blocks[0].identifier='chatHistory';assert.throws(()=>ai.buildArchitectPreset(p),invalid);
  assert.equal(calls.length,invalidPlans.length);checkPrivacy();
});

test('organizer rejects unusable existing shortcuts before budgeting or sending, without cleaning them up',async t=>{
  const {app,doc,ai,model,calls,budgets,checkPrivacy}=await fixture(t);
  const both={id:0,name:'Both',enable:['0','conditional'],disable:[]};
  const group={id:0,name:'Voice',exclusive:true,members:[0,'conditional']};
  const cases=[
    ['dangling',{groups:[{...group,members:['gone_block']}]}],
    ['dangling',{toggleableIdentifiers:['unlisted']}],
    ['dangling',{presets:[{...both,enable:['gone_block']}],toggleableIdentifiers:['gone_block']}],
    ['fixedBlock',{groups:[{...group,members:['chatHistory']}]}],
    ['fixedBlock',{toggleableIdentifiers:['sep']}],
    ['notAllowed',{presets:[both],toggleableIdentifiers:[0]}],
    ['exclusiveConflict',{groups:[group],presets:[both],toggleableIdentifiers:[0,'conditional']}],
  ];
  for(const [reason,fields] of cases){
    const scope={scopeId:'0',groups:[],presets:[],toggleableIdentifiers:[],...fields};
    doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[scope]};
    assert.equal(app.TAChatPresetUIMeta.read(doc,0).status,'valid');
    const before=JSON.stringify(doc);
    assert.throws(()=>ai.projectOrganizeUI(doc),{code:'chatPreset.'+reason});
    assert.equal(ai.projectOrganizeUI(doc,{scopeId:'00'}).current,undefined);
    assert.equal(JSON.stringify(doc),before);
  }
  assert.equal(calls.length,0);assert.equal(budgets.length,0);assert.deepEqual(plain(model.history()),[]);
  checkPrivacy();
});

test('organizer sends only the first visible row and preserves valid private and locked shortcuts locally',async t=>{
  const {app,doc,ai,model,calls,answers,last,checkPrivacy}=await fixture(t);
  const paragraph='Watch the tide.';
  doc.prompts[0].content=paragraph+'a'.repeat(144)+'🌊NEVER_SEND_TAIL';
  doc.prompts.push({identifier:'HIDDEN_ID_2',content:paragraph});
  doc.meta.noSendIdentifiers.push('HIDDEN_ID_2');
  doc.prompt_order[0].order.push({identifier:'0',enabled:false});
  const previous={scopeId:'0',groups:[
    {id:'g',name:'Public',members:['0'],vendor:bad},{id:'private',name:bad,members:['HIDDEN_ID']}],
    presets:[{id:0,name:'Normal',enable:[0],disable:[],vendor:bad},
      {id:'locked',name:bad,enable:['00'],disable:[]},{id:'private',name:bad,enable:[],disable:['HIDDEN_ID']}],
    toggleableIdentifiers:[0,'HIDDEN_ID','00'],other:bad};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[previous],extra:bad};
  const input=ai.projectOrganizeUI(doc,{scopeId:'0',instruction:paragraph});
  assert.equal(input.scopeId,0);assert.equal(input.mode,mode);
  assert.deepEqual(plain(input.catalog.map(p=>p.identifier)),[0,'00','conditional','chatHistory','sep']);
  assert.equal(input.catalog[0].enabled,true);assert.equal(input.catalog[0].truncated,true);
  assert.equal(input.catalog[0].excerpt,paragraph+'a'.repeat(144));
  assert.ok(input.catalog[1].locked && input.catalog[3].marker && input.catalog[4].separator);
  assert.equal(input.catalog[3].excerpt,'');
  assert.deepEqual(plain(input.current),{groups:[{name:'Public',members:['0'],exclusive:false}],
    presets:[{name:'Normal',enable:[0],disable:[]}],toggleableIdentifiers:[0]});
  const estimate=model.inspectRequestBudget(reconcile,input,{mode});
  assert.equal(estimate.outputCap,6144);assert.match(estimate.scope,/3 .*blocks/i);
  assert.equal(calls.length,0);clean(estimate);
  assert.throws(()=>ai.projectOrganizeUI(doc,{instruction:hidden}),blocked);
  answers.push(chat({result:arrangement,note:bad}));
  const proposal=await model.runTask(reconcile,input,{mode});
  assert.equal(calls.length,1);assert.equal(last().status,'validated');
  assert.doesNotMatch(JSON.stringify(calls),/NEVER_SEND_TAIL|RULE_UNLISTED|RULE_MARKER|Do not send/);
  const applied=app.TAChatPresetUIMeta.read(ai.applyOrganizeUI(doc,0,{proposal}),0).scope;
  assert.deepEqual(plain(applied.groups[0]),previous.groups[1]);
  assert.deepEqual(plain(applied.presets.slice(0,3)),previous.presets);
  assert.deepEqual(plain(applied.toggleableIdentifiers),previous.toggleableIdentifiers);
  for(const value of [{version:2},{version:1,scopes:'bad'},null]){
    doc.rawParams.extensions.quilvori_preset_ui=value;
    assert.throws(()=>ai.projectOrganizeUI(doc),{code:'chatPreset.badConfig'});
  }
  delete doc.rawParams.extensions.quilvori_preset_ui;
  doc.prompt_order[0].order=doc.prompt_order[0].order.filter(p=>['sep','chatHistory','HIDDEN_ID'].includes(p.identifier));
  assert.throws(()=>ai.projectOrganizeUI(doc),{code:'chatPreset.noCandidates'});
  assert.equal(calls.length,1);checkPrivacy();
});

test('organizer isolates whole out-of-scope rows, preserves locked group members and resolves only unique hash references',async t=>{
  const {doc,ai,model,answers,last,checkPrivacy}=await fixture(t);
  const input=ai.projectOrganizeUI(doc);
  const outside=['missing','HIDDEN_ID','unlisted','chatHistory','sep'];
  const groups=[{name:'Valid',members:['#0','00']},...outside.map(id=>({name:bad+id,members:[id]}))];
  const denied=[...outside,'00'];
  const presets=[{name:'Mode',enable:['#0'],disable:[]},...denied.map(id=>({name:bad+id,enable:[id],disable:[]}))];
  answers.push(chat({...arrangement,groups,presets,toggleableIdentifiers:['#0',...denied]}));
  const result=await model.runTask(reconcile,input);
  assert.deepEqual(plain(result.groups),[{name:'Valid',members:['0','00'],exclusive:false}]);
  assert.deepEqual(plain(result.presets),[{name:'Mode',enable:['0'],disable:[]}]);
  assert.deepEqual(plain(result.toggleableIdentifiers),['0']);
  assert.equal(result.omitted.length,17);assert.equal(last().status,'partial');
  assert.ok(result.omitted.every(r=>Object.keys(r).sort().join()==='index,reason,section'));
  assert.equal(result.omitted.filter(r=>r.reason==='locked').length,2);
  assert.equal(last().recovery,undefined);checkPrivacy();
  doc.prompts.push({identifier:'#0',content:'Literal'});doc.prompt_order[0].order.push({identifier:'#0'});
  answers.push(chat({mode,groups:[groups[0]]}));
  const literal=await model.runTask(reconcile,ai.projectOrganizeUI(doc));
  assert.deepEqual(plain(literal.groups[0].members),['#0','00']);
});

test('organizer rejects every write field, conflicting ownership, bad switches and invalid-only results',async t=>{
  const {doc,ai,model,answers,calls,checkPrivacy,last}=await fixture(t);
  const input=ai.projectOrganizeUI(doc),group=arrangement.groups[0],preset=arrangement.presets[0];
  const cases=[{...arrangement,mode:'stitch_advisor'},{...arrangement,summary:hidden},{note:hidden,result:arrangement},
    {...arrangement,groups:[group,{name:'Other',members:[0]}]},
    {...arrangement,groups:[group,{name:'Voice',members:['00']}]},
    {...arrangement,groups:[{...group,members:[0,'conditional']}],presets:[{...preset,enable:[0,'conditional']}]},
    {...arrangement,presets:[{...preset,disable:['0']}]},
    {...arrangement,groups:[{...group,id:'local'}]},{...arrangement,presets:[{...preset,id:'local'}]},
    {...arrangement,toggleableIdentifiers:[{edit:bad}]},{...arrangement,groups:[{name:bad,members:[{content:bad}]}]},
    {mode,groups:[{name:bad,members:['unlisted']}],presets:[{name:bad,enable:['00'],disable:[]}],toggleableIdentifiers:['sep']},
    {mode,groups:[],presets:[],toggleableIdentifiers:[]}];
  for(const key of ['content','prompts','prompt_order','changes','blocks','rawParams','add','delete','edit','unknown','extensions']){
    cases.push({result:arrangement,[key]:bad},{...arrangement,groups:[{...group,[key]:bad}]},
      {...arrangement,presets:[{...preset,[key]:bad}]});
  }
  for(const raw of cases){
    answers.push(chat(raw));
    await assert.rejects(model.runTask(reconcile,input),invalid);
    assert.equal(last().output,'');assert.equal(last().recovery,undefined);
  }
  assert.equal(calls.length,cases.length);checkPrivacy();
});

test('an existing exclusive group still constrains new modes, and unchecked permissions cannot be silently restored',async t=>{
  const {ai,doc,model,answers,last}=await fixture(t);
  const scope={scopeId:0,groups:[{id:'old',name:'One',members:[0,'conditional'],exclusive:true}],
    presets:[],toggleableIdentifiers:[]};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[scope]};
  const input=ai.projectOrganizeUI(doc);
  answers.push(chat({mode,presets:[{name:'Conflict',enable:['0','conditional'],disable:[]}]}),
    chat({mode,presets:arrangement.presets}));
  await assert.rejects(model.runTask(reconcile,input),invalid);
  assert.equal(last().output,'');
  const proposal=await model.runTask(reconcile,input);
  assert.deepEqual(plain(proposal.toggleableIdentifiers),[0]);
  assert.notEqual(last().result,proposal);
  assert.deepEqual(plain(last().result),plain(proposal));
  assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal:last().result}),invalid);
  assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal,toggleIndices:[]}),{code:'chatPreset.notAllowed'});
  assert.deepEqual(scope.toggleableIdentifiers,[]);
});

test('a new or upgraded exclusive group must agree with retained modes, including after partial adoption',async t=>{
  const {app,ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  const current={scopeId:0,groups:[{id:0,name:'Style',members:[0,'conditional'],exclusive:false}],
    presets:[{id:0,name:'Both',enable:['0','conditional'],disable:[],vendor:bad}],toggleableIdentifiers:[0,'conditional']};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[current]};
  const before=JSON.stringify(doc),input=ai.projectOrganizeUI(doc);
  const upgrade={name:'Style',members:['0'],exclusive:true};
  for(const group of [upgrade,{name:'Tone',members:[0,'conditional'],exclusive:true}]){
    answers.push(chat({mode,groups:[group],presets:[]}));
    await assert.rejects(model.runTask(reconcile,input),invalid);
    assert.equal(last().output,'');assert.equal(last().result,undefined);
  }
  const proposal=ai.validateResponse(reconcile,{mode,groups:[upgrade],
    presets:[{name:'Both',enable:[0],disable:['conditional']}]},input);
  const next=app.TAChatPresetUIMeta.read(ai.applyOrganizeUI(doc,'0',{proposal}),0).scope;
  assert.equal(next.groups[0].id,0);assert.equal(next.groups[0].exclusive,true);
  assert.deepEqual(plain(next.presets),[{...current.presets[0],enable:[0],disable:['conditional']}]);
  assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal,presetIndices:[]}),{code:'chatPreset.exclusiveConflict'});
  assert.equal(JSON.stringify(doc),before);checkPrivacy();
});

test('moving a member or relaxing the old exclusive group permits a coordinated new mode',async t=>{
  const {app,ai,doc}=await fixture(t);
  const current={scopeId:'0',groups:[{id:0,name:'Style',members:['0','conditional'],exclusive:true}],
    presets:[],toggleableIdentifiers:[]};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[current]};
  const input=ai.projectOrganizeUI(doc);
  for(const name of ['Tone','Style']){
    const proposal=ai.validateResponse(reconcile,{mode,groups:[{name,members:[0],exclusive:false}],
      presets:[{name:'Both',enable:['0','conditional'],disable:[]}]},input);
    const next=app.TAChatPresetUIMeta.read(ai.applyOrganizeUI(doc,0,{proposal}),0).scope;
    assert.equal(next.groups.length,name==='Tone'?2:1);
    assert.deepEqual(plain(next.presets[0].enable),['0','conditional']);
    assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal,groupIndices:[]}),{code:'chatPreset.exclusiveConflict'});
  }
});

test('hidden mixed groups still constrain public modes without exposing their identity or losing members',async t=>{
  const {doc,ai,model,answers,last,calls,checkPrivacy}=await fixture(t);
  const current={scopeId:0,groups:[{id:bad+'-group',name:bad+'-name',members:[0,'conditional','HIDDEN_ID'],exclusive:true}],
    presets:[],toggleableIdentifiers:[]};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[current]};
  const before=JSON.stringify(doc),input=ai.projectOrganizeUI(doc);
  assert.deepEqual(plain(input.current.groups),[]);clean(input);
  for(const raw of [{presets:[{name:'Both',enable:['0','conditional'],disable:[]}]},
    {groups:[{name:'Other',members:['0']}]}]){
    answers.push(chat({mode,...raw}));
    await assert.rejects(model.runTask(reconcile,input),{...invalid,message:invalid.code});
    assert.equal(last().output,'');assert.equal(last().result,undefined);
  }
  assert.equal(calls.length,2);assert.equal(JSON.stringify(doc),before);checkPrivacy();
});

test('distinct exclusive groups with the same public name do not conflict across group IDs',async t=>{
  const {app,doc,ai}=await fixture(t);
  const groups=[{id:0,name:'Same',members:['0'],exclusive:true},{id:'00',name:'Same',members:['conditional'],exclusive:true}];
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[{scopeId:0,groups,presets:[],toggleableIdentifiers:[]}]};
  const proposal=ai.validateResponse(reconcile,{mode,presets:[{name:'Both',enable:[0,'conditional'],disable:[]}]},
    ai.projectOrganizeUI(doc));
  const next=app.TAChatPresetUIMeta.read(ai.applyOrganizeUI(doc,0,{proposal}),0).scope;
  assert.deepEqual(plain(next.groups),groups);assert.deepEqual(plain(next.presets[0].enable),[0,'conditional']);
});

test('same-name public shortcuts coexist with hidden ones and later update only the visible IDs',async t=>{
  const {app,doc,ai,model,answers,checkPrivacy}=await fixture(t);
  const group={id:0,name:'Voice',members:['HIDDEN_ID'],vendor:bad};
  const presets=[{id:'00',name:'First',enable:['HIDDEN_ID'],disable:[],vendor:bad},
    {id:0,name:'Locked',enable:[],disable:['00'],vendor:bad}];
  const current={scopeId:0,groups:[group],presets,toggleableIdentifiers:['HIDDEN_ID','00']};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[current]};
  const before=JSON.stringify(doc),input=ai.projectOrganizeUI(doc);
  assert.deepEqual(plain(input.current),{groups:[],presets:[],toggleableIdentifiers:[]});
  const changes={...arrangement,presets:[...arrangement.presets,{name:'Locked',enable:['conditional'],disable:[]}]};
  answers.push(chat(changes));
  const proposal=await model.runTask(reconcile,input);
  const next=ai.applyOrganizeUI(doc,0,{proposal}),scope=app.TAChatPresetUIMeta.read(next,0).scope;
  assert.equal(JSON.stringify(doc),before);
  assert.equal(scope.groups.length,2);assert.equal(scope.presets.length,4);
  assert.deepEqual(plain(scope.groups[0]),group);assert.deepEqual(plain(scope.presets.slice(0,2)),presets);
  assert.match(scope.groups[1].id,/^group_/);
  for(const item of scope.presets.slice(2))assert.match(item.id,/^mode_/);
  assert.deepEqual(plain(ai.applyOrganizeUI(doc,'0',{proposal})),plain(next));
  for(const item of [scope.groups[1],...scope.presets.slice(2)])
    assert.ok(!JSON.stringify([proposal,model.history()]).includes(item.id));
  const again=ai.projectOrganizeUI(next);clean(again);
  assert.deepEqual(plain(again.current.groups),changes.groups);assert.deepEqual(plain(again.current.presets),changes.presets);
  const update=ai.validateResponse(reconcile,{...changes,groups:[{name:'Voice',members:['conditional']}],
    presets:[{name:'First',enable:['conditional'],disable:[0]}]},again);
  const revised=app.TAChatPresetUIMeta.read(ai.applyOrganizeUI(next,'0',{proposal:update}),0).scope;
  assert.deepEqual(plain(revised.groups[0]),group);assert.deepEqual(plain(revised.presets.slice(0,2)),presets);
  assert.deepEqual(plain(revised.groups[1]),{...scope.groups[1],members:['0','conditional'],exclusive:false});
  assert.deepEqual(plain(revised.presets[2]),{...scope.presets[2],enable:['conditional'],disable:[0]});
  checkPrivacy();
});

test('only reviewed selections can change shortcuts, retaining vendor fields, other scopes, local IDs and all authored bytes',async t=>{
  const {app,ai,doc,model,answers}=await fixture(t);
  delete doc.rawParams.api_key;
  const other={scopeId:'00',groups:[],presets:[],toggleableIdentifiers:[],vendor:true};
  const current={scopeId:0,groups:[{id:0,name:'Voice',members:[0],vendor:'keep'}],presets:[],toggleableIdentifiers:[],flag:1};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[other,current],vendor:true};
  const before=JSON.stringify(doc),input=ai.projectOrganizeUI(doc);
  answers.push(chat({...arrangement,groups:[...arrangement.groups,{name:'Skip',members:['00']},{name:'New',members:['conditional']}],
    presets:[...arrangement.presets,{name:'Skip',enable:['conditional'],disable:[]}],toggleableIdentifiers:[0,'conditional']}));
  const proposal=await model.runTask(reconcile,input);
  const selection={proposal,groupIndices:[0,2],presetIndices:[0],toggleIndices:[0]};
  const next=ai.applyOrganizeUI(doc,'0',selection),meta=app.TAChatPresetUIMeta.read(next,0);
  assert.equal(JSON.stringify(doc),before);assert.equal(app.TAChatPresets.valid(next),true);
  for(const key of ['prompts','prompt_order'])assert.equal(JSON.stringify(next[key]),JSON.stringify(doc[key]));
  assert.equal(meta.config.vendor,true);assert.deepEqual(plain(meta.config.scopes[0]),other);
  assert.equal(next.rawParams.extensions.large,'EXTENSION_PAYLOAD');assert.equal(meta.scope.flag,1);
  assert.equal(meta.scope.groups[0].id,0);assert.equal(meta.scope.groups[0].vendor,'keep');
  assert.equal(meta.scope.groups.length,2);assert.match(meta.scope.groups[1].id,/^group_/);
  assert.equal(meta.scope.presets.length,1);assert.match(meta.scope.presets[0].id,/^mode_/);
  assert.deepEqual(plain(meta.scope.toggleableIdentifiers),[0]);
  assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal,groupIndices:[],presetIndices:[],toggleIndices:[]}));
  assert.throws(()=>ai.applyOrganizeUI(doc,0,{proposal:structuredClone(proposal)}),invalid);
  const stale={code:'chatPreset.stale'};
  assert.throws(()=>ai.applyOrganizeUI(doc,'00',selection),stale);
  for(const mutate of [d=>d.prompts[0].content+='x',d=>d.meta.lockedIdentifiers.push(0),d=>d.meta.noSendIdentifiers.push(0),
    d=>d.prompt_order[0].order.reverse(),d=>d.meta.updatedAt='2021-04-05',d=>d.rawParams.extensions.large='changed']){
    const changed=structuredClone(doc);mutate(changed);assert.throws(()=>ai.applyOrganizeUI(changed,0,selection),stale);
  }
  proposal.groups[0].members.push('HIDDEN_ID');
  assert.throws(()=>ai.applyOrganizeUI(doc,0,selection),invalid);
});

const rewriteModes=['slim','positive','sharpen','adapt_style','custom'];
const revision=(mode='slim',selectedIdentifiers=[0])=>({mode,selectedIdentifiers,instruction:'Clarify the rule.'});
const editLine={identifier:'0',content:'Wait.',rationale:'Shorter.'};
const part=(content,role='user')=>({name:'Rule',role,content});
const splitPlan={mode:'split',summary:'Two beats',target:'0',parts:[part('Watch.'),part('Wait.')]};
test('revision registry binds six modes, keeps target bodies complete and budgets escaped output locally',async t=>{
  const {ai,app,model,doc,ops,calls}=await fixture(t);
  const body='a'.repeat(159)+'🌊'+'夜'.repeat(4700)+'PUBLIC_TAIL';
  doc.prompts[0].content=body;
  doc.prompt_order[0].order.unshift({identifier:'0',enabled:false});
  doc.prompt_order[1].order.push({identifier:0});
  const legacy=ops.sanitizeForModel(doc,{selectedIdentifiers:[0]});
  assert.equal(ai.outputBudget(revise,legacy),16384);
  assert.deepEqual(plain(ai.stableKeys(revise)),['prompts','order']);
  for(const mode of [...rewriteModes,'split']){
    const input=ai.projectRevise(doc,{...revision(mode),scopeId:'0'});
    assert.equal(ai.isPresetTask(revise,mode),true);
    assert.equal(ai.format(revise,mode),mode==='split'?'split':'revise');
    assert.equal(ai.minimumText(revise,mode),1024);
    assert.deepEqual(plain(ai.stableKeys(revise,mode)),['scopeId','order','catalog']);
    assert.equal(ai.checkInput(revise,input,mode),input);
    assert.deepEqual(plain(input.order.map(p=>p.identifier)),[0,'00','conditional','chatHistory','sep']);
    assert.deepEqual(plain(input.catalog.map(p=>p.identifier)),[0,'00','conditional','chatHistory','sep','unlisted']);
    assert.equal(input.catalog[0].excerpt,'a'.repeat(159));assert.ok(input.catalog[0].truncated);
    assert.ok(input.catalog[1].locked && input.catalog[3].marker && input.catalog[4].separator && input.catalog[5].unlisted);
    assert.ok(input.catalog.every(p=>!('content' in p)));
    assert.deepEqual(plain(input.targets),[{identifier:0,name:'Zero',role:'user',content:body,position:0,depth:4,
      order:100,triggers:[],enabled:false,sharedScopeCount:1}]);
    clean(input);
    const report=model.inspectRequestBudget(revise,input,{mode});
    assert.equal(report.outputCap,16384);
    assert.ok(report.scope.includes(app.TAI18n.t(ai.reviseModes[mode])));
    assert.match(report.scope,/Scope 0 .*1 full .*6 catalog/);
  }
  for(const [body,cap] of [['night',4096],['夜'.repeat(1500),8192],['a'.repeat(16000),16384],['"'.repeat(2800),16384]]){
    doc.prompts[0].content=body;
    const input=ai.projectRevise(doc,revision());
    assert.equal(ai.outputBudget(revise,input),cap);
    assert.equal(model.inspectRequestBudget(revise,input).outputCap,cap);
  }
  assert.equal(calls.length,0);
});

test('invalid revision options, scope, privacy, mode confusion and mutation fail before transport',async t=>{
  const {ai,model,doc,calls,checkPrivacy}=await fixture(t);
  const opts=revision(),split=revision('split');
  for(const badOptions of [null,{}, {selectedIdentifiers:[0]},{...opts,mode:'future'}, {...opts,mode:'organize_ui'},
    {...opts,unknown:1},{...opts,api_key:bad},{...opts,instruction:'x'.repeat(2001)},{...opts,instruction:'\ud800'},
    {...opts,instruction:hidden},{...opts,styleTarget:'no'},{...opts,scopeId:null},{...revision('custom'),instruction:' '},
    {...revision('adapt_style'),instruction:''},{...revision('adapt_style'),styleTarget:hidden},
    {...revision('adapt_style'),styleTarget:'\udc00'},{...revision('adapt_style'),styleTarget:'x'.repeat(501)},
    ...[[],['0',0],['missing'],['chatHistory'],['sep'],['HIDDEN_ID'],['00'],[null]].map(selectedIdentifiers=>({...opts,selectedIdentifiers})),
    {...split,selectedIdentifiers:[0,'conditional']}]){
    assert.throws(()=>ai.projectRevise(doc,badOptions),blocked);
  }
  assert.throws(()=>ai.projectRevise(doc,revision('split',['unlisted'])),{code:'chatPreset.anchor'});
  assert.equal(ai.projectRevise(doc,revision('slim',['unlisted'])).targets[0].content,'RULE_UNLISTED');
  doc.prompts[0].content=' ';assert.throws(()=>ai.projectRevise(doc,split),blocked);
  doc.prompts[0].content='Restored.';
  const input=ai.projectRevise(doc,opts),changed=ai.projectRevise(doc,opts);
  changed.targets[0].content='Changed.';
  for(const [task,value,options] of [[revise,input,{mode:'custom'}],[revise,input,{mode:'split'}],
    [revise,structuredClone(input)],[revise,changed],['chat-preset:prescribe',input],[reconcile,input,{mode:'stitch_advisor'}]]){
    assert.throws(()=>model.inspectRequestBudget(task,value,options),blocked);
    await assert.rejects(model.runTask(task,value,options),blocked);
  }
  doc.rawParams.extensions.large='changed';
  assert.throws(()=>model.inspectRequestBudget(revise,input),{code:'chatPreset.stale'});
  await assert.rejects(model.runTask(revise,input),{code:'chatPreset.stale'});
  assert.equal(calls.length,0);assert.equal(model.history().length,0);checkPrivacy();
});

test('all rewrite modes isolate invalid rows without leaking them and apply only the reviewed content',async t=>{
  const {ai,app,model,doc,answers,last,calls,checkPrivacy}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompt_order[1].order.push({identifier:'0'});
  const before=JSON.stringify(doc);
  for(const mode of rewriteModes){
    const input=ai.projectRevise(doc,{...revision(mode,[0,'conditional']),
      ...(mode==='adapt_style'?{styleTarget:'Dry',instruction:''}:{})});
    const rejected=['00','chatHistory','sep','HIDDEN_ID','unlisted','missing'];
    const changes=[{...editLine,identifier:'#0'},...rejected.map(identifier=>({identifier,content:bad,rationale:bad})),
      {identifier:'conditional',content:'Other'}];
    answers.push(chat({note:bad,result:{mode,summary:'Review',changes}}));
    const proposal=await model.runTask(revise,input,{mode});
    assert.equal(last().status,'partial');assert.equal(last().recovery,undefined);clean(proposal);
    assert.deepEqual(plain(proposal.changes),[editLine,changes.at(-1)]);
    assert.deepEqual(plain(proposal.omitted),rejected.map((_,i)=>({index:i+1,reason:i?'scope':'locked'})));
    const rows=ai.summarizeReviseChanges(doc,proposal);
    for(const [i,row] of rows.entries()){
      assert.deepEqual(plain(row.before),plain(app.TAContext.estimate(input.targets[i].content)));
      assert.deepEqual(plain(row.after),plain(app.TAContext.estimate(proposal.changes[i].content)));
      assert.equal(row.tokenChangePercent,Math.round((row.after.tokens-row.before.tokens)*1000/row.before.tokens)/10);
    }
    const selection={proposal,changeIndices:[0]};
    const {next,crossScopeImpacts}=ai.applyRevise(doc,'0',selection);
    assert.deepEqual(plain(crossScopeImpacts),[{id:'0',scopeIds:['00']}]);
    const expected=structuredClone(doc);expected.prompts[0].content=editLine.content;
    assert.equal(JSON.stringify(next),JSON.stringify(expected));assert.equal(JSON.stringify(doc),before);
    assert.throws(()=>ai.applyRevise(doc,0,{proposal,changeIndices:[]}),{code:'chatPreset.selectProposal'});
    assert.throws(()=>ai.applyRevise(doc,0,{proposal:last().result}),invalid);
    assert.throws(()=>ai.applyReviseSplit(doc,0,selection),invalid);
    assert.throws(()=>ai.applyRevise(doc,'00',selection),{code:'chatPreset.stale'});
    assert.throws(()=>ai.applyRevise(doc,undefined,selection),{code:'chatPreset.stale'});
    const drift=structuredClone(doc);drift.rawParams.extensions.extra=1;
    assert.throws(()=>ai.applyRevise(drift,0,selection),{code:'chatPreset.stale'});
    proposal.changes[0].content+='x';assert.throws(()=>ai.applyRevise(doc,0,selection),invalid);
    checkPrivacy();
  }
  assert.equal(calls.length,5);
});

test('rewrite schema and raw privacy checks run before omission, unwrapping or publication',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  const input=ai.projectRevise(doc,revision('slim',[0,'conditional'])),ok={changes:[editLine]};
  for(const raw of [{changes:[]},{changes:{}},{mode:'positive',...ok},{...ok,compression:90},
    {changes:[editLine,{identifier:0,content:'Conflict'}]},{changes:[{identifier:'00',content:bad}]},
    ...['','  ','\ud800',null,42].map(content=>({changes:[editLine,{identifier:'missing',content}]})),
    {note:hidden,result:ok},{result:{note:hidden,...ok}},{changes:[editLine,{identifier:'00',content:hidden}]},
    ...['role','name','enabled','marker','rawParams','extensions','add','delete','prompts','prompt_order','parts','headers']
      .flatMap(key=>[{...ok,[key]:bad},{changes:[{...editLine,[key]:bad}]}])]){
    answers.push(chat(raw));await assert.rejects(model.runTask(revise,input),invalid);
    assert.equal(last().output,'');assert.equal(last().result,undefined);assert.equal(last().recovery,undefined);
  }
  checkPrivacy();
  const original='SHARED_PUBLIC_SENTENCE';
  doc.prompts[0].content='x'.repeat(5000)+original;doc.prompts[5].content=original;
  const publicInput=ai.projectRevise(doc,{...revision('adapt_style'),instruction:original,styleTarget:original});
  assert.equal(ai.validateResponse(revise,{changes:[{...editLine,content:original}]},publicInput).changes[0].content,original);
});

test('hash correction respects literal and private IDs and never collapses 00 into 0',async t=>{
  const {ai,model,doc,answers}=await fixture(t);
  doc.prompts.push({identifier:'#0',content:'Literal.'});
  doc.meta.lockedIdentifiers=[];
  const changes=[{identifier:'#0',content:'Literal edit'},{identifier:'#00',content:'Double edit'}];
  answers.push(chat({changes}),chat({changes}));
  const literal=await model.runTask(revise,ai.projectRevise(doc,revision('custom',['#0','00'])));
  assert.deepEqual(plain(literal.changes.map(c=>c.identifier)),['#0','00']);
  doc.meta.noSendIdentifiers.push('#0');
  const hidden=await model.runTask(revise,ai.projectRevise(doc,revision('custom',[0,'00'])));
  assert.deepEqual(plain(hidden.changes.map(c=>c.identifier)),['00']);
  assert.deepEqual(plain(hidden.omitted),[{index:0,reason:'scope'}]);
});

for(const task of [diagnose,reconcile])test(task+' never maps a private literal #0 to the public block 0',async t=>{
  const {ai,doc,model,answers,last,calls,checkPrivacy}=await fixture(t);
  doc.prompts.push({identifier:'#0',content:hidden});
  doc.meta.noSendIdentifiers.push('#0');
  doc.prompt_order[0].order.push({identifier:'#0'});
  const input=task===diagnose?ai.projectDiagnose(doc):ai.projectOrganizeUI(doc);
  const payload=task===diagnose?{summary:'Review',findings:[{...finding,identifiers:['#0'],title:bad},finding]}:
    {mode,groups:[{name:bad,members:['#0']},{name:'Keep',members:['conditional']}],
      presets:[{name:bad,enable:['#0'],disable:[]}],toggleableIdentifiers:['#0']};
  answers.push(chat({result:payload}));
  const proposal=await model.runTask(task,input);
  assert.equal(last().status,'partial');assert.equal(calls.length,1);
  assert.doesNotMatch(JSON.stringify([input,calls,proposal,last()]),/#0/);
  if(task===diagnose){
    assert.deepEqual(plain(proposal.findings),[finding]);
    assert.deepEqual(plain(proposal.omitted),[{index:0,reason:'scope'}]);
  }else{
    assert.deepEqual(plain(proposal.groups),[{name:'Keep',members:['conditional'],exclusive:false}]);
    assert.deepEqual(plain(proposal.presets),[]);assert.deepEqual(plain(proposal.toggleableIdentifiers),[]);
    assert.deepEqual(plain(proposal.omitted),['groups','presets','toggleableIdentifiers'].map(section=>({section,index:0,reason:'scope'})));
  }
  checkPrivacy();
});

test('imported empty roles split as system, custom roles remain editable only as text',async t=>{
  const {app,ai,calls,checkPrivacy}=await fixture(t);
  const prompts=[{identifier:0,role:'',content:'First.'},{identifier:'00',content:'Other.'},
    {identifier:'custom',role:'developer',content:'Write.'},{identifier:'extra',role:'tool',content:'Read.'}];
  const {preset}=app.TAChatPresets.importNativePreset({prompts,
    prompt_order:[{character_id:0,order:prompts.map(({identifier})=>({identifier}))}]});
  assert.ok(app.TAChatPresets.valid(preset));
  for(const target of [0,'00']){
    const input=ai.projectRevise(preset,revision('split',[target]));
    assert.equal(input.catalog.find(p=>p.identifier===target).role,'system');
    assert.equal(input.targets[0].role,'system');
    const proposal=ai.validateResponse(revise,{target,parts:[part('One','system'),part('Two','system')]},input);
    const {next}=ai.applyReviseSplit(preset,0,{proposal});
    assert.deepEqual(plain(next.prompts.filter(p=>String(p.identifier).startsWith('prompt_')).map(p=>p.role)),['system','system']);
  }
  for(const id of ['custom','extra']){
    assert.throws(()=>ai.projectRevise(preset,revision('split',[id])),{code:'chatPreset.splitRole'});
    for(const mode of rewriteModes){
      const input=ai.projectRevise(preset,revision(mode,[id]));
      const proposal=ai.validateResponse(revise,{changes:[{identifier:id,content:'Edited.'}]},input);
      const {next}=ai.applyRevise(preset,0,{proposal});
      assert.deepEqual(plain(next.prompts.find(p=>p.identifier===id)),{...prompts.find(p=>p.identifier===id),content:'Edited.'});
    }
  }
  assert.equal(calls.length,0);assert.deepEqual(plain(preset.prompts),prompts);checkPrivacy();
});

for(const conflict of ['notAllowed','exclusiveConflict'])test('split can clean only the reviewed scope despite '+conflict,async t=>{
  const {app,ai,doc}=await fixture(t);
  delete doc.rawParams.api_key;
  const sync=app.TAChatPresetSync,meta=app.TAChatPresetUIMeta;
  doc.prompt_order[0].order.push({identifier:'lost'});
  doc.prompt_order[1].order.push({identifier:0},{identifier:'other-missing'});
  const group={id:0,name:'Old',members:['00','conditional'],exclusive:true,unknown:'keep'};
  const preset={id:'old',name:'Both',enable:conflict==='notAllowed'?['conditional']:['00','conditional'],disable:[],extra:1};
  const allowed=conflict==='notAllowed'?['00']:['00','conditional'];
  const current={scopeId:'0',extra:'here',toggleableIdentifiers:[0,'lost','sep',...allowed],
    groups:[{id:'split',name:'Target',members:['0','unlisted','chatHistory']},group],
    presets:[{id:0,name:'Remove',enable:['0'],disable:['lost']},preset]};
  const other={scopeId:'00',toggleableIdentifiers:['other-missing'],groups:[],presets:[],unknown:{n:3}};
  doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[other,current],vendor:true};
  assert.equal(meta.read(doc).status,'valid');assert.ok(app.TAChatPresets.valid(doc));
  const proposal=ai.validateResponse(revise,splitPlan,ai.projectRevise(doc,revision('split')));
  const {next}=ai.applyReviseSplit(doc,0,{proposal}),before=JSON.stringify(next);
  const issues=sync.auditReferences(next,0);
  assert.ok(issues.every(i=>i.scopeId==='0' && i.field!=='order'));
  assert.deepEqual([...new Set(issues.map(i=>i.reason))].sort(),['fixed','missing','unlisted']);
  const cleaned=sync.cleanReferences(next,'0');
  assert.equal(JSON.stringify(next),before);
  assert.equal(JSON.stringify(cleaned.prompt_order),JSON.stringify(next.prompt_order));
  const expected={...current,groups:[group],presets:[preset],toggleableIdentifiers:allowed};
  assert.equal(JSON.stringify(cleaned.rawParams),JSON.stringify({...next.rawParams,extensions:{...next.rawParams.extensions,
    quilvori_preset_ui:{version:1,scopes:[other,expected],vendor:true}}}));
  assert.ok(app.TAChatPresets.valid(cleaned));assert.equal(sync.auditReferences(cleaned,0).length,0);
  assert.throws(()=>meta.configure(cleaned,0,expected),{code:'chatPreset.'+conflict});
  assert.ok(sync.auditReferences(cleaned).some(i=>i.scopeId==='00'));
});

test('EJS blocks and expressions must balance within each split message, outside comments and literals',async t=>{
  const {doc,ai}=await fixture(t);
  function split(original,...parts){
    doc.prompts[0].content=original;
    return ai.validateResponse(revise,{target:0,parts:parts.map(p=>part(p))},ai.projectRevise(doc,revision('split')));
  }
  for(const [left,right] of [
    ['<% if (getvar("mode") === "combat") { %>\nHit hard.','<% } %>\nTalk soft.'],
    ['<% if (a) { %>x<% } else { %>y','<% } %>'],
    ['<% if (a) { %>x','<% } else { %>y<% } %>'],
    ['<% rows.forEach(row => { %>text','<% }); %>'],
    ['<% const items = [ %>','<% ]; %>'],['<% call( %>','<% ); %>'],
    ['<% if (x) { /* } */ %>a','<% // {\n} %>b'],
    ['<% if (x) { %><%= `outer } ${`inner ${x}`}` %>','<% } %>'],
  ]){
    const source=left+right;
    assert.throws(()=>split(source,left,right),invalid,source);
    assert.equal(split(source,source,'Next.').parts.length,2);
  }
  for(const literal of ['<%= getvar("a{b") %>',"<% const q = 'a]b'; %>",'<% // {\nconst a = 1; %>',
    '<% /* [({ */ const text = `value } ${JSON.stringify({a: "}"})}`; %>',
    '<%# {([ %>','<%% if (a) { %>','<% const q = "quoted \\"}"; %>']){
    // Characters in a literal must not cancel an unrelated real delimiter.
    const end='<% } %>';
    assert.equal(split(literal+end,literal,end).parts.length,2,literal);
    assert.equal(split(literal,literal,'Next').parts.length,2,literal);
  }
});

test('EJS regex literals can match delimiters independently without hiding real control blocks or division',async t=>{
  const {doc,ai}=await fixture(t);
  function split(left,right){
    doc.prompts[0].content=left+right;
    return ai.validateResponse(revise,{target:'0',parts:[part(left),part(right)]},ai.projectRevise(doc,revision('split')));
  }
  for(const [open,close] of [['\\{','\\}'],['\\(','\\)'],['[\\[/]','[\\]/]']]){
    assert.equal(split('<% const left=/'+open+'/; %>','<% const right=/'+close+'/; %>').parts.length,2);
  }
  assert.throws(()=>split('<% if (/["}]/.test(value)) { %>yes','<% } %>'),invalid);
  assert.throws(()=>split('<% if (a / b / c >= 2) { %>yes','<% } %>'),invalid);
  assert.equal(split('<% const x = a / (b + c); %>','<% const y = 2 / 3; %>').parts.length,2);
});

test('paired XML void names cannot be reopened in a later part to hide a torn tag',async t=>{
  const {doc,ai}=await fixture(t);
  for(const name of ['input','meta']){
    const original='<'+name+'>one</'+name+'>';
    doc.prompts[0].content=original;
    const input=ai.projectRevise(doc,revision('split'));
    const validate=(a,b)=>ai.validateResponse(revise,{target:0,parts:[part(a),part(b)]},input);
    assert.throws(()=>validate('<'+name+'>one','<'+name+'>two</'+name+'>'),invalid);
    assert.equal(validate(original,'More').parts.length,2);
  }
  doc.prompts[0].content='<input disabled><br>Text';
  const input=ai.projectRevise(doc,revision('split'));
  assert.equal(ai.validateResponse(revise,{target:0,parts:[part('<input disabled><br>'),part('Text')]},input).parts.length,2);
});

test('split rejects role drift, invalid shape, authority changes and private echoes before publication',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  const input=ai.projectRevise(doc,revision('split')),one=part('First');
  const cases=[{target:'00'},{mode:'custom'},{parts:[one]},{parts:Array(13).fill(one)},{parts:{}},
    {changes:[editLine]},{summary:hidden},{target:0,parts:[one,part(hidden)]},
    ...[{role:'assistant'},{role:'tool'},{name:''},{name:'x'.repeat(121)},{name:'\ud800'},{content:' '},
      {content:'x'.repeat(12001)},{content:'\udc00'},{rationale:hidden}].map(p=>({parts:[one,{...one,...p}]})),
    ...['identifier','id','marker','extensions','rawParams','depth','order','enabled','changes','api_key']
      .flatMap(key=>[{[key]:bad},{parts:[one,{...one,[key]:bad}]}])];
  for(const patch of cases){
    answers.push(chat({...splitPlan,...patch}));
    await assert.rejects(model.runTask(revise,input),invalid);
    assert.equal(last().output,'');assert.equal(last().result,undefined);
  }
  answers.push(chat({note:hidden,result:splitPlan}));await assert.rejects(model.runTask(revise,input),invalid);
  checkPrivacy();
});

test('split parses each message separately and preserves state, templates, dynamic macros and protocol pairs',async t=>{
  const {doc,ai}=await fixture(t);
  const split=(source,...texts)=>{
    doc.prompts[0].content=source;
    return ai.validateResponse(revise,{target:0,parts:texts.map(s=>part(s))},ai.projectRevise(doc,revision('split')));
  };
  const fence='~~~xml\n<example>\n~~~',ejs='<%= getvar("river") %>',outlet='{{outlet::voice}}';
  for(const [a,b] of [['{{char','}}'],['<%= value','%>'],['[InitVar]x','[/InitVar]'],
    ['[mvu_update]x','[/mvu_update]'],['<tag>x','</tag>'],['<a>x','</a>'],['<zone id="a>b">x','</zone>'],
    ['<input>x','</input>'],['<meta>one','</meta>'],['<a data="{{user}}">x','</a>'],
    ['~~~xml\n<example>','\n~~~'],['{{setvar::a::{{user}}','}}']]){
    assert.throws(()=>split(a+b,a,b),invalid);
  }
  for(const broken of ['{{foo','}}','<% foo','~~~\ncode','[InitVar]x','[mvu_update]x'])
    assert.throws(()=>split('Clean.',broken,'More.'),invalid);
  for(const atom of ['{{setvar::river::1}}','{{getvar::river}}','{{setglobalvar::river::2}}','{{getglobalvar::river}}',
    '{{addvar::river::1}}','{{incvar::river}}','{{decvar::river}}',outlet,ejs,'{{user}}','{{char}}','{{persona}}']){
    assert.throws(()=>split('First '+atom+' end','First','end'),invalid);
    assert.throws(()=>split(atom,'{{// '+atom+' }}','end'),invalid);
  }
  for(const global of ['','global']){
    const set='{{set'+global+'var::river::1}}',get='{{get'+global+'var::river}}';
    assert.throws(()=>split(set+get,get,set),invalid);
    assert.throws(()=>split(set+get+set,set,get),invalid);
  }
  const left='{{setvar::river::{{user}}}}<scene key="a>b"><br>1 < 2<hr/></scene>\n'+fence;
  const right='{{getvar::river}} '+ejs+' '+outlet+' [InitVar]n: 1[/InitVar][mvu_update]x[/mvu_update]';
  assert.equal(split(left+'\n'+right+'{{// note }}',left,right+' {{user}}').parts.length,2);
  assert.equal(split('{{// <title> }}<br> 2 > 1','<hr> 2 > 1','<br> 1 < 2').parts.length,2);
  assert.equal(split('First and second','<input disabled><br> a < b','<hr> 2 > 1').parts.length,2);
  assert.throws(()=>split('<a><b>x</b></a>','<a><b>x</a></b>','Next'),invalid);
  assert.equal(split('<a><b>x</b></a>','<a><b>x</b></a>','Next').parts.length,2);
});

for(const shared of [true,false])test('split replaces the first row, retains scope boundaries and audits shortcuts, shared='+shared,async t=>{
  const {app,ai,model,doc,answers,last,calls,checkPrivacy}=await fixture(t);
  delete doc.rawParams.api_key;
  Object.assign(doc.prompts[0],{injection_position:1,injection_depth:0,injection_order:17,injection_trigger:['continue'],
    forbid_overrides:true,system_prompt:false,enabled:true});
  doc.prompt_order[0].order[0]={identifier:'0',enabled:false,custom:7};
  doc.prompt_order[0].order.push({identifier:0,enabled:true});
  if(shared)doc.prompt_order[1].order.unshift({identifier:0,enabled:true});
  const shortcuts={version:1,scopes:[{scopeId:0,groups:[{id:'g',name:'One',members:['0']}],
    presets:[{id:'p',name:'Only',enable:[0],disable:[]}],toggleableIdentifiers:[0]}]};
  doc.rawParams.extensions.quilvori_preset_ui=shortcuts;
  const before=JSON.stringify(doc),input=ai.projectRevise(doc,revision('split'));
  answers.push(chat({note:bad,result:{...splitPlan,target:'#0'}}));
  const proposal=await model.runTask(revise,input),selection={proposal};
  assert.equal(proposal.target,'0');
  const {next,otherScopes}=ai.applyReviseSplit(doc,'0',selection);
  assert.deepEqual(plain(otherScopes),shared?['00']:[]);
  assert.equal(JSON.stringify(ai.applyReviseSplit(doc,0,selection).next),JSON.stringify(next));
  assert.equal(JSON.stringify(doc),before);assert.equal(app.TAChatPresets.valid(next),true);
  assert.deepEqual(next.meta,doc.meta);assert.deepEqual(next.rawParams,doc.rawParams);
  assert.equal(JSON.stringify(next.prompt_order[1]),JSON.stringify(doc.prompt_order[1]));
  assert.deepEqual(plain(next.prompt_order[0].order.slice(2)),plain(doc.prompt_order[0].order.slice(1,-1)));
  assert.ok(!next.prompt_order[0].order.some(p=>String(p.identifier)==='0'));
  assert.equal(next.prompts.length,doc.prompts.length+(shared?2:1));
  assert.deepEqual(next.prompts.find(p=>String(p.identifier)==='0'),shared?doc.prompts[0]:undefined);
  const rows=next.prompt_order[0].order.slice(0,2);
  const children=rows.map(row=>next.prompts.find(p=>p.identifier===row.identifier));
  assert.notEqual(children[0].injection_trigger,children[1].injection_trigger);
  assert.notEqual(children[0].extensions,doc.prompts[0].extensions);
  assert.notEqual(rows[0].identifier,rows[1].identifier);
  for(const [i,row] of rows.entries()){
    assert.match(row.identifier,/^prompt_/);assert.equal(row.enabled,false);assert.equal(row.custom,7);
    assert.deepEqual(plain(next.prompts.find(p=>p.identifier===row.identifier)),
      plain({...doc.prompts[0],identifier:row.identifier,...splitPlan.parts[i]}));
    assert.ok(!JSON.stringify([proposal,calls,model.history()]).includes(row.identifier));
  }
  const sync=app.TAChatPresetSync,issues=sync.auditReferences(next);
  assert.equal(issues.length,3);assert.ok(issues.every(i=>i.reason===(shared?'unlisted':'missing')));
  const cleanDoc=sync.cleanReferences(next);
  assert.equal(sync.auditReferences(cleanDoc).length,0);
  assert.deepEqual(plain(next.rawParams.extensions.quilvori_preset_ui),shortcuts);
  assert.throws(()=>ai.applyReviseSplit(doc,0,{proposal:last().result}),invalid);
  assert.throws(()=>ai.applyRevise(doc,0,selection),invalid);
  const drift=structuredClone(doc);drift.prompts[0].content+='x';
  assert.throws(()=>ai.applyReviseSplit(drift,0,selection),{code:'chatPreset.stale'});
  assert.throws(()=>ai.applyReviseSplit(doc,'00',selection),{code:'chatPreset.stale'});
  assert.throws(()=>ai.applyReviseSplit(doc,undefined,selection),{code:'chatPreset.stale'});
  proposal.parts[0].role='assistant';assert.throws(()=>ai.applyReviseSplit(doc,0,selection),invalid);
  checkPrivacy();
});

test('split preserves the implicit system role and refuses IDs that could revive a dangling reference in another scope',async t=>{
  const {app,ai,doc}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompt_order[1].order.push({identifier:'prompt_reserved'});
  const input=ai.projectRevise(doc,revision('split',['conditional']));
  const plan={target:'conditional',parts:[part('One','system'),part('Two','system')]};
  const uid=app.TAChatPresets.uid;
  let index=0;
  app.TAChatPresets.uid=prefix=>index++===0?'prompt_reserved':uid(prefix);
  assert.throws(()=>ai.validateResponse(revise,plan,input),invalid);
  const proposal=ai.validateResponse(revise,plan,input);
  const {next}=ai.applyReviseSplit(doc,0,{proposal});
  assert.equal(next.prompts.filter(p=>p.role==='system' && p.injection_trigger?.includes('continue')).length,2);
  assert.ok(!next.prompts.some(p=>p.identifier==='prompt_reserved'));
});

test('registry, absent prompts, scope/trigger order, catalog privacy and Unicode-safe excerpts',async t=>{
  const {app,ai,ops,model,doc,project,calls}=await fixture(t);
  assert.deepEqual([explain,diagnose,revise].map(task=>ai.outputBudget(task,{})),[4096,6144,16384]);
  for(const task of [explain,diagnose,revise]){
    assert.ok(ai.isPresetTask(task));
    assert.equal(ai.isPresetTask(task,'custom'),task===revise);
    assert.equal(ai.isPresetTask(task,'stitch_advisor'),false);
    assert.equal(ai.format(task),task===diagnose?'diagnose':'legacy');
    assert.match(ai.describeScope(task,{},app.TAI18n.t),/0/);
    assert.ok(!ai.stableKeys(task).some(k=>['instruction','selectedIdentifiers','trigger','focus','clicheSummary'].includes(k)));
  }
  const before=structuredClone(doc);
  const input=project({scopeId:'0',focus:'order',instruction:'read',clicheSummary:{matches:'3',blocks:1,raw:hidden,
    total:'9007199254740992',hits:'1e3'}});
  assert.deepEqual(plain(input.clicheSummary),{matches:3,blocks:1});
  assert.equal(input.trigger,'normal');assert.equal(input.scopeId,0);
  assert.deepEqual(plain(input.prompts.map(p=>p.identifier)),[0]);
  assert.deepEqual(plain(input.order.map(p=>p.identifier)),[0,'00','conditional','chatHistory','sep']);
  assert.deepEqual(plain(input.catalog.map(p=>p.identifier)).sort(),['00','chatHistory','conditional','sep','unlisted']);
  assert.ok(input.catalog.every(row=>!('content' in row) && row.reasons.length));
  const disabled=input.catalog.find(row=>row.identifier==='00');
  assert.equal(disabled.chars,'RULE_DISABLED'.length);assert.ok(disabled.tokens>0);
  assert.doesNotMatch(JSON.stringify(input),/RULE_|extensions|Do not send/);
  const estimate=model.inspectRequestBudget(diagnose,input);
  assert.match(estimate.scope,/Scope 0 .*1 active texts .*5 catalog only/);
  clean(estimate);assert.equal(calls.length,0);
  assert.equal(project({trigger:'continue'}).prompts.at(-1).content,'RULE_TRIGGER');
  assert.equal(project({scopeId:'00'}).prompts[0].content,'RULE_DISABLED');
  assert.deepEqual(plain(doc),before);
  doc.prompts[0].content='a'.repeat(4095)+'🚢'+'x'.repeat(6000);
  const clipped=project();
  assert.equal(clipped.prompts[0].truncated,true);
  assert.equal(clipped.prompts[0].content,'a'.repeat(4095));
  const result=ai.validateResponse(diagnose,{...ok,findings:[{...finding,evidence:'aaa'}]},clipped);
  assert.equal(result.findings[0].evidenceStatus,'unverified');
  assert.throws(()=>ops.sanitizeForModel(doc,{mode:'slim'}),blocked);
});

test('paste checks ignore protocol keys and compare public bodies in full before cropping',async t=>{
  const {ai,doc,project}=await fixture(t);
  const privateBlock=doc.prompts.find(p=>p.identifier==='HIDDEN_ID');
  privateBlock.content='identifier';
  const input=project();
  assert.doesNotThrow(()=>ai.validateResponse(diagnose,{...ok,findings:[finding]},input));
  privateBlock.content=hidden.repeat(550);
  assert.throws(()=>project({instruction:privateBlock.content}),blocked);
  doc.prompts[0].content='prefix '+privateBlock.content;
  const shared=project();
  assert.equal(shared.prompts[0].truncated,true);
  assert.doesNotThrow(()=>ai.validateResponse(diagnose,{...ok,summary:privateBlock.content},shared));
  assert.doesNotMatch(JSON.stringify(shared),/HIDDEN_ID|Do not send/);
});

test('diagnosis accepts public rules and catalog headings shared with private backups, without sending the backups',async t=>{
  const {doc,project,model,answers,calls,last,checkPrivacy}=await fixture(t);
  const rule='Keep the narrative in the present tense.',heading='Shared heading',divider='=== Main Rules ===';
  doc.prompts[0].content=rule;
  doc.prompts[1].name=heading;
  doc.prompts.find(p=>p.identifier==='sep').name=divider;
  for(const [index,content] of [rule,heading,divider,'RULE_UNLISTED','continue'].entries()){
    const identifier='HIDDEN_ID_'+index;
    doc.prompts.push({identifier,content:'  '+content+'  ',name:'Do not send'});
    doc.prompt_order[0].order.push({identifier});
    doc.meta.noSendIdentifiers.push(identifier);
  }
  const input=project({focus:heading,instruction:rule});
  answers.push(chat({summary:divider,findings:[{...finding,title:heading,detail:'RULE_UNLISTED',evidence:rule}]}));
  const result=await model.runTask(diagnose,input);
  assert.equal(last().status,'validated');assert.equal(result.findings[0].evidenceStatus,'observed');
  assert.equal(calls.length,1);
  const sent=JSON.parse(calls[0].body.messages.at(-1).content);
  assert.deepEqual(sent.prompts.map(p=>[p.identifier,p.content]),[[0,rule]]);
  assert.equal(sent.catalog.find(p=>p.identifier==='00').name,heading);
  assert.equal(sent.catalog.find(p=>p.identifier==='sep').name,divider);
  assert.doesNotMatch(JSON.stringify(sent),/Do not send|RULE_UNLISTED|extensions|rawParams|notes/);
  checkPrivacy();
});

test('private-only text is rejected in dynamic inputs and raw replies before notes or findings are discarded',async t=>{
  const {project,model,answers,calls,last,checkPrivacy}=await fixture(t);
  for(const field of ['instruction','focus','trigger'])assert.throws(()=>project({[field]:'copy '+hidden}),blocked);
  assert.equal(calls.length,0);
  const input=project();
  for(const value of [{result:ok,note:hidden},{...ok,summary:hidden},
    {...ok,findings:[finding,{...finding,identifiers:['absent'],detail:hidden}]}]){
    answers.push(chat(value));
    await assert.rejects(model.runTask(diagnose,input),error=>{
      assert.equal(error.code,blocked.code);clean(error.message);return true;
    });
    assert.equal(last().output,'');assert.equal(last().result,undefined);assert.equal(last().recovery,undefined);
    checkPrivacy();
  }
  assert.equal(calls.length,3);
});

test('prescription and placement preflights accept only scoped public inputs and explicit samples',async t=>{
  const {ai,model,doc,calls,checkPrivacy}=await fixture(t,{contextWindow:0});
  const sample='在码头，他心头一紧。',hit={term:'心头一紧',count:1,category:'reaction'};
  const opts={scopeId:'0',symptoms:['cliche','pacing'],chatSamples:[sample],clicheHits:[hit],selectedIdentifiers:['00']};
  doc.prompt_order[0].order.push({identifier:0,enabled:false});
  doc.prompts[0].content='a'.repeat(4095)+'🌊END';
  const input=ai.projectPrescribe(doc,opts),block=sourceBlock();
  const other=ai.projectStitchAdvisor(doc,[block],{instruction:'Check order'});
  for(const [task,value,kind,stable,label] of [
    [prescribe,input,'prescribe',['scopeId','order','prompts','catalog'],'AI 症状处方'],
    [reconcile,other,advisor,['scopeId','order','catalog'],'AI 缝合顾问'],
  ]){
    clean(value);assert.equal(ai.format(task,value.mode),kind);
    assert.equal(ai.taskLabel(task,value.mode),label);
    assert.deepEqual(plain(ai.stableKeys(task,value.mode)),stable);
    assert.equal(ai.outputBudget(task,value),8192);assert.equal(ai.minimumText(task,value.mode),1024);
    const report=model.inspectRequestBudget(task,value);
    assert.ok(report.fits && report.uncertainWindow);assert.equal(report.outputCap,8192);
    assert.equal(report.windowTokens,16384);assert.equal(value.order.filter(r=>String(r.identifier)==='0').length,1);
    const scope=ai.describeScope(task,value,(key,vars)=>({key,vars}));
    assert.equal(scope.key,task===prescribe?'chatPreset.prescribeScope':'chatPreset.stitchAdvisorScope');
    assert.deepEqual(plain(scope.vars),task===prescribe?{scope:0,count:2,catalog:4,symptoms:2,samples:1}:{scope:0,count:1,catalog:6});
    assert.doesNotMatch(report.scope,/chatPreset\.|\{\w+\}/);
    const copy=structuredClone(value);
    for(const [name,body,options] of [[task,copy],['chat-preset:future',value],[task,value,{mode:'unknown'}]]){
      await assert.rejects(model.runTask(name,body,options),blocked);
    }
  }
  assert.equal(input.trigger,'normal');assert.deepEqual(plain(input.chatSamples),[sample]);
  assert.deepEqual(plain(input.clicheHits),[hit]);
  assert.deepEqual(plain(input.prompts.map(p=>p.identifier)),[0,'00']);
  assert.equal(input.prompts[1].focused,true);assert.ok(!input.prompts[0].focused);
  assert.equal(input.prompts[0].content.length,4095);assert.equal(input.prompts[0].truncated,true);
  assert.ok(input.catalog.some(p=>p.identifier==='conditional' && p.excerpt==='RULE_TRIGGER'));
  assert.ok(input.catalog.some(p=>p.marker && !p.excerpt));
  assert.equal(other.catalog[0].excerpt.length,160);assert.equal(other.candidates[0].candidateIndex,0);
  const prompt=ai.projectPrescribe(doc,{instruction:'Try',trigger:'continue'});
  assert.deepEqual(plain(prompt.chatSamples),[]);assert.ok(prompt.prompts.some(p=>p.identifier==='conditional'));
  for(const badOption of [{},null,{instruction:' '},{symptoms:['unknown']},{...opts,mode:'unknown'},
    {...opts,symptoms:['ooc','ooc']},{...opts,trigger:'other'},{...opts,api_key:'secret'},
    {...opts,instruction:'a'.repeat(2001)},{...opts,selectedIdentifiers:['HIDDEN_ID']},{...opts,selectedIdentifiers:[0,'0']},
    {...opts,chatSamples:[hidden]},{...opts,instruction:hidden},{...opts,chatSamples:[sample,...Array(4).fill(sample)]},
    {...opts,chatSamples:['a'.repeat(4001)]},{...opts,clicheHits:[{...hit,count:2}]},{...opts,clicheHits:[{...hit,term:hidden}]},
    {...opts,clicheHits:[{...hit,extra:true}]},{...opts,clicheHits:[hit,hit]}]){
    assert.throws(()=>ai.projectPrescribe(doc,badOption),blocked);
  }
  for(const blocks of [[],Array(25).fill(block),[{...block,noSend:true}],[{...block,api_key:'secret'}],
    [{...block,prompt:{...block.prompt,content:hidden}}]]){
    assert.throws(()=>ai.projectStitchAdvisor(doc,blocks),blocked);
  }
  assert.throws(()=>ai.projectStitchAdvisor(doc,[sourceBlock('chatHistory')]),{code:'chatPreset.marker'});
  for(const option of [{mode:advisor},{instruction:hidden},{extra:true}])assert.throws(()=>ai.projectStitchAdvisor(doc,[block],option),blocked);
  other.candidates[0].content='Changed';input.symptoms.length=0;
  await assert.rejects(model.runTask(reconcile,other),blocked);await assert.rejects(model.runTask(prescribe,input),blocked);
  assert.equal(calls.length,0);checkPrivacy();
});

test('prescriptions isolate edits and anchors, verify evidence, apply only chosen writes and never toggle',async t=>{
  const {app,ai,doc,answers,model,last,checkPrivacy}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompt_order[1].order.push({identifier:'0',vendor:2});
  doc.prompts.push({identifier:'#0',content:hidden});doc.meta.noSendIdentifiers.push('#0');
  const original=JSON.stringify(doc),input=ai.projectPrescribe(doc,{symptoms:['conflict'],chatSamples:['A public scene.'],
    selectedIdentifiers:['conditional']});
  const partial=[{...edit,target:'00',content:bad},{...edit,target:'#0',content:bad},{...add,anchorId:'unlisted',name:bad},
    {...edit,target:'#conditional',evidence:'invented',evidenceStatus:'observed'}];
  answers.push(chat({result:{...rx,prescriptions:partial}}));
  const result=await model.runTask(prescribe,input);
  assert.equal(last().status,'partial');assert.deepEqual(plain(result.omitted),[
    {index:0,reason:'locked'},{index:1,reason:'scope'},{index:2,reason:'scope'}]);
  assert.equal(result.prescriptions[0].target,'conditional');assert.equal(result.prescriptions[0].evidenceStatus,'unverified');
  const validate=prescriptions=>ai.validateResponse(prescribe,{...rx,prescriptions},input);
  const observed={evidenceStatus:'observed'};
  const proposal=validate([{...edit,...observed,evidence:'Watch the tide.'},{...add,...observed,evidence:'public scene'},
    {...toggle,evidence:'RULE_DISABLED',...observed},tune]);
  assert.deepEqual(plain(proposal.prescriptions.map(p=>p.evidenceStatus)),['observed','observed','unverified','unverified']);
  const apply=(indices,p=proposal,d=doc,id='0')=>ai.applyPrescribe(d,id,{proposal:p,indices});
  const {next,crossScopeImpacts}=apply([0,1,2,3]);
  assert.ok(app.TAChatPresets.valid(next));assert.equal(JSON.stringify(doc),original);
  assert.deepEqual(plain(next.prompts[0]),{...doc.prompts[0],content:'Listen.'});
  assert.deepEqual(plain(crossScopeImpacts),[{id:0,scopeIds:['00']}]);
  assert.equal(JSON.stringify(next.prompt_order[1]),JSON.stringify(doc.prompt_order[1]));
  const inserted=next.prompts.at(-1);
  assert.equal(inserted.content,add.content);assert.equal(next.prompt_order[0].order[1].identifier,inserted.identifier);
  assert.equal(apply([1]).next.prompts.at(-1).identifier,inserted.identifier);
  assert.deepEqual(plain(next.rawParams),{...doc.rawParams,temperature:0.65});
  assert.deepEqual(plain(apply([2,3]).next),{...plain(doc),rawParams:plain(next.rawParams)});
  assert.throws(()=>apply([2]),{code:'chatPreset.selectProposal'});
  assert.throws(()=>ai.applyPrescribe(doc,0,{proposal}),{code:'chatPreset.selectProposal'});
  assert.throws(()=>apply([0],validate([toggle])),{code:'chatPreset.selectProposal'});
  assert.throws(()=>apply([0],structuredClone(proposal)),invalid);
  assert.throws(()=>apply([0],proposal,doc,'00'),{code:'chatPreset.stale'});
  assert.throws(()=>apply([0],proposal,{...doc,name:'Other'}),{code:'chatPreset.stale'});
  const {anchorId,...depth}=add;
  const deeper=apply([0],validate([{...depth,placement:'at_depth',depth:'0',order:'1000',enabled:false,triggers:['continue']}])).next;
  assert.equal(deeper.prompts.at(-1).injection_depth,0);assert.equal(deeper.prompts.at(-1).injection_order,1000);
  assert.equal(deeper.prompt_order[0].order.at(-1).enabled,false);
  proposal.prescriptions[0].target='00';assert.throws(()=>apply([0]),invalid);
  doc.meta.notes='changed';assert.throws(()=>apply([0],result),{code:'chatPreset.stale'});
  checkPrivacy();
});

test('prescriptions can replace only complete sent bodies and keep clipped tails and catalog rules intact',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompts[0].content='x'.repeat(4096)+'Required ending.';
  doc.prompts[1].content='y'.repeat(512);
  doc.meta.lockedIdentifiers=[];
  doc.prompt_order[1].order.push({identifier:'unlisted'});
  const project=selectedIdentifiers=>ai.projectPrescribe(doc,{symptoms:['conflict'],selectedIdentifiers});
  const input=project([]);
  assert.equal(input.prompts[0].truncated,true);
  assert.equal(input.catalog.find(p=>p.identifier==='00').excerpt.length,160);
  const rejected=[0,'00','conditional','unlisted'].map(target=>({...edit,target,content:bad}));
  assert.throws(()=>ai.validateResponse(prescribe,{...rx,prescriptions:rejected},input),invalid);
  for(const item of rejected){
    answers.push(chat({...rx,prescriptions:[item,add]}));
    const proposal=await model.runTask(prescribe,input);
    assert.equal(last().status,'partial');
    assert.deepEqual(plain(proposal.omitted),[{index:0,reason:'scope'}]);
    assert.deepEqual(plain(proposal.prescriptions.map(p=>p.action)),['add']);
    const {next}=ai.applyPrescribe(doc,'0',{proposal,indices:[0]});
    assert.deepEqual(plain(next.prompts.slice(0,-1)),plain(doc.prompts));
    assert.deepEqual(plain(next.prompt_order[1]),plain(doc.prompt_order[1]));
  }
  const focus=project(['0','00','conditional']);
  const proposal=ai.validateResponse(prescribe,{...rx,prescriptions:[edit,{...edit,target:'00'},
    {...edit,target:'conditional'},{...toggle,target:'0',evidence:'xxx',evidenceStatus:'observed'}]},focus);
  assert.deepEqual(plain(proposal.omitted),[{index:0,reason:'scope'}]);
  assert.equal(proposal.prescriptions[2].evidenceStatus,'unverified');
  const {next}=ai.applyPrescribe(doc,0,{proposal,indices:[0,1,2]});
  assert.equal(next.prompts[0].content,doc.prompts[0].content);
  assert.deepEqual(plain(next.prompts.slice(1,3).map(p=>p.content)),[edit.content,edit.content]);
  assert.deepEqual(plain(next.prompt_order),plain(doc.prompt_order));
  doc.prompts[0].content='x'.repeat(4096);
  assert.equal(ai.validateResponse(prescribe,rx,project([])).prescriptions[0].target,0);
  checkPrivacy();
});

test('prescriptions reject overlapping sampling keys but combine independent parameters with separate notes',async t=>{
  const {ai,doc}=await fixture(t);
  delete doc.rawParams.api_key;
  const input=ai.projectPrescribe(doc,{instruction:'Adjust'});
  const second={...tune,samplingHint:{repetition_penalty:1.1,note:'Another note'}};
  const validate=other=>ai.validateResponse(prescribe,{...rx,prescriptions:[tune,other]},input);
  assert.throws(()=>validate(tune),invalid);
  assert.throws(()=>validate({...tune,samplingHint:{...second.samplingHint,temperature:1.4}}),invalid);
  const {next}=ai.applyPrescribe(doc,0,{proposal:validate(second),indices:[0,1]});
  assert.deepEqual(plain(next.rawParams),{...doc.rawParams,temperature:0.65,repetition_penalty:1.1});
});

test('prescription toggle suggestions reject repeated and opposing targets after ID normalization',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  const input=ai.projectPrescribe(doc,{instruction:'Check toggles'});
  const first={...toggle,target:0};
  for(const suggestedEnabled of [true,false]){
    const prescriptions=[first,{...toggle,target:'0',suggestedEnabled}];
    assert.throws(()=>ai.validateResponse(prescribe,{...rx,prescriptions},input),invalid);
  }
  answers.push(chat({...rx,prescriptions:[first,{...toggle,target:'#0',title:bad}]}));
  await assert.rejects(model.runTask(prescribe,input),invalid);
  assert.equal(last().output,'');
  assert.equal(ai.validateResponse(prescribe,{...rx,prescriptions:[first,toggle]},input).prescriptions.length,2);
  checkPrivacy();
});

test('prescription structure, counts, sampling, duplicate writes and control objects fail closed',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  // Keep target 0 writable so a rejected edit below exercises the schema,
  // independently of the rule that guards truncated evidence.
  doc.prompts.push({identifier:'long',content:'Crop here.'+'λ'.repeat(5000)});
  doc.prompt_order[0].order.push({identifier:'long'});
  const input=ai.projectPrescribe(doc,{instruction:'Help'});
  const validate=prescriptions=>ai.validateResponse(prescribe,{...rx,prescriptions},input);
  assert.equal(validate([{...edit,evidence:'Crop here.',evidenceStatus:'observed'}]).prescriptions[0].evidenceStatus,'unverified');
  for(const value of [[],Array(5).fill(toggle),[edit,{...edit,target:'0'}],[{...edit,target:'chatHistory'}],
    [{...edit,target:'sep'}],[{...toggle,target:'unlisted'}],[{...toggle,target:'chatHistory'}],
    [{...add,anchorId:'HIDDEN_ID'}],[{...edit,action:'run'},edit],[{...toggle,suggestedEnabled:'false'}],
    [{...add,placement:'at_depth'}],[{...add,marker:false}],[{...add,identifier:'x'}],[{...add,role:'tool'}],
    [{...add,triggers:['future']}],[{...edit,evidenceStatus:'confirmed'}],[{...edit,content:hidden}],
    ...[{model:'no'},{temperature:3},{note:'note'},{top_k:0.5},{openai_max_context:1},{token:'s'}].map(samplingHint=>[{...tune,samplingHint}])]){
    assert.throws(()=>validate(value),invalid);
  }
  for(const raw of [{...rx,summary:' '},{...rx,summary:'x'.repeat(2001)},{...rx,content:'no'},{note:hidden,result:rx}]){
    answers.push(chat(raw));await assert.rejects(model.runTask(prescribe,input),invalid);
    assert.equal(last().output,'');
  }
  answers.push(chat({...rx,prescriptions:[{...edit,error:bad}]}));
  await assert.rejects(model.runTask(prescribe,input),{code:'model-error'});checkPrivacy();
});

test('advisor binds immutable sources by index, isolates private anchors and delegates each accepted placement',async t=>{
  const {app,ai,ops,doc,answers,model,last,checkPrivacy}=await fixture(t);
  delete doc.rawParams.api_key;doc.prompt_order[1].order.push({identifier:'0'});
  doc.prompts.push({identifier:'#0',content:hidden});doc.meta.noSendIdentifiers.push('#0');
  const sources=[sourceBlock(0,'First'),{...sourceBlock('0','Second'),locked:true},sourceBlock('00'),sourceBlock('unlisted')];
  const input=ai.projectStitchAdvisor(doc,sources),original=JSON.stringify(doc);
  sources[1].prompt.content='Tampered';sources[1].locked=false;
  const conflict={candidateIndex:1,targetIdentifiers:['#conditional'],severity:'high',detail:'Repeated',suggestion:'Check priority'};
  const placements=[{...place,candidateIndex:2,conflictPolicy:'overwrite',rationale:bad},
    {...place,candidateIndex:3,anchorId:'#0',rationale:bad},{...place,candidateIndex:'1',anchorId:'#conditional'},
    {candidateIndex:0,anchor:'at_depth',depth:0,order:0,conflictPolicy:'overwrite'}];
  answers.push(chat({result:{...advice,placements,conflicts:[conflict,{...conflict,targetIdentifiers:['HIDDEN_ID'],detail:bad},
    {...conflict,candidateIndex:9,detail:bad}]}}));
  const proposal=await model.runTask(reconcile,input);
  assert.equal(last().status,'partial');
  assert.equal(proposal.placements[0].anchorId,'conditional');
  assert.deepEqual(plain(proposal.conflicts),[{...conflict,targetIdentifiers:['conditional']}]);
  assert.deepEqual(plain(proposal.omitted),[{section:'placements',index:0,reason:'locked'},
    {section:'placements',index:1,reason:'scope'},{section:'conflicts',index:1,reason:'scope'},{section:'conflicts',index:2,reason:'scope'}]);
  const apply=(indices,policyOverrides,p=proposal)=>ai.applyStitchAdvisor(doc,'0',{indices,policyOverrides,proposal:p});
  const plan=apply([0,1]);
  assert.equal(JSON.stringify(doc),original);assert.equal(plan.changes.length,2);
  assert.deepEqual(plain(plan.changes.map(c=>[c.source,c.id,c.after.content])),
    [['Second','0_2','Second original.'],['First',0,'First original.']]);
  assert.equal(plan.changes[0].after.vendor.keep,'EXTENSION_PAYLOAD');
  assert.ok(plan.next.meta.lockedIdentifiers.includes('0_2'));
  assert.deepEqual(plain(plan.crossScopeImpacts),[{id:0,name:'Zero',scopeIds:['00']}]);
  assert.deepEqual(plain(plan.next.prompt_order[0].order.map(r=>r.identifier)),['00','0_2','conditional','chatHistory','sep','HIDDEN_ID',0]);
  assert.equal(JSON.stringify(plan.next.prompt_order[1]),JSON.stringify(doc.prompt_order[1]));
  assert.ok(app.TAChatPresets.valid(plan.next));
  const renamed=apply([1],{1:'rename'});
  assert.deepEqual(plain(renamed.crossScopeImpacts),[]);assert.equal(renamed.changes[0].id,'0_2');
  assert.deepEqual(plain(renamed.next.prompts[0]),doc.prompts[0]);
  const sameAnchor=ai.validateResponse(reconcile,{placements:[0,1].map(candidateIndex=>({candidateIndex,anchor:'after',anchorId:0}))},input);
  const both=apply([1,0],{},sameAnchor);
  assert.deepEqual(plain(both.changes.map(c=>c.source)),['Second','First']);
  assert.deepEqual(plain(both.next.prompt_order[0].order.slice(1,3).map(r=>r.identifier)),['0_2','0_3']);
  assert.throws(()=>apply([]),{code:'chatPreset.selectProposal'});
  assert.throws(()=>apply([1,1]),invalid);assert.throws(()=>apply([0],{0:'force'}),invalid);
  assert.throws(()=>ai.applyStitchAdvisor(doc,0,{proposal}),{code:'chatPreset.selectProposal'});
  assert.throws(()=>apply([0],{},structuredClone(proposal)),invalid);
  assert.throws(()=>ai.applyStitchAdvisor(doc,'00',{proposal}),{code:'chatPreset.stale'});
  assert.throws(()=>apply([0,1],{0:'overwrite'}),{code:'chatPreset.collision'});
  const refused=ai.validateResponse(reconcile,{placements:[{...place,candidateIndex:2}]},input);
  assert.throws(()=>apply([0],{0:'overwrite'},refused),{code:'chatPreset.locked'});
  refused.placements[0].candidateIndex=0;assert.throws(()=>apply([0],{},refused),invalid);
  doc.rawParams.temp=1;assert.throws(()=>apply([0]),{code:'chatPreset.stale'});
  assert.throws(()=>ops.applyStitch(doc,ops.planStitch(plan.next,[sourceBlock()],{scopeId:0,anchor:'at_depth'})),{code:'chatPreset.stale'});
  checkPrivacy();
});

test('advisor cannot smuggle prompt writes, policies, controls or unbound positions',async t=>{
  const {ai,doc,model,answers,last,checkPrivacy}=await fixture(t);
  const input=ai.projectStitchAdvisor(doc,[sourceBlock(),sourceBlock('00')]);
  const deep={candidateIndex:1,anchor:'at_depth'};
  const validate=placements=>ai.validateResponse(reconcile,{placements},input);
  for(const rows of [[],[place,{...place,candidateIndex:'0'}],[{...place,candidateIndex:2}],
    [{...place,anchorId:'unlisted'}],[{...place,anchorId:'HIDDEN_ID'}],[{...place,conflictPolicy:'drop'}],
    [{...place,anchor:'inside'}],[{...deep,depth:17}],[{...deep,order:-1}],[{...deep,anchorId:0}],[{...deep,depth:1.1}],
    ...['content','prompt','prompts','rawParams','source','identifier','marker','extensions'].map(key=>[place,{...deep,[key]:bad}])]){
    assert.throws(()=>validate(rows),invalid);
  }
  for(const raw of [{...advice,mode},{...advice,summary:hidden},{...advice,prompts:[]},{...advice,conflicts:[{content:bad}]}]){
    answers.push(chat(raw));await assert.rejects(model.runTask(reconcile,input),invalid);assert.equal(last().output,'');
  }
  answers.push(chat({...advice,placements:[{...place,status:'needs_input',question:bad}]}));
  await assert.rejects(model.runTask(reconcile,input),{code:'needs-input'});
  checkPrivacy();
});

test('local add IDs cannot revive dangling references and multiple additions keep the reviewed order',async t=>{
  const {ai,app,doc}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompt_order[1].order.push({identifier:'dangling'});
  const input=ai.projectPrescribe(doc,{instruction:'Add rules'});
  const validate=prescriptions=>ai.validateResponse(prescribe,{...rx,prescriptions},input);
  const original=app.TAStore.uid;
  for(const id of ['0','HIDDEN_ID','dangling','chatHistory']){
    app.TAStore.uid=()=>id;assert.throws(()=>validate([add]),invalid);
  }
  app.TAStore.uid=()=>'same';assert.throws(()=>validate([add,add]),invalid);
  app.TAStore.uid=original;
  const proposal=validate([add,{...add,name:'Second'},{...add,placement:'before',name:'First'}]);
  const {next}=ai.applyPrescribe(doc,0,{proposal,indices:[0,1,2]});
  assert.deepEqual(plain(next.prompt_order[0].order.slice(0,4).map(row=>
    next.prompts.find(p=>p.identifier===row.identifier).name)),['First','Zero','Wait','Second']);
  assert.deepEqual(plain(next.prompt_order[1]),doc.prompt_order[1]);
});

test('advisor isolates marker or private overwrites and cannot elevate a safe placement through an override',async t=>{
  const {ai,doc}=await fixture(t);
  delete doc.rawParams.api_key;
  doc.prompts.push({identifier:'custom-slot',marker:true});
  const blocks=[sourceBlock('custom-slot'),sourceBlock('HIDDEN_ID'),sourceBlock('fresh')];
  const input=ai.projectStitchAdvisor(doc,blocks);
  const validate=policy=>ai.validateResponse(reconcile,{placements:blocks.map((_,candidateIndex)=>({
    ...place,candidateIndex,conflictPolicy:policy}))},input);
  const proposal=validate('overwrite');
  assert.deepEqual(plain(proposal.omitted),[{section:'placements',index:0,reason:'locked'},
    {section:'placements',index:1,reason:'scope'}]);
  const safe=validate('rename');
  const apply=(i,policy)=>ai.applyStitchAdvisor(doc,0,{proposal:safe,indices:[i],policyOverrides:{[i]:policy}});
  assert.throws(()=>apply(0,'overwrite'),{code:'chatPreset.marker'});
  assert.throws(()=>apply(1,'overwrite'),blocked);
  assert.equal(apply(1,'rename').next.prompts.find(p=>p.identifier==='HIDDEN_ID').content,hidden);
});

test('unknown tasks, modes, mutated projections, private pastes and task swaps fail before dispatch',async t=>{
  const {ai,model,ops,doc,project,calls,checkPrivacy}=await fixture(t);
  const input=project(),edit=ops.sanitizeForModel(doc,{selectedIdentifiers:[0]});
  const cases=['architect','prescribe','reconcile','future',''].map(k=>['chat-preset:'+k,input]);
  for(const mode of ['custom','organize_ui','stitch_advisor','slim','positive','sharpen','adapt_style','split','',null]){
    cases.push([revise,edit,{mode}],[diagnose,input,{mode}]);
    assert.throws(()=>project({mode}),blocked);
  }
  for(const field of ['instruction','focus','trigger'])assert.throws(()=>project({[field]:'copy '+hidden}),blocked);
  const changed=project();changed.prompts[0].content='tampered';
  const modeChanged=project();modeChanged.mode='custom';
  const catalog=project();catalog.catalog[0].api_key=hidden;
  cases.push([diagnose,structuredClone(input)],[diagnose,changed],[diagnose,catalog],[diagnose,modeChanged],
    [diagnose,edit],[explain,input],[revise,input],[explain,edit],[revise,ops.sanitizeForModel(doc)],
    [diagnose,input,{continuation:{output:hidden}}],[diagnose,input,{images:[hidden]}]);
  for(const [task,value,options] of cases){
    assert.throws(()=>model.inspectRequestBudget(task,value,options),blocked);
    await assert.rejects(model.runTask(task,value,options),blocked);
  }
  for(const value of [changed,structuredClone(input),edit,catalog])assert.throws(()=>ai.validateResponse(diagnose,ok,value),blocked);
  doc.meta.noSendIdentifiers.push(0);
  assert.throws(()=>ai.checkInput(diagnose,input),blocked);
  assert.throws(()=>ai.validateResponse(diagnose,ok,input),blocked);
  assert.equal(calls.length,0);assert.equal(model.history().length,0);checkPrivacy();
});

test('response validation rechecks the bound selection and privacy revision after dispatch',async t=>{
  const {model,doc,project,answers,calls,last,checkPrivacy}=await fixture(t);
  for(const change of [input=>{input.trigger='continue';},()=>{doc.meta.noSendIdentifiers.push(0);}]){
    const input=project();
    answers.push(res=>{
      change(input);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify(chat({...ok,summary:bad})));
    });
    await assert.rejects(model.runTask(diagnose,input),blocked);
    assert.equal(last().recovery,undefined);assert.equal(last().output,'');
    checkPrivacy();
  }
  assert.equal(calls.length,2);
});

test('unique JSON keys are checked before decoding, in every object including arrays and escaped names',async t=>{
  const {app,ops,doc,project,answers,model,last,checkPrivacy}=await fixture(t);
  const parse=app.TAJsonRecovery.parseUniqueObject;
  for(const s of ['{"id":1,"id":2}','{"id":0,"\\u0069d":1}','{"n":{"id":1,"id":2}}',
    '{"n":[{"x":{"id":"1","\\u0069d":2}}]}','{"a":1}{"b":2}','{"a":1} trailing','{"a":true,}','[]'])
    assert.throws(()=>parse(s));
  const safe={a:[{id:0},{id:1}],s:'"},"id":3,"id":4,'};
  assert.deepEqual(plain(parse(JSON.stringify(safe))),safe);
  for(const [task,input,raw] of [
    [diagnose,project(),'{"summary":"'+bad+'","\\u0073ummary":"ok","findings":[]}'],
    [diagnose,project(),'{"summary":"ok","findings":[{"title":1,"title":2}]}'],
    [explain,ops.sanitizeForModel(doc),'{"explanation":"a","explanation":"b"}'],
    [revise,ops.sanitizeForModel(doc,{selectedIdentifiers:[0]}),'{"changes":[{"identifier":0,"content":"x","content":"y"}]}']]){
    answers.push(chat(raw));
    await assert.rejects(model.runTask(task,input),{code:'invalid-output'});
    assert.equal(last().recovery,undefined);assert.equal(last().output,'');
  }
  checkPrivacy();
});

const fences=['```','~~~'];
const fenced=(marker,body)=>' \r\n'+marker+'json\r\n'+body+'\r\n'+marker+'\n ';
for(const protocol of ['chat','anthropic'])test(protocol+' accepts a single clean JSON fence on all preset tasks',async t=>{
  const {doc,project,ops,model,answers,calls,last,checkPrivacy}=await fixture(t,{protocol});
  for(const marker of fences)for(const [task,input,result] of [
    [diagnose,project(),ok],
    [explain,ops.sanitizeForModel(doc),{explanation:'Review'}],
    [revise,ops.sanitizeForModel(doc,{selectedIdentifiers:[0]}),{changes:[{identifier:0,content:'Revised'}]}],
  ]){
    const text=fenced(marker,JSON.stringify(result));
    answers.push(protocol==='chat'?chat(text):{stop_reason:'end_turn',content:[{type:'text',text}]});
    assert.deepEqual(plain(await model.runTask(task,input)),result);
    assert.equal(last().status,'validated');
  }
  assert.equal(calls.length,6);checkPrivacy();
});

test('bare JSON preserves literal fences in evidence and fenced JSON still requires one strict object with unique keys',async t=>{
  const {app,doc,project,model,answers,last,checkPrivacy}=await fixture(t);
  const evidence='Example '+fenced(fences[0],'{"x":1}')+'end';
  doc.prompts[0].content=evidence;
  const input=project(),report={...ok,findings:[{...finding,evidence}]};
  answers.push(chat(report));
  assert.deepEqual(plain(await model.runTask(diagnose,input)),report);
  const body=JSON.stringify(ok);
  for(const marker of fences){
    const good=fenced(marker,body);
    for(const raw of ['before '+good,good+' after',good+good,good.trimEnd().slice(0,-3),
      ...[body+body,'[]','{"summary":"ok","findings":[],}',
        '{"summary":"bad","summary":"ok","findings":[]}',
        '{"summary":"ok","findings":[{"id":0,"\\u0069d":1}]}'].map(value=>fenced(marker,value))]){
      assert.throws(()=>app.TAJsonRecovery.parseUniqueObject(raw));
      answers.push(chat(raw));
      await assert.rejects(model.runTask(diagnose,input),{code:'invalid-output'});
      assert.equal(last().output,'');assert.equal(last().recovery,undefined);
    }
  }
  checkPrivacy();
});

test('empty or missing evidence preserves a finding as unverified and emits no empty quote',async t=>{
  const {project,model,answers,last}=await fixture(t);
  const {evidence,...base}=finding,input=project();
  const only={...base,identifiers:['00'],evidence:null,evidenceStatus:'unverified'};
  answers.push(chat({...ok,findings:[only]}));
  const report=await model.runTask(diagnose,input);
  assert.deepEqual(plain(report.findings),[{...base,identifiers:['00'],evidenceStatus:'unverified'}]);
  assert.equal(last().status,'validated');
  for(const evidenceStatus of ['unverified','observed']){
    const row={...base,evidenceStatus};
    const findings=[row,{...row,evidence:null},{...row,evidence:''},{...row,evidence:' \t\n ',identifiers:['00']}];
    answers.push(chat({...ok,findings}));
    const result=await model.runTask(diagnose,input);
    assert.equal(last().status,'validated');assert.equal(result.omitted,undefined);
    assert.equal(result.findings.length,findings.length);
    for(const item of result.findings){
      assert.equal(Object.hasOwn(item,'evidence'),false);assert.equal(item.evidenceStatus,'unverified');
    }
  }
});

test('non-text or malformed evidence is isolated, and no invalid-only report can pass',async t=>{
  const {project,model,answers,last,checkPrivacy}=await fixture(t);
  const rows=[123,false,[],{},'\ud800','abc\udfff'].map(evidence=>({...finding,evidence,detail:bad}));
  const valid={...finding,evidence:'🌊',evidenceStatus:'unverified'},input=project();
  answers.push(chat({...ok,findings:[...rows,valid]}),chat({...ok,findings:rows}));
  const result=await model.runTask(diagnose,input);
  assert.equal(last().status,'partial');assert.deepEqual(plain(result.findings),[valid]);
  assert.deepEqual(plain(result.omitted),rows.map((_,index)=>({index,reason:'format'})));
  await assert.rejects(model.runTask(diagnose,input),invalid);
  assert.equal(last().output,'');assert.equal(last().recovery,undefined);checkPrivacy();
});

test('normalize a single result, preserve ID spelling, verify evidence and isolate bad rows without raw snapshots',async t=>{
  const {app,doc,project,model,answers,last,checkPrivacy}=await fixture(t);
  const input=project(),rows=[{...finding,identifiers:['#0']},{...finding,title:bad,identifiers:['HIDDEN_ID']},
    {...finding,detail:bad,identifiers:['missing']},{...finding,severity:bad},{...finding,identifiers:['00']},
    {...finding,evidence:'not in body'},{...finding,identifiers:[0],title:'007'}];
  answers.push(chat({note:bad,result:{summary:'Findings',findings:rows,explanation:bad}}));
  const report=await model.runTask(diagnose,input);
  assert.deepEqual(plain(last().ignored),['note','explanation']);
  assert.equal(last().status,'partial');
  assert.deepEqual(plain(report.omitted),[{index:1,reason:'scope'},{index:2,reason:'scope'},{index:3,reason:'format'}]);
  assert.deepEqual(plain(report.findings.map(item=>item.identifiers)),[['0'],['00'],['0'],[0]]);
  assert.deepEqual(plain(report.findings.map(item=>item.evidenceStatus)),['observed','unverified','unverified','observed']);
  assert.equal(report.findings.at(-1).title,'007');
  assert.equal(last().output,JSON.stringify(report));assert.equal(last().recovery,undefined);
  answers.push(chat(ok));assert.deepEqual(plain(await model.runTask(diagnose,input)),ok);
  assert.equal(last().status,'validated');checkPrivacy();
  doc.prompts.push({identifier:'#0',content:'Literal number sign'});
  assert.throws(()=>app.TAChatPresetAI.checkInput(diagnose,input),blocked);
  const literal=project(),raw={...ok,findings:[rows[0]]};
  assert.equal(app.NIJANCreationOutput.normalizeTask(diagnose,raw,literal).result.findings[0].identifiers[0],'#0');
  doc.prompts.push({identifier:'0',content:'Ambiguous'});
  assert.throws(()=>project(),blocked);
});

test('reject control, sensitive and ambiguous envelopes, all-invalid lists and wrong contracts with no recovery or leaks',async t=>{
  const {ops,doc,project,model,answers,last,calls,checkPrivacy}=await fixture(t);
  const input=project();
  const cases=[
    [{...ok,findings:[{...finding,identifiers:['HIDDEN_ID'],detail:bad}]},invalid],
    [{summary:' ',findings:[]},invalid],[{...ok,findings:{}},invalid],[{...ok,mode:'custom'},invalid],
    [{result:ok,data:ok},invalid],[{result:{result:ok}},invalid],[{result:ok,changes:[]},invalid],
    [{result:ok,api_key:bad},invalid],[{result:{...ok,headers:bad}},invalid],[{...ok,summary:hidden},blocked],
    [{result:ok,note:hidden},blocked],[{...ok,findings:[finding,{...finding,authorization:bad}]},invalid],
    [{result:ok,error:bad},{code:'model-error'}],[{result:{...ok,status:'needs_input',question:bad}},{code:'needs-input'}],
    [{...ok,unsure:true,question:bad},{code:'needs-input'}],[{...ok,findings:[finding,{error:bad}]},{code:'model-error'}],
    [{explanation:bad},invalid],
  ];
  for(const [value,expected] of cases){
    answers.push(chat(value));
    await assert.rejects(model.runTask(diagnose,input),error=>{
      clean(error.message);assert.equal(error.code,expected.code);return true;
    });
    assert.equal(last().recovery,undefined);assert.equal(last().output,'');checkPrivacy();
  }
  assert.equal(calls.length,cases.length);
  for(const [task,value] of [[explain,{explanation:'ok',note:bad}],[revise,{changes:[{identifier:0,content:'ok'}],note:bad}]]){
    answers.push(chat(value));
    await assert.rejects(model.runTask(task,ops.sanitizeForModel(doc,task===revise?{selectedIdentifiers:[0]}:{})),invalid);
  }
  checkPrivacy();
});

// Exercise actual adapters, normal completion, reasoning-only, truncation,
// explicit provider blocks and cancellation after the request has arrived.
function response(protocol,outcome,complete=JSON.stringify(ok)){
  const thought=outcome==='thinking',cut=outcome==='incomplete',block=outcome==='safety';
  const text=thought || outcome==='empty'?'':cut || block?bad:complete;
  const reasoning=thought?bad:'';
  if(protocol==='chat')return {usage:{extra:bad},choices:[{finish_reason:cut?'length':block?'content_filter':'stop',
    message:{content:text,reasoning_content:reasoning,...(block?{refusal:bad}:{})}}]};
  if(protocol==='responses')return {status:cut || block?'incomplete':'completed',output_text:text,
    incomplete_details:{reason:cut?'max_output_tokens':block?'content_filter':''},
    output:thought?[{type:'reasoning',summary:[{text:reasoning}]}]:[]};
  if(protocol==='anthropic')return {stop_reason:cut?'max_tokens':block?'refusal':'end_turn',
    content:[{type:'thinking',thinking:reasoning},{type:'text',text}]};
  if(protocol==='gemini')return {candidates:[{finishReason:cut?'MAX_TOKENS':block?'SAFETY':'STOP',
    content:{parts:[{thought:true,text:reasoning},{text}]}}]};
  return {finish_reason:cut?'MAX_TOKENS':block?'SAFETY':'COMPLETE',
    message:{content:[{type:'thinking',thinking:reasoning},{type:'text',text}]}};
}
const protocols=['chat','responses','anthropic','gemini','cohere'];
for(const scenario of [architect,reconcile,prescribe,advisor,...rewriteModes,'split'])for(const protocol of protocols)for(const effort of ['none',protocol==='cohere'?'auto':'high']){
  test(scenario+' / '+protocol+' / '+effort+' validates single-shot replies without leaking raw work',async t=>{
    const {ai,doc,model,calls,answers,budgets,last,checkPrivacy}=await fixture(t,{protocol,reasoningEffort:effort,contextWindow:0});
    const task=scenario===advisor?reconcile:[architect,reconcile,prescribe].includes(scenario)?scenario:revise,fresh=task===architect;
    const input=task===prescribe?ai.projectPrescribe(doc,{symptoms:['impersonation']}):
      scenario===advisor?ai.projectStitchAdvisor(doc,[sourceBlock()]):
      fresh?ai.projectArchitect(brief):task===reconcile?ai.projectOrganizeUI(doc,{instruction:'Group voice'}):
      ai.projectRevise(doc,{...revision(scenario),...(scenario==='adapt_style'?{styleTarget:'Minimal'}:{})});
    const budget=model.inspectRequestBudget(task,input),cap=fresh || scenario===advisor || task===prescribe?8192:task===reconcile?6144:4096;
    assert.ok(budget.fits && budget.uncertainWindow);assert.equal(budget.windowTokens,cap+8192);
    assert.equal(budget.outputCap,cap);assert.equal(budget.outputTokens+budget.thinkingTokens,cap);
    const json=JSON.stringify(task===prescribe?rx:scenario===advisor?advice:fresh?plan:task===reconcile?arrangement:scenario==='split'?splitPlan:
      {summary:'Rewrite',mode:scenario,changes:[editLine]});
    for(const [outcome,code] of [['ok'],['fenced'],['duplicate','invalid-output'],['incomplete','incomplete-output'],
      ['safety','safety-blocked'],['thinking','empty-output'],['cancel','cancelled']]){
      const before=calls.length,controller=new AbortController();
      const text=outcome==='fenced'?fenced('~~~',json):outcome==='duplicate'?'{"\\u0073ummary":"'+bad+'",'+json.slice(1):json;
      answers.push(outcome==='cancel'?res=>{controller.abort();res.end();}:response(protocol,outcome,text));
      const request=model.runTask(task,input,{signal:controller.signal});
      if(!code){
        const result=await request;
        if(fresh)assert.equal(result.blocks[0].content,rule.content);
        else if(scenario===reconcile)assert.deepEqual(plain(result.groups),arrangement.groups);
        else assert.deepEqual(plain(result),JSON.parse(json));
        assert.equal(last().status,'validated');
      }else{
        await assert.rejects(request,error=>{
          clean(error.message);assert.equal(error.code,code);
          if(outcome==='thinking')assert.equal(error.emptyReason,'reasoning');
          return true;
        });
        assert.equal(last().output,'');assert.equal(last().reasoning,'');assert.equal(last().recovery,undefined);
        assert.equal(last().status,outcome==='cancel'?'cancelled':'error');
      }
      assert.equal(calls.length,before+1);
      assert.equal(budgets.at(-1).payload,budgets[0].payload);
      assert.equal(budgets[0].payload,JSON.stringify(calls.at(-1).body));
      checkPrivacy();
    }
    const {body}=calls[0];
    if(task===revise || task===prescribe || scenario===advisor){
      const parts=protocol==='gemini'?body.contents[0].parts.map(p=>p.text):
        (body.messages ?? body.input).at(-1).content.split(',\n\n');
      assert.equal(parts.length,2);
      const prefix=JSON.parse(parts[0]+(protocol==='gemini'?'':'}'));
      const tail=JSON.parse((protocol==='gemini'?'':'{')+parts[1]);
      const {scopeId,order,catalog,...dynamic}=input;
      const stable={scopeId,order,catalog};
      if(task===prescribe){stable.prompts=dynamic.prompts;delete dynamic.prompts;}
      assert.deepEqual(prefix,plain(stable));
      assert.deepEqual(tail,plain(dynamic));
    }
    if(protocol==='anthropic'){
      assert.equal(last().cacheMetadata.scene,'edit');assert.equal(last().cacheMetadata.breakpoints,0);
      if(effort==='high')assert.ok(body.thinking.budget_tokens>=1024);
    }else if(protocol==='gemini'){
      assert.equal(body.generationConfig.responseMimeType,'application/json');
      assert.equal(body.contents[0].parts.length,fresh?1:2);
    }else if(protocol==='responses')assert.deepEqual(body.text.format,{type:'json_object'});
    else assert.deepEqual(body.response_format,{type:'json_object'});
  });
}

test('Claude caches the same revision catalog across changes of selection and mode, never the target tail',async t=>{
  const {ai,model,doc,answers,calls,last,checkPrivacy}=await fixture(t,{protocol:'anthropic',reasoningEffort:'high'});
  doc.prompts[0].content='a'.repeat(5000)+'UNCACHED_TAIL';
  for(let i=0;i<8;i++)doc.prompts.push({identifier:'book'+i,content:'海'.repeat(180)});
  for(const opts of [revision('slim'),{mode:'adapt_style',styleTarget:'Noir',selectedIdentifiers:['conditional']} ]){
    const id=opts.selectedIdentifiers[0],input=ai.projectRevise(doc,opts);
    answers.push(response('anthropic','ok',JSON.stringify({changes:[{identifier:id,content:'Tide'}]})));
    await model.runTask(revise,input);
    const {body}=calls.at(-1),[prefix,tail]=body.messages[0].content;
    assert.equal(prefix.cache_control.type,'ephemeral');assert.equal(tail.cache_control,undefined);
    assert.ok(body.thinking.budget_tokens>=1024 && last().cacheMetadata.estimatedPrefixTokens>=1024);
    assert.doesNotMatch(prefix.text,/UNCACHED_TAIL|Noir|Clarify the rule/);
    assert.deepEqual(JSON.parse(tail.text).targets,plain(input.targets));
  }
  assert.equal(calls[0].body.messages[0].content[0].text,calls[1].body.messages[0].content[0].text);
  assert.match(calls[0].body.messages[0].content[1].text,/UNCACHED_TAIL/);
  model.save({maxOutputTokens:3072});
  answers.push(response('anthropic','ok',JSON.stringify(splitPlan)));
  await model.runTask(revise,ai.projectRevise(doc,revision('split')));
  assert.equal(calls[2].body.thinking,undefined);assert.equal(calls[2].body.max_tokens,3072);checkPrivacy();
});

test('only stable catalog material can trigger a cache write, and low ceilings disable Claude thinking',async t=>{
  const {ai,model,doc,answers,calls,last}=await fixture(t,{protocol:'anthropic',reasoningEffort:'high',maxOutputTokens:3072});
  for(let i=0;i<12;i++){
    doc.prompts.push({identifier:'p'+i,content:'夜'.repeat(300)});
    doc.prompt_order[0].order.push({identifier:'p'+i});
  }
  answers.push(response('anthropic','ok',JSON.stringify(plan)),response('anthropic','ok',JSON.stringify(arrangement)));
  await model.runTask(architect,ai.projectArchitect({...brief,rules:'夜'.repeat(1600)}));
  assert.equal(last().cacheMetadata.breakpoints,0);
  await model.runTask(reconcile,ai.projectOrganizeUI(doc,{instruction:'New request'}));
  const [prefix,dynamic]=calls[1].body.messages[0].content;
  assert.equal(prefix.cache_control.type,'ephemeral');assert.ok(last().cacheMetadata.estimatedPrefixTokens>=1024);
  assert.equal(JSON.parse(prefix.text).catalog[0].identifier,0);
  assert.deepEqual(JSON.parse(dynamic.text),{mode,instruction:'New request'});assert.equal(dynamic.cache_control,undefined);
  for(const {body} of calls){assert.equal(body.thinking,undefined);assert.equal(body.temperature,.7);}
});

test('new tasks pause before thin responses or unsafe cap removal',async t=>{
  for(const task of [architect,reconcile,revise]){
    const {model,doc,ai,calls,answers}=await fixture(t,{maxOutputTokens:2048,reasoningEffort:'high'});
    const input=task===architect?ai.projectArchitect(brief):task===reconcile?ai.projectOrganizeUI(doc):ai.projectRevise(doc,revision());
    assert.equal(model.inspectRequestBudget(task,input).fits,false);
    await assert.rejects(model.runTask(task,input),{code:'budget-exceeded'});
    assert.equal(calls.length,0);
    model.save({maxOutputTokens:8192,reasoningEffort:'none',contextWindow:0});
    answers.push(rejectOption('max_tokens'));
    await assert.rejects(model.runTask(task,input),{code:'budget-uncertain'});
    assert.equal(calls.length,1);
  }
});

for(const protocol of protocols)for(const effort of ['none',protocol==='cohere'?'auto':'high']){
  test(protocol+' / '+effort+' uses the final wire budget and never repeats a paid outcome',async t=>{
    const {model,answers,project,last,calls,checkPrivacy,budgets}=await fixture(t,{protocol,reasoningEffort:effort});
    const input=project({focus:'Check flow',instruction:'order',clicheSummary:{matches:2}});
    const budget=model.inspectRequestBudget(diagnose,input);
    assert.equal(budget.fits,true);assert.equal(budget.outputCap,6144);
    assert.equal(budget.totalTokens,budget.inputTokens+budget.reservedTokens+budget.safetyTokens);
    assert.equal(budget.reservedTokens,budget.thinkingTokens+budget.outputTokens);
    assert.equal(budget.safetyTokens,Math.max(128,Math.ceil(budget.inputTokens*.05)));
    for(const [outcome,code] of [['ok'],['incomplete','incomplete-output'],['safety','safety-blocked'],
      ['thinking','empty-output'],['empty','empty-output'],['cancel','cancelled']]){
      const before=calls.length,controller=new AbortController();
      answers.push(outcome==='cancel'?res=>{controller.abort();res.end();}:response(protocol,outcome));
      const request=model.runTask(diagnose,input,{signal:controller.signal});
      if(!code){
        assert.deepEqual(plain(await request),ok);assert.equal(last().status,'validated');
      }else{
        await assert.rejects(request,error=>{
          clean(error.message);assert.equal(error.code,code,outcome);
          if(outcome==='thinking')assert.equal(error.emptyReason,'reasoning');
          if(outcome==='empty')assert.equal(error.emptyReason,'empty');
          return true;
        });
        assert.equal(last().output,'');assert.equal(last().reasoning,'');
        assert.equal(last().status,outcome==='cancel'?'cancelled':'error');
        assert.equal(last().recovery,undefined);
      }
      assert.equal(calls.length,before+1,outcome);
      assert.equal(budgets.at(-1).payload,JSON.stringify(calls.at(-1).body));
      assert.equal(budgets[0].payload,budgets.at(-1).payload);
      checkPrivacy();
    }
    const {body}=calls[0];
    if(protocol==='chat' || protocol==='cohere'){
      assert.deepEqual(body.response_format,{type:'json_object'});
      if(protocol==='chat')assert.equal(body.reasoning_effort,effort);
      else assert.deepEqual(body.thinking,effort==='none'?{type:'disabled'}:undefined);
    }else if(protocol==='responses'){
      assert.deepEqual(body.text.format,{type:'json_object'});assert.equal(body.reasoning.effort,effort);
    }else if(protocol==='gemini'){
      assert.equal(body.generationConfig.responseMimeType,'application/json');
      const parts=body.contents[0].parts.map(p=>JSON.parse(p.text));
      assert.equal(parts.length,2);assert.equal(parts[0].prompts[0].identifier,0);
      assert.deepEqual(parts[1],{trigger:'normal',focus:'Check flow',instruction:'order',clicheSummary:{matches:2}});
    }else{
      assert.equal(last().cacheMetadata.scene,'edit');
      assert.equal(last().cacheMetadata.breakpoints,0);
      assert.equal(typeof body.messages[0].content,'string');
      if(effort==='high')assert.equal(body.thinking.budget_tokens,1536);
      else assert.equal(body.thinking,undefined);
    }
  });
}

test('Claude cache threshold excludes even a long dynamic tail at 1023 stable tokens',async t=>{
  const {app,providers,model}=await fixture(t,{protocol:'anthropic'});
  const turns=[{role:'system',content:'Review'},{role:'user',content:'Visible'}];
  for(const expected of [1023,1024]){
    const record={task:'edit',reasoningEffort:'none'};
    const prefix={staticPart:'a'.repeat(Math.floor(expected/.28)),dynamicPart:'文'.repeat(4096)};
    assert.equal(app.TAContext.estimate(prefix.staticPart,'claude').tokens,expected);
    const body=providers.transportBody('anthropic',turns,model.load(),record,false,6144,true,prefix);
    assert.equal(record.cacheMetadata.breakpoints,expected===1024?2:0);
    if(expected===1024){
      assert.equal(body.system[0].cache_control.type,'ephemeral');
      assert.equal(body.messages[0].content[0].cache_control.type,'ephemeral');
      assert.equal(body.messages[0].content[1].cache_control,undefined);
    }
    assert.equal(JSON.stringify(body).includes('cache_control'),expected===1024);
  }
});

test('Claude only caches a stable prefix of at least 1024 tokens and never emits a subminimum thinking budget',async t=>{
  for(const [maxOutputTokens,prefixCache] of [[3072,true],[4096,true],[6144,false]]){
    const {model,answers,project,last,calls,providers,doc}=await fixture(t,{protocol:'anthropic',reasoningEffort:'high',maxOutputTokens,prefixCache});
    doc.prompts[0].content='海'.repeat(1900);
    for(const instruction of ['A','B']){
      answers.push(response('anthropic','ok'));
      await model.runTask(diagnose,project({instruction}));
      const body=calls.at(-1).body,blocks=body.messages[0].content;
      assert.equal(body.max_tokens,maxOutputTokens);
      if(maxOutputTokens<4096){
        assert.equal(body.thinking,undefined);assert.equal(body.temperature,.7);
        assert.equal(last().transportNote,providers.thinkingFallback);
      }else assert.ok(body.thinking.budget_tokens>=1024);
      assert.ok(last().cacheMetadata.estimatedPrefixTokens>=1024);
      if(prefixCache){
        assert.deepEqual(blocks[0].cache_control,{type:'ephemeral'});
        assert.equal(blocks[0].text,calls[0].body.messages[0].content[0].text);
        assert.deepEqual(Object.keys(JSON.parse(blocks[0].text)),['catalog','order','prompts','scopeId']);
        assert.equal(JSON.parse(blocks[1].text).instruction,instruction);assert.equal(blocks[1].cache_control,undefined);
      }else assert.doesNotMatch(JSON.stringify(body),/cache_control/);
    }
    for(const cap of [1024,1025,4095,4096]){
      const body={thinking:{budget_tokens:2048}},record={};
      providers.limitClaudeThinking(body,cap,{temperature:2},record);
      if(cap===4096)assert.equal(body.thinking.budget_tokens,1024);
      else{
        assert.equal(body.thinking,undefined);assert.equal(body.temperature,1);
        assert.equal(record.transportNote,providers.thinkingFallback);
      }
    }
  }
});

test('preflight checks actual windows, character limit, unknown window, missing caps and reasoning headroom',async t=>{
  const {model,ops,doc,project,providers,calls}=await fixture(t,{contextWindow:0});
  for(const [task,input,cap] of [[diagnose,project(),6144],[explain,ops.sanitizeForModel(doc),4096],
    [revise,ops.sanitizeForModel(doc,{selectedIdentifiers:[0]}),16384]]){
    const budget=model.inspectRequestBudget(task,input);
    assert.equal(budget.windowTokens,8192+cap);
    assert.equal(budget.status,'uncertain');assert.equal(budget.fits,true);
    const check=(body,capabilities,measuredInputTokens=1000)=>providers.checkRequestBudget({task,protocol:'chat',
      body,capabilities,measuredInputTokens,reasoningEffort:'none',previousOutputCap:cap});
    assert.equal(check({max_tokens:30000},{}).windowTokens,32768);
    assert.equal(check({},{}).fits,false);
    assert.equal(check({},{context:128000}).fits,true);
    assert.equal(check({max_tokens:cap},{context:cap+1127}).fits,false);
    assert.equal(check({max_tokens:cap},{context:cap+1128}).fits,true);
    assert.equal(check({max_tokens:cap},{manual:cap+1100,context:128000}).fits,false);
    assert.equal(check({max_tokens:cap},{manual:128000,context:cap+1100}).fits,false);
  }
  const large=project({instruction:'文'.repeat(6000)});
  assert.equal(model.inspectRequestBudget(diagnose,large).fits,false);
  await assert.rejects(model.runTask(diagnose,large),{code:'budget-uncertain'});
  model.save({contextWindow:1000000});
  const tooLong=project({instruction:' '.repeat(360000)});
  assert.equal(model.inspectRequestBudget(diagnose,tooLong).fits,false);
  await assert.rejects(model.runTask(diagnose,tooLong));
  model.save({maxOutputTokens:2048,reasoningEffort:'high'});
  const squeezed=model.inspectRequestBudget(diagnose,project());
  assert.equal(squeezed.fits,false);assert.match(squeezed.reason,/降低推理强度/);
  await assert.rejects(model.runTask(diagnose,project()),{code:'budget-exceeded'});
  model.save({reasoningEffort:'none'});
  assert.equal(model.inspectRequestBudget(diagnose,project()).fits,true);
  assert.equal(calls.length,0);
});

test('unsupported Gemini and Cohere reasoning settings never reach the server',async t=>{
  for(const [protocol,reasoningEffort] of [['gemini','max'],['cohere','low'],['cohere','high']]){
    const {model,project,calls}=await fixture(t,{protocol,reasoningEffort});
    assert.throws(()=>model.inspectRequestBudget(diagnose,project()));
    await assert.rejects(model.runTask(diagnose,project()));
    assert.equal(calls.length,0);
  }
});

const rejectOption=field=>({statusCode:400,payload:{error:{message:'unsupported '+field}}});
test('endpoint fallback and optional field negotiation re-budget the final envelope on each attempt',async t=>{
  const {model,project,answers,calls,budgets,providers,checkPrivacy}=await fixture(t,{protocol:'auto'});
  answers.push({statusCode:405,payload:{}},rejectOption('response_format'),rejectOption('max_tokens'),chat(ok));
  assert.deepEqual(plain(await model.runTask(diagnose,project())),ok);
  assert.deepEqual(budgets.map(b=>b.protocol),['responses','chat','chat','chat']);
  assert.equal(calls.length,4);
  for(const [i,{payload,report}] of budgets.entries()){
    assert.equal(payload,JSON.stringify(calls[i].body));
    assert.equal(report.inputTokens,providers.estimatePayload(payload));
    assert.equal(report.reservedTokens,6144);
  }
  assert.ok(calls[1].body.response_format);assert.equal(calls[2].body.response_format,undefined);
  assert.equal(budgets.at(-1).report.outputCapOmitted,true);
  checkPrivacy();
});

test('an unknown window stops a stripped completion cap before the second POST',async t=>{
  const {model,project,answers,calls,budgets,last}=await fixture(t,{contextWindow:0});
  answers.push(rejectOption('max_tokens'));
  await assert.rejects(model.runTask(diagnose,project()),{code:'budget-uncertain'});
  assert.equal(calls.length,1);
  assert.equal(budgets.length,2);assert.equal(budgets[1].report.outputCapOmitted,true);
  assert.equal(last().recovery,undefined);
});

test('never publish provider errors, malformed response text or unvalidated SSE fragments',async t=>{
  const {model,project,answers,calls,checkPrivacy}=await fixture(t);
  answers.push({statusCode:400,payload:{error:{message:bad}}},{error:{message:bad}},res=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const content=JSON.stringify({...ok,findings:[finding,{...finding,identifiers:['missing'],detail:bad}]});
    for(const part of [content.slice(0,-2),content.slice(-2)])
      res.write('data: '+JSON.stringify({choices:[{delta:{content:part,reasoning_content:hidden}}]})+'\n\n');
    res.end('data: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  });
  for(let i=0;i<2;i++)await assert.rejects(model.runTask(diagnose,project()),error=>{clean(error.message);return true;});
  assert.equal((await model.runTask(diagnose,project())).omitted.length,1);
  assert.equal(calls.length,3);checkPrivacy();
});

const explainBlock='chat-preset:explain_block';
const explanation={summary:'Keep the scene grounded.',whatItControls:'The tide sets the time.',
  impactIfDisabled:'The scene may lose track of time.',tips:['Check the scene clock.']};

test('single-block explanation sends one public body and at most two adjacent headings in either direction',async t=>{
  const {ai,doc,calls}=await fixture(t);
  const project=identifier=>ai.projectExplainBlock(doc,{identifier,scopeId:'0'});
  for(const id of ['HIDDEN_ID','chatHistory','sep','missing','',null,undefined])assert.throws(()=>project(id),blocked);
  assert.throws(()=>ai.projectExplainBlock(doc,{identifier:0,includePrivate:true}),blocked);
  const zero=project('0');
  assert.equal(zero.scopeId,0);assert.equal(zero.target.identifier,0);
  assert.equal(zero.target.content,'Watch the tide.');
  assert.equal(zero.target.enabled,true);assert.equal(project('00').target.enabled,false);
  assert.equal(ai.projectExplainBlock(doc,{scopeId:'00',identifier:'00'}).target.enabled,true);
  assert.equal(project('unlisted').location.unlisted,true);
  assert.equal(project('unlisted').target.enabled,false);
  clean(zero);assert.doesNotMatch(JSON.stringify(zero),/RULE_|Do not send/);
  const rows=doc.prompt_order[0].order;
  for(let i=1;i<=6;i++){
    doc.prompts.push({identifier:'rule'+i,name:'Title '+i,content:'Other body '+i,injection_position:1,injection_depth:i});
    rows.push({identifier:'rule'+i});
  }
  rows.splice(-3,0,{identifier:'HIDDEN_ID'},{identifier:'unlisted'});
  const single=project('unlisted');
  clean(single);
  assert.equal(single.location.marker,'chatHistory');
  assert.deepEqual(plain(single.location.before.map(row=>row.name)),['Title 2','Title 3']);
  assert.deepEqual(plain(single.location.after.map(row=>row.depth)),[4,5]);
  assert.doesNotMatch(JSON.stringify(single),/Other body|RULE_MARKER|Watch the tide|Do not send|RULE_TRIGGER|RULE_DISABLED/);
  doc.prompts[0].content='a'.repeat(11999)+'🌊tail';
  const target=project(0).target;
  assert.equal(target.truncated,true);assert.equal(target.content,'a'.repeat(11999));
  assert.throws(()=>ai.checkInput(explainBlock,zero),blocked);
  assert.equal(calls.length,0);
});

test('explain_block uses the fast recipient, avoids self-reference and normalizes a response without a catalog',async t=>{
  const {app,model,ai,doc,answers,calls,last,checkPrivacy}=await fixture(t);
  const fast=model.duplicateProfile('default','Light');
  model.save({model:'quick',contextWindow:128000});
  model.selectProfile('default');model.setFastProfile(fast);
  doc.id=0;
  const binding={enabled:true,presetId:'0',scopeId:'0',blockMode:'all_enabled',blockIds:[],includePresetTasks:true};
  app.TAUI={state:{lib:{chatPresets:[doc],settings:{authoringBasePreset:{version:1,default:binding,byProfile:{}}}}}};
  const input=ai.projectExplainBlock(doc,{identifier:'0'});
  assert.equal(ai.taskLabel(explainBlock),'AI 单块白话解读');
  assert.equal(ai.format(explainBlock),'explain_block');assert.equal(ai.minimumText(explainBlock),256);
  assert.deepEqual(plain(ai.stableKeys(explainBlock)),['scopeId','target']);
  const budget=model.inspectRequestBudget(explainBlock,input);
  assert.equal(budget.model,'quick');assert.equal(budget.outputCap,4096);
  assert.match(budget.scope,/Scope 0.*One block/);assert.match(budget.scope,/已跳过底层创作预设|skipped/i);
  assert.equal(model.inspectRequestBudget(explainBlock,input,{useFastProfile:false}).model,'fixture');
  assert.throws(()=>model.inspectRequestBudget(explainBlock,plain(input)),blocked);
  assert.throws(()=>model.inspectRequestBudget(explain,input),blocked);
  answers.push(chat({result:explanation,note:'Extra comment'}));
  assert.deepEqual(plain(await model.runTask(explainBlock,input)),explanation);
  assert.deepEqual(plain(last().ignored),['note']);
  assert.equal(calls.length,1);assert.equal(calls[0].body.model,'quick');
  const messages=calls[0].body.messages;
  assert.equal(messages.length,2);
  assert.deepEqual(JSON.parse(messages.at(-1).content),plain(input));
  assert.doesNotMatch(JSON.stringify(calls),/RULE_|Do not send/);
  // An independent document must still receive its explicitly enabled base.
  const other=app.TAChatPresets.createDefaultChatPreset('Independent');
  other.id='00';binding.presetId='00';binding.scopeId=100001;
  app.TAUI.state.lib.chatPresets.push(other);
  assert.doesNotMatch(model.inspectRequestBudget(explainBlock,input).scope,/已跳过底层创作预设|skipped/i);
  answers.push(chat(explanation));
  await model.runTask(explainBlock,input);
  assert.ok(calls[1].body.messages.some(row=>row.content===other.prompts[0].content));
  checkPrivacy();
});

test('single-block responses reject malformed fields, control characters and private copies including ignored envelopes',async t=>{
  const {ai,model,doc,answers,calls,checkPrivacy}=await fixture(t);
  const input=ai.projectExplainBlock(doc,{identifier:0});
  const validate=value=>ai.validateResponse(explainBlock,value,input);
  const {tips,...required}=explanation;
  assert.deepEqual(plain(validate(required)),required);
  for(const extra of [{summary:''},{summary:'x'.repeat(501)},{whatItControls:'x'.repeat(2001)},{impactIfDisabled:'x'.repeat(1601)},
    {tips:'single'},{tips:['']},{tips:Array(7).fill('tip')},{tips:['x'.repeat(401)]},{tips:[1]},{summary:'a\u0001b'},
    {summary:'\udfff'},{whatItControls:'a\u202eb'},{tips:['Bearer unsafe']},{result:{}},{api_key:'key'}])
    assert.throws(()=>validate({...explanation,...extra}),invalid);
  assert.throws(()=>validate({...explanation,summary:hidden}),blocked);
  answers.push(chat({note:hidden,result:explanation}));
  await assert.rejects(model.runTask(explainBlock,input),blocked);
  input.target.content='Changed';
  await assert.rejects(model.runTask(explainBlock,input),blocked);
  assert.equal(calls.length,1);checkPrivacy();
});

test('wizard fields use closed vocabularies while legacy briefs retain their exact wire shape',async t=>{
  const {ai}=await fixture(t);
  assert.deepEqual(plain(ai.projectArchitect(brief)),{brief:{detailLevel:'standard',...brief}});
  for(const ruleLanguage of ['en_strong','bilingual','zh_only']){
    const extra={ruleLanguage,targetModelFamily:'gemini',lengthFeel:'adaptive',freeNote:'  Short, please.  ',
      painPoints:['impersonation','ooc','impersonation','pacing_slow']};
    const projected=ai.projectArchitect({...brief,...extra});
    assert.deepEqual(plain(projected.brief),{...brief,detailLevel:'standard',...extra,
      painPoints:['impersonation','ooc','pacing_slow'],freeNote:'Short, please.'});
  }
  const points=['impersonation','cliche','ooc','omniscience','summary_ending','repetition','wall_of_text',
    'translationese','pacing_slow','format_drift'];
  for(const family of ['claude','gemini','deepseek','openai','local','general']){
    const value=ai.sanitizeArchitectBrief({...brief,targetModelFamily:family,painPoints:points,freeNote:'x'.repeat(2000)});
    assert.equal(value.targetModelFamily,family);assert.deepEqual(plain(value.painPoints),points);
  }
  for(const extra of [{ruleLanguage:'en'},{targetModelFamily:'custom'},{lengthFeel:'longer'},{painPoints:'ooc'},
    {painPoints:['unknown']},{painPoints:[...points,'ooc']},{freeNote:1},{freeNote:'x'.repeat(2001)},
    {freeNote:'Bearer unsafe'},{freeNote:'\ud800'},{workContext:{}}])
    assert.throws(()=>ai.projectArchitect({...brief,...extra}),{code:'chatPreset.badBrief'});
});

function workFixture(){
  const depth_prompt={prompt:'Use restrained dialogue.',depth:0,role:'user',future:'EXTENSION_PAYLOAD'};
  return {card:{id:0,name:'Mira',description:'Detective Mira knows the port of Eastbridge.',personality:'Restrained.',
    scenario:'Clues spread slowly.',first_mes:'“Welcome to Eastbridge.”',tags:['mystery','fast-paced'],
    system_prompt:'Do not impersonate the player.',post_history_instructions:'Keep the status bar.',
    dataUrl:'data:image/png;base64,DEVICE_ONLY',stMetadata:{extensions:{depth_prompt,vendor:'EXTENSION_PAYLOAD',api_key:'DEVICE_ONLY'}}},
    book:{name:'Eastbridge',entries:[
      {id:0,comment:'Station',keys:['bell'],content:'A bell in Eastbridge.',constant:true,extra:'EXTENSION_PAYLOAD'},
      {id:'00',comment:'Secret',keys:['night'],content:'OMITTED_ENTRY'},
      {id:'next',comment:'River',keys:['bank'],content:'Mira saw a clue.',enabled:false}]},
    persona:{name:'Ivo',title:'Ferryman',description:'Ivo prefers dialogue.',avatar:'DEVICE_ONLY'},
    bookEntryIds:['next','0']};
}

test('dedicated projection is a detached, ordered whitelist including native card directives and prefiltered book counts',async t=>{
  const {ai,app}=await fixture(t);
  const work=workFixture(),before=plain(work),ctx=ai.projectWorkContext(work);
  assert.deepEqual(work,before);assert.equal(ctx.mode,'dedicated');
  clean(ctx);assert.doesNotMatch(JSON.stringify(ctx),/data:image|OMITTED_ENTRY|stMetadata|api_key|avatar/);
  assert.deepEqual(plain(ctx.card),{name:'Mira',description:work.card.description,personality:'Restrained.',
    tags:['mystery','fast-paced'],scenario:work.card.scenario,first_mes:work.card.first_mes});
  assert.deepEqual(plain(ctx.cardDirectives),{system_prompt:work.card.system_prompt,
    post_history_instructions:work.card.post_history_instructions,depth_prompt:{prompt:'Use restrained dialogue.',depth:0,role:'user'}});
  assert.deepEqual(plain(ctx.persona),{name:'Ivo',title:'Ferryman',description:'Ivo prefers dialogue.'});
  assert.deepEqual(plain(ctx.book.entries),[
    {comment:'Station',keys:['bell'],content:'A bell in Eastbridge.',constant:true,enabled:true},
    {comment:'River',keys:['bank'],content:'Mira saw a clue.',constant:false,enabled:false}]);
  assert.deepEqual(plain(ctx.summary),{bookName:'Eastbridge',includedEntries:2,totalEntries:3,truncated:true});
  vm.runInContext(readFileSync(new URL('../js/pair-review.js',import.meta.url),'utf8'),app);
  const selected=app.TAReferenceScope.referenceBook(work.book,'',[],{mode:'selected',selectedIds:['00']});
  const filtered=ai.projectWorkContext({book:selected});
  assert.equal(filtered.summary.totalEntries,3);assert.equal(filtered.summary.includedEntries,1);
  assert.equal(filtered.book.entries[0].content,'OMITTED_ENTRY');
  work.card.depthPromptState='cleared';work.book.entries[0].keys.push('changed');
  assert.equal(ai.projectWorkContext(work).cardDirectives.depth_prompt,undefined);
  assert.deepEqual(plain(ctx.book.entries[0].keys),['bell']);
});

test('generic references transmit only closed genre cues and counts, never names, locations, text or credentials',async t=>{
  const {ai}=await fixture(t);
  const ctx=ai.projectWorkContext({...workFixture(),mode:'genre_generic'});
  clean(ctx);assert.doesNotMatch(JSON.stringify(ctx),/Mira|Eastbridge|Ivo|Station|River|Ferryman|OMITTED_ENTRY|cardDirectives|Welcome/);
  assert.equal(ctx.summary.bookName,'');assert.equal(ctx.summary.includedEntries,2);
  assert.ok(ctx.card.traits.includes('mystery') && ctx.card.traits.includes('fast') && ctx.card.traits.includes('player_agency'));
  assert.ok(ctx.persona.traits.includes('dialogue'));
  assert.deepEqual(Object.keys(ctx.book.entries[0]).sort(),['constant','enabled','traits']);
  for(const options of [{},{mode:'other',card:{}},{card:{},extra:true},{book:{entries:'wrong'}},{bookEntryIds:[0],card:{}},
    {card:{description:'data:image/png;base64,DEVICE_ONLY'}},{card:{system_prompt:'Bearer unsafe'}},
    {persona:{description:'-----BEGIN PRIVATE KEY-----'}},{book:{entries:[{content:'api_key="unsafe"'}]}}])
    assert.throws(()=>ai.projectWorkContext(options),blocked);
});

test('work excerpts stay inside 24000 serialized characters for escaped text, emoji and large books',async t=>{
  const {ai,app}=await fixture(t);
  for(const sample of ['🌊','"','\n','\\','古']){
    const long=sample.repeat(5400),work=workFixture();
    Object.assign(work.card,{system_prompt:long,scenario:long,description:long,personality:long,first_mes:long});
    work.book.entries=Array.from({length:500},(_,id)=>({id,comment:String(id),content:long}));
    delete work.bookEntryIds;
    for(const mode of ['dedicated','genre_generic']){
      const ctx=ai.projectWorkContext({...work,mode});
      const wire=JSON.stringify(ctx);
      assert.ok(wire.length<=24000);assert.ok(ctx.summary.truncated);
      assert.equal(ctx.summary.includedEntries,ctx.book.entries.length);
      assert.equal(ctx.summary.totalEntries,500);
      assert.equal(app.TAChatPresets.hasSensitiveData(ctx),false);
      assert.doesNotMatch(wire,/\\ud[89a-f][0-9a-f]{2}/i);
      assert.equal(JSON.stringify(ai.projectWorkContext({...work,mode})),wire);
    }
  }
});

test('all writing tasks use checked work receipts and report the actual mode, scope and stable keys',async t=>{
  const {model,ai,doc,calls,checkPrivacy}=await fixture(t);
  const projects=[
    [architect,(workContext,ruleLanguage)=>ai.projectArchitect({...brief,ruleLanguage},{workContext})],
    [revise,(workContext,ruleLanguage)=>ai.projectRevise(doc,{...revision(),workContext,ruleLanguage})],
    [prescribe,(workContext,ruleLanguage)=>ai.projectPrescribe(doc,{symptoms:['ooc'],workContext,ruleLanguage})],
  ];
  for(const mode of ['dedicated','genre_generic']){
    const ctx=ai.projectWorkContext({...workFixture(),mode});
    for(const [task,project] of projects){
      for(const language of ['en_strong','bilingual','zh_only']){
        const input=project(ctx,language);
        assert.equal(input.workContext,ctx);clean(input);
        assert.equal((input.brief ?? input).ruleLanguage,language);
        assert.deepEqual(plain(ai.stableKeys(task,input.mode,input)),[...ai.stableKeys(task,input.mode),'workContext']);
        const budget=model.inspectRequestBudget(task,input);
        assert.match(budget.scope,/2\/3 entries/);
        if(mode==='dedicated')assert.match(budget.scope,/Tailored to this work.*Mira.*Eastbridge.*Ivo/);
        else{
          assert.match(budget.scope,/Reusable within the genre/);
          assert.doesNotMatch(JSON.stringify([input,budget.scope]),/Mira|Eastbridge|Ivo/);
        }
      }
      assert.throws(()=>project(plain(ctx),'bilingual'),blocked);
      assert.throws(()=>project(ctx,'other'));
    }
    const prior=projects.map(([,project])=>project(ctx,'zh_only'));
    ctx.summary.includedEntries=99;
    for(const [i,[task,project]] of projects.entries()){
      assert.throws(()=>project(ctx,'zh_only'),blocked);
      assert.throws(()=>model.inspectRequestBudget(task,prior[i]),blocked);
    }
  }
  for(const [,project] of projects.slice(1)){
    const copy=ai.projectWorkContext({persona:{description:'A copy: '+hidden}});
    assert.throws(()=>project(copy,'zh_only'),blocked);
  }
  assert.equal(calls.length,0);checkPrivacy();
});

test('Claude architect caches only the selected reference prefix, leaving wizard choices dynamic',async t=>{
  const {ai,model,calls,answers,checkPrivacy}=await fixture(t,{protocol:'anthropic'});
  const work=workFixture();
  work.card.description='夜'.repeat(2200);
  const workContext=ai.projectWorkContext(work);
  const input=ai.projectArchitect({...brief,freeNote:'Write briefly.',ruleLanguage:'bilingual'},{workContext});
  answers.push(response('anthropic','ok',JSON.stringify(plan)));
  await model.runTask(architect,input);
  const [prefix,dynamic]=calls[0].body.messages[0].content;
  assert.equal(prefix.cache_control.type,'ephemeral');
  assert.deepEqual(JSON.parse(prefix.text),{workContext:plain(workContext)});
  assert.deepEqual(JSON.parse(dynamic.text),{brief:plain(input.brief)});
  assert.equal(dynamic.cache_control,undefined);
  assert.doesNotMatch(JSON.stringify(calls),/OMITTED_ENTRY|data:image/);
  checkPrivacy();
});

test('clipping a long private copy in a reference cannot bypass the edit and prescription checks',async t=>{
  const {ai,doc,calls}=await fixture(t);
  const privateBody=hidden.repeat(200);
  doc.prompts.find(p=>p.identifier==='HIDDEN_ID').content=privateBody;
  const workContext=ai.projectWorkContext({persona:{description:'Notes '+privateBody}});
  assert.ok(workContext.summary.truncated && !workContext.persona.description.includes(privateBody));
  assert.throws(()=>ai.projectRevise(doc,{...revision(),workContext}),blocked);
  assert.throws(()=>ai.projectPrescribe(doc,{symptoms:['ooc'],workContext}),blocked);
  doc.prompts[0].content='Bearer unsafe';
  assert.throws(()=>ai.projectExplainBlock(doc,{identifier:0}),blocked);
  assert.equal(calls.length,0);
});

test('story fields and length instructions survive work projection and the architect brief',async t=>{
  const {ai}=await fixture(t);
  const card={description:'Name: Elena\nSecret: She forged the seal.',scenario:'Password: open sesame'};
  const book={entries:[{content:'Token: silver coin'},{content:'max token: 800'}]};
  const workContext=ai.projectWorkContext({card,book});
  assert.equal(workContext.card.description,card.description);
  assert.equal(workContext.card.scenario,card.scenario);
  assert.deepEqual(plain(workContext.book.entries.map(row=>row.content)),book.entries.map(row=>row.content));
  const freeNote='Authorization: the council approved the trip. Suggested token: 500';
  const input=ai.projectArchitect({...brief,freeNote},{workContext});
  assert.equal(input.brief.freeNote,freeNote);
  assert.equal(input.workContext,workContext);
  for(const value of ['access_token=fixture','auth_token=fixture','client_secret=fixture','secret_key=fixture']){
    assert.throws(()=>ai.projectWorkContext({card:{description:value}}),blocked);
    assert.throws(()=>ai.projectArchitect({...brief,freeNote:value}),{code:'chatPreset.badBrief'});
  }
});

test('public block explanations accept narrative secrets, adjacent labels and token recommendations',async t=>{
  const {ai,doc,model,answers,calls,checkPrivacy}=await fixture(t);
  const project=()=>ai.projectExplainBlock(doc,{identifier:'0'});
  doc.prompts[1].name='Secret: Plot Lock';
  assert.equal(project().location.after[0].name,'Secret: Plot Lock');
  doc.prompts[0].content='Secret: never reveal the mystery early.';
  const input=project();
  assert.equal(input.target.content,doc.prompts[0].content);
  const response={...explanation,tips:['建议 token: 500 以内']};
  assert.deepEqual(plain(ai.validateResponse(explainBlock,response,input)),response);
  answers.push(chat(response));
  assert.deepEqual(plain(await model.runTask(explainBlock,input)),response);
  assert.equal(calls.length,1);checkPrivacy();
  assert.throws(()=>ai.validateResponse(explainBlock,{...response,tips:['auth_token=fixture']},input),invalid);
  doc.prompts[1].name='private_key=fixture';
  assert.throws(project,blocked);
});

test('native depth prompt roles preserve system, user and assistant across numeric and text representations',async t=>{
  const {ai}=await fixture(t),{card}=workFixture();
  for(const [role,expected] of [[0,'system'],[1,'user'],[2,'assistant'],['system','system'],['user','user'],
    ['assistant','assistant'],[99,'system']]){
    card.stMetadata.extensions.depth_prompt.role=role;
    const directive=ai.projectWorkContext({card}).cardDirectives.depth_prompt;
    assert.deepEqual(plain(directive),{prompt:'Use restrained dialogue.',depth:0,role:expected});
    assert.equal(card.stMetadata.extensions.depth_prompt.role,role);
  }
});

test('document fingerprint is repeatable, opaque and sensitive to content, locks and local-only changes',async t=>{
  const {ai,doc}=await fixture(t);
  const id=ai.documentFingerprint(doc);
  assert.equal(id,ai.documentFingerprint(plain(doc)));
  clean(id);assert.doesNotMatch(id,/Watch|tide|Fixture/);
  const digests=new Set([id]);
  for(const change of [d=>d.prompts[0].content+=' ',d=>d.prompts[5].content+='!',
    d=>d.meta.lockedIdentifiers.push(0),d=>d.meta.noSendIdentifiers.push(0),
    d=>d.prompt_order[0].order.reverse(),d=>d.name+='文']){
    const copy=plain(doc);change(copy);digests.add(ai.documentFingerprint(copy));
  }
  assert.equal(digests.size,7);
});

test('stored architect proposals must pass structure and sampling validation before building',async t=>{
  const {ai,app}=await fixture(t);
  const proposal=ai.restoreArchitectProposal({...plan,samplingHint:{temperature:'0.65'}});
  const doc=ai.buildArchitectPreset(proposal,{applySamplingHint:true,includePrivateSlot:true});
  assert.ok(app.TAChatPresets.valid(doc));
  assert.equal(doc.rawParams.temperature,.65);
  assert.equal(doc.meta.noSendIdentifiers.length,1);
  for(const raw of [{...plan,blocks:[]},{...plan,samplingHint:{temperature:4}},
    {...plan,summary:'api_key=TEST_DO_NOT_STORE'},
    {...plan,blocks:[{...rule,api_key:bad}]},{...plan,blocks:[{...rule,content:'-----BEGIN PRIVATE KEY-----'}]}])
    assert.throws(()=>ai.restoreArchitectProposal(raw));
});

test('restoring a revision reissues a document-bound receipt and rechecks splits, locks and private text',async t=>{
  const {ai,doc}=await fixture(t);delete doc.rawParams.api_key;
  const params={...revision(),scopeId:'0'};
  const raw=plain(ai.validateResponse(revise,{changes:[editLine,{identifier:'00',content:'Locked.'}]},ai.projectRevise(doc,params)));
  assert.equal(raw.omitted.length,1);
  const restore=(input,raw,source=doc)=>ai.restoreTargetProposal('revise',source,input,raw);
  assert.throws(()=>ai.applyRevise(doc,0,{proposal:raw}));
  const proposal=restore(params,raw);
  assert.equal(ai.applyRevise(doc,0,{proposal}).next.prompts[0].content,editLine.content);
  const split={...revision('split'),scopeId:0};
  const parts=restore(split,plain(splitPlan));
  assert.deepEqual(plain(ai.applyReviseSplit(doc,'0',{proposal:parts}).next.prompts.slice(0,2).map(p=>p.content)),['Watch.','Wait.']);
  assert.throws(()=>restore(split,{...splitPlan,parts:[part('Open {{user'),part('}}')]}));
  assert.throws(()=>restore({...params,workContext:{}},raw));
  assert.throws(()=>restore(params,{...raw,omitted:[{api_key:bad}]}));
  assert.throws(()=>restore(params,{...raw,summary:hidden}));
  assert.throws(()=>restore(params,{...raw,omitted:[{reason:hidden}]}));
  assert.throws(()=>restore({...params,instruction:'api_key=TEST_DO_NOT_STORE'},raw));
  assert.throws(()=>restore(params,{...raw,changes:[{...editLine,content:'Bearer fixture-not-a-real-key'}]}));
  const changed=plain(doc);changed.meta.noSendIdentifiers.push(0);
  assert.throws(()=>restore(params,raw,changed));
  changed.meta.noSendIdentifiers.pop();changed.meta.lockedIdentifiers.push('0');
  assert.throws(()=>restore(params,raw,changed));
  assert.throws(()=>ai.applyRevise(changed,0,{proposal}),{code:'chatPreset.stale'});
});

test('serialized prescriptions and organizers recover validated writable selections without reviving omitted items',async t=>{
  const {ai,app,doc}=await fixture(t);delete doc.rawParams.api_key;
  const params={scopeId:0,symptoms:['cliche'],trigger:'normal',instruction:'',selectedIdentifiers:['0'],chatSamples:[],clicheHits:[]};
  const input=ai.projectPrescribe(doc,params);
  const raw=plain(ai.validateResponse(prescribe,{...rx,prescriptions:[edit,add,tune,toggle]},input));
  const proposal=ai.restoreTargetProposal('prescribe',doc,params,raw);
  const {next}=ai.applyPrescribe(doc,'0',{proposal,indices:[0,1,2,3]});
  assert.equal(next.prompts[0].content,edit.content);
  assert.ok(next.prompts.some(p=>p.content===add.content));
  assert.equal(next.rawParams.temperature,.65);
  assert.equal(next.prompts[1].enabled,false);
  const partial=plain(ai.validateResponse(prescribe,{...rx,prescriptions:[edit,{...edit,target:'00'}]},input));
  assert.equal(partial.omitted.length,1);
  assert.equal(ai.restoreTargetProposal('prescribe',doc,params,partial).prescriptions.length,1);
  assert.throws(()=>ai.restoreTargetProposal('prescribe',doc,{...params,chatSamples:[hidden]},raw));
  const options={scopeId:'0',instruction:'Group'};
  const config=plain(ai.validateResponse(reconcile,{...arrangement,toggleableIdentifiers:[0,'00']},ai.projectOrganizeUI(doc,options)));
  assert.equal(config.omitted.length,1);
  const restored=ai.restoreTargetProposal('organize',doc,options,config);
  const organized=ai.applyOrganizeUI(doc,0,{proposal:restored,groupIndices:[0],presetIndices:[0],toggleIndices:[0]});
  assert.deepEqual(plain(app.TAChatPresetUIMeta.read(organized,0).scope.toggleableIdentifiers),[0]);
  for(const forged of [{...config,summary:hidden},{...config,model:'forged'},{...config,groups:[{name:'Bad',members:[0,0]}]}])
    assert.throws(()=>ai.restoreTargetProposal('organize',doc,options,forged));
  assert.throws(()=>ai.restoreTargetProposal('diagnose',doc,options,config));
});

// Exercise the last line exactly as a provider reply. Use the original
// projection for normalization and validation so the write receipts are real.
function validatePresetReply(app,task,input,text){
  const parsed=app.TAJsonRecovery.parseUniqueObject(text);
  const {result,ignored}=app.NIJANCreationOutput.normalizeTask(task,parsed,input);
  assert.deepEqual(plain(ignored),[]);
  const proposal=app.NIJANAI.validate(task,result,input);
  assert.ok(!proposal.omitted,'the example must not depend on dropping invalid items');
  return proposal;
}

for(const ruleLanguage of ['en_strong','bilingual','zh_only']){
  test('all eight preset assistant examples survive parsing, normalization and validation · '+ruleLanguage,async t=>{
    const {app,ai,calls}=await fixture(t);
    const core=app.TAChatPresets,doc=core.createDefaultChatPreset('Harbor');
    doc.prompts=[
      {identifier:'main',role:'system',content:'使用第一人称。使用第一人称。'},
      {identifier:'view',role:'system',content:'Limit the view.'},
      {identifier:'chatHistory',marker:true},
    ];
    doc.prompt_order=[{character_id:0,order:doc.prompts.map(({identifier})=>({identifier,enabled:true}))}];
    doc.meta.activeScopeId=0;
    assert.ok(core.valid(doc));
    function example(task,input){
      const prompt=app.NIJANAI.prompt(task,input);
      // Read-only and organization projections carry no rule-language key.
      // Their examples should stay the same under every writing preference.
      if(task===diagnose || task===explainBlock || task===reconcile)
        assert.equal(app.NIJANAI.prompt(task,{...input,ruleLanguage}).split('\n').at(-1),prompt.split('\n').at(-1));
      assert.equal(prompt.match(/^\{/gm)?.length,1,task);
      return validatePresetReply(app,task,input,prompt.split('\n').at(-1));
    }
    const explanation=example(explainBlock,ai.projectExplainBlock(doc,{identifier:'main'}));
    assert.ok(explanation.whatItControls && explanation.impactIfDisabled);
    const design=example(architect,ai.projectArchitect({genre:'Mystery',ruleLanguage}));
    const built=ai.buildArchitectPreset(design,{applySamplingHint:true});
    assert.ok(core.valid(built));
    assert.equal(built.rawParams.temperature,.8);
    assert.equal(built.prompts.filter(p=>!p.marker).length,2);
    assert.ok(built.prompts.some(p=>p.injection_position===1 && p.injection_depth===1 && p.injection_order===100));

    const prescription=example(prescribe,ai.projectPrescribe(doc,{instruction:'Clarify the scene.',ruleLanguage}));
    assert.deepEqual(plain(prescription.prescriptions.map(p=>p.action)),['edit','add','sampling_hint']);
    const {next}=ai.applyPrescribe(doc,'0',{proposal:prescription,indices:[0,1,2]});
    assert.equal(next.prompts[0].content,prescription.prescriptions[0].content);
    assert.equal(next.prompts.at(-1).content,prescription.prescriptions[1].content);
    assert.equal(next.prompts.at(-1).injection_depth,1);
    assert.equal(next.rawParams.temperature,.75);
    assert.ok(!('note' in next.rawParams));

    for(const operation of [...rewriteModes,'split']){
      const proposal=example(revise,ai.projectRevise(doc,{...revision(operation,['main']),ruleLanguage}));
      const apply=operation==='split'?ai.applyReviseSplit:ai.applyRevise;
      assert.ok(core.valid(apply(doc,0,{proposal}).next),operation);
    }
    const grouping=example(reconcile,ai.projectOrganizeUI(doc));
    const organized=ai.applyOrganizeUI(doc,0,{proposal:grouping,groupIndices:[0],presetIndices:[0],toggleIndices:[0]});
    assert.deepEqual(plain(app.TAChatPresetUIMeta.read(organized,0).scope.toggleableIdentifiers),['view']);
    const stitch=example(reconcile,ai.projectStitchAdvisor(doc,[sourceBlock('pace')]));
    const stitched=ai.applyStitchAdvisor(doc,0,{proposal:stitch,indices:[0]});
    assert.deepEqual(plain(stitched.next.prompt_order[0].order.map(row=>row.identifier)),['main','view','pace','chatHistory']);
    const diagnosis=example(diagnose,ai.projectDiagnose(doc));
    assert.equal(diagnosis.findings[0].evidenceStatus,'observed');
    assert.ok(doc.prompts[0].content.includes(diagnosis.findings[0].evidence));
    assert.equal(calls.length,0);
  });
}

test('architect normalizes only unused null fields and rejects stray keys, malformed hints and array roots',async t=>{
  const {app,ai}=await fixture(t);
  const input=ai.projectArchitect(brief);
  const validate=raw=>validatePresetReply(app,architect,input,JSON.stringify(raw));
  for(const samplingHint of [null,{temperature:.8,note:null}]){
    const raw={...plan,samplingHint,blocks:[{...rule,depth:null,order:null},{...rule,placement:'at_depth'}]};
    const proposal=validate(raw);
    assert.deepEqual(plain(proposal),plain(ai.restoreArchitectProposal(raw)));
    assert.ok(!('depth' in proposal.blocks[0]) && !('order' in proposal.blocks[0]));
    assert.deepEqual([proposal.blocks[1].depth,proposal.blocks[1].order],[4,100]);
    if(samplingHint)assert.deepEqual(plain(proposal.samplingHint),{temperature:.8});
    else assert.ok(!('samplingHint' in proposal));
    assert.ok(app.TAChatPresets.valid(ai.buildArchitectPreset(proposal)));
  }
  for(const key of ['title','reason','rationale'])assert.throws(()=>validate({...plan,[key]:'Extra'}),invalid);
  assert.throws(()=>app.TAJsonRecovery.parseUniqueObject(JSON.stringify([plan])));
  for(const key of ['depth','order']){
    for(const value of [0,4,''])assert.throws(()=>validate({...plan,blocks:[{...rule,[key]:value}]}),invalid);
    assert.throws(()=>validate({...plan,blocks:[{...rule,placement:'at_depth',[key]:null}]}),invalid);
  }
  for(const samplingHint of [false,[],{top_k:null},{temperature:null},{other:null},
    ...['','   ','\ud800'].map(note=>({temperature:.8,note}))]){
    assert.throws(()=>validate({...plan,samplingHint}),invalid);
  }
});

test('prescriptions discard null evidence and unused positions, then restore and apply all four items',async t=>{
  const {app,ai,doc}=await fixture(t);delete doc.rawParams.api_key;
  const params={scopeId:'0',instruction:'Clarify the scene.'},input=ai.projectPrescribe(doc,params);
  const raw={...rx,prescriptions:[
    {...edit,evidence:null,evidenceStatus:'observed'},
    {...add,placement:'at_depth',anchorId:null,depth:1,order:0},
    {...add,anchorId:0,depth:null,order:null},
    {...tune,samplingHint:{temperature:.7,note:null}},
  ]};
  const proposal=validatePresetReply(app,prescribe,input,JSON.stringify(raw));
  const [change,deep,relative,sampling]=proposal.prescriptions;
  assert.ok(!('evidence' in change));assert.equal(change.evidenceStatus,'unverified');
  assert.ok(!('anchorId' in deep));assert.equal(deep.order,0);
  assert.ok(!('depth' in relative) && !('order' in relative));assert.equal(relative.anchorId,0);
  assert.deepEqual(plain(sampling.samplingHint),{temperature:.7});
  for(const restored of [ai.restoreTargetProposal('prescribe',doc,params,raw),
    ai.restoreTargetProposal('prescribe',doc,params,plain(proposal))]){
    assert.deepEqual(plain(restored),plain(proposal));
    const {next}=ai.applyPrescribe(doc,0,{proposal:restored,indices:[0,1,2,3]});
    assert.equal(next.prompts[0].content,edit.content);
    assert.equal(next.prompts.at(-2).injection_depth,1);
    assert.equal(next.prompts.at(-2).injection_order,0);
    assert.equal(next.prompt_order[0].order[1].identifier,next.prompts.at(-1).identifier);
    assert.equal(next.rawParams.temperature,.7);
  }
});

test('prescription requirements, numeric sampling and verbatim evidence stay strict',async t=>{
  const {app,ai,doc}=await fixture(t);
  const input=ai.projectPrescribe(doc,{instruction:'Help'});
  const validate=item=>validatePresetReply(app,prescribe,input,JSON.stringify({...rx,prescriptions:[item]}));
  const {title,...missingTitle}=tune,{reason,...missingReason}=tune;
  const {placement,anchorId,...body}=add;
  for(const item of [missingTitle,missingReason,{...tune,note:'Misplaced'},{...tune,samplingHint:{note:null}},
    {...tune,samplingHint:{temperature:.7,top_k:null}},{...body,at_depth:1},{...add,placement:'main'},
    {...edit,evidence:null,evidenceStatus:'guessed'},
    ...[false,42,{},[],'x'.repeat(4097),'\ud800'].map(evidence=>({...edit,evidence})),
    ...['','   ','\udfff'].map(note=>({...tune,samplingHint:{temperature:.7,note}}))]){
    assert.throws(()=>validate(item),invalid);
  }
  assert.throws(()=>app.TAJsonRecovery.parseUniqueObject(JSON.stringify([rx])));
  for(const evidence of ['Watch the tide…','Zero: Watch the tide.','Watch the sea.']){
    assert.equal(validate({...edit,evidence,evidenceStatus:'observed'}).prescriptions[0].evidenceStatus,'unverified');
  }
});

test('prescription and stitch locations accept null only on the inactive branch, including zero IDs',async t=>{
  const {app,ai,doc}=await fixture(t);delete doc.rawParams.api_key;
  const input=ai.projectPrescribe(doc,{instruction:'Add a rule.'});
  const target=ai.projectStitchAdvisor(doc,[sourceBlock('pace')]);
  const {anchorId,...body}=add;
  for(const validate of [
    (placement,fields)=>validatePresetReply(app,prescribe,input,
      JSON.stringify({...rx,prescriptions:[{...body,placement,...fields}]})).prescriptions[0],
    (anchor,fields)=>validatePresetReply(app,reconcile,target,
      JSON.stringify({...advice,placements:[{candidateIndex:0,anchor,...fields}]})).placements[0],
  ]){
    const deep=validate('at_depth',{anchorId:null});
    assert.ok(!('anchorId' in deep));assert.deepEqual([deep.depth,deep.order],[4,100]);
    for(const anchorId of [0,'0',''])assert.throws(()=>validate('at_depth',{anchorId}),invalid);
    for(const key of ['depth','order'])assert.throws(()=>validate('at_depth',{[key]:null}),invalid);
    for(const position of ['before','after']){
      for(const anchorId of [0,'0','00']){
        const relative=validate(position,{anchorId,depth:null,order:null});
        assert.equal(relative.anchorId,anchorId);assert.ok(!('depth' in relative) && !('order' in relative));
      }
      assert.throws(()=>validate(position,{anchorId:null}),invalid);
      for(const key of ['depth','order'])for(const value of [0,4,'']){
        assert.throws(()=>validate(position,{anchorId:0,[key]:value}),invalid);
      }
    }
  }
});

test('observed findings require all cited blocks in full and a continuous quote from just one',async t=>{
  const {doc,project,answers,model,checkPrivacy}=await fixture(t);
  doc.prompts.push({identifier:'bell',content:'Wait for the bell.'},{identifier:'long',content:'A'.repeat(4097)});
  doc.prompt_order[0].order.push({identifier:'bell'},{identifier:'long'});
  const input=project();
  assert.ok(input.catalog.some(row=>row.identifier==='00'));
  assert.ok(input.prompts.find(row=>row.identifier==='long').truncated);
  const rows=[
    {...finding,identifiers:[0,'bell'],evidence:'the bell'},
    {...finding,identifiers:[]},
    {...finding,identifiers:[0,'00']},
    {...finding,identifiers:['0','long']},
    {...finding,identifiers:[0,'bell'],evidence:'Watch the tide. Wait for the bell.'},
    {...finding,evidence:'Zero: Watch the tide.'},
    {...finding,evidence:'观察潮汐。'},
  ];
  answers.push(chat({...ok,findings:rows}));
  const result=await model.runTask(diagnose,input);
  assert.deepEqual(plain(result.findings.map(item=>item.evidenceStatus)),
    ['observed',...rows.slice(1).map(()=>'unverified')]);
  checkPrivacy();
});
