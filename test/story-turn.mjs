import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {unzipSync} from 'fflate';
import '../js/story-rules.js';
import '../js/story-turn.js';
import '../js/formats.js';
import '../js/store.js';
import '../js/context-tools.js';
import '../js/dialogue-tests.js';
import '../js/story-kit.js';

const gate={version:1,id:'sealed-letter',speaker:'First mate',reveal:'Read the letter',alternative:'Burn the letter'};
const entry={id:0,stUid:7,comment:'Captain',content:'The captain lives.',constant:true,stExtensions:{quilvori_story:gate}};
const book={id:0,name:'Paper Harbor',entries:[entry]};
const messages=[{name:'Mate',is_user:false,mes:'Whose letter?\nShow me.'},{name:'Player',is_user:true,mes:gate.reveal,
  extra:{quilvori_story_event:TAStoryRules.marker(gate,'reveal',gate.reveal),otherExtension:'private'}}];
const trace={format:'quilvori-story-turn',version:1,origin:'captured',evidenceSource:'st-world-info-message',historyStatus:'captured',speaker:gate.speaker,
  turn:3,swipe:0,model:'test model',reply:'I recognize the writing.',messages,entries:[{world:book.name,uid:7,
    ruleId:gate.id,title:'Captain',status:'eligible',choice:'reveal',turn:2,activation:'activated',injection:'confirmed',evidence:entry.content}]};

test('a captured native turn becomes a reproducible case across backups and later manuscript edits',()=>{
  const clean=TAStoryTurn.read({...trace,credentials:'unrelated',messages});
  assert.equal(clean.credentials,undefined);assert.equal(clean.messages[1].extra.otherExtension,undefined);
  const storyScene=TAStoryTurn.captureScene(clean);
  const sample={id:'ship',name:'Letter read',bookId:0,scanDepth:2,budget:2048,recursion:false,
    storyScene,dialogue:messages.map(m=>m.mes).join('\n'),expectations:TAStoryTurn.expectations(clean,book)};
  assert.deepEqual(sample.expectations,[{id:0,name:'Captain',active:true}]);
  const library=TAStore.verify({...TAStore.emptyLibrary(),worldBooks:[book],dialogueTests:[sample]});
  const again=library.dialogueTests[0];
  assert.equal(TADialogueTests.run(book,again).status,'pass');
  const beforeReply={...book,entries:[...book.entries,{id:9,keys:['Whose letter'],content:'A sealed envelope.'}]};
  assert.ok(TADialogueTests.run(beforeReply,again).active.some(row=>row.id===9),'scan depth counts native messages including multiline turns');
  const edited=structuredClone(book);edited.entries[0].stExtensions.quilvori_story.speaker='Purser';
  const delta=TADialogueTests.compare(TADialogueTests.run(book,again),TADialogueTests.run(edited,again));
  assert.deepEqual(delta.removed.map(row=>row.id),[0]);
  const missing={...sample};delete missing.storyScene;
  assert.equal(TADialogueTests.run(book,missing).status,'review');
  assert.equal(TAStoryTurn.restoreScene(sample.storyScene,sample.dialogue+'!'),null);
  assert.equal(TADialogueTests.run(book,{...sample,dialogue:sample.dialogue.replace(gate.reveal,'Do not read')}).status,'review');
  const budget=TADialogueTests.run(book,{...sample,budget:1});
  assert.equal(budget.status,'fail');assert.equal(budget.missed[0].reason,'超出预算');
  assert.equal(TAStoryTurn.read({...trace,messages:[{...messages[1],is_user:false}]}).messages[0].extra,undefined);
});
test('uncertain or unrelated evidence never becomes an assertion for a similarly titled entry',()=>{
  for(const changes of [{origin:'reconstructed'},{historyStatus:'changed'}]){
    assert.deepEqual(TAStoryTurn.expectations({...trace,...changes},book),[]);
  }
  const duplicate={...book,entries:[entry,{...entry,id:'other'}]};
  assert.deepEqual(TAStoryTurn.expectations(trace,duplicate),[]);
  const copy={...trace.entries[0],world:'Other book',uid:22,activation:'not-activated'};
  const both={...trace,entries:[copy,trace.entries[0]]};
  assert.equal(TAStoryTurn.matches(both,book).get(entry).uid,7);
  assert.deepEqual(TAStoryTurn.expectations(both,{...book,name:'Neither'}),[]);
  assert.deepEqual(TAStoryTurn.expectations({...trace,entries:[{...copy,activation:'unverified'}]},book),[]);
  assert.throws(()=>TAStoryTurn.read({...trace,entries:[{...copy,status:'broken'}]}),/invalid/);
  const long={...entry,content:('Shipwreck. '.repeat(100)+'\n\n').repeat(4)};
  assert.equal(TAContext.buildEdition({...book,entries:[long]},{split:true}).book.entries.length,1);
});
test('previously exported substring proofs keep the original excerpt and activation without upgrading their provenance',()=>{
  const archival=structuredClone(trace);
  delete archival.evidenceSource;
  const restored=TAStoryTurn.read(archival),row=restored.entries[0];
  assert.deepEqual([row.activation,row.injection,row.evidence,row.legacyExcerpt],['activated','unverified','',entry.content]);
  assert.deepEqual(TAStoryTurn.expectations(restored,book),[{id:0,name:'Captain',active:true}]);
  assert.equal(restored.reply,archival.reply);assert.equal(restored.messages.length,archival.messages.length);
  assert.deepEqual(TAStoryTurn.read(restored),restored);
  assert.equal(TAStoryTurn.read(trace).entries[0].injection,'confirmed');
});
test('offline extension download contains the exact companion source, shared rules and license',async()=>{
  let zip;
  TAStoryKit.download({downloadBlob:(name,blob)=>{assert.equal(name,'Quilvori-ST-story.zip');zip=blob;},showExport(){},t:key=>key});
  const contents=unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const names=['manifest.json','index.js','runtime.js','story-module.js','trace.js','strings.js','pack.js','pack-worker.js','importer.js','pack-panel.js','preset-drawer.js','cliche-radar.js','preset-diagnostics.js','style.css','rules.js','text-analysis.js','LICENSE'];
  assert.equal(names.length,17);
  const manifest=JSON.parse(new TextDecoder().decode(contents['quilvori-story/manifest.json']));
  assert.equal(manifest.version,QUILVORI_VERSION);
  assert.equal(manifest.js,'index.js');
  assert.deepEqual(Object.keys(contents).sort(),names.map(file=>'quilvori-story/'+file).sort());
  for(const file of names){
    const url=new URL(file==='LICENSE'?'../LICENSE':'../extensions/quilvori-story/'+file,import.meta.url);
    const original=(await readFile(url,'utf8')).replaceAll('\r\n','\n');
    assert.equal(new TextDecoder().decode(contents['quilvori-story/'+file]),original);
  }
  assert.equal(new TextDecoder().decode(contents['quilvori-story/rules.js']),(await readFile(new URL('../js/story-rules.js',import.meta.url),'utf8')).replaceAll('\r\n','\n'));
  const analysis=await readFile(new URL('../js/text-analysis.js',import.meta.url));
  assert.deepEqual(analysis,await readFile(new URL('../extensions/quilvori-story/text-analysis.js',import.meta.url)));
  assert.deepEqual(Buffer.from(contents['quilvori-story/text-analysis.js']),Buffer.from(analysis.toString().replaceAll('\r\n','\n')));
});
test('the playable original example round trips through the ordinary character and world-book formats',async()=>{
  const card=JSON.parse(await readFile(new URL('../examples/harbor-letter.json',import.meta.url),'utf8'));
  const book=TAFormats.worldInfoToBook(card.data.character_book,card.data.character_book.name,true);
  const native=TAFormats.bookToWorldInfo(book),entry=native.entries[1],gate=TAStoryRules.rule(entry);
  assert.equal(gate.speaker,card.data.name);assert.equal(entry.disable,true);assert.equal(native.entries[0].disable,false);
  assert.equal(TAStoryRules.authoredEnabled(entry),true);
  for(const [choice,status] of [['reveal','eligible'],['alternative','locked']]){
    const mes=gate[choice],extra={quilvori_story_event:TAStoryRules.marker(gate,choice,mes)};
    assert.equal(TAStoryRules.decision(gate,[{mes,is_user:true,extra}],card.data.name).status,status);
  }
});
