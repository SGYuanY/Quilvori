'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const phase='v1160-batch16b';
const suite=require('./desktop-fixture.cjs');
suite(phase,async({win,open,run,wait,click,input})=>{
  const api=win.webContents.debugger;
  const ready=q=>wait(s=>!!document.querySelector(s)?.getClientRects().length && !document.querySelector(s).disabled,q,q);
  const press=async q=>{await ready(q);await click(q);};
  const set=(q,v)=>run((q,v)=>{
    const el=document.querySelector(q);
    if(!el || el.disabled)throw Error('Missing '+q);
    el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,v);
  const install=()=>run(async()=>{
    await NIJANModel.ready;
    window.calls=[];window.answers=[];window.unexpected=[];
    window.fetch=async(url,{body,signal})=>{
      if(url!=='https://offline.invalid/v1/chat/completions' || !answers.length){
        unexpected.push(String(url));throw Error('Unexpected request');
      }
      const wire=JSON.parse(body),data=JSON.parse(wire.messages[1].content);
      calls.push(data);
      const item=answers.shift();
      if(item.stream)return new Response(new ReadableStream({start(controller){
        const send=value=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(value)+'\n\n'));
        send({choices:[{delta:{reasoning_content:'Tide forecast'}}]});
        window.more=()=>send({choices:[{delta:{content:'{"content":"First pier. Cut'}}]});
        window.finishStream=()=>{
          send({choices:[{delta:{},finish_reason:'length'}],usage:{completion_tokens:8192,prompt_tokens_details:{cached_tokens:64}}});
          controller.close();
        };
        signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});
      }}),{headers:{'Content-Type':'text/event-stream'}});
      let result=item.data;
      if(item.batch)result={world:{name:'Harbor',entries:data.worldBatch.titles.map(comment=>({comment,content:'Along '+comment,keys:[comment]}))}};
      return Response.json({choices:[{message:{content:item.raw ?? JSON.stringify(result)},finish_reason:item.cut?'length':'stop'}],
        ...(item.tokens?{usage:{completion_tokens:item.tokens}}:{})});
    };
  });
  const enqueue=(...items)=>run(values=>answers.push(...values),items);
  const idle=async()=>{
    await wait(()=>!NIJANStudio.running() && !answers.length,'all replies consumed');
    assert.deepEqual(await run(()=>unexpected),[]);
    await run(()=>NIJANStudio.flushPersist());
  };
  const reload=async()=>{
    await run(()=>NIJANStudio.flushPersist());
    const done=once(win.webContents,'did-finish-load');
    win.webContents.reload();await done;await waitForWorkbench(run,'index');await install();
  };
  async function fits(selector){
    for(const width of [320,390,1440]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport',width);
      const issues=await run(async extra=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return [...document.querySelectorAll('html,#stage,'+extra)].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
          .map(el=>[el.className || el.id,el.clientWidth,el.scrollWidth]);
      },selector);
      assert.deepEqual(issues,[],width+'px '+JSON.stringify(issues));
    }
  }
  const go=route=>run(r=>TAUI.go(r),route);
  const bp=key=>'[data-bp="'+key+'"]';
  const batch=key=>'[data-pair-batch="'+key+'"]';
  const stage=kind=>'[data-create-batch-'+kind+'] ';
  const option=(kind,key)=>stage(kind)+'[data-create-batch-field="'+key+'"]';
  const draft=kind=>run(kind=>TAStudioDrafts.findSaved(JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).creationBatchId,kind),kind);
  const start=async kind=>{
    await run(kind=>{
      NIJANStudio.selectKit();TAUI.go('studio');
      const boxes=[...document.querySelectorAll('[data-module]')];
      for(const box of boxes)box.checked=box.dataset.module===kind;
      boxes[0].dispatchEvent(new Event('change',{bubbles:true}));
    },kind);
    await input('#ai-brief','Harbor');
  };
  await open('index');api.attach('1.3');
  try{
    await run(async()=>{
      TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true});TAI18n.apply();
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Pilot',description:'East gate.',scenario:'Harbor.',first_mes:'Bell.'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await NIJANModel.ready;
      NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:'https://offline.invalid/v1',key:'fake-only',model:'writer',
        maxOutputTokens:65536,contextWindow:128000,reasoningEffort:'medium'});
      await NIJANModel.flushCredentials();
      NIJANStudio.selectKit();TAUI.go('studio');
    });
    await install();
    assert.equal(await run(()=>document.querySelector('[data-blueprint-new]').disabled),false);
    await press('[data-blueprint-new]');
    await ready('section.world-blueprint[role=region] [data-bp-field=title]');
    assert.deepEqual(await run(()=>[!!document.querySelector('dialog.world-blueprint'),document.querySelector('#app').inert,
      document.querySelector('[data-bp-advanced]').open]),[false,false,false]);
    await input('[data-bp-field=title]','Harbor notebook');
    await press(bp('manual'));
    assert.equal(await run(()=>document.querySelector('[data-bp-row-advanced]').open),false);
    await press('[data-bp-view=advanced]');
    assert.ok(await run(()=>[...document.querySelectorAll('[data-bp-row-advanced]')].every(el=>el.open)));
    for(const [theme,motion] of [['noir-couture','full'],['ivory-frost','gentle'],['jade-mist','off'],['starlight-amethyst','full'],['import','off']]){
      await run((id,motion)=>{
        TAI18n.save({motion});TAI18n.apply();
        const t=TAUI.ensureTheme();t.useRoomPalette=false;
        if(id==='import')t.kind='sillytavern';
        Object.assign(t.vars,TARoomTheme.presets.find(p=>p.id===(id==='import'?'ivory-frost':id)).vars);
        TAUI.applyTheme();
      },theme,motion);
      assert.equal(await run(()=>document.documentElement.dataset.motion),motion);
      await fits('.world-blueprint,.bp-header,.bp-body,.bp-row,.bp-extra,.bp-grid,.bp-actions,.bp-footer');
    }
    await run(()=>{
      const inputs=[...document.querySelectorAll('.bp-row [data-bp-field=selected]')];
      inputs.forEach(box=>{if(box.checked)box.click();});
      window.original=document.querySelector('.world-blueprint');
    });
    await press(bp('start'));
    await ready('.world-blueprint > [data-bp=open-messages]');
    await click('.world-blueprint > [data-bp=open-messages]');await ready('[data-message-center][open]');
    assert.ok(await run(()=>document.querySelector('[data-message-center]').innerText.includes(TAUI.t('先勾选要精写的条目。'))));
    const warning=await run(()=>document.querySelector('[data-message-card][data-expanded=true]').dataset.messageCard);
    await click('[data-messages-close]');
    await go('home');await press('[data-blueprint-dock] [data-bp=open-messages]');
    await ready('[data-message-center][open]');
    assert.equal(await run(()=>document.querySelector('[data-message-card][data-expanded=true]')?.dataset.messageCard),warning);
    await click('[data-messages-close]');await press(bp('return'));
    await press('.bp-row [data-bp-field=selected]');
    await enqueue({stream:true});await press(bp('start'));
    await wait(()=>document.querySelector('[data-bp-thought]')?.textContent==='Tide forecast','streamed reasoning');
    await run(()=>more());
    await wait(()=>document.querySelector('[data-bp-stream]')?.textContent.includes('First pier'),'streamed text');
    await run(()=>window.dispatchEvent(new CustomEvent('nijan-task',{detail:{
      id:'other-task',task:'world-blueprint:entry',phase:'writing',status:'running',output:'Unrelated body'}})));
    assert.ok(await run(()=>document.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await click('[data-shell=settings]');await ready('#set-close');await click('#set-close');
    await press(bp('open-messages'));await ready('[data-message-center][open]');await click('[data-messages-close]');
    for(const route of ['home','characters','lore']){
      await go(route);await ready('[data-blueprint-dock]');
      assert.ok(await run(()=>document.querySelector('[data-blueprint-dock]').textContent.includes('Harbor notebook') && !document.querySelector('#app').inert));
    }
    await fits('[data-blueprint-dock]');
    await press(bp('return'));
    assert.ok(await run(()=>original===document.querySelector('.world-blueprint') && original.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await run(()=>finishStream());await ready(bp('continue'));
    assert.match(await run(()=>document.querySelector('[data-bp-cache]').textContent),/\b64\b/);
    await enqueue({data:{continuation:' Another.',done:false}});
    await press(bp('continue'));
    await wait(()=>calls.length===2 && document.querySelector('[data-bp=continue]:enabled'),'intermediate continuation');
    await enqueue({data:{continuation:' End.',done:true}});await press(bp('continue'));
    await wait(()=>document.querySelector('[data-bp-field=content]')?.value==='First pier. Another. End.','completed entry');
    await press(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'closed');
    assert.deepEqual(await run(()=>{
      const panel=TAWorldBlueprintPanel,button=document.querySelector('[data-blueprint-new]');
      const host=document.createElement('div');
      panel.mountStudio(host,()=>({}),true);document.body.append(host);
      const busy=host.querySelector('[data-blueprint-new]');
      const states=[busy.disabled];panel.setTestEnabled('false');states.push(button.disabled);
      panel.setTestEnabled(false);panel.setTestEnabled('true');panel.open();
      states.push(button.disabled,button.textContent.endsWith(' · 暂未开放（重构中）'),button.title,
        !!document.querySelector('[data-world-blueprint]'));
      panel.setTestEnabled(true);states.push(button.disabled,button.title,busy.disabled);host.remove();
      return states;
    }),[true,false,true,true,'蓝图模式正在重构，将在后续版本重新开放。',false,false,'',true]);
    console.log('A · default non-modal session, busy and test gates, responsive themes, reasoning, cache and repeated continuation passed.');

    await run(()=>NIJANStudio.openPair('character',0));
    await input('[data-pair-note]','Polish');
    await press('[data-pair-batch-mode]');
    const group=(...cardFields)=>({title:cardFields[0],rationale:'Align',cardFields,entryIds:[],allowAddEntries:false});
    const revision=field=>({data:{summary:'Edit',suggestions:[{title:'Align',advice:'Set',
      sources:[{target:'character',id:0,field:'description',quote:'East gate.'}],changes:[{target:'character',id:0,field,value:'Fog.'}]}]}});
    await enqueue({data:{summary:'Two groups',groups:[group('description'),group('scenario','first_mes')]}});
    await press('[data-pair-action=revise]');await idle();await ready(batch('confirm'));
    assert.equal(await run(()=>calls.length),4);
    await fits('[data-pair-batch-card],[data-pair-group],.ai-pair-panel');
    await reload();await ready(batch('confirm'));assert.equal(await run(()=>calls.length),0);
    await enqueue(revision('description'),{cut:true,tokens:8192,raw:'{"suggestions":['});
    await press(batch('confirm'));await idle();await ready(batch('split'));
    assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),1);
    await press(batch('messages'));await ready('[data-message-center][open]');await click('[data-messages-close]');
    await enqueue(revision('scenario'),revision('first_mes'));await press(batch('split'));await idle();
    await ready('[data-pair-batch-card][data-status=completed]');
    assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),3);
    assert.deepEqual(await run(()=>calls.slice(-2).map(c=>c.writeScope.cardFields)),[['scenario'],['first_mes']]);
    await press('[data-plan] [data-apply]:not([hidden])');
    await wait(()=>TAUI.state.lib.characters[0].scenario==='Fog.','combined adoption');
    await press('#ai-undo');await wait(()=>TAUI.state.lib.characters[0].scenario==='Harbor.','combined undo');
    console.log('B · no drafting before confirmation, reload, partial preview, split recovery, adoption and undo passed.');

    // Open from the book editor, then exercise Studio's own refresh path.
    await run(async()=>{
      const book={id:0,name:'Chart',entries:[{...TAWorldEditor.createEntry(),id:0,comment:'Bay',content:'Bay.'}]};
      await TAUI.commitLibrary({...TAUI.state.lib,worldBooks:[book]});
      Object.assign(TAUI.state.sel,{book:'0',entry:'0'});
      TAUI.go('lore');
    });
    await press('[data-blueprint-expand]');await press(bp('manual'));
    await run(()=>{
      window.loreBlueprint=document.querySelector('.world-blueprint');
      [...document.querySelectorAll('.bp-row [data-bp-field=selected]')].slice(1).forEach(box=>{if(box.checked)box.click();});
    });
    await enqueue({stream:true});await press(bp('start'));
    await wait(()=>document.querySelector('[data-bp-thought]')?.textContent==='Tide forecast','lore request');
    await run(()=>more());
    await wait(()=>document.querySelector('[data-bp-phase]')?.textContent.includes(TAUI.t('正在接收正文')),'receiving content');
    await go('studio');await ready('[data-blueprint-dock]');
    await run(()=>{window.loreDock=document.querySelector('[data-blueprint-dock]');});
    for(const mode of ['create','pair']){
      await press('[data-mode='+mode+']');await ready('[data-blueprint-dock]');
      assert.ok(await run(()=>document.querySelectorAll('[data-blueprint-dock]').length===1 &&
        document.querySelector('[data-blueprint-dock]')===loreDock && loreDock.textContent.includes('Chart')));
    }
    await run(()=>{
      TAI18n.save({lang:'en'});TAI18n.apply();TAUI.renderStage();
      TAWorldBlueprintPanel.syncStage(document.querySelector('#stage'),'studio');
    });
    assert.ok(await run(()=>document.querySelectorAll('[data-blueprint-dock]').length===1 &&
      loreDock.querySelector('[data-bp=return]').textContent===TAUI.t('回到蓝图工作台') &&
      loreDock.textContent.includes(TAUI.t('正在接收正文'))));
    await press(bp('return'));await ready(bp('stop'));
    assert.ok(await run(()=>TAUI.state.route==='lore' && loreBlueprint===document.querySelector('.world-blueprint') &&
      loreBlueprint.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await press(bp('stop'));
    await wait(()=>NIJANModel.history().at(-1).status==='cancelled' &&
      document.querySelector('[data-bp-phase]').textContent.includes(TAUI.t('已停止')),'cancelled stream');
    const stopped=await run(()=>document.querySelector('[data-bp-phase]').textContent);
    assert.ok(await run(text=>{
      const count=NIJANModel.history().at(-1).bytesReceived;
      return count>0 && text===TAUI.t('已停止')+' · '+TAUI.t('bp.bytes',{count});
    },stopped));
    await go('studio');await ready('[data-blueprint-dock]');
    assert.ok(await run(text=>loreDock.textContent.includes(text),stopped));
    await press(bp('return'));
    await run(()=>{
      const record=NIJANModel.history().at(-1);
      window.dispatchEvent(new CustomEvent('nijan-task',{detail:{...record,status:'running',output:'Late body'}}));
    });
    assert.equal(await run(()=>document.querySelector('[data-bp-phase]').textContent),stopped);
    assert.doesNotMatch(await run(()=>document.querySelector('[data-bp-stream]').textContent),/Late body/);
    await press(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'closed expansion');
    await run(()=>{TAI18n.save({lang:'zh'});TAI18n.apply();});
    console.log('R1 · local warning, lore dock across Studio refresh, locale switch and terminal cancellation passed.');

    await start('world');
    await press(stage('world')+'summary');await press(option('world','enabled'));
    await set(option('world','count'),6);await set(option('world','length'),'short');
    const rows=Array.from({length:6},(_,i)=>'Pier '+i);
    await enqueue({data:{name:'Harbor',rows}},{cut:true,raw:'{"world":{"name":"Harbor","entries":[{"comment":"Pier 0","content":"Sea."},{"comment":"Cut'},
      {cut:true,raw:'{"world":{'},{cut:true,raw:'{"world":{'});
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>calls.slice(-3).map(c=>c.worldBatch.count)),[4,2,1]);
    assert.equal((await draft('world')).result.world.entries.length,1);
    await reload();await ready(stage('world')+'[data-create-batch-action=resume]');
    assert.equal(await run(()=>calls.length),0);
    await set(option('world','length'),'standard');
    await enqueue({batch:true},{batch:true},{batch:true});
    await press(stage('world')+'[data-create-batch-action=resume]');await idle();
    const book=(await draft('world')).result.world;
    assert.deepEqual(book.entries.map(e=>e.comment),rows);assert.equal(book.entries[0].content,'Sea.');
    assert.deepEqual(await run(()=>calls.map(c=>c.append.existing.length)),[1,2,4]);
    await input('#ai-brief','Rename the harbor');
    await enqueue({data:{world:{...book,name:'Outer harbor'}}});
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>[calls.length,calls.at(-1).brief,calls.at(-1).currentDraft.entries.length]),
      [4,'Rename the harbor',6]);
    assert.equal((await draft('world')).result.world.name,'Outer harbor');
    assert.equal(await run(()=>!!document.querySelector('[data-create-batch-world] [data-create-batch-status]')),false);
    await press('#ai-create-new');await start('character');
    await press(stage('card')+'summary');await press(option('card','enabled'));
    await set(option('card','alternateCount'),3);await press(option('card','includeInstructions'));
    await fits('.ai-create,.bp-grid,.bp-extra');
    await enqueue(...[{name:'Sailor',description:'Heading east.'},{first_mes:'Hello',mes_example:'Wave'},
      {alternate_greetings:['A','B']},{alternate_greetings:['C']},{system_prompt:'Guide',post_history_instructions:'End'}]
      .map(character=>({data:{character}})));
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>calls.slice(-5).map(c=>c.characterPass.pass)),[1,2,3,3,4]);
    const character=(await draft('character')).result.character;
    assert.deepEqual(character.alternate_greetings,['A','B','C']);assert.equal(character.system_prompt,'Guide');
    const count=await run(()=>calls.length);
    await input('#ai-creation-message','Turn west.');
    await enqueue({data:{character:{...character,description:'Heading west.'}}});
    await press('#ai-create-adjust');await idle();
    assert.equal(await run(()=>calls.length),count+1);
    assert.match(await run(()=>calls.at(-1).instruction),/Turn west\./);
    assert.equal((await draft('character')).result.character.description,'Heading west.');
    await reload();await ready('#ai-create');
    assert.equal(await run(()=>!!document.querySelector('[data-create-batch-card] [data-create-batch-status]')),false);
    assert.equal((await draft('character')).adaptive,undefined);

    await press('#ai-create-new');await start('character');
    await press(stage('card')+'summary');await press(option('card','enabled'));
    await set(option('card','alternateCount'),0);await press(option('card','includeInstructions'));
    await enqueue({data:{character:{name:'Keeper'}}},{data:{character:{first_mes:'Hello'}}},
      {data:{character:{name:'Invalid final pass'}}});
    await press('#ai-create');await idle();
    const skip=stage('card')+'[data-create-batch-action=skip]';
    await input('#ai-brief','');await press(skip);await idle();
    assert.equal(await run(()=>JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).adaptive.character.progress.cursor),2);
    await input('#ai-brief','Harbor');await press(skip);
    await ready(stage('card')+'[data-create-batch-status=completed]');await idle();
    assert.equal(await run(()=>calls.length),3);
    await reload();await ready(stage('card')+'[data-create-batch-status=completed]');
    const skipped=await draft('character');
    assert.equal(skipped.adaptive.done,true);assert.equal(skipped.adaptive.cursor,3);
    assert.equal(skipped.result.character.name,'Keeper');assert.equal(skipped.result.character.first_mes,'Hello');
    assert.equal(await run(()=>calls.length),0);
    console.log('C · AIMD 4/2/1 salvage, ordered passes, revision, regeneration and durable final skip passed.');

    await enqueue({raw:'{"character":{"name":"cut',cut:true,tokens:5000});
    await run(async()=>{try{await NIJANModel.runTask('create:character',{brief:'test'});}catch(e){if(e.code!=='incomplete-output')throw e;}});
    await run(()=>TAUI.openSettings());
    await wait(()=>document.querySelector('[data-model-observed]')?.textContent.includes('5000'),'observed peak');
    assert.equal(await run(()=>document.querySelector('[data-model-budget]').dataset.modelBudget),'observed');
    await input('#model-max-output','24000');
    await wait(()=>!document.querySelector('[data-model-observed]') && document.querySelector('[data-model-budget]')?.textContent.includes('24000'),'manual limit');
    await input('#model-id','new-writer');
    await wait(()=>document.querySelector('[data-model-budget]')?.dataset.modelBudget==='conservative','new model fallback');
    await input('#model-max-output','32000');
    await wait(()=>document.querySelector('[data-model-budget]')?.textContent.includes('32000'),'second manual limit');
    await input('#set-base','https://new.invalid/v1');
    await wait(()=>document.querySelector('[data-model-budget]')?.dataset.modelBudget==='conservative','new endpoint fallback');
    await click('#set-close');
    assert.deepEqual(await run(()=>unexpected),[]);
    console.log('D · observed peak, manual override and automatic model reset passed.');
  }catch(e){
    console.error(await run(()=>({stage:document.querySelector('#stage')?.innerText.slice(0,1100),
      error:NIJANModel.history().at(-1)?.error,calls:window.calls?.length,unexpected:window.unexpected,
      request:window.calls?.at(-1)?.worldOutline,observed:NIJANModel.observedOutputLimit(),
      status:document.querySelector('#ai-status')?.textContent,toast:document.querySelector('#toasts')?.innerText})));
    throw e;
  }finally{if(api.isAttached())api.detach();}
});
