(function(root){
  'use strict';
  const core=root.TAChatPresets,ops=root.TAChatPresetStitch,compare=root.TAChatPresetSync;
  const {el,raw,row,group,label,input,menu,info,badge,modal,pick,report,diff,t,ui,lib,has,toggle,prompt,scope,download,protectedCopy,exportControls,sameValue,roleText,scopeLabel,markerName}=
    root.TAChatPresetPanel.helpers;
  const titleOf=p=>ops.isMarker(p)?markerName(p):(p.name || String(p.identifier));
  const titleId=p=>titleOf(p)+' · '+p.identifier;
  const stepHead=(n,key)=>el('div','cp-step-head',raw('span',String(n),'cp-step-num'),el('span',null,t(key)));

  function stitch(ctx,initial){
    const {doc}=ctx,box=modal('积木缝合器','stitch',doc.name);
    if(!doc.prompt_order.length){box.body.append(info('请先添加作用域。'));return;}
    const sources=el('div','cp-sources stack'),query=input('filter','','search');
    const preview=el('section','stack'),chosen=new Set(),blocks=[];
    const amount=badge(t('chatPreset.chosen',{count:0}),'soft');
    const invalidate=()=>{preview.replaceChildren();amount.textContent=t('chatPreset.chosen',{count:chosen.size});};
    function include(source,type,select=false){
      const {blocks:items,markers,stripped}=source.prompt?{blocks:[source],markers:[],stripped:[]}:ops.extractSourceBlocks(source);
      const section=el('details','cp-source');
      const name=source.name || source.source || type;
      section.append(el('summary',null,t(type)+' · ',raw('strong',name),' · '+items.length));
      if(stripped.length)section.append(report(stripped));
      if(markers.length)section.append(info('chatPreset.markers',{count:markers.length}));
      for(const block of items){
        const control=input('source','','checkbox');control.dataset.cpSource=String(block.prompt.identifier);
        const item=el('label','check',control,raw('span',titleOf(block.prompt)));
        if(block.noSend)item.append(badge(t('不送模'),'danger'));
        if(block.locked)item.append(badge(t('已锁定'),'warn'));
        control.onchange=()=>{if(control.checked)chosen.add(block);else chosen.delete(block);invalidate();};
        if(select){control.checked=true;chosen.add(block);}
        section.append(item);blocks.push({item,section,match:(name+' '+titleId(block.prompt)).toLocaleLowerCase()});
      }
      section.open=select || !sources.childElementCount;sources.append(section);invalidate();
    }
    if(initial)include(initial,initial.prompt?'原生对话预设':'常用创作片段',true);
    for(const other of lib().chatPresets)if(!core.sameId(other.id,doc.id))include(other,'原生对话预设');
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
      const accept=box.button('apply-stitch','确认缝合',async()=>{
        await ctx.commit(ops.applyStitch(doc,plan),'积木缝合器');box.close();
      },true);
      preview.append(el('div','cp-dialog-foot',accept));
      preview.scrollIntoView({block:'nearest'});
    }
    box.body.append(
      stepHead(1,'挑选要拼入的规则'),
      info('可从多个来源选块，按勾选顺序插入。'),
      row(label('筛选提示块',query),external),sources,
      stepHead(2,'选择放入位置'),
      group(label('目标作用域',scopes),label('落位方式',placement),anchor,weights,label('冲突处理',policy)),
      el('div','cp-dialog-foot',amount,box.button('preview-stitch','预览差异',show,true)),
      preview);
    invalidate();
  }

  function connection(){
    let profileId='';
    const picker=root.TAProfilePicker.create({onChange:id=>{profileId=id;}});
    return {picker,options:signal=>({signal,profileId})};
  }
  function revise(ctx){
    const {doc}=ctx,box=modal('AI 局部改稿','revise',doc.name),model=connection(),choices=new Set();
    if(!doc.prompt_order.length){box.body.append(info('请先添加作用域。'));return;}
    const list=el('div','cp-sources'),instruction=input('instruction','','textarea'),preview=el('section','stack');
    instruction.rows=4;
    for(const p of doc.prompts){
      const id=p.identifier;
      const field=input('revise-id',id,'checkbox');
      field.onchange=()=>{if(field.checked)choices.add(id);else choices.delete(id);preview.replaceChildren();};
      const reasons=[ops.isMarker(p) && '系统占位块',has(doc.meta.lockedIdentifiers,id) && '已锁定',
        has(doc.meta.noSendIdentifiers,id) && '不送模'].filter(Boolean);
      field.disabled=!!reasons.length;
      list.append(el('label','check',field,raw('span',titleOf(p)),...reasons.map(key=>badge(t(key),key==='不送模'?'danger':key==='已锁定'?'warn':'soft'))));
    }
    instruction.oninput=()=>preview.replaceChildren();
    const send=box.button('request-revise','生成修改预览',async()=>{
      ctx.guard();preview.replaceChildren();
      const input=ops.sanitizeForModel(doc,{selectedIdentifiers:[...choices],instruction:instruction.value});
      box.notice(t('正在生成…'));
      const reply=await root.NIJANModel.runTask('chat-preset:revise',input,model.options(box.signal));
      ctx.guard();box.signal.throwIfAborted();
      const next=structuredClone(doc);
      for(const change of ops.validateResponse('chat-preset:revise',reply,input).changes){
        const p=prompt(next,change.identifier);
        preview.append(raw('strong',titleOf(p)),diff(p.content,change.content));p.content=change.content;
      }
      box.notice(t('预览差异'));
      preview.append(el('div','cp-dialog-foot',box.button('apply-revise','确认改稿',async()=>{
        await ctx.commit(next,'AI 局部改稿');box.close();
      },true)));
      preview.scrollIntoView({block:'nearest'});
    },true);
    box.body.append(
      stepHead(1,'勾选要改的规则'),
      info('只改勾选块。模型可见其余可送模块和当前顺序。'),
      list,
      stepHead(2,'写下修改方向'),
      label('修改要求',instruction),
      el('div','cp-dialog-foot',model.picker,send),
      preview);
  }
  function connector(){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 20 28');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d','M5 0V9Q5 16 12 16H18M14 12L18 16L14 20');svg.append(path);return svg;
  }
  function structure(ctx){
    const {doc}=ctx,box=modal('结构拆解','structure',doc.name+' · '+scopeLabel(scope(doc)?.character_id ?? '100001')),model=connection();
    if(!doc.prompt_order.length){box.body.append(info('请先添加作用域。'));return;}
    const analysis=ops.analyzePresetStructure(doc),nodes=[],segById=new Map();
    const details=el('section','cp-detail stack'),explanation=el('section');
    const labels={conditional:'条件触发',disabled:'当前作用域已禁用',omitted:'未编入当前序列'};
    const detailTitle=el('h3',null,t('提示块详情'));
    function inspect(node,item){
      for(const btn of nodes)btn.setAttribute('aria-pressed',String(node===btn));
      for(const [id,seg] of segById)seg.setAttribute('aria-pressed',String(core.sameId(id,item.identifier)));
      const p=prompt(doc,item.identifier);
      const badgeWrap=el('div','cp-actions');
      if(item.locked)badgeWrap.append(badge(t('已锁定'),'warn'));
      if(item.noSend)badgeWrap.append(badge(t('不送模'),'danger'));
      for(const r of item.reasons)badgeWrap.append(badge(t(labels[r]),'soft'));
      const tools=row();
      const flag=(key,current,title)=>box.button(key,title,async()=>{
        const next=structuredClone(doc);next.meta[key]=toggle(next.meta[key],p.identifier,!current);
        await ctx.commit(next,title);box.close();
        document.querySelector('[data-cp="structure"]')?.click();
        const active=[...document.querySelectorAll('dialog[open] [data-cp-node]')]
          .find(btn=>core.sameId(btn.dataset.cpNode,item.identifier));
        active?.click();active?.focus();
      });
      tools.append(flag('lockedIdentifiers',item.locked,item.locked?'解锁提示块':'锁定提示块'),
        flag('noSendIdentifiers',item.noSend,item.noSend?'允许送模':'不送模'),
        box.button('locate','定位到编辑器',()=>{ctx.guard();box.close();ctx.locate(item.identifier);},true));
      const meta=[roleText(item.role),item.index<0?'—':'#'+(item.index+1),
        item.position===1?'@D'+item.depth+' · '+item.order:'',item.triggers.join(' / ')].filter(Boolean).join(' · ');
      details.replaceChildren(...[detailTitle,raw('strong',titleOf(p)),badgeWrap.childElementCount?badgeWrap:null,
        info('chatPreset.sizeShare',{chars:item.chars,tokens:item.tokens,share:item.share}),
        raw('small',meta),raw('pre',p.content),tools].filter(Boolean));
      if(!item.marker){
        const targets=lib().chatPresets.filter(other=>!core.sameId(other.id,doc.id));
        if(targets.length){
          const to=menu('target',targets.map(other=>[other.id,other.name]));
          details.append(row(label('目标预设',to),box.button('send-block','缝合到另一份预设',()=>{
            ctx.guard();
            const block=ops.extractSourceBlocks(doc).blocks.find(b=>core.sameId(b.prompt.identifier,p.identifier));
            box.close();ctx.target(to.value,block);
          })));
        }
      }
    }
    function node(item){
      const meta=item.marker?t('酒馆自动填入'):[
        item.position===1?(item.depth===0?t('紧贴最新一句'):t('chatPreset.depthAgo',{depth:item.depth})):roleText(item.role),
        ...item.reasons.map(key=>t(labels[key])),item.triggers.join(', '),item.locked?t('已锁定'):'',
        item.noSend?t('不送模'):'',item.tokens+' Token · '+item.share+'%'].filter(Boolean).join(' · ');
      const display=item.marker?markerName({identifier:item.identifier,name:item.name}):item.name;
      const btn=el('button','cp-node',raw('strong',display),raw('small',meta));
      btn.type='button';btn.dataset.cpNode=String(item.identifier);btn.dataset.marker=String(item.marker);
      btn.onclick=()=>inspect(btn,item);
      btn.onkeydown=e=>{
        const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
        if(!step)return;
        e.preventDefault();const next=nodes[(nodes.indexOf(btn)+step+nodes.length)%nodes.length];
        next.focus();next.click();
      };
      nodes.push(btn);return btn;
    }
    // Interactive token-share flow bar across active custom blocks
    const palette=['#c2a2ff','#7ea8ff','#72e0bf','#f3ca7c','#f29ac9','#72d2ec'];
    const activeBlocks=[...analysis.leading,...analysis.lanes.flatMap(l=>l.blocks),...analysis.depth].filter(item=>item.tokens>0);
    const flowWrap=el('div','cp-flow-wrap',el('small',null,t('发给 AI 的占比一览（点击色块定位）')));
    const flowBar=el('div','cp-flow-bar');
    activeBlocks.forEach((item,i)=>{
      const seg=el('button','cp-flow-seg',item.name);
      seg.type='button';seg.style.flexGrow=String(Math.max(item.tokens,4));
      seg.style.setProperty('--cp-seg',item.noSend?'#e589a3':palette[i%palette.length]);
      seg.title=item.name+' · '+item.tokens+' Token ('+item.share+'%)';
      seg.onclick=()=>{
        const target=nodes.find(btn=>core.sameId(btn.dataset.cpNode,item.identifier));
        if(target){target.click();target.scrollIntoView({block:'nearest'});}
      };
      segById.set(item.identifier,seg);flowBar.append(seg);
    });
    flowWrap.append(flowBar);

    const main=el('section','cp-lanes',
      el('h3',null,t('主序列'),el('span','cp-lanes-sub',t('按从上到下的顺序发给 AI'))),
      ...analysis.leading.map(node));
    for(const lane of analysis.lanes)main.append(el('div','cp-lane',node(lane.marker),
      ...lane.blocks.map(item=>el('div','cp-connected',connector(),node(item)))));
    const depth=el('section','cp-lanes',
      el('h3',null,t('绝对深度'),el('span','cp-lanes-sub',t('固定插在最近几轮对话中'))));
    let last;
    for(const item of analysis.depth){
      if(last!==item.depth)depth.append(raw('strong','@D'+item.depth,'cp-depth'));
      last=item.depth;depth.append(el('div','cp-connected',connector(),node(item)));
    }
    const bypass=el('section','cp-lanes',
      el('h3',null,t('旁路块'),el('span','cp-lanes-sub',t('暂未启用或未编入当前顺序'))),
      ...analysis.bypass.map(node));
    const explain=box.button('explain','AI 分组解说',async()=>{
      ctx.guard();box.notice(t('正在生成…'));
      const context=ops.sanitizeForModel(doc);
      const reply=await root.NIJANModel.runTask('chat-preset:explain',context,model.options(box.signal));
      ctx.guard();box.signal.throwIfAborted();box.notice(t('AI 分组解说'));
      explanation.replaceChildren(raw('pre',reply.explanation));explanation.scrollIntoView({block:'nearest'});
    });
    box.body.append(...[
      info('本地拆解不调用模型。使用方向键切换节点。'),
      activeBlocks.length?flowWrap:null,
      el('div','cp-structure-split',el('div','cp-channels',main,depth,bypass),details),
      info('解说只发送可送模块和当前顺序。'),
      el('div','cp-dialog-foot',model.picker,explain),
      explanation].filter(Boolean));
    if(analysis.missing.length)main.append(info('请核对以下未匹配或保留字段'),raw('small',analysis.missing.join(', ')));
    (nodes.find(n=>n.dataset.marker==='false') ?? nodes[0])?.click();
  }

  const errors={
    'invalid-profile':'themeST.invalidProfile','unknown-user':'themeST.unknownUser',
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
    // For already validated, unfiltered documents, extensions is one atomic
    // field. Preserve exact three-way equality without serializing its payload
    // into the preview. Any privacy projection needs the original text.
    const sources=[local,disk,base];
    if(policy?.stripScripts || sources.some(doc=>doc?.meta.noSendIdentifiers.length) ||
        !sources.some(doc=>doc && Object.hasOwn(doc.rawParams,'extensions')))
      return compare.plan(local,disk,base,policy);
    const values=[];
    const compact=sources.map(doc=>{
      if(!doc || !Object.hasOwn(doc.rawParams,'extensions'))return doc;
      const value=doc.rawParams.extensions;
      let index=values.findIndex(item=>sameValue(item,value));
      if(index<0)index=values.push(value)-1;
      return {...doc,rawParams:{...doc.rawParams,extensions:index}};
    });
    const preview=compare.plan(...compact,policy);
    const change=preview.changes.find(c=>c.key==='rawParams/extensions');
    if(change)Object.assign(change,{local:local.rawParams.extensions,disk:disk.rawParams.extensions,base:base?.rawParams.extensions});
    // The core re-plans against full documents before applying any selection.
    return {...preview,local,disk,base};
  }
  async function sync(ctx){
    const {doc,identity}=ctx,db=root.TALibraryDB,bridge=root.nijanDesktop;
    let binding=db.database()?await db.readChatPresetSync(doc.id):null;
    ctx.guard();
    const box=modal('比对与同步','sync',doc.name),work=el('section','stack'),desktop=el('section','stack');
    async function remember(value){
      if(!db.database() || db.identity()!==identity)return;
      try{
        if(value)await db.saveChatPresetSync(doc.id,value);
        else await db.clearChatPresetSync(doc.id);
        binding=value;
      }catch{ui().toast(t('未能保存本机同步基线，请重新读取文件。'),{kind:'warning'});}
    }
    function differences(disk,base,stripped,verify,prior){
      ctx.guard();
      const preview=comparison(doc,disk,base,prior ?? undefined),choices=Object.create(null);
      const changes=el('div','stack'),summary=info('chatPreset.changes',{count:preview.changes.length});
      work.replaceChildren(report(stripped),summary,changes);
      const labels={rawParams:'采样与上下文',prompts:'提示块',prompt_order:'作用域顺序'};
      const sides={local:'本地变更',disk:'磁盘变更',conflict:'两侧冲突'};
      const downloads=[doc,disk,base].map(source=>source && (()=>download(protectedCopy(source,doc),ctx.guard)));
      for(const [section,title] of Object.entries(labels)){
        const rows=preview.changes.filter(c=>c.section===section);
        if(!rows.length)continue;
        changes.append(el('h3',null,t(title)));
        for(const change of rows){
          const {key,id,kind,locked,protection}=change;
          const selected=protection?'':locked?'local':kind==='conflict'?'':kind;
          const options=[['',t('请选择')],['local',t('保留本地')]];
          if(compare.canUseDisk(change))options.push(['disk',t('采用磁盘')]);
          const choice=menu('choice',options,selected);
          choice.dataset.cpChange=key;choice.disabled=locked && !protection;
          if(selected)choices[key]=selected;
          choice.onchange=()=>{choices[key]=choice.value;};
          const detail=el('details','cp-version',el('summary',null,
            badge(t(sides[kind]),kind==='conflict'?'danger':kind==='disk'?'warn':'ok'),' ',raw('strong',id)),
            diff(change.local,change.disk,{extensions:key==='rawParams/extensions',base:change.base,downloads}));
          if(protection)changes.append(info(protection==='anchor'?'私密块原位置已失效，请保留本地或重新定位后比对。':
            protection==='relocated'?'私密块已重新定位。请核对新位置和磁盘变更，再选择保留哪个版本。':
            protection==='omitted'?'采用磁盘可能丢失本地导出时排除的字段，请确认保留哪个版本。':
            protection==='visibility'?'不送模标记发生变化，请确认要保留的版本。':'磁盘与私密块标识冲突，请核对正文和顺序。'));
          changes.append(row(detail,choice,locked?badge(t('已锁定'),'warn'):null));
        }
      }
      function merged(){ctx.guard();return compare.merge(preview,choices);}
      work.append(el('div','cp-dialog-foot',box.button('merge-export','导出合并结果',()=>download(merged(),ctx.guard)),
        box.button('merge','合并到本地',async()=>{
          const next=merged();
          const binding=verify && await verify(next);
          ctx.guard();box.signal.throwIfAborted();
          if(!sameValue(doc,next))await ctx.commit(next,'比对与同步');
          if(binding)await remember(binding);
          box.close();
        },true)));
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
    box.body.append(desktop,offline,work);
    if(!bridge?.stSyncReadPreset)return;
    const remembered=binding?.target || root.TAThemeSTPanel?.remembered?.() || {};
    const path=input('path',remembered.path || ''),users=menu('user',[]),files=menu('file',[]);
    const filename=input('filename',ui().safeName(doc.name)+'.json');
    const operations=el('div','stack');
    let target;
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
      files.replaceChildren(...result.presets.map(name=>new Option(name,name)));
      if(matches() && result.presets.includes(binding.file))files.value=binding.file;
      const create=box.button('plan-create','另存到酒馆',()=>planWrite('create'));
      operations.append(row(label('themeST.profile',users),label('新文件名',filename),create));
      if(result.presets.length){
        operations.append(row(label('酒馆预设文件',files),box.button('pull','读取并比对',async()=>{
          const file=files.value,read=checked(await bridge.stSyncReadPreset(target,file));
          const disk=core.importNativePreset(read.preset,{id:doc.id}).preset;
          const prior=matches() && file===binding.file?binding:null;
          differences(disk,prior?.base ?? null,read.stripped,async next=>{
            const current=checked(await bridge.stSyncReadPreset(target,file));
            if(current.revision!==read.revision)throw Error(errors['profile-changed']);
            return {target,file,...compare.binding(next,read.preset,prior ?? {}),rollback:prior?.rollback ?? null};
          },prior);
        }),box.button('plan-overwrite','预览覆盖',()=>planWrite('overwrite'))));
      }
      if(matches() && binding.rollback && binding.rollback===result.last?.revision){
        operations.append(box.button('rollback','回滚上次写入',()=>{
          work.replaceChildren(raw('strong',binding.file),info('回滚会恢复本次写入前的磁盘文件。'),
            el('div','cp-dialog-foot',box.button('confirm-rollback','确认回滚',async()=>{
              ctx.guard();checked(await bridge.stSyncRollback(target,{revision:binding.rollback}));
              await remember(null);box.close();ui().toast(t('恢复完成。'));
            },true)));
        }));
      }
    }
    async function planWrite(mode){
      ctx.guard();work.replaceChildren();
      const location=target,file=mode==='create'?filename.value.trim():files.value;
      const preview=el('div','stack');
      const controls=exportControls(doc,()=>preview.replaceChildren(box.button('replan','重新预览写入',refresh,true)));
      work.append(raw('strong',location.user+' / OpenAI Settings / '+file),controls.panel,preview);
      async function refresh(){
        ctx.guard();
        const options=controls.options(),preset=core.exportNativePreset(doc,options);
        const read=mode==='overwrite'?checked(await bridge.stSyncReadPreset(location,file)):null;
        const payload={presetFile:file,mode,preset,...(read && {expectedHash:read.hash,readRevision:read.revision})};
        const plan=checked(await bridge.stSyncPlanNativePreset(location,payload));
        box.signal.throwIfAborted();
        preview.replaceChildren(info('仅写入此预设，覆盖时保留酒馆本机连接设置。'),report(read?.stripped || []),
          diff(read?.preset,preset,{native:true,downloads:[
            ()=>download(protectedCopy(core.importNativePreset(read.preset).preset,doc),ctx.guard),
            ()=>{ctx.guard();ui().downloadJson(file,preset);},
          ]}),el('div','cp-dialog-foot',box.button('write','确认写入酒馆',async()=>{
            ctx.guard();
            if(!preview.isConnected || target!==location || !sameValue(controls.options(),options))throw Error('chatPreset.stale');
            const result=checked(await bridge.stSyncApplyNativePreset(location,payload,{revision:plan.revision}));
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
          },true)));
      }
      await refresh();
    }
    path.oninput=reset;
    files.onchange=filename.oninput=()=>work.replaceChildren();
    users.onchange=()=>{inspect(users.value).catch(error=>box.notice(t(error.message)));};
    desktop.className='cp-source stack';
    desktop.append(el('h3',null,t('酒馆安全同步')),row(label('酒馆目录',path),
      box.button('browse','选择目录',async()=>{
        const folder=await bridge.themePick();if(!folder)return;
        path.value=folder;await inspect('');
      }),box.button('connect','读取目录',()=>inspect(remembered.path===path.value?remembered.user:''))),operations);
  }
  root.TAChatPresetTools={stitch,structure,revise,sync};
})(globalThis);
