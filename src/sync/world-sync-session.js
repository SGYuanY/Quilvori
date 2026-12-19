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
  const withBook=(id,task)=>root.TAFileSync.withWork('world',live(id)?.id ?? id,task);

  function agreed(before) {
    const current=live(before.id);
    if(!current || !core().same(current,before))throw fault('sync.staleWork');
    return current;
  }
  function keepReferences(before,next) {
    const state=ui().state;
    const refs=(state.lib.quickReplySets || []).map(set=>set.workSource);
    // Automatic scope keeps the previous checkbox selection only for the editor.
    if(state.replyReference && state.replyReference.scope!=='relevant')refs.push(state.replyReference);
    for(const reference of refs){
      if(!root.TAStore.sameId(reference?.bookId,before.id))continue;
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
    if(record && updated)record.stickerPackId=root.TAStore.idKey(updated.stickerPackId) ?? null;
    const worldSync={id:current.id,expected:old?.stamp ?? null,next:record,verifiedDownload};
    if(updated && (!core().same(current,updated) || fileChanges.length)){
      keepReferences(current,updated);
      const next={...lib,worldBooks:lib.worldBooks.map(item=>root.TAStore.sameId(item.id,current.id) ? updated : item)};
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
      ...(record?.stickerPackId!==undefined?{stickerPackId:record.stickerPackId}:{}),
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
  // Both native editors use the same claim transaction as the sync overview.
  // Authorizing a transfer does not imply agreement on any manuscript changes.
  async function claim(kind,before,record,chooseFile,authorize,check) {
    // Inspect an existing claim before a native read can reconcile a journal
    // that belongs to another work. New picks are validated before transfer.
    let file=record?.target ? null : await chooseFile();
    const id=before.id,identity=record?.target ? record : file;
    if(!identity)return null;
    let owners=[];
    try {await db().assertFileOwner?.(kind,id,identity);}
    catch(error){
      if(error.code!=='sync.otherOwner' || !authorize || !error.owners?.length)throw error;
      owners=error.owners;
    }
    if(owners.some(owner=>owner.busy)){
      await authorize({kind,id,owners,name:identity.name,busy:true});
      return null;
    }
    file ??= await chooseFile();
    if(!file)return null;
    if(!owners.length)return {file,record};
    const accepted=await authorize({kind,id,owners,name:file.name,busy:false});
    if(accepted!==true && typeof accepted!=='function')return null;
    if(!db().database())throw fault('sync.storage');
    if(file.target){
      const read=kind==='characters'?'cardSyncRead':'worldSyncRead';
      const fresh=await native()[read](file.target);
      if(fresh.target!==file.target || fresh.hash!==file.hash || fresh.name!==file.name)throw fault('sync.staleWork');
    }
    check();
    // The panel supplies its live-selection check with the confirmation.
    if(typeof accepted==='function' && !accepted())return null;
    const target=file.target ?? null;
    const next={...(record || {base:null,hash:file.hash ?? null}),mode:target?'desktop':'web',
      name:file.name,target,stamp:root.TAStore.uid('link')};
    if(file.slot)next.slot=file.slot;
    const fileBinding={kind,id,expected:record?.stamp ?? null,next,releaseOwners:owners};
    await ui().commitLibrary(ui().state.lib,[],false,null,{scopes:[['meta']],fileBinding});
    root.TAPairReviewPanel?.noteTransfer?.(ui().state.lib,{kind,id,owners});
    return {file,record:next};
  }
  function numberedBook(book) {
    if(!book)return null;
    const ids=root.TAFormats.entryNumbers(book.entries);
    return {...book,entries:book.entries.map((entry,index)=>{
      if(entry.stUid==null)return {...entry,stUid:ids[index]};
      if(!root.TAStore.sameId(entry.stUid,ids[index]))throw fault('sync.uid');
      return entry;
    })};
  }
  function exportName(value,maxBytes) {
    let name=ui().safeName(value).replace(/[\x00-\x1f\x7f]/g,'_').replace(/^[.\s]+|[.\s]+$/g,'') || '_';
    if(/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name))name='_'+name;
    const characters=Array.from(name.toWellFormed?.() ?? name);
    while(new TextEncoder().encode(characters.join('')).length>maxBytes)characters.pop();
    return characters.join('').replace(/[.\s]+$/g,'') || '_';
  }
  async function exportWork(kind,before,record,options,prepare,check,commit) {
    const desktop=native()?.[kind==='characters'?'cardSyncQuickExport':'worldSyncQuickExport'];
    const extension=kind==='characters'?(options.extension ?? '.png'):'.json';
    if(!['.png','.json'].includes(extension))throw fault('card.format');
    if(desktop){
      if(!db().database())throw fault('sync.storage');
      if(record?.pending)throw fault('overview.finishPending');
      if(record?.needsVerify)throw fault('sync.awaitDownload');
      if(record && !await options.confirmRelink?.(record.name))return null;
    }
    const name=exportName(before.name,desktop?235:204),bytes=await prepare(extension,!!desktop);
    check();
    if(options.active && !options.active())return null;
    if(!desktop){
      // The browser cannot enumerate the download directory or issue a grant.
      const file=name+' ('+(root.crypto?.randomUUID?.() || root.TAStore.uid('export'))+')'+extension;
      ui().downloadBlob(file,new Blob([bytes],{type:extension==='.png'?'image/png':'application/json'}));
      return {name:file,target:null};
    }
    const result=await desktop(name,extension,bytes,!!options.changeFolder);
    if(!result)return null;
    try {
      if(!result.target || result.hash!==await root.TAFileSync.digest(bytes))throw fault('sync.staleWork');
      check();
      await commit(result);
    }catch(error){
      throw Object.assign(fault('sync.exportUnlinked'),{exported:result,cause:error});
    }
    return result;
  }
  async function quickExport(id,options) {
    await flush();
    const before=structuredClone(live(id));
    if(!before)throw fault('sync.staleWork');
    const record=await binding(before.id),book=numberedBook(before);
    let document;
    return exportWork('worldBooks',before,record,options,()=>{
      const data=root.TAFormats.bookToWorldInfo(book);
      const name=core().stickerName(book);
      if(name!==undefined)data.stickerPack=name;
      document=core().validate(JSON.parse(JSON.stringify(data)));
      return new TextEncoder().encode(JSON.stringify(document,null,2));
    },()=>agreed(before),result=>save(before,record,confirmed(null,{...result,document}),book,'同步世界书前'));
  }
  Object.assign(root.TAFileSync,{claim,exportWork,numberedBook});
  async function inspect(id,selectedFile,authorize) {
    await flush();
    const before=structuredClone(live(id));
    if(!before)throw fault('sync.staleWork');
    const prior=await binding(before.id);
    const selected=await claim('worldBooks',before,prior,async()=>{
      const file=await choose(prior,selectedFile);
      if(!file)return null;
      if(prior?.needsVerify && file.name!==prior.name)throw fault('sync.awaitDownload');
      core().validate(file.document);
      return file;
    },authorize,()=>agreed(before));
    if(!selected)return null;
    const {record,file}=selected;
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
      plan:core().review(base,before,file.document,file.name,record?.stickerPackId),base,stickerName:core().stickerName(before)};
  }
  async function apply(view,choices) {
    const {before,record,file,plan}=view;
    agreed(before);
    if(view.stickerName!==core().stickerName(before))throw fault('sync.staleWork');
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
    if(compatible && !record.nativeFields && usesLegacyAliases(file.document) && core().hasLocalChanges(file.document,job.book,file.name,record.stickerPackId))compatible=false;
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
    binding,canRestore,comparisonBase,keepReferences,
    quickExport:(id,options={})=>withBook(id,()=>quickExport(id,options)),
    inspect:(id,selectedFile,authorize)=>withBook(id,()=>inspect(id,selectedFile,authorize)),
    apply:(view,choices)=>withBook(view.before.id,()=>apply(view,choices)),
    restore:(before,record,file)=>withBook(before.id,()=>restore(before,record,file)),
    unlink:(id,record)=>withBook(id,()=>unlink(id,record)),
  };
})(globalThis);
