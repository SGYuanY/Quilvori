import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(zero=0){
  const context=vm.createContext({structuredClone});
  for(const name of ['store','entry-impact','history','text-analysis','linked-review']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),context,{filename:name});
  }
  const other=zero===0?'0':0;
  const lib=context.TAStore.emptyLibrary();
  lib.characters=[
    {id:zero,name:'Old',description:'Old reaches Old 🌘 Height: 167 cm.',personality:'Old',scenario:'Old',first_mes:'Old',
      mes_example:'Old',creator_notes:'Old',creator:'Old',character_version:'Old',system_prompt:'Old',post_history_instructions:'Old',
      alternate_greetings:['Old ①','Old ②'],tags:['Old','kept'],source:{embeddedBookId:other,notes:'Old'},
      statusBar:{spec:{title:'Old',fields:[{label:'Height',value:167},{label:'Old',value:'Old',rule:'Old'}]},compiled:'Old'},
      stMetadata:{extensions:{native:'Old'}}},
    {id:'00',name:'Old',embeddedBookId:other},
  ];
  lib.worldBooks=[{id:zero,name:'Old',entries:[
    {id:zero,comment:'Old',content:'Old. Height：160 cm',keys:['Old','untouched'],secondaryKeys:['Old'],
      stSettings:{native:'Old'},stExtensions:{unknown:'Old',quilvori_story:{id:0}},workSource:{characterId:other}},
    {id:'00',comment:'Keep',content:'Old',enabled:false},
  ]},{id:'00',name:'Elsewhere',entries:[{id:0,content:'Old'}]}];
  const replies=[{id:zero,label:'Old',title:'Old',message:'Old. Height=170 cm',color:'Old'}];
  lib.quickReplySets=[{id:zero,name:'Old',workSource:{characterId:other,bookId:other},replies},
    {id:'linked-book',workSource:{bookId:other},replies:structuredClone(replies)},
    {id:'another-card',workSource:{characterId:'00',bookId:other},replies:structuredClone(replies)},
    {id:'loose',replies:structuredClone(replies)}];
  lib.regexScripts=[{id:zero,findRegex:'Old',replaceString:'Old'}];
  return {lib,core:context.TACanonLint,context,scope:{cardId:other}};
}
const rename={id:0,kind:'rename',find:'Old',replace:'New'};
const height={id:'height',kind:'numeric',label:'Height',expected:'168',unit:'cm'};
const select=rows=>rows.map(row=>row.matchId);
const json=value=>JSON.parse(JSON.stringify(value));

test('B02 a drifted value keeps the live protocol read-only and a later takeover rejects the whole undo',()=>{
  const {context,lib,core,scope}=fixture();
  vm.runInContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),context);
  const spec={title:'夜航',tagName:'tide-log',theme:'minimal',fields:[{type:'text',label:'阿青',value:'静'}]};
  const {greetingBlock,regexScript}=context.TAStatusBuilder.compileStatusBar(spec);
  const drift=greetingBlock.replace('静','醒').replaceAll('\n','\r\n'),card=lib.characters[0];
  const rule={...rename,find:'阿青',replace:'阿玉'};
  card.statusBar={version:1,scriptId:0,bookId:'0',spec,written:{first_mes:greetingBlock}};
  card.first_mes='🌙 阿青在船上。\r\n\r\n'+drift+'\r\n阿青。';
  card.alternate_greetings=['阿青\n'+drift];
  card.system_prompt='阿青\n'+drift+'\n'+drift;
  for(const includeStatusBar of [true,false]){
    const rows=core.scan(lib,{...scope,includeStatusBar},[rule]);
    assert.deepEqual(json(rows.filter(r=>r.editable).map(r=>r.field)),['first_mes','first_mes','system_prompt','alternate_greetings']);
    const {next,receipt}=core.apply(lib,rows,select(rows)),updated=next.characters[0];
    assert.equal(updated.first_mes,'🌙 阿玉在船上。\r\n\r\n'+drift+'\r\n阿玉。');
    assert.equal(updated.system_prompt,'阿玉\n'+drift+'\n'+drift);
    assert.equal(updated.alternate_greetings[0],'阿玉\n'+drift);
    assert.ok(new RegExp(regexScript.findRegex.slice(1,-2),'g').test(updated.first_mes));
    assert.equal(context.TAStatusLive.parseStatusBlock(updated.first_mes,spec).values.阿青,'醒');
    const rebound=structuredClone(next);rebound.characters[0].statusBar.scriptId='0';
    assert.equal(core.undo(rebound,json(receipt)).next.characters[0].first_mes,card.first_mes);
    rebound.characters[0].statusBar.scriptId='00';
    assert.throws(()=>core.undo(rebound,json(receipt)),/canon.stale/);
  }
  delete card.statusBar;
  card.first_mes=greetingBlock;card.description='阿青';
  const matches=core.scan(lib,scope,[rule]);
  const {next,receipt}=core.apply(lib,matches,select(matches));
  next.characters[0].statusBar={version:1,spec:{...spec,fields:[{type:'text',label:'阿玉',value:'静'}]},
    written:{first_mes:next.characters[0].first_mes}};
  const snapshot=json(next);
  assert.throws(()=>core.undo(next,json(receipt)),/canon.stale/);
  assert.deepEqual(json(next),snapshot);assert.equal(next.characters[0].description,'阿玉');
  const inherited=structuredClone(lib);inherited.characters[0].statusBar=next.characters[0].statusBar;
  assert.throws(()=>core.apply(inherited,matches,select(matches)),/canon.stale/);
});

test('standalone canon and status preview agree on long original offsets for custom tags and outlets',()=>{
  for(const withPreview of [false,true]){
    const {context,lib,core,scope}=fixture();
    if(withPreview)vm.runInContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),context);
    const card=lib.characters[0],needle='Lighthouse';
    const head='🌙\r\n   ~~~yaml\r\n'+'x'.repeat(256*1024)+'\r\n~~~\r\n'+'{{user}}'.repeat(8001)+'\r\n';
    const tag='<tide-log>\r\nTitle: '+needle+'\r\n</tide-log>';
    const tail='\r\n{{OUTLET:: '+needle+' }}\r\n';
    card.first_mes=head+tag+tail+needle;
    card.statusBar={version:1,spec:{tagName:'tide-log'}};
    const rows=core.scan(lib,scope,[{...rename,find:needle,replace:'Harbor'}]);
    assert.deepEqual(json(rows.map(row=>row.protection ?? null)),['status','outlet',null]);
    const {next}=core.apply(lib,rows,select(rows));
    assert.equal(next.characters[0].first_mes,head+tag+tail+'Harbor');
    assert.equal(card.first_mes,head+tag+tail+needle);
  }
});

test('B03 a bulk rename preserves sticker rendering, outlet injection and the speaker of a linked branch',()=>{
  const {context,core}=fixture();
  Object.assign(context,{TextEncoder,TextDecoder,URL,TAUI:{t:key=>key}});
  for(const name of ['prompt-presets','story-rules','story-turn','formats','png','st-bundle','st-sync-merge',
    'work-editor-tools','context-tools','context-assembler','playtest']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),context,{filename:name});
  }
  const card={id:0,name:'阿青',description:'阿青说：{{OUTLET:: 阿青 }}。',embeddedBookId:'0'};
  const source={characterId:'0',bookId:'0',stickerPackId:0};
  const script=context.TAWorkEditorTools.stickerRule('阿青',[{name:'happy.png',label:'阿青',dataUrl:'data:image/png;base64,AA=='}]);
  const book={id:0,name:'城',entries:[
    {id:0,content:'只说预约号。',constant:true,position:'outlet',outletName:'阿青'},
    {id:1,content:'阿青',stExtensions:{quilvori_story:{version:1,id:'scene',speaker:' 阿青 ',reveal:'出发'}}},
    {id:2,content:'使用 '+script.tags[0],constant:true,workSource:source},
  ]};
  const lib={characters:[card],worldBooks:[book],regexScripts:[{...script,id:0,workSource:{...source,entryIds:['2']}}],
    stickerPacks:[{id:'0',mode:'chat'}]};
  const scope={cardId:'0',includeStatusBar:false},rule={...rename,find:'阿青',replace:'阿玉'};
  const rows=core.scan(lib,scope,[rule]);
  assert.deepEqual(json(rows.filter(r=>!r.editable).map(r=>r.protection)),['speaker','outlet','sticker']);
  const {next,receipt}=core.apply(lib,rows,select(rows));
  const kept=next.characters[0],world=next.worldBooks[0],play=context.TAPlaytest;
  assert.equal(kept.description,'阿玉说：{{OUTLET:: 阿青 }}。');assert.equal(kept.name,'阿青');
  assert.equal(world.entries[1].content,'阿玉');
  assert.ok(play.branches(world,kept.name)[0].enabled);
  assert.ok(new RegExp(script.findRegex.slice(1,-3),'gi').test(world.entries[2].content));
  const turn=play.buildTurn(play.appendUser(play.createSession({bookId:'0'},kept),'问好'),next);
  assert.match(JSON.stringify(turn.modelMessages),/只说预约号/);
  assert.deepEqual(json(core.undo(next,json(receipt)).next),json(lib));
  const unlinked=structuredClone(lib);delete unlinked.worldBooks[0].entries[1].stExtensions;
  const earlier=core.scan(unlinked,scope,[rule]);
  assert.ok(earlier.find(row=>row.field==='name').editable);
  assert.throws(()=>core.apply(lib,earlier,select(earlier)),/canon.stale/);
  const local=structuredClone(lib);delete local.worldBooks[0].entries[2].workSource;
  const scan=core.scan(local,scope,[rule]),plan=core.apply(local,scan,select(scan));
  plan.next.worldBooks[0].entries[2].workSource={...source};
  assert.throws(()=>core.undo(plan.next,json(plan.receipt)),/canon.stale/);
});

test('all card text, greetings, book fields and explicitly linked replies participate, while status and native scripts remain read-only',()=>{
  for(const zero of [0,'0']){
    const {lib,core,scope}=fixture(zero), before=structuredClone(lib);
    const rows=core.scan(lib,scope,[rename,height]);
    assert.deepEqual(json(lib),before);
    assert.equal(new Set(select(rows)).size,rows.length);
    assert.deepEqual(json(rows),json(core.scan(lib,scope,[rename,height])));
    const fields=target=>[...new Set(rows.filter(row=>row.target===target).map(row=>row.field))].sort();
    assert.deepEqual(fields('character'),['name','description','personality','scenario','first_mes','mes_example','creator_notes',
      'creator','character_version','system_prompt','post_history_instructions','tags','alternate_greetings'].sort());
    assert.deepEqual(fields('entry'),['comment','content','keys','secondaryKeys']);
    assert.deepEqual(fields('quickReply'),['label','message','title']);
    assert.deepEqual(json(rows.filter(row=>row.field==='alternate_greetings').map(row=>row.index)),[0,1]);
    assert.ok(rows.some(row=>row.target==='entry' && row.subId==='00'),'disabled entries still checked');
    assert.ok(rows.some(row=>row.target==='statusBar' && row.field.endsWith('.rule')));
    assert.ok(rows.filter(row=>row.target==='statusBar').every(row=>!row.editable));
    assert.deepEqual([...new Set(rows.filter(row=>row.target==='quickReply').map(row=>row.workId))],[zero,'linked-book']);
    const plan=core.apply(lib,rows,select(rows)), card=plan.next.characters[0], entry=plan.next.worldBooks[0].entries[0];
    assert.equal(card.name,'New');assert.equal(card.description,'New reaches New 🌘 Height: 168 cm.');
    assert.deepEqual(json(card.alternate_greetings),['New ①','New ②']);assert.deepEqual(json(card.tags),['New','kept']);
    assert.deepEqual(json(card.statusBar),before.characters[0].statusBar);
    assert.deepEqual(json(plan.next.regexScripts),before.regexScripts);
    assert.deepEqual(json(card.stMetadata),before.characters[0].stMetadata);
    assert.deepEqual(json(card.source),before.characters[0].source);
    assert.deepEqual(json(entry),{...before.worldBooks[0].entries[0],comment:'New',content:'New. Height：168 cm',keys:['New','untouched'],secondaryKeys:['New']});
    assert.equal(plan.next.quickReplySets[0].replies[0].message,'New. Height=168 cm');
    assert.equal(plan.next.quickReplySets[1].replies[0].color,'Old');
    assert.equal(plan.next.quickReplySets[0].name,'Old');
    assert.deepEqual(json(plan.next.quickReplySets.slice(2)),before.quickReplySets.slice(2));
    assert.deepEqual(json(plan.next.worldBooks[1]),before.worldBooks[1]);
    assert.deepEqual(json(plan.next.characters[1]),before.characters[1]);
    assert.equal(plan.receipt.count,rows.filter(row=>row.editable).length);
    assert.deepEqual(json(plan.targets.map(([kind,work])=>[kind,work.id])),[['characters',zero],['worldBooks',zero]]);
    assert.deepEqual(json(plan.scopes),[['characters',zero],['worldBooks',zero],['quickReplySets',zero],['quickReplySets','linked-book']]);
    assert.deepEqual(json(lib),before);
    const reverted=core.undo(structuredClone(plan.next),json(plan.receipt));
    assert.deepEqual(json(reverted.next),before,'undo works with reloaded records and a serialized receipt');
  }
});

test('installed status blocks and generated rules are read-only while adjacent authored prose remains editable',()=>{
  const {lib,core,scope}=fixture();
  const card=lib.characters[0],block='<panel>\nOld: 1\n</panel>', installed=block.replaceAll('\n','\r\n');
  card.first_mes='Old 🌾\r\n\r\n'+installed+'\r\n\r\nOld';
  card.system_prompt='Old before\n'+block+'\nOld between\n'+block;
  card.statusBar.written={first_mes:block,system_prompt:block};
  const entry=lib.worldBooks[0].entries[0];
  entry.workSource={statusBar:true,characterId:'0',bookId:'0'};
  const rows=core.scan(lib,scope,[rename]);
  assert.equal(rows.filter(r=>r.field==='first_mes' && !r.editable).length,1);
  assert.equal(rows.filter(r=>r.field==='system_prompt' && !r.editable).length,2);
  assert.ok(rows.filter(r=>r.target==='entry' && r.subId===0).every(r=>!r.editable));
  const result=core.apply(lib,rows,select(rows)).next;
  assert.equal(result.characters[0].first_mes,'New 🌾\r\n\r\n'+installed+'\r\n\r\nNew');
  assert.equal(result.characters[0].system_prompt,'New before\n'+block+'\nNew between\n'+block);
  assert.deepEqual(json(result.worldBooks[0].entries[0]),entry);
  const without=core.scan(lib,{...scope,includeStatusBar:false},[rename]);
  assert.ok(without.every(r=>r.editable));
  delete card.statusBar.written;
  assert.throws(()=>core.apply(lib,rows,select(rows)),/canon.stale/);
});

test('literal case, Unicode boundaries, escaped characters and dollar signs remain exact on partial selection',()=>{
  const {lib,core,scope}=fixture();
  lib.characters[0].description='🌕'+'x'.repeat(31)+'[a+] [A+] [a+] '+'y'.repeat(31)+'🦉';
  const rule={id:'r',kind:'rename',find:'[a+]',replace:'$& $$ $1 🌟'};
  const hits=core.scan(lib,scope,[rule]);
  assert.equal(hits.length,3);
  assert.equal(core.scan(lib,scope,[{...rule,caseSensitive:true}]).length,2);
  for(const hit of hits){
    assert.equal(lib.characters[0].description.slice(hit.start,hit.end),hit.matched);
    assert.ok(hit.beforeExcerpt.isWellFormed() && hit.afterExcerpt.isWellFormed());
    const {prefix,suffix}=core.context(hit);
    assert.equal(prefix+hit.matched+suffix,hit.beforeExcerpt);
    assert.equal(prefix+hit.replacement+suffix,hit.afterExcerpt);
  }
  const {next}=core.apply(lib,hits,new Set([hits[0].matchId,hits[2].matchId]));
  assert.equal(next.characters[0].description,'🌕'+'x'.repeat(31)+rule.replace+' [A+] '+rule.replace+' '+'y'.repeat(31)+'🦉');
  lib.characters[0].description='Éva ÉVAÉva éVa2 四Éva Éva 🐚';
  assert.equal(core.scan(lib,scope,[{...rule,find:'Éva',wholeWord:true}]).length,2);
  assert.throws(()=>core.scan(lib,scope,[{...rule,replace:'\ud800'}]),/canon.invalid/);
  assert.throws(()=>core.scan(lib,scope,[{...rule,find:''}]),/canon.invalid/);
});

test('optional conflicts are warnings unless an explicit replacement is present, with scoped book and reply switches',()=>{
  const {lib,core,scope}=fixture();
  const rule={kind:'forbid',id:'conflict',find:'Old',note:'Avoid this'};
  const rows=core.scan(lib,{...scope,includeStatusBar:false,includeQuickReplies:false,bookId:null},[rule]);
  assert.ok(rows.length && rows.every(row=>!row.editable && row.target==='character' && row.replacement===undefined));
  assert.equal(core.apply(lib,rows,select(rows)).scopes.length,0);
  const subset=core.scan(lib,{...scope,bookId:'00'},[{...rule,replace:''}]);
  assert.deepEqual([...new Set(subset.filter(row=>row.target==='entry').map(row=>row.workId))],['00']);
  const erase=subset.find(row=>row.target==='entry');
  assert.equal(core.apply(lib,subset,[erase.matchId]).next.worldBooks[1].entries[0].content,'');
  lib.characters[0].embeddedBookId='';
  assert.ok(!core.scan(lib,scope,[rename]).some(row=>row.target==='entry'),'explicit detachment supersedes imported source');
  assert.equal(core.scan(lib,{cardId:'missing'},[rename]).length,0);
});

test('numeric suggestions retain separators, signs, units and precision without rewriting ranges, other units or partial numbers',()=>{
  const {lib,core,scope}=fixture();
  lib.characters[0].scenario='Height： 169.5 cm / Height=168.00cm / Height 1680 cm / Height -8cm / Height 4 mm / Height 15 cmx / Height 1,100 cm';
  const rows=core.scan(lib,scope,[height]), selected=rows.filter(row=>row.field==='scenario');
  assert.deepEqual(json(selected.map(row=>row.matched)),['169.5','1680','-8']);
  assert.equal(core.apply(lib,rows,select(selected)).next.characters[0].scenario,
    'Height： 168 cm / Height=168.00cm / Height 168 cm / Height 168cm / Height 4 mm / Height 15 cmx / Height 1,100 cm');
  lib.characters[0].scenario='分值160 - 170；分值160– 170；分值160 ± 2；分值160 / 170；分值1.5.2；分值4e-2；分值 -3.25；分值=0.000；分值 20000000000000001';
  const numbers={kind:'numeric',id:1,label:'分值',expected:'0'};
  const picked=core.scan(lib,scope,[numbers]);
  assert.deepEqual(json(picked.map(row=>row.matched)),['-3.25','20000000000000001']);
  assert.equal(core.scan(lib,scope,[{...numbers,expected:'20000000000000000'}]).at(-1).matched,'20000000000000001');
  for(const expected of ['','1x','NaN','1+1','4.2.1'])assert.throws(()=>core.scan(lib,scope,[{...numbers,expected}]),/canon.invalid/);
  const meter=core.scan(lib,scope,[{...height,unit:''}]).find(row=>row.target==='statusBar');
  assert.equal(meter.matched,'167');assert.equal(meter.editable,false);
});

test('status warnings highlight the correct occurrence, deduplicate a meter and guard its scanned specification',()=>{
  const {lib,core,scope}=fixture();
  lib.characters[0].statusBar.spec.title='Old 🌾 Old';
  const rows=core.scan(lib,scope,[rename,{...height,unit:''},{...rename,id:'n',find:'167'}]);
  const title=rows.filter(row=>row.field==='statusBar.spec.title');
  assert.deepEqual(json(core.context(title[1])),{prefix:'Old 🌾 ',suffix:''});
  const meter=rows.filter(row=>row.field==='statusBar.spec.fields[0].value');
  assert.equal(meter.length,1);
  assert.deepEqual(json(core.context(meter[0])),{prefix:'Height ',suffix:''});
  lib.characters[0].statusBar.spec.title='A newer title';
  assert.throws(()=>core.apply(lib,rows,select(rows)),/canon.stale/);
  assert.equal(lib.characters[0].name,'Old');
});

test('overlap resolution, stale source checks and undo checks reject the entire operation without partial changes',()=>{
  const {lib,core,scope}=fixture();
  const rows=core.scan(lib,scope,[rename,{...rename,id:1,find:'Old reaches',replace:'New tracks'}]);
  const desc=rows.filter(row=>row.field==='description');
  assert.deepEqual(json(desc.map(row=>row.matched)),['Old reaches','Old']);
  assert.throws(()=>core.apply(lib,[...rows,desc[0]],select(rows)),/canon.overlap/);
  assert.throws(()=>core.apply(lib,rows,['missing']),/canon.stale/);
  for(const disturb of [
    copy=>{copy.characters[0].description+=' postscript';},
    copy=>{copy.characters[0].alternate_greetings.reverse();},
    copy=>{copy.worldBooks[0].entries[0].secondaryKeys.push('changed');},
    copy=>{copy.characters[0].embeddedBookId='00';},
    copy=>{copy.quickReplySets[0].workSource.characterId='00';},
    copy=>{copy.quickReplySets[0].replies[0].message+='!';},
    copy=>{copy.worldBooks[0].entries.splice(0,1);},
  ]){
    const copy=structuredClone(lib);disturb(copy);
    const expected=structuredClone(copy);
    assert.throws(()=>core.apply(copy,rows,[desc[0].matchId]),/canon.stale/);
    assert.deepEqual(copy,expected);
  }
  const plan=core.apply(lib,rows,select(rows)), receipt=json(plan.receipt);
  plan.next.quickReplySets[0].replies[0].title+=' revised';
  const later=json(plan.next);
  assert.throws(()=>core.undo(plan.next,receipt),/canon.stale/);
  assert.deepEqual(json(plan.next),later);
  receipt.changes[0].field='id';
  assert.throws(()=>core.undo(plan.next,receipt),/canon.stale/);
});

test('moving a reply set invalidates its scan and serialized undo, while equivalent numeric owners stay valid',()=>{
  const {lib,core,scope}=fixture(), rows=core.scan(lib,scope,[rename]);
  const changed=structuredClone(lib);
  changed.quickReplySets[0].workSource.bookId='00';
  assert.throws(()=>core.apply(changed,rows,select(rows)),/canon.stale/);
  const {next,receipt}=core.apply(lib,rows,select(rows));
  next.quickReplySets[0].workSource={characterId:0,bookId:0};
  assert.equal(core.undo(next,json(receipt)).next.quickReplySets[0].replies[0].message,'Old. Height=170 cm');
  next.quickReplySets[0].workSource.characterId='00';
  const current=json(next);
  assert.throws(()=>core.undo(next,json(receipt)),/canon.stale/);
  assert.deepEqual(json(next),current);
});

test('one history transaction writes all scopes and restores exact original text, with no unsupported snapshot kinds',async()=>{
  const {context,lib,core,scope}=fixture();
  const writes=[], rows=core.scan(lib,scope,[rename,height]);
  context.TALibraryDB={database:()=>({})};
  context.TAUI={state:{lib},commitLibrary:async(next,snapshots,clear,draft,options)=>{
    writes.push({snapshots,options});context.TAUI.state.lib=next;
  }};
  const commit=change=>context.TAHistory.commitWorks(change.next,change.targets,{reason:'test',recordChanges:true,scopes:change.scopes});
  const plan=core.apply(lib,rows,select(rows));await commit(plan);
  assert.equal(writes.length,1);
  assert.deepEqual(json(writes[0].snapshots.map(s=>s.kind)),['characters','worldBooks']);
  assert.equal(writes[0].snapshots[0].value.name,'Old');
  assert.equal(writes[0].snapshots[1].value.entries[0].comment,'Old');
  assert.equal(writes[0].options.scopes.length,4);
  await commit(core.undo(context.TAUI.state.lib,json(plan.receipt)));
  assert.equal(writes.length,2);assert.deepEqual(json(context.TAUI.state.lib),json(lib));
  const onlyReplies=core.apply(lib,rows,select(rows.filter(row=>row.target==='quickReply')));
  await commit(onlyReplies);
  assert.equal(writes[2].snapshots.length,0);assert.equal(writes[2].options.scopes.length,2);
  assert.equal(context.TAUI.state.lib.quickReplySets[0].replies[0].label,'New');
});
