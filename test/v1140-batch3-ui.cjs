'use strict';
// Real Electron, IndexedDB, history and rendering. Only the model response is synthetic.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const path=require('node:path');
const fs=require('node:fs/promises');
const suite=require('./desktop-fixture.cjs');
const {waitForWorkbench}=require('./desktop-readiness.cjs');

suite('v1140-batch3',async({win,open,run,wait,click,input,file,download})=>{
  const api=win.webContents.debugger,errors=[],external=[];
  win.webContents.on('console-message',({level,message})=>{if(level==='error')errors.push(message);});
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const remote=/^(?:https?|wss?|ftp):/i.test(url);
    if(remote)external.push(new URL(url).hostname);
    done({cancel:remote});
  });
  const visible=q=>wait(q=>!!document.querySelector(q)?.getClientRects().length,'visible '+q,q);
  const enabled=q=>wait(q=>{const el=document.querySelector(q);return !!el?.getClientRects().length &&
    el.matches(':enabled') && !el.closest('[inert]');},'enabled '+q,q);
  const go=page=>run(page=>TAUI.go(page),page);
  const choose=(q,value)=>run((q,value)=>{
    const el=document.querySelector(q);
    if(!el || el.matches(':disabled'))throw Error('Unavailable '+q);
    el.value=value;
    if(el.value!==value)throw Error('Missing '+q+' '+value);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,String(value));
  const expand=async q=>{
    await visible(q);
    if(!await run(q=>document.querySelector(q).open,q))await click(q+' > summary');
    await wait(q=>document.querySelector(q)?.open,'open '+q,q);
  };
  const lang=language=>run(language=>{TAI18n.save({lang:language});TAI18n.apply();TAUI.renderStage();},language);
  const reload=async page=>{
    const done=once(win.webContents,'did-finish-load');win.webContents.reload();await done;await waitForWorkbench(run,page);
  };
  const id=()=>run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
  const saved=()=>run(async()=>{
    const ok=await NIJANStudio.flushPersist();
    if(ok===false)throw Error('Session save failed');
    return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
  });
  const start=async kind=>{
    const before=await id();
    await click('[data-session-new="'+kind+'"]');
    await wait(old=>document.querySelector('.creation-sessions')?.dataset.sessionId!==old,'created '+kind,before);
    const row=await saved();assert.equal(row.kind,kind);return row.id;
  };
  const resume=async key=>{
    await enabled('[data-session-open="'+key+'"]');await click('[data-session-open="'+key+'"]');
    await wait(k=>document.querySelector('.creation-sessions')?.dataset.sessionId===k,'resume session',key);
  };
  const installModel=()=>run(async()=>{
    await NIJANModel.ready;
    window.sent=[];window.answers=[];window.unexpected=[];
    const localFetch=window.fetch.bind(window);
    window.fetch=async(url,options)=>{
      if(/^data:image\//i.test(url))return localFetch(url,options);
      if(url!=='https://fixture.invalid/v1/chat/completions' || !answers.length){
        unexpected.push(String(url));throw Error('Unexpected request');
      }
      const {model,messages}=JSON.parse(options.body),payload=messages[1].content;
      const data=JSON.parse(typeof payload==='string'?payload:payload.at(-1).text);
      sent.push({model,data,instruction:messages[0].content,images:Array.isArray(payload)?payload.filter(p=>p.type==='image_url').length:0});
      const result=answers.shift(),content=typeof result==='string'?result:JSON.stringify(result);
      return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
    };
  });
  const calls=()=>run(()=>sent.length);
  const send=async(q,...results)=>{
    const count=await calls();
    await run(values=>answers.push(...values),results);
    await enabled(q);await click(q);
    await wait(n=>sent.length===n && !NIJANStudio.running() && !answers.length,'provider reply '+q,count+results.length);
    assert.deepEqual(await run(()=>unexpected),[]);
    return run(()=>sent.at(-1));
  };
  const size=async width=>{
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:940,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
  };
  const shot=async name=>{
    const folder=process.env.QUILVORI_UI_ARTIFACTS;
    if(!folder)return;
    await run(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    await fs.writeFile(path.join(folder,name+'.png'),(await win.webContents.capturePage()).toPNG());
  };
  async function fits(label,extra=''){
    for(const width of [320,390,1440]){
      await size(width);
      const trouble=await run(async extra=>{
        await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const selectors='html,body,#stage,.creation-workspace,.creation-sessions,.session-body,.session-actions,.session-memory,'+
          '.session-item,.session-list,.creation-main,.ai-create,.ai-create-dialog,.ai-pair-panel,.pair-write-scope,.qv-protection,'+
          '.qv-lock-alert,.pair-advice,.ai-change,.brake-scan,.brake-diff,.greeting-list,.greeting-card,.greeting-head,'+
          '[data-avatar-actions],.vision-tool[open],.vision-finding,.is-vision-tools,.qv-card-bar-main,.qc-book-actions';
        return [...document.querySelectorAll(selectors+extra)].filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth)
          .map(e=>[e.id || e.className || e.nodeName,e.clientWidth,e.scrollWidth]);
      },extra);
      assert.deepEqual(trouble,[],label+' at '+width+'px '+JSON.stringify(trouble));
    }
  }
  const cardPage=key=>run(key=>{TAUI.state.cardView='edit';TAUI.state.sel.character=key;TAUI.go('characters');TAUI.renderStage();},key);
  const work=()=>run(()=>TAUI.state.lib.characters[0]);
  const preset='雾港图册';
  await open('index');api.attach('1.3');
  try{
    const {second,presetId}=await run(async title=>{
      TAI18n.save({lang:'zh',motion:'full',hideStarterGuide:false});TAI18n.apply();
      const lib=TAStore.emptyLibrary();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=160;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#667891';ctx.fillRect(0,0,160,160);
      ctx.fillStyle='#ede4c7';ctx.beginPath();ctx.arc(80,75,50,0,Math.PI*2);ctx.fill();
      lib.assets=[{id:0,kind:'avatar',name:'雾港.png',dataUrl:canvas.toDataURL(),mime:'image/png'}];
      const address='https://cdn.discordapp.com/attachments/123/456/'+('ab89'.repeat(225))+'/map.png';
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微',avatarAssetId:'0',description:'银灰色短发，蓝色外套。'+address,
        first_mes:address,personality:'性格清冷、克制、害羞，不喜亲近陌生人。',system_prompt:'林微沿着港湾收集地图。避免描写亲密细节。',
        alternate_greetings:['霜','岚','潮'].map(ch=>ch.repeat(3000)),embeddedBookId:'0'},
        {...TACharacterEditor.create(),id:'1',name:'苏岚',avatarAssetId:0,description:''}];
      lib.worldBooks=[{id:0,name:'雾港',description:'沿海城镇',entries:[
        {...TAWorldEditor.createEntry(),id:0,comment:'潮汐',content:'海图每月更新。保持全年龄。',keys:['海图']},
        {...TAWorldEditor.createEntry(),id:'1',comment:'灯塔',content:'灯塔在东岸。仅限清水。',locked:true}]}];
      const sample=TAAuthoringPresets.fromCard(lib.characters[0],'system_prompt');
      sample.name=title;lib.authoringPresets=[sample];
      lib.writingReferences=[{id:0,edition:'one',...TAWritingReferences.fromText('手写样张','薄雾中的港口，灯塔只在夜里亮起。','world')}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      Object.assign(TAUI.state.sel,{character:'0',book:'0',entry:'0'});
      await NIJANModel.ready;
      const config={protocol:'chat',model:'draft',key:'offline-sample',baseUrl:'https://fixture.invalid/v1'};
      NIJANModel.save(config);const active=NIJANModel.profiles().find(p=>p.active).id;
      NIJANModel.newProfile('批注模型（示例）');NIJANModel.save({...config,model:'revise'});
      const second=NIJANModel.profiles().find(p=>p.active).id;NIJANModel.selectProfile(active);await NIJANModel.flushCredentials();
      const key='realmweave-studio.v2';
      sessionStorage.removeItem(key);
      localStorage.setItem(key,JSON.stringify({mode:'edit',kind:'character',cardId:0,bookId:'',instruction:'记录雾港的雨季。',cardFields:['description']}));
      TAUI.go('studio');
      return {second,presetId:sample.id};
    },preset);
    await installModel();
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    await visible('[data-mode=pair][aria-selected=true]');
    assert.deepEqual(await run(()=>[!!document.querySelector('[data-mode=edit]'),document.querySelector('[data-pair-card]').value,
      document.querySelector('[data-pair-note]').value,JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).mode]),[false,'0','记录雾港的雨季。','pair']);
    const original=await start('character');
    await input('#ai-brief','写一位给雾港绘图的旅人。');
    assert.equal(await run(()=>!!document.querySelector('.session-memory,[data-digest],[data-creation-presets],[data-creation-preset]')),false);
    await expand('[data-writing-references]');await expand('[data-writing-document="0"]');
    await visible('[data-writing-part]');await click('[data-writing-part]');
    await choose('[data-writing-priority]','verbatim');
    await choose('[data-studio-request] [data-profile-id]',second);
    await click('[data-session-pin="'+original+'"]');
    await wait(k=>document.querySelector('[data-session-pin="'+k+'"]')?.getAttribute('aria-pressed')==='true','pin session',original);
    await click('[data-session-rename="'+original+'"]');await visible('[data-session-title]');
    await input('[data-session-title]','林微与雾港 · 示例');await click('#modal-root [data-act=yes]');
    await wait(k=>document.querySelector('[data-session-open="'+k+'"]')?.textContent.includes('林微与雾港'),'rename session',original);
    const bookSession=await start('character');
    await click('[data-module=world]');await click('[data-module=character]');
    assert.equal((await saved()).kind,'world');
    assert.deepEqual(await run(()=>[document.querySelector('#ai-brief').value,
      document.querySelector('[data-module=world]').checked,document.querySelector('[data-module=character]').checked]),['',true,false]);
    assert.equal((await saved()).memoryDigest.toneAndGenre,'');
    // Import the metadata of a legacy session while the other project is active.
    await run(async(id,preset)=>{
      const row=await TACreationSessions.get(id);
      Object.assign(row.memoryDigest,{toneAndGenre:'安静的海岸游记',lockedFacts:['灯塔在东岸','海图每月更新'],rejectedDirections:['不设时空跳跃']});
      await TACreationSessions.save({...row,presetIds:[preset]});
    },original,presetId);
    await input('#ai-brief','雾港的水文与灯塔。');
    await click('[data-blueprint-new]');await enabled('[data-bp-field=title]');
    await input('[data-bp-field=title]','雾港气象志');await click('[data-bp=close]');
    await wait(()=>!document.querySelector('dialog.world-blueprint'),'blueprint closed');
    assert.equal((await saved()).blueprint.title,'雾港气象志');
    await resume(original);
    const first=await saved();
    assert.deepEqual([first.title,first.brief,first.pinned,first.presetIds,first.modelProfileId,first.writingSelections[0].priority,first.blueprint],
      ['林微与雾港 · 示例','写一位给雾港绘图的旅人。',true,[presetId],second,'verbatim',null]);
    assert.deepEqual(first.memoryDigest.lockedFacts,['灯塔在东岸','海图每月更新']);
    assert.deepEqual(first.memoryDigest.rejectedDirections,['不设时空跳跃']);
    assert.equal(await run(()=>!!document.querySelector('.session-memory,[data-digest],[data-creation-presets]')),false);
    await fits('session and creation form');
    await run(()=>document.querySelector('.creation-main').scrollIntoView({block:'start'}));await shot('creation');
    await run(async()=>{
      const key='realmweave-studio.v2';await NIJANStudio.flushPersist();
      sessionStorage.removeItem(key);localStorage.removeItem(key);
    });
    await reload('studio');await installModel();
    await run(()=>TAWorldBlueprintPanel.setTestEnabled(true));
    assert.equal(await id(),original);
    assert.equal((await saved()).memoryDigest.toneAndGenre,'安静的海岸游记');
    await resume(bookSession);await click('[data-blueprint-new]');await enabled('[data-bp=restore]');await click('[data-bp=restore]');
    await visible('[data-bp-field=title]');assert.equal(await run(()=>document.querySelector('[data-bp-field=title]').value),'雾港气象志');
    await click('[data-bp=close]');await wait(()=>!document.querySelector('dialog.world-blueprint'),'restored blueprint closed');
    await resume(original);
    console.log('Legacy studio mode migration, separate card/book projects, custom memory, verbatim selection, presets, model, pin, rename and cold blueprint recovery passed.');
    const card='[data-create-module=character] ',currentDraft=()=>run(()=>TAStudioDrafts.pending().find(r=>r.plan.task==='create:character')?.plan);
    const draft=await send('#ai-create',{character:{name:'林微月',description:'沿岸写生。[[QV_PIN:1]]',personality:'耐心。',scenario:'码头。',first_mes:'你好。'}});
    assert.equal(draft.model,'revise');assert.match(draft.instruction,/sessionMemoryDigest/);
    assert.equal(draft.data.authoringPresets[0].name,preset);
    assert.equal(draft.data.sessionMemoryDigest.toneAndGenre,'安静的海岸游记');
    assert.equal(draft.data.writingReferences[0].priority,'verbatim');
    await enabled(card+'[data-edit-draft]');await click(card+'[data-edit-draft]');
    await input(card+'[data-inline-field=first_mes]','雨停了，一起去看灯塔吧。');
    await click(card+'[data-save-inline-draft]');
    await wait(()=>TAStudioDrafts.pending()[0]?.plan.operations[0].value.first_mes.includes('雨停了'),'inline edit');
    await click(card+'[data-lock-field=first_mes]');await visible(card+'[data-lock-field=first_mes][aria-pressed=true]');
    assert.ok(await run(()=>document.querySelector('[data-annotation=first_mes]').disabled));
    await input(card+'[data-annotation=personality]','多留意旁人的语气。');
    await input(card+'[data-annotation=scenario]','突出夜里的浓雾。');
    await input('#ai-creation-message','先记录沿岸潮位，稍后再发。');
    await resume(bookSession);assert.equal(await run(()=>document.querySelectorAll('[data-create-module]').length),0);
    const otherBefore=await saved(),draftId=(await currentDraft()).id;
    assert.equal(await run(k=>NIJANStudio.openDraft(k),draftId),true);
    assert.equal(await id(),original);
    assert.deepEqual(await run(k=>TACreationSessions.get(k),bookSession),otherBefore);
    assert.equal(await run(()=>document.querySelector('#ai-creation-message').value),'先记录沿岸潮位，稍后再发。');
    await input('#ai-creation-message','');
    await resume(bookSession);await resume(original);
    assert.equal(await run(()=>document.querySelector('[data-annotation=scenario]').value),'突出夜里的浓雾。');
    const draftMerge=await run(async(key,draftId)=>{
      const {state,library}=await TALibraryDB.workingState(true,false,{includeSessions:true});
      const local=structuredClone(state);local.creationSessions=[];
      TAStore.byId(local.drafts.map(d=>d.plan),draftId).operations[0].value.description='本机不同的版本。';
      const merged=TAWorkBackup.merge(local,state,library).state;
      const form=TAStore.byId(merged.creationSessions,key).drafts;
      const copy=TAStore.byId(merged.drafts.map(d=>d.plan),form.writingDraftId);
      return [merged.drafts.length,!TAStore.sameId(copy.id,draftId),TAStore.sameId(copy.batchId,form.creationBatchId),
        form.annotations[copy.id].map(n=>n.text),copy.operations[0].value.first_mes];
    },original,draftId);
    assert.deepEqual(draftMerge,[2,true,true,['多留意旁人的语气。','突出夜里的浓雾。'],'雨停了，一起去看灯塔吧。']);
    const target=(await currentDraft()).operations[0].value;
    const revision=await send(card+'[data-apply-annotations]',{changes:[{target:'character',id:target.id,fields:{personality:'善于倾听。',scenario:'浓雾中的码头。'}}]});
    assert.deepEqual(revision.data.targets[0].fields,['personality','scenario']);
    assert.match(revision.data.instruction,/多留意旁人.*\n.*突出夜里/);
    const revised=(await currentDraft()).operations[0].value;
    assert.deepEqual([revised.first_mes,revised.personality,revised.scenario],['雨停了，一起去看灯塔吧。','善于倾听。','浓雾中的码头。']);
    assert.equal((await saved()).status,'draft_ready');
    await click(card+'[data-apply]');await enabled('[data-continue-project]');
    const adopted=await saved();
    assert.equal(adopted.status,'adopted');assert.deepEqual(adopted.drafts,[]);
    assert.equal(adopted.boundWorks.characterId,target.id);assert.equal(adopted.writingSelections[0].priority,'verbatim');
    await cardPage(target.id);await enabled('[data-session-link]');
    const latest='新的正稿写了蓝色雨衣。';
    await input('[data-field=description]',latest);await run(async()=>{if(!await TAUI.flush())throw Error('editor save');});
    await click('[data-session-link]');await enabled('[data-continue-project]');
    await visible('[data-mode=create][aria-selected=true]');
    await click('[data-continue-project]');await enabled('[data-pair-note]');
    assert.equal(await id(),original);
    await input('[data-pair-note]','以新稿为准，补充扣子。');
    const suggestion=(target,id,field,quote,value)=>({title:'核对细节',advice:'对齐原稿。',sources:[{target,id,field,quote}],
      changes:[{target,id,field,value}]});
    const report=(...suggestions)=>({summary:'补充绘图细节。',suggestions});
    const response=await send('[data-pair-action=revise]',report(suggestion('character',target.id,'description',latest,'蓝色雨衣有木扣。')));
    assert.equal(response.data.book,null);assert.equal(response.data.card.description,latest);
    assert.equal(response.data.sessionMemoryDigest.lockedFacts[0],'灯塔在东岸');assert.equal(response.data.writingReferences[0].priority,'verbatim');
    await enabled('[data-apply-one]');
    await click('[data-mode=create]');await click('[data-mode=pair]');
    await resume(bookSession);await resume(original);
    assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),'以新稿为准，补充扣子。');
    const reviewMerge=await run(async(key,cardId)=>{
      const {state,library}=await TALibraryDB.workingState(true,false,{includeSessions:true});
      const map=new Map([['characters',new Map([[TAStore.idKey(cardId),'import-copy']])]]);
      const merged=TAWorkBackup.merge({drafts:[],versions:[],limits:[],records:[]},state,library,map).state;
      const session=TAStore.byId(merged.creationSessions,key),plan=session.messages.find(m=>m.kind==='pending').plans[0];
      return [session.boundWorks.characterId,plan.pair.cardId,plan.pair.sources[0].id,plan.operations[0].id,
        plan.result.suggestions[0].sources[0].id,plan.result.suggestions[0].changes[0].id];
    },original,target.id);
    assert.deepEqual(reviewMerge,Array(6).fill('import-copy'));
    await enabled('[data-apply-one]');await click('[data-apply-one]');
    await wait(k=>TAStore.byId(TAUI.state.lib.characters,k)?.description==='蓝色雨衣有木扣。','incremental adoption',target.id);
    const retained=await saved();assert.equal(retained.status,'adopted');assert.deepEqual(retained.drafts,[]);
    assert.ok(retained.messages.some(row=>row.text.includes('补充扣子')));
    await choose('[data-pair-card]','1');
    await input('[data-pair-note]','只核对苏岚的衣着。');
    const isolated=await send('[data-pair-action=revise]',{summary:'保留。',suggestions:[]});
    assert.equal(isolated.data.sessionMemoryDigest,undefined);
    assert.equal(isolated.data.writingReferences,undefined);
    assert.equal(isolated.data.authoringPresets,undefined);
    assert.notEqual(await id(),original);
    await go('home');await visible('[data-session-link="'+original+'"]');
    await click('[data-session-link="'+original+'"]');await enabled('[data-pair-action=revise]');
    assert.equal(await id(),original);
    console.log('Draft shelf isolation, inline edit, lock, two annotations, backup collision remaps, protected adoption, editor and collection links, isolated retargeting, current manuscript and incremental diff passed.');

    // Store two intentionally distinct digests so a source-card fallback is observable.
    await run(async()=>{
      for(const [id,tone] of [[0,'母卡单独保留'],['1','目的卡独有风格']]){
        await TACreationSessions.save(TACreationSessions.create({kind:'character',status:'adopted',title:'示例 '+id,
          boundWorks:{characterId:id},memoryDigest:{toneAndGenre:tone}}));
      }
    });
    await cardPage('1');
    assert.equal(await run(()=>!!document.querySelector('[data-act=editor-copilot],[data-open-presets]')),false);
    await run(()=>{TAEditorCopilotPanel.mount(document.querySelector('.toolbar'));});
    await click('.toolbar [data-act=editor-copilot]');await visible('[data-copilot-memory]');
    assert.equal(await run(()=>document.querySelector('[data-copilot-memory]').checked),false);
    await input('[data-copilot-instruction]','写出衣袖细节。');
    const advice={summary:'暂时保留。',suggestions:[]};
    const unmarked=await send('[data-copilot-action=revise]',advice);
    assert.equal(unmarked.data.sessionMemoryDigest,undefined);
    await enabled('[data-copilot-memory]');await click('[data-copilot-memory]');await visible('[data-copilot-digest]');
    const marked=await send('[data-copilot-action=revise]',advice);
    assert.equal(marked.data.sessionMemoryDigest.toneAndGenre,'目的卡独有风格');
    assert.doesNotMatch(JSON.stringify(marked.data),/母卡单独保留/);
    await enabled('[data-copilot-close]');await click('[data-copilot-close]');
    await run(()=>{TAAuthoringPresetsPanel.open({cardId:TAUI.state.sel.character});});
    await enabled('[data-preset-apply="'+presetId+'"]');await click('[data-preset-apply="'+presetId+'"]');
    await choose('[data-preset-card]',1);await choose('[data-preset-mode]','ai');
    assert.equal(await run(()=>document.querySelector('[data-preset-memory]').checked),false);
    await click('[data-preset-memory]');
    const adapted=await send('[data-preset-preview]','已整理完成。\n```json\n'+JSON.stringify({
      summary:'沿用地图线索。',adaptedContent:'苏岚检查沿海地图。',adaptedKeys:[],notes:''})+'\n```');
    await enabled('[data-preset-commit]');
    assert.equal(adapted.data.sessionMemoryDigest.toneAndGenre,'目的卡独有风格');
    assert.doesNotMatch(JSON.stringify(adapted.data),/母卡单独保留/);
    assert.match(adapted.instruction,/sessionMemoryDigest/);
    assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),'苏岚检查沿海地图。');
    await click('dialog[open] [data-preset-close]');await wait(()=>!document.querySelector('dialog.authoring-presets'),'closed adaptation');
    console.log('Explicit opt-in, destination-only digest for copilot and preset adaptation, and fenced JSON with an introductory sentence passed.');

    await go('studio');await start('pair-refine');
    const pickCard='[data-pair-card]',pickBook='[data-pair-book]',revise='[data-pair-action=revise]';
    await choose(pickBook,'0');
    const bookOnly=await send(revise,report(suggestion('entry','0','content','海图每月更新。','海图每月校准。')));
    assert.equal(bookOnly.data.card,null);assert.equal(bookOnly.data.book.id,0);
    await enabled('[data-apply-one]');await click('[data-apply-one]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].content==='海图每月校准。','book-only write');
    await click('#ai-undo');await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].content.includes('每月更新'),'book undo');
    assert.equal((await saved()).status,'draft_ready');
    await choose(pickCard,'0');
    await expand('[data-pair-scope]');await click('[data-pair-limit]');await click('[data-pair-field=description]');
    const proposed=suggestion('character',0,'description','银灰色短发','银灰短发，穿着蓝色外套。');
    const escaped=suggestion('entry',0,'content','海图每月更新。','未选中的改动。');
    const pair=await send(revise,report(proposed,escaped));
    assert.deepEqual([pair.data.card.id,pair.data.book.id,pair.data.book.entries.length],[0,0,2]);
    assert.deepEqual(pair.data.writeScope,{cardFields:['description'],entryIds:[],allowAddEntries:false});
    await visible('[data-pair-scope-skipped]');
    assert.equal(await run(()=>document.querySelectorAll('[data-operation]').length),1);
    await click('[data-pair-rewrite="0"]');await choose('[data-pair-rewrite-model="0"] [data-profile-id]',second);
    await input('[data-pair-rewrite-note="0"]','保留银灰色。');
    const rewritten=await send('[data-pair-rewrite-send="0"]',report(proposed));
    assert.equal(rewritten.model,'revise');assert.equal(rewritten.data.rewrite.index,0);
    assert.ok((await saved()).messages.some(row=>row.text.includes('保留银灰色')));
    await click('[data-discard]');await click('[data-pair-limit]');
    await expand('[data-pair-protection]');const lock='[data-pair-field-lock=description]';
    await enabled(lock);await click(lock);
    await wait(()=>TAUI.state.lib.characters[0].lockedFields?.includes('description'),'locked card field');
    await input('[data-pair-note]','修改角色描述。');
    const before=await calls();
    await click(revise);await visible('[data-pair-preflight]');assert.equal(await calls(),before);
    await send('[data-act=lock-reference]',report(proposed));await enabled('[data-unlock-rewrite]');
    assert.match(await run(()=>document.querySelector('[data-locked-skipped]').textContent),/只读锁|只读/);
    assert.ok((await work()).lockedFields.includes('description'));
    await fits('lock warning and scoped diff');
    await run(()=>document.querySelector('[data-locked-skipped]').scrollIntoView({block:'center'}));await shot('refine');
    const unlocked=await send('[data-unlock-rewrite]',report(proposed));
    assert.equal(unlocked.data.rewrite.changes[0].field,'description');
    assert.equal(unlocked.data.rewrite.changes.length,1);
    assert.equal((await work()).lockedFields.includes('description'),false);
    await enabled('[data-apply-one]');
    await click('[data-pair-entry-lock="0"]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].locked,'locked book entry');
    await input('[data-pair-note]','请核对潮汐条目。');await click(revise);await enabled('[data-act=lock-unlock]');
    await send('[data-act=lock-unlock]',advice);await wait(()=>!TAUI.state.lib.worldBooks[0].entries[0].locked,'unlock and send');
    const localCalls=await calls();
    await click('[data-brake-scan]');await visible('[data-brake-match]');
    const matches=()=>run(()=>document.querySelectorAll('[data-brake-match]').length);
    assert.equal(await matches(),3);assert.equal(await run(()=>document.querySelectorAll('[data-brake-skipped=locked]').length),1);
    await input('[data-brake-term]','收集地图');await click('[data-brake-add]');assert.equal(await matches(),4);
    await run(()=>TAUI.renderStage());await click('[data-brake-scan]');assert.equal(await matches(),4);
    await click('[data-brake-remove]');assert.equal(await matches(),3);
    await click('[data-brake-select-all]');await visible('[data-brake-preview] ins');
    assert.equal(await run(()=>document.querySelectorAll('[data-brake-preview] del').length),2);
    const texts=()=>run(()=>[TAUI.state.lib.characters[0].personality,TAUI.state.lib.characters[0].system_prompt,...TAUI.state.lib.worldBooks[0].entries.map(e=>e.content)]);
    const prior=await texts();
    await click('[data-brake-apply]');await enabled('[data-brake-undo]');
    assert.deepEqual(await texts(),[prior[0],'林微沿着港湾收集地图。','海图每月更新。',prior[3]]);
    await click('[data-brake-undo]');await wait(()=>TAUI.state.lib.characters[0].system_prompt.includes('避免描写亲密细节'),'undo cleanup');
    assert.deepEqual(await texts(),prior);assert.equal(await calls(),localCalls);
    console.log('Single card, single book, joint edits, local scope, rewrite model, both preflight choices, locked skips, local phrases, atomic cleanup and undo passed.');
    // Check the live class on a real switch. Emulation must override even a
    // workstation whose OS has opted out of motion.
    await resume(bookSession);await visible('.creation-main.session-enter');await visible('.session-item.is-current');
    const motion=async (media,mode)=>{
      await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:media}]});
      return run(mode=>{
        TAI18n.save({motion:mode});TAI18n.apply();
        const main=getComputedStyle(document.querySelector('.creation-main'));
        return {name:main.animationName,duration:parseFloat(main.animationDuration),
          indicator:getComputedStyle(document.querySelector('.session-item.is-current'),'::before').animationName};
      },mode);
    };
    const full=await motion('no-preference','full'),gentle=await motion('no-preference','gentle');
    assert.deepEqual(full,{name:'qv-session-enter',duration:0.18,indicator:'qv-session-indicator'});
    assert.equal(gentle.name,full.name);assert.ok(gentle.duration>full.duration);
    for(const [media,mode] of [['no-preference','off'],['reduce','full'],['reduce','gentle'],['reduce','off']]){
      const m=await motion(media,mode);assert.equal(m.name,'none');assert.equal(m.indicator,'none');
    }
    await motion('no-preference','full');
    const captions=[];
    for(const code of ['zh','en','ja','ru','ko','th']){
      await lang(code);
      const caption=await run(()=>[document.querySelector('[data-shell=image-studio]').title,
        document.querySelector('.creation-sessions > summary').textContent,
        document.querySelector('[data-mode=pair]').textContent]);
      assert.equal(caption.length,3);
      for(const label of caption)assert.ok(label.trim() && !label.includes('pair.'));
      captions.push(caption);
    }
    for(let i=0;i<3;i++)assert.equal(new Set(captions.map(row=>row[i])).size,6);
    await lang('ru');await fits('Russian history and creation');
    await cardPage(0);await click('[data-fold=greetings] > .fold-name');
    await visible('#greetings .greeting-card textarea');await fits('Russian long alternate greetings',',#char-preview .bubble,#char-preview .clamp');
    for(const width of [320,390,1440]){
      await size(width);
      const layout=await run(async()=>{
        await document.fonts.ready;
        const list=document.querySelector('#greetings');
        const cards=[...list.querySelectorAll('.greeting-card')],els=cards.map(card=>card.getBoundingClientRect());
        const metrics=[...document.querySelectorAll('#char-preview .clamp,#char-preview .bubble')].map(el=>
          [el.textContent.includes('https://cdn.discordapp.com/'),el.clientWidth>0,el.scrollWidth<=el.clientWidth,getComputedStyle(el).overflowWrap]);
        const inside=(card,selector)=>{
          const node=card.querySelector(selector),box=node.getBoundingClientRect(),rect=card.getBoundingClientRect();
          return !!node.textContent && box.width>0 && box.height>0 && box.left>=rect.left-1 && box.right<=rect.right+1 &&
            box.top>=rect.top-1 && box.bottom<=rect.bottom+1 && node.scrollWidth<=node.clientWidth && node.scrollHeight<=node.clientHeight;
        };
        return {count:cards.length,vertical:getComputedStyle(list).flexDirection==='column' && els.every((r,i)=>!i || r.top-els[i-1].bottom>=11),
          intact:cards.every(card=>card.querySelector('textarea').value.length===3000 &&
            card.querySelector('textarea').hasAttribute('data-no-translate') &&
            inside(card,'button[data-drop-greet]') && inside(card,'.len') && /3[\s,.\u00a0\u202f]?000/.test(card.querySelector('.len').textContent)),
          metrics};
      });
      assert.deepEqual(layout,{count:3,vertical:true,intact:true,metrics:Array(2).fill([true,true,true,'anywhere'])},'greetings and URLs '+width+' '+JSON.stringify(layout));
    }
    await run(()=>document.querySelector('#greetings').scrollIntoView({block:'start'}));await shot('greetings');
    await lang('zh');
    console.log('Six interface languages, 320/390/1440px, two long Discord URLs, three 3,000-character greetings and CDP full/gentle/off/reduce passed.');

    const closeImages=async()=>{await enabled('[data-is=close]');await click('[data-is=close]');
      await wait(()=>!document.querySelector('dialog.image-studio[open]'),'closed image studio');};
    const images=async selector=>{
      await enabled(selector);await click(selector);await enabled('[data-is=vision-prompt]');
      await wait(()=>!document.querySelector('[data-is=body]').inert,'ready image studio');
    };
    const x=key=>'dialog[data-vision][open] [data-x="'+key+'"]';
    const closed=()=>wait(()=>!document.querySelector('dialog[data-vision]'),'closed and disposed vision preview');
    const analyze=async(kind,result)=>{
      await visible('dialog[data-vision="'+kind+'"][open]');
      await enabled('dialog[data-vision][open] [data-profile-id]');
      await choose('dialog[data-vision][open] [data-profile-id]',second);
      const request=await send(x('run'),result);
      await visible(x('review'));assert.equal(request.model,'revise');assert.equal(request.images,1);
      return request;
    };
    const appearance={summary:'旅行装束',appearanceText:'苏岚披着浅青色斗篷，袖口绣着潮纹。',tags:['斗篷','潮纹']};
    const consistency={summary:'需要核对外套颜色。',findings:[
      {dimension:'发色',cardText:'银灰色短发',imageObservation:'银灰色',status:'match',suggestion:''},
      {dimension:'衣着',cardText:'蓝色外套',imageObservation:'浅青斗篷',status:'conflict',suggestion:'核对衣着'},
      {dimension:'发型',cardText:'短发',imageObservation:'头部遮挡',status:'missing_in_image',suggestion:'暂留原文'}]};
    assert.equal(await run(()=>document.querySelector('[data-nav=themes]').nextElementSibling.dataset.shell),'image-studio');
    await images('[data-shell=image-studio]');assert.equal(await run(()=>TAUI.state.route),'characters');await closeImages();
    await go('home');await expand('[data-starter-guide]');await images('[data-collection-image]');
    await fits('image entry from collection',',.image-studio,.is-scroll');await closeImages();
    await go('lore');await images('#stage [data-act=image-studio]');await closeImages();
    await cardPage(0);assert.equal(await run(()=>!!document.querySelector('.toolbar [data-act=vision-card]')),false);
    await click('[data-avatar-actions] [data-act=image-expressions]');await enabled('[data-ix=close]');await click('[data-ix=close]');
    await images('[data-avatar-actions] [data-act=image-studio]');
    await click('[data-is=vision-prompt]');
    const prompts={positivePrompt:'silver hair, blue coat, harbor',negativePrompt:'blur',styleNotes:'明暗对比',appearanceAnchors:['短发']};
    const reverse=await analyze('prompt',prompts);assert.deepEqual(reverse.data,{engine:'NovelAI',promptStyle:'novelai_tags'});
    await click(x('apply'));await closed();
    assert.deepEqual(await run(()=>['prompt','negativePrompt'].map(k=>document.querySelector('[data-is="'+k+'"]').value)),[prompts.positivePrompt,prompts.negativePrompt]);
    await click('[data-is=vision-consistency]');await analyze('consistency',consistency);
    await click(x('redraw'));await closed();
    assert.match(await run(()=>document.querySelector('[data-is=prompt]').value),/蓝色外套/);await closeImages();
    await click('[data-act=vision-consistency]');await analyze('consistency',consistency);
    assert.equal(await run(()=>document.querySelectorAll('.vision-finding:not([data-status=match])').length),2);
    await fits('visual comparison',',dialog.vision-tool pre,dialog.vision-tool button');await shot('consistency');
    await click(x('pair'));await closed();await enabled('[data-pair-note]');
    assert.deepEqual(await run(()=>[document.querySelector('[data-pair-card]').value,
      document.querySelector('[data-pair-note]').value.includes('浅青斗篷')]),['0',true]);
    await cardPage(1);
    if(!await run(()=>document.querySelector('[data-fold=description] > button').getAttribute('aria-expanded')==='true'))
      await click('[data-fold=description] > button');
    await visible('[data-act=vision-appearance]');await click('[data-act=vision-appearance]');
    await analyze('appearance',appearance);await click(x('apply'));await closed();
    assert.deepEqual(await run(async()=>[TAUI.state.lib.characters[1].description,(await TAHistory.list('characters','1'))[0].value.description]),
      [appearance.appearanceText,'']);
    await go('studio');await start('character');await expand('[data-writing-references]');await enabled('[data-writing-appearance]');
    await run(()=>{
      const png=TAUI.state.lib.assets[0].dataUrl;
      const bytes=Uint8Array.from(atob(png.split(',')[1]),ch=>ch.charCodeAt(0)),prior=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=prior;return new File([bytes],'雾港.png',{type:'image/png'});};
    });
    await click('[data-writing-appearance]');await click(x('file'));await analyze('appearance',appearance);
    await fits('appearance reference',',dialog.vision-tool pre,dialog.vision-tool button');await shot('appearance');
    await click(x('verbatim'));await click(x('save-reference'));await closed();
    const doc=await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.writingReferences.find(r=>r.category==='appearance'));
    assert.deepEqual([doc.body,doc.priority,doc.targetSlot],[appearance.appearanceText,'verbatim','card:description']);
    const selected=(await saved()).writingSelections[0];
    assert.deepEqual([selected.id,selected.priority],[doc.id,'verbatim']);
    assert.deepEqual(await run(()=>[NIJANModel.load().model,
      document.querySelector('[data-studio-request] [data-profile-id]').value]),['draft','']);
    console.log('Navigation and all image entries, profile selection, reverse prompt, consistency links, appearance archive, pin and card snapshot passed.');

    // Keep an entire conversation locally but only a bounded recent tail on
    // the wire. The same work ID must still resolve after bundle adoption.
    const kit=await id();
    await input('#ai-brief','为苏岚写一份海港档案。');await click('[data-module=world]');
    for(let i=1;i<=9;i++){
      await input('#ai-creation-message','第 '+i+' 条航路记录。');
      const reply=await send('#ai-discuss',{reply:'航路 '+i+' 已核对。'});
      assert.ok(reply.data.history.length<=16);
    }
    const fullLog=(await saved()).messages;
    assert.equal(fullLog.length,18);assert.equal(fullLog[0].text,'第 1 条航路记录。');
    await resume(bookSession);await resume(kit);assert.deepEqual((await saved()).messages,fullLog);
    await send('#ai-create',{character:{name:'苏岚（示例）',description:'潮汐观测员。[[QV_PIN:1]]',first_mes:'有风。'},
      world:{name:'东岸手册',entries:[{comment:'北码头',keys:['北码头'],content:'入夜后停航。'}]}});
    await enabled('[data-adopt-bundle]');await click('[data-adopt-bundle]');await enabled('[data-continue-project]');
    const both=await saved();
    assert.equal(both.status,'adopted');assert.deepEqual(both.drafts,[]);
    assert.ok(await run(b=>TAStore.sameId(TAStore.byId(TAUI.state.lib.characters,b.characterId).embeddedBookId,b.bookId) &&
      TAStore.byId(TAUI.state.lib.worldBooks,b.bookId).entries[0].comment==='北码头',both.boundWorks));
    await click('[data-continue-project]');await enabled(revise);
    const pinned=await send(revise,report(suggestion('character',both.boundWorks.characterId,'description','潮汐观测员。','海岸观测员。[[QV_PIN:1]]')));
    assert.equal(pinned.data.book.id,both.boundWorks.bookId);
    assert.match(pinned.data.card.description,/\[\[QV_PIN:1\]\]/);
    assert.ok(!pinned.data.card.description.includes(appearance.appearanceText));
    await enabled('[data-apply-one]');await click('[data-apply-one]');
    await wait(k=>TAStore.byId(TAUI.state.lib.characters,k).description.startsWith('海岸观测员。'),'adopt pinned edit',both.boundWorks.characterId);
    assert.equal(await run(k=>TAStore.byId(TAUI.state.lib.characters,k).description,both.boundWorks.characterId),'海岸观测员。'+appearance.appearanceText);
    await run(k=>{TAUI.state.sel.book=k;TAUI.go('lore');},both.boundWorks.bookId);
    await enabled('[data-session-link="'+kit+'"]');await click('[data-session-link="'+kit+'"]');
    await wait(k=>document.querySelector('.creation-sessions')?.dataset.sessionId===k,'world editor to source session',kit);
    assert.equal(await run(()=>document.querySelector('[data-pair-book]').value),String(both.boundWorks.bookId));
    const check=await run(async k=>{
      const db=TALibraryDB.database(),tx=db.transaction('creationSessions'),table=tx.objectStore('creationSessions');
      const info=[db.version,table.keyPath,Array.from(table.indexNames)];
      const prior=await TACreationSessions.get(k);
      await TACreationSessions.save({...prior,title:'雾港的新记录'});
      try{await TACreationSessions.save({...prior,title:'已过期的本地记录'});return null;}
      catch(error){return [...info,error.code,(await TACreationSessions.get(k)).title];}
    },bookSession);
    assert.deepEqual(check,[7,'id',['kind','status','updatedAt'],'session-conflict','雾港的新记录']);
    console.log('18-message conversation, version 7 indexes, stale writer, bundle adoption, protected inline text and live world-editor return passed.');
    await go('backup');
    const packet=async()=>JSON.parse((await download('#save-backup')).bytes.toString('utf8'));
    const ordinary=await packet();
    assert.equal(ordinary.backupVersion,2);assert.equal(Object.hasOwn(ordinary.workState,'creationSessions'),false);
    await click('[data-backup-sessions]');const complete=await packet();
    const stored=complete.workState.creationSessions;
    assert.ok(stored.find(r=>r.id===original).memoryDigest.lockedFacts.includes('灯塔在东岸'));
    assert.doesNotMatch(JSON.stringify(stored),/data:image\/|offline-sample/);
    assert.ok(complete.library.assets[0].dataUrl.startsWith('data:image/'));
    const rehearsal=await run(async json=>TABackupRehearsal.run(new File([JSON.stringify(json)],'sample.json')) ,complete);
    assert.deepEqual(rehearsal.verification.differences,[]);assert.equal(rehearsal.verification.checked.creationSessions,stored.length);
    await go('studio');await choose('[data-session-filter]','adopted');await input('[data-session-search]','林微与雾港');
    await enabled('[data-session-delete="'+original+'"]');await click('[data-session-delete="'+original+'"]');
    await enabled('#modal-root [data-act=yes]');await click('#modal-root [data-act=yes]');
    await wait(async k=>!await TACreationSessions.get(k),'single session deletion',original);
    assert.equal(await run(k=>TAStore.byId(TAUI.state.lib.characters,k).description,target.id),'蓝色雨衣有木扣。');
    await input('[data-session-search]','');await choose('[data-session-filter]','all');
    await go('backup');await file(complete);await click('#load-backup');await visible('[data-restore-sessions]');
    assert.equal(await run(()=>document.querySelector('[data-restore-sessions]').checked),false);
    await click('[data-restore-sessions]');await click('#modal-root [data-act=replace]');
    await wait(async k=>!document.querySelector('#app').inert && (await TACreationSessions.get(k))?.title==='林微与雾港 · 示例','restore session',original);
    await wait(()=>!!document.querySelector('[data-restore-verification]'),'readback available');
    assert.equal(await run(async k=>(await TACreationSessions.findByWork('character',k))?.id,target.id),original);
    await go('studio');await enabled('[data-session-clear]');await click('[data-session-clear]');await enabled('#modal-root [data-act=yes]');
    await click('#modal-root [data-act=yes]');
    await wait(async()=>!(await TACreationSessions.list()).some(row=>row.status==='adopted'),'archived sessions cleared');
    assert.deepEqual(await run(async(k,b)=>[!!TAStore.byId(TAUI.state.lib.characters,k),!!TAStore.byId(TAUI.state.lib.worldBooks,'0'),
      (await TACreationSessions.get(b)).blueprint.title],target.id,bookSession),[true,true,'雾港气象志']);
    assert.deepEqual(await run(()=>unexpected),[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('Optional version-two session export, rehearsal, restore, deletion and archive cleanup passed. 0 console errors and 0 external requests.');
  }catch(error){
    if(win.isDestroyed())throw error;
    console.error(await run(()=>({
      route:TAUI.state.route,stage:document.querySelector('#ai-status')?.textContent,
      session:document.querySelector('.creation-sessions')?.dataset.sessionId,
      model:NIJANModel.history().at(-1)?.error,pending:window.answers?.length,calls:window.sent?.length,
      toast:document.querySelector('#toasts')?.innerText?.slice(-350),
      alert:document.querySelector('dialog[open] [role=alert]:not([hidden])')?.textContent,
      dialog:document.querySelector('dialog[data-vision][open] [data-x=status]')?.textContent,
      modal:document.querySelector('#modal-root.show')?.innerText?.slice(0,300),
    })));
    await shot('error');throw error;
  }finally{
    if(api.isAttached())api.detach();
  }
});
