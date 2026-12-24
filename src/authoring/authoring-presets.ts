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
    TAFormats:{
      presetFromImport(value:unknown):{blocks:{name:string;content:string}[]};
      worldInfoToBook(value:unknown,fallbackName:string,embedded:boolean):{entries:Partial<Entry>[]};
    };
    TAI18n?:{t(key:string,vars?:Record<string,unknown>):string};
    TAUI:{state:{lib:Library; replyReference?:unknown}; t(key:string,vars?:Record<string,unknown>):string};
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
  const tr=(key:string,vars?:Record<string,unknown>)=>app.TAI18n?.t(key,vars) ?? app.TAUI?.t?.(key,vars) ?? key;
  const owner=()=>app.TALibraryDB?.identity?.() ?? null;
  const limits=Object.freeze({bytes:32*1024*1024,rows:4096,content:2*1024*1024,names:128});
  const builtinIds=['qv:template:viewpoint','qv:template:interaction','qv:template:tone'] as const;
  const reserved=(id:unknown)=>builtinIds.some(key=>store().sameId(key,id));
  const positions=['before_char','after_char','before_an','after_an','at_depth','before_em','after_em','outlet'];
  const format='quilvori.authoring-presets';
  const unsupported='文件格式不受支持。请选择叙翎集预设包 JSON、SillyTavern 提示词预设 JSON、世界书 JSON 或纯文本（.txt、.md）。';
  const tooLarge='预设包过大，请分批导入或导出。';
  const empty='文件内没有可导入的条目。';
  const badStructure='预设结构无效，请检查文件中的字段。';
  const badContent='预设正文过长或含无效字符，请分段或清理后重试。';
  const badNames='请删除原角色名中的空项，并检查每项不超过 256 个字符、总数不超过 128 项。';
  const missingOutlet='缺少出口名，请在触发与注入设置中填写出口名称。';
  const badMeta='世界书触发设置无效，请检查关键词、注入位置、深度和顺序。';
  const badField='角色卡栏位无效，请重新选择。';
  const badKind='默认写入位置无效，请选择角色卡栏位或世界书新条目。';
  const badKeys=['__proto__','constructor','prototype'];
  const stale='资料库已变化，请重新打开。';
  const locked='此栏位已锁定，请先在角色卡中解锁。';
  type SourceNumber=number|(()=>number);
  function fail(key:string,code='invalid',sourceNumber?:SourceNumber):never {
    const number=typeof sourceNumber==='function'?sourceNumber():sourceNumber;
    const reason=tr(key),message=number===undefined?reason:tr('preset.invalidRow',{number,reason});
    throw Object.assign(new Error(message==='preset.invalidRow'?reason:message),{code:'preset.'+code});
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
  // Reject sparse arrays, accessors and extra properties in direct object imports too.
  function dataArray(value:unknown[]):boolean {
    if(Reflect.ownKeys(value).length!==value.length+1)return false;
    for(let i=0;i<value.length;i++){
      const field=Object.getOwnPropertyDescriptor(value,i);
      if(!field?.enumerable || !('value' in field))return false;
    }
    return true;
  }
  const strings=(value:unknown,count=1024,size=4096):value is string[]=>Array.isArray(value) && value.length<=count &&
    dataArray(value) && value.every(s=>text(s,size));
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
  function contentIssue(value:unknown):string {
    if(text(value,limits.content))return '';
    return typeof value==='string' && value.trim()?badContent:'请填写预设正文。';
  }
  function presetIssue(value:unknown,writing:boolean):string {
    if(!record(value,[],['id','name','category','targetKind','sourceNames','content','createdAt','updatedAt','targetField','entryMeta','notes']))
      return badStructure;
    if(!Object.hasOwn(value,'name'))return '请填写预设名称。';
    if(!text(value.name,1024))return typeof value.name==='string' && value.name.trim()?
      '预设名称无效，请使用不超过 1024 个字符的文本。':'请填写预设名称。';
    const content=contentIssue(Object.hasOwn(value,'content')?value.content:undefined);
    if(content)return content;
    if(!Object.hasOwn(value,'category') || !categories.includes(value.category as PresetCategory))return '预设分类无效，请重新选择。';
    if(!Object.hasOwn(value,'targetKind'))return badKind;
    if(value.targetKind==='character_field'){
      if(value.entryMeta!==undefined)return badKind;
      if(value.targetField!==undefined && !fields.includes(value.targetField as PresetCardField))return badField;
    }else if(value.targetKind==='world_entry'){
      if(value.targetField!==undefined)return badKind;
      if(value.entryMeta!==undefined){
        if(!validMeta(value.entryMeta))return badMeta;
        // Older packs may contain an unnamed outlet. Let the editor open it for repair.
        if(writing && value.entryMeta.position==='outlet' && !value.entryMeta.outletName?.trim())return missingOutlet;
      }
    }else return badKind;
    if(!Object.hasOwn(value,'sourceNames') || !strings(value.sourceNames,limits.names,256))return badNames;
    // Legacy records used exact equality. Only normalize for a new write.
    if(new Set(writing?value.sourceNames.map(s=>s.trim()):value.sourceNames).size!==value.sourceNames.length)
      return '原角色名或昵称重复，请删除重复项。';
    if(!Object.hasOwn(value,'id') || !Object.hasOwn(value,'createdAt') || !Object.hasOwn(value,'updatedAt'))return badStructure;
    const id=store().idKey(value.id);
    if(!text(id,256) || badKeys.includes(id) || (writing && reserved(id)))return '预设编号无效，请克隆预设或重新导入。';
    if(!timestamp(value.createdAt) || !timestamp(value.updatedAt))return '预设的创建或更新时间无效，请检查原文件。';
    if(value.notes!==undefined && !text(value.notes,65536,true))return '预设备注无效，请使用不超过 65536 个字符的文本。';
    return '';
  }
  function diagnosePreset(value:unknown):string {
    const issue=presetIssue(value,true);
    return issue?tr(issue):'';
  }
  function valid(value:unknown):value is AuthoringPreset {
    return !presetIssue(value,false);
  }
  function requirePreset(value:unknown,writing=false,sourceNumber?:SourceNumber):asserts value is AuthoringPreset {
    const issue=presetIssue(value,writing);
    if(issue)fail(issue,issue===missingOutlet?'outlet':'invalid',sourceNumber);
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
    if(meta?.position==='outlet' && !meta.outletName?.trim())fail(missingOutlet,'outlet');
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
    if(!fields.includes(field))return fail(badField);
    const name=card.name?.trim() || '';
    const category=field==='description'?'appearance_anchor':field==='personality'?'persona_pattern':
      field==='system_prompt'||field==='post_history_instructions'?'style_guide':'other';
    return {...fresh(),name:[name,tr(app.NIJANAI?.CARD_FIELDS[field] ?? field)].filter(Boolean).join(' · '),
      category,targetKind:'character_field',targetField:field,sourceNames:name?[name]:[],content:card[field] ?? ''};
  }
  function fromEntry(entry:Partial<Entry>,sourceNames:string[]=[]):AuthoringPreset {
    return {...fresh(),name:entry.comment?.trim() || tr('世界书独立条目'),category:entry.constant?'world_axiom':'other',
      targetKind:'world_entry',entryMeta:entryMeta({...entry,constant:entry.constant ?? false}),
      sourceNames:[...new Set(sourceNames.map(s=>s.trim()).filter(Boolean))],content:entry.content ?? ''};
  }

  function checkCount(count:number) {
    if(count>limits.rows)fail('预设条目过多，请分批处理，每次最多 4096 条。','limit');
  }
  function checkBytes(input:string) {
    if(input.length>limits.bytes || new TextEncoder().encode(input).length>limits.bytes)fail(tooLarge,'limit');
  }
  function requireRows(rows:unknown,writing=false,sourceNumbers?:SourceNumber[]):asserts rows is AuthoringPreset[] {
    if(!Array.isArray(rows))fail(unsupported,'format');
    checkCount(rows.length);
    if(!rows.length)fail(empty,'empty');
    if(!dataArray(rows))fail(badStructure);
    // Count the envelope and commas too. Check each row before cloning, even
    // for direct API callers that supply objects rather than a JSON string.
    const encoder=new TextEncoder();
    let bytes=JSON.stringify({format,version:1,presets:[]}).length+rows.length-1;
    for(const [index,row] of rows.entries()){
      requirePreset(row,writing,sourceNumbers?.[index] ?? (rows.length>1?index+1:undefined));
      bytes+=encoder.encode(JSON.stringify(row)).length;
      if(bytes>limits.bytes)fail(tooLarge,'limit');
    }
  }
  function exportPackage(input:AuthoringPreset|readonly AuthoringPreset[]) {
    const presets=Array.isArray(input)?input:[input];
    requireRows(presets);
    return {format,version:1,presets:structuredClone(presets)};
  }
  function parseFile(input:string):unknown {
    checkBytes(input);
    if(!input.trim())fail(empty,'empty');
    try{
      // Screen every property before native converters can copy extension data.
      return JSON.parse(input.replace(/^\uFEFF/,''),(key,value:unknown)=>{
        if(badKeys.includes(key))fail('文件含不安全的字段，已拒绝导入。','unsafe');
        return value;
      });
    }catch(error){
      if(error instanceof SyntaxError)fail('JSON 语法无效，请检查文件内容。','json');
      if(error instanceof RangeError)fail(tooLarge,'limit');
      throw error;
    }
  }
  function readPackage(input:unknown,existing:readonly AuthoringPreset[]=[]):AuthoringPreset[] {
    const value=typeof input==='string'?parseFile(input):input;
    if(!record(value,['format','version','presets']) || value.format!==format)fail(unsupported,'format');
    if(value.version!==1)fail('预设包版本不受支持，请使用第 1 版预设包。','version');
    requireRows(value.presets);
    const used=new Set(existing.map(row=>store().idKey(row.id)));
    return value.presets.map((row:AuthoringPreset)=>{
      const copy=structuredClone(row);
      if(reserved(copy.id) || used.has(store().idKey(copy.id))){
        copy.id=store().uid('preset');
        if(reserved(copy.id) || used.has(store().idKey(copy.id)))return fail(stale,'stale');
      }
      used.add(store().idKey(copy.id));
      return copy;
    });
  }

  type JsonObject=Record<string,unknown>;
  const object=(value:unknown):value is JsonObject=>!!value && typeof value==='object' && !Array.isArray(value);
  function textPreset(name:string,content:string):AuthoringPreset {
    return {...fresh(),name,content,sourceNames:[],category:'style_guide',targetKind:'character_field',targetField:'system_prompt'};
  }
  function promptCandidates(file:JsonObject,rows:unknown[]) {
    checkCount(rows.length);
    // Use the same marker, legacy main-prompt and prompt_order semantics as
    // the prompt editor. Never copy provider settings into a saved preset.
    if(Array.isArray(file.prompt_order)){
      checkCount(file.prompt_order.length);
      for(const scope of file.prompt_order)if(object(scope) && Array.isArray(scope.order))checkCount(scope.order.length);
    }
    // The native reader drops markers and applies prompt_order. Carry the
    // source number in its display name, even for unnamed blocks without IDs.
    // Keep malformed names intact so the reader still reports the field.
    const names:string[]=[];
    const numbered=rows.map((row,i)=>{
      if(!object(row) || row.name!=null && typeof row.name!=='string')return row;
      names[i]=row.name?.trim()?row.name:store().idKey(row.identifier ?? row.id) ?? tr('未命名提示块');
      return {...row,name:String(i+1)};
    });
    const field=rows===file.prompts?'prompts':'blocks';
    let parsed;
    try{parsed=app.TAFormats.presetFromImport({[field]:numbered,prompt_order:file.prompt_order});}
    catch(error){
      if(object(error) && typeof error.presetField==='string'){
        const detail=tr('preset.badPromptField',{field:error.presetField});
        const item=/^(?:prompts|blocks)\[(\d+)\]/.exec(error.presetField);
        if(detail!=='preset.badPromptField')return fail(detail,'invalid',item?Number(item[1])+1:undefined);
      }
      return fail('提示词预设有无效字段，请检查提示块及其顺序。');
    }
    const blocks=parsed.blocks.filter(block=>block.content.trim());
    const presets=blocks.map(block=>textPreset(names[Number(block.name)-1]!,block.content));
    requireRows(presets,false,blocks.map(block=>Number(block.name)));
    return presets;
  }
  function checkWorldGates(row:JsonObject,sourceNumber:SourceNumber) {
    // These conditions have no representation in EntryMeta. In particular,
    // a story's author switch alone must never become a normal enabled entry.
    for(const settings of [row,row.extensions,row.stSettings,row.stExtensions,row.stEmbedded]){
      if(!object(settings))continue;
      if(['quilvori_story','quilvori_story_enabled','storyRule'].some(key=>Object.hasOwn(settings,key)))
        fail('预设无法保留此条目的剧情触发条件，已取消本次导入。','story',sourceNumber);
      if(settings.useProbability===false || settings.probability==null)continue;
      const p=settings.probability;
      if((typeof p!=='number' && typeof p!=='string') || !Number.isFinite(Number(p)))fail(badMeta,'invalid',sourceNumber);
      if(Number(p)!==100)fail('预设无法保留此条目的触发概率，已取消本次导入。','probability',sourceNumber);
    }
  }
  function importBook(file:JsonObject) {
    const wrapped=object(file.character) && object(file.character.data)?file.character:file;
    const data=object(wrapped.data)?wrapped.data:{};
    const book=data.character_book ?? wrapped.character_book ?? (data.entries?data:wrapped);
    if(!object(book) || !Object.hasOwn(book,'entries'))return fail(unsupported,'format');
    return book;
  }
  function mapSourceNumber(input:string,uid:string) {
    // JSON.parse enumerates integer keys numerically. Only for diagnostics
    // after parseFile validated the original, prefix all decimal keys with
    // zero (including escaped digits). "9", "0", "01" become distinct
    // non-index keys "09", "00", "001" in this throwaway copy.
    // Match only an unescaped opening quote and a digit before the closing
    // quote. A single character class keeps long keys off the regex stack.
    const copy=input.replace(/^\uFEFF/,'').replace(/(?<!\\)"[\d\\u]*\d"(?=\s*:)/g,
      key=>/^\d+$/.test(JSON.parse(key))?'"0'+key.slice(1):key);
    const entries=importBook(JSON.parse(copy)).entries as JsonObject;
    return Object.keys(entries).indexOf(/^\d+$/.test(uid)?'0'+uid:uid)+1;
  }
  function worldCandidates(file:JsonObject,input:string) {
    const {entries,originalData}=file;
    if(!object(entries) && !Array.isArray(entries))return fail(unsupported,'format');
    const mapKeys=Array.isArray(entries)?[]:Object.keys(entries);
    checkCount(Array.isArray(entries)?entries.length:mapKeys.length);
    const companions=object(originalData) && Array.isArray(originalData.entries)?originalData.entries:[];
    checkCount(companions.length);
    for(const [i,row] of companions.entries())if(object(row))checkWorldGates(row,i+1);
    // The general converter tolerates unknown positions and coerces arbitrary
    // keyword objects to strings. Don't silently change a preset's triggers.
    const rows=Array.isArray(entries)?entries:Object.values(entries);
    const numeric=(key:string)=>/^(0|[1-9]\d*)$/.test(key);
    const nativeMap=!Array.isArray(entries) && mapKeys.every(numeric);
    const reorder=mapKeys.length>1 && mapKeys.some(key=>numeric(key) && Number(key)<0xffffffff);
    const sourceAt=(i:number):SourceNumber=>reorder?()=>mapSourceNumber(input,mapKeys[i]!):i+1;
    const order:{sourceNumber:SourceNumber;rank:number}[]=[];
    for(const [i,row] of rows.entries()){
      const sourceNumber=sourceAt(i);
      if(!object(row))fail(badMeta,'invalid',sourceNumber);
      checkWorldGates(row,sourceNumber);
      const extension=object(row.extensions)?row.extensions:{};
      // Mirror worldInfoToEntries' stable display order without changing
      // native UIDs, authored content or third-party extension fields.
      const hint=nativeMap && row.displayIndex!==undefined?row.displayIndex:extension.display_index;
      const rank=typeof hint==='string' && /^(0|[1-9]\d*)$/.test(hint)?Number(hint):hint;
      order.push({sourceNumber,rank:typeof rank==='number' && Number.isSafeInteger(rank) && rank>=0?rank:i});
      for(const pos of [row.position,extension.position]){
        if(pos!=null && !(typeof pos==='string' && positions.includes(pos)) &&
          !((typeof pos==='number' || typeof pos==='string') && /^[0-7]$/.test(String(pos))))fail(badMeta,'invalid',sourceNumber);
      }
      for(const keys of [row.key,row.keys,row.keysecondary,row.secondaryKeys,row.secondary_keys,row['触发关键词']]){
        if(keys!=null && typeof keys!=='string' &&
          !(Array.isArray(keys) && keys.length<=1024 && keys.every(key=>typeof key==='string')))fail(badMeta,'invalid',sourceNumber);
      }
    }
    // Pass only the checked lists. In particular, another nested book must
    // not override the list after the limit check. Treat array bodies as
    // authored text as well, even when the text itself looks like JSON.
    let book;
    try{book=app.TAFormats.worldInfoToBook({entries,originalData},'',true);}
    catch{
      // Native conversion errors lack a row number. Isolate the bad record
      // only on failure, before any ordering or empty-entry filtering.
      for(const source of [rows,companions])for(const [i,row] of source.entries()){
        try{app.TAFormats.worldInfoToBook({entries:[row]},'',true);}
        catch{return fail(badMeta,'invalid',source===rows?sourceAt(i):i+1);}
      }
      return fail(badMeta);
    }
    order.sort((a,b)=>a.rank-b.rank);
    const presets:AuthoringPreset[]=[],sourceNumbers:SourceNumber[]=[];
    for(const [i,entry] of book.entries.entries()){
      if(!entry.content?.trim())continue;
      // The native reader can combine a top-level probability switch with
      // an extension's probability value. Check the effective pair too.
      const {sourceNumber}=order[i]!;
      checkWorldGates(entry,sourceNumber);
      presets.push(fromEntry(entry));
      sourceNumbers.push(sourceNumber);
    }
    requireRows(presets,false,sourceNumbers);
    return presets;
  }
  function inspectImport(input:string,filename='',existing:readonly AuthoringPreset[]=[]) {
    if(typeof input!=='string')return fail(unsupported,'format');
    const name=filename.split(/[\\/]/).pop() ?? '';
    if(/\.(?:md|txt)$/i.test(name)){
      checkBytes(input);
      if(input.length>limits.content)return fail(badContent,'limit');
      if(!input.trim())return fail(empty,'empty');
      const preset=textPreset(name.replace(/\.[^.]+$/,'') || tr('未命名预设'),input);
      requirePreset(preset);
      return {kind:'text' as const,preset};
    }
    if(name.includes('.') && !/\.json$/i.test(name))return fail(unsupported,'format');
    const value=parseFile(input);
    if(object(value) && value.format===format){
      return {kind:'package' as const,format,version:1,presets:readPackage(value,existing)};
    }
    const file=Array.isArray(value)?{entries:value}:value;
    if(!object(file))return fail(unsupported,'format');
    const prompts=Array.isArray(file.prompts)?file.prompts:file.blocks;
    if(Array.isArray(prompts))return {kind:'prompts' as const,presets:promptCandidates(file,prompts)};
    return {kind:'world' as const,presets:worldCandidates(importBook(file),input)};
  }

  function validate(value:unknown):Adapted {
    const allowed=['summary','adaptedContent','adaptedKeys','notes'];
    if(!value || typeof value!=='object' || Array.isArray(value))
      return fail('模型返回的预设改配结果不完整，请重新改配（收到非对象）。','output');
    const row=value as Record<string,unknown>;
    const extra=Object.keys(row).filter(key=>!allowed.includes(key));
    if(extra.length)return fail('模型返回的预设改配结果不完整，请重新改配（不支持字段：'+extra.join('、')+'）。','output');
    const bad:string[]=[];
    if(!text(row.summary,65536))bad.push('summary');
    if(!text(row.adaptedContent,limits.content))bad.push('adaptedContent');
    if(!strings(row.adaptedKeys))bad.push('adaptedKeys');
    if(!text(row.notes,65536,true))bad.push('notes');
    if(bad.length)return fail('模型返回的预设改配结果不完整，请重新改配（字段无效：'+bad.join('、')+'）。','output');
    return {summary:row.summary as string,adaptedContent:row.adaptedContent as string,
      adaptedKeys:(row.adaptedKeys as string[]).slice(),notes:row.notes as string};
  }
  function mappings(pairs:Pair[]):Pair[] {
    if(!Array.isArray(pairs) || pairs.length>limits.names || !pairs.every(p=>p && text(p.from,256,true) && text(p.to,256,true)))
      return fail('姓名替换表无效。最多填写 128 组，每个名字不超过 256 个字符。');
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
    requirePreset(preset);
    if(!['ai','local'].includes(options.mode ?? 'local'))return fail('请选择本地变量替换或语义智能改配。');
    const pairs=mappings(options.replacements ?? []),kind=options.targetKind ?? preset.targetKind;
    if(!['character_field','world_entry'].includes(kind))return fail(badKind);
    if(options.targetField!==undefined && !fields.includes(options.targetField))return fail(badField);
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
    requirePreset(preset,true);
    const rows=app.TAUI.state.lib.authoringPresets,live=store().byId(rows,preset.id);
    if(expected ? !matches(live,expected) : live)return fail(stale,'stale');
    const row=structuredClone(preset);
    if(!live)return commitPresets([row,...rows]);
    row.id=live.id;row.createdAt=live.createdAt;row.updatedAt=new Date().toISOString();
    return commitPresets(rows.map(item=>item===live?row:item),live.id);
  }
  async function saveBatch(presets:AuthoringPreset[]):Promise<Receipt> {
    requireRows(presets,true);
    const existing=app.TAUI.state.lib.authoringPresets;
    const used=new Set(existing.map(row=>store().idKey(row.id)));
    for(const row of presets){
      const id=store().idKey(row.id);
      if(used.has(id))fail(stale,'stale');
      used.add(id);
    }
    return commitPresets([...structuredClone(presets),...existing]);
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
    requirePreset(preset);
    const content=contentIssue(result.adaptedContent);
    if(content)return fail(content);
    if(!['character_field','world_entry'].includes(to.targetKind))return fail(badKind);
    const lib=app.TAUI.state.lib,isCard=to.targetKind==='character_field';
    const kind=isCard?'characters':'worldBooks',field=to.targetField ?? result.targetField ?? preset.targetField;
    if(!isCard)requireOutlet(preset.entryMeta);
    const live=isCard?store().byId(lib.characters,to.cardId):store().byId(lib.worldBooks,to.bookId);
    if(!live)return fail(isCard?'请先选择目标角色卡。':'请先选择目标世界书。','target');
    if(isCard && (!field || !fields.includes(field) || (result.targetField && field!==result.targetField)))return fail(badField);
    if(isCard && (app.TAWorkLocks?.locked(live as Card,field!) || (live as Card).lockedFields?.includes(field!)))return fail(locked,'locked');
    if(!matches(live,to.expected))return fail(stale,'stale');
    if(!isCard && !text(result.adaptedName,1024))return fail('请填写预设名称。');
    if(!isCard && (!strings(result.adaptedKeys) || !strings(result.adaptedSecondaryKeys)))return fail(badMeta);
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

  Object.assign(globalThis,{TAAuthoringPresets:{categories,fields,limits,valid,diagnosePreset,isBuiltin:reserved,builtins,byId,fresh,entryMeta,
    fromCard,fromEntry,exportPackage,readPackage,inspectImport,validate,adapt,scan,repair,nameResidues,replaceNames,
    save,saveBatch,remove,importPackage,apply,undo}});
})();
