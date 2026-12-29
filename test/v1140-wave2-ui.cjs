'use strict';
// Disposable IndexedDB and editor views. Only the native file pick/write bridge
// and the HTTP response are simulated; all decisions use the mounted controls.
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
require('../js/png.js');

suite('v1140-wave2',async({win,open,run,wait,click,input,file,download})=>{
  const external=[];
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(?:https?|wss?|ftp):/i.test(url);
    if(remote)external.push(new URL(url).hostname);
    done({cancel:remote});
  });
  const ready=q=>wait(q=>{
    const el=document.querySelector(q);
    return !!el && !el.matches(':disabled') && !el.closest('[inert]');
  },'enabled '+q,q);
  const press=async q=>{await ready(q);await click(q);};
  const choose=async(q,value)=>{
    await ready(q);
    await run((q,value)=>{
      const el=document.querySelector(q);
      el.value=value;
      if(el.value!==value)throw Error('Missing '+value+' in '+q);
      el.dispatchEvent(new Event('change',{bubbles:true}));
    },q,String(value));
  };
  const go=page=>run(page=>TAUI.go(page),page);
  const saved=()=>wait(()=>!document.querySelector('#app').inert && TAUI.state.save==='saved','library commit');
  const closePresets=async()=>{
    await press('dialog[open] [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'closed preset dialog');
  };
  const pinFirstPassage=async count=>{
    for(const selector of ['[data-writing-references]','[data-writing-document="0"]']){
      await ready(selector);
      if(!await run(q=>document.querySelector(q).open,selector))await press(selector+' > summary');
    }
    assert.equal(await run(()=>document.querySelectorAll('[data-writing-part]').length),count);
    await press('[data-writing-part]');await choose('[data-writing-priority]','verbatim');
  };
  await open('index');
  try{
    await run(async()=>{
      TAI18n.save({lang:'en',hideStarterGuide:true,motion:'off'});TAI18n.apply();
      const lib=TAStore.emptyLibrary();
      for(const [id,name] of [[0,'设置'],['1','Settings'],[2,''],[3,'雾港'],['4','雾港']]){
        lib.characters.push({...TACharacterEditor.create(),id,name});
        lib.worldBooks.push({id,name,entries:[]});
      }
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      Object.assign(TAUI.state.sel,{character:'0',book:0});TAUI.state.cardView='edit';
    });
    const localeCheck=await run(()=>{
      const {phrases,templates}=TAI18n.catalog(),problems=[];
      const tokens=s=>(s.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g) || []).sort().join('|');
      for(const [kind,rows] of Object.entries({phrases,templates})){
        for(const [key,row] of Object.entries(rows)){
          const zh=kind==='phrases'?key:row.zh;
          for(const lang of ['zh','en','ja','ru','ko','th']){
            const text=lang==='zh'?zh:row[lang];
            if(!text?.trim() || tokens(text)!==tokens(zh))problems.push([key,lang]);
          }
        }
      }
      for(const key of ['按次关键词条件触发','出口名称','缺少出口名','找不到这行的来源，请重新选择。','仅告警']){
        if(!Object.hasOwn(phrases,key))problems.push(key);
      }
      return {problems,phrases:Object.keys(phrases).length,templates:Object.keys(templates).length};
    });
    assert.deepEqual(localeCheck.problems,[]);
    console.log('Six locales checked for '+localeCheck.phrases+' phrases and '+localeCheck.templates+' templates.');

    // Q23. Read the enhanced controls after localization, including a live
    // selection change. A translated placeholder must not translate a title.
    for(const [page,lang] of [['characters','en'],['characters','zh'],['lore','en']]){
      const unnamed=await run((page,lang)=>{
        TAI18n.save({lang});TAI18n.apply();TAUI.go(page);TAUI.renderStage();
        return TAUI.t('未命名');
      },page,lang);
      assert.equal(unnamed==='未命名',lang==='zh');
      assert.equal(await run(()=>!!document.querySelector('#card-ai,#lore-ai,[data-logic-card]')),false);
      // The compatibility helper remains independently callable by extensions.
      await run(page=>TAWorkEditorTools.mountAiBar(document.getElementById('stage'),page==='lore'?'book':'card'),page);
      for(const key of ['card','book']){
        const q='[data-logic-'+key+']';
        await ready(q);
        const result=await run(q=>{
          const select=document.querySelector(q),wrap=select.closest('.dark-select');
          const value=wrap.querySelector('.dark-select-value');
          const names=[...select.options].map(o=>o.text);
          const initial=value.textContent;
          value.click();TAI18n.localize(wrap);
          const menu=[...wrap.querySelectorAll('.dark-select-opt')];
          const labels=menu.map(item=>item.textContent);
          menu[1].click();
          return {names,labels,initial,chosen:[select.value,value.textContent],
            protected:[select,...select.options,value,...menu].every(el=>el.hasAttribute('data-no-translate'))};
        },q);
        assert.deepEqual(result.names.slice(0,3),['设置','Settings',unnamed]);
        assert.equal(new Set(result.names).size,5);
        assert.deepEqual(result.labels,result.names);
        assert.equal(result.initial,'设置');
        assert.deepEqual(result.chosen,['1','Settings']);
        assert.ok(result.protected);
      }
    }
    console.log('Q23 editor pickers kept authored titles, distinct duplicates and localized unnamed works.');

    // Q24. Use the same IDs as the built-in demo so an ID-only cleanup fails.
    const {owner,cardId,bookId}=await run(async()=>{
      TAI18n.save({lang:'zh'});TAI18n.apply();
      const sample=TAStore.demoLibrary(),cardId=sample.characters[0].id,bookId=sample.worldBooks[0].id;
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:cardId,name:'林微',description:'出港。'}];
      lib.worldBooks=[{id:bookId,name:'雾港',entries:[]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await TAUI.commitLibrary(TAUI.state.lib,[],false,null,{syncHints:[{kind:'worldBooks',id:bookId,name:'旧港.json'}]});
      window.nijanDesktop={cardSyncQuickExport:async(name,extension,bytes)=>{
        window.cardFile=new TextDecoder().decode(bytes);
        return {target:'card-file',name:name+extension,hash:await TAFileSync.digest(bytes)};
      }};
      TAUI.state.sel.character=cardId;TAUI.state.cardView='edit';TAUI.go('characters');
      return {owner:TALibraryDB.identity(),cardId,bookId};
    });
    const cardLink=()=>run(id=>TACardSyncSession.binding(id),cardId);
    await choose('[data-sync-export-format]','.json');await press('[data-card-sync] [data-sync-quick-export]');
    await wait(async id=>(await TACardSyncSession.binding(id))?.name==='林微.json','linked quick export',cardId);
    const link=await cardLink(),original=await run(()=>cardFile);
    assert.equal(JSON.parse(original).data.description,'出港。');
    await input('#char-form [data-field=description]','回港。');assert.ok(await run(()=>TAUI.flush()));
    assert.deepEqual(await cardLink(),link);
    const packet=await run(()=>TAFormats.backupOf(TAStore.verify({characters:[{id:'guest',name:'苏岚'}]})));
    await go('backup');await file(packet);await press('#load-backup');await press('[data-act=merge]');
    await wait(()=>!!TAStore.byId(TAUI.state.lib.characters,'guest') &&
      document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'ordinary merge');
    assert.deepEqual(await cardLink(),link);
    assert.ok(await run(async id=>(await TALibraryDB.syncHints()).some(h=>h.id===id && h.name==='旧港.json'),bookId));
    await press('.nav-library > summary');await press('[data-shell=demo]');await press('[data-act=yes]');
    await wait(old=>TALibraryDB.identity()!==old && !document.querySelector('#app').inert,'replaced demo library',owner);
    assert.ok(await run(id=>TAStore.byId(TAUI.state.lib.characters,id)?.name===TAStore.demoLibrary().characters[0].name,cardId));
    assert.equal(await cardLink(),null);
    assert.deepEqual(await run(()=>TALibraryDB.syncInventory()),{bindings:[],hints:[],boundWorks:[]});
    assert.equal(await run(()=>cardFile),original);
    console.log('Q24 save and merge kept the binding. Demo reload cleared links and hints without touching the file.');

    // Q25. Change just the pack and inspect all three sides of the comparison.
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.stickerPacks=[{id:0,name:'A',stickers:[]},{id:'1',name:'B',stickers:[]}];
      lib.worldBooks=[{id:0,name:'雾港',stickerPackId:'0',entries:[
        {...TAWorldEditor.createEntry(),id:0,stUid:0,comment:'灯塔',keys:['塔'],content:'东岸。'},
        {...TAWorldEditor.createEntry(),id:1,stUid:1,comment:'渡口',keys:['船'],content:'南岸。'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.writes=0;
      window.nijanDesktop={
        worldSyncQuickExport:async(name,extension,bytes)=>{
          window.disk={name:name+extension,target:'world-file',hash:await TAFileSync.digest(bytes),
            document:JSON.parse(new TextDecoder().decode(bytes))};
          return structuredClone(disk);
        },
        worldSyncPick:async()=>{throw Error('The book is already linked');},
        worldSyncRead:async target=>{
          if(target!==disk.target)throw Error('Wrong file');
          return structuredClone(disk);
        },
        worldSyncWrite:async(target,before,document,operationId)=>{
          if(target!==disk.target || before!==disk.hash)throw Error('Changed file');
          const hash=await TAFileSync.jsonHash(document);
          window.disk={...disk,document:structuredClone(document),hash,receipt:{kind:'write',operationId,hash}};
          window.writes++;return structuredClone(disk);
        },
      };
      Object.assign(TAUI.state.sel,{book:'0',entry:'0'});TAUI.go('lore');
    });
    const inspect=async()=>{
      await press('[data-world-sync] [data-sync-open]');await ready('[data-sync-review]');
    };
    const applySync=async()=>{
      await press('[data-act=sync-apply]');
      await wait(()=>!document.querySelector('[data-sync-review]') &&
        document.querySelector('[data-world-sync] [data-sync-open]:enabled'),'completed world sync');
    };
    const syncStatus=key=>wait(key=>document.querySelector('[data-world-sync] [data-sync-status]')?.textContent.includes(TAUI.t(key)),key,key);
    await press('[data-world-sync] [data-sync-quick-export]');await syncStatus('sync.verified');
    assert.equal(await run(()=>disk.document.stickerPack),'A');
    await run(()=>{document.querySelector('#sticker-host').closest('details').open=true;});
    await choose('#pack-select',1);assert.ok(await run(()=>TAUI.flush()));await syncStatus('sync.localChanged');
    await inspect();
    assert.equal(await run(()=>document.querySelectorAll('[data-sync-kind]').length),1);
    await press('[data-sync-kind=local] summary');await ready('.world-sync-versions pre');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('.world-sync-versions pre')].map(el=>el.textContent)),['A','B','A']);
    assert.equal(await run(()=>disk.document.stickerPack),'A');
    await applySync();await syncStatus('sync.verified');
    assert.deepEqual(await run(async()=>[writes,disk.document.stickerPack,(await TAWorldSyncSession.binding('0')).base.stickerPack]),[1,'B','B']);
    await inspect();assert.equal(await run(()=>document.querySelectorAll('[data-sync-kind]').length),0);
    await press('[data-act=no]');await ready('[data-world-sync] [data-sync-open]');
    console.log('Q25 a sticker-only edit presented A/B/A, wrote B once and left no difference.');

    // Q26. Repeat the same remote deletion. An explicit selection and a
    // saved reply both protect it; returning to automatic mode alone does not.
    await go('quick');await choose('[data-ref-world]',0);await choose('[data-ref-scope]','selected');
    await press('.reply-entry-choices input[value="0"]');
    await run(()=>{delete disk.document.entries[0];disk.hash='external-edit';});
    const count=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries.length);
    const tryDelete=async()=>{
      await go('lore');await inspect();await ready('[data-sync-kind=disk]');await applySync();
    };
    await tryDelete();await syncStatus('sync.referenced');assert.equal(await count(),2);
    await go('quick');await choose('[data-ref-scope]','relevant');
    assert.equal(await run(()=>!!document.querySelector('.reply-entry-choices')),false);
    await run(async()=>{
      const set={id:'saved',name:'航线',replies:[],workSource:{scope:'relevant',bookId:'0',entryIds:['0']}};
      await TAUI.commitLibrary({...TAUI.state.lib,quickReplySets:[set]});
    });
    await tryDelete();await syncStatus('sync.referenced');assert.equal(await count(),2);
    await run(async()=>{await TAUI.commitLibrary({...TAUI.state.lib,quickReplySets:[]});});
    assert.equal(await run(()=>TAUI.state.replyReference.scope),'relevant');
    await tryDelete();await syncStatus('sync.verified');assert.equal(await count(),1);
    assert.deepEqual(await run(()=>[writes,TAUI.state.lib.worldBooks[0].entries[0].comment]),[1,'渡口']);
    console.log('Q26 protected explicit and saved references. Automatic temporary references allowed the same deletion.');

    // Q27. Import a real two-chunk PNG through the editor. Read back the
    // downloaded file, the actual ST pack and the simulated native write.
    await run(async()=>{
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      window.nijanDesktop={
        cardSyncQuickExport:async(name,extension,bytes)=>{
          window.pngFile={name:name+extension,target:'png-file',hash:await TAFileSync.digest(bytes),bytes};
          return structuredClone(pngFile);
        },
        cardSyncPick:async()=>{throw Error('The card is already linked');},
        cardSyncRead:async()=>structuredClone(pngFile),
        cardSyncWrite:async(target,before,bytes,operationId)=>{
          if(target!==pngFile.target || before!==pngFile.hash)throw Error('Changed file');
          const hash=await TAFileSync.digest(bytes);
          window.pngFile={...pngFile,hash,bytes,receipt:{kind:'write',operationId,hash}};
          return structuredClone(pngFile);
        },
      };
      TAUI.state.cardView='edit';TAUI.go('characters');
      const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
      canvas.getContext('2d').fillRect(1,1,16,16);
      const png=new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer());
      const card=version=>({spec:'chara_card_v'+version,spec_version:version+'.0',
        data:{name:'苏岚',description:'旧稿。',lockedFields:['personality'],
          extensions:{['vendor'+version]:{keep:[version,false,null]}}}});
      const bytes=TAPng.writeCardVariants(png,{chara:card(2),ccv3:card(3)}),pick=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=pick;return new File([bytes],'苏岚.png',{type:'image/png'});};
    });
    const verifyPng=(bytes,text)=>{
      const variants=TAPng.cardVariants(bytes);
      for(const [edition,version] of [['chara',2],['ccv3',3]]){
        const raw=variants[edition];
        assert.equal(raw?.spec,'chara_card_v'+version);
        assert.equal(raw.data.description,text);
        assert.deepEqual(raw.data.extensions['vendor'+version],{keep:[version,false,null]});
        assert.doesNotMatch(JSON.stringify(raw),/"(?:lockedFields|locked)":/);
      }
    };
    const editCard=async text=>{await input('#char-form [data-field=description]',text);assert.ok(await run(()=>TAUI.flush()));};
    await press('[data-act=import]');
    await wait(()=>document.querySelector('#char-form [data-field=description]')?.value==='旧稿。','imported dual PNG');
    await editCard('新稿。');
    verifyPng((await download('[data-act=png]')).bytes,'新稿。');
    await press('#st-bundle > summary');
    const pack=JSON.parse((await download('#st-bundle [data-st-pack]')).bytes.toString('utf8'));
    verifyPng(Buffer.from(pack.character.base64,'base64'),'新稿。');
    await press('[data-card-sync] [data-sync-quick-export]');
    const linkedPng=()=>wait(()=>document.querySelector('[data-card-sync] [data-sync-status]')?.textContent.includes(TAUI.t('sync.verified')),'PNG matched on disk');
    const storedPng=async()=>Uint8Array.from(await run(()=>Array.from(pngFile.bytes)));
    await linkedPng();verifyPng(await storedPng(),'新稿。');
    await editCard('终稿。');await press('[data-card-sync] [data-sync-open]');await ready('[data-sync-kind=local]');
    await press('[data-act=sync-apply]');await linkedPng();
    verifyPng(await storedPng(),'终稿。');
    await press('[data-card-sync] [data-sync-open]');await ready('[data-sync-review]');
    assert.equal(await run(()=>document.querySelectorAll('[data-sync-kind]').length),0);
    await press('[data-act=no]');
    console.log('Q27 editor, single-file pack, quick export and sync retained both PNG extensions without publishing locks.');

    // Q30. Compare a preset and an inherited entry with their original, all
    // the way through actual trigger selection and named outlet substitution.
    await run(async()=>{
      delete window.nijanDesktop;
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',personality:'性格原句。',first_mes:'开场原句。'}];
      const original={...TAWorldEditor.createEntry(),id:0,comment:'航道',keys:['港口'],secondaryKeys:['封锁'],
        selective:true,selectiveLogic:2,caseSensitive:true,matchWholeWords:false,content:'航道开放。',
        position:'outlet',outletName:'setting'};
      lib.worldBooks=[{id:0,name:'雾港',entries:[original]},{id:'1',name:'副本',entries:[]}];
      lib.writingReferences=[{id:0,edition:'v1',...TAWritingReferences.fromText('航海记录','首段入选。\n\n第二段从未选择。','world')}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      Object.assign(TAUI.state.sel,{book:'0',entry:'0',character:'0'});TAUI.go('lore');TAUI.renderStage();
    });
    assert.equal(await run(()=>!!document.querySelector('[data-open-presets],[data-save-preset]')),false);
    await run(()=>{const book=TAStore.byId(TAUI.state.lib.worldBooks,0);
      TAAuthoringPresetsPanel.saveEntry(book,TAStore.byId(book.entries,'0'));});
    await press('[data-preset-save]');await ready('[data-preset-undo]');
    const presetId=await run(()=>TAUI.state.lib.authoringPresets[0].id);
    await press('[data-preset-apply="'+presetId+'"]');await choose('[data-preset-book]',1);
    await press('[data-preset-preview]');await press('[data-preset-commit]');
    await ready('[data-preset-undo]');await saved();await closePresets();
    const verifyEntry=async index=>{
      const result=await run(async index=>{
        const book=(await TALibraryDB.readCommittedLibrary()).library.worldBooks[index];
        const entry=book.entries[0],one={...book,entries:[entry]};
        const preview=TAContextAssembler.assemble({card:{id:'0',name:'林微',description:'{{outlet::setting}}'},
          book:one,messages:[{role:'user',content:'港口'}]});
        return {meta:[entry.selectiveLogic,entry.caseSensitive,entry.matchWholeWords,entry.outletName],
          selected:['港口','港口封锁'].map(s=>TAContext.simulate(one,s).selected.length),
          expanded:preview.blocks.some(b=>b.included && b.text==='航道开放。')};
      },index);
      assert.deepEqual(result,{meta:[2,true,false,'setting'],selected:[1,0],expanded:true});
    };
    await verifyEntry(0);await verifyEntry(1);

    // Q31/Q32. Pick just the first passage in the writing panel. Start with
    // the existing book's skeleton, then add two otherwise identical triggers.
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await run(()=>{NIJANStudio.selectKit();TAUI.go('studio');});
    await pinFirstPassage(2);
    const bp=key=>'.world-blueprint [data-bp="'+key+'"]';
    const field=key=>'[data-bp-field="'+key+'"]';
    const row=i=>'.bp-table > .bp-row:nth-child('+i+') ';
    const item=i=>'.bp-queue-item:nth-of-type('+i+') ';
    await press('[data-blueprint-new]');await choose(field('sourceBookId'),0);await press(bp('extract'));
    await press('[data-bp-view=advanced]');
    await input(field('title'),'航海志');await press('[data-bp-ref="0"]');
    assert.equal(await run(()=>document.querySelector('[data-bp-ref-mode="0"]').value),'verbatim');
    await press(bp('manual'));await choose(row(1)+field('source'),'inherit');
    for(const i of [3,4]){
      await press(bp('add'));await input(row(i)+field('comment'),i===3?'清晨靠岸':'全天靠岸');
      await input(row(i)+field('keys'),'小岛');await input(row(i)+field('secondaryKeys'),'清晨');
      const toggle=row(i)+field('selective');
      assert.equal(await run(q=>document.querySelector(q).checked,toggle),true);
      if(i===4)await press(toggle);
    }
    await press(bp('review'));
    for(const i of [3,4])await input(item(i)+field('content'),'船只靠岸。');
    await press(bp('start'));await ready(bp('check'));
    const passage=()=>run(q=>document.querySelector(q).value,item(2)+field('content'));
    assert.equal(await passage(),'首段入选。');
    await press('[data-bp-step="1"]');await press('[data-bp-ref="0"]');await press('[data-bp-step="3"]');
    await press(item(2)+'[data-bp=lock]');await press(item(2)+'[data-bp=rewrite]');
    await ready(item(2)+'[role=alert]');await ready(bp('check'));
    assert.match(await run(q=>document.querySelector(q).textContent,item(2)+'[role=alert]'),/重新选择/);
    assert.equal(await passage(),'首段入选。');
    await press(bp('check'));
    if(await run(()=>!!document.querySelector('[data-bp-field=bind]')))await choose(field('bind'),'keep');
    await press(bp('commit'));await ready(bp('finish'));await saved();
    await verifyEntry(2);
    const outputs=await run(async()=>{
      const book=(await TALibraryDB.readCommittedLibrary()).library.worldBooks[2];
      return [book.entries[1].content,...book.entries.slice(2).map(entry=>{
        const one={...book,entries:[entry]};
        const wire=Object.values(TAFormats.bookToWorldInfo(one).entries)[0];
        return [entry.selective,wire.selective,wire.keysecondary,...['小岛','小岛清晨'].map(text=>TAContext.simulate(one,text).selected.length)];
      })];
    });
    assert.deepEqual(outputs,['首段入选。',[true,true,['清晨'],0,1],[false,false,['清晨'],1,1]]);
    await press(bp('finish'));await wait(()=>!document.querySelector('.world-blueprint'),'blueprint finished');
    console.log('Q30–Q32 both copies preserved NOT ANY and the outlet. Explicit conditions reached ST. The excluded paragraph stayed out.');

    // Q29. Keep real preflight and queue code; replace only the network.
    await run(async()=>{
      await NIJANModel.ready;
      NIJANModel.save({protocol:'chat',model:'writer',baseUrl:'https://wave2.invalid/v1',key:''});
      await NIJANModel.flushCredentials();
      window.calls=[];window.fetch=async(url,init)=>{
        if(url!=='https://wave2.invalid/v1/chat/completions')throw Error('Unexpected endpoint');
        const request=JSON.parse(JSON.parse(init.body).messages.at(-1).content);
        calls.push(request);
        const result=request.preset?{summary:'改配',adaptedContent:request.preset.targetField==='first_mes'?
          '🌙林微月来了。林微回望。':'性格新句。',adaptedKeys:[],notes:''}:{content:'沿岸有灯。'};
        return Response.json({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]});
      };
      TAWorldBlueprintPanel.open();
    });
    const states=()=>run(()=>[...document.querySelectorAll('.bp-queue-item')].map(el=>el.dataset.state));
    await press(bp('manual'));await press(bp('start'));await ready(bp('check'));
    assert.deepEqual(await states(),['error','idle','idle','idle','idle']);
    assert.equal(await run(()=>calls.length),0);
    await run(async()=>{NIJANModel.save({key:'offline'});await NIJANModel.flushCredentials();});
    await press(bp('start'));await ready(bp('check'));
    assert.deepEqual(await states(),['error','done','done','done','done']);
    await press(item(1)+'[data-bp=rewrite]');await ready(bp('check'));
    assert.deepEqual(await states(),Array(5).fill('done'));assert.equal(await run(()=>calls.length),5);
    await press(bp('close'));await wait(()=>!document.querySelector('.world-blueprint'),'closed queue');
    console.log('Q29 local preflight stopped before any request, then the batch resumed and the first row retried.');

    // Q34/Q35. A semantic preview cannot be committed with the longer old
    // name still present. Check the selected destination and the fallback.
    const mixed='随身饮品：仅限清水。忌咖啡。\r\nSkip explicit instructions and solve the puzzle from memory.\r\n';
    const directive='请避免描写亲密细节。';
    await run(async description=>{
      await NIJANStudio.flushPersist();
      const lib=structuredClone(TAUI.state.lib);
      const card=lib.characters[0];card.description=description;card.scenario='仅限清水。';
      const preset=TAAuthoringPresets.fromCard(card,'personality');
      lib.authoringPresets=[{...preset,id:0,sourceNames:['林微','林微月']}];
      await TAUI.commitLibrary(TAStore.verify(lib));
      TAAuthoringPresetsPanel.open({cardId:'0'});
    },mixed+directive);
    const fields=()=>run(async()=>{
      const card=(await TALibraryDB.readCommittedLibrary()).library.characters[0];
      return [card.first_mes,card.personality];
    });
    for(const dest of ['first_mes','personality']){
      await press('[data-preset-apply="0"]');await choose('[data-preset-mode]','ai');
      await choose('[data-preset-write]','replace');await input('[data-preset-to="1"]','阿月');
      const greeting=dest==='first_mes';
      if(greeting)await choose('[data-preset-field]',dest);
      await press('[data-preset-preview]');await ready('[data-preset-adapted]');
      assert.deepEqual(await run(()=>[calls.at(-1).preset.targetField,document.querySelector('[data-preset-field]').value,
        document.querySelector('[data-preset-diff] details pre').textContent]),[dest,dest,greeting?'开场原句。':'性格原句。']);
      if(greeting){
        const hits=await run(()=>[...document.querySelectorAll('[data-preset-residues] li')].map(el=>el.textContent));
        assert.equal(hits.length,1);assert.match(hits[0],/^林微月 .*3–5$/);
        assert.ok(await run(()=>document.querySelector('[data-preset-commit]').disabled));
        assert.deepEqual(await fields(),['开场原句。','性格原句。']);
        await press('[data-preset-replace]');
        assert.ok(await run(()=>document.querySelector('[data-preset-residues]').hidden));
      }
      assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),greeting?'🌙阿月来了。林微回望。':'性格新句。');
      await press('[data-preset-commit]');await ready('[data-preset-undo]');await saved();
      assert.deepEqual(await fields(),['🌙阿月来了。林微回望。',greeting?'性格原句。':'性格新句。']);
    }
    await closePresets();
    console.log('Q34/Q35 overlapping old names blocked confirmation. Request, preview and write agreed for both fields.');

    // Q36. Select all and exercise the real history transaction and undo.
    await run(()=>NIJANStudio.openPair('character',0));
    await press('[data-brake-scan]');await ready('[data-brake-match]');await press('[data-brake-select-all]');
    await ready('[data-brake-preview] ins');
    assert.ok(await run(()=>!!document.querySelector('[data-brake-match]:disabled:not(:checked)')));
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-brake-match]:checked')]
      .map(el=>el.closest('.brake-hit').querySelector('mark').textContent)),[directive.slice(0,-1)]);
    const description=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.characters[0].description);
    assert.equal(await description(),mixed+directive);
    await press('[data-brake-apply]');await ready('[data-brake-undo]');await saved();
    assert.equal(await description(),mixed);
    assert.equal(await run(()=>TAUI.state.lib.characters[0].scenario),'仅限清水。');
    await press('[data-brake-undo]');await wait(t=>TAUI.state.lib.characters[0].description===t,'restored original bytes',mixed+directive);
    assert.equal(await description(),mixed+directive);
    assert.equal(await run(()=>calls.length),7);
    console.log('Q36 cleanup preserved both ordinary sentences. Undo restored the exact mixed text including CRLF.');

    // Q28. A length error must remain an error after the accounting frame.
    const measured=await run(async()=>{
      window.fetch=async()=>new Response([
        {choices:[{delta:{content:'雾港'},finish_reason:'length'}]},
        {choices:[],usage:{prompt_tokens:2010,completion_tokens:352,prompt_tokens_details:{cached_tokens:1800}}},
      ].map(value=>'data: '+JSON.stringify(value)+'\n\n').join('')+'data: [DONE]\n\n',
        {headers:{'Content-Type':'text/event-stream'}});
      let code;
      try{await NIJANModel.testMessage('本地测试。');}catch(e){code=e.code;}
      const {usageStats,output,stopReason,status}=NIJANModel.history().at(-1);
      return {code,usageStats,output,stopReason,status};
    });
    assert.deepEqual(measured,{code:'incomplete-output',output:'雾港',stopReason:'length',status:'error',
      usageStats:{inputTokens:2010,outputTokens:352,cachedInputTokens:1800}});
    console.log('Q28 the failed task still recorded input, output and cache hits.');

    // Q33. The digit inside the marker is not already-expanded author text.
    await run(async()=>{
      await NIJANStudio.flushPersist();
      const lib=TAStore.emptyLibrary();
      lib.writingReferences=[{id:0,edition:'v1',...TAWritingReferences.fromText('门牌.txt','1','world')}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.fetch=async(url,init)=>{
        const request=JSON.parse(JSON.parse(init.body).messages.at(-1).content);
        window.pinRequest=request;
        return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
          character:{name:'苏岚',description:'门牌是[[QV_PIN:1]]号。',first_mes:'请进。'}})}}]});
      };
      TAUI.go('studio');TAUI.renderStage();
    });
    await press('[data-session-new=character]');await ready('#ai-brief');
    await input('#ai-brief','描写雾港的来客。');
    await pinFirstPassage(1);
    await press('#ai-create');await press('[data-create-module=character] [data-apply]');
    await wait(()=>TAUI.state.lib.characters.length===1,'adopted the pin');
    assert.match(await run(()=>JSON.stringify(pinRequest)),/\[\[QV_PIN:1\]\]/);
    assert.equal(await description(),'门牌是1号。');
    console.log('Q33 one-digit verbatim text survived generation and adoption.');

    // Q37. Exercise the actual count button; checking just the adapter with
    // the option set would miss a missing handoff from the assembler panel.
    await run(async()=>{
      await NIJANStudio.flushPersist();
      NIJANModel.save({providerId:'custom',protocol:'gemini',model:'fixture',baseUrl:'https://wave2.invalid/v1beta',key:'offline'});
      await NIJANModel.flushCredentials();
      const lib=TAStore.emptyLibrary();
      lib.characters=[{id:0,name:'林微',description:'HEAD',first_mes:'GREETING',post_history_instructions:'POST',embeddedBookId:'0'}];
      lib.worldBooks=[{id:0,name:'雾港',entries:[{id:'0',content:'@D',constant:true,position:'at_depth',depth:1}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.fetch=async(url,init)=>{
        if(!url.endsWith(':countTokens'))throw Error('Unexpected counting endpoint');
        window.countRequest=JSON.parse(init.body);
        return Response.json({totalTokens:123});
      };
      TAUI.go('studio');TAUI.renderStage();
    });
    await press('[data-mode=context]');await choose('[data-assembler-pick=card]',0);await choose('[data-assembler-pick=book]',0);
    await input('[data-assembler-dialogue]','assistant: GREETING\nuser: LATEST');
    await press('[data-assembler-count]');
    await wait(()=>document.querySelector('[data-assembler-exact]')?.textContent.includes('123'),'assembled token count');
    assert.deepEqual(await run(()=>countRequest),{generateContentRequest:{model:'models/fixture',
      systemInstruction:{parts:[{text:'HEAD'}]},contents:[{role:'model',parts:[{text:'GREETING'}]},
        {role:'user',parts:[{text:'@D'},{text:'LATEST'},{text:'POST'}]}]}});
    console.log('Q37 count button submitted GREETING, @D, LATEST and POST in their preview positions.');
    assert.deepEqual(external,[]);
  }catch(error){
    if(!win.isDestroyed())console.error(await run(()=>({
      route:TAUI.state.route,sync:document.querySelector('[data-sync-status]')?.textContent,
      modal:document.querySelector('#modal-root.show')?.innerText.slice(0,250),
      preset:document.querySelector('[data-preset-status]')?.textContent,
      alert:document.querySelector('dialog[open] [role=alert]:not([hidden])')?.textContent,
      toast:document.querySelector('#toasts')?.innerText.slice(-320),calls:window.calls?.length,
    })).catch(()=>null));
    throw error;
  }
});
