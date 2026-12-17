// The directory groups references to the actual entries. Reordering never renumbers
// native UIDs or changes injection order, which is a separate, explicit patch.
(() => {
  type Id=string|number;
  type StickerSource={stickerPackId?:Id;characterId?:Id;bookId?:Id;stickerPaused?:boolean};
  type Entry={id:Id; comment?:string; keys?:string[]; enabled?:boolean; constant?:boolean;
    stUid?:Id;stSettings?:Record<string,unknown>;stExtensions?:Record<string,unknown>;workSource?:StickerSource;
    category?:string; position?:string; depth?:number; order?:number; content?:string};
  type Book={id:Id; entries:Entry[]};
  type Mode='position'|'category'|'ensemble';
  type Definition={id:string; label:string};
  type Definitions=readonly Definition[]|Record<string,string>;
  type Filter=string|((entry:Entry)=>boolean)|{query?:string; outer?:string};
  type Group=Definition & {count:number; enabledCount:number; constantCount:number; totalTokens:number; entries:Entry[]};
  type Patch=Partial<Pick<Entry,'enabled'|'constant'|'category'|'position'|'depth'>> & {orderBase?:number; orderStep?:number};
  const app=globalThis as typeof globalThis & {
    TAStore:{sameId(a:unknown,b:unknown):boolean; idKey(id:unknown):string|undefined};
    TAContext:{matchesEntry(entry:Entry,query?:string):boolean; entrySize(entry:Entry):{tokens:number}};
    TAFormats?:{POSITIONS:Definition[];entryNumbers(entries:readonly {stUid?:Id}[]):number[]};
  };
  const otherId='ensemble:other';
  const fail=(code='stale'):never=>{throw Object.assign(new Error('outline.'+code),{code});};
  function hint(entry:Entry) {
    const name=entry.comment?.trim() || '';
    const explicit=(/^【([^【】\r\n]+)】/.exec(name) || /^([^·\r\n]+)·/.exec(name))?.[1]?.trim();
    return {label:explicit || entry.keys?.[0]?.trim() || '',explicit:!!explicit};
  }
  function buildGroups(entries:readonly Entry[],mode:Mode,definitions:Definitions=[],filter:Filter=''):Group[]{
    const groups=new Map<string,Group>();
    function add(id:string,label:string) {
      let group=groups.get(id);
      if(!group){
        group={id,label,count:0,enabledCount:0,constantCount:0,totalTokens:0,entries:[]};
        groups.set(id,group);
      }
      return group;
    }
    const ensemble=mode==='ensemble', fallback=mode==='category'?'':'before_char';
    const labels=new Map<Entry,string>(), counts=new Map<string,number>(), titles=new Set<string>();
    let hasDefinitions=false;
    if(ensemble){
      // Decide which keywords are shared before filtering. A search result keeps
      // its group even when the other members are on another page or hidden.
      for(const entry of entries){
        const {label,explicit}=hint(entry);
        labels.set(entry,label);
        if(explicit)titles.add(label);
        if(label)counts.set(label,(counts.get(label) || 0)+1);
      }
    }else{
      const defs=Array.isArray(definitions)?definitions:Object.entries(definitions).map(([id,label])=>({id,label}));
      hasDefinitions=defs.length>0;
      for(const def of defs)add(def.id,def.label);
    }
    const query=typeof filter==='string'?filter:typeof filter==='object'?filter?.query:undefined;
    const outer=typeof filter==='object'?filter?.outer:undefined;
    for(const entry of entries){
      if(typeof filter==='function' && !filter(entry))continue;
      if((query && !app.TAContext.matchesEntry(entry,query)) || (outer && !app.TAContext.matchesEntry(entry,outer)))continue;
      let group:Group;
      if(ensemble){
        const label=labels.get(entry)!;
        group=titles.has(label) || (counts.get(label) || 0)>1 ? add('group:'+label,label) : add(otherId,'其他');
      }else{
        const key=entry[mode] ?? fallback;
        group=groups.get(key) || (hasDefinitions && groups.get(fallback)) || add(key,key || '未分类');
      }
      group.entries.push(entry);
      group.count++;
      if(entry.enabled!==false){
        group.enabledCount++;
        if(entry.constant)group.constantCount++;
      }
      group.totalTokens+=app.TAContext.entrySize(entry).tokens;
    }
    const other=groups.get(otherId);
    if(other){groups.delete(otherId);groups.set(otherId,other);}
    return [...groups.values()].filter(group=>group.count);
  }
  // Preserve the directory's 50-entry pages and full-group counts. A group checkbox
  // operates on all filtered members even when its rows span more than one page.
  function page(groups:Group[],requested=0,reveal?:Id) {
    const size=50;
    let count=0, selected=-1;
    for(const group of groups){
      if(reveal!=null){
        const i=group.entries.findIndex(e=>app.TAStore.sameId(e.id,reveal));
        if(i>=0)selected=count+i;
      }
      count+=group.count;
    }
    const pages=Math.max(1,Math.ceil(count/size));
    const page=selected>=0?Math.floor(selected/size):Math.min(pages-1,Math.max(0,requested));
    const start=page*size,end=Math.min(count,start+size), visible:{group:Group; from:number; to:number}[]=[];
    let offset=0;
    for(const group of groups){
      if(offset<end && offset+group.count>start)visible.push({group,from:Math.max(0,start-offset),to:Math.min(group.count,end-offset)});
      offset+=group.count;
    }
    return {page,pages,start,end,count,groups:visible};
  }
  // The bare directory operation preserves entry references. The book-level
  // transaction below assigns implicit UIDs before moving either neighbour.
  function reorderEntry<T extends Entry>(entries:readonly T[],entryId:Id,targetIndex:number):T[] {
    const copy=entries.slice(), from=copy.findIndex(entry=>app.TAStore.sameId(entry.id,entryId));
    if(from<0)return copy;
    if(!Number.isSafeInteger(targetIndex))fail('invalid');
    const to=Math.min(copy.length-1,Math.max(0,targetIndex));
    if(from===to)return copy;
    copy.splice(to,0,copy.splice(from,1)[0]!);
    return copy.map((entry,index)=>{
      // Absent hints already export as the current index. Only override the
      // explicit native values that would otherwise shadow those defaults.
      const settings=entry.stSettings,extensions=entry.stExtensions;
      const standalone=settings && Object.hasOwn(settings,'displayIndex') && settings.displayIndex!==index;
      const embedded=extensions && Object.hasOwn(extensions,'display_index') && extensions.display_index!==index;
      if(!standalone && !embedded)return entry;
      return {...entry,...(standalone && {stSettings:{...settings,displayIndex:index}}),
        ...(embedded && {stExtensions:{...extensions,display_index:index}})};
    });
  }
  function reorderBook<T extends Book>(book:T,entryId:Id,targetIndex:number,reserved:Iterable<Id>=[]){
    const from=book.entries.findIndex(row=>app.TAStore.sameId(row.id,entryId));
    if(from<0 || !Number.isSafeInteger(targetIndex) || targetIndex<0 || targetIndex>=book.entries.length)fail();
    if(from===targetIndex)return {nextBook:book,changedCount:0};
    const numbers=app.TAFormats!.entryNumbers([...book.entries,...Array.from(reserved,stUid=>({stUid}))]);
    const assigned=book.entries.map((row,i)=>row.stUid==null?{...row,stUid:numbers[i]!}:row);
    return {nextBook:{...book,entries:reorderEntry(assigned,entryId,targetIndex)},changedCount:1};
  }
  // A manual choice supersedes the sprite-mode auto-pause, even if the
  // selected entry was already off. Keep unrelated provenance untouched.
  function manualEnabled(entry:Entry,enabled:boolean,bookId:Id,direct=false):Partial<Entry>{
    const source=entry.workSource,edits:Partial<Entry>=entry.enabled===enabled?{}:{enabled};
    // Orphaned metadata on an enabled legacy row is not proof of a pause.
    // A direct toggle can clear it, as can re-enabling a paused legacy row.
    if(source?.stickerPaused===true && app.TAStore.idKey(source.stickerPackId)!==undefined &&
        (direct || (entry.enabled===false && enabled) || app.TAStore.sameId(source.bookId,bookId))){
      edits.workSource={...source};
      delete edits.workSource.stickerPaused;
    }
    return edits;
  }
  function applyBatch<T extends Book>(book:T,entryIds:Iterable<Id>,patch:Patch) {
    const selected=new Set(Array.from(entryIds,key=>app.TAStore.idKey(key) ?? fail()));
    if(!patch || typeof patch!=='object' ||
      (patch.enabled!==undefined && typeof patch.enabled!=='boolean') ||
      (patch.constant!==undefined && typeof patch.constant!=='boolean') ||
      (patch.category!==undefined && typeof patch.category!=='string') ||
      (patch.position!==undefined && (typeof patch.position!=='string' || !patch.position ||
        (app.TAFormats && !app.TAFormats.POSITIONS.some(p=>p.id===patch.position)))) ||
      (patch.depth!==undefined && (!Number.isSafeInteger(patch.depth) || patch.depth<0)) ||
      (patch.orderBase!==undefined && !Number.isSafeInteger(patch.orderBase)) ||
      (patch.orderStep!==undefined && (!Number.isSafeInteger(patch.orderStep) || patch.orderStep<1)))fail('invalid');
    let changedCount=0, rank=0, base=patch.orderBase;
    const entries=book.entries.map(entry=>{
      if(!selected.delete(String(entry.id)))return entry;
      const edits:Partial<Entry>=patch.enabled===undefined?{}:manualEnabled(entry,patch.enabled,book.id);
      for(const key of ['constant','category','position','depth'] as const){
        if(patch[key]!==undefined && patch[key]!==entry[key])Object.assign(edits,{[key]:patch[key]});
      }
      if(base!==undefined || patch.orderStep!==undefined){
        base??=entry.order ?? 100;
        const order=base+rank++*(patch.orderStep ?? 1);
        if(!Number.isSafeInteger(order))fail('invalid');
        if(order!==entry.order)edits.order=order;
      }
      if(!Object.keys(edits).length)return entry;
      changedCount++;
      return {...entry,...edits};
    });
    if(selected.size)fail();
    return {nextBook:{...book,entries},changedCount};
  }
  Object.assign(globalThis,{TALoreOutline:{buildGroups,reorderEntry,reorderBook,manualEnabled,applyBatch,page,otherId}});
})();
