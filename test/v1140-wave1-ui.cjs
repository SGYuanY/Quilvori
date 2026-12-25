'use strict';
// Exercise real views, IndexedDB, backup workers and independent renderers.
// No personal profile, real model or external service participates.
const assert=require('node:assert/strict');
const path=require('node:path');
const {once}=require('node:events');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {waitForWorkbench}=require('./desktop-readiness.cjs');

suite('v1140-wave1',async({win,run,wait,open,click,input,file,download})=>{
  const external=[];
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(https?|wss?|ftp):/i.test(url);
    if(remote)external.push(new URL(url).hostname);
    done({cancel:remote});
  });
  const go=page=>run(page=>TAUI.go(page),page);
  const ready=q=>wait(q=>{
    const el=document.querySelector(q);
    return !!el && !el.matches(':disabled') && !el.closest('[inert]');
  },'enabled '+q,q);
  const press=async q=>{await ready(q);await click(q);};
  const expand=async q=>{
    await ready(q);
    if(!await run(q=>document.querySelector(q).open,q))await click(q+' > summary');
    await wait(q=>document.querySelector(q)?.open,'expanded '+q,q);
  };
  const choose=(q,v)=>run((q,v)=>{
    const el=document.querySelector(q);
    if(!el || el.disabled)throw Error('Unavailable '+q);
    el.value=v;
    if(el.value!==v)throw Error('No '+v+' in '+q);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,String(v));
  const reload=async()=>{
    const done=once(win.webContents,'did-finish-load');
    win.webContents.reload();await done;await waitForWorkbench(run,'index');
  };
  async function withPeer(action){
    const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,
      nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
    const other=(fn,...args)=>peer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    try{
      await peer.loadFile(path.join(__dirname,'..','index.html'));
      await waitForWorkbench(other,'index');
      await action(other);
    }finally{peer.destroy();}
  }
  const active=()=>run(()=>document.querySelector('.creation-sessions')?.dataset.sessionId);
  const saved=()=>run(async()=>{
    if(await NIJANStudio.flushPersist()===false)throw Error('Failed to save the active session');
    return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
  });
  const resume=async id=>{
    await press('[data-session-open="'+id+'"]');
    await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId===id,'reopen '+id,id);
  };
  const start=async kind=>{
    const id=await active();
    await press('[data-session-new="'+kind+'"]');
    await wait(old=>document.querySelector('.creation-sessions')?.dataset.sessionId!==old,'start '+kind,id);
    const row=await saved();assert.equal(row.kind,kind);return row.id;
  };
  const targets=()=>run(()=>['[data-pair-card]','#ai-card-pick','[data-pair-book]','#ai-book-pick']
    .map(q=>document.querySelector(q)?.value));
  const closeBlueprint=async()=>{
    await press('[data-bp=close]');await wait(()=>!document.querySelector('dialog.world-blueprint'),'close blueprint');
  };
  const cardPage=()=>run(()=>{TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.go('characters');TAUI.renderStage();});
  const seed=()=>run(async()=>{
    await NIJANStudio.flushPersist();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',description:'雾港有灯。',embeddedBookId:'1'},
      {...TACharacterEditor.create(),id:'1',name:'林微',description:'石桥无灯。',embeddedBookId:0}];
    const entry=(id,comment,content)=>({...TAWorldEditor.createEntry(),id,comment,content,keys:[comment]});
    lib.worldBooks=[{id:'0',name:'石桥',entries:[entry(0,'渡口','渡口在西。')]},
      {id:1,name:'雾港',entries:[entry(0,'灯塔','旧灯塔。'),entry('1','潮汐','每日涨潮。')]}];
    lib.writingReferences=['从不回头。','向北走。'].map((text,id)=>({id,edition:'v1',
      ...TAWritingReferences.fromText(id?'潮汐.txt':'灯塔.txt',text,'world')}));
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    Object.assign(TAUI.state.sel,{character:'0',book:'0',entry:0});
    TAUI.go('studio');TAUI.renderStage();
  });
  const install=()=>run(async()=>{
    await NIJANModel.ready;
    window.calls=[];window.answers=[];window.unexpected=[];
    window.fetch=async(url,options)=>{
      const next=answers.shift();
      if(url!=='https://wave.invalid/v1/chat/completions' || !next){
        unexpected.push(String(url));throw Error('Unexpected model request');
      }
      const {model,messages}=JSON.parse(options.body);
      calls.push({model,data:JSON.parse(messages.at(-1).content)});
      if(next.hold)await new Promise(resolve=>{window.releaseModel=()=>{delete window.releaseModel;resolve();};});
      return Response.json({choices:[{message:{content:JSON.stringify(next.reply)},finish_reason:'stop'}]});
    };
  });
  const send=async(q,...replies)=>{
    const end=await run(replies=>{answers.push(...replies.map(reply=>({reply})));return calls.length+replies.length;},replies);
    await press(q);
    await wait(n=>calls.length===n && !NIJANStudio.running() && !answers.length,'model response '+q,end);
    assert.deepEqual(await run(()=>unexpected),[]);
    return run(()=>calls.at(-1));
  };
  const review=(value='薄雾里有灯。',both=false)=>({summary:'核对灯火。',suggestions:[{title:'灯火',advice:'补记灯火。',
    sources:[{target:'character',id:'0',field:'description',quote:'雾港'}],
    changes:[{target:'character',id:0,field:'description',value},
      ...(both?[{target:'entry',id:'0',field:'content',value:'新灯塔。'}]:[])]}]});
  const revise='[data-pair-action=revise]',card='[data-create-module=character] ';
  const hold=async reply=>{
    await run(reply=>answers.push({reply,hold:true}),reply);await press(revise);
    await wait(()=>!!window.releaseModel && NIJANStudio.running(),'in-flight refinement');
  };
  const release=async()=>{
    await run(()=>window.releaseModel());await wait(()=>!NIJANStudio.running(),'release the controller');
  };
  const doc=async id=>{
    await expand('[data-writing-references]');await expand('[data-writing-document="'+id+'"]');
    await ready('[data-writing-document="'+id+'"] [data-writing-part]');
  };
  const exportAll=async()=>{
    await go('backup');
    if(!await run(()=>document.querySelector('[data-backup-sessions]').checked))await click('[data-backup-sessions]');
    return JSON.parse((await download('#save-backup')).bytes.toString('utf8'));
  };
  async function restore(packet,mode='replace',copy=false){
    await go('backup');await file(packet);await press('#load-backup');await ready('[data-restore-sessions]');
    assert.equal(await run(()=>document.querySelector('[data-restore-sessions]').checked),false);
    await click('[data-restore-sessions]');
    if(copy)await choose('[data-merge-choice]','copy');
    await press('#modal-root [data-act='+mode+']');
    await wait(mode=>!document.querySelector('#app').inert && !document.querySelector('#modal-root.show') &&
      document.querySelector('[data-verification-sessions]')?.dataset.verificationSessions===mode &&
      document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'verified '+mode,mode);
  }
  await open('index');
  try{
    if(process.env.QUILVORI_TEST_PHASE==='v1140-wave1-restart'){
      await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
      assert.equal(await run(()=>sessionStorage.getItem('realmweave-studio.v2')),null);
      await go('studio');await ready('[data-blueprint-new]');
      const fork=await saved();
      assert.equal(fork.blueprint.title,'雾港新航线');assert.notEqual(fork.id,'shared');
      assert.equal(await run(async()=>(await TACreationSessions.get('shared')).title),'另一窗口的定稿');
      await press('[data-blueprint-new]');await press('[data-bp=restore]');await ready('[data-bp-field=title]');
      assert.equal(await run(()=>document.querySelector('[data-bp-field=title]').value),'雾港新航线');
      await closeBlueprint();
      assert.deepEqual(external,[]);
      console.log('Q21 cold restart restored the forked blueprint without changing the other writer.');
      return;
    }
    const {alpha,beta}=await run(async()=>{
      TAI18n.save({lang:'zh',motion:'off'});TAI18n.apply();await NIJANModel.ready;
      const base={protocol:'chat',model:'alpha',key:'offline',baseUrl:'https://wave.invalid/v1'};
      NIJANModel.save(base);const alpha=NIJANModel.profiles().find(p=>p.active).id;
      NIJANModel.newProfile('示例乙');NIJANModel.save({...base,model:'beta'});
      const beta=NIJANModel.profiles().find(p=>p.active).id;
      NIJANModel.selectProfile(alpha);await NIJANModel.flushCredentials();return {alpha,beta};
    });
    const catalog=await run(()=>{
      const {phrases,templates}=TAI18n.catalog();
      return ['verifyRestore.creationSessions','verifyRestore.sessions.keep','verifyRestore.sessions.merge',
        'verifyRestore.sessions.replace','rehearse.emptySessions','rehearse.replaceSessions',
        '保留本机的创作会话和记忆。','另存为新会话','重新读取最新会话','放弃此窗口未保存的修改并重新读取？',
        '资料库已更换，请重新选择参考资料后再生成。','群像参考角色','原文已更改，请重新选择要修改的文字。',
        '只读锁已开启，本次未作改动。请先解锁。'].map(key=>[key,templates[key]??phrases[key]]);
    });
    const tokens=text=>text.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)?.sort()??[];
    for(const [name,row] of catalog){
      assert.deepEqual(Object.keys(row??{}).sort(),['en','ja','ko','ru','th','zh'],name);
      for(const value of Object.values(row)){assert.ok(value.trim(),name);assert.deepEqual(tokens(value),tokens(row.zh),name);}
    }
    console.log('Six locales and matching placeholders verified for all '+catalog.length+' Wave 1 messages.');
    await install();await seed();

    // Q22/Q11. First entry must honor the card link, then an explicit override.
    assert.deepEqual(await targets(),['0','0','1','1']);
    await choose('[data-pair-book]',0);await expand('[data-precise-editor]');await click('[data-kind=character]');
    assert.deepEqual(await targets(),['0','0','0','0']);
    await choose('[data-pair-book]',1);await expand('[data-precise-editor]');
    await run(()=>document.querySelector('#ai-original').setSelectionRange(1,2));await click('#ai-use-selection');
    await choose('[data-ref-book-mode]','selected');await click('[data-ref-clear]');await click('[data-ref-entry="0"]');
    await input('#ai-instruction','只把港改成岸。');
    const edit=await send('#ai-revise',{changes:[{target:'character',id:0,fields:{description:'雾岸有灯。'}}]});
    assert.equal(edit.data.selection.text,'港');
    const precise=(await saved()).id;
    await start('character');await resume(precise);
    const restoredEdit=()=>run(()=>{
      const c=NIJANStudio.editContext('只改选段。');
      return [c.selection,c.reference.book.entries.map(e=>String(e.id)),document.querySelectorAll('[data-plan] [data-operation]').length];
    });
    assert.deepEqual(await restoredEdit(),[{id:0,field:'description',start:1,end:2,text:'港'},['0'],1]);
    await reload();await install();assert.deepEqual(await restoredEdit(),[{id:0,field:'description',start:1,end:2,text:'港'},['0'],1]);
    await start('character');
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.characters[0].description+='新添的一行。';
      await TAUI.commitLibrary(lib);
    });
    await resume(precise);
    assert.match(await run(()=>document.querySelector('#ai-status').textContent),/重新选择/);
    assert.deepEqual(await run(()=>[NIJANStudio.editContext('核对。').selection,document.querySelectorAll('[data-plan] [data-operation]').length]),[null,0]);
    await press('#ai-revise');assert.deepEqual(await run(()=>[calls.length,unexpected.length]),[0,0]);
    console.log('Q11/Q22 linked and manual book choices, character span, exact references and pending edit survived a session switch and reload.');

    // Q13/Q15. Keep the actual model local to each rewrite and the undo atomic.
    await seed();const main='[data-studio-request] [data-profile-id]',local='[data-pair-rewrite-model="0"] [data-profile-id]';
    await choose(main,alpha);await input('[data-pair-note]','核对灯塔和人物。');
    const pair=review('薄雾里有灯。',true);
    await send(revise,pair);
    for(const [profile,model] of [[undefined,'alpha'],[beta,'beta'],['','alpha']]){
      await press('[data-pair-rewrite="0"]');
      if(profile===undefined)await choose(main,beta);else await choose(local,profile);
      assert.equal(await run(q=>document.querySelector(q).value,local),profile??alpha);
      await input('[data-pair-rewrite-note="0"]','重读灯火这一条。');
      const rewrite=await send('[data-pair-rewrite-send="0"]',pair);
      assert.equal(rewrite.model,model);assert.equal(rewrite.data.rewrite.index,0);
      assert.equal(await run(()=>NIJANModel.profiles().find(p=>p.active).id),alpha);
    }
    await press('[data-plan] [data-apply]:not([hidden])');
    const contents=()=>run(()=>[TAUI.state.lib.characters[0].description,TAUI.state.lib.worldBooks[1].entries[0].content]);
    await wait(()=>TAUI.state.lib.characters[0].description==='薄雾里有灯。','adopt pair');
    assert.deepEqual(await contents(),['薄雾里有灯。','新灯塔。']);
    for(const selector of ['[data-pair-field-lock=description]','[data-pair-entry-lock="0"]']){
      await expand('[data-pair-protection]');await press(selector);await ready(selector+'[aria-pressed=true]');
      await run(()=>document.querySelectorAll('#toasts .toast').forEach(el=>el.dismissToast?.(true)));
      await press('#ai-undo');
      await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>/锁|保护/.test(el.textContent)),'identify locked undo');
      assert.deepEqual(await contents(),['薄雾里有灯。','新灯塔。']);
      await press(selector);await ready(selector+'[aria-pressed=false]');
    }
    await press('#ai-undo');await wait(()=>TAUI.state.lib.characters[0].description==='雾港有灯。','retry the same undo');
    assert.deepEqual(await contents(),['雾港有灯。','旧灯塔。']);
    console.log('Q13/Q15 three local model choices and atomic locked undo with the same receipt passed.');

    // Q09. The old notification must navigate to A without changing B.
    await seed();await input('[data-pair-note]','细看林微身边的灯。');
    const first=(await saved()).id;
    await hold(review());
    await run(()=>{TAUI.openAddress(TAWorkPage.href('character',1));});await press('[data-work-pair-review]');
    await wait(()=>document.querySelector('[data-pair-card]')?.value==='1','retarget to a different card');
    await release();
    const resultButton='[data-toast-id=pair-review-result] .toast-action';
    await ready(resultButton);
    await input('[data-pair-note]','只修改石桥。');
    assert.equal(await run(()=>!!document.querySelector('.session-memory,[data-digest]')),false);
    const second=await saved();
    assert.notEqual(first,second.id);assert.equal(String(second.boundWorks.characterId),'1');
    await press(resultButton);
    await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId===id,'original result session',first);
    assert.deepEqual(await targets(),['0','0','1','1']);await ready('[data-apply-one]');
    // Seed a pre-2A digest while this second session is inactive.
    second.memoryDigest.toneAndGenre='只保留石桥的记忆。';
    await run(row=>TACreationSessions.save(row),second);
    await resume(second.id);const back=await saved();
    assert.deepEqual([back.boundWorks,back.memoryDigest,back.brief,back.drafts.plans],
      [second.boundWorks,second.memoryDigest,second.brief,second.drafts.plans]);
    console.log('Q09 late result opened its original target and left the other card, memory and plans intact.');

    // Q12. Delay only the read, controlling both orders without timing guesses.
    for(const readFirst of [true,false]){
      await go('home');
      await run(id=>{
        const reopen=TACreationSessions.reopen;
        TACreationSessions.reopen=async(...args)=>{
          TACreationSessions.reopen=reopen;
          const row=await reopen(...args);
          await new Promise(resolve=>{window.releaseRead=()=>{delete window.releaseRead;resolve();};});
          return row;
        };
        window.switching=TACreationSessionsPanel.open(id);
      },first);
      await wait(()=>!!window.releaseRead,'delayed session read');
      await run(()=>NIJANStudio.openPair('character','1'));
      await input('[data-pair-note]','核对桥面。');await hold({summary:'桥面完好。',suggestions:[]});
      const finishRead=async()=>assert.equal(await run(()=>{releaseRead();return switching;}),false);
      if(readFirst){await finishRead();await release();}else{await release();await finishRead();}
      assert.deepEqual(await targets(),['1','1','0','0']);
      assert.equal(await run(()=>NIJANStudio.running() || document.querySelector('[data-pair-action=revise]').disabled),false);
      assert.equal((await send(revise,{summary:'再次核对。',suggestions:[]})).data.card.id,'1');
    }
    console.log('Q12 both request/read orders released the controller and allowed an immediate follow-up.');

    // Q08/Q10. Continue the adopted project, then visit another target twice.
    await seed();
    const origin=await run(async()=>{
      const writingSelections=[TAWorldBlueprint.selectDocument(TAUI.state.lib.writingReferences[0],'verbatim')];
      const row=await TACreationSessions.save(TACreationSessions.create({kind:'character',title:'雾港手稿',status:'adopted',
        boundWorks:{characterId:'0'},writingSelections,memoryDigest:{toneAndGenre:'港口手记'}}));
      await TACreationSessionsPanel.open(row.id);return row.id;
    });
    await input('[data-pair-note]','把灯放在窗边。');await send(revise,review('雾港窗边有灯。'));
    const original=await saved(),pending=row=>row.messages.findLast(m=>m.kind==='pending');
    assert.equal(pending(original).plans.length,1);
    for(const selectAnother of [false,true]){
      await choose('[data-pair-card]',1);
      if(selectAnother){await doc(1);await click('[data-writing-document="1"] [data-writing-part]');}
      await press('[data-mode=create]');const row=await saved();
      assert.equal(row.id,origin);
      assert.deepEqual([row.writingSelections,pending(row),row.memoryDigest],
        [original.writingSelections,pending(original),original.memoryDigest]);
      await start('character');await resume(origin);await ready('[data-mode=create][aria-selected=true]');
      assert.equal((await saved()).lastView,'create');
      await press('[data-continue-project]');await ready('[data-apply-one]');
      assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),pending(original).text);
    }
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await press('[data-mode=create]');await press('[data-blueprint-new]');await ready('[data-bp-field=title]');
    await input('[data-bp-field=title]','雾港海图');await closeBlueprint();
    const checkpoint=await saved();
    assert.equal(checkpoint.blueprint.title,'雾港海图');assert.equal(checkpoint.status,'adopted');
    assert.deepEqual(checkpoint.boundWorks,original.boundWorks);
    assert.equal(await run(()=>TACreationSessions.linkFor('character',0)),origin);
    await start('character');
    await run(async id=>{
      const row=await TACreationSessions.get(id);
      row.blueprint=TAWorldBlueprint.project({title:'雾港海图',step:4,rows:[
        {comment:'东码头',keys:['码头'],content:'清晨出海。',state:'done'}]});
      await TACreationSessions.save(row);
    },origin);
    await resume(origin);await ready('[data-mode=create][aria-selected=true]');await press('[data-blueprint-new]');
    await press('[data-bp=restore]');await press('[data-bp=commit]');await ready('[data-bp=undo]');
    const withBook=await saved();
    assert.equal(String(withBook.boundWorks.characterId),'0');assert.ok(withBook.boundWorks.bookId!=null);
    await press('[data-bp=undo]');await ready('[data-bp=commit]');await closeBlueprint();
    const undone=await saved();
    assert.equal(undone.status,'adopted');assert.deepEqual(undone.boundWorks,original.boundWorks);
    assert.equal(await run(()=>TAUI.state.lib.worldBooks.length),2);
    console.log('Q08/Q10 retargeting, new blueprint checkpoints, adoption and undo retained the original project.');

    // Q05. Use the same exported draft twice to test both first actions.
    await seed();const writing=await start('character');
    await input('#ai-brief','写一位在雾港看灯的旅人。');await doc(0);
    await click('[data-writing-part]');await choose('[data-writing-priority]','verbatim');
    const character={name:'林微月',description:'看灯。',first_mes:'灯亮了。'};
    await send('#ai-create',{character:{...character,description:'看灯。[[QV_PIN:1]]'}});
    const plan=()=>run(()=>TAStudioDrafts.pending().find(d=>d.plan.task==='create:character')?.plan);
    const oldRevision=(await plan()).draftRevision,archive=await exportAll();
    for(const clear of [true,false]){
      await restore(archive);await go('studio');await resume(writing);
      const live=await plan(),prior=await saved();
      assert.notEqual(live.draftRevision,oldRevision);assert.equal(prior.drafts.writingDraftRevision,live.draftRevision);
      if(clear){
        await doc(0);
        await run(()=>[...document.querySelectorAll('[data-writing-document="0"] button')]
          .find(el=>el.textContent===TAUI.t('writing.clearFile')).click());
        assert.equal((await saved()).writingSelections.length,0);
      }
      await input('#ai-creation-message','写出等船的场景。');
      const reply=await send('#ai-create-adjust',{character:{...character,description:clear?'在码头等船。':'在码头等船。[[QV_PIN:1]]'}});
      assert.equal(reply.data.writingReferences?.length??0,clear?0:1);
      assert.equal((await plan()).operations[0].value.description,clear?'在码头等船。':'在码头等船。从不回头。');
    }
    console.log('Q05 restored revision matched the draft, the first clear removed the pin and the control retained it verbatim.');

    // Q20. Adopt in both orders, observing the intermediate and final rows.
    for(const order of [['character','regex'],['regex','character']]){
      await seed();const key=await start('character');
      await input('#ai-brief','角色和替换规则。');await click('[data-module=regex]');
      await send('#ai-create',{character},{regex:{scriptName:'港口',findRegex:'/灯/g',replaceString:'灯塔'}});
      for(const [index,kind] of order.entries()){
        await press('[data-create-module='+kind+'] [data-apply]');
        await wait(k=>k==='character'?TAUI.state.lib.characters.length===3:TAUI.state.lib.regexScripts.length===1,
          'adopt '+kind,kind);
        assert.equal((await saved()).status,index?'adopted':'draft_ready');
      }
      await start('character');await resume(key);const row=await saved();
      const [characterId,regexId]=await run(()=>[TAUI.state.lib.characters.find(c=>c.name==='林微月').id,TAUI.state.lib.regexScripts[0].id]);
      assert.deepEqual([row.status,row.boundWorks.characterId,row.boundWorks.regexIds],['adopted',characterId,[regexId]]);
    }
    console.log('Q20 both individual adoption orders converged after reopening.');

    // Q02/Q19. Exercise the real backup worker and merge choice; the local
    // original must survive unchanged even when the final two plans are bound.
    await seed();const kit=await start('character');
    await input('#ai-brief','为雾港旅人配一套世界书和快捷回复。');
    await click('[data-module=world]');await click('[data-module=quick]');
    const world={name:'雾港夜航',entries:[{comment:'灯号',content:'白灯靠岸。',keys:['白灯']}]};
    await send('#ai-create',{character,world},{quick:{name:'夜航',replies:[{label:'靠岸',message:'白灯亮了。'}]}});
    await press(card+'[data-apply]');await wait(()=>TAUI.state.lib.characters.length===3,'card only');
    const partial=await saved(),originalId=partial.boundWorks.characterId;
    assert.equal(partial.status,'draft_ready');assert.ok(originalId!=null);
    const bundle=await exportAll();
    for(const conflict of [false,true]){
      const localCard=await run(async(id,conflict)=>{
        const lib=TAStore.emptyLibrary();
        if(conflict)lib.characters.push({...TACharacterEditor.create(),id,name:'苏岚',description:'本机保留的原稿。'});
        await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('studio');
        return structuredClone(TAUI.state.lib.characters[0]??null);
      },originalId,conflict);
      await start('character');await press('[data-module=world]');await press('[data-module=character]');
      await input('#ai-brief','另一本航海日志。');assert.equal((await saved()).kind,'world');
      await restore(bundle,'merge',conflict);
      assert.equal(await run(async()=>String((await TALibraryDB.replacementGuard()).token).startsWith('restore_')),true);
      await go('studio');await resume(kit);const merged=await saved();
      const destination=merged.boundWorks.characterId;
      assert.equal(destination!==originalId,conflict);
      await press('[data-adopt-bundle]');await ready('[data-continue-project]');
      const final=await saved();
      const check=await run((id,old)=>{
        const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,id);
        const book=lib.worldBooks.find(b=>b.name==='雾港夜航');
        const source=lib.quickReplySets.find(set=>set.name==='夜航').workSource;
        return [card.embeddedBookId,book.id,source.characterId,source.bookId,TAStore.byId(lib.characters,old)];
      },destination,originalId);
      const book=check[1];
      assert.deepEqual(check.slice(0,4),[book,book,destination,book]);
      assert.deepEqual([final.status,final.boundWorks.characterId,final.boundWorks.bookId],['adopted',destination,book]);
      if(conflict)assert.deepEqual(check[4],localCard);
    }
    // Keep the version guard active for a real subsequent write.
    await go('backup');await file(bundle);await press('#load-backup');await ready('[data-restore-sessions]');
    await run(()=>{
      const read=TALibraryDB.workingState;
      TALibraryDB.workingState=async(...args)=>{
        TALibraryDB.workingState=read;
        await new Promise(resolve=>{window.resumeCheck=resolve;});
        return read(...args);
      };
    });
    await press('#modal-root [data-act=merge]');
    await wait(()=>!!window.resumeCheck,'pause only the automatic readback');
    await withPeer(other=>other(()=>TACreationSessions.save(TACreationSessions.create({title:'另一窗口写入的航海日志'}))));
    await run(()=>resumeCheck());
    await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.interrupted'),
      'concurrent session write invalidates verification');
    console.log('Q02/Q19 unmodified restore token, ordinary merge and conflict copy kept the book, reply and session on the right card.');

    // Q14/Q07. Both cards have the same name, so check IDs and actual writes.
    await seed();
    await run(async()=>{
      for(const [id,tone] of [[0,'雾港旧记忆'],['1','石桥旧记忆']])
        await TACreationSessions.save(TACreationSessions.create({status:'adopted',boundWorks:{characterId:id},
          memoryDigest:{toneAndGenre:tone}}));
    });
    await cardPage();await ready('#char-form [data-field=description]');
    assert.equal(await run(()=>!!document.querySelector('#card-ai,[data-logic-card],[data-act=editor-copilot]')),false);
    await run(()=>TAWorkEditorTools.mountAiBar(document.querySelector('#stage'),'card'));
    await choose('[data-logic-card]',1);await choose('[data-logic-book]',1);await press('[data-ai=persona]');
    assert.deepEqual(await run(()=>[String(TAUI.state.sel.character),String(TAUI.state.sel.book),
      document.querySelector('#char-form [data-field=description]').value]),['0','0','雾港有灯。']);
    // Keep the legacy drawer tests independent of the retired editor controls.
    await run(()=>{
      const panel=TAEditorCopilotPanel, sync=panel.sync;
      window.originalSync=sync;
      panel.sync=()=>{
        const host=document.querySelector('#stage .toolbar');
        if(host && document.querySelector('#char-form') &&
          !document.querySelector('#stage [data-act=editor-copilot]'))panel.mount(host,true);
        sync();
      };
      panel.sync();
    });
    const openCopilot='.toolbar [data-act=editor-copilot]',assistant='[data-copilot-action=revise]';
    await press(openCopilot);await press('[data-copilot-memory]');await ready('[data-copilot-digest]');
    await input('[data-copilot-instruction]','补写灯光。');
    const change=await send(assistant,{summary:'记下灯光。',suggestions:[{kind:'set',target:'character',id:0,
      field:'description',value:'雾港有一盏灯。',sources:[{target:'character',id:0,field:'description',quote:'雾港有灯。'}]}]});
    assert.deepEqual([change.data.reference.card.id,change.data.sessionMemoryDigest.toneAndGenre],[0,'雾港旧记忆']);
    await press('[data-copilot-operation] [data-copilot-apply]');
    await wait(()=>document.querySelector('#char-form [data-field=description]').value==='雾港有一盏灯。','copilot applies to displayed card');
    assert.equal(await run(()=>TAUI.state.lib.characters[1].description),'石桥无灯。');
    await go('home');await cardPage();await press(openCopilot);
    assert.equal(await run(()=>document.querySelector('[data-copilot-memory]').checked),true);
    const oldLibrary=await run(()=>TALibraryDB.identity());
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:'0',name:'苏岚',description:'新海岸。'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],false,null,{resetWorldEditors:true});TAUI.renderStage();
    });
    assert.notEqual(await run(()=>TALibraryDB.identity()),oldLibrary);
    await wait(()=>document.querySelector('[data-copilot-work]')?.textContent==='苏岚','new card in open copilot');
    assert.deepEqual(await run(()=>[document.querySelector('[data-copilot-memory]').checked,
      !!document.querySelector('[data-copilot-digest]'),!!document.querySelector('[data-copilot-undo]')]),[false,false,false]);
    await input('[data-copilot-instruction]','核对海岸。');
    const clean=await send(assistant,{summary:'已核对。',suggestions:[]});
    assert.equal(clean.data.reference.card.description,'新海岸。');assert.equal(clean.data.sessionMemoryDigest,undefined);
    assert.doesNotMatch(JSON.stringify(clean.data),/雾港旧记忆|石桥旧记忆/);
    await ready('[data-copilot-live][data-running=false]');await press('[data-copilot-close]');
    await run(()=>{TAEditorCopilotPanel.sync=window.originalSync;});
    console.log('Q07/Q14 logic targets were local, copilot applied to the displayed ID and cleared memory on replacement.');

    // Q18. Both occurrences must reach the wire as pins and return intact.
    await seed();
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.characters[0].description='雾港送别，从不回头。朝前走，从不回头。';
      await TAUI.commitLibrary(lib);
      const writingSelections=[TAWorldBlueprint.selectDocument(lib.writingReferences[0],'verbatim')];
      const row=await TACreationSessions.save(TACreationSessions.create({status:'adopted',boundWorks:{characterId:'0'},writingSelections}));
      await TACreationSessionsPanel.open(row.id);
    });
    await input('[data-pair-note]','只改开头。');
    const pinned=await send(revise,review('雾港离别，[[QV_PIN:1]]朝前走，[[QV_PIN:1]]'));
    assert.equal(pinned.data.card.description,'雾港送别，[[QV_PIN:1]]朝前走，[[QV_PIN:1]]');
    await press('[data-apply-one]');
    await wait(()=>TAUI.state.lib.characters[0].description==='雾港离别，从不回头。朝前走，从不回头。','adopt both repeated pins');
    console.log('Q18 the model received two identical pins and adoption restored both occurrences.');

    // Q16/Q17. Trigger the other writing tools through their own controls.
    await seed();
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.characters[0].lockedFields=['first_mes','post_history_instructions'];
      await TAUI.commitLibrary(lib);
    });
    await win.loadFile(path.join(__dirname,'..','regex.html'),{query:{tool:'status-builder',card:'0'}});
    await waitForWorkbench(run,'regex');await press('[data-sb-live-preset=rpg]');
    for(const q of ['[data-sb-choice=rule]','[data-sb-choice=greeting]','[data-sb-world]'])
      if(!await run(q=>document.querySelector(q).checked,q))await press(q);
    const protectedWorks=()=>run(()=>structuredClone([TAUI.state.lib.characters,TAUI.state.lib.worldBooks,TAUI.state.lib.regexScripts]));
    const blocked=async action=>{
      const before=await protectedWorks();
      await run(()=>document.querySelectorAll('#toasts .toast').forEach(el=>el.dismissToast?.(true)));
      await action();
      await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>/只读锁/.test(el.textContent)),'visible lock warning');
      assert.deepEqual(await protectedWorks(),before);
    };
    await blocked(()=>press('[data-sb-apply]'));
    assert.ok(await run(()=>['first_mes','post_history_instructions'].every(key=>
      document.querySelector('#toasts').textContent.includes(TAUI.t(NIJANAI.CARD_FIELDS[key])))));
    await run(async()=>{
      let lib=structuredClone(TAUI.state.lib);
      const canvas=document.createElement('canvas');canvas.width=canvas.height=32;canvas.getContext('2d').fillRect(1,1,16,16);
      const pack={id:0,name:'雾港表情',mode:'both',stickers:[{name:'amusement.png',label:'amusement',dataUrl:canvas.toDataURL()}]};
      lib.stickerPacks=[pack];lib.characters[0].stickerPackId='0';lib.worldBooks[1].stickerPackId=0;
      lib=await TAWorkEditorTools.linkStickers(pack,lib.characters[0],lib.worldBooks[1],{library:lib,link:true});
      lib.worldBooks[1].entries.at(-1).locked=true;
      await TAUI.commitLibrary(TAStore.verify(lib));
    });
    await cardPage();await run(()=>{document.querySelector('#sticker-host').closest('details').open=true;});
    await input('[data-sticker-label]','joy');await run(()=>TAUI.flush());
    await blocked(()=>press('#pack-generate'));await blocked(()=>choose('#pack-mode','sprites'));
    assert.equal(await run(()=>document.querySelector('#pack-mode').value),'both');
    await run(async()=>{
      const book=TAUI.state.lib.worldBooks[1];
      await TAWorkLocks.set([{owner:book,entry:book.entries.at(-1)}],false);TAUI.renderStage();
      document.querySelector('#sticker-host').closest('details').open=true;
    });
    await press('#pack-generate');await wait(()=>TAUI.state.lib.worldBooks[1].entries.at(-1).content.includes('joy'),'regenerate unlocked tag');
    await choose('#pack-mode','sprites');
    await wait(()=>!TAUI.state.lib.worldBooks[1].entries.at(-1).enabled && TAUI.state.lib.stickerPacks[0].mode==='sprites',
      'disable unlocked sticker rule');
    console.log('Q16/Q17 status writes, sticker regeneration and mode changes honored locks and restored the mode control.');
    await open('index');await install();

    // Q03/Q04. First keep a same-library form, then replace from another
    // window while this one still holds a valid-looking receipt for ID 0.
    await seed();
    const savedOwner=await run(async()=>{
      const bp=TAWorldBlueprint;
      await TACreationSessions.save(TACreationSessions.create({id:'old-world',kind:'world',brief:'编写旧世界书。',
        presetIds:[0],drafts:{creationReferences:{cardId:0,bookId:'0'},creationCast:[0],modules:['world']},
        blueprint:bp.project({title:'旧海图',step:3,cardId:0,rows:[
          {comment:'继承行',source:'inherit',sourceBookId:0,sourceEntryId:0,keys:['海图']},
          {comment:'保留行',state:'done',content:'手写的旧海岸。',keys:['海岸']}]})}));
      const row=await TACreationSessions.save(TACreationSessions.create({id:'old-card',status:'adopted',
        boundWorks:{characterId:0},memoryDigest:{toneAndGenre:'旧共识不可带入'}}));
      await TACreationSessionsPanel.open(row.id);
      return TALibraryDB.identity();
    });
    await input('[data-pair-note]','同库刷新要保留的要求。');await saved();
    await reload();await install();await ready('[data-pair-note]');
    assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),'同库刷新要保留的要求。');
    const beforeReplace=await saved();
    const replaceWorks=async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:'0',name:'苏岚',description:'新海岸。',system_prompt:'新预设'}];
      lib.worldBooks=[{id:'0',name:'新海图',entries:[{...TAWorldEditor.createEntry(),id:'0',comment:'新图',content:'新库同号条目。'}]}];
      lib.authoringPresets=[{...TAAuthoringPresets.fromCard(lib.characters[0],'system_prompt'),id:'0',name:'新预设'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],false,null,{resetWorldEditors:true});
    };
    await withPeer(other=>other(replaceWorks));
    await reload();await install();await ready('.creation-sessions');
    const [owner,historical]=await run(async()=>[TALibraryDB.identity(),await TACreationSessions.get('old-card')]);
    assert.notEqual(owner,savedOwner);assert.equal(historical.libraryIdentity,owner);
    assert.ok(historical.updatedAt>beforeReplace.updatedAt);assert.equal(historical.boundWorks.characterId,null);
    assert.equal(historical.memoryDigest.toneAndGenre,'旧共识不可带入');
    await run(()=>NIJANStudio.openPair('character',0));await input('[data-pair-note]','只讨论新海岸。');await saved();
    assert.equal(await run(()=>TACreationSessions.exportMemoryDigestFor('character','0')),null);
    assert.doesNotMatch(JSON.stringify((await send(revise,{summary:'已核对。',suggestions:[]})).data),/旧共识不可带入/);
    await resume('old-world');
    assert.deepEqual(await run(()=>[document.querySelector('#ai-card-pick').value,document.querySelector('#ai-book-pick').value,
      document.querySelectorAll('[data-creation-preset]:checked').length]),['','',0]);
    const detached=await saved();
    assert.deepEqual(detached.drafts.creationCast,[]);assert.equal(detached.blueprint.rows[1].content,'手写的旧海岸。');
    assert.equal(detached.blueprint.rows[0].sourceBookId,null);assert.equal(detached.blueprint.rows[0].sourceEntryId,null);
    await press('#ai-create');
    await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>el.textContent.includes('重新选择参考资料')),
      'reselect detached references before generation');
    assert.deepEqual(await run(()=>unexpected),[]);
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await press('[data-blueprint-new]');await press('[data-bp=restore]');await ready('[data-bp=start]');
    await click('[data-bp=start]');
    await wait(()=>!!document.querySelector('[data-bp-error],dialog.world-blueprint [role=alert]:not([hidden])'),
      'stale source must be selected again');
    assert.doesNotMatch(await run(()=>document.querySelector('dialog.world-blueprint').textContent),/新库同号条目/);
    assert.deepEqual(await run(()=>unexpected),[]);await closeBlueprint();
    // A world-only draft must still expose the detached cast picker without
    // requiring the author to enable an unrelated creation module.
    await choose('#ai-card-pick',0);await choose('#ai-book-pick','0');
    assert.equal(await run(()=>!!document.querySelector('[data-creation-presets],[data-creation-preset]')),false);
    assert.equal(await run(()=>{
      const cast=[...document.querySelectorAll('.ai-create summary')].find(el=>el.textContent===TAUI.t('可供模型引用的角色'));
      if(!cast?.getClientRects().length)return false;
      cast.click();return true;
    }),true);
    await press('[data-cast-character="0"]');
    const reselected=await send('#ai-create',{world:{name:'海岸志',entries:[{comment:'航标',keys:['航标'],content:'沿岸灯塔。'}]}});
    assert.deepEqual([reselected.data.reference.card.name,reselected.data.reference.book.name,
      reselected.data.authoringPresets],['苏岚','新海图',undefined]);
    await resume('old-card');await saved();
    await withPeer(async other=>{
      await other(replaceWorks);
      await other(()=>{TAUI.go('studio');NIJANStudio.openPair('character','0');});
      const state=await other(async()=>{
        const el=document.querySelector('[data-pair-note]');el.value='冷启动后首次修改。';el.dispatchEvent(new Event('input',{bubbles:true}));
        await NIJANStudio.flushPersist();
        const session=await TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
        return [session.memoryDigest.toneAndGenre,await TACreationSessions.exportMemoryDigestFor('character',0)];
      });
      assert.deepEqual(state,['',null]);
    });
    await reload();await install();
    console.log('Q03/Q04 same-library form, cross-window reload and cold prefetch isolated copied IDs, memory and blueprint sources.');

    // Q06. Manual file linking (without quick export) must save the first
    // ST entry number in the same transaction as its sync baseline.
    for(const ext of ['json','png']){
      await run(async()=>{
        const lib=TAStore.verify({characters:[{id:0,name:'林微',description:'领航。',embeddedBookId:'0'},
          {id:'1',name:'苏岚',embeddedBookId:0}],worldBooks:[{id:0,name:'雾港',
            entries:[{id:0,comment:'渡口',content:'清晨。',keys:['渡口']}]}]});
        await TAUI.commitLibrary(lib,[],true);
      });
      await cardPage();
      const compare=async changed=>{
        await run(async(ext,changed)=>{
          const {characters,worldBooks}=TAUI.state.lib;
          const book=structuredClone(worldBooks[0]);
          if(changed)book.entries[0].content='文件版。';
          const raw=JSON.stringify(TAFormats.characterToCard(characters[0],book));
          const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
          canvas.getContext('2d').fillRect(0,0,20,22);
          const image=new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer());
          const bytes=ext==='png'?TAPng.embedChara(image,raw):raw;
          const pick=TAUI.pickFile;
          TAUI.pickFile=async()=>{TAUI.pickFile=pick;return new File([bytes],'雾港.'+ext,
            {type:ext==='png'?'image/png':'application/json'});};
        },ext,changed);
        await press('[data-card-sync] [data-sync-open]');await ready('[data-sync-review]');
        if(changed){
          assert.equal(await run(()=>document.querySelectorAll('[data-sync-kind=conflict]').length),1);
          await press('[data-sync-book=update]');
        }else assert.equal(await run(()=>!!document.querySelector('[data-sync-book=copy]')),false);
        if(await run(()=>!!document.querySelector('[data-sync-all=disk]:enabled')))await click('[data-sync-all=disk]');
        await press('[data-act=sync-apply]');
        await wait(()=>!document.querySelector('#modal-root.show') && !!document.querySelector('[data-card-sync] [data-sync-open]:enabled'),
          'complete manual '+ext+' sync');
      };
      const disk=()=>run(async()=>{
        const {library}=await TALibraryDB.readCommittedLibrary();
        return [library.worldBooks.length,library.worldBooks[0].entries.map(row=>[row.stUid,row.content])];
      });
      await compare(false);assert.deepEqual(await disk(),[1,[[0,'清晨。']]]);
      await run(async()=>{
        const lib=structuredClone(TAUI.state.lib);lib.worldBooks[0].entries[0].content='本地版。';
        await TAUI.commitLibrary(lib);TAUI.renderStage();
      });
      await compare(true);assert.deepEqual(await disk(),[1,[[0,'文件版。']]]);
    }
    console.log('Q06 JSON and PNG manual sync persisted entry zero and resolved both edits without duplicating the shared book.');

    // Q01. Make only the test profile's manuscript layout unreadable. The
    // independent sessions table survives, exactly as in startup recovery.
    await seed();
    const empty=await exportAll();assert.deepEqual(empty.workState.creationSessions,[]);
    const without=structuredClone(empty);delete without.workState.creationSessions;
    await run(()=>TACreationSessions.save(TACreationSessions.create({id:'survivor',title:'旧港记忆',
      memoryDigest:{toneAndGenre:'海上日志'}})));
    for(const [packet,replace] of [[empty,false],[without,false],[empty,true]]){
      await run(()=>new Promise((resolve,reject)=>{
        const tx=TALibraryDB.database().transaction('libraryRecords','readwrite');
        tx.objectStore('libraryRecords').put({key:'layout',value:'invalid test layout'});
        tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
      }));
      await win.loadFile(path.join(__dirname,'..','index.html'));await ready('.recovery [data-file]');
      const hasSessions=Object.hasOwn(packet.workState,'creationSessions');
      const recovered=once(win.webContents,'did-finish-load',{signal:AbortSignal.timeout(15000)});
      await run(backup=>{
        window.confirm=message=>{sessionStorage.setItem('qa-confirm',message);return true;};
        const click=HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click=function(){
          if(this.type!=='file')return click.call(this);
          HTMLInputElement.prototype.click=click;
          const files=new DataTransfer();files.items.add(new File([JSON.stringify(backup)],'harbor.json',{type:'application/json'}));
          this.files=files.files;this.dispatchEvent(new Event('change'));
        };
        document.querySelector('.recovery [data-file]').click();
      },packet);
      if(hasSessions){
        await ready('[data-restore-sessions]');
        assert.equal(await run(()=>document.querySelector('[data-restore-sessions]').checked),false);
        if(replace)await click('[data-restore-sessions]');
        await press('#modal-root [data-act=continue]');
      }
      await recovered;await waitForWorkbench(run,'backup');
      await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),
        'startup readback across reload');
      const [rows,choice,count,confirmation]=await run(async()=>[(await TACreationSessions.list()).map(r=>r.memoryDigest.toneAndGenre),
        document.querySelector('[data-verification-sessions]')?.dataset.verificationSessions,
        document.querySelector('[data-verification-count=creationSessions]')?.textContent??null,sessionStorage.getItem('qa-confirm')]);
      assert.deepEqual(rows,replace?[]:['海上日志']);
      assert.equal(choice,replace?'replace':'keep');
      if(replace){assert.match(count,/0$/);assert.match(confirmation,/0/);assert.match(confirmation,/清空/);}
      else assert.equal(count,null);
    }
    console.log('Q01 startup recovery retained existing history by default and without a sessions field, and verified an explicit replacement by zero.');

    // Q21. A vanished toast must not be the only way out. Reload one
    // conflict, then fork a different one inside the blueprint dialog.
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await seed();
    await run(async()=>{
      const row=await TACreationSessions.save(TACreationSessions.create({id:'shared',kind:'world',title:'海图',brief:'旧稿'}));
      await TACreationSessionsPanel.open(row.id);await NIJANStudio.flushPersist();
    });
    await withPeer(async other=>{
      const remote=title=>other(async title=>{
        const row=await TACreationSessions.get('shared');
        await TACreationSessions.save({...row,title,brief:title});
      },title);
      await remote('另一窗口的初稿');await input('#ai-brief','未提交的本地手稿');
      assert.equal(await run(()=>NIJANStudio.flushPersist()),false);
      await run(()=>document.querySelector('[data-toast-id=session-save]')?.dismissToast(true));
      await wait(()=>['[data-session-conflict]','[data-session-fork]','[data-session-reload]'].every(q=>
        document.querySelector(q)?.getClientRects().length),'persistent conflict actions after toast dismissal');
      await press('[data-session-reload]');await press('#modal-root [data-act=yes]');
      await wait(()=>document.querySelector('#ai-brief')?.value==='另一窗口的初稿','explicit conflict reload');
      await start('character');await resume('shared');await saved();
      await remote('另一窗口的定稿');
      await press('[data-blueprint-new]');await ready('[data-bp-field=title]');
      await input('[data-bp-field=title]','雾港新航线');
      await wait(()=>document.querySelector('dialog.world-blueprint [data-bp-unsaved]')?.getClientRects().length,
        'asynchronous checkpoint conflict inside the open dialog');
      assert.ok(await run(()=>document.querySelector('[data-bp=fork]').getClientRects().length>0));
      await press('[data-bp=close]');await press('.bp-confirm [data-bp=cancel]');
      await press('[data-bp=fork]');await wait(()=>!document.querySelector('[data-bp-unsaved]')?.getClientRects().length,
        'confirmed save of the fork');
      await closeBlueprint();
      const fork=await saved();assert.notEqual(fork.id,'shared');assert.equal(fork.blueprint.title,'雾港新航线');
      assert.deepEqual(await other(async()=>{
        const row=await TACreationSessions.get('shared');return [row.title,row.blueprint];
      }),['另一窗口的定稿',null]);
    });
    assert.deepEqual(external,[]);
    console.log('Q21 real cross-window save conflicts, sidebar reload, close warning and blueprint fork passed.');
  }catch(error){
    if(!win.isDestroyed())console.error(await run(()=>({
      route:window.TAUI?.state.route,session:document.querySelector('.creation-sessions')?.dataset.sessionId,
      status:document.querySelector('#ai-status')?.textContent,running:window.NIJANStudio?.running(),
      calls:window.calls?.length,pending:window.answers?.length,unexpected:window.unexpected,
      toast:document.querySelector('#toasts')?.innerText?.slice(-320),
      modal:document.querySelector('#modal-root.show')?.innerText?.slice(0,240),
      notice:document.querySelector('dialog[open] [role=alert]:not([hidden]),[data-verification-status],.recovery [role=status]')?.textContent,
    })).catch(()=>null));
    throw error;
  }
});
