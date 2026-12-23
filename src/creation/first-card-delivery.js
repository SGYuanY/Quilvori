/* Delivery always starts from the bound library works, never the adopted plans. */
(function(root){
  'use strict';
  const store=()=>root.TAStore,core=()=>root.TAFirstCard;
  const works=(s,lib)=>root.TACreationSessions.currentWorks({...s.project,writingSelections:s.writingSelections},lib);
  const greeting=(card,i)=>i?card.alternate_greetings?.[i-1]:card.first_mes;
  const missing='目标已不存在，请重新选择。';
  const stale='作品已有新修改，建议重新导出。';

  function openingsChanged(state,card){
    return state.openings?.some(({revision},i)=>revision!==core().revision(greeting(card,i) ?? '')) ?? false;
  }
  function keywordPreview(entry,text){
    const opening=(text ?? '').toLowerCase();
    const keys=(entry?.keys ?? []).map(k=>String(k ?? '').trim()).filter(Boolean);
    const hits=entry?.enabled===false?[]:keys.filter(k=>opening.includes(k.toLowerCase()));
    return {keys,hits};
  }

  function copy(s,lib){
    const {card,book}=works(s,lib);
    if(!card || !book || !s.project.firstCard.delivery.adopted)throw Error(missing);
    const firstCard=core().detach(s.project.firstCard,false);
    // A new iteration starts from the author's live text. Keep a quote
    // only in its original slot, even if the book was reordered.
    const values=new Map(['description','personality','scenario'].map(field=>[field,card[field]]));
    firstCard.openings.forEach(({slot},i)=>values.set(slot,greeting(card,i)));
    firstCard.brief.locations.forEach(({entryId},i)=>{
      values.set('entries['+i+'].content',store().byId(book.entries,entryId)?.content);
    });
    firstCard.lockedQuotes=firstCard.lockedQuotes.filter(q=>values.get(q.slot)?.includes(q.text));
    firstCard.budget={maxRequests:firstCard.budget.maxRequests,usedRequests:0,outcomeUnknown:false};
    const creationInput={brief:s.brief,modules:['character','world'],
      questions:firstCard.clarifications.map(q=>q.question),
      answers:firstCard.clarifications.map(q=>({question:q.question,answer:q.skipped?q.recommendation:q.answer}))};
    // A hand-edited library work may contain additional entries, greetings and
    // opaque import data. Keep them on the add operation, outside model input.
    function plan(kind,collection,source){
      const value=structuredClone(source);
      const base=root.TAUI.t('first.copyName',{name:source.name});
      value.name=base;
      for(let i=2;lib[collection].some(row=>row.name===value.name);i++)value.name=base+' '+i;
      if(kind==='character'){
        delete value.embeddedBookId;
        delete value.statusBar;
        if(value.source)delete value.source.embeddedBookId;
      }else{
        for(const entry of value.entries || []){
          const owner=entry.workSource;
          if(owner?.statusBar!==true)continue;
          delete owner.statusBar;
          delete owner.characterId;
          delete owner.bookId;
          if(!Object.keys(owner).length)delete entry.workSource;
        }
      }
      const op={kind:'add',path:[collection],label:value.name,value};
      const plan={task:'create:'+kind,operations:[op],request:s.brief,creationInput:structuredClone(creationInput)};
      if(value.lockedFields)plan.lockedFields=value.lockedFields.slice();
      if(kind==='world')plan.lockedEntryIds=value.entries.filter(e=>e.locked).map(e=>e.id);
      plan.result=root.NIJANCreation.draftResult(plan);
      return plan;
    }
    return core().saveAs(lib,{firstCard,plans:[plan('character','characters',card),plan('world','worldBooks',book)]});
  }

  async function download(kind,lib,card,book){
    const ui=root.TAUI,bundle=root.TAStBundle,editor=root.TACharacterEditor;
    if(kind==='png')return editor.exportPng(card,book,{waitForSave:true});
    const world=kind==='world',item=world?book:card;
    const transaction=root.TASystemMessagePanel?.beginExport({kind:world?'book':'character',id:item.id,name:item.name});
    const options={transaction,waitForSave:true};
    if(world || kind==='json'){
      const doc=world?root.TAFormats.bookToWorldInfo(book):root.TAFormats.characterToCard(card,book);
      return ui.downloadJson(ui.safeName(item.name)+'.json',doc,options);
    }
    const name=bundle.portableStem(card.name,'character');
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

  function mount(host,s,h,view,{node,original,bar,button,fold,tr,act,check},live,actions){
    const state=s.project.firstCard,{card,book}=live,texts=state.openings.map((_,i)=>greeting(card,i));
    const modified=openingsChanged(state,card);
    const complete=state.openings.every((_,i)=>texts[i]?.trim());
    const desktop=!!root.nijanDesktop?.waitForBundleDownload;
    const reviewed=structuredClone({card,book});
    async function fresh(stamp){
      await view.fresh(stamp);
      const current=works(s,h.lib());
      check(state===s.project.firstCard && store().sameValue(reviewed,{card:current.card,book:current.book}),stale);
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
      await fresh(stamp);
      await download(kind,h.lib(),reviewed.card,reviewed.book);
      // A standalone world file cannot attest to either greeting.
      if(kind==='world')return;
      // Browsers report a download request, but cannot tell us whether the
      // user kept the file. Do not advance the checklist on dispatch alone.
      if(!desktop){
        const result=await root.TAUI.ask({title:tr('确认下载结果'),body:tr('请检查浏览器下载记录。文件已保存后再确认。'),
          actions:[{id:'cancel',label:tr('取消')},{id:'first-saved',label:tr('文件已保存'),kind:'btn-primary'}]});
        if(result!=='first-saved')return;
      }
      const next=structuredClone(state);
      next.step='delivery';next.delivery.exported=true;
      if(modified)next.delivery.stVerified=false;
      next.openings.forEach((o,i)=>{o.revision=core().revision(texts[i]);});
      await save(next,stamp);
    }
    button(actions,'去沙盒试聊','playtest',async()=>{
      await save({...state,step:'playtest'},view.fingerprint());
      root.NIJANStudio.openPlaytest({kind:'character',id:card.id});
    });
    button(actions,'基于当前库稿另存新副本继续改稿','copy',view.copy).disabled=!complete;

    const panel=node('section','','paper stack qv-first-delivery');
    panel.dataset.firstDelivery='';panel.append(node('h3',tr('交付与导出')));
    const pair=node('div','','qv-first-pair');
    const actor=node('div'),world=node('div');
    pair.append(actor,world);panel.append(pair);
    function title(parent,label,item,note){
      const line=bar(parent);
      line.append(node('strong',tr(label)),original('b',item.name),node('small',note));
    }
    const avatar=store().idKey(card.avatarAssetId)!==undefined;
    title(actor,'角色卡',card,tr(avatar?'使用角色封面':'使用默认印章'));
    title(world,'内嵌世界书',book,tr('first.enabled',{count:book.entries.filter(e=>e.enabled!==false).length}));
    state.brief.locations.forEach((place,i)=>{
      const line=bar(actor),text=texts[i] ?? '',label=i?'第二段开场':'主开场';
      line.append(node('span',tr(label)),node('small',tr(text.trim()?'已填写':'开场为空，请先补全。')));
      button(line,'修改这里','edit-opening-'+i,()=>root.TASearch.open({kind:'character',id:card.id,
        field:i?'alternate_greetings':'first_mes',...(i?{index:0}:{})}));
      const location=bar(world),entry=store().byId(book.entries,place.entryId);
      const {hits}=keywordPreview(entry,text);
      location.dataset.firstHit=String(!!hits.length);
      location.append(original('span',entry?.comment || place.name),node('small',tr(hits.length?'命中关键词':'请复查条目与对应开场的关键词。')));
      if(hits.length)location.append(original('small',hits.join(' / ')));
      button(location,'修改这里','edit-place-'+i,()=>root.TASearch.open(entry?
        {kind:'entry',parentId:book.id,id:entry.id,field:'content'}:{kind:'book',id:book.id,field:'name'}));
    });
    if(modified){
      const note=node('p',tr(stale),'banner');note.dataset.firstModified='';panel.append(note);
    }
    const primary=bar(panel);
    button(primary,'导出嵌入世界书的 PNG','png',()=>deliver('png'),true).disabled=!complete;
    const extras=fold('其他导出方式');
    const more=bar(extras);
    for(const [kind,label] of [['json','导出角色卡 JSON（含世界书）'],['world','仅导出关联世界书 JSON'],
      ['zip','导出 ZIP 资源包'],['pack','导出 .quilvori-st.json（需伴侣扩展）']]){
      button(more,label,kind,()=>deliver(kind)).disabled=kind!=='world' && !complete;
    }
    if(desktop)button(more,'前往角色卡页授权同步','sync',async()=>{
      await root.TASearch.open({kind:'character',id:card.id,field:'name',selectOnly:true});
      document.querySelector('[data-card-sync]')?.scrollIntoView({block:'center'});
    });
    else panel.append(node('small',tr('网页版请手动下载，并在浏览器中确认文件已保存。')));
    panel.append(extras,node('strong',tr('在 SillyTavern 中试跑（无需扩展）')));
    const guide=node('ol');
    for(const key of ['在角色页导入 PNG，打开角色并按提示导入内嵌世界书。','新建聊天，切换并核对主开场与第二段开场。',
      '分别试聊两处地点，确认对应的世界书条目生效。','回到此处勾选验证结果，或继续修改。'])guide.append(node('li',tr(key)));
    panel.append(guide,node('small',tr('导出或同步文件后，仍需在 SillyTavern 浏览器中实际试跑。')));
    const label=node('label','','row'),box=node('input');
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
  root.TAFirstCardDelivery={progress,mount,copy,openingsChanged,keywordPreview};
})(globalThis);
