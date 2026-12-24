'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('studio-refinement',async({win,open,run,wait,click,input})=>{
  const requests=[],responses=[],external=[],violations=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    if(req.method!=='POST' || req.url!=='/v1/chat/completions' || !responses.length){
      requests.push({unexpected:req.url});res.writeHead(400);res.end();return;
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const {messages}=JSON.parse(Buffer.concat(chunks).toString());
    requests.push({context:JSON.parse(messages.at(-1).content),system:messages[0].content});
    const response=await responses.shift();
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==origin;
    if(outside)external.push(request.url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' && /content.security.policy|violates.*directive/i.test(message))violations.push(message);
  });
  const pair='[data-plan]:has([data-pair-kind])';
  const module=kind=>'[data-create-module="'+kind+'"]';
  async function send(selector,...replies){
    const start=requests.length;responses.push(...replies);await click(selector);
    await poll(()=>requests.length>=start+replies.length,'loopback response for '+selector);
    await wait(()=>!NIJANStudio.running(),'completed '+selector);
    assert.equal(requests.length,start+replies.length);assert.equal(responses.length,0);
    return requests.slice(start);
  }
  const entries=()=>run(()=>JSON.stringify(TAStore.byId(TAUI.state.lib.worldBooks,'0').entries));
  const draft=kind=>run(k=>TAStudioDrafts.pending().find(r=>r.plan.task==='create:'+k)?.plan,kind);
  const buttonFor=(kind,action)=>'.ai-change:has([data-pair-kind="'+kind+'"]) '+action;
  const layout=selector=>run(s=>[document.documentElement,...document.querySelectorAll(s)].map(el=>[el.clientWidth,el.scrollWidth]),selector);
  async function appearance(selector,pseudo){
    const duration=()=>run((s,p)=>parseFloat(getComputedStyle(document.querySelector(s),p).animationDuration),selector,pseudo);
    const name=()=>run((s,p)=>getComputedStyle(document.querySelector(s),p).animationName,selector,pseudo);
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    await run(()=>TAI18n.save({motion:'full'}));const full=await duration();
    await run(()=>TAI18n.save({motion:'gentle'}));assert.ok(full>0 && await duration()>full);
    await run(()=>TAI18n.save({motion:'off'}));assert.equal(await name(),'none');
    await run(()=>TAI18n.save({motion:'full'}));
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await name(),'none');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});
    const colors=await run(s=>{
      const theme=TAUI.ensureTheme(),vars={...theme.vars},preference=theme.useRoomPalette;
      try{return [['#25232b','#f7eeee'],['#f8f4ed','#272031']].map(([paper,ink])=>{
        theme.useRoomPalette=false;Object.assign(theme.vars,{paper,ink});TAUI.applyTheme();
        const css=getComputedStyle(document.querySelector(s));return [css.backgroundColor,css.color];
      });}finally{theme.vars=vars;theme.useRoomPalette=preference;TAUI.applyTheme();}
    },selector);
    assert.notEqual(colors[0][0],colors[1][0]);assert.notEqual(colors[0][1],colors[1][1]);
    const sizes=await layout(selector);assert.ok(sizes.every(([w,scroll])=>w>0 && scroll<=w+1),JSON.stringify(sizes));
  }
  try{
    await open('studio');win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:430,height:820,deviceScaleFactor:1,mobile:false});
    await run(async base=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{id:0,name:'Pilot',description:'The keeper counts tides.',embeddedBookId:'0'}];
      lib.worldBooks=[{id:0,name:'Harbor',description:'A quiet harbor.',entries:[
        {id:'pier',comment:'Pier',content:'Stone jetty.',keys:[]},
        {id:0,comment:'Old log',content:'The keeper counts tides.',keys:['tide'],stExtensions:{quilvori_story:{version:1,id:'bell',speaker:'Pilot',reveal:'Ring',alternative:''},vendor:{order:[0,'0',null]}},originalPayload:{thirdParty:{raw:'  quoted  '}}},
        {id:2,comment:'Tower',content:'North beacon.',keys:[]},
      ]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAI18n.save({lang:'en',motion:'full'});await NIJANModel.ready;
      NIJANModel.save({baseUrl:base+'/v1',model:'studio-loopback',key:'local-fixture',protocol:'chat'});
      await NIJANModel.flushCredentials();NIJANStudio.openPair('character','0');
    },origin);
    const original=await entries();
    await input('[data-pair-note]','Review the keeper and the redundant log.');
    const understanding={understanding:'Keep the tide count.',scopeNote:'The card and three entries.',assumptions:['One harbor.'],
      questions:[{question:'Which shift?',hint:'Sets the schedule.',options:['Dawn','Dusk']}]};
    await send('[data-pair-action=clarify]',understanding);
    assert.equal(requests[0].context.intent,'clarify');assert.equal(await entries(),original);
    await appearance('[data-pair-clarify]','::before');
    await click('[data-pair-option]:last-child');
    assert.equal(await run(()=>document.activeElement.value),'Dusk');
    await input('[data-pair-answer]','Dusk, at the bell');await input('[data-pair-correction]','Keep the pier.');
    const sources=[{target:'entry',id:'0',field:'content',quote:'counts tides'}];
    const item=(title,ops)=>({title,advice:title,sources,...ops});
    const edit={target:'character',id:'0',field:'description',value:'The keeper takes the dusk shift.'};
    const report={summary:'Align the shifts.',suggestions:[
      item('Keep dusk',{changes:[edit]}),item('Add bell',{addEntries:[{comment:'Bell',content:'Ring at dusk.'}]}),
      item('Remove log',{deleteEntries:[{id:'0',reason:'Duplicated in the card.'}]})]};
    const [revision]=await send('[data-pair-confirm=revise]',report);
    assert.deepEqual(revision.context.clarifications.questions,[{question:'Which shift?',answer:'Dusk, at the bell'}]);
    assert.equal(revision.context.clarifications.correction,'Keep the pier.');
    assert.equal(await run(()=>document.querySelectorAll('[data-pair-kind]').length),3);
    assert.ok(await run(()=>document.querySelector('.ai-change:has([data-pair-kind="delete-entry"])').textContent.includes(TAUI.t('此条目关联了剧情规则、快捷回复或测试，采用前请核对。'))));
    await click(buttonFor('delete-entry','[data-apply-one]'));
    await wait(()=>!TAStore.byId(TAUI.state.lib.worldBooks[0].entries,'0'),'delete numeric zero');
    const snapshot=await run(async()=>(await TAHistory.list('worldBooks','0'))[0]);
    assert.equal(JSON.stringify(snapshot.value.entries),original);
    assert.ok(snapshot.operationChanges.some(c=>c.before?.id===0 && c.after==null));
    await click('#ai-undo');await wait(()=>!!TAStore.byId(TAUI.state.lib.worldBooks[0].entries,'0'),'restore the full entry');
    assert.equal(await entries(),original);
    await click(buttonFor('delete-entry','[data-apply-one]'));await wait(()=>!TAStore.byId(TAUI.state.lib.worldBooks[0].entries,'0'),'delete again');
    await click(buttonFor('add-entry','[data-operation]'));
    await click(pair+' [data-apply]');await wait(()=>TAUI.state.lib.characters[0].description.endsWith('dusk shift.'),'separate application using removed citation');
    assert.ok(!JSON.parse(await entries()).some(e=>e.comment==='Bell'));
    await click(buttonFor('add-entry','[data-reject-one]'));await click(buttonFor('add-entry','[data-reject-one]'));
    await click(buttonFor('add-entry','[data-apply-one]'));await wait(()=>TAUI.state.lib.worldBooks[0].entries.at(-1).comment==='Bell','accept the addition');
    assert.ok(await run(async()=>(await TAHistory.list('worldBooks',0))[0].operationChanges.some(c=>c.after?.comment==='Bell' && c.before==null)));
    await input(pair+' [data-pair-followup]','Describe the beacon.');
    const [again]=await send(pair+' [data-pair-refine]',{summary:'Keep the bell.',suggestions:[]});
    assert.equal(again.context.followUpInstruction,'Describe the beacon.');
    assert.deepEqual(again.context.previousProposal.suggestions.map(s=>s.operations[0].status),['applied','applied','applied']);
    assert.deepEqual(again.context.book.entries.map(e=>e.comment),['Pier','Tower','Bell']);
    assert.equal(again.context.card.description,edit.value);assert.ok(!JSON.stringify(again).includes('thirdParty'));
    const advice=await send('[data-pair-confirm=advice]',{summary:'Confirm the tide.',suggestions:[]});
    assert.equal(advice[0].context.clarifications.understanding,understanding.understanding);
    await run(()=>{const e=[...document.querySelectorAll('[data-plan]')].find(e=>e.textContent.includes('Confirm the tide.'));e.dataset.testAdvice='';});
    await input('[data-test-advice] [data-pair-followup]','Read the tide again.');
    assert.equal((await send('[data-test-advice] [data-pair-refine]',{summary:'A second look.',suggestions:[]}))[0].context.intent,'advice');
    await run(()=>{const range=document.querySelector('[data-pair-range]');range.value='selected';range.dispatchEvent(new Event('change'));});
    await click('[data-pair-entry="2"]');await input(pair+' [data-pair-followup]','Read only the tower.');
    const [narrow]=await send(pair+' [data-pair-refine]',{summary:'Tower checked.',suggestions:[]});
    assert.deepEqual(narrow.context.book.entries.map(e=>e.id),[2]);
    const beforeLimit=requests.length;
    await input(pair+' [data-pair-followup]','x'.repeat(351000));await click(pair+' [data-pair-refine]');
    await wait(()=>!NIJANStudio.running() && document.querySelector('#ai-status').textContent.includes(TAUI.t('pair.tooLarge')),'feedback size limit');
    assert.equal(requests.length,beforeLimit);
    await input(pair+' [data-pair-followup]','');
    await click('[data-mode=create]');
    assert.equal(await run(()=>document.querySelector('.ai-creation-conversation .help')?.textContent.trim()),await run(()=>TAUI.t('有想法就直接说，边聊边把稿子改顺。')),'empty creation conversation hint is localized');
    await input('#ai-brief','A keeper and a signal manual.');
    await run(()=>{for(const e of document.querySelectorAll('[data-module]'))if(e.checked!==['character','world','backup'].includes(e.dataset.module))e.click();});
    const actor={character:{name:'New keeper',description:'Initial handwriting'}};
    const world={world:{name:'Signals',entries:[{comment:'Call',content:'One bell.',keys:['call']}]}};
    const backup={backup:{note:'Keep a copy.'}};
    await send('#ai-create',[actor,world],backup);
    const worldBefore=await draft('world');
    await click(module('character')+' [data-edit-draft]');await input(module('character')+' [data-inline-field=description]','Manual keeper text');
    await input(module('character')+' [data-inline-field=alternate_greetings]','First greeting\n\n --- \n\nSecond greeting');
    await click(module('character')+' [data-save-inline-draft]');
    await wait(()=>TAStudioDrafts.pending().some(r=>r.plan.result.character?.description==='Manual keeper text'),'durable manual character edit');
    assert.deepEqual((await draft('character')).result.character.alternate_greetings,['First greeting','Second greeting']);
    await click(module('character')+' [data-lock-plan]');
    await wait(()=>document.querySelector('[data-create-module=character]')?.dataset.locked==='true','lock character');
    const locked=await draft('character');
    await win.webContents.reload();await wait(()=>!!document.querySelector('[data-create-module=character][data-locked=true]'),'lock survives reload');
    assert.equal(await run(()=>!!document.querySelector('[data-create-module=character] [data-rerun-module]')),false);
    await click(module('world')+' [data-rerun-module]');await appearance(module('world')+' [data-module-rerun-box]',null);
    await input(module('world')+' [data-rerun-instruction]','Use two bells.');
    const rerolled=structuredClone(world);rerolled.world.entries[0].content='Two bells.';
    const [single]=await send(module('world')+' [data-start-module-rerun]',rerolled);
    assert.deepEqual(single.context.modules,['world']);assert.match(single.system,/创作世界书（create:world）/);
    assert.equal(single.context.created.character.description,'Manual keeper text');assert.equal(single.context.previousDrafts.backup.note,backup.backup.note);
    assert.deepEqual(await draft('character'),locked);
    assert.equal((await draft('world')).operations[0].value.id,worldBefore.operations[0].value.id);
    await click(module('world')+' [data-edit-draft]');await appearance(module('world')+' [data-inline-draft-editor]',null);
    await input(module('world')+' [data-inline-field=content]','Handwritten final ringing.');
    await click(module('world')+' [data-inline-add]');
    await run(()=>{const box=document.querySelector('[data-create-module=world] [data-inline-draft-editor] fieldset:last-child');
      for(const [key,v] of [['comment','Lantern'],['content','Keep it lit.']]){const el=box.querySelector('[data-inline-field='+key+']');el.value=v;el.dispatchEvent(new Event('input'));}});
    await click(module('world')+' [data-save-inline-draft]');await wait(()=>TAStudioDrafts.pending().some(r=>r.plan.result.world?.entries.length===2),'save edited world');
    assert.equal(await run(()=>TAUI.state.lib.worldBooks.length),1);
    await click(module('backup')+' [data-rerun-module]');
    const [peer]=await send(module('backup')+' [data-start-module-rerun]',backup);
    assert.equal(peer.context.previousDrafts.world.entries[0].content,'Handwritten final ringing.');
    await click(module('world')+' [data-apply]');
    await wait(()=>TAUI.state.lib.worldBooks.some(b=>b.name==='Signals'),'adopt edited book');
    const saved=await run(()=>TAUI.state.lib.worldBooks.find(b=>b.name==='Signals'));
    assert.equal(saved.entries[0].content,'Handwritten final ringing.');assert.equal(saved.entries[0].id,worldBefore.operations[0].value.entries[0].id);
    assert.equal(saved.entries[1].content,'Keep it lit.');
    await input('#ai-creation-message','Keep a second copy.');const amended={backup:{note:'Make a second copy.'}};
    const [adjust]=await send('#ai-create-adjust',amended);
    assert.match(adjust.system,/创作备份说明（create:backup）/);assert.equal(adjust.context.instruction,'Keep a second copy.');
    await input('#ai-creation-message','Where should we keep it?');
    const [discussion]=await send('#ai-discuss',{reply:'Keep it in the tower.'});
    assert.equal(discussion.context.previousDrafts.world.entries[0].content,'Handwritten final ringing.');
    const [recent]=await send('#ai-create-adjust',amended);
    assert.match(recent.context.instruction,/Keep it in the tower/);assert.match(recent.system,/创作备份说明（create:backup）/);
    const [ordinary]=await send('#ai-create',amended);assert.match(ordinary.system,/创作备份说明（create:backup）/);
    for(const request of [adjust,recent,ordinary]){
      assert.equal(request.context.created.character.description,'Manual keeper text');
      assert.equal(request.context.created.world.entries[0].content,'Handwritten final ringing.');
    }
    assert.deepEqual(await draft('character'),locked);
    await click(module('backup')+' [data-lock-plan]');await wait(()=>!!document.querySelector('[data-create-module=backup][data-locked=true]'),'lock backup');
    const last=requests.length;await click('#ai-create');
    await wait(()=>document.querySelector('#ai-status').textContent.includes(TAUI.t('所选模块均已锁定或采用。请解锁一栏，或另起一稿。')),'empty generation prevented');
    assert.equal(requests.length,last);
    const recovered={world:{name:'Recovered manual',entries:[{comment:'Old signal',content:'Three taps.'}]}};
    const id=await run(async result=>{
      const p=await NIJANStudio.recoverWork('world',result,'fixture-recovered-world');TAUI.renderStage();return p.id;
    },recovered);
    const restored='[data-plan="'+id+'"]';await click(restored+' [data-rerun-module]');
    const [older]=await send(restored+' [data-start-module-rerun]',recovered);
    assert.equal(older.context.brief,'');assert.deepEqual(older.context.modules,['world']);
    assert.deepEqual(older.context.currentDraft,recovered.world);assert.deepEqual(Object.keys(older.context.previousDrafts),['world']);
    assert.deepEqual(older.context.history,[]);assert.deepEqual(await draft('character'),locked);

    // Use a separate card so no earlier preview can satisfy a retry assertion.
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.characters.push({id:'00',name:'Keeper',description:'The old watch.',scenario:'On the pier.'});
      await TAUI.commitLibrary(lib);NIJANStudio.openPair('character','00');
    });
    const originalCard=()=>run(()=>{const c=TAStore.byId(TAUI.state.lib.characters,'00');return [c.description,c.scenario];});
    const cardBefore=await originalCard();
    const suggest=(field,quote,value)=>({title:'Change '+field,advice:'Retain the watch.',
      sources:[{target:'character',id:'00',field,quote}],changes:[{target:'character',id:'00',field,value}]});
    await input('[data-pair-note]','Align the watch and location.');
    await send('[data-pair-action=revise]',{summary:'Two details.',suggestions:[
      suggest('description','old watch','First draft.'),suggest('scenario','missing pier','Discard this body.')]});
    await click('[data-pair-omitted] > summary');
    const [reviewId,reviewKey]=await run(()=>{
      const p=document.querySelector('[data-pair-omitted]').closest('[data-plan]');
      return [p.dataset.plan,p.querySelector('[data-operation]').dataset.operation];
    });
    const preview='[data-plan="'+reviewId+'"]';
    assert.ok(await run(()=>document.querySelector('[data-pair-failed-detail]')?.textContent.includes('missing pier') &&
      !!document.querySelector('[data-pair-raw]') && document.querySelectorAll('[data-pair-retry-omitted]').length===1));
    await click('[data-pair-limit]');
    assert.equal(await run(()=>!!document.querySelector('[data-pair-retry-omitted]')),false);
    await click('[data-pair-limit]');
    await click(preview+' [data-pair-omitted] > summary');
    await click(preview+' [data-operation]');await click(preview+' [data-pair-lock="0"]');
    const [retry]=await send(preview+' [data-pair-retry-omitted="2"]',{summary:'Fixed.',
      suggestions:[suggest('scenario','On the pier.','At the lighthouse.')]});
    assert.deepEqual(retry.context.card,{id:'00',scenario:'On the pier.'});
    assert.equal(retry.context.rewrite.retry.reason,'pair.badQuote');
    assert.doesNotMatch(JSON.stringify(retry.context),/Discard this body|old watch|First draft/);
    assert.deepEqual(await run(s=>{
      const p=document.querySelector(s),ops=p.querySelectorAll('[data-operation]');
      return [!!p.querySelector('[data-pair-omitted]'),p.querySelectorAll('[data-pair-index]').length,
        p.querySelector('[data-pair-lock="0"]').getAttribute('aria-pressed'),ops.length,
        ops[0].dataset.operation,ops[0].checked,ops[1]?.checked,p.textContent.includes('At the lighthouse.')];
    },preview),[false,2,'true',2,reviewKey,false,true,true]);
    assert.deepEqual(await originalCard(),cardBefore);

    await run(()=>NIJANStudio.openFor({kind:'character',cardId:'00',fields:['description','scenario']}));
    await input('#ai-instruction','Update only these fields.');
    const revise=fields=>({changes:[{target:'character',id:'00',fields}]});
    await send('#ai-revise',revise({description:'A new watch.',scenario:{bad:'Rejected scene.'}}));
    await click('[data-edit-omitted] > summary');
    const [editId,editKey]=await run(()=>{
      const p=document.querySelector('[data-edit-omitted]').closest('[data-plan]');
      return [p.dataset.plan,p.querySelector('[data-operation]').dataset.operation];
    });
    const editing='[data-plan="'+editId+'"]';
    assert.ok(await run(s=>{
      const p=document.querySelector(s),note=p.querySelector('[data-edit-omission]');
      return p.querySelectorAll('[data-operation]').length===1 && p.textContent.includes('A new watch.') &&
        note.textContent.includes('#00') && note.textContent.includes('Keeper') &&
        !!p.querySelector('[data-edit-raw]') && !!note.querySelector('[data-edit-retry-omitted]');
    },editing));
    const [repair]=await send(editing+' [data-edit-retry-omitted]',revise({scenario:'At dawn.'}));
    assert.deepEqual(repair.context.targets,[{target:'character',id:'00',fields:['scenario'],value:{id:'00',scenario:'On the pier.'}}]);
    assert.doesNotMatch(JSON.stringify(repair.context),/Rejected scene|old watch|new watch/);
    assert.deepEqual(await run(s=>{
      const p=document.querySelector(s),ops=p.querySelectorAll('[data-operation]:enabled:checked');
      return [!!p.querySelector('[data-edit-omitted]'),ops.length,ops[0].dataset.operation,p.textContent.includes('At dawn.')];
    },editing),[false,2,editKey,true]);
    assert.deepEqual(await originalCard(),cardBefore);
    await click(editing+' [data-apply]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,'00').scenario==='At dawn.','adopt repaired fields');
    assert.deepEqual(await originalCard(),['A new watch.','At dawn.']);
    await click('#ai-undo');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,'00').description==='The old watch.','undo both repaired fields');
    assert.deepEqual(await originalCard(),cardBefore);

    // Resolve the loopback request only after a concurrent manuscript edit.
    await send('#ai-revise',revise({description:'A different watch.',scenario:42}));
    const staleId=await run(()=>document.querySelector('[data-edit-omitted]').closest('[data-plan]').dataset.plan);
    const stale='[data-plan="'+staleId+'"]';
    await click(stale+' [data-edit-omitted] > summary');
    const start=requests.length;
    let respond;
    responses.push(new Promise(resolve=>{respond=resolve;}));
    try{
      await click(stale+' [data-edit-retry-omitted]');
      await poll(()=>requests.length===start+1,'delayed repair request');
      await run(async()=>{
        const lib=structuredClone(TAUI.state.lib);
        TAStore.byId(lib.characters,'00').scenario='Handwritten scene.';
        await TAUI.commitLibrary(lib);
      });
    }finally{respond(revise({scenario:'Stale replacement.'}));}
    await wait(()=>!NIJANStudio.running(),'stale repair refused');
    assert.deepEqual(await originalCard(),['The old watch.','Handwritten scene.']);
    assert.ok(await run(s=>{
      const p=document.querySelector(s);
      return p.querySelectorAll('[data-operation]').length===1 && p.textContent.includes('A different watch.') &&
        !p.textContent.includes('Stale replacement.') && !p.querySelector('[data-edit-retry-omitted]') &&
        p.querySelector('[data-edit-omitted]').textContent.includes(TAUI.t('请求期间原稿已改变，请重新生成建议。'));
    },stale));
    assert.deepEqual(external,[]);assert.deepEqual(violations,[]);
    console.log('Studio refinement: '+requests.length+' loopback requests, verified entry snapshots and undo, locked peers, saved handwritten drafts, isolated repairs and stale responses, 430px, light/dark and reduced motion. External requests: 0. CSP errors: 0.');
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
