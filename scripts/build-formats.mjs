import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import ts from 'typescript';
import {syncEntryScripts} from './entry-scripts.mjs';
import {storyKitScript} from './build-story-kit.mjs';

// Keep the same classic-script entry point for file:// pages, Node and Workers.
const root = fileURLToPath(new URL('../', import.meta.url));
const print = diagnostics => ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => '\n',
});
const config = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {
  noEmit: false, noEmitOnError: true, newLine: ts.NewLineKind.LineFeed,
  outDir: path.join(root, 'dist', 'formats-compiler'),
}, {...ts.sys, onUnRecoverableConfigFileDiagnostic: error => {throw new Error(print([error]));}});
const program = ts.createProgram(config.fileNames, config.options);
const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) throw new Error(print(diagnostics));

function compile(relative) {
  const unit = program.getSourceFile(path.resolve(root, relative));
  if (!unit) throw new Error('Missing from tsconfig.json: '+relative);
  let compiled;
  const result = program.emit(unit, (name, text) => {if (name.endsWith('.js')) compiled = text;});
  if (result.emitSkipped || !compiled) throw new Error(print(result.diagnostics) || 'TypeScript emitted no JavaScript for '+relative);
  return compiled.trimEnd();
}

const outputs = new Set();
async function publish(relative, lines, {canonicalLF=false}={}) {
  if (outputs.has(relative)) throw new Error('Duplicate generated file: '+relative);
  outputs.add(relative);
  const destination = path.join(root, relative);
  const output = [...lines,''].join('\n').replace(/\r\n/g,'\n');
  new Script(output,{filename:relative});
  const previous = await readFile(destination,'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  const check=process.argv.includes('--check');
  if ((canonicalLF && !check ? previous : previous.replace(/\r\n/g,'\n')) === output) return;
  if (check) throw new Error(relative+' is stale. Run npm run build:formats.');
  await writeFile(destination,output);
}

// The order is part of the classic-script contract. Never silently drop a new
// source file or let the filesystem choose initialization or translation order.
async function readModules(directory, names, parse = source => source) {
  const modules = new Map();
  for (const file of (await readdir(path.join(root,directory))).sort()) {
    if (!file.endsWith('.js')) continue;
    const filename = directory+'/'+file;
    const source = (await readFile(path.join(root,filename),'utf8')).trimEnd();
    new Script(source,{filename});
    modules.set(file.slice(0,-3),parse(source,filename));
  }
  for (const name of names) {
    if (!modules.has(name)) throw new Error('Missing module: '+directory+'/'+name+'.js');
  }
  for (const name of modules.keys()) {
    if (!names.includes(name)) throw new Error('Unlisted module: '+directory+'/'+name+'.js');
  }
  if (new Set(names).size !== names.length) throw new Error('Duplicate module in '+directory);
  return modules;
}

// Read only static JSON data. Check the literal keys too, since JSON.parse
// discards an earlier definition when a single object repeats a key.
function readLocale(source, filename, owners) {
  const json = source.match(/^\s*module\.exports\s*=\s*(\{[\s\S]*\})\s*;$/)?.[1];
  if (!json) throw new Error('Expected a static locale export in '+filename);
  const catalog = JSON.parse(json);
  function checkKeys(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = new Set();
      for (const {name} of node.properties) {
        if (keys.has(name.text)) throw new Error('Duplicate locale key '+name.text+' in '+filename);
        if (name.text === '__proto__') throw new Error('Invalid locale key in '+filename);
        keys.add(name.text);
      }
    }
    ts.forEachChild(node,checkKeys);
  }
  checkKeys(ts.parseJsonText(filename,json));
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const languages = ['ru','ko','th'];
  const tokens = text => (text.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g) || []).sort().join();
  if (Object.keys(catalog).length !== 2 || !record(catalog.phrases) || !record(catalog.templates)) {
    throw new Error('Expected phrases and templates in '+filename);
  }
  for (const [kind,rows] of Object.entries(catalog)) {
    for (const [key,row] of Object.entries(rows)) {
      const label = kind+'.'+key;
      if (owners.has(key)) throw new Error('Duplicate locale key '+label+' in '+owners.get(key)+' and '+filename);
      owners.set(key,filename);
      if (!key.trim() || !record(row) || Object.keys(row).length !== languages.length ||
          languages.some(lang => typeof row[lang] !== 'string' || !row[lang].trim())) {
        throw new Error('Expected ru, ko and th translations for '+label+' in '+filename);
      }
      const expected = tokens(kind === 'phrases' ? key : row.ru);
      if (languages.some(lang => tokens(row[lang]) !== expected)) {
        throw new Error('Mismatched placeholders for '+label+' in '+filename);
      }
    }
  }
  return catalog;
}

// Preserve the five add calls and both dictionaries' insertion order. The
// reverse translation lookup keeps the first source for a shared translation.
const localeGroups = [
  ['model-shell','navigation-import','studio-creation','workshop-fields','tools-templates'],
  ['editors-works','backup-check'],
  ['story-memory','authoring-regex'],
  ['studio-tasks','studio-review'],
  ['themes-expressions'],
];
const owners = new Map();
const locales = await readModules('src/locales/ru-ko-th',localeGroups.flat(),(source,file) => readLocale(source,file,owners));
await publish('js/locales-ru-ko-th.js',[
  '/* Generated by npm run build:formats from src/locales/ru-ko-th/. */',
  '(function(root){',
  ...localeGroups.map(group => {
    const phrases = {}, templates = {};
    for (const name of group) {
      const part = locales.get(name);
      Object.assign(phrases,part.phrases);
      Object.assign(templates,part.templates);
    }
    const args = Object.keys(templates).length ? [phrases,templates] : [phrases];
    const literals = args.map(value => JSON.stringify(value,null,2).replaceAll('\n','\n  '));
    return '  root.TAI18n.add('+literals.join(', ')+');';
  }),
  '})(typeof globalThis!=="undefined"?globalThis:window);',
]);

for (const [directory,destination,names] of [
  ['src/studio','js/studio.js',['state','create','edit','review','render','index']],
  ['src/shell','js/ui.js',['core','navigation','io','settings']],
  ['src/views','js/views.js',['home','assets-prompts','tools','narrative','backup-guide']],
]) {
  const modules = await readModules(directory,names);
  await publish(destination,[
    '/* Generated by npm run build:formats from '+directory+'/. */',
    '(function (root) {',
    ...(directory === 'src/studio' ? ['  "use strict";'] : []),
    names.map(name => modules.get(name)).join('\n\n'),
    "})(typeof globalThis !== 'undefined' ? globalThis : window);",
  ]);
}

const {version} = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const adapter = await readFile(path.join(root, 'src/formats/workshop.js'), 'utf8');
const storyRules = ['/* Generated from src/story/rules.ts. Shared by Quilvori and SillyTavern. */', compile('src/story/rules.ts')];
await mkdir(path.join(root,'extensions/quilvori-story'),{recursive:true});
await publish('js/story-rules.js',storyRules);
await publish('extensions/quilvori-story/rules.js',storyRules);
await publish('js/story-turn.js', ['/* Generated from src/story/turn.ts. */',compile('src/story/turn.ts')]);
// Share only pure storage predicates and wire-format checks with the companion.
// Keep classic-script dependencies private, including when loaded as a native ES module.
async function shared(name, regions = false) {
  const source = (await readFile(path.join(root,'js',name+'.js'),'utf8')).trimEnd();
  if (!regions) return source;
  const parts = [...source.matchAll(/\/\/ <st-pack>\r?\n([\s\S]*?)\s*\/\/ <\/st-pack>/g)];
  if (!parts.length) throw new Error('Missing shared pack helpers in '+name);
  return parts.map(match=>match[1]).join('\n');
}
// Compile just the type-checked prefix of each namespace. The full modules
// also contain editor, library and history code that has no place in ST.
function packDecoder(file) {
  const source=program.getSourceFile(path.resolve(root,'src/formats',file+'.ts')).text;
  const parts=source.split('// </st-pack>');
  if(parts.length!==2)throw new Error('Missing pack decoder boundary in '+file);
  return ts.transpileModule(parts[0]+'\n}',{compilerOptions:{
    target:config.options.target,module:ts.ModuleKind.None,newLine:ts.NewLineKind.LineFeed,
  }}).outputText.trimEnd();
}
await publish('extensions/quilvori-story/pack.js',[
  '/* Generated by npm run build:formats from the shared Quilvori pack and native format helpers. */',
  'globalThis.TAStPack = (function (globalThis, module) {',
  "  'use strict';",
  await shared('store',true), '  globalThis.TAStore = {idKey,sameId,sameValue};',
  await shared('prompt-presets',true), '  globalThis.TAPromptPresets = {presetToExport};',
  await shared('st-bundle',true), '  globalThis.TAStBundle = {maxFiles,maxBytes,segment,checkImage};',
  packDecoder('chat-presets'),packDecoder('chat-preset-assets'),
  '  Object.assign(globalThis,{TAChatPresets,TAChatPresetAssets});',
  await shared('png'), await shared('st-sync-merge'), await shared('st-pack',true),
  '  return globalThis.TAStPack;',
  '})({});',
]);
await publish('js/story-editor.js',[
  '/* Generated from src/story/. */',
  ...await Promise.all(['phrases','turn-phrases','turn-panel','editor'].map(async name=>
    (await readFile(path.join(root,'src/story/'+name+'.js'),'utf8')).trimEnd())),
]);
await publish('js/model-providers.js', [
  '/* Generated by npm run build:formats from src/model/. */',
  '(() => {', compile('src/model/registry.ts'), compile('src/model/adapters.ts'),
  compile('src/model/request-budget.ts'), compile('src/model/authoring-preset.ts'),
  'globalThis.TAAuthoringPreset = Object.freeze(TAAuthoringPreset);',
  'globalThis.TAModelProviders = Object.freeze(TAModelProviders);', '})();',
  ...await Promise.all(['phrases','settings-panel','profile-picker','authoring-preset-panel'].map(async name =>
    (await readFile(path.join(root,'src/model/'+name+'.js'),'utf8')).trimEnd())),
]);
const imageModules = await readModules('src/image',['phrases','studio-panel','expression-panel']);
await publish('js/image-studio.js', [
  '/* Generated by npm run build:formats from src/image/. */',
  '(() => {', "  'use strict';",
  "  if (typeof module !== 'undefined' && module.exports) {",
  "    if (!globalThis.TAModelProviders) require('./model-providers.js');",
  "    globalThis.TAStSyncMerge ??= require('./st-sync-merge.js');",
  "    globalThis.TAStBundle ??= require('./st-bundle.js');",
  "  }",
  ...['registry','zip','adapters','client','gallery','prompt-craft','expressions'].map(name => compile('src/image/'+name+'.ts')),
  '  const api = {TAImageProviders,TAImageZip,TAImageAdapters,TAImageClient,TAImageGallery,TAImagePromptCraft,TAImageExpressions};',
  '  Object.assign(globalThis,api);',
  "  if (typeof module !== 'undefined' && module.exports) module.exports = api;",
  '})();', imageModules.get('phrases'), imageModules.get('studio-panel'), imageModules.get('expression-panel'),
]);
await publish('js/chat-presets.js', [
  '/* Generated from the chat preset formats, history and synchronization modules. */',
  '(() => {', "  'use strict';",
  compile('src/formats/chat-presets.ts'), compile('src/storage/chat-preset-history.ts'),
  compile('src/formats/chat-preset-stitch.ts'), compile('src/formats/chat-preset-ai.ts'),
  compile('src/formats/chat-preset-ui-meta.ts'), compile('src/sync/chat-preset.ts'),
  compile('src/formats/chat-preset-assets.ts'),
  compile('src/formats/st-script-inspector.ts'), compile('src/formats/chat-preset-recipes.ts'),
  compile('src/formats/chat-preset-catalog.ts'),
  '  const api = {TAChatPresets,TAChatPresetHistory,TAChatPresetStitch,TAChatPresetAI,TAChatPresetUIMeta,TAChatPresetSync,TAChatPresetAssets,TAStScriptInspector,TAChatPresetCatalog,TAChatPresetRecipes};',
  '  Object.assign(globalThis,api);',
  "  if (typeof module !== 'undefined' && module.exports) module.exports = api;",
  '})();',
]);
await publish('js/chat-preset-ui.js', [
  '/* Generated by npm run build:formats from src/authoring/chat-preset-*.js. */',
  ...await Promise.all(['phrases','panel','tools-panel','ai-panel','templates-panel','recipes-panel'].map(async part=>
    (await readFile(path.join(root,'src/authoring/chat-preset-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/formats.js', [
  '/* Generated by npm run build:formats from src/formats/. */',
  `globalThis.QUILVORI_VERSION = ${JSON.stringify(version)};`,
  compile('src/sync/file-hints.ts'),
  '(function () {', compile('src/formats/card-world.ts'), compile('src/formats/backup-blob.ts'), adapter.trimEnd(), '})();',
  compile('src/formats/portrait-image.ts'),
  compile('src/creation/json-recovery.ts'),
]);
for (const [source, destination] of [
  ['src/restore/work-restore.ts','js/work-restore.js'],
  ['src/creation/work-outcomes.ts','js/work-outcomes.js'],
]) {
  await publish(destination, ['/* Generated by npm run build:formats from '+source+'. */', compile(source)]);
}
const syncParts = await Promise.all(['phrases','session','panel'].map(name =>
  readFile(path.join(root, 'src/sync/world-sync-'+name+'.js'), 'utf8')));
await publish('js/world-sync.js', [
  '/* Generated by npm run build:formats from src/sync/. */',
  compile('src/sync/world-sync.ts'), (await readFile(path.join(root,'src/sync/file-sync.js'),'utf8')).trimEnd(),
  ...syncParts.map(text => text.trimEnd()),
]);
await publish('js/card-sync.js', [
  '/* Generated by npm run build:formats from src/sync/. */',
  compile('src/sync/card-sync.ts'),
  ...await Promise.all(['phrases','portraits','session','panel'].map(async name =>
    (await readFile(path.join(root,'src/sync/card-sync-'+name+'.js'),'utf8')).trimEnd())),
]);
await publish('js/sync-overview.js', [
  '/* Generated by npm run build:formats from src/sync/overview*. */',
  compile('src/sync/overview.ts'),
  ...await Promise.all(['directory','session','link','phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/sync/overview-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/restore-verification.js', [
  '/* Generated by npm run build:formats from src/restore/. */',
  compile('src/restore/verification.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/restore/verification-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/restore/rehearsal.ts'),
  ...await Promise.all(['client','phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/restore/rehearsal-'+part+'.js'),'utf8')).trimEnd())),
  ...await Promise.all(['backup-preview','backup-preview-client'].map(async name =>
    (await readFile(path.join(root,'src/restore/'+name+'.js'),'utf8')).trimEnd())),
]);
await publish('js/entry-impact.js', [
  '/* Generated by npm run build:formats from src/collection/. */',
  compile('src/collection/entry-impact.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/collection/entry-impact-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/work-page.js', [
  '/* Generated by npm run build:formats from src/collection/. */',
  compile('src/collection/work-page.ts'),
  ...await Promise.all(['phrases','view'].map(async name =>
    (await readFile(path.join(root,'src/collection/work-page-'+name+'.js'),'utf8')).trimEnd())),
]);
await publish('js/record-edits.js', [
  '/* Generated by npm run build:formats from src/storage/ and src/creation/first-card.ts. */',
  compile('src/storage/record-edits.ts'),
  compile('src/creation/first-card.ts'),
  compile('src/storage/creation-sessions.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/storage/creation-sessions-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/storage/entry-undo.ts'),
  (await readFile(path.join(root,'src/storage/entry-undo-panel.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/storage/record-review.js'),'utf8')).trimEnd(),
]);
await publish('js/pair-review.js', [
  '/* Generated by npm run build:formats from src/creation/pair-review*, reference-scope and batch-runner. */',
  compile('src/creation/reference-scope.ts'), compile('src/creation/pair-review.ts'),
  compile('src/creation/batch-runner.ts'),
  (await readFile(path.join(root,'src/creation/pair-batch-panel.js'),'utf8')).trimEnd(),
  ...await Promise.all(['phrases','locks','panel'].map(async part =>
    (await readFile(path.join(root,'src/creation/pair-review-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/persona-settings.js', [
  '/* Generated by npm run build:formats from src/personas/persona-settings.ts. */',
  compile('src/personas/persona-settings.ts'),
]);
await publish('js/dialogue-tests.js', [
  '/* Generated by npm run build:formats from src/context/. */',
  compile('src/context/dialogue-tests.ts'),
  ...await Promise.all(['phrases','report','panel'].map(async part =>
    (await readFile(path.join(root,'src/context/dialogue-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/personas.js', [
  '/* Generated by npm run build:formats from src/personas/. */',
  compile('src/personas/personas.ts'),
  ...await Promise.all(['phrases','review-phrases','ai','sync','panel'].map(async part =>
    (await readFile(path.join(root,'src/personas/persona-'+part+'.js'),'utf8')).trimEnd())),
]);
const textSources=['src/text/spans.ts','src/text/cliche-radar.ts'];
const textAnalysis=[
  '/* Generated by npm run build:formats from src/text/. */',
  '(() => {', "  'use strict';",
  ...textSources.map(compile),
  '  globalThis.TATextSpans = TATextSpans;',
  '  globalThis.TAClicheRadar = TAClicheRadar;',
  "  if (typeof module !== 'undefined' && module.exports) module.exports = TATextSpans;",
  '})();',
];
// A Windows checkout may have converted only the surviving copy to CRLF.
await publish('js/text-analysis.js',textAnalysis,{canonicalLF:true});
await publish('extensions/quilvori-story/text-analysis.js',textAnalysis,{canonicalLF:true});
await publish('js/authoring-preview.js', [
  '/* Generated by npm run build:formats from src/authoring/. */',
  compile('src/authoring/system-messages.ts'),
  compile('src/authoring/macros.ts'), compile('src/authoring/status-preview.ts'),
  compile('src/authoring/status-builder.ts'), compile('src/authoring/status-live.ts'),
  compile('src/authoring/status-ai.ts'), compile('src/authoring/regex-workshop.ts'),
  compile('src/authoring/portrait-studio.ts'), compile('src/authoring/publish-kit.ts'),
  compile('src/authoring/vision-card.ts'), compile('src/authoring/lore-extractor.ts'),
  compile('src/authoring/editor-copilot.ts'),
  (await readFile(path.join(root,'src/creation/creation-batch-phrases.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/creation-adaptive.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/creation-bundle.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/first-card-sample.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/first-card-phrases.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/first-card-delivery.js'),'utf8')).trimEnd(),
  (await readFile(path.join(root,'src/creation/first-card-panel.js'),'utf8')).trimEnd(),
  ...await Promise.all(['phrases','panel','export-slip-phrases','export-slip','status-builder-phrases','status-live-editor','status-builder-panel','regex-workshop-phrases',
    'publish-studio-phrases','portrait-studio-panel','publish-kit-panel',
    'system-messages-phrases','system-messages-panel','editor-copilot-phrases','editor-copilot-panel',
    'cliche-radar-phrases','cliche-radar-panel','bg-task-tray-phrases','bg-task-tray',
    'ai-extract-phrases','ai-extract-panel','vision-card-panel','lore-extractor-panel'].map(async name =>
    (await readFile(path.join(root,'src/authoring/'+name+'.js'),'utf8')).trimEnd())),
]);
await publish('js/context-assembler.js', [
  '/* Generated by npm run build:formats from src/context/. */',
  compile('src/context/chat-preset-assembly.ts'), compile('src/context/assembler.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/context/assembler-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/context/lore-cascade.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/context/lore-cascade-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/context/lore-outline.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/context/lore-outline-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/playtest.js', [
  '/* Generated by npm run build:formats from src/creation/playtest* and ab-playtest*. */', compile('src/creation/playtest.ts'),
  ...await Promise.all(['phrases','status-panel','panel'].map(async part =>
    (await readFile(path.join(root,'src/creation/playtest-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/creation/ab-playtest.ts'),
  ...await Promise.all(['phrases','panel'].map(async part =>
    (await readFile(path.join(root,'src/creation/ab-playtest-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/writing-references.js', [
  '/* Generated from src/creation/writing-*, src/authoring/authoring-presets* and src/creation/world-blueprint*. */',
  compile('src/creation/writing-references.ts'),
  ...await Promise.all(['session','phrases','review','panel'].map(async name=>
    (await readFile(path.join(root,'src/creation/writing-source-'+name+'.js'),'utf8')).trimEnd())),
  compile('src/authoring/authoring-presets.ts'),
  ...await Promise.all(['phrases','panel'].map(async part=>
    (await readFile(path.join(root,'src/authoring/authoring-presets-'+part+'.js'),'utf8')).trimEnd())),
  compile('src/creation/world-blueprint.ts'),
  ...await Promise.all(['phrases','panel'].map(async part=>
    (await readFile(path.join(root,'src/creation/world-blueprint-'+part+'.js'),'utf8')).trimEnd())),
]);
await publish('js/linked-review.js', [
  '/* Generated from src/collection/linked-review* and canon-lint*. */',compile('src/collection/linked-review.ts'),
  ...await Promise.all(['phrases','panel'].map(async name=>
    (await readFile(path.join(root,'src/collection/linked-review-'+name+'.js'),'utf8')).trimEnd())),
  compile('src/collection/canon-lint.ts'),
  ...await Promise.all(['phrases','panel'].map(async name=>
    (await readFile(path.join(root,'src/collection/canon-lint-'+name+'.js'),'utf8')).trimEnd())),
]);
syncEntryScripts(root, {check: process.argv.includes('--check')});
await publish('js/story-kit.js',await storyKitScript(root));
// Compare the documented boundary with actual publish calls, including loop outputs.
const rules = (await readFile(path.join(root,'AGENTS.md'),'utf8')).replaceAll('\r\n','\n');
const section = rules.split(/^## 1\. /m)[1]?.split(/^## /m)[0];
const documented = section?.match(/^```text\n([\s\S]*?)\n```$/m)?.[1].split('\n') ?? [];
const missing = [...outputs].filter(file => !documented.includes(file));
const extra = documented.filter((file,i) => !outputs.has(file) || documented.indexOf(file) !== i);
if (missing.length || extra.length || !section?.includes(outputs.size+' 个生成产物')) {
  throw new Error(`AGENTS.md must list all ${outputs.size} generated files. Missing [${missing}], extra or duplicate [${extra}].`);
}
console.log('Verified typed formats, backup restore, AI work outcomes, file sync, work pages, player personas, authoring previews, image studio, dialogue tests, edit conflicts and HTML scripts and styles.');
