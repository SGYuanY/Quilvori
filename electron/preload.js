const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function syncRequest(channel,...args) {
  const result=await ipcRenderer.invoke(channel,...args);
  if (result.ok) return result.value;
  // contextBridge copies only the standard fields of Error. A plain rejection
  // carries the stable code and message across both isolation boundaries.
  const names={'world-sync':'WorldSyncError','card-sync':'CardSyncError','persona-sync':'PersonaSyncError','sync-directory':'SyncDirectoryError'};
  throw {name:names[channel.split(':')[0]],code:result.code,message:result.code};
}

// Read the same opt-in profile as TAThemeSTPanel.remembered(). No bridge
// method takes a destination path. The main process validates this profile
// and restricts it to the native characters or worlds subdirectory.
function rememberedProfile() {
  try {
    const value=JSON.parse(localStorage.getItem('quilvori.st-theme-profile.v1'));
    if (typeof value?.path==='string' && typeof value.user==='string') return {path:value.path,user:value.user};
  } catch { /* No usable profile. Main will use a remembered folder or prompt. */ }
  return null;
}

// IPC events and the invoke reply use different delivery paths. Keep the
// callback alive until even the last chunk counted by the main process arrives.
const activeModels=new Map();
ipcRenderer.on('model-transport:event',(_event,id,chunk)=>activeModels.get(id)?.(chunk));
async function modelRequest(payload,onEvent) {
  const id=payload?.requestId;
  if (typeof onEvent!=='function' || typeof id!=='string') return {ok:false,code:'invalid-url'};
  if (activeModels.has(id)) return {ok:false,code:'busy'};
  let received=0, expected, done, failed=false;
  const delivered=new Promise(resolve=>{done=resolve;});
  activeModels.set(id,chunk=>{
    if (failed) return;
    try { onEvent(chunk); }
    catch {
      failed=true;
      ipcRenderer.invoke('model-transport:cancel',id).catch(()=>{});
      done();
      return;
    }
    if (++received===expected) done();
  });
  try {
    const {sent,...result}=await ipcRenderer.invoke('model-transport:request',payload);
    expected=sent;
    if (received<expected) await delivered;
    return failed ? {ok:false,code:'cancelled'} : result;
  } catch { return {ok:false,code:'network'}; }
  finally { activeModels.delete(id); }
}

// Observe only the result of a renderer-created download. The native save dialog
// and the browser's choice of destination stay untouched.
const downloadWaiters=new Map();
ipcRenderer.on('bundles:download-finished',(_event,url,state)=>{
  downloadWaiters.get(url)?.(state);
  if (state !== 'completed') forgetReveal(url);
});
function waitForBundleDownload(url) {
  if (typeof url!=='string' || !url.startsWith('blob:') || downloadWaiters.has(url)) return Promise.resolve('interrupted');
  return new Promise(resolve=>{
    const done=state=>{clearTimeout(timer);downloadWaiters.delete(url);resolve(state);};
    const timer=setTimeout(()=>done('unconfirmed'),300000);
    downloadWaiters.set(url,done);
  });
}

// Either side can arrive first. Bound both outstanding subscriptions and
// unclaimed ready events, including downloads with no visible receipt.
const exportReveals = new Map();
const isBlobUrl = url => typeof url === 'string' && url.startsWith('blob:');
const isRevealToken = token => typeof token === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(token);
function forgetReveal(url) {
  clearTimeout(exportReveals.get(url)?.timer);
  exportReveals.delete(url);
}
function keepReveal(url, entry) {
  forgetReveal(url);
  if (exportReveals.size >= 32) forgetReveal(exportReveals.keys().next().value);
  entry.timer = setTimeout(() => forgetReveal(url), 5 * 60 * 1000);
  exportReveals.set(url, entry);
  return () => { if (exportReveals.get(url) === entry) forgetReveal(url); };
}
ipcRenderer.on('exports:reveal-ready', (_event, url, token) => {
  if (!isBlobUrl(url) || !isRevealToken(token)) return;
  const callback = exportReveals.get(url)?.callback;
  if (!callback) return keepReveal(url, { token });
  forgetReveal(url);
  callback(token);
});
function onExportReveal(url, callback) {
  if (!isBlobUrl(url) || typeof callback !== 'function') return () => {};
  const token = exportReveals.get(url)?.token;
  if (!token) return keepReveal(url, { callback });
  forgetReveal(url);
  callback(token);
  return () => {};
}

contextBridge.exposeInMainWorld('nijanDesktop', {
  waitForBundleDownload,
  onExportReveal,
  revealExport: token => isRevealToken(token) ? ipcRenderer.invoke('exports:reveal', token)
    : Promise.resolve({ ok:false, code:'export-reveal-unavailable' }),
  confirmCaseUnload: language => ipcRenderer.sendSync('dialogue:confirm-unload',language),
  sealModelKey: (id,key) => ipcRenderer.invoke('model-key:seal',id,key),
  openModelKey: (id,blob) => ipcRenderer.invoke('model-key:open',id,blob),
  modelRequest,
  cancelModelRequest: id => ipcRenderer.invoke('model-transport:cancel',id),
  vertexAccessToken: input => ipcRenderer.invoke('model-transport:vertex',input),
  getPaths: () => ipcRenderer.invoke('folders:get'),
  restorePoints:{
    status:()=>syncRequest('restore-points:status'),
    pick:()=>syncRequest('restore-points:pick'),
    enable:(generation,enabled)=>syncRequest('restore-points:enable',generation,enabled),
    save:input=>syncRequest('restore-points:save',input),
    read:(generation,id)=>syncRequest('restore-points:read',generation,id),
    check:(generation,id)=>syncRequest('restore-points:check',generation,id),
  },
  pick: (kind) => ipcRenderer.invoke('folders:pick', kind),
  list: (folder) => ipcRenderer.invoke('folders:list', folder),
  read: (file) => ipcRenderer.invoke('folders:read', file),
  downloadLink: (payload) => ipcRenderer.invoke('links:download', payload),
  cancelLink: (id) => ipcRenderer.invoke('links:cancel', id),
  writeExpressions: (payload) => ipcRenderer.invoke('folders:writeExpressions', payload),
  installBundle: (files) => ipcRenderer.invoke('bundles:install', files),
  worldSyncQuickExport: (name,extension,bytes,changeFolder=false) =>
    syncRequest('world-sync:quickExport',name,extension,bytes,changeFolder,rememberedProfile()),
  worldSyncReveal: target => syncRequest('world-sync:reveal',target),
  worldSyncPick: () => syncRequest('world-sync:pick'),
  worldSyncRead: target => syncRequest('world-sync:read',target),
  worldSyncWrite: (target,hash,document,operationId) => syncRequest('world-sync:write',target,hash,document,operationId),
  worldSyncRestore: (target,hash,operationId) => syncRequest('world-sync:restore',target,hash,operationId),
  cardSyncQuickExport: (name,extension,bytes,changeFolder=false) =>
    syncRequest('card-sync:quickExport',name,extension,bytes,changeFolder,rememberedProfile()),
  cardSyncReveal: target => syncRequest('card-sync:reveal',target),
  cardSyncPick: () => syncRequest('card-sync:pick'),
  cardSyncRead: target => syncRequest('card-sync:read',target),
  cardSyncWrite: (target,hash,bytes,operationId) => syncRequest('card-sync:write',target,hash,bytes,operationId),
  cardSyncRestore: (target,hash,operationId) => syncRequest('card-sync:restore',target,hash,operationId),
  syncDirectoryPick: mode => syncRequest('sync-directory:pick',mode),
  syncDirectoryRefresh: scope => syncRequest('sync-directory:refresh',scope),
  syncDirectoryRead: (scope,key) => syncRequest('sync-directory:read',scope,key),
  syncDirectoryConfirm: (scope,key,hash) => syncRequest('sync-directory:confirm',scope,key,hash),
  syncDirectoryLocate: (scope,kind,target) => syncRequest('sync-directory:locate',scope,kind,target),
  syncDirectoryPeek: (kind,target) => syncRequest('sync-directory:peek',kind,target),
  syncTargetAliases: (kind,target) => syncRequest('sync-directory:aliases',kind,target),
  syncDirectoryClose: scope => syncRequest('sync-directory:close',scope),
  personaSyncPick: (file,profile,key) => syncRequest('persona-sync:bind',webUtils.getPathForFile(file),profile,key),
  personaSyncWrite: (target,hash,changes,operationId) => syncRequest('persona-sync:write',target,hash,changes,operationId),
  personaSyncRestore: (target,hash,operationId) => syncRequest('persona-sync:restore',target,hash,operationId),
  stSyncInspect: target => ipcRenderer.invoke('st-sync:inspect',target),
  stSyncReadPreset: (target,file) => ipcRenderer.invoke('st-sync:readPreset',target,file),
  stSyncPlanNativePreset: (target,payload) => ipcRenderer.invoke('st-sync:planNativePreset',target,payload),
  stSyncApplyNativePreset: (target,payload,options) => ipcRenderer.invoke('st-sync:applyNativePreset',target,payload,options),
  stSyncPlan: (target,payload) => ipcRenderer.invoke('st-sync:plan',target,payload),
  stSyncApply: (target,payload,options) => ipcRenderer.invoke('st-sync:apply',target,payload,options),
  stSyncRollback: (target,options) => ipcRenderer.invoke('st-sync:rollback',target,options),
  themePick: () => ipcRenderer.invoke('themes:pick'),
  themeInspect: target => ipcRenderer.invoke('themes:inspect',target),
  themeRead: (target,name) => ipcRenderer.invoke('themes:read',target,name),
  themeActivate: (target,name,options) => ipcRenderer.invoke('themes:activate',target,name,options),
  themeInstall: (target,payload) => ipcRenderer.invoke('themes:install',target,payload),
  themeSample: id => ipcRenderer.invoke('themes:sample',id),
});
