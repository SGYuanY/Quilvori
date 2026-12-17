/* Shared, main-process-only SillyTavern location and file identity checks. */
'use strict';
const { constants } = require('node:fs');
const path = require('node:path');
const fail = code => { throw Object.assign(new Error(code), {code}); };
const samePath = (first, second) => path.relative(first, second) === '';
const sameFile = (first, second) => first.dev === second.dev && first.ino === second.ino;

// On Windows realpath returns the spelling stored in each directory entry.
// Validate the resolved path before using any of its components as names.
async function diskPath(io,absolute) {
  const actual=await io.realpath(absolute);
  if (!samePath(absolute,actual)) fail('unsafe-path');
  return actual;
}

async function inspectPath(io, absolute, type, expected, strict=false) {
  let stat;
  try { stat = await io.lstat(absolute, { bigint:true }); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      if (expected) fail('profile-changed');
      return null;
    }
    throw error;
  }
  if (stat.isSymbolicLink()) fail('unsafe-path');
  await diskPath(io,absolute);
  if (type === 'dir' ? !stat.isDirectory() : !stat.isFile()) {
    if (expected) fail('profile-changed');
    if (strict) fail('unsafe-path');
    return null;
  }
  if (expected && !sameFile(stat,expected)) fail('profile-changed');
  return stat;
}

async function readRegular(io, absolute, expected, maxBytes=Infinity) {
  const before = await inspectPath(io,absolute,'file',expected);
  if (!before) fail('profile-changed');
  const handle = await io.open(absolute,constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat({bigint:true});
    if (!sameFile(opened,before) || !opened.isFile()) fail('profile-changed');
    if (Number(opened.size) > maxBytes) return null;
    let raw;
    if (Number.isFinite(maxBytes)) {
      raw=Buffer.alloc(Number(opened.size));
      let offset=0;
      while (offset<raw.length) {
        const result=await handle.read(raw,offset,raw.length-offset,offset);
        if (!result.bytesRead) fail('profile-changed');
        offset+=result.bytesRead;
      }
    } else raw=await handle.readFile();
    const after = await handle.stat({bigint:true});
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs) fail('profile-changed');
    await inspectPath(io,absolute,'file',before);
    return raw;
  } finally { await handle.close(); }
}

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
function encodeJson(data,original) {
  const bom=original?.subarray(0,3).toString()==='\uFEFF' ? '\uFEFF' : '';
  return Buffer.from(bom+JSON.stringify(data,null,4));
}

async function profileAt(io, directory, strict, allowInterrupted) {
  const stat = await inspectPath(io,directory,'dir');
  if (!stat) return null;
  try {
    const themes = path.join(directory,'themes'), settings = path.join(directory,'settings.json');
    const settingsStat = await inspectPath(io,settings,'file');
    if (!settingsStat) {
      // Sync may have been interrupted between claiming settings.json and
      // linking its replacement. Only the recovery service accepts this case.
      const vault=path.join(directory,'.quilvori-st-sync');
      if (allowInterrupted && await inspectPath(io,vault,'dir') &&
          await inspectPath(io,path.join(vault,'in-progress.json'),'file')) {
        return {directory,stat,settings,settingsStat,user:path.basename(directory)};
      }
      if (await inspectPath(io,themes,'dir')) {
        for (const entry of await io.readdir(directory,{withFileTypes:true})) {
          if (!entry.isDirectory() || !/^\.quilvori-theme-[A-Za-z0-9]+$/.test(entry.name)) continue;
          const backup=path.join(entry.name,'previous-settings.json');
          if (await inspectPath(io,path.join(directory,backup),'file')) {
            throw Object.assign(new Error('recovery-needed'),{code:'recovery-needed',user:path.basename(directory),backup});
          }
        }
      }
      return null;
    }
    const themesStat = await inspectPath(io,themes,'dir',null,true);
    if (!themesStat) {
      let recognized=false;
      for (const name of ['characters','worlds','QuickReplies','OpenAI Settings','extensions']) {
        if (await inspectPath(io,path.join(directory,name),'dir')) { recognized=true; break; }
      }
      if (!recognized) return null;
    }
    return {directory,stat,themes,themesStat,settings,settingsStat,user:path.basename(directory)};
  } catch (error) {
    if (!strict && error.code === 'unsafe-path') return null;
    throw error;
  }
}

async function resolveTarget(input, io, allowInterrupted=false) {
  let location = typeof input === 'string' ? input : input?.path;
  const user = typeof input === 'object' && input ? input.user : undefined;
  if (typeof location !== 'string') fail('invalid-profile');
  location = location.trim().replace(/^"([^"]+)"$/,'$1');
  if (!path.isAbsolute(location) || location.includes('\0')) fail('invalid-profile');
  const base = path.resolve(location);
  if (!await inspectPath(io,base,'dir')) fail('invalid-profile');
  const direct = await profileAt(io,base,true,allowInterrupted);
  let profiles;
  if (direct) profiles = [direct];
  else {
    const nested = path.join(base,'data');
    const directory = await inspectPath(io,nested,'dir') ? nested : base;
    const entries = await io.readdir(directory,{withFileTypes:true});
    profiles = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const profile = await profileAt(io,path.join(directory,entry.name),false,allowInterrupted);
      if (profile) profiles.push(profile);
    }
    profiles.sort((a,b)=>a.user.localeCompare(b.user));
  }
  if (!profiles.length) fail('invalid-profile');
  const users = profiles.map(profile=>profile.user);
  if (!user && profiles.length !== 1) return {ok:false,code:'choose-user',users};
  const profile = user ? profiles.find(profile=>profile.user===user) : profiles[0];
  if (!profile) return {ok:false,code:'unknown-user',users};
  return {ok:true,profile,users};
}

async function exclusiveLink(io,source,target) {
  try { await io.link(source,target); }
  catch (error) {
    if (error.code === 'EEXIST') fail('profile-changed');
    if (['EXDEV','ENOTSUP','EOPNOTSUPP','ENOSYS'].includes(error.code)) fail('unsupported-filesystem');
    throw error;
  }
}

const busy = new Set();
module.exports = {sameFile,diskPath,inspectPath,readRegular,resolveTarget,exclusiveLink,busy,parse,encodeJson};
