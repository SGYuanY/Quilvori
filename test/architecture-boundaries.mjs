import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = fileURLToPath(new URL('../',import.meta.url));
const script = name => readFileSync(path.join(root,'js',name+'.js'),'utf8');

test('handwritten modules stay small and parse independently of the generated wrapper', () => {
  for (const [directory,min,max,limit] of [
    ['locales/ru-ko-th',8,12,700], ['studio',5,6,700], ['shell',4,4,600], ['views',4,5,550],
  ]) {
    const folder = path.join(root,'src',directory);
    const files = readdirSync(folder,{recursive:true}).filter(name => name.endsWith('.js'));
    assert.ok(files.length >= min && files.length <= max,directory+' module count: '+files.length);
    for (const file of files) {
      const filename = path.join(folder,file);
      const source = readFileSync(filename,'utf8');
      const lines = source.replace(/\r?\n$/,'').split(/\r?\n/).length;
      assert.ok(source.trim() && lines <= limit,filename+' lines: '+lines+' (limit '+limit+')');
      execFileSync(process.execPath,['--check',filename],{windowsHide:true});
    }
  }
});

// Snapshots from 7bbbda0 after TAI18n.add merged the original per-language
// overrides, plus four v1.11.1 sticker-entry choices. Keep key order and values for reverse lookup.
const baseline = {
  phrases: {
    count:976,
    keys:'1779e41e56cbebb429fc8be5c917ff0f8b1d2c2d93b16acb11e38c51a598e6ae',
    values:'4156ba7301554f6b2011d17a5118100102ed41f262d0eb1e33f3b90902bc3bb7',
  },
  templates: {
    count:124,
    keys:'9791adeecd097aa01e7d586e84fcc2c3d09d12e0d5948b9b97137f03c7314f51',
    values:'f2f9f7030a6297e68c91eb9fe17d6b92e36443f08ea53e5dfe3107e827cc678d',
  },
};
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

test('Russian, Korean and Thai register identical key sets once, with every original translation', () => {
  const source = script('locales-ru-ko-th');
  // At runtime two equal keys inside the same literal would already be one.
  function checkLiterals(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const seen = new Set();
      for (const property of node.properties) {
        assert.ok(ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name));
        const key = property.name.text;
        assert.ok(!seen.has(key),'Duplicate literal: '+key);
        seen.add(key);
      }
    }
    ts.forEachChild(node,checkLiterals);
  }
  checkLiterals(ts.createSourceFile('locales-ru-ko-th.js',source,ts.ScriptTarget.Latest));

  const calls = [], tables = {phrases:new Map(),templates:new Map()};
  function add(phrases,templates = {}) {
    calls.push(arguments.length);
    for (const [kind,rows] of Object.entries({phrases,templates})) {
      for (const [key,row] of Object.entries(rows)) {
        assert.ok(!tables.phrases.has(key) && !tables.templates.has(key),'Duplicate registration: '+kind+'.'+key);
        assert.deepEqual(Object.keys(row).sort(),['ko','ru','th'],kind+'.'+key);
        for (const lang of ['ru','ko','th']) {
          assert.ok(typeof row[lang] === 'string' && row[lang].trim(),kind+'.'+key+'.'+lang);
        }
        tables[kind].set(key,row);
      }
    }
  }
  vm.runInNewContext(source,{TAI18n:{add}});
  assert.deepEqual(calls,[2,1,1,1,2]);
  for (const [kind,table] of Object.entries(tables)) {
    const keys = [...table.keys()];
    assert.equal(keys.length,baseline[kind].count,kind);
    assert.equal(digest(keys),baseline[kind].keys,kind+' key order');
    const values = keys.sort().map(key => {
      const {ru,ko,th} = table.get(key);
      return [key,ru,ko,th];
    });
    assert.equal(digest(values),baseline[kind].values,kind+' translations');
  }
});

// Public members in registration order and Function.length at 7bbbda0.
function checkAPI(api,expected,asyncMethods = []) {
  assert.deepEqual(Reflect.ownKeys(api),Object.keys(expected));
  for (const [key,arity] of Object.entries(expected)) {
    const member = api[key];
    if (typeof arity === 'string') {
      assert.equal(typeof member,arity,key);
      continue;
    }
    assert.equal(typeof member,'function',key);
    assert.equal(member.length,arity,key);
    assert.equal(member.constructor.name,asyncMethods.includes(key) ? 'AsyncFunction' : 'Function',key);
  }
}

test('classic scripts expose the original shell, studio, event hooks and 21 view registrations', () => {
  const events = [], registrations = [];
  const context = vm.createContext({
    addEventListener(name,listener) { events.push([name,listener.name,listener.length]); },
    TACollectionControls:{}, TACharacterEditor:{render(stage){}}, TAConsistencyPanel:{render(stage){}},
    TALibraryDB:{start(views) { registrations.push(views); }},
  });
  const before = Reflect.ownKeys(context);
  for (const name of ['ui','studio','views']) vm.runInContext(script(name),context,{filename:name+'.js'});
  assert.deepEqual(Reflect.ownKeys(context),[...before,'TAUI','NIJANStudio']);
  checkAPI(context.TAUI,{
    hint:1, readImage:1, commitCurrentLibrary:1, bindWork:2, editingRevision:0, ROUTES:'object', state:'object',
    esc:1, pageTitleMarkup:0, toast:1, ask:1, dialogTabStops:1, downloadBlob:2, downloadText:3, downloadJson:2,
    pickFile:2, readText:1, readDataUrl:1, copyText:1, safeName:1, assetById:1, imageUrl:1, isPreviewBlob:2,
    charById:1, selected:2, matchQuery:1, markDirty:3, flush:0, commitLibrary:1, applyTheme:0, ensureTheme:0,
    go:1, openAddress:1, setAddress:1, renderStage:0, show:1, flyPlane:1, openSettings:0, field:3, fold:4,
    mountFolds:2, area:3, text:3, bindFields:3, picker:3, bindPicker:2, empty:4, confirmLoadDemo:0,
    confirmClear:0, mount:1, t:2, estimateLength:1, mountLengths:1, showExport:2, fillLesson:2,
    enhanceSelect:1, readFolders:1,
  },['readImage','commitCurrentLibrary','copyText','flush','commitLibrary','confirmLoadDemo','confirmClear','readFolders']);
  checkAPI(context.NIJANStudio,{
    openPlaytest:0, render:1, openFor:1, openPair:2, openDraft:1, recoverWork:5, recoverOutput:2,
    migrateSessionDrafts:1, refreshSavedDrafts:0, flushPersist:0, paintConnection:0, selectKit:0,
    worldTestPlans:1, resetAfterClear:0, running:0, entryTitle:1, cardContent:1, bookContent:1,
    reference:0, modelReference:1, openSource:2, editContext:1, formatValue:1, applyExternal:1,
  },['openDraft','recoverWork','recoverOutput','migrateSessionDrafts','applyExternal']);
  assert.deepEqual(events,[
    ['pagehide','',0], ['nijan-task','',1], ['quilvori-drafts','paintRecord',0],
    ['quilvori-credential-status','paintConnection',0],
  ]);
  assert.equal(registrations.length,1);
  const views = registrations[0];
  checkAPI(views,{
    home:1, resources:1, themes:1, studio:1, characters:1, personas:1, lore:1, prompts:1, groups:1, chat:1,
    assets:1, regex:1, quick:1, timeline:1, graph:1, check:1, script:1, backup:1, sections:1, memory:1, tutorial:1,
  });
  assert.equal(views.characters,context.TACharacterEditor.render);
  assert.equal(views.check,context.TAConsistencyPanel.render);
  assert.deepEqual(Array.from(context.TAUI.ROUTES,route => route.id).sort(),Object.keys(views).sort());
});
