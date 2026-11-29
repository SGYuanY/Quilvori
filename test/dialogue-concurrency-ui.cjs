'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {waitForWorkbench}=require('./desktop-readiness.cjs');

suite('dialogue-concurrency',async({open,run,wait,click,win})=>{
  await open('lore');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    const card={id:0,name:'Ferryman'},book={id:0,name:'Quay',entries:[{id:0,comment:'Crossing',keys:['ferry'],content:'Ferries depart.'}]};
    lib.characters=[card];lib.worldBooks=[book];
    lib.dialogueTests=[{id:0,name:'Ferry scene',bookId:0,dialogue:'Which ferry?',budget:512,scanDepth:3,recursion:false,
      expectations:[{id:0,name:'Crossing',active:true}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    const request={...TAPairReview.manuscripts(card,book,null),intent:'revise',instruction:'Clarify this line.',language:'en'};
    const result=TAPairReview.validate({summary:'Clarify the ferry schedule.',suggestions:[{title:'Name the pier',advice:'Give the starting point.',
      sources:[{target:'entry',id:0,field:'content',quote:'Ferries depart'}],
      changes:[{target:'entry',id:0,field:'content',value:'Ferries depart from North Pier.'}]}]},request);
    const plan=TAPairReview.proposal(lib,request,result,TAStore.uid);
    sessionStorage.setItem('realmweave-studio.v2',JSON.stringify({mode:'pair',cardId:0,bookId:0,
      pairSelection:{cardId:0,bookId:0,entries:null,note:'',manualBook:false},plans:[plan]}));
  });
  await open('lore');
  async function selectCase(){
    await run(()=>{document.querySelector('[data-context=trigger]').open=true;});
    await wait(()=>!!document.querySelector('[data-dialogue-case]'),'case editor');
    await run(()=>{const select=document.querySelector('[data-dialogue-case]');select.value='0';select.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  await selectCase();
  assert.equal(await run(async()=>{
    const item=TAUI.state.lib.worldBooks[0];
    item.description='This tab has a queued save.';TAUI.markDirty('worldBooks',0);
    const saving=TAUI.flush();
    await TALibraryDB.assertCurrent();
    return saving;
  }),true,'a check waits for this window’s own save');
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=pass]'),'original case passes');

  const writer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const other=(fn,...args)=>writer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try{
    await writer.loadFile(path.join(__dirname,'..','lore.html'));
    await waitForWorkbench(other,'lore');
    // Give the other window a turn after evaluation but before publication.
    // Both revision checks still read the actual shared IndexedDB.
    await run(()=>{
      const check=TALibraryDB.assertCurrent;
      let calls=0;
      TALibraryDB.assertCurrent=async()=>{
        if(++calls===2){
          await new Promise(resolve=>{window.resumeReport=resolve;});
          TALibraryDB.assertCurrent=check;
        }
        return check();
      };
    });
    await click('[data-dialogue-run]');
    await wait(()=>typeof window.resumeReport==='function','publication guard after the calculation');
    assert.equal(await other(async()=>{
      TAUI.state.lib.worldBooks[0].entries[0].keys=['bridge'];TAUI.markDirty('worldBooks',0);
      return TAUI.flush();
    }),true);
    await run(()=>window.resumeReport());
    await wait(()=>!!document.querySelector('[data-dialogue-report] [role=alert]') && !document.querySelector('[data-dialogue-report] [data-verdict]'),
      'an outdated run cannot publish its old pass');
    assert.equal(await run(async()=>{try{await TALibraryDB.assertCurrent();return null;}catch(error){return error.code;}}),'library-revision');
    await click('[data-dialogue-run]');
    await wait(()=>!!document.querySelector('[data-dialogue-report] [role=alert]') && !document.querySelector('[data-dialogue-report] [data-verdict]'),
      're-running a stale world editor does not show a pass');
    await click('[data-nav=studio]');
    await wait(()=>!!document.querySelector('[data-dialogue-proposal="0"] summary'),'original joint proposal still available');
    await click('[data-dialogue-proposal="0"] summary');
    await wait(()=>!!document.querySelector('[data-dialogue-proposal] [role=alert]') && !document.querySelector('[data-dialogue-proposal] [data-verdict]'),
      'the pre-adoption report also rejects the stale manuscript');
  }finally{writer.destroy();}
  await open('lore');await selectCase();
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=fail]'),'the reopened book shows the actual missed trigger');
  console.log('World-editor and AI-proposal reports guard their manuscripts against other windows before and after testing.');
});
