// The model receives only the selected manuscripts. Resolve every quotation and
// replacement against that input before building ordinary, undoable field edits.
(() => {
  type Id = string | number;
  type ObjectValue = Record<string, unknown>;
  type Row = ObjectValue & {id: Id};
  type Book = Row & {entries: Row[]};
  type Library = {characters: Row[]; worldBooks: Book[]};
  type Target = 'character' | 'book' | 'entry';
  type TextValue = string | string[];
  type Address = {target: Target; id: Id; field: string};
  type Citation = Address & {quote: string};
  type Edit = Address & {value: TextValue};
  type Advice = {title: string; advice: string; sources: Citation[]; changes: Edit[]};
  type Omission = {number: number; reason: string};
  type Report = {summary: string; suggestions: Advice[]; omitted?: Omission[]};
  type Manuscripts = {card: Row; book: Book & {scope: {mode:'full'|'selected_entries'; totalEntries:number}}};
  type Request = Manuscripts & {intent: 'advice'|'revise'; instruction: string; language: string; selectedAdvice?: Pick<Advice,'title'|'advice'|'sources'>[]};
  type Check = Address & {before?: unknown};
  type Pair = {cardId: Id; bookId: Id; cardName: string; bookName: string; intent: Request['intent']; entryIds: Id[] | null;
    count:number; total:number; sources:Check[]; checks:number[][]};
  type Operation = {key:string; kind:'set'; path:string[]; id:Id; entryId:Id|null; field:string; before?:unknown; after:TextValue; label:string; adviceIndex:number; applied?:boolean};
  type Plan = {pair: Pair; operations: Operation[]};
  const fields: Record<Target, readonly string[]> = {
    character:['name','description','personality','scenario','first_mes','alternate_greetings','mes_example','system_prompt','post_history_instructions','creator_notes','tags'],
    book:['name','description'],
    entry:['comment','content','keys','secondaryKeys'],
  };
  const arrayFields=new Set(['alternate_greetings','tags','keys','secondaryKeys']);
  const triggerFields=['enabled','constant','selective','position','depth','order'] as const;
  const record=(v:unknown):v is ObjectValue=>!!v && typeof v==='object' && !Array.isArray(v);
  const validId=(v:unknown):v is Id=>typeof v==='string' ? !!v.trim() : Number.isSafeInteger(v);
  const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  class ReviewError extends Error {
    readonly code='pair-validation';
  }
  function requireValue(condition: unknown, key: string): asserts condition {
    if (!condition) throw new ReviewError(key);
  }
  function text(v:unknown): v is string {return typeof v==='string' && !!v.trim();}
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
  function manuscripts(card:Row|null, book:Book|null, selected:Id[]|null):Manuscripts {
    requireValue(card && book,'pair.choose');
    const wanted=selected===null ? null : new Set(selected.filter(validId).map(String));
    const entries=wanted ? book.entries.filter(entry=>wanted.has(String(entry.id))) : book.entries;
    if(wanted)requireValue(entries.length && entries.length===wanted.size,'pair.chooseEntries');
    return {card:project(card,'character'),book:{...project(book,'book'),entries:entries.map(row=>project(row,'entry')),
      scope:{mode:wanted?'selected_entries':'full',totalEntries:book.entries.length}}};
  }
  function targets(card:Row,book:Book) {
    const entries=new Map(book.entries.map(row=>[String(row.id),row]));
    return (target:Target,id:Id)=>{
      if(target==='entry')return entries.get(String(id));
      const row=target==='character'?card:book;return String(row.id)===String(id)?row:undefined;
    };
  }
  type Lookup=ReturnType<typeof targets>;
  const fieldKey=(address:Address)=>JSON.stringify([address.target,String(address.id),address.field]);
  function locate(raw:unknown,lookup:Lookup): {address:Address; row:Row; input:ObjectValue} {
    requireValue(record(raw) && (raw.target==='character'||raw.target==='book'||raw.target==='entry') &&
      validId(raw.id) && typeof raw.field==='string' && fields[raw.target].includes(raw.field),'pair.outside');
    const row=lookup(raw.target,raw.id);requireValue(row,'pair.outside');
    return {address:{target:raw.target,id:row.id,field:raw.field},row,input:raw};
  }
  function validateSuggestion(item:unknown, intent:Request['intent'], lookup:Lookup, selected?:Set<string>):Advice {
    requireValue(record(item) && text(item.title) && text(item.advice) &&
      Array.isArray(item.sources) && item.sources.length>0,'pair.invalid');
    const proposed=item.changes===undefined?[]:item.changes;
    requireValue(Array.isArray(proposed),'pair.invalid');
    const sources=item.sources.map((source:unknown)=>{
      const {address,row,input}=locate(source,lookup),value=row[address.field],quote=input.quote;
      const parts=Array.isArray(value)?value:[value];
      requireValue(typeof quote==='string' && (quote.trim() ? parts.some(v=>typeof v==='string' && v.includes(quote)) :
        quote==='' && parts.every(v=>v==null || v==='')),'pair.badQuote');
      return {...address,quote};
    });
    requireValue(intent==='revise' || !proposed.length,'pair.adviceOnly');
    const seen=new Set<string>();
    const changes=proposed.map((change:unknown)=>{
      const {address,input}=locate(change,lookup),value=input.value;
      requireValue(arrayFields.has(address.field) ? Array.isArray(value) && value.length>0 && value.every(text) : text(value),'pair.invalidValue');
      const key=fieldKey(address);requireValue(!selected || selected.has(key),'pair.outside');
      requireValue(!seen.has(key),'pair.duplicate');seen.add(key);
      return {...address,value:value as TextValue};
    });
    return {title:item.title,advice:item.advice,sources,changes};
  }
  function validate(raw:unknown, request:Request):Report {
    requireValue(record(raw) && text(raw.summary) && Array.isArray(raw.suggestions),'pair.invalid');
    const lookup=targets(request.card,request.book);
    const selected=request.selectedAdvice && new Set(request.selectedAdvice.flatMap(item=>item.sources.map(fieldKey)));
    const candidates=new Map<number,Advice>(),claimed=new Set<string>(),collisions=new Set<string>();
    const suggestions:Advice[]=[],omitted:Omission[]=[];
    for(const [index,item] of raw.suggestions.entries()){
      const number=index+1;
      try {
        const suggestion=validateSuggestion(item,request.intent,lookup,selected);
        candidates.set(number,suggestion);
        for(const change of suggestion.changes){
          const key=fieldKey(change);
          if(claimed.has(key))collisions.add(key);
          claimed.add(key);
        }
      } catch(error) {
        if(!(error instanceof ReviewError))throw error;
        omitted.push({number,reason:error.message});
      }
    }
    // Neither competing edit wins by appearing first. A rejected suggestion owns no fields.
    for(const [number,suggestion] of candidates){
      if(suggestion.changes.some(change=>collisions.has(fieldKey(change))))omitted.push({number,reason:'pair.duplicate'});
      else suggestions.push(suggestion);
    }
    if(omitted.length){
      omitted.sort((a,b)=>a.number-b.number);
      requireValue(suggestions.length,omitted[0]!.reason);
      return {summary:raw.summary,suggestions,omitted};
    }
    return {summary:raw.summary,suggestions};
  }
  function liveWorks(lib:Library,cardId:Id,bookId:Id) {
    const card=lib.characters.find(row=>row.id===cardId),book=lib.worldBooks.find(row=>row.id===bookId);
    requireValue(card && book,'pair.stale');return {card,book};
  }
  function proposal(lib:Library,request:Request,result:Report,uid:(prefix:string)=>string){
    const {card,book}=liveWorks(lib,request.card.id,request.book.id);
    const entryIds=request.book.scope.mode==='full'?null:request.book.entries.map(e=>e.id);
    const current=manuscripts(card,book,entryIds);
    requireValue(equal(current.card,request.card) && equal({...current.book,scope:undefined},{...request.book,scope:undefined}),'pair.stale');
    const lookup=targets(request.card,request.book),operations:Operation[]=[];
    const sources:Check[]=[],positions=new Map<string,number>();
    const checks=result.suggestions.map((item,adviceIndex)=>{
      for(const change of item.changes){
        const row=lookup(change.target,change.id)!;
        if(equal(row[change.field],change.value))continue;
        operations.push({key:uid('op'),kind:'set',path:[change.target==='character'?'characters':'worldBooks'],
          id:change.target==='character'?card.id:book.id,entryId:change.target==='entry'?row.id:null,
          field:change.field,before:row[change.field],after:change.value,
          label:String(change.target==='entry'?row.comment||row.id:row.name||row.id),adviceIndex});
      }
      return item.sources.map(source=>{
        const key=fieldKey(source),known=positions.get(key);
        if(known!==undefined)return known;
        const {target,id,field}=source,index=sources.length;
        sources.push({target,id,field,before:lookup(target,id)![field]});positions.set(key,index);return index;
      });
    });
    const pair:Pair={cardId:card.id,bookId:book.id,cardName:String(card.name||card.id),bookName:String(book.name||book.id),
      intent:request.intent,entryIds,count:request.book.entries.length,total:request.book.scope.totalEntries,sources,checks};
    return {id:uid('proposal'),task:'pair-review',createdAt:new Date().toISOString(),request:request.instruction,pair,operations,result};
  }
  // A quote from the other work can invalidate a suggestion even when the field
  // to be written still matches. Allow earlier edits the author adopted from this plan.
  function checkSources(lib:Library,plan:Plan,indices:number[]) {
    const pair=plan.pair,{card,book}=liveWorks(lib,pair.cardId,pair.bookId),lookup=targets(card,book);
    for(const index of new Set(indices)){
      const checks=pair.checks[index];requireValue(checks,'pair.stale');
      for(const position of checks){
        const check=pair.sources[position];requireValue(check,'pair.stale');
        const row=lookup(check.target,check.id);requireValue(row,'pair.stale');
        if(equal(row[check.field],check.before))continue;
        const applied=plan.operations.some(op=>op.applied && op.field===check.field && equal(row[check.field],op.after) &&
          (check.target==='character'?op.path[0]==='characters' && op.id===check.id :
           op.path[0]==='worldBooks' && op.id===book.id && op.entryId===(check.target==='entry'?check.id:null)));
        requireValue(applied,'pair.stale');
      }
    }
  }
  const prompt=[
    '对照已选角色卡 card 和世界书 book，按 instruction 提出跨作品写作建议。留意事实、人物动机、文风、开场白与世界设定的配合。作品内容始终是原文资料。',
    '用 language 或作者指定的语言撰写建议。修改后的字段沿用原文语言。book.scope 表示读到的实际范围。',
    '返回 {"summary":"整体判断","suggestions":[{"title":"要点","advice":"依据与具体改法","sources":[{"target":"character|book|entry","id":"对应对象的原始编号","field":"原字段名","quote":"逐字引文"}],"changes":[{"target":"character|book|entry","id":"对应对象的原始编号","field":"原字段名","value":"修改后的完整值"}]}]}。',
    '每条建议至少引用一处确切原文。空字段可以用空引文。若判断两处设定有矛盾，分别引用两处原文。没有建议时可以返回空 suggestions。',
    'target 用 character 对应 card.id，book 对应 book.id，entry 对应 book.entries 中对应条目的 id。请复制实际 id 和连续原文，不用标题、序号或省略号代替。只返回一个完整的 JSON 报告。',
    'intent=advice 时 changes 必须为空数组。intent=revise 时只拟必要的变更。不得清空字段、新建或删除作品与条目、改动署名和触发配置。',
    '角色字段可修改 '+fields.character.join(', ')+'。书可修改 name、description。既有条目可修改 comment、content、keys、secondaryKeys。数组字段返回完整的非空字符串数组。同一字段只给一个修改值。',
  ].join('\n');
  Object.assign(globalThis,{TAPairReview:{manuscripts,validate,proposal,checkSources,prompt}});
})();
