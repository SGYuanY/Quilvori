/* Device-local primitives shared by character and world-book synchronization. */
(function(root) {
  'use strict';
  const active=new Map();
  // Browser File objects do not disclose a persistent path. Separate picks can have identical names and bytes.
  const fileSlots=new WeakMap();
  function webSlot(file) {
    if(!root.crypto?.randomUUID)return null;
    if(!fileSlots.has(file))fileSlots.set(file,'web-'+root.crypto.randomUUID());
    return fileSlots.get(file);
  }
  function tagFile(file,slot) {
    if(file && typeof slot==='string' && slot.startsWith('web-'))fileSlots.set(file,slot);
    return file;
  }
  function ownerLabel(owner) {
    const ui=root.TAUI,work=root.TAStore.byId(ui.state.lib[owner.kind],owner.id);
    return ui.t(owner.kind==='characters'?'角色卡':'世界书')+' · '+(work?.name || ui.t('未命名'))+' (#'+owner.id+')';
  }
  function withWork(kind,id,task){
    // Web Locks and the fallback queue share IndexedDB's logical work ID.
    const key='quilvori-'+kind+'-sync-'+JSON.stringify(root.TAStore.idKey(id));
    if(root.navigator?.locks?.request)return root.navigator.locks.request(key,task);
    const job=(active.get(key) || Promise.resolve()).catch(()=>{}).then(task);
    active.set(key,job);
    return job.finally(()=>{if(active.get(key)===job)active.delete(key);});
  }
  async function digest(bytes) {
    const value=await root.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function jsonHash(value) {
    const sorted=(_key,v)=>v && typeof v==='object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v;
    return digest(new TextEncoder().encode(JSON.stringify(value,sorted)));
  }
  root.TAFileSync={withWork,digest,jsonHash,webSlot,tagFile,ownerLabel};
})(globalThis);
