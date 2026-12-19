/* Directory controls stay outside the scrollable list. Groups keep all filtered
   members, including entries on later pages, for totals and group selection. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI, t=(key,vars)=>ui().t(key,vars), esc=value=>ui().esc(value), label=key=>esc(t(key));
  const engine=()=>root.TALoreOutline;
  const directories=new WeakMap();
  const categories=()=>[...Object.entries(root.NIJANOrganize.CATEGORIES).map(([id,label])=>({id,label})),{id:'',label:'未分类'}];
  const caption=entry=>entry.comment || t('未命名');
  const summary=group=>t('outline.summary',{count:group.count,enabled:group.enabledCount,tokens:group.totalTokens});
  const option=({id,label:key})=>`<option value="${esc(id)}">${label(key)}</option>`;
  const bool=(yes,no)=>[{id:'true',label:yes},{id:'false',label:no}];
  async function reservedUids(lib,book){
    const db=root.TALibraryDB;
    if(!db || !book.entries.some(row=>row.stUid==null))return [];
    // A deleted row can still exist in a sync baseline. Reusing that number
    // would turn a new entry into an edit of the old one on the next sync.
    const readers=(lib.characters || []).filter(card=>
      root.TAStore.sameId(card.embeddedBookId ?? card.source?.embeddedBookId,book.id));
    const [world,...cards]=await Promise.all([db.worldBinding?.(book.id),
      ...readers.map(card=>db.workBinding?.('characters',card.id))]);
    const reserved=new Set(Object.keys(world?.base?.entries ?? {}));
    function embedded(entries){
      if(Array.isArray(entries))entries.forEach((row,i)=>reserved.add(row.id ?? row.uid ?? i));
    }
    function pending(entryBook){
      for(const row of entryBook?.entries || [])if(row.stUid!=null)reserved.add(row.stUid);
    }
    embedded(world?.base?.originalData?.entries);
    pending(world?.pending?.book);
    for(const record of cards){
      embedded((record?.base?.data ?? record?.base)?.character_book?.entries);
      if(root.TAStore.sameId(record?.pending?.book?.id,book.id))pending(record.pending.book);
    }
    return reserved;
  }
  const select=(name,key,choices)=>`<label><span>${label(key)}</span>
    <select id="outline-${name}"><option value="keep">${label('保持原样')}</option>${choices.map(option).join('')}</select></label>`;
  const number=(name,key,min)=>`<label><span>${label(key)}</span><input id="outline-${name}" type="number" step="1"
    ${min==null?'':'min="'+min+'"'} placeholder="${label('保持原样')}"></label>`;
  function setLocks(book,selected,locked){
    const keys=new Set(Array.from(selected,root.TAStore.idKey));
    let changedCount=0;
    const entries=book.entries.map(entry=>{
      if(!keys.delete(root.TAStore.idKey(entry.id)) || (entry.locked===true)===locked)return entry;
      changedCount++;
      return {...entry,locked};
    });
    if(keys.size)throw Error('outline.stale');
    return {nextBook:{...book,entries},changedCount};
  }
  function createDirectory(stage,book){
    const mode=ui().state.loreGroupBy || 'position', definitions=mode==='category'?categories():root.TAFormats.POSITIONS;
    const rows=stage.querySelector('.ctx-directory-rows'), search=stage.querySelector('#lore-filter');
    const picked=new Set(), folded=new Set(), groupByEntry=new Map(), controlsByEntry=new Map();
    let groups=[], byId=new Map(), bar, drag, busy=false;
    function controls(entry){
      const title=caption(entry), {group,index}=groupByEntry.get(entry), id=esc(entry.id);
      const action=(key,symbol,disabled)=>`<button type="button" data-outline-${key}="${id}"
        aria-label="${esc(t('outline.'+key,{title}))}"${disabled?' disabled':''}>${symbol}</button>`;
      return {
        select:`<input type="checkbox" data-outline-select="${id}" aria-label="${esc(t('outline.select',{title}))}">`,
        move:`<span class="outline-move">${action('up','↑',!index || entry.locked===true)}${action('down','↓',index===group.count-1 || entry.locked===true)}</span>`,
      };
    }
    function draw(index,reveal,row){
      const core=engine();
      groups=core.buildGroups(book.entries,mode,definitions,{query:search.value,outer:ui().state.query});
      byId=new Map(groups.map(group=>[group.id,group]));
      groupByEntry.clear();controlsByEntry.clear();
      const visible=new Set();
      for(const group of groups)group.entries.forEach((entry,index)=>{
        visible.add(String(entry.id));
        groupByEntry.set(entry,{group,index,comment:entry.comment,keyword:entry.keys?.[0]});
        if(root.TAStore.sameId(entry.id,reveal))folded.delete(group.id);
      });
      for(const id of picked)if(!visible.has(id))picked.delete(id);
      const result=core.page(groups,index,reveal);
      rows.innerHTML=result.groups.map(({group,from,to},i)=>{
        const id=esc(group.id), open=!folded.has(group.id);
        const name=mode==='ensemble' && group.id!==core.otherId?group.label:t(group.label);
        const selectTitle=esc(t('outline.selectGroup',{title:name}));
        return `<section class="column" data-outline-group="${id}" data-no-translate>
          <h3><input type="checkbox" data-outline-all="${id}" aria-label="${selectTitle}">
            <button type="button" data-outline-toggle="${id}" aria-expanded="${open}" aria-controls="outline-members-${i}">
              <span>${esc(name)}</span><small data-outline-stats data-tokens="${group.totalTokens}">${esc(summary(group))}</small>
            </button></h3>
          <div id="outline-members-${i}" class="outline-members"${open?'':' hidden'}>${group.entries.slice(from,to).map(entry=>row(entry,controls(entry))).join('')}</div>
        </section>`;
      }).join('');
      for(const section of rows.querySelectorAll('[data-outline-group]')){
        const group=byId.get(section.dataset.outlineGroup);
        controlsByEntry.set(group,section);
      }
      sync();
      return result;
    }
    function needsRegroup(entry){
      if(mode!=='ensemble')return false;
      const prior=groupByEntry.get(entry);
      return prior?.comment!==entry.comment || prior?.keyword!==entry.keys?.[0];
    }
    function edit(entry,article){
      const {group}=groupByEntry.get(entry) || {};
      const section=controlsByEntry.get(group);
      if(!section)return;
      const stats=root.TAContext.totals(group);
      Object.assign(group,{enabledCount:stats.enabled,constantCount:stats.constants,totalTokens:stats.tokens});
      const node=section.querySelector('[data-outline-stats]');
      node.textContent=summary(group);node.dataset.tokens=String(group.totalTokens);
      if(!article)return;
      for(const key of ['select','up','down']){
        article.querySelector('[data-outline-'+key+']').setAttribute('aria-label',t('outline.'+key,{title:caption(entry)}));
      }
    }
    function sync(){
      for(const box of rows.querySelectorAll('[data-outline-select]')){
        box.checked=picked.has(box.dataset.outlineSelect);
        box.closest('.entry').classList.toggle('outline-picked',box.checked);
      }
      for(const [group,section] of controlsByEntry){
        const count=group.entries.reduce((n,entry)=>n+Number(picked.has(String(entry.id))),0);
        const box=section.querySelector('[data-outline-all]');
        box.checked=count===group.count;box.indeterminate=count>0 && count<group.count;
        const closed=folded.has(group.id);
        section.querySelector('[data-outline-toggle]').setAttribute('aria-expanded',String(!closed));
        section.querySelector('.outline-members').hidden=closed;
      }
      if(!bar)return;
      bar.querySelector('#outline-batch').hidden=!picked.size;
      bar.querySelector('#outline-clear').hidden=!picked.size;
      bar.querySelector('#outline-count').textContent=t('outline.selected',{count:picked.size});
    }
    // Save the existing book, including any pending field edits, as the single
    // expected work for this history transaction. A stale view cannot overwrite it.
    async function save(make,focusId){
      if(busy)return;
      busy=true;
      try{
        const {state}=ui(), lib=state.lib,revision=ui().editingRevision?.();
        const reserved=focusId==null?[]:await reservedUids(lib,book);
        if(!bar.isConnected || ui().state.lib!==lib || revision!==ui().editingRevision?.() ||
           !root.TAStore.sameId(state.sel.book,book.id) ||
           root.TAStore.byId(lib.worldBooks,book.id)!==book)throw Error('outline.stale');
        const {nextBook,changedCount}=make(reserved);
        if(!changedCount){ui().toast(t('所选条目无需修改。'));return;}
        const recordUndo=root.TAEntryUndo.prepareOutline(state.loreUndo.get(book.id),book.entries,nextBook.entries,focusId);
        const next={...lib,worldBooks:lib.worldBooks.map(row=>row===book?nextBook:row)};
        await root.TAHistory.commitWorks(next,[['worldBooks',book]],{reason:t(focusId==null?'批量修改条目前':'移动条目前'),
          scopes:[['worldBooks',book.id]],recordChanges:true});
        recordUndo();
        if(!bar.isConnected)return;
        ui().renderStage();
        if(focusId!=null){
          // Reordering can cross a page boundary. Reveal the moved row in the
          // new directory without changing which entry is open for editing.
          directories.get(stage.querySelector('.ctx-directory-rows'))?.reveal(focusId);
          const article=stage.querySelector('.ctx-directory-rows .entry[data-id="'+CSS.escape(String(focusId))+'"]');
          if(article){article.focus({preventScroll:true});article.scrollIntoView({block:'nearest'});}
        }else ui().toast(t('outline.saved',{count:changedCount}),{kind:'success'});
      }catch(error){ui().toast(t(error.message),{kind:'warning'});}
      finally{busy=false;}
    }
    function move(entry,target){
      if(!entry || !target || entry===target || groupByEntry.get(entry)?.group!==groupByEntry.get(target)?.group)return;
      if(entry.locked===true){ui().toast(t('只读锁已开启'),{kind:'warning'});return;}
      save(reserved=>engine().reorderBook(book,entry.id,book.entries.indexOf(target),reserved),entry.id);
    }
    function mount(){
      bar=document.createElement('section');bar.className='outline-controls';bar.dataset.noTranslate='';
      bar.innerHTML=`<div class="outline-actions">
        <strong>${label('条目批量管理')}</strong><output id="outline-count"></output>
        <button type="button" class="btn btn-small" id="outline-clear" hidden>${label('清除所选条目')}</button>
        <button type="button" class="btn btn-small" id="outline-expand">${label('展开全部分组')}</button>
        <button type="button" class="btn btn-small" id="outline-collapse">${label('折叠全部分组')}</button>
      </div>
      <form id="outline-batch" hidden>
        <div class="row">
          <button type="button" class="btn btn-small" id="outline-lock">${label('批量上锁')}</button>
          <button type="button" class="btn btn-small" id="outline-unlock">${label('批量解锁')}</button>
        </div>
        ${select('enabled','启用状态',bool('启用','停用'))}
        ${select('constant','常驻方式',bool('常驻','关键词触发'))}
        ${select('category','分类',categories())}
        ${select('position','注入位置',root.TAFormats.POSITIONS)}
        ${number('depth','注入深度 @D',0)}
        ${number('order-base','顺序起始值')}
        ${number('order-step','顺序递增值',1)}
        <button type="submit" class="btn btn-primary" id="outline-apply">${label('批量应用')}</button>
        <small>${label('按书内顺序递增。仅改填写的栏位，移动条目不改变注入顺序。')}</small>
      </form>`;
      stage.querySelector('.board-layout').before(bar);
      const at=id=>bar.querySelector('#outline-'+id);
      at('clear').onclick=()=>{picked.clear();sync();};
      at('expand').onclick=()=>{folded.clear();sync();};
      at('collapse').onclick=()=>{for(const group of groups)folded.add(group.id);sync();};
      at('lock').onclick=()=>save(()=>setLocks(book,picked,true));
      at('unlock').onclick=()=>save(()=>setLocks(book,picked,false));
      at('batch').onsubmit=event=>{
        event.preventDefault();
        if(!picked.size)return;
        if(book.entries.some(row=>row.locked===true && picked.has(root.TAStore.idKey(row.id)))){
          ui().toast(t('只读锁已开启'),{kind:'warning'});return;
        }
        const patch={};
        for(const name of ['enabled','constant','category','position']){
          const value=at(name).value;
          if(value!=='keep')patch[name]=['enabled','constant'].includes(name)?value==='true':value;
        }
        for(const [key,name] of [['depth','depth'],['orderBase','order-base'],['orderStep','order-step']]){
          if(at(name).value!=='')patch[key]=at(name).valueAsNumber;
        }
        save(()=>engine().applyBatch(book,picked,patch));
      };
      rows.onchange=event=>{
        const box=event.target;
        if(box.matches('[data-outline-select]')){
          if(box.checked)picked.add(box.dataset.outlineSelect);
          else picked.delete(box.dataset.outlineSelect);
        }else if(box.matches('[data-outline-all]')){
          for(const entry of byId.get(box.dataset.outlineAll).entries){
            if(box.checked)picked.add(String(entry.id));
            else picked.delete(String(entry.id));
          }
        }else return;
        sync();
      };
      rows.addEventListener('click',event=>{
        const group=event.target.closest('[data-outline-toggle]');
        if(group){
          const id=group.dataset.outlineToggle;
          if(folded.has(id))folded.delete(id);else folded.add(id);
          sync();return;
        }
        const step=event.target.closest('[data-outline-up],[data-outline-down]');
        if(!step)return;
        const entry=root.TAStore.byId(book.entries,step.dataset.outlineUp ?? step.dataset.outlineDown);
        const position=groupByEntry.get(entry);
        if(position)move(entry,position.group.entries[position.index+(step.dataset.outlineUp!==undefined?-1:1)]);
      });
      const fromEvent=event=>{
        const article=event.target.closest('.entry[data-id]');
        return article && root.TAStore.byId(book.entries,article.dataset.id);
      };
      function clearDrop(){
        rows.querySelector('.outline-drop')?.classList.remove('outline-drop');
      }
      rows.ondragstart=event=>{
        const entry=fromEvent(event);
        if(!entry || !event.dataTransfer)return;
        if(entry.locked===true){event.preventDefault();return;}
        drag=entry;
        event.dataTransfer.effectAllowed='move';
        event.dataTransfer.setData('application/x-quilvori-entry',String(entry.id));
      };
      rows.ondragover=event=>{
        if(!drag)return;
        event.preventDefault();event.stopPropagation();clearDrop();
        const entry=fromEvent(event);
        if(entry && entry!==drag && groupByEntry.get(drag)?.group===groupByEntry.get(entry)?.group){
          event.dataTransfer.dropEffect='move';event.target.closest('.entry').classList.add('outline-drop');
        }else event.dataTransfer.dropEffect='none';
      };
      rows.ondragleave=event=>{if(!rows.contains(event.relatedTarget))clearDrop();};
      rows.ondragend=()=>{drag=null;clearDrop();};
      rows.ondrop=event=>{
        if(!drag)return;
        event.preventDefault();event.stopPropagation();clearDrop();
        const source=drag;drag=null;
        move(source,fromEvent(event));
      };
      sync();
    }
    return {draw,edit,needsRegroup,mount};
  }
  function mount(stage,book,directory){
    directories.set(stage.querySelector('.ctx-directory-rows'),directory);
    directory.outline.mount();
  }
  root.TALoreOutlinePanel={createDirectory,mount,setLocks};
})(globalThis);
