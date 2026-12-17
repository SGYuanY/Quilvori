'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {waitForWorkbench}=require('./desktop-readiness.cjs');

async function studio({open,run,win,wait,click},modules){
  await open('studio');
  await run(async modules=>{
    document.querySelector('[data-boot-skip]')?.click();
    TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off'});TAI18n.apply();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'雾',description:'她住在月港。',embeddedBookId:'0'}];
    lib.worldBooks=[{id:0,name:'夜航',entries:[{id:0,comment:'港口',content:'她住在月港。',keys:['月港'],stUid:0}]}];
    lib.writingReferences=[{id:0,edition:'v1',...TAWritingReferences.fromText('港口','旧库不可再发送的锚点。','world')}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'http://127.0.0.1:1/v1',model:'draft-fixture',key:'fixture',protocol:'chat'});
    await NIJANModel.flushCredentials();
    NIJANStudio.selectKit();TAUI.renderStage();
    for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==modules.includes(box.dataset.module))box.click();
  },modules);
  async function reload(){
    await run(()=>NIJANStudio.flushPersist());
    const loaded=once(win.webContents,'did-finish-load',{signal:AbortSignal.timeout(30000)});
    win.webContents.reload();await loaded;await waitForWorkbench(run,'studio');
    await run(()=>NIJANModel.ready.then(()=>true));
  }
  const reply=(...responses)=>run(responses=>{
    window.draftReplies=responses;
    window.fetch=async(_url,{body})=>{
      window.lastRequest=JSON.parse(body);
      const next=window.draftReplies.shift();
      if(!next)throw Error('Unexpected draft request');
      const content=typeof next.value==='string'?next.value:JSON.stringify(next.value);
      return Response.json({choices:[{message:{content},finish_reason:next.reason || 'stop'}]});
    };
  },responses);
  const settled=()=>wait(()=>!NIJANStudio.running() && !window.draftReplies.length,'drafts settled');
  const session=()=>run(()=>{NIJANStudio.flushPersist();return JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));});
  async function pair(){
    await click('[data-mode=pair]');
    await run(()=>{
      for(const key of ['card','book']){
        const el=document.querySelector('[data-pair-'+key+']');
        el.value='0';el.dispatchEvent(new Event('change',{bubbles:true}));
      }
    });
  }
  async function selectRecord(id){
    await run(()=>{document.querySelector('.ai-task-log').open=true;});
    await wait(id=>!!document.querySelector('#ai-task-select option[value="'+id+'"]'),'older recovery',id);
    await run(id=>{const el=document.querySelector('#ai-task-select');el.value=id;el.dispatchEvent(new Event('change',{bubbles:true}));},id);
  }
  return {reply,settled,session,reload,pair,selectRecord};
}

async function stopDraftWrite(fixture){
  const {run,input,click,wait}=fixture,{reply,settled,reload}=await studio(fixture,['character']);
  await input('#ai-brief','写守灯人。');
  await reply({value:{character:{name:'北辰',description:'旧稿'}}});await click('#ai-create');await settled();
  await click('[data-create-module=character] [data-edit-draft]');
  await input('[data-inline-field=name]','作者手改的北辰');await click('[data-save-inline-draft]');
  await wait(()=>TAStudioDrafts.pending()[0]?.plan.operations[0].value.name==='作者手改的北辰' &&
    document.querySelector('[data-create-module=character]')?.innerText.includes('作者手改的北辰'),'handwritten draft');
  const read=()=>run(async()=>{
    const [{plan}]=TAStudioDrafts.pending(),saved=await TAStudioDrafts.readCurrent(plan);
    return [saved.revision,saved.plan.operations[0].value.name,plan.result.character.name];
  });
  const before=await read();
  for(const timing of ['queue','get','put','complete']){
    await run(timing=>{
      const shelf=TAStudioDrafts,keep=shelf.keep;
      const stop=()=>{window.stopObserved=true;document.querySelector('#ai-stop').click();};
      // Stop inside real request events, including the interval after put but before commit.
      if(timing==='get' || timing==='put'){
        const prototype=IDBObjectStore.prototype,original=prototype[timing];
        prototype[timing]=function(...args){
          const request=original.apply(this,args);
          if(this.name==='drafts' && this.transaction.mode==='readwrite'){
            prototype[timing]=original;request.addEventListener('success',stop,{once:true});
          }
          return request;
        };
      }
      if(timing==='queue'){
        const enqueue=TALibraryDB.enqueueDraftWrite;
        TALibraryDB.enqueueDraftWrite=(op,...args)=>enqueue(async check=>{
          TALibraryDB.enqueueDraftWrite=enqueue;
          await new Promise(resolve=>{window.releaseDraft=resolve;});
          return op(check);
        },...args);
      }
      shelf.keep=async(...args)=>{
        shelf.keep=keep;
        try{
          const result=await keep(...args);
          if(timing==='complete')stop();
          return result;
        }finally{window.writeSettled=true;}
      };
    },timing);
    await reply({value:{character:{name:'望舒',description:'替换后'}}});await click('#ai-create');
    if(timing==='queue'){
      await wait(()=>!!window.releaseDraft,'draft queued');await click('#ai-stop');await run(()=>window.releaseDraft());
    }
    await wait(()=>window.writeSettled && !NIJANStudio.running(),'stopped '+timing);
    if(timing!=='queue')assert.ok(await run(()=>window.stopObserved),timing);
    const after=await read();
    if(timing==='complete'){
      assert.notEqual(after[0],before[0]);assert.deepEqual(after.slice(1),['望舒','望舒']);
      const feedback=await run(()=>document.querySelector('#creation-feedback').textContent);
      assert.match(feedback,/已生成草稿|已保存|已交付/);assert.doesNotMatch(feedback,/原稿保持原样/);
    }else assert.deepEqual(after,before,timing);
    const preview=()=>run(name=>document.querySelector('[data-create-module=character]')?.innerText.includes(name),after[1]);
    assert.ok(await preview(),timing);await reload();assert.deepEqual(await read(),after);
    assert.ok(await preview(),timing+' after reload');
  }
}

const suggestion=(title,value)=>({title,advice:'补充住址',sources:[{target:'character',id:'0',field:'description',
  quote:'她住在月港。'}],...(value && {changes:[{target:'character',id:0,field:'description',value}]})});
async function latePairReview(fixture){
  const {run,wait,click,input}=fixture,{pair,session,settled,reply,reload,selectRecord}=await studio(fixture,[]);
  await pair();await input('[data-pair-note]','检查地点');
  const original=JSON.stringify({summary:'早期',suggestions:[suggestion('早期建议','旧港边。')]});
  const split=original.indexOf('旧港边。')+1;
  await reply({value:original.slice(0,split),reason:'length'});await click('[data-pair-action=revise]');await settled();
  const prior=await run(()=>NIJANModel.history().at(-1).id);
  await reply({value:{summary:'后来',suggestions:[suggestion('较新建议','西北角。')]}});
  await click('[data-pair-action=revise]');await settled();
  await click('[data-edit-operation]');await input('[data-op-field=description]','作者保存到预览的终稿');
  await click('[data-save-operation]');await click('[data-pair-lock="0"]');
  const [handwritten]=(await session()).plans;
  assert.deepEqual(handwritten.lockedAdvice,[0]);assert.equal(handwritten.operations[0].after,'作者保存到预览的终稿');
  await reload();await selectRecord(prior);
  await reply({value:original.slice(split)});await click('[data-task-recovery] [data-continue-output]');await settled();
  await wait(()=>[...document.querySelectorAll('[data-pair-report]')].some(row=>row.innerText.includes('早期建议')),'continued advice');
  for(const stage of ['recovered','reloaded']){
    if(stage==='reloaded')await reload();
    const plans=(await session()).plans.filter(row=>row.task==='pair-review');
    assert.equal(plans.length,2,stage);
    assert.deepEqual(plans.find(p=>p.id===handwritten.id),handwritten);
    assert.equal(plans.find(p=>p.id!==handwritten.id).operations[0].after,'旧港边。');
    assert.equal(plans.find(p=>p.id!==handwritten.id).pair.recoveredFrom,prior);
    assert.equal(await run(()=>document.querySelector('[data-pair-recovered]')?.dataset.pairRecovered),prior);
    assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'她住在月港。');
  }
}

async function salvageAfterPairEdit(fixture){
  const {run,wait,click,input}=fixture,{pair,session,settled,reply,reload,selectRecord}=await studio(fixture,[]);
  await pair();
  await reply({value:{summary:'已有审稿',suggestions:[suggestion('已有建议','临海。')]}});
  await click('[data-pair-action=revise]');await settled();
  const [draft]=(await session()).plans;
  const fragment='{"summary":"可抢救","suggestions":['+JSON.stringify(suggestion('旧建议','旧港边。'))+',{"title":"未完';
  await reply({value:fragment,reason:'length'});await click('[data-pair-action=revise]');await settled();
  const prior=await run(()=>NIJANModel.history().at(-1).id);
  await click('[data-edit-operation]');await input('[data-op-field=description]','同一份预览的新手稿');
  await click('[data-save-operation]');await click('[data-pair-lock="0"]');
  const [updated]=(await session()).plans;
  assert.equal(updated.id,draft.id);assert.deepEqual(updated.lockedAdvice,[0]);
  await reload();await selectRecord(prior);
  await wait(()=>!!document.querySelector('[data-task-recovery] [data-salvage-output]:enabled'),'partial report salvage');
  const count=await run(()=>NIJANModel.history().length);
  await click('[data-task-recovery] [data-salvage-output]');
  await wait(()=>[...document.querySelectorAll('[data-pair-report]')].some(row=>row.innerText.includes('旧建议')),'salvaged partial suggestion');
  assert.equal(await run(()=>NIJANModel.history().length),count,'offline salvage must not send a new request');
  await reload();
  const plans=(await session()).plans.filter(row=>row.task==='pair-review');
  assert.equal(plans.length,2);assert.deepEqual(plans.find(p=>p.id===draft.id),updated);
  assert.equal(plans.find(p=>p.id!==draft.id).pair.recoveredFrom,prior);
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'她住在月港。');
}

async function emptySectionRerun(fixture){
  const {run,input,wait,click}=fixture,{reply,settled,session,reload}=await studio(fixture,['sections','memory']);
  await input('#ai-brief','给出段落。');
  await reply({value:{sections:{style:'不要轻易许诺'}}},{value:{memory:{html:'<p>海边</p>'}}});
  await click('#ai-create');await settled();
  await click('[data-create-module=sections] [data-edit-draft]');
  await input('[data-inline-field=style]','请保留我的原稿');await click('[data-save-inline-draft]');
  await wait(()=>document.querySelector('[data-create-module=sections]')?.innerText.includes('请保留我的原稿'),'manual style');
  const before=(await session()).plans;
  await click('[data-create-module=sections] [data-rerun-module]');
  await reply({value:{sections:{style:''}}});await click('[data-start-module-rerun]');await settled();
  for(const stage of ['rerun','reloaded']){
    if(stage==='reloaded')await reload();
    assert.deepEqual((await session()).plans,before,stage);
    assert.deepEqual(await run(()=>[!!document.querySelector('[data-retry-module=sections]:enabled'),
      !!document.querySelector('[data-adopt-bundle]:enabled')]),[true,true]);
  }
  await reply({value:{sections:{style:'可用的新稿'}}});await click('[data-retry-module=sections]');await settled();
  assert.equal((await session()).plans.find(p=>p.task==='create:sections').result.sections.style,'可用的新稿');
  assert.equal(await run(()=>!!document.querySelector('[data-retry-module=sections]')),false);
}

async function sessionQuota(fixture){
  const {run,input,click,wait}=fixture,{pair,reply,settled,reload,session}=await studio(fixture,['character']);
  await pair();
  await run(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(this===sessionStorage && key==='realmweave-studio.v2' && value.length>40000)
        throw new DOMException('Test session is full','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
  const invalid=suggestion('不在底稿');invalid.sources[0].quote='未出现的原稿。';
  await reply({value:{summary:'核对',suggestions:[suggestion('有效建议'),invalid],notes:'作者手稿。'.repeat(24000)}});
  await click('[data-pair-action=advice]');await settled();
  await click('[data-mode=create]');await input('#ai-brief','长回复之后输入的新要求。');
  await reload();
  const state=await session();
  assert.equal(state.brief,'长回复之后输入的新要求。');
  assert.equal(state.plans[0].result.suggestions[0].title,'有效建议');
  assert.ok(JSON.stringify(state).length<40000);
  await click('[data-writing-references] > summary');
  await wait(()=>!!document.querySelector('[data-writing-document="0"]'),'reference');
  await click('[data-writing-document="0"] > summary');
  await wait(()=>!!document.querySelector('[data-writing-part]'),'passage');
  await click('[data-writing-part]');await click('[data-writing-anchor]');
  assert.equal((await session()).writingSelections[0].anchor,true);
  await run(()=>{
    const write=Storage.prototype.setItem,toast=TAUI.toast;
    window.quotaWarnings=[];
    TAUI.toast=(message,...args)=>{window.quotaWarnings.push(message);return toast(message,...args);};
    Storage.prototype.setItem=function(key,value){
      if(this===sessionStorage && key==='realmweave-studio.v2')
        throw new DOMException('All writes blocked','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
  await click('[data-writing-part]');await input('#ai-brief','保留在编辑器里的新输入。');
  await run(()=>NIJANStudio.flushPersist());
  assert.match(await run(()=>window.quotaWarnings.join(' ')),/配额|存储|空间|无法保存/);
  assert.equal(await run(()=>document.querySelector('#ai-brief').value),'保留在编辑器里的新输入。');
  await reload();
  assert.ok(!(await session())?.writingSelections?.some(row=>row.parts.length));
  await run(()=>{NIJANStudio.selectKit();TAUI.renderStage();});
  await input('#ai-brief','新稿');
  await run(()=>{for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==(box.dataset.module==='character'))box.click();});
  await reply({value:{character:{name:'新稿',description:'安全'}}});await click('#ai-create');await settled();
  assert.doesNotMatch(await run(()=>JSON.stringify(window.lastRequest)),/旧库不可再发送的锚点/);
}

module.exports=[stopDraftWrite,latePairReview,emptySectionRerun,sessionQuota,salvageAfterPairEdit];
