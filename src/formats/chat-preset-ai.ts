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
  const prescribe='chat-preset:prescribe',advisor='stitch_advisor';
  const explainBlock='chat-preset:explain_block';
  export const symptoms=Object.freeze({
    impersonation:'替玩家说话或行动',cliche:'套话反复出现',ooc:'人设跑偏',conflict:'指令相互冲突',
    pacing:'节奏拖沓',format_drift:'格式或状态栏漂移',token_bloat:'规则过于冗长',macro_issue:'宏或变量异常',
  });
  export const reviseModes=Object.freeze({
    slim:'精简瘦身',positive:'正向改写',sharpen:'具体化去空话',adapt_style:'改配文风或题材',split:'长块拆分',custom:'自定义改稿',
  });
  type ReviseMode=keyof typeof reviseModes;
  const isReviseMode=(mode:unknown):mode is ReviseMode=>typeof mode==='string' && Object.hasOwn(reviseModes,mode);
  const levels={concise:4096,standard:8192,detailed:12288};
  type Level=keyof typeof levels;
  const detailNames={concise:'精简骨架',standard:'标准骨架',detailed:'详细骨架'};
  type Descriptor={task:string;mode?:string;label:string;stable:readonly string[];cap:number|typeof levels|typeof reviseBudget;
    minimum:number;format:'legacy'|'explain_block'|'diagnose'|'architect'|'organize_ui'|'revise'|'split'|'prescribe'|'stitch_advisor'};
  const legacyKeys=['prompts','order'];
  const tasks:Descriptor[]=[
    {task:'chat-preset:explain',format:'legacy',label:'AI 分组解说',stable:legacyKeys,cap:4096,minimum:512},
    {task:explainBlock,format:'explain_block',label:'AI 单块白话解读',stable:['scopeId','target'],cap:4096,minimum:256},
    {task:revise,format:'legacy',label:'AI 局部改稿',stable:legacyKeys,cap:16384,minimum:1024},
    ...Object.keys(reviseModes).map((mode):Descriptor=>({task:revise,mode,format:mode==='split'?'split':'revise',
      label:'AI 局部改稿',stable:['scopeId','order','catalog'],cap:reviseBudget,minimum:1024})),
    {task:'chat-preset:diagnose',format:'diagnose',label:'AI 体检诊断',stable:['scopeId','order','prompts','catalog'],cap:6144,minimum:1024},
    {task:architect,format:'architect',label:'AI 搭骨架',stable:[],cap:levels,minimum:1024},
    {task:reconcile,mode:organize,format:organize,label:'AI 整理分组与档位',stable:['scopeId','catalog','current'],cap:6144,minimum:1024},
    {task:prescribe,format:'prescribe',label:'AI 症状处方',stable:['scopeId','order','prompts','catalog'],cap:8192,minimum:1024},
    {task:reconcile,mode:advisor,format:advisor,label:'AI 缝合顾问',stable:['scopeId','order','catalog'],cap:8192,minimum:1024},
  ];
  const lookup=(task:string,mode?:unknown)=>tasks.find(item=>item.task===task && item.mode===mode);
  // Task-wide transport policy also applies before a mode is available.
  export const hasTask=(task:string)=>tasks.some(item=>item.task===task);
  export const isPresetTask=(task:string,mode?:unknown)=>!!lookup(task,mode);
  export const taskLabel=(task:string,mode?:unknown)=>(mode===undefined?tasks.find(item=>item.task===task):lookup(task,mode))?.label;
  export const format=(task:string,mode?:unknown)=>lookup(task,mode)?.format;
  function descriptor(task:string,mode?:unknown){
    const item=lookup(task,mode);
    check(item);
    return item;
  }
  export function stableKeys(task:string,mode?:unknown,input?:Row){
    const keys=[...descriptor(task,mode).stable];
    if(input?.workContext && [architect,revise,prescribe].includes(task))keys.push('workContext');
    return keys;
  }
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
    const base=taskScope(task,input,tr),work=input.workContext;
    if(!object(work) || !object(work.summary))return base;
    const summary=work.summary;
    const notes=[base,tr(work.mode==='genre_generic'?'同题材通用':'作品专配')];
    if(object(work.card))notes.push(tr('chatPreset.workCard',{name:text(work.card.name)?work.card.name:'—'}));
    if(work.book)notes.push(tr('chatPreset.workBook',{name:text(summary.bookName)?summary.bookName:'—',
      included:Number(summary.includedEntries),total:Number(summary.totalEntries)}));
    if(object(work.persona))notes.push(tr('chatPreset.workPersona',{name:text(work.persona.name)?work.persona.name:'—'}));
    if(summary.truncated)notes.push(tr('参考内容已节选'));
    return notes.join(' · ');
  }
  function taskScope(task:string,input:Row,tr:(key:string,vars?:Record<string,Id>)=>string){
    const kind=descriptor(task,input?.mode).format;
    if(kind==='architect')return tr(input.workContext?'chatPreset.architectWithWork':'chatPreset.architectScope',{
      level:tr(detailNames[level(object(input?.brief)?input.brief.detailLevel:undefined)])});
    const scope=isId(input?.scopeId)?input.scopeId:'—';
    if(kind==='explain_block')return tr('chatPreset.blockScope',{scope});
    if((kind==='revise' || kind==='split') && isReviseMode(input.mode))return tr('chatPreset.reviseScope',{
      scope,mode:tr(reviseModes[input.mode]),count:Array.isArray(input.targets)?input.targets.length:0,
      catalog:Array.isArray(input.catalog)?input.catalog.length:0});
    if(kind===organize)return tr('chatPreset.organizeScope',{scope,count:Array.isArray(input.catalog)?
      input.catalog.filter(p=>!p.marker && !p.separator).length:0});
    const count=Array.isArray(input?.prompts)?input.prompts.length:0;
    const catalog=Array.isArray(input.catalog)?input.catalog.length:0;
    if(kind==='prescribe')return tr('chatPreset.prescribeScope',{scope,count,catalog,
      symptoms:Array.isArray(input.symptoms)?input.symptoms.length:0,samples:Array.isArray(input.chatSamples)?input.chatSamples.length:0});
    if(kind===advisor)return tr('chatPreset.stitchAdvisorScope',{scope,catalog,
      count:Array.isArray(input.candidates)?input.candidates.length:0});
    if(kind!=='diagnose')return tr('chatPreset.sent',{count});
    return tr('chatPreset.diagnosticScope',{scope,count,catalog:Array.isArray(input?.catalog)?input.catalog.length:0});
  }

  type Organizer={members:Set<string>;locked:Set<string>;groupIds:Set<string>;presetIds:Set<string>};
  type Binding={task:string;mode?:string;revision?:string;scopeId?:Id;visibleIds:Set<string>;writableIds:Set<string>;
    serialized:string;source?:Document;privateText:string[];organizer?:Organizer;blocks?:TAChatPresetStitch.Block[]};
  const projections=new WeakMap<object,Binding>();
  function revision(doc:Document,scopeId:Id,task:string,mode?:string){
    // A writable proposal is only valid for the exact document reviewed,
    // including drafts that changed before updatedAt was advanced.
    if(task===explainBlock || task===prescribe || task===reconcile || isReviseMode(mode))return JSON.stringify(doc);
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
  // Local change detector only. Never persist the document or use its digest
  // as authority to write. Restoration still needs a new projection receipt.
  export function documentFingerprint(doc:Document):string{
    const source=JSON.stringify(doc);
    let a=0x811c9dc5,b=0x9e3779b9;
    for(let i=0;i<source.length;i++){
      const unit=source.charCodeAt(i);
      a=Math.imul(a^unit,0x01000193);
      b=Math.imul(b^unit,0x85ebca6b);
      b^=b>>>13;
    }
    return [source.length,doc.prompts.length,a>>>0,b>>>0].map(n=>n.toString(16)).join('-');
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
      targets?:{visibleIds?:Set<string>;organizer?:Organizer;blocks?:TAChatPresetStitch.Block[]}){
      check(!hasSensitiveData(input));
      projections.set(input,{task,mode:descriptor(task,mode).mode,revision:revision(preset,scope.character_id,task,mode),scopeId:scope.character_id,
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
  export function projectExplainBlock(doc:Document,options:{scopeId?:Id;identifier:Id}){
    check(object(options) && Object.keys(options).every(k=>k==='scopeId' || k==='identifier') &&
      isId(options.identifier) && (options.scopeId===undefined || isId(options.scopeId)));
    const {scope,visible,order,privateOnly,bind}=source(doc,options);
    const prompt=visible.get(String(options.identifier));
    check(prompt && !isMarker(prompt) && !isSeparator(prompt));
    const seen=new Set<string>();
    const rows=order.filter(row=>{
      const key=String(row.identifier);
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    });
    const index=rows.findIndex(row=>sameId(row.identifier,prompt.identifier));
    let marker:string|null=null;
    const before:Row[]=[],after:Row[]=[];
    if(index!==-1)for(const [i,row] of rows.entries()){
      const p=visible.get(String(row.identifier))!;
      if(isMarker(p)){
        if(i<index)marker=String(p.identifier);
        continue;
      }
      if(i===index || isSeparator(p))continue;
      const info={name:(p.name ?? '').slice(0,160).replace(/[\ud800-\udbff]$/,''),
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,enabled:row.enabled};
      if(i<index){
        before.push(info);
        if(before.length>2)before.shift();
      }else{
        after.push(info);
        if(after.length===2)break;
      }
    }
    const body=prompt.content ?? '',content=body.slice(0,12000).replace(/[\ud800-\udbff]$/,'');
    const target={identifier:prompt.identifier,name:prompt.name ?? '',role:prompt.role || 'system',content,
      ...(content.length<body.length?{truncated:true}:{}),enabled:rows[index]?.enabled ?? false,
      position:prompt.injection_position ?? 0,depth:prompt.injection_depth ?? 4,order:prompt.injection_order ?? 100,
      triggers:[...prompt.injection_trigger ?? []]};
    const input={scopeId:scope.character_id,target,location:{marker,unlisted:index<0,before,after}};
    check([target.name,target.content,target.role,...target.triggers,...before.map(p=>p.name),...after.map(p=>p.name)]
      .every(TAChatPresets.safeLocalText));
    const privateText=privateOnly();
    checkCopies(input,privateText);
    return bind(explainBlock,input,[],privateText);
  }
  function explanation(raw:Row){
    exact(raw,['summary','whatItControls','impactIfDisabled','tips']);
    function sentence(value:unknown,max:number){
      const result=shortText(value,max);
      check(TAChatPresets.safeLocalText(result) && !/[\u202a-\u202e\u2066-\u2069]/u.test(result),responseError);
      return result;
    }
    const {summary,whatItControls,impactIfDisabled,tips}=raw;
    check(tips===undefined || Array.isArray(tips) && tips.length<=6,responseError);
    return {summary:sentence(summary,500),whatItControls:sentence(whatItControls,2000),
      impactIfDisabled:sentence(impactIfDisabled,1600),...(tips?{tips:tips.map(item=>sentence(item,400))}:{})};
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
  type RuleLanguage='en_strong'|'bilingual'|'zh_only';
  const languages=['en_strong','bilingual','zh_only'];
  const families=['claude','gemini','deepseek','openai','local','general'];
  const painPoints=['impersonation','cliche','ooc','omniscience','summary_ending','repetition',
    'wall_of_text','translationese','pacing_slow','format_drift'];
  const lengths=['short','medium','long','adaptive'];
  const briefLimits={name:120,genre:300,tone:300,pov:200,pacing:300,rules:4000,freeNote:2000};
  export function sanitizeArchitectBrief(raw:unknown){
    const bad='chatPreset.badBrief';
    const enums={ruleLanguage:languages,targetModelFamily:families,lengthFeel:lengths};
    check(object(raw) && !hasSensitiveData(raw) && Object.hasOwn(raw,'genre') && text(raw.genre) &&
      Object.keys(raw).every(key=>key==='detailLevel' || key==='painPoints' ||
        Object.hasOwn(enums,key) || Object.hasOwn(briefLimits,key)),bad);
    const brief:Record<string,string|string[]>={detailLevel:level(raw.detailLevel)};
    for(const [key,max] of Object.entries(briefLimits)){
      if(!Object.hasOwn(raw,key))continue;
      const value=raw[key];
      check(TAChatPresets.safeLocalText(value) && value.length<=max,bad);
      if(value.trim())brief[key]=value.trim();
    }
    // Omit absent switches from legacy briefs. The prompt defaults to en_strong.
    for(const [key,list] of Object.entries(enums))if(Object.hasOwn(raw,key)){
      const value=raw[key];
      check(text(value) && list.includes(value),bad);
      brief[key]=value;
    }
    if(Object.hasOwn(raw,'painPoints')){
      const points=raw.painPoints;
      check(Array.isArray(points) && points.length<=10 && points.every(item=>painPoints.includes(item)),bad);
      brief.painPoints=[...new Set(points)];
    }
    return brief;
  }

  type WorkOptions={mode?:'dedicated'|'genre_generic';card?:Row|null;book?:Row|null;persona?:Row|null;bookEntryIds?:Id[]};
  const references=new WeakMap<object,string>();
  // Generic briefs use only a closed vocabulary of observations. Deleting
  // names alone would still disclose places and names embedded in the prose.
  const cues:Record<string,RegExp>={
    mystery:/悬疑|推理|线索|侦探|mystery|detective|clue/i,fantasy:/魔法|奇幻|仙侠|fantasy|magic/i,
    modern:/现代|日常|都市|contemporary|urban/i,historical:/古风|古代|朝廷|historical/i,
    science_fiction:/科幻|星际|太空|science fiction|sci-fi/i,romance:/恋爱|爱情|情感|romance/i,
    dialogue:/对白|对话|dialogue|[「“]/i,restrained:/留白|克制|restrained/i,
    fast:/快节奏|紧凑|fast.paced|brisk/i,slow:/慢热|舒缓|slow.burn/i,player_agency:/代演|抢话|impersonat/i,
    limited_knowledge:/限知|全知|omniscien/i,status_display:/状态栏|status.bar/i,
  };
  export function projectWorkContext(options:WorkOptions){
    check(object(options) && Object.keys(options).every(k=>['mode','card','book','persona','bookEntryIds'].includes(k)));
    const {mode='dedicated',card,book,persona,bookEntryIds}=options;
    check(mode==='dedicated' || mode==='genre_generic');
    check([card,book,persona].every(row=>row==null || object(row)) && (card || book || persona));
    check(bookEntryIds===undefined || (book && Array.isArray(bookEntryIds) && bookEntryIds.every(isId)));
    const generic=mode==='genre_generic',wanted=bookEntryIds && new Set(bookEntryIds.map(String));
    const entries=book?.entries ?? [];
    check(Array.isArray(entries));
    const total=object(book?.scope)?book.scope.totalEntries:undefined;
    const summary={bookName:'',includedEntries:0,totalEntries:typeof total==='number' && Number.isSafeInteger(total)?
      Math.max(entries.length,total):entries.length,truncated:false};
    const result:Row={mode,summary};
    let remaining=20000;
    function clip(value:unknown,max:number){
      if(typeof value!=='string')return '';
      let part=value.slice(0,Math.min(max,remaining)).replace(/[\ud800-\udbff]$/,'');
      if(part.length<value.length)summary.truncated=true;
      check(TAChatPresets.safeLocalText(part) && !/data:\s*(?:image|audio|video)\//i.test(part));
      if(generic)return part;
      // Reserve space for object keys and charge the JSON-escaped text.
      while(JSON.stringify(part).length-2>remaining){
        part=part.slice(0,Math.floor(part.length/2)).replace(/[\ud800-\udbff]$/,'');
        summary.truncated=true;
      }
      remaining-=JSON.stringify(part).length-2;
      return part;
    }
    function strings(values:unknown,limit:number){
      if(!Array.isArray(values))return [];
      if(values.length>limit)summary.truncated=true;
      return values.slice(0,limit).map(v=>clip(v,100)).filter(Boolean);
    }
    function traits(parts:unknown[]){
      const sample=JSON.stringify(parts);
      return Object.keys(cues).filter(key=>cues[key]!.test(sample));
    }
    if(card){
      const ext=object(card.stMetadata)?card.stMetadata.extensions:undefined;
      const depth=card.depthPromptState==='cleared'?null:card.depth_prompt ?? (object(ext)?ext.depth_prompt:undefined);
      const directives={system_prompt:clip(card.system_prompt,2000),post_history_instructions:clip(card.post_history_instructions,2000),
        ...(object(depth) && text(depth.prompt)?{depth_prompt:{prompt:clip(depth.prompt,1200),
          depth:typeof depth.depth==='number' && Number.isSafeInteger(depth.depth) && depth.depth>=0?depth.depth:4,
          role:depth.role==='user' || depth.role===1?'user':
            depth.role==='assistant' || depth.role===2?'assistant':'system'}}:{})};
      const fields={tags:strings(card.tags,12),description:clip(card.description,2400),personality:clip(card.personality,1200),
        scenario:clip(card.scenario,1400),first_mes:clip(card.first_mes,1000)};
      if(generic)result.card={traits:traits([fields,directives])};
      else{
        result.card={name:clip(card.name,160),...fields};
        result.cardDirectives=directives;
      }
    }
    if(persona){
      result.persona=generic?{traits:traits([clip(persona.description,1400)])}:
        {name:clip(persona.name,160),title:clip(persona.title,160),description:clip(persona.description,1400)};
    }
    if(book){
      const rows:Row[]=[];
      result.book={entries:rows};
      if(!generic)summary.bookName=clip(book.name,160);
      let room=24000-JSON.stringify(result).length-12;
      for(const entry of entries){
        if(!object(entry) || (wanted && (!isId(entry.id) || !wanted.has(String(entry.id)))))continue;
        if(room<100 || !remaining){summary.truncated=true;break;}
        const comment=clip(entry.comment,160),keys=strings(entry.keys,8),content=clip(entry.content,1200);
        const row={constant:entry.constant===true,enabled:entry.enabled!==false,
          ...(generic?{traits:traits([comment,keys,content])}:{comment,keys,content})};
        const size=JSON.stringify(row).length+1;
        if(size>room){summary.truncated=true;break;}
        room-=size;
        rows.push(row);
      }
      summary.includedEntries=rows.length;
      if(rows.length<summary.totalEntries)summary.truncated=true;
    }
    const wire=JSON.stringify(result);
    check(wire.length<=24000 && !hasSensitiveData(result));
    references.set(result,wire);
    return result;
  }
  type WritingOptions={workContext?:ReturnType<typeof projectWorkContext>;ruleLanguage?:RuleLanguage};
  function writingOptions({workContext,ruleLanguage}:WritingOptions,privateText:string[]=[]){
    if(ruleLanguage!==undefined)check(languages.includes(ruleLanguage));
    if(workContext!==undefined){
      check(object(workContext) && references.has(workContext) && references.get(workContext)===JSON.stringify(workContext));
      checkCopies(workContext,privateText);
      // A clipped card or entry can contain only the beginning of a private
      // block. A full-text comparison alone would miss a long pasted rule.
      if(object(workContext.summary) && workContext.summary.truncated){
        checkCopies(workContext,privateText.filter(s=>s.length>96).map(s=>s.slice(0,96)));
      }
    }
    return {...(workContext?{workContext}:{}),...(ruleLanguage?{ruleLanguage}:{})};
  }
  export function projectArchitect(raw:unknown,options:Pick<WritingOptions,'workContext'>={}){
    check(object(options) && Object.keys(options).every(key=>key==='workContext'));
    const input={brief:sanitizeArchitectBrief(raw),...writingOptions(options)};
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
      if(key==='note'){
        if(value!=null)hint.note=shortText(value,500);
      }else hint[key]=numberIn(value,...sampling[key]!,key==='top_k');
    }
    return hint;
  }
  // Null is allowed only for inapplicable position fields. At depth,
  // default an omitted number but reject an explicit null.
  function depthFields(item:Row){
    return {depth:item.depth!==undefined?numberIn(item.depth,0,16,true):4,
      order:item.order!==undefined?numberIn(item.order,0,1000,true):100};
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
      check(depth || (item.depth==null && item.order==null),responseError);
      return {name:shortText(item.name),role,content:shortText(item.content,12000),placement,enabled,triggers:[...when],
        ...(depth?depthFields(item):{})};
    });
    return {name:shortText(raw.name),summary:shortText(raw.summary,2000),blocks,
      ...(raw.samplingHint!=null?{samplingHint:samplingHint(raw.samplingHint)}:{})};
  }
  function checkIndices(indices:number[],length:number){
    check(Array.isArray(indices) && indices.every(i=>Number.isSafeInteger(i) && i>=0 && i<length) &&
      new Set(indices).size===indices.length,responseError);
  }
  function selected<T>(items:T[],indices?:number[]){
    if(indices===undefined)return items;
    checkIndices(indices,items.length);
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

  type ReviseOptions=WritingOptions & {scopeId?:Id;mode:ReviseMode;selectedIdentifiers:Id[];instruction?:string;styleTarget?:string};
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
      Object.keys(options).every(key=>['scopeId','mode','selectedIdentifiers','instruction','styleTarget','workContext','ruleLanguage'].includes(key)));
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
    const input={scopeId,order:[...listed.values()],catalog,mode,targets,instruction,
      ...writingOptions(options,privateText),...(mode==='adapt_style'?{styleTarget}:{})};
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

  type AdviceOptions={scopeId?:Id;instruction?:string};
  type PrescriptionOptions=AdviceOptions & WritingOptions & {symptoms?:(keyof typeof symptoms)[];trigger?:string;
    selectedIdentifiers?:Id[];chatSamples?:string[];clicheHits?:{term:string;count:number;category?:string}[]};
  function adviceSource(doc:Document,options:AdviceOptions,mode?:typeof advisor){
    const allowed=mode===advisor?['scopeId','instruction']:
      ['scopeId','instruction','symptoms','trigger','selectedIdentifiers','chatSamples','clicheHits','workContext','ruleLanguage'];
    check(object(options) && !hasSensitiveData(options) && Object.keys(options).every(key=>allowed.includes(key)) &&
      (options.scopeId===undefined || validReference(options.scopeId)));
    const {instruction=''}=options;
    check(wellFormed(instruction) && instruction.length<=2000);
    const {scope,sanitized,order:rows,visible,lockedIdentifiers,privateOnly,bind}=source(doc,options,mode);
    const privateText=privateOnly(),locked=new Set(lockedIdentifiers.map(String));
    checkCopies(options,privateText);
    const listed=new Map<string,typeof rows[number]>();
    for(const row of rows)if(!listed.has(String(row.identifier)))listed.set(String(row.identifier),row);
    function metadata(p:TAChatPresets.Prompt){
      const key=String(p.identifier);
      return {identifier:p.identifier,name:p.name ?? '',role:p.role || 'system',marker:isMarker(p),
        separator:isSeparator(p),locked:locked.has(key),enabled:listed.get(key)?.enabled ?? p.enabled ?? true,
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,order:p.injection_order ?? 100,
        triggers:[...p.injection_trigger ?? []]};
    }
    return {scopeId:scope.character_id,sanitized,visible,order:[...listed.values()],metadata,privateText,instruction,bind};
  }
  function clipped(p:TAChatPresets.Prompt){
    const body=p.content ?? '',content=body.slice(0,excerptLimit).replace(/[\ud800-\udbff]$/,'');
    return {content,...(body.length>content.length?{truncated:true}:{})};
  }
  export function projectPrescribe(preset:Document,options:PrescriptionOptions){
    const {scopeId,sanitized,visible,order,metadata,privateText,instruction,bind}=adviceSource(preset,options);
    const {symptoms:issues=[],trigger='normal',selectedIdentifiers:ids=[],chatSamples=[],clicheHits=[]}=options;
    check(Array.isArray(issues) && issues.every(item=>text(item) && Object.hasOwn(symptoms,item)) &&
      new Set(issues).size===issues.length && (issues.length || instruction.trim()) && triggers.includes(trigger));
    check(Array.isArray(ids) && ids.every(id=>validReference(id) && visible.has(String(id))) &&
      new Set(ids.map(String)).size===ids.length);
    check(Array.isArray(chatSamples) && chatSamples.length<=4 && chatSamples.every(s=>text(s) && s.length<=4000));
    check(Array.isArray(clicheHits) && clicheHits.length<=128);
    // A summary must be attributable to an explicit sample. Never attach
    // the radar's surrounding prose, offsets, or other conversation turns.
    if(clicheHits.length){
      check(chatSamples.length && typeof TAClicheRadar!=='undefined');
      const counts=TAClicheRadar.scanMany(chatSamples).counts;
      const seen=new Set<string>();
      for(const hit of clicheHits){
        check(object(hit) && Object.keys(hit).every(k=>['term','count','category'].includes(k)) &&
          !seen.has(hit.term) && counts.some(c=>c.term===hit.term && c.count===hit.count &&
            (hit.category===undefined || c.category===hit.category)));
        seen.add(hit.term);
      }
    }
    const {effective}=TAChatPresetAssembly.analyzeEffectiveStructure(sanitized,{scopeId,trigger});
    const focus=new Set(ids.map(String)),sent=new Set([...effective.map(p=>String(p.identifier)),...focus]);
    const rows=[...visible.values()].map(metadata);
    const prompts=rows.filter(p=>sent.has(String(p.identifier)) && !p.marker && !p.separator)
      .map(p=>({...p,...clipped(visible.get(String(p.identifier))!),...(focus.has(String(p.identifier))?{focused:true}:{})}));
    const catalog=rows.filter(p=>!sent.has(String(p.identifier)) || p.marker || p.separator)
      .map(p=>({...p,...snippet(visible.get(String(p.identifier))!,p.marker,p.separator)}));
    const input={scopeId,order,prompts,catalog,trigger,symptoms:[...issues],instruction,
      ...writingOptions(options,privateText),
      chatSamples:[...chatSamples],clicheHits:clicheHits.map(hit=>({...hit}))};
    checkCopies(input,privateText);
    // An edit replaces the entire body. Catalog excerpts and clipped text
    // are context only, even when the author explicitly focused a long rule.
    const writable=prompts.filter(p=>!p.locked && !p.truncated).map(p=>p.identifier);
    return bind(prescribe,input,writable,privateText);
  }

  export function projectStitchAdvisor(target:Document,blocks:TAChatPresetStitch.Block[],options:AdviceOptions={}){
    check(Array.isArray(blocks) && blocks.length>=1 && blocks.length<=24 && !hasSensitiveData(blocks));
    const {scopeId,visible,order,metadata,privateText,instruction,bind}=adviceSource(target,options,advisor);
    const catalog=[...visible.values()].map(p=>({...metadata(p),...snippet(p,isMarker(p),isSeparator(p))}));
    checkCopies(blocks,privateText);
    const candidates=blocks.map((block,candidateIndex)=>{
      check(object(block) && block.noSend===false && typeof block.locked==='boolean' && typeof block.enabled==='boolean' &&
        wellFormed(block.source) && object(block.prompt));
      const {prompt:p,source,enabled}=block;
      check(!isMarker(p),'chatPreset.marker');
      check(validReference(p.identifier) && wellFormed(p.content ?? '') && wellFormed(p.name ?? '') &&
        wellFormed(p.role ?? '') && [p.injection_position,p.injection_depth,p.injection_order].every(n=>n===undefined || Number.isSafeInteger(n)) &&
        (p.injection_trigger===undefined || Array.isArray(p.injection_trigger) && p.injection_trigger.every(wellFormed)));
      return {candidateIndex,identifier:p.identifier,name:p.name ?? '',role:p.role || 'system',source,enabled,
        position:p.injection_position ?? 0,depth:p.injection_depth ?? 4,order:p.injection_order ?? 100,
        triggers:[...p.injection_trigger ?? []],...clipped(p)};
    });
    const input={scopeId,order,catalog,mode:advisor as typeof advisor,candidates,instruction};
    checkCopies(input,privateText);
    return bind(reconcile,input,[],privateText,{blocks:structuredClone(blocks)});
  }

  type PrescriptionInput=ReturnType<typeof projectPrescribe>;
  type AdvisorInput=ReturnType<typeof projectStitchAdvisor>;
  type Location={anchor:'before'|'after'|'at_depth';anchorId?:Id;depth?:number;order?:number};
  type Policy='rename'|'overwrite';
  type Omitted={index:number;reason:'locked'|'scope';section?:'placements'|'conflicts'};
  type Remedy={title:string;reason:string;evidence?:string;evidenceStatus:'observed'|'unverified'} & (
    {action:'edit';target:Id;content:string} | {action:'toggle_hint';target:Id;suggestedEnabled:boolean} |
    {action:'sampling_hint';samplingHint:ReturnType<typeof samplingHint>} |
    {action:'add';name:string;role:string;content:string;enabled:boolean;triggers:string[];placement:Location['anchor'];
      anchorId?:Id;depth?:number;order?:number});
  type Placement=Location & {candidateIndex:number;conflictPolicy:Policy;rationale?:string};
  type Conflict={candidateIndex:number;targetIdentifiers:Id[];severity:string;detail:string;suggestion:string};
  type Prescription={summary:string;prescriptions:Remedy[];omitted?:Omitted[]};
  type Advice={mode:typeof advisor;summary?:string;placements:Placement[];conflicts:Conflict[];omitted?:Omitted[]};
  const adviceReceipts=new WeakMap<object,{input:PrescriptionInput|AdvisorInput;serialized:string;ids?:Map<number,Id>}>();
  function reviewAdvice(doc:Document,scopeId:Id,proposal:Advice|Prescription,task:string){
    const receipt=adviceReceipts.get(proposal);
    check(receipt && !hasSensitiveData(proposal) && receipt.serialized===JSON.stringify(proposal),responseError);
    const {input}=receipt,binding=projections.get(input)!;
    check(binding.task===task && isId(scopeId) && sameId(scopeId,binding.scopeId) &&
      binding.revision===JSON.stringify(doc),'chatPreset.stale');
    checkInput(task,input);
    return {binding,ids:receipt.ids};
  }
  function location(item:Row,anchor:unknown,anchors:Set<string>):Location|null{
    if(anchor==='at_depth'){
      check(item.anchorId==null,responseError);
      return {anchor,...depthFields(item)};
    }
    check((anchor==='before' || anchor==='after') && item.depth==null && item.order==null &&
      validReference(item.anchorId),responseError);
    return anchors.has(String(item.anchorId))?{anchor,anchorId:item.anchorId}:null;
  }
  function prescriptionProposal(raw:Row,input:PrescriptionInput,binding:Binding){
    exact(raw,['summary','prescriptions']);
    check(Array.isArray(raw.prescriptions) && raw.prescriptions.length>=1 && raw.prescriptions.length<=4,responseError);
    const summary=shortText(raw.summary,2000),prescriptions:Remedy[]=[],omitted:Omitted[]=[];
    const anchors=new Set(input.order.map(p=>String(p.identifier)));
    const fixed=new Set(input.catalog.filter(p=>p.marker || p.separator).map(p=>String(p.identifier)));
    const locked=new Set(binding.source!.meta.lockedIdentifiers.map(String)),edits=new Set<string>();
    const tuned=new Set<string>(),toggles=new Set<string>();
    const evidenceSources=[...input.prompts.filter(p=>!p.truncated).map(p=>p.content),...input.chatSamples];
    const common=['action','title','reason','evidence','evidenceStatus'];
    for(const [index,item] of raw.prescriptions.entries()){
      check(object(item),responseError);
      const {action,evidence,evidenceStatus}=item;
      check((evidence==null || wellFormed(evidence) && evidence.length<=excerptLimit) &&
        (evidenceStatus===undefined || evidenceStatus==='observed' || evidenceStatus==='unverified'),responseError);
      const observed=evidenceStatus==='observed' && text(evidence) && evidenceSources.some(body=>body.includes(evidence));
      const detail={title:shortText(item.title),reason:shortText(item.reason,2000),...(text(evidence)?{evidence}:{}),
        evidenceStatus:observed?'observed' as const:'unverified' as const};
      if(action==='sampling_hint'){
        exact(item,[...common,'samplingHint']);
        const hint=samplingHint(item.samplingHint),keys=Object.keys(hint).filter(key=>Object.hasOwn(sampling,key));
        check(keys.length && keys.every(key=>!tuned.has(key)),responseError);
        for(const key of keys)tuned.add(key);
        prescriptions.push({...detail,action,samplingHint:hint});
      }else if(action==='add'){
        exact(item,[...common,'name','role','content','placement','anchorId','depth','order','enabled','triggers']);
        const {role,enabled=true,triggers:when=[]}=item;
        check(text(role) && canSplitRole(role) && typeof enabled==='boolean' && Array.isArray(when) &&
          when.every(key=>triggers.includes(key)) && new Set(when).size===when.length,responseError);
        const name=shortText(item.name),content=shortText(item.content,12000);
        const where=location(item,item.placement,anchors);
        if(!where){omitted.push({index,reason:'scope'});continue;}
        const {anchor:placement,...position}=where;
        prescriptions.push({...detail,action,name,role,content,enabled,triggers:[...when],placement,...position});
      }else{
        check(action==='edit' || action==='toggle_hint',responseError);
        exact(item,[...common,'target',action==='edit'?'content':'suggestedEnabled']);
        const {target,suggestedEnabled}=item;
        check(validReference(target),responseError);
        const key=String(target);
        if(action==='edit'){
          check(!edits.has(key),responseError);edits.add(key);
          const content=shortText(item.content,12000);
          if(!binding.writableIds.has(key)){
            omitted.push({index,reason:binding.visibleIds.has(key) && locked.has(key)?'locked':'scope'});continue;
          }
          prescriptions.push({...detail,action,target,content});
        }else{
          check(typeof suggestedEnabled==='boolean' && !toggles.has(key),responseError);
          toggles.add(key);
          if(!anchors.has(key) || fixed.has(key)){omitted.push({index,reason:'scope'});continue;}
          prescriptions.push({...detail,action,target,suggestedEnabled});
        }
      }
    }
    check(prescriptions.length,responseError);
    const proposal:Prescription={summary,prescriptions,...(omitted.length?{omitted}:{})};
    // A preview and its final selection must use the same locally minted IDs.
    const ids=new Map<number,Id>(),doc=binding.source!;
    const used=new Set(doc.prompts.map(p=>String(p.identifier)));
    for(const scope of doc.prompt_order)for(const row of scope.order)used.add(String(row.identifier));
    prescriptions.forEach((p,i)=>{
      if(p.action!=='add')return;
      const identifier=TAChatPresets.uid('prompt');
      check(validReference(identifier) && !used.has(String(identifier)) && !isMarker({identifier}),responseError);
      ids.set(i,identifier);used.add(String(identifier));
    });
    adviceReceipts.set(proposal,{input,serialized:JSON.stringify(proposal),ids});
    return proposal;
  }

  export function applyPrescribe(doc:Document,scopeId:Id,{proposal,indices}:{proposal:Prescription;indices:number[]}){
    const {ids}=reviewAdvice(doc,scopeId,proposal,prescribe);
    check(indices!=null,'chatPreset.selectProposal');
    const items=selected(proposal.prescriptions,indices).filter(p=>p.action!=='toggle_hint');
    check(items.length,'chatPreset.selectProposal');
    const next=structuredClone(doc),{order}=scopeOf(next,scopeId),tails=new Map<string,Id>();
    const crossScopeImpacts:{id:Id;scopeIds:Id[]}[]=[];
    for(const item of items){
      if(item.action==='edit'){
        const id=item.target,scopeIds=otherScopes(doc,scopeId,id);
        next.prompts.find(p=>sameId(p.identifier,id))!.content=item.content;
        if(scopeIds.length)crossScopeImpacts.push({id,scopeIds});
      }else if(item.action==='sampling_hint'){
        for(const [key,value] of Object.entries(item.samplingHint))if(Object.hasOwn(sampling,key))next.rawParams[key]=value;
      }else if(item.action==='add'){
        const identifier=ids!.get(proposal.prescriptions.indexOf(item))!;
        const {name,role,content,enabled,triggers:when,placement,anchorId,depth,order:priority}=item;
        next.prompts.push({identifier,name,role,content,enabled,marker:false,injection_trigger:[...when],
          injection_position:placement==='at_depth'?1:0,...(placement==='at_depth'?{injection_depth:depth,injection_order:priority}:{})});
        let position=order.length;
        if(placement!=='at_depth'){
          const anchor=placement==='after'?tails.get(String(anchorId)) ?? anchorId:anchorId;
          position=order.findIndex(p=>sameId(p.identifier,anchor));
          check(position>=0,'chatPreset.anchor');
          if(placement==='after'){position++;tails.set(String(anchorId),identifier);}
        }
        order.splice(position,0,{identifier,enabled});
      }
    }
    check(valid(next),responseError);
    return {next,crossScopeImpacts};
  }

  function advisorProposal(raw:Row,input:AdvisorInput,binding:Binding){
    exact(raw,['mode','summary','placements','conflicts']);
    check((!('mode' in raw) || raw.mode===advisor) && Array.isArray(raw.placements) &&
      raw.placements.length>0 && raw.placements.length<=input.candidates.length &&
      (!('conflicts' in raw) || Array.isArray(raw.conflicts)),responseError);
    const anchors=new Set(input.order.map(p=>String(p.identifier))),seen=new Set<number>();
    const placements:Placement[]=[],conflicts:Conflict[]=[],omitted:Omitted[]=[];
    const doc=binding.source!,locked=new Set(doc.meta.lockedIdentifiers.map(String));
    for(const [index,item] of raw.placements.entries()){
      exact(item,['candidateIndex','anchor','anchorId','depth','order','conflictPolicy','rationale']);
      const candidateIndex=numberIn(item.candidateIndex,0,input.candidates.length-1,true);
      const {conflictPolicy='rename'}=item;
      check(!seen.has(candidateIndex) && (conflictPolicy==='rename' || conflictPolicy==='overwrite'),responseError);
      seen.add(candidateIndex);
      const where=location(item,item.anchor,anchors),why=rationale(item);
      const id=input.candidates[candidateIndex]!.identifier,prior=doc.prompts.find(p=>sameId(p.identifier,id));
      const overwrite=prior && conflictPolicy==='overwrite';
      if(!where || overwrite && (!binding.visibleIds.has(String(id)) || sameId(where.anchorId,id))){
        omitted.push({section:'placements',index,reason:'scope'});continue;
      }
      if(overwrite && (locked.has(String(id)) || isMarker(prior))){
        omitted.push({section:'placements',index,reason:'locked'});continue;
      }
      placements.push({candidateIndex,...where,conflictPolicy,...why});
    }
    check(placements.length,responseError);
    const reported=Array.isArray(raw.conflicts)?raw.conflicts:[];
    for(const [index,item] of reported.entries()){
      exact(item,['candidateIndex','targetIdentifiers','severity','detail','suggestion']);
      const {targetIdentifiers:ids,severity}=item;
      check(Array.isArray(ids) && ids.length && ids.every(validReference) && new Set(ids.map(String)).size===ids.length &&
        text(severity) && severities.has(severity),responseError);
      const candidateIndex=numberIn(item.candidateIndex,Number.MIN_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,true);
      const detail=shortText(item.detail,2000),suggestion=shortText(item.suggestion,2000);
      if(candidateIndex<0 || candidateIndex>=input.candidates.length || !ids.every(id=>binding.visibleIds.has(String(id)))){
        omitted.push({section:'conflicts',index,reason:'scope'});continue;
      }
      conflicts.push({candidateIndex,targetIdentifiers:[...ids],severity,detail,suggestion});
    }
    const proposal:Advice={mode:advisor,...('summary' in raw?{summary:shortText(raw.summary,2000)}:{}),
      placements,conflicts,...(omitted.length?{omitted}:{})};
    adviceReceipts.set(proposal,{input,serialized:JSON.stringify(proposal)});
    return proposal;
  }

  type StitchChoice={proposal:Advice;indices:number[];policyOverrides?:Record<number,Policy>};
  export function applyStitchAdvisor(doc:Document,scopeId:Id,{proposal,indices,policyOverrides={}}:StitchChoice){
    const {binding}=reviewAdvice(doc,scopeId,proposal,reconcile);
    // Both selection and overrides refer to displayed (non-omitted) placement
    // indices. Only candidateIndex can address a source, even for equal IDs.
    const rows=proposal.placements;
    check(indices?.length,'chatPreset.selectProposal');
    checkIndices(indices,rows.length);
    check(policyOverrides && typeof policyOverrides==='object' &&
      Object.keys(policyOverrides).every(k=>/^(0|[1-9]\d*)$/.test(k) && Number(k)<rows.length &&
        ['overwrite','rename'].includes(policyOverrides[Number(k)]!)),responseError);
    type Plan=ReturnType<typeof TAChatPresetStitch.planStitch>;
    const changes:Plan['changes']=[],crossScopeImpacts:Plan['crossScopeImpacts']=[];
    const inserted=new Set<string>(),tails=new Map<string,Id>();
    let next=doc;
    for(const i of indices){
      const row=rows[i]!,block=binding.blocks![row.candidateIndex]!,key=String(block.prompt.identifier);
      const conflictPolicy=Object.hasOwn(policyOverrides,i)?policyOverrides[i]!:row.conflictPolicy;
      if(conflictPolicy==='overwrite'){
        check(!inserted.has(key),'chatPreset.collision');
        check(!doc.meta.noSendIdentifiers.some(id=>sameId(id,block.prompt.identifier)));
        check(!sameId(row.anchorId,block.prompt.identifier),'chatPreset.collision');
      }
      const anchorId=row.anchor==='after'?tails.get(String(row.anchorId)) ?? row.anchorId:row.anchorId;
      const plan=TAChatPresetStitch.planStitch(next,[block],{scopeId,anchor:row.anchor,anchorId,
        depth:row.depth,order:row.order,conflictPolicy});
      next=plan.next;changes.push(...plan.changes);crossScopeImpacts.push(...plan.crossScopeImpacts);
      const id=plan.changes[0]!.id;
      inserted.add(String(id));
      if(row.anchor==='after')tails.set(String(row.anchorId),id);
    }
    check(valid(next),responseError);
    return {scopeId,changes,crossScopeImpacts,next};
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
    check(sameId(binding.scopeId,scopeId) && binding.revision===revision(doc,scopeId,reconcile,organize) &&
      (doc===binding.source || binding.revision===revision(binding.source!,scopeId,reconcile,organize)),'chatPreset.stale');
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

  type Projection=ReturnType<typeof projectExplainBlock>|ReturnType<typeof projectLegacy>|ReturnType<typeof projectDiagnose>|ReturnType<typeof projectArchitect>|
    OrganizeInput|ReviseInput|PrescriptionInput|AdvisorInput;
  export function checkInput<T extends object>(task:string,input:T,mode?:unknown){
    const binding=projections.get(input);
    check(binding && binding.task===task && isPresetTask(task,binding.mode) && (mode===undefined || mode===binding.mode) &&
      (binding.mode===undefined?!('mode' in input):'mode' in input && input.mode===binding.mode) &&
      !hasSensitiveData(input) && binding.serialized===JSON.stringify(input));
    if(binding.source)check(binding.revision===revision(binding.source,binding.scopeId!,task,binding.mode),
      task===prescribe || binding.mode===advisor || isReviseMode(binding.mode)?'chatPreset.stale':'chatPreset.private');
    return input;
  }
  // Also check the original envelope, before discarding explanatory notes.
  export function checkResponse(task:string,raw:unknown,input:Projection){
    checkInput(task,input);
    check(object(raw) && !hasSensitiveData(raw),'chatPreset.response');
    checkCopies(raw,projections.get(input)!.privateText,task===prescribe || task===reconcile || 'targets' in input?responseError:'chatPreset.private');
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
  // Saved content crosses a storage boundary. Reject embedded credentials as
  // well as credential fields, even in display text and omitted diagnostics.
  export function safeProposalData(value:unknown,doc?:Document){
    if(hasSensitiveData(value))return false;
    const privateIds=new Set(doc?.meta.noSendIdentifiers.map(String));
    const hidden=doc?.prompts.filter(p=>privateIds.has(String(p.identifier)))
      .map(p=>p.content?.trim()).filter((body):body is string=>!!body) ?? [];
    function safe(item:unknown):boolean{
      if(typeof item==='string')return TAChatPresets.safeLocalText(item) && !hidden.some(body=>item.includes(body));
      return !item || typeof item!=='object' || Object.values(item).every(safe);
    }
    return safe(value);
  }
  export function restoreArchitectProposal(raw:unknown){
    check(safeProposalData(raw),responseError);
    return architecture(raw);
  }

  // Serialized proposals have no write authority. Replay the minimal parameters
  // against the current document, never a stored projection or old permissions.
  export function restoreTargetProposal(kind:'revise'|'prescribe'|'organize',doc:Document,params:Row,raw:unknown){
    check(object(params) && object(raw) && safeProposalData({params,raw},doc),responseError);
    const {omitted,...response}=raw;
    if(kind==='revise'){
      exact(params,['scopeId','mode','selectedIdentifiers','instruction','styleTarget']);
      return validateResponse(revise,response,projectRevise(doc,params as ReviseOptions));
    }
    if(kind==='prescribe'){
      exact(params,['scopeId','symptoms','trigger','instruction','selectedIdentifiers','chatSamples','clicheHits']);
      return validateResponse(prescribe,response,projectPrescribe(doc,params as PrescriptionOptions));
    }
    check(kind==='organize',responseError);
    exact(params,['scopeId','instruction']);
    return validateResponse(reconcile,response,projectOrganizeUI(doc,params as OrganizeOptions));
  }

  export function validateResponse(task:string,raw:unknown,input:Projection){
    checkResponse(task,raw,input);
    const binding=projections.get(input)!;
    check(object(raw),'chatPreset.response');
    if('target' in input)return explanation(raw);
    if('brief' in input){
      const proposal=architecture(raw);
      blueprints.set(proposal,{input,serialized:JSON.stringify(proposal)});
      return proposal;
    }
    if('targets' in input)return reviseProposal(raw,input,binding);
    if('symptoms' in input)return prescriptionProposal(raw,input,binding);
    if('candidates' in input)return advisorProposal(raw,input,binding);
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
