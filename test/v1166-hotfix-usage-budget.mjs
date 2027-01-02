import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const explain='chat-preset:explain_block';
const config={protocol:'chat',providerId:'custom',baseUrl:'https://example.invalid/v1',model:'writer',
  key:'fixture-only',reasoningEffort:'medium',maxOutputTokens:16384};
const scripts=['prompt-presets','chat-presets','formats','store','context-tools','ai-tasks','creation-output',
  'creation-records','model-providers','model','chat-preset-ui'].map(name=>
  new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
const plain=value=>JSON.parse(JSON.stringify(value));
const reply=(tokens,finish_reason='length',content='cut')=>({choices:[{message:{content},finish_reason}],
  usage:{completion_tokens:tokens}});
function fixture(initial=config){
  const storage=new Map([['nijan-model',JSON.stringify(initial)]]),answers=[],calls=[],translations={};
  const app=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,AbortController,
    Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,dispatchEvent(){},
    TAI18n:{prefs:{lang:'zh'},t:key=>key,add:(a,b)=>Object.assign(translations,a,b)},
    localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(_url,{body})=>{
      calls.push(JSON.parse(body));
      assert.ok(answers.length,'unexpected request');
      const answer=await answers.shift();
      return answer instanceof Response?answer:Response.json(answer);
    }});
  for(const script of scripts)script.runInContext(app);
  const {NIJANModel:model,TAChatPresetAI:ai,TAModelProviders:providers}=app;
  const doc=app.TAChatPresets.createDefaultChatPreset('Harbor');
  doc.prompts=[{identifier:0,name:'Tide',role:'user',content:'Watch the tide.'}];
  doc.prompt_order=[{character_id:0,order:[{identifier:0}]}];
  doc.meta.activeScopeId=0;
  const input=ai.projectExplainBlock(doc,{identifier:'0'});
  const inspect=options=>model.inspectRequestBudget(explain,input,options);
  const truncate=(answer,task=explain,options={})=>{
    answers.push(answer);
    return assert.rejects(model.runTask(task,task===explain?input:{brief:'Harbor'},options),{code:'incomplete-output'});
  };
  return {model,providers,translations,storage,answers,calls,inspect,truncate,input};
}

const geminiUsage={promptTokenCount:1841,candidatesTokenCount:78,thoughtsTokenCount:1970,totalTokenCount:3889};
test('Gemini MAX_TOKENS counts thoughts, preserves native usage and keeps the next block preview usable',async()=>{
  const {providers,model,inspect,calls,truncate}=fixture({...config,protocol:'gemini',model:'gemini-3.7-flash'});
  const response={usageMetadata:geminiUsage,candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'cut'}]}}]};
  const stats=providers.normalizeUsage(response);
  assert.deepEqual(plain(stats),{inputTokens:1841,outputTokens:2048});
  assert.deepEqual(providers.normalizeUsage(stats),stats);
  const before=inspect();
  assert.equal(before.outputCap,4096);
  assert.equal(before.windowTokens,12288);
  assert.equal(before.observedOutputCap,0);
  await truncate(response);
  assert.equal(calls[0].generationConfig.maxOutputTokens,4096);
  const record=model.history().at(-1);
  assert.equal(record.stopReason,'MAX_TOKENS');
  assert.deepEqual(record.usageStats,stats);
  assert.equal(record.usage,undefined,'preset history must publish only normalized counters');
  assert.equal(model.observedOutputLimit(),2048);
  assert.equal(inspect().reservedTokens,2048);
  assert.ok(inspect().fits);
  // Ordinary records retain the unmodified provider object, including both counters.
  await truncate(response,'create:character');
  assert.deepEqual(plain(model.history().at(-1).usage),geminiUsage);
});

test('count only missing reasoning, including thought-only Gemini, Chat proxies and Responses',()=>{
  const {providers:{normalizeUsage}}=fixture();
  for(const [usage,expected] of [
    [{promptTokenCount:1841,thoughtsTokenCount:2048,totalTokenCount:3889},2048],
    [{...geminiUsage,candidatesTokenCount:2048},2048],
    [{candidatesTokenCount:78,thoughtsTokenCount:1970},2048],
    [{completion_tokens:78,completion_tokens_details:{reasoning_tokens:1970}},2048],
    [{prompt_tokens:100,completion_tokens:800,reasoning_tokens:50,total_tokens:950},850],
    [{input_tokens:100,output_tokens:800,output_tokens_details:{reasoning_tokens:50},total_tokens:950},850],
    [{completion_tokens:78,thoughtsTokenCount:1970},2048],
    [{reasoning_tokens:1970},1970],
    [{prompt_tokens:100,completion_tokens:800,completion_tokens_details:{reasoning_tokens:50},total_tokens:900},800],
    [{input_tokens:100,output_tokens:800,output_tokens_details:{reasoning_tokens:50},total_tokens:900},800],
    [{prompt_tokens:100,completion_tokens:800,reasoning_tokens:600,prompt_cache_hit_tokens:32,total_tokens:900},800],
    [{completion_tokens:800,reasoning_tokens:600},800],
    [{outputTokens:78,reasoning_tokens:1970},78],
    [{completion_tokens:78,reasoning_tokens:-12},78],
  ]){
    const stats=normalizeUsage({usage});
    assert.equal(stats.outputTokens,expected,JSON.stringify(usage));
    assert.deepEqual(normalizeUsage(stats),stats);
  }
});

async function checkMeasured(profile,response,expected,task='create:character'){
  const {model,truncate}=fixture({...config,...profile});
  await truncate(response,task);
  assert.equal(model.history().at(-1).usageStats.outputTokens,expected);
  assert.deepEqual(plain(model.observedOutput()),{kind:'measured',tokens:expected,measured:expected,estimated:0});
  assert.equal(model.outputBudget(task).wireMaxOutput,expected);
}

for(const task of [explain,'create:character']){
  test('Gemini Chinese thought summaries preserve the measured 2048-token stop for '+task,async()=>{
    const parts=[{thought:true,text:'思'.repeat(1500)},{text:'正'.repeat(60)}];
    await checkMeasured({protocol:'gemini',model:'gemini-3.7-flash'},
      {usageMetadata:geminiUsage,candidates:[{finishReason:'MAX_TOKENS',content:{parts}}]},2048,task);
  });
}

test('Claude output_tokens includes Chinese thinking blocks even when their text estimate is much larger',async()=>{
  const content=[{type:'thinking',thinking:'思'.repeat(3000)},{type:'text',text:'正'.repeat(3000)}];
  for(const output_tokens of [6000,2500]){
    await checkMeasured({protocol:'anthropic'},{content,stop_reason:'max_tokens',usage:{input_tokens:2000,output_tokens}},output_tokens);
  }
});

for(const detailed of [true,false]){
  test('DeepSeek Chinese reasoning preserves measured usage '+(detailed?'with':'without')+' a breakdown',async()=>{
    const message={reasoning_content:'思'.repeat(2000),content:'正'.repeat(2000)};
    const usage={prompt_tokens:1000,completion_tokens:4096,total_tokens:5096,
      ...(detailed && {completion_tokens_details:{reasoning_tokens:2000}})};
    await checkMeasured({providerId:'deepseek',model:'deepseek-reasoner'},{choices:[{message,finish_reason:'length'}],usage},4096);
  });
}

test('positive reasoning counters outrank even a large text estimate, but never a gap in total usage',async()=>{
  const message={reasoning_content:'思'.repeat(200),content:'正'};
  const choices=[{message,finish_reason:'length'}];
  for(const details of [{thoughtsTokenCount:60},{reasoning_tokens:60},
    {completion_tokens_details:{reasoning_tokens:60}},{output_tokens_details:{reasoning_tokens:60}}]){
    const usage={prompt_tokens:1000,completion_tokens:78,total_tokens:1078,...details};
    await checkMeasured({},{choices,usage},78);
    const {model,truncate}=fixture();
    await truncate({choices,usage:{...usage,total_tokens:3048}});
    assert.equal(model.observedOutputLimit(),0);
  }
});

test('without a breakdown the text estimate must exceed three times the reported output',async()=>{
  const response=length=>({choices:[{message:{reasoning_content:'思'.repeat(length),content:'正'.repeat(60)},
    finish_reason:'length'}],usage:{completion_tokens:100}});
  // 214 CJK characters and the separator estimate to exactly 300 tokens.
  await checkMeasured({},response(154),100);
  const {model,truncate}=fixture();
  await truncate(response(155),'create:character');
  assert.equal(model.observedOutput().kind,'estimated');
});

test('unreported reasoning in SSE or hidden in the total cannot impose a measured cap',async()=>{
  const reasoning='思考'.repeat(800);
  function stream(details){
    const frames=[{choices:[{delta:{reasoning_content:reasoning}}]},
      {choices:[{delta:{content:'cut'},finish_reason:'length'}]},{choices:[],usage:{completion_tokens:78,...details}}];
    return new Response(frames.map(frame=>'data: '+JSON.stringify(frame)+'\n\n').join('')+'data: [DONE]\n\n',
      {headers:{'Content-Type':'text/event-stream'}});
  }
  for(const details of [{},{reasoning_tokens:0},{completion_tokens_details:{reasoning_tokens:0}},null]){
    const hidden=details===null;
    const {model,inspect,truncate,providers}=fixture();
    const answer=()=>hidden?{...reply(78),usage:{prompt_tokens:1841,completion_tokens:78,total_tokens:3889}}:stream(details);
    await truncate(answer());
    assert.equal(model.history().at(-1).usageStats.outputTokens,78);
    assert.equal(model.observedOutputLimit(),0);
    await truncate(answer(),'create:character');
    const estimate=hidden?2048:providers.estimatePayload('cut\n'+reasoning);
    assert.deepEqual(plain(model.observedOutput()),{measured:0,estimated:estimate,tokens:estimate,kind:'estimated'});
    assert.equal(model.outputBudget(explain).wireMaxOutput,config.maxOutputTokens);
    assert.equal(inspect().observedOutputCap,0);
    assert.equal(inspect().outputCap,4096);
  }
});

test('measured early stop blocks the affected profile only, and reset restores the wire budget',async()=>{
  const {model,inspect,truncate,storage}=fixture();
  const fast=model.duplicateProfile('default','Quick');
  model.selectProfile('default');
  model.setFastProfile(fast);
  const saved=storage.get('nijan-model');
  await truncate(reply(78));
  assert.equal(model.observedOutputLimit(),0);
  assert.equal(model.observedOutput(fast).measured,78);
  assert.equal(inspect().observedOutputCap,78);
  assert.equal(inspect().fits,false);
  assert.equal(inspect({useFastProfile:false}).observedOutputCap,0);
  assert.equal(model.inspectRequestBudget('first-card:brief',{idea:'Tide'},{profileId:fast}).observedOutputCap,0);
  const outline=model.inspectRequestBudget('world-blueprint:outline',{current:{count:1}},{profileId:fast});
  assert.equal(outline.observedOutputCap,78);
  assert.equal(model.clearObservedOutput('missing'),false);
  assert.equal(model.clearObservedOutput(),false);
  assert.equal(model.clearObservedOutput(fast),true);
  assert.equal(model.clearObservedOutput(fast),false);
  assert.equal(inspect().observedOutputCap,0);
  assert.equal(inspect().outputCap,4096);
  assert.ok(inspect().fits);
  assert.equal(storage.get('nijan-model'),saved);
});

test('equal or higher peaks do not claim a task, catalog or manual limit as a session cap',async()=>{
  for(const [initial,peak,cap] of [
    [config,4096,4096],[config,8192,4096],[{...config,maxOutputTokens:1024},1024,1024],
    [{active:'one',profiles:[{id:'one',name:'One',config,models:[{id:config.model,maxTokens:1024}]}]},1024,1024],
  ]){
    const {model,inspect,truncate}=fixture(initial);
    await truncate(reply(peak),'create:character');
    assert.equal(model.observedOutputLimit(),peak);
    assert.equal(inspect().outputCap,cap);
    assert.equal(inspect().observedOutputCap,0);
  }
});

test('effort changes clear the session peak and discard late results from the old effort',async()=>{
  const {model,truncate,inspect,calls}=fixture();
  await truncate(reply(78));
  model.save({reasoningEffort:'high'});
  assert.equal(model.observedOutputLimit(),0);
  await truncate(reply(78));
  assert.equal(model.lowerReasoningEffort('default'),'medium');
  assert.equal(model.observedOutputLimit(),0);
  const pending=Promise.withResolvers();
  const request=truncate(pending.promise);
  assert.equal(calls.length,3,'the old request is already on the wire');
  model.save({reasoningEffort:'low'});
  pending.resolve(reply(78));
  await request;
  assert.equal(model.observedOutputLimit(),0);
  assert.ok(inspect().fits);
});

test('an old completion cannot clear a new effort’s peak, and an explicit reset also clears soft estimates',async()=>{
  const {model,answers,calls,truncate}=fixture();
  const pending=Promise.withResolvers();
  answers.push(pending.promise);
  const request=model.testMessage('test');
  assert.equal(calls.length,1);
  model.save({reasoningEffort:'low'});
  await truncate(reply(78));
  pending.resolve(reply(120,'stop','OK'));
  await request;
  assert.equal(model.observedOutputLimit(),78);
  assert.equal(model.clearObservedOutput(),true);
  await truncate(reply(undefined),'create:character');
  assert.equal(model.observedOutput().kind,'estimated');
  assert.equal(model.clearObservedOutput(),true);
  assert.equal(model.observedOutputLimit(),0);
});

test('a short unmetered local reply cannot inflate batch planning, but larger evidence clears the estimate',async()=>{
  const {model,answers,truncate,input,providers}=fixture();
  await truncate(reply(undefined,'length','cut'),'create:character');
  const estimate=model.observedOutputLimit();
  assert.ok(estimate>0 && estimate<providers.planningFloor);
  const content=JSON.stringify({summary:'Watch the tide.',whatItControls:'Time.',impactIfDisabled:'Timing may drift.'});
  const send=async tokens=>{
    answers.push(reply(tokens,'stop',content));
    await model.runTask(explain,input);
  };
  await send(undefined);
  assert.equal(model.observedOutputLimit(),estimate);
  assert.equal(model.outputBudget('pair-review').effectiveMaxOutput,providers.planningFloor);
  await send(120);
  assert.equal(model.observedOutputLimit(),0);
});

test('only a larger nonempty completion retires a measured peak, and estimates heal independently',async()=>{
  const {model,answers,truncate,inspect}=fixture();
  await truncate(reply(78));
  for(const count of [5,78]){
    answers.push(reply(count,'stop','OK'));
    await model.testMessage('test');
    assert.equal(model.observedOutputLimit(),78);
  }
  answers.push(reply(120,'stop',' '));
  await assert.rejects(model.testMessage('test'),{code:'empty-output'});
  assert.equal(model.observedOutputLimit(),78);
  await truncate(reply(undefined,'length','X'.repeat(800)),'create:character');
  assert.equal(model.observedOutput().estimated,200);
  answers.push(reply(120,'stop','OK'));
  await model.testMessage('test');
  assert.equal(model.observedOutput().kind,'estimated');
  assert.equal(inspect().observedOutputCap,0);
  assert.ok(inspect().fits);
  answers.push(reply(undefined,'stop','Y'.repeat(900)));
  await model.testMessage('test');
  assert.equal(model.observedOutputLimit(),0);
});

test('both reset controls and their explanations have six translations with exact placeholders',()=>{
  const {translations}=fixture();
  for(const key of ['重置本会话上限','model.observedPeak','chatPreset.observedCapHint']){
    const values=translations[key];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const value=values?.[lang];
      assert.ok(value?.trim(),key+' '+lang);
      assert.deepEqual(value.match(/\{\w+\}/g) ?? [],key==='重置本会话上限'?[]:['{count}']);
      if(lang!=='zh')assert.notEqual(value,values.zh);
    }
  }
});
