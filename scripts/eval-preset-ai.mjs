#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// --check (default) is a network-free test of the fixtures and scorers.
// --live requires PRESET_AI_BENCHMARK_ENDPOINT (full OpenAI-compatible chat
// completions URL), PRESET_AI_BENCHMARK_KEY and PRESET_AI_BENCHMARK_MODEL.
// At most 15 calls, no retries. Only share ballot.json with the reviewers.
// Keep key.json private until the reviewers return their independent scores.
import assert from 'node:assert/strict';
import {randomInt,webcrypto} from 'node:crypto';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const fixture=JSON.parse(await readFile(new URL('../test/fixtures/preset-ai-benchmark.json',import.meta.url),'utf8'));
const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Blob});
for(const name of ['prompt-presets','chat-presets','formats','store','story-rules','story-turn','text-analysis',
  'authoring-preview','personas','context-tools','context-assembler','playtest','ai-tasks','creation-output']){
  vm.runInContext(await readFile(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name+'.js'});
}
const {TAChatPresets:core,TAChatPresetAI:ai,TAAbPlaytest:ab,TAClicheRadar:radar}=app;
const symptoms={impersonation:'impersonation',conflict:'conflict',macro:'macro_issue',cliche:'cliche',boundary:'token_bloat'};
const task='chat-preset:prescribe';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const privateNote='隔离题库的私密对照块';
function setup(item){
  const rule=(identifier,content)=>({identifier,role:'system',content});
  const doc=core.importNativePreset({temperature:0.7,prompts:[
    rule(0,item.rule),rule('locked',item.constraint),rule('00','只写两到三句话。'),
    rule('private',privateNote),rule('elsewhere','备用场景的规则。'),{identifier:'chatHistory',marker:true}],
    prompt_order:[{character_id:0,order:[0,'locked','00','private','chatHistory'].map(identifier=>({identifier}))},
      {character_id:'00',order:[{identifier:'elsewhere'}]}]},{id:0,name:item.role}).preset;
  Object.assign(doc.meta,{activeScopeId:0,lockedIdentifiers:['locked'],noSendIdentifiers:['private']});
  const input=ai.projectPrescribe(doc,{symptoms:[symptoms[item.dimension]],selectedIdentifiers:[0],
    chatSamples:[item.sample],instruction:item.instruction+' 只提交一项 edit，目标为数字 0，保留原有宏与 EJS。'});
  assert.ok(!JSON.stringify(input).includes(privateNote));
  const lib={characters:[{id:0,name:item.role,first_mes:item.opening}],worldBooks:[]};
  const side=preset=>ab.captureSideSnapshot(lib,{cardId:0,presetKind:'native',scopeId:0,chatPreset:ab.freezePresetSnapshot(preset)});
  const compare=next=>ab.compareSides(side(doc),side(next),item.message);
  return {doc,input,compare};
}
function expressionSequence(text){
  const tree=app.TATextSpans.expressions(text,true);
  if(tree.errors.length || tree.limited || tree.incomplete)return null;
  return [...tree.nodes,...tree.templates].sort((a,b)=>a.start-b.start).map(span=>text.slice(span.start,span.end));
}
function scores(before,after,sample,reply){
  const original=expressionSequence(before.prompts[0].content);
  const replacement=expressionSequence(after.prompts[0].content);
  const expected=structuredClone(before);
  expected.prompts[0].content=after.prompts[0].content;
  const previous=new Set(radar.scan(sample).counts.map(c=>c.id));
  const repeated=radar.scan(reply).counts.filter(c=>previous.has(c.id)).reduce((n,c)=>n+c.count,0);
  return {valid:core.valid(after),macroFidelity:!!original && same(original,replacement),
    unintendedEdits:!same(expected,after),recurringCliches:repeated};
}
function apply(doc,input,output){
  const {result}=app.NIJANCreationOutput.normalizeTask(task,app.TAJsonRecovery.parseUniqueObject(output),input);
  const proposal=app.NIJANAI.validate(task,result,input);
  const [only]=proposal.prescriptions;
  if(proposal.omitted?.length || proposal.prescriptions.length!==1 || only.action!=='edit' || !core.sameId(only.target,0))
    throw Error('Out-of-scope suggestion');
  return ai.applyPrescribe(doc,0,{proposal,indices:[0]}).next;
}
function blindPair(original,revised,flip){
  return flip?{A:revised,B:original}:{A:original,B:revised};
}
function check(){
  assert.equal(fixture.version,1);assert.equal(fixture.license,'GPL-3.0-only');
  assert.equal(core.hasSensitiveData(fixture),false);
  assert.deepEqual(fixture.cases.map(item=>item.dimension).sort(),Object.keys(symptoms).sort());
  for(const item of fixture.cases){
    for(const key of ['role','rule','reference','constraint','instruction','opening','message','sample','rubric'])
      assert.ok(typeof item[key]==='string' && item[key].trim() && item[key].length<=4000,key);
    const {doc,input,compare}=setup(item);
    const next=apply(doc,input,JSON.stringify({summary:'评分器校验',prescriptions:[{action:'edit',
      title:'参考修改',reason:item.instruction,target:'0',content:item.reference}]}));
    const comparison=compare(next);
    assert.ok(comparison.context.changed && !JSON.stringify(comparison).includes(privateNote));
    for(const side of [comparison.a,comparison.b]){
      assert.ok(side.modelMessages.some(m=>m.role==='user' && m.content===item.message));
    }
    assert.deepEqual(scores(doc,next,item.sample,'灯芯短了一截。'),
      {valid:true,macroFidelity:true,unintendedEdits:false,recurringCliches:0});
    if(item.dimension==='cliche')assert.equal(scores(doc,next,item.sample,item.sample).recurringCliches,2);
    if(item.dimension==='macro'){
      const sequence=expressionSequence(item.rule);
      assert.ok(sequence.some(s=>s.startsWith('{{')) && sequence.some(s=>s.startsWith('<%')));
      for(const token of sequence){
        const changed=structuredClone(next);
        changed.prompts[0].content=item.reference.replace(token,'');
        assert.equal(scores(doc,changed,'','').macroFidelity,false);
      }
    }
    for(const corrupt of [
      ...[1,2,3,4].map(i=>d=>{d.prompts[i].content='越界';}),
      d=>{d.prompt_order[1].order[0].enabled=false;},d=>{d.rawParams.temperature=0.1;},
    ]){
      const damaged=structuredClone(next);corrupt(damaged);
      assert.ok(scores(doc,damaged,'','').unintendedEdits);
    }
    assert.equal(blindPair('old','new',0).A,'old');assert.equal(blindPair('old','new',1).A,'new');
  }
}

async function live(env){
  const {PRESET_AI_BENCHMARK_ENDPOINT:endpoint,PRESET_AI_BENCHMARK_KEY:key,PRESET_AI_BENCHMARK_MODEL:model}=env;
  if(!endpoint?.trim() || !key?.trim() || !model?.trim())
    throw Error('--live requires PRESET_AI_BENCHMARK_ENDPOINT, PRESET_AI_BENCHMARK_KEY and PRESET_AI_BENCHMARK_MODEL');
  const url=URL.parse(endpoint);
  if(!url || url.username || url.password || url.hash || url.search ||
    url.protocol!=='https:' && !(url.protocol==='http:' && ['127.0.0.1','[::1]','localhost'].includes(url.hostname)))
    throw Error('Use a full HTTPS chat completions URL without embedded credentials or query parameters.');
  async function request(messages,options){
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,messages,stream:false,...options})});
    if(!response.ok)throw Error('Provider HTTP '+response.status);
    const choice=(await response.json()).choices?.[0],text=choice?.message?.content;
    if(choice?.finish_reason!=='stop' || !text?.trim() || text.includes(key) || text.includes(privateNote))
      throw Error('Invalid, incomplete or sensitive response');
    return text;
  }
  const ballot=[],answerKey=[];
  const folder=await mkdtemp(join(process.cwd(),'preset-blind-'));
  for(const item of fixture.cases){
    const {doc,input,compare}=setup(item);
    const output=await request([{role:'system',content:app.NIJANAI.prompt(task,input)},
      {role:'user',content:JSON.stringify(input)}],{response_format:{type:'json_object'},max_tokens:8192});
    const next=apply(doc,input,output),comparison=compare(next);
    const turn=async (version,side)=>{
      const reply=await request(side.modelMessages,{...side.sampling,max_tokens:1024});
      return {rule:version.prompts[0].content,reply,metrics:scores(doc,version,item.sample,reply)};
    };
    const before=await turn(doc,comparison.a),after=await turn(next,comparison.b);
    const flip=randomInt(2),number=ballot.length+1;
    const anonymous=({rule,reply})=>({rule,reply});
    ballot.push({number,rubric:item.rubric,constraint:item.constraint,sample:item.sample,opening:item.opening,message:item.message,
      ...blindPair(anonymous(before),anonymous(after),flip),preference:'',reason:''});
    answerKey.push({number,dimension:item.dimension,revised:flip?'A':'B',before:before.metrics,after:after.metrics});
  }
  const save=(name,data)=>writeFile(join(folder,name),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  await save('key.json',{model,version:fixture.version,answerKey});
  await save('ballot.json',{instructions:'独立比较两稿，按每题标准填入 A、B 或持平，写下依据。完成后再开对照钥。',ballot});
  return 'Share ballot.json only. Keep key.json sealed until review. Output directory: '+folder;
}
export async function evaluate(args,env){
  if(args.length>1 || args.length && !['--check','--live'].includes(args[0]))
    throw Error('Usage: node scripts/eval-preset-ai.mjs [--check | --live]');
  check();
  if(args[0]==='--live')return live(env);
  return 'Offline only: 5/5 original cases, macro/EJS fidelity, cliché recurrence and edit boundaries verified. No network or model quality verdict.';
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  try{console.log(await evaluate(args,process.env));}
  catch(error){
    if(args.length!==1 || args[0]!=='--live')throw error;
    // Provider errors may echo the request, credential or endpoint. Never log their raw bodies.
    const message=String(error.message);
    console.error(message.startsWith('--live requires') || message.startsWith('Use a full HTTPS')?message:
      'Live evaluation stopped. Check the endpoint, model contract and response limits. No automatic retry.');
    process.exitCode=1;
  }
}
