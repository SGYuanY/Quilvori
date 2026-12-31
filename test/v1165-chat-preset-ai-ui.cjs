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
  const field=(key,value)=>run((key,value)=>{
    const node=document.querySelector('[data-cp-field="'+key+'"]');
    if(!node || node.disabled)throw Error('Missing field '+key);
    node.value=value;
    node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  },key,value);
  const toggle=(key,index=0)=>run((key,index)=>{
    const node=document.querySelectorAll('dialog [data-cp-field="'+key+'"]')[index];
    if(!node || node.disabled)throw Error('Missing choice '+key);
    node.click();
  },key,index);
  const message=()=>run(()=>document.querySelector('dialog .cp-message')?.textContent);
  async function layout(label){
    const overflow=await run(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('html,.cp-native,.cp-hero,.cp-secondary-actions,.cp-scope-bar,.cp-dialog,.cp-body,.cp-dialog-foot,.cp-grid,.cp-actions,.cp-source,[data-cp-proposal]')]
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
  await field('name','Unsaved');await act('organize');
  assert.ok(await run(()=>!document.querySelector('dialog[open]') && !document.querySelector('[data-cp=save]').disabled));
  await act('discard');
  await act('back-shelf');await act('architect');
  await act('inspect-architect');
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
      labelsByTask.organize.add(await run(()=>document.querySelector('dialog h2').textContent));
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
      }else await act('close');

      const base=await state(),slot=width===1440;
      await act('architect');
      labelsByTask.architect.add(await run(()=>document.querySelector('dialog h2').textContent));
      assert.equal(await run(()=>document.querySelector('[data-cp-field=private-slot]').checked),false);
      if(slot)await toggle('private-slot');
      await field('brief-genre','Coastal mystery');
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
      assert.deepEqual(JSON.parse(wire.messages.at(-1).content),{brief:{genre:'Coastal mystery',detailLevel:slot?'detailed':'concise'}});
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
      }else await act('close');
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
  assert.ok(await run(()=>document.querySelector('[data-cp=organize]').disabled));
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
      }else await act('close');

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
      }else await act('close');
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
  console.log('Six localized role hints, empty-role splits and both cleanup choices with unrelated legacy mode conflicts passed, including exact undo. 6 loopback requests.');
  console.log('Revisions: six modes in six locales at 390/1440, 24 loopback requests, local sizes, selective edits, shared split, both reference choices and exact undo.');
  console.log('Architect and organizer: six locales at 390/1440, 24 loopback requests, private slot off/on, selective adoption, exact undo, invalid shortcuts blocked before sending, no external requests or console/CSP errors.');
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error);server.close();app.exit(1);});
