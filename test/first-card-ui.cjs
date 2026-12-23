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

suite('first-card',async({open,run,wait,click,input,download,win})=>{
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
  await open('index');await language('zh');
  if(process.env.QUILVORI_TEST_PHASE==='first-card'){
    await run(()=>{NIJANStudio.selectKit();return TAUI.go('studio');});
    await sealed('[data-blueprint-new]');
    await click('[data-open-presets]');await show('[data-preset-search]');
    await click('dialog[open] [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'presets closed');
    await go('home');
    assert.equal(await run(()=>NIJANModel.configured()),false);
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
});
