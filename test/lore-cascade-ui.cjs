'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('lore-cascade', async ({open, run, wait, click, input, key, win}) => {
  const csp = [];
  win.webContents.on('console-message', ({message}) => {
    if (/content.security.policy|violates.*directive/i.test(message)) csp.push(message);
  });
  await open('lore');
  await run(async () => {
    window.cascadeViolations = [];
    document.addEventListener('securitypolicyviolation', e => cascadeViolations.push(e.effectiveDirective));
    const lib = TAStore.emptyLibrary();
    const row = (id, comment, keys, content, more={}) => ({id,comment,keys,content,enabled:true,position:'before_char',...more});
    lib.worldBooks = [{id:0,name:'Almanac',stBookFields:{token_budget:48},entries:[
      row('b','巡夜',['beacon'],'alpha'), row(0,'设置',['alpha'],'beacon {{outlet::wire}}'),
      row('00','电报',[],'finalmark',{position:'outlet',outletName:'wire'}),
      row('leaf','结尾',['finalmark'],'星'.repeat(50)), row('long','山路',['beacon hill'],''),
      row('i','隐页',[],''), row('up','前言',['opening'],'alpha'), row('off','Disabled',['beacon'],'alpha',{enabled:false}),
    ]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.sel.book = 0;
    TAUI.state.sel.entry = 'b';
    TAUI.renderStage();
  });
  const panel = '[data-context=links]', node = id => '[data-cascade-node="'+id+'"]';
  const chip = key => '[data-cascade-filter="'+key+'"]';
  const graphIds = () => run(() => [...document.querySelectorAll('[data-cascade-node]')].map(n => n.dataset.cascadeNode).sort());
  const selected = id => wait(id => document.querySelector('.cascade-detail')?.dataset.cascadeSelected === id,'selected '+id,id);
  const legacy = panel+' .ctx-body > label.field > select', legacyRows = panel+' .ctx-body > .ctx-edges .ctx-edge';
  const choose = (selector,value) => run((s,v) => {
    const control = document.querySelector(s);
    control.value = v;
    control.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  async function pointerSelect(id) {
    const point = await run(async selector => {
      const n = document.querySelector(selector);
      n.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const r = n.getBoundingClientRect(), x = Math.round(r.x+r.width/2), y = Math.round(r.y+r.height/2);
      if (!n.contains(document.elementFromPoint(x,y))) throw Error('Graph node is not hit-testable at its centre');
      return {x,y};
    },node(id));
    for (const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
    await selected(id);
  }
  await click(panel+' > summary');
  await wait(() => !!document.querySelector('.cascade-viewport svg g[tabindex="0"]'),'interactive SVG');
  assert.deepEqual(await graphIds(),['0','00','b','i','leaf','long','up']);
  assert.deepEqual(await run(() => [document.querySelectorAll('.cascade-edge').length,
    document.querySelectorAll('.cascade-edge[data-cycle=true]').length, document.querySelectorAll('.cascade-edge[data-explicit=true]').length,
    document.querySelector('.cascade-summary').textContent === TAUI.t('cascade.overview',{nodes:7,edges:5,cycles:1}),
    document.querySelectorAll('.cascade-legend li').length]),[5,2,1,true,4]);
  assert.deepEqual(await run(() => [...document.querySelectorAll('.cascade-chip')].map(b => Number(b.textContent.match(/\d+/)[0]))),[7,3,2,5,2,1]);
  for (const [filter,ids] of Object.entries({hub:['0','b','up'],cycle:['0','b'],budgetHot:['0','00','b','leaf','up'],
    collision:['b','long'],island:['i']})) {
    await click(chip(filter));
    assert.deepEqual(await graphIds(),ids);
    assert.equal(await run(s=>document.querySelector(s).getAttribute('aria-pressed'),chip(filter)),'true');
  }
  await click(chip('all'));
  await pointerSelect('b');
  await run(s=>document.querySelector(s).focus(),node('0'));
  key('Return');
  await selected('0');
  const info = await run(() => {
    const d = document.querySelector('.cascade-detail'), list = k => [...d.querySelectorAll('[data-cascade-list='+k+'] li')];
    const book = TAStore.byId(TAUI.state.lib.worldBooks,'0');
    const cost = [0,'b','00','leaf'].reduce((sum,id)=>sum+TAContext.entrySize(TAStore.byId(book.entries,id)).tokens,0);
    return {title:d.querySelector('h4[data-no-translate]').textContent,chain:d.querySelector('.cascade-chain').textContent,
      expected:TAUI.t('cascade.chain',{tokens:cost}),percent:d.querySelector('.cascade-detail-metrics').textContent.includes('%'),
      parents:list('incoming').map(li=>li.querySelector('b').textContent).sort(),children:list('downstream').map(li=>li.textContent).sort(),
      hits:list('outgoing').map(li=>li.querySelector('span[data-no-translate]').textContent).sort(),
      focused:document.activeElement.dataset.cascadeNode, dim:[...document.querySelectorAll('.cascade-node.is-dim')].map(n=>n.dataset.cascadeNode).sort(),
      brightEdges:document.querySelectorAll('.cascade-edge.is-related').length};
  });
  assert.equal(info.title,'设置');
  assert.equal(info.chain,info.expected);
  assert.ok(info.percent);
  assert.deepEqual(info.parents,['前言','巡夜'].sort());
  assert.deepEqual(info.children,['巡夜','电报','结尾'].sort());
  assert.deepEqual(info.hits,['beacon','wire']);
  assert.equal(info.focused,'0');
  assert.deepEqual(info.dim,['i','long']);
  assert.equal(info.brightEdges,5);
  await run(s=>document.querySelector(s).focus(),node('i')); key('Space'); await selected('i');
  assert.deepEqual(await run(()=>[document.querySelector('.cascade-detail h4').textContent,
    document.querySelectorAll('.cascade-detail .cascade-notes [data-flag=island]').length]),['隐页',1]);
  await pointerSelect('0');
  await click('[data-cascade-jump]');
  assert.deepEqual(await run(()=>[TAUI.state.sel.entry,document.querySelector('#lore-editor [data-field=comment]').value,
    document.activeElement.dataset.field,document.querySelector('.ctx-directory-rows .entry.on').dataset.id]),[0,'设置','content','0']);
  await choose(legacy,'0');
  assert.equal(await run(s=>document.querySelectorAll(s).length,legacyRows),2);
  await choose(legacy,'b');
  await click(legacyRows+' button:last-child');
  assert.equal(await run(()=>TAUI.state.sel.entry),0);
  // Restored selections and HTML controls may carry the string form of a numeric ID.
  await run(()=>{TAUI.state.sel.entry='0';});
  await input('#lore-editor [data-field=content]','quiet');
  await wait(()=>document.querySelectorAll('.cascade-edge').length===3 && !document.querySelector('.cascade-edge[data-cycle=true]'),'content edit removes the cycle');
  assert.equal(await run(()=>document.querySelector('.entry[data-id="0"] .ws-entry-snippet').textContent),'quiet');
  assert.equal(await run(s=>document.querySelector(s).value,legacy),'b');
  await choose(legacy,'0');
  await click('#keys .chip');
  await wait(()=>document.querySelectorAll('.cascade-edge').length===1,'keyword removal updates incoming edges');
  assert.equal(await run(s=>document.querySelector(s).value,legacy),'0');
  await click('.ctx-directory-rows [data-toggle="leaf"]');
  await wait(()=>!document.querySelector('.cascade-edge') && document.querySelectorAll('.cascade-node').length===6,'entry toggle updates map');
  assert.ok(await run(()=>document.querySelector('.lore-cascade > .help').textContent === TAUI.t('启用条目之间没有触发连线。仍可选择节点查看用量。')));
  await pointerSelect('i');

  const widths = [];
  for (const lang of ['en','zh','ja','ru','ko','th']) {
    await click('[data-shell=settings]');
    await wait(()=>!!document.querySelector('#set-lang'),'language setting');
    await choose('#set-lang',lang);
    await click('#set-close');
    await wait(lang=>document.documentElement.lang === (lang==='zh'?'zh-CN':lang) &&
      document.querySelector('.nav-import [data-shell=import-book]').textContent === TAUI.t('导入世界书'), 'translated sidebar', lang);
    const buttons = await run(async () => {
      await document.fonts.ready;
      return [...document.querySelectorAll('.nav-import .btn')].map((b,i) => {
        const range = document.createRange();
        range.selectNodeContents(b);
        const lines = [...range.getClientRects()], box = b.getBoundingClientRect();
        return {label:b.textContent, expected:TAUI.t(i?'导入世界书':'导入角色卡'), client:b.clientWidth, scroll:b.scrollWidth,
          visible:b.checkVisibility() && box.width>0 && box.height>0,lines:lines.length,
          fits:lines.every(r=>r.left>=box.left-1 && r.right<=box.right+1 && r.top>=box.top-1 && r.bottom<=box.bottom+1)};
      });
    });
    assert.equal(buttons.length,2);
    for (const b of buttons) {
      assert.equal(b.label,b.expected);
      assert.ok(b.visible && b.fits && b.scroll<=b.client+1,lang+' '+JSON.stringify(b));
      if (lang==='zh') assert.equal(b.lines,1);
    }
    widths.push(lang+' '+buttons.map(b=>b.scroll+'/'+b.client).join(', '));
    assert.equal(await run(()=>document.querySelector('[data-cascade-node="0"] .cascade-node-title[data-no-translate]').textContent),'设置');
  }
  await click('[data-workspace=sidebar]');
  assert.ok(await run(()=>document.querySelector('.shell').classList.contains('nav-collapsed') && !document.querySelector('.nav-import').checkVisibility()));
  await click('[data-workspace=sidebar]');
  assert.ok(await run(()=>document.querySelector('.nav-import').checkVisibility()));
  console.log('Sidebar import buttons (scrollWidth/clientWidth): '+widths.join(' | '));

  const openBook = async (id,entries,budget=2048) => {
    await run(async (id,entries,budget) => {
      const lib = TAStore.emptyLibrary();
      lib.worldBooks = [{id,name:'Map fixture',entries,stBookFields:{token_budget:budget}}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await TASearch.open({kind:'book',id,field:'name',selectOnly:true});
      if (!TAStore.sameId(TAUI.state.sel.book,id)) throw Error('Fixture book was not selected: '+id);
      document.querySelector('[data-context=links]').open=true;
    },id,entries,budget);
  };
  const big = Array.from({length:240},(_,i)=>({id:i,comment:'Row '+i,keys:i===239?[]:['k'+i+'z'],content:i<238?'k'+(i+1)+'z':''}));
  await openBook('large',big);
  await wait(()=>document.querySelectorAll('.cascade-node').length===48,'large book visible cap');
  assert.ok(await run(()=>document.querySelector('.cascade-pager output').textContent.includes('240')));
  await click('.cascade-pager button:last-child');
  assert.equal((await graphIds()).length,48);
  await click(chip('island'));
  assert.deepEqual(await graphIds(),['239']);
  // B06. Count full traversals. Wall-clock thresholds would depend on the
  // machine, and the 48-node drawing limit alone does not bound the scan.
  await run(()=>{
    const analyze=TALoreCascade.analyze;
    window.largeScans=[];
    TALoreCascade.analyze=(book,...rest)=>{
      const started=performance.now();
      const result=analyze(book,...rest);
      if(book.id==='manual-map')largeScans.push({nodes:result.summary.enabled,edges:result.summary.edges,
        ms:Math.round(performance.now()-started)});
      return result;
    };
    window.restoreAnalyze=()=>{TALoreCascade.analyze=analyze;};
  });
  const frames=()=>run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(largeScans.length)))));
  const huge=Array.from({length:5000},(_,id)=>({id,comment:'【船队】手记'+id,content:'潮起潮落。',
    keys:['港口编号'+String(id).padStart(4,'0')],enabled:true}));
  await openBook('manual-map',huge);
  assert.equal(await frames(),0,'B06: expanding a 5,000-entry book defers the full scan');
  const recalculate=panel+' [data-cascade-recalculate]';
  await click(recalculate);
  await wait(()=>document.querySelectorAll('.cascade-node').length===48,'manual graph calculation');
  const stats=await run(()=>largeScans);
  assert.deepEqual(stats.map(s=>[s.nodes,s.edges]),[[5000,0]]);
  for(const text of ['潮起。','潮落。']){
    await input('#lore-editor [data-field=content]',text);
    assert.equal(await frames(),1,'B06: separate edit frames must not traverse the graph');
  }
  assert.ok(await run(q=>document.querySelector(q)?.checkVisibility() && !document.querySelector(q).disabled,recalculate));
  await click('[data-outline-select="1"]');await choose('#outline-enabled','false');await click('#outline-apply');
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[1].enabled===false &&
    document.querySelector('[data-context=links]')?.open,'outline commit with expanded dependencies');
  assert.equal(await frames(),1,'B06: restoring an open map after batch save cannot rerun the graph');
  await click(panel+' > summary');await input('#lore-editor [data-field=content]','风平。');
  assert.equal(await frames(),1,'a collapsed graph stays idle');
  await run(()=>TAUI.flush());
  await openBook('string-zero',[{id:'00',keys:['wire'],content:'message'},{id:'0',comment:'String zero',keys:['start'],content:'wire'}],0);
  await wait(()=>!!document.querySelector('[data-cascade-node="0"]'),'string zero node');
  assert.equal(await frames(),1,'changing books never computes the stale book');
  await run(()=>restoreAnalyze());
  console.log('B06: 5,000 entries, one requested scan ('+stats[0].ms+' ms), no edit, remount, collapse or book-switch scans.');
  await pointerSelect('0');
  assert.ok(await run(()=>document.querySelector('.cascade-detail-metrics').textContent.includes(TAUI.t('预算为 0，跳过占比计算。'))));
  await click('[data-cascade-jump]');
  assert.deepEqual(await run(()=>[TAUI.state.sel.entry,document.querySelector('#lore-editor [data-field=comment]').value,
    document.activeElement.dataset.field]),['0','String zero','content']);
  await openBook('empty',[{id:0,enabled:false,content:'quiet'}]);
  await wait(()=>document.querySelector('.lore-cascade > .help')?.textContent===TAUI.t('启用条目后即可查看热力图。'),'no enabled entries');
  assert.equal((await graphIds()).length,0);
  assert.deepEqual(await run(()=>cascadeViolations),[]);
  assert.deepEqual(csp,[]);
  console.log('Lore Cascade Map: exact totals, five filters, pointer and keyboard, ID 0 editor jumps, reference list, live edits, large books and empty states passed with 0 CSP errors.');
});
