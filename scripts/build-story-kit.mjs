import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import storyFiles from '../electron/story-files.js';
import {zipSync} from 'fflate';
import {writeChecksum} from './package-files.mjs';

// Embed the reviewed, fixed set of extension files. This also works in the
// desktop file:// renderer and offline Web without reading arbitrary local files.
async function storyKitArchive(root) {
  const entries={};
  for(const file of storyFiles){
    const bytes=await readFile(path.join(root,file));
    if(path.basename(file)==='text-analysis.js' && !bytes.equals(await readFile(path.join(root,'js/text-analysis.js'))))
      throw new Error('The companion and studio must ship identical text analysis scripts.');
    entries['quilvori-story/'+path.basename(file)]=Buffer.from(bytes.toString().replaceAll('\r\n','\n'));
  }
  return Buffer.from(zipSync(entries,{level:6,mtime:new Date(1980,0,1)}));
}

export async function storyKitScript(root) {
  const data=(await storyKitArchive(root)).toString('base64');
  return [
    '/* Bundled SillyTavern companion. Generated from extensions/quilvori-story/. */',
    '(function(root){',
    "  const archive='"+data+"';",
    '  function download(ui){',
    "    const bytes=Uint8Array.from(atob(archive),byte=>byte.charCodeAt(0));",
    "    const name='Quilvori-ST-story.zip';",
    "    ui.downloadBlob(name,new Blob([bytes],{type:'application/zip'}));",
    "    ui.showExport(name,ui.t('storyTurn.install'));",
    '  }',
    '  root.TAStoryKit={download};',
    '})(globalThis);',
  ];
}

if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const root=fileURLToPath(new URL('../',import.meta.url));
  const {version}=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
  const dest=path.join(root,'dist','Quilvori-'+version+'-ST-story.zip');
  await mkdir(path.dirname(dest),{recursive:true});
  await writeFile(dest,await storyKitArchive(root));await writeChecksum(dest);
  console.log('Packaged SillyTavern story companion: '+dest);
}
