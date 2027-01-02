'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

function rasterSize(bytes,mime) {
  if (mime==='image/png') return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  assert.equal(mime,'image/jpeg');assert.equal(bytes.readUInt16BE(0),0xffd8);
  for (let i=2;i+9<bytes.length;) {
    assert.equal(bytes[i++],255);
    const marker=bytes[i++];
    if ([0xc0,0xc1,0xc2].includes(marker)) return [bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+3)];
    i+=bytes.readUInt16BE(i);
  }
  throw Error('Missing JPEG dimensions');
}
suite('ai-extract',async({win,open,run,wait,click,input})=>{
  const requests=[],external=[],csp=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, x-goog-api-key, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if (req.method==='OPTIONS') {res.writeHead(204);res.end();return;}
    const chunks=[];for await (const chunk of req) chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    requests.push({url:req.url,body,res});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((req,done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(req.url) && new URL(req.url).origin!==base;
    if (outside) external.push(req.url);
    done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{
    if (level==='error' && /content.security.policy|violates.*directive/i.test(message)) csp.push(message);
  });
  const x=key=>'.extract-dialog [data-x="'+key+'"]', inside=s=>'.extract-dialog '+s;
  const vision='[data-avatar-actions] [data-act="vision-card"]',lore='[data-act="lore-extractor"]';
  const choose=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const value=selector=>run(s=>document.querySelector(s).value,selector);
  const configure=protocol=>run(async(p,b)=>{
    NIJANModel.save({protocol:p,baseUrl:b+(p==='gemini'?'/v1beta':'/v1'),model:'fixture',key:'loopback-only'});
    await NIJANModel.flushCredentials();
  },protocol,base);
  const selected=()=>run(()=>({card:TAStore.byId(TAUI.state.lib.characters,'0'),book:TAStore.byId(TAUI.state.lib.worldBooks,'0')}));
  const ready=()=>poll(()=>run(()=>document.querySelector('[data-x="run"]')?.disabled===false),'request is enabled',600);
  const closed=()=>wait(()=>!document.querySelector('.extract-dialog'),'completed transaction');
  const preview=()=>wait(()=>document.querySelector('[data-x="review"]')?.hidden===false,'field and entry preview');
  async function send() {
    const count=requests.length;await ready();await click(x('run'));
    await poll(()=>requests.length>count,'loopback request');
    return requests[count];
  }
  function reply(request,result,status=200) {
    const text=JSON.stringify(result),url=request.url;
    const payload=status!==200?result:url.includes(':streamGenerateContent')?
      {candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]}:url.endsWith('/messages')?
      {content:[{type:'text',text}],stop_reason:'end_turn'}:url.endsWith('/responses')?
      {status:'completed',output_text:text}:{choices:[{message:{content:text},finish_reason:'stop'}]};
    request.res.writeHead(status,{'Content-Type':'application/json'});request.res.end(JSON.stringify(payload));
  }
  async function filePick(name,content) {
    await run((filename,text)=>{
      const pick=TAUI.pickFile;
      TAUI.pickFile=async accept=>{
        TAUI.pickFile=pick;
        if (accept!=='.txt,.md,text/plain,text/markdown') throw Error('Wrong text picker');
        return new File([text],filename,{type:filename.endsWith('.md')?'text/markdown':'text/plain'});
      };
    },name,content);
    await click(x('import'));
    await wait(n=>document.querySelector('[data-x="filename"]')?.textContent===n,'imported original filename',name);
  }
  async function restore(kind,reason,original) {
    const row=await run(async k=>(await TAHistory.list(k,0))[0],kind);
    assert.equal(row.reason,reason);assert.deepEqual(row.value,original);
    await run(()=>{document.querySelector('.revision-panel').open=true;});
    await wait(()=>document.querySelector('[data-restore]')?.disabled===false,'saved version available');
    await click('[data-restore]');await wait(()=>!!document.querySelector('#modal-root [data-act=yes]'),'restore confirmation');
    await click('#modal-root [data-act=yes]');
    await wait((k,v)=>JSON.stringify(TAStore.byId(TAUI.state.lib[k],0))===JSON.stringify(v),'exact original restored',kind,original);
  }
  try {
    await open('characters');
    await run(async()=>{
      window.extractViolations=[];document.addEventListener('securitypolicyviolation',e=>extractViolations.push(e.effectiveDirective));
      await NIJANModel.ready;TAI18n.save({lang:'en'});
      const canvas=document.createElement('canvas');canvas.width=1440;canvas.height=1440;
      const ctx=canvas.getContext('2d'),pic=ctx.createImageData(canvas.width,canvas.height);
      let seed=17;
      for (let i=0;i<pic.data.length;i+=4) {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        pic.data[i]=seed>>>24;pic.data[i+1]=seed>>>16;pic.data[i+2]=seed>>>8;pic.data[i+3]=255;
      }
      ctx.putImageData(pic,0,0);window.fixturePortrait=canvas.toDataURL();
      const lib=TAStore.emptyLibrary();
      const card={...TACharacterEditor.create(),id:0,name:'馆主 <Ivy>',description:'Original cloak.',personality:'Patient.',
        creator_notes:'PRIVATE NOTES',source:{author:{name:'PRIVATE SOURCE'}},tags:['keeper'],avatarAssetId:'0',embeddedBookId:'0',
        stMetadata:{extra:{vendor:{flags:[0,false,'字']}},extensions:{vendor:'unmodified'}}};
      lib.characters=[card,{...TACharacterEditor.create(),id:'sibling',name:'Sibling'}];
      lib.assets=[{id:0,name:'馆藏.png',kind:'avatar',mime:'image/png',dataUrl:fixturePortrait}];
      lib.worldBooks=[{id:0,name:'Port',description:'Source book',stBookExtensions:{vendor:{keep:0}},
        entries:[{id:0,comment:'Original gate',keys:['gate'],content:'Original text.',stExtensions:{custom:[0,false]}}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.character='0';TAUI.state.cardView='edit';TAUI.go('characters');
    });
    const original=await selected();
    await click(vision);
    assert.ok(await run(()=>!document.querySelector('[data-x=settings]').hidden && document.querySelector('[data-x=run]').disabled));
    await click(x('settings'));await wait(()=>!!document.querySelector('#set-close'),'model settings shortcut');
    await click('#set-close');await wait(()=>document.querySelector('.extract-dialog')?.open,'return from settings');
    await click(x('close'));await closed();
    await configure('gemini');await click(vision);await ready();
    assert.ok(await run(()=>document.querySelector('[data-target=tags]').checked && !document.querySelector('[data-target=personality]').checked));
    await click(inside('[data-target=personality]'));
    await input(x('style'),'Focus on the cloak');
    const suggestion={summary:'Preview <only>',description:'Blue cloak.',personality:'Reserved.',tags:['keeper','blue','bronze']};
    let compressed;
    for (const protocol of ['gemini','anthropic','responses','chat']) {
      await configure(protocol);
      const req=await send(), b=req.body;
      let mime,data,source;
      if (protocol==='gemini') {
        assert.match(req.url,/:streamGenerateContent/);
        const [image,text]=b.contents[0].parts;assert.deepEqual(Object.keys(image),['inlineData']);
        ({mimeType:mime,data}=image.inlineData);source=text.text;
      } else if (protocol==='anthropic') {
        assert.match(req.url,/\/messages$/);
        const [image,text]=b.messages[0].content;assert.equal(image.type,'image');assert.equal(image.source.type,'base64');
        mime=image.source.media_type;data=image.source.data;source=text.text;
      } else {
        const responses=protocol==='responses';
        const [image,text]=(responses?b.input:b.messages)[1].content;
        assert.equal(image.type,responses?'input_image':'image_url');assert.equal(text.type,responses?'input_text':'text');
        const match=/^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(responses?image.image_url:image.image_url.url);
        assert.ok(match);[,mime,data]=match;source=text.text;
      }
      assert.deepEqual(JSON.parse(source),{fields:['description','personality','tags'],style:'Focus on the cloak',name:original.card.name});
      assert.ok(!source.includes('PRIVATE'));const bytes=Buffer.from(data,'base64');
      assert.deepEqual(rasterSize(bytes,mime),[1024,1024]);assert.ok(bytes.length<=2000000);
      assert.match(await run(()=>document.querySelector('[data-x=size]').textContent),new RegExp('1024 × 1024 px · '+bytes.length+' bytes'));
      compressed=bytes.length;
      reply(req,suggestion);await preview();
      assert.ok(await run(()=>document.querySelector('[data-x=items] p[data-no-translate]').textContent==='Preview <only>'));
    }
    const lastScope=await run(()=>NIJANModel.history().at(-1).scope);
    assert.match(lastScope,new RegExp('1024 × 1024 px · '+compressed+' bytes'));assert.doesNotMatch(lastScope,/base64|PRIVATE/);
    await click(inside('[data-field=personality]'));await click(inside('[data-tag="2"]'));
    assert.equal(await run(()=>document.querySelector('[data-review-field=description] [data-after]').textContent),'Original cloak.\n\nBlue cloak.');
    assert.ok(await run(()=>document.querySelector('[data-tag="0"]').disabled));
    await click(x('apply'));await closed();
    const applied=(await selected()).card;
    assert.deepEqual(applied,{...original.card,description:'Original cloak.\n\nBlue cloak.',tags:['keeper','blue'],updatedAt:applied.updatedAt});
    await restore('characters','立绘反推前',original.card);
    assert.ok(await run(()=>TAUI.state.lib.assets.length===1 && TAStore.byId(TAUI.state.lib.assets,'0').dataUrl===fixturePortrait));

    // The temporary picker also works for a card without an asset, rejects renamed SVG, and sniffs empty Windows MIME types.
    await run(()=>TASearch.open({kind:'character',id:'sibling',field:'name',selectOnly:true}));
    await click(vision);assert.ok(await run(()=>document.querySelector('[data-x=run]').disabled));
    await run(()=>{
      const pick=TAUI.pickFile;TAUI.pickFile=async()=>{
        TAUI.pickFile=pick;
        return new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],'fake.png',{type:''});
      };
    });
    await click(x('file'));
    await wait(()=>document.querySelector('[data-x=status]').textContent.includes('PNG') && document.querySelector('[data-x=run]').disabled,'renamed SVG with empty MIME rejected');
    await run(()=>{
      const pick=TAUI.pickFile;TAUI.pickFile=async()=>{
        TAUI.pickFile=pick;
        return new File([Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='),v=>v.charCodeAt(0))],'temporary.gif',{type:''});
      };
    });
    await click(x('file'));const temporary=await send();
    assert.equal(await run(()=>document.querySelector('[data-x=filename][data-no-translate]').textContent),'temporary.gif');
    reply(temporary,{description:'Temporary portrait.'});await preview();await click(x('apply'));await closed();
    assert.ok(await run(()=>TAStore.byId(TAUI.state.lib.characters,'sibling').avatarAssetId===null && TAUI.state.lib.assets.length===1));
    await run(()=>TASearch.open({kind:'character',id:'0',field:'name',selectOnly:true}));
    await click(vision);
    const unsupported=await send();reply(unsupported,{error:{message:'image input is not supported'}},422);
    await wait(()=>document.querySelector('[data-x=status]').textContent.includes('vision model'),'localized unsupported model');
    assert.deepEqual((await selected()).card,original.card);
    const held=await send();
    await run(()=>{TAStore.byId(TAUI.state.lib.characters,'0').description='Concurrent edit';TAUI.markDirty('characters',0);});
    reply(held,{description:'Stale proposal'});await wait(()=>document.querySelector('[data-x=status]').textContent===TAUI.t('sync.staleWork'),'stale vision result');
    assert.equal((await selected()).card.description,'Concurrent edit');await click(x('close'));await closed();

    const beforeMerge=await selected();
    await click(lore);assert.equal(await value(x('card-mode')),'existing');assert.equal(await value(x('book-mode')),'existing');
    assert.equal(await value(x('card-id')),'0');assert.equal(await value(x('book-id')),'0');
    await input(x('source'),'x'.repeat(120001));assert.ok(await run(()=>document.querySelector('[data-x=run]').disabled));
    const rawText='  Ivy keeps the port.\r\nThe bell rings.  ';
    await input(x('source'),rawText);
    const canceled=await send();await click(x('stop'));await ready();
    assert.ok(await run(()=>document.querySelector('[data-x=review]').hidden));canceled.res.end();
    assert.deepEqual(await selected(),beforeMerge);
    const invalid=await send();reply(invalid,{entries:[{comment:'Invalid',content:'x',keys:'invalid'}]});
    await ready();assert.ok(await run(()=>document.querySelector('[data-x=review]').hidden));assert.deepEqual(await selected(),beforeMerge);
    const fileText='\uFEFFIvy keeps the port.\r\nThe bell rings.';
    await filePick('港口.md',fileText);
    const request=await send(), sent=JSON.parse(request.body.messages[1].content);
    assert.deepEqual(sent,{sourceText:'Ivy keeps the port.\nThe bell rings.',character:true,world:true});
    const entries=[{comment:'Harbor',content:'The port opens.',keys:['port'],secondaryKeys:['quay'],category:'location',reason:'A named place.'},
      {comment:'Bell',content:'A bell rings.',keys:['bell'],position:'after_char'}];
    reply(request,{character:{name:'Other',description:'The keeper.',personality:'Guarded.',tags:['keeper','harbor','unused']},entries});
    await preview();await click(x('none'));assert.ok(await run(()=>document.querySelector('[data-x=apply]').disabled));await click(x('all'));
    await click(inside('[data-field=name]'));await click(inside('[data-field=personality]'));await click(inside('[data-tag="2"]'));
    await choose(inside('[data-mode=description]'),'replace');await click(inside('[data-entry="1"] [data-keep]'));
    await choose(inside('[data-entry="0"] [data-position]'),'at_depth');await choose(inside('[data-entry="0"] [data-trigger]'),'constant');
    assert.match(await run(()=>document.querySelector('[data-x=count]').textContent),/Fields selected 2 · Entries selected 1/);
    win.setSize(480,780);
    await wait(()=>{const d=document.querySelector('.extract-dialog');return innerWidth<600 && d.scrollWidth<=d.clientWidth+1 &&
      document.documentElement.scrollWidth<=innerWidth+1;},'narrow extraction dialog and editor fit');
    assert.ok(await run(()=>document.querySelector('[data-entry="0"] legend [data-no-translate]').textContent==='Harbor' &&
      document.querySelector('[data-entry="0"] pre[data-no-translate]').textContent==='The port opens.'));
    await click(x('apply'));await closed();
    const merged=await selected();
    assert.deepEqual(merged.card,{...beforeMerge.card,description:'The keeper.',tags:['keeper','harbor'],updatedAt:merged.card.updatedAt});
    assert.equal(merged.book.name,'Port');assert.deepEqual(merged.book.stBookExtensions,beforeMerge.book.stBookExtensions);
    assert.deepEqual(merged.book.entries.slice(0,-1),beforeMerge.book.entries);
    const added=merged.book.entries.at(-1);
    assert.equal(added.comment,'Harbor');assert.equal(added.position,'at_depth');assert.equal(added.constant,true);
    assert.equal(added.category,'location');assert.equal(added.reason,undefined);
    await restore('characters','长文本拆卡前',beforeMerge.card);
    await run(()=>TASearch.open({kind:'book',id:'0',field:'name',selectOnly:true}));
    await restore('worldBooks','长文本拆卡前',beforeMerge.book);
    await click(lore);assert.equal(await value(x('card-mode')),'none');assert.equal(await value(x('book-id')),'0');
    await input(x('source'),'Only the harbor.');
    const switched=await send();await run(()=>{TAUI.state.sel.book='another';});
    reply(switched,{entries});await wait(()=>document.querySelector('[data-x=status]').textContent===TAUI.t('sync.staleWork'),'switched book blocks preview');
    assert.equal((await selected()).book.entries.length,1);await click(x('close'));await closed();
    await run(()=>TASearch.open({kind:'book',id:0,field:'name',selectOnly:true}));
    await click(lore);await input(x('source'),'Only the harbor.');const changed=await send();
    reply(changed,{entries});await preview();
    await run(()=>{TAStore.byId(TAUI.state.lib.worldBooks,0).description='Later edit';TAUI.markDirty('worldBooks',0);});
    await click(x('apply'));await wait(()=>document.querySelector('[data-x=status]').textContent===TAUI.t('sync.staleWork'),'stale book blocks apply');
    assert.equal((await selected()).book.entries.length,1);await click(x('close'));await closed();

    // An empty world-book page must offer the same importer; keep a pre-existing unrelated card.
    const retained=await run(async()=>{
      const lib=TAStore.emptyLibrary();lib.characters=[structuredClone(TAStore.byId(TAUI.state.lib.characters,'sibling'))];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('lore');return lib.characters[0];
    });
    await click(lore);assert.equal(await value(x('book-mode')),'new');
    await choose(x('card-mode'),'new');assert.ok(await run(()=>document.querySelector('[data-x=link]').checked));
    await filePick('設定.txt','An apprentice visits the harbor.');const create=await send();
    reply(create,{character:{name:'Apprentice',description:'A visitor.',scenario:'At the docks.'},worldBookName:'Harbor guide',entries});
    await preview();await input(inside('[data-card-name]'),'Edited name');await click(inside('[data-field=scenario]'));
    await click(inside('[data-entry="0"] [data-keep]'));await click(x('apply'));await closed();
    const made=await run(()=>{
      const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,TAUI.state.sel.character),book=TAStore.byId(lib.worldBooks,TAUI.state.sel.book);
      return {card,book,retained:TAStore.byId(lib.characters,'sibling'),counts:[lib.characters.length,lib.worldBooks.length],route:TAUI.state.route};
    });
    assert.deepEqual(made.counts,[2,1]);assert.deepEqual(made.retained,retained);assert.equal(made.route,'lore');
    assert.equal(made.card.embeddedBookId,made.book.id);assert.equal(made.card.name,'Edited name');assert.equal(made.card.scenario,'');
    assert.equal(made.book.name,'Harbor guide');assert.deepEqual(made.book.entries.map(row=>row.comment),['Bell']);
    assert.deepEqual(external,[]);assert.deepEqual(csp,[]);assert.deepEqual(await run(()=>extractViolations),[]);
    console.log('AI extraction desktop passed: four loopback image protocols, 1440 → 1024 px ('+compressed+
      ' bytes), temporary GIF, three history restores, cancellation, stale card/book, TXT/Markdown, selective merge and linked creation, narrow layout, 0 external requests, 0 CSP errors.');
  } finally {for (const {res} of requests) res.destroy();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
