/* A draft carries only the selected text. Its sources may later be revised or removed. */
(function(root){
  'use strict';
  const core=()=>root.TAWritingReferences;
  const id=value=>typeof value==='string' && value.trim().length>0 || Number.isSafeInteger(value);
  const same=(a,b)=>root.TAStore?.sameId?.(a,b) ?? (id(a) && id(b) && String(a)===String(b));
  const filename=value=>typeof value==='string' && value.trim() && !/[\\/]/.test(value);
  const text=value=>typeof value==='string' && value.trim().length>0;
  function valid(list){
    if(!Array.isArray(list))return false;
    const ids=new Set();
    return list.every(row=>{
      if(!row || !id(row.id) || ids.has(String(row.id)) || !text(row.edition) || !filename(row.name) ||
         !['facts','style'].includes(row.use) || typeof row.note!=='string' || !Array.isArray(row.parts) ||
         (row.anchor!==undefined && typeof row.anchor!=='boolean') ||
         row.parts.length>core().limits.parts)return false;
      ids.add(String(row.id));
      const seen=new Set();
      return row.parts.every(p=>{
        if(!p || !text(p.key) || seen.has(p.key) || !text(p.label) || typeof p.text!=='string' ||
           (p.subject!==undefined && !['female_lead','male_lead'].includes(p.subject)))return false;
        seen.add(p.key);return true;
      });
    });
  }
  function snapshot(list=[]){
    if(!valid(list))throw Error('writing.invalidSelection');
    return list.filter(row=>row.parts.length).map(({id,edition,name,use,note,anchor,parts})=>({id,edition,name,use,note,
      ...(anchor===true?{anchor:true}:{}),
      parts:parts.map(({key,label,text,subject})=>({key,label,text,...(subject?{subject}:{})}))}));
  }
  function request(list){
    return snapshot(list).map(row=>({file:row.name,use:row.use,note:row.note,
      ...(row.anchor===true?{priority:'anchor'}:{}),
      excerpts:row.parts.map(p=>({location:p.label,text:p.text,...(p.subject?{subject:p.subject}:{})}))}));
  }
  function select(doc,keys,prior,brief,matched){
    const roles=core().roleHints(doc,keys,brief || '');
    // Ownership was confirmed when the passage was chosen. A later instruction
    // may omit the role, but must not detach or reassign that passage.
    if(same(doc.id,prior?.id) && prior?.parts?.some(p=>p.subject)){
      const confirmed=matched ?? (doc.edition===prior.edition && core().matchesSelection(doc,prior.parts)
        ? new Map(prior.parts.map(p=>[p.key,p])) : core().matchingParts(doc,prior.parts));
      for(const [key,part] of confirmed)if(part.subject)roles.set(key,part.subject);
    }
    return {id:doc.id,edition:doc.edition,name:doc.name,use:prior?.use || (doc.category==='style'?'style':'facts'),note:prior?.note || '',
      ...(prior?.anchor===true?{anchor:true}:{}),
      parts:core().select(doc,keys).map(p=>roles.has(p.key)?{...p,subject:roles.get(p.key)}:p)};
  }
  function reselect(doc,prior,brief){
    const matched=core().matchingParts(doc,prior.parts);
    return select(doc,[...matched.keys()],prior,brief,matched);
  }
  // File imports and in-app edits use the same optimistic update. An imported
  // backup might reuse an edition token, so compare the entire previous row.
  function updateDocuments(documents,changes){
    const store=root.TAStore,next=documents.slice(),changed=[];
    for(const {prior,doc,category} of changes){
      const live=prior && store.byId(next,prior.id);
      if(prior && (!live || !store.sameValue(live,{...prior,id:live.id})))throw Error('writing.stale');
      const row={...live,...doc,id:live?.id ?? store.uid('source'),edition:store.uid('edition')};
      const normalized=core().categoryOf(category);
      if(normalized)row.category=normalized;else delete row.category;
      if(!core().valid(row))throw Error('writing.invalidSelection');
      if(live)next[next.indexOf(live)]=row;
      else next.push(row);
      changed.push(row);
    }
    const scopes=changes.every(p=>p.prior)?changed.map(row=>['writingReferences',row.id]):undefined;
    return {next,changed,scopes};
  }
  function frozen(plan){return plan.creationInput?.writingSelections || [];}
  function edited(state,plan){
    if(plan && same(state.writingDraftId,plan.id) && state.writingDraftRevision===(plan.draftRevision??null)){
      state.writingSelectionEdited=!root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan));
    }
  }
  function attach(state,plan,keepWindow=false){
    state.writingDraftId=plan.id;
    state.writingDraftRevision=plan.draftRevision??null;
    if(keepWindow)edited(state,plan);
    else{state.writingSelections=snapshot(frozen(plan));state.writingSelectionEdited=false;}
  }
  // Return false only when adopting a newer revision would discard an author's pending choices.
  function reconcile(state,plan,previous){
    if(!same(state.writingDraftId,plan.id)){attach(state,plan);return true;}
    if(state.writingDraftRevision===(plan.draftRevision??null))return true;
    if(state.writingSelectionEdited && !root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan))){
      if(!same(previous?.id,plan.id) || previous.draftRevision!==state.writingDraftRevision ||
          !root.TAStore.sameValue(frozen(previous),frozen(plan)))return false;
      attach(state,plan,true);return true;
    }
    attach(state,plan);return true;
  }
  root.TAWritingSourceSession={valid,snapshot,request,select,reselect,updateDocuments,edited,attach,reconcile};
})(globalThis);
