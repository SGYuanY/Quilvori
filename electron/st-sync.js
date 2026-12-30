/* Native SillyTavern sync. Only summaries, revision tokens and scrubbed presets cross IPC. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {inspectPath,resolveTarget,busy,sameFile,parse,encodeJson} = require('./st-profile');
const {profileFiles,history,summary,transact,limit,maxFiles,kind,validSegment,key,story,trustStore,interrupted,fail,digest,fingerprint} = require('./st-sync-files');
const bundle = require('../js/st-bundle');
const merge = require('../js/st-sync-merge');
const {checkReplies} = require('../js/st-pack');
const settings='settings.json', folder='OpenAI Settings';
const errors=new Set(['invalid-profile','unsafe-path','unsafe-directory','invalid-settings','invalid-preset',
  'invalid-file','invalid-name','invalid-layout','size','duplicate','unsupported-filesystem','profile-changed',
  'rollback-conflict','invalid-backup','recovery-needed','target-busy','active-scripts']);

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
  const fields=['files','regex','presets','mode','presetFile','story','expressionConfig','quickReplyBindings','clearDepthPrompt'];
  if (!payload || typeof payload!=='object' || (Object.getPrototypeOf(payload)!==Object.prototype && Object.getPrototypeOf(payload)!==null) ||
      Reflect.ownKeys(payload).some(key=>!fields.includes(key))) fail('invalid-file');
  const {files=[],regex=[],presets=[],mode='standalone',presetFile='',story:install=false}=payload;
  if(Object.hasOwn(payload,'clearDepthPrompt') && typeof payload.clearDepthPrompt!=='boolean')fail('invalid-file');
  const clearDepthPrompt=payload.clearDepthPrompt===true;
  if (![files,regex,presets].every(Array.isArray) || typeof install!=='boolean' ||
      !['inject','standalone'].includes(mode) || typeof presetFile!=='string') fail('invalid-layout');
  const count=files.length+regex.length+presets.length+presets.reduce((n,p)=>n+(p?.blocks?.length || 0)+(p?.disabledIdentifiers?.length || 0),0);
  if (count>maxFiles) fail('size');
  const patch={};
  for (const field of ['expressionConfig','quickReplyBindings']) {
    if (Object.hasOwn(payload,field)) patch[field]=payload[field];
  }
  const configure=Object.keys(patch).length>0;
  let json;
  try { json=JSON.stringify({regex,presets,mode,presetFile,install,...patch,...(clearDepthPrompt && {clearDepthPrompt})}); } catch { fail('invalid-file'); }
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
  const sprites=[], replies=[];
  if (files.some(f=>f?.path?.startsWith?.('characters/'))) {
    bundle.validateFiles(files,{folderOverride:patch.expressionConfig?.folderOverride});
  }
  for (const f of files) {
    if (kind(f?.path)!=='asset') fail('invalid-layout');
    if (!(f.bytes instanceof Uint8Array) || !f.bytes.byteLength) fail('invalid-file',f.path);
    // Recheck the incoming bytes in the main process, including images
    // supplied directly over IPC without the editor's export checks.
    const doc=bundle.checkContent(f);
    const [dir,filename,image]=f.path.split('/');
    if (dir==='characters' && image) sprites.push({character:filename,name:image});
    else if (dir==='characters' && configure) patch.avatar=filename;
    // The native set name is not necessarily its sanitized filename.
    else if (dir==='QuickReplies' && configure) {
      if (patch.quickReplyBindings) checkReplies(doc);
      replies.push(doc.name);
    }
    add(f.path,{bytes:Buffer.from(f.bytes),clearDepthPrompt});
  }
  if (configure) merge.checkSettingsTargets(patch,sprites,replies);
  // Derive the authorization request here, never from a renderer flag. A
  // legacy v1 rule can move into the PNG only after all assets were checked.
  const card=jobs.find(job=>/^characters\/[^/]+\.png$/.test(job.file));
  let globals=regex, scope;
  if (card && sprites.length) {
    if (regex.length) merge.regex({},regex,new Set());
    const result=merge.scopeStickers(card.bytes,regex,sprites);
    if (result.scope) {
      card.bytes=Buffer.from(result.bytes);
      scope=card.scope=result.scope;
      globals=result.regex;
      patch.avatar=path.basename(card.file);
    }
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
  if (globals.length) patch.regex=globals;
  if (configure || globals.length || scope) add(settings,{patch,scope});
  if (jobs.length>maxFiles) fail('size');
  return {jobs,request:digest(json)};
}

function differences(job,before,original,selected) {
  if (job.bytes) {
    let bytes=job.bytes, replaceCard=false;
    if (before.stat && /^characters\/[^/]+\.png$/i.test(job.file) && before.hash!==digest(bytes)) {
      const merged=bundle.mergeCardPng(before.bytes,bytes,{clearDepthPrompt:job.clearDepthPrompt});
      if (merged.ok) bytes=Buffer.from(merged.bytes.buffer,merged.bytes.byteOffset,merged.bytes.length);
      else replaceCard=true;
    }
    if (job.scope) {
      // A merge can retain other scripts from either edition of the target.
      // Native authorization would enable every script on that card.
      for (const card of Object.values(globalThis.TAPng.cardVariants(bytes))) merge.checkStickerScope(job.scope,card);
    }
    const state=before.stat ? before.hash===digest(bytes) ? 'unchanged' : 'update' : 'create';
    return {items:[{key:'file',name:path.basename(job.file),state,replaceCard}],output:()=>bytes};
  }
  if (job.mode==='inject' && !before.stat) fail('invalid-preset',job.file);
  const {items,data}=job.patch ? merge.settings(original,job.patch,selected,job.scope)
    : merge.preset(before.stat ? documentOf(before,'invalid-preset') : null,job.presets,job.mode,selected);
  return {items,output() {
    if (!data) fail('invalid-file',job.file);
    return encodeJson(data,before.bytes);
  }};
}

// Each group is satisfied by one selected or already identical resource.
// Keys travel with the preview so the dialog can explain the exact choices
// enforced in the main process, including multiple variants of one emotion.
function dependencies(patch,files,items,prefix,scope) {
  const avatar=[...files].find(([file])=>/^characters\/[^/]+\.png$/.test(file))?.[1];
  const sprites=[], labels=new Map(), custom=new Map(), bindings=[];
  const imageKeys=new Map();
  for (const [file,id] of files) {
    const [dir,folder,image]=file.split('/');
    if (dir!=='characters' || !image) continue;
    imageKeys.set('/characters/'+encodeURIComponent(folder)+'/'+encodeURIComponent(image),id);
    if (!patch.expressionConfig) continue;
    sprites.push(id);
    // Chat-only assets can have valid legacy filenames that are not
    // registrable expression labels. They still occupy the reviewed folder.
    let label;
    try { label=key(merge.expressionLabel(image)); }
    catch (error) {
      if (error.code==='invalid-name') continue;
      throw error;
    }
    if (!labels.has(label)) labels.set(label,[]);
    labels.get(label).push(id);
  }
  for (const item of items) {
    const needs=[];
    if (item.kind==='customLabel' || item.kind==='fallbackExpression') {
      const label=key(item.name);
      if (labels.has(label)) needs.push(labels.get(label));
      if (item.kind==='customLabel') custom.set(label,prefix+item.key);
      else {
        if (custom.has(label)) needs.push([custom.get(label)]);
        if (patch.expressionConfig.folderOverride!==undefined) needs.push([prefix+'folderOverride']);
      }
    } else if (item.kind==='folderOverride') needs.push([avatar],sprites);
    else if (item.kind==='filterAvailable' && sprites.length) needs.push(sprites);
    else if (item.kind==='quickReplySet') {
      needs.push([avatar],[files.get('QuickReplies/'+bundle.quickReplyFilename(item.name))]);
      bindings.push(prefix+item.key);
    } else if (item.kind==='enableExtension') needs.push(bindings);
    else if (item.scoped) {
      needs.push([avatar]);
      const paths=new Set(scope.scripts.flatMap(script=>merge.stickerParts(script).paths));
      for (const url of paths) needs.push([imageKeys.get(url)]);
    } else if (item.kind==='regex' && item.identifier.startsWith('quilvori-sticker-')) {
      const script=patch.regex[Number(item.key.slice(1))];
      for (const [,url] of script.replaceString?.matchAll(/src="(\/characters\/[^/"]+\/[^/"]+)"/g) ?? []) {
        if (imageKeys.has(url)) needs.push([imageKeys.get(url)]);
      }
    }
    if (needs.length) item.requires=needs;
  }
  // Resolve and present the global switch after the requested bindings.
  items.sort((a,b)=>Number(a.kind==='enableExtension')-Number(b.kind==='enableExtension'));
}

async function scan(ctx,profile,previous,payload,options) {
  const {jobs,request}=await proposal(payload);
  const current=await readSettings(ctx,profile);
  let remaining=limit-current.bytes.length;
  const watched=[current];
  const patch=jobs.find(job=>job.patch)?.patch;
  for (const job of jobs) {
    job.before=job.file===settings ? current : await ctx.read(job.file,remaining,true);
    if (job.file!==settings) {
      // Bind to the exact ST avatar and sprite folder seen on disk. Keep
      // original package paths solely for matching reviewed dependencies.
      if (job.before.file!==job.file) {
        job.requested=job.file;
        job.file=job.before.file;
        const [dir,name,image]=job.file.split('/');
        if (dir==='characters' && patch) {
          if (!image && patch.avatar) patch.avatar=name;
          if (image && patch.expressionConfig?.folderOverride!==undefined) {
            patch.expressionConfig={...patch.expressionConfig,folderOverride:name};
          }
        }
      }
      remaining-=job.before.bytes?.length ?? 0;
      watched.push(job.before);
    }
  }
  // Bind the selected profile, directory identities, submitted data and every
  // disk snapshot, including files the user subsequently unchecks.
  const revision=digest(JSON.stringify([profile.directory,ctx.identities(),previous?.info.hash,request,
    watched.map(fingerprint),jobs.map(job=>[job.requested ?? job.file,job.bytes && digest(job.bytes)])]));
  if (options && revision!==options.revision) fail('profile-changed');
  const original=documentOf(current,'invalid-settings');
  const selected=options?.selected;
  if (selected!==undefined && (!Array.isArray(selected) || selected.length>maxFiles)) fail('invalid-layout');
  const choices=new Map(), files=new Map(), available=new Set();
  for (const id of selected ?? []) {
    if (typeof id!=='string' || !/^\d+\/\w+$/.test(id)) fail('invalid-layout');
    const [index,name]=id.split('/');
    if (!choices.has(index)) choices.set(index,new Set());
    choices.get(index).add(name);
  }
  const items=[], changes=[];
  let size=0, storyChanged=0, storySelected=0;
  // Native permission is per avatar. An already authorized card can start
  // using the new rules as soon as the PNG lands, even with no settings write.
  // Keep the original selection keys but publish its reviewed images first.
  const ordered=[...jobs.entries()];
  const authorized=original.extension_settings?.character_allowed_regex;
  const active=ordered.find(([,job])=>/^characters\/[^/]+\.png$/i.test(job.file) &&
    Array.isArray(authorized) && authorized.includes(path.basename(job.file)));
  if (active) {
    ordered.splice(ordered.indexOf(active),1);
    const settingsIndex=ordered.findIndex(([,job])=>job.patch);
    ordered.splice(settingsIndex<0 ? ordered.length : settingsIndex,0,active);
  }
  for (const [i,job] of ordered) {
    const checked=selected && (choices.get(String(i)) ?? new Set());
    const delta=differences(job,job.before,original,checked);
    if (job===active?.[1] && delta.items[0].state!=='unchanged') {
      const previous=job.before.stat && !delta.items[0].replaceCard ? globalThis.TAPng.cardVariants(job.before.bytes) : {};
      const required=new Set();
      for (const [edition,card] of Object.entries(globalThis.TAPng.cardVariants(delta.output()))) {
        const old=previous[edition] ?? previous.ccv3 ?? previous.chara;
        for (const url of merge.activeStickerPaths(old,card,job.scope)) {
          const file=url.slice(1).split('/').map(decodeURIComponent).join('/');
          if (!files.has(file)) fail('active-scripts',job.file);
          required.add(files.get(file));
        }
      }
      if (required.size) delta.items[0].requires=[...required].map(key=>[key]);
    }
    if (job.patch) dependencies(job.patch,files,delta.items,i+'/',job.scope);
    let write=false;
    for (const item of delta.items) {
      const id=i+'/'+item.key;
      if (items.length>=maxFiles) fail('size');
      const row={key:id,path:job.file,name:item.name,state:item.state,identifier:item.identifier};
      if (item.kind) row.kind=item.kind;
      if (item.requires) row.requires=item.requires;
      if (item.replaceCard) row.replaceCard=true;
      if (item.scoped) {
        const {scoped,manual,migrations,conflicts}=item;
        Object.assign(row,{scoped,manual,migrations,conflicts});
      }
      if (item.quickDisabled || (job.file.startsWith('QuickReplies/') &&
          Array.isArray(original.extension_settings?.disabledExtensions) &&
          original.extension_settings.disabledExtensions.includes('quick-reply'))) row.quickDisabled=true;
      if (job.type==='asset') files.set(job.requested ?? job.file,id);
      if (job.type==='story') {
        row.group='story';
        if (item.state!=='unchanged') storyChanged++;
      }
      items.push(row);
      // Whole-card replacement and disabling a different character's
      // legacy global rule require an explicit choice in this preview.
      const chosen=item.state!=='unchanged' && (checked ? checked.has(item.key) : !item.replaceCard && !item.conflicts?.length);
      const ready=!item.requires || item.requires.every(group=>group.some(key=>available.has(key)));
      if (options && chosen && !ready) fail('invalid-layout',job.file);
      if (ready && (chosen || item.state==='unchanged')) available.add(id);
      if (chosen) write=true;
    }
    if (job.type==='story' && write) storySelected++;
    if (options && write) {
      const bytes=delta.output();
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
      const before=await ctx.read(item.file,remaining,true);
      if (before.file!==item.file || before.hash!==item.after || String(before.stat?.dev)!==item.dev ||
          String(before.stat?.ino)!==item.ino) fail('rollback-conflict',item.file);
      remaining-=before.bytes.length;
      changes.push({before,bytes:previous.originals[i]?.bytes ?? null});
    }
    return transact(ctx,previous,changes,changes.map(row=>row.before),true);
  },store,options?.recover);
}
// OpenAI Settings files can carry local authentication and proxy settings.
// Pair the original with the decoder's projection only inside the main process.
const {TAChatPresets:native}=require('../js/chat-presets');
const presetLimit=16*1024*1024;
function nativePath(name){
  if(typeof name!=='string' || !/^.+\.json$/i.test(name))fail('invalid-preset');
  return folder+'/'+validSegment(name);
}
function nativeData(item){
  const original=documentOf(item,'invalid-preset');
  try{
    // st-profile preserves exact numeric literals on disk. Never pass raw
    // JSON wrappers over the bridge or round an unchanged vendor parameter.
    const source=JSON.parse(JSON.stringify(original));
    const {sanitized,stripped}=native.stripSensitiveFields(source);
    native.importNativePreset(sanitized);
    return {original,sanitized,stripped};
  }catch{fail('invalid-preset',item.file);}
}
function restoreDeviceFields(original,clean,next,location='root'){
  if(JSON.isRawJSON(original))return Object.is(clean,next)?original:next;
  // A private key embedded in a string (including an array element) is
  // replaced by an empty string in the renderer projection.
  if(typeof original==='string' && original!==clean)return original;
  if(!original || typeof original!=='object')return next;
  if(Array.isArray(original)){
    const id=location==='prompts' || location==='order'?'identifier':location==='prompt_order'?'character_id':null;
    const byId=id && Array.isArray(next)?new Map(next.map((row,i)=>[String(row?.[id]),i])):null;
    const repeated=byId && (byId.size!==next.length ||
      new Set(original.map(row=>String(row[id]))).size!==original.length);
    for(const [i,row] of original.entries()){
      // Repeated references have no unique identity beyond their position.
      // Refuse ambiguous reorders when local settings are attached.
      const j=byId && !repeated?byId.get(String(row[id])):i;
      const present=Array.isArray(next) && j!==undefined && j<next.length;
      const matched=present && (!repeated || native.sameId(row[id],next[j][id]));
      const restored=restoreDeviceFields(row,clean[i],matched?next[j]:undefined,location==='prompt_order'?'scope':'');
      // Never silently drop secrets attached to a deleted nested row, or
      // transplant them to a different prompt after a reorder.
      if(!matched && restored!==undefined)fail('invalid-preset');
      if(matched)next[j]=restored;
    }
    return next;
  }
  for(const [name,prior] of Object.entries(original)){
    if(['__proto__','constructor','prototype'].includes(name))continue;
    const hidden=!Object.hasOwn(clean,name);
    const present=next && typeof next==='object' && !Array.isArray(next) && Object.hasOwn(next,name);
    const child=location==='root' && ['prompts','prompt_order'].includes(name) ||
      location==='scope' && name==='order'?name:'';
    const value=hidden?prior:restoreDeviceFields(prior,clean[name],present?next[name]:undefined,child);
    if(value===undefined)continue;
    if(next===undefined)next={};
    if(!next || typeof next!=='object' || Array.isArray(next))fail('invalid-preset');
    next[name]=value;
  }
  return next;
}
async function nativeFile(ctx,profile,previous,name,discover=false){
  const file=nativePath(name),config=await readSettings(ctx,profile);
  documentOf(config,'invalid-settings');
  const before=await ctx.read(file,presetLimit,discover);
  const revision=digest(JSON.stringify([ctx.identity,ctx.identities(),previous?.info.hash,
    fingerprint(config),fingerprint(before)]));
  return {before,revision,watched:[config,before]};
}
function readPreset(input,presetFile,io=fs,store){
  return access(input,io,'read',async(ctx,profile,users,previous)=>{
    const {before,revision}=await nativeFile(ctx,profile,previous,presetFile);
    if(!before.stat)fail('invalid-preset');
    const {sanitized,stripped}=nativeData(before);
    return {ok:true,preset:sanitized,stripped,hash:before.hash,revision};
  },store);
}
async function nativeWrite(ctx,profile,previous,payload,options){
  const {mode,presetFile,preset,expectedHash,readRevision}=payload ?? {};
  if(!['create','overwrite'].includes(mode))fail('invalid-layout');
  // Resolve case aliases only for a new-file preview. Applying the plan
  // and reading or overwriting an existing file still require the exact path.
  const {before,revision:source,watched}=await nativeFile(ctx,profile,previous,presetFile,mode==='create' && !options);
  if(mode==='create' && before.stat)fail(options?'profile-changed':'duplicate');
  if(mode==='overwrite' && (!before.stat || expectedHash!==undefined && before.hash!==expectedHash ||
      readRevision!==undefined && source!==readRevision))fail('profile-changed');
  let output;
  try{
    const doc=native.valid(preset)?preset:native.importNativePreset(preset).preset;
    if(native.hasSensitiveData(preset))fail('invalid-preset');
    output=native.exportNativePreset(doc);
  }catch{fail('invalid-preset');}
  if(before.stat){
    const {original,sanitized}=nativeData(before);
    output=restoreDeviceFields(original,sanitized,output);
  }
  const bytes=encodeJson(output,before.bytes);
  if(bytes.length>presetLimit)fail('size');
  const hash=digest(bytes),revision=digest(JSON.stringify([source,mode,hash]));
  if(!options)return {ok:true,presetFile,mode,revision,hash:before.hash,last:summary(previous)};
  if(options.revision!==revision)fail('profile-changed');
  const changes=before.hash===hash?[]:[{before,bytes}];
  return {...await transact(ctx,previous,changes,watched),hash};
}
function planNativePreset(input,payload,io=fs,store){
  return access(input,io,'plan',(ctx,profile,users,previous)=>nativeWrite(ctx,profile,previous,payload),store);
}
function applyNativePreset(input,payload,options,io=fs,store){
  return access(input,io,'apply',(ctx,profile,users,previous)=>nativeWrite(ctx,profile,previous,payload,options || {}),store);
}
function createSync(userData) {
  const store=trustStore(userData);
  return {
    inspect:(target,io)=>inspect(target,io,store),
    readPreset:(target,file,io)=>readPreset(target,file,io,store),
    planNativePreset:(target,payload,io)=>planNativePreset(target,payload,io,store),
    applyNativePreset:(target,payload,options,io)=>applyNativePreset(target,payload,options,io,store),
    plan:(target,payload,io)=>plan(target,payload,io,store),
    apply:(target,payload,options,io)=>apply(target,payload,options,io,store),
    rollback:(target,options,io)=>rollback(target,options,io,store),
  };
}
module.exports={inspect,plan,apply,rollback,readPreset,planNativePreset,applyNativePreset,createSync};
