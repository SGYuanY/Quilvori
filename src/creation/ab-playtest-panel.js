/* Temporary, editor-local comparison. Only an explicit run sends either prompt. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,core=()=>root.TAAbPlaytest,t=(key,vars)=>ui().t(key,vars);
  const mounted=new WeakMap();
  const sides=['a','b'],sideName=key=>t(key==='a'?'A · 基线稿':'B · 当前稿');
  const signed=n=>n>0?'+'+n:String(n);
  const element=(tag,text,cls)=>{
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  function button(key,caption,click,cls='btn btn-small'){
    const el=element('button',t(caption),cls);
    el.type='button';el.dataset[key]='';el.onclick=click;
    return el;
  }
  function label(caption,control){
    const el=element('label',null,'field');
    el.append(element('span',t(caption),'field-label'),control);
    return el;
  }

  // One controller per side: NIJANModel uses the signal as the stream's identity.
  // A generation can end before an old provider resolves its pending request.
  function createRunner(){
    let generation=0,active;
    function ready(profileId){
      const api=root.NIJANModel,status=api?.credentialStatus?.();
      return !!api?.chat && !status?.locked && !status?.opening && !!api.configured?.(profileId);
    }
    function stop(){
      generation++;
      if(!active)return;
      const {controllers,progress}=active;active=null;
      root.removeEventListener('nijan-task',progress);
      for(const controller of controllers)controller.abort();
    }
    async function run(comparison,write,isMounted,profileId){
      stop();
      if(!ready(profileId))return {state:'unavailable'};
      const ticket=generation,api=root.NIJANModel;
      const controllers=sides.map(()=>new AbortController());
      const current=()=>generation===ticket && isMounted();
      function progress({detail}){
        if(!current() || !detail?.output)return;
        const i=controllers.findIndex(c=>api.recordFor(c.signal)===detail);
        if(i!==-1)write(sides[i],detail.output);
      }
      active={controllers,progress};
      root.addEventListener('nijan-task',progress);
      try{
        const results=await Promise.allSettled(sides.map(async(key,i)=>{
          const signal=controllers[i].signal;
          if(!current())return;
          const {text,record}=await api.chat(comparison[key].modelMessages,{signal,profileId,sampling:comparison[key].sampling,
            label:t('A/B 试聊对比')+' · '+sideName(key),scopeSummary:t('playtest.scope')});
          if(current())write(key,text,record);
          return text;
        }));
        if(!current())return {state:'cancelled'};
        const errors=[];
        for(const [i,result] of results.entries())if(result.status==='rejected'){
          // Only display the transport's redacted message, never an arbitrary thrown object.
          errors.push(sideName(sides[i])+' · '+(api.recordFor(controllers[i].signal)?.error || t('本次试聊未完成。')));
        }
        return errors.length ? {state:'failed',errors} : {state:'complete',a:results[0].value,b:results[1].value};
      }finally{
        root.removeEventListener('nijan-task',progress);
        if(generation===ticket)active=null;
      }
    }
    return {ready,stop,run};
  }

  function highlight(host,diff,key){
    host.replaceChildren();
    if(!diff.changed){host.textContent=diff.prefix;return;}
    const mark=element('mark',key==='a'?diff.removed:diff.added);
    mark.dataset.abChange=key;
    host.append(diff.prefix,mark,diff.suffix);
  }
  function pair(host,draw){
    const grid=element('div',null,'ab-pair');
    for(const key of sides){
      const col=element('div');
      col.append(element('strong',sideName(key)));draw(col,key);
      grid.append(col);
    }
    host.append(grid);
  }
  function hitList(host,key,caption,rows,open=false){
    const box=element('details',null,'ab-list'),items=element('ul');
    box.dataset[key]='';box.open=open && !!rows.length;
    box.append(element('summary',t(caption)+' · '+rows.length),items);
    let index=0;
    const more=button('abMore','assembler.more',draw);
    function draw(){
      more.remove();
      const end=Math.min(index+24,rows.length);
      while(index<end){
        const hit=rows[index++],line=element('li');
        line.dataset.abEntry=String(hit.id);line.dataset.noTranslate='';
        line.append(element('b',hit.name));
        if(hit.keywords.length)line.append(element('small',hit.keywords.join(' · ')));
        if(hit.reason)line.append(element('small',t(hit.reason)));
        if(hit.verify.length)line.append(element('small',t('需在 SillyTavern 验证')+' · '+hit.verify.map(k=>t(k)).join(' · ')));
        items.append(line);
      }
      if(index<rows.length)box.append(more);
    }
    draw();host.append(box);
  }
  function paintUsage(host,record){
    const stats=record.usageStats || {};
    const lines=['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens']
      .filter(key=>Number.isFinite(stats[key])).map(key=>t('model.'+key,{count:stats[key]}));
    if(!lines.length)lines.push(t('未回报用量'));
    if(record.transportNote)lines.push(record.transportNote);
    host.textContent=lines.join(' · ');
  }
  const paramTitles={
    temperature:'温度',top_p:'Top P',top_k:'Top K',min_p:'Min P',
    presence_penalty:'存在惩罚',frequency_penalty:'频率惩罚',repetition_penalty:'重复惩罚',
    openai_max_context:'上下文长度',openai_max_tokens:'最大输出',seed:'随机种子',stream_openai:'流式输出',
  };
  function paintSampling(host,result){
    if(!result.samplingDiff.length)return;
    const hasDiff=result.samplingDiff.some(item=>item.changed);
    const hasSame=result.samplingDiff.some(item=>!item.changed);
    const table=element('table',null,'ab-sampling'),head=table.createTHead().insertRow();
    table.dataset.abSampling='';
    if(hasDiff && hasSame)table.classList.add('ab-diff-only');
    const bar=element('div',null,'ab-sampling-head');
    bar.append(element('strong',t('采样参数与协议生效差异')));
    if(hasDiff && hasSame){
      const toggle=element('button',t('显示全部参数'),'btn btn-small');
      toggle.type='button';toggle.dataset.abSamplingToggle='';
      toggle.onclick=()=>{
        const diffOnly=table.classList.toggle('ab-diff-only');
        toggle.textContent=t(diffOnly?'显示全部参数':'只看有差异的项');
      };
      bar.append(toggle);
    }
    head.append(element('th',t('采样参数')),...sides.map(key=>element('th',key.toUpperCase()+' · '+result[key].protocol)));
    const body=table.createTBody();
    for(const item of result.samplingDiff){
      const row=body.insertRow();
      if(item.changed)row.dataset.abChanged='';
      row.dataset.abParam=item.key;
      const name=element('th',null);name.scope='row';
      const labelKey=paramTitles[item.key];
      if(labelKey){
        name.append(element('span',t(labelKey)),element('small',item.key));
      }else name.textContent=item.key;
      row.append(name);
      for(const key of sides){
        const cell=row.insertCell(),param=item[key];
        if(!param){cell.textContent='—';continue;}
        cell.dataset.samplingStatus=param.status;
        const saved=JSON.stringify(param.savedValue);
        cell.append(element('span',saved.length>64?saved.slice(0,64)+'…':saved),
          element('small',t(param.reasonKey)+(param.wireValue==null?'':' · '+param.wireField+' = '+param.wireValue)));
      }
    }
    host.append(bar,table);
  }
  function paintComparison(host,result){
    const {a,b,lore,context,tokenDelta}=result;
    const delta=element('strong',t('ab.tokens',{a:a.totalTokens,b:b.totalTokens,delta:signed(tokenDelta)}),'ab-total');
    delta.dataset.abDelta=String(tokenDelta);host.replaceChildren(delta);
    for(const key of sides){
      const side=result[key];
      if(side.bareCardRules?.length)host.append(element('small',sideName(key)+' · '+t('assembler.bareRules')+
        ' · '+side.bareCardRules.map(field=>t('assembler.'+field)).join(' / ')));
      if(side.overLimit)host.append(element('small',sideName(key)+' · '+t('assembler.over',
        {n:side.totalTokens-side.contextWindow}),'assembler-warning'));
    }
    hitList(host,'abAdded','B 新增命中',lore.added,true);
    hitList(host,'abRemoved','B 取消命中',lore.removed,true);
    hitList(host,'abKept','两稿共有命中',lore.kept);
    hitList(host,'abSkippedA','A 跳过',lore.skippedA);
    hitList(host,'abSkippedB','B 跳过',lore.skippedB);
    const box=element('details',null,'ab-list');
    box.dataset.abContext='';box.append(element('summary',t(context.changed?'上下文差异':'两稿上下文一致')));
    pair(box,(col,key)=>{
      const pre=element('pre');
      pre.dataset.noTranslate='';pre.dataset.abMessages=key;
      highlight(pre,context,key);col.append(pre);
    });
    host.append(box);
    paintSampling(host,result);
  }
  const warnings={
    missing_block:'缺少状态块',unclosed_block:'状态块标签未闭合',multiple_blocks:'发现多个状态块，已取最后一个。',
    missing_field:'缺少字段',invalid_number:'数值格式无效',out_of_range:'数值超出范围',invalid_enum:'不在允许的选项中',
    step_exceeded:'超出单轮最大变化幅度',no_change:'本轮所有变量均无变化。',
    render_mismatch:'布局与显示正则不匹配，请检查多余行、字段顺序、半角冒号与固定范围。',ceiling_mismatch:'数值上限与状态栏规格不一致。',
  };
  function paintStatus(host,status){
    host.replaceChildren();
    if(!status){host.append(element('p',t('两稿均未识别到状态栏。'),'help'));return;}
    host.append(element('strong',t('状态栏对比')));
    const header=element('div',null,'ab-values');
    header.append(element('span'),...sides.map(key=>element('b',sideName(key))));
    host.append(header);
    for(const field of status.fields){
      const row=element('div',null,'ab-values');
      row.dataset.abField=field.key;row.dataset.noTranslate='';
      if(field.changed)row.dataset.abChanged='';
      row.append(element('b',field.key));
      for(const key of sides){
        const cell=element('div'),value=element('span',field[key] ?? '—');
        value.dataset.abValue=key;cell.append(value);
        const stage=key==='a'?field.stageA:field.stageB;
        if(stage)cell.append(element('small',stage));
        row.append(cell);
      }
      host.append(row);
    }
    pair(host,(col,key)=>{
      col.dataset.abWarnings=key;
      const diff=key==='a'?status.warnings.removed:status.warnings.added;
      const rows=status[key].warnings;
      if(!rows.length)col.append(element('small',t('状态块合规')));
      for(const issue of rows){
        const text=(issue.key?issue.key+' · ':'')+t(warnings[issue.code] || '警告');
        const changed=diff.includes(issue);
        const line=element('small',(changed?(key==='a'?'− ':'+ '):'')+text,issue.level==='info'?'help':'ab-warning');
        line.dataset.abWarning=issue.code;line.dataset.noTranslate='';col.append(line);
      }
    });
  }

  function mountEditorSplit(stage,{getCard,getBook,toolbar}){
    const grid=stage.querySelector('#char-body > .work, .board-layout');
    if(!grid || !toolbar)return;
    const isBook=grid.classList.contains('board-layout');
    // Renders for a checkbox or a batch operation replace the stage synchronously.
    // Keep just the open baseline and options for that work, never a running job.
    const owner=()=>isBook?getBook()?.id:getCard()?.id;
    const libraryId=()=>root.TALibraryDB?.identity?.() ?? root.TACreationRecords?.epoch();
    const library=libraryId();
    const identity=JSON.stringify([isBook,String(owner()),library]);
    const last=mounted.get(stage),restore=last?.identity===identity?last.snapshot():null;
    last?.dispose();
    const runner=createRunner(),lifetime=new AbortController(),listen={signal:lifetime.signal};
    const toggle=button('abToggle','A/B 试聊对比',()=>panel.hidden?open():close(),'btn');
    const panel=element('aside',null,'paper ab-panel');
    panel.id='ab-playtest-panel';panel.hidden=true;panel.dataset.abPanel='';panel.dataset.noTranslate='';
    panel.setAttribute('aria-label',t('A/B 试聊对比'));
    toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');
    toolbar.insertBefore(toggle,toolbar.querySelector(':scope > .qc-more-trigger'));
    grid.append(panel);
    let baseline=null,busy=false,compared=null,profileId=restore?.profileId ?? '';
    const choices=restore?.choices ?? {a:{},b:{}},frozen=restore?.frozen ?? {};
    const pickers=element('div',null,'ab-pair');
    const header=element('header'),title=element('h3',t('A/B 试聊对比'));
    const refresh=button('abRefresh','刷新 A 基线',capture),hide=button('abClose','收起',close);
    refresh.title=t('将当前稿设为新的 A 基线。');
    header.append(title,refresh,hide);
    const names=element('div',null,'ab-names'),prompt=element('textarea');
    prompt.dataset.abInput='';prompt.dataset.noTranslate='';prompt.dataset.nolen='';
    prompt.id='ab-player-message';prompt.rows=2;
    const controls=element('div',null,'ab-controls');
    function numeric(key,caption,max){
      const input=element('input');
      input.type='number';input.min='0';input.step='1';if(max!=null)input.max=String(max);
      input.dataset[key]='';input.required=true;controls.append(label(caption,input));
      return input;
    }
    const budget=numeric('abBudget','世界书预算（token）',Number.MAX_SAFE_INTEGER),depth=numeric('abDepth','扫描最近消息数',1000);
    const recursion=element('input'),recursive=element('label',null,'check');
    recursion.type='checkbox';recursion.dataset.abRecursion='';
    recursive.append(recursion,element('span',t('递归扫描')));controls.append(recursive);
    const actions=element('div',null,'ab-actions'),notice=element('p',null,'help');
    notice.dataset.abNotice='';notice.setAttribute('role','status');notice.setAttribute('aria-atomic','true');
    const local=button('abCompare','对比上下文与世界书命中',()=>compare(false),'btn btn-primary');
    const run=button('abRun','同句运行 A/B 回复',send,'btn');
    const stop=button('abStop','停止',cancel,'btn btn-danger');
    const connection=element('div',null,'ab-connection'),model=element('small');
    const settings=button('abSettings','playtest.settings',()=>ui().openSettings());
    const profile=root.TAProfilePicker.create({profileId,onChange:id=>{
      if(busy)return;
      profileId=id;connectionChanged();stale();
    }});
    connection.append(model,settings);actions.append(local,run,stop);
    const summary=element('section',null,'ab-summary'),responses=element('section'),status=element('section',null,'ab-status');
    const outputs={},usage={};
    pair(responses,(col,key)=>{
      const output=element('pre');
      output.dataset.abReply=key;output.dataset.noTranslate='';outputs[key]=output;col.append(output);
      usage[key]=element('small',null,'help');usage[key].dataset.abUsage=key;col.append(usage[key]);
    });
    status.dataset.abStatus='';responses.append(status);responses.hidden=true;
    panel.append(header,names,pickers,label('playtest.input',prompt),controls,profile,actions,
      element('p',t('本地对比不发送数据。运行回复会向当前模型发送两份上下文。'),'help'),connection,notice,responses,summary);

    function attached(){
      return panel.isConnected && !panel.hidden && !lifetime.signal.aborted && library===libraryId() &&
        root.TAStore.sameId(owner(),isBook?baseline?.bookId:baseline?.cardId);
    }
    function connectionChanged(){
      const ready=runner.ready(profileId);
      root.TAProfilePicker.refresh(profile,profileId,busy);
      model.textContent=ready ? (profileId ? '' : root.NIJANModel.load().model) : t('playtest.noModel');
      model.hidden=!model.textContent;
      model.dataset.noTranslate='';run.disabled=busy || !ready;settings.disabled=busy;
    }
    function setBusy(next){
      busy=next;stop.hidden=!next;
      for(const el of [prompt,depth,budget,recursion,local])el.disabled=next;
      refresh.disabled=next || !!frozen.a;
      for(const col of pickers.children){
        col.querySelector('button').disabled=next;
        for(const select of col.querySelectorAll('select'))select.disabled=next || !!frozen[col.dataset.abSide];
      }
      responses.setAttribute('aria-busy',String(next));connectionChanged();
    }
    function cancel(){
      runner.stop();setBusy(false);
      notice.textContent=t('已停止，原稿已保留。');
    }
    const selection=key=>({...choices[key],cardId:getCard()?.id ?? null,bookId:getBook()?.id ?? null,
      modelConfig:root.NIJANModel?.load(profileId),
      budget:budget.valueAsNumber,scanDepth:depth.valueAsNumber,recursion:recursion.checked,
      contextWindow:root.NIJANModel?.capabilities?.(profileId).manual || root.NIJANModel?.capabilities?.(profileId).context || 8192});
    const take=key=>core().captureSideSnapshot(ui().state.lib,selection(key),key==='a'?baseline:undefined);
    function currentSide(key){
      const snapshot=frozen[key];
      if(!snapshot)return take(key);
      // Keep frozen author data untouched. A newly selected connection can
      // use different wire names or override sampling in reasoning mode.
      const config=root.NIJANModel.load(profileId) ?? {};
      const support=root.TAChatPresetAssembly.resolveSamplingSupport(snapshot.chatPreset,config.protocol,config.providerId,config);
      return {...snapshot,protocol:support.protocol,sampling:support.wireSampling,samplingSupport:support.rows};
    }
    function paintPickers(){
      pickers.replaceChildren();
      for(const key of sides){
        const col=element('div'),snap=frozen[key];
        col.dataset.abSide=key;
        const toggle=button('abFreeze',snap?'解冻快照':'冻结快照',()=>{
          if(busy)return;
          try{
            if(frozen[key])delete frozen[key];
            else{
              if(!budget.reportValidity() || !depth.reportValidity())return;
              frozen[key]=take(key);
            }
            paintPickers();stale();
            pickers.querySelector('[data-ab-freeze="'+key+'"]').focus({preventScroll:true});
          }catch(error){notice.textContent=t(error.message);}
        });
        toggle.dataset.abFreeze=key;toggle.setAttribute('aria-pressed',String(!!snap));
        toggle.setAttribute('aria-label',sideName(key)+' · '+toggle.textContent);
        // A frozen side must keep showing its actual preset even after library edits.
        const source=snap?{chatPresets:[snap.chatPreset].filter(Boolean),promptPresets:[snap.preset].filter(Boolean)}:ui().state.lib;
        col.append(...root.TAContextAssemblerPanel.presetControls(source,snap ?? choices[key],'ab',
          changes=>{choices[key]=changes;stale();},!!snap),toggle);
        pickers.append(col);
      }
      refresh.disabled=busy || !!frozen.a;
    }
    function paintNames(){
      const line=(key,card,book)=>{
        const el=element('div');
        el.append(element('b',sideName(key)),element('span',[card?.name,book?.name].filter(Boolean).join(' · ') || t('未命名')));
        return el;
      };
      names.replaceChildren(line('a',baseline.card,baseline.book),
        frozen.b?line('b',frozen.b.card,frozen.b.book):line('b',getCard(),getBook()));
    }
    function capture(){
      try{
        const {cardId,bookId}=selection('a');
        baseline=core().captureBaseline(ui().state.lib,cardId,bookId);compared=null;
        responses.hidden=true;summary.replaceChildren();paintNames();
        notice.textContent=t('已拍下 A 基线。修改左侧稿件后即可对比。');
      }catch(error){notice.textContent=t(error.message);}
    }
    function open(saved){
      const defaults=getBook()?.stBookFields;
      budget.value=saved?.budget ?? defaults?.token_budget ?? 2048;
      depth.value=saved?.depth ?? defaults?.scan_depth ?? 2;
      recursion.checked=saved?.recursion ?? !!defaults?.recursive_scanning;
      prompt.value=saved?.input ?? '';
      grid.classList.add('ab-split');panel.hidden=false;toggle.setAttribute('aria-expanded','true');
      paintPickers();setBusy(false);
      if(saved){
        baseline=saved.baseline;paintNames();
        notice.textContent=t('请重新对比以查看最新改稿。');
      }else{
        capture();prompt.focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});
      }
    }
    function close(){
      runner.stop();busy=false;baseline=null;compared=null;
      for(const key of sides){delete frozen[key];choices[key]={};}
      grid.classList.remove('ab-split');panel.hidden=true;toggle.setAttribute('aria-expanded','false');
      toggle.focus({preventScroll:true});toggle.scrollIntoView({block:'nearest'});
    }
    function compare(forModel){
      if(busy || !attached())return;
      for(const input of [budget,depth])if(!input.reportValidity())return;
      if(forModel && !prompt.value.trim()){
        notice.textContent=t('请先填写玩家消息。');prompt.focus();return;
      }
      responses.hidden=true;summary.replaceChildren();notice.textContent='';compared=null;
      try{
        const result=core().compareSides(currentSide('a'),currentSide('b'),prompt.value);
        compared=result.b;
        paintNames();paintComparison(summary,result);return result;
      }catch(error){notice.textContent=t(error.message);}
    }
    async function send(){
      const result=compare(true);
      if(!result)return;
      setBusy(true);status.replaceChildren();responses.hidden=false;
      for(const key of sides)outputs[key].textContent=usage[key].textContent='';
      notice.textContent=t('playtest.running');
      const reply=await runner.run(result,(key,text,record)=>{
        outputs[key].textContent=text;
        if(record)paintUsage(usage[key],record);
      },attached,profileId);
      if(!attached() || reply.state==='cancelled' || compared!==result.b || !recheck())return;
      setBusy(false);
      if(reply.state==='unavailable'){responses.hidden=true;notice.textContent=t('playtest.noModel');return;}
      if(reply.state==='failed'){notice.textContent=reply.errors.join('\n');return;}
      const diff=core().compareTurns(result.a.statusInput,result.b.statusInput,reply.a,reply.b);
      for(const key of sides)highlight(outputs[key],diff.text,key);
      paintStatus(status,diff.status);
      notice.textContent=t('playtest.ready');
    }
    function stale(){
      compared=null;
      if(busy)cancel();
      paintNames();
      if(summary.childElementCount || !responses.hidden)notice.textContent=t('请重新对比以查看最新改稿。');
    }
    function recheck(){
      if(!compared)return false;
      try{
        if(frozen.b || core().currentInput(compared,ui().state.lib,selection('b'),prompt.value))return true;
      }catch{ /* Missing or replaced works also invalidate a running comparison. */ }
      stale();return false;
    }
    function edited({type,detail}){
      if(!compared || !attached())return;
      const book=type==='quilvori-world-edited',before=book?compared.bookId:compared.cardId;
      const after=book?getBook()?.id:getCard()?.id;
      if(detail!=null && ![before,after].some(id=>root.TAStore.sameId(id,detail)))return;
      recheck();
    }
    root.addEventListener('quilvori-world-edited',edited,listen);
    root.addEventListener('quilvori-card-edited',edited,listen);
    function invalidate(event){
      if(!attached())return;
      const input=event.target;
      if(panel.contains(input)){
        if([prompt,budget,depth,recursion].includes(input))stale();
        return;
      }else if(!input.matches('[data-field],[data-book-field],[data-greet],#attach-book,[data-toggle],.chip,.chip-input,[data-drop-greet],#add-greet,[data-depth-prompt],[data-depth-value],[data-depth-role]'))return;
      if(!compared || recheck())paintNames();
    }
    stage.addEventListener('input',invalidate,listen);
    stage.addEventListener('change',invalidate,listen);
    stage.addEventListener('click',event=>{
      if(event.target.matches('[data-toggle],.chip,[data-drop-greet],#add-greet'))invalidate(event);
      if(event.target.matches('[data-clear-depth-prompt]') && attached())recheck();
    },listen);
    stage.addEventListener('keydown',event=>{
      if(event.key==='Enter' && event.target.matches('.chip-input'))invalidate(event);
    },listen);
    root.addEventListener('quilvori-credential-status',connectionChanged,listen);
    root.addEventListener('pagehide',()=>{if(busy)cancel();},listen);
    const removed=new MutationObserver(()=>{if(!panel.isConnected || !toggle.isConnected)dispose();});
    for(const parent of [stage.parentNode,stage,grid,toolbar])if(parent)removed.observe(parent,{childList:true});
    function snapshot(){
      return !baseline || panel.hidden?null:{baseline,profileId,choices,frozen,input:prompt.value,budget:budget.value,depth:depth.value,recursion:recursion.checked};
    }
    function dispose(){
      if(lifetime.signal.aborted)return;
      runner.stop();removed.disconnect();lifetime.abort();
      panel.remove();toggle.remove();grid.classList.remove('ab-split');mounted.delete(stage);
    }
    mounted.set(stage,{identity,snapshot,dispose});
    if(restore)open(restore);
    return {dispose};
  }
  root.TAAbPlaytestPanel={mountEditorSplit,createRunner};
})(globalThis);
