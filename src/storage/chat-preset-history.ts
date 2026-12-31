// Portable preset history is separate from work snapshots. The latter have a
// closed set of owner kinds in older releases. Sync baselines never enter it.
namespace TAChatPresetHistory {
  type Id=TAChatPresets.Id;
  type Document=TAChatPresets.ChatPresetDocument;
  export type Snapshot={id:Id;presetId:Id;time:number;reason:string;label:string;value:Document};
  export type Limit={presetId:Id;keep:number};
  export type State={version:1;snapshots:Snapshot[];limits:Limit[]};
  export type Change={snapshots:Snapshot[];limit?:Limit;clear?:Id};
  export type Summary=Omit<Snapshot,'value'> & {bodyKey:['chatPresetHistory',string,Id];bytes:number};
  type Cursor=['chatPresetHistoryMeta',string,number,string];
  type Revision={identity?:string;seq:number;workRevision:string|number|null};
  type Query={size?:number;before?:Cursor|null;revision?:Revision};
  type Page={rows:Summary[];next:Cursor|null;revision:Revision;keep?:number};
  const app=globalThis as typeof globalThis & {
    TAStore?:{legacyIdentity():string;legacyRevision?():number|null};
    TALibraryDB?:{database():unknown;readChatPresetHistory():Promise<State>;
      updateChatPresetHistory(change:Change,revision?:Revision):Promise<void>;
      readChatPresetPage(id:Id,query:Query):Promise<Page>;
      readChatPresetSnapshot(summary:Summary,revision:Revision):Promise<Snapshot>;
      latestChatPresetSnapshot(id:Id):Promise<Snapshot|null>;
      checkChatPresetRevision(revision:Revision):Promise<void>};
    TAI18n?:{t(key:string):string};
  };
  const {isId,sameId}=TAChatPresets;
  export const empty=():State=>({version:1,snapshots:[],limits:[]});
  const exact=(row:unknown,keys:string[]):row is Record<string,unknown>=>!!row && typeof row==='object' &&
    !Array.isArray(row) && Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k));
  function invalid():never {
    const key='工作状态备份内容无效';
    throw Error((app.TAI18n?.t(key) ?? key)+' (chatPresetHistory)');
  }
  const timestamp=(t:unknown):t is number=>typeof t==='number' && Number.isSafeInteger(t) && t>=0;
  function validHeader(row:Record<string,unknown>){
    return isId(row.id) && isId(row.presetId) && timestamp(row.time) &&
      typeof row.reason==='string' && typeof row.label==='string' &&
      !TAChatPresets.hasSensitiveData([row.id,row.presetId,row.label,row.reason]);
  }
  export function validateSnapshot(row:unknown,stored=false):Snapshot {
    if(!exact(row,['id','presetId','time','reason','label','value']) || !validHeader(row))invalid();
    const value=stored?TAChatPresets.stripLegacyCloudFields(row.value):row.value;
    if(!TAChatPresets.valid(value) || !sameId(value.id,row.presetId))invalid();
    return {...row,value} as Snapshot;
  }
  export function validateLimit(row:unknown):Limit {
    if(!exact(row,['presetId','keep']) || !isId(row.presetId) || !timestamp(row.keep) ||
       !row.keep || TAChatPresets.hasSensitiveData(row.presetId))invalid();
    return row as Limit;
  }
  // UTF-8 size of compact, validated JSON. Count escaped strings in place so
  // a large script does not require both a JSON copy and an encoded buffer.
  function stringBytes(s:string){
    let bytes=2+s.length;
    if(!/["\\\x00-\x1f\u0080-\uffff]/.test(s))return bytes;
    for(let i=0;i<s.length;i++){
      const c=s.charCodeAt(i);
      if(c===34 || c===92)bytes++;
      else if(c<32)bytes+=c===8 || c===9 || c===10 || c===12 || c===13?1:5;
      else if(c>=0xd800 && c<=0xdfff){
        if((s.codePointAt(i) ?? c)>0xffff){i++;bytes+=2;}
        else bytes+=5;
      }else if(c>127)bytes+=c<2048?1:2;
    }
    return bytes;
  }
  export function jsonBytes(value:unknown):number{
    if(typeof value==='string')return stringBytes(value);
    if(!value || typeof value!=='object')return String(value).length;
    let size=2;
    if(Array.isArray(value)){
      for(const item of value)size+=jsonBytes(item)+1;
    }else{
      for(const key of Object.keys(value))size+=stringBytes(key)+jsonBytes((value as Record<string,unknown>)[key])+2;
    }
    return size>2?size-1:size;
  }
  export function summary({id,presetId,time,reason,label,value}:Snapshot):Summary{
    return {id,presetId,time,reason,label,bodyKey:['chatPresetHistory',String(presetId),id],
      bytes:jsonBytes(value)};
  }
  export function validateSummary(row:unknown):Summary{
    if(!exact(row,['id','presetId','time','reason','label','bodyKey','bytes']) || !validHeader(row) ||
        !timestamp(row.bytes) || !Array.isArray(row.bodyKey) || row.bodyKey.length!==3 ||
        row.bodyKey[0]!=='chatPresetHistory' || row.bodyKey[1]!==String(row.presetId) || row.bodyKey[2]!==row.id)invalid();
    return row as Summary;
  }
  export const metaKey=(row:Summary):Cursor=>['chatPresetHistoryMeta',String(row.presetId),row.time,String(row.id)];
  const chronological=(a:Pick<Snapshot,'time'|'id'>,b:Pick<Snapshot,'time'|'id'>)=>
    a.time-b.time || (String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0);
  export function normalize(input:unknown,{stored=false}={}):State {
    if(!exact(input,['version','snapshots','limits']) || input.version!==1 ||
       !Array.isArray(input.snapshots) || !Array.isArray(input.limits))invalid();
    const ids=new Set<string>(),limits=new Set<string>();
    const snapshots=input.snapshots.map(row=>validateSnapshot(row,stored));
    for(const row of snapshots){
      if(ids.has(String(row.id)))invalid();
      ids.add(String(row.id));
    }
    for(const row of input.limits){
      validateLimit(row);
      if(limits.has(String(row.presetId)))invalid();
      limits.add(String(row.presetId));
    }
    const state=structuredClone({...input,snapshots} as State);
    state.snapshots.sort(chronological);
    return state;
  }
  export function createSnapshot(value:Document,reason:string,label=value.name,time=Date.now()):Snapshot {
    const row={id:TAChatPresets.uid('snapshot'),presetId:value.id,time,reason,label,value};
    return normalize({...empty(),snapshots:[row]}).snapshots[0]!;
  }
  // Prune headers only. Commit order takes priority over clocks, including
  // several edits to the same owner within one transaction.
  export function excess<T extends Pick<Snapshot,'time'|'id'>>(rows:T[],keep:number,priority:Id[]){
    if(rows.length<=keep)return [];
    const rank=new Map(priority.map((id,i)=>[String(id),i+1]));
    return rows.slice().sort((a,b)=>(rank.get(String(b.id)) ?? 0)-(rank.get(String(a.id)) ?? 0) ||
      chronological(b,a)).slice(keep);
  }
  function retain(state:State,priority:Id[]){
    const dropped=new Set<string>(),groups=new Map<string,Snapshot[]>();
    for(const {presetId} of state.limits)groups.set(String(presetId),[]);
    for(const row of state.snapshots)groups.get(String(row.presetId))?.push(row);
    for(const {presetId,keep} of state.limits)
      for(const row of excess(groups.get(String(presetId))!,keep,priority))dropped.add(String(row.id));
    state.snapshots=state.snapshots.filter(r=>!dropped.has(String(r.id)));
    return state;
  }
  export function trim(input:State){return retain(normalize(input),[]);}
  // The value, not a device's snapshot ID or the ordering of extension keys,
  // identifies an already imported version.
  function stable(value:unknown):unknown {
    if(Array.isArray(value))return value.map(stable);
    if(!value || typeof value!=='object')return value;
    const row=value as Record<string,unknown>;
    return Object.fromEntries(Object.keys(row).sort().map(k=>[k,stable(row[k])]));
  }
  const signature=(v:Document)=>JSON.stringify(stable({...v,id:String(v.id)}));
  export function merge(local:State,incoming:State,presetIdMap?:ReadonlyMap<string,Id>):State {
    const result=normalize(local),source=normalize(incoming);
    const ids=new Set(result.snapshots.map(v=>String(v.id)));
    const seen=new Set(result.snapshots.map(v=>signature(v.value)));
    const limits=new Map(result.limits.map(row=>[String(row.presetId),row]));
    const owners=new Map([...result.limits,...result.snapshots].map(row=>[String(row.presetId),row.presetId]));
    const destination=(id:Id)=>presetIdMap?.get(String(id)) ?? owners.get(String(id)) ?? id;
    for(const row of source.snapshots){
      row.value.id=row.presetId=destination(row.presetId);
      const key=signature(row.value);
      if(seen.has(key))continue;
      seen.add(key);
      while(ids.has(String(row.id)))row.id=TAChatPresets.uid('snapshot');
      ids.add(String(row.id));result.snapshots.push(row);
    }
    for(const row of source.limits){
      row.presetId=destination(row.presetId);
      const key=String(row.presetId),old=limits.get(key);
      if(old)old.keep=Math.max(old.keep,row.keep);
      else{limits.set(key,row);result.limits.push(row);}
    }
    return trim(result);
  }
  function applyTo(next:State,change:Change,priority:Id[]){
    if(change.clear!==undefined){
      if(!isId(change.clear))invalid();
      next.snapshots=next.snapshots.filter(row=>!sameId(row.presetId,change.clear));
      next.limits=next.limits.filter(row=>!sameId(row.presetId,change.clear));
    }
    if(change.limit){
      next.limits=next.limits.filter(row=>!sameId(row.presetId,change.limit!.presetId));
      next.limits.push(structuredClone(validateLimit(change.limit)));
    }
    const ids=new Set(next.snapshots.map(r=>String(r.id)));
    for(const row of change.snapshots){
      if(ids.has(String(row.id)))invalid();
      ids.add(String(row.id));
      next.snapshots.push(structuredClone(validateSnapshot(row)));
    }
    next.snapshots.sort(chronological);
    return retain(next,priority.concat(change.snapshots.map(r=>r.id)));
  }
  export function apply(state:State,change:Change){return applyTo(normalize(state),change,[]);}

  let memory=empty(),owner:string|undefined,serial=0;
  const pointers=new Map<string,Id>(),headers=new Map<string,Summary>();
  function temporary(){
    if(app.indexedDB)invalid();
    const current=app.TAStore?.legacyIdentity();
    if(current!==owner){memory=empty();owner=current;headers.clear();pointers.clear();serial++;}
    return memory;
  }
  export async function read():Promise<State>{
    const db=app.TALibraryDB;
    return db?.database()?db.readChatPresetHistory():structuredClone(temporary());
  }
  function checkMemory(revision?:Revision){
    temporary();
    const seq=app.TAStore?.legacyRevision?app.TAStore.legacyRevision():0;
    if(seq===null || revision && (owner!==revision.identity || revision.seq!==seq || revision.workRevision!==serial))
      throw Object.assign(Error('chatPreset.stale'),{code:'library-revision'});
    return {identity:owner,seq,workRevision:serial};
  }
  export async function checkRevision(revision:Revision){
    const db=app.TALibraryDB;
    if(db?.database())return db.checkChatPresetRevision(revision);
    checkMemory(revision);
  }
  export function validateQuery(id:Id,query:Query={}){
    const {size=5,before,revision}=query;
    if(!isId(id) || !Number.isSafeInteger(size) || size<1 || size>100 || before!=null &&
        (!revision || !Array.isArray(before) || before.length!==4 || before[0]!=='chatPresetHistoryMeta' ||
          before[1]!==String(id) || !timestamp(before[2]) || typeof before[3]!=='string' || !isId(before[3])))invalid();
    return structuredClone({size,before,revision});
  }
  export async function page(id:Id,query:Query={}):Promise<Page>{
    const db=app.TALibraryDB;
    if(db?.database())return db.readChatPresetPage(id,query);
    const {size,before,revision}=validateQuery(id,query);
    const current=checkMemory(revision);
    const available=memory.snapshots.filter(row=>sameId(row.presetId,id) &&
      (!before || chronological(row,{time:before[2],id:before[3]})<0)).reverse();
    const rows=available.slice(0,size).map(r=>headers.get(String(r.id))!);
    return structuredClone({rows,keep:memory.limits.find(r=>sameId(r.presetId,id))?.keep,
      next:available.length>size?metaKey(rows[rows.length-1]!):null,revision:current});
  }
  export async function load(item:Summary,revision:Revision):Promise<Snapshot>{
    validateSummary(item);
    if(!revision)invalid();
    const db=app.TALibraryDB;
    if(db?.database())return db.readChatPresetSnapshot(item,revision);
    checkMemory(revision);
    const row=memory.snapshots.find(r=>r.id===item.id && sameId(r.presetId,item.presetId) && r.time===item.time);
    if(!row)invalid();
    return structuredClone(row);
  }
  export async function latest(id:Id):Promise<Snapshot|null>{
    if(!isId(id))invalid();
    const db=app.TALibraryDB;
    if(db?.database())return db.latestChatPresetSnapshot(id);
    checkMemory();
    const rows=memory.snapshots.filter(r=>sameId(r.presetId,id));
    return structuredClone(rows.find(r=>r.id===pointers.get(String(id))) ?? rows[rows.length-1] ?? null);
  }
  // The legacy store must reject a bad preimage before saving the manuscript.
  // Its existing rows are private validated copies, so only inspect incoming rows.
  export function checkAppend(snapshots:Snapshot[]){
    checkMemory();
    const ids=new Set<string>();
    for(const row of snapshots){
      const id=String(validateSnapshot(row).id);
      if(headers.has(id) || ids.has(id))invalid();
      ids.add(id);
    }
  }
  async function write(change:Change,revision?:Revision):Promise<void>{
    const db=app.TALibraryDB;
    if(db?.database())return db.updateChatPresetHistory(change,revision);
    checkMemory(revision);
    const next=applyTo({...memory,snapshots:memory.snapshots.slice()},change,Array.from(pointers.values()));
    const kept=new Set(next.snapshots.map(r=>String(r.id)));
    for(const key of headers.keys())if(!kept.has(key))headers.delete(key);
    if(change.clear!==undefined)pointers.delete(String(change.clear));
    for(const row of change.snapshots)if(kept.has(String(row.id))){
      headers.set(String(row.id),summary(row));pointers.set(String(row.presetId),row.id);
    }
    memory=next;serial++;
  }
  export const append=(snapshot:Snapshot)=>write({snapshots:[snapshot]});
  export const setLimit=(presetId:Id,keep:number,revision?:Revision)=>write({snapshots:[],limit:{presetId,keep}},revision);
  export const clear=(presetId:Id)=>write({snapshots:[],clear:presetId});
}
