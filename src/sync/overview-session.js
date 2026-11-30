/* Read-only scans over user-selected files. Only small file descriptions and
   field counts survive a scan; full cards, books and pictures are read on demand. */
(function(root) {
  'use strict';
  const kinds=['characters','worldBooks'];
  const rules=()=>root.TASyncOverview;
  const fault=code=>Object.assign(new Error(code),{code});
  const stale=()=>fault('sync.staleWork');
  const abort=()=>Object.assign(new Error('Scan cancelled'),{name:'AbortError'});
  const title=value=>typeof value==='string'?value.trim():'';
  const shortened=text=>text.length<=240?text:text.slice(0,239).replace(/[\uD800-\uDBFF]$/u,'')+'…';
  const snippet=value=>typeof value==='string'?shortened(value.trim()):'';
  const zero=()=>({local:0,disk:0,conflict:0});
  const ticks=()=>root.performance.now();
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  let generation=0;

  function errorCode(error,kind) {
    if(typeof error?.code==='string')return error.code;
    const code=String(error?.message || '').match(/(?:world|card)-sync-[a-z-]+/);
    return code?.[0] || (kind==='characters'?'card-sync-io':'world-sync-io');
  }
  function decode(kind,bytes,name) {
    if(kind==='characters')return root.TACardSync.decode(bytes,name);
    let document;
    try{document=root.TAPng.readJsonBytes(bytes);}catch{throw fault('world-sync-invalid');}
    return {document:root.TAWorldSync.validate(document)};
  }
  function cardText(raw) {
    const data=raw.data || raw;
    return {title:title(data.name || raw.name),excerpt:snippet(data.description || raw.description)};
  }
  function describe(meta,decoded) {
    if(meta.kind==='characters'){
      Object.assign(meta,cardText(decoded.document));
      if(decoded.needsVariant){
        meta.variants=Object.keys(decoded.variants);
        meta.aliases=Object.values(decoded.variants).map(raw=>cardText(raw).title);
      }
    }else{
      const book=decoded.document,first=Object.values(book.entries)[0];
      meta.title=title(book.name) || meta.name.replace(/\.json$/i,'');
      meta.excerpt=snippet(book.description) || snippet(first?.content) || snippet(first?.comment);
      if(typeof book.originalData?.name==='string')meta.aliases=[book.originalData.name];
    }
  }

  // The desktop peek reads the authorized slot and its journal without
  // completing a pending native operation. Web links have no persistent grant.
  function boundDirectory(bindings) {
    if(!root.nijanDesktop || !root.TASyncDirectory?.peekBound)return null;
    const slots=new Map(),keys=new Map();
    for(const {kind,record} of bindings){
      if(!record?.target)continue;
      const token=rules().workKey(kind,record.target);
      if(keys.has(token))continue;
      const key='bound-'+slots.size;
      keys.set(token,key);slots.set(key,{key,kind,name:record.name,target:record.target});
    }
    return {
      files:[...slots.values()],
      locate:(kind,target)=>keys.get(rules().workKey(kind,target)) ?? null,
      isBound:(key,kind,target)=>slots.get(key)?.kind===kind && slots.get(key).target===target,
      peek:key=>{const slot=slots.get(key);return root.TASyncDirectory.peekBound(slot.kind,slot.target);},
    };
  }

  function displayChanges(changes,compareEditions=false) {
    return changes.slice(0,50).map(change=>{
      const {uid,field,label,kind,basePresent,localPresent,diskPresent}=change;
      const text=key=>!change[key+'Present']?null:typeof change[key]==='string'?change[key]:JSON.stringify(change[key]) ?? '';
      const base=text('base'),local=text('local'),disk=text('disk');
      let start=0;
      // Two long editions can share an entire opening paragraph. Keep the
      // preview bounded while including the first character that differs.
      if(compareEditions && local!==null && disk!==null && local!==disk && (local.length>240 || disk.length>240)){
        let first=0,limit=Math.min(local.length,disk.length);
        while(first<limit && local.charCodeAt(first)===disk.charCodeAt(first))first++;
        start=Math.max(0,first-60);
      }
      function sample(value){
        if(value===null || value.length<=240)return value;
        let offset=Math.min(start,value.length-239);
        if(offset && /[\uDC00-\uDFFF]/u.test(value[offset]))offset--;
        return (offset?'…':'')+shortened(value.slice(offset));
      }
      return {uid,field,label,kind,basePresent,localPresent,diskPresent,base:sample(base),local:sample(local),disk:sample(disk)};
    });
  }
  async function comparison(row,work,books,assets,record,decoded,details,edition) {
    const common=row.bound || row.sameEdition ? record : null;
    let base,changes,art,excerpt;
    if(row.kind==='worldBooks'){
      base=await root.TAWorldSyncSession.comparisonBase(common,decoded.document);
      changes=root.TAWorldSync.review(base,work,decoded.document,row.file.name).rows;
    }else{
      if(decoded.needsVariant && !edition){
        const result={status:record?.needsVerify?'verify':'variant',checkedAt:Date.now()};
        if(details){result.requiresEdition=true;result.editionDifferences=displayChanges(decoded.variantRows,true);result.differenceTotal=decoded.variantRows.length;}
        return result;
      }
      const raw=root.TACardSync.select(decoded,edition || (decoded.variants[common?.variant]?common.variant:null));
      if(details)excerpt=cardText(raw).excerpt;
      const bases=root.TACardSyncSession.comparisonBases(common,row.file.hash,raw);
      base=bases.base;
      const bookId=work.embeddedBookId ?? work.source?.embeddedBookId;
      const snapshot={card:work,book:bookId==null?null:books.get(String(bookId)),asset:work.avatarAssetId==null?null:assets.get(String(work.avatarAssetId))};
      art=await root.TACardPortraits.inspect(snapshot,decoded,common,bases.baseArt,bases.baseLocalArt);
      const plan=root.TACardSync.review(base,work,snapshot.book,raw,row.file.name);
      changes=art?.row ? [art.row,...plan.rows] : plan.rows;
    }
    const summary=rules().classify(!!base,changes);
    const result={...summary,checkedAt:Date.now(),differenceTotal:changes.length};
    // Reading a file alone cannot accept an installed download for its work.
    if(record?.needsVerify)result.status='verify';
    if(details){
      result.differences=displayChanges(changes,decoded.needsVariant);
      if(excerpt!==undefined)result.excerpt=excerpt;
      if(decoded.needsVariant)result.edition=edition;
      if(art)result.portrait={local:art.localBlob,disk:art.diskBlob};
    }
    return result;
  }

  async function scan(selected,options={}) {
    const token=++generation,state=root.TAUI.state,lib=state.lib,db=root.TALibraryDB;
    const guard=()=>{
      if(options.signal?.aborted || token!==generation)throw abort();
      selected?.checkCurrent?.();
      if(!lib || state.lib!==lib || state.save!=='saved')throw stale();
    };
    guard();
    const revision=await db.assertCurrent();
    const checkCurrent=async()=>{
      guard();
      if(await db.assertCurrent()!==revision)throw stale();
      guard();
    };
    function issue(error,kind) {
      guard();
      if(error?.code==='sync.directoryStale' || error?.code==='library-revision' ||
        error?.code==='sync.staleWork' || error?.name==='AbortError')throw error;
      return errorCode(error,kind);
    }
    let slice=ticks(),lastCheck=slice,lastProgress=-Infinity,lastPhase,lastDone;
    async function progress(phase,done,total) {
      guard();const now=ticks();
      if(phase!==lastPhase || done===total&&done!==lastDone || now-lastProgress>65){
        options.onProgress?.({phase,done,total});lastProgress=now;lastPhase=phase;lastDone=done;
      }
      if(now-lastCheck>500){await checkCurrent();lastCheck=ticks();}
      if(now-slice>24){await pause();guard();slice=ticks();}
    }
    const inventory=await db.syncInventory();
    await checkCurrent();
    const source=selected || (options.readBound?boundDirectory(inventory.bindings):null);
    const boundOnly=!!source&&!selected,files=[],issues=[],fileByKey=new Map(),packets=new Map();
    const records=new Map(inventory.bindings.map(({kind,id,record})=>[rules().workKey(kind,id),record]));
    const hints=new Map((options.hints ?? inventory.hints ?? []).map(item=>[rules().workKey(item.kind,item.id),item]));
    const books=new Map(lib.worldBooks.map(book=>[String(book.id),book]));
    const assets=new Map(lib.assets.map(asset=>[String(asset.id),asset]));
    // A file may be suggested to more than one work. Process their comparisons
    // together to release large unselected PNGs instead of caching the entire folder.
    async function load(file,authority) {
      guard();
      let packet;
      if(boundOnly)packet=await source.peek(file.key);
      else{
        if(authority?.target && root.nijanDesktop && root.TASyncDirectory?.peekBound)packet=await root.TASyncDirectory.peekBound(file.kind,authority.target);
        if(!packet)packet={bytes:await source.read(file.key)};
      }
      guard();
      if(!packet?.bytes)throw fault(file.kind==='characters'?'card-sync-unbound':'world-sync-unbound');
      const bytes=packet.bytes;
      const cap=(file.kind==='characters'?64:32)*1024*1024;
      if(bytes.byteLength>cap)throw fault(file.kind==='characters'?'card-sync-too-large':'world-sync-too-large');
      const hash=await root.TAFileSync.digest(bytes);
      guard();
      if(file.hash && hash!==file.hash)throw fault(file.kind==='characters'?'card-sync-changed':'world-sync-changed');
      file.hash=hash;
      if(packet.pending)file.pending=true;
      return decode(file.kind,bytes,file.name);
    }
    if(source){
      await progress('files',0,source.files.length);
      for(const entry of source.files){
        if(!kinds.includes(entry.kind) || typeof entry.key!=='string' || !entry.key || typeof entry.name!=='string' || !entry.name || fileByKey.has(entry.key))throw fault('sync.format');
        const file={key:entry.key,kind:entry.kind,name:entry.name,title:'',excerpt:'',hash:null};
        try{describe(file,await load(file));}
        catch(error){file.error=issue(error,file.kind);issues.push(file);}
        files.push(file);fileByKey.set(file.key,file);
        await progress('files',files.length,source.files.length);
      }
    }
    const match=rules().index(files),works=new Map(),rows=[],rowsByWork=new Map();
    async function knownFile(kind,record,candidate) {
      if(!source || !record)return null;
      if(source.locate && (record.target || record.stamp)){
        const key=await source.locate(kind,record.target,record.stamp);
        const file=fileByKey.get(key);
        return file?.kind===kind && await source.isBound?.(key,kind,record.target,record.stamp) ? file:null;
      }
      if(candidate && await source.isBound?.(candidate.key,kind,record.target,record.stamp))return candidate;
      return null;
    }
    const hasFiles=!!source,workTotal=lib.characters.length+lib.worldBooks.length;
    await progress('works',0,workTotal);
    for(const kind of kinds)for(const work of lib[kind]){
      guard();
      const key=rules().workKey(kind,work.id), record=records.get(key), hint=hints.get(key), locator=record||hint;
      const available=hasFiles && !boundOnly ? match(kind,work.name || '',locator) : {file:null,candidates:[],candidateCount:0,reason:null,sameEdition:false};
      let bound=null,bindingError;
      try{bound=await knownFile(kind,record,available.file);}catch(error){bindingError=issue(error,kind);}
      const choice=bound?match(kind,work.name || '',locator,bound):available;
      if(bindingError)choice.sameEdition=false;
      let status;
      if(record?.pending || choice.file?.pending)status='pending';
      else if(bindingError || choice.file?.error)status=/-missing$|-unbound$/.test(bindingError || choice.file.error)?'missing':'unreadable';
      else if(record?.needsVerify)status='verify';
      else if(choice.candidateCount>1)status='ambiguous';
      else if(!hasFiles || boundOnly&&!record?.target)status=record?'unchecked':hint?'missing':'unbound';
      else if(!choice.file)status=locator?'missing':'unbound';
      else status='first';
      const row={kind,id:work.id,name:work.name || '',sourceName:locator?.name ?? null,file:choice.file,reason:choice.reason,
        sameEdition:choice.sameEdition,get candidates(){return choice.candidates;},status,bound:!!bound,stamp:record?.stamp ?? null,
        hasBase:!!record?.base && !record.pending && !record.needsVerify,
        lastCheckedAt:record?.checkedAt ?? null,checkedAt:null,counts:zero(),differenceTotal:0,differences:[]};
      if(choice.file?.error || bindingError)row.error=choice.file?.error || bindingError;
      works.set(key,work);rowsByWork.set(key,row);rows.push(row);
      if(choice.file){
        const group=packets.get(choice.file.key);
        if(group)group.push(row);else packets.set(choice.file.key,[row]);
      }
      await progress('works',rows.length,workTotal);
    }
    async function evaluate(row,decoded,details=false,edition) {
      const key=rules().workKey(row.kind,row.id);
      if(records.get(key)?.pending || row.file?.pending)return {status:'pending'};
      return comparison(row,works.get(key),books,assets,records.get(key),decoded,details,edition);
    }
    // One file can be the sole name match for two local manuscripts. Let the
    // author choose explicitly when claims tie or a stronger claim already exists.
    const priority={title:1,filename:2,hash:3,bound:4};
    for(const [key,group] of packets){
      if(group.length>1){
        const highest=group.reduce((n,row)=>Math.max(n,priority[row.reason]),0);
        const winners=group.filter(row=>priority[row.reason]===highest);
        for(const row of group){
          if(row.bound || winners.length===1&&row===winners[0])continue;
          if(row.status!=='pending' && row.status!=='verify')row.status='ambiguous';
          Object.assign(row,{file:null,sameEdition:false,sharedCandidate:true});
        }
      }
      const retained=group.filter(row=>row.file&&!row.error&&row.status!=='pending');
      if(retained.length)packets.set(key,retained);else packets.delete(key);
    }
    let done=0,number=packets.size;
    await progress('compare',0,number);
    for(const [fileKey,group] of packets){
      const file=fileByKey.get(fileKey),bound=group.find(row=>row.bound);
      let decoded;
      try{decoded=await load(file,bound && records.get(rules().workKey(bound.kind,bound.id)));}
      catch(error){file.error=issue(error,file.kind);issues.push(file);}
      for(const row of group){
        guard();
        try{if(file.error)throw fault(file.error);Object.assign(row,await evaluate(row,decoded));}
        catch(error){row.error=issue(error,row.kind);row.status='unreadable';}
        await progress('compare',done,number);
      }
      await progress('compare',++done,number);
    }
    await checkCurrent();
    async function inspect(kind,id,fileKey,edition) {
      await checkCurrent();
      const key=rules().workKey(kind,id),existing=rowsByWork.get(key),file=fileByKey.get(fileKey);
      if(!existing || !file || file.kind!==kind)throw stale();
      if(file.error)throw fault(file.error);
      const record=records.get(key);
      const bound=!!(record && await source.isBound?.(fileKey,kind,record.target,record.stamp));
      const automatic=existing.file===file;
      const row={...existing,file,bound,error:null,counts:zero(),differenceTotal:0,differences:[],checkedAt:null,
        sameEdition:automatic && existing.sameEdition,reason:bound?'bound':automatic?existing.reason:'manual'};
      if(bound){
        row.webSlot=record.target?null:record.slot;
        row.ownershipConflict=!!(await db.fileOwners?.(kind,existing.id,record))?.length;
      }
      const decoded=await load(file,bound?record:null);
      Object.assign(row,await evaluate(row,decoded,true,edition));await checkCurrent();return row;
    }
    return {revision,rows,files,issues,checkedAt:source?Date.now():null,checkCurrent,inspect};
  }
  root.TASyncOverviewSession={scan};
})(globalThis);
