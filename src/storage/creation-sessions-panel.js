/* Keep legacy consensus notes in the session without editing them in the sidebar. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,core=()=>root.TACreationSessions;
  const tr=key=>ui().t(key),same=(a,b)=>root.TAStore.sameId(a,b);
  const owner=()=>root.TALibraryDB?.identity?.();
  const languages=['zh','en','ja','ru','ko','th'];
  const labels=[
    ["另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。","Another session uses this batch. Separate the drafts first to keep both versions.","別のセッションもこの下書きを使用しています。上書きを防ぐため先に分離してください。","Эти черновики используются в другом сеансе. Сначала отделите их, чтобы сохранить обе версии.","다른 세션에서도 이 초안을 사용하고 있습니다. 덮어쓰지 않도록 먼저 분리하세요.","เซสชันอื่นกำลังใช้ร่างชุดนี้อยู่ กรุณาแยกร่างก่อนเพื่อเก็บทั้งสองฉบับ"],
    ['另存为新会话','Save as a new session','新しいセッションとして保存','Сохранить как новый сеанс','새 세션으로 저장','บันทึกเป็นเซสชันใหม่'],
    ['重新读取最新会话','Reload the latest session','最新のセッションを再読み込み','Загрузить последнюю версию сеанса','최신 세션 다시 불러오기','โหลดเซสชันล่าสุดอีกครั้ง'],
    ['放弃此窗口未保存的修改并重新读取？','Discard unsaved changes in this window and reload?','このウィンドウの未保存の変更を破棄して再読み込みしますか？','Отменить несохранённые изменения в этом окне и перезагрузить сеанс?','이 창의 저장하지 않은 변경 사항을 버리고 다시 불러올까요?','ทิ้งการแก้ไขที่ยังไม่ได้บันทึกในหน้าต่างนี้แล้วโหลดใหม่หรือไม่'],
    ['原文已更改，请重新选择要修改的文字。','The original text changed. Select the passage to edit again.','原文が変更されました。編集する範囲を選び直してください。','Исходный текст изменился. Снова выберите отрывок для правки.','원문이 변경되었습니다. 수정할 구간을 다시 선택하세요.','ต้นฉบับเปลี่ยนไป โปรดเลือกข้อความที่จะแก้ไขอีกครั้ง'],
    ['资料库已更换，请重新选择参考资料后再生成。','The library changed. Reselect the references before generating.','ライブラリが切り替わりました。生成する前に参照資料を選び直してください。','Библиотека сменилась. Перед генерацией заново выберите материалы.','라이브러리가 변경되었습니다. 생성 전에 참고 자료를 다시 선택하세요.','คลังเปลี่ยนไปแล้ว โปรดเลือกข้อมูลอ้างอิงอีกครั้งก่อนสร้าง'],
    ['群像参考角色','Cast references','群像の参照キャラクター','Персонажи для групповых сцен','군상극 참고 캐릭터','ตัวละครอ้างอิงสำหรับกลุ่ม'],
  ];
  root.TAI18n?.add?.(Object.fromEntries(labels.map(row=>[row[0],Object.fromEntries(languages.map((lang,i)=>[lang,row[i]]))])));
  const staleSelection='原文已更改，请重新选择要修改的文字。',detached='资料库已更换，请重新选择参考资料后再生成。';
  const belongs=row=>row?.libraryIdentity==null || row.libraryIdentity===owner();
  const slots=['project','refineProject'];
  const inLibrary=s=>belongs(s) && slots.every(key=>belongs(s?.[key]));
  // Compare the same detached JSON that the database writes. save() assigns
  // the revision and reopen() injects the blueprint owner after the fact.
  function sessionDigest(input){
    try{
      const row=core().normalize({...input,updatedAt:'1970-01-01T00:00:00.000Z'});
      delete row.libraryIdentity;
      if(row.blueprint)delete row.blueprint.owner;
      // Keep only a compact change detector, never a second manuscript in the receipt.
      const text=JSON.stringify(row);
      let a=2166136261,b=5381,c=0x9e3779b9,d=0x85ebca6b;
      for(let i=0;i<text.length;i++){
        const unit=text.charCodeAt(i);
        a=Math.imul(a^unit,16777619);
        b=Math.imul(b,33)^unit;
        c=Math.imul(c^(c>>>16)^unit,0x85ebca6b);
        d=Math.imul(d^(d>>>13)^unit,0xc2b2ae35);
      }
      return [text.length*2,a>>>0,b>>>0,c>>>0,d>>>0].map(n=>n.toString(36)).join('-');
    }catch{return null;}
  }
  function storeReceipts(pointer,receipts,prior){
    try{
      // A late read or an invalidated write must not erase a newer save.
      if(prior!==undefined && sessionStorage.getItem(pointer)!==prior)return prior;
      const raw=JSON.stringify(receipts);
      sessionStorage.setItem(pointer,raw);
      return raw;
    }catch{return prior;}
  }
  function writeReceipt(pointer,s,{pendingSlot,pending}={}){
    const receipts={};
    for(const key of slots){
      const row=s[key],saving=key===pendingSlot && pending;
      if(!row?.stamp && !saving)continue;
      receipts[key]={id:row.id,stamp:row.stamp ?? null,libraryIdentity:owner()};
      if(saving)receipts[key].pending=pending;
    }
    return storeReceipts(pointer,receipts);
  }
  function safeReadLocal(pointer){
    try{return localStorage.getItem(pointer);}catch{return undefined;}
  }
  function rememberId(pointer,id){
    try{localStorage.setItem(pointer,String(id));}catch{/* The tab receipt works independently. */}
  }
  function remember(pointer,s,meta){
    if(!inLibrary(s) || !meta.stamp)return;
    rememberId(pointer,meta.id);
    writeReceipt(pointer,s);
  }
  async function commitQueued(ctx,s,meta,payload,pointer,slot,epoch,ownerId,onError){
    const current=()=>epoch===ctx.historyEpoch && ownerId===owner();
    const active=()=>ctx.state===s && s[slot(s)]===meta;
    if(meta.conflict || !current() || !inLibrary(s))return false;
    // A reload can land after IDB commits but before its completion callback.
    // Only this tab's serialized workbench saves may register an intent.
    const slotKey=slot(s),id=meta.id,digest=active() && sessionDigest(payload);
    const pending=digest && {expected:meta.stamp ?? null,digest,priorPointer:safeReadLocal(pointer)};
    if(pending)writeReceipt(pointer,s,{pendingSlot:slotKey,pending});
    // A mode switch can leave this slot in the background. Only settle the
    // original intent, preserving newer writes and the other slot verbatim.
    const settlePending=stamp=>{
      if(!pending)return;
      try{
        const raw=sessionStorage.getItem(pointer);
        const receipts=JSON.parse(raw),row=receipts?.[slotKey];
        if(!row || row.libraryIdentity!==ownerId || !same(row.id,id) ||
            row.pending?.expected!==pending.expected || row.pending?.digest!==pending.digest)return;
        if(stamp)row.stamp=stamp;
        delete row.pending;
        if(!row.stamp)delete receipts[slotKey];
        storeReceipts(pointer,receipts,raw);
      }catch{/* A tab receipt may be unavailable. */}
    };
    try{
      const saved=await core().save(payload,meta.stamp);
      if(!current()){settlePending();return false;}
      meta.stamp=meta.updatedAt=saved.updatedAt;
      if(active()){
        remember(pointer,s,meta);
        ctx.historyPanel?.refresh(meta);
      }else if(ctx.state===s && s[slotKey]===meta && inLibrary(s))settlePending(saved.updatedAt);
      return true;
    }catch(error){
      settlePending();
      if(current())onError(error);
      return false;
    }
  }
  async function restorePointer(ctx,library,saved,pointer,slot,fromRow){
    const identity=owner(),epoch=ctx.historyEpoch,livePointer=safeReadLocal(pointer);
    const valid=()=>identity===owner() && epoch===ctx.historyEpoch;
    if(!saved){
      const id=livePointer;
      if(id){
        const opened=await core().reopen(id,library);
        if(valid() && opened && belongs(opened.session))ctx.restoredSession=opened;
      }
      return;
    }
    const foreign=!inLibrary(saved),active=slot(saved);
    let receipts={},raw,adjusted=false;
    try{
      if(foreign)sessionStorage.removeItem(pointer);
      else{raw=sessionStorage.getItem(pointer);receipts=JSON.parse(raw || '{}');}
    }catch{}
    // A late commit is a receipt only in its own library. On replacement use
    // the detached history record, never the window's old IDs or manuscript.
    for(const key of foreign?[active]:slots){
      const meta=saved[key];
      if(!meta || (!foreign && meta.conflict))continue;
      const opened=await core().reopen(meta.id,library);
      if(!valid() || !belongs(opened?.session))return;
      const row=opened?.session,receipt=receipts?.[key];
      const matches=!foreign && receipt && receipt.libraryIdentity===identity && same(receipt.id,meta.id);
      const pending=receipt?.pending;
      if(pending){
        // Consume the intent once, whether the transaction committed, aborted
        // or lost to a different writer with the same millisecond timestamp.
        const committed=matches && row && meta.stamp!==row.updatedAt &&
          pending.expected===(receipt.stamp ?? meta.stamp ?? null) &&
          (!receipt.stamp || Date.parse(row.updatedAt)>Date.parse(receipt.stamp)) &&
          pending.digest && pending.digest===sessionDigest(row);
        if(committed){receipt.id=meta.id;receipt.stamp=row.updatedAt;}
        delete receipt.pending;
        if(!receipt.stamp)delete receipts[key];
        const next=storeReceipts(pointer,receipts,raw);
        // A background receipt belongs to this tab. The active pointer is shared.
        if(committed && next!==raw && key===active && livePointer!==undefined &&
            safeReadLocal(pointer)===livePointer && (livePointer===null || same(livePointer,meta.id) ||
              pending.priorPointer===livePointer))rememberId(pointer,meta.id);
        raw=next;
      }
      // The tab copy predates the revision-checked save. Recover the view
      // from the durable row without serializing private editor flags.
      if(row && row.lastView && meta.lastView!==row.lastView){
        meta.lastView=row.lastView;adjusted=true;
      }
      if(row && (foreign || meta.stamp!==row.updatedAt)){
        if(matches && receipt.stamp===row.updatedAt){
          meta.stamp=meta.updatedAt=row.updatedAt;
        }else if(key===active){
          for(const field of Object.keys(saved))delete saved[field];
          Object.assign(saved,fromRow(opened));return true;
        }else delete saved[key];
        adjusted=true;
      }else if(!row && (meta.stamp || receipt?.stamp && same(receipt.id,meta.id))){
        delete saved[key];adjusted=true;
        if(key===active)saved.continuing=false;
      }
    }
    return adjusted;
  }
  function readGuard(ctx){
    const token={},identity=owner(),route=ui().state.route,state=ctx.state,revision=ctx.revision;
    ctx.openingDraft=token;
    return {
      current:()=>ctx.openingDraft===token && !ctx.controller && state===ctx.state &&
        revision===ctx.revision && identity===owner() && ui().state.route===route,
      finish:()=>{if(ctx.openingDraft===token)ctx.openingDraft=false;},
    };
  }
  // The field editor may retain a manually edited version under its exact
  // original-text key. Dynamic source choices and all history belong to the old library.
  function afterReplacement(s,blank){
    if(s.mode!=='pair' || !s.preciseOpen || s.continuing)return null;
    for(const key of ['mode','preciseOpen','kind','cardId','bookId','entries','cardFields','entryFields','focus','focusField','manualEdits'])
      if(Object.hasOwn(s,key))blank[key]=s[key];
    blank.sessionOnly=true;
    blank.pairSelection={cardId:s.cardId,bookId:s.bookId,manualBook:true,entries:null,note:''};
    return blank;
  }
  function switchWriting(s,slot){
    if(s.writingSlot===slot)return;
    const prior=s.inactiveWriting;
    if(s.writingSlot){
      const {writingSelections,writingDraftId,writingDraftRevision,writingSelectionEdited}=s;
      s.inactiveWriting={slot:s.writingSlot,writingSelections:structuredClone(writingSelections),
        writingDraftId,writingDraftRevision,writingSelectionEdited};
      // Carrying freshly checked archives from an unadopted Create tab into an
      // untouched Pair tab keeps single-pass authoring intact while isolating both arrays.
      const priorEmpty=!prior || prior.slot!==slot ||
        (!prior.writingSelections?.length && prior.writingDraftId==null && !prior.writingSelectionEdited);
      const inherit=slot==='refineProject' && s.writingSlot==='project' && !s.continuing &&
        s.project?.status!=='adopted' && !s.refineProject?.stamp && !s.refineProject?.explicit &&
        !s.pairMessages?.length && priorEmpty && writingSelections.length>0;
      if(inherit){
        s.writingSelections=structuredClone(writingSelections);
        // The copy counts as a Pair choice even if cleared before its first save.
        s.writingDraftId=null;s.writingDraftRevision=null;s.writingSelectionEdited=true;
      }else if(prior?.slot===slot){
        s.writingSelections=prior.writingSelections;
        s.writingDraftId=prior.writingDraftId;
        s.writingDraftRevision=prior.writingDraftRevision;
        s.writingSelectionEdited=prior.writingSelectionEdited;
      }else{
        s.writingSelections=[];s.writingDraftId=null;s.writingDraftRevision=null;s.writingSelectionEdited=false;
      }
    }
    s.writingSlot=slot;
  }
  const editFields=['instruction','kind','entries','cardFields','entryFields','focus','focusField','manualEdits','selection','editReferences'];
  const editFlags=['preciseOpen','selectionStale','detachedTarget'];
  function editForm(s){
    const form=Object.fromEntries(editFields.filter(key=>s[key]!==undefined).map(key=>[key,s[key]]));
    for(const key of editFlags)if(s[key]===true)form[key]=true;
    if(s.selection)form.selectionSource=s.selectionSource;
    return form;
  }
  function selectionValid(s,card,book){
    const range=s.selection;
    if(!range)return !s.selectionStale;
    const source=s.kind==='character'?card:root.TAStore.byId(book?.entries,range.id);
    const text=source?.[range.field];
    return same(source?.id,range.id) && typeof text==='string' && (!Object.hasOwn(s,'selectionSource') || text===s.selectionSource) &&
      Number.isInteger(range.start) && Number.isInteger(range.end) && range.start>=0 && range.end<=text.length &&
      range.start<range.end && text.slice(range.start,range.end)===range.text;
  }
  function checkSelection(s,card,book){
    if(selectionValid(s,card,book))return;
    s.selection=null;s.selectionStale=true;s.preciseOpen=true;s.status=staleSelection;
  }
  function restoreEditor(s,form,card,book){
    if(!form)return;
    for(const key of ['entries','cardFields','entryFields'])if(Array.isArray(form[key]))s[key]=form[key];
    for(const key of ['kind','instruction','focus','focusField'])if(['string','number'].includes(typeof form[key]))s[key]=form[key];
    for(const key of ['manualEdits','selection','editReferences'])
      if(form[key] && typeof form[key]==='object' && !Array.isArray(form[key]))s[key]=form[key];
    for(const key of editFlags)s[key]=form[key]===true;
    if(s.selection)s.selectionSource=form.selectionSource;
    checkSelection(s,card,book);
    const refs=s.editReferences;
    if(refs?.mode==='selected' && (!same(refs.bookId,book?.id) || !Array.isArray(refs.selectedIds) ||
        refs.selectedIds.some(id=>!root.TAStore.byId(book.entries,id)))){
      s.editReferences={bookId:book?.id ?? '',mode:'selected',selectedIds:[]};s.status='目标已不存在，请重新选择。';
    }
  }
  function editFor(plan,p){
    if(plan?.task!=='edit' || !Array.isArray(plan.operations))return false;
    if(plan.scope?.startsWith?.('[')){
      try{
        const [,cardId,bookId]=JSON.parse(plan.scope),key=root.TAStore.idKey;
        if(key(cardId)!==key(p?.cardId) || key(bookId)!==key(p?.bookId))return false;
      }catch{return false;}
    }else if(!plan.operations.length)return false;
    return plan.operations.every(op=>op?.kind==='set' && Array.isArray(op.path) && op.path.length===1 &&
      (op.path[0]==='characters' && same(op.id,p?.cardId) && op.entryId==null ||
       op.path[0]==='worldBooks' && same(op.id,p?.bookId) && root.TAStore.idKey(op.entryId)!==undefined));
  }
  function restoreEditPlan(s,plan,card,book){
    if(!editFor(plan,s.pairSelection) || root.TAStore.idKey(plan.id)===undefined || !Array.isArray(plan.result?.changes))return;
    for(const op of plan.operations){
      const character=op.path[0]==='characters';
      const row=character?card:root.TAStore.byId(book?.entries,op.entryId);
      const fields=character?root.NIJANAI.CARD_FIELDS:root.NIJANAI.ENTRY_FIELDS;
      if(!row || !Object.hasOwn(fields,op.field) || typeof op.key!=='string' ||
          !root.NIJANAI.same(row[op.field],op.applied?op.after:op.before)){
        if(!s.selectionStale)s.status='原稿在预览后发生了变化，请重新生成建议。';
        return;
      }
    }
    s.plans.push(plan);
  }
  function checkReferences(s,input){
    const keys=[...new Set([...(s.detachedReferences || []),...(input?.detachedReferences || [])])];
    if(!keys.length)return true;
    const lib=ui().state.lib,byId=root.TAStore.byId;
    const options={
      card:['参考角色卡',byId(lib.characters,s.creationReferences.cardId)],
      book:['参考世界书',byId(lib.worldBooks,s.creationReferences.bookId)],
      cast:['群像参考角色',s.creationCast.some(id=>byId(lib.characters,id))],
    };
    const missing=keys.filter(key=>Object.hasOwn(options,key) && !options[key][1]);
    if(missing.length){
      ui().toast([tr(detached),...missing.map(key=>tr(options[key][0]))].join(' · '),{kind:'warning'});return false;
    }
    delete s.detachedReferences;
    return true;
  }
  async function discardConflict(){
    const answer=await ui().ask({title:tr('重新读取最新会话'),body:tr('放弃此窗口未保存的修改并重新读取？'),
      actions:[{id:'cancel',label:tr('取消')},{id:'yes',label:tr('重新读取最新会话'),kind:'btn-primary'}]});
    return answer==='yes';
  }
  const manuscript=p=>p.task==='create:character' || p.task==='create:world';
  // Verify an applied half against its live binding, never the cached preview.
  // Only the verification copy treats that work as a pending add.
  function verifyFirstPair(meta,pair){
    const lib=ui().state.lib;
    const checked=pair.map(plan=>{
      const op=plan.operations?.[0],card=plan.task==='create:character';
      const id=card?meta.boundWorks.characterId:meta.boundWorks.bookId;
      if(!op?.applied && id==null)return plan;
      const value=op?.applied && same(id,op.value?.id) && root.TAStore.byId(card?lib.characters:lib.worldBooks,id);
      if(!value || plan.operations.length!==1)throw Error('资料库已变化，请重新打开。');
      return {...plan,operations:[{...op,value,applied:false}]};
    });
    return root.TAFirstCard.verifyDraft(meta.firstCard,checked);
  }
  // A conflict copy is a new owner even when there is no manuscript yet.
  // Keep the old view intact until both the shelf and session commit.
  function copyPlans(plans,batch){
    const copies=structuredClone(plans);
    for(const plan of copies){
      plan.batchId=batch;plan.id=root.TAStore.uid('plan');
      plan.scope='create:'+batch+':'+plan.task.slice(7);
      delete plan.draftRevision;delete plan.draftSaveError;
      for(const op of plan.operations){
        if(op.kind!=='add' || op.applied)continue;
        op.key=root.TAStore.uid('add');
        op.value.id=root.TAStore.uid(plan.task.slice(7));
      }
    }
    return copies;
  }
  function relinkCopies(previous,copies){
    const ids=new Map(),entries=new Map(),key=root.TAStore.idKey;
    for(const [index,plan] of copies.entries()){
      const before=previous[index];
      for(const [i,op] of plan.operations.entries()){
        if(op.kind!=='add' || op.applied)continue;
        const old=before.operations[i].value;
        ids.set(JSON.stringify([op.path[0],key(old.id)]),op.value.id);
        if(op.path[0]==='worldBooks')for(const [n,entry] of op.value.entries.entries())
          entries.set(key(old.entries[n].id),entry.id);
        const other=plan.relay?.other?.operations?.[0];
        if(other){other.value.id=op.value.id;other.key=op.key;}
        for(const change of [...plan.draftDiff ?? [],...plan.relay?.other?.draftDiff ?? []]){
          if(same(change.id,old.id))change.id=op.value.id;
          if(entries.has(key(change.entryId)))change.entryId=entries.get(key(change.entryId));
        }
      }
    }
    for(const plan of copies){
      const ref=(obj,field,kind)=>{
        const id=obj?.[field],explicit=plan.creationInput?.[kind==='characters'?'cardId':'bookId'];
        const mapped=ids.get(JSON.stringify([kind,key(id)]));
        if(mapped!==undefined && !same(explicit,id))obj[field]=mapped;
      };
      for(const op of [...plan.operations,...plan.relay?.other?.operations ?? []]){
        if(op.kind!=='add' || op.applied)continue;
        const value=op.value;
        ref(value,'embeddedBookId','worldBooks');ref(value.source,'embeddedBookId','worldBooks');
        ref(value.statusBar,'bookId','worldBooks');
        const bar=value.statusBar;
        if(bar && entries.has(key(bar.worldEntryId)))bar.worldEntryId=entries.get(key(bar.worldEntryId));
        for(const row of [value,...value.entries ?? []]){
          ref(row.workSource,'characterId','characters');ref(row.workSource,'bookId','worldBooks');
          if(Array.isArray(row.workSource?.entryIds))
            row.workSource.entryIds=row.workSource.entryIds.map(id=>entries.get(key(id)) ?? id);
        }
        if(op.path[0]==='groups')for(const member of value.members ?? [])ref(member,'characterId','characters');
        if(op.path[0]==='scripts')for(const beat of value.beats ?? [])ref(beat,'speaker','characters');
      }
    }
  }
  async function separate(ctx,s,meta,snapshot,asNew=false){
    const identity=owner(),revision=ctx.revision,epoch=ctx.historyEpoch;
    const originalBatch=s.creationBatchId,originalPlans=s.plans;
    const current=()=>ctx.state===s && s.project===meta && !ctx.controller && inLibrary(s) && identity===owner() &&
      root.TAStore.idKey(s.creationBatchId)===root.TAStore.idKey(originalBatch) && s.plans===originalPlans &&
      ctx.revision===revision && epoch===ctx.historyEpoch && !!meta.conflict===asNew;
    if(!current())throw Error('资料库已变化，请重新打开。');
    // Returning to the wizard schedules a view save. Settle this tab's own
    // receipt before comparing the stamp with the live session below.
    if(!asNew && (ctx.sessionDirty || ctx.pendingSession)){
      const pending=ctx.sessionDirty ? root.NIJANStudio.flushPersist() : ctx.pendingSession;
      if(await pending===false || !current())throw Error('资料库已变化，请重新打开。');
    }
    const stamp=meta.stamp,guard=()=>current() && meta.stamp===stamp;
    const project={...meta,explicit:true,conflict:false};
    if(asNew){
      const {id,createdAt,updatedAt}=core().create({kind:meta.kind});
      Object.assign(project,{id,createdAt,updatedAt,stamp:null});
    }
    const pending=p=>same(p.batchId,s.creationBatchId) && p.task.startsWith('create:');
    let previous=s.plans.filter(pending);
    let batch,plans;
    const pair=meta.firstCard && previous.filter(manuscript),bound=meta.boundWorks;
    if(!meta.firstCard){
      batch=root.TAStore.uid('batch');plans=copyPlans(previous,batch);
    }else if(bound.characterId!=null || bound.bookId!=null || pair.some(p=>p.operations?.[0]?.applied)){
      // Never fall back to an empty brief once a work belongs to the library.
      // Keep the original slots and entry IDs, forking only the pending adds.
      verifyFirstPair(meta,pair);
      batch=root.TAStore.uid('first');
      project.firstCard=structuredClone(meta.firstCard);
      plans=copyPlans(previous,batch);
    }else{
      if(pair[0]?.task==='create:world')pair.reverse();
      let valid=false;
      if(meta.firstCard.delivery.generated && pair.length===2){
        try{valid=verifyFirstPair(meta,pair);}
        catch(error){if(asNew)throw error;}
      }
      if(valid){
        const copy=root.TAFirstCard.saveAs(ui().state.lib,{firstCard:meta.firstCard,plans:pair});
        batch=copy.batchId;project.firstCard=copy.firstCard;
        // Other previews, including F3 sections, belong to the same batch.
        const extra=previous.filter(p=>!manuscript(p));
        previous=pair.concat(extra);
        plans=copy.plans.concat(copyPlans(extra,batch));
      }else{
        if(asNew && meta.firstCard.delivery.generated)throw Error('原稿在预览后发生了变化，请重新生成建议。');
        batch=root.TAStore.uid('first');plans=[];
        const state=project.firstCard=root.TAFirstCard.detach(meta.firstCard);
        if(state.delivery.generated){state.delivery.generated=false;state.step='brief';}
      }
    }
    relinkCopies(previous,plans);
    const changes=[],key=root.TAStore.idKey;
    const ids=new Map(plans.map((plan,i)=>[key(previous[i].id),plan.id]));
    // onUndo snapshots the draft immediately. Rebind both copies of the
    // checkpoint without mutating the source, even if the transaction fails.
    for(const plan of plans){
      if(plan.adaptive && typeof plan.adaptive==='object'){
        plan.adaptive.batchId=batch;
        if(plan.adaptive.planId!=null)plan.adaptive.planId=plan.id;
      }
      if(plan.operations[0]?.applied)continue;
      const change=root.TAStudioDrafts.onUndo(plan);
      if(change){
        changes.push(change);plan.draftRevision=change.row.revision;
      }
    }
    const next={creationBatchId:batch,plans:s.plans.filter(p=>!pending(p)).concat(plans)};
    if(s.adaptive){
      next.adaptive=structuredClone(s.adaptive);
      for(const kind of ['character','world']){
        const option=next.adaptive[kind];
        if(!option)continue;
        delete option.fromId;
        const run=option.progress;
        if(!run)continue;
        if(!same(run.batchId,originalBatch)){delete option.progress;continue;}
        run.batchId=batch;
        if(run.planId!=null)run.planId=ids.get(key(run.planId)) ?? run.planId;
      }
    }
    for(const field of ['draftRequests','annotations'])if(s[field])
      next[field]=Object.fromEntries(Object.entries(s[field]).map(([id,value])=>[ids.get(id) ?? id,value]));
    const writing=ids.get(key(s.writingDraftId));
    next.writingDraftId=writing ?? null;
    next.writingDraftRevision=root.TAStore.byId(plans,writing)?.draftRevision ?? null;
    const row=snapshot({...s,...next,project},project,s.firstCardExpert),expected=project.stamp;
    row.libraryIdentity=identity;
    if(!asNew){
      const live=await core().get(meta.id);
      if(!live || live.updatedAt!==stamp)throw Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
      row.messages=live.messages;
    }
    if(!guard())throw Error('资料库已变化，请重新打开。');
    if(changes.length){
      row.updatedAt=core().nextTime(project.updatedAt);
      await ui().commitLibrary(ui().state.lib,[],false,changes,{session:{row,expected,libraryIdentity:identity,guard}});
    }else row.updatedAt=(await core().save(row,expected)).updatedAt;
    if(!guard())return false;
    Object.assign(meta,project,{stamp:row.updatedAt,updatedAt:row.updatedAt});
    Object.assign(s,next,{receipt:s.receipt?.external?s.receipt:null});
    ctx.revision++;ctx.pendingSession=null;
    return true;
  }
  async function fork(ctx,s,meta,save,render,snapshot,pointer){
    if(ctx.state!==s || ctx.controller || !inLibrary(s) || !meta?.conflict)return false;
    if(meta.kind!=='pair-refine' && meta.status!=='adopted'){
      try{
        if(!await separate(ctx,s,meta,snapshot,true))return false;
        remember(pointer,s,meta);
        return true;
      }catch(error){failure(error);return false;}
      finally{if(ctx.state===s && inLibrary(s))render();}
    }
    const original={...meta},{id,createdAt,updatedAt}=core().create({kind:meta.kind});
    ctx.historyEpoch=(ctx.historyEpoch || 0)+1;
    ctx.pendingSession=null;
    Object.assign(meta,{id,createdAt,updatedAt,stamp:null,explicit:true,conflict:false});
    let ok=false;
    try{
      ok=await save();
      if(!ok || ctx.state!==s || !inLibrary(s))return false;
      // A fork cannot undo work still bound to the original session. A
      // previous receipt may otherwise bring that action back after Undo.
      for(let item=s.receipt;item;item=item.previous){
        if(same(item.sessionBefore?.id,original.id) || same(item.sessionNote?.id,original.id)){
          s.receipt=null;break;
        }
      }
      return true;
    }finally{
      if(!ok){
        if(!Object.hasOwn(original,'explicit'))delete meta.explicit;
        Object.assign(meta,original);
      }
      if(ctx.state===s && inLibrary(s))render();
    }
  }
  function captureReview(s){
    s.continuationForm=structuredClone({...editForm(s),pairSelection:s.pairSelection});
    s.continuationMessages=s.pairMessages;
  }
  function resolveView(row){
    if(row.lastView==='first-card' && !row.firstCard)return 'create';
    if(row.lastView)return row.lastView;
    if(row.firstCard)return 'first-card';
    return row.kind==='pair-refine' || row.status==='adopted'?'pair':'create';
  }
  function snapshotView(s,meta,expert){
    if(meta.kind!=='pair-refine' && !meta.firstCard && meta.status!=='adopted' && s.modules?.length)
      meta.kind=s.modules.includes('world') && !s.modules.includes('character')?'world':'character';
    return s.mode==='pair'?'pair':meta.firstCard && !expert?'first-card':'create';
  }
  function restoreView(s,row){
    const view=resolveView(row);
    s.mode=view==='pair'?'pair':'create';
    s.continuing=s.mode==='pair' && row.status==='adopted' && row.kind!=='pair-refine';
    if(view==='create' && row.firstCard)
      Object.defineProperty(s,'firstCardExpert',{value:true,writable:true,configurable:true});
  }
  function blankCandidate(row,kind){
    return row && belongs(row) && (row.kind==='pair-refine')===(kind==='pair-refine') &&
      row.status==='drafting' && !row.title?.trim() && !row.brief?.trim() && !row.pinned;
  }
  const hasId=value=>root.TAStore.idKey(value)!==undefined;
  function isBlankStudioSession(s,meta,kind){
    if(!s || !blankCandidate(meta,kind) || !inLibrary(s) || meta.conflict || meta.renamed || meta.blueprint ||
       meta.presetIds?.length || s.writingSelections?.length || hasId(s.writingDraftId) || s.busy)return false;
    const memory=meta.memoryDigest,bound=meta.boundWorks;
    if(memory?.toneAndGenre?.trim() || memory?.lockedFacts?.length || memory?.rejectedDirections?.length ||
       memory?.acceptedSummary?.length || bound?.regexIds?.length || hasId(bound?.statusId))return false;
    if(kind==='pair-refine'){
      const p=s.pairSelection;
      return s.mode==='pair' && !s.continuing && !p?.note?.trim() && !s.instruction?.trim() &&
        !s.pairMessages?.length && !s.history?.length && !s.selection && !Object.keys(s.manualEdits ?? {}).length &&
        !s.plans?.some(plan=>plan.task==='pair-review' || plan.task==='edit');
    }
    const refs=s.creationReferences,first=meta.firstCard;
    if(s.mode!=='create' || readOnly(s) || hasId(bound?.characterId) || hasId(bound?.bookId) ||
       s.brief?.trim() || s.creationMessage?.trim() || s.creationHistory?.length || s.questions?.length ||
       s.ideas?.length || s.answers?.length || s.creationCast?.length || hasId(refs?.cardId) || hasId(refs?.bookId) ||
       s.detachedReferences?.length || s.plans?.some(p=>p.task?.startsWith('create:') && same(p.batchId,s.creationBatchId)))return false;
    return !first || first.source==='blank' && first.step==='brief' && !first.delivery.generated &&
      first.budget.usedRequests===0 && !first.budget.outcomeUnknown && !first.lockedQuotes.length && !first.clarifications.length;
  }
  function blankRow(row,kind){
    if(!blankCandidate(row,kind) || row.messages.length)return false;
    const form=row.drafts;
    if(Array.isArray(form) && form.length || form.plans?.length)return false;
    if(hasId(form.creationBatchId) && root.TAStudioDrafts?.pending?.().some(({plan})=>same(plan.batchId,form.creationBatchId)))return false;
    return isBlankStudioSession({...form,mode:kind==='pair-refine'?'pair':'create',project:row,
      brief:row.brief,writingSelections:row.writingSelections},row,kind);
  }
  async function findBlankSession(kind,excludeId){
    for(const summary of await core().summaries()){
      if(same(summary.id,excludeId) || !blankCandidate(summary,kind))continue;
      if(blankRow(await core().get(summary.id),kind))return summary.id;
    }
    return null;
  }
  function clearBlankWizard(s){
    delete s.project.firstCard;delete s.project.lastView;delete s.firstCardExpert;
    s.creationBatchId='';s.modules=['character'];s.project.kind='character';
  }
  async function newSession(kind,current,meta,{deferSave,initial,ensureProject,sessionState}){
    const refine=kind==='pair-refine';
    if(!deferSave){
      if(meta?.stamp!=null && isBlankStudioSession(current,meta,kind))return current;
      const id=await findBlankSession(kind,meta?.id);
      if(id!=null){
        const opened=await core().reopen(id);
        // Recheck the exact snapshot we will use. A peer can fill a blank
        // between reading the history index and opening its manuscript.
        if(blankRow(opened?.session,kind))return sessionState(opened);
      }
    }
    const next=initial();
    next.sessionOnly=true;next.mode=refine?'pair':'create';
    next.modules=[kind==='world'?'world':'character'];
    next.pairSelection={cardId:'',bookId:'',manualBook:true,entries:null,note:''};
    const project=ensureProject(next);
    if(!deferSave)project.explicit=true;
    return next;
  }
  function readOnly(s){
    const project=s.project,state=project?.firstCard;
    if(!state?.delivery.generated || state.delivery.adopted)return false;
    const {characterId,bookId}=project.boundWorks;
    if(characterId!=null || bookId!=null)return false;
    if(root.TAFirstCardPanel?.readOnly?.(s))return true;
    return state.openings.some(o=>o.revision===null) ||
      !['create:character','create:world'].every(task=>s.plans.some(p=>
        p.task===task && same(p.batchId,s.creationBatchId) && root.TACreationBundle.pending(p)));
  }
  async function beginCommit(ctx,s,{slotOf,active,flush,...options}){
    const slot=slotOf(s),meta=s[slot],epoch=ctx.historyEpoch;
    const conflict=notified=>Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict',meta,notified});
    if(meta?.conflict)throw conflict(false);
    const pending=flush();
    const guard=()=>active() && epoch===ctx.historyEpoch && pending===ctx.pendingSession && !ctx.persistTimer &&
      slotOf(s)===slot && s[slot]===meta && !meta?.conflict && inLibrary(s);
    const saved=await pending;
    if(meta?.conflict)throw conflict(true); // The queued write already reported this conflict.
    if(saved===false || !guard())throw Error('保存当前会话失败，请重试。');
    if(!meta || !['create','pair'].includes(s.mode))return;
    return transaction(s,slot,guard,options);
  }
  // Build the post-commit view without changing the editor. Only the receipt
  // owns the inverse metadata. Later edits to unrelated notes must survive Undo.
  function transaction(s,slot,guard,{snapshot,bind,refine,track,manual}){
    const meta=s[slot],expected=meta.stamp,libraryIdentity=owner();
    const durable=!!root.TALibraryDB?.database?.()?.transaction;
    const first=slot==='project' && meta.firstCard;
    let projected,row;
    function checkpoint(){
      const {id,status,boundWorks,title,renamed,firstCard}=meta;
      const prior={id,libraryIdentity,status,boundWorks,title,renamed};
      if(firstCard)prior.firstCard={step:firstCard.step,openings:firstCard.openings,delivery:firstCard.delivery};
      return structuredClone(prior);
    }
    function prepare(next,receipt,members,restored,skipped){
      if(!guard())throw Error('资料库已变化，请重新打开。');
      const creating=first && (restored ? !!(receipt.bundle || receipt.draft) : members[0]?.task.startsWith('create:'));
      if(creating && !restored && !first.delivery.adopted){
        if(members.some(p=>!same(p.batchId,s.creationBatchId) || !s.plans.includes(p)))
          throw Error('原稿在预览后发生了变化，请重新生成建议。');
        verifyFirstPair(meta,s.plans.filter(p=>same(p.batchId,s.creationBatchId) && manuscript(p)));
      }
      const updated={...meta};
      const applied=new Set(receipt.operations.map(op=>op.key));
      const plans=restored ?? s.plans.map(plan=>{
        if(!members.includes(plan))return plan;
        const copy={...plan,operations:plan.operations.map(op=>({...op,...(applied.has(op.key) && {applied:true})}))};
        // Explicit skips are final for this projection. Publish them in the editor only after commit.
        root.TACreationBundle.markSkipped([copy],skipped);
        if(root.TAStudioDrafts.isWork(plan)){delete copy.draftRevision;delete copy.draftSaveError;}
        return copy;
      });
      projected={...s,[slot]:updated,plans};
      if(manual && s.manualEdits[manual.key]===manual.value){
        projected.manualEdits={...s.manualEdits};
        delete projected.manualEdits[manual.key];
      }
      track(receipt.operations,!!restored,projected);
      if(restored){
        const before=receipt.sessionBefore;
        if(before){
          if(!same(before.id,meta.id) || before.libraryIdentity!==libraryIdentity)throw Error('资料库已变化，请重新打开。');
          const {added,firstCard,...fields}=before;
          Object.assign(updated,fields);
          if(firstCard && updated.firstCard)updated.firstCard={...updated.firstCard,...firstCard};
          if(added.length)updated.memoryDigest=core().extractDigestPatch(meta.memoryDigest,{acceptedSummary:{remove:added}});
        }else{
          // Receipts saved by earlier versions contain only the affected note.
          if(slot==='project')bind(projected,receipt.bundle?.batchId ?? receipt.draft?.batchId,next);
          const note=receipt.sessionNote;
          if(same(note?.id,meta.id))updated.memoryDigest=core().extractDigestPatch(meta.memoryDigest,{acceptedSummary:{remove:[note.summary]}});
          if(meta.kind==='pair-refine' && !plans.some(p=>p.task==='pair-review' &&
            root.TAStore.idKey(p.pair?.cardId)===root.TAStore.idKey(s.pairSelection?.cardId) &&
            root.TAStore.idKey(p.pair?.bookId)===root.TAStore.idKey(s.pairSelection?.bookId) && p.operations.some(op=>op.applied)))
            updated.status='draft_ready';
        }
        // Older receipts omit the wizard step. Restore it before snapshotting
        // the session, so undo never needs a second, separately guarded write.
        const state=updated.firstCard;
        if(!before?.firstCard?.step && state && !state.delivery.adopted && ['delivery','playtest'].includes(state.step))
          updated.firstCard={...state,step:'revise'};
      }else{
        const plan=members[0];
        if(plan.task.startsWith('create:') && slot==='project')bind(projected,plan.batchId,next);
        if(plan.task==='pair-review')refine(projected,plan);
        if(updated.firstCard && s.continuing && ['edit','pair-review'].includes(plan.task))
          updated.firstCard=root.TAFirstCard.bind(updated.firstCard,updated.boundWorks,next,true);
        receipt.sessionBefore={...checkpoint(),added:updated.memoryDigest.acceptedSummary.filter(line=>!meta.memoryDigest.acceptedSummary.includes(line))};
      }
      row=snapshot(projected,updated,s.firstCardExpert);
      if(!durable)return;
      row.updatedAt=core().nextTime(meta.updatedAt);
      const exclusiveBatch=creating ? receipt.bundle?.batchId ?? receipt.draft?.batchId ?? s.creationBatchId : undefined;
      return {row,expected,libraryIdentity,guard,exclusiveBatch};
    }
    function finish(){
      Object.assign(meta,projected[slot]);
      if(durable)meta.stamp=meta.updatedAt=row.updatedAt;
      for(const key of ['selection','selectionSource','continuationForm','continuationMessages','manualEdits'])
        if(Object.hasOwn(projected,key))s[key]=projected[key];
    }
    return {prepare,finish,durable,meta};
  }
  function resultMatches(s,target){
    if(!target)return true;
    const found=root.TAStore.byId(s.plans,target.planId),key=root.TAStore.idKey;
    return target.libraryIdentity===owner() && found?.task==='pair-review' &&
      key(s.cardId)===key(target.cardId) && key(s.bookId)===key(target.bookId) &&
      key(found.pair?.cardId)===key(target.cardId) && key(found.pair?.bookId)===key(target.bookId);
  }
  const kinds={character:'新角色卡',world:'新世界书','pair-refine':'新精修'};
  const stages={drafting:'草稿未入库',draft_ready:'草稿待采纳',adopted:'已入库·可续改'};
  const title=row=>row.title?.trim() || row.brief?.trim().split(/\r?\n/)[0].slice(0,60) || tr(kinds[row.kind]);
  const failure=error=>ui().toast(tr(error?.message || '保存当前会话失败，请重试。'),{kind:'error'});
  function node(tag,cls,text){
    const element=document.createElement(tag);
    if(cls)element.className=cls;
    if(text!=null)element.textContent=text;
    return element;
  }
  function authored(tag,cls,text){
    const element=node(tag,cls,text);
    element.dataset.noTranslate='';
    return element;
  }
  function button(key,data,value,click,primary=false){
    const control=node('button','btn btn-small'+(primary?' btn-primary':''),tr(key));
    control.type='button';control.dataset[data]=value;
    control.onclick=click;
    return control;
  }
  let opener;
  function setOpener(fn){opener=fn;}
  function open(id){return opener?.(id);}
  async function workLink(host,kind,id,onOpen=open){
    if(!host || root.TAStore.idKey(id)===undefined)return;
    const identity=owner();
    try{
      const key=await core().linkFor(kind,id);
      if(identity!==owner() || key===null || host.querySelector('[data-session-link]'))return;
      const link=button('回到原创作会话','sessionLink',key,async()=>{
        try{if(identity===owner())await onOpen(key);}catch(e){failure(e);}
      });
      host.append(link);
      return link;
    }catch{/* A missing history link must not interrupt a manuscript editor. */}
  }
  // A detached editor has no live manuscript to reconstruct its history from.
  // Update the stored row under the revision that this window actually opened.
  async function patchHistory(ctx,s,meta,changes,pointer,cache){
    const identity=owner(),stamp=meta.stamp;
    const current=()=>ctx.state===s && s.project===meta && !ctx.controller && inLibrary(s) &&
      identity===owner() && !meta.conflict && meta.stamp===stamp;
    if(!current() || !stamp)return false;
    const patch={};
    if(typeof changes.title==='string' && changes.title.trim())patch.title=changes.title.trim();
    if(typeof changes.pinned==='boolean')patch.pinned=changes.pinned;
    if(!Object.keys(patch).length)return false;
    const live=await core().get(meta.id);
    if(!current())return false;
    if(!belongs(live) || live?.updatedAt!==stamp)
      throw Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
    const saved=await core().save({...live,...patch},stamp);
    if(!current())return false;
    Object.assign(meta,patch,{stamp:saved.updatedAt,updatedAt:saved.updatedAt});
    if(patch.title!==undefined)meta.renamed=true;
    cache(s);remember(pointer,s,meta);
    return true;
  }
  let view={};
  function mount(host,options={}){
    let session=options.session,rows=[],revision=0,acting=false,loaded=false;
    const identity=owner(),current=row=>same(session?.id,row.id);
    if(identity!==view.owner)view={owner:identity};
    const sidebar=node('details','creation-sessions'),body=node('div','session-body');
    const top=node('div','session-actions'),filters=node('div','session-filters'),list=node('div','session-list');
    const busy=()=>acting || (typeof options.busy==='function'?options.busy():options.busy);
    const valid=()=>identity===owner() && sidebar.parentNode===host && host.isConnected;
    sidebar.open=view.open ?? true;
    sidebar.ontoggle=()=>{if(valid())view.open=sidebar.open;};
    sidebar.dataset.sessionId=session?.id ?? '';
    sidebar.append(node('summary',null,tr('创作历史')),body);
    host.querySelector(':scope > .creation-sessions')?.remove();
    host.prepend(sidebar);
    const search=authored('input'),filter=node('select');
    search.type='search';search.dataset.sessionSearch='';search.placeholder=tr('搜索创作会话');
    search.setAttribute('aria-label',search.placeholder);search.value=view.query ?? '';
    filter.dataset.sessionFilter='';filter.setAttribute('aria-label',tr('会话状态'));
    for(const [value,key] of [['all','全部'],['draft','草稿未入库'],['adopted','已入库·可续改']]){
      const option=node('option',null,tr(key));
      option.value=value;filter.append(option);
    }
    filter.value=view.filter ?? 'all';
    filter.onchange=()=>{view.filter=filter.value;paint();};
    search.oninput=()=>{view.query=search.value;paint();};
    filters.append(search,filter);
    const action=(fn,resolve=false)=>async()=>{
      if(!valid() || busy())return;
      acting=true;
      try{
        if((!resolve && await options.beforeAction?.()===false) || !valid())return;
        await fn();
      }catch(e){failure(e);}
      finally{acting=false;}
    };
    for(const [kind,key] of [['character','+ 新建创作'],['pair-refine','+ 新精修']]){
      top.append(button(key,'sessionNew',kind,action(()=>options.onNew?.(kind)),kind==='character'));
    }
    const clear=button('清理已入库会话','sessionClear','',action(async()=>{
      if(!await confirm('清理已入库会话','只删除已入库会话和记忆，资料库中的作品会保留。'))return;
      const ids=await core().clearArchived();
      if(valid()){await options.onDeleted?.(ids);await refresh();}
    }));
    if(!root.TALibraryDB?.database?.())body.append(node('p','help',tr('本机存储不可用，会话仅在当前窗口中保留。')));
    const warning=node('div','session-actions'),fork=button('另存为新会话','sessionFork','',action(()=>options.onFork?.(),true));
    warning.dataset.sessionConflict='';warning.setAttribute('role','alert');warning.hidden=!session?.conflict;
    warning.append(node('p',null,tr('创作会话已在别处更新，请重新打开。')),...(options.readOnly?[]:[fork]),
      button('重新读取最新会话','sessionReload','',action(()=>options.onOpen?.(session.id),true)));
    body.append(top,warning,filters,list,clear);
    if(busy())for(const el of body.querySelectorAll('button,textarea'))el.disabled=true;
    async function confirm(key,detail,content){
      const answer=await ui().ask({title:tr(key),body:tr(detail),content,
        actions:[{id:'cancel',label:tr('取消')},{id:'yes',label:tr(key),kind:'btn-primary'}]});
      return answer==='yes' && valid();
    }
    async function patch(row,changes){
      if(current(row))await options.onChange?.(changes);
      else{
        const live=await core().get(row.id);
        if(live?.updatedAt!==row.updatedAt)throw Error('创作会话已在别处更新，请重新打开。');
        await core().save({...live,...changes});
      }
      if(valid())await refresh();
    }
    async function rename(row){
      const field=node('label','field'),input=authored('input');
      input.value=title(row);input.dataset.sessionTitle='';
      field.append(node('span','field-label',tr('会话名称')),input);
      if(await confirm('重命名','输入新的会话名称。',field) && input.value.trim())await patch(row,{title:input.value.trim()});
    }
    async function remove(row){
      const content=node('div');content.append(authored('strong',null,title(row)));
      if(!await confirm('删除会话','只删除这条会话和记忆，资料库中的作品会保留。',content))return;
      const expected=current(row)?session.updatedAt:row.updatedAt;
      await core().remove(row.id,expected);
      if(valid()){await options.onDeleted?.([row.id]);await refresh();}
    }
    function item(row){
      const selected=current(row);
      const card=node('article','session-item'+(selected?' is-current':''));
      const openButton=button('回到原创作会话','sessionOpen',row.id,action(()=>options.onOpen?.(row.id),true));
      openButton.classList.add('session-title');
      const name=authored('strong',null,title(row));
      openButton.replaceChildren(name,node('small',null,tr(stages[row.status])));
      if(selected){card.setAttribute('aria-current','true');openButton.setAttribute('aria-current','true');}
      const tools=node('div','session-actions');
      const pin=button(row.pinned?'取消置顶':'置顶','sessionPin',row.id,action(()=>patch(row,{pinned:!row.pinned})));
      pin.setAttribute('aria-pressed',String(row.pinned));
      tools.append(pin,button('重命名','sessionRename',row.id,action(()=>rename(row))),
        button('删除','sessionDelete',row.id,action(()=>remove(row))));
      card.append(openButton,tools);
      if(typeof options.busy==='function'?options.busy():options.busy)
        for(const control of card.querySelectorAll('button'))control.disabled=true;
      return card;
    }
    function paint(){
      const q=search.value.trim().toLocaleLowerCase(),filterValue=filter.value;
      const matches=rows.filter(row=>(filterValue==='all' || (filterValue==='adopted')===(row.status==='adopted'))
        && (!q || title(row).toLocaleLowerCase().includes(q) || row.brief?.toLocaleLowerCase().includes(q)));
      matches.sort((a,b)=>Number(b.pinned)-Number(a.pinned) || Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
      const previous=list.scrollTop;
      list.replaceChildren(...matches.map(item));
      if(!matches.length)list.append(node('p','help',tr(rows.length?'没有匹配的会话。':'还没有创作会话。')));
      list.scrollTop=previous;
      clear.hidden=!rows.some(row=>row.status==='adopted');
    }
    async function refresh(latest){
      if(!valid())return;
      if(latest && (!session || same(session.id,latest.id)))session=latest;
      warning.hidden=!session?.conflict;
      const generation=++revision;
      try{
        // Frequent keystroke saves already carry the updated metadata. Avoid
        // walking all large manuscripts on every edit to the active session.
        if(!latest || !loaded){
          const saved=await core().summaries();
          if(!valid() || generation!==revision)return;
          rows=saved;loaded=true;
        }
        if(session && session.stamp!==null){
          const index=rows.findIndex(current);
          if(index<0)rows.unshift(session);
          else if(session.updatedAt>=rows[index].updatedAt)rows[index]={...rows[index],...session};
        }
        paint();
      }catch(e){if(valid() && generation===revision)failure(e);}
    }
    void refresh();
    return {refresh,readDigest:()=>structuredClone(session?.memoryDigest ?? core().create().memoryDigest)};
  }
  root.TACreationSessionsPanel={mount,workLink,setOpener,open,inLibrary,remember,commitQueued,restorePointer,readGuard,patchHistory,
    afterReplacement,switchWriting,checkReferences,discardConflict,staleSelection,
    editForm,selectionValid,checkSelection,restoreEditor,editFor,restoreEditPlan,fork,separate,captureReview,resultMatches,
    readOnly,verifyFirstPair,beginCommit,transaction,resolveView,snapshotView,restoreView,
    isBlankStudioSession,findBlankSession,clearBlankWizard,newSession};
})(globalThis);
