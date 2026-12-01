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
    daily.timeline={notes:[{id:'n',title:'Local note',body:'Original note text.'}],beats:[{id:'b',title:'Local event',summary:'Original event.'}]};
    daily.graph={nodes:[{id:0,label:'North'},{id:'00',label:'South'}],edges:[{id:7,from:0,to:'00',label:'Road'}]};
    daily.memoryHtml='<section>Local memory</section>';
    await TAUI.commitLibrary(TAStore.verify(daily),[],true);TAUI.renderStage();
    const portrait=color=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
      const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,2,2);return canvas.toDataURL('image/png');
    };
    const library=TAStore.verify({
      characters:[{id:0,name:'Iris <A>',embeddedBookId:0,avatarAssetId:0},{id:'00',name:'Iris <A>',embeddedBookId:0,avatarAssetId:'00'}],
      assets:[{id:0,name:'First portrait',kind:'avatar',dataUrl:portrait('red')},
        {id:'00',name:'Second portrait',kind:'avatar',dataUrl:portrait('blue')}],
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
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-status]').textContent===
    TAUI.t('rehearse.matched')+' '+TAUI.t('rehearse.reviewItems',{count:1})));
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
  assert.ok(await run(()=>document.querySelector('[data-rehearsal-status]').textContent.startsWith(TAUI.t('rehearse.different')) &&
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
  const fields=['timeline.notes','timeline.beats','graph.nodes','graph.edges','memoryHtml'];
  const material=lib=>[lib.timeline.notes,lib.timeline.beats,lib.graph.nodes,lib.graph.edges,lib.memoryHtml];
  const keys=()=>run(()=>document.querySelector('[data-rehearsal-omitted]')?.dataset.rehearsalOmitted.split(' ') || []);
  const preview=async data=>{
    await file(data,'verify-manuscripts.json');await click('#load-backup');
    await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'file restore choices available');
    return run(()=>document.querySelector('#modal-root [data-replace-omissions]')?.textContent || '');
  };
  const template=await run(()=>TAFormats.backupOf(TAStore.verify(TAStore.emptyLibrary()),null));
  const absent=structuredClone(template);
  for(const key of ['graph','timeline','memoryHtml'])delete absent.library[key];
  const partial=structuredClone(template);
  delete partial.library.timeline.beats;delete partial.library.graph.nodes;
  await start(template);await state('complete');
  assert.deepEqual((await keys()).filter(k=>fields.includes(k)),[]);
  for(const kind of fields)assert.ok(await checkCount(kind,0),'explicitly empty '+kind);
  assert.equal(await preview(template),'');await click('#modal-root [data-act=no]');
  await start(partial);await state('complete');
  assert.deepEqual((await keys()).filter(k=>fields.includes(k)),['timeline.beats','graph.nodes']);
  let warning=await preview(partial);
  assert.ok(warning.includes('Plot beats × 1') && warning.includes('Relationship graph nodes × 2'));
  assert.doesNotMatch(warning,/Journal notes|Relationship graph edges|HTML memory/);
  await click('#modal-root [data-act=no]');
  await start(absent);await state('complete');assert.deepEqual((await keys()).filter(k=>fields.includes(k)),fields);
  warning=await preview(absent);
  for(const expected of ['Journal notes × 1','Plot beats × 1','Relationship graph nodes × 2','Relationship graph edges × 1','HTML memory × 1'])
    assert.ok(warning.includes(expected),expected);
  await click('#modal-root [data-act=no]');assert.deepEqual(await daily(),before);
  await preview(absent);await click('#modal-root [data-act=merge]');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'merge read back');
  assert.deepEqual(material((await daily()).library),material(before.library),'merging preserves all omitted manuscripts');
  await preview(absent);await click('#modal-root [data-act=replace]');
  await wait(()=>TAUI.state.lib.characters.length===0 && TAUI.state.save==='saved','replace the library with the same incomplete file');
  await open('backup');assert.deepEqual(material((await daily()).library),[[],[],[],[],''],'the explicitly approved replacement survives restart');
  const legacy={atelier:'tavern-atelier',libraryVersion:1,library:{characters:[],worldBooks:[{id:0,name:'Legacy book',entries:[]}]}};
  await start(legacy);await state('complete');
  assert.ok(await checkCount('characters',0));assert.ok(await checkCount('worldBooks',1));
  assert.ok(await run(()=>!document.querySelector('[data-rehearsal-count=drafts]') && !document.querySelector('[data-rehearsal-count=dialogueTests]') &&
    document.querySelector('[data-rehearsal-results]').textContent.includes(TAUI.t('verifyRestore.drafts')) &&
    !document.querySelector('[data-rehearsal-case]')));
  await click('[data-rehearsal-restore]');await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'confirmed legacy restore available');
  await click('#modal-root [data-act=replace]');await wait(()=>TAUI.state.lib.worldBooks[0]?.name==='Legacy book' && TAUI.state.save==='saved','explicit restore committed');
  assert.ok(await run(()=>document.querySelector('[data-backup-rehearsal]').hidden));
  await open('backup');assert.deepEqual(material((await daily()).library),[[],[],[],[],''],'explicit replacement clears omitted material after restart');
  console.log('Backup rehearsal verified readback counts, shared books, affected sources, case verdicts, six locales, cancellation and navigation. Omitted journal, graph and HTML content was distinguished from explicit empty fields across cancellation, merge and a confirmed replacement followed by restart.');
});
