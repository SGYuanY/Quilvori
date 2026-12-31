// Both proposal dialogs use the same explicit preflight. Only a local,
// still-current selection can reach the editor's transactional save path.
(function(root){
  'use strict';
  const ai=root.TAChatPresetAI;
  const {el,raw,row,group,label,input,menu,check,info,badge,modal,t,scope,prompt,scopeLabel,roleText,triggerChoices}=
    root.TAChatPresetPanel.helpers;

  function requestPanel(ctx,box,task,kind,fields,project,render){
    const api=root.NIJANModel,output=el('section','stack');
    let profileId='',revision=0;
    function invalidate(){revision++;output.replaceChildren();}
    fields.addEventListener('input',invalidate);
    fields.addEventListener('change',invalidate);
    const picker=root.TAProfilePicker.create({onChange:id=>{profileId=id;invalidate();}});
    root.addEventListener('quilvori-credential-status',()=>{revision++;},{signal:box.signal});
    const inspect=box.button('inspect-'+kind,'预检发送范围',()=>{
      ctx.guard();invalidate();
      const input=project(),options={signal:box.signal,profileId};
      if(!input)return;
      const budget=api.inspectRequestBudget(task,input,options);
      if(!budget)throw Error('模型配置已失效');
      const initial=revision,connection=api.connectionIdentity();
      function guard(){
        box.signal.throwIfAborted();ctx.guard();
        if(initial!==revision || connection!==api.connectionIdentity())throw Error('chatPreset.stale');
      }
      const preview=el('section','cp-source stack',raw('strong',budget.scope),
        info('chatPreset.diagnosticBudget',{input:budget.inputTokens,reply:budget.reservedTokens,
          margin:budget.safetyTokens,window:budget.windowTokens}),info(budget.reason));
      preview.dataset.cpBudget=budget.status;
      const ready=api.configured(profileId);
      if(!ready)preview.append(info('请先在设置里连接模型并解锁密钥。'));
      const send=box.button('request-'+kind,'发送并生成预览',async()=>{
        guard();box.notice(t('正在生成…'));
        const proposal=await api.runTask(task,input,options);
        guard();
        const view=el('section','stack');
        view.dataset.cpProposal=kind;
        render(view,proposal,guard);
        output.replaceChildren(view);box.notice(t('请核对并勾选要采纳的内容。'));
        view.scrollIntoView({block:'start'});
      },true);
      send.disabled=!ready || !budget.fits;
      preview.append(row(send));output.append(preview);preview.scrollIntoView({block:'nearest'});
    });
    box.body.append(fields,el('div','cp-dialog-foot',picker,inspect),output);
  }

  function choice(key,index,name,...details){
    const control=input(key,index,'checkbox');
    control.checked=true;
    const card=el('section','cp-source stack',el('label','check',control,raw('strong',name)),...details);
    return {card,control};
  }
  const indices=items=>items.flatMap(({control},i)=>control.checked?[i]:[]);
  const positions={
    main:'主提示词',before_world:'世界书之前',after_world:'世界书之后',after_char:'角色性格之后',
    before_history:'聊天记录之前',after_history:'聊天记录之后',at_depth:'深度注入',
  };
  function architect(ctx){
    const box=modal('AI 搭骨架','architect'),controls={};
    function field(key,title,max,lines=0){
      const node=input('brief-'+key,'',lines?'textarea':'text');
      node.maxLength=max;
      if(lines)node.rows=lines;
      controls[key]=node;
      return label(title,node);
    }
    const tier=menu('detail-level',[['concise',t('精简骨架')],['standard',t('标准骨架')],['detailed',t('详细骨架')]],'standard');
    const fields=el('section','stack',info('仅发送下方创作需求，确认后另存为新预设。'),
      group(field('genre','题材（必填）',300),field('name','预设名称',120),label('详细程度',tier)),
      group(field('tone','叙述基调',300),field('pov','叙述视角',200),field('pacing','叙事节奏',300)),
      field('rules','希望遵守的写作规则',4000,4));
    controls.genre.required=true;
    let privateSlot=false;
    const slot=check('private-slot','前置空白自留槽位（默认不送模）',false,on=>{privateSlot=on;});
    function project(){
      const brief={detailLevel:tier.value};
      for(const [key,node] of Object.entries(controls))if(node.value.trim())brief[key]=node.value;
      return ai.projectArchitect(brief);
    }
    requestPanel(ctx,box,'chat-preset:architect','architect',fields,project,(view,proposal,guard)=>{
      view.append(raw('h3',proposal.name),raw('p',proposal.summary),info('系统会自动加入八个占位块。'));
      const blocks=proposal.blocks.map((block,i)=>{
        const meta=row(badge(roleText(block.role),'soft'),badge(t(positions[block.placement]),'soft'));
        if(block.depth!=null)meta.append(badge(t('chatPreset.architectDepth',{depth:block.depth,order:block.order}),'soft'));
        if(!block.enabled)meta.append(badge(t('默认关闭'),'warn'));
        for(const trigger of block.triggers)meta.append(badge(t(triggerChoices.find(([key])=>key===trigger)[1]),'soft'));
        const item=choice('architect-block',i,block.name,meta,raw('pre',block.content));
        view.append(item.card);return item;
      });
      let applySamplingHint=false;
      const hint=proposal.samplingHint;
      if(hint){
        const labels={temperature:'温度',top_k:'Top K',top_p:'Top P',min_p:'Min P',presence_penalty:'存在惩罚',
          frequency_penalty:'频率惩罚',repetition_penalty:'重复惩罚'};
        const settings=el('section','cp-source stack');
        const parameters=Object.entries(hint).filter(([key])=>key!=='note');
        if(parameters.length)settings.append(check('apply-sampling','采用采样建议',false,on=>{applySamplingHint=on;}),
          row(...parameters.map(([key,value])=>badge(t(labels[key])+' · '+value,'soft',true))));
        if(hint.note)settings.append(raw('p',hint.note));
        if(settings.childElementCount)view.append(settings);
      }
      const save=box.button('apply-architect','另存为新预设',async()=>{
        guard();
        const next=ai.buildArchitectPreset(proposal,{selectedIndices:indices(blocks),includePrivateSlot:privateSlot,applySamplingHint});
        await ctx.create(next);box.close();
      },true);
      view.addEventListener('change',()=>{save.disabled=!indices(blocks).length;});
      view.append(el('div','cp-dialog-foot',save));
    });
    fields.after(slot);controls.genre.focus();
  }

  function organize(ctx){
    const doc=ctx.doc,scopeId=scope(doc).character_id;
    const box=modal('AI 整理分组与档位','organize',scopeLabel(scopeId));
    const instruction=input('organize-instruction','','textarea');
    instruction.rows=3;instruction.maxLength=2000;
    const fields=el('section','stack',info('只发送当前作用域的可见目录、短摘录和快捷配置，不改正文与顺序。'),
      label('整理偏好（可选）',instruction));
    const names=ids=>ids.map(id=>{
      const name=prompt(doc,id)?.name;
      return name?name+' · '+id:String(id);
    }).join(' / ');
    const titles={groups:'分组',presets:'档位',toggleableIdentifiers:'允许切换的规则'};
    function project(){
      try{return ai.projectOrganizeUI(doc,{scopeId,instruction:instruction.value});}
      catch(error){
        // The dangling-reference message already points to the configuration dialog.
        if(!['chatPreset.fixedBlock','chatPreset.notAllowed','chatPreset.exclusiveConflict'].includes(error.code))throw error;
        box.notice(t('chatPreset.repairShortcuts',{settings:t('分组与档位配置'),reason:t(error.code)}));
      }
    }
    requestPanel(ctx,box,'chat-preset:reconcile','organize',fields,project,(view,proposal,guard)=>{
      if(proposal.summary)view.append(raw('p',proposal.summary));
      for(const {section,index,reason} of proposal.omitted ?? []){
        const note=info('chatPreset.omittedShortcut',{section:t(titles[section]),number:index+1,
          reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
        note.dataset.cpOmitted=String(index);view.append(note);
      }
      view.append(info('勾选的规则会移入对应分组。仅更新发给模型的同名档位，隐藏的分组和档位保持不变。'),
        info('采纳档位时，请一并勾选该档位需要的切换权限。'));
      const choices=(key,make)=>{
        const items=proposal[key].map(make);
        if(items.length)view.append(el('h3',null,t(titles[key])),...items.map(item=>item.card));
        return items;
      };
      const groups=choices('groups',(g,i)=>choice('organize-group',i,g.name,
        row(g.exclusive?badge(t('互斥'),'warn'):null,raw('span',names(g.members)))));
      const presets=choices('presets',(p,i)=>choice('organize-preset',i,p.name,
        p.enable.length?row(badge(t('启用'),'ok'),raw('span',names(p.enable))):null,
        p.disable.length?row(badge(t('禁用'),'soft'),raw('span',names(p.disable))):null));
      const toggles=choices('toggleableIdentifiers',(id,i)=>choice('organize-toggle',i,names([id])));
      const selection=()=>({proposal,groupIndices:indices(groups),presetIndices:indices(presets),toggleIndices:indices(toggles)});
      const summary=el('p','help');summary.setAttribute('role','status');
      const apply=box.button('apply-organize','确认应用分组与档位',async()=>{
        guard();
        const next=ai.applyOrganizeUI(doc,scopeId,selection());
        await ctx.commit(next,'AI 整理分组与档位');box.close();
      },true);
      const previous=root.TAChatPresetUIMeta.read(doc,scopeId).scope;
      function update(){
        const {groupIndices,presetIndices,toggleIndices}=selection();
        apply.disabled=!groupIndices.length && !presetIndices.length && !toggleIndices.length;
        if(apply.disabled){summary.textContent=t('chatPreset.selectProposal');return;}
        try{
          const next=ai.applyOrganizeUI(doc,scopeId,selection());
          const after=root.TAChatPresetUIMeta.read(next,scopeId).scope;
          summary.textContent=Object.entries(titles).map(([key,title])=>
            t(title)+' '+(previous?.[key].length ?? 0)+' → '+after[key].length).join(' · ');
        }catch(error){
          summary.textContent=t(error.message);apply.disabled=true;
        }
      }
      view.append(el('div','cp-dialog-foot',summary,apply));
      view.addEventListener('change',update);update();
    });
  }
  root.TAChatPresetAIPanel={architect,organize};
})(globalThis);
