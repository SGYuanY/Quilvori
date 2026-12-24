'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('folder-selection', async ({ open, run }) => {
  await open('characters');
  const result = await run(async () => {
    const paths = { cards: '/bookshelf/first', worlds: '' }, second = '/bookshelf/second', final = '/bookshelf/final';
    let pick = async () => {}, beforeRead = async () => {}, includeBroken = false;
    const picker = () => document.querySelector('#pick-cards').onclick();
    const data = name => new TextEncoder().encode(JSON.stringify({ name, description: 'Synthetic card' }));
    const library = TAStore.emptyLibrary();
    library.characters.push({ id: 'existing', name: 'Local work', description: 'Before scanning' });
    await TAUI.commitLibrary(TAStore.verify(library), [], true);
    window.nijanDesktop = {
      getPaths: async () => ({ ...paths }),
      pick: async () => { await pick(); return { ...paths }; },
      list: async folder => (includeBroken ? ['1.json', '2.json', 'broken.json'] : ['1.json', '2.json']).map(name => ({ name, full: folder + '/' + name })),
      read: async file => {
        await beforeRead(file);
        if (!file.startsWith(paths.cards + '/')) throw Error('The selected folder changed');
        return file.endsWith('/broken.json') ? new TextEncoder().encode('{') : data(file);
      },
    };
    await picker();
    let firstWasRead = false;
    beforeRead = async file => {
      if (file.endsWith('1.json')) firstWasRead = true;
      if (file.endsWith('2.json')) {
        pick = async () => { paths.cards = second; };
        await picker();
      }
    };
    const abandoned = await TAUI.readFolders();
    const afterSwitch = [firstWasRead, abandoned === null, TAUI.state.lib.characters.map(row => row.name),
      Object.keys(TAUI.state.lib.settings.folderImports || {})];
    // Leave the native choice open until every file in the next scan has finished reading.
    const opened = Promise.withResolvers(), allRead = Promise.withResolvers(), answer = Promise.withResolvers();
    let picking;
    pick = async () => { opened.resolve(); await answer.promise; paths.cards = final; };
    beforeRead = async file => {
      if (file.endsWith('2.json')) { picking = picker(); await opened.promise; }
    };
    const running = TAUI.readFolders(null, { onProgress: report => { if (report.cards === 2) allRead.resolve(); } });
    await allRead.promise;
    await new Promise(resolve => setTimeout(resolve, 0));
    answer.resolve(); await picking;
    const pendingResult = await running;
    const afterDialog = [pendingResult === null, TAUI.state.lib.characters.length];

    beforeRead = async file => { if (file.endsWith('2.json')) paths.cards = '/bookshelf/other'; };
    const changedOnDisk = await TAUI.readFolders();
    const afterExternalChange = [changedOnDisk === null, TAUI.state.lib.characters.length];
    pick = async () => { paths.cards = final; };
    await picker();
    TAUI.openAddress('characters.html?field=description#existing');
    function edit(text) {
      const field = document.querySelector('#char-form [data-field=description]');
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    beforeRead = async file => { if (file.endsWith('2.json')) edit('Edited while reading'); };
    const whileEditing = await TAUI.readFolders();
    const afterEdit = [whileEditing === null, TAUI.state.lib.characters[0].description, TAUI.state.lib.characters.length];
    await TAUI.flush();

    // A failed save owns a version. An intervening edit must also invalidate its automatic quota retry.
    beforeRead = async () => {};
    const save = TAStore.save;
    let writes = 0;
    TAStore.save = async (...args) => {
      if (++writes > 1) return save(...args);
      await Promise.resolve();
      edit('Edited during failed save');
      throw new DOMException('Fixture quota', 'QuotaExceededError');
    };
    let failed;
    try { failed = await TAUI.readFolders(); } finally { TAStore.save = save; }
    const afterQuotaEdit = [failed === null, writes, TAUI.state.lib.characters[0].description, TAUI.state.lib.characters.length];
    await TAUI.flush();

    let attempts = 0;
    includeBroken = true;
    pick = async () => {};
    beforeRead = async file => { if (file.endsWith('2.json')) await picker(); };
    TAStore.save = async (...args) => {
      if (++attempts === 1) throw new DOMException('Fixture quota', 'QuotaExceededError');
      return save(...args);
    };
    let normal;
    try { normal = await TAUI.readFolders(); } finally { TAStore.save = save; }
    beforeRead = async () => {};
    const again = await TAUI.readFolders();
    return { afterSwitch, afterDialog, afterExternalChange, afterEdit, afterQuotaEdit, attempts, imported: normal?.cards,
      failures: normal?.failed.map(row => row.name), unchanged: again?.unchanged };
  });
  assert.deepEqual(result.afterSwitch, [true, true, ['Local work'], []]);
  assert.deepEqual(result.afterDialog, [true, 1]);
  assert.deepEqual(result.afterExternalChange, [true, 1]);
  assert.deepEqual(result.afterEdit, [true, 'Edited while reading', 1]);
  assert.deepEqual(result.afterQuotaEdit, [true, 1, 'Edited during failed save', 1]);
  assert.deepEqual([result.attempts, result.imported, result.unchanged], [2, 2, 2]);
  assert.deepEqual(result.failures, ['broken.json']);
  await open('characters');
  assert.deepEqual(await run(() => TAUI.state.lib.characters.map(work => work.name)),
    ['Local work', '/bookshelf/final/1.json', '/bookshelf/final/2.json']);
  assert.equal(await run(() => TAUI.state.lib.characters[0].description), 'Edited during failed save');
  console.log('Changing the native folder after the first file leaves the entire old batch out of the saved library.');

  // E4 uses a fresh set of in-memory files and real confirmation controls.
  const {poll}=require('./desktop-readiness.cjs');
  const wait=(fn,label)=>poll(()=>run(fn),label);
  const click=selector=>run(s=>{
    const node=document.querySelector(s);
    if(!node || node.disabled)throw Error('Missing control '+s);
    node.click();
  },selector);
  const start=async()=>{
    await run(()=>{window.scanResult=TAUI.readFolders(window.scanPaths);});
    await wait(()=>!!document.querySelector('[data-external-changes]'),'external change review');
  };
  const finish=async action=>{
    await click('#modal-root [data-act="'+action+'"]');
    return run(()=>window.scanResult);
  };
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters.push({id:0,name:'Keep',description:'Local'});
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAI18n.save({lang:'en'});
    window.scanPaths={cards:'/fixture/cards',worlds:'/fixture/worlds'};
    window.cardFile={name:'Pilot',description:'First',character_book:{name:'Map',entries:[{content:'A harbor.'}]}};
    window.scanFiles={'/fixture/cards/pilot.json':cardFile,'/fixture/worlds/notes.json':{name:'Notes',entries:[{content:'One'}]}};
    window.nijanDesktop={
      getPaths:async()=>({...scanPaths}),pick:async()=>({...scanPaths}),
      list:async folder=>Object.keys(scanFiles).filter(key=>key.startsWith(folder+'/')).map(full=>({full,name:full.split('/').pop()})),
      read:async key=>new TextEncoder().encode(JSON.stringify(scanFiles[key])),
    };
    await document.querySelector('#pick-cards').onclick();
    await TAUI.readFolders(scanPaths);
    window.originalFiles=JSON.stringify(TAUI.state.lib.settings.folderImports);
    scanFiles['/fixture/cards/pilot.json']={...cardFile,description:'Second'};
    scanFiles['/fixture/worlds/notes.json']={name:'Notes',entries:[{content:'Two'}]};
  });
  const counts=()=>run(()=>[TAUI.state.lib.characters.length,TAUI.state.lib.worldBooks.length,
    JSON.stringify(TAUI.state.lib.settings.folderImports)===originalFiles]);
  await start();
  assert.deepEqual(await run(()=>[document.querySelectorAll('[data-external-changes]').length,
    ...Array.from(document.querySelectorAll('[data-external-choice]'),s=>s.value)]),[1,'skip','skip']);
  assert.ok(await run(()=>Array.from(document.querySelectorAll('[data-external-changes] [data-no-translate]'))
    .some(el=>el.textContent==='pilot.json')));
  const skipped=await finish('apply');
  assert.equal(skipped.skippedChanges,2);assert.deepEqual(await counts(),[2,2,true]);
  assert.ok(await run(()=>document.querySelector('[data-toast-id="folder-import"]').textContent.includes(TAUI.t('folder.skipped',{count:2}))));
  await run(()=>{scanFiles['/fixture/cards/new.json']={name:'Unaffected',description:'New'};});
  await start();await click('[data-external-all="copy"]');
  const cancelled=await finish('cancel');
  assert.deepEqual([cancelled.cards,cancelled.books,cancelled.skippedChanges],[1,0,2]);
  assert.deepEqual(await run(()=>TAUI.state.lib.characters.map(c=>c.name)),['Keep','Pilot','Unaffected']);
  await start();await click('[data-external-all="copy"]');
  await run(()=>{TAUI.state.lib.characters[0].description='Handwritten';TAUI.markDirty('characters',0);});
  assert.equal(await finish('apply'),null);
  await run(()=>TAUI.flush());
  assert.deepEqual(await run(()=>[TAUI.state.lib.characters.length,TAUI.state.lib.characters[0].description]),[3,'Handwritten']);
  await start();await click('[data-external-all="copy"]');
  await run(async()=>{
    const picker=document.querySelector('#pick-cards');
    scanPaths.cards='/other';await picker.onclick();
    scanPaths.cards='/fixture/cards';await document.querySelector('#pick-cards').onclick();
  });
  assert.equal(await finish('apply'),null);
  assert.deepEqual((await counts()).slice(0,2),[3,2]);
  await start();await click('[data-external-all="sync"]');
  await run(()=>{document.querySelector('[data-external-choice="cards"]').value='copy';});
  const copied=await finish('apply');
  assert.deepEqual([copied.cards,copied.books,copied.syncTargets.length],[1,0,1]);
  assert.ok(await run(id=>{
    const lib=TAUI.state.lib,actor=TAStore.byId(lib.characters,id);
    return actor.name.includes(TAUI.t('外部新版')) && actor.description==='Second' &&
      actor.embeddedBookId===lib.characters[1].embeddedBookId &&
      lib.settings.folderImports['/fixture/cards/pilot.json'].id===id;
  },copied.updatedCardId));
  await click('[data-toast-id="folder-import"] .toast-action');
  assert.deepEqual(await run(()=>[TAUI.state.route,TAUI.state.sel.book]),['lore',copied.syncTargets[0].id]);

  // A different world with a matching name is never imported without a choice.
  await run(()=>{
    const data=new DataTransfer();
    data.items.add(new File([JSON.stringify(scanFiles['/fixture/worlds/notes.json'])],'notes.json',{type:'application/json'}));
    document.getElementById('stage').dispatchEvent(new DragEvent('drop',{dataTransfer:data,cancelable:true,bubbles:true}));
  });
  await wait(()=>!!document.querySelector('[data-import-duplicate="same-name"]'),'world name conflict');
  await click('#modal-root [data-act="cancel"]');
  assert.equal((await counts())[1],2);

  const drop=()=>run(()=>{
    const data=new DataTransfer();
    data.items.add(new File([JSON.stringify(cardFile)],'pilot.json',{type:'application/json'}));
    document.getElementById('stage').dispatchEvent(new DragEvent('drop',{dataTransfer:data,cancelable:true,bubbles:true}));
  });
  await run(()=>TAUI.openAddress('characters.html#0'));
  await drop();await wait(()=>!!document.querySelector('[data-import-duplicate="exact"]'),'duplicate card prompt');
  await click('#modal-root [data-act="open"]');
  await wait(()=>TAUI.state.sel.character===TAUI.state.lib.characters[1].id,'open existing card');
  assert.deepEqual((await counts()).slice(0,2),[4,2]);
  await drop();await wait(()=>!!document.querySelector('[data-import-duplicate="exact"]'),'save another copy');
  await click('#modal-root [data-act="copy"]');
  await wait(()=>TAUI.state.lib.characters.length===5 && TAUI.state.save==='saved','independent card copy');
  const copyId=await run(()=>TAUI.state.lib.characters[0].id);
  assert.equal((await counts())[1],2);
  await run(id=>{
    const binding=TALibraryDB.workBinding;
    TALibraryDB.workBinding=async(kind,key)=>kind==='characters' && TAStore.sameId(id,key)?{target:'fixture'}:null;
    try{TAUI.go('backup');}finally{TALibraryDB.workBinding=binding;}
  },copyId);
  await wait(()=>!!document.querySelector('[data-duplicate-works]'),'duplicate works panel');
  await click('[data-duplicate-works] > summary');
  const row='[data-duplicate-group="exact"] [data-duplicate-work="'+copyId+'"]';
  assert.ok(await run(s=>document.querySelector(s+' [data-no-translate]').textContent.includes('#'+TAUI.state.lib.characters[0].id),row));
  assert.equal(await run(s=>document.querySelector(s+' [data-duplicate-bound]')?.textContent===TAUI.t('已绑定同步文件'),row),true);
  const beforeTrash=await run(()=>JSON.stringify(TAUI.state.lib.characters));
  await click(row+' [data-duplicate-remove]');
  await click('#modal-root [data-act="yes"]');
  await wait(()=>TAUI.state.lib.characters.length===4 && !!document.querySelector('[data-toast-id^="removed-characters-"] .toast-action'),'move copy to recycle bin');
  assert.equal(await run(()=>!!document.querySelector('[data-duplicate-works]')),false);
  await click('[data-toast-id^="removed-characters-"] .toast-action');
  await wait(()=>TAUI.state.lib.characters.length===5 && !!document.querySelector('[data-duplicate-works]'),'undo copy removal');
  assert.equal(await run(()=>JSON.stringify(TAUI.state.lib.characters)),beforeTrash);
  await click('[data-duplicate-works] > summary');
  await click(row+' [data-duplicate-open]');
  assert.deepEqual(await run(()=>[TAUI.state.route,TAUI.state.sel.character]),['characters',copyId]);

  // Studio must select a reused work and preserve its linked book.
  await run(()=>{
    NIJANStudio.openFor({kind:'character',cardId:0,fields:['description']});
    const pick=TAUI.pickFile;
    TAUI.pickFile=async()=>{TAUI.pickFile=pick;return new File([JSON.stringify(cardFile)],'pilot.json');};
  });
  await click('#ai-import-card');
  await wait(()=>!!document.querySelector('[data-import-duplicate="exact"]'),'Studio duplicate prompt');
  await click('#modal-root [data-act="open"]');
  await wait(()=>document.querySelector('#ai-status')?.textContent.includes(TAUI.t('已打开库中已有作品')),'Studio reused work');
  assert.deepEqual(await run(()=>[document.querySelector('#ai-card-pick').value,
    document.querySelector('#ai-book-pick').value===String(TAUI.state.lib.characters[0].embeddedBookId),
    TAUI.state.lib.characters.length]),[copyId,true,5]);

  // Reject the first save of a reviewed PNG copy, then refill only its omitted cover.
  await run(async()=>{
    TAUI.go('characters');
    const makePng=color=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=12;
      const context=canvas.getContext('2d');context.fillStyle=color;context.fillRect(0,0,12,12);
      return TAPng.embedChara(Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0)),
        JSON.stringify({name:'Painter',description:'Portrait'}));
    };
    window.scanFiles={'/fixture/cards/painter.png':makePng('red')};
    nijanDesktop.read=async key=>scanFiles[key];
    await TAUI.readFolders(scanPaths);
    scanFiles['/fixture/cards/painter.png']=makePng('blue');
  });
  await start();await click('[data-external-all="copy"]');
  await run(()=>{
    const save=TAStore.save;
    TAStore.save=async()=>{TAStore.save=save;throw new DOMException('Fixture quota','QuotaExceededError');};
  });
  const quota=await finish('apply');
  assert.deepEqual([quota.cards,quota.avatarsOmitted],[1,1]);
  assert.deepEqual(await run(async id=>{
    const lookup=()=>TAStore.byId(TAUI.state.lib.characters,id);
    const pending=lookup().folderAvatarPending;
    const report=await TAUI.readFolders(scanPaths);
    return [pending,report.cards,report.pendingChanges.length,!!lookup().avatarAssetId,TAUI.state.lib.characters.length];
  },quota.updatedCardId),[true,0,0,true,7]);
  console.log('Folder review: default skip, cancel with new files, edits and folder switches, copy and sync, duplicate drop and trash undo verified.');
});
