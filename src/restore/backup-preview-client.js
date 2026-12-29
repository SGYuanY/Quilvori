(function(root){
  'use strict';
  const aborted=()=>new DOMException('Restore preview cancelled','AbortError');
  const changed=()=>new Error('资料库已变化，请重新打开。');
  function stamp(){
    const ui=root.TAUI,db=root.TALibraryDB;
    return {library:ui.state.lib,edit:ui.editingRevision(),identity:db.identity(),revision:db.revision(),
      indexed:!!db.database(),saved:ui.state.save==='saved'};
  }
  const same=(a,b)=>a.library===b.library && a.edit===b.edit && a.revision===b.revision && a.identity===b.identity;
  function source(s,local){
    const data={indexed:s.indexed,revision:s.revision};
    // Saved daily data can be read in the worker without copying pictures through
    // postMessage. A dirty or localStorage window owns its actual editable manuscript.
    if(!s.indexed || !s.saved)data.local=local?structuredClone(s.library):s.library;
    return data;
  }
  function workerSession(signal){
    const worker=new Worker(new URL('js/backup-preview-worker.js',document.baseURI));
    const pending=new Map();let seq=0,closed=false;
    function stop(error=aborted()){
      if(closed)return;closed=true;
      signal.removeEventListener('abort',cancel);worker.terminate();
      for(const task of pending.values())task.reject(error);
      pending.clear();
    }
    const cancel=()=>stop();
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=event=>{event.preventDefault();stop(new Error('无法读取原始存档'));};
    worker.onmessageerror=()=>stop(new Error('无法读取原始存档'));
    worker.onmessage=({data})=>{
      const task=pending.get(data.id);if(!task)return;
      pending.delete(data.id);
      if(data.error)task.reject(Object.assign(new Error(data.error),{code:data.code}));else task.resolve(data.value);
    };
    function call(method,args=[]){
      if(closed || signal.aborted)return Promise.reject(aborted());
      const id=++seq;
      return new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject});
        try{worker.postMessage({id,method,args});}catch(error){pending.delete(id);reject(error);}
      });
    }
    return {call,stop};
  }
  async function open(file,single,signal){
    if(signal.aborted)throw aborted();
    let rpc;
    try{
      rpc=workerSession(signal);await rpc.call('ready');
    }catch(error){rpc?.stop();rpc=null;if(signal.aborted)throw aborted();}
    const initial=stamp();let local,summary;
    try{
      if(rpc){
        try{summary=await rpc.call('prepare',[file,single?null:source(initial,false),single]);}
        catch(error){
          // Some file: browsers grant the page storage while isolating its worker.
          if(error.code!=='preview-storage-unavailable')throw error;
          rpc.stop();rpc=null;
        }
      }
      if(!rpc){
        if(signal.aborted)throw aborted();
        local=await root.TABackupPreview.prepare(file,single?null:source(initial,true),single);
        summary=local.summary;
      }
      const call=(method,...args)=>{
        if(signal.aborted)throw aborted();
        return rpc?rpc.call(method,args):local[method](...args);
      };
      return {summary,page:number=>call('page',number),values:index=>call('values',index),
        async work(){
          const item=await call('work');
          if(signal.aborted)throw aborted();
          if(initial.identity!==stamp().identity)throw changed();
          return item;
        },close:()=>rpc?.stop(),
        async resolve(answer,choices,includeSessions=true){
          const now=stamp();
          if(initial.identity!==now.identity)throw changed();
          // A reload here would discard the confirmed restore before commitLibrary
          // can take over with its normal pending-write protection.
          const keepOpen=event=>{event.preventDefault();event.returnValue='';};
          root.addEventListener('beforeunload',keepOpen,true);
          try{
            const result=await call('resolve',answer,choices,same(initial,now)?null:source(now,!rpc),includeSessions);
            if(signal.aborted)throw aborted();
            if(!same(now,stamp()))throw changed();
            return result;
          }finally{root.removeEventListener('beforeunload',keepOpen,true);}
        }};
    }catch(error){rpc?.stop();throw error;}
  }
  root.TABackupPreviewClient={open};
})(globalThis);
