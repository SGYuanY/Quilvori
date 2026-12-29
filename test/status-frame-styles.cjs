'use strict';

module.exports = function statusFrameStyles(api) {
  let reduced='no-preference', frameSession=null, frameTargetId=null;
  let sample=null, lastError=null, state='initial', attempts=0;
  const diagnostics=()=>({attempts,reduced,state,frameSession,frameTargetId,sample,lastError});
  const emulate=async session=>api.sendCommand('Emulation.setEmulatedMedia',{
    features:[{name:'prefers-reduced-motion',value:reduced}],
  },session);
  function record(error){
    lastError={message:String(error.message ?? error),stack:error.stack,state,frameSession,frameTargetId};
  }
  async function detachFrame() {
    if (!frameSession) return;
    const old=frameSession; frameSession=null; frameTargetId=null;
    await api.sendCommand('Target.detachFromTarget',{sessionId:old}).catch(()=>{});
  }
  async function media(value) {
    reduced=value;
    await emulate();
    if(frameSession)try{await emulate(frameSession);}catch(error){record(error);await detachFrame();}
  }
  // Inspect actual computed CSS through DevTools, including out-of-process sandboxed frames.
  // Keep any OOPIF session attached across polls so emulated media stays active while animations tick.
  async function read(selector,retry) {
    attempts++;
    state='main document';
    const {root}=await api.sendCommand('DOM.getDocument');
    const frame=await api.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector});
    if(!frame.nodeId)throw Error('Frame not mounted: '+selector);
    const {node}=await api.sendCommand('DOM.describeNode',{nodeId:frame.nodeId,depth:1,pierce:true});
    let session,doc;
    if(node.contentDocument){
      state='in-process document';
      await detachFrame();
      if(retry)await emulate();
      const pushed=await api.sendCommand('DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[node.contentDocument.backendNodeId]});
      doc=pushed.nodeIds[0];
    }else{
      state='locate '+node.frameId;
      const {targetInfos}=await api.sendCommand('Target.getTargets');
      const target=targetInfos.find(t=>t.type==='iframe' && t.targetId===node.frameId);
      if(!target)throw Error('Frame target not ready');
      if(frameTargetId!==target.targetId){
        state='attach '+node.frameId;
        await detachFrame();
        frameSession=(await api.sendCommand('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
        frameTargetId=target.targetId;
        await emulate(frameSession);
        await api.sendCommand('DOM.enable',{},frameSession);
        await api.sendCommand('CSS.enable',{},frameSession);
      }else if(retry)await emulate(frameSession);
      session=frameSession;
      state='OOPIF document';
      doc=(await api.sendCommand('DOM.getDocument',{},session)).root.nodeId;
    }
    if(!doc)throw Error('Document was replaced');
    if(!session){await api.sendCommand('DOM.enable');await api.sendCommand('CSS.enable');}
    async function computed(selector){
      state='computed '+selector;
      const {nodeId}=await api.sendCommand('DOM.querySelector',{nodeId:doc,selector},session);
      if(!nodeId)throw Error('Frame node missing: '+selector);
      const [{computedStyle},{cssKeyframesRules=[],matchedCSSRules=[]}]=await Promise.all([
        api.sendCommand('CSS.getComputedStyleForNode',{nodeId},session),
        api.sendCommand('CSS.getMatchedStylesForNode',{nodeId},session),
      ]);
      return {
        nodeId,
        matchedCSSRules:matchedCSSRules.map(({rule})=>({
          selector:rule.selectorList?.text,
          media:rule.media?.map(m=>m.text),
          animation:rule.style?.cssProperties?.filter(p=>p.name.startsWith('animation')).map(p=>[p.name,p.value]),
        })),
        style:Object.fromEntries(computedStyle.map(({name,value})=>[name,value])),
        keyframes:cssKeyframesRules.map(rule=>({
          name:rule.animationName?.text,
          steps:(rule.keyframes || []).map(frame=>frame.keyText?.text),
          css:(rule.keyframes || []).map(frame=>frame.style?.cssText || ''),
        })),
      };
    }
    const status=await computed('.qv-status'),body=await computed('body');
    statusNode=status.nodeId;
    state='sampled';
    return sample={
      name:status.style['animation-name'],
      duration:status.style['animation-duration'],
      playState:status.style['animation-play-state'],
      keyframes:status.keyframes,
      matchedCSSRules:status.matchedCSSRules,
      bg:body.style['background-color'],
    };
  }
  let statusNode;
  async function inspectFrame(selector='[data-sb-frame]'){
    const info=diagnostics();
    try{
      const {result}=await api.sendCommand('Runtime.evaluate',{returnByValue:true,expression:`(()=>{
        const frame=document.querySelector(${JSON.stringify(selector)}),source=frame?.srcdoc ?? '';
        return {motion:document.documentElement.dataset.motion,devicePixelRatio,
          reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,srcdocLength:source.length,
          shimmer:source.includes('qv-shimmer'),disabled:source.includes('animation:none!important')};
      })()`});
      info.host=result.value;
    }catch(e){info.hostError=e.message;}
    try{
      const {object}=await api.sendCommand('DOM.resolveNode',{nodeId:statusNode},frameSession || undefined);
      const {result}=await api.sendCommand('Runtime.callFunctionOn',{objectId:object.objectId,returnByValue:true,
        functionDeclaration:`function(){
          const doc=this.ownerDocument,win=doc.defaultView;
          return {className:this.getAttribute('class'),ready:doc.readyState,
            shimmer:doc.documentElement.innerHTML.includes('qv-shimmer'),
            reduced:win.matchMedia('(prefers-reduced-motion: reduce)').matches};
        }`},frameSession || undefined);
      info.child=result.value;
    }catch(e){info.childError=e.message;}
    return info;
  }
  async function styles(selector='[data-sb-frame]',reapply=false){
    // A srcdoc swap can invalidate all node IDs without changing the frame ID.
    for(let retry=0;retry<2;retry++){
      try{return await read(selector,reapply || retry>0);}
      catch(error){record(error);await detachFrame();}
    }
    return {};
  }
  return {media,styles,detachFrame,diagnostics,inspectFrame};
};
