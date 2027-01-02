// Production IPC with a disposable user profile. Replace OS prompts and Explorer only.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {app,BrowserWindow,dialog,session,shell}=require('electron');
const {poll,waitForWorkbench}=require('../../test/desktop-readiness.cjs');
const root=path.resolve(__dirname,'../..'),sandbox=process.env.QUILVORI_TEST_PROFILE;
assert.ok(sandbox && path.dirname(sandbox)===os.tmpdir() && path.basename(sandbox).startsWith('quilvori-ui-'));
const device=path.join(sandbox,'infra-greetings-device'),external=[],errors=[],revealed=[];
app.setPath('userData',device);app.setPath('sessionData',device);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
setTimeout(()=>{console.error('P12 infrastructure timeout');app.exit(1);},180000).unref();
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
  const sample=async name=>{
    const dir=process.env.QUILVORI_P121_SAMPLES;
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

  function go(route){return run(route=>TAUI.go(route),route);}
  const saved=()=>wait(()=>TAUI.state.save==='saved','library write');
  const route=page=>wait(page=>TAUI.state.route===page,'page '+page,page);
  const edit=(selector,value)=>run((q,value)=>{
    const node=document.querySelector(q);
    if(!node || node.disabled || node.readOnly)throw Error('Unavailable field '+q);
    node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));
  },selector,value);
  async function fits(tag){
    const result=await run(async()=>{
      await document.fonts.ready;
      const nodes=[...document.querySelectorAll('html,#stage,.cp-native,.cp-transfer,.cp-hero,.cp-dialog,.cp-body,.cp-actions,'+
        '.cp-report,.cp-dialog-foot,.cp-dialog button,.cp-dialog .check,.qv-resume-banner,#greetings,.greeting-head,'+
        '.greeting-card,.greeting-head button,.greeting-summary,.greeting-edit,.greeting-card .len,.greeting-card textarea,'+
        '[data-toggle-all-greets],#modal-root.show .modal,#modal-root.show .row,#modal-root.show .btn')].filter(n=>n.clientWidth);
      return {overflow:nodes.filter(n=>{
        const r=n.getBoundingClientRect();
        return n.scrollWidth>n.clientWidth+1 || r.left < -1 || r.right>innerWidth+1;
      }).map(n=>[n.className||n.id,n.scrollWidth,n.clientWidth,n.getBoundingClientRect().left,n.textContent.slice(0,32)]),
        reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
    });
    assert.deepEqual(result.overflow,[],tag+' '+JSON.stringify(result.overflow));
    if(reduced)assert.ok(result.reduced);
  }
  let answer=0,prompts=0;
  dialog.showMessageBoxSync=(owner,options)=>{
    assert.equal(win,owner);assert.equal(options.defaultId,0);assert.equal(options.cancelId,0);
    prompts++;return answer;
  };
  const unload=()=>run(()=>!dispatchEvent(new Event('beforeunload',{cancelable:true})));
  const leave=async(choice,page='home')=>{
    const before=await run(()=>location.href);
    assert.equal(await go(page),false);
    await visible('#modal-root [data-act=save]');
    assert.equal(await run(()=>location.href),before);
    if(choice==='stay')await sample('01-guard');
    await click('#modal-root [data-act="'+choice+'"]');
    await route(choice==='stay'?'prompts':page);
  };
  const keyboard=async(key,code,number,modifiers=0)=>{
    for(const type of ['keyDown','keyUp'])await debug.sendCommand('Input.dispatchKeyEvent',
      {type,key,code,windowsVirtualKeyCode:number,modifiers});
  };
  const search=async(text,shot)=>{
    await keyboard('k','KeyK',75,2);
    await visible('#workspace-command-input');
    await edit('#workspace-command-input',text);
    await visible('[data-command-index="0"]');
    if(shot)await sample(shot);
    await keyboard('Enter','Enter',13);
  };
  const selection=()=>run(()=>{
    const n=document.activeElement;
    return [n.dataset.cpField ?? n.dataset.greet,n.selectionStart,n.selectionEnd,n.value?.slice(n.selectionStart,n.selectionEnd)];
  });
  await waitForWorkbench(run,'index');debug.attach('1.3');
  await run(async()=>{
    TAI18n.save({lang:'zh',bootAnimation:'off'});TAWorkspace.dismissBootSplash();
    await TAUI.commitLibrary(TAStore.verify(TAStore.demoLibrary()),[],true);TAUI.go('home');
  });
  assert.equal(await run(()=>document.querySelector('[data-resume-edit]').dataset.resumeKind),'character');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    const {preset}=TAChatPresets.importNativePreset({temperature:0.7,
      prompts:[{identifier:0,name:'夜航',content:'🌊潮声渐近，船上的人都安静下来。',role:'user'},
        {identifier:'00',name:'码头边',content:'🌙岸边灯火映着归帆。',role:'system'}],
      prompt_order:[{character_id:0,order:[{identifier:0,enabled:true},{identifier:'00',enabled:false}]}]},
      {id:0,name:'灯塔夜话'});
    preset.meta.linkedWorks={characterIds:['0'],worldBookIds:['00']};
    lib.chatPresets=[preset];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林澈',first_mes:'你也在等船吗？',description:'守着港口的灯塔。',
      alternate_greetings:['🌊港口清晨，海风吹散了薄雾。'+'灯塔依旧亮着。'.repeat(32),'{{user}}，一起去码头吧。','晚安。'],
      stickerPackId:'0',updatedAt:'2025-01-01T00:00:00.000Z'}];
    lib.stickerPacks=[{id:0,name:'表情',stickers:[]}];
    lib.worldBooks=[{id:'00',name:'雾港',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('prompts');
  });
  await appearance(1440,'dark','zh');
  await click('[data-cp-open="0"]');
  const name='[data-cp-field=name]';
  await edit(name,'灯塔夜话 · 初稿');
  const pillBeforeSave=await run(()=>[TAUI.state.save,document.querySelector('#save-pill').textContent]);
  if(pillBeforeSave[0]==='dirty')assert.equal(pillBeforeSave[1],'待写入');
  await saved();
  assert.ok(await run(()=>document.querySelector('#save-pill.dirty').textContent.includes('对话预设未保存')));
  assert.equal(await unload(),true);answer=1;assert.equal(await unload(),false);answer=0;
  assert.equal(prompts,2);
  await leave('stay');await leave('keep');
  assert.ok(await run(()=>TAChatPresetPanel.unsaved() && document.querySelector('#save-pill').textContent.includes('对话预设未保存')));
  await click('[data-resume-edit][data-resume-kind=preset]');
  assert.equal(await run(q=>document.querySelector(q).value,name),'灯塔夜话 · 初稿');
  await leave('discard');assert.equal(await run(()=>TAChatPresetPanel.unsaved()),false);
  await click('[data-resume-edit][data-resume-kind=preset]');
  assert.equal(await run(q=>document.querySelector(q).value,name),'灯塔夜话');
  await edit(name,'雾港长夜');await leave('save');
  assert.ok(await run(()=>document.querySelector('.qv-resume-banner strong[data-no-translate]').textContent==='雾港长夜' &&
    document.querySelector('.qv-resume-banner small').textContent.includes('温度 0.7')));
  await sample('02-resume');
  await click('[data-resume-studio][data-resume-kind=preset]');
  await visible('[data-playtest-panel]');
  assert.deepEqual(await run(()=>{
    const s=JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session;
    return [s.presetKind,s.presetId,s.scopeId,s.cardId,s.bookId];
  }),['native',0,0,0,'00']);
  await keyboard('k','KeyK',75,2);await visible('#workspace-command-input');
  const hasPreset=()=>run(()=>[...document.querySelectorAll('.ws-command-result b')].some(n=>n.textContent==='雾港长夜'));
  if(!await hasPreset())await keyboard('PageDown','PageDown',34);
  assert.ok(await hasPreset(),'empty palette includes the native document');
  await keyboard('Escape','Escape',27);
  await search('雾港长夜');
  assert.deepEqual(await selection(),['name',0,4,'雾港长夜']);
  await edit('[data-cp-field=block-search]','absent');await click('[data-cp-field=only-enabled]');
  await search('岸边灯火','03-search');
  assert.deepEqual(await selection(),['content',2,6,'岸边灯火']);
  assert.ok(await run(()=>document.querySelector('[data-cp-block="00"]').getAttribute('aria-pressed')==='true' &&
    !document.querySelector('[data-cp-field=only-enabled]').checked && !document.querySelector('[data-cp-field=block-search]').value));
  await sample('04-highlight');
  console.log('Real unload IPC, four departure choices, seed priority, preset resume, linked playtest and Ctrl+K targeting passed.');

  await run(()=>{
    const preset={api_key:'SECRET_IN_FIXTURE',prompts:[{identifier:'a',content:'雨落在青石板上。'}],
      extensions:{tavern_helper:{scripts:[{content:'EMBEDDED_SCRIPT'}]},custom:{keep:123}}};
    const helper={type:'script',name:'手帐',content:'window.DO_NOT_EXECUTE=true',enabled:true};
    window.samples=()=>[
      new File(['\uFEFF'+JSON.stringify(preset)],'石板街.json'),
      new File([JSON.stringify({prompts:[{identifier:0,content:'归帆'}]})],'远航.json'),
      new File([JSON.stringify(helper)],'手帐.json'),
      new File(['{'],'残缺.json'),new File(['{}'],'空文件.json'),
      new File([new Uint8Array(16*1024*1024+1)],'超限.json')];
    window.dropFiles=files=>{
      const transfer=new DataTransfer(),host=document.querySelector('[data-prompts-pane=native]');
      for(const file of files)transfer.items.add(file);
      const fire=type=>host.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}));
      if(fire('dragover') || !host.dataset.cpDrop || fire('drop') || host.hasAttribute('data-cp-drop'))
        throw Error('Drop target did not handle files');
    };
    window.importCalls=[];
    const commit=TAUI.commitLibrary;
    TAUI.commitLibrary=(...args)=>{
      importCalls.push(args[4]?.chatPresetSnapshots?.map(row=>row.presetId) ?? []);
      return commit(...args);
    };
    dropFiles(samples().slice(2,3));
  });
  await visible('[data-cp-dialog=script]');await act('close','[data-cp-dialog=script]');
  await run(()=>dropFiles(samples().slice(0,1)));
  await visible('[data-cp-dialog=import]');await act('close');
  await run(()=>dropFiles(samples()));
  const batch='[data-cp-dialog=batch-import]';
  await visible(batch);
  const preview=await run(q=>document.querySelector(q).textContent,batch);
  assert.match(preview,/预设 2 份 · 独立脚本 1 份 · 跳过 3 份/);
  for(const word of ['api_key','残缺.json','空文件.json','超限.json','16 MiB','手帐.json','内嵌脚本 1 个'])assert.ok(preview.includes(word),word);
  assert.doesNotMatch(preview,/SECRET_IN_FIXTURE|DO_NOT_EXECUTE|EMBEDDED_SCRIPT/);
  await act('inspect-script');await visible('.cp-script-inspector');
  await act('close','.cp-script-inspector');
  await click('[data-cp-field=batch-clean]');await sample('05-batch');
  await act('batch-confirm');await visible('[data-cp-view=shelf]');
  assert.ok(await run(async()=>{
    const docs=TAUI.state.lib.chatPresets.slice(0,2),ids=docs.map(doc=>doc.id);
    const rows=(await TAChatPresetHistory.read()).snapshots.filter(row=>ids.includes(row.presetId));
    return JSON.stringify(importCalls)===JSON.stringify([ids]) && rows.length===2 && docs.every(d=>rows.some(r=>
      r.presetId===d.id && TAStore.sameValue(r.value,d))) && docs[0].rawParams.extensions.custom.keep===123 &&
      !/SECRET_IN_FIXTURE|EMBEDDED_SCRIPT|DO_NOT_EXECUTE/.test(JSON.stringify([TAUI.state.lib,rows])) &&
      !window.DO_NOT_EXECUTE && document.querySelector('[data-cp-report]').textContent.includes('api_key');
  }));
  await go('home');
  assert.ok(await run(()=>document.querySelector('[data-resume-kind=preset][data-resume-studio]')?.disabled));
  await go('prompts');
  await run(()=>{
    window.pickArgs=[];
    TAUI.pickFile=async(accept,multiple)=>{pickArgs.push([accept,multiple]);return samples().slice(0,3);};
  });
  await act('import');await visible(batch);
  // Interrupt the second snapshot write. Neither the first history pointer
  // nor either imported preset may survive an aborted transaction.
  await run(async()=>{
    const proto=IDBObjectStore.prototype,put=proto.put;
    window.preImport=await TALibraryDB.workingState(true);
    let count=0;
    window.restoreWrite=()=>{proto.put=put;};
    proto.put=function(value,key){
      if(key?.[0]==='chatPresetHistoryLatest' && ++count===2)throw Error('fixture: second snapshot');
      return put.apply(this,arguments);
    };
  });
  try{
    await act('batch-confirm');
    assert.ok(await run(async()=>document.querySelector('.cp-message')?.textContent.includes('second snapshot') &&
      TAUI.state.lib.chatPresets.length===3 && TAStore.sameValue(preImport,await TALibraryDB.workingState(true))));
  }finally{await run(()=>window.restoreWrite());}
  await act('batch-confirm');
  assert.deepEqual(await run(()=>[pickArgs,importCalls.map(values=>values.length),TAUI.state.lib.chatPresets.length,
    JSON.stringify(TAUI.state.lib.chatPresets[0]).includes('EMBEDDED_SCRIPT'),!!window.DO_NOT_EXECUTE]),
    [[['.json,application/json',true]],[2,2,2],5,true,false]);
  await act('import');await visible(batch);
  await run(async()=>{await TAUI.commitLibrary(structuredClone(TAUI.state.lib),[],true);});
  await act('batch-confirm');
  assert.deepEqual(await run(()=>[importCalls.length,TAUI.state.lib.chatPresets.length,
    document.querySelector('.cp-message').textContent===TAUI.t('chatPreset.stale')]),[4,5,true]);
  await act('close');
  console.log('Single and mixed drops, multi-select, consent, read-only scripts, stripped credentials, snapshots and stale-library rejection passed.');

  await run(()=>TAUI.openAddress('characters.html?field=alternate_greetings&index=0#0'));
  await visible('[data-greet="0"]');
  await click('[data-toggle-all-greets]');
  assert.equal(await run(()=>document.querySelector('[data-greet="0"]').getClientRects().length),0);
  await click('.greeting-card:first-of-type [data-move-greet=down]');
  assert.deepEqual(await run(()=>[document.activeElement.dataset.moveGreet,
    document.querySelector('[data-toggle-greet="1"]').getAttribute('aria-expanded')]),['down','false']);
  await click('.greeting-card:nth-of-type(2) [data-move-greet=up]');
  await search('港口清晨');
  assert.deepEqual(await selection(),['0',2,6,'港口清晨']);
  await click('[data-toggle-greet="0"]');
  await run(()=>document.querySelector('#greetings').scrollIntoView({block:'center'}));
  await sample('06-greetings');
  await click('[data-promote-greet="1"]');
  assert.deepEqual(await run(()=>[document.querySelector('#prev-mes').textContent,
    document.querySelector('[data-greet="1"]').value]),['{{user}}，一起去码头吧。','你也在等船吗？']);
  await click('[data-toast-id=promote-greeting] .toast-action');
  await saved();
  assert.equal(await run(()=>document.querySelector('[data-field=first_mes]').value),'你也在等船吗？');
  await click('[data-field-lock=first_mes]');
  await wait(()=>document.querySelector('[data-promote-greet="0"]')?.disabled,'first message locked');
  await click('[data-field-lock=first_mes]');
  await wait(()=>document.querySelector('[data-promote-greet="0"]:enabled'),'first message unlocked');
  const file=path.join(sandbox,'renamed-card.json');
  session.defaultSession.once('will-download',(_event,item)=>item.setSavePath(file));
  await click('[data-act=json]');
  await wait(()=>document.querySelector('#export-slip span')?.textContent.includes('这套表情包里还没有图片。') &&
    !!document.querySelector('[data-export-reveal]'),'merged character receipt');
  await click('[data-export-reveal]');await poll(()=>revealed.length,'folder reveal');
  assert.deepEqual(revealed,[file]);
  assert.equal(JSON.parse(await fs.readFile(file,'utf8')).data.name,'林澈');
  await click('[data-close]');
  console.log('Greeting reorder, collapse, search, swap, undo, first message lock and merged download receipt passed.');

  for(const lang of ['zh','en','ja','ru','ko','th'])for(const width of [320,390,1440])for(const scheme of ['dark','light']){
    const tag=[lang,width,scheme].join('/');
    await appearance(width,scheme,lang);
    await go('characters');
    await run(()=>{
      const fold=document.querySelector('[data-fold=greetings]');
      if(!fold.classList.contains('on'))fold.querySelector('.fold-name').click();
    });
    await visible('[data-toggle-all-greets]');
    await fits('greetings '+tag);
    await click('[data-toggle-greet="0"]');await fits('fold '+tag);
    if(tag==='ru/320/light'){
      await run(()=>document.querySelector('#greetings').scrollIntoView({block:'start'}));
      await sample('07-mobile');
    }
    await go('prompts');await act('import');await visible(batch);
    await fits('batch '+tag);await act('close');
    await run(()=>TAChatPresetPanel.openPreset(0));
    await edit(name,'Edited');
    assert.equal(await go('home'),false);
    await fits('guard '+tag);
    await click('#modal-root [data-act=discard]');await route('home');
    await fits('resume '+tag);
  }
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('36 six-language layouts at 320/390/1440 px in light and dark. Reduced motion:',reduced,
    'External requests: 0. Console/CSP errors: 0.');
  debug.detach();app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
