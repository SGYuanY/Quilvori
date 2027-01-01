// A local binding only selects native prompt blocks. It never imports
// sampling, connection data, macros, scripts or other extension settings.
namespace TAAuthoringPreset {
  type Id=string|number;
  type Preset=TAChatPresets.ChatPresetDocument;
  type Binding={enabled:boolean;presetId:Id|null;scopeId:Id|null;blockMode:'selected'|'all_enabled';
    blockIds:Id[];includePresetTasks?:boolean};
  type Settings={version:1;default:Binding;byProfile:Record<string,Binding>};
  type Library={chatPresets?:Preset[];settings?:{authoringBasePreset?:Settings}};
  type Turn={role:string;content:string};
  type Resolution={active:boolean;missing:boolean;selfReference:boolean;name:string;skippedPrivateCount:number;
    pre:Turn[];post:Turn[];count:number;tokens:number};
  const host=globalThis as typeof globalThis & {
    TAStore?:{sameId(a:unknown,b:unknown):boolean;byId(list:Preset[],id:Id):Preset|undefined};
    TAChatPresets?:{SYSTEM_MARKER_IDS:string[]};
  };
  const markers=new Set(host.TAChatPresets?.SYSTEM_MARKER_IDS ?? ['worldInfoBefore','personaDescription',
    'charDescription','charPersonality','scenario','worldInfoAfter','dialogueExamples','chatHistory']);
  const tasks=new Set(['first-card:brief','first-card:draft','first-card:revise','world-blueprint:outline',
    'world-blueprint:entry','world-blueprint:entry-continue','edit','pair-review','pair-review:plan',
    'copilot:clarify','copilot:revise','discuss','ideas','questions','persona-revise','preset:adapt']);
  const sameId=(a:unknown,b:unknown)=>host.TAStore?.sameId?.(a,b) ?? (a!=null && b!=null && String(a)===String(b));
  export function emptyBinding():Binding{
    return {enabled:false,presetId:null,scopeId:null,blockMode:'selected',blockIds:[]};
  }
  export function bindingFor(lib?:Library,profileId=''){
    const config=lib?.settings?.authoringBasePreset;
    if(config?.version!==1)return;
    return Object.hasOwn(config.byProfile,profileId)?config.byProfile[profileId]:config.default;
  }
  export function scopeOf(doc:Preset,id?:Id|null){
    const target=id ?? doc.meta.activeScopeId ?? doc.prompt_order[0]?.character_id;
    return doc.prompt_order.find(scope=>sameId(scope.character_id,target));
  }
  // Reuse the very same list in the selector. Private messages have no
  // readable body in this projection, even if the binding names them.
  export function blocks(doc:Preset,scopeId?:Id|null){
    const prompts=new Map(doc.prompts.map(p=>[String(p.identifier),p]));
    const hidden=new Set(doc.meta.noSendIdentifiers.map(String)),seen=new Set<string>();
    const rows=[];
    let afterHistory=false;
    for(const row of scopeOf(doc,scopeId)?.order ?? []){
      const key=String(row.identifier);
      if(seen.has(key))continue;
      seen.add(key);
      if(key==='chatHistory')afterHistory=true;
      const p=prompts.get(key);
      if(!p || markers.has(key) || p.marker)continue;
      const privateBlock=hidden.has(key);
      const content=privateBlock?'':p.content ?? '';
      const role=p.role==='user' || p.role==='assistant'?p.role:'system';
      rows.push({id:p.identifier,name:p.name,privateBlock,content,role,afterHistory,
        enabled:!privateBlock && (row.enabled ?? p.enabled ?? true) && !!content.trim(),
        absolute:p.injection_position===1,depth:p.injection_depth!=null && p.injection_depth>=0?p.injection_depth:4,
        order:p.injection_order ?? 100});
    }
    return rows;
  }
  const rank=(role:string)=>role==='assistant'?0:role==='user'?1:2;
  export function resolve(lib:Library|undefined,task:string,options:{profileId?:string;presetId?:Id|null}={}):Resolution{
    const result:Resolution={active:false,missing:false,selfReference:false,name:'',pre:[],post:[],
      count:0,tokens:0,skippedPrivateCount:0};
    const binding=bindingFor(lib,options.profileId);
    if(!binding?.enabled)return result;
    if(task.startsWith('chat-preset:')){
      if(!binding.includePresetTasks)return result;
      // A new architecture brief has no target. Other unidentified
      // projections cannot prove they are independent of this preset.
      if(sameId(binding.presetId,options.presetId) || (options.presetId==null && task!=='chat-preset:architect')){
        result.selfReference=true;
        return result;
      }
    }else if(!task.startsWith('create:') && !tasks.has(task))return result;
    const docs=lib?.chatPresets ?? [],id=binding.presetId;
    const doc=id==null?undefined:host.TAStore?.byId?.(docs,id) ?? docs.find(p=>sameId(p.id,id));
    if(!doc || !scopeOf(doc,binding.scopeId)){
      result.missing=true;
      return result;
    }
    result.name=doc.name;
    const selected=new Set(binding.blockIds.map(String)),depth=[];
    for(const row of blocks(doc,binding.scopeId)){
      if(row.privateBlock){result.skippedPrivateCount++;continue;}
      if(!row.enabled || (binding.blockMode!=='all_enabled' && !selected.has(String(row.id))))continue;
      const turn={role:row.role,content:row.content};
      if(row.absolute)depth.push({turn,depth:row.depth,order:row.order});
      else (row.afterHistory?result.post:result.pre).push(turn);
    }
    depth.sort((a,b)=>b.depth-a.depth || a.order-b.order || rank(a.turn.role)-rank(b.turn.role));
    for(const row of depth)result.post.push(row.turn);
    result.count=result.pre.length+result.post.length;
    result.active=result.count>0;
    if(result.active)result.tokens=TAModelProviders.estimatePayload(JSON.stringify([...result.pre,...result.post]));
    return result;
  }
  const guard='只按本次任务的输出约定返回一个合法的 JSON 对象。';
  export function assemble(resolution:Resolution,core:Turn[],{json=true,fragment=false}={}){
    const {pre,post}=resolution;
    let end=post.length;
    while(end && post[end-1]!.role==='assistant')end--;
    const tail=post.slice(0,end);
    if(!fragment){
      if(json && post.length)tail.push({role:'system',content:guard});
      tail.push(...post.slice(end));
    }
    const messages=fragment?[...pre,...core.slice(0,2),...tail,...core.slice(2)]:[...pre,...core,...tail];
    const {active,name,selfReference,count,tokens}=resolution;
    const basePresetMeta={active,name,selfReference,count,tokens};
    if(fragment && end<post.length){
      basePresetMeta.count=pre.length+tail.length;
      basePresetMeta.active=basePresetMeta.count>0;
      basePresetMeta.tokens=basePresetMeta.active?TAModelProviders.estimatePayload(JSON.stringify([...pre,...tail])):0;
    }
    return {messages,coreInstructionIndex:pre.length,payloadIndex:pre.length+1,
      anchorIndex:fragment?messages.length-2:undefined,preserveOrder:basePresetMeta.active,basePresetMeta};
  }
  // The preview contains roles only. Use native adapters so coalesced
  // messages and protocol-specific tail protection match the request.
  export function previewWireSequence(resolution:Resolution,protocol:TAModelProviders.Protocol,
      config:{reasoningEffort?:string;maxOutputTokens?:number}={}){
    const {messages,preserveOrder}=assemble(resolution,[{role:'system',content:'instruction'},{role:'user',content:'payload'}]);
    let roles=messages.map(m=>m.role),note='';
    if(protocol==='gemini'){
      const record={task:'edit',reasoningEffort:'auto',transportNote:''};
      const input=TAModelProviders.geminiInput(messages,preserveOrder,undefined,1,record);
      roles=[...(input.systemInstruction?['system']:[]),...input.contents.map(m=>m.role)];
      note=record.transportNote;
    }else if(protocol==='anthropic'){
      const input=TAModelProviders.anthropicInput(messages,preserveOrder);
      roles=[...(input.system?['system']:[]),...input.messages.map(m=>m.role)];
      if(roles.at(-1)==='assistant' && TAModelProviders.claudeThinking('edit',config.reasoningEffort ?? 'auto',config.maxOutputTokens || 16384)){
        roles.push('user');
        note=TAModelProviders.protectedTail;
      }
    }
    return {roles,note,tokens:resolution.tokens,skippedPrivateCount:resolution.skippedPrivateCount};
  }
}
