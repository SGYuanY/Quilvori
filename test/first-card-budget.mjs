import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
function source(name){return readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');}

const scripts=['prompt-presets','formats','store','context-tools','story-rules','story-turn','png','st-bundle','st-sync-merge',
  'personas','text-analysis','context-assembler','playtest','entry-impact','library-actions','creation','creation-output','writing-references',
  'work-outcomes','creative-batch','record-edits','pair-review','authoring-preview','organize','ai-tasks','studio-drafts','model-providers','model']
  .map(name=>new vm.Script(source(name),{filename:name+'.js'}));
const plain=value=>JSON.parse(JSON.stringify(value));
const json=(value,status=200)=>Response.json(value,{status});
const reply=value=>json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
const known={protocol:'chat',baseUrl:'https://fixture.invalid/v1',key:'unit-fixture-key',model:'first-writer',contextWindow:32768};
function fixture(config=known){
  const data=new Map(config?[['nijan-model',JSON.stringify(config)]]:[]);
  const root=vm.createContext({structuredClone,crypto,URL,TextEncoder,TextDecoder,Uint8Array,Blob,Response,ReadableStream,
    Event,CustomEvent,AbortController,DOMException,atob,btoa,setTimeout,clearTimeout,performance,dispatchEvent(){},
    fetch:()=>assert.fail('Unexpected external request'),
    localStorage:{getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}});
  for(const script of scripts)script.runInContext(root);
  const lib=root.TAStore.emptyLibrary();
  root.TALibraryDB={database:()=>null,identity:()=>'test',clearEpoch:()=>0};
  root.TAUI={state:{lib,route:'studio'},t:k=>k};
  return {root,lib,model:root.NIJANModel,provider:root.TAModelProviders};
}
const sample=({root,lib},options)=>root.TAFirstCardSample.create(lib,'',{batchId:0,...options});
function wizard(f,draft=sample(f)){
  const {root,lib}=f,ctx={controller:null},saved=[];
  const s={mode:'create',brief:'',writingSelections:[],creationBatchId:draft.batchId,profileId:'',
    plans:draft.plans,project:{id:'0',firstCard:draft.firstCard}};
  const h={data:()=>s,lib:()=>lib,creationPlans:()=>s.plans,ctx,sessionGuard:()=>()=>true,
    flushPersist:()=>true,snapshotSession:(_s,m)=>m,persist:()=>{saved.push(plain(s.project.firstCard));return true;}};
  const view=root.TAFirstCardPanel.session(s,h);
  return {s,view,saved,h,run:()=>view.request('first-card:revise',()=>{})};
}
const second='alternate_greetings[0]',changed='听雨药铺里，隔帘传来一声轻咳。';
const edit=view=>{view.edit(second);view.editor.instruction='只改第二个开场';};
const card=d=>d.plans[0].operations[0].value;
const world=d=>d.plans[1].operations[0].value;

test('a bare provider VM counts the final envelope once, respects measurements, and partitions five output caps',()=>{
  const {root}=fixture(),bare=vm.createContext({});
  vm.runInContext(source('model-providers'),bare);
  const p=bare.TAModelProviders;
  for(const [protocol,cap] of [['chat',{max_completion_tokens:4096}],['responses',{max_output_tokens:4096}],
    ['anthropic',{max_tokens:4096,thinking:{budget_tokens:1024}}],['gemini',{generationConfig:{maxOutputTokens:4096}}],
    ['cohere',{max_tokens:4096}]]){
    const body={...cap,messages:[{role:'user',content:'“你好”\nТекст · 밤 🌿 คาเฟ่'}]};
    const payload=JSON.stringify(body),input=root.TAContext.estimate(payload).tokens;
    const args={protocol,body,payload,capabilities:{manual:8192,context:1024},task:'first-card:draft',reasoningEffort:'low'};
    const report=p.checkRequestBudget(args);
    assert.equal(report.measured,false);assert.equal(report.inputTokens,input);
    assert.equal(report.contextWindow,8192);assert.equal(report.status,'ok');
    assert.equal(report.thinkingTokens,protocol==='anthropic'?1024:512);
    assert.equal(report.outputTokens+report.thinkingTokens,4096);
    assert.equal(report.totalTokens,input+4096+report.safetyTokens);assert.ok(report.safetyTokens>0);
    const exact=p.checkRequestBudget({...args,measuredInputTokens:4000});
    assert.equal(exact.measured,true);assert.equal(exact.inputTokens,4000);
    assert.equal(exact.remainingTokens,8192-4000-4096-exact.safetyTokens);assert.equal(exact.fits,false);
  }
  const report=p.checkRequestBudget({body:{max_completion_tokens:4096},protocol:'chat',task:'world-blueprint:outline'});
  assert.ok(report.fits && report.uncertainWindow);assert.equal(report.status,'uncertain');
  assert.equal(p.outlineBatch(12,true),3);
  assert.equal(p.outlineBatch(9),4);
  const prior=[1,2,3,4,5];
  assert.deepEqual(p.fewerPriorEntries(prior),[4,5]);
  assert.equal(prior.length,5);
  assert.equal(p.checkRequestBudget({body:{text:'江'.repeat(9000),max_completion_tokens:2048},protocol:'chat',task:'first-card:brief'}).fits,false);
});

function nativeReply(protocol,text){
  if(protocol==='responses')return json({status:'completed',output_text:text});
  if(protocol==='gemini')return json({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]});
  if(protocol==='anthropic')return json({content:[{type:'text',text}],stop_reason:'end_turn'});
  return json({choices:[{message:{content:text},finish_reason:'stop'}]});
}
const png=size=>{
  const bytes=Buffer.alloc(size,17);
  bytes.write('89504e470d0a1a0a',0,'hex');
  return {type:'image',mimeType:'image/png',data:bytes.toString('base64')};
};
for(const protocol of ['chat','responses','gemini','anthropic']){
  test(protocol+' budgets images once per block without counting Base64 or dropping real text',async()=>{
    const config={...known,protocol,contextWindow:128000};
    const {root,model,provider}=fixture(config),image=png(450*1024);
    const messages=(pic,text='Describe')=>[{role:'user',content:[pic,{type:'text',text}]}];
    const inspect=pic=>{
      const body=provider.transportBody(protocol,messages(pic),model.load(),{task:'vision:prompt',reasoningEffort:'auto'});
      const payload=JSON.stringify(body);
      const report=provider.checkRequestBudget({protocol,body,payload,capabilities:{context:128000}});
      assert.equal(JSON.stringify(body),payload);
      assert.equal(provider.checkRequestBudget({protocol,body,measuredInputTokens:77}).inputTokens,77);
      return report;
    };
    const tiny=inspect(png(24)),large=inspect(image);
    assert.ok(large.fits && large.inputTokens>=1600 && large.inputTokens<2200);
    assert.equal(large.inputTokens,tiny.inputTokens);
    const authored='data:image/png;base64,'+image.data;
    const textBody=provider.transportBody(protocol,[{role:'user',content:authored}],model.load(),
      {task:'vision:prompt',reasoningEffort:'auto'});
    assert.equal(provider.checkRequestBudget({protocol,body:textBody,capabilities:{context:128000}}).fits,false);
    const sent=[];
    root.fetch=async(_url,{body})=>{
      sent.push(body);
      return nativeReply(protocol,'{"description":"A blue coat"}');
    };
    for(const contextWindow of [128000,0]){
      model.save({contextWindow});
      let report;
      const opts={onAttempt:(_,budget)=>{report=budget;}};
      await model.complete(messages(image),{...opts,task:'vision:prompt'});
      assert.equal(report.inputTokens,large.inputTokens);
      assert.equal(report.uncertainWindow,!contextWindow);
      const result=await model.runTask('vision:card',{fields:['description']},{...opts,images:[image,image]});
      assert.equal(result.description,'A blue coat');
      assert.ok(report.inputTokens>=3200 && report.inputTokens<6000);
      assert.ok(sent.at(-1).includes(image.data));
    }
    model.save({contextWindow:128000});
    await assert.rejects(model.complete(messages(image,'字'.repeat(95000)),{task:'vision:prompt'}),{code:'budget-exceeded'});
    assert.equal(sent.length,4);
  });
}

test('unknown legacy windows preserve the wire limit while known windows and downgraded requests still pause',async()=>{
  const {model,root,provider}=fixture({...known,contextWindow:0});
  const sourceText='港'.repeat(95000),card={id:0,name:'Mara',description:sourceText};
  const pair={...root.TAPairReview.manuscripts(card,{id:0,name:'Port',entries:[]},null),intent:'advice'};
  let calls=0;
  for(const [task,input,result] of [
    ['pair-review',pair,{summary:'OK',suggestions:[]}],
    ['extract:lore',{sourceText,character:false,world:true},{entries:[{comment:'Port',content:'Harbor',keys:['port']}]}],
  ]){
    root.fetch=async(_url,{body})=>{calls++;assert.ok(body.includes(sourceText));return reply(result);};
    model.save({contextWindow:0});
    const report=model.inspectRequestBudget(task,input);
    assert.ok(report.fits && report.uncertainWindow && report.inputTokens>131072);
    assert.equal(report.status,'uncertain');
    await model.runTask(task,input);
    if(task==='pair-review')await assert.rejects(model.runTask(task,{...pair,instruction:'"'.repeat(140000)}),/pair.tooLarge/);
    model.save({contextWindow:64000});
    await assert.rejects(model.runTask(task,input),{code:'budget-exceeded'});
  }
  assert.equal(calls,2);
  for(const task of ['first-card:brief','world-blueprint:outline','pair-review']){
    const body={text:sourceText,...task==='pair-review'?{}:{max_completion_tokens:1024}};
    const report=provider.checkRequestBudget({task,protocol:'chat',body,previousOutputCap:1024});
    assert.equal(report.fits,false);
    assert.equal(report.outputCapOmitted,task==='pair-review');
  }
});

test('a 4096-token connection test can run at high effort without relaxing ordinary task checks',async()=>{
  for(const protocol of ['chat','responses','gemini','anthropic']){
    const {model,root}=fixture({...known,protocol,reasoningEffort:'xhigh',contextWindow:4096});
    let calls=0;
    root.fetch=async(_url,{body})=>{
      calls++;
      if(protocol==='anthropic')assert.ok(JSON.parse(body).max_tokens<4096);
      return nativeReply(protocol,'OK');
    };
    assert.equal(await model.testMessage('Ping'),'OK');
    await assert.rejects(model.complete([{role:'user',content:'江'.repeat(2200)}],{task:'edit'}),{code:'budget-exceeded'});
    assert.equal(calls,1);
  }
});

test('final wire payload matches inspection, profile switching is local, and only the reviewed second greeting changes',async()=>{
  const f=fixture(),{root,model}=f;
  model.newProfile('Other');model.save({...known,model:'second-writer'});
  const secondId=model.profiles().find(p=>p.active).id;
  model.selectProfile(model.profiles().find(p=>p.id!==secondId).id);
  const {view,s,run}=wizard(f);
  await view.lockBackground();edit(view);
  s.profileId=secondId;
  assert.ok(f.root.NIJANCreation.isLocked(view.draft().plans[0],'description'));
  assert.throws(()=>view.edit('description'),{code:'locked'});
  const before=plain(view.draft()),report=view.inspect('first-card:revise');
  assert.equal(report.model,'second-writer');assert.equal(model.load().model,'first-writer');
  root.fetch=async(_url,{body})=>{
    assert.equal(JSON.parse(body).model,'second-writer');
    assert.equal(root.TAContext.estimate(body).tokens,report.inputTokens);
    const bytes=Buffer.from(body);
    for(const omitted of [card(before).first_mes,card(before).description,world(before).entries[0].content,
      world(before).entries[1].content,before.firstCard.openings[0].id,'library','"draft"','firstCard','boundWorks'])
      assert.equal(bytes.includes(Buffer.from(omitted)),false,omitted);
    const input=JSON.parse(JSON.parse(body).messages[1].content);
    assert.deepEqual(Object.keys(input).sort(),['instruction','lockedQuotes','name','slot','text','tone']);
    assert.equal(input.slot,second);assert.equal(input.text,card(before).alternate_greetings[0]);
    return reply({text:changed});
  };
  await run();
  assert.equal(view.diff.after,changed);assert.equal(view.diff.before,card(before).alternate_greetings[0]);
  assert.deepEqual(plain(s.plans),before.plans);
  view.keep();assert.equal(view.diff,null);assert.deepEqual(plain(s.plans),before.plans);
  edit(view);await run();await view.apply();
  const revised=plain(view.draft());
  assert.deepEqual(card(revised),{...card(before),alternate_greetings:[changed]});
  assert.deepEqual(revised.plans[1],before.plans[1]);
  assert.deepEqual(revised.firstCard.openings[0],before.firstCard.openings[0]);
  assert.equal(revised.firstCard.budget.usedRequests,2);
  await view.revert();assert.deepEqual(plain(s.plans),before.plans);
  await view.lockBackground();view.edit('description');assert.equal(view.editor.text,card(before).description);
  assert.equal(model.load().model,'first-writer');
});

test('auto fallback and option negotiation spend just one slot, even on the last allowed request',async()=>{
  for(const maxRequests of [1,2,3]){
    const f=fixture({...known,protocol:'auto'}),{s,view,run}=wizard(f,sample(f,{maxRequests}));
    edit(view);
    const calls=[];
    f.root.fetch=async(url,{body})=>{
      calls.push([url,JSON.parse(body)]);
      if(calls.length%3===1)return json({error:{message:'unsupported endpoint'}},404);
      if(calls.length%3===2)return json({error:{message:'response_format unsupported'}},400);
      return reply({text:changed});
    };
    await run();
    assert.equal(view.diff.after,changed);
    assert.equal(calls.length,3);assert.match(calls[0][0],/responses$/);
    assert.match(calls[1][0],/chat\/completions$/);
    assert.ok(calls[1][1].response_format);assert.equal(calls[2][1].response_format,undefined);
    assert.equal(s.project.firstCard.budget.usedRequests,1);assert.ok(!s.project.firstCard.budget.outcomeUnknown);
    for(let i=1;i<maxRequests;i++){view.keep();edit(view);await run();}
    assert.equal(s.project.firstCard.budget.usedRequests,maxRequests);
    await assert.rejects(run(),{code:'budget'});assert.equal(calls.length,maxRequests*3);
  }
});

test('even a provider repeatedly offering to strip an option stops after eight compatibility retries',async()=>{
  const f=fixture();let calls=0,reservations=0,dispatches=0;
  f.root.TAModelProviders={...f.provider,retryWithoutOption:()=>true};
  scripts.at(-1).runInContext(f.root);
  f.root.fetch=async()=>{assert.ok(++calls<=9);return json({error:{message:'temperature unsupported'}},400);};
  await assert.rejects(f.root.NIJANModel.complete([{role:'user',content:'short'}],{creative:true,maxAttempts:1,
    onAttempt:()=>reservations++,onDispatch:()=>dispatches++}),/400|temperature/);
  assert.deepEqual([calls,reservations,dispatches],[9,1,9]);
});

test('an interrupted response after a protocol fallback remains unknown and cannot be retried silently',async()=>{
  const f=fixture({...known,protocol:'auto'}),{s,view,run}=wizard(f,sample(f,{maxRequests:1}));
  edit(view);let calls=0;
  f.root.fetch=async()=>++calls===1?json({},405):new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
    {headers:{'Content-Type':'text/event-stream'}});
  await assert.rejects(run(),{outcomeUnknown:true});
  assert.deepEqual(plain(s.project.firstCard.budget),{maxRequests:1,usedRequests:1,outcomeUnknown:true});
  await assert.rejects(run(),{code:'outcome-unknown'});assert.equal(calls,2);
});

test('a stripped output cap is rechecked against the minimum before a retry, including an unknown window',async()=>{
  for(const contextWindow of [0,3600,32768]){
    const f=fixture({...known,contextWindow,reasoningEffort:'high'}),{view,s,run}=wizard(f,sample(f,{maxRequests:1}));
    edit(view);let calls=0;
    f.root.fetch=async(_url,{body})=>{
      if(!calls++){
        assert.equal(JSON.parse(body).max_completion_tokens,2048);
        return json({error:{message:'max_completion_tokens unsupported'}},400);
      }
      assert.ok(!Object.hasOwn(JSON.parse(body),'max_completion_tokens'));
      return reply({text:changed});
    };
    if(contextWindow===32768)await run();
    else await assert.rejects(run(),e=>e.code==='budget-uncertain' && /移除/.test(e.message));
    assert.equal(calls,contextWindow===32768?2:1);
    assert.equal(s.project.firstCard.budget.usedRequests,1);
    assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
  }
});

test('preflight does not spend a request, malformed replies and known length stops leave a manual draft',async()=>{
  const f=fixture({...known,contextWindow:512}),{s,view,run}=wizard(f);
  edit(view);const before=plain(s.plans),budget=s.project.firstCard.budget;
  await assert.rejects(run(),{code:'budget-exceeded'});assert.equal(budget.usedRequests,0);
  f.model.save({contextWindow:8192,model:''});
  await assert.rejects(run());assert.equal(budget.usedRequests,0);
  f.model.save(known);
  for(const [content,finish_reason] of [['{"text":','stop'],['{"text":"partial"}','length']]){
    f.root.fetch=async()=>json({choices:[{message:{content},finish_reason}]});
    await assert.rejects(run());assert.equal(budget.outcomeUnknown,false);
  }
  assert.deepEqual(plain(s.plans),before);
  view.editor.manual=changed;view.previewManual();await view.apply();
  assert.equal(card(view.draft()).alternate_greetings[0],changed);
});

test('two windows racing for the last request must save their reservation before dispatch',async()=>{
  const f=fixture(),a=wizard(f,sample(f,{maxRequests:1})),b=wizard(f,sample(f,{maxRequests:1}));
  let owner,calls=0;
  for(const w of [a,b]){
    edit(w.view);
    w.h.persist=async()=>{
      await Promise.resolve();
      owner??=w;
      if(owner!==w)w.s.project.conflict=true;
      return owner===w;
    };
  }
  f.root.fetch=async()=>{assert.ok(owner);calls++;return reply({text:changed});};
  const results=await Promise.allSettled([a.run(),b.run()]);
  assert.equal(calls,1);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'session-conflict');
  const rejected=owner===a?b:a;
  assert.equal(rejected.s.project.firstCard.budget.usedRequests,0);
  assert.equal(rejected.s.project.firstCard.budget.outcomeUnknown,false);
});

test('a local reservation does not consume first-byte time and cancellation before dispatch refunds the slot',async()=>{
  const f=fixture(),{s,view,run,h}=wizard(f);let calls=0;
  f.root.fetch=async()=>{calls++;return reply({text:changed});};
  const delay=()=>new Promise(resolve=>setTimeout(resolve,40));
  await f.model.complete([{role:'user',content:'Hello'}],{timeoutMs:15,onAttempt:delay});
  assert.equal(calls,1);
  edit(view);
  const held=Promise.withResolvers(),entered=Promise.withResolvers();
  h.persist=()=>{entered.resolve();return held.promise;};
  const pending=run();await entered.promise;view.stop();held.resolve(true);
  await assert.rejects(pending,{code:'cancelled'});
  assert.equal(calls,1);assert.equal(s.project.firstCard.budget.usedRequests,0);
  assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
});

test('cancelling during desktop authorization refunds the slot before the model POST',async()=>{
  const f=fixture(),{root,model}=f,{s,view,run,saved}=wizard(f);
  const entered=Promise.withResolvers(),held=Promise.withResolvers();
  let posts=0;
  root.nijanDesktop={
    vertexAccessToken(){entered.resolve();return held.promise;},
    async cancelModelRequest(){held.resolve({ok:false,code:'cancelled'});},
    async modelRequest(){posts++;return {ok:false,code:'network'};},
  };
  model.save({...f.provider.defaults,providerId:'vertexai',protocol:'gemini',model:'gemini-writer',
    vertexAuthMode:'full',vertexRegion:'europe-west4',
    vertexServiceAccount:JSON.stringify({type:'service_account',client_email:'fixture@example.invalid',project_id:'project-fixture',
      private_key:'-----BEGIN PRIVATE KEY-----\nsynthetic-test-only\n-----END PRIVATE KEY-----\n'})});
  edit(view);
  const pending=run();await Promise.race([entered.promise,pending]);
  assert.equal(saved.at(-1).budget.usedRequests,1);
  view.stop();await assert.rejects(pending,{code:'cancelled'});
  assert.equal(posts,0);
  assert.equal(s.project.firstCard.budget.usedRequests,0);
  assert.deepEqual(saved.at(-1).budget,{maxRequests:3,usedRequests:0,outcomeUnknown:false});
});

test('the transport strips unrelated locked quotes and extra manuscript fields even if a caller passes them',async()=>{
  const f=fixture(),{root,model,lib}=f,draft=sample(f),{firstCard}=draft;
  const quote=card(draft).alternate_greetings[0].slice(0,4);
  firstCard.lockedQuotes=[{slot:second,text:quote},{slot:'description',text:card(draft).description}];
  const {id:openingId,revision}=firstCard.openings[1];
  const local={draft,firstCard,target:{openingId,revision},library:lib};
  const input={...local,name:card(draft).name,slot:second,text:card(draft).alternate_greetings[0],tone:firstCard.brief.tone,
    instruction:'只改这里',lockedQuotes:firstCard.lockedQuotes,world:world(draft)};
  root.fetch=async(_url,{body})=>{
    assert.ok(!body.includes(card(draft).description) && !body.includes(world(draft).entries[1].content));
    assert.deepEqual(JSON.parse(JSON.parse(body).messages[1].content).lockedQuotes,[{slot:second,text:quote}]);
    return reply({text:'不含锁定原句'});
  };
  await assert.rejects(model.runTask('first-card:revise',input,{validateContext:local}),{code:'locked'});
});

test('post-dispatch disconnect, first-byte and idle timeouts, and interrupted streams are distinguished from cancellation',async()=>{
  for(const mode of ['offline','first-byte-timeout','idle-timeout','eof']){
    const f=fixture(),{root,model}=f,{s,view,run,saved}=wizard(f);
    edit(view);let calls=0;
    const request=model.runTask;
    model.runTask=(task,input,opts)=>request(task,input,{...opts,timeoutMs:50});
    root.fetch=async(_url,{signal})=>{
      calls++;
      if(mode==='offline')throw TypeError('network disconnected');
      if(mode==='first-byte-timeout')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
      const body=new ReadableStream({start(controller){
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n'));
        if(mode==='eof')controller.close();
      }});
      return new Response(body,{headers:{'Content-Type':'text/event-stream'}});
    };
    await assert.rejects(run(),e=>e.outcomeUnknown===true && (!mode.endsWith('timeout') || e.code===mode));
    assert.equal(s.project.firstCard.budget.outcomeUnknown,true);assert.equal(saved.at(-1).budget.outcomeUnknown,true);
    await assert.rejects(run(),{code:'outcome-unknown'});assert.equal(calls,1);
  }
});

test('cancelled and late results are not applied, a second window and stale opening revisions block acceptance',async()=>{
  for(const mode of ['cancel','late','window','revision']){
    const f=fixture(),{s,view,run}=wizard(f),initial=card(view.draft()).alternate_greetings[0];
    const gate=Promise.withResolvers(),start=Promise.withResolvers();
    edit(view);
    f.root.fetch=async()=>{start.resolve();return gate.promise;};
    const pending=run();await start.promise;
    if(mode==='cancel')view.stop();
    if(mode==='late')s.brief='different project input';
    gate.resolve(reply({text:changed}));
    if(mode==='cancel' || mode==='late'){
      await assert.rejects(pending,error=>!error.outcomeUnknown);assert.equal(view.diff,null);
      assert.equal(s.project.firstCard.budget.usedRequests,1);
      assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
    }else{
      await pending;
      if(mode==='window'){
        s.project.stamp='before';f.root.TALibraryDB.database=()=>({});
        f.root.TACreationSessions.get=async()=>({updatedAt:'updated elsewhere'});
        await assert.rejects(view.apply(),{code:'session-conflict'});
      }else{
        s.project.firstCard.openings[1].revision=f.root.TAFirstCard.revision('other');
        await assert.rejects(view.apply(),{code:'stale'});
      }
    }
    assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
    assert.equal(card(view.draft()).alternate_greetings[0],initial);
  }
});

test('brief, optional answers and draft use local validation without serializing unrelated state',async()=>{
  const f=fixture(),{root}=f,{s,view}=wizard(f);
  const {brief,candidate}=root.TAFirstCardSample.ferry(false);
  s.project.firstCard=root.TAFirstCard.project(brief,{batchId:'0',lockedQuotes:[{slot:'description',text:'三年药'}]});
  s.project.firstCard.step='brief';s.brief='渡口和药铺，包含库存';s.plans=[];
  const calls=[];
  root.fetch=async(_url,{body})=>{
    calls.push(JSON.parse(JSON.parse(body).messages[1].content));
    return reply(calls.length===1?{...brief,clarifications:[{question:'时间？',recommendation:'夜里'}]}:candidate);
  };
  await view.request('first-card:brief',()=>{});
  assert.equal(s.project.firstCard.step,'clarify');assert.equal(s.project.firstCard.clarifications[0].answer,'夜里');
  assert.deepEqual(calls[0],{idea:s.brief,references:[]});
  s.project.firstCard.clarifications[0].answer='午夜';s.project.firstCard.step='draft';
  await view.request('first-card:draft',()=>{});
  assert.equal(s.project.firstCard.step,'revise');assert.equal(s.project.firstCard.budget.usedRequests,2);
  assert.equal(s.plans.length,2);assert.equal(calls[1].answers[0].answer,'午夜');
  assert.equal(calls[1].lockedQuotes[0].text,'三年药');
  assert.doesNotMatch(JSON.stringify(calls),/entryId|firstCard|library|budget|delivery|draftrev/);
  assert.match(root.TAFirstCard.notice(s.project.firstCard),/库存/);
});

test('an offline draft keeps model-only limitations, skipped answers, quotes and even an unknown final request',async()=>{
  const f=fixture(),{root}=f,idea='渡口的骰子',quote={slot:'description',text:'林秋怕雷声。'};
  const {brief}=root.TAFirstCardSample.ferry(false);
  const state=root.TAFirstCard.project({...brief,limitations:['staging'],
    clarifications:[{question:'何时？',recommendation:'夜里'},{question:'天气？',recommendation:'小雨'}]},
    {batchId:'test',lockedQuotes:[quote]});
  state.clarifications[0].answer='黎明';state.clarifications[1].skipped=true;
  state.budget={maxRequests:3,usedRequests:3,outcomeUnknown:true};
  const before=plain(state),{s,view}=wizard(f,{firstCard:state,batchId:'test',plans:[]});
  s.brief=idea;
  await view.sample();
  assert.equal(s.creationBatchId,'test');assert.equal(s.project.id,'0');
  assert.equal(s.project.firstCard.step,'revise');
  for(const key of ['budget','clarifications','lockedQuotes'])assert.deepEqual(plain(s.project.firstCard[key]),before[key]);
  assert.deepEqual([...s.project.firstCard.brief.limitations].sort(),['dice','staging']);
  for(const {creationInput} of s.plans){
    assert.equal(creationInput.brief,idea);
    assert.deepEqual([...creationInput.questions],['何时？','天气？']);
    assert.deepEqual(plain(creationInput.answers),[{question:'何时？',answer:'黎明'},{question:'天气？',answer:'小雨'}]);
  }
  assert.ok(card(s).description.includes(quote.text));
  edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
  assert.equal(card(s).alternate_greetings[0],changed);
  assert.deepEqual(plain(s.project.firstCard.budget),before.budget);
  assert.deepEqual(plain(state),before);
});

test('offline samples choose native, mutually exclusive lore triggers without editing locked quotes or using a request',async()=>{
  for(const lang of ['zh','en','ja','ru','ko','th'])for(const step of ['brief','clarify','draft']){
    const f=fixture(null),{root,lib}=f,en=lang!=='zh';
    const quote=en?'Were you at RAINBELL Pharmacy today?':'你今天去过听雨药铺吗？';
    const brief=root.TAFirstCardSample.ferry(en).brief;
    const state=root.TAFirstCard.project(brief,{batchId:0,lockedQuotes:[{slot:'first_mes',text:quote}]});
    state.step=step;state.budget.usedRequests=step==='brief'?0:3;
    const {s,view}=wizard(f,{batchId:0,firstCard:state,plans:[]});
    s.brief=en?'A courier brings a parcel.':'渡口来信。';
    await view.sample();
    assert.ok(root.TAFirstCard.verifyDraft(s.project.firstCard,s.plans));
    assert.deepEqual(plain(s.project.firstCard.lockedQuotes),plain(state.lockedQuotes));
    assert.deepEqual(plain(s.project.firstCard.budget),plain(state.budget));
    assert.ok(card(s).first_mes.includes(quote));
    const keys=en?[['Reed Ferry'],['counter']]:[['芦花渡口'],['柜台']];
    assert.deepEqual(plain(s.project.firstCard.brief.locations.map(p=>p.keywords)),keys);
    assert.deepEqual(plain(world(s).entries.map(e=>e.keys)),keys);
    const {next}=root.TACreationBundle.prepare(lib,s.plans,0,root.TAUI.t);
    const [actor]=next.characters,[book]=next.worldBooks;
    for(const greetingIndex of [0,1]){
      const session=root.TAPlaytest.createSession({cardId:actor.id,bookId:book.id,greetingIndex,
        scanDepth:1,budget:500,contextWindow:8192,recursion:false},actor);
      const {assembled}=root.TAPlaytest.buildTurn(session,next);
      assert.deepEqual(Array.from(assembled.simulation.selected,r=>r.entry.id),[book.entries[greetingIndex].id]);
    }
  }
});

test('all fallback words occupied requires confirmation on either side, with no partial save or lost lock',async()=>{
  for(const en of [true,false])for(const reverse of [false,true]){
    const f=fixture(null),{root}=f,brief=root.TAFirstCardSample.ferry(en).brief;
    const text=reverse?(en?'REED FERRY brass bell lantern':'芦花渡口的缆绳落在河面上'):
      (en?'Rainbell Pharmacy COUNTER shutters':'听雨药铺的柜台和印泥');
    const from=reverse?second:'first_mes',to=reverse?'first_mes':second;
    const state=root.TAFirstCard.project(brief,{lockedQuotes:[{slot:from,text}]});
    state.budget={maxRequests:3,usedRequests:3,outcomeUnknown:true};
    const {view,s,saved}=wizard(f,{batchId:'test',firstCard:state,plans:[]});
    s.brief=en?'Courier.':'送信人';
    const before=plain(s);
    await assert.rejects(view.sample(),{code:'offline-keywords',from,to});
    assert.deepEqual(plain(s),before);assert.deepEqual(saved,[]);
    await view.setQuotes([{slot:to,text}]);await view.sample();
    assert.ok(root.TAFirstCard.verifyDraft(s.project.firstCard,s.plans));
    assert.deepEqual(plain(s.project.firstCard.budget),before.project.firstCard.budget);
    assert.ok((reverse?card(s).first_mes:card(s).alternate_greetings[0]).includes(text));
  }
});

test('a retained idea without a batch gets a fresh local batch before offline or model creation',async()=>{
  for(const task of ['offline','first-card:brief','first-card:draft']){
    const f=fixture(),{root}=f,{brief,candidate}=root.TAFirstCardSample.ferry(false);
    const state=root.TAFirstCard.project(brief,{batchId:'old'});
    state.step=task==='first-card:draft'?'draft':'brief';
    const {s,view}=wizard(f,{batchId:'',firstCard:state,plans:[]});
    s.brief='渡口等人';
    if(task==='offline')await view.sample();
    else{
      root.fetch=async()=>reply(task==='first-card:brief'?brief:candidate);
      await view.request(task,()=>{});
    }
    assert.match(s.creationBatchId,/^first_/);
    assert.ok(s.plans.every(plan=>plan.batchId===s.creationBatchId));
    assert.equal(s.project.id,'0');
  }
});

test('returning to an existing idea keeps the original zero batch on both offline drafts and edits',async()=>{
  for(const batchId of [0,'0']){
    const f=fixture(null),{root}=f;
    const firstCard=root.TAFirstCard.project(root.TAFirstCardSample.ferry(false).brief,{batchId});
    firstCard.budget.usedRequests=3;
    const {s,view}=wizard(f,{batchId,firstCard,plans:[]});
    s.brief='渡口';
    await view.sample();
    assert.equal(s.creationBatchId,batchId);
    edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
    assert.equal(s.creationBatchId,batchId);
    assert.deepEqual(Array.from(s.plans,p=>p.batchId),[batchId,batchId]);
  }
});

test('locked quotes validate before saving and roll back on both a conflict and a write exception',async()=>{
  const {view,h,s,saved}=wizard(fixture(null));
  const state=s.project.firstCard,original=state.lockedQuotes;
  const slot='description',valid={slot,text:card(view.draft()).description};
  for(const text of ['data:image/png;base64,abc','a\u0000b','\ufffd']){
    await assert.rejects(view.setQuotes([{slot,text}]),{code:'invalid-session'});
    assert.equal(state.lockedQuotes,original);assert.equal(original.length,0);
  }
  assert.equal(saved.length,0);
  await view.setQuotes([valid]);assert.deepEqual(plain(state.lockedQuotes),[valid]);
  const prior=state.lockedQuotes;
  let cached;
  h.saveSession=state=>{cached=plain(state.project.firstCard.lockedQuotes);};
  for(const failure of [()=>false,()=>{throw Error('storage');}]){
    h.persist=()=>{h.saveSession(s);return failure();};
    await assert.rejects(view.setQuotes([]));
    assert.equal(state.lockedQuotes,prior);assert.deepEqual(cached,[valid]);
  }
});

test('changing a quote clears the old group undo only after a successful save',async()=>{
  const {view,h}=wizard(fixture(null));
  const save=h.persist;
  for(const list of [[{slot:'description',text:card(view.draft()).description}],[]]){
    edit(view);view.editor.manual+=changed;view.previewManual();await view.apply();
    const undo=view.undo;assert.ok(undo);
    h.persist=()=>false;
    await assert.rejects(view.setQuotes(list));assert.equal(view.undo,undo);
    h.persist=save;
    await view.setQuotes(list);
    assert.equal(view.undo,null);assert.deepEqual(plain(view.draft().firstCard.lockedQuotes),list);
  }
});

test('offline home sample and manual copy remain independent, including session ID zero',async()=>{
  const f=fixture(null),{root,lib}=f,{view}=wizard(f);
  assert.ok(!f.model.configured());
  assert.match(source('views'),/studio\.html\?tool=first-card-sample/);
  assert.match(source('views'),/studio\.html\?tool=first-card-idea/);
  assert.match(source('ui'),/TAFirstCardPanel\?\.queueEntry/);
  assert.equal(world(view.draft()).name,'渡口与药铺');
  let link;
  root.document={createElement:()=>({})};
  root.TACreationSessions.list=async()=>[{id:0,firstCard:view.draft().firstCard,
    drafts:{creationBatchId:'0',plans:view.draft().plans}}];
  await root.TAFirstCardPanel.resumeLink({isConnected:true,append:a=>{link=a;}});
  assert.match(link.href,/first-card-resume&session=0/);
  assert.equal(link.className,'btn');
  let compactLink;
  await root.TAFirstCardPanel.resumeLink({isConnected:true,hasAttribute:name=>name==='data-first-resume-slot',append:a=>{compactLink=a;}});
  assert.equal(compactLink.className,'btn btn-small');
  const original=plain(view.draft());
  edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
  const copy=root.TAFirstCard.saveAs(lib,view.draft());
  assert.equal(card(copy).alternate_greetings[0],changed);assert.notEqual(copy.batchId,original.batchId);
  assert.equal(copy.firstCard.budget.usedRequests,0);assert.notEqual(card(original).alternate_greetings[0],changed);
  await view.revert();assert.deepEqual(plain(view.draft()),original);assert.equal(card(copy).alternate_greetings[0],changed);
});

test('all six input languages flag unsupported mechanics without asking a model',()=>{
  const {root}=fixture(null),brief=root.TAFirstCardSample.ferry(false).brief;
  for(const idea of ['变量、库存、掷骰和演出','variables inventory dice staging','変数 所持品 サイコロ 演出',
    'переменные инвентарь броски кубиков сценические эффекты','변수 소지품 주사위 연출','ตัวแปร คลังสิ่งของ ลูกเต๋า เอฟเฟกต์ฉาก']){
    const state=root.TAFirstCard.project(brief,{idea});
    assert.deepEqual([...state.brief.limitations].sort(),['dice','inventory','staging','variables'],idea);
  }
});

test('home resumes each unfinished project in this library, skipping completed or broken bindings',async()=>{
  const f=fixture(null),{root,lib}=f,draft=sample(f);
  lib.characters.push({...plain(draft.plans[0].operations[0].value),id:0});
  lib.worldBooks.push({...plain(world(draft)),id:'0'});
  const row=(id,adopted,exported=false,stVerified=false)=>({
    id,title:'作品 '+id,libraryIdentity:'test',status:adopted?'adopted':'draft_ready',
    firstCard:{...plain(draft.firstCard),delivery:{generated:true,adopted,exported,stVerified}},
    boundWorks:{characterId:adopted?'0':null,bookId:adopted?0:null,statusId:null,regexIds:[]},
    drafts:{creationBatchId:0,plans:draft.plans},writingSelections:[],memoryDigest:{},
  });
  root.TACreationSessions.list=async()=>[
    {id:'malformed',firstCard:{}},row(undefined,false),{...row('no-openings',true),firstCard:{delivery:{adopted:true}}},
    row('finished',true,true,true),{...row('different',true),libraryIdentity:'other'},
    {...row('deleted',true),boundWorks:{characterId:0,bookId:'missing',regexIds:[]}},
    row('draft',false),row(0,true),row('verify',true,true),
  ];
  const links=[];
  root.document={createElement:tag=>{
    const el={dataset:{},append(){}};
    if(tag==='a')links.push(el);
    return el;
  }};
  await root.TAFirstCardPanel.resumeLink({isConnected:true,append(){}});
  assert.deepEqual(links.map(a=>a.href.split('session=')[1]),['draft','0','verify']);
  assert.deepEqual(links.map(a=>a.textContent),['继续上次首卡','继续导出首卡','继续导出首卡']);
  const finished=row('checked',true,true,true),card=lib.characters[0];
  card.first_mes='渡口';card.alternate_greetings=['药铺'];
  const revisions=()=>[card.first_mes,...card.alternate_greetings].map((text,i)=>({
    ...draft.firstCard.openings[i],revision:root.TAFirstCard.revision(text),
  }));
  finished.firstCard.openings=revisions();
  root.TACreationSessions.list=async()=>[finished];
  const resume=async()=>{
    links.length=0;
    await root.TAFirstCardPanel.resumeLink({isConnected:true,append(){}});
    return links.map(a=>a.textContent);
  };
  assert.deepEqual(await resume(),[]);
  card.alternate_greetings[0]='药铺新稿';
  assert.deepEqual(await resume(),['继续导出首卡']);
  assert.match(links[0].href,/session=checked$/);
  finished.firstCard.openings=revisions();
  finished.firstCard.delivery.stVerified=false;
  assert.deepEqual(await resume(),['继续导出首卡']);
  finished.firstCard.delivery.stVerified=true;
  assert.deepEqual(await resume(),[]);
  card.alternate_greetings.push('第三条开场');
  assert.deepEqual(await resume(),['继续导出首卡']);
  finished.firstCard.openings.push({id:'third',label:'第三条',slot:'alternate_greetings[1]',revision:root.TAFirstCard.revision('第三条开场')});
  assert.deepEqual(await resume(),[]);
  card.alternate_greetings.pop();
  assert.deepEqual(await resume(),['继续导出首卡']);
  finished.firstCard.openings.pop();
  assert.deepEqual(await resume(),[]);
  card.first_mes='渡口新稿';
  assert.deepEqual(await resume(),['继续导出首卡']);
});
test('home omits detached or incomplete drafts without linking another batch or a live library item',async()=>{
  const f=fixture(null),{root,lib}=f,{firstCard,plans}=sample(f),[actor,book]=plans;
  root.TALibraryDB.database=()=>true;
  let shelf=[actor,book],row;
  root.TAStudioDrafts.findSaved=(batch,kind)=>shelf.find(p=>root.TAStore.sameId(batch,p.batchId) && p.task==='create:'+kind);
  root.TACreationSessions.list=async()=>[row];
  root.document={createElement:()=>({})};
  async function visible(drafts,expected,state=firstCard){
    row={id:'pending',status:'draft_ready',firstCard:state,drafts};
    const links=[];
    await root.TAFirstCardPanel.resumeLink({isConnected:true,append:a=>links.push(a.href)});
    assert.equal(links.length,expected?1:0);
  }
  const form={creationBatchId:0,plans:[]};
  await visible(form,true);
  await visible({plans:[]},false);
  await visible(form,false,root.TAFirstCard.detach(firstCard));
  await visible({plans:[]},true,root.TAFirstCard.project(root.TAFirstCardSample.ferry(false).brief));
  lib.worldBooks.push(world({plans}));await visible(form,false);lib.worldBooks.pop();
  shelf=[actor];await visible(form,false);
  await visible({...form,plans:[book]},true);
  await visible({...form,plans:[{...book,batchId:'other'}]},false);
  shelf=[actor,book];book.operations[0].applied=true;await visible(form,false);
});
test('two fixed messages explain location, missing and over-budget evidence, ST checks and exact edit targets',()=>{
  const {root,lib}=fixture(),api=root.TAPlaytest;
  const card={id:0,name:'Mara',first_mes:'Hello',alternate_greetings:['','Quiet']};
  const book={id:0,entries:[{id:0,comment:'Ferry',keys:['pier'],content:'Reed boat'},
    {id:1,comment:'Store',keys:['shop'],content:'Medicine '.repeat(200)},
    {id:2,comment:'Private',enabled:false,keys:['shop'],content:'Closed'},
    {id:3,comment:'Empty',keys:['pier'],content:''},
    {id:4,comment:'Runtime',keys:['/port/i'],content:'{{user}}',stSettings:{probability:50,sticky:1}},
    {id:5,comment:'Always',constant:true,content:'A bell'}]};
  lib.characters=[card];lib.worldBooks=[book];
  const session=api.createSession({cardId:'0',bookId:'0',greetingIndex:2,scanDepth:1,budget:64},card);
  const inspect=text=>api.inspect(api.buildTurn(api.appendUser(session,text),lib));
  const pier=inspect('Meet me on the pier'),shop=inspect('I enter the shop');
  const evidence=(turn,id)=>root.TAStore.byId(turn.entries,id);
  assert.deepEqual(plain(evidence(pier,'0').hits),['pier']);assert.ok(evidence(pier,0).tokens>0);
  assert.equal(evidence(pier,5).reason,'常驻生效');
  assert.equal(evidence(pier,1).reason,'主关键词未命中');assert.equal(evidence(shop,1).reason,'超出预算');
  assert.equal(evidence(shop,2).reason,'已停用');assert.equal(evidence(shop,3).reason,'空正文');
  assert.deepEqual(plain(evidence(shop,4).verify),['正则或宏关键词','正文宏展开','概率抽取','跨轮计时']);
  assert.deepEqual(plain(api.editTarget(session,'opening')),{kind:'character',id:0,field:'alternate_greetings',index:1});
  assert.deepEqual(plain(api.editTarget({...session,greetingIndex:0},'opening')),{kind:'character',id:0,field:'first_mes'});
  for(const field of ['description','personality','scenario'])assert.equal(api.editTarget(session,field).field,field);
  assert.deepEqual(plain(api.editTarget(session,'card')),{kind:'character',id:0,field:'name'});
  assert.deepEqual(plain(api.editTarget(session,'book')),{kind:'book',id:'0',field:'name'});
  assert.deepEqual(plain(api.editTarget({...session,bookId:2},'entry:0',pier)),{kind:'entry',id:'0',parentId:0,field:'content'});
  for(const label of ['为什么出现这段','本次没加载哪些内容','需在 SillyTavern 验证','返回修改'])assert.ok(source('playtest').includes(label));
});

test('omitted text is never shown as active, and saved inspections accept legacy fields but reject malformed costs',()=>{
  const {root,lib}=fixture(),api=root.TAPlaytest;
  lib.worldBooks=[{id:0,entries:[{id:'0',constant:true,content:'{{outlet::missing}}'}]}];
  const session=api.appendUser(api.createSession({bookId:'0'}),'Hello');
  const built=api.buildTurn(session,lib),inspection=api.inspect(built);
  assert.equal(inspection.bookId,0);
  assert.equal(inspection.entries[0].kind,'skipped');
  assert.equal(inspection.entries[0].reason,'assembler.emptyBlock');
  assert.ok(Number.isInteger(inspection.entries[0].tokens));
  const finished=api.finishTurn(session,built,'Reply','',inspection);
  assert.equal(api.validSession(finished),true);
  inspection.entries[0].tokens=1.5;assert.equal(api.validSession(finished),false);
  delete inspection.entries[0].tokens;
  inspection.bookId={};assert.equal(api.validSession(finished),false);
  delete inspection.bookId;assert.equal(api.validSession(finished),true);
});

test('an activated outlet is only reported as loaded when a sent block uses it',()=>{
  const {root,lib}=fixture(),api=root.TAPlaytest;
  lib.worldBooks=[{id:0,entries:[{id:0,constant:true,position:'outlet',outletName:'scene',content:'A lantern'}]}];
  const session=api.createSession({bookId:'0'});
  const inspect=text=>api.inspect(api.buildTurn(api.appendUser(session,text),lib));
  const unused=inspect('No outlet here');
  assert.equal(unused.entries[0].kind,'skipped');assert.equal(unused.entries[0].reason,'assembler.unused');
  const active=inspect('{{outlet::scene}}');
  assert.equal(active.entries[0].kind,'constant');assert.ok(active.modelMessages.some(m=>m.content.includes('A lantern')));
  const built=api.buildTurn(api.appendUser(session,'{{outlet::scene}}'),lib);
  const referenced=built.assembled.outlets[0].references;
  for(const block of built.assembled.blocks)if(referenced.includes(block.id))block.included=false;
  assert.equal(api.inspect(built).entries[0].reason,'assembler.unused');
});

test('implicit structured floors fit half the catalog window while real and user output limits remain authoritative',async()=>{
  for(const context of [8192,16384]){
    const {root,model}=fixture({...known,contextWindow:0});
    const input={brief:'Late ferry'},task='create:character';
    let body;
    root.fetch=async(_url,options)=>{
      if(options.method==='GET')return json({data:[{id:known.model,context_length:context}]});
      body=JSON.parse(options.body);
      return reply({character:{name:'Gatekeeper'}});
    };
    await model.listModels();
    assert.equal(model.effectiveOutputLimit(),0);
    const report=model.inspectRequestBudget(task,input);
    assert.ok(report.fits);assert.equal(report.contextWindow,context);
    assert.equal(report.outputCap,context/2);
    await model.runTask(task,input);
    assert.equal(body.max_completion_tokens,report.outputCap);
    assert.equal(JSON.stringify(body).length,model.editEnvelopeSize(input,task)+JSON.stringify(JSON.stringify(input)).length-2);
    await assert.rejects(model.runTask(task,{brief:'江'.repeat(context/2)}),{code:'budget-exceeded'});
    model.save({maxOutputTokens:context});
    const explicit=model.inspectRequestBudget(task,input);
    assert.equal(explicit.outputCap,context);assert.equal(explicit.fits,false);
    await assert.rejects(model.runTask(task,input),{code:'budget-exceeded'});
  }
  const {root,model}=fixture({...known,contextWindow:0});
  root.fetch=async()=>json({data:[{id:known.model,context_length:8192,max_completion_tokens:6200}]});
  await model.listModels();
  assert.equal(model.inspectRequestBudget('create:character',{brief:'A'}).outputCap,6200);
});

test('Anthropic playtest leaves room for input on small gateways without overriding explicit limits',async()=>{
  const messages=[{role:'user',content:'At the ferry.'}];
  for(const [contextWindow,maxOutputTokens,expected] of [
    [4096,0,2048],[8192,0,4096],[0,0,8192],[200000,0,8192],[8192,3072,3072],
  ]){
    const {root,model}=fixture({...known,protocol:'anthropic',contextWindow,maxOutputTokens});
    const sent=[];
    root.fetch=async(_url,{body})=>{
      sent.push(JSON.parse(body).max_tokens);
      return nativeReply('anthropic','Welcome.');
    };
    await model.chat(messages);
    assert.deepEqual(sent,[expected],String(contextWindow));
    if(contextWindow===4096){
      model.save({maxOutputTokens:4096});
      await assert.rejects(model.chat(messages),{code:'budget-exceeded'});
      assert.deepEqual(sent,[expected]);
    }
  }
});

test('manual long output survives inspection, transport, Claude ceiling, and ordinary uncapped retries',async()=>{
  const {root,model}=fixture({...known,contextWindow:262144,maxOutputTokens:131072});
  const input={brief:'Dusk'},task='create:character';
  assert.equal(model.MAX_CONTINUATION_ROUNDS,6);
  for(const [protocol,limit] of [['chat',131072],['anthropic',65536]]){
    model.save({protocol});
    let body;
    root.fetch=async(_url,opts)=>{body=JSON.parse(opts.body);return nativeReply(protocol,'{"character":{"name":"Kai"}}');};
    for(const name of [task,'create:world','edit','pair-review','extract:lore'])
      assert.equal(model.inspectRequestBudget(name,input).outputCap,limit,name);
    assert.equal(model.inspectRequestBudget('first-card:brief',{idea:'A'}).outputCap,2048);
    assert.equal(model.inspectRequestBudget('first-card:draft',{idea:'A'}).outputCap,6144);
    await model.runTask(task,input);
    assert.equal(body.max_tokens ?? body.max_completion_tokens,limit);
    assert.equal(JSON.stringify(body).length,model.editEnvelopeSize(input,task)+JSON.stringify(JSON.stringify(input)).length-2);
  }
  model.save({protocol:'chat',contextWindow:0,maxOutputTokens:16384});
  let attempts=0;
  root.fetch=async(_url,{body})=>{
    if(!attempts++)return json({error:{message:'max_completion_tokens unsupported'}},400);
    assert.equal(JSON.parse(body).max_completion_tokens,undefined);
    return nativeReply('chat','OK');
  };
  await model.complete([{role:'user',content:'Hello'}],{task:'edit'});
  assert.equal(attempts,2);
});

test('first card requests cannot attach images or carry continuation data',async()=>{
  const {model,root}=fixture();let calls=0;
  root.fetch=async()=>{calls++;return reply({});};
  const lockedQuotes=[{slot:'first_mes',text:'keep',untouched:'local'},{slot:'private',text:'secret'}];
  const {input}=model.inspectRequestBudget('first-card:draft',{idea:'A',lockedQuotes});
  assert.deepEqual(plain(input.lockedQuotes),[{slot:'first_mes',text:'keep'}]);
  await assert.rejects(model.runTask('first-card:revise',{slot:'private',text:'secret'}),/pair.outside/);
  for(const opts of [{images:[png(24)]},{continuation:true},{semantic:true}]){
    await assert.rejects(model.runTask('first-card:brief',{idea:'A'},opts),/pair.outside/);
  }
  assert.equal(calls,0);
});

test('greeting revisions include removed and extra slots, and keyword previews honor disabled entries',()=>{
  const f=fixture(null),core=f.root.TAFirstCard,draft=sample(f),work=card(draft);
  assert.equal(core.openingsChanged(draft.firstCard,work),false);
  for(const alternate_greetings of [[],['replaced'],[...work.alternate_greetings,'New']])
    assert.equal(core.openingsChanged(draft.firstCard,{...work,alternate_greetings}),true);
  const entry={keys:['  Pier ','',' 沈 ','  ']};
  assert.deepEqual(plain(core.keywordPreview(entry,'PIER')),{keys:['Pier','沈'],hits:['Pier']});
  assert.deepEqual(plain(core.keywordPreview({...entry,enabled:false},'PIER 沈')).hits,[]);
});

test('the same partially adopted manuscript can switch views without persisting a flag and fails closed on damage',async()=>{
  const f=fixture(null),{root,lib}=f,{s,h,view}=wizard(f),panel=root.TAFirstCardPanel;
  const op=s.plans[0].operations[0];
  op.applied=true;op.value.id=0;lib.characters.push(plain(op.value));
  s.project.libraryIdentity='test';s.project.memoryDigest={};
  s.project.boundWorks={characterId:'0',bookId:null,regexIds:[],statusId:null};
  assert.equal(view.validPair(),true);
  assert.equal(panel.readOnly(s),false);
  assert.equal(root.TACreationSessionsPanel.readOnly(s),false);
  const before=plain(s);
  const nodes=[];
  root.document={createElement:()=>{
    const el={dataset:{},isConnected:true,append(){},prepend(){},setAttribute(){},removeAttribute(){},replaceChildren(){}};
    nodes.push(el);return el;
  }};
  const stage=root.document.createElement(),find=key=>nodes.find(el=>el.dataset.firstAction===key);
  h.mountSessionHistory=()=>{};
  h.refresh=()=>{nodes.length=0;if(!panel.mount(stage,s,h))panel.launchers(stage,false,s);};
  h.refresh();await new Promise(setImmediate);
  assert.ok(nodes.some(el=>Object.hasOwn(el.dataset,'firstPartial')),nodes.map(el=>el.textContent).join(' '));
  await find('expert').onclick();
  assert.equal(s.firstCardExpert,true);assert.deepEqual(plain(s),before);
  find('wizard').onclick();await new Promise(setImmediate);
  assert.equal(s.firstCardExpert,false);assert.deepEqual(plain(s),before);
  assert.ok(find('expert'));assert.equal(find('adopt'),undefined);
  await find('expert').onclick();
  lib.characters[0].first_mes+=' changed';
  find('wizard').onclick();await new Promise(setImmediate);
  assert.equal(view.validPair(),false);
  assert.ok(nodes.some(el=>Object.hasOwn(el.dataset,'firstHistory')));
  assert.equal(find('expert'),undefined);
});

test('all new wizard, model and playtest messages have six translations with identical variables',()=>{
  const rows={};
  const context=vm.createContext({TAI18n:{add:(phrases,templates)=>Object.assign(rows,phrases,templates)}});
  for(const name of ['model-providers','text-analysis','authoring-preview','record-edits','playtest','writing-references'])vm.runInContext(source(name),context);
  for(const key of ['试用样例','用我的想法开始','继续上次首卡','整组撤销','只换这里','first.requests','first.tokens',
    '继续导出首卡','交付与导出','已生成','已入库','已在 ST 验证','切换到专家创作台','返回首卡向导','切回专家创作台继续采纳或撤销','待采纳','其他预览待采纳',
    '返回想法','首卡草稿已断开关联，此处仅保留创作记录。','已跳过此问题',
    'first.copyName','first.enabled','first.extraOpening','已导出','已完成','未完成','作品已有新修改，建议重新导出。',
    '确认下载结果','文件已保存','基于当前库稿另存新副本继续改稿','导出嵌入世界书的 PNG','仅导出关联世界书 JSON',
    '请至少填写两段开场，并补全所有空白开场，再导出角色卡或另存副本。','追加 3 次请求继续本轮','为本轮追加 3 次请求？',
    '继续请求模型可能产生额外接口费用。确认追加后不会自动发送请求。',
    '原地点条目已删除。','打开世界书',
    '原地点条目已从库中删除。另存首卡副本需要保留两处原地点条目。仍可导出当前库稿。','此条目已停用。',
    '在 SillyTavern 中试跑（无需扩展）','暂未开放（重构中）','蓝图模式正在重构，将在后续版本重新开放。',
    '模型没有返回有效的结果对象。','first.keywordConflict','first.moveQuotes','返回调整原句','分离为独立草稿',
    '另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。','原稿与这份首卡记录不符。可以保留想法和锁定原句，重新起稿。',
    '整理首卡想法','写首卡草稿','局部修改首卡','为什么出现这段','本次没加载哪些内容','playtest.entryCost'])assert.ok(rows[key],key);
  const variables=text=>text.match(/\{\w+\}/g)?.sort() || [];
  for(const [key,row] of Object.entries(rows))for(const language of ['zh','en','ja','ru','ko','th']){
    assert.ok(row[language]?.trim(),key+' '+language);
    assert.deepEqual(variables(row[language]),variables(row.zh),key);
  }
});
