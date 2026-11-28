/* Only a native-picked profile's settings.json may be bound. Whole-file rollback
   bytes stay beside that settings file, inside the same SillyTavern profile. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {createFileSync,publicError:syncError} = require('./sync-file');
require('../js/persona-settings');
const format = globalThis.TAPersonaSettings;
const MAX_BYTES = 32 * 1024 * 1024;
const decode = bytes => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const supported = new Set(['persona-sync-missing-persona','persona-sync-profile','persona-sync-invalid']);
function reject(reason) {throw Object.assign(new Error('persona-sync-'+reason),{code:'persona-sync-'+reason});}
function checked(action) {
  try { return action(); }
  catch (error) {
    if (supported.has(error.message)) throw Object.assign(error,{code:error.message});
    reject('invalid');
  }
}
function createPersonaSync(io=fs) {
  const sessions = new Map();
  const find = id => sessions.get(id) || reject('unbound');
  const publicResult = (state,session) => ({target:session,hash:state.hash,persona:state.persona,canRestore:state.canRestore});
  async function bind(file,profile,key) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || path.basename(file) !== 'settings.json') reject('invalid');
    if (typeof profile !== 'string' || typeof key !== 'string' || !key.trim() || key.length>255) reject('invalid');
    const directory = await io.realpath(path.dirname(file));
    if (path.basename(directory)!==profile) reject('profile');
    const prefix = createHash('sha256').update(key).digest('hex').slice(0,32)+'-';
    const codec = {
      kind:'persona',storageName:'.quilvori-persona-sync',extension:/^settings\.json$/,maxBytes:MAX_BYTES,field:'persona',
      read:bytes=>checked(()=>format.inspect(decode(bytes),key)),
      matches:(original,input)=>checked(()=>format.matches(original,input)),
      encode:(input,bytes)=>checked(()=>Buffer.from(format.patch(decode(bytes),key,input),'utf8')),
      allowRestore:receipt=>receipt.operationId.startsWith(prefix),
    };
    const engine = createFileSync(directory,codec,io);
    const state = await engine.bind(path.join(directory,'settings.json'));
    const id = randomUUID();
    sessions.set(id,{engine,grant:state.target,prefix});
    if (sessions.size>64) sessions.delete(sessions.keys().next().value);
    return publicResult(state,id);
  }
  function operation(prefix,id) {
    if (typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) reject('invalid');
    return prefix+id;
  }
  return {bind,
    async write(id,hash,rawChanges,op) {
      const {engine,grant,prefix}=find(id);
      const changes=checked(()=>format.checkedChanges(rawChanges));
      return publicResult(await engine.write(grant,hash,changes,operation(prefix,op)),id);
    },
    async restore(id,hash,op) {
      const {engine,grant,prefix}=find(id);
      return publicResult(await engine.restore(grant,hash,operation(prefix,op)),id);
    },
  };
}
module.exports={createPersonaSync,MAX_BYTES,publicError:error=>supported.has(error?.code)?error.code:syncError('persona',error)};
