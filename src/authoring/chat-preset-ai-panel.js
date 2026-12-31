// All proposal dialogs use the same explicit preflight. Only a local,
// still-current selection can reach the editor's transactional save path.
(function(root){
  'use strict';
  const ai=root.TAChatPresetAI;
  const {el,raw,row,group,label,input,menu,check,info,badge,modal,t,scope,prompt,scopeLabel,roleText,triggerChoices,
    diff,has,markerName,lib,owner,find,action}=
    root.TAChatPresetPanel.helpers;

  function requestPanel(ctx,box,task,kind,fields,project,render,host=box.body){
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
      if(kind==='prescribe' && input.prompts.some(p=>p.truncated))preview.append(info('长块已截断，摘录仅作线索。'));
      const ready=api.configured(profileId);
      if(!ready)preview.append(info('请先在设置里连接模型并解锁密钥。'));
      const send=box.button('request-'+kind,'发送并生成预览',async()=>{
        guard();box.notice(t('正在生成…'));
        const proposal=await api.runTask(task,input,options);
        guard();
        const view=el('section','stack');
        view.dataset.cpProposal=kind;
        render(view,proposal,guard);
        output.replaceChildren(view);
        const readOnly=proposal.prescriptions?.every(item=>item.action==='toggle_hint');
        box.notice(t(readOnly?'只读建议':proposal.mode==='split'?'请核对拆分后的规则和顺序。':'请核对并勾选要采纳的内容。'));
        view.scrollIntoView({block:'start'});
      },true);
      send.disabled=!ready || !budget.fits;
      preview.append(row(send));output.append(preview);preview.scrollIntoView({block:'nearest'});
    });
    host.append(fields,el('div','cp-dialog-foot',picker,inspect),output);
    return invalidate;
  }

  function choice(key,index,name,...details){
    const control=input(key,index,'checkbox');
    control.checked=true;
    const card=el('section','cp-source stack',el('label','check',control,raw('strong',name)),...details);
    return {card,control};
  }
  const indices=items=>items.flatMap(({control},i)=>control.checked?[i]:[]);
  const labels={temperature:'温度',top_k:'Top K',top_p:'Top P',min_p:'Min P',presence_penalty:'存在惩罚',
    frequency_penalty:'频率惩罚',repetition_penalty:'重复惩罚'};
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
  const revisionHelp={
    slim:'删去重复内容，保留条件和例外。',
    positive:'把禁止做的事改写成具体的行动指引。',
    sharpen:'用可观察的行为替换空泛要求。',
    adapt_style:'按目标文风或题材调整措辞和节奏。',
    split:'选择当前序列中的一条非空规则，按职责拆成多条。',
    custom:'按你填写的要求修改所选规则。',
  };
  function revise(ctx){
    const {doc}=ctx,box=modal('AI 局部改稿','revise',doc.name),current=scope(doc);
    if(!current){box.body.append(info('请先添加作用域。'));return;}
    const scopeId=current.character_id,ops=root.TAChatPresetStitch,bound=root.TAChatPresetUIMeta.controls(doc,scopeId);
    const mode=menu('revise-mode',Object.entries(ai.reviseModes).map(([key,value])=>[key,t(value)]),'custom');
    const help=el('p','help'),instruction=input('instruction','','textarea'),style=input('style-target','');
    instruction.rows=3;instruction.maxLength=2000;style.maxLength=500;
    const brief=label('修改要求',instruction),styleField=label('目标文风或题材',style);
    const list=el('div','cp-sources'),search=input('revise-search','','search'),amount=badge('','soft');
    search.placeholder=t('搜索规则名或标识');search.setAttribute('aria-label',search.placeholder);
    amount.setAttribute('role','status');help.setAttribute('role','status');
    const rows=doc.prompts.map(p=>{
      const id=p.identifier,field=input('revise-id',id,'checkbox');
      const title=(ops.isMarker(p)?markerName(p):p.name || String(id))+' · '+id;
      const reasons=[ops.isMarker(p) && '系统占位块',ops.isSeparator(p) && '分隔条',
        has(doc.meta.lockedIdentifiers,id) && '已锁定',has(doc.meta.noSendIdentifiers,id) && '不送模'].filter(Boolean);
      const splitReason=!bound.resolve(id)?'未编入此作用域':!ai.canSplitRole(p.role)?'chatPreset.splitRole':
        !p.content?.trim()?'空白规则不可拆分':'';
      const note=splitReason && !reasons.length?badge(t(splitReason),'soft'):null;
      const item=el('label','check',field,raw('span',title),note,
        ...reasons.map(key=>badge(t(key),key==='不送模'?'danger':key==='已锁定'?'warn':'soft')));
      list.append(item);field.onchange=filter;
      return {id,field,item,note,disabled:!!reasons.length,on:bound.enabled(id),match:[title,p.name].join(' ').toLocaleLowerCase()};
    });
    const empty=info('没有匹配的规则');list.append(empty);
    const chosen=()=>rows.filter(r=>r.field.checked && !r.field.disabled).map(r=>r.id);
    let enabled=false,selectable=false;
    function filter(){
      const query=search.value.trim().toLocaleLowerCase();
      for(const r of rows)r.item.hidden=!r.match.includes(query) || enabled && !r.on || selectable && r.field.disabled;
      empty.hidden=rows.some(r=>!r.item.hidden);
      amount.textContent=t('chatPreset.chosen',{count:chosen().length});
    }
    function updateMode(){
      const single=mode.value==='split';
      help.textContent=t(revisionHelp[mode.value]);
      styleField.hidden=mode.value!=='adapt_style';
      instruction.required=mode.value==='custom';
      brief.firstElementChild.textContent=t(instruction.required?'修改要求（必填）':'补充说明（可选）');
      let kept=false;
      for(const r of rows){
        r.field.disabled=r.disabled || single && !!r.note;
        if(r.note)r.note.hidden=!single;
        if(r.field.disabled || single && kept)r.field.checked=false;
        kept ||= r.field.checked;
        r.field.type=single?'radio':'checkbox';
        r.field.name='revise-id';
      }
      filter();
    }
    search.oninput=filter;mode.onchange=updateMode;updateMode();
    const fields=el('section','stack',label('改稿方式',mode),help,
      info('只发送勾选块的全文、公开目录的短摘录和当前顺序。'),search,
      row(check('revise-enabled','仅看已启用',false,on=>{enabled=on;filter();}),
        check('revise-selectable','仅看可选',false,on=>{selectable=on;filter();}),amount),list,styleField,brief);
    function project(){
      const selectedIdentifiers=chosen();
      if(!selectedIdentifiers.length)throw Error('请先勾选要改的规则。');
      if(mode.value==='custom' && !instruction.value.trim())throw Error('请填写修改要求。');
      if(mode.value==='adapt_style' && !style.value.trim() && !instruction.value.trim())
        throw Error('请填写目标文风、题材或补充说明。');
      return ai.projectRevise(doc,{scopeId,mode:mode.value,selectedIdentifiers,instruction:instruction.value,
        ...(mode.value==='adapt_style'?{styleTarget:style.value}:{})});
    }
    requestPanel(ctx,box,'chat-preset:revise','revise',fields,project,(view,proposal,guard)=>{
      if(proposal.summary)view.append(raw('p',proposal.summary));
      const review={doc,scopeId,view,proposal};
      const apply=box.button('apply-revise',proposal.mode==='split'?'确认拆分':'确认改稿',async()=>{
        guard();await ctx.commit(next(),'AI 局部改稿');box.close();
      },true);
      const next=proposal.mode==='split'?splitPreview(review):rewritePreview(review,apply);
      view.append(el('div','cp-dialog-foot',apply));
    });
  }

  function rewritePreview({doc,scopeId,view,proposal},apply){
    for(const {index,reason} of proposal.omitted ?? []){
      const message=info('chatPreset.omittedRevision',{number:index+1,reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
      message.dataset.cpOmitted=String(index);view.append(message);
    }
    const percent=n=>n===null?'—':(n>0?'+':'')+n+'%';
    const sizes=ai.summarizeReviseChanges(doc,proposal);
    const items=proposal.changes.map(({identifier,content,rationale},i)=>{
      const p=prompt(doc,identifier),{before,after,charChangePercent,tokenChangePercent,scopeIds}=sizes[i];
      const size=info('chatPreset.reviseSize',{from:before.chars,to:after.chars,delta:percent(charChangePercent),
        oldTokens:before.tokens,newTokens:after.tokens,tokenDelta:percent(tokenChangePercent)});
      size.dataset.cpSize=String(i);
      const item=choice('revise-change',i,p.name || String(identifier),size);
      if(scopeIds.length)item.card.append(info('覆盖共享块会影响引用它的所有作用域。'),
        root.TAChatPresetTools.impact(identifier,scopeIds));
      if(rationale)item.card.append(raw('p',rationale));
      item.card.append(diff(p.content ?? '',content));view.append(item.card);
      return item;
    });
    view.addEventListener('change',()=>{apply.disabled=!indices(items).length;});
    return ()=>ai.applyRevise(doc,scopeId,{proposal,changeIndices:indices(items)}).next;
  }

  function splitPreview({doc,scopeId,view,proposal}){
    const preview=ai.applyReviseSplit(doc,scopeId,{proposal});
    if(preview.otherScopes.length){
      const note=info('chatPreset.sharedSplit',{scopes:preview.otherScopes.map(scopeLabel).join(' · ')});
      note.dataset.cpSharedSplit='';view.append(note);
    }
    const original=prompt(doc,proposal.target);
    view.append(el('details','cp-source',raw('summary',original.name || String(original.identifier)),raw('pre',original.content)));
    proposal.parts.forEach(({name,role,content,rationale},i)=>{
      const size=root.TAContext.estimate(content);
      const card=el('section','cp-source stack',row(raw('strong',(i+1)+'. '+name),badge(roleText(role),'soft')),
        info('chatPreset.splitSize',size),raw('pre',content));
      card.dataset.cpPart=String(i);
      if(rationale)card.append(raw('p',rationale));
      view.append(card);
    });
    const reviewed=root.TAChatPresetTools.reviewReferences(preview.next,view,scopeId);
    return ()=>reviewed(ai.applyReviseSplit(doc,scopeId,{proposal}).next);
  }

  const triggers=key=>menu(key,triggerChoices.map(([value,title])=>[value,t(title)]),'normal');
  function where(doc,item){
    const position=item.placement ?? item.anchor;
    if(position==='at_depth')return t('chatPreset.architectDepth',{depth:item.depth,order:item.order});
    const p=prompt(doc,item.anchorId);
    return t(position==='before'?'插在之前':'插在之后')+' · '+(p?.name || item.anchorId)+' · '+item.anchorId;
  }
  function adviceHeader(view,proposal){
    if(proposal.summary)view.append(raw('p',proposal.summary));
    for(const {index,reason,section} of proposal.omitted ?? []){
      const note=info('chatPreset.omittedShortcut',{section:t(section==='conflicts'?'冲突提示':section?'落位建议':'处方'),
        number:index+1,reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
      note.dataset.cpOmitted=String(index);view.append(note);
    }
  }
  function prescribe(ctx){
    const {doc}=ctx,box=modal('AI 症状处方','prescribe',doc.name),current=scope(doc);
    if(!current){box.body.append(info('请先添加作用域。'));return;}
    const scopeId=current.character_id,ops=root.TAChatPresetStitch;
    const symptoms=Object.entries(ai.symptoms).map(([value,title])=>{
      const field=input('symptom',value,'checkbox');
      return {field,item:el('label','check',field,el('span',null,t(title)))};
    });
    const instruction=input('prescribe-instruction','','textarea'),trigger=triggers('prescribe-trigger');
    instruction.rows=2;instruction.maxLength=2000;
    const choices=doc.prompts.filter(p=>!has(doc.meta.noSendIdentifiers,p.identifier) && !ops.isMarker(p) && !ops.isSeparator(p))
      .map(p=>{
        const field=input('prescribe-id',p.identifier,'checkbox');
        return {field,id:p.identifier,item:el('label','check',field,raw('span',(p.name || p.identifier)+' · '+p.identifier))};
      });
    const samples=[],list=el('div','stack'),hits=el('div','cp-actions');
    hits.dataset.cpRadar='';hits.setAttribute('role','status');
    const texts=()=>samples.map(node=>node.value).filter(s=>s.trim());
    function scan(){
      const {counts,total}=root.TAClicheRadar.scanMany(texts());
      hits.replaceChildren(badge(t('chatPreset.localHits',{count:total}),'soft'),
        ...counts.map(item=>badge(item.term+' × '+item.count,'warn',true)));
      return counts.map(({term,count,category})=>({term,count,category}));
    }
    function sample(){
      const area=input('chat-sample','','textarea');area.rows=3;area.maxLength=4000;area.oninput=scan;
      samples.push(area);list.append(el('label','field',el('span','field-label',
        t('chatPreset.sampleNumber',{number:samples.length})),area));
      more.hidden=samples.length===4;
    }
    const more=action('add-sample','再加一段样本',sample);
    sample();scan();
    const fields=el('section','stack',info('选择症状或说明问题，确认前不会改动预设。'),
      el('div','cp-grid cp-source',...symptoms.map(s=>s.item)),label('补充说明（可选）',instruction),
      label('触发场景',trigger),el('details','cp-source',el('summary',null,t('重点关注的规则（可选）')),
        el('div','cp-sources',...choices.map(c=>c.item))),
      info('发送生效和重点关注的规则、其余公开规则的摘录，以及你在下方粘贴的样本和命中统计。'),
      list,row(more,hits));
    function project(){
      const issues=symptoms.filter(s=>s.field.checked).map(s=>s.field.value);
      if(!issues.length && !instruction.value.trim())throw Error('请先选择症状或填写问题。');
      return ai.projectPrescribe(doc,{scopeId,symptoms:issues,instruction:instruction.value,trigger:trigger.value,
        selectedIdentifiers:choices.filter(c=>c.field.checked).map(c=>c.id),chatSamples:texts(),clicheHits:scan()});
    }
    requestPanel(ctx,box,'chat-preset:prescribe','prescribe',fields,project,(view,proposal,guard)=>{
      adviceHeader(view,proposal);
      const writable=[];
      proposal.prescriptions.forEach((item,i)=>{
        const {target,evidence,evidenceStatus,action}=item,verified=evidenceStatus==='observed';
        const meta=row(badge(t(verified?'已核对原文':'待核实'),verified?'ok':'warn'));
        const details=[meta,raw('p',item.reason)];
        if(evidence)details.push(raw('pre',evidence));
        if(action==='toggle_hint'){
          const locate=box.button('locate-prescription','定位到编辑器',()=>{guard();box.close();ctx.locate(target);});
          locate.dataset.cpTarget=String(target);
          const card=el('article','cp-source stack',row(badge(t('只读建议'),'soft'),raw('strong',item.title)),...details,
            row(badge(t(item.suggestedEnabled?'建议启用':'建议关闭'),'warn'),
              raw('strong',(prompt(doc,target).name || target)+' · '+target),locate));
          card.dataset.cpHint=String(i);view.append(card);return;
        }
        const {card,control}=choice('prescription',i,item.title,...details);
        writable.push({control,i});
        if(action==='edit'){
          const p=prompt(doc,target);
          meta.append(raw('strong',(p.name || target)+' · '+target));
          const affected=ops.referencingScopes(target,doc).filter(id=>!root.TAChatPresets.sameId(id,scopeId));
          if(affected.length)card.append(info('覆盖共享块会影响引用它的所有作用域。'),root.TAChatPresetTools.impact(target,affected));
          card.append(diff(p.content ?? '',item.content));
        }else if(action==='add'){
          meta.append(badge(t('新增规则'),'ok'),badge(roleText(item.role),'soft'),raw('strong',item.name));
          if(!item.enabled)meta.append(badge(t('默认关闭'),'warn'));
          for(const key of item.triggers)meta.append(badge(t(triggerChoices.find(row=>row[0]===key)[1]),'soft'));
          card.append(raw('small',where(doc,item)),raw('pre',item.content));
        }else{
          control.checked=false;meta.append(badge(t('采用采样建议'),'soft'));
          for(const [key,value] of Object.entries(item.samplingHint)){
            if(key==='note')card.append(raw('p',value));
            else card.append(row(badge(t(labels[key]),'soft'),raw('span',(doc.rawParams[key] ?? '—')+' → '+value)));
          }
        }
        view.append(card);
      });
      const checked=()=>writable.filter(item=>item.control.checked).map(item=>item.i);
      const save=box.button('apply-prescribe','采纳所选处方',async()=>{
        guard();
        const {next}=ai.applyPrescribe(doc,scopeId,{proposal,indices:checked()});
        await ctx.commit(next,'AI 症状处方');box.close();
      },true);
      const update=()=>{save.disabled=!checked().length;};
      view.addEventListener('change',update);update();view.append(el('div','cp-dialog-foot',save));
    });
  }

  function advise(ctx,box,host,blocks,scopeId){
    const {doc}=ctx,instruction=input('advisor-instruction','','textarea'),tools=root.TAChatPresetTools;
    instruction.rows=2;instruction.maxLength=2000;
    const fields=el('section','cp-source stack',row(el('strong',null,t('AI 缝合顾问')),badge(scopeLabel(scopeId),'soft',true)),
      info('只建议位置，不改源块正文。发送选中块、目标顺序和公开目录摘录。'),
      label('补充说明（可选）',instruction));
    const project=()=>ai.projectStitchAdvisor(doc,blocks,{scopeId,instruction:instruction.value});
    return requestPanel(ctx,box,'chat-preset:reconcile','advisor',fields,project,(view,proposal,guard)=>{
      adviceHeader(view,proposal);
      const source=i=>blocks[i].source+' · '+(blocks[i].prompt.name || blocks[i].prompt.identifier)+' · #'+(i+1);
      for(const conflict of proposal.conflicts){
        const level={high:'高优先级',medium:'中优先级',low:'低优先级',info:'信息提示'}[conflict.severity];
        view.append(el('article','cp-source stack',row(badge(t(level),'warn'),raw('strong',source(conflict.candidateIndex)),
          raw('span',conflict.targetIdentifiers.join(' / '))),raw('p',conflict.detail),raw('p',conflict.suggestion)));
      }
      const items=proposal.placements.map((item,i)=>{
        const {candidateIndex,conflictPolicy,rationale}=item;
        const policy=menu('advisor-policy',[['rename',t('重名时生成新 ID')],['overwrite',t('覆盖同 ID 的共享块')]],'rename');
        const entry=choice('advisor-placement',i,source(candidateIndex),raw('small',where(doc,item)),
          rationale?raw('p',rationale):null,el('details','cp-source',el('summary',null,t('查看原文')),
            raw('pre',blocks[candidateIndex].prompt.content || '')),label('冲突处理',policy));
        if(conflictPolicy==='overwrite')entry.card.append(info('模型建议覆盖。默认保留原块，请自行选择。'));
        view.append(entry.card);return {...entry,policy};
      });
      const summary=el('section','stack'),plan=()=>ai.applyStitchAdvisor(doc,scopeId,{proposal,indices:indices(items),
        policyOverrides:items.map(item=>item.policy.value)});
      let reviewed;
      const save=box.button('apply-advisor','确认缝合',async()=>{
        guard();const next=reviewed(plan().next);
        await ctx.commit(next,'AI 缝合顾问',scopeId);box.close();
      },true);
      function update(){
        summary.replaceChildren();save.disabled=true;
        if(!items.some(item=>item.control.checked))return;
        try{
          const preview=plan();
          for(const c of preview.changes)summary.append(el('details','cp-source',
            el('summary',null,t(c.before?'覆盖现有块':'新增规则')+' · ',raw('strong',c.id)),diff(c.before,c.after)));
          if(preview.changes.some(c=>c.before))summary.append(info('覆盖共享块会影响引用它的所有作用域。'));
          for(const change of preview.crossScopeImpacts)summary.append(tools.impact(change.id,change.scopeIds));
          reviewed=tools.reviewReferences(preview.next,summary);save.disabled=false;
        }catch(error){summary.append(info(error.message));}
      }
      for(const item of items)item.control.onchange=item.policy.onchange=update;
      view.append(summary,el('div','cp-dialog-foot',save));update();
    },host);
  }

  const sides=['a','b'],sideTitle=key=>t(key==='a'?'A · 改前稿':'B · 改后稿');
  function highlight(pre,change,key){
    pre.replaceChildren(change.prefix);
    if(change.changed)pre.append(raw('mark',key==='a'?change.removed:change.added),change.suffix);
  }
  function localComparison(host,result){
    const {a,b,tokenDelta,lore,context,samplingDiff}=result;
    const total=badge(t('ab.tokens',{a:a.totalTokens,b:b.totalTokens,delta:tokenDelta>0?'+'+tokenDelta:tokenDelta}),'soft');
    total.dataset.abDelta=String(tokenDelta);
    host.replaceChildren(row(total,badge(a.protocol,'soft',true)));
    for(const side of sides)if(result[side].overLimit)host.append(row(badge(sideTitle(side),'warn'),
      info('assembler.over',{n:result[side].totalTokens-result[side].contextWindow})));
    const columns=sides.map(key=>{
      const body=raw('pre','');body.dataset.abMessages=key;highlight(body,context,key);
      return el('div',null,el('strong',null,sideTitle(key)),body);
    });
    const settings=el('details','cp-source',el('summary',null,t('采样参数与协议生效差异')));
    settings.dataset.abSampling='';
    for(const item of samplingDiff){
      const line=el('section','cp-sampling-pair',raw('strong',item.key));
      line.dataset.abParam=item.key;
      if(item.changed){line.dataset.abChanged='';settings.open=true;}
      for(const key of sides){
        const param=item[key];
        const value=param?String(param.savedValue)+' · '+t(param.reasonKey)+
          (param.wireValue==null?'':' · '+param.wireField+' = '+param.wireValue):'—';
        line.append(raw('span',key.toUpperCase()+' · '+value));
      }
      settings.append(line);
    }
    const matches=el('section','cp-source stack');
    for(const [key,title] of [['added','B 新增命中'],['removed','B 取消命中'],['kept','两稿共有命中'],
      ['skippedA','A 跳过'],['skippedB','B 跳过']]){
      const hits=lore[key],line=el('details',null,el('summary',null,t(title)+' · '+hits.length));
      line.dataset.abLore=key;
      if(hits.length)line.append(raw('pre',hits.map(hit=>hit.name+' · '+hit.id).join('\n')));
      matches.append(line);
    }
    host.append(el('section','cp-source stack',el('strong',null,t(context.changed?'上下文差异':'两稿上下文一致')),
      group(...columns)),group(matches,settings));
  }

  function replyComparison(host){
    const outputs={},usage={},radar={},status=el('section','cp-source stack');
    status.dataset.abStatus='';
    host.replaceChildren(group(...sides.map(key=>{
      const pre=outputs[key]=raw('pre',''),stats=usage[key]=el('small'),hits=radar[key]=row();
      pre.dataset.abReply=stats.dataset.abUsage=hits.dataset.abRadar=key;
      return el('article','cp-source stack',el('strong',null,sideTitle(key)),pre,stats,hits);
    })),status);
    function write(key,text,record){
      outputs[key].textContent=text;
      if(!record)return;
      const stats=record.usageStats ?? {};
      const lines=['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens']
        .filter(name=>Number.isFinite(stats[name])).map(name=>t('model.'+name,{count:stats[name]}));
      if(!lines.length)lines.push(t('未回报用量'));
      if(record.transportNote)lines.push(record.transportNote);
      usage[key].textContent=lines.join(' · ');
    }
    function finish(result,reply){
      const compared=root.TAAbPlaytest.compareTurns(result.a.statusInput,result.b.statusInput,reply.a,reply.b);
      for(const key of sides){
        highlight(outputs[key],compared.text,key);
        const report=root.TAClicheRadar.scan(reply[key]);
        radar[key].append(badge(t('chatPreset.localHits',{count:report.total}),'soft'),
          ...report.counts.map(item=>badge(item.term+' × '+item.count,'warn',true)));
      }
      status.append(el('strong',null,t('状态栏对比')));
      if(!compared.status){status.append(info('两稿均未识别到状态栏。'));return;}
      for(const field of compared.status.fields){
        const value=key=>[field[key] ?? '—',key==='a'?field.stageA:field.stageB].filter(x=>x!=null).join(' · ');
        const line=row(badge(field.key,field.changed?'warn':'soft',true),raw('span','A · '+value('a')+' → B · '+value('b')));
        line.dataset.abField=field.key;status.append(line);
      }
      for(const key of sides)status.append(row(badge(sideTitle(key),'soft'),
        info('chatPreset.statusWarnings',{count:compared.status[key].warnings.length})));
    }
    return {write,finish};
  }

  function compare(pair){
    if(pair.identity!==owner())throw Error('chatPreset.stale');
    const {before,after,scopeId}=pair,box=modal('去 A/B 试聊对比改前 vs 改后','preset-ab',t(pair.reason));
    const api=root.NIJANModel,ab=root.TAAbPlaytest,runner=root.TAAbPlaytestPanel.createRunner();
    const library=lib(),cards=library.characters,books=library.worldBooks;
    const snapshots=[before,after].map((doc,i)=>{
      const active=doc.prompt_order.find(s=>root.TAChatPresets.sameId(s.character_id,i?scopeId:pair.beforeScopeId)) ?? scope(doc);
      const title=el('section','cp-source stack',row(badge(sideTitle(sides[i]),'soft'),raw('strong',doc.name)),
        raw('small',doc.meta.updatedAt),active?raw('small',scopeLabel(active.character_id)):info('请先添加作用域。'));
      return {doc,title,id:active?.character_id};
    });
    box.body.append(group(...snapshots.map(s=>s.title)));
    if(snapshots.some(s=>s.id==null))return;
    if(!cards.length && !books.length){box.body.append(info('请先添加角色卡或世界书，再来对比试聊。'));return;}
    const choose=(key,rows)=>menu(key,[['',t('无')],...rows.map(p=>[p.id,p.name || p.id])]);
    const card=choose('ab-card',cards),book=choose('ab-book',books),persona=choose('ab-persona',library.personas ?? []);
    const trigger=triggers('ab-trigger'),opening=menu('ab-greeting',[]),message=input('ab-message','','textarea');
    message.rows=2;message.dataset.abInput='';
    card.value=String(cards[0]?.id ?? '');
    function selectCard(){
      const selected=find(cards,card.value);
      const linked=selected?.embeddedBookId ?? selected?.source?.embeddedBookId;
      book.value=String(find(books,linked)?.id ?? (selected?'':books[0]?.id ?? ''));
      opening.replaceChildren();
      for(const {index,text} of root.TAPlaytest.greetingsOf(selected)){
        const option=new Option(text.slice(0,100),String(index));option.dataset.noTranslate='';opening.add(option);
      }
      if(!opening.length)opening.add(new Option(t('无'),''));
      opening.disabled=!selected;
    }
    selectCard();card.onchange=selectCard;
    let profileId='',preview,connection,frozen;
    const picker=root.TAProfilePicker.create({onChange:id=>{profileId=id;}});
    const controls=el('section','stack',group(label('角色卡',card),label('世界书',book),label('玩家设定',persona)),
      group(label('开场白',opening),label('触发场景',trigger),picker),label('playtest.input',message));
    const local=el('section','stack'),replies=el('section','stack'),notice=el('p','help');
    notice.setAttribute('role','status');
    const current=()=>!box.signal.aborted && owner()===pair.identity;
    const canSend=()=>current() && !!preview && !preview.a.overLimit && !preview.b.overLimit &&
      runner.ready(profileId) && connection===api.connectionIdentity();
    function refresh(event){
      if(event?.type==='change' && event.target===message)return;
      preview=null;local.replaceChildren();replies.replaceChildren();notice.textContent='';
      send.disabled=true;
      if(!current()){box.close();return;}
      if(!card.value && !book.value){notice.textContent=t('请选择角色卡或世界书。');return;}
      try{
        // Editing the player message reassembles context without copying
        // a large card, world book and both presets on each keystroke.
        if(event?.target!==message || !frozen || connection!==api.connectionIdentity()){
          frozen=null;
          const modelConfig=api.load(profileId),caps=api.capabilities(profileId);
          const common={cardId:card.value || null,bookId:book.value || null,personaId:persona.value || null,
            greetingIndex:Number(opening.value),trigger:trigger.value,modelConfig,contextWindow:caps.manual || caps.context || 8192};
          const baseline=ab.captureBaseline(library,common.cardId,common.bookId);
          frozen=snapshots.map(({doc,id})=>ab.captureSideSnapshot(library,{...common,
            presetKind:'native',chatPreset:doc,scopeId:id},baseline));
          connection=api.connectionIdentity();
        }
        preview=ab.compareSides(frozen[0],frozen[1],message.value);
        localComparison(local,preview);
        send.disabled=box.dialog.getAttribute('aria-busy')==='true' || !canSend();
        if(!runner.ready(profileId))notice.textContent=t('请先在设置里连接模型并解锁密钥。');
      }catch(error){notice.textContent=t(error.message);}
    }
    const send=box.button('run-preset-ab','同句运行 A/B 回复',async()=>{
      if(!canSend()){
        if(!current() || !preview || connection!==api.connectionIdentity())throw Error('chatPreset.stale');
        return;
      }
      if(!message.value.trim())throw Error('请先填写玩家消息。');
      const result=preview,view=replyComparison(replies);
      notice.textContent=t('playtest.running');replies.scrollIntoView({block:'nearest'});
      const reply=await runner.run(result,view.write,current,profileId);
      if(!current() || result!==preview || reply.state==='cancelled')return;
      if(reply.state==='failed'){notice.textContent=reply.errors.join('\n');return;}
      if(reply.state!=='complete'){notice.textContent=t('playtest.noModel');return;}
      view.finish(result,reply);notice.textContent=t('playtest.ready');
    },true,canSend);
    controls.addEventListener('change',refresh);message.oninput=refresh;
    box.signal.addEventListener('abort',runner.stop,{once:true});
    root.addEventListener('quilvori-credential-status',()=>{runner.stop();refresh();},{signal:box.signal});
    root.addEventListener('quilvori-library-changed',()=>{if(!current())box.close();},{signal:box.signal});
    box.body.append(controls,info('本地对比不发送数据。运行回复会向当前模型发送两份上下文。'),
      local,el('div','cp-dialog-foot',notice,send),replies);
    refresh();
  }

  root.TAChatPresetAIPanel={architect,organize,revise,prescribe,advise,compare};
})(globalThis);
