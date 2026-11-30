/* Device-local link and two-phase write-back for standalone ST world books. */
(function(root) {
  'use strict';
  const ui=()=>root.TAUI;
  const core=()=>root.TAWorldSync;
  const db=()=>root.TALibraryDB;
  const native=()=>root.nijanDesktop;
  const fault=(code,detail='')=>Object.assign(new Error(code),{code,detail});
  const live=id=>root.TAStore.byId(ui().state.lib.worldBooks,id);
  const binding=id=>db().worldBinding(id);
  const limit=32*1024*1024;
  const withBook=(id,task)=>root.TAFileSync.withWork('world',id,task);

  function agreed(before) {
    const current=live(before.id);
    if(!current || !core().same(current,before))throw fault('sync.staleWork');
    return current;
  }
  function keepReferences(before,next) {
    const state=ui().state;
    const refs=[...(state.lib.quickReplySets || []).map(set=>set.workSource),state.replyReference];
    for(const reference of refs){
      if(reference?.bookId==null || String(reference.bookId)!==String(before.id))continue;
      for(const id of reference.entryIds || []){
        const old=root.TAStore.byId(before.entries,id);
        if(old && !root.TAStore.byId(next.entries,id))throw fault('sync.referenced',old.comment || String(id));
      }
    }
  }
  // Include the local-only entry IDs and links in the restart guard. IndexedDB readers
  // may return object fields in a different order from the original editor.
  function workHash(book) {
    const normalized=root.TAStore.verify({worldBooks:[book]}).worldBooks[0];
    return root.TAFileSync.jsonHash(normalized);
  }
  async function save(before,old,value,updated,reason,fileChanges=[],verifiedDownload) {
    const current=agreed(before), lib=ui().state.lib;
    const record=value ? {...value,stamp:root.TAStore.uid('link')} : null;
    const worldSync={id:current.id,expected:old?.stamp ?? null,next:record,verifiedDownload};
    if(updated && (!core().same(current,updated) || fileChanges.length)){
      keepReferences(current,updated);
      const next={...lib,worldBooks:lib.worldBooks.map(item=>item.id===current.id ? updated : item)};
      await root.TAHistory.commitWorks(next,[['worldBooks',before]],{reason,historyRequired:true,
        recordChanges:true,fileChanges,scopes:[['worldBooks',current.id]],worldSync});
    }else{
      await ui().commitLibrary(lib,[],false,null,{scopes:[['meta']],worldSync});
    }
    return record;
  }
  async function choose(record,selectedFile) {
    if(native()?.worldSyncPick){
      return record?.target ? native().worldSyncRead(record.target) : native().worldSyncPick();
    }
    const file=selectedFile ?? await ui().pickFile('.json,application/json');
    if(!file)return null;
    if(record && record.name!==file.name)throw fault('sync.filename',record.name);
    if(file.size>limit)throw fault('world-sync-too-large');
    const bytes=typeof file.arrayBuffer==='function' ? new Uint8Array(await file.arrayBuffer()) : null;
    let document;
    try {
      const text=bytes ? new TextDecoder().decode(bytes) : await file.text();
      document=JSON.parse(text.replace(/^\uFEFF/,''));
    }
    catch {throw fault('world-sync-invalid');}
    core().validate(document);
    return {name:file.name,document,slot:root.TAFileSync.webSlot(file),...(bytes?{hash:await root.TAFileSync.digest(bytes)}:{})};
  }
  function context(record,file) {
    return {mode:file.target?'desktop':'web',name:file.name,target:file.target ?? null,...(file.slot?{slot:file.slot}:{}),
      base:record?.base ?? null,hash:record?.hash ?? null,checkedAt:record?.checkedAt ?? null,
      lastWrite:record?.lastWrite ?? null,needsVerify:record?.needsVerify ?? false,nativeFields:record?.nativeFields===true};
  }
  function confirmed(record,file) {
    return {...context(record,file),base:file.document,hash:file.hash ?? null,checkedAt:Date.now(),needsVerify:false,nativeFields:true};
  }
  function usesLegacyAliases(document) {
    return Object.values(document?.entries || {}).some(entry=>
      typeof entry.content==='string' && entry.content.trimStart().startsWith('{') ||
      ['body','正文','条目名','触发关键词','name','secondary_keys','insertion_order'].some(key=>Object.hasOwn(entry,key)) ||
      entry.extensions && (entry.position!=null && entry.extensions.position!=null ||
        entry.outletName!=null && entry.extensions.outlet_name!=null));
  }
  async function flush() {
    if(!await ui().flush())throw fault('sync.staleWork');
  }
  async function inspect(id,selectedFile) {
    await flush();
    const before=structuredClone(live(id));
    if(!before)throw fault('sync.staleWork');
    const record=await binding(id);
    if(record?.target)await db().assertFileOwner?.('worldBooks',before.id,record);
    const file=await choose(record,selectedFile);
    if(!file)return null;
    if(record?.needsVerify && file.name!==record.name)throw fault('sync.awaitDownload');
    if(!record?.target)await db().assertFileOwner?.('worldBooks',before.id,file);
    core().validate(file.document);
    if(record?.pending){
      const result=await recover(before,record,file);
      if(result.finished)return {recovered:result.message};
      return preview(before,result.record,file,result.message);
    }
    return preview(before,record,file,'');
  }
  async function comparisonBase(record,document) {
    if(record?.needsVerify){
      // Browsers cannot observe whether a download was installed. Older pending links
      // lack a fingerprint and must also ask the user about divergent fields.
      const matches=record.downloadHash && record.downloadHash===await root.TAFileSync.jsonHash(document);
      return matches ? document : null;
    }
    return record && !record.nativeFields && usesLegacyAliases(record.base) ? null : record?.base ?? null;
  }
  async function preview(before,record,file,message) {
    const base=await comparisonBase(record,file.document);
    agreed(before);
    const verificationMismatch=!!(record?.needsVerify && !base);
    return {before,record,file,message:verificationMismatch?'sync.awaitDownload':message,verificationMismatch,
      plan:core().review(base,before,file.document,file.name),base};
  }
  async function apply(view,choices) {
    const {before,record,file,plan}=view;
    agreed(before);
    if(record?.needsVerify && (!record.downloadHash || record.downloadHash!==await root.TAFileSync.jsonHash(file.document)))throw fault('sync.awaitDownload');
    const verifiedDownload=record?.needsVerify?record.downloadHash:undefined;
    const result=core().resolve(plan,choices);
    root.TAStore.verify({worldBooks:[result.book]});
    keepReferences(before,result.book);
    const changedFile=!core().same(result.document,file.document);
    if(!db().database()){
      if(file.target)throw fault('sync.storage');
      ui().downloadJson(file.name,result.document);
      return 'sync.downloadOnly';
    }
    if(!file.target){
      const lastCommon=view.base ?? (record?.downloadHash ? record.base : null);
      const next=changedFile ? {...context(record,file),base:lastCommon,needsVerify:true,nativeFields:true,
        downloadHash:await root.TAFileSync.jsonHash(result.document)} : confirmed(record,file);
      await save(before,record,next,result.book,'同步世界书前',[],verifiedDownload);
      if(changedFile)ui().downloadJson(file.name,result.document);
      return changedFile?'sync.exported':'sync.matched';
    }
    if(!changedFile){
      const latest=await native().worldSyncRead(file.target);
      if(latest.hash!==file.hash)throw fault('world-sync-changed');
      await save(before,record,confirmed(record,latest),result.book,'同步世界书前',[],verifiedDownload);
      return 'sync.matched';
    }
    const fileChanges=plan.rows.filter(row=>(choices[row.key] || row.kind)==='local').map(row=>({
      side:'file',path:row.uid==null?row.field:(row.label || '#'+row.uid)+' / '+row.field,
      ...(row.diskPresent?{before:row.disk}:{}),...(row.localPresent?{after:row.local}:{}),
    }));
    const pending={operationId:crypto.randomUUID(),kind:'write',expectedWork:await workHash(before),book:result.book,fileChanges};
    const staged=await save(before,record,{...(verifiedDownload?confirmed(record,file):context(record,file)),base:view.base,nativeFields:true,pending},null,null,[],verifiedDownload);
    const readback=await native().worldSyncWrite(file.target,file.hash,result.document,pending.operationId);
    if(!core().same(readback.document,result.document))throw fault('world-sync-recovery');
    const outcome=await recover(before,staged,readback);
    if(!outcome.finished)throw fault('sync.recheck');
    return outcome.message;
  }
  // A crash can occur between replacing the file and committing the local manuscript.
  // Only complete the reviewed edit if both the durable native receipt and the local
  // manuscript still match. Otherwise compare again from the last common version.
  async function recover(before,record,file) {
    const job=record.pending, receipt=file.receipt;
    const applied=receipt?.operationId===job.operationId && receipt.kind===job.kind && receipt.hash===file.hash;
    const next=context(record,file);
    if(applied && job.kind==='restore'){
      next.lastWrite=null;
      await save(before,record,next);
      return {finished:true,message:'sync.restored'};
    }
    let compatible=applied && await workHash(before)===job.expectedWork;
    if(compatible && !record.nativeFields && usesLegacyAliases(file.document) && core().hasLocalChanges(file.document,job.book,file.name))compatible=false;
    if(compatible){
      try {keepReferences(before,job.book);}
      catch(error){if(error.code!=='sync.referenced')throw error;compatible=false;}
    }
    if(compatible){
      const nextConfirmed={...confirmed(record,file),lastWrite:job.operationId};
      await save(before,record,nextConfirmed,job.book,'同步世界书前',job.fileChanges);
      return {finished:true,message:'sync.written'};
    }
    if(applied)next.lastWrite=job.operationId;
    const cleared=await save(before,record,next);
    return {finished:false,record:cleared,message:'sync.recheck'};
  }
  function canRestore(record,file) {
    return !!(record?.lastWrite && !record.pending && file?.canRestore &&
      file.receipt?.operationId===record.lastWrite && file.receipt.hash===file.hash);
  }
  async function restore(before,record,file) {
    if(!canRestore(record,file))throw fault('world-sync-no-backup');
    const pending={kind:'restore',operationId:crypto.randomUUID()};
    const staged=await save(before,record,{...record,pending});
    const readback=await native().worldSyncRestore(record.target,file.hash,pending.operationId);
    const result=await recover(before,staged,readback);
    if(!result.finished)throw fault('sync.recheck');
    return result.message;
  }
  async function unlink(id,record) {
    const before=live(id);if(!before || !record)throw fault('sync.staleWork');
    await save(before,record,null);
  }
  // Hold the per-work lock only for reading/recovery or applying confirmed choices.
  // An editor reopened during a write must not clear a live job as an interrupted one.
  root.TAWorldSyncSession={
    binding,canRestore,comparisonBase,
    inspect:(id,selectedFile)=>withBook(id,()=>inspect(id,selectedFile)),
    apply:(view,choices)=>withBook(view.before.id,()=>apply(view,choices)),
    restore:(before,record,file)=>withBook(before.id,()=>restore(before,record,file)),
    unlink:(id,record)=>withBook(id,()=>unlink(id,record)),
  };
})(globalThis);
