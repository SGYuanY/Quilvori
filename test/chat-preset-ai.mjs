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
  const file='src/authoring/chat-preset-ai-panel.js';
  visit(ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest));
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
  assert.equal(ai.isPresetTask(reconcile,'stitch_advisor'),false);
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

test('registry, absent prompts, scope/trigger order, catalog privacy and Unicode-safe excerpts',async t=>{
  const {app,ai,ops,model,doc,project,calls}=await fixture(t);
  assert.deepEqual([explain,diagnose,revise].map(task=>ai.outputBudget(task,{})),[4096,6144,16384]);
  for(const task of [explain,diagnose,revise]){
    assert.ok(ai.isPresetTask(task));
    assert.equal(ai.isPresetTask(task,'custom'),false);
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
for(const task of [architect,reconcile])for(const protocol of protocols)for(const effort of ['none',protocol==='cohere'?'auto':'high']){
  test(task+' / '+protocol+' / '+effort+' validates single-shot replies without leaking raw work',async t=>{
    const {ai,doc,model,calls,answers,budgets,last,checkPrivacy}=await fixture(t,{protocol,reasoningEffort:effort,contextWindow:0});
    const fresh=task===architect,input=fresh?ai.projectArchitect(brief):ai.projectOrganizeUI(doc,{instruction:'Group voice'});
    const budget=model.inspectRequestBudget(task,input),cap=fresh?8192:6144;
    assert.ok(budget.fits && budget.uncertainWindow);assert.equal(budget.windowTokens,cap+8192);
    assert.equal(budget.outputCap,cap);assert.equal(budget.outputTokens+budget.thinkingTokens,cap);
    const json=JSON.stringify(fresh?plan:arrangement);
    for(const [outcome,code] of [['ok'],['fenced'],['duplicate','invalid-output'],['incomplete','incomplete-output'],
      ['safety','safety-blocked'],['thinking','empty-output'],['cancel','cancelled']]){
      const before=calls.length,controller=new AbortController();
      const text=outcome==='fenced'?fenced('~~~',json):outcome==='duplicate'?'{"\\u0073ummary":"'+bad+'",'+json.slice(1):json;
      answers.push(outcome==='cancel'?res=>{controller.abort();res.end();}:response(protocol,outcome,text));
      const request=model.runTask(task,input,{signal:controller.signal});
      if(!code){
        const result=await request;
        if(fresh)assert.equal(result.blocks[0].content,rule.content);
        else assert.deepEqual(plain(result.groups),arrangement.groups);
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

test('both new tasks pause before thin responses or unsafe cap removal',async t=>{
  for(const task of [architect,reconcile]){
    const {model,doc,ai,calls,answers}=await fixture(t,{maxOutputTokens:2048,reasoningEffort:'high'});
    const input=task===architect?ai.projectArchitect(brief):ai.projectOrganizeUI(doc);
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
