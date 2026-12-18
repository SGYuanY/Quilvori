// The gallery is an independent, disposable cache. Neither the library database
// nor the work-state backup contains a reference to these records.
const TAImageGallery=(()=>{
  type Output=ImagePrivate.Output;
  type Input=Partial<Output> & {dataUrl:string};
  type Draft=Output & {id:string;createdAt:string;pinned:boolean};
  type Bucket={owner:string;rows:Draft[]};
  type Pixels=Awaited<ReturnType<typeof ImagePrivate.raster>>;
  const {host,failure,safeError,identity,scope,current,owners}=ImagePrivate;
  const limits=Object.freeze({count:24,bytes:24*1024*1024});
  const database='quilvori-image-drafts',storeName='gallery';
  let memory:Bucket|undefined,pending:Promise<unknown>=Promise.resolve(),purge=false;
  let verified=new Map<string,Pixels>();
  function draft(value:Input,image:Pixels,id:string,createdAt:string,pinned:boolean,keys:string[]):Draft {
    const params=value.params || {prompt:''},seed=value.seed ?? params.seed ?? 0;
    if(!Number.isSafeInteger(seed) || seed<0 || seed>0xffffffff)throw failure('invalid-params');
    // Only the editable parameters survive. Discard credentials, references,
    // caller-supplied file names and unknown properties on both read and write.
    const safe=TAImageProviders.validateParams({...params,prompt:params.prompt || '-',references:[],seed});
    const model=ImagePrivate.publicText(value.model,keys).slice(0,512);
    const providerId=TAImageProviders.getProvider(value.providerId || '')?.id || '';
    return {...image,id,createdAt,name:'image-'+id+'.png',pinned,providerId,model,seed,
      params:ImagePrivate.parameters({...safe,prompt:params.prompt || ''},keys)};
  }
  async function checked(rows:Draft[],expected:string,added:Draft[]) {
    // Treat persisted bytes as untrusted on every page load. Subsequent reads
    // may reuse the same verified bytes, never an ID or length on its own.
    const result:Draft[]=[],next=new Map<string,Pixels>(),keys=TAImageClient.secrets();
    const fresh=new Map(added.map(item=>[item.id,ImagePrivate.decoded.get(item)]));
    for(const row of rows){
      if(scope()!==expected)throw failure('library-changed');
      try{
        const previous=verified.get(row.id) || fresh.get(row.id);
        const image=previous?.dataUrl===row.dataUrl?previous:await ImagePrivate.raster(row.dataUrl);
        const item=draft(row,image,row.id,row.createdAt,row.pinned===true,keys);
        next.set(row.id,image);owners.set(item,expected);ImagePrivate.decoded.set(item,image);
        result.push(item);
      }catch{/* A damaged draft cannot become a preview or prevent opening valid drafts. */}
    }
    if(scope()!==expected)throw failure('library-changed');
    verified=next;
    return result;
  }
  function candidates(bucket?:Bucket) {
    if(!Array.isArray(bucket?.rows))return [];
    const seen=new Set<string>();
    let bytes=0;
    return bucket.rows.slice(0,limits.count).filter(row=>{
      if(typeof row?.id!=='string' || !/^[a-f0-9-]{32,36}$/.test(row.id) || seen.has(row.id) ||
        typeof row.createdAt!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.createdAt) ||
        typeof row.dataUrl!=='string' || !row.dataUrl.startsWith('data:image/png;base64,iVBORw0KGgo') ||
        bytes+row.dataUrl.length>limits.bytes)return false;
      seen.add(row.id);bytes+=row.dataUrl.length;return true;
    });
  }
  function trim(rows:Draft[]) {
    // Count the base64 representation and metadata, not a caller's byte hint.
    const size=new TextEncoder(),costs=rows.map(row=>row.dataUrl.length+
      size.encode(JSON.stringify({...row,dataUrl:''})).length+1);
    let total=costs.reduce((sum,n)=>sum+n,2);
    for(let i=rows.length-1;i>=0 && (rows.length>limits.count || total>limits.bytes);i--){
      if(rows[i]!.pinned)continue;
      total-=costs[i]!;
      rows.splice(i,1);
    }
    if(rows.length>limits.count || total>limits.bytes)throw failure('gallery-limit');
  }
  function open(){
    return new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open(database,1);
      req.onupgradeneeded=()=>req.result.createObjectStore(storeName);
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  }
  // Read, evict and write in a single transaction so two windows cannot both
  // fill the same remaining capacity. A replacement clears the single bucket.
  async function update(owner:string,expected:string,mutation?:(rows:Draft[])=>void,clear=false) {
    await current(owner);
    function calculate(bucket?:Bucket):Bucket {
      if(scope()!==expected)throw failure('library-changed');
      const rows=clear || purge || bucket?.owner!==owner?[]:candidates(bucket);
      mutation?.(rows);
      return {owner,rows};
    }
    // Private browsing and static previews may lack IndexedDB. Never fall
    // back to the library, the text-model store, or an unbounded local key.
    if(!host.indexedDB || owner===''){
      memory=calculate(structuredClone(memory));
      purge=false;
      return structuredClone(memory.rows);
    }
    const db=await open();
    try{
      return await new Promise<Draft[]>((resolve,reject)=>{
        const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
        const req=store.get('current');
        let result:Bucket,error:unknown;
        req.onsuccess=()=>{
          try{
            const old:Bucket|undefined=req.result;
            result=calculate(old);
            if(!result.rows.length)store.delete('current');
            else if(mutation)store.put(result,'current');
          }catch(cause){error=cause;tx.abort();}
        };
        tx.oncomplete=()=>{purge=false;resolve(result.rows);};
        tx.onabort=()=>reject(error || tx.error);
      });
    }finally{db.close();}
  }
  function transact(expected:string,mutation?:(rows:Draft[])=>void,clear=false,added:Draft[]=[]) {
    const owner=identity();
    const job=pending.then(async()=>{
      try{
        if(!clear)await TAImageClient.ready;
        const operation=()=>update(owner,expected,mutation,clear);
        const rows=await (host.navigator?.locks?host.navigator.locks.request(database,operation):operation());
        await current(owner);
        if(scope()!==expected)throw failure('library-changed');
        return await checked(rows,expected,added);
      }catch(error){throw safeError(error,'gallery-storage');}
    });
    pending=job.catch(()=>{});
    return job;
  }
  const list=()=>transact(scope());
  async function add(input:Input|readonly Input[]) {
    const expected=scope(),drafts:Draft[]=[];
    await TAImageClient.ready;
    const keys=TAImageClient.secrets();
    const values:readonly Input[]=Array.isArray(input)?input:[input];
    if(!values.length || values.length>limits.count)throw failure('gallery-limit');
    for(const value of values){
      if(owners.has(value) && owners.get(value)!==expected)throw failure('library-changed');
      const previous=ImagePrivate.decoded.get(value);
      const image=previous?.dataUrl===value.dataUrl?previous:await ImagePrivate.raster(value.dataUrl);
      const item=draft(value,image,ImagePrivate.id(),new Date().toISOString(),false,keys);
      ImagePrivate.decoded.set(item,image);drafts.push(item);
    }
    const ids=new Set(drafts.map(row=>row.id));
    const rows=await transact(expected,rows=>{
      rows.unshift(...drafts);
      trim(rows);
      if(!rows.some(row=>ids.has(row.id)))throw failure('gallery-limit');
    },false,drafts);
    return rows.filter(row=>ids.has(row.id));
  }
  const remove=(id:string)=>transact(scope(),rows=>{
    const index=rows.findIndex(row=>row.id===id);
    if(index>=0)rows.splice(index,1);
  });
  const pin=(id:string,pinned:boolean)=>transact(scope(),rows=>{
    const row=rows.find(item=>item.id===id);
    if(row)row.pinned=pinned===true;
  });
  function clear(){
    ++ImagePrivate.epoch;
    verified.clear();
    for(const task of ImagePrivate.tasks)task.abort();
    return transact(scope(),undefined,true);
  }
  async function clearForLibrary() {
    purge=true;
    try{await clear();return true;}
    catch{purge=true;return false;} // The library commit succeeded. Retry purging on next access.
  }
  return {limits,list,add,remove,pin,clear,clearForLibrary};
})();
