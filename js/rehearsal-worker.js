/* Disposable backup rehearsal. Only static, bundled modules execute here. */
'use strict';
importScripts('resource-source.js','png.js','prompt-presets.js','formats.js','writing-references.js','chat-presets.js','store.js','entry-impact.js','journal.js',
  'ai-tasks.js','creation.js','creation-records.js','record-edits.js','work-backup.js','history.js','library-db.js',
  'story-rules.js','story-turn.js','context-tools.js','dialogue-tests.js','restore-verification.js');

let waitingForImage,started=false;
function checkInWindow(blob){
  return new Promise(resolve=>{waitingForImage=resolve;self.postMessage({imageCheck:blob});});
}
self.onmessage=async({data})=>{
  if(typeof data.imageReadable==='boolean'){waitingForImage?.(data.imageReadable);waitingForImage=null;return;}
  if(started)return;
  started=true;
  const {name,file}=data;
  let phase='read';
  const progress=event=>{phase=event.phase;self.postMessage({progress:event});};
  try{
    // Preserve format and validation behavior of the ordinary restore path, including BOM-prefixed JSON.
    const packet=await TAFormats.readBackupFile(file);
    const omitted=TABackupCoverage.omitted(packet.library,!!packet.workState);
    const library=TAStore.verify(packet.library);
    const syncHints=TAFileHints.forRestore(packet.syncHints,library),expected={library,workState:packet.workState,syncHints};
    progress({phase:'restore'});
    const disk=await TALibraryDB.rehearse(name,library,packet.workState,syncHints,()=>progress({phase:'readback'}));
    const report=await TARehearsalReport.report(expected,disk,omitted,progress,checkInWindow);
    self.postMessage({report});
  }catch(error){
    const quota=error?.code==='quota' || error?.name==='QuotaExceededError';
    const code=quota?'quota':phase==='read'?'invalid':phase==='restore'?'unavailable':'readback';
    self.postMessage({error:code});
  }
};
