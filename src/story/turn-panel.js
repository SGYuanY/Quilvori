(function(root){
  'use strict';
  const sessions=new Map();
  const element=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;};
  const button=(label,action)=>{const el=element('button',label);el.type='button';el.className='btn btn-small';el.onclick=action;return el;};
  const t=(name,vars)=>root.TAUI.t('storyTurn.'+name,vars);
  const status=key=>t(key==='invalid'?'invalidRule':key);
  function reconcileBooks(books,reset) {
    if(reset){sessions.clear();return;}
    const keys=new Set((books || []).map(book=>String(book.id)));
    for(const key of sessions.keys())if(!keys.has(key))sessions.delete(key);
  }
  function sameScene(a,b){
    return a.speaker===b.speaker && a.messages.length===b.messages.length && a.messages.every((m,i)=>{
      const n=b.messages[i],first=m.extra?.quilvori_story_event,second=n.extra?.quilvori_story_event;
      return m.is_user===n.is_user && m.name===n.name && m.mes===n.mes &&
        first?.ruleId===second?.ruleId && first?.choice===second?.choice;
    });
  }
  function mount(host,{book,entry}){
    const ui=root.TAUI,store=root.TAStore,tools=root.TAStoryTurn,rules=root.TAStoryRules;
    const key=String(book.id),state=sessions.get(key) || {open:false};
    host.replaceChildren();
    const panel=element('details');panel.className='story-turn-panel';panel.open=state.open;
    const summary=element('summary',t('title')),body=element('div');body.className='stack';panel.append(summary,body);host.append(panel);
    panel.ontoggle=()=>{if(sessions.get(key)===state)state.open=panel.open;};
    function remember(){sessions.set(key,state);state.open=panel.open;}
    function render(){
      body.replaceChildren();
      const actions=element('div');actions.className='row';
      body.append(element('p',t('guide')),actions);
      function picker(label,compare){
        const input=element('input');input.type='file';input.accept='.json,application/json';input.hidden=true;
        input.dataset.storyTurnFile=compare?'compare':'original';
        const choose=button(label,()=>input.click());actions.append(choose,input);
        input.onchange=async()=>{
          const file=input.files?.[0];if(!file)return;
          choose.disabled=true;
          try{
            if(file.size>16*1024*1024)throw Error('storyTurn.large');
            let data;
            try{data=tools.read(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));}catch{throw Error('storyTurn.invalid');}
            if(!host.isConnected)return;
            if(compare){
              if(!state.before || !sameScene(state.before,data))throw Error('storyTurn.mismatch');
              state.after=data;
            }else{state.before=data;state.after=null;state.caseId=null;state.name='';}
            remember();render();
          }catch(error){ui.toast(ui.t(error.message),{kind:'error'});}
          finally{choose.disabled=false;input.value='';}
        };
      }
      picker(t('load'),false);
      if(!state.before)return;
      picker(t('compare'),true);
      actions.append(button(t('clear'),()=>{sessions.delete(key);state.before=state.after=null;state.caseId=null;render();}));
      const comparison=element('div');comparison.className='story-turn-comparison';body.append(comparison);
      function record(trace,title){
        const block=element('section');block.className='story-turn-record stack';
        const head=element('h4',title+' · '+trace.speaker+' · '+t('turn',{n:trace.turn}));
        const provenance=trace.origin==='reconstructed'?'reconstructed':trace.historyStatus==='changed'?'changed':'captured';
        block.append(head,element('small',[t(provenance),trace.model].filter(Boolean).join(' · ')));
        const quote=element('blockquote',trace.reply);quote.dataset.noTranslate='';quote.className='story-turn-quote';block.append(quote);
        const match=tools.matches(trace,book).get(entry);
        if(match){
          const outcome=element('p',[status(match.status),t(match.activation==='unverified'?'activationUnknown':match.activation),t(match.injection)].join(' · '));
          outcome.dataset.storyTurnOutcome='';block.append(outcome);
          if(match.reason==='budget')block.append(element('small',t('budget')));
          if(match.evidence){const evidence=element('small',match.evidence);evidence.dataset.noTranslate='';block.append(evidence);}
          if(match.legacyExcerpt){
            const excerpt=element('small',match.legacyExcerpt);excerpt.dataset.noTranslate='';
            block.append(element('small',t('legacyExcerpt')),excerpt);
          }
        }else block.append(element('p',t('unmatched')));
        comparison.append(block);
      }
      record(state.before,t('original'));
      if(state.after)record(state.after,t('revised'));
      const gate=rules.rule(entry);
      if(gate){
        const unique=book.entries.filter(e=>rules.rule(e)?.id===gate.id).length===1;
        const current=unique?rules.decision(gate,state.before.messages,state.before.speaker):{status:'invalid'};
        body.append(element('p',t('current')+' · '+status(rules.authoredEnabled(entry)?current.status:'disabled')+
          (current.turn?' · '+t('turn',{n:current.turn}):'')));
      }
      const transcript=element('details');transcript.append(element('summary',t('history')));
      transcript.ontoggle=()=>{
        if(!transcript.open || transcript.children.length>1)return;
        const text=element('div',state.before.messages.map(m=>m.name+' · '+m.mes).join('\n\n'));
        text.dataset.noTranslate='';text.className='story-turn-quote';transcript.append(text);
      };
      body.append(transcript);
      const trace=state.before,expected=tools.expectations(trace,book),dialogue=trace.messages.map(m=>m.mes).join('\n');
      if(!expected.length || !dialogue.trim()){body.append(element('small',t('cannotSave')));return;}
      const controls=element('div');controls.className='row';body.append(controls);
      if(state.caseId!=null && store.byId(ui.state.lib.dialogueTests,state.caseId)){
        controls.append(button(t('openCase'),()=>root.TADialogueTestPanel.openCase(book.id,state.caseId)));return;
      }
      const label=element('label',t('caseName')),name=element('input');name.type='text';
      name.value=state.name ?? '';if(!name.value)name.value=trace.speaker+' · '+t('turn',{n:trace.turn});
      name.oninput=()=>{state.name=name.value;};label.append(name);controls.append(label);
      const save=button(t('save'),async()=>{
        if(!name.value.trim()){name.focus();return;}
        save.disabled=true;
        try{
          if(ui.state.save!=='saved' && (!await ui.flush() || ui.state.save!=='saved'))throw Error('dialogue.saveFirst');
          if(!host.isConnected || state.before!==trace || sessions.get(key)!==state)return;
          const lib=ui.state.lib,live=store.byId(lib.worldBooks,book.id);
          if(!live || !store.sameValue(expected,tools.expectations(trace,live)))throw Error('资料库已变化，请重新打开。');
          const item={id:store.uid('case'),bookId:live.id,name:name.value.trim(),dialogue,expectations:expected,
            scanDepth:live.stBookFields?.scan_depth ?? 2,budget:live.stBookFields?.token_budget ?? 2048,
            recursion:!!live.stBookFields?.recursive_scanning,storyScene:tools.captureScene(trace)};
          await ui.commitLibrary({...lib,dialogueTests:[...lib.dialogueTests,item]},[],false);
          state.caseId=item.id;ui.toast(ui.t('dialogue.saved',{name:item.name}),{kind:'success'});if(host.isConnected)render();
        }catch(error){ui.toast(ui.t(error.message),{kind:'error'});}finally{save.disabled=false;}
      });save.dataset.storyTurnSave='';controls.append(save);
    }
    render();
  }
  root.TAStoryReplay={mount,reconcileBooks};
})(globalThis);
