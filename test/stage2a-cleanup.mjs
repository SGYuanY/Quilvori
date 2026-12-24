import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const script=name=>read('js/'+name+'.js');
const plain=value=>JSON.parse(JSON.stringify(value));
function element(tag){
  const node={tag,dataset:{},children:[],className:'',open:false,value:'',
    append(...nodes){this.children.push(...nodes);},prepend(child){this.children.unshift(child);},
    replaceChildren(...nodes){this.children=nodes;},setAttribute(key,value){this[key]=value;},
    add(option){this.append(option);},querySelector:()=>null,querySelectorAll:()=>[]};
  node.classList={add:name=>{node.className+=' '+name;}};
  return node;
}
function descendants(node){
  return [node,...node.children.filter(child=>child?.children).flatMap(descendants)];
}
const sources=['prompt-presets','formats','store','library-actions','entry-impact','authoring-preview',
  'writing-references','pair-review','record-edits','ai-tasks','creation','history','studio-drafts','personas','work-backup']
  .map(name=>new vm.Script(script(name),{filename:name+'.js'}));
// Exercise the actual private Studio handlers without changing the installed API.
const studio=new vm.Script(script('studio').replace('installStudio(studioSession);',
  'root.actions={apply,adoptBundle,undo,initial,studioSession,mountReferencePanel};'),{filename:'studio.js'});
function fixture(){
  const notices=[],writes=[],dialogs=[];
  const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,
    Option:class {dataset={};},sessionStorage:{setItem(){}},console,addEventListener(){},setTimeout,clearTimeout});
  for(const source of sources)source.runInContext(app);
  app.document={createElement:element,getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};
  const control={owner:'original',revision:0,choices:{}};
  app.TALibraryDB={identity:()=>control.owner,database:()=>({})};
  app.TAUI={state:{lib:app.TAStore.emptyLibrary(),sel:{},route:'studio'},t:key=>key,esc:String,
    editingRevision:()=>control.revision,toast:message=>notices.push(message),
    async commitLibrary(next){
      if(control.fail)throw Error('write failed');
      writes.push(next);app.TAUI.state.lib=next;
    },
    async ask(dialog){
      dialogs.push(dialog);
      for(const node of descendants(dialog.content)){
        const field=node.dataset.sectionConflictChoice;
        if(field && control.choices[field])node.value=control.choices[field];
      }
      control.during?.();
      return control.cancel?'cancel':'confirm';
    }};
  studio.runInContext(app);
  const state=app.actions.studioSession.state={...app.actions.initial(),mode:'create',creationBatchId:'0'};
  const lib=()=>app.TAUI.state.lib;
  function plan(kind,value){
    const result={[kind]:value};
    const proposal={...app.NIJANAI.proposal(lib(),'create:'+kind,result),batchId:0,result};
    state.plans.push(proposal);
    return proposal;
  }
  return {app,lib,state,plan,control,writes,dialogs,notices};
}

function proposals(mode,fields={style:'新文风'}){
  const f=fixture(),{app,lib,plan}=f;
  const old=Object.assign(lib().sections.style,{text:'旧正文',custom:'旧文风 <A>',on:false,extra:{unknown:0}});
  const section=plan('sections',fields),op=section.operations.find(item=>item.field==='style');
  if(mode==='bundle')plan('character',{name:'海图师',description:'记录潮汐。'});
  const adopt=()=>mode==='bundle'?app.actions.adoptBundle('0'):
    app.actions.apply(section,mode==='single'?[op.key]:undefined);
  return {...f,section,op,adopt,before:structuredClone(old)};
}

for(const mode of ['single','plan','bundle']){
  test('F3 '+mode+' defaults to keeping the old preset and accepts independent works',async()=>{
    const {adopt,dialogs,lib,op,before,writes}=proposals(mode);
    await adopt();
    assert.equal(dialogs.length,1);
    const nodes=descendants(dialogs[0].content);
    const select=nodes.find(n=>n.dataset.sectionConflictChoice==='style');
    assert.equal(select.value,'keep');
    assert.deepEqual(select.children.map(n=>n.value),['keep','overwrite','skip']);
    assert.deepEqual(nodes.filter(n=>'noTranslate' in n.dataset).map(n=>n.textContent),['旧文风 <A>','新文风']);
    assert.ok(!op.applied && !op.rejected);
    assert.deepEqual(structuredClone(lib().sections.style),before);
    assert.equal(writes.length,Number(mode==='bundle'));
    assert.deepEqual(plain(lib().characters.map(c=>c.name)),mode==='bundle'?['海图师']:[]);
  });
  test('F3 '+mode+' skip is final, overwrite is reversible, cancel and stale reviews do not write',async()=>{
    for(const action of ['skip','overwrite','cancel','edit','owner','revision','replace']){
      const f=proposals(mode),{adopt,control,lib,op,section,app,before,notices,writes}=f;
      control.choices.style=action==='skip' || action==='cancel'?'skip':'overwrite';
      control.cancel=action==='cancel';
      control.during=()=>{
        if(action==='edit')lib().sections.pov.custom='并发修改';
        if(action==='revision')control.revision++;
        if(action==='owner')control.owner='replacement';
        if(action==='replace')app.TAUI.state.lib=structuredClone(lib());
      };
      await adopt();
      if(action==='overwrite'){
        assert.equal(lib().sections.style.custom,'新文风');
        assert.ok(op.applied);
        await app.actions.undo();
        assert.equal(lib().characters.length,0);
        assert.equal(writes.length,2);
      }else if(action==='skip'){
        assert.ok(op.rejected && !op.applied);
        assert.equal(app.TACreationBundle.sectionConflicts(lib(),section.operations).length,0);
        assert.equal(writes.length,Number(mode==='bundle'));
        if(mode==='bundle'){
          await app.actions.undo();
          assert.ok(f.state.plans[0].operations[0].rejected);
        }
      }else{
        assert.equal(writes.length,0);
        assert.ok(!op.rejected && !op.applied);
        if(action!=='cancel')assert.equal(notices.at(-1),'资料库已变化，请重新打开。');
        if(action==='edit')assert.equal(lib().sections.pov.custom,'并发修改');
      }
      assert.deepEqual(structuredClone(lib().sections.style),before);
    }
  });
}
test('F3 mixed choices never mark skips before commit, and untouched blanks need no dialog',async()=>{
  for(const mode of ['plan','bundle']){
    const {adopt,control,lib,op,section,notices}=proposals(mode,{style:'新文风',pov:'第二人称'});
    control.choices.style='skip';control.fail=true;
    await adopt();
    assert.equal(notices.at(-1),'write failed');
    assert.ok(section.operations.every(item=>!item.applied && !item.rejected));
    control.fail=false;await adopt();
    assert.ok(op.rejected);
    assert.equal(lib().sections.pov.text,'第二人称');
  }
  const {app,plan,lib,dialogs,state}=fixture();
  assert.deepEqual(plain(state.modules),['character','world']);
  const blank=plan('sections',{style:'第一版'});
  await app.actions.apply(blank);
  assert.equal(lib().sections.style.text,'第一版');
  assert.equal(dialogs.length,0);
  assert.match(read('src/studio/render.js'),/bind\("#ai-undo", "click", undo\)/);
});

for(const mode of ['plan','bundle']){
  test('F3 '+mode+' skipping the last section conflicts completes an already bound project',async()=>{
    const {app,lib,plan,state,control,writes,notices}=fixture();
    let saved;
    app.TALibraryDB.saveCreationSession=async row=>saved=app.TACreationSessions.normalize(row);
    state.project=app.TACreationSessions.create();
    lib().sections.style.custom='旧文风';
    lib().sections.pov.text='旧视角';
    const before=structuredClone(lib().sections);
    const card=plan('character',{name:'记录员',description:'整理旧海图。'});
    card.operations[0].value.id=0;
    const first=plan('sections',{style:'新文风'});
    if(mode==='bundle')plan('sections',{pov:'新视角'});
    const receipt=await app.actions.apply(card,undefined,undefined,true);
    await app.actions.studioSession.pendingSession;
    assert.equal(saved.status,'draft_ready');
    assert.equal(saved.boundWorks.characterId,0);
    const adopt=()=>mode==='bundle'?app.actions.adoptBundle('0'):app.actions.apply(first,undefined,undefined,true);
    await adopt(); // Keeping the existing value leaves the proposal available for review.
    assert.equal(state.project.status,'draft_ready');
    control.choices={style:'skip',pov:'skip'};
    await adopt();
    await app.actions.studioSession.pendingSession;
    assert.deepEqual(notices,['记录员']);
    assert.equal(state.project.status,'adopted');
    assert.equal(saved.status,'adopted');
    assert.equal(saved.boundWorks.characterId,0);
    assert.ok(state.plans.slice(1).every(p=>p.operations.every(op=>op.rejected && !op.applied)));
    assert.equal(state.receipt,receipt);
    assert.equal(writes.length,1);
    assert.deepEqual(structuredClone(lib().sections),before);
  });
}
test('F3 one pending draft cannot open a batch conflict dialog',async()=>{
  const {app,lib,plan,state,dialogs,writes}=fixture();
  lib().sections.style.custom='旧文风';
  const section=plan('sections',{style:'新文风'});
  plan('character',{name:'已跳过'}).operations[0].rejected=true;
  plan('character',{name:'另一批'}).batchId='00';
  await assert.rejects(app.TACreationBundle.prepareForAdoption(lib(),state.plans,'0',app.TAUI.t),
    /至少需要两份同批待采纳草稿/);
  assert.equal(dialogs.length,0);
  assert.equal(writes.length,0);
  assert.ok(app.TACreationBundle.pending(section));
});
test('F3 a batch consisting entirely of excluded sections records only explicit skips',async()=>{
  const {app,lib,plan,state,control,writes}=fixture();
  Object.assign(lib().sections.style,{custom:'旧文风'});
  Object.assign(lib().sections.pov,{on:true});
  const first=plan('sections',{style:'新文风'}),second=plan('sections',{pov:'第一人称'});
  const before=structuredClone(lib().sections);
  control.choices.pov='skip';
  await app.actions.adoptBundle(0);
  assert.equal(writes.length,0);assert.equal(state.receipt,null);
  assert.equal(state.status,'已保留现有段落预设，未覆盖旧内容。');
  assert.deepEqual(structuredClone(lib().sections),before);
  assert.ok(!first.operations[0].rejected && second.operations[0].rejected);
});
test('F3 multiple decisions in one plan apply to separate fields and preserve sibling state on undo',async()=>{
  const {app,lib,plan,control}=fixture();
  for(const field of ['style','safe','pov'])lib().sections[field].custom='原稿 '+field;
  const before=structuredClone(lib().sections);
  const proposal=plan('sections',{style:'建议',safe:'边界',pov:'第三人称'});
  control.choices={style:'skip',safe:'overwrite'};
  const receipt=await app.actions.apply(proposal);
  assert.deepEqual(plain(receipt.operations.map(row=>row.field)),['safe']);
  assert.equal(lib().sections.safe.custom,'边界');
  assert.equal(lib().sections.style.custom,'原稿 style');
  assert.equal(lib().sections.pov.custom,'原稿 pov');
  await app.actions.undo();
  assert.deepEqual(structuredClone(lib().sections),before);
  assert.deepEqual(plain(proposal.operations.filter(row=>row.rejected).map(row=>row.field)),['style']);
});
test('F3 review filters unrelated, already resolved and identical operations and honors selection',async()=>{
  const {app,lib,plan,dialogs}=fixture();
  lib().sections.style.on=true;
  lib().sections.safe.text='旧边界';
  const proposal=plan('sections',{style:'文风',safe:'边界'});
  const [style,safe]=proposal.operations;
  const ops=[style,safe,{...style,applied:true},{...style,rejected:true},{...style,kind:'add'},
    {...style,path:['sections','nested']},{...style,path:['other']},{...style,after:structuredClone(lib().sections.style)}];
  assert.deepEqual(app.TACreationBundle.sectionConflicts(lib(),ops),[style,safe]);
  await app.actions.apply(proposal,[safe.key]);
  assert.deepEqual(descendants(dialogs[0].content).filter(n=>n.tag==='select').map(n=>n.dataset.sectionConflictChoice),['safe']);
  assert.ok(!app.TACreationBundle.modules.includes('sections'));
});
test('F1/F2/F5 removed mounts stay absent while import reading, blueprint and continue remain',()=>{
  for(const file of ['character-editor','world-editor','workspace']){
    assert.doesNotMatch(script(file),/TAEditorCopilotPanel\??\.mount|data-copilot-slot|data-open-presets|data-save-preset|mountAiBar|data-canon-link|id="(?:card|lore)-ai"/);
  }
  assert.match(script('world-editor'),/id="lore-aux-dock"[\s\S]*?<div id="book-import"><\/div>/);
  assert.match(script('world-editor'),/showReading\(stage.querySelector\('#book-import'\).*Store.sameId.*F.explainBook/);
  assert.doesNotMatch(script('sections'),/data-(?:save-all-section-presets|save-section-preset|open-section-presets)/);
  for(const file of ['studio/create','creation/pair-review-panel','creation/world-blueprint-panel']){
    assert.doesNotMatch(read('src/'+file+'.js'),/data-open-presets|openPresets|creationPresets|data-creation-presets/);
  }
  assert.match(script('studio'),/dataset\.continueProject/);
  assert.match(read('src/creation/world-blueprint-panel.js'),/blueprintNew/);
  assert.match(script('consistency-panel'),/check-local-tab[\s\S]*check-ai-tab[\s\S]*check-canon-tab/);
});
test('F2/F4 legacy metadata survives both backup formats and has no editable sidebar or missing preset gate',()=>{
  const {app,state,lib}=fixture();
  const item={...app.TAAuthoringPresets.fromCard({name:'作者',system_prompt:'保留的段落'},'system_prompt'),id:0};
  lib().authoringPresets=[item];
  const session=app.TACreationSessions.create({id:'legacy',presetIds:['0'],memoryDigest:{lockedFacts:['东岸']}});
  const work={drafts:[],versions:[],limits:[],records:[],creationSessions:[session]};
  for(const data of [undefined,work]){
    const restored=app.TAFormats.readBackup(app.TAFormats.backupOf(lib(),data));
    assert.deepEqual(plain(app.TAStore.verify(restored.library).authoringPresets),plain([item]));
    if(data)assert.deepEqual(plain(restored.workState.creationSessions[0].memoryDigest),plain(session.memoryDigest));
  }
  const panel=app.TACreationSessionsPanel,host=element('aside'),mounted=panel.mount(host,{session});
  assert.ok(descendants(host).every(n=>!n.className.includes('session-memory') && !('digest' in n.dataset)));
  mounted.readDigest().lockedFacts.push('不得回写');
  assert.deepEqual(mounted.readDigest().lockedFacts,['东岸']);
  state.detachedReferences=['preset','book'];
  assert.equal(panel.checkReferences(state),false);
  state.detachedReferences=['preset'];
  assert.equal(panel.checkReferences(state,{detachedReferences:['preset']}),true);
});
test('F5 the demo and character or story differences alone produce no local contradictions',()=>{
  const {app}=fixture(),check=app.TAFormats.checkConsistency;
  const demo=app.TAStore.demoLibrary();
  for(const row of demo.characters){
    const findings=check(demo,row.id,'book_tingyu');
    assert.ok(findings.every(f=>!/笔误|瞳色|发色|标签|留白|烧毁|饮酒|反过来/.test(f.title)));
  }
  const card={id:0,name:'未名客',description:'黑发蓝瞳。',first_mes:'沈听语说，银发灰瞳的我看见楼烧毁了。喝了桂花酒。'};
  const lib={characters:[card,{name:'沈听雨'}],worldBooks:[{id:'0',entries:[
    {constant:true,content:'楼并未烧毁。禁酒。不许喝了桂花酒。',keys:['他']},
    {enabled:false,position:'outlet',keys:['夜'],content:'}}'},
  ]}]};
  assert.equal(check(lib,'0',0).length,0);
  for(const text of ['{{char}}','{{user}}',card.name,'{{outer::{{char}}}}']){
    card.mes_example=text;
    assert.equal(check(lib,'0',0).length,0);
  }
});
test('F5 local findings identify each structural issue, respect enabled entries and keep 00 separate',()=>{
  const {app}=fixture(),check=app.TAFormats.checkConsistency;
  for(const [id,query] of [[0,'0'],['0',0]]){
    const card={id,name:'  ',mes_example:'你好',alternate_greetings:['不错','风起 {{char']};
    const book={id,name:'潮汐',entries:[{comment:'灯塔',position:'outlet',outletName:' ',content:' ',keys:['  ']},
      {comment:'城门',content:'}}门',keys:['通行',' 🌙 ']},{comment:'航标',keys:['海岸'],content:'{{user}}'},
      {enabled:false,position:'outlet',content:''}]};
    const lib={characters:[{id:'00',name:'影子'},card],worldBooks:[{id:'00',entries:[]},book]};
    const rows=check(lib,query,query);
    assert.deepEqual(plain(rows.map(f=>[f.severity,f.title,f.highlight])),[
      ['error','缺少名字',''],['warn','对话示例没有 {{char}}',''],['warn','宏语法未闭合','{{'],
      ['error','世界书条目缺少正文',''],['error','世界书出口条目缺少出口名',''],['warn','非常驻条目缺少主关键词',''],
      ['warn','宏语法未闭合','}}'],['warn','触发关键词过短，易跨场景误触发','🌙']]);
    assert.match(rows[2].detail,/备用开场 2/);assert.ok(rows[2].snippet.includes('{{char'));
    assert.match(rows[6].detail,/潮汐.*城门/);assert.match(rows[6].snippet,/}}门/);
    assert.equal(check(lib,'00','00').length,0);
    assert.equal(check(lib,query,'00').length,3);
  }
});
test('F5 delimiters cannot close across fields, greetings or entries sharing the same title',()=>{
  const {app}=fixture();
  const fields=['description','personality','scenario','first_mes','mes_example','system_prompt','post_history_instructions'];
  const card={id:0,name:'阿澜',alternate_greetings:['{{','}}']};
  fields.forEach((key,index)=>{card[key]='阿澜'+(index%2?'{{':'}}');});
  const entries=['{{','}}'].map(content=>({content,comment:'同名条目',constant:true}));
  const findings=app.TAFormats.checkConsistency({characters:[card],worldBooks:[{id:0,entries}]},'0',0);
  assert.equal(findings.length,fields.length+4);
  assert.equal(new Set(findings.map(row=>row.detail)).size,findings.length);
  assert.ok(findings.every(row=>row.title==='宏语法未闭合' && row.snippet.includes(row.highlight)));
});

test('B5 all three shelves start closed, count only their drafts and still open the chosen work',()=>{
  const {app,plan}=fixture(),shelf=app.TAStudioDrafts;
  const plans=[plan('character',{name:'测绘师'}),plan('world',{name:'海图',entries:[{comment:'灯塔',content:'亮灯。',keys:['雾港']}]})];
  shelf.replace(plans.map(plan=>({id:plan.batchId+'|'+plan.task,plan,revision:'r1'})));
  let opened;
  app.NIJANStudio={openDraft:id=>{opened=id;}};
  for(const kind of [undefined,'character','world']){
    const stage=element('main');
    shelf.mount(stage,kind);
    const [box]=stage.children,[summary,list]=box.children;
    assert.equal(box.open,false);assert.equal(box.dataset.draftShelf,kind || 'all');
    assert.match(box.className,/qv-draft-capsule/);
    assert.equal(summary.children[0]['aria-hidden'],'true');
    assert.equal(summary.children[2].textContent,kind?'1':'2');
    assert.equal(list.children.length,kind?1:2);
    const [name,button]=list.children[0].children;
    assert.equal(name.tag,'strong');assert.equal(name.dataset.noTranslate,'');
    assert.ok(button.dataset.openDraft);button.onclick();
    assert.equal(opened,plans[kind==='world'?1:0].id);
  }
});
test('B5 compact references keep the real preview error state and recover when writing selections change',()=>{
  const {app,state,lib}=fixture(),panel=element('section'),submit=element('button'),notice=element('p');
  const classes=new Set();
  panel.classList.toggle=(key,on)=>on?classes.add(key):classes.delete(key);
  panel.querySelector=q=>q==='[data-ref-notice]'?notice:null;
  const stage={querySelector:()=>panel,querySelectorAll:q=>q.includes('#ai-create')?[submit]:[]};
  app.NIJANModel={editEnvelopeSize:()=>0,requestLimit:()=>500000};
  app.TAContext={estimate:()=>({tokens:0})};
  const paint=app.actions.mountReferencePanel(stage,state);
  paint();
  assert.equal(panel.dataset.refEmpty,'true');assert.ok(classes.has('qv-ref-compact'));
  assert.doesNotMatch(panel.innerHTML,/qv-ref-grid/);assert.match(panel.innerHTML,/data-ref-notice role="status" hidden/);
  assert.equal(notice.hidden,true);
  state.writingSelections=[{parts:[{}]}];
  app.TAWritingSourceSession.request=()=>{throw Error('writing.limit');};
  paint();
  assert.deepEqual([notice.hidden,notice.textContent,panel.dataset.overLimit,submit.disabled],[false,'writing.limit','true',true]);
  state.writingSelections=[];paint();
  assert.deepEqual([notice.hidden,notice.textContent,panel.dataset.overLimit,submit.disabled],[true,'','false',false]);
  lib().characters.push({id:0,name:'风铃'});state.creationReferences.cardId='0';
  app.actions.mountReferencePanel(stage,state);
  assert.ok(!classes.has('qv-ref-compact'));assert.equal(panel.dataset.refEmpty,undefined);
  assert.match(panel.innerHTML,/qv-ref-grid/);
});
test('B5 persona start card retains unique controls and creates or imports from the profile',async()=>{
  const {app,lib}=fixture(),stage=element('main');
  let picker,opened;
  Object.assign(app.TAUI,{bindWork(){},openAddress:url=>{opened=url;},pickFile:accept=>{picker=accept;}});
  app.TAUI.state.route='personas';
  app.TACollectionControls={mountGalleryPager:(_host,_state,paint)=>visible=>paint(visible)};
  app.TAPersonaPanel.render(stage);
  const nodes=descendants(stage);
  const one=key=>{
    const hits=nodes.filter(n=>key in n.dataset);
    assert.equal(hits.length,1,key);return hits[0];
  };
  assert.equal(one('personaManager').dataset.personaEmpty,'true');
  assert.ok(nodes.some(n=>n.className.includes('persona-desk is-empty')));
  assert.ok(nodes.some(n=>n.className==='persona-profile-badge' && n.dataset.noTranslate===''));
  for(const key of ['Profile','OtherProfile','Import','Export','New','Search','List'])one('persona'+key);
  await one('personaStartImport').onclick();assert.match(picker,/json/);
  await one('personaStartNew').onclick();
  assert.equal(lib().personas.length,1);assert.equal(lib().personas[0].profile,'default-user');
  assert.ok(opened.endsWith('#'+lib().personas[0].id));
});
test('F3/F5/B5 new terms have six translations with matching placeholders',()=>{
  const terms={};
  const app=vm.createContext({TAI18n:{add(phrases,templates){
    for(const [key,row] of Object.entries(phrases))terms[key]={zh:key,...row};
    Object.assign(terms,templates);
  }}});
  for(const file of ['js/authoring-phrases.js','src/creation/creation-batch-phrases.js','src/personas/persona-phrases.js'])
    vm.runInContext(read(file),app);
  const tokens=text=>(text.match(/\{+[^{}]+\}+/g) ?? []).sort();
  for(const key of ['确认是否覆盖现有段落预设','只有选择覆盖的段落才会替换原有内容。','当前段落预设','本次创作建议',
    '保留旧段落预设（不写入）','覆盖为本次新内容','跳过此项（标记为已跳过）','确认采纳','已保留现有段落预设，未覆盖旧内容。',
    '当前未选参考（可在上方选入参考角色卡或世界书）','persona.avatarCard','persona.linkBook','persona.jsonExchange',
    '宏语法未闭合','世界书条目缺少正文','世界书出口条目缺少出口名','非常驻条目缺少主关键词','触发关键词过短，易跨场景误触发',
    '检查角色名是否为空。','检查非空对话示例是否包含角色名、{{char}} 或 {{user}}。',
    '检查角色卡各栏、备用开场和启用条目正文中的双花括号是否成对。',
    '检查启用条目的正文和出口名，以及非常驻条目的主关键词是否缺失或过短。',
    '人物设定与剧情逻辑矛盾交由「AI 逻辑与人设检查」审阅。','check.enabledEntries']){
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const value=terms[key]?.[lang];
      assert.ok(value?.trim(),key+' '+lang);assert.deepEqual(tokens(value),tokens(terms[key].zh));
    }
  }
});
