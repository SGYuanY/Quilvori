// Model inputs are capabilities, not arbitrary JSON. Only these projectors
// can mint one. Nothing about its authority travels in the wire object.
namespace TAChatPresetAI {
  type Document=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Row=Record<string,unknown>;
  const {sameId,isId,valid,hasSensitiveData}=TAChatPresets;
  const {scopeOf,isMarker,isSeparator}=TAChatPresetStitch;
  const object=(v:unknown):v is Row=>!!v && typeof v==='object' && !Array.isArray(v);
  const wellFormed=(v:unknown):v is string=>typeof v==='string' && !/[\ud800-\udfff]/u.test(v);
  const text=(v:unknown):v is string=>wellFormed(v) && !!v.trim();
  function check(condition:unknown,code='chatPreset.private'):asserts condition {
    if(!condition)throw Object.assign(Error(code),{code});
  }
  type Descriptor={mode?:string;stable:readonly string[];cap:number;minimum:number;diagnostic?:boolean};
  const legacyKeys=['prompts','order'];
  const tasks=new Map<string,Descriptor>([
    ['chat-preset:explain',{stable:legacyKeys,cap:4096,minimum:512}],
    ['chat-preset:revise',{stable:legacyKeys,cap:16384,minimum:1024}],
    ['chat-preset:diagnose',{stable:['scopeId','order','prompts','catalog'],cap:6144,minimum:1024,diagnostic:true}],
  ]);
  export function isPresetTask(task:string,mode?:unknown){
    return tasks.has(task) && tasks.get(task)!.mode===mode;
  }
  function descriptor(task:string,mode?:unknown){
    check(isPresetTask(task,mode));
    return tasks.get(task)!;
  }
  export const stableKeys=(task:string)=>[...descriptor(task).stable];
  export const outputBudget=(task:string,input?:Row)=>descriptor(task,input?.mode).cap;
  export const minimumText=(task:string)=>descriptor(task).minimum;
  export const isDiagnostic=(task:string)=>tasks.get(task)?.diagnostic===true;
  export function describeScope(task:string,input:Row,tr:(key:string,vars:Record<string,Id>)=>string){
    const count=Array.isArray(input?.prompts)?input.prompts.length:0;
    if(!isDiagnostic(task))return tr('chatPreset.sent',{count});
    return tr('chatPreset.diagnosticScope',{scope:isId(input?.scopeId)?input.scopeId:'—',
      count,catalog:Array.isArray(input?.catalog)?input.catalog.length:0});
  }

  type Binding={task:string;mode?:string;revision:string;scopeId:Id;visibleIds:Set<string>;writableIds:Set<string>;
    serialized:string;source:Document;privateText:string[]};
  const projections=new WeakMap<object,Binding>();
  function revision({id,meta,prompts,prompt_order}:Document,scopeId:Id){
    const scope=prompt_order.find(row=>sameId(row.character_id,scopeId));
    return JSON.stringify([id,meta.updatedAt,meta.activeScopeId,meta.noSendIdentifiers,meta.lockedIdentifiers,
      prompts.map(p=>p.identifier),scope?.order.map(row=>[row.identifier,row.enabled])]);
  }
  // Compare text values, not the serialized envelope. A private block named
  // "identifier" must not match every key in the public schema.
  function checkCopies(value:unknown,privateText:string[]){
    if(!privateText.length)return;
    if(typeof value==='string')check(!privateText.some(s=>value.includes(s)));
    else if(value && typeof value==='object'){
      for(const item of Object.values(value))checkCopies(item,privateText);
    }
  }
  function source(preset:Document,options:{scopeId?:Id;mode?:unknown}){
    check(options.mode===undefined);
    const {sanitized}=TAChatPresets.stripSensitiveFields(preset);
    check(valid(sanitized),'chatPreset.private');
    const scope=scopeOf(sanitized,options.scopeId);
    const {noSendIdentifiers,lockedIdentifiers}=sanitized.meta;
    const privateIds=new Set(noSendIdentifiers.map(String));
    const hidden=sanitized.prompts.filter(p=>privateIds.has(String(p.identifier)));
    const visible=new Map(sanitized.prompts.filter(p=>!privateIds.has(String(p.identifier))).map(p=>[String(p.identifier),p]));
    const order=scope.order.flatMap(row=>{
      const p=visible.get(String(row.identifier));
      return p?[{identifier:p.identifier,enabled:row.enabled ?? p.enabled ?? true}]:[];
    });
    // Common short words and isolated macros are not evidence of a paste.
    const distinctive=hidden.map(p=>p.content?.trim() ?? '').filter(s=>s.length>=8 && !/^\{\{[^{}]+\}\}$/.test(s));
    function bind<T extends object>(task:string,input:T,writable:Id[],privateText:string[]){
      check(!hasSensitiveData(input));
      projections.set(input,{task,mode:descriptor(task).mode,revision:revision(preset,scope.character_id),scopeId:scope.character_id,
        visibleIds:new Set(visible.keys()),writableIds:new Set(writable.map(String)),
        serialized:JSON.stringify(input),source:preset,privateText});
      return input;
    }
    return {sanitized,scope,lockedIdentifiers,visible,order,distinctive,bind};
  }
  export function projectLegacy(preset:Document,options:{scopeId?:Id;selectedIdentifiers?:Id[];instruction?:string;mode?:unknown}={}){
    const {lockedIdentifiers,visible,order,distinctive,bind}=source(preset,options);
    const locks=new Set(lockedIdentifiers.map(String));
    const prompts=[...visible.values()].map(p=>({
      identifier:p.identifier,name:p.name ?? '',role:p.role ?? 'system',marker:isMarker(p),
      content:isMarker(p)?'':p.content ?? '',locked:locks.has(String(p.identifier)),
      injection_position:p.injection_position ?? 0,injection_depth:p.injection_depth ?? 4,
      injection_order:p.injection_order ?? 100,injection_trigger:[...p.injection_trigger ?? []],
    }));
    check(options.selectedIdentifiers===undefined || Array.isArray(options.selectedIdentifiers),'chatPreset.private');
    const selectedIdentifiers=[...options.selectedIdentifiers ?? []];
    check(selectedIdentifiers.every(id=>isId(id) && prompts.some(p=>sameId(id,p.identifier) && !p.locked && !p.marker)) &&
      new Set(selectedIdentifiers.map(String)).size===selectedIdentifiers.length,'chatPreset.private');
    const input={prompts,order,selectedIdentifiers,instruction:options.instruction ?? ''};
    // Public authored bodies may deliberately share a phrase or macro.
    const privateText=distinctive.filter(s=>!prompts.some(p=>p.content.includes(s)));
    check(typeof input.instruction==='string' && !privateText.some(s=>input.instruction.includes(s)));
    return bind(selectedIdentifiers.length?'chat-preset:revise':'chat-preset:explain',input,selectedIdentifiers,privateText);
  }

  // This report has no numeric response fields. Only explicitly declared
  // counters may be converted. Never reinterpret an identifier or a quote.
  function safeCount(value:unknown){
    const count=typeof value==='string' && /^(?:0|[1-9]\d*)$/.test(value)?Number(value):value;
    return typeof count==='number' && Number.isSafeInteger(count) && count>=0?count:undefined;
  }
  function statistics(value:unknown){
    const summary:Record<string,number>={};
    if(object(value))for(const key of ['blocks','matches','hits','total']){
      const n=safeCount(value[key]);
      if(n!==undefined)summary[key]=n;
    }
    return summary;
  }
  const excerptLimit=4096;
  type Options={scopeId?:Id;mode?:unknown;trigger?:string;instruction?:string;focus?:string;clicheSummary?:unknown};
  export function projectDiagnose(preset:Document,options:Options={}){
    const {sanitized,scope,visible,order,distinctive,bind}=source(preset,options);
    const {trigger='normal',instruction='',focus=''}=options;
    check(text(trigger) && typeof instruction==='string' && typeof focus==='string');
    // A private backup does not make the original private. Compare with
    // complete public definitions before clipping or omitting their bodies.
    const definitions=[...visible.values()];
    const privateText=distinctive.filter(s=>!definitions.some(p=>p.content?.includes(s) || p.name?.includes(s)));
    checkCopies({trigger,focus,instruction},privateText);
    // Resolve the optional assembly module only on this path. Library and
    // backup workers also load the preset decoder without the assembler.
    const scopeId=scope.character_id;
    const {effective,bypass,separators,lanes}=TAChatPresetAssembly.analyzeEffectiveStructure(sanitized,{scopeId,trigger});
    const enabled=new Map<string,boolean>();
    for(const row of order)if(!enabled.has(String(row.identifier)))enabled.set(String(row.identifier),row.enabled);
    const app=globalThis as typeof globalThis & {TAContext?:{estimate(value:string):{chars:number;tokens:number}}};
    function metadata(item:typeof effective[number],catalogOnly=false){
      const {identifier,name,role,marker,position,depth,order,triggers,chars,tokens,reasons}=item;
      const p=visible.get(String(identifier))!;
      // In the local flow excluded blocks contribute zero. The catalog
      // describes their authored size, without transmitting their bodies.
      const size=catalogOnly && !marker && p.content?app.TAContext?.estimate(p.content):undefined;
      return {identifier,name,role,enabled:enabled.get(String(identifier)) ?? p.enabled ?? true,marker,
        position,depth,order,triggers:[...triggers],chars:size?.chars ?? chars,tokens:size?.tokens ?? tokens,
        reasons:reasons.length?[...reasons]:isSeparator(p)?['separator']:marker?['marker']:[]};
    }
    const prompts=effective.map(item=>{
      const body=visible.get(String(item.identifier))!.content ?? '';
      const content=body.slice(0,excerptLimit).replace(/[\ud800-\udbff]$/,'');
      return {...metadata(item),content,...(content.length<body.length?{truncated:true}:{})};
    });
    const sent=new Set(prompts.map(p=>String(p.identifier)));
    const catalog=[...bypass,...separators,...lanes.map(l=>l.marker)].filter(item=>{
      const id=String(item.identifier);
      if(!visible.has(id) || sent.has(id) || item.reasons.includes('duplicate'))return false;
      sent.add(id);
      return true;
    }).map(item=>metadata(item,true));
    const input={scopeId,order,prompts,catalog,trigger,focus,instruction,clicheSummary:statistics(options.clicheSummary)};
    return bind('chat-preset:diagnose',input,[],privateText);
  }
  type Projection=ReturnType<typeof projectLegacy>|ReturnType<typeof projectDiagnose>;
  export function checkInput<T extends object>(task:string,input:T){
    const binding=projections.get(input);
    check(binding && binding.task===task && isPresetTask(task,binding.mode) && !('mode' in input) &&
      binding.revision===revision(binding.source,binding.scopeId) && !hasSensitiveData(input) && binding.serialized===JSON.stringify(input));
    return input;
  }
  // Also check the original envelope, before discarding explanatory notes.
  export function checkResponse(task:string,raw:unknown,input:Projection){
    checkInput(task,input);
    check(object(raw) && !hasSensitiveData(raw),'chatPreset.response');
    checkCopies(raw,projections.get(input)!.privateText);
  }
  const fields=new Set(['severity','category','title','detail','identifiers','evidence','evidenceStatus','suggestion']);
  const severities=new Set(['high','medium','low','info']);
  const categories=new Set(['conflict','redundancy','order','macro','token_bloat','cliche','other']);
  function report(raw:Row,input:ReturnType<typeof projectDiagnose>,binding:Binding){
    check(Object.keys(raw).length===2 && text(raw.summary) && Array.isArray(raw.findings),'chatPreset.response');
    const findings:Row[]=[],omitted:{index:number;reason:string}[]=[];
    const bodies=new Map(input.prompts.filter(p=>!p.truncated).map(p=>[String(p.identifier),p.content]));
    for(const [index,row] of raw.findings.entries()){
      if(!object(row) || !Object.keys(row).every(key=>fields.has(key)) ||
        !text(row.severity) || !severities.has(row.severity) || !text(row.category) || !categories.has(row.category) ||
        !text(row.title) || !text(row.detail) || !text(row.suggestion) ||
        (row.evidence!=null && !wellFormed(row.evidence)) ||
        ('evidenceStatus' in row && row.evidenceStatus!=='observed' && row.evidenceStatus!=='unverified') ||
        ('identifiers' in row && !Array.isArray(row.identifiers))){
        omitted.push({index,reason:'format'});continue;
      }
      const ids:unknown[]=Array.isArray(row.identifiers)?row.identifiers:[];
      if(!ids.every(id=>isId(id) && binding.visibleIds.has(String(id))) || new Set(ids.map(String)).size!==ids.length){
        omitted.push({index,reason:'scope'});continue;
      }
      // A cropped excerpt or a title in the catalog cannot substantiate a
      // claim about the full text. Only a verbatim quote can be observed.
      const {evidence:quote,...finding}=row;
      const quoted=text(quote);
      const observed=row.evidenceStatus==='observed' && quoted && ids.length>0 &&
        ids.every(id=>bodies.has(String(id))) && ids.some(id=>bodies.get(String(id))!.includes(quote));
      if(quoted)finding.evidence=quote;
      finding.evidenceStatus=observed?'observed':'unverified';
      findings.push(finding);
    }
    check(!raw.findings.length || findings.length,'chatPreset.response');
    return {summary:raw.summary,findings,...(omitted.length?{omitted}:{})};
  }
  export function validateResponse(task:string,raw:unknown,input:Projection){
    checkResponse(task,raw,input);
    const binding=projections.get(input)!;
    check(object(raw),'chatPreset.response');
    if(isDiagnostic(task) && 'catalog' in input)return report(raw,input,binding);
    check(Object.keys(raw).length===1,'chatPreset.response');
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
      check(binding.writableIds.has(String(id)) && !seen.has(String(id)),'chatPreset.response');
      seen.add(String(id));return {identifier:id,content:row.content};
    });
    return {changes};
  }
}
