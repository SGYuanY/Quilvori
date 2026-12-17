'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

suite('draft-save-race',async({open,run,win,wait,click,input})=>{
  await open('index');
  for(const timing of ['overlap','serial']){
    const result=await run(async timing=>{
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      const draft=(description,previous)=>TACreativeBatch.plan(
        NIJANCreation.stageDrafts(TAUI.state.lib,previous?[previous]:[],['character']).virtual,'character',
        {character:{name:'Mapkeeper',description}},{},{batchId:0,inputs:{},previous});
      const first=draft('An archivist.');
      await TAStudioDrafts.keep(first);
      const next=draft('A moonlit atlas on the west shelf.',first);
      TAUI.ensureTheme();
      const initial=TALibraryDB.revision();
      // Fire the debounced save now. One microtask lets it open its IDB transaction
      // without letting any database callbacks or timers run in the overlap case.
      const saving=TAUI.flush();
      if(timing==='serial')await saving;
      else await Promise.resolve();
      const atQueue=[TAUI.state.save,TALibraryDB.revision()-initial];
      await TAStudioDrafts.keep(next,true);
      const saved=await saving;
      const row=await TAStudioDrafts.readCurrent(next);
      return {atQueue,saved,advanced:TALibraryDB.revision()-initial,count:TAStudioDrafts.pending().length,
        updated:row.revision===next.draftRevision && row.revision!==first.draftRevision,
        body:row.plan.result.character.description};
    },timing);
    assert.deepEqual(result,{atQueue:timing==='serial'?['saved',1]:['saving',0],saved:true,advanced:1,
      count:1,updated:true,body:'A moonlit atlas on the west shelf.'});
  }

  // A separate renderer shares the same real database, with a separate in-memory
  // revision and queue. A draft-only edit there does not advance the library head.
  const other=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,
    backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});
  const runOther=(fn,...args)=>other.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try {
    await other.loadFile(path.join(__dirname,'..','index.html'));
    await waitForWorkbench(runOther,'index');
    const before=await run(()=>[TALibraryDB.revision(),TAStudioDrafts.findSaved(0,'character').draftRevision]);
    const newer=await runOther(async()=>{
      const plan=structuredClone(TAStudioDrafts.findSaved('0','character'));
      const original=plan.draftRevision;
      plan.operations[0].value.description=plan.result.character.description='Saved in the second window.';
      await TAStudioDrafts.keep(plan,true);
      return {head:TALibraryDB.revision(),original,revision:plan.draftRevision};
    });
    assert.deepEqual([newer.head,newer.original],before);
    assert.notEqual(newer.revision,newer.original);
    const rejected=await run(async()=>{
      const stale=structuredClone(TAStudioDrafts.findSaved(0,'character'));
      stale.result.character.description='Do not overwrite.';
      const error=await TAStudioDrafts.keep(stale,true).then(()=>null,e=>e.message);
      const row=await TAStudioDrafts.readCurrent(stale);
      return {error,unchanged:stale.draftRevision,revision:row.revision,body:row.plan.result.character.description};
    });
    assert.deepEqual(rejected,{error:'草稿已在另一窗口更新，请重新打开。',unchanged:before[1],
      revision:newer.revision,body:'Saved in the second window.'});
  } finally {other.destroy();}
  console.log('Protected drafts survived overlapping and serial local saves. A separate window’s newer draft was preserved.');
  for(const exercise of require('./studio-draft-safety.cjs')){
    await exercise({open,run,win,wait,click,input});
    console.log('Passed',exercise.name);
  }
});
