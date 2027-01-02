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
  if(typeof answer==='function')return answer(req,res,JSON.parse(requests.at(-1).body));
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
    if(['architect','organize','prescribe','revise'].includes(key)){
      await act('ai-hub');
      if(key==='architect' && await run(()=>!!document.querySelector('[data-cp-dialog=architect]')))return;
    }
    if(key==='undo')await act('more-tools');
    if(key==='close' && await run(()=>!!document.querySelector('.cp-ai-drawer')))key='ai-close';
    await run(name=>{
      const button=document.querySelector('[data-cp="'+name+'"]');
      if(!button?.getClientRects().length || button.disabled || button.closest('[inert]'))throw Error('Unavailable '+name);
      button.click();
    },key);
    await poll(()=>run(()=>!document.querySelector('.cp-dialog[aria-busy=true]')),'action '+key);
  };
  const discardPending=async()=>{
    assert.ok(await run(()=>TAChatPresetAIPanel.hasPendingProposal() && !!document.querySelector('[data-cp-proposal-banner]')));
    await act('close');
    await poll(()=>run(()=>!!document.querySelector('#modal-root [data-act=discard]')),'explicit proposal discard');
    await run(()=>document.querySelector('#modal-root [data-act=discard]').click());
    await poll(()=>run(()=>!TAChatPresetAIPanel.hasPendingProposal() && !document.querySelector('.cp-ai-drawer')),'proposal closed');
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
    TAUI.openAddress('prompts.html');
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
        button:document.querySelector('[data-cp=inspect-diagnose]').textContent,expected:TAUI.t('AI 体检诊断'),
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
  const field=(key,value)=>run((key,value)=>{
    const node=document.querySelector('[data-cp-field="'+key+'"]');
    if(!node || node.disabled)throw Error('Missing field '+key);
    node.value=value;
    node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },key,value);
  const toggle=(key,index=0)=>run((key,index)=>{
    const node=document.querySelectorAll('.cp-dialog [data-cp-field="'+key+'"]')[index];
    if(!node || node.disabled)throw Error('Missing choice '+key);
    node.click();
  },key,index);
  const message=()=>run(()=>document.querySelector('.cp-dialog .cp-message')?.textContent);
  async function layout(label){
    const overflow=await run(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('html,.cp-native,.cp-hero,.cp-toolbar-split,.cp-ai-drawer,.cp-scope-bar,.cp-dialog,.cp-body,.cp-dialog-foot,.cp-grid,.cp-actions,.cp-source,[data-cp-proposal],.cp-compare-bar,.cp-sampling-pair,[data-ab-reply],[data-ab-messages]')]
        .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
        .map(el=>[el.className,el.clientWidth,el.scrollWidth]);
    });
    assert.deepEqual(overflow,[],label+' overflow '+JSON.stringify(overflow));
  }
  const original=initial.documents[0],markers=await run(()=>[...TAChatPresets.SYSTEM_MARKER_IDS]);
  const plan={name:'A new harbor',summary:'A coastal mystery',blocks:[
    {name:'Voice',role:'system',content:'Keep to one point of view.',placement:'main'},
    {name:'Discard me',role:'user',content:'Omit this rule.',placement:'before_world'},
    {name:'Echo',role:'assistant',content:'Echo a concrete clue.',placement:'at_depth',depth:'3',order:'42'}],
    samplingHint:{temperature:'0.74',top_p:0.92,note:'Try a lower temperature.'}};
  const arrangement={mode:'organize_ui',summary:'Two switches',groups:[
    {name:'Voice',members:['#0'],exclusive:true},{name:'Skip group',members:['00']},
    {name:'BAD_ROW',members:['HIDDEN_ID']}],presets:[
    {name:'First',enable:['0'],disable:[]},{name:'Skip mode',enable:['00'],disable:[]}],toggleableIdentifiers:[0,'00']};
  const labelsByTask={architect:new Set(),organize:new Set()};
  await run(()=>NIJANModel.flushCredentials());
  await field('name','Unsaved');await act('ai-hub');
  assert.ok(await run(()=>!document.querySelector('dialog[open],.cp-ai-drawer') && !document.querySelector('[data-cp=save]').disabled));
  await act('discard');
  await act('back-shelf');await act('architect');
  await act('wizard-next');
  assert.equal(await run(()=>document.querySelector('.cp-wizard').dataset.step),'1');
  assert.equal(await run(()=>document.querySelector('[data-cp=request-architect]')===null),true);
  await act('close');
  await run(()=>document.querySelector('[data-cp-open]').click());
  assert.equal(requests.length,6);
  const api=win.webContents.debugger;
  api.attach('1.3');
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await poll(()=>run(width=>innerWidth===width,width),'viewport '+width);
    for(const lang of ['en','ja','ru','ko','th','zh']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      const before=await state(),start=requests.length,tag=lang+' '+width;
      await act('organize');
      await field('organize-instruction','Prefer named modes');
      await act('inspect-organize');
      const scope=await run(()=>document.querySelector('[data-cp-budget]')?.textContent);
      assert.ok(scope?.includes('6144'),await message());
      assert.equal(requests.length,start);
      labelsByTask.organize.add(await run(()=>document.querySelector('.cp-ai-drawer h2').textContent));
      await layout(tag+' organize budget');
      answers.push(arrangement);await act('request-organize');
      const report=await run(()=>({text:document.querySelector('[data-cp-proposal=organize]')?.textContent,
        omitted:document.querySelector('[data-cp-omitted]')?.dataset.cpOmitted,
        status:NIJANModel.history().at(-1).status}));
      assert.equal(report.status,'partial',await message());assert.equal(report.omitted,'2');
      assert.match(report.text,/Two switches/);assert.doesNotMatch(report.text,/BAD_ROW|HIDDEN_ID/);
      assert.equal(requests.length,start+1);
      assert.doesNotMatch(requests.at(-1).body,/HIDDEN_ID|PRIVATE_BODY|BACKUP_ID|Private backup|NOT_FOR_WIRE/);
      assert.match(requests.at(-1).body,/Prefer named modes/);
      await toggle('organize-group',1);await toggle('organize-preset',1);await toggle('organize-toggle',1);
      await toggle('organize-toggle',0);
      assert.ok(await run(()=>document.querySelector('[data-cp=apply-organize]').disabled));
      await toggle('organize-toggle',0);
      assert.ok(await run(()=>!document.querySelector('[data-cp=apply-organize]').disabled));
      await layout(tag+' organize proposal');
      assert.deepEqual(await state(),before);
      if(lang==='zh'){
        await act('apply-organize');
        const next=await state(),changed=next.documents.find(d=>d.id===original.id);
        assert.equal(next.revision,before.revision+1);assert.equal(next.history.length,before.history.length+1);
        for(const key of ['prompts','prompt_order'])assert.equal(JSON.stringify(changed[key]),JSON.stringify(original[key]));
        const config=changed.rawParams.extensions.quilvori_preset_ui.scopes[0];
        assert.deepEqual(config.groups.map(g=>g.name),['Voice']);assert.match(config.groups[0].id,/^group_/);
        assert.deepEqual(config.presets.map(p=>p.name),['First']);assert.match(config.presets[0].id,/^mode_/);
        assert.deepEqual(config.toggleableIdentifiers,[0]);assert.equal(changed.rawParams.extensions.vendor,'NOT_FOR_WIRE');
        await act('undo');
        await poll(()=>run(()=>!TAUI.state.lib.chatPresets.find(d=>d.name==='Zero').rawParams.extensions.quilvori_preset_ui),'undo organizer');
        assert.deepEqual((await state()).documents,before.documents);
      }else await discardPending();

      const base=await state(),slot=width===1440;
      await act('architect');
      labelsByTask.architect.add(await run(()=>document.querySelector('.cp-ai-drawer h2').textContent));
      assert.equal(await run(()=>document.querySelector('[data-cp-field=private-slot]').checked),false);
      await field('brief-genre','Coastal mystery');
      await act('wizard-next');await act('wizard-next');
      if(slot)await toggle('private-slot');
      await field('detail-level',slot?'detailed':'concise');
      await act('inspect-architect');
      const budget=await run(()=>document.querySelector('[data-cp-budget]')?.textContent);
      assert.ok(budget?.includes(slot?'12288':'4096'),await message());
      if(lang!=='zh')assert.doesNotMatch(budget+' '+scope,/需求表单|候选规则|分组与档位|可送模/);
      await layout(tag+' architect budget');
      assert.equal(requests.length,start+1);
      answers.push(plan);await act('request-architect');
      assert.equal(requests.length,start+2);
      const wire=JSON.parse(requests.at(-1).body);
      assert.deepEqual(JSON.parse(wire.messages.at(-1).content),{brief:{genre:'Coastal mystery',ruleLanguage:'en_strong',targetModelFamily:'general',lengthFeel:'adaptive',
        detailLevel:slot?'detailed':'concise'}});
      assert.doesNotMatch(requests.at(-1).body,/includePrivateSlot|applySamplingHint|HIDDEN_ID|PRIVATE_BODY|NOT_FOR_WIRE/);
      assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=architect-block]').length),3,await message());
      await toggle('architect-block',1);
      assert.equal(await run(()=>document.querySelector('[data-cp-field=apply-sampling]').checked),false);
      if(slot)await toggle('apply-sampling');
      await layout(tag+' architect proposal');assert.deepEqual(await state(),base);
      if(lang==='zh'){
        await act('apply-architect');
        const saved=await state(),doc=saved.documents[0];
        assert.equal(saved.revision,base.revision+1);assert.equal(saved.documents.length,base.documents.length+1);
        assert.deepEqual(saved.documents.slice(1),base.documents);
        assert.equal(await run(()=>document.querySelector('[data-cp-field=library]').value),doc.id);
        assert.equal(doc.name,plan.name);assert.equal(doc.meta.activeScopeId,100001);
        assert.deepEqual(doc.prompts.filter(p=>p.marker).map(p=>p.identifier),markers);
        assert.deepEqual(doc.prompts.filter(p=>!p.marker && p.content).map(p=>p.name),['Voice','Echo']);
        assert.ok(doc.prompts.filter(p=>!p.marker).every(p=>p.identifier.startsWith('prompt_')));
        assert.equal(doc.meta.noSendIdentifiers.length,slot?1:0);
        if(slot){
          assert.equal(doc.prompts[0].content,'');
          assert.equal(doc.meta.noSendIdentifiers[0],doc.prompt_order[0].order[0].identifier);
        }
        assert.equal(doc.rawParams.temperature,slot?0.74:1);
        await field('library',original.id);
      }else await discardPending();
    }
  }
  for(const labels of Object.values(labelsByTask))assert.equal(labels.size,6);
  assert.equal(requests.length,30);assert.deepEqual(answers,[]);
  // An old mode may outlive its toggle permissions. Preflight must point
  // back to manual configuration, with no request, preview or library edit.
  await run(async id=>{
    const lib=structuredClone(TAUI.state.lib),doc=lib.chatPresets.find(p=>p.id===id);
    doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[{scopeId:0,groups:[],toggleableIdentifiers:[],
      presets:[{id:0,name:'Old mode',enable:['0'],disable:[]}]}]};
    await TAUI.commitLibrary(lib);TAUI.renderStage();
  },original.id);
  const unrepaired=await state();
  for(const lang of ['en','ja','ru','ko','th','zh']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await act('organize');await act('inspect-organize');
    const notice=await message();
    assert.ok(notice.includes(await run(()=>TAUI.t('chatPreset.notAllowed'))),notice);
    assert.ok(notice.includes(await run(()=>TAUI.t('分组与档位配置'))),notice);
    assert.ok(await run(()=>!document.querySelector('[data-cp=request-organize],[data-cp-budget]')));
    await layout(lang+' repair shortcuts');await act('close');
  }
  assert.deepEqual(await state(),unrepaired);assert.equal(requests.length,30);
  await run(async id=>{
    const lib=structuredClone(TAUI.state.lib);
    const doc=lib.chatPresets.find(p=>p.id===id);
    doc.rawParams.extensions.quilvori_preset_ui={version:77};
    await TAUI.commitLibrary(lib);TAUI.renderStage();
  },original.id);
  await act('ai-hub');
  assert.ok(await run(()=>document.querySelector('[data-cp=organize]').disabled));
  await act('ai-close');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await run(async id=>{
    const lib=structuredClone(TAUI.state.lib),doc=lib.chatPresets.find(p=>p.id===id);
    doc.prompts.push({identifier:'empty',name:'Blank',content:' '},{identifier:'later',content:'Not listed'},
      {identifier:'chatHistory',marker:true},{identifier:'bar',name:'=== Title ===',content:''},
      {identifier:'locked',content:'Fixed'});
    doc.meta.lockedIdentifiers=['locked'];
    doc.prompt_order[0].order.push({identifier:'empty'},{identifier:'0',enabled:false},{identifier:'locked'});
    doc.prompt_order.push({character_id:'00',order:[{identifier:'0',enabled:false},{identifier:'prior-missing'}]});
    doc.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[{scopeId:'0',toggleableIdentifiers:[0],
      groups:[{id:0,name:'Group',members:['0']}],presets:[{id:'00',name:'Default',enable:[0],disable:[]}]},
      {scopeId:'00',toggleableIdentifiers:['prior-missing'],groups:[],presets:[],extra:'keep'}]};
    await TAUI.commitLibrary(lib);TAUI.renderStage();
    NIJANModel.save({contextWindow:0});await NIJANModel.flushCredentials();
  },original.id);
  const active=s=>s.documents.find(d=>d.id===original.id);
  const locales=['en','ja','ru','ko','th','zh'],modeLabels=new Set();
  const choose=mode=>field('revise-mode',mode);
  const noSend=()=>run(()=>!document.querySelector('[data-cp=request-revise]'));
  const revisionWire=()=>JSON.parse(JSON.parse(requests.at(-1).body).messages.at(-1).content);
  const undo=async before=>{
    await act('undo');
    await poll(()=>run(doc=>JSON.stringify(TAUI.state.lib.chatPresets.find(d=>d.id===doc.id))===JSON.stringify(doc),
      active(before)),'undo revision');
    assert.deepEqual((await state()).documents,before.documents);
  };
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await poll(()=>run(width=>innerWidth===width,width),'revision viewport '+width);
    for(const [index,lang] of locales.entries()){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
      const before=await state(),start=requests.length,tag=lang+' '+width;
      const mode=['slim','positive','sharpen','adapt_style','custom','slim'][index];
      await act('revise');
      const options=await run(()=>[...document.querySelector('[data-cp-field=revise-mode]').options].map(o=>o.text));
      assert.equal(new Set(options).size,6);modeLabels.add(options.join('/'));
      await toggle('revise-id',0);await toggle('revise-id',1);
      await act('inspect-revise');assert.ok(await noSend(),'custom requires instructions');
      await choose('adapt_style');await act('inspect-revise');
      assert.ok(await noSend(),'style or instructions required');
      assert.ok(await run(()=>document.querySelector('[data-cp-field=style-target]').getClientRects().length));
      await field('style-target','Noir');await choose(mode);
      assert.equal(await run(()=>!!document.querySelector('[data-cp-field=style-target]').getClientRects().length),mode==='adapt_style');
      await field('instruction','Short and clear');
      await act('inspect-revise');
      assert.ok(await run(()=>document.querySelector('[data-cp-budget=uncertain]')?.textContent.includes('4096')),await message());
      if(lang==='en' && width===390){
        await run(()=>NIJANModel.save({model:'rechecked-before-revision'}));
        await act('request-revise');
        assert.equal(await message(),await run(()=>TAUI.t('chatPreset.stale')));
        await run(()=>NIJANModel.flushCredentials());
        await act('inspect-revise');
      }
      await layout(tag+' rewrite preflight');
      assert.equal(requests.length,start);
      answers.push({mode,summary:'Tighter',changes:[{identifier:'#0',content:'Wait.',rationale:'Shorter'},
        {identifier:'HIDDEN_ID',content:'BAD_ROW'},{identifier:'00',content:'Not adopted'}]});
      await act('request-revise');
      const report=await run(()=>({text:document.querySelector('[data-cp-proposal=revise]')?.textContent,
        size:document.querySelector('[data-cp-size="0"]')?.textContent,
        diffs:document.querySelectorAll('[data-cp-proposal=revise] .cp-diff pre[data-no-translate]').length,
        omitted:document.querySelector('[data-cp-omitted]')?.dataset.cpOmitted,
        shared:document.querySelector('[data-cp-impact="0"]')?.textContent,status:NIJANModel.history().at(-1).status}));
      assert.equal(report.status,'partial',await message());assert.equal(report.omitted,'1');
      assert.match(report.size,/19 → 5.*-73\.7%/);assert.match(report.shared,/00/);assert.equal(report.diffs,4);
      assert.doesNotMatch(report.text,/BAD_ROW|PRIVATE_BODY|HIDDEN_ID/);
      assert.equal(requests.length,start+1);
      const wire=revisionWire();
      assert.equal(wire.mode,mode);assert.deepEqual(wire.targets.map(p=>p.identifier),[0,'00']);
      assert.equal(wire.styleTarget,mode==='adapt_style'?'Noir':undefined);
      await toggle('revise-change',1);await toggle('revise-change',0);
      assert.ok(await run(()=>document.querySelector('[data-cp=apply-revise]').disabled));
      await toggle('revise-change',0);await layout(tag+' rewrite preview');
      assert.deepEqual(await state(),before);
      if(lang==='zh'){
        await act('apply-revise');
        const saved=await state(),next=active(saved);
        assert.equal(saved.revision,before.revision+1);assert.equal(next.prompts[0].content,'Wait.');
        assert.deepEqual(next.prompts.slice(1),active(before).prompts.slice(1));
        assert.deepEqual(next.prompt_order,active(before).prompt_order);
        await undo(before);
      }else await discardPending();

      const prior=await state();
      await act('revise');await toggle('revise-id',0);await toggle('revise-id',1);
      await toggle('revise-id',4);await toggle('revise-id',5);
      await choose('split');
      const choices=await run(()=>[...document.querySelectorAll('[data-cp-field=revise-id]')].map(
        node=>({checked:node.checked,disabled:node.disabled,type:node.type})));
      assert.deepEqual(choices.map(o=>o.disabled),[false,false,true,true,true,true,true,true,true]);
      assert.equal(choices.filter(o=>o.checked).length,1);assert.ok(choices[0].checked);
      assert.ok(choices.every(o=>o.type==='radio'));
      await toggle('revise-id',1);await toggle('revise-id',0);
      await act('inspect-revise');assert.ok(!await noSend(),await message());
      await choose('sharpen');assert.ok(await noSend(),'mode change invalidates preflight');
      await choose('split');await act('inspect-revise');
      assert.equal(requests.length,start+1);await layout(tag+' split preflight');
      const parts=[{name:'Look',role:'user',content:'Watch the harbor.'},{name:'Hold',role:'user',content:'Wait for the tide.'}];
      answers.push({mode:'split',target:'#0',parts});await act('request-revise');
      assert.equal(requests.length,start+2);
      assert.deepEqual(revisionWire().targets.map(p=>p.identifier),[0]);
      assert.equal(revisionWire().targets[0].sharedScopeCount,1);
      assert.doesNotMatch(JSON.stringify(requests.slice(start)),/PRIVATE_BODY|HIDDEN_ID|BACKUP_ID|Private backup|NOT_FOR_WIRE/);
      const preview=await run(()=>({parts:[...document.querySelectorAll('[data-cp-part] pre[data-no-translate]')].map(n=>n.textContent),
        shared:document.querySelector('[data-cp-shared-split]')?.textContent,
        reference:document.querySelector('[data-cp-field=references]')?.value,
        unrelated:document.querySelector('[data-cp-proposal=revise]')?.textContent.includes('prior-missing')}));
      assert.deepEqual(preview.parts,parts.map(p=>p.content),await message());
      assert.equal(preview.unrelated,false,'only review shortcuts in the split scope');
      assert.match(preview.shared,/00/);assert.equal(preview.reference,'');
      await layout(tag+' split preview');assert.deepEqual(await state(),prior);
      if(lang==='zh'){
        await act('apply-revise');assert.deepEqual(await state(),prior,'reference decision is required');
        const resolution=width===390?'keep':'clean';
        await field('references',resolution);await act('apply-revise');
        const saved=await state(),next=active(saved);
        assert.equal(saved.revision,prior.revision+1);
        assert.deepEqual(next.prompt_order[1],active(prior).prompt_order[1]);
        assert.deepEqual(next.prompts.find(p=>p.identifier===0),active(prior).prompts[0]);
        const ids=next.prompt_order[0].order.map(p=>p.identifier);
        assert.ok(ids.every(id=>String(id)!=='0'));
        assert.deepEqual(ids.slice(0,2).map(id=>next.prompts.find(p=>p.identifier===id).content),parts.map(p=>p.content));
        const shortcuts=next.rawParams.extensions.quilvori_preset_ui;
        assert.deepEqual(shortcuts.scopes[1],active(prior).rawParams.extensions.quilvori_preset_ui.scopes[1]);
        if(resolution==='keep')assert.deepEqual(shortcuts,active(prior).rawParams.extensions.quilvori_preset_ui);
        else assert.deepEqual(shortcuts.scopes[0],{scopeId:'0',toggleableIdentifiers:[],groups:[],presets:[]});
        await undo(prior);
      }else await discardPending();
    }
  }
  assert.equal(modeLabels.size,6);assert.equal(requests.length,54);assert.deepEqual(answers,[]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  const roleHints=new Set();
  for(const [index,lang] of locales.entries()){
    const conflict=index%2?'exclusiveConflict':'notAllowed',resolution=index<2?'keep':'clean';
    await run(async(id,lang,conflict)=>{
      TAI18n.save({lang});TAI18n.apply();
      const lib=structuredClone(TAUI.state.lib),doc=lib.chatPresets.find(p=>p.id===id);
      doc.prompts[0].role='';doc.prompts[1].role='developer';
      const config=doc.rawParams.extensions.quilvori_preset_ui;
      config.vendor={untouched:true};
      config.scopes[0]={scopeId:'0',extra:1,toggleableIdentifiers:[0,'00',...(conflict==='notAllowed'?[]:['empty'])],
        groups:[{id:0,name:'Remove',members:[0]},{id:'00',name:'Kept',members:['00','empty'],exclusive:true,custom:1}],
        presets:[{id:0,name:'Remove',enable:[0],disable:[]},
          {id:'00',name:'Old',enable:conflict==='notAllowed'?['empty']:['00','empty'],disable:[],custom:2}]};
      await TAUI.commitLibrary(lib);TAUI.renderStage();
    },original.id,lang,conflict);
    const before=await state(),start=requests.length,source=active(before);
    await act('revise');await toggle('revise-id',1);await choose('split');
    const status=await run(()=>{
      const field=document.querySelector('[data-cp-field=revise-id][value="00"]');
      const hint=field.closest('label').querySelector('.cp-badge');
      return {disabled:field.disabled,checked:field.checked,reason:hint?.getClientRects().length && hint.textContent,
        expected:TAUI.t('chatPreset.splitRole')};
    });
    assert.ok(status.disabled && !status.checked,lang+' custom role cannot split');
    assert.equal(status.reason,status.expected);roleHints.add(status.reason);
    await act('inspect-revise');assert.ok(await noSend());
    await choose('slim');await toggle('revise-id',1);
    await choose('split');await toggle('revise-id',0);await act('inspect-revise');
    assert.ok(!await noSend(),await message());assert.equal(requests.length,start);
    await layout(lang+' split roles');
    answers.push({target:'0',parts:[{name:'First',role:'system',content:'Look.'},{name:'Second',role:'system',content:'Wait.'}]});
    await act('request-revise');
    assert.equal(requests.length,start+1);assert.equal(revisionWire().targets[0].role,'system');
    await field('references',resolution);await act('apply-revise');
    const saved=await state(),next=active(saved);
    assert.equal(saved.revision,before.revision+1,lang+' '+conflict+' '+resolution+' '+await message());
    assert.equal(JSON.stringify(next.prompt_order[1]),JSON.stringify(source.prompt_order[1]));
    assert.deepEqual(next.prompts.find(p=>p.identifier===0),source.prompts[0]);
    for(const {identifier} of next.prompt_order[0].order.slice(0,2))
      assert.equal(next.prompts.find(p=>p.identifier===identifier).role,'system');
    const expected=structuredClone(source.rawParams);
    if(resolution==='clean'){
      const local=expected.extensions.quilvori_preset_ui.scopes[0];
      local.groups.shift();local.presets.shift();local.toggleableIdentifiers.shift();
    }
    assert.equal(JSON.stringify(next.rawParams),JSON.stringify(expected));
    await undo(before);
  }
  assert.equal(roleHints.size,6);assert.equal(requests.length,60);assert.deepEqual(answers,[]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await act('preset-ab');
  assert.ok(await run(()=>document.querySelector('[data-cp-dialog=preset-ab]').textContent.includes(
    TAUI.t('请先添加角色卡或世界书，再来对比试聊。')) && !document.querySelector('[data-cp=run-preset-ab]')));
  await act('close');assert.equal(requests.length,60);
  await run(async id=>{
    const lib=structuredClone(TAUI.state.lib),doc=lib.chatPresets.find(p=>p.id===id);
    doc.prompts[0].role='system';
    doc.prompts.find(p=>p.identifier==='later').content='x'.repeat(4096)+'Required ending.';
    doc.prompt_order[0].order.push({identifier:'chatHistory'});
    doc.rawParams.temperature=0.4;
    const donor=TAChatPresets.importNativePreset({prompts:[
      {identifier:'donor',name:'Signal',content:'A brass bell.',vendor:{kept:1}},
      {identifier:0,name:'Harbor',content:'A semaphore.'},
      {identifier:'hush',name:'Secret',content:'PRIVATE_SOURCE'}],
      prompt_order:[{character_id:0,order:[{identifier:'donor'},{identifier:0},{identifier:'hush'}]}]},
      {id:'advice-source',name:'Dock'}).preset;
    donor.meta.noSendIdentifiers=['hush'];donor.meta.lockedIdentifiers=['donor'];
    lib.chatPresets=[doc,donor];lib.promptPresets=[];lib.authoringPresets=[];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mira',first_mes:'At the gate.',alternate_greetings:['At the pier.']}];
    lib.worldBooks=[{id:0,name:'Quay',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib));TAUI.renderStage();
  },original.id);
  const base={title:'Room for a reply',reason:'Allow a choice.'};
  const hint={...base,action:'toggle_hint',target:'#00',suggestedEnabled:true};
  const actions=[hint,{...base,action:'edit',target:'#0',content:'Ask about the cargo.',evidence:'Wait for high tide.',evidenceStatus:'observed'},
    {...base,action:'sampling_hint',samplingHint:{temperature:0.7}},
    {...base,action:'add',name:'Skip',content:'Discard this.',role:'system',placement:'before',anchorId:'chatHistory'}];
  const placements=[{candidateIndex:0,anchor:'before',anchorId:'#0'},
    {candidateIndex:1,anchor:'at_depth',depth:0,order:11,conflictPolicy:'overwrite'}];
  const buttonCount=key=>run(key=>document.querySelectorAll('.cp-dialog [data-cp="'+key+'"]').length,key);
  await act('prescribe');await act('inspect-prescribe');assert.equal(await buttonCount('request-prescribe'),0);
  await toggle('symptom');await field('chat-sample','Avoid PRIVATE_BODY');
  await act('inspect-prescribe');assert.equal(await buttonCount('request-prescribe'),0);
  await field('chat-sample','');await act('inspect-prescribe');assert.equal(requests.length,60);
  answers.push({summary:'Manual only',prescriptions:[hint]});await act('request-prescribe');
  assert.deepEqual(revisionWire().chatSamples,[]);
  assert.ok(await run(()=>document.querySelector('[data-cp=apply-prescribe]')?.disabled && !document.querySelector('[data-cp-hint] input')),await message());
  assert.ok(await run(()=>!TAChatPresetAIPanel.hasPendingProposal() && !TAChatPresetAIPanel.savedProposalSummary()));
  const untouched=await state();
  await act('locate-prescription');
  assert.equal(await run(()=>document.querySelector('[data-cp-block][aria-pressed=true]').dataset.cpBlock),'00');
  assert.deepEqual(await state(),untouched);
  const labels64=new Set();
  for(const width of [390,1440]){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    for(const lang of locales){
      const start=requests.length,tag=lang+' '+width;
      const scheme=await run(async(lang,width)=>{
        TAI18n.save({lang});TAI18n.apply();
        const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(width===390?'ivory-frost':'noir-couture')).vars);
        TAUI.applyTheme();TAUI.renderStage();
        await TAUI.flush();
        return document.body.dataset.pageScheme;
      },lang,width);
      assert.equal(scheme,width===390?'light':'dark');
      assert.equal(await run(()=>TAUI.state.save),'saved');
      const before=await state();
      await act('prescribe');await toggle('symptom',1);
      await field('chat-sample','心头一紧，灯灭了。');
      assert.match(await run(()=>document.querySelector('[data-cp-radar]').textContent),/心头一紧 × 1/);
      labels64.add(await run(()=>document.querySelector('.cp-ai-drawer h2').textContent));
      await act('inspect-prescribe');
      assert.ok(await run(()=>document.querySelector('[data-cp-budget]')?.textContent.includes('8192')),await message());
      await layout(tag+' prescribe preflight');assert.equal(requests.length,start);
      answers.push({summary:'One rule',prescriptions:actions});await act('request-prescribe');
      const wire=revisionWire();assert.deepEqual(wire.symptoms,['cliche']);
      assert.deepEqual(wire.clicheHits,[{term:'心头一紧',count:1,category:'reaction'}]);
      assert.doesNotMatch(requests.at(-1).body,/HIDDEN_ID|PRIVATE_BODY|PRIVATE_SOURCE|NOT_FOR_WIRE|BACKUP_ID/);
      assert.ok(await run(()=>document.querySelector('[data-cp-impact="0"]') && document.querySelector('[data-cp-hint="0"]') &&
        document.querySelector('[data-cp-proposal=prescribe]').textContent.includes(TAUI.t('已核对原文'))),await message());
      await toggle('prescription',1);await toggle('prescription',2);
      await layout(tag+' prescriptions');await act('apply-prescribe');
      const updated=await state(),expected=structuredClone(active(before));
      expected.prompts[0].content=actions[1].content;expected.rawParams.temperature=0.7;
      expected.meta.updatedAt=active(updated).meta.updatedAt;
      assert.equal(updated.revision,before.revision+1,await message());assert.deepEqual(active(updated),expected);
      await act('preset-ab');await field('ab-greeting','1');await field('ab-message','My cargo?');
      const comparison=await run(()=>({
        texts:[...document.querySelectorAll('[data-ab-messages]')].map(el=>el.textContent),
        changed:document.querySelectorAll('[data-ab-messages] mark').length,
        temperature:document.querySelector('[data-ab-param=temperature][data-ab-changed]')?.textContent,
        count:document.querySelectorAll('[data-ab-lore]').length,delta:document.querySelector('[data-ab-delta]')?.dataset.abDelta,
        notice:document.querySelector('dialog').textContent.slice(0,600),
      }));
      assert.equal(comparison.changed,2,comparison.notice);
      assert.match(comparison.texts[0],/Wait for high tide/);assert.match(comparison.texts[1],/Ask about the cargo/);
      assert.ok(comparison.texts.every(text=>text.includes('At the pier.') && text.includes('My cargo?')));
      assert.match(comparison.temperature,/0\.4.*0\.7/);assert.equal(comparison.count,5);
      assert.ok(Number.isInteger(Number(comparison.delta)));
      await layout(tag+' offline A/B');assert.equal(requests.length,start+1);
      await act('close');await undo(before);
      await act('stitch');await toggle('source',2);await act('advisor');
      assert.equal(await buttonCount('inspect-advisor'),0);assert.equal(await message(),await run(()=>TAUI.t('请先取消勾选仅本地保留的源块。')));
      await toggle('source',2);await toggle('source',0);await toggle('source',1);
      await act('advisor');await act('inspect-advisor');assert.equal(requests.length,start+1);
      if(lang==='en'){
        await run(()=>TAUI.state.lib.chatPresets.find(p=>p.id==='advice-source').meta.noSendIdentifiers.push(0));
        await act('request-advisor');
        assert.equal(await message(),await run(()=>TAUI.t('chatPreset.stale')));
        assert.equal(requests.length,start+1,'a newly private source must invalidate the old preflight');
        await run(()=>TAUI.state.lib.chatPresets.find(p=>p.id==='advice-source').meta.noSendIdentifiers.pop());
        await toggle('source',1);assert.equal(await buttonCount('request-advisor'),0);
        await toggle('source',1);await act('advisor');await act('inspect-advisor');
      }
      answers.push({mode:'stitch_advisor',summary:'Move the bell',placements,
        conflicts:[{candidateIndex:1,targetIdentifiers:['#0'],severity:'high',detail:'Voice clash',suggestion:'Choose one'}]});
      await act('request-advisor');
      const advisor=revisionWire();
      assert.deepEqual(advisor.candidates.map(c=>c.identifier),['donor',0]);
      assert.doesNotMatch(requests.at(-1).body,/PRIVATE_SOURCE|PRIVATE_BODY|HIDDEN_ID|BACKUP_ID|NOT_FOR_WIRE/);
      assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=advisor-policy]')[1]?.value),'rename',await message());
      await run(()=>{
        const policy=document.querySelectorAll('[data-cp-field=advisor-policy]')[1];
        policy.value='overwrite';policy.dispatchEvent(new Event('change',{bubbles:true}));
      });
      assert.ok(await run(()=>document.querySelector('[data-cp-proposal=advisor]')?.textContent.includes('Voice clash') &&
        !!document.querySelector('dialog [data-cp-impact="0"]')),await message());
      await layout(tag+' advisor');
      if(lang==='zh'){
        await act('apply-advisor');assert.deepEqual((await state()).documents,before.documents);
        await field('references','keep');await act('apply-advisor');
        const after=active(await state());assert.equal(after.prompts[0].content,'A semaphore.',await message());
        assert.deepEqual(after.prompts.find(p=>p.identifier==='donor').vendor,{kept:1});
        assert.ok(after.meta.lockedIdentifiers.includes('donor'));
        assert.deepEqual(after.prompt_order[1],active(before).prompt_order[1]);
        await undo(before);
      }else await act('close');
      assert.equal(requests.length,start+2);
    }
  }
  assert.equal(labels64.size,6);assert.equal(requests.length,85);
  assert.deepEqual(answers,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);

  const beforeLive=await state();
  await act('stitch');await toggle('source',0);await toggle('source',1);
  await act('advisor');await act('inspect-advisor');
  answers.push({mode:'stitch_advisor',placements:[0,1].map(candidateIndex=>({candidateIndex,anchor:'after',anchorId:'00'}))});
  await act('request-advisor');
  await toggle('advisor-placement',0);await toggle('advisor-placement',0);
  await field('references','keep');await act('apply-advisor');
  const placed=active(await state()).prompt_order[0].order.map(row=>row.identifier);
  const anchor=placed.indexOf('00');
  assert.deepEqual(placed.slice(anchor+1,anchor+3),['donor','0_2'],'reselection keeps the reviewed order');
  await undo(beforeLive);
  await act('prescribe');await toggle('symptom');
  await run(()=>document.querySelector('[data-cp-field=prescribe-id][value=later]').click());
  await act('inspect-prescribe');
  assert.ok(await run(()=>document.querySelector('[data-cp-budget]')?.textContent.includes(TAUI.t('长块已截断，摘录仅作线索。'))));
  await act('close');assert.equal(requests.length,86);
  await field('scope','00');await act('save');
  await poll(()=>run(id=>TAUI.state.lib.chatPresets.find(p=>p.id===id).meta.activeScopeId==='00' &&
    !document.getElementById('app').inert,original.id),'manual scope save');
  await act('preset-ab');
  const switched=await run(()=>[...document.querySelectorAll('[data-ab-messages]')].map(el=>el.textContent));
  assert.match(switched[0],/Wait for high tide/);assert.doesNotMatch(switched[1],/Wait for high tide/);
  await act('close');await undo(beforeLive);
  await run(()=>{
    document.querySelector('[data-cp-block="0"]').click();
  });
  await field('content','Manual change');
  await act('save');
  await poll(()=>run(id=>TAUI.state.lib.chatPresets.find(p=>p.id===id)?.prompts[0].content==='Manual change' &&
    !!document.querySelector('[data-cp=preset-ab]') && !document.getElementById('app').inert,original.id),'manual save');
  await act('preset-ab');
  const manual=await run(()=>[...document.querySelectorAll('[data-ab-messages]')].map(el=>el.textContent));
  assert.match(manual[0],/Wait for high tide/);assert.match(manual[1],/Manual change/);
  await act('close');
  await field('content','Not committed');
  await run(()=>{
    window.savedCommit=TAUI.commitLibrary;
    TAUI.commitLibrary=async()=>{window.testRejected=true;throw Error('chatPreset.stale');};
  });
  await act('save');
  assert.ok(await run(()=>{TAUI.commitLibrary=window.savedCommit;delete window.savedCommit;return window.testRejected;}));
  await act('discard');await act('preset-ab');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-ab-messages]')].map(el=>el.textContent)),manual);
  await act('close');await undo(beforeLive);
  await act('prescribe');await toggle('symptom');await act('inspect-prescribe');
  answers.push({summary:'Frozen versions',prescriptions:actions});await act('request-prescribe');
  await toggle('prescription',1);await toggle('prescription',2);await act('apply-prescribe');
  await act('preset-ab');
  await run(async id=>{
    const saved=structuredClone(TAUI.state.lib),doc=saved.chatPresets.find(p=>p.id===id);
    doc.prompts[0].content='LATER_EDIT';doc.rawParams.temperature=1.5;
    await TAUI.commitLibrary(saved);
    const deleted=structuredClone(TAUI.state.lib);
    deleted.chatPresets=deleted.chatPresets.filter(p=>p.id!==id);
    await TAUI.commitLibrary(deleted);
  },original.id);
  await field('ab-message','Is the quay open?');await field('ab-greeting','1');
  assert.equal(requests.length,87);
  const respond=(_req,res,body)=>{
    const left=body.temperature===0.4;
    const content=left?'心头一紧。<status>HP: 4</status>':'A lantern moves. <status>HP: 3</status>';
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}],usage:{prompt_tokens:left?37:41,completion_tokens:13}}));
  };
  answers.push(respond,respond);await act('run-preset-ab');
  assert.equal(requests.length,89,await message());
  const turns=requests.slice(-2).map(r=>JSON.parse(r.body)).sort((a,b)=>a.temperature-b.temperature);
  assert.deepEqual(turns.map(r=>r.temperature),[0.4,0.7]);
  assert.match(JSON.stringify(turns[0].messages),/Wait for high tide/);
  assert.match(JSON.stringify(turns[1].messages),/Ask about the cargo/);
  for(const turn of turns){
    assert.match(JSON.stringify(turn.messages),/At the pier.*Is the quay open/);
    assert.doesNotMatch(JSON.stringify(turn),/PRIVATE_SOURCE|LATER_EDIT|PRIVATE_BODY|NOT_FOR_WIRE/);
  }
  const replies=await run(()=>({
    usage:[...document.querySelectorAll('[data-ab-usage]')].map(el=>el.textContent),
    radar:[...document.querySelectorAll('[data-ab-radar]')].map(el=>el.textContent),
    diff:document.querySelectorAll('[data-ab-reply] mark').length,status:document.querySelector('[data-ab-status]').textContent,
  }));
  assert.equal(replies.diff,2,JSON.stringify(replies));assert.match(replies.status,/HP.*A · 4 → B · 3/);
  assert.match(replies.radar[0],/心头一紧 × 1/);assert.match(replies.radar[1],/0/);
  assert.match(replies.usage[0],/37/);assert.match(replies.usage[1],/41/);await layout('frozen replies');
  const closed=[];
  const held=(_req,res)=>{res.on('close',()=>closed.push(true));res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: '+JSON.stringify({choices:[{delta:{content:'Streaming'}}]})+'\n\n');};
  async function startStreams(){
    answers.push(held,held);
    await run(()=>document.querySelector('[data-cp=run-preset-ab]').click());
    await poll(()=>run(()=>{
      const sides=[...document.querySelectorAll('[data-ab-reply]')];
      return sides.length===2 && sides.every(el=>el.textContent==='Streaming');
    }),'two streams');
  }
  for(const reason of ['locked','overLimit']){
    const start=requests.length;
    await startStreams();
    await run(async reason=>{
      if(reason==='locked'){
        window.readCredentials=NIJANModel.credentialStatus;
        NIJANModel.credentialStatus=()=>({...window.readCredentials(),locked:true});
      }else{
        NIJANModel.save({contextWindow:1});
        await NIJANModel.flushCredentials();
      }
      window.dispatchEvent(new Event('quilvori-credential-status'));
    },reason);
    await poll(()=>closed.length===2,'cancel A and B on '+reason);
    await poll(()=>run(()=>document.querySelector('[data-cp-dialog=preset-ab]').getAttribute('aria-busy')==='false'),
      'finish interrupted run on '+reason);
    const guardState=await run(async()=>{
      const button=document.querySelector('[data-cp=run-preset-ab]');
      const disabled=button.disabled,notice=button.parentElement.querySelector('[role=status]');
      const prior=notice.textContent,over=document.querySelectorAll('dialog .cp-badge.is-warn').length;
      // Exercise the handler itself even if a stale control is re-enabled.
      button.disabled=false;
      await button.onclick();
      return {disabled,restored:button.disabled,unchanged:notice.textContent===prior,over,
        locked:prior===TAUI.t('请先在设置里连接模型并解锁密钥。')};
    });
    assert.ok(guardState.disabled && guardState.restored && guardState.unchanged,reason+' '+JSON.stringify(guardState));
    assert.ok(reason==='locked'?guardState.locked:guardState.over===2,reason+' guard visible');
    assert.equal(requests.length,start+2,reason+' must not dispatch again');
    await run(async reason=>{
      if(reason==='locked'){
        NIJANModel.credentialStatus=window.readCredentials;delete window.readCredentials;
      }else{
        NIJANModel.save({contextWindow:0});await NIJANModel.flushCredentials();
      }
      window.dispatchEvent(new Event('quilvori-credential-status'));
    },reason);
    assert.ok(await run(()=>!document.querySelector('[data-cp=run-preset-ab]').disabled),'ready again after '+reason);
    closed.length=0;
  }
  await startStreams();
  await act('close');await poll(()=>closed.length===2,'closing the comparison cancels both requests');
  assert.equal(requests.length,95);assert.deepEqual(answers,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  assert.equal(active(await state()),undefined);assert.ok(active(beforeLive));
  await run(async doc=>{
    const library=TAStore.emptyLibrary();library.chatPresets=[doc];
    await TAUI.commitLibrary(TAStore.verify(library),[],true);TAUI.renderStage();
    document.querySelector('[data-cp-open]').click();
  },active(beforeLive));
  await act('ai-hub');
  assert.ok(await run(()=>document.querySelector('[data-cp=prescribe]') && !document.querySelector('[data-cp=preset-ab]')),
    'another library cannot see the previous pair even for the same preset ID');
  console.log('Prescribe, read-only navigation, source privacy, stable advisor order, exact undo and frozen A/B after edit and deletion passed in six locales. 35 additional loopback requests, including both streams cancelled on lock, context shrink and close.');

  console.log('Six localized role hints, empty-role splits and both cleanup choices with unrelated legacy mode conflicts passed, including exact undo. 6 loopback requests.');
  console.log('Revisions: six modes in six locales at 390/1440, 24 loopback requests, local sizes, selective edits, shared split, both reference choices and exact undo.');
  console.log('Architect and organizer: six locales at 390/1440, 24 loopback requests, private slot off/on, selective adoption, exact undo, invalid shortcuts blocked before sending, no external requests or console/CSP errors.');
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error);server.close();app.exit(1);});
