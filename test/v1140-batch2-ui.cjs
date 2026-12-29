'use strict';
// All text, credentials and model replies here are disposable fixtures.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

suite('v1140-batch2',async({win,open,run,wait,click,input,download,file})=>{
  const renderer=[],external=[],api=win.webContents.debugger;
  win.webContents.on('console-message',({level,message})=>{if(level==='error')renderer.push(message);});
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(?:https?|wss?|ftp):/i.test(url);
    if(remote)external.push(new URL(url).hostname);
    done({cancel:remote});
  });
  await open('index');
  const has=q=>wait(s=>!!document.querySelector(s),q,q);
  const visible=q=>wait(s=>!!document.querySelector(s)?.getClientRects().length,'visible '+q,q);
  const enabled=q=>wait(s=>document.querySelector(s)?.matches(':enabled') && !!document.querySelector(s).getClientRects().length,'enabled '+q,q);
  const choose=(q,value)=>run((s,v)=>{
    const select=document.querySelector(s);
    if(!select||select.matches(':disabled'))throw Error('Missing selector '+s);
    select.value=v;if(select.value!==v)throw Error('Missing '+v+' in '+s);
    select.dispatchEvent(new Event('change',{bubbles:true}));
  },q,String(value));
  const fits=async phase=>{
    for(const width of [320,390,1440]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const problems=await run(async()=>{
        await document.fonts.ready;
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const nodes=document.querySelectorAll('html,#stage,.qv-authoring-tools,.qc-book-actions,.ws-editor-heading,.qv-card-bar-main,'+
          'dialog[open],.preset-body,.preset-head,.preset-item,.preset-grid,.preset-diff,.preset-actions,.preset-warning,'+
          '.bp-body,.bp-row,.bp-steps,.bp-footer,.bp-queue-item,.bp-cell,.bp-actions,.bp-grid,.bp-box,dialog[open] .btn');
        return Array.from(nodes).filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+1)
          .map(el=>[el.id||el.className||el.tagName,el.clientWidth,el.scrollWidth]);
      });
      assert.deepEqual(problems,[],phase+' at '+width+'px');
    }
  };
  const closeLibrary=async()=>{
    await click('dialog[open] [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'preset dialog closed');
  };
  const pin='  雪线的低处，岩缝里有蓝色的盐。\r\n\r\n  最后一行只留在本机。  \r\n';
  const source='林微向旅人询问来路。\r\n小微听过回答再取出地图。';
  const target='原有段落。';
  const {writer,second}=await run(async(source,target,pin)=>{
    TAI18n.save({lang:'zh',hideStarterGuide:true});TAI18n.apply();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',system_prompt:source,embeddedBookId:'0'},
      {...TACharacterEditor.create(),id:'1',name:'苏岚',system_prompt:target,description:'沿雪线绘制山脊图。',lockedFields:['personality']}];
    const original={...TAWorldEditor.createEntry(),id:0,comment:'林微的路标',content:'林微用石子标出返程方向。',
      category:'rule',position:'at_depth',keys:['林微','路标'],secondaryKeys:['小微'],depth:0,order:0,constant:true,locked:true};
    lib.worldBooks=[{id:0,name:'雾港手册（示例）',description:'港口地理。',entries:[original]}];
    lib.writingReferences=[{id:0,edition:'one',...TAWritingReferences.fromText('前站手记（示例）',pin,'world')}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    const settings={baseUrl:'https://qv.invalid/v1',key:'writer-fixture',protocol:'chat',model:'writer'};
    NIJANModel.save(settings);
    const writer=NIJANModel.profiles().find(row=>row.active).id;
    NIJANModel.newProfile('精修（示例）');NIJANModel.save({...settings,key:'polish-fixture',model:'polish'});
    const second=NIJANModel.profiles().find(row=>row.active).id;
    NIJANModel.selectProfile(writer);await NIJANModel.flushCredentials();
    window.wire=[];window.liveCalls=0;window.peak=0;
    window.fetch=async(url,init)=>{
      if(url!=='https://qv.invalid/v1/chat/completions')throw Error('Unexpected model destination');
      const body=JSON.parse(init.body),data=JSON.parse(body.messages[1].content),{current,reference}=data;
      const reply=value=>Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
      wire.push({model:body.model,data});window.peak=Math.max(peak,++window.liveCalls);
      try{
        if(data.preset)return reply({summary:'沿用条款',adaptedContent:'苏岚把地图交给来客。',adaptedKeys:[],notes:''});
        if(current.stage==='outline')return reply({rows:reference.directory.slice(current.offset,current.offset+current.count).map((spec,i)=>({
          category:spec.category,comment:['山道','路标颜色','夜宿','渡口','归途'][i],constant:i===0,keys:i?['山道']:[],
          position:'before_char',depth:4,order:100+i,length:'standard',summary:'介绍山道和沿途路标。'
        }))});
        if(current.comment==='路标颜色' && !current.instruction)return reply({content:''});
        return reply({content:current.comment+' · '+(current.instruction||'正文')});
      }finally{window.liveCalls--;}
    };
    Object.assign(TAUI.state.sel,{character:'0',book:'0',entry:'0'});
    TAUI.state.cardView='edit';TAUI.go('characters');
    return {writer,second};
  },source,target,pin);
  const bp=k=>'.world-blueprint [data-bp="'+k+'"]';
  const fld=k=>'[data-bp-field="'+k+'"]';
  const row=i=>'.bp-table > .bp-row:nth-child('+i+') ';
  const item=i=>'.bp-queue-item:nth-of-type('+i+') ';
  const state=()=>run(()=>TAWorldBlueprint.load().rows.filter(r=>r.selected).map(r=>[r.comment,r.content,r.locked,r.state]));
  const saved=async()=>wait(()=>!document.querySelector('#app').inert && TAUI.state.save==='saved','saved library');
  const openStudio=async()=>{
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await run(()=>{NIJANStudio.selectKit();TAUI.go('studio');});
    await enabled('[data-blueprint-new]');
  };
  const applyById=id=>click('[data-preset-apply="'+id+'"]');
  api.attach('1.3');
  try{
    await has('#char-form');
    assert.equal(await run(()=>document.querySelectorAll('[data-save-preset],[data-open-presets]').length),0);
    await click('[data-fold=system_prompt] .fold-name');
    await run(()=>{TAAuthoringPresetsPanel.saveCard(TAStore.byId(TAUI.state.lib.characters,0),'system_prompt');});
    await visible('[data-preset-content]');
    assert.deepEqual(await run(()=>['field','source-names','content'].map(k=>document.querySelector('[data-preset-'+k+']').value)),
      ['system_prompt','林微',source.replace('\r\n','\n')]);
    await input('[data-preset-name]','问路规则');await input('[data-preset-source-names]','林微\n小微');
    await fits('capture');await click('[data-preset-save]');await enabled('[data-preset-undo]');
    const first=await run(()=>TAUI.state.lib.authoringPresets[0]);
    assert.equal(first.content,source);assert.deepEqual(first.sourceNames,['林微','小微']);
    assert.equal(await run(()=>document.querySelectorAll('[data-preset-clone]').length),3);
    await fits('library');
    const pack=JSON.parse((await download('[data-preset-export-all]')).bytes.toString('utf8'));
    assert.deepEqual(pack.presets,[first]);
    await file(pack);await click('[data-preset-import]');
    await wait(()=>TAUI.state.lib.authoringPresets.length===2,'collision imported as a fresh preset');
    assert.ok(await run(()=>!TAStore.sameId(...TAUI.state.lib.authoringPresets.map(r=>r.id))));
    await click('[data-preset-undo]');await wait(()=>TAUI.state.lib.authoringPresets.length===1,'import undone');
    await applyById(first.id);await choose('[data-preset-card]',1);await choose('[data-preset-write]','replace');
    await click('[data-preset-preview]');await visible('[data-preset-residues]');
    assert.ok(await run(()=>document.querySelector('[data-preset-residues]').innerText.includes('小微') &&
      document.querySelector('[data-preset-commit]').disabled && document.querySelector('.preset-diff pre[data-no-translate]') &&
      document.querySelector('[data-preset-adapted]').value.includes('苏岚')));
    await fits('old-name warning and diff');
    await input('[data-preset-to="1"]','小岚');await click('[data-preset-replace]');await enabled('[data-preset-commit]');
    await click('[data-preset-commit]');await enabled('[data-preset-undo]');await saved();
    assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.characters[1].system_prompt),
      source.replace('林微','苏岚').replace('小微','小岚'));
    assert.equal(await run(async()=>(await TAHistory.list('characters',1))[0].value.system_prompt),target);
    await click('[data-preset-undo]');await wait(t=>TAUI.state.lib.characters[1].system_prompt===t,'preset undone',target);
    assert.equal(await run(()=>wire.length),0);
    await applyById(first.id);await choose('[data-preset-card]',1);await choose('[data-preset-field]','personality');
    await input('[data-preset-to="1"]','小岚');await click('[data-preset-preview]');await visible('[data-preset-diff]');
    assert.ok(await run(()=>document.querySelector('[data-preset-commit]').disabled && document.querySelector('[data-preset-diff]').innerText.includes('锁定')));
    await choose('[data-preset-field]','system_prompt');await choose('[data-preset-mode]','ai');
    await choose('.authoring-presets [data-profile-id]',second);
    await click('[data-preset-preview]');await enabled('[data-preset-commit]');
    assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),'苏岚把地图交给来客。');
    assert.equal(await run(()=>wire[0].model),'polish');
    await closeLibrary();
    await run(()=>TAUI.go('lore'));await visible('#book-select');
    assert.equal(await run(()=>!!document.querySelector('[data-save-preset],[data-open-presets]')),false);
    await run(()=>{const book=TAStore.byId(TAUI.state.lib.worldBooks,TAUI.state.sel.book);
      TAAuthoringPresetsPanel.saveEntry(book,TAStore.byId(book.entries,TAUI.state.sel.entry));});
    await visible('[data-preset-source-names]');
    assert.equal(await run(()=>document.querySelector('[data-preset-source-names]').value),'林微');
    await input('[data-preset-source-names]','林微\n小微');await click('[data-preset-save]');await enabled('[data-preset-undo]');
    const world=await run(()=>TAUI.state.lib.authoringPresets[0]);
    assert.equal(world.entryMeta.depth,0);assert.equal(world.entryMeta.order,0);
    await applyById(world.id);await choose('[data-preset-card]',1);await input('[data-preset-to="1"]','小岚');
    await click('[data-preset-lock]');await click('[data-preset-preview]');await enabled('[data-preset-commit]');
    await click('[data-preset-commit]');await enabled('[data-preset-undo]');
    assert.deepEqual(await run(()=>TAUI.state.lib.worldBooks[0].entries.map(r=>[r.comment,r.keys,r.secondaryKeys,r.locked])),
      [['林微的路标',['林微','路标'],['小微'],true],['苏岚的路标',['苏岚','路标'],['小岚'],true]]);
    await click('[data-preset-undo]');await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===1,'new entry undone');
    await closeLibrary();
    console.log('Preset capture, package round trip, local and model adaptation, locked writes, history and undo passed.');
    await run(()=>NIJANStudio.openPair('character',0));await visible('[data-pair-panel]');
    assert.equal(await run(()=>!!document.querySelector('[data-pair-panel] [data-open-presets]')),false);
    await openStudio();
    assert.equal(await run(()=>!!document.querySelector('[data-open-presets],[data-creation-presets]')),false);
    await input('#ai-brief','一支测绘队走过雪岭，留下路标。');
    await click('[data-blueprint-new]');await visible(fld('title'));
    await click('[data-bp-view=advanced]');
    await input(fld('title'),'雪岭手记（示例）');await choose(fld('cardId'),0);
    await click('[data-bp-ref="0"]');await choose('[data-bp-ref-mode="0"]','verbatim');
    await fits('materials');
    await click(bp('outline'));await visible(row(6)+fld('category'));
    assert.deepEqual(await run(()=>[wire.length,wire[1].data.current.count,wire[1].data.card.id]),[2,5,0]);
    await input(row(1)+fld('comment'),'雪岭总纲');await input(row(1)+fld('summary'),'确定冰桥的位置。');
    await choose(row(1)+fld('length'),'deep');await choose(row(1)+fld('position'),'at_depth');
    await input(row(1)+fld('depth'),'0');await input(row(1)+fld('order'),'0');
    await choose(row(4)+fld('source'),'preset');await click(row(4)+'[data-bp=preset]');
    await visible('[data-preset-search]');await applyById('qv:template:viewpoint');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'selected template');
    await click(row(5)+fld('selected'));await click(bp('add'));await visible(row(7)+fld('comment'));
    await click(row(7)+'[data-bp=remove]');await click(row(6)+'[data-bp=up]');
    assert.equal(await run(()=>document.querySelectorAll('.bp-row')[4].querySelector('[data-bp-field=source]').value),'verbatim');
    await fits('editable directory');
    await click(bp('start'));await enabled(bp('check'));
    const initial=await state();
    assert.deepEqual(initial.map(r=>r[3]),['done','error','done','done','done']);
    assert.equal(initial[4][1],pin);assert.ok(initial[4][2]);
    assert.match(initial[3][1],/____/);
    assert.ok(await run(()=>document.querySelector('.bp-queue-item[data-state=error] [role=alert]')?.textContent.length>0));
    const log=await run(()=>wire.slice(2));
    assert.deepEqual(log.map(row=>row.data.current.comment),['雪岭总纲','路标颜色','夜宿']);
    assert.equal(log[2].data.priorEntries[0].content,initial[0][1]);
    assert.equal(Object.hasOwn(log[2].data.reference,'priorEntries'),false);
    assert.doesNotMatch(JSON.stringify(log),/最后一行只留在本机/);
    await click(item(1)+'[data-bp=lock]');
    assert.ok(await run(()=>document.querySelector('.bp-queue-item [data-bp-field=content]').readOnly &&
      document.querySelector('.bp-queue-item [data-bp=rewrite]').disabled));
    await input(item(3)+fld('content'),'手改的夜宿正文。');
    await input(item(2)+fld('instruction'),'突出石灰色');
    await choose(item(2)+fld('modelMode'),'single');
    await choose(item(2)+'[data-profile-id]',second);
    await click(item(2)+'[data-bp=rewrite]');await enabled(bp('check'));
    const complete=await state();
    assert.deepEqual(complete[1],['路标颜色','路标颜色 · 突出石灰色',false,'done']);
    assert.equal(complete[2][1],'手改的夜宿正文。');assert.ok(complete[0][2]);
    assert.deepEqual(await run(()=>[wire.length,wire.at(-1).model,peak,NIJANModel.profiles().find(r=>r.active).id]),[6,'polish',1,writer]);
    await fits('serial queue');
    // Stop while a second manual rewrite is waiting behind the active one.
    // Both editors must unfreeze without losing either previously approved text.
    await run(()=>{
      window.inFlight=false;window.cancelledRequests=0;
      window.fetch=async(_url,{signal})=>new Promise((_resolve,reject)=>{
        window.inFlight=true;
        signal.addEventListener('abort',()=>{
          window.inFlight=false;window.cancelledRequests++;reject(signal.reason);
        },{once:true});
      });
    });
    await click(item(2)+'[data-bp=rewrite]');await wait(()=>window.inFlight,'held request');
    await click(item(3)+'[data-bp=rewrite]');
    await wait(()=>document.querySelector('.bp-queue-item:nth-of-type(3) [data-bp=rewrite]').disabled,'queued rewrite');
    await click(bp('stop'));await enabled(bp('check'));
    await enabled(item(2)+'[data-bp=rewrite]');await enabled(item(3)+'[data-bp=rewrite]');
    assert.ok(await run(()=>!window.inFlight && window.cancelledRequests===1));
    assert.deepEqual(await state(),complete);
    const reload=once(win.webContents,'did-finish-load');
    win.webContents.reload();await reload;await waitForWorkbench(run,'studio');
    await run(()=>{window.fetch=async()=>{throw Error('No model requests expected after recovery');};});
    await openStudio();await click('[data-blueprint-new]');await enabled(bp('restore'));await click(bp('restore'));
    await enabled(bp('check'));assert.deepEqual(await state(),complete);
    await click(bp('check'));await visible(fld('bind'));
    assert.ok(await run(()=>document.querySelector('.bp-body').innerText.includes('主关键词撞车') &&
      document.querySelector('.bp-body').innerText.includes('Token') && document.querySelector('[data-bp=commit]').disabled));
    await choose(fld('bind'),'replace');await enabled(bp('commit'));await fits('local checks');
    await click(bp('commit'));await enabled(bp('undo'));await saved();
    const after=await run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary(),book=TAStore.byId(library.worldBooks,library.characters[0].embeddedBookId);
      return {count:library.worldBooks.length,name:book.name,items:book.entries.map(r=>[r.comment,r.content,r.locked]),
        injection:[book.entries[0].position,book.entries[0].depth,book.entries[0].order],
        prior:library.worldBooks[0].entries[0].locked,checkpoint:TAWorldBlueprint.load()};
    });
    assert.equal(after.count,2);assert.equal(after.name,'雪岭手记（示例）');
    assert.deepEqual(after.items,complete.map(r=>r.slice(0,3)));assert.deepEqual(after.injection,['at_depth',0,0]);
    assert.ok(after.prior);assert.equal(after.checkpoint,null);
    await click(bp('undo'));await visible(fld('bind'));
    assert.deepEqual(await run(()=>[TAUI.state.lib.worldBooks.length,TAUI.state.lib.characters[0].embeddedBookId]),[1,'0']);
    await choose(fld('bind'),'replace');await click(bp('commit'));await enabled(bp('finish'));await click(bp('finish'));
    await wait(()=>!document.querySelector('.world-blueprint'),'new book finished');
    console.log('Outline, local rows, isolated failure, single-profile retry, locks, restart, checks, binding and undo passed.');

    await run(()=>{
      const book=TAStore.byId(TAUI.state.lib.worldBooks,TAUI.state.lib.characters[0].embeddedBookId);
      Object.assign(TAUI.state.sel,{book:book.id,entry:book.entries[0].id});TAUI.go('lore');
    });
    await has('#lore-editor [data-field=category] option[data-no-translate]:checked');
    assert.equal(await run(()=>document.querySelector('#lore-editor [data-field=category]').value),'世界总纲');
    await run(()=>{Object.assign(TAUI.state.sel,{book:'0',entry:'0'});TAUI.renderStage();});
    await enabled('[data-blueprint-expand]');await click('[data-blueprint-expand]');
    await visible(fld('title'));assert.ok(await run(()=>document.querySelector('[data-bp-field=title]').readOnly));
    await click('[data-bp-view=advanced]');
    await choose(fld('sourceBookId'),'0');await click(bp('extract'));await visible(fld('carry'));
    await click(fld('carry'));await click(bp('manual'));await click(bp('start'));await enabled(bp('check'));
    await click(bp('check'));await enabled(bp('commit'));await click(bp('commit'));await enabled(bp('undo'));
    const appended=await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries);
    assert.equal(appended.length,2);assert.equal(appended[0].content,appended[1].content);
    assert.ok(appended.every(e=>e.locked && e.depth===0 && e.order===0));
    await click(bp('undo'));await enabled(bp('commit'));
    assert.deepEqual(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries),[appended[0]]);
    assert.deepEqual(renderer,[]);assert.deepEqual(external,[]);
    console.log('Expansion into book zero, preserved locks, undo and 320/390/1440px layouts passed.');
    await click(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'expansion closed');
    await run(()=>{TAI18n.save({lang:'ru'});TAI18n.apply();TAUI.renderStage();});
    await enabled('[data-blueprint-expand]');await click('[data-blueprint-expand]');await enabled(bp('restore'));
    await click(bp('restore'));await visible(bp('commit'));
    await fits('localized actions');
    assert.ok(await run(()=>document.querySelector('[data-bp=commit]').textContent===TAUI.t('合并追加到当前世界书')
      && document.querySelector('.bp-body h3[data-no-translate]').textContent==='雾港手册（示例）'));
    assert.deepEqual(renderer,[]);assert.deepEqual(external,[]);
    console.log('Russian captions and original book names passed.');
    await click('[data-bp-step="1"]');await click(bp('clear'));await click('.bp-confirm [data-bp=confirm]');
    await wait(()=>!TAWorldBlueprint.load(),'cleared old plan');await click(bp('close'));
    await wait(()=>!document.querySelector('.world-blueprint'),'closed before large book');
    await run(async()=>{
      const lib=TAUI.state.lib;
      const entries=Array.from({length:32},(_,id)=>({...TAWorldEditor.createEntry(),id,comment:'原文 '+id,category:'样例分组'}));
      await TAUI.commitLibrary({...lib,worldBooks:[...lib.worldBooks,{id:'large',name:'样例目录',entries}]});
      TAUI.renderStage();
    });
    await click('[data-blueprint-expand]');await choose(fld('sourceBookId'),'large');await click(bp('extract'));
    await click(bp('manual'));await enabled(fld('jump'));
    const last=await run(()=>document.querySelector('.bp-row:last-child').dataset.bpRow);
    await click(fld('all'));assert.equal((await state()).length,0);
    await click(fld('all'));assert.equal((await state()).length,32);
    await choose(fld('jump'),last);
    assert.equal(await run(()=>document.activeElement.dataset.bpRow),last);
    await fits('long outline');await click(bp('review'));await choose(fld('jump'),last);
    assert.equal(await run(()=>document.activeElement.dataset.bpRow),last);
    assert.deepEqual(renderer,[]);assert.deepEqual(external,[]);
    console.log('32-row directory and queue navigation, 0 renderer errors and 0 external requests.');
  }catch(error){
    console.error(await run(()=>({route:TAUI.state.route,notice:document.querySelector('dialog[open] [role=alert]:not([hidden])')?.innerText,
      preset:document.querySelector('[data-preset-status]')?.textContent,step:document.querySelector('[aria-current=step]')?.innerText,
      errors:[...document.querySelectorAll('.bp-queue-item[data-state=error]')].map(el=>el.innerText.slice(0,140)),
      calls:window.wire?.length,save:TAUI.state.save})));
    throw error;
  }finally{if(api.isAttached())api.detach();}
});
