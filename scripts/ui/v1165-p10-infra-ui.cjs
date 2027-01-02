// Full shell, isolated desktop vault and library. Local loopback replies only.
'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('../../test/desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'p10-infra'),errors=[],requests=[];
setTimeout(()=>{console.error('P10 UI timeout');app.exit(1);},90000).unref();
if(process.platform==='win32')app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setPath('userData',device);app.setPath('sessionData',device);
app.on('browser-window-created',(_,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  if(process.platform==='win32'){
    win.setSkipTaskbar(true);win.setOpacity(0);win.showInactive();
  }
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((request,done)=>{
  const network=/^(https?|wss?|ftp):/i.test(request.url);
  if(network)requests.push(request.url);
  done({cancel:network});
}));
require('../../electron/main');

app.whenReady().then(async()=>{
  const win=BrowserWindow.getAllWindows()[0],wc=win.webContents,debug=wc.debugger;
  const run=(fn,...args)=>wc.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,desc,...args)=>poll(()=>run(fn,...args),desc,220);
  const click=selector=>run(q=>{
    const el=document.querySelector(q);
    if(!el?.getClientRects().length || el.matches(':disabled') || el.closest('[inert]'))throw Error('Control unavailable '+q);
    el.click();
  },selector);
  const edit=(selector,value)=>run((q,value)=>{
    const el=document.querySelector(q);
    if(!el || el.matches(':disabled'))throw Error('Input unavailable '+q);
    el.value=value;
    if(el.value!==value)throw Error('Invalid option for '+q);
    el.dispatchEvent(new Event(el.matches('select')?'change':'input',{bubbles:true}));
  },selector,value);
  const close=async()=>{
    await click('#set-close');
    await wait(()=>!document.querySelector('#set-close'),'close settings');
  };
  const sample=async name=>{
    const dir=process.env.QUILVORI_P10_SAMPLE_DIR;
    if(!dir)return;
    await fs.mkdir(dir,{recursive:true});
    await run(async()=>{await document.fonts.ready;return document.body.offsetHeight;});
    // A paused animation in a hidden desktop window may never finish.
    await delay(550);
    const {data}=await debug.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
  };
  const overflow=async selector=>{
    const bad=await run(q=>[document.documentElement,...document.querySelectorAll(q)].filter(el=>{
      const r=el.getBoundingClientRect();
      return el.clientWidth && (el.scrollWidth>el.clientWidth+1 || r.left < -1 || r.right>innerWidth+1);
    }).map(el=>[el.id || el.className,el.clientWidth,el.scrollWidth]),selector);
    assert.deepEqual(bad,[],'Horizontal overflow '+JSON.stringify(bad));
  };
  await waitForWorkbench(run,'index');
  debug.attach('1.3');
  await run(async()=>{
    await NIJANModel.ready;
    TAI18n.save({lang:'zh',bootAnimation:'off'});TAI18n.apply();
    TAWorkspace.dismissBootSplash();
    const lib=TAStore.emptyLibrary();
    const prompts=[
      {identifier:0,name:'叙事视角',role:'system',content:'Maintain a limited point of view.'},
      {identifier:'chatHistory',marker:true},
      {identifier:'local',name:'创作手记',role:'system',content:'PRIVATE_BODY_45'},
      {identifier:'tone',name:'对白节奏',role:'user',content:'Vary the dialogue rhythm.'},
      {identifier:'end',name:'结尾提示',role:'assistant',content:'Keep the ending open.'}];
    const order=prompts.map(p=>({identifier:p.identifier,enabled:true}));
    const doc=TAChatPresets.importNativePreset({prompts,prompt_order:[{character_id:0,order},{character_id:100001,order}]},
      {id:0,name:'听雨楼 · 叙事节奏'}).preset;
    doc.meta.noSendIdentifiers=['local'];
    lib.chatPresets.push(doc);
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    NIJANModel.save({baseUrl:'http://127.0.0.1:11000/v1',protocol:'chat',model:'draft-local',allowEmptyKey:true});
    await NIJANModel.flushCredentials();
    TAUI.openSettings();
  });
  assert.ok(await run(()=>document.querySelector('#delete-profile').disabled));
  assert.equal(await run(()=>document.querySelector('#profile-name').value),'');
  await click('#duplicate-profile');
  await click('#rename-profile');
  assert.ok(await run(()=>document.activeElement.id==='profile-name' && document.activeElement.value.includes('副本')));
  await edit('#profile-name','灵感速写');
  await click('#rename-profile');
  const copy=await run(()=>NIJANModel.profiles().find(p=>p.name==='灵感速写' && p.active)?.id);
  assert.ok(copy);
  await edit('#model-fast-profile',copy);
  await click('#settings-writing-tab');
  await edit('#authoring-base-preset','0');
  await edit('#authoring-base-scope','0');
  await click('[data-base-block="0"]');
  await click('[data-base-block=tone]');
  await click('#authoring-base-enabled');
  await click('#authoring-base-preset-panel summary');
  assert.ok(await run(()=>document.querySelector('[data-base-block=local]').disabled &&
    !document.querySelector('#authoring-base-preset-panel').textContent.includes('PRIVATE_BODY_45') &&
    document.querySelectorAll('.qv-base-sequence span').length===5));
  await edit('#authoring-base-profile',copy);
  await click('#authoring-base-override');
  await click('[data-base-block=end]');
  await close();
  await run(async()=>{await TAUI.flush();await NIJANModel.flushCredentials();});
  await win.loadFile(path.join(__dirname,'../../studio.html'));
  await waitForWorkbench(run,'studio');
  assert.ok(await run(async id=>{
    await NIJANModel.ready;
    const cfg=TAUI.state.lib.settings.authoringBasePreset;
    return NIJANModel.fastProfileId()===id && cfg.default.blockIds.length===2 &&
      cfg.default.scopeId===0 && cfg.byProfile[id].blockIds.length===3;
  },copy));
  await click('[data-mode=create]');
  await click('.qv-base-badge');
  assert.equal(await run(()=>document.querySelector('.qv-base-badge').dataset.state),'paused');
  await click('.qv-base-badge');
  assert.equal(await run(()=>document.querySelector('.qv-base-badge').dataset.state),'active');
  await run(async()=>{
    await TAUI.flush();
    TAUI.openSettings({profileId:NIJANModel.fastProfileId()});
  });
  await edit('#connection-profiles','default');
  assert.equal(await run(()=>document.querySelector('.qv-base-badge')?.dataset.state),'active');
  await close();
  await run(()=>TAUI.openSettings({profileId:NIJANModel.fastProfileId()}));
  await click('#delete-profile');
  await wait(()=>!!document.querySelector('[data-act=delete]'),'delete confirmation');
  assert.match(await run(()=>document.querySelector('#modal-root .modal p').textContent),/灵感速写.*轻量任务.*底层创作预设/);
  await click('#modal-root [data-act=cancel]');
  await wait(()=>!!document.querySelector('#delete-profile'),'settings after cancel');
  assert.equal(await run(()=>document.querySelector('#connection-profiles').value),copy);
  await click('#delete-profile');
  await wait(()=>!!document.querySelector('#modal-root [data-act=delete]'),'delete again');
  await click('#modal-root [data-act=delete]');
  await wait(()=>document.querySelector('#delete-profile')?.disabled,'last profile');
  assert.ok(await run(id=>NIJANModel.profiles().length===1 && NIJANModel.fastProfileId()==='' &&
    !Object.hasOwn(TAUI.state.lib.settings.authoringBasePreset.byProfile,id) &&
    document.querySelector('#connection-profiles').value==='default',copy));
  await close();
  await run(()=>{
    const config=TAUI.state.lib.settings.authoringBasePreset;
    config.default.presetId='removed';
    TAUI.renderStage();
  });
  await click('.qv-base-badge[data-state=missing]');
  assert.ok(await run(()=>document.querySelector('#settings-writing-tab').getAttribute('aria-selected')==='true' &&
    document.querySelector('#authoring-base-preset-panel .qv-base-warning')?.textContent.includes('已失效')));
  await edit('#authoring-base-preset','0');
  await edit('#authoring-base-scope','0');
  await click('[data-base-block="0"]');
  await click('[data-base-block=tone]');
  await close();
  assert.equal(await run(()=>document.querySelector('.qv-base-badge')?.dataset.state),'active');
  await run(async()=>{await TAUI.flush();await NIJANModel.flushCredentials();});
  const reduced=await run(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  if(process.argv.includes('--force-prefers-reduced-motion'))assert.ok(reduced);
  for(const width of [390,1440]){
    await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport',width);
    for(const scheme of ['light','dark']){
      const tag=width+'-'+scheme;
      assert.equal(await run(scheme=>{
        const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
        TAUI.applyTheme();TAUI.renderStage();
        for(const node of [...document.querySelectorAll('#toasts .toast')])node.dismissToast?.(true);
        TAUI.openSettings();
        return document.body.dataset.pageScheme;
      },scheme),scheme);
      await overflow('.ws-settings,.ws-settings-content,#settings-model-panel,#model-fast-profile');
      if(width===1440 && scheme==='dark')await sample('profiles-'+tag);
      await click('#settings-writing-tab');
      await click('#authoring-base-preset-panel summary');
      if(width===390)await run(()=>document.querySelector('#authoring-base-preset-panel details').scrollIntoView({block:'nearest'}));
      await overflow('.ws-settings,.ws-settings-content,#authoring-base-preset-panel,.qv-base-blocks,.qv-base-sequence');
      await sample('preset-'+tag);
      await close();
      assert.ok(await run(async()=>{
        await TAUI.flush();await NIJANModel.flushCredentials();
        const blocked=()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
        if(blocked())return false;
        TAUI.go('prompts');
        window.trayEvents=[];
        window.trayJob=TABgTaskTray.register({id:'preset',route:'prompts',label:'预设助手',
          detail:'整理对白与场景规则',onOpen:()=>trayEvents.push('open'),onHide:()=>trayEvents.push('hide')});
        if(document.querySelector('#qv-bg-task-tray'))return false;
        TAUI.go('studio');
        return blocked() && !trayJob.signal.aborted && TABgTaskTray.running() && trayEvents.join()==='hide';
      }),'navigation and beforeunload');
      if(!await run(()=>!!document.querySelector('.qv-base-badge')))await click('[data-mode=create]');
      await run(()=>{
        window.secondJob=TABgTaskTray.register({id:'second',label:'创作素材',detail:'检查所选条目'});
        secondJob.minimize();
        trayJob.finish('点击查看结果');
      });
      await wait(()=>document.querySelector('#toasts [data-toast-id="bg-task-preset"]')?.getBoundingClientRect().bottom<=
        document.querySelector('#qv-bg-task-tray').getBoundingClientRect().top,'separate toast and tray');
      await overflow('#qv-bg-task-tray,.qv-bg-task,#toasts,.qv-base-badge');
      assert.ok(await run(()=>document.querySelectorAll('.qv-bg-task').length===2 &&
        document.querySelector('.qv-bg-close').hasAttribute('aria-label') &&
        document.querySelector('.qv-base-badge').dataset.state==='active'));
      await sample('tray-'+tag);
      await click('[data-task-id=second] .qv-bg-close');
      assert.ok(await run(()=>secondJob.signal.aborted && !TABgTaskTray.running()));
      await run(()=>document.querySelector('.qv-bg-open').focus());
      const enter=scheme==='light';
      const key={key:enter?'Enter':' ',code:enter?'Enter':'Space',windowsVirtualKeyCode:enter?13:32};
      await debug.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',...key,text:enter?'\r':' '});
      await debug.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',...key});
      await wait(()=>TAUI.state.route==='prompts' && trayEvents.join()==='hide,open','keyboard restore');
      assert.ok(await run(()=>{
        trayJob.dismiss();TAUI.go('studio');
        return !document.querySelector('#qv-bg-task-tray') && !document.body.classList.contains('has-bg-tasks');
      }));
    }
  }
  assert.ok(await run(async()=>{
    const job=TABgTaskTray.register({label:'Test'});
    job.minimize();
    await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    return job.signal.aborted && !document.querySelector('#qv-bg-task-tray') && !TABgTaskTray.running();
  }));
  // P12-3. Preserve the saved binding until the user confirms a workbench
  // suggestion. Exercise production IndexedDB transactions and profile changes.
  await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  const second=await run(async()=>{
    window.q=s=>document.querySelector(s);
    window.config=()=>TAUI.state.lib.settings.authoringBasePreset;
    window.preferences=()=>TAUI.openSettings({focus:'authoring-base-preset-panel'});
    window.clearToasts=()=>{for(const n of [...document.querySelectorAll('#toasts .toast')])n.dismissToast?.(true);};
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'沈舟',description:'修船工，熟悉潮汐和钟表。'}];
    const prompts=[
      {identifier:0,role:'system',name:'人物动机',content:'<writing_voice>用动作表现选择。</writing_voice>'},
      {identifier:'00',role:'user',name:'叙事视角',content:'用人物能听见的声音交代距离。'.repeat(30)},
      {identifier:'lock',name:'聊天格式',role:'system',content:'必须以 <ta_plan> 开头'},
      {identifier:'secret',name:'本地手记',content:'PRIVATE_BODY_123 {{roll 1d100}}'},
      {identifier:'chatHistory',marker:true},
      {identifier:'macro',name:'运行时变量',role:'user',content:'{{getvar::mood}}'},
      {identifier:'tail',name:'回复开头',role:'assistant',content:'A final turn',injection_position:1,injection_depth:1},
      {identifier:'large',name:'世界背景',role:'system',content:'老港口的灯塔亮起。'.repeat(330)},
    ];
    const order=prompts.map(({identifier})=>({identifier,enabled:true}));
    const doc=TAChatPresets.importNativePreset({prompts,prompt_order:[{character_id:0,order},
      {character_id:'00',order:[{identifier:'lock',enabled:true}]}]},{id:0,activeScopeId:0,name:'潮汐与钟表'}).preset;
    doc.meta.noSendIdentifiers=['secret'];
    Object.assign(doc.meta,{isTemplate:true,templateSummary:'Source',linkedWorks:{characterIds:['0']}});
    lib.chatPresets=[doc];window.originalPreset=structuredClone(doc);
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    NIJANModel.save({contextWindow:4096});
    const alternate=NIJANModel.duplicateProfile('default','编辑校样');
    NIJANModel.selectProfile('default');await NIJANModel.flushCredentials();
    TAUI.state.cardView='edit';TAUI.state.sel.character='0';TAUI.go('characters');clearToasts();
    preferences();return alternate;
  });
  const base='#authoring-base-preset-panel',badge='.qv-base-badge';
  const shown=selector=>wait(s=>!!q(s)?.getClientRects().length,'visible '+selector,selector);
  await click('#authoring-base-generate');
  await wait(()=>config()?.default.enabled && TAUI.state.lib.chatPresets.length===2,'create and bind');
  assert.ok(await run(()=>config().default.blockIds.length===3 && !q('[data-risk]') &&
    TAAuthoringPreset.resolve(TAUI.state.lib,'create:character').active));
  await edit('#authoring-base-preset','0');
  await edit('#authoring-base-scope','0');
  await click('#authoring-base-all');
  await click(base+' summary');
  assert.deepEqual(await run(()=>{
    const root=q('#authoring-base-preset-panel');
    return [root.querySelectorAll('summary').length,root.querySelectorAll('.qv-base-segments li').length,
      root.querySelector('.qv-base-window').textContent.includes('%'),!!root.querySelector('.qv-base-warning'),
      [...root.querySelectorAll('[data-risk]')].map(tag=>tag.dataset.risk).sort(),
      q('[data-base-block=secret]').closest('.qv-base-rule').querySelectorAll('button').length,
      root.textContent.includes('PRIVATE_BODY_123'),root.textContent.includes('system'),root.textContent.includes('@D1')];
  }),[1,3,true,true,['assistant_prefill','format_lock','large_block','st_macro'],0,false,true,true]);
  assert.ok(await run(()=>{
    const panel=q('#authoring-base-preset-panel');
    NIJANModel.save({contextWindow:0});panel.refreshPreview();
    const unknown=!panel.querySelector('.qv-base-window') && !!panel.querySelector('.qv-base-warning');
    NIJANModel.save({contextWindow:4096});panel.refreshPreview();
    return unknown && !!panel.querySelector('.qv-base-window');
  }));
  await click('#authoring-base-peek-1');
  assert.ok(await run(()=>q('#base-excerpt-1').hasAttribute('data-no-translate') &&
    q('#base-excerpt-1').textContent===originalPreset.prompts[1].content.slice(0,200)+'…' &&
    q('#authoring-base-peek-1').getAttribute('aria-expanded')==='true'));
  await click('#authoring-base-peek-1');
  await click('#authoring-base-compatible');
  assert.deepEqual(await run(()=>config().default.blockIds),[0,'00','large']);
  await click('#authoring-base-writing');
  assert.ok(await run(()=>q('#authoring-base-preset-panel').textContent.includes(TAUI.t('当前未勾选任何生效任务类型'))));
  await click('#authoring-base-writing');await click('#authoring-base-planning');
  await edit('#authoring-base-profile',second);
  assert.ok(await run(()=>q('#authoring-base-compatible').matches(':disabled') && q('#authoring-base-copy').matches(':disabled')));
  await click('#authoring-base-override');
  await edit('#authoring-base-scope','00');
  await click('#authoring-base-compatible');
  assert.ok(await run(id=>!config().byProfile[id].blockIds.length && q('#authoring-base-generate') &&
    q('#authoring-base-preset-panel .qv-base-warning'),second));
  await edit('#authoring-base-scope','0');
  await run(()=>{
    const commit=TAUI.commitLibrary;
    TAUI.commitLibrary=async()=>{TAUI.commitLibrary=commit;throw Error('资料库已变化，请重新打开。');};
  });
  await click('#authoring-base-copy');
  assert.ok(await run(id=>TAUI.state.lib.chatPresets.length===2 && config().byProfile[id].presetId===0,second));
  await click('#authoring-base-copy');
  await wait(()=>TAUI.state.lib.chatPresets.length===3,'atomic copy');
  assert.ok(await run(id=>{
    const docs=TAUI.state.lib.chatPresets,copy=docs[0],binding=config().byProfile[id];
    const scope=copy.prompt_order[0].order;
    return TAStore.sameValue(originalPreset,TAStore.byId(docs,0)) && config().default.presetId===0 &&
      copy.id===binding.presetId && copy.meta.derivedFrom===0 && !copy.meta.isTemplate &&
      !copy.meta.templateSummary && !copy.meta.linkedWorks && copy.meta.noSendIdentifiers[0]==='secret' &&
      scope.find(r=>r.identifier==='secret').enabled && copy.prompts[3].content==='PRIVATE_BODY_123 {{roll 1d100}}' &&
      ['macro','tail','lock'].every(k=>scope.find(r=>r.identifier===k).enabled===false) &&
      copy.prompt_order[1].order[0].enabled && !q('#authoring-base-preset-panel').textContent.includes('PRIVATE_BODY_123') &&
      binding.enabled && TAAuthoringPreset.resolve(TAUI.state.lib,'edit',{profileId:id}).count===3;
  },second));
  await click('#authoring-base-enabled');
  await edit('#authoring-base-profile','');
  await run(()=>{clearToasts();q('#authoring-base-preset-panel').scrollIntoView({block:'start'});});
  await sample('writing-blocks');
  await run(()=>q('.qv-base-segments').scrollIntoView({block:'center'}));
  await sample('writing-sequence');
  await click('#authoring-base-workbench');
  await shown('.cp-editor-head [data-base-link]');
  assert.ok(await run(()=>q('.cp-editor-head [data-base-link]').textContent.includes(TAUI.t('底层创作预设使用中'))));
  await click('[data-cp=base-preset]');await shown(base);await close();
  await click('[data-cp=back-shelf]');
  await shown('[data-cp-card="0"] [data-base-link]');
  await click('[data-cp=open-templates]');
  assert.equal(await run(()=>document.querySelectorAll('.cp-template-card').length),5);
  await click('[data-cp=authoring-templates]');
  assert.equal(await run(()=>document.querySelectorAll('.cp-template-card').length),2);
  await sample('writing-templates');
  await click('[data-cp-template=authoring_literary_restraint] [data-cp=use-template]');
  await shown('.cp-editor-head [data-cp=base-preset]');
  await click('[data-cp=base-preset]');await shown('#authoring-base-confirm');
  assert.ok(await run(()=>config().default.presetId===0 && q('#authoring-base-preset').value===TAUI.state.lib.chatPresets[0].id));
  await close();assert.equal(await run(()=>config().default.presetId),0);
  await click('[data-cp=base-preset]');await click('#authoring-base-confirm');
  assert.ok(await run(()=>config().default.presetId===TAUI.state.lib.chatPresets[0].id && config().default.blockIds.length===3));
  await close();await sample('writing-workbench');
  console.log('Authoring templates, explicit binding, local-only blocks, conflict scan and atomic scoped copy passed.');
  await run(()=>{TAUI.go('studio');});
  await shown('[data-mode=review]');await click('[data-mode=review]');
  assert.ok(await run(()=>!q('.ai-workbench .qv-base-badge')));
  for(const mode of ['pair','create']){
    await click('[data-mode='+mode+']');
    await shown('.ws-studio-heading .qv-base-badge[data-state=active]');
  }
  await run(()=>{TAUI.openAddress('studio.html?tool=first-card-idea');});
  await shown('.qv-first-card .qv-base-badge[data-state=excluded]');
  await click('.qv-first-card .qv-base-badge');await shown(base);
  await click('#authoring-base-planning');await close();
  await shown('.qv-first-card .qv-base-badge[data-state=active]');
  await run(()=>{TAUI.go('lore');TAWorldBlueprintPanel.open();});
  await shown('.bp-header .qv-base-badge[data-state=active]');
  await click('.bp-header .qv-base-badge');await shown('.bp-header .qv-base-badge[data-state=paused]');
  await click('.bp-header .qv-base-badge');await click('[data-bp=close]');
  await wait(()=>!q('.world-blueprint'),'blueprint closed');
  await run(()=>TAUI.go('personas'));
  await click('[data-persona-new]');await shown('[data-persona-ai-host] .qv-base-badge[data-state=active]');
  await click('[data-persona-ai-host] .qv-base-badge');
  await shown('[data-persona-ai-host] .qv-base-badge[data-state=paused]');
  await click('[data-persona-ai-host] .qv-base-badge');
  // The old toolbar trigger is retired. Mount the public drawer in this
  // isolated editor exactly as in the dedicated copilot suite.
  await run(()=>{
    TAUI.state.cardView='edit';TAUI.go('characters');
    TAEditorCopilotPanel.mount(q('#stage .toolbar'),true);
  });
  await click('[data-act=editor-copilot]');
  const pilot='#editor-copilot ',profile=pilot+'[data-profile-id]';
  await shown(pilot+badge+'[data-state=active]');
  await edit(profile,second);
  await shown(pilot+badge+'[data-state=paused]');
  await click(pilot+badge);
  assert.ok(await run(id=>config().byProfile[id].enabled && config().default.enabled,second));
  await run(()=>{clearToasts();});
  await sample('writing-copilot');

  // Exercise the desktop transport, malformed JSON, the normalized receipt
  // and both recovery controls with one local request.
  const posts=[];
  const server=http.createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    posts.push({method:req.method,url:req.url,body:Buffer.concat(chunks).toString()});
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:'<draft>'},finish_reason:'stop'}]}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const result=await run(async(id,baseUrl)=>{
      NIJANModel.save({providerId:'custom',baseUrl,protocol:'chat',useDesktopProxy:true,
        allowEmptyKey:true,contextWindow:120000,model:'draft-local'},id);
      await NIJANModel.flushCredentials();
      try{await NIJANModel.runTask('create:character',{brief:'为修船工写一份人物小传。'},{profileId:id});}
      catch(error){
        if(error.code!=='invalid-output' || !error.recordId)throw error;
        const record=NIJANModel.history().find(row=>row.id===error.recordId);
        TASystemMessagePanel.open({taskId:record.id,output:record.output,status:record.status});
        return [record.basePreset.profileId,record.basePreset.count,error.message.includes(record.basePreset.name),
          record.output,JSON.stringify(record).includes('PRIVATE_BODY_123')];
      }
    },second,'http://127.0.0.1:'+server.address().port+'/v1');
    assert.deepEqual(result,[second,3,true,'<draft>',false]);
    assert.equal(posts.length,1);
    assert.equal(posts[0].method,'POST');assert.equal(posts[0].url,'/v1/chat/completions');
    assert.match(posts[0].body,/用动作表现选择/);
    assert.doesNotMatch(posts[0].body,/PRIVATE_BODY_123|<ta_plan>|getvar::mood|A final turn/);
  }finally{server.close();}
  await shown('[data-message-base-pause]');
  await sample('writing-error');
  await click('[data-message-base-pause]');
  assert.ok(await run(id=>!config().byProfile[id].enabled && config().default.enabled &&
    q('#editor-copilot .qv-base-badge').dataset.state==='paused',second));
  await click('[data-message-base-check]');await shown(base);
  assert.ok(await run(id=>q('#authoring-base-profile').value===id && !q('#authoring-base-enabled').checked,second));
  await close();await click('[data-copilot-close]');
  console.log('Studio task boundaries, first card, blueprint, persona, copilot routing and message actions passed.');

  for(const width of [390,1440]){
    await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:960,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'preset viewport',width);
    for(const scheme of ['light','dark'])for(const lang of ['zh','en','ja','ru','ko','th']){
      await run((scheme,lang,reduced)=>{
        TAI18n.save({lang,motion:reduced?'full':'off'});TAI18n.apply();
        const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
        TAUI.applyTheme();TAUI.renderStage();clearToasts();preferences();
      },scheme,lang,reduced);
      await edit('#authoring-base-preset','0');await click('#authoring-base-compatible');
      await click('#authoring-base-peek-1');await click(base+' summary');
      await overflow('.ws-settings,.ws-settings-content,#authoring-base-preset-panel,.qv-base-blocks,.qv-base-meta,'+
        '.qv-base-segments,.qv-base-sequence,#authoring-base-preset-panel button,.qv-base-excerpt');
      assert.ok(await run(()=>!q('#authoring-base-preset-panel').textContent.includes('PRIVATE_BODY_123') &&
        q('.qv-base-segments').children.length===3));
      if(reduced)assert.ok(await run(()=>!q('#authoring-base-preset-panel').getAnimations({subtree:true})
        .some(animation=>animation.playState==='running')));
      if(lang==='ru' && width===390 && scheme==='light'){
        await run(()=>{clearToasts();q('.qv-base-blocks').scrollIntoView({block:'center'});});
        await sample('writing-mobile');
      }
      await close();
    }
  }
  console.log('P12-3 conflict and token previews passed in all six locales, both widths and light/dark rooms.');
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('P10-1 profile lifecycle, writing preferences, badge and task tray passed at 390/1440px, light/dark. Reduced motion:',reduced,
    'External requests:',requests.length,'Console/CSP errors:',errors.length);
}).then(()=>app.exit(0),error=>{console.error(error.stack || error,errors);app.exit(1);});
