(function(root){
  'use strict';
  const core=()=>root.TALinkedReview,store=()=>root.TAStore,ui=()=>root.TAUI;
  const t=(key,vars)=>ui().t('linked.'+key,vars),tr=key=>ui().t(key);
  const byId=(items,id)=>store().byId(items,id);
  const fieldName=field=>tr(root.NIJANAI.CARD_FIELDS[field]||field);
  const sessions=new Map();
  let owner,receipt;
  function clear(){
    for(const s of sessions.values())s.controller?.abort();
    sessions.clear();owner=undefined;receipt=null;
  }
  function element(tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function authored(tag,text,cls){const node=element(tag,text,cls);node.dataset.noTranslate='';return node;}
  function button(text,attr,click,cls='btn btn-small'){
    const node=element('button',text,cls);node.type='button';node.dataset[attr]='';node.onclick=click;return node;
  }
  function labeled(text,input){
    const node=element('label',null,'field');node.append(element('span',text,'field-label'),input);return node;
  }
  function checkbox(text,attr,checked,onchange){
    const label=element('label',null,'check'),input=element('input');
    input.type='checkbox';input.checked=checked;input.dataset[attr]='';input.onchange=()=>onchange(input.checked);
    label.append(input,authored('span',text));return {label,input};
  }
  const progress=(s,message)=>{s.notice=message;if(s.status?.isConnected)s.status.textContent=message;};
  const fail=(s,error)=>progress(s,ui().t(error.message));
  function works(s){
    const lib=ui().state.lib,book=byId(lib.worldBooks,s.bookId),entry=byId(book?.entries,s.entryId);
    if(owner!==s.identity || root.TALibraryDB.identity()!==owner || !book || !entry)throw Error('linked.stale');
    return {lib,book,entry};
  }
  const related=(lib,id)=>lib.characters.filter(card=>store().sameId(root.TAEntryImpact.cardBook(card),id));
  const exceptions=lib=>lib.settings.linkedReviewExceptions || {};
  const address=(s,p)=>JSON.stringify([String(s.bookId),String(s.entryId),String(p.cardId),p.field,p.index,p.start]);
  // Store a digest only for intentional passages. The comparison never copies
  // private card or entry text into settings, and new text invalidates the decision.
  async function signature(s,p){
    if(!root.crypto?.subtle)throw Error('linked.secure');
    s.sourceHash??=root.TAFileSync.jsonHash([s.change.title,s.change.current]);
    return p.signature??=await root.TAFileSync.jsonHash([await s.sourceHash,p.text]);
  }
  async function isKept(lib,s,p){
    const table=exceptions(lib),direct=table[address(s,p)],moved=table[p.markedAt];
    if(typeof direct!=='string' && typeof moved!=='string')return false;
    const stamp=await signature(s,p);return direct===stamp || moved===stamp;
  }
  function keyOf(p){return JSON.stringify([String(p.cardId),p.field,p.index,p.start]);}
  const textKey=p=>JSON.stringify([String(p.cardId),p.field,p.text]);
  function choice(s,p,checked){
    s.choices.set(keyOf(p),{cardId:p.cardId,field:p.field,index:p.index,text:p.text,unique:p.unique,checked});
  }
  async function current(s){
    if(!await ui().flush())throw Error('linked.stale');
    await root.TALibraryDB.assertCurrent(s.snapshot);
    const {lib}=works(s);
    core().assertSource(lib,s.change,[...s.cards]);
    return lib;
  }
  async function keep(s,p){
    if(s.busy)return;
    s.busy=true;render(s);
    try{
      const stamp=await signature(s,p),lib=await current(s);core().assertPassage(lib,p);
      const key=address(s,p),next={...exceptions(lib)};
      // Move proven anchors as a set so an insertion, swap or newly marked passage
      // cannot overwrite another intentional decision at its previous position.
      const moved=s.rows.filter(row=>row.kept && row.markedAt!==address(s,row) && next[row.markedAt]===row.signature);
      for(const row of moved)core().assertPassage(lib,row);
      for(const row of moved)delete next[row.markedAt];
      for(const row of moved)next[address(s,row)]=row.signature;
      const kept=next[key]!==stamp;
      if(kept)next[key]=stamp;else delete next[key];
      await ui().commitLibrary({...lib,settings:{...lib.settings,linkedReviewExceptions:next}},[],false,null,{scopes:[['settings']]});
      for(const row of moved)row.markedAt=address(s,row);
      p.kept=kept;p.markedAt=kept?key:undefined;s.picked.delete(keyOf(p));
      if(kept)s.choices.delete(keyOf(p));else choice(s,p,false);
      if(kept && s.report){
        const number=s.sent.indexOf(p)+1;
        s.report.items=s.report.items.filter(item=>item.passage!==number);s.edits.delete(number);
      }
      s.notice='';
    }catch(error){fail(s,error);}
    finally{s.busy=false;render(s);}
  }
  async function locate(s,p,quote){
    try{
      const lib=await current(s);core().assertPassage(lib,p);
      const close=s.host?.closest('.modal')?.querySelector('[data-act=close]');
      close?.click();
      const at=p.text.indexOf(quote);if(at<0)throw Error('linked.stale');
      const text=p.index===null?p.original:p.original[p.index],offset=p.start+at;
      // Imported fields may retain CRLF, while a textarea's selection uses LF.
      const from=text.slice(0,offset).replace(/\r\n?/g,'\n').length;
      await root.TASearch.open({kind:'character',id:p.cardId,field:p.field,index:p.index,from,to:from+quote.replace(/\r\n?/g,'\n').length});
    }catch(error){fail(s,error);}
  }
  function selectPassages(s,rows){
    const locations=new Map(),occurrences=new Map();
    for(const p of rows){
      locations.set(keyOf(p),p);
      const wording=textKey(p);occurrences.set(wording,occurrences.has(wording)?null:p);
    }
    for(const p of rows)p.unique=occurrences.get(textKey(p))===p;
    const prior=s.choices, changed=[],ambiguous=new Set(),changedFields=new Set();
    const fieldOf=p=>JSON.stringify([String(p.cardId),p.field]);
    s.choices=new Map();
    for(const [key,decision] of prior){
      // Turning a card off excludes it from this request but remembers its individual checkboxes.
      if(!s.cards.has(String(decision.cardId))){s.choices.set(key,decision);continue;}
      const at=locations.get(key);
      const wording=textKey(decision);
      const same=at?.text===decision.text?at:decision.unique && occurrences.get(wording);
      if(same)choice(s,same,decision.checked);
      else{
        if(at)changed.push(at);
        if(occurrences.has(wording))ambiguous.add(wording);
        changedFields.add(fieldOf(decision));
      }
    }
    // A replacement at a previously chosen address needs its own selection. When the
    // identical text moved to a unique position, the choice above follows that text.
    for(const p of changed)if(!s.choices.has(keyOf(p)))choice(s,p,false);
    if(changedFields.size){
      const before=new Set((s.rows || []).filter(p=>changedFields.has(fieldOf(p))).map(textKey));
      for(const p of rows){
        if(!changedFields.has(fieldOf(p)) || s.choices.has(keyOf(p)))continue;
        // New matching prose at a different offset could be the replacement of
        // the missing selection. Let the author choose it before its first request.
        if(ambiguous.has(textKey(p)) || !before.has(textKey(p)))choice(s,p,false);
      }
    }
    s.picked=new Set(rows.filter(p=>!p.kept && (s.choices.get(keyOf(p))?.checked ?? (!!p.match && !p.ambiguousKeep))).map(keyOf));
  }
  async function markIntentional(s,lib,rows){
    const prefix=JSON.stringify([String(s.bookId),String(s.entryId)]).slice(0,-1)+',';
    const stored=Object.entries(exceptions(lib)).filter(([key])=>key.startsWith(prefix));
    if(!stored.length)return;
    const locations=new Map(rows.map(p=>[address(s,p),p])),missing=new Map();
    const group=(card,field)=>JSON.stringify([String(card),field]);
    for(const [key,stamp] of stored){
      const p=locations.get(key);
      if(p && await signature(s,p)===stamp){p.kept=true;p.markedAt=key;continue;}
      let parts;try{parts=JSON.parse(key);}catch{continue;}
      if(!Array.isArray(parts) || parts.length!==6 || !s.cards.has(String(parts[2])) || typeof stamp!=='string')continue;
      const id=group(parts[2],parts[3]);
      if(!missing.has(id))missing.set(id,new Map());
      const stamps=missing.get(id);
      if(!stamps.has(stamp))stamps.set(stamp,{keys:[],matches:[]});
      stamps.get(stamp).keys.push(key);
    }
    // Most marks remain at their saved offsets. Only search a field's other
    // passages when an old anchor moved and the exact entry and passage digest still match.
    const candidates=rows.filter(p=>!p.kept && missing.has(group(p.cardId,p.field)));
    const digests=new Map();
    for(let i=0;i<candidates.length;i+=32){
      await Promise.all(candidates.slice(i,i+32).map(async p=>{
        if(!digests.has(p.text))digests.set(p.text,signature(s,p));
        p.signature=await digests.get(p.text);
        missing.get(group(p.cardId,p.field)).get(p.signature)?.matches.push(p);
      }));
    }
    for(const stamps of missing.values())for(const {keys,matches} of stamps.values()){
      if(keys.length===1 && matches.length===1){matches[0].kept=true;matches[0].markedAt=keys[0];}
      else for(const p of matches)p.ambiguousKeep=true;
    }
  }
  async function scan(s,reuse=false){
    const {lib}=works(s);
    const rows=core().passages(lib,s.change,[...s.cards],s.query);
    await markIntentional(s,lib,rows);
    if(reuse && rows.length===s.rows.length && rows.every((p,i)=>{
      const old=s.rows[i];
      return keyOf(p)===keyOf(old) && p.text===old.text && p.name===old.name && p.match===old.match &&
        p.locked===old.locked && p.markedAt===old.markedAt && p.ambiguousKeep===old.ambiguousKeep && store().sameValue(p.original,old.original);
    }))return;
    selectPassages(s,rows);s.rows=rows;
    s.limit=24;s.report=null;s.sent=[];s.edits=new Set();s.notice='';
  }
  function selection(s){
    return s.rows.filter(p=>s.picked.has(keyOf(p)) && !p.kept);
  }
  async function review(s){
    if(s.busy)return;
    if(!root.NIJANModel.configured()){ui().openSettings();return;}
    const controller=new AbortController();s.controller=controller;s.busy=true;s.report=null;s.notice=t('reading');render(s);
    try{
      const lib=await current(s),selected=selection(s);
      for(const p of selected){
        core().assertPassage(lib,p);
        if(await isKept(lib,s,p))throw Error('linked.stale');
      }
      const input=core().request(s.change,selected,document.documentElement.lang);
      if(JSON.stringify(input).length>350000)throw Error('linked.tooLarge');
      const report=await root.NIJANModel.runTask('linked-review',input,{signal:controller.signal,label:'linked.title'});
      if(controller.signal.aborted)return;
      const latest=await current(s);
      for(const p of selected){
        core().assertPassage(latest,p);
        if(await isKept(latest,s,p))throw Error('linked.stale');
      }
      s.report=structuredClone(report);s.sent=selected;s.edits=new Set();
      progress(s,report.items.length?t('found',{count:report.items.length}):t('noFindings'));
      if(!s.host?.isConnected)ui().toast(s.notice,{kind:'success',action:{label:t('title'),onClick:()=>openResult(s)}});
    }catch(error){
      if(!controller.signal.aborted){
        fail(s,error);
        if(!s.host?.isConnected && root.TALibraryDB.identity()===s.identity)ui().toast(s.notice,{kind:'error',action:{label:t('title'),onClick:()=>openResult(s)}});
      }
    }
    finally{if(s.controller===controller){s.controller=null;s.busy=false;render(s);}}
  }
  async function apply(s){
    if(s.busy || !s.report || !s.edits.size)return;
    s.busy=true;render(s);
    try{
      const lib=await current(s),items=s.report.items.filter(item=>s.edits.has(item.passage));
      for(const item of items)if(await isKept(lib,s,s.sent[item.passage-1]))throw Error('linked.stale');
      const currentLib=await current(s);
      const plan=core().plan(currentLib,s.change,s.sent,items);
      if(plan.lockedSkipped?.length){
        s.report.lockedSkipped=plan.lockedSkipped;progress(s,tr('只读锁已开启'));return;
      }
      const saved=await root.TAHistory.apply(plan);
      receipt={identity:s.identity,bookId:s.bookId,entryId:s.entryId,saved};
      // Keep independent proposals usable after one adoption. Only our own
      // proven replacement may shift the offsets of later cited passages.
      const changes=items.map(item=>({item,p:s.sent[item.passage-1],start:s.sent[item.passage-1].start}));
      const picked=new Set();
      for(const p of s.rows){
        const selected=s.picked.has(keyOf(p));
        const op=saved.operations.find(op=>store().sameId(op.id,p.cardId) && op.field===p.field);
        if(op){
          let shift=0,edited=false;
          for(const change of changes){
            if(change.p.cardId!==p.cardId || change.p.field!==p.field || change.p.index!==p.index)continue;
            const {quote,replacement}=change.item;
            if(change.p===p){
              const at=p.text.indexOf(quote);
              p.text=p.text.slice(0,at)+replacement+p.text.slice(at+quote.length);
              edited=true;
            }else if(change.start<p.start)shift+=replacement.length-quote.length;
          }
          p.start+=shift;p.original=op.after;
          if(edited){
            delete p.signature;p.kept=false;
            delete p.markedAt;
            if(!p.text.includes(p.match))p.match='';
          }
        }
        if(selected)picked.add(keyOf(p));
      }
      s.picked=picked;s.report.items=s.report.items.filter(item=>!s.edits.has(item.passage));s.edits.clear();
      progress(s,t('applied',{count:saved.operations.length}));
      if(ui().state.route==='lore')ui().renderStage();
      const recorded=receipt;
      ui().toast(s.notice,{kind:'success',action:{label:tr('撤销'),onClick:()=>undo(s,recorded)}});
    }catch(error){fail(s,error);}
    finally{s.busy=false;render(s);}
  }
  async function undo(s,expected){
    if(s.busy)return;
    s.busy=true;render(s);
    try{
      if(receipt!==expected || !expected || expected.identity!==root.TALibraryDB.identity())throw Error('linked.stale');
      if(!await ui().flush())throw Error('linked.stale');
      const lib=ui().state.lib,ids=new Set(expected.saved.operations.map(op=>String(op.id)));
      const next={...lib,characters:lib.characters.map(card=>ids.has(String(card.id))?structuredClone(card):card)};
      root.NIJANAI.undo(next,expected.saved);
      await ui().commitLibrary(next,[],false,null,{scopes:expected.saved.operations.map(op=>['characters',op.id])});
      receipt=null;await scan(s);progress(s,tr('已撤销上一次应用。'));ui().renderStage();
    }catch(error){fail(s,error);if(!s.host?.isConnected)ui().toast(ui().t(error.message),{kind:'warning'});}
    finally{s.busy=false;render(s);}
  }
  const title=p=>p.name+' · #'+p.cardId+' / '+fieldName(p.field)+(p.index===null?'':' '+(p.index+1));
  async function rescan(s,focus){
    if(s.busy)return;
    s.busy=true;render(s);
    try{await scan(s);}catch(error){fail(s,error);}
    finally{s.busy=false;render(s);s.host?.querySelector(focus)?.focus();}
  }
  function render(s){
    const host=s.host;if(!host?.isConnected)return;
    host.replaceChildren();let objects;
    try{objects=works(s);}catch(error){host.append(element('p',ui().t(error.message),'help'));return;}
    const {lib,book,entry}=objects;
    const controls=element('fieldset',null,'stack');controls.disabled=s.busy;
    const baseline=element('select');baseline.dataset.linkedBaseline='';
    baseline.add(new Option(t('currentOnly'),''));
    if(s.recent!==null)baseline.add(new Option(t('lastEdit'),'last'));
    for(const row of s.snapshots)baseline.add(new Option([new Date(row.time).toLocaleString(document.documentElement.lang),row.label||tr(row.reason)].filter(Boolean).join(' · '),String(row.seq)));
    baseline.value=s.baseline;
    baseline.onchange=async()=>{
      const value=baseline.value;s.busy=true;render(s);
      try{
        let previous=null,snapshot=null;
        if(value==='last')previous=s.recent;
        else if(value!==''){
          snapshot=Number(value);const row=await root.TAHistory.get(snapshot);
          if(!row || row.kind!=='worldBooks' || !store().sameId(row.id,book.id))throw Error('dialogue.sourceGone');
          const old=byId(row.value.entries,entry.id);
          if(!old)throw Error('linked.noSnapshotEntry');
          previous=String(old.content??'');
        }
        s.snapshot=snapshot;s.change={...s.change,previous};s.baseline=value;await scan(s);
      }catch(error){fail(s,error);}
      finally{s.busy=false;render(s);}
    };
    controls.append(authored('h4',(book.name||tr('未命名'))+' / '+(entry.comment||tr('未命名'))),labeled(t('baseline'),baseline));
    if(s.change.previous!==null)controls.append(element('strong',t('previous')),authored('pre',s.change.previous,'ai-model-thought'));
    controls.append(element('strong',t('current')),authored('pre',s.change.current,'ai-model-thought'));
    const cards=related(lib,book.id),picks=element('fieldset');picks.append(element('legend',t('cards')));
    for(const card of cards){
      const id=String(card.id);
      const {label,input}=checkbox((card.name||tr('未命名'))+' · #'+card.id,'linkedCard',s.cards.has(id),checked=>{
        if(checked)s.cards.add(id);else s.cards.delete(id);
        void rescan(s,'[data-linked-card="'+CSS.escape(String(card.id))+'"]');
      });input.dataset.linkedCard=String(card.id);picks.append(label);
    }
    if(!cards.length)picks.append(element('p',t('noCards'),'help'));controls.append(picks);
    const query=element('input');query.type='search';query.value=s.query;query.dataset.linkedQuery='';
    const search=button(t('scan'),'linkedScan',()=>{
      s.query=query.value;void rescan(s,'[data-linked-scan]');
    });
    query.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing){e.preventDefault();search.click();}};
    controls.append(labeled(t('search'),query),search);
    const scope=element('select');scope.dataset.linkedScope='';
    scope.add(new Option(t('matches'),'matches'));scope.add(new Option(t('allPassages'),'all'));scope.value=s.all?'all':'matches';
    scope.onchange=()=>{s.all=scope.value==='all';s.limit=24;render(s);s.host.querySelector('[data-linked-scope]')?.focus();};
    controls.append(labeled(t('passages'),scope));
    const visible=s.rows.filter(p=>s.all||p.match||s.picked.has(keyOf(p))),list=element('div',null,'stack');
    if(!visible.length)list.append(element('p',t(s.rows.length?'noMatches':'chooseCards'),'help'));
    const send=button('', 'linkedRun',()=>review(s),'btn btn-primary');
    function count(){const n=s.picked.size;send.textContent=t('run',{count:n});send.disabled=s.busy||!n;}
    for(const p of visible.slice(0,s.limit)){
      const block=element('article',null,'pair-advice'),key=keyOf(p),exempt=p.kept;
      const {label,input}=checkbox(title(p),'linkedPassage',s.picked.has(key)&&!exempt,checked=>{
        choice(s,p,checked);
        if(checked)s.picked.add(key);else s.picked.delete(key);
        s.report=null;results.replaceChildren();s.notice='';s.status.textContent='';count();
      });input.disabled=exempt;
      const links=element('div',null,'row');
      links.append(button(tr('查看原文'),'linkedLocate',()=>locate(s,p,p.match||p.text)),
        button(t(exempt?'include':'intentional'),'linkedKeep',()=>keep(s,p)));
      block.append(label,authored('blockquote',p.text));
      if(p.ambiguousKeep)block.append(element('small',t('ambiguousIntentional'),'help'));
      block.append(links);list.append(block);
    }
    if(visible.length>s.limit)list.append(button(tr('显示更多'),'linkedMore',()=>{s.limit+=24;render(s);}));
    controls.append(list);host.append(controls);count();
    const actions=element('div',null,'row');actions.append(send);
    if(s.controller)actions.append(button(tr('停止'),'linkedStop',()=>{s.controller.abort();progress(s,tr('已停止'));}));
    if(receipt && receipt.identity===s.identity && store().sameId(receipt.bookId,s.bookId) && store().sameId(receipt.entryId,s.entryId)){
      const saved=receipt,back=button(tr('撤销'),'linkedUndo',()=>undo(s,saved));back.disabled=s.busy;actions.append(back);
    }
    s.status=element('p',s.notice,'help');s.status.setAttribute('role','status');
    const results=element('section',null,'stack');results.dataset.linkedResults='';
    host.append(actions,s.status,results);
    if(!s.report)return;
    root.TAWorkLocks.skipped(results,s.report,{book,disabled:s.busy,retry:async hit=>{
      const original=s.sent[hit.number-1];
      if(!original || !store().sameId(original.cardId,hit.id) || original.field!==hit.field)throw Error('linked.stale');
      const key=keyOf(original);
      ui().renderStage();await scan(s);
      const current=s.rows.find(row=>keyOf(row)===key);
      if(!current || current.text!==original.text || current.kept)throw Error('linked.stale');
      s.picked=new Set([key]);return review(s);
    }});
    if(s.report.omitted)results.append(element('p',t('omitted',{count:s.report.omitted}),'help'));
    const adopt=button(t('apply'),'linkedApply',()=>apply(s),'btn btn-primary');
    adopt.disabled=s.busy||!s.edits.size;
    for(const item of s.report.items){
      const p=s.sent[item.passage-1],row=element('article',null,'pair-advice');
      row.append(authored('strong',title(p)),element('small',t(item.source==='previous'?'previous':'current')),
        authored('blockquote',item.entryQuote),authored('blockquote',item.quote),authored('p',item.advice));
      if(item.replacement!==undefined){
        row.append(authored('pre',item.replacement,'ai-model-thought'));
        const {label,input}=checkbox(t('chooseEdit'),'linkedEdit',s.edits.has(item.passage),checked=>{
          if(checked)s.edits.add(item.passage);else s.edits.delete(item.passage);adopt.disabled=!s.edits.size;
        });input.disabled=s.busy;input.dataset.linkedEdit=String(item.passage);row.append(label);
      }
      row.append(button(tr('查看原文'),'linkedLocate',()=>locate(s,p,item.quote)));results.append(row);
    }
    if(s.report.items.some(item=>item.replacement!==undefined))results.append(adopt);
  }
  function show(s){
    if(document.querySelector('#modal-root.show'))return;
    const host=element('div',null,'integrity-content stack');host.dataset.linkedReview='';
    host.append(element('span'));s.host=host;
    const close=ui().ask({title:t('title'),body:t('how'),content:host,actions:[{id:'close',label:tr('关闭')}]});
    render(s);
    host.querySelector('[data-linked-baseline]')?.focus({preventScroll:true});
    close.then(()=>{if(s.host===host){s.host=null;s.status=null;}});
  }
  function openResult(s){
    if(s.identity!==root.TALibraryDB.identity())return;
    try{works(s);show(s);}catch(error){ui().toast(tr(error.message),{kind:'warning'});}
  }
  async function open(bookId,entryId,stack){
    try{
      const identity=root.TALibraryDB.identity();
      if(!await ui().flush() || identity!==root.TALibraryDB.identity())throw Error('linked.stale');
      if(owner!==identity){clear();owner=identity;}
      const key=JSON.stringify([String(bookId),String(entryId)]),prior=sessions.get(key);
      const lib=ui().state.lib,book=byId(lib.worldBooks,bookId),entry=byId(book?.entries,entryId);
      if(!entry)throw Error('linked.stale');
      if(prior?.busy){show(prior);return;}
      const recent=core().lastEdit(entry,stack);
      const cards=related(lib,book.id);
      const s=prior || {bookId:book.id,entryId:entry.id,identity,recent,baseline:recent!==null?'last':'',snapshot:null,
        cards:new Set(cards.map(card=>String(card.id))),choices:new Map(),query:'',all:false,busy:false};
      if(prior){
        const linked=new Set(cards.map(card=>String(card.id)));
        for(const id of s.cards)if(!linked.has(id))s.cards.delete(id);
        for(const [k,p] of s.choices)if(!linked.has(String(p.cardId)))s.choices.delete(k);
        if(s.baseline==='last' && recent===null)s.baseline='';
      }
      s.recent=recent;
      const change=core().source(book,entry,s.baseline==='last'?recent:s.snapshot!==null?s.change.previous:null);
      const unchanged=prior && store().sameValue(s.change,change);
      if(!unchanged)s.sourceHash=null;
      s.change=change;
      await scan(s,unchanged);
      s.snapshots=root.TALibraryDB.database()?(await root.TAHistory.inventory('worldBooks',bookId)).rows:[];
      if(s.snapshot!=null && !s.snapshots.some(row=>row.seq===s.snapshot)){
        s.snapshot=null;s.baseline='';s.change={...s.change,previous:null};await scan(s);s.notice=tr('dialogue.sourceGone');
      }
      if(root.TALibraryDB.identity()!==identity || ui().state.route!=='lore' ||
         !store().sameId(ui().state.sel.book,bookId) || !store().sameId(ui().state.sel.entry,entryId))return;
      // Keep recent reviews available across navigation without retaining every
      // manuscript the author has opened. In-flight requests keep their owners.
      sessions.delete(key);sessions.set(key,s);
      for(const [oldKey,old] of sessions){
        if(sessions.size<=8)break;
        if(!old.busy && old!==s)sessions.delete(oldKey);
      }
      show(s);
    }catch(error){ui().toast(tr(error.message),{kind:'warning'});}
  }
  function mount(toolbar,book,entry,stack){
    toolbar.append(button(t('open'),'linkedOpen',()=>open(book.id,entry.id,stack)));
  }
  root.TALinkedReviewPanel={mount,clear};
})(globalThis);
