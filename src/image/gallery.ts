// The gallery is an independent, disposable cache. Neither the library database
// nor the work-state backup contains a reference to these records.
const TAImageGallery=(()=>{
  type Output=ImagePrivate.Output;
  type Input=Partial<Output> & {dataUrl:string};
  type Draft=Output & {id:string;createdAt:string;pinned:boolean};
  type Bucket={owner:string;rows:Draft[]};
  type Pixels=Awaited<ReturnType<typeof ImagePrivate.raster>>;
  const {host,failure,safeError,identity,galleryScope:scope,assertLibrary,owners}=ImagePrivate;
  const limits=Object.freeze({count:24,bytes:24*1024*1024});
  const database='quilvori-image-drafts',storeName='gallery';
  let memory:Bucket|undefined,pending:Promise<unknown>=Promise.resolve(),lastOwner:string|undefined;
  const retire=new Set<string>(),draftScopes=new WeakMap<object,string>();
  let verified=new Map<string,Pixels>();
  function draft(value:Input,image:Pixels,id:string,createdAt:string,pinned:boolean,keys:string[]):Draft {
    const params=value.params || {prompt:''};
    // Old numeric seeds stay available for editing but have no provenance.
    // A batch's starting seed in params is not evidence for another frame.
    const seed=value.seed ?? (value.seedSource===undefined?params.seed:undefined);
    if(seed!==undefined && !TAImageAdapters.validSeed(seed))throw failure('invalid-params');
    const seedSource=seed!==undefined && (value.seedSource==='actual' || value.seedSource==='requested')?
      value.seedSource:'unknown';
    const requested=params.seed ?? (seedSource==='requested'?seed:undefined);
    if(requested!==undefined && !TAImageAdapters.validSeed(requested))throw failure('invalid-params');
    // Only the editable parameters survive. Discard credentials, references,
    // caller-supplied file names and unknown properties on both read and write.
    const safe=TAImageProviders.validateParams({...params,prompt:params.prompt || '-',references:[],seed:requested ?? 0});
    const model=ImagePrivate.publicText(value.model,keys).slice(0,512);
    const providerId=TAImageProviders.getProvider(value.providerId || '')?.id || '';
    return {...image,id,createdAt,name:'image-'+id+'.png',pinned,providerId,model,seedSource,
      ...(seed===undefined?{}:{seed}),params:ImagePrivate.parameters({...safe,prompt:params.prompt || '',seed:requested},keys)};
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
        next.set(row.id,image);owners.set(item,ImagePrivate.scope());draftScopes.set(item,expected);
        ImagePrivate.decoded.set(item,image);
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
  // IndexedDB serializes these read/write transactions across all windows.
  // Undefined leaves the bucket untouched, null deletes the exact bucket read.
  async function update(owner:string,calculate:(bucket?:Bucket)=>Bucket|null|undefined,cleanup=false) {
    if(!host.indexedDB || owner===''){
      if(!cleanup)await assertLibrary(owner);
      const result=calculate(structuredClone(memory));
      if(result!==undefined)memory=result ?? undefined;
      return structuredClone(result?.rows ?? []);
    }
    const db=await open();
    try{
      if(!cleanup)await assertLibrary(owner);
      return await new Promise<Draft[]>((resolve,reject)=>{
        const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
        const req=store.get('current');
        let result:Bucket|null|undefined,error:unknown;
        req.onsuccess=()=>{
          try{
            result=calculate(req.result);
            if(result===null)store.delete('current');
            else if(result && result!==req.result)store.put(result,'current');
          }catch(cause){error=cause;try{tx.abort();}catch{/* Already aborted by storage. */}}
        };
        tx.oncomplete=()=>resolve(result?.rows ?? []);
        tx.onabort=()=>reject(error || tx.error || failure('gallery-storage'));
      });
    }finally{db.close();}
  }
  function transact(expected:string,mutation?:(rows:Draft[])=>void,clear=false,added:Draft[]=[]) {
    const owner=identity();
    const job=pending.then(async()=>{
      try{
        if(!clear)await Promise.all([TAImageClient.ready,host.NIJANModel?.ready]);
        const retry=new Set(retire);
        let other:string|undefined;
        const apply=(bucket?:Bucket)=>{
          if(scope()!==expected)throw failure('library-changed');
          const same=bucket?.owner===owner,retired=!!bucket && retry.has(bucket.owner);
          if(!mutation){
            if(retired || (clear && same))return null;
            return same?bucket:undefined;
          }
          // The head and the gallery live in separate databases. If a write
          // encounters an unfamiliar bucket, release this transaction first,
          // verify the library again, then replace only the owner just seen.
          if(added.length && bucket && !same && !retired){
            if(typeof bucket.owner!=='string')throw failure('gallery-storage');
            if(other===undefined){other=bucket.owner;return undefined;}
            if(other!==bucket.owner)throw failure('library-changed');
          }
          const next=same && !retired?candidates(bucket):[];
          mutation(next);
          return next.length?{owner,rows:next}:same || retired?null:undefined;
        };
        let rows=await update(owner,apply);
        if(other!==undefined)rows=await update(owner,apply);
        for(const old of retry)retire.delete(old);
        await assertLibrary(owner);
        if(scope()!==expected)throw failure('library-changed');
        if(rows.length)lastOwner=owner;
        return await checked(candidates({owner,rows}),expected,added);
      }catch(error){throw safeError(error,'gallery-storage');}
    });
    pending=job.catch(()=>{});
    return job;
  }
  const list=()=>transact(scope());
  async function add(input:Input|readonly Input[],credentials?:Partial<ImagePrivate.Config>) {
    const expected=scope(),drafts:Draft[]=[];
    await Promise.all([TAImageClient.ready,host.NIJANModel?.ready]);
    const keys=TAImageClient.secrets(credentials);
    const values:readonly Input[]=Array.isArray(input)?input:[input];
    if(!values.length || values.length>limits.count)throw failure('gallery-limit');
    TAImageClient.assertResults(values);
    for(const value of values){
      if(draftScopes.has(value) && draftScopes.get(value)!==expected)throw failure('library-changed');
      const previous=ImagePrivate.decoded.get(value);
      const image=previous?.dataUrl===value.dataUrl?previous:await ImagePrivate.raster(value.dataUrl);
      const item=draft(value,image,ImagePrivate.id(),new Date().toISOString(),false,keys);
      ImagePrivate.decoded.set(item,image);drafts.push(item);
    }
    const ids=new Set(drafts.map(row=>row.id));
    const rows=await transact(expected,rows=>{
      TAImageClient.assertResults(values);
      const latest=TAImageClient.secrets(credentials);
      rows.unshift(...drafts.map(row=>draft(row,ImagePrivate.decoded.get(row)!,row.id,row.createdAt,false,latest)));
      trim(rows);
      if(!rows.some(row=>ids.has(row.id)))throw failure('gallery-limit');
    },false,drafts);
    return rows.filter(row=>ids.has(row.id));
  }
  const remove=(id:string,expected?:Draft)=>transact(scope(),rows=>{
    const index=rows.findIndex(row=>row.id===id);
    const row=rows[index];
    if(expected?(!row || row.id!==expected.id || row.dataUrl!==expected.dataUrl ||
       row.createdAt!==expected.createdAt || (row.pinned===true)!==expected.pinned):row?.pinned)
      throw failure('gallery-changed');
    if(index>=0)rows.splice(index,1);
  });
  const pin=(id:string,pinned:boolean)=>transact(scope(),rows=>{
    const row=rows.find(item=>item.id===id);
    if(row)row.pinned=pinned===true;
  });
  function clear(){
    ImagePrivate.invalidate(false);
    verified.clear();
    return transact(scope(),undefined,true);
  }
  async function clearForLibrary(oldOwner=lastOwner) {
    ImagePrivate.invalidate(true);
    verified.clear();lastOwner=undefined;
    if(oldOwner===undefined)return true;
    // Retire only the old identity. A late cleanup or a retry after a failed
    // delete cannot take ownership of a fresh window's replacement bucket.
    retire.add(oldOwner);
    await Promise.resolve(); // Let the shell finish publishing before taking any storage lock.
    const purge=()=>update(oldOwner,bucket=>bucket?.owner===oldOwner?null:undefined,true);
    try{
      await (host.navigator?.locks?host.navigator.locks.request(database,purge):purge());
      retire.delete(oldOwner);
      return true;
    }catch{return false;}
  }
  return {limits,list,add,remove,pin,clear,clearForLibrary};
})();
