// Three-way comparison operates exclusively on portable preset documents.
// The caller owns the device-specific file binding and revision.
namespace TAChatPresetSync {
  type Document=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Section='rawParams'|'prompts'|'prompt_order';
  type Side='local'|'disk';
  type Change={key:string;path:string[];section:Section;id:Id;kind:Side|'conflict';local:unknown;disk:unknown;base:unknown;locked:boolean;
    localPresent:boolean;diskPresent:boolean;basePresent:boolean;affectedScopes?:Id[];
    protection?:'visibility'|'private'|'anchor'|'relocated'|'omitted'};
  const {sameId,valid}=TAChatPresets;
  function check(value:unknown,code='chatPreset.invalid'):asserts value{
    if(!value)throw Object.assign(Error(code),{code});
  }
  // Compare validated JSON without copying large script strings into signatures.
  function equal(a:unknown,b:unknown):boolean{
    if(a===b)return true;
    if(Array.isArray(a))return Array.isArray(b) && a.length===b.length && a.every((v,i)=>equal(v,b[i]));
    if(!record(a) || !record(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
  }
  // Legacy simple keys remain stable. A literal slash goes in a disjoint
  // namespace so even a raw parameter named "extensions/x" is unambiguous.
  const address=(path:string[])=>path.some(k=>k.includes('/'))?'@'+JSON.stringify(path):path.join('/');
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
  type View=Pick<Document,'rawParams'|'prompts'|'prompt_order'>;
  function collect(doc:View,section:Section|'extensions'):Map<string,unknown>{
    if(section==='extensions')return new Map(Object.entries(doc.rawParams.extensions as Fields ?? {}));
    if(section==='rawParams')return new Map(Object.entries(doc.rawParams));
    if(section==='prompts')return new Map(doc.prompts.map(p=>[String(p.identifier),p]));
    return new Map(doc.prompt_order.map(row=>[String(row.character_id),row]));
  }
  type Anchor={scopeId:Id;identifier:Id;index:number;before:Id|null;after:Id|null};
  type Policy={projectionVersion?:number;excluded?:{identifiers:Id[];anchors:Anchor[]};
    privateIdentifiers?:Id[];includePrivate?:boolean;stripScripts?:boolean};
  const contains=(ids:Id[],id:Id)=>ids.some(key=>sameId(key,id));
  export function canUseDisk({locked,protection,disk}:Change){
    return !locked && protection!=='anchor' && (!protection || protection==='relocated' || disk!==undefined);
  }
  function anchors(doc:Document){
    const hidden=new Set(doc.meta.noSendIdentifiers.map(String)),rows:Anchor[]=[];
    for(const scope of doc.prompt_order){
      let before:Id|null=null,start=rows.length;
      for(const [index,row] of scope.order.entries()){
        if(hidden.has(String(row.identifier))){
          rows.push({scopeId:scope.character_id,identifier:row.identifier,index,before,after:null});
        }else{
          for(;start<rows.length;start++)rows[start]!.after=row.identifier;
          before=row.identifier;
        }
      }
    }
    return rows;
  }
  // The baseline is the sanitized ST payload, never the local document or its notes.
  export function binding(doc:Document,raw:unknown,options:TAChatPresets.ExportOptions={}){
    check(valid(doc));
    const base=TAChatPresets.importNativePreset(raw,{id:doc.id}).preset;
    const includePrivate=options.includePrivate===true,stripScripts=options.stripScripts===true;
    const privateIdentifiers=[...doc.meta.noSendIdentifiers];
    const identifiers=privateIdentifiers.filter(id=>!base.prompts.some(p=>sameId(p.identifier,id)));
    const excluded={identifiers,anchors:anchors(doc).filter(item=>contains(identifiers,item.identifier))};
    return {projectionVersion:1,base,privateIdentifiers,excluded,includePrivate,stripScripts};
  }
  function publicView(doc:Document,policy:Policy):View{
    if(!doc.meta.noSendIdentifiers.length && !policy.stripScripts)return doc;
    const {prompts,prompt_order,...rawParams}=TAChatPresets.exportNativePreset(doc,{
      stripScripts:policy.stripScripts,includePrivate:policy.includePrivate,excludeUnsafeExtensions:true});
    return {prompts,prompt_order,rawParams};
  }
  function reinsert(scope:TAChatPresets.Scope,incoming:TAChatPresets.Scope|undefined,refs:Anchor[]){
    if(!refs.length)return incoming;
    if(!incoming)return;
    // A full, explicitly chosen disk scope may already contain the protected rows.
    const order=incoming.order.slice();
    const privateRows=order.filter(p=>refs.some(a=>sameId(a.identifier,p.identifier)));
    if(privateRows.length)return privateRows.length===refs.length &&
      privateRows.every((r,i)=>sameId(r.identifier,refs[i]!.identifier))?incoming:undefined;
    const locate=(id:Id)=>{
      const i=order.findIndex(r=>sameId(r.identifier,id));
      return i>=0 && !order.some((r,j)=>j!==i && sameId(r.identifier,id))?i:-1;
    };
    const insertions:{index:number;row:TAChatPresets.Scope['order'][number]}[]=[];
    for(const ref of refs){
      const prev=ref.before===null?-1:locate(ref.before),next=ref.after===null?order.length:locate(ref.after);
      if((ref.before!==null && prev<0) || next<=prev || (ref.before===null && ref.after===null && order.length))return;
      insertions.push({index:ref.after!==null?next:prev+1,row:scope.order[ref.index]!});
    }
    // Insert from right to left, retaining order inside each private run.
    for(const {index,row} of insertions.reverse().sort((a,b)=>b.index-a.index))order.splice(index,0,row);
    return {...incoming,order};
  }
  // Only the current anchors locate the private rows. Losing a previous anchor
  // still requires confirmation, even if the new location is unambiguous.
  function anchorConflicts(local:Document,disk:Document,base:Document|null,refs:Anchor[],saved:Anchor[]){
    type Reason='anchor'|'relocated';
    const prompts=new Map<string,Reason>(),scopes=new Map<string,Reason>();
    if(!refs.length)return {prompts,scopes};
    const deleted=new Set([...local.prompts,...(base?.prompts ?? [])].map(p=>String(p.identifier)));
    for(const p of disk.prompts)deleted.delete(String(p.identifier));
    const neighbors=(rows:Anchor[])=>rows.flatMap(r=>[r.before,r.after]).filter(TAChatPresets.isId).map(String);
    for(const scope of local.prompt_order){
      const id=String(scope.character_id),here=refs.filter(r=>sameId(r.scopeId,id));
      if(!here.length)continue;
      const current=neighbors(here);
      const previous=neighbors(saved.filter(a=>sameId(a.scopeId,id) && here.some(r=>sameId(r.identifier,a.identifier))));
      const destination=disk.prompt_order.find(s=>sameId(s.character_id,id));
      const present=new Set(destination?.order.map(r=>String(r.identifier)));
      const missing=(key:string)=>deleted.has(key) || !present.has(key);
      const currentLost=current.some(missing);
      if(!currentLost && !previous.some(missing))continue;
      const reason=currentLost || !reinsert(scope,destination,here)?'anchor':'relocated';
      scopes.set(id,reason);
      // A definition may still be required in a different scope.
      for(const key of [...current,...previous])
        if(deleted.has(key) && prompts.get(key)!=='anchor')prompts.set(key,reason);
    }
    return {prompts,scopes};
  }
  type Fields=Record<string,unknown>;
  const record=(v:unknown):v is Fields=>v!==null && typeof v==='object' && !Array.isArray(v);
  export function splitExtensions(...docs:(View|null)[]){
    const [local,disk]=docs;
    const populated=(doc:View|null|undefined)=>record(doc?.rawParams.extensions) && Object.keys(doc.rawParams.extensions).length>0;
    // With no remaining children, missing vs {} is itself a parent change.
    return (populated(local) || populated(disk)) &&
      docs.every(doc=>!doc || !Object.hasOwn(doc.rawParams,'extensions') || record(doc.rawParams.extensions));
  }
  // Restore only keys deliberately absent from the public projection. A vendor
  // edit in the same object must not erase a locally excluded console or copy.
  function preserveFields(local:Fields,visible:Fields,next:Fields){
    for(const [key,value] of Object.entries(local))
      if(!Object.hasOwn(visible,key) && !Object.hasOwn(next,key))next[key]=value;
  }
  function collides(local:unknown,visible:unknown,disk:unknown){
    if(local===undefined || disk===undefined || local===visible)return false;
    if(visible===undefined)return true;
    if(!record(local) || !record(visible))return false;
    return Object.keys(local).some(k=>!Object.hasOwn(visible,k) && (!record(disk) || Object.hasOwn(disk,k)));
  }
  // Projection only removes rows and fields. Walk that subsequence in order,
  // then match a possibly reordered disk row by its unique ID within the scope.
  function* excludedRows(local:TAChatPresets.Scope,visible:TAChatPresets.Scope,next:TAChatPresets.Scope|undefined){
    const targets=new Map<string,TAChatPresets.Scope['order'][number]|undefined>();
    for(const row of next?.order ?? []){
      const id=String(row.identifier);
      targets.set(id,targets.has(id)?undefined:row);
    }
    const seen=new Set<string>();
    for(const row of visible.order){
      const id=String(row.identifier);
      if(seen.has(id))targets.delete(id);
      seen.add(id);
    }
    let i=0;
    for(const row of local.order){
      const shown=visible.order[i];
      if(!shown || !sameId(row.identifier,shown.identifier))continue;
      i++;
      if(Object.keys(row).some(k=>!Object.hasOwn(shown,k)))
        yield {row,shown,target:targets.get(String(row.identifier))};
    }
  }
  function preserveExcluded(local:Document,visible:View,result:Document){
    preserveFields(local.rawParams,visible.rawParams,result.rawParams);
    const ext=local.rawParams.extensions,shown=visible.rawParams.extensions;
    if(record(ext) && record(shown) && Object.keys(ext).some(key=>!Object.hasOwn(shown,key))){
      if(!Object.hasOwn(result.rawParams,'extensions'))result.rawParams.extensions={};
      const target=result.rawParams.extensions;
      if(record(target))preserveFields(ext,shown,target);
    }
    for(const dst of result.prompts){
      const before=local.prompts.find(p=>sameId(p.identifier,dst.identifier));
      const shown=visible.prompts.find(p=>sameId(p.identifier,dst.identifier));
      if(before && shown)preserveFields(before,shown,dst);
    }
    for(const dst of result.prompt_order){
      const before=local.prompt_order.find(s=>sameId(s.character_id,dst.character_id));
      const shown=visible.prompt_order.find(s=>sameId(s.character_id,dst.character_id));
      if(!before || !shown)continue;
      preserveFields(before,shown,dst);
      for(const {row,shown:projected,target} of excludedRows(before,shown,dst))
        if(target)preserveFields(row,projected,target);
    }
  }
  function compare(local:Document,disk:Document,base:Document|null,options:Policy){
    check(valid(local) && valid(disk) && (base===null || valid(base)));
    const {projectionVersion,privateIdentifiers,includePrivate=false,stripScripts=false,excluded}=options;
    check(projectionVersion===undefined || projectionVersion===1);
    check(typeof includePrivate==='boolean' && typeof stripScripts==='boolean' &&
      (privateIdentifiers===undefined || Array.isArray(privateIdentifiers) && privateIdentifiers.every(TAChatPresets.isId)) &&
      (excluded===undefined || record(excluded) && Array.isArray(excluded.identifiers) && excluded.identifiers.every(TAChatPresets.isId) &&
        Array.isArray(excluded.anchors) && excluded.anchors.every(a=>record(a) && TAChatPresets.isId(a.scopeId) &&
          TAChatPresets.isId(a.identifier) && [a.before,a.after].every(key=>key===null || TAChatPresets.isId(key)))));
    const policy={projectionVersion,privateIdentifiers,includePrivate,stripScripts,excluded};
    const hidden=local.meta.noSendIdentifiers,prior=privateIdentifiers ?? excluded?.identifiers ?? base?.meta.noSendIdentifiers ?? [];
    const visible=publicView(local,policy);
    // An old binding may contain a complete, private local document. Project
    // that ancestor too. Native JSON baselines do not have private metadata.
    const common=base && base.meta.noSendIdentifiers.length?publicView(base,policy):base;
    const refs=anchors(local),changes:Change[]=[];
    const hasPrompt=(doc:Document|null,id:Id)=>doc?.prompts.some(p=>sameId(p.identifier,id));
    const conflicts=anchorConflicts(local,disk,base,refs,excluded?.anchors ?? []);
    const split=splitExtensions(local,disk,base);
    for(const level of ['rawParams','extensions','prompts','prompt_order'] as const){
      if(level==='extensions' && !split)continue;
      const section=level==='extensions'?'rawParams':level;
      const left=collect(visible,level),right=collect(disk,level),ancestor=common?collect(common,level):new Map<string,unknown>();
      const original=collect(local,level);
      for(const id of new Set([...original.keys(),...right.keys()])){
        if(split && level==='rawParams' && id==='extensions')continue;
        const a=left.get(id),b=right.get(id),c=ancestor.get(id);
        const first=comparable(section,a),second=comparable(section,b),different=!equal(first,second);
        const locked=section==='prompts' && contains(local.meta.lockedIdentifiers,id);
        let protection:Change['protection'];
        if(section==='prompts'){
          const secret=contains(hidden,id),wasPrivate=contains(prior,id);
          if(secret!==wasPrivate && (wasPrivate || hasPrompt(base,id)))protection='visibility';
          else if(secret && (b!==undefined || includePrivate && c!==undefined) && different)protection='private';
          else protection=conflicts.prompts.get(id);
        }else if(section==='prompt_order'){
          const scope=original.get(id) as TAChatPresets.Scope|undefined;
          const destination=b as TAChatPresets.Scope|undefined;
          const anchor=conflicts.scopes.get(id);
          const here=refs.filter(r=>sameId(r.scopeId,id));
          if(anchor==='anchor' || !anchor && scope && different && here.length &&
              !reinsert(scope,destination,here))protection='anchor';
          if(!protection && destination?.order.some(r=>contains(hidden,r.identifier)) && different)
            protection='private';
          if(!protection && scope && scope!==a && different){
            for(const {row,shown,target} of excludedRows(scope,a as TAChatPresets.Scope,destination)){
              if(!target || collides(row,shown,target)){protection='omitted';break;}
            }
          }
          if(!protection)protection=anchor;
        }
        if(!protection && different && collides(original.get(id),a,b))protection='omitted';
        if(!different && !protection)continue;
        const parent=comparable(section,c);
        const kind=!base || protection?'conflict':equal(first,parent)?'disk':equal(second,parent)?'local':'conflict';
        const path=level==='extensions'?['rawParams','extensions',id]:[section,id];
        changes.push({key:address(path),path,section,id,local:original.get(id),disk:b,base:c,kind,locked,
          localPresent:original.has(id),diskPresent:right.has(id),basePresent:ancestor.has(id),
          ...(section==='prompts' && {affectedScopes:TAChatPresetStitch.referencingScopes(id,local,disk,base)}),
          ...(protection && {protection})});
      }
    }
    return {local,disk,base,policy,changes};
  }
  export function plan(local:Document,disk:Document,base:Document|null=null,options:Policy={}){
    return structuredClone(compare(local,disk,base,options));
  }
  type Reference={scopeId:Id;identifier?:Id;field:'order'|'members'|'enable'|'disable'|'toggleableIdentifiers'|'scope';
    ownerId?:Id;reason:'missing'|'unlisted'|'fixed'|'scope'};
  // A valid ST file can still contain references to deleted or retyped
  // definitions. Only prune known v1 fields, and only on explicit request.
  function references(doc:Document,clean:boolean,shortcutScope?:Id){
    check(valid(doc));
    const issues:Reference[]=[],result=clean?structuredClone(doc):doc;
    const byId=new Map(result.prompts.map(p=>[String(p.identifier),p]));
    const scopes=new Map(result.prompt_order.map(s=>[String(s.character_id),s]));
    // A split reviews only existing shortcuts in one scope. Keep all order
    // rows and unrelated scopes, even if they already have broken references.
    if(shortcutScope===undefined)for(const row of result.prompt_order){
      const order=row.order.filter(({identifier})=>{
        if(byId.has(String(identifier)))return true;
        issues.push({scopeId:row.character_id,identifier,field:'order',reason:'missing'});
        return false;
      });
      if(clean)row.order=order;
    }
    const {config}=TAChatPresetUIMeta.read(result);
    if(config){
      const retained=config.scopes.filter(settings=>{
        const {scopeId}=settings,scope=scopes.get(String(scopeId));
        if(shortcutScope!==undefined && (!scope || !sameId(scopeId,shortcutScope)))return true;
        if(!scope){
          issues.push({scopeId,field:'scope',reason:'scope'});
          return false;
        }
        const listed=new Set(scope.order.map(r=>String(r.identifier)));
        function inspect(ids:Id[],field:Reference['field'],ownerId?:Id){
          return ids.filter(identifier=>{
            const id=String(identifier),p=byId.get(id);
            const reason=!p?'missing':!listed.has(id)?'unlisted':
              TAChatPresetStitch.isMarker(p) || TAChatPresetStitch.isSeparator(p)?'fixed':null;
            if(!reason)return true;
            issues.push({scopeId,identifier,field,ownerId,reason});return false;
          });
        }
        const allowed=inspect(settings.toggleableIdentifiers,'toggleableIdentifiers');
        for(const g of settings.groups){
          const members=inspect(g.members,'members',g.id);
          if(clean)g.members=members;
        }
        for(const p of settings.presets){
          const enable=inspect(p.enable,'enable',p.id),disable=inspect(p.disable,'disable',p.id);
          if(clean){p.enable=enable;p.disable=disable;}
        }
        if(clean){
          settings.toggleableIdentifiers=allowed;
          settings.groups=settings.groups.filter(g=>g.members.length);
          settings.presets=settings.presets.filter(p=>p.enable.length || p.disable.length);
        }
        return true;
      });
      if(clean)config.scopes=retained;
    }
    if(clean && shortcutScope!==undefined)check(valid(result));
    return {result,issues};
  }
  export const auditReferences=(doc:Document,shortcutScope?:Id)=>references(doc,false,shortcutScope).issues;
  export const cleanReferences=(doc:Document,shortcutScope?:Id)=>references(doc,true,shortcutScope).result;
  export function merge(preview:ReturnType<typeof plan>,choices:Record<string,Side>={}){
    const {local,disk,policy,changes}=compare(preview.local,preview.disk,preview.base,preview.policy);
    const result=structuredClone(local),refs=anchors(local);
    for(const change of changes){
      const {section,id,key,kind,locked}=change;
      const choice=Object.hasOwn(choices,key)?choices[key]:locked && kind!=='conflict'?'local':kind;
      check(choice==='local' || choice==='disk','sync.unresolved');
      if(choice==='local')continue;
      check(!locked,'chatPreset.locked');
      // Without a stable location, require local order or a new preview after
      // the user has moved the private rows. Never guess a replacement slot.
      check(canUseDisk(change),'sync.unresolved');
      if(section==='rawParams'){
        const fields=change.path.length===3?(result.rawParams.extensions ??= {}) as Fields:result.rawParams;
        if(!change.diskPresent)delete fields[id];
        else fields[id]=structuredClone(change.disk);
      }else if(section==='prompts'){
        const i=result.prompts.findIndex(p=>sameId(p.identifier,id));
        const next=structuredClone(disk.prompts.find(p=>sameId(p.identifier,id)));
        if(!next){
          check(!contains(local.meta.noSendIdentifiers,id),'sync.unresolved');
          if(i>=0)result.prompts.splice(i,1);
        }else if(i<0)result.prompts.push(next);
        else result.prompts[i]=next;
      }else{
        const i=result.prompt_order.findIndex(s=>sameId(s.character_id,id));
        const next=structuredClone(disk.prompt_order.find(s=>sameId(s.character_id,id)));
        if(i<0){if(next)result.prompt_order.push(next);}
        else if(!next)result.prompt_order.splice(i,1);
        else{
          const restored=reinsert(result.prompt_order[i]!,next,refs.filter(r=>sameId(r.scopeId,id)));
          check(restored,'sync.unresolved');
          result.prompt_order[i]=restored;
        }
      }
    }
    if(record(result.rawParams.extensions) && !Object.keys(result.rawParams.extensions).length &&
      !Object.hasOwn(disk.rawParams,'extensions') && changes.some(c=>c.path.length===3))
      delete result.rawParams.extensions;
    if(local.meta.noSendIdentifiers.length || policy.stripScripts)preserveExcluded(local,publicView(local,policy),result);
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
