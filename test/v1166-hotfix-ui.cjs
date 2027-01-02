/* Session caps in the shipped preset drawer and settings, on an isolated library. */
'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs/promises');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

const profile=process.env.QUILVORI_TEST_PROFILE;
assert.ok(profile && path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('quilvori-ui-'));
app.setPath('userData',profile);
const errors=[],external=[],network=[],requests=[],answers=[];
const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Private-Network','true');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  requests.push(JSON.parse(Buffer.concat(chunks)));
  const answer=answers.shift();
  if(req.method!=='POST' || req.url!=='/v1/chat/completions' || !answer){res.writeHead(500);return res.end();}
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify(answer));
});
const explanation={summary:'Keep the scene grounded.',whatItControls:'The tide sets the time.',
  impactIfDisabled:'The scene may lose track of time.',tips:['Check the scene clock.']};

app.whenReady().then(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const isolated=session.fromPartition('persist:v1166-hotfix');
  isolated.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(https?|wss?|ftp):/i.test(url);
    const outside=remote && new URL(url).origin!==origin;
    if(remote)network.push(url);
    if(outside)external.push(url);
    done({cancel:outside});
  });
  const win=new BrowserWindow({show:false,width:1440,height:900,webPreferences:{session:isolated,
    nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  async function click(selector){
    await run(q=>{
      const button=document.querySelector(q);
      if(!button?.getClientRects().length || button.disabled || button.closest('[inert]'))throw Error('Unavailable '+q);
      button.focus();button.click();
    },selector);
    await poll(()=>run(()=>!document.querySelector('.cp-dialog[aria-busy=true]')),'action '+selector);
  }
  const closeSettings=async()=>{
    await click('#set-close');
    await poll(()=>run(()=>!document.querySelector('#set-close')),'settings closed');
  };
  async function truncate(){
    answers.push({choices:[{message:{content:'cut'},finish_reason:'length'}],usage:{completion_tokens:78}});
    const result=await run(async()=>{
      try{await NIJANModel.runTask('create:character',{brief:'Harbor'});}
      catch(error){return [error.code,NIJANModel.observedOutput().measured];}
    });
    assert.deepEqual(result,['incomplete-output',78]);
  }
  await win.loadFile(path.join(__dirname,'..','prompts.html'));
  await waitForWorkbench(run,'prompts');
  const before=await run(async origin=>{
    await NIJANModel.ready;
    NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:origin+'/v1',model:'sample-writer',
      key:'offline-only',useDesktopProxy:false,contextWindow:0,maxOutputTokens:16384,reasoningEffort:'medium'});
    await NIJANModel.flushCredentials();
    const lib=TAStore.emptyLibrary(),doc=TAChatPresets.createDefaultChatPreset('Harbor');
    doc.prompts=[{identifier:0,name:'Tide',content:'Watch the tide.',role:'user'}];
    doc.prompt_order=[{character_id:0,order:[{identifier:0}]}];
    doc.meta.activeScopeId=0;
    lib.chatPresets.push(doc);
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.renderStage();TAUI.openAddress('prompts.html');
    document.querySelector('[data-cp-open]').click();
    return TAUI.state.lib.chatPresets;
  },origin);
  const api=win.webContents.debugger;
  api.attach('1.3');
  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  const screenshots=process.env.QUILVORI_HOTFIX_SCREENSHOTS;
  async function checkLayout(lang,width,name,target){
    const layout=await run(async target=>{
      await document.fonts.ready;
      const area=document.querySelector(target);
      area.scrollIntoView({block:'center',behavior:'instant'});
      // Hidden Electron windows can suspend animation frames. Reading the
      // current layout after fonts are ready also flushes the scroll.
      const nodes=document.querySelectorAll('html,.cp-dialog,.cp-body,.cp-actions,[data-cp-budget],.ws-settings,'+
        '.ws-settings-content,#settings-model-panel,#settings-model-panel .qv-settings-card,#model-info,'+
        '[data-model-observed-reset],[data-cp=reset-observed-cap]');
      return {text:area.innerText,overflow:[...nodes].filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1)
        .map(n=>[n.id || n.className,n.clientWidth,n.scrollWidth])};
    },target);
    const tag=lang+' '+width+' '+name;
    assert.deepEqual(layout.overflow,[],tag);
    assert.doesNotMatch(layout.text,/chatPreset\.|model\.observedPeak|\{count\}/,tag);
    if(lang!=='zh')assert.doesNotMatch(layout.text,/本会话|预留回复|模型窗口|正文预算|推理强度|重置|发送并生成预览/,tag);
    if(screenshots && lang==='zh'){
      await fs.mkdir(screenshots,{recursive:true});
      const file=name+'-'+width+'.png';
      let timer;
      try{
        const {data}=await Promise.race([
          api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Screenshot timeout '+file)),10000);}),
        ]);
        await fs.writeFile(path.join(screenshots,file),Buffer.from(data,'base64'));
      }finally{clearTimeout(timer);}
    }
  }
  const labels=new Set();
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await poll(()=>run(width=>innerWidth===width,width),'viewport '+width);
    if(reduced)assert.ok(await run(()=>matchMedia('(prefers-reduced-motion: reduce)').matches));
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      const start=requests.length,tag=lang+' '+width;
      await truncate();
      const wire=network.length;
      // The inline shortcut normally sends immediately. The first preview
      // must consume that intent even when the measured limit blocks it.
      await click('[data-cp-block="0"]');
      await click('[data-cp=explain-block]');
      const preview=await run(()=>{
        const note=document.querySelector('[data-cp-observed-cap]');
        const button=document.querySelector('[data-cp=reset-observed-cap]');
        return {cap:note?.dataset.cpObservedCap,localized:note?.textContent===TAUI.t('chatPreset.observedCapHint',{count:78}),
          label:button?.textContent,expected:TAUI.t('重置本会话上限'),
          blocked:document.querySelector('[data-cp-budget=pause] [data-cp=request-explain_block]')?.disabled};
      });
      assert.equal(preview.cap,'78',tag);
      assert.ok(preview.localized && preview.blocked,tag);
      assert.equal(preview.label,preview.expected,tag);labels.add(preview.label);
      await checkLayout(lang,width,'blocked','[data-cp-budget]');
      await click('[data-cp=reset-observed-cap]');
      const restored=await run(()=>({
        cap:NIJANModel.observedOutputLimit(),
        reset:!!document.querySelector('[data-cp-observed-cap],[data-cp=reset-observed-cap]'),
        disabled:document.querySelector('[data-cp-budget=uncertain] [data-cp=request-explain_block]')?.disabled,
        text:document.querySelector('[data-cp-budget]')?.textContent,
      }));
      assert.equal(restored.cap,0,tag);assert.equal(restored.reset,false,tag);
      assert.equal(restored.disabled,false,tag);
      assert.match(restored.text,/4096/);assert.match(restored.text,/12288/);
      await checkLayout(lang,width,'restored','[data-cp-budget]');
      assert.equal(network.length,wire,tag+' preview and reset must not contact the endpoint');
      assert.equal(requests.length,start+1,tag);
      answers.push({choices:[{message:{content:JSON.stringify(explanation)},finish_reason:'stop'}]});
      await click('[data-cp=request-explain_block]');
      assert.equal(requests.length,start+2,tag);
      assert.equal(requests.at(-1).max_completion_tokens,4096);
      assert.equal(await run(()=>document.querySelector('[data-cp-proposal=explain_block] [data-no-translate]')?.textContent),
        explanation.summary,tag);
      await click('[data-cp=ai-close]');

      await truncate();
      await run(()=>TAUI.openSettings());
      const settings=await run(()=>{
        const peak=document.querySelector('[data-model-observed]');
        const reset=document.querySelector('[data-model-observed-reset]');
        return {source:document.querySelector('[data-model-budget]').dataset.modelBudget,
          localized:peak?.textContent===TAUI.t('model.observedPeak',{count:78}),
          adjacent:peak?.nextElementSibling===reset,label:reset?.textContent};
      });
      assert.deepEqual(settings,{source:'observed',localized:true,adjacent:true,label:preview.label},tag);
      await checkLayout(lang,width,'settings','#model-info');
      await click('[data-model-observed-reset]');
      assert.deepEqual(await run(()=>[NIJANModel.observedOutputLimit(),document.activeElement.id,
        document.querySelector('[data-model-budget]').dataset.modelBudget,
        !!document.querySelector('[data-model-observed],[data-model-observed-reset]')]),[0,'model-max-output','manual',false],tag);
      await closeSettings();
      assert.equal(requests.length,start+3,tag);
    }
  }
  assert.equal(labels.size,6);
  await truncate();
  await run(()=>TAUI.openSettings());
  assert.deepEqual(await run(()=>{
    const effort=document.querySelector('#set-reasoning');
    const peak=document.querySelector('[data-model-observed]')?.textContent;
    effort.value='low';effort.dispatchEvent(new Event('change',{bubbles:true}));
    return [peak?.includes('78'),NIJANModel.load().reasoningEffort,NIJANModel.observedOutputLimit(),
      !!document.querySelector('[data-model-observed],[data-model-observed-reset]')];
  }),[true,'low',0,false]);
  await closeSettings();
  assert.deepEqual(await run(()=>TAUI.state.lib.chatPresets),before);
  assert.equal(requests.length,37);assert.equal(answers.length,0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Session cap 78 → 4096, explicit send, settings focus and effort reset passed in six locales at 390/1440.',
    '37 loopback POSTs, no external requests or console/CSP errors. Reduced motion',reduced);
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error);server.close();app.exit(1);});
