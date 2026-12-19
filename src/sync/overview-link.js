/* Choosing a file identifies a device slot. Manuscript changes use the single-work review. */
(function(root){
  'use strict';
  const stale=()=>new Error('sync.directoryStale');
  function askTransfer(host,{kind,id,name,owners},active) {
    const t=root.TAUI.t, label=root.TAFileSync.ownerLabel;
    const box=document.createElement('fieldset'),title=document.createElement('legend'),intro=document.createElement('p'),list=document.createElement('ul');
    box.dataset.overviewTransfer='';title.textContent=t('sync.transferLink');
    intro.textContent=t('sync.transferPreview',{file:name,work:label({kind,id})});
    for(const owner of owners){const item=document.createElement('li');item.textContent=label(owner);list.append(item);}
    const cancel=document.createElement('button'),transfer=document.createElement('button');
    cancel.type=transfer.type='button';cancel.className='btn btn-small';transfer.className='btn btn-danger';
    cancel.dataset.transferCancel='';transfer.dataset.transferConfirm='';cancel.textContent=t('取消');transfer.textContent=t('sync.transferLink');
    box.append(title,intro,list,cancel,transfer);host.append(box);cancel.focus();
    return new Promise(resolve=>{
      const observe=new MutationObserver(()=>{if(!box.isConnected || !active())finish(false);});
      function finish(approved){observe.disconnect();box.remove();resolve(approved);}
      cancel.onclick=()=>finish(false);transfer.onclick=()=>finish(active());
      observe.observe(document.body,{subtree:true,childList:true});
    });
  }
  async function confirm(result,view,source,active=()=>true,reuseBase=false,authorizeTransfer){
    const {kind,id,file}=view;
    const db=root.TALibraryDB;
    if(!db.database())throw new Error('完整工作状态需要 IndexedDB');
    if(!file || !source || !['characters','worldBooks'].includes(kind))throw stale();
    return root.TAFileSync.withWork(kind==='characters'?'card':'world',id,async()=>{
      await result.checkCurrent();
      const previous=await db.workBinding(kind,id);
      if(!active() || (previous?.stamp ?? null)!==(view.stamp ?? null))throw stale();
      if(previous?.pending)throw new Error('overview.finishPending');
      const location=await source.confirm(file.key,file.hash);
      if(!active() || location?.name!==file.name || location.hash!==file.hash)throw stale();
      if(location.pending)throw new Error('overview.finishPending');
      await result.checkCurrent();
      const ui=root.TAUI,lib=ui.state.lib;
      if(!active() || !root.TAStore.byId(lib[kind],id))throw stale();
      const target=location.target ?? null;
      const slot=!target && location.slot?(location.slot.startsWith('web-')?location.slot:'web-'+location.slot):null;
      const owners=await db.fileOwners(kind,id,{target,slot});
      if(!active())throw stale();
      if(owners.length){
        if(owners.some(owner=>owner.busy) || !authorizeTransfer){
          const key=owners.some(owner=>owner.busy)?'sync.ownerBusy':'sync.otherOwner';
          throw new Error(ui.t(key)+' '+owners.map(root.TAFileSync.ownerLabel).join(', '));
        }
        if(!await authorizeTransfer({kind,id,name:location.name,owners}))return null;
        if(!active())throw stale();
        const confirmed=await source.confirm(file.key,file.hash);
        if(confirmed.hash!==location.hash || confirmed.target!==location.target || confirmed.slot!==location.slot || confirmed.pending)throw stale();
        await result.checkCurrent();
        if(!active())throw stale();
      }
      if(!owners.length && view.bound && previous && previous.target===target && previous.name===location.name){
        source.remember?.(file.key,previous.stamp);return previous;
      }
      // A coincidentally matching name or portable locator has no shared base.
      // An identical last-confirmed edition may carry its content baseline,
      // but the old file's undo receipt and embedded book ownership stay behind.
      let next={name:location.name,hash:location.hash,mode:target?'desktop':'web',target,base:null,stamp:root.TAStore.uid('link')};
      if(previous?.needsVerify){
        // Selecting a position does not verify an installed download. Retain its actual receipt and portrait baselines.
        if(previous.name!==location.name)throw new Error('sync.awaitDownload');
        next={...previous,target,mode:next.mode,stamp:next.stamp};delete next.slot;delete next.lastWrite;
      }else if(previous?.base && (reuseBase || (view.sameEdition && previous.hash===location.hash))){
        for(const field of ['base','hash','checkedAt','nativeFields','variant','baseArt','baseLocalArt','localArtId','localArtHash','generatedPortrait']){
          if(Object.hasOwn(previous,field))next[field]=previous[field];
        }
      }
      if(slot)next.slot=slot;
      await ui.commitLibrary(lib,[],false,null,{scopes:[['meta']],fileBinding:{kind,id,expected:previous?.stamp ?? null,next,releaseOwners:owners}});
      root.TAPairReviewPanel?.noteTransfer?.(lib,{kind,id,owners});
      if(active())source.remember?.(file.key,next.stamp);
      return next;
    });
  }
  root.TASyncOverviewLink={confirm,askTransfer,tagFile:root.TAFileSync.tagFile};
})(globalThis);
