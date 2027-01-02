/* Real preload, isolated IndexedDB and an ST profile. Intercept only the
   model provider, file chooser and native folder chooser. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {app,BrowserWindow,dialog,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'chat-preset-device'),external=[],errors=[];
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
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description,180);
  const button=key=>'[data-cp="'+key+'"]',field=key=>'[data-cp-field="'+key+'"]';
  const fragments=()=>run(()=>TAUI.openAddress('prompts.html?tab=authoring'));
  const closeFragments=async()=>{
    await click('dialog[open] [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'closed snippet library');
  };
  const present=q=>wait(selector=>!!document.querySelector(selector),q,q);
  const click=q=>run(selector=>{
    const node=document.querySelector(selector);
    if(!node?.getClientRects().length || node.matches(':disabled') || node.closest('[inert]'))
      throw Error('Unavailable control '+selector+' '+document.querySelector('.cp-message')?.textContent);
    node.click();
  },q);
  const act=async key=>{
    if(key==='revise')await click(button('ai-hub'));
    if(key==='close' && await run(()=>!!document.querySelector('.cp-ai-drawer')))key='ai-close';
    if(await run(q=>!!document.querySelector(q)?.closest('.cp-more-menu:not(:popover-open)'),button(key)))
      await click(button('more-tools'));
    return click(button(key));
  };
  const edit=(q,value)=>run((selector,value)=>{
    const node=document.querySelector(selector);
    if(!node || node.matches(':disabled'))throw Error('Input unavailable '+selector);
    node.value=value;
    if(node.value!==String(value))throw Error('Invalid option '+value);
    node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },q,value);
  const dialogIdle=()=>wait(()=>!document.querySelector('.cp-dialog[aria-busy=true]'),'dialog idle');
  const closed=()=>wait(()=>!document.querySelector('dialog.cp-dialog,.cp-ai-drawer'),'closed dialog');
  const finish=async key=>{await act(key);await closed();};
  const current=()=>run(()=>TAStore.byId(TAUI.state.lib.chatPresets,document.querySelector('[data-cp-field=library]').value));
  const snapshots=id=>run(async id=>(await TAChatPresetHistory.read()).snapshots.filter(r=>TAStore.sameId(r.presetId,id)),id);
  const saved=()=>wait(()=>document.querySelector('[data-cp=save]')?.disabled &&
    document.querySelector('[data-cp=discard]')?.disabled && TAUI.state.save==='saved','commit');
  const sample=async name=>{
    if(!process.env.QUILVORI_SYNC_SAMPLE_DIR)return;
    // Hidden windows can stop delivering animation frames. Capture the
    // emulated viewport through the attached debugger after layout instead.
    await run(async()=>{await document.fonts.ready;return document.body.offsetHeight;});
    let timer;
    try{
      const {data}=await Promise.race([
        api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No screenshot for '+name)),10000);}),
      ]);
      await fs.writeFile(path.join(process.env.QUILVORI_SYNC_SAMPLE_DIR,name+'.png'),Buffer.from(data,'base64'));
    }finally{clearTimeout(timer);}
  };
  const setFile=(value,name='Cloud.json')=>run((value,name)=>{
    TAUI.pickFile=async()=>new File([JSON.stringify(value)],name,{type:'application/json'});
  },value,name);
  const open=async tab=>{
    await win.loadFile(path.join(__dirname,'..','prompts.html'),tab?{query:{tab}}:{});
    await waitForWorkbench(run,'prompts');
  };
  await waitForWorkbench(run,'index');
  if(process.env.QUILVORI_PRESET_BENCH==='1'){
    await benchmark({win,api,run,open,click,act,present,finish});
    await win.loadFile(path.join(__dirname,'..','index.html'));
    await waitForWorkbench(run,'index');
  }
  await run(async()=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary();
    lib.promptPresets=[{id:0,name:'Legacy',blocks:[
      {id:0,name:'Legacy zero',role:'system',kind:'system',enabled:true,content:'Legacy body'}]}];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',description:'A guide.'}];
    lib.worldBooks=[{id:'0',name:'Harbor',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  await open('legacy');await present('#blocks');
  await open();api.attach('1.3');
  await present('[data-prompts-pane=native]');
  assert.equal(await run(()=>document.querySelectorAll('[data-prompts-tab]').length),0);
  await run(()=>TASearch.open({kind:'block',parentId:'0',id:0,field:'content'}));
  assert.deepEqual(await run(()=>[document.querySelector('[data-prompts-pane]').dataset.promptsPane,
    document.activeElement.dataset.block,document.activeElement.value]),['legacy','0','Legacy body']);
  await click('[data-prompts-native-link]');
  await click('[data-prompts-legacy-link]');await present('#st-sync-preset');await present('#new-preset');
  await fragments();await present('dialog[open] [data-preset-new]');await present('[data-prompts-pane=native]');
  await closeFragments();await act('new');await edit('dialog '+field('name'),'Starter');
  await finish('create');
  assert.equal((await current()).name,'Starter');
  await act('convert');await finish('convert-confirm');
  assert.equal((await current()).prompts.filter(p=>p.marker).length,8);
  assert.equal(await run(()=>TAUI.state.lib.promptPresets[0].blocks[0].content),'Legacy body');
  const payload=await run(()=>{
    const p=TAChatPresets.createDefaultChatPreset('Cloud'),raw=TAChatPresets.exportNativePreset(p);
    raw.prompts.unshift({identifier:0,name:'Private',content:'PRIVATE_SENTINEL',role:'system'},
      {identifier:'depth',name:'A'.repeat(100),content:'At night',role:'assistant',injection_position:1,injection_depth:5});
    raw.prompt_order[1].character_id=0;
    raw.prompt_order[1].order.unshift({identifier:'0',enabled:true},{identifier:'depth',enabled:true});
    raw.prompt_order.reverse();
    raw.reverse_proxy='DEVICE_PROXY';raw.api_key='DEVICE_KEY';raw.custom_include_headers='DEVICE_HEADER';
    raw.vendor={keep:42,openai_model:'DEVICE_MODEL'};
    return raw;
  });
  await setFile(payload);
  await act('import');await present('[data-cp-dialog=import]');
  const report=await run(()=>document.querySelector('[data-cp-report]').textContent);
  assert.match(report,/reverse_proxy/);assert.match(report,/vendor.openai_model/);assert.doesNotMatch(report,/DEVICE_/);
  await finish('import-confirm');
  const imported=await current();
  assert.equal(imported.meta.activeScopeId,0);assert.deepEqual(imported.rawParams.vendor,{keep:42});
  assert.doesNotMatch(JSON.stringify(imported),/DEVICE_/);
  await click('[data-cp-block="0"]');await click(field('lockedIdentifiers'));await click(field('noSendIdentifiers'));
  assert.ok(await run(()=>document.querySelector('[data-cp-field=content]').matches(':disabled')));
  await click('[data-cp-block=chatHistory]');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=content]')),null);
  await run(()=>{document.querySelector('.cp-params').open=true;});
  await edit(field('temperature'),'0.32');await act('save');await saved();
  const locked=await current();
  assert.deepEqual(locked.meta.lockedIdentifiers,[0]);assert.deepEqual(locked.meta.noSendIdentifiers,[0]);
  assert.equal(locked.rawParams.temperature,0.32);
  assert.deepEqual((await snapshots(locked.id)).map(r=>r.value),[imported]);
  const captureDownloads=()=>run(()=>{window.presetDownloads=[];TAUI.downloadJson=(name,data)=>presetDownloads.push({name,data});});
  await captureDownloads();
  await act('export');await present('[data-cp-dialog=export]');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=include-private]').checked),false);
  await finish('export-confirm');
  assert.doesNotMatch(JSON.stringify(await run(()=>presetDownloads)),/PRIVATE_SENTINEL|DEVICE_/);
  await act('export');await click(field('include-private'));await act('export-confirm');await dialogIdle();
  assert.equal(await run(()=>presetDownloads.length),1);
  assert.equal(await run(()=>document.querySelector('.cp-message').hidden),false);
  await click(field('ack-private'));await finish('export-confirm');
  assert.equal(await run(()=>presetDownloads[1].data.prompts[0].content),'PRIVATE_SENTINEL');
  await act('history');await present('[data-cp-dialog=history] .cp-version summary');
  await click('.cp-version summary');await present(button('snapshot-export'));await act('snapshot-export');
  await present('[data-cp-dialog=export]');await act('export-confirm');await dialogIdle();
  assert.equal(await run(()=>presetDownloads.length),3);
  assert.doesNotMatch(JSON.stringify(await run(()=>presetDownloads.at(-1))),/PRIVATE_SENTINEL/);
  await finish('close');

  // A failed snapshot must abort the library write, even after reloading.
  assert.ok(await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);lib.chatPresets[0].name='DO NOT COMMIT';
    try{await TAUI.commitLibrary(lib,[],false,null,{chatPresetSnapshots:[{invalid:true}]});return false;}
    catch{return true;}
  }));
  await open();await captureDownloads();
  await present('[data-cp-view=shelf]');
  assert.equal(await run(()=>document.querySelectorAll('.cp-shelf-card').length),3);
  assert.doesNotMatch(await run(()=>document.querySelector('[data-cp-view=shelf]').textContent),/PRIVATE_SENTINEL/);
  await click('[data-cp-open]');
  await present('[data-cp-view=editor][data-cp-mode=easy]');
  await click('[data-cp-mode=pro]');
  await present('[data-cp-view=editor][data-cp-mode=pro]');
  await click('[data-cp-mode=easy]');
  await present('[data-cp-view=editor][data-cp-mode=easy]');
  await click('[data-cp-tone=prose]');
  assert.equal(await run(()=>document.querySelector('[data-cp=save]').disabled),false);
  await act('discard');
  assert.deepEqual(await current(),locked);
  await act('stitch');await present('[data-cp-dialog=stitch]');
  assert.equal(await run(()=>document.querySelectorAll('[data-cp-source=chatHistory]').length),0);
  const zero='[data-cp-source="0"]';
  await click(zero);await edit(field('anchor-id'),'chatHistory');await edit(field('policy'),'overwrite');
  await act('preview-stitch');await dialogIdle();
  assert.ok(await run(()=>document.querySelector('.cp-message').textContent===TAUI.t('chatPreset.locked')));
  assert.equal(await run(()=>!!document.querySelector('[data-cp=apply-stitch]')),false);
  await edit(field('policy'),'rename');await act('preview-stitch');await dialogIdle();
  assert.ok(await run(()=>document.querySelectorAll('.cp-stitch-card').length>=1 &&
    document.querySelector('.cp-raw-json')?.open===false),'human-readable stitch preview hides raw JSON by default');
  await finish('apply-stitch');
  const stitched=await current();
  assert.equal(stitched.prompts.find(p=>p.identifier==='0_2').content,'Legacy body');
  assert.deepEqual(stitched.prompt_order[1],locked.prompt_order[1]);
  assert.deepEqual((await snapshots(locked.id)).map(r=>r.value),[imported,locked]);
  await act('undo');await wait(()=>TAUI.state.lib.chatPresets[0].prompts.every(p=>p.identifier!=='0_2'),'undo stitch');
  assert.deepEqual(await current(),locked);
  await act('history');await present(field('limit'));await edit(field('limit'),'2');
  await act('limit');
  await wait(()=>document.querySelectorAll('dialog[open] [data-cp-snapshot]').length===2,'two snapshot summaries');
  assert.equal(await run(()=>document.querySelectorAll('dialog[open] [data-cp=restore]').length),0);
  await run(()=>document.querySelectorAll('dialog[open] [data-cp-snapshot]').forEach(d=>{d.open=true;}));
  await wait(()=>document.querySelectorAll('dialog[open] [data-cp=restore]').length===2,'snapshot limit');
  await finish('close');
  assert.equal((await snapshots(locked.id)).length,2);
  console.log('Verified native and legacy routes, legacy conversion, import report, lock, privacy, atomic abort, stitch and exact undo.');

  await run(async()=>{
    await NIJANModel.ready;
    NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:'https://fixture.invalid/v1',useDesktopProxy:false,
      model:'writer',key:'offline-only',contextWindow:128000});
    await NIJANModel.flushCredentials();
    window.requestBodies=[];
    window.fetch=async(_url,options)=>{
      requestBodies.push(options.body);
      const data=requestBodies.length===1?{changes:[{identifier:'main',content:'Revised visible line'}]}:
        requestBodies.length===2?{explanation:'Read-only commentary'}:
        {summary:'Weather',adaptedContent:'Mara looks at the rain.',adaptedKeys:[],notes:''};
      return Response.json({choices:[{message:{content:JSON.stringify(data)},finish_reason:'stop'}]});
    };
  });
  await act('revise');await present('[data-cp-dialog=revise]');
  for(const id of ['0','chatHistory'])assert.ok(await run(id=>document.querySelector(
    '[data-cp-field=revise-id][value="'+id+'"]').disabled,id));
  await click(field('revise-id')+'[value=main]');await edit(field('instruction'),'Polish this.');
  await act('inspect-revise');await dialogIdle();
  assert.equal(await run(()=>requestBodies.length),0,'reviewing the request budget is offline');
  await act('request-revise');await dialogIdle();
  assert.equal(await run(()=>document.querySelector('.cp-diff:last-child pre')?.textContent),'Revised visible line');
  assert.deepEqual(await current(),locked,'model changes wait for confirmation');
  await finish('apply-revise');
  const revised=await current();
  assert.equal(revised.prompts.find(p=>p.identifier==='main').content,'Revised visible line');
  assert.equal(revised.prompts[0].content,'PRIVATE_SENTINEL');
  assert.deepEqual((await snapshots(locked.id)).at(-1).value,locked);
  await act('structure');await present('.cp-channels');
  assert.equal(await run(()=>document.querySelectorAll('.cp-lane').length),8);
  assert.ok(await run(()=>!!document.querySelector('.cp-connected svg') && !!document.querySelector('.cp-depth')));
  await click('[data-cp-node="0"]');
  assert.equal(await run(()=>document.querySelector('.cp-detail pre[data-no-translate]').textContent),'PRIVATE_SENTINEL');
  await run(()=>{
    const node=document.querySelector('[data-cp-node="0"]');
    node.focus();node.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
  });
  assert.equal(await run(()=>document.activeElement.dataset.cpNode),'main');
  assert.equal(await run(()=>requestBodies.length),1,'local structure has no requests');
  await act('explain');await dialogIdle();
  assert.ok(await run(()=>document.querySelector('.cp-body').textContent.includes('Read-only commentary')));
  assert.deepEqual(await current(),revised);
  const log=await run(()=>({requests:requestBodies,records:NIJANModel.history().filter(r=>r.task.startsWith('chat-preset:'))}));
  assert.equal(log.requests.length,2);assert.equal(log.records.length,2);
  for(const body of log.requests)assert.match(body,/chatHistory/);
  assert.doesNotMatch(JSON.stringify(log),/PRIVATE_SENTINEL|DEVICE_/);
  await finish('locate');
  assert.equal(await run(()=>document.querySelector('[data-cp-block][aria-pressed=true]').dataset.cpBlock),'main');

  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
    for(const lang of ['en','ja','ru','ko','th','zh']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      const position=await run(()=>document.querySelector('[data-cp-field=position]').closest('label')
        .querySelector('.field-label').textContent);
      assert.equal(position,{zh:'注入位置',en:'Insertion position',ja:'挿入位置',ru:'Позиция вставки',
        ko:'삽입 위치',th:'ตำแหน่งแทรก'}[lang]);
      await act('structure');await present('.cp-channels');
      const view=await run(async()=>{
        await document.fonts.ready;
        const selectors=['html','#stage','[data-prompts-pane]','.cp-native','.cp-grid','.cp-editor','.cp-sequence','.cp-dialog',
          '.cp-body','.cp-lanes','.cp-node','.cp-detail','.cp-actions','.cp-tone-bar','.cp-pos-cards','.cp-flow-bar'];
        const overflow=selectors.flatMap(q=>[...document.querySelectorAll(q)]
          .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>[q,el.clientWidth,el.scrollWidth]));
        const node=document.querySelector('.cp-node'),style=getComputedStyle(node);
        return {overflow,lang:TAI18n.prefs.lang,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
          motion:[style.transitionDuration,style.animationName],button:document.querySelector('[data-cp=explain]').textContent,
          title:document.querySelector('.cp-dialog h2').textContent,expected:TAUI.t('发送透视')};
      });
      assert.equal(view.lang,lang);assert.equal(view.title,view.expected);
      assert.deepEqual(view.overflow,[],lang+' '+width+'px '+JSON.stringify(view.overflow));
      if(lang!=='zh')assert.doesNotMatch(view.button,/分组解说/);
      if(reduced)assert.ok(view.reduced);
      if(view.reduced)assert.deepEqual(view.motion,['0s','none']);
      if(lang==='zh')await sample('structure-'+width);
      await finish('close');
      await act('export');await present(field('include-private'));
      const consent=await run(()=>({label:document.querySelector('[data-cp-field=include-private]').closest('label').textContent,
        fits:[...document.querySelectorAll('.cp-dialog,.cp-body,.cp-source')].every(el=>el.scrollWidth<=el.clientWidth+1)}));
      assert.ok(consent.fits,lang+' export at '+width);
      if(lang!=='zh')assert.doesNotMatch(consent.label,/个人完整备份/);
      await finish('close');
    }
  }
  assert.equal(await run(()=>requestBodies.length),2);
  console.log('Verified guarded revision, private request and log boundaries, read-only explanation, keyboard and six locales at 390/1440 px. Reduced motion',reduced);

  // Add, edit and send a real library fragment without opening a modal manager.
  await fragments();await click('[data-preset-new]');
  await edit('[data-preset-name]','Weather');await edit('[data-preset-content]','Rain at dusk.');
  await edit('[data-preset-source-names]','Rain');
  await click('[data-preset-save]');
  await wait(()=>TAUI.state.lib.authoringPresets.length===1 && !!document.querySelector('[data-preset-edit]'),'saved snippet');
  await click('[data-preset-edit]');await edit('[data-preset-content]','Rain at noon.');
  await click('[data-preset-save]');
  await wait(()=>TAUI.state.lib.authoringPresets[0]?.content==='Rain at noon.' && !!document.querySelector('[data-preset-edit]'),'edited snippet');
  await edit('[data-preset-search]','Weather');
  const sourceId=await run(()=>TAUI.state.lib.authoringPresets[0].id);
  await click('[data-preset-apply="'+sourceId+'"]');await edit('[data-preset-card]','0');
  await click('[data-preset-preview]');await present('[data-preset-adapted]');
  assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),'Mara at noon.');
  assert.equal(await run(()=>requestBodies.length),2);
  await edit('[data-preset-mode]','ai');await click('[data-preset-preview]');
  await present('[data-preset-adapted]');
  assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),'Mara looks at the rain.');
  assert.equal(await run(()=>requestBodies.length),3);
  await click('[data-preset-back]');
  // Wait through commitLibrary's deferred stage refresh, then check the
  // mounted status and the actual work, not just the successful transaction.
  async function fragmentAction(action,message){
    await run(()=>{window.snippetPane=document.querySelector('dialog.authoring-presets');});
    await click('[data-preset-'+action+']');
    await wait(()=>TAUI.state.save==='saved' && !!document.querySelector('[data-preset-new]:enabled') &&
      !document.querySelector('[data-preset-commit]'),'snippet '+action);
    const result=await run(async message=>{
      await new Promise(resolve=>setTimeout(resolve,0));
      const status=document.querySelector('dialog.authoring-presets [data-preset-status]');
      const same=window.snippetPane===status?.closest('dialog.authoring-presets');
      delete window.snippetPane;
      return {same,visible:!!status?.getClientRects().length,text:status?.textContent,expected:TAUI.t(message)};
    },message);
    assert.equal(result.text,result.expected,action+' status');
    assert.ok(result.same && result.visible,action+' on original dialog');
  }
  for(const kind of ['character_field','world_entry']){
    const works=()=>run(()=>({card:TAUI.state.lib.characters[0],book:TAUI.state.lib.worldBooks[0]}));
    const before=await works();
    await click('[data-preset-apply="'+sourceId+'"]');
    await edit('[data-preset-card]','0');
    await edit('[data-preset-kind]',kind);
    if(kind==='world_entry')await edit('[data-preset-book]','0');
    else await edit('[data-preset-field]','description');
    await click('[data-preset-preview]');await present('[data-preset-adapted]');
    await fragmentAction('commit','片段已写入。');
    const after=await works();
    if(kind==='world_entry'){
      assert.deepEqual(after.card,before.card);
      assert.equal(after.book.entries.length,1);
      assert.equal(after.book.entries[0].content,'Mara at noon.');
    }else{
      assert.deepEqual(after.book,before.book);
      assert.equal(after.card.description,'A guide.\n\nMara at noon.');
    }
    await fragmentAction('undo','已撤销上次操作。');
    assert.deepEqual(await works(),before);
  }
  await click('[data-preset-stitch="'+sourceId+'"]');
  await present('[data-cp-dialog=stitch]');
  assert.equal(await run(()=>document.querySelector('[data-cp-source]:checked')?.dataset.cpSource),String(sourceId));
  await edit(field('anchor'),'at_depth');await edit(field('depth'),'0');await edit(field('weight'),'32');
  await act('preview-stitch');await dialogIdle();await finish('apply-stitch');
  const withSnippet=await current(),snippet=withSnippet.prompts.find(p=>p.identifier===sourceId);
  assert.deepEqual([snippet.content,snippet.injection_position,snippet.injection_depth,snippet.injection_order],['Rain at noon.',1,0,32]);
  await fragments();await click('[data-preset-delete="'+sourceId+'"]');
  await click('[data-preset-confirm-delete]');await wait(()=>TAUI.state.lib.authoringPresets.length===0,'removed snippet');
  await closeFragments();
  assert.deepEqual(await current(),withSnippet);
  await act('stitch');
  await setFile({prompts:[{identifier:'tmp',content:'Temporary'}],api_key:'DEVICE_TEMP'});
  await act('external');await dialogIdle();await present('[data-cp-source=tmp]');
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/DEVICE_TEMP/);
  await finish('close');
  assert.equal(await run(()=>TAUI.state.lib.chatPresets.length),3,'temporary inputs are not saved');

  const portable=await run(doc=>TAChatPresets.exportNativePreset(doc),withSnippet);
  const changed={...portable,temperature:0.72};
  await act('sync');await present('[data-cp-dialog=sync]');
  await setFile(portable);await act('base');await dialogIdle();
  await setFile(changed);await act('compare');await dialogIdle();
  assert.equal(await run(()=>document.querySelector('[data-cp-change="rawParams/temperature"]').value),'disk');
  await act('merge-export');await present('[data-cp-dialog=export]');
  await act('export-confirm');await dialogIdle();
  assert.doesNotMatch(JSON.stringify(await run(()=>presetDownloads.at(-1))),/PRIVATE_SENTINEL/);
  assert.equal(await run(()=>presetDownloads.at(-1).data.temperature),0.72);
  await finish('merge');
  assert.equal((await current()).rawParams.temperature,0.72);
  assert.deepEqual((await snapshots(locked.id)).at(-1).value,withSnippet);

  const folder=await fs.mkdtemp(path.join(await fs.realpath(sandbox),'chat-presets-'));
  const profile=path.join(folder,'data','reader'),dir=path.join(profile,'OpenAI Settings');
  await fs.mkdir(dir,{recursive:true});await fs.mkdir(path.join(profile,'characters'));
  await fs.writeFile(path.join(profile,'settings.json'),'{}');
  const file=path.join(dir,'Rain.json');
  const bytes=Buffer.from('\uFEFF'+JSON.stringify({...portable,reverse_proxy:'DEVICE_PROXY',api_key:'DEVICE_KEY',
    custom_include_headers:'DEVICE_HEADER',openai_model:'DEVICE_MODEL'},null,2)+'\r\n');
  await fs.writeFile(file,bytes);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
  const target={path:folder,user:'reader'};
  const read=await run(target=>nijanDesktop.stSyncReadPreset(target,'Rain.json'),target);
  assert.ok(read.ok);assert.deepEqual(read.preset,portable);
  assert.doesNotMatch(JSON.stringify(read),/DEVICE_/);
  await act('sync');await present(button('browse'));await act('browse');await dialogIdle();
  await act('pull');await dialogIdle();
  const conflict='[data-cp-change="rawParams/temperature"]';
  assert.equal(await run(q=>document.querySelector(q).value,conflict),'');
  await act('merge');await dialogIdle();
  assert.ok(await run(()=>!document.querySelector('.cp-message').hidden));
  await edit(conflict,'disk');
  await fs.appendFile(file,' ');
  await act('merge');await dialogIdle();
  assert.ok(await run(()=>document.querySelector('.cp-message').textContent.includes('酒馆文件已更改')));
  assert.equal((await current()).rawParams.temperature,0.72);
  await fs.writeFile(file,bytes);
  await act('pull');await dialogIdle();await edit(conflict,'local');await finish('merge');
  const binding=await run(id=>TALibraryDB.readChatPresetSync(id),locked.id);
  assert.doesNotMatch(JSON.stringify(binding),/DEVICE_/);
  assert.equal(binding.base.rawParams.temperature,portable.temperature);
  await act('sync');await present(button('connect'));await act('connect');await dialogIdle();
  await act('plan-overwrite');await dialogIdle();
  assert.equal(await run(()=>document.querySelector('[data-cp-field=include-private]').checked),false);
  await click(field('include-private'));await act('replan');await dialogIdle();
  assert.equal(await run(()=>document.querySelector('[data-cp=write]')),null);
  await click(field('ack-private'));await act('replan');await dialogIdle();
  assert.match(await run(()=>document.querySelector('.cp-dialog').textContent),/PRIVATE_SENTINEL/);
  await click(field('include-private'));await act('replan');await dialogIdle();
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/PRIVATE_SENTINEL/);
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/DEVICE_/);
  await act('write');await dialogIdle();await present(button('rollback'));
  const disk=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
  assert.deepEqual([disk.reverse_proxy,disk.api_key,disk.custom_include_headers,disk.openai_model,disk.temperature],
    ['DEVICE_PROXY','DEVICE_KEY','DEVICE_HEADER','DEVICE_MODEL',0.72]);
  assert.doesNotMatch(JSON.stringify(disk),/PRIVATE_SENTINEL/);
  const written=await run(id=>TALibraryDB.readChatPresetSync(id),locked.id);
  assert.equal(written.projectionVersion,1);
  assert.deepEqual(written.excluded.identifiers,[0]);
  assert.ok(written.excluded.anchors.some(row=>row.scopeId===0));
  assert.doesNotMatch(JSON.stringify(written),/PRIVATE_SENTINEL|DEVICE_/);
  await act('pull');await dialogIdle();
  assert.equal(await run(()=>document.querySelectorAll('[data-cp-change]').length),0);
  await finish('merge');
  const roundtrip=await current();
  assert.deepEqual(roundtrip.meta.noSendIdentifiers,[0]);
  assert.equal(roundtrip.prompts[0].content,'PRIVATE_SENTINEL');
  assert.deepEqual(roundtrip.prompt_order,withSnippet.prompt_order);
  await act('sync');await present(button('connect'));await act('connect');await dialogIdle();
  await act('rollback');await dialogIdle();await finish('confirm-rollback');
  assert.deepEqual(await fs.readFile(file),bytes);
  assert.equal(await run(id=>TALibraryDB.readChatPresetSync(id),locked.id),null);
  await act('structure');await click('[data-cp-node=depth]');await act('noSendIdentifiers');
  await wait(()=>document.querySelector('[data-cp-node=depth][aria-pressed=true]') &&
    TAUI.state.lib.chatPresets[0].meta.noSendIdentifiers.includes('depth'),'preserve selected node after privacy toggle');
  await act('send-block');await present('[data-cp-dialog=stitch]');
  assert.equal(await run(()=>document.querySelector('[data-cp-source]:checked').dataset.cpSource),'depth');
  await finish('close');
  console.log('Verified snippet dialog management, temporary source, offline merge, real IPC redaction, stale pull, overwrite and byte-exact rollback.');
  const script={type:'script',name:'Console <img src=x>',id:0,content:'window.sentinelScriptExecuted = 1'};
  await setFile(script);await act('import');await present('[data-cp-dialog=script]');
  assert.equal(await run(()=>document.querySelector('[data-cp-dialog=script] strong').textContent),script.name);
  assert.ok(await run(()=>!document.querySelector('.cp-dialog img,.cp-dialog [data-cp=import-confirm]') &&
    !document.querySelector('.cp-dialog').textContent.includes('sentinelScriptExecuted')));
  await finish('close');
  assert.equal(await run(()=>TAUI.state.lib.chatPresets.length),3);
  const bundle={prompts:[{identifier:'00',content:'Visible'}],prompt_order:[{character_id:0,order:[{identifier:'00'}]}],
    temperature:0.44,extensions:{regex_scripts:[{id:'keep'}],vendor:[0],tavern_helper:{scripts:[script]},transam_console:{tier:1}}};
  for(const clean of [true,false]){
    await setFile(bundle,'Pack.json');await act('import');await present(button('import-clean'));
    assert.match(await run(()=>document.querySelector('.cp-dialog').textContent),/extensions.tavern_helper/);
    await finish(clean?'import-clean':'import-confirm');
    const result=await current();
    assert.deepEqual(result.rawParams.extensions,clean?{regex_scripts:[{id:'keep'}],vendor:[0]}:bundle.extensions);
    assert.deepEqual(result.prompt_order,bundle.prompt_order);
    assert.equal(result.rawParams.temperature,0.44);
    assert.ok(await run(()=>window.sentinelScriptExecuted===undefined));
  }
  await act('export');await click(field('strip-scripts'));await finish('export-confirm');
  assert.deepEqual(await run(()=>presetDownloads.at(-1).data.extensions),{regex_scripts:[{id:'keep'}],vendor:[0]});
  console.log('Verified explicit consent, public baseline and private round trip, standalone script isolation and both import modes.');
  const blocks=[{identifier:'P',content:'normal'},{identifier:'A',content:'First'},
    {identifier:'B',name:'normal',content:'Last',injection_trigger:['normal']}];
  const sequence=[{identifier:'P',enabled:false,vendor:42},{identifier:'A'},{identifier:'B',vendor:'normal'}];
  await setFile({prompts:blocks,prompt_order:[{character_id:100001,order:sequence}],
    extensions:{regex_scripts:[{name:'normal mode'}]}},'Anchors.json');
  await act('import');await present(button('import-confirm'));await finish('import-confirm');
  await click('[data-cp-block=P]');await click(field('noSendIdentifiers'));await act('save');await saved();
  await act('sync');await present(button('browse'));await act('browse');await dialogIdle();
  await edit(field('filename'),'Anchors.json');await act('plan-create');await dialogIdle();
  await act('write');await dialogIdle();await present(button('rollback'));
  const anchorFile=path.join(dir,'Anchors.json'),publicDoc=JSON.parse((await fs.readFile(anchorFile,'utf8')).replace(/^\uFEFF/,''));
  assert.deepEqual(publicDoc.prompts,blocks.slice(1));
  assert.deepEqual(publicDoc.extensions.regex_scripts,[{name:'normal mode'}]);
  assert.deepEqual(publicDoc.prompt_order[0].order,[{identifier:'A'},{identifier:'B'}]);
  publicDoc.prompts.shift();publicDoc.prompt_order[0].order.shift();
  await fs.writeFile(anchorFile,JSON.stringify(publicDoc));
  const decisions=()=>run(()=>Array.from(document.querySelectorAll('[data-cp-change]'),
    s=>[s.dataset.cpChange,s.value,!!s.querySelector('option[value=disk]')]));
  const keys=['prompts/A','prompt_order/100001'];
  await act('pull');await dialogIdle();
  assert.deepEqual(await decisions(),keys.map(key=>[key,'',false]));
  await finish('close');
  for(let i=0;i<2;i++)await click('[data-cp-block=P] + .cp-move-group [data-cp=down]');
  await act('save');await saved();
  const pullAnchors=async()=>{
    await act('sync');await present(button('connect'));await act('connect');await dialogIdle();
    await act('pull');await dialogIdle();
  };
  await pullAnchors();
  assert.deepEqual(await decisions(),keys.map(key=>[key,'',true]));
  assert.match(await run(()=>document.querySelector('.cp-dialog').textContent),/私密块已重新定位/);
  for(const key of keys)await edit('[data-cp-change="'+key+'"]','disk');
  await finish('merge');
  const restored=await current();
  assert.deepEqual(restored.prompts,[blocks[0],blocks[2]]);
  assert.deepEqual(restored.prompt_order[0].order,[sequence[2],sequence[0]]);
  assert.deepEqual(restored.meta.noSendIdentifiers,['P']);
  publicDoc.prompt_order[0].order[0].vendor='external';
  await fs.writeFile(anchorFile,JSON.stringify(publicDoc));
  await pullAnchors();
  assert.deepEqual(await decisions(),[[keys[1],'',true]]);
  assert.match(await run(()=>document.querySelector('.cp-dialog').textContent),/采用磁盘可能丢失本地导出时排除的字段/);
  await edit('[data-cp-change="prompt_order/100001"]','local');await finish('merge');
  assert.deepEqual(await current(),restored);
  console.log('Verified safe write, blocked deletion, editor relocation and explicit conflicts on protected row fields.');
  for(const keep of [1,2]){
    const before=await current();
    await run(async(id,keep)=>{
      const doc=TAStore.byId(TAUI.state.lib.chatPresets,id),h=TAChatPresetHistory;
      await h.clear(id);await h.setLimit(id,keep);
      await h.append(h.createSnapshot({...doc,name:'Future'},'import','Future',Date.now()+86400000));
    },before.id,keep);
    await edit(field('name'),'Local edit '+keep);await act('save');await saved();
    assert.equal((await current()).name,'Local edit '+keep);
    const list=await snapshots(before.id);
    assert.equal(list.length,keep);
    if(keep===2)assert.equal(list.at(-1).value.name,'Future');
    await act('undo');
    await wait(name=>TAUI.state.save==='saved' && TAUI.state.lib.chatPresets[0].name===name,'undo despite future clock',before.name);
    assert.deepEqual(await current(),before);
  }
  const abort=await run(async()=>{
    const db=TALibraryDB,h=TAChatPresetHistory,live=TAUI.state.lib.chatPresets[0];
    const before=await db.workingState(true),pointer=await h.latest(live.id);
    const prototype=IDBObjectStore.prototype,put=prototype.put;
    let aborted=false;
    try{
      prototype.put=function(value,key){
        if(key?.[0]==='chatPresetHistoryLatest')throw Error('simulated interruption');
        return put.apply(this,arguments);
      };
      const candidate=structuredClone(TAUI.state.lib);candidate.chatPresets[0].name='Must roll back';
      await TAUI.commitLibrary(candidate,[],false,null,{chatPresetSnapshots:[h.createSnapshot(live,'failed')]});
    }catch(error){aborted=error.message==='simulated interruption';}
    finally{prototype.put=put;}
    const after=await db.workingState(true);
    return {aborted,unchanged:TAStore.sameValue(before,after),pointer:TAStore.sameValue(pointer,await h.latest(live.id))};
  });
  assert.deepEqual(abort,{aborted:true,unchanged:true,pointer:true});
  console.log('Verified keep=1 and keep=2 undo despite a future clock and rollback after interrupted index writes.');
  const big='LARGE_ASSET_'.repeat(12000);
  const bulky={prompts:[{identifier:'A',name:'One',content:'Keep'}],prompt_order:[{character_id:0,order:[{identifier:'A'}]}],
    extensions:{payload:big,removed:null,unchanged:[0,'00'],changed:{release:1,data:'春🌺'.repeat(8000)}}};
  await setFile(bulky,'Large.json');await act('import');await present(button('import-confirm'));await finish('import-confirm');
  const largeId=(await current()).id;
  await run(async id=>{
    const doc=TAStore.byId(TAUI.state.lib.chatPresets,id),h=TAChatPresetHistory;
    await TALibraryDB.updateChatPresetHistory({snapshots:[0,'00','a','b','c','d','e','f'].map(k=>
      ({...h.createSnapshot(doc,'edit','Version '+k,7),id:k}))});
    window.historyReads=[];
    const prototype=IDBObjectStore.prototype;
    for(const method of ['get','getAll','openCursor']){
      const original=prototype[method];
      prototype[method]=function(key){
        if(this.name==='library' && (key?.lower ?? key)?.[0]==='chatPresetHistory')historyReads.push(method);
        return original.apply(this,arguments);
      };
    }
  },largeId);
  const stats=()=>run(()=>({reads:historyReads.slice(),ids:Array.from(document.querySelectorAll('[data-cp-snapshot]'),d=>d.dataset.cpSnapshot),
    json:document.querySelectorAll('.cp-dialog pre').length}));
  await act('history');await present(button('more-history'));
  assert.deepEqual(await stats(),{reads:[],ids:['f','e','d','c','b'],json:0});
  await act('more-history');await dialogIdle();
  assert.deepEqual(await stats(),{reads:[],ids:['f','e','d','c','b','a','00','0'],json:0});
  await click('[data-cp-snapshot="0"] summary');await present(button('snapshot-export'));
  assert.deepEqual((await stats()).reads,['get']);assert.equal((await stats()).json,0);
  await present('[data-cp-extension=payload]');
  await click('.cp-raw-json summary');await present('.cp-raw-json pre');
  const clipped=()=>run(()=>document.querySelector('.cp-raw-json pre').textContent);
  assert.ok((await clipped()).length<=16385 && (await clipped()).endsWith('…'));
  await act('snapshot-export');await dialogIdle();
  assert.equal(await run(()=>presetDownloads.at(-1).data.extensions.payload.length),big.length);
  assert.deepEqual((await stats()).reads,['get']);
  await finish('close');
  const externalDoc=structuredClone(bulky);
  delete externalDoc.extensions.removed;
  externalDoc.extensions.added=null;externalDoc.extensions.changed.release=2;
  const checkSize=async(label)=>{
    const overflow=await run(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('html,.cp-dialog,.cp-body,.cp-grid,.cp-version,.cp-extension-summary,.cp-extension-field,.cp-actions,.cp-diff')]
        .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
    });
    assert.deepEqual(overflow,[],label+' '+JSON.stringify(overflow));
  };
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'history viewport',width);
    for(const lang of ['en','ja','ko','ru','th','zh']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      await act('history');await present(button('more-history'));
      await click('.cp-version summary');await present(button('snapshot-export'));
      await checkSize(lang+' history '+width);
      assert.ok(await run(()=>document.querySelector('[data-cp=more-history]').textContent===TAUI.t('加载更多')));
      await finish('close');
      await act('sync');await present(button('compare'));await setFile(externalDoc);await act('compare');await dialogIdle();
      await present('[data-cp-change="rawParams/extensions/changed"]');
      assert.deepEqual(await decisions(),['removed','changed','added'].map(k=>['rawParams/extensions/'+k,'',true]));
      await click('.cp-actions:has([data-cp-change="rawParams/extensions/changed"]) .cp-version summary');
      const summary=await run(()=>Object.fromEntries([...document.querySelectorAll('[data-cp-extension]')].map(n=>[n.dataset.cpExtension,n.dataset.change])));
      assert.deepEqual(summary,{changed:'changed',added:'added',removed:'removed',unchanged:'same',payload:'same'});
      assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/LARGE_ASSET_/);
      await checkSize(lang+' compare '+width);
      if(lang==='zh'){
        await click('.cp-version[open] .cp-raw-json summary');await present('.cp-raw-json pre');
        assert.ok((await clipped()).endsWith('…'));
        assert.ok(new TextEncoder().encode(await clipped()).length<=16384);
        assert.doesNotMatch(await clipped(),/LARGE_ASSET_|�/);
        await click('.cp-version[open] [data-cp=download-version]');await dialogIdle();
        assert.equal(await run(()=>presetDownloads.at(-1).data.extensions.payload.length),big.length);
        assert.deepEqual(await run(()=>presetDownloads.at(-1).data.extensions.changed),bulky.extensions.changed);
      }
      await finish('close');
    }
  }
  await act('sync');await present(button('base'));await setFile(bulky);await act('base');await dialogIdle();
  await setFile(externalDoc);await act('compare');await dialogIdle();
  assert.deepEqual(await decisions(),['removed','changed','added'].map(k=>['rawParams/extensions/'+k,'disk',true]));
  await finish('merge');
  assert.deepEqual((await current()).rawParams.extensions,externalDoc.extensions);
  await act('sync');await present(button('browse'));await act('browse');await dialogIdle();
  await edit(field('filename'),'Large.json');await act('plan-create');await dialogIdle();
  await present('[data-cp-extension=payload][data-change=added]');
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/LARGE_ASSET_/);
  await click('.cp-raw-json summary');await present('.cp-raw-json pre');
  assert.ok((await clipped()).endsWith('…'));
  await act('download-version');await dialogIdle();
  assert.deepEqual(await run(()=>presetDownloads.at(-1).data.extensions),externalDoc.extensions);
  await finish('close');
  console.log('Verified keyset paging, one-body expansion, bounded previews, full downloads, extension diffs and six languages.');
  await presetGroups({api,run,wait,open,button,field,act,click,edit,finish,current,saved,present,sample});
  await migrateAndExtract({api,run,wait,open,button,field,act,click,edit,finish,current,present,dialogIdle,setFile});
  await safeDeployment({api,run,wait,open,button,field,act,click,edit,finish,present,dialogIdle,sample});
  api.detach();
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Native preset UI passed. External requests 0, console and CSP errors 0.');
}).then(()=>app.exit(0),error=>{console.error(error.stack || error);app.exit(1);});

async function safeDeployment({api,run,wait,open,button,field,act,click,edit,finish,present,dialogIdle,sample}){
  const profile=path.join(await fs.realpath(sandbox),'deployment','data','reader'),folder=path.join(profile,'OpenAI Settings');
  const config=path.join(profile,'settings.json'),file=path.join(folder,'Aurora.full.json');
  const source={prompts:[{identifier:0,content:'Local'}],prompt_order:[],vendor:[{key:2},{key:1}],
    extensions:{regex_scripts:[{id:'in',scriptName:'Color',findRegex:'/sky/g',replaceString:'blue',disabled:true,
      stExtras:{future:true},['extra'.repeat(30)]:1},{findRegex:false}]},
    regex_scripts:[{id:'00',scriptName:'Tag',findRegex:'/tag/g'}]};
  const settings={extension_settings:{regex:[{id:0,scriptName:'Color',findRegex:'DEVICE_OLD'},
    {id:'00',scriptName:'Earlier',findRegex:'earlier'}],disabledExtensions:['regex','third-party/JS-Slash-Runner'],
    preset_allowed_regex:{openai:['Aurora.full','Aurora.full (2)','DEVICE_OTHER']}}};
  const configBytes=Buffer.from('\uFEFF'+JSON.stringify(settings,null,2)+'\r\n');
  await fs.mkdir(folder,{recursive:true});await fs.mkdir(path.join(profile,'characters'));
  await fs.mkdir(path.join(profile,'extensions','third-party','JS-Slash-Runner'),{recursive:true});
  await fs.writeFile(config,configBytes);
  const disk={prompts:[],additional_parameters:{include_body:'DEVICE_BODY'},custom_provider_state:'DEVICE_STATE'};
  const unsafe=Buffer.from(JSON.stringify({...disk,vendor:[{key:1,token:'DEVICE_TOKEN'},{key:2}]}));
  await fs.writeFile(file,unsafe);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[profile]});
  await run(async source=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary();
    lib.chatPresets=[TAChatPresets.importNativePreset(source,{id:'deploy',name:'Aurora'}).preset];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  },source);
  await open();await click('[data-cp-open="deploy"]');
  const action=async key=>{await act(key);await dialogIdle();};
  const dialogText=()=>run(()=>document.querySelector('.cp-dialog').textContent);
  const begin=async()=>{
    await act('sync');await present(button('browse'));await action('browse');
    await present('[data-cp-environment]');await action('plan-overwrite');
  };
  const hasWrite=()=>run(()=>!!document.querySelector('[data-cp=write]'));
  await begin();
  assert.match(await dialogText(),/无法安全匹配本机连接字段/);
  assert.match(await dialogText(),/此预设的正则权限未知/);
  assert.doesNotMatch(await dialogText(),/DEVICE_/);
  assert.ok(await run(()=>document.querySelector('[data-cp=plan-overwrite]').disabled));
  assert.equal(await run(()=>document.querySelector('[data-cp-field=filename]').value),'Aurora.full (2).json');
  assert.ok(await hasWrite());
  await action('write');
  const copy=path.join(folder,'Aurora.full (2).json');
  assert.deepEqual(JSON.parse(await fs.readFile(copy,'utf8')),source);
  assert.deepEqual(await fs.readFile(file),unsafe);assert.deepEqual(await fs.readFile(config),configBytes);
  await action('rollback');await finish('confirm-rollback');
  await assert.rejects(fs.access(copy),{code:'ENOENT'});
  const original=Buffer.from('\uFEFF'+JSON.stringify(disk,null,2)+'\r\n');
  await fs.writeFile(file,original);
  const status=new Set(),rules=new Set();
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'deployment viewport',width);
    for(const scheme of ['light','dark'])for(const lang of ['en','ja','ru','ko','th','zh']){
      const tag=[width,scheme,lang].join('-');
      assert.equal(await run((lang,scheme)=>{
        TAI18n.save({lang});TAI18n.apply();
        const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
        TAUI.applyTheme();TAUI.renderStage();return document.body.dataset.pageScheme;
      },lang,scheme),scheme);
      await begin();
      const env=await run(()=>document.querySelector('[data-cp-environment]').textContent);
      status.add(env);
      if(lang==='zh')assert.match(env,/正则扩展已禁用.*酒馆助手已禁用.*找到本地助手目录.*此预设名在正则许可列表中/);
      assert.ok(await run(()=>!document.querySelector('[data-cp-field=global-copy]').checked));
      assert.ok(await hasWrite());
      await click(field('global-copy'));
      assert.equal(await hasWrite(),false);
      assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=global-select]').length),2);
      assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=global-select]:checked').length),0);
      await click('[data-asset="extensions.regex_scripts:0"]');await click('[data-asset="regex_scripts:0"]');
      await action('replan');
      assert.equal(await hasWrite(),false);
      assert.equal(await run(()=>document.querySelector('[data-cp-field=global-policy]').value),'');
      const warning=await run(()=>document.querySelector('.cp-double-warning').innerText);
      rules.add(warning);
      const text=await dialogText();
      assert.doesNotMatch(text,/DEVICE_/);assert.match(text,/stExtras\.future/);
      if(lang==='zh'){
        assert.match(warning,/同一规则会执行两次/);
        assert.match(text,/全局第 2 条规则的 ID 相同/);
      }
      await edit(field('global-policy'),'overwrite:0');await action('replan');
      assert.ok(await hasWrite(),tag+' '+await dialogText());
      const overflow=await run(async()=>{
        await document.fonts.ready;
        return [...document.querySelectorAll('html,.cp-dialog,.cp-body,.cp-grid,.cp-asset-list,.cp-source,.cp-actions,.cp-diff,.cp-double-warning')]
          .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
      });
      assert.deepEqual(overflow,[],tag+' '+JSON.stringify(overflow));
      if(lang==='zh'){
        await run(()=>document.querySelector('[data-cp-field=global-copy]').scrollIntoView({block:'start'}));
        await sample('deployment-'+tag);
      }
      if(tag!=='1440-dark-zh'){
        await action('export-pack');
        const fits=await run(async()=>{
          await document.fonts.ready;
          return document.querySelector('[data-cp=pack-download]')?.textContent===TAUI.t('下载预设整合包') &&
            [...document.querySelectorAll('.cp-dialog,.cp-body,.cp-actions,.cp-asset-list')]
              .every(n=>!n.clientWidth || n.scrollWidth<=n.clientWidth+1);
        });
        assert.ok(fits,tag+' pack download controls');
        await finish('close');continue;
      }
      await fs.appendFile(config,' ');
      await action('write');
      assert.equal(await hasWrite(),false);assert.match(await dialogText(),/酒馆文件已更改/);
      assert.deepEqual(await fs.readFile(file),original);
      assert.deepEqual(await fs.readFile(config),Buffer.concat([configBytes,Buffer.from(' ')]));
      await fs.writeFile(config,configBytes);
      await action('replan');
      assert.ok(await run(()=>!document.querySelector('[data-cp-field=global-copy]').checked));
      await click(field('global-copy'));
      await click('[data-asset="extensions.regex_scripts:0"]');await click('[data-asset="regex_scripts:0"]');
      await action('replan');
      await edit(field('global-policy'),'skip');assert.equal(await hasWrite(),false);
      await edit(field('global-policy'),'rename');await action('replan');
      assert.match(await dialogText(),/Color \(2\)/);
      await edit(field('global-policy'),'overwrite:0');await action('replan');
      await action('write');await present(button('rollback'));
      const receipt=JSON.parse(await fs.readFile(path.join(profile,'.quilvori-st-sync','last-transaction.json'),'utf8'));
      assert.deepEqual(receipt.files.map(item=>item.file),['OpenAI Settings/Aurora.full.json','settings.json']);
      const written=JSON.parse((await fs.readFile(file,'utf8')).slice(1));
      assert.deepEqual(written,{...disk,...source});
      const global=JSON.parse((await fs.readFile(config,'utf8')).slice(1)).extension_settings;
      assert.deepEqual(global.preset_allowed_regex,settings.extension_settings.preset_allowed_regex);
      assert.deepEqual(global.disabledExtensions,settings.extension_settings.disabledExtensions);
      assert.deepEqual(global.regex.map(r=>[r.id,r.scriptName,r.disabled]),[['0','Color',true],['00','Tag',false]]);
      assert.doesNotMatch(JSON.stringify(global),/stExtras|extraextra/);
      await action('rollback');await finish('confirm-rollback');
      assert.deepEqual(await fs.readFile(file),original);assert.deepEqual(await fs.readFile(config),configBytes);
    }
  }
  assert.equal(status.size,6);assert.equal(rules.size,6);
  console.log('Verified read-only probes, forced save-as, reviewed global regex copies and byte-exact rollback in 24 layouts.');
  await run(async source=>{
    const lib=TAStore.emptyLibrary();
    source.prompts.push({identifier:'hidden',content:'PRIVATE_PACK_SENTINEL'});
    source.extensions.tavern_helper={scripts:[{content:'NEVER_RUN_PACK_SCRIPT'}]};
    const {preset}=TAChatPresets.importNativePreset(source,{name:'Pack',id:0});
    preset.meta.noSendIdentifiers=['hidden'];
    lib.chatPresets=[preset];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  },source);
  await open();await click('[data-cp-open="0"]');
  await run(()=>{
    window.capturedPacks=[];
    TAUI.downloadBlob=async(name,blob)=>capturedPacks.push({name,pack:TAStPack.parse(await blob.text())});
  });
  for(const mode of ['public','full','clean']){
    await act('sync');await present(button('export-pack'));await action('export-pack');
    assert.equal(await run(()=>document.querySelector('[data-cp-field=include-private]').checked),false);
    assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=pack-ref]').length),2);
    assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=pack-ref]:checked').length),0);
    if(mode!=='public'){
      await click(field('include-private'));
      assert.ok(await run(()=>!document.querySelector('[data-cp=pack-download]')));
      await click(field('ack-private'));
      if(mode==='clean')await click(field('strip-scripts'));
      await click('[data-cp-field=pack-ref][data-asset="extensions.regex_scripts:0"]');
    }
    await finish('pack-download');
    const {name,pack}=await run(()=>capturedPacks.at(-1));
    assert.equal(name,'Pack.quilvori-st.json');assert.equal(pack.format,'quilvori.st-pack.v2');
    assert.equal(pack.minCompanionVersion,'1.16.5');assert.equal(pack.regexScripts,undefined);
    const [item]=pack.chatPresets;
    assert.deepEqual(item.data.prompts,mode==='public'?source.prompts:[...source.prompts,{identifier:'hidden',content:'PRIVATE_PACK_SENTINEL'}]);
    assert.deepEqual(item.globalRegexRefs,mode==='public'?undefined:['extensions.regex_scripts:0']);
    assert.equal(!!item.data.extensions.tavern_helper,mode==='full');
    if(mode==='public')assert.doesNotMatch(JSON.stringify(pack),/PRIVATE_PACK_SENTINEL/);
    if(mode!=='full')assert.doesNotMatch(JSON.stringify(pack),/NEVER_RUN_PACK_SCRIPT/);
    assert.deepEqual(item.data.extensions.regex_scripts,source.extensions.regex_scripts);
  }
  console.log('Verified workbench v2 download, private block removal, optional helper removal and references without extra scripts.');
}

// Exercise the shipped controls with a large external preset and no model calls.
async function presetGroups({api,run,wait,open,button,field,act,click,edit,finish,current,saved,present,sample}){
  await run(async()=>{
    const prompts=[
      {identifier:'notice',name:'News',content:'DISABLED_NOTICE'},
      {identifier:'title',name:'━━ Voice ━━',content:'  '},
      {identifier:'note',name:'Hidden',content:'PRIVATE_NOTE'},
      {identifier:0,name:'Dawn',content:'Public dawn.'},
      {identifier:'00',name:'Night',content:'Second public rule.'},
      {identifier:'title2',name:'══ Plot'},
      {identifier:'fixed',name:'Fixed',content:'Locked.'},
      {identifier:'later',name:'Next turn',content:'More',injection_trigger:['continue']},
      {identifier:'big',name:'Story',content:'A'.repeat(2000)},
      ...TAChatPresets.SYSTEM_MARKER_IDS.map(identifier=>({identifier,marker:true})),
    ];
    while(prompts.length<145)prompts.push({identifier:'r'+prompts.length,name:'Rule '+prompts.length,content:'x'});
    const order=prompts.map(({identifier})=>({identifier:identifier===0?'0':identifier,enabled:identifier!=='notice'}));
    order.push({identifier:'missing'},{identifier:'r120'});
    const raw={prompts,prompt_order:[{character_id:0,order},{character_id:'00',order:[{identifier:0,enabled:false}]}]};
    const make=(id,ui)=>{
      const ext=ui?{extensions:{quilvori_preset_ui:ui}}:{};
      return TAChatPresets.importNativePreset({...raw,...ext},{name:'Group '+id,id}).preset;
    };
    const doc=make(0);
    doc.meta.noSendIdentifiers=['note'];doc.meta.lockedIdentifiers=['fixed'];
    const lib=TAStore.emptyLibrary();
    lib.chatPresets=[doc,make('future',{version:2,extra:[0,'00']}),make('invalid',{version:1,scopes:[{}]})];
    TAI18n.save({lang:'zh'});
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  await open();
  const toggle=id=>'[data-cp-toggle="'+id+'"]',block=id=>'[data-cp-block="'+id+'"]';
  const visible=q=>run(q=>!!document.querySelector(q)?.getClientRects().length,q);
  const state=(q,property='checked')=>run((q,key)=>document.querySelector(q)?.[key],q,property);
  const focus=q=>run(q=>{
    const el=document.querySelector(q);
    el.focus();if(document.activeElement!==el)throw Error('Cannot focus '+q);
  },q);
  const press=async(q,key='Space')=>{
    await focus(q);
    // Wait for Chromium to acknowledge both events before checking the DOM.
    const input=key==='Space'?{key:' ',code:'Space',windowsVirtualKeyCode:32}:
      {key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39};
    for(const type of ['rawKeyDown','keyUp'])await api.sendCommand('Input.dispatchKeyEvent',{type,...input});
  };
  const checkLayout=async name=>{
    const overflow=await run(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('html,.cp-editor,.cp-seq-col,.cp-line,.cp-sequence,.cp-actions,.cp-grid,.cp-dialog,.cp-body,.cp-flow-bar,.cp-config-line,.cp-config-rows,.cp-sources,.cp-lanes,.cp-detail')]
        .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.clientWidth,n.scrollWidth]);
    });
    assert.deepEqual(overflow,[],name+' '+JSON.stringify(overflow.slice(0,5)));
  };
  const card='[data-cp-card="0"]';
  assert.equal(await state(card+' .cp-card-excerpt','textContent'),'Public dawn.');
  assert.match(await state(card+' .cp-card-stats','textContent'),/^135 条规则/);
  await click('[data-cp-open="0"]');
  const original=await current(),search=field('block-search'),heading='[data-cp-group]';
  const ruleCount=()=>state('.cp-seq-head .cp-badge','textContent');
  const enabled=field('enabled');
  const authorToggle=async id=>{
    await press(block(id));
    assert.equal(await state(enabled,'disabled'),false,'author control for '+id);
    const before=await state(enabled);
    await press(enabled);
    assert.equal(await state(enabled),!before,'manual change for '+id);
  };
  assert.equal(await run(()=>document.querySelectorAll('[data-cp-group]').length),2);
  assert.ok(!await visible(toggle('title')));
  assert.ok(await state(toggle('fixed'),'disabled'));
  await press(heading);
  assert.ok(!await visible(block(0)));assert.ok(await visible(block('big')));
  assert.ok(await state(button('down'),'disabled'));
  assert.equal(await ruleCount(),'135 条自写规则');
  await press(button('collapse-all'));assert.ok(!await visible(block('big')));
  assert.equal(await ruleCount(),'135 条自写规则');
  await press(button('expand-all'));assert.ok(await visible(block(0)));
  assert.equal(await state(button('down'),'disabled'),false);
  await focus(search);await edit(search,'Voice');
  assert.ok(await run(()=>document.activeElement.dataset.cpField==='block-search' && document.activeElement.selectionStart===5));
  assert.ok(await visible(block(0)) && !await visible(block('big')));
  assert.ok(await state(block(0)+' + .cp-move-group [data-cp=down]','disabled'));
  await edit(search,'r144');assert.ok(await visible(block('r144')) && !await visible(block(0)));
  assert.equal(await ruleCount(),'匹配 1 项');
  await edit(search,'');await press(field('only-enabled'));assert.ok(!await visible(block('notice')));
  assert.match(await ruleCount(),/^匹配 \d+ 项$/);
  await press(field('only-enabled'));
  assert.equal(await ruleCount(),'135 条自写规则');
  await press(block('00'));assert.equal(await state(field('content'),'value'),'Second public rule.');
  assert.equal(await state(button('save'),'disabled'),true);
  await press(toggle(0));
  assert.ok(!await state(toggle(0)) && await state(toggle('00')));
  assert.ok(await run(()=>document.activeElement.dataset.cpToggle==='0' &&
    document.querySelector('[data-cp-block][aria-pressed=true]').dataset.cpBlock==='00'));
  await press(toggle(0));
  await press(block('chatHistory'));assert.ok(!await visible(toggle('chatHistory')));
  await press(field('enabled'));assert.equal(await state(field('enabled')),false);
  await press(field('enabled'));await act('save');await saved();
  assert.deepEqual(await current().then(p=>p.rawParams),original.rawParams);
  assert.deepEqual((await current()).prompt_order,original.prompt_order);
  await act('configure');await finish('save-config');
  assert.ok(await state(button('save'),'disabled'),'confirming an empty dialog leaves external presets untouched');
  await act('configure');await act('add-group');await finish('close');
  assert.ok(await state(button('save'),'disabled'));
  await act('configure');await act('add-group');await edit(field('group-name'),'Voices');
  await press(field('exclusive'));await act('add-mode');await edit(field('mode-name'),'Midnight');
  const groupId=await run(()=>document.querySelector('[data-cp-field=assign-group]').options[1].value);
  const entry=(id,name)=>'[data-cp-config-row="'+id+'"] '+field(name);
  for(const id of [0,'00']){
    await press(entry(id,'allow-toggle'));await edit(entry(id,'assign-group'),groupId);
  }
  await edit(entry('00','mode-action'),'enable');
  await finish('save-config');
  await wait(()=>document.activeElement.dataset.cp==='configure','focus after confirming configuration');
  assert.deepEqual((await current()).rawParams,original.rawParams);
  await act('save');await saved();
  const configured=await current(),settings=configured.rawParams.extensions.quilvori_preset_ui.scopes[0];
  assert.equal(settings.groups[0].id,groupId);assert.equal(settings.groups[0].exclusive,true);
  assert.deepEqual(settings.groups[0].members,['0','00']);
  assert.equal(settings.scopeId,0);assert.equal(settings.presets[0].name,'Midnight');
  await act('configure');await finish('save-config');
  assert.ok(await state(button('save'),'disabled'),'unchanged settings must keep the draft clean');
  assert.ok(await state(toggle('big'),'disabled'));
  await press(block('fixed'));assert.ok(await state(enabled,'disabled'));
  for(const id of ['big','chatHistory','title']){
    await authorToggle(id);
    if(id==='big')assert.equal(await state(toggle(id)),false);
    await press(enabled);
  }
  await press(block('big'));await act('membership');
  assert.ok(await state(enabled,'disabled'),'unlisted rule cannot be enabled');
  await act('membership');assert.ok(await state(enabled),'ordinary rules rejoin enabled');
  await press(block(0));await act('membership');await act('membership');
  assert.equal(await state(enabled),false,'rejoining must not switch off an enabled exclusive peer');
  assert.ok(await state(toggle('00')));
  await press(enabled);assert.ok(await state(toggle(0)) && !await state(toggle('00')));
  await act('membership');await act('membership');
  assert.ok(await state(enabled),'no exclusive peer is enabled');
  await act('add');await press(enabled);assert.equal(await state(enabled),false);
  await act('discard');
  assert.deepEqual(await current(),configured);
  // Only Night still has shortcut permission. Dawn remains editable by
  // hand, but enabling Night must never turn Dawn off behind the author's back.
  await act('configure');await press(entry(0,'allow-toggle'));await finish('save-config');
  assert.ok(await state(toggle(0),'disabled'));
  await authorToggle(0);await press(enabled);
  assert.ok(await state(toggle(0)) && await state(toggle('00')));
  await authorToggle('00');assert.ok(await state(toggle('00'),'disabled'));
  await press(enabled);
  assert.ok(!await state(enabled) && await state(toggle(0)) && !await state(toggle('00')));
  await act('discard');
  await edit(search,'Voices');assert.ok(await visible(block('00')) && !await visible(block('fixed')));
  await edit(search,'');
  await press(toggle(0));await press(toggle(0));
  assert.ok(await state(toggle(0)) && !await state(toggle('00')));
  await press(block(0));await press(field('lockedIdentifiers'));
  assert.ok(await state(toggle('00'),'disabled') && await state('[data-cp-preset]','disabled'));
  assert.ok(await state('[data-cp-preset]','title'));
  await press(block('00'));assert.equal(await state(enabled,'disabled'),false);
  await press(enabled);
  assert.ok(!await state(enabled) && await state(toggle(0)) && !await state(toggle('00')),
    'manual exclusive activation must roll back if the active peer is locked');
  await press(block(0));
  await press(field('lockedIdentifiers'));
  await press('[data-cp-preset]');
  assert.ok(!await state(toggle(0)) && await state(toggle('00')));
  assert.ok(await run(()=>!!document.activeElement.dataset.cpPreset));
  await act('save');await saved();
  assert.deepEqual((await current()).prompt_order[1],original.prompt_order[1]);
  assert.equal(JSON.stringify((await current()).rawParams.extensions),JSON.stringify(configured.rawParams.extensions));
  await act('configure');await edit(field('group-name'),'Voice pair');await edit(field('mode-name'),'Night mode');
  await finish('save-config');await act('save');await saved();
  const renamed=(await current()).rawParams.extensions.quilvori_preset_ui.scopes[0];
  assert.equal(renamed.groups[0].id,groupId);assert.equal(renamed.presets[0].id,settings.presets[0].id);
  assert.equal(renamed.groups[0].name,'Voice pair');assert.equal(renamed.presets[0].name,'Night mode');
  await act('configure');await act('delete-group');await act('delete-mode');await finish('close');
  assert.ok(await visible('[data-cp-preset]'));
  const option=id=>field('revise-id')+'[value="'+id+'"]';
  await act('revise');
  for(const id of ['fixed','note','chatHistory','title'])assert.ok(await state(option(id),'disabled'));
  await press(option(0));await edit(field('revise-search'),'Night');await press(option('00'));
  assert.ok(!await visible(option(0)));await edit(field('revise-search'),'');
  await press(field('revise-enabled'));await press(field('revise-selectable'));
  assert.ok(!await visible(option(0)) && !await visible(option('fixed')) && await visible(option('00')));
  assert.equal(await run(()=>document.querySelector('.cp-body .cp-badge[role=status]').textContent),'已选 2 块');
  await press(field('revise-enabled'));
  assert.ok(await state(option(0)) && await state(option('00')));await finish('close');

  await act('structure');
  assert.equal(await state(field('structure-view'),'value'),'effective');
  assert.equal(await run(()=>document.querySelector('[data-cp-node=later]').dataset.reason),'trigger');
  await edit(field('structure-trigger'),'continue');
  assert.equal(await run(()=>document.querySelector('[data-cp-node=later]').dataset.reason),'');
  assert.equal(await run(()=>document.querySelectorAll('.cp-separators .cp-node').length),2);
  assert.equal(await run(()=>[...document.querySelectorAll('.cp-flow-seg')].reduce((s,n)=>s+Number(n.dataset.units),0)),1000);
  await press('[data-cp-segment=big]');
  assert.ok(await visible('[data-cp-node=big][aria-pressed=true]'));
  await press('[data-cp-segment=big]','Right');
  assert.ok(await visible('[data-cp=small-items][aria-expanded=true][aria-pressed=true]'));
  assert.match(await state(button('small-summary'),'textContent'),/131 项 · \d+\.\d%/);
  await press(button('small-summary'));assert.ok(!await visible('[data-cp-small=r120]'));
  await press(button('small-summary'));
  await press('[data-cp-small=r120]');
  assert.ok(await visible('[data-cp-node=r120][data-reason=""][aria-pressed=true]'));
  assert.ok(!await visible('[data-reason=duplicate][aria-pressed=true]'));
  await edit(field('structure-view'),'all');
  assert.equal(await run(()=>document.querySelectorAll('[data-cp-node]').length),145);
  await press(button('locate'));
  assert.ok(await run(()=>document.activeElement.dataset.cpBlock==='r120'));

  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'group viewport',width);
    for(const lang of ['en','ru','ja','th','ko','zh']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      const name=lang+' '+width;
      await press(heading);await present(heading+'[aria-expanded=false]');assert.ok(!await visible(block(0)),name);
      await press(heading);await present(heading+'[aria-expanded=true]');assert.ok(await visible(block(0)),name);
      await checkLayout(name+' editor');
      if(lang==='zh'){
        await run(()=>document.querySelector('.cp-scope-bar').scrollIntoView({block:'start'}));
        await sample('groups-'+width);
      }
      await press(button('configure'));await present(field('group-name'));
      await checkLayout(name+' groups');
      if(lang==='zh')await sample('config-'+width);
      await finish('close');
      await act('revise');await checkLayout(name+' revise');await finish('close');
      await act('structure');await act('small-items');await checkLayout(name+' flow');
      if(lang==='zh')await sample('flow-'+width);
      if(lang!=='zh')assert.doesNotMatch(await state('.cp-body','textContent'),/其余小项|本地估算|全部已定义块/);
      await finish('close');
    }
  }
  await act('configure');await act('delete-group');await act('delete-mode');await finish('save-config');
  await act('save');await saved();
  const {groups,presets}=(await current()).rawParams.extensions.quilvori_preset_ui.scopes[0];
  assert.deepEqual([groups,presets],[[],[]]);
  await act('configure');await press(field('clear-config'));await finish('save-config');
  await act('save');await saved();
  assert.ok(!Object.hasOwn((await current()).rawParams.extensions ?? {},'quilvori_preset_ui'));
  assert.ok(!Object.hasOwn((await current()).rawParams,'extensions'));
  for(const id of ['future','invalid']){
    await edit(field('library'),id);assert.ok(await state(button('configure'),'disabled'));
    const before=(await current()).rawParams.extensions;
    assert.ok(await state(toggle('big'),'disabled'));
    await authorToggle('chatHistory');await authorToggle('big');
    assert.ok(await state(toggle('big'),'disabled'));
    await act('membership');await act('membership');
    assert.ok(await state(enabled) && await state(toggle('big'),'disabled'));
    await press(enabled);
    await edit(field('content'),'Ordinary change');await act('save');await saved();
    const after=await current();
    assert.deepEqual(after.rawParams.extensions,before);
    assert.equal(JSON.stringify(after.rawParams.extensions),JSON.stringify(before));
    for(const name of ['chatHistory','big'])assert.equal(after.prompt_order[0].order.find(r=>r.identifier===name).enabled,false);
    assert.deepEqual(after.prompt_order[1],original.prompt_order[1]);
  }
  await edit(field('library'),'0');await click('[data-cp-mode=pro]');await edit(field('scope'),'00');
  await act('save');await saved();await act('structure');
  assert.equal(await run(()=>document.querySelectorAll('.cp-flow-seg').length),0);
  await finish('close');
  console.log('Verified 145 rules, scope controls, keyboard grouping, modes, live filters, flow, six locales and read-only metadata.');
}

async function migrateAndExtract({api,run,wait,open,button,field,act,click,edit,finish,current,present,dialogIdle,setFile}){
  await run(async()=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary();
    const raw={temperature:1,prompts:[{identifier:0,name:'Dawn',content:'old'},{identifier:'00',content:'retiring'},
      {identifier:'lock',content:'fixed'}],prompt_order:[{character_id:0,order:[{identifier:'0'},{identifier:'00'},{identifier:'lock'}]},
      {character_id:'00',order:[{identifier:0},{identifier:'00'}]}],
      extensions:{'vendor/ns':{release:1},personal:1,
        quilvori_preset_ui:{version:1,scopes:[{scopeId:'0',groups:[{id:0,name:'Voice',members:['00',0]}],
          presets:[{id:0,name:'Day',enable:[0],disable:['00']}],toggleableIdentifiers:[0,'00']}]},
        regex_scripts:[{id:0,scriptName:'Rain',findRegex:'/rain/g',replaceString:'snow',vendor:[0,'00'],placement:[2,5]},
          {id:'slow',scriptName:'Slow',findRegex:'/(a+)+$/',replaceString:'stop',disabled:true},null],
        tavern_helper:{scripts:[{content:'HIDDEN_SCRIPT_CONTENT'}]}},
      regex_scripts:[{id:'00',scriptName:'Tag',findRegex:'/<tag>/g',replaceString:'ok'}]};
    const make=(id,name)=>TAChatPresets.importNativePreset(raw,{id,name}).preset;
    const doc=make(0,'Mine'),old=make('00','Old'),update=make('update','Next');
    doc.rawParams.extensions.personal=2;doc.meta.lockedIdentifiers=['lock'];
    update.rawParams.extensions['vendor/ns'].release=2;
    update.prompts[0].content='next';update.prompts[2].content='attempt';update.prompts.splice(1,1);
    update.rawParams.added=null;
    lib.chatPresets=[doc,old,update];
    lib.regexScripts=[{...TAFormats.regexFromImport([{id:'0',scriptName:'Prior',findRegex:'/prior/',oldField:7}])[0],id:0}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await TAChatPresetHistory.append(TAChatPresetHistory.createSnapshot({...old,id:0},'source'));
  });
  await open();await click('[data-cp-open="0"]');
  const original=await current();
  const absent=selector=>run(q=>!document.querySelector(q),selector);
  const value=selector=>run(q=>document.querySelector(q).value,selector);
  const choice=key=>'[data-cp-change="'+key+'"]';
  const closeNested=async name=>{
    await click('[data-cp-dialog='+name+'] [data-cp=close]');
    await wait(name=>!document.querySelector('[data-cp-dialog='+name+']'),'nested dialog closed',name);
  };
  const action=async key=>{await act(key);await dialogIdle();};
  const state=()=>run(()=>TALibraryDB.workingState(true));
  function assertRestored(actual,expected){
    // Each committed save advances the library clock, even on exact undo.
    assert.ok(Date.parse(actual.meta.updatedAt)>=Date.parse(expected.meta.updatedAt));
    assert.deepEqual(actual,{...expected,meta:{...expected.meta,updatedAt:actual.meta.updatedAt}});
  }
  const start=await state();
  await act('stitch');
  await edit(field('filter'),'Voice');
  const grouped='[data-cp-source-group="0"]';
  await click(grouped);
  const chosen=()=>run(()=>Array.from(document.querySelectorAll('[data-cp-source]:checked'),x=>x.dataset.cpSource));
  assert.deepEqual(await chosen(),['0','00']);
  await click('[data-cp-source="0"]');
  assert.ok(await run(q=>document.querySelector(q).indeterminate,grouped));
  await click(grouped);await click(grouped);assert.deepEqual(await chosen(),[]);
  await click(grouped);await edit(field('anchor'),'at_depth');await edit(field('policy'),'overwrite');
  await action('preview-stitch');await present('[data-cp-impact]');
  assert.match(await run(()=>document.querySelector('[data-cp-impact]').textContent),/00/);
  await act('source-assets');await present('[data-cp-dialog=assets]');
  assert.ok(await absent(button('extract')));assert.ok(await absent(field('asset-select')));
  assert.doesNotMatch(await run(()=>document.querySelector('[data-cp-dialog=assets]').textContent),/HIDDEN_SCRIPT_CONTENT/);
  await closeNested('assets');await finish('close');
  assert.deepEqual(await state(),start);

  await act('migrate');await edit(field('current-preset'),'update');await action('preview-migration');
  const decisions=()=>run(()=>Array.from(document.querySelectorAll('[data-cp-change]'),s=>[s.dataset.cpChange,s.value]));
  assert.ok((await decisions()).length>=6 && (await decisions()).every(([,v])=>v===''));
  assert.ok(await absent(choice('prompts/lock')+' option[value=disk]'));
  await edit(choice('prompts/lock'),'local');await action('apply-migration');
  assert.deepEqual(await current(),original);
  await edit(field('old-preset'),'00');assert.ok(await absent(button('apply-migration')));
  await action('preview-migration');
  assert.equal(await value(choice('rawParams/added')),'disk');
  assert.equal(await value(choice('rawParams/extensions/personal')),'local');
  assert.equal(await value(choice('prompts/lock')),'local');
  assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-cp-impact]'),n=>n.dataset.cpImpact)),['0','00','lock']);
  assert.match(await run(()=>document.querySelector('[data-cp-impact="0"]').textContent),/00/);
  await action('apply-migration');assert.deepEqual(await current(),original);
  await edit(field('references'),'keep');
  await edit(choice('prompts/00'),'local');assert.ok(await absent(field('references')));
  await edit(choice('prompts/00'),'disk');assert.equal(await value(field('references')),'');
  await edit(field('references'),'clean');await finish('apply-migration');
  const migrated=await current();
  assert.equal(migrated.id,0);assert.equal(migrated.name,'Mine');
  assert.deepEqual(migrated.prompts.map(p=>p.content),['next','fixed']);
  assert.deepEqual(migrated.prompt_order[1].order,[{identifier:0}]);
  assert.deepEqual(migrated.rawParams.extensions['vendor/ns'],{release:2});
  assert.equal(migrated.rawParams.extensions.personal,2);
  assert.deepEqual(migrated.rawParams.extensions.quilvori_preset_ui.scopes[0].groups[0].members,[0]);
  assert.equal(await run(()=>TALibraryDB.readChatPresetSync(0)),null);
  await act('undo');await wait(doc=>TAStore.sameValue(doc,TAUI.state.lib.chatPresets[0]),'undo migration',original);

  await act('migrate');await action('old-history');await present(button('old-snapshot'));
  await action('old-snapshot');
  const portable=await run(()=>TAChatPresets.exportNativePreset(TAUI.state.lib.chatPresets[0]));
  await edit(field('current-preset'),'update');await action('preview-migration');
  await setFile({type:'script',content:'SCRIPT_NOT_ALLOWED'});await action('current-file');
  await present('[data-cp-dialog=script]');await closeNested('script');
  assert.ok(await absent(button('apply-migration')));assert.equal(await value(field('current-preset')),'');
  await setFile({...portable,temperature:0.45,api_key:'SENSITIVE_VALUE'});await action('current-file');
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/SENSITIVE_VALUE/);
  await action('preview-migration');
  assert.equal(await value(choice('rawParams/temperature')),'disk');
  await run(()=>TAChatPresetHistory.append(TAChatPresetHistory.createSnapshot(TAUI.state.lib.chatPresets[0],'intervening')));
  await action('apply-migration');assert.ok(await run(()=>!document.querySelector('.cp-message').hidden));
  assert.deepEqual(await current(),original);
  await setFile(portable);await action('old-file');await action('preview-migration');await finish('apply-migration');
  assert.equal((await current()).rawParams.temperature,0.45);
  assert.equal(await run(()=>TAUI.state.lib.chatPresets.length),3);
  await act('undo');await wait(doc=>TAStore.sameValue(doc,TAUI.state.lib.chatPresets[0]),'undo file migration',original);
  console.log('Verified grouped stitching, read-only assets, migration with library, history and temporary files, reference review and undo.');

  const selectRule=key=>click('[data-asset="'+key+'"]');
  const primary='extensions.regex_scripts:0',slow='extensions.regex_scripts:1',extra='regex_scripts:0';
  const before=await state();
  await act('assets');
  assert.equal(await run(()=>document.querySelectorAll('[data-cp-asset]').length),4);
  assert.equal(await run(()=>document.querySelectorAll('[data-asset]').length),3);
  assert.equal(await value(field('asset-policy')),'skip');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=remove-assets]').checked),false);
  assert.match(await run(()=>document.querySelector('.cp-double-warning').textContent),/执行两次/);
  await edit(field('asset-sample'),'rain rain');await act('run-asset');
  await wait(()=>[...document.querySelectorAll('.cp-dialog pre')].some(node=>node.textContent==='snow snow'),'offline replacement');
  await edit(field('asset-trial'),slow);await edit(field('asset-sample'),'a'.repeat(64)+'!');
  await act('run-asset');await wait(()=>document.querySelector('.cp-dialog').textContent.includes('正则试跑已超时'),'worker timeout');
  await act('run-asset');await edit(field('asset-trial'),extra);
  await wait(()=>!document.querySelector('[data-cp=run-asset]').disabled,'worker canceled on switch');
  assert.doesNotMatch(await run(()=>document.querySelector('.cp-dialog').textContent),/试跑已超时|试跑已取消/);
  await edit(field('asset-trial'),slow);await edit(field('asset-sample'),'a'.repeat(64)+'!');
  await act('run-asset');await finish('close');
  assert.deepEqual(await state(),before);

  await act('assets');await selectRule(primary);await selectRule(extra);
  await action('extract');await present(button('undo-extract'));
  const kept=await state();assert.deepEqual(kept.library.chatPresets[0],original);
  assert.equal(kept.library.regexScripts.length,2);assert.equal(kept.library.regexScripts[1].stId,'00');
  assert.deepEqual(kept.library.regexScripts[0],before.library.regexScripts[0]);
  assert.match(await run(()=>document.querySelector('.cp-double-warning').textContent),/执行两次/);
  await finish('close');await present(button('undo-last-extract'));
  await edit(field('name'),'Unsaved');await act('undo-last-extract');
  assert.equal((await state()).revision,kept.revision);
  await act('discard');await act('undo-last-extract');
  await wait(()=>!document.querySelector('[data-cp=undo-last-extract]'),'undo after dismissal');
  assertRestored((await state()).library,before.library);
  assert.deepEqual((await state()).state.versions,before.state.versions);

  await act('assets');await selectRule(primary);await edit(field('asset-policy'),'new');
  await action('extract');await present(button('undo-extract'));
  const copy=await state();
  assert.deepEqual(copy.library.regexScripts.map(r=>r.scriptName),['Prior','Rain']);
  assert.notEqual(String(copy.library.regexScripts[1].id),'0');
  assert.equal(copy.library.regexScripts[1].stId,0);
  await run(()=>{window.assetOwner=TALibraryDB.identity;TALibraryDB.identity=()=>'different-library';});
  try{
    await action('undo-extract');assert.equal((await state()).revision,copy.revision);
    assert.ok(await run(()=>!document.querySelector('.cp-message').hidden));
  }finally{await run(()=>{TALibraryDB.identity=window.assetOwner;delete window.assetOwner;});}
  await finish('undo-extract');assertRestored((await state()).library,before.library);

  const chooseBoth=async()=>{
    await act('assets');await selectRule(primary);await selectRule(extra);
    await edit(field('asset-policy'),'overwrite');await click(field('remove-assets'));
  };
  await chooseBoth();
  const prior=await state();
  await run(()=>{
    const p=IDBObjectStore.prototype,put=p.put;
    window.undoPut=()=>{p.put=put;delete window.undoPut;};
    p.put=function(value,key){
      if(key?.[0]==='chatPresetHistoryLatest')throw Error('simulated extraction failure');
      return put.apply(this,arguments);
    };
  });
  try{
    await action('extract');
    assert.match(await run(()=>document.querySelector('.cp-message').textContent),/simulated extraction failure/);
  }finally{await run(()=>window.undoPut());}
  assert.deepEqual(await state(),prior);
  assert.deepEqual(await current(),original);
  await action('extract');await present(button('undo-extract'));
  const extracted=await state(),rules=extracted.library.regexScripts;
  assert.equal(extracted.revision,prior.revision+1);
  assert.deepEqual(rules.map(r=>r.scriptName),['Rain','Tag']);
  assert.deepEqual([rules[0].id,rules[0].stId,rules[1].stId],[0,0,'00']);
  assert.deepEqual(rules[0].stExtras,{vendor:[0,'00'],oldField:7});
  assert.equal(extracted.state.versions.length,prior.state.versions.length+1);
  assert.deepEqual(extracted.state.versions.at(-1).value,prior.library.regexScripts[0]);
  assert.deepEqual(await run(async()=>(await TAChatPresetHistory.latest(0)).value),original);
  assert.deepEqual((await current()).rawParams.extensions.regex_scripts,original.rawParams.extensions.regex_scripts.slice(1));
  assert.deepEqual((await current()).rawParams.regex_scripts,[]);
  await finish('undo-extract');
  const restored=await state();
  assert.equal(restored.revision,extracted.revision+1);
  assert.equal(restored.state.versions.length,extracted.state.versions.length+1);
  assert.deepEqual(restored.state.versions.at(-1).value,extracted.library.regexScripts[0]);
  assertRestored(restored.library,prior.library);
  assert.deepEqual(await current(),original);

  await chooseBoth();await action('extract');await present(button('undo-extract'));
  const revision=(await state()).revision;
  for(const field of ['regexScripts','chatPresets']){
    const key=field==='regexScripts'?'scriptName':'name';
    const old=await run((bucket,key)=>{
      const row=TAUI.state.lib[bucket][0],old=row[key];row[key]='Newer edit';return old;
    },field,key);
    await action('undo-extract');assert.equal((await state()).revision,revision);
    assert.equal(await run((bucket,key)=>TAUI.state.lib[bucket][0][key],field,key),'Newer edit');
    await run((bucket,key,old)=>{TAUI.state.lib[bucket][0][key]=old;},field,key,old);
  }
  await finish('undo-extract');assertRestored((await state()).library,prior.library);
  console.log('Verified Worker success, timeout and cancellation, duplicate choices, atomic failure, both histories, undo and drift guards.');

  const policyKeys=['跳过','另存新条','覆盖'];
  const translations=await run(keys=>{
    const {phrases}=TAI18n.catalog();
    return keys.map(key=>phrases[key]);
  },policyKeys);
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'migration viewport',width);
    for(const lang of ['en','ja','ko','ru','th','zh']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      for(const name of ['assets','migrate']){
        await act(name);
        if(name==='migrate'){
          await edit(field('old-preset'),'00');await edit(field('current-preset'),'update');
          await action('preview-migration');await click('.cp-version summary');
        }else{
          const options=await run(()=>Array.from(document.querySelector('[data-cp-field="asset-policy"]').options,
            o=>[o.value,o.textContent]));
          const [skip,save,overwrite]=translations.map((row,i)=>{
            assert.ok(row?.[lang]?.trim(),lang+' '+policyKeys[i]);
            if(lang!=='zh')assert.notEqual(row[lang],policyKeys[i],lang+' '+policyKeys[i]);
            return row[lang];
          });
          assert.deepEqual(options,[['skip',skip],['new',save],['overwrite',overwrite+' · Prior · 0']],lang);
        }
        const overflow=await run(async()=>{
          await document.fonts.ready;
          return [...document.querySelectorAll('html,.cp-native,.cp-dialog,.cp-body,.cp-grid,.cp-asset-list,.cp-source,.cp-actions,.cp-diff')]
            .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
        });
        assert.deepEqual(overflow,[],name+' '+lang+' '+width+' '+JSON.stringify(overflow));
        assert.equal(await run(()=>document.querySelector('.cp-dialog h2').textContent),
          await run(key=>TAUI.t(key),name==='migrate'?'版本迁移':'扩展资产'));
        await finish('close');
      }
    }
  }
  console.log('Verified migration and extension assets at 390/1440 px in six locales.');

  // The 16 MiB ST file picker limit stays in place. Two already saved local
  // versions can be much larger. Do not transfer their bodies through CDP.
  await run(async()=>{
    const lib=TAStore.emptyLibrary(),payload='x'.repeat(20*1024*1024);
    lib.chatPresets=[0,'00'].map((id,i)=>TAChatPresets.importNativePreset({
      prompts:[],extensions:{vendor:{payload},flag:i},
    },{id,name:'Large '+id}).preset);
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  await open();await click('[data-cp-open="0"]');await act('migrate');
  await edit(field('current-preset'),'00');
  const startTime=performance.now();
  await action('preview-migration');
  assert.deepEqual(await decisions(),[['rawParams/extensions/flag','']]);
  await present('[data-cp-extension=vendor][data-change=same]');
  await edit(choice('rawParams/extensions/flag'),'disk');
  assert.ok(await run(()=>document.querySelector('.cp-dialog').textContent.length<10000));
  const elapsed=Math.round(performance.now()-startTime);
  await finish('apply-migration');
  assert.deepEqual(await run(async()=>{
    const current=TAUI.state.lib.chatPresets[0],previous=(await TAChatPresetHistory.latest(0)).value;
    const now=current.rawParams.extensions,then=previous.rawParams.extensions;
    return [now.vendor.payload.length,now.vendor.payload===then.vendor.payload,now.flag,then.flag];
  }),[20*1024*1024,true,1,0]);
  console.log('Verified 20 MiB local migration and undo snapshot. Preview and choice took '+elapsed+' ms.');
}

// Opt in with QUILVORI_PRESET_BENCH=1. Workload and measurement do not rely
// on the new history internals, so they can also run against the previous UI.
async function benchmark({win,api,run,open,click,act,present,finish}){
  const bytes=await run(async()=>{
    const lib=TAStore.emptyLibrary(),doc=TAChatPresets.createDefaultChatPreset('Benchmark');
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Benchmark'}];
    const rows=Array.from({length:1024},(_,i)=>({id:i,content:String(i).padEnd(3328,'x')}));
    doc.rawParams.extensions={vendor:{rows},flag:1};
    lib.chatPresets=[doc];
    const snapshots=Array.from({length:8},(_,i)=>TAChatPresetHistory.createSnapshot({...doc,name:'v'+i},'edit','v'+i,i));
    await TAUI.commitLibrary(TAStore.verify(lib),[],false,null,{chatPresetSnapshots:snapshots});
    return new TextEncoder().encode(JSON.stringify(doc)).length;
  });
  assert.ok(bytes>3*1024**2 && bytes<5*1024**2);
  await open();api.attach('1.3');
  await api.sendCommand('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await click('[data-cp-open]');
  const pid=win.webContents.getOSProcessId();
  const rss=()=>app.getAppMetrics().find(p=>p.pid===pid).memory.workingSetSize/1024;
  const heap=async()=>(await api.sendCommand('Runtime.getHeapUsage')).usedSize/1024**2;
  const stats={bytes,snapshots:8,electron:process.versions.electron};
  const rounded=n=>Math.round(n*100)/100;
  async function measure(name){
    await api.sendCommand('HeapProfiler.collectGarbage');
    let working=rss(),used=await heap(),pending;
    const sample=()=>{
      working=Math.max(working,rss());
      if(!pending)pending=heap().then(n=>{used=Math.max(used,n);pending=null;});
    };
    const interval=setInterval(sample,5);
    try{
      const ms=await run(async name=>{
        const q=s=>document.querySelector(s);
        const until=async s=>{
          const stop=performance.now()+30000;
          while(!q(s)){
            if(performance.now()>stop)throw Error('Benchmark timeout '+s);
            await new Promise(resolve=>setTimeout(resolve,1));
          }
        };
        const start=performance.now(),lib=TAUI.state.lib;
        if(name==='history'){
          q('[data-cp=more-tools]').click();
          q('[data-cp=history]').click();
          await until('.cp-version summary');
        }else if(name==='expand'){
          q('.cp-version summary').click();
          await until('[data-cp=snapshot-export]:enabled');
        }else if(name==='freeze'){
          window.frozenSides=['chat','gemini'].map(protocol=>TAAbPlaytest.captureSideSnapshot(lib,
            {cardId:0,presetKind:'native',presetId:lib.chatPresets[0].id,protocol}));
        }else if(name==='compare'){
          q('[data-cp=compare]').click();
          await until('[data-cp-change="rawParams/extensions/flag"]');
        }else{
          const input=q('[data-cp-field=temperature]'),samples=[];
          for(let i=0;i<65;i++){
            const t=performance.now();
            input.value=String((i+1)/100);input.dispatchEvent(new Event('input',{bubbles:true}));
            void document.body.offsetHeight;
            if(i>=5)samples.push(performance.now()-t);
          }
          return samples.sort((a,b)=>a-b)[Math.ceil(0.95*samples.length)-1];
        }
        void document.body.offsetHeight;
        return performance.now()-start;
      },name);
      sample();await pending;
      stats[name]={ms:rounded(ms),rssMiB:rounded(working),heapMiB:rounded(Math.max(used,await heap()))};
    }finally{clearInterval(interval);await pending;}
  }
  await measure('history');await measure('expand');await finish('close');
  await measure('freeze');
  await run(()=>{
    delete window.frozenSides;
    const copy=TAChatPresets.exportNativePreset(TAUI.state.lib.chatPresets[0]);
    copy.extensions.flag=2;
    const file=new File([JSON.stringify(copy)],'Compare.json',{type:'application/json'});
    TAUI.pickFile=async()=>file;
  });
  await act('sync');await present('[data-cp=compare]');await measure('compare');await finish('close');
  await run(()=>{document.querySelector('.cp-params').open=true;});
  await measure('inputP95');
  console.log('Preset benchmark',JSON.stringify(stats));
  api.detach();
}
