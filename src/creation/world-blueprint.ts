/// <reference lib="dom" />
// A blueprint stores editable slots and selected text, never library objects or provider configurations.
(() => {
  type Id = string | number;
  type Pair = {from:string; to:string};
  type Entry = LibraryEntry & {id:Id};
  type Book = Omit<LibraryBook,'id'|'entries'> & {id:Id; entries:Entry[]};
  type Card = LibraryCard & {id:Id; embeddedBookId?:Id|null; statusBar?:{bookId?:Id; worldEntryId?:Id}};
  type Passage = {key:string; label:string; text:string; leading?:string; separator?:string; trailing?:string};
  type Document = {id:Id; name:string; edition:string; parts:Passage[]};
  type Selection = Document & {priority?:string; anchor?:boolean; patchedText?:string; note:string; replacements?:Pair[]};
  type Library = {characters:Card[]; worldBooks:Book[]; writingReferences:Document[]};
  type Material = {name:string; parts:{label:string; text:string}[]};
  type Preset = {id:Id; name:string; sourceNames:string[]; entryMeta?:LibraryEntry};
  type Size = 'short'|'standard'|'deep';
  type PendingText = {recordId:string;partialContent:string;stage:'draft'|'polish'};
  type Spec = {category:string; comment:string; constant:boolean; keys:string[]; position:string; depth:number;
    order:number; length:Size; summary:string};
  type OutlinePending = {recordId?:string;offset:number;total:number;rows:Spec[];slotIds:Id[];fingerprint:string};
  type Row = Spec & {
    id:Id; selected:boolean; enabled:boolean; secondaryKeys:string[]; selective:boolean; outletName:string;
    selectiveLogic:number; caseSensitive:boolean|null; matchWholeWords:boolean|null;
    source:'ai_write'|'verbatim'|'inherit'|'preset'; sourceBookId:Id|null; sourceEntryId:Id|null; referenceId:Id|null;
    presetId:Id|null; adaptMode:'local'|'ai'; replacements:Pair[]; sourceNames:string[];
    modelMode:'default'|'single'|'relay'; profileId:string; polishProfileId:string; instruction:string;
    locked:boolean; state:'idle'|'running'|'done'|'error'; error:string; warning:string;
    content:string; draft:string; polished:string; version:'draft'|'polished'|'manual';
    pendingText?:PendingText;
  };
  type Project = {id:Id; owner:string; title:string; overview:string; cast:string; skeleton:string;
    cardId:Id|null; bookId:Id|null; profileId:string; relayEnabled:boolean; polishProfileId:string;
    materials:Selection[]; rows:Row[]; step:number;outlinePending?:OutlinePending};
  type Target = ['worldBooks',Book]|['characters',Card];
  type Operation = {kind:'add';path:['worldBooks'];value:Book}
    |{kind:'add-entry';path:['worldBooks'];id:Id;value:Entry}
    |{kind:'set';path:['characters'];id:Id;field:'embeddedBookId';before?:Id|null;after:Id};
  type Receipt = {owner:string; bookId:Id; previousBookId?:Id; operations:Operation[]};
  type Context = {current?:{count?:number;offset?:number};reference?:{directory?:{source?:string}[]}};
  type Continuation = {continuation:string;done:boolean};
  type Result = {rows:Spec[]}|{content:string}|Continuation;
  type Task = 'world-blueprint:outline'|'world-blueprint:entry'|'world-blueprint:entry-continue';
  const app=globalThis as typeof globalThis & {
    TAStore:{
      idKey(id:unknown):string|undefined; sameId(a:unknown,b:unknown):boolean;
      byId<T extends {id:Id}>(list:T[],id:unknown):T|null;
      uid(prefix:string):string; legacyIdentity?():string; sameValue(a:unknown,b:unknown):boolean;
    };
    TALibraryDB?:{identity?():string};
    TAI18n?:{t(key:string,vars?:Record<string,string|number>):string};
    TAJsonRecovery:{overlap(prefix:string,tail:string):string};
    TAFirstCard:{revision(value:string):string};
    NIJANCreationOutput:{salvage(record:unknown):{result:{rows:Spec[]}}|null};
    TAModelProviders:typeof TAModelProviders;
    TAUI:{state:{lib:Library;replyReference?:{bookId?:Id}}};
    TAFormats:{POSITIONS:{id:string}[]};
    TAWorkLocks:{locked(row:Row|Entry):boolean};
    TAEntryImpact:{
      cardBook(card:Card):Id|undefined;
      referencesEntries(lib:Library,bookId:Id,ids:Id[],reply?:unknown):boolean;
    };
    TAHistory:{commitWorks(next:Library,targets:Target[],options:{reason:string;recordChanges:true;forbidBoundDeletion?:{kind:string;id:Id}[]}):Promise<void>};
    NIJANAI:{undo(next:Library,receipt:Receipt):void;addedWorks(receipt:Receipt):{kind:string;id:Id}[]};
    TAContext:{estimate(text:string):{chars:number;tokens:number}};
    NIJANModel:{
      runTask(task:string,input:unknown,options:{signal:AbortSignal;profileId:string;label:string;blueprintOutputLimit?:number;
        semantic?:{base:{content:string}}}):Promise<unknown>;
      history?():{id:string;task:string;recovery?:{partialContent?:string;context:Record<string,unknown> & Context;
        round:number;nextId?:string;delivered?:boolean}}[];
      MAX_CONTINUATION_ROUNDS:number;
      continueOutput(source:unknown,options:{signal:AbortSignal;profileId:string;deferDelivery:true}):Promise<{
        result:unknown;finishContinuation(delivered:boolean):Promise<void>}>;
      requestLimit?(context?:number,profileId?:string):number;
      capabilities?(id:string):{context?:number;manual?:number};
      outputBudget?(task:Task,id:string):{safeOutputTokens:number;effectiveMaxOutput:number;wireMaxOutput?:number;thinkingReserve:number};
      inspectRequestBudget?(task:Task,input:unknown,options:{profileId:string;blueprintOutputLimit?:number}):{fits:boolean;reason:string;uncertainWindow:boolean;reservedTokens:number;thinkingTokens:number;remainingTokens:number|null}|undefined;
    };
    TAWritingSourceSession:{
      snapshot(list:Selection[]):Selection[];
      select(doc:Document,keys:string[],options:{priority:string}):Selection;
      maskPins<T>(input:T,list:Selection[]):T;
    };
    TAWritingReferences:{
      priority(material:Selection):string;
      isPin(material:Selection):boolean;
      pinParts(doc:Document,parts:Passage[]):Passage[];
      pinText(material:Selection):string;
      pinSummary(text:string,note?:string):string;
      validOptions(options:{replacements:Pair[]}):boolean;
    };
    TAAuthoringPresets:{
      replaceNames(text:string,pairs:Pair[]):string;
      nameResidues(text:string,names:string[],pairs:Pair[],limit:number):{from:string;start:number;end:number}[];
      byId(lib:Library,id:Id):Preset|undefined;
      fromEntry(entry:Entry,sourceNames:string[]):Preset;
      adapt(preset:Preset,options:{mode:'local'|'ai';targetKind:'world_entry';replacements:Pair[];card?:Card;book?:Book;references:Material[];
        profileId:string;signal:AbortSignal;instruction:string}):Promise<{
          adaptedContent:string; adaptedKeys:string[]; adaptedSecondaryKeys:string[];
        }>;
    };
  };
  const store=()=>app.TAStore;
  const owner=()=>app.TALibraryDB?.identity?.() ?? store().legacyIdentity?.() ?? '';
  const validId=(id:unknown):id is Id=>store().idKey(id)!==undefined;
  const tr=(key:string)=>app.TAI18n?.t(key) ?? key;
  const object=(value:unknown):value is Record<string,unknown>=>!!value && typeof value==='object' && !Array.isArray(value);
  const text=(value:unknown):value is string=>typeof value==='string' && !/[\ud800-\udfff]/u.test(value);
  const filled=(value:unknown):value is string=>text(value) && value.trim().length>0;
  const strings=(value:unknown):value is string[]=>Array.isArray(value) && value.every(text);
  const size=(value:unknown):value is Size=>value==='short' || value==='standard' || value==='deep';
  const position=(value:unknown):value is string=>app.TAFormats.POSITIONS.some(p=>p.id===value);
  const stale='资料库已变化，请重新打开。',invalid='蓝图目录或正文格式不正确，请重试。';
  const missing='找不到这行的来源，请重新选择。',locked='只读锁已开启';
  function requireValue(condition:unknown,key=invalid):asserts condition {
    if(!condition)throw Error(key);
  }
  function checkOwner(project:{owner:string}){
    requireValue(project.owner===owner(),stale);
  }
  function targets(project:Project,library:Library){
    checkOwner(project);
    const card=store().byId(library.characters,project.cardId),book=store().byId(library.worldBooks,project.bookId);
    requireValue((project.cardId===null || card) && (project.bookId===null || book),stale);
    return {card,book};
  }
  function triggerSettings({selectiveLogic=0,caseSensitive=null,matchWholeWords=null,outletName=''}:LibraryEntry){
    requireValue([0,1,2,3].includes(selectiveLogic) && text(outletName) &&
      [caseSensitive,matchWholeWords].every(v=>v===null || typeof v==='boolean'));
    return {selectiveLogic,caseSensitive,matchWholeWords,outletName};
  }
  function row(input:Partial<Row>={}):Row {
    return {
      id:input.id ?? store().uid('slot'),selected:input.selected!==false,
      category:input.category ?? '',comment:input.comment ?? '',constant:input.constant===true,
      keys:[...input.keys ?? []],secondaryKeys:[...input.secondaryKeys ?? []],
      enabled:input.enabled!==false,selective:input.selective!==false,...triggerSettings(input),
      position:input.position ?? 'before_char',depth:input.depth ?? 4,order:input.order ?? 100,
      length:input.length ?? 'standard',summary:input.summary ?? '',source:input.source ?? 'ai_write',
      sourceBookId:input.sourceBookId ?? null,sourceEntryId:input.sourceEntryId ?? null,
      referenceId:input.referenceId ?? null,presetId:input.presetId ?? null,adaptMode:input.adaptMode ?? 'local',
      replacements:(input.replacements ?? []).map(({from,to})=>({from,to})),sourceNames:[...input.sourceNames ?? []],
      modelMode:input.modelMode ?? 'default',profileId:input.profileId ?? '',polishProfileId:input.polishProfileId ?? '',
      instruction:input.instruction ?? '',locked:input.locked===true,state:input.state ?? 'idle',
      content:input.content ?? '',draft:input.draft ?? '',polished:input.polished ?? '',version:input.version ?? 'manual',
      ...(input.pendingText && {pendingText:{recordId:input.pendingText.recordId,partialContent:input.pendingText.partialContent,
        stage:input.pendingText.stage}}),
      error:input.error ?? '',warning:input.warning ?? '',
    };
  }
  function skeletons(){
    const groups=[
      ['solo','单主角深度精雕',['世界总纲','核心关系','日常场景','情感进阶','私密机制']],
      ['ensemble','多角色群像大世界',['世界观规则','势力地标','核心主角群','配角群像','事件节点']],
      ['rules','规则与机制扩展包',['核心公理','数值规则','触发机制','边界条款']],
    ] as const;
    return groups.map(([id,name,labels])=>({id,name:tr(name),rows:labels.map((key,i)=>{
      const label=tr(key);
      return row({category:label,comment:label,constant:i===0,keys:i?[label]:[],order:100+i*10});
    })}));
  }
  function project(input:Partial<Project>={}):Project {
    return {id:input.id ?? store().uid('blueprint'),owner:input.owner ?? owner(),step:input.step ?? 1,
      skeleton:input.skeleton ?? 'solo',title:input.title ?? '',overview:input.overview ?? '',cast:input.cast ?? '',
      cardId:input.cardId ?? null,bookId:input.bookId ?? null,profileId:input.profileId ?? '',
      relayEnabled:input.relayEnabled===true,polishProfileId:input.polishProfileId ?? '',
      materials:app.TAWritingSourceSession.snapshot(input.materials ?? []),
      ...(input.outlinePending && {outlinePending:structuredClone(input.outlinePending)}),
      rows:input.rows?.map(row) ?? skeletons()[0]!.rows};
  }
  function metadata(e:LibraryEntry,defaultSelective=false){
    return {category:e.category ?? '',constant:!!e.constant,position:e.position ?? 'before_char',
      depth:e.depth ?? 4,order:e.order ?? 100,keys:[...e.keys ?? []],secondaryKeys:[...e.secondaryKeys ?? e.secondary_keys ?? []],
      enabled:e.enabled!==false,selective:e.selective ?? defaultSelective,...triggerSettings(e)};
  }
  function extract(library:Library,bookId:Id){
    const book=store().byId(library.worldBooks,bookId);
    requireValue(book,missing);
    const sourceNames=library.characters.filter(c=>store().sameId(app.TAEntryImpact.cardBook(c),book.id))
      .map(c=>c.name).filter(filled);
    return book.entries.map(e=>row({...metadata(e),comment:e.comment || e.category || tr('未命名'),
      sourceBookId:book.id,sourceEntryId:e.id,sourceNames}));
  }
  function attachPreset(slot:Row,preset:Preset,card?:Card){
    requireValue(!slot.locked && slot.state!=='running',locked);
    const sourceNames=[...preset.sourceNames];
    // Old presets default to selective, while an unflagged native entry does not.
    Object.assign(slot,{...preset.entryMeta?metadata(preset.entryMeta,true):{},source:'preset',presetId:preset.id,
      comment:slot.comment || preset.name,sourceNames,
      replacements:sourceNames.map(from=>({from,to:card?.name ?? ''}))});
  }
  function selectDocument(doc:Document,priority='normal'){
    return app.TAWritingSourceSession.select(doc,doc.parts.map(part=>part.key),{priority});
  }

  // Only the nine literary/injection fields can come from an outline. The model
  // cannot choose a source, a profile, a lock, an ID, or a write destination.
  const specFields=['category','comment','constant','keys','position','depth','order','length','summary'];
  function validSpec(v:unknown){
    return object(v) && text(v.category) && text(v.comment) && typeof v.constant==='boolean' && strings(v.keys)
      && position(v.position) && Number.isSafeInteger(v.depth) && Number(v.depth)>=0 && Number.isSafeInteger(v.order)
      && size(v.length) && text(v.summary);
  }
  // Position is assigned by the local page order, never by a model ID.
  function outlineRow(value:Record<string,unknown>,index:number,input?:Context,ignored?:Set<string>){
    const copy={...value};
    const source=input?.reference?.directory?.[(input.current?.offset ?? 0)+index]?.source ?? 'ai_write';
    if(Number.isSafeInteger(copy.slot) && Number(copy.slot)>0){delete copy.slot;ignored?.add('slot');}
    if(copy.source===source){delete copy.source;ignored?.add('source');}
    return copy;
  }
  function rowError(index:number,fields:string[],extra=false){
    const names=fields.join('、'),key=extra?'bp.unsupportedFields':'bp.invalidFields';
    const message=app.TAI18n?.t(key,{row:index+1,fields:names});
    return message && message!==key ? message : invalid+'（第 '+(index+1)+' 行'+(extra?'含不支持字段':'字段无效')+'：'+names+'）';
  }
  function validate(task:Task,raw:unknown,input?:Context):Result {
    requireValue(object(raw),invalid+'（收到非对象）');
    const topKeys=Object.keys(raw);
    if(task==='world-blueprint:entry-continue'){
      requireValue(topKeys.length===2 && filled(raw.continuation) && typeof raw.done==='boolean');
      return {continuation:raw.continuation,done:raw.done};
    }
    if(task==='world-blueprint:entry'){
      requireValue(topKeys.length===1 && topKeys[0]==='content',invalid+'（顶层只允许 content 字段）');
      requireValue(filled(raw.content),invalid+'（content 不能为空）');
      return {content:raw.content};
    }
    const count=input?.current?.count;
    requireValue(task==='world-blueprint:outline' && topKeys.length===1 && topKeys[0]==='rows',invalid+'（顶层只允许 rows 字段）');
    requireValue(Array.isArray(raw.rows) && raw.rows.length>0 && raw.rows.length<=12 &&
      (count===undefined || raw.rows.length===count),invalid+'（rows 数量不符合要求）');
    const rows=raw.rows.map((item:unknown,index:number)=>{
      const number=(input?.current?.offset ?? 0)+index;
      requireValue(object(item),rowError(number,['rows']));
      const v=outlineRow(item,index,input);
      const extra=Object.keys(v).filter(key=>!specFields.includes(key));
      requireValue(!extra.length,rowError(number,extra,true));
      const bad:string[]=[];
      if(!filled(v.category) || v.category.length>256)bad.push('category');
      if(!filled(v.comment) || v.comment.length>256)bad.push('comment');
      if(typeof v.constant!=='boolean')bad.push('constant');
      if(!strings(v.keys) || v.keys.length>32 || !v.keys.every(k=>filled(k) && k.length<=256))bad.push('keys');
      if(!position(v.position))bad.push('position');
      if(!Number.isSafeInteger(v.depth) || Number(v.depth)<0)bad.push('depth');
      if(!Number.isSafeInteger(v.order))bad.push('order');
      if(!size(v.length))bad.push('length');
      if(!filled(v.summary) || v.summary.length>1000)bad.push('summary');
      requireValue(!bad.length,rowError(number,bad));
      return v as Spec;
    });
    return {rows};
  }
  function continuationInput(context:Record<string,unknown>,partialContent:string){
    requireValue(filled(partialContent) && object(context.current));
    const {card,reference,current}=context;
    const slot=Object.fromEntries([...specFields,'slot','instruction','stage'].filter(k=>Object.hasOwn(current,k)).map(k=>[k,current[k]]));
    // Keep the same masked draft used for the original polish request.
    if(current.stage==='polish' && text(current.draft))slot.draft=current.draft;
    return {...(card?{card}:{}),reference,current:slot,tailAnchor:Array.from(partialContent.slice(-1600)).slice(-800).join('')};
  }
  function mergeContinuation(partialContent:string,raw:unknown){
    requireValue(filled(partialContent));
    const result=validate('world-blueprint:entry-continue',raw);
    requireValue('continuation' in result);
    const {continuation,done}=result;
    const echo=app.TAJsonRecovery.overlap(partialContent,continuation);
    // One shared punctuation mark or repeated syllable is not evidence of
    // an echo. Trim a sentence boundary or a longer, unique verbatim seam.
    const sentence=/[^\s。！？.!?][。！？.!?\n]\s*$/u.test(echo);
    const unique=partialContent.indexOf(echo)===partialContent.length-echo.length;
    const long=Array.from(echo).length>=(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(echo)?3:5);
    const skip=unique && (sentence || long) ? echo.length : 0;
    requireValue(continuation.slice(skip).trim().length);
    return {content:partialContent+continuation.slice(skip),done};
  }
  function slotSpec(r:Row,slot:number){
    const {category,comment,constant,keys,position,depth,order,length,summary,source}=r;
    return {slot,category,comment,constant,keys:[...keys],position,depth,order,length,summary,source};
  }
  function pinFor(p:Project,lib:Library,id:Id|null){
    if(!validId(id))return;
    // The source ID can outlive its selection on a completed row. Only an
    // explicit selection can authorize inserting the entire document again.
    const attached=store().byId(p.materials,id);
    if(!attached)return;
    if(app.TAWritingReferences.isPin(attached))return attached;
    const doc=store().byId(lib.writingReferences,id);
    // A row can explicitly promote an ordinary selection. Retain its exact
    // selected passages, and recover spacing only from the same source edition.
    const parts=doc && doc.edition===attached.edition
      ? app.TAWritingReferences.pinParts(doc,attached.parts) : attached.parts;
    return {...attached,priority:'verbatim',parts};
  }
  function materials(p:Project,lib:Library){
    const selected=new Map(p.materials.map(item=>[store().idKey(item.id),item]));
    for(const r of p.rows)if(r.source==='verbatim' && r.selected){
      const pin=pinFor(p,lib,r.referenceId);
      if(pin)selected.set(store().idKey(pin.id),pin);
    }
    return [...selected.values()];
  }
  function references(list:Selection[]):Material[]{
    return list.filter(m=>!app.TAWritingReferences.isPin(m)).map(m=>({
      name:m.name,parts:m.parts.map(({label,text})=>({label,text})),
    }));
  }
  // Explicit projections exclude images, file links, credentials and editor-only metadata.
  function cardText(card:Card){
    const {id,name,description,personality,scenario,first_mes,mes_example,system_prompt,post_history_instructions}=card;
    return {id,name,description,personality,scenario,first_mes,mes_example,system_prompt,post_history_instructions};
  }
  // Freeze a pass's directory before its first generation. Local preset and
  // inheritance rows may subsequently change their own names and keys.
  function prefix(p:Project,lib:Library,slots:Row[]){
    const {card,book}=targets(p,lib);
    const existing=(book?.entries ?? []).map(e=>({category:e.category,comment:e.comment,keys:e.keys?.slice(),
      constant:!!e.constant,position:e.position,depth:e.depth,order:e.order,enabled:e.enabled!==false}));
    const list=materials(p,lib),included=new Set(slots);
    const retained=p.rows.flatMap((r,i)=>r.selected && !included.has(r)?[slotSpec(r,i+1)]:[]);
    const reference={title:p.title,overview:p.overview,cast:p.cast,existing,retained,directory:slots.map((r,i)=>slotSpec(r,i+1)),
      references:references(list)};
    return {stable:app.TAWritingSourceSession.maskPins({...card?{card:cardText(card)}:{},reference},list),list};
  }
  function entryInput(fixed:ReturnType<typeof prefix>,slots:Row[],index:number,profileId:string,current:unknown){
    type Prior = {slot:number;comment:string;content?:string;summary?:string};
    const model=app.NIJANModel,capabilities=model.capabilities?.(profileId);
    const tokenWindow=capabilities?.manual || capabilities?.context;
    const output=model.outputBudget?.('world-blueprint:entry',profileId);
    const ceiling=app.NIJANModel.requestLimit?.(undefined,profileId) ?? 350000;
    const used=JSON.stringify({...fixed.stable,priorEntries:[],current});
    let budget=Math.max(0,Math.floor((ceiling-used.length)*0.7));
    const tier={short:4096,standard:8192,deep:16384}[slots[index]!.length];
    const reserve=Math.min(tier,output?.wireMaxOutput ?? output?.effectiveMaxOutput ?? tier);
    const room=tokenWindow ? Math.floor((tokenWindow-reserve)/1.05)-app.TAContext.estimate(used).tokens : Infinity;
    const prior=slots.slice(0,index).flatMap((r,i)=>r.state==='done'?[{r,slot:i+1}]:[]);
    // Reserve room for every summary first, then promote the most recent entries
    // that still fit. A local verbatim pin is represented only by its short note.
    const compact=prior.map(({r,slot})=>{
      const summary=r.source==='verbatim' ? app.TAWritingReferences.pinSummary(r.content,r.summary) :
        (r.summary || r.content).slice(0,240).replace(/[\ud800-\udbff]$/u,'');
      return {slot,comment:r.comment,summary};
    });
    // Keep the whole directory above even when an unusually small profile
    // cannot also fit all the summaries. Favor the nearest finished entries.
    const cost=(value:unknown)=>JSON.stringify(value).length+1;
    const chosen=new Map<number,Prior>();
    for(let i=compact.length-1;i>=0;i--){
      const summary=compact[i]!,size=cost(summary);
      if(size>budget)continue;
      chosen.set(i,summary);budget-=size;
    }
    const summaries=app.TAWritingSourceSession.maskPins({reference:[...chosen.values()].reverse()},fixed.list).reference;
    budget=Math.min(budget,Math.max(0,Math.floor(room/1.5)-cost(summaries)));
    for(let i=prior.length-1;i>=0;i--){
      const {r,slot}=prior[i]!,summary=chosen.get(i);
      if(r.source==='verbatim' || !summary)continue;
      const available=budget+cost(summary);
      if(r.content.length>available)continue;
      const full={slot,comment:r.comment,content:r.content},size=cost(full);
      if(size<=available){chosen.set(i,full);budget=available-size;}
    }
    // Use a projected reference for pin masking only. Both dynamic fields
    // remain outside the cacheable reference in the actual request.
    const tail={priorEntries:[...chosen.values()].reverse(),current};
    const input={...fixed.stable,...app.TAWritingSourceSession.maskPins({reference:tail},fixed.list).reference};
    const plan={profileId,...(reserve<tier && {blueprintOutputLimit:reserve})};
    let collapsed=false;
    for(;;){
      const report=model.inspectRequestBudget?.('world-blueprint:entry',input,plan);
      if(!report || report.fits)return {input,blueprintOutputLimit:plan.blueprintOutputLimit};
      const full=input.priorEntries.findIndex(item=>item.content!==undefined);
      if(full!==-1){
        input.priorEntries[full]=summaries[full]!;
        continue;
      }
      if(input.priorEntries.length){
        if(!collapsed && input.priorEntries.some(item=>item.summary &&
            item.summary===input.reference.directory[item.slot-1]?.summary)){
          // The full directory is always present. Avoid paying for its exact
          // summaries twice before dropping any of the completed slot IDs.
          collapsed=true;
          input.priorEntries=input.priorEntries.map(item=>
            item.summary && item.summary===input.reference.directory[item.slot-1]?.summary
              ? {slot:item.slot,comment:item.comment} : item);
        }else input.priorEntries=app.TAModelProviders.fewerPriorEntries(input.priorEntries);
        continue;
      }
      const blueprintOutputLimit=app.TAModelProviders.smallerEntryLimit(report);
      // The directory alone cannot fit the requested tier. When a smaller
      // reply is unavoidable, keep the nearest summary if the floor still fits.
      if(blueprintOutputLimit && summaries.length){
        const recent={...input,priorEntries:summaries.slice(-1)};
        const check=model.inspectRequestBudget?.('world-blueprint:entry',recent,plan);
        const limit=check && app.TAModelProviders.smallerEntryLimit(check);
        if(limit && model.inspectRequestBudget?.('world-blueprint:entry',recent,{profileId,blueprintOutputLimit:limit})?.fits)
          return {input:recent,blueprintOutputLimit:limit};
      }
      if(blueprintOutputLimit &&
          model.inspectRequestBudget?.('world-blueprint:entry',input,{profileId,blueprintOutputLimit})?.fits)
        return {input,blueprintOutputLimit};
      throw budgetError(report.reason);
    }
  }
  function budgetError(reason='请求和预留回复超过可用空间，请减少资料或换用更大窗口。'){
    return Object.assign(Error(tr(reason)),{code:'blueprint-budget'});
  }
  const outlineSlots=(p:Project)=>p.rows.filter(r=>r.selected && r.source==='ai_write' && r.state!=='done' && !r.locked);
  function outlineFingerprint(p:Project,fixed:ReturnType<typeof prefix>['stable']){
    // Tab navigation is harmless. A changed manuscript, selection or target is not.
    const {step,outlinePending,...snapshot}=project({...p,outlinePending:undefined});
    return app.TAFirstCard.revision(JSON.stringify([snapshot,fixed]));
  }
  const changedOutline='蓝图或目标已变化，请重新生成目录。';
  function outlineCurrent(p:Project,lib:Library){
    const slots=outlineSlots(p),pending=p.outlinePending;
    return !!pending && pending.total===slots.length && slots.every((r,i)=>store().sameId(r.id,pending.slotIds[i])) &&
      pending.fingerprint===outlineFingerprint(p,prefix(p,lib,slots).stable);
  }
  async function outline(p:Project,lib:Library,signal=new AbortController().signal,{resume=false}={}){
    const pending=resume?p.outlinePending:undefined;
    if(resume){
      checkOutline(pending);
      requireValue(outlineCurrent(p,lib),changedOutline);
    }else delete p.outlinePending;
    const slots=outlineSlots(p);
    requireValue(slots.length,'先启用至少一个待写的 AI 槽位。');
    const fixed=prefix(p,lib,slots).stable,changes=pending?.rows.slice() ?? [],before=JSON.stringify(p);
    const model=app.NIJANModel,task='world-blueprint:outline';
    const record=(id:unknown)=>model.history?.().find(r=>r.id===id && r.task===task);
    const fingerprint=outlineFingerprint(p,fixed),live=lib===app.TAUI?.state.lib;
    function guard(){
      checkOwner(p);
      requireValue(before===JSON.stringify(p) && slots.every(r=>p.rows.includes(r) && !r.locked && r.state!=='done'),stale);
    }
    while(changes.length<slots.length){
      const offset=changes.length;
      const current={stage:'outline',offset,count:Math.min(12,slots.length-offset)};
      const input={...fixed,current};
      let base=offset,finish:((ok:boolean)=>Promise<void>)|undefined;
      try{
        signal.throwIfAborted();
        const output=model.outputBudget?.(task,p.profileId);
        for(;;){
          const report=model.inspectRequestBudget?.(task,input,{profileId:p.profileId});
          if((!report || report.fits) && (!output || app.TAModelProviders.fitsOutlineOutput(current.count,output)))break;
          if(current.count===1)throw budgetError(report && !report.fits ? report.reason : undefined);
          current.count=app.TAModelProviders.outlineBatch(current.count);
        }
        const source=pending?.offset===offset && pending.recordId ? record(pending.recordId) : undefined;
        const recovery=source?.recovery,prior=recovery?.context.current;
        let raw:unknown;
        // A live continuation returns the entire page, including its saved prefix.
        // After history rotation the checkpoint alone authorizes the remaining rows.
        if(source && recovery && !recovery.nextId && !recovery.delivered && recovery.round<model.MAX_CONTINUATION_ROUNDS &&
            prior?.offset!=null && prior.count && prior.offset<offset && prior.offset+prior.count>offset &&
            prior.offset+prior.count<=offset+current.count){
          base=prior.offset;
          requireValue(store().sameValue(recovery.context,JSON.parse(JSON.stringify({...fixed,current:prior}))) &&
            store().sameValue(app.NIJANCreationOutput.salvage(source)?.result.rows,changes.slice(base)),changedOutline);
          const response=await model.continueOutput(source,{signal,profileId:p.profileId,deferDelivery:true});
          raw=response.result;finish=response.finishContinuation;
          current.offset=base;current.count=prior.count;
        }else{
          raw=await model.runTask(task,input,{signal,profileId:p.profileId,label:tr('生成目录蓝图')});
        }
        signal.throwIfAborted();guard();
        const parsed=validate(task,raw,input);
        requireValue('rows' in parsed);
        changes.push(...parsed.rows.slice(offset-base));
        await finish?.(true);
      }catch(error){
        await finish?.(false);
        guard();
        const failed=object(error) && error.recordId ? record(error.recordId) : undefined;
        if(failed || signal.aborted || object(error) && error.code==='blueprint-budget'){
          const recovered=failed && app.NIJANCreationOutput.salvage(failed)?.result.rows;
          if(recovered)changes.push(...recovered.slice(offset-base));
          if(changes.length && changes.length>(pending?.offset ?? 0)){
            p.outlinePending={offset:changes.length,total:slots.length,rows:changes,slotIds:slots.map(r=>r.id),fingerprint,
              ...(recovered && failed && {recordId:failed.id})};
          }
        }
        throw error;
      }
    }
    guard();
    const latest=live?app.TAUI.state.lib:lib;
    requireValue(changes.length===slots.length && outlineFingerprint(p,prefix(p,latest,slots).stable)===fingerprint,changedOutline);
    slots.forEach((r,i)=>{delete r.pendingText;Object.assign(r,changes[i],{state:'idle',error:''});});
    delete p.outlinePending;
    return p.rows;
  }

  function presetFor(lib:Library,r:Row){
    if(validId(r.presetId))return app.TAAuthoringPresets.byId(lib,r.presetId);
    if(!validId(r.sourceBookId) || !validId(r.sourceEntryId))return;
    const book=store().byId(lib.worldBooks,r.sourceBookId);
    const original=book && store().byId(book.entries,r.sourceEntryId);
    if(original)return app.TAAuthoringPresets.fromEntry(original,r.sourceNames);
  }
  function localSource(p:Project,lib:Library,r:Row){
    const refs=app.TAWritingReferences;
    if(r.source==='inherit'){
      requireValue(validId(r.sourceBookId) && validId(r.sourceEntryId),missing);
      const book=store().byId(lib.worldBooks,r.sourceBookId);
      const entry=book && store().byId(book.entries,r.sourceEntryId);
      requireValue(entry && filled(entry.content),missing);
      const pairs=r.replacements.filter(pair=>pair.to);
      const replace=(value:string)=>app.TAAuthoringPresets.replaceNames(value,pairs);
      return {content:replace(entry.content),sourceNames:r.sourceNames,keys:r.keys.map(replace),
        comment:replace(r.comment),category:replace(r.category),secondaryKeys:r.secondaryKeys.map(replace)};
    }
    const item=pinFor(p,lib,r.referenceId);
    requireValue(item,missing);
    const content=refs.pinText(item);
    const replacements=(item.replacements ?? []).map(({from,to})=>({from,to}));
    return {content,sourceNames:replacements.map(m=>m.from),replacements};
  }
  function residues(r:Row,names=r.sourceNames,replacements=r.replacements){
    const sources=[...new Set([...names,...r.replacements.map(pair=>pair.from)])];
    const fields={comment:r.comment,category:r.category,keys:r.keys.join('\n'),
      secondaryKeys:r.secondaryKeys.join('\n'),content:r.content};
    return Object.entries(fields).flatMap(([field,body])=>
      app.TAAuthoringPresets.nameResidues(body,sources,replacements,100).map(hit=>({...hit,field})));
  }
  function repair(r:Row){
    requireValue(!app.TAWorkLocks.locked(r) && r.state!=='running',locked);
    const replace=(value:string)=>app.TAAuthoringPresets.replaceNames(value,r.replacements);
    const fields={comment:replace(r.comment),category:replace(r.category),
      keys:r.keys.map(replace),secondaryKeys:r.secondaryKeys.map(replace)};
    edit(r,replace(r.content));
    Object.assign(r,fields);
  }
  function edit(r:Row,content:string,version:Row['version']='manual'){
    requireValue(!app.TAWorkLocks.locked(r) && r.state!=='running',locked);
    delete r.pendingText;
    r.content=content;r.version=version;r.state=filled(content)?'done':'idle';r.error='';
  }
  function version(r:Row,choice:'draft'|'polished'){
    requireValue(filled(r[choice]));
    edit(r,r[choice],choice);
  }
  function errorMessage(e:unknown){
    return object(e) && filled(e.message) ? e.message : invalid;
  }
  const fatalCodes=new Set(['auth-failed','missing-key','invalid-key','no-endpoint','no-model','profile-missing','blueprint-budget']);
  function connectionError(e:unknown){
    return object(e) && (e.connectionPreflight===true || (text(e.code) && fatalCodes.has(e.code)) ||
      [e.httpStatus,e.status,e.statusCode,e.code].some(n=>n===401 || n===403 || n==='401' || n==='403'));
  }
  function queue(p:Project,library:()=>Library,change:(r?:Row)=>void=()=>{}){
    let controller:AbortController|null=null,paused=false,wake:(()=>void)|undefined;
    let fixed:ReturnType<typeof prefix>|undefined;
    const requests:Row[]=[];
    function resume(){
      paused=false;wake?.();wake=undefined;
    }
    function pause(){
      if(controller && !controller.signal.aborted)paused=true;
    }
    function stop(){
      controller?.abort();resume();
    }
    const record=(id:unknown)=>app.NIJANModel.history?.().find(item=>item.id===id &&
      ['world-blueprint:entry','world-blueprint:entry-continue'].includes(item.task));
    async function generate(r:Row,signal:AbortSignal,guard:()=>void,remember:()=>void,pending?:PendingText){
      const lib=library(),{card,book}=targets(p,lib);
      const profileId=r.modelMode==='default'?p.profileId:r.profileId;
      if(r.source==='verbatim' || r.source==='inherit'){
        const local=localSource(p,lib,r);
        requireValue(filled(local.content),missing);
        return {...local,locked:true};
      }
      if(r.source==='preset'){
        // Expansion shares an index, never all the existing manuscripts.
        const index=book && {id:book.id,name:book.name,entries:book.entries.map(({id,comment,keys})=>({id,comment,keys}))};
        const list=materials(p,lib),masked=app.TAWritingSourceSession.maskPins({
          card:card && cardText(card),book:index,reference:{materials:references(list),instruction:r.instruction},
        },list);
        const preset=presetFor(lib,r);
        requireValue(preset,missing);
        const {adaptedContent,adaptedKeys,adaptedSecondaryKeys}=await app.TAAuthoringPresets.adapt(preset,{
          mode:r.adaptMode,targetKind:'world_entry',replacements:r.replacements.filter(pair=>pair.from && pair.to),
          card:masked.card ?? undefined,book:masked.book ?? undefined,references:masked.reference.materials,
          profileId,signal,instruction:masked.reference.instruction,
        });
        requireValue(filled(adaptedContent) && strings(adaptedKeys) && strings(adaptedSecondaryKeys));
        const replace=(text:string)=>app.TAAuthoringPresets.replaceNames(text,r.replacements);
        return {content:adaptedContent,sourceNames:preset.sourceNames.slice(),
          comment:replace(r.comment),category:replace(r.category),
          keys:adaptedKeys.length ? adaptedKeys : r.keys.map(replace),
          secondaryKeys:adaptedSecondaryKeys.length ? adaptedSecondaryKeys : r.secondaryKeys.map(replace)};
      }
      const slots=p.rows.filter(item=>item.selected),index=slots.indexOf(r);
      requireValue(index>=0);
      const current={...slotSpec(r,index+1),instruction:r.instruction};
      const write=async(id:string,draft?:string)=>{
        guard();
        const stage=draft?'polish':'draft',tail={...current,stage,...(draft?{draft}:{})};
        fixed??=prefix(p,lib,slots);
        let finish:((delivered:boolean)=>Promise<void>)|undefined;
        try{
          let raw:unknown;
          if(pending?.stage===stage){
            const {partialContent,recordId}=pending,source=record(recordId);
            const masked=app.TAWritingSourceSession.maskPins({reference:tail},fixed.list).reference;
            const input=continuationInput({...fixed.stable,current:masked},partialContent);
            if(source){
              requireValue(source.recovery?.partialContent===partialContent &&
                store().sameValue(continuationInput(source.recovery.context,partialContent),JSON.parse(JSON.stringify(input))),stale);
              const response=await app.NIJANModel.continueOutput(source,{signal,profileId:id,deferDelivery:true});
              finish=response.finishContinuation;raw=response.result;
            }else{
              // The device log rotates after 24 responses. Only an explicit
              // resume may rebuild the request from the project's own text.
              raw=await app.NIJANModel.runTask('world-blueprint:entry-continue',input,
                {signal,profileId:id,label:tr('续写蓝图条目'),semantic:{base:{content:partialContent}}});
            }
          }else{
            const {input,blueprintOutputLimit}=entryInput(fixed,slots,index,id,tail);
            raw=await app.NIJANModel.runTask('world-blueprint:entry',input,
              {signal,profileId:id,label:tr('按蓝图精写单条'),blueprintOutputLimit});
          }
          guard();
          const parsed=validate('world-blueprint:entry',raw);
          requireValue('content' in parsed);
          await finish?.(true);
          return parsed.content;
        }catch(error){
          await finish?.(false);
          const source=object(error) && error.recordId ? record(error.recordId) : undefined;
          const partialContent=source?.recovery?.partialContent;
          if(source && filled(partialContent)){
            guard();
            r.pendingText={recordId:source.id,partialContent,stage};remember();
          }
          throw error;
        }
      };
      const draft=pending?.stage==='polish' ? r.draft : await write(profileId);
      const relay=r.modelMode==='default'?p.relayEnabled:r.modelMode==='relay';
      if(!relay)return {content:draft};
      // Save the exact draft before starting the optional second request. Even
      // a reload or abort in the middle of polishing must retain this version.
      guard();
      if(r.pendingText?.stage==='draft')delete r.pendingText;
      Object.assign(r,{content:draft,draft,polished:'',version:'draft'});remember();change(r);
      const polished=await write(r.modelMode==='default'?p.polishProfileId:r.polishProfileId,draft);
      return {content:polished,draft,polished,version:'polished'};
    }
    async function process(r:Row,signal:AbortSignal,pending?:PendingText){
      if(app.TAWorkLocks.locked(r) || !r.selected)return;
      let expected='';
      const remember=()=>{expected=JSON.stringify(r);};
      const guard=()=>{
        signal.throwIfAborted();checkOwner(p);
        requireValue(!app.TAWorkLocks.locked(r) && p.rows.includes(r) && JSON.stringify(r)===expected,stale);
      };
      r.state='running';r.error='';r.warning='';remember();change(r);
      try{
        guard();
        requireValue(filled(r.comment) && validSpec(r));
        const result=await generate(r,signal,guard,remember,pending);
        guard();
        delete r.pendingText;
        Object.assign(r,{version:'manual',draft:'',polished:''},result,{state:'done'});
      }catch(e){
        const usable=filled(r.content);
        r.state=usable?'done':signal.aborted && !r.pendingText?'idle':'error';
        if(!signal.aborted){
          if(usable)r.warning=errorMessage(e);
          else r.error=errorMessage(e);
        }
        if(connectionError(e) || p.owner!==owner())stop();
      }finally{
        change(r);
      }
    }
    async function run(only?:Row,continuing=false){
      requireValue(!controller,'蓝图队列正在运行。');
      checkOwner(p);
      const pending=only?[only]:p.rows.filter(r=>r.selected && !r.locked && r.state==='idle');
      controller=new AbortController();
      const {signal}=controller;
      try{
        while((pending.length || requests.length) && !signal.aborted){
          if(paused)await new Promise<void>(resolve=>{wake=resolve;});
          if(signal.aborted)break;
          const requested=requests.shift(),r=requested ?? pending.shift()!;
          if(requested || only || r.state==='idle')await process(r,signal,continuing && only===r ? r.pendingText : undefined);
        }
      }finally{
        resume();controller=null;fixed=undefined;
        // A stop or auth failure also releases rows waiting for a manual
        // rewrite. Their controls must leave the pending state immediately.
        for(const cancelled of requests.splice(0))change(cancelled);
        change();
      }
    }
    async function continueEntry(id:Id){
      const r=store().byId(p.rows,id);
      requireValue(r?.selected && r.source==='ai_write' && r.pendingText,missing);
      requireValue(!app.TAWorkLocks.locked(r) && r.state!=='running',locked);
      requireValue(r.pendingText.stage!=='polish' || filled(r.draft) && (r.modelMode==='default'?p.relayEnabled:r.modelMode==='relay'),stale);
      return run(r,true);
    }
    async function rewrite(id:Id,options:{instruction?:string;profileId?:string}={}){
      const r=store().byId(p.rows,id);
      requireValue(r && r.selected,missing);
      requireValue(!app.TAWorkLocks.locked(r) && r.state!=='running',locked);
      if(options.instruction!==undefined)r.instruction=options.instruction;
      if(options.profileId!==undefined){r.modelMode='single';r.profileId=options.profileId;}
      if(!controller)return run(r);
      if(!requests.includes(r))requests.push(r);
      change(r);
    }
    return {run,rewrite,continueEntry,pause,resume,stop,get running(){return !!controller;},get paused(){return paused;},
      get signal(){return controller?.signal;},
      pending:(r:Row)=>requests.includes(r)};
  }

  const key='quilvori.world-blueprint.v1';
  type Checkpoint = Pick<Storage,'getItem'|'setItem'|'removeItem'>;
  const revisions=new WeakMap<Project,{revision:string;storage:Checkpoint}>();
  let active:Checkpoint|undefined;
  // One modal can own the checkpoint at a time. Studio sessions take a
  // detached snapshot instead of overwriting the editor's global checkpoint.
  function sessionCheckpoint(initial:Project|null,change:(next:Project|null)=>void){
    let value=initial ? JSON.stringify({version:1,revision:store().uid('checkpoint'),project:initial}) : null;
    const scoped:Checkpoint={
      getItem:()=>value,
      setItem:(_key,next)=>{change(JSON.parse(next).project);value=next;},
      removeItem:()=>{change(null);value=null;},
    };
    active=scoped;
    return ()=>{if(active===scoped)active=undefined;};
  }
  const checkpointError='无法恢复蓝图断点，请清空后重新开始。';
  function checkOutline(saved:unknown):asserts saved is OutlinePending{
    requireValue(object(saved) && Object.keys(saved).every(k=>['recordId','offset','total','rows','slotIds','fingerprint'].includes(k)) &&
      (saved.recordId===undefined || filled(saved.recordId)) && filled(saved.fingerprint) &&
      Array.isArray(saved.slotIds) && saved.slotIds.every(validId) && saved.total===saved.slotIds.length &&
      new Set(saved.slotIds.map(id=>store().idKey(id))).size===saved.total &&
      Array.isArray(saved.rows) && saved.rows.length>0 && saved.rows.length<=saved.slotIds.length && saved.offset===saved.rows.length &&
      saved.rows.every(r=>object(r) && Object.keys(r).every(k=>specFields.includes(k))),checkpointError);
    for(let i=0;i<saved.rows.length;i+=12)validate('world-blueprint:outline',{rows:saved.rows.slice(i,i+12)});
  }
  function checkProject(value:unknown):asserts value is Project{
    requireValue(object(value) && validId(value.id) && text(value.owner) && typeof value.relayEnabled==='boolean' &&
      [1,2,3,4].includes(Number(value.step)) && typeof value.step==='number' &&
      [value.title,value.overview,value.cast,value.skeleton,value.profileId,value.polishProfileId].every(text) &&
      [value.cardId,value.bookId].every(v=>v===null || validId(v)) &&
      Array.isArray(value.materials) && Array.isArray(value.rows),checkpointError);
    if(value.outlinePending!==undefined)checkOutline(value.outlinePending);
    const seen=new Set<string>();
    for(const r of value.rows){
      requireValue(object(r) && validId(r.id) && !seen.has(String(r.id)) && validSpec(r) &&
        [r.selected,r.enabled,r.selective,r.locked].every(v=>typeof v==='boolean') && strings(r.secondaryKeys) &&
        strings(r.sourceNames) && Array.isArray(r.replacements) && app.TAWritingReferences.validOptions({replacements:r.replacements}) &&
        [r.sourceBookId,r.sourceEntryId,r.referenceId,r.presetId].every(v=>v===null || validId(v)) &&
        [r.content,r.error,r.warning,r.draft,r.polished,r.profileId,r.polishProfileId,r.instruction,r.outletName].every(text) &&
        ['verbatim','ai_write','inherit','preset'].some(v=>r.source===v) && (r.adaptMode==='ai' || r.adaptMode==='local') &&
        ['default','single','relay'].some(v=>r.modelMode===v) && ['draft','polished','manual'].some(v=>r.version===v) &&
        ['idle','running','done','error'].some(v=>r.state===v) && (r.state!=='done' || filled(r.content)) &&
        (!r.locked || r.state==='done'),checkpointError);
      seen.add(String(r.id));
      if(r.pendingText!==undefined)requireValue(object(r.pendingText) && filled(r.pendingText.recordId) &&
        filled(r.pendingText.partialContent) && (r.pendingText.stage==='draft' || r.pendingText.stage==='polish'),checkpointError);
    }
  }
  function saved(storage:Checkpoint){
    const raw=storage.getItem(key);
    if(raw===null)return null;
    let data:unknown;
    try{ data=JSON.parse(raw); }catch{throw Error(checkpointError);}
    requireValue(object(data) && data.version===1 && filled(data.revision) && object(data.project),checkpointError);
    return {revision:data.revision,project:data.project};
  }
  function load(storage:Checkpoint=active ?? localStorage){
    const data=saved(storage);
    if(!data || data.project.owner!==owner())return null;
    checkProject(data.project);
    const p=project(data.project);
    for(const r of p.rows)if(r.state==='running')r.state=filled(r.content)?'done':r.pendingText?'error':'idle';
    revisions.set(p,{revision:data.revision,storage});
    return p;
  }
  function current(p:Project,storage:Checkpoint){
    checkOwner(p);
    const data=saved(storage);
    const revision=data?.project.owner===p.owner ? data.revision : undefined;
    requireValue(revision===revisions.get(p)?.revision,'另一窗口已更新蓝图，请重新打开。');
  }
  function save(p:Project,storage:Checkpoint=active ?? localStorage){
    current(p,storage);
    const value=project(p);
    checkProject(value);
    const revision=store().uid('checkpoint');
    const data=JSON.stringify({version:1,revision,project:value});
    requireValue(!/data:image\/[^,\s]+;base64,/i.test(data),'图片不会写入蓝图断点，请移除图片数据。');
    storage.setItem(key,data);
    revisions.set(p,{revision,storage});
  }
  function clear(p?:Project,storage:Checkpoint=active ?? localStorage){
    if(p){current(p,storage);revisions.delete(p);}
    storage.removeItem(key);
  }
  function health(p:Project,lib:Library){
    const {book}=targets(p,lib),selected=p.rows.filter(r=>r.selected);
    const names=[...new Set(selected.flatMap(r=>r.sourceNames.concat(r.replacements.map(pair=>pair.from))))];
    // A generated neighbouring row can use the agreed longer name too.
    // Never infer a mapping when two slots disagree or the row has its own.
    const shared=new Map<string,string>();
    for(const {from,to} of selected.flatMap(r=>r.replacements))if(from)
      shared.set(from,shared.has(from) && shared.get(from)!==to?'':to);
    const approved=[...shared].filter(([from,to])=>to.includes(from)).map(([from,to])=>({from,to}));
    const warnings=selected.flatMap(r=>{
      const own=new Set(r.replacements.map(pair=>pair.from));
      const pairs=r.replacements.concat(approved.filter(pair=>!own.has(pair.from))).slice(0,128);
      return residues(r,names,pairs).map(hit=>({...hit,id:r.id,comment:r.comment}));
    });
    const orphans:string[]=[],words=new Map<string,string[]>();
    let chars=0,tokens=0,constants=0;
    for(const entry of [...(book?.entries ?? []),...selected]){
      if(entry.enabled===false)continue;
      const label=entry.comment || tr('未命名');
      const keys=new Set((entry.keys ?? []).map(k=>k.trim().toLowerCase()).filter(Boolean));
      if(!entry.constant && !keys.size)orphans.push(label);
      for(const k of keys){
        if(!words.has(k))words.set(k,[]);
        words.get(k)!.push(label);
      }
      if(entry.constant){
        constants++;
        const amount=app.TAContext.estimate(entry.content ?? '');
        chars+=amount.chars;tokens+=amount.tokens;
      }
    }
    const collisions=[...words].filter(([,comments])=>comments.length>1).map(([key,comments])=>({key,comments}));
    return {orphans,collisions,constants,chars,tokens,warnings,selected:selected.length,
      unfinished:selected.filter(r=>r.state!=='done' || !filled(r.content) || !filled(r.comment)).length};
  }
  const applying=new WeakSet<Project>();
  async function commit(p:Project,options:{bind?:'replace'|'keep';expectedBinding?:Id|null}={}){
    requireValue(!applying.has(p),stale);
    const checkpoint=revisions.get(p);
    if(checkpoint)current(p,checkpoint.storage);
    const lib=app.TAUI.state.lib,{book,card}=targets(p,lib),selected=p.rows.filter(r=>r.selected);
    requireValue(selected.length && selected.every(r=>r.state==='done' && filled(r.comment) && filled(r.content) && validSpec(r)),
      '请先完成勾选条目的正文和标题。');
    requireValue(selected.every(r=>r.position!=='outlet' || filled(r.outletName)),'缺少出口名');
    requireValue(!selected.some(r=>r.source==='preset' && residues(r).length),'请先处理预设中残留的旧名。');
    const ids=new Set(book?.entries.map(e=>store().idKey(e.id)));
    const entries=selected.map(r=>{
      const id=store().uid('lore');
      requireValue(!ids.has(id),stale);ids.add(id);
      return {id,...metadata(r),comment:r.comment,content:r.content,locked:app.TAWorkLocks.locked(r)};
    });
    const next={...lib},works:Target[]=[],operations:Operation[]=[];
    let previousBookId:Id|undefined;
    const bookId=book?.id ?? store().uid('world');
    if(book){
      const expanded={...book,entries:book.entries.concat(entries)};
      works.push(['worldBooks',book]);
      next.worldBooks=lib.worldBooks.map(item=>item===book?expanded:item);
      for(const value of entries)operations.push({kind:'add-entry',path:['worldBooks'],id:book.id,value});
    }else{
      requireValue(filled(p.title),'请填写新世界书名称。');
      requireValue(!store().byId(lib.worldBooks,bookId),stale);
      const created={id:bookId,name:p.title,description:p.overview,entries};
      next.worldBooks=[...lib.worldBooks,created];
      operations.push({kind:'add',path:['worldBooks'],value:created});
      if(card && options.bind!=='keep'){
        const bound=app.TAEntryImpact.cardBook(card);
        requireValue(bound===undefined || options.bind==='replace','请选择更新绑定或保留原绑定。');
        if(Object.hasOwn(options,'expectedBinding'))
          requireValue(store().idKey(options.expectedBinding)===store().idKey(bound),stale);
        if(bound!==undefined && store().byId(lib.worldBooks,bound))previousBookId=bound;
        next.characters=lib.characters.map(c=>c===card?{...c,embeddedBookId:bookId}:c);
        works.push(['characters',card]);
        operations.push({kind:'set',path:['characters'],id:card.id,field:'embeddedBookId',before:card.embeddedBookId,after:bookId});
      }
    }
    const receipt=structuredClone({owner:p.owner,bookId,previousBookId,operations});
    applying.add(p);
    try{
      await app.TAHistory.commitWorks(next,works,{reason:tr(book?'按蓝图扩写新条目':'蓝图模式建新世界书'),recordChanges:true});
      return receipt;
    }finally{applying.delete(p);}
  }
  async function undo(receipt:Receipt){
    checkOwner(receipt);
    const {lib,replyReference}=app.TAUI.state,{bookId,operations,previousBookId}=receipt;
    const book=store().byId(lib.worldBooks,bookId);
    requireValue(book && (previousBookId===undefined || store().byId(lib.worldBooks,previousBookId)),stale);
    const added=operations.flatMap(op=>op.kind==='add-entry'?[op.value.id]:[]);
    const linked=lib.characters.some(c=>store().sameId(c.statusBar?.bookId,bookId) &&
      (!added.length || added.some(id=>store().sameId(c.statusBar?.worldEntryId,id))));
    requireValue(!linked && (added.length
      ? !app.TAEntryImpact.referencesEntries(lib,bookId,added,replyReference)
      : !store().sameId(replyReference?.bookId,bookId)),'新增内容已有后续引用，请先解除关联再撤销。');
    const works:Target[]=[['worldBooks',book]];
    const next={...lib,worldBooks:lib.worldBooks.map(item=>item===book?{...book,entries:book.entries.slice()}:item)};
    for(const op of operations)if(op.kind==='set'){
      const card=store().byId(lib.characters,op.id);
      requireValue(card,stale);
      works.push(['characters',card]);
      next.characters=lib.characters.map(c=>c===card?{...c}:c);
    }
    // Reuse the proposal guards for later edits and every surviving library
    // reference. Only the newly inserted rows and the binding are reversed.
    app.NIJANAI.undo(next,receipt);
    await app.TAHistory.commitWorks(next,works,{reason:tr('撤销蓝图入库'),recordChanges:true,
      forbidBoundDeletion:app.NIJANAI.addedWorks(receipt)});
  }
  Object.assign(globalThis,{TAWorldBlueprint:{project,row,skeletons,extract,attachPreset,selectDocument,presetFor,
    validate,outlineRow,continuationInput,mergeContinuation,outline,outlineCurrent,queue,edit,version,residues,repair,health,commit,undo,key,sessionCheckpoint,save,load,clear}});
})();
