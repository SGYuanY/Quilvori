'use strict';
const assert=require('node:assert/strict');
const {unzipSync}=require('fflate');
const suite=require('./desktop-fixture.cjs');

suite('story-turn-records',async({open,click,wait,run,download,input})=>{
  await open('lore');
  const trace=await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary(),gate={version:1,id:'letter',speaker:'Mate',reveal:'Hand over the letter',alternative:'Burn it'};
    lib.worldBooks=[{id:0,name:'Paper Harbor',entries:[
      {id:0,comment:'Captain',keys:[],content:'The captain is alive.',constant:true,stExtensions:{quilvori_story:gate}},
    ]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'}));
    return {format:'quilvori-story-turn',version:1,origin:'captured',evidenceSource:'st-world-info-message',historyStatus:'captured',speaker:'Mate',model:'Fixture',
      turn:3,swipe:0,reply:'I recognize the seal.',messages:[
        {mes:'Have we met?\nAt the harbor?',name:'Mate',is_user:false},
        {mes:gate.reveal,name:'Player',is_user:true,extra:{quilvori_story_event:TAStoryRules.marker(gate,'reveal',gate.reveal)}}
      ],entries:[{world:'Paper Harbor',uid:7,ruleId:gate.id,title:'Captain',status:'eligible',choice:'reveal',turn:2,
        activation:'activated',injection:'confirmed',evidence:'The captain is alive.'}]};
  });
  await wait(()=>document.querySelector('.story-turn-panel summary'),'turn record disclosure');
  await click('.story-turn-panel summary');
  async function upload(record,kind='original'){
    await run((data,kind)=>{
      const input=document.querySelector('[data-story-turn-file="'+kind+'"]'),files=new DataTransfer();
      files.items.add(new File([data],'turn.json',{type:'application/json'}));
      input.files=files.files;input.dispatchEvent(new Event('change'));
    },JSON.stringify(record),kind);
  }
  const archived={...trace};delete archived.evidenceSource;
  await upload(archived);
  await wait(()=>document.querySelector('.story-turn-record')?.textContent.includes('Earlier excerpt (source unverified)'),'legacy excerpt preserved');
  assert.equal(await run(()=>document.querySelector('[data-story-turn-outcome]').textContent.includes('Text confirmed in the prompt')),false);
  await upload(trace);
  await wait(()=>document.querySelector('[data-story-turn-outcome]')?.textContent.includes('Text confirmed in the prompt'),'captured native evidence');
  await upload({...trace,speaker:'Different mate'},'compare');
  await wait(()=>document.querySelector('#toasts')?.textContent.includes('speaker or earlier dialogue differs'),'reject unrelated comparison');
  await upload({...trace,reply:'I will cancel the funeral.'},'compare');
  await wait(()=>document.querySelectorAll('.story-turn-record').length===2,'side by side replies');
  await click('[data-story-turn-save]');
  await wait(()=>TAUI.state.lib.dialogueTests.length===1 && TAUI.state.save==='saved','durable regression case');
  const saved=await run(()=>{
    const lib=TAUI.state.lib, sample=lib.dialogueTests[0];
    return {status:TADialogueTests.run(lib.worldBooks[0],sample).status,events:sample.storyScene.events.length};
  });
  assert.deepEqual(saved,{status:'pass',events:1});
  await click('[data-qc-more]');
  await wait(()=>document.querySelector('#qc-book-more').matches(':popover-open'),'world-book actions');
  const kit=await download('[data-story-kit]');
  const archive=unzipSync(kit.bytes);assert.equal(kit.filename,'Quilvori-ST-story.zip');
  assert.ok(archive['quilvori-story/index.js'].length>0);
  await open('lore');
  assert.equal(await run(()=>TADialogueTests.run(TAUI.state.lib.worldBooks[0],TAUI.state.lib.dialogueTests[0]).status),'pass');
  await run(()=>TADialogueTestPanel.openCase(0,TAUI.state.lib.dialogueTests[0].id));
  await wait(()=>document.querySelector('#lore-hits [data-injection]')?.textContent.includes('The captain is alive.'),'same captured actions in the live injection preview');
  await input('#lore-sample','A different letter.');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-save]').textContent),'Save as a separate text case');
  await click('[data-dialogue-save]');
  await wait(()=>TAUI.state.lib.dialogueTests.length===2 && TAUI.state.save==='saved','separate edited dialogue');
  assert.deepEqual(await run(()=>TAUI.state.lib.dialogueTests.map(row=>Boolean(row.storyScene))),[true,false]);
});
