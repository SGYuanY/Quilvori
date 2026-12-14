/* Device-only source text for the most recent card and world-book requests. */
(function(root){
  'use strict';
  const limit=24, saved=new Map(), hashes=new WeakMap();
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
      row.errorCode=['empty-output','first-byte-timeout','idle-timeout','cancelled'].includes(record.errorCode) ? record.errorCode : 'request-failed';
    }
    for(const key of fields){
      if(record[key]!==undefined)row[key]=record[key];
    }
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
  function replace(rows,epoch){
    saved.clear();generation=epoch??0;
    for(const row of rows)if(isWork(row) || row.recovery)saved.set(row.id,{...row,epoch:generation});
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
  async function save(record){
    if((!isWork(record) && !record.recovery) || record.epoch!==generation ||
      (!record.output?.trim() && !['error','cancelled'].includes(record.status)))return;
    const db=root.TALibraryDB?.database();
    try{
      if(record.output?.trim()){
        if(!hashes.has(record))hashes.set(record,sourceKey(record.output));
        record.sourceKey=await hashes.get(record);
      } else {
        record.emptyReason=record.reasoning?.trim() ? 'reasoning' : 'empty';
      }
      if(record.epoch!==generation)return;
      if(!db)throw new Error('存储不可用');
      // Only recoverable responses carry the same excerpts that were sent with the request.
      const row=portable(record);
      // Full request data stays local. portable() intentionally excludes it from backups.
      if(record.recovery){
        row.recovery=record.recovery;
        if(!isWork(record))row.localRecovery=true;
      }
      let current=false;
      let kept=[];
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['library','creationRecords'],'readwrite'),table=tx.objectStore('creationRecords');
        const epoch=tx.objectStore('library').get('creationEpoch');
        epoch.onsuccess=()=>{
          current=(epoch.result ?? 0)===record.epoch;
          if(!current)return;
          root.TALibraryDB.touchWork(tx);
          // A merge can combine two full archives. Keep that larger window on subsequent saves.
          const count=table.count();
          count.onsuccess=()=>{
            const capacity=Math.max(limit,count.result);
            table.put(row);
            const keys=table.index('startedAt').getAllKeys();
            keys.onsuccess=()=>{
              kept=keys.result.slice(-capacity);
              for(const id of keys.result.slice(0,Math.max(0,keys.result.length-capacity)))table.delete(id);
            };
          };
        };
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      });
      if(current && record.epoch===generation){
        saved.set(row.id,{...row,epoch:generation});
        const currentIds=new Set(kept);
        for(const id of saved.keys())if(!currentIds.has(id))saved.delete(id);
        delete record.archiveWarning;
      }
    }catch(_){record.archiveWarning=record.output?.trim()?'原始正文只保留在当前窗口，请复制后再关闭。':'任务状态只保留在当前窗口。';}
  }
  function reset(epoch){generation=epoch ?? generation+1;saved.clear();}
  root.TACreationRecords={load,save,history,reset,replace,portable,writingSnapshot,sourceKey,isWork,epoch:()=>generation};
})(globalThis);
