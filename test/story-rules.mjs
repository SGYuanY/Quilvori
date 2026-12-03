import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
for (const name of ['png','formats','story-rules','world-sync','card-sync']) require('../js/'+name+'.js');
const {TAStoryRules: story, TAFormats: formats, TAWorldSync: books, TACardSync: cards, TAPng: png} = globalThis;
const rule = {version:1,id:'harbor-letter',speaker:'Mate',reveal:'Hand over the letter',alternative:'Burn the letter'};
const makeBook = (enabled = true) => ({id:'harbor',name:'Harbor',entries:[
  {id:0,stUid:0,comment:'The captain',content:'The captain is alive.',constant:true,enabled,
    stExtensions:{quilvori_story:structuredClone(rule),other:{color:'blue'}}},
  {id:'plain',stUid:1,comment:'The pier',content:'A wooden pier.',constant:true,enabled:true},
]});
const action = (choice,text = rule[choice]) => ({is_user:true,mes:text,extra:{quilvori_story_event:story.marker(rule,choice,text)}});
const resolveSide = (plan, choose) => Object.fromEntries(plan.rows.map(row => [row.key,choose(row)]));

test('rules normalize visible names, validate choices and recognize damaged or future gates', () => {
  assert.deepEqual(story.rule({stExtensions:{quilvori_story:{...rule,speaker:' Cafe\u0301 ',alternative:undefined}}}),
    {...rule,speaker:'Café',alternative:''});
  for (const value of [null, {...rule,version:2}, {...rule,speaker:null}, {...rule,id:''}, {...rule,reveal:'  '},
    {...rule,reveal:'Cafe\u0301',alternative:'Café'}]) {
    const entry = {extensions:{quilvori_story:value}};
    assert.ok(story.hasRule(entry)); assert.equal(story.rule(entry),null);
    assert.equal(story.decision(story.rule(entry),[action('reveal')],'Mate').status,'locked');
  }
  assert.equal(story.hasRule({extensions:{quilvori_story_enabled:true}}),true);
  assert.equal(story.hasRule({extensions:{other:{}}}),false);
  assert.equal(story.marker({...rule,alternative:''},'alternative','Burn'),null);
  assert.equal(story.marker(rule,'missing','Hand over'),null);
});

test('only the exact committed event in the selected branch and swipe controls eligibility', () => {
  const greeting = {mes:'The captain disappeared.'}, open = action('reveal'), burn = action('alternative');
  const run = (messages,speaker='Mate') => story.decision(rule,messages,speaker);
  const locked = {status:'locked',choice:null,turn:null}, visible = {status:'eligible',choice:'reveal',turn:2};
  assert.deepEqual(run([greeting,{mes:open.mes}]),locked);
  assert.deepEqual(run([greeting,open]),visible);
  assert.deepEqual(run([greeting,burn]),{status:'locked',choice:'alternative',turn:2});
  assert.deepEqual(run([greeting,open,burn]),{status:'locked',choice:'alternative',turn:3});
  assert.deepEqual(run([greeting,{...open,mes:open.mes+'!'}]),locked);
  for (const overrides of [{is_system:true},{is_system:'true'},{is_user:false},{is_user:undefined}]) {
    assert.deepEqual(run([greeting,{...open,...overrides}]),locked);
  }
  assert.deepEqual(story.decision({...rule,alternative:''},[burn],'Mate'),{status:'locked',choice:'alternative',turn:1});
  assert.deepEqual(run([greeting,open].slice(0,1)),locked);
  assert.deepEqual(run([greeting,open],'Chandler'),{status:'other-speaker',choice:null,turn:null});
  assert.equal(story.decision({...rule,speaker:''},[open],'Chandler').status,'eligible');
  const duplicateText = {...open,swipes:[open.mes,open.mes],swipe_info:[{extra:open.extra},{extra:{}}],swipe_id:0};
  assert.deepEqual(run([greeting,duplicateText]),visible);
  for (const id of [-1,1,2,undefined]) assert.deepEqual(run([greeting,{...duplicateText,swipe_id:id}]),locked);
  assert.deepEqual(run([greeting,{...open,extra:{quilvori_story_event:{...open.extra.quilvori_story_event,ruleId:'another-book'}}}]),locked);
  assert.deepEqual(run(JSON.parse(JSON.stringify([greeting,open]))),visible);
});

test('a book scan reads the transcript once; single-rule checks can stop at the most recent choice', () => {
  const gates = Array.from({length:40},(_,index) => ({...rule,id:'gate-'+index,speaker:index%7===1?'Captain':'Mate'}));
  const rows = Array.from({length:400},(_,index) => {
    const gate = gates[index % gates.length], choice = index % 3 ? 'reveal' : 'alternative', text = gate[choice];
    return {is_user:true,mes:text,extra:{quilvori_story_event:story.marker(gate,choice,text)}};
  });
  const lastGate = gates.at(-1), firstGate = gates[0], picked = rows[0];
  const rejected = {...picked,swipes:[picked.mes,picked.mes],swipe_id:1,swipe_info:[{extra:picked.extra},{extra:{}}]};
  rows.splice(rows.length-1,0,rejected);
  let reads = 0;
  const counted = rows.map((_,index)=>index);
  for (const index of counted.keys()) Object.defineProperty(counted,index,{get:() => {reads++; return rows[index];}});
  const evaluate = story.evaluator(counted,'Mate');
  for (const gate of [...gates,{...rule,id:'absent'},null]) {
    assert.deepEqual(evaluate(gate),story.decision(gate,rows,'Mate'));
    assert.deepEqual(evaluate(gate),story.decision(gate,rows,'Mate'));
  }
  assert.equal(reads,rows.length);
  assert.equal(story.decision(lastGate,counted,'Mate').turn,rows.length);
  assert.equal(reads,rows.length+1);
  story.decision(lastGate,counted,'Captain');
  assert.equal(reads,rows.length+1);
  rows.push({is_user:true,mes:firstGate.reveal,extra:{quilvori_story_event:story.marker(firstGate,'reveal',firstGate.reveal)}});
  assert.notEqual(evaluate(firstGate).turn,rows.length);
  assert.equal(story.evaluator(rows,'Mate')(firstGate).turn,rows.length);
  assert.deepEqual(story.evaluator(null,'Captain')(firstGate),story.decision(firstGate,null,'Captain'));
});

test('standalone and embedded books keep controlled entries physically off, preserving author enable and vendor data', () => {
  for (const enabled of [true,false]) {
    const original = makeBook(enabled), snapshot = structuredClone(original);
    const standalone = formats.bookToWorldInfo(original);
    const character = formats.characterToCard({name:'Mate'},original);
    const embedded = character.data.character_book;
    assert.equal(standalone.entries[0].disable,true); assert.equal(embedded.entries[0].enabled,false);
    assert.equal(standalone.entries[1].disable,false); assert.equal(embedded.entries[1].enabled,true);
    for (const row of [standalone.entries[0],embedded.entries[0]]) {
      assert.equal(story.authoredEnabled(row),enabled); assert.deepEqual(story.rule(row),rule);
    }
    for (const file of [standalone,character]) {
      const restored = formats.worldInfoToBook(file).entries[0];
      assert.equal(story.authoredEnabled(restored),enabled); assert.equal(restored.enabled,enabled);
      assert.deepEqual(story.rule(restored),rule);
      assert.deepEqual(restored.stExtensions.other,snapshot.entries[0].stExtensions.other);
      assert.equal(Object.hasOwn(restored.stExtensions,'quilvori_story_enabled'),false);
    }
    assert.deepEqual(original,snapshot);
    const oldExtraction = {...standalone,originalData:embedded,entries:structuredClone(standalone.entries)};
    delete oldExtraction.entries[0].extensions;
    const recovered = formats.worldInfoToBook(oldExtraction).entries[0];
    assert.equal(recovered.enabled,enabled); assert.deepEqual(story.rule(recovered),rule);
  }
  const orphan = formats.worldInfoToEntries({entries:{0:{content:'x',disable:false,extensions:{quilvori_story_enabled:true}}}})[0];
  assert.equal(story.hasRule(orphan),true); assert.equal(story.rule(orphan),null);
  assert.equal(formats.bookToWorldInfo({entries:[orphan]}).entries[0].disable,true);
});

test('a changed native or embedded activation switch is repaired without discarding unrelated manual edits', () => {
  const local = makeBook(), base = formats.bookToWorldInfo(local);
  const disk = structuredClone(base);
  disk.entries[0].disable = false; disk.entries[0].content = 'A revised manuscript.';
  const plan = books.review(base,local,disk,'Harbor.json');
  assert.ok(plan.rows.some(row=>row.field==='disable'));
  const result = books.resolve(plan);
  assert.equal(result.document.entries[0].disable,true);
  assert.equal(result.book.entries[0].enabled,true);
  assert.equal(result.document.entries[0].content,'A revised manuscript.');
  const author = {id:0,name:'Mate'}, cardBase = formats.characterToCard(author,local);
  const cardDisk = structuredClone(cardBase);
  cardDisk.data.character_book.entries[0].enabled = true;
  cardDisk.data.character_book.entries[0].extensions.paint = 'green';
  const cardPlan = cards.review(cardBase,author,local,cardDisk,'Mate.json');
  assert.ok(cardPlan.rows.some(row=>row.field==='character_book.enabled'));
  const merged = cards.resolve(cardPlan);
  assert.equal(merged.document.data.character_book.entries[0].enabled,false);
  assert.equal(merged.document.data.character_book.entries[0].extensions.paint,'green');
});

test('partial merge choices cannot reopen a controlled entry in standalone or embedded wire files', () => {
  const local = makeBook(), ordinary = structuredClone(local);
  delete ordinary.entries[0].stExtensions.quilvori_story;
  const loose = formats.bookToWorldInfo(ordinary);
  const world = books.review(null,local,loose,'Harbor.json');
  const selected = row => row.field.endsWith('disable') || row.field.endsWith('enabled') && !row.field.endsWith('quilvori_story_enabled') ? 'disk' : 'local';
  const out = books.resolve(world,resolveSide(world,selected));
  assert.equal(out.document.entries[0].disable,true); assert.deepEqual(story.rule(out.document.entries[0]),rule);
  assert.ok(story.authoredEnabled(out.book.entries[0]));
  const mirrored = formats.bookToWorldInfo({...ordinary,stOriginalData:true});
  const mirroredPlan = books.review(null,{...local,stOriginalData:true},mirrored,'Harbor.json');
  const retained = books.resolve(mirroredPlan,resolveSide(mirroredPlan,selected));
  assert.equal(retained.document.entries[0].disable,true);
  assert.equal(retained.document.originalData.entries[0].enabled,false);
  assert.deepEqual(story.rule(retained.document.originalData.entries[0]),rule);
  const work = {id:0,name:'Mate'}, character = formats.characterToCard(work,ordinary);
  const card = cards.review(null,work,local,character,'Mate.json');
  const result = cards.resolve(card,resolveSide(card,selected));
  const gated = result.document.data.character_book.entries[0];
  assert.equal(gated.enabled,false); assert.deepEqual(story.rule(gated),rule); assert.ok(story.authoredEnabled(gated));
});

test('removing a gate also removes it from the extracted character-book mirror', () => {
  const original = {...makeBook(),stOriginalData:true}, base = formats.bookToWorldInfo(original);
  const local = structuredClone(original); delete local.entries[0].stExtensions.quilvori_story;
  const plan = books.review(base,local,base,'Harbor.json');
  const result = books.resolve(plan);
  for (const row of [result.document.entries[0],result.document.originalData.entries[0],result.book.entries[0]]) {
    assert.equal(story.hasRule(row),false);
  }
  assert.equal(result.document.entries[0].disable,false);
  assert.equal(result.document.originalData.entries[0].enabled,true);
  assert.equal(result.book.entries[0].enabled,true);
});

test('both PNG card chunks reflect the author-selected story rule even when only one edition originally had it', () => {
  const book = makeBook(), controlled = formats.characterToCard({name:'Mate'},book);
  const ordinary = structuredClone(controlled);
  delete ordinary.data.character_book.entries[0].extensions.quilvori_story;
  delete ordinary.data.character_book.entries[0].extensions.quilvori_story_enabled;
  // Both physical entries are disabled, so only the rule metadata differs.
  const base = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const image = png.writeCardVariants(base,{chara:ordinary,ccv3:{...controlled,spec:'chara_card_v3',spec_version:'3.0'}});
  const file = cards.decode(image,'Mate.png');
  assert.equal(file.needsVariant,true);
  for (const variant of ['ccv3','chara']) {
    const out = cards.encode(file,cards.select(file,variant),null,variant);
    const parsed = cards.decode(out,'Mate.png');
    assert.equal(parsed.needsVariant,false);
    for (const data of Object.values(parsed.variants)) {
      const row = data.data.character_book.entries[0];
      assert.equal(row.enabled,false);
      assert.equal(story.hasRule(row),variant==='ccv3');
    }
  }
});
