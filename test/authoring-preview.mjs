import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const env=vm.createContext({});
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
console.log(count+' authoring preview checks passed');
