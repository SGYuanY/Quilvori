/* Native SillyTavern sync. Only summaries and revision tokens cross IPC. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {inspectPath,resolveTarget,busy,sameFile,parse,encodeJson} = require('./st-profile');
const {profileFiles,history,summary,transact,limit,maxFiles,kind,validSegment,key,story,trustStore,interrupted,fail,digest,fingerprint} = require('./st-sync-files');
const bundle = require('../js/st-bundle');
const merge = require('../js/st-sync-merge');
const settings='settings.json', folder='OpenAI Settings';
const errors=new Set(['invalid-profile','unsafe-path','unsafe-directory','invalid-settings','invalid-preset',
  'invalid-file','invalid-name','invalid-layout','size','duplicate','unsupported-filesystem','profile-changed',
  'rollback-conflict','invalid-backup','recovery-needed','target-busy']);

const localStore=trustStore();
async function access(input,io,action,run,store=localStore,recover) {
  let lock;
  try {
    const location=typeof input==='string' ? input : input?.path;
    if (typeof location!=='string') fail('invalid-profile');
    const raw=location.trim().replace(/^"([^"]+)"$/,'$1');
    if (!path.isAbsolute(raw) || /(?:^|[\\/])\.\.?(?:[\\/]|$)|\0/.test(raw) ||
        (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(raw))) fail('invalid-profile');
    const result=await resolveTarget(input,io,true);
    if (!result.ok) return result;
    const {profile,users}=result;
    validSegment(profile.user);
    const chain=[];
    for (let dir=profile.directory; path.dirname(dir)!==dir; dir=path.dirname(dir)) chain.push(dir);
    for (const dir of chain.reverse()) {
      if (!await inspectPath(io,dir,'dir')) fail('unsafe-directory');
    }
    const id=process.platform==='win32' ? profile.directory.toLowerCase() : profile.directory;
    if (busy.has(id)) fail('target-busy');
    if (action==='apply' || action==='rollback') { busy.add(id); lock=id; }
    const ctx=profileFiles(io,profile,store);
    const recovery=await interrupted(ctx,profile,users,recover);
    if (recovery) return recovery;
    const previous=await history(ctx);
    return await run(ctx,profile,users,previous);
  } catch (error) {
    let code=error.code;
    if (['EXDEV','ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(code)) code='unsupported-filesystem';
    if (['EEXIST','ENOENT','ENOTDIR'].includes(code)) code='profile-changed';
    if (action==='apply' && code==='invalid-profile') code='profile-changed';
    if (!errors.has(code)) code=lock?'write-failed':'read-failed';
    return {ok:false,code,...(typeof error.file==='string' && error.file ? {file:error.file} : {})};
  } finally { if (lock) busy.delete(lock); }
}

async function readSettings(ctx,profile) {
  const current=await ctx.read(settings);
  if (!current.stat || !sameFile(current.stat,profile.settingsStat)) fail('profile-changed',settings);
  return current;
}
function documentOf(item,code) {
  const data=parse(item.bytes,code);
  if (!data || typeof data!=='object' || Array.isArray(data) || JSON.isRawJSON(data)) fail(code,item.file);
  return data;
}
function inspect(input,io=fs,store) {
  return access(input,io,'inspect',async(ctx,profile,users,previous)=>{
    documentOf(await readSettings(ctx,profile),'invalid-settings');
    const presets=[];
    if (await ctx.directory(folder)) {
      const entries=await io.readdir(ctx.absolute(folder),{withFileTypes:true});
      for (const entry of entries) {
        if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.json')) continue;
        try { validSegment(entry.name); } catch { continue; }
        const stat=await inspectPath(io,ctx.absolute(folder+'/'+entry.name),'file');
        if (stat?.nlink===1n) presets.push(entry.name);
      }
      await ctx.directory(folder);
    }
    return {ok:true,user:profile.user,users,presets:presets.sort(),last:summary(previous)};
  },store);
}

async function proposal(payload) {
  const {files=[],regex=[],presets=[],mode='standalone',presetFile='',story:install=false}=payload || {};
  if (![files,regex,presets].every(Array.isArray) || typeof install!=='boolean' ||
      !['inject','standalone'].includes(mode) || typeof presetFile!=='string') fail('invalid-layout');
  const count=files.length+regex.length+presets.length+presets.reduce((n,p)=>n+(p?.blocks?.length || 0)+(p?.disabledIdentifiers?.length || 0),0);
  if (count>maxFiles) fail('size');
  let json;
  try { json=JSON.stringify({regex,presets,mode,presetFile,install}); } catch { fail('invalid-file'); }
  let total=Buffer.byteLength(json);
  if (total>limit) fail('size');
  const names=new Set(), jobs=[];
  function add(file,job) {
    const type=kind(file);
    if (names.has(key(file))) fail('duplicate',file);
    names.add(key(file));
    if (job.bytes) {
      total+=job.bytes.byteLength;
      if (total>limit) fail('size');
    }
    jobs.push({file,type,...job});
  }
  if (files.some(f=>f?.path?.startsWith?.('characters/'))) bundle.validateFiles(files);
  for (const f of files) {
    if (kind(f?.path)!=='asset') fail('invalid-layout');
    if (!(f.bytes instanceof Uint8Array) || !f.bytes.byteLength) fail('invalid-file',f.path);
    // Recheck the incoming bytes in the main process, including images
    // supplied directly over IPC without the editor's export checks.
    bundle.checkContent(f);
    add(f.path,{bytes:Buffer.from(f.bytes)});
  }
  if (install) {
    // The renderer can request the kit, never supply code or select source files.
    for (const [file,source] of story) {
      const text=await fs.readFile(path.join(__dirname,'..',source),'utf8');
      add(file,{bytes:Buffer.from(text.replaceAll('\r\n','\n'))});
    }
  }
  if (presets.length && mode==='inject') {
    if (!validSegment(presetFile).endsWith('.json')) fail('invalid-preset');
    add(folder+'/'+presetFile,{presets,mode});
  } else for (const preset of presets) {
    const file=bundle.portableStem(preset?.name,'preset')+'.json';
    add(folder+'/'+file,{presets:[preset],mode});
  }
  if (regex.length) add(settings,{regex});
  if (jobs.length>maxFiles) fail('size');
  return {jobs,request:digest(json)};
}

function differences(job,before) {
  if (job.bytes) {
    let bytes=job.bytes, replaceCard=false;
    if (before.stat && /^characters\/[^/]+\.png$/.test(job.file) && before.hash!==digest(bytes)) {
      const merged=bundle.mergeCardPng(before.bytes,bytes);
      if (merged.ok) bytes=Buffer.from(merged.bytes.buffer,merged.bytes.byteOffset,merged.bytes.length);
      else replaceCard=true;
    }
    const state=before.stat ? before.hash===digest(bytes) ? 'unchanged' : 'update' : 'create';
    return {items:[{key:'file',name:path.basename(job.file),state,replaceCard}],output:()=>bytes};
  }
  if (job.mode==='inject' && !before.stat) fail('invalid-preset',job.file);
  const original=before.stat ? documentOf(before,job.regex?'invalid-settings':'invalid-preset') : null;
  const compute=selected=>job.regex ? merge.regex(original,job.regex,selected)
    : merge.preset(original,job.presets,job.mode,selected);
  const result=compute();
  return {items:result.items,output(selected) {
    const data=selected.size===result.items.length ? result.data : compute(selected).data;
    if (!data) fail('invalid-file',job.file);
    return encodeJson(data,before.bytes);
  }};
}

async function scan(ctx,profile,previous,payload,options) {
  const {jobs,request}=await proposal(payload);
  const current=await readSettings(ctx,profile);
  let remaining=limit-current.bytes.length;
  const watched=[current];
  for (const job of jobs) {
    job.before=job.file===settings ? current : await ctx.read(job.file,remaining);
    if (job.file!==settings) {
      remaining-=job.before.bytes?.length ?? 0;
      watched.push(job.before);
    }
  }
  // Bind the selected profile, directory identities, submitted data and every
  // disk snapshot, including files the user subsequently unchecks.
  const revision=digest(JSON.stringify([profile.directory,ctx.identities(),previous?.info.hash,request,
    watched.map(fingerprint),jobs.map(job=>[job.file,job.bytes && digest(job.bytes)])]));
  if (options && revision!==options.revision) fail('profile-changed');
  documentOf(current,'invalid-settings');
  const selected=options?.selected;
  if (selected!==undefined && (!Array.isArray(selected) || selected.length>maxFiles)) fail('invalid-layout');
  const checked=selected && new Set(selected);
  const items=[], changes=[];
  let size=0, storyChanged=0, storySelected=0;
  for (const [i,job] of jobs.entries()) {
    const delta=differences(job,job.before), local=new Set();
    for (const item of delta.items) {
      const id=i+'/'+item.key;
      if (items.length>=maxFiles) fail('size');
      const row={key:id,path:job.file,name:item.name,state:item.state,identifier:item.identifier};
      if (item.replaceCard) row.replaceCard=true;
      if (job.type==='story') {
        row.group='story';
        if (item.state!=='unchanged') storyChanged++;
      }
      items.push(row);
      // Only an explicit selection authorizes a whole-card replacement.
      if (item.state!=='unchanged' && (checked ? checked.has(id) : !item.replaceCard)) local.add(item.key);
    }
    if (job.type==='story') storySelected+=local.size;
    if (options && local.size) {
      const bytes=delta.output(local);
      size+=bytes.length;
      if (size>limit) fail('size');
      if (digest(bytes)!==job.before.hash) changes.push({before:job.before,bytes});
    }
  }
  if (!options) return {ok:true,items,revision,last:summary(previous)};
  if (storySelected && storySelected!==storyChanged) fail('invalid-layout');
  // Publish settings last, after all referenced files have been installed.
  return transact(ctx,previous,changes,watched);
}
function plan(input,payload,io=fs,store) {
  return access(input,io,'plan',(ctx,profile,users,previous)=>scan(ctx,profile,previous,payload),store);
}
function apply(input,payload,options,io=fs,store) {
  return access(input,io,'apply',(ctx,profile,users,previous)=>scan(ctx,profile,previous,payload,options || {}),store);
}
function rollback(input,options,io=fs,store) {
  return access(input,io,'rollback',async(ctx,profile,users,previous)=>{
    if (!previous || previous.info.hash!==options?.revision) fail('profile-changed');
    const changes=[];
    let remaining=limit;
    for (const [i,item] of previous.files.entries()) {
      const before=await ctx.read(item.file,remaining);
      if (before.hash!==item.after || String(before.stat?.dev)!==item.dev ||
          String(before.stat?.ino)!==item.ino) fail('rollback-conflict',item.file);
      remaining-=before.bytes.length;
      changes.push({before,bytes:previous.originals[i]?.bytes ?? null});
    }
    return transact(ctx,previous,changes,changes.map(row=>row.before),true);
  },store,options?.recover);
}
function createSync(userData) {
  const store=trustStore(userData);
  return {
    inspect:(target,io)=>inspect(target,io,store),
    plan:(target,payload,io)=>plan(target,payload,io,store),
    apply:(target,payload,options,io)=>apply(target,payload,options,io,store),
    rollback:(target,options,io)=>rollback(target,options,io,store),
  };
}
module.exports={inspect,plan,apply,rollback,createSync};
