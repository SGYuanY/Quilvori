/* Portable working state. Database revision numbers, local credentials and file selections belong to the device. */
(function(root){
  'use strict';
  const collections={'create:character':'characters','create:world':'worldBooks'};
  const kinds=new Set([...Object.values(collections),'personas','regexScripts']);
  const own=(x,k)=>Object.hasOwn(x,k);
  const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
  const text=x=>typeof x==='string';
  const id=x=>(text(x)&&x.trim()!=='')||Number.isSafeInteger(x);
  const fail=path=>{throw new Error((root.TAI18n?.t('工作状态备份内容无效') || '工作状态备份内容无效')+' ('+path+')');};
  const only=(value,keys)=>Object.fromEntries(keys.filter(key=>own(value,key)).map(key=>[key,structuredClone(value[key])]));
  const entity=(kind,id)=>JSON.stringify([kind,id]);
  const batchKey=p=>root.TAStore.idKey(p?.batchId);
  const groupKey=p=>batchKey(p)+'|'+p.task;
  const stable=x=>Array.isArray(x)?x.map(stable):object(x)?Object.fromEntries(Object.keys(x).sort().map(key=>[key,stable(x[key])])):x;
  const signature=x=>JSON.stringify(stable(x));
  const equal=(a,b)=>signature(a)===signature(b);
  // A backup may contain two deliberately identical snapshots. Match their counts,
  // ignoring the database sequence and entity index that belong to this device.
  function missingVersions(existing,incoming) {
    const key=row=>signature([row.kind,row.id,row.time,row.reason,row.label??'',row.value,row.operationChanges??null]);
    const counts=new Map();
    for(const row of existing){
      const id=key(row);counts.set(id,(counts.get(id)||0)+1);
    }
    return incoming.filter(row=>{
      const id=key(row),left=counts.get(id)||0;
      if(!left)return true;
      counts.set(id,left-1);return false;
    });
  }
  const all=['drafts','versions','limits','records'];
  function unique(list,key,path) {
    const keys=new Set();
    for (const row of list) {const value=key(row);if(keys.has(value))fail(path);keys.add(value);}
  }
  function item(kind,value,path) {
    if (!kinds.has(kind)||!object(value)||!id(value.id))fail(path);
    root.TAStore.verify({[kind]:[value]});
    return structuredClone(value);
  }
  // The draft owns the durable cursor. The session can also carry uncommitted
  // outline pages or a failure that occurred after the last successful write.
  function adaptiveCheckpoint(raw,kind,batch,planId){
    const invalid=()=>fail('draft.adaptive');
    const bounded=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
    const world=kind==='world';
    if(!object(raw) || !object(raw.settings) || !root.TAStore.sameId(raw.batchId,batch) ||
        (raw.planId!=null && (!id(raw.planId) || planId!=null && !root.TAStore.sameId(raw.planId,planId))) ||
        !bounded(raw.step,61) || !bounded(raw.cursor,60) ||
        (raw.target!==undefined && (!bounded(raw.target,60) || raw.cursor>raw.target)) ||
        (own(raw,'stopAt') && (!world || raw.done || !bounded(raw.stopAt,raw.target) || raw.stopAt<raw.cursor)) ||
        !Array.isArray(raw.rows) || raw.rows.length>(raw.target ?? 60) ||
        !raw.rows.every(v=>text(v) && v.trim() && Array.from(v).length<=120) ||
        !['running','paused','stopped','failed','completed'].includes(raw.status))invalid();
    const saved=only(raw,['batchId','planId','step','cursor','target','stopAt','rows','name','size','cut','done','status','error','salvaged','passBudget']);
    saved.settings=only(raw.settings,world?['count','length']:['alternateCount','includeInstructions']);
    const cfg=saved.settings;
    if(world){
      if(!bounded(cfg.count,60) || cfg.count<6 || !['short','standard','deep'].includes(cfg.length) ||
          raw.cursor>raw.rows.length || raw.target>cfg.count ||
          new Set(raw.rows.map(v=>v.trim().toLowerCase())).size!==raw.rows.length)invalid();
    }else if(!bounded(cfg.alternateCount,12) || typeof cfg.includeInstructions!=='boolean' || raw.rows.length)invalid();
    for(const key of ['cut','done','salvaged'])if(own(saved,key) && typeof saved[key]!=='boolean')invalid();
    for(const key of ['name','error'])if(own(saved,key) && !text(saved[key]))invalid();
    if((raw.size!==undefined && (!bounded(raw.size,4) || !raw.size)) ||
        (raw.passBudget!==undefined && (!Number.isSafeInteger(raw.passBudget) || raw.passBudget<1)) ||
        !!raw.done!==(raw.status==='completed') || raw.done && raw.cursor!==raw.target ||
        /data\s*:\s*image\s*\/[^,]*;\s*base64\s*,/i.test(JSON.stringify(saved)))invalid();
    return saved;
  }
  function alignCheckpoint(saved,batchId,planId){
    if(!saved)return;
    saved.batchId=batchId;
    if(saved.planId!=null && planId!=null)saved.planId=planId;
  }
  function draft(raw,plans) {
    if(!object(raw)||!object(raw.plan)||!Number.isFinite(raw.time))fail('drafts');
    const p=raw.plan,kind=collections[p.task],op=p.operations?.[0];
    if(!own(collections,p.task)||!text(p.id)||!p.id||batchKey(p)===undefined||
      !Array.isArray(p.operations)||p.operations.length!==1||op?.kind!=='add'||op.applied||
      !Array.isArray(op.path)||op.path.length!==1||op.path[0]!==kind||!text(op.key)||!op.key)fail('draft.plan');
    const work=item(kind,op.value,'draft.work'),module=p.task.slice(7);
    const plan=only(p,['id','batchId','task','request','createdAt','scope','sourceKey']);
    if(p.adaptive!=null)plan.adaptive=adaptiveCheckpoint(p.adaptive,module,p.batchId,p.id);
    for(const field of ['request','scope','sourceKey'])if(own(plan,field)&&!text(plan[field]))fail('draft.'+field);
    plan.operations=[{key:op.key,kind:'add',path:[kind],value:work,label:text(op.label)?op.label:String(work.name||'')}];
    if(op.rejected===true)plan.operations[0].rejected=true;
    if(p.locked===true)plan.locked=true;
    if(own(p,'lockedFields')){
      if(kind!=='characters' || !Array.isArray(p.lockedFields) ||
        !p.lockedFields.every(key=>text(key) && own(root.NIJANAI.CARD_FIELDS,key)))fail('draft.lockedFields');
      unique(p.lockedFields,key=>key,'draft.lockedFields');
      plan.lockedFields=p.lockedFields.slice();
    }
    if(own(p,'lockedEntryIds')){
      if(kind!=='worldBooks' || !Array.isArray(p.lockedEntryIds))fail('draft.lockedEntryIds');
      const ids=new Set(work.entries.map(entry=>root.TAStore.idKey(entry.id)));
      if(!p.lockedEntryIds.every(key=>id(key) && ids.has(root.TAStore.idKey(key))))fail('draft.lockedEntryIds');
      unique(p.lockedEntryIds,root.TAStore.idKey,'draft.lockedEntryIds');
      plan.lockedEntryIds=p.lockedEntryIds.slice();
    }
    if(p.result!=null && (!object(p.result)||!object(p.result[module])))fail('draft.result');
    plan.result=p.result ? {[module]:structuredClone(p.result[module])} :
      {[module]:kind==='characters'?only(work,Object.keys(root.NIJANAI.CARD_FIELDS)):{name:work.name,entries:structuredClone(work.entries||[])}};
    if(kind==='worldBooks' && (!Array.isArray(plan.result.world.entries)||!plan.result.world.entries.every(object)))fail('draft.result.entries');
    if(p.relay!=null){
      const {selected,other}=p.relay;
      if(!['draft','polished'].includes(selected) || !object(other) || own(other,'relay'))fail('draft.relay');
      const version=only(other,['request','sourceKey','operations','result','writingReport','draftDiff']);
      const checked=draft({time:raw.time,plan:{...version,task:p.task,id:p.id,batchId:p.batchId}},plans).plan;
      if(!root.TAStore.sameId(checked.operations[0].value.id,work.id))fail('draft.relay.id');
      plan.relay={selected,other:only(checked,Object.keys(version))};
    }
    if(p.creationInput!=null){
      if(!object(p.creationInput))fail('draft.creationInput');
      const input=only(p.creationInput,['brief','modules','questions','answers','ideas','cardId','bookId','castIds']);
      if(Array.isArray(p.creationInput.detachedReferences))
        input.detachedReferences=p.creationInput.detachedReferences.filter(key=>['card','book','cast','preset'].includes(key));
      if(!own(input,'modules'))input.modules=root.NIJANCreation.modulesForDraft(p,plans);
      if(own(p.creationInput,'creationRefOptions')){
        const options=p.creationInput.creationRefOptions;
        if(!object(options) || !['auto','selected','full'].includes(options.mode) ||
          !(root.TAStore.sameId(options.bookId,input.bookId) || (options.bookId==='' && !id(input.bookId))) ||
          !Array.isArray(options.selectedIds) || !options.selectedIds.every(id))fail('draft.creationRefOptions');
        unique(options.selectedIds,root.TAStore.idKey,'draft.creationRefOptions');
        input.creationRefOptions=only(options,['bookId','mode','selectedIds']);
      }
      if(own(p.creationInput,'writingSelections')){
        if(!root.TAWritingSourceSession?.valid(p.creationInput.writingSelections))fail('draft.writingSelections');
        input.writingSelections=root.TAWritingSourceSession.snapshot(p.creationInput.writingSelections);
      }
      if(!Array.isArray(input.modules)||!input.modules.every(m=>text(m)&&own(root.NIJANAI.MODULES,m)))fail('draft.creationInput.modules');
      if(own(input,'brief')&&!text(input.brief))fail('draft.brief');
      if(own(input,'castIds')){
        if(!Array.isArray(input.castIds) || !input.castIds.every(id))fail('draft.castIds');
        unique(input.castIds,root.TAStore.idKey,'draft.castIds');
      }
      for(const k of ['cardId','bookId'])if(input[k]!=null && input[k]!=='' && !id(input[k]))fail('draft.'+k);
      if(input.questions!=null && (!Array.isArray(input.questions)||!input.questions.every(text)))fail('draft.questions');
      for(const key of ['answers','ideas'])if(input[key]!=null&&(!Array.isArray(input[key])||
        !input[key].every(v=>object(v) && (key==='answers'?text(v.question)&&text(v.answer):text(v.text)))))fail('draft.'+key);
      plan.creationInput=input;
    }
    if(p.writingReport && kind==='characters'){
      plan.writingReport=root.TAWritingSourceReview.forPlan({...plan,writingReport:p.writingReport});
    }
    if(p.draftDiff!=null){
      if(!Array.isArray(p.draftDiff)||!p.draftDiff.every(object))fail('draft.draftDiff');
      plan.draftDiff=p.draftDiff.map(op=>only(op,['key','kind','path','id','entryId','field','before','after','label','group']));
    }
    return {time:raw.time,plan};
  }
  function snapshot(row) {
    if(!object(row)||!kinds.has(row.kind)||!id(row.id)||row.value?.id!==row.id||!Number.isFinite(row.time)||
      !text(row.reason)||!text(row.label??''))fail('versions');
    const result={kind:row.kind,id:row.id,time:row.time,reason:row.reason,label:row.label??'',value:item(row.kind,row.value,'snapshot.value')};
    if(own(row,'operationChanges')){
      if(!Array.isArray(row.operationChanges))fail('versions.operationChanges');
      result.operationChanges=row.operationChanges.map(change=>{
        if(!object(change)||!text(change.path)||(own(change,'side')&&change.side!=='file')||
          (!own(change,'before')&&!own(change,'after')))fail('versions.operationChanges');
        return only(change,['path','side','before','after']);
      });
    }
    return result;
  }
  function limit(row) {
    if(!object(row)||!kinds.has(row.kind)||!id(row.id)||!Number.isSafeInteger(row.keep)||row.keep<1)fail('limits');
    return {kind:row.kind,id:row.id,keep:row.keep};
  }
  function record(raw) {
    if(!object(raw)||!own(collections,raw.task)||!text(raw.id)||!raw.id||!text(raw.output)||!text(raw.startedAt))fail('records');
    if(!raw.output && (!['error','cancelled'].includes(raw.status)||!['empty','reasoning'].includes(raw.emptyReason)))fail('record.output');
    const row=root.TACreationRecords.portable(raw);
    if(row.workBatch!=null && !text(row.workBatch) && !Number.isSafeInteger(row.workBatch))fail('record.workBatch');
    for(const k of ['label','model','finishedAt','status','error','errorCode','sourceKey','workOrigin','workRun','workBrief','reasoningEffort']){
      if(row[k]!=null&&!text(row[k]))fail('record.'+k);
    }
    for(const key of ['workKinds','workSelection','failedDraftKinds']){
      if(row[key]!=null&&(!Array.isArray(row[key])||!row[key].every(kind=>kind==='character'||kind==='world')))fail('record.'+key);
    }
    if(row.bytesReceived!=null&&(!Number.isSafeInteger(row.bytesReceived)||row.bytesReceived<0))fail('record.bytesReceived');
    return row;
  }
  function normalize(input,{stored=false}={}) {
    if(!object(input)||!all.every(key=>Array.isArray(input[key])))fail('workState');
    const batches=new Map();
    for(const row of input.drafts){
      const batch=batchKey(row?.plan);
      if(!batches.has(batch))batches.set(batch,[]);
      batches.get(batch).push(row?.plan);
    }
    const state={drafts:input.drafts.map(row=>draft(row,batches.get(batchKey(row?.plan)))),versions:input.versions.map(snapshot),limits:input.limits.map(limit),records:input.records.map(record)};
    if(own(input,'chatPresetHistory')){
      const history=root.TAChatPresetHistory.normalize(input.chatPresetHistory,{stored});
      if(history.snapshots.length || history.limits.length)state.chatPresetHistory=history;
    }
    if(own(input,'creationSessions')){
      if(!Array.isArray(input.creationSessions))fail('creationSessions');
      state.creationSessions=input.creationSessions.map(row=>{
        try{
          const session=root.TACreationSessions.normalize(row),form=session.drafts;
          for(const kind of ['character','world']){
            const option=form?.adaptive?.[kind];
            if(!object(option))continue;
            // Conversion refers to a live task recovery record, not a portable draft.
            delete option.fromId;
            if(option.progress)option.progress=adaptiveCheckpoint(option.progress,kind,form.creationBatchId);
          }
          for(const plan of Array.isArray(form?.plans)?form.plans:[]){
            if(plan?.adaptive && own(collections,plan.task))
              plan.adaptive=adaptiveCheckpoint(plan.adaptive,plan.task.slice(7),plan.batchId,plan.id);
          }
          return session;
        }
        catch{fail('creationSessions');}
      });
      unique(state.creationSessions,row=>root.TAStore.idKey(row.id),'creationSessions.id');
    }
    unique(state.drafts,d=>groupKey(d.plan),'draft.batch');unique(state.drafts,d=>d.plan.id,'draft.id');
    unique(state.drafts,d=>entity(collections[d.plan.task],String(d.plan.operations[0].value.id)),'draft.work.id');
    unique(state.limits,row=>entity(row.kind,root.TAStore.idKey(row.id)),'limits');unique(state.records,r=>r.id,'records');
    return state;
  }
  // Only operate on a detached work or snapshot. Work IDs live in separate
  // namespaces, and an entry ID is meaningful only inside its resolved book.
  function remapStatus(row,kind,ref,entryById,privateId) {
    const {sameId}=root.TAStore;
    if(kind==='worldBooks'){
      for(const entry of row.entries || []){
        const source=entry.workSource;
        if(source?.statusBar!==true)continue;
        const owner=id(source.characterId) && ref('characters',source.characterId);
        if(id(owner)){
          source.characterId=owner;source.bookId=row.id;
        }else{
          // A single-work copy omits other readers. Preserve the rule as
          // disabled text without claiming it for the newly restored card.
          entry.enabled=false;delete entry.workSource;
        }
      }
      return;
    }
    const bar=row.statusBar;
    if(kind!=='characters' || bar?.version!==1)return;
    if(id(bar.bookId) || id(bar.worldEntryId) || bar.writeWorldEntry){
      const bookId=id(bar.bookId)?ref('worldBooks',bar.bookId):row.embeddedBookId ?? row.source?.embeddedBookId;
      const entry=id(bookId) && id(bar.worldEntryId) ? entryById(bookId,bar.worldEntryId) : null;
      if(id(bookId))bar.bookId=bookId;else delete bar.bookId;
      if(entry?.workSource?.statusBar===true && sameId(entry.workSource.characterId,row.id) && sameId(entry.workSource.bookId,bookId)){
        bar.worldEntryId=entry.id;
      }else if(privateId){
        delete bar.worldEntryId;delete bar.worldEntrySnapshot;bar.writeWorldEntry=false;
      }else if(entry)bar.worldEntryId=entry.id;
    }
    if(!id(bar.scriptId))return;
    const scripts=row.stMetadata?.extensions?.regex_scripts,from=bar.scriptId;
    const embedded=Array.isArray(scripts)?scripts.filter(script=>sameId(script?.id,from)):[];
    let to=ref('regexScripts',from);
    if(!id(to) && privateId && embedded.length===1)to=privateId(from);
    if(!id(to) || embedded.length>1 || (Array.isArray(scripts) && scripts.some(s=>!sameId(s?.id,from) && sameId(s?.id,to)))){
      delete bar.scriptId;
      return;
    }
    bar.scriptId=to;
    if(embedded.length)embedded[0].id=to;
  }
  // Splitting just the card must not grant the copy control over a retained
  // local script or rule. Reuse the private assignment for its history.
  function isolateStatusCopies(library,local,maps) {
    if(!maps.get('characters')?.size)return;
    const {idKey,byId,sameId,uid}=root.TAStore;
    const targets=new Set([...maps.get('characters').values()].map(idKey));
    const retained=new Set(local.regexScripts.map(row=>idKey(row.id)));
    const globalIds=new Set(library.regexScripts.map(row=>idKey(row.id))),used=new Set(globalIds);
    const privateIds=new Map();
    function isolate(card){
      if(!targets.has(idKey(card.id)) || card.statusBar?.version!==1)return;
      const rows=card.stMetadata?.extensions?.regex_scripts;
      if(Array.isArray(rows))for(const row of rows)used.add(idKey(row?.id));
      remapStatus(card,'characters',(kind,value)=>{
        if(kind==='regexScripts')return !retained.has(idKey(value)) && globalIds.has(idKey(value))?value:undefined;
        return sameId(value,card.embeddedBookId ?? card.source?.embeddedBookId)?value:undefined;
      },(book,entry)=>byId(byId(library.worldBooks,book)?.entries || [],entry),from=>{
        const key=entity(idKey(card.id),idKey(from));
        if(!privateIds.has(key)){
          let next;
          do{next=uid('rx');}while(used.has(idKey(next)));
          used.add(idKey(next));privateIds.set(key,next);
        }
        return privateIds.get(key);
      });
    }
    for(const card of library.characters)isolate(card);
    return isolate;
  }
  // A local ID can outlive the native script it originally described. Neither
  // a handwritten script nor an unbound legacy snapshot may acquire a managed
  // ST identity just because it occupies a copied script's local slot.
  function stickerScriptKey(script) {
    const source=script.workSource,native=script.stId ?? script.id;
    if(!text(native) || !native.startsWith('quilvori-sticker-') ||
        !id(source?.stickerPackId) || !id(source.characterId) || !id(source.bookId) ||
        !Array.isArray(source.entryIds) || source.entryIds.length!==1 || !id(source.entryIds[0]))return;
    const keys=[script.id,source.characterId,source.bookId,source.stickerPackId,source.entryIds[0]];
    return JSON.stringify([native,...keys.map(root.TAStore.idKey)]);
  }
  function remapWork(row,kind,ref,entryById,incoming=true) {
    function prop(obj,k,collection){if(obj && obj[k]!=null)obj[k]=ref(collection,obj[k]);}
    function sticker(source){
      if(!incoming || !object(source) || !id(source.stickerPackId))return;
      prop(source,'stickerPackId','stickerPacks');
      if(id(source.characterId))prop(source,'characterId','characters');
      if(!id(source.bookId))return;
      prop(source,'bookId','worldBooks');
      if(Array.isArray(source.entryIds))
        source.entryIds=source.entryIds.map(key=>id(key)?entryById(source.bookId,key)?.id ?? key:key);
    }
    if(kind==='regexScripts'){sticker(row.workSource);return;}
    if(kind==='personas'){
      prop(row,'worldBookId','worldBooks');prop(row,'avatarAssetId','assets');
      return;
    }
    if(kind==='characters'){
      prop(row,'embeddedBookId','worldBooks');prop(row.source,'embeddedBookId','worldBooks');prop(row,'avatarAssetId','assets');
      if(Array.isArray(row.expressionAssetIds))row.expressionAssetIds=row.expressionAssetIds.map(v=>ref('assets',v)).filter(id);
    }else{
      prop(row,'coverAssetId','assets');
      for(const entry of row.entries || [])sticker(entry.workSource);
    }
    prop(row,'stickerPackId','stickerPacks');
    remapStatus(row,kind,ref,entryById);
  }
  function merge(local,incoming,library,maps=new Map(),isolateStatus,sourceIds,includeSessions=true) {
    const out=structuredClone(local), copies=[], batchMap=new Map(), planMap=new Map();
    const {idKey,sameId}=root.TAStore;
    if(incoming.chatPresetHistory){
      const history=root.TAChatPresetHistory;
      const destinations=new Map((library.chatPresets || []).map(row=>[idKey(row.id),row.id]));
      for(const [key,id] of maps.get('chatPresets') || [])destinations.set(key,id);
      out.chatPresetHistory=history.merge(local.chatPresetHistory ?? history.empty(),incoming.chatPresetHistory,destinations);
    }
    const owners=new Map(),bookEntries=new Map(),copyOwners=new Map();
    for(const kind of ['characters','worldBooks','personas','regexScripts','assets','stickerPacks','writingReferences','authoringPresets','quickReplySets']){
      for(const item of library[kind] || []){
        const key=entity(kind,idKey(item.id));
        owners.set(key,item.id);
        if(id(item.backupCopyOf) && sameId(maps.get(kind)?.get(idKey(item.backupCopyOf)),item.id))copyOwners.set(key,item);
        if(kind==='worldBooks')bookEntries.set(idKey(item.id),item.entries);
      }
    }
    // Snapshot and retention indexes store typed IDs. Resolve every imported
    // owner to the merged work, or to the local spelling of an orphaned work.
    for(const row of [...local.versions,...local.limits,...incoming.versions,...incoming.limits]){
      const key=entity(row.kind,idKey(row.id));
      if(!owners.has(key))owners.set(key,row.id);
    }
    const localId=(kind,id)=>owners.get(entity(kind,idKey(id))) ?? id;
    const incomingId=(kind,id)=>maps.get(kind)?.get(idKey(id)) ?? localId(kind,id);
    // A historical version can have an owner even after deletion. An active
    // authoring reference, unlike a version, must still exist at the source.
    const missing=(kind,value)=>!!sourceIds && id(value) && !maps.get(kind)?.has(idKey(value)) &&
      !sourceIds[kind]?.has(idKey(value)) && !(kind==='authoringPresets' && root.TAAuthoringPresets?.isBuiltin?.(value));
    const reference=(kind,value)=>missing(kind,value)?null:incomingId(kind,value);
    const array=value=>Array.isArray(value)?value:[];
    function remap(target,key,kind,empty=null){
      if(!id(target?.[key]))return false;
      const value=reference(kind,target[key]);
      target[key]=value ?? empty;
      return value===null;
    }
    function references(kind,list){
      const ids=new Map();
      for(const key of list){
        const value=reference(kind,key);
        if(id(value))ids.set(idKey(value),value);
      }
      return [...ids.values()];
    }
    function excerpts(list){
      for(const item of array(list)){
        if(!id(item?.id))continue;
        const value=reference('writingReferences',item.id);
        if(value!==null){item.id=value;continue;}
        // Even a real document named like a snapshot cannot capture the pin.
        let name='snapshot:missing:'+idKey(item.id);
        while(owners.has(entity('writingReferences',name)) || list.some(other=>other!==item && sameId(other?.id,name)))name+='~';
        item.id=name;
      }
    }
    function alignInput(input,refs=input,cast='castIds',presetMissing=false){
      if(!object(input))return;
      const detached=new Set(array(input.detachedReferences));
      if(remap(refs,'cardId','characters',''))detached.add('card');
      const lostBook=remap(refs,'bookId','worldBooks','');
      if(lostBook)detached.add('book');
      const options=input.creationRefOptions;
      if(remap(options,'bookId','worldBooks','') || lostBook && options){
        detached.add('book');input.creationRefOptions={bookId:'',mode:'auto',selectedIds:[]};
      }else if(id(options?.bookId) && Array.isArray(options.selectedIds)){
        options.selectedIds=options.selectedIds.map(key=>entryById(options.bookId,key)?.id ?? key);
      }
      if(Array.isArray(input[cast])){
        const ids=references('characters',input[cast]);
        if(ids.length<input[cast].length)detached.add('cast');
        input[cast]=ids;
      }
      if(presetMissing)detached.add('preset');
      if(detached.size)input.detachedReferences=[...detached];
      excerpts(input.writingSelections);
    }
    const entryIndexes=new Map();
    function entryById(bookId,id){
      const key=idKey(bookId),entries=bookEntries.get(key);
      if(!entries)return;
      if(!entryIndexes.has(key))entryIndexes.set(key,new Map(entries.map(e=>[idKey(e.id),e])));
      return entryIndexes.get(key).get(idKey(id));
    }
    const nativeKey=root.TAStore.personaIdentity;
    const nativeOwners=new Map((library.personas || []).map(work=>[nativeKey(work),work.id]));
    const byPersonaId=new Map((library.personas || []).map(work=>[idKey(work.id),work]));
    const localPersonas=new Map(),incomingPersonas=new Map();
    function personaVersion(row,resolveId,personas){
      const key=idKey(row.id),native=nativeKey(row.value);
      let owner=resolveId('personas',row.id),work=byPersonaId.get(idKey(owner));
      // Only an intentional split from this very native identity may readdress its history.
      if(work && personas===incomingPersonas && maps.get('personaSnapshotOrigins')?.get(key)===native){
        row.value.profile=work.profile;root.TAStore.readdressPersona(row.value,work.avatarKey);
      }else if(nativeOwners.has(native)){
        owner=nativeOwners.get(native);
      }else{
        if(work){
          let suffix=1;
          do{owner=key+'~history'+suffix++;}while(byPersonaId.has(idKey(owner)));
        }
        nativeOwners.set(native,owner);byPersonaId.set(idKey(owner),row.value);
      }
      if(personas.has(key) && personas.get(key)!==owner)fail('persona history');
      personas.set(key,owner);
      return owner;
    }
    function alignSnapshot(row,resolveId,personas){
      const imported=resolveId===incomingId;
      if(row.kind==='regexScripts' && imported && maps.get('regexScripts')?.has(idKey(row.id))){
        const native=maps.get('stickerNativeIds')?.get(stickerScriptKey(row.value));
        if(native!==undefined)row.value.stId=native;
        // An unrelated historical script cannot address the original native
        // rule, or inherit the current copy's eligibility for automatic use.
        else if(String(row.value.stId).startsWith('quilvori-sticker-'))delete row.value.stId;
      }
      row.id=row.kind==='personas'?personaVersion(row,resolveId,personas):resolveId(row.kind,row.id);
      row.value.id=row.id;
      const owner=imported && copyOwners.get(entity(row.kind,idKey(row.id)));
      if(owner){
        row.value.backupCopyOf=owner.backupCopyOf;
        row.value.backupCopyIndex=owner.backupCopyIndex;
      }
      remapWork(row.value,row.kind,resolveId,entryById,imported);
      if(row.kind==='characters' && imported)isolateStatus?.(row.value);
      if(row.kind==='worldBooks')for(const entry of row.value.entries || [])entry.id=entryById(row.id,entry.id)?.id ?? entry.id;
      return row;
    }
    const keyName=(id,n)=>n===0?id:idKey(id)+'~backup'+(n===1?'':n);
    function available(id,used) {
      let n=0;while(used.has(idKey(keyName(id,n))))n++;
      return keyName(id,n);
    }
    function alignRelay(plan,kind,oldId,resolve){
      const other=plan.relay?.other;
      if(!other)return;
      const work=other.operations[0].value;
      work.id=plan.operations[0].value.id;
      for(const op of other.draftDiff || [])if(sameId(op.id,oldId))op.id=work.id;
      if(!sameId(oldId,work.id))other.operations[0].key=plan.operations[0].key;
      if(resolve){
        remapWork(work,kind,resolve,entryById);
        excerpts(other.writingReport?.writingSelections);
      }
    }
    // A published work added by the incoming library must not make an existing pending draft disappear.
    for(const d of out.drafts){
      const p=d.plan,kind=collections[p.task],work=p.operations[0].value;
      if(!root.TAStore.byId(library[kind],work.id))continue;
      const taken=new Set(library[kind].map(item=>idKey(item.id)));
      for(const other of out.drafts)if(other!==d && collections[other.plan.task]===kind)taken.add(idKey(other.plan.operations[0].value.id));
      const old=work.id;work.id=available(old,taken);
      alignRelay(p,kind,old,false);
      for(const diff of p.draftDiff || [])if(sameId(diff.id,old))diff.id=work.id;
      copies.push(work.name || p.id);
    }
    // Conflict aliases are stable across retries. Compare a candidate with its actual
    // stored contents before deciding whether to reuse its slot or allocate a new one.
    const groups=new Map(),draftWorks=new Map();
    const draftKey=(batch,kind,work)=>JSON.stringify([idKey(batch),kind,idKey(work)]);
    // A peer in this same batch is not yet a library work. Explicit
    // references always require a real source, even with an equal peer ID.
    function peerResolver(input,batch,peers){
      const explicit={characters:input?.cardId,worldBooks:input?.bookId};
      return (kind,value)=>sameId(explicit[kind],value)?reference(kind,value):
        peers.get(draftKey(batch,kind,value)) ?? reference(kind,value);
    }
    for(const d of incoming.drafts){
      const key=batchKey(d.plan);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(d);
    }
    const byKey=new Map(out.drafts.map(d=>[groupKey(d.plan),d]));
    const pendingBatch=row=>row.status!=='adopted' && row.kind!=='pair-refine' ? idKey(row.drafts?.creationBatchId) : undefined;
    const claimed=new Set(array(out.creationSessions).map(pendingBatch).filter(key=>key!==undefined));
    const occupiedBatches=new Map(out.drafts.map(row=>[batchKey(row.plan),row.plan.batchId]));
    // An idea can own a batch before the shelf has a single draft.
    const reserved=new Set([...claimed].filter(key=>!occupiedBatches.has(key)));
    const usedBatches=new Set([...claimed,...occupiedBatches.keys(),...groups.keys()]);
    const operationKeys=new Map(),primary=new Map();
    function project(key,name){
      const group=groups.get(key) ?? [];
      function allocate(id,used){
        // A reserved idea will generate plan, operation and work IDs from
        // the original batch later. Leave all three namespaces available.
        if(!sameId(key,name))used.add(idKey(id));
        return available(id,used);
      }
      const projected=[],peers=new Map();
      for(const source of group) {
        const d=structuredClone(source),p=d.plan,kind=collections[p.task],w=p.operations[0].value;
        p.batchId=name;
        if(p.scope==='create:'+key+':'+p.task.slice(7))p.scope='create:'+name+':'+p.task.slice(7);
        const old=byKey.get(groupKey(p));
        const others=[...out.drafts.filter(x=>x!==old),...projected];
        p.id=allocate(p.id,new Set(others.map(x=>idKey(x.plan.id))));
        alignCheckpoint(p.adaptive,p.batchId,p.id);
        p.operations[0].key=allocate(p.operations[0].key,new Set(others.map(x=>x.plan.operations[0].key)));
        const occupied=new Set(library[kind].map(x=>idKey(x.id)));
        for(const row of others)if(collections[row.plan.task]===kind)occupied.add(idKey(row.plan.operations[0].value.id));
        const initial=w.id;
        w.id=allocate(w.id,occupied);
        peers.set(draftKey(key,kind,initial),w.id);
        if(!sameId(w.id,initial) && p.draftDiff)for(const diff of p.draftDiff)if(sameId(diff.id,initial))diff.id=w.id;
        projected.push(d);
      }
      // Resolve after allocating both IDs, independently of draft order.
      for(const [i,{plan:p}] of projected.entries()){
        const kind=collections[p.task],resolve=peerResolver(p.creationInput,key,peers);
        remapWork(p.operations[0].value,kind,resolve,entryById);
        alignRelay(p,kind,group[i].plan.operations[0].value.id,resolve);
        alignInput(p.creationInput);
        excerpts(p.writingReport?.writingSelections);
      }
      return projected;
    }
    function route(key,batch,rows){
      batchMap.set(key,batch);
      const group=groups.get(key) ?? [];
      for(const [i,{plan}] of rows.entries()){
        const source=group[i].plan,op=source.operations[0];
        planMap.set(idKey(source.id),plan.id);
        operationKeys.set(idKey(source.id),plan.operations[0].key);
        draftWorks.set(draftKey(key,collections[plan.task],op.value.id),plan.operations[0].value.id);
      }
    }
    function install(key,rows){
      for(const [i,row] of rows.entries()){
        const p=row.plan,original=groups.get(key)[i].plan;
        if(byKey.has(groupKey(p)))continue;
        if(!sameId(p.batchId,original.batchId) || !sameId(p.id,original.id) || !sameId(p.operations[0].value.id,original.operations[0].value.id))
          copies.push(p.operations[0].value.name||p.id);
        out.drafts.push(row);byKey.set(groupKey(p),row);
        occupiedBatches.set(batchKey(p),p.batchId);usedBatches.add(batchKey(p));
      }
    }
    for(const [key,group] of groups){
      const batch=group[0].plan.batchId;
      // Compare by canonical key, but keep the original ID type on an unsplit batch.
      const aliases=[occupiedBatches.get(key) ?? batch,...[...occupiedBatches.keys()].filter(name=>name.startsWith(key+'~backup'))];
      let selected;
      for(const name of aliases){
        if(reserved.has(idKey(name)))continue;
        const next=project(key,name),known=next.map(d=>byKey.get(groupKey(d.plan)));
        if(known.some(Boolean) && known.every((row,i)=>row?equal(row,next[i]):!claimed.has(idKey(name)))){selected=next;break;}
      }
      if(!selected){
        const next=project(key,occupiedBatches.get(key) ?? batch);
        selected=!claimed.has(key) && next.every(d=>!byKey.has(groupKey(d.plan))) ? next : project(key,available(batch,usedBatches));
      }
      primary.set(key,selected);
      route(key,selected[0].plan.batchId,selected);
      install(key,selected);
    }

    // Local sessions always reserve their batches. Only restored owners may
    // fork an already installed pair when their session metadata differs.
    if(includeSessions && incoming.creationSessions){
      const sessions=out.creationSessions ??= [];
      const taken=new Set(sessions.map(row=>idKey(row.id)));
      function alignEdit(target){
        if(!object(target))return;
        if(remap(target.editReferences,'bookId','worldBooks',''))target.editReferences.selectedIds=[];
        const lostBook=remap(target,'editBookId','worldBooks','');
        const lostSelection=(target.kind==='character' || target.editKind==='character') && remap(target.selection,'id','characters');
        if(lostSelection){delete target.selection;delete target.selectionSource;}
        if(!text(target.scope))return lostBook || lostSelection;
        let scope;
        try{scope=JSON.parse(target.scope);}catch{return;}
        if(!Array.isArray(scope) || !['character','world','pair-review'].includes(scope[0]))return;
        const card=remap(scope,1,'characters'),book=remap(scope,2,'worldBooks');
        if(scope[0]==='character'){
          remap(scope[6],'id','characters');remap(target.editSelection,'id','characters');
        }
        if(card || book || lostSelection || lostBook){target.scope='detached';return true;}
        target.scope=JSON.stringify(scope);
      }
      function alignCreation(plan,batch){
        const input=plan.creationInput;
        const ref=peerResolver(input,batch,draftWorks);
        alignInput(input);
        excerpts(plan.writingReport?.writingSelections);
        if(plan.scope==='create:'+idKey(batch)+':'+plan.task.slice(7))plan.scope='create:'+plan.batchId+':'+plan.task.slice(7);
        if(array(plan.operations).some(op=>op?.kind==='add' && !op.applied) && planMap.has(idKey(plan.id))){
          if(plan.operations.length===1)plan.operations[0].key=operationKeys.get(idKey(plan.id));
          plan.id=planMap.get(idKey(plan.id));
        }
        alignCheckpoint(plan.adaptive,plan.batchId,plan.id);
        for(const op of array(plan.operations)){
          const kind=op?.path?.[0],value=op?.value;
          if(!kind || op.kind!=='add' || !object(value) || !id(value.id))continue;
          const old=value.id;
          // Already delivered works use the selected library copy. Pending
          // manuscripts use their projected draft IDs within this batch.
          const projected=draftWorks.get(draftKey(batch,kind,old));
          if(op.applied)value.id=reference(kind,old);
          else if(projected!==undefined)value.id=projected;
          else if(Array.isArray(library[kind]) && root.TAStore.byId(library[kind],old))
            value.id=available(old,new Set(library[kind].map(item=>idKey(item.id))));
          if(['characters','worldBooks','regexScripts'].includes(kind))
            remapWork(value,kind,ref,entryById);
          if(object(value.workSource) && !id(value.workSource.stickerPackId)){
            const source=value.workSource;
            for(const [key,collection] of [['characterId','characters'],['bookId','worldBooks']])
              if(id(source[key]))source[key]=ref(collection,source[key]);
            if(source.bookId===null)source.entryIds=[];
          }
          if(kind==='groups')for(const member of array(value.members))
            if(id(member?.characterId))member.characterId=ref('characters',member.characterId);
          if(kind==='scripts')for(const beat of array(value.beats))
            if(id(beat?.speaker) && beat.speaker!=='narrator')beat.speaker=String(ref('characters',beat.speaker) ?? '');
          if(kind==='graph' && id(value.characterId))value.characterId=ref('characters',value.characterId);
          for(const change of array(plan.draftDiff))if(sameId(change?.id,old))change.id=value.id;
          if(plan.relay?.other?.operations?.[0]?.value)alignRelay(plan,kind,old,ref);
        }
      }
      // A review may have been left open when the backup was captured. Move
      // its evidence and write targets together, leaving entry IDs book-local.
      function alignPreview(plan){
        if(!object(plan))return;
        const batch=plan.batchId;
        const mapped=batchMap.get(idKey(batch));
        if(mapped!==undefined && !sameId(mapped,batch))plan.batchId=mapped;
        if(text(plan.task) && plan.task.startsWith('create:'))return alignCreation(plan,batch);
        if(plan.task!=='edit' && (plan.task!=='pair-review' || !object(plan.pair)))return;
        const {pair,result}=plan;
        let detached=remap(pair,'cardId','characters');
        if(remap(pair,'bookId','worldBooks'))detached=true;
        for(const op of array(plan.operations)){
          const kind=op?.path?.[0];
          if((kind==='characters' || kind==='worldBooks') && remap(op,'id',kind))detached=true;
        }
        function addresses(list){
          for(const item of array(list)){
            if(item?.target==='character' && remap(item,'id','characters'))detached=true;
            if(item?.target==='book' && remap(item,'id','worldBooks'))detached=true;
          }
        }
        if(plan.task==='edit'){
          if(alignEdit(plan))detached=true;
          addresses(plan.lockedSkipped);addresses(result?.changes);
        }else{
          for(const list of [pair.sources,pair.kept,plan.lockedSkipped,result?.lockedSkipped,result?.scopeSkipped])addresses(list);
          for(const item of array(result?.suggestions)){addresses(item?.sources);addresses(item?.changes);}
          for(const item of array(result?.omittedDetails))addresses(item?.targetSummary);
          if(text(plan.scope) && plan.scope.startsWith('["pair-review",'))
            plan.scope=JSON.stringify(['pair-review',pair.cardId,pair.bookId,pair.intent,pair.entryIds,pair.writeScope ?? null]);
        }
        if(detached){
          // Keep the authored proposal for inspection, never a playable write.
          plan.detached=true;plan.scope='detached';plan.operations=[];delete plan.pair;
        }
      }
      function projectSession(source){
        const row=structuredClone(source),bound=row.boundWorks,form=row.drafts;
        const lostCard=remap(bound,'characterId','characters'),lostBook=remap(bound,'bookId','worldBooks');
        if(row.firstCard && (lostCard || lostBook))row.firstCard=root.TAFirstCard.detach(row.firstCard,lostCard);
        bound.regexIds=references('regexScripts',bound.regexIds);
        remap(bound,'statusId','regexScripts');
        excerpts(row.writingSelections);
        row.presetIds=references('authoringPresets',row.presetIds);
        const project=row.blueprint;
        remap(project,'cardId','characters');remap(project,'bookId','worldBooks');
        alignInput(form,form?.creationReferences,'creationCast',row.presetIds.length<source.presetIds.length);
        const pair=form?.pairSelection;
        const missingCard=remap(pair,'cardId','characters',''),missingBook=remap(pair,'bookId','worldBooks','');
        if(missingCard || missingBook || object(form) && row.kind==='pair-refine' && (lostCard || lostBook)){
          form.detachedTarget=true;
          if(pair){pair.entries=null;delete pair.writeScope;delete pair.batchOff;}
        }
        const batch=batchMap.get(idKey(form?.creationBatchId)),planId=planMap.get(idKey(form?.writingDraftId));
        if(batch!==undefined && !sameId(batch,form.creationBatchId))form.creationBatchId=batch;
        if(planId!==undefined && !sameId(planId,form.writingDraftId))form.writingDraftId=planId;
        for(const kind of ['character','world']){
          const option=form?.adaptive?.[kind];
          if(!object(option))continue;
          delete option.fromId;
          const saved=option.progress;
          if(saved)alignCheckpoint(saved,form.creationBatchId,planMap.get(idKey(saved.planId)));
        }
        for(const key of ['annotations','draftRequests'])if(object(form?.[key])){
          form[key]=Object.fromEntries(Object.entries(form[key]).map(([old,value])=>[planMap.get(idKey(old)) ?? old,value]));
        }
        function editor(target){
          alignEdit(target);
          if(object(target) && (lostCard || lostBook || missingCard || missingBook)){
            for(const key of ['selection','selectionSource','manualEdits','writeScope','entries','editEntries','batchOff'])delete target[key];
          }
        }
        editor(form);
        for(const plan of array(form?.plans))alignPreview(plan);
        for(const message of row.messages){
          if(message.kind==='pending'){
            editor(message);
            for(const plan of array(message.plans))alignPreview(plan);
          }else alignEdit(message);
        }
        excerpts(project?.materials);
        for(const item of array(project?.rows)){
          const book=remap(item,'sourceBookId','worldBooks'),doc=remap(item,'referenceId','writingReferences'),
            preset=remap(item,'presetId','authoringPresets');
          if(book)item.sourceEntryId=null;
          if((book || doc || preset) && item.state!=='done' && item.source!=='ai_write'){
            item.state='idle';item.error='找不到这行的来源，请重新选择。';
          }
        }
        return row;
      }
      // A legacy backup may itself have more than one owner. Project every
      // session from the same primary group, never the previous row's alias.
      const recordsByBatch=new Map();
      for(const source of incoming.creationSessions){
        const key=pendingBatch(source),id=idKey(source.id);
        const related=sessions.filter(row=>sameId(row.id,source.id) || idKey(row.id).startsWith(id+'~backup'));
        const matches=row=>related.some(existing=>sameSession(existing,{...row,id:existing.id}));
        let row=projectSession(source),reused=matches(row);
        if(key!==undefined){
          const batch=row.drafts.creationBatchId,base=primary.get(key);
          const occupied=claimed.has(idKey(batch)) || (!base && occupiedBatches.has(idKey(batch)));
          const aliases=related.map(pendingBatch).filter(name=>name?.startsWith(key+'~backup') && !sameId(name,batch));
          if(!reused && (occupied || aliases.length)){
            // Reuse only when both projected metadata and manuscripts match.
            for(const name of aliases){
              const rows=project(key,name);
              if(!rows.every(d=>equal(byKey.get(groupKey(d.plan)),d)))continue;
              route(key,name,rows);
              const candidate=projectSession(source);
              if(matches(candidate)){row=candidate;reused=true;break;}
            }
            if(!reused && occupied){
              const name=available(batch,usedBatches),rows=project(key,name);
              route(key,name,rows);
              row=projectSession(source);
              install(key,rows);
            }
            if(base)route(key,base[0].plan.batchId,base);
            else batchMap.delete(key);
          }
          const assigned=row.drafts.creationBatchId;
          claimed.add(idKey(assigned));usedBatches.add(idKey(assigned));
          if(sameId(assigned,batch))recordsByBatch.set(key,batchMap.get(key) ?? assigned);
          else if(!recordsByBatch.has(key))recordsByBatch.set(key,assigned);
        }
        if(reused)continue;
        if(taken.has(id)){row.id=available(row.id,taken);copies.push(row.title);}
        taken.add(idKey(row.id));sessions.push(row);
      }
      for(const [key,name] of recordsByBatch)batchMap.set(key,name);
    }else delete out.creationSessions;

    const byRecord=new Map(out.records.map(r=>[r.id,r]));
    for(const source of incoming.records) {
      const row=structuredClone(source);
      const batch=batchMap.get(idKey(row.workBatch));
      if(batch!==undefined)row.workBatch=batch;
      excerpts(row.writingSelections);
      const asId=id=>id===row.id ? row : {...row,id,workOrigin:row.workOrigin || row.id};
      const sameAt=id=>{
        const known=byRecord.get(id);
        if(!known)return false;
        // A reader predating reference files can have saved the same receipt without its excerpts.
        const selected=known.writingSelections || row.writingSelections;
        const complete=r=>selected && !r.writingSelections ? {...r,writingSelections:selected} : r;
        const prior=complete(known);
        if(!equal(prior,complete(asId(id))) &&
          (known.workOrigin || row.workOrigin || !equal(prior,complete({...row,id}))))return false;
        if(selected && !known.writingSelections)known.writingSelections=selected;
        return true;
      };
      if(sameAt(row.id) || [...byRecord.keys()].some(id=>id.startsWith(row.id+'~backup') && sameAt(id)))continue;
      const name=available(row.id,new Set(byRecord.keys()));
      if(name!==row.id)copies.push(row.label || row.id);
      const added=asId(name);out.records.push(added);byRecord.set(name,added);
    }

    function retentionId(row,resolveId,personas){
      return row.kind==='personas' && personas.has(idKey(row.id))?personas.get(idKey(row.id)):resolveId(row.kind,row.id);
    }
    for(const row of out.versions)alignSnapshot(row,localId,localPersonas);
    for(const row of out.limits)row.id=retentionId(row,localId,localPersonas);
    const incomingVersions=incoming.versions.map(row=>alignSnapshot(structuredClone(row),incomingId,incomingPersonas));
    const sourceEntities=(versions,limits)=>new Set([...versions,...limits].map(v=>entity(v.kind,v.id)));
    const localEntities=sourceEntities(out.versions,out.limits);
    const left=new Map(out.limits.map(v=>[entity(v.kind,v.id),v.keep]));
    for(const row of missingVersions(out.versions,incomingVersions))out.versions.push(row);
    out.versions.sort((a,b)=>a.time-b.time);
    const incomingLimits=incoming.limits.map(v=>({...v,id:retentionId(v,incomingId,incomingPersonas)}));
    const incomingEntities=sourceEntities(incomingVersions,incomingLimits);
    const right=new Map(incomingLimits.map(v=>[entity(v.kind,v.id),v.keep]));
    const total=new Map();
    for(const v of out.versions){const key=entity(v.kind,v.id);total.set(key,(total.get(key)||0)+1);}
    out.limits=[];
    for(const key of new Set([...left.keys(),...right.keys()])){
      if((localEntities.has(key)&&!left.has(key)) || (incomingEntities.has(key)&&!right.has(key)))continue;
      const [kind,id]=JSON.parse(key);
      out.limits.push({kind,id,keep:Math.max(left.get(key)||0,right.get(key)||0,total.get(key)||0)});
    }
    return {state:out,copies};
  }
  // The same backup can be imported more than once. Owner stamps and draft
  // tokens are assigned on this device and cannot identify a second copy.
  function sameSession(existing,source){
    const portable=({libraryIdentity,blueprint,drafts,...row})=>({...row,
      blueprint:blueprint && {...blueprint,owner:undefined},
      drafts:object(drafts)?{...drafts,writingDraftRevision:undefined}:drafts});
    return equal(portable(existing),portable(source));
  }
  function materialize(state) {
    const revisions=new Map();
    const drafts=state.drafts.map(d=>{
      const plan=structuredClone(d.plan),revision=root.TAStore.uid('draftrev');
      plan.draftRevision=revision;
      revisions.set(entity(root.TAStore.idKey(plan.batchId),root.TAStore.idKey(plan.id)),revision);
      return {id:groupKey(plan),time:d.time,revision,plan};
    });
    const creationSessions=state.creationSessions?.map(source=>{
      const row=root.TACreationSessions.normalize(source),form=row.drafts;
      if(id(form?.creationBatchId) && id(form.writingDraftId)){
        const revision=revisions.get(entity(root.TAStore.idKey(form.creationBatchId),root.TAStore.idKey(form.writingDraftId)));
        if(revision)form.writingDraftRevision=revision;
      }
      return row;
    });
    return {
      drafts,
      versions:state.versions.map(v=>({...v,entity:entity(v.kind,v.id)})),
      limits:state.limits.map(v=>({key:entity(v.kind,v.id),keep:v.keep})),
      records:state.records,
      ...(state.chatPresetHistory ? {chatPresetHistory:root.TAChatPresetHistory.normalize(state.chatPresetHistory)} : {}),
      ...(creationSessions ? {creationSessions} : {}),
    };
  }
  function transfer(baseline,state,mode){
    return {expected:baseline.token,data:materialize(state),epoch:root.TAStore.uid('restore'),mode};
  }
  function localSession(row,owner){
    return {...row,libraryIdentity:owner,blueprint:row.blueprint && {...row.blueprint,owner}};
  }
  function expectedState(state,transfer,owner){
    const rows=transfer?.data.creationSessions;
    return rows?{...state,creationSessions:rows.map(row=>localSession(row,owner))}:state;
  }
  root.TAWorkBackup={normalize,merge,transfer,expectedState,localSession,readSnapshot:snapshot,missingVersions,remapStatus,isolateStatusCopies,stickerScriptKey};
})(globalThis);
