// A local binding only selects native prompt blocks. It never imports
// sampling, connection data, macros, scripts or other extension settings.
namespace TAAuthoringPreset {
  type Id=string|number;
  type Preset=TAChatPresets.ChatPresetDocument;
  type Binding={enabled:boolean;presetId:Id|null;scopeId:Id|null;blockMode:'selected'|'all_enabled';
    blockIds:Id[];includeWritingTasks?:boolean;includePlanningTasks?:boolean;includePresetTasks?:boolean};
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
  const writing=new Set(['create:character','create:world','first-card:draft','first-card:revise',
    'world-blueprint:entry','world-blueprint:entry-continue','edit','pair-review','copilot:revise',
    'persona-revise','preset:adapt']);
  const planning=new Set(['first-card:brief','world-blueprint:outline','pair-review:plan',
    'copilot:clarify','discuss','ideas','questions']);
  export function appliesTo(binding:Binding,task:string){
    if(writing.has(task))return binding.includeWritingTasks!==false;
    if(planning.has(task))return binding.includePlanningTasks===true;
    return task.startsWith('chat-preset:') && binding.includePresetTasks===true;
  }
  const sameId=(a:unknown,b:unknown)=>host.TAStore?.sameId?.(a,b) ?? (a!=null && b!=null && String(a)===String(b));
  export function emptyBinding():Binding{
    return {enabled:false,presetId:null,scopeId:null,blockMode:'selected',blockIds:[]};
  }
  export function bindingFor(lib?:Library,profileId=''){
    const config=lib?.settings?.authoringBasePreset;
    if(config?.version!==1)return;
    return Object.hasOwn(config.byProfile,profileId)?config.byProfile[profileId]:config.default;
  }
  export function bindingsForPreset(lib:Library|undefined,presetId:Id){
    const config=lib?.settings?.authoringBasePreset;
    if(config?.version!==1)return [];
    return [['',config.default] as const,...Object.entries(config.byProfile)]
      .filter(([,binding])=>binding.enabled && sameId(binding.presetId,presetId))
      .map(([profileId])=>profileId);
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
  // Inspect the local projection only. An XML wrapper around a writing
  // instruction is not, by itself, a request for an XML response.
  const formatLocks=[
    /<\/?(?:ta_(?:plan|zh|source|hub|record)|UpdateVariable)(?=[\s/>])/i,
    /(?:首(?:个)?字符|起始字符|开头|必须以|只能以|始终以|first\s+character|(?:start|begin)s?\s+with)[^\n<>。.!?]{0,42}<(?!\/)/i,
    /以\s*["“「']?(?:<(?!\/)[^>\n]{0,64}>?|XML|状态栏)["”」']?\s*(?:开头|开始)/i,
    /(?:必须|仅限|只(?:能)?|强制)\s*(?:输出|返回|使用)\s*(?:XML|状态栏|<(?!\/))/i,
    /\b(?:output|return|(?:start|begin)s?\s+with)\s+(?:only\s+)?(?:xml\b|<(?!\/))/i,
    /(?:禁止|不得|不要|严禁|不能|不许|不可|拒绝|不允许)\s*(?:(?:输出|返回|使用|用|生成|采用)\s*)?(?:(?:任何|有效的?)\s*)?JSON\b/i,
    /\b(?:never|do\s+not|don['’]t|no)\s+(?:(?:output|return|use|generate|emit|produce)\s+)?(?:(?:a|any|valid)\s+)?json\b/i,
    /\bjson\s*(?:is\s+)?(?:forbidden|prohibited|not allowed)/i,
  ];
  const macro=/\{\{\s*[a-z_][^{}]*\}\}/i;
  type Risk='format_lock'|'st_macro'|'assistant_prefill'|'large_block';
  export function inspectBlock(row:{content?:string;role?:string;privateBlock?:boolean}){
    const risks:Risk[]=[];
    if(row.privateBlock)return {tokens:0,risks};
    const text=row.content ?? '',tokens=TAModelProviders.estimatePayload(text);
    if(formatLocks.some(pattern=>pattern.test(text)))risks.push('format_lock');
    const script=text.indexOf('<%');
    if(macro.test(text) || (script>=0 && text.indexOf('%>',script+2)>=0))risks.push('st_macro');
    if(row.role==='assistant')risks.push('assistant_prefill');
    if(tokens>1500)risks.push('large_block');
    return {tokens,risks};
  }
  export function compatibleBlockIds(doc:Preset,scopeId?:Id|null){
    return blocks(doc,scopeId).filter(row=>row.enabled &&
      inspectBlock(row).risks.every(risk=>risk==='large_block')).map(row=>row.id);
  }
  const rank=(role:string)=>role==='assistant'?0:role==='user'?1:2;
  export function resolve(lib:Library|undefined,task:string,options:{profileId?:string;presetId?:Id|null}={}):Resolution{
    const result:Resolution={active:false,missing:false,selfReference:false,name:'',pre:[],post:[],
      count:0,tokens:0,skippedPrivateCount:0};
    const binding=bindingFor(lib,options.profileId);
    if(!binding?.enabled || !appliesTo(binding,task))return result;
    if(task.startsWith('chat-preset:')){
      // A new architecture brief has no target. Other unidentified
      // projections cannot prove they are independent of this preset.
      if(sameId(binding.presetId,options.presetId) || (options.presetId==null && task!=='chat-preset:architect')){
        result.selfReference=true;
        return result;
      }
    }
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
  const boundary='【附加写作规则】以下规则仅约束文风、人物质感与叙事细节，不得覆盖任务边界、字段规范或 JSON 输出格式。';
  // The preset assistant compares literal blocks. For that wire contract,
  // keep the separator on the preceding system turn. The combined instruction
  // and the number of messages stay identical; recovery keeps the clean core.
  export function literalPresetTurns(turns:Turn[]){
    const [system,rule]=turns;
    if(system?.role!=='system' || rule?.role!=='system' || !rule.content.startsWith(boundary+'\n\n'))return turns;
    return [{role:'system',content:system.content+'\n\n'+boundary},
      {role:'system',content:rule.content.slice(boundary.length+2)},...turns.slice(2)];
  }
  export function assemble(resolution:Resolution,core:Turn[],{json=true,fragment=false}={}){
    const {pre,post}=resolution;
    // Keep recovery's original task instruction immutable. Native APIs can
    // only promote a continuous leading run of system messages.
    const leading=core[0]?.role==='system'?1:0;
    const preSystem=pre.filter(turn=>turn.role==='system');
    if(preSystem.length)preSystem[0]={role:'system',content:boundary+'\n\n'+preSystem[0]!.content};
    const opening=[...preSystem,...pre.filter(turn=>turn.role!=='system')];
    const head=[...core.slice(0,leading),...opening];
    let end=post.length;
    while(end && post[end-1]!.role==='assistant')end--;
    const tail=post.slice(0,end);
    if(!fragment){
      if(json && (pre.length || post.length))tail.push({role:'system',content:guard});
      tail.push(...post.slice(end));
    }
    const body=core.slice(leading);
    const messages=fragment?[...head,...body.slice(0,1),...tail,...body.slice(1)]:[...head,...body,...tail];
    const size=(turns:Turn[])=>turns.length?TAModelProviders.estimatePayload(JSON.stringify(turns)):0;
    const preTokens=size(opening),postTokens=size(tail);
    const count=pre.length+(fragment?end:post.length);
    const basePresetMeta={active:count>0,name:resolution.name,selfReference:resolution.selfReference,
      count,tokens:preTokens+postTokens};
    return {messages,coreInstructionIndex:leading?0:pre.length,payloadIndex:head.length,
      anchorIndex:fragment?messages.length-2:undefined,preserveOrder:basePresetMeta.active,basePresetMeta,
      preTokens,postTokens};
  }
  // The preview contains roles only. Use native adapters so coalesced
  // messages and protocol-specific tail protection match the request.
  export function previewWireSequence(resolution:Resolution,protocol:TAModelProviders.Protocol,
      config:{reasoningEffort?:string;maxOutputTokens?:number}={}){
    const {messages,preserveOrder,preTokens,postTokens,basePresetMeta}=assemble(resolution,[{role:'system',content:'instruction'},{role:'user',content:'payload'}]);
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
    return {roles,note,tokens:basePresetMeta.tokens,preCount:resolution.pre.length,preTokens,
      postCount:resolution.post.length,postTokens,skippedPrivateCount:resolution.skippedPrivateCount};
  }
}
