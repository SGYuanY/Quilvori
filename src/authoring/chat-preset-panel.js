// A native document is edited on a copy. Every accepted change uses the same
// guarded library transaction, including restores and model-assisted changes.
(function(root){
  'use strict';
  const core=root.TAChatPresets,history=root.TAChatPresetHistory,stitch=root.TAChatPresetStitch;
  const ui=()=>root.TAUI,lib=()=>ui().state.lib,t=(key,vars)=>ui().t(key,vars);
  const owner=()=>root.TALibraryDB.identity(),same=core.sameId;
  const find=(rows,id)=>root.TAStore.byId(rows,id);
  const has=(ids,id)=>ids.some(value=>same(value,id));
  const toggle=(ids,id,on)=>on?(has(ids,id)?ids:[...ids,id]):ids.filter(value=>!same(value,id));
  const prompt=(doc,id)=>doc.prompts.find(p=>same(p.identifier,id));
  const scope=doc=>doc.prompt_order.length?stitch.scopeOf(doc):null;
  const roles=new Map([['system','系统消息'],['user','用户消息'],['assistant','助手消息']]);
  const roleText=(role='system')=>roles.has(role)?t(roles.get(role)):role;
  const sameValue=(a,b)=>root.TAStore.sameValue(a,b);
  const textError=error=>t(error.message || 'chatPreset.invalid');
  const warn=error=>ui().toast(textError(error),{kind:'warning'});
  function el(tag,cls,...children){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    for(const item of children)if(item!=null)node.append(item);
    return node;
  }
  function raw(tag,value,cls){
    const node=el(tag,cls,String(value ?? ''));node.dataset.noTranslate='';return node;
  }
  const row=(...items)=>el('div','row cp-actions',...items);
  const group=(...items)=>el('div','cp-grid',...items);
  const label=(title,input)=>el('label','field',el('span','field-label',t(title)),input);
  const info=(key,vars)=>el('p','help',t(key,vars));
  function action(key,title,fn,primary=false){
    const btn=el('button','btn btn-small'+(primary?' btn-primary':''),t(title));
    btn.type='button';btn.dataset.cp=key;
    btn.onclick=async()=>{
      if(btn.disabled)return;
      btn.disabled=true;
      try{await fn();}catch(error){warn(error);}finally{btn.disabled=false;}
    };
    return btn;
  }
  function input(key,value='',type='text'){
    const node=raw(type==='textarea'?'textarea':'input','');
    if(type!=='textarea')node.type=type;
    node.dataset.cpField=key;node.value=value;return node;
  }
  function menu(key,entries,value){
    const select=el('select');select.dataset.cpField=key;
    for(const [id,name] of entries){
      const item=new Option(String(name),String(id));item.dataset.noTranslate='';select.add(item);
    }
    if(value!=null)select.value=String(value);
    return select;
  }
  function check(key,title,on,change){
    const node=input(key,'','checkbox');node.checked=on;
    node.onchange=()=>change(node.checked);
    return el('label','check',node,el('span',null,t(title)));
  }
  function modal(title,kind){
    const dialog=el('dialog','cp-dialog'),body=el('div','cp-body stack'),status=el('p','cp-message');
    dialog.dataset.cpDialog=kind;dialog.setAttribute('aria-label',t(title));
    status.setAttribute('role','status');status.hidden=true;
    const close=action('close','关闭',dismiss);
    dialog.append(el('header','cp-header',el('h2',null,t(title)),close),status,body);
    const abort=new AbortController();
    function dismiss(){
      abort.abort();
      if(dialog.open)dialog.close();
      dialog.remove();
    }
    dialog.onclose=dismiss;
    document.body.append(dialog);dialog.showModal();
    function notice(message){status.hidden=false;status.textContent=message;dialog.scrollTop=0;}
    function button(key,title,fn,primary=false){
      return action(key,title,async()=>{
        if(dialog.getAttribute('aria-busy')==='true')return;
        status.hidden=true;
        try{
          dialog.setAttribute('aria-busy','true');body.inert=true;
          await fn();
        }catch(error){notice(textError(error));}
        finally{body.inert=false;dialog.setAttribute('aria-busy','false');}
      },primary);
    }
    return {dialog,body,notice,button,signal:abort.signal,close:dismiss};
  }
  async function pick(){
    const file=await ui().pickFile('.json,application/json',false);
    if(!file)return;
    if(file.size>16*1024*1024)throw Error('chatPreset.size');
    const text=await ui().readText(file);
    try{return {json:JSON.parse(text.replace(/^\uFEFF/,'')),name:file.name.replace(/\.json$/i,'')};}
    catch{throw Error('chatPreset.invalid');}
  }
  function report(stripped,warnings=[]){
    const block=el('details','cp-report',el('summary',null,t('chatPreset.removed',{count:stripped.length})));
    block.dataset.cpReport='';block.open=!!stripped.length || !!warnings.length;
    if(stripped.length)block.append(info('仅列出移除的字段路径，未保存凭据。'),raw('pre',stripped.map(r=>r.path).join('\n')));
    if(warnings.length)block.append(info('请核对以下未匹配或保留字段'),raw('pre',warnings.join('\n')));
    return block;
  }
  function diff(before,after){
    const text=v=>v===undefined?'—':typeof v==='string'?v:JSON.stringify(v,null,2);
    return group(el('div','cp-diff',info('修改前'),raw('pre',text(before))),
      el('div','cp-diff',info('修改后'),raw('pre',text(after))));
  }
  const drafts=new Map();
  let library,selected,feedback,queued;
  function reset(){
    if(library!==owner()){
      library=owner();drafts.clear();selected=feedback=queued=undefined;
    }
  }
  function guard(expected,identity){
    const live=find(lib().chatPresets,expected.id);
    if(identity!==owner() || !live || !sameValue(live,expected))throw Error('chatPreset.stale');
    return live;
  }
  async function save(next,expected,reason,identity,notice){
    if(identity!==owner())throw Error('chatPreset.stale');
    const live=expected?guard(expected,identity):null;
    if(!core.valid(next) || live && !same(live.id,next.id) || !live && find(lib().chatPresets,next.id))
      throw Error('chatPreset.invalid');
    const doc=structuredClone(next);
    if(live && reason!=='恢复预设快照')doc.meta.updatedAt=new Date().toISOString();
    const chatPresets=live?lib().chatPresets.map(p=>p===live?doc:p):[doc,...lib().chatPresets];
    const snapshots=live?[history.createSnapshot(live,t(reason))]:[];
    await ui().commitLibrary({...lib(),chatPresets},[],false,null,{chatPresetSnapshots:snapshots});
    drafts.delete(String(doc.id));selected=doc.id;feedback=notice;
    if(ui().state.route==='prompts')ui().renderStage();
    ui().toast(t('预设已保存。'),{kind:'success'});
  }
  function create(name){
    return core.createDefaultChatPreset(name || t('新建预设')+' '+(lib().chatPresets.length+1));
  }
  function fromFragment(fragment){
    reset();queued=fragment;
    ui().openAddress('prompts.html?tab=native');
  }
  function newPreset(identity){
    const box=modal('新建预设','new'),name=input('name',create().name);
    box.body.append(label('预设名称',name),box.button('create','新建预设',async()=>{
      await save(create(name.value.trim()),null,'新建预设',identity);box.close();
    },true));
    name.focus();name.select();
  }
  async function importJson(identity){
    const data=await pick();if(!data || identity!==owner())return;
    const {preset,stripped,warnings}=core.importNativePreset(data.json,{name:data.name});
    const box=modal('导入 ST JSON','import');
    box.body.append(raw('strong',preset.name),report(stripped,warnings),box.button('import-confirm','导入',async()=>{
      await save(preset,null,'导入',identity,{stripped,warnings});box.close();
    },true));
  }
  function convert(identity){
    const box=modal('复制旧预设','convert'),rows=lib().promptPresets;
    const select=menu('legacy',rows.map(p=>[p.id,p.name])),summary=el('div');
    const update=()=>{
      const source=find(rows,select.value);
      const {preset,changes}=core.convertLegacyPromptPreset(source);
      summary.replaceChildren(info('chatPreset.converted',{markers:changes.addedMarkers.length,
        params:Object.keys(changes.parameters).length,renamed:changes.renamed.length}),report(changes.stripped),
        box.button('convert-confirm','复制为原生预设',async()=>{
          if(!sameValue(source,find(lib().promptPresets,source.id)))throw Error('chatPreset.stale');
          await save(preset,null,'复制旧预设',identity);box.close();
        },true));
    };
    select.onchange=update;
    if(rows.length){box.body.append(label('旧提示词块兼容',select),summary);update();}
    else box.body.append(info('还没有预设'));
  }
  function download(doc){
    const data=core.exportNativePreset(doc);
    ui().downloadJson(ui().safeName(doc.name)+'.json',data);
  }
  async function versions(ctx,undo=false){
    const {doc,identity,commit}=ctx;
    const state=await history.read();guard(doc,identity);
    const rows=state.snapshots.filter(r=>same(r.presetId,doc.id)).reverse();
    if(undo){
      if(!rows.length)throw Error('暂无预设快照');
      return commit(rows[0].value,'恢复预设快照');
    }
    const box=modal('快照历史','history'),limit=input('limit',state.limits.find(r=>same(r.presetId,doc.id))?.keep ?? '','number');
    limit.min=1;limit.step=1;
    box.body.append(row(label('保留快照数',limit),box.button('limit','保存上限',async()=>{
      guard(doc,identity);
      if(!Number.isSafeInteger(limit.valueAsNumber) || limit.valueAsNumber<1)throw Error('chatPreset.invalid');
      await history.setLimit(doc.id,limit.valueAsNumber);box.close();await versions(ctx);
    })),info('降低上限会移除较早的快照。'));
    if(!rows.length)box.body.append(info('暂无预设快照'));
    for(const item of rows){
      const details=el('details','cp-version',raw('summary',new Date(item.time).toLocaleString()+' · '+item.reason+' · '+item.label));
      details.append(raw('pre',JSON.stringify(core.exportNativePreset(item.value),null,2)),
        box.button('restore','恢复预设快照',async()=>{await commit(item.value,'恢复预设快照');box.close();}));
      box.body.append(details);
    }
  }
  const params=[
    ['temperature','温度'],['top_p','Top P'],['top_k','Top K'],['min_p','Min P'],
    ['presence_penalty','存在惩罚'],['frequency_penalty','频率惩罚'],['repetition_penalty','重复惩罚'],
    ['openai_max_context','上下文长度'],['openai_max_tokens','最大输出'],['seed','随机种子'],
  ];
  let refreshParameters;
  root.addEventListener?.('quilvori-credential-status',()=>refreshParameters?.());
  function parameters(doc,changed){
    const details=el('details','cp-params paper',el('summary',null,t('采样与上下文')));
    const inputs=group(),hints=new Map(),edited=new Set();
    function refresh(){
      const config=root.NIJANModel?.load() ?? {};
      const support=root.TAChatPresetAssembly.resolveSamplingSupport(doc,config.protocol,config.providerId,config);
      for(const [key,hint] of hints){
        const row=support.rows.find(item=>item.key===key);
        hint.dataset.samplingStatus=row?.status ?? '';
        const state=edited.has(key)?'待保存':row?'已保存':'可编辑';
        const value=row?.wireValue!=null?' · '+row.wireField+' = '+row.wireValue:'';
        hint.textContent=key+' · '+t(state)+(row?' · '+support.protocol+' · '+t(row.reasonKey)+value:'');
      }
    }
    refreshParameters=()=>{if(details.isConnected)refresh();else refreshParameters=null;};
    details.ontoggle=()=>{if(details.open)refresh();};
    details.append(info('参数随预设保存。实际生效取决于酒馆使用的协议与模型。'),inputs);
    for(const [key,title] of params){
      const value=doc.rawParams[key],control=input(key,value ?? '','number');
      control.step='any';
      const hint=raw('small','');hints.set(key,hint);
      control.oninput=()=>{
        if(control.value==='')delete doc.rawParams[key];
        else doc.rawParams[key]=control.valueAsNumber;
        edited.add(key);refresh();changed();
      };
      const field=label(title,control);field.append(hint);inputs.append(field);
    }
    const stream=raw('small','');hints.set('stream_openai',stream);
    details.append(check('stream_openai','流式输出',doc.rawParams.stream_openai===true,on=>{
      doc.rawParams.stream_openai=on;edited.add('stream_openai');refresh();changed();
    }),stream);
    refresh();
    return details;
  }
  function editor(host,draft,changed){
    const doc=draft.value,order=scope(doc)?.order;
    const ordered=order?.map(r=>({row:r,p:prompt(doc,r.identifier)})) ?? [];
    const unlisted=doc.prompts.filter(p=>!ordered.some(r=>r.p===p));
    const list=el('div','cp-sequence'),form=el('div','stack cp-block-editor');
    const items=[...ordered,...unlisted.map(p=>({p}))];
    const active=items.find(r=>same(r.p?.identifier,draft.focus)) ?? items.find(r=>r.p);
    draft.focus=active?.p.identifier;
    const paint=()=>editor(host,draft,changed);
    const put=(p,row)=>{
      if(!order)return;
      if(row)order.splice(order.indexOf(row),1);
      else order.push({identifier:p.identifier,enabled:true});
      changed();paint();
    };
    const add=action('add','添加提示块',()=>{
      const p={identifier:core.uid('prompt'),name:t('新提示块'),role:'system',content:'',marker:false,injection_position:0};
      doc.prompts.push(p);order?.push({identifier:p.identifier,enabled:true});draft.focus=p.identifier;changed();paint();
    });
    const choices=menu('scope',doc.prompt_order.map(s=>[s.character_id,'character_id · '+s.character_id]),doc.meta.activeScopeId);
    choices.onchange=()=>{
      doc.meta.activeScopeId=stitch.scopeOf(doc,choices.value).character_id;changed();paint();
    };
    const addScope=action('new-scope','添加作用域',()=>{
      const box=modal('添加作用域','scope'),id=input('character_id');
      box.body.append(label('角色 ID',id),box.button('scope-confirm','添加作用域',()=>{
        const value=id.value.trim();
        if(!value || doc.prompt_order.some(s=>same(s.character_id,value)))throw Error('chatPreset.collision');
        doc.prompt_order.push({character_id:value,order:structuredClone(order ?? [])});doc.meta.activeScopeId=value;
        box.close();changed();paint();
      },true));
    });
    const layout=el('div','cp-editor',list,form);
    host.replaceChildren(row(label('执行作用域',choices),addScope,add),info('主序列按作用域排列。深度内的排序权重由 injection_order 决定。'),layout);
    for(const [i,item] of items.entries()){
      const {p,row:ref}=item;
      if(!p){list.append(raw('span','? '+ref.identifier));continue;}
      const marker=stitch.isMarker(p),locked=has(doc.meta.lockedIdentifiers,p.identifier);
      const badge=marker?t('系统占位块'):p.injection_position===1?'@D'+(p.injection_depth ?? 4):roleText(p.role);
      const btn=el('button','cp-select',raw('strong',p.name || p.identifier),
        raw('small',[badge,!ref?t('未编入'):(ref.enabled ?? p.enabled)===false?t('已禁用'):'',locked?t('已锁定'):'',
          has(doc.meta.noSendIdentifiers,p.identifier)?t('不送模'):''].filter(Boolean).join(' · ')));
      btn.type='button';btn.dataset.cpBlock=String(p.identifier);
      btn.setAttribute('aria-pressed',String(item===active));
      btn.onclick=()=>{draft.focus=p.identifier;paint();listFocus(host,draft.focus);};
      const line=el('div','cp-line',btn);
      if(ref){
        for(const by of [-1,1]){
          const move=action(by<0?'up':'down',by<0?'上移':'下移',()=>{
            order.splice(i,1);order.splice(i+by,0,ref);draft.focus=p.identifier;changed();paint();listFocus(host,draft.focus);
          });
          move.disabled=locked || !order[i+by] || has(doc.meta.lockedIdentifiers,order[i+by].identifier);
          line.append(move);
        }
      }
      list.append(line);
    }
    if(!active)return;
    const {p,row:ref}=active,id=p.identifier,marker=stitch.isMarker(p),locked=has(doc.meta.lockedIdentifiers,id);
    const enabled=check('enabled','启用',!!ref && (ref.enabled ?? p.enabled ?? true),on=>{ref.enabled=on;changed();paint();});
    enabled.querySelector('input').disabled=!ref || locked;
    const tools=row(enabled);
    for(const [key,title] of [['lockedIdentifiers','锁定提示块'],['noSendIdentifiers','不送模']]){
      tools.append(check(key,title,has(doc.meta[key],id),on=>{
        doc.meta[key]=toggle(doc.meta[key],id,on);changed();paint();
      }));
    }
    if(!marker && order){
      const move=action('membership',ref?'移出当前序列':'加入当前序列',()=>put(p,ref));
      move.disabled=locked;tools.append(move);
    }
    form.append(raw('small','ID · '+id),tools);
    if(marker){form.append(info('系统占位块由酒馆填充，正文只读。'));return;}
    const fields=el('fieldset','stack'),name=input('block-name',p.name ?? ''),content=input('content',p.content ?? '','textarea');
    const role=menu('role',[...new Set([p.role ?? 'system',...roles.keys()])].map(r=>[r,roleText(r)]),p.role);
    const position=menu('position',[[0,t('主序列')],[1,t('绝对深度')]],p.injection_position===1?1:0);
    content.rows=10;fields.disabled=locked;
    name.oninput=()=>{p.name=name.value;changed();};
    content.oninput=()=>{p.content=content.value;changed();};
    role.onchange=()=>{p.role=role.value;changed();};
    position.onchange=()=>{p.injection_position=Number(position.value);changed();paint();};
    fields.append(group(label('提示块名称',name),label('角色',role)),label('提示块正文',content),label('注入位置',position));
    if(p.injection_position===1){
      const numbers=group();
      for(const [key,title,value] of [['injection_depth','注入深度',4],['injection_order','深度内排序权重',100]]){
        const number=input(key,p[key] ?? value,'number');number.step='1';
        if(key==='injection_depth')number.min='0';
        number.oninput=()=>{p[key]=number.valueAsNumber;changed();};
        numbers.append(label(title,number));
      }
      fields.append(numbers);
    }
    const trigger=input('injection_trigger',(p.injection_trigger || []).join(', '));
    trigger.oninput=()=>{p.injection_trigger=trigger.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);changed();};
    fields.append(label('触发条件（逗号分隔）',trigger));
    if(p.quilvori_world_entry)fields.append(raw('pre',JSON.stringify(p.quilvori_world_entry,null,2)));
    if(p.quilvori_stitch_source?.name)fields.append(raw('small',t('来源')+' · '+p.quilvori_stitch_source.name));
    const remove=action('remove','删除提示块',()=>{
      const box=modal('删除提示块','remove');
      box.body.append(info('将从所有作用域移除这个提示块。'),raw('strong',p.name || id),
        box.button('remove-confirm','删除',()=>{
          doc.prompts=doc.prompts.filter(item=>item!==p);
          for(const s of doc.prompt_order)s.order=s.order.filter(item=>!same(item.identifier,id));
          doc.meta.noSendIdentifiers=toggle(doc.meta.noSendIdentifiers,id,false);
          box.close();changed();paint();
        }));
    });
    fields.append(remove);form.append(fields);
  }
  function listFocus(host,id){
    const btn=[...host.querySelectorAll('[data-cp-block]')].find(el=>same(el.dataset.cpBlock,id));
    btn?.focus({preventScroll:true});btn?.scrollIntoView({block:'nearest'});
  }
  function render(pane){
    reset();
    const identity=owner(),docs=lib().chatPresets,doc=find(docs,selected) ?? docs[0];
    selected=doc?.id;
    const tools=root.TAChatPresetTools;
    const bar=row(action('new','新建预设',()=>newPreset(identity),true),action('import','导入 ST JSON',()=>importJson(identity)),
      action('convert','复制旧预设',()=>convert(identity)));
    pane.className='cp-native stack';
    pane.replaceChildren(el('div','cp-header',el('h2',null,t('原生对话预设')),bar));
    if(feedback){pane.append(report(feedback.stripped,feedback.warnings));feedback=null;}
    if(!doc){
      pane.append(el('section','paper cp-empty',el('h3',null,t('还没有原生对话预设')),
        info('从默认预设开始，或导入酒馆的对话补全 JSON。')));
      if(queued)pane.append(info('新建或导入一份目标预设后即可缝合。'));
      return;
    }
    const key=String(doc.id);
    let draft=drafts.get(key);
    if(!draft || !sameValue(draft.base,doc)){
      if(draft?.dirty)warn(Error('chatPreset.stale'));
      draft={base:structuredClone(doc),value:structuredClone(doc),focus:draft?.focus};
      drafts.set(key,draft);
    }
    const ctx={doc:draft.base,identity,
      guard(){if(!pane.isConnected || draft.dirty)throw Error(draft.dirty?'请先保存或放弃编辑。':'chatPreset.stale');
        return guard(draft.base,identity);},
      commit(next,reason){ctx.guard();return save(next,draft.base,reason,identity);},
      locate(id){draft.focus=id;render(pane);listFocus(pane,id);},
      target(targetId,block){
        const other=drafts.get(String(targetId));
        if(other?.dirty)throw Error('请先保存或放弃编辑。');
        selected=targetId;queued=block;render(pane);
      }};
    const name=input('name',draft.value.name),libraryMenu=menu('library',docs.map(p=>[p.id,p.name+(drafts.get(String(p.id))?.dirty?' *':'')]),doc.id);
    libraryMenu.onchange=()=>{selected=libraryMenu.value;render(pane);};
    const status=el('small','cp-status');status.setAttribute('role','status');
    const discard=action('discard','放弃编辑',()=>{drafts.delete(key);render(pane);});
    const submit=action('save','保存预设',async()=>{
      if(!core.valid(draft.value) || pane.querySelector('input:invalid'))throw Error('chatPreset.invalid');
      await save(draft.value,draft.base,'保存预设',identity);
    },true);
    function update(){
      status.textContent=t(draft.dirty?'待保存':'已保存');
      discard.disabled=submit.disabled=!draft.dirty;
    }
    function changed(){draft.dirty=true;update();}
    name.oninput=()=>{draft.value.name=name.value;changed();};update();
    const invoke=fn=>()=>{ctx.guard();return fn(ctx);};
    const duplicate=async()=>{
      const next=structuredClone(doc),now=new Date().toISOString();
      next.id=core.uid('chat');next.name+=' · '+t('副本');
      Object.assign(next.meta,{derivedFrom:doc.id,createdAt:now,updatedAt:now});
      await save(next,null,'派生副本',identity);
    };
    const actions=row(action('stitch','积木缝合器',invoke(tools.stitch),true),
      action('structure','结构拆解',invoke(tools.structure)),action('revise','AI 局部改稿',invoke(tools.revise)),
      action('sync','比对与同步',invoke(tools.sync)),action('duplicate','派生副本',invoke(duplicate)),
      action('export','导出 ST JSON',invoke(()=>download(doc))),action('history','快照历史',invoke(versions)),
      action('undo','撤销上次更改',invoke(()=>versions(ctx,true))));
    const host=el('section','paper stack');
    pane.append(el('section','paper stack',group(label('选择预设',libraryMenu),label('预设名称',name),
      row(status,submit,discard)),actions),parameters(draft.value,changed),host);
    editor(host,draft,changed);
    if(queued && !draft.dirty){
      const source=queued;queued=null;
      tools.stitch(ctx,source);
    }else if(queued)pane.append(info('请先保存或放弃编辑。'));
  }
  root.TAChatPresetPanel={render,fromFragment,helpers:{el,raw,row,group,label,input,menu,check,info,action,modal,pick,report,diff,
    t,ui,lib,owner,has,toggle,prompt,scope,find,download,sameValue,roleText}};
})(globalThis);
