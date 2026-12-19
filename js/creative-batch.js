/* Work delivery is separate from transport, model output normalization and library adoption. */
(function(root){
  'use strict';
  const isWork=kind=>kind==='character' || kind==='world';
  // Only errors attributable to this module are safe to continue past.
  // Unclassified connection/configuration failures must not bill another request.
  const moduleErrors=new Set(['invalid-output','invalid-result','incomplete-output','invalid-work','model-error','empty-output','safety-blocked','input-too-large']);
  function moduleFailure(error){
    return error.name!=='AbortError' && error.name!=='TimeoutError' && !error.interrupted &&
      !(error.httpStatus>=400 || error.status>=400) && moduleErrors.has(error.code);
  }
  async function run({modules,contextFor,request,deliver,active,settle}){
    const remaining=new Set(modules),issues=[],delivered=[];
    let previousWorkReceipt,fatal;
    function issue(kind,reason,recordId){
      const row={kind,reason,...(recordId!=null?{recordId}:{})};
      issues.push(row);
      if(active())settle?.(kind,row);
    }
    function failed(kind,error,recordId){
      if(error.name!=='AbortError' && error.code!=='cancelled')issue(kind,error.message,error.recordId ?? recordId);
      if(!moduleFailure(error))fatal=error;
    }
    async function publish(kind,result,context,sourceKey,recordId,peerKeys){
      try{
        await deliver(kind,result,context,sourceKey,recordId,peerKeys);
      }catch(error){
        failed(kind,error,recordId);
        return false;
      }
      if(!active())return false;
      delivered.push(kind);
      settle?.(kind,null);
      return true;
    }
    for(const kind of modules){
      if(fatal || !active())break;
      if(!remaining.has(kind))continue;
      remaining.delete(kind);
      const context=contextFor(kind), offered=[kind,...Array.from(remaining).filter(isWork)];
      let response;
      try{response=await request(kind,context,offered);}
      catch(error){
        failed(kind,error);
        if(fatal)break;
        continue;
      }
      if(!active())break;
      if(!isWork(kind)){
        await publish(kind,response,context);
        continue;
      }
      // A service may provide both requested works in its first response.
      const handled=offered.filter(item=>item===kind || response.present.includes(item));
      const origin=root.TAWorkOutcomes.recordKey({id:response.recordId,sourceKey:response.sourceKey});
      for(const item of handled){
        if(fatal || !active())break;
        remaining.delete(item);
        const result=response.results[item];
        if(!result){issue(item,response.errors[item],response.recordId);continue;}
        const peerKeys=previousWorkReceipt && previousWorkReceipt!==origin ? [previousWorkReceipt] : [];
        if(await publish(item,result,item===kind?context:contextFor(item),response.sourceKey,response.recordId,peerKeys))
          previousWorkReceipt=origin;
      }
    }
    if(fatal && !delivered.length)throw Object.assign(fatal,{issues});
    return {delivered,issues};
  }
  // Only the local continuation record needs these identities. Keep them out
  // of the request body and never attach an unrelated batch or reference card.
  function companionDrafts(plans,context){
    const stamps={};
    for(const plan of plans){
      const kind=plan.task.slice(7);
      if(!isWork(kind) || !(context.created?.[kind] ?? context.previousDrafts?.[kind]))continue;
      const work=plan.operations.find(op=>op.kind==='add');
      stamps[kind]={id:plan.id,workId:work?.value.id,revision:plan.draftRevision ?? null};
    }
    return stamps;
  }
  function companionsChanged(plans,{context,creationInput}){
    const stamps=creationInput?.companionDrafts,store=root.TAStore;
    for(const kind of ['character','world']){
      const stamp=stamps?.[kind],sent=context.created?.[kind] ?? context.previousDrafts?.[kind];
      // Older records have no receipt. A projected library reference has an
      // ID, whereas a same-batch draft was sent without its local identity.
      if(!stamp && (stamps || !sent || sent.id!=null || sent.scope))continue;
      const peers=plans.filter(p=>p.task==='create:'+kind);
      if(peers.length!==1)return true;
      const plan=peers[0],work=plan.operations.find(op=>op.kind==='add');
      if(stamp && (!store.sameId(stamp.id,plan.id) || !store.sameId(stamp.workId,work?.value.id) ||
          stamp.revision!==(plan.draftRevision ?? null)))return true;
      if(!store.sameValue(root.NIJANCreation.draftResult(plan)[kind],sent))return true;
    }
    return false;
  }
  function usesPeerLink(kind,context,inputs){
    const stamps=inputs?.companionDrafts,source=context.quickSource,store=root.TAStore;
    if(kind==='quick' && source)return !stamps || store.sameId(stamps.character?.workId,source.characterId) ||
      store.sameId(stamps.world?.workId,source.bookId);
    return ['group','script','graph'].includes(kind) && (!stamps ||
      !!store.byId(context.availableCharacters,stamps.character?.workId));
  }
  function plan(virtual,kind,result,context,{previous,batchId,inputs,sourceKey,recordId,peerKeys,separate=false}){
    // A displaced cast member may be gone or have the same ID as a new one.
    // Preserve the checked reply for reading without creating live links.
    if(separate && usesPeerLink(kind,context,inputs)){
      const task='create:'+kind;
      return {id:root.TAStore.uid('proposal'),task,batchId,creationInput:inputs,operations:[],readOnlyContinuation:true,
        result:root.NIJANAI.validate(task,result,context),createdAt:new Date().toISOString()};
    }
    const pending=previous?.operations.some(op=>!op.applied && !op.rejected);
    const unchanged=()=>Object.assign(Error('没有实际变化，保留当前样稿。'),{code:'invalid-result'});
    // An empty preset field is not permission to erase a pending manual edit.
    // Filter the incoming patch before merging, so inherited fields cannot turn
    // an entirely blank reply into an apparently successful revision.
    if(pending && kind==='sections'){
      const fields=Object.entries(result.sections).filter(([,value])=>typeof value!=='string' || value.trim());
      if(!fields.length)throw unchanged();
      result={...result,sections:Object.fromEntries(fields)};
    }
    const merged=root.NIJANCreation.mergeResult(previous && root.NIJANCreation.draftResult(previous),result);
    root.NIJANCreation.withdraw(virtual,previous);
    try{
      const proposal=root.NIJANAI.proposal(virtual,'create:'+kind,merged,context);
      if(pending && !proposal.operations.some(op=>kind!=='sections' || !op.path.length || Object.hasOwn(result.sections,op.field)))
        throw unchanged();
      proposal.result=merged;
      root.NIJANCreation.preserveIds(proposal,previous);
      // Deliveries, retries and recovered replies all cross this same boundary.
      if(isWork(kind))root.TAWritingSourceSession?.restorePins?.(proposal,inputs,context);
      proposal.batchId=batchId;
      proposal.creationInput=inputs;
      proposal.draftRevision=previous?.draftRevision ?? null;
      if(isWork(kind) && sourceKey){
        proposal.sourceKey=sourceKey;
        const collection=kind==='character'?'characters':'worldBooks';
        const value=proposal.operations.find(op=>op.kind==='add' && op.path[0]===collection)?.value;
        const earlier=previous?.operations.find(op=>op.kind==='add' && op.path[0]===collection)?.value;
        if(value)root.TAWorkOutcomes.stamp(value,earlier,recordId,sourceKey,peerKeys);
      }
      if(proposal.operations.length)root.NIJANAI.commit(virtual,structuredClone(proposal));
      return proposal;
    }catch(error){
      // A failed revision must leave the previous draft visible to later modules.
      if(previous?.operations.some(op=>!op.applied))root.NIJANAI.commit(virtual,structuredClone(previous));
      throw error;
    }
  }
  root.TACreativeBatch={run,plan,isWork,companionDrafts,companionsChanged};
})(globalThis);
