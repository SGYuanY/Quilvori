/* Install native SillyTavern themes without giving the renderer access to settings.json. */
'use strict';
const fs = require('node:fs/promises');
const {setTimeout:delay} = require('node:timers/promises');
const {sameFile,inspectPath,readRegular,resolveTarget,exclusiveLink,busy,parse,encodeJson} = require('./st-profile');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { MAX_BYTES, normalizeSettings, edited, isNativeSetting } = require('../js/theme-format');
const { clean:cleanSource, sourceUrl } = require('../js/resource-source');

const fail = code => { throw Object.assign(new Error(code), { code }); };
const object = value => !!value && typeof value === 'object' && !Array.isArray(value) && !JSON.isRawJSON(value);
const digest = data => createHash('sha256').update(data).digest('hex');
const knownErrors = new Set([
  'invalid-profile','unsafe-path','choose-user','unknown-user','invalid-settings','invalid-theme',
  'profile-changed','unsupported-filesystem','recovery-needed','theme-not-found','target-busy',
]);
const publicError = (error,fallback='write-failed') => ({ok:false,code:knownErrors.has(error.code) ? error.code : fallback});

async function settingsAt(io, profile) {
  const bytes = await readRegular(io,profile.settings,profile.settingsStat);
  const data = parse(bytes,'invalid-settings');
  if (!object(data) || (Object.hasOwn(data,'power_user') && !object(data.power_user))) fail('invalid-settings');
  return {bytes,data};
}

async function themeDirectory(io, profile) {
  if (!profile.themesStat) return {files:new Set(),themes:new Map()};
  await inspectPath(io,profile.themes,'dir',profile.themesStat);
  const entries = await io.readdir(profile.themes,{withFileTypes:true});
  const files = new Set(), themes = new Map();
  for (const entry of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)) {
    if (!/\.json$/i.test(entry.name)) continue;
    files.add(entry.name.slice(0,-5).toLowerCase());
    // ST reads lowercase .json files. Other casings still reserve their on-disk names.
    if (!entry.name.endsWith('.json') || !entry.isFile() || entry.isSymbolicLink()) continue;
    const file = path.join(profile.themes,entry.name);
    const stat = await inspectPath(io,file,'file');
    if (!stat || stat.nlink>1n) continue;
    const raw = await readRegular(io,file,stat,MAX_BYTES);
    if (!raw) continue;
    let theme;
    try { theme = JSON.parse(raw.toString('utf8')); } catch (_) { continue; }
    if (isNativeTheme(theme) && !themes.has(theme.name)) themes.set(theme.name,entry.name);
  }
  return {files,themes};
}

async function inspectTarget(input, io=fs) {
  try {
    const result = await resolveTarget(input,io);
    if (!result.ok) return result;
    const {profile,users} = result;
    const settings = await settingsAt(io,profile);
    const {themes} = await themeDirectory(io,profile);
    const currentTheme = settings.data.power_user?.theme;
    return {ok:true,user:profile.user,users,currentTheme:typeof currentTheme === 'string' ? currentTheme : '',
      themes:[...themes.keys()],revision:digest(settings.bytes)};
  } catch (error) {
    return error.code==='recovery-needed' && error.backup
      ? {ok:false,code:error.code,user:error.user,backup:error.backup} : publicError(error,'read-failed');
  }
}

async function readNamedTheme(io,profile,catalog,name) {
  if (typeof name !== 'string' || !catalog.themes.has(name)) fail('theme-not-found');
  const file = path.join(profile.themes,catalog.themes.get(name));
  await inspectPath(io,profile.themes,'dir',profile.themesStat);
  const stat = await inspectPath(io,file,'file');
  if (!stat || stat.nlink>1n) fail('unsafe-path');
  const bytes = await readRegular(io,file,stat,MAX_BYTES);
  if (!bytes) fail('invalid-theme');
  let theme;
  try { theme = JSON.parse(bytes.toString('utf8')); } catch (_) { fail('invalid-theme'); }
  if (!isNativeTheme(theme) || theme.name !== name) fail('profile-changed');
  return theme;
}

async function readTheme(input,name,io=fs) {
  try {
    const result = await resolveTarget(input,io);
    if (!result.ok) return result;
    const catalog = await themeDirectory(io,result.profile);
    const theme = await readNamedTheme(io,result.profile,catalog,name);
    return {ok:true,user:result.profile.user,theme,themeRevision:digest(JSON.stringify(theme))};
  } catch (error) { return publicError(error,'read-failed'); }
}

function isNativeTheme(theme) {
  return object(theme) && !Object.hasOwn(theme,'power_user') && typeof theme.name === 'string' && theme.name.trim() &&
    (Object.keys(normalizeSettings(theme)).length > 0 || typeof theme.custom_css === 'string');
}

function copyStem(name) {
  let stem = name.trim().normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').replace(/[ .]+$/,'');
  let short = '', bytes = 0;
  for (const character of stem) {
    bytes += Buffer.byteLength(character);
    if (bytes>168) break;
    short += character;
  }
  stem = short.replace(/^[ .]+|[ .]+$/g,'');
  if (!stem) fail('invalid-theme');
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem)) stem='Theme '+stem;
  return stem.replace(/ \(Quilvori\)(?: \d+)?$/i,'')+' (Quilvori)';
}

async function chooseCopy(io,profile,catalog,originalName,values,previousTheme) {
  const stem = copyStem(originalName);
  const occupied = new Set([...catalog.files,...[...catalog.themes.keys()].map(name=>name.toLowerCase()),previousTheme.toLowerCase()]);
  for (const [name,file] of catalog.themes) {
    if (file !== name+'.json' || (name!==stem && !(name.startsWith(stem+' ') && /^[1-9]\d*$/.test(name.slice(stem.length+1))))) continue;
    const current = await readNamedTheme(io,profile,catalog,name);
    if (isDeepStrictEqual(current,{name,...values})) {
      return {name,reused:true};
    }
  }
  let name=stem, number=1;
  while (occupied.has(name.toLowerCase())) name=stem+' '+(++number);
  return {name,reused:false};
}

function nativeSettings(payload) {
  const theme = payload?.theme;
  if (!object(theme) || typeof theme.name !== 'string' || !theme.name.trim()
      || Buffer.byteLength(JSON.stringify(theme)) > MAX_BYTES) fail('invalid-theme');
  const values = normalizeSettings(theme);
  const css = payload.allowCss === true && typeof theme.custom_css === 'string' ? theme.custom_css : '';
  if (!isNativeTheme(theme)) fail('invalid-theme');
  return {...values,custom_css:css};
}

function nativeFileValues(theme,values) {
  // Opaque author metadata and extension options stay in the preset file. Only
  // normalized standard properties are ever assigned to the user's settings.
  let result;
  try { result=edited(theme); } catch (_) { fail('invalid-theme'); }
  const source=result.quilvori_source;
  delete result.name; delete result.custom_css; delete result.quilvori_source;
  for (const key of Object.keys(result)) if (isNativeSetting(key)) delete result[key];
  if (object(source)) {
    const name=typeof source.author?.name==='string' ? source.author.name.trim().slice(0,160).replace(/[\u0000-\u001f\u007f]/g,'') : '';
    let postUrl=sourceUrl(source.postUrl);
    if (postUrl && /^(?:cdn\.discordapp\.com|media\.discordapp\.net)$/i.test(new URL(postUrl).hostname)) postUrl=null;
    const full=name && postUrl ? cleanSource({...source,author:{...source.author,name},postUrl}) : null;
    if (full) result.quilvori_source=full;
    else if (name || postUrl) result.quilvori_source={...(name?{author:{name}}:{}),...(postUrl?{postUrl}:{})};
  }
  return {...result,...values};
}

async function writePrivate(io,owned,file,data,mode=0o600) {
  const handle = await io.open(file,'wx',mode);
  try {
    const stat=await handle.stat({bigint:true});
    owned.set(file,stat);
    await handle.writeFile(data);
    await handle.sync();
    return stat;
  }
  finally { await handle.close(); }
}

async function applyNative(target,payload,existingName,io) {
  const owned=new Map();
  let outcome,createdThemes=false;
  async function checkSync() {
    const vault=path.join(profile.directory,'.quilvori-st-sync');
    if (await inspectPath(io,vault,'dir',null,true) &&
        await inspectPath(io,path.join(vault,'in-progress.json'),'file',null,true)) fail('recovery-needed');
  }
  let profile, stage, stageStat, original, published, lockKey, claimed=false, committed=false, recovery=false;
  const assertProfile = async () => {
    await inspectPath(io,profile.directory,'dir',profile.stat);
    if (stage) await inspectPath(io,stage,'dir',stageStat);
  };
  const assertParents = async () => {
    await assertProfile();
    await inspectPath(io,profile.themes,'dir',profile.themesStat);
  };
  try {
    const input = typeof target === 'string' ? {path:target} : {...target};
    if (payload.user) input.user = payload.user;
    const resolved = await resolveTarget(input,io);
    if (!resolved.ok) return resolved;
    profile = resolved.profile;
    const key = process.platform==='win32' ? profile.directory.toLowerCase() : profile.directory;
    if (busy.has(key)) fail('target-busy');
    busy.add(key); lockKey=key;
    // A sync interrupted after publishing settings still owns the rollback point.
    await checkSync();
    original = await settingsAt(io,profile);
    const revision = payload.revision || input.revision;
    if (revision && revision !== digest(original.bytes)) fail('profile-changed');
    const catalog = await themeDirectory(io,profile);
    const existing = typeof existingName === 'string';
    const theme = existing ? await readNamedTheme(io,profile,catalog,existingName) : payload.theme;
    if (existing && payload.themeRevision && payload.themeRevision !== digest(JSON.stringify(theme))) fail('profile-changed');
    const values = nativeSettings({theme,allowCss:payload.allowCss});
    const old = original.data.power_user || {};
    const previousTheme = typeof old.theme === 'string' ? old.theme : '';
    const fileValues = existing ? null : nativeFileValues(theme,values);
    const choice = existing ? {name:existingName,reused:true} : await chooseCopy(io,profile,catalog,theme.name,fileValues,previousTheme);
    const themeName = choice.name, change = {...values,theme:themeName};
    const result = {ok:true,user:profile.user,themeName,previousTheme,reused:choice.reused,backup:'',revision:digest(original.bytes)};
    if (choice.reused && Object.keys(change).every(key=>old[key]===change[key])) return result;
    const next = {...original.data,power_user:{...old,...change}};
    const nextBytes = encodeJson(next,original.bytes);
    const previous = {}, absent = [];
    for (const key of Object.keys(change)) {
      if (Object.hasOwn(old,key)) previous[key]=old[key]; else absent.push(key);
    }
    const appearance = {format:'quilvori.st-theme-backup.v1',previous,absent,appliedTheme:themeName};
    if (!profile.themesStat) {
      await assertProfile();
      await io.mkdir(profile.themes,{mode:0o700});
      profile.themesStat=await inspectPath(io,profile.themes,'dir',null,true);
      if (!profile.themesStat) fail('profile-changed');
      createdThemes=true;
    }
    await assertParents();
    stage = await io.mkdtemp(path.join(profile.directory,'.quilvori-theme-'));
    stageStat = await inspectPath(io,stage,'dir');
    const themeFile = path.join(stage,'theme.tmp'), settingsFile = path.join(stage,'settings.tmp');
    const priorFile = path.join(stage,'previous-settings.json');
    await writePrivate(io,owned,path.join(stage,'previous-appearance.json'),JSON.stringify(appearance,null,2));
    const settingsStat = await writePrivate(io,owned,settingsFile,nextBytes,Number(profile.settingsStat.mode & 0o777n));
    // Probe the publication primitive before taking the old settings name, including when
    // selecting an existing theme which does not need a newly published theme file.
    const probe = path.join(stage,'link-probe');
    await exclusiveLink(io,settingsFile,probe);
    owned.set(probe,settingsStat);
    await inspectPath(io,probe,'file',settingsStat);
    await io.unlink(probe);
    owned.delete(probe);
    await assertParents();
    if (!(await readRegular(io,profile.settings,profile.settingsStat)).equals(original.bytes)) fail('profile-changed');
    if (choice.reused) {
      const currentTheme = await readNamedTheme(io,profile,catalog,themeName);
      if (!isDeepStrictEqual(currentTheme,existing ? theme : {name:themeName,...fileValues})) fail('profile-changed');
    } else {
      const native = {name:themeName,...fileValues};
      let themeBytes = Buffer.from(JSON.stringify(native,null,4));
      if (themeBytes.length>MAX_BYTES) themeBytes=Buffer.from(JSON.stringify(native));
      if (themeBytes.length>MAX_BYTES) fail('invalid-theme');
      const themeStat = await writePrivate(io,owned,themeFile,themeBytes);
      const named = path.join(profile.themes,themeName+'.json');
      await exclusiveLink(io,themeFile,named);
      published = {file:named,stat:themeStat,bytes:themeBytes};
    }
    await assertParents();
    if (published) {
      const actual=await readRegular(io,published.file,published.stat,MAX_BYTES);
      if (!actual || !actual.equals(published.bytes)) fail('profile-changed');
    }
    // ST also publishes settings by renaming. Claim the actual old file, then publish only
    // into an empty name. A simultaneous ST save is never overwritten by our last step.
    await checkSync();
    await io.rename(profile.settings,priorFile);
    claimed = true;
    const priorStat=await inspectPath(io,priorFile,'file',null,true);
    if (!priorStat) fail('profile-changed');
    owned.set(priorFile,priorStat);
    const displaced = await readRegular(io,priorFile,priorStat);
    if (!displaced.equals(original.bytes)) fail('profile-changed');
    await assertParents();
    await exclusiveLink(io,settingsFile,profile.settings);
    committed=true;
    outcome={...result,backup:path.join(path.basename(stage),'previous-appearance.json'),revision:digest(nextBytes)};
  } catch (error) {
    if (stage && !committed) {
      try {
        await assertProfile();
        if (claimed) {
          const current = await inspectPath(io,profile.settings,'file');
          const prior = path.join(stage,'previous-settings.json');
          const priorBytes = await readRegular(io,prior,null);
          if (!current) await exclusiveLink(io,prior,profile.settings);
          else if (!priorBytes.equals(original.bytes)) recovery=true;
        }
        if (published) {
          await inspectPath(io,profile.themes,'dir',profile.themesStat);
          const current = await inspectPath(io,published.file,'file');
          if (current && sameFile(current,published.stat) &&
              (await readRegular(io,published.file,current)).equals(published.bytes)) await io.unlink(published.file);
        }
      } catch (_) { recovery=true; }
    }
    const result = recovery ? {ok:false,code:'recovery-needed'} : publicError(error);
    if (recovery && claimed) result.backup=path.join(path.basename(stage),'previous-settings.json');
    outcome=result;
  } finally {
    if (stage && stageStat) {
      // One locked alias must not strand the others. A retry may see a
      // different object under the same name, so verify each private inode.
      let failed;
      for (const [candidate,expected] of owned) {
        const name=path.basename(candidate);
        if (name==='previous-settings.json' && recovery || name==='previous-appearance.json' && committed) continue;
        for (let attempt=0;;attempt++) {
          try {
            await assertProfile();
            if (await inspectPath(io,candidate,'file',null,true)) {
              await inspectPath(io,candidate,'file',expected);
              await io.unlink(candidate);
            }
            break;
          } catch (error) {
            if (attempt===3 || !['EPERM','EBUSY'].includes(error.code)) {
              failed ||= path.join(path.basename(stage),name);
              break;
            }
            await delay(15 * 2**attempt);
          }
        }
      }
      if (failed) outcome={ok:false,code:'recovery-needed',backup:recovery && outcome.backup || failed};
      else if (!committed && !recovery) {
        try { await assertProfile(); await io.rmdir(stage); }
        catch (_) { /* Keep populated or replaced directories. */ }
      }
    }
    if (createdThemes && !committed) {
      try {
        await inspectPath(io,profile.directory,'dir',profile.stat);
        await inspectPath(io,profile.themes,'dir',profile.themesStat);
        await io.rmdir(profile.themes);
      }
      catch (_) { /* Never delete a populated or replaced directory. */ }
    }
    if (lockKey) busy.delete(lockKey);
  }
  return outcome;
}
const installTheme = (target,payload={},io=fs) => applyNative(target,payload,null,io);
const activateTheme = (target,name,options={},io=fs) => typeof name === 'string'
  ? applyNative(target,options,name,io) : Promise.resolve({ok:false,code:'theme-not-found'});
module.exports = {inspectTarget,readTheme,installTheme,activateTheme};
