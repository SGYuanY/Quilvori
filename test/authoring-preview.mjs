import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const env=vm.createContext({});
vm.runInContext(readFileSync(new URL('../js/text-analysis.js',import.meta.url),'utf8'),env);
vm.runInContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),env);
const {lint,expand,createLinter}=env.TAMacros, {sanitize,srcdoc}=env.TAStatusPreview;
let count=0;
function test(name,check) { check();count++;console.log('ok',name); }

test('brace diagnostics carry original line, column and source excerpt',()=>{
  const [close,open]=lint('heading\r\n  }} extra\ntext {{missing');
  assert.deepEqual([close.code,close.line,close.column,close.snippet],['extraClose',2,3,'  }} extra']);
  assert.deepEqual([open.code,open.line,open.column,open.snippet],['unclosed',3,6,'text {{missing']);
  assert.equal(expand('text {{missing').text,'text {{missing');
  assert.deepEqual(Array.from(lint('🎐 {{chra}}，{{oops}}'),issue=>issue.column),[3,12]);
});
test('the shared parser keeps nested comments, CRLF diagnostics and expansion budgets stable',()=>{
  const comment='{{// skip {{setvar::secret::x}} {{// {{chra}}}}}}';
  const input=comment+'\r\n🌔 {{getvar::secret}}\r\n😀 {{chra}}';
  assert.deepEqual(Array.from(lint(input),r=>[r.code,r.line,r.column,r.name]),[
    ['uninitialized',2,3,'secret'],['unknown',3,3,'chra']]);
  assert.equal(expand(input).text,'\r\n🌔 \r\n😀 {{chra}}');
  const sequence=createLinter();
  sequence(comment);assert.equal(sequence('{{getvar::secret}}')[0].code,'uninitialized');
  assert.equal(expand('a \r\n {{trim}} '+comment+' \t b').text,'ab');
  const limit=env.TATextSpans.inputLimit;
  assert.ok(lint('x'.repeat(limit)+'{{char}}').some(i=>i.code==='limit' && i.column===limit+1));
  assert.equal(expand('{{user}}'.repeat(8001)).limited,true);
});

test('spelling suggestions distinguish runtime macros, comments and nested arguments',()=>{
  const issues=lint('{{outlet::foo}} {{// note {{chra}}}} {{lastMessageId}} {{pick::x::{{chra}}}}');
  assert.equal(issues.length,1);assert.equal(issues[0].name,'chra');assert.equal(issues[0].suggestion,'char');
  assert.equal(expand('{{outlet::foo}} {{chra}}').text,'{{outlet::foo}} {{chra}}');
});
test('variable hints respect evaluation order, scopes, external values and included-block order',()=>{
  assert.equal(lint('{{getvar::hp}}')[0].severity,'info');
  assert.equal(lint('{{setvar::hp::3}}{{getvar::hp}}{{addglobalvar::hp::1}}{{getglobalvar::hp}}').length,0);
  assert.equal(lint('{{setvar::hp::3}}{{getglobalvar::hp}}')[0].name,'hp');
  assert.equal(lint('{{getvar::hp}}{{getglobalvar::hp}}',{variables:{hp:0},globals:{hp:''}}).length,0);
  const sequence=createLinter();sequence('{{addvar::hp::1}}');
  assert.equal(sequence('{{getvar::hp}}').length,0);assert.equal(lint('{{getvar::hp}}').length,1);
});
test('all card and persona fields expand without case sensitivity and preserve literal characters',()=>{
  const fields={char:'Mira',user:'$&',persona:'reader',description:'the keeper',personality:'quiet',
    scenario:'the quay',mesExamples:'{{CHAR}} waves',mesExamplesRaw:'<START> raw'};
  const raw='{{Char}}|{{USER}}|{{persona}}|{{DESCRIPTION}}|{{personality}}|{{Scenario}}|{{mEsExAmPlEs}}|{{mesExamplesRaw}}';
  assert.equal(expand(raw,{fields}).text,'Mira|$&|reader|the keeper|quiet|the quay|Mira waves|<START> raw');
  assert.equal(expand('a \n {{trim}} \t\n b{{// note}}{{newline}}c').text,'ab\nc');
});
test('seeded random and pick handle nested choices reproducibly',()=>{
  const input='{{random::{{char}}::b::c}}/{{pick::x::y::z}}', options={seed:'page',fields:{char:'A'}};
  const first=expand(input,options);
  assert.match(first.text,/^[Abc]\/[xyz]$/);assert.equal(first.limited,false);
  assert.equal(expand(input,options).text,first.text);
  assert.ok(new Set(Array.from({length:24},(_,seed)=>expand(input,{...options,seed}).text)).size>1);
});
test('local and global assignments are private to one expansion',()=>{
  const variables=Object.freeze({hp:10}), globals=Object.freeze({hp:99});
  const input='{{GetVar::hp}}/{{setVar::hp::3}}{{addVar::hp::4}}{{getVar::hp}}/'+
    '{{setGlobalVar::hp::20}}{{addGlobalVar::hp::-2}}{{getGlobalVar::hp}}/{{getVar::hp}}';
  assert.equal(expand(input,{variables,globals}).text,'10/7/18/7');
  assert.equal(expand('{{getvar::hp}}{{getglobalvar::hp}}').text,'');
  assert.equal(expand('{{setvar::__proto__::value}}{{getvar::__proto__}}').text,'value');
});
test('time, date and weekday use the injected instant, locale and time zone',()=>{
  const now=Date.UTC(2025,0,6,4,5), text='{{time}} · {{date}} · {{weekday}}';
  assert.equal(expand(text,{now,locale:'en-US',timeZone:'UTC'}).text,'04:05 · January 6, 2025 · Monday');
  assert.equal(expand('{{weekday}}',{now,locale:'en-US',timeZone:'America/Los_Angeles'}).text,'Sunday');
});
test('recursive references, deep nesting and oversized expansion stay bounded',()=>{
  const loop=expand('{{description}}',{fields:{description:'{{description}}'},maxRounds:3});
  assert.equal(loop.limited,true);assert.equal(loop.text,'{{description}}');
  const nested='{{pick::'.repeat(2000)+'x'+'}}'.repeat(2000);
  const deep=expand(nested,{maxDepth:4,maxOutput:128});
  assert.equal(deep.limited,true);assert.ok(deep.text.length<=128);assert.ok(lint(nested).some(d=>d.code==='limit'));
  const size=expand('{{char}}'.repeat(1000),{fields:{char:'x'.repeat(2000)},maxOutput:100});
  assert.equal(size.text,'x'.repeat(100));assert.equal(size.limited,true);
});
test('only passive markup and local raster images survive sanitization',()=>{
  const source='<script>unused()</script><iframe>frame text</iframe><object>object text</object><embed><frame>'+
    '<base href="/"><link href="/"><meta><applet>x</applet><form>x</form><noscript>x</noscript>'+
    '<a href="javascript:void(0)" onclick="unused()">Link</a><img src="https://example.invalid/p.png" onerror="unused()">'+
    '<svg viewBox="0 0 10 10"><script>x</script><foreignObject>foreign</foreignObject><circle r="4"/></svg>';
  const clean=sanitize(source);
  assert.doesNotMatch(clean,/<(?:script|iframe|object|embed|frame|base|link|meta|applet|form|noscript|foreignObject)\b|on\w+=|javascript:|https?:|frame text|object text/i);
  assert.match(clean,/<a>Link<\/a>/);assert.match(clean,/<circle r="4">/);
  for (const src of ['vbscript:foo','data:text/html,hello','/tracking','//remote/image','data:image/svg+xml;base64,AAAA']) {
    assert.equal(sanitize('<img src="'+src+'">'),'<img>');
  }
});
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
test('safe CSS layout survives removal of imports, fetches and dynamic properties',()=>{
  const clean=sanitize('<style>@import "https://example.invalid/a";.status{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));'+
    'background:url(https://example.invalid/p.png);color:#abc;behavior:url(a);-moz-binding:url(b);width:expression(x);box-shadow:0 1px 3px #123}'+
    '@media (max-width:500px){.status{display:flex}}</style>'+
    '<div class="status" style="display:flex;background:linear-gradient(90deg, #abc, #fed);border-radius:8px;padding:1rem;'+
    'background-image:url(//example.invalid/p.png)">panel</div>');
  assert.doesNotMatch(clean,/@import|url\s*\(|example.invalid|expression|-moz-binding|behavior:/i);
  for (const safe of ['<style>', 'display:grid','repeat(2,minmax(0,1fr))','color:#abc','box-shadow:0 1px 3px #123',
    '@media (max-width:500px)','display:flex','linear-gradient(','border-radius:8px','padding:1rem']) assert.ok(clean.includes(safe),safe);
  assert.ok(sanitize('<img src="'+pixel+'">').includes(pixel));
  assert.ok(sanitize('<div style="background-image:url('+pixel+')">x</div>').includes('url('+pixel+')'));
});
test('mixed Markdown, fenced examples, disclosure panels and tables retain their structure',()=>{
  const clean=sanitize('# Status\n<details open><summary>**Gear**</summary><table><thead><tr><th>HP</th></tr></thead>'+
    '<tbody><tr><td><progress value="2" max="3"></progress></td></tr></tbody></table></details>\n> *Ready*\n'+
    '\n---\nInline `<b>code</b>`\n```html\n<b>example</b>\n```');
  for (const part of ['<h1>Status</h1>','<details open>','<summary><strong>Gear</strong></summary>','<table><thead>',
    '<tbody><tr><td><progress value="2" max="3">','<blockquote><em>Ready</em></blockquote>','<hr>',
    '<code>&lt;b&gt;code&lt;/b&gt;</code>','<pre><code>&lt;b&gt;example&lt;/b&gt;']) assert.ok(clean.includes(part),part);
  const doc=srcdoc('<div>ok</div>');
  assert.ok(doc.includes("default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none'; connect-src 'none'"));
  assert.match(doc,/<body><div>ok<\/div><\/body>/);
});
vm.runInContext(readFileSync(new URL('../js/formats.js',import.meta.url),'utf8'),env);
const builder=env.TAStatusBuilder;
const engine=env.TAFormats.createRegexEngine(key=>key);
function trial(compiled,sample=compiled.greetingBlock) {
  const {findRegex,replaceString}=compiled.regexScript;
  return engine.regexTrial(findRegex,sample,replaceString);
}

test('all twelve scenario and theme combinations round-trip through the Tavern engine and passive HTML whitelist',()=>{
  for (const name of ['romance','rpg','mystery']) for (const theme of ['starlight','parchment','terminal','minimal']) {
    const spec=builder.createPreset(name);spec.theme=theme;
    const compiled=builder.compileStatusBar(spec);
    assert.deepEqual(compiled,builder.compileStatusBar(spec));
    assert.ok(compiled.promptRule.endsWith(compiled.greetingBlock));
    const result=trial(compiled);
    assert.equal(result.ok,true,result.error);
    assert.equal(result.matches.length,1);assert.equal(result.matches[0].index,0);
    assert.equal(result.matches[0].text,compiled.greetingBlock);
    assert.equal(result.replaced,compiled.sampleRendered);
    assert.equal(sanitize(result.replaced),result.replaced,'sanitizer must retain every tag, attribute and CSS declaration');
    assert.match(result.replaced,/<style>/);assert.match(result.replaced,/<details><summary>/);
    assert.ok(result.replaced.includes('class="qv-status qv-status-'+theme+'"'));
    const script=env.TAFormats.regexToExport([{...compiled.regexScript,id:0}])[0];
    assert.deepEqual(JSON.parse(JSON.stringify(script)),{id:0,scriptName:spec.title,findRegex:compiled.regexScript.findRegex,
      replaceString:compiled.regexScript.replaceString,trimStrings:[],placement:[2],disabled:false,markdownOnly:true,
      promptOnly:false,runOnEdit:true,substituteRegex:0,minDepth:null,maxDepth:null});
    for (const f of spec.fields) {
      assert.ok(result.replaced.includes('<code>'+f.label+'</code>'));
      if (f.type==='meter') {
        assert.ok(result.replaced.includes('<progress value="'+f.value+'" max="'+f.max+'"'));
        assert.ok(result.replaced.includes('>'+f.value+'/'+f.max+'</span>'));
      } else assert.ok(result.replaced.includes('<code>'+f.value+'</code>'));
    }
    const twice=trial(compiled,'before\n'+compiled.greetingBlock.replaceAll('\n','\r\n')+'\nafter\n'+compiled.greetingBlock);
    assert.equal(twice.matches.length,2);
    assert.equal(twice.replaced,'before\n'+compiled.sampleRendered+'\nafter\n'+compiled.sampleRendered);
  }
});
test('library and model text stay literal across HTML, regex, replacement and macro syntax',()=>{
  const hostile='<script>alert(1)</script> " onclick="x" $1 $& $$ .*+?()[] /\\ '+
    'url(https://example.invalid/x.png)';
  const spec={title:'$1 $& $$ {{match}} <&">',tagName:'<123>!',theme:'url(https://example.invalid/x.png)',
    fields:[{type:'text',label:'$1 $& $$ .*+?()[] /\\',value:hostile},{type:'note',label:'注',value:'{{char}} **literal** &lt;'}]};
  const compiled=builder.compileStatusBar(spec), r=trial(compiled), safe=sanitize(r.replaced);
  assert.equal(r.ok,true,r.error);assert.equal(r.matches.length,1);
  assert.ok(compiled.greetingBlock.startsWith('<status>\n'));assert.equal(r.replaced,compiled.sampleRendered);
  assert.doesNotMatch(safe,/<script\b|<[^>]+\sonclick=|<(?:link|img|iframe)\b/i);
  const css=safe.match(/<style>(.*?)<\/style>/s)[1];assert.doesNotMatch(css,/url\s*\(|@import|https?:/i);
  for (const literal of ['&lt;script&gt;alert(1)&lt;/script&gt;','&quot; onclick=&quot;x&quot;', '$1 $&amp; $$',
    '.*+?()[] /\\','url(https://example.invalid/x.png)','{{char}} **literal** &amp;lt;','{{match}}']) assert.ok(safe.includes(literal),literal);
  assert.ok(!compiled.regexScript.replaceString.includes('{{match}}'));
  for (const literal of ['<script>alert(1)</script>','" onclick="x"','$1 $& $$','.*+?()[]','url(https://example.invalid/x.png)']) {
    const each=builder.compileStatusBar({...spec,title:literal,fields:[{type:'fold',label:literal,value:literal}]});
    const result=trial(each);
    assert.equal(result.matches.length,1);assert.equal(result.replaced,each.sampleRendered);
    const encoded=literal.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const textNode='<code>'+encoded+'</code>';
    assert.ok(sanitize(result.replaced).includes('<h3>'+textNode+'</h3><details><summary>'+textNode+'</summary>'+textNode+'</details>'));
  }
  assert.equal(trial(compiled,compiled.greetingBlock.replace('&lt;script&gt;','<b>')).matches.length,0);
  const live=trial(compiled,compiled.greetingBlock.replace('&#123;&#123;char&#125;&#125;',()=>'A new value: $1 $$'));
  assert.ok(sanitize(live.replaced).includes('A new value: $1 $$'));
  for (const tag of ['x','script','<IFRAME>','textarea','00#','中文']) assert.equal(builder.normalizeTagName(tag),'status');
  assert.equal(builder.normalizeTagName(' 23!My_Tag-2 '),'my_tag-2');
  assert.match(builder.normalizeTagName('abc'.repeat(14)),/^[a-z][a-z0-9_-]{1,23}$/);
});
test('meter numerators and denominators are independent, with a configured fallback and signed lower bounds',()=>{
  const compiled=builder.compileStatusBar({title:'Gauge',tagName:'gauge-log',theme:'terminal',
    fields:[{type:'meter',label:'Charge',min:-25,max:125,value:-5.5}]});
  for (const [wire,value,max] of [['-5.5/125','-5.5','125'],['30.25/75.5','30.25','75.5'],['0','0','125']]) {
    const changed=trial(compiled,compiled.greetingBlock.replace('-5.5/125',wire));
    assert.equal(changed.matches.length,1);
    assert.ok(changed.replaced.includes('<meter min="-25" max="'+max+'" value="'+value+'"'));
    assert.ok(changed.replaced.includes('<progress aria-label="Charge">'+value+'/'+max+'</progress>'));
    assert.ok(changed.replaced.includes('>'+value+'/'+max+'</span>'));
    assert.ok(changed.replaced.includes('('+value+' - -25) / ('+max+' - -25)'));
    assert.equal(sanitize(changed.replaced),changed.replaced);
  }
  for (const max of [0,-10]) {
    const signed=builder.compileStatusBar({title:'Debt',tagName:'balance',theme:'parchment',
      fields:[{type:'meter',label:'Balance',value:-20,min:-40,max}]});
    assert.ok(signed.greetingBlock.includes('Balance [-40..'+max+']: -20/'+max));
    const result=trial(signed,signed.greetingBlock.replace('-20/'+max,'-30'));
    assert.equal(result.matches.length,1);assert.equal(sanitize(result.replaced),result.replaced);
    assert.ok(result.replaced.includes('<meter min="-40" max="'+max+'" value="-30"'));
  }
  const fields=Array.from({length:20},(_,i)=>({type:'meter',label:'Field '+i,value:i+1,min:0,max:100}));
  const many=builder.compileStatusBar({title:'Many',tagName:'meters',theme:'minimal',fields});
  assert.equal(trial(many).replaced,many.sampleRendered);
  assert.equal((many.sampleRendered.match(/<progress /g)||[]).length,16);
  assert.ok(many.sampleRendered.includes('<progress value="16" max="100"'));
  assert.ok(!many.greetingBlock.includes('Field 16 ['));
  const normalized=builder.compileStatusBar({title:'',tagName:'',theme:'minimal',
    fields:[{type:'meter',label:'One',min:4,max:2,value:150},{type:'meter',label:'Two',value:'3/8'}]});
  assert.match(normalized.greetingBlock,/One \[4\.\.5\]: 5\/5/);
  assert.match(normalized.greetingBlock,/Two \[0\.\.8\]: 3\/8/);
});
test('long unfinished lines and repeated incomplete blocks finish within the worker time budget',()=>{
  const compiled=builder.compileStatusBar(builder.createPreset('mystery'));
  const incomplete=compiled.greetingBlock.slice(0,-'</status>'.length);
  const samples=[incomplete.repeat(1800),incomplete.replace(/窗棂上有半枚墨印。/,'x'.repeat(220000))];
  const start=performance.now();
  for (const input of samples) {
    const result=trial(compiled,input);
    assert.ok(result.ok);assert.equal(result.matches.length,0);assert.equal(result.replaced,input);
  }
  const elapsed=performance.now()-start;
  assert.ok(elapsed<1000,'unfinished input took '+elapsed+' ms');
  console.log('Status builder unmatched trials: '+samples.map(s=>s.length).join(' / ')+' characters, '+elapsed.toFixed(1)+' ms');
});
console.log(count+' authoring preview checks passed');
