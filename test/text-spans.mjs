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
