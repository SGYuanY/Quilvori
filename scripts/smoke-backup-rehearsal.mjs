import assert from 'node:assert/strict';

// Rehearse the actual downloaded backup in the packaged app. Compare the
// complete daily store, including working records and file hints, after cancel.
export async function verifyBackupRehearsal({read,click,download,until}) {
  const dailyState=()=>read(async()=>{
    const data=await TALibraryDB.workingState(true);
    const bytes=new TextEncoder().encode(JSON.stringify(data));
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return {identity:TALibraryDB.identity(),digest:Array.from(new Uint8Array(hash))};
  });
  await click('[data-nav=backup]');
  assert.equal(await read(()=>TAUI.flush()),true);
  const before=await dailyState();
  await read(()=>{
    document.addEventListener('tavern-export',event=>{window.qaBackupFilename=event.detail.filename;},{once:true});
  });
  await click('#save-backup');
  const filename=await until(()=>read(()=>window.qaBackupFilename),'the exported backup filename');
  const text=(await download(filename)).toString('utf8'),packet=JSON.parse(text);
  assert.equal(packet.backupVersion,2);
  const savedCase=packet.library.dialogueTests.find(row=>row.name==='Eastern channel approach');
  assert.ok(savedCase,'the authored dialogue case is present in the download');
  const verifyFile=async(raw,name)=>{
    await read((raw,name)=>{
      const picker=TAUI.pickFile;
      TAUI.pickFile=async()=>{
        TAUI.pickFile=picker;
        return new File([raw],name,{type:'application/json'});
      };
    },raw,name);
    await click('#verify-backup');
    await until(()=>read(expected=>{
      const panel=document.querySelector('[data-backup-rehearsal]');
      if(panel?.querySelector('[data-rehearsal-file]')?.textContent!==expected)return false;
      if(panel.dataset.rehearsalState==='error')throw Error(panel.querySelector('[data-rehearsal-status]').textContent);
      return panel.dataset.rehearsalState==='complete';
    },name),'the temporary restore and its independent readback');
  };
  await verifyFile(text,filename);
  const counts=await read(()=>['characters','worldBooks','assets','chats','drafts','dialogueTests'].map(key=>{
    const counter=document.querySelector('[data-rehearsal-count="'+key+'"]');
    return counter ? Number(counter.textContent) : null;
  }));
  assert.deepEqual(counts,[packet.library.characters.length,packet.library.worldBooks.length,packet.library.assets.length,
    packet.library.chats.length,packet.workState.drafts.length,packet.library.dialogueTests.length]);
  await read(()=>{document.querySelector('[data-rehearsal-list=cases]').open=true;});
  await until(()=>read(id=>Array.from(document.querySelectorAll('[data-rehearsal-case]')).some(row=>
    row.dataset.rehearsalCase===String(id) && row.dataset.verdict==='pass'),savedCase.id),'the reloaded book passes its saved dialogue case');
  await click('[data-rehearsal-restore]');
  await until(()=>read(()=>!!document.querySelector('#modal-root [data-act=replace]')),'restore options for the verified file');
  await click('#modal-root [data-act=no]');
  assert.deepEqual(await dailyState(),before);

  // Readback can match the file even when its references or image bytes are unusable.
  const partial={
    characters:[{id:'pilot',name:'Pilot',avatarAssetId:'bad-portrait'}],
    assets:[{id:'bad-portrait',kind:'avatar',name:'Empty portrait',dataUrl:''}],
    groups:[{id:'crew',name:'Crew',members:[{characterId:'missing-pilot'}]}],
    graph:{nodes:[{id:'port',label:'Port'}],edges:[{id:'tide',from:'port',to:'missing-pier'}]},
    timeline:{notes:[{id:'arrival',title:'Arrival',chatId:'missing-voyage'}]},
  };
  await verifyFile(JSON.stringify(partial),'old-manuscripts.json');
  const omitted=await read(()=>document.querySelector('[data-rehearsal-omitted]').dataset.rehearsalOmitted.split(' '));
  assert.ok(['worldBooks','memoryHtml','timeline.beats'].every(key=>omitted.includes(key)));
  assert.ok(!omitted.includes('timeline.notes') && !omitted.includes('graph.edges'));
  await read(()=>{document.querySelector('[data-rehearsal-list=attention]').open=true;});
  const references=await until(()=>read(()=>document.querySelector('[data-rehearsal-list=attention] li') &&
    document.querySelector('[data-rehearsal-list=attention]').innerText),'actionable reference and image findings');
  for(const id of ['bad-portrait','missing-pilot','missing-pier','missing-voyage'])assert.ok(references.includes(id),id);
  await click('[data-rehearsal-restore]');
  await until(()=>read(()=>!!document.querySelector('#modal-root [data-act=replace]')),'review missing local works');
  assert.ok(await read(()=>document.querySelector('[data-replace-omissions]')?.textContent.includes(TAUI.t('世界书'))));
  await click('#modal-root [data-act=no]');
  assert.deepEqual(await dailyState(),before);
  console.log('The shipped app rehearsed its own download and an incomplete older file, identified unusable references and portraits, and kept the daily store intact after cancelling both restores.');
}
