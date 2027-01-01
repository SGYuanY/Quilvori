/* Real sandboxed preload, IPC and on-disk transactions. Only the OS folder
   picker is answered by a fixture. Everything lives inside the UI sandbox. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {app,BrowserWindow,dialog,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
require('../js/png');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
if (!sandbox || path.dirname(sandbox)!==os.tmpdir() || !path.basename(sandbox).startsWith('quilvori-ui-')) throw Error('Isolated test profile required');
const device=path.join(sandbox,'sync-device'), external=[], csp=[];
app.setPath('userData',device); app.setPath('sessionData',device);
app.on('browser-window-created',(_event,win)=>{
  win.hide();
  win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message',({message})=>{if(/content security policy|violates.*directive/i.test(message)) csp.push(message);});
});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((request,done)=>{
  const network=/^(https?|wss?|ftp):/i.test(request.url);
  if (network) external.push(request.url);
  done({cancel:network});
}));
require('../electron/main');

app.whenReady().then(async()=>{
  const folder=await fs.mkdtemp(path.join(await fs.realpath(sandbox),'sample-tavern-'));
  const profile=path.join(folder,'data','reader');
  const filename=file=>path.join(profile,file);
  const write=(file,data)=>fs.writeFile(filename(file),data);
  const read=file=>fs.readFile(filename(file),'utf8');
  const json=async file=>JSON.parse((await read(file)).replace(/^\uFEFF/,''));
  const absent=file=>assert.rejects(fs.stat(filename(file)),{code:'ENOENT'});
  const settings={extension_settings:{regex:[{id:'0',scriptName:'Signal',findRegex:'old',vendor:42}],other:{keep:true}}};
  const original={temperature:0.21,custom:{keep:0},prompts:[
    {identifier:'sec_pov',name:'POV',enabled:true,content:'Preserve my text'},
    {identifier:'chatHistory',marker:true,custom:true}],
    prompt_order:[{character_id:100001,order:[{identifier:'sec_pov',enabled:true},{identifier:'chatHistory',enabled:true}]}]};
  for (const user of ['reader','writer']) {
    const dir=path.join(folder,'data',user);
    await fs.mkdir(path.join(dir,'themes'),{recursive:true});
    await fs.writeFile(path.join(dir,'settings.json'),'\uFEFF'+JSON.stringify(settings));
  }
  for (const dir of ['characters','QuickReplies','OpenAI Settings']) await fs.mkdir(filename(dir));
  const preset='OpenAI Settings/Original.json',independent='OpenAI Settings/Beacon.json',card='characters/Mara.png';
  await write(preset,JSON.stringify(original));
  const otherCard=path.join(folder,'data','writer',card);
  await fs.mkdir(path.dirname(otherCard));
  await fs.writeFile(otherCard,'unreadable prior card');
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});

  const win=BrowserWindow.getAllWindows()[0], api=win.webContents.debugger;
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description);
  const click=selector=>run(q=>{
    const el=document.querySelector(q);
    if (!el || el.disabled || !el.getClientRects().length) throw Error('Unavailable control '+q);
    el.click();
  },selector);
  const open=async page=>{
    await win.loadFile(path.join(__dirname,'..',page+'.html'));
    await waitForWorkbench(run,page);
  };
  const control=key=>'#st-sync [data-st-sync="'+key+'"]';
  const idle=async(kind)=>{
    await wait(()=>document.querySelector('#st-sync')?.getAttribute('aria-busy')==='false','sync preview');
    const status=await run(()=>{const el=document.querySelector('[data-st-sync=status]');return [el.dataset.kind,el.textContent];});
    if (kind) assert.equal(status[0],kind,status[1]);
    else assert.notEqual(status[0],'error',status[1]);
    return status[1];
  };
  const action=async(key,kind)=>{await click(control(key));return idle(kind);};
  const choose=async(key,value)=>{
    await run((q,v)=>{
      const el=document.querySelector(q);
      el.value=v;
      if (el.value!==v) throw Error('Missing option '+v);
      el.dispatchEvent(new Event('change',{bubbles:true}));
    },control(key),value);
    await idle();
  };
  async function close() {
    await click(control('close'));
    await wait(()=>!document.querySelector('#st-sync'),'closed dialog');
  }
  async function fits(width,sample=false) {
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
    const overflow=await run(()=>['html','#stage','#st-sync','.st-sync-scroll','.st-sync-options','#st-sync fieldset',
      '#st-sync [data-state]','#st-sync footer','.st-sync-last'].flatMap(q=>[...document.querySelectorAll(q)]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth).map(el=>[q,el.clientWidth,el.scrollWidth])));
    assert.deepEqual(overflow,[],width+'px sync layout');
    if (sample && process.env.QUILVORI_SYNC_SAMPLE_DIR) {
      // The hidden window needs a painted compositor frame after emulating a new viewport.
      await run(async showSettings=>{
        await document.fonts.ready;
        if (showSettings) document.querySelector('#st-sync [data-setting-kind=customLabel]')
          .scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      },sample==='settings');
      const image=await win.webContents.capturePage();
      assert.ok(!image.isEmpty(),'painted sync preview at '+width);
      const base=sample==='settings'?'sample-settings-':'sample-st-sync-';
      await fs.writeFile(path.join(process.env.QUILVORI_SYNC_SAMPLE_DIR,base+width+'.png'),image.toPNG());
    }
  }
  await waitForWorkbench(run,'index');
  api.attach('1.3');
  const reply=await run(async()=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary(), source={characterId:'0'};
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',description:'A quiet guide.',embeddedBookId:'0'}];
    lib.worldBooks=[{id:0,name:'Harbor',entries:[{id:0,comment:'Pier',keys:['quay'],content:'Follow the lantern.',stUid:0}]}];
    lib.promptPresets=[{id:0,name:'Beacon',workSource:source,blocks:[
      {id:0,name:'灯塔',role:'system',kind:'system',enabled:true,content:'Use short sentences.'}]}];
    lib.regexScripts=[{id:0,scriptName:'Signal',findRegex:'signal',replaceString:'bell',placement:[2],workSource:source},
      {id:'second',scriptName:'Dock',findRegex:'dock',replaceString:'pier',placement:[2]}];
    lib.quickReplySets=[{id:0,name:'Crew',workSource:source,replies:[{id:0,label:'Signal',message:'Ring the bell.'}]},
      {id:'other',name:'Wind',replies:[{id:0,label:'Continue',message:'Cast off.'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    return JSON.stringify(TAFormats.qrToExport(lib.quickReplySets[0]),null,2);
  });
  await write('QuickReplies/Crew.json',reply);
  const chara=await run(()=>TAFormats.characterToCard({...TAUI.state.lib.characters[0],description:'Old description'}));
  chara.chat='chapter-3';
  chara.fav=chara.data.extensions.fav=true;
  chara.data.extensions.privatePlugin={rating:0};
  const ccv3=structuredClone(chara);
  ccv3.spec='chara_card_v3';ccv3.spec_version='3.0';
  ccv3.data.group_only_greetings=['Welcome aboard'];
  ccv3.data.extensions.privatePlugin.active=false;
  chara.data.v2Only='edition two';
  const prior=Buffer.from(TAPng.writeCardVariants(pixel,{chara,ccv3}));
  await write(card,prior);
  // Send an untrusted sprite directly over the preload bridge to exercise
  // main-process validation independently of the editor's materializer.
  const sprite='characters/Mara/joy.png';
  await fs.mkdir(filename('characters/Mara'));await write(sprite,pixel);
  const bad=await run(async(path,card,sprite,bytes)=>nijanDesktop.stSyncPlan({path,user:'reader'},{files:[
    {path:card,bytes:Uint8Array.from(bytes)},{path:sprite,bytes:Uint8Array.from(bytes.slice(0,8))},
  ]}),folder,card,sprite,[...prior]);
  assert.equal(bad.code,'invalid-file');assert.equal(bad.file,sprite);
  assert.deepEqual(await fs.readFile(filename(sprite)),pixel);
  await open('characters');
  await click('[data-act=view-edit]');
  await click('#st-bundle > summary');
  assert.ok(await run(()=>['bundle-regex','bundle-preset','qr'].every(key=>document.querySelector('#st-bundle [data-'+key+']')?.checked)));
  await run(()=>TAThemeSTPanel.mount(document.createElement('div')));
  assert.deepEqual(await run(()=>{
    // Reopen in the same event loop turn, before the queued native close event.
    const launch=()=>TAStSyncPanel.open({story:true}), current=()=>document.getElementById('st-sync');
    launch();
    const first=current();
    launch();
    const single=current()===first && document.querySelectorAll('#st-sync').length===1;
    first.close();
    launch();
    const next=current(), replaced=next!==first && next?.open && !first.isConnected;
    next.querySelector('[data-st-sync=close]').click();
    return [single,replaced,!current()];
  }),[true,true,true]);
  await click('#st-bundle [data-install]'); await idle();
  await action('browse');
  assert.equal(await run(()=>document.querySelector('[data-st-sync=user]').options.length),3);
  await choose('user','writer');
  const unsafe='#st-sync [data-state=update]:has([data-kind=error])';
  assert.ok(await run(q=>{
    const line=document.querySelector(q);
    return line?.textContent.includes('Mara.png') && line.textContent.includes('覆盖整张角色卡') && !line.querySelector('input').checked;
  },unsafe));
  await action('apply','success');
  assert.equal(await fs.readFile(otherCard,'utf8'),'unreadable prior card');
  await click(unsafe+' input');await action('apply','success');
  assert.equal(TAPng.cardVariants(await fs.readFile(otherCard)).chara.data.description,'A quiet guide.');
  await action('rollback','success');
  assert.equal(await fs.readFile(otherCard,'utf8'),'unreadable prior card');
  // A second main-process instance with the same private store leaves a
  // busy staging alias. Only the authenticated recovery action may remove it.
  const failing=require('../electron/st-sync').createSync(app.getPath('userData'));
  const target={path:folder,user:'writer'}, draft={files:[{path:'worlds/Interrupted.json',bytes:Buffer.from('{"entries":{}}')}]};
  const busyIO={...fs,async unlink(file) {
    if (file.endsWith('.new')) throw Object.assign(Error('locked'),{code:'EBUSY'});
    return fs.unlink(file);
  }};
  const interrupted=await failing.apply(target,draft,await failing.plan(target,draft),busyIO);
  assert.equal(interrupted.code,'recovery-needed');
  await action('refresh','error');
  assert.ok(await run(()=>document.querySelector('[data-st-sync=location][data-no-translate]').textContent.includes('in-progress.json') &&
    document.querySelector('[data-st-sync=apply]').disabled && !document.querySelector('[data-st-sync=rollback]').getClientRects().length));
  // A changed marker must be reported without consuming the authenticated recovery.
  const marker=path.join(folder,'data','writer','.quilvori-st-sync','in-progress.json');
  const originalMarker=await fs.readFile(marker);
  await fs.appendFile(marker,' ');
  await action('recover','error');
  const recoveryReceipt=event=>run(key=>{
    const row=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).find(item=>item.event===key);
    return [row?.severity,!!row?.detail.includes('writer'),!!row?.detail.includes('in-progress.json'),
      !!row?.detail.includes('撤销中断的操作'),!!document.querySelector('#st-sync .toast[data-message-id="'+row?.id+'"]')];
  },event);
  assert.deepEqual(await recoveryReceipt('酒馆同步恢复失败'),['error',true,true,true,true]);
  assert.equal((await fs.readFile(marker)).length,originalMarker.length+1);
  await fs.writeFile(marker,originalMarker);
  await action('refresh','error');
  await action('recover','success');
  assert.deepEqual(await recoveryReceipt('酒馆同步恢复成功'),['success',true,true,true,true]);
  await assert.rejects(fs.stat(path.join(folder,'data','writer','worlds','Interrupted.json')),{code:'ENOENT'});
  assert.ok(await run(()=>document.querySelector('[data-st-sync=recovery]').hidden));
  await close();
  // Verify theme profile sharing in both directions, including a same-page remount.
  const themeProfile=async()=>{
    await run(()=>{
      const host=document.createElement('div');
      TAThemeSTPanel.mount(host);
      window.testTheme=host;
      host.querySelector('[data-theme-st=connect]').click();
    });
    await wait(()=>testTheme.querySelector('[data-theme-st=status]').textContent &&
      testTheme.querySelector('[aria-busy]').getAttribute('aria-busy')==='false','theme connection');
    return run(()=>testTheme.querySelector('[data-theme-st=user]').value);
  };
  assert.equal(await themeProfile(),'writer');
  await click('#st-bundle [data-install]'); await idle();
  assert.equal(await run(()=>document.querySelector('[data-st-sync=user]').value),'writer');
  await choose('user','reader');
  assert.equal(await themeProfile(),'reader');
  assert.deepEqual(await run(()=>JSON.parse(localStorage.getItem('quilvori.st-theme-profile.v1'))),{path:folder,user:'reader'});
  assert.ok(await run(()=>['create','update','unchanged'].every(state=>{
    const line=document.querySelector('#st-sync [data-state="'+state+'"]'),box=line?.querySelector('input');
    return box && box.checked===(state!=='unchanged') && box.disabled===(state==='unchanged') && line.querySelector('[data-no-translate]');
  })));
  await fits(430,true);await fits(1280,true);
  await run(()=>[...document.querySelectorAll('#st-sync [data-state=update]')].find(el=>el.textContent.includes('Signal')).querySelector('input').click());
  await action('story');
  assert.ok(await run(()=>[...document.querySelectorAll('#st-sync [data-state=update]')].some(el=>
    el.textContent.includes('Signal') && !el.querySelector('input').checked)),'an extra install does not reset skipped scripts');
  await action('story');
  const changed='\uFEFF'+JSON.stringify({...settings,manual:true});
  await write('settings.json',changed);
  await action('apply','error');assert.deepEqual(await fs.readFile(filename(card)),prior);await absent(independent);
  assert.ok(await run(()=>document.querySelector('[data-st-sync=apply]').disabled));
  await action('refresh');await action('apply','success');
  assert.deepEqual([...(await fs.readFile(filename(card))).subarray(0,8)],[137,80,78,71,13,10,26,10]);
  const editions=TAPng.cardVariants(await fs.readFile(filename(card)));
  for (const [key,original] of Object.entries({chara,ccv3})) {
    const result=editions[key];
    assert.equal(result.spec,original.spec);
    assert.equal(result.data.description,'A quiet guide.');
    assert.equal(result.chat,'chapter-3');assert.equal(result.fav,true);assert.equal(result.data.extensions.fav,true);
    assert.deepEqual(result.data.extensions.privatePlugin,original.data.extensions.privatePlugin);
  }
  assert.equal(editions.chara.data.v2Only,'edition two');
  assert.deepEqual(editions.ccv3.data.group_only_greetings,ccv3.data.group_only_greetings);
  assert.equal(await read('settings.json'),changed,'unchecked update preserved');
  assert.ok((await json('worlds/Harbor.json')).entries['0']);
  assert.equal((await json(independent)).prompts.filter(row=>row.marker).length,9);
  assert.ok(await run(()=>!document.querySelector('#st-sync [data-state=create]') && document.querySelector('[data-st-sync=apply]').disabled));
  await close();

  await open('prompts');
  await run(()=>TAUI.openAddress('prompts.html?tab=legacy'));
  await run(async()=>{
    const text=document.querySelector('#blocks textarea');
    text.value='Edited prompt';text.dispatchEvent(new Event('input',{bubbles:true}));
    await TAUI.flush();
  });
  await write(independent,JSON.stringify({...await json(independent),temperature:0.53}));
  await click('#st-sync-preset');await idle();
  assert.equal(await run(()=>document.querySelector('[data-st-sync=mode]').value),'standalone');
  await action('apply','success');
  const saved=await json(independent);
  assert.equal(saved.temperature,0.53);
  assert.equal(saved.prompts.find(row=>row.identifier==='0').content,'Edited prompt');
  await close();

  for (const [page,extra] of [['regex','second'],['quick','other']]) {
    await open(page);await click('#st-sync-'+page);await idle();
    assert.ok(await run(()=>document.querySelector('[data-st-sync=choices] input[value="0"]').checked));
    await click(control('choices')+' input[value="'+extra+'"]');await idle();
    await fits(430);await fits(1280);
    await action('apply','success');await close();
  }
  const merged=(await json('settings.json')).extension_settings;
  assert.deepEqual(merged.regex.map(row=>[row.scriptName,row.findRegex]),[['Signal','signal'],['Dock','dock']]);
  assert.equal(merged.regex[0].vendor,42);assert.deepEqual(merged.other,{keep:true});
  assert.equal((await json('QuickReplies/Wind.json')).qrList[0].message,'Cast off.');

  await run(()=>TAI18n.save({lang:'en'}));
  await open('sections');
  for (const key of ['style','bond','format']) await click('[data-sec='+key+']');
  const snapshot=await run(async()=>{
    await TAUI.flush();
    const lib=structuredClone(TAUI.state.lib);
    TAStore.byId(lib.promptPresets,'preset_sections').blocks.find(row=>row.id==='sec_style').content='My revised style';
    await TAUI.commitLibrary(lib);TAUI.renderStage();
    return JSON.stringify(TAUI.state.lib);
  });
  await click('.section-transfer > summary');await click('#st-sync-sections');await idle();
  assert.equal(await run(()=>document.querySelector('[data-st-sync=mode]').value),'inject');
  assert.ok(await run(()=>document.querySelector('[data-st-sync=apply]').disabled),'multiple presets require an explicit target');
  await choose('preset','Original.json');
  await fits(430);await fits(1280);await action('apply','success');
  const injected=await json(preset);
  assert.equal(injected.temperature,original.temperature);assert.deepEqual(injected.custom,original.custom);
  assert.deepEqual(injected.prompts.find(row=>row.identifier==='chatHistory'),original.prompts[1]);
  assert.equal(injected.prompts.find(row=>row.identifier==='sec_style').content,'My revised style');
  assert.equal(injected.prompts.find(row=>row.identifier==='sec_pov').content,'Preserve my text');
  assert.equal(injected.prompts.find(row=>row.identifier==='sec_pov').enabled,true);
  assert.deepEqual(injected.prompt_order[0].order.map(row=>[row.identifier,row.enabled]),[['sec_pov',true],['sec_style',true],['chatHistory',true]]);
  assert.ok((await json('settings.json')).extension_settings.regex.some(row=>row.id==='sec_format_rx'));
  assert.ok((await json('QuickReplies/Output format.json')).qrList.length);
  assert.ok(Object.keys((await json('worlds/Quilvori sections.json')).entries).length);
  assert.equal(await run(()=>JSON.stringify(TAUI.state.lib)),snapshot);
  await close();

  // Once this section has actually been generated here, turning it off
  // disables its native slot but still preserves the installed prose.
  await click('[data-sec=pov]');await click('[data-sec=pov]');
  await run(()=>TAUI.flush());
  await click('.section-transfer > summary');
  await click('#st-sync-sections');await idle();await choose('preset','Original.json');
  await action('apply','success');
  const disabled=await json(preset);
  assert.equal(disabled.prompts.find(row=>row.identifier==='sec_pov').content,'Preserve my text');
  assert.equal(disabled.prompts.find(row=>row.identifier==='sec_pov').enabled,false);
  assert.deepEqual(disabled.prompt_order[0].order.map(row=>[row.identifier,row.enabled]),[['sec_pov',false],['sec_style',true],['chatHistory',true]]);
  await close();

  await open('lore');
  await run(()=>{ TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'})); });
  await click('[data-story-install-inline]');await idle();
  const group='#st-sync [data-group=story]';
  assert.deepEqual(await run(q=>[document.querySelectorAll(q+' input').length,
    document.querySelector(q)?.textContent.includes('pack.js'),document.querySelector(q+' input')?.checked],group),[1,true,true]);
  await click(group+' input');assert.ok(await run(()=>document.querySelector('[data-st-sync=apply]').disabled));
  await click(group+' input');await fits(430);await fits(1280);
  await action('apply','success');
  assert.ok(await run(q=>document.querySelector(q+' input').disabled,group));
  const extension='extensions/quilvori-story/';
  for (const source of require('../electron/story-files')) {
    const bytes=(await fs.readFile(path.join(__dirname,'..',source),'utf8')).replaceAll('\r\n','\n');
    assert.equal(await read(extension+path.basename(source)),bytes);
  }
  await close();
  await open('quick');await click('#st-sync-quick');await idle();
  await fits(430);await fits(1280);
  const manifest=extension+'manifest.json',bytes=await read(manifest);
  await write(manifest,'manual edit');
  assert.ok((await action('rollback','error')).includes(manifest),'conflict points to changed file');
  assert.equal(await read(manifest),'manual edit');
  await write(manifest,bytes);
  await action('rollback','success');
  for (const source of require('../electron/story-files')) await absent(extension+path.basename(source));
  assert.ok(await run(()=>!document.querySelector('[data-st-sync=rollback]').getClientRects().length));
  await close();
  // Reuse the real picker grant, IPC and backup path for expressions and
  // character bindings. An unchanged reply file is still a valid target.
  const beforeOptions=await fs.readFile(filename('settings.json'));
  await run(async dataUrl=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.stickerPacks=[{id:0,name:'Lanterns',mode:'sprites',fallbackExpression:'quay',filterAvailable:false,
      stickers:[{name:'quay-2.png',dataUrl},{name:'joy.png',dataUrl}]}];
    TAStore.byId(lib.characters,'0').stickerPackId='0';
    await TAUI.commitLibrary(lib);
    TAI18n.save({lang:'zh'});
  },'data:image/png;base64,'+pixel.toString('base64'));
  await open('characters');await click('[data-act=view-edit]');await click('#st-bundle > summary');
  for (const option of ['sync-expressions','bind-quick-replies']) await click('#st-bundle [data-'+option+']');
  await click('#st-bundle [data-install]');await idle();
  const settingsRows=()=>run(()=>[...document.querySelectorAll('#st-sync [data-setting-kind]')].map(row=>({
    kind:row.dataset.settingKind,state:row.dataset.state,text:row.textContent,checked:row.querySelector('input').checked,
  })));
  const rows=await settingsRows();
  for(const [kind,content] of [['customLabel','quay'],['folderOverride','Mara'],['quickReplySet','Crew'],
    ['fallbackExpression','quay'],['filterAvailable',''],['enableExtension','']]) {
    const item=rows.find(row=>row.kind===kind);
    assert.ok(item?.checked && item.state==='create' && item.text.includes(content),kind+' · '+JSON.stringify(rows));
  }
  const toggleSprite=()=>run(()=>{
    const line=[...document.querySelectorAll('#st-sync [data-state=create]')].find(el=>el.textContent.includes('quay-2.png'));
    line.querySelector('input').click();
    return ['customLabel','fallbackExpression','folderOverride','quickReplySet'].map(kind=>{
      const box=document.querySelector('#st-sync [data-setting-kind="'+kind+'"] input');
      return [box.disabled,box.checked];
    });
  });
  // The old joy.png still exists, so the folder can remain mapped without quay.
  assert.deepEqual(await toggleSprite(),[[true,false],[true,false],[false,true],[false,true]]);
  assert.deepEqual(await toggleSprite(),Array(4).fill([false,true]));
  await fits(430,'settings');await fits(1280,'settings');
  await action('apply','success');
  const ext=(await json('settings.json')).extension_settings;
  assert.deepEqual(ext.expressions,{custom:['quay'],fallback_expression:'quay',filterAvailable:false});
  assert.deepEqual(ext.expressionOverrides,[{name:'Mara',path:'Mara'}]);
  assert.equal(ext.quickReplyV2.isEnabled,true);
  assert.deepEqual(ext.quickReplyV2.characterConfigs['Mara.png'].setList,[{set:'Crew',isVisible:true}]);
  assert.equal(ext.regex.find(rule=>rule.id==='0').vendor,42);
  assert.deepEqual(await fs.readFile(filename('characters/Mara/quay-2.png')),pixel);
  const again=await settingsRows();
  assert.equal(again.length,rows.length);
  assert.ok(again.every(row=>row.state==='unchanged' && !row.checked));
  await action('rollback','success');
  assert.deepEqual(await fs.readFile(filename('settings.json')),beforeOptions);
  await absent('characters/Mara/quay-2.png');
  assert.deepEqual(await fs.readFile(filename(sprite)),pixel);
  await close();

  // Run one real workshop export through the sandboxed bridge. The reviewed
  // PNG and both legacy global scripts come from the same native generator.
  const avatarName=process.platform==='win32' ? 'rain.png' : 'Rain.png';
  const stem=avatarName.slice(0,-4);
  const sample=await run(async dataUrl=>{
    const stickers=[{name:'smile-1.png',label:'é',dataUrl},{name:'smile-2.png',label:'e\u0301',dataUrl}];
    const script=actor=>({id:0,stId:'quilvori-sticker-'+actor,scriptName:'Stickers '+actor,
      ...TAWorkEditorTools.stickerRule(actor,stickers),workSource:{characterId:'0',stickerPackId:0,bookId:0,entryIds:['0']}});
    const character={id:0,name:'Rain',description:'New draft',stickerPackId:'0'};
    const world={id:'0',name:'Clouds',entries:[{id:0,content:'[表情:é]',constant:true,workSource:{
      characterId:0,bookId:'0',stickerPackId:'0'}}]};
    const library={regexScripts:[script('Rain')],stickerPacks:[{id:0,mode:'both',stickers}],
      quickReplySets:[{id:0,name:'Wake',replies:[{id:0,label:'Wake',message:'Dawn'}]}]};
    const records=TAStBundle.plan(library,character,world,
      {name:'Rain',packs:['0'],expressions:[],quickReplies:['0'],regexScripts:['0']});
    const patch=TAStBundle.settingsFor(records,{syncExpressions:true,bindQuickReplies:true,fallbackExpression:'e\u0301'});
    const makeCard=(card,book)=>TAPng.embedChara(Uint8Array.from(atob(dataUrl.split(',')[1]),c=>c.charCodeAt(0)),
      JSON.stringify(TAFormats.characterToCard(card,book)));
    const files=await TAStBundle.materialize(records,makeCard,patch);
    window.syncWorkshopPayload={files,...patch};
    return {old:[...makeCard({...character,description:'Old draft'})],
      regex:TAFormats.regexToExport([{...script('Rain'),scriptName:'Legacy Rain'},script('Alice')])};
  },'data:image/png;base64,'+pixel.toString('base64'));
  await write('characters/'+avatarName,Buffer.from(sample.old));
  const disabledProfile=JSON.stringify({extension_settings:{regex:sample.regex,disabledExtensions:['quick-reply'],
    quickReplyV2:{isEnabled:false,config:{setList:[]}},expressionOverrides:[{name:stem,path:'Previous'}],
    expressions:{custom:['e\u0301'],fallback_expression:'e\u0301'}}});
  await write('settings.json',disabledProfile);
  await run(()=>TAStSyncPanel.open(window.syncWorkshopPayload));
  assert.match(await idle(),/快捷回复插件已整体停用/);
  const reviewed=await settingsRows(), scope=reviewed.find(row=>row.kind==='regex');
  assert.ok(scope && !scope.checked && scope.text.includes(avatarName) && scope.text.includes('角色专属贴纸正则') &&
    scope.text.includes('Legacy Rain') && scope.text.includes('Stickers Alice') && scope.text.includes('停用并保留'));
  assert.ok(!reviewed.some(row=>row.kind==='enableExtension'));
  assert.ok(reviewed.some(row=>row.kind==='quickReplySet' && row.checked && row.text.includes(avatarName) && row.text.includes('整体停用')));
  assert.deepEqual(reviewed.filter(row=>row.kind==='customLabel').map(row=>[row.state,row.text.includes('é')]),[['update',true]]);
  const selectSetting=kind=>click('#st-sync [data-setting-kind="'+kind+'"] input');
  await selectSetting('folderOverride');
  assert.ok(await run(()=>!!document.querySelector('#st-sync [data-setting-kind=fallbackExpression] input:disabled:not(:checked)')));
  await selectSetting('folderOverride');
  await selectSetting('regex');
  const toggleVariant=()=>run(()=>{
    const variant=[...document.querySelectorAll('#st-sync [data-state]')].find(row=>row.textContent.includes('é-2.png'));
    variant.querySelector('input').click();
    return ['regex','folderOverride','fallbackExpression'].map(kind=>{
      const input=document.querySelector('#st-sync [data-setting-kind="'+kind+'"] input');
      return [input.disabled,input.checked];
    });
  });
  assert.deepEqual(await toggleVariant(),[[true,false],[false,true],[false,true]]);
  assert.deepEqual(await toggleVariant(),[[false,false],[false,true],[false,true]]);
  await selectSetting('regex');
  await fits(430);await fits(1280);
  const completed=await action('apply','success');
  assert.match(completed,/已保存回复集 1 个，已写入角色绑定 1 项/);
  assert.match(completed,/快捷回复插件已整体停用/);
  const finalSettings=(await json('settings.json')).extension_settings;
  assert.deepEqual(finalSettings.disabledExtensions,['quick-reply']);
  assert.equal(finalSettings.quickReplyV2.isEnabled,false);
  assert.deepEqual(finalSettings.quickReplyV2.characterConfigs[avatarName].setList,[{set:'Wake',isVisible:true}]);
  assert.deepEqual(finalSettings.expressionOverrides,[{name:stem,path:'Rain'}]);
  assert.deepEqual(finalSettings.expressions,{custom:['é'],fallback_expression:'é'});
  assert.deepEqual(finalSettings.character_allowed_regex,[avatarName]);
  assert.deepEqual(finalSettings.regex,sample.regex.map(row=>({...row,disabled:true})));
  assert.deepEqual((await fs.readdir(filename('characters/Rain'))).sort(),['é-1.png','é-2.png']);
  const realAvatar=async()=>(await fs.readdir(filename('characters'))).find(name=>name.toLowerCase()==='rain.png');
  assert.equal(await realAvatar(),avatarName);
  assert.equal(TAPng.cardVariants(await fs.readFile(filename('characters/'+avatarName))).chara.data.extensions.regex_scripts[0].id,
    'quilvori-sticker-Rain');
  assert.ok((await settingsRows()).every(row=>row.state==='unchanged' && !row.checked));
  assert.ok(await run(()=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)).some(row=>
    row.event==='酒馆同步成功' && row.detail.includes('已保存回复集 1 个') && row.detail.includes('快捷回复插件已整体停用') &&
    row.detail.includes('Legacy Rain') && row.detail.includes('Stickers Alice') && !row.detail.includes('启用酒馆快捷回复扩展'))));
  await action('rollback','success');
  assert.equal(await realAvatar(),avatarName);
  assert.deepEqual(await fs.readFile(filename('characters/'+avatarName)),Buffer.from(sample.old));
  assert.equal(await read('settings.json'),disabledProfile);
  await absent('QuickReplies/Wake.json');
  await close();api.detach();
  console.log('Verified expression and Quick Reply preview, partial file reuse, native settings and exact rollback.');
  assert.deepEqual(external,[]);assert.deepEqual(csp,[]);
  console.log('Local ST sync passed real desktop IPC, shared profiles, stale preview, selective writes, section injection, presets, regex, quick replies, story install and protected rollback. 430/1280 px, external requests: 0, CSP errors: 0.');
}).then(()=>app.exit(0),error=>{console.error(error.stack || error);app.exit(1);});
