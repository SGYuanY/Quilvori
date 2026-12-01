/* Disposable backup rehearsal. Only static, bundled modules execute here. */
'use strict';
importScripts('resource-source.js','prompt-presets.js','formats.js','store.js','entry-impact.js',
  'ai-tasks.js','creation.js','creation-records.js','work-backup.js','history.js','library-db.js',
  'context-tools.js','dialogue-tests.js','restore-verification.js');

self.onmessage=async({data:{name,file}})=>{
  let phase='read';
  const progress=event=>{phase=event.phase;self.postMessage({progress:event});};
  try{
    // Preserve format and validation behavior of the ordinary restore path, including BOM-prefixed JSON.
    const packet=await TAFormats.readBackupFile(file);
    const omitted=TAStore.collections.filter(kind=>!Object.hasOwn(packet.library,kind));
    if(!packet.workState)omitted.push('drafts','versions','limits','records');
    const library=TAStore.verify(packet.library);
    const syncHints=TAFileHints.forRestore(packet.syncHints,library),expected={library,workState:packet.workState,syncHints};
    progress({phase:'restore'});
    const disk=await TALibraryDB.rehearse(name,library,packet.workState,syncHints,()=>progress({phase:'readback'}));
    self.postMessage({report:TARehearsalReport.report(expected,disk,omitted,progress)});
  }catch(error){
    const quota=error?.code==='quota' || error?.name==='QuotaExceededError';
    const code=quota?'quota':phase==='read'?'invalid':phase==='restore'?'unavailable':'readback';
    self.postMessage({error:code});
  }
};
