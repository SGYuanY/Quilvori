// The window owns the scratch name and its cleanup. Terminating the worker
// also interrupts synchronous parsing, normalization and dialogue simulation.
(function(root){
  'use strict';
  const active=new Set();
  const failure=code=>Object.assign(new Error(code),{code});
  const cancelled=()=>new DOMException('Backup rehearsal cancelled','AbortError');
  const safeName=name=>root.TALibraryDB.rehearsalName(name);
  const workerErrors=new Set(['invalid','quota','unavailable','readback']);

  function remove(name,skipActive=false){
    if(!safeName(name))throw failure('cleanup');
    return new Promise((resolve,reject)=>{
      const req=root.indexedDB.deleteDatabase(name);
      let blockedTimer;
      req.onsuccess=()=>{clearTimeout(blockedTimer);resolve();};
      req.onerror=()=>{clearTimeout(blockedTimer);reject(failure('cleanup'));};
      // On browsers without Web Locks an active worker keeps its connection
      // open through readback. This deletion can only finish after that closes.
      req.onblocked=()=>{
        if(skipActive){resolve();return;}
        // Keep the deletion queued if another client is holding this temporary
        // database, but let the author retry instead of leaving the page busy forever.
        blockedTimer=setTimeout(()=>reject(failure('cleanup')),3000);
      };
    });
  }
  async function cleanupAbandoned(){
    try{
      if(typeof root.indexedDB?.databases!=='function')return;
      for(const {name} of await root.indexedDB.databases()){
        if(!safeName(name) || active.has(name))continue;
        if(root.navigator.locks){
          await root.navigator.locks.request(name,{ifAvailable:true},lock=>lock?remove(name,true):undefined);
        }else await remove(name,true);
      }
    }catch{/* A restricted origin may forbid enumeration. Every run also removes its own database. */}
  }
  function execute(name,file,signal,progress){
    return new Promise((resolve,reject)=>{
      let worker,finished=false;
      const launchFailure=()=>failure(root.location?.protocol==='file:' && !root.nijanDesktop?'filePage':'unavailable');
      const finish=(error,value)=>{
        if(finished)return;
        finished=true;
        signal?.removeEventListener('abort',abort);
        if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();}
        if(error)reject(error);else resolve(value);
      };
      const abort=()=>finish(cancelled());
      if(signal?.aborted){abort();return;}
      try{
        worker=new Worker(new URL('js/rehearsal-worker.js',document.baseURI));
        signal?.addEventListener('abort',abort,{once:true});
        worker.onerror=event=>{event.preventDefault();finish(launchFailure());};
        worker.onmessageerror=()=>finish(failure('unavailable'));
        worker.onmessage=async({data})=>{
          if(data.imageCheck instanceof Blob){
            let readable=false;
            try{readable=await root.TAPortraitImage.readableBlob(data.imageCheck,signal);}catch{/* The report identifies this asset's owners. */}
            if(!finished)worker.postMessage({imageReadable:readable});
          }else if(data.progress){
            try{progress(data.progress);}catch(error){finish(error);}
          }else if(data.report)finish(null,data.report);
          else finish(failure(workerErrors.has(data.error)?data.error:'unavailable'));
        };
        worker.postMessage({name,file});
      }catch{finish(launchFailure());}
    });
  }
  async function run(file,{signal,onProgress:progress=()=>{}}={}){
    if(signal?.aborted)throw cancelled();
    if(!file || typeof file.text!=='function')throw failure('invalid');
    let storage;
    try{storage=root.indexedDB;}catch{throw failure('unavailable');}
    if(!storage || !root.crypto?.getRandomValues)throw failure('unavailable');
    const bytes=root.crypto.getRandomValues(new Uint8Array(16));
    const name='quilvori-rehearsal-v1-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    async function use(){
      active.add(name);
      try{
        progress({phase:'read'});
        return await execute(name,file,signal,progress);
      }finally{
        try{progress({phase:'cleanup'});}
        finally{
          try{await remove(name);}catch{throw failure('cleanup');}
          finally{active.delete(name);}
        }
      }
    }
    let report;
    try{report=root.navigator.locks?await root.navigator.locks.request(name,{signal},use):await use();}
    catch(error){if(error?.name==='SecurityError')throw failure('unavailable');throw error;}
    if(signal?.aborted)throw cancelled();
    return report;
  }
  root.TABackupRehearsal={run,cleanupAbandoned};
})(globalThis);
