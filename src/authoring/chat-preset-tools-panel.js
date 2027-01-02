(function(root){
  'use strict';
  const core=root.TAChatPresets,ops=root.TAChatPresetStitch,compare=root.TAChatPresetSync;
  const {el,raw,row,group,label,input,menu,check,info,badge,action,modal,pick,report,diff,t,ui,lib,has,toggle,prompt,scope,
    owner,find,extensionSummary,scriptSummary,download,downloadNative,protectedCopy,exportControls,sameValue,roleText,scopeLabel,markerName,triggerChoices}=
    root.TAChatPresetPanel.helpers;
  const titleOf=p=>ops.isMarker(p)?markerName(p):(p.name || String(p.identifier));
  const titleId=p=>titleOf(p)+' · '+p.identifier;
  const stepHead=(n,key)=>el('div','cp-step-head',raw('span',String(n),'cp-step-num'),el('span',null,t(key)));

  function impact(id,scopeIds){
    const line=row(badge(t('受影响的作用域'),'warn'),raw('strong',id),raw('span',scopeIds.map(scopeLabel).join(' · ')));
    line.dataset.cpImpact=String(id);return line;
  }
  function reviewReferences(doc,host,shortcutScope){
    const issues=compare.auditReferences(doc,shortcutScope);
    if(!issues.length)return next=>next;
    const reasons={missing:'提示块已删除',unlisted:'未编入此作用域',fixed:'标记或分隔条不可切换',scope:'作用域已删除'};
    const panel=el('section','cp-source stack',badge(t('chatPreset.referenceCount',{count:issues.length}),'warn'));
    for(const {scopeId,identifier,field,ownerId,reason} of issues){
      const path=[scopeLabel(scopeId),ownerId,field,identifier].filter(x=>x!=null).join(' / ');
      panel.append(row(raw('code',path),info(reasons[reason])));
    }
    const resolution=menu('references',[['',t('请选择')],['keep',t('知情保留')],['clean',t('清理失效引用')]]);
    panel.append(info('清理会移除失效引用和因此变空的分组与档位。'),label('引用复查',resolution));
    host.append(panel);
    return next=>{
      if(!resolution.value)throw Error('请先确认如何处理失效引用。');
      return resolution.value==='clean'?compare.cleanReferences(next,shortcutScope):next;
    };
  }

  function stitch(ctx,initial){
    const {doc}=ctx,box=modal('跨预设借块','stitch',doc.name);
    if(!doc.prompt_order.length){box.body.append(info('请先添加作用域。'));return;}
    const sources=el('div','cp-sources stack'),query=input('filter','','search');
    const preview=el('section','stack'),chosen=new Set(),blocks=[];
    const amount=badge(t('chatPreset.chosen',{count:0}),'soft');
    const advisor=el('section','stack'),sourceGuards=new WeakMap();
    let invalidateAdvice;
    const invalidate=()=>{
      invalidateAdvice?.();advisor.replaceChildren();preview.replaceChildren();
      amount.textContent=t('chatPreset.chosen',{count:chosen.size});
    };
    function include(source,type,select=false,originId){
      const {blocks:items,markers,stripped,groups=[],rawParams}=source.prompt?
        {blocks:[source],markers:[],stripped:[]}:ops.extractSourceBlocks(source);
      const section=el('details','cp-source');
      const name=source.name || source.source || type;
      section.append(el('summary',null,t(type)+' · ',raw('strong',name),' · '+items.length));
      if(stripped.length)section.append(report(stripped));
      if(markers.length)section.append(info('chatPreset.markers',{count:markers.length}));
      if(rawParams && source.schemaVersion===1)
        section.append(action('source-assets','扩展资产',()=>assets(null,{name,rawParams})));
      const membership=new Map(),controls=new Map();
      function updateGroup(g){
        const count=g.blocks.filter(block=>chosen.has(block)).length;
        g.control.checked=count===g.blocks.length;g.control.indeterminate=count>0 && !g.control.checked;
      }
      for(const g of groups){
        const control=input('source-group','','checkbox');control.dataset.cpSourceGroup=String(g.id);
        const item=el('label','check cp-source-group',control,el('span',null,t('全选本组')),raw('strong',g.name),
          badge(String(g.blocks.length),'soft'));
        g.control=control;
        for(const block of g.blocks)membership.set(block,g);
        control.onchange=()=>{
          for(const block of g.blocks){
            controls.get(block).checked=control.checked;
            if(control.checked)chosen.add(block);else chosen.delete(block);
          }
          updateGroup(g);invalidate();
        };
        const titles=g.blocks.map(b=>titleId(b.prompt)).join(' ');
        section.append(item);blocks.push({item,section,match:(name+' '+g.name+' '+titles).toLocaleLowerCase()});
      }
      for(const block of items){
        if(originId!==undefined)sourceGuards.set(block,()=>{
          const original=find(lib().chatPresets,originId),id=block.prompt.identifier;
          if(!original || has(original.meta.noSendIdentifiers,id) || original.name!==block.source ||
            !sameValue(prompt(original,id),block.prompt) || has(original.meta.lockedIdentifiers,id)!==block.locked)
            throw Error('chatPreset.stale');
          const listed=scope(original)?.order.find(row=>core.sameId(row.identifier,id));
          if((listed?.enabled ?? block.prompt.enabled ?? true)!==block.enabled)throw Error('chatPreset.stale');
        });
        const control=input('source','','checkbox');control.dataset.cpSource=String(block.prompt.identifier);
        const item=el('label','check',control,raw('span',titleOf(block.prompt)));
        controls.set(block,control);
        const g=membership.get(block);
        if(g)item.append(badge(g.name,'soft',true));
        if(block.noSend)item.append(badge(t('仅本地保留'),'danger'));
        if(block.locked)item.append(badge(t('已锁定'),'warn'));
        control.onchange=()=>{if(control.checked)chosen.add(block);else chosen.delete(block);if(g)updateGroup(g);invalidate();};
        if(select){control.checked=true;chosen.add(block);}
        section.append(item);blocks.push({item,section,match:(name+' '+(g?.name ?? '')+' '+titleId(block.prompt)).toLocaleLowerCase()});
      }
      groups.forEach(updateGroup);
      section.open=select || !sources.childElementCount;sources.append(section);invalidate();
    }
    if(initial)include(initial,initial.prompt?'原生对话预设':'常用创作片段',true,initial.prompt?initial.originId:undefined);
    for(const other of lib().chatPresets)if(!core.sameId(other.id,doc.id))include(other,'原生对话预设',false,other.id);
    for(const old of lib().promptPresets)include(old,'旧提示词块兼容');
    for(const part of lib().authoringPresets)if(!initial || !core.sameId(initial.id,part.id))include(part,'常用创作片段');
    query.oninput=()=>{
      const needle=query.value.trim().toLocaleLowerCase();
      for(const {item,section,match} of blocks){
        item.hidden=!match.includes(needle);
        if(needle && !item.hidden)section.open=true;
      }
    };
    const external=box.button('external','临时读取 ST JSON',async()=>{
      const data=await pick();if(!data)return;
      const result=core.importNativePreset(data.json,{name:data.name});
      sources.prepend(report(result.stripped,result.warnings));
      include(result.preset,'临时文件');sources.lastChild.open=true;
      query.value='';query.oninput();sources.scrollTop=sources.scrollHeight;
    });
    const scopes=menu('target-scope',doc.prompt_order.map(s=>[s.character_id,scopeLabel(s.character_id)]),scope(doc).character_id);
    const placement=menu('anchor',[['before',t('插在之前')],['after',t('插在之后')],['at_depth',t('绝对深度')]],'after');
    const target=menu('anchor-id',[]),depth=input('depth',4,'number'),order=input('weight',100,'number');
    const policy=menu('policy',[['rename',t('重名时生成新 ID')],['overwrite',t('覆盖同 ID 的共享块')]]);
    const anchor=label('锚点',target),weights=group(label('注入深度',depth),label('深度内排序权重',order));
    function refresh(){
      const list=stitchScope().order;
      target.replaceChildren(...list.map(({identifier})=>{
        const block=prompt(doc,identifier);
        const opt=new Option(block?titleOf(block):String(identifier),String(identifier));opt.dataset.noTranslate='';return opt;
      }));
      if(!list.length)placement.value='at_depth';
      placement.onchange();
    }
    const stitchScope=()=>ops.scopeOf(doc,scopes.value);
    placement.onchange=()=>{anchor.hidden=placement.value==='at_depth';weights.hidden=!anchor.hidden;invalidate();};
    scopes.onchange=refresh;
    target.onchange=policy.onchange=depth.oninput=order.oninput=invalidate;
    refresh();
    function whereText(){
      if(placement.value==='at_depth'){
        const d=depth.valueAsNumber;
        return d===0?t('紧贴最新一句'):t('chatPreset.depthAgo',{depth:Number.isFinite(d)?d:4});
      }
      const chosenAnchor=target.selectedOptions[0]?.textContent || target.value;
      return t(placement.value==='before'?'插在之前':'插在之后')+' · '+chosenAnchor;
    }
    function show(){
      ctx.guard();invalidate();
      const plan=ops.planStitch(doc,[...chosen],{scopeId:scopes.value,anchor:placement.value,anchorId:target.value,
        depth:depth.valueAsNumber,order:order.valueAsNumber,conflictPolicy:policy.value});
      preview.append(stepHead(3,'核对变更并确认'));
      const where=whereText();
      for(const c of plan.changes){
        const isReplace=!!c.before;
        const card=el('article','cp-stitch-card',
          el('div','cp-stitch-card-head',
            raw('strong',c.after?.name || c.id),
            badge(t(isReplace?'覆盖现有块':'新增规则'),isReplace?'warn':'ok')),
          raw('small',t('chatPreset.stitchPlacement',{source:c.source,where}),'cp-stitch-meta'));
        if(c.after?.content?.trim())card.append(raw('pre',c.after.content));
        const rawDetails=el('details','cp-raw-json',el('summary',null,t('查看原始 JSON 数据')),diff(c.before,c.after));
        card.append(rawDetails);
        preview.append(card);
      }
      if(plan.changes.some(c=>c.before))preview.append(info('覆盖共享块会影响引用它的所有作用域。'));
      for(const change of plan.crossScopeImpacts)preview.append(impact(change.name+' · '+change.id,change.scopeIds));
      const reviewed=reviewReferences(plan.next,preview);
      const accept=box.button('apply-stitch','确认缝合',async()=>{
        await ctx.commit(reviewed(ops.applyStitch(doc,plan)),'跨预设借块',scopes.value);box.close();
      },true);
      preview.append(el('div','cp-dialog-foot',accept));
      preview.scrollIntoView({block:'nearest'});
    }
    box.body.append(
      stepHead(1,'挑选要拼入的规则'),
      info('可从多个来源选块，按勾选顺序插入。'),
      row(label('筛选提示块',query),external,action('target-assets','当前预设资产',()=>assets(null,doc))),sources,
      stepHead(2,'选择放入位置'),
      group(label('目标作用域',scopes),label('落位方式',placement),anchor,weights,label('冲突处理',policy)),
      el('div','cp-dialog-foot',amount,box.button('advisor','AI 建议落位',()=>{
        ctx.guard();invalidate();
        const blocks=[...chosen];
        if(blocks.some(b=>b.noSend))throw Error('请先取消勾选仅本地保留的源块。');
        if(!blocks.length || blocks.length>24)throw Error('请选择 1 至 24 个源块。');
        const checked={...ctx,guard(){
          ctx.guard();
          for(const block of blocks)sourceGuards.get(block)?.();
        }};
        invalidateAdvice=root.TAChatPresetAIPanel.advise(checked,box,advisor,blocks,stitchScope().character_id);
        advisor.scrollIntoView({block:'nearest'});
      }),box.button('preview-stitch','预览差异',show,true)),
      advisor,preview);
    invalidate();
  }

  // Work on the configuration alone until the author confirms. Ordinary
  // edits, cancel and implicit headings never write the extension.
  function configure(doc,accept){
    const api=root.TAChatPresetUIMeta,target=scope(doc),scopeId=target.character_id;
    const bound=api.controls(doc,scopeId);
    if(!['absent','valid'].includes(bound.status))throw Error('chatPreset.badConfig');
    const settings=structuredClone(bound.scope ?? {scopeId,groups:[],presets:[],toggleableIdentifiers:[]});
    const box=modal('分组与档位配置','configure',scopeLabel(scopeId));
    const panel=el('div','stack'),groups=el('section','stack cp-source'),modes=el('section','stack cp-source');
    const table=el('div','cp-config-rows'),search=input('config-search','','search');
    search.placeholder=t('搜索规则名或标识');search.setAttribute('aria-label',search.placeholder);
    let selected=settings.presets[0],remove=false;
    function button(key,title,fn){
      const btn=el('button','btn btn-small',t(title));btn.type='button';btn.dataset.cp=key;
      btn.onclick=fn;return btn;
    }
    function paintNames(){
      const addGroup=button('add-group','新建分组',()=>{
        settings.groups.push({id:core.uid('group'),name:'',members:[],exclusive:false});
        paintNames();paintRows();groups.querySelectorAll('input[type=text]').item(settings.groups.length-1).focus();
      });
      groups.replaceChildren(row(el('strong',null,t('分组')),addGroup));
      for(const g of settings.groups){
        const name=input('group-name',g.name);
        name.oninput=()=>{
          g.name=name.value;
          for(const select of table.querySelectorAll('[data-cp-field=assign-group]'))
            select.options[settings.groups.indexOf(g)+1].text=g.name || t('新建分组');
        };
        groups.append(row(label('分组名称',name),check('exclusive','互斥',!!g.exclusive,on=>{g.exclusive=on;}),
          button('delete-group','删除分组',()=>{
            settings.groups.splice(settings.groups.indexOf(g),1);
            paintNames();paintRows();groups.querySelector('button').focus();
          })));
      }
      const addMode=button('add-mode','新建档位',()=>{
        selected={id:core.uid('mode'),name:'',enable:[],disable:[]};
        settings.presets.push(selected);paintNames();paintRows();modes.querySelector('input').focus();
      });
      modes.replaceChildren(row(el('strong',null,t('档位')),addMode));
      if(!selected)return;
      const choose=menu('edit-mode',settings.presets.map(p=>[p.id,p.name || t('新建档位')]),selected.id);
      choose.onchange=()=>{
        selected=settings.presets.find(p=>core.sameId(p.id,choose.value));paintNames();paintRows();
        modes.querySelector('select').focus();
      };
      const name=input('mode-name',selected.name);
      name.oninput=()=>{selected.name=name.value;choose.selectedOptions[0].text=selected.name || t('新建档位');};
      modes.append(row(label('正在配置的档位',choose),label('档位名称',name),button('delete-mode','删除档位',()=>{
        settings.presets.splice(settings.presets.indexOf(selected),1);selected=settings.presets[0];
        paintNames();paintRows();modes.querySelector('button').focus();
      })));
    }
    function filter(){
      const query=search.value.trim().toLocaleLowerCase();
      for(const line of table.children)line.hidden=!line.dataset.match.includes(query);
    }
    function paintRows(){
      const scroll=table.scrollTop;
      table.replaceChildren();
      const ids=new Set(),references=[...settings.toggleableIdentifiers,...settings.groups.flatMap(g=>g.members),
        ...settings.presets.flatMap(p=>[...p.enable,...p.disable])];
      for(const id of [...target.order.map(r=>r.identifier),...references]){
        if(ids.has(String(id)))continue;
        ids.add(String(id));
        const p=bound.resolve(id)?.prompt,fixed=!p || ops.isMarker(p) || ops.isSeparator(p);
        if(fixed && !has(references,id))continue;
        const title=p?titleId(p):String(id),line=el('div','cp-config-line');
        line.dataset.match=title.toLocaleLowerCase();line.dataset.cpConfigRow=String(id);
        table.append(line);
        if(fixed){
          line.append(raw('strong',title),info(p?'chatPreset.fixedBlock':'chatPreset.dangling'),
            button('forget-reference','移除引用',()=>{
              settings.toggleableIdentifiers=toggle(settings.toggleableIdentifiers,id,false);
              for(const g of settings.groups)g.members=toggle(g.members,id,false);
              for(const mode of settings.presets)for(const key of ['enable','disable'])mode[key]=toggle(mode[key],id,false);
              paintRows();search.focus();
            }));
          continue;
        }
        const allowed=input('allow-toggle',id,'checkbox');
        allowed.checked=has(settings.toggleableIdentifiers,id);
        const locked=has(doc.meta.lockedIdentifiers,id);
        allowed.disabled=locked && !allowed.checked;
        const access=el('label','check',allowed,raw('span',title),locked?badge(t('已锁定'),'warn'):null);
        allowed.setAttribute('aria-label',t('允许快捷切换')+' · '+title);
        line.append(access);
        const group=menu('assign-group',[['',t('未分组')],...settings.groups.map(g=>[g.id,g.name || t('新建分组')])],
          settings.groups.find(g=>has(g.members,id))?.id ?? '');
        group.setAttribute('aria-label',t('分组')+' · '+title);
        group.onchange=()=>{
          for(const g of settings.groups)g.members=toggle(g.members,id,core.sameId(g.id,group.value));
        };
        const mode=menu('mode-action',[['',t('保持原状')],['enable',t('启用')],['disable',t('禁用')]],
          !selected?'':has(selected.enable,id)?'enable':has(selected.disable,id)?'disable':'');
        mode.setAttribute('aria-label',t('档位')+' · '+title);
        mode.disabled=!selected || !allowed.checked || locked;
        mode.onchange=()=>{
          for(const key of ['enable','disable'])selected[key]=toggle(selected[key],id,mode.value===key);
        };
        allowed.onchange=()=>{
          settings.toggleableIdentifiers=toggle(settings.toggleableIdentifiers,id,allowed.checked);
          if(!allowed.checked){
            for(const preset of settings.presets)for(const key of ['enable','disable'])
              preset[key]=toggle(preset[key],id,false);
            mode.value='';allowed.disabled=locked;
          }
          mode.disabled=!selected || !allowed.checked || locked;
        };
        line.append(group,mode);
      }
      filter();table.scrollTop=scroll;
    }
    search.oninput=filter;
    paintNames();paintRows();
    panel.append(group(groups,modes),info('勾选可快捷切换的规则。取消勾选会从所有档位移除该规则。'),
      search,table);
    const clear=check('clear-config','移除本作用域配置',false,on=>{remove=on;panel.hidden=on;});
    clear.hidden=!bound.scope;
    box.body.append(info('互斥组内开启一条会关闭其余规则。确认后请保存预设。'),panel,
      el('div','cp-dialog-foot',clear,box.button('save-config','确认配置',()=>{
        const empty=!bound.scope && !settings.groups.length && !settings.presets.length && !settings.toggleableIdentifiers.length;
        const next=api.configure(doc,scopeId,remove || empty?null:settings);
        accept(next);box.close();
      },true)));
    return box.signal;
  }

  function connection(){
    let profileId='';
    const picker=root.TAProfilePicker.create({onChange:id=>{profileId=id;}});
    return {picker,options:signal=>({signal,profileId})};
  }
  function revise(ctx){return root.TAChatPresetAIPanel.open(ctx,'revise');}
  function connector(){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 20 28');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d','M5 0V9Q5 16 12 16H18M14 12L18 16L14 20');svg.append(path);return svg;
  }
  function diagnosisReport(ctx,box,result){
    const report=el('section','stack',raw('strong',result.summary));
    report.dataset.cpDiagnosis='';
    const levels=[['high','高优先级','danger'],['medium','中优先级','warn'],['low','低优先级','soft'],['info','信息提示','soft']];
    const categories={conflict:'指令冲突',redundancy:'内容重复',order:'顺序问题',macro:'宏用法',
      token_bloat:'令牌占用',cliche:'套话',other:'其他'};
    for(const {index,reason} of result.omitted ?? []){
      const note=info('chatPreset.omittedFinding',{number:index+1,reason:t(reason==='scope'?'引用超出可见范围':'条目格式无效')});
      note.dataset.cpOmitted=String(index);report.append(note);
    }
    for(const [level,title,tone] of levels){
      const items=result.findings.filter(item=>item.severity===level);
      if(!items.length)continue;
      const section=el('section','stack',el('h3',null,t(title)));
      section.dataset.cpSeverity=level;
      for(const item of items){
        const observed=item.evidenceStatus==='observed';
        const card=el('article','cp-detail stack',row(badge(t(categories[item.category]),tone),
          badge(t(observed?'已核对原文':'待核实'),observed?'ok':'warn')),raw('strong',item.title),raw('p',item.detail));
        if(item.evidence)card.append(raw('pre',item.evidence));
        card.append(el('strong',null,t('检查建议')),raw('p',item.suggestion));
        for(const id of item.identifiers ?? []){
          const p=prompt(ctx.doc,id);
          if(!p || has(ctx.doc.meta.noSendIdentifiers,id))continue;
          const locate=box.button('locate-finding','定位到编辑器',()=>{
            ctx.guard();box.close();ctx.locate(p.identifier);
          });
          locate.dataset.cpTarget=String(id);
          card.append(row(raw('span',titleId(p)),locate));
        }
        section.append(card);
      }
      report.append(section);
    }
    return report;
  }
  function inspectScript(json){
    const inspector=root.TAStScriptInspector,report=inspector.inspect(json);
    const box=modal('酒馆助手脚本 · 只读透视','script');
    box.dialog.classList.add('cp-script-inspector');
    const state=enabled=>badge(t(enabled?'启用':'禁用'),enabled?'ok':'soft');
    const head=el('section','cp-script-overview',
      row(raw('strong',report.name || '—'),state(report.enabled),badge(t('只读 · 未执行、未保存'),'ok')),
      row(badge(t('chatPreset.bytes',{bytes:report.bytes}),'soft'),badge(t('chatPreset.scriptLines',{count:report.lineCount}),'soft'),
        report.truncated?badge(t('已截断'),'warn'):null,report.id!=null?raw('code','ID · '+report.id):null),
      raw('p',report.whyNotPreset,'help'));
    if(report.buttons.length){
      const buttons=row(el('strong',null,t('快捷按钮')));
      for(const item of report.buttons)buttons.append(row(raw('span',item.name),state(item.enabled)));
      head.append(buttons);
    }
    const media=report.embeddedMedia;
    head.append(row(el('strong',null,t('内嵌媒体')),
      info('chatPreset.embeddedMedia',{count:media.count,bytes:media.estimatedBytes}),
      ...Object.entries(media.byMime).map(([mime,count])=>badge(mime+' × '+count,'soft',true))));
    const features=el('div','cp-script-features');
    const names={floatingUi:'悬浮面板',networkIntercept:'网络请求或拦截',presetAccess:'预设访问',
      regexAccess:'正则访问',localStorage:'本地存储',externalHosts:'外部主机'};
    for(const [key,caption] of Object.entries(names)){
      const {count,found,lines}=report.capabilities[key];
      const item=el('div','cp-feature',el('span',null,t(caption)),badge(String(count),found?'warn':'soft'));
      item.dataset.feature=key;
      if(lines.length)item.append(raw('small',lines.map(line=>'L'+line).join(' · ')));
      features.append(item);
    }
    const outline=el('nav','cp-script-outline',el('strong',null,t('分区目录')));
    if(!report.outline.length)outline.append(info('未找到分区标题'));
    const hits=el('div','cp-script-hits stack'),query=input('script-search','','search');
    hits.setAttribute('role','status');
    function search(value){
      const results=inspector.search(json,value,{contextLines:1});
      hits.replaceChildren();
      if(!results.length)hits.append(info('没有匹配的结果'));
      for(const match of results){
        const code=raw('pre','','cp-code');
        for(const entry of [...match.context,match].sort((a,b)=>a.line-b.line)){
          const line=raw('span',entry.line+'  '+entry.text);
          if(entry===match)line.dataset.cpHit=String(match.line);
          code.append(line);
        }
        hits.append(code);
      }
      hits.scrollTop=0;
    }
    for(const {line,title} of report.outline){
      const button=el('button','btn btn-small',raw('code','L'+line),raw('span',title));
      button.type='button';button.dataset.cpLine=String(line);
      button.onclick=()=>{query.value=String(line);search(line);hits.scrollIntoView({block:'nearest'});};
      outline.append(button);
    }
    function submit(){
      const term=query.value.trim(),range=/^#?(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(term);
      search(range?{from:Number(range[1]),to:Number(range[2] ?? range[1])}:term);
    }
    query.onkeydown=event=>{if(event.key==='Enter' && !event.isComposing){event.preventDefault();submit();}};
    box.body.append(head,features,row(...report.externalHosts.map(host=>badge(host,'soft',true))),
      info('静态特征仅供参考，仅在酒馆助手启用可信脚本。'),
      el('div','cp-script-split',outline,el('section','stack',
        row(label('关键词或行号',query),action('search-script','搜索',submit,true)),hits)));
  }
  function structure(ctx){
    const {doc}=ctx,box=modal('发送透视','structure',doc.name+' · '+scopeLabel(scope(doc)?.character_id ?? '100001')),model=connection();
    if(!doc.prompt_order.length){box.body.append(info('请先添加作用域。'));return;}
    const trigger=menu('structure-trigger',triggerChoices.map(([k,v])=>[k,t(v)]),'normal');
    const view=menu('structure-view',[['effective',t('有效发送')],['all',t('全部已定义块')]],'effective');
    const summary=el('div','cp-actions'),flow=el('div','cp-flow-wrap'),channels=el('div','cp-channels');
    const details=el('section','cp-detail stack'),explanation=el('section'),detailTitle=el('h3',null,t('提示块详情'));
    const labels={trigger:'条件触发',disabled:'当前作用域已禁用',omitted:'未编入当前序列',private:'仅本地保留',
      duplicate:'重复引用','unknown-marker':'未知占位块',empty:'正文为空',missing:'找不到块定义'};
    const nodes=new Map(),segments=[],chips=new Map();
    let selection,analysis,arrows=[];
    const move=(e,items,current)=>{
      const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
      if(!step || !items.length)return;
      e.preventDefault();
      const next=items[(items.indexOf(current)+step+items.length)%items.length];
      next.focus();next.click();
    };
    function inspect(item){
      selection=item;
      for(const [entry,btn] of nodes)btn.setAttribute('aria-pressed',String(entry===item));
      for(const [entry,btn] of chips)btn.setAttribute('aria-pressed',String(entry===item));
      for(const {segment,btn} of segments)btn.setAttribute('aria-pressed',String(segment.items.includes(item)));
      const p=prompt(doc,item.identifier);
      if(!p){details.replaceChildren(detailTitle,raw('strong',item.identifier),info('找不到块定义'));return;}
      const badgeWrap=el('div','cp-actions');
      if(item.locked)badgeWrap.append(badge(t('已锁定'),'warn'));
      if(item.noSend)badgeWrap.append(badge(t('仅本地保留'),'danger'));
      if(ops.isSeparator(p))badgeWrap.append(badge(t('分隔条'),'soft'));
      for(const r of item.reasons)if(r!=='private')badgeWrap.append(badge(t(labels[r]),'soft'));
      const tools=row();
      const flag=(key,current,title)=>box.button(key,title,async()=>{
        const next=structuredClone(doc);next.meta[key]=toggle(next.meta[key],p.identifier,!current);
        await ctx.commit(next,title);box.close();
        document.querySelector('[data-cp="structure"]')?.click();
        for(const field of [trigger,view]){
          const restored=document.querySelector('dialog[open] [data-cp-field="'+field.dataset.cpField+'"]');
          if(restored && restored.value!==field.value){restored.value=field.value;restored.onchange();}
        }
        const active=[...document.querySelectorAll('dialog[open] [data-cp-node]')]
          .find(btn=>core.sameId(btn.dataset.cpNode,item.identifier));
        active?.click();active?.focus();
      });
      tools.append(flag('lockedIdentifiers',item.locked,item.locked?'解锁提示块':'锁定提示块'),
        flag('noSendIdentifiers',item.noSend,item.noSend?'允许发送给 AI':'仅本地保留'),
        box.button('locate','定位到编辑器',()=>{ctx.guard();box.close();ctx.locate(item.identifier);},true));
      const meta=[roleText(item.role),item.index<0?'—':'#'+(item.index+1),
        item.position===1?'@D'+item.depth+' · '+item.order:'',item.triggers.join(' / ')].filter(Boolean).join(' · ');
      details.replaceChildren(...[detailTitle,raw('strong',titleOf(p)),badgeWrap.childElementCount?badgeWrap:null,
        info('chatPreset.sizeShare',{chars:item.chars,tokens:item.tokens,share:item.share.toFixed(1)}),
        raw('small',meta),raw('pre',p.content),tools].filter(Boolean));
      if(!item.marker){
        const targets=lib().chatPresets.filter(other=>!core.sameId(other.id,doc.id));
        if(targets.length){
          const to=menu('target',targets.map(other=>[other.id,other.name]));
          details.append(row(label('目标预设',to),box.button('send-block','缝合到另一份预设',()=>{
            ctx.guard();
            const block=ops.extractSourceBlocks(doc).blocks.find(b=>core.sameId(b.prompt.identifier,p.identifier));
            box.close();ctx.target(to.value,{...block,originId:doc.id});
          })));
        }
      }
    }
    function node(item){
      const meta=[item.marker?t('酒馆自动填入'):item.position===1?
        (item.depth===0?t('紧贴最新一句'):t('chatPreset.depthAgo',{depth:item.depth})):roleText(item.role),
        ...item.reasons.map(key=>t(labels[key])),item.triggers.join(', '),item.locked?t('已锁定'):'',
        item.tokens?item.tokens+' Token · '+item.share.toFixed(1)+'%':''].filter(Boolean).join(' · ');
      const display=item.marker?markerName(item):item.name;
      const btn=el('button','cp-node',raw('strong',display),raw('small',meta));
      btn.type='button';btn.dataset.cpNode=String(item.identifier);btn.dataset.marker=String(item.marker);
      btn.dataset.reason=item.reasons[0] ?? '';
      btn.onclick=()=>inspect(item);
      btn.onkeydown=e=>move(e,arrows,btn);
      nodes.set(item,btn);
      return btn;
    }
    function drawFlow(){
      const palette=['#c2a2ff','#7ea8ff','#72e0bf','#f3ca7c','#f29ac9','#72d2ec'];
      flow.replaceChildren();segments.length=0;chips.clear();
      if(!analysis.totalTokens){flow.append(info('当前场景没有可发送的预设正文。'));return;}
      const bar=el('div','cp-flow-bar'),more=el('div','cp-flow-items'),legend=el('div','cp-flow-legend');
      legend.append(el('small',null,t('发给 AI 的占比一览（点击色块定位）')));
      more.hidden=true;
      const locate=item=>{
        inspect(item);
        nodes.get(item)?.scrollIntoView({block:'nearest'});
      };
      analysis.segments.forEach((segment,i)=>{
        const item=segment.items[0],pct=segment.share.toFixed(1);
        const title=segment.small?t('chatPreset.smallItems',{count:segment.items.length,share:pct}):item.name+' · '+pct+'%';
        const btn=raw('button',title,'cp-flow-seg');
        btn.type='button';btn.style.flexGrow=String(segment.units);
        btn.style.setProperty('--cp-seg',palette[i%palette.length]);
        btn.title=title;btn.setAttribute('aria-label',title);btn.dataset.units=String(segment.units);
        btn.onkeydown=e=>move(e,segments.map(entry=>entry.btn),btn);
        if(segment.small){
          const disclosure=el('button','cp-link',title);
          disclosure.type='button';disclosure.dataset.cp='small-summary';legend.append(disclosure);
          btn.dataset.cp='small-items';
          for(const control of [btn,disclosure])control.setAttribute('aria-expanded','false');
          btn.onclick=disclosure.onclick=()=>{
            more.hidden=!more.hidden;
            for(const control of [btn,disclosure])control.setAttribute('aria-expanded',String(!more.hidden));
            if(!more.hidden)inspect(item);
          };
          for(const entry of segment.items){
            const chip=raw('button',entry.name+' · '+entry.share.toFixed(1)+'%','cp-trigger-pill');
            chip.type='button';chip.dataset.cpSmall=String(entry.identifier);
            chip.onclick=()=>locate(entry);chip.onkeydown=e=>move(e,[...chips.values()],chip);
            chips.set(entry,chip);more.append(chip);
          }
        }else{
          btn.dataset.cpSegment=String(item.identifier);btn.onclick=()=>locate(item);
        }
        segments.push({segment,btn});bar.append(btn);
      });
      flow.append(legend,bar,more);
    }
    function paint(){
      const {effective,leading,lanes,depth,bypass,separators,actualUsage,totalTokens}=analysis;
      const all=view.value==='all';
      summary.replaceChildren(badge(t('chatPreset.effective',{count:effective.length}),'ok'),
        badge(t('chatPreset.estimated',{tokens:totalTokens,share:analysis.totalShare.toFixed(1)}),'soft'),
        badge(t('chatPreset.breaks',{count:separators.length}),'soft'),badge(t('chatPreset.skipped',{count:bypass.length}),'soft'));
      const actual=typeof actualUsage==='number'?actualUsage:actualUsage?.totalTokens ?? actualUsage?.inputTokens;
      if(Number.isFinite(actual))summary.append(badge(t('chatPreset.reported',{tokens:actual}),'warn'));
      nodes.clear();channels.replaceChildren();details.replaceChildren();
      const definitions=new Map([...effective,...lanes.map(l=>l.marker),...separators,...bypass]
        .filter(item=>!item.reasons.includes('duplicate')).map(item=>[String(item.identifier),item]));
      if(all){
        const section=el('section','cp-lanes',el('h3',null,t('全部已定义块'),badge(String(doc.prompts.length),'soft')));
        for(const p of doc.prompts)section.append(node(definitions.get(String(p.identifier))));
        channels.append(section);
        arrows=[...nodes.values()];
      }else{
        const main=el('section','cp-lanes',
          el('h3',null,t('主序列'),el('span','cp-lanes-sub',t('按从上到下的顺序发给 AI'))),
          ...leading.map(node));
        for(const lane of lanes)main.append(el('div','cp-lane',node(lane.marker),
          ...lane.blocks.map(item=>el('div','cp-connected',connector(),node(item)))));
        const steps=el('section','cp-lanes',
          el('h3',null,t('绝对深度'),el('span','cp-lanes-sub',t('固定插在最近几轮对话中'))));
        let last;
        for(const item of depth){
          if(last!==item.depth)steps.append(raw('strong','@D'+item.depth,'cp-depth'));
          last=item.depth;steps.append(el('div','cp-connected',connector(),node(item)));
        }
        channels.append(main,steps);
        if(bypass.length)channels.append(el('section','cp-lanes cp-bypass',el('h3',null,t('旁路块')),...bypass.map(node)));
        if(separators.length)channels.append(el('section','cp-lanes cp-separators',el('h3',null,t('分隔条')),...separators.map(node)));
        // Keep keyboard traversal in authored scope order even when a rule
        // moves into the bypass section. Depth instructions follow as a unit.
        const stepped=new Set(depth);
        const position=item=>item.index<0?Infinity:item.index;
        arrows=[...[...nodes.keys()].filter(p=>!stepped.has(p)).sort((a,b)=>position(a)-position(b)),...depth].map(p=>nodes.get(p));
      }
      drawFlow();
      const current=selection && definitions.get(String(selection.identifier));
      const first=current ?? effective[0] ?? nodes.keys().next().value;
      if(first)inspect(first);
    }
    trigger.onchange=()=>{
      explanation.replaceChildren();
      analysis=root.TAChatPresetAssembly.analyzeEffectiveStructure(doc,{trigger:trigger.value,
        card:ctx.card,tokenProfile:ctx.tokenProfile,actualUsage:ctx.actualUsage});
      paint();
    };
    view.onchange=paint;trigger.onchange();
    model.picker.addEventListener('change',()=>explanation.replaceChildren());
    const diagnose=box.button('diagnose','AI 体检诊断',()=>{
      ctx.guard();box.close();
      root.TAChatPresetAIPanel.open(ctx,'diagnose',{trigger:trigger.value,profileId:model.options().profileId,inspect:true});
    });
    const explain=box.button('explain','AI 分组解说',async()=>{
      ctx.guard();box.notice(t('正在生成…'));
      const context=ops.sanitizeForModel(doc);
      const reply=await root.NIJANModel.runTask('chat-preset:explain',context,model.options(box.signal));
      ctx.guard();box.signal.throwIfAborted();box.notice(t('AI 分组解说'));
      explanation.replaceChildren(raw('pre',reply.explanation));explanation.scrollIntoView({block:'nearest'});
    });
    box.body.append(
      group(label('触发场景',trigger),label('查看范围',view)),summary,
      info('本地拆解不调用模型。使用方向键切换节点。'),flow,
      el('div','cp-structure-split',channels,details),
      info('解说只发送可送模块和当前顺序。'),
      el('div','cp-dialog-foot',model.picker,explain,diagnose),
      explanation);
  }

  const errors={
    'invalid-profile':'themeST.invalidProfile','unknown-user':'themeST.unknownUser',
    'unalignable-device-fields':'数组内容已变，无法安全匹配本机连接字段。已停止覆盖，请用新文件名另存。',
    'unsafe-path':'路径包含链接或不安全的文件。请选择实际的本地目录。','unsafe-directory':'目标目录包含链接或已经变更',
    'invalid-settings':'themeST.invalidSettings','invalid-preset':'无法安全合并这份预设，请检查提示词块和顺序。',
    'invalid-name':'文件名不能用于酒馆目录','size':'chatPreset.size','duplicate':'文件名或条目标识重复，请检查所选项目。',
    'profile-changed':'酒馆文件已更改。请刷新预览后重试。','rollback-conflict':'同步后文件有变动。为保留这些修改，已取消回滚。',
    'invalid-backup':'备份无效或已更改，请检查后重新连接。','recovery-needed':'上次同步尚未结束。请保留备份，核对恢复路径后再继续。',
    'target-busy':'themeST.busy','read-failed':'无法读取酒馆文件，请检查路径和权限。','write-failed':'写入失败，请检查磁盘空间和权限',
  };
  function checked(result){
    if(!result?.ok)throw Error(errors[result?.code] || 'chatPreset.invalid');
    return result;
  }
  function comparison(local,disk,base,policy){
    // Index equal payloads by child name. Retain the full documents only for
    // guarded downloads and merge, which re-evaluates the real field values.
    const sources=[local,disk,base];
    if(policy?.stripScripts || sources.some(doc=>doc?.meta.noSendIdentifiers.length) ||
        !compare.splitExtensions(...sources))return compare.plan(local,disk,base,policy);
    const index=new Map();
    const compact=sources.map(doc=>{
      if(!doc || !Object.hasOwn(doc.rawParams,'extensions'))return doc;
      const extensions=Object.fromEntries(Object.entries(doc.rawParams.extensions).map(([key,value])=>{
        if(!index.has(key))index.set(key,[]);
        const values=index.get(key);
        let slot=values.findIndex(item=>sameValue(item,value));
        if(slot<0)slot=values.push(value)-1;
        return [key,slot];
      }));
      return {...doc,rawParams:{...doc.rawParams,extensions}};
    });
    const compactPlan=compare.plan(...compact,policy);
    const preview={...compactPlan,local,disk,base};
    for(const change of preview.changes){
      if(change.path.length!==3)continue;
      const values=index.get(change.path[2]);
      for(const side of ['local','disk','base'])if(change[side+'Present'])change[side]=values[change[side]];
    }
    // Reference checks only read prompts, order and the v1 UI configuration.
    // Do not clone an unchanged vendor payload on each menu change.
    preview.forReview=choices=>{
      const next=compare.merge(compactPlan,choices),ext=next.rawParams.extensions;
      if(ext && Object.hasOwn(ext,'quilvori_preset_ui'))
        ext.quilvori_preset_ui=index.get('quilvori_preset_ui')[ext.quilvori_preset_ui];
      return next;
    };
    return preview;
  }

  function showDifferences(ctx,box,work,disk,base,{stripped=[],prior,apply,migration=false}){
    ctx.guard();
    const {doc}=ctx,preview=comparison(doc,disk,base,prior),choices=Object.create(null);
    const changes=el('div','stack'),review=el('div','stack');
    work.replaceChildren(report(stripped),info('chatPreset.changes',{count:preview.changes.length}),changes,review);
    const labels={rawParams:'采样与上下文',prompts:'提示块',prompt_order:'作用域顺序'};
    const sides={local:migration?'个人稿':'本地变更',disk:migration?'新原件':'磁盘变更',conflict:'两侧冲突'};
    const downloads=[doc,disk,base].map(source=>source && (()=>download(protectedCopy(source,doc),ctx.guard)));
    if(preview.changes.some(c=>c.path.length===3)){
      const summary=extensionSummary(doc.rawParams.extensions,disk.rawParams.extensions);
      if(summary)changes.append(summary);
    }
    for(const [section,title] of Object.entries(labels)){
      const rows=preview.changes.filter(c=>c.section===section);
      if(!rows.length)continue;
      changes.append(el('h3',null,t(title)));
      for(const change of rows){
        const {key,id,kind,locked,protection,path,affectedScopes}=change;
        const selected=kind==='conflict'?'':locked?'local':kind;
        const options=[['',t('请选择')],['local',t(migration?'保留个人稿':'保留本地')]];
        if(compare.canUseDisk(change))options.push(['disk',t(migration?'采用新原件':'采用磁盘')]);
        const choice=menu('choice',options,selected);
        const name=path.length===3?'extensions['+JSON.stringify(id)+']':String(id);
        choice.dataset.cpChange=key;choice.disabled=locked && !!selected;
        choice.setAttribute('aria-label',t(title)+' · '+name);
        if(selected)choices[key]=selected;
        choice.onchange=()=>{choices[key]=choice.value;refresh();};
        const detail=el('details','cp-version',el('summary',null,
          badge(t(sides[kind]),kind==='conflict'?'danger':kind==='disk'?'warn':'ok'),' ',raw('strong',name)),
          diff(change.local,change.disk,{extensions:key==='rawParams/extensions',child:path.length===3,
            base:change.base,hasBase:!!base,downloads,migration}));
        if(protection)changes.append(info(protection==='anchor'?'私密块原位置已失效，请保留本地或重新定位后比对。':
          protection==='relocated'?'私密块已重新定位。请核对新位置和磁盘变更，再选择保留哪个版本。':
          protection==='omitted'?'采用磁盘可能丢失本地导出时排除的字段，请确认保留哪个版本。':
          protection==='visibility'?'“仅本地保留”设置已更改，请确认要保留的版本。':'磁盘与私密块标识冲突，请核对正文和顺序。'));
        changes.append(row(detail,choice,locked?badge(t('已锁定'),'warn'):null));
        if(affectedScopes?.length)changes.append(impact(id,affectedScopes));
      }
    }
    let resolved;
    function refresh(){
      resolved=null;review.replaceChildren();
      if(preview.changes.some(c=>!choices[c.key])){review.append(info('sync.unresolved'));return;}
      try{
        const next=preview.forReview?preview.forReview(choices):compare.merge(preview,choices);
        const reviewed=reviewReferences(next,review);
        resolved=()=>reviewed(preview.forReview?compare.merge(preview,choices):next);
      }catch(error){review.append(info(error.message));}
    }
    function merged(){
      ctx.guard();box.signal.throwIfAborted();
      if(!resolved)throw Error('sync.unresolved');
      return resolved();
    }
    refresh();
    work.append(el('div','cp-dialog-foot',
      migration?null:box.button('merge-export','导出合并结果',()=>download(merged(),ctx.guard)),
      box.button(migration?'apply-migration':'merge',migration?'确认迁移':'合并到本地',async()=>{
        await apply(merged());box.close();
      },true)));
  }

  function migrate(ctx){
    const {doc}=ctx,history=root.TAChatPresetHistory,box=modal('版本迁移','migrate',doc.name);
    const work=el('section','stack'),others=lib().chatPresets.filter(p=>!core.sameId(p.id,doc.id));
    const sources={};
    const guard=()=>{box.signal.throwIfAborted();ctx.guard();};
    function selectSource(slot,title){
      const panel=el('section','cp-source stack',el('h3',null,t(title)));
      const selected=el('div','stack');
      const library=menu(slot+'-preset',[['',t('请选择')],...others.map(p=>[p.id,p.name])]);
      const choose=(source,notes)=>{
        guard();work.replaceChildren();selected.replaceChildren();delete sources[slot];
        if(!source)return;
        sources[slot]=source;
        selected.append(raw('strong',source.name));
        if(notes)selected.append(notes);
      };
      library.onchange=()=>{
        try{
          const value=find(lib().chatPresets,library.value);
          choose(value && {name:value.name,fromLibrary:true,value:structuredClone(value)});
        }catch(error){work.replaceChildren();box.notice(t(error.message));}
      };
      const file=box.button(slot+'-file','临时读取 ST JSON',async()=>{
        // Cancel leaves the selection intact. An invalid replacement clears
        // its predecessor so it cannot be applied under the wrong filename.
        const data=await pick(()=>{library.value='';choose(null);});if(!data)return;
        guard();
        const result=core.importNativePreset(data.json,{name:data.name});
        choose({name:data.name,value:result.preset},report(result.stripped,result.warnings));
      });
      const actions=row(file);
      if(slot==='old'){
        const load=box.button('old-history','从快照选择',async()=>{
          library.value='';choose(null);
          const first=await history.page(doc.id);guard();
          const {revision}=first;
          function append(page){
            for(const item of page.rows){
              const name=new Date(item.time).toLocaleString()+' · '+item.label+' · '+item.reason;
              const use=box.button('old-snapshot','选择快照',async()=>{
                const {value}=await history.load(item,revision);
                choose({name,value,revision});
              });
              use.dataset.cpSnapshot=String(item.id);
              selected.append(row(raw('span',name),use));
            }
            if(page.next){
              const more=box.button('more-history','加载更多',async()=>{
                const next=await history.page(doc.id,{before:page.next,revision});
                guard();more.remove();append(next);
              });
              selected.append(more);
            }
          }
          if(!first.rows.length)selected.append(info('暂无预设快照'));
          append(first);
        });
        actions.append(load,box.button('clear-old','不使用旧原件',()=>{library.value='';choose(null);}));
      }
      panel.append(label('选择预设',library),actions,selected);
      return panel;
    }
    const preview=box.button('preview-migration','预览差异',()=>{
      const {old,current}=sources;
      if(!current)throw Error('请先选择新原件。');
      showDifferences(ctx,box,work,current.value,old?.value ?? null,{migration:true,apply:async next=>{
        if(old?.revision)await history.checkRevision(old.revision);
        guard();
        for(const source of [old,current]){
          if(source?.fromLibrary && !sameValue(find(lib().chatPresets,source.value.id),source.value))
            throw Error('chatPreset.stale');
        }
        if(!sameValue(doc,next))await ctx.commit(next,'预设版本迁移');
      }});
    },true);
    box.body.append(row(badge(t('个人稿'),'soft'),raw('strong',doc.name)),
      info('没有旧原件时，每一处差异都需手动选择。'),
      group(selectSource('old','旧原件'),selectSource('current','新原件')),
      el('div','cp-dialog-foot',preview),work);
  }
  function permissionBadge(listed){
    return badge(t(listed?'此预设名在正则许可列表中':'此预设的正则权限未知'),listed?'soft':'warn');
  }
  function environmentPanel(environment,files){
    const state=value=>badge(t(value==='disabled'?'已禁用':'状态未知'),value==='disabled'?'warn':'soft');
    const permission=el('div','row cp-actions');
    function update(){
      permission.replaceChildren(raw('code',files.value),permissionBadge(environment?.listed.includes(files.value)));
    }
    update();
    const panel=el('section','cp-source stack',el('strong',null,t('只读环境检查')),
      row(el('span',null,t('正则扩展')),state(environment?.regex),
        el('span',null,t('酒馆助手')),state(environment?.helper),
        badge(t(environment?.helperDirectory==='found'?'找到本地助手目录':'本地助手目录未知'),'soft')),
      permission,info('仅检查当前资料目录和同名预设的许可记录。无法确认全局安装或运行状态。'));
    panel.dataset.cpEnvironment='';
    return {panel,update};
  }
  function globalCopyPanel(preset,invalidate){
    const rows=new Map(),panel=el('section','cp-source stack');
    const items=inventory.inventory(preset).items.filter(item=>item.script);
    const list=el('div','cp-asset-list'),details=el('div','stack',
      el('p','cp-double-warning',t('保留预设内原件并同步为酒馆全局正则时，同一规则会执行两次。')),
      info('仅复制勾选的规则，保留禁用状态，不更改预设许可。'),list);
    details.hidden=true;panel.hidden=!items.length;
    function resetDecisions(){
      for(const item of rows.values()){
        item.policy=null;item.hints.replaceChildren();
      }
      invalidate();
    }
    panel.append(check('global-copy','同步配套正则为酒馆全局正则',false,on=>{
      details.hidden=!on;
      if(!on)for(const {control} of rows.values())control.checked=false;
      resetDecisions();
    }),details);
    for(const {key,script} of items){
      const control=input('global-select','','checkbox'),hints=el('div','stack');
      control.dataset.asset=key;control.onchange=resetDecisions;
      const card=el('article','cp-source stack',row(el('label','check',control,raw('strong',script.scriptName)),
        badge(t(script.disabled?'已禁用':'已启用'),script.disabled?'soft':'ok'),
        raw('code',key),script.stId!=null?raw('code','ID '+script.stId):null),hints);
      card.dataset.cpAsset=key;list.append(card);
      rows.set(key,{control,hints});
    }
    function choices(){
      const result=[];
      if(!details.hidden)for(const [key,{control,policy}] of rows){
        if(!control.checked)continue;
        const value=policy?.value,choice={key};
        if(value?.startsWith('overwrite:')){
          choice.action='overwrite';choice.target=Number(value.split(':')[1]);
        }else if(value)choice.action=value;
        result.push(choice);
      }
      return result;
    }
    function review(items){
      for(const {key,match,conflict,candidates,dropped,renamed,state} of items){
        const entry=rows.get(key),{hints,policy}=entry;
        hints.replaceChildren();
        if(dropped.length)hints.append(row(badge(t('全局副本将忽略这些字段'),'warn'),raw('code',dropped.join(', '))));
        if(match!=null)hints.append(info('chatPreset.globalId',{index:match+1}));
        if(!conflict){
          if(state==='create')hints.append(info('新增全局规则'));
          continue;
        }
        entry.policy=menu('global-policy',[['',t('请选择')],['skip',t('跳过')],['rename',t('改名另存并分配新 ID')],
          ...candidates.map(index=>['overwrite:'+index,t('chatPreset.overwriteGlobal',{index:index+1})])],policy?.value);
        entry.policy.onchange=invalidate;
        hints.append(label('同名规则的 ID 不同，请选择处理方式',entry.policy));
        if(renamed)hints.append(raw('strong',renamed));
      }
    }
    return {panel,choices,review};
  }
  async function sync(ctx){
    const {doc,identity}=ctx,db=root.TALibraryDB,bridge=root.nijanDesktop;
    let binding=db.database()?await db.readChatPresetSync(doc.id):null;
    ctx.guard();
    const box=modal('导出 / 同步到酒馆','sync',doc.name),work=el('section','stack'),desktop=el('div','stack');
    function exportPack(){
      ctx.guard();
      const name=root.TAStBundle.portableStem(doc.name,'preset');
      const refs=el('div','stack'),controls=exportControls(doc,refresh);
      function refresh(){
        refs.replaceChildren();
        let options;
        try{options=controls.options();}
        catch(error){refs.append(info(error.message));return;}
        const data=core.exportNativePreset(doc,options);
        const list=el('div','cp-asset-list'),selected=new Set();
        for(const {key,script} of inventory.inventory(data).items){
          if(!script?.scriptName.trim())continue;
          const field=input('pack-ref','','checkbox');field.dataset.asset=key;
          field.onchange=()=>field.checked?selected.add(key):selected.delete(key);
          list.append(el('label','check',field,raw('strong',script.scriptName),raw('code',key)));
        }
        if(list.childElementCount)refs.append(info('可选中要标记的正则。包内只记录引用，伴侣不会自动添加全局规则。'),list);
        const submit=box.button('pack-download','下载预设整合包',async()=>{
          ctx.guard();
          if(!submit.isConnected || !sameValue(controls.options(),options))throw Error('chatPreset.stale');
          const item={name,data};
          if(selected.size)item.globalRegexRefs=[...selected];
          try{await root.TAStPack.download(name,{chatPresets:[item]});}
          catch(error){throw Error(error.code==='size'?'原生预设最大为 16 MiB。请减少内容后重试。':root.TAStPack.message(error));}
          box.close();
        },true);
        refs.append(el('div','cp-dialog-foot',submit));
      }
      work.replaceChildren(raw('strong',name+'.quilvori-st.json'),
        info('需 1.16.5 或更高版本的伴侣扩展。导入时另存，不切换当前预设。'),controls.panel,refs);
      refresh();
      work.scrollIntoView({block:'nearest'});
    }
    async function remember(value){
      if(!db.database() || db.identity()!==identity)return;
      try{
        if(value)await db.saveChatPresetSync(doc.id,value);
        else await db.clearChatPresetSync(doc.id);
        binding=value;
      }catch{ui().toast(t('未能保存本机同步基线，请重新读取文件。'),{kind:'warning'});}
    }
    function differences(disk,base,stripped,verify,prior){
      showDifferences(ctx,box,work,disk,base,{stripped,prior:prior ?? undefined,apply:async next=>{
        const binding=verify && await verify(next);
        ctx.guard();box.signal.throwIfAborted();
        if(!sameValue(doc,next))await ctx.commit(next,'同步到酒馆');
        if(binding)await remember(binding);
      }});
      work.scrollIntoView({block:'nearest'});
    }
    let offlineBase=null;
    const offline=el('section','cp-source stack',
      el('h3',null,t('离线 JSON 文件比对')),
      info('可先读取共同基线，再比对另一份文件。'),
      row(box.button('base','读取基线 JSON',async()=>{
        const data=await pick();if(!data)return;
        const result=core.importNativePreset(data.json);
        offlineBase=result.preset;
        work.replaceChildren(raw('strong',t('共同基线')+' · '+data.name),report(result.stripped));
      }),box.button('compare','比对本地 JSON',async()=>{
        const data=await pick();if(!data)return;
        const {preset,stripped}=core.importNativePreset(data.json);
        differences(preset,offlineBase,stripped);
      },true)));
    const local=!!bridge?.stSyncReadPreset;
    function companionZip(){
      return box.button('download-companion','下载官方伴侣 (.zip)',async()=>{
        await root.TAStoryKit.download(ui());
        box.close();
      });
    }
    const install=local && bridge.stSyncInspect ? box.button('install-companion','一键安装/更新官方伴侣',()=>{
      const installer=root.TAStSyncPanel.open({story:true});
      if(!installer)return;
      // Keep the user's sync preview and selections, with a single visible modal.
      box.dialog.hidden=true;
      installer.addEventListener('close',()=>{
        if(!box.dialog.open)return;
        box.dialog.hidden=false;
        install.focus({preventScroll:true});
      },{once:true});
    },true) : null;
    const direct=el('section','cp-source stack cp-direct',
      stepHead(1,local?'直推本机酒馆（推荐）':'直推本机酒馆'),
      info(local?'选择酒馆目录，预览后再写入。直推无需安装伴侣。':'直推本机目录需要桌面版。在浏览器中，请选下方的整合包或标准 JSON。'),
      local?desktop:null,row(install,companionZip()),info('整合包可一键导入并激活，还能使用预设快捷开关抽屉、实聊套话雷达、匿名发包诊断和剧情模块。'));
    const pack=el('section','cp-source stack',stepHead(2,'官方伴侣整合包 · 跨设备'),
      row(box.button('export-pack','导出 .quilvori-st.json（需伴侣扩展）',exportPack,true),companionZip()),
      root.TAExportSlip.steps('pack'));
    const json=el('section','cp-source stack',stepHead(3,'标准 ST JSON · 免装扩展'),
      row(box.button('deliver-json','导出 ST JSON',async()=>{
        ctx.guard();
        await download(doc,ctx.guard);
        box.close();
      },true)),root.TAExportSlip.steps('preset'));
    box.body.append(el('div','cp-delivery',direct,pack,json),offline,work);
    if(!local)return;
    const remembered=binding?.target || root.TAThemeSTPanel?.remembered?.() || {};
    const path=input('path',remembered.path || ''),users=menu('user',[]),files=menu('file',[]);
    const filename=input('filename',ui().safeName(doc.name)+'.json');
    const operations=el('div','stack');
    let target,overwrite,environment;
    const saveAsOnly=new Set();
    const mayOverwrite=()=>!saveAsOnly.has(files.value);
    function reset(){target=null;operations.replaceChildren();work.replaceChildren();}
    const matches=()=>binding?.target && sameValue(binding.target,target);
    async function inspect(user){
      reset();ctx.guard();
      const location=path.value.trim(),result=await bridge.stSyncInspect({path:location,user});
      if(result.code!=='choose-user')checked(result);
      users.replaceChildren(...result.users.map(name=>new Option(name,name)));
      if(result.code==='choose-user'){
        users.prepend(new Option(t('themeST.chooseProfile'),''));users.value='';
        operations.append(label('themeST.profile',users));return;
      }
      users.value=result.user;target={path:location,user:result.user};
      saveAsOnly.clear();
      files.replaceChildren(...result.presets.map(name=>new Option(name,name)));
      if(matches() && result.presets.includes(binding.file))files.value=binding.file;
      environment=environmentPanel(result.environment,files);
      const create=box.button('plan-create','另存到酒馆',()=>planWrite('create'));
      operations.append(row(label('themeST.profile',users),label('新文件名',filename),create));
      if(result.presets.length){
        overwrite=box.button('plan-overwrite','预览覆盖',()=>planWrite('overwrite'),false,mayOverwrite);
        operations.append(row(label('酒馆预设文件',files),box.button('pull','读取并比对',async()=>{
          const file=files.value,read=checked(await bridge.stSyncReadPreset(target,file));
          const disk=core.importNativePreset(read.preset,{id:doc.id}).preset;
          const prior=matches() && file===binding.file?binding:null;
          differences(disk,prior?.base ?? null,read.stripped,async next=>{
            const current=checked(await bridge.stSyncReadPreset(target,file));
            if(current.revision!==read.revision)throw Error(errors['profile-changed']);
            return {target,file,...compare.binding(next,read.preset,prior ?? {}),rollback:prior?.rollback ?? null};
          },prior);
        }),overwrite));
      }
      operations.append(environment.panel);
      if(matches() && binding.rollback && binding.rollback===result.last?.revision){
        operations.append(box.button('rollback','回滚上次写入',()=>{
          work.replaceChildren(raw('strong',binding.file),info('回滚会恢复本次写入前的磁盘文件。'),
            el('div','cp-dialog-foot',box.button('confirm-rollback','确认回滚',async()=>{
              ctx.guard();checked(await bridge.stSyncRollback(target,{revision:binding.rollback}));
              await remember(null);box.close();ui().toast(t('恢复完成。'));
            },true)));
          work.scrollIntoView({block:'nearest'});
        }));
      }
    }
    async function planWrite(mode){
      ctx.guard();work.replaceChildren();
      const location=target,file=mode==='create'?filename.value.trim():files.value;
      if(mode==='overwrite' && !mayOverwrite())throw Error(errors['unalignable-device-fields']);
      const preview=el('div','stack'),rules=el('div','stack');
      let copy,source,read;
      function invalidate(){preview.replaceChildren(box.button('replan','重新预览写入',refresh,true));}
      function clearChoices(){copy=null;rules.replaceChildren();invalidate();}
      function verify(result){
        if(result?.code==='profile-changed'){
          read=source=null;
          clearChoices();
        }
        return checked(result);
      }
      const controls=exportControls(doc,clearChoices);
      work.append(raw('strong',location.user+' / OpenAI Settings / '+file),controls.panel,rules,preview);
      function saveAs(){
        saveAsOnly.add(file);overwrite.disabled=true;
        let n=2;
        do{filename.value=file.slice(0,-5)+' ('+(n++)+').json';}
        while([...files.options].some(option=>option.value===filename.value));
        box.notice(t(errors['unalignable-device-fields']));
        return planWrite('create');
      }
      async function refresh(){
        ctx.guard();
        const options=controls.options(),preset=core.exportNativePreset(doc,options);
        if(!copy){
          copy=globalCopyPanel(preset,invalidate);
          rules.replaceChildren(copy.panel);
        }
        if(mode==='overwrite' && !read)read=checked(await bridge.stSyncReadPreset(location,file));
        // Conflict targets are indices in this exact settings snapshot.
        // Replanning a choice must never silently retarget it after a disk edit.
        const payload={presetFile:file,mode,preset,globalRegex:copy.choices(),
          expectedHash:read?.hash,readRevision:read?.revision ?? source};
        const plan=await bridge.stSyncPlanNativePreset(location,payload);
        box.signal.throwIfAborted();
        if(plan?.code==='unalignable-device-fields' && mode==='overwrite')return saveAs();
        verify(plan);source=plan.sourceRevision;
        copy.review(plan.globalRegex);
        preview.replaceChildren(permissionBadge(plan.permission==='listed'),
          info(plan.settingsChanged?'预设和全局正则将一并写入，也可一起回滚。':'仅写入此预设，覆盖时保留酒馆本机连接设置。'),report(read?.stripped || []),
          diff(read?.preset,preset,{native:true,downloads:[
            ()=>download(protectedCopy(core.importNativePreset(read.preset).preset,doc),ctx.guard),
            ()=>{ctx.guard();downloadNative(file,preset);},
          ]}));
        if(!plan.ready){preview.prepend(info('请逐条处理同名冲突，再重新预览。'));return;}
        const write=box.button('write','确认写入酒馆',async()=>{
          ctx.guard();
          if(!write.isConnected || target!==location || !sameValue(controls.options(),options) ||
            !sameValue(copy.choices(),payload.globalRegex))throw Error('chatPreset.stale');
          const result=await bridge.stSyncApplyNativePreset(location,payload,{revision:plan.revision});
          if(result?.code==='unalignable-device-fields' && mode==='overwrite')return saveAs();
          verify(result);
          const rollback=result.count?result.last.revision:matches() && binding.file===file?binding.rollback:null;
          preview.replaceChildren();
          const current=await bridge.stSyncReadPreset(location,file).catch(()=>null);
          if(!current?.ok || current.hash!==result.hash){
            box.notice(t('已写入，但未能核实磁盘内容。请重新读取，勿重复写入。'));
            return;
          }
          await remember({target:location,file,...compare.binding(doc,current.preset,options),rollback});
          box.notice(t('stSync.synced',{count:result.count}));
          await inspect(location.user);
        },true);
        preview.append(el('div','cp-dialog-foot',write));
      }
      await refresh();
      work.scrollIntoView({block:'nearest'});
    }
    path.oninput=reset;
    files.onchange=()=>{
      work.replaceChildren();environment.update();overwrite.disabled=!mayOverwrite();
    };
    filename.oninput=()=>work.replaceChildren();
    users.onchange=()=>{inspect(users.value).catch(error=>box.notice(t(error.message)));};
    desktop.append(row(label('酒馆目录',path),
      box.button('browse','选择目录',async()=>{
        const folder=await bridge.themePick();if(!folder)return;
        path.value=folder;await inspect('');
      }),box.button('connect','读取目录',()=>inspect(remembered.path===path.value?remembered.user:''))),operations);
  }
  const inventory=root.TAChatPresetAssets;
  function regexTrial(box,items){
    const runner=root.TARegexRunner.createRunner();
    const select=menu('asset-trial',items.map(a=>[a.key,(a.name || t('未命名脚本'))+' · '+a.key]));
    const sample=input('asset-sample','','textarea'),result=el('div','cp-diff');
    result.setAttribute('role','status');
    const active=()=>items[select.selectedIndex].script;
    let generation=0;
    function cancel(){
      generation++;runner.cancel();result.replaceChildren();
    }
    box.signal.addEventListener('abort',cancel,{once:true});
    sample.oninput=cancel;
    select.onchange=()=>{
      cancel();
      const script=active();
      // The example generator is a hint only. Bound its text heuristics too.
      sample.value=script.findRegex.length>4096?'':root.TARegexWorkshop.exampleForScript(script,t);
    };
    select.onchange();
    const run=action('run-asset','离线试跑',async()=>{
      cancel();
      const ticket=generation,{findRegex,replaceString}=active();
      result.append(info('正在试跑…'));
      try{
        const [out]=await runner.run(findRegex,[sample.value],replaceString);
        if(ticket!==generation)return;
        if(!out.ok)result.replaceChildren(info(out.error));
        else result.replaceChildren(info(out.miss?'未匹配':'替换结果'),raw('pre',out.replaced));
      }catch(error){
        if(ticket===generation)result.replaceChildren(info(error.message));
      }
    },true);
    const panel=el('section','cp-source stack',group(label('试跑规则',select),label('输入样例',sample)),
      row(run,action('stop-asset','取消试跑',cancel)),result);
    return {panel,cancel,select(key){select.value=key;select.onchange();}};
  }

  async function commitAssets(live,next,targets,reason){
    const chatPresetSnapshots=live===next.preset?[]:[root.TAChatPresetHistory.createSnapshot(live,t(reason))];
    const chatPresets=lib().chatPresets.map(p=>p===live?next.preset:p);
    // commitWorks creates pre-images for the affected workshop rows and
    // forwards both history families to one commitLibrary transaction.
    await root.TAHistory.commitWorks({...lib(),chatPresets,regexScripts:next.regexScripts},
      targets.map(item=>['regexScripts',item]),{reason:t(reason),historyRequired:true,chatPresetSnapshots});
  }

  // Keep only the last receipt in this window so dismissing a dialog during a
  // save cannot strand an extraction. Draft and library guards still apply.
  let extraction;
  async function undoAssets(record){
    if(record!==extraction || owner()!==record.identity)throw Error('chatPreset.stale');
    const {receipt}=record,current=find(lib().chatPresets,receipt.expected.id);
    const restored=inventory.undoExtraction(current,lib().regexScripts,receipt);
    const targets=[];
    for(const {before,after} of receipt.edits){
      if(before)targets.push(after);
      else if(root.TALibraryActions.plan(lib(),'regexScripts',after.id,false).refs.length)
        throw Error('chatPreset.stale');
    }
    // New rows disappear. Version history is only meaningful for surviving
    // rows, and an insert-only undo also works in the legacy store.
    await commitAssets(current,restored,targets,'撤销本次提取');
    extraction=null;
    if(ui().state.route==='prompts')ui().renderStage();
  }
  function extractionResult(ctx){
    if(extraction && extraction.identity!==ctx.identity)extraction=null;
    const record=extraction;
    if(!record || !core.sameId(record.receipt.expected.id,ctx.doc.id))return null;
    const result=row(info('chatPreset.extracted',{count:record.receipt.edits.length}),
      action('undo-last-extract','撤销本次提取',()=>{ctx.guard();return undoAssets(record);}),
      action('dismiss-extract','关闭',()=>{if(extraction===record)extraction=null;result.remove();}));
    result.classList.add('cp-source');
    return result;
  }

  function assets(ctx,doc=ctx.doc){
    const {items,scripts}=inventory.inventory(doc.rawParams);
    const box=modal('扩展资产','assets',doc.name),list=el('div','cp-asset-list');
    const usable=items.filter(item=>item.script),rows=[];
    if(!items.length && !scripts.length){box.body.append(info('没有配套正则或内嵌脚本。'));return;}
    if(scripts.length)box.body.append(scriptSummary(scripts,false));
    const trial=usable.length?regexTrial(box,usable):null;
    const short=s=>s.length>320?s.slice(0,320).replace(/[\uD800-\uDBFF]$/,'')+'…':s;
    const summary=el('div','stack');
    const warning=()=>el('p','cp-double-warning',t('保留预设内原件并同步为酒馆全局正则时，同一规则会执行两次。'));
    const selected=()=>rows.filter(r=>r.control.checked).map(({item,policy,matches})=>{
      const target=policy?.selectedOptions[0]?.dataset.target;
      return {key:item.key,action:policy?.value ?? 'new',target:target==null?undefined:matches[Number(target)].id};
    });
    function update(){
      const choices=selected(),count=action=>choices.filter(c=>c.action===action).length;
      summary.replaceChildren(info('chatPreset.extractCounts',{add:count('new'),overwrite:count('overwrite'),skip:count('skip')}));
    }
    for(const item of items){
      const {key,path,index,script}=item;
      const card=el('article','cp-source stack'),heading=row(raw('code',path+(index<0?'':'['+index+']')),
        info('chatPreset.bytes',{bytes:item.bytes}));
      card.dataset.cpAsset=key;card.append(heading);list.append(card);
      if(!script){card.append(raw('strong',item.name),info(item.error));continue;}
      const title=raw('strong',item.name || t('未命名脚本'));
      if(ctx){
        const control=input('asset-select','','checkbox');control.dataset.asset=key;
        const matches=structuredClone(inventory.duplicates(script,lib().regexScripts));
        heading.prepend(el('label','check',control,title));
        let policy;
        if(matches.length){
          policy=menu('asset-policy',[['skip',t('跳过')],['new',t('另存新条')]]);
          matches.forEach((m,i)=>{
            const option=new Option(t('覆盖')+' · '+m.scriptName+' · '+m.id,'overwrite');
            option.dataset.target=String(i);option.dataset.noTranslate='';policy.add(option);
          });
          policy.onchange=update;
          card.append(label('工坊中有相同 ID 或相同查找和替换内容',policy));
        }
        rows.push({item,control,matches,policy});
        control.onchange=()=>{if(control.checked)trial.select(key);else trial.cancel();update();};
      }else heading.prepend(title);
      heading.append(badge(t(script.disabled?'已禁用':'已启用'),script.disabled?'soft':'ok'),
        raw('code','placement '+JSON.stringify(script.placement)));
      if(script.stId!=null)heading.append(raw('code','ID '+script.stId));
      if(Object.keys(script.stExtras ?? {}).length)heading.append(badge(t('含扩展字段'),'warn'));
      card.append(group(el('div','cp-diff',info('查找'),raw('pre',short(script.findRegex))),
        el('div','cp-diff',info('替换'),raw('pre',short(script.replaceString)))));
    }
    if(items.length)box.body.append(list);
    if(!trial)return;
    box.body.append(trial.panel);
    if(!ctx)return;
    const remove=check('remove-assets','提取后同时从本预设移除已提取项',false,update);
    update();
    const extract=box.button('extract','提取到正则工坊',async()=>{
      trial.cancel();
      const live=ctx.guard(),choices=selected();
      for(const {item,matches,control} of rows){
        if(control.checked && !sameValue(matches,inventory.duplicates(item.script,lib().regexScripts)))
          throw Error('chatPreset.stale');
      }
      const next=inventory.planExtraction(live,lib().regexScripts,choices,remove.querySelector('input').checked);
      const {receipt}=next;
      await commitAssets(live,next,receipt.edits.flatMap(e=>e.before?[e.before]:[]),'提取到正则工坊');
      const record=extraction={identity:ctx.identity,receipt};
      if(ui().state.route==='prompts')ui().renderStage();
      const undo=box.button('undo-extract','撤销本次提取',async()=>{await undoAssets(record);box.close();});
      box.body.replaceChildren(info('chatPreset.extracted',{count:receipt.edits.length}),summary,warning(),
        el('div','cp-dialog-foot',undo));
    },true);
    box.body.append(remove,summary,warning(),el('div','cp-dialog-foot',extract));
  }
  root.TAChatPresetTools={inspectScript,diagnosisReport,stitch,structure,revise,sync,configure,migrate,assets,extractionResult,reviewReferences,impact};
})(globalThis);
