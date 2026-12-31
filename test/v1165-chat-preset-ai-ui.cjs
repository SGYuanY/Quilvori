/* Shipped controls, isolated IndexedDB and an actual loopback chat endpoint. */
'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const profile=process.env.QUILVORI_TEST_PROFILE;
assert.ok(profile && path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('quilvori-ui-'));
app.setPath('userData',profile);
const external=[],errors=[],requests=[],answers=[];
const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Private-Network','true');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  requests.push({url:req.url,body:Buffer.concat(chunks).toString()});
  const answer=answers.shift();
  if(!answer){res.writeHead(500);return res.end();}
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]}));
});
app.whenReady().then(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const isolated=session.fromPartition('persist:preset-check');
  isolated.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url) && new URL(url).origin!==origin;
    if(outside)external.push(url);
    done({cancel:outside});
  });
  const win=new BrowserWindow({show:false,width:1100,height:900,webPreferences:{session:isolated,
    nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const act=async key=>{
    await run(name=>{
      const button=document.querySelector('[data-cp="'+name+'"]');
      if(!button?.getClientRects().length || button.disabled || button.closest('[inert]'))throw Error('Unavailable '+name);
      button.click();
    },key);
    await poll(()=>run(()=>!document.querySelector('dialog[aria-busy=true]')),'action '+key);
  };
  const state=()=>run(async()=>({documents:TAUI.state.lib.chatPresets,revision:TALibraryDB.revision(),
    history:(await TAChatPresetHistory.read()).snapshots}));
  await win.loadFile(path.join(__dirname,'..','prompts.html'));
  await waitForWorkbench(run,'prompts');
  await run(async origin=>{
    await NIJANModel.ready;
    NIJANModel.save({providerId:'custom',protocol:'chat',useDesktopProxy:false,baseUrl:origin+'/v1',model:'loopback',
      key:'offline-only',reasoningEffort:'none',contextWindow:0});
    await NIJANModel.flushCredentials();
    const lib=TAStore.emptyLibrary(),doc=TAChatPresets.createDefaultChatPreset('Zero');
    doc.prompts=[{identifier:0,name:'Harbor',content:'Wait for high tide.',role:'user'},
      {identifier:'00',name:'Other',content:'DISABLED_BODY',enabled:false},
      {identifier:'BACKUP_ID',name:'Private backup',content:'Wait for high tide.'},
      {identifier:'HIDDEN_ID',name:'Not shared',content:'PRIVATE_BODY'}];
    doc.prompt_order=[{character_id:0,order:doc.prompts.map(({identifier})=>({identifier}))}];
    Object.assign(doc.meta,{activeScopeId:0,noSendIdentifiers:['HIDDEN_ID','BACKUP_ID']});
    doc.rawParams.extensions={vendor:'NOT_FOR_WIRE'};
    lib.chatPresets.push(doc);
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.renderStage();
    document.querySelector('[data-prompts-tab=native]').click();
    document.querySelector('[data-cp-open]').click();
  },origin);
  const initial=await state(),reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  const finding={severity:'high',category:'order',title:'Timing',detail:'Verify sequencing.',
    suggestion:'Check the tide.',identifiers:['#0'],evidenceStatus:'observed',evidence:'Wait for high tide.'};
  const labels=new Set();
  for(const [index,lang] of ['en','ja','ru','ko','th','zh'].entries()){
    const partial=index%2===1;
    win.setContentSize(partial?390:1220,900);
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await act('structure');await act('diagnose');
    const preview=await run(()=>{
      const area=document.querySelector('[data-cp-budget]');
      return {text:area?.textContent,status:area?.dataset.cpBudget,notice:document.querySelector('.cp-message').textContent,
        button:document.querySelector('[data-cp=diagnose]').textContent,expected:TAUI.t('AI 体检诊断'),
        motion:matchMedia('(prefers-reduced-motion: reduce)').matches};
    });
    assert.equal(preview.status,'uncertain',JSON.stringify(preview));
    assert.match(preview.text,/6144/);assert.match(preview.text,/14336/);
    assert.equal(preview.button,preview.expected);labels.add(preview.button);
    if(reduced)assert.ok(preview.motion);
    if(lang!=='zh')assert.doesNotMatch(preview.text,/作用域|诊断|窗口|安全余量/);
    assert.equal(requests.length,index,'preflight must not dispatch');
    const findings=[{...finding,severity:'low',identifiers:['00']},finding];
    if(partial)findings.push({...finding,title:'BAD_ROW',identifiers:['HIDDEN_ID']});
    findings.push({...finding,severity:'low',title:'No quote',evidence:[null,'','   '][index%3]});
    answers.push({summary:'Read-only <b>report</b>',findings});
    await act('request-diagnose');
    const report=await run(async()=>{
      await document.fonts.ready;
      const area=document.querySelector('[data-cp-diagnosis]');
      const noQuote=area?.querySelector('[data-cp-severity=low] article:last-child');
      return {text:area?.textContent,notice:document.querySelector('.cp-message').textContent,
        noQuote:noQuote?.textContent.includes('No quote') && noQuote.textContent.includes(TAUI.t('待核实')) && !noQuote.querySelector('pre'),
        summary:area?.querySelector('strong[data-no-translate]')?.textContent,
        levels:[...document.querySelectorAll('[data-cp-severity]')].map(node=>node.dataset.cpSeverity),
        omitted:area?.querySelector('[data-cp-omitted]')?.dataset.cpOmitted,
        verified:area?.textContent.includes(TAUI.t('已核对原文')),unverified:area?.textContent.includes(TAUI.t('待核实')),
        fits:[...document.querySelectorAll('.cp-body,.cp-dialog,[data-cp-diagnosis],article.cp-detail')]
          .every(node=>node.scrollWidth<=node.clientWidth+1),
        history:NIJANModel.history(),status:NIJANModel.history().at(-1)?.status};
    });
    assert.equal(report.summary,'Read-only <b>report</b>',report.notice);
    assert.deepEqual(report.levels,['high','low']);assert.ok(report.verified && report.unverified);
    assert.ok(report.noQuote,lang+' keeps the unverified finding without an empty quotation');
    assert.equal(report.omitted,partial?'2':undefined);assert.equal(report.status,partial?'partial':'validated');
    assert.ok(report.fits,lang+' overflow');
    assert.doesNotMatch(JSON.stringify(report),/BAD_ROW|PRIVATE_BODY|HIDDEN_ID/);
    assert.equal(requests.length,index+1);
    assert.equal(requests[index].url,'/v1/chat/completions');
    assert.doesNotMatch(requests[index].body,/PRIVATE_BODY|HIDDEN_ID|NOT_FOR_WIRE|DISABLED_BODY/);
    assert.doesNotMatch(requests[index].body,/BACKUP_ID|Private backup/);
    assert.equal(requests[index].body.split('Wait for high tide.').length-1,1);
    assert.match(requests[index].body,/Wait for high tide/);
    await act('locate-finding');
    assert.equal(await run(()=>document.querySelector('[data-cp-block][aria-pressed=true]').dataset.cpBlock),'0');
    assert.deepEqual(await state(),initial);
  }
  assert.equal(labels.size,6);
  await run(()=>NIJANModel.save({contextWindow:2048}));
  await act('structure');await act('diagnose');
  assert.ok(await run(()=>document.querySelector('[data-cp-budget=pause] [data-cp=request-diagnose]').disabled));
  assert.match(await run(()=>document.querySelector('[data-cp-budget]').textContent),/超过可用空间/);
  await act('close');
  await run(()=>NIJANModel.save({contextWindow:64000}));
  await act('structure');await act('diagnose');
  await run(()=>NIJANModel.save({model:'changed-after-preview'}));
  await act('request-diagnose');
  assert.equal(await run(()=>document.querySelector('.cp-message').textContent===TAUI.t('chatPreset.stale')),true);
  await act('close');
  assert.equal(requests.length,6);assert.deepEqual(await state(),initial);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Six locales, preflight, stale profile, grouping, partial results and navigation passed.',
    '6 loopback POSTs, 0 library changes, 0 external requests, 0 console/CSP errors. Reduced motion',reduced);
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error);server.close();app.exit(1);});
