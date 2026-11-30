import assert from 'node:assert/strict';

const name='Eastern channel approach',keyword='eastern channel';
const dialogue='Guide us through the eastern channel.';

export async function verifySavedDialogue({read,click,edit,waitFor,until},mode,bookName) {
  async function selectNamed(selector,label) {
    await read((selector,label)=>{
      const select=document.querySelector(selector),option=[...select.options].find(item=>item.text===label);
      if(!option)throw Error('Missing '+label+' in '+selector);
      if(select.value!==option.value){
        select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));
      }
    },selector,label);
  }
  if(!await read(()=>!!document.querySelector('#book-select')))await click('[data-nav=lore]');
  await waitFor('#book-select');await selectNamed('#book-select',bookName);
  await until(()=>read(name=>document.querySelector('[data-book-field=name]')?.value===name,bookName),'the saved dialogue’s world book');
  if(mode==='edit'){
    await waitFor('#keys .chip-input');
    if(!await read(()=>document.querySelector('#keys').closest('.fold').classList.contains('on')))
      await click('#lore-editor [data-fold=keys] .fold-name');
    await edit('#keys .chip-input',keyword);
    await read(()=>document.querySelector('#keys .chip-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    await waitFor('#keys .chip');
  }
  await read(()=>{document.querySelector('[data-context=trigger]').open=true;});
  await waitFor('[data-dialogue-case]');
  if(mode==='edit'){
    await edit('[data-dialogue-name]',name);
    await edit('#lore-sample',dialogue);
    await edit('[data-dialogue-budget]','432');
    await edit('[data-dialogue-depth]','3');
    await click('.dialogue-expect > summary');
    await waitFor('[data-dialogue-expect]');
    await read(()=>{
      const selects=document.querySelectorAll('[data-dialogue-expect]');
      if(selects.length!==1)throw Error('Expected the single newly authored world-book entry');
      selects[0].value='on';selects[0].dispatchEvent(new Event('change',{bubbles:true}));
    });
    await click('[data-dialogue-save]');
    await until(()=>read(name=>document.querySelector('[data-dialogue-case]').selectedOptions[0]?.text===name &&
      !document.getElementById('app').inert,name),'dialogue case committed through the editor');
  }else{
    assert.equal(mode,'reopen');
    await selectNamed('[data-dialogue-case]',name);
    assert.deepEqual(await read(()=>[
      document.querySelector('[data-dialogue-name]').value,document.querySelector('#lore-sample').value,
      document.querySelector('[data-dialogue-budget]').value,document.querySelector('[data-dialogue-depth]').value,
    ]),[name,dialogue,'432','3']);
    await click('[data-dialogue-run]');
    await until(()=>read(()=>{
      const row=document.querySelector('[data-dialogue-case-result]');
      return row?.dataset.verdict==='pass' && row.dataset.dialogueCaseResult===document.querySelector('[data-dialogue-case]').value;
    }),'the reopened case meets its positive trigger expectation');
    console.log('The saved dialogue, scan settings and expected world-book trigger survived a packaged-app restart.');
  }
  const caseId=await read(()=>document.querySelector('[data-dialogue-case]').value);
  await click('[data-impact-open=entry]');
  await waitFor('[data-entry-impact][data-impact-state=current]');
  const related=await read(()=>Array.from(document.querySelectorAll('[data-impact-target=cases]'),el=>el.dataset.impactId));
  assert.deepEqual(related,[caseId],'the packaged entry links to the saved case for this book');
  await click('[data-dialogue-run-affected]');
  await until(()=>read(id=>{
    const results=document.querySelectorAll('[data-dialogue-impact-report] [data-dialogue-case-result]');
    return results.length===1 && results[0].dataset.dialogueCaseResult===id && results[0].dataset.verdict==='pass';
  },caseId),'the affected-only report in the packaged application');
  await click('[data-impact-target=cases]');
  await until(()=>read(id=>!document.querySelector('#modal-root.show') &&
    document.querySelector('[data-dialogue-case]')?.value===id && document.activeElement?.hasAttribute('data-dialogue-case'),caseId),
    'the saved dialogue opened from its entry');
  if(mode==='edit'){
    const revision=await read(()=>TALibraryDB.assertCurrent());
    await click('#del-entry');await waitFor('#modal-root [data-dialogue-run-affected]');
    await click('#modal-root [data-dialogue-run-affected]');
    await until(()=>read(id=>{
      const row=document.querySelector('[data-dialogue-impact-report] [data-dialogue-case-result]');
      return row?.dataset.dialogueCaseResult===id && row.querySelector('[data-dialogue-status=pass]') &&
        !!row.querySelector('[data-dialogue-status=review]');
    },caseId),'the proposed deletion reports the missing expectation against the current passing manuscript');
    await click('#modal-root [data-act=no]');
    assert.equal(await read(()=>TALibraryDB.assertCurrent()),revision,'canceling the packaged preview must preserve the library revision');
  }
  console.log('Entry impact found the expected saved case and reran it in the shipped application ('+mode+').');
  await click('[data-nav=home]');await waitFor('.collection-home');
}
