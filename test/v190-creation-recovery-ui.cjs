'use strict';
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const suite = require('./desktop-fixture.cjs');
const {poll,waitForWorkbench} = require('./desktop-readiness.cjs');

suite('v190-creation-recovery',async ({win,open,run,wait,click,input}) => {
  const requests = [], external = [], violations = [], unexpected = [];
  const model = 'reference-writer', secret = 'sk-loopback-creation-never-archive';
  const server = http.createServer(async (req,res) => {
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    res.setHeader('Content-Type','application/json');
    if(req.method==='GET' && req.url==='/v1/models'){
      res.end(JSON.stringify({data:[{id:model,context_length:1048576,max_completion_tokens:32768}]}));
      return;
    }
    if(req.method!=='POST' || req.url!=='/v1/chat/completions'){
      unexpected.push(req.method+' '+req.url);res.writeHead(404);res.end();return;
    }
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    requests.push({res,body:JSON.parse(Buffer.concat(chunks).toString())});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port, api=win.webContents.debugger;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==base;
    if(outside)external.push(request.url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' && /content.security.policy|violates.*directive/i.test(message))violations.push(message);
  });
  const mode='[data-ref-book-mode]', panel='[data-ref-scope-panel]';
  const failure='[data-failed-recovery]', details='[data-task-recovery]';
  const more=' [data-continue-output]', rescue=' [data-salvage-output]';
  const select=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);
    el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const modules=(...kinds)=>run(kinds=>{
    for(const box of document.querySelectorAll('[data-module]')){
      if(kinds.includes(box.dataset.module)!==box.checked)box.click();
    }
  },kinds);
  const included=()=>run(()=>[...document.querySelectorAll('[data-ref-included-id][data-no-translate]')].map(el=>el.dataset.refIncludedId));
  const idle=()=>wait(()=>!NIJANStudio.running(),'idle studio');
  const context=({body})=>JSON.parse(body.messages[1].content);
  let received=0;
  async function next(){
    await poll(()=>requests.length>received,'loopback request '+(received+1));
    return requests[received++];
  }
  function reply({res},output,finish='stop'){
    const content=typeof output==='string'?output:JSON.stringify(output);
    res.end(JSON.stringify({choices:[{message:{content},finish_reason:finish}]}));
  }
  async function layout(...selectors){
    for(const width of [430,1280]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const sizes=await run(list=>list.map(selector=>{
        const el=document.querySelector(selector);
        return [selector,el.clientWidth,el.scrollWidth,el.getBoundingClientRect().right];
      }),['html','#stage',...selectors]);
      assert.ok(sizes.every(([,client,scroll,right])=>client>0 && scroll<=client+1 && right<=width+1),width+'px '+JSON.stringify(sizes));
    }
  }
  async function draft(kind,name){
    await wait((kind,name)=>!NIJANStudio.running() && TAStudioDrafts.pending().some(({plan})=>
      plan.result?.[kind]?.name===name && document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"] [data-apply]:enabled')),
      'pending and previewed '+name,kind,name);
    return run((kind,name)=>TAStudioDrafts.pending().find(({plan})=>plan.result?.[kind]?.name===name).plan,kind,name);
  }
  async function interrupted(raw,exhausted=false){
    await idle();
    const record=await run(()=>{const {id,output,status}=NIJANModel.history().at(-1);return {id,output,status};});
    assert.equal(record.status,'error');
    if(typeof raw==='string')assert.equal(record.output,raw);
    else assert.deepEqual(JSON.parse(record.output),raw);
    assert.ok(await run((s,a,b,limit)=>document.querySelector(s+b+':enabled')?.offsetWidth>0 &&
      document.querySelector(s+a+(limit?':disabled':':enabled'))?.offsetWidth>0,failure,more,rescue,exhausted));
    return record.id;
  }
  async function archived(id){
    const loaded=once(win.webContents,'did-finish-load');
    win.webContents.reload();await loaded;await waitForWorkbench(run,'studio');
    await click('.ai-task-log > summary');
    await wait(()=>!!document.querySelector('#ai-task-select'),'archived creation log');
    await select('#ai-task-select',id);
    assert.equal(await run(()=>document.querySelector('#ai-task-select').value),id);
  }
  try {
    await open('studio');api.attach('1.3');
    await run(async(base,model,key)=>{
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:base+'/v1',key,model,protocol:'chat'});await NIJANModel.flushCredentials();
      TAI18n.save({lang:'zh'});
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Keeper <A>',description:'An old keeper.'}];
      lib.worldBooks=[{id:0,name:'Port <B>',entries:Array.from({length:52},(_,i)=>({
        id:i===51?'last':i,comment:'Beacon <'+i+'>',keys:['Signal-'+i],enabled:true,constant:i===0,
        content:'Log '+i+' '+'at dawn. '.repeat(810),stExtensions:{preserve:i},
      }))}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.go('studio');
    },base,model,secret);
    await click('[data-mode=create]');await modules('character','quick');
    await input('#ai-brief','Write a new navigator and a greeting.');
    await select('#ai-card-pick','0');await select('#ai-book-pick','0');
    await select(mode,'auto');
    assert.deepEqual(await included(),['0']);
    assert.match(await run(()=>document.querySelector('[data-ref-notice]').textContent),/省略 51 条/);
    await select(mode,'full');
    const fit=(await included()).length;
    assert.ok(fit>0 && fit<52);
    assert.ok(await run(n=>document.querySelector('[data-ref-scope-panel]').dataset.overLimit==='true' &&
      document.querySelector('#ai-create').disabled && document.querySelector('[data-ref-notice]').textContent.includes('最多可装入 '+n+' 条'),fit));
    assert.equal(requests.length,0);

    // Real catalog lookup should expand both the projected book and the final serialized request.
    await run(async()=>{await NIJANModel.listModels();await NIJANModel.flushCredentials();});
    assert.equal((await included()).length,52);
    assert.ok(await run(()=>!document.querySelector('#ai-create').disabled));
    await click('#ai-connection');
    const info=await run(()=>document.querySelector('#model-info').textContent);
    for(const limit of [1048576,32768,1200000])assert.ok(info.includes(String(limit)),info);
    assert.deepEqual(await run(()=>{
      const field=document.querySelector('#model-max-output');
      return [field.value,field.min,field.max,field.closest('label').textContent.trim()];
    }),['','1024','131072','单次最大输出（手动，token）']);
    await input('#model-max-output','42000');await click('#set-close');
    await wait(()=>!document.querySelector('#modal-root.show') && NIJANModel.effectiveOutputLimit()===42000,'manual output saved');
    await click('#ai-connection');
    assert.equal(await run(()=>document.querySelector('#model-max-output').value),'42000');
    await input('#model-max-output','');
    await click('#set-close');await wait(()=>!document.querySelector('#modal-root.show'),'closed settings');
    assert.equal(await run(()=>NIJANModel.effectiveOutputLimit()),32768);
    await select(mode,'selected');await click('[data-ref-all]');assert.equal((await included()).length,52);
    await click('[data-ref-clear]');assert.deepEqual(await included(),[]);
    await click('[data-ref-constant]');assert.deepEqual(await included(),['0']);
    await input('[data-ref-search]','Beacon <51>');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-ref-entry]')].filter(el=>!el.closest('label').hidden).map(el=>el.dataset.refEntry)),['last']);
    await click('[data-ref-entry="last"]');await input('[data-ref-search]','');
    await click('[data-mode=pair]');
    await select('[data-pair-book]','0');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});assert.equal(await run(()=>document.querySelector('[data-ref-book-mode]').value),'auto');
    await click('[data-mode=create]');assert.deepEqual(await included(),['0','last']);
    await layout(panel,'[data-ref-manual]');
    await select(mode,'full');
    const book=await run(()=>TAStore.byId(TAUI.state.lib.worldBooks,'0'));
    assert.deepEqual(await included(),book.entries.map(e=>String(e.id)));
    assert.ok(await run(()=>document.querySelector('[data-ref-card] [data-no-translate]').textContent==='Keeper <A>' &&
      /[1-9]\d* Token/.test(document.querySelector('[data-ref-card-tokens]').textContent) &&
      /52.*52.*[1-9]\d* Token/.test(document.querySelector('[data-ref-count]').textContent)));
    await layout(panel);
    await click('#ai-create');
    const first=await next(),{response_format,...plain}=first.body;
    assert.deepEqual(response_format,{type:'json_object'});
    assert.equal(first.body.max_completion_tokens,32768);
    assert.ok(JSON.stringify(first.body).length>350000 && JSON.stringify(first.body).length<=1200000);
    const reference=context(first).reference;
    assert.equal(reference.card.id,0);assert.deepEqual(reference.book.entries,book.entries);
    assert.equal(reference.book.scope.referenceMode,'full');
    first.res.writeHead(400);first.res.end(JSON.stringify({error:{message:'Unsupported parameter: response_format'}}));
    const fallback=await next();assert.deepEqual(fallback.body,plain);
    reply(fallback,['<analysis>Read all logs.</analysis>','[说明] <tag> Below is the result.',
      '```json','{"character":{"name":"Mira","description":"Night shift.\nMorning watch.","tags":["Sea",],},}',
      '```','结束。<标签> [注]'].join('\n'));
    const quick=await next();
    assert.deepEqual(context(quick).reference.book.entries,book.entries);
    assert.deepEqual(context(quick).quickSource.entryIds,book.entries.map(e=>e.id));
    reply(quick,{quick:{name:'Watch',replies:[{label:'Call',message:'Good morning!'}]}});
    const character=await draft('character','Mira');
    assert.equal(character.result.character.description,'Night shift.\nMorning watch.');
    assert.deepEqual(character.result.character.tags,['Sea']);
    assert.equal(character.creationInput.creationRefOptions.mode,'full');
    assert.ok(await run(()=>{
      const row=NIJANModel.history().find(r=>r.task==='create:character');
      return row.status==='validated' && row.transportNote && row.reasoning.includes('Read all logs.') &&
        !row.output.includes('Read all logs.') && !!document.querySelector('[data-create-module=quick]');
    }));
    await click('[data-draft-editor] summary');
    await input('[data-draft-instruction]','Specify the shift.');
    await click('[data-refine-draft]');
    const revise=await next(),edit=context(revise);
    assert.deepEqual(edit.reference.book.entries,book.entries);
    reply(revise,{changes:[{id:edit.targets[0].id,target:'character',fields:{description:'Dawn shift.'}}]});
    await idle();assert.equal((await draft('character','Mira')).result.character.description,'Dawn shift.');
    await click('[data-draft-editor] summary');
    await wait(()=>document.querySelector('[data-refine-reference]')?.textContent.includes('已参考 52 / 共 52 条'),'full draft references');
    await select(mode,'selected');
    assert.deepEqual(await included(),['0','last']);
    assert.ok(await run(()=>document.querySelector('[data-refine-reference]').textContent.includes('已参考 2 / 共 52 条') &&
      document.querySelector('[data-refine-reference] [data-no-translate]').textContent==='Port <B>'));
    await input('[data-draft-instruction]','Mention the two specific logs.');await click('[data-refine-draft]');
    const narrow=await next(),target=context(narrow);
    assert.deepEqual(target.reference.book.entries,[book.entries[0],book.entries.at(-1)]);
    reply(narrow,{changes:[{id:target.targets[0].id,target:'character',fields:{description:'Both logs mention dawn.'}}]});
    await idle();
    const revised=await draft('character','Mira');
    assert.equal(revised.result.character.description,'Both logs mention dawn.');
    assert.deepEqual(revised.creationInput.creationRefOptions,{bookId:0,mode:'selected',selectedIds:[0,'last']});

    // After offline salvage, a resumed draft edit still uses the original request.
    await click('[data-draft-editor] summary');await click('[data-draft-field=scenario]');
    await input('[data-draft-instruction]','Change both description and scenario.');await click('[data-refine-draft]');
    const request=await next(),draftTarget=context(request).targets[0];
    assert.ok(draftTarget.fields.includes('scenario'));
    const savedEdit={target:'character',id:draftTarget.id,fields:{description:'A keeper on the pier.'}};
    const cutEdit='{"changes":['+JSON.stringify(savedEdit)+',{"target":"character","fields":{"scenario":"cut';
    reply(request,cutEdit,'length');
    const editId=await interrupted(cutEdit);
    assert.ok(await run(s=>document.querySelector(s).textContent.includes(TAUI.t('recovery.changes',{count:1,discarded:1})),failure));
    await click(failure+rescue);
    await wait(id=>NIJANModel.history().find(row=>row.id===id)?.recovery.salvaged &&
      TAStudioDrafts.pending().some(row=>row.plan.result.character?.description==='A keeper on the pier.'),'offline edit preview',editId);
    assert.equal(requests.length,received);
    await wait((id,selector)=>NIJANModel.history().find(row=>row.id===id)?.archiveRevision &&
      document.querySelector(selector)?.dataset.continueOutput===id && !NIJANStudio.running(),
      'saved edit receipt and immediate continuation',editId,failure+more);
    await archived(editId);
    await click(details+more);
    const remaining=await next();
    assert.deepEqual(remaining.body.messages.slice(0,2),request.body.messages);
    assert.equal(remaining.body.response_format.type,'json_object');
    assert.match(remaining.body.messages[2].content,/description/);
    reply(remaining,{changes:[{...savedEdit,fields:{description:'overwrite',scenario:'Fog.'}}]});
    await wait(()=>TAStudioDrafts.pending().some(row=>row.plan.result.character?.scenario==='Fog.'),'resumed draft edit');
    const finalEdit=await draft('character','Mira');
    assert.equal(finalEdit.result.character.description,savedEdit.fields.description);
    assert.equal(finalEdit.id,revised.id);
    assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'An old keeper.');

    await click('#ai-create-new');await modules('world');
    await input('#ai-brief','Continue the lighthouse log.');
    await select(mode,'selected');await click('[data-ref-clear]');await click('[data-ref-constant]');await click('[data-ref-entry="last"]');
    await click('#ai-create');
    const original=await next();
    assert.deepEqual(context(original).reference.book.entries,[book.entries[0],book.entries.at(-1)]);
    const complete={comment:'Harbor',keys:['pier'],content:'First bell, with literal braces: { }.'};
    const anchor='A distant ship approaches', prefix='{"world":{"name":"Night","entries":['+JSON.stringify(complete)+
      ',{"comment":"Tower","content":"'+anchor;
    reply(original,prefix,'length');await interrupted(prefix);
    assert.equal(await run(()=>TAStudioDrafts.pending().length),1);
    await layout(failure,failure+more,failure+rescue);
    await click(failure+more);
    const continuation=await next(),messages=continuation.body.messages;
    assert.deepEqual(messages.slice(0,2),original.body.messages);
    assert.deepEqual(messages.slice(2).map(m=>m.role),['user']);
    assert.match(messages[2].content,/Harbor/);
    assert.ok(!messages[2].content.includes(anchor) && !messages[2].content.includes(complete.content));
    assert.deepEqual(continuation.body.response_format,{type:'json_object'});
    reply(continuation,{world:{name:'Night',entries:[{comment:'Tower',content:anchor+' the harbor.'}]}});
    const resumed=await draft('world','Night');
    assert.deepEqual(resumed.result.world.entries.map(e=>e.content),[complete.content,anchor+' the harbor.']);
    assert.equal(resumed.creationInput.creationRefOptions.mode,'selected');
    assert.deepEqual(resumed.creationInput.creationRefOptions.selectedIds,[0,'last']);

    // A second truncated reply stays recoverable from the on-device task log across a real reload.
    await click('#ai-create-new');await modules('world');
    await input('#ai-brief','Write a separate log of the dawn watch.');await click('#ai-create');
    const cut='{"world":{"name":"Dawn","entries":['+JSON.stringify(complete)+
      ',{"comment":"Pier","content":"Second bell."},{"comment":"Lost","content":"unfinished';
    reply(await next(),cut,'length');
    const id=await interrupted(cut);
    assert.equal(await run(()=>TAStudioDrafts.pending().length),2);
    assert.ok(await run(async(id,key,raw)=>{
      const read=TALibraryDB.database().transaction('creationRecords').objectStore('creationRecords').getAll();
      const rows=await new Promise((resolve,reject)=>{read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);});
      return rows.some(row=>row.id===id && row.output===raw) && !JSON.stringify(rows).includes(key);
    },id,secret,cut));
    await archived(id);
    await wait((selector,a,b)=>[a,b].every(k=>document.querySelector(selector+k+':enabled')?.offsetWidth>0),'recovery actions after reload',details,more,rescue);
    assert.equal(await run(()=>document.querySelector('[data-task-output]').textContent),cut);
    assert.ok(await run(s=>document.querySelector(s).textContent.includes(TAUI.t('recovery.entries',{count:2,discarded:1})),details));
    await layout(details,details+more,details+rescue);
    const before=requests.length;await click(details+rescue);
    const salvaged=await draft('world','Dawn');
    assert.deepEqual(salvaged.result.world.entries.map(e=>[e.comment,e.content]),[['Harbor',complete.content],['Pier','Second bell.']]);
    assert.equal(requests.length,before,'offline salvage must never bill another request');
    assert.equal(await run(()=>TAStudioDrafts.pending().length),3);

    // A provider may signal stop even when the last field is cut off. Keep new
    // fields locally and follow all six attempts from the original failed module.
    await click('#ai-create-new');await modules('character');
    await input('#ai-brief','Write a second keeper.');await click('#ai-create');
    const halfCard='{"character":{"name":"Sam","description":"Entire first field.","personality":"unfin';
    reply(await next(),halfCard,'stop');await interrupted(halfCard);
    const tags=[];
    for(let round=1;round<=6;round++){
      assert.ok(await run((s,round)=>document.querySelector(s).textContent.includes(
        TAUI.t('recovery.semantic',{count:round===1?2:3,round,max:6})),failure,round));
      await click(failure+more);
      const part=await next();
      assert.deepEqual(part.body.messages.map(m=>m.role),['system','user','user']);
      assert.equal(part.body.response_format.type,'json_object');
      assert.match(part.body.messages[2].content,/description/);
      assert.doesNotMatch(part.body.messages[2].content,/Entire first field|unfin/);
      tags.push('watch '+round);
      reply(part,'{"character":{"tags":["watch '+round+'"],"personality":"unfin','length');
      const latest=await interrupted({character:{name:'Sam',description:'Entire first field.',tags}},round===6);
      assert.equal(await run(()=>document.querySelector('[data-batch-issue=character] [data-continue-output]')?.dataset.continueOutput),latest);
    }
    assert.ok(await run(s=>document.querySelector(s).textContent.includes(TAUI.t('recovery.fields',{count:3,discarded:1})) &&
      document.querySelector(s).textContent.includes(TAUI.t('recovery.limit',{round:6,max:6})),failure));
    await click(failure+rescue);
    const partial=await draft('character','Sam');
    assert.equal(partial.result.character.description,'Entire first field.');
    assert.deepEqual(partial.result.character.tags,tags);
    assert.equal(partial.result.character.personality,undefined);
    assert.equal(requests.length,received);

    // The same large window works for paired review. Only the first cited suggestion is complete.
    await click('[data-mode=pair]');
    await select('[data-pair-card]','0');await select('[data-pair-book]','0');
    // Read the complete book, but revise just two fields in a single response.
    await click('[data-pair-scope] > summary');await click('[data-pair-limit]');
    await click('[data-pair-field=description]');await click('[data-pair-field=scenario]');
    await input('[data-pair-note]','Check the keeper against the whole log.');
    await click('[data-pair-action=revise]');
    const pair=await next();
    assert.deepEqual(context(pair).writeScope,{cardFields:['description','scenario'],entryIds:[],allowAddEntries:false});
    assert.doesNotMatch(pair.body.messages[0].content,/pair-review:plan/);
    assert.equal(context(pair).book.entries.length,52);
    assert.ok(JSON.stringify(pair.body).length>350000);
    const suggestion={title:'Keeper duty',advice:'Mention the duty.',
      sources:[{target:'character',id:'0',field:'description',quote:'old keeper'}],
      changes:[{target:'character',id:0,field:'description',value:'An old keeper on watch.'}]};
    const report='{"summary":"Keep the watch.","suggestions":['+JSON.stringify(suggestion)+',{"title":"Later';
    reply(pair,report,'length');await interrupted(report);
    assert.ok(await run(s=>document.querySelector(s).textContent.includes(TAUI.t('recovery.advice',{count:1,discarded:1})),failure));
    await click(failure+rescue);
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-plan] [data-pair-kind=set]'),'rescued paired suggestion');
    assert.equal(await run(()=>document.querySelectorAll('[data-plan] [data-pair-kind]').length),1);
    await click(failure+more);
    const nextPair=await next();
    assert.deepEqual(nextPair.body.messages.slice(0,2),pair.body.messages);
    assert.match(nextPair.body.messages[2].content,/character:0:description/);
    assert.doesNotMatch(nextPair.body.messages[2].content,/An old keeper on watch/);
    reply(nextPair,{summary:'Rest',suggestions:[{...suggestion,title:'Evening watch',
      changes:[...suggestion.changes,{target:'character',id:'0',field:'scenario',value:'The bell rings.'}]}]});
    await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-plan] [data-pair-kind=set]').length===2,
      'one merged pair preview with two different fields');
    assert.equal(await run(()=>document.querySelectorAll('[data-plan]:has([data-pair-kind=set])').length),1);
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,'0').description),'An old keeper.');
    assert.deepEqual(await run(()=>TAStore.byId(TAUI.state.lib.worldBooks,'0')),book);
    assert.deepEqual(await run(()=>[TAUI.state.lib.characters.length,TAUI.state.lib.worldBooks.length]),[1,1]);

    // Device-only request data must not enter the portable work state or break backup normalization.
    const backup=await run(async key=>{
      const {state}=await TALibraryDB.workingState(true);
      const {records,drafts}=TAWorkBackup.normalize(state);
      return {
        unsafe:JSON.stringify(state).includes(key) || records.some(row=>row.recovery || row.task==='pair-review'),
        hasCut:records.some(row=>row.output.includes('unfinished')),
        options:drafts.find(({plan})=>plan.result.world?.name==='Night').plan.creationInput.creationRefOptions,
        count:drafts.length,
      };
    },secret);
    assert.deepEqual(backup,{unsafe:false,hasCut:true,options:resumed.creationInput.creationRefOptions,count:4});
    await archived(id);
    assert.equal(await run(()=>document.querySelector('[data-task-output]').textContent),cut);
    assert.ok(await run(s=>!document.querySelector(s+':enabled'),details+rescue),'salvaged output must not create duplicate drafts after a refresh');
    assert.ok(await run(s=>!!document.querySelector(s+':enabled'),details+more),'offline preview keeps semantic continuation available after reload');
    assert.equal(await run(()=>TAStudioDrafts.pending().length),4);

    // A newly written book does not replace the explicit external references for quick replies.
    await click('[data-mode=create]');await click('#ai-create-new');await modules('world','quick');
    await select('#ai-book-pick','0');await select(mode,'selected');
    await click('[data-ref-clear]');await click('[data-ref-constant]');await click('[data-ref-entry="last"]');
    await input('#ai-brief','Write a fleet guide and its replies.');await click('#ai-create');
    const peer={name:'Fleet',entries:[{comment:'Ship',content:'Ready to sail.'}]};
    reply(await next(),{world:peer});
    const companion=await next(),batch=context(companion);
    assert.deepEqual(batch.created.world,peer);
    assert.equal(batch.reference.book.id,0);
    assert.deepEqual(batch.reference.book.entries,[book.entries[0],book.entries.at(-1)]);
    assert.deepEqual(batch.quickSource.entryIds,[0,'last']);
    reply(companion,{quick:{name:'Departure',replies:[{label:'Leave',message:'Sail away!'}]}});
    await idle();assert.equal(await run(()=>NIJANModel.history().at(-1).status),'validated');

    // C07: cancel an auxiliary continuation after the first SSE delta. A
    // restarted renderer must still have the same usable prefix, with no link.
    await click('#ai-create-new');await modules('memory');
    await input('#ai-brief','Write the log at sunrise.');await click('#ai-create');
    const memory='{"memory":{"html":"<p>原稿';
    reply(await next(),memory,'length');
    const resume='[data-batch-issue=memory] [data-continue-output]';
    await wait(s=>!!document.querySelector(s+':enabled'),'incomplete memory',resume);
    const anchorId=await run(()=>NIJANModel.history().at(-1).id);
    await click(resume);
    const stopped=await next();
    stopped.res.setHeader('Content-Type','text/event-stream');
    stopped.res.write('data: '+JSON.stringify({choices:[{delta:{content:'新片段'}}]})+'\n\n');
    await wait(()=>NIJANModel.history().at(-1).output==='新片段','visible partial continuation');
    await click('#ai-stop');
    await wait(async id=>{
      if(NIJANModel.history().at(-1).status!=='cancelled')return false;
      const read=TALibraryDB.database().transaction('creationRecords').objectStore('creationRecords').get(id);
      const row=await new Promise((ok,fail)=>{read.onsuccess=()=>ok(read.result);read.onerror=()=>fail(read.error);});
      return row && !row.continuationClaim && !row.recovery.nextId && !row.recovery.delivered;
    },'cancelled continuation released',anchorId);
    await archived(anchorId);
    await wait((s,text)=>!!document.querySelector(s+':enabled') &&
      document.querySelector('[data-task-output]')?.textContent===text,'original prefix after cancellation',details+more,memory);

    // C07: abort the actual IndexedDB handoff after the parent's put has
    // been queued. Neither the link nor the claim may survive this failure.
    assert.deepEqual(await run(async id=>{
      const db=TALibraryDB.database(),parent=NIJANModel.history().find(row=>row.id===id);
      const child={...structuredClone(parent),id:crypto.randomUUID(),output:parent.output+'·未落库'};
      child.recovery.round++;
      const finish=await TACreationRecords.reserve(parent);
      const put=IDBObjectStore.prototype.put;
      let aborted=false,rejected=false;
      try{
        IDBObjectStore.prototype.put=function(row,...args){
          const result=put.call(this,row,...args);
          if(this.name==='creationRecords' && row?.id===child.id){aborted=true;this.transaction.abort();}
          return result;
        };
        try{await finish(child);}catch{rejected=true;}
      }finally{IDBObjectStore.prototype.put=put;}
      const all=db.transaction('creationRecords').objectStore('creationRecords').getAll();
      const rows=await new Promise((ok,fail)=>{all.onsuccess=()=>ok(all.result);all.onerror=()=>fail(all.error);});
      const prefix=rows.find(row=>row.id===id);
      return [aborted,rejected,!!prefix.continuationClaim,!!prefix.recovery.nextId,!!parent.recovery.nextId,
        !!child.recovery,rows.some(row=>row.id===child.id),prefix.output];
    },anchorId),[true,true,false,false,false,false,false,memory]);

    // C08: the peer runs the production app against the very same IndexedDB.
    // Its mocked transport counts any attempt that escaped the reservation.
    const {BrowserWindow}=require('electron');
    const peerWindow=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,
      contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    peerWindow.webContents.on('console-message',({level,message})=>{if(level==='error')violations.push(message);});
    const other=(fn,...args)=>peerWindow.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    async function blocked(id){
      const result=await other(async id=>{
        const row=NIJANModel.history().find(row=>row.id===id);
        if(!row || row.recovery.nextId || row.recovery.delivered)return 'missing stale snapshot';
        try{await NIJANModel.continueOutput(row);return 'unexpected success';}
        catch(error){return [error.code,window.sent,error.message];}
      },id);
      assert.deepEqual(result,['continuation-conflict',0,'续写记录已变化或正由其他窗口使用。请刷新后重试。']);
    }
    try{
      await peerWindow.loadFile(require('node:path').join(__dirname,'..','studio.html'));
      await waitForWorkbench(other,'studio');
      await other(async()=>{
        await NIJANModel.ready;
        window.sent=0;
        window.fetch=async()=>{window.sent++;throw Error('unexpected duplicate continuation');};
      });
      // Even when the prefix and round match, a stale revision cannot spend a request.
      assert.ok(await run(async id=>{
        const record=NIJANModel.history().find(row=>row.id===id),before=record.archiveRevision;
        await TACreationRecords.save(record);
        return record.archiveRevision!==before && NIJANModel.history().includes(record);
      },anchorId),'saving a revision keeps the current recovery controls attached');
      await blocked(anchorId);
      await other(()=>TACreationRecords.load(TALibraryDB.database()));
      const startCount=requests.length;
      await click(details+more);
      const firstResume=await next();
      assert.equal(firstResume.body.messages[2].content,memory);
      await blocked(anchorId);
      reply(firstResume,'·第一轮','length');
      await wait(id=>!NIJANStudio.running() && !!NIJANModel.history().find(row=>row.id===id)?.recovery.nextId,
        'atomic handoff',anchorId);
      const nextId=await run(id=>NIJANModel.history().find(row=>row.id===id).recovery.nextId,anchorId);
      await blocked(anchorId);
      await other(async id=>{
        const stale=NIJANModel.history().find(row=>row.id===id);
        stale.recovery.salvaged=true;
        await TACreationRecords.save(stale);
        await TACreationRecords.load(TALibraryDB.database());
      },anchorId);
      assert.deepEqual(await other((id,next)=>{
        const row=NIJANModel.history().find(row=>row.id===id),successor=NIJANModel.history().find(row=>row.id===next);
        return [row.recovery.nextId,!!row.recovery.salvaged,successor.recovery.round,successor.output];
      },anchorId,nextId),[nextId,false,1,memory+'·第一轮']);
      await archived(nextId);
      await wait(s=>!!document.querySelector(s+':enabled'),'second round after reload',details+more);
      await click(details+more);
      const secondResume=await next();
      assert.equal(secondResume.body.messages[2].content,memory+'·第一轮');
      await blocked(nextId);
      reply(secondResume,'·第二轮</p>"}}');
      await wait(id=>!NIJANStudio.running() && NIJANModel.history().find(row=>row.id===id)?.recovery.delivered &&
        !!document.querySelector('[data-create-module=memory]'),'session-only delivery receipt',nextId);
      await blocked(nextId);
      await other(()=>TACreationRecords.load(TALibraryDB.database()));
      assert.deepEqual(await other(id=>{
        const row=NIJANModel.history().find(row=>row.id===id);
        return [row.recovery.delivered,!!row.recovery.nextId,window.sent];
      },nextId),[true,false,0]);
      assert.equal(requests.length-startCount,2,'only the owner issued the two continuation requests');

      // The same claim protects a semantic request after an offline preview.
      await archived(id);await click(details+more);
      const semantic=await next();
      await blocked(id);
      assert.equal(semantic.body.response_format.type,'json_object');
      assert.deepEqual(semantic.body.messages.map(m=>m.role),['system','user','user']);
      reply(semantic,{world:{name:'Dawn',entries:[{comment:'Lost',content:'Last bell.'}]}});
      await wait(id=>!NIJANStudio.running() && !!NIJANModel.history().find(row=>row.id===id).recovery.nextId,
        'semantic handoff',id);
      await blocked(id);
      assert.deepEqual(await run(async id=>{
        const rows=NIJANModel.history(),child=rows.find(row=>row.id===rows.find(r=>r.id===id).recovery.nextId);
        const plan=TAStudioDrafts.pending().find(row=>row.plan.sourceKey===child.sourceKey)?.plan;
        return [child.sourceKey===await TACreationRecords.sourceKey(child.output),plan?.result.world.entries.map(e=>e.comment),
          plan?.id,plan?.operations[0].value.entries[0].id,TAStudioDrafts.pending().filter(r=>r.plan.result.world?.name==='Dawn').length];
      },id),[true,['Harbor','Pier','Lost'],salvaged.id,salvaged.operations[0].value.entries[0].id,1]);
    }finally{peerWindow.destroy();}

    // Ordinary edit recovery is a selectable preview until the author opts in.
    await run(()=>NIJANStudio.openFor({kind:'character',cardId:'0',fields:['description','scenario']}));
    await input('#ai-instruction','Update the watch and scene.');await click('#ai-revise');
    const selected=await next();
    const amendment={target:'character',id:'0',fields:{description:'New watch.'}};
    const cutAmendment='{"changes":['+JSON.stringify(amendment)+',{"id":';
    reply(selected,cutAmendment,'length');await interrupted(cutAmendment);
    await click(failure+rescue);
    await wait(()=>[...document.querySelectorAll('[data-plan]')].some(el=>el.textContent.includes('New watch.') &&
      el.querySelector('[data-operation]:checked:enabled') && el.querySelector('[data-apply]:enabled')),'selectable edit preview');
    await click(failure+more);
    const rest=await next();
    assert.deepEqual(rest.body.messages.slice(0,2),selected.body.messages);
    reply(rest,{changes:[{...amendment,fields:{scenario:'Past midnight.'}}]});
    await wait(()=>!NIJANStudio.running() && [...document.querySelectorAll('[data-plan]')].some(el=>
      el.textContent.includes('New watch.') && el.textContent.includes('Past midnight.') &&
      el.querySelectorAll('[data-operation]:checked:enabled').length===2),'completed edit preview');
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,0).description),'An old keeper.');
    assert.equal(requests.length,received);assert.deepEqual(unexpected,[]);assert.deepEqual(external,[]);assert.deepEqual(violations,[]);
    console.log('Creation recovery: 52 full references, quick and edit, JSON fallback and repair, continued and offline drafts. 430/1280px. External requests: 0. CSP errors: 0.');
  } finally {
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
