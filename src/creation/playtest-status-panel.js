/* Read the selected assistant replies, never rendered HTML or a partial stream.
   The conversation owns each edit. This panel keeps only a disposable draft. */
(function(root){
  'use strict';
  const foldedKey='quilvori-playtest-status-open.v1';
  const inferred=new WeakMap(), timelines=new WeakMap();
  let remembered;
  const problems={
    missing_block:'缺少状态块',unclosed_block:'状态块标签未闭合',multiple_blocks:'发现多个状态块，已取最后一个。',
    missing_field:'缺少字段',invalid_number:'数值格式无效',out_of_range:'数值超出范围',
    render_mismatch:'布局与显示正则不匹配，请检查多余行、字段顺序、半角冒号与固定范围。',ceiling_mismatch:'数值上限与状态栏规格不一致。',
    invalid_enum:'不在允许的选项中',step_exceeded:'超出单轮最大变化幅度',no_change:'本轮所有变量均无变化。',
  };
  const levels={warning:'警告',error:'错误',info:'提示'};
  function rememberFold(box){
    if(remembered===undefined){
      try{remembered=root.sessionStorage.getItem(foldedKey)!=='false';}catch{remembered=true;}
    }
    box.open=remembered;
    box.ontoggle=()=>{
      if(!box.isConnected || box.open===remembered)return;
      remembered=box.open;
      try{root.sessionStorage.setItem(foldedKey,String(remembered));}catch{ /* Keep the in-memory preference. */ }
    };
  }
  function infer(messages){
    // A broken later reply must not redefine the fields we are checking.
    for(const message of messages){
      if(message.role!=='assistant')continue;
      if(!inferred.has(message))inferred.set(message,root.TAStatusLive.inferSpecFromText(message.content));
      if(inferred.get(message))return inferred.get(message);
    }
    return null;
  }
  function inspect(card,messages){
    if(!root.TAStatusLive || !root.TAStatusLiveEditor)return {spec:null};
    const live=root.TAStatusLive,saved=root.TAStatusLiveEditor.savedSpec(card),cached=timelines.get(messages);
    if(cached && root.TAStore.sameValue(saved,cached.saved))return cached;
    const spec=saved || infer(messages);
    const result={saved,spec,keys:spec?live.fieldKeys(spec):[],turns:spec?live.analyzeTimeline(messages,spec):[]};
    timelines.set(messages,result);
    return result;
  }
  function replacement(session,index,spec,values){
    const original=session.messages[index];
    if(original?.role!=='assistant' || session.messages.findLastIndex(m=>m.role==='assistant')!==index)
      throw Error('playtest.stale');
    const content=root.TAStatusLive.applyStatusOverride(original.content,spec,values);
    const edited=root.TAPlaytest.editMessage(session,index,content);
    if(edited===session)return session;
    // editMessage normally cuts the transcript here. No later assistant turns
    // depend on this edit, so retain pending player messages and story choices.
    const messages=[...edited.messages,...session.messages.slice(index+1)];
    if(original.swipes){
      // Keep each candidate's own request evidence and only change the selected
      // candidate. Switching away and back must not restore its stale status.
      const swipes=original.swipes.map((s,i)=>i===original.swipeIndex?{...s,content}:s);
      messages[index]={...original,...edited.messages[index],swipes};
    }
    return {...edited,messages,storyChoices:session.storyChoices,turns:original.swipes?session.turns:edited.turns,
      lastInspection:undefined};
  }
  function initial(field,key,turns){
    const measured=turns.at(-1).values[key];
    if(measured!=null)return measured;
    for(let i=turns.length-2;i>=0;i--){
      const value=turns[i].values[key];
      if(value==null)continue;
      if(field.type==='meter' && (!Number.isFinite(value) || value<field.min || value>field.max))continue;
      if(field.type==='enum' && !field.options.includes(value))continue;
      return value;
    }
    return field.value;
  }
  function precision(value){
    return Number.isFinite(value)?Math.min(3,String(value).split('.')[1]?.length ?? 0):0;
  }
  function create({card,messages,busy,commit},{el,authored,action,details,field,opt,tr,t}){
    const {saved,spec,keys,turns}=inspect(card,messages);
    const box=details(tr('活状态栏调试器'));
    box.dataset.playtestStatus='';box.className='assembler-fold pt-status';
    box.dataset.source=saved?'card':spec?'inferred':'none';
    if(!spec){
      box.append(el('p',tr('检测到角色回复中的状态块后，这里会显示变量和变化。'),'help'));
      return box;
    }
    rememberFold(box);
    box.firstChild.append(el('small',tr(saved?'角色卡规格':'自动推断'),'pt-status-source'));
    if(!turns.length){
      box.append(el('p',t('noReply'),'help'));
      return box;
    }
    const latest=turns.at(-1),picker=el('select'),body=el('section',null,'pt-status-body');
    picker.dataset.statusTurn='';
    for(const snapshot of turns){
      const parts=[t('statusTurn',{n:snapshot.turn})];
      if(messages[snapshot.index].greeting)parts.push(tr('assembler.greeting'));
      if(snapshot===latest)parts.push(tr('最新回复'));
      opt(picker,snapshot.turn,parts.join(' · '));
    }
    picker.value=String(latest.turn);
    picker.disabled=turns.length===1;
    const overview=field(tr('逐轮变量变化'),picker);
    overview.classList.add('pt-status-pick');
    box.append(overview,body);

    function health(snapshot){
      const group=el('div',null,'pt-status-health');
      group.setAttribute('role','status');
      if(!snapshot.warnings.length){
        const good=el('small','✓ '+tr('状态块合规'));
        good.dataset.statusOk='';group.append(good);
      }
      for(const warning of snapshot.warnings){
        const item=el('small'),f=spec.fields[keys.indexOf(warning.key)];
        item.dataset.statusWarning=warning.code;item.dataset.level=warning.level;
        item.append(el('b',tr(levels[warning.level])),' · ');
        if(warning.label!=null)item.append(authored('strong',warning.label),' · ');
        item.append(tr(problems[warning.code]));
        if(f && warning.code==='step_exceeded')item.append(authored('span',' (±'+f.stepLimit+')'));
        if(f && warning.code==='out_of_range')item.append(authored('span',' ['+f.min+'…'+f.max+']'));
        group.append(item);
      }
      return group;
    }
    function reading(row,f,key,snapshot){
      const value=snapshot.values[key],stage=snapshot.stages[key];
      const line=el('div',null,'pt-status-line'),label=authored('strong',f.label),display=authored('span',value ?? '—');
      label.dataset.statusLabel='';display.dataset.statusValue='';
      line.append(label,display);row.append(line);
      if(f.type==='meter'){
        line.append(authored('small','['+f.min+'…'+f.max+']'));
        if(Number.isFinite(value)){
          const bar=authored('progress');
          bar.max=f.max-f.min;bar.value=value-f.min;
          bar.setAttribute('aria-label',f.label);bar.setAttribute('aria-valuetext',String(value));row.append(bar);
        }
      }
      if(stage){
        const badge=authored('span',stage.label);badge.dataset.statusStage='';line.append(badge);
        if(stage.guidance){
          const note=authored('small',stage.guidance);note.dataset.statusGuidance='';row.append(note);
        }
      }
      const change=snapshot.changes.find(item=>item.key===key);
      if(!change)return;
      const diff=el('div',null,'pt-status-diff');
      if(Number.isFinite(change.delta)){
        const delta=authored('strong',(change.delta>0?'+':'')+change.delta);
        delta.dataset.statusDelta=change.delta>0?'up':'down';diff.append(delta);
      }else{
        const text=authored('span',change.from+' → '+change.to);text.dataset.statusChange='';diff.append(text);
      }
      if(change.stageFrom!==change.stageTo){
        const jump=authored('span',(change.stageFrom ?? '—')+' → '+(change.stageTo ?? '—'));
        jump.dataset.statusTransition='';diff.append(jump);
      }
      row.append(diff);
    }
    function editor(row,f,key,refresh){
      const meter=f.type==='meter',enumeration=f.type==='enum';
      const input=authored(enumeration?'select':'input'),seed=initial(f,key,turns);
      const controls=el('div',null,'pt-status-controls');
      input.setAttribute('aria-label',tr('手动调值')+' · '+f.label);
      input.disabled=busy;
      let sync=()=>{};
      if(meter){
        const range=authored('input'),preview=authored('output'),caption=el('small',tr('调值后'),'pt-status-preview');
        const endpoints=(f.stages ?? []).flatMap(s=>[s.min,s.max]);
        const digits=Math.max(...[f.min,f.max,f.stepLimit,f.value,seed,...endpoints].map(precision));
        input.type='number';input.required=true;input.step='0.001';input.dataset.statusNumber='';
        range.type='range';range.disabled=busy;range.dataset.statusRange='';
        range.setAttribute('aria-label',f.label);
        range.min=input.min=String(f.min);range.max=input.max=String(f.max);
        preview.dataset.statusDraftStage='';
        caption.append(' ',preview);
        range.oninput=range.onchange=()=>{input.value=range.value;refresh();};
        sync=()=>{
          const value=input.valueAsNumber;
          range.step=['1','0.1','0.01','0.001'][Math.max(digits,precision(value))];
          range.value=String(Number.isFinite(value)?value:f.value);
          const stage=root.TAStatusLive.resolveStage(f,value);
          preview.textContent=stage?.label ?? '—';
          caption.hidden=!f.stages || !input.validity.valid || value===latest.values[key];
        };
        controls.append(range,input,caption);
      }else if(enumeration){
        input.dataset.statusEnum='';
        if(!f.options.includes(seed)){
          opt(input,seed,seed,true);input.options[0].disabled=true;
        }
        for(const option of f.options)opt(input,option,option,true);
        controls.append(input);
      }else{
        input.type='text';input.maxLength=root.TAStatusBuilder.limits.value;input.dataset.statusText='';
        controls.append(input);
      }
      input.oninput=input.onchange=refresh;
      row.append(controls);
      function reset(){input.value=meter && !Number.isFinite(seed)?'':String(seed);}
      reset();
      return {reset,read(values){
        sync();
        const valid=meter?input.validity.valid:enumeration?f.options.includes(input.value):input.value.length<=input.maxLength;
        input.setAttribute('aria-invalid',String(!valid));
        values[key]=meter?input.valueAsNumber:input.value;
        return valid;
      }};
    }
    function render(snapshot){
      const container=el('section',null,'pt-status-snapshot'),fields=el('div',null,'pt-status-fields');
      const current=snapshot===latest,editors=[],values=Object.create(null);
      container.append(health(snapshot));
      if(current && keys.some(key=>snapshot.values[key]==null))
        container.append(el('small',tr('缺失项已用上次有效值或初始值预填。'),'help'));
      if(!current)container.append(el('small',tr('历史轮次只读。切回最新回复即可调值。'),'help'));
      container.append(fields);
      for(const [i,f] of spec.fields.entries()){
        const row=el('article',null,'pt-status-field');
        row.dataset.statusField=i;
        reading(row,f,keys[i],snapshot);
        if(current)editors.push(editor(row,f,keys[i],refresh));
        fields.append(row);
      }
      if(!current)return container;
      const invalid=el('small',tr('请先修正标出的值。'),'pt-status-invalid');
      const apply=action('status-apply',tr('写入最新消息并续聊'),()=>{
        if(!apply.isConnected || busy || !refresh())return;
        commit((session,currentCard)=>{
          if(session?.messages!==messages || session.cardId!=null && !currentCard ||
              !root.TAStore.sameValue(saved,root.TAStatusLiveEditor.savedSpec(currentCard)))
            throw Error('playtest.stale');
          return replacement(session,latest.index,spec,values);
        });
      },'btn btn-primary btn-small');
      const reset=action('status-reset',tr('恢复为本轮实测值'),()=>{
        for(const item of editors)item.reset();
        refresh();
      });
      reset.disabled=busy;
      function refresh(){
        let valid=true;
        for(const item of editors)if(!item.read(values))valid=false;
        invalid.hidden=valid;apply.disabled=busy || !valid;return valid;
      }
      const actions=el('div',null,'pt-status-actions');
      actions.append(apply,reset);container.append(invalid,actions);refresh();
      return container;
    }
    // Keep the latest draft intact while inspecting earlier turns. A transcript
    // change remounts the panel and discards these controls and their handlers.
    const draft=render(latest);
    body.append(draft);
    picker.onchange=()=>{
      const selected=turns[picker.selectedIndex];
      if(selected)body.replaceChildren(selected===latest?draft:render(selected));
    };
    return box;
  }
  root.TAPlaytestStatusPanel={create};
})(globalThis);
