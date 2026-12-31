import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import vm from 'node:vm';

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
function response(protocol,outcome){
  const thought=outcome==='thinking',cut=outcome==='incomplete',block=outcome==='safety';
  const text=thought || outcome==='empty'?'':cut || block?bad:JSON.stringify(ok);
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
