// Verify the accepted restore against a fresh storage read. Only IDs, labels and counts
// leave this function; manuscript bodies, model output and image data stay in the inputs.
(() => {
  type Id = string | number;
  type Fields = Record<string, unknown>;
  interface Item extends Fields {id: Id; name?: string; comment?: string; scriptName?: string; title?: string; label?: string;}
  interface Key {kind: string; id: Id;}
  interface Hint extends Key {name: string; hash?: string; mayKeepExisting?: boolean;}
  interface Target {kind: string; id?: Id; name?: string; bookId?: Id;}
  interface Finding {reason: string; target: Target; field?: string; fileName?: string; relatedId?: Id; sourceBook?:{id:Id;name:string} | null;}
  interface ImageSource {id?:Id;src?:Fields;owners:{target:Target;field:string;fileName?:string}[];}
  interface Library extends Fields {characters: Item[]; personas: Item[]; worldBooks: Item[]; assets: Item[]; stickerPacks: Item[]; dialogueTests: Item[];quickReplySets:Item[];regexScripts:Item[];
    groups: Item[]; chats: Item[]; graph:{nodes:Item[];edges:Item[]}; timeline:{notes:Item[];beats:Item[]}; themes:Item[];settings:Fields;}
  interface Snapshot {kind: string; id: Id; time: number; reason: string; label?: string; value: Item;}
  interface Draft {plan: {id: string; operations: {value: Item}[]};}
  interface Archive {id: Id; label?: string;}
  interface WorkState {creationSessions?: Item[]; drafts: Draft[]; versions: Snapshot[]; limits: Key[]; records: Archive[];
    chatPresetHistory?:TAChatPresetHistory.State;}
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
    TAStore:{collections:readonly string[];sameId:(a:unknown,b:unknown)=>boolean};
    TAWorkBackup:{missingVersions:(existing:Snapshot[],incoming:Snapshot[])=>Snapshot[]};
    TAJournal:{linkedChat(library: Library, id:Id, indexed:Map<string,Item>):Item|null};
    TAPortraitImage:{readable(data:string,fallback?:(image:Blob)=>Promise<boolean>,signal?:AbortSignal):Promise<boolean>};
  };
  const isId=(value:unknown):value is Id=>typeof value==='string'?value.trim()!=='':Number.isSafeInteger(value);
  const key=({kind,id}:Key)=>JSON.stringify([kind,String(id)]);
  const index=(rows:Item[])=>new Map(rows.map(row=>[String(row.id),row]));
  const fields=(v:unknown):v is Fields=>typeof v==='object' && v!==null && !Array.isArray(v);
  function target(kind:string,row:Item):Target {
    return {kind,id:row.id,name:row.name || row.scriptName || row.comment || row.title || row.label || '',
      ...(kind==='dialogueTests' && isId(row.bookId)?{bookId:row.bookId}:{})};
  }
  // Each owner keeps its own field address. A shared portrait is decoded once
  // for all its owners, and a single-work restore skips unrelated images.
  function imageReferences(saved:Library,scope?:Key[]){
    const selected=scope && new Set(scope.map(key));
    const sources=new Map<string,ImageSource>(),linkedPacks=new Set<string>();
    const assets=index(saved.assets);
    function add(where:Target,field:string,id:unknown){
      if(!isId(id) || (selected && !selected.has(key({kind:'assets',id})) &&
          !(where.id!=null && selected.has(key({kind:where.kind,id:where.id})))))return;
      const token=String(id),src=assets.get(token),source=sources.get(token) || {id:src?.id ?? id,src,owners:[]};
      source.owners.push({target:where,field});sources.set(token,source);
    }
    for(const kind of ['characters','personas','worldBooks','themes'] as const)for(const row of saved[kind]){
      const where=target(kind,row);
      if((kind==='characters' || kind==='worldBooks') && selected?.has(key({kind,id:row.id})) && isId(row.stickerPackId))
        linkedPacks.add(String(row.stickerPackId));
      if(kind==='worldBooks')add(where,'coverAssetId',row.coverAssetId);
      else if(kind==='themes')add(where,'backgroundAssetId',row.backgroundAssetId);
      else{
        add(where,'avatarAssetId',row.avatarAssetId);
        if(kind==='characters' && Array.isArray(row.expressionAssetIds)){
          row.expressionAssetIds.forEach((id,i)=>add(where,'expressionAssetIds['+i+']',id));
        }
      }
    }
    add({kind:'library'},'settings.chatBackgroundAssetId',saved.settings.chatBackgroundAssetId);
    // Visit embedded images once per pack even if several selected cards and
    // books share it. Keep a separate finding address for every sticker.
    const images=[...sources.values()];
    for(const pack of saved.stickerPacks){
      if(selected && !selected.has(key({kind:'stickerPacks',id:pack.id})) && !linkedPacks.has(String(pack.id)))continue;
      const where=target('stickerPacks',pack);
      if(Array.isArray(pack.stickers))pack.stickers.forEach((sticker:unknown,i)=>{
        const src=fields(sticker)?sticker:{};
        const fileName=typeof src.name==='string'?src.name:undefined;
        images.push({src,owners:[{target:where,field:'stickers['+i+']',fileName}]});
      });
    }
    return images;
  }
  async function readback(expected:Library,saved:Library,options:Options={},fallback?:(image:Blob)=>Promise<boolean>,signal?:AbortSignal){
    const sources=imageReferences(saved,options.scope),result=compare(expected,saved,options,sources);
    const decoded=new Map<string,boolean>();
    for(const {id,src,owners} of sources){
      signal?.throwIfAborted();
      if(!src)continue; // The ordinary reference check already reports a missing asset.
      const data=src.dataUrl;
      let reason:string;
      if(typeof data!=='string' || !data.trim())reason='imageEmpty';
      else{
        let usable=decoded.get(data);
        if(usable===undefined){
          usable=await app.TAPortraitImage.readable(data,fallback,signal);
          signal?.throwIfAborted();
          decoded.set(data,usable);
        }
        if(usable)continue;
        reason='imageUnreadable';
      }
      for(const owner of owners)result.attention.push({...owner,reason,...(id!=null?{relatedId:id}:{})});
    }
    return result;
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
  // Only fresh local reads have an index. The sidecar never becomes a field
  // of the portable state, its serialized backup, or the rehearsal report.
  type PresetIndex={summaries:TAChatPresetHistory.Summary[];ids:[string[],unknown][];pointers:[string[],unknown][]};
  const invalidIndexes=new WeakSet<WorkState>();
  function trackPresetIndex(state:WorkState,index:PresetIndex|null){
    if(!matchesPresetIndex(state,index))invalidIndexes.add(state);
  }
  function matchesPresetIndex(state:WorkState,index:PresetIndex|null){
    const rows=state.chatPresetHistory?.snapshots ?? [];
    if(!index || rows.length!==index.summaries.length || rows.length!==index.ids.length)return false;
    const ids=new Map(index.ids.map(([key,body])=>[key[1],body]));
    const pointers=new Map(index.pointers.map(([key,cursor])=>[key[1],cursor]));
    if(ids.size!==index.ids.length || pointers.size!==index.pointers.length)return false;
    // The portable state sorts oldest first. Each owner cursor must return
    // exactly the reverse order, including the tie break on the canonical ID.
    const owners=new Map<string,TAChatPresetHistory.Snapshot[]>();
    for(const row of rows){
      const id=String(row.presetId);
      if(!owners.has(id))owners.set(id,[]);
      owners.get(id)!.push(row);
    }
    for(const info of index.summaries){
      const owner=String(info.presetId),row=owners.get(owner)?.pop();
      if(!row || difference(TAChatPresetHistory.summary(row),info)!==null ||
          difference(info.bodyKey,ids.get(String(row.id)))!==null)return false;
      if(difference(TAChatPresetHistory.metaKey(info),pointers.get(owner))===null)pointers.delete(owner);
    }
    return pointers.size===0;
  }
  function compare(expected:Library,saved:Library,options:Options={},images=imageReferences(saved,options.scope)) {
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
    const books=index(saved.worldBooks),cards=index(saved.characters),packs=index(saved.stickerPacks);
    const involvedBooks=new Set<string>(),entries=new Map<string,Set<string>>();
    for(const source of images){
      if(source.src)links.images+=source.owners.length;
      else for(const owner of source.owners)attention.push({...owner,reason:'reference',relatedId:source.id});
    }
    function entryIndex(book:Item){
      const id=String(book.id);
      if(!entries.has(id))entries.set(id,new Set((book.entries as Item[]).map(entry=>String(entry.id))));
      return entries.get(id)!;
    }
    function reference(kind:string,row:Item,field:string,id:unknown,rows:Map<string,Item>,count:'books'|'packs'|'cases'){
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
        const id=kind==='characters'?TAEntryImpact.cardBook(row):row.worldBookId;
        reference(kind,row,kind==='characters'?'embeddedBookId':'worldBookId',id,books,'books');
      }else if(kind==='worldBooks'){
        involvedBooks.add(String(row.id));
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
    function absent(kind:string,row:Item,field:string,id:unknown,relatedKind:string,exists:boolean,reason:string){
      if(exists || (!includes(kind,row.id) && !(isId(id) && includes(relatedKind,id))))return;
      attention.push({reason,target:target(kind,row),field,...(isId(id)?{relatedId:id}:{})});
    }
    // A byte-for-byte match can still contain a binding to a different card
    // or to an identically numbered entry in another book. Check both ends.
    const {sameId}=app.TAStore,scripts=index(saved.regexScripts);
    const owners=new Map<string,Map<string,Fields>>();
    for(const book of saved.worldBooks){
      for(const [i,entry] of (book.entries as Item[]).entries()){
        const src=entry.workSource;
        if(!fields(src) || src.statusBar!==true)continue;
        const card=isId(src.characterId)?cards.get(String(src.characterId)):undefined;
        const bar=card?.statusBar;
        const linked=fields(bar) && bar.version===1 && sameId(src.bookId,book.id) &&
          sameId(bar.bookId,book.id) && sameId(bar.worldEntryId,entry.id);
        absent('worldBooks',book,'entries['+i+'].workSource.characterId',src.characterId,'characters',linked,'reference');
        if(!owners.has(String(book.id)))owners.set(String(book.id),new Map());
        owners.get(String(book.id))!.set(String(entry.id),src);
      }
    }
    for(const card of saved.characters){
      const bar=card.statusBar;
      if(!fields(bar) || bar.version!==1)continue;
      const {bookId,worldEntryId,scriptId}=bar;
      if(isId(bookId))absent('characters',card,'statusBar.bookId',bookId,'worldBooks',
        books.has(String(bookId)) && sameId(TAEntryImpact.cardBook(card),bookId),'reference');
      if(isId(worldEntryId) || bar.writeWorldEntry===true){
        const src=isId(bookId) && isId(worldEntryId)?owners.get(String(bookId))?.get(String(worldEntryId)):undefined;
        if(!src || !sameId(src.characterId,card.id) || !sameId(src.bookId,bookId)){
          if(includes('characters',card.id) || (isId(bookId) && includes('worldBooks',bookId)))
            attention.push({reason:'reference',target:target('characters',card),field:'statusBar.worldEntryId',
              ...(isId(worldEntryId)?{relatedId:worldEntryId}:{})});
        }
      }
      if(isId(scriptId)){
        const ext=fields(card.stMetadata)?card.stMetadata.extensions:null;
        const rows=fields(ext) && Array.isArray(ext.regex_scripts)?ext.regex_scripts:[];
        const count=rows.filter(row=>sameId(row?.id,scriptId)).length;
        absent('characters',card,'statusBar.scriptId',scriptId,'regexScripts',count===1 || (!count && scripts.has(String(scriptId))),'reference');
      }
    }
    for(const group of saved.groups){
      (group.members as Fields[]).forEach((member,i)=>{
        const id=member.characterId;
        absent('groups',group,'members['+i+'].characterId',id,'characters',isId(id) && cards.has(String(id)),'memberCharacter');
      });
    }
    const nodes=index(saved.graph.nodes),chats=index(saved.chats);
    for(const node of saved.graph.nodes)if(isId(node.characterId)){
      absent('graph.nodes',node,'characterId',node.characterId,'characters',cards.has(String(node.characterId)),'nodeCharacter');
    }
    for(const edge of saved.graph.edges)for(const field of ['from','to'] as const){
      const id=edge[field];
      absent('graph.edges',edge,field,id,'graph.nodes',isId(id) && nodes.has(String(id)),'edgeNode');
    }
    for(const part of ['notes','beats'] as const)for(const row of saved.timeline[part])if(isId(row.chatId)){
      absent('timeline.'+part,row,'chatId',row.chatId,'chats',!!app.TAJournal.linkedChat(saved,row.chatId,chats),'journalChat');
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
      if(state.creationSessions)collection('creationSessions',state.creationSessions,disk.creationSessions ?? [],r=>String(r.id),r=>({kind:'creationSessions',id:r.id,name:r.title}));
      collection('records',state.records,disk.records,r=>String(r.id),r=>({kind:'records',id:r.id,name:r.label}));
      collection('limits',state.limits,disk.limits,key,r=>({kind:r.kind,id:r.id}));
      if(invalidIndexes.has(disk))differences.push({reason:'changed',target:{kind:'chatPresetHistory'},field:'chatPresetHistoryMeta'});
      if(state.chatPresetHistory || disk.chatPresetHistory){
        collection('chatPresetHistory',state.chatPresetHistory?.snapshots ?? [],disk.chatPresetHistory?.snapshots ?? [],
          r=>String(r.id),r=>({kind:'chatPresetHistory',id:r.presetId,name:r.label}));
        collection('chatPresetHistoryLimits',state.chatPresetHistory?.limits ?? [],disk.chatPresetHistory?.limits ?? [],
          r=>String(r.presetId),r=>({kind:'chatPresetHistoryLimits',id:r.presetId}));
      }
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
  Object.assign(globalThis,{TARecoveryVerification:{compare,readback,trackPresetIndex}});
})();
