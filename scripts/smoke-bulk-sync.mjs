import assert from 'node:assert/strict';

// Both packaged fixtures have independent file and local changes on one page.
// Leave one individually overridden result for the real apply and readback.
export async function verifyBulkChoices({click,read}) {
  const rows=()=>read(()=>Array.from(document.querySelectorAll('[data-sync-kind]'),row=>{
    const select=row.querySelector('[data-sync-choice]');
    return {key:select.dataset.syncChoice,kind:row.dataset.syncKind,value:select.value,
      sides:Array.from(select.options,option=>option.value)};
  }));
  const original=await rows();
  assert.ok(original.some(row=>row.kind==='disk') && original.some(row=>row.kind==='local'));
  assert.ok(original.every(row=>row.value===row.kind),'single-sided changes start on the changed side');
  let prior=original;
  for(const side of ['local','disk']){
    await click('[data-sync-all='+side+']');
    const current=await rows();
    assert.deepEqual(current.map(row=>row.value),prior.map(row=>row.sides.includes(side)?side:row.value));
    prior=current;
  }
  await read(()=>{
    for(const row of document.querySelectorAll('[data-sync-kind=local]')){
      const select=row.querySelector('[data-sync-choice]');select.value='local';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  assert.deepEqual(await rows(),original,'an individual selection overrides the bulk choice before confirmation');
  console.log('Verified both bulk choices and an individual override for '+original.length+' differences with no unresolved conflicts.');
}
