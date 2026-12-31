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
  const architect='chat-preset:architect',reconcile='chat-preset:reconcile',organize='organize_ui';
  const levels={concise:4096,standard:8192,detailed:12288};
  type Level=keyof typeof levels;
  const detailNames={concise:'精简骨架',standard:'标准骨架',detailed:'详细骨架'};
  type Descriptor={task:string;mode?:string;label:string;stable:readonly string[];cap:number|typeof levels;
    minimum:number;format:'legacy'|'diagnose'|'architect'|'organize_ui'};
  const legacyKeys=['prompts','order'];
  const tasks:Descriptor[]=[
    {task:'chat-preset:explain',format:'legacy',label:'AI 分组解说',stable:legacyKeys,cap:4096,minimum:512},
    {task:'chat-preset:revise',format:'legacy',label:'AI 局部改稿',stable:legacyKeys,cap:16384,minimum:1024},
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
  export function outputBudget(task:string,input?:Row){
    const {cap}=descriptor(task,input?.mode);
    return typeof cap==='number'?cap:cap[level(object(input?.brief)?input.brief.detailLevel:undefined)];
  }
  export const minimumText=(task:string,mode?:unknown)=>descriptor(task,mode).minimum;
  export const isDiagnostic=(task:string)=>format(task)==='diagnose';
  export function describeScope(task:string,input:Row,tr:(key:string,vars?:Record<string,Id>)=>string){
    const kind=descriptor(task,input?.mode).format;
    if(kind==='architect')return tr('chatPreset.architectScope',{
      level:tr(detailNames[level(object(input?.brief)?input.brief.detailLevel:undefined)])});
    const scope=isId(input?.scopeId)?input.scopeId:'—';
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
    // A settings proposal is only valid for the exact document reviewed,
    // including drafts that changed before updatedAt was advanced.
    if(mode===organize)return JSON.stringify(doc);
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
      const body=marker || separator?'':p.content ?? '';
      const excerpt=body.slice(0,160).replace(/[\ud800-\udbff]$/,'');
      return [{identifier,name:p.name ?? '',role:p.role ?? 'system',enabled,marker,separator,locked:locked.has(key),
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,order:p.injection_order ?? 100,
        excerpt,...(excerpt.length<body.length?{truncated:true}:{})}];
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

  type Projection=ReturnType<typeof projectLegacy>|ReturnType<typeof projectDiagnose>|ReturnType<typeof projectArchitect>|OrganizeInput;
  export function checkInput<T extends object>(task:string,input:T,mode?:unknown){
    const binding=projections.get(input);
    check(binding && binding.task===task && isPresetTask(task,binding.mode) && (mode===undefined || mode===binding.mode) &&
      (binding.mode===undefined?!('mode' in input):'mode' in input && input.mode===binding.mode) &&
      (!binding.source || binding.revision===revision(binding.source,binding.scopeId!,binding.mode)) &&
      !hasSensitiveData(input) && binding.serialized===JSON.stringify(input));
    return input;
  }
  // Also check the original envelope, before discarding explanatory notes.
  export function checkResponse(task:string,raw:unknown,input:Projection){
    checkInput(task,input);
    check(object(raw) && !hasSensitiveData(raw),'chatPreset.response');
    checkCopies(raw,projections.get(input)!.privateText,task===reconcile?responseError:'chatPreset.private');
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
