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
  await click('[data-nav=home]');await waitFor('.collection-home');
}
