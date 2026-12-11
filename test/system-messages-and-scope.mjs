import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ctx = vm.createContext({structuredClone});
for (const name of ['formats', 'store', 'context-tools', 'pair-review', 'authoring-preview', 'ai-tasks'])
  vm.runInContext(read('js/' + name + '.js'), ctx, {filename:name});
const {TASystemMessages:M, NIJANAI:A} = ctx;
const plain = value => JSON.parse(JSON.stringify(value));
const entry = (id, content, comment = String(id)) => ({id, comment, content, keys:[comment], stExtensions:{unknown:0}});
const book = entries => ({id:0, name:'Archive', description:'原文', entries});
const store = () => {
  const values = new Map();
  const storage = {getItem:k => values.get(k), setItem:(k,v) => values.set(k,v)};
  const key = 'fixture-secret-123';
  return {values, storage, key, history:M.create(storage, () => [key])};
};

test('offline and desktop bundles use the package version and registered script order', () => {
  assert.equal(ctx.QUILVORI_VERSION, JSON.parse(read('package.json')).version);
  const scripts = read('index.html').match(/src="js\/[^"]+"/g);
  assert.ok(scripts.indexOf('src="js/pair-review.js"') >= 0);
  for (const caller of ['ai-tasks','studio']) assert.ok(scripts.indexOf('src="js/pair-review.js"') < scripts.indexOf('src="js/' + caller + '.js"'));
});

test('session history filters overlap, read counts and scoped clearing survive refresh, newest 120 retained', () => {
  const {history:h, storage} = store();
  h.put({category:'system',summary:'Notice'});
  const save = h.put({category:'storage',severity:'error',summary:'Save failed',work:{kind:'book',id:0,name:'书'}});
  const ai = h.task({id:'request',status:'running',phase:'waiting'});
  h.put({category:'alerts',severity:'warning'});
  assert.deepEqual(plain(h.counts()), {all:4,alerts:2,ai:1,storage:1,unread:4,hasError:true,running:ai.id});
  h.mark(save.id); assert.equal(h.counts().unread,3); assert.equal(h.counts().hasError,false);
  assert.equal(h.list('storage')[0].work.id,0);
  h.clear('alerts'); assert.deepEqual(plain(h.list().map(r=>r.category)),['ai','system']);
  h.mark(); assert.equal(h.counts().unread,0);
  const restored = M.create(storage);
  assert.equal(restored.list().length,2); assert.ok(!restored.counts().running);
  assert.equal(restored.list('ai')[0].status,'cancelled');
  restored.clear('all');
  for (let i=0;i<130;i++) restored.put({summary:String(i)});
  const recent = M.create(storage).list();
  assert.equal(recent.length,120); assert.equal(recent[0].summary,'129'); assert.equal(recent.at(-1).summary,'10');
});

test('coalesced read autosaves do not inflate unread counts or evict prior logs', () => {
  const {history:h} = store();
  const err = h.put({category:'alerts',severity:'error',event:'界面报错',summary:'Keep me'});
  for (let i=0;i<130;i++) {
    h.put({id:'storage-autosave',category:'storage',severity:'success',event:'资料库已保存',summary:'资料库已保存',read:true});
  }
  assert.equal(h.list('storage').length,1);
  assert.equal(h.list('storage')[0].read,true);
  assert.equal(h.counts().unread,1);
  assert.ok(h.list().some(row=>row.id===err.id));
});

test('live task snapshots merge by ID and scrub credentials, images and long text on ingest, restore and copy', () => {
  const {values, storage, key, history:h} = store();
  const raw64 = 'Y2F0'.repeat(70), token = 'other.private-token';
  const raw = [key, 'bEaReR ' + token, 'data:image/jpeg;base64,YWJjZA==',raw64].join(' ');
  const safe = text => {
    for (const privateText of [key,token,'bearer','data:image','YWJjZA==',raw64]) assert.ok(!text.toLowerCase().includes(privateText.toLowerCase()));
  };
  const first = h.task({id:'r',status:'running',model:'Writer',protocol:'chat',scope:'The Archive',phase:'waiting'},
    {route:'lore',work:{kind:'book',id:'0',name:raw}});
  h.mark(first.id);
  h.task({id:'r',status:'running',phase:'reasoning',reasoning:raw + ' thinking'}, {route:'home'});
  assert.equal(h.list()[0].read,true); assert.equal(h.list()[0].route,'lore');
  assert.ok(h.list()[0].reasoning.includes('thinking')); assert.equal(h.list()[0].event,'模型思考中');
  h.task({id:'r',status:'error',error:raw,output:raw,usage:{total_tokens:12},errorCode:'request-failed'});
  const [row] = h.list('ai');
  const long = h.task({id:'r',status:'error',reasoning:'开头'+'书'.repeat(6100)+'最新片段'});
  assert.ok(long.reasoning.startsWith('开头') && long.reasoning.endsWith('最新片段') && long.reasoning.length<=6000);
  assert.equal(h.list().length,1); assert.equal(row.id,first.id); assert.equal(row.scope,'The Archive');
  assert.equal(row.protocol,'chat'); assert.equal(row.model,'Writer'); assert.ok(row.settings);
  assert.ok(h.counts().hasError); assert.ok(!h.counts().running); assert.equal(row.read,false);
  assert.equal(JSON.parse(row.usage).total_tokens,12); safe(JSON.stringify(row)); safe(values.get(M.key));
  h.put({title:raw,summary:raw,detail:'书'.repeat(2700)+raw+'书'.repeat(800),route:raw});
  safe(values.get(M.key)); assert.ok(h.list()[0].detail.length <= 2800);
  values.set(M.key,JSON.stringify([{id:'legacy',detail:raw}]));
  const reloaded=M.create(storage,()=>[key]);
  safe(reloaded.list()[0].detail); safe(values.get(M.key)); safe(reloaded.clean(raw));
});

test('reference selection preserves order and full entries, excludes actual targets, and describes the outgoing projection', () => {
  const small = book([entry(0,'zero'),entry(2,'正文','Beacon'),entry('3','other')]), before = JSON.stringify(small);
  const all = A.referenceBook(small,'',['0','0','missing']);
  assert.deepEqual(plain(all.entries),small.entries.slice(1));
  assert.deepEqual(plain(all.scope.targetEntryIds),[0]); assert.equal(all.scope.omittedEntries,0);
  const manual = A.referenceBook(small,'',['2'],{mode:'selected',selectedIds:['3','0',0,2]});
  assert.deepEqual(plain(manual.entries),[small.entries[0],small.entries[2]]);
  const reverse = A.referenceBook(book([entry('0','zero')]),'',[],80000,{mode:'selected',selectedIds:[0]});
  assert.equal(reverse.entries[0].id,'0');
  const big = book([entry(0,'Target'),entry('ignored','无'.repeat(52000)),entry(2,'灯'.repeat(34000),'Beacon')]);
  const auto = A.referenceBook(big,'Please use Beacon',['0']);
  assert.deepEqual(plain(auto.entries),[big.entries[2]]); assert.equal(auto.scope.omittedEntries,1);
  const full = A.referenceBook(big,'',[0],{mode:'full',fullBudget:260000});
  assert.equal(full.scope.overLimit,false); assert.deepEqual(plain(full.entries),big.entries.slice(1));
  const card = {id:'0',name:'馆主',description:'本地文本'};
  const summary = A.describeReference({card,book:full});
  assert.equal(summary.card.selected,true); assert.equal(summary.card.name,'馆主');
  assert.deepEqual(plain(summary.book.entries),[{id:'ignored',name:'ignored'},{id:2,name:'Beacon'}]);
  assert.equal(summary.book.chars,ctx.TAContext.estimate(JSON.stringify(full)).chars);
  assert.equal(summary.book.tokens,ctx.TAContext.estimate(JSON.stringify(full)).tokens);
  assert.equal(summary.card.tokens,ctx.TAContext.estimate(JSON.stringify(card)).tokens);
  assert.deepEqual([summary.book.mode,summary.book.total,summary.book.included,summary.book.omitted],['full',3,2,0]);
  assert.equal(A.describeReference({card:null,book:null}).card.selected,false);
  assert.deepEqual(plain(A.referenceBook(small,'',[0],{mode:'selected',selectedIds:[]}).entries),[]);
  const manualLarge=A.referenceBook(book([entry(0,'书'.repeat(275000))]),'',[],{mode:'selected',selectedIds:['0']});
  assert.equal(manualLarge.entries.length,1); assert.equal(manualLarge.scope.overLimit,false);
  assert.equal(JSON.stringify(small),before); assert.equal(A.referenceBook(null),null);
});

test('80,000 character boundary, full hard limit and request-specific remaining budget', () => {
  const a=entry('x','','First'), b=entry('y','end','Last');
  a.content='甲'.repeat(80000-JSON.stringify([a,b]).length);
  const input=book([a,b]);
  assert.equal(JSON.stringify(input.entries).length,80000);
  assert.equal(A.referenceBook(input).entries.length,2);
  a.content+='甲'; assert.equal(A.referenceBook(input,'Last').entries.length,1);
  const huge=book(Array.from({length:8},(_,i)=>entry(i,'书'.repeat(48000))));
  const full=A.referenceBook(huge,'',[],{mode:'full',fullBudget:999999});
  assert.equal(full.scope.overLimit,true); assert.equal(full.scope.fitEntries,5);
  assert.equal(JSON.stringify(full).length <= 260000,true);
  assert.deepEqual(plain(full.entries),huge.entries.slice(0,5));
  const smaller=A.referenceBook(huge,'',[],{mode:'full',fullBudget:60000});
  assert.equal(smaller.scope.fitEntries,1); assert.equal(smaller.scope.omittedEntries,7);
  const desc=A.describeReference({book:smaller,card:null}); assert.ok(desc.book.overLimit);
});

test('every new phrase and template supplies six texts with matching placeholders', () => {
  const catalog={};
  vm.runInNewContext(read('src/authoring/system-messages-phrases.js'), {TAI18n:{add:(phrases,templates)=>Object.assign(catalog,phrases,templates)}});
  assert.ok(catalog['系统消息中心']); assert.ok(catalog['ref.count']);
  const vars=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for (const [key,row] of Object.entries(catalog)) {
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
    for(const value of Object.values(row)) { assert.ok(value.trim(),key); assert.deepEqual(vars(value),vars(row.zh),key); }
  }
});
