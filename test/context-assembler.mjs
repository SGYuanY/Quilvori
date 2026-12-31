import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone});
for(const name of ['prompt-presets','story-rules','story-turn','formats','store','personas','text-analysis','context-tools','context-assembler']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name+'.js'});
}
const {assemble,toModelMessages}=env.TAContextAssembler;
const plain=data=>JSON.parse(JSON.stringify(data));
const text=result=>Array.from(result.blocks.filter(b=>b.included),b=>b.text);
const entry=(id,position,content,more={})=>({id,position,content,comment:'Entry '+id,constant:true,...more});
const book=(...entries)=>({id:0,name:'Harbor',entries});
function freeze(value){
  if(value && typeof value==='object'){
    for(const child of Object.values(value))freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('an empty library needs no model, produces six zero shares and never mutates its inputs',()=>{
  const input=freeze({card:null,book:null,persona:null,preset:null,dialogue:' \n '});
  const a=assemble(input);
  assert.deepEqual(text(a),[]);assert.deepEqual(plain(toModelMessages(a)),[]);
  assert.equal(a.contextWindow,8192);assert.equal(a.utilization,0);assert.equal(a.overLimit,false);
  assert.equal(a.totalChars,0);assert.equal(a.totalTokens,0);assert.equal(a.simulation.selected.length,0);
  assert.deepEqual(Object.keys(a.byCategory),['preset','card','persona','worldConstant','worldTriggered','dialogue']);
  assert.ok(Object.values(a.byCategory).every(s=>s.share===0));
});
test('switching the curve changes expanded block costs, shares, budget selection and context warnings together',()=>{
  const lore='星港航路 night, Ω! 🙂\n'.repeat(8);
  const input=freeze({card:{description:'港湾'.repeat(10)},book:book(entry(0,'after_char',lore)),
    dialogue:'Reader sees the quay.',budget:95,contextWindow:125});
  assert.deepEqual(plain(assemble({...input,tokenProfile:'balanced'})),plain(assemble(input)));
  for(const [profile,sizes,used] of [['balanced',[28,93,6],94],['claude',[25,91,7],91],['deepseek',[15,71,7],72]]){
    const a=assemble({...input,tokenProfile:profile}),sum=sizes.reduce((x,y)=>x+y);
    assert.deepEqual(Array.from(a.blocks,b=>b.tokens),sizes);
    assert.equal(a.totalTokens,sum);assert.equal(a.totalChars,177);
    assert.equal(a.byCategory.worldConstant.tokens,sizes[1]);assert.equal(a.byCategory.worldConstant.share,sizes[1]/sum);
    assert.equal(a.simulation.budgetUsed,used);assert.equal(a.utilization,sum/125);assert.equal(a.overLimit,sum>125);
    const limited=assemble({...input,tokenProfile:profile,budget:80});
    assert.equal(limited.simulation.selected.length,used<80?1:0);
    assert.equal(toModelMessages(limited).some(m=>m.content.includes(lore)),used<80);
  }
});

test('native preset order, world slots, example turns, note and post-history blocks keep their chronological order',()=>{
  const preset=env.TAPromptPresets.presetFromImport({prompts:[
    {identifier:0,name:'Second',content:'P2'},{identifier:'first',name:'First',role:'system',content:'P1'},
    {identifier:'off',name:'Off',content:'Not used'},{identifier:'note',name:'Note',atelier_kind:'author_note',content:'AN'},
    {identifier:'jailbreak',name:'Unrelated display name',content:'TAIL'},{identifier:'marker',marker:true},
  ],prompt_order:[{character_id:100001,order:[{identifier:'first'},{identifier:'0'},{identifier:'off',enabled:false},
    {identifier:'note'},{identifier:'jailbreak'}]}]});
  const input=freeze({card:{id:0,name:'Mara',system_prompt:'SYSTEM',description:'DESC',personality:'TRAIT',scenario:'SCENE',
      mes_example:'<START>\n{{user}}: Hi\n{{char}}: Hello\nagain',post_history_instructions:'CARD END'},
    persona:{id:0,name:'Jo',description:'PERSONA',position:0},preset,
    book:book(entry(0,'before_char','FIRST'),entry(1,'after_char','AFTER'),entry(2,'before_em','EM1'),entry(3,'after_em','EM2'),
      entry(4,'before_an','AN1'),entry(5,'after_an','AN2')),messages:[{role:'user',name:'Jo',content:'History'}]});
  const a=assemble(input);
  assert.deepEqual(text(a),['P1','P2','FIRST','PERSONA','SYSTEM','DESC','TRAIT','SCENE','AFTER','EM1','Hi','Hello\nagain','EM2','AN1','AN','AN2','History','CARD END','TAIL']);
  assert.deepEqual(Array.from(a.blocks.filter(b=>b.slot==='examples'),b=>b.role),['user','assistant']);
  assert.equal(a.blocks.find(b=>b.text==='FIRST').source.itemId,0);
  // An unaccepted import uses the native string key. Once the editor assigns a
  // library ID, the source link follows that ID even when it is numeric zero.
  assert.equal(a.blocks.find(b=>b.text==='P2').source.itemId,'0');
  const accepted=structuredClone(input);
  accepted.preset.blocks.find(block=>block.stIdentifier===0).id=0;
  const local=assemble(freeze(accepted));
  assert.equal(local.blocks.find(b=>b.text==='P2').source.itemId,0);
  assert.deepEqual(text(local),text(a));
  assert.equal(a.blocks.find(b=>b.text==='DESC').source.id,0);
  assert.equal(new Set(a.blocks.map(b=>b.id)).size,a.blocks.length);
});

test('persona positions surround the card and author note, and native 4 and preview 9 inject at message depth',()=>{
  const base={card:{name:'A',description:'Card'},preset:{blocks:[{kind:'author_note',content:'Note'}]},
    messages:[{role:'assistant',content:'m1\ncontinued'},{role:'user',content:'m2'}]};
  for(const [position,expected] of [[0,['P','Card','Note','m1\ncontinued','m2']],[1,['Card','P','Note','m1\ncontinued','m2']],
    [2,['Card','P','Note','m1\ncontinued','m2']],[3,['Card','Note','P','m1\ncontinued','m2']],
    [4,['Card','Note','m1\ncontinued','P','m2']],[9,['Card','Note','m1\ncontinued','P','m2']]]){
    const a=assemble({...base,persona:{id:0,description:'P',position,role:2,depth:1}});
    assert.deepEqual(text(a),expected);
    assert.equal(a.blocks.find(b=>b.text==='P').role,[4,9].includes(position)?'assistant':'system');
  }
});

test('at-depth insertions honor actual turn boundaries, endpoint depths and native roles without moving the history',()=>{
  const a=assemble({book:book(entry(0,'at_depth','Older',{depth:50}),
    entry(1,'at_depth','Before last',{depth:1,stSettings:{role:1}}),entry(2,'at_depth','After last',{depth:0,stSettings:{role:2}})),
    preset:{blocks:[{name:'Depth',role:'assistant',content:'Absolute',stSettings:{injection_position:1,injection_depth:2}}]},
    persona:{description:'P',position:9,depth:0,role:1},messages:[{role:'system',content:'Turn 1'},{role:'user',content:'Turn 2'},
      {role:'assistant',content:'Turn 3\nnot a fourth turn'}]});
  assert.deepEqual(text(a),['Older','Turn 1','Absolute','Turn 2','Before last','Turn 3\nnot a fourth turn','After last','P']);
  assert.deepEqual(Array.from(a.blocks.filter(b=>b.slot==='at_depth'),b=>[b.depth,b.role]),[[50,'system'],[2,'assistant'],[1,'user'],[0,'assistant'],[0,'user']]);
});

test('the world editor and assembler produce identical budget, hits, skipped reasons and runtime hints',()=>{
  const source=book(entry(0,'before_char','The signal is lit.',{constant:false,keys:['quay']}),
    entry(1,'after_char','Open the gate.',{constant:false,keys:['signal']}),
    entry(2,'after_em','Conditional.',{constant:false,keys:['/quay/i']}),
    entry(3,'before_an','Too long. '.repeat(100),{order:1}));
  const dialogue='quay\n\nLeave now.';
  for(const options of [{budget:36,scanDepth:2,recursion:true},{budget:0,scanDepth:2,recursion:true},
    {budget:1024,scanDepth:1,recursion:false}]){
    const actual=assemble(freeze({book:source,dialogue,...options})).simulation;
    const direct=env.TAContext.simulate(source,dialogue,options);
    for(const key of ['selected','skipped','verifyInST','budgetUsed','limit'])assert.deepEqual(plain(actual[key]),plain(direct[key]));
  }
  const constrained=assemble({book:source,dialogue,budget:36,scanDepth:2,recursion:true});
  assert.deepEqual(Array.from(constrained.simulation.selected,hit=>hit.entry.id),[0]);
  assert.ok(constrained.simulation.skipped.some(hit=>hit.entry.id===3 && hit.reason==='超出预算'));
  const a=assemble({book:source,dialogue,budget:1024,scanDepth:2,recursion:true});
  assert.deepEqual(Array.from(a.simulation.selected.find(hit=>hit.entry.id===1).parents),[0]);
  assert.ok(a.simulation.verifyInST.some(hit=>hit.entry.id===2));
});

test('scan depth counts structured messages and greetings, including all their lines',()=>{
  const card={name:'Mira',first_mes:'Pier at dawn.\nWaves roll in.'};
  const source=book(...['Pier','Waves','Earlier'].map((key,id)=>
    entry(id,'before_char',key,{keys:[key],constant:false})));
  const messages=[{role:'user',content:'Earlier'},{role:'assistant',content:card.first_mes}];
  const selected=input=>Array.from(assemble({card,book:source,scanDepth:1,...input}).simulation.selected,
    hit=>[hit.entry.id,Array.from(hit.lines)]);
  assert.deepEqual(selected({messages}),[[0,[2]],[1,[2]]]);
  assert.deepEqual(selected({greetingIndex:0}),[[0,[1]],[1,[1]]]);
  assert.deepEqual(selected({dialogue:card.first_mes}),[[1,[2]]]);
  assert.deepEqual(selected({messages,scanDepth:0}),[]);
});

test('captured story choices gate the same entry as the world editor and preserve multiline history depth',()=>{
  const gate={version:1,id:'letter',speaker:'Mara',reveal:'Read it',alternative:'Burn it'};
  const source=book(entry(0,'after_char','A letter',{stExtensions:{quilvori_story:gate}}),
    entry(1,'at_depth','Deep',{depth:2}));
  const turns=[{mes:'First line\ncontinues'},{mes:gate.reveal,is_user:true,extra:{quilvori_story_event:env.TAStoryRules.marker(gate,'reveal',gate.reveal)}}];
  const dialogue=turns.map(row=>row.mes).join('\n'),storyScene=env.TAStoryTurn.captureScene({messages:turns,speaker:gate.speaker});
  const a=assemble(freeze({book:source,dialogue,storyScene}));
  assert.deepEqual(text(a),['A letter','Deep','First line\ncontinues','Read it']);
  const without=assemble({book:source,dialogue});
  assert.ok(without.simulation.verifyInST.some(row=>row.entry.id===0 && row.reasons.includes('storyTurn.noEvents')));
  assert.ok(!text(without).includes('A letter'));
});

test('outlets expand in place per use, keep simulator order and contribute no unused or duplicate standalone tokens',()=>{
  const input=freeze({card:{id:0,name:'$&',description:'{{char}}: {{outlet:: news }} / {{outlet::news}}'},
    persona:{name:'Player'},book:book(entry(0,'outlet','{{user}} reports',{outletName:'news',order:50}),
      entry(1,'outlet','First',{outletName:'news',order:100}),entry(2,'outlet','Never sent',{outletName:'unused'})),
    messages:[{role:'user',content:'{{outlet::missing}}'}]});
  const a=assemble(input),rendered='$&: Player reports\nFirst / Player reports\nFirst';
  assert.deepEqual(text(a),[rendered]);assert.equal(a.blocks[1].included,false);assert.ok(a.blocks[1].omittedReason);
  assert.deepEqual(Array.from(a.blocks[0].outletRefs),['news']);
  const news=a.outlets.find(o=>o.name==='news');assert.deepEqual(Array.from(news.entries,row=>row.id),[0,1]);
  assert.deepEqual(Array.from(news.references),[a.blocks[0].id]);
  assert.deepEqual(Array.from(a.outlets.find(o=>o.name==='unused').references),[]);
  assert.equal(a.totalTokens,env.TAContext.estimate(rendered).tokens);assert.equal(a.byCategory.card.tokens,a.totalTokens);
  assert.equal(a.byCategory.worldConstant.tokens,0);assert.ok(a.simulation.budgetUsed>0);
  assert.deepEqual(plain(toModelMessages(a)),[{role:'system',content:rendered}]);
});

test('plain transcripts, selected greetings and authored macros produce deterministic, independent model messages',()=>{
  const card={name:'Reed',first_mes:'Hi {{user}}',alternate_greetings:['Two lines\n{{char}} arrives.']};
  const a=assemble(freeze({card,greetingIndex:1}));
  assert.deepEqual(plain(toModelMessages(a)),[{role:'assistant',content:'Two lines\nReed arrives.'}]);
  const dialogue='\n{{user}}: Hi\n\nReed：Welcome\nUnlabelled line\nsystem: Set sail';
  assert.deepEqual(plain(toModelMessages(assemble({card,greetingIndex:1,dialogue}))),[
    {role:'user',content:'Hi'},{role:'assistant',content:'Welcome'},{role:'user',content:'Unlabelled line'},{role:'system',content:'Set sail'}]);
  assert.deepEqual(plain(toModelMessages(assemble({card,greetingIndex:0,messages:[]}))),[]);
  assert.deepEqual(plain(toModelMessages(assemble({dialogue:'{{char}} meets {{user}}.'}))),[{role:'user',content:'Character meets User.'}]);
});

test('comments are inert in both blocks and outlets; literal names, trim and known triggers expand once',()=>{
  const hidden='{{// {{user}} {{char}} {{trim}} {{outlet::secret}} {{// {{outlet::other}}}} }}';
  const description='🌘 '+hidden+' {{UsEr}} \r\n {{TRIM}} \t{{CHAR}} {{OUTLET:: news }} {{outlet::news}}';
  const a=assemble(freeze({trigger:'continue',card:{id:0,name:'$&',description},persona:{id:0,name:'$1'},
    book:book(entry(0,'outlet','{{user}}'+hidden+' {{lastGenerationType}} {{outlet::nested}}',{outletName:'news'}),
      entry(1,'outlet','secret',{outletName:'secret'}),entry(2,'outlet','{{char}} {{trim}}\n!',{outletName:'nested'})),
    messages:[{role:'user',content:hidden}]}));
  assert.deepEqual(text(a),['🌘  $1$& $1 continue $&! $1 continue $&!']);
  assert.deepEqual(plain(a.blocks[0].outletRefs),['news']);
  assert.deepEqual(plain(a.outlets.find(o=>o.name==='secret').references),[]);
  const outlet=a.outlets.find(o=>o.name==='news');
  assert.deepEqual(plain(outlet.references),[a.blocks[0].id]);
  assert.deepEqual(plain(outlet.entries[0].outletRefs),['nested']);
  assert.deepEqual(plain(a.outlets.find(o=>o.name==='nested').references),[a.blocks[0].id]);
  assert.equal(a.blocks[1].included,false);assert.deepEqual(plain(a.uncertainties),[]);
});

test('multiline comments cannot create a speaker or register a hidden reference',()=>{
  const transcript='{{char}}: head{{// note\r\n{{user}}: {{outlet::hidden}}\r\n}}tail\r\n{{user}}: real';
  for(const input of [{dialogue:transcript},{card:{mes_example:transcript}}]){
    const result=assemble({...input,book:book(entry(0,'outlet','private',{outletName:'hidden'}))});
    assert.deepEqual(plain(toModelMessages(result)),[{role:'assistant',content:'headtail'},{role:'user',content:'real'}]);
    assert.deepEqual(plain(result.outlets[0].references),[]);
  }
});

test('closing JSON braces are literal and only real unclosed expressions flag the block',()=>{
  const json='Return JSON: {"state":{"hp":10}}';
  for(const [description,expected] of [[json,json],[json+' for {{user}}',json+' for User'],['{user}}','{user}}']]){
    const result=assemble({card:{description}});
    assert.deepEqual(text(result),[expected]);
    assert.deepEqual(plain(result.blocks[0].uncertainties),[]);
    assert.deepEqual(plain(result.uncertainties),[]);
  }
  for(const open of ['{{user','<% getvar("hp")']){
    const description=json+' '+open,result=assemble({card:{description}});
    assert.deepEqual(text(result),[description]);
    assert.deepEqual(plain(result.blocks[0].uncertainties),[{start:json.length+1,end:description.length,reason:'incomplete'}]);
  }
});

test('dynamic, incomplete, missing-context and bounded input stay literal with source offsets',()=>{
  const parts=['{{random::{{user}}::b}}','{{pick::a::b}}','{{getvar::hp}}','{{setvar::hp::{{char}}}}',
    '{{roll::1d6}}','{{time}}','<% neverRun("{{user}}") %>','{{outlet::<%= getvar("key") %>}}',
    '{{lastGenerationType}}','{{bad::{{user}}'];
  const prefix='🌕\r\n{{char}} ',source=prefix+parts.join(' ');
  const a=assemble({card:{name:'M',description:source}});
  assert.equal(a.blocks[0].text,'🌕\r\nM '+parts.join(' '));
  assert.deepEqual(Array.from(a.blocks[0].uncertainties,i=>source.slice(i.start,i.end)),parts);
  assert.deepEqual(Array.from(a.uncertainties,i=>i.reason),[...Array(8).fill('dynamic'),'missing-context','incomplete']);
  assert.ok(a.uncertainties.every(i=>i.blockId===a.blocks[0].id));
  for(const description of ['{{user}}'+'x'.repeat(256*1024),'{{user}}'.repeat(8001),'{{'.repeat(30)+'x'+'}}'.repeat(30)]){
    const result=assemble({card:{description}});
    assert.equal(result.blocks[0].text,description);
    assert.deepEqual(plain(result.blocks[0].uncertainties),[{start:0,end:description.length,reason:'limited'}]);
  }
  const cyclic=assemble({card:{description:'{{outlet::cycle}}'},book:book(
    entry('A','outlet','{{outlet::cycle}} {{getvar::a}}',{outletName:'cycle'}))});
  assert.deepEqual(text(cyclic),['{{outlet::cycle}} {{getvar::a}}']);
  assert.equal(cyclic.outlets[0].entries[0].uncertainties.length,2);
  assert.equal(cyclic.uncertainties[0].reason,'dynamic');
});

test('estimates sum per category, flag only an exceeded window and merge only neighbouring system messages',()=>{
  const input=freeze({card:{id:0,name:'C',description:'X',personality:'Y'},
    messages:[{role:'user',content:'One'},{role:'user',content:'Two'},{role:'assistant',content:'🙂'},{role:'system',content:'Last'}]});
  const a=assemble({...input,contextWindow:1});
  const summed=Object.values(a.byCategory).reduce((sum,row)=>sum+row.tokens,0);
  assert.equal(a.totalTokens,summed);assert.equal(a.totalChars,13);
  assert.equal(a.byCategory.card.share,a.byCategory.card.tokens/summed);
  assert.equal(a.utilization,a.totalTokens);assert.ok(a.overLimit);
  assert.equal(assemble({...input,contextWindow:a.totalTokens}).overLimit,false);
  const before=JSON.stringify(a),messages=toModelMessages(a);
  assert.deepEqual(plain(messages),[{role:'system',content:'X\n\nY'},{role:'user',content:'One'},{role:'user',content:'Two'},
    {role:'assistant',content:'🙂'},{role:'system',content:'Last'}]);
  messages[0].content='Edited copy';assert.equal(JSON.stringify(a),before);
  assert.equal(toModelMessages({blocks:[{included:true,role:'invalid',text:'Literal'}]})[0].role,'system');
});
