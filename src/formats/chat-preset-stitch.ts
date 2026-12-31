// Pure operations on native prompts. Order rows belong to a single scope,
// while the definitions referenced by those rows are shared by all scopes.
namespace TAChatPresetStitch {
  type Document=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Prompt=TAChatPresets.Prompt;
  type Row=Record<string,unknown>;
  const {sameId,isId,valid,hasSensitiveData}=TAChatPresets;
  const object=(v:unknown):v is Row=>!!v && typeof v==='object' && !Array.isArray(v);
  function check(condition:unknown,code='chatPreset.invalid'):asserts condition {
    if(!condition)throw Object.assign(Error(code),{code});
  }
  export const isMarker=(p:Prompt)=>p.marker===true || TAChatPresets.SYSTEM_MARKER_IDS.some(id=>sameId(id,p.identifier));
  // A decorated title is only a visual divider when it has no authored body.
  export const isSeparator=(p:Prompt)=>!isMarker(p) && !(p.content ?? '').trim() &&
    /(?:[━═─]{2,}|={3,}|-{3,}|\*{3,})/.test(p.name ?? '');
  const includes=(ids:Id[],id:Id)=>ids.some(value=>sameId(value,id));
  export function scopeOf(doc:Document,id:Id|null=doc.meta.activeScopeId){
    const scope=doc.prompt_order.find(row=>sameId(row.character_id,id ?? doc.prompt_order[0]?.character_id));
    check(scope,'chatPreset.scope');
    return scope;
  }
  export type Block={prompt:Prompt;source:string;enabled:boolean;locked:boolean;noSend:boolean};
  export function referencingScopes(id:Id,...documents:(Document|null)[]){
    const ids:Id[]=[];
    for(const doc of documents)for(const row of doc?.prompt_order ?? []){
      if(!includes(ids,row.character_id) && row.order.some(ref=>sameId(ref.identifier,id)))ids.push(row.character_id);
    }
    return ids;
  }
  // Selection follows the source order, independent of the order of prompt
  // definitions in the JSON. Visual headings never imply exclusive behavior.
  function sourceGroups(doc:Document,blocks:Block[]){
    const config=TAChatPresetUIMeta.read(doc).scope;
    const byId=new Map(blocks.map(b=>[String(b.prompt.identifier),b]));
    type Group={id:Id;name:string;blocks:Block[]};
    const groups:Group[]=[],members=new Map<string,Group>();
    for(const {id,name,members:ids} of config?.groups ?? []){
      const group:Group={id,name,blocks:[]};
      for(const member of ids)members.set(String(member),group);
      groups.push(group);
    }
    let visual:Group|undefined;
    const order=doc.prompt_order.length?scopeOf(doc).order:doc.prompts;
    for(const ref of order){
      const key=String(ref.identifier),block=byId.get(key);
      if(!block)continue;
      byId.delete(key);
      if(isSeparator(block.prompt)){
        if(!config){
          visual={id:block.prompt.identifier,name:block.prompt.name!,blocks:[]};
          groups.push(visual);
        }
      }else (config?members.get(key):visual)?.blocks.push(block);
    }
    return groups.filter(g=>g.blocks.length);
  }
  export function extractSourceBlocks(source:unknown){
    if(typeof source==='string'){
      try{source=JSON.parse(source);}catch{check(false);}
    }
    const {sanitized:raw,stripped}=TAChatPresets.stripSensitiveFields(source);
    check(object(raw));
    const sourceName=typeof raw.name==='string'?raw.name:'';
    let doc:Document;
    if(valid(raw))doc=raw;
    else if(!Array.isArray(raw.prompts) && Array.isArray(raw.blocks)){
      const original=raw.blocks;
      doc=TAChatPresets.convertLegacyPromptPreset(raw).preset;
      // Conversion renames reserved IDs and adds placeholders. Only the
      // original blocks are eligible, and their marker status still applies.
      doc.prompts=doc.prompts.slice(0,original.length);
      doc.prompts.forEach((prompt,i)=>{
        const block=original[i];
        if(block.marker===true || block.stSettings?.marker===true ||
          isMarker({identifier:block.stIdentifier ?? block.id}))prompt.marker=true;
      });
    }else if(!Array.isArray(raw.prompts) && (raw.targetKind==='world_entry' || raw.targetKind==='character_field')){
      check(isId(raw.id) && typeof raw.content==='string');
      const meta=raw.targetKind==='world_entry'?raw.entryMeta:null;
      check(meta==null || object(meta));
      // Fragment IDs belong to the author's library, not to ST's marker namespace.
      const identifier=isMarker({identifier:raw.id})?'fragment_'+raw.id:raw.id;
      const prompt={identifier,name:sourceName,role:'system',content:raw.content,marker:false,
        ...(meta?{injection_position:meta.position==='at_depth'?1:0,injection_depth:meta.depth ?? 4,
          injection_order:meta.order ?? 100,enabled:meta.enabled!==false,quilvori_world_entry:meta}:{})};
      doc=TAChatPresets.importNativePreset({prompts:[prompt]}).preset;
    }else doc=TAChatPresets.importNativePreset(raw).preset;
    const order=doc.prompt_order.length?scopeOf(doc).order:[];
    const blocks:Block[]=[],markers:Prompt[]=[];
    for(const prompt of doc.prompts){
      if(isMarker(prompt)){markers.push(prompt);continue;}
      const row=order.find(r=>sameId(r.identifier,prompt.identifier));
      blocks.push({prompt,source:sourceName,enabled:row?.enabled ?? prompt.enabled ?? true,
        locked:includes(doc.meta.lockedIdentifiers,prompt.identifier),noSend:includes(doc.meta.noSendIdentifiers,prompt.identifier)});
    }
    return {blocks,markers,stripped,groups:sourceGroups(doc,blocks),rawParams:doc.rawParams};
  }

  type Options={scopeId:Id;anchor:'before'|'after'|'at_depth';anchorId?:Id;depth?:number;order?:number;
    conflictPolicy?:'rename'|'overwrite'};
  export function planStitch(target:Document,blocks:Block[],options:Options){
    check(valid(target) && Array.isArray(blocks) && blocks.length && !hasSensitiveData(blocks));
    const {scopeId,anchor,anchorId,depth=4,order=100,conflictPolicy='rename'}=options;
    check(isId(scopeId) && ['before','after','at_depth'].includes(anchor) && ['rename','overwrite'].includes(conflictPolicy));
    if(anchor==='at_depth')check(Number.isSafeInteger(depth) && depth>=0 && Number.isSafeInteger(order));
    const next=structuredClone(target),scope=scopeOf(next,scopeId);
    const occupied=new Set([...target.prompts.map(p=>String(p.identifier)),
      ...target.prompt_order.flatMap(s=>s.order.map(r=>String(r.identifier))),...blocks.map(b=>String(b.prompt.identifier))]);
    const inserted=new Set<string>();
    const changes=blocks.map(block=>{
      const {prompt,source}=block;
      check(isId(prompt.identifier) && typeof source==='string');
      check(!isMarker(prompt),'chatPreset.marker');
      const from=prompt.identifier;
      let id=from;
      const prior=next.prompts.find(p=>sameId(p.identifier,id));
      const overwrite=!!prior && conflictPolicy==='overwrite';
      if(overwrite){
        check(!isMarker(prior),'chatPreset.marker');
        check(!includes(next.meta.lockedIdentifiers,id),'chatPreset.locked');
        check(!inserted.has(String(id)) && (anchor==='at_depth' || !sameId(id,anchorId)),'chatPreset.collision');
        id=prior.identifier;
      }else if(prior || target.prompt_order.some(s=>s.order.some(row=>sameId(row.identifier,id)))){
        let suffix=2;
        do{id=String(from)+'_'+suffix++;}while(occupied.has(id));
      }
      occupied.add(String(id));inserted.add(String(id));
      const after:Prompt={...structuredClone(prompt),identifier:id,injection_position:anchor==='at_depth'?1:0,
        ...(anchor==='at_depth'?{injection_depth:depth,injection_order:order}:{}),
        ...(source?{quilvori_stitch_source:{name:source,identifier:from}}:{})};
      const before=overwrite?prior:null;
      if(before)next.prompts[next.prompts.indexOf(before)]=after;
      else next.prompts.push(after);
      if(block.locked && !includes(next.meta.lockedIdentifiers,id))next.meta.lockedIdentifiers.push(id);
      if(block.noSend && !includes(next.meta.noSendIdentifiers,id))next.meta.noSendIdentifiers.push(id);
      const old=scope.order.find(row=>sameId(row.identifier,id));
      return {source,from,id,before,after,row:{...old,identifier:id,enabled:block.enabled}};
    });
    scope.order=scope.order.filter(row=>!inserted.has(String(row.identifier)));
    let position=scope.order.length;
    if(anchor!=='at_depth'){
      position=scope.order.findIndex(row=>sameId(row.identifier,anchorId));
      check(position>=0,'chatPreset.anchor');
      if(anchor==='after')position++;
    }
    scope.order.splice(position,0,...changes.map(c=>c.row));
    check(valid(next));
    const crossScopeImpacts=changes.flatMap(({id,before})=>{
      if(!before)return [];
      const scopeIds=referencingScopes(id,target).filter(other=>!sameId(other,scopeId));
      return scopeIds.length?[{id,name:before.name || String(id),scopeIds}]:[];
    });
    return {scopeId,anchor,changes,crossScopeImpacts,original:JSON.stringify(target),next};
  }
  export function applyStitch(target:Document,plan:ReturnType<typeof planStitch>){
    check(JSON.stringify(target)===plan.original,'chatPreset.stale');
    check(valid(plan.next));
    for(const p of target.prompts)if(isMarker(p) || includes(target.meta.lockedIdentifiers,p.identifier)){
      const updated=plan.next.prompts.find(row=>sameId(row.identifier,p.identifier));
      check(JSON.stringify(updated)===JSON.stringify(p),'chatPreset.locked');
    }
    return structuredClone(plan.next);
  }

  const roleIndex=(role?:string)=>role==='assistant'?0:role==='user'?1:2;
  export function analyzePresetStructure(preset:Document,scopeId?:Id|null){
    check(valid(preset));
    const scope=scopeOf(preset,scopeId);
    const definitions=new Map(preset.prompts.map(p=>[String(p.identifier),p]));
    const seen=new Set<string>();
    const items:ReturnType<typeof describe>[]=[];
    function describe(p:Prompt,index:number,enabled:boolean){
      const id=p.identifier,chars=Array.from(p.content ?? '').length;
      const triggers=[...p.injection_trigger ?? []];
      const reasons=[...(index<0?['omitted']:!enabled?['disabled']:[]),...(triggers.length?['conditional']:[])];
      return {identifier:id,name:p.name ?? String(id),index,enabled,marker:isMarker(p),triggers,reasons,
        depth:p.injection_depth!=null && p.injection_depth>=0?p.injection_depth:4,
        order:p.injection_order ?? 100,role:p.role ?? 'system',
        position:p.injection_position ?? 0,locked:includes(preset.meta.lockedIdentifiers,id),
        noSend:includes(preset.meta.noSendIdentifiers,id),chars,tokens:Math.ceil(chars/3),share:0};
    }
    const missing:Id[]=[];
    for(const [i,row] of scope.order.entries()){
      const p=definitions.get(String(row.identifier));
      if(!p){missing.push(row.identifier);continue;}
      seen.add(String(p.identifier));
      items.push(describe(p,i,row.enabled ?? p.enabled ?? true));
    }
    for(const p of preset.prompts)if(!seen.has(String(p.identifier)))items.push(describe(p,-1,false));
    const tokens=items.reduce((n,item)=>n+item.tokens,0);
    const lanes:{marker:typeof items[number]|null;blocks:typeof items}[]=[],depth:typeof items=[],bypass:typeof items=[];
    const leading:typeof items=[];
    let lane=leading;
    for(const row of items){
      row.share=tokens?Math.round(1000*row.tokens/tokens)/10:0;
      if(row.reasons.length)bypass.push(row);
      else if(row.marker){lane=[];lanes.push({marker:row,blocks:lane});}
      else if(row.position===1)depth.push(row);
      else lane.push(row);
    }
    depth.sort((a,b)=>b.depth-a.depth || a.order-b.order || roleIndex(a.role)-roleIndex(b.role));
    return {scopeId:scope.character_id,leading,lanes,depth,bypass,missing,tokens,items};
  }
  // Only this allowlisted, unmodified projection may enter the model layer.
  // Never copy arbitrary ST extensions, metadata, or disabled private references.
  const projections=new WeakMap<object,string>();
  export function sanitizeForModel(preset:Document,options:{scopeId?:Id;selectedIdentifiers?:Id[];instruction?:string}={}){
    const {sanitized}=TAChatPresets.stripSensitiveFields(preset);
    check(valid(sanitized),'chatPreset.private');
    const scope=scopeOf(sanitized,options.scopeId);
    const {noSendIdentifiers,lockedIdentifiers}=sanitized.meta;
    const privateIds=new Set(noSendIdentifiers.map(String));
    const hidden=sanitized.prompts.filter(p=>privateIds.has(String(p.identifier)));
    const visible=new Map(sanitized.prompts.filter(p=>!privateIds.has(String(p.identifier))).map(p=>[String(p.identifier),p]));
    const prompts=[...visible.values()].map(p=>({
      identifier:p.identifier,name:p.name ?? '',role:p.role ?? 'system',marker:isMarker(p),
      content:isMarker(p)?'':p.content ?? '',locked:includes(lockedIdentifiers,p.identifier),
      injection_position:p.injection_position ?? 0,injection_depth:p.injection_depth ?? 4,
      injection_order:p.injection_order ?? 100,injection_trigger:[...p.injection_trigger ?? []],
    }));
    check(options.selectedIdentifiers===undefined || Array.isArray(options.selectedIdentifiers),'chatPreset.private');
    const selectedIdentifiers=[...options.selectedIdentifiers ?? []];
    check(selectedIdentifiers.every(id=>isId(id) && prompts.some(p=>sameId(id,p.identifier) && !p.locked && !p.marker)) &&
      new Set(selectedIdentifiers.map(String)).size===selectedIdentifiers.length,'chatPreset.private');
    const order=scope.order.flatMap(row=>{
      const p=visible.get(String(row.identifier));
      return p?[{identifier:p.identifier,enabled:row.enabled ?? p.enabled ?? true}]:[];
    });
    const input={prompts,order,selectedIdentifiers,instruction:options.instruction ?? ''};
    check(typeof input.instruction==='string' && !hasSensitiveData(input),'chatPreset.private');
    // Privacy is per block. Only guard an accidental paste into the instruction
    // when the text is distinctive and not already shared by a visible body.
    for(const {content} of hidden){
      const text=content?.trim();
      if(!text || text.length<8 || /^\{\{[^{}]+\}\}$/.test(text) || !input.instruction.includes(text))continue;
      check(prompts.some(p=>p.content.includes(text)),'chatPreset.private');
    }
    projections.set(input,JSON.stringify(input));
    return input;
  }
  type Projection=ReturnType<typeof sanitizeForModel>;
  export function checkInput(task:string,input:Projection){
    check(projections.has(input) && !hasSensitiveData(input) && projections.get(input)===JSON.stringify(input) &&
      (task==='chat-preset:explain' || task==='chat-preset:revise' && input.selectedIdentifiers.length>0),'chatPreset.private');
    return input;
  }
  export function validateResponse(task:string,raw:unknown,input:Projection){
    checkInput(task,input);
    check(object(raw) && !hasSensitiveData(raw) && Object.keys(raw).length===1,'chatPreset.response');
    if(task==='chat-preset:explain'){
      check(typeof raw.explanation==='string' && raw.explanation.trim(),'chatPreset.response');
      return {explanation:raw.explanation};
    }
    check(Array.isArray(raw.changes) && raw.changes.length,'chatPreset.response');
    const seen=new Set<string>();
    const changes=raw.changes.map((row:unknown)=>{
      check(object(row) && Object.keys(row).length===2 && isId(row.identifier) &&
        typeof row.content==='string' && row.content.trim() && !/[\ud800-\udfff]/u.test(row.content),'chatPreset.response');
      const id=row.identifier;
      check(includes(input.selectedIdentifiers,id) && !seen.has(String(id)) &&
        input.prompts.some(p=>sameId(p.identifier,id) && !p.marker && !p.locked),'chatPreset.response');
      seen.add(String(id));return {identifier:id,content:row.content};
    });
    return {changes};
  }
}
