/* Device-only manuscript locks shared by the editors and AI review surfaces. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,store=()=>root.TAStore,t=(key,vars)=>ui().t(key,vars);
  const byId=(rows,id)=>store().byId(rows,id);
  const fields=()=>root.TAPairReview.fields.character;
  const cardLocks=card=>root.TAFormats.lockedFields(card?.lockedFields);
  const locked=(row,field)=>field===undefined ? row?.locked===true : cardLocks(row).includes(field);
  const stopped='只读锁已开启，本次未作改动。请先解锁。';
  root.TAI18n?.add?.({[stopped]:{
    zh:stopped,
    en:'No changes were made. Unlock the read-only items first.',
    ja:'読み取り専用のため変更されませんでした。先にロックを解除してください。',
    ru:'Изменения не внесены. Сначала снимите блокировку с указанных элементов.',
    ko:'읽기 전용으로 잠겨 있어 변경하지 않았습니다. 먼저 잠금을 해제하세요.',
    th:'ยังไม่มีการเปลี่ยนแปลง โปรดปลดล็อกรายการที่อ่านได้อย่างเดียวก่อน',
  }});
  function blocked(hits){
    const tr=key=>ui()?.t?.(key) ?? root.TAI18n?.t?.(key) ?? key;
    const names=hits.map(hit=>hit.target==='character'
      ? tr(root.NIJANAI?.CARD_FIELDS?.[hit.field] ?? hit.field)+' (#'+hit.id+')'
      : tr('世界书')+' #'+hit.bookId+' / '+tr('条目')+' #'+hit.id);
    return Object.assign(new Error([tr(stopped),...new Set(names)].join(' · ')),{code:'work-locked',lockedSkipped:hits});
  }
  function address(card,book,hit){
    if(hit.target==='character' && fields().includes(hit.field)){
      const owner=store().sameId(card?.id,hit.id) ? card : byId(ui().state.lib.characters,hit.id);
      if(owner)return {owner,field:hit.field,name:t(root.NIJANAI.CARD_FIELDS[hit.field])};
    }else if(hit.target==='entry' && book){
      const row=byId(book.entries,hit.id);
      if(row)return {owner:book,entry:row,name:(row.comment || t('未命名'))+' (#'+row.id+')'};
    }
  }
  const active=({owner,entry,field})=>locked(entry || owner,field);
  // Check the exact owner of every field or entry before a single transaction.
  // Even a lock-only change must not discard pending typing or a newer edition.
  async function set(targets,value){
    const lib=ui().state.lib,next={...lib},works=[],changed=new Map(),indices=new Map();
    for(const target of targets){
      const {owner,field,entry}=target,kind=entry?'worldBooks':'characters';
      if(entry && !indices.has(owner))indices.set(owner,new Map(owner.entries.map((row,i)=>[row,i])));
      if((!changed.has(owner) && byId(lib[kind],owner.id)!==owner) || (entry ? !indices.get(owner).has(entry) : !fields().includes(field)))
        throw Error('pair.stale');
      if(active(target)===value)continue;
      let work=changed.get(owner);
      if(!work){
        work=entry ? {...owner,entries:owner.entries.slice()} : {...owner,lockedFields:cardLocks(owner)};
        next[kind]=next[kind].map(row=>row===owner?work:row);
        changed.set(owner,work);works.push([kind,owner]);
      }
      if(entry)work.entries[indices.get(owner).get(entry)]={...entry,locked:value};
      else work.lockedFields=value?[...new Set([...work.lockedFields,field])]:work.lockedFields.filter(k=>k!==field);
    }
    if(!works.length)return;
    await root.TAHistory.commitWorks(next,works,{reason:t('修改只读锁前'),recordChanges:true,
      scopes:works.map(([kind,work])=>[kind,work.id])});
  }
  function button(attr,key,on,name,compact=true){
    const lock=document.createElement('button');
    lock.type='button';lock.className='qv-lock';lock.dataset[attr]=String(key);
    lock.setAttribute('aria-pressed',String(on));
    lock.title=t(on?'已锁定，点击解锁后手改':'上锁保护原文');
    lock.setAttribute('aria-label',name+' · '+lock.title);
    lock.innerHTML='<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="8.5" width="13" height="9.5" rx="2"/><path d="'+
      (on?'M6 8.5V6a4 4 0 0 1 8 0v2.5':'M6 8.5V6a4 4 0 0 1 8 0')+'M10 12v2"/></svg>';
    if(!compact)lock.append(document.createTextNode(t(on?'已锁定':'上锁保护原文')));
    return lock;
  }
  function failure(error){ui().toast(t(error.message),{kind:'warning'});}
  function bind(lock,target,refresh){
    lock.onclick=async event=>{
      event.stopPropagation();
      if(lock.disabled)return;
      lock.disabled=true;
      try{
        await set([target],!active(target));
        if(lock.isConnected)refresh();
      }catch(error){failure(error);}
      finally{lock.disabled=false;}
    };
    return lock;
  }
  function protect(host){
    if(!host)return;
    host.dataset.readOnly='';
    for(const control of host.querySelectorAll('input,select,textarea,button')){
      if(control.matches('textarea,input[type=text]'))control.readOnly=true;
      else control.disabled=true;
    }
    for(const name of ['input','change','keydown'])host.addEventListener(name,event=>{
      if(event.target.matches('input,textarea,select'))event.stopImmediatePropagation();
    },true);
  }
  function mountCard(form,card){
    for(const field of fields()){
      const fold=form.querySelector('[data-fold="'+(field==='alternate_greetings'?'greetings':field)+'"]');
      if(!fold)continue;
      const target={owner:card,field},on=active(target);
      const control=button('fieldLock',field,on,t(root.NIJANAI.CARD_FIELDS[field]));
      const body=fold.querySelector('.fold-body');
      fold.classList.add('qv-lockable');
      fold.querySelector('.fold-name').after(bind(control,target,()=>{
        ui().renderStage();
        document.querySelector('[data-field-lock="'+field+'"]')?.focus({preventScroll:true});
      }));
      if(on){
        const hint=document.createElement('small');hint.className='qv-lock-note';hint.textContent=control.title;
        body.prepend(hint);protect(body);
      }
    }
  }
  function entryButton(book,entry,compact,refresh){
    const target={owner:book,entry};
    return bind(button('entryLock',entry.id,active(target),entry.comment || String(entry.id),compact),target,refresh);
  }
  function mountEntry(editor,book,entry){
    const control=entryButton(book,entry,false,()=>ui().renderStage());
    editor.querySelector('.ws-editor-heading .row').prepend(control);
    if(!entry.locked)return;
    const hint=document.createElement('small');hint.className='qv-lock-note';hint.textContent=control.title;
    editor.querySelector('.ws-editor-heading').after(hint);
    for(const group of editor.querySelectorAll('.fold-body,[data-story-editor]'))protect(group);
    editor.querySelector('#del-entry').disabled=true;
  }
  function matching(card,book,text,selection){
    const query=text.trim().toLocaleLowerCase();
    if(!query)return [];
    const mentions=(names,source=query)=>names.some(name=>{
      if(!name)return false;
      const key=name.toLocaleLowerCase();
      // Avoid matching e.g. "name" inside "filename" while allowing CJK prose.
      if(!/^[a-z][a-z_ -]*$/i.test(key))return source.includes(key);
      return new RegExp('(?:^|[^a-z0-9_])'+key+'(?=$|[^a-z0-9_])','i').test(source);
    });
    const labels={name:['名字','姓名','角色名'],description:['描述','外貌','appearance'],scenario:['情景','场景'],
      first_mes:['开场白','首条消息','first message','opening greeting','main greeting'],
      alternate_greetings:['备用开场','alternate greeting','alternative greetings','alternative greeting'],
      mes_example:['对话示例','message examples','example dialogue','example messages'],
      system_prompt:['系统提示词','main prompt','workPage.mainPrompt'],
      post_history_instructions:['历史后指令','post-history instructions','workPage.postHistory'],
      creator_notes:['作者备注','author notes'],personality:['性格','workPage.personality']};
    const found=[];
    for(const field of cardLocks(card)){
      const keys=[root.NIJANAI.CARD_FIELDS[field],...(labels[field] || [])];
      const names=[field,field.replaceAll('_',' '),...keys,...keys.map(k=>t(k))];
      // “备用开场白” names the alternatives only. Never offer to unlock the
      // main greeting just because the shorter label is a substring.
      if(mentions(names,field==='first_mes'?query.replaceAll('备用开场白',''):query))
        found.push(address(card,book,{target:'character',id:card.id,field}));
    }
    const allowed=selection && new Set(selection.map(store().idKey));
    for(const entry of book?.entries || []){
      if(entry.locked && (!allowed || allowed.has(store().idKey(entry.id))) && mentions([entry.comment?.trim()]))
        found.push(address(card,book,{target:'entry',id:entry.id}));
    }
    return found.filter(Boolean);
  }
  async function preflight(card,book,text,selection){
    const hits=matching(card,book,text,selection);
    if(!hits.length)return true;
    const body=document.createElement('p');body.dataset.noTranslate='';body.dataset.pairPreflight='';
    body.textContent=t('pair.lockMention',{names:hits.map(h=>h.name).join('、')});
    const choice=await ui().ask({title:t('本地预检 · 0 Token'),body,actions:[
      {id:'no',label:t('取消')},{id:'lock-unlock',label:t('解锁该项并继续发送')},
      {id:'lock-reference',label:t('保持锁定仅作参考'),kind:'btn-primary'}]});
    if(choice==='lock-reference')return true;
    if(choice!=='lock-unlock')return false;
    await set(hits,false);return true;
  }
  function panel(host,card,book,p,refresh,busy){
    const header=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');
    header.dataset.pairProtection='';header.className='qv-protection';body.className='qv-lock-list';
    const entries=book?.entries || [];
    summary.textContent=t('pair.lockTotals',{card:cardLocks(card).length,entries:entries.filter(row=>row.locked===true).length});
    header.append(summary,body);host.append(header);
    function renderRows(){
      body.replaceChildren();
      function item(target,attr,key,name,container){
        const line=document.createElement('div'),caption=document.createElement('span');
        caption.textContent=name;caption.dataset.noTranslate='';
        const control=button(attr,key,active(target),name);
        control.disabled=busy;
        bind(control,target,()=>{
          p.protectionOpen=true;refresh();
          const selector=attr==='pairFieldLock'?'data-pair-field-lock':'data-pair-entry-lock';
          document.querySelector('['+selector+'="'+CSS.escape(String(key))+'"]')?.focus({preventScroll:true});
        });
        line.append(control,caption);container.append(line);
      }
      if(card)for(const key of fields())item({owner:card,field:key},'pairFieldLock',key,t(root.NIJANAI.CARD_FIELDS[key]),body);
      if(!entries.length)return;
      const search=document.createElement('input'),rows=document.createElement('div');
      rows.className='qv-lock-list';rows.dataset.lockEntries='';
      search.type='search';search.placeholder=t('按名称或正文查找');search.setAttribute('aria-label',search.placeholder);
      search.value=p.lockSearch || '';search.dataset.noTranslate='';
      const pager=document.createElement('nav');
      body.append(search,pager,rows);
      const show=root.TACollectionControls.mountGalleryPager(pager,p.lockPage??={},list=>{
        rows.replaceChildren();
        for(const entry of list)item({owner:book,entry},'pairEntryLock',entry.id,(entry.comment || t('未命名'))+' (#'+entry.id+')',rows);
      });
      function filter(reset){
        p.lockSearch=search.value;
        const q=search.value.trim().toLocaleLowerCase();
        show(q?entries.filter(e=>[e.comment,e.content,e.id].join(' ').toLocaleLowerCase().includes(q)):entries,reset);
      }
      search.oninput=()=>filter(true);filter(false);
    }
    header.ontoggle=()=>{
      if(!header.isConnected)return;
      p.protectionOpen=header.open;
      if(header.open && !body.childElementCount)renderRows();
    };
    if(p.protectionOpen){header.open=true;renderRows();}
  }
  function skipped(host,report,{card,book,disabled=false,retry,canRetry}){
    const hits=report?.lockedSkipped?.length?report.lockedSkipped:report?.result?.lockedSkipped;
    if(!hits?.length)return;
    const block=document.createElement('section'),title=document.createElement('strong'),list=document.createElement('ul');
    block.dataset.lockedSkipped='';block.className='qv-lock-alert';block.setAttribute('role','status');
    title.textContent=t('pair.lockSkipped',{count:hits.length});block.append(title,list);
    for(const hit of hits){
      const item=document.createElement('li'),name=document.createElement('span'),target=address(card,book,hit);
      name.dataset.noTranslate='';
      name.textContent=[target?.owner.name,target?.name || hit.field || String(hit.id),
        hit.target==='entry' && hit.action==='delete-entry'?t('删除条目'):'',t('只读锁已开启')].filter(Boolean).join(' · ');
      item.append(name);list.append(item);
      if(!target || !retry)continue;
      if(canRetry && !canRetry(hit)){
        const hint=document.createElement('small');hint.textContent=t('pair.outsideWriteScope');item.append(hint);continue;
      }
      const unlock=document.createElement('button');unlock.type='button';unlock.className='btn btn-small';
      unlock.textContent=t(active(target)?'解锁此项并单条重写':'只重改这条');
      unlock.dataset.unlockRewrite='';unlock.disabled=disabled;
      unlock.onclick=async()=>{
        if(unlock.disabled || (canRetry && !canRetry(hit)))return;
        unlock.disabled=true;
        try{
          await set([target],false);
          await retry(hit);
        }catch(error){failure(error);}
        finally{unlock.disabled=disabled;}
      };
      item.append(unlock);
    }
    host.prepend(block);
  }
  root.TAWorkLocks={locked,blocked,set,button,entryButton,mountCard,mountEntry,preflight,matching,panel,skipped};
})(globalThis);
