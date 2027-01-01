'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const {once}=require('node:events');
const path=require('node:path');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

suite('v1120-creation-stability',async({win,open,run,wait,click,input,download})=>{
  const api=win.webContents.debugger;
  const calls=[],external=[],errors=[],secret='test-secret-for-isolated-port';
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const body=[];for await(const chunk of req)body.push(chunk);
    const {messages}=JSON.parse(Buffer.concat(body).toString());
    calls.push({messages,res});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==origin;
    if(outside)external.push(request.url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{if(level==='error')errors.push(message);});
  let received=0;
  async function answer(value,finish_reason='stop'){
    await poll(()=>calls.length>received,'loopback call '+(received+1));
    const {messages,res}=calls[received++],content=typeof value==='string'?value:JSON.stringify(value);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content},finish_reason}]}));
    return messages;
  }
  const previewIds=()=>run(()=>Object.fromEntries([...document.querySelectorAll('[data-create-module]')]
    .map(el=>[el.dataset.createModule,el.dataset.plan])));
  const select=(selector,value)=>run((selector,value)=>{
    const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  async function viewport(width,height=990){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
  }
  async function snapshot(selector,name){
    const directory=process.env.QUILVORI_BATCH_SAMPLE_DIR;
    if(!directory)return;
    await run(()=>{for(const button of document.querySelectorAll('.toast .toast-close'))button.click();});
    await wait(()=>!document.querySelector('.toast .toast-close'),'dismissed notifications');
    const rect=await run(async selector=>{
      await document.fonts.ready;
      const target=document.querySelector(selector);
      target.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      const box=target.getBoundingClientRect();
      return [box.top,box.bottom,innerHeight];
    },selector);
    assert.ok(rect[0]<rect[2] && rect[1]>0,'snapshot target in view: '+name);
    const image=await api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    assert.ok(image.data.length>1000,name);
    await fs.mkdir(directory,{recursive:true});
    await fs.writeFile(path.join(directory,name+'.png'),Buffer.from(image.data,'base64'));
  }
  async function narrow(selectors){
    await viewport(430,880);
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const result=await run(async(lang,selectors)=>{
        TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();
        const omitted=document.querySelector('[data-pair-omitted]');
        if(omitted)omitted.open=true;
        await document.fonts.ready;
        return selectors.map(selector=>{
          const el=document.querySelector(selector);
          const overflow=el && [...el.querySelectorAll('*')].filter(child=>child.getBoundingClientRect().right>el.getBoundingClientRect().right+2)
            .map(child=>[child.tagName,child.className,child.textContent.slice(0,64)]);
          return [selector,el?.clientWidth,el?.scrollWidth,el?.textContent.includes('batch.') || el?.textContent.includes('pair.'),overflow];
        });
      },lang,selectors);
      for(const [name,width,scroll,untranslated] of result){
        assert.ok(width>0 && scroll<=width+2 && !untranslated,lang+' '+name+' '+JSON.stringify(result));
      }
    }
    await viewport(1440);
    await run(()=>{TAI18n.save({lang:'zh'});TAI18n.apply();TAUI.renderStage();});
  }
  async function reload(){
    await run(()=>NIJANStudio.flushPersist());
    const loaded=once(win.webContents,'did-finish-load',{signal:AbortSignal.timeout(30000)});
    win.webContents.reload();await loaded;await waitForWorkbench(run,'studio');
    await run(()=>NIJANModel.ready.then(()=>true));
  }
  async function restorePromptSession(){
    assert.ok(await run(()=>document.querySelector('[data-module=prompt]')===null),'fresh kits do not offer legacy prompts');
    await run(async()=>{
      await NIJANStudio.flushPersist();
      const key='realmweave-studio.v2',saved=JSON.parse(sessionStorage.getItem(key));
      saved.modules.push('prompt');
      sessionStorage.setItem(key,JSON.stringify(saved));
    });
    await reload();
    assert.ok(await run(()=>document.querySelector('[data-module=prompt]')?.checked),'resume a legacy prompt task');
  }
  const fence=String.fromCharCode(96).repeat(3);
  const friendly=value=>'好的，这里是整理好的稿件。\n'+fence+'json\n'+JSON.stringify(value,null,2)+'\n'+fence+'\n请查收。';
  const description='灯塔守夜人说：“潮水退去，才能点亮西岸的灯。”';
  const status=value=>({title:'雾港值勤簿',tagName:'beacon',theme:'aurora',accentColor:'#8df',
    fields:[{type:'meter',label:'信任',min:'0',max:'100',value}]});
  const cut='{"memory":{"body":"<p>留在本机的约定：';
  const tail='下次相见，带上旧航图。</p>"}}';
  const modules=['character','world','status','sections','prompt','regex','quick','memory'];
  const failed='[data-batch-issues]',destinations='[data-bundle-destinations]';
  const full='[data-message-center][open] [data-expanded=true] [data-message-text="结果与报错"]';
  try{
    await open('studio');api.attach('1.3');
    await api.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await viewport(1440);
    await run(async(base,key)=>{
      document.querySelector('[data-boot-skip]')?.click();
      TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off'});TAI18n.apply();
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:base+'/v1',model:'harbor-fixture',key,protocol:'chat'});
      await NIJANModel.flushCredentials();
      NIJANStudio.selectKit();TAUI.renderStage();
    },origin,secret);
    await wait(()=>!document.querySelector('[data-boot-skip]'),'workbench ready for interaction');
    await restorePromptSession();
    await click('[data-module=prompt]');
    assert.equal(await run(()=>document.querySelector('[data-module=prompt]')),null,'unchecked legacy module retires');
    await restorePromptSession();
    for(const kind of ['sections','memory'])await click('[data-module='+kind+']');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-module]:checked')].map(el=>el.dataset.module)),modules);
    await input('#ai-brief','写一位雾港守夜人。让渡船、潮汐与旧航图贯穿开场，文风简洁。');
    await click('#ai-create');
    await answer({character:{name:'海遥',description,first_mes:'要等潮水退去，一起去看灯吗？'}});
    await answer({world:{name:'雾港夜航录',entries:[{comment:'渡船',keys:['渡船'],content:'雾散以后才开船。'}]}});
    const invalid=friendly({status:status('138'),summary:'值班表初稿'});
    await answer(invalid);
    await answer({sections:{style:{text:'用短句写海雾，留一处空白。'}},explanation:'文风说明'});
    await answer({name:'雾港叙事',prompts:[{title:'开篇',message:'场景从黄昏开始。'}]});
    await answer({regex:{name:'潮声',pattern:'/铃声/g',replacement:'远处传来铃声',placement:[1,2],trimStrings:['雨'],markdownOnly:true},notes:'说明'});
    await answer({name:'港口对话',items:[{title:'等雾散去',content:'等雾散去再出发吧。'}]});
    await answer(cut,'length');
    await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-batch-issue]').length===2,'two actionable failures');
    const initial=await previewIds();
    assert.deepEqual(Object.keys(initial).sort(),['character','world','sections','prompt','regex','quick'].sort());
    assert.equal(await run(()=>TAUI.state.lib.characters.length),0);
    assert.ok(await run(()=>document.querySelector('[data-batch-issue=status]').innerText.includes('信任') ||
      document.querySelector('[data-batch-issue=status]').innerText.includes('value')));
    assert.match(await run(()=>document.querySelector('[data-batch-issue=memory]').innerText),/单次输出/);
    assert.ok(await run(()=>!!document.querySelector('[data-batch-issue=memory] [data-continue-output]:enabled')));
    await snapshot(failed,'01-batch-partial');
    await narrow([failed,'[data-batch-issue=status]','[data-batch-issue=memory]',destinations]);
    await click('[data-view-module-output=status]');
    await wait(text=>document.querySelector('[data-task-output]')?.textContent===text,'correct failed status reply',invalid);
    await reload();
    await click('[data-view-module-output=status]');
    await wait((q,text)=>document.querySelector(q)?.textContent.includes(text),'non-continuable original after reload',full,invalid);
    await click('[data-messages-close]');
    assert.equal(calls.length,8,'inspecting output must be free');
    await click('[data-retry-module=status]');
    const retry=await answer(friendly({data:{status:status('30'),summary:'只修正状态栏'}}));
    assert.equal(JSON.parse(retry[1].content).created.character.name,'海遥');
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-create-module=status]') &&
      !document.querySelector('[data-batch-issue=status]'),'only the failed status was regenerated');
    const retried=await previewIds();
    for(const [kind,id] of Object.entries(initial))assert.equal(retried[kind],id,kind);
    assert.equal(calls.length,9);
    await reload();
    await click('[data-view-module-output=memory]');
    await wait(text=>document.querySelector('[data-task-output]')?.textContent===text &&
      !!document.querySelector('[data-task-recovery] [data-continue-output]:enabled'),'reloaded incomplete memory draft',cut);
    await snapshot('[data-task-recovery]','02-output-recovery');
    await click('[data-task-recovery] [data-continue-output]');
    const continuation=await answer(tail);
    assert.deepEqual(continuation.at(-2),{role:'assistant',content:cut});
    await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-create-module]').length===8 &&
      !document.querySelector('[data-batch-issue]'),'continuation rejoined original batch');
    const recovered=await previewIds();
    for(const [kind,id] of Object.entries(retried))assert.equal(recovered[kind],id,kind);
    assert.equal(calls.length,10);
    const guide=await run(s=>document.querySelector(s).innerText,destinations);
    for(const phrase of ['角色卡','世界书','状态栏','正则','段落预设','快捷回复','提示词','HTML','本地'])assert.ok(guide.includes(phrase),phrase+' '+guide);
    // The normal fixture has no native bridge. Expose only its capability flag,
    // never opening a file picker or attempting a write to a Tavern installation.
    await run(()=>{window.nijanDesktop={stSyncInspect(){throw Error('No live sync in tests');}};TAUI.renderStage();});
    assert.ok(await run(()=>!!document.querySelector('[data-bundle-separate-sync]') && !document.querySelector('[data-bundle-sync]')));
    await snapshot(destinations,'03-adoption-destinations');
    await run(()=>{delete window.nijanDesktop;TAUI.renderStage();});
    await click('[data-adopt-bundle]');
    await wait(()=>!!document.querySelector('.bundle-result [data-st-pack]'),'all eight drafts adopted together');
    const adopted=await run(()=>{
      const lib=TAUI.state.lib;
      return {name:lib.characters[0].name,linked:lib.characters[0].embeddedBookId===lib.worldBooks[0].id,
        style:lib.sections.style.custom,html:lib.memoryHtml,color:lib.characters[0].statusBar.spec.accentColor,
        prompt:lib.promptPresets[0].name,replies:lib.quickReplySets[0].name,scripts:lib.regexScripts.length};
    });
    assert.deepEqual(adopted,{name:'海遥',linked:true,style:'用短句写海雾，留一处空白。',html:adopted.html,
      color:'#88ddff',prompt:'雾港叙事',replies:'港口对话',scripts:2});
    assert.match(adopted.html,/<section.*<h2>.*留在本机的约定：下次相见，带上旧航图。/s);
    const {bytes}=await download('.bundle-result [data-st-pack]'),pack=JSON.parse(bytes.toString());
    assert.equal(pack.character.name,'海遥');assert.equal(pack.worldBooks[0].name,'雾港夜航录');
    assert.deepEqual(pack.regexScripts.map(x=>x.scriptName),['雾港值勤簿','潮声']);
    assert.deepEqual(pack.regexScripts[1].placement,[1,2]);assert.equal(pack.regexScripts[1].markdownOnly,true);
    assert.deepEqual(pack.regexScripts[1].trimStrings,['雨']);
    assert.equal(pack.quickReplySets[0].name,'港口对话');
    assert.ok(pack.promptPresets.some(p=>p.name==='雾港叙事'));assert.match(JSON.stringify(pack.promptPresets),/用短句写海雾/);
    assert.doesNotMatch(bytes.toString(),/留在本机的约定|memoryHtml/);

    await click('[data-mode=pair]');
    const [cardId,bookId]=await run(()=>[TAUI.state.lib.characters[0].id,TAUI.state.lib.worldBooks[0].id]);
    await select('[data-pair-card]',cardId);await select('[data-pair-book]',bookId);
    await input('[data-pair-note]','核对守夜人的台词与渡船通航规则。');
    await click('[data-pair-action=advice]');
    const suggest=(title,advice,quote)=>({title,advice,sources:[{target:'character',id:cardId,field:'description',quote}]});
    const marker='此处是长回复中段的校验标记';
    const omittedText='把守夜人的出发时间挪到清晨，并交代他如何找到旧航图。';
    const raw=friendly({summary:'雾港的时间线可以更清楚。',suggestions:[
      suggest('交代守夜的缘由','补一句他为什么要等到退潮，再写渡船如何进港。','灯塔守夜人说:"潮水退去,才能点亮西岸的灯。"'),
      suggest('补足旧航图的线索',omittedText,'清晨从东岸出发'),
      suggest('核对渡船时刻','如果开场在黄昏，可以让渡船停靠在防波堤边，等天亮后出海。','凌晨三点起航'),
    ],notes:'潮水退去后，海遥在雾里点亮了西岸的灯。'.repeat(155)+marker+'渡船等到雾散才驶向码头。'.repeat(220)+secret});
    await answer(raw);
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-pair-omitted]'),'visible omitted review');
    assert.equal(await run(()=>document.querySelectorAll('[data-pair-advice]').length),1);
    await narrow(['[data-pair-report]','[data-pair-omitted]']);
    await click('[data-pair-omitted] > summary');
    const omitted=await run(()=>{
      const el=document.querySelector('[data-pair-omission="2"]');
      return [el.querySelector('[data-pair-omitted-title]').innerText,el.querySelector('[data-pair-omitted-advice]').innerText,
        el.innerText.includes(TAUI.t('pair.badQuote')),!!el.querySelector('[data-operation]')];
    });
    assert.ok(omitted[0].includes('补足旧航图的线索') && omitted[1].includes(omittedText) && omitted[2] && !omitted[3]);
    await snapshot('[data-pair-omission="2"]','04-review-omitted');
    await click('[data-pair-raw]');
    await wait((q,marker)=>document.querySelector(q)?.textContent.includes(marker),'full original reply in message center',full,marker);
    assert.ok(await run((q,key)=>{const el=document.querySelector(q);return el.hasAttribute('data-no-translate') &&
      el.textContent.length>5000 && !el.textContent.includes(key) && document.activeElement===el;},full,secret));
    await snapshot(full,'05-review-original');
    await click('[data-messages-clear]');await click('[data-messages-close]');
    await reload();
    await click('[data-pair-omitted] > summary');await click('[data-pair-raw]');
    await wait((q,marker)=>document.querySelector(q)?.textContent.includes(marker),'the draft outlives clipped or cleared messages',full,marker);
    assert.ok(await run(text=>!sessionStorage.getItem(TASystemMessages.key)?.includes(text),marker));
    assert.equal(await run(()=>document.querySelector('[data-message-filter=ai] small').textContent),'1');
    await click('[data-messages-close]');
    await run(()=>TASystemMessagePanel.open());
    assert.equal(await run(()=>document.querySelector('[data-message-filter=ai] small').textContent),'0');
    assert.equal(await run(text=>document.querySelector('[data-message-center]').textContent.includes(text),marker),false);
    await click('[data-messages-close]');
    assert.equal(calls.length,11);

    // The task log can still contain an older unfinished reply after a paid
    // regeneration. Continuing it must not replace or adopt the newer draft.
    await click('[data-mode=create]');await click('#ai-create-new');
    await run(()=>{for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==(box.dataset.module==='memory'))box.click();});
    await input('#ai-brief','写一份新的记忆区记录。');await click('#ai-create');
    await answer('{"memory":{"html":"<p>旧稿','length');
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-retry-module=memory]'),'failed first module');
    const prior=await run(()=>NIJANModel.history().at(-1).id);
    await click('[data-retry-module=memory]');await answer({body:'<p>重跑成功的新稿</p>'});
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-create-module=memory]'),'newer successful draft');
    const current=(await previewIds()).memory;
    await run(()=>{document.querySelector('.ai-task-log').open=true;});
    await wait(id=>!!document.querySelector('#ai-task-select option[value="'+id+'"]'),'older reply available',prior);
    await select('#ai-task-select',prior);
    await click('[data-task-recovery] [data-continue-output]');
    await answer('的末尾</p>"}}');
    await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-create-module=memory]').length===2,'separate continuation preview');
    const saved=await run(()=>{
      NIJANStudio.flushPersist();
      const session=JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));
      return session.plans.filter(plan=>plan.task==='create:memory' && !plan.operations[0].applied)
        .map(plan=>({id:plan.id,batch:plan.batchId,html:plan.result.memory.html}));
    });
    assert.equal(saved.length,2);assert.notEqual(saved[0].batch,saved[1].batch);
    assert.match(saved.find(row=>row.id===current).html,/重跑成功的新稿/);
    assert.match(saved.find(row=>row.id!==current).html,/旧稿的末尾/);
    assert.equal(await run(()=>TAUI.state.lib.memoryHtml),adopted.html);
    assert.equal(calls.length,14);assert.equal(received,14);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log('Batch 3: 14 loopback requests, 6 preserved peers, 2 retries, 2 continuations, 8 adopted, 7 portable. Local-only memory, isolated late continuation and long omitted review verified. Six languages, 430/1440px. External requests: 0. Console errors: 0.');

    const session=()=>run(()=>{NIJANStudio.flushPersist();return JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));});
    async function freshBatch(kinds,anchor=false){
      await run(async(kinds,anchor)=>{
        const lib=TAStore.emptyLibrary();
        if(anchor)lib.writingReferences=[{id:0,edition:'v1',...TAWritingReferences.fromText('港口','信任上限：45。\n\n渠道：仅在桥下会合。','world')}];
        await TAUI.commitLibrary(TAStore.verify(lib),[],true);
        NIJANStudio.selectKit();TAUI.renderStage();
        for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==kinds.includes(box.dataset.module))box.click();
      },kinds,anchor);
      if(kinds.includes('prompt'))await restorePromptSession();
      await input('#ai-brief',anchor?'按硬锚点中的信任上限创作。':'创作海港故事。');
      if(!anchor)return;
      for(const selector of ['[data-writing-references]','[data-writing-document="0"]']){
        await wait(q=>!!document.querySelector(q),'writing source '+selector,selector);
        if(!await run(q=>document.querySelector(q).open,selector))await click(selector+' > summary');
      }
      await wait(()=>document.querySelectorAll('[data-writing-part]').length===2,'two reference passages');
      await click('[data-writing-part]');await click('[data-writing-anchor]');
      await reload();
    }
    async function rerun(kind){
      await click('[data-create-module='+kind+'] [data-rerun-module]');
      await input('[data-rerun-instruction]','按当前要求重做这一栏。');
      await click('[data-start-module-rerun]');
    }
    async function checkAnchor(messages,plan){
      const selection=plan.creationInput.writingSelections;
      assert.deepEqual(selection.map(r=>[r.id,r.anchor,r.parts.map(p=>p.text)]),[[0,true,['信任上限：45。']]]);
      assert.deepEqual(JSON.parse(messages[1].content).writingReferences,await run(rows=>TAWritingSourceSession.request(rows),selection));
      assert.match(messages[0].content,/priority 为 anchor/);
      assert.doesNotMatch(JSON.stringify(messages),/仅在桥下会合|companionDrafts|draftRevision/);
    }
    // B09. Never archive an anchor that the status request failed to send.
    await freshBatch(['status'],true);await click('#ai-create');
    const single=await answer({status:status('23')});
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-create-module=status]'),'anchored single module');
    await checkAnchor(single,(await session()).plans[0]);
    assert.match(await run(()=>NIJANModel.history().at(-1).scope),/港口/);
    await rerun('status');
    const revision=await answer({status:status('24')});
    await wait(()=>!NIJANStudio.running(),'status-only rerun settled');
    const revised=(await session()).plans[0];
    assert.equal(revised.result.status.fields[0].value,24);await checkAnchor(revision,revised);

    // C04. The old request can still be continued, but its result cannot be
    // bundled with a replacement character. The original batch remains usable.
    await freshBatch(['character','status'],true);await click('#ai-create');
    await answer({character:{name:'海遥',description:'使用潮汐魔力。'}});
    const originalStatus=JSON.stringify({status:{...status('25'),title:'海遥的潮汐魔力'}}),split=originalStatus.lastIndexOf('25')+1;
    const pendingStatus=await answer(originalStatus.slice(0,split),'length');
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-batch-issue=status]'),'incomplete status recorded');
    const receipt=await run(()=>NIJANModel.history().at(-1).recovery);
    const original=(await session()).plans[0],peer=receipt.creationInput.companionDrafts.character;
    assert.equal(peer.id,original.id);assert.equal(peer.revision,original.draftRevision);
    assert.equal(peer.workId,original.operations[0].value.id);await checkAnchor(pendingStatus,receipt);
    await rerun('character');
    await answer({character:{name:'白鹿',description:'不用魔力。'}});
    await wait(()=>!NIJANStudio.running() && TAStudioDrafts.pending()[0]?.plan.result.character.name==='白鹿','replaced companion saved');
    await reload();
    await click('[data-batch-issue=status] [data-continue-output]');
    const resumed=await answer(originalStatus.slice(split));
    assert.deepEqual(resumed.slice(0,2),pendingStatus);
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-create-module=status]'),'late continuation detached');
    const detached=await session(),older=detached.plans.find(p=>p.task==='create:status');
    assert.ok(older.separateContinuation);assert.notEqual(older.batchId,detached.creationBatchId);
    assert.equal(older.result.status.title,'海遥的潮汐魔力');await checkAnchor(resumed,older);
    assert.ok(await run(()=>!document.querySelector('[data-adopt-bundle]') &&
      !document.querySelector('[data-batch-issue=status] [data-continue-output]') && !!document.querySelector('[data-retry-module=status]:enabled')));
    await reload();await click('[data-retry-module=status]');
    const corrected=await answer({status:{...status('26'),title:'白鹿的信任'}});
    assert.equal(JSON.parse(corrected[1].content).created.character.name,'白鹿');
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-adopt-bundle]') && !document.querySelector('[data-batch-issue]'),'retry belongs to the revised batch');
    const latest=await session(),newStatus=latest.plans.find(p=>p.task==='create:status' && p.batchId===latest.creationBatchId);
    assert.equal(newStatus.result.status.title,'白鹿的信任');await checkAnchor(corrected,newStatus);
    assert.equal(latest.plans.filter(p=>p.task==='create:status').length,2);

    // C06. Observe real session state while the final request is still pending.
    await freshBatch(['sections','prompt','memory']);await click('#ai-create');
    const rejected='{"sections":{"unknown":"第一步未能采用的原稿"}}';
    await answer(rejected);await answer({name:'海雾',prompts:[{title:'雾',message:'海面起雾。'}]});
    await poll(()=>calls.length>received,'memory request held open');
    const running=await session();
    assert.equal(running.busy,true);
    assert.deepEqual(running.creationFailures.map(f=>[f.kind,f.rawReply]),[['sections',rejected]]);
    assert.deepEqual(running.plans.map(p=>p.task),['create:prompt']);
    await click('#ai-stop');received++;
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-retry-module=sections]:enabled'),'stopped with previous issue retained');
    await reload();
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-retry-module]')].map(b=>b.dataset.retryModule)),['sections']);
    await click('[data-view-module-output=sections]');
    await wait((q,text)=>document.querySelector(q)?.textContent.includes(text),'earlier rejected reply survived stop and reload',full,rejected);
    await click('[data-messages-close]');await click('[data-retry-module=sections]');
    await answer({sections:{style:'克制'}});
    await wait(()=>!NIJANStudio.running() && !document.querySelector('[data-batch-issue]') && !!document.querySelector('[data-create-module=sections]'),'single retry cleared just its own issue');
    await reload();
    const retriedPlans=await previewIds();
    assert.deepEqual(Object.keys(retriedPlans).sort(),['prompt','sections']);assert.equal(retriedPlans.prompt,running.plans[0].id);
    assert.equal(received,25);assert.equal(calls.length,25);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log('B09, C04 and C06: 11 further loopback requests. Anchor scope, detached continuation, stop, reload and retry verified. External requests: 0. Console errors: 0.');
  }finally{
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
