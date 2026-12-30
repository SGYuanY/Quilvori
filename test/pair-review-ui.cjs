'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('pair-review',async({open,run,wait,click,input,download,win})=>{
  await open('index');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'The pilot',description:'The ferry runs at noon.',embeddedBookId:'7',source:{privateNote:'unrelated-source'}},
      {id:'spare',name:'The pilot',description:'unrelated-card',embeddedBookId:7}];
    lib.worldBooks=[{id:7,name:'Harbor',description:'A tidal harbor.',entries:[{id:0,comment:'Ferry',content:'The ferry runs at dusk.',keys:['ferry'],stUid:0},
        {id:'beacon',comment:'Beacon',content:'unselected-lighthouse',keys:['North Quay'],stUid:1}]},
      {id:'other',name:'Harbor',description:'unrelated-book',entries:[]}];
    lib.chats=[{id:'c',title:'unrelated-chat',messages:[]}];
    lib.worldBooks[0].entries.push(...Array.from({length:21},(_,i)=>({id:'pier-'+i,comment:'Pier '+i,content:'Harbor signal '+i,keys:[],stUid:i+2})));
    lib.dialogueTests=[{id:'crossing',bookId:7,name:'Private test case',dialogue:'Private ferry scene.',budget:400,scanDepth:2,recursion:true,
      expectations:[{id:0,name:'Ferry',active:true},{id:'beacon',name:'Beacon',active:false}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://pair.example.invalid/v1',model:'pair-test',key:'fixture-key',protocol:'chat'});
    await NIJANModel.flushCredentials();
    window.requests=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://pair.example.invalid/v1/chat/completions')throw Error('Unexpected provider destination');
      const messages=JSON.parse(options.body).messages,context=JSON.parse(messages.at(-1).content);
      requests.push({context,system:messages[0].content});
      if(window.holdReview)await new Promise(resolve=>{window.releaseReview=resolve;});
      const refs=[{target:'character',id:'0',field:'description',quote:'at noon'},{target:'entry',id:0,field:'content',quote:'at dusk'}];
      const edits=[{target:'character',id:0,field:'description',value:'The ferry runs in the evening.'},
        {target:'entry',id:'0',field:'content',value:'Evening ferries leave North Quay.'}];
      const first={title:'Set the ferry time',advice:'Align the crossing time in the card and harbor rules.',sources:refs,changes:context.intent==='revise'?edits:[]};
      const second={title:'Describe the tide',advice:'The book could explain the tide.',sources:[{target:'book',id:7,field:'description',quote:'tidal harbor'}],changes:[]};
      const bad={...second,sources:[{...refs[0],quote:'A line absent from the manuscript.'}]};
      const result={summary:'Compare the crossings.',suggestions:context.intent==='advice'?[first,bad,second]:[first,bad]};
      const fence=String.fromCharCode(96).repeat(3);
      const content='Here is the review.\n'+fence+'JSON\n'+JSON.stringify(result)+'\n'+fence;
      return new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}),{headers:{'content-type':'application/json'}});
    };
    TAUI.openAddress(TAWorkPage.href('character',0));
  });
  await click('[data-work-pair-review]');
  await wait(()=>document.querySelector('[data-pair-card]')?.value==='0' && document.querySelector('[data-pair-book]')?.value==='7','preselected existing card and linked book');
  assert.ok(await run(()=>document.querySelector('[data-pair-book]').selectedOptions[0].text.includes('Library ID 7')));
  const select=(s,v)=>run((s,v)=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
  await select('[data-pair-range]','selected');
  assert.ok(await run(()=>document.querySelector('[data-pair-action=revise]').disabled));
  await click('[data-pair-entry="0"]');
  await input('[data-pair-note]','Check the ferry schedule.');
  await run(()=>{window.holdReview=true;});
  await click('[data-pair-action=advice]');
  await wait(()=>typeof window.releaseReview==='function','actual model request');
  assert.ok(await run(()=>document.querySelector('#ai-status').textContent.includes(TAUI.t('等待接口响应'))));
  await click('[data-nav=quick]');
  await run(()=>{window.holdReview=false;window.releaseReview();});
  await wait(()=>!NIJANStudio.running(),'background completion');
  await wait(()=>!!document.querySelector('[data-toast-id=pair-review-result] .toast-action'),'open the completed background result');
  await click('[data-toast-id=pair-review-result] .toast-action');
  await wait(()=>document.querySelectorAll('[data-pair-advice]').length===2,'paired insights on return');
  assert.ok(await run(()=>document.querySelector('[data-pair-omitted]')?.textContent.includes(TAUI.t('pair.badQuote'))));
  assert.equal(await run(()=>NIJANModel.history().at(-1).status),'partial');
  assert.deepEqual(await run(()=>[requests[0].context.intent,requests[0].context.card.id,requests[0].context.book.id,requests[0].context.book.entries.map(e=>e.id)]),['advice',0,7,[0]]);
  assert.doesNotMatch(await run(()=>JSON.stringify(requests[0].context)),/unrelated-|unselected-lighthouse|fixture-key/);
  assert.equal(await run(()=>document.querySelector('[data-pair-report] .pair-advice details a[href*="entry=0"]').textContent.includes('Ferry')),true);
  assert.deepEqual(await run(()=>[TAUI.state.lib.characters[0].description,TAUI.state.lib.worldBooks[0].entries[0].content]),['The ferry runs at noon.','The ferry runs at dusk.']);
  await click('[data-pair-advice="1"]');
  await click('[data-nav=quick]');await click('[data-nav=studio]');
  assert.equal(await run(()=>document.querySelector('[data-pair-advice="1"]').checked),false);
  await click('[data-pair-follow]');
  await wait(()=>!!document.querySelector('[data-plan] [data-operation]'),'two field changes');
  assert.equal(await run(()=>document.querySelector('[data-plan] [data-pair-omitted]')?.textContent.includes(TAUI.t('pair.badQuote'))),true);
  assert.deepEqual(await run(()=>[requests[1].context.intent,requests[1].context.selectedAdvice.map(a=>a.title),requests.length]),['revise',['Set the ferry time'],2]);
  assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),2);
  await click('[data-dialogue-proposal] summary');
  await wait(()=>!!document.querySelector('[data-dialogue-proposal] [data-verdict=fail]'),'the proposed text recursively activates the beacon');
  assert.ok(await run(()=>document.querySelector('[data-dialogue-proposal]').textContent.includes('Unexpected trigger')));
  assert.doesNotMatch(await run(()=>JSON.stringify(requests)),/Private ferry scene|Private test case/);
  assert.deepEqual(await run(async()=>[TAUI.state.lib.worldBooks[0].entries[0].content,(await TAHistory.list('worldBooks',7)).length]),['The ferry runs at dusk.',0]);
  await run(()=>TAUI.openAddress('lore.html#7'));
  await click('[data-context=trigger] > summary');
  await wait(()=>[...document.querySelectorAll('[data-dialogue-source] option')].some(o=>o.value.startsWith('plan:')),'book offers the pending AI revision');
  const candidate=await run(()=>[...document.querySelector('[data-dialogue-source]').options].find(o=>o.value.startsWith('plan:')).value);
  await select('[data-dialogue-source]',candidate);await click('[data-dialogue-run-all]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=fail] [data-dialogue-status=pass]'),'same before and after results from the world editor');
  await click('[data-nav=studio]');await click('[data-dialogue-proposal] summary');
  await run(()=>document.querySelectorAll('[data-operation]')[1].click());
  await wait(()=>document.querySelector('[data-dialogue-proposal] [role=alert]')?.textContent===TAUI.t('dialogue.chooseEdits'),'test follows the current checkbox selection');
  await click('[data-nav=quick]');await click('[data-nav=studio]');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-operation]')].map(el=>el.checked)),[true,false]);
  await run(()=>document.querySelectorAll('[data-operation]')[1].click());
  await click('[data-plan] [data-apply]:not([hidden])');
  await wait(()=>TAUI.state.lib.characters[0].description==='The ferry runs in the evening.' && TAUI.state.lib.worldBooks[0].entries[0].content==='Evening ferries leave North Quay.','atomic adoption');
  await win.webContents.reload();
  await wait(()=>!!document.querySelector('[data-pair-panel]') && !document.querySelector('#ai-undo').disabled,'restart on the same pair');
  assert.deepEqual(await run(async()=>[(await TAHistory.list('characters',0))[0].value.description,(await TAHistory.list('worldBooks',7))[0].value.entries[0].content,
    TAUI.state.lib.characters[1].description,TAUI.state.lib.worldBooks[1].description]),['The ferry runs at noon.','The ferry runs at dusk.','unrelated-card','unrelated-book']);
  await run(()=>TAUI.openAddress('characters.html#0'));
  const exported=JSON.parse((await download('[data-act=json]')).bytes.toString('utf8')).data;
  assert.equal(exported.description,'The ferry runs in the evening.');
  assert.equal(exported.character_book.entries[0].content,'Evening ferries leave North Quay.');
  await click('[data-nav=studio]');await click('#ai-undo');
  await wait(()=>TAUI.state.lib.characters[0].description==='The ferry runs at noon.' && TAUI.state.lib.worldBooks[0].entries[0].content==='The ferry runs at dusk.','undo both works');
  await run(()=>{
    window.requests=[];
    window.fetch=async(_url,options)=>{
      requests.push(JSON.parse(JSON.parse(options.body).messages.at(-1).content));
      const source={target:'entry',id:'pier-20',field:'content',quote:'Harbor signal 20'};
      const advice={title:'The last pier',advice:'Name the watchkeeper.',sources:[source]};
      const bad={...advice,sources:[{...source,quote:'There is no such signal.'}]};
      const report={summary:'Last pier checked.',suggestions:[advice,bad]};
      const content=window.plainReview || 'Review follows:\n'+JSON.stringify(report);
      return new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}),{headers:{'content-type':'application/json'}});
    };
  });
  await select('[data-pair-range]','all');
  await click('[data-pair-action=advice]');
  await wait(()=>requests.length===1 && !NIJANStudio.running(),'one request for the 23-entry book');
  assert.equal(await run(()=>requests.at(-1).book.entries.length),23);
  assert.ok(await run(()=>[...document.querySelectorAll('[data-pair-report]')].some(report=>report.textContent.includes('The last pier') && report.querySelector('[data-pair-omitted]'))));
  await run(()=>{window.plainReview='Please clarify which crossing the captain uses.';});
  await click('[data-pair-action=revise]');
  await wait(()=>!!document.querySelector('[data-open-task-reply]'),'unstructured replies have a direct reading action');
  await click('[data-open-task-reply]');
  await wait(()=>document.querySelector('[data-task-output]')?.closest('details')?.open &&
    document.querySelector('[data-task-output]').textContent===window.plainReview,'the specific failed reply is visible without another request');
  assert.equal(await run(()=>requests.length),2);
  await run(()=>TAUI.openAddress(TAWorkPage.href('book','other')));await click('[data-work-pair-review]');
  assert.deepEqual(await run(()=>[document.querySelector('[data-pair-card]').value,document.querySelector('[data-pair-book]').value,document.querySelectorAll('[data-pair-report]').length]),['','other',0]);
  await select('[data-pair-card]','spare');
  assert.equal(await run(()=>document.querySelector('[data-pair-book]').value),'other','an explicitly chosen, unlinked book stays selected');
  await run(()=>{
    window.fetch=async(url,options)=>{
      const ctx=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
      if(ctx.intent!=='revise'||ctx.selectedAdvice||ctx.book.id!=='other'||ctx.card.id!=='spare'||ctx.book.entries.length)throw Error('Wrong direct-edit scope');
      const result={summary:'Clarify the second book.',suggestions:[{title:'Name its setting',advice:'Specify the neighboring harbor.',
        sources:[{target:'book',id:'other',field:'description',quote:'unrelated-book'}],changes:[{target:'book',id:'other',field:'description',value:'A second harbor.'}]}]};
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}),{headers:{'content-type':'application/json'}});
    };
  });
  await click('[data-pair-action=revise]');await wait(()=>!!document.querySelector('[data-apply-one]'),'direct proposal for an empty, unlinked book');
  await run(async()=>{TAUI.state.lib.worldBooks[1].description='A newer manual edition.';TAUI.markDirty('worldBooks','other');await TAUI.flush();});
  await click('[data-apply-one]');
  await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>el.textContent===TAUI.t('pair.stale')),'stale suggestion reported');
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[1].description),'A newer manual edition.');
  win.setContentSize(420,800);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    const info=await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();const panel=document.querySelector('[data-pair-panel]');
      return {translated:panel.querySelector('[data-pair-action=revise]').textContent===TAUI.t('pair.revise')&&!panel.textContent.includes('pair.'),
        widths:[panel,document.querySelector('[data-pair-report]'),document.querySelector('[data-plan]')].map(el=>[el.clientWidth,el.scrollWidth])};},lang);
    assert.ok(info.translated && info.widths.every(([width,scroll])=>width>0 && scroll<=width+2),lang+' '+JSON.stringify(info));
  }
  const {base,alternate}=await run(async()=>{
    const config=NIJANModel.load(),base=NIJANModel.profiles().find(p=>p.active).id;
    NIJANModel.newProfile('Backup writer');NIJANModel.save({...config,model:'alternate-writer'});
    const alternate=NIJANModel.profiles().find(p=>p.active).id;
    NIJANModel.selectProfile(base);await NIJANModel.flushCredentials();
    NIJANStudio.openPair('character',0);
    return {base,alternate};
  });
  const install=()=>run(()=>{
    window.repairs=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://pair.example.invalid/v1/chat/completions')throw Error('Wrong endpoint');
      const wire=JSON.parse(options.body),ctx=JSON.parse(wire.messages.at(-1).content);
      repairs.push({model:wire.model,ctx});
      const group=field=>({title:field,rationale:'Harbor',cardFields:[field],entryIds:[],allowAddEntries:false});
      const field=ctx.writeScope?.cardFields[0],isRetry=!!ctx.batch?.retryReason;
      const result=!ctx.batch?{summary:'Plan',groups:['description','scenario','first_mes','post_history_instructions'].map(group)}:
        {summary:'Review',suggestions:field==='post_history_instructions'?[]:[{
          title:'Alignment',advice:'Clarify',sources:[{target:'character',id:0,field:'description',quote:ctx.card.description}],
          changes:[{target:'character',id:0,field:field==='scenario' && !isRetry?'invalid_field':field,value:'Revised '+field}]}]};
      return Response.json({choices:[{message:{content:JSON.stringify(result)},finish_reason:field==='first_mes' && !isRetry?'length':'stop'}]});
    };
  });
  await install();
  const batch=key=>'[data-pair-batch="'+key+'"]';
  const group=n=>'[data-pair-group="g'+n+'.1"] ';
  const primary='[data-pair-panel] [data-studio-request] [data-profile-id]';
  await select(primary,base);
  await input('[data-pair-note]','Repair batches');
  if(!await run(()=>document.querySelector('[data-pair-batch-mode]').checked))await click('[data-pair-batch-mode]');
  await click('[data-pair-action=revise]');
  await wait(()=>!!document.querySelector('[data-pair-batch=confirm]') && !NIJANStudio.running(),'plan for four destinations');
  await click(batch('confirm'));
  await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-pair-group][data-status=failed]').length===2,'local failures continue');
  assert.deepEqual(await run(()=>repairs.slice(1).map(r=>r.ctx.writeScope.cardFields[0])),['description','scenario','first_mes','post_history_instructions']);
  const debug=win.webContents.debugger;
  debug.attach('1.3');
  try{
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      await run(()=>{document.querySelector('[data-pair-batch-settings]').open=true;});
      await wait(()=>!!document.querySelector('[data-pair-batch-model]'),'single-group model picker');
      assert.deepEqual(await run(()=>{
        const box=document.querySelector('[data-pair-batch-card]');
        const labels={retry:'重试本批',skip:'跳过本批',retryCustom:'按以上设置重试',retryFailed:'重试全部失败批'};
        const missing=Object.entries(labels).filter(([k,key])=>box.querySelector('[data-pair-batch="'+k+'"]').textContent!==TAUI.t(key));
        return [missing,box.textContent.includes(TAUI.t('pair.batchCounts',{done:2,failed:2,skipped:0})),
          box.textContent.includes(TAUI.t('重新执行本批')),box.textContent.includes('changes[0] · character / 0 / invalid_field')];
      }),[[],true,true,true],lang);
      for(const width of [390,1440]){
        await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
        await wait(w=>innerWidth===w,'batch viewport',width);
        const overflow=await run(async()=>{
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          return [...document.querySelectorAll('html,#stage,[data-pair-batch-card],[data-pair-group],[data-pair-batch-settings],[data-pair-batch-model]')]
            .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2)
            .map(el=>[el.className || el.tagName,el.clientWidth,el.scrollWidth]);
        });
        assert.deepEqual(overflow,[],lang+' '+width);
      }
    }
  }finally{
    await debug.sendCommand('Emulation.clearDeviceMetricsOverride');debug.detach();
  }
  await click(group(3)+batch('skip'));
  await wait(()=>!!document.querySelector('[data-pair-group][data-status=skipped]'),'skipped group');
  await click('[data-plan] [data-apply]:not([hidden])');
  await wait(()=>TAUI.state.lib.characters[0].description==='Revised description','accept good group first');
  const sessionId=await run(async()=>{
    await NIJANStudio.flushPersist();return document.querySelector('.creation-sessions').dataset.sessionId;
  });
  await win.webContents.reload();
  await wait(()=>!!document.querySelector('.creation-sessions'),'refinement history after reload');
  await run(id=>TACreationSessionsPanel.open(id),sessionId);
  await wait(()=>!!document.querySelector('[data-pair-group][data-status=skipped]') && !NIJANStudio.running(),'adopted batch survives reopening');
  await install();
  await run(()=>{document.querySelector('[data-pair-batch-settings]').open=true;});
  const picker=group(2)+'[data-pair-batch-model] [data-profile-id]';
  await wait(q=>!!document.querySelector(q), 'restored group picker',picker);
  await select(picker,alternate);await input(group(2)+'[data-pair-batch-note]','One group only');
  await run(()=>NIJANStudio.paintConnection());
  assert.deepEqual(await run((q,p)=>[document.querySelector(q).value,document.querySelector(p).value],picker,primary),[alternate,base]);
  await click(group(2)+batch('retryCustom'));
  await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-pair-batch-card][data-status=completed]'),'selected writer repairs only one batch');
  assert.deepEqual(await run(q=>[repairs.length,repairs[0].model,repairs[0].ctx.batch.note,repairs[0].ctx.batch.retryDetail,
    repairs[0].ctx.instruction,repairs[0].ctx.card.description,document.querySelector(q).value,NIJANModel.load().model],primary),
    [1,'alternate-writer','One group only','changes[0] · character / 0 / invalid_field','Repair batches','Revised description',base,'pair-test']);
  await click(group(3)+batch('retry'));
  await wait(()=>!NIJANStudio.running() && repairs.length===2,'retry skipped group');
  assert.deepEqual(await run(()=>[repairs[1].model,repairs[1].ctx.writeScope.cardFields,'note' in repairs[1].ctx.batch]),['pair-test',['first_mes'],false]);
  await click(group(4)+batch('retry'));
  await wait(()=>!NIJANStudio.running() && repairs.length===3,'retry empty group');
  await click(batch('discard'));
  assert.ok(await run(()=>!document.querySelector('[data-pair-batch-card]') && document.querySelectorAll('[data-operation]').length>=2));
  console.log('16.5B · independent batch repair, notes, writer isolation, adoption, restart and six languages at 390/1440 passed.');

  console.log('Paired advice and revision use both chosen manuscripts through the model transport. Partial scope, selected advice, navigation, snapshots, ST export and undo verified.');
});
