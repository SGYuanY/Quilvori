'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

suite('writing-source-revisions',async({open,run,click,input,win})=>{
  async function connect(read){
    await read(()=>{
      window.sourceRequests=[];
      window.fetch=async(url,init)=>{
        if(url!=='https://draft.example.invalid/v1/chat/completions')throw Error('Unexpected endpoint');
        sourceRequests.push(JSON.parse(JSON.parse(init.body).messages.at(-1).content));
        return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(window.modelReply)}}]});
      };
    });
  }
  async function choose(read,passage){
    await read(()=>{document.querySelector('[data-writing-references]').open=true;});
    await poll(()=>read(()=>!!document.querySelector('[data-writing-document=notes]')),'reference file');
    await read(()=>{document.querySelector('[data-writing-document=notes]').open=true;});
    await poll(()=>read(()=>document.querySelectorAll('[data-writing-part]').length===4),'four reference fields');
    await read(passage=>{
      for(const key of [...document.querySelectorAll('[data-writing-part]')].map(el=>el.dataset.writingPart)){
        const box=document.querySelector('[data-writing-part="'+CSS.escape(key)+'"]');
        if(box.checked!==box.closest('label').textContent.includes(passage))box.click();
      }
    },passage);
  }
  async function revise(read,draft,body){
    await read(({id,workId},body)=>{
      const editor=document.querySelector('[data-draft-editor="'+CSS.escape(id)+'"]');editor.open=true;
      const text=editor.querySelector('[data-draft-instruction]');text.value='Update the location.';
      text.dispatchEvent(new Event('input',{bubbles:true}));
      window.modelReply={changes:[{target:'character',id:workId,fields:{description:body}}]};
      editor.querySelector('[data-refine-draft]').click();
    },draft,body);
  }
  const saved=(read,body)=>poll(()=>read(body=>!NIJANStudio.running() &&
    TAStudioDrafts.pending()[0]?.plan.operations[0].value.description===body,body),'saved '+body);
  const sent=read=>read(()=>sourceRequests.at(-1).writingReferences.flatMap(row=>row.excerpts.map(e=>e.text)));
  await open('studio');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    const passages={east:'East lantern.',west:'West lantern.',north:'North lantern.',south:'South lantern.'};
    lib.writingReferences=[{id:'notes',edition:'v1',...TAWritingReferences.parse('Guide.json',new TextEncoder().encode(JSON.stringify(passages)))}];
    await TAUI.commitLibrary(lib,[],true);await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://draft.example.invalid/v1',key:'fixture',model:'reader',protocol:'chat'});
    await NIJANModel.flushCredentials();
  });
  await click('[data-mode=create]');await click('#ai-create-new');await input('#ai-brief','Write a cartographer.');
  await run(()=>{for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==(box.dataset.module==='character'))box.click();});
  await choose(run,'East lantern.');await connect(run);
  await run(()=>{window.modelReply={character:{name:'Cartographer',description:'East manuscript.'}};});
  await click('#ai-create');await saved(run,'East manuscript.');
  const draft=await run(()=>{const p=TAStudioDrafts.pending()[0].plan;return {id:p.id,workId:p.operations[0].value.id};});
  const second=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const readB=(fn,...args)=>second.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const openDraft=read=>read(id=>NIJANStudio.openDraft(id),draft.id);
  async function saveFromB(passage,body){
    await openDraft(readB);await choose(readB,passage);await revise(readB,draft,body);await saved(readB,body);
  }
  const dialog=()=>poll(()=>run(()=>!!document.querySelector('#modal-root [data-act=saved-sources]')),'two sets of excerpts to compare');
  try{
    await second.loadFile(path.join(__dirname,'..','studio.html'));await waitForWorkbench(readB,'studio');await connect(readB);
    await saveFromB('West lantern.','West manuscript.');
    await open('studio');await openDraft(run);await connect(run);
    await run(()=>{document.querySelector('[data-writing-references]').open=true;});
    await poll(()=>run(()=>!!document.querySelector('[data-writing-document=notes]')),'reopened references');
    await run(()=>{document.querySelector('[data-writing-document=notes]').open=true;});
    await poll(()=>run(()=>[...document.querySelectorAll('[data-writing-part]:checked')].some(box=>box.closest('label').textContent.includes('West lantern.'))),'newer checked source after reload');
    await revise(run,draft,'West again.');await saved(run,'West again.');assert.deepEqual(await sent(run),['West lantern.']);

    await choose(run,'North lantern.');await saveFromB('East lantern.','East revision.');
    await click('#ai-questions');await dialog();
    const before=await run(()=>sourceRequests.length);
    assert.ok(await run(()=>['East lantern.','North lantern.'].every(value=>document.querySelector('#modal-root').textContent.includes(value))));
    await click('#modal-root [data-act=cancel]');assert.equal(await run(()=>sourceRequests.length),before);
    await revise(run,draft,'My pending north.');await dialog();await click('#modal-root [data-act=window-sources]');
    await saved(run,'My pending north.');assert.deepEqual(await sent(run),['North lantern.']);

    await choose(run,'West lantern.');await saveFromB('East lantern.','Another east revision.');
    await click('#ai-questions');await dialog();
    await saveFromB('South lantern.','Latest south revision.');
    const beforeStale=await run(()=>sourceRequests.length);
    await click('#modal-root [data-act=saved-sources]');
    await poll(()=>run(()=>[...document.querySelectorAll('.toast-message')].some(el=>el.textContent===TAUI.t('草稿已在另一窗口更新，请重新打开。'))),'stale dialog rejected');
    assert.equal(await run(()=>sourceRequests.length),beforeStale);
    await run(()=>{window.modelReply={questions:['At what time?']};});await click('#ai-questions');await dialog();
    await click('#modal-root [data-act=saved-sources]');
    await poll(()=>run(count=>sourceRequests.length===count+1 && !NIJANStudio.running(),beforeStale),'accepted current selection');
    assert.deepEqual(await sent(run),['South lantern.']);
  }finally{second.destroy();}
  console.log('Two editing windows preserve the saved source revision, compare pending choices and reject a superseded decision before any model request.');
});
