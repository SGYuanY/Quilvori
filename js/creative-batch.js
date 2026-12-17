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
  async function run({modules,contextFor,request,deliver,active}){
    const remaining=new Set(modules),issues=[],delivered=[];
    let previousWorkReceipt,fatal;
    const issue=(kind,reason,recordId)=>issues.push({kind,reason,...(recordId!=null?{recordId}:{})});
    function failed(kind,error,recordId){
      issue(kind,error.message,error.recordId ?? recordId);
      if(!moduleFailure(error))fatal=error;
    }
    async function publish(kind,result,context,sourceKey,recordId,peerKeys){
      try{
        await deliver(kind,result,context,sourceKey,recordId,peerKeys);
        delivered.push(kind);
        return true;
      }catch(error){
        failed(kind,error,recordId);
        return false;
      }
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
  function plan(virtual,kind,result,context,{previous,batchId,inputs,sourceKey,recordId,peerKeys}){
    const merged=root.NIJANCreation.mergeResult(previous && root.NIJANCreation.draftResult(previous),result);
    root.NIJANCreation.withdraw(virtual,previous);
    try{
      const proposal=root.NIJANAI.proposal(virtual,'create:'+kind,merged,context);
      proposal.result=merged;
      root.NIJANCreation.preserveIds(proposal,previous);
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
  root.TACreativeBatch={run,plan,isWork};
})(globalThis);
