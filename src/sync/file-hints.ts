// Portable file locators carry neither the device grant nor a common manuscript.
(() => {
  type Id = string | number;
  type Kind = 'characters' | 'worldBooks';
  type Hint = {kind:Kind; id:Id; name:string; hash?:string};
  type Library = Partial<Record<Kind,{id:Id}[]>>;
  const validId = (value:unknown):value is Id =>
    (typeof value==='string' && value.trim()!=='') || (typeof value==='number' && Number.isSafeInteger(value));
  function clean(value:unknown): Hint | null {
    if(!value || typeof value!=='object')return null;
    const {kind,id,name,hash}=value as Record<string,unknown>;
    if((kind!=='characters' && kind!=='worldBooks') || !validId(id) || typeof name!=='string' ||
      !name.trim() || name.length>255 || /[\\/:\u0000-\u001f\u007f]/u.test(name))return null;
    if(!(kind==='worldBooks' ? /\.json$/i : /\.(?:png|json)$/i).test(name))return null;
    return {kind,id,name,...(typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash)?{hash}:{})};
  }
  function forRestore(input:unknown,library:Library,copies?:ReadonlyMap<string,ReadonlyMap<string,Id>>,prior?:Library): Hint[] {
    if(!Array.isArray(input) || !input.length)return [];
    const owners={characters:new Map<string,Id>(),worldBooks:new Map<string,Id>()};
    const retained={characters:new Set<string>(),worldBooks:new Set<string>()};
    for(const kind of ['characters','worldBooks'] as const){
      const rows=library[kind];
      if(Array.isArray(rows))for(const row of rows)if(row && validId(row.id))owners[kind].set(String(row.id),row.id);
      if(prior)for(const row of prior[kind] || [])retained[kind].add(String(row.id));
    }
    const found=new Map<string,Hint|null>();
    for(const value of input){
      const hint=clean(value);
      if(!hint)continue;
      const copied=copies?.get(hint.kind)?.get(String(hint.id));
      if(copied===undefined && retained[hint.kind].has(String(hint.id)))continue;
      const target=copied ?? hint.id;
      const id=owners[hint.kind].get(String(target));
      if(id===undefined)continue;
      const key=JSON.stringify([hint.kind,String(id)]),previous=found.get(key);
      if(previous===undefined)found.set(key,{...hint,id});
      else if(previous && (previous.name!==hint.name || previous.hash!==hint.hash))found.set(key,null);
    }
    return [...found.values()].filter((hint):hint is Hint=>hint!==null);
  }
  Object.assign(globalThis,{TAFileHints:{clean,forRestore}});
})();
