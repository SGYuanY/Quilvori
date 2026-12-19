/* Session list and editable consensus notes. Keep the main editor alive
   during a list refresh, including while a note has IME composition focus. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,core=()=>root.TACreationSessions;
  const tr=key=>ui().t(key),same=(a,b)=>root.TAStore.sameId(a,b);
  const owner=()=>root.TALibraryDB?.identity?.();
  const kinds={character:'新角色卡',world:'新世界书','pair-refine':'新精修'};
  const stages={drafting:'草稿未入库',draft_ready:'草稿待采纳',adopted:'已入库·可续改'};
  const title=row=>row.title?.trim() || row.brief?.trim().split(/\r?\n/)[0].slice(0,60) || tr(kinds[row.kind]);
  const failure=error=>ui().toast(tr(error?.message || '保存当前会话失败，请重试。'),{kind:'error'});
  function node(tag,cls,text){
    const element=document.createElement(tag);
    if(cls)element.className=cls;
    if(text!=null)element.textContent=text;
    return element;
  }
  function authored(tag,cls,text){
    const element=node(tag,cls,text);
    element.dataset.noTranslate='';
    return element;
  }
  function button(key,data,value,click,primary=false){
    const control=node('button','btn btn-small'+(primary?' btn-primary':''),tr(key));
    control.type='button';control.dataset[data]=value;
    control.onclick=click;
    return control;
  }
  let opener;
  function setOpener(fn){opener=fn;}
  function open(id){return opener?.(id);}
  async function workLink(host,kind,id,onOpen=open){
    if(!host || root.TAStore.idKey(id)===undefined)return;
    const identity=owner();
    try{
      const key=await core().linkFor(kind,id);
      if(identity!==owner() || key===null || host.querySelector('[data-session-link]'))return;
      const link=button('回到原创作会话','sessionLink',key,async()=>{
        try{if(identity===owner())await onOpen(key);}catch(e){failure(e);}
      });
      host.append(link);
      return link;
    }catch{/* A missing history link must not interrupt a manuscript editor. */}
  }
  function notes(initial,change){
    const panel=node('details','session-memory');
    panel.append(node('summary',null,tr('创作共识记忆卡')),
      node('p','help',tr('本轮新指令永远优先于历史记忆。')),
      node('p','help',tr('每行一条。删除整行即可移除该条记忆。')));
    const controls=new Map();
    let digest=initial ?? core().create().memoryDigest;
    function read(){
      const data={};
      for(const [key,control] of controls){
        data[key]=key==='toneAndGenre'?control.value:control.value.split(/\r?\n/).filter(line=>line.trim());
      }
      return data;
    }
    for(const [key,label] of Object.entries({toneAndGenre:'题材基调',lockedFacts:'已锁定事实',
      rejectedDirections:'已否决方向',acceptedSummary:'已采纳内容摘要'})){
      const field=node('label','field'),control=authored('textarea');
      control.dataset.digest=key;control.rows=key==='toneAndGenre'?2:3;
      control.value=key==='toneAndGenre'?digest[key]:digest[key].join('\n');
      controls.set(key,control);
      control.oninput=()=>{
        try{
          digest=core().extractDigestPatch(digest,read());
          change({memoryDigest:digest});
        }catch(e){failure(e);}
      };
      field.append(node('span','field-label',tr(label)),control);panel.append(field);
    }
    return {panel,readDigest:()=>structuredClone(digest)};
  }
  let view={};
  function mount(host,options={}){
    let session=options.session,rows=[],revision=0,acting=false,loaded=false;
    const identity=owner(),current=row=>same(session?.id,row.id);
    if(identity!==view.owner)view={owner:identity};
    const sidebar=node('details','creation-sessions'),body=node('div','session-body');
    const top=node('div','session-actions'),filters=node('div','session-filters'),list=node('div','session-list');
    const busy=()=>acting || (typeof options.busy==='function'?options.busy():options.busy);
    const valid=()=>identity===owner() && sidebar.parentNode===host && host.isConnected;
    sidebar.open=view.open ?? true;
    sidebar.ontoggle=()=>{if(valid())view.open=sidebar.open;};
    sidebar.dataset.sessionId=session?.id ?? '';
    sidebar.append(node('summary',null,tr('创作历史')),body);
    host.querySelector(':scope > .creation-sessions')?.remove();
    host.prepend(sidebar);
    const search=authored('input'),filter=node('select');
    search.type='search';search.dataset.sessionSearch='';search.placeholder=tr('搜索创作会话');
    search.setAttribute('aria-label',search.placeholder);search.value=view.query ?? '';
    filter.dataset.sessionFilter='';filter.setAttribute('aria-label',tr('会话状态'));
    for(const [value,key] of [['all','全部'],['draft','草稿未入库'],['adopted','已入库·可续改']]){
      const option=node('option',null,tr(key));
      option.value=value;filter.append(option);
    }
    filter.value=view.filter ?? 'all';
    filter.onchange=()=>{view.filter=filter.value;paint();};
    search.oninput=()=>{view.query=search.value;paint();};
    filters.append(search,filter);
    const memory=notes(session?.memoryDigest,patch=>{
      if(!valid())return;
      Promise.resolve(options.onChange?.(patch)).catch(failure);
    });
    memory.panel.open=view.notes ?? false;
    memory.panel.ontoggle=()=>{if(valid())view.notes=memory.panel.open;};
    const action=fn=>async()=>{
      if(!valid() || busy())return;
      acting=true;
      try{
        if(await options.beforeAction?.()===false || !valid())return;
        await fn();
      }catch(e){failure(e);}
      finally{acting=false;}
    };
    for(const [kind,key] of [['character','+ 开新卡'],['world','+ 开新书'],['pair-refine','+ 新精修']]){
      top.append(button(key,'sessionNew',kind,action(()=>options.onNew?.(kind)),kind==='character'));
    }
    const clear=button('清理已入库会话','sessionClear','',action(async()=>{
      if(!await confirm('清理已入库会话','只删除已入库会话和记忆，资料库中的作品会保留。'))return;
      const ids=await core().clearArchived();
      if(valid()){await options.onDeleted?.(ids);await refresh();}
    }));
    if(!root.TALibraryDB?.database?.())body.append(node('p','help',tr('本机存储不可用，会话仅在当前窗口中保留。')));
    body.append(top,memory.panel,filters,list,clear);
    if(busy())for(const el of body.querySelectorAll('button,textarea'))el.disabled=true;
    async function confirm(key,detail,content){
      const answer=await ui().ask({title:tr(key),body:tr(detail),content,
        actions:[{id:'cancel',label:tr('取消')},{id:'yes',label:tr(key),kind:'btn-primary'}]});
      return answer==='yes' && valid();
    }
    async function patch(row,changes){
      if(current(row))await options.onChange?.(changes);
      else{
        const live=await core().get(row.id);
        if(live?.updatedAt!==row.updatedAt)throw Error('创作会话已在别处更新，请重新打开。');
        await core().save({...live,...changes});
      }
      if(valid())await refresh();
    }
    async function rename(row){
      const field=node('label','field'),input=authored('input');
      input.value=title(row);input.dataset.sessionTitle='';
      field.append(node('span','field-label',tr('会话名称')),input);
      if(await confirm('重命名','输入新的会话名称。',field) && input.value.trim())await patch(row,{title:input.value.trim()});
    }
    async function remove(row){
      const content=node('div');content.append(authored('strong',null,title(row)));
      if(!await confirm('删除会话','只删除这条会话和记忆，资料库中的作品会保留。',content))return;
      const expected=current(row)?session.updatedAt:row.updatedAt;
      await core().remove(row.id,expected);
      if(valid()){await options.onDeleted?.([row.id]);await refresh();}
    }
    function item(row){
      const selected=current(row);
      const card=node('article','session-item'+(selected?' is-current':''));
      const openButton=button('回到原创作会话','sessionOpen',row.id,action(()=>options.onOpen?.(row.id)));
      openButton.classList.add('session-title');
      const name=authored('strong',null,title(row));
      openButton.replaceChildren(name,node('small',null,tr(stages[row.status])));
      if(selected){card.setAttribute('aria-current','true');openButton.setAttribute('aria-current','true');}
      const tools=node('div','session-actions');
      const pin=button(row.pinned?'取消置顶':'置顶','sessionPin',row.id,action(()=>patch(row,{pinned:!row.pinned})));
      pin.setAttribute('aria-pressed',String(row.pinned));
      tools.append(pin,button('重命名','sessionRename',row.id,action(()=>rename(row))),
        button('删除','sessionDelete',row.id,action(()=>remove(row))));
      card.append(openButton,tools);
      if(typeof options.busy==='function'?options.busy():options.busy)
        for(const control of card.querySelectorAll('button'))control.disabled=true;
      return card;
    }
    function paint(){
      const q=search.value.trim().toLocaleLowerCase(),filterValue=filter.value;
      const matches=rows.filter(row=>(filterValue==='all' || (filterValue==='adopted')===(row.status==='adopted'))
        && (!q || title(row).toLocaleLowerCase().includes(q) || row.brief?.toLocaleLowerCase().includes(q)));
      matches.sort((a,b)=>Number(b.pinned)-Number(a.pinned) || Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
      const previous=list.scrollTop;
      list.replaceChildren(...matches.map(item));
      if(!matches.length)list.append(node('p','help',tr(rows.length?'没有匹配的会话。':'还没有创作会话。')));
      list.scrollTop=previous;
      clear.hidden=!rows.some(row=>row.status==='adopted');
    }
    async function refresh(latest){
      if(!valid())return;
      if(latest && (!session || same(session.id,latest.id)))session=latest;
      const generation=++revision;
      try{
        // Frequent keystroke saves already carry the updated metadata. Avoid
        // walking all large manuscripts on every edit to the active session.
        if(!latest || !loaded){
          const saved=await core().summaries();
          if(!valid() || generation!==revision)return;
          rows=saved;loaded=true;
        }
        if(session && session.stamp!==null){
          const index=rows.findIndex(current);
          if(index<0)rows.unshift(session);
          else if(session.updatedAt>=rows[index].updatedAt)rows[index]={...rows[index],...session};
        }
        paint();
      }catch(e){if(valid() && generation===revision)failure(e);}
    }
    void refresh();
    return {refresh,readDigest:memory.readDigest};
  }
  root.TACreationSessionsPanel={mount,workLink,setOpener,open};
})(globalThis);
