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
  const architect='chat-preset:architect',reconcile='chat-preset:reconcile',organize='organize_ui',revise='chat-preset:revise';
  export const reviseModes=Object.freeze({
    slim:'精简瘦身',positive:'正向改写',sharpen:'具体化去空话',adapt_style:'改配文风或题材',split:'长块拆分',custom:'自定义改稿',
  });
  type ReviseMode=keyof typeof reviseModes;
  const isReviseMode=(mode:unknown):mode is ReviseMode=>typeof mode==='string' && Object.hasOwn(reviseModes,mode);
  const levels={concise:4096,standard:8192,detailed:12288};
  type Level=keyof typeof levels;
  const detailNames={concise:'精简骨架',standard:'标准骨架',detailed:'详细骨架'};
  type Descriptor={task:string;mode?:string;label:string;stable:readonly string[];cap:number|typeof levels|typeof reviseBudget;
    minimum:number;format:'legacy'|'diagnose'|'architect'|'organize_ui'|'revise'|'split'};
  const legacyKeys=['prompts','order'];
  const tasks:Descriptor[]=[
    {task:'chat-preset:explain',format:'legacy',label:'AI 分组解说',stable:legacyKeys,cap:4096,minimum:512},
    {task:revise,format:'legacy',label:'AI 局部改稿',stable:legacyKeys,cap:16384,minimum:1024},
    ...Object.keys(reviseModes).map((mode):Descriptor=>({task:revise,mode,format:mode==='split'?'split':'revise',
      label:'AI 局部改稿',stable:['scopeId','order','catalog'],cap:reviseBudget,minimum:1024})),
    {task:'chat-preset:diagnose',format:'diagnose',label:'AI 体检诊断',stable:['scopeId','order','prompts','catalog'],cap:6144,minimum:1024},
    {task:architect,format:'architect',label:'AI 搭骨架',stable:[],cap:levels,minimum:1024},
    {task:reconcile,mode:organize,format:organize,label:'AI 整理分组与档位',stable:['scopeId','catalog','current'],cap:6144,minimum:1024},
  ];
  const lookup=(task:string,mode?:unknown)=>tasks.find(item=>item.task===task && item.mode===mode);
  // Task-wide transport policy also applies before a mode is available.
  export const hasTask=(task:string)=>tasks.some(item=>item.task===task);
  export const isPresetTask=(task:string,mode?:unknown)=>!!lookup(task,mode);
  export const taskLabel=(task:string)=>tasks.find(item=>item.task===task)?.label;
  export const format=(task:string,mode?:unknown)=>lookup(task,mode)?.format;
  function descriptor(task:string,mode?:unknown){
    const item=lookup(task,mode);
    check(item);
    return item;
  }
  export const stableKeys=(task:string,mode?:unknown)=>[...descriptor(task,mode).stable];
  function level(value:unknown):Level{
    if(value===undefined)return 'standard';
    check(typeof value==='string' && Object.hasOwn(levels,value));
    return value as Level;
  }
  const app=globalThis as typeof globalThis & {TAContext?:{estimate(value:string):{chars:number;tokens:number}}};
  function measure(content:string){
    if(app.TAContext?.estimate)return app.TAContext.estimate(content);
    const chars=Array.from(content).length;
    return {chars,tokens:typeof TAModelProviders!=='undefined'?TAModelProviders.estimatePayload(content):Math.ceil(chars/3)};
  }
  function reviseBudget(input:Row){
    check(Array.isArray(input.targets) && input.targets.length);
    // Estimate the escaped output, including per-block explanations and
    // additional names and roles when one source becomes several parts.
    const bodies=input.targets.map(({identifier,content})=>({identifier,content}));
    const cost=measure(JSON.stringify(bodies)).tokens+64+(input.mode==='split'?320:48*bodies.length);
    return cost<=1500?4096:cost<=3500?8192:16384;
  }
  export function outputBudget(task:string,input:Row={}){
    const {cap}=descriptor(task,input?.mode);
    if(typeof cap==='function')return cap(input);
    return typeof cap==='number'?cap:cap[level(object(input?.brief)?input.brief.detailLevel:undefined)];
  }
  export const minimumText=(task:string,mode?:unknown)=>descriptor(task,mode).minimum;
  export const isDiagnostic=(task:string)=>format(task)==='diagnose';
  export function describeScope(task:string,input:Row,tr:(key:string,vars?:Record<string,Id>)=>string){
    const kind=descriptor(task,input?.mode).format;
    if(kind==='architect')return tr('chatPreset.architectScope',{
      level:tr(detailNames[level(object(input?.brief)?input.brief.detailLevel:undefined)])});
    const scope=isId(input?.scopeId)?input.scopeId:'—';
    if((kind==='revise' || kind==='split') && isReviseMode(input.mode))return tr('chatPreset.reviseScope',{
      scope,mode:tr(reviseModes[input.mode]),count:Array.isArray(input.targets)?input.targets.length:0,
      catalog:Array.isArray(input.catalog)?input.catalog.length:0});
    if(kind===organize)return tr('chatPreset.organizeScope',{scope,count:Array.isArray(input.catalog)?
      input.catalog.filter(p=>!p.marker && !p.separator).length:0});
    const count=Array.isArray(input?.prompts)?input.prompts.length:0;
    if(kind!=='diagnose')return tr('chatPreset.sent',{count});
    return tr('chatPreset.diagnosticScope',{scope,count,catalog:Array.isArray(input?.catalog)?input.catalog.length:0});
  }

  type Organizer={members:Set<string>;locked:Set<string>;groupIds:Set<string>;presetIds:Set<string>};
  type Binding={task:string;mode?:string;revision?:string;scopeId?:Id;visibleIds:Set<string>;writableIds:Set<string>;
    serialized:string;source?:Document;privateText:string[];organizer?:Organizer};
  const projections=new WeakMap<object,Binding>();
  function revision(doc:Document,scopeId:Id,mode?:string){
    // A writable proposal is only valid for the exact document reviewed,
    // including drafts that changed before updatedAt was advanced.
    if(mode===organize || isReviseMode(mode))return JSON.stringify(doc);
    const {id,meta,prompts,prompt_order}=doc;
    const scope=prompt_order.find(row=>sameId(row.character_id,scopeId));
    return JSON.stringify([id,meta.updatedAt,meta.activeScopeId,meta.noSendIdentifiers,meta.lockedIdentifiers,
      prompts.map(p=>p.identifier),scope?.order.map(row=>[row.identifier,row.enabled])]);
  }
  // Compare text values, not the serialized envelope. A private block named
  // "identifier" must not match every key in the public schema.
  function checkCopies(value:unknown,privateText:string[],code='chatPreset.private'){
    if(!privateText.length)return;
    if(typeof value==='string')check(!privateText.some(s=>value.includes(s)),code);
    else if(value && typeof value==='object'){
      for(const item of Object.values(value))checkCopies(item,privateText,code);
    }
  }
  function source(preset:Document,options:{scopeId?:Id;mode?:unknown},mode?:string){
    check(options.mode===undefined || options.mode===mode);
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
    function bind<T extends object>(task:string,input:T,writable:Id[],privateText:string[],
      targets?:{visibleIds:Set<string>;organizer:Organizer}){
      check(!hasSensitiveData(input));
      projections.set(input,{task,mode:descriptor(task,mode).mode,revision:revision(preset,scope.character_id,mode),scopeId:scope.character_id,
        visibleIds:new Set(visible.keys()),...targets,writableIds:new Set(writable.map(String)),
        serialized:JSON.stringify(input),source:preset,privateText});
      return input;
    }
    function privateOnly(){
      // A private backup does not make the original private. Compare with
      // complete public definitions before clipping or omitting their bodies.
      const definitions=[...visible.values()];
      return distinctive.filter(s=>!definitions.some(p=>p.content?.includes(s) || p.name?.includes(s)));
    }
    return {sanitized,scope,lockedIdentifiers,visible,order,distinctive,privateOnly,bind};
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
    const {sanitized,scope,visible,order,privateOnly,bind}=source(preset,options);
    const {trigger='normal',instruction='',focus=''}=options;
    check(text(trigger) && typeof instruction==='string' && typeof focus==='string');
    const privateText=privateOnly();
    checkCopies({trigger,focus,instruction},privateText);
    // Resolve the optional assembly module only on this path. Library and
    // backup workers also load the preset decoder without the assembler.
    const scopeId=scope.character_id;
    const {effective,bypass,separators,lanes}=TAChatPresetAssembly.analyzeEffectiveStructure(sanitized,{scopeId,trigger});
    const enabled=new Map<string,boolean>();
    for(const row of order)if(!enabled.has(String(row.identifier)))enabled.set(String(row.identifier),row.enabled);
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
  const responseError='chatPreset.response';
  function exact(row:unknown,keys:readonly string[]):asserts row is Row{
    check(object(row) && Object.keys(row).every(k=>keys.includes(k)),responseError);
  }
  const briefLimits={name:120,genre:300,tone:300,pov:200,pacing:300,rules:4000};
  export function sanitizeArchitectBrief(raw:unknown){
    check(object(raw) && !hasSensitiveData(raw) && Object.hasOwn(raw,'genre') && text(raw.genre) &&
      Object.keys(raw).every(key=>key==='detailLevel' || Object.hasOwn(briefLimits,key)),'chatPreset.badBrief');
    const brief:Record<string,string>={detailLevel:level(raw.detailLevel)};
    for(const [key,max] of Object.entries(briefLimits)){
      if(!Object.hasOwn(raw,key))continue;
      const value=raw[key];
      check(wellFormed(value) && value.length<=max,'chatPreset.badBrief');
      if(value.trim())brief[key]=value.trim();
    }
    return brief;
  }
  export function projectArchitect(raw:unknown){
    const input={brief:sanitizeArchitectBrief(raw)};
    projections.set(input,{task:architect,mode:undefined,serialized:JSON.stringify(input),
      visibleIds:new Set(),writableIds:new Set(),privateText:[]});
    return input;
  }

  const placements=['main','before_world','after_world','after_char','before_history','after_history','at_depth'];
  const triggers=['normal','continue','regenerate','impersonate','quiet'];
  const sampling:Record<string,[number,number]>={
    temperature:[0,2],top_p:[0,1],top_k:[0,500],frequency_penalty:[-2,2],presence_penalty:[-2,2],
    min_p:[0,1],repetition_penalty:[0,2],
  };
  // Only schema-declared numbers may be converted. No loose coercion of
  // booleans, empty strings, hexadecimal values or rounded large integers.
  function numberIn(value:unknown,min:number,max:number,integer=false){
    if(typeof value==='string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value.trim()) &&
        value.trim().replace(/[-.]/g,'').length<=15)value=Number(value);
    check(typeof value==='number' && value>=min && value<=max && (!integer || Number.isSafeInteger(value)),responseError);
    return value;
  }
  function shortText(value:unknown,max=120){
    check(text(value) && value.length<=max,responseError);
    return value;
  }
  function samplingHint(raw:unknown){
    exact(raw,[...Object.keys(sampling),'note']);
    const hint:Record<string,number|string>={};
    for(const [key,value] of Object.entries(raw)){
      if(key==='note')hint.note=shortText(value,500);
      else hint[key]=numberIn(value,...sampling[key]!,key==='top_k');
    }
    return hint;
  }
  function architecture(raw:unknown){
    exact(raw,['name','summary','blocks','samplingHint']);
    check(!hasSensitiveData(raw) && Array.isArray(raw.blocks) && raw.blocks.length>0 && raw.blocks.length<=24,responseError);
    const blocks=raw.blocks.map((item:unknown)=>{
      exact(item,['name','role','content','placement','depth','order','enabled','triggers']);
      const {role,placement,enabled=true,triggers:when=[]}=item;
      check(text(role) && ['system','user','assistant'].includes(role) && text(placement) && placements.includes(placement) &&
        typeof enabled==='boolean' && Array.isArray(when) && when.every(k=>triggers.includes(k)) &&
        new Set(when).size===when.length,responseError);
      const depth=placement==='at_depth';
      check(depth || !('depth' in item || 'order' in item),responseError);
      return {name:shortText(item.name),role,content:shortText(item.content,12000),placement,enabled,triggers:[...when],
        ...(depth?{depth:numberIn('depth' in item?item.depth:4,0,16,true),order:numberIn('order' in item?item.order:100,0,1000,true)}:{})};
    });
    return {name:shortText(raw.name),summary:shortText(raw.summary,2000),blocks,
      ...('samplingHint' in raw?{samplingHint:samplingHint(raw.samplingHint)}:{})};
  }
  function selected<T>(items:T[],indices?:number[]){
    if(indices===undefined)return items;
    check(Array.isArray(indices) && indices.every(i=>Number.isSafeInteger(i) && i>=0 && i<items.length) &&
      new Set(indices).size===indices.length,responseError);
    const keep=new Set(indices);
    return items.filter((_,i)=>keep.has(i));
  }
  const blueprints=new WeakMap<object,{input:ReturnType<typeof projectArchitect>;serialized:string}>();
  type BuildOptions={selectedIndices?:number[];includePrivateSlot?:boolean;applySamplingHint?:boolean};
  export function buildArchitectPreset(proposal:unknown,options:BuildOptions={}){
    // Revalidate before materializing. IDs, marker placement, defaults and
    // the optional private slot have no model-supplied representation.
    const result=architecture(proposal),receipt=object(proposal) && blueprints.get(proposal);
    if(receipt){
      checkInput(architect,receipt.input);
      check(receipt.serialized===JSON.stringify(proposal),'chatPreset.stale');
    }
    const blocks=selected(result.blocks,options.selectedIndices);
    check(blocks.length,'chatPreset.selectProposal');
    const doc=TAChatPresets.createDefaultChatPreset(result.name);
    const markers=doc.prompts.filter(isMarker);
    const prompts:TAChatPresets.Prompt[]=[];
    if(options.includePrivateSlot===true){
      const identifier=TAChatPresets.uid('prompt'),key='自留空白块';
      const app=globalThis as typeof globalThis & {TAI18n?:{t(key:string):string}};
      prompts.push({identifier,name:app.TAI18n?.t(key) ?? key,role:'system',content:'',marker:false,enabled:false});
      doc.meta.noSendIdentifiers.push(identifier);
    }
    function insert(placement:string){
      for(const block of blocks)if(block.placement===placement){
        const {name,content,role,enabled,triggers,depth,order}=block;
        prompts.push({identifier:TAChatPresets.uid('prompt'),name,content,role,enabled,marker:false,
          injection_trigger:triggers,injection_position:depth===undefined?0:1,
          ...(depth===undefined?{}:{injection_depth:depth,injection_order:order})});
      }
    }
    insert('main');
    for(const id of TAChatPresets.SYSTEM_MARKER_IDS){
      if(id==='worldInfoBefore')insert('before_world');
      if(id==='chatHistory')insert('before_history');
      prompts.push(markers.find(p=>sameId(p.identifier,id))!);
      if(id==='charPersonality')insert('after_char');
      if(id==='worldInfoAfter')insert('after_world');
    }
    insert('after_history');insert('at_depth');
    doc.prompts=prompts;
    doc.prompt_order=[{character_id:100001,order:prompts.map(p=>({identifier:p.identifier,enabled:p.enabled ?? true}))}];
    doc.meta.activeScopeId=100001;
    if(options.applySamplingHint===true && result.samplingHint){
      for(const [key,value] of Object.entries(result.samplingHint))if(Object.hasOwn(sampling,key))doc.rawParams[key]=value;
    }
    check(valid(doc),responseError);
    return doc;
  }

  type ReviseOptions={scopeId?:Id;mode:ReviseMode;selectedIdentifiers:Id[];instruction?:string;styleTarget?:string};
  // Imported ST blocks can spell the default role as either absent or empty.
  export const canSplitRole=(role?:string)=>['system','user','assistant'].includes(role || 'system');
  const validReference=(value:unknown):value is Id=>isId(value) && (typeof value!=='string' || wellFormed(value));
  function otherScopes(doc:Document,scopeId:Id,id:Id){
    return TAChatPresetStitch.referencingScopes(id,doc).filter(other=>!sameId(other,scopeId));
  }
  function snippet(p:TAChatPresets.Prompt,marker:boolean,separator:boolean){
    const body=marker || separator?'':p.content ?? '';
    const excerpt=body.slice(0,160).replace(/[\ud800-\udbff]$/,'');
    return {excerpt,...(excerpt.length<body.length?{truncated:true}:{})};
  }
  export function projectRevise(preset:Document,options:ReviseOptions){
    check(object(options) && !hasSensitiveData(options) &&
      Object.keys(options).every(key=>['scopeId','mode','selectedIdentifiers','instruction','styleTarget'].includes(key)));
    const {mode,selectedIdentifiers:ids,instruction='',styleTarget=''}=options;
    check(isReviseMode(mode) && (options.scopeId===undefined || validReference(options.scopeId)) &&
      Array.isArray(ids) && ids.length && ids.every(validReference) && new Set(ids.map(String)).size===ids.length);
    check(wellFormed(instruction) && instruction.length<=2000 && (mode!=='custom' || instruction.trim()) &&
      wellFormed(styleTarget) && styleTarget.length<=500 &&
      (mode==='adapt_style'?styleTarget.trim() || instruction.trim():!('styleTarget' in options)));
    const {sanitized,scope,visible,order,lockedIdentifiers,privateOnly,bind}=source(preset,options,mode);
    const scopeId=scope.character_id,privateText=privateOnly(),locks=new Set(lockedIdentifiers.map(String));
    checkCopies({instruction,styleTarget},privateText);
    // The catalog is independent of selection. A duplicate order row never
    // changes the effective enabled flag or adds another reference target.
    const listed=new Map<string,typeof order[number]>();
    for(const row of order)if(!listed.has(String(row.identifier)))listed.set(String(row.identifier),row);
    function metadata(p:TAChatPresets.Prompt){
      const {identifier,name=''}=p;
      return {identifier,name,role:p.role || 'system',enabled:listed.get(String(identifier))?.enabled ?? p.enabled ?? true,
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,order:p.injection_order ?? 100,
        triggers:[...p.injection_trigger ?? []]};
    }
    const catalog=[...new Set([...listed.keys(),...visible.keys()])].map(key=>{
      const p=visible.get(key)!,marker=isMarker(p),separator=isSeparator(p);
      return {...metadata(p),marker,separator,locked:locks.has(key),unlisted:!listed.has(key),...snippet(p,marker,separator)};
    });
    if(mode==='split')check(ids.length===1);
    const targets=ids.map(id=>{
      const key=String(id),p=visible.get(key);
      check(p && !locks.has(key) && !isMarker(p) && !isSeparator(p) && wellFormed(p.content ?? ''));
      if(mode==='split'){
        check(listed.has(key),'chatPreset.anchor');
        check(canSplitRole(p.role),'chatPreset.splitRole');
        check(text(p.content));
      }
      return {...metadata(p),content:p.content ?? '',sharedScopeCount:otherScopes(sanitized,scopeId,id).length};
    });
    const input={scopeId,order:[...listed.values()],catalog,mode,targets,instruction,...(mode==='adapt_style'?{styleTarget}:{})};
    return bind(revise,input,ids,privateText);
  }

  // EJS compiles each message separately. Delimiters may span scriptlets
  // within a message, but never use a later message to close a control block.
  function checkEjsDelimiters(code:string,fault:(key:string)=>void){
    const stack:string[]=[],closers:Record<string,string>={'(':')','[':']','{':'}'};
    // Recognize regex literals only where an operand can start. Escapes
    // and character classes can contain slashes as well as delimiters.
    const pattern=/\/(?:\\.|\[(?:\\.|[^\]\\\r\n\u2028\u2029])*\]|[^/\\[\r\n\u2028\u2029])+\/[a-z]*/y;
    const word=/[\w$]+/y;
    let quote='',operand=true;
    for(let i=0;i<code.length;i++){
      const c=code[i]!,next=code[i+1];
      if(quote){
        if(c==='\\')i++;
        else if(c===quote){quote='';operand=false;}
        else if(quote==='\x60' && c==='$' && next==='{'){
          // Resume the surrounding template after the interpolation, even
          // when its expression contains nested strings or templates.
          stack.push('interpolation');quote='';operand=true;i++;
        }
        continue;
      }
      if(c==='"' || c==="'" || c==='\x60'){quote=c;continue;}
      if(c==='/' && next==='/'){
        while(i<code.length && !/[\r\n\u2028\u2029]/.test(code[i]!))i++;
        continue;
      }
      if(c==='/' && next==='*'){
        const end=code.indexOf('*/',i+2);
        if(end<0){fault('ejs:comment');break;}
        i=end+1;continue;
      }
      if(/\s/.test(c))continue;
      if(c==='/' && operand){
        pattern.lastIndex=i;
        if(pattern.test(code)){i=pattern.lastIndex-1;operand=false;continue;}
      }
      word.lastIndex=i;
      const token=word.exec(code);
      if(token){
        operand=/^(?:return|throw|case|typeof|void|delete|yield|await|in|of|instanceof)$/.test(token[0]);
        i=word.lastIndex-1;continue;
      }
      operand='([{=,:;!?&|%^~*<>+-/'.includes(c);
      if(closers[c])stack.push(closers[c]!);
      else if(c==='}' && stack.at(-1)==='interpolation'){stack.pop();quote='\x60';}
      else if(c===')' || c===']' || c==='}'){
        if(stack.at(-1)===c)stack.pop();
        else fault('ejs:extra:'+c);
      }
    }
    if(quote)fault('ejs:quote:'+quote);
    for(const expected of stack)fault('ejs:missing:'+expected);
  }

  // Parse each part independently: concatenation could silently repair a
  // macro, code fence or protocol tag torn at a new message boundary.
  function splitStructure(bodies:string[],originalPairs?:ReadonlyMap<string,number>){
    const faults=new Map<string,number>(),pairs=new Map<string,number>();
    const state=new Map<string,string[]>(),dynamic=new Set<string>();
    const count=(map:Map<string,number>,key:string)=>map.set(key,(map.get(key) ?? 0)+1);
    function remember(key:string,value:string){
      const values=state.get(key) ?? [];
      values.push(value);state.set(key,values);
    }
    for(const body of bodies){
      const tree=TATextSpans.parse(body,undefined,undefined,{templates:true,fullText:true});
      check(!tree.limited,responseError);
      for(const error of tree.errors)count(faults,error.code);
      const comments=new Set<number>();
      for(const node of tree.nodes){
        if(node.kind==='comment' || (node.parentStart!==undefined && comments.has(node.parentStart))){
          comments.add(node.start);continue;
        }
        if(node.incomplete)continue;
        const name=TATextSpans.macroName(node).toLowerCase(),raw=body.slice(node.start,node.end);
        if(/^(?:set|get|add|inc|dec)(?:global)?var$/.test(name)){
          // Preserve multiplicity and read/write order for each variable,
          // without imposing an order on unrelated variables.
          const variable=node.parts[1]?.map(p=>typeof p==='string'?p:body.slice(p.start,p.end)).join('').trim();
          remember((name.includes('global')?'global:':'local:')+(variable ?? ''),raw);
        }else if(name==='outlet')remember('outlet:'+raw,raw);
        else dynamic.add(raw);
      }
      const scriptlets:string[]=[];
      for(const item of tree.templates)if(!item.incomplete){
        const raw=body.slice(item.start,item.end);
        remember('ejs',raw);
        if(!raw.startsWith('<%#') && !raw.startsWith('<%%'))scriptlets.push(raw.slice(2,-2));
      }
      if(scriptlets.length)checkEjsDelimiters(scriptlets.join('\n'),key=>count(faults,key));
      const code=TATextSpans.markdown(body);
      for(const span of code)if(span.incomplete)count(faults,'fence');
      // Mask examples, macro arguments and EJS before looking for paired
      // tags. A quoted attribute can itself contain angle brackets.
      const skip=[...tree.atoms,...code].sort((a,b)=>a.start-b.start);
      const prose=Array.from(TATextSpans.outside(body,skip),([,text])=>text).join(' ');
      const tags=/<(\/?)([\p{L}_:][\p{L}\p{N}_.:-]*)(?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?>|\[(\/?)(initvar|mvu_update)\]/giu;
      // Even an HTML void name such as input can be a paired protocol tag.
      const closing=new Set(Array.from(prose.matchAll(/<\/([\p{L}_:][\p{L}\p{N}_.:-]*)\s*>/gu),m=>m[1]));
      const pending=new Map<string,number>(),stack:string[]=[];
      for(const hit of prose.matchAll(tags)){
        const key=hit[2]?'xml:'+hit[2]:'section:'+hit[4]!.toLowerCase();
        if(/\/>$/.test(hit[0]))continue;
        if(!originalPairs?.has(key) && !closing.has(hit[2]) && /^(?:br|hr|img|input|meta|link|wbr)$/i.test(hit[2] ?? ''))continue;
        const open=pending.get(key) ?? 0;
        if(!hit[1] && !hit[3]){
          stack.push(key);pending.set(key,open+1);
        }else if(open){
          // An unclosed inner tag cannot cross the end of its parent.
          while(stack.at(-1)!==key){
            const inner=stack.pop()!;
            pending.set(inner,pending.get(inner)!-1);count(faults,'open:'+inner);
          }
          stack.pop();pending.set(key,open-1);count(pairs,key);
        }else count(faults,'close:'+key);
      }
      for(const key of stack)count(faults,'open:'+key);
    }
    return {faults,pairs,state,dynamic};
  }
  function verifySplit(original:string,parts:string[]){
    const before=splitStructure([original]),after=splitStructure(parts,before.pairs);
    for(const [key,n] of after.faults)check(n<=(before.faults.get(key) ?? 0),responseError);
    for(const [key,n] of before.pairs)check(n<=(after.pairs.get(key) ?? 0),responseError);
    check(before.state.size===after.state.size,responseError);
    for(const [key,values] of before.state)
      check(JSON.stringify(after.state.get(key))===JSON.stringify(values),responseError);
    for(const macro of before.dynamic)check(after.dynamic.has(macro),responseError);
  }

  type ReviseInput=ReturnType<typeof projectRevise>;
  type Change={identifier:Id;content:string;rationale?:string};
  type Part={name:string;role:string;content:string;rationale?:string};
  type Rewrite={mode:Exclude<ReviseMode,'split'>;changes:Change[];summary?:string;omitted?:{index:number;reason:string}[]};
  type Split={mode:'split';target:Id;parts:Part[];summary?:string};
  const revisions=new WeakMap<object,{input:ReviseInput;serialized:string;partIds?:string[]}>();
  function rationale(item:Row){
    return 'rationale' in item?{rationale:shortText(item.rationale,2000)}:{};
  }
  function reviseProposal(raw:Row,input:ReviseInput,binding:Binding){
    const mode=input.mode;
    check(!('mode' in raw) || raw.mode===mode,responseError);
    const summary='summary' in raw?{summary:shortText(raw.summary,2000)}:{};
    if(mode==='split'){
      exact(raw,['mode','summary','target','parts']);
      const source=input.targets[0]!;
      check(isId(raw.target) && sameId(raw.target,source.identifier) && Array.isArray(raw.parts) &&
        raw.parts.length>=2 && raw.parts.length<=12,responseError);
      const parts=raw.parts.map((item:unknown)=>{
        exact(item,['name','role','content','rationale']);
        check(item.role===source.role,responseError);
        return {name:shortText(item.name),role:source.role,content:shortText(item.content,12000),...rationale(item)};
      });
      verifySplit(source.content,parts.map(p=>p.content));
      const proposal:Split={mode,...summary,target:raw.target,parts};
      const partIds=parts.map(()=>TAChatPresets.uid('prompt'));
      const used=new Set(binding.source!.prompts.map(p=>String(p.identifier)));
      // A dangling reference in another scope must not become a live one.
      for(const scope of binding.source!.prompt_order)for(const row of scope.order)used.add(String(row.identifier));
      check(new Set(partIds).size===parts.length && partIds.every(id=>!used.has(id) && !isMarker({identifier:id})),responseError);
      revisions.set(proposal,{input,serialized:JSON.stringify(proposal),partIds});
      return proposal;
    }
    exact(raw,['mode','summary','changes']);
    check(Array.isArray(raw.changes) && raw.changes.length,responseError);
    const seen=new Set<string>(),locked=new Set(binding.source!.meta.lockedIdentifiers.map(String));
    const changes:Change[]=[],omitted:{index:number;reason:string}[]=[];
    for(const [index,item] of raw.changes.entries()){
      exact(item,['identifier','content','rationale']);
      const {identifier,content}=item;
      check(validReference(identifier) && text(content),responseError);
      const key=String(identifier),why=rationale(item);
      check(!seen.has(key),responseError);
      seen.add(key);
      if(!binding.writableIds.has(key)){
        omitted.push({index,reason:binding.visibleIds.has(key) && locked.has(key)?'locked':'scope'});
      }else changes.push({identifier,content,...why});
    }
    check(changes.length,responseError);
    const proposal:Rewrite={mode,...summary,changes,...(omitted.length?{omitted}:{})};
    revisions.set(proposal,{input,serialized:JSON.stringify(proposal)});
    return proposal;
  }
  function reviewed(doc:Document,proposal:Rewrite|Split,split:boolean,scopeId?:Id){
    const receipt=revisions.get(proposal);
    check(receipt && !!receipt.partIds===split && !hasSensitiveData(proposal) &&
      receipt.serialized===JSON.stringify(proposal),responseError);
    const {input}=receipt,binding=projections.get(input)!;
    check((scopeId===undefined || sameId(scopeId,binding.scopeId)) && binding.revision===JSON.stringify(doc) &&
      (doc===binding.source || binding.revision===JSON.stringify(binding.source)),'chatPreset.stale');
    check(binding.serialized===JSON.stringify(input) && !hasSensitiveData(input));
    return receipt;
  }
  export function summarizeReviseChanges(doc:Document,proposal:Rewrite){
    const {input}=reviewed(doc,proposal,false);
    const originals=new Map(input.targets.map(p=>[String(p.identifier),p]));
    const percent=(a:number,b:number)=>a?Math.round((b-a)*1000/a)/10:null;
    return proposal.changes.map(({identifier,content})=>{
      const before=measure(originals.get(String(identifier))!.content),after=measure(content);
      return {identifier,before,after,charChangePercent:percent(before.chars,after.chars),
        tokenChangePercent:percent(before.tokens,after.tokens),scopeIds:otherScopes(doc,input.scopeId,identifier)};
    });
  }
  export function applyRevise(doc:Document,scopeId:Id,selection:{proposal:Rewrite;changeIndices?:number[]}){
    const {proposal,changeIndices}=selection;
    check(isId(scopeId),'chatPreset.stale');
    reviewed(doc,proposal,false,scopeId);
    const changes=selected(proposal.changes,changeIndices);
    check(changes.length,'chatPreset.selectProposal');
    const replacements=new Map(changes.map(c=>[String(c.identifier),c.content]));
    const next={...doc,prompts:doc.prompts.map(p=>{
      const content=replacements.get(String(p.identifier));
      return content===undefined?p:{...p,content};
    })};
    check(valid(next),responseError);
    const crossScopeImpacts=changes.flatMap(({identifier:id})=>{
      const scopeIds=otherScopes(doc,scopeId,id);
      return scopeIds.length?[{id,scopeIds}]:[];
    });
    return {next,crossScopeImpacts};
  }
  export function applyReviseSplit(doc:Document,scopeId:Id,{proposal}:{proposal:Split}){
    check(isId(scopeId),'chatPreset.stale');
    const {partIds}=reviewed(doc,proposal,true,scopeId);
    const {target,parts}=proposal,scope=scopeOf(doc,scopeId);
    const source=doc.prompts.find(p=>sameId(p.identifier,target))!;
    const shared=otherScopes(doc,scopeId,target);
    // Replace the effective row once, discarding only its shadowed duplicates.
    const first=scope.order.findIndex(row=>sameId(row.identifier,target));
    check(first>=0,'chatPreset.anchor');
    const order=scope.order.flatMap((row,i)=>i===first?partIds!.map(identifier=>({...structuredClone(row),identifier})):
      sameId(row.identifier,target)?[]:[row]);
    const prompt_order=doc.prompt_order.map(s=>s===scope?{...s,order}:s);
    const retained=prompt_order.some(s=>s.order.some(row=>sameId(row.identifier,target)));
    check(retained===(shared.length>0),responseError);
    const children=parts.map(({name,role,content},i)=>structuredClone({...source,identifier:partIds![i]!,name,role,content}));
    const prompts=doc.prompts.flatMap(p=>p!==source?[p]:retained?[p,...children]:children);
    const next={...doc,prompts,prompt_order};
    check(valid(next) && doc.prompt_order.every((s,i)=>s===scope || next.prompt_order[i]===s),responseError);
    return {next,otherScopes:shared};
  }

  type OrganizeOptions={scopeId?:Id;mode?:unknown;instruction?:string};
  export function projectOrganizeUI(preset:Document,options:OrganizeOptions={}){
    const {sanitized,scope,visible,order,lockedIdentifiers,privateOnly,bind}=source(preset,options,organize);
    const scopeId=scope.character_id,previous=TAChatPresetUIMeta.read(sanitized,scopeId);
    check(previous.status==='valid' || previous.status==='absent','chatPreset.badConfig');
    // read() intentionally tolerates stale references for manual cleanup.
    // Check the complete local scope before hiding private rows or spending a request.
    const prior=previous.scope;
    if(prior)TAChatPresetUIMeta.configure(sanitized,scopeId,prior);
    const {instruction=''}=options,privateText=privateOnly();
    check(wellFormed(instruction) && instruction.length<=2000);
    checkCopies(instruction,privateText);
    const seen=new Set<string>(),members=new Set<string>(),locked=new Set(lockedIdentifiers.map(String));
    const catalog=order.flatMap(({identifier,enabled})=>{
      const key=String(identifier);
      if(seen.has(key))return [];
      seen.add(key);
      const p=visible.get(key)!,marker=isMarker(p),separator=TAChatPresetStitch.isSeparator(p);
      if(!marker && !separator)members.add(key);
      return [{identifier,name:p.name ?? '',role:p.role ?? 'system',enabled,marker,separator,locked:locked.has(key),
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,order:p.injection_order ?? 100,
        ...snippet(p,marker,separator)}];
    });
    check(members.size,'chatPreset.noCandidates');
    const allowed=(id:Id)=>members.has(String(id)),toggle=(id:Id)=>allowed(id) && !locked.has(String(id));
    // Keep the exact editable IDs local. Names need not be unique in an
    // existing scope and may also belong to shortcuts hidden from the model.
    const publicName=(name:string)=>!privateText.some(s=>name.includes(s));
    const groups=prior?.groups.filter(g=>publicName(g.name) && g.members.every(allowed)) ?? [];
    const presets=prior?.presets.filter(p=>publicName(p.name) && [...p.enable,...p.disable].every(toggle)) ?? [];
    const organizer={members,locked,groupIds:new Set(groups.map(g=>String(g.id))),presetIds:new Set(presets.map(p=>String(p.id)))};
    const current=prior && {
      groups:groups.map(g=>({name:g.name,members:[...g.members],exclusive:g.exclusive ?? false})),
      presets:presets.map(p=>({name:p.name,enable:[...p.enable],disable:[...p.disable]})),
      toggleableIdentifiers:prior.toggleableIdentifiers.filter(toggle),
    };
    const input={mode:organize,scopeId,catalog,...(current?{current}:{}),instruction};
    return bind(reconcile,input,[],privateText,{visibleIds:seen,organizer});
  }

  type OrganizeInput=ReturnType<typeof projectOrganizeUI>;
  type Shortcuts=Pick<TAChatPresetUIMeta.Scope,'groups'|'presets'|'toggleableIdentifiers'>;
  const proposals=new WeakMap<object,{input:OrganizeInput;serialized:string;local:Shortcuts}>();
  function idList(value:unknown):Id[]{
    check(Array.isArray(value) && value.every(id=>isId(id) && (typeof id!=='string' || wellFormed(id))) &&
      new Set(value.map(String)).size===value.length,responseError);
    return [...value];
  }
  function organizeProposal(raw:Row,input:OrganizeInput,binding:Binding){
    exact(raw,['mode','summary','groups','presets','toggleableIdentifiers']);
    check(!('mode' in raw) || raw.mode===organize,responseError);
    const {groups=[],presets=[],toggleableIdentifiers=[]}=raw;
    check(Array.isArray(groups) && Array.isArray(presets),responseError);
    const {members,locked,groupIds,presetIds}=binding.organizer!;
    const omitted:{section:string;index:number;reason:string}[]=[];
    function allowed(section:string,index:number,ids:Id[]){
      const reason=ids.some(id=>!members.has(String(id)))?'scope':
        section!=='groups' && ids.some(id=>locked.has(String(id)))?'locked':'';
      if(reason)omitted.push({section,index,reason});
      return !reason;
    }
    const assigned=new Set<string>(),names=new Set<string>();
    function uniqueName(value:unknown){
      const name=shortText(value).trim();
      check(!names.has(name),responseError);
      names.add(name);
      return name;
    }
    const proposed=groups.map((item:unknown)=>{
      exact(item,['name','members','exclusive']);
      const name=uniqueName(item.name),members=idList(item.members),exclusive=item.exclusive ?? false;
      check(members.length && (!('exclusive' in item) || typeof item.exclusive==='boolean'),responseError);
      for(const id of members){
        check(!assigned.has(String(id)),responseError);
        assigned.add(String(id));
      }
      return {name,members,exclusive:exclusive===true};
    });
    names.clear();
    const modes=presets.map((item:unknown)=>{
      exact(item,['name','enable','disable']);
      const name=uniqueName(item.name),enable=idList(item.enable),disable=idList(item.disable);
      const on=new Set(enable.map(String));
      check(enable.length+disable.length>0 && !disable.some(id=>on.has(String(id))),responseError);
      for(const group of proposed)if(group.exclusive)
        check(group.members.filter(id=>on.has(String(id))).length<2,responseError);
      return {name,enable,disable};
    });
    const result={
      mode:organize,...('summary' in raw?{summary:shortText(raw.summary,2000)}:{}),
      groups:proposed.filter((g,i)=>allowed('groups',i,g.members)),
      presets:modes.filter((p,i)=>allowed('presets',i,[...p.enable,...p.disable])),
      toggleableIdentifiers:idList(toggleableIdentifiers).filter((id,i)=>allowed('toggleableIdentifiers',i,[id])),
      ...(omitted.length?{omitted}:{}),
    };
    check(result.groups.length || result.presets.length || result.toggleableIdentifiers.length,responseError);
    const listed=new Set([...input.current?.toggleableIdentifiers ?? [],...result.toggleableIdentifiers].map(String));
    for(const preset of result.presets){
      // Missing permissions become explicit review options. Never grant
      // them automatically behind an unchecked box at adoption time.
      for(const id of [...preset.enable,...preset.disable])if(!listed.has(String(id))){
        listed.add(String(id));result.toggleableIdentifiers.push(id);
      }
    }
    // Resolve names once against the original public rows. Keep the local
    // IDs and snapshot out of the wire response, history and editable preview.
    const doc=binding.source!,old=TAChatPresetUIMeta.read(doc,input.scopeId).scope;
    const local=structuredClone({
      groups:result.groups.map(g=>({...g,id:old?.groups.find(row=>groupIds.has(String(row.id)) &&
        row.name===g.name)?.id ?? TAChatPresets.uid('group')})),
      presets:result.presets.map(p=>({...p,id:old?.presets.find(row=>presetIds.has(String(row.id)) &&
        row.name===p.name)?.id ?? TAChatPresets.uid('mode')})),
      toggleableIdentifiers:result.toggleableIdentifiers,
    });
    // Validate all retained and proposed shortcuts together. Never disclose
    // which local (possibly hidden) row made the proposal inconsistent.
    try{mergeShortcuts(doc,input.scopeId,binding.organizer!,local);}
    catch{check(false,responseError);}
    proposals.set(result,{input,serialized:JSON.stringify(result),local});
    return result;
  }
  type Proposal=ReturnType<typeof organizeProposal>;
  type Selection={proposal:Proposal;groupIndices?:number[];presetIndices?:number[];toggleIndices?:number[]};
  export function applyOrganizeUI(doc:Document,scopeId:Id,selection:Selection){
    const {proposal,groupIndices,presetIndices,toggleIndices}=selection;
    const receipt=proposals.get(proposal);
    check(receipt && !hasSensitiveData(proposal) && receipt.serialized===JSON.stringify(proposal),responseError);
    const {input,local}=receipt,binding=projections.get(input)!;
    check(sameId(binding.scopeId,scopeId) && binding.revision===revision(doc,scopeId,organize) &&
      (doc===binding.source || binding.revision===revision(binding.source!,scopeId,organize)),'chatPreset.stale');
    check(binding.serialized===JSON.stringify(input) && !hasSensitiveData(input));
    const groups=selected(local.groups,groupIndices),presets=selected(local.presets,presetIndices);
    const toggleableIdentifiers=selected(local.toggleableIdentifiers,toggleIndices);
    check(groups.length || presets.length || toggleableIdentifiers.length,'chatPreset.selectProposal');
    const before=JSON.stringify([doc.prompts,doc.prompt_order]);
    const result=mergeShortcuts(doc,input.scopeId,binding.organizer!,{groups,presets,toggleableIdentifiers});
    check(before===JSON.stringify([result.prompts,result.prompt_order]),responseError);
    return result;
  }
  function mergeShortcuts(doc:Document,scopeId:Id,editable:Organizer,{groups,presets,toggleableIdentifiers}:Shortcuts){
    const old=TAChatPresetUIMeta.read(doc,scopeId).scope;
    const moved=new Set(groups.flatMap(g=>g.members.map(String)));
    // A mixed private group stays intact. configure() rejects any attempt to
    // assign one of its public members to a second group.
    const next:TAChatPresetUIMeta.Scope={...old,scopeId:old?.scopeId ?? scopeId,
      groups:(old?.groups ?? []).map(g=>editable.groupIds.has(String(g.id))?
        {...g,members:g.members.filter(id=>!moved.has(String(id)))}:g),
      presets:[...old?.presets ?? []],toggleableIdentifiers:[...old?.toggleableIdentifiers ?? []]};
    for(const group of groups){
      const match=next.groups.find(g=>editable.groupIds.has(String(g.id)) && sameId(g.id,group.id));
      if(match){
        match.members.push(...group.members);
        match.exclusive=group.exclusive;
      }else next.groups.push(group);
    }
    next.groups=next.groups.filter(g=>g.members.length);
    for(const preset of presets){
      const index=next.presets.findIndex(p=>editable.presetIds.has(String(p.id)) && sameId(p.id,preset.id));
      if(index>=0)next.presets[index]={...next.presets[index],...preset};
      else next.presets.push(preset);
    }
    const permitted=new Set(next.toggleableIdentifiers.map(String));
    for(const id of toggleableIdentifiers){
      if(permitted.has(String(id)))continue;
      permitted.add(String(id));next.toggleableIdentifiers.push(id);
    }
    return TAChatPresetUIMeta.configure(doc,scopeId,next);
  }

  type Projection=ReturnType<typeof projectLegacy>|ReturnType<typeof projectDiagnose>|ReturnType<typeof projectArchitect>|OrganizeInput|ReviseInput;
  export function checkInput<T extends object>(task:string,input:T,mode?:unknown){
    const binding=projections.get(input);
    check(binding && binding.task===task && isPresetTask(task,binding.mode) && (mode===undefined || mode===binding.mode) &&
      (binding.mode===undefined?!('mode' in input):'mode' in input && input.mode===binding.mode) &&
      !hasSensitiveData(input) && binding.serialized===JSON.stringify(input));
    if(binding.source)check(binding.revision===revision(binding.source,binding.scopeId!,binding.mode),
      isReviseMode(binding.mode)?'chatPreset.stale':'chatPreset.private');
    return input;
  }
  // Also check the original envelope, before discarding explanatory notes.
  export function checkResponse(task:string,raw:unknown,input:Projection){
    checkInput(task,input);
    check(object(raw) && !hasSensitiveData(raw),'chatPreset.response');
    checkCopies(raw,projections.get(input)!.privateText,task===reconcile || 'targets' in input?responseError:'chatPreset.private');
  }
  // A literal hash-prefixed private ID must not be redirected to a public target.
  export function hasLiteralId(input:Projection,id:string){
    return projections.get(input)?.source?.prompts.some(p=>sameId(p.identifier,id));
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
    if('brief' in input){
      const proposal=architecture(raw);
      blueprints.set(proposal,{input,serialized:JSON.stringify(proposal)});
      return proposal;
    }
    if('targets' in input)return reviseProposal(raw,input,binding);
    if('mode' in input)return organizeProposal(raw,input,binding);
    if('catalog' in input)return report(raw,input,binding);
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
