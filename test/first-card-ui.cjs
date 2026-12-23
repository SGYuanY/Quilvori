'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {unzipSync}=require('fflate');
const pack=require('../js/st-pack.js');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

const action=name=>'[data-first-action="'+name+'"]';
const resume='[data-first-start] a[href*="first-card-resume"]';
const alternate='[data-first-passage="alternate_greetings[0]"]';
const verify='[data-first-verify]';
const unlocked=doc=>assert.doesNotMatch(JSON.stringify(doc),/"(?:lockedFields|locked)"\s*:/);
const png=bytes=>JSON.parse(TAPng.readChara(bytes));
function inspectWorld(world){
  unlocked(world);
  const entries=Object.values(world.entries);
  assert.equal(entries.length,2);
  assert.match(entries[0].content,/红线/);assert.match(entries[1].content,/梅花印/);
}
function inspectCard(doc,second){
  unlocked(doc);
  const {data}=doc;
  assert.equal(data.name,'林秋');assert.match(data.first_mes,/芦花渡口/);
  assert.equal(data.alternate_greetings[0],second);
  assert.equal(data.extensions.fixture.keep,'portable');
  assert.equal(data.character_book.name,'渡口与药铺');
  inspectWorld(data.character_book);
}

suite('first-card',async({open,run,wait,click,input,download,win,file:pickFile})=>{
  const show=q=>wait(q=>!!document.querySelector(q),'show '+q,q);
  const go=route=>run(route=>TAUI.go(route),route);
  const language=lang=>run(lang=>{
    TAI18n.save({lang,hideStarterGuide:true,motion:'off'});TAI18n.apply();TAUI.renderStage();
  },lang);
  const saved=()=>run(async()=>{
    if(await NIJANStudio.flushPersist()===false)throw Error('Uncommitted changes');
    return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
  });
  const state=async(adopted,exported=false,stVerified=false)=>{
    const delivery={generated:true,adopted,exported,stVerified};
    await wait(expected=>Object.entries(expected).every(([key,value])=>
      document.querySelector('[data-first-milestone="'+key+'"]')?.dataset.done===String(value)),
    'delivery '+JSON.stringify(delivery),delivery);
    assert.deepEqual((await saved()).firstCard.delivery,delivery);
  };
  const languageCheck=async selector=>{
    for(const lang of ['en','ja','ru','ko','th','zh']){
      await language(lang);
      const {labels,missing}=await run(selector=>{
        const root=document.querySelector(selector),labels=[];
        if(!root)throw Error(selector);
        const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
        for(let el;el=walker.nextNode();)if(!el.parentElement.closest('[data-no-translate]'))labels.push(el.textContent);
        if(root.title)labels.push(root.title);
        return {labels:labels.join(' '),missing:[...root.querySelectorAll('button')].some(b=>!b.textContent.trim())};
      },selector);
      assert.ok(labels.trim() && !missing,lang+' '+selector);
      assert.doesNotMatch(labels,/first\.\w+|\{count\}/);
      if(lang==='ja')assert.doesNotMatch(labels,/继续|已生成|已入库|暂未|重构中|导出|请复查|启用|验证|试跑|修改这里|世界书|角色卡/);
      else if(lang!=='zh')assert.doesNotMatch(labels,/\p{Script=Han}/u,lang+' '+selector);
    }
  };
  async function sealed(selector){
    await show(selector);
    assert.deepEqual(await run(q=>{
      const b=document.querySelector(q);
      TAWorldBlueprintPanel.open();
      return [b.disabled,b.textContent.includes('暂未开放（重构中）'),b.title,!!document.querySelector('dialog.world-blueprint[open]')];
    },selector),[true,true,'蓝图模式正在重构，将在后续版本重新开放。',false]);
    await languageCheck(selector);
  }
  async function findDelivery(){
    await go('home');await show(resume);
    assert.equal(await run(q=>document.querySelector(q).textContent,resume),'继续导出首卡');
    await click(resume);await show(action('png'));
  }
  const capture=async kind=>{
    await run(()=>{
      window.oldPanel=document.querySelector('[data-first-delivery]');
      window.nijanDesktop={waitForBundleDownload:()=>new Promise(resolve=>{window.finishDownload=resolve;})};
    });
    const file=await download(action(kind));
    // Only the actual completed download is allowed to release the save promise.
    assert.equal(await run(()=>typeof window.finishDownload),'function');
    await run(()=>{window.finishDownload('completed');delete window.finishDownload;});
    await wait(()=>!window.oldPanel.isConnected,'download settled '+kind);
    return file;
  };
  async function renameSession(id,title){
    const q='[data-session-rename="'+id+'"]';
    await show(q);await click(q);await show('[data-session-title]');
    await input('[data-session-title]',title);await click('#modal-root [data-act=yes]');
    await wait(async(id,title)=>(await TACreationSessions.get(id))?.title===title,'saved name',id,title);
  }
  async function togglePin(id){
    const q='[data-session-pin="'+id+'"]';
    await show(q);
    const before=await run(q=>document.querySelector(q).getAttribute('aria-pressed'),q);
    await click(q);
    await wait((q,before)=>document.querySelector(q)?.getAttribute('aria-pressed')===String(before!=='true'),'pin changed',q,before);
  }
  const historical=id=>run(id=>TACreationSessions.get(id),id);
  function unchangedHistory(row,prior){
    for(const key of ['messages','boundWorks','firstCard','memoryDigest','status','drafts'])
      assert.deepEqual(row[key],prior[key],key);
  }
  const coldId='cold-first-history';
  async function seedHistory(){
    await run(async id=>{
      const firstCard=TAFirstCardSample.create(TAUI.state.lib).firstCard;
      const row=TACreationSessions.create({id,firstCard,status:'adopted',title:'昨日手稿',messages:[
        {role:'user',text:'手稿原文',scope:'["character",0,"0"]'},{role:'assistant',text:'修订',scope:'["character",0,"0"]'},
        {role:'user',text:'',kind:'pending',instruction:'下次再改',plans:[]}]});
      await TACreationSessions.save(TACreationSessions.detach(row,TALibraryDB.identity()),null);
    },coldId);
    const initial=await historical(coldId);
    await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+id),coldId);
    await show('[data-first-history]');
    await togglePin(coldId);await renameSession(coldId,'冷重开待核对');
    unchangedHistory(await saved(),initial);
    await go('home');
  }
  await open('index');await language('zh');
  if(process.env.QUILVORI_TEST_PHASE==='first-card'){
    await run(()=>{NIJANStudio.selectKit();return TAUI.go('studio');});
    await sealed('[data-blueprint-new]');
    await click('[data-open-presets]');await show('[data-preset-search]');
    await click('dialog[open] [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'presets closed');
    await go('home');
    assert.equal(await run(()=>NIJANModel.configured()),false);
    await seedHistory();
    await click('[data-first-start] a[href*="first-card-sample"]');
    await show(action('adopt'));await state(false);
    await click(action('background'));
    await wait(()=>!document.querySelector('[data-first-passage="description"] button'),'background lock');
    await click(action('adopt'));await show(action('png'));await state(true);
    assert.equal(await run(()=>document.querySelector('.qv-first-steps li:last-child').getAttribute('aria-current')),'step');
    assert.equal(await run(()=>document.querySelector('[data-first-verify]').disabled),true);
    assert.equal(await run(()=>document.querySelectorAll('[data-first-hit=true]').length),2);
    assert.match(await run(()=>document.querySelector('[data-first-delivery]').textContent),/使用默认印章/);
    await click(action('undo'));await show(action('adopt'));await state(false);
    await click(action('adopt'));await show(action('png'));await state(true);
    await languageCheck('[data-first-card]');
    await click(action('edit-place-1'));
    await wait(()=>document.activeElement?.matches('#lore-editor [data-field=content]') &&
      document.activeElement.value.includes('梅花印'),'exact linked entry');
    await sealed('[data-blueprint-expand]');
    await findDelivery();
    for(const enabled of [false,true]){
      await click(action('edit-place-0'));
      await wait(()=>document.activeElement?.matches('#lore-editor [data-field=content]') &&
        document.activeElement.value.includes('红线'),'first location editor');
      await click('#lore-editor [data-field=enabled]');await run(()=>TAUI.flush());
      await findDelivery();
      const [checklist,preview]=await run(()=>[
        Array.from(document.querySelectorAll('[data-first-hit]'),el=>el.dataset.firstHit),
        document.querySelector('[data-first-passage="entries[0].content"] small').textContent,
      ]);
      assert.deepEqual(checklist,[String(enabled),'true']);
      assert.equal(preview.includes('命中关键词'),enabled);
      assert.match(preview,/芦花渡口/);
    }
    const second=await run(async()=>{
      const row=await TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
      const lib=structuredClone(TAUI.state.lib),{card,book}=TACreationSessions.currentWorks(row,lib);
      if(!card.lockedFields.includes('description'))throw Error('No field lock');
      card.stMetadata={extensions:{fixture:{keep:'portable'}}};
      book.entries[0].locked=true;
      await TAUI.commitLibrary(lib,[],false);
      TAUI.renderStage();
      return card.alternate_greetings[0];
    });
    // With no native bridge, even a dispatched web download needs confirmation.
    await download(action('png'));await show('#modal-root [data-act=first-saved]');
    await state(true);await click('#modal-root [data-act=cancel]');await state(true);
    for(const result of ['cancelled','unconfirmed','error']){
      await run(result=>{
        window.oldPanel=document.querySelector('[data-first-delivery]');
        window.nijanDesktop={waitForBundleDownload:()=>{
          if(result==='error')throw Error('fixture download error');
          return Promise.resolve(result);
        }};
        const click=HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click=function(){if(!this.download)click.call(this);};
        window.restoreLink=()=>{HTMLAnchorElement.prototype.click=click;};
        document.querySelector('[data-first-action="png"]').click();
      },result);
      await wait(()=>!window.oldPanel.isConnected,'cancelled or failed save');
      await run(()=>window.restoreLink());
      const message=await run(()=>document.querySelector('[data-first-status]').textContent);
      assert.match(message,result==='cancelled'?/取消/:result==='unconfirmed'?/确认/:/fixture download error/);
      await state(true);
    }
    await run(()=>{document.querySelector('[data-first-delivery] details').open=true;});
    const world=await capture('world');
    inspectWorld(JSON.parse(world.bytes));await state(true);
    const file=await capture('png');
    assert.match(file.filename,/\.png$/);inspectCard(png(file.bytes),second);await state(true,true);
    assert.equal(await run(()=>document.querySelector('[data-first-verify]').disabled),false);
    await click(verify);await state(true,true,true);
    await click(verify);await state(true,true);
    for(const kind of ['json','zip','pack']){
      await run(()=>{document.querySelector('[data-first-delivery] details').open=true;});
      const {bytes,filename}=await capture(kind);
      if(kind==='json')inspectCard(JSON.parse(bytes),second);
      if(kind==='zip'){
        const files=unzipSync(bytes);
        assert.equal(Object.keys(files).length,2);
        inspectCard(png(files['characters/林秋.png']),second);
        inspectWorld(JSON.parse(Buffer.from(files['worlds/渡口与药铺.json'])));
      }
      if(kind==='pack'){
        assert.match(filename,/\.quilvori-st\.json$/);
        const doc=pack.parse(bytes.toString('utf8'));unlocked(doc);
        inspectCard(png(pack.bytes(doc.character)),second);
        inspectWorld(doc.worldBooks[0].data);
      }
      await state(true,true);
    }
    // A conflict at the durable write (after the optimistic read) must
    // roll back both the checkbox and the cached session before restart.
    const id=(await saved()).id;
    await run(()=>{
      const save=TACreationSessions.save;
      TACreationSessions.save=async(row,stamp)=>{
        if(row.firstCard?.delivery.stVerified){
          TACreationSessions.save=save;
          throw Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
        }
        return save(row,stamp);
      };
    });
    await click(verify);
    await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false &&
      !document.querySelector('[data-first-verify]').checked,'failed verification write rolled back');
    assert.equal(await run(async id=>(await TACreationSessions.get(id)).firstCard.delivery.stVerified,id),false);
    assert.equal(await run(()=>document.querySelector('[data-first-milestone=stVerified]').dataset.done),'false');
    assert.equal(await run(()=>JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).project.firstCard.delivery.stVerified),false);
    console.log('First card generated, adopted, undone and delivered. Native files, save outcomes, six locales, sealed blueprints and presets passed.');
    return;
  }

  const coldRow=await historical(coldId);
  assert.equal(coldRow.title,'冷重开待核对');assert.equal(coldRow.pinned,true);
  assert.deepEqual(coldRow.messages.map(m=>m.scope ?? m.instruction),['detached','detached','下次再改']);
  await show(resume);await click(resume);await show(action('png'));await state(true,true);
  const prior=await saved();
  assert.equal(prior.firstCard.step,'delivery');assert.deepEqual(prior.drafts,[]);
  await click(action('edit-opening-1'));
  await wait(()=>document.activeElement?.dataset.greet==='0','second greeting editor');
  const revised='听雨药铺的门开了。雨水沿着屋檐滴落。';
  await input('[data-greet="0"]',revised);await run(()=>TAUI.flush());
  await findDelivery();
  await show('[data-first-modified]');
  assert.ok(await run(q=>document.querySelector(q).textContent.includes('雨水沿着屋檐'),alternate));
  assert.ok(await run(()=>document.querySelector('[data-first-verify]').disabled));
  await run(()=>{window.nijanDesktop={waitForBundleDownload:async()=>'completed'};TAUI.renderStage();});
  await show(action('sync'));
  await click(action('sync'));await show('[data-card-sync]');
  assert.equal(await run(()=>TAUI.state.route),'characters');
  await findDelivery();await show('[data-first-modified]');
  inspectCard(png((await capture('png')).bytes),revised);
  await state(true,true);
  assert.equal(await run(()=>!!document.querySelector('[data-first-modified]')),false);
  assert.notEqual((await saved()).firstCard.openings[1].revision,prior.firstCard.openings[1].revision);
  await click(verify);await state(true,true,true);
  // A later library edit must bring a completed project back to the home
  // page. Re-exporting the new text requires a new ST confirmation.
  await click(action('edit-opening-0'));
  await wait(()=>document.activeElement?.matches('#char-form [data-field=first_mes]'),'main greeting editor');
  const main='芦花渡口的灯又亮了。';
  await input('#char-form [data-field=first_mes]',main);await run(()=>TAUI.flush());
  await open('index');await show(resume);
  assert.equal(await run(q=>document.querySelector(q).textContent,resume),'继续导出首卡');
  await run(()=>{window.nijanDesktop={waitForBundleDownload:async()=>'completed'};});
  await click(resume);await show('[data-first-modified]');
  assert.equal((await saved()).id,prior.id);
  assert.equal(png((await capture('png')).bytes).data.first_mes,main);
  await state(true,true);
  assert.equal(await run(()=>!!document.querySelector('[data-first-modified]')),false);
  await findDelivery();
  await click(verify);await state(true,true,true);
  const snapshot=id=>run(async id=>{
    const row=await TACreationSessions.get(id);
    const {card,book}=TACreationSessions.currentWorks(row);
    return {row,card,book};
  },id);
  const original=await snapshot(prior.id);
  await go('home');
  await run(()=>TACreationSessions.list());
  assert.equal(await run(q=>!!document.querySelector(q),resume),false);
  await go('studio');await show(action('copy'));
  await click(action('copy'));await show(action('adopt'));await state(false);
  const fork=await saved();
  assert.notEqual(fork.id,prior.id);
  assert.ok(await run(q=>document.querySelector(q).textContent.includes('雨水沿着屋檐'),alternate));
  await click(alternate+' button');await show('[data-first-field="manual"]');
  await input('[data-first-field="manual"]','听雨药铺 · 新副本');
  await click(action('compare'));await show(action('apply'));await click(action('apply'));
  await wait(q=>document.querySelector(q).textContent.includes('新副本'),'fork revised',alternate);
  await click(action('undo'));
  await wait(q=>document.querySelector(q).textContent.includes('雨水沿着屋檐'),'previous draft restored',alternate);
  assert.deepEqual((await saved()).firstCard,fork.firstCard);
  await click(action('adopt'));await show(action('png'));await state(true);
  const other=await snapshot(fork.id);
  assert.notEqual(other.card.id,original.card.id);assert.notEqual(other.book.id,original.book.id);
  assert.equal(other.card.embeddedBookId,other.book.id);assert.equal(other.card.alternate_greetings[0],revised);
  assert.ok(other.book.entries[0].locked);assert.ok(other.card.lockedFields.includes('description'));
  assert.deepEqual(await snapshot(prior.id),original);

  // A peer commits while the save dialog is open. Never mark its version exported.
  const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
  const remote=(fn,...args)=>peer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try{
    await peer.loadFile(path.join(__dirname,'..','index.html'));await waitForWorkbench(remote,'index');
    await run(()=>{
      window.nijanDesktop={waitForBundleDownload:()=>new Promise(resolve=>{window.finishDownload=resolve;})};
    });
    await download(action('png'));
    assert.equal((await snapshot(fork.id)).row.firstCard.delivery.exported,false);
    await remote(async id=>{
      const row=await TACreationSessions.get(id);
      await TACreationSessions.save({...row,title:'另一窗口的版本'},row.updatedAt);
    },fork.id);
    await run(()=>window.finishDownload('completed'));
    await show('[data-session-conflict]');
    const conflict=await snapshot(fork.id);
    assert.equal(conflict.row.title,'另一窗口的版本');assert.equal(conflict.row.firstCard.delivery.exported,false);
    assert.deepEqual(await snapshot(prior.id),original);
  }finally{peer.destroy();}
  console.log('Cold resume, hand edits, re-export, explicit ST verification, fork, undo and two-window save conflict passed.');

  // Start a separate recovery scenario in the disposable test profile.
  await open('index');
  await run(()=>TAUI.commitLibrary(TAStore.emptyLibrary(),[],true));
  await go('backup');
  async function backup(){
    await click('[data-backup-sessions]');
    return JSON.parse((await download('#save-backup')).bytes);
  }
  async function replace(packet,restoreSessions=false){
    await go('backup');
    const owner=await run(()=>TALibraryDB.identity());
    if(packet){
      await pickFile(packet);await click('#load-backup');await show('[data-restore-sessions]');
      assert.equal(await run(()=>document.querySelector('[data-restore-sessions]').checked),false);
      if(restoreSessions)await click('[data-restore-sessions]');
      await click('#modal-root [data-act=replace]');
    }else{
      await click('#backup-demo');await show('#modal-root [data-act=yes]');await click('#modal-root [data-act=yes]');
    }
    await wait(old=>!document.querySelector('#app').inert && TALibraryDB.identity()!==old,'library replaced',owner);
    if(packet)await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),
      'complete restore readback');
    await go('home');
  }
  const link=id=>'[data-first-start] a[href*="session='+id+'"]';
  const history='[data-first-history]';
  async function openHistory(id){
    await go('studio');
    const button='[data-session-open="'+id+'"]';
    await show(button);await click(button);
    await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId===id &&
      !!document.querySelector('[data-first-history]'),'detached session in history',id);
    assert.equal(await run(()=>!!document.querySelector('[data-first-passage],[data-first-field],[data-pair-card]')),false);
    assert.equal(await run(()=>document.querySelector('.creation-sessions [data-digest]').readOnly),true);
  }
  async function edit(slot,text){
    const piece='[data-first-passage="'+slot+'"]';
    await click(piece+' button');await show('[data-first-field=manual]');
    await input('[data-first-field=manual]',text);await click(action('compare'));await show(action('apply'));
    assert.equal(await run(()=>document.querySelector('[data-first-diff=after] p').textContent),text);
    await click(action('apply'));
    await wait((q,value)=>document.querySelector(q+' p')?.textContent===value,'applied '+slot,piece,text);
  }
  const empty=await backup();
  assert.deepEqual(empty.workState.drafts,[]);
  await go('home');await click('[data-first-start] a[href*="first-card-idea"]');await show('[data-first-field=idea]');
  const idea='给渡口捎一封信。',quote='信封上画着半个月亮。';
  await input('[data-first-field=idea]',idea);await input('[data-first-field=quote]',quote);
  await click(action('add-quote'));await show(action('unlock-quote'));
  await click(action('offline'));await show(action('adopt'));
  const draft=await saved(),batch=draft.drafts.creationBatchId;
  await go('backup');
  await run(async id=>{
    const row=await TACreationSessions.get(id);
    row.firstCard.clarifications=[{question:'何时送达？',recommendation:'傍晚',answer:'黎明',skipped:false},
      {question:'船是谁的？',recommendation:'船夫',answer:'',skipped:true}];
    await TACreationSessions.save(row,row.updatedAt);
  },draft.id);
  const complete=await backup();
  assert.equal(complete.workState.drafts.length,2);
  async function detached(packet){
    await replace(packet);
    const row=await run(id=>TACreationSessions.get(id),draft.id);
    assert.equal(row.drafts.creationBatchId,undefined);assert.deepEqual(row.drafts.plans,[]);
    assert.ok(row.firstCard.delivery.generated && row.firstCard.openings.every(o=>o.revision===null));
    // Wait for an independent list read after the home page's asynchronous lookup.
    await run(()=>TACreationSessions.list());
    assert.equal(await run(q=>!!document.querySelector(q),link(draft.id)),false);
    return row;
  }
  const retained=await detached(complete);
  assert.ok(await run(batch=>['character','world'].every(k=>TAStudioDrafts.findSaved(batch,k)),batch));
  await openHistory(draft.id);await languageCheck(history);
  const lines=await run(()=>Array.from(document.querySelectorAll('[data-first-history] [data-no-translate]'),el=>el.textContent));
  for(const text of [idea,quote,'何时送达？','黎明','傍晚','船是谁的？','芦花渡口'])assert.ok(lines.some(line=>line.includes(text)),text);
  assert.ok(lines.includes('芦花渡口'),'an identical location name and keyword appear only once in the summary');
  assert.match(await run(()=>document.querySelector('[data-first-history]').textContent),/已跳过此问题/);
  await click(history+' button:last-child');await show('[data-first-field=idea]');
  const fresh=await saved();
  assert.notEqual(fresh.id,draft.id);assert.notEqual(fresh.drafts.creationBatchId,batch);
  assert.deepEqual(await run(id=>TACreationSessions.get(id),draft.id),retained);
  await detached(empty);
  assert.equal(await run(batch=>!!TAStudioDrafts.findSaved(batch,'character'),batch),false);
  await show(link(fresh.id));await click(link(fresh.id));await show('[data-first-field=idea]');
  await input('[data-first-field=idea]','另起一封信');await click(action('offline'));await show(action('adopt'));
  const restarted=await saved();
  assert.equal(restarted.id,fresh.id);assert.ok(restarted.drafts.creationBatchId);
  assert.notEqual(restarted.drafts.creationBatchId,fresh.drafts.creationBatchId);
  await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+id),draft.id);
  await show(history);
  const oldDraft=await saved();
  await renameSession(draft.id,'未采纳的历史');await togglePin(draft.id);
  unchangedHistory(await saved(),oldDraft);assert.equal((await saved()).status,'draft_ready');
  assert.equal((await saved()).id,draft.id);

  await replace(complete,true);
  await show(link(draft.id));await click(link(draft.id));await show(action('adopt'));
  assert.deepEqual((await saved()).firstCard.openings,draft.firstCard.openings);
  await edit('first_mes','芦花渡口 · '+quote);await edit('alternate_greetings[0]','听雨药铺 · 备份');
  const edited=await saved();
  await replace();
  await show(link(draft.id));await click(link(draft.id));await show(action('adopt'));
  assert.deepEqual((await saved()).firstCard.openings,edited.firstCard.openings);
  const first='清晨的芦花渡口 · '+quote,last='听雨药铺 · 黎明';
  await edit('first_mes',first);await edit('alternate_greetings[0]',last);
  await edit('entries[0].content','渡口石阶');await edit('entries[1].content','药铺木窗');
  await click(action('adopt'));await show(action('png'));await state(true);
  const adopted=await snapshot(draft.id);
  assert.equal(adopted.card.first_mes,first);assert.deepEqual(adopted.card.alternate_greetings,[last]);
  assert.deepEqual(adopted.book.entries.map(e=>e.content),['渡口石阶','药铺木窗']);
  const active='[data-session-open="'+draft.id+'"]';
  await show(active);await click(active);await show('[data-pair-card]');
  assert.equal(await run(()=>document.querySelector('[data-pair-card]').value),adopted.card.id);
  console.log('Complete and empty restores kept detached history read-only. Explicit session restore and works-only replacement preserved editable drafts.');

  await run(async id=>{
    const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,id),spec=TAStatusBuilder.createLivePreset('mystery',TAUI.t);
    await TAStatusLiveEditor.save(lib,card,{spec,world:true},TAStatusBuilder.compileStatusBar(spec,TAUI.t));
  },adopted.card.id);
  await findDelivery();
  const source=await snapshot(draft.id),rule=source.book.entries.find(e=>e.workSource?.statusBar);
  assert.equal(rule.id,source.card.statusBar.worldEntryId);assert.equal(rule.enabled,true);
  await click(action('copy'));await show(action('adopt'));
  const copied=await saved();
  function independent(entries){
    const entry=entries.find(e=>e.content===rule.content);
    assert.notEqual(entry.id,rule.id);assert.equal(entry.workSource,undefined);assert.equal(entry.enabled,true);
  }
  independent(await run(batch=>TAStudioDrafts.findSaved(batch,'world').operations[0].value.entries,copied.drafts.creationBatchId));
  await click(action('adopt'));await show(action('png'));await state(true);
  const bound=await snapshot(copied.id);
  assert.equal(bound.card.statusBar,undefined);independent(bound.book.entries);
  assert.deepEqual(await snapshot(draft.id),source);
  const exported=png((await download(action('png'))).bytes);
  assert.ok(exported.data.character_book.entries.some(e=>e.content===rule.content && e.enabled));
  await show('#modal-root [data-act=first-saved]');await click('#modal-root [data-act=first-saved]');await state(true,true);
  await undoWhileRenaming(copied.id);
  await state(false);
  assert.deepEqual(await snapshot(draft.id),source);
  await replace(empty);await openHistory(draft.id);
  console.log('Live status rule copied independently and exported enabled. After one undo transaction a peer rename survived without a second write.');

  async function peerRename(id,title){
    const second=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
    const read=(fn,...args)=>second.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    try{
      await second.loadFile(path.join(__dirname,'..','index.html'));await waitForWorkbench(read,'index');
      return await read(async(id,title)=>{
        const row=await TACreationSessions.get(id);
        return TACreationSessions.save({...row,title},row.updatedAt);
      },id,title);
    }finally{second.destroy();}
  }
  const reset=async()=>{
    await open('index');await language('zh');await run(()=>TAUI.commitLibrary(TAStore.emptyLibrary(),[],true));
    await go('home');await show('[data-first-start]');
  };
  const startIdea='[data-first-start] a[href*="first-card-idea"]',ideaField='[data-first-field=idea]';
  async function lock(text){
    await input('[data-first-field=quote]',text);
    await click(action('add-quote'));await show(action('unlock-quote'));
  }
  async function resumeById(id,selector){
    await go('home');
    const anchor='[data-first-start] a[href$="session='+id+'"]';
    await show(anchor);await click(anchor);
    await wait((id,q)=>document.querySelector('.creation-sessions')?.dataset.sessionId===id && !!document.querySelector(q),'resume '+id,id,selector);
  }
  async function withSessions(){
    await go('backup');
    if(!await run(()=>document.querySelector('[data-backup-sessions]').checked))await click('[data-backup-sessions]');
    return JSON.parse((await download('#save-backup')).bytes);
  }
  async function merge(packet){
    await go('backup');await pickFile(packet);await click('#load-backup');await show('[data-restore-sessions]');
    await click('[data-restore-sessions]');await click('#modal-root [data-act=merge]');
    await wait(()=>!document.querySelector('#app').inert && document.querySelector('[data-verification-status]')?.textContent===
      TAUI.t('verifyRestore.match'),'merged session readback');
    await go('home');
  }
  const readState=()=>run(async()=>(await TALibraryDB.workingState(true,false,{includeSessions:true})).state);
  async function historyChecks(){
    for(const count of [1,3]){
      await reset();await click('[data-first-start] a[href*="first-card-sample"]');await show(action('adopt'));
      await click(action('adopt'));await show(action('png'));
      const id=(await saved()).id,openButton='[data-session-open="'+id+'"]';
      await show(openButton);await click(openButton);await show('[data-pair-card]');
      await run(()=>{document.querySelector('[data-precise-editor]').open=true;});
      await input('#ai-instruction','船夫的铜铃是祖父留下的。');
      const review=await saved();
      assert.equal(review.messages.at(-1).instruction,'船夫的铜铃是祖父留下的。');
      await go('backup');
      if(count===3)await run(async id=>{
        const row=await TACreationSessions.get(id);
        const scope=JSON.stringify(['character',row.boundWorks.characterId,row.boundWorks.bookId]);
        row.messages.unshift({role:'user',scope,text:'补上原文'},{role:'assistant',scope,text:'建议'});
        await TACreationSessions.save(row);
      },id);
      await replace(count===3?empty:null);
      const prior=await historical(id);
      assert.equal(prior.messages.length,count);assert.equal(prior.boundWorks.characterId,null);
      if(count===3)assert.equal(prior.messages[0].scope,'detached');
      await openHistory(id);
      await run(()=>{
        const field=document.querySelector('[data-digest]');
        field.value='应忽略';field.dispatchEvent(new Event('input',{bubbles:true}));
        window.dispatchEvent(new Event('pagehide'));
      });
      await renameSession(id,'仅改标题');await togglePin(id);
      unchangedHistory(await saved(),prior);
      await click('[data-session-new=character]');
      await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId!==id,'other active',id);
      await togglePin(id);await renameSession(id,'非当前项');
      unchangedHistory(await historical(id),prior);
      await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+id),id);
      await show(history);await togglePin(id);await renameSession(id,'旧链接');
      unchangedHistory(await saved(),prior);
      await go('home');await run(()=>TACreationSessions.list());
      assert.equal(await run(q=>!!document.querySelector(q),link(id)),false);
      const packet=await withSessions();
      unchangedHistory(packet.workState.creationSessions.find(row=>row.id===id),prior);
      await replace(packet,true);
      unchangedHistory(await historical(id),prior);
      await openHistory(id);
      const peer=await peerRename(id,'次窗已改名');
      await click('[data-session-pin="'+id+'"]');
      await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false,'stale metadata rejected');
      assert.equal(await run(()=>!!document.querySelector('[data-session-fork]')),false);
      await show('[data-session-reload]');assert.deepEqual(await historical(id),peer);
    }
    console.log('Detached current and inactive titles and pins kept one or three messages through backup and reimport. Stale writes were rejected.');
  }

  async function independentBatches(){
    for(const mode of ['ideas','rename','reserved','conflict']){
      await reset();await click(startIdea);await show(ideaField);
      const original='渡口送信，船上有两只猫。',local='药铺问诊，药柜里藏着一幅画。',locked='铜铃响了三声。';
      await input(ideaField,original);await lock(locked);
      const first=await saved(),id=first.id;
      let packet;
      if(mode==='ideas'){
        packet=await withSessions();await resumeById(id,ideaField);
        await click(action('unlock-quote'));await wait(()=>!document.querySelector('[data-first-action=unlock-quote]'),'unlocked');
        await input(ideaField,local);assert.equal((await saved()).brief,local);
      }else{
        const ideaOnly=mode==='reserved'?await withSessions():null;
        if(ideaOnly)await resumeById(id,ideaField);
        await click(action('offline'));await show(action('adopt'));
        if(mode==='conflict'){
          await peerRename(id,'次窗原稿');await click(action('adopt'));
          await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false,'conflict shown');
          await click('[data-session-fork]');
          await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId!==id &&
            !!document.querySelector('[data-first-action=adopt]'),'independent conflict copy',id);
        }else{
          packet=await withSessions();
          if(ideaOnly)await replace(ideaOnly,true);
          else{await resumeById(id,action('adopt'));await renameSession(id,'本机原稿');}
        }
      }
      if(packet){
        await merge(packet);
        const initial=await readState();
        await merge(packet);
        assert.deepEqual((await readState()).drafts,initial.drafts);
      }
      const result=await readState(),sessions=result.creationSessions;
      assert.equal(sessions.length,2,mode);
      const a=sessions.find(row=>row.id!==id),b=sessions.find(row=>row.id===id);
      assert.notEqual(a.drafts.creationBatchId,b.drafts.creationBatchId);
      assert.equal(result.drafts.length,mode==='ideas'?0:mode==='reserved'?2:4);
      if(mode==='ideas'){
        await resumeById(a.id,ideaField);await click(action('offline'));await show(action('adopt'));
      }
      if(['ideas','reserved'].includes(mode)){
        await resumeById(id,ideaField);await click(action('offline'));await show(action('adopt'));
      }
      const both=await readState();
      assert.equal(both.drafts.length,4,mode);
      const originalPair=both.drafts.filter(d=>d.plan.batchId===b.drafts.creationBatchId);
      await resumeById(a.id,action('adopt'));
      assert.equal(await run(()=>document.querySelector('[data-first-passage=scenario] p').textContent),original);
      assert.ok(await run(text=>document.querySelector('[data-first-passage=first_mes] p').textContent.includes(text),locked));
      await edit('alternate_greetings[0]','听雨药铺 · 仅在独立稿');
      await click(action('adopt'));await show(action('png'));
      assert.deepEqual((await readState()).drafts,originalPair);
      await resumeById(id,action('adopt'));
      assert.ok(!await run(q=>document.querySelector(q).textContent.includes('仅在独立稿'),alternate));
      if(mode==='ideas')assert.equal(await run(()=>document.querySelector('[data-first-passage=scenario] p').textContent),local);
      await edit('alternate_greetings[0]','听雨药铺 · 只在原稿');
      await click(action('adopt'));await show(action('png'));
      const [adoptA,adoptB]=[await snapshot(a.id),await snapshot(id)];
      assert.notEqual(adoptA.card.id,adoptB.card.id);
      assert.ok(adoptA.card.first_mes.includes(locked));assert.equal(adoptA.card.scenario,original);
      assert.deepEqual(adoptA.card.alternate_greetings,['听雨药铺 · 仅在独立稿']);
      assert.deepEqual(adoptB.card.alternate_greetings,['听雨药铺 · 只在原稿']);
      assert.equal((await readState()).drafts.length,0);
      console.log('Both manuscripts adopted independently:',mode);
    }
    console.log('Empty, identical, reserved and conflict batches stayed independent through editing and adopting both sets.');
  }

  async function legacyBatches(){
    for(const issue of ['shared','quote','revision','empty']){
      const packet=structuredClone(complete),row=packet.workState.creationSessions[0];
      const batchId=row.drafts.creationBatchId;
      if(issue==='quote')row.firstCard.lockedQuotes=[{slot:'description',text:'缺失的原句'}];
      if(issue==='revision')row.firstCard.openings[1].revision='0-x-y';
      if(issue==='shared' || issue==='empty')packet.workState.creationSessions.push({...structuredClone(row),id:'peer'});
      if(issue==='empty'){
        row.firstCard.delivery.generated=false;row.firstCard.step='brief';
        packet.workState.drafts=[];
      }
      await replace(packet,true);
      const before=await readState(),peer=await historical('peer');
      await resumeById(row.id,action('separate'));
      assert.equal(await run(()=>!!document.querySelector('[data-first-action=adopt],[data-first-passage],[data-first-action=offline]')),false);
      if(issue==='shared')await languageCheck(history);
      assert.deepEqual(await readState(),before);
      await click(action('separate'));await show(issue==='shared'?action('adopt'):ideaField);
      const after=await saved();
      assert.equal(after.id,row.id);assert.notEqual(after.drafts.creationBatchId,batchId);
      for(const key of ['lockedQuotes','budget','clarifications'])assert.deepEqual(after.firstCard[key],row.firstCard[key]);
      assert.deepEqual(await historical('peer'),peer);
      if(issue!=='shared'){await click(action('offline'));await show(action('adopt'));}
      assert.deepEqual((await readState()).drafts.filter(d=>d.plan.batchId===batchId),before.drafts);
      await click(action('adopt'));await show(action('png'));
      assert.deepEqual((await readState()).drafts,before.drafts);
      assert.deepEqual(await historical('peer'),peer);
    }
    console.log('Legacy shared, unmatched and empty sessions were blocked until explicit separation. Original shelf and peer preserved.');
  }

  async function keywordChecks(){
    await reset();win.setContentSize(320,820);
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const en=lang!=='zh',name=en?'Rainbell Pharmacy':'听雨药铺';
      const problem=en?'Rainbell Pharmacy counter shutters':'听雨药铺的柜台和印泥';
      for(const text of [en?'Were you at Rainbell Pharmacy today?':'你今天去过听雨药铺吗？',problem]){
        await go('home');await language(lang);
        await click(startIdea);await show(ideaField);
        await input(ideaField,en?'A courier brings a parcel.':'夜班送信人要去药铺。');await lock(text);
        const initial=await saved(),before=await readState();
        await click(action('offline'));
        if(text===problem){
          await show(action('move-quotes'));
          const evidence=await run(async()=>{
            await document.fonts.ready;
            const panel=document.querySelector('[data-first-keyword-conflict]');
            return {text:panel.innerText,fallback:TAUI.t('模型没有返回有效的结果对象。'),
              overflow:document.documentElement.scrollWidth>innerWidth+1 || [...panel.querySelectorAll('button')].some(el=>{
                const r=el.getBoundingClientRect();return r.right>innerWidth+1||r.left< -1;
              }),slot:TAUI.t('主开场'),move:TAUI.t('第二段开场')};
          });
          assert.equal(evidence.overflow,false,lang);
          for(const label of [name,text,evidence.slot,evidence.move])assert.ok(evidence.text.includes(label),lang+' '+label);
          assert.doesNotMatch(evidence.text,/first\.|\{\w+\}|模型没有/);
          if(en)assert.doesNotMatch(evidence.text+evidence.fallback,/原句|开场|模型没有|改锁到|请更换/);
          if(en && lang!=='ja')assert.doesNotMatch(evidence.text+evidence.fallback,/\p{Script=Han}/u);
          assert.deepEqual((await readState()).drafts,before.drafts);
          assert.deepEqual(await saved(),initial);
          await click(action('move-quotes'));await wait(()=>!document.querySelector('[data-first-keyword-conflict]'),'lock moved');
          await click(action('offline'));
        }
        await show(action('adopt'));
        const current=await saved();
        assert.equal(current.id,initial.id);assert.equal(current.firstCard.budget.usedRequests,0);
        assert.equal((await readState()).drafts.length,before.drafts.length+2);
        const slot=text===problem?'alternate_greetings[0]':'first_mes';
        assert.deepEqual(current.firstCard.lockedQuotes,[{slot,text}]);
        assert.ok(await run((slot,text)=>document.querySelector('[data-first-passage="'+slot+'"] p').textContent.includes(text),slot,text));
        assert.deepEqual(current.firstCard.brief.locations[1].keywords,[text===problem?name:en?'counter':'柜台']);
      }
    }
    win.setContentSize(1280,900);await language('zh');
    console.log('Six locales at 320px with motion disabled: default conflict fallback, localized full collision, explicit quote moves and zero requests passed.');
  }

  await historyChecks();
  await independentBatches();
  await legacyBatches();
  await keywordChecks();

  async function undoWhileRenaming(id){
    // Pause after the actual durable commit. A fresh window then reads that
    // revision and saves a title before the original click handler returns.
    await run(()=>{
      const db=TALibraryDB.database(),transaction=db.transaction,commit=TAUI.commitLibrary;
      window.undoWrites=[];
      db.transaction=function(...args){
        const tx=transaction.apply(this,args);
        if(tx.mode==='readwrite' && tx.objectStoreNames.contains('creationSessions'))undoWrites.push([...tx.objectStoreNames]);
        return tx;
      };
      TAUI.commitLibrary=async(...args)=>{
        const result=await commit(...args);
        await new Promise(resolve=>{window.releaseUndo=resolve;});
        return result;
      };
      window.undoDone=document.querySelector('[data-first-action=undo]').onclick().finally(()=>{
        delete db.transaction;TAUI.commitLibrary=commit;
      });
    });
    await wait(()=>!!window.releaseUndo,'durable undo');
    const second=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
    const read=(fn,...args)=>second.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    let renamed;
    try{
      await second.loadFile(path.join(__dirname,'..','index.html'));await waitForWorkbench(read,'index');
      renamed=await read(async id=>{
        const row=await TACreationSessions.get(id);
        return TACreationSessions.save({...row,title:'撤销后的新标题'},row.updatedAt);
      },id);
    }finally{
      second.destroy();
      await run(async()=>{window.releaseUndo();await window.undoDone;});
    }
    const {writes,local,conflict}=await run(()=>({writes:window.undoWrites,
      local:JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).project.firstCard,
      conflict:!document.querySelector('[data-session-conflict]').hidden}));
    assert.equal(writes.length,1);assert.ok(writes[0].includes('drafts') && writes[0].includes('libraryRecords'));
    assert.equal(conflict,false);assert.equal(local.step,'revise');assert.deepEqual(local,renamed.firstCard);
    assert.deepEqual(local.delivery,{generated:true,adopted:false,exported:false,stVerified:false});
    assert.deepEqual(await run(id=>TACreationSessions.get(id),id),renamed);
  }
});
