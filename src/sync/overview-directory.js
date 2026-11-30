/* Session-scoped file selection for read-only overview scans and explicit relinking. */
(function(root) {
  'use strict';
  const valid = new Map([['characters',/\.(png|json)$/i],['worldBooks',/\.json$/i]]);
  const error = code => Object.assign(new Error(code),{code});
  const stale = () => error('sync.directoryStale');
  const bytesOf = value => value instanceof Uint8Array ? value : new Uint8Array(value);
  let generation=0, active=null;

  function browserPicker(mode) {
    const input=document.createElement('input');
    input.type='file';input.multiple=true;
    if(mode==='directory')input.webkitdirectory=true;
    else input.accept=mode==='characters'?'.png,.json':'.json';
    return new Promise(resolve=>{
      input.onchange=()=>resolve([...input.files]);
      input.oncancel=()=>resolve(null);
      input.click();
    });
  }
  function webFiles(mode,selection,rechecking) {
    const entries=new Map(),counts=new Map();
    for(const file of selection) {
      const name=file.name;
      if(typeof name!=='string' || !name || /[\\/\0]/.test(name))continue;
      let kind=mode;
      if(mode==='directory') {
        const parts=(file.webkitRelativePath || '').split('/');
        if(parts.some(part=>!part || part==='.' || part==='..') || parts.at(-1)!==name)continue;
        const folder=parts.length===3?parts[1]:parts.length===2?parts[0]:null;
        kind=folder==='characters'?'characters':folder==='worlds'?'worldBooks':null;
      }
      if(!valid.get(kind)?.test(name))continue;
      const pair=JSON.stringify([kind,name]),index=counts.get(pair) || 0;
      counts.set(pair,index+1);
      const key=JSON.stringify([kind,name,index]);
      entries.set(key,{key,kind,name,file});
    }
    // A renewed directory selection may legitimately contain no remaining
    // candidate files. The cancel event is handled before reaching this point.
    if(!entries.size && !(mode==='directory' && (rechecking || !selection.length)))throw error('sync.directoryProfile');
    return entries;
  }
  async function fileBytes(item) {
    const limit=item.kind==='characters'?64:32;
    if(item.file.size>limit*1024*1024)throw error((item.kind==='characters'?'card':'world')+'-sync-too-large');
    try{return new Uint8Array(await item.file.arrayBuffer());}
    catch{throw error('sync.directoryRead');}
  }
  function sourceOf(files,driver) {
    const rows=files.map(({key,kind,name})=>Object.freeze({key,kind,name})).sort((a,b)=>a.key.localeCompare(b.key));
    const byKey=new Map(rows.map(row=>[row.key,row]));
    const confirmed=new Set(),bindings=new Map(),stamps=new Map();
    function check() {if(active!==source)throw stale();}
    function entry(key){check();const row=byKey.get(key);if(!row)throw stale();return row;}
    const source={
      files:Object.freeze(rows),
      reselect:driver.reselect,
      checkCurrent:check,
      async refresh(){check();return driver.refresh ? driver.refresh() : source;},
      async read(key) {
        entry(key);
        const bytes=await driver.read(key);
        check();return bytes;
      },
      async confirm(key,expectedHash) {
        const {name}=entry(key);
        if(typeof expectedHash!=='string' || !/^[a-f0-9]{64}$/.test(expectedHash))throw stale();
        const link=await driver.confirm(key,expectedHash);
        check();
        if(link.name!==name || link.hash!==expectedHash)throw stale();
        confirmed.add(key);
        return link;
      },
      // The caller records a stamp only after its library transaction succeeds.
      remember(key,stamp){
        entry(key);
        if(!confirmed.has(key) || typeof stamp!=='string' || !stamp)throw stale();
        if(stamps.has(key))bindings.delete(stamps.get(key));
        if(bindings.has(stamp))stamps.delete(bindings.get(stamp));
        stamps.set(key,stamp);bindings.set(stamp,key);
      },
      async locate(kind,target,stamp) {
        check();
        if(!valid.has(kind))return null;
        const key=driver.locate ? await driver.locate(kind,target) : !target && bindings.get(stamp);
        check();
        return byKey.get(key)?.kind===kind?key:null;
      },
      async isBound(key,kind,target,stamp) {
        if(entry(key).kind!==kind)return false;
        return await source.locate(kind,target,stamp)===key;
      },
      async close() {
        if(active!==source)return;
        active=null;
        confirmed.clear();bindings.clear();stamps.clear();
        await driver.close();
      },
    };
    return source;
  }
  async function pick(mode='directory',renewNative=null,rechecking=false) {
    if(mode!=='directory' && !valid.has(mode))throw error('sync.directoryProfile');
    const turn=++generation,native=root.nijanDesktop;
    let next,discard;
    if(native?.syncDirectoryPick) {
      const selected=await (renewNative ? renewNative() : native.syncDirectoryPick(mode));
      if(!selected)return null;
      const scope=selected.scope;
      discard=()=>native.syncDirectoryClose(scope);
      next=sourceOf(selected.files,{
        refresh:mode==='directory' ? ()=>pick(mode,()=>native.syncDirectoryRefresh(scope)) : null,
        read:async key=>bytesOf(await native.syncDirectoryRead(scope,key)),
        confirm:(key,hash)=>native.syncDirectoryConfirm(scope,key,hash),
        locate:(kind,target)=>target?native.syncDirectoryLocate(scope,kind,target):null,
        close:discard,
      });
    }else{
      const selection=await browserPicker(mode);
      if(selection===null || mode!=='directory'&&!selection.length)return null;
      const entries=webFiles(mode,selection,rechecking);
      discard=()=>entries.clear();
      next=sourceOf([...entries.values()],{
        reselect:mode,refresh:()=>pick(mode,null,true),
        read:key=>fileBytes(entries.get(key)),
        async confirm(key,hash) {
          const file=entries.get(key),bytes=await fileBytes(file);
          if(await root.TAFileSync.digest(bytes)!==hash)throw stale();
          file.slot ||= root.crypto.randomUUID();
          return {name:file.name,hash,target:null,slot:file.slot};
        },
        close:discard,
      });
    }
    if(turn!==generation){await discard();throw stale();}
    const previous=active;
    if(previous)await previous.close();
    if(turn!==generation){await discard();throw stale();}
    active=next;
    return next;
  }
  async function peekBound(kind,target) {
    if(!valid.has(kind) || !target || !root.nijanDesktop?.syncDirectoryPeek)return null;
    const view=await root.nijanDesktop.syncDirectoryPeek(kind,target);
    return {...view,bytes:bytesOf(view.bytes)};
  }
  async function cancel() {
    generation++;
    if(active)await active.close();
  }
  root.TASyncDirectory={pick:(mode)=>pick(mode),peekBound,cancel};
})(globalThis);
