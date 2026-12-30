/* Prepare comparisons in a disposable worker. The active library is read-only here. */
'use strict';
importScripts('resource-source.js','png.js','prompt-presets.js','formats.js','writing-references.js','chat-presets.js','store.js','entry-impact.js','work-outcomes.js',
  'ai-tasks.js','creation.js','creation-records.js','record-edits.js','work-backup.js','library-db.js','backup-review.js','restore-verification.js');
let session;
self.onmessage=async({data:{id,method,args}})=>{
  try{
    let value;
    if(method==='prepare'){session=await TABackupPreview.prepare(...args);value=session.summary;}
    else if(method!=='ready'){
      if(!session || !['work','page','values','resolve'].includes(method))throw Error('无法读取原始存档');
      value=await session[method](...args);
    }
    self.postMessage({id,value});
  }catch(error){self.postMessage({id,error:error.message || '无法读取原始存档',code:error.code});}
};
