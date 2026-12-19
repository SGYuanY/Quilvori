'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

suite('v190-iterative-review',async({win,open,run,wait,click,input,file})=>{
  const requests=[],external=[],csp=[],unexpected=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    if(req.method==='GET' && req.url==='/v1/models'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({data:[{id:'iterative-test',context_length:1048576,max_completion_tokens:32768}]}));return;
    }
    if(req.method!=='POST' || req.url!=='/v1/chat/completions'){
      unexpected.push(req.method+' '+req.url);res.writeHead(404);res.end();return;
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const {messages}=JSON.parse(Buffer.concat(chunks).toString());
    requests.push({res,messages,context:JSON.parse(messages[1].content)});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port,api=win.webContents.debugger;
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url) && new URL(url).origin!==base;
    if(outside)external.push(url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({message})=>{if(/content.security.policy|violates.*directive/i.test(message))csp.push(message);});
  let received=0;
  async function next(){
    await poll(()=>requests.length>received,'loopback request '+(received+1));
    return requests[received++];
  }
  function answer({res},output,finish_reason='stop'){
    const content=typeof output==='string'?output:JSON.stringify(output);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content},finish_reason}]}));
  }
  const idle=()=>wait(()=>!NIJANStudio.running(),'studio ready');
  const visible=selector=>wait(s=>document.querySelector(s)?.offsetWidth>0,selector,selector);
  const select=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  async function reload(){
    const loaded=once(win.webContents,'did-finish-load');
    win.webContents.reload();await loaded;await waitForWorkbench(run,'studio');
  }
  async function layout(...selectors){
    for(const width of [430,1280]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const sizes=await run(list=>list.map(s=>{
        const el=document.querySelector(s);
        return [s,el.clientWidth,el.scrollWidth,el.getBoundingClientRect().right];
      }),['html','#stage',...selectors]);
      assert.ok(sizes.every(([,client,scroll,right])=>client>0 && scroll<=client+1 && right<=width+1),width+'px '+JSON.stringify(sizes));
    }
  }
  const card='[data-create-module=character] ',world='[data-create-module=world] ';
  const draft=kind=>run(kind=>TAStudioDrafts.pending().find(row=>row.plan.task==='create:'+kind).plan,kind);
  const work=plan=>plan.operations[0].value;
  const originals=()=>run(()=>{
    const card=TAStore.byId(TAUI.state.lib.characters,'0'),book=TAStore.byId(TAUI.state.lib.worldBooks,'0');
    return [card.description,card.personality,card.tags,book.entries];
  });
  const change=async title=>{
    const key=await run(title=>[...document.querySelectorAll('.ai-change')].find(el=>
      el.querySelector('.ws-change-heading').textContent.includes(title))?.querySelector('[data-operation]').dataset.operation,title);
    assert.ok(key,title);
    return '.ai-change:has([data-operation="'+key+'"]) ';
  };
  const revise=(title,target,field,quote,value)=>({title,advice:'Check '+title,
    sources:[{target,id:'0',field,quote}],changes:[{target,id:0,field,value}]});
  const report=(...suggestions)=>({summary:'Review the crossing.',suggestions});
  const entry=(comment,content)=>({comment,content,keys:[comment.toLowerCase()]});
  async function rerun(section,output){
    await click(section+'[data-rerun-module]');await click(section+'[data-start-module-rerun]');
    const req=await next();answer(req,output);await idle();return req.context;
  }
  async function append(topic){
    await click(world+'[data-append-world]');
    await input(world+'[data-append-topic]',topic);await input(world+'[data-append-count]','3');
    if(topic)await layout(world,world+'[data-append-topic]',world+'[data-start-append]');
    await click(world+'[data-start-append]');return next();
  }
  async function countEntries(n){
    await wait(n=>!NIJANStudio.running() && TAStudioDrafts.pending().some(row=>
      row.plan.operations[0].value.entries?.length===n) && !!document.querySelector('[data-append-world]:enabled'),
      n+' durable entries',n);
    return draft('world');
  }
  try{
    await open('studio');api.attach('1.3');
    await run(async base=>{
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:base+'/v1',key:'loopback-only',model:'iterative-test',protocol:'chat'});
      await NIJANModel.flushCredentials();TAI18n.save({lang:'zh'});
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Pilot',description:'A ferry\r\n   runs\tat\u00a0noon.',personality:'Quiet.',tags:['tea','house'],embeddedBookId:'0'}];
      lib.worldBooks=[{id:0,name:'Tides',entries:[
        {id:0,comment:'Ferry',keys:['ferry'],content:'Departs at dusk.',stUid:0},
        {id:'beacon',comment:'Beacon',keys:['North Quay'],content:'Historic tower.',stUid:1}]}];
      lib.dialogueTests=[{id:'crossing',bookId:'0',name:'Route',dialogue:'I board a ferry.',budget:400,scanDepth:2,recursion:true,
        expectations:[{id:0,name:'Ferry',active:true},{id:'beacon',name:'Beacon',active:false}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.go('studio');
    },base);
    const before=await originals(),first=revise('Schedule','character','description','ferry runs at noon.','Departs at dusk.'),
      second=revise('Temperament','character','personality','Quiet.','Soft-spoken.'),
      third=revise('Port','entry','content','at dusk.','Last boat at dusk.');
    await click('[data-mode=pair]');await select('[data-pair-card]','0');await select('[data-pair-book]','0');
    await input('[data-pair-note]','Align the crossing times.');await click('[data-pair-action=revise]');
    answer(await next(),report(first,second,third,revise('Invalid','character','tags','tea house',['Wrong'])));
    await idle();
    assert.ok(await run(()=>document.querySelectorAll('.pair-advice').length===3 &&
      document.querySelector('[data-pair-omitted]')?.textContent.includes(TAUI.t('pair.badQuote'))));
    await click((await change(first.title))+'[data-apply-one]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).description==='Departs at dusk.','first suggestion applied');
    const kept=await change(second.title);
    await click(kept+'[data-operation]');await click('[data-pair-lock="1"]');
    await reload();await visible('[data-pair-lock="1"][aria-pressed=true]');
    await click('[data-pair-rewrite="2"]');await input('[data-pair-rewrite-note="2"]','Mention the hour.');
    await layout('[data-plan]','[data-pair-report]','[data-pair-rewrite-note="2"]');
    await click('[data-pair-rewrite-send="2"]');
    const one=await next();
    assert.equal(one.context.followUpInstruction,'Mention the hour.');
    assert.deepEqual(one.context.card,{id:0});
    assert.deepEqual(one.context.book.entries,[{id:0,content:before[3][0].content}]);
    assert.equal(one.context.rewrite.title,third.title);
    const rewritten=revise('Departure time','entry','content','at dusk.','Departs at six.');
    answer(one,report(rewritten));await idle();
    assert.ok(await run(s=>document.querySelector('.ai-change.applied')?.textContent.includes('Schedule') &&
      !document.querySelector(s+'[data-operation]').checked && !!document.querySelector('[data-pair-lock="1"][aria-pressed=true]') &&
      document.querySelectorAll('.pair-advice').length===3 && document.querySelector('[data-pair-report]').textContent.includes('Departure time'),kept));

    // A full follow-up must use the live manuscript and reject the conflicting locked edit.
    await input('[data-pair-followup]','Include the landing stage.');await click('[data-pair-refine]');
    const follow=await next();
    assert.equal(follow.context.card.description,first.changes[0].value);
    assert.equal(follow.context.previousProposal.suggestions[1].locked,true);
    const extra={title:'Landing stage',advice:'Add a quay.',sources:third.sources,addEntries:[entry('Dock','Old stone dock.')]};
    answer(follow,report(revise('Conflict','character','personality','Quiet.','Loud.'),rewritten,extra));await idle();
    assert.equal(await run(()=>document.querySelectorAll('[data-plan]').length),1);
    assert.ok(await run(s=>document.querySelector(s).textContent.includes('Soft-spoken.') &&
      !document.querySelector(s+'[data-operation]').checked && !document.querySelector('[data-plan]').textContent.includes('Loud.'),kept));
    const content=await change(rewritten.title),edit='[data-edit-operation]',save='[data-save-operation]';
    await click('[data-dialogue-proposal] summary');await visible('[data-dialogue-proposal] [data-verdict=pass]');
    await click(content+edit);
    await layout(content,content+'[data-op-field=content]');
    await input(content+'[data-op-field=content]','   ');await click(content+save);
    await visible(content+'[data-op-field=content]');
    await input(content+'[data-op-field=content]','North Quay at six.');await click(content+save);
    await visible('[data-dialogue-proposal][open] [data-verdict=fail]');
    await click(content+'[data-apply-one]');
    await wait(()=>TAStore.byId(TAStore.byId(TAUI.state.lib.worldBooks,0).entries,'0').content==='North Quay at six.','hand-edited entry applied');
    const addition=await change(extra.title);
    await click(addition+edit);await click(addition+'[data-add-op-item=secondaryKeys]');
    const values={comment:'Pier',content:'Meet at the pier.',keys:'wharf',secondaryKeys:'dawn'};
    for(const [field,value] of Object.entries(values))await input(addition+'[data-op-field='+field+']',value);
    await click(addition+save);await click(kept+'[data-operation]');await click('[data-plan] [data-apply]');
    await wait(()=>TAStore.byId(TAUI.state.lib.worldBooks,'0').entries.length===3,'adopt checked edits');
    const adopted=await originals(),{comment,content:body,keys,secondaryKeys}=adopted[3].at(-1);
    assert.equal(adopted[1],'Soft-spoken.');
    assert.deepEqual([comment,body,keys,secondaryKeys],[values.comment,values.content,[values.keys],[values.secondaryKeys]]);
    for(const remaining of [2,1,0]){
      await click('#ai-undo');
      await wait(n=>document.querySelectorAll('.ai-change.applied').length===n,'undo down to '+remaining,remaining);
    }
    assert.deepEqual(await originals(),before);
    assert.equal(requests.length,received);

    await click('[data-discard]');await click('[data-pair-action=advice]');
    answer(await next(),report({...first,changes:[]},{...second,changes:[]}));await idle();
    await click('[data-pair-advice="0"]');await click('[data-pair-lock="0"]');await click('[data-pair-rewrite="1"]');
    await input('[data-pair-rewrite-note="1"]','Be concise.');await click('[data-pair-rewrite-send="1"]');
    const advice=await next();assert.equal(advice.context.intent,'advice');
    answer(advice,report({...second,changes:[],title:'Quieter'}));await idle();
    assert.ok(await run(()=>!document.querySelector('[data-pair-advice="0"]').checked &&
      !!document.querySelector('[data-pair-lock="0"][aria-pressed=true]') &&
      document.querySelector('[data-pair-report]').textContent.includes('Quieter') && !document.querySelector('[data-operation]')));

    await run(()=>NIJANStudio.openFor({kind:'character',cardId:'0',fields:['tags']}));
    assert.ok(await run(()=>document.querySelector('[data-pair-card]').value==='0' && document.querySelector('[data-precise-editor]').open));
    await input('#ai-instruction','Suggest a tag.');await click('#ai-revise');
    answer(await next(),{changes:[{target:'character',id:0,fields:{tags:['morning']}}]});await idle();
    await click(edit);await input('[data-op-field=tags]','tea, house');await click('[data-add-op-item=tags]');
    await run(()=>{const next=document.querySelectorAll('[data-op-field=tags]')[1];
      next.value='night';next.dispatchEvent(new Event('input',{bubbles:true}));});
    await click(save);await click('[data-apply-one]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).tags[1]==='night','manual edit of string array');
    assert.deepEqual((await originals())[2],['tea, house','night']);
    await click('#ai-undo');await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).tags[0]==='tea','restored array');
    assert.deepEqual(await originals(),before);
    await click('[data-discard]');

    await click('[data-mode=create]');await input('#ai-brief','Invent a harbor and its keeper.');
    await select('#ai-book-pick','0');await select('[data-ref-book-mode]','selected');
    await click('[data-ref-clear]');await click('[data-ref-entry="0"]');await click('#ai-create');
    const character={name:'Aster',first_mes:'Welcome <pilot>!\n  Keep the bell.',personality:'Quiet.',description:'Keeper.'};
    const entries=[entry('Tower','Signal at dawn.'),entry('Crew','Day shift.'),entry('Omit','Temporary.')];
    answer(await next(),{character});answer(await next(),{world:{name:'Harbor',entries}});await countEntries(3);
    // Imported legacy drafts may have a numeric zero ID and unknown extension fields.
    const protectedRow=await run(async()=>{
      const plan=structuredClone(TAStudioDrafts.pending().find(row=>row.plan.task==='create:world').plan);
      const row=plan.operations[0].value.entries[0];
      Object.assign(row,{id:0,stExtensions:{custom:'untouched'}});
      await TAStudioDrafts.keep(plan,true);NIJANStudio.refreshSavedDrafts();TAUI.renderStage();return row;
    });
    await click(card+'[data-lock-field=first_mes]');await visible(card+'[data-lock-field=first_mes][aria-pressed=true]');
    await click(world+'[data-lock-entry="0"]');await visible(world+'[data-lock-entry="0"][aria-pressed=true]');
    await reload();await visible(card+'[data-lock-field=first_mes][aria-pressed=true]');await visible(world+'[data-lock-entry="0"][aria-pressed=true]');
    assert.ok(await run(()=>!document.querySelector('[data-remove-entry="0"]:enabled,[data-rewrite-entry="0"]:enabled')));
    // A single model response can supply both modules, including attempts
    // to drop a retained entry and change text in a retained field.
    await click('#ai-create');
    const whole=await next();
    assert.deepEqual(whole.context.lockedFields,['first_mes']);
    assert.deepEqual(whole.context.lockedEntryIds.map(String),['0']);
    answer(whole,{character:{...character,first_mes:'Overwritten.',personality:'Thoughtful.'},
      world:{name:'Harbor',entries:entries.slice(1)}});
    await idle();
    const both=work(await draft('character'));
    assert.equal(both.first_mes,character.first_mes);
    assert.equal(both.personality,'Thoughtful.');
    assert.deepEqual(work(await draft('world')).entries[0],protectedRow);
    const cardContext=await rerun(card,{character:{...character,first_mes:'Lost.',personality:'Bold.'}});
    assert.deepEqual(cardContext.lockedFields,['first_mes']);
    const keeper=await draft('character');
    for(const value of [keeper.result.character,work(keeper)])assert.deepEqual([value.first_mes,value.personality],[character.first_mes,'Bold.']);
    const bookContext=await rerun(world,{world:{name:'Harbor',entries:[entry('Crew','Night shift.'),entry('Tower','Lost.'),entries[2]]}});
    assert.deepEqual(bookContext.lockedEntryIds.map(String),['0']);
    const book=await draft('world'),rows=work(book).entries;
    assert.deepEqual(rows[0],protectedRow);assert.equal(rows[1].content,'Night shift.');
    assert.deepEqual(book.result.world.entries.map(row=>row.content),rows.map(row=>row.content));
    await click(card+'[data-rewrite-field=personality]');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-draft-editor][open] [data-draft-field]:checked')].map(el=>el.dataset.draftField)),['personality']);
    await input(card+'[data-draft-instruction]','Make her wry.');await click(card+'[data-refine-draft]');
    const single=await next();assert.deepEqual(single.context.targets[0].fields,['personality']);
    answer(single,{changes:[{target:'character',id:work(keeper).id,fields:{personality:'Wry.'}}]});await idle();
    assert.equal(work(await draft('character')).personality,'Wry.');
    await click(world+'[data-rewrite-entry="'+rows[1].id+'"]');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-draft-editor][open] [data-draft-entry]:checked')].map(el=>el.dataset.draftEntry)),[String(rows[1].id)]);
    await input(world+'[data-draft-instruction]','Specify shift.');await click(world+'[data-refine-draft]');
    const refine=await next();assert.deepEqual(refine.context.targets.map(t=>t.id),[rows[1].id]);
    answer(refine,{changes:[{target:'entry',id:rows[1].id,fields:{content:'Midnight shift.'}}]});await idle();
    assert.equal(work(await draft('world')).entries[1].content,'Midnight shift.');
    await click(world+'[data-remove-entry="'+rows[2].id+'"]');
    const initial=await countEntries(2);
    assert.deepEqual(work(initial).entries,[protectedRow,{...rows[1],content:'Midnight shift.'}]);
    // A different window saves a newer draft while the provider is still writing.
    const late=await append('');
    const newer=await run(async()=>{
      const plan=structuredClone(TAStudioDrafts.pending().find(row=>row.plan.task==='create:world').plan);
      plan.operations[0].value.description='Newer local description.';
      await TAStudioDrafts.keep(plan,true);return plan;
    });
    answer(late,{world:{name:'Harbor',entries:[entry('Stale','Do not append.')]}});await idle();
    assert.ok(await run(()=>document.querySelector('#ai-status').textContent.includes(TAUI.t('草稿已在另一窗口更新，请重新打开。'))));
    assert.deepEqual(await draft('world'),newer);
    await run(()=>{NIJANStudio.refreshSavedDrafts();TAUI.renderStage();});
    const current=await countEntries(2),old=work(current);
    // Keep the existing selection, but make its source exceed the default 350k request limit.
    await run(async()=>{
      await NIJANModel.listModels();await NIJANModel.flushCredentials();
      const lib=structuredClone(TAUI.state.lib);
      TAStore.byId(TAStore.byId(lib.worldBooks,'0').entries,'0').content='Harbor history. '.repeat(23000);
      await TAUI.commitLibrary(lib);TAUI.renderStage();
    });
    const request=await append('New districts.');
    assert.equal(request.context.instruction,'New districts.');
    assert.equal(request.context.append.count,3);
    assert.deepEqual(request.context.append.existing.map(({comment,keys})=>[comment,keys]),old.entries.map(e=>[e.comment,e.keys]));
    assert.deepEqual(request.context.reference.book.entries.map(e=>e.id),[0]);
    assert.ok(request.context.reference.book.entries[0].content.length>350000);
    assert.doesNotMatch(JSON.stringify(request.context),/Signal at dawn|Midnight shift|untouched/);
    const batch=[entry('Market','Open on Fridays.'),entry('Bridge','Stone arches.'),entry('Bank','The riverbank.')];
    answer(request,{world:{name:'New title',entries:batch}});
    const expanded=await countEntries(5),merged=work(expanded);
    assert.deepEqual([expanded.batchId,merged.id,merged.name],[current.batchId,old.id,old.name]);
    assert.deepEqual(merged.entries.slice(0,2),old.entries);
    assert.deepEqual(merged.entries.slice(2).map(row=>row.content),batch.map(row=>row.content));
    assert.deepEqual(expanded.lockedEntryIds.map(String),['0']);
    assert.deepEqual(expanded.creationInput.creationRefOptions,{bookId:0,mode:'selected',selectedIds:[0]});
    assert.ok(old.creationRecordKeys.length && old.creationRecordKeys.every(key=>merged.creationRecordKeys.includes(key)));
    assert.ok(merged.creationRecordKeys.length>old.creationRecordKeys.length);

    // A truncated extension must resume in place. A second can be salvaged offline after restart.
    const failure='[data-failed-recovery] ',more=await append('');
    const prefix='{"world":{"name":"Harbor","entries":[{"comment":"Gate","content":"West';
    answer(more,prefix,'length');await idle();
    assert.deepEqual(work(await draft('world')),merged);
    await click(failure+'[data-continue-output]');
    const continued=await next();assert.equal(continued.messages[2].content,prefix);
    answer(continued,' gate."},{"comment":"Temple","content":"Quiet."},{"comment":"Street","content":"Narrow."}]}}');
    const resumed=work(await countEntries(8));assert.deepEqual(resumed.entries.slice(0,5),merged.entries);
    const cut='{"world":{"name":"Harbor","entries":[{"comment":"Inn","content":"Busy."},{"comment":"Lost","content":"unfinished';
    answer(await append(''),cut,'length');await idle();
    const id=await run(()=>NIJANModel.history().at(-1).id);
    await reload();await click('.ai-task-log > summary');await visible('#ai-task-select');await select('#ai-task-select',id);
    const rescue='[data-task-recovery] [data-salvage-output]:enabled';
    await visible(rescue);await click(rescue);
    const salvaged=await countEntries(9),finished=work(salvaged);
    assert.deepEqual(finished.entries.slice(0,8),resumed.entries);assert.equal(finished.entries.at(-1).comment,'Inn');
    assert.equal(salvaged.batchId,current.batchId);assert.equal(finished.id,old.id);
    assert.equal(await run(()=>TAStudioDrafts.pending().length),2);
    assert.equal(requests.length,received,'offline salvage sent an additional request');

    // Exercise portable backup replacement as well as IndexedDB rehydration.
    const backup=await run(async()=>{const {library,state}=await TALibraryDB.workingState(true);return TAFormats.backupOf(library,state);});
    await run(()=>TAUI.go('backup'));await file(backup);await click('#load-backup');await visible('#modal-root [data-act=replace]');
    await click('#modal-root [data-act=replace]');
    await wait(()=>!document.querySelector('#app').inert && !document.querySelector('#modal-root [data-act=replace]') &&
      [...document.querySelectorAll('.toast-message')].some(el=>/还原|合并|替换/.test(el.textContent)),'portable backup restored');
    await run(()=>TAUI.go('studio'));await click('[data-mode=create]');
    await visible(card+'[data-lock-field=first_mes][aria-pressed=true]');await visible(world+'[data-lock-entry="0"][aria-pressed=true]');
    assert.deepEqual((await draft('character')).lockedFields,['first_mes']);
    assert.deepEqual((await draft('world')).lockedEntryIds.map(String),['0']);
    assert.deepEqual(work(await draft('world')),finished);
    await click('[data-adopt-bundle]');
    await wait(()=>TAStudioDrafts.pending().length===0,'adopt both drafts');
    assert.ok(await run((cardId,bookId,greeting)=>{
      const keeper=TAStore.byId(TAUI.state.lib.characters,cardId);
      return TAStore.sameId(keeper.embeddedBookId,bookId) && keeper.first_mes===greeting && keeper.personality==='Wry.';
    },work(keeper).id,old.id,character.first_mes));
    const adoptedBook=()=>run(id=>TAStore.byId(TAUI.state.lib.worldBooks,id),old.id);
    assert.deepEqual((await adoptedBook()).entries,finished.entries);
    await click('#ai-undo');await countEntries(9);
    await click(world+'[data-apply]');await wait(()=>TAStudioDrafts.pending().length===1,'adopt only the expanded book');
    assert.deepEqual((await adoptedBook()).entries,finished.entries);
    assert.equal(requests.length,received);assert.deepEqual(unexpected,[]);assert.deepEqual(external,[]);assert.deepEqual(csp,[]);
    console.log('Iterative review: scoped rewrites, hand edits, dialogue preview, undo, durable locks, appended and rescued drafts, bundle and book adoption. 430/1280px. External requests: 0. CSP errors: 0.');
  }finally{
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
