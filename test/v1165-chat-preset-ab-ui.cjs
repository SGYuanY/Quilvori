/* Real preload, isolated IndexedDB and an ST profile. Intercept only the
   model provider, file chooser and native folder chooser. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
require('../js/png');
const {app,BrowserWindow,dialog,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'preset-ab-device'),external=[],errors=[];
app.setPath('userData',device);app.setPath('sessionData',device);
app.on('browser-window-created',(_,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((request,done)=>{
  const network=/^(https?|wss?|ftp):/i.test(request.url);
  if(network)external.push(request.url);
  done({cancel:network});
}));
require('../electron/main');

app.whenReady().then(async()=>{
  const win=BrowserWindow.getAllWindows()[0],api=win.webContents.debugger;
  let expectDiscard=false,confirmations=0;
  dialog.showMessageBoxSync=(owner,options)=>{
    // The unload handler catches native errors, so fail the fixture explicitly.
    try{
      assert.ok(expectDiscard,'unexpected native confirmation');
      assert.equal(owner,win);
      assert.equal(options.defaultId,0);assert.equal(options.cancelId,0);
      expectDiscard=false;confirmations++;
      return 1;
    }catch(error){console.error(error);app.exit(1);throw error;}
  };
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description,180);
  const present=q=>wait(selector=>!!document.querySelector(selector),q,q);
  const click=q=>run(selector=>{
    const node=document.querySelector(selector);
    if(!node?.getClientRects().length || node.matches(':disabled') || node.closest('[inert]'))
      throw Error('Unavailable control '+selector+' '+document.querySelector('.cp-message')?.textContent);
    node.click();
  },q);
  const edit=(q,value)=>run((selector,value)=>{
    const node=document.querySelector(selector);
    if(!node || node.matches(':disabled'))throw Error('Input unavailable '+selector);
    node.value=value;
    if(node.value!==String(value))throw Error('Invalid option '+value);
    node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },q,value);
  const open=async page=>{
    await win.loadFile(path.join(__dirname,'..',page+'.html'));
    await waitForWorkbench(run,page);
  };
  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  const profile=path.join(await fs.realpath(sandbox),'test-st','data','reader'),file=path.join(profile,'characters','Mira.png');
  await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(path.join(profile,'settings.json'),'{}');
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[profile]});
  await waitForWorkbench(run,'index');
  await run(async()=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary();
    const meta=edition=>({extensions:{depth_prompt:{prompt:'',depth:4,role:'system',vendor:{edition}}}});
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mira',description:'Harbor',first_mes:'Hello',
      system_prompt:'Card only',stMetadata:{...meta('ccv3'),pngAlternate:{keyword:'chara',...meta('chara')}}},
      {id:'00',name:'Other',description:'山'.repeat(6000)}];
    lib.worldBooks=[{id:'0',name:'Harbor',entries:[]}];
    lib.promptPresets=[{id:0,name:'Old',blocks:[{id:0,name:'Style',enabled:true,content:'Legacy terms'}]}];
    lib.chatPresets=[0,'00'].map((id,i)=>{
      const order=ids=>ids.map(identifier=>({identifier,enabled:true}));
      const preset=TAChatPresets.importNativePreset({top_p:i?0.9:0.3,top_k:30,temperature:1.1,seed:0,prompts:[
        {identifier:0,name:'Style',content:i?'Right draft':'Left draft',role:'system'},
        {identifier:'historyOnly',content:'Other scope'},{identifier:'private',content:'PRIVATE_SENTINEL'},
        {identifier:'chatHistory',marker:true}],prompt_order:[
          {character_id:0,order:order(['0','private','chatHistory'])},
          {character_id:'00',order:order(['historyOnly','chatHistory'])}]},{name:i?'Shore':'Sea',id}).preset;
      preset.meta.activeScopeId=0;preset.meta.noSendIdentifiers=['private'];
      return preset;
    });
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:'https://fixture.invalid/v1',useDesktopProxy:false,
      model:'writer',key:'offline-only',contextWindow:128000,maxOutputTokens:1024});
    await NIJANModel.flushCredentials();
  });
  await open('characters');await click('[data-act=view-edit]');
  await present('[data-depth-state]');
  const depthState=()=>run(()=>document.querySelector('[data-depth-state]').dataset.depthState);
  assert.equal(await depthState(),'unedited');
  await click('[data-fold=depth_prompt] .fold-name');
  assert.ok(await run(()=>document.querySelector('[data-depth-prompt][data-no-translate]').getClientRects().length>0));
  await click('[data-depth-quick="0"]');
  assert.equal(await run(()=>document.querySelector('[data-depth-value]').value),'0');
  assert.equal(await run(()=>document.querySelector('[data-depth-quick="0"]').getAttribute('aria-pressed')),'true');
  await edit('[data-depth-role]','assistant');await edit('[data-depth-prompt]','Remember {{char}}');
  assert.equal(await depthState(),'set');
  async function exportCard(prompt){
    const result=await run(async()=>{
      if(!await TAUI.flush())throw Error('Card save failed');
      const card=TAStore.byId(TAUI.state.lib.characters,'0');
      const bytes=await TACharacterEditor.makeCardPng(card,null);
      return {local:card.stMetadata,json:TAFormats.characterToCard(card),variants:TAPng.cardVariants(bytes)};
    });
    assert.doesNotMatch(JSON.stringify([result.json,result.variants]),/depthPromptState/);
    assert.equal(result.json.data.extensions.depth_prompt.prompt,prompt);
    for(const edition of ['chara','ccv3']){
      const meta=edition==='chara'?result.local.pngAlternate:result.local;
      const expected={prompt,depth:0,role:'assistant',vendor:{edition}};
      assert.deepEqual(meta.extensions.depth_prompt,expected);
      assert.deepEqual(result.variants[edition].data.extensions.depth_prompt,expected);
    }
  }
  await exportCard('Remember {{char}}');
  const sync=async action=>{
    if(action)await click('[data-st-sync='+action+']');
    await wait(()=>document.querySelector('#st-sync')?.getAttribute('aria-busy')==='false','ST '+action);
    const [kind,text]=await run(()=>{const el=document.querySelector('[data-st-sync=status]');return [el.dataset.kind,el.textContent];});
    assert.notEqual(kind,'error',text);
    if(['apply','rollback'].includes(action))assert.equal(kind,'success',text);
  };
  const install=async()=>{
    if(!await run(()=>document.querySelector('#st-bundle').open))await click('#st-bundle > summary');
    await click('#st-bundle [data-install]');await sync();await sync('browse');await sync('apply');
  };
  await install();await click('[data-st-sync=close]');
  const saved=await fs.readFile(file);
  assert.equal(TAPng.cardVariants(saved).chara.data.extensions.depth_prompt.prompt,'Remember {{char}}');
  await click('[data-clear-depth-prompt]');assert.equal(await depthState(),'cleared');
  await exportCard('');
  await install();
  const cleared=TAPng.cardVariants(await fs.readFile(file));
  for(const edition of ['chara','ccv3'])assert.deepEqual(cleared[edition].data.extensions.depth_prompt,
    {prompt:'',depth:0,role:'assistant',vendor:{edition}});
  await sync('rollback');assert.deepEqual(await fs.readFile(file),saved);await click('[data-st-sync=close]');
  console.log('Verified depth intent in the editor, both PNG variants, real desktop install, clear and byte-exact rollback.');

  api.attach('1.3');
  const viewport=async width=>{
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
  };
  const layout=async(stage,refresh)=>{
    for(const width of [390,1440]){
      await viewport(width);
      for(const lang of ['zh','en','ja','ru','ko','th']){
        await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
        await refresh();
        const state=await run(async stage=>{
          await document.fonts.ready;
          const panel=document.querySelector(stage),select=panel.querySelector('select[data-ab-pick=preset],select[data-assembler-pick=preset],select[data-playtest-pick=preset]');
          const overflow=['html','#stage',stage,'.ab-pair','.ab-sampling','.assembler-pickers','.assembler-metrics']
            .flatMap(q=>[...document.querySelectorAll(q)].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
              .map(el=>[q,el.clientWidth,el.scrollWidth]));
          return {overflow,lang:TAI18n.prefs.lang,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
            motion:getComputedStyle(panel).animationName,bare:select.options[0].textContent,expected:TAUI.t('不选用（裸连）'),
            native:select.selectedOptions[0].dataset.presetKind,
            label:panel.querySelector('[data-ab-param=top_p] [data-sampling-status]')?.textContent};
        },stage);
        assert.deepEqual(state.overflow,[],stage+' '+lang+' '+width+'px '+JSON.stringify(state.overflow));
        assert.equal(state.lang,lang);assert.equal(state.bare,state.expected);
        assert.equal(state.native,'native');
        if(lang!=='zh')assert.doesNotMatch(state.bare,/裸连/);
        if(reduced)assert.ok(state.reduced);
        if(stage==='[data-ab-panel]'){
          assert.match(state.label,/top_p = 0\.3/);assert.doesNotMatch(state.label,/sampling\./);
          if(state.reduced)assert.equal(state.motion,'none');
        }
      }
    }
  };
  const model=()=>run(async()=>{
    await NIJANModel.ready;
    window.sent=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://fixture.invalid/v1/chat/completions')throw Error('Unexpected endpoint');
      const request=JSON.parse(options.body);
      sent.push(request);
      const usage={prompt_tokens:12,completion_tokens:4};
      if(request.top_p===0.9)usage.prompt_tokens_details={cached_tokens:6};
      return Response.json({choices:[{message:{content:'Reply '+request.top_p},finish_reason:'stop'}],usage});
    };
  });
  await model();
  const ab=(key,field='preset')=>'[data-ab-side='+key+'] [data-ab-pick='+field+']';
  const compare=async()=>{
    await click('[data-ab-compare]');await present('[data-ab-delta]');
    return run(()=>['a','b'].map(k=>document.querySelector('[data-ab-messages='+k+']').textContent));
  };
  await click('[data-ab-toggle]');await edit('[data-ab-input]','Meet me');
  await edit(ab('a'),'native:0');await edit(ab('b'),'native:00');
  await run(()=>{
    const doc=TAUI.state.lib.chatPresets[0];
    doc.rawParams.extensions={vendor:'x'.repeat(3*1024**2)};
    doc.rawParams.new_chat_prompt='TEMPLATE_SENTINEL';
    doc.rawParams.top_a=0.25;
  });
  await click('[data-ab-freeze=a]');
  assert.equal(await run(q=>document.querySelector(q).disabled,ab('a')),true);
  const initial=await compare();
  assert.match(initial[0],/Left draft/);assert.match(initial[1],/Right draft/);
  assert.equal(await run(()=>document.querySelectorAll('[data-ab-param=extensions],[data-ab-param=new_chat_prompt]').length),0);
  assert.ok(await run(()=>!!document.querySelector('[data-ab-param=top_a] [data-sampling-status=saved-inactive]')));
  await run(()=>{
    const doc=TAUI.state.lib.chatPresets[0];
    doc.prompts[0].content='Edited after freeze';doc.rawParams.top_p=0.45;
    delete doc.rawParams.extensions;delete doc.rawParams.new_chat_prompt;delete doc.rawParams.top_a;
  });
  await edit(ab('b'),'native:0');
  const sameId=await compare();
  assert.equal(sameId[0],initial[0]);assert.match(sameId[1],/Edited after freeze/);
  assert.ok(await run(()=>document.querySelector('[data-ab-param=top_p]').textContent.includes('0.45')));
  await run(()=>{
    const doc=TAUI.state.lib.chatPresets[0];
    doc.prompts[0].content='Left draft';doc.rawParams.top_p=0.3;
  });
  await edit(ab('b'),'native:00');await compare();
  assert.doesNotMatch(initial.join(''),/PRIVATE_SENTINEL/);
  assert.ok(await run(()=>document.querySelector('[data-ab-param=top_p][data-ab-changed]') &&
    document.querySelector('.ab-sampling')?.classList.contains('ab-diff-only') &&
    document.querySelectorAll('[data-ab-param=top_k] [data-sampling-status=saved-inactive]').length===2));
  await click('[data-ab-sampling-toggle]');
  assert.equal(await run(()=>document.querySelector('.ab-sampling')?.classList.contains('ab-diff-only')),false);
  await click('[data-ab-sampling-toggle]');
  assert.equal(await run(()=>document.querySelector('.ab-sampling')?.classList.contains('ab-diff-only')),true);
  await edit(ab('b'),'native:0');await edit(ab('b','scope'),'00');
  const scopes=await compare();assert.equal(scopes[0],initial[0]);assert.match(scopes[1],/Other scope/);
  await edit(ab('b'),'');assert.match((await compare())[1],/Card only/);
  await edit(ab('b'),'0');assert.match((await compare())[1],/Legacy terms/);
  await edit(ab('b'),'native:00');await click('[data-ab-freeze=b]');
  const protocol=value=>run(async protocol=>{
    NIJANModel.save({...NIJANModel.load(),protocol});
    await NIJANModel.flushCredentials();
  },value);
  await protocol('responses');await compare();
  assert.equal(await run(()=>document.querySelectorAll('[data-ab-param=seed] [data-sampling-status=saved-inactive]').length),2);
  await protocol('chat');await compare();
  assert.equal(await run(()=>document.querySelectorAll('[data-ab-param=seed] [data-sampling-status=applied]').length),2);
  assert.equal(await run(()=>sent.length),0);
  await click('[data-ab-run]');
  await wait(()=>document.querySelector('[data-ab-reply=b]')?.textContent==='Reply 0.9' && !document.querySelector('[data-ab-run]').disabled,'dual model replies');
  assert.deepEqual(await run(()=>sent.map(r=>[r.top_p,r.temperature,r.seed,'top_k' in r])),[[0.3,1.1,0,false],[0.9,1.1,0,false]]);
  assert.doesNotMatch(await run(()=>JSON.stringify(sent)),/PRIVATE_SENTINEL/);
  assert.deepEqual(await run(()=>['a','b'].map(k=>document.querySelector('[data-ab-usage='+k+']').textContent)),await run(()=>{
    const usage=[TAUI.t('model.inputTokens',{count:12}),TAUI.t('model.outputTokens',{count:4})].join(' · ');
    return [usage,usage+' · '+TAUI.t('model.cachedInputTokens',{count:6})];
  }));
  await click('[data-ab-freeze=b]');
  await layout('[data-ab-panel]',compare);
  assert.equal(await run(()=>sent.length),2);
  console.log('Verified independent A/B snapshots, dual presets, dual scopes, legacy and direct chat, request sampling and actual usage.');

  await open('prompts');
  await present('[data-cp-view=shelf]');
  await click('[data-cp-open]');
  await present('.cp-params');
  await click('.cp-params > summary');
  const status=()=>run(()=>[...document.querySelectorAll('.cp-params [data-sampling-status]')].map(el=>[el.dataset.samplingStatus,el.textContent]));
  assert.ok((await status()).some(([state,text])=>state==='applied' && text.includes('top_p = 0.3')));
  await edit('[data-cp-field=top_p]','2');
  assert.ok((await status()).some(([state,text])=>state==='clamped' && text.includes('top_p = 1')));
  await protocol('responses');
  await wait(()=>[...document.querySelectorAll('.cp-params [data-sampling-status=saved-inactive]')]
    .some(el=>el.textContent.includes('seed') && el.textContent.includes('responses')),'protocol status refresh');
  await protocol('chat');
  assert.ok(await run(()=>TAChatPresetPanel.unsaved()));
  expectDiscard=true;
  await open('studio');
  assert.equal(confirmations,1);
  assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.chatPresets,0).rawParams.top_p),0.3);
  await model();
  await click('[data-mode=context]');await present('[data-assembler-panel]');
  await edit('[data-assembler-pick=card]','0');
  await edit('[data-assembler-pick=preset]','native:0');
  await run(()=>{TAUI.copyText=text=>{window.preview=text;};});
  await click('[data-assembler-copy]');
  assert.equal(await run(()=>window.preview),'[system]\nLeft draft');
  await click('.assembler-block summary');
  await wait(()=>document.querySelector('.assembler-block pre')?.textContent==='Left draft','expanded native preview');
  assert.doesNotMatch(await run(()=>document.querySelector('.assembler-blocks').textContent),/PRIVATE_SENTINEL/);
  await edit('[data-assembler-pick=scope]','00');
  await click('[data-assembler-copy]');
  assert.equal(await run(()=>window.preview),'[system]\nOther scope');
  // Exercise a still-open preview after its document or scope is removed.
  const missing=await run(()=>{
    const lib=TAUI.state.lib,doc=lib.chatPresets[0],scope=doc.prompt_order.pop();
    const state=field=>{
      TAUI.renderStage();
      const selected=document.querySelector('[data-assembler-pick='+field+']').selectedOptions[0];
      const warning=document.querySelector('[data-assembler-panel] .assembler-warning');
      return selected.disabled && !warning.hidden && warning.textContent===selected.textContent &&
        document.querySelector('[data-assembler-copy]').disabled;
    };
    const lostScope=state('scope');
    doc.prompt_order.push(scope);lib.chatPresets.shift();
    const lostPreset=state('preset');
    lib.chatPresets.unshift(doc);TAUI.renderStage();
    return [lostScope,lostPreset];
  });
  assert.deepEqual(missing,[true,true]);
  await edit('[data-assembler-pick=preset]','');
  assert.ok(await run(()=>!document.querySelector('[data-assembler-bare]').hidden));
  await edit('[data-assembler-pick=preset]','native:0');
  await layout('[data-assembler-panel]',()=>present('[data-assembler-pick=scope]'));
  assert.equal(await run(()=>sent.length),0);
  await click('[data-mode=playtest]');await present('[data-playtest-pick=card]');
  await edit('[data-playtest-pick=card]','0');
  await edit('[data-playtest-pick=preset]','native:00');await edit('[data-playtest-pick=scope]','00');
  await layout('.playtest-config',()=>present('[data-playtest-pick=scope]'));
  await edit('[data-playtest-input]','Meet me');await click('[data-playtest-action=send]');
  await wait(()=>document.querySelector('.playtest-message:last-child .playtest-text')?.textContent==='Reply 0.9','one-sided sampling');
  const single=await run(()=>sent);
  assert.equal(single.length,1);assert.equal(single[0].top_p,0.9);
  assert.match(JSON.stringify(single[0].messages),/Other scope/);
  assert.doesNotMatch(JSON.stringify(single),/PRIVATE_SENTINEL|Right draft/);
  console.log('Verified live protocol hints, offline preview and sandbox across six locales at 390/1440px, reduced motion',reduced);
  api.detach();

  await run(async()=>{
    TAI18n.save({lang:'zh'});TAI18n.apply();
    const lib=structuredClone(TAUI.state.lib);
    lib.characters[0].description='海'.repeat(6000);
    await TAUI.commitLibrary(lib);NIJANStudio.openPair('character',0);
  });
  const batch='[data-pair-batch-mode]',revise='[data-pair-action=revise]';
  const toggleState=()=>run(()=>{
    const box=document.querySelector('[data-pair-batch-mode]'),hint=document.querySelector('[data-pair-batch-hint]');
    return [box.checked,box.disabled,hint.hidden,hint.textContent];
  });
  await present(batch);
  assert.deepEqual((await toggleState()).slice(0,3),[true,false,false]);
  await click(batch);
  const off=await toggleState();
  assert.deepEqual(off.slice(0,3),[false,false,false]);
  assert.equal(off[3],await run(()=>{
    const n=document.querySelector('[data-pair-batch-hint]').textContent.match(/\d+/)[0];
    return TAUI.t('pair.batchOffHint',{count:n});
  }));
  await click(batch);assert.deepEqual((await toggleState()).slice(0,3),[true,false,false]);await click(batch);
  await edit('[data-pair-note]','Clarify the route');
  const id=await run(async()=>{
    await NIJANStudio.flushPersist();
    return document.querySelector('.creation-sessions').dataset.sessionId;
  });
  assert.ok(id);
  await open('studio');await present('.creation-sessions');
  await run(async id=>{await NIJANModel.ready;await TACreationSessionsPanel.open(id);},id);
  await present(batch);
  assert.deepEqual(await toggleState(),off);
  await run(()=>{
    window.calls=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://fixture.invalid/v1/chat/completions')throw Error('Wrong endpoint');
      const request=JSON.parse(options.body),input=JSON.parse(request.messages.at(-1).content);
      calls.push({input,task:NIJANModel.history().at(-1).task});
      if(calls.length===1)await new Promise(resolve=>{window.releasePair=resolve;});
      const change={target:'character',id:0,field:'description',value:'New route'};
      const item={title:'Route',advice:'Clarify',sources:[{target:'character',id:'0',field:'description',quote:'海海海'}],
        changes:input.intent==='advice'?[]:[change]};
      const content=JSON.stringify({summary:'Review',suggestions:[item]});
      return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
    };
  });
  await click(revise);
  await wait(()=>!!window.releasePair && document.querySelector('[data-pair-batch-mode]').disabled,'batch disabled while revising');
  assert.deepEqual(await run(()=>calls.map(row=>row.task)),['pair-review']);
  await run(()=>releasePair());
  await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-operation]'),'single-pass revision');
  await click('[data-pair-action=advice]');
  await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-pair-follow]'),'review advice');
  await click('[data-pair-follow]');
  await wait(()=>!NIJANStudio.running() && calls.length>=3,'revise from checked advice');
  const calls=await run(()=>calls.map(row=>[row.task,row.input.intent,!!row.input.selectedAdvice]));
  assert.deepEqual(calls,[['pair-review','revise',false],['pair-review','advice',false],['pair-review','revise',true]]);
  assert.equal((await toggleState())[0],false);
  await edit('[data-pair-card]','00');assert.deepEqual((await toggleState()).slice(0,2),[true,false]);
  await click(batch);await edit('[data-pair-book]','0');
  assert.deepEqual((await toggleState()).slice(0,2),[true,false]);
  console.log('Verified automatic batching, opt-out, restore, direct and advice revisions, busy protection and target resets.');

  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Native A/B and batch opt-out passed with zero external requests and zero console or CSP errors.');
}).then(()=>app.exit(0),error=>{console.error(error.stack || error);app.exit(1);});
