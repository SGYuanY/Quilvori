import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const env=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder});
for(const name of ['formats','store','library-actions','context-tools','entry-impact','pair-review','authoring-preview',
  'linked-review','writing-references','ai-tasks']){
  vm.runInContext(read('js/'+name+'.js'),env,{filename:name});
}
const {NIJANAI:ai,TAPairReview:pair,TALinkedReview:linked,TAEditorCopilot:copilot}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const original='值班员说：“西岸雾大，等潮水退去；再去旧码头（北门）”';
const straight='值班员说:"西岸雾大,等潮水退去;再去旧码头(北门)"';
const sourceQuote='值班员说...再去旧码头';
const address={target:'character',id:'0',field:'description'};
const ref=quote=>({...address,quote});
const advice=quote=>({title:'守夜安排',advice:'请说明出发时间。',sources:[ref(quote)]});
const op=quote=>({kind:'set',...address,value:'雾散后再出发。',sources:[ref(quote)]});
const report=(...suggestions)=>({summary:'核对港口日程',suggestions});
const related=quote=>({passage:1,source:'current',entryQuote:quote,quote,advice:'检查时间。'});
const finding=quote=>({source:0,excerpt:0,sourceQuote:quote,draftQuote:quote,field:'description',note:'检查时间。'});
const review=quote=>({items:[{severity:'warn',kind:'logic',title:'日程',place:'港区',entry:'时间',detail:'请确认。',
  evidence:[quote],sources:[ref(quote)]}]});

function fixture(description=original){
  const lib=env.TAStore.emptyLibrary();
  const card={id:0,name:'海遥',description,scenario:'海上响起汽笛',alternate_greetings:['潮水开始上涨','灯塔逐渐熄灭'],embeddedBookId:'0'};
  const book={id:0,name:'海港',description:'夜里关闭北门',entries:[{id:0,comment:'雾钟',content:description,keys:['旧码头']}]};
  lib.characters=[card];lib.worldBooks=[book];
  const input={...pair.manuscripts(card,book,null),language:'zh',instruction:'检查设定',intent:'revise'};
  const editor=copilot.build(lib,{page:'character',cardId:0,bookId:null,cardFields:['description'],bookRange:'none',
    mode:'auto',selectedIds:[]},{instruction:'缩短',language:'zh'},()=>500).input;
  const change=linked.source(book,book.entries[0],null);
  const selected=linked.passages(lib,change,['0']).filter(p=>p.field==='description');
  const passages=linked.request(change,selected,'zh');
  const writing={fields:{description,alternate_greetings:card.alternate_greetings},writingReferences:[{excerpts:[{text:description}]}]};
  return {lib,card,book,input,editor,change,selected,passages,writing};
}

test('creation and review prompts give the editor role, quote guidance and one-change-per-field rule',()=>{
  const {input,editor}=fixture();
  for(const task of ['create:status','create:character','create:world','pair-review','copilot:revise','linked-review']){
    const prompt=ai.prompt(task,task==='copilot:revise'?editor:input);
    assert.match(prompt,/叙翎集/);assert.match(prompt,/虚构/);assert.match(prompt,/互动角色卡/);assert.match(prompt,/创作编辑助手/);
    assert.ok(prompt.includes('聚焦本次编辑任务，按指定结构只输出一个 JSON 对象。'),task);
    assert.doesNotMatch(prompt,/不要输出与任务无关的说教、评判或出戏免责声明/);
    if(task==='pair-review' || task==='copilot:revise'){
      assert.match(prompt,/15.{1,5}60/);assert.match(prompt,/合并/);
      for(const key of ['advice','changes','addEntries','deleteEntries'])assert.ok(prompt.includes(key),key);
    }
  }
});

test('punctuation and ordered omissions work consistently across all five evidence validators',()=>{
  const f=fixture(),before=structuredClone(f.lib);
  for(const quote of [original,straight,sourceQuote,'值班员说…再去旧码头','值班员说……再去旧码头','值班员说...等潮水退去……再去旧码头']){
    assert.equal(ai.validate('pair-review',report(advice(quote)),f.input).suggestions.length,1);
    assert.equal(ai.validate('copilot:revise',report(op(quote)),f.editor).suggestions.length,1);
    const check=ai.validate('linked-review',{items:[related(quote)]},f.passages);
    assert.equal(check.items.length,1);assert.ok(original.includes(check.items[0].quote));
    const source=ai.validate('source-review',{findings:[finding(quote)]},f.writing).findings[0];
    assert.ok(original.includes(source.sourceQuote) && original.includes(source.draftQuote));
    const item=ai.validate('review',review(quote),f.input).items[0];
    assert.ok(original.includes(item.evidence[0]));assert.equal(item.sources[0].quote,item.evidence[0]);
  }
  assert.deepEqual(plain(f.lib),plain(before));
  for(const [body,quote] of [['她问：‘现在出发吗？’ 他回答：“等等！”', '她问:\'现在出发吗?\' 他回答:"等等!"'],
    ['北风    吹过\n  海岸','北风 吹过 海岸'],['西岸雾大 —— 暂缓出航','西岸雾大——暂缓出航']]){
    assert.equal(pair.validate(report(advice(quote)),fixture(body).input).suggestions.length,1);
  }
});

test('reversed, short, invented, overlapping and cross-field anchors cannot invent evidence',()=>{
  const f=fixture();
  for(const quote of ['值班员说...从未出现的码头','再去旧码头……值班员说','值...头','值班员...再去旧码头',
    '值班员…再去旧码头','再去旧码头…值班员说','值班员说…海上响起汽笛','值班员说…值班员说',
    '值班员说...头','值班员说...西岸雾大...雾大','值班员说...夜里关闭北门','值班员说...海上响起汽笛',
    '值班员说...值班员说','西岸雾大...南门已经开放...再去旧码头','西岸有雨']){
    assert.throws(()=>ai.validate('pair-review',report(advice(quote)),f.input),/pair.badQuote/,quote);
    assert.throws(()=>ai.validate('copilot:revise',report(op(quote)),f.editor),/pair.badQuote/,quote);
    assert.throws(()=>ai.validate('linked-review',{items:[{...related(original),quote}]},f.passages),/linked.invalid/,quote);
    assert.throws(()=>ai.validate('linked-review',{items:[{...related(original),entryQuote:quote}]},f.passages),/linked.invalid/,quote);
    assert.throws(()=>ai.validate('source-review',{findings:[{...finding(original),draftQuote:quote}]},f.writing),/writing.badEvidence/,quote);
    assert.throws(()=>ai.validate('review',review(quote),f.input),undefined,quote);
  }
  const split='潮水开始上涨...灯塔逐渐熄灭',sources=[{...ref(split),field:'alternate_greetings'}];
  assert.throws(()=>pair.validate(report({...advice(original),sources}),f.input),/pair.badQuote/);
  assert.throws(()=>ai.validate('copilot:revise',report({...op(original),sources}),f.editor),/pair.badQuote/);
  assert.throws(()=>ai.validate('source-review',{findings:[{...finding(original),field:'alternate_greetings',draftQuote:split}]},f.writing),/writing.badEvidence/);
  assert.throws(()=>pair.validate(report(advice('潮水上涨...上涨之后')),fixture('潮水上涨之后').input),/pair.badQuote/);
});

test('a normalized linked replacement uses original offsets, never erasing the gap of an abbreviated quote',()=>{
  const f=fixture('🌊 前文 '+original+'，后文仍在。'),replacement='等到退潮再赶路';
  const change={...related(straight),replacement};
  const item=linked.validate({items:[change]},f.passages).items[0];
  assert.equal(item.quote,original);assert.equal(item.replacement,replacement);
  const plan=linked.plan(f.lib,f.change,f.selected,[item]);
  assert.equal(plan.operations[0].after,'🌊 前文 '+replacement+'，后文仍在。');
  const before=structuredClone(f.card);
  const receipt=ai.commit(f.lib,plan);ai.undo(f.lib,receipt,plan);
  assert.deepEqual(plain(f.card),plain(before));
  const abbreviated={...related(sourceQuote),replacement};
  const kept=linked.validate({items:[abbreviated]},f.passages).items[0];
  assert.equal(kept.replacement,undefined);assert.equal(kept.advice,change.advice);
  assert.throws(()=>linked.plan(f.lib,f.change,f.selected,[abbreviated]));
  const single={...related('值班员说…再去旧码头'),replacement};
  assert.equal(linked.validate({items:[single]},f.passages).items[0].replacement,undefined);
  assert.throws(()=>linked.plan(f.lib,f.change,f.selected,[single]));
  const literal='灯塔已熄…船只折返';
  assert.equal(linked.validate({items:[{...related(literal),replacement}]},fixture(literal).passages).items[0].replacement,replacement);
  const ambiguous=fixture(original+' '+original);
  assert.throws(()=>linked.validate({items:[change]},ambiguous.passages),/linked.invalid/);
});

test('omissions retain the exact legacy shape and display-only details without granting write authority',()=>{
  const f=fixture(),edit={...address,value:'推迟两小时出发。'};
  const bad={...advice('原作并无这句话'),title:'伪引文',advice:'AI 原话',changes:[edit]};
  const conflict=value=>({...advice(straight),title:value,changes:[{...edit,value}]});
  const valid={...advice(sourceQuote),changes:[{target:'book',field:'description',id:'0',value:'只在雾散后开门。'}]};
  const raw={...report(conflict('改法甲'),bad,valid,conflict('改法乙')),omitted:[{number:55,reason:'forged'}],
    omittedDetails:[{number:55,advice:'fake'}],recordId:'injected',rawReply:'not a real record'};
  const result=pair.validate(raw,f.input);
  assert.deepEqual(plain(result.omitted),[{number:1,reason:'pair.duplicate'},{number:2,reason:'pair.badQuote'},{number:4,reason:'pair.duplicate'}]);
  assert.deepEqual(plain(result.omittedDetails.map(({number,reason})=>({number,reason}))),plain(result.omitted));
  assert.deepEqual(plain(result.omittedDetails.map(row=>row.title)),['改法甲','伪引文','改法乙']);
  assert.equal(result.omittedDetails[1].advice,'AI 原话');
  assert.ok(result.omittedDetails[1].targetSummary.length);assert.equal(result.omittedDetails[1].changes,undefined);
  assert.equal(result.recordId,undefined);assert.equal(result.rawReply,undefined);
  const plan=pair.proposal(f.lib,f.input,result,env.TAStore.uid);
  assert.deepEqual(plain(plan.operations.map(o=>o.after)),['只在雾散后开门。']);
  const adviceOnly={...f.input,intent:'advice'};
  for(const key of ['changes','addEntries','deleteEntries']){
    assert.throws(()=>pair.validate(report(advice(original),{...advice(original),[key]:[edit]}),adviceOnly),/pair.adviceOnly/);
  }
  assert.throws(()=>pair.validate(report(conflict('甲'),conflict('乙')),f.input),/pair.duplicate/);
  assert.throws(()=>ai.validate('copilot:revise',report(op(straight),op(original)),f.editor),/pair.duplicate/);
});

test('batch and joint review phrases register six complete languages with identical placeholder multiplicities',()=>{
  for(const file of ['src/creation/creation-batch-phrases.js','src/creation/pair-review-phrases.js','src/authoring/status-builder-phrases.js']){
    const seen=new Set();
    const add=(phrases,templates={})=>{
      for(const rows of [phrases,templates]){
        for(const [key,row] of Object.entries(rows)){
          assert.ok(!seen.has(key),key);seen.add(key);
          assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
          const slots=line=>(line.match(/\{\{[^{}]+\}\}|\{[^{}]+\}|%[sd]/g)||[]).sort();
          for(const [lang,line] of Object.entries(row)){
            assert.ok(typeof line==='string' && line.trim(),key+' '+lang);
            assert.deepEqual(slots(line),slots(row.zh),key+' '+lang);
          }
        }
      }
    };
    vm.runInNewContext(read(file),{TAI18n:{add}},{filename:file});
    assert.ok(seen.size>0,file);
  }
});

test('literal source extraction accepts one equivalent span without rewriting punctuation or joining separate facts',()=>{
  const raw={fields:{scenario:straight}},context={fields:['scenario'],card:{description:original}};
  const organized=ai.validate('organize',raw,context);
  assert.equal(organized.fields.scenario,original);assert.equal(raw.fields.scenario,straight);
  assert.throws(()=>ai.validate('organize',{fields:{scenario:sourceQuote}},context));
  assert.throws(()=>ai.validate('organize',raw,{...context,card:{description:original,personality:original}}));
  const f=fixture(),r=review(straight);
  r.items[0].sources[0].quote=original;
  const item=ai.validate('review',r,f.input).items[0];
  assert.equal(item.evidence[0],original);assert.equal(item.sources[0].quote,original);
  assert.equal(r.items[0].evidence[0],straight);
});

test('an omitted reply and its display text stay out of a follow-up model request',()=>{
  const f=fixture();
  const result=pair.validate(report(advice(original),{...advice('从未出现过'),advice:'omitted-text-only'}),f.input);
  Object.assign(result,{recordId:'local-id-only',rawReply:'local-raw-only'});
  const plan=pair.proposal(f.lib,f.input,result,env.TAStore.uid);
  assert.doesNotMatch(JSON.stringify(pair.followup(plan,'继续')),/omitted-text-only|local-id-only|local-raw-only/);
});
