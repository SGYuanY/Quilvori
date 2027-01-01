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
  function refreshBadge(){
    document.querySelector('#stage .ai-workbench')?.refreshAuthoringBadge?.();
  }
  function save(config){
    library().settings.authoringBasePreset=config;
    ui().markDirty('settings');
    refreshBadge();
  }
  function mount(host,requestedProfileId){
    if(!host || !library()?.settings)return;
    const model=root.NIJANModel;
    let profile=requestedProfileId || '';
    function render(){
      const lib=library(),docs=lib.chatPresets || [],config=lib.settings.authoringBasePreset ?? defaultConfig();
      const profiles=model.listProfiles().filter(row=>!['constructor','prototype','__proto__'].includes(row.id));
      if(!profiles.some(row=>row.id===profile))profile='';
      const override=owns(config,profile);
      const selected=override?config.byProfile[profile]:config.default;
      const doc=root.TAStore.byId(docs,selected.presetId);
      const target=profile || model.effectiveProfileId('edit');
      const inherited=profile && !override;
      const expanded=host.querySelector('details')?.open;
      const scroll=host.querySelector('.qv-base-blocks')?.scrollTop;
      const focus=host.contains(document.activeElement)?document.activeElement.id:'';
      function change(next){
        if(library()!==lib || (lib.settings.authoringBasePreset && lib.settings.authoringBasePreset!==config)){
          ui().toast(t('目标已更改，请重新检查后再应用。'),{kind:'warning'});
        }else{
          if(profile){
            if(next)config.byProfile[profile]=next;
            else delete config.byProfile[profile];
          }else config.default=next;
          save(config);
        }
        render();
      }
      const patch=values=>change({...selected,...values});
      const heading=element('div',null,'qv-base-heading');
      heading.append(element('h4',t('底层创作预设')));
      check(heading,'启用','authoring-base-enabled',selected.enabled,enabled=>patch({enabled})).disabled=
        !!inherited || (!doc && !selected.enabled);
      host.replaceChildren(heading,element('p',t('从本地预设中选择要随创作和改稿发送的规则。不会更改模型参数。'),'help'));
      select(host,'应用范围','authoring-base-profile',[['',t('全局默认')],...profiles.map(p=>[p.id,p.name])],
        profile,id=>{profile=id;render();});
      if(profile)check(host,'为此模型单独设置','authoring-base-override',override,
        enabled=>change(enabled?structuredClone(config.default):null));
      const fields=element('fieldset');
      fields.disabled=!!inherited;
      host.append(fields);
      const menu=[['',t('选择对话预设')],...docs.map(item=>[item.id,item.name])];
      if(!doc && selected.presetId!=null)menu.push([selected.presetId,t('预设已失效'),true]);
      select(fields,'对话预设','authoring-base-preset',menu,selected.presetId,id=>{
        const next=root.TAStore.byId(docs,id);
        patch({presetId:next?.id ?? null,scopeId:null,blockIds:[],blockMode:'selected',enabled:!!next && selected.enabled});
      });
      if(!doc){
        if(selected.presetId!=null || selected.enabled)fields.append(element('p',t(broken),'qv-base-warning'));
        return;
      }
      const scopes=[['',t('跟随预设当前作用域')],...doc.prompt_order.map(row=>[row.character_id,
        t(String(row.character_id)==='100001'?'全部角色通用':'角色专属')+' · '+row.character_id])];
      select(fields,'作用域','authoring-base-scope',scopes,selected.scopeId,id=>{
        const scope=doc.prompt_order.find(item=>root.TAStore.sameId(item.character_id,id));
        patch({scopeId:scope?.character_id ?? null,blockIds:[],blockMode:'selected'});
      });
      if(!engine.scopeOf(doc,selected.scopeId)){
        fields.append(element('p',t(broken),'qv-base-warning'));
        return;
      }
      const all=selected.blockMode==='all_enabled',rows=engine.blocks(doc,selected.scopeId);
      const selectedIds=new Set(selected.blockIds.map(String));
      check(fields,'使用全部已启用的规则','authoring-base-all',all,on=>patch({blockMode:on?'all_enabled':'selected'}));
      const list=element('div',null,'qv-base-blocks');
      fields.append(list);
      for(const [i,row] of rows.entries()){
        const on=row.enabled && (all || selectedIds.has(String(row.id)));
        const box=check(list,'','authoring-base-block-'+i,on,checked=>{
          if(checked)selectedIds.add(String(row.id));else selectedIds.delete(String(row.id));
          patch({blockIds:rows.filter(r=>r.enabled && selectedIds.has(String(r.id))).map(r=>r.id)});
        });
        box.dataset.baseBlock=String(row.id);
        box.disabled=all || !row.enabled;
        const name=box.nextElementSibling;
        name.dataset.noTranslate='';
        name.textContent=row.name || String(row.id);
        if(!row.enabled)box.parentElement.append(element('small',t(row.privateBlock?'仅本地保留·不发送':'未启用或无正文')));
      }
      if(scroll)list.scrollTop=scroll;
      const binding={...selected,enabled:true};
      const resolution=engine.resolve({chatPresets:docs,settings:{authoringBasePreset:{...defaultConfig(),default:binding}}},'edit');
      const cfg=model.load(target);
      cfg.maxOutputTokens=model.effectiveOutputLimit(target);
      const preview=engine.previewWireSequence(resolution,cfg.protocol,cfg);
      const details=element('details');
      details.open=!!expanded;
      details.append(element('summary',t('最终消息角色序列预览与预估 Token')));
      details.append(element('p',t('改稿示例 · 前置规则 → 核心指令与稿件 → 后置规则与输出格式要求。'),'help'));
      details.append(element('p',t('model.basePreview',{count:resolution.count,tokens:preview.tokens,skipped:preview.skippedPrivateCount}),'help'));
      const sequence=element('div',null,'qv-base-sequence');
      sequence.dataset.noTranslate='';
      for(const role of preview.roles)sequence.append(element('span',role));
      details.append(sequence);
      if(preview.note)details.append(element('p',t(preview.note),'help'));
      fields.append(details);
      if(!resolution.active)fields.append(element('p',t('还没有选中可发送的规则。'),'help'));
      check(fields,'允许用于预设 AI 助手（禁自引用）','authoring-base-include',selected.includePresetTasks,
        includePresetTasks=>patch({includePresetTasks}));
      if(focus)document.getElementById(focus)?.focus({preventScroll:true});
    }
    host.refreshPreview=render;
    render();
  }
  function mountBadge(stage,s){
    if(!['create','pair','review'].includes(s.mode))return;
    const container=stage.querySelector('.ai-workbench'),heading=container?.querySelector('.ws-studio-heading');
    if(!heading)return;
    function paint(){
      heading.querySelector('.qv-base-badge')?.remove();
      const profileId=(s.mode==='pair'?s.pairSelection?.profileId:s.profileId) || root.NIJANModel.effectiveProfileId('edit');
      const lib=library(),config=lib.settings.authoringBasePreset,binding=engine.bindingFor(lib,profileId);
      if(!binding || (binding.presetId==null && !binding.enabled))return;
      const doc=root.TAStore.byId(lib.chatPresets,binding.presetId);
      const missing=!doc || !engine.scopeOf(doc,binding.scopeId);
      const active=engine.resolve(lib,'edit',{profileId}).active;
      const settings=missing || (binding.enabled && !active);
      const label=settings?'检查底层创作预设':active?'暂停创作预设':'恢复创作预设';
      const button=element('button',t(label),'btn btn-small qv-base-badge');
      button.type='button';button.disabled=!!s.busy;
      button.dataset.state=settings?'missing':active?'active':'paused';
      if(doc){
        const name=element('bdi',doc.name);
        name.dataset.noTranslate='';
        button.append(name);
      }
      button.onclick=()=>{
        if(library()!==lib || binding!==engine.bindingFor(library(),profileId)){paint();return;}
        if(settings)return ui().openSettings({focus:'authoring-base-preset-panel',
          profileId:owns(config,profileId)?profileId:undefined});
        binding.enabled=!binding.enabled;
        save(config);
        heading.querySelector('.qv-base-badge')?.focus({preventScroll:true});
      };
      heading.append(button);
    }
    container.refreshAuthoringBadge=paint;
    container.addEventListener('change',event=>{
      if(event.target.matches('[data-profile-id]'))paint();
    });
    paint();
  }
  root.TAAuthoringPresetPanel=Object.freeze({mount,mountBadge,refreshBadge});
})(globalThis);
