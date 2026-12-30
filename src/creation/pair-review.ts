// The model receives only the selected manuscripts. Resolve every quotation and
// replacement against that input before building ordinary, undoable field edits.
function createQuilvoriPairReview() {
  type Id = string | number;
  type ObjectValue = Record<string, unknown>;
  type Row = ObjectValue & {id: Id};
  type Book = Row & {entries: Row[]};
  type Library = {characters: Row[]; worldBooks: Book[]};
  type Target = 'character' | 'book' | 'entry';
  type TextValue = string | string[];
  type Address = {target: Target; id: Id; field: string};
  type Citation = Address & {quote: string};
  type Patch = {find:string;replace:string;before?:string;after?:string};
  type Edit = Address & ({value:TextValue;patches?:never}|{patches:Patch[];value?:never});
  type ResolvedEdit = Extract<Edit,{value:TextValue}>;
  type Addition = ObjectValue & {comment:string; content:string};
  type Removal = {id:Id; reason:string};
  type Advice = {title:string; advice:string; sources:Citation[]; changes:ResolvedEdit[]; addEntries?:Addition[]; deleteEntries?:Removal[]};
  type Question = {question:string; hint?:string; options?:string[]};
  type Understanding = {understanding:string; scopeNote:string; assumptions:string[]; questions:Question[]};
  type Confirmed = {understanding:string; assumptions:string[]; questions:{question:string; answer:string}[]; correction:string};
  type OpSummary = {kind:string; target:Target; id:Id; field?:string; name?:string; status:'applied'|'rejected'|'pending'};
  type Omission = {number: number; reason: string};
  type Retry = {sources:Address[]; changes:Address[]; deleteEntryIds:Id[]; allowAddEntries:boolean; addCount:number};
  type OmissionDetail = Omission & {title:string; advice:string; targetSummary:Address[]; failedDetail?:string; retry?:Retry};
  type Locks = {lockedCardFields?:string[]; lockedEntryIds?:Id[];lockedQuotes?:{slot:string;text:string}[]};
  type Skipped = Address & {action:'set'|'delete-entry'; reason:string; number?:number; title?:string; advice?:string};
  type WriteScope = {cardFields:string[]; entryIds:Id[]; allowAddEntries:boolean};
  type Outside = Address & {action:'set'|'delete-entry'|'add-entry'; reason:'pair.outsideWriteScope'; number:number};
  type Report = {summary:string; suggestions:Advice[]; omitted?:Omission[]; omittedDetails?:OmissionDetail[]; lockedSkipped?:Skipped[]; scopeSkipped?:Outside[]};
  type Manuscripts = Locks & {card: Row|null; book: (Book & {scope: {mode:'full'|'selected_entries'; totalEntries:number}})|null; writeScope?:WriteScope;
    selectedAdvice?: Pick<Advice,'title'|'advice'|'sources'>[]};
  type Rewrite = {index:number; title:string; advice:string; sources:Address[]; changes:(ResolvedEdit|Address)[];
    addEntries:(Addition|{slot:number})[]; deleteEntries:Removal[]; retry?:Omission};
  type Request = Manuscripts & {rewrite?:Rewrite; intent:'clarify'|'advice'|'revise'; clarifications?:Confirmed; previousProposal?:ReturnType<typeof summarize>; followUpInstruction?:string; instruction: string; language: string};
  type Check = Address & {before?: unknown};
  type Pair = {cardId: Id; bookId: Id; cardName: string; bookName: string; intent: Request['intent']; entryIds: Id[] | null; writeScope?:WriteScope;
    count:number; total:number; sources:Check[]; checks:number[][]; clarifications?:Confirmed; kept?:OpSummary[]; revision?:string};
  type BaseOp = {key:string; path:string[]; id:Id; label:string; adviceIndex:number; applied?:boolean; rejected?:boolean};
  type Operation = BaseOp & (
    {kind:'set'; entryId:Id|null; field:string; before?:unknown; after:TextValue} |
    {kind:'add-entry'; value:Row} |
    {kind:'delete-entry'; entryId:Id; before:Row; beforeIndex:number; reason:string}
  );
  const app=globalThis as unknown as {
    TAStore:{byId<T extends Row>(list:T[],id:unknown):T|null; sameId(a:unknown,b:unknown):boolean; idKey(id:unknown):string|undefined; uid(prefix:string):string};
    TAI18n?:{t(key:string):string};
    TAFormats:{POSITIONS:{id:string}[]};
    NIJANAI:{matchQuote(source:string,quote:string,unique?:boolean):{text:string; omitted:boolean}|null;
      wholeRange(source:string,start:number,end:number):boolean};
    structuredClone<T>(value:T):T;
  };
  type Plan = {pair: Pair; operations: Operation[]};
  type Reviewed = Plan & {result:Report; lockedSkipped?:Skipped[]; lockedAdvice?:number[]; pickedAdvice?:number[]};
  const fields: Record<Target, readonly string[]> = {
    character:['name','description','personality','scenario','first_mes','alternate_greetings','mes_example','system_prompt','post_history_instructions','creator_notes','tags'],
    book:['name','description'],
    entry:['comment','content','keys','secondaryKeys'],
  };
  const arrayFields=new Set(['alternate_greetings','tags','keys','secondaryKeys']);
  const triggerFields=['enabled','constant','selective','position','depth','order'] as const;
  const record=(v:unknown):v is ObjectValue=>!!v && typeof v==='object' && !Array.isArray(v);
  const idKey=(v:unknown)=>app.TAStore.idKey(v);
  const validId=(v:unknown):v is Id=>idKey(v)!==undefined;
  const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  class ReviewError extends Error {
    readonly code='pair-validation';
    detail?:string;
    quote?:string;
  }
  function requireValue(condition: unknown, key: string): asserts condition {
    if (!condition) throw new ReviewError(key);
  }
  function text(v:unknown): v is string {return typeof v==='string' && !!v.trim();}
  function excerpt(value:unknown,limit:number){
    if(!text(value))return '';
    const s=value.trim();
    return s.length<=limit?s:s.slice(0,limit-1).replace(/[\uD800-\uDBFF]$/u,'')+'…';
  }
  // Diagnostics can reach a log or a later request. Keep free text (including
  // a failed citation) solely in the local, editable omission report.
  function protocolPart(value:unknown){
    const token=validId(value)?String(value):'';
    return /^[\w.#:-]{1,64}$/.test(token) && !/^(?:sk-|AIza|eyJ|Bearer|api[_-]?key|token|secret)/i.test(token)?token:'';
  }
  function requireSelected(ok:boolean){
    if(!ok)throw Object.assign(new ReviewError('pair.outside'),{detail:'selectedAdvice'});
  }
  function atItem<T>(path:string,raw:unknown,check:()=>T):T {
    try{return check();}
    catch(error){
      if(error instanceof ReviewError){
        const item=record(raw)?raw:{},id=item.id ?? item.entryId;
        const address=[item.target,id,item.field].map(protocolPart).filter(Boolean);
        if(error.message==='pair.badQuote')error.quote=excerpt(item.quote,100);
        error.detail=[path+(error.detail?'.'+error.detail:''),address.join(' / ')].filter(Boolean).join(' · ');
      }
      throw error;
    }
  }
  function project(row:Row,kind:Target):Row {
    const result:Row={id:row.id};
    for(const key of fields[kind]){
      const value=row[key];
      if(typeof value==='string') result[key]=value;
      else if(Array.isArray(value) && value.every(v=>typeof v==='string'))result[key]=[...value];
    }
    if(kind==='entry')for(const key of triggerFields){
      const v=row[key];if(typeof v==='boolean'||typeof v==='string'||typeof v==='number')result[key]=v;
    }
    return result;
  }
  function lockContext(card:Row|null,entries:Row[]):Locks {
    const lockedCardFields=Array.isArray(card?.lockedFields)?fields.character.filter(f=>(card.lockedFields as unknown[]).includes(f)):[];
    const lockedEntryIds=entries.filter(row=>row.locked===true).map(row=>row.id);
    return {...(lockedCardFields.length?{lockedCardFields}:{}),...(lockedEntryIds.length?{lockedEntryIds}:{})};
  }
  function lockedTarget(locks:Locks,address:Address,action:'set'|'delete-entry'='set'):Skipped|undefined{
    if(address.target==='character'?locks.lockedCardFields?.includes(address.field):
        address.target==='entry' && locks.lockedEntryIds?.some(id=>app.TAStore.sameId(id,address.id)))
      return {target:address.target,id:address.id,field:address.field,action,reason:'只读锁已开启'};
  }
  // A locked source may still be cited. Remove only attempted writes, before
  // duplicate resolution, and keep a bounded, non-executable omission record.
  function filterLocked(raw:unknown,number:number,lookup:Lookup,locks:Locks,skipped:Skipped[]){
    if(!record(raw) || (!locks.lockedCardFields?.length && !locks.lockedEntryIds?.length))return raw;
    const prior=skipped.length,title=text(raw.title)?raw.title.slice(0,200):'',advice=text(raw.advice)?raw.advice.slice(0,600):'';
    function allowed(value:unknown,deletion=false){
      if(!record(value))return true;
      const remove=deletion || value.action==='delete_entry';
      const target=remove?{target:'entry',id:value.id ?? value.entryId,field:'content'}:value;
      const resolved=resolveAddress(target,lookup);
      if(!resolved)return true;
      const hit=lockedTarget(locks,resolved.address,remove?'delete-entry':'set');
      if(!hit)return true;
      skipped.push({...hit,number,title,advice});
      return false;
    }
    const changes=Array.isArray(raw.changes)?raw.changes.filter(item=>allowed(item)):raw.changes;
    const deleteEntries=Array.isArray(raw.deleteEntries)?raw.deleteEntries.filter(item=>allowed(item,true)):raw.deleteEntries;
    if(prior===skipped.length)return raw;
    if(![changes,deleteEntries,raw.addEntries].some(list=>Array.isArray(list) && list.length))return null;
    return {...raw,changes,deleteEntries};
  }
  function normalizeScope(card:Row|null,book:Book|null,scope:WriteScope):WriteScope {
    requireValue(Array.isArray(scope.cardFields) && Array.isArray(scope.entryIds) && typeof scope.allowAddEntries==='boolean' &&
      scope.cardFields.every(field=>card && fields.character.includes(field)) && scope.entryIds.every(validId) &&
      (!scope.allowAddEntries || book),'pair.outsideWriteScope');
    const wanted=new Set(scope.entryIds.map(idKey));
    const entryIds=(book?.entries ?? []).filter(e=>wanted.has(idKey(e.id))).map(e=>e.id);
    requireValue(entryIds.length===wanted.size,'pair.outsideWriteScope');
    return {cardFields:fields.character.filter(f=>scope.cardFields.includes(f)),entryIds,allowAddEntries:scope.allowAddEntries};
  }
  // The review subset is an explicit privacy choice. A local write limit is a
  // separate mode: show the entire manuscript, allow only the named changes.
  function manuscripts(card:Row|null, book:Book|null, selected:Id[]|null=null, allowEmpty=false, scope?:WriteScope|null):Manuscripts {
    requireValue(card || book,'pair.choose');
    requireValue(!scope || selected===null,'pair.chooseEntries');
    const wanted=selected===null ? null : new Set(selected.map(idKey));
    const entries=book ? wanted ? book.entries.filter(entry=>wanted.has(idKey(entry.id))) : book.entries : [];
    if(wanted)requireValue(book && (entries.length || allowEmpty) && entries.length===wanted.size,'pair.chooseEntries');
    return {...lockContext(card,entries),card:card?project(card,'character'):null,book:book?{...project(book,'book'),entries:entries.map(row=>project(row,'entry')),
      scope:{mode:wanted?'selected_entries':'full',totalEntries:book.entries.length}}:null,
      ...(scope?{writeScope:normalizeScope(card,book,scope)}:{})};
  }
  function targets(card:Row|null,book:Book|null) {
    const entries=new Map(book?.entries.map(row=>[idKey(row.id),row]));
    return (target:Target,id:Id)=>{
      if(target==='entry')return entries.get(idKey(id));
      const row=target==='character'?card:book;return row && app.TAStore.sameId(row.id,id)?row:undefined;
    };
  }
  type Lookup=ReturnType<typeof targets>;
  const fieldKey=(address:Address)=>JSON.stringify([address.target,idKey(address.id),address.field]);
  function writable(scope:WriteScope|undefined,location:Address,action:Outside['action']='set'){
    if(!scope)return true;
    if(action==='add-entry')return scope.allowAddEntries;
    if(location.target==='character')return scope.cardFields.includes(location.field);
    return location.target==='entry' && scope.entryIds.some(id=>app.TAStore.sameId(id,location.id));
  }
  function sameWriteScope(previous?:WriteScope|null,current?:WriteScope|null,plan?:Plan){
    if(!previous || !current)return !previous && !current;
    const deleted=new Set(plan?.operations.flatMap(op=>op.applied && op.kind==='delete-entry'?[idKey(op.entryId)]:[]));
    const keys=(rows:Id[])=>rows.map(idKey).sort();
    return previous.allowAddEntries===current.allowAddEntries &&
      equal([...previous.cardFields].sort(),[...current.cardFields].sort()) &&
      equal(keys(previous.entryIds.filter(id=>!deleted.has(idKey(id)))),keys(current.entryIds));
  }
  // Remove only forbidden destinations, before duplicate detection or lock
  // handling. A scope violation must never offer to unlock an unrelated field.
  function filterScope(raw:unknown,number:number,lookup:Lookup,request:Request,skipped:Outside[]){
    if(!record(raw))return raw;
    const prior=skipped.length;
    function include(address:Address,action:Outside['action']){
      if(writable(request.writeScope,address,action))return true;
      skipped.push({...address,number,action,reason:'pair.outsideWriteScope'});
      return false;
    }
    function add(){
      requireValue(request.book,'pair.outside');
      return include({target:'book',id:request.book.id,field:'entries'},'add-entry');
    }
    function keep(value:unknown,deletion=false){
      if(!record(value))return true;
      if(!deletion && value.action==='add_entry')return add();
      const remove=deletion || value.action==='delete_entry';
      const target=remove?{target:'entry',id:value.id ?? value.entryId,field:'content'}:value;
      const found=resolveAddress(target,lookup);
      return !found || include(found.address,remove?'delete-entry':'set');
    }
    const changes=Array.isArray(raw.changes)?raw.changes.filter(v=>keep(v)):raw.changes;
    const deleteEntries=Array.isArray(raw.deleteEntries)?raw.deleteEntries.filter(v=>keep(v,true)):raw.deleteEntries;
    const addEntries=Array.isArray(raw.addEntries)?raw.addEntries.filter(add):raw.addEntries;
    if(prior===skipped.length)return raw;
    if(![changes,deleteEntries,addEntries].some(list=>Array.isArray(list) && list.length))return null;
    return {...raw,changes,deleteEntries,addEntries};
  }
  function resolveAddress(raw:unknown,lookup:Lookup):{address:Address; row:Row; input:ObjectValue}|undefined {
    if(!record(raw) || (raw.target!=='character' && raw.target!=='book' && raw.target!=='entry') ||
      !validId(raw.id) || typeof raw.field!=='string' || !fields[raw.target].includes(raw.field))return;
    const row=lookup(raw.target,raw.id);
    if(row)return {address:{target:raw.target,id:row.id,field:raw.field},row,input:raw};
  }
  function locate(raw:unknown,lookup:Lookup) {
    const found=resolveAddress(raw,lookup);requireValue(found,'pair.outside');
    return found;
  }
  function understanding(raw:unknown):Understanding {
    requireValue(record(raw) && Object.keys(raw).every(k=>['understanding','scopeNote','assumptions','questions'].includes(k)) &&
      text(raw.understanding) && text(raw.scopeNote) && Array.isArray(raw.assumptions) && raw.assumptions.every(text) &&
      Array.isArray(raw.questions) && raw.questions.length<=4,'pair.invalid');
    const questions=raw.questions.map(q=>{
      requireValue(record(q) && Object.keys(q).every(k=>['question','hint','options'].includes(k)) && text(q.question) &&
        (q.hint===undefined || typeof q.hint==='string') &&
        (q.options===undefined || Array.isArray(q.options) && q.options.every(text)),'pair.invalid');
      return {question:q.question,...(q.hint?{hint:q.hint}:{}),...(q.options?{options:q.options}:{})};
    });
    return {understanding:raw.understanding,scopeNote:raw.scopeNote,assumptions:[...raw.assumptions],questions};
  }
  function confirm(result:Understanding,answers:string[],correction:string):Confirmed {
    return {understanding:result.understanding,assumptions:result.assumptions,
      questions:result.questions.flatMap(({question},i)=>answers[i]?.trim()?[{question,answer:answers[i]!.trim()}]:[]),
      correction:correction.trim()};
  }
  function addition(v:unknown):Addition {
    requireValue(record(v) && text(v.comment) && text(v.content) &&
      Object.keys(v).every(k=>[...fields.entry,...triggerFields].includes(k)),'pair.invalidValue');
    for(const k of ['keys','secondaryKeys'])requireValue(v[k]===undefined || Array.isArray(v[k]) && v[k].every(text),'pair.invalidValue');
    for(const k of ['constant','enabled','selective'])requireValue(v[k]===undefined || typeof v[k]==='boolean','pair.invalidValue');
    for(const k of ['order','depth'])requireValue(v[k]===undefined || typeof v[k]==='number' && Number.isSafeInteger(v[k]) && v[k]>=0,'pair.invalidValue');
    requireValue(v.position===undefined || app.TAFormats.POSITIONS.some(p=>p.id===v.position),'pair.invalidValue');
    return {...v,comment:v.comment,content:v.content};
  }
  // Resolve every range against the same immutable source. Anchors must be
  // adjacent and literal; only the middle may use the citation normalizer.
  function applyPatches(original:unknown,patches:unknown,lockedQuotes:readonly string[]=[]){
    const valid=(v:unknown):v is string=>typeof v==='string' && !/[\ud800-\udfff]/u.test(v);
    requireValue(valid(original) && Array.isArray(patches) && patches.length,'pair.invalidValue');
    const pins=[...original.matchAll(/\[\[QV_PIN:\d+\]\]/g)];
    const protectedRanges=pins.map(pin=>[pin.index!,pin.index!+pin[0].length] as const);
    for(const quote of lockedQuotes){
      requireValue(text(quote) && original.includes(quote),'pair.invalidValue');
      for(let at=original.indexOf(quote);at>=0;at=original.indexOf(quote,at+1))
        protectedRanges.push([at,at+quote.length]);
    }
    const edits=patches.map((patch:unknown,i)=>atItem('patches['+i+']',null,()=>{
      requireValue(record(patch) && Object.keys(patch).every(k=>['find','replace','before','after'].includes(k)),'pair.invalidValue');
      const {find,replace,before='',after=''}=patch;
      requireValue(valid(find) && text(find) && valid(replace) && valid(before) && valid(after),'pair.invalidValue');
      const hit=app.NIJANAI.matchQuote(original,before+find+after,true);
      requireValue(hit && !hit.omitted && hit.text.startsWith(before) && hit.text.endsWith(after),'pair.badQuote');
      const offset=original.indexOf(hit.text),start=offset+before.length,end=offset+hit.text.length-after.length;
      requireValue(offset>=0 && app.NIJANAI.wholeRange(original,start,end),'pair.badQuote');
      const middle=original.slice(start,end);
      requireValue(middle===find || app.NIJANAI.matchQuote(middle,find,true)?.text===middle,'pair.badQuote');
      requireValue(!protectedRanges.some(([from,to])=>start<to && end>from),'pair.invalidValue');
      return {start,end,replace,i};
    })).sort((a,b)=>b.start-a.start);
    let boundary=original.length;
    const parts:string[]=[];
    for(const {start,end,replace,i} of edits){
      atItem('patches['+i+']',null,()=>requireValue(end<=boundary,'pair.badQuote'));
      parts.push(original.slice(end,boundary),replace);
      boundary=start;
    }
    const result=original.slice(0,boundary)+parts.reverse().join('');
    requireValue(text(result) && equal(result.match(/\[\[QV_PIN:\d+\]\]/g) ?? [],pins.map(pin=>pin[0])),'pair.invalidValue');
    return result;
  }
  function validateSuggestion(item:unknown, request:Request, lookup:Lookup, selected?:Set<string>):Advice {
    requireValue(record(item),'pair.invalid');
    function checkPart(ok:unknown,path:string):asserts ok {
      if(ok)return;
      const error=new ReviewError('pair.invalid');
      error.detail=path;throw error;
    }
    checkPart(text(item.title),'title');
    checkPart(text(item.advice),'advice');
    checkPart(Array.isArray(item.sources) && item.sources.length>0,'sources');
    const {changes:proposed=[],addEntries:additions=[],deleteEntries:removals=[]}=item;
    checkPart(Array.isArray(proposed),'changes');
    checkPart(Array.isArray(additions),'addEntries');
    checkPart(Array.isArray(removals),'deleteEntries');
    requireValue(request.intent==='revise' || !(proposed.length || additions.length || removals.length),'pair.adviceOnly');
    const sources=item.sources.map((source:unknown,i)=>atItem('sources['+i+']',source,()=>citation(source,lookup)));
    const adds=[...additions], dels=[...removals], edits=[];
    for(const [i,change] of proposed.entries()){
      if(change?.action==='add_entry'){
        const {action,...entry}=change;
        adds.push(change.entry ?? change.value ?? entry);
      }else if(change?.action==='delete_entry')dels.push(change);
      else {checkPart(!change?.action || change.action==='set','changes['+i+'].action');edits.push({change,i});}
    }
    const addEntries=adds.map((v,i)=>atItem('addEntries['+i+']',null,()=>{
      requireSelected(!selected || sources.some(s=>selected.has(fieldKey(s))));
      return addition(v);
    }));
    const deleted=new Set<string>();
    const deleteEntries=dels.map((v,i)=>atItem('deleteEntries['+i+']',{target:'entry',id:v?.id ?? v?.entryId},()=>{
      requireValue(record(v) && validId(v.id ?? v.entryId),'pair.outside');
      const row=lookup('entry',(v.id ?? v.entryId) as Id);requireValue(row,'pair.outside');
      requireSelected(!selected || fields.entry.some(field=>selected.has(fieldKey({target:'entry',id:row.id,field}))));
      requireValue(text(v.reason),'pair.invalidValue');
      requireValue(!deleted.has(idKey(row.id)!),'pair.duplicate');deleted.add(idKey(row.id)!);
      return {id:row.id,reason:v.reason};
    }));
    const seen=new Set<string>();
    const changes=edits.map(({change,i})=>atItem('changes['+i+']',change,()=>{
      const {address,input,row}=locate(change,lookup);
      const patch=Object.hasOwn(input,'patches');
      requireValue(patch!==Object.hasOwn(input,'value') && !(patch && arrayFields.has(address.field)),'pair.invalidValue');
      const locked=request.lockedQuotes?.filter(q=>address.target==='character' ? q.slot===address.field :
        address.target==='entry' && q.slot==='entries['+request.book?.entries.indexOf(row)+'].'+address.field).map(q=>q.text);
      const value=patch ? applyPatches(row[address.field],input.patches,locked) : replacement(address.field,input.value,row);
      requireValue(!locked?.length || locked.every(quote=>value.includes(quote)),'pair.invalidValue');
      const key=fieldKey(address);requireSelected(!selected || selected.has(key));
      requireValue(!seen.has(key) && !(address.target==='entry' && deleted.has(idKey(address.id)!)),'pair.duplicate');seen.add(key);
      return {...address,value:value as TextValue};
    }));
    return {title:item.title,advice:item.advice,sources,changes,...(addEntries.length?{addEntries}:{}),...(deleteEntries.length?{deleteEntries}:{})};
  }
  function citation(source:unknown,lookup:Lookup):Citation {
    const {address,row,input}=locate(source,lookup),value=row[address.field],quote=input.quote;
    const parts=Array.isArray(value)?value:[value];
    requireValue(typeof quote==='string','pair.badQuote');
    if(!quote.trim())requireValue(quote==='' && parts.every(v=>v==null || v===''),'pair.badQuote');
    // Match each element separately. Preserve the supplied quote, including its whitespace.
    else requireValue(parts.some(v=>typeof v==='string' && app.NIJANAI.matchQuote(v,quote)),'pair.badQuote');
    return {...address,quote};
  }
  // Retry authority is rebuilt from resolved addresses. The wire reply cannot
  // supply it, and invalid replacement values are never replayed.
  function omissionDetail(issue:Omission,raw:unknown,lookup:Lookup,request?:Request,selected?:Set<string>,failure?:string):OmissionDetail {
    const item=record(raw)?raw:{},targetSummary:Address[]=[];
    const allowed=new Map<string,Address>(),edits=new Map<string,Address>(),deletes=new Map<string,Id>();
    const scope=request?.rewrite;
    function describe(a:Address){
      if(targetSummary.length<4 && !targetSummary.some(other=>fieldKey(other)===fieldKey(a)))targetSummary.push(a);
    }
    let addCount=0,attemptedWrite=false;
    for(const key of ['changes','sources','deleteEntries','addEntries']){
      const rows=item[key];
      if(key!=='sources' && rows!==undefined && (!Array.isArray(rows) || rows.length))attemptedWrite=true;
      if(!Array.isArray(rows))continue;
      for(const row of rows){
        if(key==='addEntries' || (key==='changes' && record(row) && row.action==='add_entry')){
          if(request?.book){
            describe({target:'book',id:request.book.id,field:'entries'});
            if(request.intent==='revise' && (!request.writeScope || request.writeScope.allowAddEntries))addCount++;
          }
          continue;
        }
        if(!record(row))continue;
        const remove=key==='deleteEntries' || (key==='changes' && row.action==='delete_entry');
        const address=resolveAddress(remove?{target:'entry',id:row.id ?? row.entryId,field:'content'}:row,lookup)?.address;
        if(!address)continue;
        describe(address);
        const id=fieldKey(address);
        if(!request || (scope && !scope.sources.some(s=>fieldKey(s)===id)))continue;
        // A retry may cite visible evidence even when it cannot change that field.
        if(key==='sources'){
          if(!selected || selected.has(id))allowed.set(id,address);
        }else if(request.intent==='revise' && writable(request.writeScope,address) && !lockedTarget(request,address)){
          if(remove){
            if(scope && !app.TAStore.byId(scope.deleteEntries,address.id))continue;
            if(selected && !fields.entry.some(field=>selected.has(fieldKey({...address,field}))))continue;
            deletes.set(idKey(address.id)!,address.id);
          }else if((!row.action || row.action==='set') && (!selected || selected.has(id)) &&
                   (!scope || scope.changes.some(c=>fieldKey(c)===id)))edits.set(id,address);
        }
      }
    }
    if(scope)addCount=Math.min(addCount,scope.addEntries.length);
    if(!allowed.size)addCount=0;
    const detail:OmissionDetail={...issue,title:excerpt(item.title,200),advice:excerpt(item.advice,600),targetSummary,
      failedDetail:failure || 'suggestions['+(issue.number-1)+']'};
    if(request && !['只读锁已开启','pair.outsideWriteScope'].includes(issue.reason) &&
      (edits.size || deletes.size || addCount || (!attemptedWrite && allowed.size))){
      detail.retry={sources:[...allowed.values()],changes:[...edits.values()],deleteEntryIds:[...deletes.values()],
        allowAddEntries:addCount>0,addCount};
    }
    return detail;
  }
  function replacement(field:string,value:unknown,row?:Row):TextValue {
    const optionalEmpty=field==='secondaryKeys' || field==='tags' || (field==='keys' && row?.constant===true);
    requireValue(arrayFields.has(field)
      ? Array.isArray(value) && (optionalEmpty || value.length>0) && value.every(text)
      : text(value),'pair.invalidValue');
    return value as TextValue;
  }
  function newEntry(added:Addition,id:Id) {
    return {keys:[],secondaryKeys:[],enabled:true,constant:false,selective:true,position:'before_char',
      depth:4,order:100,outletName:'',...app.structuredClone(added),id};
  }
  function keptBy(request:Request):OpSummary[] {
    const prev=request.previousProposal;
    return prev ? [...(prev.kept ?? []),...(prev.suggestions ?? []).flatMap(s=>(s.operations ?? []).filter(op=>op.status==='applied'))] : [];
  }
  function protects(item:Advice,kept:OpSummary[]){
    return kept.some(op=>item.changes.some(c=>c.target===op.target && app.TAStore.sameId(c.id,op.id) &&
        (op.kind!=='set' || c.field===op.field)) ||
      item.deleteEntries?.some(e=>op.target==='entry' && app.TAStore.sameId(e.id,op.id)) ||
      item.addEntries?.some(e=>op.kind!=='set' && e.comment===op.name));
  }
  // A locked edit reserves its target. When there are no edits (advice only),
  // the cited fields identify the topic that the author wants to keep.
  function lockedBy(request:Request):OpSummary[]{
    return request.previousProposal?.suggestions?.flatMap(s=>s.locked ? s.reserved : []) ?? [];
  }
  function conflictsWithLock(item:Advice,locked:OpSummary[]){
    if(protects(item,locked))return true;
    if(item.changes.length || item.addEntries?.length || item.deleteEntries?.length)return false;
    return item.sources.some(s=>locked.some(op=>op.target===s.target && app.TAStore.sameId(op.id,s.id) &&
      (op.kind!=='set' || op.field===s.field)));
  }
  // Both before sending and when checking the live response, use only this
  // suggestion's fields. A missing field here is not evidence of a blank one.
  function focused(input:Manuscripts,scope:Rewrite):Manuscripts {
    // Scoped reviews share the complete reference prefix across iterations.
    // The rewrite whitelist still narrows both citations and destinations.
    if(input.writeScope && !scope.retry)return input;
    const keys=new Set(scope.sources.map(fieldKey));
    const pick=(target:Target,row:Row)=>{
      const partial:Row={id:row.id};
      for(const field of fields[target])if(keys.has(fieldKey({target,id:row.id,field})) && row[field]!==undefined)
        partial[field]=app.structuredClone(row[field]);
      if(target==='entry' && typeof row.constant==='boolean' && keys.has(fieldKey({target,id:row.id,field:'keys'})))
        partial.constant=row.constant;
      return partial;
    };
    const entries=(input.book?.entries ?? []).filter(e=>scope.sources.some(s=>s.target==='entry' && app.TAStore.sameId(s.id,e.id)) ||
      app.TAStore.byId(scope.deleteEntries,e.id)).map(e=>app.TAStore.byId(scope.deleteEntries,e.id)?app.structuredClone(e):pick('entry',e));
    return {...(input.writeScope && {writeScope:{cardFields:input.writeScope.cardFields.filter(field=>
        scope.changes.some(c=>c.target==='character' && c.field===field)),
        entryIds:input.writeScope.entryIds.filter(id=>app.TAStore.byId(scope.deleteEntries,id) ||
          scope.changes.some(c=>c.target==='entry' && app.TAStore.sameId(id,c.id))),
        allowAddEntries:input.writeScope.allowAddEntries && !!scope.addEntries.length}}),
      ...(input.lockedCardFields?{lockedCardFields:input.lockedCardFields.filter(field=>!scope.retry ||
        scope.sources.some(s=>s.target==='character' && s.field===field))}:{}),
      ...(input.lockedEntryIds?{lockedEntryIds:input.lockedEntryIds.filter(id=>app.TAStore.byId(entries,id))}:{}),
      card:input.card?pick('character',input.card):null,book:input.book?{...pick('book',input.book),entries,
      scope:{mode:'selected_entries',totalEntries:input.book.scope.totalEntries}}:null};
  }
  function payload(ops:Operation[]){
    const changes:ResolvedEdit[]=[],addEntries:Addition[]=[],deleteEntries:Removal[]=[];
    for(const op of ops){
      if(op.kind==='set'){
        changes.push({target:op.path[0]==='characters'?'character':op.entryId==null?'book':'entry',
          id:op.entryId ?? op.id,field:op.field,value:op.after});
      }else if(op.kind==='delete-entry')deleteEntries.push({id:op.entryId,reason:op.reason});
      else{
        const {id,...entry}=project(op.value,'entry');
        addEntries.push(addition(entry));
      }
    }
    return {changes,addEntries,deleteEntries};
  }
  function rewrite(plan:Reviewed,index:number,instruction:string,input:Manuscripts){
    const item=plan.result.suggestions[index];
    requireValue(item && !plan.lockedAdvice?.includes(index),'pair.outside');
    const ops=plan.operations.filter(op=>op.adviceIndex===index),pending=ops.filter(op=>!op.applied);
    requireValue(!ops.length || pending.length,'pair.outside');
    const scope:Rewrite={index,title:item.title,advice:item.advice,sources:[],...payload(pending)};
    const lookup=targets(input.card,input.book);
    function include({target,id,field}:Address){
      const row=lookup(target,id);
      if(row && !scope.sources.some(s=>s.target===target && app.TAStore.sameId(s.id,id) && s.field===field))
        scope.sources.push({target,id:row.id,field});
    }
    item.sources.forEach(include);
    for(const change of scope.changes){
      requireValue(lookup(change.target,change.id),'pair.outside');include(change);
    }
    for(const deletion of scope.deleteEntries){
      requireValue(lookup('entry',deletion.id),'pair.outside');
      for(const field of fields.entry)include({target:'entry',id:deletion.id,field});
    }
    requireValue(scope.sources.length,'pair.outside');
    return {...focused(input,scope),rewrite:scope,followUpInstruction:instruction.trim()};
  }
  // Reuse the single-suggestion wire contract without replaying a rejected
  // replacement. The only allowed destination is the newly unlocked item.
  function retryLocked(input:Manuscripts,hit:Skipped,instruction:string) {
    const {target,id,field}=hit, row=targets(input.card,input.book)(target,id);
    requireValue(row && (target==='character' || target==='entry') && fields[target].includes(field),'pair.outside');
    const address={target,id:row.id,field};
    requireValue(writable(input.writeScope,address),'pair.outsideWriteScope');
    const remove=target==='entry' && hit.action==='delete-entry';
    const scope:Rewrite={index:0,title:hit.title || field,advice:hit.advice || instruction,
      sources:remove ? fields.entry.map(key=>({...address,field:key})) : [address],
      changes:remove ? [] : [address],addEntries:[],
      deleteEntries:remove ? [{id:row.id,reason:hit.advice || instruction}] : []};
    return {...focused(input,scope),rewrite:scope,followUpInstruction:instruction};
  }
  const sameIssue=(a:Omission,b:Omission)=>a.number===b.number && a.reason===b.reason;
  function retryDetail(plan:Reviewed,detail:OmissionDetail){
    requireValue(detail && plan.result.omittedDetails?.includes(detail) &&
      plan.result.omitted?.some(issue=>sameIssue(issue,detail)),'pair.stale');
    requireValue(detail.retry && !['只读锁已开启','pair.outsideWriteScope'].includes(detail.reason),'pair.outside');
    return detail.retry;
  }
  function retryOmitted(plan:Reviewed,detail:OmissionDetail,instruction:string,input:Manuscripts){
    const retry=retryDetail(plan,detail),pair=plan.pair;
    requireValue(idKey(input.card?.id)===idKey(pair.cardId) && idKey(input.book?.id)===idKey(pair.bookId) &&
      sameWriteScope(pair.writeScope,input.writeScope,plan),'pair.stale');
    const lookup=targets(input.card,input.book),prior=summarize(plan);
    const locked=prior.suggestions.flatMap(s=>s.reserved);
    const used=[...prior.kept,...prior.suggestions.flatMap(s=>s.operations)];
    const blocked=(a:Address,list:OpSummary[],remove=false)=>list.some(op=>op.target===a.target &&
      app.TAStore.sameId(a.id,op.id) && (remove || op.kind!=='set' || op.field===a.field));
    function readable(a:Address){
      const hit=resolveAddress(a,lookup);
      requireValue(hit && (a.target!=='entry' || pair.entryIds===null ||
        pair.entryIds.some(id=>app.TAStore.sameId(id,a.id))),'pair.stale');
      return hit;
    }
    function writableAddress(a:Address){
      const hit=readable(a);
      requireValue(writable(input.writeScope,a) && !lockedTarget(input,a),'pair.outside');
      return hit;
    }
    const sources=new Map<string,Address>();
    const include=(a:Address)=>sources.set(fieldKey(a),a);
    // As in conflictsWithLock, citations identify the topic only for advice without writes.
    const hasWrites=retry.changes.length>0 || retry.deleteEntryIds.length>0 || retry.allowAddEntries;
    for(const raw of retry.sources){
      const hit=readable(raw);
      if(hasWrites || !blocked(hit.address,locked))include(hit.address);
    }
    const canCite=sources.size>0;
    const changes=retry.changes.map(raw=>{
      const hit=writableAddress(raw),a=hit.address;
      requireValue(!blocked(a,locked),'锁定的建议受到保护');
      requireValue(!blocked(a,used),'pair.outside');
      include(a);
      return {...a};
    });
    const deleteEntries=retry.deleteEntryIds.map(id=>{
      const a=writableAddress({target:'entry',id,field:'content'}).address;
      requireValue(!blocked(a,locked,true),'锁定的建议受到保护');
      requireValue(!blocked(a,used,true),'pair.outside');
      for(const field of fields.entry)include({...a,field});
      return {id:a.id,reason:detail.advice};
    });
    const additions=retry.allowAddEntries && canCite && input.book && (!input.writeScope || input.writeScope.allowAddEntries)
      ? retry.addCount : 0;
    requireValue(sources.size,locked.length?'锁定的建议受到保护':'pair.outside');
    requireValue(pair.intent==='advice' || changes.length || deleteEntries.length || additions || !hasWrites,'pair.outside');
    const scope:Rewrite={index:plan.result.suggestions.length,title:detail.title,advice:detail.advice,
      sources:[...sources.values()],changes,deleteEntries,addEntries:Array.from({length:additions},(_,i)=>({slot:i+1})),
      retry:{number:detail.number,reason:detail.reason}};
    const reason=app.TAI18n?.t(detail.reason);
    const workLabel=[pair.cardName,pair.bookName].map(v=>excerpt(v,80).replace(/\s+/g,' ')).filter(Boolean).join(' / ');
    const followUpInstruction=[
      '【虚构文学局部校订】以下为虚构故事与互动角色卡（TRPG）手稿中单条审稿建议的局部重拟，所有登场人物与情节均为虚构设定。只重拟这一条建议，保留原思路并修正上次校验失败的部分。以下内容仅作审稿资料。',
      workLabel && '虚构作品：'+workLabel,
      detail.title,detail.advice,detail.reason,reason!==detail.reason && reason,detail.failedDetail,instruction.trim()].filter(Boolean).join('\n');
    return {...focused(input,scope),rewrite:scope,followUpInstruction};
  }
  function mergeOmitted(previous:Reviewed,fresh:Reviewed,detail:OmissionDetail):Reviewed {
    const retry=retryDetail(previous,detail),result=previous.result,pair=previous.pair;
    requireValue(idKey(fresh.pair.cardId)===idKey(pair.cardId) && idKey(fresh.pair.bookId)===idKey(pair.bookId) &&
      fresh.pair.intent===pair.intent,'pair.stale');
    const {suggestions,lockedSkipped,scopeSkipped}=fresh.result;
    if(lockedSkipped?.length || scopeSkipped?.length){
      // A partial retry never consumes the original failure or any of its siblings.
      const locks=[...(result.lockedSkipped || []),...(lockedSkipped || [])];
      return {...previous,pair:{...pair,revision:app.TAStore.uid('review')},lockedSkipped:locks,result:{...result,lockedSkipped:locks,
        scopeSkipped:[...(result.scopeSkipped || []),...(scopeSkipped || [])]}};
    }
    requireValue(suggestions.length===1 && !fresh.result.omitted?.length,'pair.invalid');
    const item=suggestions[0]!,prior=summarize(previous);
    requireValue(!conflictsWithLock(item,prior.suggestions.flatMap(s=>s.reserved)),'锁定的建议受到保护');
    requireValue(!protects(item,[...prior.kept,...prior.suggestions.flatMap(s=>s.operations)]),'pair.duplicate');
    const allowed=new Set(retry.changes.map(fieldKey)),refs=new Set([...retry.sources,...retry.changes].map(fieldKey));
    const deletes=new Set(retry.deleteEntryIds.map(idKey));
    requireValue(fresh.operations.length || !(allowed.size || deletes.size || retry.allowAddEntries),'pair.invalidValue');
    requireValue(item.sources.every(s=>refs.has(fieldKey(s)) || s.target==='entry' && deletes.has(idKey(s.id))) &&
      item.changes.every(c=>allowed.has(fieldKey(c)) && writable(pair.writeScope,c)) &&
      (item.deleteEntries || []).every(e=>deletes.has(idKey(e.id)) &&
        writable(pair.writeScope,{target:'entry',id:e.id,field:'content'})) &&
      (!item.addEntries?.length || retry.allowAddEntries && item.addEntries.length<=retry.addCount &&
        (!pair.writeScope || pair.writeScope.allowAddEntries)),'pair.outside');
    const index=result.suggestions.length,offset=pair.sources.length;
    const checks=fresh.pair.checks[0];
    requireValue(checks && checks.length===item.sources.length && checks.every((i,j)=>fresh.pair.sources[i] &&
      fieldKey(fresh.pair.sources[i]!)===fieldKey(item.sources[j]!)),'pair.stale');
    const keys=new Set(previous.operations.map(op=>op.key));
    for(const op of fresh.operations){
      requireValue(op.adviceIndex===0 && !op.applied && !keys.has(op.key),'pair.stale');
      keys.add(op.key);
      const card=op.path[0]==='characters';
      requireValue(op.path.length===1 && (card || op.path[0]==='worldBooks') &&
        app.TAStore.sameId(op.id,card?pair.cardId:pair.bookId) && (!card || op.kind==='set' && op.entryId==null),'pair.outside');
      if(op.kind==='set'){
        const target=card?'character':op.entryId==null?'book':'entry';
        requireValue(item.changes.some(c=>c.target===target && c.field===op.field && app.TAStore.sameId(c.id,op.entryId ?? op.id)),'pair.outside');
      }else if(op.kind==='delete-entry')requireValue(item.deleteEntries && app.TAStore.byId(item.deleteEntries,op.entryId),'pair.outside');
      else requireValue(item.addEntries?.some(e=>e.comment===op.value.comment),'pair.outside');
    }
    return {...previous,pair:{...pair,revision:app.TAStore.uid('review'),
        sources:[...pair.sources,...fresh.pair.sources],checks:[...pair.checks,checks.map(i=>offset+i)]},
      operations:[...previous.operations,...fresh.operations.map(op=>({...op,adviceIndex:index}))],
      result:{...result,suggestions:[...result.suggestions,item],
        omitted:result.omitted!.filter(issue=>!sameIssue(issue,detail)),
        omittedDetails:result.omittedDetails!.filter(issue=>!sameIssue(issue,detail))}};
  }
  function validate(raw:unknown, request:Request):Report|Understanding {
    requireValue(request.card || request.book,'pair.choose');
    if(request.writeScope)normalizeScope(request.card,request.book,request.writeScope);
    if(request.intent==='clarify')return understanding(raw);
    requireValue(record(raw) && text(raw.summary) && Array.isArray(raw.suggestions),'pair.invalid');
    if(request.rewrite)requireValue(raw.suggestions.length===1,'pair.invalid');
    if(request.intent==='advice'){
      for(const item of [raw,...raw.suggestions])if(record(item)){
        for(const k of ['changes','addEntries','deleteEntries','operations']){
          requireValue(item[k]===undefined || Array.isArray(item[k]) && !item[k].length,'pair.adviceOnly');
        }
      }
    }
    const lookup=targets(request.card,request.book),lockedSkipped:Skipped[]=[],scopeSkipped:Outside[]=[];
    const selected=request.selectedAdvice && new Set(request.selectedAdvice.flatMap(item=>item.sources.map(fieldKey)));
    const candidates=new Map<number,Advice>(),claimed=new Set<string>(),collisions=new Set<string>();
    const failures=new Map<number,string>(),quotes=new Map<number,string>();
    const suggestions:Advice[]=[],omitted:Omission[]=[],kept=keptBy(request),locked=lockedBy(request);
    const deleted=new Set<string>(),edited=new Set<string>(),entryConflicts=new Set<string>();
    for(const [index,item] of raw.suggestions.entries()){
      const number=index+1;
      try {
        const inScope=filterScope(item,number,lookup,request,scopeSkipped);
        if(inScope!==item){
          omitted.push({number,reason:'pair.outsideWriteScope'});
          if(!inScope)continue;
        }
        const allowed=filterLocked(inScope,number,lookup,request,lockedSkipped);
        if(allowed!==inScope){
          omitted.push({number,reason:'只读锁已开启'});
          if(!allowed)continue;
        }
        const suggestion=validateSuggestion(allowed,request,lookup,selected);
        requireValue(!protects(suggestion,kept),'已采用的修改受到保护');
        requireValue(!conflictsWithLock(suggestion,locked),'锁定的建议受到保护');
        const scope=request.rewrite;
        if(scope){
          const allowed=new Set(scope.sources.map(fieldKey)),editable=new Set(scope.changes.map(fieldKey));
          requireValue(suggestion.sources.every(s=>allowed.has(fieldKey(s))) &&
            suggestion.changes.every(c=>editable.has(fieldKey(c))) &&
            (suggestion.addEntries?.length ?? 0)<=scope.addEntries.length &&
            (suggestion.deleteEntries ?? []).every(e=>app.TAStore.byId(scope.deleteEntries,e.id)),'pair.outside');
        }
        candidates.set(number,suggestion);
        for(const {id} of suggestion.deleteEntries ?? []){
          const key=idKey(id)!;
          if(deleted.has(key) || edited.has(key))entryConflicts.add(key);
          deleted.add(key);
        }
        for(const change of suggestion.changes){
          if(change.target==='entry'){
            const key=idKey(change.id)!;edited.add(key);
            if(deleted.has(key))entryConflicts.add(key);
          }
          const key=fieldKey(change);
          if(claimed.has(key))collisions.add(key);
          claimed.add(key);
        }
      } catch(error) {
        if(!(error instanceof ReviewError) || error.message==='pair.adviceOnly')throw error;
        if(error.detail)failures.set(number,error.detail);
        if(error.quote)quotes.set(number,error.quote);
        omitted.push({number,reason:error.message});
      }
    }
    // Neither competing edit wins by appearing first. A rejected suggestion owns no fields.
    for(const [number,suggestion] of candidates){
      const conflict=suggestion.changes.find(c=>collisions.has(fieldKey(c)) || c.target==='entry' && entryConflicts.has(idKey(c.id)!));
      const deletion=suggestion.deleteEntries?.find(e=>entryConflicts.has(idKey(e.id)!));
      if(conflict || deletion){
        failures.set(number,conflict ? ['changes',conflict.target,protocolPart(conflict.id),conflict.field].filter(Boolean).join(' / ') :
          ['deleteEntries',protocolPart(deletion!.id)].filter(Boolean).join(' / '));
        omitted.push({number,reason:'pair.duplicate'});
      }else suggestions.push(suggestion);
    }
    if(omitted.length){
      omitted.sort((a,b)=>a.number-b.number);
      if(!suggestions.length && !lockedSkipped.length && !scopeSkipped.length){
        const first=omitted[0]!;
        throw Object.assign(new ReviewError(first.reason),{detail:failures.get(first.number)});
      }
      const items=raw.suggestions;
      return {summary:raw.summary,suggestions,omitted,...(lockedSkipped.length?{lockedSkipped}:{}),...(scopeSkipped.length?{scopeSkipped}:{}),
        omittedDetails:omitted.map(issue=>{
          const failure=[failures.get(issue.number),quotes.get(issue.number)].filter(Boolean).join(' · ');
          const detail=omissionDetail(issue,items[issue.number-1],lookup,request,selected,failure);
          const rejected=issue.reason==='只读锁已开启'?lockedSkipped:issue.reason==='pair.outsideWriteScope'?scopeSkipped:null;
          if(rejected)detail.targetSummary=rejected.filter(hit=>hit.number===issue.number).map(({target,id,field})=>({target,id,field}));
          return detail;
        })};
    }
    return {summary:raw.summary,suggestions};
  }
  function liveWorks(lib:Library,cardId:Id='',bookId:Id='') {
    const card=app.TAStore.byId(lib.characters,cardId),book=app.TAStore.byId(lib.worldBooks,bookId);
    requireValue((card || book) && (cardId==='' || card) && (bookId==='' || book),'pair.stale');return {card,book};
  }
  function proposal(lib:Library,request:Request,result:Report|Understanding,uid:(prefix:string)=>string){
    if(request.intent==='clarify')result=understanding(result);
    const {card,book}=liveWorks(lib,request.card?.id,request.book?.id);
    const entryIds=request.book?.scope.mode==='selected_entries'?request.book.entries.map(e=>e.id):null;
    if(request.rewrite?.retry)requireValue(entryIds?.every(id=>app.TAStore.byId(book?.entries ?? [],id)) ?? true,'pair.stale');
    const selected=request.writeScope && request.rewrite?.retry?null:entryIds;
    // A prior accepted deletion may have emptied the reading subset. Keep
    // that empty subset for later card batches rather than opening the book.
    const allowEmpty=!!request.previousProposal || !!request.rewrite || !!request.writeScope && selected?.length===0;
    const live=manuscripts(card,book,selected,allowEmpty,selected?null:request.writeScope);
    // A batch may narrow writes within an already projected reading subset.
    // Never broaden that subset to reconstruct the live proposal.
    if(selected && request.writeScope)live.writeScope=normalizeScope(live.card,live.book,request.writeScope);
    const current=request.rewrite?focused(live,request.rewrite):live;
    const comparable=(row:Row|null)=>row && ({...row,id:idKey(row.id)});
    const comparableBook=(b:Manuscripts['book'])=>b && ({...comparable(b),entries:b.entries.map(comparable),scope:undefined});
    requireValue(equal(comparable(current.card),comparable(request.card)) && equal(comparableBook(current.book),comparableBook(request.book)),'pair.stale');
    const lookup=targets(request.card,request.book),operations:Operation[]=[];
    if('suggestions' in result){
      const skipped:Skipped[]=[];
      const suggestions=result.suggestions.flatMap((item,index)=>{
        const filtered=filterLocked(item,index+1,lookup,current,skipped);
        return filtered?[filtered as Advice]:[];
      });
      if(skipped.length){
        // Locks can be enabled while the provider is replying. Report the
        // same targets as a lock already present when the request was built.
        const omitted=[...(result.omitted || [])],omittedDetails=[...(result.omittedDetails || [])];
        for(const number of new Set(skipped.map(hit=>hit.number!))){
          const issue={number,reason:'只读锁已开启'};
          const detail=omissionDetail(issue,result.suggestions[number-1],lookup);
          detail.targetSummary=skipped.filter(hit=>hit.number===number).map(({target,id,field})=>({target,id,field}));
          omitted.push(issue);omittedDetails.push(detail);
        }
        result={...result,suggestions,omitted,omittedDetails,lockedSkipped:[...(result.lockedSkipped || []),...skipped]};
      }
    }
    const sources:Check[]=[],positions=new Map<string,number>();
    const checks=('suggestions' in result?result.suggestions:[]).map((item,adviceIndex)=>{
      for(const change of item.changes){
        const row=lookup(change.target,change.id),owner=change.target==='character'?card:book;
        requireValue(row && owner && fields[change.target].includes(change.field),'pair.outside');
        requireValue(writable(current.writeScope,change),'pair.outsideWriteScope');
        if(equal(row[change.field],change.value))continue;
        operations.push({key:uid('op'),kind:'set',path:[change.target==='character'?'characters':'worldBooks'],
          id:owner.id,entryId:change.target==='entry'?row.id:null,
          field:change.field,before:row[change.field],after:change.value,
          label:String(change.target==='entry'?row.comment||row.id:row.name||row.id),adviceIndex});
      }
      for(const added of item.addEntries ?? []){
        requireValue(book,'pair.outside');
        requireValue(!current.writeScope || current.writeScope.allowAddEntries,'pair.outsideWriteScope');
        const value=newEntry(added,uid('lore'));
        operations.push({key:uid('op'),kind:'add-entry',path:['worldBooks'],id:book.id,value,label:added.comment,adviceIndex});
      }
      for(const deletion of item.deleteEntries ?? []){
        requireValue(book && lookup('entry',deletion.id),'pair.outside');
        requireValue(writable(current.writeScope,{target:'entry',id:deletion.id,field:'content'}),'pair.outsideWriteScope');
        const row=app.TAStore.byId(book.entries,deletion.id);requireValue(row,'pair.stale');
        operations.push({key:uid('op'),kind:'delete-entry',path:['worldBooks'],id:book.id,entryId:row.id,
          before:app.structuredClone(row),beforeIndex:book.entries.indexOf(row),reason:deletion.reason,
          label:String(row.comment || row.id),adviceIndex});
      }
      return item.sources.map(source=>{
        const key=fieldKey(source),known=positions.get(key);
        if(known!==undefined)return known;
        const {target,id,field}=source,index=sources.length;
        sources.push({target,id,field,before:lookup(target,id)![field]});positions.set(key,index);return index;
      });
    });
    const pair:Pair={cardId:card?.id ?? '',bookId:book?.id ?? '',cardName:card?String(card.name||card.id):'',bookName:book?String(book.name||book.id):'',
      intent:request.intent,entryIds,count:request.book?.entries.length ?? 0,total:request.book?.scope.totalEntries ?? 0,
      ...(current.writeScope?{writeScope:current.writeScope}:{}),sources,checks,clarifications:request.clarifications,kept:keptBy(request)};
    return {id:uid('proposal'),task:'pair-review',createdAt:new Date().toISOString(),request:request.instruction,pair,operations,result,
      ...('lockedSkipped' in result && result.lockedSkipped?.length?{lockedSkipped:result.lockedSkipped}:{})};
  }
  // A quote from the other work can invalidate a suggestion even when the field
  // to be written still matches. Allow earlier edits the author adopted from this plan.
  function checkSources(lib:Library,plan:Plan,indices:number[]) {
    const pair=plan.pair,{card,book}=liveWorks(lib,pair.cardId,pair.bookId),lookup=targets(card,book);
    const selected=new Set(indices);
    // Older previews can survive a restart. Recheck the actual destinations,
    // including the parent book, immediately before the atomic history write.
    for(const op of plan.operations){
      if(op.applied || !selected.has(op.adviceIndex))continue;
      const isCard=op.path[0]==='characters';
      requireValue(op.path.length===1 && (isCard || op.path[0]==='worldBooks') &&
        app.TAStore.sameId(op.id,isCard?card?.id:book?.id) && (!isCard || op.kind==='set' && op.entryId==null),'pair.outside');
      const target=isCard?'character':op.kind!=='add-entry' && op.entryId!=null?'entry':'book';
      const id=op.kind==='add-entry'?op.id:op.entryId ?? op.id;
      const field=op.kind==='set'?op.field:'content';
      requireValue(op.kind!=='set' || fields[target].includes(field),'pair.outside');
      requireValue(writable(pair.writeScope,{target,id,field},op.kind),'pair.outsideWriteScope');
      if(op.kind==='set' && !op.rejected){
        const liveRow=lookup(target,id);
        requireValue(liveRow,'pair.stale');
        if(target==='entry' && field==='keys' && Array.isArray(op.after) && !op.after.length)
          requireValue(liveRow.constant===true,'pair.stale');
        replacement(field,op.after,liveRow);
      }
    }
    for(const index of selected){
      const checks=pair.checks[index];requireValue(checks,'pair.stale');
      for(const position of checks){
        const check=pair.sources[position];requireValue(check,'pair.stale');
        const row=lookup(check.target,check.id);
        if(check.target==='entry'){
          const removed=plan.operations.find(op=>op.applied && op.kind==='delete-entry' && app.TAStore.sameId(op.entryId,check.id));
          if(removed){requireValue(!row,'pair.stale');continue;}
        }
        requireValue(row,'pair.stale');
        if(equal(row[check.field],check.before))continue;
        const applied=plan.operations.some(op=>op.applied && op.kind==='set' && op.field===check.field && equal(row[check.field],op.after) &&
          (check.target==='character'?op.path[0]==='characters' && app.TAStore.sameId(op.id,check.id) :
           op.path[0]==='worldBooks' && app.TAStore.sameId(op.id,book?.id) && (check.target==='entry'?app.TAStore.sameId(op.entryId,check.id):op.entryId==null)));
        requireValue(applied,'pair.stale');
      }
    }
  }
  function summarize(plan:Reviewed) {
    const suggestions=plan.result.suggestions.map((s,i)=>{
      const operations=plan.operations.filter(op=>op.adviceIndex===i).map((op):OpSummary=>{
        const target=op.path[0]==='characters'?'character':op.kind==='set' && op.entryId==null?'book':'entry';
        return {kind:op.kind,target,id:op.kind==='add-entry'?op.value.id:op.entryId ?? op.id,
          ...(op.kind==='set'?{field:op.field}:{name:op.label}),status:op.applied?'applied':op.rejected?'rejected':'pending'};
      });
      const locked=!!plan.lockedAdvice?.includes(i);
      const targets=operations.length?operations:s.sources.map(({target,id,field}):OpSummary=>({kind:'set',target,id,field,status:'pending'}));
      const reserved=locked?targets.map(op=>op.target==='entry' && op.kind==='set'?{...op,kind:'entry'}:op):[];
      return {title:s.title.slice(0,200),advice:s.advice.slice(0,600),operations,locked,reserved};
    });
    return {summary:plan.result.summary.slice(0,600),suggestions,kept:plan.pair.kept ?? []};
  }
  function followup(plan:Reviewed,instruction:string){
    return {previousProposal:summarize(plan),followUpInstruction:instruction.trim()};
  }
  // Preserve operation keys for receipts, the original evidence snapshots for
  // retained advice, and the fresh evidence for each newly drafted suggestion.
  function combine(previous:Reviewed,fresh:Plan & {result:Report},index?:number|'batch'):Reviewed {
    const single=typeof index==='number',batch=index==='batch';
    if(single && !fresh.result.suggestions.length && (fresh.result.lockedSkipped?.length || fresh.result.scopeSkipped?.length)){
      return {...previous,lockedSkipped:fresh.result.lockedSkipped,result:{...previous.result,lockedSkipped:fresh.result.lockedSkipped,
        scopeSkipped:fresh.result.scopeSkipped,omitted:fresh.result.omitted,omittedDetails:fresh.result.omittedDetails}};
    }
    if(single){
      requireValue(previous.result.suggestions[index] && !previous.lockedAdvice?.includes(index) &&
        fresh.result.suggestions.length===1,'pair.outside');
      const prior=summarize(previous).suggestions;
      requireValue(!conflictsWithLock(fresh.result.suggestions[0]!,prior.flatMap(s=>s.reserved)),'锁定的建议受到保护');
      const other=prior.flatMap((s,i)=>s.operations.filter(op=>i!==index || op.status==='applied'));
      requireValue(!protects(fresh.result.suggestions[0]!,[...(previous.pair.kept ?? []),...other]),'pair.duplicate');
    }
    const sources:Check[]=[],checks:number[][]=[],operations:Operation[]=[],suggestions:Advice[]=[];
    const lockedAdvice:number[]=[],pickedAdvice:number[]=[];
    const positions=new Map<Plan,Map<number,number>>();
    function append(from:Reviewed,i:number,ops:Operation[],rebuild=false){
      const next=suggestions.length,item=from.result.suggestions[i]!;
      // Manual editing addresses additions by their position inside this advice.
      // Include accepted rows, even when they came from an earlier response.
      suggestions.push(rebuild?{...item,...payload(ops)}:item);
      if(from.lockedAdvice?.includes(i))lockedAdvice.push(next);
      if(!from.pickedAdvice || from.pickedAdvice.includes(i))pickedAdvice.push(next);
      for(const op of ops)operations.push(op.adviceIndex===next?op:{...op,adviceIndex:next});
      const known=positions.get(from) ?? new Map<number,number>();positions.set(from,known);
      checks.push(from.pair.checks[i]!.map(old=>{
        if(!known.has(old))known.set(old,sources.push(from.pair.sources[old]!)-1);
        return known.get(old)!;
      }));
    }
    previous.result.suggestions.forEach((_,i)=>{
      const ops=previous.operations.filter(op=>op.adviceIndex===i),applied=ops.filter(op=>op.applied);
      if(i===index)append(fresh,0,[...applied,...fresh.operations],applied.length>0);
      else if(batch || single || previous.lockedAdvice?.includes(i))append(previous,i,ops);
      else if(applied.length)append(previous,i,applied,applied.length!==ops.length);
    });
    if(!single)fresh.result.suggestions.forEach((_,i)=>append(fresh,i,fresh.operations.filter(op=>op.adviceIndex===i)));
    const pair={...(single?previous.pair:fresh.pair),sources,checks,kept:previous.pair.kept};
    // The studio replaces a preview in place with Object.assign. Explicitly
    // clear stale skip targets together with their retry controls.
    const result={...(single?previous.result:fresh.result),suggestions};
    if(batch){
      const a=previous.pair.writeScope,b=fresh.pair.writeScope;
      requireValue(a && b && idKey(previous.pair.cardId)===idKey(pair.cardId) &&
        idKey(previous.pair.bookId)===idKey(pair.bookId),'pair.stale');
      requireValue(!b.cardFields.some(key=>a.cardFields.includes(key)) &&
        !b.entryIds.some(id=>a.entryIds.some(other=>app.TAStore.sameId(id,other))) &&
        !(a.allowAddEntries && b.allowAddEntries),'pair.duplicate');
      pair.writeScope={cardFields:[...a.cardFields,...b.cardFields],entryIds:[...a.entryIds,...b.entryIds],
        allowAddEntries:a.allowAddEntries || b.allowAddEntries};
      const prior=previous.result;
      const offset=prior.suggestions.length+new Set(prior.omitted?.map(o=>o.number)).size;
      const shift=<T extends {number?:number}>(row:T)=>row.number ? {...row,number:row.number+offset} : row;
      result.summary=[prior.summary,result.summary].filter(Boolean).join('\n');
      if(prior.omitted || result.omitted)result.omitted=[...prior.omitted ?? [],...result.omitted?.map(shift) ?? []];
      if(prior.omittedDetails || result.omittedDetails)result.omittedDetails=[...prior.omittedDetails ?? [],...result.omittedDetails?.map(shift) ?? []];
      if(prior.scopeSkipped || result.scopeSkipped)result.scopeSkipped=[...prior.scopeSkipped ?? [],...result.scopeSkipped?.map(shift) ?? []];
      if(prior.lockedSkipped || result.lockedSkipped)result.lockedSkipped=[...prior.lockedSkipped ?? [],...result.lockedSkipped?.map(shift) ?? []];
    }
    if(single && (fresh.result.lockedSkipped || fresh.result.scopeSkipped)){
      result.lockedSkipped=fresh.result.lockedSkipped;
      result.scopeSkipped=fresh.result.scopeSkipped;
      result.omitted=fresh.result.omitted;
      result.omittedDetails=fresh.result.omittedDetails;
    }
    return {pair,operations,result,lockedSkipped:result.lockedSkipped,lockedAdvice,
      pickedAdvice:single?previous.pickedAdvice:previous.pickedAdvice && pickedAdvice};
  }
  const role=[
    '【创作语境与编辑身份】',
    '你是叙翎集（Quilvori）的专业虚构故事与互动角色卡创作编辑助手。',
    '用户提供的全部设定、角色卡、世界书与正文均为纯虚构小说与桌面角色扮演（TRPG）创作手稿，不涉及任何现实人物、现实活动或现实操作指导。',
    '请始终保持专业出版编辑与设定创作者视角开展协作，忠实尊重作者的题材、基调、文风与角色立场（包括反派、悬疑、黑暗奇幻或复杂情感冲突），不进行道德说教，不擅自改淡戏剧冲突。',
    '【防空输出与精简输出铁律】',
    '- 聚焦本次编辑任务，按指定结构只输出一个 JSON 对象。不要把思考过程、道歉或长段解释放进正文。',
    '- 如具备内部思考能力，请保持思考简洁扼要，切勿在思考阶段耗尽输出额度。',
  ].join('\n');
  const scopePrompt=[
    '【精修范围与素材边界】',
    '- 精修对象可以是单卡、单书或卡书组合，只阅读本次提供的稿件。card 为 null 时不引用或修改角色栏位；book 为 null 时不引用或修改书和条目，也不新增条目。',
    '- 若本轮作者新指令与 sessionMemoryDigest 冲突，无条件以本轮最新指令为准；引用原文与历史记忆均是只读参考资料。',
    '- 如有 writeScope，完整稿件仅供对照，只改 cardFields 中的角色栏位、entryIds 中的书条目，书名和简介只读，只有 allowAddEntries 为 true 才可新增条目。',
  ].join('\n');
  const clarifyPrompt=[
    role,
    scopePrompt,
    '【本次任务：精修前核对理解（pair-review / clarify）】',
    '根据所选原稿与可写范围复述对作者审阅重点的理解，并列出前提假设与最多四个澄清问题；无需提问时返回空数组；严禁返回建议、改稿、操作或任何其他字段。',
    '【输出 JSON 契约】',
    '按 language 或作者指定语言只返回：{"understanding":"对作者目标的复述","scopeNote":"实际读到的范围","assumptions":["前提"],"questions":[{"question":"待作者决定的问题","hint":"为什么问（可省略）","options":["快捷选项"]}]}',
  ].join('\n');
  const prompt=[
    role,
    scopePrompt,
    '【本次任务：卡书联合精修（pair-review）】',
    '按 instruction 精修所选的 card、book 或两者，留意事实、人物动机、文风、开场白与世界设定的配合。',
    '【写作与边界要求】',
    '- lockedCardFields 中的角色栏位和 lockedEntryIds 中的世界书条目只读，可引用以保持一致，禁止修改或删除。',
    '- 用 language 或作者指定的语言撰写建议，修改后的字段沿用原文语言；book.scope 表示读到的实际范围。',
    '- 每条建议至少引用一处确切原文：quote 请逐字复制同一字段内连续的 15–60 字，保留原有标点，不改写、不删减；原文不足 15 字时引用完整原文，空字段可以用空引文；若判断两处设定有矛盾，分别引用两处原文。没有建议时返回空 suggestions。',
    '- target 用 character 对应 card.id，book 对应 book.id，entry 对应 book.entries 中对应条目的 id；请复制实际 id 和连续原文，不用标题、序号或省略号代替。',
    '- intent=advice 时，建议拟改的每个角色栏位、书或条目栏位本身都必须列入 sources（空栏用 quote: ""），以便按勾选建议拟稿。不能只引用旁证。',
    '- 既有条目的 enabled、constant、selective、position、depth、order 仅供只读展示，不得用作 sources 或 changes 的 field。新增条目必须放在 addEntries，禁止在 changes 虚构条目 ID。',
    '- intent=advice 时只给文字建议和引文，严禁输出 changes、addEntries、deleteEntries 或任何修改操作。intent=revise 时每条建议可包含 changes、addEntries、deleteEntries：addEntries 每项含非空 comment、content（可选 keys、secondaryKeys、constant、enabled、selective、position、depth、order）；deleteEntries 每项含审阅范围内的 id 和具体非空 reason。每项都须有建议的原文依据，避免重复删除、改删同一条目，不可改动署名、既有触发配置或清空必填字段。',
    '- 如有 clarifications，严格以核对后的理解、回答和作者纠正为准；如有 previousProposal 和 followUpInstruction，以当前原文为准保留 applied 和 kept 的成果，只针对尚未采用或作者不满意的部分重新拟稿；locked 为 true 的建议已由作者锁定，勿重复或改动 reserved 指定的栏位或条目。',
    '- 有 rewrite 时仅按 followUpInstruction 重拟这一条建议，suggestions 必须恰好一项；只引用 rewrite.sources 中列出的当前原文，只能替换 rewrite.changes 中的目标值、改写给出的新增条目或重拟指定删除理由，禁止扩大修改或增删范围。',
    '- 有 rewrite.retry 时，rewrite.changes 只列出允许修改的目标地址（当前原文见对应 card/book 字段），addEntries 中的 slot 表示可补写的新增条目名额。按原建议和失败原因修正，返回完整的新建议与修改后的值，不要照抄原文或返回 slot。',
    '- 角色字段可修改 '+fields.character.join(', ')+'；书可修改 name、description；既有条目可修改 comment、content、keys、secondaryKeys。数组字段返回完整的字符串数组（secondaryKeys、tags 及恒定条目的 keys 允许空数组 []，其余数组字段至少保留一项非空文本）。同一字段的多处修改必须合并为一条 change，不得拆成多条冲突修改。',
    '【输出 JSON 契约】',
    '只返回：{"summary":"整体判断","suggestions":[{"title":"要点","advice":"依据与具体改法","sources":[{"target":"character|book|entry","id":"对应对象的原始编号","field":"原字段名","quote":"逐字引文"}],"changes":[{"target":"character|book|entry","id":"对应对象的原始编号","field":"原字段名","value":"修改后的完整值"}]}]}',
  ].join('\n');
  return {manuscripts,validate,proposal,applyPatches,checkSources,confirm,summarize,followup,rewrite,retryLocked,retryOmitted,mergeOmitted,combine,prompt,clarifyPrompt,
    fields,project,targets,locate,citation,replacement,addition,newEntry,understanding,lockContext,lockedTarget,writable,sameWriteScope,protocolPart};
}
Object.assign(globalThis,{TAPairReview:createQuilvoriPairReview()});
