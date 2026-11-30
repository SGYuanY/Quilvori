/* Read-only directory overview. Linking a file and applying a manuscript are separate actions. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), t=(key,vars)=>tr('overview.'+key,vars);
  const kinds={characters:'角色卡',worldBooks:'世界书'};
  const kindFor=kind=>({book:'worldBooks',character:'characters'}[kind] || kind);
  const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
  function button(text,fn,primary=false){
    const el=node('button',text,primary?'btn btn-primary':'btn btn-small');el.type='button';el.onclick=fn;return el;
  }
  function field(title,control){
    const label=node('label',null,'field');label.append(node('span',title,'field-label'),control);return label;
  }
  const title=row=>(row.name || tr('未命名'))+' (#'+row.id+')';
  const stamp=value=>new Date(value).toLocaleString(document.documentElement.lang);
  function message(error){
    const code=error?.code==='library-revision'?'sync.staleWork':error?.code || error?.message || 'sync.directoryRead';
    return tr(code);
  }
  function mountButton(el,options){
    el.dataset.syncOverviewOpen='';el.setAttribute('data-current-library','');
    el.onclick=()=>open(options);
    return el;
  }
  async function open(options={}){
    const existing=document.querySelector('[data-sync-overview]');
    if(existing){existing.querySelector('button')?.focus();return;}
    const panel=node('div',null,'file-overview');panel.dataset.syncOverview='';panel.dataset.noTranslate='';
    const actions=node('div',null,'row'),status=node('p',null,'help'),extra=node('div'),results=node('div'),detail=node('section',null,'file-overview-detail');
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.dataset.overviewStatus='';
    detail.hidden=true;
    const selectDir=button(t('directory'),()=>pick('directory'),true);selectDir.dataset.overviewPick='directory';
    const cardFiles=button(t('pickCards'),()=>pick('characters'));cardFiles.dataset.overviewPick='characters';
    const books=button(t('pickBooks'),()=>pick('worldBooks'));books.dataset.overviewPick='worldBooks';
    const refresh=button(t('refresh'),()=>source ? pick(null) : scan(true));refresh.dataset.overviewRefresh='';
    const cancel=button(tr('取消'),()=>controller?.abort());cancel.hidden=true;
    actions.append(selectDir,cardFiles,books,refresh,cancel);
    const filters=node('div',null,'file-overview-filters'),query=node('input'),kind=node('select');
    query.type='search';query.dataset.overviewSearch='';
    kind.add(new Option(tr('全部'),''));
    for(const [key,label] of Object.entries(kinds))kind.add(new Option(tr(label),key));
    filters.append(field(t('search'),query),field(t('kind'),kind));
    const prev=button(tr('上一页'),()=>{page--;drawList();}),next=button(tr('下一页'),()=>{page++;drawList();});
    const pageInfo=node('span'),pager=node('div',null,'row');pager.append(prev,pageInfo,next);pager.hidden=true;
    panel.append(node('p',t('intro'),'help'),actions,status,extra,filters,results,pager,detail);
    const closed=ui().ask({title:t('title'),content:panel,actions:[{id:'close',label:tr('关闭')}]});
    const modal=panel.closest('.modal');modal.classList.add('file-overview-dialog');
    let source=null,result=null,controller=null,generation=0,previewId=0,page=0,focusWork=null,navigate=null,urls=[],linking=false;
    let selectedEdition=null;
    let pickedKind=kindFor(options.kind),pickedId=options.id;
    if(kinds[pickedKind])kind.value=pickedKind;
    const alive=()=>panel.isConnected;
    function clearPreview(){
      ++previewId;for(const url of urls)URL.revokeObjectURL(url);urls=[];
      detail.replaceChildren();detail.hidden=true;
    }
    function say(text,problem=false){status.textContent=text;status.setAttribute('role',problem?'alert':'status');}
    function disablePick(value){for(const b of [selectDir,cardFiles,books,refresh])b.disabled=value;}
    async function pick(mode){
      disablePick(true);detail.inert=true;let chosen;
      try{
        chosen=mode ? await root.TASyncDirectory.pick(mode) : await source.refresh();
        if(!alive()){await chosen?.close();return;}
        if(chosen){
          if(source!==chosen)selectedEdition=null;
          source=chosen;page=0;
          refresh.textContent=t(source.reselect==='directory'?'refreshDirectory':source.reselect?'refreshFiles':'refresh');
          await scan(false);
        }else if(!mode)say(t('keptSelection'));
      }catch(error){if(alive())say(message(error),true);}
      finally{if(alive()){detail.inert=false;if(!controller)disablePick(false);}}
    }
    async function scan(readBound){
      controller?.abort();const seq=++generation;const task=new AbortController();controller=task;
      clearPreview();focusWork=null;result=null;results.replaceChildren();extra.replaceChildren();pager.hidden=true;
      disablePick(true);cancel.hidden=false;panel.setAttribute('aria-busy','true');say(t('checking'));
      try{
        const checked=await root.TASyncOverviewSession.scan(source,{signal:task.signal,readBound,onProgress:step=>{
          if(alive()&&seq===generation)say(t('progress.'+step.phase,{done:step.done,total:step.total}));
        }});
        if(!alive()||seq!==generation)return;
        result=checked;
        say(checked.checkedAt?t('checked',{time:stamp(checked.checkedAt),count:checked.rows.length}):t('inventory',{count:checked.rows.length}));
        if(checked.issues.length){
          const problems=node('details');problems.append(node('summary',t('issues',{count:checked.issues.length})));
          const list=node('ul');let offset=0;
          const more=button(tr('显示更多'),appendIssues);
          function appendIssues(){for(const f of checked.issues.slice(offset,offset+30))list.append(node('li',f.name+' · '+tr(f.error)));offset+=30;more.hidden=offset>=checked.issues.length;}
          problems.append(list,more);appendIssues();extra.append(problems);
        }
        if(pickedId!=null)focusWork=checked.rows.find(row=>row.kind===pickedKind&&root.TAStore.sameId(row.id,pickedId)) || null;
        drawList();if(focusWork)showWork(focusWork,false);
      }catch(error){if(alive()&&seq===generation)say(task.signal.aborted?t('canceled'):message(error),!task.signal.aborted);}
      finally{if(seq===generation){controller=null;if(alive()){disablePick(false);cancel.hidden=true;panel.removeAttribute('aria-busy');}}}
    }
    function drawList(){
      results.replaceChildren();pager.hidden=true;if(!result)return;
      const term=query.value.trim().toLocaleLowerCase(),limit=20;
      const filtered=result.rows.filter(row=>(!kind.value||row.kind===kind.value)&&(!term||
        [row.name,row.id,row.file?.name,row.sourceName].some(value=>String(value??'').toLocaleLowerCase().includes(term))));
      if(!filtered.length){results.append(node('p',t('noWorks'),'help'));return;}
      const pages=Math.ceil(filtered.length/limit);page=Math.max(0,Math.min(page,pages-1));
      const list=node('ul',null,'file-overview-list');
      for(const row of filtered.slice(page*limit,(page+1)*limit)){
        const li=node('li'),openRow=button('',()=>showWork(row,true));openRow.className='file-overview-work';
        openRow.dataset.overviewWork=String(row.id);openRow.dataset.kind=row.kind;openRow.dataset.status=row.status;
        openRow.setAttribute('aria-pressed',String(focusWork===row));
        const label=node('span');label.append(node('strong',title(row)),node('small',[tr(kinds[row.kind]),row.file?.name || row.sourceName].filter(Boolean).join(' · ')));
        openRow.append(label,node('span',t('state.'+row.status),'file-status'));li.append(openRow);list.append(li);
      }
      results.append(list);pager.hidden=pages<2;prev.disabled=page===0;next.disabled=page===pages-1;pageInfo.textContent=(page+1)+' / '+pages;
    }
    query.oninput=kind.onchange=()=>{page=0;focusWork=null;pickedId=null;clearPreview();drawList();};
    function exitTo(row,compare,file,edition){
      navigate={row,compare,file,edition};modal.querySelector('[data-act=close]').click();
    }
    function showWork(row,focus){
      clearPreview();focusWork=row;pickedId=row.id;pickedKind=row.kind;drawList();detail.hidden=false;
      const current=result,heading=node('h4',title(row));heading.tabIndex=-1;
      const summary=node('p',[t('state.'+row.status),row.lastCheckedAt?t('lastChecked',{time:stamp(row.lastCheckedAt)}):''].filter(Boolean).join(' · '),'help');
      const editor=button(tr('打开编辑'),()=>exitTo(row,false));editor.dataset.overviewEditor='';
      detail.append(heading,summary,editor);if(focus)heading.focus({preventScroll:true});
      if(row.status==='ambiguous')detail.append(node('p',t('ambiguousHelp'),'help'));
      if(row.error)detail.append(node('p',tr(row.error),'help'));
      if(row.status==='pending'){detail.append(node('p',t('finishPending'),'help'));return;}
      const possible=source?current.files.filter(f=>f.kind===row.kind):(row.file?[row.file]:[]);
      if(!possible.length){
        if(row.sourceName){const direct=button(t('review'),()=>exitTo(row,true));detail.append(direct);}
        return;
      }
      const choose=node('select'),search=node('input'),box=node('div'),candidateCount=node('small',undefined,'help');
      const nameCounts=new Map(),order=new Map();
      possible.forEach((f,i)=>{nameCounts.set(f.name,(nameCounts.get(f.name)||0)+1);order.set(f.key,i+1);});
      search.type='search';choose.dataset.overviewCandidate='';search.dataset.overviewFileSearch='';
      const fallback=possible.length>35;
      if(fallback)detail.append(field(t('findFile'),search));
      const selection=field(t('candidate'),choose),editions=node('select');
      editions.dataset.overviewEdition='';
      const editionField=field(t('edition'),editions);editionField.hidden=true;
      selection.append(candidateCount);detail.append(selection,editionField,box);
      const recommended=new Set(row.candidates.map(f=>f.key));
      let count=35;
      const more=button(tr('显示更多'),()=>{const value=choose.value;count+=35;choices(value);choose.focus();});selection.after(more);
      function choices(value){
        const term=search.value.trim().toLocaleLowerCase();
        const matching=possible.filter(f=>!term || [f.name,f.title,f.excerpt].some(v=>String(v||'').toLocaleLowerCase().includes(term)));
        const sorted=[...matching.filter(f=>recommended.has(f.key)),...matching.filter(f=>!recommended.has(f.key))];
        const visible=sorted.slice(0,count),selectedFile=possible.find(f=>f.key===value);
        if(selectedFile&&!visible.includes(selectedFile))visible.unshift(selectedFile);
        choose.replaceChildren(new Option(t('selectFile'),''));
        for(const f of visible)choose.add(new Option([nameCounts.get(f.name)>1?f.name+' (#'+order.get(f.key)+')':f.name,
          f.title,f.excerpt].filter(Boolean).join(' · '),f.key));
        choose.value=value || '';more.hidden=sorted.length<=count;candidateCount.textContent=more.hidden?'':visible.length+' / '+sorted.length;
      }
      choices(row.file?.key);
      search.oninput=()=>{count=35;choices('');candidateChanged();};
      choose.onchange=candidateChanged;
      function candidateChanged(){
        const file=possible.find(candidate=>candidate.key===choose.value);
        const matching=selectedEdition && selectedEdition.source===source && selectedEdition.row===row.kind &&
          root.TAStore.sameId(selectedEdition.id,row.id) && selectedEdition.key===file?.key && selectedEdition.hash===file?.hash;
        if(!matching)selectedEdition=null;
        editionField.hidden=!file?.variants?.length;
        editions.replaceChildren(new Option(t('chooseEdition'),''));
        for(const edition of ['chara','ccv3'])if(file?.variants?.includes(edition))editions.add(new Option(edition==='chara'?'V2 · chara':'V3 · ccv3',edition));
        editions.value=selectedEdition?.edition || '';
        void preview();
      }
      editions.onchange=()=>{
        const file=possible.find(candidate=>candidate.key===choose.value);
        selectedEdition=file?.variants?.includes(editions.value) ? {source,row:row.kind,id:row.id,key:file.key,hash:file.hash,edition:editions.value} : null;
        void preview();
      };
      function photo(blob){
        const img=node('img');const url=URL.createObjectURL(blob);urls.push(url);img.src=url;img.alt='';return img;
      }
      async function preview(){
        const seq=++previewId,key=choose.value,edition=editions.value;for(const url of urls)URL.revokeObjectURL(url);urls=[];
        box.replaceChildren();if(!key)return;
        const valid=()=>alive()&&current===result&&seq===previewId&&choose.value===key&&editions.value===edition;
        box.append(node('p',t('checking'),'help'));
        try{
          const view=await current.inspect(row.kind,row.id,key,edition || undefined);if(!valid())return;
          box.replaceChildren(node('p',t('state.'+view.status),'file-status'));
          if(view.error){box.append(node('p',tr(view.error),'help'));return;}
          if(view.requiresEdition){
            box.append(node('p',tr('card.variantHelp'),'help'));
            differences(view.editionDifferences,[['disk','V2 · chara'],['local','V3 · ccv3']],view.differenceTotal,true);
            return;
          }
          const excerpt=view.excerpt ?? view.file.excerpt;
          if(excerpt)box.append(node('p',excerpt,'file-overview-excerpt'));
          if(!view.bound && (view.reason==='hash' || view.reason==='filename' || view.reason==='title')){
            box.append(node('p',t('match.'+view.reason),'help'));
          }
          if(view.status==='pending'){box.append(node('p',t('finishPending'),'help'));return;}
          if(view.status==='first')box.append(node('p',t('firstHelp'),'help'));
          if(view.portrait && view.differences.some(d=>d.field==='portrait')){
            const art=node('div',null,'file-overview-art');
            for(const [label,blob] of [['sync.local',view.portrait.local],['sync.file',view.portrait.disk]])if(blob){
              const figure=node('figure');figure.append(photo(blob),node('figcaption',tr(label)));art.append(figure);
            }
            box.append(art);
          }
          differences(view.differences,[['base',tr('sync.base')],['local',tr('sync.local')],['disk',tr('sync.file')]],view.differenceTotal);
          const controls=node('div',null,'row');box.append(controls);
          if(view.ownershipConflict){
            controls.before(node('p',tr('sync.otherOwner'),'help'));
            if(!source)controls.append(button(t(row.kind==='characters'?'pickCards':'pickBooks'),()=>pick(row.kind)));
          }
          if(source && (!view.bound || view.ownershipConflict)){
            let reuse;
            if(view.hasBase && !view.sameEdition){
              const label=node('label',undefined,'check');
              reuse=node('input');reuse.type='checkbox';reuse.dataset.overviewSameFile='';
              label.append(reuse,node('span',t('sameFile',{name:view.sourceName})));controls.before(label);
            }
            const bind=button(view.ownershipConflict?tr('sync.transferLink'):t('link'),async()=>{
              bind.disabled=true;choose.disabled=true;editions.disabled=true;linking=true;
              try{
                const linked=await root.TASyncOverviewLink.confirm(current,view,source,valid,!!reuse?.checked,
                  info=>root.TASyncOverviewLink.askTransfer(controls,info,valid));
                if(linked && valid()){ui().toast(t('linked',{file:view.file.name}),{kind:'success'});await scan(false);}
                else if(valid())bind.disabled=false;
              }catch(error){if(valid()){say(message(error),true);bind.disabled=false;}}
              finally{choose.disabled=false;editions.disabled=false;linking=false;}
            },true);bind.dataset.overviewLink='';
            bind.disabled=!root.TALibraryDB.database();controls.append(bind);
            if(bind.disabled)box.append(node('p',tr('完整工作状态需要 IndexedDB'),'help'));
          }
          if(!view.ownershipConflict && (view.bound || (!root.TALibraryDB.database()&&source))){
            const review=button(t('review'),async()=>{
              review.disabled=true;
              try{
                await current.checkCurrent();let file;
                if(source && !root.nijanDesktop?.syncDirectoryPick){
                  const bytes=await source.read(key);
                  if(await root.TAFileSync.digest(bytes)!==view.file.hash)throw new Error('sync.directoryStale');
                  file=new File([bytes],view.file.name);
                  root.TASyncOverviewLink.tagFile(file,view.webSlot);
                }
                await current.checkCurrent();if(valid())exitTo(row,true,file,view.edition?{edition:view.edition,hash:view.file.hash}:null);
              }catch(error){if(valid()){say(message(error),true);review.disabled=false;}}
            },true);review.dataset.overviewReview='';controls.append(review);
          }
        }catch(error){if(valid()){const notice=node('p',message(error),'help');notice.setAttribute('role','alert');box.replaceChildren(notice);}}
      }
      function differences(rows,sides,total,editionsOnly=false){
        if(!rows?.length)return;
        const list=node('div',null,'file-overview-diffs');
        for(const d of rows){
          const label=(row.kind==='characters'?root.TACardSyncPanel:root.TAFileSyncPanel).fieldTitle(d);
          const diff=node('details');diff.append(node('summary',editionsOnly?label:label+' · '+tr('sync.from.'+d.kind)));
          diff.ontoggle=()=>{if(diff.open&&diff.childElementCount===1){for(const [side,caption] of sides){
            const line=node('div');line.append(node('strong',caption),node('pre',d[side+'Present']?d[side]:tr('sync.absent')));diff.append(line);
          }}};
          list.append(diff);
        }
        box.append(list);
        if(total>rows.length)box.append(node('p',t(editionsOnly?'moreEditions':'moreFields',{count:total}),'help'));
      }
      candidateChanged();
    }
    function checkDisplayed(){
      const checked=result;
      if(!checked || linking || !alive())return;
      checked.checkCurrent().catch(error=>{
        if(!alive() || checked!==result || linking)return;
        result=null;focusWork=null;clearPreview();results.replaceChildren();extra.replaceChildren();pager.hidden=true;say(message(error),true);
      });
    }
    root.addEventListener('quilvori-library-changed',checkDisplayed);
    root.addEventListener('focus',checkDisplayed);
    void scan(false);
    try{await closed;}
    finally{
      root.removeEventListener('quilvori-library-changed',checkDisplayed);root.removeEventListener('focus',checkDisplayed);
      ++generation;controller?.abort();clearPreview();await root.TASyncDirectory.cancel().catch(()=>{});
    }
    if(navigate){
      const {row,compare,file,edition}=navigate;
      const route=row.kind==='characters'?'characters':'lore';
      ui().openAddress(route+'.html'+(compare?'?part=sync':'')+'#'+encodeURIComponent(row.id));
      if(compare)await document.querySelector(row.kind==='characters'?'[data-card-sync]':'[data-world-sync]')?.reviewFile(file,edition);
    }
  }
  root.TASyncOverviewPanel={open,mountButton};
})(globalThis);
