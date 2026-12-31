import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import spans from '../js/text-analysis.js';

const cut=(text,span)=>text.slice(span.start,span.end);
const parts=(text,result,kind)=>result.spans.filter(s=>s.kind===kind).map(s=>cut(text,s));
const prose=(text,result)=>result.prose.map(s=>cut(text,s)).join('');

test('classic script and CommonJS expose one host-independent scanner with original nested offsets',()=>{
  assert.equal(globalThis.TATextSpans,spans);
  const host=vm.createContext({}, {codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(readFileSync(new URL('../js/text-analysis.js',import.meta.url),'utf8'),host);
  const text='🌕\r\n{{pick::left::{{getvar::right}}}} {{// hide {{// {{user}}}}}}';
  const tree=host.TATextSpans.parse(text);
  assert.equal(tree.limited,false);assert.equal(tree.incomplete,false);
  assert.deepEqual(Array.from(tree.nodes,n=>[cut(text,n),n.depth,n.kind]),[
    ['{{pick::left::{{getvar::right}}}}',0,'macro'],['{{getvar::right}}',1,'macro'],
    ['{{// hide {{// {{user}}}}}}',0,'comment'],['{{// {{user}}}}',1,'comment'],['{{user}}',2,'macro'],
  ]);
  assert.equal(tree.nodes[0].start,4);
  assert.equal(tree.nodes[0].parts[2][0],tree.nodes[1]);
  assert.equal(tree.nodes[1].parentStart,4);
  assert.equal(tree.atoms.length,2);
});

test('fences with info strings, variable indent, longer closers and CRLF retain exact coordinates',()=>{
  for(const marker of ['\x60\x60\x60','~~~~'])for(let n=0;n<4;n++){
    const code=marker+'yaml\r\nname: {{user}}\r\n'+marker.slice(1)+'\r\n  '+marker+marker[0]+' \t';
    const head='⭐\r\n'+' '.repeat(n),text=head+code+'\r\nAfter';
    const [span]=spans.markdown(text);
    assert.equal(span.start,head.length);assert.equal(cut(text,span),code);
    assert.equal(span.info,'yaml');assert.equal(span.kind,'fence');
    assert.equal(text.slice(span.bodyStart,span.bodyEnd),'name: {{user}}\r\n'+marker.slice(1)+'\r\n');
    const unclosed='Intro\r\n '+marker+'json\r\n{"field":1}';
    const scanned=spans.scan(unclosed);
    assert.ok(scanned.incomplete);assert.equal(scanned.spans[0].end,unclosed.length);
    assert.equal(prose(unclosed,scanned),'Intro\r\n ');
    assert.equal(spans.markdown(marker)[0].incomplete,true);
  }
  const long='a'.repeat(spans.inputLimit-8)+'\r\n~~~md\r\n'+('b'.repeat(100000))+'\r\n~~~\r\n🌕';
  const [fence]=spans.markdown(long);
  assert.equal(fence.end,long.length-4);assert.ok(!fence.incomplete);
  assert.deepEqual([...spans.outside(long,[fence])].at(-1),[fence.end,'\r\n🌕']);
  const tail=long+'\r\n{{outlet::late}} End';
  const scan=spans.scan(tail);
  assert.ok(scan.limited);assert.ok(prose(tail,scan).endsWith('🌕\r\n End'));
  assert.equal(cut(tail,scan.macros[0]),'{{outlet::late}}');
});

test('inline code requires exactly matching runs of 1 to 32 backticks',()=>{
  for(let n=1;n<=32;n++){
    const tick='\x60'.repeat(n),code=tick+'a'+tick+'\x60b'+tick;
    const text='🌙 '+code+' done';
    assert.deepEqual(parts(text,spans.scan(text),'inline'),[code]);
  }
  const huge='\x60'.repeat(33);
  assert.deepEqual(spans.markdown('a '+huge+' x '+huge),[]);
});

test('backticks in a backtick fence info string fall through to inline matching',()=>{
  const inline='\x60\x60\x60inline code\x60\x60\x60',text=inline+'\r\nHello {{user}} normal prose.';
  const scan=spans.scan(text);
  assert.deepEqual(parts(text,scan,'inline'),[inline]);
  assert.equal(prose(text,scan),'\r\nHello  normal prose.');
  assert.equal(scan.incomplete,false);
  assert.equal(spans.markdown('~~~a\x60b\ncode\n~~~')[0].kind,'fence');
});

test('status and custom tags stay outside code and never pair through inline literals',()=>{
  const text='🌙\r\n<status>A</status>\r\n\x60<status>fake</status>\x60 <Tide-Log>HP: 2</tide-log>';
  const result=spans.scan(text,{tags:['tide-log']});
  assert.deepEqual(parts(text,result,'tag'),['<status>A</status>','<Tide-Log>HP: 2</tide-log>']);
  assert.equal(result.spans[0].start,4);
  assert.ok(spans.scan('<status>unfinished').incomplete);
  const quoted='<% getvar("<status>") %> {{// <status> }} narrative';
  assert.equal(prose(quoted,spans.scan(quoted)),'  narrative');
  assert.ok(spans.scan('<status>A \x60sample\x60 B</status>').incomplete);
});

test('ST separators, aliases, HTML, comparisons and stray names never hide prose',()=>{
  const html='br hr img em strong span div details summary ruby rt rp ul ol li table thead tbody tr th td blockquote pre code h1 h6 small sub sup del mark';
  for(const text of ['<START>\n{{user}}: Hello\n{{char}}: She smiled softly.',
    '<user> walked into the room and spoke to <char>.','Hello<br>World','She felt <em>a chill</em>.',
    '<div class="note">Regular text here.</div> After.','Compare a <xy and b > c. Still normal prose.',
    'Before <word> after.','<tide-log kind="note">Visible.</tide-log>',
    ...html.split(' ').map(tag=>'<'+tag+'>Visible.</'+tag+'>')]){
    const scan=spans.scan(text);
    assert.equal(scan.incomplete,false,text);
    assert.deepEqual(parts(text,scan,'tag'),[],text);
    assert.equal(prose(text,scan),text.replace(/\{\{(?:user|char)\}\}/g,''),text);
  }
});

test('only declared protocols protect unfinished blocks, including with stray inner names',()=>{
  const pair='<Tide-Log>🌊 <word> 3</tide-log>',text='x '+pair+' y <word> end';
  for(const options of [{},{tags:['other']}]){
    const scan=spans.scan(text,options);
    assert.deepEqual(parts(text,scan,'tag'),[pair]);
    assert.equal(prose(text,scan),'x  y <word> end');assert.equal(scan.incomplete,false);
  }
  for(const tag of ['status','Tide-Log']){
    const open='<'+tag+'>unfinished',scan=spans.scan(open,{tags:['tide-log']});
    assert.equal(scan.incomplete,true);assert.deepEqual(parts(open,scan,'tag'),[open]);
    const recovered=open+'<'+tag+'>ok</'+tag+'> prose';
    assert.equal(prose(recovered,spans.scan(recovered,{tags:['tide-log']})),' prose');
  }
  assert.deepEqual(parts('<status class="note">',spans.scan('<status class="note">'),'tag'),[]);
  assert.equal(spans.protocol('<status class="note">','status').broken,0);
});

test('MVU sections, YAML plain scalars and JSON Patch have separate, overlapping ownership',()=>{
  const patch='[\r\n {"op":"replace","path":"/state/name","value":"a ] } \\"quote\\""}\r\n]';
  const text='🌙\r\n[InitVar]\r\nname: {{user}}\r\nhero: "{{char}}"\r\n[/InitVar]\r\n'+
    '[mvu_update]\n'+patch+'\n[/mvu_update]\n~~~yaml\n- {{char}}\n~~~\nAfter {{user}}';
  const result=spans.scan(text);
  assert.equal(parts(text,result,'initvar').length,1);assert.equal(parts(text,result,'mvu_update').length,1);
  assert.deepEqual(parts(text,result,'json-patch'),[patch]);
  assert.deepEqual(result.bareMacros.map(s=>cut(text,s)),['{{user}}','{{char}}']);
  assert.deepEqual(result.macros.map(s=>s.owner),['yaml','yaml','yaml',undefined]);
  assert.equal(result.bareMacros[0].start,text.indexOf('{{user}}'));
  assert.ok(prose(text,result).includes('After'));assert.doesNotMatch(prose(text,result),/InitVar|replace|\{\{/);
  const standalone='Before\n属性:\n  姓名: {{user}}\n  摘要: |\n    值\nAfter';
  const scan=spans.scan(standalone);
  assert.equal(scan.bareMacros.length,1);assert.equal(prose(standalone,scan),'Before\n\nAfter');
  assert.ok(spans.scan('[{"op":"add","path":"/a"').incomplete);
  assert.deepEqual(parts('a [1,2] b',spans.scan('a [1,2] b'),'json-patch'),[]);
  const fenced='~~~yaml\r\n[InitVar]\r\nname: {{user}}\r\n~~~\r\n---\r\nplain prose';
  assert.ok(prose(fenced,spans.scan(fenced)).endsWith('plain prose'));
  const front='---\nname: {{user}}\n---\nplain prose';
  assert.equal(prose(front,spans.scan(front)),'\nplain prose');
});

test('dialogue, isolated colons and Markdown paragraphs are not standalone YAML',()=>{
  for(const text of ['{{user}}: Hi there!\n{{char}}: Hello, {{user}}! She gasped.',
    'Note: {{user}}, welcome back!', 'Alice: "Hello, she shivered."', 'She whispered: "Don\'t leave me."',
    'Alice: "Hello there!"\nBob: "Hi, {{user}}!"','Alice: What did you see?\nBob: Nothing, I think.',
    'Note: {{user}}, welcome back!\nAlice: "Hello, she shivered."',
    'Note: important\n\n- A bullet point in plain prose!\n# Heading in Markdown!',
    'Chapter 1: Dawn\r\n \t\r\n  She stepped onto the wet cobblestones.',
    '---\nNote: {{user}}\n\nA paragraph without a closing marker.']){
    const scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[],text);
    assert.deepEqual(scan.bareMacros,[],text);
    assert.equal(prose(text,scan),text.replace(/\{\{(?:user|char)\}\}/g,''),text);
  }
});

test('dialogue detection follows the spoken values across scripts and letter cases',()=>{
  for(const text of [
    '林汐: 她轻轻叹了口气。\n沈砚: 你还好吗？',
    '爱丽丝: "你好，{{user}}！"\n鲍勃: "欢迎回来。"',
    '旁白: 夜色渐深，雨点敲打着窗棂。\n少女: 「别走，{{user}}。」',
    'アリス: 「こんにちは。」\nボブ: 「元気？」',
    '지민: "안녕, {{user}}!"\n민수: "어서 와."',
    'GM: "Roll for initiative."\nNPC: "You cannot pass!"',
    'анна: Где ты?\r\nИГОРЬ: Я здесь.',
    'มิน: “สวัสดี”\nแอน: “กลับบ้าน”',
  ]){
    const scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[],text);
    assert.equal(prose(text,scan),text.replace('{{user}}',''),text);
    assert.deepEqual(scan.bareMacros,[],text);
  }
  for(const text of ['姓名: {{user}}\n等级: 2','title: "Starfall"\nauthor: "Tide"',
    'Name: "Tide"\nTitle: "Starfall"','- title: "Hello!"\n- title: "Goodbye!"']){
    const scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[text]);
    assert.deepEqual(scan.bareMacros.map(s=>cut(text,s)),text.includes('{{user}}')?['{{user}}']:[]);
  }
});

test('adjacent mappings leave both ends of a dialogue in prose',()=>{
  const before='name: {{user}}\nlevel: 2',after='姓名: {{char}}\n等级: 3';
  const dialogue='林汐: 这么晚了。\n沈砚: 走吗？\n旁白: 「灯亮了。」';
  const text=before+'\n'+dialogue+'\n'+after,scan=spans.scan(text);
  assert.deepEqual(parts(text,scan,'yaml'),[before,after]);
  assert.equal(prose(text,scan),'\n'+dialogue+'\n');
  assert.deepEqual(scan.bareMacros.map(s=>cut(text,s)),['{{user}}','{{char}}']);
});

test('horizontal rules surrounding a scene do not turn dialogue or narrative into front matter',()=>{
  for(const text of [
    'Scene 1\n---\nShe thought: this is the end.\nShe stepped onto the wet cobblestones.\n---\nScene 2',
    'Intro\n---\n{{user}}: Wait!\nShe turned around slowly.\n---\nOutro',
    '🌙\r\n---\r\n雨停了。\r\n玩家: {{user}}\r\n---\r\n尾声',
    '---\n林汐: 雨停了。\n沈砚: 走吗？\n---',
    '---\n{{user}}: Wait!\n---',
    '---\n{{user}}: Wait!\n{{char}}: Why?\n---',
    '---\n{{user}}: Hi\n{{char}}: Hello\n---',
    '---\n> A voice: Wait!\n> She turned.\n---',
  ]){
    const scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[],text);
    assert.deepEqual(scan.bareMacros,[],text);
    assert.equal(prose(text,scan),text.replace(/\{\{(?:user|char)\}\}/g,''),text);
  }
  const doc='---\ntitle: "Hello!"\nsubtitle: "Welcome."\nplayer: {{user}}\n---';
  const mixed='Intro\n---\n{{char}}: Wait!\nShe paused.\n'+doc+'\nEnd',scan=spans.scan(mixed);
  assert.deepEqual(parts(mixed,scan,'yaml'),[doc]);
  assert.deepEqual(scan.bareMacros.map(s=>cut(mixed,s)),['{{user}}']);
  for(const keys of ['---\n{{user}}: 1\n{{char}}: 2\n...','---\n{{user}}: true\n{{char}}: null\n---'])
    assert.deepEqual(spans.scan(keys).bareMacros.map(s=>cut(keys,s)),['{{user}}','{{char}}']);
});

test('YAML containers own single lines and bare keys even without surrounding mappings',()=>{
  for(const [open,close] of [['~~~yaml','~~~'],['\x60\x60\x60yml','\x60\x60\x60'],
    ['[InitVar]','[/InitVar]'],['---','---'],['---','...']]){
    for(const line of ['玩家: {{user}}','{{char}}: 1','{{user}}']){
      const text='🌙\r\n'+open+'\r\n'+line+'\r\n'+close+'\r\nAfter {{user}}';
      const scan=spans.scan(text);
      assert.ok(parts(text,scan,'yaml').some(part=>part.includes(line)),text);
      assert.deepEqual(scan.bareMacros.map(s=>cut(text,s)),[line.match(/\{\{\w+\}\}/)[0]],text);
      assert.deepEqual(scan.macros.map(s=>s.owner),['yaml',undefined]);
      assert.equal(prose(text,scan),'🌙\r\n\r\nAfter ',text);
    }
  }
});

test('standalone mappings need structural evidence and end before a fresh paragraph',()=>{
  for(const block of ['name: {{user}}\nlevel: 2','Name: "Tide"\nPlayer: {{user}}','属性:\n  - {{user}}',
    '属性:\n  姓名: {{user}}\n  摘要: |\n    值\n\n    下一行']){
    const tail='\n\n- A bullet point\n# Heading\n  More prose.\n{{char}}: Hi';
    const text=block+tail,scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[block]);
    assert.deepEqual(scan.bareMacros.map(s=>cut(text,s)),['{{user}}']);
    assert.equal(prose(text,scan),tail.replace('{{char}}',''));
  }
});

test('a blank line continues a standalone block scalar only at a deeper indentation',()=>{
  for(const block of ['属性:\n  摘要: |\n    值','属性:\n  摘要: >-\n    值\n\n    续行']){
    for(const tail of ['\n\nNote: important prose here.','\n\nAlice: "Hello, she shivered."','\r\n \t\r\n  Note: {{user}} welcome!']){
      const text=block+tail,scan=spans.scan(text);
      assert.deepEqual(parts(text,scan,'yaml'),[block],text);
      assert.deepEqual(scan.bareMacros,[],text);
      assert.equal(prose(text,scan),tail.replace('{{user}}',''),text);
    }
  }
});

test('inline backticks stay inside YAML documents and standalone block scalars',()=>{
  const standalone='属性:\n  摘要: |\n    \x60code\x60 here\n    下一行';
  assert.deepEqual(parts(standalone,spans.scan(standalone),'yaml'),[standalone]);
  for(const close of ['---','...'])for(const body of [
    'desc: |\n  \x60code\x60\nplayer: {{user}}',
    'desc: >- # fold\n  \x60code\x60\n  {{char}}\nplayer: {{user}}',
    '# note\r\nstory: |-\r\n  {{char}}\r\n\r\n  \x60code\x60\r\n  ---\r\n\r\nplayer: {{user}}',
  ]){
    const doc='---\n'+body+'\n'+close,text='🌟\r\n'+doc+'\r\nAfter',scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'yaml'),[doc]);
    assert.deepEqual(parts(text,scan,'inline'),['\x60code\x60']);
    assert.equal(prose(text,scan),'🌟\r\n\r\nAfter');
    assert.deepEqual(scan.bareMacros.map(s=>s.start),[text.indexOf('{{user}}')]);
  }
});

test('bare YAML macros are determined at the start of a scalar, irrespective of its suffix',()=>{
  for(const [line,bare] of [
    ['key: foo-{{user}}',false],['key: Hello {{user}}',false],['key: foo- {{user}}',false],
    ['greeting: {{user}} is here',true],['list:\n  - {{user}} text',true],['- {{char}}',true],
    ['  {{char}} text',true],['list: [{{user}} text]',true],['list: [one, {{char}} text]',true],
    ['map: { {{user}}: 1 }',true],['key: "{{user}} is here"',false],['# who: {{char}} text',false],
  ]){
    const text='🌊\r\n[InitVar]\r\n'+line+'\r\n[/InitVar]',scan=spans.scan(text);
    assert.equal(scan.macros[0].owner,'yaml',line);
    assert.equal(scan.macros[0].bare,bare,line);
    assert.deepEqual(scan.bareMacros.map(s=>s.start),bare?[text.indexOf('{{')]:[],line);
  }
});

test('quoted scalars, comments and block text belong to YAML without bare-value warnings',()=>{
  const body=['# name: {{user}}','label: "Hello: {{char}}, welcome!"',"note: 'Hero: {{user}}, here'",
    'story: |-','  {{char}}','','  line: {{user}}','summary: >','  {{user}}',
    'player: {{user}} # also: {{char}}','friend: {{char}}'].join('\r\n');
  for(const text of ['[InitVar]\r\n'+body+'\r\n[/InitVar]','~~~yaml\r\n'+body+'\r\n~~~','---\r\n'+body+'\r\n...']){
    const scan=spans.scan(text);
    assert.ok(scan.macros.every(s=>s.owner==='yaml'));
    assert.deepEqual(scan.bareMacros.map(s=>s.start),[text.indexOf('player: ')+8,text.indexOf('friend: ')+8]);
  }
});

test('JSON Patch keeps full containers and ignores brackets inside macros, EJS and code',()=>{
  const first='{"op":"replace","path":"/a","value":{{user}}}';
  for(const patch of [first,'['+first+',{"op":"add","path":"/b","value":2}]',
    '[{"op":"add","path":"/hp","value":{{pick::]::{{user}}}}}]',
    '{"op":"test","path":"/a","value":<%= getvar("]") %>}']){
    const text='🌙 '+patch+' End',scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'json-patch'),[patch]);
    assert.equal(prose(text,scan),'🌙  End');assert.equal(scan.incomplete,false);
  }
  const fake='{"op":"remove","path":"/hp"}';
  for(const text of ['\x60'+fake+'\x60','{{// '+fake+' }}','<% '+fake+' %>','[{"op":"remove"},{"path":"/hp"}]'])
    assert.deepEqual(parts(text,spans.scan(text),'json-patch'),[],text);
  const separate='['+fake+fake+']';
  assert.deepEqual(parts(separate,spans.scan(separate),'json-patch'),[fake,fake]);
});

test('a stray prose bracket cannot absorb a following patch or its neighbours',()=>{
  const patch='[{"op":"replace","path":"/hp","value":1}]';
  for(const prefix of ['See section [1 and note:\n','See [1 then ','🌕 [ ']){
    const text=prefix+patch+'\nAfter prose.',scan=spans.scan(text);
    assert.deepEqual(parts(text,scan,'json-patch'),[patch]);
    assert.equal(prose(text,scan),prefix+'\nAfter prose.');assert.equal(scan.incomplete,false);
  }
});

test('unpaired closing braces are lint diagnostics, not unfinished expression atoms',()=>{
  const patch='[{"op":"replace","path":"/a","value":{"b":1}}]';
  for(const text of [patch,'Return JSON: {"state":{"hp":10}}','\x60{"a":{}}\x60','{user}}']){
    const tree=spans.expressions(text);
    assert.deepEqual(tree.errors,[{code:'extraClose',at:text.indexOf('}}')}]);
    assert.equal(tree.incomplete,false);assert.deepEqual(tree.atoms,[]);
    assert.equal(spans.scan(text).incomplete,false);
  }
  assert.deepEqual(parts(patch,spans.scan(patch),'json-patch'),[patch]);
  const many=spans.expressions('}}'.repeat(spans.maxNodes+10)+'{{user}}');
  assert.ok(many.errors.length<=spans.maxNodes);
  assert.equal(many.limited,false);assert.equal(many.atoms[0].kind,'macro');
  for(const source of ['{{user','<% getvar("hp")'])assert.equal(spans.expressions(source).incomplete,true);
});

test('EJS reads only literal paths, never runs authored text or guesses computed references',()=>{
  const text='🙂\r\n<%= getvar("stat_data.hp") %> <% getwi(\'World\', "entry") %> '+
    '<% getvar("prefix" + key); globalThis.neverExecute() %> <%= getvar(key) %> <% "{{user}}" %>';
  const env=vm.createContext({neverExecute(){throw Error('EJS executed');}},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(readFileSync(new URL('../js/text-analysis.js',import.meta.url),'utf8'),env);
  const result=env.TATextSpans.scan(text),items=Array.from(result.templates);
  assert.equal(items[0].start,4);
  assert.deepEqual(items.map(e=>e.dynamic),[false,false,true,true,true]);
  assert.deepEqual(items.flatMap(e=>Array.from(e.references,r=>[r.name,r.path,cut(text,r)])),[
    ['getvar','stat_data.hp','stat_data.hp'],['getwi','World','World'],['getwi','entry','entry']]);
  assert.equal(result.macros.length,0);
  const open=spans.scan('x<% getvar("hp")');
  assert.equal(open.templates[0].incomplete,true);assert.equal(open.incomplete,true);
});

test('quoted dialogue is opt in and contractions stay in prose',()=>{
  const quotes=['“中文”','‘单引’','「台詞」','『会話』','"English"',"'quoted'"];
  const text="don't "+quotes.join(' ')+' end';
  assert.deepEqual(parts(text,spans.scan(text),'quote'),[]);
  assert.deepEqual(parts(text,spans.scan(text,{quotes:true}),'quote'),quotes);
  const mixed='{{// [InitVar] }} <% getvar("key") %> “hello {{user}}” [{"op":"remove","path":"/hp"}]';
  assert.deepEqual(parts(mixed,spans.scan(mixed,{quotes:true}),'quote'),['“hello {{user}}”']);
});

test('possessives and unclosed quotes do not consume the next dialogue or paragraph',()=>{
  const possessives="James' book was on the table. Later, the cats' eyes gleamed.";
  assert.equal(prose(possessives,spans.scan(possessives,{quotes:true})),possessives);
  for(const gap of ['\n\n','\r\n \t\r\n']){
    const text='He said "unclosed quote.'+gap+'She replied "real dialogue" softly.';
    assert.deepEqual(parts(text,spans.scan(text,{quotes:true}),'quote'),['"real dialogue"']);
  }
});

test('unclosed nodes and hard limits are explicit, bounded and safe on hostile delimiter runs',()=>{
  const text='🌕 {{random::a::{{user}}';
  const scan=spans.scan(text);
  assert.ok(scan.incomplete);assert.equal(cut(text,scan.macros[0]),text.slice(3));
  assert.equal(scan.macros[0].incomplete,true);
  for(const source of ['{{'.repeat(10000),'{{x}}'.repeat(8001),'a'.repeat(256*1024)+'{{user}}']){
    const result=spans.scan(source);
    assert.equal(result.limited,true);
    assert.ok(result.spans.some(r=>r.limited && r.end===source.length));
    assert.ok(result.spans.every(r=>r.start>=0 && r.start<=r.end && r.end<=source.length));
  }
  assert.equal(spans.inputLimit,256*1024);assert.equal(spans.maxNodes,16000);
  assert.ok(!spans.parse('{{x}}'.repeat(8000)).limited);
  assert.ok(!spans.parse('{{'.repeat(24)+'}}'.repeat(24)).limited);
  assert.ok(spans.parse('{{'.repeat(25)+'}}'.repeat(25)).limited);
});
