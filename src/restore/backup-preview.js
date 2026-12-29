/* Pure backup preview operations shared by the worker and its compatibility path. */
(function(root){
  'use strict';
  function backupContent(library) {
    return {...library,meta:{...library.meta,updatedAt:undefined}};
  }

  function discardsRecentEdit(before, current, restored) {
    if (before === current || current === restored) return false;
    const values = [before,current,restored];
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    if (values.every(value => value && typeof value === 'object' && !Array.isArray(value))) {
      const keys = new Set([...Object.keys(before),...Object.keys(current)]);
      return [...keys].some(key => discardsRecentEdit(before[key],current[key],restored[key]));
    }
    if (values.every(Array.isArray)) {
      const key = ['id','characterId'].find(key => values.every(rows => rows.every(row => row?.[key] != null)));
      if (key) {
        const [original,live,result] = values.map(rows => new Map(rows.map(row => [row[key],row])));
        const ids = new Set([...original.keys(),...live.keys()]);
        if ([...ids].some(id => discardsRecentEdit(original.get(id),live.get(id),result.get(id)))) return true;
        // A backup may add records. Compare the order of the ones present in the live collection.
        const order = [...live.keys()];
        return !same([...original.keys()],order) && !same(order,[...result.keys()].filter(id => live.has(id)));
      }
    }
    return !same(before,current) && !same(current,restored);
  }

  const changed=()=>new Error('资料库已变化，请重新打开。');
  const pageSize=30;
  function workCounts(state){
    return state ? Object.fromEntries(['drafts','versions','limits','records'].map(k=>[k,state[k].length])) : null;
  }
  async function baseline(source,needWork){
    if(!source.indexed){
      if(needWork)throw new Error('完整工作状态需要 IndexedDB');
      return {library:source.local,state:null,token:null};
    }
    // Even backups without sessions must avoid the batch IDs of local ideas.
    const saved=await root.TALibraryDB.previewBaseline(source.revision,!source.local,needWork,{includeSessions:needWork});
    if(source.local)saved.library=source.local;
    return saved;
  }
  function caseLabels(library){
    const books=new Map(library.worldBooks.map(b=>[String(b.id),b]));
    const tests=new Map(library.dialogueTests.map(t=>[String(t.id),t]));
    return id=>{
      const row=tests.get(String(id)),book=row?.bookId!=null && books.get(String(row.bookId));
      return row?{id:row.id,name:row.name,detachedBookId:row.detachedBookId,book:book?{id:book.id,name:book.name}:null}:null;
    };
  }
  async function prepare(file,source,single){
    const {library:incoming,workState,syncHints}=await root.TAFormats.readBackupFile(file);
    const omitted=root.TABackupCoverage.omitted(incoming,!!workState);
    const normalized=root.TAStore.verify(incoming);
    const work=()=>({library:normalized,workState,syncHints});
    if(single)return {summary:{},work};
    const original=await baseline(source,!!workState);
    // The merged library cannot tell whether a referenced work was already
    // absent in the backup. Use the very same source index for both passes.
    const sourceIds=workState && Object.fromEntries(root.TAStore.collections.map(kind=>[
      kind,new Set(normalized[kind].map(item=>root.TAStore.idKey(item.id))),
    ]));
    let plan,mergeError='',copies=[],copiesWithoutSessions;
    if(original.damagedWork)mergeError='本机工作记录无法读取。可以选择完整替换，或取消恢复。';
    else try{
      plan=root.TABackupReview.plan(original.library,incoming);
      if(workState){
        const lite=state=>({...state,versions:[],limits:[]});
        const preview=include=>root.TAWorkBackup.merge(lite(original.state),lite(workState),plan.proposed,undefined,undefined,sourceIds,include).copies;
        copies=preview(true);
        if(workState.creationSessions)copiesWithoutSessions=preview(false);
      }
    }catch(error){plan=null;mergeError=error.message;}
    const conflicts=plan?.conflicts || [];
    const caseLookups=conflicts.some(c=>c.owner?.collection==='dialogueTests')?[caseLabels(plan.current),caseLabels(plan.proposed)]:null;
    function page(number){
      const start=number*pageSize;
      return conflicts.slice(start,start+pageSize).map(({key,path,names,owner},i)=>({key,path,names,owner,index:start+i,
        ...(owner?.collection==='dialogueTests'?{caseLabels:caseLookups.map(find=>find(owner.id))}:{})}));
    }
    function values(index){
      const row=conflicts[index];
      if(!row)throw changed();
      return {before:row.before,after:row.after};
    }
    const caseOwners=new Set((plan?.incoming.dialogueTests || []).filter(row=>row.bookId!=null).map(row=>String(row.bookId)));
    const summary={mergeError,counts:{characters:normalized.characters.length,worldBooks:normalized.worldBooks.length,personas:normalized.personas.length},
      detached:normalized.dialogueTests.filter(test=>test.bookId===null).length,
      ...(workState?.creationSessions?{sessionCount:workState.creationSessions.length,copiesWithoutSessions}:{}),
      workCounts:workCounts(workState),localCounts:workCounts(original.state),
      replaceLoss:root.TABackupCoverage.replaceLoss(omitted,original.library),copies,
      count:conflicts.length,pageSize,firstPage:page(0),
      copyPersona:conflicts.some(c=>c.owner?.collection==='personas'),
      copyBookCases:conflicts.some(c=>c.owner?.collection==='worldBooks' && caseOwners.has(String(c.owner.id)))};
    async function resolve(answer,choices,latest,includeSessions=true){
      const live=latest ? (await baseline(latest,false)).library : original.library;
      const maps=new Map();
      let candidate;
      if(answer==='replace'){
        if(latest && JSON.stringify(backupContent(original.library))!==JSON.stringify(backupContent(live)))throw changed();
        candidate=normalized;
      }else{
        if(!plan || answer!=='merge')throw changed();
        candidate=root.TABackupReview.apply(plan,choices,latest?live:plan.current,maps);
        if(latest && discardsRecentEdit(backupContent(original.library),backupContent(live),backupContent(candidate)))throw changed();
      }
      const isolate=maps.has('characters') ? root.TAWorkBackup.isolateStatusCopies(candidate,live,maps) : undefined;
      const expectedState=workState && (answer==='replace'?{...workState}:
        root.TAWorkBackup.merge(original.state,workState,candidate,maps,isolate,sourceIds,includeSessions).state);
      if(expectedState && !includeSessions)delete expectedState.creationSessions;
      const hints=root.TAFileHints.forRestore(syncHints,candidate,maps,answer==='merge'?live:undefined);
      return {candidate,expectedState,hints,token:original.token};
    }
    return {summary,page,values,work,resolve};
  }
  root.TABackupPreview={prepare};
})(globalThis);
