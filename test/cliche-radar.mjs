import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import spans from '../js/text-analysis.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const radar=globalThis.TAClicheRadar;
const languages=['zh','en','ja','ru','ko','th'];
const assistant=(content,swipeIndex=0)=>({role:'assistant',content,swipeIndex});
const plain=value=>JSON.parse(JSON.stringify(value));

test('studio and companion ship the same standalone, non-executing classic script',()=>{
  const studio=read('js/text-analysis.js'),companion=read('extensions/quilvori-story/text-analysis.js');
  assert.deepEqual(studio,companion);
  assert.equal(spans,globalThis.TATextSpans);
  const sample='🙂\r\n呼吸一滞 <think>就在这时</think> {{// time stood still}} In that moment, 息を呑んだ';
  const run=bytes=>{
    const host=vm.createContext({},{codeGeneration:{strings:false,wasm:false}});
    vm.runInContext(bytes.toString(),host);
    assert.deepEqual(Object.keys(host).sort(),['TAClicheRadar','TATextSpans']);
    const api=host.TAClicheRadar;
    const report=api.scan(sample),messages=[assistant(sample),{role:'user',content:sample}];
    assert.equal(report.total,3);
    return plain([report,api.recompute(messages),api.createTracker().sync(messages),languages.map(lang=>api.buildRuleDraft(report,lang))]);
  };
  assert.deepEqual(run(studio),run(companion));
});

test('all six original lists have stable, unique literal terms, category coverage and positive cues',()=>{
  const {defaults}=radar;
  assert.equal(new Set(defaults.map(item=>item.id)).size,defaults.length);
  assert.equal(new Set(defaults.map(item=>radar.key(item.term))).size,defaults.length);
  for(const lang of languages){
    const entries=defaults.filter(entry=>entry.lang===lang);
    assert.deepEqual([...new Set(entries.map(entry=>entry.category))].sort(),['atmosphere','reaction','rhythm','transition']);
    for(const entry of entries){
      assert.ok(entry.id && entry.term && entry.hint);
      assert.deepEqual(radar.scan(entry.term).counts.map(item=>item.id),[entry.id]);
    }
  }
  const prose='瞳孔骤缩，IN THAT MOMENT、その瞬間。 В ЭТОТ МОМЕНТ 그 순간 ทันใดนั้น';
  assert.deepEqual(radar.scan(prose).hits.map(hit=>hit.entry.lang),languages);
  assert.equal(radar.scan('within that momentous day').total,0);
});

test('only shared prose spans count, with untouched CRLF, emoji and optional dialogue offsets',()=>{
  const word='瞳孔骤缩';
  const blocks=[
    '\x60\x60\x60js\r\n'+word+'\r\n\x60\x60\x60','~~~yaml\n'+word+'\n~~~','\x60'+word+'\x60',
    '{{pick::'+word+'::{{user}}}}','{{// '+word+'}}','<status>'+word+'</status>',
    '<tide-log>'+word+'</tide-log>','[InitVar]'+word+'[/InitVar]','[mvu_update]'+word+'[/mvu_update]',
    '---\nstate: '+word+'\n---','dock:\n  weather: '+word,
    '[{"op":"add","path":"/tide","value":"'+word+'"}]','<% getvar("'+word+'") %>',
  ];
  for(const block of blocks){
    const text='⚓🌑\r\n'+block+'\r\n🌕 '+word+'。';
    const {hits}=radar.scan(text,{ignoreQuotes:false});
    assert.deepEqual(hits.map(h=>[h.start,h.end]),[[text.lastIndexOf(word),text.length-1]],block);
  }
  assert.equal(radar.scan('<ship-log>'+word,{tags:['ship-log']}).total,0);
  for(const tag of ['status','ship-log']){
    const text='<'+tag+'>\x60code\x60'+word+'</'+tag+'>'+word;
    assert.deepEqual(radar.scan(text,{tags:['SHIP-LOG']}).hits.map(hit=>hit.start),[text.lastIndexOf(word)]);
  }
  assert.equal(radar.scan('瞳孔{{char}}骤缩').total,0,'do not join unconnected spans');
  const dialogue='“瞳孔骤缩” 「瞳孔骤缩」 『瞳孔骤缩』 "瞳孔骤缩" ‘瞳孔骤缩’\r\n🙂瞳孔骤缩';
  assert.equal(radar.scan(dialogue).total,1);
  assert.equal(radar.scan(dialogue,{ignoreQuotes:true}).total,1);
  assert.equal(radar.scan(dialogue,{ignoreQuotes:false}).total,6);
  const decomposed='CAFE\u0301',term='café',text='🪶\r\n'+decomposed+' 🌙 Café';
  const options={customTerms:[term,'CAFÉ',decomposed]};
  assert.deepEqual(radar.scan(text,options).hits.map(({start,end})=>[start,end,text.slice(start,end)]),
    [[4,9,decomposed],[13,17,'Café']]);
  assert.equal(radar.scan(text,{...options,whitelist:[' CAFE\u0301 ']}).total,0);
  assert.equal(radar.scan('각',{customTerms:['각']}).hits[0].end,3);
  assert.equal(radar.scan('<invoke id="瞳孔骤缩"/>').total,0);
});

test('private envelopes never contribute matches or context, even across fences, nesting or truncated tags',()=>{
  for(const tag of ['think','thinking','thought','analysis','reasoning','tool_call','tool_response','function_calls','invoke']){
    const before='瞳孔骤缩 ',after=' 呼吸一滞';
    for(const body of ['瞳孔骤缩','\x60sample\x60瞳孔骤缩','<invoke name="x">瞳孔骤缩</invoke>瞳孔骤缩',
      '\r\n~~~js\r\n瞳孔骤缩\r\n~~~\r\n瞳孔骤缩','\x60</'+tag+'>\x60瞳孔骤缩']){
      for(const attr of ['',' id="call"']){
        const block='<'+tag.toUpperCase()+attr+'>'+body;
        const closed=before+block+'</'+tag+'>'+after;
        const report=radar.scan(closed);
        assert.deepEqual(report.hits.map(({start})=>start),[0,closed.lastIndexOf('呼吸一滞')],closed);
        assert.ok(report.hits[0].prose.end<=before.length);
        assert.ok(report.hits[1].prose.start>=closed.length-after.length);
        assert.equal(radar.scan(before+block+after,{ignoreQuotes:false}).total,1,block);
      }
    }
    assert.equal(radar.scan('<'+tag+' id= 瞳孔骤缩').total,0);
    assert.equal(radar.scan('\x60<'+tag+'>\x60{{// <'+tag+'>}}瞳孔骤缩').total,1);
  }
});

test('only completed assistant body text counts, independent of other payloads and inactive swipes',()=>{
  const content='瞳孔骤缩';
  const ignored=['user','system','tool','reasoning','assistant_tool',''].map(role=>({role,content}));
  ignored.push({role:'assistant',reasoning:content},{...assistant(content),streaming:true},
    {...assistant(content),toolCalls:[{arguments:content}]},{...assistant(content),tool_calls:[{id:0}]},
    {...assistant('Quiet.'),swipes:[{content:'Quiet.'},{content}]},content,null);
  const tracker=radar.createTracker();
  assert.equal(tracker.sync(ignored).total,0);
  assert.deepEqual(tracker.snapshot(),radar.recompute(ignored));
  const valid=[...ignored,{...assistant(content),reasoning:content,tool_calls:[]}];
  assert.equal(tracker.sync(valid).total,1);
  assert.deepEqual(tracker.snapshot(),radar.recompute(valid));
});

test('branch, floor and swipe changes match a fresh count after every operation and reuse unchanged scans',t=>{
  const tracker=radar.createTracker(),original=spans.scan;
  let scans=0;
  spans.scan=(...args)=>{scans++;return original(...args);};
  t.after(()=>{spans.scan=original;});
  const first=assistant('瞳孔骤缩，瞳孔骤缩'),second=assistant('呼吸一滞'),user={role:'user',content:'瞳孔骤缩'};
  const main=[user,first],options={branchId:0,whitelist:[]};
  function check(active,total,expectedScans){
    scans=0;
    const result=tracker.sync(active,options);
    assert.equal(scans,expectedScans);
    assert.equal(result.total,total);
    assert.deepEqual(result,radar.recompute(active,options));
    assert.deepEqual(tracker.snapshot(),result);
  }
  check(main,2,1);
  main.push(user,second);check(main,3,1);
  const swipe=assistant('就在这时，就在这时。',1);
  main[3]=swipe;check(main,4,1);
  main[3]=second;check(main,3,0);
  main[3]=swipe;check(main,4,0);
  const fork=main.slice(0,3);
  fork.push(assistant('time stood still',1));
  options.branchId='00';check(fork,3,2);
  scans=0;
  options.whitelist=['TIME STOOD STILL','瞳孔骤缩'];
  assert.equal(tracker.setWhitelist(options.whitelist).total,0);
  assert.equal(scans,0);
  assert.deepEqual(tracker.snapshot(),radar.recompute(fork,options));
  options.whitelist=[];check(fork,3,0);
  options.branchId='0';check(main,4,0);
  main.push(user,assistant('心头一紧'));check(main,5,1);
  main.splice(3,3,assistant('心头一紧，呼吸一滞'));check(main,4,1);
  main[3].content='“呼吸一滞”';check(main,2,1);
  options.ignoreQuotes=false;check(main,3,2);
  main.splice(1,1);check(main,1,1);
  main.length=1;check(main,0,0);
  options.branchId='00';check(fork,3,2);
  options.customTerms=['stood'];check(fork,4,2);
  options.whitelist=['stood'];check(fork,3,0);
  tracker.clear();assert.deepEqual(tracker.snapshot(),radar.recompute([],options));
  check(fork,3,2);
  assert.deepEqual(tracker.sync(fork,{}),radar.recompute(fork,{}));
});

test('six deterministic drafts rank phrases, omit allowed terms and give one suggestion per category',()=>{
  const text='呼吸一滞，瞳孔骤缩，就在这时，瞳孔骤缩，心头一紧，呼吸一滞，呼吸一滞。';
  const options={whitelist:['呼吸一滞']};
  const report=radar.scan(text,options);
  const drafts=languages.map(lang=>{
    const result=radar.buildRuleDraft(report,lang);
    assert.equal(result,radar.buildRuleDraft(radar.scan(text,options),lang));
    const [tips,list]=result.split('\n\n');
    assert.equal(tips.split('\n').length,2);
    assert.deepEqual(list.split('\n').slice(1),['• 瞳孔骤缩','• 就在这时','• 心头一紧']);
    assert.ok(!result.includes('呼吸一滞'));
    return result;
  });
  assert.equal(new Set(drafts).size,6);
  assert.equal(radar.buildRuleDraft(radar.scan('Quiet.')),'');
  let phrases,templates;
  vm.runInNewContext(read('src/authoring/cliche-radar-phrases.js').toString(),{TAI18n:{add:(p,t)=>{phrases=p;templates=t;}}});
  for(const [name,row] of Object.entries({...phrases,...templates})){
    assert.deepEqual(Object.keys(row),languages,name);
    if(Object.hasOwn(phrases,name))assert.equal(row.zh,name);
    const tokens=s=>(s.match(/\{\w+\}/g) || []).sort();
    for(const lang of languages){
      assert.ok(row[lang]?.trim(),name+' '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),name+' '+lang);
    }
  }
  assert.ok(phrases['套话雷达（本地只读）'] && templates['radar.total']);
});

test('literal watchlists, scan limits and truncated active histories remain bounded',()=>{
  const literal='(a+)+$';
  const options={customTerms:[literal,'a'.repeat(63)+'X','a'.repeat(65),'','x\ny',null]};
  const report=radar.scan(literal+' '+ 'a'.repeat(50000)+'!',options);
  assert.deepEqual(report.counts.map(({term})=>term),[literal]);
  const {limits}=radar;
  assert.equal(radar.terms(Array.from({length:500},(_,i)=>String(i))).length,limits.terms);
  assert.equal(radar.scan('a'.repeat(limits.characters)+'瞳孔骤缩').limited,true);
  const many=assistant('呼吸一滞'.repeat(limits.hits+1));
  const tracker=radar.createTracker();
  assert.equal(tracker.sync([many]).total,limits.hits);
  assert.equal(tracker.snapshot().limited,true);
  assert.deepEqual(tracker.snapshot(),radar.recompute([many]));
  assert.equal(tracker.sync([assistant('瞳孔骤缩')]).limited,false);
  assert.equal(radar.scanMany(['瞳孔','骤缩']).total,0);
  assert.equal(radar.scan('{{'.repeat(60)+'瞳孔骤缩').limited,true);
});
