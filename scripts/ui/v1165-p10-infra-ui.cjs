// Full shell, isolated desktop vault and library. No provider requests.
'use strict';
const assert=require('node:assert/strict');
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
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('P10-1 profile lifecycle, writing preferences, badge and task tray passed at 390/1440px, light/dark. Reduced motion:',reduced,
    'External requests:',requests.length,'Console/CSP errors:',errors.length);
}).then(()=>app.exit(0),error=>{console.error(error.stack || error,errors);app.exit(1);});
