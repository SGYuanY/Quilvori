/* Device-owned backup destination and immutable, verified restore points. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');

const collection='Quilvori Restore Points';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digest=/^[0-9a-f]{64}$/;
const labels=['characters','worldBooks','worldEntries','versions','drafts','records'];
const retained=5;
const fail=code=>{throw Object.assign(new Error(code),{code});};
const same=(a,b)=>path.relative(a,b)==='';
const identity=s=>({dev:String(s.dev),ino:String(s.ino)});
const matches=(s,id)=>s && id && String(s.dev)===id.dev && String(s.ino)===id.ino;
const countFields=value=>value && labels.every(key=>Number.isSafeInteger(value[key]) && value[key]>=0);
const within=(base,file)=>{const rel=path.relative(base,file);return !rel || (rel!=='..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel));};

function createRestorePoints(profile,io=fs.promises){
  const settingsName='restore-points-v1.json',locationName='restore-points-v1.location.json';
  let witnessedFolder;
  let queue=Promise.resolve();
  function serialize(operation){
    const pending=queue.then(operation);
    queue=pending.catch(()=>{});
    return pending;
  }
  async function directory(file,id){
    const s=await io.lstat(file,{bigint:true});
    if(!s.isDirectory() || s.isSymbolicLink() || !same(await io.realpath(file),file) || (id && !matches(s,id)))fail('points.folderError');
    return s;
  }
  async function readFile(file,limit,digestOnly=false){
    const named=await io.lstat(file,{bigint:true});
    if(!named.isFile() || named.isSymbolicLink() || named.nlink!==1n || (limit && named.size>BigInt(limit)) ||
      !same(await io.realpath(file),file))fail('points.damaged');
    const handle=await io.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW || 0));
    try{
      const opened=await handle.stat({bigint:true});
      if(!matches(opened,identity(named)) || opened.nlink!==1n || opened.size!==named.size)fail('points.damaged');
      let data,size=0;
      if(digestOnly){
        const hasher=createHash('sha256'),chunk=Buffer.allocUnsafe(1024*1024);
        for(;;){
          const {bytesRead}=await handle.read(chunk,0,chunk.length,null);
          if(!bytesRead)break;
          hasher.update(chunk.subarray(0,bytesRead));size+=bytesRead;
        }
        data=hasher.digest('hex');
      }else{data=await handle.readFile();size=data.length;}
      const final=await io.lstat(file,{bigint:true});
      if(!matches(final,identity(opened)) || final.nlink!==1n || final.mtimeNs!==opened.mtimeNs || BigInt(size)!==opened.size)fail('points.damaged');
      return data;
    }finally{await handle.close();}
  }
  async function writeNew(file,value){
    const handle=await io.open(file,'wx',0o600);
    try{await handle.writeFile(value);await handle.sync();}finally{await handle.close();}
  }
  async function syncDirectory(file){
    // Windows flushes the files before a same-volume directory rename. POSIX
    // can additionally flush the directory entry before older copies rotate.
    if(process.platform==='win32')return;
    const handle=await io.open(file,'r');
    try{await handle.sync();}
    catch(error){if(!['ENOTSUP','EOPNOTSUPP','EINVAL'].includes(error.code))throw error;}
    finally{await handle.close();}
  }
  async function location(){
    const canonical=await io.realpath(profile),file=path.join(canonical,locationName);
    let bytes;
    try{bytes=await readFile(file,16384);}catch(error){if(error.code==='ENOENT')return null;throw error;}
    let value;try{value=JSON.parse(bytes);}catch{fail('points.configError');}
    if(value?.version!==1 || typeof value.folder!=='string' || !path.isAbsolute(value.folder) ||
       path.basename(value.folder)!==collection || within(canonical,value.folder))fail('points.configError');
    return value.folder;
  }
  async function config(){
    const canonicalProfile=await io.realpath(profile);
    const configFile=path.join(canonicalProfile,settingsName);
    let raw;
    try{raw=await readFile(configFile,16384);}catch(error){
      if(error.code==='ENOENT' && !witnessedFolder && !await location())return null;
      fail('points.configError');
    }
    let c;try{c=JSON.parse(raw);}catch{fail('points.configError');}
    if(c?.version!==1 || !uuid.test(c.owner) || !uuid.test(c.generation) || typeof c.folder!=='string' || !path.isAbsolute(c.folder) ||
       path.basename(c.folder)!==collection || within(canonicalProfile,c.folder) || typeof c.enabled!=='boolean' ||
       (c.hasSaved!==undefined && typeof c.hasSaved!=='boolean') ||
       typeof c.anchor?.dev!=='string' || typeof c.anchor?.ino!=='string')fail('points.configError');
    return c;
  }
  async function writeSettings(name,object){
    const canonicalProfile=await io.realpath(profile),configFile=path.join(canonicalProfile,name);
    const tmp=path.join(canonicalProfile,'restore-points-'+randomUUID()+'.tmp');
    await writeNew(tmp,JSON.stringify(object)).catch(async error=>{if(error.code!=='EEXIST')await io.unlink(tmp).catch(()=>{});throw error;});
    try{await io.rename(tmp,configFile);await syncDirectory(canonicalProfile);}finally{await io.unlink(tmp).catch(()=>{});}
  }
  async function witness(folder){
    // The locator records setup, never permission to write or a choice to
    // enable automatic backups. Only the folder picker can repair that choice.
    if(witnessedFolder===folder)return;
    if(await location().catch(()=>null)!==folder)await writeSettings(locationName,{version:1,folder});
    witnessedFolder=folder;
  }
  const writeConfig=c=>writeSettings(settingsName,c);
  async function receipt(c,id){
    if(!uuid.test(id))fail('points.damaged');
    const point=path.join(c.folder,id);
    await directory(point);
    const meta=JSON.parse(await readFile(path.join(point,'verified.json'),4096));
    if(meta.version!==1 || meta.id!==id || !uuid.test(meta.owner) || !digest.test(meta.stamp) || !digest.test(meta.sha256) ||
      !Number.isSafeInteger(meta.time) || meta.time<=0 || !Number.isFinite(new Date(meta.time).getTime()) ||
      !Number.isSafeInteger(meta.size) || meta.size<=0 || !countFields(meta.counts))fail('points.damaged');
    const file=path.join(point,'backup.json'),stat=await io.lstat(file,{bigint:true});
    if(!stat.isFile() || stat.nlink!==1n || stat.size!==BigInt(meta.size))fail('points.damaged');
    if(String(stat.mtimeNs)!==meta.modified && await readFile(file,null,true)!==meta.sha256)fail('points.damaged');
    return meta;
  }
  async function scan(c){
    await directory(c.folder,c.anchor);
    const points=[];let unreadable=0;
    const entries=await io.readdir(c.folder,{withFileTypes:true});
    for(const entry of entries){
      if(!uuid.test(entry.name))continue;
      try{points.push(await receipt(c,entry.name));}
      catch{unreadable++;}
    }
    points.sort((a,b)=>b.time-a.time || b.id.localeCompare(a.id));
    return {points,unreadable};
  }
  function latest(points,owner){return points.find(row=>row.owner===owner)?.id ?? null;}
  async function describe(c){
    const info={configuration:c?(c.enabled?'enabled':'paused'):'unconfigured',enabled:c?.enabled || false,folder:c?.folder || '',generation:c?.generation || '',
      hasSaved:c?.hasSaved===true,latest:null,stamp:null,points:[],retained};
    if(!c)return info;
    try{
      const {points,unreadable}=await scan(c),current=points.find(row=>row.owner===c.owner);
      return {...info,latest:current?.id ?? null,stamp:current?.stamp ?? null,unreadable,points:points.map(({id,time,counts,size})=>({id,time,counts,size}))};
    }catch{return {...info,unavailable:true};}
  }
  const status=()=>serialize(async()=>{
    try{
      const c=await config();
      if(c)await witness(c.folder).catch(()=>{}); // Older installations have only the primary settings file.
      return await describe(c);
    }catch{
      return {...await describe(null),configuration:'unreadable',unavailable:true,folderHint:await location().catch(()=>null) || witnessedFolder || ''};
    }
  });
  function select(parent){
    return serialize(async()=>{
      if(typeof parent!=='string' || !path.isAbsolute(parent))fail('points.folderError');
      const chosen=await io.realpath(parent);
      const folder=path.basename(chosen)===collection?chosen:path.join(chosen,collection);
      if(within(await io.realpath(profile),folder))fail('points.separate');
      if(!same(chosen,folder))try{await io.mkdir(folder,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
      const anchor=identity(await directory(folder));
      const previous=await config().catch(()=>null);
      const c={version:1,enabled:true,folder,anchor,generation:randomUUID(),owner:previous?.owner || randomUUID(),
        hasSaved:previous?.hasSaved===true};
      const info=await describe(c);
      if(info.points.length)c.hasSaved=info.hasSaved=true;
      await witness(folder);await writeConfig(c);
      return info;
    });
  }
  function enable(generation,enabled){
    return serialize(async()=>{
      const c=await config();
      if(!c || c.generation!==generation || typeof enabled!=='boolean')fail('points.stale');
      const next={...c,generation:randomUUID(),enabled};
      await writeConfig(next);return describe(next);
    });
  }
  async function trim(c){
    const {points}=await scan(c);
    const own=points.filter(row=>row.owner===c.owner);
    for(const old of own.slice(retained)){
      // Leave user-added files and changed receipts alone, including externally
      // damaged backups which the author may still want to salvage.
      const target=path.join(c.folder,old.id);
      await directory(c.folder,c.anchor);await directory(target);
      const names=await io.readdir(target);
      if(names.length!==2 || !names.includes('backup.json') || !names.includes('verified.json'))continue;
      if((await receipt(c,old.id)).sha256!==old.sha256 || await readFile(path.join(target,'backup.json'),null,true)!==old.sha256)continue;
      await io.unlink(path.join(target,'backup.json'));await io.unlink(path.join(target,'verified.json'));
      await io.rmdir(target);
    }
    // A power loss before publication leaves only an invisible staging folder.
    // Reclaim this profile's abandoned data after a subsequent successful save.
    const prefix='.pending-'+c.owner+'-';
    for(const entry of await io.readdir(c.folder,{withFileTypes:true})){
      if(!entry.isDirectory() || !entry.name.startsWith(prefix) || !uuid.test(entry.name.slice(prefix.length)))continue;
      const stage=path.join(c.folder,entry.name),stat=await directory(stage);
      if(Date.now()-Number(stat.mtimeMs)<86400000)continue;
      const files=await io.readdir(stage,{withFileTypes:true});
      if(!files.every(file=>file.isFile() && ['backup.json','verified.json'].includes(file.name)))continue;
      await directory(c.folder,c.anchor);await directory(stage,identity(stat));
      for(const file of files)await io.unlink(path.join(stage,file.name));
      await io.rmdir(stage);
    }
  }
  function save(input){
    return serialize(async()=>{
      const c=await config();
      if(!c || !c.enabled || c.generation!==input?.generation)fail('points.stale');
      if(!digest.test(input.stamp) || !digest.test(input.sha256) || !countFields(input.counts) ||
         !(input.bytes instanceof Uint8Array) || !input.bytes.byteLength)fail('points.damaged');
      const {points}=await scan(c),current=points.find(row=>row.owner===c.owner);
      if(current?.stamp===input.stamp && await readFile(path.join(c.folder,current.id,'backup.json'),null,true)===current.sha256)return describe(c);
      if(latest(points,c.owner)!==input.latest)fail('points.stale');
      const bytes=Buffer.from(input.bytes.buffer,input.bytes.byteOffset,input.bytes.byteLength);
      const id=randomUUID(),stage=path.join(c.folder,'.pending-'+c.owner+'-'+id);
      await io.mkdir(stage,{mode:0o700});
      const meta={version:1,id,owner:c.owner,stamp:input.stamp,sha256:input.sha256,size:bytes.length,
        time:Math.max(Date.now(),(current?.time || 0)+1),counts:Object.fromEntries(labels.map(key=>[key,input.counts[key]]))};
      try{
        const file=path.join(stage,'backup.json');
        await writeNew(file,bytes);
        // Persisted bytes must match the exact Blob that passed the renderer's
        // isolated database restore/readback, before publishing a receipt.
        if(await readFile(file,null,true)!==meta.sha256)fail('points.damaged');
        meta.modified=String((await io.lstat(file,{bigint:true})).mtimeNs);
        await writeNew(path.join(stage,'verified.json'),JSON.stringify(meta));
        await syncDirectory(stage);
        await directory(c.folder,c.anchor);await directory(stage);
        await io.rename(stage,path.join(c.folder,id));
      }catch(error){
        // Only unlink the two files of this newly allocated staging directory.
        try{await directory(c.folder,c.anchor);await directory(stage);
          for(const name of ['backup.json','verified.json'])await io.unlink(path.join(stage,name)).catch(()=>{});
          await io.rmdir(stage);
        }catch{/* A disconnected disk can retain an unpublished .pending directory. */}
        throw error;
      }
      let cleanup=false;
      try{
        await syncDirectory(c.folder);
        // Even if the archive drive is disconnected at startup, an empty
        // database must not look like a first installation and seed a demo.
        if(!c.hasSaved){const next={...c,hasSaved:true};await writeConfig(next);c.hasSaved=true;}
        await trim(c);
      }catch{cleanup=true;}
      return {...await describe(c),cleanup};
    });
  }
  function read(generation,id,digestOnly=false){
    return serialize(async()=>{
      const c=await config();
      if(!c || c.generation!==generation)fail('points.stale');
      await directory(c.folder,c.anchor);
      const meta=await receipt(c,id);
      const bytes=await readFile(path.join(c.folder,id,'backup.json'),null,digestOnly);
      if(digestOnly)return bytes===meta.sha256;
      if(createHash('sha256').update(bytes).digest('hex')!==meta.sha256)fail('points.damaged');
      return bytes;
    });
  }
  return {status,select,enable,save,read};
}

module.exports={createRestorePoints,retained};
