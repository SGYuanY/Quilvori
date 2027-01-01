import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import formats from '../js/chat-presets.js';

const {TAStScriptInspector:inspector,TAChatPresets:core}=formats;
const blob='A'.repeat(512);
const lines=[
  '// === 人物面板 ===','document.body.appendChild(document.createElement("aside"));',
  'window.fetch = url => new XMLHttpRequest();',
  'getPreset("some"); replacePreset("a"); getTavernRegexScripts();',
  'localStorage.getItem("a"); indexedDB.open("b");',
  '// --- 人物面板 ---','/* === 规则设置 === */','// 3. 检索样例',
  'const a = "https://person:password@Example.test:9443/hidden?key=TOKEN1";',
  'const b = "https://example.test/another";',
  'const image = "data:image/webp;base64,'+blob+'";',
  'const video = "data:video/mp4;base64,QUJD";',
  'const audio = "data:audio/ogg;base64,YQ==";',
  'const secret = "TOKEN2"; const auth = "Bearer TOKEN3";',
  'const keyText = "-----BEGIN PRIVATE KEY-----','TOKEN4','-----END PRIVATE KEY-----";',
  'const text = "'+blob+'"; // Needle [a+.*( and marker',
];
const input={type:'script',id:0,name:'Static helper',enabled:true,content:lines.join('\r\n'),
  button:{buttons:[{name:'Open',visible:true},{name:'Second',visible:false}]}};
const privatePattern=/TOKEN\d|password|hidden|another|A{128}|BEGIN PRIVATE KEY/;

test('only standalone script records are recognized and no script, getter or embedded data is executed',()=>{
  for(const bad of [null,[],new Date(),{type:'preset'},Object.create({type:'script'}),Object.assign([],{type:'script'})]){
    assert.equal(inspector.isStandaloneScript(bad),false);
    assert.throws(()=>inspector.inspect(bad),/notScript/);
  }
  const trap=()=>assert.fail('untrusted code ran');
  const env=vm.createContext({fetch:trap,atob:trap,document:{createElement:trap}},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(readFileSync(new URL('../js/chat-presets.js',import.meta.url),'utf8'),env);
  const script={type:'script',content:'fetch("https://invalid.test");document.createElement("img");atob("WA==");',
    get name(){return trap();},get unknown(){return trap();}};
  script.cycle=script;
  const report=env.TAStScriptInspector.inspect(script);
  assert.equal(report.name,'');
  assert.equal(report.capabilities.networkIntercept.found,true);
  assert.throws(()=>core.importNativePreset(input));
  assert.equal(inspector.isStandaloneScript(input),true);
});

test('inspector reports bounded metadata, capabilities, lines, hosts and media sizes only',()=>{
  const original=structuredClone(input),doc=inspector.inspect(input);
  assert.deepEqual(input,original);
  assert.equal(doc.id,0);
  assert.equal(doc.enabled,true);
  assert.equal(doc.charCount,input.content.length);
  assert.equal(doc.bytes,Buffer.byteLength(input.content));
  assert.equal(doc.lineCount,lines.length);
  assert.equal(doc.truncated,false);
  assert.match(doc.whyNotPreset,/prompts.*prompt_order/);
  assert.deepEqual(doc.buttons,[{name:'Open',enabled:true},{name:'Second',enabled:false}]);
  assert.equal(doc.embeddedMedia.count,3);
  assert.deepEqual({...doc.embeddedMedia.byMime},{'image/webp':1,'video/mp4':1,'audio/ogg':1});
  assert.equal(doc.embeddedMedia.estimatedBytes,388);
  assert.deepEqual(doc.externalHosts,['example.test']);
  for(const [key,line] of Object.entries({floatingUi:2,networkIntercept:3,presetAccess:4,regexAccess:4,localStorage:5,externalHosts:9})){
    const hit=doc.capabilities[key];
    assert.ok(hit.found && hit.count>0,key);
    assert.equal(hit.lines[0],line);
  }
  assert.deepEqual(doc.outline.map(item=>item.line),[1,7,8]);
  assert.doesNotMatch(JSON.stringify(doc),privatePattern);
  const many=inspector.inspect({type:'script',buttons:Array.from({length:100},(_,i)=>({name:'btn'+i})),
    content:Array.from({length:350},(_,i)=>'// --- 测试 '+i+' ---\nfetch("https://h'+i+'.test/path");').join('\n')});
  assert.equal(many.outline.length,300);assert.equal(many.externalHosts.length,32);
  assert.equal(many.buttons.length,64);
  assert.deepEqual(many.capabilities.networkIntercept.lines,[2,4,6,8,10]);
  assert.equal(many.capabilities.networkIntercept.count,350);
});

test('search is literal, line based and redacts before extracting context and cropping',()=>{
  const hits=inspector.search(input,'nEEdle [a+.*(', {contextLines:3});
  assert.equal(hits.length,1);assert.equal(hits[0].line,18);
  assert.ok(hits[0].text.includes('Needle'));
  assert.equal(hits[0].context.length,3);
  const all=inspector.search(input,{startLine:1,endLine:18});
  assert.equal(all.length,18);
  assert.deepEqual(inspector.search(input,16).map(h=>h.line),[16]);
  assert.match(all[10].text,/\[embedded-data\]/);
  assert.match(all[13].text,/\[redacted\]/);
  assert.doesNotMatch(JSON.stringify([all,hits]),privatePattern);
  assert.equal(inspector.search(input,'TOKEN4').length,0);
  assert.equal(inspector.search(input,'(a+)+$').length,0);
  const long={type:'script',content:('word '.repeat(200)+'Needle\n').repeat(32)};
  assert.equal(inspector.search(long,'needle').length,20);
  assert.equal(inspector.search(long,'needle',{limit:2}).length,2);
  for(const hit of inspector.search(long,'needle'))assert.ok(hit.text.length<=240 && hit.text.includes('Needle'));
});

test('limits count UTF-8 without cutting Unicode scalars and can scan a full multi-megabyte fixture',()=>{
  const raw={type:'script',content:'🌙海潮'.repeat(2)};
  assert.equal(inspector.inspect(raw,{maxBytes:6}).charCount,2);
  assert.equal(inspector.inspect(raw,{maxChars:1}).charCount,0);
  const text='// 测试\n'+'x'.repeat(5_630_230)+'\nlocalStorage.getItem("end");';
  const complete=inspector.inspect({type:'script',content:text});
  assert.equal(complete.truncated,false);
  assert.deepEqual(complete.capabilities.localStorage.lines,[3]);
  const clipped=inspector.inspect({type:'script',content:text},{maxBytes:1024});
  assert.equal(clipped.truncated,true);
  assert.equal(clipped.capabilities.localStorage.found,false);
  assert.ok(clipped.bytes<=1024);
  assert.equal(inspector.inspect({type:'script',content:'x'.repeat(8*1024*1024+1)}).truncated,true);
});

test('multiline secrets cannot appear as outline titles or change snippet line numbers',()=>{
  const raw={type:'script',id:'Bearer TOKEN1',name:'-----BEGIN OPENSSH PRIVATE KEY-----\nTOKEN2',
    content:['-----BEGIN PRIVATE KEY-----','// === TOKEN3 ===','-----END PRIVATE KEY-----',
      'const token = "TOKEN4";','// 第五章 设置','getTavernRegexes();','-----BEGIN RSA PRIVATE KEY-----','// --- TOKEN5 ---'].join('\n')};
  const report=inspector.inspect(raw);
  assert.deepEqual(report.outline,[{line:5,title:'第五章 设置'}]);
  assert.deepEqual(report.capabilities.regexAccess.lines,[6]);
  const snippets=inspector.search(raw,{from:1,to:8});
  assert.equal(snippets[4].text,'// 第五章 设置');
  assert.doesNotMatch(JSON.stringify([report,snippets]),privatePattern);
});

test('redaction removes full quoted values, including whitespace and privately labelled buttons',()=>{
  const raw={type:'script',buttons:[{name:'Bearer TOKEN1'}],content:[
    'const password = "TOKEN2 plus TOKEN3";','localStorage.setItem("tag","safe");',
    "const secret='TOKEN4 and TOKEN5';",'const cert = "-----BEGIN CERTIFICATE-----',
    '// === TOKEN6 ===','-----END CERTIFICATE-----";','window["fetch"] = helper;'].join('\n')};
  const hits=inspector.search(raw,{from:1,to:7}),report=inspector.inspect(raw);
  assert.doesNotMatch(JSON.stringify([report,hits]),/TOKEN\d/);
  assert.equal(hits[1].line,2);assert.match(hits[1].text,/safe/);
  assert.deepEqual(report.capabilities.networkIntercept.lines,[7]);
});

test('search preserves whole emoji at both snippet boundaries and in surrounding lines',()=>{
  const context='海'.repeat(239)+'🌊尾';
  // The 70-unit lead-in starts on a low surrogate. The 240-unit window
  // ends between the halves of a second emoji.
  const middle='文'.repeat(69)+'Needle'+'🌙'+'字'.repeat(161);
  const raw={type:'script',content:[context,'前🌊'+middle+'🌊尾',context].join('\n')};
  const [hit]=inspector.search(raw,'needle',{contextLines:1});
  assert.equal(hit.line,2);
  assert.equal(hit.text,middle);
  assert.deepEqual(hit.context,[{line:1,text:'海'.repeat(239)},{line:3,text:'海'.repeat(239)}]);
  assert.equal(inspector.search(raw,1)[0].text,'海'.repeat(239));
});
