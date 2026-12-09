'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

async function checkAssetSelection({open,run,click}){
  await open('assets');
  await run(async()=>{
    const swatch=document.createElement('canvas').toDataURL('image/png');
    const art=(id,kind)=>({id,name:'Picture '+id,kind,mime:'image/png',dataUrl:swatch});
    const lib=TAStore.verify({characters:[{id:0,name:'Reed',expressionAssetIds:['0',0,'00']}],
      assets:[art(0,'expression'),art('00','expression'),art(7,'background')],
      chats:[{id:0,name:'Log',messages:[{name:'Reed',mes:'One line'}]}],settings:{chatBackgroundAssetId:'7'}});
    await TAUI.commitLibrary(lib,[],true);TAUI.renderStage();
  });
  await click('.asset-card[data-id="0"]');await click('[data-filter=avatar]');
  assert.deepEqual(await run(()=>[document.querySelectorAll('.asset-card').length,!!document.querySelector('#del-asset'),TAUI.state.sel.asset]),[0,false,null]);
  await click('[data-filter=background]');assert.ok(await run(()=>!document.querySelector('#set-bg')));
  await click('[data-filter=expression]');await click('.asset-card[data-id="0"]');
  await run(()=>{document.querySelector('#as-exp').value='0';});await click('#set-exp');
  await run(()=>{document.querySelector('#as-exp').value='0';});await click('#set-exp');
  assert.ok(await run(()=>TAUI.flush()));
  await open('assets');
  assert.deepEqual(await run(()=>TAUI.state.lib.characters[0].expressionAssetIds),['0','00']);
  const failed=await run(async()=>{
    const saved=TAUI.pickFile;
    const good=new File([await (await fetch(TAUI.state.lib.assets[0].dataUrl)).blob()],'valid.png',{type:'image/png'});
    const bad=new File(['this PNG is incomplete'],'damaged.png',{type:'image/png'});
    try{
      TAUI.pickFile=async()=>[good,bad];await document.querySelector('[data-kind=avatar]').onclick();
      const counts=[TAUI.state.lib.assets.length,document.querySelector('.toast-error .toast-message')?.textContent.includes(bad.name)];
      TAUI.pickFile=async()=>[good];await document.querySelector('[data-kind=avatar]').onclick();
      return [...counts,TAUI.state.lib.assets[0].name];
    }finally{TAUI.pickFile=saved;}
  });
  assert.deepEqual(failed,[3,true,'valid.png']);
  await open('chat');assert.equal(await run(()=>document.querySelector('#chat-bg').value),'7');
  const background=value=>run(v=>{const el=document.querySelector('#chat-bg');el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},value);
  await background('');await background('7');assert.ok(await run(()=>TAUI.flush()));
  await open('chat');
  assert.deepEqual(await run(()=>[TAUI.state.lib.settings.chatBackgroundAssetId,document.querySelector('#chat-bg').value,
    document.querySelector('#chat-paper').style.backgroundImage.includes('data:image/png'),
    TAUI.state.lib.assets.some(a=>a.name==='damaged.png')]),[7,'7',true,false]);
  const previews=await run(async()=>{
    const asset=TAUI.assetById(7),original=asset.dataUrl;
    const show=url=>{asset.dataUrl=url;TAUI.renderStage();return document.querySelector('#chat-paper').style.backgroundImage;};
    try{
      const rejected=['','data:text/plain,fixture','blob:null/fixture','data:image/png;base64,?','data:image/png',
        ...['"',"'","\\","\n","\u007f"].map(char=>'data:image/svg+xml,test'+char+'image')];
      const cleared=rejected.every(url=>show(url)==='');
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><desc>'+'X'.repeat(33000)+'</desc></svg>';
      const encoded=show('data:image/svg+xml,'+encodeURIComponent('<svg/>'));
      const large=show('data:image/svg+xml;base64,'+btoa(svg));
      const blob=/url\("(blob:[^"]+)"\)/.exec(large)?.[1];
      await Promise.resolve();
      const mounted=blob && (await (await fetch(blob)).text())===svg;
      show('');await Promise.resolve();
      let released=false;
      if(blob)try{await fetch(blob);}catch{released=true;}
      return [cleared,encoded.includes('data:image/svg+xml'),!!mounted,released];
    }finally{show(original);}
  });
  assert.deepEqual(previews,[true,true,true,true],'only local images render and a mounted background owns its preview until removal');
}

async function checkGroupUndo({open,run,wait,click,download}){
  await open('groups');await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.verify({characters:[{id:0,name:'旁白'},{id:1,name:'收藏室'}],groups:[{id:'g',name:'角色卡',members:[{characterId:'0'}]}]});
    await TAUI.commitLibrary(lib,[],true);TAUI.renderStage();
  });
  assert.deepEqual(await run(()=>['#members strong','#group-preview h2','#group-preview li span','#add-member option[value="1"]'].map(s=>document.querySelector(s).textContent)),
    ['旁白','角色卡','旁白','收藏室']);
  await click('#del-group');await click('#modal-root [data-act=yes]');await wait(()=>TAUI.state.lib.groups.length===0,'group deleted');
  await run(()=>TAUI.openAddress('characters.html#0'));await click('[data-act=del]');await click('#modal-root [data-act=yes]');
  await wait(()=>TAUI.state.lib.characters.length===1,'member deleted while group is absent');
  const groupUndo='.toast:not(.toast-leaving)[data-toast-id="removed-groups-g"] .toast-action';
  await click(groupUndo);
  await wait(()=>!!document.querySelector('.toast-warning[data-toast-id="removed-groups-g"] .toast-action'),'undo explicitly waits for the missing character');
  assert.equal(await run(()=>TAUI.state.lib.groups.length),0);
  await click('.toast:not(.toast-leaving)[data-toast-id="removed-characters-0"] .toast-action');
  await wait(()=>TAUI.state.lib.characters.length===2,'restore missing member first');
  await click(groupUndo);await wait(()=>TAUI.state.lib.groups.length===1,'retry the prior undo');
  await open('groups');
  const actual=JSON.parse((await download('#export-group')).bytes);
  assert.deepEqual([actual.name,actual.members[0].character_id,actual.members[0].name],['角色卡','0','旁白']);
}

suite('relationship-ids',async({open,run,wait,click,input,file,download})=>{
  await open('backup');
  const backup=await run(()=>{
    const lib=TAStore.emptyLibrary();
    const swatch=document.createElement('canvas');
    swatch.width=12;swatch.height=8;
    swatch.getContext('2d').fillRect(0,0,12,8);
    lib.assets=[{id:0,name:'North portrait',kind:'avatar',dataUrl:swatch.toDataURL()},
      {id:'scene',name:'Shared background',kind:'background',dataUrl:swatch.toDataURL()}];
    lib.characters=[{id:0,name:'North',avatarAssetId:'0'},{id:7,name:'South',avatarAssetId:0},{id:'00',name:'Dock'},
      {id:'first',name:'Rowan',avatarAssetId:'scene'},{id:'second',name:'Rowan'}];
    lib.groups=[{id:0,name:'Party',members:[{characterId:'0',talkativeness:0.2,enabled:false}]},
      {id:'legacy',name:'Old roster',members:[{characterId:0},{characterId:7,talkativeness:0}]}];
    lib.graph={nodes:[{id:0,label:'North',x:100,y:100},{id:7,label:'South',x:230,y:120},
      {id:'00',label:'Dock',x:450,y:300}],edges:[{id:0,from:'0',to:'7',label:'Road'},{id:'00',from:'00',to:7,label:'Canal'}]};
    return TAFormats.backupOf(TAStore.verify(lib),{drafts:[],records:[],versions:[],limits:[]});
  });
  await file(backup,'relationship-ids.json');await click('#load-backup');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'backup replacement');
  await click('#modal-root [data-act=replace]');
  await wait(()=>!!document.querySelector('[data-verification-count]')&&!document.querySelector('#app').inert,'restore readback');
  console.log('Synthetic backup restored.');
  await open('characters');await click('[data-act=view-gallery]');
  await wait(()=>['0','7'].every(id=>document.querySelector('[data-open-card="'+id+'"] img')?.naturalWidth===12),'both portrait ID spellings resolve');
  assert.equal(await run(()=>document.querySelector('[data-open-card="00"] img')!==null),false);
  await click('[data-open-card="0"]');
  await wait(()=>document.querySelector('[data-preview-face] img')?.naturalWidth===12,'selected card portrait decoded');
  assert.deepEqual(await run(()=>({
    selected:document.querySelector('[data-field=avatarAssetId]').value,
    reference:TAUI.state.lib.characters[0].avatarAssetId,
    preview:document.querySelector('[data-preview-face] img')?.naturalWidth,
    talk:document.querySelector('[data-field=talkativeness]').value,
  })),{selected:'0',reference:'0',preview:12,talk:'0.5'});
  await click('[data-act=view-gallery]');await click('[data-open-card=first]');
  assert.equal(await run(()=>document.querySelector('[data-field=avatarAssetId]').value),'scene');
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
  await click('.pick[data-id=legacy]');
  const displayed=()=>run(()=>[...document.querySelectorAll('#members [data-m=talk]')].map(el=>({
    value:Number(el.value),label:el.parentElement.querySelector('.field-label').textContent.split(' ').at(-1),
  })));
  assert.deepEqual(await displayed(),[{value:0.5,label:'0.50'},{value:0,label:'0.00'}]);
  assert.deepEqual(await run(()=>[...document.querySelectorAll('#group-preview li')].map(el=>el.textContent.split(' · ').at(-1))),['0.50','0.00']);
  assert.deepEqual(JSON.parse((await download('#export-group')).bytes).members.map(m=>m.talkativeness),[0.5,0]);
  await input('#members [data-m=talk]','0');assert.ok(await run(()=>TAUI.flush()));
  await open('groups');await click('.pick[data-id=legacy]');
  assert.deepEqual(JSON.parse((await download('#export-group')).bytes).members.map(m=>m.talkativeness),[0,0]);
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
  const drag=await run(()=>{
    const svg=document.getElementById('graph-svg'),node=svg.querySelector('[data-node="0"]');
    const pointer=(type,x=100)=>new PointerEvent(type,{bubbles:true,pointerId:1,clientX:x,clientY:100});
    const transform=node.getAttribute('transform'),errors=[];
    const onError=e=>errors.push(e.message);
    window.addEventListener('error',onError);
    try{
      node.dataset.node='missing';node.onpointerdown(pointer('pointerdown'));node.dataset.node='0';
      svg.getScreenCTM=()=>null;node.onpointerdown(pointer('pointerdown'));delete svg.getScreenCTM;
      for(const end of ['pointercancel','blur']){
        node.dispatchEvent(pointer('pointerdown'));
        svg.getScreenCTM=()=>null;window.dispatchEvent(pointer('pointermove',130));delete svg.getScreenCTM;
        window.dispatchEvent(end==='blur'?new Event('blur'):pointer(end));
        window.dispatchEvent(pointer('pointermove',190));window.dispatchEvent(pointer('pointerup',190));
        if(node.getAttribute('transform')!==transform)return false;
      }
      return errors.length===0;
    }finally{window.removeEventListener('error',onError);delete svg.getScreenCTM;node.dataset.node='0';}
  });
  assert.ok(drag,'matrix and node gaps, pointer cancellation and blur leave the graph at its last valid position');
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
  // Graph models receive names and IDs only for characters explicitly offered on this page.
  assert.deepEqual(await run(()=>TACreationAssist.context('graph',null,'Fixture').availableCharacters),[]);
  for(const id of [0,7,'00','first','second'])await click('[data-cast-character="'+id+'"]');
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
  await checkAssetSelection({open,run,click});
  await checkGroupUndo({open,run,wait,click,download});
  console.log('Mixed-ID asset selection, batch decoding, author names and retryable cross-deletion undo passed.');
});
