/* The preview keeps its controls in memory, separately from manuscripts and AI drafts. */
(function(root) {
  'use strict';
  const drafts = new WeakMap();
  const tr = (key,vars) => root.TAUI.t(key,vars);
  const t = (key,vars) => tr('assembler.'+key,vars);
  const roles = {system:'persona.systemRole',user:'persona.userRole',assistant:'persona.assistantRole'};
  const physicalSlots = new Set(['before_char','after_char','before_em','after_em','before_an','after_an','at_depth']);
  function node(tag,text,cls) {
    const el=document.createElement(tag);
    if (text != null) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function authored(tag,text,cls) { const el=node(tag,text,cls); el.dataset.noTranslate=''; return el; }
  function field(title,control) {
    const label=node('label',null,'field');
    label.append(node('span',title,'field-label'),control);return label;
  }
  function button(title) { const el=node('button',title,'btn btn-small'); el.type='button';return el; }
  function option(text,value,original=false) {
    const el=original ? authored('option',text) : node('option',text);el.value=String(value);return el;
  }
  function picker(id,rows,value) {
    const select=node('select');select.dataset.assemblerPick=id;
    select.add(option(tr('不选用'),''));
    const duplicates=root.TAWorkRelations.duplicateNames(rows);
    for (const row of rows) select.add(option(root.TAWorkPage.itemLabel(row,duplicates),row.id,true));
    select.value=String(value ?? '');return select;
  }
  // Legacy option values remain the original IDs, including numeric zero.
  // Never infer a type by parsing a user-defined ID.
  function presetControls(lib,selection,prefix,change,disabled=false){
    const pick=node('select'),scope=node('select'),scopes=field(tr('执行作用域'),scope);
    pick.dataset[prefix+'Pick']='preset';scope.dataset[prefix+'Pick']='scope';
    pick.disabled=scope.disabled=disabled;
    pick.add(option(tr('不选用（裸连）'),''));
    const used=new Set((lib.promptPresets || []).map(row=>String(row.id)));
    const chosen=selection.presetKind ?? (selection.presetId==null?'none':'legacy');
    const choices=new Map();
    for(const [kind,title,rows] of [['native','原生对话预设',lib.chatPresets],['legacy','旧提示词块兼容',lib.promptPresets]]){
      if(!rows?.length)continue;
      const group=node('optgroup');group.label=tr(title);
      const duplicates=root.TAWorkRelations.duplicateNames(rows);
      for(const row of rows){
        let value=String(row.id);
        if(kind==='native')do{value='native:'+value;}while(used.has(value));
        used.add(value);
        const item=option(root.TAWorkPage.itemLabel(row,duplicates),value,true);
        item.dataset.presetKind=kind;item.dataset.presetId=String(row.id);
        item.disabled=kind==='native' && !row.prompt_order.length;
        item.selected=kind===chosen && root.TAStore.sameId(row.id,selection.presetId);
        group.append(item);choices.set(value,{kind,row});
      }
      pick.append(group);
    }
    // A saved playtest may outlive its preset or selected scope. Show the
    // broken reference until the author chooses another option explicitly.
    if(chosen!=='none' && !pick.selectedOptions[0]?.dataset.presetKind && selection.presetId!=null && selection.presetId!==''){
      let value='missing';
      while(used.has(value))value+=':';
      const missing=option(tr('playtest.missing'),value);
      missing.disabled=true;pick.add(missing);pick.value=value;
    }
    function update(id){
      const choice=choices.get(pick.value),doc=choice?.kind==='native'?choice.row:null;
      scopes.hidden=!doc;scope.replaceChildren();
      if(doc){
        for(const {character_id:key} of doc.prompt_order){
          const text=String(key)==='100001'?tr('全部角色通用')+' (100001)':tr('角色专属')+' · '+key;
          scope.add(option(text,key,true));
        }
        const current=id ?? doc.meta.activeScopeId ?? doc.prompt_order[0]?.character_id;
        scope.value=String(current);
        if(scope.selectedIndex<0){
          const missing=option(tr('chatPreset.scope'),'');
          missing.disabled=true;scope.add(missing);scope.value='';
        }
      }
    }
    function publish(){
      const choice=choices.get(pick.value),row=choice?.row;
      const scopeId=choice?.kind==='native'?row.prompt_order.find(s=>root.TAStore.sameId(s.character_id,scope.value))?.character_id:null;
      change({presetId:row?.id ?? null,presetKind:choice?.kind ?? 'none',scopeId:scopeId ?? null});
    }
    pick.onchange=()=>{update();publish();};scope.onchange=publish;
    update(selection.scopeId);
    return [field(t('preset'),pick),scopes];
  }
  function numeric(id,value,min,max) {
    const el=node('input');el.type='number';el.dataset.assemblerInput=id;
    el.value=String(value);el.min=String(min);el.step='1';if(max!=null)el.max=String(max);return el;
  }
  function fold(title,open=false) {
    const el=node('details',null,'assembler-fold');el.open=open;
    el.append(node('summary',title));return el;
  }
  function paged(host,rows,render) {
    let index=0;
    const more=button(t('more'));
    function next() {
      more.remove();
      const end=Math.min(rows.length,index+32);
      while (index<end) { host.append(render(rows[index],index));index++; }
      if (index<rows.length) host.append(more);
    }
    more.onclick=next;next();
  }
  function labelFor(block) { return block.labelKey ? tr(block.labelKey) : block.label; }
  function slotFor(block) {
    if(block.slot==='at_depth')return t('depthAt',{depth:block.depth});
    if(physicalSlots.has(block.slot))return tr(root.TAFormats.positionById(block.slot).label);
    return t(block.slot);
  }
  function linkedBook(lib,card) { return root.TAStore.byId(lib.worldBooks,card?.embeddedBookId ?? card?.source?.embeddedBookId); }
  function mount(host,lib,preferredCardId) {
    const core=root.TAContextAssembler, byId=root.TAStore.byId;
    const reportedWindow=()=>{
      const info=root.NIJANModel?.capabilities();
      return info?.manual || info?.context || 8192;
    };
    let draft=drafts.get(lib);
    if(!draft){
      const card=byId(lib.characters,preferredCardId);
      draft={cardId:card?.id,bookId:linkedBook(lib,card)?.id,manualBook:false,personaId:null,presetId:null,window:null,
        budget:null,scanDepth:null,recursion:null,tokenProfile:'balanced',dialogue:'',greetingIndex:0,fromGreeting:false,caseId:null};
      drafts.set(lib,draft);
    }
    const selectedCard=()=>byId(lib.characters,draft.cardId), selectedBook=()=>byId(lib.worldBooks,draft.bookId);
    const selectedCase=()=>byId(lib.dialogueTests,draft.caseId);
    const cardPick=picker('card',lib.characters,draft.cardId), bookPick=picker('book',lib.worldBooks,draft.bookId);
    const personaPick=picker('persona',lib.personas,draft.personaId);
    const bookField=node('div',null,'assembler-book-field'), follow=button(t('follow'));
    follow.dataset.assemblerFollow='';bookField.append(field(tr('世界书'),bookPick),follow);
    const works=node('div',null,'assembler-pickers');
    works.append(field(tr('角色卡'),cardPick),bookField,field(t('persona'),personaPick),
      ...presetControls(lib,draft,'assembler',changes=>{Object.assign(draft,changes);paint();}));
    const windowInput=numeric('window',draft.window ?? reportedWindow(),1), quick=node('select');
    quick.dataset.assemblerWindowPreset='';quick.setAttribute('aria-label',t('windowPresets'));
    quick.add(option(t('windowPresets'),''));
    for(const size of [4096,8192,16384,32768,128000]) quick.add(option(size,size));
    const windowField=node('div',null,'assembler-book-field');windowField.append(field(t('window'),windowInput),quick);
    const budget=numeric('budget',2048,0), scan=numeric('scanDepth',2,0,1000), recursive=node('input');
    recursive.type='checkbox';recursive.dataset.assemblerInput='recursion';
    const recurLabel=node('label',null,'check');recurLabel.append(recursive,node('span',tr('递归扫描')));
    const parameters=node('div',null,'assembler-pickers');
    const curve=node('select');curve.dataset.assemblerInput='tokenProfile';
    for(const id of Object.keys(root.TAContext.tokenProfiles)) curve.add(option(t('curve.'+id),id));
    curve.value=draft.tokenProfile;
    parameters.append(windowField,field(t('curve'),curve),field(tr('世界书预算（token）'),budget),field(tr('扫描最近消息数'),scan),recurLabel);
    const sample=authored('textarea');sample.dataset.assemblerDialogue='';sample.rows=4;sample.value=draft.dialogue;
    sample.setAttribute('aria-describedby','assembler-dialogue-help');
    const sampleHelp=node('small',t('sampleHelp'),'help');sampleHelp.id='assembler-dialogue-help';
    const greetings=node('select');greetings.dataset.assemblerGreeting='';greetings.setAttribute('aria-label',t('greeting'));
    const fill=button(t('fill'));fill.dataset.assemblerFill='';
    const cases=node('select');cases.dataset.assemblerCase='';cases.setAttribute('aria-label',t('savedCase'));
    const sampleActions=node('div',null,'row');sampleActions.append(greetings,fill,cases);
    function resetBookControls() {
      const book=selectedBook(),defaults=book?.stBookFields;
      budget.value=draft.budget ?? defaults?.token_budget ?? 2048;scan.value=draft.scanDepth ?? defaults?.scan_depth ?? 2;
      recursive.checked=draft.recursion ?? !!defaults?.recursive_scanning;
      follow.disabled=!draft.manualBook;
      const list=(lib.dialogueTests || []).filter(row=>root.TAStore.sameId(row.bookId,book?.id));
      cases.replaceChildren(option(t('savedCase'),''));
      for(const row of list)cases.add(option(row.name || String(row.id),row.id,true));
      cases.value=String(draft.caseId ?? '');cases.hidden=!list.length;
    }
    function resetGreetings() {
      const card=selectedCard();greetings.replaceChildren();
      const items=[card?.first_mes,...(card?.alternate_greetings || [])];
      items.forEach((text,i)=>{if(text?.trim())greetings.add(option(i?t('alternate',{n:i}):t('greeting'),i));});
      if([...greetings.options].some(row=>row.value===String(draft.greetingIndex)))greetings.value=String(draft.greetingIndex);
      greetings.hidden=greetings.options.length<2;fill.disabled=!greetings.options.length;
      draft.greetingIndex=Number(greetings.value);
    }
    resetBookControls();resetGreetings();
    const summary=node('section',null,'assembler-metrics');
    const totals=node('strong'),bar=node('div',null,'assembler-bar'),legend=node('ul',null,'assembler-legend');
    bar.setAttribute('aria-hidden','true');
    const warning=node('p',null,'assembler-warning'),positionNote=node('p',t('position9'),'help');
    const numbers=node('div',null,'row'),exact=node('span'),count=button(t('count')),cancel=button(tr('取消'));
    const countActions=node('div',null,'row'),countStatus=node('small',null,'help');
    count.dataset.assemblerCount='';cancel.dataset.assemblerCancel='';exact.dataset.assemblerExact='';
    exact.setAttribute('role','status');countStatus.setAttribute('role','status');
    numbers.append(totals,exact);countActions.append(count,cancel,countStatus);
    warning.setAttribute('role','status');summary.append(numbers,bar,legend,warning,positionNote,node('small',t('estimate'),'help'),countActions);
    const order=fold(t('order'),true),copy=button(t('copy'));copy.dataset.assemblerCopy='';
    const rules=node('p',null,'help'),skipped=fold(t('skippedPrompts')),skips=node('ul');
    rules.dataset.assemblerBare='';skipped.dataset.assemblerSkipped='';skipped.append(skips);
    const orderList=node('ol',null,'assembler-blocks');order.append(copy,orderList);
    const triggers=fold(t('triggers'),true),report=node('div',null,'assembler-report');triggers.append(report);
    const macroIssues=fold('');macroIssues.dataset.assemblerMacroIssues='';macroIssues.append(node('div'));
    host.replaceChildren(summary,works,rules,parameters,field(t('sample'),sample),sampleHelp,sampleActions,order,skipped,triggers,macroIssues);
    let result, frame, pendingCount;
    const fmt=new Intl.NumberFormat(root.TAI18n.prefs.lang), pct=new Intl.NumberFormat(root.TAI18n.prefs.lang,{style:'percent',maximumFractionDigits:1});
    const signed=new Intl.NumberFormat(root.TAI18n.prefs.lang,{signDisplay:'exceptZero'});
    function clearCount() {
      pendingCount?.abort();pendingCount=undefined;
      exact.textContent='';exact.hidden=true;
      countStatus.textContent='';
    }
    function countControls() {
      const available=root.NIJANModel?.tokenCountAvailability?.();
      const hasMessages=result.blocks.some(block=>block.included);
      count.disabled=!!pendingCount || !available?.ok || !hasMessages;
      cancel.hidden=!pendingCount;
      if(pendingCount)countStatus.textContent=t('counting');
      else if(!available?.ok)countStatus.textContent=available?.message || tr('精准测算需要 Gemini 或 Claude 原生协议。');
      else countStatus.textContent=t(hasMessages?'countHelp':'empty');
    }
    count.onclick=async()=>{
      if(frame!==undefined){cancelAnimationFrame(frame);frame=undefined;paint();}
      countControls();
      if(count.disabled)return;
      clearCount();
      const controller=new AbortController();
      pendingCount=controller;countControls();
      const measured=await root.NIJANModel.countTokens(core.toModelMessages(result),{signal:controller.signal,preserveOrder:true});
      if(controller!==pendingCount || !summary.isConnected || root.TAUI.state.lib!==lib)return;
      pendingCount=undefined;countControls();
      if(!measured.ok){countStatus.textContent=measured.message;return;}
      const tokens=measured.tokens;
      exact.textContent=t('exact',{exact:fmt.format(tokens),diff:signed.format(tokens-result.totalTokens)});
      exact.hidden=false;
      countStatus.textContent=t(tokens>result.contextWindow?'exactOver':'exactFits',{n:fmt.format(Math.abs(tokens-result.contextWindow))});
    };
    cancel.onclick=()=>{clearCount();countControls();countStatus.textContent=tr('已取消精准测算。');};
    function drawOrder() {
      orderList.replaceChildren();if(!order.open)return;
      if(!result.blocks.length){orderList.append(node('li',t('empty'),'help'));return;}
      paged(orderList,result.blocks,block=>{
        const li=node('li'),row=fold('');row.className='assembler-block';
        const head=row.querySelector('summary');head.append(authored('strong',labelFor(block)),
          node('small',[tr(roles[block.role]),slotFor(block),t('tokens',{n:fmt.format(block.tokens)})].join(' · ')));
        if(!block.included)head.append(node('small',tr(block.omittedReason)));
        for(const reason of new Set(block.uncertainties.map(item=>item.reason)))
          head.append(node('small',t('uncertain.'+reason),'help'));
        if(block.outletRefs.length) row.append(authored('small',t('references',{names:block.outletRefs.join(', ')})));
        row.ontoggle=()=>{if(row.open && !row.querySelector('pre'))row.append(authored('pre',block.text,'ctx-prose'));};
        li.append(row);return li;
      });
    }
    function drawReport() {
      report.replaceChildren();if(!triggers.open)return;
      const sim=result.simulation;
      report.append(node('p',t('budgetUsed',{used:fmt.format(sim.budgetUsed),limit:fmt.format(sim.limit)}),'help'));
      function group(title,rows,describe,open) {
        const details=fold(title+' · '+rows.length,open);details.className='assembler-group';
        const list=node('ul');details.append(list);
        function populate(){if(details.open && !list.childElementCount)paged(list,rows,describe);}
        details.ontoggle=populate;populate();report.append(details);
      }
      const entryLine=(hit,reason)=>{
        const item=node('li');item.append(authored('strong',hit.entry.comment || String(hit.entry.id)),authored('span',reason,'help'));return item;
      };
      group(t('selected'),sim.selected,hit=>{
        const notes=[];
        if(hit.activation)notes.push(hit.activation);
        if(hit.entry.constant)notes.push(tr('恒定'));
        if(hit.hits?.length)notes.push(tr('主关键词')+' · '+hit.hits.join(', '));
        if(hit.secondary?.length)notes.push(tr('次关键词')+' · '+hit.secondary.join(', '));
        if(hit.lines?.length)notes.push(tr('对话行')+' '+hit.lines.join(', '));
        if(hit.parents?.length)notes.push(tr('递归来源')+' · '+hit.parents.map(id=>byId(selectedBook()?.entries,id)?.comment || String(id)).join(', '));
        return entryLine(hit,notes.join(' · '));
      },true);
      group(tr('未注入'),sim.skipped,hit=>entryLine(hit,tr(hit.reason)),false);
      group(tr('需在 SillyTavern 验证'),sim.verifyInST,hit=>entryLine(hit,hit.reasons.map(reason=>tr(reason)).join(' · ')),true);
      if(result.outlets.length){
        const lookup=new Map(result.blocks.map((block,i)=>[block.id,(i+1)+' · '+labelFor(block)]));
        group(t('outlets'),result.outlets,outlet=>{
          const row=node('li');row.append(authored('strong',outlet.name),authored('small',outlet.entries.map(e=>e.label).join(' · ')),
            authored('span',outlet.references.length?t('usedBy',{names:outlet.references.map(id=>lookup.get(id)).join(', ')}):t('unused'),'help'));
          for(const reason of outlet.reasons)row.append(node('small',t('uncertain.'+reason),'help'));
          const body=fold(t('body'));body.append(authored('pre',outlet.text,'ctx-prose'));row.append(body);return row;
        },true);
      }
    }
    function paint() {
      clearCount();
      const persona=byId(lib.personas,draft.personaId),test=selectedCase();
      const native=draft.presetKind==='native';
      const chatPreset=native?byId(lib.chatPresets,draft.presetId):null;
      const preset=native?null:byId(lib.promptPresets,draft.presetId);
      const missing=draft.presetId!=null && !chatPreset && !preset?'playtest.missing':
        chatPreset && (!chatPreset.prompt_order.length || draft.scopeId!=null &&
          !chatPreset.prompt_order.some(s=>root.TAStore.sameId(s.character_id,draft.scopeId)))?'chatPreset.scope':'';
      result=missing?core.assemble():core.assemble({card:selectedCard(),book:selectedBook(),persona,
        preset,chatPreset,scopeId:draft.scopeId,
        dialogue:draft.dialogue,...(draft.fromGreeting?{messages:[{role:'assistant',content:draft.dialogue}]}:{}),
        budget:draft.budget ?? Number(selectedBook()?.stBookFields?.token_budget ?? 2048),
        scanDepth:draft.scanDepth ?? Number(selectedBook()?.stBookFields?.scan_depth ?? 2),recursion:recursive.checked,
        contextWindow:draft.window ?? reportedWindow(),tokenProfile:draft.tokenProfile,storyScene:test?.dialogue===draft.dialogue ? test.storyScene : undefined});
      totals.textContent=t('total',{tokens:fmt.format(result.totalTokens),chars:fmt.format(result.totalChars),
        window:fmt.format(result.contextWindow),percent:pct.format(result.utilization)});
      warning.hidden=!missing && !result.overLimit;
      warning.textContent=missing?tr(missing):result.overLimit?t('over',{n:fmt.format(result.totalTokens-result.contextWindow)}):'';
      positionNote.hidden=Number(persona?.position)!==9;
      rules.hidden=!result.bareCardRules.length;
      rules.textContent=rules.hidden?'':t('bareRules')+' · '+result.bareCardRules.map(key=>t(key)).join(' / ');
      skipped.hidden=!result.skippedPrompts.length;skips.replaceChildren();
      paged(skips,result.skippedPrompts,({identifier,reason})=>authored('li',identifier+' · '+t('skip.'+reason)));
      bar.replaceChildren();legend.replaceChildren();
      for(const [key,stat] of Object.entries(result.byCategory)){
        const segment=node('span');segment.dataset.category=key;segment.style.width=(stat.share*100)+'%';bar.append(segment);
        const item=node('li'),swatch=node('i');swatch.dataset.category=key;swatch.setAttribute('aria-hidden','true');
        item.append(swatch,node('span',t(key)),node('small',fmt.format(stat.tokens)+' · '+pct.format(stat.share)));legend.append(item);
      }
      copy.disabled=!result.blocks.some(block=>block.included);
      root.TAAuthoringPreview.blockDiagnostics(macroIssues,result.blocks,labelFor);
      countControls();drawOrder();drawReport();
    }
    function schedule() {
      clearCount();countControls();
      if(frame!==undefined)return;
      frame=requestAnimationFrame(()=>{frame=undefined;if(summary.isConnected)paint();});
    }
    const updateBook=()=>{
      draft.budget=null;draft.scanDepth=null;draft.recursion=null;draft.caseId=null;resetBookControls();
    };
    cardPick.onchange=()=>{
      draft.cardId=byId(lib.characters,cardPick.value)?.id;draft.fromGreeting=false;draft.greetingIndex=0;resetGreetings();
      if(!draft.manualBook){
        const bookId=linkedBook(lib,selectedCard())?.id;
        if(!root.TAStore.sameId(bookId,draft.bookId)){draft.bookId=bookId;bookPick.value=String(bookId ?? '');updateBook();}
      }
      paint();
    };
    bookPick.onchange=()=>{draft.bookId=byId(lib.worldBooks,bookPick.value)?.id;draft.manualBook=true;updateBook();paint();};
    follow.onclick=()=>{draft.manualBook=false;draft.bookId=linkedBook(lib,selectedCard())?.id;bookPick.value=String(draft.bookId ?? '');updateBook();paint();};
    personaPick.onchange=()=>{draft.personaId=byId(lib.personas,personaPick.value)?.id;paint();};
    curve.onchange=()=>{draft.tokenProfile=curve.value;paint();};
    for(const [el,key] of [[windowInput,'window'],[budget,'budget'],[scan,'scanDepth']]){
      el.oninput=()=>{if(el.validity.valid && Number.isSafeInteger(el.valueAsNumber)){draft[key]=el.valueAsNumber;schedule();}};
      el.onchange=()=>{if(!el.value || !el.validity.valid){el.value=key==='window' ? draft.window ?? reportedWindow() :
        key==='budget' ? draft.budget ?? selectedBook()?.stBookFields?.token_budget ?? 2048 : draft.scanDepth ?? selectedBook()?.stBookFields?.scan_depth ?? 2;}};
    }
    quick.onchange=()=>{if(quick.value){draft.window=Number(quick.value);windowInput.value=quick.value;quick.value='';paint();}};
    recursive.onchange=()=>{draft.recursion=recursive.checked;paint();};
    sample.oninput=()=>{draft.fromGreeting=false;draft.dialogue=sample.value;draft.caseId=null;cases.value='';schedule();};
    greetings.onchange=()=>{draft.greetingIndex=Number(greetings.value);};
    fill.onclick=()=>{sample.value=draft.dialogue=core.greeting(selectedCard(),draft.greetingIndex);draft.fromGreeting=true;draft.caseId=null;cases.value='';paint();};
    cases.onchange=()=>{
      const row=byId(lib.dialogueTests,cases.value);draft.caseId=row?.id;
      if(row){draft.dialogue=sample.value=row.dialogue;draft.fromGreeting=false;draft.budget=row.budget;draft.scanDepth=row.scanDepth;draft.recursion=row.recursion;resetBookControls();}
      paint();
    };
    copy.onclick=()=>{
      if(frame!==undefined){cancelAnimationFrame(frame);frame=undefined;paint();}
      const text=core.toModelMessages(result).map(message=>'['+message.role+']\n'+message.content).join('\n\n');
      if(text)root.TAUI.copyText(text);
    };
    order.ontoggle=drawOrder;triggers.ontoggle=drawReport;
    paint();
    function connectionChanged() {
      if(draft.window===null)windowInput.value=reportedWindow();
      paint();
    }
    const lifetime=new AbortController();
    root.addEventListener('quilvori-credential-status',connectionChanged,{signal:lifetime.signal});
    root.addEventListener('pagehide',()=>{clearCount();countControls();},{signal:lifetime.signal});
    // Both Studio tabs and SPA navigation replace the stage's immediate children.
    const removed=new MutationObserver(()=>{
      if(summary.isConnected)return;
      clearCount();cancelAnimationFrame(frame);removed.disconnect();lifetime.abort();
    });
    removed.observe(host.closest('#stage') || host.parentNode,{childList:true});
    root.NIJANModel?.ready?.then(()=>{if(summary.isConnected)connectionChanged();});
  }
  root.TAContextAssemblerPanel={mount,presetControls};
})(globalThis);
