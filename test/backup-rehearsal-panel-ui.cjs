'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('backup-rehearsal-panel',async({open,run,wait,click,file,win})=>{
  await open('backup');
  const packet=await run(async()=>{
    TAI18n.save({lang:'en'});TAI18n.apply();
    const daily=TAStore.emptyLibrary();
    daily.characters=[{id:0,name:'My current character'}];
    daily.worldBooks=[{id:0,name:'My current world',entries:[{id:0,content:'Daily manuscript'}]}];
    await TAUI.commitLibrary(TAStore.verify(daily),[],true);TAUI.renderStage();
    const library=TAStore.verify({
      characters:[{id:0,name:'Iris <A>',embeddedBookId:0,avatarAssetId:0},{id:'00',name:'Iris <A>',embeddedBookId:0,avatarAssetId:'00'}],
      assets:[{id:0,name:'First portrait',kind:'avatar',dataUrl:'data:image/png;base64,AA=='},
        {id:'00',name:'Second portrait',kind:'avatar',dataUrl:'data:image/png;base64,Ag=='}],
      worldBooks:[{id:0,name:'Harbor archive',entries:[{id:0,comment:'Ferry',keys:['ferry'],enabled:true,content:'Private manuscript text.'}]}],
      quickReplySets:[{id:'signal',name:'Quiet signal',replies:[],workSource:{bookId:'0',entryIds:['gone']}}],
      dialogueTests:Array.from({length:27},(_,i)=>({id:'test-'+i,bookId:0,name:'Fixture dialogue '+i,
        dialogue:i===1?'From inland.':'Private ferry conversation.',budget:1024,scanDepth:3,recursion:false,
        expectations:[{id:0,name:'Ferry',active:true}]})),
    });
    return TAFormats.backupOf(library,{drafts:[],versions:[],limits:[],records:[
      {id:'model-log',task:'create:world',label:'Model record',output:'Private model reply.',startedAt:'2028-01-01'}]},
      [{kind:'worldBooks',id:0,name:'Synthetic harbor.json'}]);
  });
  const daily=()=>run(async()=>{const x=await TALibraryDB.workingState(true);return {library:x.library,revision:x.revision,state:x.state,token:x.token};});
  const before=await daily();
  const state=value=>wait(value=>document.querySelector('[data-backup-rehearsal]')?.dataset.rehearsalState===value,'rehearsal '+value,value);
  const start=async (data,name='library.json')=>{await file(data,name);await click('#verify-backup');};
  const checkCount=(kind,n)=>run((kind,n)=>document.querySelector('[data-rehearsal-count="'+kind+'"]')?.textContent===String(n),kind,n);
  const expectList=async key=>{
    await run(key=>{document.querySelector('[data-rehearsal-list="'+key+'"]').open=true;},key);
    await wait(key=>!!document.querySelector('[data-rehearsal-list="'+key+'"] li'),'open rehearsal section '+key,key);
  };
  await start(packet);await state('complete');
  assert.ok(await checkCount('characters',2));assert.ok(await checkCount('worldBooks',1));assert.ok(await checkCount('assets',2));
  assert.ok(await checkCount('dialogueTests',27));assert.ok(await checkCount('drafts',0));assert.ok(await checkCount('records',1));
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-status]').textContent===TAUI.t('rehearse.matched')));
  await expectList('attention');await expectList('shared');await expectList('fileHints');await expectList('cases');
  assert.ok(await run(()=>{
    const panel=document.querySelector('[data-backup-rehearsal]'),shared=panel.querySelector('[data-rehearsal-list=shared]');
    const refs=panel.querySelector('[data-rehearsal-list=attention]').textContent;
    return ['Iris <A> (#0)','Iris <A> (#00)','Harbor archive (#0)'].every(name=>shared.textContent.includes(name)) &&
      ['Quiet signal','gone','Harbor archive'].every(text=>refs.includes(text)) &&
      panel.querySelector('[data-rehearsal-list=fileHints]').textContent.includes('Harbor archive (#0)') &&
      panel.querySelector('[data-rehearsal-case="test-0"]').dataset.verdict==='pass' &&
      panel.querySelector('[data-rehearsal-case="test-1"]').dataset.verdict==='fail' &&
      !panel.textContent.includes('Private ') && !panel.textContent.includes('My current');
  }));
  assert.equal(await run(()=>document.querySelectorAll('[data-rehearsal-case]').length),25);
  await click('[data-rehearsal-list=cases] button');
  assert.deepEqual(await run(()=>[document.querySelectorAll('[data-rehearsal-case]').length,
    document.activeElement.dataset.rehearsalCase]),[27,'test-25']);
  assert.deepEqual(await daily(),before);
  // A file chooser opened on a previous visit must not replace a newer report when it returns.
  await run(()=>{const choose=TAUI.pickFile;TAUI.pickFile=()=>{TAUI.pickFile=choose;
    return new Promise(resolve=>{window.finishOlderPick=()=>resolve(new File(['{}'],'stale-choice.json'));});};});
  await click('#verify-backup');await run(()=>{TAUI.go('home');TAUI.go('backup');});
  await start(packet,'reopened.json');await state('complete');
  await run(()=>window.finishOlderPick());
  assert.equal(await run(()=>document.querySelector('[data-rehearsal-file]').textContent),'reopened.json');

  // Check the readback-difference presentation separately from a content reference or failed expectation.
  await run(()=>{
    const original=TABackupRehearsal.run;
    TABackupRehearsal.run=async(...args)=>{
      TABackupRehearsal.run=original;
      const result=await original(...args);
      result.verification.differences=[{reason:'changed',target:{kind:'characters',id:'00',name:'Iris <A>'},field:'avatarAssetId'}];
      return result;
    };
  });
  await start(packet,'reopened.json');await state('complete');await expectList('differences');
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-status]').textContent===TAUI.t('rehearse.different') &&
    document.querySelector('[data-rehearsal-list=differences]').textContent.includes('Iris <A> (#00)') &&
    document.querySelector('[data-rehearsal-list=differences]').textContent.includes('avatarAssetId') &&
    !document.querySelector('[data-rehearsal-restore]').disabled));

  win.setContentSize(390,780);
  for(const lang of ['en','zh','ja','ru','ko','th']){
    assert.ok(await run(lang=>{
      TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();
      const box=document.querySelector('[data-backup-rehearsal]'),heading=box.querySelector('h3');
      return heading.textContent===TAUI.t('rehearse.title') && heading.textContent!=='rehearse.title' &&
        box.scrollWidth<=box.clientWidth+2 && !/(rehearse|verifyRestore|dialogue|persona)\.[a-z]/.test(box.textContent);
    },lang),'localized narrow rehearsal panel in '+lang);
  }
  win.setContentSize(1280,900);
  await run(()=>{TAI18n.save({lang:'en'});TAI18n.apply();TAUI.go('home');TAUI.go('backup');});
  await state('complete');
  await run(()=>{const pick=TAUI.pickFile;TAUI.pickFile=async()=>{TAUI.pickFile=pick;return null;};});
  await click('#verify-backup');await state('complete');
  await run(()=>{document.querySelector('[data-rehearsal-restore]').focus();document.querySelector('[data-rehearsal-restore]').click();});
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'regular restore preview for the verified file');
  assert.deepEqual(await daily(),before);await click('#modal-root [data-act=no]');
  await wait(()=>document.activeElement.matches('[data-rehearsal-restore]'),'return keyboard focus to restore options');
  assert.deepEqual(await daily(),before);

  // A run can outlive the backup page. Delay just the worker boundary to interact during the write.
  await run(()=>{
    const original=TABackupRehearsal.run;
    TABackupRehearsal.run=(_file,{signal,onProgress})=>{
      TABackupRehearsal.run=original;onProgress({phase:'restore',done:2,total:7});
      return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{
        window.finishRehearsalCleanup=()=>reject(new DOMException('Cancelled','AbortError'));
      },{once:true}));
    };
  });
  await start(packet);await state('running');
  await run(()=>{TAUI.go('home');TAUI.go('backup');});
  assert.deepEqual(await run(()=>{const box=document.querySelector('[data-backup-rehearsal]');return [
    box.dataset.rehearsalState,box.querySelector('progress').value,box.querySelector('progress').max,document.querySelector('#verify-backup').disabled];
  }),['running',2,7,true]);
  await click('[data-rehearsal-cancel]');await state('cancelling');
  await run(()=>window.finishRehearsalCleanup());await state('cancelled');
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-restore]').hidden));
  await click('[data-rehearsal-dismiss]');
  assert.ok(await run(()=>document.querySelector('[data-backup-rehearsal]').hidden && document.activeElement.id==='verify-backup'));

  await start({unrelated:'private invalid payload'});await state('error');
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-status]').textContent===TAUI.t('rehearse.error.invalid') &&
    document.querySelector('[data-rehearsal-restore]').hidden));
  for(const code of ['quota','unavailable','filePage','cleanup','readback']){
    await run(code=>{const original=TABackupRehearsal.run;
      TABackupRehearsal.run=async()=>{TABackupRehearsal.run=original;throw Object.assign(new Error('Raw internal value'),{code});};
    },code);
    await start(packet);await wait(code=>document.querySelector('[data-rehearsal-status]').textContent===TAUI.t('rehearse.error.'+code),'safe localized '+code,code);
  }
  assert.deepEqual(await daily(),before);
  await start({atelier:'tavern-atelier',libraryVersion:1,library:{characters:[]}});
  await state('complete');
  assert.ok(await run(()=>!document.querySelector('[data-rehearsal-count=worldBooks]') &&
    !document.querySelector('[data-rehearsal-count=worldEntries]') && document.querySelector('[data-rehearsal-count=characters]').textContent==='0'));
  const legacy={atelier:'tavern-atelier',libraryVersion:1,library:{characters:[],worldBooks:[{id:0,name:'Legacy book',entries:[]}]}};
  await start(legacy);await state('complete');
  assert.ok(await checkCount('characters',0));assert.ok(await checkCount('worldBooks',1));
  assert.ok(await run(()=>!document.querySelector('[data-rehearsal-count=drafts]') && !document.querySelector('[data-rehearsal-count=dialogueTests]') &&
    document.querySelector('[data-rehearsal-results]').textContent.includes(TAUI.t('verifyRestore.drafts')) &&
    !document.querySelector('[data-rehearsal-case]')));
  await click('[data-rehearsal-restore]');await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'confirmed legacy restore available');
  await click('#modal-root [data-act=replace]');await wait(()=>TAUI.state.lib.worldBooks[0]?.name==='Legacy book' && TAUI.state.save==='saved','explicit restore committed');
  assert.ok(await run(()=>document.querySelector('[data-backup-rehearsal]').hidden));
  console.log('Backup rehearsal verified readback counts, old coverage, shared books, affected sources, case verdicts, six locales, cancellation, navigation and the separately confirmed restore.');
});
