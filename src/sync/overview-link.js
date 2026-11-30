/* Choosing a file identifies a device slot. Manuscript changes use the single-work review. */
(function(root){
  'use strict';
  const stale=()=>new Error('sync.directoryStale');
  async function confirm(result,view,source,active=()=>true,reuseBase=false){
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
      if(view.bound && previous && previous.target===target && previous.name===location.name){
        source.remember?.(file.key,previous.stamp);return previous;
      }
      // A coincidentally matching name or portable locator has no shared base.
      // An identical last-confirmed edition may carry its content baseline,
      // but the old file's undo receipt and embedded book ownership stay behind.
      const next={name:location.name,hash:location.hash,mode:target?'desktop':'web',target,base:null,stamp:root.TAStore.uid('link')};
      if(previous?.base && !previous.needsVerify && (reuseBase || (view.sameEdition && previous.hash===location.hash))){
        for(const field of ['base','hash','checkedAt','nativeFields','variant','baseArt','baseLocalArt','localArtId','localArtHash']){
          if(Object.hasOwn(previous,field))next[field]=previous[field];
        }
      }
      await ui.commitLibrary(lib,[],false,null,{scopes:[['meta']],fileBinding:{kind,id,expected:previous?.stamp ?? null,next}});
      if(active())source.remember?.(file.key,next.stamp);
      return next;
    });
  }
  root.TASyncOverviewLink={confirm};
})(globalThis);
