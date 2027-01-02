/* Real sandboxed app, native IPC and downloads. Replace only OS pickers and
   Explorer with deterministic destinations inside the disposable profile. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {app,BrowserWindow,dialog,session,shell}=require('electron');
const {unzipSync}=require('fflate');
const {poll,waitForWorkbench}=require('../../test/desktop-readiness.cjs');
const root=path.resolve(__dirname,'../..'),sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'delivery-device'),external=[],errors=[],downloads=[],revealed=[];
app.setPath('userData',device);app.setPath('sessionData',device);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
setTimeout(()=>{console.error('Delivery timeout');app.exit(1);},180000).unref();
app.on('browser-window-created',(_event,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
});
app.whenReady().then(()=>{
  session.defaultSession.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url);
    if(outside)external.push(url);
    done({cancel:outside});
  });
});
require('../../electron/main');

app.whenReady().then(async()=>{
  const folder=await fs.mkdtemp(path.join(await fs.realpath(sandbox),'delivery-tavern-'));
  const profile=path.join(folder,'data','reader');
  for(const dir of ['themes','OpenAI Settings'])await fs.mkdir(path.join(profile,dir),{recursive:true});
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({extension_settings:{regex:[]}}));
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
  shell.showItemInFolder=file=>revealed.push(file);
  const win=BrowserWindow.getAllWindows()[0],debug=win.webContents.debugger;
  const execute=window=>(fn,...args)=>window.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const run=execute(win);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description,220);
  const visible=q=>wait(selector=>document.querySelector(selector)?.getClientRects().length,q,q);
  const click=selector=>run(q=>{
    const node=document.querySelector(q);
    if(!node?.getClientRects().length || node.matches(':disabled') || node.closest('[inert]'))
      throw Error('Unavailable '+q+' '+(document.querySelector('.cp-message:not([hidden])')?.textContent || ''));
    node.click();
  },selector);
  const act=async(key,parent='')=>{
    await click(parent+' [data-cp="'+key+'"]');
    await wait(()=>!document.querySelector('.cp-dialog[aria-busy=true]'),'dialog idle');
  };
  const sync='[data-cp-dialog=sync]';
  const wizard=async(key='sync',parent='')=>{await act(key,parent);await visible(sync+' [data-cp=deliver-json]');};
  const open=async page=>{
    await win.loadFile(path.join(root,page+'.html'));
    await waitForWorkbench(run,page);
    await run(()=>TAWorkspace.dismissBootSplash());
  };
  const sample=async name=>{
    const dir=process.env.QUILVORI_P112_SAMPLES;
    if(!dir)return;
    await run(async()=>{
      for(const toast of document.querySelectorAll('#toasts .toast'))toast.dismissToast?.(true);
      await document.fonts.ready;
    });
    await fs.mkdir(dir,{recursive:true});
    await delay(500);
    const {data}=await debug.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
  };
  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  async function appearance(width,scheme,lang){
    await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:960,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport',width);
    assert.equal(await run((lang,scheme)=>{
      TAI18n.save({lang});
      const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
      Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
      TAUI.applyTheme();TAUI.renderStage();
      document.getElementById('stage').scrollTop=0;
      return document.body.dataset.pageScheme;
    },lang,scheme),scheme);
  }
  async function fits(tag){
    const result=await run(async()=>{
      await document.fonts.ready;
      const nodes=[...document.querySelectorAll('html,#stage,.cp-native,.cp-hero,.cp-hero-actions,.cp-transfer,.cp-transfer button,'+
        '.cp-editor-top,.cp-toolbar-split,.cp-dialog,.cp-body,.cp-delivery,.cp-source,.cp-actions,.cp-step-head,'+
        '.cp-delivery button,#export-slip,.export-slip,.export-guide,[data-export-steps]')].filter(n=>n.clientWidth);
      return {overflow:nodes.filter(n=>{
        const r=n.getBoundingClientRect();
        return n.scrollWidth>n.clientWidth+1 || r.left < -1 || r.right>innerWidth+1;
      }).map(n=>[n.className||n.id,n.scrollWidth,n.clientWidth,n.getBoundingClientRect().left]),
        reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
        animations:nodes.filter(n=>n.matches('.export-slip,.qv-glass-panel')).map(n=>getComputedStyle(n).animationName)};
    });
    assert.deepEqual(result.overflow,[],tag+' '+JSON.stringify(result.overflow));
    if(reduced){assert.ok(result.reduced);for(const animation of result.animations)assert.equal(animation,'none');}
  }
  async function pair(key){
    assert.ok(await run(key=>{
      const load=document.querySelector('.cp-transfer [data-cp=import]'),send=load?.nextElementSibling;
      return load?.getClientRects().length && send?.dataset.cp===key && !send.disabled &&
        load.textContent===TAUI.t('导入 ST JSON') && send.textContent===TAUI.t('导出 / 同步到酒馆') &&
        Math.abs(load.getBoundingClientRect().top-send.getBoundingClientRect().top)<1;
    },key),key);
  }

  await waitForWorkbench(run,'index');
  debug.attach('1.3');
  await run(async()=>{
    TAI18n.save({lang:'zh',bootAnimation:'off',hideExportGuide:false});
    const lib=TAStore.emptyLibrary();
    const {preset}=TAChatPresets.importNativePreset({temperature:0.7,api_key:'DEVICE_KEY',
      prompts:[{identifier:'voice',name:'灯塔守夜人',role:'system',content:'让对话简短，留意潮声。'},
        {identifier:'hidden',name:'草稿',role:'system',content:'PRIVATE_SENTINEL'}],
      prompt_order:[{character_id:100001,order:[{identifier:'voice',enabled:true},{identifier:'hidden',enabled:true}]}]},
      {id:0,name:'雾港夜航'});
    preset.meta.noSendIdentifiers=['hidden'];
    const second=TAChatPresets.createDefaultChatPreset('雨后书店');second.id='00';
    lib.chatPresets=[preset,second];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林澈',description:'守着雾港的灯塔。',first_mes:'起雾了。',embeddedBookId:'0'}];
    lib.worldBooks=[{id:0,name:'雾港',entries:[{id:0,comment:'灯塔',keys:['灯塔'],content:'每晚点亮灯塔。'}]}];
    lib.regexScripts=[{id:0,scriptName:'潮汐',findRegex:'sea',replaceString:'潮汐',placement:[2]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  await open('prompts');
  await visible('[data-cp=shelf-deliver]');
  await appearance(1440,'dark','zh');
  await pair('shelf-deliver');await sample('01-shelf');
  await wizard('card-export','[data-cp-card="00"]');
  assert.equal(await run(()=>document.querySelector('.cp-dialog header .cp-badge').textContent),'雨后书店');
  await act('close');
  await wizard('shelf-deliver');
  assert.equal(await run(()=>document.querySelector('.cp-dialog header .cp-badge').textContent),'雾港夜航');
  await act('close');
  await click('[data-cp-open="0"]');
  await pair('sync');await sample('02-editor');
  await wizard();await sample('03-delivery');
  await act('install-companion');
  async function installerIdle(){
    await wait(()=>document.querySelector('#st-sync')?.getAttribute('aria-busy')==='false','installer preview');
    const [kind,message]=await run(()=>{
      const el=document.querySelector('[data-st-sync=status]');return [el.dataset.kind,el.textContent];
    });
    assert.notEqual(kind,'error',message);return kind;
  }
  await installerIdle();
  assert.deepEqual(await run(()=>[document.querySelectorAll('dialog[open]:not([hidden])').length,
    document.querySelector('[data-st-sync=story]').checked,document.activeElement.closest('dialog')?.id]),[1,true,'st-sync']);
  await sample('04-install');
  await click('[data-st-sync=browse]');await installerIdle();
  assert.ok(await run(()=>document.querySelector('#st-sync [data-group=story] input')?.checked));
  await click('[data-st-sync=apply]');assert.equal(await installerIdle(),'success');
  const manifest=JSON.parse(await fs.readFile(path.join(profile,'extensions/quilvori-story/manifest.json'),'utf8'));
  assert.equal(manifest.display_name,'Quilvori Companion');
  await click('[data-st-sync=close]');
  await wait(()=>document.activeElement.dataset.cp==='install-companion','install focus returns to wizard');
  await act('install-companion');await installerIdle();
  for(const type of ['keyDown','keyUp'])
    await debug.sendCommand('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(()=>!document.querySelector('#st-sync') && document.activeElement.dataset.cp==='install-companion',
    'Escape returns to wizard');
  await act('browse');await act('plan-create');
  assert.ok(await run(()=>!document.querySelector('[data-cp-field=include-private]').checked));
  await act('write');await visible('[data-cp=rollback]');
  const target=path.join(profile,'OpenAI Settings','雾港夜航.json');
  const saved=await fs.readFile(target,'utf8');
  assert.match(saved,/让对话简短/);assert.doesNotMatch(saved,/PRIVATE_SENTINEL|DEVICE_KEY/);
  await act('rollback');await act('confirm-rollback');
  await assert.rejects(fs.stat(target),{code:'ENOENT'});
  console.log('Verified paired controls, exact shelf target, Companion install and focus, private-safe push and rollback.');

  let cancelNext=false;
  session.defaultSession.on('will-download',(_event,item,source)=>{
    assert.equal(source,win.webContents);
    assert.match(item.getURL(),/^blob:/);
    const name=item.getFilename(),file=path.join(sandbox,'os-choice-'+downloads.length+path.extname(name));
    const download={name,file};
    downloads.push(download);
    item.setSavePath(file);
    item.once('done',(_event,state)=>{download.state=state;});
    if(cancelNext){cancelNext=false;item.cancel();}
  });
  const receipt='#export-slip .export-slip';
  const dismiss=()=>click(receipt+' [data-close]');
  async function download(selector,kind,quiet=false){
    const before=downloads.length,opened=revealed.length;
    await click(selector);
    await poll(()=>downloads[before]?.state,kind+' download');
    const {file,name,state}=downloads[before];
    assert.equal(state,'completed');assert.equal(downloads.length,before+1);
    await visible(receipt+' [data-export-reveal]');
    const slip=await run(q=>{
      const el=document.querySelector(q);
      return {name:el.querySelector('b').textContent,summary:el.querySelector('span').textContent,
        guide:el.querySelector('ol')?.dataset.exportSteps,html:el.outerHTML,
        controls:!!el.querySelector('[data-export-quiet]'),dialog:!!document.querySelector('dialog[open]')};
    },receipt);
    assert.equal(slip.name,name);assert.ok(slip.summary.trim());assert.equal(slip.dialog,false);
    assert.ok(!slip.html.includes(sandbox) && !slip.html.includes(path.basename(file)));
    assert.equal(slip.guide,quiet?undefined:kind);assert.equal(slip.controls,!quiet);
    await click('[data-export-reveal]');
    await poll(()=>revealed.length>opened,'reveal '+kind);
    assert.deepEqual(revealed.slice(opened),[file]);
    await fits(kind);
    return fs.readFile(file);
  }
  await wizard();
  const zip=unzipSync(await download('.cp-direct [data-cp=download-companion]','companion'));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(zip['quilvori-story/manifest.json'])),manifest);
  await dismiss();
  await wizard();await act('export-pack');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=include-private]').checked),false);
  cancelNext=true;
  await act('pack-download');
  assert.equal(downloads.at(-1).state,'cancelled');
  assert.ok(await run(()=>!document.querySelector('#export-slip .export-slip') &&
    document.querySelector('.cp-message:not([hidden])')?.textContent.includes('已取消下载酒馆资源包。')));
  const pack=JSON.parse(await download('[data-cp=pack-download]','pack'));
  assert.equal(pack.format,'quilvori.st-pack.v2');
  assert.equal(pack.chatPresets[0].data.prompts[0].identifier,'voice');
  assert.doesNotMatch(JSON.stringify(pack),/PRIVATE_SENTINEL|DEVICE_KEY/);
  await dismiss();
  await wizard();await act('deliver-json');await visible('[data-cp-dialog=export]');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=include-private]').checked),false);
  const json=JSON.parse(await download('[data-cp=export-confirm]','preset'));
  assert.deepEqual(json.prompts.map(p=>p.identifier),['voice']);
  assert.doesNotMatch(JSON.stringify(json),/PRIVATE_SENTINEL|DEVICE_KEY/);
  await sample('05-receipt');
  await click('[data-export-quiet]');
  assert.equal(await run(()=>JSON.parse(localStorage.getItem('nijan-ui')).hideExportGuide),true);
  await visible('[data-export-show-guide]');await sample('06-compact');await dismiss();
  await wizard();await act('deliver-json');
  await click('[data-cp-field=include-private]');
  const before=downloads.length;
  await act('export-confirm');
  assert.equal(downloads.length,before);
  assert.ok(await run(()=>document.querySelector('.cp-message:not([hidden])')?.textContent.includes('请先确认')));
  await click('[data-cp-field=ack-private]');
  const privateCopy=await download('[data-cp=export-confirm]','preset',true);
  assert.match(privateCopy.toString(),/PRIVATE_SENTINEL/);assert.doesNotMatch(privateCopy.toString(),/DEVICE_KEY/);
  await click('[data-export-show-guide]');await visible('[data-export-steps=preset]');
  assert.equal(await run(()=>TAI18n.load().hideExportGuide),true);
  await click('[data-export-restore-guide]');
  assert.equal(await run(()=>TAI18n.load().hideExportGuide),false);
  await dismiss();
  console.log('Verified ZIP, pack, standard JSON, private consent and persistent compact/expanded receipts.');

  const titles=new Set();
  for(const lang of ['zh','en','ja','ru','ko','th'])for(const scheme of ['light','dark'])for(const width of [390,1440]){
    const tag=[lang,scheme,width].join('/');
    await appearance(width,scheme,lang);
    await pair('sync');await fits('editor '+tag);
    await wizard();
    const details=await run(()=>{
      const dialog=document.querySelector('[data-cp-dialog=sync]');
      const keys=['browse','connect','install-companion','download-companion','export-pack','deliver-json','base','compare'];
      return {title:dialog.querySelector('h2').textContent,steps:[...dialog.querySelectorAll('[data-export-steps]')].map(n=>[n.dataset.exportSteps,n.children.length]),
        ready:keys.every(key=>dialog.querySelector('[data-cp="'+key+'"]')?.getClientRects().length),
        cards:dialog.querySelectorAll('.cp-delivery > section').length};
    });
    titles.add(details.title);assert.ok(details.ready,tag);assert.equal(details.cards,3);
    assert.deepEqual(details.steps,[['pack',3],['preset',3]]);
    await fits('wizard '+tag);
    if(tag==='en/light/390'){
      // Clear the remembered test directory before sharing a sample.
      await run(()=>{
        const input=document.querySelector('[data-cp-field=path]');
        input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await sample('07-mobile');
    }
    await act('close');await act('back-shelf');
    await pair('shelf-deliver');await fits('shelf '+tag);
    await run(()=>TAUI.showExport('Harbor.json',TAUI.t('已请求下载标准 ST 预设 JSON。'),undefined,{kind:'preset'}));
    await fits('receipt '+tag);
    await dismiss();await click('[data-cp-open="0"]');
  }
  assert.equal(titles.size,6);
  console.log('Six languages, 24 light/dark layouts at 390/1440 px. Reduced motion:',reduced);

  await appearance(1440,'light','zh');
  await open('characters');
  const png=await download('[data-act=png]','character');
  assert.equal(png.toString('ascii',1,4),'PNG');await dismiss();
  const card=JSON.parse(await download('[data-act=json]','character'));
  assert.equal(card.data.name,'林澈');await dismiss();
  await open('lore');
  const book=JSON.parse(await download('#export-book','world'));
  assert.ok(JSON.stringify(book).includes('每晚点亮灯塔'));await dismiss();
  await open('regex');
  const rule=JSON.parse(await download('#export-current-rx','regex'));
  assert.equal(rule.scriptName,'潮汐');await dismiss();
  const rules=JSON.parse(await download('#export-rx','regex'));
  assert.deepEqual(rules,[rule]);
  const moved=downloads.at(-1).file;
  await fs.rename(moved,moved+'.moved');
  await wait(()=>!document.querySelector('[data-export-reveal]').disabled,'reveal enabled again');
  await click('[data-export-reveal]');
  await wait(()=>document.querySelector('[data-export-reveal]').disabled &&
    document.querySelector('#toasts').textContent.includes(TAUI.t('无法定位文件，文件可能已移动或链接已过期。')),
    'moved file warning');
  await dismiss();

  // Exercise the exposed API directly without the receipt UI. Only the UUID
  // and a fixed response cross contextBridge, even if the OS renames a file.
  const grant=await run(async()=>{
    const link=document.createElement('a');
    link.download='proof.json';link.href=URL.createObjectURL(new Blob(['{}'],{type:'application/json'}));
    const ready=new Promise(resolve=>nijanDesktop.onExportReveal(link.href,resolve));
    const state=nijanDesktop.waitForBundleDownload(link.href);
    document.body.append(link);link.click();link.remove();
    const token=await ready;
    URL.revokeObjectURL(link.href);
    return {token,result:await nijanDesktop.revealExport(token),state:await state};
  });
  assert.match(grant.token,/^[\da-f-]{36}$/);
  assert.deepEqual(grant,{token:grant.token,result:{ok:true},state:'completed'});
  assert.equal(revealed.at(-1),downloads.at(-1).file);
  await open('prompts');
  assert.deepEqual(await run(token=>nijanDesktop.revealExport(token),grant.token),{ok:false,code:'export-reveal-unavailable'});
  assert.equal(downloads.filter(d=>d.state==='completed').length,revealed.length);

  const web=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
  const browser=execute(web);
  await web.loadFile(path.join(root,'prompts.html'));
  await waitForWorkbench(browser,'prompts');
  await browser(()=>document.querySelector('[data-cp=shelf-deliver]').click());
  await poll(()=>browser(()=>document.querySelector('[data-cp=deliver-json]')?.getClientRects().length),'web delivery');
  assert.ok(await browser(()=>!window.nijanDesktop && !document.querySelector('[data-cp=install-companion],[data-cp=browse]') &&
    document.querySelector('.cp-direct').textContent.includes(TAUI.t('直推本机目录需要桌面版。在浏览器中，请选下方的整合包或标准 JSON。')) &&
    !!document.querySelector('[data-cp=download-companion]') && !!document.querySelector('[data-cp=export-pack]')));
  web.destroy();
  debug.detach();
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Cancelled one save, successful downloads revealed exact destinations:',revealed.length,'Web fallback passed. External requests: 0. Console/CSP errors: 0.');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
