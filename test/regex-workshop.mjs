import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const env=vm.createContext({structuredClone,TextEncoder});
for (const file of ['formats','store','work-backup','text-analysis','authoring-preview','ai-tasks'])
  vm.runInContext(fs.readFileSync(new URL('../js/'+file+'.js',import.meta.url),'utf8'),env,{filename:file});
const {TARegexWorkshop:w,TAStatusBuilder:builder,TAStatusPreview:preview,TAFormats:formats}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const runner={run:async(pattern,samples,replacement)=>samples.map(sample=>formats.regexTrial(pattern,sample,replacement))};

test('each skin and layout survives the passive renderer and the native replacement engine',()=>{
  const preset=builder.createPreset('mystery');
  for(const theme of ['aurora','phone','cyber','scroll','gothic','bento']){
    for(const [motion,ornament] of [['none','corner'],['shimmer','star'],['breathe','heart'],['none','feather']]){
      const compiled=builder.compileStatusBar({...preset,theme,motion,layout:'double',ornament,accentColor:'#12abEF'});
      const {findRegex,replaceString}=compiled.regexScript, rendered=formats.regexTrial(findRegex,compiled.greetingBlock,replaceString).replaced;
      assert.equal(rendered,compiled.sampleRendered);assert.equal(preview.sanitize(rendered),rendered,theme);
      assert.ok(rendered.includes('class="qv-status qv-status-'+theme+' qv-status-double'));
      assert.match(rendered,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
      assert.ok(rendered.includes('<span class="qv-ornament" aria-hidden="true">'+({corner:'❧',star:'✦',heart:'♥',feather:'🪶'}[ornament])+'</span>'));
      assert.match(rendered,/style="--accent:#12abEF"/);
      if(motion!=='none'){assert.ok(rendered.includes('@keyframes qv-'+motion));assert.ok(rendered.includes('@media (prefers-reduced-motion: reduce)'));}
    }
  }
  const original=builder.compileStatusBar(preset);
  assert.doesNotMatch(original.sampleRendered,/animation:|@keyframes|qv-status-double/);
  for(const color of ['#abc','#123456ab','#112233;background:red','#aabbcc\n'])
    assert.deepEqual(builder.compileStatusBar({...preset,layout:'single',ornament:'none',motion:'none',accentColor:color}),original);
});

test('keyframe steps use the same declaration whitelist and property-specific filters',()=>{
  const allowed='animation:shine 2s ease-in-out infinite;animation-name:shine;animation-duration:2s;animation-timing-function:steps(2);'+
    'animation-iteration-count:2;animation-direction:alternate;animation-delay:.5s;animation-fill-mode:both;'+
    'filter:drop-shadow(0 1px 2px rgb(0 0 0 / .2)) saturate(120%) brightness(.9);backdrop-filter:blur(0)';
  const clean=preview.sanitize('<style>@font-face{font-family:no;src:url(https://example.invalid/f)}@import "https://example.invalid/i";'+
    '@keyframes shine{from, 12.5%{opacity:.2;background:url(https://example.invalid/i)}101%{color:red}'+
    '.bad{display:none}to{filter:brightness(1)}}.ok{'+allowed+'}</style><div onclick="bad()">ok</div><script>bad()</script>');
  assert.ok(clean.includes('@keyframes shine{from, 12.5%{opacity:.2}to{filter:brightness(1)}}'));
  assert.ok(clean.includes('.ok{'+allowed+'}'));
  assert.doesNotMatch(clean,/101%|\.bad|@import|@font-face|https?:|onclick|bad\(\)|<script/i);
  for(const blocked of ['filter:blur(1px)','filter:brightness(1) url(local)','backdrop-filter:saturate(1)','filter:var(--hidden)',
    'filter:url(javascript:bad)','animation-timing-function:url(https://example.invalid)'])
    assert.equal(preview.sanitize('<p style="'+blocked+'">x</p>'),'<p>x</p>');
  assert.equal(preview.sanitize('<style>@keyframes bad name{to{opacity:1}}</style>'),'');
});

test('the guide presets match real examples, expected output and counterexamples',()=>{
  for(const key of Object.keys(w.scenes)){
    const scene=w.sceneExample(key,x=>x),trial=input=>formats.regexTrial(scene.findRegex,input,scene.replaceString);
    assert.equal(trial(scene.original).ok,true,key);assert.equal(trial(scene.original).replaced,scene.expected,key);
    assert.equal(trial(scene.unchanged).replaced,scene.unchanged,key);
    assert.equal(w.exampleForScript(scene,x=>x),scene.original);
  }
});

test('flag switches preserve literal whitespace, slashes, Unicode and sticky flags',()=>{
  for(const [input,flag,checked,expected] of [
    [' note ','g',true,'/ note /g'],['/^Notes: /gy','g',false,'/^Notes: /y'],['/é/uy','i',true,'/é/iuy'],
    ['a/b','s',true,'/a\\/b/s'],['/a\\/b/ig','m',true,'/a\\/b/gim'],['/[/]/u','i',true,'/[\\/]/iu'],
    ['a\nb','s',true,'/a\\nb/s'],['/bad/gg','i',true,'/bad/gg'],
  ])assert.equal(w.updateFlag(input,flag,checked),expected);
  assert.equal(formats.splitRegexInput('/a\\/b/gim').flags,'gim');
  const all=formats.regexTrial('/a/g','a'.repeat(12),'A',true);
  assert.equal(all.matches.length,8);assert.equal(all.ranges.length,12);assert.deepEqual(plain(all.ranges.at(-1)),[11,1]);
  assert.deepEqual(plain(formats.regexTrial('/^/gm','a\nb','',true).ranges),[[0,0],[2,0]]);
});

test('embedding preserves card metadata, native script identities and extension fields through export',()=>{
  const card={id:0,name:'Zero',stMetadata:{header:{customHeader:[0]},extra:{customExtra:false},opaque:'keep',
    extensions:{quilvori_story:{a:0},vendor:{nested:[0,false]},regex_scripts:[{id:'other',scriptName:'Other',extra:'keep'},
      {id:0,scriptName:'Old',customScript:{retain:true},findRegex:'x'}]}}};
  const original=structuredClone(card), script={id:'0',scriptName:'New',findRegex:'/new/g',replaceString:'ok'};
  const next=w.embedInCard(card,script), updated=next.stMetadata.extensions.regex_scripts;
  assert.deepEqual(card,original);assert.equal(next.stMetadata.opaque,'keep');
  assert.deepEqual(plain(next.stMetadata.header),card.stMetadata.header);assert.deepEqual(plain(next.stMetadata.extra),card.stMetadata.extra);
  assert.deepEqual(plain(updated[0]),card.stMetadata.extensions.regex_scripts[0]);
  assert.deepEqual(plain(updated[1]),{...original.stMetadata.extensions.regex_scripts[1],...script,id:0});
  const again=w.embedInCard(next,{...script,id:'different',replaceString:'second'});
  assert.equal(again.stMetadata.extensions.regex_scripts.length,2);assert.equal(again.stMetadata.extensions.regex_scripts[1].id,0);
  const imported=formats.cardToCharacter(formats.characterToCard(again));
  for(const key of ['vendor','quilvori_story','regex_scripts'])assert.deepEqual(plain(imported.stMetadata.extensions[key]),plain(again.stMetadata.extensions[key]));
  assert.throws(()=>w.embedInCard({stMetadata:{extensions:{regex_scripts:{vendor:'opaque'}}}},script));
  assert.equal(w.embedInCard({id:'0'},script).stMetadata.extensions.regex_scripts[0].id,'0');
});

test('sequence feeds each output to the next Worker and honors stop between steps',async()=>{
  const scripts=[{id:0,findRegex:'one',replaceString:'two'},{disabled:true,findRegex:'two',replaceString:'wrong'},
    {id:'last',findRegex:'/two/g',replaceString:'Three'},{id:'miss',findRegex:'absent',replaceString:'no'}];
  const steps=[];
  const output=await w.runChain(runner,scripts,'one two',(script,trial)=>steps.push([script.id,trial.matches.length]),()=>true);
  assert.equal(output,'Three Three');assert.deepEqual(steps,[[0,1],['last',2],['miss',0]]);
  let count=0;
  await assert.rejects(w.runChain(runner,scripts,'one',()=>{count++;},()=>count===0),/停止/);assert.equal(count,1);
});

test('AI revisions restrict the write set and compare actual trial results, including an invalid original',async()=>{
  const candidate=w.validateRevision({regex:{scriptName:'Ignored',findRegex:'/bell/g',replaceString:'ring'}}).regex;
  assert.deepEqual(plain(candidate),{findRegex:'/bell/g',replaceString:'ring'});
  for (const invalid of [{regex:{...candidate,id:0}},{regex:candidate,extra:1},{regex:{findRegex:'x'}},{}])
    assert.throws(()=>env.NIJANAI.validate('regex:revise',invalid));
  const compare=await w.compareRevision(runner,{findRegex:'bell',replaceString:'ring'},candidate,'bell bell');
  assert.deepEqual(plain(compare),{before:{ok:true,error:'',output:'ring bell'},after:'ring ring'});
  assert.equal((await w.compareRevision(runner,{findRegex:'('},candidate,'bell')).before.ok,false);
  await assert.rejects(w.compareRevision(runner,candidate,{...candidate,findRegex:'/[/g'},'bell'));
  const row={kind:'regexScripts',id:0,reason:'采用 AI 正则修改前',time:42,value:{id:0,scriptName:'Bell',...candidate}};
  assert.deepEqual(plain(env.TAWorkBackup.readSnapshot(row)).value,row.value);
});
