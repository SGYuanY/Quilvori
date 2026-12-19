/* Device-only source text for the most recent card and world-book requests. */
(function(root){
  'use strict';
  const limit=24, saved=new Map(), hashes=new WeakMap(), persisted=new WeakSet();
  let generation=0;
  const works=['character','world'];
  const isWork=record=>works.some(kind=>record?.task==='create:'+kind);
  const time=row=>typeof row.startedAt==='string' ? row.startedAt : '';
  function writingSnapshot(record){
    if(!isWork(record) || !record.output?.trim() || record.emptyReason || record.errorCode ||
      !['validated','partial'].includes(record.status) || record.writingSelections===undefined)return;
    const sources=root.TAWritingSourceSession;
    const selected=sources.snapshot(record.writingSelections);
    if(!selected.length)return;
    // Imported records must fit the same input limit as the request they describe.
    const limit=record.writingLimit ?? 350000;
    if(!Number.isSafeInteger(limit) || limit<350000 || limit>1200000 ||
       JSON.stringify(sources.request(selected)).length>limit)throw Error('writing.tooMuch');
    return selected;
  }
  function portable(record){
    const row={};
    const fields=['id','task','label','model','startedAt','finishedAt','status','output','workOrigin','workBatch','workRun','workKinds','workSelection'];
    if(record.output?.trim())fields.push('error','errorCode','sourceKey','workBrief','reasoningEffort','bytesReceived','failedDraftKinds');
    else {
      row.emptyReason=record.emptyReason || (record.reasoning?.trim() ? 'reasoning' : 'empty');
      row.errorCode=['empty-output','first-byte-timeout','idle-timeout','cancelled','header-echo'].includes(record.errorCode) ? record.errorCode : 'request-failed';
      if(row.errorCode==='header-echo')row.error=record.error;
    }
    for(const key of fields){
      if(record[key]!==undefined)row[key]=record[key];
    }
    for(const key of ['profileName','provider'])if(typeof record[key]==='string')row[key]=record[key];
    // Keep measured numeric usage only, never the upstream's raw metadata.
    const usage={};
    for(const key of ['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens']){
      const count=record.usageStats?.[key];
      if(Number.isSafeInteger(count) && count>=0)usage[key]=count;
    }
    if(Object.keys(usage).length)row.usageStats=usage;
    const selected=writingSnapshot(record);
    if(selected){
      row.writingSelections=selected;
      if(record.writingLimit>350000)row.writingLimit=record.writingLimit;
    }
    if(row.emptyReason){
      row.output='';
      if(!['error','cancelled'].includes(row.status))row.status='error';
    }
    if(row.status==='received')row.status='received_raw';
    return row;
  }
  function remember(row){
    const record={...row,epoch:generation};
    delete record.continuationClaim;
    saved.set(row.id,record);
    persisted.add(record);
  }
  function replace(rows,epoch){
    saved.clear();generation=epoch??0;
    for(const row of rows)if(isWork(row) || row.recovery)remember(row);
  }
  function history(live){
    const rows=new Map(saved);
    for(const row of live)rows.set(row.id,row);
    return [...rows.values()].sort((a,b)=>time(a).localeCompare(time(b)));
  }
  async function load(db){
    if(!db)return;
    const tx=db.transaction(['creationRecords','library']);
    const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    const [rows,epoch]=await Promise.all([read(tx.objectStore('creationRecords').getAll()),read(tx.objectStore('library').get('creationEpoch'))]);
    replace(rows,epoch);
  }
  function sourceKey(text){
    return crypto.subtle.digest('SHA-256',new TextEncoder().encode(text.trim()))
      .then(buffer=>Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join(''));
  }
  const revision=()=>root.crypto.randomUUID();
  function conflict(){
    const message='续写记录已变化或正由其他窗口使用。请刷新后重试。';
    return Object.assign(Error(root.TAI18n?.t(message) || message),{code:'continuation-conflict'});
  }
  async function archive(record){
    if(record.output?.trim()){
      if(!hashes.has(record))hashes.set(record,sourceKey(record.output));
      record.sourceKey=await hashes.get(record);
    } else record.emptyReason=record.reasoning?.trim() ? 'reasoning' : 'empty';
    const row=portable(record);
    row.archiveRevision=revision();
    // The revision, prompt and continuation ownership are device-only.
    if(record.recovery){
      row.recovery=record.recovery;
      if(!isWork(record))row.localRecovery=true;
    }
    return row;
  }
  function commit(record,row,removed=[]){
    if(record.epoch!==generation)return;
    record.archiveRevision=row.archiveRevision;
    persisted.add(record);
    // A restored task log and its recovery controls hold the saved object by
    // identity. Keep that reference alive when this same window updates it.
    if(saved.get(row.id)!==record)remember(row);
    for(const id of removed)saved.delete(id);
    if(record.snapshotOmitted)record.archiveWarning=record.snapshotOmitted;
    else delete record.archiveWarning;
  }
  // Read and compare in the same short write transaction. Nothing in the
  // callback may await hashing, network I/O or workbench delivery.
  function change(db,record,write){
    return new Promise((resolve,reject)=>{
      if(!db || record.epoch!==generation)throw conflict();
      const tx=db.transaction(['library','creationRecords'],'readwrite'),table=tx.objectStore('creationRecords');
      const epoch=tx.objectStore('library').get('creationEpoch'),read=table.get(record.id);
      let failure;
      read.onsuccess=()=>{
        try{
          if((epoch.result ?? 0)!==record.epoch || record.epoch!==generation)throw conflict();
          write(read.result,table,tx);
        }catch(error){failure=error;tx.abort();}
      };
      tx.oncomplete=resolve;tx.onabort=()=>reject(failure || tx.error);
    });
  }
  // Retain the larger window from merged backups. A new reply must never
  // evict its own anchor or an in-flight continuation in another window.
  function insert(table,tx,row,removed,anchor){
    root.TALibraryDB.touchWork(tx);
    const count=table.count();
    table.put(row);
    count.onsuccess=()=>{
      if(count.result<limit)return;
      const keys=table.index('startedAt').getAllKeys();
      keys.onsuccess=()=>{
        if(keys.result.length<=count.result)return;
        const cursor=table.index('startedAt').openCursor();
        cursor.onsuccess=()=>{
          const entry=cursor.result;
          if(!entry)return;
          if(entry.primaryKey===row.id || entry.primaryKey===anchor || entry.value.continuationClaim?.until>Date.now())
            return entry.continue();
          removed.push(entry.primaryKey);entry.delete();
        };
      };
    };
  }
  async function save(record){
    if((!isWork(record) && !record.recovery) || record.epoch!==generation ||
      (!record.output?.trim() && !['error','cancelled'].includes(record.status)))return;
    const db=root.TALibraryDB?.database();
    try{
      const row=await archive(record),removed=[];
      await change(db,record,(prior,table,tx)=>{
        // A late salvage or draft update cannot overwrite a claimed or consumed source.
        if(prior?.archiveRevision!==record.archiveRevision || prior?.continuationClaim?.until>Date.now() ||
            (!prior && persisted.has(record)))throw conflict();
        insert(table,tx,row,removed);
      });
      commit(record,row,removed);
    }catch(_){record.archiveWarning=record.output?.trim()?'原始正文只保留在当前窗口，请复制后再关闭。':'任务状态只保留在当前窗口。';}
  }
  async function reserve(record){
    const db=root.TALibraryDB?.database(),request=record.recovery;
    if(record.epoch!==generation)throw conflict();
    // A request that was never archived can only be continued in this window.
    if(!persisted.has(record) && !record.archiveRevision && !saved.has(record.id) && (!db || record.archiveWarning)){
      return async next=>{
        if(!next || record.epoch!==generation)return;
        await save(next);
        if(record.epoch!==generation)return;
        if(persisted.has(next))request.nextId=next.id;
        else if(next.recovery){
          // Follow the live child once. A later save of the parent must
          // not serialize a link to a child missing from IndexedDB.
          Object.defineProperty(request,'nextId',{value:next.id,configurable:true});
        }else request.delivered=true;
      };
    }
    const owner=revision(),lifetime=120000;
    const claim=()=>({owner,until:Date.now()+lifetime});
    const owned=row=>row?.continuationClaim?.owner===owner && row.archiveRevision===record.archiveRevision;
    await change(db,record,(row,table)=>{
      if(!row || row.id!==record.id || row.task!==record.task || row.status!=='error' ||
         row.sourceKey!==record.sourceKey || row.output!==record.output || row.archiveRevision!==record.archiveRevision ||
         row.continuationClaim?.until>Date.now() || row.recovery?.origin!==request.origin ||
         row.recovery?.round!==request.round || row.recovery?.nextId || row.recovery?.delivered ||
         JSON.stringify(row.recovery)!==JSON.stringify(request))throw conflict();
      table.put({...row,continuationClaim:claim()});
    });
    // Renew while this renderer is alive. Closing a window cannot strand a
    // permanent claim. A later owner still wins the final compare-and-swap.
    const heartbeat=setInterval(()=>change(db,record,(row,table)=>{
      if(!owned(row))throw conflict();
      table.put({...row,continuationClaim:claim()});
    }).catch(()=>clearInterval(heartbeat)),lifetime/4);
    const release=()=>change(db,record,(row,table)=>{
      if(!owned(row))return;
      delete row.continuationClaim;table.put(row);
    });
    return async next=>{
      try{
        if(!next)return await release();
        const child=isWork(next) || next.recovery ? await archive(next) : null,removed=[];
        let updated;
        await change(db,record,(row,table,tx)=>{
          if(!owned(row) || next.epoch!==record.epoch || row.recovery.nextId || row.recovery.delivered)throw conflict();
          // A completed session-only module has no archive row to link to.
          Object.assign(row.recovery,child ? {nextId:child.id} : {delivered:true});
          delete row.continuationClaim;
          row.archiveRevision=revision();
          table.put(row);updated=row;
          if(child)insert(table,tx,child,removed,row.id);
          else root.TALibraryDB.touchWork(tx);
        });
        Object.assign(request,updated.recovery);
        commit(record,updated);
        if(child)commit(next,child,removed);
      }catch(error){
        // A failed atomic handoff leaves exactly one recoverable prefix.
        if(next?.recovery)delete next.recovery;
        await release().catch(()=>{});
        throw error;
      }finally{clearInterval(heartbeat);}
    };
  }
  function reset(epoch){generation=epoch ?? generation+1;saved.clear();}
  root.TACreationRecords={load,save,reserve,history,reset,replace,portable,writingSnapshot,sourceKey,isWork,epoch:()=>generation};
})(globalThis);
