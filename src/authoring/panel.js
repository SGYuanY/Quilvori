(function(root) {
  'use strict';
  const t=(key,vars)=>root.TAUI.t(key,vars);
  const limit='预览已达到长度或复杂度上限。';
  function element(tag,text) {
    const el=document.createElement(tag);
    if (text!==undefined) el.textContent=text;
    return el;
  }
  function authored(tag,text) {
    const el=element(tag,text);el.dataset.noTranslate='';return el;
  }
  function field(caption,control) {
    const label=element('label');label.className='field';
    label.append(element('span',t(caption)),control);return label;
  }
  function option(label,value,original=false) {
    const el=original?authored('option',label):element('option',label);
    el.value=String(value);return el;
  }
  function picker(rows,empty) {
    const select=element('select'), duplicates=root.TAWorkRelations.duplicateNames(rows);
    select.add(option(t(empty),''));
    for (const row of rows) select.add(option(root.TAWorkPage.itemLabel(row,duplicates),row.id,true));
    return select;
  }
  function issueList(issues) {
    const list=element('ul');list.className='macro-issues';
    for (const issue of issues) {
      const row=element('li');row.dataset.macroIssue=issue.code;row.dataset.severity=issue.severity;
      const message=issue.code==='limit'?t(limit):t('authoringMacro.'+issue.code,{
        name:issue.code==='unknown'?'{{'+issue.name+'}}':issue.name,token:issue.code==='unclosed'?'{{':'}}'});
      row.append(element('small',t('authoringMacro.location',issue)),authored('span',message));
      if (issue.suggestion) row.append(authored('span',t('authoringMacro.suggest',{name:'{{'+issue.suggestion+'}}'})));
      if (issue.snippet) row.append(authored('code',issue.snippet));
      list.append(row);
    }
    return list;
  }
  function mountOutput(host,plain,plainLabel) {
    const mode=element('select'), holder=element('div'), warning=element('small',t(limit));
    warning.className='help';warning.hidden=true;
    mode.dataset.authoringMode='';
    mode.append(option(t(plainLabel),'text'),option(t('状态栏渲染预览'),'status'));
    host.append(field('预览方式',mode),warning,holder);
    let text=null;
    function paint() {
      const show=mode.value==='status' && text!==null;
      plain.hidden=show;
      warning.hidden=!show || text.length<=root.TAStatusPreview.inputLimit;
      if (!show) { holder.replaceChildren();return; }
      const doc=root.TAStatusPreview.srcdoc(text);
      let frame=holder.firstElementChild;
      if (frame?.srcdoc===doc) return;
      if (!frame) {
        frame=authored('iframe');frame.className='status-preview-frame';
        frame.setAttribute('sandbox','');frame.setAttribute('referrerpolicy','no-referrer');
        frame.title=t('状态栏渲染预览');
      }
      frame.srcdoc=doc;
      if (!frame.parentNode) holder.append(frame);
    }
    mode.onchange=paint;
    return {set(value) { text=value;paint(); }};
  }
  function compatible(script) {
    if (!script || typeof script.findRegex!=='string' || !script.findRegex ||
      (script.replaceString!=null && typeof script.replaceString!=='string')) return false;
    const places=script.placement ?? [2];
    return !script.disabled && (!script.promptOnly || script.markdownOnly) &&
      (Array.isArray(places)?places:[places]).some(place=>Number(place)===2) &&
      !(Number(script.minDepth)>0) && Number(script.substituteRegex ?? 0)===0 && !script.trimStrings?.length;
  }
  function greetingScripts(lib,card) {
    const scoped=card?.stMetadata?.extensions?.regex_scripts;
    const active=[...lib.regexScripts,...(Array.isArray(scoped)?scoped:[])].filter(compatible);
    // Tavern transforms message text before it runs the display-only scripts.
    return [...active.filter(row=>!row.markdownOnly),...active.filter(row=>row.markdownOnly)];
  }
  function mountEditor(host,{lib,card,book,entry}) {
    const fold=element('details'), controls=element('div'), readout=element('div'), status=element('small');
    const outputHost=element('div'), plain=authored('pre'), greeting=element('select'), regex=element('input');
    const player=picker(lib.personas,'默认玩家名');player.dataset.authoringPersona='';
    fold.className='macro-preview';fold.dataset.authoringEditor=entry?'world':'card';
    fold.append(element('summary',t(entry?'宏检查与展开预览':'宏检查与酒馆预览')));
    controls.className='macro-preview-controls';
    let characterPick;
    if (entry) {
      const linked=lib.characters.filter(row=>root.TAStore.sameId(book.id,row.embeddedBookId ?? row.source?.embeddedBookId));
      characterPick=picker(linked,'默认角色名');characterPick.dataset.authoringCard='';
      if (linked.length) characterPick.value=String(linked[0].id);
      controls.append(field('角色卡',characterPick));
    } else {
      greeting.dataset.authoringGreeting='';controls.append(field('预览开场白',greeting));
    }
    controls.append(field('assembler.persona',player));
    if (!entry) {
      const label=element('label');label.className='check';
      regex.type='checkbox';regex.dataset.authoringRegex='';
      label.append(regex,element('span',t('套用已启用的兼容正则脚本')));controls.append(label);
    }
    readout.dataset.authoringDiagnostics='';readout.setAttribute('aria-live','polite');
    status.className='help';status.setAttribute('role','status');status.hidden=true;
    plain.className='snippet macro-expanded';plain.dataset.authoringText='';
    fold.append(controls,readout,status,outputHost,plain);host.replaceChildren(fold);
    const output=entry?null:mountOutput(outputHost,plain,'展开文本');
    const runner=entry?null:root.TARegexRunner.createRunner();
    let generation=0,timer,now;
    function invalidate() { generation++;clearTimeout(timer);runner?.cancel(); }
    const active=id=>id===generation && fold.open && fold.isConnected;
    function notice(message) { status.textContent=message;status.hidden=!message; }
    function show(text) { plain.textContent=text;output?.set(text); }
    function refresh() {
      invalidate();
      if (!fold.open || !fold.isConnected) return;
      if (!entry && greeting.length!==(card.alternate_greetings?.length ?? 0)+1) {
        const index=greeting.selectedIndex;
        greeting.replaceChildren(option(t('assembler.greeting'),0));
        (card.alternate_greetings || []).forEach((_,i)=>greeting.add(option(t('assembler.alternate',{n:i+1}),i+1)));
        greeting.selectedIndex=Math.max(0,Math.min(index,greeting.length-1));
      }
      const selected=entry?root.TAStore.byId(lib.characters,characterPick.value):card;
      const persona=root.TAStore.byId(lib.personas,player.value);
      const source=entry?entry.content ?? '':root.TAContextAssembler.greeting(card,greeting.selectedIndex);
      const issues=root.TAMacros.lint(source);
      readout.replaceChildren(issues.length?issueList(issues):element('small',t('未发现宏问题。')));
      const examples=selected?.mes_example || '';
      const expanded=root.TAMacros.expand(source,{fields:{
        char:selected?.name || 'Character',user:persona?.name || 'User',persona:persona?.description || '',
        description:selected?.description || '',personality:selected?.personality || '',scenario:selected?.scenario || '',
        mesExamples:examples.split(/<START>/i).filter(s=>s.trim()).map(s=>'<START>\n'+s.trim()+'\n').join(''),
        mesExamplesRaw:examples,
      },seed:JSON.stringify([selected?.id,entry?.id,greeting.selectedIndex]),now,locale:root.TAI18n.prefs.lang,
      timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone});
      const scripts=regex.checked?greetingScripts(lib,card):[];
      if (!scripts.length) { notice(expanded.limited?t(limit):'');show(expanded.text);return; }
      output.set(null);plain.textContent=expanded.text;notice(t('正在试跑正则…'));
      const id=generation;
      timer=setTimeout(async()=>{
        if (!active(id)) return;
        const removed=new MutationObserver(()=>{if (!fold.isConnected) invalidate();});
        removed.observe(host.closest('#stage') || document.body,{childList:true,subtree:true});
        let result=expanded.text, bounded=expanded.limited;
        try {
          for (const script of scripts) {
            const replace=String(script.replaceString ?? '').replace(/\{\{match\}\}/gi,()=>'$&');
            const [trial]=await runner.run(script.findRegex,[result],replace);
            if (!active(id)) return;
            if (!trial.ok) throw new Error(trial.error);
            bounded ||= trial.replaced.length>65536;
            result=trial.replaced.slice(0,65536);
          }
          show(result);notice(bounded?t(limit):'');
        } catch (error) { if (active(id)) { show(expanded.text);notice(t(error.message)); } }
        finally { removed.disconnect(); }
      },100);
    }
    fold.ontoggle=()=>{ if (fold.open) now=Date.now();refresh(); };
    for (const control of [greeting,player,characterPick,regex]) if (control) control.onchange=refresh;
    return {refresh};
  }
  function blockDiagnostics(host,blocks,labelFor) {
    const lint=root.TAMacros.createLinter(), groups=[];
    for (const block of blocks) {
      if (!block.included) continue;
      const issues=lint(block.text);
      if (issues.length) groups.push({block,issues});
    }
    host.hidden=!groups.length;
    const summary=host.querySelector('summary'), body=host.querySelector('div');
    summary.textContent=t('assembler.macroIssues',{n:groups.reduce((n,group)=>n+group.issues.length,0)});
    function draw() {
      body.replaceChildren();
      if (host.open) for (const {block,issues} of groups) body.append(authored('strong',labelFor(block)),issueList(issues));
    }
    host.ontoggle=draw;draw();
  }
  root.TAAuthoringPreview={mountEditor,mountOutput,blockDiagnostics};
})(globalThis);
