// Session snapshots hold authoring state only. The live library remains the
// single source of truth for a manuscript after adoption.
(() => {
  type Id = string | number;
  type Kind = 'character' | 'world' | 'pair-refine';
  type Status = 'drafting' | 'draft_ready' | 'adopted';
  type Fields = Record<string,unknown>;
  type Work = Fields & {id:Id};
  type Library = {characters:Work[]; worldBooks:Work[]; regexScripts:Work[]};
  interface BoundWorks {
    characterId:Id|null;
    bookId:Id|null;
    statusId:Id|null;
    regexIds:Id[];
  }
  interface MemoryDigest {
    toneAndGenre:string;
    lockedFacts:string[];
    rejectedDirections:string[];
    acceptedSummary:string[];
    updatedAt:string;
  }
  interface CreationSession {
    id:string;
    libraryIdentity?:string;
    kind:Kind;
    firstCard?:FirstCardState;
    status:Status;
    title:string;
    pinned:boolean;
    brief:string;
    blueprint:Fields|null;
    writingSelections:Fields[];
    presetIds:Id[];
    modelProfileId:string;
    boundWorks:BoundWorks;
    drafts:Fields|unknown[];
    messages:(Fields|string)[];
    memoryDigest:MemoryDigest;
    createdAt:string;
    updatedAt:string;
    lastView?:'create'|'pair'|'first-card';
  }
  type Summary=Pick<CreationSession,'id'|'libraryIdentity'|'kind'|'status'|'title'|'brief'|'pinned'|'boundWorks'|'updatedAt'>;
  type Seed=Partial<Omit<CreationSession,'boundWorks'|'memoryDigest'|'id'>> &
    {id?:Id;boundWorks?:Partial<BoundWorks>;memoryDigest?:Partial<MemoryDigest>};
  type ListPatch=string[]|{add?:string[];remove?:string[]};
  type DigestPatch={toneAndGenre?:string;lockedFacts?:ListPatch;rejectedDirections?:ListPatch;acceptedSummary?:ListPatch};
  const app=globalThis as unknown as {
    TAStore:{
      uid(prefix:string):string;
      idKey(id:unknown):string|undefined;
      sameId(a:unknown,b:unknown):boolean;
      byId<T extends {id:Id}>(rows:T[]|undefined,id:unknown):T|null;
    };
    TALibraryDB:{
      identity?():string;
      database?():{transaction(table:string):{
        objectStore(table:string):{openCursor():{
          result:{value:CreationSession;continue():void}|null;onsuccess:()=>void;
        }};
        error?:Error;onabort:()=>void;oncomplete:()=>void;
      }}|null;
      listCreationSessions(options?:{summary?:false}):Promise<CreationSession[]>;
      listCreationSessions(options:{summary:true}):Promise<Summary[]>;
      getCreationSession(id:Id):Promise<CreationSession|null>;
      saveCreationSession(row:CreationSession,expected:string|null):Promise<CreationSession>;
      deleteCreationSession(id:Id,expected?:string):Promise<boolean>;
      clearArchivedCreationSessions():Promise<string[]>;
    };
    TAUI:{state:{lib:Library}};
    TAFirstCard:{
      normalize(value:unknown):FirstCardState;
      detach(state:FirstCardState,lostCard?:boolean):FirstCardState;
      verifyDraft(state:FirstCardState,plans:Fields[]):boolean;
    };
    TAWritingSourceSession?:{valid(list:unknown):boolean};
  };
  const store=()=>app.TAStore;
  const db=()=>app.TALibraryDB;
  const identity=()=>db()?.identity?.();
  const current=(session:Summary)=>session.libraryIdentity===undefined || session.libraryIdentity===identity();
  const object=(value:unknown):value is Fields=>!!value && typeof value==='object' && !Array.isArray(value);
  const text=(value:unknown):value is string=>typeof value==='string';
  const texts=(value:unknown):value is string[]=>Array.isArray(value) && value.every(text);
  const id=(value:unknown):value is Id=>store().idKey(value)!==undefined;
  const ids=(value:unknown):value is Id[]=>Array.isArray(value) && value.every(id) &&
    new Set(value.map(store().idKey)).size===value.length;
  const timestamp=(value:unknown):value is string=>text(value) && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
  function ensure(condition:unknown,key='创作会话格式无效。'):asserts condition {
    if(!condition)throw Object.assign(new Error(key),{code:'invalid-session'});
  }
  // Walk every field, including authored messages and nested plan metadata.
  // Only detached JSON goes to IndexedDB or into the portable backup.
  const image=/data\s*:\s*image\s*\/[^,]*?;\s*base64\s*,/i;
  function copy<T>(value:T):T{
    return JSON.parse(JSON.stringify(value,(key,item)=>{
      ensure(!image.test(key) && !(text(item) && image.test(item)),'创作会话只保存图片资源 ID，请移除内嵌图片。');
      ensure(!['__proto__','prototype','constructor'].includes(key));
      if(/^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|private[_-]?key|credentials)$/i.test(key))return;
      ensure(item==null || text(item) || typeof item==='boolean' || Number.isFinite(item) || Array.isArray(item) ||
        Object.prototype.toString.call(item)==='[object Object]');
      return item;
    }));
  }
  const nextTime=(old?:string)=>new Date(Math.max(Date.now(),old?Date.parse(old)+1:0)).toISOString();
  function emptyDigest(now:string):MemoryDigest{
    return {toneAndGenre:'',lockedFacts:[],rejectedDirections:[],acceptedSummary:[],updatedAt:now};
  }
  function digest(input:unknown):MemoryDigest{
    ensure(object(input));
    const {toneAndGenre,lockedFacts,rejectedDirections,acceptedSummary,updatedAt}=input;
    ensure(text(toneAndGenre) && texts(lockedFacts) && texts(rejectedDirections) && texts(acceptedSummary) && timestamp(updatedAt));
    return {toneAndGenre,lockedFacts,rejectedDirections,acceptedSummary,updatedAt};
  }
  function extractDigestPatch(current:MemoryDigest=emptyDigest(nextTime()),patch:DigestPatch={}):MemoryDigest{
    const result=digest(copy(current));
    if(patch.toneAndGenre!==undefined){
      ensure(text(patch.toneAndGenre));result.toneAndGenre=patch.toneAndGenre;
    }
    for(const key of ['lockedFacts','rejectedDirections','acceptedSummary'] as const){
      const op=patch[key];
      if(op===undefined)continue;
      if(texts(op))result[key]=[...op];
      else{
        ensure(object(op) && texts(op.add ?? []) && texts(op.remove ?? []));
        const removed=new Set(op.remove);
        result[key]=[...new Set([...result[key].filter(line=>!removed.has(line)),...op.add ?? []])];
      }
    }
    result.updatedAt=nextTime(result.updatedAt);
    return copy(result);
  }
  function normalize(input:unknown):CreationSession{
    ensure(object(input));
    const row=copy(input.status==='adopted'?{...input,drafts:[]}:input);
    const {libraryIdentity,kind,status,title,pinned,brief,blueprint,writingSelections,presetIds,modelProfileId,boundWorks,
      drafts,messages,createdAt,updatedAt,lastView}=row;
    const key=store().idKey(row.id);
    ensure((libraryIdentity===undefined || text(libraryIdentity) && !!libraryIdentity.trim()) &&
      key!==undefined && (kind==='character' || kind==='world' || kind==='pair-refine') &&
      (status==='drafting' || status==='draft_ready' || status==='adopted') &&
      text(title) && typeof pinned==='boolean' && text(brief) && (blueprint===null || object(blueprint)) &&
      Array.isArray(writingSelections) && writingSelections.every(object) &&
      (!app.TAWritingSourceSession || app.TAWritingSourceSession.valid(writingSelections)) &&
      ids(presetIds) && text(modelProfileId) && object(boundWorks) &&
      (object(drafts) || Array.isArray(drafts)) && Array.isArray(messages) && messages.every(m=>text(m) || object(m)) &&
      timestamp(createdAt) && timestamp(updatedAt));
    ensure(lastView===undefined || lastView==='create' || lastView==='pair' || lastView==='first-card');
    ensure(lastView!=='first-card' || row.firstCard!==undefined);
    ensure(lastView!=='create' || kind!=='pair-refine');
    const {characterId,bookId,statusId,regexIds}=boundWorks;
    ensure((characterId===null || id(characterId)) && (bookId===null || id(bookId)) &&
      (statusId===null || id(statusId)) && ids(regexIds));
    ensure(row.firstCard===undefined || kind==='character');
    const firstCard=row.firstCard===undefined?{}:{firstCard:app.TAFirstCard.normalize(row.firstCard)};
    return {id:key,...(libraryIdentity===undefined?{}:{libraryIdentity}),kind,status,title,pinned,brief,blueprint,writingSelections,presetIds,modelProfileId,
      ...firstCard,boundWorks:{characterId,bookId,statusId,regexIds},drafts,messages,memoryDigest:digest(row.memoryDigest),createdAt,updatedAt,
      ...(lastView===undefined?{}:{lastView})};
  }
  // Detached excerpts retain their authored text, but never resolve a new
  // document just because its numeric ID or edition happens to match.
  const fields=(list:unknown):Fields[]=>Array.isArray(list)?list.filter(object):[];
  function detachExcerpts(list:unknown,owner:string){
    const used=new Set<string>();
    for(const item of fields(list))if(id(item.id)){
      // Rotate the namespace on every replacement, without growing IDs on
      // successive restores. A genuine document can itself have this prefix.
      const key=String(item.id).replace(/^snapshot:library_[a-f0-9]{16}:/,'');
      let next='snapshot:'+owner+':'+key;
      while(used.has(next))next+='~';
      used.add(next);item.id=next;
    }
  }
  function detachInput(input:unknown,owner=identity() ?? ''){
    if(!object(input))return;
    const missing=new Set(Array.isArray(input.detachedReferences)?input.detachedReferences:[]);
    if(id(input.cardId))missing.add('card');
    if(id(input.bookId))missing.add('book');
    if(Array.isArray(input.castIds) && input.castIds.length)missing.add('cast');
    if(missing.size)input.detachedReferences=[...missing];
    if('cardId' in input)input.cardId='';
    if('bookId' in input)input.bookId='';
    if('castIds' in input)input.castIds=[];
    if('creationRefOptions' in input)input.creationRefOptions={bookId:'',mode:'auto',selectedIds:[]};
    detachExcerpts(input.writingSelections,owner);
  }
  function detachDraft(plan:unknown,owner=identity() ?? ''){
    if(!object(plan))return;
    detachInput(plan.creationInput,owner);
    const relay=object(plan.relay)?plan.relay.other:null;
    for(const version of [plan,relay]){
      if(!object(version))continue;
      if(object(version.writingReport))detachExcerpts(version.writingReport.writingSelections,owner);
      for(const op of fields(version.operations))if(object(op.value) && object(op.value.workSource)){
        for(const key of ['characterId','bookId','entryIds'])delete op.value.workSource[key];
      }
    }
  }
  function detachReview(form:Fields){
    for(const key of ['selection','editReferences','selectionSource','manualEdits','entries','writeScope','pairSelection','batch','batchOff'])
      delete form[key];
  }
  function retainedFirstCard(state:FirstCardState,form:CreationSession['drafts'],keptDrafts?:Fields[]){
    if(!state.delivery.generated || state.delivery.adopted || !object(form) || !id(form.creationBatchId))return false;
    // A supplied shelf (even an empty one) wins over any cached previews.
    const pair=(keptDrafts ?? fields(form.plans)).filter(p=>store().sameId(p.batchId,form.creationBatchId) &&
      (p.task==='create:character' || p.task==='create:world'));
    try{return app.TAFirstCard.verifyDraft(state,pair);}
    catch{return false;} // Preserve the history, but invalidate an incomplete or mismatched manuscript.
  }
  // Called on IndexedDB's detached copy. Advancing the token deterministically
  // also covers old rows first read after an earlier client replaced the library.
  function detach(session:CreationSession,owner:string,keepDrafts=false,keptDrafts?:Fields[]){
    session.libraryIdentity=owner;
    session.updatedAt=new Date(Date.parse(session.updatedAt)+1).toISOString();
    session.boundWorks={characterId:null,bookId:null,statusId:null,regexIds:[]};
    const form=session.drafts;
    if(object(form)){
      if(session.kind==='pair-refine')form.detachedTarget=true;
      const refs=object(form.creationReferences)?form.creationReferences:{};
      const input:Fields={...refs,castIds:form.creationCast,detachedReferences:form.detachedReferences};
      detachInput(input,owner);
      const missing=new Set(Array.isArray(input.detachedReferences)?input.detachedReferences:[]);
      if(session.presetIds?.length)missing.add('preset');
      if(missing.size)form.detachedReferences=[...missing];
      form.creationReferences={cardId:'',bookId:''};
      form.creationRefOptions={bookId:'',mode:'auto',selectedIds:[]};
      form.creationCast=[];
      detachReview(form);
      if(object(form.adaptive))for(const option of Object.values(form.adaptive)){
        if(!object(option))continue;
        delete option.fromId;
        if(!keepDrafts)delete option.progress;
      }
      if(!keepDrafts){
        // A full work-state restore installs an unrelated draft shelf.
        delete form.creationBatchId;delete form.writingDraftId;delete form.writingDraftRevision;
      }
      if(Array.isArray(form.plans))form.plans=fields(form.plans).filter(plan=>{
        if(!keepDrafts || !text(plan.task) || !plan.task.startsWith('create:'))return false;
        const operations=fields(plan.operations);
        if(operations.some(op=>op.applied))return false;
        detachDraft(plan,owner);
        return true;
      });
    }
    if(session.firstCard){
      const retained=keepDrafts && retainedFirstCard(session.firstCard,form,keptDrafts);
      session.firstCard=app.TAFirstCard.detach(session.firstCard,!retained);
    }
    for(const message of fields(session.messages)){
      if(message.kind==='pending'){detachReview(message);message.plans=[];}
      if(text(message.scope) && /^\["(?:character|world|pair-review)",/.test(message.scope))message.scope='detached';
    }
    session.presetIds=[];
    detachExcerpts(session.writingSelections,owner);
    const p=session.blueprint;
    if(object(p)){
      Object.assign(p,{owner,cardId:null,bookId:null});
      delete p.outlinePending;
      detachExcerpts(p.materials,owner);
      for(const row of fields(p.rows)){
        Object.assign(row,{sourceBookId:null,sourceEntryId:null,presetId:null,referenceId:null});
        if(row.state!=='done' && row.source!=='ai_write'){
          row.state='idle';row.error='找不到这行的来源，请重新选择。';
        }
      }
    }
    return session;
  }
  const fresh=new WeakSet<CreationSession>();
  function create(seed:Seed={}){
    const now=nextTime();
    const session=normalize({kind:'character',status:'drafting',title:'',pinned:false,brief:'',blueprint:null,
      writingSelections:[],presetIds:[],modelProfileId:'',drafts:[],messages:[],createdAt:now,updatedAt:now,
      libraryIdentity:identity(),...seed,id:seed.id ?? store().uid('session'),
      boundWorks:{characterId:null,bookId:null,statusId:null,regexIds:[],...seed.boundWorks},
      memoryDigest:{...emptyDigest(now),...seed.memoryDigest}});
    fresh.add(session);return session;
  }
  const recent=(a:Summary,b:Summary)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt);
  async function list(){return (await db().listCreationSessions()).sort(recent);}
  function otherBatchOwner(row:CreationSession & {localOwner?:string},batch:Id,sessionId:Id,owner?:string){
    return row.status!=='adopted' && row.kind!=='pair-refine' && !store().sameId(row.id,sessionId) &&
      (row.localOwner===undefined || row.localOwner===owner) && (row.libraryIdentity===undefined || row.libraryIdentity===owner) &&
      object(row.drafts) && store().sameId(row.drafts.creationBatchId,batch);
  }
  // Summaries omit drafts. Stop on the first other owner without retaining
  // the history of every session in memory.
  async function sharedBatch(batch:Id,sessionId:Id):Promise<boolean>{
    if(!id(batch))return false;
    const owner=identity(),database=db()?.database?.();
    const other=(row:CreationSession)=>otherBatchOwner(row,batch,sessionId,owner);
    if(!database?.transaction)return (await list()).some(other);
    return new Promise((resolve,reject)=>{
      const tx=database.transaction('creationSessions'),read=tx.objectStore('creationSessions').openCursor();
      let found=false;
      read.onsuccess=()=>{
        const cursor=read.result;
        if(!cursor)return;
        if(other(cursor.value))found=true;
        else cursor.continue();
      };
      tx.onabort=()=>reject(tx.error ?? Error('资料库已变化，请重新打开。'));
      tx.oncomplete=()=>owner===identity()?resolve(found):reject(Error('资料库已变化，请重新打开。'));
    });
  }
  async function summaries(){return (await db().listCreationSessions({summary:true})).sort(recent);}
  async function get(key:Id){return db().getCreationSession(key);}
  async function save(session:CreationSession,expectedUpdatedAt:string|null=fresh.has(session)?null:session.updatedAt){
    ensure(timestamp(session.updatedAt));
    const row={...session,updatedAt:nextTime(session.updatedAt)};
    // The DB normalizes at its write boundary as well as on backup import.
    const saved=await db().saveCreationSession(row,expectedUpdatedAt);
    fresh.delete(session);
    return saved;
  }
  async function remove(key:Id,expectedUpdatedAt?:string){return db().deleteCreationSession(key,expectedUpdatedAt);}
  async function clearArchived(){return db().clearArchivedCreationSessions();}
  // A collection of work links shares one cursor walk. Keep only the small
  // index during that read, never an in-memory cache of every manuscript.
  let pending:{owner?:string;rows:Promise<Summary[]>}|undefined;
  function sharedSummaries(){
    const owner=identity();
    if(!pending || pending.owner!==owner){
      const rows=summaries().finally(()=>{if(pending?.rows===rows)pending=undefined;});
      pending={owner,rows};
    }
    return pending.rows;
  }
  const binding=(kind:string)=>kind==='character' || kind==='characters'?'characterId':
    kind==='world' || kind==='worldBooks'?'bookId':null;
  async function linkFor(kind:string,workId:Id){
    const field=binding(kind);
    if(!field || !id(workId))return null;
    const owner=identity(),items=await sharedSummaries();
    if(owner!==identity())return null;
    const rows=items.filter(row=>current(row) && store().sameId(row.boundWorks[field],workId));
    const origins=rows.filter(row=>row.status==='adopted' && row.kind!=='pair-refine');
    const direct=origins.find(row=>row.kind===(field==='characterId'?'character':'world'));
    return (direct ?? origins[0] ?? rows[0])?.id ?? null;
  }
  async function findByWork(kind:string,workId:Id){
    const owner=identity(),field=binding(kind),key=await linkFor(kind,workId);
    if(key===null || !field || owner!==identity())return null;
    const row=await get(key);
    return row && owner===identity() && current(row) && store().sameId(row.boundWorks[field],workId)?row:null;
  }
  async function exportMemoryDigestFor(kind:string,workId:Id){
    const row=await findByWork(kind,workId);
    if(!row || !current(row))return null;
    const value=digest(row.memoryDigest);
    return value.toneAndGenre.trim() || value.lockedFacts.length || value.rejectedDirections.length || value.acceptedSummary.length
      ? copy(value) : null;
  }
  function currentWorks(session:CreationSession,library=app.TAUI.state.lib){
    if(!current(session))return {card:null,book:null,status:null,regex:[],writingSelections:[],memoryDigest:null};
    const {characterId,bookId,statusId,regexIds}=session.boundWorks;
    return {card:store().byId(library.characters,characterId),book:store().byId(library.worldBooks,bookId),
      status:store().byId(library.regexScripts,statusId),
      regex:regexIds.flatMap(key=>store().byId(library.regexScripts,key) ?? []),
      writingSelections:copy(session.writingSelections),memoryDigest:copy(session.memoryDigest)};
  }
  async function reopen(key:Id,library?:Library){
    const owner=identity(),session=await get(key);
    if(!session || owner!==identity() || !current(session))return null;
    if(session.blueprint)session.blueprint.owner=db().identity?.() ?? '';
    return {session,...currentWorks(session,library)};
  }
  Object.assign(globalThis,{TACreationSessions:{create,normalize,detach,detachDraft,nextTime,save,list,summaries,get,remove,clearArchived,
    currentWorks,reopen,linkFor,findByWork,exportMemoryDigestFor,extractDigestPatch,sharedBatch,otherBatchOwner}});
})();
