/* Checked snapshots and same-volume publication for a single, resolved ST profile. */
'use strict';
const path = require('node:path');
const {constants} = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const {diskPath, inspectPath, readRegular, exclusiveLink, parse, sameFile} = require('./st-profile');
const {segment} = require('../js/st-bundle');
const privateIO = require('node:fs/promises');
const {setTimeout:delay} = require('node:timers/promises');
const storyFiles = require('./story-files');

const limit = 256 * 1024 * 1024, maxFiles = 4096;
const vault = '.quilvori-st-sync', receipt = vault+'/last-transaction.json';
const progress = vault+'/in-progress.json', maxJournal = 8*1024*1024;
const story = new Map(storyFiles.flatten().map(([dest,file])=>['extensions/'+dest,file]));
const digest = bytes=>createHash('sha256').update(bytes).digest('hex');
const fail = (code,file='')=>{ throw Object.assign(new Error(code),{code,file}); };
const fingerprint = ({file,stat,hash})=>[file,stat && [String(stat.dev),String(stat.ino),String(stat.size),String(stat.mtimeNs),hash]];
const same = (a,b)=>JSON.stringify(fingerprint(a))===JSON.stringify(fingerprint(b));
const parent = name=>name.slice(0,Math.max(0,name.lastIndexOf('/')));
const key = file=>file.normalize('NFC').toLowerCase();

function validSegment(name) {
  segment(name);
  if (!name.isWellFormed()) fail('invalid-name');
  return name;
}

// Validate receipt paths just as strictly as new proposals. Backup filenames
// are never taken from disk: only the transaction UUID and numeric index vary.
function kind(file) {
  if (typeof file!=='string' || file.length>1024) fail('invalid-layout');
  const parts=file.split('/').map(validSegment);
  if (file==='settings.json') return 'settings';
  if (story.has(file)) return 'story';
  if (parts.length===2 && /\.json$/i.test(parts[1])) {
    if (parts[0]==='OpenAI Settings') return 'preset';
    if (parts[0]==='worlds' || parts[0]==='QuickReplies') return 'asset';
  }
  if (parts[0]==='characters' && (parts.length===2 && /\.png$/i.test(parts[1]) ||
      parts.length===3 && /\.(png|jpe?g|gif|webp|avif)$/i.test(parts[2]))) return 'asset';
  fail('invalid-layout');
}

async function checkStoryTarget(ctx) {
  for (const dir of ['extensions','extensions/quilvori-story']) {
    if (!await ctx.directory(dir)) return;
    const file=dir+'/.git';
    // Never follow a repository marker, even a dangling link or a worktree file.
    try { await ctx.io.lstat(ctx.absolute(file)); }
    catch (error) { if (error.code==='ENOENT') continue; throw error; }
    fail('unsafe-path',file);
  }
}

function profileFiles(io,profile,store) {
  const base=profile.directory, dirs=new Map([['',profile.stat]]), made=[];
  const absolute=file=>path.join(base,file);
  async function directory(relative,create=false) {
    let prefix='';
    await inspectPath(io,base,'dir',profile.stat);
    for (const part of relative ? relative.split('/') : []) {
      prefix=prefix ? prefix+'/'+part : part;
      const full=absolute(prefix), expected=dirs.get(prefix);
      let stat=await inspectPath(io,full,'dir',expected,true);
      if (!stat && create) {
        await io.mkdir(full,{mode:0o700});
        stat=await inspectPath(io,full,'dir',null,true);
        if (!stat) fail('unsafe-directory',prefix);
        made.push(prefix);
      }
      if (!stat) return false;
      dirs.set(prefix,stat);
    }
    return true;
  }
  async function read(file,cap=limit,discover=false) {
    const dir=parent(file), present=await directory(dir);
    const stat=present && await inspectPath(io,absolute(file),'file',null,true);
    // Resolve only paths actually matched by the filesystem. A Windows
    // directory can be case-sensitive, so never guess by folding a listing.
    if (process.platform==='win32' && present && /^(characters|worlds|QuickReplies|OpenAI Settings)\//.test(file)) {
      const parts=file.split('/');
      if (stat || parts.length===3) {
        const actual=await diskPath(io,absolute(stat ? file : dir));
        if (stat) parts[parts.length-1]=validSegment(path.basename(actual));
        if (parts.length===3) parts[1]=validSegment(path.basename(stat ? path.dirname(actual) : actual));
        const resolved=parts.join('/');
        if (resolved!==file) {
          if (!discover) fail('profile-changed',file);
          if (kind(resolved)!==kind(file)) fail('unsafe-path',file);
          file=resolved;
        }
      }
    }
    const full=absolute(file);
    if (!stat) return {file,stat:null,bytes:null,hash:null};
    if (stat.nlink!==1n) fail('unsafe-path',file);
    const bytes=await readRegular(io,full,stat,cap);
    if (!bytes) fail('size',file);
    const end=await inspectPath(io,full,'file',stat);
    if (end.size!==stat.size || end.mtimeNs!==stat.mtimeNs || end.nlink!==1n) fail('profile-changed',file);
    return {file,stat,bytes,hash:digest(bytes)};
  }
  async function verify(item) {
    const current=await read(item.file);
    if (!same(current,item)) fail('profile-changed',item.file);
  }
  async function removeDir(dir) {
    if (dirs.has(dir) && await directory(dir)) {
      await retry(async()=>{
        if (!await directory(dir)) fail('unsafe-directory',dir);
        await io.rmdir(absolute(dir));
      });
      dirs.delete(dir);
    }
  }
  function identities() {
    return [...dirs].map(([file,stat])=>[file,String(stat.dev),String(stat.ino)]);
  }
  const owner=process.platform==='win32' ? base.toLowerCase() : base;
  const identity=digest(JSON.stringify([owner,String(profile.stat.dev),String(profile.stat.ino)]));
  return {io,absolute,read,verify,directory,removeDir,identities,made,owner,identity,store};
}

const summary = record=>record ? {date:record.date,count:record.files.length,revision:record.info.hash} : null;
async function history(ctx) {
  const info=await ctx.read(receipt,maxJournal);
  if (info.hash!==(ctx.trust?.last ?? null)) fail('invalid-backup',receipt);
  if (!info.stat) return null;
  const value=parse(info.bytes,'invalid-backup');
  const hash=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
  if (value?.version!==2 || value.profile!==ctx.owner || typeof value.date!=='string' || !Number.isFinite(Date.parse(value.date)) ||
      typeof value.id!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value.id) ||
      !Array.isArray(value.files) || !value.files.length || value.files.length>maxFiles) fail('invalid-backup');
  const dir=vault+'/'+value.id, seen=new Set(), originals=[];
  if (!await ctx.directory(dir)) fail('invalid-backup');
  let remaining=limit;
  for (const [i,item] of value.files.entries()) {
    let type;
    try { type=kind(item?.file); } catch { fail('invalid-backup'); }
    if (seen.has(key(item.file)) || !hash(item.after) || (item.before!==null && !hash(item.before)) ||
        typeof item.dev!=='string' || typeof item.ino!=='string' || (type==='settings' && item.before===null)) fail('invalid-backup');
    seen.add(key(item.file));
    if (item.before===null) { originals.push(null); continue; }
    const original=await ctx.read(dir+'/'+i+'.bak',remaining);
    if (original.hash!==item.before) fail('invalid-backup',item.file);
    remaining-=original.bytes.length;
    originals.push(original);
  }
  return {id:value.id,dir,info,originals,files:value.files,date:value.date};
}

// The renderer and the selected ST profile never supply the trust store.
// Tests can use a temporary userData directory or a process-local store.
function trustStore(userData) {
  if (!userData) {
    const records=new Map();
    return {read:id=>records.get(id),write:(id,state)=>records.set(id,state)};
  }
  // Only the OS-provided root may contain aliases (8.3 names or /var).
  // Keep the directory and every file below it subject to strict checks.
  async function directory(create=false) {
    if (create) await privateIO.mkdir(userData,{recursive:true,mode:0o700});
    let rootDir;
    try { rootDir=await privateIO.realpath(userData); }
    catch (error) {
      if (!create && error.code==='ENOENT') return null;
      throw error;
    }
    const dir=path.join(rootDir,'st-sync');
    let stat=await inspectPath(privateIO,dir,'dir',null,true);
    if (!stat && create) {
      try { await privateIO.mkdir(dir,{mode:0o700}); }
      catch (error) { if (error.code!=='EEXIST') throw error; }
      stat=await inspectPath(privateIO,dir,'dir',null,true);
      if (!stat) fail('unsafe-directory');
    }
    return stat ? {dir,stat} : null;
  }
  async function inspectFile(file,expected=null) {
    const stat=await inspectPath(privateIO,file,'file',expected,true);
    if (stat && stat.nlink!==1n) fail('invalid-backup');
    return stat;
  }
  return {
    async read(id) {
      const store=await directory();
      if (!store) return null;
      const file=path.join(store.dir,id+'.json'), stat=await inspectFile(file);
      if (!stat) return null;
      const bytes=await readRegular(privateIO,file,stat,2048);
      await inspectFile(file,stat);
      return parse(bytes,'invalid-backup');
    },
    async write(id,state) {
      const {dir,stat}=await directory(true);
      const file=path.join(dir,id+'.json'), tmp=path.join(dir,randomUUID()+'.tmp');
      const previous=await inspectFile(file);
      const handle=await privateIO.open(tmp,'wx',0o600);
      let staged;
      try {
        try {
          staged=await handle.stat({bigint:true});
          await inspectFile(tmp,staged);
          await handle.writeFile(JSON.stringify(state));
          await handle.sync();
        } finally { await handle.close(); }
        await inspectPath(privateIO,dir,'dir',stat,true);
        await inspectFile(tmp,staged);
        if (await inspectFile(file,previous) && !previous) fail('profile-changed');
        await privateIO.rename(tmp,file);
      } catch (error) {
        if (staged) {
          try {
            await inspectPath(privateIO,dir,'dir',stat,true);
            await inspectFile(tmp,staged);
            await privateIO.unlink(tmp);
          } catch { /* Never unlink a replacement. */ }
        }
        throw error;
      }
    },
  };
}

async function retry(operation) {
  for (let i=0;;i++) {
    try { return await operation(); }
    catch (error) {
      if (i>=3 || !['EBUSY','EPERM'].includes(error.code)) throw error;
      await delay(15 * 2**i);
    }
  }
}
function snapshot({stat,hash}) {
  return stat ? {dev:String(stat.dev),ino:String(stat.ino),size:String(stat.size),mtimeNs:String(stat.mtimeNs),hash} : null;
}
const matches=(item,expected)=>JSON.stringify(snapshot(item))===JSON.stringify(expected);
const dirFor=id=>vault+'/'+id;
const staging=(id,i,suffix)=>dirFor(id)+'/'+i+'.'+suffix;

async function statAt(ctx,file) {
  if (await ctx.directory(parent(file))) return inspectPath(ctx.io,ctx.absolute(file),'file',null,true);
  return null;
}
// Only private names are unlinked. Recheck identities on each Windows retry.
async function discard(ctx,file,stat) {
  await retry(async()=>{
    const found=await statAt(ctx,file);
    if (!found || !sameFile(found,stat)) fail('profile-changed',file);
    await ctx.io.unlink(ctx.absolute(file));
  });
}

async function putBack(ctx,from,to,stat) {
  const current=await statAt(ctx,from);
  if (!current || !sameFile(current,stat) || current.nlink!==1n || !await ctx.directory(parent(to))) fail('profile-changed',from);
  await exclusiveLink(ctx.io,ctx.absolute(from),ctx.absolute(to));
  await discard(ctx,from,current);
}

// Claim first, then compare the object we actually displaced. A writer may
// have replaced it between the preflight and rename, even with identical bytes.
async function claim(ctx,file,isolated,expected) {
  if (await statAt(ctx,isolated) || !await ctx.directory(parent(file))) fail('profile-changed',file);
  await ctx.io.rename(ctx.absolute(file),ctx.absolute(isolated));
  try {
    if (matches(await ctx.read(isolated),expected)) return;
  } catch { /* An unexpected or unreadable file must not be discarded. */ }
  try { await putBack(ctx,isolated,file,await statAt(ctx,isolated)); }
  catch { fail('profile-changed',isolated); }
  fail('profile-changed',file);
}

// A crash after link and before unlink leaves exactly two names. Permit only
// those two, with the trusted identity and contents. All ordinary reads still
// require nlink=1.
async function releaseAlias(ctx,alias,target,expected) {
  const stat=await statAt(ctx,alias);
  if (!stat || stat.nlink===1n) return;
  const other=await statAt(ctx,target);
  if (stat.nlink!==2n || !other || !sameFile(stat,other)) fail('unsafe-path',alias);
  const bytes=await readRegular(ctx.io,ctx.absolute(alias),stat,limit);
  if (!bytes || !matches({stat,hash:digest(bytes)},expected)) fail('profile-changed',alias);
  await discard(ctx,alias,stat);
}

async function removeKnown(ctx,file,expected) {
  const item=await ctx.read(file);
  if (!item.stat) return;
  if (!matches(item,expected)) fail('profile-changed',file);
  await discard(ctx,file,item.stat);
}

// Derive the actual state from authenticated identities, never from a status
// flag: a process may have stopped immediately before updating the flag.
async function unwind(ctx,id,i,{file,before,after}) {
  const staged=staging(id,i,'new'), saved=staging(id,i,'bak');
  await releaseAlias(ctx,staged,file,after);
  await releaseAlias(ctx,saved,file,before);
  const old=await ctx.read(saved), current=await ctx.read(file);
  if (before && !old.stat && !current.stat) fail('recovery-needed',saved);
  if (old.stat && !matches(old,before)) fail('profile-changed',saved);
  if (after && matches(current,after)) {
    if (before && !old.stat) fail('recovery-needed',saved);
    await claim(ctx,file,staged,after);
  } else if (old.stat && current.stat) fail('profile-changed',saved);
  if (old.stat) await putBack(ctx,saved,file,old.stat);
  await removeKnown(ctx,staged,after);
}

async function finish(ctx,journal,marker,committed) {
  const {id,files,prior}=journal, all=[...files,journal.receipt];
  if (committed) {
    // A cleanup retry may run long after publication. Verify the entire
    // surviving rollback point (or restored targets on undo) before retiring
    // any older copies. Only disposable files may already be absent.
    await ctx.verify(marker);
    if (!matches(await ctx.read(receipt,maxJournal),journal.receipt.after)) fail('recovery-needed',receipt);
    if (!journal.undo && !await ctx.directory(dirFor(id))) fail('recovery-needed',dirFor(id));
    for (const [i,row] of files.entries()) {
      const file=journal.undo ? row.file : staging(id,i,'bak');
      if (!matches(await ctx.read(file),journal.undo ? row.after : row.before)) fail('recovery-needed',file);
    }
    const retired=[];
    if (prior) {
      for (const [i,item] of prior.backups.entries()) {
        if (item) retired.push([staging(prior.id,i,'bak'),item]);
      }
    }
    for (const [i,row] of all.entries()) {
      if (journal.undo || i===files.length) retired.push([staging(id,i,'bak'),row.before]);
    }
    for (const [file,expected] of retired) {
      const item=await ctx.read(file);
      if (item.stat && !matches(item,expected)) fail('recovery-needed',file);
    }
    for (const [file,expected] of retired) await removeKnown(ctx,file,expected);
    if (prior && await ctx.directory(dirFor(prior.id))) await ctx.removeDir(dirFor(prior.id));
  } else if (ctx.trust.phase!=='aborted') {
    let failure;
    for (let i=all.length-1;i>=0;i--) {
      try { await unwind(ctx,id,i,all[i]); }
      catch (error) { failure ||= error; }
    }
    if (failure) throw failure;
    await ctx.store.write(ctx.identity,{...ctx.trust,phase:'aborted'});
  }
  if ((!committed || journal.undo) && await ctx.directory(dirFor(id))) await ctx.removeDir(dirFor(id));
  await ctx.verify(marker);
  await discard(ctx,progress,marker.stat);
}

// Mutable, fixed-width progress flags are diagnostic. The private digest
// authenticates every other field, including the recovery names and hashes.
const journalHash=value=>digest(JSON.stringify(value,(key,v)=>key==='state'?'ready':v));
async function interrupted(ctx,profile,users,recover) {
  ctx.trust=await ctx.store.read(ctx.identity);
  const marker=await ctx.read(progress,maxJournal);
  if (!marker.stat && ctx.trust?.phase!=='active') {
    if (recover!==undefined) fail('profile-changed');
    return null;
  }
  const result={ok:false,code:'recovery-needed',file:progress,user:profile.user,users};
  if (!marker.stat) return result;
  let journal;
  try { journal=parse(marker.bytes,'invalid-backup'); } catch { return result; }
  if (!ctx.trust || journalHash(journal)!==ctx.trust.pending || journal.profile!==ctx.owner) return result;
  const committed=ctx.trust.phase==='committed', count=journal.files.length;
  if (recover===undefined) return {...result,recovery:{revision:marker.hash,count,committed}};
  if (recover!==marker.hash) fail('profile-changed');
  try { await finish(ctx,journal,marker,committed); }
  catch (err) { return {...result,file:err.file || progress}; }
  return {ok:true,count,committed};
}

// Prepare the new bytes before touching any target. Each original moves to
// its own same-volume .bak name, retaining its inode even if we have to abort.
async function transact(ctx,previous,changes,watched,undo=false) {
  if (!changes.length) return {ok:true,count:0,last:summary(previous)};
  const {io,absolute,owner:profile}=ctx, id=randomUUID(), dir=dirFor(id);
  const date=new Date().toISOString(), pending=new Map();
  const prior=previous ? {id:previous.id,backups:previous.originals.map(item=>item && snapshot(item))} : null;
  const journal={version:2,id,date,profile,undo,prior,files:[]};
  let active=false, marker, record;

  async function stage(file,bytes) {
    if (!bytes) return null;
    if (!await ctx.directory(parent(file))) fail('unsafe-directory');
    const handle=await io.open(absolute(file),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|(constants.O_NOFOLLOW||0),0o600);
    try {
      pending.set(file,await handle.stat({bigint:true}));
      await handle.writeFile(bytes);
      await handle.sync();
    } finally { await handle.close(); }
    const item=await ctx.read(file);
    if (!item.stat || !sameFile(item.stat,pending.get(file)) || item.hash!==digest(bytes)) fail('profile-changed',file);
    return item;
  }
  async function prepare(i,before,bytes) {
    const next=await stage(staging(id,i,'new'),bytes);
    return {file:before.file,before:snapshot(before),after:next && snapshot(next),state:'ready'};
  }
  async function publish({file,before,after},index,mark) {
    const source=staging(id,index,'new'), saved=staging(id,index,'bak');
    if (!await ctx.directory(dir) || !await ctx.directory(parent(file))) fail('unsafe-directory',file);
    const next=await ctx.read(source);
    if (!matches(next,after) || !matches(await ctx.read(file),before)) fail('profile-changed',file);
    if (!undo && story.has(file)) await checkStoryTarget(ctx);
    if (before) {
      await claim(ctx,file,saved,before);
      await mark('moved');
      if (!undo && story.has(file)) await checkStoryTarget(ctx);
    }
    if (after) {
      await exclusiveLink(io,absolute(source),absolute(file));
      await discard(ctx,source,next.stat);
    }
    if (!matches(await ctx.read(file),after)) fail('profile-changed',file);
    await mark('wrote');
  }

  try {
    if (await ctx.directory(dir)) fail('unsafe-directory');
    await ctx.directory(dir,true);
    // Reserve the profile before creating any staged assets. If preparation
    // itself fails and a file stays locked, even this early state remains
    // discoverable. No automated recovery is offered without a trusted plan.
    const preparing=Buffer.from(JSON.stringify({version:2,id,date,profile,phase:'staging'}));
    marker=await stage(progress,preparing);
    for (const [i,{before,bytes}] of changes.entries()) {
      journal.files.push(await prepare(i,before,bytes));
    }
    if (!undo) {
      const files=journal.files.map(({file,before,after})=>({file,before:before?.hash ?? null,
        after:after.hash,dev:after.dev,ino:after.ino}));
      record=Buffer.from(JSON.stringify({version:2,id,date,profile,files}));
      if (record.length>maxJournal) fail('size');
    }
    const last=previous?.info ?? {file:receipt,stat:null,hash:null};
    journal.receipt=await prepare(changes.length,last,record);
    const bytes=Buffer.from(JSON.stringify(journal));
    if (bytes.length>maxJournal) fail('size');
    await ctx.verify(marker);
    const handle=await io.open(absolute(progress),constants.O_WRONLY|(constants.O_NOFOLLOW||0));
    try {
      const stat=await handle.stat({bigint:true});
      if (!sameFile(stat,marker.stat) || stat.nlink!==1n) fail('unsafe-path',progress);
      await handle.writeFile(bytes);
      await handle.sync();
      ctx.trust={last:last.hash,pending:journalHash(journal),phase:'active'};
      await ctx.store.write(ctx.identity,ctx.trust);
      active=true;
      for (const {before} of changes) await ctx.directory(parent(before.file),true);
      for (const item of watched) await ctx.verify(item);
      await ctx.verify(last);

      // One fixed-width update per transition avoids rewriting a multi-MiB
      // manifest for each file. All bytes except the flags are immutable.
      let offset=0;
      async function mark(state) {
        if ((await handle.write(state,offset,'utf8')).bytesWritten!==state.length) fail('write-failed');
        await handle.sync();
      }
      const written=new Set();
      for (const [i,row] of [...journal.files,journal.receipt].entries()) {
        const pos=bytes.indexOf('"state":"ready"',offset);
        if (pos<0) fail('write-failed');
        offset=pos+'"state":"'.length;
        if (i===changes.length || (!undo && row.file==='settings.json' && i>0)) {
          // Verify installed files and untouched dependencies immediately
          // before enabling their settings, and again before the receipt.
          for (let j=0;j<i;j++) {
            const item=journal.files[j];
            if (!matches(await ctx.read(item.file),item.after) ||
                !matches(await ctx.read(staging(id,j,'bak')),item.before)) fail('profile-changed',item.file);
          }
          for (const item of watched) if (!written.has(item.file)) await ctx.verify(item);
        }
        await publish(row,i,mark);
        written.add(row.file);
      }
    } finally { await handle.close(); }
    const current=await ctx.read(progress,maxJournal);
    if (!current.stat || !sameFile(current.stat,marker.stat) ||
        journalHash(parse(current.bytes,'invalid-backup'))!==ctx.trust.pending) fail('invalid-backup',progress);
    marker=current;
    await ctx.store.write(ctx.identity,{...ctx.trust,phase:'committed',last:record ? digest(record) : null});
  } catch (error) {
    try {
      if (active) {
        const state=await ctx.read(progress,maxJournal);
        if (!state.stat || !sameFile(state.stat,marker.stat) ||
            journalHash(parse(state.bytes,'invalid-backup'))!==ctx.trust.pending) fail('profile-changed',progress);
        await finish(ctx,journal,state,false);
      } else {
        for (const [file,stat] of pending) if (file!==progress) await discard(ctx,file,stat);
        if (pending.has(progress)) await discard(ctx,progress,pending.get(progress));
      }
      for (const name of ctx.made.reverse()) {
        try { await ctx.removeDir(name); }
        catch (err) { if (!['ENOTEMPTY','EEXIST'].includes(err.code)) throw err; }
      }
    } catch (cleanup) {
      if (error.code==='profile-changed') {
        if (error.file?.startsWith(dir+'/')) throw error;
        if (cleanup.file?.startsWith(dir+'/')) fail('profile-changed',cleanup.file);
      }
      fail('recovery-needed',pending.has(progress) ? progress : cleanup.file || dir);
    }
    throw error;
  }

  try { await finish(ctx,journal,marker,true); }
  catch (error) { fail('recovery-needed',error.file || progress); }
  const last=undo ? null : {date,count:changes.length,revision:digest(record)};
  return {ok:true,count:changes.length,last,cleanup:false};
}
module.exports={profileFiles,history,summary,transact,limit,maxFiles,kind,validSegment,key,story,
  fail,digest,fingerprint,trustStore,interrupted,checkStoryTarget};
