/* Single allowlist for the desktop installer, packaged app and downloadable ZIP. */
'use strict';
module.exports = Object.freeze([
  ...['manifest.json','index.js','trace.js','strings.js','pack.js','importer.js','pack-panel.js','style.css','rules.js','text-analysis.js']
    .map(name=>'extensions/quilvori-story/'+name),
  'LICENSE',
]);
