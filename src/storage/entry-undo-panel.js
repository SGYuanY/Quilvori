// Keep conflict decisions and reference checks attached to the reviewed edit.
(function(root){
  'use strict';
  const ui=()=>root.TAUI,store=()=>root.TAStore,tr=key=>ui().t(key);
  function entryFor(book,step){
    return store().byId(book.entries,step.kind==='edit'?step.id:step.entry.id);
  }
  function canRemoveReferences(book,next){
    const state=ui().state;
    const used=root.TAWorkRestore.entryReferenceChanges(state.lib,book,next,state.replyReference);
    if(!used.length)return true;
    const owners=used.map(({set})=>set?(set.name || String(set.id))+' · '+ui().t('workPage.libraryId',{id:set.id}):tr('lore.currentReplySource'));
    ui().toast(tr('lore.entryInUse')+' '+owners.join(' / '),{id:'entry-references',kind:'warning',duration:12000,
      action:{label:tr('lore.openReplySource'),onClick:()=>root.TACreationAssist.openEntryReference(used[0])}});
    return false;
  }
  function conflictDialog(book,step){
    const row=entryFor(book,step),edit=step.kind==='edit';
    const other=row || (!edit && step.entry.stUid!=null && book.entries.find(entry=>store().sameId(entry.stUid,step.entry.stUid)));
    const restoreFields=edit && row && (step.stUid==null || store().sameId(step.stUid,row.stUid));
    const content=document.createElement('div');content.className='integrity-content';content.dataset.entryUndoConflict='';
    const label=document.createElement('strong');label.dataset.noTranslate='';
    label.textContent=(other?.comment || step.entry?.comment || tr('未命名'))+' · #'+(edit?step.id:step.entry.id);content.append(label);
    function version(title,value){
      const section=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('pre');
      summary.textContent=tr(title);text.dataset.noTranslate='';text.textContent=value===undefined?'—':JSON.stringify(value,null,2);
      section.className='revision-diff';section.append(summary,text);content.append(section);
    }
    const key=field=>field.group ? field.group+'.'+field.key : field.key;
    version('当前稿',edit && row?Object.fromEntries(step.changes.map(c=>[key(c),root.TAEntryUndo.fieldValue(row,c)])):other || undefined);
    version('修改前',edit?Object.fromEntries(step.changes.map(c=>[key(c),c.before])):step.kind==='remove'?step.entry:undefined);
    const actions=[{id:'cancel',label:tr('取消')},{id:'skip',label:tr('lore.undoSkip')}];
    if(restoreFields)actions.push({id:'restore-fields',label:tr('lore.undoRestoreFields')});
    return ui().ask({title:tr('lore.undoConflict'),body:tr('lore.undoReview'),content,actions});
  }
  async function apply(bookId,stack){
    const state=ui().state,step=stack.at(-1);
    if(!step){ui().toast(tr('没有可撤销的世界书修改'));return;}
    const live=()=>store().byId(state.lib.worldBooks,bookId);
    const book=live(),stillOpen=()=>state.route==='lore' && store().sameId(state.sel.book,bookId) &&
      state.loreUndo?.get(bookId)===stack && stack.at(-1)===step && live()===book;
    if(!book || !stillOpen())return;
    try{
      let next;
      try{next=root.TAEntryUndo.undo(book.entries,step);}
      catch(error){
        // A conflicting outline step must stay on top. Single-entry force
        // and skip actions cannot safely resolve a partial batch or move.
        if(error.message!=='lore.undoConflict' || step.kind==='outline')throw error;
        const reviewed=structuredClone(entryFor(book,step));
        const choice=await conflictDialog(book,step);
        if(choice!=='skip' && choice!=='restore-fields')return;
        await root.TALibraryDB.assertCurrent();
        if(!stillOpen() || !store().sameValue(reviewed,entryFor(book,step)))throw new Error('资料库已变化，请重新打开。');
        if(choice==='skip'){stack.pop();return;}
        next=root.TAEntryUndo.undo(book.entries,step,true);
      }
      if(next!==book.entries){
        if(!canRemoveReferences(book,next))return;
        const lib=state.lib;
        const candidate={...lib,worldBooks:lib.worldBooks.map(row=>row===book?{...book,entries:next}:row)};
        await ui().commitLibrary(candidate,[],false,null,{scopes:[['worldBooks',book.id]]});
      }
      if(stack.at(-1)===step)stack.pop();
      if(state.route!=='lore' || !store().sameId(state.sel.book,bookId))return;
      if(store().byId(next,state.sel.entry))ui().renderStage();
      else ui().openAddress(root.TASearch.href({kind:'book',id:bookId,selectOnly:true}));
    }catch(error){ui().toast(tr(error.message),{kind:'warning'});}
  }
  root.TAEntryUndoPanel={apply};
})(globalThis);
