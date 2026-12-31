// Optional author-defined shortcuts. Reading an external preset never materializes defaults.
namespace TAChatPresetUIMeta {
  type Id=TAChatPresets.Id;
  type Document=TAChatPresets.ChatPresetDocument;
  type Fields=Record<string,unknown>;
  type Named=Fields & {id:Id;name:string};
  type Group=Named & {members:Id[];exclusive?:boolean};
  type Mode=Named & {enable:Id[];disable:Id[]};
  export type Scope=Fields & {scopeId:Id;groups:Group[];presets:Mode[];toggleableIdentifiers:Id[]};
  type Config=Fields & {version:1;scopes:Scope[]};
  type Result={status:'absent'|'unsupported'|'invalid';config?:undefined;scope?:undefined} |
    {status:'valid';config:Config;scope?:Scope};
  const {isId,sameId}=TAChatPresets;
  const {isMarker,isSeparator,scopeOf}=TAChatPresetStitch;
  const key='quilvori_preset_ui';
  const object=(v:unknown):v is Fields=>!!v && typeof v==='object' && !Array.isArray(v);
  const has=(list:Id[],id:Id)=>list.some(other=>sameId(other,id));
  function unique(ids:unknown):ids is Id[]{
    if(!Array.isArray(ids))return false;
    const seen=new Map<string,Id>();
    for(const id of ids){
      if(!isId(id) || sameId(seen.get(String(id)),id))return false;
      seen.set(String(id),id);
    }
    return true;
  }
  function named(rows:unknown):rows is Named[]{
    return Array.isArray(rows) && rows.every(r=>object(r) && typeof r.name==='string' && r.name.trim()) &&
      unique(rows.map(r=>r.id));
  }
  function validScope(value:unknown):value is Scope{
    if(!object(value) || !isId(value.scopeId) || !unique(value.toggleableIdentifiers) ||
      !named(value.groups) || !named(value.presets))return false;
    const members:Id[]=[];
    for(const group of value.groups){
      if(!unique(group.members) || !group.members.length ||
        (group.exclusive!==undefined && typeof group.exclusive!=='boolean'))return false;
      for(const id of group.members)members.push(id);
    }
    // A block has a single group in its scope. Modes may reuse those blocks.
    return unique(members) && value.presets.every(p=>unique(p.enable) && unique(p.disable) &&
      p.enable.length+p.disable.length>0 && unique([...p.enable,...p.disable]));
  }
  export function read(doc:Document,id:Id|null=doc.meta.activeScopeId):Result{
    const ext=doc.rawParams.extensions;
    if(ext===undefined)return {status:'absent'};
    if(!object(ext))return {status:'invalid'};
    if(!Object.hasOwn(ext,key))return {status:'absent'};
    const value=ext[key];
    if(!object(value) || !Object.hasOwn(value,'version'))return {status:'invalid'};
    if(value.version!==1)return {status:'unsupported'};
    if(!Array.isArray(value.scopes) || !value.scopes.every(validScope) ||
        !unique(value.scopes.map(s=>s.scopeId)))return {status:'invalid'};
    const config=value as Config;
    return {status:'valid',config,scope:config.scopes.find(s=>sameId(s.scopeId,id ?? doc.prompt_order[0]?.character_id))};
  }
  function fail(code='chatPreset.badConfig'):never{
    throw Object.assign(Error(code),{code});
  }
  // Bind IDs to their first order row, exactly as the prompt sequence does.
  // The editor can keep stale references visible for explicit removal.
  export function controls(doc:Document,id:Id|null=doc.meta.activeScopeId){
    const target=scopeOf(doc,id),{status,scope}=read(doc,target.character_id);
    const definitions=new Map(doc.prompts.map(p=>[String(p.identifier),p]));
    const rows=new Map<string,TAChatPresets.Scope['order'][number]>();
    for(const row of target.order)if(!rows.has(String(row.identifier)))rows.set(String(row.identifier),row);
    function resolve(id:Id){
      const prompt=definitions.get(String(id)),row=rows.get(String(id));
      if(prompt && row && sameId(prompt.identifier,id) && sameId(row.identifier,id))return {prompt,row};
    }
    function enabled(id:Id){
      const match=resolve(id);
      return !!match && (match.row.enabled ?? match.prompt.enabled ?? true);
    }
    function reason(id:Id){
      const p=resolve(id)?.prompt;
      if(!p)return 'chatPreset.dangling';
      if(isMarker(p) || isSeparator(p))return 'chatPreset.fixedBlock';
      if(has(doc.meta.lockedIdentifiers,id))return 'chatPreset.locked';
      if(status==='invalid' || status==='unsupported' || scope && !has(scope.toggleableIdentifiers,id))
        return 'chatPreset.notAllowed';
      return '';
    }
    function plan(enable:Id[],disable:Id[]){
      const changes=new Map<string,boolean>();
      function set(id:Id,on:boolean){
        const error=reason(id);
        if(error)fail(error);
        changes.set(String(id),on);
      }
      for(const id of enable)set(id,true);
      for(const id of disable)set(id,false);
      for(const group of scope?.groups ?? []){
        if(!group.exclusive)continue;
        const chosen=group.members.filter(id=>changes.get(String(id)));
        if(!chosen.length)continue;
        if(chosen.length>1)fail('chatPreset.exclusiveConflict');
        for(const id of group.members){
          if(!resolve(id))fail('chatPreset.dangling');
          if(!sameId(id,chosen[0]) && enabled(id))set(id,false);
        }
      }
      return changes;
    }
    // Validate the entire operation before producing a new scope. Never clone
    // the heavy vendor payload or change shared prompt defaults.
    function apply(changes:Map<string,boolean>){
      const order=target.order.map(row=>{
        const name=String(row.identifier),on=changes.get(name);
        return on===undefined || rows.get(name)!==row?row:{...row,enabled:on};
      });
      return {...doc,prompt_order:doc.prompt_order.map(s=>s===target?{...s,order}:s)};
    }
    function toggle(id:Id,on:boolean){
      if(typeof on!=='boolean')fail();
      return apply(plan(on?[id]:[],on?[]:[id]));
    }
    function presetPlan(id:Id){
      const preset=scope?.presets.find(p=>sameId(p.id,id));
      if(!preset)fail();
      return plan(preset.enable,preset.disable);
    }
    // The UI preflights the same operation that is checked again on click.
    function blocked(test:()=>void){
      try{test();return '';}
      catch(error){
        if(error instanceof Error && 'code' in error && typeof error.code==='string')return error.code;
        throw error;
      }
    }
    function toggleReason(id:Id){
      const direct=reason(id);
      return direct || (enabled(id)?'':blocked(()=>plan([id],[])));
    }
    return {status,scope,resolve,enabled,toggle,toggleReason,
      presetReason:(id:Id)=>blocked(()=>presetPlan(id)),applyPreset:(id:Id)=>apply(presetPlan(id))};
  }

  // Only the explicit configuration dialog calls this path. Keep unknown
  // fields and other scopes intact, including the native spelling of IDs.
  export function configure(doc:Document,id:Id,settings:Scope|null):Document{
    const {character_id}=scopeOf(doc,id),{status,config,scope}=read(doc,id);
    if(status==='unsupported' || status==='invalid')fail();
    if(settings===null && !scope)return doc;
    const scopes=config?.scopes.slice() ?? [];
    if(settings===null)scopes.splice(scopes.indexOf(scope!),1);
    else{
      if(!validScope(settings) || !sameId(settings.scopeId,character_id) || TAChatPresets.hasSensitiveData(settings))fail();
      const copy=structuredClone(settings);
      if(scope)scopes[scopes.indexOf(scope)]=copy;
      else scopes.push(copy);
    }
    const extensions={...doc.rawParams.extensions as Fields};
    if(scopes.length)extensions[key]={...config,version:1,scopes};
    else delete extensions[key];
    const next={...doc,rawParams:{...doc.rawParams}};
    if(Object.keys(extensions).length)next.rawParams.extensions=extensions;
    else delete next.rawParams.extensions;
    if(settings){
      const bound=controls(next,id);
      function checkMember(member:Id){
        const p=bound.resolve(member)?.prompt;
        if(!p)fail('chatPreset.dangling');
        if(isMarker(p) || isSeparator(p))fail('chatPreset.fixedBlock');
      }
      for(const group of settings.groups)group.members.forEach(checkMember);
      settings.toggleableIdentifiers.forEach(checkMember);
      for(const p of settings.presets){
        for(const member of [...p.enable,...p.disable])if(!has(settings.toggleableIdentifiers,member))fail('chatPreset.notAllowed');
        for(const group of settings.groups)if(group.exclusive && group.members.filter(i=>has(p.enable,i)).length>1)
          fail('chatPreset.exclusiveConflict');
      }
    }
    return next;
  }
}
