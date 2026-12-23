/* IndexedDB snapshots and retention are scoped to one authored work. */
(function (root) {
  'use strict';
  const collections = new Set(['characters','personas','worldBooks','regexScripts']);
  const idFor = (kind,id) => JSON.stringify([kind,id]);
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  // Restored snapshots can be written long after they were taken.
  const newestFirst = (a,b) => b.time-a.time || b.seq-a.seq;
  // Both keys are in-memory objects. Never put transaction receipts in a backup
  // or infer a caller's snapshot from a later read of the shared history index.
  const inserted=new WeakMap(),receipts=new WeakMap();
  function database() {
    const db = root.TALibraryDB?.database();
    if (!db) throw new Error('版本库存储不可用');
    return db;
  }
  const tables = ['versions','versionInfo','versionLimits'];
  const read = req => new Promise((resolve,reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const conflict = () => new Error('资料库已变化，请重新打开。');
  function summary(row,seq) {
    return {seq,entity:row.entity,kind:row.kind,id:row.id,name:row.value?.name || row.value?.scriptName || '',time:row.time,label:row.label,reason:row.reason,
      bytes:new TextEncoder().encode(JSON.stringify(row.value)+(row.operationChanges?JSON.stringify(row.operationChanges):'')).byteLength};
  }
  function remove(tx,keys) {
    for (const seq of keys) {
      tx.objectStore('versions').delete(seq);
      tx.objectStore('versionInfo').delete(seq);
    }
  }
  function append(tx,rows,prune=true) {
    const versions=tx.objectStore('versions'),info=tx.objectStore('versionInfo');
    const fresh=new Set();
    for (const row of rows) {
      const entry=summary(row);
      const add=versions.add(row);
      add.onsuccess=()=>{
        entry.seq=add.result;info.put(entry);
        inserted.set(row,entry.seq);
        if(prune)fresh.add(entry.seq);
      };
    }
    if(!prune)return;
    for (const entity of new Set(rows.map(row=>row.entity))) {
      const policy=tx.objectStore('versionLimits').get(entity);
      policy.onsuccess=()=>{
        if (!policy.result) return;
        const all=info.index('entity').getAll(entity);
        // A clock ahead on another device must not evict the undo basis of
        // this write. Keep normal chronological ordering for older snapshots.
        const retainedFirst=(a,b)=>Number(fresh.has(b.seq))-Number(fresh.has(a.seq)) || newestFirst(a,b);
        all.onsuccess=()=>remove(tx,all.result.sort(retainedFirst).slice(policy.result).map(row=>row.seq));
      };
    }
  }
  function guardedWrite(action) {
    const expected=root.TALibraryDB.revision();
    return new Promise((resolve,reject)=>{
      const tx=database().transaction(['library',...tables],'readwrite');
      let failure;
      const abort=error=>{failure=error;tx.abort();};
      const head=tx.objectStore('library').get('current');
      head.onsuccess=()=>{
        if (head.result?.seq!==expected) {abort(conflict());return;}
        try {root.TALibraryDB.touchWork(tx);action(tx,abort);} catch(error){abort(error);}
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(failure || tx.error || new Error('版本库存储不可用'));
    });
  }
  function importedRows(library, rows) {
    const targets=new Set();
    return rows.map(row=>{
      const valid=root.TAWorkBackup.readSnapshot(row),entity=idFor(valid.kind,valid.id);
      if(!targets.has(entity)){
        if(!library[valid.kind].some(item=>item.id===valid.id))throw conflict();
        targets.add(entity);
      }
      return {...valid,entity};
    });
  }

  function appendImported(tx, imported, checkpoints, abort) {
    const groups=new Map(),ordinary=[];
    for(const row of imported){
      if(!groups.has(row.entity))groups.set(row.entity,{incoming:[],checkpoints:[]});
      groups.get(row.entity).incoming.push(row);
    }
    for(const row of checkpoints)(groups.get(row.entity)?.checkpoints ?? ordinary).push(row);
    if(ordinary.length)append(tx,ordinary);
    for(const [entity,group] of groups){
      const policies=tx.objectStore('versionLimits');
      const prior=tx.objectStore('versions').index('entity').getAll(entity),policy=policies.get(entity);
      policy.onsuccess=()=>{
        try{
          const added=root.TAWorkBackup.missingVersions(prior.result,group.incoming).sort((a,b)=>a.time-b.time);
          const rows=added.concat(group.checkpoints);
          if(!rows.length)return;
          // Keep previously visible history and the immediately preceding manuscript.
          // Only this work's finite limit needs to grow to fit the approved import.
          const count=prior.result.length+rows.length;
          if(policy.result && policy.result<count)policies.put(count,entity);
          append(tx,rows,false);
        } catch(error){abort(error);}
      };
    }
  }
  async function inventory(kind,id) {
    const entity=idFor(kind,root.TAStore.byId(root.TAUI?.state.lib[kind],id)?.id ?? id);
    const tx=database().transaction(['versionInfo','versionLimits']);
    const [rows,limit]=await Promise.all([read(tx.objectStore('versionInfo').index('entity').getAll(entity)),
      read(tx.objectStore('versionLimits').get(entity))]);
    rows.sort(newestFirst);
    return {entity,rows,limit:limit ?? null,bytes:rows.reduce((total,row)=>total+row.bytes,0)};
  }
  async function overview() {
    const rows=await read(database().transaction('versionInfo').objectStore('versionInfo').getAll());
    const works=new Map();
    let bytes=0;
    for (const row of rows.sort(newestFirst)) {
      if (!works.has(row.entity)) works.set(row.entity,{entity:row.entity,kind:row.kind,id:row.id,count:0,bytes:0,name:''});
      const work=works.get(row.entity);
      work.count++;work.bytes+=row.bytes;work.name ||= row.name || '';bytes+=row.bytes;
    }
    return {works:[...works.values()].sort((a,b)=>b.bytes-a.bytes),count:rows.length,bytes};
  }
  function cleanupPlan(source,limit,clear=false) {
    if (limit!==null && !(Number.isSafeInteger(limit) && limit>=1)) throw new Error('请输入正整数');
    const expired=clear ? source.rows : limit===null ? [] : source.rows.slice(limit);
    return {entity:source.entity,expected:source.rows.map(row=>row.seq),previousLimit:source.limit,
      limit:clear ? source.limit : limit,remove:expired.map(row=>row.seq),bytes:expired.reduce((total,row)=>total+row.bytes,0)};
  }
  function clean(plan) {
    return guardedWrite((tx,abort)=>{
      const policies=tx.objectStore('versionLimits');
      const prior=policies.get(plan.entity),info=tx.objectStore('versionInfo').index('entity').getAll(plan.entity);
      info.onsuccess=()=>{
        const current=info.result.sort(newestFirst).map(row=>row.seq);
        const keys=new Set(current);
        // A preview belongs to one work and the exact snapshot list the user reviewed.
        if (!same(current,plan.expected) || (prior.result ?? null)!==plan.previousLimit ||
          plan.remove.some(id=>!keys.has(id))) {abort(conflict());return;}
        remove(tx,plan.remove);
        if (plan.limit===null) policies.delete(plan.entity);
        else policies.put(plan.limit,plan.entity);
      };
    });
  }
  function version(kind, item, reason, label = '') {
    if (!collections.has(kind) || item?.id==null) throw new Error('请选择要保存的作品');
    return {entity:idFor(kind,item.id), kind, id:item.id, reason, label, time:Date.now(), value:structuredClone(item)};
  }
  async function list(kind,id) {
    const db = await database();
    return new Promise((resolve,reject) => {
      const storedId=root.TAStore.byId(root.TAUI?.state.lib[kind],id)?.id ?? id;
      const request = db.transaction('versions').objectStore('versions').index('entity').getAll(idFor(kind,storedId));
      request.onsuccess = () => resolve(request.result.sort(newestFirst));
      request.onerror = () => reject(request.error);
    });
  }
  function diff(before, after) {
    const changes = [];
    function fields(a,b,prefix='') {
      for (const key of new Set([...Object.keys(a),...Object.keys(b)])) {
        if (['entries','id','updatedAt'].includes(key) || same(a[key],b[key])) continue;
        changes.push({path:prefix+key, before:a[key], after:b[key]});
      }
    }
    fields(before,after);
    if (before.entries || after.entries) {
      const old = new Map((before.entries || []).map(e=>[String(e.id),e])), current = new Map((after.entries || []).map(e=>[String(e.id),e]));
      for (const id of new Set([...old.keys(),...current.keys()])) {
        const a=old.get(id), b=current.get(id), label=(b?.comment || a?.comment || id);
        if (!a || !b) changes.push({path:label, before:a, after:b});
        else fields(a,b,label+' / ');
      }
      if (!same([...old.keys()].filter(k=>current.has(k)),[...current.keys()].filter(k=>old.has(k)))) {
        changes.push({path:'条目顺序',before:[...old.values()].map(e=>e.comment || e.id),after:[...current.values()].map(e=>e.comment || e.id)});
      }
    }
    return changes;
  }
  // Discrete work edits and their snapshots share the same library transaction.
  // Legacy storage still supports manual writes. AI adoption and rollback keep
  // their existing requirement for durable version history.
  function commitWorks(next, targets, {reason, historyRequired=false, recordChanges=false, fileChanges=[], fileChangesWork, draft=null, draftWorks=[], ...options} = {}) {
    const history = reason && (targets.length || draftWorks.length) && (historyRequired ? database() : root.TALibraryDB?.database());
    const rows=[], seen=new Set();
    for (const [kind,expected] of targets) {
      if (!collections.has(kind) || expected?.id == null) throw conflict();
      const live=root.TAStore.byId(root.TAUI.state.lib[kind],expected.id);
      if (!live || (live !== expected && !same(live,expected))) throw conflict();
      const key=idFor(kind,live.id);
      if (history && !seen.has(key)) {
        const snapshot=version(kind,live,reason);
        if(recordChanges){
          const after=root.TAStore.byId(next[kind],live.id);
          const includeFile=!fileChangesWork || fileChangesWork[0]===kind && root.TAStore.sameId(fileChangesWork[1],live.id);
          if(after)snapshot.operationChanges=diff(live,after).map(change=>({...change,path:String(change.path)})).concat(includeFile?fileChanges:[]);
        }
        rows.push(snapshot);seen.add(key);
      }
    }
    for(const [kind,original] of draftWorks){
      const after=root.TAStore.byId(next[kind],original.id);
      if(!after || root.TAStore.byId(root.TAUI.state.lib[kind],original.id))throw conflict();
      if(history){
        const snapshot=version(kind,original,reason);
        if(recordChanges)snapshot.operationChanges=diff(original,after);
        rows.push(snapshot);
      }
    }
    const committed=root.TAUI.commitLibrary(next,rows,false,draft,options);
    if(!rows.length)return committed;
    return Promise.resolve(committed).then(result=>{
      for(const row of rows){
        const seq=inserted.get(row),after=root.TAStore.byId(next[row.kind],row.id);
        if(after && seq!==undefined)receipts.set(after,seq);
      }
      return result;
    });
  }
  function preview(plan, keys, library = root.TAUI.state.lib) {
    const chosen = plan.operations.filter(op => !op.applied && !(['pair-review','copilot:revise'].includes(plan.task) && op.rejected) && (!keys || keys.includes(op.key)));
    const targets = new Map();
    for (const op of chosen) {
      const kind = op.path[0];
      if (!collections.has(kind) || op.kind === 'add') continue;
      const item = root.TAStore.byId(library[kind],op.id);
      if (item) targets.set(idFor(kind,String(item.id)),[kind,item]);
    }
    const works = [...targets.values()];
    const scoped=chosen.length && chosen.every(op=>['set','add-entry','delete-entry'].includes(op.kind) && op.path.length===1 && op.id!=null && targets.has(idFor(op.path[0],String(op.id))));
    const next=scoped ? {...library} : structuredClone(library);
    if (scoped) {
      for (const kind of new Set(works.map(([kind])=>kind))) {
        next[kind]=next[kind].map(item=>targets.has(idFor(kind,String(item.id))) ? structuredClone(item) : item);
      }
    }
    const receipt=root.NIJANAI.commit(next,structuredClone(plan),keys);
    return {next,works,scoped,receipt};
  }
  async function apply(plan, keys, reason = 'AI 改稿前', {session} = {}) {
    const {next,works,scoped,receipt}=preview(plan,keys);
    const draft=root.TAStudioDrafts?.onAdopt(plan,receipt);
    await commitWorks(next,works,{reason,historyRequired:true,recordChanges:true,draft,
      session:typeof session==='function'?session(next,receipt):session,
      scopes:scoped ? works.map(([kind,item])=>[kind,item.id]) : undefined});
    if(draft){delete plan.draftRevision;delete plan.draftSaveError;}
    if(receipt.guard)plan.guard=receipt.guard;
    for (const op of receipt.operations) plan.operations.find(row=>row.key===op.key).applied = true;
    return receipt;
  }
  async function restore(row, expected, choices) {
    if (!collections.has(row.kind) || row.value?.id !== row.id) throw new Error('请选择要保存的作品');
    const library=root.TAUI.state.lib;
    const current=root.TAStore.byId(library[row.kind],row.id);
    if (!current || !root.TAStore.sameId(current.id,row.id) || !same(current,expected)) throw conflict();
    const restored=row.kind==='regexScripts' ? {...structuredClone(row.value),id:current.id} : root.TAWorkRestore.restoreSnapshot(library,row.kind,row.value,current,choices,root.TAUI.state.replyReference);
    const next={...library,[row.kind]:library[row.kind].map(item=>item===current ? restored : item)};
    await commitWorks(next,[[row.kind,expected]],{reason:'回滚前',historyRequired:true,recordChanges:true,
      scopes:[[row.kind,row.id]],restore:{seq:row.seq,entity:row.entity}});
  }
  root.TAHistory = {tables,summary,append,importedRows,appendImported,list,inventory,overview,cleanupPlan,clean,diff,preview,apply,restore,commitWorks,
    snapshotSeq:after=>receipts.get(after),
    get:seq=>read(database().transaction('versions').objectStore('versions').get(seq)),
    save:(kind,item,label)=>{
      const snapshot=version(kind,item,'手动快照',label);
      return guardedWrite((tx,abort)=>{
        if (!root.TAStore.byId(root.TAUI.state.lib[kind],item.id)) {abort(conflict());return;}
        append(tx,[snapshot]);
      });
    }};
})(globalThis);
