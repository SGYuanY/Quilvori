// Verify the accepted restore against a fresh storage read. Only IDs, labels and counts
// leave this function; manuscript bodies, model output and image data stay in the inputs.
(() => {
  type Id = string | number;
  type Fields = Record<string, unknown>;
  interface Item extends Fields {id: Id; name?: string; comment?: string; scriptName?: string;}
  interface Key {kind: string; id: Id;}
  interface Hint extends Key {name: string; hash?: string; mayKeepExisting?: boolean;}
  interface Target {kind: string; id?: Id; name?: string; bookId?: Id;}
  interface Finding {reason: string; target: Target; field?: string; relatedId?: Id; sourceBook?:{id:Id;name:string} | null;}
  interface Library extends Fields {characters: Item[]; personas: Item[]; worldBooks: Item[]; assets: Item[]; stickerPacks: Item[]; dialogueTests: Item[];quickReplySets:Item[];}
  interface Snapshot {kind: string; id: Id; time: number; reason: string; label?: string; value: Item;}
  interface Draft {plan: {id: string; operations: {value: Item}[]};}
  interface Archive {id: Id; label?: string;}
  interface WorkState {drafts: Draft[]; versions: Snapshot[]; limits: Key[]; records: Archive[];}
  interface Options {
    scope?: Key[];
    state?: WorkState | null;
    diskState?: WorkState | null;
    snapshots?: Snapshot[];
    diskSnapshots?: Snapshot[];
    hints?: Hint[];
    diskHints?: Hint[];
    boundWorks?: Key[];
  }
  const app=globalThis as typeof globalThis & {
    TAStore:{collections:readonly string[]};
    TAWorkBackup:{missingVersions:(existing:Snapshot[],incoming:Snapshot[])=>Snapshot[]};
  };
  const isId=(value:unknown):value is Id=>typeof value==='string'?value.trim()!=='':Number.isSafeInteger(value);
  const key=({kind,id}:Key)=>JSON.stringify([kind,String(id)]);
  const index=(rows:Item[])=>new Map(rows.map(row=>[String(row.id),row]));
  const fields=(v:unknown):v is Fields=>typeof v==='object' && v!==null && !Array.isArray(v);
  function target(kind:string,row:Item):Target {
    return {kind,id:row.id,name:row.name || row.scriptName || row.comment || '',
      ...(kind==='dialogueTests' && isId(row.bookId)?{bookId:row.bookId}:{})};
  }
  // IndexedDB can reconstruct an object's properties in a different order (image
  // payloads are stored separately). Array order and missing properties do matter.
  function difference(expected:unknown,saved:unknown,path=''):string|null {
    if(expected===saved)return null;
    if(Array.isArray(expected) && Array.isArray(saved)){
      if(expected.length!==saved.length)return path;
      for(let i=0;i<expected.length;i++){
        const diff=difference(expected[i],saved[i],path+'['+i+']');
        if(diff!==null)return diff;
      }
      return null;
    }
    if(fields(expected) && fields(saved)){
      for(const k of Object.keys(expected)){
        const child=path?path+'.'+k:k;
        if(!Object.hasOwn(saved,k))return child;
        const diff=difference(expected[k],saved[k],child);
        if(diff!==null)return diff;
      }
      for(const k of Object.keys(saved))if(!Object.hasOwn(expected,k))return path?path+'.'+k:k;
      return null;
    }
    return path;
  }
  function compare(expected:Library,saved:Library,options:Options={}) {
    const checked:Record<string,number>=Object.create(null);
    const differences:Finding[]=[],attention:Finding[]=[];
    const links={books:0,images:0,packs:0,cases:0,sharedBooks:0};
    const caseBooks=new Map<string,{id: Id; name: string; count: number}>();
    const bound = new Set((options.boundWorks || []).map(key));
    const diskHints=new Map((options.diskHints || []).map(hint=>[key(hint),hint]));
    const relink:Target[]=[];
    const selected=options.scope && new Set(options.scope.map(key));
    const selectedKinds=options.scope && new Set(options.scope.map(item=>item.kind));
    const includes=(kind:string,id:Id)=>!selected || selected.has(key({kind,id}));
    const books=index(saved.worldBooks),cards=index(saved.characters),assets=index(saved.assets),packs=index(saved.stickerPacks);
    const involvedBooks=new Set<string>(),entries=new Map<string,Set<string>>();
    function entryIndex(book:Item){
      const id=String(book.id);
      if(!entries.has(id))entries.set(id,new Set((book.entries as Item[]).map(entry=>String(entry.id))));
      return entries.get(id)!;
    }
    function reference(kind:string,row:Item,field:string,id:unknown,rows:Map<string,Item>,count:'books'|'images'|'packs'|'cases'){
      if(!isId(id))return;
      if(rows.has(String(id))){
        links[count]++;
        if(rows===books)involvedBooks.add(String(id));
      }
      else attention.push({reason:'reference',target:target(kind,row),field,relatedId:id});
    }
    function relations(kind:string,row:Item){
      if(kind==='characters' || kind==='worldBooks')reference(kind,row,'stickerPackId',row.stickerPackId,packs,'packs');
      if(kind==='characters' || kind==='personas'){
        reference(kind,row,'avatarAssetId',row.avatarAssetId,assets,'images');
        const id=kind==='characters'?TAEntryImpact.cardBook(row):row.worldBookId;
        reference(kind,row,kind==='characters'?'embeddedBookId':'worldBookId',id,books,'books');
        if(kind==='characters' && Array.isArray(row.expressionAssetIds))
          for(const id of row.expressionAssetIds)reference(kind,row,'expressionAssetIds',id,assets,'images');
      }else if(kind==='worldBooks'){
        involvedBooks.add(String(row.id));reference(kind,row,'coverAssetId',row.coverAssetId,assets,'images');
      }
      else if(kind==='dialogueTests'){
        if(!isId(row.bookId)){
          attention.push({reason:'detached',target:target(kind,row),relatedId:isId(row.detachedBookId)?row.detachedBookId:undefined});
          return;
        }
        reference(kind,row,'bookId',row.bookId,books,'cases');
        const owner=String(row.bookId),book=books.get(owner);
        if(!book)return;
        let group=caseBooks.get(owner);
        if(!group){group={id:book.id,name:book.name || '',count:0};caseBooks.set(owner,group);}
        group.count++;
        for(const exp of row.expectations as Item[]){
          if(!entryIndex(book).has(String(exp.id)))attention.push({reason:'expectation',target:target(kind,row),relatedId:exp.id});
        }
      }
    }
    for(const kind of app.TAStore.collections){
      if(selectedKinds && !selectedKinds.has(kind))continue;
      const before=expected[kind] as Item[],after=saved[kind] as Item[];
      const byId=index(after),wanted=new Set<string>();let count=0;
      for(const row of before){
        if(!includes(kind,row.id))continue;
        wanted.add(String(row.id));count++;
        const item=byId.get(String(row.id)),where=target(kind,row);
        if(!item){differences.push({reason:'missing',target:where});continue;}
        const field=difference(row,item);
        if(field!==null)differences.push({reason:'changed',target:where,field});
        relations(kind,item);
      }
      if(count || !selected)checked[kind]=count;
      if(!selected){
        for(const row of after)if(!wanted.has(String(row.id)))differences.push({reason:'extra',target:target(kind,row)});
        if(before.length===after.length && before.every(row=>byId.has(String(row.id))) && before.some((row,i)=>row.id!==after[i]?.id))
          differences.push({reason:'order',target:{kind}});
      }
    }
    if(!selected){
      const top=new Set([...Object.keys(expected),...Object.keys(saved)]);
      for(const field of app.TAStore.collections)top.delete(field);
      for(const field of top){
        let a=expected[field],b=saved[field];
        // A save assigns its own timestamp, even for a byte-identical restore.
        if(field==='meta' && fields(a) && fields(b)){a={...a,updatedAt:null};b={...b,updatedAt:null};}
        const changed=difference(a,b);
        if(changed!==null || Object.hasOwn(expected,field)!==Object.hasOwn(saved,field))
          differences.push({reason:'changed',target:{kind:'library'},field:changed?field+'.'+changed:field});
      }
    }
    // A scoped read also checks existing replies that use the selected card or book.
    // A different stale source in the same reply belongs to the full-library review.
    for(const set of saved.quickReplySets){
      const src=set.workSource;if(!fields(src))continue;
      const where=target('quickReplySets',set),whole=includes('quickReplySets',set.id);
      const cardId=src.characterId,bookId=src.bookId;
      if(isId(cardId) && (whole || includes('characters',cardId)) && !cards.has(String(cardId)))
        attention.push({reason:'replyCard',target:where,relatedId:cardId});
      if(!whole && !(isId(bookId) && (includes('worldBooks',bookId) || involvedBooks.has(String(bookId)))))continue;
      const book=isId(bookId)?books.get(String(bookId)):undefined;
      if(isId(bookId) && !book)attention.push({reason:'replyBook',target:where,relatedId:bookId});
      const sourceBook=book?{id:book.id,name:book.name || ''}:isId(bookId)?{id:bookId,name:typeof src.bookName==='string'?src.bookName:''}:null;
      const seen=new Set<string>();
      for(const id of Array.isArray(src.entryIds)?src.entryIds:[]){
        if(!isId(id) || seen.has(String(id)))continue;
        seen.add(String(id));
        if(!book || !entryIndex(book).has(String(id)))attention.push({reason:'replyEntry',target:where,relatedId:id,sourceBook});
      }
    }
    // A retained local book may be outside the restore selection while other
    // cards still use it. Only count readers of the books touched by this restore.
    const bookReaders=TAEntryImpact.readersByBook(saved.characters,involvedBooks),sharedReaders:{bookId:Id;id:Id}[]=[];
    for(const [key,readers] of bookReaders){
      if(readers.length<2)continue;
      links.sharedBooks++;
      const bookId=books.get(key)!.id;
      for(const card of readers)sharedReaders.push({bookId,id:card.id});
    }
    const diskWorks={characters:cards,worldBooks:books};
    for(const hint of options.hints || []){
      if((hint.kind!=='characters' && hint.kind!=='worldBooks') || !includes(hint.kind,hint.id) || bound.has(key(hint)))continue;
      const work=diskWorks[hint.kind].get(String(hint.id));
      if(!work)continue;
      const where=target(hint.kind,work),actual=diskHints.get(key(hint));
      if(!actual)differences.push({reason:'missingHint',target:where});
      else{
        if(!hint.mayKeepExisting && (actual.name!==hint.name || actual.hash!==hint.hash))
          differences.push({reason:'changedHint',target:where});
        relink.push(where);
      }
    }

    function collection<T>(kind:string,before:T[],after:T[],identify:(row:T)=>string,where:(row:T)=>Target){
      checked[kind]=before.length;
      const actual=new Map(after.map(row=>[identify(row),row]));
      for(const row of before){
        const id=identify(row),found=actual.get(id);
        if(!found){differences.push({reason:'missing',target:where(row)});continue;}
        const field=difference(row,found);
        if(field!==null)differences.push({reason:'changed',target:where(row),field});
        actual.delete(id);
      }
      for(const row of actual.values())differences.push({reason:'extra',target:where(row)});
    }
    const state=options.state,disk=options.diskState;
    if(state && !disk)differences.push({reason:'missing',target:{kind:'library'},field:'workState'});
    if(state && disk){
      collection('drafts',state.drafts,disk.drafts,r=>r.plan.id,r=>({kind:'drafts',id:r.plan.id,name:r.plan.operations[0]?.value.name}));
      collection('records',state.records,disk.records,r=>String(r.id),r=>({kind:'records',id:r.id,name:r.label}));
      collection('limits',state.limits,disk.limits,key,r=>({kind:r.kind,id:r.id}));
    }
    const versions=state?.versions ?? options.snapshots,actualVersions=disk?.versions ?? options.diskSnapshots;
    if(versions && actualVersions){
      checked.versions=versions.length;
      if(difference(versions,actualVersions)!==null){
        const missing=app.TAWorkBackup.missingVersions(actualVersions,versions);
        for(const row of missing)differences.push({reason:'missingVersion',target:target(row.kind,row.value)});
        // A single-work restore may share history with earlier local editions.
        if(state)for(const row of app.TAWorkBackup.missingVersions(versions,actualVersions))
          differences.push({reason:'extraVersion',target:target(row.kind,row.value)});
      }
    }else if(versions)differences.push({reason:'missing',target:{kind:'versions'}});
    return {checked,differences,attention,links,sharedReaders,relink,caseBooks:[...caseBooks.values()]};
  }
  Object.assign(globalThis,{TARecoveryVerification:{compare}});
})();
