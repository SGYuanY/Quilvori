/* Keep the reviewed entry impact and the destructive action on the same revision. */
(function(root){
  'use strict';
  let opening=false;

  async function review(library,step){
    const ui=root.TAUI, db=root.TALibraryDB;
    const {book,afterBook,entryIds,snapshotSeq,title,body,apply}=step;
    const candidateLibrary={...library,worldBooks:library.worldBooks.map(row=>row===book?afterBook:row)};
    const revision=db.database()?db.revision():root.TAStore.legacyRevision();
    const references=()=>root.TAWorkRestore.entryReferenceChanges(ui.state.lib,book,afterBook.entries || [],ui.state.replyReference);
    const blocked=references();
    const content=step.content || document.createElement('div');content.className='integrity-content';
    const impact=document.createElement('section');content.append(impact);
    if(blocked.length){
      const note=document.createElement('p');note.textContent=ui.t(step.blockedMessage);content.prepend(note);
    }
    let submit,cancel,busy=false,stale=false,refresh=false,writing=false;
    const close=()=>{if(content.isConnected && !writing)cancel.click();};
    const selected=blocked.find(owner=>!owner.set);
    if(selected){
      const source=document.createElement('button');source.type='button';source.className='btn btn-small';
      source.dataset.impactCurrentReply='';source.textContent=ui.t('lore.currentReplySource');
      source.onclick=()=>{if(!writing){close();root.TACreationAssist.openEntryReference(selected);}};impact.before(source);
    }
    const valid=()=>!step.ready || step.ready();
    function validate(){if(submit)submit.disabled=busy || stale || !!blocked.length || !valid();}
    const panel=root.TAEntryImpactPanel.mount(impact,{bookId:book.id,entryIds,snapshotSeq,baselineLibrary:library,candidateLibrary,
      onNavigate:close,onStale:()=>{stale=true;validate();},onRefresh:({reload})=>{
        if(writing)return false;
        if(reload)return root.TAEntryImpactPanel.reopen(book.id,entryIds);
        refresh=true;close();
      }});
    const answer=ui.ask({title,body,content,actions:[{id:'yes',label:title,kind:step.kind},{id:'no',label:ui.t('取消')}]});
    const modal=content.closest('.modal'),modalRoot=modal.parentElement;
    submit=modal.querySelector('[data-act=yes]');cancel=modal.querySelector('[data-act=no]');
    const finish=submit.onclick;
    content.addEventListener('change',validate);validate();
    if(submit.disabled && submit===document.activeElement)cancel.focus();
    submit.onclick=async()=>{
      if(submit.disabled)return;
      busy=true;validate();
      try{
        const latest=await db.assertCurrent(snapshotSeq);
        if(!content.isConnected)return; // Escape or a source link may have closed the review during the read.
        if(latest!==revision || library!==ui.state.lib || ui.state.save!=='saved' || !panel.isCurrent() || references().length){
          panel.invalidate();return;
        }
        if(!valid())return;
        // The library transaction rechecks its revision; restore also checks the snapshot inside that transaction.
        // Keep the dialog in place once writing begins. Escape and source links can still cancel during the read above.
        writing=true;modalRoot.inert=true;
        await apply(candidateLibrary);
        if(content.isConnected)finish();
      }catch(error){
        if(!content.isConnected)return;
        panel.invalidate(error.code==='library-revision',ui.t(error.message));
      }finally{if(writing)modalRoot.inert=false;writing=false;busy=false;validate();}
    };
    try{
      if(await answer==='yes')return 'applied';
      return refresh?'refresh':'cancel';
    }
    finally{panel.dispose();}
  }

  async function run(prepare){
    const identity=root.TALibraryDB.identity();
    let again=false;
    for(;;){
      if(opening || document.querySelector('#modal-root.show'))return false;
      opening=true;
      let answer;
      try{
        const ui=root.TAUI;
        if(ui.state.save!=='saved' && !await ui.flush())throw new Error('资料库已变化，请重新打开。');
        if(root.TALibraryDB.identity()!==identity){ui.toast(ui.t('impact.libraryReplaced'),{kind:'warning'});return false;}
        const library=ui.state.lib,step=await prepare(library,again);
        if(library!==ui.state.lib || ui.state.save!=='saved')throw new Error('资料库已变化，请重新打开。');
        if(document.querySelector('#modal-root.show'))return false;
        answer=review(library,step);
      }finally{opening=false;}
      const result=await answer;
      if(result!=='refresh')return result==='applied';
      again=true;
    }
  }

  root.TAEntryImpactActions={run};
})(globalThis);
