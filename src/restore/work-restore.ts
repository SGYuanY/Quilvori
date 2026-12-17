// Plan a single-work restore from a library already validated by TAStore and TAWorkBackup.
// File access, dialogs, and the final atomic write belong to the backup page.
(() => {
  type Id = string | number;
  type Kind = 'characters' | 'worldBooks' | 'personas';
  type Attachment = 'worldBooks' | 'assets' | 'stickerPacks';
  type Bucket = Kind | Attachment | 'dialogueTests';
  type Fields = Record<string, unknown>;
  interface Row extends Fields {
    id: Id;
    name?: string;
    entries?: Entry[];
    expressionAssetIds?: Id[];
    source?: Fields | null;
  }
  interface Entry extends Fields {
    id: Id;
    comment?: string;
    content?: string;
    keys?: string[];
    secondaryKeys?: string[];
    workSource?: Fields;
  }
  interface ReplySource {bookId?: Id; entryIds?: Id[]; scope?: string}
  interface ReplySet {id?: Id; name?: string; workSource?: ReplySource}
  interface EntryReference {set: ReplySet | null; entryIds: Id[]}
  interface Library extends Fields {
    characters: Row[];
    personas: Row[];
    worldBooks: Row[];
    dialogueTests: Row[];
    assets: Row[];
    stickerPacks: Row[];
    regexScripts?: Row[];
    quickReplySets?: ReplySet[];
    graph?: {exportBookId?: Id};
  }
  interface Version {
    kind: Kind; id: Id; value: Row; time: number; reason: string; label: string;
    operationChanges?: {path: string; side?: 'file'; before?: unknown; after?: unknown}[];
  }
  interface Review {
    kind: Kind;
    file: Library;
    work: Row;
    current: Row | null;
    blocked: string;
    versions: Version[];
  }
  interface Dependency {
    key: string;
    bucket: Attachment | 'dialogueTests';
    id: Id;
    row: Row | null;
    role: string;
    book?: Row;
  }
  type LinkField = 'avatarAssetId' | 'coverAssetId' | 'expressionAssetIds' | 'embeddedBookId' | 'worldBookId' | 'sourceBook' | 'stickerPackId';
  interface WorkLink {field:LinkField; bucket:Attachment; id:Id; role:string;}
  interface MissingLink extends WorkLink {key:string; currentIds:Id[];}
  type LinkChoice = {mode:'keep'; ids:Id[]} | {mode:'unlink'} | {mode:'replace'; id:Id};
  interface Choices {
    mode: 'copy' | 'replace';
    dependencies: ReadonlySet<string>;
    snapshots: ReadonlySet<number>;
  }
  interface Context {
    reply?: ReplySource;
    reserved?: Partial<Record<Kind, Id[]>>;
  }
  const kinds: Kind[] = ['characters','worldBooks','personas'];
  const store=()=>(globalThis as unknown as {TAStore:{
    verify(data:Partial<Library>):Library;
    sameId(a:unknown,b:unknown):boolean;
    independentAvatarKey(rows:Row[],profile:unknown,id:Id):string;
    readdressPersona(row:Row,avatarKey:string):void;
  }}).TAStore;
  const copy = (globalThis as unknown as {structuredClone<T>(value: T): T}).structuredClone;
  const backup=()=>(globalThis as unknown as {TAWorkBackup:{
    remapStatus(work:Row,kind:Kind,resolve:(bucket:'characters'|'worldBooks'|'regexScripts',id:Id)=>Id|undefined,
      entryById:(bookId:Id,id:Id)=>Entry|undefined,privateId:(id:Id)=>Id):void;
  }}).TAWorkBackup;
  const isId = (value: unknown): value is Id => typeof value === 'string' ? !!value.trim() : Number.isSafeInteger(value);
  const find = (rows: Row[], id: unknown) => isId(id) ? rows.find(row => String(row.id) === String(id)) : undefined;
  const keyFor = (bucket: Bucket, id: Id) => JSON.stringify([bucket,String(id)]);
  const samePersona = (left:Row,right:Row) => left.profile===right.profile && left.avatarKey===right.avatarKey;
  function localWork(library:Library,kind:Kind,work:Row) {
    if(kind==='personas')return library.personas?.find(row=>samePersona(row,work)) ?? null;
    return find(library[kind],work.id) ?? null;
  }
  function equal(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const left = a as Fields, right = b as Fields, keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right,key) && equal(left[key],right[key]));
  }
  function search(library: Library, query = '', cachedText?: WeakMap<Row,string>) {
    const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const matches: {kind: Kind; id: Id; name: string}[] = [];
    for (const kind of kinds) for (const row of library[kind] || []) {
      if (terms.length) {
        let text = cachedText?.get(row);
        if (text === undefined) {
          const fields: unknown[] = [row.name,row.id,row.description,row.personality,row.scenario,row.creator,row.first_mes,
            row.mes_example,row.creator_notes,row.system_prompt,row.post_history_instructions,row.tags,row.alternate_greetings];
          if(kind==='personas')fields.push(row.title,row.profile,row.avatarKey,row.lorebook);
          for (const entry of row.entries || []) fields.push(entry.comment,entry.content,entry.keys,entry.secondaryKeys);
          text = fields.flat().filter(v => typeof v === 'string' || typeof v === 'number').join('\n').toLowerCase();
          cachedText?.set(row,text);
        }
        if (!terms.every(term => text.includes(term))) continue;
      }
      const name=row.name || String(row.id);
      matches.push({kind,id:row.id,name:kind==='personas'?[name,row.profile,row.avatarKey].join(' · '):name});
    }
    return matches;
  }
  function replacementIssue(live: Library, kind: Kind, work: Row, current: Row | null, reply?: ReplySource) {
    if (kind==='personas') return current && samePersona(current,work)?'':'restore.personaIdentity';
    if (!current) return 'restore.noLocal';
    if (work.id !== current.id) return 'restore.differentIds';
    if (kind !== 'worldBooks') return '';
    if (current.graphSource || current.id === 'book_sections' || live.graph?.exportBookId === current.id) return 'restore.managedBook';
    return entryReferenceChanges(live,current,work.entries || [],reply,true).length ? 'restore.linkedEntries' : '';
  }
  // A saved reply records the entries actually used. An in-progress selection lives in
  // the current window. Index the book only if one of those owners references an entry.
  function entryReferenceChanges(live: Pick<Library,'quickReplySets'>, current: Row, proposed: readonly Entry[],
                                 reply?: ReplySource, requireIntact=false): EntryReference[] {
    const changes:EntryReference[]=[];
    let before:Map<string,Entry> | undefined,after:Map<string,Entry> | undefined;
    function inspect(ref:ReplySource | undefined,set:ReplySet | null) {
      const ids=TAEntryImpact.replyEntries(ref,current.id);
      if(!ids?.length)return;
      before??=new Map((current.entries || []).map(entry=>[String(entry.id),entry]));
      after??=new Map(proposed.map(entry=>[String(entry.id),entry]));
      const affected=new Map<string,Id>();
      for(const id of ids){
        const key=String(id),local=before.get(key),next=after.get(key);
        // A new edit may repair a previously broken link. Complete backup replacement is stricter.
        if(local ? !next || local.id!==next.id || local.stUid!==next.stUid : requireIntact)affected.set(key,local?.id ?? id);
      }
      if(affected.size)changes.push({set,entryIds:[...affected.values()]});
    }
    for(const set of live.quickReplySets || [])inspect(set.workSource,set);
    if(reply?.scope!=='relevant')inspect(reply,null);
    return changes;
  }
  function workLinks(work: Row, kind: Kind, includeSource=false): WorkLink[] {
    const links: WorkLink[] = [];
    function add(field:LinkField, bucket:WorkLink['bucket'], value:unknown, role:string) {
      if(isId(value))links.push({field,bucket,id:value,role});
    }
    if(kind==='personas'){
      add('avatarAssetId','assets',work.avatarAssetId,'头像');
      add('worldBookId','worldBooks',work.worldBookId,'关联世界书');
      return links;
    }
    if(kind==='characters'){
      add('avatarAssetId','assets',work.avatarAssetId,'头像');
      for(const id of work.expressionAssetIds || [])add('expressionAssetIds','assets',id,'表情');
      const source=work.source?.embeddedBookId, attached=TAEntryImpact.cardBook(work);
      add('embeddedBookId','worldBooks',attached,'关联世界书');
      if(includeSource && isId(source) && (!isId(attached) || String(attached)!==String(source)))
        add('sourceBook','worldBooks',source,'来源世界书');
    }else add('coverAssetId','assets',work.coverAssetId,'世界书封面');
    add('stickerPackId','stickerPacks',work.stickerPackId,'表情包');
    return links;
  }
  // A local snapshot owns its text and attachment IDs, but not copies of the
  // attached books or images. Establish which links actually exist on this device.
  function snapshotReview(live: Library, kind: Kind, snapshot: Row, current: Row, reply?: ReplySource) {
    if(kind==='personas' && !samePersona(snapshot,current))return {missing:[],blocked:'restore.personaIdentity'};
    const blocked=kind==='worldBooks' && entryReferenceChanges(live,current,snapshot.entries || [],reply).length ? 'history.linkedEntries' : '';
    const lookup=new Map<WorkLink['bucket'],Map<string,Id>>();
    function stored(bucket:WorkLink['bucket'], id:Id) {
      let ids=lookup.get(bucket);
      if(!ids){
        ids=new Map(live[bucket].map(row=>[String(row.id),row.id]));
        lookup.set(bucket,ids);
      }
      return ids.get(String(id));
    }
    const missing:MissingLink[]=[],seen=new Set<string>();
    for(const link of workLinks(snapshot,kind,true)){
      const key=JSON.stringify([link.field,String(link.id)]);
      if(stored(link.bucket,link.id)===undefined && !seen.has(key)){
        missing.push({...link,key,currentIds:[]});
        seen.add(key);
      }
    }
    if(missing.length){
      const kept=new Map<LinkField,Set<Id>>();
      function keep(field:LinkField,bucket:WorkLink['bucket'],id:Id){
        const existing=stored(bucket,id);
        if(existing===undefined)return;
        const ids=kept.get(field);
        if(ids)ids.add(existing);
        else kept.set(field,new Set([existing]));
      }
      for(const link of workLinks(current,kind))keep(link.field,link.bucket,link.id);
      if(kind==='characters' && isId(current.source?.embeddedBookId))keep('sourceBook','worldBooks',current.source.embeddedBookId);
      const currentIds=new Map(Array.from(kept,([field,ids])=>[field,[...ids]]));
      for(const link of missing)link.currentIds=currentIds.get(link.field) || [];
    }
    return {missing,blocked};
  }
  function restoreSnapshot(live: Library, kind: Kind, snapshot: Row, current: Row,
                           choices: ReadonlyMap<string,LinkChoice> = new Map(), reply?: ReplySource) {
    const {missing,blocked}=snapshotReview(live,kind,snapshot,current,reply);
    if(blocked)throw new Error(blocked);
    if(missing.length!==choices.size)throw new Error('history.reviewLinks');
    const restored=copy(snapshot),expressions=new Map<string,Id[]>();
    for(const link of missing){
      const choice=choices.get(link.key);
      if(!choice)throw new Error('history.reviewLinks');
      let ids:Id[]=[];
      if(choice.mode==='keep'){
        if(!link.currentIds.length || !equal(choice.ids,link.currentIds))throw new Error('history.reviewLinks');
        ids=link.currentIds;
      }else if(choice.mode==='replace'){
        const item=find(live[link.bucket],choice.id);
        if(!item)throw new Error('history.reviewLinks');
        ids=[item.id];
      }else if(choice.mode!=='unlink')throw new Error('history.reviewLinks');
      if(link.field==='expressionAssetIds')expressions.set(String(link.id),ids);
      else if(link.field==='sourceBook'){
        if(restored.source){
          if(ids.length)restored.source.embeddedBookId=ids[0];
          else delete restored.source.embeddedBookId;
        }
      }else if(link.field==='embeddedBookId'){
        restored.embeddedBookId=ids[0] ?? '';
        if(isId(restored.source?.embeddedBookId) && String(restored.source.embeddedBookId)===String(link.id))
          delete restored.source.embeddedBookId;
      }else if(link.field==='worldBookId'){
        restored.worldBookId=ids[0] ?? null;
        restored.lorebook=ids.length ? find(live.worldBooks,ids[0])?.name || '' : '';
      }else restored[link.field]=ids[0] ?? null;
    }
    if(expressions.size){
      const seen=new Set<string>(),inserted=new Set<Id[]>(),resolved:Id[]=[];
      for(const id of restored.expressionAssetIds || []){
        const replacement=expressions.get(String(id));
        // Multiple missing slots can share the same set of current expressions.
        if(replacement && inserted.has(replacement))continue;
        if(replacement)inserted.add(replacement);
        for(const value of replacement ?? [id]){
          const key=String(value);
          if(!seen.has(key)){seen.add(key);resolved.push(value);}
        }
      }
      restored.expressionAssetIds=resolved;
    }
    if(kind==='characters' && restored.statusBar && missing.some(link=>link.field==='embeddedBookId')){
      const book=find(live.worldBooks,TAEntryImpact.cardBook(restored));
      backup().remapStatus(restored,kind,(bucket,id)=>bucket==='worldBooks'?book?.id:id,
        (_,id)=>book?.entries?.find(entry=>store().sameId(entry.id,id)),id=>id);
    }
    // Keep the historical record verbatim. Older cards omitted lists that the
    // editor needs as soon as it renders, before the next read from storage.
    return kind==='characters' ? store().verify({characters:[restored]}).characters[0]! : restored;
  }
  function review(live: Library, file: Library, state: {versions: Version[]} | null,
                  kind: Kind, id: Id, context: Context = {}): Review {
    if (!kinds.includes(kind)) throw new Error('资料库已变化，请重新打开。');
    const work = find(file[kind],id);
    if (!work) throw new Error('资料库已变化，请重新打开。');
    const current = localWork(live,kind,work);
    return {kind,file,work,current:copy(current),blocked:replacementIssue(live,kind,work,current,context.reply),
      versions:(state?.versions || []).filter(v => v.kind === kind && v.id === work.id && (kind!=='personas' || samePersona(v.value,work)))
        .sort((a,b) => a.time-b.time)};
  }
  function dependencies(plan: Review, selectedVersions: ReadonlySet<number>, selected?: ReadonlySet<string>): Dependency[] {
    const found = new Map<string, Dependency>();
    const books = new Map<string,Row>();
    function add(bucket: Attachment, value: unknown, role: string) {
      if (!isId(value)) return;
      const key = keyFor(bucket,value);
      if (found.has(key)) return;
      const row = find(plan.file[bucket],value) || null;
      found.set(key,{key,bucket,id:row?.id ?? value,row,role});
      if (row && bucket === 'worldBooks' && (!selected || selected.has(key))) inspect(row,'worldBooks');
    }
    function inspect(work: Row, kind: Kind) {
      if(kind==='worldBooks' && !books.has(String(work.id)))books.set(String(work.id),work);
      for(const link of workLinks(work,kind))add(link.bucket,link.id,link.role);
    }
    inspect(plan.work,plan.kind);
    plan.versions.forEach((v,i) => {if (selectedVersions.has(i)) inspect(v.value,plan.kind);});
    if(books.size)for(const row of plan.file.dialogueTests || []){
      if(!isId(row.bookId))continue;
      const book=books.get(String(row.bookId));
      if(!book)continue;
      const key=keyFor('dialogueTests',row.id);
      found.set(key,{key,bucket:'dialogueTests',id:row.id,row,book,role:'dialogue.cases'});
    }
    return [...found.values()];
  }
  // A backup can carry a different dialogue under a locally occupied ID.
  // Preserve both and recognize the imported edition if the user retries.
  function restoreCases(live: Row[], incoming: Row[], destinations: Map<string,Id>, freshId: () => Id): Row[] {
    if(!incoming.length)return [];
    const editions=new Map<string,Row[]>(), nextIndex=new Map<string,number>();
    const occupied=new Set(live.map(row=>String(row.id)));
    const incomingIds=new Set(incoming.map(row=>String(row.id)));
    const ownerKey=(bookId: Id, caseId: Id)=>JSON.stringify([String(bookId),String(caseId)]);
    function contents(row:Row) {
      const {id,bookId,backupCopyOf,backupCopyIndex,...fields}=row;
      return fields;
    }
    for(const row of live){
      if(isId(row.backupCopyOf)){
        const key=String(row.backupCopyOf),index=Number.isSafeInteger(row.backupCopyIndex)?Number(row.backupCopyIndex):1;
        nextIndex.set(key,Math.max(nextIndex.get(key) ?? 0,index));
      }
      if(!isId(row.bookId))continue;
      const origins=[row.id];
      if(isId(row.backupCopyOf) && !incomingIds.has(String(row.id)))origins.push(row.backupCopyOf);
      for(const origin of origins){
        const key=ownerKey(row.bookId,origin);
        const matches=editions.get(key);
        if(matches)matches.push(row);else editions.set(key,[row]);
      }
    }
    const additions:Row[]=[];
    for(const source of incoming){
      const owner=isId(source.bookId)?destinations.get(keyFor('worldBooks',source.bookId)):undefined;
      if(owner===undefined)throw new Error('资料库已变化，请重新打开。');
      const previous=editions.get(ownerKey(owner,source.id)),fields=contents(source);
      const match=previous?.find(row=>equal(contents(row),fields));
      if(match){destinations.set(keyFor('dialogueTests',source.id),match.id);continue;}
      const row:Row={...copy(source),bookId:owner};
      const sourceId=String(source.id);
      if(String(owner)!==String(source.bookId) || occupied.has(sourceId)){
        const index=(nextIndex.get(sourceId) ?? 0)+1;
        row.id=freshId();
        row.backupCopyOf=source.id;
        row.backupCopyIndex=index;
        nextIndex.set(sourceId,index);
      }
      additions.push(row);
      destinations.set(keyFor('dialogueTests',source.id),row.id);
    }
    return additions;
  }
  function materialize(live: Library, plan: Review, choices: Choices, uid: (prefix: string) => Id, context: Context = {}) {
    if (choices.mode !== 'replace' && choices.mode !== 'copy') throw new Error('存档结构无效');
    const replacing = choices.mode === 'replace';
    const current = localWork(live,plan.kind,plan.work);
    if (replacing && (!equal(current,plan.current) || replacementIssue(live,plan.kind,plan.work,current,context.reply))) {
      throw new Error('资料库已变化，请重新打开。');
    }
    const candidate: Library = {...live,characters:[...live.characters],worldBooks:[...live.worldBooks],personas:[...(live.personas || [])],
      assets:[...live.assets],stickerPacks:[...live.stickerPacks]};
    const used = new Map<Bucket,Set<string>>();
    function fresh(bucket: Bucket): Id {
      let keys = used.get(bucket);
      if (!keys) {
        keys = new Set([...(live[bucket] || []),...(plan.file[bucket] || [])].map(row => String(row.id)));
        if (bucket === 'characters' || bucket === 'worldBooks' || bucket==='personas') {
          for (const id of context.reserved?.[bucket] || []) keys.add(String(id));
        }
        used.set(bucket,keys);
      }
      let id: Id;
      do {id = uid(bucket);} while (keys.has(String(id)));
      keys.add(String(id));
      return id;
    }
    const refs = new Map<string,Id>();
    const remapped = (bucket: Bucket, id: unknown) => isId(id) ? refs.get(keyFor(bucket,id)) : undefined;
    function copyIndex(bucket: Kind, id: Id) {
      return candidate[bucket].reduce((highest,row) => isId(row.backupCopyOf) && String(row.backupCopyOf) === String(id)
        ? Math.max(highest,Number.isSafeInteger(row.backupCopyIndex) ? Number(row.backupCopyIndex) : 1) : highest,0)+1;
    }
    // Pack IDs are resolved before materializing books. Include the selected
    // historical card links, but never adopt another reader's rule in a shared book.
    const cards=plan.kind==='characters' ? [plan.work,...plan.versions.flatMap((v,index)=>
      choices.snapshots.has(index)?[v.value]:[])] : [];
    // A single-work import never includes the global script library. Assign
    // one private ID per original script across all selected card editions.
    const privateScripts=new Map<string,Id>();
    let occupied:Set<string>|undefined;
    function privateScript(source:Id):Id {
      const key=String(source),known=privateScripts.get(key);
      if(known!==undefined)return known;
      if(!occupied){
        occupied=new Set([...(live.regexScripts || []),...(plan.file.regexScripts || [])].map(script=>String(script.id)));
        for(const card of [...live.characters,...cards]){
          const scripts=(card.stMetadata as {extensions?:{regex_scripts?:Row[]}})?.extensions?.regex_scripts;
          if(Array.isArray(scripts))for(const script of scripts)if(isId(script?.id))occupied.add(String(script.id));
        }
      }
      let next:Id;
      do{next=uid('rx');}while(occupied.has(String(next)));
      occupied.add(String(next));privateScripts.set(key,next);
      return next;
    }
    function restoreStickerLinks(original: Row, work: Row) {
      const {sameId}=store();
      for(const entry of work.entries || []){
        const source=entry.workSource;
        if(!source || !sameId(source.bookId,original.id) || !isId(source.characterId))continue;
        const packId=remapped('stickerPacks',source.stickerPackId);
        if(packId===undefined)continue;
        const fromBook=sameId(original.stickerPackId,source.stickerPackId);
        if(plan.kind==='characters'){
          if(!sameId(source.characterId,plan.work.id) || !cards.some(card=>
              sameId(TAEntryImpact.cardBook(card),original.id) && (fromBook || sameId(card.stickerPackId,source.stickerPackId))))continue;
          source.characterId=id;
        }else if(plan.kind!=='worldBooks' || !fromBook)continue;
        source.bookId=work.id;
        source.stickerPackId=packId;
      }
    }
    function workRow(original: Row, kind: Kind, id: Id, identity: Fields, existing?: Row | null): Row {
      const work = copy(original);
      work.id = id;
      for (const field of ['creationSource','creationRecordKeys','creationPeerKeys','backupCopyOf','backupCopyIndex','restoredForCharacterId','restoredForPersonaId',
        'folderTextHash','folderPortraitHash','folderAvatarPending']) delete work[field];
      if(kind==='personas' && typeof identity.avatarKey==='string')store().readdressPersona(work,identity.avatarKey);
      Object.assign(work,identity);
      // On an in-place restore, declining a file attachment keeps the actual local link.
      // New copies and imported snapshots have no local attachments to inherit.
      function link(field: string, bucket: Bucket) {
        const mapped = remapped(bucket,original[field]);
        if (mapped !== undefined || !existing) work[field] = mapped ?? null;
        else if (Object.hasOwn(existing,field)) work[field] = copy(existing[field]);
        else delete work[field];
      }
      if(kind==='personas'){
        link('avatarAssetId','assets');
        if(isId(original.worldBookId)){
          link('worldBookId','worldBooks');
          const target=find(candidate.worldBooks,work.worldBookId);
          work.lorebook=target?.name ?? existing?.lorebook ?? '';
        }
        return work;
      }
      if (kind === 'characters') {
        link('avatarAssetId','assets');
        const added = (original.expressionAssetIds || []).flatMap(value => {
          const mapped = remapped('assets',value);
          return mapped === undefined ? [] : [mapped];
        });
        const originalExpressions = existing?.expressionAssetIds || [];
        const usedExpressions = new Set(originalExpressions.map(String));
        work.expressionAssetIds = [...originalExpressions,...added.filter(value => {
          if (usedExpressions.has(String(value))) return false;
          usedExpressions.add(String(value)); return true;
        })];
        const attached = TAEntryImpact.cardBook(work);
        const mappedBook = remapped('worldBooks',attached);
        work.embeddedBookId = mappedBook ?? null;
        if (work.source && Object.hasOwn(work.source,'embeddedBookId')) {
          const mapped = isId(attached) && String(attached) === String(work.source.embeddedBookId)
            ? remapped('worldBooks',attached) : undefined;
          if (mapped === undefined) delete work.source.embeddedBookId;
          else work.source.embeddedBookId = mapped;
        }
        if (existing && mappedBook === undefined) {
          if (Object.hasOwn(existing,'embeddedBookId')) work.embeddedBookId = existing.embeddedBookId;
          else delete work.embeddedBookId;
          if (existing.source && Object.hasOwn(existing.source,'embeddedBookId')) {
            if (work.source == null) work.source = {};
            if (typeof work.source === 'object') work.source.embeddedBookId = existing.source.embeddedBookId;
            else work.embeddedBookId ??= existing.source.embeddedBookId;
          }
        }
      } else {
        link('coverAssetId','assets');
        // A book imported without its graph must not take ownership of this device's graph.
        delete work.graphSource;
        for (const entry of work.entries || []) delete entry.graphSource;
        restoreStickerLinks(original,work);
      }
      link('stickerPackId','stickerPacks');
      if(work.statusBar || work.entries?.some(entry=>entry.workSource?.statusBar===true)){
        backup().remapStatus(work,kind,(bucket,source)=>{
          if(bucket==='regexScripts')return;
          if(bucket==='characters'){
            if(plan.kind==='characters')return remapped('characters',source);
            if(kind==='worldBooks' && plan.kind==='worldBooks' && replacing)return find(live.characters,source)?.id;
            return;
          }
          return remapped(bucket,source);
        },(bookId,entryId)=>find(candidate.worldBooks,bookId)?.entries?.find(entry=>store().sameId(entry.id,entryId)),privateScript);
      }
      return work;
    }
    const selected = dependencies(plan,choices.snapshots,choices.dependencies)
      .filter((dep): dep is Dependency & {row: Row} => !!dep.row && choices.dependencies.has(dep.key));
    const id = replacing && current ? current.id : fresh(plan.kind);
    refs.set(keyFor(plan.kind,plan.work.id),id);
    for (const {key,bucket,row} of selected) {
      if (bucket !== 'assets' && bucket !== 'stickerPacks') continue;
      // A repeat restore may already have a matching asset under a new ID because the original collided.
      const sameResource = (other: Row) => other.name === row.name && equal(other,{...row,id:other.id});
      const originalSlot = find(candidate[bucket],row.id);
      const existing = originalSlot && sameResource(originalSlot) ? originalSlot : candidate[bucket].find(sameResource);
      if (existing) {refs.set(key,existing.id); continue;}
      const id = fresh(bucket);
      refs.set(key,id);
      candidate[bucket].push({...copy(row),id});
    }
    for (const {key,bucket,row} of selected) {
      if (bucket !== 'worldBooks') continue;
      const owner=plan.kind==='personas'?'restoredForPersonaId':'restoredForCharacterId';
      const identity = {backupCopyOf:row.id,[owner]:id};
      // Another restored card owns its own companion. Reusing only an unchanged copy
      // made for this destination also keeps its imported historical links repeatable.
      const previous = replacing && live.worldBooks.find(book => store().sameId(book[owner],id) && store().sameId(book.backupCopyOf,row.id) &&
        equal(book,workRow(row,bucket,book.id,{...identity,backupCopyIndex:book.backupCopyIndex})));
      if (previous) {refs.set(key,previous.id); continue;}
      const bookId = fresh(bucket);
      refs.set(key,bookId);
      candidate.worldBooks.push(workRow(row,bucket,bookId,{...identity,backupCopyIndex:copyIndex(bucket,row.id)}));
    }
    const identity: Fields = {backupCopyOf:plan.work.id,backupCopyIndex:copyIndex(plan.kind,plan.work.id)};
    if (replacing && current) {
      delete identity.backupCopyOf;
      delete identity.backupCopyIndex;
      for (const key of ['creationSource','creationRecordKeys','creationPeerKeys','backupCopyOf','backupCopyIndex','restoredForCharacterId','restoredForPersonaId',
        'folderTextHash','folderPortraitHash','folderAvatarPending']) {
        if (Object.hasOwn(current,key)) identity[key] = copy(current[key]);
      }
    }
    if(plan.kind==='personas' && !replacing)identity.avatarKey=store().independentAvatarKey([...candidate.personas,plan.work],plan.work.profile,id);
    const work = workRow(plan.work,plan.kind,id,identity,replacing ? current : null);
    if (replacing) candidate[plan.kind][candidate[plan.kind].findIndex(row => row.id === id)] = work;
    else candidate[plan.kind].push(work);
    const cases=restoreCases(live.dialogueTests || [],selected.filter(dep=>dep.bucket==='dialogueTests').map(dep=>dep.row),refs,()=>fresh('dialogueTests'));
    if(cases.length)candidate.dialogueTests=[...(live.dialogueTests || []),...cases];
    const importSnapshots = plan.versions.flatMap((v,i) => choices.snapshots.has(i) ? [{
      entity:JSON.stringify([plan.kind,id]),kind:plan.kind,id,time:v.time,reason:v.reason,label:v.label,
      ...(v.operationChanges ? {operationChanges:copy(v.operationChanges)} : {}),
      value:workRow(v.value,plan.kind,id,identity),
    }] : []);
    const scope=[{kind:plan.kind as Bucket,sourceId:plan.work.id,id},...selected.map(dep=>({
      kind:dep.bucket,sourceId:dep.id,id:refs.get(dep.key)!,
    }))];
    return {candidate,work,scope,importSnapshots,addedCases:cases.length,previous:replacing ? current : null,changed:!replacing || !equal(current,work)};
  }
  Object.assign(globalThis,{TAWorkRestore:{search,review,dependencies,materialize,snapshotReview,restoreSnapshot,entryReferenceChanges}});
})();
