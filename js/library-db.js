/* IndexedDB stores editable works separately and retains the preceding transaction for recovery. */
(function(root) {
  'use strict';
  const headKey = 'current', undoKey = 'previous', archiveKey = 'migration', checkpointKey = 'recoveryCheckpoint';
  const format = 'records-v1', records = 'libraryRecords', layoutKey = 'layout';
  const sessions='creationSessions';
  const liveName='quilvori-library';
  const rehearsalName=name=>typeof name==='string' && /^quilvori-rehearsal-v1-[0-9a-f]{32}$/.test(name);
  const payloadFields = new Map([['assets','dataUrl'],['chats','messages'],['stickerPacks','stickers']]);
  // Pre-identity heads can advance in an older client. An unmarked later revision cannot vouch for an earlier collection.
  const headIdentity=head=>head?.identity ?? (head?'prior-'+head.seq:null);
  let activeDatabase, currentRevision = 0, clearEpoch = 0, writeChain = Promise.resolve(),libraryIdentity=null;
  const changeSignal='quilvori-library-changed';
  let changeChannel,lastNotice,readersConnected=false;
  function signalReaders(notice) {
    if(notice && notice===lastNotice)return;
    lastNotice=notice;
    root.dispatchEvent(new Event(changeSignal));
  }
  function connectReaders() {
    if(readersConnected || !root.document)return;
    readersConnected=true;
    try{
      changeChannel=new BroadcastChannel(changeSignal);
      changeChannel.onmessage=event=>signalReaders(event.data);
    }catch{ /* Storage events and focus checks also support restricted browsers. */ }
    root.addEventListener('storage',event=>{
      if(event.key===changeSignal)signalReaders(event.newValue);
      else if(!activeDatabase && (event.key===null || event.key===root.TAStore.KEY || event.key===root.TAStore.databaseMarker))signalReaders();
    });
  }
  function announceCommit() {
    if(!readersConnected)return;
    // Either transport may be unavailable in a particular window. Both carry
    // the same opaque notice; readers check the committed database themselves.
    const notice=root.TAStore.uid('');
    signalReaders(notice);
    try{changeChannel?.postMessage(notice);}catch{}
    try{root.localStorage.setItem(changeSignal,notice);}catch{}
  }
  function enqueue(operation) {
    const job=writeChain.then(operation);
    writeChain=job.catch(()=>{});
    return job;
  }
  const conflict = () => new Error('资料库已变化，请重新打开。');
  const staleRevision = () => Object.assign(conflict(),{code:'library-revision'});
  const unavailable = () => new Error('无法打开本机资料库');
  const storageError = error => {
    if (error?.name !== 'QuotaExceededError') return error || unavailable();
    const wrapped = new Error('本机存储空间不足，请导出备份后释放空间。');
    wrapped.code = 'quota'; return wrapped;
  };
  function request(req) {
    return new Promise((resolve,reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function open(name=liveName) {
    // Older clients do not track independent draft/history writes during backup reviews.
    const req = indexedDB.open(name,7);
    let blocked = false;
    req.onupgradeneeded = event => {
      const db = req.result;
      if(!db.objectStoreNames.contains(sessions)){
        const table=db.createObjectStore(sessions,{keyPath:'id'});
        for(const key of ['updatedAt','status','kind'])table.createIndex(key,key);
      }
      // A v6 profile already owns all seven original stores. In particular
      // some legacy file-grant tables deliberately have no target index.
      if(event.oldVersion>=6)return;
      const control=db.objectStoreNames.contains('library')?req.transaction.objectStore('library'):db.createObjectStore('library');
      // Non-unique indexes also expose colliding grants from previous versions for explicit repair.
      for(const key of ['target','slot'])if(!control.indexNames.contains(key))control.createIndex(key,key);
      if (!db.objectStoreNames.contains(records)) db.createObjectStore(records,{keyPath:'key'});
      if (!db.objectStoreNames.contains('creationRecords')) {
        const table = db.createObjectStore('creationRecords',{keyPath:'id'});
        table.createIndex('startedAt','startedAt');
      }
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts',{keyPath:'id'});
      if (!db.objectStoreNames.contains('versions')) {
        const table = db.createObjectStore('versions',{keyPath:'seq',autoIncrement:true});
        table.createIndex('entity','entity');
      }
      if (!db.objectStoreNames.contains('versionLimits')) db.createObjectStore('versionLimits');
      if (!db.objectStoreNames.contains('versionInfo')) {
        const index = db.createObjectStore('versionInfo',{keyPath:'seq'});
        index.createIndex('entity','entity');
        const cursor = req.transaction.objectStore('versions').openCursor();
        cursor.onsuccess = () => {
          const row=cursor.result;
          if (row) { index.put(root.TAHistory.summary(row.value,row.primaryKey)); row.continue(); }
        };
      }
    };
    return new Promise((resolve,reject) => {
      req.onsuccess = () => {
        const db=req.result;
        if (blocked) { db.close(); return; }
        // A collector in a browser without Web Locks may have requested an
        // abandoned rehearsal's deletion. Keep this connection until readback.
        if(name===liveName)db.onversionchange=()=>db.close();
        resolve(db);
      };
      req.onblocked = () => { blocked=true; reject(new Error('请关闭其他工作台窗口后重试。')); };
      req.onerror = () => reject(req.error);
    });
  }
  const keyOf = (field,id) => JSON.stringify(id===undefined ? [field] : [field,id]);
  const payloadKey = (field,id) => JSON.stringify([field,id,'payload']);
  function metadata(field,item) {
    const body=payloadFields.get(field);
    const key=keyOf(field,item.id);
    if (!body || !Object.hasOwn(item,body)) return {key,value:item};
    const value={...item};
    delete value[body];
    return {key,value,body};
  }
  function pack(library) {
    const rows=[], layout=[];
    for (const [field,value] of Object.entries(library)) {
      if (root.TAStore.collections.includes(field)) {
        layout.push([field,value.map(item=>item.id)]);
        for (const item of value) {
          const row=metadata(field,item);
          rows.push(row);
          if (row.body) rows.push({key:payloadKey(field,item.id),value:item[row.body]});
        }
      } else {
        layout.push([field,null]);
        rows.push({key:keyOf(field),value});
      }
    }
    rows.push({key:layoutKey,value:layout});
    return {full:true,rows};
  }
  function unpack(rows, undo = []) {
    const items=new Map(rows.map(row=>[row.key,row]));
    for (const row of undo) items.set(row.key,row);
    const take = key => {
      if (!items.has(key)) throw unavailable();
      const value=items.get(key); items.delete(key); return value;
    };
    const fields=take(layoutKey).value;
    if (!Array.isArray(fields)) throw unavailable();
    const library=Object.fromEntries(fields.map(([field,ids])=>[field,
      ids===null ? take(keyOf(field)).value : ids.map(id=>{
        const row=take(keyOf(field,id));
        if (row.value?.id!==id) throw unavailable();
        if (!row.body) return row.value;
        if (row.body!==payloadFields.get(field)) throw unavailable();
        return {...row.value,[row.body]:take(payloadKey(field,id)).value};
      })]));
    if (items.size || Object.keys(library).length!==fields.length) throw unavailable();
    return root.TAStore.verifyStored(library);
  }
  // Scope hints only describe existing records. Insertions, deletions and bulk operations
  // without a specific scope go through full validation and replace the ordered layout.
  function changes(library,scopes) {
    const store=root.TAStore;
    const keys=new Map(scopes.map(scope=>[keyOf(...scope),scope]));
    keys.set(keyOf('meta'),['meta']);
    const rows=[];
    for (const [key,[field,id]] of keys) {
      let value;
      if (store.collections.includes(field)) {
        const item=library[field].find(row=>row.id===id);
        if (!item) throw conflict();
        if (field==='dialogueTests' && !store.byId(library.worldBooks,item.bookId)) throw conflict();
        const row=metadata(field,item);
        row.value=store.verify({[field]:[structuredClone(row.value)]})[field][0];
        if (row.body) delete row.value[row.body];
        rows.push(row);
        continue;
      } else {
        if (!Object.hasOwn(library,field) || id!==undefined) throw conflict();
        value=store.verify({characters:[],[field]:structuredClone(library[field])})[field];
        if(field==='settings')value.personaDefaults=store.personaDefaults(value,library.personas);
        if (field==='meta') value.updatedAt=new Date().toISOString();
      }
      rows.push({key,value});
    }
    return {full:false,rows};
  }
  async function loadedState(db) {
    // Read the pointer and its records in a single transaction, including during migration.
    const tx=db.transaction(['library',records]);
    const [head,rows]=await Promise.all([request(tx.objectStore('library').get(headKey)),request(tx.objectStore(records).getAll())]);
    return {head,rows};
  }
  function referenceIssue(library,change,replyReference) {
    if(change.collection==='dialogueTests' && change.field==='bookId' && !root.TAStore.byId(library.worldBooks,change.local))return 'history.reviewLinks';
    if(change.collection==='personas' && change.local!=null){
      const bucket={worldBookId:'worldBooks',avatarAssetId:'assets'}[change.field];
      if(bucket && !root.TAStore.byId(library[bucket],change.local))return 'history.reviewLinks';
    }
    if(change.collection==='worldBooks' && change.field==='entries'){
      const book=root.TAStore.byId(library.worldBooks,change.id);
      if(root.TAWorkRestore.entryReferenceChanges(library,book,change.local || [],replyReference).length)return 'history.linkedEntries';
    }
    if(change.collection==='quickReplySets' && change.field==='workSource' && !root.TAStore.hasReplySources(library,change.local)){
      return '参考作品或条目已移除。请重新选择参考资料，再生成这套回复。';
    }
    return '';
  }
  async function reviewEdits(library,scopes,replyReference) {
    // Only an existing, individually tracked work can be replayed. A bulk
    // replacement, deletion, older writer or payload edit requires a backup review.
    const store=root.TAStore, base=currentRevision;
    if(!scopes?.length || !scopes.every(([field,id,mode])=>store.collections.includes(field) && id!=null &&
        (!payloadFields.has(field) || mode==='metadata')))return null;
    const {head,rows}=await loadedState(activeDatabase);
    if(head?.format!==format || headIdentity(head)!==libraryIdentity || !Number.isSafeInteger(head.scopedSince) || head.scopedSince>base)return null;
    const saved=new Map(rows.map(row=>[row.key,row]));
    const local=new Map(changes(library,scopes).rows.map(row=>[row.key,row]));
    const pairs=[];
    for(const [field,id] of scopes){
      const key=keyOf(field,id), before=saved.get(key), proposed=local.get(key);
      if(!before || !proposed || before.body!==proposed.body)return null;
      if(field==='personas' && store.personaIdentity(before.value)!==store.personaIdentity(proposed.value))return null;
      pairs.push({collection:field,id,saved:before.value,local:proposed.value,
        overlapping:(before.writeSeq ?? head.scopedSince)>base});
    }
    const latest=unpack(rows), edits=root.TARecordEdits.compare(pairs);
    for(const change of edits){
      change.issue=referenceIssue(latest,change,replyReference);
      if(change.issue)change.review=true;
    }
    return {base,seq:head.seq,library:latest,scopes,changes:edits};
  }
  const readControl = (db,key,onlyKey=false) => {
    const table=db.transaction('library').objectStore('library');
    return request(onlyKey ? table.getKey(key) : table.get(key));
  };
  async function assertCurrent(snapshotSeq) {
    if(!activeDatabase){
      const revision=root.TAStore.legacyRevision();
      if(revision===null)throw staleRevision();
      return revision;
    }
    // Read only the revision. A local save already queued must publish its new
    // revision first, and a later local save must not race this comparison.
    return enqueue(async()=>{
      const checkSnapshot=snapshotSeq!=null;
      const tx=activeDatabase.transaction(checkSnapshot?['library','versionInfo']:'library');
      const [head,snapshot]=await Promise.all([request(tx.objectStore('library').get(headKey)),
        checkSnapshot?request(tx.objectStore('versionInfo').getKey(snapshotSeq)):null]);
      if(head?.seq!==currentRevision)throw staleRevision();
      if(checkSnapshot && snapshot===undefined)throw new Error('dialogue.sourceGone');
      return head.seq;
    });
  }
  // File authorizations and common versions belong to this device, outside library exports.
  const bindingStores={worldBooks:'worldSync',characters:'cardSync'};
  const syncRange=name=>IDBKeyRange.bound([name],[name,[]]);
  const presetVersions='chatPresetHistory',presetLimits='chatPresetHistoryLimit',presetSync='chatPresetSync';
  // Existing v6 databases already have this control store, including releases
  // without its optional file indexes. Separate keys keep drafts out of list reads.
  const trashInfo='trashSummary',trashBody='trashReceipt';
  const noTrash=()=>Object.assign(new Error('trash.gone'),{code:'trash-missing'});
  function addTrash(control,record){
    const {summary,receipt,related}=record;
    control.add(summary,[trashInfo,summary.id]);
    control.add({receipt,related},[trashBody,summary.id]);
  }
  function removeTrash(control,id,abort,purge=false){
    // A visible summary can still be purged when its payload was damaged.
    // Restoring requires both halves of the original receipt.
    const info=[trashInfo,id],payload=[trashBody,id],summary=control.getKey(info);
    summary.onsuccess=()=>{if(summary.result===undefined)abort(noTrash());else control.delete(info);};
    if(purge){control.delete(payload);return;}
    const body=control.get(payload);
    body.onsuccess=()=>{
      if(!Array.isArray(body.result?.receipt) || !Array.isArray(body.result?.related))abort(new Error('trash.damaged'));
      else control.delete(payload);
    };
  }
  async function listTrash(){
    const table=activeDatabase.transaction('library').objectStore('library');
    const [head,items]=await Promise.all([request(table.get(headKey)),request(table.getAll(syncRange(trashInfo)))]);
    if(headIdentity(head)!==libraryIdentity)throw staleRevision();
    return items.sort(root.TAStore.trashNewest);
  }
  async function getTrash(id){
    const table=activeDatabase.transaction('library').objectStore('library');
    const [head,summary,body]=await Promise.all([request(table.get(headKey)),request(table.get([trashInfo,id])),request(table.get([trashBody,id]))]);
    if(headIdentity(head)!==libraryIdentity)throw staleRevision();
    if(!summary)return null;
    if(!Array.isArray(body?.receipt) || !Array.isArray(body?.related))throw new Error('trash.damaged');
    return root.TAStore.trashRecord({summary,receipt:body.receipt,related:body.related});
  }
  function purgeTrash(ids){
    const targets=root.TAStore.trashIds(ids);
    if(!targets.length)return Promise.resolve();
    return enqueue(()=>new Promise((resolve,reject)=>{
      const tx=activeDatabase.transaction('library','readwrite'),control=tx.objectStore('library');
      let failure;
      const abort=error=>{if(!failure){failure=error;tx.abort();}};
      tx.onabort=()=>reject(storageError(failure || tx.error));
      tx.oncomplete=()=>{announceCommit();resolve();};
      const head=control.get(headKey);
      head.onsuccess=()=>{
        if(headIdentity(head.result)!==libraryIdentity){abort(staleRevision());return;}
        for(const id of targets)removeTrash(control,id,abort,true);
      };
    }));
  }
  // IndexedDB treats 0 and "0" as distinct compound keys. Look up both
  // spellings without collapsing authored string IDs such as "00".
  function bindingKeys(prefix,id) {
    const key=root.TAStore.idKey(id);
    if(key===undefined)throw conflict();
    const alias=typeof id==='number'?key:Number(key);
    return root.TAStore.sameId(alias,id) ? [[prefix,id],[prefix,alias]] : [[prefix,id]];
  }
  async function readBinding(control,kind,id) {
    const rows=await Promise.all(bindingKeys(bindingStores[kind],id).map(key=>request(control.get(key))));
    return rows.find(row=>row?.pending || row?.needsVerify) ?? rows.find(Boolean) ?? null;
  }
  function workBinding(kind,id) {
    if(!Object.hasOwn(bindingStores,kind))throw conflict();
    return activeDatabase ? readBinding(activeDatabase.transaction('library').objectStore('library'),kind,id) : Promise.resolve(null);
  }
  async function fileIdentity(kind,record) {
    if(!record?.target)return {slot:record?.slot ?? null,targets:[]};
    const target=record.target, bridge=root.nijanDesktop;
    if(!bridge?.syncTargetAliases)return {slot:record.slot ?? null,targets:[target]};
    const found=await bridge.syncTargetAliases(kind,target);
    if(typeof found?.slot!=='string' || !found.slot.startsWith('native-') || !Array.isArray(found.targets) ||
       !found.targets.includes(target) || found.targets.some(value=>typeof value!=='string'))throw conflict();
    return {slot:found.slot,targets:[...new Set(found.targets)]};
  }
  const ownershipError=(code,owners=[])=>Object.assign(new Error(code),{code,owners});
  async function liveOwners(control,owners) {
    if(!owners.length)return owners;
    // Read the committed layout in the same transaction as the claims. A
    // renderer may be showing an unsaved deletion or an older library.
    const layout=await request(control.transaction.objectStore(records).get(layoutKey));
    if(!Array.isArray(layout?.value))throw conflict();
    const live=new Map(layout.value.filter(([kind])=>Object.hasOwn(bindingStores,kind))
      .map(([kind,ids])=>[kind,new Set(ids.map(root.TAStore.idKey))]));
    return owners.filter(owner=>live.get(owner.kind)?.has(root.TAStore.idKey(owner.id)));
  }
  async function otherFileOwners(control,kind,id,identity) {
    if(!identity.targets.length && !identity.slot)return [];
    const describe=(kind,id,record)=>({kind,id,stamp:record.stamp ?? null,busy:!!(record.pending || record.needsVerify)});
    if(!control.indexNames.contains('target') || !control.indexNames.contains('slot')){
      // Keep existing v6 databases usable by v0.10. Only a file claim needs to visit these two ranges.
      const targets=new Set(identity.targets),owners=[];
      await Promise.all(Object.entries(bindingStores).map(([ownerKind,store])=>eachRecord(control,syncRange(store),(key,record)=>{
        if((ownerKind!==kind || !root.TAStore.sameId(key[1],id)) && (targets.has(record?.target) || identity.slot && identity.slot===record?.slot))
          owners.push(describe(ownerKind,key[1],record));
      })));
      return liveOwners(control,owners);
    }
    const queries=identity.targets.map(target=>request(control.index('target').getAllKeys(target)));
    if(identity.slot)queries.push(request(control.index('slot').getAllKeys(identity.slot)));
    const keys=new Map();
    for(const key of (await Promise.all(queries)).flat()){
      if(!Array.isArray(key) || key.length!==2)continue;
      const ownerKind=key[0]==='cardSync'?'characters':key[0]==='worldSync'?'worldBooks':null;
      if(ownerKind && (ownerKind!==kind || !root.TAStore.sameId(key[1],id)))keys.set(JSON.stringify(key),{key,kind:ownerKind});
    }
    const owners=await Promise.all([...keys.values()].map(async({key,kind})=>{
      const record=await request(control.get(key));
      // A full save may already have pruned an orphan listed by the index.
      return record ? describe(kind,key[1],record) : null;
    }));
    return liveOwners(control,owners.filter(Boolean));
  }
  async function fileOwners(kind,id,record) {
    if(!activeDatabase || (!record?.target&&!record?.slot))return [];
    const identity=await fileIdentity(kind,record);
    const control=activeDatabase.transaction(['library',records]).objectStore('library');
    const [head,owners]=await Promise.all([request(control.get(headKey)),otherFileOwners(control,kind,id,identity)]);
    if(head?.seq!==currentRevision)throw staleRevision();
    return owners;
  }
  async function assertFileOwner(kind,id,record) {
    const owners=await fileOwners(kind,id,record);
    if(owners.length)throw ownershipError('sync.otherOwner',owners);
  }
  function walkRecords(table,range,visit,done,fail) {
    const walk=table.openCursor(range);
    walk.onerror=()=>fail(walk.error);
    walk.onsuccess=()=>{
      const cursor=walk.result;
      try{
        if(!cursor){done();return;}
        visit(cursor.key,cursor.value);
        cursor.continue();
      }catch(error){fail(error);}
    };
  }
  function eachRecord(table,range,visit) {
    return new Promise((resolve,reject)=>walkRecords(table,range,visit,resolve,reject));
  }
  // Older device bindings can supply locators too. During backup, only keep the
  // basename and last observed file hash as each potentially large base passes.
  async function syncData(control,includeBindings) {
    const groups=await Promise.all(Object.entries(bindingStores).map(async([kind,store])=>{
      const boundWorks=[],bindings=[],local=new Map();
      const [restored]=await Promise.all([request(control.getAll(syncRange(store+'Hint'))),
        eachRecord(control,syncRange(store),(key,record)=>{
          const id=key[1];
          boundWorks.push({kind,id});
          if(includeBindings)bindings.push({kind,id,record});
          const hint=root.TAFileHints.clean({kind,id,name:record?.name,hash:record?.hash});
          if(hint)local.set(String(id),hint);
        })]);
      const hints=new Map();
      for(const row of restored){
        const hint=root.TAFileHints.clean(row);
        if(hint)hints.set(String(hint.id),hint);
      }
      for(const [id,hint] of local)hints.set(id,hint);
      return {boundWorks,bindings,hints:[...hints.values()]};
    }));
    return {boundWorks:groups.flatMap(g=>g.boundWorks),bindings:groups.flatMap(g=>g.bindings),hints:groups.flatMap(g=>g.hints)};
  }
  async function syncInventory(){
    if(!activeDatabase)return {bindings:[],hints:[],boundWorks:[]};
    const control=activeDatabase.transaction('library').objectStore('library');
    const [head,data]=await Promise.all([request(control.get(headKey)),syncData(control,true)]);
    if(head?.seq!==currentRevision)throw staleRevision();
    return data;
  }
  async function readCommittedLibrary(includeHints=false){
    if(!activeDatabase)throw new Error('完整工作状态需要 IndexedDB');
    const tx=activeDatabase.transaction(['library',records]),control=tx.objectStore('library');
    const [head,token,parts,owners,hints]=await Promise.all([request(control.get(headKey)),request(control.get('workRevision')),
      request(tx.objectStore(records).getAll()),Promise.all(Object.entries(bindingStores).map(async([kind,store])=>
        (await request(control.getAllKeys(syncRange(store)))).map(key=>({kind,id:key[1]})))),
      includeHints?Promise.all(Object.values(bindingStores).map(store=>request(control.getAll(syncRange(store+'Hint'))))):null]);
    if(head?.seq!==currentRevision)throw staleRevision();
    const library=unpack(parts);
    return {library,revision:head.seq,token:token??null,boundWorks:owners.flat(),
      ...(hints?{syncHints:root.TAFileHints.forRestore(hints.flat(),library)}:{})};
  }
  function updateBindings(control,batch,options,abort) {
    const change=options.fileBinding, reset=options.clear || options.transfer?.mode==='replace' || change?.reset;
    if(reset || batch.full){
      const layout=batch.full && batch.rows.find(row=>row.key===layoutKey).value;
      for(const [kind,store] of [...Object.entries(bindingStores),['chatPresets',presetSync]]){
        for(const prefix of store===presetSync?[store]:[store,store+'Hint']){
          const range=syncRange(prefix);
          if(reset || store===presetSync && options.identity){control.delete(range);continue;}
          const ids=new Set((layout.find(([field])=>field===kind)?.[1] || []).map(root.TAStore.idKey));
          const cursor=control.openKeyCursor(range);
          cursor.onsuccess=()=>{
            const row=cursor.result;
            if(!row)return;
            if(!ids.has(root.TAStore.idKey(row.key[1])))control.delete(row.key);
            row.continue();
          };
        }
      }
    }
    for(const value of options.syncHints || []){
      const hint=root.TAFileHints.clean(value);
      if(!hint)continue;
      const key=[bindingStores[hint.kind]+'Hint',hint.id];
      if(reset)control.put(hint,key);
      else {
        const existing=control.getKey(key);
        existing.onsuccess=()=>{if(existing.result===undefined)control.put(hint,key);};
      }
    }
    if(!change || reset)return;
    const kind=change.kind ?? 'worldBooks';
    if(!Object.hasOwn(bindingStores,kind))throw conflict();
    const [key,alias]=bindingKeys(bindingStores[kind],change.id);
    // Every lookup and both sides of an approved transfer share this readwrite transaction.
    const owners=change.next?otherFileOwners(control,kind,change.id,options.fileIdentity):Promise.resolve([]);
    const guard=change.bookGuard;
    const linked=guard?readBinding(control,'worldBooks',guard.id):null;
    Promise.all([readBinding(control,kind,change.id),owners,linked]).then(([prior,others,book])=>{
      if(guard && (guard.bound!==!!book || guard.stamp!==(book?.stamp ?? null) ||
        guard.target!==(book?.target ?? null) || book?.pending))throw ownershipError('sync.staleWork');
      if((prior?.stamp ?? null)!==change.expected)throw conflict();
      if(!change.next && prior?.pending)throw ownershipError('overview.finishPending');
      if(prior?.needsVerify && change.next && (!change.next.needsVerify || change.next.downloadHash!==prior.downloadHash) &&
         (!prior.downloadHash || change.verifiedDownload!==prior.downloadHash))throw ownershipError('sync.awaitDownload');
      const approved=[...(change.releaseOwners || [])];
      if(others.length!==approved.length)throw ownershipError('sync.otherOwner',others);
      for(const owner of others){
        const index=approved.findIndex(accepted=>accepted.kind===owner.kind &&
          root.TAStore.sameId(accepted.id,owner.id) && accepted.stamp===owner.stamp);
        if(index<0)throw ownershipError('sync.otherOwner',others);
        approved.splice(index,1);
      }
      if(others.some(owner=>owner.busy))throw ownershipError('sync.ownerBusy',others);
      for(const other of others){
        control.delete([bindingStores[other.kind],other.id]);
        for(const hint of bindingKeys(bindingStores[other.kind]+'Hint',other.id))control.delete(hint);
      }
      for(const hint of bindingKeys(bindingStores[kind]+'Hint',change.id))control.delete(hint);
      if(alias)control.delete(alias);
      if(change.next)control.put(options.fileIdentity.slot?{...change.next,slot:options.fileIdentity.slot}:change.next,key);
      else control.delete(key);
    }).catch(abort);
  }
  function touchWork(tx,revision) {
    tx.objectStore('library').put(revision ?? root.TAStore.uid('state'),'workRevision');
    // Independent work-state writes change the restore report token without
    // changing the manuscript revision. Full library commits notify once.
    if(!tx.objectStoreNames.contains(records))
      tx.addEventListener('complete',announceCommit,{once:true});
  }
  function enqueueDraftWrite(operation) {
    // An earlier local save may publish a new revision while this draft waits.
    // Never follow it into a replacement collection, even in this window.
    const identity=libraryIdentity;
    return enqueue(()=>operation(head=>head?.seq===currentRevision && headIdentity(head)===identity));
  }
  // Use compound keys in the existing v7 control table. The preset ID in the
  // key is canonical, while the stored document retains its original type.
  const presetKey=(prefix,id)=>{
    const key=root.TAStore.idKey(id);
    if(key===undefined)throw conflict();
    return [prefix,key];
  };
  const presetMeta='chatPresetHistoryMeta',presetIds='chatPresetHistoryId',presetLatest='chatPresetHistoryLatest';
  const ownerRange=(prefix,id,before)=>{
    const start=presetKey(prefix,id);
    return IDBKeyRange.bound(start,before ?? [...start,[]],false,!!before);
  };
  const sameKey=(a,b)=>Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((v,i)=>v===b[i]);
  function clearPresetHistory(control){
    for(const name of [presetVersions,presetLimits,presetMeta,presetIds,presetLatest])control.delete(syncRange(name));
  }
  function insertPresetSnapshot(control,row){
    const history=root.TAChatPresetHistory,info=history.summary(row),key=history.metaKey(info);
    control.add(row,info.bodyKey);
    control.add(info,key);
    control.add(info.bodyKey,presetKey(presetIds,row.id));
    return key;
  }
  function restorePresetHistory(control,state,merge=false){
    // A merge can retain the local undo target even when it imports a future timestamp.
    const previous=merge?control.getAll(syncRange(presetLatest)):null;
    clearPresetHistory(control);
    if(!state)return;
    const {snapshots,limits}=root.TAChatPresetHistory.normalize(state);
    const keys=new Map();
    for(const row of snapshots){
      const key=insertPresetSnapshot(control,row);
      keys.set(key[3],key);
      control.put(key,presetKey(presetLatest,row.presetId));
    }
    if(previous)previous.onsuccess=()=>{
      for(const key of previous.result)if(sameKey(key,keys.get(key?.[3])))control.put(key,[presetLatest,key[1]]);
    };
    for(const row of limits)control.add(row,presetKey(presetLimits,row.presetId));
  }
  async function reconcilePresetHistory(control){
    // A works-only replacement keeps the separate history. Reconcile all
    // previous owners, including those with orphaned summaries or pointers.
    await ensurePresetIds(control,true);
    const keys=await Promise.all([presetVersions,presetMeta,presetLatest].map(name=>request(control.getAllKeys(syncRange(name)))));
    for(const id of new Set(keys.flat().map(key=>key[1])))await presetIndex(control,id);
  }
  // Older v7 clients only wrote bodies. A replacement can keep both the
  // count and the canonical ID while changing its owner or native key type.
  async function ensurePresetIds(control,audit=false){
    const affected=new Set();
    if(!audit){
      const [bodies,ids]=await Promise.all([presetVersions,presetIds].map(name=>request(control.count(syncRange(name)))));
      if(bodies===ids)return affected;
    }
    const registered=new Map(),seen=new Set();
    const [keys]=await Promise.all([
      request(control.getAllKeys(syncRange(presetVersions))),
      eachRecord(control,syncRange(presetIds),(key,bodyKey)=>{
        if(key.length===2 && typeof key[1]==='string')registered.set(key[1],bodyKey);
        else control.delete(key);
      })]);
    for(const key of keys){
      const name=String(key[2]);
      if(key.length!==3 || typeof key[1]!=='string' || !root.TAChatPresets.isId(key[2]) || seen.has(name))throw conflict();
      seen.add(name);
      const previous=registered.get(name);
      if(!sameKey(previous,key)){
        control.put(key,presetKey(presetIds,key[2]));
        // Follow a reused ID to both owners, leaving unrelated legacy
        // histories without a registry entry lazy until first opened.
        if(Array.isArray(previous) && previous[0]===presetVersions && root.TAChatPresets.isId(previous[1])){
          affected.add(String(previous[1]));
          affected.add(key[1]);
        }
      }
      registered.delete(name);
    }
    for(const id of registered.keys())control.delete([presetIds,id]);
    return affected;
  }
  function storedSnapshot(value,key){
    const row=root.TAChatPresetHistory.validateSnapshot(value,true);
    if(!sameKey(key,[...presetKey(presetVersions,row.presetId),row.id]))throw conflict();
    return row;
  }
  function matchesSummary(key,info){
    const history=root.TAChatPresetHistory;
    try{return sameKey(key,history.metaKey(history.validateSummary(info)));}
    catch{return false;} // A bad derived header is recoverable from its body.
  }
  async function registeredBody(control,bodyKey){
    return sameKey(await request(control.get(presetKey(presetIds,bodyKey[2]))),bodyKey);
  }
  // Only inspect this owner's keys and lightweight headers. Read a body
  // solely when its header is missing or no longer addresses that exact key.
  async function presetIndex(control,id,onRepair){
    const [bodies,latest,limit]=await Promise.all([
      request(control.getAllKeys(ownerRange(presetVersions,id))),
      request(control.get(presetKey(presetLatest,id))),request(control.get(presetKey(presetLimits,id)))]);
    const history=root.TAChatPresetHistory,missing=new Map(),index=new Map();
    let repaired=false;
    if(limit!==undefined && !root.TAStore.sameId(history.validateLimit(limit).presetId,id))throw conflict();
    for(const key of bodies){
      if(key.length!==3 || !root.TAChatPresets.isId(key[2]) || missing.has(String(key[2])))throw conflict();
      missing.set(String(key[2]),key);
    }
    await eachRecord(control,ownerRange(presetMeta,id),(key,info)=>{
      const bodyKey=missing.get(key[3]);
      if(!bodyKey || !matchesSummary(key,info) || !sameKey(info.bodyKey,bodyKey)){
        control.delete(key);repaired=true;return;
      }
      missing.delete(key[3]);
      index.set(key[3],{key,bodyKey,time:key[2],id:bodyKey[2]});
    });
    for(const [name,bodyKey] of missing){
      const row=storedSnapshot(await request(control.get(bodyKey)),bodyKey);
      const info=history.summary(row),key=history.metaKey(info);
      control.put(info,key);repaired=true;
      onRepair?.(row);
      index.set(name,{key,bodyKey,time:row.time,id:row.id});
    }
    const pointer=latest && sameKey(latest,index.get(latest[3])?.key)?latest:null;
    if(latest!==undefined && !pointer){control.delete(presetKey(presetLatest,id));repaired=true;}
    return {index,pointer,keep:limit?.keep,repaired};
  }
  // Audit the registry at most once per transaction. A clear needs only
  // the physical keys, so do not rebuild bodies about to be removed.
  async function presetIndexes(control,owners,{audit=false,clear,onRepair}={}){
    const indexes=new Map();
    if(clear!==undefined)audit=true;
    for(const id of owners){
      const owner=String(id);
      const entry=root.TAStore.sameId(owner,clear)?{index:new Map()}:await presetIndex(control,owner,onRepair);
      indexes.set(owner,entry);
      if(entry.repaired)audit=true;
      // Earlier v7 repairs could leave correct summaries but a stale registry.
      // Check only this owner's exact addresses before trusting equal counts.
      if(!audit){
        const registered=await Promise.all([...entry.index.values()].map(item=>registeredBody(control,item.bodyKey)));
        if(registered.includes(false))audit=true;
      }
    }
    const affected=await ensurePresetIds(control,audit);
    for(const owner of affected)if(!indexes.has(owner))await presetIndex(control,owner);
    return indexes;
  }
  async function editPresetHistory(control,change){
    const history=root.TAChatPresetHistory;
    if(!Array.isArray(change.snapshots))throw conflict();
    const owners=new Map(),fresh=new Set();
    const include=id=>{
      const key=presetKey(presetMeta,id)[1];
      if(!owners.has(key))owners.set(key,[]);
      return owners.get(key);
    };
    if(change.clear!==undefined)include(change.clear);
    if(change.limit)include(history.validateLimit(change.limit).presetId);
    for(const row of change.snapshots){
      include(history.validateSnapshot(row).presetId).push(row);
      if(fresh.has(String(row.id)))throw conflict();
      fresh.add(String(row.id));
    }
    const indexes=await presetIndexes(control,owners.keys(),{audit:fresh.size>0,clear:change.clear});
    for(const [id,rows] of owners){
      const lastKey=presetKey(presetLatest,id),limitKey=presetKey(presetLimits,id);
      if(root.TAStore.sameId(id,change.clear)){
        const keys=await request(control.getAllKeys(ownerRange(presetVersions,id)));
        for(const key of keys)control.delete(presetKey(presetIds,key[2]));
        for(const name of [presetVersions,presetMeta])control.delete(ownerRange(name,id));
        control.delete(lastKey);control.delete(limitKey);
      }
      const {index,pointer,keep}=indexes.get(id);
      const limit=root.TAStore.sameId(id,change.limit?.presetId)?change.limit:null;
      if(limit)control.put(limit,limitKey);
      const priority=[];
      for(const row of rows){
        if((await request(control.getKey(presetKey(presetIds,row.id))))!==undefined)throw conflict();
        const key=insertPresetSnapshot(control,row);
        index.set(key[3],{key,bodyKey:[presetVersions,id,row.id],time:row.time,id:row.id});
        priority.push(row.id);
      }
      if(rows.length)control.put(index.get(String(rows.at(-1).id)).key,lastKey);
      else if(pointer)priority.push(pointer[3]);
      const max=limit?.keep ?? keep;
      if(max)for(const item of history.excess([...index.values()],max,priority)){
        control.delete(item.key);control.delete(item.bodyKey);control.delete(presetKey(presetIds,item.id));
      }
    }
  }
  async function readPresetData(read){
    if(!activeDatabase)throw unavailable();
    const owner=libraryIdentity,control=activeDatabase.transaction(['library']).objectStore('library');
    const [head,result]=await Promise.all([request(control.get(headKey)),read(control)]);
    if(headIdentity(head)!==owner || owner!==libraryIdentity || head?.seq!==currentRevision)throw staleRevision();
    return result;
  }
  // Explicit full reads are for portable backup / validation. Never copy any
  // derived indexes, local undo pointers or device bindings into the state.
  async function presetBodies(control){
    const rows=[];
    await eachRecord(control,syncRange(presetVersions),(key,row)=>{
      if(!sameKey(key,[...presetKey(presetVersions,row.presetId),row.id]))throw conflict();
      rows.push(row);
    });
    return rows;
  }
  function readChatPresetHistory(){
    return readPresetData(async control=>{
      const [snapshots,limits]=await Promise.all([presetBodies(control),request(control.getAll(syncRange(presetLimits)))]);
      return root.TAChatPresetHistory.normalize({version:1,snapshots,limits},{stored:true});
    });
  }
  function writePresetData(write){
    if(!activeDatabase)throw unavailable();
    return enqueueDraftWrite(valid=>new Promise((resolve,reject)=>{
      const tx=activeDatabase.transaction(['library'],'readwrite'),control=tx.objectStore('library');
      let failure,result;
      const abort=error=>{failure=error;tx.abort();};
      tx.onabort=()=>reject(storageError(failure || tx.error));
      tx.oncomplete=()=>resolve(result);
      const head=control.get(headKey);
      head.onsuccess=()=>{
        if(!valid(head.result))return abort(staleRevision());
        try{write(control,value=>{result=value;touchWork(tx);},abort);}
        catch(error){abort(error);}
      };
    }));
  }
  // Page cursors and detail reads belong to one committed manuscript and
  // work revision. Index-only repairs leave that logical revision unchanged.
  function historyTransaction(mode,expected,operation){
    if(!activeDatabase)throw unavailable();
    const identity=libraryIdentity,seq=currentRevision,db=activeDatabase;
    return enqueue(()=>new Promise((resolve,reject)=>{
      const tx=db.transaction('library',mode),control=tx.objectStore('library');
      let failure,result;
      tx.onabort=()=>reject(storageError(failure || tx.error));
      tx.oncomplete=()=>{
        if(failure)return reject(storageError(failure));
        if(db!==activeDatabase || identity!==libraryIdentity || seq!==currentRevision)reject(staleRevision());
        else resolve(result);
      };
      Promise.all([request(control.get(headKey)),request(control.get('workRevision'))]).then(async([head,token])=>{
        const revision={identity,seq,workRevision:token ?? null};
        if(db!==activeDatabase || identity!==libraryIdentity || currentRevision!==seq || head?.seq!==seq ||
           headIdentity(head)!==identity || expected && (expected.identity!==identity || expected.seq!==seq ||
             expected.workRevision!==revision.workRevision))throw staleRevision();
        result=await operation(control,revision,tx);
      }).catch(error=>{failure=error;try{tx.abort();}catch{/* Already aborted by IndexedDB. */}});
    }));
  }
  function checkChatPresetRevision(revision){
    return historyTransaction('readonly',revision,()=>{});
  }
  function summaryPage(control,id,before,size){
    const history=root.TAChatPresetHistory,rows=[];
    return new Promise((resolve,reject)=>{
      const scan=control.openCursor(ownerRange(presetMeta,id,before),'prev');
      scan.onerror=()=>reject(scan.error);
      scan.onsuccess=()=>{
        try{
          const cursor=scan.result;
          if(!cursor)return resolve({rows,next:null});
          if(rows.length===size)return resolve({rows,next:history.metaKey(rows.at(-1))});
          const item=history.validateSummary(cursor.value);
          if(!sameKey(cursor.key,history.metaKey(item)))throw conflict();
          rows.push(item);cursor.continue();
        }catch(error){reject(error);}
      };
    });
  }
  async function presetReadback(control){
    const ids=[],pointers=[],summaries=[];
    const [keys]=await Promise.all([
      request(control.getAllKeys(syncRange(presetMeta))),
      eachRecord(control,syncRange(presetIds),(key,value)=>ids.push([key,value])),
      eachRecord(control,syncRange(presetLatest),(key,value)=>pointers.push([key,value]))]);
    for(const owner of new Set(keys.map(key=>key[1]))){
      let before=null;
      do{
        const page=await summaryPage(control,owner,before,5);
        summaries.push(...page.rows);before=page.next;
      }while(before);
    }
    return {ids,pointers,summaries};
  }
  function readChatPresetPage(id,query){
    const {before,size,revision}=root.TAChatPresetHistory.validateQuery(id,query);
    return historyTransaction(before?'readonly':'readwrite',revision,async(control,current)=>{
      let keep;
      if(!before){
        const indexes=await presetIndexes(control,[id]);
        keep=indexes.get(String(id)).keep;
      }else keep=(await request(control.get(presetKey(presetLimits,id))))?.keep;
      return {...await summaryPage(control,id,before,size),keep,revision:current};
    });
  }
  async function loadPresetSnapshot(control,item){
    const row=storedSnapshot(await request(control.get(item.bodyKey)),item.bodyKey);
    if(row.time!==item.time || row.label!==item.label || row.reason!==item.reason)throw staleRevision();
    return row;
  }
  function readChatPresetSnapshot(item,revision){
    if(!revision)throw staleRevision();
    const info=root.TAChatPresetHistory.validateSummary(structuredClone(item));
    return historyTransaction('readonly',revision,control=>loadPresetSnapshot(control,info));
  }
  function latestChatPresetSnapshot(id){
    return historyTransaction('readwrite',null,async control=>{
      const latest=await request(control.get(presetKey(presetLatest,id)));
      if(Array.isArray(latest) && latest.length===4 && latest[0]===presetMeta && latest[1]===root.TAStore.idKey(id)){
        const item=await request(control.get(latest));
        if(matchesSummary(latest,item) && await request(control.getKey(item.bodyKey)) &&
          await registeredBody(control,item.bodyKey))return loadPresetSnapshot(control,item);
      }
      let restored;
      const indexes=await presetIndexes(control,[id],{onRepair:row=>{
        if(!restored || row.time>restored.time || row.time===restored.time && String(row.id)>String(restored.id))restored=row;
      }});
      const {pointer}=indexes.get(String(id));
      const item=pointer?root.TAChatPresetHistory.validateSummary(await request(control.get(pointer))):
        (await summaryPage(control,id,null,1)).rows[0];
      if(pointer && !sameKey(root.TAChatPresetHistory.metaKey(item),pointer))throw conflict();
      if(restored && restored.id===item?.id)return restored;
      return item?loadPresetSnapshot(control,item):null;
    });
  }
  async function updateChatPresetHistory(change,revision){
    const patch=structuredClone(change);
    return historyTransaction('readwrite',revision,async(control,current,tx)=>{
      await editPresetHistory(control,patch);
      touchWork(tx);
    });
  }
  async function readChatPresetSync(id){
    const key=presetKey(presetSync,id);
    const row=await readPresetData(control=>request(control.get(key)));
    if(row===undefined)return null;
    if(row.value?.base!=null){
      row.value.base=root.TAChatPresets.stripLegacyCloudFields(row.value.base);
      if(!root.TAChatPresets.valid(row.value.base))throw conflict();
    }
    if(!root.TAStore.sameId(row.presetId,id) || root.TAChatPresets.hasSensitiveData(row))throw conflict();
    return row.value;
  }
  async function saveChatPresetSync(id,value){
    const key=presetKey(presetSync,id),row={presetId:id,value:structuredClone(value)};
    if(root.TAChatPresets.hasSensitiveData(row))throw conflict();
    return writePresetData((control,done)=>{
      if(value===null)control.delete(key);
      else control.put(row,key);
      done();
    });
  }
  // Session drafts never enter the manuscript store. In a legacy browser
  // where IndexedDB is absent keep just a live-window copy, scoped to its owner.
  const temporarySessions=new Map();
  let temporaryOwner;
  function temporary(){
    if(root.indexedDB)throw unavailable();
    const owner=root.TAStore.legacyIdentity?.();
    if(owner!==temporaryOwner){temporarySessions.clear();temporaryOwner=owner;}
    return temporarySessions;
  }
  function sessionConflict(){
    return Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
  }
  function sessionRow(row,owner,summary=false){
    if(!row)return null;
    const {localOwner,...value}=row;
    // Older versions only recorded localOwner and deferred detaching until
    // the next read. Never authorize an old binding with a new owner's token.
    if([localOwner,value.libraryIdentity].some(key=>key!=null && key!==owner))
      root.TACreationSessions.detach(value,owner);
    else value.libraryIdentity=owner;
    if(!summary)return value;
    const {id,kind,status,title,brief,pinned,boundWorks,updatedAt}=value;
    return {id,kind,status,title,brief,pinned,boundWorks,updatedAt,libraryIdentity:owner};
  }
  async function listCreationSessions({summary=false}={}){
    if(!activeDatabase)return Array.from(temporary().values(),row=>sessionRow(structuredClone(row),temporaryOwner,summary));
    const owner=libraryIdentity,tx=activeDatabase.transaction(['library',sessions]),rows=[];
    const [head]=await Promise.all([request(tx.objectStore('library').get(headKey)),
      eachRecord(tx.objectStore(sessions).index('updatedAt'),null,(_,row)=>rows.push(sessionRow(row,owner,summary)))]);
    if(headIdentity(head)!==owner || owner!==libraryIdentity)throw conflict();
    return rows.reverse();
  }
  async function getCreationSession(id){
    const key=root.TAStore.idKey(id);
    if(key===undefined)return null;
    if(!activeDatabase)return sessionRow(structuredClone(temporary().get(key)),temporaryOwner);
    const owner=libraryIdentity,tx=activeDatabase.transaction(['library',sessions]);
    const [head,row]=await Promise.all([request(tx.objectStore('library').get(headKey)),request(tx.objectStore(sessions).get(key))]);
    if(headIdentity(head)!==owner || owner!==libraryIdentity)throw conflict();
    return sessionRow(row,owner);
  }
  function changeSession(key,row,expected){
    const check=before=>{
      if(expected!==undefined && (before?.updatedAt ?? null)!==expected)throw sessionConflict();
    };
    if(!activeDatabase){
      const table=temporary();
      if(key===undefined){
        const ids=Array.from(table.values()).filter(r=>r.status==='adopted').map(r=>r.id);
        for(const id of ids)table.delete(id);
        return ids;
      }
      check(table.get(key));
      if(!row)return table.delete(key);
      table.set(key,structuredClone(row));return row;
    }
    return enqueueDraftWrite(valid=>new Promise((resolve,reject)=>{
      const tx=activeDatabase.transaction(['library',sessions],'readwrite'),table=tx.objectStore(sessions);
      let failure,result;
      const abort=error=>{failure=error;tx.abort();};
      tx.onabort=()=>reject(storageError(failure || tx.error));
      tx.oncomplete=()=>resolve(result);
      const head=tx.objectStore('library').get(headKey);
      head.onsuccess=()=>{
        if(!valid(head.result)){abort(conflict());return;}
        const read=key===undefined?table.index('status').getAllKeys('adopted'):table.get(key);
        read.onsuccess=()=>{
          try{
            if(key===undefined){
              result=read.result;
              if(!result.length)return;
              for(const id of result)table.delete(id);
            }else{
              check(sessionRow(read.result,libraryIdentity));
              if(row){table.put({...row,localOwner:libraryIdentity});result=row;}
              else{
                result=!!read.result;
                if(!result)return;
                table.delete(key);
              }
            }
            touchWork(tx);
          }catch(error){abort(error);}
        };
      };
    }));
  }
  async function saveCreationSession(value,expectedUpdatedAt){
    const row=root.TACreationSessions.normalize(value);
    const owner=activeDatabase?libraryIdentity:root.TAStore.legacyIdentity();
    if(row.libraryIdentity!==undefined && row.libraryIdentity!==owner)throw staleRevision();
    row.libraryIdentity=owner;
    return changeSession(row.id,row,expectedUpdatedAt);
  }
  // A draft and its owning session have independent revision clocks. Check
  // both inside the manuscript transaction, including on the inverse write.
  function commitSession(tx,identity,session,guard,abort){
    const row=root.TACreationSessions.normalize(session.row);
    if(identity!==session.libraryIdentity || row.libraryIdentity!==identity)throw staleRevision();
    const table=tx.objectStore(sessions),read=table.get(row.id);
    function write(){
      if((guard && !guard()) || !session.guard())throw conflict();
      table.put({...row,localOwner:identity});
    }
    read.onsuccess=()=>{
      try{
        const before=sessionRow(read.result,identity);
        if((before?.updatedAt ?? null)!==session.expected ||
           before && Date.parse(row.updatedAt)<=Date.parse(before.updatedAt))throw sessionConflict();
        if(session.exclusiveBatch===undefined)return write();
        // Another session can claim this batch without advancing the library head.
        // Check in the same write transaction that removes or restores its drafts.
        walkRecords(table,null,(_,peer)=>{
          if(root.TACreationSessions.otherBatchOwner(peer,session.exclusiveBatch,row.id,identity))
            throw Error('另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。');
        },write,abort);
      }catch(error){abort(error);}
    };
  }
  async function deleteCreationSession(id,expectedUpdatedAt){
    const key=root.TAStore.idKey(id);
    return key===undefined?false:changeSession(key,null,expectedUpdatedAt);
  }
  async function clearArchivedCreationSessions(){
    return changeSession(undefined);
  }
  async function replacementGuard() {
    if(!activeDatabase)throw new Error('完整工作状态需要 IndexedDB');
    // Replacement can repair malformed auxiliary records. Only the commit guards are needed.
    const expected=currentRevision,control=activeDatabase.transaction('library').objectStore('library');
    const [head,token]=await Promise.all([request(control.get(headKey)),request(control.get('workRevision'))]);
    if((head?.seq??0)!==expected)throw conflict();
    return {token:token??null,state:null};
  }
  async function workingState(withLibrary=false,allowDetached=false,{includeSessions=false}={}) {
    const db=activeDatabase;
    if(!db)throw new Error('完整工作状态需要 IndexedDB');
    return readWorkingState(db,currentRevision,withLibrary,allowDetached,withLibrary || allowDetached,includeSessions);
  }
  async function readWorkingState(db,expected,withLibrary,allowDetached=false,includeFiles=withLibrary || allowDetached,includeSessions=false) {
    const names=['library','drafts','creationRecords','versions','versionLimits'];
    if(withLibrary)names.push(records);
    if(includeSessions)names.push(sessions);
    const tx=db.transaction(names),ctrl=tx.objectStore('library'),policies=tx.objectStore('versionLimits');
    const verify=withLibrary && includeFiles && root.TAChatPresetHistory && root.TARecoveryVerification?.trackPresetIndex;
    const [head,token,drafts,versions,model,keys,limits,parts,files,history,presetRows,retention,index]=await Promise.all([
      request(ctrl.get(headKey)),request(ctrl.get('workRevision')),request(tx.objectStore('drafts').getAll()),
      request(tx.objectStore('versions').getAll()),request(tx.objectStore('creationRecords').getAll()),
      request(policies.getAllKeys()),request(policies.getAll()),withLibrary?request(tx.objectStore(records).getAll()):null,
      includeFiles?syncData(ctrl,false):null,
      includeSessions?request(tx.objectStore(sessions).getAll()):null,
      presetBodies(ctrl),request(ctrl.getAll(syncRange(presetLimits))),
      verify?presetReadback(ctrl).catch(()=>null):null,
    ]);
    if(!allowDetached && (head?.seq??0)!==expected)throw conflict();
    const work=root.TAWorkBackup.normalize({drafts,versions,records:model.filter(row=>!row.localRecovery),
      ...(presetRows.length || retention.length?{chatPresetHistory:{version:1,snapshots:presetRows,limits:retention}}:{}),
      ...(history?{creationSessions:history.map(row=>sessionRow(row,headIdentity(head)))}:{}),limits:keys.map((key,i)=>{
      const [kind,id]=JSON.parse(key);return {kind,id,keep:limits[i]};
    })},{stored:true});
    if(verify)verify(work,index);
    return {token:token??null,revision:head?.seq??0,state:work,library:withLibrary?unpack(parts):null,
      ...(files?{syncHints:(head?.seq??0)===expected?files.hints:[],boundWorks:files.boundWorks}:{})};
  }
  // The preview worker reads the same committed revision as the window. It
  // never creates, upgrades, migrates or attaches the daily database.
  async function previewBaseline(expected,includeLibrary,includeWork,{includeSessions=false}={}) {
    let db=activeDatabase;
    if(!db){
      try{
        const opening=indexedDB.open(liveName);
        opening.onupgradeneeded=()=>opening.transaction.abort();
        db=await request(opening);
      }catch{throw Object.assign(unavailable(),{code:'preview-storage-unavailable'});}
    }
    try{
      if(includeWork){
        try{return await readWorkingState(db,expected,includeLibrary,false,false,includeSessions);}
        catch{/* A verified library can still be replaced when its old working records are damaged. */}
      }
      const tx=db.transaction(includeLibrary?['library',records]:['library']),control=tx.objectStore('library');
      const [head,token,rows]=await Promise.all([request(control.get(headKey)),request(control.get('workRevision')),
        includeLibrary?request(tx.objectStore(records).getAll()):null]);
      if(head?.seq!==expected)throw conflict();
      return {token:token??null,state:null,library:rows?unpack(rows):null,damagedWork:includeWork};
    }finally{if(db!==activeDatabase)db.close();}
  }
  function restoreWork(tx,transfer,owner) {
    const history=root.TAHistory, state=transfer.data;
    restorePresetHistory(tx.objectStore('library'),state.chatPresetHistory,transfer.mode==='merge');
    for(const name of ['drafts','creationRecords',...history.tables])tx.objectStore(name).clear();
    for(const row of state.drafts)tx.objectStore('drafts').add(row);
    for(const row of state.records)tx.objectStore('creationRecords').add(row);
    if(state.creationSessions!==undefined){
      const table=tx.objectStore(sessions);
      table.clear();
      for(const row of state.creationSessions)
        table.add({...root.TAWorkBackup.localSession(root.TACreationSessions.normalize(row),owner),localOwner:owner});
    }
    // Source sequence numbers are device-local. Fresh keys also invalidate previously opened comparisons.
    history.append(tx,state.versions,false);
    for(const row of state.limits)tx.objectStore('versionLimits').put(row.keep,row.key);
    tx.objectStore('library').put(transfer.epoch,'creationEpoch');
  }
  function detachLocalSessions(tx,owner,keepDrafts,abort){
    const table=tx.objectStore(sessions),kept=new Map();
    let touched=!keepDrafts; // A full transfer publishes its own token.
    function noteChange(){if(!touched){touchWork(tx);touched=true;}}
    function detachSessions(){
      walkRecords(table,null,(_,row)=>{
        if(!Number.isFinite(Date.parse(row.updatedAt)))return;
        const batch=root.TAStore.idKey(row.drafts?.creationBatchId);
        root.TACreationSessions.detach(row,owner,keepDrafts,kept.get(batch) ?? []);
        table.put({...row,localOwner:owner});noteChange();
      },()=>{},abort);
    }
    if(!keepDrafts)return detachSessions();
    // Start the session cursor in the final draft cursor callback, while this
    // transaction is still active. Saved plans exist only on the draft shelf.
    const shelf=tx.objectStore('drafts');
    walkRecords(shelf,null,(_,row)=>{
      const {plan}=row,batch=root.TAStore.idKey(plan?.batchId);
      if(batch!==undefined){
        if(!kept.has(batch))kept.set(batch,[]);
        kept.get(batch).push(plan);
      }
      if(plan?.creationInput){
        root.TACreationSessions.detachDraft(plan,owner);
        shelf.put(row);noteChange();
      }
    },detachSessions,abort);
  }
  function commit(db,expected,batch,options={}) {
    const {guard,snapshots=[],importSnapshots=[],chatPresetSnapshots=[],draft,clear,archive,epoch,transfer,session}=options;
    // Replacing the collection owns the history indexes for the entire transaction.
    if(chatPresetSnapshots.length && (transfer || clear || options.identity))throw conflict();
    const detach=options.identity && !clear && transfer?.data.creationSessions===undefined && db.objectStoreNames?.contains(sessions);
    const history=root.TAHistory,trash=options.trash;
    const tables=['library',records];
    if (clear || transfer || snapshots.length || importSnapshots.length || options.restore) tables.push(...history.tables);
    if (clear || transfer || draft || detach) tables.push('drafts');
    if (clear || transfer) tables.push('creationRecords');
    if (clear || transfer?.data.creationSessions!==undefined || detach || session) tables.push(sessions);
    return new Promise((resolve,reject) => {
      const tx=db.transaction(tables,'readwrite'),control=tx.objectStore('library'),parts=tx.objectStore(records);
      let failure;
      const abort=error=>{if (!failure) {failure=error;tx.abort();}};
      tx.onabort=()=>reject(storageError(failure || tx.error));
      tx.oncomplete=()=>{resolve(expected+1);if(db.name===liveName)announceCommit();};
      const get=control.get(headKey);
      get.onsuccess=()=>{
        const old=get.result;
        if ((old?.seq ?? 0)!==expected) { abort(staleRevision()); return; }
        if (guard && !guard()) { abort(conflict()); return; }
        if (transfer) {
          const token=control.get('workRevision');
          token.onsuccess=()=>{if((token.result??null)!==transfer.expected)abort(conflict());};
        }
        if (options.restore) {
          // A different window may prune the selected revision after the comparison was opened.
          const source=tx.objectStore('versionInfo').get(options.restore.seq);
          source.onsuccess=()=>{if (source.result?.entity!==options.restore.entity) abort(conflict());};
        }
        function finish(previous) {
          // Another window may have bound a file after preflight. Keep both ID
          // spellings and every write (including the inverse) in this transaction.
          try {
            const keys=(options.forbidBoundDeletion ?? []).flatMap(({kind,id})=>bindingKeys(bindingStores[kind],id));
            let left=keys.length;
            if(!left)return write(previous);
            for(const key of keys){
              const binding=control.get(key);
              binding.onsuccess=()=>{
                if(binding.result!==undefined)
                  return abort(Object.assign(Error('新增内容已有后续引用，请先解除关联再撤销。'),{code:'work-in-use'}));
                if(!--left)write(previous);
              };
            }
          } catch(error){abort(error);}
        }
        function write(previous) {
          try {
            if (guard && !guard()) { abort(conflict());return; }
            if (options.undo==='discard') {control.delete(undoKey);control.delete(checkpointKey);}
            else if (options.undo==='current') {
              // Recovery must not resurrect an item after its trash entry was purged.
              control.put({full:true,rows:batch.rows},checkpointKey);
              control.put({checkpoint:true},undoKey);
            }
            else if (previous?.full || previous?.data) {
              // A bulk operation already has the independent recovery copy. Keep it if a later
              // incremental write needs to replace its much smaller one-step inverse.
              control.put(previous,checkpointKey);
              control.put({checkpoint:true},undoKey);
            } else if (previous) control.put(previous,undoKey);
            if (batch.full) parts.clear();
            for (const row of batch.rows) parts.put(batch.full ? row : {...row,writeSeq:expected+1});
            updateBindings(control,batch,options,abort);
            if(options.identity || clear || transfer?.mode==='replace'){
              control.delete(syncRange(trashInfo));control.delete(syncRange(trashBody));
            }
            for(const record of options.migratedTrash || []){
              if(!Object.hasOwn(record,'unreadableRaw')){addTrash(control,record);continue;}
              // Preserve a damaged legacy body verbatim. Its summary can still
              // be purged without blocking migration of the active manuscripts.
              control.add(record.summary,[trashInfo,record.summary.id]);
              if(record.unreadableRaw!==null)control.add({unreadableRaw:record.unreadableRaw},[trashBody,record.summary.id]);
            }
            if(trash?.add)addTrash(control,trash.add);
            else if(trash)removeTrash(control,trash.remove,abort);
            const boundary=batch.full || transfer || clear || draft || session || snapshots.length || importSnapshots.length ||
              chatPresetSnapshots.length || options.restore || options.fileBinding || options.identity;
            const identity=options.identity ?? headIdentity(old) ?? root.TAStore.uid('library');
            control.put({seq:expected+1,format,scopedSince:boundary ? expected+1 : old?.scopedSince ?? expected,identity},headKey);
            if (archive) control.put(archive,archiveKey);
            if (draft) root.TAStudioDrafts.writeTo(tx.objectStore('drafts'),draft,abort);
            if (session) commitSession(tx,headIdentity(old),session,guard,abort);
            if (transfer) restoreWork(tx,transfer,identity);
            else if(old && options.identity && !clear && root.TAChatPresetHistory)reconcilePresetHistory(control).catch(abort);
            if (detach) detachLocalSessions(tx,identity,!transfer,abort);
            if (clear) {
              clearPresetHistory(control);
              control.put(epoch,'creationEpoch'); control.delete(archiveKey);
              for (const name of [...history.tables,'drafts','creationRecords',sessions]) tx.objectStore(name).clear();
            }
            if (importSnapshots.length) history.appendImported(tx,importSnapshots,snapshots,abort);
            else if (snapshots.length) history.append(tx,snapshots);
            if(chatPresetSnapshots.length)editPresetHistory(control,{snapshots:chatPresetSnapshots}).catch(abort);
            if (clear || transfer || draft || session || snapshots.length || importSnapshots.length || chatPresetSnapshots.length)
              touchWork(tx,transfer?.epoch);
          } catch (error) { abort(error); }
        }
        if (batch.full) {
          if (options.undo==='keep' && old?.format===format) {
            const getAll=parts.getAll();
            getAll.onsuccess=()=>finish({full:true,rows:getAll.result});
          } else if (options.undo==='migrate') {
            const previous=control.get(undoKey);
            previous.onsuccess=()=>finish(previous.result?.data ? previous.result : {data:old.data});
          } else {
            finish(options.fallback ? {data:options.fallback} : options.undo==='keep' && old ? {data:old.data} : null);
          }
          return;
        }
        if (old?.format!==format) {abort(conflict());return;}
        // Only read the persisted values actually needed to undo this edit.
        let remaining=batch.rows.length;
        const prior=[];
        for (const row of batch.rows) {
          const getOld=parts.get(row.key);
          getOld.onsuccess=()=>{
            if (!getOld.result || getOld.result.body!==row.body) {abort(conflict());return;}
            if(row.key.startsWith('["personas",') && root.TAStore.personaIdentity(row.value)!==root.TAStore.personaIdentity(getOld.result.value)){
              abort(conflict());return;
            }
            prior.push(getOld.result);
            if (--remaining===0) finish({full:false,rows:prior});
          };
        }
      };
    });
  }
  // Never install this connection as the active store or run profile migration.
  // Both snapshot materialization and the fresh read use the normal restore code.
  async function rehearse(name,library,state,syncHints,beforeReadback) {
    if(!rehearsalName(name))throw new Error('Invalid rehearsal database name');
    const db=await open(name);
    try{
      const transfer=state ? root.TAWorkBackup.transfer({token:null},state,'replace') : null;
      const identity=root.TAStore.uid('library');
      const revision=await commit(db,0,pack(library),{transfer,syncHints,fileBinding:{reset:true},undo:'discard',identity});
      // The rehearsal worker owns this copy. Compare against the exact local
      // owner and draft revisions assigned by the isolated restore.
      if(state?.creationSessions)state.creationSessions=root.TAWorkBackup.expectedState(state,transfer,identity).creationSessions;
      beforeReadback();
      return await readWorkingState(db,revision,true,false,true,state?.creationSessions!==undefined);
    }finally{db.close();}
  }
  async function adapt() {
    const store=root.TAStore, marker=store.databaseMarker;
    let migrated=false;
    try { migrated=localStorage.getItem(marker)==='1' || localStorage.getItem(store.KEY)===store.databaseRedirect; } catch (_) {}
    if (!root.indexedDB) {
      if (migrated) throw unavailable();
      const initial=store.load();
      if(initial.fresh && await root.TARestorePoints?.hasPrevious())throw unavailable();
      if(initial.persistent && !initial.corrupt)store.cleanTrashSidecars();
      return initial;
    }
    const db=await open();
    let {head,rows}=await loadedState(db);
    let initial,archive,legacyDamage,migrationSource;
    async function protectMigration(snapshot){
      try{await root.TARestorePoints?.beforeChange(snapshot);}
      catch(error){db.close();throw error;}
    }
    async function previousVersion() {
      const prior=await readControl(db,undoKey);
      try {
        if (prior?.rows) return unpack(prior.full ? prior.rows : rows,prior.full ? [] : prior.rows);
        if (prior?.data) return store.verifyStored(prior.data);
      } catch (_) {}
      const checkpoint=await readControl(db,checkpointKey);
      try {
        if (checkpoint?.full) return unpack(checkpoint.rows);
        if (checkpoint?.data) return store.verifyStored(checkpoint.data);
      } catch (_) {}
      const archived=await readControl(db,archiveKey);
      try {return store.parseSaved(archived?.raw);} catch (_) {return null;}
    }
    if (!head) {
      const legacyRaw=localStorage.getItem(store.KEY), legacy=store.load();
      if (migrated || rows.length || (legacy.fresh && await root.TARestorePoints?.hasPrevious())) {
        let fallback=await previousVersion();
        if (!fallback && rows.length) {try {fallback=unpack(rows);} catch (_) {}}
        initial={corrupt:true,missing:true,raw:null,previous:fallback || (legacy.fresh ? null : legacy.library || legacy.previous)};
      } else if(legacy.corrupt) {
        legacyDamage={raw:legacyRaw,previous:localStorage.getItem(store.KEY+'.previous')};
        initial=legacy;
      } else {
        if (!legacy.persistent && !legacy.fresh) {db.close();throw unavailable();}
        migrationSource=legacyRaw;
        archive=legacyRaw===null ? null : {raw:store.withoutTrash(legacyRaw),previous:store.withoutTrash(localStorage.getItem(store.KEY+'.previous'))};
        if(legacyRaw!==null)await protectMigration(async()=>({
          library:legacy.library,state:(await readWorkingState(db,0,false)).state,
        }));
        try {
          const identity=store.uid('library');
          const seq=await commit(db,0,pack(legacy.library),{undo:'discard',archive,identity,migratedTrash:store.legacyTrashRecords(),
            guard:()=>localStorage.getItem(store.KEY)===legacyRaw});
          head={seq,format,identity}; initial={...legacy,persistent:true,fresh:false};
        } catch (error) {
          ({head,rows}=await loadedState(db));
          if (!head) {db.close();throw error;}
        }
      }
    }
    if (!initial) {
      try {
        initial={library:head.format===format ? unpack(rows) : store.verifyStored(head.data),persistent:true,fresh:false};
      } catch (_) {
        initial={corrupt:true,raw:head.format===format ? JSON.stringify({head,rows}) :
          typeof head.data==='string' ? head.data : JSON.stringify(head.data),previous:await previousVersion()};
      }
      if (!initial.corrupt && head.format!==format) {
        // A v4 database is kept intact if conversion runs out of space or another tab wins.
        await protectMigration(async()=>({
          library:initial.library,state:(await readWorkingState(db,head.seq,false)).state,
        }));
        try {
          const batch=pack(initial.library);
          let seq;
          try {seq=await commit(db,head.seq,batch,{undo:'migrate'});}
          catch(error) {
            if (error.code!=='quota') throw error;
            seq=await commit(db,head.seq,batch,{undo:'preserve'});
          }
          head={seq,format,identity:headIdentity(head)};
        }
        catch (error) {
          const current=await loadedState(db);
          if (current.head?.format!==format) {db.close();throw error;}
          head=current.head; initial.library=unpack(current.rows);
        }
      }
    }
    let locked=!!initial.corrupt;
    const damaged=locked ? {raw:initial.raw,previous:initial.previous} : null;
    activeDatabase=db; currentRevision=head?.seq ?? 0;libraryIdentity=headIdentity(head);
    // An older client preserves a newer collection as a single unknown array.
    // Its first scoped edit must install the new layout and per-ID records together.
    const flatCollections=new Set();
    const layout=rows.find(row=>row.key===layoutKey)?.value;
    if(Array.isArray(layout))for(const slot of layout){
      if(Array.isArray(slot) && slot[1]===null && store.collections.includes(slot[0]))flatCollections.add(slot[0]);
    }
    // Discard startup record copies. Recovery only needs its verified fallback and export text.
    rows=null; head=null;
    const write=async (expected,batch,options)=>{
      try { return await commit(db,expected,batch,options); }
      catch (error) {
        if (error.code!=='quota' || !['keep','current'].includes(options.undo)) throw error;
        return commit(db,expected,batch,{...options,undo:'discard'});
      }
    };
    const persist=async (batch,options)=>{
      currentRevision=await write(currentRevision,batch,options);
      if(options.identity)libraryIdentity=options.identity;
      if(batch.full)flatCollections.clear();
    };
    store.backend='indexedDB';
    store.listTrash=async()=>{if(locked)throw unavailable();return listTrash();};
    store.getTrash=async id=>{if(locked)throw unavailable();return getTrash(id);};
    store.purgeTrash=async ids=>{if(locked)throw unavailable();return purgeTrash(ids);};
    root.TALibraryDB.applyReviewedEdits=(review,selected,guard,replyReference)=>enqueue(async()=>{
      if(locked || currentRevision!==review.base || !guard())throw staleRevision();
      const affected=new Set();
      for(const change of review.changes){
        if(change.review && !selected.has(change.key))continue;
        const issue=referenceIssue(review.library,change,replyReference);
        if(issue)throw new Error(issue);
        const target=store.byId(review.library[change.collection],change.id);
        root.TARecordEdits.apply(target,change);
        affected.add(keyOf(change.collection,change.id));
      }
      const scopes=review.scopes.filter(([field,id])=>affected.has(keyOf(field,id)));
      let revision=review.seq;
      if(scopes.length)revision=await write(revision,changes(review.library,scopes),{guard,undo:'keep'});
      else if((await readControl(db,headKey))?.seq!==revision)throw staleRevision();
      if(!guard())throw staleRevision();
      currentRevision=revision;
      return review.library;
    });
    store.save=(library,guard,snapshots,draft,scopes,restore,transfer,importSnapshots,fileBinding,syncHints,replacement=false,trashMutation,session,forbidBoundDeletion,chatPresetSnapshots=[])=>{
      if (locked) throw new Error('请先恢复资料库。');
      const trash=store.trashChange(trashMutation);
      const presetSnapshots=structuredClone(chatPresetSnapshots);
      if(trash && (replacement || transfer?.mode==='replace') || session && (replacement || transfer))throw conflict();
      let batch;
      const promote=scopes?.some(([field])=>flatCollections.has(field));
      if (!trash && !replacement && !promote && scopes?.length && scopes.every(([field,,mode])=>!payloadFields.has(field) || mode==='metadata')) batch=changes(library,scopes);
      else {
        const data=store.verify(structuredClone(library));
        data.meta.updatedAt=new Date().toISOString();
        batch=pack(data);
      }
      return enqueue(async()=>{
        const identity=fileBinding?.next?await fileIdentity(fileBinding.kind ?? 'worldBooks',fileBinding.next):null;
        if(replacement || transfer?.mode==='replace')await root.TARestorePoints?.beforeChange();
        await persist(batch,{guard,undo:trash?.add || replacement || transfer?.mode==='replace'?'current':'keep',
          snapshots,draft,restore,transfer,importSnapshots,fileBinding,fileIdentity:identity,syncHints,trash,session,forbidBoundDeletion,
          chatPresetSnapshots:presetSnapshots,
          identity:replacement || transfer?.mode==='replace' ? store.uid('library') : undefined});
        if(transfer)clearEpoch=transfer.epoch;
      });
    };
    store.erase=(library,guard)=>{
      if (locked) throw new Error('请先恢复资料库。');
      const batch=pack(store.verify(structuredClone(library)));
      return enqueue(async()=>{
        const epoch=store.uid('clear');
        await root.TARestorePoints?.beforeChange();
        await persist(batch,{guard,undo:'discard',clear:true,epoch,identity:store.uid('library')}); clearEpoch=epoch;
        store.hasMigrationBackup=false;
        try {localStorage.removeItem(store.KEY);localStorage.removeItem(store.KEY+'.previous');}
        catch (_) {return '旧迁移副本未能清除';}
      });
    };
    store.recover=async(raw,library,transfer,syncHints)=>{
      if (!locked || raw!==damaged.raw) throw conflict();
      const batch=pack(store.verify(structuredClone(library)));
      const guard=legacyDamage ? ()=>localStorage.getItem(store.KEY)===legacyDamage.raw : undefined;
      const archive=legacyDamage ? {raw:store.withoutTrash(legacyDamage.raw),previous:store.withoutTrash(legacyDamage.previous)} : undefined;
      const write=()=>enqueue(()=>persist(batch,{undo:damaged.previous?'preserve':'discard',fallback:damaged.previous,archive,guard,
        transfer,fileBinding:{reset:true},syncHints,identity:store.uid('library')}));
      if(legacyDamage){
        await store.withLegacyLock(async()=>{
          await write();
          store.hasMigrationBackup=true;
          try{
            if(guard()){
              localStorage.setItem(store.KEY,store.databaseRedirect);store.migratedLegacyTrash();
              if(localStorage.getItem(store.KEY+'.previous')===legacyDamage.previous)localStorage.removeItem(store.KEY+'.previous');
              localStorage.setItem(marker,'1');
            }
          }catch{/* The recovered IndexedDB transaction already committed. */}
        });
      }else await write();
      if(transfer)clearEpoch=transfer.epoch;
      locked=false;
    };
    store.hasMigrationBackup=!!(await readControl(db,archiveKey,true));
    store.migrationBackup=async()=>(await readControl(db,archiveKey))?.raw;
    if (!migrated && store.hasMigrationBackup) {
      archive ||= await readControl(db,archiveKey);
      try {
        const stillLegacy=localStorage.getItem(store.KEY);
        if ((migrationSource!==undefined ? stillLegacy===migrationSource : store.withoutTrash(stillLegacy)===archive.raw)) {
          localStorage.setItem(store.KEY,store.databaseRedirect);
          store.migratedLegacyTrash();
        }
        if (archive.previous && archive.previous===store.withoutTrash(localStorage.getItem(store.KEY+'.previous'))) localStorage.removeItem(store.KEY+'.previous');
      } catch (_) {}
    }
    if(!legacyDamage){
      try{
        if(migrated && localStorage.getItem(store.KEY)===store.databaseRedirect)store.migratedLegacyTrash();
        localStorage.setItem(marker,'1');
      }catch{}
    }
    return initial;
  }
  async function start(views) {
    let loaded;
    try {
      connectReaders();
      // Reclaim storage left by a crash, including when normal startup needs recovery.
      void root.TABackupRehearsal?.cleanupAbandoned();
      loaded=await root.TAStore.withLegacyLock(adapt);
      if (loaded.library) {
        await root.TAStudioDrafts?.load(activeDatabase).catch(()=>{loaded.draftWarning=true;});
        await root.TACreationRecords?.load(activeDatabase).catch(()=>{loaded.archiveWarning=true;});
        if(activeDatabase && !loaded.draftWarning)await root.NIJANStudio?.migrateSessionDrafts(loaded.library);
      }
    } catch(error) {loaded={unavailable:true,message:error.message};}
    root.TAUI.mount(views,loaded);
  }
  root.TALibraryDB={start,workingState,readCommittedLibrary,previewBaseline,rehearse,rehearsalName,syncInventory,fileOwners,assertFileOwner,syncHints:async()=>(await syncInventory()).hints,
    listCreationSessions,getCreationSession,saveCreationSession,deleteCreationSession,clearArchivedCreationSessions,
    readChatPresetHistory,updateChatPresetHistory,readChatPresetSync,saveChatPresetSync,clearChatPresetSync:id=>saveChatPresetSync(id,null),
    readChatPresetPage,readChatPresetSnapshot,latestChatPresetSnapshot,checkChatPresetRevision,
    reviewEdits,replacementGuard,assertCurrent,touchWork,enqueueDraftWrite,workBinding,worldBinding:id=>workBinding('worldBooks',id),database:()=>activeDatabase,revision:()=>currentRevision,clearEpoch:()=>clearEpoch,
    identity:()=>activeDatabase?libraryIdentity:root.TAStore.legacyIdentity()};
})(globalThis);
