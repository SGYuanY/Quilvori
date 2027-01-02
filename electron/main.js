const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { preserveLegacyProfile } = require('./profile');
const { createFolderScan, sameFolder } = require('./folder-scan');
const { downloadRemote } = require('./remote-import');
const { isTrustedSender, installNavigationPolicy, installDownloadReceipts, createExportRevealStore } = require('./navigation');
const {installCaseUnload} = require('./case-unload');
const {createRestorePoints} = require('./restore-points');
const { exportExpressions, overwriteOptions } = require('./expression-export');
const { installBundle } = require('./st-bundle');
const worldFiles = require('./world-sync');
const cardFiles = require('./card-sync');
const {targetAliases,exportFolder} = require('./sync-file');
const syncDirectories = require('./sync-directory');
const personaFiles = require('./persona-sync');
const {createSync} = require('./st-sync');
const themeInstall = require('./theme-install');
const themeCatalog = require('../js/theme-catalog');
const { MAX_BYTES: themeLimit } = require('../js/theme-format');
const appRoot = path.resolve(__dirname, '..');
const windowsBrand = process.platform === 'win32' ? require('./windows-brand') : null;
if(windowsBrand)app.setAppUserModelId(windowsBrand.appId);
const linkRequests = new Map();
const exportReveals = createExportRevealStore();
const modelVault = require('./model-credentials').credentialVault(safeStorage);
const modelTransport = require('./model-transport').createModelTransport();

preserveLegacyProfile(app);
// Electron scopes this lock to userData, including explicit isolated QA profiles.
const primaryInstance = app.requestSingleInstanceLock();
let mainWindow = null;

const folders = createFolderScan(path.join(app.getPath('userData'), 'folders.json'), fs.promises);
const exportFolders = createFolderScan(path.join(app.getPath('userData'), 'quick-export-folders.json'), fs.promises);
const stSync=createSync(app.getPath('userData'));
const restorePoints=createRestorePoints(app.getPath('userData'));
const fileServices={characters:cardFiles.createCardSync(app.getPath('userData')),worldBooks:worldFiles.createWorldSync(app.getPath('userData'))};
const selectedFiles=syncDirectories.createSyncDirectory(fileServices);

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 660,
    title: 'Quilvori · 叙翎集',
    icon: path.join(__dirname, '..', 'img', process.platform === 'win32' ? 'quilvori.ico' : 'quilvori.png'),
    backgroundColor: '#191b19',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow = win;
  const sender=win.webContents;
  const invalidateDownloads = installDownloadReceipts(win, appRoot, exportReveals);
  win.once('closed', invalidateDownloads);
  win.once('closed',()=>modelTransport.close(sender));
  if(windowsBrand)win.setAppDetails(windowsBrand.windowDetails(app,shell,appRoot));
  win.on('closed', () => { if (mainWindow === win) {selectedFiles.invalidate();mainWindow = null;} });
  win.webContents.on('did-start-navigation',details=>{
    if (details.isMainFrame && !details.isSameDocument) {
      invalidateDownloads();
      selectedFiles.invalidate();
    }
  });
  installNavigationPolicy(win.webContents, appRoot, url => shell.openExternal(url));
  win.loadFile(path.join(__dirname, '..', 'index.html'));
  return win;
}

function focusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

if (!primaryInstance) app.quit();
else {
  app.on('second-instance', focusWindow);
  app.on('activate', focusWindow);
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(createWindow);
}

function handleTrusted(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event, appRoot)) {
      if (channel.startsWith('links:')) return { ok: false, code: 'invalid-url' };
      throw new Error('Untrusted application frame');
    }
    return handler(event, ...args);
  });
}

function ownsWindow(event, owner) {
  return owner && owner === mainWindow && !owner.isDestroyed() && event.sender === owner.webContents && isTrustedSender(event, appRoot);
}

handleTrusted('exports:reveal', async (event, token) => {
  const unavailable = { ok: false, code: 'export-reveal-unavailable' };
  const owner = mainWindow;
  try {
    if (!ownsWindow(event, owner)) return unavailable;
    const savePath = exportReveals.resolve(token, event.senderFrame);
    if (!savePath) return unavailable;
    const stat = await fs.promises.lstat(savePath);
    if (!stat.isFile() || stat.isSymbolicLink() || !ownsWindow(event, owner)
        || exportReveals.resolve(token, event.senderFrame) !== savePath) return unavailable;
    shell.showItemInFolder(savePath);
    return { ok: true };
  } catch { return unavailable; }
});

installCaseUnload(ipcMain,dialog,event=>ownsWindow(event,mainWindow)?mainWindow:null);

function restorePointHandler(action,operation){
  handleTrusted('restore-points:'+action,async(event,...args)=>{
    const owner=mainWindow;
    if(!ownsWindow(event,owner))return {ok:false,code:'points.stale'};
    try{return {ok:true,value:await operation(owner,event,...args)};}
    catch(error){
      const codes=['points.stale','points.damaged','points.separate','points.folderError','points.configError'];
      return {ok:false,code:codes.includes(error.code)?error.code:'points.folderError'};
    }
  });
}
restorePointHandler('status',()=>restorePoints.status());
restorePointHandler('pick',async(owner,event)=>{
  const choice=await dialog.showOpenDialog(owner,{properties:['openDirectory','createDirectory']});
  if(choice.canceled || !choice.filePaths[0])return null;
  if(!ownsWindow(event,owner))throw Object.assign(new Error(),{code:'points.stale'});
  return restorePoints.select(choice.filePaths[0]);
});
restorePointHandler('enable',(_owner,_event,generation,enabled)=>restorePoints.enable(generation,enabled));
restorePointHandler('save',(_owner,_event,input)=>restorePoints.save(input));
restorePointHandler('read',(_owner,_event,generation,id)=>restorePoints.read(generation,id));
restorePointHandler('check',(_owner,_event,generation,id)=>restorePoints.read(generation,id,true));

handleTrusted('folders:get', () => folders.getPaths());
// Electron's rejected invoke promises discard custom properties. Send the public
// error code explicitly so that the renderer can offer the appropriate recovery.
function registerSync(kind,{service,publicError,folder,label,extensions}) {
  const namespace=kind+'-sync:';
  function handle(channel,operation) {
    handleTrusted(namespace+channel,async(event,...args)=>{
      if (!mainWindow || mainWindow.isDestroyed() || event.sender!==mainWindow.webContents) {
        return {ok:false,code:kind+'-sync-unsafe'};
      }
      try { return {ok:true,value:await operation(event,...args)}; }
      catch(error) { return {ok:false,code:publicError(error)}; }
    });
  }
  handle('pick',async event=>{
    const owner=mainWindow, suggested=(await folders.getPaths())[folder];
    function checkOwner() {
      if (!ownsWindow(event,owner)) throw Object.assign(new Error('Picker window changed'),{code:kind+'-sync-unsafe'});
    }
    checkOwner();
    const options={properties:['openFile'],filters:[{name:label,extensions}]};
    if (typeof suggested==='string' && path.isAbsolute(suggested)) options.defaultPath=suggested;
    const result=await dialog.showOpenDialog(owner,options);
    if (result.canceled || !result.filePaths[0]) return null;
    checkOwner();
    return service.bind(result.filePaths[0]);
  });
  handle('quickExport',async(event,name,extension,bytes,changeFolder,profile)=>{
    const owner=mainWindow;
    const active=()=>{
      if (!ownsWindow(event,owner)) throw Object.assign(new Error(),{code:kind+'-sync-unsafe'});
    };
    if (typeof changeFolder!=='boolean' || !extensions.some(ext=>extension==='.'+ext))
      throw Object.assign(new Error(),{code:kind+'-sync-invalid'});
    const [custom,configured]=await Promise.all([exportFolders.getPaths(),folders.getPaths()]);
    let dir=await exportFolder(folder,custom[folder],profile,configured[folder]);
    active();
    if (!dir || changeFolder) {
      const options={properties:['openDirectory','createDirectory']};
      if (dir) options.defaultPath=dir;
      const result=await dialog.showOpenDialog(owner,options);
      if (result.canceled || !result.filePaths[0]) return null;
      active();
      dir=await exportFolder(folder,result.filePaths[0]);
      if (!dir) throw Object.assign(new Error(),{code:kind+'-sync-unsafe'});
      active();
      await exportFolders.select(folder,dir);
    }
    return service.quickExport(dir,name,extension,bytes,active);
  });
  handle('reveal',(event,target)=>{
    const owner=mainWindow;
    return service.reveal(target,file=>{
      if (!ownsWindow(event,owner)) throw Object.assign(new Error(),{code:kind+'-sync-unsafe'});
      shell.showItemInFolder(file);
    });
  });
  handle('read',(_event,target)=>service.read(target));
  handle('write',(_event,target,hash,payload,operationId)=>service.write(target,hash,payload,operationId));
  handle('restore',(_event,target,hash,operationId)=>service.restore(target,hash,operationId));
}
registerSync('world',{
  service:fileServices.worldBooks,publicError:worldFiles.publicError,
  folder:'worlds',label:'SillyTavern World Info',extensions:['json'],
});
registerSync('card',{
  service:fileServices.characters,publicError:cardFiles.publicError,
  folder:'cards',label:'SillyTavern character cards',extensions:['png','json'],
});
function directoryHandler(action,operation) {
  handleTrusted('sync-directory:'+action,async(event,...args)=>{
    const owner=mainWindow;
    if(!ownsWindow(event,owner))return {ok:false,code:'sync.directoryStale'};
    try{
      const value=await operation(owner,...args);
      if(!ownsWindow(event,owner))return {ok:false,code:'sync.directoryStale'};
      return {ok:true,value};
    }catch(error){return {ok:false,code:syncDirectories.publicError(error)};}
  });
}
directoryHandler('pick',async(owner,mode)=>{
  if(!['directory','characters','worldBooks'].includes(mode))throw Object.assign(new Error(),{code:'sync.directoryProfile'});
  const ticket=selectedFiles.begin();
  const options=mode==='directory' ? {properties:['openDirectory']} : {properties:['openFile','multiSelections'],
    filters:mode==='characters'?[{name:'SillyTavern character cards',extensions:['png','json']}]:[{name:'SillyTavern World Info',extensions:['json']}]};
  const result=await dialog.showOpenDialog(owner,options);
  if(result.canceled || !result.filePaths.length)return null;
  return selectedFiles.select(mode,result.filePaths,ticket);
});
directoryHandler('read',(_owner,scope,key)=>selectedFiles.read(scope,key));
directoryHandler('refresh',(_owner,scope)=>selectedFiles.refresh(scope));
directoryHandler('confirm',(_owner,scope,key,hash)=>selectedFiles.confirm(scope,key,hash));
directoryHandler('locate',(_owner,scope,kind,target)=>selectedFiles.locate(scope,kind,target));
directoryHandler('peek',(_owner,kind,target)=>selectedFiles.peek(kind,target));
directoryHandler('aliases',(_owner,kind,target)=>targetAliases(fileServices,kind,target));
directoryHandler('close',(_owner,scope)=>selectedFiles.close(scope));
const personaService=personaFiles.createPersonaSync();
for(const method of ['bind','write','restore']){
  handleTrusted('persona-sync:'+method,async(event,...args)=>{
    if(!ownsWindow(event,mainWindow))return {ok:false,code:'persona-sync-unsafe'};
    try{return {ok:true,value:await personaService[method](...args)};}
    catch(error){return {ok:false,code:personaFiles.publicError(error)};}
  });
}
handleTrusted('model-key:seal', (_event,id,key) => modelVault.seal(id,key));
handleTrusted('model-key:open', (_event,id,blob) => modelVault.open(id,blob));
handleTrusted('model-transport:request',async(event,payload)=>{
  const owner=mainWindow;
  if (!ownsWindow(event,owner)) return {ok:false,code:'cancelled'};
  let sent=0;
  const result=await modelTransport.request(event.sender,payload,chunk=>{
    if (!ownsWindow(event,owner)) throw Error('cancelled');
    event.senderFrame.send('model-transport:event',payload.requestId,chunk);
    sent++;
  });
  return {...result,sent};
});
handleTrusted('model-transport:cancel',(event,id)=>{
  if (ownsWindow(event,mainWindow)) modelTransport.cancel(event.sender,id);
});
handleTrusted('model-transport:vertex',async(event,payload)=>{
  const owner=mainWindow;
  if (!ownsWindow(event,owner)) return {ok:false,code:'cancelled'};
  const result=await modelTransport.vertexAccessToken(event.sender,payload);
  return ownsWindow(event,owner) ? result : {ok:false,code:'cancelled'};
});
async function pickDirectory(event) {
  const owner = mainWindow;
  if (!ownsWindow(event, owner)) throw new Error('Untrusted application frame');
  const result = await dialog.showOpenDialog(owner, { properties: ['openDirectory'] });
  if (!ownsWindow(event, owner)) throw new Error('Picker window changed');
  return result.canceled ? '' : result.filePaths[0] || '';
}
handleTrusted('folders:pick', async (event, kind) => {
  const folder = await pickDirectory(event);
  return folder ? folders.select(kind, folder) : folders.getPaths();
});
handleTrusted('folders:list', (_event, folder) => folders.list(folder));
handleTrusted('folders:read', (_event, file) => folders.read(file));
handleTrusted('links:download', async (event, payload) => {
  if (!payload || !/^[a-zA-Z0-9_-]{1,80}$/.test(payload.id || '') || typeof payload.url !== 'string' || payload.url.length > 8192) return { ok:false, code:'invalid-url' };
  const owner = event.sender.id, key = `${owner}/${payload.id}`;
  if ([...linkRequests.keys()].filter((item) => item.startsWith(`${owner}/`)).length >= 2 || linkRequests.has(key)) return { ok:false, code:'busy' };
  const controller = new AbortController(); linkRequests.set(key,controller);
  const abort = () => controller.abort(); event.sender.once('destroyed',abort);
  try { return Object.assign({ ok:true },await downloadRemote(payload.url,{signal:controller.signal})); }
  catch (error) { return { ok:false, code:error.code || 'network' }; }
  finally { event.sender.removeListener('destroyed',abort);linkRequests.delete(key); }
});
handleTrusted('links:cancel', (event, id) => { linkRequests.get(`${event.sender.id}/${id}`)?.abort(); });
handleTrusted('folders:writeExpressions', async (event,payload) => {
  const window=mainWindow;
  const allowed=async()=> {
    if(!ownsWindow(event,window))return false;
    const current=await folders.getPaths();
    return ownsWindow(event,window) && sameFolder(current.cards,payload?.folder);
  };
  if(!await allowed())return {ok:false,code:'invalid-expression-folder'};
  try {
    return await exportExpressions(payload,fs.promises,{allowed,confirm:async preview=>{
      if(!await allowed())return false;
      const answer=await dialog.showMessageBox(window,overwriteOptions(preview,payload.lang || app.getLocale()));
      return answer.response===1 && allowed();
    }});
  } catch(err){
    return {ok:false,code:err.code || 'write-failed',reason:err.message,file:err.file || '',recovery:err.recovery || ''};
  }
});
// Fixed arity: renderer arguments can never supply the filesystem adapter.
for (const [action, invoke] of Object.entries({
  inspect:target=>stSync.inspect(target),
  readPreset:(target,file)=>stSync.readPreset(target,file),
  planNativePreset:(target,payload)=>stSync.planNativePreset(target,payload),
  applyNativePreset:(target,payload,options)=>stSync.applyNativePreset(target,payload,options),
  plan:(target,payload)=>stSync.plan(target,payload),
  apply:(target,payload,options)=>stSync.apply(target,payload,options),
  rollback:(target,options)=>stSync.rollback(target,options),
})) {
  handleTrusted('st-sync:'+action,(event,...args)=>ownsWindow(event,mainWindow)
    ? invoke(...args) : {ok:false,code:'unsafe-path'});
}
handleTrusted('themes:pick', pickDirectory);
handleTrusted('themes:inspect',(_event,target)=>themeInstall.inspectTarget(target));
handleTrusted('themes:read',(_event,target,name)=>themeInstall.readTheme(target,name));
handleTrusted('themes:activate',(_event,target,name,options)=>themeInstall.activateTheme(target,name,options));
handleTrusted('themes:install',(_event,target,payload)=>themeInstall.installTheme(target,payload));
handleTrusted('themes:sample',async (_event,id)=>{
  const entry=themeCatalog.find(item=>item.id===id);
  if(!entry)return {ok:false};
  const file=path.join(appRoot,'.runtime','theme-sources',entry.localFile);
  try{
    const resolved=await fs.promises.realpath(file),stat=await fs.promises.lstat(file);
    if(path.relative(resolved,file)!=='' || !stat.isFile() || stat.size>themeLimit)return {ok:false};
    const raw=await fs.promises.readFile(file);
    if(require('node:crypto').createHash('sha256').update(raw).digest('hex')!==entry.sha256)return {ok:false};
    return {ok:true,text:raw.toString('utf8')};
  }catch(_){return {ok:false};}
});
handleTrusted('bundles:install', async (event, files) => {
  const folder = await pickDirectory(event);
  if (!folder) return {canceled:true};
  try { return {ok:true,...await installBundle(folder,files)}; }
  catch (err) { return {ok:false,code:err.file !== undefined ? err.code : 'write-failed',file:err.file || ''}; }
});
