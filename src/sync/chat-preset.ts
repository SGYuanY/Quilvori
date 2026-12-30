// Three-way comparison operates exclusively on portable preset documents.
// The caller owns the device-specific file binding and revision.
namespace TAChatPresetSync {
  type Document=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Section='rawParams'|'prompts'|'prompt_order';
  type Side='local'|'disk';
  type Change={key:string;section:Section;id:Id;kind:Side|'conflict';local:unknown;disk:unknown;base:unknown;locked:boolean};
  const {sameId,valid}=TAChatPresets;
  function check(value:unknown,code='chatPreset.invalid'):asserts value{
    if(!value)throw Object.assign(Error(code),{code});
  }
  function canonical(value:unknown):unknown{
    if(Array.isArray(value))return value.map(canonical);
    if(!value || typeof value!=='object')return value;
    const record=value as Record<string,unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(k=>[k,canonical(record[k])]));
  }
  // Normalize only the identifiers defined by ST, never vendor extensions.
  function comparable(section:Section,value:unknown){
    if(value===undefined || section==='rawParams')return value;
    if(section==='prompts'){
      const row=value as TAChatPresets.Prompt;
      return {...row,identifier:String(row.identifier)};
    }
    const scope=value as TAChatPresets.Scope;
    return {...scope,character_id:String(scope.character_id),
      order:scope.order.map(row=>({...row,identifier:String(row.identifier)}))};
  }
  function collect(doc:Document,section:Section):Map<string,unknown>{
    if(section==='rawParams')return new Map(Object.entries(doc.rawParams));
    if(section==='prompts')return new Map(doc.prompts.map(p=>[String(p.identifier),p]));
    return new Map(doc.prompt_order.map(row=>[String(row.character_id),row]));
  }
  export function plan(local:Document,disk:Document,base:Document|null=null){
    check(valid(local) && valid(disk) && (base===null || valid(base)));
    const changes:Change[]=[];
    for(const section of ['rawParams','prompts','prompt_order'] as const){
      const signature=(value:unknown)=>JSON.stringify(canonical(comparable(section,value)));
      const left=collect(local,section),right=collect(disk,section),ancestor=base?collect(base,section):new Map<string,unknown>();
      for(const id of new Set([...left.keys(),...right.keys()])){
        const a=left.get(id),b=right.get(id),c=ancestor.get(id);
        const first=signature(a),second=signature(b);
        if(first===second)continue;
        const locked=section==='prompts' && local.meta.lockedIdentifiers.some(key=>sameId(key,id));
        const common=signature(c),kind=first===common?'disk':second===common?'local':'conflict';
        changes.push({key:section+'/'+id,section,id,local:a,disk:b,base:c,kind,locked});
      }
    }
    return structuredClone({local,disk,base,changes});
  }
  export function merge(preview:ReturnType<typeof plan>,choices:Record<string,Side>={}){
    const {local,disk,changes}=plan(preview.local,preview.disk,preview.base);
    const result=structuredClone(local);
    for(const change of changes){
      const {section,id,key,kind,locked}=change;
      const choice=Object.hasOwn(choices,key)?choices[key]:locked && kind!=='conflict'?'local':kind;
      check(choice==='local' || choice==='disk','sync.unresolved');
      if(choice==='local')continue;
      check(!locked,'chatPreset.locked');
      if(section==='rawParams'){
        if(change.disk===undefined)delete result.rawParams[id];
        else result.rawParams[id]=change.disk;
      }else if(section==='prompts'){
        const i=result.prompts.findIndex(p=>sameId(p.identifier,id));
        const next=disk.prompts.find(p=>sameId(p.identifier,id));
        if(!next)result.prompts.splice(i,1);
        else if(i<0)result.prompts.push(next);
        else result.prompts[i]=next;
      }else{
        const i=result.prompt_order.findIndex(s=>sameId(s.character_id,id));
        const next=disk.prompt_order.find(s=>sameId(s.character_id,id));
        if(!next)result.prompt_order.splice(i,1);
        else if(i<0)result.prompt_order.push(next);
        else result.prompt_order[i]=next;
      }
    }
    const retained=(id:Id)=>result.prompts.some(p=>sameId(p.identifier,id));
    result.meta.noSendIdentifiers=result.meta.noSendIdentifiers.filter(retained);
    for(const id of disk.meta.noSendIdentifiers)if(retained(id) && !result.meta.noSendIdentifiers.some(key=>sameId(key,id)))
      result.meta.noSendIdentifiers.push(id);
    if(!result.prompt_order.some(s=>sameId(s.character_id,result.meta.activeScopeId)))
      result.meta.activeScopeId=result.prompt_order[0]?.character_id ?? null;
    check(valid(result));
    return result;
  }
}
