'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('v1165-cliche-radar',async({win,open,run,wait,click,input})=>{
  const network=[],errors=[];
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url);
    if(outside)network.push(url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy/i.test(message))errors.push(message);
  });
  const radar='[data-cliche-radar]',action=name=>'[data-radar-action="'+name+'"]';
  const chat=name=>'[data-playtest-action="'+name+'"]';
  const history=()=>run(()=>sessionStorage.getItem('quilvori-playtest.v1'));
  const originals=()=>run(()=>JSON.stringify([TAUI.state.lib.characters,TAUI.state.lib.worldBooks]));
  const choose=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);
    el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const ready=async kind=>{
    await wait(k=>document.querySelector('[data-cliche-radar]')?.dataset.clicheRadar===k,'radar in '+kind,kind);
    if(!await run(s=>document.querySelector(s).open,radar))await click(radar+' > summary');
    await wait(()=>!!document.querySelector('[data-radar-total]'),'local analysis');
  };
  const total=async expected=>{
    const actual=await run(()=>document.querySelector('[data-radar-total]')?.dataset.radarTotal);
    assert.equal(actual,String(expected),await run(()=>document.querySelector('[data-cliche-radar]')?.innerText));
  };
  const marks=()=>run(()=>[...document.querySelectorAll('[data-cliche-radar] mark')].map(el=>{
    if(!el.hasAttribute('data-no-translate') || !el.closest('blockquote[data-no-translate]'))throw Error('Translated a manuscript');
    return el.textContent;
  }));
  const draft=async()=>{
    await click(action('draft'));
    return run(()=>document.querySelector('pre[data-radar-draft][data-no-translate]').textContent);
  };
  async function narrow(){
    win.setContentSize(360,850);
    await wait(()=>innerWidth<=365,'narrow viewport');
    const layout=await run(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const box=document.querySelector('[data-cliche-radar]');
      return [box,...box.querySelectorAll('div,button,section,article,pre,blockquote')].filter(el=>
        el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]);
    });
    assert.deepEqual(layout,[]);
    win.setContentSize(1280,900);
    await wait(()=>innerWidth>1000,'restore viewport');
  }
  await open('studio');
  await run(async()=>{
    await NIJANModel.ready;
    TAI18n.save({lang:'zh'});TAI18n.apply();
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'Mara',description:'🌕 瞳孔骤缩。 “心头一紧” {{// 呼吸一滞}}。 CAFE\u0301',
      lockedFields:['description'],first_mes:'The lantern.',alternate_greetings:['呼吸一滞'],embeddedBookId:'0',
      tags:['心头一紧'],stMetadata:{extensions:{vendor:{unknown:0}}}}];
    lib.worldBooks=[{id:0,name:'Dock',entries:[
      {id:0,comment:'灯塔',content:'IN THAT MOMENT, the bell rang.',keys:[],lockedFields:['content'],stExtensions:{vendor:true}},
      {id:'00',comment:'心头一紧',content:'就在这时 <status>心头一紧</status>',keys:[]},
    ]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    window.copiedDraft='';
    TAUI.copyText=async text=>{window.copiedDraft=text;};
    window.radarScans=0;window.replies=0;window.pairScans=0;
    const scanMany=TAClicheRadar.scanMany;
    TAClicheRadar.scanMany=(...args)=>{window.pairScans++;return scanMany(...args);};
    const scan=TATextSpans.scan;
    TATextSpans.scan=(...args)=>{window.radarScans++;return scan(...args);};
    NIJANModel.configured=()=>true;
    NIJANModel.chat=(_messages,{signal})=>new Promise((resolve,reject)=>{
      window.replies++;
      const record={output:'心头一紧',reasoning:'private 就在这时'};
      const before=NIJANModel.recordFor;
      NIJANModel.recordFor=s=>s===signal?record:before(s);
      window.finishReply=text=>{
        NIJANModel.recordFor=before;
        resolve({text,record});
      };
      signal.addEventListener('abort',()=>{NIJANModel.recordFor=before;reject(signal.reason);},{once:true});
      dispatchEvent(new CustomEvent('nijan-task',{detail:record}));
    });
    NIJANStudio.openPair('character','0');
  });
  await wait(()=>!!document.querySelector('[data-cliche-radar=pair]'),'pair controls');
  assert.deepEqual(await run(()=>[document.querySelector('[data-cliche-radar]').open,!!document.querySelector('[data-radar-total]')]),[false,false]);
  assert.equal(await run(()=>window.pairScans),0);
  const initial=await originals();
  await ready('pair');await total(4);
  assert.deepEqual((await marks()).sort(),['瞳孔骤缩','呼吸一滞','IN THAT MOMENT','就在这时'].sort());
  await click('[data-radar-quotes]');await total(5);
  await click('[data-radar-quotes]');await total(4);
  await input('[data-radar-input]','café');await click(action('add'));await total(5);
  assert.ok((await marks()).includes('CAFE\u0301'));
  await click('[data-radar-category=custom] '+action('allow'));await total(4);
  assert.deepEqual(await run(()=>JSON.parse(localStorage.getItem('quilvori.cliche-radar.v1'))),
    {ignoreQuotes:true,customTerms:['café'],whitelist:['café']});
  assert.ok(!await run(()=>JSON.stringify(TAUI.state.lib).includes('café')));
  await click(action('restore'));await total(5);
  await click(action('remove'));await total(4);
  await choose('[data-pair-range]','selected');await ready('pair');await total(2);
  await click('[data-pair-entry="0"]');await total(3);
  assert.ok((await marks()).includes('IN THAT MOMENT'));
  await click('[data-pair-entry="00"]');await total(4);
  await click('[data-pair-limit]');await ready('pair');await total(0);
  await click('[data-pair-field=description]');await total(1);
  await click('[data-pair-write-entry="00"]');await total(2);
  assert.deepEqual((await marks()).sort(),['瞳孔骤缩','就在这时'].sort());
  await click('[data-pair-limit]');await ready('pair');await total(4);

  const titles=new Set(),drafts=new Set();
  for(const lang of ['en','ja','ru','ko','th','zh']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await ready('pair');await total(4);
    const [title,translated]=await run(()=>{
      const el=document.querySelector('[data-cliche-radar] > summary');
      return [el.textContent,TAUI.t('套话雷达（本地只读）')];
    });
    assert.equal(title,translated);
    titles.add(title);drafts.add(await draft());
    assert.ok((await marks()).includes('IN THAT MOMENT'));
    if(lang==='ru')await narrow();
  }
  assert.equal(titles.size,6);assert.equal(drafts.size,6);
  const content=await run(()=>document.querySelector('[data-radar-draft]').textContent);
  await click(action('copy'));assert.equal(await run(()=>window.copiedDraft),content);
  assert.equal(await run(()=>TAUI.state.lib.authoringPresets.length),0);
  await click(action('save'));
  await wait(()=>!!document.querySelector('[data-toast-id=cliche-radar-save] .toast-action'),'save receipt');
  assert.deepEqual(await run(()=>TAUI.state.lib.authoringPresets.map(p=>[p.category,p.targetField,p.content])),
    [['style_guide','system_prompt',content]]);
  assert.equal(await originals(),initial);
  await click('[data-toast-id=cliche-radar-save] .toast-action');
  await wait(()=>!TAUI.state.lib.authoringPresets.length,'undo writing snippet');
  assert.equal(await originals(),initial);
  assert.equal(await run(()=>window.replies),0);

  await click('[data-radar-term="zh.pupils"] '+action('allow'));
  await run(()=>NIJANStudio.openPlaytest({kind:'character',id:0}));
  await ready('playtest');await total(0);
  async function begin(regenerate=false){
    if(!regenerate)await input('[data-playtest-input]','心头一紧，就在这时');
    await click(chat(regenerate?'regenerate':'send'));
    await wait(()=>document.querySelector('[data-playtest-live] .playtest-text')?.textContent==='心头一紧','streamed text');
  }
  async function finish(text){
    await run(text=>window.finishReply(text),text);
    await wait(()=>!TAPlaytestPanel.running(),'completed reply');
  }
  await begin();await total(0);
  await finish('<think>secret 心头一紧</think>瞳孔骤缩 <tool_call>private 呼吸一滞</tool_call>');
  await total(0);await click(action('restore'));
  await total(1);assert.deepEqual(await marks(),['瞳孔骤缩']);
  assert.ok(!await run(()=>/secret|private|心头一紧/.test(document.querySelector('[data-cliche-radar]').textContent)));
  const before=await history();
  const scans=await run(()=>window.radarScans);
  await click(action('allow'));await total(0);
  await click(action('restore'));await total(1);
  assert.equal(await run(()=>window.radarScans),scans);
  assert.match(await draft(),/瞳孔骤缩/);
  await narrow();
  assert.equal(await history(),before);
  await begin(true);await total(0);
  await click(chat('stop'));await wait(()=>!TAPlaytestPanel.running(),'cancelled redraw');
  await total(1);assert.deepEqual(await marks(),['瞳孔骤缩']);
  await begin(true);await total(0);
  await finish('呼吸一滞，呼吸一滞。');await total(2);
  assert.deepEqual(await marks(),['呼吸一滞','呼吸一滞']);
  await click(chat('swipe-prev'));await total(1);
  await click(chat('swipe-next'));await total(2);
  await begin();await total(2);
  await finish('就在这时。');await total(3);
  await click(chat('edit-message')+'[data-index="2"]');
  await input('[data-playtest-input]','瞳孔骤缩。');await total(3);
  await click(chat('send'));await total(1);
  assert.deepEqual(await marks(),['瞳孔骤缩']);
  assert.equal(JSON.parse(await history()).session.messages.length,3);
  await click(chat('restart'));await click('[data-act=cancel]');await total(1);
  await click(chat('restart'));await click('[data-act=restart]');
  await wait(()=>document.querySelector('[data-radar-total]')?.dataset.radarTotal==='0','restart drops old counts');
  assert.equal(JSON.parse(await history()).session.messages.length,1);
  assert.equal(await originals(),initial);
  assert.equal(await run(()=>window.replies),4,'only explicitly simulated turns');
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log('Cliché radar passed in both panels, all languages, with local fixtures only.');
});
