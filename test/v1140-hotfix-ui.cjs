'use strict';
// Real editors, IndexedDB, PNG codecs and the preview worker. Only native
// file I/O and model responses use offline fixtures.
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
require('../js/png.js');

suite('v1140-hotfix',async({win,open,run,wait,click,input,download})=>{
  const external=[];
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(?:https?|wss?|ftp):/i.test(url);
    if(remote)external.push(new URL(url).hostname);
    done({cancel:remote});
  });
  const ready=q=>wait(q=>{
    const node=document.querySelector(q);
    return !!node?.getClientRects().length && !node.matches(':disabled') && !node.closest('[inert]');
  },'available '+q,q);
  const press=async q=>{await ready(q);await click(q);};
  const choose=async(q,value)=>{
    await ready(q);
    await run((q,v)=>{
      const el=document.querySelector(q);
      el.value=v;
      if(el.value!==v)throw Error('Missing option '+v+' in '+q);
      el.dispatchEvent(new Event('change',{bubbles:true}));
    },q,String(value));
  };
  const go=page=>run(page=>TAUI.go(page),page);
  const saved=()=>wait(()=>!document.querySelector('#app').inert && TAUI.state.save==='saved','library saved');
  const rows=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.authoringPresets);
  // Exercise the retained data controller directly, without restoring a UI entry.
  const saveSection=field=>run(async key=>{await TASections.render(document.getElementById('stage')).savePresets(key);},field);
  const openLibrary=()=>run(()=>{TAAuthoringPresetsPanel.open();});
  const noPresetActions=async()=>assert.equal(await run(()=>!!document.querySelector(
    '[data-save-section-preset],[data-save-all-section-presets],[data-open-section-presets]')),false);
  const undo='[data-preset-undo]';
  const closeLibrary=async()=>{
    await press('[data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'presets closed');
  };

  async function receipts(){
    const single='style',style='[data-live=style]';
    await noPresetActions();
    const snapshot=()=>run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary();
      return {card:TAStore.byId(library.characters,'0'),history:await TAHistory.list('characters',0)};
    });
    await press('[data-sec=style]');
    await input(style,'初稿 A');await saveSection(single);
    await wait(()=>TAUI.state.lib.authoringPresets.length===1,'saved section A');
    const [a]=await rows();
    await openLibrary();await press('[data-preset-apply="'+a.id+'"]');
    await choose('[data-preset-card]',0);await choose('[data-preset-write]','append');
    await press('[data-preset-preview]');await press('[data-preset-commit]');await ready(undo);
    const applied=await snapshot();
    assert.equal(applied.card.system_prompt,'旧底稿\n\n初稿 A');
    assert.deepEqual(applied.history.map(row=>row.value.system_prompt),['旧底稿']);
    await closeLibrary();
    for(const [save,text] of [[single,'新稿 B'],[null,'新稿 C']]){
      await input(style,text);await saveSection(save);
      await wait(()=>TAUI.state.lib.authoringPresets.length===2,'saved '+text);
      assert.deepEqual((await rows()).map(row=>row.content),[text,a.content]);
      if(save!==single)await saveSection(save); // A skipped duplicate must retain the batch receipt.
      await openLibrary();await press(undo);
      await wait(()=>!document.querySelector('[data-preset-undo]'),'receipt consumed');
      assert.deepEqual(await rows(),[a]);
      assert.deepEqual(await snapshot(),applied);
      await closeLibrary();
    }
    await open('sections');
    assert.deepEqual(await rows(),[a]);
    assert.deepEqual(await snapshot(),applied);
    assert.equal(await run(()=>document.querySelector('[data-live=style]').value),'新稿 C');
    console.log('R01 single and batch undo kept the applied card and its original history after reload.');
  }

  async function aliases(){
    await openLibrary();await press('[data-preset-new]');
    await input('[data-preset-name]','风铃');await input('[data-preset-content]','森林有风。');
    await input('[data-preset-source-names]','星河\n');await press('[data-preset-save]');
    await wait(()=>!document.querySelector('.preset-body:disabled'),'alias request settled');
    assert.equal(await run(()=>document.querySelectorAll('[data-preset-status].preset-warning:not([hidden])').length),0);
    const [preset]=await rows();
    assert.deepEqual([preset.name,preset.sourceNames],['风铃',['星河']]);
    await closeLibrary();
    console.log('R08 a final newline saved one alias.');
  }

  async function imports(){
    const before=await rows();
    await openLibrary();
    const reject=async(data,reason)=>{
      // Pass raw JSON through unchanged when testing the file's UID order.
      await run(body=>{
        const pick=TAUI.pickFile;
        TAUI.pickFile=async()=>{TAUI.pickFile=pick;return new File([body],'雾港.json',{type:'application/json'});};
      },typeof data==='string'?data:JSON.stringify(data));
      await press('[data-preset-import]');
      await wait(()=>!document.querySelector('[data-preset-import]:disabled'),'file inspected');
      const warning=await run(()=>document.querySelector('[data-preset-status].preset-warning:not([hidden])')?.textContent);
      assert.match(warning ?? '',reason);
      assert.equal(await run(()=>!!document.querySelector('[data-preset-import-confirm]')),false);
      assert.deepEqual(await rows(),before);
    };
    const common={constant:true,comment:'灯塔',content:'晚八点开灯。'};
    const probability={useProbability:true,probability:0};
    const story={quilvori_story:{version:1,id:'bridge-pass',speaker:'值守员',reveal:'清点票根',alternative:'交班'},
      quilvori_story_enabled:true};
    for(const embedded of [false,true]){
      for(const [gate,reason] of [[probability,/第 1 条.*触发概率/],[story,/第 1 条.*剧情触发条件/]]){
        const row=embedded?{...common,id:'0',enabled:gate!==story,extensions:gate}:
          {...common,uid:0,disable:gate===story,...(gate===story?{extensions:gate}:gate)};
        await reject(embedded?{data:{character_book:{entries:[row]}}}:{entries:{0:row}},reason);
      }
    }
    await reject({entries:[{content:''},{content:'正常'},{content:'提示',selectiveLogic:4}]},/第 3 条.*世界书触发设置/);
    await reject('{"entries":{"9":{"content":"正常"},"1":{"content":"提示","selectiveLogic":4}}}',/第 2 条.*世界书触发设置/);
    await reject({prompts:[{marker:true},{identifier:0,content:'正常'},{identifier:1,content:'提示\0'}],
      prompt_order:[{character_id:100001,order:[{identifier:1},{identifier:0}]}]},/第 3 条.*正文/);
    // None of the rejected imports should replace the receipt from the alias form.
    await press(undo);await wait(()=>!document.querySelector('[data-preset-undo]'),'earlier save undone');
    assert.deepEqual(await rows(),before.slice(1));
    await closeLibrary();
    console.log('R02/R09 both gate types blocked before selection. Array, UID map and reordered prompt errors kept their source positions.');
  }

  async function reopenedBundle(){
    // Model the persisted state after adopting only the old status script.
    // Save the pending works to the shelf and reopen from the session list.
    const old=await run(async()=>{
      const lib=TAStore.emptyLibrary(),spec=TAStatusBuilder.createLivePreset('rpg',TAUI.t);
      const inputs={brief:'雾港手记',modules:['character','world','status']},virtual=structuredClone(lib);
      const plan=(kind,value)=>TACreativeBatch.plan(virtual,kind,{[kind]:value},{},{batchId:0,inputs});
      const card=plan('character',{name:'苏岚',description:'灯塔值守员。',first_mes:'雾散了。'});
      const book=plan('world',{name:'雾港',entries:[{comment:'码头',content:'日出启航。',keys:['海岸']}]});
      const status=plan('status',spec);
      const findRegex=TAStatusBuilder.legacyFindRegex(spec,TAUI.t);
      Object.assign(status.operations[0].value,{id:0,findRegex,runOnEdit:false});
      NIJANAI.commit(lib,status);
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await TAStudioDrafts.keep(card);await TAStudioDrafts.keep(book);
      await TACreationSessions.save(TACreationSessions.create({id:'legacy',title:inputs.brief,status:'draft_ready',
        boundWorks:{statusId:'0'},drafts:{...inputs,creationBatchId:'0',plans:[card,book,status]}}));
      return findRegex;
    });
    await open('studio');
    await run(()=>{
      window.nijanDesktop={
        stSyncInspect:async()=>({ok:true,user:'test',users:['test'],presets:[]}),
        stSyncPlan:async(_target,data)=>({ok:true,revision:'example',items:[
          ...data.files.map(f=>({key:f.path,path:f.path,state:'create'})),
          ...data.regex.map(s=>({key:'regex',path:'settings.json',kind:'regex',name:s.scriptName,state:'create'})),
        ]}),
        stSyncApply:async(_target,data,{selected})=>{
          const raw=TAStPack.cardData(data.files.find(f=>f.path.endsWith('.png')).bytes);
          window.installed={selected,global:data.regex,embedded:raw.data.extensions.regex_scripts};
          return {ok:true,count:selected.length};
        },
      };
      TAUI.renderStage();
    });
    await press('[data-session-open=legacy]');await ready('[data-adopt-bundle="0"]');
    const check=rows=>assert.deepEqual(rows.map(({id,findRegex,runOnEdit})=>[id,findRegex,runOnEdit]),[[0,old,false]]);
    const pack=JSON.parse((await download('[data-st-pack="0"]')).bytes.toString('utf8'));
    check(pack.regexScripts);
    check(TAPng.cardVariants(Buffer.from(pack.character.base64,'base64')).chara.data.extensions.regex_scripts);
    await press('[data-bundle-sync="0"]');await ready('[data-st-sync=path]');
    await input('[data-st-sync=path]','offline');await press('[data-st-sync=refresh]');await press('[data-st-sync=apply]');
    await ready('[data-st-sync=status][data-kind=success]');
    const installed=await run(()=>window.installed);
    assert.equal(installed.selected.length,3);check(installed.global);check(installed.embedded);
    await press('[data-st-sync=close]');await press('[data-adopt-bundle="0"]');await ready('[data-bundle-workshop]');
    const result=await run(async()=>{
      await NIJANStudio.flushPersist();
      const row=await TACreationSessions.get('legacy'),{library}=await TALibraryDB.readCommittedLibrary();
      return {status:row.status,bound:row.boundWorks.statusId,link:library.characters[0].statusBar.scriptId,scripts:library.regexScripts};
    });
    assert.deepEqual([result.status,result.bound,result.link],['adopted',0,0]);check(result.scripts);
    console.log('R03 reopened a saved old batch. Pack download, simulated native sync and adoption all retained script 0.');
  }

  async function upgrade(){
    await run(async()=>{
      const lib=TAStore.emptyLibrary(),spec=TAStatusBuilder.createLivePreset('rpg',TAUI.t);
      const legacy={...TAStatusBuilder.compileStatusBar(spec,TAUI.t).regexScript,id:0,
        findRegex:TAStatusBuilder.legacyFindRegex(spec,TAUI.t),runOnEdit:false};
      lib.regexScripts=[legacy];
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',first_mes:'雾港清晨。',
        statusBar:{version:1,spec,scriptId:'0',written:{}},
        stMetadata:{extensions:{regex_scripts:[{...legacy,id:'0'}]}}}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.cardView='edit';TAUI.state.sel.character='0';TAUI.go('characters');
    });
    const scripts=()=>run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary(),card=TAStore.byId(library.characters,'0');
      return [...library.regexScripts,...card.stMetadata.extensions.regex_scripts]
        .map(({id,findRegex,runOnEdit})=>({id,findRegex,runOnEdit}));
    });
    const before=await scripts();
    assert.deepEqual(before.map(s=>s.runOnEdit),[false,false]);
    assert.equal(await run(()=>Object.hasOwn(TAUI.state.lib.characters[0],'lockedFields')),false);
    await press('[data-sb-card-link]');await press('[data-sb-apply]');await ready('[data-sb-undo]');
    const upgraded=await scripts();
    assert.deepEqual(upgraded.map(s=>[s.id,s.runOnEdit]),[[0,true],['0',true]]);
    for(const row of upgraded)assert.notEqual(row.findRegex,before[0].findRegex);
    // Keep the same window and receipt while the editor materializes [].
    await go('characters');
    const lock='[data-field-lock=first_mes]';
    for(const state of [true,false]){
      await press(lock);await ready(lock+'[aria-pressed="'+state+'"]');await saved();
    }
    assert.deepEqual(await run(()=>TAUI.state.lib.characters[0].lockedFields),[]);
    await press('[data-sb-card-link]');await press('[data-sb-undo]');
    await wait(()=>!document.querySelector('[data-sb-undo]').disabled,'undo completed');
    assert.deepEqual(await scripts(),before);
    console.log('R04 the lock round trip allowed undo to restore both legacy patterns, switches and IDs.');
  }

  async function liveStatus(){
    await open('studio');
    const reply='到达雾港。\n<status>\n生命 [0..100] ： 40/100\n当前状态: 探索中\n</status>';
    await run(async reply=>{
      const lib=TAStore.emptyLibrary(),spec=TAStatusBuilder.createLivePreset('rpg',TAUI.t);
      spec.fields=[spec.fields[1],spec.fields[3]];
      const script={...TAStatusBuilder.compileStatusBar(spec,TAUI.t).regexScript,id:0};
      const regex={scriptName:'雾港',findRegex:'/(雾港)/g',replaceString:'<strong style="color:blue">$1</strong>'};
      NIJANAI.commit(lib,NIJANAI.proposal(lib,'create:regex',{regex}));
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'苏岚',first_mes:'准备出发。',
        statusBar:{version:1,spec,scriptId:0,written:{}},stMetadata:{extensions:{regex_scripts:[script]}}}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await NIJANModel.ready;
      NIJANModel.save({protocol:'chat',model:'fixture',baseUrl:'https://hotfix.invalid/v1',key:'offline'});
      await NIJANModel.flushCredentials();
      window.turns=[];
      window.fetch=async(url,init)=>{
        if(url!=='https://hotfix.invalid/v1/chat/completions')throw Error('Unexpected endpoint');
        turns.push(JSON.parse(init.body).messages);
        const chunk={choices:[{delta:{content:turns.length===1?reply:'继续向前。'},finish_reason:'stop'}]};
        return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
      };
      TAUI.renderStage();
    },reply);
    await press('[data-mode=playtest]');await choose('[data-playtest-pick=card]',0);
    const send=async(text,n)=>{
      await input('[data-playtest-input]',text);await press('[data-playtest-action=send]');
      await wait(n=>turns.length===n && !NIJANStudio.running() && !document.querySelector('[data-playtest-live]'),'offline turn '+n,n);
    };
    const rendered=value=>wait(value=>{
      const last=document.querySelector('.playtest-message:last-child');
      return last?.querySelector('[data-playtest-hits]')?.dataset.playtestHits==='1' &&
        last.querySelector('iframe.playtest-preview')?.srcdoc.includes('<progress value="'+value+'" max="100"');
    },'worker rendered '+value,value);
    await send('查看生命。',1);await rendered(40);
    assert.deepEqual(await run(()=>[document.querySelector('[data-status-number]').value,
      !!document.querySelector('[data-status-warning=missing_field]')]),['40',false]);
    await input('[data-status-number]','41');await press('[data-playtest-action=status-apply]');
    await rendered(41);
    const edited=await run(()=>JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session.messages.at(-1).content);
    assert.equal(edited,reply.replace(' ： 40',': 41'));
    await press('[data-playtest-regex-picker] > summary');await press('[data-playtest-regex]');
    await wait(()=>{
      const last=document.querySelector('.playtest-message:last-child');
      return last?.querySelector('[data-playtest-hits]')?.dataset.playtestHits==='2' &&
        last.querySelector('iframe.playtest-preview')?.srcdoc.includes('>雾港</strong>');
    },'AI strong markup on the latest assistant message');
    await send('继续探索。',2);
    const messages=await run(()=>turns[1].filter(row=>row.role==='assistant').map(row=>row.content));
    assert.equal(messages.at(-1),edited);
    assert.ok(!messages.includes(reply));
    console.log('R10/R11 strong rendered in playtest. The next request carried one corrected reading of 41 and no display markup.');
  }

  const inspect=async kind=>{
    await press('[data-'+kind+'-sync] [data-sync-open]');await ready('[data-sync-review]');
    return run(()=>document.querySelectorAll('[data-sync-kind]').length);
  };
  const verified=kind=>wait(kind=>document.querySelector('[data-'+kind+'-sync] [data-sync-status]')
    ?.textContent.includes(TAUI.t('sync.verified')),'verified '+kind,kind);

  async function dualPng(){
    await open('characters');
    const lake={id:0,scriptName:'Lake',findRegex:'/cold/g',replaceString:'clear',placement:[2],runOnEdit:false};
    const extra=version=>({...lake,id:version,scriptName:'潮汐 '+version,findRegex:'/潮汐/g'});
    const card=version=>({spec:'chara_card_v'+version,spec_version:version+'.0',data:{
      name:'苏岚',description:'雾港的灯塔。',x_plugin:{value:version},
      extensions:{vendor:{version},regex_scripts:[lake,extra(version)]}}});
    await run(async variants=>{
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      window.nijanDesktop={
        cardSyncQuickExport:async(name,extension,bytes)=>{
          window.pngFile={name:name+extension,target:'card-file',hash:await TAFileSync.digest(bytes),bytes};
          return structuredClone(pngFile);
        },
        cardSyncPick:async()=>{throw Error('Expected linked card');},
        cardSyncRead:async()=>structuredClone(pngFile),
      };
      TAUI.state.cardView='edit';TAUI.renderStage();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
      canvas.getContext('2d').fillRect(0,0,16,16);
      const png=new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer());
      const bytes=TAPng.writeCardVariants(png,variants),pick=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=pick;return new File([bytes],'苏岚.png',{type:'image/png'});};
    },{chara:card(2),ccv3:card(3)});
    await press('[data-act=import]');
    await wait(()=>document.querySelector('#char-form [data-field=description]')?.value==='雾港的灯塔。','imported V2/V3 card');
    const id=await run(()=>TAUI.state.sel.character);
    await go('regex');await press('#new-rx');await ready('#rx-body [data-field=scriptName]');
    for(const field of ['scriptName','findRegex','replaceString'])await input('#rx-body [data-field='+field+']',lake[field]);
    assert.ok(await run(()=>document.querySelector('#rx-body [data-field=runOnEdit]').checked && TAUI.flush()));
    await press('[data-regex-embed] > summary');await choose('[data-regex-card]',id);await press('[data-regex-embed-go]');
    await wait(()=>TAUI.state.lib.characters[0].stMetadata.extensions.regex_scripts[0].runOnEdit,'script embedded');
    await saved();await go('characters');
    const verify=(raw,version)=>{
      assert.equal(raw.spec,'chara_card_v'+version);
      const {extensions,x_plugin}=raw.data;
      assert.deepEqual(x_plugin,{value:version});
      assert.deepEqual(extensions.vendor,{version});
      const [changed,other]=extensions.regex_scripts;
      assert.equal(extensions.regex_scripts.length,2);
      assert.deepEqual([changed.id,changed.scriptName,changed.runOnEdit],[0,'Lake',true]);
      assert.deepEqual(other,extra(version));
    };
    const verifyPng=bytes=>{
      const {chara,ccv3}=TAPng.cardVariants(bytes);
      verify(chara,2);verify(ccv3,3);
    };
    await ready('[data-act=json]');
    verify(JSON.parse((await download('[data-act=json]')).bytes.toString('utf8')),3);
    verifyPng((await download('[data-act=png]')).bytes);
    await press('#st-bundle > summary');
    const pack=JSON.parse((await download('#st-bundle [data-st-pack]')).bytes.toString('utf8'));
    verifyPng(Buffer.from(pack.character.base64,'base64'));
    await press('[data-card-sync] [data-sync-quick-export]');await verified('card');
    verifyPng(Uint8Array.from(await run(()=>Array.from(pngFile.bytes))));
    assert.equal(await inspect('card'),0);await press('[data-act=no]');
    // An external divergence under the very same plugin key must still prompt.
    await run(async()=>{
      const {chara}=TAPng.cardVariants(pngFile.bytes);
      chara.data.x_plugin.value=9;
      pngFile.bytes=TAPng.writeCardVariants(pngFile.bytes,{chara});
      pngFile.hash=await TAFileSync.digest(pngFile.bytes);
    });
    await press('[data-card-sync] [data-sync-open]');await ready('[data-card-variants]');
    assert.match(await run(()=>document.querySelector('.card-variant-list').textContent),/x_plugin/);
    await press('[data-act=no]');
    console.log('R05/R07 JSON, both PNG chunks, the ST pack and the linked PNG kept the edit and edition metadata. No differences.');
  }

  async function stickerPack(){
    await open('lore');
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.stickerPacks=[{id:0,name:'A',stickers:[]},{id:1,name:'B',stickers:[]}];
      lib.worldBooks=[{id:0,name:'雾港',stickerPackId:'0',entries:[
        {...TAWorldEditor.createEntry(),id:0,stUid:0,comment:'灯塔',keys:['灯塔'],content:'东岸。'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.writes=0;
      window.nijanDesktop={
        worldSyncQuickExport:async(name,extension,bytes)=>{
          window.disk={name:name+extension,target:'world-file',hash:await TAFileSync.digest(bytes),
            document:JSON.parse(new TextDecoder().decode(bytes))};
          return structuredClone(disk);
        },
        worldSyncPick:async()=>{throw Error('Expected linked book');},
        worldSyncRead:async()=>structuredClone(disk),
        worldSyncWrite:async()=>{window.writes++;throw Error('Unexpected file write');},
      };
      Object.assign(TAUI.state.sel,{book:'0',entry:'0'});TAUI.renderStage();
    });
    const apply=async()=>{
      await press('[data-act=sync-apply]');
      await wait(()=>!document.querySelector('[data-sync-review]') &&
        document.querySelector('[data-world-sync] [data-sync-open]:enabled'),'sync finished');
    };
    await press('[data-world-sync] [data-sync-quick-export]');await verified('world');
    assert.equal(await run(()=>disk.document.stickerPack),'A');
    for(const [name,id] of [['B',1],['远岸',null],['A',0],[null,null]]){
      await run(async name=>{
        if(name===null)delete disk.document.stickerPack;else disk.document.stickerPack=name;
        disk.hash=await TAFileSync.jsonHash(disk.document);
      },name);
      assert.equal(await inspect('world'),1);
      await choose('[data-sync-kind=disk] [data-sync-choice]','disk');await apply();
      assert.equal(await inspect('world'),0);await apply();await verified('world');
      assert.deepEqual(await run(async()=>{
        const {library}=await TALibraryDB.readCommittedLibrary(),link=await TAWorldSyncSession.binding('0');
        return [library.worldBooks[0].stickerPackId,link.stickerPackId,link.base.stickerPack ?? null,disk.document.stickerPack ?? null,writes];
      }),[id,id===null?null:String(id),name,name,0]);
    }
    console.log('R06 accepted B, unmatched, zero ID and deletion. Each default recheck had zero differences and zero writes.');
  }

  await open('sections');
  await run(async()=>{
    TAI18n.save({lang:'zh',hideStarterGuide:true,motion:'off'});TAI18n.apply();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',system_prompt:'旧底稿'}];
    lib.worldBooks=[{id:'0',name:'雾港',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.renderStage();
  });
  try{
    await receipts();
    await aliases();
    await imports();
    await reopenedBundle();
    await upgrade();
    await liveStatus();
    await dualPng();
    await stickerPack();
    assert.deepEqual(external,[]);
  }catch(error){
    if(!win.isDestroyed())console.error(await run(()=>({
      page:TAUI.state.route,save:TAUI.state.save,toast:document.querySelector('#toasts')?.innerText.slice(-240),
      dialog:document.querySelector('#modal-root.show')?.innerText.slice(0,200),
      presets:document.querySelector('[data-preset-status]')?.textContent,
      sync:document.querySelector('[data-sync-status]')?.textContent,
      status:document.querySelector('[data-playtest-status]')?.innerText.slice(0,160),
    })).catch(()=>null));
    throw error;
  }
});
