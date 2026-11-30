'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('relationship-ids',async({open,run,wait,click,input,file,download})=>{
  await open('backup');
  const backup=await run(()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'North'},{id:7,name:'South'},{id:'00',name:'Dock'},
      {id:'first',name:'Rowan'},{id:'second',name:'Rowan'}];
    lib.groups=[{id:0,name:'Party',members:[{characterId:'0',talkativeness:0.2,enabled:false}]}];
    lib.graph={nodes:[{id:0,label:'North',x:100,y:100},{id:7,label:'South',x:230,y:120},
      {id:'00',label:'Dock',x:450,y:300}],edges:[{id:0,from:'0',to:'7',label:'Road'},{id:'00',from:'00',to:7,label:'Canal'}]};
    return TAFormats.backupOf(TAStore.verify(lib),{drafts:[],records:[],versions:[],limits:[]});
  });
  await file(backup,'relationship-ids.json');await click('#load-backup');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'backup replacement');
  await click('#modal-root [data-act=replace]');
  await wait(()=>!!document.querySelector('[data-verification-count]')&&!document.querySelector('#app').inert,'restore readback');
  console.log('Synthetic backup restored.');
  await open('groups');
  assert.equal(await run(()=>document.querySelector('#members strong').textContent),'North');
  const options=await run(()=>[...document.querySelector('#add-member').options].map(o=>o.value));
  assert.ok(!options.includes('0') && options.includes('00'));
  assert.deepEqual(JSON.parse((await download('#export-group')).bytes).members,
    [{name:'North',character_id:'0',talkativeness:0.2,disabled:true}]);
  await run(()=>{document.querySelector('#add-member').value='00';});await click('#add-member-btn');
  // A member arriving after the picker was drawn cannot be added a second time.
  await run(()=>{
    document.querySelector('#add-member').value='7';
    const group=TAUI.state.lib.groups[0];group.members.push({characterId:'7',talkativeness:0.8,enabled:true});
    TAUI.markDirty('groups',group.id);
  });
  await click('#add-member-btn');assert.ok(await run(()=>TAUI.flush()));
  await open('groups');
  assert.deepEqual(JSON.parse((await download('#export-group')).bytes).members.map(m=>[m.name,m.character_id]),
    [['North','0'],['Dock','00'],['South','7']]);
  console.log('Mixed-ID group saved, reopened and exported.');

  await open('graph');
  const line=(edge)=>run(id=>{
    const g=document.querySelector('[data-edge="'+id+'"]'),l=g?.querySelector('line');
    return l ? ['x1','y1','x2','y2'].map(k=>Number(l.getAttribute(k))) : null;
  },edge);
  assert.deepEqual(await line('0'),[100,100,230,120]);assert.deepEqual(await line('00'),[450,300,230,120]);
  await run(()=>document.querySelector('[data-edge="0"]').dispatchEvent(new MouseEvent('click',{bubbles:true})));
  assert.equal(await run(()=>TAUI.state.sel.edge),0);
  const book=JSON.parse((await download('#export-graph')).bytes);
  assert.deepEqual(Object.values(book.entries).map(e=>e.comment),['关系：North → South','关系：Dock → South']);
  await run(()=>{
    const svg=document.getElementById('graph-svg'),node=svg.querySelector('[data-node="0"]'),ctm=svg.getScreenCTM();
    function point(target,type,x,y){
      const p=new DOMPoint(x,y).matrixTransform(ctm);
      target.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:p.x,clientY:p.y,pointerId:1,buttons:type==='pointerup'?0:1}));
    }
    point(node,'pointerdown',100,100);point(window,'pointermove',160,170);point(window,'pointerup',160,170);
  });
  const moved=await line('0');
  assert.ok(Math.abs(moved[0]-160)<2 && Math.abs(moved[1]-170)<2);
  assert.deepEqual(await line('00'),[450,300,230,120]);assert.ok(await run(()=>TAUI.flush()));
  await open('graph');assert.deepEqual(await line('0'),moved);
  assert.deepEqual(await run(async()=>{
    const graph=(await TALibraryDB.readCommittedLibrary()).library.graph;
    return [graph.nodes[0].x,graph.nodes[0].y,graph.edges[0].from,graph.edges[0].to];
  }),[...moved.slice(0,2),'0','7']);
  console.log('Graph endpoints and drag coordinates persisted.');

  await run(async()=>{
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://relationship-fixture.invalid/v1',model:'synthetic',key:'synthetic-value',protocol:'chat'});
    await NIJANModel.flushCredentials();
    window.fetch=async(url,options)=>{
      if(url!=='https://relationship-fixture.invalid/v1/chat/completions')throw Error('Unexpected request');
      const request=JSON.parse(options.body);window.offeredIds=JSON.parse(request.messages.at(-1).content).availableCharacters.map(c=>c.id);
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(window.graphResponse)},finish_reason:'stop'}]}),
        {headers:{'content-type':'application/json'}});
    };
  });
  async function generate(nodes){
    await run(rows=>{window.graphResponse={graph:{nodes:rows,edges:[]}};},nodes);
    await input('[data-assist]','Place the supplied synthetic nodes and preserve their bindings.');
    await click('[data-assist-go]');
    await wait(()=>TATaskActivity.state('create:graph').phase==='ready' && !document.querySelector('[data-assist-preview]').hidden,'AI graph preview');
  }
  async function adopt(){
    await click('[data-assist-apply]');
    await wait(()=>TATaskActivity.state('create:graph').phase==='saved' && !document.querySelector('#app').inert,'AI graph applied');
  }
  await generate([{label:'Rowan',characterId:'second'},{label:'Zero alias',characterId:'0'},{label:'Seven alias',characterId:7},
    {label:'Dock alias',characterId:'00'},{label:'North',characterId:''}]);
  assert.deepEqual(await run(()=>window.offeredIds),[0,7,'00','first','second']);
  await adopt();await generate(['Rowan']);await adopt();
  const bindings=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.graph.nodes.slice(3).map(n=>[n.label,n.characterId]));
  const expected=[['Rowan','second'],['Zero alias',0],['Seven alias',7],['Dock alias','00'],['North',null],['Rowan',null]];
  assert.deepEqual(await bindings(),expected);
  // Removing ID zero after the model's preview must refuse adoption without saving a dangling node.
  await generate(['North']);
  await run(async()=>{
    const lib=TAUI.state.lib,plan=TALibraryActions.plan(lib,'characters',0);
    await TAUI.commitLibrary(TALibraryActions.remove(lib,plan).library);
  });
  await click('[data-assist-apply]');
  await wait(()=>TATaskActivity.state('create:graph').phase==='error','stale zero binding rejected');
  await open('graph');
  expected[1][1]=null;
  assert.deepEqual(await bindings(),expected);
  console.log('Restored group roster, draggable graph endpoints, AI identity resolution and stale-preview rejection passed.');
});
