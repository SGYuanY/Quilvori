/* Delivery reviews the bound library works. Adopted plans are only history. */
(function(root){
  'use strict';
  const store=()=>root.TAStore,core=()=>root.TAFirstCard;
  const missing='目标已不存在，请重新选择。';
  const incomplete='开场为空，请先补全。';
  const changed='作品已有新修改，建议重新导出。';
  const lostLocation='原地点条目已从库中删除。另存首卡副本需要保留两处原地点条目。仍可导出当前库稿。';
  const works=(s,lib)=>root.TACreationSessions.currentWorks({...s.project,writingSelections:s.writingSelections},lib);
  const greetingsOf=card=>[card.first_mes,...card.alternate_greetings ?? []];
  const filled=text=>typeof text==='string' && !!text.trim();
  const complete=texts=>texts.length>=2 && texts.every(filled);
  const hasLocations=(state,book)=>state.brief.locations.every(place=>!!store().byId(book.entries,place.entryId));

  // Slot identity follows the position in the exported card. A removed
  // alternate must not leave a quote pointing outside the portable state.
  function alignOpenings(next,texts){
    const prior=next.openings;
    next.openings=texts.map((text,i)=>{
      const opening=prior[i] ?? {id:store().uid('opening'),slot:'alternate_greetings['+(i-1)+']',
        label:root.TAUI.t('first.extraOpening',{number:i+1})};
      return {...opening,revision:core().revision(text)};
    });
    if(texts.length<prior.length){
      const removed=new Set(prior.slice(texts.length).map(o=>o.slot));
      next.lockedQuotes=next.lockedQuotes.filter(q=>!removed.has(q.slot));
    }
  }

  function copyPlan(kind,rows,source,creationInput){
    const value=structuredClone(source);
    const base=root.TAUI.t('first.copyName',{name:source.name});
    const names=new Set(rows.map(item=>item.name));
    value.name=base;
    for(let n=2;names.has(value.name);n++)value.name=base+' '+n;
    const actor=kind==='character';
    if(actor){
      // The new pair is linked on adoption, never to the old book or HUD.
      delete value.embeddedBookId;
      delete value.statusBar;
      delete value.folderTextHash;
      delete value.folderPortraitHash;
      delete value.folderAvatarPending;
      if(value.source)delete value.source.embeddedBookId;
    }else{
      for(const entry of value.entries){
        const owner=entry.workSource;
        if(owner?.statusBar!==true)continue;
        delete owner.statusBar;
        delete owner.characterId;
        delete owner.bookId;
        if(!Object.keys(owner).length)delete entry.workSource;
      }
    }
    const operation={kind:'add',path:[actor?'characters':'worldBooks'],label:value.name,value};
    const plan={task:'create:'+kind,request:creationInput.brief,creationInput:structuredClone(creationInput),operations:[operation]};
    if(value.lockedFields)plan.lockedFields=value.lockedFields.slice();
    if(!actor)plan.lockedEntryIds=value.entries.filter(entry=>entry.locked).map(entry=>entry.id);
    plan.result=root.NIJANCreation.draftResult(plan);
    return plan;
  }
  function copy(s,lib){
    const state=s.project?.firstCard;
    if(!state?.delivery.adopted)throw Error(missing);
    const {card,book}=works(s,lib);
    if(!card || !book)throw Error(missing);
    const texts=greetingsOf(card);
    if(!complete(texts))throw Error(incomplete);
    if(!hasLocations(state,book))throw Error(lostLocation);

    const firstCard=core().detach(state,false);
    alignOpenings(firstCard,texts);
    const values=new Map(['description','personality','scenario'].map(key=>[key,card[key]]));
    firstCard.openings.forEach(({slot},i)=>values.set(slot,texts[i]));
    firstCard.brief.locations.forEach(({entryId},i)=>{
      values.set('entries['+i+'].content',store().byId(book.entries,entryId).content);
    });
    firstCard.lockedQuotes=firstCard.lockedQuotes.filter(q=>values.get(q.slot)?.includes(q.text));
    firstCard.budget={maxRequests:3,usedRequests:0,outcomeUnknown:false};
    const creationInput={brief:s.brief,modules:['character','world'],
      questions:firstCard.clarifications.map(q=>q.question),
      answers:firstCard.clarifications.map(q=>({question:q.question,answer:q.skipped?q.recommendation:q.answer}))};
    const plans=[copyPlan('character',lib.characters,card,creationInput),copyPlan('world',lib.worldBooks,book,creationInput)];
    const copied=core().saveAs(lib,{firstCard,plans});
    core().verifyDraft(copied.firstCard,copied.plans);
    return copied;
  }

  async function download(kind,lib,{card,book}){
    const ui=root.TAUI,editor=root.TACharacterEditor;
    if(kind==='png')return editor.exportPng(card,book,{waitForSave:true});
    const world=kind==='world',item=world?book:card;
    const transaction=root.TASystemMessagePanel?.beginExport({kind:world?'book':'character',id:item.id,name:item.name});
    const options={transaction,waitForSave:true};
    if(world || kind==='json'){
      const doc=world?root.TAFormats.bookToWorldInfo(book):root.TAFormats.characterToCard(card,book);
      return ui.downloadJson(ui.safeName(item.name)+'.json',doc,options);
    }
    const bundle=root.TAStBundle,name=bundle.portableStem(card.name,'character');
    const records=bundle.plan(lib,card,book,{name,worldFile:true,packs:[],expressions:[],quickReplies:[],regexScripts:[],promptPresets:[]});
    const files=await bundle.materialize(records,editor.makeCardPng);
    if(kind==='zip')return ui.downloadBlob(name+'.zip',bundle.zip(files),options);
    return root.TAStPack.download(name,{files,regex:[],presets:[]},{transaction});
  }

  function progress(host,state,{node,tr}){
    const list=node('ul','','qv-first-progress');
    for(const [key,label] of [['generated','已生成'],['adopted','已入库'],['exported','已导出'],['stVerified','已在 ST 验证']]){
      const done=state.delivery[key],li=node('li',(done?'✓ ':'○ ')+tr(label));
      li.dataset.firstMilestone=key;li.dataset.done=String(done);
      li.setAttribute('aria-label',tr(label)+' · '+tr(done?'已完成':'未完成'));
      list.append(li);
    }
    host.append(list);
  }

  function mount(host,s,h,view,{node,original,bar,button,fold,tr,act,check,openingLabel},live,actions){
    const state=s.project.firstCard;
    const reviewed=structuredClone({card:live.card,book:live.book});
    const {card,book}=reviewed,texts=greetingsOf(card);
    const ready=complete(texts),canCopy=hasLocations(state,book),modified=core().openingsChanged(state,card);
    const desktop=!!root.nijanDesktop?.waitForBundleDownload;

    async function fresh(stamp){
      await view.fresh(stamp);
      const current=works(s,h.lib());
      check(state===s.project.firstCard && store().sameValue(reviewed,{card:current.card,book:current.book}),changed);
    }
    async function save(next,stamp){
      await fresh(stamp);
      s.project.firstCard=core().normalize(next);
      try{
        check(await h.persist()!==false,'创作会话已在别处更新，请重新打开。','session-conflict');
      }catch(error){
        s.project.firstCard=state;
        if(h.data()===s)h.saveSession(s);
        throw error;
      }
    }
    async function deliver(kind){
      const stamp=view.fingerprint();
      check(kind==='world' || ready,incomplete);
      await fresh(stamp);
      await download(kind,h.lib(),reviewed);
      if(!desktop){
        const choice=await root.TAUI.ask({title:tr('确认下载结果'),body:tr('请检查浏览器下载记录。文件已保存后再确认。'),
          actions:[{id:'cancel',label:tr('取消')},{id:'first-saved',label:tr('文件已保存'),kind:'btn-primary'}]});
        if(choice!=='first-saved')return;
      }
      // Saving only World Info says nothing about the card or its greetings.
      if(kind==='world')return;
      const next=structuredClone(state);
      alignOpenings(next,texts);
      next.step='delivery';
      next.delivery.exported=true;
      if(modified)next.delivery.stVerified=false;
      await save(next,stamp);
    }

    button(actions,'去沙盒试聊','playtest',async()=>{
      await save({...state,step:'playtest'},view.fingerprint());
      root.NIJANStudio.openPlaytest({kind:'character',id:card.id});
    });
    root.TAChatPresetPanel?.mountWorkPresetControl?.(actions,{kind:'character',id:card.id});
    button(actions,'基于当前库稿另存新副本继续改稿','copy',view.copy).disabled=!ready || !canCopy;
    if(!canCopy){
      const note=node('p',tr(lostLocation),'help');
      note.dataset.firstMissingLocation='';actions.after(note);
    }
    const panel=node('section','','paper stack qv-first-delivery');
    panel.dataset.firstDelivery='';
    panel.append(node('h3',tr('交付与导出')));
    const pair=node('div','','qv-first-pair');
    function checklist(label,item,note){
      const group=node('div'),title=bar(group);
      title.append(node('strong',tr(label)),original('b',item.name),node('small',note));
      pair.append(group);
      return group;
    }
    const portrait=store().idKey(card.avatarAssetId)!==undefined;
    const actor=checklist('角色卡',card,tr(portrait?'使用角色封面':'使用默认印章'));
    const world=checklist('内嵌世界书',book,tr('first.enabled',{count:book.entries.filter(e=>e.enabled!==false).length}));
    for(let i=0;i<Math.max(2,texts.length);i++){
      const line=bar(actor);
      line.append(node('span',tr(openingLabel(i))),node('small',tr(filled(texts[i])?'已填写':incomplete)));
      button(line,'修改这里','edit-opening-'+i,()=>root.TASearch.open({kind:'character',id:card.id,
        field:i?'alternate_greetings':'first_mes',...(i?{index:i-1}:{})}));
    }
    state.brief.locations.forEach((place,i)=>{
      const line=bar(world),entry=store().byId(book.entries,place.entryId);
      const {hits}=core().keywordPreview(entry ?? {},texts[i] ?? '');
      line.dataset.firstHit=String(!!hits.length);
      const status=entry?.enabled===false?'此条目已停用。':hits.length?'命中关键词':'请复查条目与对应开场的关键词。';
      const title=entry?.comment || place.name;
      line.append(original('span',title),node('small',tr(entry?status:'原地点条目已删除。')));
      if(hits.length && hits.join(' / ')!==title)line.append(original('small',hits.join(' / ')));
      button(line,entry?'修改这里':'打开世界书','edit-place-'+i,()=>root.TASearch.open(entry?
        {kind:'entry',parentId:book.id,id:entry.id,field:'content'}:{kind:'book',id:book.id,field:'name'}));
    });
    panel.append(pair);
    if(modified){
      const note=node('p',tr(changed),'banner');
      note.dataset.firstModified='';panel.append(note);
    }
    button(bar(panel),'导出嵌入世界书的 PNG','png',()=>deliver('png'),true).disabled=!ready;
    if(!ready){
      const note=node('p',tr('请至少填写两段开场，并补全所有空白开场，再导出角色卡或另存副本。'),'help');
      note.dataset.firstIncomplete='';panel.append(note);
    }
    const extras=fold('其他导出方式'),more=bar(extras);
    for(const [kind,label] of [['json','导出角色卡 JSON（含世界书）'],['world','仅导出关联世界书 JSON'],
      ['zip','导出 ZIP 资源包'],['pack','导出 .quilvori-st.json（需伴侣扩展）']]){
      button(more,label,kind,()=>deliver(kind)).disabled=kind!=='world' && !ready;
    }
    if(desktop)button(more,'前往角色卡页授权同步','sync',async()=>{
      await root.TASearch.open({kind:'character',id:card.id,field:'name',selectOnly:true});
      document.querySelector('[data-card-sync]')?.scrollIntoView({block:'center'});
    });
    else extras.append(node('small',tr('网页版请手动下载，并在浏览器中确认文件已保存。')));
    panel.append(extras,node('strong',tr('在 SillyTavern 中试跑（无需扩展）')));
    const guide=node('ol');
    for(const key of ['在角色页导入 PNG，打开角色并按提示导入内嵌世界书。','新建聊天，切换并核对主开场与第二段开场。',
      '分别试聊两处地点，确认对应的世界书条目生效。','回到此处勾选验证结果，或继续修改。'])guide.append(node('li',tr(key)));
    panel.append(guide,node('small',tr('导出或同步文件后，仍需在 SillyTavern 浏览器中实际试跑。')));
    const label=node('label','','check'),box=node('input');
    box.type='checkbox';box.dataset.firstVerify='';box.checked=state.delivery.stVerified;
    box.disabled=!state.delivery.exported || (modified && !box.checked);
    box.onchange=()=>{
      const stVerified=box.checked;
      box.checked=state.delivery.stVerified;
      if(!state.delivery.exported || (modified && stVerified))return;
      act(()=>save({...state,step:'delivery',delivery:{...state.delivery,stVerified}},view.fingerprint()));
    };
    label.append(box,node('span',tr('已在 ST 验证')));
    panel.append(label);host.append(panel);
  }
  root.TAFirstCardDelivery={progress,mount,copy,openingsChanged:(state,card)=>core().openingsChanged(state,card),
    keywordPreview:(entry,text)=>core().keywordPreview(entry,text)};
})(globalThis);
