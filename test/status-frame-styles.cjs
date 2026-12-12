'use strict';

module.exports = function statusFrameStyles(api) {
  let reduced='no-preference', frameSession=null, frameTargetId=null;
  async function detachFrame() {
    if (!frameSession) return;
    const old=frameSession; frameSession=null; frameTargetId=null;
    await api.sendCommand('Target.detachFromTarget',{sessionId:old}).catch(()=>{});
  }
  async function media(value) {
    reduced=value;
    await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]});
    if (frameSession) await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]},frameSession).catch(()=>detachFrame());
  }
  // Inspect actual computed CSS through DevTools, including out-of-process sandboxed frames.
  // Keep any OOPIF session attached across polls so emulated media stays active while animations tick.
  async function styles(selector='[data-sb-frame]') {
    try{
      const {root}=await api.sendCommand('DOM.getDocument');
      const frame=await api.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector});
      if(!frame.nodeId)return {};
      const {node}=await api.sendCommand('DOM.describeNode',{nodeId:frame.nodeId,depth:1,pierce:true});
      let session,doc;
      if(node.contentDocument){
        const pushed=await api.sendCommand('DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[node.contentDocument.backendNodeId]});
        doc=pushed.nodeIds[0];
      }else{
        const {targetInfos}=await api.sendCommand('Target.getTargets');
        const target=targetInfos.find(t=>t.type==='iframe' && t.targetId===node.frameId);
        if(!target)return {};
        if(frameTargetId!==target.targetId){
          await detachFrame();
          frameSession=(await api.sendCommand('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
          frameTargetId=target.targetId;
          await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduced}]},frameSession);
          await api.sendCommand('DOM.enable',{},frameSession);
          await api.sendCommand('CSS.enable',{},frameSession);
        }
        session=frameSession;
        doc=(await api.sendCommand('DOM.getDocument',{},session)).root.nodeId;
      }
      if(!session){await api.sendCommand('DOM.enable');await api.sendCommand('CSS.enable');}
      async function computed(selector){
        const {nodeId}=await api.sendCommand('DOM.querySelector',{nodeId:doc,selector},session);
        if(!nodeId)return {style:{},keyframes:[]};
        const [{computedStyle},{cssKeyframesRules=[]}]=await Promise.all([
          api.sendCommand('CSS.getComputedStyleForNode',{nodeId},session),
          api.sendCommand('CSS.getMatchedStylesForNode',{nodeId},session),
        ]);
        return {
          style:Object.fromEntries(computedStyle.map(({name,value})=>[name,value])),
          keyframes:cssKeyframesRules.map(rule=>({
            name:rule.animationName?.text,
            steps:(rule.keyframes || []).map(frame=>frame.keyText?.text),
            css:(rule.keyframes || []).map(frame=>frame.style?.cssText || ''),
          })),
        };
      }
      const status=await computed('.qv-status'),body=await computed('body');
      return {
        name:status.style['animation-name'],
        duration:status.style['animation-duration'],
        playState:status.style['animation-play-state'],
        keyframes:status.keyframes,
        bg:body.style['background-color'],
      };
    }catch{
      await detachFrame();
      return {};
    }
  }
  return {media,styles,detachFrame};
};
