/* Library operations share one confirmation surface. Authored text is always inserted as text. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,tr=(key,vars)=>ui().t(key,vars);
  function element(tag,text,cls) {
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function original(el) {el.dataset.noTranslate='';return el;}
  function select(items,label) {
    const node=element('select');node.setAttribute('aria-label',label);
    for(const [value,text] of items) {const opt=element('option',text); opt.value=value;node.append(opt);}
    return node;
  }
  const numbered=(name,id)=>(name || tr('未命名'))+' (#'+id+')';
  function caseAddress(test){
    if(!test)return tr('未命名');
    const book=test.book;
    const owner=book ? tr('世界书')+' '+numbered(book.name,book.id) : tr('backup.previousBook',{id:test.detachedBookId});
    return owner+' › '+numbered(test.name,test.id);
  }
  let generation=0;
  function resetUndo(){generation++;}
  async function restoreTrash({summary}){
    const token=generation,stored=await root.TAStore.getTrash(summary.id);
    if(!stored || token!==generation)throw new Error('trash.gone');
    if(stored.summary.collection!==summary.collection || !root.TAStore.sameId(stored.summary.workId,summary.workId))
      throw new Error('资料库已变化，请重新打开。');
    const library=root.TALibraryActions.restoreTrash(ui().state.lib,stored);
    await ui().commitLibrary(library,[],false,null,{trash:{remove:summary.id}});
    if(summary.collection==='assets' && ui().state.route==='assets' && ui().state.sel.asset==null)ui().state.sel.asset=summary.workId;
    ui().renderStage();ui().toast(tr('已恢复')+' · '+summary.name,{kind:'success'});
    return true;
  }
  function offerUndo(summary,token,message,kind){
    const {collection,workId,name}=summary,ops=root.TALibraryActions;
    ui().toast(message,{kind,duration:15000,id:'removed-'+collection+'-'+workId,action:{label:tr('撤销删除'),onClick:async()=>{
      try{
        if(token!==generation)throw new Error('trash.gone');
        await restoreTrash({summary});
      }catch(error){
        if(error.message==='trash.gone' || error.code==='trash-missing'){ui().toast(tr('trash.gone'),{kind:'warning'});return;}
        const [bucket,target,entry]=error.link || [];
        const where=error.location ? ops.referenceLabel(error,tr) : bucket ?
          [tr(ops.types[bucket] || '表情包'),target,entry].filter(value=>value!=null).join(' › ') : '';
        offerUndo(summary,token,[name,tr(error.message),where].filter(Boolean).join(' · '),error.code==='undo-dependency'?'warning':'error');
      }
    }}});
  }
  async function remove(collection,item,body='',guard) {
    const ops=root.TALibraryActions;
    try {
      const planned=ops.plan(ui().state.lib,collection,item.id),token=generation;
      const preset=collection==='chatPresets',db=root.TALibraryDB,owner=db?.identity?.();
      const check=()=>{
        if(token!==generation || owner!==db?.identity?.())throw new Error('资料库已变化，请重新打开。');
        guard?.();
      };
      const binding=preset && db?.database?.()?await db.readChatPresetSync(item.id):null;
      check();
      const content=element('div',undefined,'integrity-content'),name=item.name || item.scriptName || String(item.id);
      let mode,who,targets;
      if(binding){
        content.append(original(element('strong',binding.file)),element('p',tr('删除将解除本机同步基线，不删除酒馆目录中的文件。'),'help'));
      }
      const references=preset?[...planned.refs,...ops.linkedWorks(ui().state.lib,planned.work)]:planned.refs;
      if(references.length) {
        content.append(element('strong',tr('引用位置')));
        const list=element('ul',undefined,'integrity-references');
        for(const ref of references) list.append(original(element('li',ops.referenceLabel(ref,tr))));
        content.append(list);
        if(planned.refs.some(ref=>ref.type==='dialogueCase'))content.append(element('p',tr('dialogue.deleteWithBook'),'help'));
        if(collection==='characters') {
          const offers=planned.refs.some(r=>r.type==='speaker')?[['keep',tr('解绑并保留原说话人名称')]]:[];
          offers.push(['unlink',tr('解除关联')]);
          targets=ui().state.lib.characters.filter(c=>!root.TAStore.sameId(c.id,item.id));
          if(targets.length)offers.push(['replace',tr('替换为其他角色')]);
          mode=select(offers,tr('处理角色引用'));mode.dataset.deleteMode='';
          const label=element('label',tr('处理角色引用'),'field');label.append(mode);content.append(label);
          if(targets.length) {
            who=select(targets.map((c,i)=>[String(i),c.name || String(c.id)]),tr('替换为其他角色'));who.dataset.deleteReplacement='';who.dataset.noTranslate='';
            who.hidden=true;content.append(who);mode.onchange=()=>{who.hidden=mode.value!=='replace';};
          }
        }
      }
      const answer=await ui().ask({title:tr('删除')+' · '+name,body:[body && tr(body),tr('trash.movedHelp')].filter(Boolean).join(' '),content,
        actions:[{id:'no',label:tr('取消')},{id:'yes',label:tr('删除'),kind:'btn-danger'}]});
      if(answer!=='yes')return;
      check();
      if(preset && db?.database?.()){
        const latest=await db.readChatPresetSync(item.id);
        check();
        if(!root.TAStore.sameValue(binding,latest))throw new Error('资料库已变化，请重新打开。');
      }
      const result=ops.remove(ui().state.lib,planned,mode?.value || 'keep',who && targets[Number(who.value)]?.id);
      await ui().commitLibrary(result.library,[],false,null,{trash:{add:result.trash}});
      if(preset){
        if(token!==generation || owner!==db?.identity?.())return;
        root.TAChatPresetPanel?.removed?.(item.id);
        if(binding)try{await db.clearChatPresetSync(item.id);}
        catch{ui().toast(tr('同步基线清理失败，请检查本机同步设置。'),{kind:'warning'});}
      }
      if(collection==='assets' && ui().state.sel.asset===item.id)ui().state.sel.asset=null;
      ui().renderStage();
      offerUndo(result.trash.summary,token,tr('已删除')+' · '+name,'success');
    }catch(error){ui().toast(tr(error.message),{kind:'error'});}
  }
  function printable(value) {return typeof value==='string'?value:JSON.stringify(value,null,2) ?? '';}
  function imageValue(value) {return typeof value==='string' && /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value);}
  function changedLines(before,after) {
    const left=before.split('\n'),right=after.split('\n');
    let start=0,end=0,limit=Math.min(left.length,right.length);
    while(start<limit && left[start]===right[start])start++;
    while(start+end<limit && left[left.length-end-1]===right[right.length-end-1])end++;
    const parts=lines=>[lines.slice(Math.max(0,start-1),start).join('\n'),
      lines.slice(start,lines.length-end).join('\n'),lines.slice(lines.length-end,lines.length-end+1).join('\n')];
    return [parts(left),parts(right)];
  }
  function difference(left,right,labels=['保留当前','采用备份']) {
    const columns=element('div',undefined,'integrity-diff');
    const pictures=imageValue(left)||imageValue(right);
    const pair=pictures?null:changedLines(printable(left),printable(right));
    for(const [i,name] of labels.entries()) {
      const col=element('section'),value=i===0?left:right;col.append(element('b',tr(name)));
      if(imageValue(value)) {
        const image=element('img');image.alt=tr(name);image.src=value;col.append(image);
        col.append(element('small',Math.round((value.length-value.indexOf(',')-1)*3/4/1024)+' KiB'));
      }else{
        const pre=original(element('pre')),parts=pair?.[i] || ['',printable(value),''];
        if(parts[0])pre.append(document.createTextNode(parts[0]+'\n'));
        pre.append(element('mark',parts[1] || '∅'));
        if(parts[2])pre.append(document.createTextNode('\n'+parts[2]));
        col.append(pre);
      }
      columns.append(col);
    }
    return columns;
  }
  function review(session) {
    const preview=session.summary;
    const content=element('div',undefined,'integrity-content'),choices=new Map();
    if(!preview.count)return {content,choices};
    content.append(element('strong',tr('合并冲突')+' · '+preview.count));
    const workChoices=[['keep',tr('保留当前')],['backup',tr('采用备份')],['copy',tr('另存一份')]];
    const labels={name:'名称',description:'描述',personality:'性格',scenario:'情景',content:'正文',entries:'条目',
      messages:'聊天消息',bookmarks:'书签',memoryHtml:'HTML 记忆',label:'标签',members:'群组成员',settings:'设置',
      dialogue:'对话（每行一条，最近的写在末行）',budget:'世界书预算（token）',scanDepth:'扫描最近消息数',recursion:'递归扫描',bookId:'世界书',expectations:'dialogue.expect'};
    const list=element('div',undefined,'integrity-conflicts');
    const pages=Math.ceil(preview.count/preview.pageSize);
    let page=0;
    function paint(rows) {
      list.replaceChildren();
      for(const c of rows) {
        const row=element('article',undefined,'integrity-conflict'),detail=element('details');
        const names=c.names.map((s,i)=>typeof c.path[i]==='string' || i>=c.path.length
          ?tr(Object.hasOwn(labels,s)?labels[s]:s):s);
        if(c.caseLabels){
          const [local,incoming]=c.caseLabels.map(caseAddress);
          names[c.owner.path.length-1]=local===incoming ? local : local+' → '+incoming;
        }
        const title=names.join(' › ');
        detail.append(original(element('summary',title)));
        detail.ontoggle=async()=>{
          if(!detail.open || detail.children.length!==1 || detail.hasAttribute('aria-busy'))return;
          detail.setAttribute('aria-busy','true');
          try{
            const {before,after}=await session.values(c.index);
            if(detail.open && detail.isConnected)detail.append(difference(before,after));
          }catch(error){if(detail.isConnected)ui().toast(tr(error.message),{kind:'error'});}
          finally{detail.removeAttribute('aria-busy');}
        };
        const choice=select(workChoices,title);choice.dataset.mergeChoice=c.key;choice.value=choices.get(c.key) || 'keep';
        choice.onchange=()=>choices.set(c.key,choice.value);
        row.append(detail,choice);list.append(row);
      }
      list.scrollTop=0;
    }
    if(pages>1) {
      const nav=element('div',undefined,'row'),prev=element('button',tr('上一页'),'btn btn-small'),
        next=element('button',tr('下一页'),'btn btn-small'),count=element('span');
      prev.type=next.type='button';count.setAttribute('aria-live','polite');
      const turn=async(n,focus=false)=>{
        page=n;prev.disabled=!page;next.disabled=page===pages-1;count.textContent=(page+1)+' / '+pages;
        try{
          const rows=n===0?preview.firstPage:await session.page(n);
          if(page!==n)return;
          paint(rows);if(focus)list.querySelector('summary')?.focus();
        }catch(error){if(list.isConnected)ui().toast(tr(error.message),{kind:'error'});}
      };
      prev.onclick=()=>turn(page-1,true);next.onclick=()=>turn(page+1,true);
      nav.append(prev,count,next);content.append(nav);turn(0);
    } else paint(preview.firstPage);
    content.append(list,element('small',tr('另存时保留本地字段，并为备份作品建立独立副本。独立设置的副本可在备份页查看。'),'help'));
    if(preview.copyPersona)content.append(element('small',tr('restore.personaCopy'),'help'));
    if(preview.copyBookCases)content.append(element('small',tr('dialogue.copyWithBook'),'help'));
    return {content,choices};
  }
  function alternatives(stage,lib) {
    if(!Array.isArray(lib.backupAlternatives))return;
    const saved=lib.backupAlternatives.filter(a=>a && Array.isArray(a.address) && a.address.every(k=>typeof k==='string') && Object.hasOwn(a,'value'));
    if(!saved.length)return;
    const section=element('section',undefined,'paper stack');section.append(element('h3',tr('备份字段副本')));
    for(const row of saved){
      const detail=element('details');detail.append(original(element('summary',row.address.join(' › '))));
      detail.ontoggle=()=>{if(detail.open && detail.children.length===1) detail.append(original(element('pre',printable(row.value))));};
      section.append(detail);
    }
    stage.append(section);
  }
  function displayName(row) {
    const name=row.name || row.scriptName || tr('未命名');
    return row.backupCopyOf==null ? name : name+' · '+tr('备份副本')+(row.backupCopyIndex>1?' '+row.backupCopyIndex:'');
  }
  function trashButton(label,key,click,style='btn') {
    const button=element('button',tr(label),style);
    button.type='button';button.dataset[key]='';button.onclick=click;
    return button;
  }
  const trashType=collection=>tr(root.TALibraryActions.types[collection] || collection);
  function trashExcerpt(collection,work) {
    if(!work)return null;
    if(collection==='assets' && imageValue(work.dataUrl)){
      const image=element('img',undefined,'trash-image');image.alt=work.name || tr('素材');image.src=work.dataUrl;
      return image;
    }
    const stitch=root.TAChatPresetStitch;
    const first=work.entries?.[0],value=collection==='chatPresets'
      ? work.meta?.templateSummary?.trim() || work.prompts?.find(block=>
          stitch && !stitch.isMarker(block) && !stitch.isSeparator(block) && block.content?.trim() &&
          !work.meta.noSendIdentifiers.some(id=>root.TAStore.sameId(id,block.identifier)))?.content
      : work.description || work.first_mes || work.dialogue || work.scenario ||
      first?.content || work.messages?.[0]?.mes || work.replies?.[0]?.message || work.beats?.[0]?.line || work.blocks?.[0]?.content || work.findRegex;
    if(typeof value!=='string' || !value.trim())return null;
    return original(element('p',value.length>480 ? value.slice(0,480).replace(/[\uD800-\uDBFF]$/u,'')+'…' : value,'trash-excerpt'));
  }
  function openTrash(event) {
    const host=document.getElementById('modal-root');
    if(host.classList.contains('show'))return;
    const opener=event?.currentTarget || document.activeElement,route=ui().state.route,store=root.TAStore,ops=root.TALibraryActions;
    const panel=element('section',undefined,'trash-panel'),status=original(element('p',tr('trash.loading'),'help trash-status'));
    const content=element('div',undefined,'trash-content');
    panel.dataset.trashPanel='';status.dataset.trashStatus='';status.setAttribute('role','status');panel.append(status,content);
    const closed=ui().ask({title:tr('trash.title'),body:'',content:panel,actions:[{id:'close',label:tr('关闭')}]});
    const modal=panel.closest('[role="dialog"]'),close=modal.querySelector('[data-act="close"]');
    modal.classList.add('trash-dialog');close.dataset.trashClose='';
    modal.addEventListener('keydown',event=>{
      const cancel=panel.querySelector('[data-trash-cancel]');
      if(event.key==='Escape' && !event.isComposing && !event.defaultPrevented && !content.inert && cancel){
        event.preventDefault();event.stopPropagation();cancel.click();
      }
    });
    const dates=new Intl.DateTimeFormat(document.documentElement.lang || 'en',{dateStyle:'medium',timeStyle:'medium'});
    const pageSize=50;
    let revision=0,listLimit=pageSize;
    const owns=token=>token===revision && panel.isConnected && panel.closest('[role="dialog"]')===modal && host.classList.contains('show');
    function pending(message,keep=false){
      const token=++revision;
      if(!keep)content.replaceChildren();
      content.inert=true;content.setAttribute('aria-busy','true');status.textContent=tr(message);
      return token;
    }
    function ready(message=''){
      content.inert=false;content.removeAttribute('aria-busy');close.removeAttribute('aria-describedby');
      status.textContent=message;content.replaceChildren();
    }
    function focus(element){element?.focus({preventScroll:true});}
    function problemText(problem){
      const [collection,id,entry]=problem?.link || [];
      const location=Array.isArray(problem?.location) && problem.location.length ? ops.referenceLabel(problem,tr) : '';
      const target=[collection && trashType(collection),id,entry].filter(part=>part!=null && part!=='').join(' › ');
      const message=problem?.code==='trash-missing' ? 'trash.gone' : (problem?.message || 'trash.failed');
      return [tr(message),location,target].filter(Boolean).join(' · ');
    }
    function errorView(error,retry,back,summary){
      ready();
      const section=element('section',undefined,'trash-detail');
      if(summary){
        section.dataset.trashDetail=String(summary.id);section.append(heading(summary.name || tr('未命名')),metadata(summary,true));
      }
      const alert=original(element('p',problemText(error),'trash-error'));alert.dataset.trashError='';alert.setAttribute('role','alert');
      const actions=element('div',undefined,'trash-actions'),again=trashButton('重试','trashRetry',retry);
      actions.append(again);if(back)actions.append(trashButton('trash.back','trashBack',back));
      if(summary)actions.append(trashButton('trash.purge','trashPurge',()=>confirmPurge([summary],true),'btn btn-danger'));
      section.append(alert,actions);content.append(section);focus(again);
    }
    function heading(text) {
      const node=original(element('h4',text));node.tabIndex=-1;return node;
    }
    function metadata(summary,includeId) {
      const meta=original(element('span',undefined,'trash-meta'));
      const date=new Date(summary.deletedAt),time=element('time');
      if(Number.isFinite(date.getTime())){time.dateTime=date.toISOString();time.textContent=dates.format(date);}
      meta.append(element('span',trashType(summary.collection)),time);
      if(includeId)meta.append(element('span',tr('workPage.libraryId',{id:summary.workId})));
      return meta;
    }
    function batch(items,rows,kind,build,initial=pageSize){
      let shown=0;
      const more=trashButton('','trashMore',()=>append(pageSize,true),'btn btn-small trash-more');more.dataset.trashMore=kind;
      function append(count,reveal){
        const start=shown,end=Math.min(rows.length,start+count),part=document.createDocumentFragment();
        for(;shown<end;shown++)part.append(build(rows[shown]));
        items.append(part);
        if(kind==='summaries')listLimit=Math.max(pageSize,shown);
        more.hidden=shown===rows.length;
        if(!more.hidden)more.textContent=tr('trash.more',{count:Math.min(pageSize,rows.length-shown)});
        if(reveal){
          const first=items.children[start],target=first?.querySelector('button') || first;
          if(target){if(target===first)target.tabIndex=-1;target.focus();}
        }
      }
      append(initial,false);return more;
    }
    async function list(focusId,notice=''){
      const token=pending('trash.loading');
      try{
        const ordered=await store.listTrash();if(!owns(token))return;
        const badge=document.querySelector('.nav-foot [data-trash-badge]');
        if(badge){badge.hidden=!ordered.length;badge.textContent=ordered.length?String(ordered.length):'';}
        ready(notice);
        if(!ordered.length){
          const empty=element('p',tr('trash.empty'),'trash-empty');empty.dataset.trashEmpty='';empty.id='trash-empty';
          close.setAttribute('aria-describedby',empty.id);
          content.append(empty);focus(close);return;
        }
        const title=heading(tr('trash.count',{count:ordered.length})),bar=element('div',undefined,'trash-bar');
        bar.append(title,trashButton('trash.clear','trashClear',()=>confirmPurge(ordered,false),'btn btn-small btn-danger'));
        const items=element('ul',undefined,'trash-list');items.dataset.trashList='';items.setAttribute('aria-label',tr('trash.title'));
        const names=new Set(),duplicates=new Set();
        for(const row of ordered){const key=row.name || '';if(names.has(key))duplicates.add(key);names.add(key);}
        let target;
        const more=batch(items,ordered,'summaries',row=>{
          const li=element('li'),button=trashButton('','trashInspect',()=>inspect(row),'trash-inspect');
          li.dataset.trashRow=String(row.id);li.dataset.collection=row.collection;li.dataset.workId=String(row.workId);
          const name=original(element('strong',row.name || tr('未命名'))),arrow=element('span','›','trash-chevron');
          arrow.setAttribute('aria-hidden','true');
          button.append(name,metadata(row,duplicates.has(row.name || '')),arrow);
          li.append(button);if(row.id===focusId)target=button;return li;
        },listLimit);
        content.append(bar,items,more);focus(target || items.querySelector('button'));
      }catch(error){if(owns(token))errorView(error,()=>list(focusId));}
    }
    async function inspect(listed,failed,focusPurge=false){
      const id=listed.id;
      const token=pending('trash.loading');
      try{
        const record=await store.getTrash(id);if(!owns(token))return;
        if(!record){await list(undefined,tr('trash.gone'));return;}
        const preview=ops.previewTrash(ui().state.lib,record),summary=record.summary;
        ready();
        const section=element('section',undefined,'trash-detail');section.dataset.trashDetail=String(summary.id);
        const title=heading(summary.name || tr('未命名'));
        section.append(trashButton('trash.back','trashBack',()=>list(id),'btn btn-small'),title,metadata(summary,true));
        const excerpt=trashExcerpt(summary.collection,preview.work);
        if(excerpt)section.append(excerpt);
        const related=preview.related || record.related || [],links=element('div',undefined,'trash-related');links.dataset.trashRelated='';
        if(related.length){
          const references=related.filter(ref=>ref.type!=='entry'),entries=related.filter(ref=>ref.type==='entry');
          for(const [key,kind,rows] of [['trash.related','references',references],['trash.entries','entries',entries]]){
            if(!rows.length)continue;
            links.append(element('h5',tr(key,{count:rows.length})));
            const places=element('ul',undefined,'integrity-references');
            const more=batch(places,rows,kind,ref=>original(element('li',ops.referenceLabel(ref,tr))));
            links.append(places,more);
          }
        }else links.append(element('p',tr('trash.noLinks'),'help'));
        section.append(links);
        const problem=preview.problem || failed;
        if(problem){
          const alert=original(element('p',problemText(problem),'trash-error'));
          alert.dataset.trashError='';alert.setAttribute('role','alert');
          section.append(alert,trashButton('重试','trashRetry',()=>inspect(summary),'btn btn-small'));
        }
        const actions=element('div',undefined,'trash-actions');
        const restore=trashButton('trash.restore','trashRestore',async()=>{
          const job=pending('trash.restoring',true);
          try{
            await root.TAIntegrityPanel.restoreTrash(record);
            if(owns(job))await list(undefined,tr('trash.restored',{name:summary.name || tr('未命名')}));
          }catch(error){if(owns(job))await inspect(summary,error);}
        },'btn btn-primary');
        restore.disabled=!preview.canRestore;
        const purge=trashButton('trash.purge','trashPurge',()=>confirmPurge([summary],true),'btn btn-danger');
        actions.append(restore,purge);section.append(actions);content.append(section);focus(focusPurge?purge:title);
      }catch(error){if(owns(token))errorView(error,()=>inspect(listed),()=>list(id),listed);}
    }
    function confirmPurge(rows,single){
      ++revision;ready();
      const ids=rows.map(row=>row.id),section=element('section',undefined,'trash-confirmation');
      section.dataset.trashConfirmation=single?'one':'all';
      const question=heading(tr(single?'trash.confirmOne':'trash.confirmMany',{name:rows[0].name || tr('未命名'),count:ids.length}));
      section.append(question,element('p',tr('trash.permanent'),'help'));
      const names=element('ul',undefined,'trash-purge-list');
      const more=batch(names,rows,'confirmation',row=>{
        const li=element('li');li.append(original(element('strong',row.name || tr('未命名'))),metadata(row,true));return li;
      });
      section.append(names,more);
      const actions=element('div',undefined,'trash-actions');
      const cancel=trashButton('取消','trashCancel',()=>single?inspect(rows[0],null,true):list());
      const purge=async()=>{
        const job=pending('trash.purging',true);
        try{
          await store.purgeTrash(ids);
          if(owns(job))await list(undefined,tr('trash.purged',{count:ids.length}));
        }catch(error){if(owns(job))errorView(error,()=>confirmPurge(rows,single),()=>list());}
      };
      actions.append(cancel,trashButton('trash.purge','trashConfirm',purge,'btn btn-danger'));
      section.append(actions);content.append(section);focus(cancel);
    }
    closed.then(()=>{
      ++revision;
      if(!opener?.isConnected && ui().state.route===route && !host.classList.contains('show'))document.querySelector('#stage [data-trash-open], .nav-foot [data-trash-open]')?.focus({preventScroll:true});
    });
    return list();
  }
  function detachedCases(stage,library,shortcut=false) {
    const cases=library.dialogueTests.filter(test=>test.bookId===null);
    if(!cases.length)return;
    const title=tr('backup.detachedTitle',{count:cases.length});
    if(shortcut){
      const link=element('button',title,'btn btn-small');link.type='button';link.dataset.detachedOpen='';
      link.onclick=()=>{
        ui().go('backup');
        document.querySelector('[data-detached-case]')?.focus();
      };
      stage.prepend(link);
      return;
    }
    const section=element('section',undefined,'paper stack'),detail=element('div',undefined,'integrity-content');
    section.dataset.detachedCases='';
    section.append(element('h3',title),element('p',tr('backup.detachedHelp'),'help'));
    stage.querySelector('.toolbar').after(section);
    function picker(label,options){
      const field=element('label',undefined,'field'),control=original(select(options,label));
      field.append(element('span',label,'field-label'),control);section.append(field);
      return control;
    }
    const chosen=picker(tr('dialogue.cases'),cases.map(test=>[test.id,numbered(test.name,test.id)+' · '+tr('backup.previousBook',{id:test.detachedBookId})]));
    chosen.dataset.detachedCase='';
    const target=picker(tr('backup.targetBook'),[['',tr('不选用')],...library.worldBooks.map(book=>[book.id,numbered(book.name,book.id)])]);
    target.dataset.detachedTarget='';target.disabled=!library.worldBooks.length;
    if(target.disabled)section.append(element('p',tr('backup.noTargetBooks'),'help'));
    const actions=element('div',undefined,'row'),attach=element('button',tr('backup.relinkCase'),'btn btn-primary'),
      drop=element('button',tr('删除'),'btn btn-danger');
    attach.type=drop.type='button';attach.dataset.detachedAttach='';drop.dataset.detachedDelete='';
    actions.append(attach,drop);section.append(detail,actions);
    const store=root.TAStore;
    let shown,bookPreview;
    function previewBook(book,test){
      if(!book)return null;
      const entries=new Map(book.entries.map(entry=>[String(entry.id),entry]));
      return {id:book.id,name:book.name,entries:test.expectations.map(exp=>{
        const entry=entries.get(String(exp.id));
        return entry ? {id:entry.id,name:entry.comment} : null;
      })};
    }
    function paint(){
      shown=structuredClone(store.byId(cases,chosen.value));
      bookPreview=previewBook(store.byId(library.worldBooks,target.value),shown);
      detail.replaceChildren(original(element('pre',shown.dialogue,'ctx-prose')));
      const heading=element('h4',tr('dialogue.expect')+' · '+shown.expectations.length);
      detail.append(heading);
      if(shown.expectations.length){
        const list=element('ul',undefined,'integrity-references');
        for(const [i,exp] of shown.expectations.entries()){
          let label=numbered(exp.name,exp.id)+' · '+tr(exp.active?'dialogue.on':'dialogue.off');
          if(bookPreview){
            const dest=bookPreview.entries[i];
            label+=' → '+(dest?numbered(dest.name,dest.id):tr('dialogue.missing'));
          }
          list.append(original(element('li',label)));
        }
        detail.append(list);
        if(bookPreview)detail.append(element('p',tr('backup.relinkExpectations'),'help'));
      }
      attach.disabled=!bookPreview;
    }
    chosen.onchange=()=>{target.value='';paint();};target.onchange=paint;paint();
    function currentCase(){
      const test=store.byId(ui().state.lib.dialogueTests,shown.id);
      if(!test || JSON.stringify(test)!==JSON.stringify(shown))throw new Error('资料库已变化，请重新打开。');
      return test;
    }
    drop.onclick=()=>{
      try{return remove('dialogueTests',currentCase());}
      catch(error){ui().toast(tr(error.message),{kind:'error'});}
    };
    attach.onclick=async()=>{
      try{
        const lib=ui().state.lib,test=currentCase(),book=store.byId(lib.worldBooks,target.value);
        if(!book || JSON.stringify(previewBook(book,test))!==JSON.stringify(bookPreview))throw new Error('资料库已变化，请重新打开。');
        const linked={...test,bookId:book.id,expectations:test.expectations.map((exp,i)=>({...exp,id:bookPreview.entries[i]?.id ?? exp.id}))};
        delete linked.detachedBookId;
        await ui().commitLibrary({...lib,dialogueTests:lib.dialogueTests.map(row=>row===test?linked:row)},[],false,null,
          {scopes:[['dialogueTests',test.id]]});
        ui().renderStage();
        ui().toast(tr('dialogue.saved',{name:test.name}),{kind:'success'});
      }catch(error){ui().toast(tr(error.message),{kind:'error'});}
    };
  }
  function findDuplicateWorks(lib) {
    const {signature,bookContentSignature,normalizedName}=root.TAFolderImport;
    const {byId,idKey,sameId}=root.TAStore,groups=[];
    const lookup=id=>byId(lib.worldBooks,id);
    for(const collection of ['characters','worldBooks']){
      const cards=collection==='characters',kind=cards?'character':'book';
      const names=new Map();
      for(const work of lib[collection]){
        const name=normalizedName(work.name);
        if(!names.has(name))names.set(name,[]);
        names.get(name).push(work);
      }
      function describe(work){
        const refs=root.TALibraryActions.dependencies(lib,collection,work.id);
        const readers=cards?0:lib.characters.filter(c=>sameId(c.embeddedBookId ?? c.source?.embeddedBookId,work.id)).length;
        const referenceCount=readers+refs.filter(ref=>ref.active && ref.type!=='embedded').length;
        return {work,id:work.id,name:work.name,referenceCount,readers,linked:referenceCount>0};
      }
      function group(type,items){
        const linkedCount=items.filter(row=>row.linked).length;
        groups.push({type,kind,collection,items,linkedCount,orphanCount:items.length-linkedCount});
      }
      // Names are part of both signatures. Avoid serializing every manuscript
      // or walking dependencies for the common case of a unique name.
      for(const [name,works] of names){
        if(works.length<2)continue;
        const editions=new Map();
        for(const work of works){
          let key;
          if(cards){
            const avatar=byId(lib.assets,work.avatarAssetId);
            const portrait=(!avatar?.folderPortraitPreview && avatar?.dataUrl) ||
              work.folderPortraitHash || avatar?.dataUrl || idKey(work.avatarAssetId);
            key=JSON.stringify([signature(work,lookup),portrait]);
          }else key=bookContentSignature(work);
          if(!editions.has(key))editions.set(key,[]);
          editions.get(key).push(describe(work));
        }
        for(const items of editions.values())if(items.length>1)group('exact',items);
        if(name && editions.size>1)group('same-name',[...editions.values()].map(items=>items[0]));
      }
    }
    return groups;
  }
  async function markBinding(row,collection,id) {
    const db=root.TALibraryDB;
    try{
      const binding=collection==='worldBooks' && db?.worldBinding ?
        await db.worldBinding(id) : await db?.workBinding?.(collection,id);
      if(binding && row.isConnected){
        const badge=element('span',tr('已绑定同步文件'),'chip');
        badge.dataset.duplicateBound='';row.append(badge);
      }
    }catch{ /* A missing local binding store must not disable trash recovery. */ }
  }
  function duplicateWorks(stage,lib){
    const groups=findDuplicateWorks(lib);
    if(!groups.length)return;
    const panel=element('details',undefined,'paper stack');
    panel.dataset.duplicateWorks='';
    panel.append(element('summary',tr('重复作品排查')+' · '+groups.length),
      element('p',tr('请先核对内容和关联。移入回收站后可以撤销。'),'help'));
    for(const {type,kind,collection,items} of groups){
      const section=element('section',undefined,'stack');section.dataset.duplicateGroup=type;
      section.append(element('h3',tr(kind==='character'?'角色卡':'世界书')+' · '+
        tr(type==='exact'?'内容完全相同':'同名异文')));
      for(const {work,id,name,linked,referenceCount} of items){
        const row=element('article',undefined,'row');
        row.dataset.duplicateWork=String(id);row.dataset.duplicateKind=kind;
        row.append(original(element('strong',numbered(name,id))),
          element('span',root.TAFolderImport.summary(kind==='character'?'cards':'worlds',work),'help'),
          element('span',linked?tr('backup.duplicateLinks',{count:referenceCount}):tr('无引用副本'),'help'),
          trashButton('打开查看','duplicateOpen',()=>root.TASearch.open({kind,id,field:'name',selectOnly:true}),'btn btn-small'),
          trashButton('移入回收站','duplicateRemove',()=>root.TAIntegrityPanel.remove(collection,work),'btn btn-small btn-danger'));
        section.append(row);
        markBinding(row,collection,id);
      }
      panel.append(section);
    }
    stage.append(panel);
  }
  root.TAIntegrityPanel={remove,review,alternatives,detachedCases,resetUndo,displayName,difference,openTrash,trashExcerpt,restoreTrash,
    findDuplicateWorks,duplicateWorks};
})(globalThis);
