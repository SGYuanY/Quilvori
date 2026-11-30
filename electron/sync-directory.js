/* Read-only inventory of one native picker selection. Only confirmation issues a single-file grant. */
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {directory,readSelection,idOf}=require('./sync-file');
const {MAX_BYTES:cardLimit}=require('./card-sync');
const {MAX_BYTES:worldLimit}=require('./world-sync');

const sources=new Map([
  ['characters',{folder:'characters',accept:/\.(png|json)$/i,limit:cardLimit}],
  ['worldBooks',{folder:'worlds',accept:/\.json$/i,limit:worldLimit}],
]);
const fault=code=>Object.assign(new Error(code),{code});
const sameId=(left,right)=>left.dev===right.dev && left.ino===right.ino;
function publicError(error) {
  const code=error?.code;
  if (['sync.directoryProfile','sync.directoryStale','sync.directoryRead'].includes(code))return code;
  if (/^(world|card)-sync-(changed|unbound|invalid|unsafe|too-large|recovery|missing|io)$/.test(code))return code;
  if (error?.reason==='changed' || error?.reason==='missing')return 'sync.directoryStale';
  return 'sync.directoryRead';
}
function accepts(kind,name) {
  return sources.has(kind) && sources.get(kind).accept.test(name) &&
    !(process.platform==='win32' && name.includes(':'));
}

function createSyncDirectory(services,io=fs) {
  let active,sequence=0;
  function begin() {return ++sequence;}
  function check(scope) {
    if(!scope || scope!==active)throw fault('sync.directoryStale');
  }
  function scopeFor(token) {
    if(!active || active.token!==token)throw fault('sync.directoryStale');
    return active;
  }
  function get(scope,key) {
    const entry=scope.entries.get(key);
    if(!entry)throw fault('sync.directoryStale');
    return entry;
  }
  async function select(mode,paths,ticket=begin()) {
    if(mode!=='directory' && !sources.has(mode))throw fault('sync.directoryProfile');
    if(!Array.isArray(paths) || !paths.length || paths.some(file=>!path.isAbsolute(file)))throw fault('sync.directoryProfile');
    const scope={token:randomUUID(),entries:new Map(),byPath:new Map(),profile:null};
    const counts=new Map(),parents=new Map();
    function add(kind,parent,name) {
      if(!accepts(kind,name) || path.basename(name)!==name)return;
      const file=path.join(parent.path,name);
      if(scope.byPath.has(file))return;
      const pair=JSON.stringify([kind,name]),index=counts.get(pair) || 0;
      counts.set(pair,index+1);
      const key=JSON.stringify([kind,name,index]);
      const entry={key,kind,name,file,parent,observed:null};
      scope.entries.set(key,entry);scope.byPath.set(file,entry);
    }
    async function parentAt(dir) {
      if(!parents.has(dir))parents.set(dir,{path:dir,id:await directory(io,dir)});
      return parents.get(dir);
    }
    if(mode==='directory') {
      const selected=await io.realpath(paths[0]),root=await parentAt(selected);
      scope.profile=root;
      const direct=[...sources].find(([,spec])=>spec.folder===path.basename(selected));
      let folders=0;
      for(const [kind,spec] of direct?[direct]:sources) {
        const dir=direct?selected:path.join(selected,spec.folder);
        let stat;
        try {stat=await io.lstat(dir,{bigint:true});}catch(error){if(error.code==='ENOENT')continue;throw error;}
        if(!stat.isDirectory())continue;
        const parent=await parentAt(dir);folders++;
        for(const entry of await io.readdir(dir,{withFileTypes:true}))if(entry.isFile())add(kind,parent,entry.name);
        await directory(io,dir,parent.id);
      }
      await directory(io,root.path,root.id);
      if(!folders)throw fault('sync.directoryProfile');
    }else{
      for(const picked of paths) {
        const name=path.basename(picked);
        if(!accepts(mode,name))continue;
        const parent=await parentAt(await io.realpath(path.dirname(picked)));
        add(mode,parent,name);
      }
      if(!scope.entries.size)throw fault('sync.directoryProfile');
    }
    if(ticket!==sequence)throw fault('sync.directoryStale');
    active=scope;
    const files=[...scope.entries.values()].map(({key,kind,name})=>({key,kind,name})).sort((a,b)=>a.key.localeCompare(b.key));
    return {scope:scope.token,files};
  }
  async function verifyParent(scope,entry) {
    check(scope);
    if(scope.profile)await directory(io,scope.profile.path,scope.profile.id);
    await directory(io,entry.parent.path,entry.parent.id);
    check(scope);
  }
  async function read(token,key) {
    const scope=scopeFor(token),entry=get(scope,key);
    await verifyParent(scope,entry);
    let live;
    try{live=await readSelection(io,entry.file,sources.get(entry.kind).limit,entry.parent.id);}
    catch(error){
      if(error.reason==='too-large')throw fault((entry.kind==='characters'?'card':'world')+'-sync-too-large');
      throw error;
    }
    await verifyParent(scope,entry);
    entry.observed={hash:live.hash,id:idOf(live.stat)};
    return live.bytes;
  }
  async function confirm(token,key,hash) {
    const scope=scopeFor(token),entry=get(scope,key),observed=entry.observed;
    if(!observed || observed.hash!==hash)throw fault('sync.directoryStale');
    await verifyParent(scope,entry);
    const grant=await services[entry.kind].bindReviewed(entry.file,{
      ...observed,directory:entry.parent.id,active:()=>check(scope),
    });
    await verifyParent(scope,entry);
    return grant;
  }
  async function locate(token,kind,target) {
    const scope=scopeFor(token);
    if(!sources.has(kind) || !target)return null;
    let stored;
    try{stored=await services[kind].location(target);}
    catch(error){if(/-sync-unbound$/.test(error.code)){check(scope);return null;}throw error;}
    check(scope);
    const entry=scope.byPath.get(stored.file);
    if(!entry || kind!==entry.kind || !sameId(stored.directory,entry.parent.id))return null;
    await verifyParent(scope,entry);
    return entry.key;
  }
  function close(token) {
    if(active?.token===token)active=null;
  }
  function invalidate() {begin();active=null;}
  return {begin,select,close,invalidate,read,confirm,locate,
    peek(kind,target){
      if(!sources.has(kind))throw fault('sync.directoryProfile');
      return services[kind].peek(target);
    },
  };
}
module.exports={createSyncDirectory,publicError};
