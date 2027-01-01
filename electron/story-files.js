/* Single allowlist for the desktop installer, packaged app and downloadable ZIP. */
'use strict';
const files = [
  ...['manifest.json','index.js','runtime.js','story-module.js','trace.js','strings.js','pack.js','pack-worker.js','importer.js','pack-panel.js','preset-drawer.js','cliche-radar.js','preset-diagnostics.js','style.css','rules.js','text-analysis.js']
    .map(name=>'extensions/quilvori-story/'+name),
  'LICENSE',
];

// Both the ZIP and the installer discard source directories. Validate every
// segment first, then reject aliases before either consumer reads any bytes.
function flatten(sources=files) {
  const {segment}=require('../js/st-bundle');
  const seen=new Set();
  return sources.map(source=>{
    const parts=source.split('/');
    for(const part of parts){
      segment(part);
      if(!part.isWellFormed())throw new Error('Invalid companion path');
    }
    const name=parts.at(-1),key=name.normalize('NFC').toLowerCase();
    if(seen.has(key))throw new Error('Duplicate companion filename: '+name);
    seen.add(key);
    return ['quilvori-story/'+name,source];
  });
}
module.exports=Object.freeze(Object.defineProperty(files,'flatten',{value:flatten}));
