/* Device-local journal for a single explicitly selected character PNG or JSON. */
(function(root) {
  'use strict';
  const ui=()=>root.TAUI, db=()=>root.TALibraryDB, core=()=>root.TACardSync, images=()=>root.TACardPortraits;
  const byId=(rows,id)=>root.TAStore.byId(rows,id);
  const fault=code=>Object.assign(new Error(code),{code});
  const cardId=id=>byId(ui().state.lib.characters,id)?.id ?? id;
  const binding=id=>db().workBinding('characters',cardId(id));
  const same=(a,b)=>core().same(a,b);
  const cache=new WeakMap();
  const withCard=(id,task)=>root.TAFileSync.withWork('card',cardId(id),task);

  function current(id) {
    const lib=ui().state.lib,card=byId(lib.characters,id);
    if(!card)throw fault('sync.staleWork');
    return {card,book:byId(lib.worldBooks,card.embeddedBookId ?? card.source?.embeddedBookId),
      asset:byId(lib.assets,card.avatarAssetId)};
  }
  function agreed(snapshot) {
    if(!same(current(snapshot.card.id),snapshot))throw fault('sync.staleWork');
  }
  function assetHash(asset) {
    if(!asset?.dataUrl)return null;
    let item=cache.get(asset);
    if(item?.data!==asset.dataUrl){
      item={data:asset.dataUrl,hash:root.TAFileSync.digest(new TextEncoder().encode(asset.dataUrl))};
      cache.set(asset,item);
    }
    return item.hash;
  }
  async function workHash(snapshot) {
    const lib=root.TAStore.verify({characters:[snapshot.card],worldBooks:snapshot.book?[snapshot.book]:[]});
    return root.TAFileSync.jsonHash([lib.characters[0],lib.worldBooks[0] ?? null,await assetHash(snapshot.asset)]);
  }
  async function choose(record,selectedFile) {
    const native=root.nijanDesktop;
    if(native?.cardSyncPick)return record?.target ? native.cardSyncRead(record.target) : native.cardSyncPick();
    const file=selectedFile ?? await ui().pickFile('.png,.json,image/png,application/json');
    if(!file)return null;
    if(record && record.name!==file.name)throw fault('sync.filename');
    if(file.size>64*1024*1024)throw fault('card-sync-too-large');
    const bytes=new Uint8Array(await file.arrayBuffer());
    return {name:file.name,bytes,hash:await root.TAFileSync.digest(bytes),slot:root.TAFileSync.webSlot(file)};
  }
  function link(record,file) {
    const clean={...record,name:file.name,target:file.target ?? null,mode:file.target?'desktop':'web'};
    if(file.slot)clean.slot=file.slot;
    else if(record?.target!==file.target)delete clean.slot;
    delete clean.pending;
    return clean;
  }
  async function persist(snapshot,record,next,job,asset,verifiedDownload) {
    const lib=ui().state.lib,card=snapshot.card;
    const fileBinding={kind:'characters',id:card.id,expected:record?.stamp ?? null,verifiedDownload,
      bookGuard:job?.bookGuard ?? next?.pending?.bookGuard,
      next:next ? {...next,stamp:root.TAStore.uid('link')} : null};
    agreed(snapshot);
    if(!job) {
      await ui().commitLibrary(lib,[],false,null,{fileBinding,scopes:[['meta']]});
      return fileBinding.next;
    }
    const targets=[['characters',card]],scopes=[['characters',card.id]];
    const candidate={...lib,characters:lib.characters.map(item=>root.TAStore.sameId(item.id,card.id) ? job.card : item)};
    if(job.book){
      const existing=byId(lib.worldBooks,job.book.id);
      if(job.replaceBook){
        if(!existing || !same(existing,snapshot.book) || !same(peers(snapshot),job.sharedWith || []))throw fault('sync.staleWork');
        root.TAWorldSyncSession.keepReferences(existing,job.book);
        targets.push(['worldBooks',existing]);scopes.push(['worldBooks',existing.id]);
        candidate.worldBooks=lib.worldBooks.map(item=>root.TAStore.sameId(item.id,existing.id)?job.book:item);
      }else{
        if(existing)throw fault('sync.staleWork');
        const split=snapshot.book && core().splitStickerBook(lib,job.card,snapshot.book,job.book);
        candidate.worldBooks=[split?.book ?? job.book,...lib.worldBooks];
        if(split){
          candidate.characters=lib.characters.map(item=>root.TAStore.sameId(item.id,card.id)?split.card:item);
          candidate.regexScripts=split.regexScripts;
        }
      }
    }
    if(asset) {
      if(byId(lib.assets,asset.id))throw fault('sync.staleWork');
      candidate.assets=[...lib.assets,asset];
    }
    const changed=!same(card,job.card) || !!job.book || !!asset || !!job.fileChanges.length;
    if(changed)await root.TAHistory.commitWorks(candidate,targets,{reason:'同步角色卡前',historyRequired:true,
      recordChanges:true,fileChanges:job.fileChanges,fileChangesWork:['characters',card.id],fileBinding,
      scopes:asset || (job.book && !job.replaceBook) ? undefined : scopes});
    else await ui().commitLibrary(lib,[],false,null,{fileBinding,scopes:[['meta']]});
    return fileBinding.next;
  }
  function peers({card,book}) {
    if(!book)return [];
    const {sameId,idKey}=root.TAStore;
    return ui().state.lib.characters.filter(row=>!sameId(row.id,card.id) &&
      sameId(row.embeddedBookId ?? row.source?.embeddedBookId,book.id)).map(row=>idKey(row.id)).sort();
  }
  async function bookGuard(book) {
    const record=await db().worldBinding(book.id);
    return {id:book.id,bound:!!record,stamp:record?.stamp ?? null,target:record?.target ?? null,busy:!!record?.pending};
  }
  async function checkUpdate(snapshot,job) {
    if(!job.replaceBook)return;
    const actual=await bookGuard(snapshot.book);
    if(actual.busy || (actual.bound && !job.allowBoundBookUpdate) ||
        (job.bookGuard && !same(actual,job.bookGuard)) || !same(peers(snapshot),job.sharedWith || []))
      throw fault('sync.staleWork');
    root.TAWorldSyncSession.keepReferences(snapshot.book,job.book);
  }
  function preserveLocks(original,book) {
    const {idKey}=root.TAStore;
    const byId=new Map(),byUid=new Map();
    for(const entry of original?.entries || []){
      byId.set(idKey(entry.id),entry);
      if(entry.stUid!=null)byUid.set(idKey(entry.stUid),entry);
    }
    for(const entry of book.entries){
      const old=byId.get(idKey(entry.id)) ?? byUid.get(idKey(entry.stUid));
      if(typeof old?.locked==='boolean')entry.locked=old.locked;
      else delete entry.locked;
    }
  }
  function unique(collection,prefix) {
    let id;
    do {id=root.TAStore.uid(prefix);} while(byId(ui().state.lib[collection],id));
    return id;
  }
  function download(name,bytes) {
    ui().downloadBlob(name,new Blob([bytes],{type:/\.png$/i.test(name)?'image/png':'application/json'}));
  }
  function nativeSection(variant,section) {
    const data=variant.data ?? variant;
    return section==='extra'?data:data.extensions;
  }
  function sharedScriptsAgree(a,b) {
    if(![a,b].every(list=>Array.isArray(list) && list.every(row=>row && typeof row==='object' && !Array.isArray(row))))return false;
    // An embedded rule can have its own native ID and vendor metadata in each
    // edition. Compare the common rules' actual ST fields and execution order.
    const fields=Object.keys(root.TAFormats.regexToExport([{}])[0]).filter(key=>key!=='id');
    const common=(list,other)=>{
      const ids=new Set(other.map(row=>root.TAStore.idKey(row.id)).filter(id=>id!==undefined));
      const names=new Set(other.map(row=>row.scriptName).filter(Boolean));
      return list.filter(row=>ids.has(root.TAStore.idKey(row.id)) || names.has(row.scriptName))
        .map(row=>fields.map(key=>row[key]));
    };
    const shared=common(a,b);
    return shared.length>0 && same(shared,common(b,a));
  }
  function decodeForWork(bytes,name,card) {
    const file=core().decode(bytes,name), other=card.stMetadata?.pngAlternate;
    if(!file.needsVariant || !['chara','ccv3'].includes(other?.keyword))return file;
    const main=other.keyword==='chara'?'ccv3':'chara';
    // A vendor may store different values under the same key in V2 and V3.
    // Only recognize differences reproduced exactly from both local editions.
    // New external values and authored conflicts still require an explicit choice.
    const editionKeys={extensions:new Set(),extra:new Set()};
    for(const {path:[section,key]} of file.variantRows){
      if(!key || !Object.hasOwn(editionKeys,section))return file;
      if(editionKeys[section].has(key))continue;
      if(section==='extra' && ['assets','nickname','creator_notes_multilingual','source','group_only_greetings',
          'creation_date','modification_date'].includes(key))return file;
      for(const [name,meta] of [[main,card.stMetadata],[other.keyword,other]]){
        if(!Object.hasOwn(meta[section] ?? {},key) ||
            !same(meta[section][key],nativeSection(file.variants[name],section)?.[key]))return file;
      }
      if(section==='extensions' && (key==='depth_prompt' ||
          key==='regex_scripts' && !sharedScriptsAgree(card.stMetadata.extensions[key],other.extensions[key])))return file;
      editionKeys[section].add(key);
    }
    return {...file,needsVariant:false,variantRows:[],variantFields:[],editionKeys};
  }
  function encodeForWork(file,document,replacement,variant) {
    if(!file.editionKeys)return core().encode(file,document,replacement,variant);
    if(!replacement && same(core().select(file,variant),document))return file.bytes;
    const bytes=core().encode(file,document,replacement,variant);
    const key=variant==='chara'?'ccv3':'chara', other=file.variants[key];
    const updated=root.TAPng.cardVariants(bytes)[key];
    for(const [section,fields] of Object.entries(file.editionKeys)){
      for(const field of fields)nativeSection(updated,section)[field]=nativeSection(other,section)[field];
    }
    return root.TAPng.writeCardVariants(bytes,{[key]:updated});
  }
  async function inspect(id,selectedFile,authorize) {
    if(!await ui().flush())throw fault('sync.staleWork');
    const snapshot=structuredClone(current(id));
    const prior=await binding(id);
    let decoded;
    const selected=await root.TAFileSync.claim('characters',snapshot.card,prior,async()=>{
      const file=await choose(prior,selectedFile);
      if(!file)return null;
      if(prior?.needsVerify && file.name!==prior.name)throw fault('sync.awaitDownload');
      decoded=decodeForWork(file.bytes,file.name,snapshot.card);
      return file;
    },authorize,()=>agreed(snapshot));
    if(!selected)return null;
    const {file}=selected;
    let record=selected.record,message='';
    if(record?.pending) {
      const result=await recover(snapshot,record,file,decoded);
      if(result.finished)return {recovered:result.message};
      record=result.record;message=result.message;
    }
    agreed(snapshot);
    return {before:snapshot.card,snapshot,record,file,decoded,message};
  }
  function editionFor(decoded,preferred) {
    return preferred && decoded.variants[preferred] ? preferred : null;
  }
  function comparisonBases(record,hash,raw) {
    const installed=record?.needsVerify && !!record.downloadHash && record.downloadHash===hash;
    const base=record?.needsVerify ? (installed ? raw : null) : record?.base;
    const baseArt=record?.needsVerify ? (installed ? record.downloadArt : null) : record?.baseArt;
    const local=record?.needsVerify ? (installed ? record.downloadLocalArt : null) : record?.baseLocalArt;
    return {base,baseArt,baseLocalArt:local ?? baseArt};
  }
  async function prepare(view,edition) {
    const {snapshot,record,file,decoded}=view;
    if(decoded.needsVariant && !edition)throw fault('card.variant');
    const variant=editionFor(decoded,edition || record?.variant);
    const raw=core().select(decoded,variant);
    const {base,baseArt,baseLocalArt}=comparisonBases(record,file.hash,raw);
    const art=await images().inspect(snapshot,decoded,record,baseArt,baseLocalArt);
    const alternate=snapshot.card.stMetadata?.pngAlternate;
    const editionCard=alternate && alternate.keyword===(variant || 'ccv3') && decoded.variants.chara && decoded.variants.ccv3
      ? {...snapshot.card,stMetadata:{header:alternate.header,extra:alternate.extra,extensions:alternate.extensions}} : snapshot.card;
    const plan=core().review(base,editionCard,snapshot.book,raw,file.name);
    const bookChanged=snapshot.book && plan.rows.some(row=>row.path[0]==='character_book');
    const guard=bookChanged ? await bookGuard(snapshot.book) : null;
    // Even a byte-identical file may have supplied the first stable entry
    // numbers. This is local bookkeeping, not a request to split a shared book.
    const numberingGuard=!guard && plan.book?.entries.some((e,i)=>e.stUid!==snapshot.book.entries[i].stUid)
      ? await bookGuard(snapshot.book) : null;
    const sharedWith=peers(snapshot);
    agreed(snapshot);
    const verificationMismatch=!!(record?.needsVerify && !base);
    return {...view,variant,plan,art,guard,numberingGuard,sharedWith,bookMode:sharedWith.length?'copy':'update',
      verificationMismatch,message:verificationMismatch?'sync.awaitDownload':view.message,rows:art?.row?[art.row,...plan.rows]:plan.rows,
      instruction:base?'sync.compareHelp':'card.firstHelp'};
  }
  async function makeJob(view,choices,result) {
    const {snapshot,art,record}=view;
    const row=art?.row, artSide=row ? (choices[row.key] || row.kind) : null;
    if(row && !row.allowedSides.includes(artSide))throw fault('card.unresolved');
    const replacement=artSide==='local' ? art.localBytes : null;
    const bytes=encodeForWork(view.decoded,result.document,replacement,view.variant);
    if(bytes.length>64*1024*1024)throw fault('card-sync-too-large');
    const decoded=decodeForWork(bytes,view.file.name,snapshot.card);
    if(decoded.needsVariant)throw fault('card.variant');
    const job={kind:'write',operationId:crypto.randomUUID(),card:result.card,book:null,replaceBook:false,
      variant:view.variant,expectedWork:await workHash(snapshot),outputHash:await root.TAFileSync.digest(bytes),
      baseArt:replacement ? await core().portraitFingerprint(bytes) : art?.disk ?? null,
      baseLocalArt:artSide==='disk' ? art.disk : art?.local ?? null,ownedBookId:record?.ownedBookId ?? null,
      fileChanges:view.rows.filter(r=>(choices[r.key] || r.kind)==='local').map(r=>({
        side:'file',path:r.uid==null?r.field:(r.label || '#'+r.uid)+' / '+r.field,
        ...(r.diskPresent?{before:r.disk}:{}),...(r.localPresent?{after:r.local}:{})}))};
    if(decoded.variants.chara && decoded.variants.ccv3 && (!job.card.stMetadata?.pngAlternate || record?.hash!==job.outputHash)){
      const keyword=view.variant==='chara'?'ccv3':'chara';
      const other=root.TAFormats.cardToCharacter(decoded.variants[keyword]);
      (job.card.stMetadata ??= {}).pngAlternate={keyword,...other.stMetadata};
    }
    if(view.decoded.needsVariant)job.fileChanges.push({side:'file',path:'PNG · chara / ccv3',after:view.variant});
    if(Array.isArray(snapshot.card.lockedFields))job.card.lockedFields=[...snapshot.card.lockedFields];
    else delete job.card.lockedFields;
    const mode=view.numberingGuard?'update':choices.bookMode ?? view.bookMode;
    const guard=view.guard ?? view.numberingGuard;
    if(!['update','copy'].includes(mode))throw fault('card.unresolved');
    if(result.book && (!snapshot.book || guard && (mode==='copy' || !same(snapshot.book,result.book)))) {
      const existing=snapshot.book;
      job.replaceBook=!!existing && mode==='update';
      const id=job.replaceBook?existing.id:unique('worldBooks','book');
      job.book={...result.book,id};
      preserveLocks(view.plan.book,job.book);
      if(job.replaceBook){
        job.bookGuard=guard;
        job.allowBoundBookUpdate=guard.bound;
        job.sharedWith=view.sharedWith;
        await checkUpdate(snapshot,job);
      }else{
        job.card.embeddedBookId=id;job.ownedBookId=id;
      }
    }else if(!result.book || !root.TAStore.sameId(job.ownedBookId,snapshot.book?.id))job.ownedBookId=null;
    if(art && artSide==='disk'){
      job.assetId=unique('assets','asset');job.card.avatarAssetId=job.assetId;
      delete job.card.folderAvatarPending;
      if(job.card.folderPortraitHash)job.card.folderPortraitHash=art.disk;
    }
    if(!same(job.card,snapshot.card) || job.book)job.card.updatedAt=new Date().toISOString();
    // Validate imported fields before changing the authorized file. The work guard
    // includes the attached book and the original avatar from the time of review.
    root.TAStore.verify({characters:[job.card],worldBooks:job.book?[job.book]:[]});
    agreed(snapshot);
    return {job,bytes,decoded};
  }
  async function finish(snapshot,record,file,decoded,job,needsVerify,asset,verifiedDownload) {
    await checkUpdate(snapshot,job);
    const next={...link(record,file),variant:job.variant,ownedBookId:job.ownedBookId,needsVerify,
      localArtId:job.card.avatarAssetId ?? null,localArtHash:job.baseArt ? await assetHash(asset || snapshot.asset) : null};
    if(needsVerify){
      next.downloadHash=job.outputHash;next.downloadArt=job.baseArt;next.downloadLocalArt=job.baseLocalArt;
    }else{
      next.base=core().select(decoded,editionFor(decoded,job.variant));next.baseArt=job.baseArt;next.baseLocalArt=job.baseLocalArt;
      next.hash=file.hash;next.checkedAt=Date.now();delete next.downloadHash;delete next.downloadArt;delete next.downloadLocalArt;
    }
    if(file.receipt?.kind==='write' && file.receipt.operationId===job.operationId)next.lastWrite=job.operationId;
    await persist(snapshot,record,next,job,asset,verifiedDownload);
  }
  async function adopt(job,bytes) {
    return job.assetId ? images().makeAsset(job.assetId,job.card.name+' · '+ui().t('头像'),bytes) : null;
  }
  async function apply(view,choices) {
    const {snapshot,file,plan}=view;
    let record=view.record,verifiedDownload;
    agreed(snapshot);
    if(record?.needsVerify){
      if(!record.downloadHash || record.downloadHash!==file.hash)throw fault('sync.awaitDownload');
      verifiedDownload=record.downloadHash;
      // A new local edit may require a second download immediately after verifying the first one.
      record={...record,base:core().select(view.decoded,view.variant),baseArt:record.downloadArt ?? null,
        baseLocalArt:record.downloadLocalArt ?? null,hash:file.hash,checkedAt:Date.now(),needsVerify:false};
      delete record.downloadHash;delete record.downloadArt;delete record.downloadLocalArt;
    }
    const {job,bytes,decoded}=await makeJob(view,choices,core().resolve(plan,choices));
    const changed=job.outputHash!==file.hash;
    const asset=await adopt(job,bytes);
    agreed(snapshot);
    if(!db().database()){
      if(file.target)throw fault('sync.storage');
      download(file.name,bytes);return 'sync.downloadOnly';
    }
    if(!file.target){
      await finish(snapshot,record,file,decoded,job,changed,asset,verifiedDownload);
      if(changed)download(file.name,bytes);
      return changed?'card.exported':'sync.matched';
    }
    if(!changed){
      const latest=await root.nijanDesktop.cardSyncRead(file.target);
      if(latest.hash!==file.hash)throw fault('card-sync-changed');
      await finish(snapshot,record,latest,decoded,job,false,asset,verifiedDownload);return 'sync.matched';
    }
    const staged=await persist(snapshot,record,{...link(record,file),pending:job},null,null,verifiedDownload);
    agreed(snapshot);
    const latest=await root.nijanDesktop.cardSyncWrite(file.target,file.hash,bytes,job.operationId);
    const result=await recover(snapshot,staged,latest,core().decode(latest.bytes,file.name),asset);
    if(!result.finished)throw fault('sync.recheck');
    return result.message;
  }
  async function recover(snapshot,record,file,decoded,asset) {
    const job=record.pending,receipt=file.receipt,next=link(record,file);
    const applied=receipt?.operationId===job.operationId && receipt.kind===job.kind && receipt.hash===file.hash;
    if(applied && job.kind==='restore'){
      next.lastWrite=null;await persist(snapshot,record,next);return {finished:true,message:'sync.restored'};
    }
    if(applied && job.outputHash===file.hash && await workHash(snapshot)===job.expectedWork){
      try{
        await finish(snapshot,record,file,decoded,job,false,asset ?? await adopt(job,file.bytes));
        return {finished:true,message:'card.written'};
      }catch(error){if(error.code!=='sync.staleWork')throw error;}
    }
    if(applied)next.lastWrite=job.operationId;
    return {finished:false,record:await persist(snapshot,record,next),message:'sync.recheck'};
  }
  function canRestore(record,file) {
    return !!(record?.lastWrite && !record.pending && file?.canRestore &&
      file.receipt?.operationId===record.lastWrite && file.receipt.hash===file.hash);
  }
  async function restore(before,record,file) {
    if(!canRestore(record,file))throw fault('card-sync-no-backup');
    const snapshot=structuredClone(current(before.id));
    if(!same(before,snapshot.card))throw fault('sync.staleWork');
    const pending={kind:'restore',operationId:crypto.randomUUID()};
    const staged=await persist(snapshot,record,{...record,pending});
    const latest=await root.nijanDesktop.cardSyncRestore(record.target,file.hash,pending.operationId);
    const result=await recover(snapshot,staged,latest,core().decode(latest.bytes,file.name));
    if(!result.finished)throw fault('sync.recheck');
    return result.message;
  }
  async function quickExport(id,options) {
    if(!await ui().flush())throw fault('sync.staleWork');
    const snapshot=structuredClone(current(id)),record=await binding(id);
    const card=snapshot.card,book=root.TAFileSync.numberedBook(snapshot.book);
    const normalize=book && !same(snapshot.book,book);
    const guard=normalize ? await bookGuard(snapshot.book) : null;
    const sharedWith=peers(snapshot);
    let base,baseArt=null,localArtHash=null,variant=null;
    return root.TAFileSync.exportWork('characters',card,record,options,async(extension,desktop)=>{
      if(desktop && guard?.busy)throw fault('sync.staleWork');
      const png=extension==='.png';
      let bytes=png ? await root.TACharacterEditor.makeCardPng(card,book) :
        new TextEncoder().encode(JSON.stringify(root.TAFormats.characterToCard(card,book),null,2));
      const decoded=decodeForWork(bytes,'card'+extension,card);
      if(decoded.needsVariant)throw fault('card.variant');
      if(png && card.stMetadata?.pngAlternate?.keyword==='ccv3')variant='chara';
      base=core().select(decoded,variant);
      // characterToCard supplies an optional empty depth prompt. Leave it
      // absent for a sparse card so the first comparison is a genuine no-op.
      if(desktop && !Object.hasOwn(card.stMetadata?.extensions || {},'depth_prompt') &&
          same(base.data?.extensions?.depth_prompt,{depth:4,prompt:'',role:'system'})){
        base=structuredClone(base);
        delete base.data.extensions.depth_prompt;
        bytes=encodeForWork(decoded,base,null,variant);
      }
      if(png && desktop){
        baseArt=await core().portraitFingerprint(bytes);
        localArtHash=await assetHash(snapshot.asset);
      }
      return bytes;
    },()=>agreed(snapshot),async file=>{
      const next={...link(null,file),hash:file.hash,checkedAt:Date.now(),needsVerify:false,base,...(variant?{variant}:{}),
        baseArt,baseLocalArt:baseArt,localArtHash,localArtId:card.avatarAssetId ?? null};
      if(baseArt && !snapshot.asset)next.generatedPortrait=baseArt;
      // Record newly assigned native UIDs alongside the new baseline so
      // editing a previously unnumbered entry remains an edit, not a split.
      const job=normalize?{card,book,replaceBook:true,sharedWith,bookGuard:guard,
        allowBoundBookUpdate:guard.bound,fileChanges:[]}:null;
      if(job)await checkUpdate(snapshot,job);
      await persist(snapshot,record,next,job);
    });
  }
  async function dirty(record,work) {
    const snapshot=current(work.id);
    return !!core().review(record.base,snapshot.card,snapshot.book,record.base,record.name).rows.length ||
      !!record.baseArt && record.localArtHash!==await assetHash(snapshot.asset);
  }
  root.TACardSyncSession={binding,canRestore,dirty,prepare,comparisonBases,
    quickExport:(id,options={})=>withCard(id,()=>quickExport(id,options)),
    inspect:(id,file,authorize)=>withCard(id,()=>inspect(id,file,authorize)),
    apply:(view,choices)=>withCard(view.before.id,()=>apply(view,choices)),
    restore:(before,record,file)=>withCard(before.id,()=>restore(before,record,file)),
    unlink:(id,record)=>withCard(id,()=>persist(structuredClone(current(id)),record,null))};
})(globalThis);
