/* Exercise the actual sandboxed desktop bridge, settings, downloads and an isolated
   SillyTavern user. No provider traffic leaves loopback. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {once}=require('node:events');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
if (!sandbox || path.dirname(sandbox)!==os.tmpdir() || !path.basename(sandbox).startsWith('quilvori-ui-'))
  throw Error('Isolated profile required');
const device=path.join(sandbox,'model-settings');
app.setPath('userData',device);
app.setPath('sessionData',device);
if (process.platform==='win32') app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const network=[],requests=[],browserRequests=[],cohereRequests=[];
const ids=Array.from({length:1200},(_,i)=>'ollama/team/alpha-'+i);
ids.push('设置/<model>','zeta-local');
const server=http.createServer(async(req,res)=>{
  const parts=[];
  for await (const chunk of req) parts.push(chunk);
  requests.push({path:req.url,method:req.method,key:!!req.headers.authorization,route:req.headers['x-route']});
  // Deliberately omit CORS headers. Only the desktop transport should reach this server.
  if (req.url==='/v1/models') {
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({data:ids.map(id=>({id,context_length:48000}))}));
  } else if (req.url==='/large/v1/models') {
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({data:Array.from({length:10001},(_,i)=>({id:'writer-'+i,context_length:64000}))}));
  } else if (req.url==='/v2/chat') {
    cohereRequests.push(JSON.parse(Buffer.concat(parts).toString('utf8')));
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({message:{content:[{type:'thinking',thinking:'Private note'},{type:'text',text:'Public reply'}]},
      finish_reason:'COMPLETE'}));
  } else if (req.url==='/v1/chat/completions') {
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: {"choices":[{"delta":{"content":"Local "}}]}\n\n');
    res.end('data: {"choices":[{"delta":{"content":"reply"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  } else { res.writeHead(404); res.end(); }
});
let origin='';
const fetchLocal=globalThis.fetch;
globalThis.fetch=(url,init)=>{
  const endpoint=new URL(url);
  if (!origin || endpoint.origin!==origin) {
    network.push(endpoint.hostname);
    throw Error('Unexpected external request');
  }
  return fetchLocal(url,init);
};
app.on('browser-window-created',(_event,win)=>{
  win.hide();
  win.webContents.setBackgroundThrottling(false);
  if (process.platform==='win32') {
    // Windows can suspend compositor frames of hidden windows after navigation.
    // Keep the isolated window composited without showing it or stealing focus.
    win.setSkipTaskbar(true);win.setOpacity(0);win.showInactive();
  }
});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((request,done)=>{
  const outside=/^(https?|wss?|ftp):/i.test(request.url);
  if (outside) browserRequests.push(new URL(request.url).hostname);
  done({cancel:outside});
}));
require('../electron/main');

app.whenReady().then(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  const win=BrowserWindow.getAllWindows()[0], api=win.webContents.debugger;
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=(fn,description,...args)=>poll(()=>run(fn,...args),description);
  const click=selector=>run(q=>{
    const el=document.querySelector(q);
    if (!el || el.disabled || !el.getClientRects().length) throw Error('Unavailable control '+q);
    el.click();
  },selector);
  const edit=(selector,value,event='input')=>run((q,v,e)=>{
    const el=document.querySelector(q);
    if (!el || el.disabled || !el.getClientRects().length) throw Error('Cannot edit '+q);
    el.value=v;
    if (el.value!==v) throw Error('Value not accepted by '+q);
    el.dispatchEvent(new Event(e,{bubbles:true}));
  },selector,value,event);
  const choose=id=>edit('#set-provider',id,'change');
  const mode=id=>edit('#vertex-auth-mode',id,'change');
  const rows=()=>run(()=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)||'[]'));
  const latest=async(event,severity='success')=>{
    const row=(await rows()).find(item=>item.event===event);
    assert.ok(row,'Expected '+event);
    assert.equal(row.severity,severity,event);
    assert.ok(row.detail.length>0);
    assert.ok(await run(id=>!!document.querySelector('.toast[data-message-id="'+id+'"]:not(.toast-leaving) [data-toast-details]'),row.id),
      'Visible toast for '+event);
    return row;
  };
  const connect=()=>run(async()=>{
    await document.querySelector('#set-connect').onclick();
    return document.querySelector('#model-connect-status').textContent;
  });
  async function layout(target,area,sample) {
    for (const width of [1280,430]) {
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const issues=await run(async(q,area)=>{
        await document.fonts.ready;
        const item=document.querySelector(q);
        item.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const box=item.getBoundingClientRect();
        const result=box.width<1 || box.left<0 || box.right>innerWidth+1 ? [q] : [];
        for(const el of document.querySelectorAll(area))
          if (el.clientWidth && el.scrollWidth>el.clientWidth+2) result.push([el.className,el.id,el.clientWidth,el.scrollWidth]);
        return result;
      },target,area);
      assert.deepEqual(issues,[],target+' at '+width+'px');
      const dir=process.env.QUILVORI_MODEL_SAMPLE_DIR;
      if (dir && sample) {
        await fs.mkdir(dir,{recursive:true});
        const shot=await win.webContents.capturePage();
        assert.ok(!shot.isEmpty());
        await fs.writeFile(path.join(dir,sample+'-'+width+'.png'),shot.toPNG());
      }
    }
  }
  await waitForWorkbench(run,'index');
  api.attach('1.3');
  await run(async()=>{
    await NIJANModel.ready;
    TAI18n.save({lang:'zh'});
    TAUI.openSettings();
  });
  const settings='.ws-settings-content,#settings-model-panel,#settings-model-panel .qv-settings-card';
  assert.deepEqual(await run(()=>{
    const grouped=document.querySelector('#set-provider');
    return [grouped.querySelectorAll('optgroup').length,grouped.options.length===TAModelProviders.providers.length,
      grouped.options.length>30,Array.from(grouped.options).every(item=>item.hasAttribute('data-no-translate')),
      document.querySelector('#use-desktop-proxy').checked,typeof nijanDesktop.modelRequest];
  }),[5,true,true,true,true,'function']);
  assert.ok(await run(()=>getComputedStyle(document.querySelector('#set-provider')).backgroundImage.includes('svg')));
  await choose('vertexai');
  await mode('full');
  await edit('#vertex-region','us-east5','change');
  assert.ok(await run(()=>!document.querySelector('#set-key').getClientRects().length &&
    document.querySelector('#use-desktop-proxy').disabled && NIJANModel.load().vertexRegion==='us-east5'));
  await layout('#vertex-auth-mode',settings,'vertex');
  await edit('#vertex-service-account','{"private_key":"fixture-invalid"}');
  assert.match(await connect(),/服务账号 JSON/);
  await latest('模型连接异常','error');
  await click('#vertex-clear');
  assert.ok(await run(async()=>{
    const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
      publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
    const bytes=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
    const account={type:'service_account',client_email:'offline@example.invalid',project_id:'fixture-project',
      private_key:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...bytes))+'\n-----END PRIVATE KEY-----\n'};
    const source=JSON.stringify(account), file=document.querySelector('#vertex-json-file'), transfer=new DataTransfer();
    transfer.items.add(new File([source],'offline.json',{type:'application/json'}));
    file.files=transfer.files;
    await file.onchange();
    await NIJANModel.flushCredentials();
    const safe=()=>![...Object.values(localStorage),...Object.values(sessionStorage),document.body.innerHTML].some(value=>
      value.includes('fixture-invalid') || value.includes('BEGIN PRIVATE KEY') || value.includes(account.private_key.slice(40,120)));
    if (!safe() || NIJANModel.load().vertexServiceAccount!==source ||
        !document.querySelector('#vertex-account-status').textContent.includes('fixture-project')) return false;
    const input=document.querySelector('#vertex-service-account');
    account.project_id='fixture-project-2';
    input.value=JSON.stringify(account);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await NIJANModel.flushCredentials();
    return safe() && !input.value && JSON.parse(NIJANModel.load().vertexServiceAccount).project_id==='fixture-project-2';
  }),'both service account import and paste are protected and masked');
  await edit('#vertex-service-account','{"private_key":"replacement-incomplete"}');
  assert.match(await connect(),/服务账号 JSON/);
  await click('#vertex-clear');
  assert.ok(await run(()=>JSON.parse(NIJANModel.load().vertexServiceAccount).project_id==='fixture-project-2' &&
    !JSON.stringify([localStorage,sessionStorage]).includes('replacement-incomplete')));
  await mode('proxy');
  await edit('#vertex-proxy-url',origin);
  await edit('#vertex-proxy-key','offline-proxy-only');
  await mode('express');
  assert.ok(await run(()=>document.querySelector('#set-key').getClientRects().length &&
    !document.querySelector('#vertex-proxy-key').getClientRects().length && !NIJANModel.load().key));
  await choose('azure');
  await edit('#set-base',origin);
  await edit('#set-key','offline-azure-only');
  assert.match(await connect(),/部署名/);
  await edit('#azure-deployment','qa-writer');await edit('#azure-api-version','not-a-version');
  assert.match(await connect(),/API 版本/);
  await choose('cloudflare');
  assert.ok(await run(()=>{
    const notice=document.querySelector('#model-profile-hint');
    return notice.getClientRects().length && notice.textContent.includes('新建配置') &&
      !notice.textContent.includes('offline-azure-only') && NIJANModel.load().key==='offline-azure-only';
  }),'switching presets keeps the profile key and explains how to isolate credentials');
  await layout('#model-profile-hint',settings,'profile-hint');
  assert.match(await connect(),/Cloudflare/);
  await choose('cohere');
  await edit('#set-base',origin+'/v2');await edit('#set-key','');
  assert.match(await connect(),/密钥/);
  assert.equal(await run(()=>document.querySelector('#set-protocol').value),'cohere');
  await choose('openrouter');
  await edit('#openrouter-referer','https://example.invalid');await edit('#openrouter-title','QA');
  await edit('#profile-name','Local QA');await click('#add-profile');
  assert.equal(await run(()=>NIJANModel.load().openRouterTitle),'');
  assert.equal(requests.length,0);
  await choose('ollama');
  assert.ok(await run(()=>document.querySelector('#model-profile-hint').hidden && !NIJANModel.load().key));
  await edit('#set-base',origin+'/v1');
  await edit('#model-id',ids[10]);
  await click('#model-headers summary');await click('#model-header-add');
  await edit('[data-header-name]','Authorization');
  await edit('[data-header-value]',ids[0]);
  assert.match(await connect(),/请求头/);
  assert.equal(requests.length,0);
  await edit('[data-header-name]','X-Route');
  await layout('#model-header-add',settings,'local');
  const status=await connect();
  assert.ok(await run(()=>!document.querySelector('#model-profile-hint').hidden),'headers also belong to a named profile');
  assert.ok(status.includes('Ollama') && status.includes(String(ids.length)),status);
  const linked=await latest('模型连接成功');
  assert.equal(linked.category,'ai');
  assert.ok(await run(id=>document.querySelector('.toast[data-message-id="'+id+'"] .toast-title').textContent==='模型连接成功',linked.id));
  assert.ok(await run(()=>document.querySelectorAll('#set-model option[value]:not([value=""])').length<=300));
  assert.deepEqual(linked.models,ids);
  assert.equal(linked.model,ids[10]);
  assert.equal(linked.protocol,'chat');
  assert.ok(linked.detail.includes(ids[10]) && linked.detail.includes('chat'));
  assert.equal((await rows()).filter(row=>row.event==='模型连接成功').length,1);
  assert.equal(await run(()=>NIJANModel.configured()),true);
  assert.equal(await run(()=>document.querySelector('#set-model').value),ids[10]);
  await click('.toast[data-message-id="'+linked.id+'"] [data-toast-details]');
  const modelList='[data-message-card][data-expanded=true] [data-message-models]';
  await wait(q=>{
    const list=document.querySelector(q);
    return list && list.hasAttribute('data-no-translate') && list.children.length===0 && list.scrollHeight>list.clientHeight;
  },'scrollable model list',modelList);
  const rendered=await run(q=>document.querySelector(q).textContent.split('\n'),modelList);
  assert.deepEqual(rendered,ids);
  await layout(modelList,'.qv-message-center,.qv-message-list,.qv-message-card,[data-message-models]','catalog');
  await edit('[data-message-search]','zeta-local');
  assert.equal(await run(()=>document.querySelectorAll('[data-message-card]').length),1);
  await click('[data-messages-close]');
  await wait(()=>!document.querySelector('[data-message-center]'),'closed catalog');
  await edit('#model-filter','zeta');await edit('#set-model','zeta-local','change');
  assert.equal(await run(()=>document.querySelector('#set-model').value),'zeta-local');
  assert.equal(await run(()=>document.querySelector('#set-model').options.length),301,'selection stays inside the display limit');
  await run(()=>document.querySelector('#set-test').onclick());
  const tested=await latest('模型测试成功');
  assert.ok(tested.taskId);
  assert.equal(tested.output,'Local reply');
  assert.equal((await rows()).filter(row=>row.taskId===tested.taskId).length,1);
  assert.equal(tested.model,'zeta-local');
  assert.match(await run(()=>document.querySelector('#set-reply').textContent),/Local reply/);
  assert.deepEqual(requests,[{method:'GET',path:'/v1/models',key:false,route:ids[0]},
    {method:'POST',path:'/v1/chat/completions',key:false,route:ids[0]}]);
  await click('[data-header-remove]');

  // M08 uses the real IPC catalog, then rebuilds and filters the bounded select.
  await edit('#set-base',origin+'/large/v1');
  assert.match(await connect(),/10001/);
  await edit('#model-filter','writer-10000');await edit('#set-model','writer-10000','change');
  assert.deepEqual(await run(()=>[
    document.querySelector('#set-model').value,NIJANModel.load().model,NIJANModel.capabilities().context,
    document.querySelector('#set-model').options.length,
  ]),['writer-10000','writer-10000',64000,301]);
  await edit('#model-filter','writer-10000');
  assert.deepEqual(await run(()=>Array.from(document.querySelector('#set-model').options,o=>o.value)),['','writer-10000']);
  await edit('#model-filter','writer-9999');await edit('#set-model','writer-9999','change');
  await edit('#model-filter','writer-10000');
  assert.equal(await run(()=>document.querySelector('#set-model').options[1].value),'writer-10000');

  // M04 and M07 exercise the panel all the way to the HTTP request body and rendered reply.
  await edit('#set-reasoning','high','change');
  await choose('cohere');
  assert.deepEqual(await run(()=>[document.querySelector('#set-reasoning').value,
    ...Array.from(document.querySelectorAll('#set-reasoning option:not(:disabled)'),o=>o.value)]),['auto','auto','none']);
  await edit('#set-base',origin+'/v2');await edit('#set-key','qa-cohere');
  await edit('#model-id','command-a-reasoning-08-2025');
  await edit('#set-reasoning','none','change');
  await run(()=>document.querySelector('#set-test').onclick());
  assert.equal(cohereRequests.length,1);
  assert.deepEqual(cohereRequests[0].thinking,{type:'disabled'});
  assert.equal(cohereRequests[0].model,'command-a-reasoning-08-2025');
  const cohere=await run(()=>[document.querySelector('#set-reply').textContent,NIJANModel.history().at(-1).reasoning]);
  assert.match(cohere[0],/Public reply/);assert.doesNotMatch(cohere[0],/Private note/);assert.equal(cohere[1],'Private note');
  await edit('#set-key','');await choose('ollama');
  assert.ok(await run(()=>!document.querySelector('#set-reasoning option[value=high]').disabled));

  // M09 a stale success or rejection must not affect a newer in-flight test.
  // Deliberately use a transport that ignores abort to exercise the generation guard too.
  const races=await run(async origin=>{
    const original=NIJANModel.testMessage, pending=[];
    const button=document.querySelector('#set-test'), reply=document.querySelector('#set-reply');
    NIJANModel.testMessage=(_text,{signal})=>new Promise((resolve,reject)=>pending.push({signal,resolve,reject}));
    try {
      const observations=[];
      for(const [id,value,event] of [['set-provider','lmstudio','change'],['set-base',origin+'/v1','input'],['model-id','next-writer','input']]){
        const old=button.onclick(), stale=pending.at(-1);
        const field=document.getElementById(id);
        field.value=value;field.dispatchEvent(new Event(event,{bubbles:true}));
        const reset=stale.signal.aborted && !button.disabled && !reply.textContent;
        const next=button.onclick(), active=pending.at(-1), waiting=reply.textContent;
        if (id==='set-base') stale.reject(new Error('stale error'));else stale.resolve('stale reply');
        await old;
        const isolated=button.disabled && reply.textContent===waiting && !active.signal.aborted;
        active.resolve('fresh reply');await next;
        observations.push([reset,isolated,!button.disabled && reply.textContent.includes('fresh reply')]);
      }
      return observations;
    } finally { NIJANModel.testMessage=original; }
  },origin);
  assert.deepEqual(races,Array.from({length:3},()=>[true,true,true]));
  assert.ok(!(await rows()).some(row=>/stale reply|stale error/.test(row.detail)));
  console.log('M04/M07 Cohere wire and reply, M08 live model 10001, M09 provider/address/model cancellation passed.');
  await run(()=>document.querySelector('#set-close').onclick());
  assert.ok(await run(async()=>{
    await NIJANModel.flushCredentials();
    return !NIJANModel.load().customHeaders.length && !JSON.stringify([localStorage,sessionStorage]).includes('offline-proxy-only');
  }));
  console.log('Provider groups, protected Vertex credentials, specialized fields, keyless loopback IPC, complete catalogs and test receipts passed.');

  // A saved pre-upgrade effort must not break reference estimates or prevent
  // the workbench from binding its edit controls.
  const legacy=await run(async()=>{
    NIJANModel.save({providerId:'cohere',model:'command-a-reasoning-08-2025',key:'legacy-fixture',reasoningEffort:'high'});
    await NIJANModel.flushCredentials();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Guide',description:'Hello'}];
    lib.worldBooks=[{id:0,name:'Port',entries:[{id:0,content:'Harbor',comment:'Harbor',keys:['Harbor']}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    NIJANStudio.openFor({kind:'character',cardId:'0',referenceBookId:0,fields:['description']});
    if(!document.querySelector('[data-precise-editor][open]') || document.querySelector('[data-pair-card]').value!=='0')throw Error('Missing targeted editor');
    const field=document.querySelector('#ai-instruction');
    field.value='Harbor';field.dispatchEvent(new Event('input',{bubbles:true}));
    NIJANStudio.flushPersist();
    const context=NIJANStudio.editContext('Harbor');
    const result=[context.reference.book.entries.length,NIJANModel.load().reasoningEffort,
      JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).instruction];
    NIJANModel.save({providerId:'ollama',key:'',reasoningEffort:'auto'});await NIJANModel.flushCredentials();
    return result;
  });
  assert.deepEqual(legacy,[1,'high','Harbor']);

  const dir=await fs.mkdtemp(path.join(await fs.realpath(sandbox),'qa-tavern-'));
  const profile=path.join(dir,'data','reader'), settingsFile=path.join(profile,'settings.json');
  for (const folder of ['characters','QuickReplies','worlds','OpenAI Settings'])
    await fs.mkdir(path.join(profile,folder),{recursive:true});
  await fs.writeFile(settingsFile,'{}');
  await run(async folder=>{
    const lib=TAStore.emptyLibrary(), canvas=document.createElement('canvas');
    canvas.width=canvas.height=2;
    lib.assets=[{id:0,kind:'expression',name:'calm.png',mime:'image/png',dataUrl:canvas.toDataURL()}];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',description:'A guide.',expressionAssetIds:['0']}];
    lib.quickReplySets=[{id:0,name:'设置',workSource:{characterId:'0'},replies:[{id:0,label:'Call',message:'Ring twice.'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAThemeSTPanel.remember({path:folder,user:'reader'});
  },dir);
  await win.loadFile(path.join(__dirname,'..','characters.html'));
  await waitForWorkbench(run,'characters');
  await click('[data-act=view-edit]');await click('#st-bundle > summary');
  await click('#st-bundle [data-sync-expressions]');await click('#st-bundle [data-bind-quick-replies]');
  async function download(selector,name,event) {
    const dest=path.join(sandbox,name);
    let timeout;
    const done=new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(Error('Download timed out '+name)),8000);
      win.webContents.session.once('will-download',(_event,item)=>{
        item.setSavePath(dest);
        item.once('done',(_e,state)=>state==='completed'?resolve(item.getFilename()):reject(Error('Download '+state)));
      });
    });
    try {await click(selector);assert.equal(await done,name);} finally {clearTimeout(timeout);}
    await wait(key=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)||'[]').some(row=>row.event===key),'download receipt',event);
    const exported=await latest(event);
    assert.equal(exported.title,name);
    assert.ok(exported.detail.includes(name) && exported.detail.includes('快捷回复'));
    assert.equal((await rows()).filter(row=>row.title===name).length,1,'one transfer receipt per download');
    return fs.readFile(dest);
  }
  for (const selector of ['[data-st-pack]','[data-zip]']) {
    const before=(await rows()).filter(row=>row.event==='已取消下载酒馆资源包。').length;
    win.webContents.session.once('will-download',(_event,item)=>{item.setSavePath(path.join(sandbox,'cancelled-export'));item.cancel();});
    await click('#st-bundle '+selector);
    await wait(n=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)||'[]')
      .filter(row=>row.event==='已取消下载酒馆资源包。').length>n,'cancelled download',before);
    await latest('已取消下载酒馆资源包。','warning');
    assert.equal((await rows()).filter(row=>row.title?.startsWith('Mara.')).length,0,'no export receipt on cancellation');
  }
  const pack=await download('#st-bundle [data-st-pack]','Mara.quilvori-st.json','酒馆单文件包已导出');
  assert.deepEqual(JSON.parse(pack).quickReplyBindings.sets,['设置']);
  const zip=await download('#st-bundle [data-zip]','Mara.zip','酒馆 ZIP 已导出');
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  const idle=kind=>wait(k=>{
    const dialog=document.querySelector('#st-sync'), status=dialog?.querySelector('[data-st-sync=status]');
    return dialog?.getAttribute('aria-busy')==='false' && (!k || status?.dataset.kind===k);
  },'sync '+(kind||'ready'),kind);
  const sync=async(action,kind)=>{await click('#st-sync [data-st-sync="'+action+'"]');await idle(kind);};
  await click('#st-bundle [data-install]');await idle();
  await fs.writeFile(settingsFile,'{"manual":true}');
  await sync('apply','error');
  await latest('酒馆同步失败','error');
  await sync('refresh');await sync('apply','success');
  const applied=await latest('酒馆同步成功');
  for (const text of ['reader','Mara','calm','设置','settings.json']) assert.ok(applied.detail.includes(text),text);
  assert.ok(applied.syncRevision);
  assert.ok(await run(()=>document.querySelector('#st-sync .toast-success')?.getClientRects().length));
  const installed=await fs.readFile(settingsFile);
  await fs.writeFile(settingsFile,'{"manual":false}');
  await sync('rollback','error');
  const failed=await latest('酒馆回滚失败','error');
  assert.ok(failed.detail.includes('settings.json'));
  assert.equal(await fs.readFile(settingsFile,'utf8'),'{"manual":false}');
  await fs.writeFile(settingsFile,installed);
  await sync('refresh');await sync('rollback','success');
  const rolledBack=await latest('酒馆回滚成功');
  assert.ok(rolledBack.detail.includes('Mara') && rolledBack.detail.includes('设置') && rolledBack.detail.includes('reader'));
  assert.equal(rolledBack.detail.split('酒馆用户 · reader').length,2,'do not repeat profile details on rollback');
  assert.ok(rolledBack.detail.includes('文件新增 3、更新 1，设置项新增 4、更新 0。'));
  assert.ok(rolledBack.detail.includes('表情设置 2 项，快捷回复绑定 1 项。'));
  assert.equal(await fs.readFile(settingsFile,'utf8'),'{"manual":true}');
  await click('#st-sync [data-st-sync=close]');
  await run(id=>TASystemMessagePanel.open(id),rolledBack.id);
  assert.ok(await run(()=>document.querySelector('[data-expanded=true] [data-message-text][data-no-translate]')?.textContent.includes('Mara')));
  await layout('[data-expanded=true] [data-message-text]','.qv-message-center,.qv-message-list,.qv-message-card');
  assert.deepEqual(network,[]);
  assert.deepEqual(browserRequests,[]);
  console.log('Pack and ZIP downloads, real sync and rollback, stale writes, receipts and 430px / 1280px layouts passed.');
  server.close();app.exit(0);
}).catch(error=>{server.close();console.error(error);app.exit(1);});
