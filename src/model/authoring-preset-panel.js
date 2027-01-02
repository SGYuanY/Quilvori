// Bind by ID only. The selected document stays in the native preset library.
(function(root){
  'use strict';
  const engine=root.TAAuthoringPreset,ui=()=>root.TAUI,t=(key,vars)=>ui().t(key,vars);
  const library=()=>ui().state.lib;
  const defaultConfig=()=>({version:1,default:engine.emptyBinding(),byProfile:{}});
  const owns=(config,id)=>!!id && Object.hasOwn(config.byProfile,id);
  const broken='底层创作预设或作用域已失效，请到创作偏好重新选择或关闭。';
  function element(tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function select(parent,key,id,rows,value,choose){
    const label=element('label',null,'field'),menu=element('select');
    menu.id=id;
    menu.dataset.noTranslate='';
    for(const [key,text,disabled] of rows){
      const option=element('option',text);
      option.value=String(key);
      option.disabled=!!disabled;
      menu.append(option);
    }
    menu.value=String(value ?? '');
    menu.onchange=()=>choose(menu.value);
    label.append(element('span',t(key),'field-label'),menu);
    parent.append(label);
    return menu;
  }
  function check(parent,key,id,value,change){
    const label=element('label',null,'check'),box=element('input');
    box.type='checkbox';
    if(id)box.id=id;
    box.checked=!!value;
    box.onchange=()=>change(box.checked);
    label.append(box,element('span',key?t(key):''));
    parent.append(label);
    return box;
  }
  const stale='目标已更改，请重新检查后再应用。';
  const owner=()=>root.TALibraryDB?.identity?.();
  const warn=key=>ui().toast(t(key),{kind:'warning'});
  function button(id,key,fn){
    const node=element('button',t(key),'btn btn-small');
    node.type='button';node.id='authoring-base-'+id;node.onclick=fn;
    return node;
  }
  function refreshBadge(){
    for(const host of root.document?.querySelectorAll?.('[data-authoring-badge]') ?? [])host.refreshAuthoringBadge?.();
  }
  function save(config){
    library().settings.authoringBasePreset=config;
    ui().markDirty('settings');
    refreshBadge();
  }
  function updated(config,profile,next){
    if(!profile)return {...config,default:next};
    const byProfile={...config.byProfile};
    if(next)byProfile[profile]=next;
    else delete byProfile[profile];
    return {...config,byProfile};
  }
  function pauseBinding(profileId,name){
    const lib=library(),config=lib.settings.authoringBasePreset,binding=engine.bindingFor(lib,profileId);
    const doc=root.TAStore.byId(lib.chatPresets,binding?.presetId);
    if(!binding?.enabled || !doc || (name!=null && name!==doc.name) ||
        profileId && !root.NIJANModel.listProfiles().some(row=>row.id===profileId)){
      warn(stale);return false;
    }
    save(updated(config,owns(config,profileId)?profileId:'',{...binding,enabled:false}));
    return true;
  }
  function openSettings(profileId,presetId){
    const config=library().settings.authoringBasePreset;
    const override=config && owns(config,profileId);
    if(ui().openSettings({focus:'authoring-base-preset-panel',profileId:override?profileId:undefined})===false)return;
    if(presetId!=null)document.getElementById('authoring-base-preset-panel')?.offer?.(presetId);
  }
  const riskLabels={format_lock:'输出格式锁',st_macro:'未展开的酒馆宏',assistant_prefill:'助手预填受限',large_block:'较大规则块'};
  function describeBlock(node,block,index){
    if(block.privateBlock){
      node.append(element('small',t('仅本地保留·不发送')));
      return;
    }
    const markers=element('div',null,'qv-base-meta'),{tokens,risks}=engine.inspectBlock(block);
    const position=block.absolute?'@D'+block.depth:t(block.afterHistory?'后置规则':'前置规则');
    markers.append(element('small',t('model.baseBlock',{position,role:block.role,tokens})));
    if(!block.enabled)markers.append(element('small',t('未启用或无正文')));
    for(const risk of risks){
      const tag=element('span',t(riskLabels[risk]),'qv-base-risk');
      tag.dataset.risk=risk;markers.append(tag);
    }
    node.append(markers);
    if(!block.content.trim())return;
    const text=element('p',null,'qv-base-excerpt');
    text.dataset.noTranslate='';text.hidden=true;text.id='base-excerpt-'+index;
    const expand=button('peek-'+index,'预览正文',()=>{
      text.hidden=!text.hidden;
      if(!text.hidden && !text.textContent){
        const chars=Array.from(block.content.slice(0,402));
        text.textContent=chars.slice(0,200).join('')+(chars.length>200?'…':'');
      }
      expand.setAttribute('aria-expanded',String(!text.hidden));
      expand.textContent=t(text.hidden?'预览正文':'收起正文');
    });
    expand.setAttribute('aria-controls',text.id);expand.setAttribute('aria-expanded','false');
    markers.append(expand);node.append(text);
  }
  function preview(fields,doc,selected,profileId,expanded){
    const model=root.NIJANModel;
    const binding={...selected,enabled:true,includeWritingTasks:true};
    const resolution=engine.resolve({chatPresets:[doc],settings:{authoringBasePreset:{...defaultConfig(),default:binding}}},'edit');
    const cfg=model.load(profileId);
    cfg.maxOutputTokens=model.effectiveOutputLimit(profileId);
    const info=engine.previewWireSequence(resolution,cfg.protocol,cfg);
    const {manual,context}=model.capabilities(profileId),size=manual || context;
    const details=element('details');
    details.open=!!expanded;
    details.append(element('summary',t('最终消息角色序列预览与预估 Token')));
    details.append(element('p',t('model.basePreview',{count:resolution.count,tokens:info.tokens,skipped:info.skippedPrivateCount}),'help'));
    const segments=element('ol',null,'qv-base-segments');
    segments.append(element('li',t('model.baseOpening',{count:info.preCount,tokens:info.preTokens})),
      element('li',t('任务指令与稿件')),
      element('li',t('model.baseEnding',{count:info.postCount,tokens:info.postTokens})));
    details.append(segments);
    if(size)details.append(element('p',t('model.baseWindow',{percent:(info.tokens*100/size).toFixed(1),size}),'help qv-base-window'));
    const sequence=element('div',null,'qv-base-sequence');
    sequence.dataset.noTranslate='';
    for(const role of info.roles)sequence.append(element('span',role));
    details.append(sequence);
    if(info.note)details.append(element('p',t(info.note),'help'));
    fields.append(details);
    if(!resolution.active)fields.append(element('p',t('还没有选中可发送的规则。'),'help'));
    if(size?info.tokens>size/4:info.tokens>4000)
      fields.append(element('p',t('预设占用较多上下文，建议精简规则，为稿件留出空间。'),'qv-base-warning'));
  }
  function writingCopy(doc,scopeId){
    const ids=engine.compatibleBlockIds(doc,scopeId),allowed=new Set(ids.map(String));
    const risky=new Set(engine.blocks(doc,scopeId).filter(row=>row.enabled && !allowed.has(String(row.id))).map(row=>String(row.id)));
    const copy=structuredClone(doc),now=new Date().toISOString();
    copy.id=root.TAStore.uid('chat');
    copy.name=t('model.baseCopy',{name:doc.name});
    const scope=engine.scopeOf(copy,scopeId);
    for(const row of scope.order)if(risky.has(String(row.identifier)))row.enabled=false;
    Object.assign(copy.meta,{derivedFrom:doc.id,createdAt:now,updatedAt:now,activeScopeId:scope.character_id});
    delete copy.meta.isTemplate;delete copy.meta.templateSummary;delete copy.meta.linkedWorks;
    return copy;
  }
  function mount(host,requestedProfileId){
    if(!host || !library()?.settings)return;
    const model=root.NIJANModel,catalog=root.TAChatPresetCatalog;
    let profile=requestedProfileId || '',proposal,saving=false;
    // A workbench shortcut is just a preview. Closing settings or changing
    // scope leaves the active binding untouched until explicit confirmation.
    host.offer=id=>{
      const doc=root.TAStore.byId(library().chatPresets,id);
      if(!doc)return warn(stale);
      proposal={...engine.emptyBinding(),presetId:doc.id,blockIds:engine.compatibleBlockIds(doc),enabled:true};
      render();
    };
    function render(){
      const lib=library(),identity=owner(),docs=lib.chatPresets || [],snapshot=lib.settings.authoringBasePreset;
      const config=snapshot ?? defaultConfig();
      const profiles=model.listProfiles().filter(row=>!['constructor','prototype','__proto__'].includes(row.id));
      if(!profiles.some(row=>row.id===profile))profile='';
      const override=owns(config,profile),inherited=profile && !override;
      const selected=proposal ?? (override?config.byProfile[profile]:config.default);
      const doc=root.TAStore.byId(docs,selected.presetId);
      const target=profile || model.effectiveProfileId('edit');
      const expanded=host.querySelector('details')?.open;
      const scroll=host.querySelector('.qv-base-blocks')?.scrollTop;
      const focus=host.contains(document.activeElement)?document.activeElement.id:'';
      const heading=element('div',null,'qv-base-heading'),fields=element('fieldset');
      function current(){
        return !saving && heading.isConnected && identity===owner() && library()===lib &&
          lib.settings.authoringBasePreset===snapshot && (!doc || root.TAStore.byId(lib.chatPresets,doc.id)===doc);
      }
      function change(next){
        if(!current()){warn(stale);return;}
        if(proposal)proposal=next;
        else save(updated(config,profile,next));
        render();
      }
      const patch=values=>change({...selected,...values});
      async function create(make){
        if(fields.disabled)return;
        if(!current())return warn(stale);
        saving=fields.disabled=true;
        try{
          const next=make();
          if(!root.TAChatPresets.valid(next) || root.TAStore.byId(docs,next.id))throw Error('chatPreset.invalid');
          const blockIds=engine.compatibleBlockIds(next);
          const binding={...selected,enabled:true,presetId:next.id,blockMode:'selected',blockIds,
            scopeId:next.meta.activeScopeId,includeWritingTasks:true};
          const settings={...lib.settings,authoringBasePreset:updated(config,profile,binding)};
          await ui().commitLibrary({...lib,settings,chatPresets:[next,...docs]});
          if(owner()!==identity)return;
          proposal=null;refreshBadge();
          ui().toast(t('model.baseCreated',{name:next.name}),{kind:'success'});
        }catch(error){ui().toast(t(error.message),{kind:'error'});}
        finally{
          saving=false;
          if(host.isConnected && owner()===identity)render();
        }
      }
      heading.append(element('h4',t('底层创作预设')));
      check(heading,'启用','authoring-base-enabled',selected.enabled,enabled=>patch({enabled})).disabled=
        !!inherited || !!proposal || (!doc && !selected.enabled);
      host.replaceChildren(heading,element('p',t('从本地预设中选择要随创作和改稿发送的规则。不会更改模型参数。'),'help'));
      select(host,'应用范围','authoring-base-profile',[['',t('全局默认')],...profiles.map(p=>[p.id,p.name])],
        profile,id=>{profile=id;proposal=null;render();});
      if(profile)check(host,'为此模型单独设置','authoring-base-override',override,
        enabled=>change(enabled?structuredClone(config.default):null));
      fields.disabled=!!inherited || saving;
      host.append(fields);
      const menu=[['',t('选择对话预设')],...docs.map(item=>[item.id,item.name])];
      if(!doc && selected.presetId!=null)menu.push([selected.presetId,t('预设已失效'),true]);
      select(fields,'对话预设','authoring-base-preset',menu,selected.presetId,id=>{
        const next=root.TAStore.byId(docs,id);
        patch({presetId:next?.id ?? null,scopeId:null,blockIds:[],blockMode:'selected',enabled:!!next && selected.enabled});
      }).disabled=!!proposal;
      function templates(){
        if(!catalog?.listAuthoring)return;
        const items=catalog.listAuthoring();
        const options=select(fields,'写卡底层母版','authoring-base-design',items.map(row=>[row.id,t(row.name)]),items[0].id,()=>{});
        const generate=button('generate','一键生成写卡专用预设并绑定',()=>create(()=>
          catalog.instantiateAuthoring(options.value,{name:options.selectedOptions[0].textContent})));
        generate.classList.add('btn-primary');fields.append(generate);
      }
      if(!doc){
        if(selected.presetId!=null || selected.enabled)fields.append(element('p',t(broken),'qv-base-warning'));
        templates();return;
      }
      const scopes=[['',t('跟随预设当前作用域')],...doc.prompt_order.map(row=>[row.character_id,
        t(String(row.character_id)==='100001'?'全部角色通用':'角色专属')+' · '+row.character_id])];
      select(fields,'作用域','authoring-base-scope',scopes,selected.scopeId,id=>{
        const scope=doc.prompt_order.find(item=>root.TAStore.sameId(item.character_id,id));
        patch({scopeId:scope?.character_id ?? null,blockIds:[],blockMode:'selected'});
      });
      const open=button('workbench','打开预设工作台',async()=>{
        if(!current())return warn(stale);
        await document.getElementById('set-close').onclick();
        if(!host.isConnected && owner()===identity)root.TAChatPresetPanel.openPreset(doc.id);
      });
      if(!engine.scopeOf(doc,selected.scopeId)){
        fields.append(element('p',t(broken),'qv-base-warning'),open);return;
      }
      const all=selected.blockMode==='all_enabled',rows=engine.blocks(doc,selected.scopeId);
      const selectedIds=new Set(selected.blockIds.map(String));
      const compatible=engine.compatibleBlockIds(doc,selected.scopeId);
      const actions=element('div',null,'row qv-base-actions');
      actions.append(button('compatible','一键仅选纯写作兼容块',()=>{
        if(fields.disabled)return;
        if(!current())return warn(stale);
        patch({blockMode:'selected',blockIds:compatible});
        const skipped=rows.filter(row=>row.enabled).length-compatible.length;
        ui().toast(t('model.baseSelected',{count:compatible.length,skipped}));
      }),button('copy','复制为写卡专用副本',()=>create(()=>writingCopy(doc,selected.scopeId))),open);
      fields.append(actions);
      if(proposal){
        const confirm=button('confirm','确认绑定',()=>{
          if(fields.disabled)return;
          if(!current())return warn(stale);
          const binding=proposal;
          proposal=null;change(binding);
        });
        confirm.disabled=!rows.some(row=>row.enabled && (all || selectedIds.has(String(row.id))));
        confirm.classList.add('btn-primary');
        fields.append(element('p',t('已预选兼容规则。确认后才会更换全局底层预设。'),'help'),confirm);
      }
      check(fields,'使用全部已启用的规则','authoring-base-all',all,on=>patch({blockMode:on?'all_enabled':'selected'}));
      const list=element('div',null,'qv-base-blocks');
      fields.append(list);
      for(const [i,row] of rows.entries()){
        const card=element('div',null,'qv-base-rule');
        const on=row.enabled && (all || selectedIds.has(String(row.id)));
        const box=check(card,'','authoring-base-block-'+i,on,checked=>{
          if(checked)selectedIds.add(String(row.id));else selectedIds.delete(String(row.id));
          patch({blockIds:rows.filter(r=>r.enabled && selectedIds.has(String(r.id))).map(r=>r.id)});
        });
        box.dataset.baseBlock=String(row.id);
        box.disabled=all || !row.enabled;
        const name=box.nextElementSibling;
        name.dataset.noTranslate='';
        name.textContent=row.name || String(row.id);
        describeBlock(card,row,i);list.append(card);
      }
      if(scroll)list.scrollTop=scroll;
      if(!compatible.length){
        fields.append(element('p',t('没有兼容的已启用规则。请生成写卡预设，或复制副本后编辑。'),'qv-base-warning'));
        templates();
      }
      if(rows.some(row=>row.enabled && row.role==='assistant'))
        fields.append(element('p',t('Gemini 和开启思考的 Claude 会在末尾助手预填后补一条用户消息。预填内容不参与 JSON 拼接。'),'help'));
      preview(fields,doc,selected,target,expanded);
      check(fields,'正文创作与改稿（默认开）','authoring-base-writing',selected.includeWritingTasks!==false,
        includeWritingTasks=>patch({includeWritingTasks}));
      check(fields,'规划与头脑风暴（默认关）','authoring-base-planning',selected.includePlanningTasks,
        includePlanningTasks=>patch({includePlanningTasks}));
      check(fields,'允许用于预设 AI 助手（禁自引用）','authoring-base-include',selected.includePresetTasks,
        includePresetTasks=>patch({includePresetTasks}));
      if(selected.includeWritingTasks===false && !selected.includePlanningTasks && !selected.includePresetTasks)
        fields.append(element('p',t('当前未勾选任何生效任务类型'),'qv-base-warning'));
      fields.append(element('p',t('成人内容设置、模型审核倾向和创作页文风也会影响提示词，请检查规则是否相互矛盾。'),'help'));
      if(focus)document.getElementById(focus)?.focus({preventScroll:true});
    }
    host.refreshPreview=render;
    render();
  }
  function mountCompactBadge(host,options){
    if(!host?.querySelector)return;
    const value=field=>typeof field==='function'?field():field;
    function paint(){
      host.querySelector(':scope > .qv-base-badge')?.remove();
      const task=value(options.task),lib=library();
      const profileId=root.NIJANModel.effectiveProfileId(task,{profileId:value(options.profileId)});
      const binding=engine.bindingFor(lib,profileId);
      if(!binding || (binding.presetId==null && !binding.enabled))return;
      const doc=root.TAStore.byId(lib.chatPresets,binding.presetId);
      const missing=!doc || !engine.scopeOf(doc,binding.scopeId);
      const excluded=!engine.appliesTo(binding,task);
      const active=engine.resolve(lib,task,{profileId}).active;
      const settings=missing || excluded || binding.enabled && !active;
      const label=excluded && !missing?'此任务未启用底层预设':settings?'检查底层创作预设':active?'暂停创作预设':'恢复创作预设';
      const control=element('button',t(label),'btn btn-small qv-base-badge');
      control.type='button';control.disabled=!!value(options.busy);
      control.dataset.state=missing?'missing':excluded?'excluded':settings?'missing':active?'active':'paused';
      if(doc){
        const name=element('bdi',doc.name);
        name.dataset.noTranslate='';
        control.append(name);
      }
      control.onclick=()=>{
        if(library()!==lib || binding!==engine.bindingFor(library(),profileId) ||
            profileId!==root.NIJANModel.effectiveProfileId(task,{profileId:value(options.profileId)})){paint();return;}
        if(settings)return openSettings(profileId);
        const config=lib.settings.authoringBasePreset;
        save(updated(config,owns(config,profileId)?profileId:'',{...binding,enabled:!binding.enabled}));
        host.querySelector(':scope > .qv-base-badge')?.focus({preventScroll:true});
      };
      host.append(control);
    }
    host.dataset.authoringBadge='';
    host.refreshAuthoringBadge=paint;
    paint();
    return paint;
  }
  function mountBadge(stage,s){
    if(!['create','pair'].includes(s.mode))return;
    const container=stage.querySelector('.ai-workbench'),heading=container?.querySelector('.ws-studio-heading');
    if(!heading)return;
    const paint=mountCompactBadge(heading,{
      task:()=>{
        if(s.mode==='pair')return 'pair-review';
        const modules=s.modules ?? [];
        if(modules.includes('world'))return 'create:world';
        if(modules.includes('character'))return 'create:character';
        return 'create:'+(modules[0] ?? 'character');
      },
      profileId:()=>s.mode==='pair'?s.pairSelection?.profileId:s.profileId,busy:()=>s.busy,
    });
    container.addEventListener('change',event=>{
      if(event.target.matches('[data-profile-id],[data-module]'))paint?.();
    });
    container.querySelector('[data-complete-kit]')?.addEventListener('click',paint);
  }
  root.TAAuthoringPresetPanel=Object.freeze({mount,mountBadge,mountCompactBadge,refreshBadge,pauseBinding,openSettings});
})(globalThis);
