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
    kind:Kind;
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
  }
  type Summary=Pick<CreationSession,'id'|'kind'|'status'|'title'|'brief'|'pinned'|'boundWorks'|'updatedAt'>;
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
      listCreationSessions(options?:{summary?:false}):Promise<CreationSession[]>;
      listCreationSessions(options:{summary:true}):Promise<Summary[]>;
      getCreationSession(id:Id):Promise<CreationSession|null>;
      saveCreationSession(row:CreationSession,expected:string|null):Promise<CreationSession>;
      deleteCreationSession(id:Id,expected?:string):Promise<boolean>;
      clearArchivedCreationSessions():Promise<string[]>;
    };
    TAUI:{state:{lib:Library}};
    TAWritingSourceSession?:{valid(list:unknown):boolean};
  };
  const store=()=>app.TAStore;
  const db=()=>app.TALibraryDB;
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
    const {kind,status,title,pinned,brief,blueprint,writingSelections,presetIds,modelProfileId,boundWorks,
      drafts,messages,createdAt,updatedAt}=row;
    const key=store().idKey(row.id);
    ensure(key!==undefined && (kind==='character' || kind==='world' || kind==='pair-refine') &&
      (status==='drafting' || status==='draft_ready' || status==='adopted') &&
      text(title) && typeof pinned==='boolean' && text(brief) && (blueprint===null || object(blueprint)) &&
      Array.isArray(writingSelections) && writingSelections.every(object) &&
      (!app.TAWritingSourceSession || app.TAWritingSourceSession.valid(writingSelections)) &&
      ids(presetIds) && text(modelProfileId) && object(boundWorks) &&
      (object(drafts) || Array.isArray(drafts)) && Array.isArray(messages) && messages.every(m=>text(m) || object(m)) &&
      timestamp(createdAt) && timestamp(updatedAt));
    const {characterId,bookId,statusId,regexIds}=boundWorks;
    ensure((characterId===null || id(characterId)) && (bookId===null || id(bookId)) &&
      (statusId===null || id(statusId)) && ids(regexIds));
    return {id:key,kind,status,title,pinned,brief,blueprint,writingSelections,presetIds,modelProfileId,
      boundWorks:{characterId,bookId,statusId,regexIds},drafts,messages,memoryDigest:digest(row.memoryDigest),createdAt,updatedAt};
  }
  const fresh=new WeakSet<CreationSession>();
  function create(seed:Seed={}){
    const now=nextTime();
    const session=normalize({kind:'character',status:'drafting',title:'',pinned:false,brief:'',blueprint:null,
      writingSelections:[],presetIds:[],modelProfileId:'',drafts:[],messages:[],createdAt:now,updatedAt:now,
      ...seed,id:seed.id ?? store().uid('session'),
      boundWorks:{characterId:null,bookId:null,statusId:null,regexIds:[],...seed.boundWorks},
      memoryDigest:{...emptyDigest(now),...seed.memoryDigest}});
    fresh.add(session);return session;
  }
  const recent=(a:Summary,b:Summary)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt);
  async function list(){return (await db().listCreationSessions()).sort(recent);}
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
  let pending:Promise<Summary[]>|undefined;
  function sharedSummaries(){
    pending??=summaries().finally(()=>{pending=undefined;});
    return pending;
  }
  const binding=(kind:string)=>kind==='character' || kind==='characters'?'characterId':
    kind==='world' || kind==='worldBooks'?'bookId':null;
  async function linkFor(kind:string,workId:Id){
    const field=binding(kind);
    if(!field || !id(workId))return null;
    const rows=(await sharedSummaries()).filter(row=>store().sameId(row.boundWorks[field],workId));
    const origins=rows.filter(row=>row.status==='adopted' && row.kind!=='pair-refine');
    const direct=origins.find(row=>row.kind===(field==='characterId'?'character':'world'));
    return (direct ?? origins[0] ?? rows[0])?.id ?? null;
  }
  async function findByWork(kind:string,workId:Id){
    const field=binding(kind),key=await linkFor(kind,workId);
    if(key===null || !field)return null;
    const row=await get(key);
    return row && store().sameId(row.boundWorks[field],workId)?row:null;
  }
  async function exportMemoryDigestFor(kind:string,workId:Id){
    const row=await findByWork(kind,workId);
    if(!row)return null;
    const value=digest(row.memoryDigest);
    return value.toneAndGenre.trim() || value.lockedFacts.length || value.rejectedDirections.length || value.acceptedSummary.length
      ? copy(value) : null;
  }
  function currentWorks(session:CreationSession,library=app.TAUI.state.lib){
    const {characterId,bookId,statusId,regexIds}=session.boundWorks;
    return {card:store().byId(library.characters,characterId),book:store().byId(library.worldBooks,bookId),
      status:store().byId(library.regexScripts,statusId),
      regex:regexIds.flatMap(key=>store().byId(library.regexScripts,key) ?? []),
      writingSelections:copy(session.writingSelections),memoryDigest:copy(session.memoryDigest)};
  }
  async function reopen(key:Id,library?:Library){
    const session=await get(key);
    if(!session)return null;
    if(session.blueprint)session.blueprint.owner=db().identity?.() ?? '';
    return {session,...currentWorks(session,library)};
  }
  Object.assign(globalThis,{TACreationSessions:{create,normalize,save,list,summaries,get,remove,clearArchived,
    currentWorks,reopen,linkFor,findByWork,exportMemoryDigestFor,extractDigestPatch}});
})();
