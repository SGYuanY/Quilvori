/* Private grants and recoverable writes for the exact file chosen in a native picker. */
'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual, types } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const MAX_RECORD = 128 * 1024;
const MAX_EXPORT_NAMES = 1000;
function validExportDirectory(dir) {
  return typeof dir==='string' && path.isAbsolute(dir) && !/(?:^|[\\/])\.\.?(?:[\\/]|$)|\0/.test(dir) &&
    (process.platform!=='win32' || /^[a-z]:[\\/]/i.test(dir));
}
function validExportName(name) {
  return typeof name==='string' && name.length>0 && Buffer.byteLength(name)<=235 &&
    !/^[.\s]|[.\s]$|[<>:"/\\|?*\x00-\x1f\x7f]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name);
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;
const operation = /^[a-zA-Z0-9_.:-]{1,128}$/;
const queues = new Map();
const sharingErrors = new Set(['EPERM','EBUSY','EACCES']);
const sharingDelays = [50,150,350];
const reasons=new Set(['changed','unbound','missing','invalid','too-large','unsafe','no-backup','recovery','io']);
class SyncFileError extends Error {
  constructor(reason){super(reason);this.reason=reason;}
}
const fail=reason=>{throw new SyncFileError(reason);};
const asPublicError=(kind,reason)=>{
  const code=kind+'-sync-'+reason;
  return Object.assign(new Error(code),{code});
};
function publicError(kind,error){
  const prefix=kind+'-sync-', code=error?.code;
  return typeof code==='string' && code.startsWith(prefix) && reasons.has(code.slice(prefix.length)) ? code : prefix+'io';
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const idOf = stat => ({dev:String(stat.dev),ino:String(stat.ino)});
const idMatches = (stat,id) => !!stat && !!id && String(stat.dev)===id.dev && String(stat.ino)===id.ino;
const validId = id => !!id && /^\d+$/.test(id.dev) && /^[1-9]\d*$/.test(id.ino);
const samePath = (a,b) => path.relative(a,b)==='';
const sameVersion = (a,b) => idMatches(a,idOf(b)) && a.size===b.size && a.ctimeNs===b.ctimeNs && a.mtimeNs===b.mtimeNs;
const isHash = s => typeof s==='string' && sha256.test(s);
const isOperation = s => typeof s==='string' && operation.test(s);
const isGrant = s => typeof s==='string' && uuid.test(s);
const isRecord = v => v!==null && typeof v==='object' && !Array.isArray(v);
const isBackup = v => v===null || (isRecord(v) && [0,1].includes(v.slot) && isHash(v.hash));
const isReceipt = v => isRecord(v) && isOperation(v.operationId) && ['write','restore'].includes(v.kind) && isHash(v.previousHash) && isHash(v.hash);
const validFile = (s,codec) => typeof s==='string' && !s.includes('\0') && path.isAbsolute(s) && codec.extension.test(path.basename(s)) && !(process.platform==='win32' && path.basename(s).includes(':'));
const stageName = (codec,target,nonce) => '.quilvori-'+codec.kind+'-'+target+'-'+nonce+'.tmp';
const backupName = (target,slot) => target+'.previous-'+slot;

function checkRecord(value,target,codec) {
  const p=value?.pending;
  if (!isRecord(value) || value.version!==1 || value.target!==target || !validFile(value.file,codec) || !validId(value.directory)
      || !(value.receipt===null || isReceipt(value.receipt)) || !isBackup(value.backup)
      || !Array.isArray(value.recent) || !value.recent.every(isOperation)
      || !(p===null || (isRecord(p) && isGrant(p.nonce) && isReceipt(p.receipt) && isBackup(p.backup) && (p.stage===null || validId(p.stage))))) fail('recovery');
  return value;
}

async function statAt(io,file) {
  try { return await io.lstat(file,{bigint:true}); }
  catch(e) { if (e.code==='ENOENT' || e.code==='ENOTDIR') return null; throw e; }
}

async function directory(io,dir,expected) {
  const stat=await statAt(io,dir);
  if (!stat) fail('missing');
  if (!stat.isDirectory() || stat.ino<=0n || !samePath(await io.realpath(dir),dir)) fail('unsafe');
  if (expected && !idMatches(stat,expected)) fail('changed');
  return idOf(stat);
}

function regular(stat) {
  if (!stat || !stat.isFile() || stat.ino<=0n || stat.nlink!==1n) fail('unsafe');
}

async function readFile(io,file,limit,missing) {
  const named=await statAt(io,file);
  if (!named) fail(missing);
  regular(named);
  if (!samePath(await io.realpath(file),file)) fail('unsafe');
  const handle=await io.open(file,constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const before=await handle.stat({bigint:true}); regular(before);
    if (!sameVersion(before,named)) fail('changed');
    if (before.size>BigInt(limit)) fail('too-large');
    const bytes=Buffer.alloc(Number(before.size));
    let offset=0;
    while (offset<bytes.length) {
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) fail('changed');
      offset+=bytesRead;
    }
    const after=await handle.stat({bigint:true}), end=await statAt(io,file);
    if (!end || !sameVersion(after,before) || !sameVersion(end,before) || end.nlink!==1n) fail('changed');
    return {bytes,stat:after,hash:digest(bytes)};
  } finally { await handle.close(); }
}

async function readSelection(io,file,limit,parent) {
  const dir=path.dirname(file);
  await directory(io,dir,parent);
  const live=await readFile(io,file,limit,'missing');
  await directory(io,dir,parent);
  return live;
}

// An atomic save changes the file inode. Its directory identity and actual
// directory-entry name still describe the same destination for future saves.
async function fileSlot(io,location) {
  const parent=path.dirname(location.file);
  await directory(io,parent,location.directory);
  const stat=await statAt(io,location.file);
  if(!stat)fail('missing');
  regular(stat);
  const id=idOf(stat);
  let names,name=path.basename(await io.realpath(location.file));
  try{names=new Set(await io.readdir(parent));}
  catch(error){if(error.code!=='EACCES' && error.code!=='EPERM')throw error;}
  if(names && !names.has(name)){
    // The native picker can return a different case or a filesystem alias.
    // Compare identities to retain distinct case-sensitive files.
    let actual;
    for(const entry of names){
      if(idMatches(await statAt(io,path.join(parent,entry)),id)){actual=entry;break;}
    }
    if(!actual)fail('changed');
    name=actual;
  }
  return {parent:location.directory,name,names,id};
}

async function sharesSlot(io,record,slot) {
  if(!isDeepStrictEqual(record.directory,slot.parent))return false;
  const name=path.basename(record.file);
  if(name===slot.name)return true;
  if(slot.names?.has(name))return false;
  const stat=await statAt(io,record.file);
  return stat?.isFile() && stat.nlink===1n && idMatches(stat,slot.id);
}

async function targetAliases(services,kind,target,io=fs) {
  if(!Object.hasOwn(services,kind))throw Object.assign(new Error('sync.directoryProfile'),{code:'sync.directoryProfile'});
  const location=await services[kind].location(target);
  const slot=await fileSlot(io,location);
  const groups=await Promise.all(Object.values(services).map(async service=>{
    try{return await service.matchingTargets(slot);}
    catch(error){if(error.code?.endsWith('-sync-unbound'))return [];throw error;}
  }));
  await directory(io,path.dirname(location.file),location.directory);
  const latest=await statAt(io,location.file);
  if(!latest || latest.nlink!==1n || !idMatches(latest,slot.id))fail('changed');
  const key=digest(Buffer.from(JSON.stringify([slot.parent.dev,slot.parent.ino,slot.name])));
  return {slot:'native-'+key,targets:[...new Set([target,...groups.flat()])]};
}

// Custom export folders are separate from auto-import settings. A missing
// override must prompt again, never silently switch to a different profile.
async function exportFolder(folder,custom,profile,configured,io=fs) {
  if (!['cards','worlds'].includes(folder)) fail('invalid');
  const usable=async dir=>{
    if (!validExportDirectory(dir)) return null;
    try {await directory(io,dir);return dir;} catch {return null;}
  };
  if (custom) return usable(custom);
  if (typeof profile?.path==='string' && typeof profile.user==='string' && profile.user) {
    const dir=profile.path.trim().replace(/^"([^"]+)"$/,'$1');
    if (await usable(dir)) {
      try {
        const result=await require('./st-profile').resolveTarget({path:dir,user:profile.user},io);
        if (result.ok) {
          const dir=await usable(path.join(result.profile.directory,folder==='cards'?'characters':'worlds'));
          if (dir) return dir;
        }
      } catch { /* A previously selected SillyTavern profile may have moved. */ }
    }
  }
  return usable(configured);
}

async function syncDirectory(io,dir) {
  // Windows does not expose directory fsync via Node. All file handles are synced before rename.
  if (process.platform==='win32') return;
  const handle=await io.open(dir,'r');
  try { await handle.sync(); }
  catch(e) { if (!['EINVAL','ENOTSUP','EOPNOTSUPP'].includes(e.code)) throw e; }
  finally { await handle.close(); }
}

async function removeOwned(io,file,id) {
  const stat=await statAt(io,file);
  if (stat && idMatches(stat,id) && stat.isFile() && stat.nlink===1n) await io.unlink(file);
}

async function renameWhenAvailable(io,from,to,verify) {
  for (let attempt=0;;attempt++) {
    await verify(attempt);
    try {
      await io.rename(from,to);
      return;
    } catch (error) {
      if (process.platform!=='win32' || !sharingErrors.has(error.code) || attempt>=sharingDelays.length) throw error;
      await delay(sharingDelays[attempt]);
    }
  }
}

async function privateWrite(io,file,bytes) {
  const dir=path.dirname(file), temporary=path.join(dir,'.'+randomUUID()+'.tmp');
  const parent=await directory(io,dir), previous=await statAt(io,file);
  if (previous) regular(previous);
  const handle=await io.open(temporary,'wx',0o600);
  let id;
  try {
    try {
      id=idOf(await handle.stat({bigint:true}));
      await handle.writeFile(bytes); await handle.sync();
    } finally { await handle.close(); }
    await renameWhenAvailable(io,temporary,file,async attempt=>{
      await directory(io,dir,parent);
      const target=await statAt(io,file);
      if (previous ? !target || target.nlink!==1n || !sameVersion(previous,target) : target) fail('changed');
      // A lock on the receipt or backup can last beyond the initial system call.
      // Before retrying, verify that the same staged bytes still belong to this write.
      if (attempt) {
        const staged=await readFile(io,temporary,Buffer.byteLength(bytes),'recovery');
        if (!idMatches(staged.stat,id) || staged.hash!==digest(bytes)) fail('changed');
      }
    });
    await syncDirectory(io,dir);
  } finally { await removeOwned(io,temporary,id); }
}

function createFileSync(profile,codec,io=fs) {
  const queueKey=process.platform==='win32' ? path.resolve(profile).toLowerCase() : path.resolve(profile);
  const seen=new Map();
  let root,checkedPrivateTemps=false;
  async function storage(access) {
    if (!root) root=path.join(await io.realpath(profile),codec.storageName || codec.kind+'-sync');
    if (access==='inspect') {
      if (!await statAt(io,root)) fail('unbound');
      await directory(io,root);
      return;
    }
    try { await io.mkdir(root,{mode:0o700}); await syncDirectory(io,path.dirname(root)); }
    catch(e) { if (e.code!=='EEXIST') throw e; }
    await directory(io,root);
    if (access==='normal' && !checkedPrivateTemps) {
      // A terminated metadata/backup save can leave its exclusive temp here.
      // This directory is private to one Electron profile and its serialized queue.
      for (const name of await io.readdir(root)) {
        if (!name.startsWith('.') || !name.endsWith('.tmp') || !isGrant(name.slice(1,-4))) continue;
        const file=path.join(root,name), stat=await statAt(io,file);
        if (stat?.isFile() && stat.nlink===1n) await removeOwned(io,file,idOf(stat));
      }
      checkedPrivateTemps=true;
    }
  }
  function serial(work,access='normal',check) {
    // Electron has one owner for a userData profile. All its grants share this queue.
    const task=(queues.get(queueKey) || Promise.resolve()).catch(()=>{}).then(async()=>{
      check?.();
      await storage(access);
      check?.();
      return work();
    }).catch(error=>{
      if (error instanceof SyncFileError) throw asPublicError(codec.kind,error.reason);
      throw error;
    });
    queues.set(queueKey,task);
    return task.finally(()=>{if (queues.get(queueKey)===task) queues.delete(queueKey);});
  }
  const recordFile = target => path.join(root,target+'.json');
  const save = meta => privateWrite(io,recordFile(meta.target),JSON.stringify(meta));
  async function load(target) {
    if (!isGrant(target)) fail('unbound');
    const {bytes}=await readFile(io,recordFile(target),MAX_RECORD,'unbound');
    let value;
    try { value=JSON.parse(bytes.toString('utf8')); }
    catch { fail('recovery'); }
    return checkRecord(value,target,codec);
  }
  async function* grants() {
    for(const name of await io.readdir(root)){
      if(!name.endsWith('.json') || !isGrant(name.slice(0,-5)))continue;
      let existing;
      try{existing=await load(name.slice(0,-5));}
      catch(error){if(error instanceof SyncFileError && error.reason==='recovery')continue;throw error;}
      yield existing;
    }
  }
  async function current(meta) {
    return readSelection(io,meta.file,codec.maxBytes,meta.directory);
  }
  function complete(meta,pending) {
    return {...meta,receipt:pending.receipt,backup:pending.backup,pending:null,
      recent:[...meta.recent.slice(-63),pending.receipt.operationId]};
  }
  async function retireBackup(target,old,active) {
    if (!old || old.slot===active?.slot) return;
    // Receipt and active backup are already durable. A busy inactive slot can be
    // reclaimed by the next write; never turn a successful publication into a retry.
    try {
      const file=path.join(root,backupName(target,old.slot));
      const previous=await readFile(io,file,codec.maxBytes,'recovery');
      if (previous.hash===old.hash) await removeOwned(io,file,idOf(previous.stat));
    } catch { /* At most two fixed backup slots exist per binding. */ }
  }
  async function reconcile(meta,live) {
    const p=meta.pending;
    if (!p) return meta;
    const stage=path.join(path.dirname(meta.file),stageName(codec,meta.target,p.nonce));
    await directory(io,path.dirname(meta.file),meta.directory);
    const staged=await statAt(io,stage);
    // A renamed stage has its recorded file identity at the destination. A subsequent
    // external atomic save can replace that inode while keeping the confirmed result.
    const published=idMatches(live.stat,p.stage) || (!!p.stage && !staged && live.hash===p.receipt.hash);
    const next=published ? complete(meta,p) : {...meta,pending:null};
    await removeOwned(io,stage,p.stage);
    await save(next);
    await retireBackup(meta.target,published ? meta.backup : p.backup,next.backup);
    return next;
  }
  function snapshot(meta,live,value=codec.read(live.bytes,path.basename(meta.file))) {
    seen.set(meta.target,{hash:live.hash,id:idOf(live.stat)});
    return {target:meta.target,name:path.basename(meta.file),hash:live.hash,[codec.field]:value,receipt:meta.receipt,
      canRestore:!!meta.backup && meta.receipt?.hash===live.hash && (!codec.allowRestore || codec.allowRestore(meta.receipt))};
  }
  async function openRecord(grant) {
    const live=await current(grant);
    if (!grant.pending) return {meta:grant,live};
    const meta=await reconcile(grant,live);
    return {meta,live:await current(meta)};
  }
  const open=async target=>openRecord(await load(target));
  async function bind(picked,review) {
    if (!validFile(picked,codec)) fail('invalid');
    const parent=await io.realpath(path.dirname(picked));
    const file=path.join(parent,path.basename(picked));
    const grant={version:1,target:randomUUID(),file,directory:await directory(io,parent),
      receipt:null,backup:null,pending:null,recent:[]};
    if (review && (file!==picked || !isDeepStrictEqual(review.directory,grant.directory))) fail('changed');
    function checked(live) {
      if (review) {
        review.active();
        if (live.hash!==review.hash || !idMatches(live.stat,review.id)) fail('changed');
      }
      return live;
    }
    function link(meta,live) { return {target:meta.target,name:path.basename(file),hash:live.hash}; }
    const slot=await fileSlot(io,grant);
    grant.file=path.join(parent,slot.name);
    for await (const existing of grants()) {
      if (await sharesSlot(io,existing,slot)) {
        // A moved directory can retain its identity while its old grant path
        // no longer reaches this file. Issue a new grant for its current path.
        if(existing.file!==file && (!idMatches(await statAt(io,path.dirname(existing.file)),slot.parent) ||
          !idMatches(await statAt(io,existing.file),slot.id)))continue;
        if (review) {
          if (existing.pending) fail('recovery');
          const live=checked(await current(existing));
          codec.read(live.bytes,path.basename(file));
          return link(existing,live);
        }
        const opened=await openRecord(existing);
        if(existing.file!==file && !idMatches(await statAt(io,file),idOf(opened.live.stat)))fail('changed');
        return snapshot(opened.meta,opened.live);
      }
    }
    const live=checked(await current(grant));
    const validated=codec.read(live.bytes,path.basename(file));
    await save(grant);
    if (review) {
      try { return link(grant,checked(await current(grant))); }
      catch (error) {
        // A directory change or cancellation may race the private grant save.
        // Discard only the newly issued record, before its token leaves the service.
        const privateFile=recordFile(grant.target);
        const record=await readFile(io,privateFile,MAX_RECORD,'unbound');
        if (record.bytes.equals(Buffer.from(JSON.stringify(grant)))) await removeOwned(io,privateFile,idOf(record.stat));
        throw error;
      }
    }
    await directory(io,parent,grant.directory);
    const latest=await statAt(io,file);
    if (!latest || !sameVersion(live.stat,latest) || latest.nlink!==1n) return snapshot(grant,await current(grant));
    return snapshot(grant,live,validated);
  }
  // Only a trusted, preselected directory enters here. Never treat a renderer
  // basename as a path, or check existence and then open a file for truncation.
  async function createExport(dir,name,extension,bytes,active) {
    if (!validExportDirectory(dir)) fail('unsafe');
    if (!validExportName(name) || !['.png','.json'].includes(extension) ||
        !codec.extension.test(name+extension) || !['card','world'].includes(codec.kind)) fail('invalid');
    codec.read(bytes,name+extension);
    const parent=await directory(io,dir), actual=await io.realpath(dir);
    if (!samePath(dir,actual)) fail('changed');
    dir=actual;
    const flags=constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0);
    for (let n=1;n<=MAX_EXPORT_NAMES;n++) {
      const filename=name+(n===1?'':' ('+n+')')+extension, file=path.join(dir,filename);
      if (!samePath(path.dirname(file),dir) || !validFile(file,codec)) fail('unsafe');
      await directory(io,dir,parent);
      active();
      let handle;
      try { handle=await io.open(file,flags,0o600); }
      catch (error) {
        if (error.code==='EEXIST') continue;
        throw error;
      }
      let id,complete=false;
      try {
        try {
          const opened=await handle.stat({bigint:true});
          regular(opened); id=idOf(opened);
          await directory(io,dir,parent);
          if (!idMatches(await statAt(io,file),id) || !samePath(await io.realpath(file),file)) fail('changed');
          active();
          await handle.writeFile(bytes);
          await handle.sync();
          const written=await handle.stat({bigint:true});
          regular(written);
          if (written.size!==BigInt(bytes.length)) fail('io');
        } finally { await handle.close(); }
        complete=true;
        await directory(io,dir,parent);
        await syncDirectory(io,dir);
        // bind's reviewed-file path rechecks this exact identity and digest
        // before and after issuing a private grant. It never returns a path.
        const link=await bind(file,{id,directory:parent,hash:digest(bytes),active});
        return {...link,folderLabel:path.basename(dir)};
      } finally {
        if (!complete && id) {
          await directory(io,dir,parent);
          await removeOwned(io,file,id);
        }
      }
    }
    fail('io');
  }
  async function storedBackup(meta,backup) {
    const file=path.join(root,backupName(meta.target,backup.slot));
    const stored=await readFile(io,file,codec.maxBytes,'recovery');
    if (stored.hash!==backup.hash) fail('recovery');
    codec.read(stored.bytes,path.basename(meta.file));
    return stored.bytes;
  }
  async function publishStage(stage,meta,live,pending) {
    await renameWhenAvailable(io,stage,meta.file,async()=>{
      const ready=await readFile(io,stage,codec.maxBytes,'recovery');
      if (!idMatches(ready.stat,pending.stage) || ready.hash!==pending.receipt.hash) fail('changed');
      const latest=await current(meta);
      if (!sameVersion(latest.stat,live.stat) || latest.hash!==live.hash) fail('changed');
    });
  }
  async function change(target,expectedHash,input,operationId,kind) {
    if (!isHash(expectedHash) || !isOperation(operationId)) fail('invalid');
    const {meta,live}=await open(target);
    const filename=path.basename(meta.file), original=codec.read(live.bytes,filename);
    if (meta.recent.includes(operationId)) {
      const old=meta.receipt;
      if (!old || old.operationId!==operationId || old.kind!==kind || old.previousHash!==expectedHash
          || old.hash!==live.hash || (kind==='write' && !codec.matches(original,input))) fail('changed');
      return snapshot(meta,live,original);
    }
    const observed=seen.get(target);
    if (expectedHash!==live.hash || (observed?.hash===live.hash && !idMatches(live.stat,observed.id))) fail('changed');
    if (kind==='restore' && (!meta.backup || meta.receipt?.hash!==live.hash ||
        (codec.allowRestore && !codec.allowRestore(meta.receipt)))) fail('no-backup');
    const bytes=kind==='restore' ? await storedBackup(meta,meta.backup)
      : codec.matches(original,input) ? live.bytes : codec.encode(input,live.bytes,filename);
    if (bytes.length>codec.maxBytes) fail('too-large');
    const receipt={operationId,kind,previousHash:live.hash,hash:digest(bytes)};
    const pending={receipt,nonce:randomUUID(),stage:null,backup:null};
    if (receipt.hash===live.hash) {
      pending.backup=meta.receipt?.hash===live.hash ? meta.backup : null;
      const latest=await current(meta);
      if (!sameVersion(latest.stat,live.stat) || latest.hash!==live.hash) fail('changed');
      const next=complete(meta,pending);
      await save(next);
      await retireBackup(target,meta.backup,next.backup);
      const verified=await current(meta);
      if (verified.hash!==receipt.hash) fail('changed');
      return snapshot(next,verified);
    }
    if (kind==='write') {
      pending.backup={slot:meta.backup?.slot===0 ? 1 : 0,hash:live.hash};
      const file=path.join(root,backupName(target,pending.backup.slot));
      await privateWrite(io,file,live.bytes);
      await storedBackup(meta,pending.backup);
    }
    const dir=path.dirname(meta.file);
    const stage=path.join(dir,stageName(codec,target,pending.nonce)), journal={...meta,pending};
    await save(journal);
    await directory(io,dir,meta.directory);
    const handle=await io.open(stage,'wx',0o600);
    let next;
    try {
      try {
        pending.stage=idOf(await handle.stat({bigint:true}));
        await save(journal);
        await handle.writeFile(bytes);
        await handle.chmod(Number(live.stat.mode & 0o777n));
        await handle.sync();
      } finally { await handle.close(); }
      await publishStage(stage,meta,live,pending);
      await syncDirectory(io,dir);
      next=complete(meta,pending);
      await save(next);
      await retireBackup(target,meta.backup,next.backup);
    } finally {
      await directory(io,dir,meta.directory);
      await removeOwned(io,stage,pending.stage);
    }
    // Re-read after receipt persistence and cleanup, which can overlap another editor's save.
    const published=await current(meta);
    if (published.hash!==receipt.hash) fail('changed');
    return snapshot(next,published);
  }
  return {
    bind: file=>serial(()=>bind(file)),
    async quickExport(dir,name,extension,input,active=()=>{}) {
      if (!types.isUint8Array(input) || !input.byteLength || typeof active!=='function')
        throw asPublicError(codec.kind,'invalid');
      if (input.byteLength>codec.maxBytes) throw asPublicError(codec.kind,'too-large');
      const bytes=Buffer.from(input);
      return serial(()=>createExport(dir,name,extension,bytes,active),'normal',active);
    },
    reveal:(target,show)=>serial(async()=>{
      const meta=await load(target);
      await current(meta);
      show(meta.file);
      return true;
    },'inspect'),
    bindReviewed:(file,review)=>serial(()=>bind(file,review),'grant',()=>{
      if(!review || !validId(review.id) || !validId(review.directory) || !isHash(review.hash) ||
        typeof review.active!=='function')fail('invalid');
      review.active();
    }),
    // The overview cannot finish or discard an interrupted single-work write.
    location:target=>serial(async()=>{
      const {file,directory:parent}=await load(target);
      return {file,directory:parent};
    },'inspect'),
    matchingTargets:slot=>serial(async()=>{
      const targets=[];
      for await(const grant of grants())if(await sharesSlot(io,grant,slot))targets.push(grant.target);
      return targets;
    },'inspect'),
    peek:target=>serial(async()=>{
      const meta=await load(target),live=await current(meta);
      return {name:path.basename(meta.file),hash:live.hash,bytes:live.bytes,pending:!!meta.pending};
    },'inspect'),
    read: target=>serial(async()=>{const {meta,live}=await open(target);return snapshot(meta,live);}),
    write: (target,hash,doc,id)=>serial(()=>change(target,hash,doc,id,'write')),
    restore: (target,hash,id)=>serial(()=>change(target,hash,null,id,'restore')),
  };
}

module.exports={createFileSync,fail,publicError,directory,readSelection,idOf,fileSlot,sharesSlot,targetAliases,exportFolder};
