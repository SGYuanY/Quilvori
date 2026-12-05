const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// Use the same identity as the portable package, including when started via Electron.
const appId = 'io.github.shangguanqian.quilvori';
function windowDetails(app, shell, root) {
  const portable = app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE;
  const command = portable || process.execPath;
  const args = app.isPackaged ? '' : ' "' + root + '"';
  const details = {appId, relaunchCommand:'"' + command + '"' + args, relaunchDisplayName:'Quilvori'};
  if (app.isPackaged) return {...details, appIconPath:command, appIconIndex:0};
  const original = path.join(root,'img','quilvori.ico');
  let icon = original;
  try {
    const bytes = fs.readFileSync(original);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0,16);
    const dir = path.join(app.getPath('userData'),'Icons');
    fs.mkdirSync(dir,{recursive:true});
    const file = path.join(dir,'quilvori-'+hash+'.ico');
    try { fs.writeFileSync(file,bytes,{flag:'wx'}); }
    catch (error) { if(error.code!=='EEXIST' || !fs.readFileSync(file).equals(bytes)) throw error; }
    icon = file;
    for(const name of ['叙翎集.lnk','Quilvori.lnk']){
      const link = path.join(root,name);
      if(!fs.existsSync(link))continue;
      const old = shell.readShortcutLink(link);
      if(path.resolve(old.target).toLowerCase()!==path.resolve(command).toLowerCase() ||
         path.resolve(old.args.replace(/^"|"$/g,'')).toLowerCase()!==root.toLowerCase())continue;
      const previous=path.resolve(old.icon || command).toLowerCase();
      if(previous!==original.toLowerCase() && !(path.dirname(previous)===dir.toLowerCase() && /^quilvori-[a-f0-9]{16}\.ico$/.test(path.basename(previous))))continue;
      if(previous!==file.toLowerCase() || old.appUserModelId!==appId)
        shell.writeShortcutLink(link,'update',{icon:file,iconIndex:0,appUserModelId:appId});
    }
  } catch { /* Read-only profiles can still use the bundled window artwork. */ }
  return {...details,appIconPath:icon,appIconIndex:0};
}
module.exports={appId,windowDetails};
