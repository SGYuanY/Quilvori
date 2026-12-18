// All work and entry identities are local to their owning collection or book.
var TAEntryImpact = (() => {
  type Id = string | number;
  interface Item {id: Id; name?: string;}
  interface Card extends Item {embeddedBookId?: unknown; source?: unknown;}
  interface Book extends Item {entries?: readonly {id: Id}[];}
  interface ReplySource {bookId?: unknown; characterId?: unknown; entryIds?: readonly Id[]; scope?: unknown;}
  interface Library {
    worldBooks?: readonly Book[];
    characters?: readonly Card[];
    personas?: readonly (Item & {worldBookId?: Id | null})[];
    quickReplySets?: readonly (Item & {workSource?: ReplySource})[];
    dialogueTests?: readonly (Item & {bookId?: Id | null; expectations?: readonly {id: Id}[]})[];
  }
  type Link =
    | {kind: 'characters'; row: Card; source: boolean; active: boolean}
    | {kind: 'personas'; row: Item}
    | {kind: 'quickReplies' | 'cases'; row: Item; entryIds: readonly Id[]};
  const app=globalThis as typeof globalThis & {TAStore:{
    idKey(id:unknown):string | undefined;
    sameId(left:unknown,right:unknown):boolean;
    sameValue(left:unknown,right:unknown):boolean;
    byId<T extends Item>(rows:readonly T[] | undefined,id:unknown):T | null;
  }};
  const isId=(value:unknown):value is Id=>app.TAStore.idKey(value)!==undefined;
  function sourceBook(card:Card):unknown {
    const source=card.source;
    return source && typeof source==='object' && 'embeddedBookId' in source ? source.embeddedBookId : undefined;
  }
  function cardBook(card:Card):Id | undefined {
    const id=card.embeddedBookId ?? sourceBook(card);
    return isId(id) ? id : undefined;
  }
  // A scoped restore can touch several books, including a retained local book.
  // Scan the actual library's cards once even when only one card was restored.
  function readersByBook<T extends Card>(cards:readonly T[],bookKeys:ReadonlySet<string>):Map<string,T[]> {
    const result=new Map<string,T[]>();
    if(!bookKeys.size)return result;
    for(const card of cards){
      const key=app.TAStore.idKey(cardBook(card));
      if(key===undefined || !bookKeys.has(key))continue;
      const list=result.get(key);
      if(list)list.push(card);
      else result.set(key,[card]);
    }
    return result;
  }
  function replyMatches(ref:ReplySource | undefined,bookId:unknown,characterId?:unknown):boolean {
    if(isId(characterId) && isId(ref?.characterId))return app.TAStore.sameId(ref.characterId,characterId);
    return app.TAStore.sameId(ref?.bookId,bookId);
  }
  function replyEntries(ref:ReplySource | undefined,bookId:unknown):readonly Id[] | null {
    if(!replyMatches(ref,bookId))return null;
    return Array.isArray(ref?.entryIds) ? ref.entryIds : [];
  }
  // Removal needs the inactive original source too. Author-facing results only
  // show active links. Yield original owners so removals retain their exact paths.
  function* bookLinks(lib:Library,bookId:Id):Generator<Link> {
    if(!isId(bookId))return;
    for(const row of lib.dialogueTests || [])if(app.TAStore.sameId(row.bookId,bookId))
      yield {kind:'cases',row,entryIds:(row.expectations || []).map(e=>e.id)};
    for(const row of lib.personas || [])if(app.TAStore.sameId(row.worldBookId,bookId))
      yield {kind:'personas',row};
    for(const row of lib.characters || []){
      if(app.TAStore.sameId(row.embeddedBookId,bookId))
        yield {kind:'characters',row,source:false,active:true};
      if(app.TAStore.sameId(sourceBook(row),bookId))
        yield {kind:'characters',row,source:true,active:row.embeddedBookId==null};
    }
    for(const row of lib.quickReplySets || []){
      const entryIds=replyEntries(row.workSource,bookId);
      if(entryIds!==null)yield {kind:'quickReplies',row,entryIds};
    }
  }
  function inspect(lib:Library,bookId:Id,entryIds:Iterable<Id> | null=null) {
    type Named={id:Id; name:string};
    type Direct=Named & {entries:Map<string,Id>};
    const quickReplies=new Map<string,Direct>(),cases=new Map<string,Direct>();
    const characters=new Map<string,Named>(),personas=new Map<string,Named>();
    const book=app.TAStore.byId(lib.worldBooks,bookId);
    if(book){
      const selected=entryIds===null ? null : new Map(Array.from(entryIds).filter(isId).map(id=>[String(id),id]));
      const canonical=new Map<string,Id>();
      for(const {id} of book.entries || []){
        if(selected && canonical.size===selected.size)break;
        const key=String(id);
        if(!selected || selected.has(key))canonical.set(key,id);
      }
      for(const link of bookLinks(lib,book.id)){
        const row=link.row,key=String(row.id),named={id:row.id,name:row.name || ''};
        if(link.kind==='characters'){
          if(link.active)characters.set(key,named);
        }else if(link.kind==='personas')personas.set(key,named);
        else if(selected?.size!==0){
          const group=link.kind==='quickReplies'?quickReplies:cases;
          const match=group.get(key) ?? {...named,entries:new Map<string,Id>()};
          for(const id of link.entryIds){
            if(!isId(id))continue;
            const value=String(id);
            if(!selected || selected.has(value))match.entries.set(value,canonical.get(value) ?? selected?.get(value) ?? id);
          }
          if(!selected || match.entries.size)group.set(key,match);
        }
      }
    }
    const direct=(rows:Map<string,Direct>)=>Array.from(rows.values(),({id,name,entries})=>({id,name,entryIds:[...entries.values()]}));
    return {quickReplies:direct(quickReplies),cases:direct(cases),characters:[...characters.values()],personas:[...personas.values()]};
  }
  // The quick-reply editor retains checkbox choices when switching back to
  // automatic scope. Only a manual selection is an active unsaved reference.
  function referencesEntries(lib:Library,bookId:Id,entryIds:Iterable<Id>,reply?:ReplySource | null):boolean {
    const selected=new Set(Array.from(entryIds).filter(isId).map(String));
    if(!selected.size)return false;
    const uses=(ids:readonly Id[])=>ids.some(id=>isId(id) && selected.has(String(id)));
    if(reply && reply.scope!=='relevant' && uses(replyEntries(reply,bookId) ?? []))return true;
    for(const link of bookLinks(lib,bookId))if('entryIds' in link && uses(link.entryIds))return true;
    return false;
  }
  function changedEntries(before:Book,after:Book):Id[] {
    if(!app.TAStore.sameId(before.id,after.id))throw new Error('资料库已变化，请重新打开。');
    const prior=new Map((before.entries || []).map((row,rank)=>[String(row.id),{row,rank}]));
    const seen=new Set<string>(),changed=new Set<string>(),added:Id[]=[],common:{key:string; rank:number}[]=[];
    for(const entry of after.entries || []){
      const key=String(entry.id);
      if(seen.has(key))continue;
      seen.add(key);
      const former=prior.get(key);
      if(!former){added.push(entry.id);continue;}
      if(!app.TAStore.sameValue(former.row,entry))changed.add(key);
      common.push({key,rank:former.rank});
    }
    // Every pair whose relative ordering reversed affects both entries. A
    // deleted or inserted neighbor alone does not change any surviving pair.
    let highest=-1;
    for(const {key,rank} of common){
      if(rank<highest)changed.add(key);
      else highest=rank;
    }
    let lowest=Infinity;
    for(let i=common.length-1;i>=0;i--){
      const {key,rank}=common[i]!;
      if(rank>lowest)changed.add(key);
      else lowest=rank;
    }
    const result:Id[]=[];
    for(const [key,{row}] of prior)if(!seen.has(key) || changed.has(key))result.push(row.id);
    return result.concat(added);
  }
  return {inspect,referencesEntries,changedEntries,bookLinks,cardBook,readersByBook,replyMatches,replyEntries};
})();
Object.assign(globalThis,{TAEntryImpact});
