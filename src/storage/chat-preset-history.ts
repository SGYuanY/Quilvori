// Portable preset history is separate from work snapshots. The latter have a
// closed set of owner kinds in older releases. Sync baselines never enter it.
namespace TAChatPresetHistory {
  type Id=TAChatPresets.Id;
  type Document=TAChatPresets.ChatPresetDocument;
  export type Snapshot={id:Id;presetId:Id;time:number;reason:string;label:string;value:Document};
  export type Limit={presetId:Id;keep:number};
  export type State={version:1;snapshots:Snapshot[];limits:Limit[]};
  export type Change={snapshots:Snapshot[];limit?:Limit;clear?:Id};
  const app=globalThis as typeof globalThis & {
    TAStore?:{legacyIdentity():string};
    TALibraryDB?:{database():unknown;readChatPresetHistory():Promise<State>;
      updateChatPresetHistory(change:Change):Promise<State>};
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
  export function normalize(input:unknown,{stored=false}={}):State {
    if(!exact(input,['version','snapshots','limits']) || input.version!==1 ||
       !Array.isArray(input.snapshots) || !Array.isArray(input.limits))invalid();
    const ids=new Set<string>(),limits=new Set<string>();
    const snapshots=stored?input.snapshots.map(row=>exact(row,['id','presetId','time','reason','label','value'])
      ? {...row,value:TAChatPresets.stripLegacyCloudFields(row.value)}:row):input.snapshots;
    for(const row of snapshots){
      if(!exact(row,['id','presetId','time','reason','label','value']) || !isId(row.id) || ids.has(String(row.id)) ||
         !isId(row.presetId) || typeof row.time!=='number' || !Number.isSafeInteger(row.time) || row.time<0 ||
         typeof row.reason!=='string' || typeof row.label!=='string' ||
         !TAChatPresets.valid(row.value) || !sameId(row.value.id,row.presetId) ||
         TAChatPresets.hasSensitiveData([row.id,row.presetId,row.label,row.reason]))invalid();
      ids.add(String(row.id));
    }
    for(const row of input.limits){
      if(!exact(row,['presetId','keep']) || !isId(row.presetId) || limits.has(String(row.presetId)) ||
        typeof row.keep!=='number' || !Number.isSafeInteger(row.keep) || row.keep<1 ||
        TAChatPresets.hasSensitiveData(row.presetId))invalid();
      limits.add(String(row.presetId));
    }
    const state=structuredClone({...input,snapshots} as State);
    state.snapshots.sort((a,b)=>a.time-b.time || (String(a.id)<String(b.id)?-1:1));
    return state;
  }
  export function createSnapshot(value:Document,reason:string,label=value.name,time=Date.now()):Snapshot {
    const row={id:TAChatPresets.uid('snapshot'),presetId:value.id,time,reason,label,value};
    return normalize({...empty(),snapshots:[row]}).snapshots[0]!;
  }
  function retain(state:State){
    const keep=new Map(state.limits.map(row=>[String(row.presetId),row.keep]));
    state.snapshots=state.snapshots.reverse().filter(row=>{
      const key=String(row.presetId),remaining=keep.get(key);
      if(remaining===undefined)return true;
      keep.set(key,remaining-1);
      return remaining>0;
    }).reverse();
    return state;
  }
  export function trim(input:State){return retain(normalize(input));}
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
  export function apply(state:State,change:Change){
    const next=normalize(state);
    if(change.clear!==undefined){
      if(!isId(change.clear))invalid();
      next.snapshots=next.snapshots.filter(row=>!sameId(row.presetId,change.clear));
      next.limits=next.limits.filter(row=>!sameId(row.presetId,change.clear));
    }
    if(change.limit){
      next.limits=next.limits.filter(row=>!sameId(row.presetId,change.limit!.presetId));
      next.limits.push(change.limit);
    }
    next.snapshots.push(...change.snapshots);
    return trim(next);
  }

  let memory=empty(),owner:string|undefined;
  function temporary(){
    if(app.indexedDB)invalid();
    const current=app.TAStore?.legacyIdentity();
    if(current!==owner){memory=empty();owner=current;}
    return memory;
  }
  export async function read():Promise<State>{
    const db=app.TALibraryDB;
    return db?.database()?db.readChatPresetHistory():structuredClone(temporary());
  }
  async function write(change:Change):Promise<State>{
    const db=app.TALibraryDB;
    if(db?.database())return db.updateChatPresetHistory(change);
    memory=apply(temporary(),change);
    return structuredClone(memory);
  }
  export const append=(snapshot:Snapshot)=>write({snapshots:[snapshot]});
  export const setLimit=(presetId:Id,keep:number)=>write({snapshots:[],limit:{presetId,keep}});
  export const clear=(presetId:Id)=>write({snapshots:[],clear:presetId});
}
