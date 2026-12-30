'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {BrowserWindow}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const phase='v1160-batch16b';
const suite=require('./desktop-fixture.cjs');
suite(phase,async({win,open,run,wait,click,input,file,download})=>{
  const api=win.webContents.debugger;
  const ready=q=>wait(s=>!!document.querySelector(s)?.getClientRects().length && !document.querySelector(s).disabled,q,q);
  const press=async q=>{await ready(q);await click(q);};
  const set=(q,v)=>run((q,v)=>{
    const el=document.querySelector(q);
    if(!el || el.disabled)throw Error('Missing '+q);
    el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,v);
  const install=()=>run(async()=>{
    await NIJANModel.ready;
    window.calls=[];window.answers=[];window.unexpected=[];window.writers=[];
    window.fetch=async(url,{body,signal})=>{
      if(url!=='https://offline.invalid/v1/chat/completions' || !answers.length){
        unexpected.push(String(url));throw Error('Unexpected request');
      }
      const wire=JSON.parse(body),data=JSON.parse(wire.messages[1].content);
      calls.push(data);writers.push(wire.model);
      const item=answers.shift();
      if(item.stream)return new Response(new ReadableStream({start(controller){
        const send=value=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(value)+'\n\n'));
        send({choices:[{delta:{reasoning_content:'Tide forecast'}}]});
        window.more=()=>send({choices:[{delta:{content:'{"content":"First pier. Cut'}}]});
        window.finishStream=()=>{
          send({choices:[{delta:{},finish_reason:'length'}],usage:{completion_tokens:8192,prompt_tokens_details:{cached_tokens:64}}});
          controller.close();
        };
        signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});
      }}),{headers:{'Content-Type':'text/event-stream'}});
      let result=item.data;
      if(item.hold)await new Promise(resolve=>{window.finishBatch=resolve;});
      if(item.outline){
        const {offset,count}=data.current;
        result={rows:data.reference.directory.slice(offset,offset+count).map(r=>({...r,
          comment:'Saved '+r.slot,category:'Port',summary:'Summary '+r.slot}))};
      }
      if(item.batch)result={world:{name:'Harbor',entries:data.worldBatch.titles.map(comment=>({comment,content:'Along '+comment,keys:[comment]}))}};
      return Response.json({choices:[{message:{content:item.raw ?? JSON.stringify(result)},finish_reason:item.cut?'length':'stop'}],
        ...(item.tokens?{usage:{completion_tokens:item.tokens}}:{})});
    };
  });
  const enqueue=(...items)=>run(values=>answers.push(...values),items);
  const idle=async()=>{
    await wait(()=>!NIJANStudio.running() && !answers.length,'all replies consumed');
    assert.deepEqual(await run(()=>unexpected),[]);
    await run(()=>NIJANStudio.flushPersist());
  };
  const reload=async()=>{
    await run(()=>NIJANStudio.flushPersist());
    const done=once(win.webContents,'did-finish-load');
    win.webContents.reload();await done;await waitForWorkbench(run,'index');await install();
  };
  async function fits(selector){
    for(const width of [320,390,1440]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport',width);
      const issues=await run(async extra=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return [...document.querySelectorAll('html,#stage,'+extra)].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
          .map(el=>[el.className || el.id,el.clientWidth,el.scrollWidth]);
      },selector);
      assert.deepEqual(issues,[],width+'px '+JSON.stringify(issues));
    }
  }
  const go=route=>run(r=>TAUI.go(r),route);
  const bp=key=>'[data-bp="'+key+'"]';
  const batch=key=>'[data-pair-batch="'+key+'"]';
  const stage=kind=>'[data-create-batch-'+kind+'] ';
  const option=(kind,key)=>stage(kind)+'[data-create-batch-field="'+key+'"]';
  const draft=kind=>run(kind=>TAStudioDrafts.findSaved(JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).creationBatchId,kind),kind);
  const start=async kind=>{
    await run(kind=>{
      NIJANStudio.selectKit();TAUI.go('studio');
      const boxes=[...document.querySelectorAll('[data-module]')];
      for(const box of boxes)box.checked=box.dataset.module===kind;
      boxes[0].dispatchEvent(new Event('change',{bubbles:true}));
    },kind);
    await input('#ai-brief','Harbor');
  };
  const language=lang=>run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
  async function checkLanguage(expand=false){
    assert.deepEqual(await run(expand=>{
      const translations={'#bp-title':expand?'按蓝图扩写新条目':'蓝图模式建新世界书','[data-bp=close]':'关闭',
        '[data-bp-view=simple]':'简洁视图','[data-bp-view=advanced]':'高级视图','.bp-live summary':'思考过程',
        '.bp-live [data-bp=open-messages]':'在系统消息中心查看'};
      if(expand)translations['[data-bp=stop]']='停止';
      else Object.assign(translations,{'[data-bp=manual]':'手动编辑目录','[data-bp=outline]':'生成目录蓝图'});
      ['骨架与原料','目录蓝图','逐条精写','体检与入库'].forEach((key,i)=>translations['[data-bp-step="'+(i+1)+'"]']=key);
      const mismatches=Object.entries(translations).filter(([q,key])=>!document.querySelector(q)?.textContent.includes(TAUI.t(key)));
      if(!expand)for(const key of ['世界书名称','本次世界观总纲','目标角色卡']){
        if(!document.querySelector('.bp-body').textContent.includes(TAUI.t(key)))mismatches.push(key);
      }
      return mismatches;
    },expand),[]);
  }
  async function staleNote(action){
    const before=await run(()=>calls.length);
    await input('[data-pair-note]','Only scenario');
    await ready('[data-pair-batch-card][data-status=stale]');
    assert.deepEqual(await run(()=>{
      const box=document.querySelector('[data-pair-batch-card]');
      return [[...box.querySelectorAll('[data-pair-batch]')].map(b=>b.dataset.pairBatch),
        box.querySelector('[data-no-translate]').textContent,box.textContent.includes(TAUI.t('修改要求已变化，请放弃本次规划后重新规划。'))];
    }),[['discard'],'Polish',true]);
    await input('[data-pair-note]','Polish');await ready(batch(action));
    assert.equal(await run(()=>calls.length),before);
  }
  async function restore(packet,mode){
    await go('backup');await file(packet);await press('#load-backup');await ready('[data-restore-sessions]');
    assert.equal(await run(()=>document.querySelector('[data-restore-sessions]').checked),false);
    await click('[data-restore-sessions]');await press('#modal-root [data-act='+mode+']');
    await wait(mode=>!document.querySelector('#app').inert && !document.querySelector('#modal-root.show') &&
      document.querySelector('[data-verification-sessions]')?.dataset.verificationSessions===mode &&
      document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'verified '+mode,mode);
  }
  async function reopen(id){
    await go('studio');await ready('.creation-sessions');
    await run(id=>TACreationSessionsPanel.open(id),id);
    await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId===id,'reopened session',id);
  }
  async function roundTrip(kind){
    const world=kind==='world',box=stage(world?'world':'card'),resume=box+'[data-create-batch-action=resume]';
    const id=await run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
    const before=await run(()=>calls.length);
    await go('backup');await ready('#save-backup');
    if(!await run(()=>document.querySelector('[data-backup-sessions]').checked))await click('[data-backup-sessions]');
    const packet=JSON.parse((await download('#save-backup')).bytes.toString('utf8'));
    const work=packet.workState,row=work.creationSessions.find(s=>s.id===id),original=row.drafts.adaptive[kind].progress;
    const source=work.drafts.find(d=>d.plan.id===original.planId).plan;
    assert.equal(source.adaptive.cursor,world?1:2);assert.equal(source.adaptive.batchId,row.drafts.creationBatchId);
    if(world){
      const old=structuredClone(packet);
      delete old.workState.drafts.find(d=>d.plan.id===source.id).plan.adaptive;
      await restore(old,'replace');await reopen(id);await ready(box+'[data-create-batch-status=missing] [role=alert]');
      const prior=await draft(kind);
      await press('#ai-create');await idle();
      assert.equal(await run(()=>calls.length),before);assert.deepEqual((await draft(kind)).operations,prior.operations);
      await ready(box+'[data-create-batch-action=clear]');
    }
    for(const mode of ['replace','merge']){
      if(mode==='merge')row.title='Conflicting copy '+kind;
      await restore(packet,mode);
      const saved=await run(async(id,title,merge)=>{
        const sessions=await TACreationSessions.list();
        return sessions.find(s=>merge?s.title===title:s.id===id);
      },id,row.title,mode==='merge');
      assert.ok(saved,mode+' '+kind);
      const progress=saved.drafts.adaptive[kind].progress;
      if(mode==='merge'){
        assert.notEqual(saved.id,id);assert.match(String(progress.batchId),/~backup/);assert.match(String(progress.planId),/~backup/);
      }
      assert.equal(progress.batchId,saved.drafts.creationBatchId);
      assert.equal(progress.status,original.status);assert.equal(progress.cursor,original.cursor);
      await reopen(saved.id);await ready(resume);
      if(!world)await ready(box+'[data-create-batch-action=skip]');
      const copy=await draft(kind);
      assert.equal(copy.id,progress.planId);assert.equal(copy.adaptive.planId,copy.id);
      assert.equal(copy.adaptive.batchId,progress.batchId);assert.equal(copy.adaptive.cursor,progress.cursor);
      assert.equal(await run(()=>calls.length),before);
    }
    console.log('Release R1 · '+kind+' preview, verification, replacement and renamed merge kept the cursor without automatic requests.');
    return id;
  }
  async function outlineRecovery(){
    const slot=i=>({category:'Bay',comment:'Saved '+i,keys:['Dock'],constant:false,position:'at_depth',
      depth:0,order:i,length:'short',summary:'Dock '+i});
    for(const cold of [false,true]){
      await press('[data-blueprint-new]');
      if(await run(()=>!!document.querySelector('[data-bp=clear]') && !document.querySelector('[data-bp=outline]'))){
        await press(bp('clear'));await press(bp('confirm'));
      }
      await ready(bp('outline'));
      await enqueue({raw:'{"rows":['+JSON.stringify(slot(0))+','+JSON.stringify(slot(1))+',{"comment":"cut',cut:true});
      await press(bp('outline'));await ready(bp('continue-outline'));
      assert.ok(await run(()=>document.querySelector('[data-bp-outline-pending]').textContent.includes(
        TAUI.t('bp.outlinePending',{offset:2,total:5}))));
      assert.deepEqual(await run(()=>calls.at(-1).current),{stage:'outline',offset:0,count:5});
      if(cold){
        await press(bp('close'));await ready('[data-blueprint-new]');await reload();
        await press('[data-blueprint-new]');await press(bp('restore'));await ready(bp('continue-outline'));
        assert.equal(await run(()=>calls.length),0);
      }
      await enqueue({data:{rows:[slot(2),slot(3),slot(4)]}});
      await press(bp('continue-outline'));await ready('.bp-row [data-bp-field=comment]');
      assert.deepEqual(await run(()=>calls.at(-1).current),{stage:'outline',offset:2,count:3});
      assert.deepEqual(await run(()=>[...document.querySelectorAll('.bp-row [data-bp-field=comment]')].map(el=>el.value)),
        [0,1,2,3,4].map(i=>slot(i).comment));
      await press('[data-bp-step="1"]');
      assert.equal(await run(()=>!!document.querySelector('[data-bp-outline-pending]')),false);
      await press(bp('clear'));await press(bp('confirm'));await ready(bp('outline'));
      await press(bp('close'));await ready('[data-blueprint-new]');await idle();
    }
    console.log('Release R1 · visible outline checkpoints resumed just rows 3–5 live and after reload.');
  }
  const sessionId=()=>run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
  const session=id=>run(id=>TACreationSessions.get(id),id);
  const batchAction=(kind,key)=>stage(kind==='world'?'world':'card')+'[data-create-batch-action="'+key+'"]';
  const directory={data:{name:'Harbor',rows:Array.from({length:6},(_,i)=>'Pier '+i)}};
  const cardSteps=[{data:{character:{name:'Keeper'}}},{data:{character:{first_mes:'Hello'}}}];
  async function staged(kind,instructions=true){
    await press('#ai-create-new');await start(kind);
    const box=kind==='world'?'world':'card';
    await press(stage(box)+'summary');await press(option(box,'enabled'));
    if(kind==='world'){
      await set(option(box,'count'),6);await set(option(box,'length'),'short');
    }else{
      await set(option(box,'alternateCount'),0);
      if(instructions)await press(option(box,'includeInstructions'));
    }
  }
  async function checkBackup(id,kind,exportFiles=false){
    await run(()=>NIJANStudio.flushPersist());
    const row=await session(id),plan=await draft(kind);
    if(exportFiles)await go('backup');
    for(const includeSessions of [false,true]){
      let exported;
      if(exportFiles){
        await ready('#save-backup');
        if(await run(()=>document.querySelector('[data-backup-sessions]').checked)!==includeSessions)
          await click('[data-backup-sessions]');
        exported=JSON.parse((await download('#save-backup')).bytes.toString('utf8')).workState;
        assert.ok(exported);assert.equal(Object.hasOwn(exported,'creationSessions'),includeSessions);
      }
      const result=await run(async(includeSessions,id,planId,kind,exported)=>{
        const state=exported ?? (await TALibraryDB.workingState(true,false,{includeSessions})).state;
        const packet=TAWorkBackup.normalize(state);
        const saved=packet.drafts.find(d=>d.plan.id===planId)?.plan;
        const session=packet.creationSessions?.find(r=>r.id===id);
        return [saved?.id,saved?.adaptive,session?.drafts.adaptive?.[kind]?.progress];
      },includeSessions,id,plan.id,kind,exported);
      assert.deepEqual(result,[plan.id,plan.adaptive,includeSessions?row.drafts.adaptive?.[kind]?.progress:undefined]);
    }
    if(exportFiles){await go('studio');await ready('#ai-create');}
  }
  async function forkBatch(kind){
    await staged(kind);
    const world=kind==='world',resume=batchAction(kind,'resume');
    if(world)await enqueue(directory,{cut:true,raw:'{"world":{"name":"Harbor","entries":[{"comment":"Pier 0","content":"Sea."},{"comment":"Cut'},
      {cut:true,raw:'{"world":{'},{cut:true,raw:'{"world":{'});
    else await enqueue(...cardSteps,{data:{character:{name:'Invalid final pass'}}});
    await press('#ai-create');await idle();await ready(resume);
    const original=await sessionId(),source=await draft(kind);
    const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,
      contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    const other=(fn,...args)=>peer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    try{
      await peer.loadFile(require('node:path').resolve(__dirname,'../index.html'));
      await waitForWorkbench(other,'index');await other(()=>TAUI.go('studio'));
      const pin='[data-session-pin="'+original+'"]';
      await poll(()=>other(q=>!!document.querySelector(q+':enabled')?.getClientRects().length,pin),'peer session');
      await other(q=>document.querySelector(q).click(),pin);
      await poll(()=>other(q=>document.querySelector(q)?.getAttribute('aria-pressed')==='true',pin),'peer pinned');
    }finally{peer.destroy();}
    const pinned=await session(original);
    await input('#ai-brief','My local revision');
    assert.equal(await run(()=>NIJANStudio.flushPersist()),false);
    await press('[data-session-fork]');
    await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId!==id &&
      !document.querySelector('[data-session-conflict]:not([hidden])'),'fork complete',original);
    const id=await sessionId();
    await reload();await ready(resume);
    if(!world)await ready(batchAction(kind,'skip'));
    const plan=await draft(kind),progress=(await session(id)).drafts.adaptive[kind].progress;
    assert.equal(await sessionId(),id);assert.equal(await run(()=>calls.length),0);
    assert.notEqual(plan.batchId,source.batchId);assert.notEqual(plan.id,source.id);
    assert.equal(plan.adaptive.batchId,plan.batchId);assert.equal(plan.adaptive.planId,plan.id);
    assert.equal(progress.batchId,plan.batchId);assert.equal(progress.planId,plan.id);
    assert.equal(progress.cursor,world?1:2);assert.equal(progress.status,world?'paused':'failed');
    assert.deepEqual(plan.result,source.result);await checkBackup(id,kind,true);
    if(world)await enqueue({batch:true},{batch:true},{batch:true});
    else await enqueue({data:{character:{system_prompt:'Guide'}}});
    await press(resume);await idle();
    const final=await draft(kind);
    assert.equal(final.adaptive.done,true);
    assert.deepEqual(await run(world=>calls.map(c=>world?c.worldBatch.count:c.characterPass.pass),world),world?[1,2,2]:[4]);
    if(world)assert.equal(final.operations[0].value.entries[0].content,'Sea.');
    else assert.equal(final.operations[0].value.name,'Keeper');
    assert.deepEqual(await session(original),pinned);
    assert.deepEqual(await run((batch,kind)=>TAStudioDrafts.findSaved(batch,kind),source.batchId,kind),source);
    if(world){
      // Simulate a copy written by the previous build, with only a corrupt shelf cursor.
      await run(async(id,batch)=>{
        const damaged=structuredClone(TAStudioDrafts.findSaved(batch,'world'));
        damaged.adaptive.batchId='old-batch';
        await TAStudioDrafts.keep(damaged,true);
        const row=await TACreationSessions.get(id);delete row.drafts.adaptive;
        await TACreationSessions.save(row);
      },id,plan.batchId);
      await reload();await reopen(id);await ready(batchAction(kind,'clear'));
      await press('#ai-create');await idle();
      assert.equal(await run(()=>calls.length),0);
      await press(batchAction(kind,'clear'));
      await wait(()=>!document.querySelector('[data-create-batch-action=clear]'),'cursor cleared');
      await reload();await ready('#ai-create');
      assert.equal((await draft(kind)).adaptive,undefined);
      assert.deepEqual((await draft(kind)).operations,final.operations);await checkBackup(id,kind,true);
    }
    console.log('Release R2 · '+kind+' conflict fork, zero-call reload, backup and continuation preserved both owners.');
  }
  async function terminalSave(kind){
    const world=kind==='world',retry=batchAction(kind,'retry-save');
    await staged(kind);
    await run(kind=>{
      const save=TACreationSessions.save;
      window.failedWrites=0;window.storageOffline=true;
      TACreationSessions.save=async(...args)=>{
        if(storageOffline && args[0].drafts?.adaptive?.[kind]?.progress?.done){
          failedWrites++;
          if(kind==='world')window.storageOffline=false;
          throw Error('保存当前会话失败，请重试。');
        }
        return save(...args);
      };
    },kind);
    if(world)await enqueue(directory,{batch:true},{batch:true});
    else await enqueue(...cardSteps,{data:{character:{system_prompt:'Guide'}}});
    await press('#ai-create');await idle();await ready(retry);
    const id=await sessionId(),plan=await draft(kind),count=await run(()=>calls.length);
    assert.equal(plan.adaptive.done,true);assert.equal(plan.adaptive.status,'completed');
    assert.equal(plan.adaptive.cursor,world?6:3);
    assert.ok(await run(()=>failedWrites>0));
    if(world){
      const pending=(await session(id)).drafts.adaptive.world.progress;
      assert.ok(pending.done && pending.error);assert.equal(pending.status,'completed');
    }else{
      const failures=await run(()=>failedWrites);
      await press(retry);await wait(n=>failedWrites>n,'retry still offline',failures);await ready(retry);
    }
    await checkBackup(id,kind);
    await run(()=>{window.storageOffline=false;});await press(retry);
    await wait(q=>!document.querySelector(q),'session written',retry);
    const saved=(await session(id)).drafts.adaptive[kind].progress;
    assert.ok(saved.done && !saved.error);assert.equal(saved.status,'completed');assert.equal(saved.step,plan.adaptive.step);
    assert.equal(await run(()=>calls.length),count);
    await reload();await ready('#ai-create');assert.equal(await run(()=>calls.length),0);
    assert.deepEqual(await draft(kind),plan);await checkBackup(id,kind,true);
    console.log('Release R2 · '+kind+' final session write retried without a new model request.');
  }
  async function deletedRow(){
    await staged('world');
    const id=await sessionId(),action=key=>batchAction('world',key);
    await enqueue(directory,{batch:true,hold:true});await press('#ai-create');
    await wait(()=>!!window.finishBatch,'writing first page');
    await press(action('pause'));await run(()=>finishBatch());await idle();
    const plan=await draft('world');
    const progress=()=>run(()=>document.querySelector('[data-create-batch-world] [data-create-batch-status] strong')?.innerText);
    assert.equal(await progress(),'已暂停 · 4 / 6');
    await press('[data-plan="'+plan.id+'"] [data-remove-entry]');await ready(action('refill'));
    assert.equal(await progress(),'已暂停 · 已执行 4 / 6 · 草稿实存 3 条');
    await checkBackup(id,'world');await reload();await ready(action('refill'));
    assert.equal(await progress(),'已暂停 · 已执行 4 / 6 · 草稿实存 3 条');
    assert.equal(await run(()=>calls.length),0);
    await enqueue({batch:true});await press(action('resume'));await idle();
    assert.deepEqual(await run(()=>calls.map(c=>c.worldBatch.titles)),[['Pier 4','Pier 5']]);
    assert.equal(await progress(),'已完成 · 已执行 6 / 6 · 草稿实存 5 条');
    await checkBackup(id,'world');
    assert.equal(await run(q=>document.querySelector(q).innerText,action('refill')),'补齐缺口条目（+1）');
    await enqueue({data:{name:'Harbor',rows:['Pier 6']}},{batch:true});await press(action('refill'));await idle();
    assert.deepEqual(await run(()=>calls.slice(1).map(c=>c.worldOutline?.count ?? c.worldBatch.titles)),[1,['Pier 6']]);
    assert.deepEqual((await draft('world')).result.world.entries.map(e=>e.comment),directory.data.rows.slice(1).concat('Pier 6'));
    assert.equal(await progress(),'已完成 · 6 / 6');await checkBackup(id,'world');
    console.log('Release R2 · deletion survived reload and normal continuation, only an explicit refill requested one more entry.');
  }
  async function clearAfterFailedSave(){
    await staged('world');await enqueue(directory,{batch:true},{batch:true});await press('#ai-create');await idle();
    const id=await sessionId(),original=await draft('world'),clear=batchAction('world','clear');
    await run(async(id,batch)=>{
      const plan=structuredClone(TAStudioDrafts.findSaved(batch,'world')),session=await TACreationSessions.get(id);
      for(const p of [plan.adaptive,session.drafts.adaptive.world.progress])Object.assign(p,{batchId:'old',planId:'old'});
      await TAStudioDrafts.keep(plan,true);await TACreationSessions.save(session);
    },id,original.batchId);
    await reload();await reopen(id);await ready(clear);
    await run(id=>{
      const save=TACreationSessions.save;
      TACreationSessions.save=async(...args)=>{
        if(args[0].id===id && !args[0].drafts.adaptive?.world?.progress){
          TACreationSessions.save=save;window.clearFailed=true;throw Error('保存当前会话失败，请重试。');
        }
        return save(...args);
      };
    },id);
    await press(clear);
    await wait(()=>window.clearFailed && !document.querySelector('.ai-workbench').inert,'session write failed after clearing draft');
    const warning=stage('world')+'[data-create-batch-status=missing] [role=alert]';
    await ready(warning);await ready(clear);
    const cleared=await draft('world');assert.equal(cleared.adaptive,undefined);
    assert.equal((await session(id)).drafts.adaptive.world.progress.batchId,'old');
    assert.equal(await run(()=>calls.length),0);
    await reload();await ready(warning);await ready(clear);
    assert.equal(await run(()=>calls.length),0);
    await reopen(id);await ready(warning);await press(clear);
    await wait(q=>!document.querySelector(q),'retried session clear',clear);
    assert.equal((await session(id)).drafts.adaptive.world.progress,undefined);
    assert.equal((await draft('world')).draftRevision,cleared.draftRevision);
    assert.deepEqual((await draft('world')).operations,original.operations);
    assert.equal(await run(()=>calls.length),0);await checkBackup(id,'world',true);
    console.log('Release R3 · clear survived a failed session save and reload, then restored both backups without rewriting the draft or calling the model.');
  }
  async function worldRepairs(){
    await go('studio');await staged('world');await set(option('world','count'),9);await install();
    const id=await sessionId(),action=key=>batchAction('world',key);
    const rows=Array.from({length:9},(_,i)=>'Wharf '+i);
    const wrong={data:{world:{name:'Harbor',entries:[{comment:'Wrong',content:'Invalid',keys:['wrong']}]}}};
    await enqueue({data:{name:'Harbor',rows}},{batch:true},wrong);await press('#ai-create');await idle();
    const picker='[data-create-batch-model=world] [data-profile-id]';
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await language(lang);await ready(picker);
      for(const [key,label] of [['retry-model','调整模型重试'],['halve','减半批量重试'],['skip','跳过本批并继续']]){
        assert.ok(await run((q,label)=>document.querySelector(q).textContent===TAUI.t(label),action(key),label),lang+' '+key);
      }
      await fits('[data-create-batch-world],[data-create-batch-status],[data-create-batch-model]');
    }
    // Change the registry after the failure without remounting the panel or
    // focusing its picker (which would separately refresh the options).
    const selected=await run(async q=>{
      const select=document.querySelector(q),config=NIJANModel.load(),prior=NIJANModel.profiles().find(row=>row.active).id;
      NIJANModel.newProfile('Alternate');NIJANModel.save({...config,model:'alternate-draft'});
      const alternate=NIJANModel.profiles().find(row=>row.active).id;
      NIJANModel.selectProfile(prior);await NIJANModel.flushCredentials();
      NIJANStudio.paintConnection();
      if(select!==document.querySelector(q) || ![...select.options].some(o=>o.value===alternate && !o.disabled))
        throw Error('Missing new profile on the mounted retry picker');
      return alternate;
    },picker);
    await set(picker,selected);
    assert.deepEqual(await run(async(q,id)=>{
      const select=document.querySelector(q);
      NIJANModel.save({model:'alternate'},id);await NIJANModel.flushCredentials();
      TACreationAdaptive.paintConnection(true);
      const disabled=select.disabled;
      NIJANStudio.paintConnection();
      return [disabled,select.disabled,select.value,select.selectedOptions[0].textContent,NIJANModel.load().model];
    },picker,selected),[true,false,selected,'Alternate · alternate','writer']);
    await enqueue(wrong);await press(action('retry-model'));await idle();
    await set(picker,selected);await enqueue({batch:true},wrong);await press(action('halve'));await idle();
    assert.deepEqual(await run(()=>calls.slice(2).map(c=>c.worldBatch.count)),[4,4,2,3]);
    assert.deepEqual(await run(()=>[...writers.slice(3),NIJANModel.load().model]),['alternate','alternate','writer','writer']);
    await enqueue({batch:true});await press(action('skip'));await idle();
    assert.deepEqual(await run(()=>calls.at(-1).worldBatch.titles),rows.slice(7));
    await enqueue({data:{name:'Harbor',rows:[rows[6]]}},{batch:true});await press(action('refill'));await idle();
    const final=await draft('world');
    assert.equal(final.adaptive.done,true);assert.equal(final.operations[0].value.entries.length,9);
    assert.equal(new Set(final.operations[0].value.entries.map(e=>e.comment)).size,9);
    await checkBackup(id,'world');
    console.log('16.5B · live retry profile refresh, one-off model, halved size, skip, refill and six-language layouts passed.');
  }
  async function pausedRefill(count,retry){
    await staged('world');await set(option('world','count'),count);await install();
    const id=await sessionId(),action=key=>batchAction('world',key);
    const rows=Array.from({length:count+1},(_,i)=>'Pier '+i);
    for(let i=0;i<count;i+=12)await enqueue({data:{name:'Harbor',rows:rows.slice(i,Math.min(i+12,count))}});
    await enqueue({batch:true,hold:true});await press('#ai-create');
    await wait(()=>calls.at(-1)?.worldBatch?.count===4 && !!window.finishBatch,'first four entries');
    await press(action('pause'));await run(()=>finishBatch());await idle();
    const first=await draft('world'),remove='[data-plan="'+first.id+'"] [data-remove-entry]';
    await press(remove);await ready(action('refill'));
    if(retry){
      const start=await run(()=>calls.length);
      await enqueue({data:{world:{name:'Harbor',entries:[{comment:'Wrong',content:'Wrong',keys:['wrong']}]}}});
      await press(action('refill'));await idle();
      assert.deepEqual(await run(n=>calls.slice(n).map(c=>c.worldBatch?.titles),start),[['Pier 4']]);
      if(retry==='reopen'){
        await checkBackup(id,'world',true);
        await reload();await reopen(id);
        assert.equal(await run(()=>calls.length),0);
      }
      await ready(action('resume'));
      const failed=(await session(id)).drafts.adaptive.world.progress;
      assert.equal(failed.status,'failed');assert.equal(failed.cursor,3);assert.equal(failed.stopAt,4);
      assert.equal((await draft('world')).adaptive.stopAt,4);
      assert.equal(await run(q=>document.querySelector(q).innerText,action('resume')),'重试本阶段');
    }
    const before=await run(()=>calls.length);
    await enqueue({batch:true});await press(action(retry?'resume':'refill'));await idle();
    await ready(action('resume'));
    assert.deepEqual(await run(n=>calls.slice(n).map(c=>c.worldBatch?.titles),before),[['Pier 4']]);
    const saved=await draft('world');
    assert.equal(saved.adaptive.cursor,4);assert.equal(saved.adaptive.status,'paused');
    assert.ok(!Object.hasOwn(saved.adaptive,'stopAt'));
    assert.equal(saved.operations[0].value.entries.length,4);
    assert.deepEqual((await session(id)).drafts.adaptive.world.progress,saved.adaptive);
    assert.equal(await run(()=>document.querySelector('[data-create-batch-status] strong').innerText),'已暂停 · 4 / '+count);
    await checkBackup(id,'world',true);await reload();await ready(action('resume'));
    assert.equal(await run(()=>calls.length),0);
    await enqueue({data:{name:'Harbor',rows:[rows[count]]}});
    for(let left=count-4,size=2;left>0;left-=size,size=Math.min(4,size+1))await enqueue({batch:true});
    await press(action('resume'));await idle();
    assert.deepEqual(await run(()=>[calls[0].worldOutline.count,calls.slice(1).flatMap(c=>c.worldBatch.titles)]),[1,rows.slice(5)]);
    const finished=await draft('world');
    assert.equal(finished.adaptive.status,'completed');
    assert.deepEqual(finished.operations[0].value.entries.map(e=>e.comment),rows.slice(1));
    await checkBackup(id,'world',true);
    if(count===6 && !retry){
      await language('ru');
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width:320,height:860,deviceScaleFactor:1,mobile:false});
      await wait(()=>innerWidth===320,'Russian narrow layout');
      for(let n=5;n>0;n--){
        await press(remove);
        await wait(n=>document.querySelector('[data-create-batch-status] strong')?.innerText.endsWith('Записей в черновике '+n),
          'Russian actual count '+n,n);
        assert.deepEqual(await run(async()=>{
          await document.fonts.ready;
          return [...document.querySelectorAll('html,#stage,[data-create-batch-world],[data-create-batch-status],[data-create-batch-action]')]
            .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.tagName);
        }),[]);
      }
      await api.sendCommand('Emulation.clearDeviceMetricsOverride');await language('zh');
      console.log('Release R3 · Russian draft counts 5 through 1 fit at 320px.');
    }
    console.log((retry?'Release R4 · failed refill retry ('+retry+')':'Release R3 · refill')+
      ' at 4/'+count+' sent one entry, paused through reload, then resumed only '+(count-4)+' remaining entries.');
  }
  async function unrelatedDraft(){
    const before=await run(()=>calls.length);
    assert.equal(await run(async()=>{
      const result={world:{name:'Other',entries:[{comment:'Port',content:'Landing.'}]}};
      const plan=NIJANAI.proposal(TAUI.state.lib,'create:world',result,{brief:'Other work'});
      Object.assign(plan,{batchId:'no-owned-session',result,creationInput:{modules:['world'],brief:'Other work'}});
      await TAStudioDrafts.keep(plan);
      return NIJANStudio.openDraft(plan.id);
    }),true);
    await ready('#ai-create');
    assert.deepEqual(await run(()=>[document.querySelector('#ai-brief').value,
      !!document.querySelector('[data-create-batch-status]'),calls.length]),['Other work',false,before]);
    console.log('Release R3 · opening an unrelated draft without a session did not inherit batch progress.');
  }
  async function closeInFlight(){
    await press('#ai-create-new');await start('world');
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.worldBooks=[{id:0,name:'Book',entries:Array.from({length:17},(_,id)=>({...TAWorldEditor.createEntry(),
        id,comment:'Input '+id,keys:['Unique'+id],content:'Local '+id}))}];
      await TAUI.commitLibrary(TAStore.verify(lib));
    });
    await press('[data-blueprint-new]');await ready('[data-bp-field=sourceBookId]');
    await set('[data-bp-field=sourceBookId]','0');await press(bp('extract'));
    await wait(()=>TAWorldBlueprint.load()?.rows.length===17,'17 slots');
    const id=await sessionId();
    await enqueue({outline:true},{stream:true});await press(bp('outline'));
    await wait(()=>calls.at(-1)?.current?.offset===12 && !!window.finishStream,'second page in flight');
    assert.deepEqual(await run(()=>calls.slice(-2).map(c=>[c.current.offset,c.current.count])),[[0,12],[12,5]]);
    await press(bp('close'));await press(bp('confirm'));await ready('[data-blueprint-new]');
    const saved=(await session(id)).blueprint;
    assert.equal(saved.outlinePending.offset,12);assert.equal(saved.rows[0].comment,'Input 0');
    await reload();await press('[data-blueprint-new]');await press(bp('restore'));
    await enqueue({outline:true});await press(bp('continue-outline'));await ready('.bp-row');
    assert.deepEqual(await run(()=>calls.map(c=>[c.current.offset,c.current.count])),[[12,5]]);
    await enqueue({data:{content:'First.'}},{stream:true});await press(bp('start'));
    await wait(()=>calls.length===3 && !!window.finishStream,'second entry in flight');
    await run(()=>{
      const save=TACreationSessions.save;
      TACreationSessions.save=async(...args)=>{
        const rows=args[0].blueprint?.rows;
        if(rows?.[0].state==='done' && rows[1].state==='idle'){
          TACreationSessions.save=save;throw Error('保存当前会话失败，请重试。');
        }
        return save(...args);
      };
    });
    await press(bp('close'));await press(bp('confirm'));
    await wait(()=>document.querySelector('.bp-confirm')?.innerText.includes('断点未保存'),'late cancellation save warning');
    await press(bp('cancel'));await ready('[data-bp-unsaved]:not([hidden])');
    await ready('[data-bp-step="2"]');await press('[data-bp-step="2"]');
    await press(bp('close'));await ready('[data-blueprint-new]');
    const final=(await session(id)).blueprint;
    assert.equal(final.rows[0].content,'First.');assert.equal(final.rows[1].state,'idle');
    assert.equal(final.outlinePending,undefined);await idle();
    console.log('Release R2 · confirmed close retained 12/17, failed queue save warned and cancellation kept the panel open.');
  }
  async function pinTransport(){
    const pin='Local passage '+('selection stays on this device. '.repeat(10))+'End.';
    await run(async pin=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.writingReferences=[{id:0,edition:'one',...TAWritingReferences.fromText('Source',pin,'world'),
        priority:'verbatim',targetSlot:'card:description'}];
      lib.characters[0].description=pin;
      await TAUI.commitLibrary(TAStore.verify(lib));
    },pin);
    const selectPin=async()=>{
      for(const q of ['[data-writing-references]','[data-writing-document="0"]']){
        await ready(q);await run(q=>{document.querySelector(q).open=true;},q);
      }
      await press('[data-writing-part]');await ready('[data-verbatim-badge]');
    };
    const note='Keep '+pin;
    await run(()=>NIJANStudio.openPair('character',0));await ready('[data-pair-note]');await selectPin();
    await input('[data-pair-note]',note);await press('[data-pair-batch-mode]');
    const group={title:'Scenario',rationale:'Edit',cardFields:['scenario'],entryIds:[],allowAddEntries:false};
    await enqueue({data:{summary:'Plan',groups:[group]}});
    await press('[data-pair-action=revise]');await idle();await ready(batch('confirm'));
    assert.equal(await run(()=>document.querySelector('[data-pair-batch-card] [data-no-translate]').textContent),note);
    await input('[data-pair-note]','Change');await ready(batch('discard'));
    assert.equal(await run(()=>!!document.querySelector('[data-pair-batch=confirm]')),false);
    await input('[data-pair-note]',note);await ready(batch('confirm'));
    await enqueue({data:{summary:'Edit',suggestions:[{title:'Align',advice:'Quiet',
      sources:[{target:'character',id:0,field:'scenario',quote:'Harbor.'}],
      changes:[{target:'character',id:0,field:'scenario',value:'The harbor.'}]}]}});
    await press(batch('confirm'));await idle();await ready('[data-pair-batch-card][data-status=completed]');
    assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),note);
    await press('[data-mode=create]');
    for(const kind of ['world','character']){
      await staged(kind,false);await selectPin();await input('#ai-brief',note);
      if(kind==='world')await enqueue(directory,{batch:true},{batch:true});
      else await enqueue({data:{character:{name:'Pilot-N',description:'[[QV_PIN:1]]'}}},cardSteps[1]);
      await press('#ai-create');await idle();
      const plan=await draft(kind);
      assert.equal(plan.creationInput.brief,note);
      assert.equal(await run(()=>document.querySelector('#ai-brief').value),note);
      if(kind==='character')assert.equal(plan.operations[0].value.description,pin);
    }
    const result=await run(pin=>{
      const history=NIJANModel.history(),messages=sessionStorage.getItem('quilvori.system-messages.v1');
      return {fields:calls.map(c=>c.instruction || c.brief),masked:calls.every(c=>c.writingReferences[0].placeholder==='[[QV_PIN:1]]'),
        leaked:JSON.stringify([calls,history.map(r=>[r.scope,r.workBrief]),messages]).includes(pin),
        brief:history.some(r=>r.workBrief==='Keep [[QV_PIN:1]]'),message:messages.includes('[[QV_PIN:1]]')};
    },pin);
    assert.deepEqual(result,{fields:Array(7).fill('Keep [[QV_PIN:1]]'),masked:true,leaked:false,brief:true,message:true});
    console.log('Release R2 · repeated selections stayed out of seven requests, scopes, work briefs and messages. Local input and confirmation survived.');
  }
  async function pinBoundaries(){
    const passage='Local manuscript '+('At night the ferries stop. '.repeat(11))+'Private last line.';
    const memo='Keep the night watch at the old tower. Only the captain remembers the signal.'.padEnd(94,'!');
    const short='Q3-LOCAL-8892',bodies=[passage+'\r\n',memo,short+' '.repeat(13)];
    await run(async bodies=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Pilot',description:bodies[0].trim(),scenario:'Harbor.'}];
      lib.writingReferences=bodies.map((body,id)=>({id,edition:'r3',...TAWritingReferences.fromText('File '+id,body,'world'),
        priority:'verbatim'}));
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    },bodies);
    await reload();
    const select=async()=>{
      await ready('[data-writing-references]');await run(()=>{document.querySelector('[data-writing-references]').open=true;});
      for(const id of [0,1,2]){
        const doc='[data-writing-document="'+id+'"]';
        await ready(doc);await run(q=>{document.querySelector(q).open=true;},doc);
        await press(doc+' [data-writing-part]');await ready(doc+' [data-verbatim-badge]');
      }
      await input('[data-writing-note="1"]',memo);
    };
    await run(()=>NIJANStudio.openPair('character',0));await ready('[data-pair-note]');await select();
    await input('[data-pair-note]','Keep '+bodies[0]);await press('[data-pair-batch-mode]');
    const group={title:'Description',rationale:'Edit',cardFields:['description'],entryIds:[],allowAddEntries:false};
    await enqueue({data:{summary:'Plan',groups:[group]}});
    await press('[data-pair-action=revise]');await idle();await ready(batch('confirm'));
    const token='[[QV_PIN:1]]',tokens=[token,'[[QV_PIN:2]]','[[QV_PIN:3]]'];
    await enqueue({data:{summary:'Edit',suggestions:[{title:'Align',advice:'Quiet',
      sources:[{target:'character',id:0,field:'description',quote:token}],
      changes:[{target:'character',id:0,field:'description',value:'Edited '+token}]}]}});
    await press(batch('confirm'));await idle();await ready('[data-pair-batch-card][data-status=completed]');
    const edit=(await session(await sessionId())).drafts.plans.find(p=>p.batchReview).operations[0];
    assert.equal(edit.before,passage);assert.equal(edit.after,'Edited '+passage);
    assert.deepEqual(await run(()=>calls.map(c=>[c.card.id,c.card.description,c.instruction])),
      Array(2).fill([0,token,'Keep '+token]));
    await press('[data-mode=create]');
    await staged('character',false);await select();await input('#ai-brief',passage);
    await enqueue({data:{character:{name:'Pilot',description:tokens.join('|')}}},cardSteps[1]);
    await press('#ai-create');await idle();
    const card=await draft('character');
    assert.equal(card.operations[0].value.description,bodies.join('|'));
    assert.equal(card.creationInput.brief,passage);
    const preview=await run(id=>{
      const el=document.querySelector('[data-plan="'+id+'"] [data-writing-draft-sources]');
      return [...el.querySelectorAll('blockquote')].map(q=>q.textContent);
    },card.id);
    assert.deepEqual(preview,await run(bodies=>calls[2].writingReferences.flatMap((r,i)=>[r.excerpts[0].text,bodies[i]]),bodies));
    const panel='[data-plan="'+card.id+'"] ';
    await enqueue({data:{findings:[]}});await press(panel+'[data-writing-review]');await idle();await ready(panel+'[data-writing-report]');
    assert.equal(await run(()=>calls.at(-1).fields.description),tokens.join('|'));
    // Individual character passes are not standalone archive records.
    assert.deepEqual(await run(plan=>plan.creationInput.writingSelections.map(TAWritingReferences.pinText),card),bodies);
    assert.ok((await draft('character')).writingReport.stamp);
    await staged('world');await select();await input('#ai-brief',passage);
    const id=await sessionId(),action=key=>batchAction('world',key);
    await enqueue(directory,{hold:true,data:{world:{name:'Harbor',entries:directory.data.rows.slice(0,4)
      .map((comment,i)=>({comment,content:i===3?tokens.join('|'):'Local '+i,keys:[comment]}))}}});
    await press('#ai-create');await wait(()=>calls.at(-1)?.worldBatch?.count===4 && !!window.finishBatch,'pinned first batch');
    await press(action('pause'));await run(()=>finishBatch());await idle();
    const first=await draft('world'),q='[data-plan="'+first.id+'"] ',book=first.operations[0].value;
    assert.equal(book.entries[3].locked,true);assert.equal(book.entries[3].content,bodies.join('|'));
    await press(q+'[data-edit-draft]');
    for(const field of ['name','comment'])await input(q+'[data-inline-field="'+field+'"]',memo);
    await press(q+'[data-save-inline-draft]');
    await wait(q=>!document.querySelector(q)?.getClientRects().length,'local names saved',q+'[data-inline-field=name]');
    await enqueue({batch:true});await press(action('resume'));await idle();
    await press(q+'[data-remove-entry="'+book.entries[1].id+'"]');await ready(action('refill'));
    await enqueue({data:{name:'Harbor',rows:['Pier 6']}},{batch:true});await press(action('refill'));await idle();
    const final=(await draft('world')).operations[0].value;
    assert.equal(final.entries.length,6);assert.equal(final.name,memo);assert.equal(final.entries[0].comment,memo);
    assert.deepEqual(final.entries[2],book.entries[3]);
    assert.deepEqual(await run(batch=>NIJANModel.history().find(r=>r.workBatch===batch && r.writingSelections)
      ?.writingSelections.map(TAWritingReferences.pinText),first.batchId),bodies);
    const wire=await run(secrets=>{
      const history=NIJANModel.history().map(r=>[r.scope,r.workBrief]);
      const exposed=JSON.stringify([calls,history,sessionStorage.getItem('quilvori.system-messages.v1')]);
      return {hits:secrets.filter(text=>exposed.includes(text)),briefs:calls.filter(c=>c.modules).map(c=>c.brief),
        names:calls.slice(7).map(c=>c.worldOutline?[c.worldOutline.name,c.worldOutline.existing[0]]:
          [c.worldBatch.name,c.append.name,c.append.existing[0].comment])};
    },[passage,memo,short]);
    const m=tokens[1];
    assert.deepEqual(wire,{hits:[],briefs:Array(7).fill(token),names:[[m,m,m],[m,m],[m,m,m]]});
    await checkBackup(id,'world',true);
    console.log('Release R3 · ten requests, task summaries and messages protected trimmed, annotated and padded pins. Preview, review, manual names, locks and backups matched.');
  }
  // Write synthetic device state directly in this disposable profile. No
  // paths, descriptors or OS handles are needed to exercise the IDB boundary.
  async function bindingGuards(){
    const bind=(kind,id,value)=>run(async(kind,id,value)=>{
      const tx=TALibraryDB.database().transaction('library','readwrite');
      const key=[kind==='characters'?'cardSync':'worldSync',id],table=tx.objectStore('library');
      if(value)table.put(value,key);else table.delete(key);
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    },kind,id,value);
    const works=()=>run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary();
      return {cards:library.characters,books:library.worldBooks,revision:TALibraryDB.revision()};
    });
    const check=async(kind,id,record,saved)=>{
      assert.deepEqual(await run((k,id)=>TALibraryDB.workBinding(k,id),kind,id),record);
      assert.deepEqual(await works(),saved);
    };
    const clear=()=>run(async()=>{
      await NIJANStudio.flushPersist();await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      document.querySelectorAll('.toast-close').forEach(el=>el.click());TAUI.go('home');
    });
    const pending={pending:true,stamp:'pending'},verify={needsVerify:true,stamp:'verify'};
    const before=await works();assert.equal(before.cards[0].id,0);
    await bind('characters','0',verify);
    for(const race of [false,true]){
      if(race)await bind('characters','0',null);
      const error=await run(async(race,pending)=>{
        const db=TALibraryDB,lookup=db.workBinding,read=TAStore.save;
        let saves=0;
        TAStore.save=(...args)=>{saves++;return read(...args);};
        if(race)db.workBinding=async()=>{
          const tx=db.database().transaction('library','readwrite');
          tx.objectStore('library').put(pending,['cardSync','0']);
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
          return null;
        };
        try{
          await TAUI.commitLibrary({...TAUI.state.lib,characters:[]},[],false,null,
            {forbidBoundDeletion:[{kind:'characters',id:0}]});
        }catch(e){return [e.code,saves];}
        finally{db.workBinding=lookup;TAStore.save=read;}
      },race,pending);
      assert.deepEqual(error,['work-in-use',race?1:0]);
      await check('characters',0,race?pending:verify,before);
    }
    await clear();
    const first=action=>'[data-first-action='+action+']';
    await press('[data-first-start] a[href*="first-card-sample"]');
    await press(first('adopt'));await ready(first('playtest'));
    await run(()=>NIJANStudio.flushPersist());
    const pair=await works(),card=pair.cards[0].id,book=pair.books[0].id;
    await bind('characters',card,verify);await press(first('undo'));
    await wait(()=>document.querySelector('[data-first-status]')?.textContent.includes(
      TAUI.t('新增内容已有后续引用，请先解除关联再撤销。')),'wizard refuses a bound card');
    await check('characters',card,verify,pair);
    await press(first('expert'));await ready('#ai-undo');
    const undo=async()=>{
      await run(()=>document.querySelectorAll('.toast-close').forEach(el=>el.click()));
      await press('#ai-undo');
      await wait(()=>[...document.querySelectorAll('#toasts .toast:not(.toast-leaving)')].some(t=>t.textContent.includes(
        TAUI.t('新增内容已有后续引用，请先解除关联再撤销。'))),'expert refuses a later binding');
    };
    await undo();await check('characters',card,verify,pair);
    await bind('characters',card,null);await bind('worldBooks',book,pending);
    await undo();await check('worldBooks',book,pending,pair);
    await bind('worldBooks',book,null);await press('#ai-undo');await ready('[data-create-module=character] [data-apply]');
    await press('[data-create-module=character] [data-apply]');
    await wait(()=>TAUI.state.lib.characters.length===1 && TAUI.state.lib.worldBooks.length===0,'single adoption');
    await run(()=>NIJANStudio.flushPersist());
    const single=await works(),id=single.cards[0].id;
    await bind('characters',id,pending);await undo();await check('characters',id,pending,single);
    await clear();
    await go('lore');
    await run(()=>{
      const doc={name:'Linked',entries:{0:{uid:0,comment:'Gate',key:['gate'],content:'The gate.'}}};
      TALinkImport.download=async url=>({url,filename:'work.json',bytes:new TextEncoder().encode(JSON.stringify(doc))});
      TALinkImportPanel.open({kind:'world',url:'https://offline.invalid/work.json'});
    });
    const linkUndo='#toasts .toast-success:not(.toast-leaving) .toast-action';
    await press('[data-link-form] [type=submit]');await press('[data-link-apply]');await ready(linkUndo);
    const linked=await works(),linkedId=linked.books[0].id;
    await bind('worldBooks',linkedId,verify);await press(linkUndo);
    await wait(()=>document.querySelector('#toasts')?.textContent.includes(
      TAUI.t('导入的内容已有其他引用，请先处理相关引用再撤销。')),'link undo maps the binding conflict');
    await check('worldBooks',linkedId,verify,linked);await clear();
    console.log('Release R1 · mixed zero IDs, binding race, wizard, expert bundle, single and link undo all kept bound works intact.');
  }
  await open('index');api.attach('1.3');
  try{
    await run(async()=>{
      TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true});TAI18n.apply();
      const seed=TAStore.emptyLibrary();
      seed.characters=[{...TACharacterEditor.create(),id:0,name:'Seed'}];
      await TAUI.commitLibrary(TAStore.verify(seed),[],true);
    });
    await bindingGuards();
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Pilot',description:'East gate.',scenario:'Harbor.',first_mes:'Bell.'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await NIJANModel.ready;
      NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:'https://offline.invalid/v1',key:'fake-only',model:'writer',
        maxOutputTokens:65536,contextWindow:128000,reasoningEffort:'medium'});
      await NIJANModel.flushCredentials();
      NIJANStudio.selectKit();TAUI.go('studio');
    });
    await install();
    await outlineRecovery();await install();
    assert.equal(await run(()=>document.querySelector('[data-blueprint-new]').disabled),false);
    await press('[data-blueprint-new]');
    await ready('section.world-blueprint[role=region] [data-bp-field=title]');
    assert.deepEqual(await run(()=>[!!document.querySelector('dialog.world-blueprint'),document.querySelector('#app').inert,
      document.querySelector('[data-bp-advanced]').open]),[false,false,false]);
    await input('[data-bp-field=title]','Harbor notebook');
    await input('[data-bp-field=overview]','雾港 · 关闭');
    for(const lang of ['en','ja','ru','ko','th','zh']){
      await go('home');await language(lang);await ready(bp('return'));
      assert.ok(await run(()=>document.querySelector('[data-bp=return]').textContent===TAUI.t('回到蓝图工作台')));
      await press(bp('return'));await checkLanguage();
      assert.deepEqual(await run(()=>['title','overview'].map(k=>document.querySelector('[data-bp-field='+k+']').value)),
        ['Harbor notebook','雾港 · 关闭']);
    }
    await run(()=>{const el=document.querySelector('[data-bp-field=overview]');el.focus();el.setSelectionRange(1,3);});
    await language('en');await checkLanguage();
    assert.deepEqual(await run(()=>[document.activeElement.dataset.bpField,document.activeElement.selectionStart,
      document.activeElement.selectionEnd]),['overview',1,3]);
    await language('zh');
    await press(bp('manual'));
    assert.equal(await run(()=>document.querySelector('[data-bp-row-advanced]').open),false);
    await press('[data-bp-view=advanced]');
    assert.ok(await run(()=>[...document.querySelectorAll('[data-bp-row-advanced]')].every(el=>el.open)));
    for(const [theme,motion] of [['noir-couture','full'],['ivory-frost','gentle'],['jade-mist','off'],['starlight-amethyst','full'],['import','off']]){
      await run((id,motion)=>{
        TAI18n.save({motion});TAI18n.apply();
        const t=TAUI.ensureTheme();t.useRoomPalette=false;
        if(id==='import')t.kind='sillytavern';
        Object.assign(t.vars,TARoomTheme.presets.find(p=>p.id===(id==='import'?'ivory-frost':id)).vars);
        TAUI.applyTheme();
      },theme,motion);
      assert.equal(await run(()=>document.documentElement.dataset.motion),motion);
      await fits('.world-blueprint,.bp-header,.bp-body,.bp-row,.bp-extra,.bp-grid,.bp-actions,.bp-footer');
    }
    await run(()=>{
      const inputs=[...document.querySelectorAll('.bp-row [data-bp-field=selected]')];
      inputs.forEach(box=>{if(box.checked)box.click();});
      window.original=document.querySelector('.world-blueprint');
    });
    await press(bp('start'));
    await ready('.world-blueprint > [data-bp=open-messages]');
    await click('.world-blueprint > [data-bp=open-messages]');await ready('[data-message-center][open]');
    assert.ok(await run(()=>document.querySelector('[data-message-center]').innerText.includes(TAUI.t('先勾选要精写的条目。'))));
    const warning=await run(()=>document.querySelector('[data-message-card][data-expanded=true]').dataset.messageCard);
    await click('[data-messages-close]');
    await go('home');await press('[data-blueprint-dock] [data-bp=open-messages]');
    await ready('[data-message-center][open]');
    assert.equal(await run(()=>document.querySelector('[data-message-card][data-expanded=true]')?.dataset.messageCard),warning);
    await click('[data-messages-close]');await press(bp('return'));
    await press('.bp-row [data-bp-field=selected]');
    await enqueue({stream:true});await press(bp('start'));
    await wait(()=>document.querySelector('[data-bp-thought]')?.textContent==='Tide forecast','streamed reasoning');
    await run(()=>more());
    await wait(()=>document.querySelector('[data-bp-stream]')?.textContent.includes('First pier'),'streamed text');
    await run(()=>window.dispatchEvent(new CustomEvent('nijan-task',{detail:{
      id:'other-task',task:'world-blueprint:entry',phase:'writing',status:'running',output:'Unrelated body'}})));
    assert.ok(await run(()=>document.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await click('[data-shell=settings]');await ready('#set-close');await click('#set-close');
    await press(bp('open-messages'));await ready('[data-message-center][open]');await click('[data-messages-close]');
    for(const route of ['home','characters','lore']){
      await go(route);await ready('[data-blueprint-dock]');
      assert.ok(await run(()=>document.querySelector('[data-blueprint-dock]').textContent.includes('Harbor notebook') && !document.querySelector('#app').inert));
    }
    await fits('[data-blueprint-dock]');
    await press(bp('return'));
    assert.ok(await run(()=>original===document.querySelector('.world-blueprint') && original.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await run(()=>finishStream());await ready(bp('continue'));
    assert.match(await run(()=>document.querySelector('[data-bp-cache]').textContent),/\b64\b/);
    await enqueue({data:{continuation:' Another.',done:false}});
    await press(bp('continue'));
    await wait(()=>calls.length===2 && document.querySelector('[data-bp=continue]:enabled'),'intermediate continuation');
    await enqueue({data:{continuation:' End.',done:true}});await press(bp('continue'));
    await wait(()=>document.querySelector('[data-bp-field=content]')?.value==='First pier. Another. End.','completed entry');
    await press(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'closed');
    assert.deepEqual(await run(()=>{
      const panel=TAWorldBlueprintPanel,button=document.querySelector('[data-blueprint-new]');
      const host=document.createElement('div');
      panel.mountStudio(host,()=>({}),true);document.body.append(host);
      const busy=host.querySelector('[data-blueprint-new]');
      const states=[busy.disabled];panel.setTestEnabled('false');states.push(button.disabled);
      panel.setTestEnabled(false);panel.setTestEnabled('true');panel.open();
      states.push(button.disabled,button.textContent.endsWith(' · 暂未开放（重构中）'),button.title,
        !!document.querySelector('[data-world-blueprint]'));
      panel.setTestEnabled(true);states.push(button.disabled,button.title,busy.disabled);host.remove();
      return states;
    }),[true,false,true,true,'蓝图模式正在重构，将在后续版本重新开放。',false,false,'',true]);
    console.log('A · default non-modal session, busy and test gates, responsive themes, reasoning, cache and repeated continuation passed.');

    await run(()=>NIJANStudio.openPair('character',0));
    await input('[data-pair-note]','Polish');
    await press('[data-pair-batch-mode]');
    await run(()=>{NIJANModel.save({maxOutputTokens:1024});TAUI.renderStage();});
    await ready('[data-pair-batch-hint]');
    assert.ok(await run(()=>document.querySelector('[data-pair-batch-hint]').textContent===TAUI.t('pair.batchHint',{count:512})));
    await run(()=>{NIJANModel.save({maxOutputTokens:65536});TAUI.renderStage();});
    const group=(...cardFields)=>({title:cardFields[0],rationale:'Align',cardFields,entryIds:[],allowAddEntries:false});
    const revision=field=>({data:{summary:'Edit',suggestions:[{title:'Align',advice:'Set',
      sources:[{target:'character',id:0,field:'description',quote:'East gate.'}],changes:[{target:'character',id:0,field,value:'Fog.'}]}]}});
    await enqueue({data:{summary:'Two groups',groups:[group('description'),group('scenario','first_mes')]}});
    await press('[data-pair-action=revise]');await idle();await ready(batch('confirm'));
    await staleNote('confirm');
    assert.equal(await run(()=>calls.length),4);
    await fits('[data-pair-batch-card],[data-pair-group],.ai-pair-panel');
    await reload();await ready(batch('confirm'));assert.equal(await run(()=>calls.length),0);
    await enqueue(revision('description'),{cut:true,tokens:8192,raw:'{"suggestions":['});
    await press(batch('confirm'));await idle();await ready(batch('split'));
    await staleNote('split');
    assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),1);
    await press(batch('messages'));await ready('[data-message-center][open]');await click('[data-messages-close]');
    await enqueue(revision('scenario'),revision('first_mes'));await press(batch('split'));await idle();
    await ready('[data-pair-batch-card][data-status=completed]');
    assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),3);
    assert.deepEqual(await run(()=>calls.slice(-2).map(c=>c.writeScope.cardFields)),[['scenario'],['first_mes']]);
    await press('[data-plan] [data-apply]:not([hidden])');
    await wait(()=>TAUI.state.lib.characters[0].scenario==='Fog.','combined adoption');
    await press('#ai-undo');await wait(()=>TAUI.state.lib.characters[0].scenario==='Harbor.','combined undo');
    console.log('B · no drafting before confirmation, reload, partial preview, split recovery, adoption and undo passed.');

    // Open from the book editor, then exercise Studio's own refresh path.
    await run(async()=>{
      const book={id:0,name:'Chart',entries:[{...TAWorldEditor.createEntry(),id:0,comment:'Bay',content:'Bay.'}]};
      await TAUI.commitLibrary({...TAUI.state.lib,worldBooks:[book]});
      Object.assign(TAUI.state.sel,{book:'0',entry:'0'});
      TAUI.go('lore');
    });
    await press('[data-blueprint-expand]');await press(bp('manual'));
    await run(()=>{
      window.loreBlueprint=document.querySelector('.world-blueprint');
      [...document.querySelectorAll('.bp-row [data-bp-field=selected]')].slice(1).forEach(box=>{if(box.checked)box.click();});
    });
    await enqueue({stream:true});await press(bp('start'));
    await wait(()=>document.querySelector('[data-bp-thought]')?.textContent==='Tide forecast','lore request');
    await run(()=>more());
    await wait(()=>document.querySelector('[data-bp-phase]')?.textContent.includes(TAUI.t('正在接收正文')),'receiving content');
    await go('studio');await ready('[data-blueprint-dock]');
    await run(()=>{window.loreDock=document.querySelector('[data-blueprint-dock]');});
    for(const mode of ['create','pair']){
      await press('[data-mode='+mode+']');await ready('[data-blueprint-dock]');
      assert.ok(await run(()=>document.querySelectorAll('[data-blueprint-dock]').length===1 &&
        document.querySelector('[data-blueprint-dock]')===loreDock && loreDock.textContent.includes('Chart')));
    }
    await run(()=>{
      TAI18n.save({lang:'en'});TAI18n.apply();TAUI.renderStage();
      TAWorldBlueprintPanel.syncStage(document.querySelector('#stage'),'studio');
    });
    assert.ok(await run(()=>document.querySelectorAll('[data-blueprint-dock]').length===1 &&
      loreDock.querySelector('[data-bp=return]').textContent===TAUI.t('回到蓝图工作台') &&
      loreDock.textContent.includes(TAUI.t('正在接收正文'))));
    await press(bp('return'));await ready(bp('stop'));
    await checkLanguage(true);
    assert.ok(await run(()=>TAUI.state.route==='lore' && loreBlueprint===document.querySelector('.world-blueprint') &&
      loreBlueprint.querySelector('[data-bp-stream]').textContent.includes('First pier')));
    await press(bp('stop'));
    await wait(()=>NIJANModel.history().at(-1).status==='cancelled' &&
      document.querySelector('[data-bp-phase]').textContent.includes(TAUI.t('已停止')),'cancelled stream');
    const stopped=await run(()=>document.querySelector('[data-bp-phase]').textContent);
    assert.ok(await run(text=>{
      const count=NIJANModel.history().at(-1).bytesReceived;
      return count>0 && text===TAUI.t('已停止')+' · '+TAUI.t('bp.bytes',{count});
    },stopped));
    await go('studio');await ready('[data-blueprint-dock]');
    assert.ok(await run(text=>loreDock.textContent.includes(text),stopped));
    await press(bp('return'));
    await run(()=>{
      const record=NIJANModel.history().at(-1);
      window.dispatchEvent(new CustomEvent('nijan-task',{detail:{...record,status:'running',output:'Late body'}}));
    });
    assert.equal(await run(()=>document.querySelector('[data-bp-phase]').textContent),stopped);
    assert.doesNotMatch(await run(()=>document.querySelector('[data-bp-stream]').textContent),/Late body/);
    await press(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'closed expansion');
    await run(()=>{TAI18n.save({lang:'zh'});TAI18n.apply();});
    console.log('R1 · local warning, lore dock across Studio refresh, locale switch and terminal cancellation passed.');

    await start('world');
    await press(stage('world')+'summary');await press(option('world','enabled'));
    await set(option('world','count'),6);await set(option('world','length'),'short');
    const rows=Array.from({length:6},(_,i)=>'Pier '+i);
    await enqueue({data:{name:'Harbor',rows}},{cut:true,raw:'{"world":{"name":"Harbor","entries":[{"comment":"Pier 0","content":"Sea."},{"comment":"Cut'},
      {cut:true,raw:'{"world":{'},{cut:true,raw:'{"world":{'});
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>calls.slice(-3).map(c=>c.worldBatch.count)),[4,2,1]);
    assert.equal((await draft('world')).result.world.entries.length,1);
    await roundTrip('world');
    await reload();await ready(stage('world')+'[data-create-batch-action=resume]');
    assert.equal(await run(()=>calls.length),0);
    await set(option('world','length'),'standard');
    await enqueue({batch:true},{batch:true},{batch:true});
    await press(stage('world')+'[data-create-batch-action=resume]');await idle();
    const book=(await draft('world')).result.world;
    assert.deepEqual(book.entries.map(e=>e.comment),rows);assert.equal(book.entries[0].content,'Sea.');
    assert.deepEqual(await run(()=>calls.map(c=>c.append.existing.length)),[1,2,4]);
    await input('#ai-brief','Rename the harbor');
    await enqueue({data:{world:{...book,name:'Outer harbor'}}});
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>[calls.length,calls.at(-1).brief,calls.at(-1).currentDraft.entries.length]),
      [4,'Rename the harbor',6]);
    assert.equal((await draft('world')).result.world.name,'Outer harbor');
    assert.equal(await run(()=>!!document.querySelector('[data-create-batch-world] [data-create-batch-status]')),false);
    await press('#ai-create-new');await start('character');
    await press(stage('card')+'summary');await press(option('card','enabled'));
    await set(option('card','alternateCount'),3);await press(option('card','includeInstructions'));
    await fits('.ai-create,.bp-grid,.bp-extra');
    await enqueue(...[{name:'Sailor',description:'Heading east.'},{first_mes:'Hello',mes_example:'Wave'},
      {alternate_greetings:['A','B']},{alternate_greetings:['C']},{system_prompt:'Guide',post_history_instructions:'End'}]
      .map(character=>({data:{character}})));
    await press('#ai-create');await idle();
    assert.deepEqual(await run(()=>calls.slice(-5).map(c=>c.characterPass.pass)),[1,2,3,3,4]);
    const character=(await draft('character')).result.character;
    assert.deepEqual(character.alternate_greetings,['A','B','C']);assert.equal(character.system_prompt,'Guide');
    const count=await run(()=>calls.length);
    await input('#ai-creation-message','Turn west.');
    await enqueue({data:{character:{...character,description:'Heading west.'}}});
    await press('#ai-create-adjust');await idle();
    assert.equal(await run(()=>calls.length),count+1);
    assert.match(await run(()=>calls.at(-1).instruction),/Turn west\./);
    assert.equal((await draft('character')).result.character.description,'Heading west.');
    await reload();await ready('#ai-create');
    assert.equal(await run(()=>!!document.querySelector('[data-create-batch-card] [data-create-batch-status]')),false);
    assert.equal((await draft('character')).adaptive,undefined);

    await press('#ai-create-new');await start('character');
    await press(stage('card')+'summary');await press(option('card','enabled'));
    await set(option('card','alternateCount'),0);await press(option('card','includeInstructions'));
    await enqueue({data:{character:{name:'Keeper'}}},{data:{character:{first_mes:'Hello'}}},
      {data:{character:{name:'Invalid final pass'}}});
    await press('#ai-create');await idle();
    const skip=stage('card')+'[data-create-batch-action=skip]';
    const retrySession=await roundTrip('character');
    await input('#ai-brief','');await press(skip);await idle();
    assert.equal(await run(()=>JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).adaptive.character.progress.cursor),2);
    await input('#ai-brief','Harbor');await press(skip);
    await ready(stage('card')+'[data-create-batch-status=completed]');await idle();
    assert.equal(await run(()=>calls.length),3);
    await reload();await ready(stage('card')+'[data-create-batch-status=completed]');
    const skipped=await draft('character');
    assert.equal(skipped.adaptive.done,true);assert.equal(skipped.adaptive.cursor,3);
    assert.equal(skipped.result.character.name,'Keeper');assert.equal(skipped.result.character.first_mes,'Hello');
    assert.equal(await run(()=>calls.length),0);
    await reopen(retrySession);await ready(skip);
    await enqueue({data:{character:{system_prompt:'Retry',post_history_instructions:'Finish'}}});
    await press(stage('card')+'[data-create-batch-action=resume]');await idle();
    assert.deepEqual(await run(()=>calls.map(c=>c.characterPass.pass)),[4]);
    const retried=await draft('character');
    assert.equal(retried.adaptive.done,true);assert.equal(retried.result.character.system_prompt,'Retry');
    assert.equal(retried.result.character.name,'Keeper');assert.equal(retried.result.character.first_mes,'Hello');
    assert.notEqual(retried.id,skipped.id);
    console.log('C · AIMD 4/2/1 salvage, ordered passes, revision, regeneration and durable final skip passed.');

    await enqueue({raw:'{"character":{"name":"cut',cut:true});
    await run(async()=>{try{await NIJANModel.runTask('create:character',{brief:'estimate'});}catch(e){if(e.code!=='incomplete-output')throw e;}});
    await run(()=>TAUI.openSettings());await ready('[data-model-budget=estimated]');
    assert.ok(await run(()=>{
      const peak=document.querySelector('[data-model-observed]').textContent;
      return peak.includes(TAUI.t('本会话截断估算（无用量）')) && peak.includes('10') && !peak.includes('实测') &&
        document.querySelector('[data-model-budget]').textContent===TAUI.t('model.batchBudget',{
          limit:65536,source:TAUI.t('手动设置'),thinking:2048,safe:1024});
    }));await click('#set-close');
    await enqueue({raw:'{"character":{"name":"cut',cut:true,tokens:5000});
    await run(async()=>{try{await NIJANModel.runTask('create:character',{brief:'test'});}catch(e){if(e.code!=='incomplete-output')throw e;}});
    await run(()=>TAUI.openSettings());
    await wait(()=>document.querySelector('[data-model-observed]')?.textContent.includes('5000'),'observed peak');
    assert.equal(await run(()=>document.querySelector('[data-model-budget]').dataset.modelBudget),'observed');
    await input('#model-max-output','24000');
    await wait(()=>!document.querySelector('[data-model-observed]') && document.querySelector('[data-model-budget]')?.textContent.includes('24000'),'manual limit');
    await input('#model-id','new-writer');
    await wait(()=>document.querySelector('[data-model-budget]')?.dataset.modelBudget==='conservative','new model fallback');
    await input('#model-max-output','32000');
    await wait(()=>document.querySelector('[data-model-budget]')?.textContent.includes('32000'),'second manual limit');
    await input('#set-base','https://new.invalid/v1');
    await wait(()=>document.querySelector('[data-model-budget]')?.dataset.modelBudget==='conservative','new endpoint fallback');
    await click('#set-close');
    assert.deepEqual(await run(()=>unexpected),[]);
    console.log('D · observed peak, manual override and automatic model reset passed.');

    await run(async()=>{
      NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:'https://offline.invalid/v1',key:'fake-only',
        model:'writer',maxOutputTokens:65536,contextWindow:128000,reasoningEffort:'medium'});
      await NIJANModel.flushCredentials();
    });
    await install();await closeInFlight();
    for(const kind of ['world','character'])await forkBatch(kind);
    for(const kind of ['world','character'])await terminalSave(kind);
    await deletedRow();
    await clearAfterFailedSave();
    for(const count of [6,60])await pausedRefill(count);
    for(const count of [6,60])for(const retry of ['live','reopen'])await pausedRefill(count,retry);
    await unrelatedDraft();
    await install();await pinTransport();
    await pinBoundaries();
    await worldRepairs();
  }catch(e){
    console.error(await run(()=>({stage:document.querySelector('#stage')?.innerText.slice(0,1100),
      error:NIJANModel.history().at(-1)?.error,calls:window.calls?.length,unexpected:window.unexpected,
      request:window.calls?.at(-1)?.worldOutline,observed:NIJANModel.observedOutputLimit(),
      status:document.querySelector('#ai-status')?.textContent,toast:document.querySelector('#toasts')?.innerText})));
    throw e;
  }finally{if(api.isAttached())api.detach();}
});
