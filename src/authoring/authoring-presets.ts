/// <reference lib="dom" />
// Author-saved text is separate from the three read-only starting points.
// Resolve browser services at call time: this bundle loads before the store.
(() => {
  type WorkId = string | number;
  const categories = Object.freeze(['narrative_law','world_axiom','persona_pattern','style_guide','appearance_anchor','other'] as const);
  const fields = Object.freeze(['system_prompt','post_history_instructions','description','personality','scenario','first_mes','mes_example','creator_notes'] as const);
  type PresetCategory = typeof categories[number];
  type PresetCardField = typeof fields[number];
  type PresetTargetKind = 'character_field' | 'world_entry';
  interface EntryMeta {
    constant:boolean; enabled?:boolean; selective?:boolean;
    selectiveLogic?:number; caseSensitive?:boolean|null; matchWholeWords?:boolean|null; outletName?:string;
    position:string; depth:number; order:number; keys:string[]; secondaryKeys:string[]; category?:string;
  }
  interface AuthoringPreset {
    id:WorkId; name:string; category:PresetCategory; targetKind:PresetTargetKind;
    targetField?:PresetCardField; entryMeta?:EntryMeta;
    sourceNames:string[]; content:string; notes?:string; createdAt:string; updatedAt:string;
  }
  type Item = {id:WorkId; updatedAt?:string};
  type Card = Item & Partial<Record<PresetCardField,string>> & {
    name?:string; lockedFields?:string[]; embeddedBookId?:WorkId; source?:{embeddedBookId?:WorkId};
    statusBar?:{bookId?:WorkId; worldEntryId?:WorkId};
  };
  type Entry = Partial<EntryMeta> & {id:WorkId; comment?:string; content?:string; secondary_keys?:string[]; locked?:boolean};
  type Book = Item & {name?:string; description?:string; entries:Entry[]};
  type Library = {characters:Card[]; worldBooks:Book[]; authoringPresets:AuthoringPreset[]};
  type Collection = 'characters' | 'worldBooks';
  type Pair = {from:string; to:string};
  type Hit = {from:string; start:number; end:number};
  type Reference = {name:string; parts:{label:string; text:string}[]};
  type AdaptOptions = {
    mode?:'local'|'ai'; targetKind?:PresetTargetKind; targetField?:PresetCardField; card?:Card|null; book?:Book|null;
    references?:Reference[]; replacements?:Pair[]; profileId?:string; signal?:AbortSignal; instruction?:string; followMemory?:boolean;
  };
  type Adapted = {summary:string; adaptedContent:string; adaptedKeys:string[]; notes:string};
  type Copy = Adapted & {adaptedName:string; adaptedSecondaryKeys:string[]; targetField?:PresetCardField};
  type Destination = {
    targetKind:PresetTargetKind; targetField?:PresetCardField; append?:boolean; locked?:boolean;
    cardId?:WorkId; bookId?:WorkId; expected:Card|Book; replacements?:Pair[];
  };
  type Receipt = {owner:unknown} & (
    {kind:'authoringPresets'; before:AuthoringPreset[]; after:AuthoringPreset[]} |
    {kind:Collection; before:Card|Book; after:Card|Book; entryId?:WorkId}
  );
  const app = globalThis as unknown as {
    TAStore:{
      uid(prefix:string):string; sameId(a:unknown,b:unknown):boolean; idKey(value:unknown):string|undefined;
      byId<T extends Item>(rows:readonly T[]|undefined,id:unknown):T|null; sameValue(a:unknown,b:unknown):boolean;
    };
    TAI18n?:{t(key:string):string};
    TAUI:{state:{lib:Library; replyReference?:unknown}; t(key:string):string};
    TALibraryDB?:{identity?():unknown};
    TACreationSessions?:{exportMemoryDigestFor(kind:'character',workId:WorkId):Promise<unknown>};
    TAHistory:{commitWorks(next:Library,works:[Collection,Item][],options:{
      reason:string; recordChanges?:boolean; scopes?:[keyof Library,WorkId][];
    }):Promise<void>};
    TAWorkLocks?:{locked(item:Card,field:PresetCardField):boolean};
    TAEntryImpact?:{referencesEntries(lib:Library,bookId:WorkId,ids:WorkId[],reply?:unknown):boolean};
    TAWritingReferences:{
      replaceNames(source:string,pairs:Pair[]):string;
      scanOldNames(source:string,pairs:Pair[],limit?:number):Hit[];
    };
    NIJANAI?:{CARD_FIELDS:Record<PresetCardField,string>};
    NIJANModel:{runTask(task:string,input:unknown,options:{profileId?:string; signal?:AbortSignal; label:string}):Promise<unknown>};
  };
  const store=()=>app.TAStore;
  const tr=(key:string)=>app.TAI18n?.t(key) ?? app.TAUI?.t?.(key) ?? key;
  const owner=()=>app.TALibraryDB?.identity?.() ?? null;
  const limits=Object.freeze({bytes:32*1024*1024,rows:4096,content:2*1024*1024,names:128});
  const builtinIds=['qv:template:viewpoint','qv:template:interaction','qv:template:tone'] as const;
  const reserved=(id:unknown)=>builtinIds.some(key=>store().sameId(key,id));
  const positions=['before_char','after_char','before_an','after_an','at_depth','before_em','after_em','outlet'];
  const format='quilvori.authoring-presets';
  const invalid='预设格式无效，请检查名称、正文、分类与写入位置。';
  const stale='资料库已变化，请重新打开。';
  const locked='此栏位已锁定，请先在角色卡中解锁。';
  function fail(key:string,code='invalid'):never {
    throw Object.assign(new Error(tr(key)),{code:'preset.'+code});
  }

  // Only the schema's own data properties are accepted, including in nested
  // records. Avoid Object.prototype identity checks across Electron realms.
  function record(value:unknown,required:string[],optional:string[]=[]):value is Record<string,unknown> {
    if(!value || typeof value!=='object' || Array.isArray(value))return false;
    const proto=Object.getPrototypeOf(value);
    if(proto!==null && Object.getPrototypeOf(proto)!==null)return false;
    return required.every(key=>Object.hasOwn(value,key)) && Reflect.ownKeys(value).every(key=>{
      if(typeof key!=='string' || !(required.includes(key) || optional.includes(key)))return false;
      const descriptor=Object.getOwnPropertyDescriptor(value,key)!;
      return descriptor.enumerable && 'value' in descriptor && descriptor.value!==undefined;
    });
  }
  const text=(value:unknown,limit:number,blank=false):value is string=>typeof value==='string' &&
    value.length<=limit && (blank || !!value.trim()) && !/[\0\ud800-\udfff]/u.test(value);
  const strings=(value:unknown,count=1024,size=4096):value is string[]=>Array.isArray(value) && value.length<=count &&
    Object.keys(value).length===value.length && Array.from(value).every(s=>text(s,size));
  const timestamp=(value:unknown)=>text(value,64) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
    Number.isFinite(Date.parse(value));
  function validMeta(value:unknown):value is EntryMeta {
    return record(value,['constant','position','depth','order','keys','secondaryKeys'],
      ['category','enabled','selective','selectiveLogic','caseSensitive','matchWholeWords','outletName']) &&
      typeof value.constant==='boolean' && (value.enabled===undefined || typeof value.enabled==='boolean') &&
      (value.selective===undefined || typeof value.selective==='boolean') && positions.includes(value.position as string) &&
      (value.selectiveLogic===undefined || [0,1,2,3].some(logic=>logic===value.selectiveLogic)) &&
      (value.caseSensitive==null || typeof value.caseSensitive==='boolean') &&
      (value.matchWholeWords==null || typeof value.matchWholeWords==='boolean') &&
      (value.outletName===undefined || text(value.outletName,4096,true)) &&
      Number.isSafeInteger(value.depth) && Number(value.depth)>=0 && Number.isSafeInteger(value.order) &&
      strings(value.keys) && strings(value.secondaryKeys) && (value.category===undefined || text(value.category,1024,true));
  }
  function valid(value:unknown):value is AuthoringPreset {
    if(!record(value,['id','name','category','targetKind','sourceNames','content','createdAt','updatedAt'],['targetField','entryMeta','notes']))return false;
    const id=store().idKey(value.id);
    return text(id,256) && !['__proto__','constructor','prototype'].includes(id) && text(value.name,1024) &&
      categories.includes(value.category as PresetCategory) && strings(value.sourceNames,limits.names,256) &&
      new Set(value.sourceNames).size===value.sourceNames.length && text(value.content,limits.content) &&
      (value.notes===undefined || text(value.notes,65536,true)) && timestamp(value.createdAt) && timestamp(value.updatedAt) &&
      (value.targetKind==='character_field' && value.entryMeta===undefined &&
        (value.targetField===undefined || fields.includes(value.targetField as PresetCardField)) ||
       value.targetKind==='world_entry' && value.targetField===undefined && (value.entryMeta===undefined || validMeta(value.entryMeta)));
  }
  function entryMeta(entry:Partial<Entry>={}):EntryMeta {
    return {constant:entry.constant ?? true,enabled:entry.enabled ?? true,selective:entry.selective ?? true,
      position:entry.position ?? 'before_char',depth:entry.depth ?? 4,order:entry.order ?? 100,
      keys:[...(entry.keys ?? [])],secondaryKeys:[...(entry.secondaryKeys ?? entry.secondary_keys ?? [])],
      // Preserve the shape of legacy packs. Missing switches inherit the same
      // defaults as native entries, while explicit false and null are distinct.
      ...(entry.selectiveLogic!==undefined ? {selectiveLogic:entry.selectiveLogic} : {}),
      ...(entry.caseSensitive!==undefined ? {caseSensitive:entry.caseSensitive} : {}),
      ...(entry.matchWholeWords!==undefined ? {matchWholeWords:entry.matchWholeWords} : {}),
      ...(entry.outletName!==undefined ? {outletName:entry.outletName} : {}),
      ...(entry.category!==undefined ? {category:entry.category} : {})};
  }
  function requireOutlet(meta?:EntryMeta){
    if(meta?.position==='outlet' && !meta.outletName?.trim())fail('缺少出口名','outlet');
  }
  function builtins():readonly AuthoringPreset[] {
    const createdAt='2026-01-01T00:00:00.000Z';
    const samples:AuthoringPreset[]=[
      {id:builtinIds[0],name:tr('叙事视角与感官节奏总纲'),category:'narrative_law',targetKind:'world_entry',entryMeta:entryMeta(),
        content:tr('叙事视角与可知范围　____\n主导感官与场景线索　____\n节奏变化与停顿　____'),sourceNames:[],createdAt,updatedAt:createdAt},
      {id:builtinIds[1],name:tr('角色互动层次与情感反应档案'),category:'persona_pattern',targetKind:'character_field',targetField:'personality',
        content:tr('初识时的距离　____\n建立信任的契机　____\n情绪变化与外在反应　____'),sourceNames:[],createdAt,updatedAt:createdAt},
      {id:builtinIds[2],name:tr('题材基调与虚构叙事边界指令'),category:'style_guide',targetKind:'character_field',targetField:'system_prompt',
        content:tr('题材与叙事基调　____\n用词与句式　____\n虚构世界的边界　____'),sourceNames:[],createdAt,updatedAt:createdAt},
    ];
    for(const sample of samples){
      Object.freeze(sample.sourceNames);
      if(sample.entryMeta){
        Object.freeze(sample.entryMeta.keys);Object.freeze(sample.entryMeta.secondaryKeys);Object.freeze(sample.entryMeta);
      }
      Object.freeze(sample);
    }
    return Object.freeze(samples);
  }
  function byId(lib:Pick<Library,'authoringPresets'>,id:WorkId) {
    return store().byId(lib.authoringPresets,id) ?? store().byId(builtins(),id) ?? undefined;
  }
  function fresh() {
    const createdAt=new Date().toISOString();
    return {id:store().uid('preset'),createdAt,updatedAt:createdAt};
  }
  function fromCard(card:Card,field:PresetCardField):AuthoringPreset {
    if(!fields.includes(field))return fail(invalid);
    const name=card.name?.trim() || '';
    const category=field==='description'?'appearance_anchor':field==='personality'?'persona_pattern':
      field==='system_prompt'||field==='post_history_instructions'?'style_guide':'other';
    return {...fresh(),name:[name,tr(app.NIJANAI?.CARD_FIELDS[field] ?? field)].filter(Boolean).join(' · '),
      category,targetKind:'character_field',targetField:field,sourceNames:name?[name]:[],content:card[field] ?? ''};
  }
  function fromEntry(entry:Entry,sourceNames:string[]=[]):AuthoringPreset {
    return {...fresh(),name:entry.comment?.trim() || tr('世界书独立条目'),category:entry.constant?'world_axiom':'other',
      targetKind:'world_entry',entryMeta:entryMeta({...entry,constant:entry.constant ?? false}),
      sourceNames:[...new Set(sourceNames.map(s=>s.trim()).filter(Boolean))],content:entry.content ?? ''};
  }

  function exportPackage(input:AuthoringPreset|readonly AuthoringPreset[]) {
    const presets:AuthoringPreset[]=Array.isArray(input)?input:[input];
    if(!presets.length || presets.length>limits.rows || !presets.every(valid))return fail(invalid);
    const pack={format,version:1,presets:structuredClone(presets)};
    if(new TextEncoder().encode(JSON.stringify(pack)).length>limits.bytes)return fail('预设包过大，请分批导入或导出。','limit');
    return pack;
  }
  function readPackage(input:unknown,existing:readonly AuthoringPreset[]=[]):AuthoringPreset[] {
    let value:unknown=input;
    if(typeof input==='string'){
      if(input.length>limits.bytes || new TextEncoder().encode(input).length>limits.bytes)return fail('预设包过大，请分批导入或导出。','limit');
      try{value=JSON.parse(input.replace(/^\uFEFF/,''));}catch{return fail(invalid);}
    }
    if(!record(value,['format','version','presets']) || value.format!==format || value.version!==1 ||
       !Array.isArray(value.presets) || !value.presets.length || value.presets.length>limits.rows ||
       !Array.from(value.presets).every(valid))return fail(invalid);
    const used=new Set(existing.map(row=>store().idKey(row.id)));
    return value.presets.map((row:AuthoringPreset)=>{
      const copy=structuredClone(row);
      if(reserved(copy.id) || used.has(store().idKey(copy.id))){
        copy.id=store().uid('preset');
        if(used.has(store().idKey(copy.id)))return fail(stale,'stale');
      }
      used.add(store().idKey(copy.id));
      return copy;
    });
  }

  function validate(value:unknown):Adapted {
    if(!record(value,['summary','adaptedContent','adaptedKeys','notes']) || !text(value.summary,65536) ||
        !text(value.adaptedContent,limits.content) || !strings(value.adaptedKeys) || !text(value.notes,65536,true))
      return fail('模型返回的预设改配结果不完整，请重新改配。','output');
    return {summary:value.summary,adaptedContent:value.adaptedContent,adaptedKeys:value.adaptedKeys.slice(),notes:value.notes};
  }
  function mappings(pairs:Pair[]):Pair[] {
    if(!Array.isArray(pairs) || pairs.length>limits.names || !pairs.every(p=>p && text(p.from,256,true) && text(p.to,256,true)))return fail(invalid);
    // A blank destination is an unresolved alias, never an instruction to erase it.
    return pairs.filter(p=>p.from.trim() && p.to.trim()).map(({from,to})=>({from,to}));
  }
  // Already-complete longer targets are literal matches in their own right.
  // Identity guards participate in the same longest-first pass, so a retry
  // never expands a finished name (including one with a new prefix).
  function replaceNames(source:string,replacements:Pair[]){
    const pairs=mappings(replacements);
    const guards=pairs.filter(p=>p.to.includes(p.from)).map(({to})=>({from:to,to}));
    return app.TAWritingReferences.replaceNames(source,[...guards,...pairs]);
  }
  function nameResidues(source:string,names:string[],replacements:Pair[],limit=128){
    const pairs=mappings(replacements);
    const allowed=new Set(pairs.filter(p=>p.from===p.to).map(p=>p.from));
    const rows=[...new Set(names)].filter(from=>from && !allowed.has(from)).map(from=>({from,to:''}));
    if(!rows.length || !source || limit<=0)return [];
    // Scan the uncut source. A completed target shields only names entirely
    // inside it, never a longer name that crosses either edge of the target.
    const targets=pairs.filter(p=>p.to.includes(p.from)).map(p=>p.to);
    if(!targets.length)return app.TAWritingReferences.scanOldNames(source,rows,limit);
    const hits:Hit[]=[];
    for(const {from} of rows){
      if(hits.length>=limit)break;
      const guards:{target:string;offset:number}[]=[];
      for(const target of targets){
        for(let offset=target.indexOf(from);offset>=0;offset=target.indexOf(from,offset+1))guards.push({target,offset});
      }
      for(let start=source.indexOf(from);start>=0 && hits.length<limit;start=source.indexOf(from,start+1)){
        if(!guards.some(({target,offset})=>start>=offset && source.startsWith(target,start-offset)))
          hits.push({from,start,end:start+from.length});
      }
    }
    return hits.sort((a,b)=>a.start-b.start || b.end-a.end);
  }
  // Direct callers can pass an unedited preview straight to apply(). Panel
  // edits always supply their current mappings, including an emptied field.
  const previewMappings=new WeakMap<Copy,Pair[]>();
  function scan(preset:AuthoringPreset,result:Copy,kind:PresetTargetKind=preset.targetKind,replacements=previewMappings.get(result) ?? []) {
    const residues:(Hit & {field:string})[]=[];
    function check(source:string,field:string){
      for(const hit of nameResidues(source,preset.sourceNames,replacements,128-residues.length))residues.push({...hit,field});
    }
    check(result.adaptedContent,'content');
    if(kind==='world_entry'){
      check(result.adaptedName,'comment');
      result.adaptedKeys.forEach((key,i)=>check(key,'keys.'+i));
      result.adaptedSecondaryKeys.forEach((key,i)=>check(key,'secondaryKeys.'+i));
    }
    return residues;
  }
  function preview(preset:AuthoringPreset,result:Copy,kind:PresetTargetKind,pairs:Pair[]){
    const value={...result,residues:scan(preset,result,kind,pairs)};
    previewMappings.set(value,pairs);
    return value;
  }
  function repair(preset:AuthoringPreset,result:Copy,replacements:Pair[],kind:PresetTargetKind=preset.targetKind) {
    const pairs=mappings(replacements),replace=(value:string)=>replaceNames(value,pairs);
    const updated={...result,adaptedContent:replace(result.adaptedContent),adaptedName:replace(result.adaptedName),
      adaptedKeys:result.adaptedKeys.map(replace),adaptedSecondaryKeys:result.adaptedSecondaryKeys.map(replace)};
    return preview(preset,updated,kind,pairs);
  }
  function request(preset:AuthoringPreset,options:AdaptOptions,pairs:Pair[],targetField?:PresetCardField) {
    const {card,book,references}=options;
    if(!card || !card.name?.trim())return fail('请先选择目标角色卡。','card');
    // Keep local notes, images, file links, private IDs and native metadata off the wire.
    const {name,category,entryMeta,content,sourceNames}=preset;
    const targetKind=options.targetKind ?? preset.targetKind;
    return {
      card:{name:card.name,...Object.fromEntries(fields.filter(key=>card[key]).map(key=>[key,card[key]]))},
      ...(book?{book:{name:book.name,description:book.description,
        entries:book.entries.map(({comment,content,keys})=>({comment,content,keys}))}}:{}),
      ...(references?.length?{references:references.map(({name,parts})=>({name,parts:parts.map(({text,label})=>({text,label}))}))}:{}),
      preset:{name,category,targetKind,...targetKind==='world_entry'?{entryMeta}:{targetField},content,sourceNames},
      replacements:pairs,instruction:options.instruction ?? '',
    };
  }
  async function adapt(preset:AuthoringPreset,options:AdaptOptions={}) {
    options.signal?.throwIfAborted();
    if(!valid(preset) || !['ai','local'].includes(options.mode ?? 'local'))return fail(invalid);
    const pairs=mappings(options.replacements ?? []),kind=options.targetKind ?? preset.targetKind;
    if(!['character_field','world_entry'].includes(kind) ||
       (options.targetField!==undefined && !fields.includes(options.targetField)))return fail(invalid);
    const targetField=kind==='character_field' ? options.targetField ?? preset.targetField : undefined;
    const keys=preset.entryMeta?.keys ?? [],secondary=preset.entryMeta?.secondaryKeys ?? [];
    const replace=(s:string)=>replaceNames(s,pairs);
    let result:Adapted;
    if(options.mode==='ai'){
      const input=request(preset,options,pairs,targetField);
      // This is deliberately resolved from the chosen destination only. The
      // captured preset, its source names and any reference book own no consent.
      const memory=options.followMemory && options.card
        ? await app.TACreationSessions?.exportMemoryDigestFor('character',options.card.id) : null;
      options.signal?.throwIfAborted();
      const raw=await app.NIJANModel.runTask('preset:adapt',memory?{...input,sessionMemoryDigest:memory}:input,
        {profileId:options.profileId,signal:options.signal,label:tr('预设改配')});
      options.signal?.throwIfAborted();
      result=validate(raw);
      if(!result.adaptedKeys.length && keys.length)result.adaptedKeys=keys.map(replace);
    }else result={summary:'',adaptedContent:replace(preset.content),adaptedKeys:keys.map(replace),notes:''};
    const copy={...result,...(targetField?{targetField}:{}),adaptedName:replace(preset.name),adaptedSecondaryKeys:secondary.map(replace)};
    return preview(preset,copy,kind,pairs);
  }

  // A preset is not a versioned card/book. Save its collection in the same
  // transaction API, with a comparison receipt instead of a synthetic work.
  async function commitPresets(next:AuthoringPreset[],editId?:WorkId):Promise<Receipt> {
    const lib=app.TAUI.state.lib;
    const receipt:Receipt={kind:'authoringPresets',owner:owner(),
      before:structuredClone(lib.authoringPresets),after:structuredClone(next)};
    await app.TAHistory.commitWorks({...lib,authoringPresets:next},[],{reason:tr('编辑预设前'),
      ...(editId!==undefined?{scopes:[['authoringPresets',editId] as [keyof Library,WorkId]]}:{})});
    return receipt;
  }
  function matches(row:Item|null,expected:Item|undefined) {
    return !!row && !!expected && store().sameId(row.id,expected.id) && store().sameValue(row,{...expected,id:row.id});
  }
  async function save(preset:AuthoringPreset,expected?:AuthoringPreset):Promise<Receipt> {
    if(!valid(preset) || reserved(preset.id))return fail(invalid);
    requireOutlet(preset.entryMeta);
    const rows=app.TAUI.state.lib.authoringPresets,live=store().byId(rows,preset.id);
    if(expected ? !matches(live,expected) : live)return fail(stale,'stale');
    const row=structuredClone(preset);
    if(!live)return commitPresets([row,...rows]);
    row.id=live.id;row.createdAt=live.createdAt;row.updatedAt=new Date().toISOString();
    return commitPresets(rows.map(item=>item===live?row:item),live.id);
  }
  async function remove(expected:AuthoringPreset):Promise<Receipt> {
    const rows=app.TAUI.state.lib.authoringPresets,live=store().byId(rows,expected.id);
    if(!matches(live,expected))return fail(stale,'stale');
    return commitPresets(rows.filter(row=>row!==live));
  }
  async function importPackage(input:unknown):Promise<Receipt> {
    const rows=app.TAUI.state.lib.authoringPresets;
    return commitPresets([...readPackage(input,rows),...rows]);
  }
  function commitWork(kind:Collection,live:Card|Book,after:Card|Book,reason:string) {
    const lib=app.TAUI.state.lib;
    const next={...lib,[kind]:lib[kind].map(row=>row===live?after:row)};
    return app.TAHistory.commitWorks(next,[[kind,live]],{reason:tr(reason),recordChanges:true,scopes:[[kind,live.id]]});
  }
  async function apply(preset:AuthoringPreset,result:Copy,to:Destination):Promise<Receipt> {
    if(!valid(preset) || !text(result.adaptedContent,limits.content) ||
       !['character_field','world_entry'].includes(to.targetKind))return fail(invalid);
    const lib=app.TAUI.state.lib,isCard=to.targetKind==='character_field';
    const kind=isCard?'characters':'worldBooks',field=to.targetField ?? result.targetField ?? preset.targetField;
    if(!isCard)requireOutlet(preset.entryMeta);
    const live=isCard?store().byId(lib.characters,to.cardId):store().byId(lib.worldBooks,to.bookId);
    if(!live)return fail(isCard?'请先选择目标角色卡。':'请先选择目标世界书。','target');
    if(isCard && (!field || !fields.includes(field) || (result.targetField && field!==result.targetField)))return fail(invalid);
    if(isCard && (app.TAWorkLocks?.locked(live as Card,field!) || (live as Card).lockedFields?.includes(field!)))return fail(locked,'locked');
    if(!matches(live,to.expected))return fail(stale,'stale');
    if(!isCard && (!text(result.adaptedName,1024) || !strings(result.adaptedKeys) || !strings(result.adaptedSecondaryKeys)))return fail(invalid);
    if(scan(preset,result,to.targetKind,to.replacements).length)return fail('仍有旧名，请更正后再写入。','residue');
    const updatedAt=new Date().toISOString();
    let after:Card|Book,entryId:WorkId|undefined;
    if(isCard){
      const before=(live as Card)[field!] ?? '';
      after={...live,[field!]:to.append && before?before+'\n\n'+result.adaptedContent:result.adaptedContent,updatedAt};
    }else{
      const book=live as Book;
      entryId=store().uid('lore');
      if(store().byId(book.entries,entryId))return fail(stale,'stale');
      const entry:Entry={...entryMeta(preset.entryMeta),id:entryId,comment:result.adaptedName,content:result.adaptedContent,
        keys:result.adaptedKeys.slice(),secondaryKeys:result.adaptedSecondaryKeys.slice(),locked:to.locked===true};
      after={...book,entries:[...book.entries,entry],updatedAt};
    }
    const receipt:Receipt={kind,owner:owner(),before:structuredClone(live),after:structuredClone(after),entryId};
    await commitWork(kind,live,after,'套用预设前');
    return receipt;
  }
  async function undo(receipt:Receipt) {
    const lib=app.TAUI.state.lib;
    if(receipt.owner!==owner())return fail(stale,'stale');
    if(receipt.kind==='authoringPresets'){
      if(!store().sameValue(lib.authoringPresets,receipt.after))return fail(stale,'stale');
      await app.TAHistory.commitWorks({...lib,authoringPresets:structuredClone(receipt.before)},[],{reason:tr('回滚前')});
      return;
    }
    const live=store().byId<Card|Book>(lib[receipt.kind],receipt.after.id);
    if(!live || !matches(live,receipt.after))return fail(stale,'stale');
    if(receipt.entryId!==undefined){
      const statusBarLink=lib.characters.some(card=>store().sameId(card.statusBar?.worldEntryId,receipt.entryId) &&
        store().sameId(card.statusBar?.bookId ?? card.embeddedBookId ?? card.source?.embeddedBookId,live.id));
      if(statusBarLink || app.TAEntryImpact?.referencesEntries(lib,live.id,[receipt.entryId],app.TAUI.state.replyReference))
        return fail('新条目已有引用，请先解除引用。','referenced');
    }
    await commitWork(receipt.kind,live,{...structuredClone(receipt.before),id:live.id},'回滚前');
  }

  Object.assign(globalThis,{TAAuthoringPresets:{categories,fields,limits,valid,isBuiltin:reserved,builtins,byId,fresh,entryMeta,
    fromCard,fromEntry,exportPackage,readPackage,validate,adapt,scan,repair,nameResidues,replaceNames,save,remove,importPackage,apply,undo}});
})();
