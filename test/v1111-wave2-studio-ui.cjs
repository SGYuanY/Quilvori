'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {unzipSync}=require('fflate');
const suite=require('./desktop-fixture.cjs');

suite('v1111-wave2-studio',async({win,open,run,wait,click,input,download})=>{
  const idle=()=>wait(()=>!NIJANStudio.running(),'finished workbench request');
  const request=name=>wait(n=>jobs[0]?.name===n,'request '+name,name);
  const resolve=async value=>{await run(v=>jobs.shift().resolve(v),value);await idle();};
  const go=page=>run(page=>TAUI.go(page),page);
  const select=(selector,value)=>run((s,v)=>{const el=q(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
  const reset=async()=>{
    await open('index');
    await run(async()=>{
      TAI18n.save({lang:'zh'});
      window.q=s=>document.querySelector(s);
      window.jobs=[];
      window.messages=()=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)||'[]');
      window.edit=id=>NIJANStudio.openFor({kind:'character',cardId:id,referenceBookId:'',fields:['description']});
      const lib=TAStore.emptyLibrary();
      lib.characters=['Aster','River'].map((name,id)=>({...TACharacterEditor.create(),id,name,description:'Draft '+name,
        updatedAt:id?'2026-12-14T01:00:00.000Z':'2026-12-15T01:00:00.000Z'}));
      lib.worldBooks=[{id:0,name:'Port',entries:[{id:'0',comment:'Sky',keys:['sky'],content:'Cloudy'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      Object.assign(TAUI.state.sel,{character:0,checkChar:0,book:0});
      TAUI.go('home');
      NIJANModel.configured=()=>true;
      NIJANModel.runTask=(name,context,options)=>new Promise((resolve,reject)=>jobs.push({name,context,options,resolve,reject}));
    });
  };
  await reset();

  // R09. Both work types open the sandbox. Changing cards still asks before
  // discarding the text being composed in the live conversation.
  assert.deepEqual(await run(()=>['zh','en','ja','ru','ko','th'].map(lang=>{
    TAI18n.save({lang});TAUI.go('home');return q('[data-resume-studio] span').textContent;
  })),['去沙盒试聊','Open sandbox chat','サンドボックスで試しにチャット','Открыть пробный чат в песочнице','샌드박스에서 대화 테스트','เปิดแชตทดลองในแซนด์บ็อกซ์']);
  await run(()=>{TAI18n.save({lang:'zh'});edit(1);TAUI.go('home');});
  await click('[data-resume-studio]');
  assert.deepEqual(await run(()=>[!!q('[data-playtest-panel]'),!!q('#ai-original'),q('[data-playtest-pick=card]').value]),[true,false,'0']);
  await input('[data-playtest-input]','Keep my message');
  await run(()=>{TAUI.state.lib.characters[1].updatedAt='2026-12-16T01:00:00.000Z';TAUI.go('home');});
  await click('[data-resume-studio]');
  await wait(()=>!!q('#modal-root [data-act=restart]'),'confirm change of character');
  await click('#modal-root [data-act=cancel]');
  await wait(()=>q('[data-playtest-pick=card]')?.value==='0','kept character');
  assert.equal(await run(()=>q('[data-playtest-input]').value),'Keep my message');
  await run(()=>{TAUI.state.lib.worldBooks[0].updatedAt='2026-12-17T01:00:00.000Z';TAUI.go('home');});
  await click('[data-resume-studio][data-resume-kind=book]');
  assert.equal(await run(()=>q('[data-playtest-pick=book]').value),'0');

  // R04. Keep independent, unsaved originals through a normal response,
  // cancellation and switching the visible work. Never commit those edits.
  for(const ending of ['complete','cancel']){
    await run(()=>edit('0'));
    await input('#ai-instruction','Proofread');await click('#ai-revise');await request('edit');
    const manual='\nAuthor text during '+ending;
    await input('#ai-original',manual);
    await input('#ai-instruction','New instruction');
    if(ending==='cancel')await click('#ai-stop');
    await resolve({changes:[]});
    assert.deepEqual(await run(()=>[q('#ai-original').value,q('#ai-instruction').value,TAUI.state.lib.characters[0].description]),
      [manual,'New instruction','Draft Aster']);
    await run(()=>edit(1));assert.equal(await run(()=>q('#ai-original').value),'Draft River');
    await run(()=>edit(0));assert.equal(await run(()=>q('#ai-original').value),manual);
  }

  // R08. A checked permission reaches one request, never its successor.
  await click('#ai-allow-clear');await input('#ai-instruction','Clear this field');await click('#ai-revise');await request('edit');
  assert.deepEqual(await run(()=>[jobs[0].context.allowClear,q('#ai-allow-clear').checked]),[true,false]);
  await resolve({changes:[]});
  await click('#ai-revise');await request('edit');
  assert.equal(await run(()=>jobs[0].context.allowClear),false);await resolve({changes:[]});
  await click('#ai-allow-clear');await select('#ai-field-pick','scenario');
  assert.equal(await run(()=>q('#ai-allow-clear').checked),false);
  await click('#ai-allow-clear');await run(()=>edit(1));
  await input('#ai-instruction','Shorten');await click('#ai-revise');await request('edit');
  assert.deepEqual(await run(()=>[jobs[0].context.targets[0].id,jobs[0].context.allowClear]),[1,false]);
  await resolve({changes:[]});
  await click('#ai-allow-clear');await click('[data-mode=create]');await click('[data-mode=pair]');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});
  assert.equal(await run(()=>q('#ai-allow-clear').checked),false);

  // R04/R08. A works-only backup may reuse the same ID for unrelated text.
  await run(()=>edit(0));
  await click('#ai-allow-clear');
  const replacements=await run(async()=>{
    const original=structuredClone(TAUI.state.lib),states=[];
    for(const change of [false,true,false]){
      const next=structuredClone(original);
      next.characters[0].id='0';
      if(change)Object.assign(next.characters[0],{name:'New owner',description:'New source'});
      TAUI.go('home');
      await TAUI.commitLibrary(TAStore.verify(next),[],false,null,{resetWorldEditors:true,worldSync:{reset:true}});
      TAUI.go('studio');
      states.push([q('#ai-original').value,q('#ai-allow-clear').checked]);
    }
    return states;
  });
  assert.deepEqual(replacements,[['\nAuthor text during cancel',false],['New source',false],['\nAuthor text during cancel',false]]);

  // R05. A replacement library can change '0' to 0 while retaining the
  // checked target. If it disappears altogether, don't issue a blank review.
  await run(async()=>{
    NIJANStudio.openFor({kind:'world',bookId:'0',entryId:'0',referenceCardId:''});
    const next=structuredClone(TAUI.state.lib);next.worldBooks[0].entries[0].id=0;
    await TAUI.commitLibrary(TAStore.verify(next),[],false,null,{resetWorldEditors:true,worldSync:{reset:true}});
    TAUI.go('studio');
  });
  assert.equal(await run(()=>q('[data-target="0"]').checked),true);
  await click('[data-mode=review]');await click('#ai-review');await request('review');
  assert.deepEqual(await run(()=>[jobs[0].context.book.entries.map(e=>e.id),jobs[0].context.book.scope.entryIds]),[[0],[0]]);
  await resolve({items:[]});
  await run(async()=>{await TAUI.flush();TAUI.state.lib.worldBooks[0].entries[0].id='removed';TAUI.renderStage();});
  await click('#ai-review');
  assert.deepEqual(await run(()=>[jobs.length,TAUI.state.lib.settings.aiReviews.length,
    messages().some(r=>r.summary===TAUI.t('目标已不存在，请重新选择。'))]),[0,1,true]);

  // R02 and R10. Pause the real IndexedDB read. Switching mode invalidates
  // preparation, changing references does not alter the original request.
  await reset();
  assert.equal(await run(async()=>{
    const plan=TACreativeBatch.plan(NIJANCreation.stageDrafts(TAUI.state.lib,[],['character']).virtual,
      'character',{character:{name:'Atlas',description:'North'}},{brief:'Story A'},
      {batchId:'A1',inputs:{brief:'Story A',modules:['character'],cardId:'',bookId:''}});
    await TAStudioDrafts.keep(plan,true);window.draftId=plan.id;
    NIJANStudio.openFor({kind:'character',cardId:1,referenceBookId:0});
    return NIJANStudio.openDraft(draftId);
  }),true);
  const pauseRead=()=>run(()=>{
    const read=TAStudioDrafts.readCurrent;
    window.gate=Promise.withResolvers();window.readPending=false;
    TAStudioDrafts.readCurrent=async plan=>{
      TAStudioDrafts.readCurrent=read;
      const row=await read(plan);window.readPending=true;await gate.promise;return row;
    };
  });
  await pauseRead();await click('#ai-create');await wait(()=>readPending,'deferred draft read');
  await click('[data-mode=pair]');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});
  await run(async()=>{gate.resolve();await new Promise(r=>setTimeout(r,0));});
  assert.deepEqual(await run(()=>[jobs.length,NIJANStudio.running()]),[0,false]);
  await click('[data-mode=create]');
  await select('#ai-card-pick','0');await select('#ai-book-pick','0');await select('[data-ref-book-mode]','full');
  await pauseRead();await click('#ai-create');await wait(()=>readPending,'reference snapshot');
  await select('#ai-card-pick','');await select('#ai-book-pick','');
  await run(()=>gate.resolve());await request('create:character');
  assert.deepEqual(await run(()=>{
    const {context,options:{creationInput:input}}=jobs[0];
    return [context.reference.card.name,context.reference.book.name,input.cardId,input.bookId,input.creationRefOptions.mode];
  }),['Aster','Port',0,0,'full']);
  await click('#ai-stop');await resolve({});
  await run(()=>edit(0));await input('#ai-instruction','Proofread');await click('#ai-revise');await request('edit');
  await click('[data-mode=playtest]');await go('home');
  assert.equal(await run(()=>NIJANStudio.openDraft(draftId)),false);
  assert.deepEqual(await run(()=>[TAUI.state.route,messages().some(r=>r.summary===TAUI.t('已有任务正在运行，可先打开其他栏目。'))]),['home',true]);
  await resolve({changes:[]});
  assert.equal(await run(()=>NIJANStudio.openDraft(draftId)),true);
  assert.ok(await run(()=>q('[data-plan="'+CSS.escape(draftId)+'"]') && !!q('#ai-create')));

  // R03. The outgoing context and subsequent discussion must both remain isolated.
  await click('#ai-create-new');await input('#ai-brief','Story B');
  await input('#ai-creation-message','Story B in the desert');await click('#ai-discuss');await request('discuss');
  await resolve({reply:'Story B has a sandstorm.'});
  await run(()=>{q('[data-draft-editor]').open=true;});
  await input('[data-draft-instruction]','Describe winter in Story A');await click('[data-refine-draft]');await request('edit');
  assert.deepEqual(await run(()=>jobs[0].context.history),[]);
  await run(()=>{
    const {context,resolve}=jobs.shift();
    resolve(NIJANAI.validate('edit',{changes:[{target:'character',id:context.targets[0].id,fields:{description:'Cold.'}}]},context));
  });
  await idle();
  assert.equal(await run(()=>TAStudioDrafts.pending()[0].plan.operations[0].value.description),'Cold.');
  await input('#ai-creation-message','Continue B');await click('#ai-discuss');await request('discuss');
  assert.deepEqual(await run(()=>jobs[0].context.history.map(row=>row.text)),['Story B in the desert','Story B has a sandstorm.']);
  await resolve({reply:'Done'});

  // R06/R07. Exercise the shell and scanner in the same durable import.
  await reset();
  assert.deepEqual(await run(async()=>{
    const encode=v=>new TextEncoder().encode(JSON.stringify(v));
    const card=name=>({spec:'chara_card_v2',data:{name,description:'Original body'}});
    const files={'cards/a.json':encode(card('Old'))},paths={cards:'cards',worlds:'worlds'};
    const adapter={list:async name=>Object.keys(files).filter(k=>k.startsWith(name+'/')).map(full=>({full,name:full.split('/')[1]})),
      read:async key=>files[key]};
    const {library}=await TAFolderImport.importAll(TAStore.emptyLibrary(),paths,adapter);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=16;
    library.characters[0].id=0;library.characters[0].avatarAssetId=0;
    library.settings.folderImports['cards/a.json'].id='0';
    library.assets.push({id:0,kind:'avatar',name:'Manual',dataUrl:canvas.toDataURL()});
    library.worldBooks.push({id:0,name:'Existing book',entries:[]});
    await TAUI.commitLibrary(TAStore.verify(library),[],true);
    Object.assign(TAUI.state.sel,{character:0,checkChar:0,book:0});
    const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
    files['cards/a.png']=TAPng.embedChara(png,JSON.stringify(card('Old')));
    files['cards/c.json']=encode(card('New'));
    files['worlds/harbor.json']=encode({name:'Harbor',entries:{0:{uid:0,content:'New'}}});
    const report=await TAUI.readFolders(paths,{adapter}),{sel,lib}=TAUI.state;
    return [report.failed.length,report.cards,report.books,sel.character,sel.checkChar,sel.book,TAStore.byId(lib.characters,'0').avatarAssetId];
  }),[0,2,1,0,0,0,0]);

  // S12. A real Worker must return the chosen picture in both trial modes.
  await reset();
  await run(async()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=12;
    const dataUrl=canvas.toDataURL(),lib=structuredClone(TAUI.state.lib);
    const {tags,...rule}=TAWorkEditorTools.stickerRule('Aster',Array.from({length:150},(_,i)=>({name:'pic'+(i+1)+'.png',dataUrl})));
    lib.regexScripts=[{...rule,id:'quilvori-sticker-test',scriptName:'Faces'}];
    lib.quickReplySets=[{id:0,name:'Crew',replies:[{id:0,label:'Call',message:'Hello.'}]}];
    lib.promptPresets=[{id:0,name:'Beacon',blocks:[{id:0,name:'Signal',role:'system',kind:'system',enabled:true,content:'Hello.'}]}];
    lib.stickerPacks=[{id:0,name:'Faces',mode:'both',stickers:[{name:'joy.png',dataUrl}]}];
    lib.characters[0].stickerPackId=0;
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.go('regex');
  });
  for(const n of [99,100,101,150]){
    const expected='<img class="quilvori-sticker" src="/characters/Aster/pic'+n+'.png" alt="pic'+n+'">';
    await input('#lab','[表情:pic'+n+']');
    await wait(image=>q('#lab-out')?.textContent.endsWith(image),'group '+n,expected);
    const result=await run(()=>q('#lab-out').textContent.split('\n').at(-1));
    assert.equal(result,expected);
  }
  await click('[data-regex-chain-all]');await click('[data-regex-chain-run]');
  await wait(()=>q('[data-regex-chain-out]')?.textContent.includes('pic150.png'),'sticker chain');
  assert.equal(await run(()=>q('[data-regex-chain-out]').textContent),'<img class="quilvori-sticker" src="/characters/Aster/pic150.png" alt="pic150">');

  // N01. Connect the bridge promise to the actual Electron completion event.
  // No slip or receipt may be produced before the save is confirmed.
  await run(()=>{
    window.exportsSeen=[];
    document.addEventListener('tavern-export',e=>exportsSeen.push(e.detail.transaction));
    window.nijanDesktop={waitForBundleDownload:url=>{
      window.saveGate=Promise.withResolvers();window.downloadUrl=url;return saveGate.promise;
    }};
  });
  for(const [view,kind] of [['regex','regex'],['prompts','preset'],['quick','quick'],['sections','sections']]){
    await go(view);
    if(view==='prompts')await run(()=>TAUI.openAddress('prompts.html?tab=legacy'));
    if(view==='sections'){
      await click('[data-sec=style]');
      await run(async()=>{await TAUI.flush();q('.section-transfer').open=true;});
    }
    const before=await run(()=>messages().map(r=>r.id));
    const cancelled=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No download for '+view)),8500);
      win.webContents.session.once('will-download',(_,item)=>{
        item.setSavePath(path.join(process.env.QUILVORI_TEST_PROFILE,'cancel-'+kind+'.json'));
        item.once('done',(_,state)=>{clearTimeout(timer);resolve(state);});
        item.cancel();
      });
    });
    await click('[data-st-pack="'+kind+'"]');
    const state=await cancelled;assert.equal(state,'cancelled');
    assert.deepEqual(await run(()=>[exportsSeen.length,q('#export-slip').textContent,downloadUrl.startsWith('blob:')]),[0,'',true]);
    await run(state=>saveGate.resolve(state),state);
    await wait(ids=>messages().some(r=>!ids.includes(r.id) && r.summary.includes(TAUI.t('已取消下载酒馆资源包。'))),'cancelled '+kind,before);
    assert.deepEqual(await run(ids=>[exportsSeen.length,q('#export-slip').textContent,
      messages().filter(r=>!ids.includes(r.id) && r.event==='文件导出').length],before),[0,'',0]);
  }

  // N02. Move to a different card before image processing returns. The ZIP
  // and every update to its message must retain the original numeric zero.
  await run(()=>{
    TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.go('characters');
    q('#st-bundle').open=true;
    q('#st-bundle [data-zip]').addEventListener('click',()=>{
      q('[data-act=view-gallery]').click();q('[data-open-card="1"]').click();
    },{once:true});
  });
  await wait(()=>q('#st-bundle [data-zip]')?.disabled===false,'ZIP ready');
  const zip=await download('#st-bundle [data-zip]');
  assert.equal(zip.filename,'Aster.zip');assert.ok(unzipSync(zip.bytes)['characters/Aster.png']);
  assert.deepEqual(await run(()=>[TAUI.state.sel.character,exportsSeen.length]),[1,0]);
  await run(()=>saveGate.resolve('completed'));
  await wait(()=>messages().some(r=>r.title==='Aster.zip' && r.event==='酒馆 ZIP 已导出'),'zip receipt');
  assert.deepEqual(await run(()=>messages().filter(r=>r.title==='Aster.zip').map(r=>[r.id===exportsSeen[0].id,r.route,r.work])),
    [[true,'characters',{kind:'character',id:0,name:'Aster'}]]);

  // N07. Even if expression writing finishes later, each JSON click gets
  // one distinct receipt. Keep the combined outcome for all three endings.
  await run(()=>{
    TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.renderStage();
    nijanDesktop.getPaths=async()=>({cards:'fixture'});
    nijanDesktop.writeExpressions=async()=>{window.expressions=Promise.withResolvers();return expressions.promise;};
  });
  for(const state of ['success','cancel','failure']){
    const before=await run(()=>{window.expressions=null;return messages().map(r=>r.id);});
    const json=await download('[data-act=json]');
    assert.equal(json.filename,'Aster.json');assert.equal(JSON.parse(json.bytes.toString('utf8')).data.name,'Aster');
    await wait(()=>!!window.expressions,'expression branch');
    const summary=await run(()=>messages().find(r=>r.id===exportsSeen.at(-1).id).summary);
    await run(state=>{
      if(state==='failure')expressions.reject(Error('fixture failure'));
      else expressions.resolve(state==='cancel'?{canceled:true}:{directory:'fixture/Aster'});
    },state);
    await wait(previous=>messages().find(r=>r.id===exportsSeen.at(-1).id)?.summary!==previous,'combined result',summary);
    const rows=await run(ids=>messages().filter(r=>!ids.includes(r.id) && r.title==='Aster.json').map(r=>
      [r.id===exportsSeen.at(-1).id,r.event,r.work.id,r.summary,r.severity]),before);
    assert.equal(rows.length,1);
    assert.deepEqual(rows[0].slice(0,3),[true,'角色卡导出',0]);
    assert.ok(rows[0][3].startsWith(summary));
    assert.ok(rows[0][3].includes({success:'fixture/Aster',cancel:'已取消表情导出',failure:'fixture failure'}[state]));
    assert.equal(rows[0][4],{success:'success',cancel:'info',failure:'error'}[state]);
  }

  // R01. Hold the restore point, queue draft delivery behind the clear and
  // then release it. A same-session quota failure must still leave a preview.
  for(const timing of ['quota','during','after']){
    await reset();
    const result=await run(async timing=>{
      const started=Promise.withResolvers(),answer=Promise.withResolvers(),entered=Promise.withResolvers();
      const release=Promise.withResolvers(),queued=Promise.withResolvers(),settled=Promise.withResolvers();
      NIJANModel.runTask=(name,context)=>{started.resolve({name,context});return answer.promise;};
      const keep=TAStudioDrafts.keep;
      TAStudioDrafts.keep=async(...args)=>{
        try{
          if(timing==='quota')throw new DOMException('Synthetic quota','QuotaExceededError');
          return await keep(...args);
        }finally{settled.resolve();}
      };
      TAUI.go('studio');q('[data-mode=create]').click();
      q('#ai-brief').value='Old project';q('#ai-brief').dispatchEvent(new Event('input',{bubbles:true}));
      for(const item of document.querySelectorAll('[data-module]'))item.checked=item.dataset.module==='character';
      q('#ai-create').click();const request=await started.promise;
      const before=TARestorePoints.beforeChange;
      TARestorePoints.beforeChange=async()=>{entered.resolve();await release.promise;return before.call(TARestorePoints);};
      const write=TALibraryDB.enqueueDraftWrite;
      TALibraryDB.enqueueDraftWrite=(...args)=>{queued.resolve();return write(...args);};
      const epoch=TACreationRecords.epoch();
      const erase=timing==='quota'?null:TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      if(erase)await entered.promise;
      if(timing==='after'){release.resolve();await erase;}
      const reply=NIJANAI.validate('create:character',{character:{name:'Draft',description:'Before reset'}},request.context);
      const record={output:JSON.stringify(reply),workKinds:['character'],task:request.name,id:crypto.randomUUID(),epoch,
        startedAt:new Date().toISOString(),status:'validated'};
      await TACreationRecords.save(record);
      answer.resolve({recordId:record.id,sourceKey:record.sourceKey,results:{character:reply},errors:{},present:['character']});
      if(timing==='during'){await queued.promise;release.resolve();await erase;}
      if(timing!=='after')await settled.promise;
      await new Promise(r=>setTimeout(r,0));TAUI.go('studio');NIJANStudio.flushPersist();
      const count=name=>new Promise((resolve,reject)=>{
        const req=TALibraryDB.database().transaction([name]).objectStore(name).count();
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      const session=JSON.parse(sessionStorage.getItem('realmweave-studio.v2')||'{}');
      return [session.plans?.length||0,q('#stage').textContent.includes('Before reset'),await count('drafts'),await count('creationRecords')];
    },timing);
    assert.deepEqual(result,timing==='quota'?[1,true,0,1]:[0,false,0,0],timing);
    if(timing!=='quota'){
      await open('studio');
      assert.deepEqual(await run(()=>[TAStudioDrafts.pending().length,document.querySelector('#stage').textContent.includes('Before reset')]),[0,false]);
    }
  }
  console.log('Verified R01–R10, S12 and N01/N02/N07 in an isolated desktop profile.');
});
