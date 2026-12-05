/* A draft carries only the selected text. Its sources may later be revised or removed. */
(function(root){
  'use strict';
  const core=()=>root.TAWritingReferences;
  const id=value=>typeof value==='string' && value.trim().length>0 || Number.isSafeInteger(value);
  const filename=value=>typeof value==='string' && value.trim() && !/[\\/]/.test(value);
  const text=value=>typeof value==='string' && value.trim().length>0;
  function valid(list){
    if(!Array.isArray(list))return false;
    const ids=new Set();
    return list.every(row=>{
      if(!row || !id(row.id) || ids.has(String(row.id)) || !text(row.edition) || !filename(row.name) ||
         !['facts','style'].includes(row.use) || typeof row.note!=='string' || !Array.isArray(row.parts) ||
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
    return list.filter(row=>row.parts.length).map(({id,edition,name,use,note,parts})=>({id,edition,name,use,note,
      parts:parts.map(({key,label,text,subject})=>({key,label,text,...(subject?{subject}:{})}))}));
  }
  function request(list){
    return snapshot(list).map(row=>({file:row.name,use:row.use,note:row.note,
      excerpts:row.parts.map(p=>({location:p.label,text:p.text,...(p.subject?{subject:p.subject}:{})}))}));
  }
  function select(doc,keys,prior,brief){
    const roles=core().roleHints(doc,keys,brief || '');
    return {id:doc.id,edition:doc.edition,name:doc.name,use:prior?.use || 'facts',note:prior?.note || '',
      parts:core().select(doc,keys).map(p=>roles.has(p.key)?{...p,subject:roles.get(p.key)}:p)};
  }
  function frozen(plan){return plan.creationInput?.writingSelections || [];}
  function edited(state,plan){
    if(plan && state.writingDraftId===plan.id && state.writingDraftRevision===(plan.draftRevision??null)){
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
    if(state.writingDraftId!==plan.id){attach(state,plan);return true;}
    if(state.writingDraftRevision===(plan.draftRevision??null))return true;
    if(state.writingSelectionEdited && !root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan))){
      if(previous?.id!==plan.id || previous.draftRevision!==state.writingDraftRevision ||
          !root.TAStore.sameValue(frozen(previous),frozen(plan)))return false;
      attach(state,plan,true);return true;
    }
    attach(state,plan);return true;
  }
  root.TAWritingSourceSession={valid,snapshot,request,select,edited,attach,reconcile};
})(globalThis);
