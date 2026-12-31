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
        const partial=before+block+after;
        if(tag==='invoke' && body.startsWith('<invoke name=')){
          // A single real close ends the outer block if the named call
          // has no second close. Check the genuinely truncated form too.
          const fallback=radar.scan(partial,{ignoreQuotes:false});
          assert.deepEqual(fallback.hits.map(h=>h.start),[0,partial.lastIndexOf('瞳孔骤缩'),partial.lastIndexOf('呼吸一滞')]);
          assert.equal(radar.scan(partial.replace('</invoke>',''),{ignoreQuotes:false}).total,1,block);
        }else assert.equal(radar.scan(partial,{ignoreQuotes:false}).total,1,block);
      }
    }
    assert.equal(radar.scan('<'+tag+' id= 瞳孔骤缩').total,0);
    assert.equal(radar.scan('\x60<'+tag+'>\x60{{// <'+tag+'>}}瞳孔骤缩').total,1);
  }
});

// Keep the entire excerpt outside the private block.
function checkTail(block,tail,words,options={}){
  const source=block+tail,report=radar.scan(source,options);
  assert.deepEqual(report.hits.map(hit=>source.slice(hit.start,hit.end)),words,source);
  for(const [i,hit] of report.hits.entries()){
    assert.equal(hit.start,block.length+tail.indexOf(words[i]),source);
    assert.ok(hit.prose.start>=block.length && hit.prose.start<=hit.start,source);
    assert.ok(hit.end<=hit.prose.end && hit.prose.end<=source.length,source);
  }
}

test('a mentioned tag cannot take over a private or status envelope',()=>{
  checkTail('<think>I should update <status> later.</think>','\n瞳孔骤缩，空气仿佛凝固！',['瞳孔骤缩','空气仿佛凝固']);
  checkTail('<think>Do not emit <tool_call> yet.</think>','\n瞳孔骤缩',['瞳孔骤缩']);
  checkTail('<status>note <think> x</status>',' 瞳孔骤缩',['瞳孔骤缩']);
  checkTail('<think>Think about <think> tag?</think>','\n呼吸一滞',['呼吸一滞']);
  for(const inner of ['<invoke>心头一紧</invoke>','<invoke name="x">心头一紧</invoke>',
    '<reasoning>心头一紧','<ship-log>心头一紧','<invoke name="x"/>心头一紧']){
    checkTail('<think>🌙'+inner+'呼吸一滞</think>','\r\n🌕 瞳孔骤缩',['瞳孔骤缩'],{tags:['ship-log']});
  }
  checkTail('<ship-log>心头一紧 <status>呼吸一滞</ship-log>','瞳孔骤缩',['瞳孔骤缩'],{tags:['ship-log']});
  checkTail('<invoke><invoke name="x">心头一紧</invoke>呼吸一滞</invoke>','瞳孔骤缩',['瞳孔骤缩']);
  for(const tag of ['think','tool_call','status']){
    const open='<'+tag+'>',close='</'+tag+'>';
    checkTail(open+open+'心头一紧'+close,'呼吸一滞'+close+'瞳孔骤缩',['呼吸一滞','瞳孔骤缩']);
    checkTail(open+'mention '+open+close,'瞳孔骤缩'+open+'心头一紧'+close+'呼吸一滞',['瞳孔骤缩','呼吸一滞']);
  }
});

function checkPublic(source,ignoreQuotes=true,expected=['瞳孔骤缩','呼吸一滞']){
  const report=radar.scan(source,{ignoreQuotes,customTerms:['secret','second','code','foo']});
  assert.equal(report.limited,false,source);
  assert.deepEqual(report.hits.map(h=>source.slice(h.start,h.end)),expected,source);
  for(const [i,hit] of report.hits.entries()){
    const start=source.indexOf(expected[i]);
    assert.deepEqual([hit.start,hit.end],[start,start+expected[i].length],source);
    assert.ok(hit.prose.start<=hit.start && hit.end<=hit.prose.end,source);
    assert.doesNotMatch(source.slice(hit.prose.start,hit.prose.end),/心头一紧|secret|second|code|foo|broken|unclosed/,source);
  }
  return report;
}

test('dialogue scanning never turns a quoted tag into a protocol boundary',()=>{
  for(const tag of ['think','status','tool_call']){
    const open='<'+tag+'>',close='</'+tag+'>',real=open+'secret'+close;
    for(const dialogue of [open,close,'use '+open+' to think','close with '+close,open+'example'+close]){
      for(const ignore of [true,false]){
        checkPublic('"'+dialogue+'" 瞳孔骤缩 呼吸一滞',ignore);
        checkPublic('She said "'+dialogue+'" 瞳孔骤缩 '+real+' 呼吸一滞',ignore);
        checkPublic('🌙「'+dialogue+'」\r\n瞳孔骤缩 呼吸一滞',ignore);
      }
    }
    const quoted='She said "use '+open+'瞳孔骤缩'+close+'" 呼吸一滞';
    checkPublic(quoted,false);
    checkPublic(quoted,true,['呼吸一滞']);
    checkPublic('“'+open+'瞳孔骤缩'+close+'” '+real+' 呼吸一滞',false);
  }
});

test('bare same-name mentions cannot borrow a later stray or protected close',()=>{
  for(const line of ['She said "close with </think>."','[InitVar]</think>[/InitVar]',
    '[mvu_update]</think>[/mvu_update]','---\ntag: </think>\n---','</think>',
    '[{"op":"add","path":"/x","value":"</think>"}]']){
    const source='<think>Think about <think> tag?</think>\n瞳孔骤缩\n'+line+'\n呼吸一滞';
    for(const ignore of [true,false])checkPublic(source,ignore);
  }
  checkPublic('<think>mention <think></think> 瞳孔骤缩 "</think>" 呼吸一滞',false);
  checkTail('<invoke><invoke name="x">unclosed</invoke>',' 瞳孔骤缩',['瞳孔骤缩']);
  checkPublic('<invoke><invoke name="x">secret</invoke> 瞳孔骤缩 <think>心头一紧</think> 呼吸一滞');
  checkPublic('<invoke><invoke name="x">secret</invoke> 瞳孔骤缩 "close </invoke>" 呼吸一滞',false);
  checkTail('<think><invoke name="x">心头一紧</invoke>呼吸一滞</think>','瞳孔骤缩',['瞳孔骤缩']);
});

test('a private literal cannot use the delimiters of real prose or a later tool call',()=>{
  const tick='\x60',fence=tick.repeat(3);
  const cases=[
    'check '+tick+'broken</think> 瞳孔骤缩 '+tick+'foo'+tick+' 呼吸一滞',
    'check '+tick+'broken</think> 瞳孔骤缩 '+tick+'foo'+tick+' <think>second</think> 呼吸一滞',
    'check '+tick+'broken</think> 瞳孔骤缩 '+tick+'foo <think>'+tick+' 呼吸一滞',
    'check '+tick+'broken</think> 瞳孔骤缩 '+tick+'foo'+tick+' 呼吸一滞 '+tick+'more <status>'+tick,
    '<% broken</think>\n瞳孔骤缩 <% x %> 呼吸一滞',
    'broken {{x</think>\n瞳孔骤缩\n<tool_call>y}} 心头一紧</tool_call>\n呼吸一滞',
    'broken '+tick+'x</think> 瞳孔骤缩 <tool_call>y'+tick+' 心头一紧</tool_call> 呼吸一滞',
    '\n~~~js\nbroken\n</think>\n瞳孔骤缩\n<tool_call>\n~~~\n心头一紧</tool_call>\n呼吸一滞',
  ];
  for(const mark of [fence,'~~~'])for(const info of ['js','']){
    cases.push('\n'+mark+info+'\nunclosed\n</think>\n瞳孔骤缩\n'+mark+info+'\ncode\n'+mark+'\n呼吸一滞');
  }
  for(const example of cases){
    checkPublic('<think>'+example);
    checkPublic('🌙<think id="1">'+example.replaceAll('\n','\r\n'),false);
    checkPublic('<tool_response>'+example.replace('</think>','</tool_response>'));
  }
});

test('complete literals inside private blocks still protect example closes and truncated tails',()=>{
  for(const literal of ['\x60</think>\x60','\x60\x60</think>\x60\x60','\n~~~js\n</think>\n~~~\n',
    '\n\x60\x60\x60\n</think>\n\x60\x60\x60\n','<% x="</think>" %>','{{// </think>}}']){
    const privateText='<think>'+literal+'心头一紧';
    for(const example of ['\x60foo\x60','\n~~~js\ncode\n~~~\n','<% x %>']){
      const tail=' 瞳孔骤缩 '+example+' 呼吸一滞';
      checkPublic(privateText+'</think>'+tail);
      checkPublic(privateText+tail,true,[]);
    }
  }
});

test('a later independent tool call does not turn a private example into a bridge',()=>{
  for(const example of ['\x60</think> <tool_call>\x60','\x60</think>\x60 心头一紧 \x60<tool_call>\x60',
    '"</think>"','"{{user}}</think>"','"close with </think>."']){
    const prefix='<think>check '+example+' secret</think>';
    const source=prefix+' 瞳孔骤缩 <tool_call>心头一紧</tool_call> 呼吸一滞';
    for(const ignore of [true,false]){
      assert.ok(checkPublic(source,ignore).hits[0].prose.start>=prefix.length,source);
    }
  }
});

test('private quotes, sections, data and unfinished expressions stop at the outer close',()=>{
  const fence='\n\x60\x60\x60js\nx\n\x60\x60\x60\n';
  checkTail('<think id="1">She wondered "why </think>',' 瞳孔骤缩" and sighed.',['瞳孔骤缩']);
  checkTail('<think id="1">She said "hello</think>',' 瞳孔骤缩 "real quote"',['瞳孔骤缩']);
  checkTail('<think>'+fence+'"unclosed</think>','\n瞳孔骤缩\n"hello"',['瞳孔骤缩']);
  checkTail('<think>'+fence+'[InitVar]\n</think>','\n瞳孔骤缩',['瞳孔骤缩']);
  checkTail('<think id="1">\na: 1\nb: </think>','\n瞳孔骤缩',['瞳孔骤缩']);
  checkTail('<think>check {{user</think>',' 瞳孔骤缩',['瞳孔骤缩']);
  for(const tag of ['think','tool_call']){
    for(const body of ['[InitVar]','[mvu_update]','{{// unclosed','<% unfinished','~~~js\nunfinished',
      '[{"op":"replace","path":"/x","value":"unclosed','"unclosed','a: 1\nb: ']){
      const block='<'+tag+' id="1">心头一紧🌙'+fence+body+'</'+tag+'>';
      const tail='\r\n🌕 瞳孔骤缩 "呼吸一滞"';
      checkTail(block,tail,['瞳孔骤缩']);
      checkTail(block,tail,['瞳孔骤缩','呼吸一滞'],{ignoreQuotes:false});
    }
  }
  checkTail('<think>[InitVar]</think><tool_call id="x">心头一紧</tool_call>','瞳孔骤缩',['瞳孔骤缩']);
  for(const broken of ['"unclosed','[InitVar]','{{user']){
    const block='<think>'+broken+'</think>';
    for(const ignoreQuotes of [false,true])
      checkTail(block,' 瞳孔骤缩 "<think>" 呼吸一滞',['瞳孔骤缩','呼吸一滞'],{ignoreQuotes});
  }
});

test('broken syntax in one envelope cannot expose a later tool call or its context',()=>{
  for(const broken of ['"unfinished','~~~md\n','[mvu_update]','{{user','\x60</think>\x60心头一紧 "unfinished']){
    for(const body of ['心头一紧"inner"心头一紧','\x60</tool_call>\x60心头一紧','<invoke name="x">心头一紧</invoke>']){
      const prefix='<think id="1">\n'+broken+'</think>';
      const middle='\n瞳孔骤缩 "real quote" ',tool='<tool_call>'+body+'</tool_call>';
      const source=prefix+middle+tool+'\n呼吸一滞';
      const {hits}=radar.scan(source);
      assert.deepEqual(hits.map(h=>source.slice(h.start,h.end)),['瞳孔骤缩','呼吸一滞'],source);
      assert.ok(hits[0].prose.start>=prefix.length && hits[0].prose.end<=prefix.length+middle.length);
      assert.ok(hits[1].prose.start>=prefix.length+middle.length+tool.length);
    }
  }
  const damaged='<think id="x">\n"unfinished</think>\n瞳孔骤缩 "real quote" ';
  const tool='<tool_call>\n~~~md\n</tool_call>\n瞳孔骤缩 ';
  const last='<invoke>\x60</invoke>\x60心头一紧</invoke> 呼吸一滞';
  const text=damaged+tool+last;
  assert.deepEqual(radar.scan(text).hits.map(h=>text.slice(h.start,h.end)),['瞳孔骤缩','瞳孔骤缩','呼吸一滞']);
  const chain=tool.repeat(40)+last,limited=radar.scan(chain);
  assert.ok(limited.limited);
  assert.ok(limited.hits.length && limited.hits.every(h=>chain.slice(h.start,h.end)==='瞳孔骤缩'));
  assert.ok(limited.hits.every(h=>!chain.slice(h.prose.start,h.prose.end).includes('心头一紧')));
});

test('literal openers in prose and complete code or expressions around closing tags stay literal',()=>{
  for(const literal of ['"<think>"','「<status>」','She wrote “use <think> later”','\x60<think>\x60',
    '{{// <think>}}','<% getvar("<think>") %>']){
    assert.deepEqual(radar.scan(literal+' 瞳孔骤缩').counts.map(row=>row.term),['瞳孔骤缩'],literal);
  }
  for(const literal of ['\x60</think>\x60','\n~~~js\n</think>\n~~~\n','{{getvar::</think>}}',
    '{{// </think>}}','<% getvar("</think>") %>']){
    const open='<think>'+literal+'心头一紧';
    checkTail(open+'</think>',' 瞳孔骤缩',['瞳孔骤缩']);
    assert.equal(radar.scan(open).total,0,literal);
  }
});

test('ASCII and curly apostrophes share default, custom and whitelist keys without changing offsets',()=>{
  const ascii="a breath she didn't know she was holding",curly=ascii.replace("'",'’');
  const prefix='🌙\r\nShe let out ',source=prefix+ascii+'. '+curly+'.';
  const second=prefix.length+ascii.length+2;
  const offsets=radar.scan(source).hits.map(h=>[h.entry.id,h.start,h.end,source.slice(h.start,h.end)]);
  assert.deepEqual(offsets,[['en.exhale',prefix.length,prefix.length+ascii.length,ascii],
    ['en.exhale',second,second+curly.length,curly]]);
  for(const term of [ascii,curly])assert.equal(radar.scan(source,{whitelist:[term]}).total,0);
  const variants=["pilot's café",'pilot’s café'];
  for(const term of variants){
    const text="🌙 PILOT’S CAFE\u0301, pilot's café",options={customTerms:[term]};
    const result=radar.scan(text,options);
    assert.deepEqual(result.hits.map(h=>text.slice(h.start,h.end)),["PILOT’S CAFE\u0301","pilot's café"]);
    for(const allowed of variants)assert.equal(radar.scan(text,{...options,whitelist:[allowed]}).total,0);
  }
  assert.equal(radar.terms(variants).length,1);
});

test('Latin and Cyrillic word boundaries include accented letters but allow CJK and punctuation',()=>{
  assert.equal(radar.scan('caféin that moment').total,0);
  for(const edge of ['é','e\u0301','ü','ç','ї','є','ӗ','\u{1df00}']){
    for(const term of ['in that moment','в этот момент']){
      assert.equal(radar.scan(edge+term).total,0,edge+term);
      assert.equal(radar.scan(term+edge).total,0,term+edge);
    }
  }
  assert.equal(radar.scan('q\u0301in that moment').total,0);
  assert.equal(radar.scan('in that moment\u0301').total,0);
  for(const source of ['她in that moment笑了','あin that moment。','그в этот момент。','…в этот момент!','é!!!є'])
    assert.equal(radar.scan(source).total,1,source);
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
