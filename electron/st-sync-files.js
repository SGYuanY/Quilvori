/* Checked snapshots and same-volume publication for a single, resolved ST profile. */
'use strict';
const path = require('node:path');
const {constants} = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const {inspectPath, readRegular, exclusiveLink} = require('./st-profile');
const {segment} = require('../js/st-bundle');
const storyFiles = require('./story-files');

const limit = 256 * 1024 * 1024, maxFiles = 4096;
const vault = '.quilvori-st-sync', receipt = vault+'/last-transaction.json';
const story = new Map(storyFiles.map(file=>['extensions/quilvori-story/'+path.basename(file),file]));
const digest = bytes=>createHash('sha256').update(bytes).digest('hex');
const fail = (code,file='')=>{ throw Object.assign(new Error(code),{code,file}); };
const fingerprint = ({file,stat,hash})=>[file,stat && [String(stat.dev),String(stat.ino),String(stat.size),String(stat.mtimeNs),hash]];
const same = (a,b)=>JSON.stringify(fingerprint(a))===JSON.stringify(fingerprint(b));
const parent = name=>name.slice(0,Math.max(0,name.lastIndexOf('/')));
const key = file=>file.normalize('NFC').toLowerCase();

// Preserve numeric literals from unknown settings even when the native number
// would round or overflow. Keep ordinary numeric IDs comparable to string IDs.
function preserveNumber(field,value,{source}) {
  if (typeof value!=='number' || String(value)===source) return value;
  if (Number.isSafeInteger(value) && ['id','identifier','character_id'].includes(field)) {
    const [digits,exponent='0']=source.toLowerCase().split('e');
    const fraction=digits.split('.')[1] || '';
    const places=fraction.length-Number(exponent);
    if (places<=0 || !/[1-9]/.test(digits.replace('.','').slice(-places))) return value;
  }
  return JSON.rawJSON(source);
}
function parse(bytes,code) {
  try {
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    return JSON.parse(text,code==='invalid-backup' ? undefined : preserveNumber);
  }
  catch { fail(code); }
}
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
  if (parts.length===2 && parts[1].endsWith('.json')) {
    if (parts[0]==='OpenAI Settings') return 'preset';
    if (parts[0]==='worlds' || parts[0]==='QuickReplies') return 'asset';
  }
  if (parts[0]==='characters' && (parts.length===2 && parts[1].endsWith('.png') ||
      parts.length===3 && /\.(png|jpe?g|gif|webp|avif)$/i.test(parts[2]))) return 'asset';
  fail('invalid-layout');
}

function profileFiles(io,profile) {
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
  async function read(file,cap=limit) {
    const full=absolute(file);
    const stat=await directory(parent(file)) && await inspectPath(io,full,'file',null,true);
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
      await io.rmdir(absolute(dir));
      dirs.delete(dir);
    }
  }
  function identities() {
    return [...dirs].map(([file,stat])=>[file,String(stat.dev),String(stat.ino)]);
  }
  return {io,absolute,read,verify,directory,removeDir,identities,made};
}

const summary = record=>record ? {date:record.date,count:record.files.length,revision:record.info.hash} : null;
async function history(ctx) {
  const info=await ctx.read(receipt,8*1024*1024);
  if (!info.stat) return null;
  const value=parse(info.bytes,'invalid-backup');
  const hash=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
  if (value?.version!==1 || typeof value.date!=='string' || !Number.isFinite(Date.parse(value.date)) ||
      typeof value.id!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value.id) ||
      !Array.isArray(value.files) || !value.files.length || value.files.length>maxFiles) fail('invalid-backup');
  const dir=vault+'/'+value.id, seen=new Set(), originals=[];
  if (!await ctx.directory(dir)) fail('invalid-backup');
  let remaining=limit;
  for (const [i,item] of value.files.entries()) {
    let type;
    try { type=kind(item?.file); } catch { fail('invalid-backup'); }
    if (seen.has(key(item.file)) || !hash(item.after) || (item.before!==null && !hash(item.before)) ||
        (type==='settings' && item.before===null)) fail('invalid-backup');
    seen.add(key(item.file));
    if (item.before===null) { originals.push(null); continue; }
    const original=await ctx.read(dir+'/'+i+'.bak',remaining);
    if (original.hash!==item.before) fail('invalid-backup',item.file);
    remaining-=original.bytes.length;
    originals.push(original);
  }
  return {dir,info,originals,files:value.files,date:value.date};
}

// Prepare both directions before publishing. Updates use atomic rename, new
// names use exclusive links. A rollback is itself a reversible transaction.
async function transact(ctx,previous,changes,watched,undo=false) {
  if (!changes.length) return {ok:true,count:0,last:summary(previous)};
  const {io,absolute}=ctx, id=randomUUID(), dir=vault+'/'+id;
  const pending=new Map(), published=[], retained=new Set();
  const journal={version:1,id,date:new Date().toISOString(),
    files:changes.map(({before,bytes})=>({file:before.file,before:before.hash,after:bytes && digest(bytes)}))};

  async function stage(name,bytes) {
    if (!bytes) return null;
    await ctx.directory(dir);
    const file=dir+'/'+name;
    const handle=await io.open(absolute(file),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|(constants.O_NOFOLLOW||0),0o600);
    const item={file,hash:digest(bytes)};
    try {
      item.stat=await handle.stat({bigint:true});
      pending.set(file,item);
      await handle.writeFile(bytes);
      await handle.sync();
      item.stat=await handle.stat({bigint:true});
    } finally { await handle.close(); }
    await ctx.verify(item);
    return item;
  }

  async function discard(item) {
    if (!await ctx.directory(parent(item.file))) fail('unsafe-directory');
    await inspectPath(io,absolute(item.file),'file',item.stat);
    await io.unlink(absolute(item.file));
    pending.delete(item.file);
  }

  async function publish(before,source,reverse) {
    const {file}=before;
    if (!await ctx.directory(dir) || !await ctx.directory(parent(file))) fail('unsafe-directory',file);
    if (reverse) await ctx.verify(reverse);
    if (source) await ctx.verify(source);
    await ctx.verify(before);
    const to=absolute(file);
    if (!source) {
      await io.unlink(to);
    } else if (before.stat) {
      await io.rename(absolute(source.file),to);
      pending.delete(source.file);
    } else {
      await exclusiveLink(io,absolute(source.file),to);
    }
    const after={file,stat:source?.stat ?? null,hash:source?.hash ?? null};
    if (reverse!==undefined) published.push({after,reverse,alias:!before.stat && source});
    if (source && !before.stat) await discard(source);
    await ctx.verify(after);
  }

  try {
    if (await ctx.directory(dir)) fail('unsafe-directory');
    await ctx.directory(dir,true);
    const jobs=[];
    for (const [index,{before,bytes}] of changes.entries()) {
      const reverse=await stage(index+'.bak',before.bytes);
      if (!undo && reverse) retained.add(reverse.file);
      const source=await stage(index+'.new',bytes);
      jobs.push({before,source,reverse});
    }
    const prior=previous?.info ?? {file:receipt,stat:null,hash:null};
    const record=undo ? null : await stage('next.json',Buffer.from(JSON.stringify(journal)));
    const oldRecord=await stage('prior.json',prior.bytes);
    for (const {before} of jobs) await ctx.directory(parent(before.file),true);
    // Includes untouched settings, unchanged targets and unchecked items.
    for (const item of watched) await ctx.verify(item);
    await ctx.verify(prior);
    if (!undo) await publish(prior,record,oldRecord);
    for (const {before,source,reverse} of jobs) await publish(before,source,reverse);
    const written=new Set();
    for (const {after,reverse} of published) {
      written.add(after.file);
      if (reverse) await ctx.verify(reverse);
      await ctx.verify(after);
    }
    for (const item of watched) if (!written.has(item.file)) await ctx.verify(item);
    if (undo) await publish(prior,null,oldRecord);
  } catch (error) {
    let recovery='';
    for (const {after,reverse,alias} of published.reverse()) {
      try {
        // A transient unlink failure after an exclusive link can leave our
        // own staging alias. Remove that exact inode before enforcing nlink=1.
        if (alias && pending.has(alias.file)) await discard(alias);
        await publish(after,reverse);
      }
      catch { recovery ||= after.file; }
    }
    if (recovery) fail('recovery-needed',recovery);
    for (const file of pending.values()) await discard(file);
    for (const name of ctx.made.reverse()) {
      try { await ctx.removeDir(name); }
      catch (err) { if (!['ENOTEMPTY','EEXIST'].includes(err.code)) fail('recovery-needed',name); }
    }
    throw error;
  }

  // Only files from the verified previous receipt are eligible for pruning.
  // Never recursively remove an untrusted path or touch an unrelated file.
  let cleanup=false;
  try {
    for (const item of pending.values()) if (!retained.has(item.file)) await discard(item);
    if (undo) await ctx.removeDir(dir);
    if (previous) {
      for (const item of previous.originals) if (item) {
        await ctx.verify(item);
        await discard(item);
      }
      await ctx.removeDir(previous.dir);
    }
  } catch { cleanup=true; }
  const last=undo ? null : {date:journal.date,count:changes.length,revision:published[0].after.hash};
  return {ok:true,count:changes.length,last,cleanup};
}
module.exports={profileFiles,history,summary,transact,limit,maxFiles,kind,validSegment,key,story,parse,fail,digest,fingerprint};
