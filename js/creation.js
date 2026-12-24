/* Creation inputs and pending-draft revisions. These helpers never write storage. */
(function (root) {
  "use strict";
  const copy = (value) => root.NIJANAI.copy(value);
  const pathKey = (op) => JSON.stringify(op.path);
  const at = (lib, path) => path.reduce((value, key) => value?.[key], lib);
  function modulesForDraft(plan, plans) {
    const requested=plan.creationInput?.modules;
    if(Array.isArray(requested))return requested.slice();
    // Older drafts only captured the brief and sources. Recover the modules
    // actually present in this batch, in the same order as the creation UI.
    const present=new Set([plan.task]);
    for(const other of plans)if(root.TAStore.sameId(other?.batchId,plan.batchId))present.add(other.task);
    return Object.keys(root.NIJANAI.MODULES).filter(kind=>present.has('create:'+kind));
  }
  function selectedIdeas(ideas) {
    return (ideas || [])
      .filter(
        (idea) =>
          idea.accepted === true &&
          typeof idea.text === "string" &&
          idea.text.trim(),
      )
      .map((idea) => idea.text);
  }
  function context(state, options = {}) {
    return {
      brief: state.brief,
      modules: copy(state.modules || []),
      answers: copy((state.answers || []).filter(item => typeof item.answer === 'string' && item.answer.trim())),
      ideas: selectedIdeas(state.ideas),
      ...(state.writingSelections?.some(row=>row.parts.length) ? {writingReferences:root.TAWritingSourceSession.request(state.writingSelections)} : {}),
      history: copy(
        (state.creationHistory || []).map(({ role, text }) => ({ role, text })),
      ),
      instruction: options.instruction || "",
      previousDrafts: copy(options.previousDrafts || {}),
      currentDraft: copy(options.currentDraft || null),
      created: copy(options.created || {}),
      reference: copy(options.reference || {}),
      ...(options.availableCharacters ? {availableCharacters:copy(options.availableCharacters)} : {}),
    };
  }
  function mergeResult(previous, next) {
    if (!previous) return copy(next);
    const result = copy(next);
    Object.keys(result).forEach((module) => {
      result[module] = Object.assign(
        {},
        copy(previous[module] || {}),
        result[module],
      );
      for (const field of ["entries", "blocks", "replies"]) {
        if (
          !Array.isArray(result[module][field]) ||
          !Array.isArray(previous[module]?.[field])
        )
          continue;
        const id =
          field === "entries"
            ? "comment"
            : field === "blocks"
              ? "name"
              : "label";
        result[module][field] = result[module][field].map((item) => {
          const matches = previous[module][field].filter(
            (old) => old[id] === item[id],
          );
          return matches.length === 1
            ? Object.assign({}, copy(matches[0]), item)
            : item;
        });
      }
    });
    return result;
  }
  function picked(row,keys){
    return Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,copy(row[k])]));
  }
  const entryFields=()=>[...Object.keys(root.NIJANAI.ENTRY_FIELDS),'constant','enabled','position','depth','order','selective'];
  const titleKey=entry=>(entry.comment ?? '').trim().toLowerCase();
  const stale='样稿已变化，请重新提出修改要求。';
  const unlockFirst='请先解锁要修改的栏位或条目。';
  function isLocked(plan,key){
    return plan.task==='create:character'
      ? !!plan.lockedFields?.includes(key)
      : !!plan.lockedEntryIds?.some(id=>root.TAStore.sameId(id,key));
  }
  // A title match helps preserve identity, but is never permission to change a
  // locked row. Reinsert the complete originals in their previous slots, even
  // when the reply omitted or reordered them, or shortened the book.
  function restoreLocked(plan,previous,op,old){
    if(plan.task==='create:character' && previous.lockedFields?.length){
      plan.lockedFields=previous.lockedFields.slice();
      for(const key of plan.lockedFields){
        if(!Object.hasOwn(root.NIJANAI.CARD_FIELDS,key))throw Error(stale);
        if(Object.hasOwn(old.value,key))op.value[key]=copy(old.value[key]);
        else delete op.value[key];
      }
      if(isLocked(plan,'name'))op.label=old.label;
    }else if(plan.task==='create:world' && previous.lockedEntryIds?.length){
      plan.lockedEntryIds=previous.lockedEntryIds.slice();
      const idKey=root.TAStore.idKey,locked=new Set(plan.lockedEntryIds.map(idKey));
      const prior=old.value.entries,names=new Set(),known=new Map();
      for(const entry of prior){
        if(locked.has(idKey(entry.id)))names.add(titleKey(entry));
        else known.set(idKey(entry.id),titleKey(entry));
      }
      const revised=op.value.entries.filter(entry=>{
        const id=idKey(entry.id),name=titleKey(entry);
        return !locked.has(id) && (!names.has(name) || known.get(id)===name);
      });
      const entries=[];
      let cursor=0;
      for(const entry of prior){
        if(locked.has(idKey(entry.id)))entries.push(copy(entry));
        else if(cursor<revised.length)entries.push(revised[cursor++]);
      }
      op.value.entries=entries.concat(revised.slice(cursor));
    }else return;
    // Future requests and the editable form must see the retained values too.
    plan.result=draftResult({...plan,result:undefined});
  }
  function preserveIds(plan, previous) {
    if (!previous) return plan;
    const reused = new Set(),
      ids = new Map();
    plan.operations
      .filter((op) => op.kind === "add")
      .forEach((op) => {
        const candidates = previous.operations.filter(
          (old) =>
            old.kind === "add" &&
            pathKey(old) === pathKey(op) &&
            !reused.has(old.key),
        );
        const peers = plan.operations.filter(
          (row) => row.kind === "add" && pathKey(row) === pathKey(op),
        );
        const identity = (value) =>
          value.label || value.title || value.name || value.scriptName;
        const exact = candidates.filter(
          (old) =>
            identity(old.value) && identity(old.value) === identity(op.value),
        );
        const old =
          exact.length === 1
            ? exact[0]
            : peers.length === 1 && candidates.length === 1
              ? candidates[0]
              : null;
        if (!old) return;
        reused.add(old.key);
        ids.set(op.value.id, old.value.id);
        op.value.id = old.value.id;
        for (const [field, label] of [
          ["entries", "comment"],
          ["blocks", "name"],
          ["replies", "label"],
        ]) {
          const incoming=op.value[field] || [],prior=old.value[field] || [];
          const byName=new Map(),used=new Set(),unmatched=[];
          for(const row of prior){
            if(!byName.has(row[label]))byName.set(row[label],[]);
            byName.get(row[label]).push(row);
          }
          for(const item of incoming){
            const match=byName.get(item[label])?.shift();
            if(match?.id!=null){item.id=match.id;used.add(match);}
            else unmatched.push(item);
          }
          // A single renamed row can retain its identity after the named matches.
          const locked=field==='entries' && new Set(previous.lockedEntryIds?.map(root.TAStore.idKey));
          const available=prior.filter(row=>!used.has(row) && !(locked && locked.has(root.TAStore.idKey(row.id))));
          if(unmatched.length===1 && available.length===1 && available[0].id!=null)unmatched[0].id=available[0].id;
        }
        if(op.path[0]==='characters'){
          op.value={...copy(old.value),...picked(op.value,Object.keys(root.NIJANAI.CARD_FIELDS)),updatedAt:op.value.updatedAt};
        }else if(op.path[0]==='worldBooks'){
          const originals=new Map(old.value.entries.map(e=>[root.TAStore.idKey(e.id),e])),keys=entryFields();
          const entries=op.value.entries.map(e=>{
            const prior=originals.get(root.TAStore.idKey(e.id));
            return prior?{...copy(prior),...picked(e,keys)}:e;
          });
          op.value={...copy(old.value),name:op.value.name,entries};
        }
        restoreLocked(plan,previous,op,old);
      });
    plan.operations
      .filter((op) => op.path[0] === "graph" && op.path[1] === "edges")
      .forEach((op) => {
        op.value.from = ids.get(op.value.from) ?? op.value.from;
        op.value.to = ids.get(op.value.to) ?? op.value.to;
      });
    return plan;
  }
  function withdraw(virtual, plan) {
    if (!plan) return;
    // Only call on the private virtual library used during generation.
    plan.operations
      .filter((op) => !op.applied)
      .slice()
      .reverse()
      .forEach((op) => {
        const collection = at(virtual, op.path);
        if (op.kind === "add") {
          const index = collection.findIndex((item) => root.TAStore.sameId(item.id,op.value.id));
          if (index >= 0) collection.splice(index, 1);
        } else {
          const owner = op.id!=null
            ? root.TAStore.byId(collection,op.id)
            : collection;
          const dest = op.entryId!=null
            ? root.TAStore.byId(owner?.entries,op.entryId)
            : owner;
          if (dest) {
            if (op.before === undefined) delete dest[op.field];
            else dest[op.field] = copy(op.before);
          }
        }
      });
  }
  function refinePlan(virtual, plan, result, context, inputs=plan.creationInput) {
    const AI = root.NIJANAI,
      module = plan.task.slice(7);
    if (
      !["character", "world"].includes(module) ||
      plan.operations.some((op) => op.applied)
    )
      throw new Error("只能在这里调整尚未应用的角色卡或世界书样稿。");
    const source = plan.operations.find(
      (op) =>
        op.kind === "add" &&
        op.path[0] === (module === "character" ? "characters" : "worldBooks"),
    );
    if (!source) throw new Error("没有找到可调整的样稿。");
    const changes = AI.proposal(virtual, "edit", result, context);
    if(inputs?.writingSelections?.length){
      root.TAWritingSourceSession.restoreEdits(changes.operations,inputs);
      changes.operations=changes.operations.filter(op=>!AI.same(op.before,op.after));
    }
    const omissions=changes.omitted?.length ? {omitted:changes.omitted} : {};
    if (!changes.operations.length) return { plan: copy(plan), count: 0, ...omissions };
    if(changes.operations.some(op=>isLocked(plan,module==='character'?op.field:op.entryId)))throw Error(unlockFirst);
    AI.commit(virtual, changes);
    const updated = root.TAStore.byId(at(virtual, source.path),source.value.id),
      next = copy(plan);
    next.operations.find((op) => op.key === source.key).value = copy(updated);
    next.result=draftResult({...next,result:undefined});
    next.draftDiff = copy(changes.operations);
    next.request = context.instruction;
    return { plan: next, count: changes.operations.length, ...omissions };
  }
  // Older restored drafts can contain a materialized work in place of model output.
  // Keep IDs and opaque metadata on the operation, outside editable/request data.
  function draftResult(plan){
    const kind=plan.task.slice(7);
    if(kind==='regex' && !plan.result?.regex){
      const stored=plan.operations.find(op=>op.kind==='add' && op.path[0]==='regexScripts')?.value;
      if(stored)return {regex:picked(stored,['scriptName','findRegex','replaceString'])};
    }
    if(kind!=='world' && kind!=='character')return copy(plan.result);
    const source=plan.result?.[kind] ?? plan.operations.find(op=>op.kind==='add')?.value;
    if(!source)return copy(plan.result);
    if(kind==='character')return {character:picked(source,Object.keys(root.NIJANAI.CARD_FIELDS))};
    const keys=entryFields();
    return {world:{name:source.name,entries:source.entries.map(e=>picked(e,keys))}};
  }
  const fixed = plan => !!plan.locked || plan.operations.some(op=>op.applied);
  function relayVersion(plan){
    return picked(plan,['result','operations','request','sourceKey','writingReport','draftDiff','pinWarnings']);
  }
  function keepDraft(first,polished){
    if(first.task!==polished.task || !root.TAStore.sameId(first.batchId,polished.batchId) ||
        fixed(first) || fixed(polished))throw Error(stale);
    // Only the version-specific content is copied. Reference snapshots,
    // shelf revisions and adoption identity belong to the single visible draft.
    polished.id=first.id;
    if(first.scope!==undefined)polished.scope=first.scope;
    polished.relay={selected:'polished',other:relayVersion(first)};
    return polished;
  }
  function selectVersion(plan,version){
    if(fixed(plan) || !plan.relay?.other || !['draft','polished'].includes(version) ||
        version===plan.relay.selected)throw Error(stale);
    const next={...plan};
    for(const key of Object.keys(relayVersion(plan)))delete next[key];
    Object.assign(next,copy(plan.relay.other));
    next.relay={selected:version,other:relayVersion(plan)};
    if(['create:character','create:world'].includes(plan.task)){
      const old=plan.operations[0].value,value=next.operations[0].value;
      value.id=old.id;
      // Either choice accounts for both replies. Preserve the author's
      // current locks if they were changed while comparing editions.
      if(old.creationRecordKeys)value.creationRecordKeys=[...old.creationRecordKeys];
      if(old.creationPeerKeys)value.creationPeerKeys=[...old.creationPeerKeys];
      if(plan.lockedFields?.length || plan.lockedEntryIds?.length)restoreLocked(next,plan,next.operations[0],plan.operations[0]);
      if(plan.task==='create:world')for(const row of value.entries){
        const live=root.TAStore.byId(old.entries,row.id);
        if(live?.locked===false && row.locked===true)row.locked=false;
      }
    }
    return next;
  }
  function changeDraft(plan,action){
    if(action.version)return selectVersion(plan,action.version);
    if(fixed(plan))throw Error(stale);
    const next={...plan},store=root.TAStore;
    if(plan.task==='create:character'){
      const field=action.field;
      if(!Object.hasOwn(root.NIJANAI.CARD_FIELDS,field))throw Error(stale);
      next.lockedFields=isLocked(plan,field)?plan.lockedFields.filter(key=>key!==field):[...(plan.lockedFields || []),field];
    }else if(plan.task==='create:world'){
      const op=plan.operations.find(item=>item.kind==='add'),entries=op.value.entries;
      const entry=store.byId(entries,action.entryId);
      if(!entry)throw Error(stale);
      const locked=isLocked(plan,entry.id);
      if(action.remove){
        if(locked)throw Error(unlockFirst);
        if(entries.length===1)throw Error('新世界书需要书名和有效条目。');
        const value={...op.value,entries:entries.filter(item=>!store.sameId(item.id,entry.id))};
        next.operations=plan.operations.map(item=>item===op?{...op,value}:item);
        next.result=draftResult({...next,result:undefined});
        delete next.draftDiff;
      }else{
        next.lockedEntryIds=locked?plan.lockedEntryIds.filter(id=>!store.sameId(id,entry.id)):[...(plan.lockedEntryIds || []),entry.id];
        // An inserted passage can also carry a durable library lock.
        if(locked && entry.locked===true){
          const value={...op.value,entries:entries.map(row=>row===entry?{...row,locked:false}:row)};
          next.operations=plan.operations.map(item=>item===op?{...op,value}:item);
        }
      }
    }else throw Error(stale);
    return next;
  }
  function appendWorld(lib,plan,result,{recordId,sourceKey,inputs=plan.creationInput,context}={}){
    if(plan.task!=='create:world' || fixed(plan))throw Error(stale);
    // Validate the entire reply before changing the pending draft. In particular
    // a model cannot supply its own IDs, extensions or a replacement book name.
    const additions=root.NIJANAI.proposal(lib,plan.task,result).operations[0].value.entries;
    const next=copy(plan),op=next.operations.find(item=>item.kind==='add'),book=op.value;
    const titles=new Set(book.entries.map(titleKey));
    const before=book.entries.length;
    for(const [index,entry] of additions.entries()){
      const key=titleKey(entry);
      if(titles.has(key))continue;
      titles.add(key);
      if(result.world.entries[index].order===undefined)entry.order=Math.max(0,100-book.entries.length);
      book.entries.push(entry);
    }
    // Existing rows are evidence for deduplication only, including unlocked
    // manual edits. Never expand an old marker again when appending.
    if(inputs?.writingSelections?.length)root.TAWritingSourceSession.restorePins(next,inputs,context,before);
    if(book.entries.length===before)throw Error('返回的条目均与现有标题重复。');
    if(sourceKey){
      next.sourceKey=sourceKey;
      const earlier=plan.operations.find(item=>item.kind==='add').value;
      root.TAWorkOutcomes.stamp(book,earlier,recordId,sourceKey);
      if(Array.isArray(earlier.creationRecordKeys)){
        book.creationRecordKeys=[...new Set([...earlier.creationRecordKeys,...(book.creationRecordKeys || [])])];
      }
    }
    next.result=draftResult({...next,result:undefined});
    delete next.draftDiff;
    return next;
  }
  function modulesToRun(selected,plans,only){
    const fixedKinds=new Set(plans.filter(fixed).map(p=>p.task.slice(7)));
    return Object.keys(root.NIJANAI.MODULES).filter(k=>(only ? k===only : selected.includes(k)) && !fixedKinds.has(k));
  }
  function stageDrafts(lib,plans,modules){
    const virtual=copy(lib),previousDrafts={},created={};
    for(const plan of plans){
      const kind=plan.task.slice(7),pending=plan.operations.filter(op=>!op.applied);
      if(pending.length)root.NIJANAI.commit(virtual,copy(plan),pending.map(op=>op.key));
      previousDrafts[kind]=draftResult(plan)[kind];
      if(!modules.includes(kind))created[kind]=previousDrafts[kind];
    }
    return {virtual,previousDrafts,created};
  }

  // Update only authored input fields. The stored rows carry additional identities,
  // references, timestamps and format metadata that are absent from model output.
  function mergeEdits(stored,fresh,before,after){
    if(typeof after==='string'){after={label:after};}
    if(typeof before==='string'){before={label:before};}
    const updated=copy(stored);
    for(const key of Object.keys(after)){
      if(!root.NIJANAI.same(before?.[key],after[key]))updated[key]=copy(fresh[key]);
    }
    return updated;
  }
  const nestedRows={world:'entries',prompt:'blocks',quick:'replies',group:'members',chat:'messages',script:'beats'};
  function editDraft(lib,plan,result,entryOrder){
    if(!plan.task.startsWith('create:') || plan.operations.some(op=>op.applied))throw Error('样稿已变化，请重新提出修改要求。');
    const kind=plan.task.slice(7),before=draftResult(plan)[kind],body=result[kind];
    const generated=root.NIJANAI.proposal(lib,plan.task,result,{availableCharacters:lib.characters});
    const next=copy(plan),indices=new Map(),nodeIds=new Map();
    next.result=copy(result);
    next.operations=generated.operations.map(op=>{
      const path=pathKey(op),index=indices.get(path) ?? 0;
      indices.set(path,index+1);
      const old=plan.operations.filter(p=>pathKey(p)===path && p.kind===op.kind && p.field===op.field)[op.kind==='set'?0:index];
      if(!old)return op;
      if(op.kind==='set')return {...copy(old),after:op.after,rejected:false};
      if(kind==='status')return {...copy(old),label:op.label,value:{...old.value,...op.value,id:old.value.id},rejected:false};
      const list=op.path[1],source=list?body[list][index]:body,prior=list?before[list][index]:before;
      const value=mergeEdits(old.value,op.value,prior,source);
      if(kind==='graph'){
        if(list==='nodes')nodeIds.set(op.value.id,old.value.id);
        else {value.from=nodeIds.get(op.value.from);value.to=nodeIds.get(op.value.to);}
      }
      const nested=nestedRows[kind];
      if(nested){
        value[nested]=source[nested].map((row,i)=>{
          const origin=kind==='world' && entryOrder ? entryOrder[i] : i;
          return origin==null || !old.value[nested][origin] ? copy(op.value[nested][i])
            : mergeEdits(old.value[nested][origin],op.value[nested][i],prior[nested][origin],row);
        });
      }
      if(kind==='character' && plan.lockedFields?.some(key=>!root.NIJANAI.same(old.value[key],value[key])))throw Error(unlockFirst);
      if(kind==='world' && plan.lockedEntryIds?.some(id=>!root.NIJANAI.same(
        root.TAStore.byId(old.value.entries,id),root.TAStore.byId(value.entries,id))))throw Error(unlockFirst);
      return {...copy(old),label:op.label,value,rejected:false};
    });
    delete next.draftDiff;
    return next;
  }
  root.NIJANCreation = {
    fixed,modulesToRun,stageDrafts,editDraft,draftResult,isLocked,changeDraft,appendWorld,keepDraft,
    selectedIdeas,
    context,
    mergeResult,
    preserveIds,
    modulesForDraft,
    withdraw,
    refinePlan,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
