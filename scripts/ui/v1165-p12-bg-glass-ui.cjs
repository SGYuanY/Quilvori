// Exercise production renderer and IPC against a loopback-only, manually
// released provider. No credentials or user library from the host are used.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const {once}=require('node:events');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('../../test/desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'bg-glass-device'),external=[],errors=[],requests=[];
app.setPath('userData',device);app.setPath('sessionData',device);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
setTimeout(()=>{console.error('Background panel timeout');app.exit(1);},240000).unref();
let base;
const server=http.createServer(async(req,res)=>{
  const parts=[];
  for await(const part of req)parts.push(part);
  const call={url:req.url,data:JSON.parse(Buffer.concat(parts).toString()),res};
  res.on('close',()=>{call.aborted=!res.writableEnded;});
  requests.push(call);
});
app.on('browser-window-created',(_event,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
});
app.whenReady().then(()=>{
  session.defaultSession.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url) && new URL(url).origin!==base;
    if(outside)external.push(url);
    done({cancel:outside});
  });
});
require('../../electron/main');

app.whenReady().then(async()=>{
  const win=BrowserWindow.getAllWindows()[0],debug=win.webContents.debugger;
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description,220);
  const visible=q=>wait(selector=>document.querySelector(selector)?.getClientRects().length,q,q);
  const click=selector=>run(q=>{
    const node=document.querySelector(q);
    if(!node?.getClientRects().length || node.matches(':disabled') || node.closest('[inert]'))
      throw Error('Unavailable '+q+' '+document.querySelector('dialog[open] [role=status]')?.textContent);
    node.click();
  },selector);
  const sample=async name=>{
    const dir=process.env.QUILVORI_P122_SAMPLES;
    if(!dir)return;
    await fs.mkdir(dir,{recursive:true});
    await run(async()=>{await document.fonts.ready;});
    await delay(450);
    const {data}=await debug.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
  };
  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  async function appearance(width,scheme,lang){
    await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:960,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport',width);
    assert.deepEqual(await run((lang,scheme,reduced)=>{
      TAI18n.save({lang,motion:reduced?'full':'off'});TAI18n.apply();
      const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
      Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
      TAUI.applyTheme();TAUI.renderStage();
      return [document.body.dataset.pageScheme,TAI18n.prefs.lang,
        reduced?matchMedia('(prefers-reduced-motion: reduce)').matches:document.documentElement.dataset.motion==='off'];
    },lang,scheme,reduced),[scheme,lang,true]);
  }
  await waitForWorkbench(run,'index');debug.attach('1.3');
  server.listen(0,'127.0.0.1');await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
  const png=await run(async base=>{
    TAI18n.save({lang:'zh',bootAnimation:'off'});TAWorkspace.dismissBootSplash();
    await Promise.all([TAImageClient.ready,NIJANModel.ready]);
    window.q=selector=>document.querySelector(selector);
    window.unloadBlocked=()=>!dispatchEvent(new Event('beforeunload',{cancelable:true}));
    window.card=()=>TAStore.byId(TAUI.state.lib.characters,'0');
    window.goCard=()=>{TAUI.state.sel.character='0';TAUI.state.cardView='edit';TAUI.go('characters');};
    window.clearToasts=()=>{for(const toast of [...document.querySelectorAll('#toasts .toast')])toast.dismissToast?.(true);};
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=canvas.height=512;
    const sky=ctx.createLinearGradient(0,0,0,512);
    sky.addColorStop(0,'#282959');sky.addColorStop(1,'#cf9c99');
    ctx.fillStyle=sky;ctx.fillRect(0,0,512,512);
    ctx.fillStyle='#ffecbe';ctx.beginPath();ctx.arc(325,170,74,0,2*Math.PI);ctx.fill();
    for(let i=0;i<5;i++){
      ctx.fillStyle=['#956d87','#624b75','#3d4166','#2b3055','#182141'][i];
      ctx.beginPath();ctx.moveTo(0,512);
      for(let x=0;x<=512;x++)ctx.lineTo(x,295+i*41+Math.cos(x/68+i*3)*41+Math.sin(x/29)*10);
      ctx.lineTo(512,512);ctx.fill();
    }
    const dataUrl=canvas.toDataURL(),lib=TAStore.emptyLibrary();
    lib.characters=[0,'00'].map(id=>({...TACharacterEditor.create(),id,name:id===0?'沈舟':'余澜',description:'渡口守灯人',avatarAssetId:0}));
    lib.assets=[{id:'0',kind:'avatar',mime:'image/png',name:'烟岚.png',dataUrl}];
    lib.worldBooks=[{id:0,name:'月下渡口',description:'山风吹过灯塔。',entries:[]},{id:1,name:'山城',entries:[]}];
    lib.regexScripts=[{id:0,scriptName:'晚钟',findRegex:'/钟声/g',replaceString:'晚钟',placement:[2],disabled:false}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    NIJANModel.save({baseUrl:base+'/v1',protocol:'chat',model:'local-text',allowEmptyKey:true});
    await NIJANModel.flushCredentials();
    await TAImageClient.save({name:'远山',config:{providerId:'sdwebui',baseUrl:base,model:'Local XL'}});
    goCard(); clearToasts();
    return dataUrl.split(',')[1];
  },base);
  const reply=(req,result)=>{
    assert.ok(!req.aborted && !req.res.writableEnded);
    const payload=result?{choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}:{images:[png]};
    req.res.writeHead(200,{'Content-Type':'application/json'});req.res.end(JSON.stringify(payload));
  };
  const held=async selector=>{
    const count=requests.length;
    if(selector)await click(selector);
    try{await poll(()=>requests.length>count,'local provider '+selector);}
    catch(err){throw Error(err.message+' '+await run(()=>q('dialog[open] [role=status]')?.textContent));}
    const req=requests[count];
    assert.match(req.url,/^\/(sdapi\/v1\/(txt2img|img2img)|v1\/chat\/completions)$/);
    assert.ok(await run(()=>unloadBlocked() && !TABgTaskTray.running()),'foreground close guard');
    return req;
  };
  const hide=async (selector,req)=>{
    await click(selector);await visible('.qv-bg-task[data-status=running]');
    assert.ok(await run(()=>{
      if(!TABgTaskTray.running() || !unloadBlocked() || q('dialog[open]'))return false;
      TAUI.go('assets'); TAUI.state.sel.character='00'; TAUI.state.sel.book=1;
      return TAUI.state.route==='assets' && !q('dialog:modal');
    }));
    assert.ok(!req.aborted);
  };
  const restore=async (route,selector,toast=false)=>{
    await visible('.qv-bg-task[data-status=ready]');
    await wait(()=>q('#toasts [data-toast-id^="bg-task-"]')?.getBoundingClientRect().bottom<=
      q('#qv-bg-task-tray').getBoundingClientRect().top,'non-overlapping toast');
    assert.ok(await run(()=>!TABgTaskTray.running() && !unloadBlocked()));
    await click(toast?'#toasts [data-toast-id^="bg-task-"] .toast-action':'.qv-bg-open');
    await visible(selector);
    assert.ok(await run(route=>TAUI.state.route===route && !q('.qv-bg-task') &&
      (route==='characters'?TAUI.state.cardView==='edit' && TAStore.sameId(TAUI.state.sel.character,0):
        TAStore.sameId(TAUI.state.sel.book,'0')),route));
  };
  await appearance(1440,'dark','zh');
  const openStudio=()=>run(()=>TAImageStudioPanel.open({mode:'character',targetId:'0',opener:q('[data-act=image-studio]')}));
  const openBatch=()=>run(()=>TAImageExpressionPanel.open({collection:'characters',targetId:0,opener:q('[data-act=image-expressions]')}));
  const setPrompt=()=>run(()=>{q('[data-is=prompt]').value='Dusk over a quiet lake, layered mountains, warm moon';});
  const vision='[data-avatar-actions] [data-act=vision-card]';
  const canRun=()=>wait(()=>q('[data-x=run]')?.disabled===false,'prepared image or source');
  const loreSource=()=>run(()=>{
    const source=q('[data-x=source]');source.value='山城的渡口入夜后亮起灯，摆渡人靠钟声辨认归舟。';
    source.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await openStudio();await setPrompt();
  const drawing=await held('[data-is=generate]');
  await hide('[data-is=minimize]',drawing);
  await sample('01-background');
  reply(drawing);
  await restore('characters','dialog[open] [data-is=preview]',true);
  assert.equal(await run(async()=>(await TAImageGallery.list()).length),1);
  await click('[data-is=zoom]');await visible('.is-review[open]');
  assert.ok(await run(()=>q('[data-is=minimize]').disabled));
  await click('.is-review [data-is=back]');
  await click('[data-is=asset]');await visible('.is-review[open] [data-is=confirm]');
  await click('.is-review [data-is=confirm]');
  await wait(()=>!q('dialog.image-studio') && TAUI.state.lib.assets.length===2,'gallery adoption');

  await run(()=>{clearToasts();goCard();});
  await openBatch();await click('[data-ix=none]');
  await click('[data-expression=joy]');await click('[data-expression=anger]');
  const batch=await held('[data-ix=generate]');
  await hide('[data-ix=minimize]',batch);
  const n=requests.length;reply(batch);
  await poll(()=>requests.length===n+1,'second frame');
  assert.ok(await run(()=>q('.qv-bg-task small').textContent===q('[data-ix=summary]').textContent &&
    q('[data-ix=progress]').value===1));
  await run(()=>{card().description='新稿保留';TAUI.markDirty('characters',0);return TAUI.flush();});
  reply(requests[n]);
  await restore('characters','.expression-panel[open] [data-ix=adopt]');
  await click('[data-ix=adopt]');
  await wait(()=>q('[data-ix=status]')?.textContent.includes(TAUI.t('sync.staleWork')),'stale adoption refused');
  assert.ok(await run(()=>!q('.ix-review') && card().description==='新稿保留' && !TAUI.state.lib.stickerPacks.length &&
    document.querySelectorAll('.ix-tile[data-status=done]').length===2));
  await click('[data-ix=close]');

  await click(vision);await canRun();
  const portrait=await held('[data-x=run]');
  await hide('[data-x=minimize]',portrait);
  reply(portrait,{description:'披着夜色的斗篷。'});
  await restore('characters','.extract-dialog[open] [data-after]');
  await click('[data-x=apply]');
  await wait(()=>!q('.extract-dialog') && card().description.includes('斗篷') && card().description.includes('新稿保留'),'append reviewed description');

  await run(()=>{clearToasts();TAUI.state.sel.book='0';TAUI.go('lore');});
  await click('[data-act=lore-extractor]');await loreSource();await canRun();
  const book=await held('[data-x=run]');
  await hide('[data-x=minimize]',book);
  reply(book,{entries:[{comment:'夜航',keys:['渡口'],content:'渡口灯亮，山城钟鸣。'}]});
  await restore('lore','.extract-dialog[open] [data-entry]',true);
  await click('[data-x=apply]');
  await wait(()=>!q('.extract-dialog') && TAStore.byId(TAUI.state.lib.worldBooks,'0').entries[0]?.comment==='夜航','append reviewed entry');
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[1].entries.length),0);

  await run(()=>{clearToasts();goCard();});
  await openStudio();await setPrompt();
  const cancelled=await held('[data-is=generate]');
  await hide('[data-is=minimize]',cancelled);await click('.qv-bg-close');
  await poll(()=>cancelled.aborted,'cancel closed the HTTP response');
  assert.ok(await run(()=>!q('dialog.image-studio') && !q('.qv-bg-task') && !unloadBlocked()));
  console.log('Four foreground unload guards, background completion, route and selection restore, reviewed writes, stale rejection and HTTP abort passed.');
  // Inspect actual rendered controls. If a panel has no disabled button in its
  // initial state, briefly disable a real button for the style measurement.
  const layoutErrors=[];
  let minContrast=Infinity;
  async function inspect(selector,tag,{glass=true,minimize=false}={}){
    const result=await run(async(selector,glass,minimize)=>{
      await document.fonts.ready;
      const host=q(selector),issues=[];
      if(!host?.clientWidth)throw Error('Missing surface '+selector);
      const style=getComputedStyle(host);
      if(glass && (!style.backdropFilter.includes('blur(') || (style.backgroundImage.match(/gradient\(/g)||[]).length<4 ||
        !style.backgroundImage.includes('image/svg+xml')))issues.push('incomplete optical layers');
      if(host.matches('dialog') && !getComputedStyle(host,'::backdrop').backdropFilter.includes('blur('))issues.push('backdrop');
      if(host.matches('dialog.image-studio, #st-sync, .ws-settings')){
        for(const el of host.querySelectorAll(':scope > :is(header,footer,.ws-settings-head,.ws-settings-footer)')){
          if(!getComputedStyle(el).backdropFilter.includes('blur('))issues.push('header/footer');
        }
      }
      if(minimize){
        const button=host.querySelector('[data-is=minimize],[data-ix=minimize],[data-x=minimize]');
        if(!button?.clientWidth || button.disabled || button.innerText.trim()!==TAUI.t('收起到后台'))issues.push('minimize');
      }
      const measured=[document.documentElement,host,...host.querySelectorAll(
        'header,footer,.ws-settings-content,#settings-model-panel,.ws-settings-tabs,.is-scroll,.st-sync-scroll,button')];
      for(const el of measured.filter(node=>node.clientWidth)){
        const rect=el.getBoundingClientRect();
        if(el.scrollWidth>el.clientWidth+1 || rect.left< -1 || rect.right>innerWidth+1 ||
           el.matches('button') && el.scrollHeight>el.clientHeight+1)
          issues.push([el.id||el.className,el.textContent.trim().slice(0,18),el.scrollWidth,el.clientWidth,rect.left,rect.right]);
      }
      if(host.getAnimations({subtree:true}).some(a=>a.playState==='running'))issues.push('animation');
      const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      function luminance(color){
        ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
        const [r,g,b]=[...ctx.getImageData(0,0,1,1).data].map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
        return .2126*r+.7152*g+.0722*b;
      }
      function contrast(fg,bg){
        const a=luminance(fg),b=luminance(bg);
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      }
      if(glass && contrast(style.color,style.backgroundColor)<4.5)issues.push('surface contrast');
      const buttons=[...host.querySelectorAll('button')].filter(n=>n.clientWidth);
      const control=buttons.find(n=>n.disabled)||buttons[0];
      if(!control)throw Error('Missing control '+selector);
      const previous=control.disabled;
      control.disabled=true;
      const disabled=getComputedStyle(control),ratio=contrast(disabled.color,disabled.backgroundColor);
      if(disabled.opacity!=='1' || disabled.cursor!=='not-allowed' || disabled.borderStyle!=='dashed' || ratio<4.5)
        issues.push(['disabled',disabled.opacity,disabled.cursor,disabled.borderStyle,disabled.color,disabled.backgroundColor,ratio]);
      control.disabled=previous;
      return {ratio,issues};
    },selector,glass,minimize);
    if(result.issues.length)layoutErrors.push([tag,selector,result.issues]);
    minContrast=Math.min(minContrast,result.ratio);
  }

  const layouts=['zh','en','ja','ru','ko','th'];
  for(const lang of layouts)for(const width of [390,1440])for(const scheme of ['light','dark']){
    const tag=[lang,width,scheme].join('/');
    await appearance(width,scheme,lang);
    await run(()=>{clearToasts();goCard();TAUI.openSettings();});
    await visible('#settings-model-panel');
    await inspect('.modal.ws-settings',tag);
    if(lang==='zh' && width===1440)await sample('02-settings-'+scheme);
    await click('#set-close');await wait(()=>!q('#set-close'),'closed settings');
    await run(()=>{TAStSyncPanel.open({story:true});});
    await inspect('dialog#st-sync',tag);
    if(lang==='zh' && width===1440)await sample('03-sync-'+scheme);
    await click('[data-st-sync=close]');

    await run(()=>{TAIntegrityPanel.openTrash();});
    await inspect('.trash-dialog',tag);await click('[data-trash-close]');
    await run(()=>{NIJANOrganizePanel.open({kind:'character',cardId:'0'});});
    await inspect('.organize-modal',tag);await click('[data-organize-close]');
    await run(()=>{TASystemMessagePanel.open();});
    await inspect('dialog.qv-message-center',tag);await click('[data-messages-close]');
    await run(()=>{TACollectionControls.chooseCard(q('#stage'),TAUI.state.lib.characters,0,()=>{});});
    await inspect('dialog.qc-card-dialog',tag);await click('[data-dismiss]');
    await run(()=>{TAAuthoringPresetsPanel.open();});
    await inspect('dialog.authoring-presets',tag);await click('[data-preset-close]');
    await run(()=>TAWorkspace.showPeek({kind:'character',id:'0'},q('#stage'),true));
    await inspect('.workspace-peek',tag);await click('[data-peek-close]');
    await run(()=>q('[data-workspace=command]').click());
    await inspect('.ws-command',tag);await click('[data-workspace=close-command]');
    await openStudio();await click('[data-is=zoom]');
    await inspect('dialog.is-review',tag);await click('.is-review [data-is=back]');
    await setPrompt();await click('[data-is=generate]');
    await inspect('dialog.image-studio',tag,{minimize:true});
    if(lang==='zh' && width===1440)await sample('04-studio-'+scheme);
    await click('[data-is=close]');
    await openBatch();await click('[data-ix=generate]');
    await inspect('.expression-panel',tag,{minimize:true});
    if(tag==='ru/390/light')await sample('05-batch-mobile');
    await click('[data-ix=close]');
    await click(vision);await canRun();await click('[data-x=run]');
    await inspect('.extract-dialog',tag,{minimize:true});
    await click('[data-x=close]');
    await click('[data-act=lore-extractor]');await loreSource();await canRun();await click('[data-x=run]');
    await inspect('.extract-dialog',tag,{minimize:true});
    await click('[data-x=close]');
    await run(()=>{TAVisionCardPanel.openAppearance({card:card()});});
    await canRun();await click('[data-x=run]');
    await inspect('.vision-tool',tag,{minimize:true});
    await click('[data-x=close]');
    await run(()=>{TAUI.state.sel.regex='0';TAUI.go('regex');q('[data-regex-revise]').open=true;});
    await inspect('#rx-body',tag,{glass:false});
    await inspect('[data-regex-revise]',tag,{glass:false});
    await run(()=>{TAUI.go('resources');q('[data-resource-open]').click();});
    await inspect('dialog.resource-dialog',tag);await click('[data-resource-close]');
  }
  if(layoutErrors.length)console.error(JSON.stringify(layoutErrors.slice(0,12)));
  assert.equal(layoutErrors.length,0,'layout errors');
  console.log('24 layouts in six languages, 390/1440px, light/dark. Lowest disabled button contrast:',minContrast.toFixed(2));
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Loopback requests:',requests.length,'Reduced motion:',reduced,'External requests: 0. Console/CSP errors: 0.');
  server.close();debug.detach();app.exit(0);
}).catch(error=>{console.error(error,errors);server.close();app.exit(1);});
