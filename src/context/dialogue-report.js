// Both the world editor and the AI proposal use the same local report.
(function(root){
  'use strict';
  const tr=(key,vars)=>root.TAUI.t(key,vars);
  const t=(key,vars)=>tr('dialogue.'+key,vars);
  function node(tag,text,cls) {
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function button(text,click,primary=false) {
    const el=node('button',text,primary?'btn btn-primary':'btn btn-small');
    el.type='button';el.onclick=click;return el;
  }
  function field(text,input) {
    const label=node('label',null,'field');label.append(node('span',text,'field-label'),input);return label;
  }
  const nameOf=row=>row.name+' (#'+row.id+')';
  function placement(row) {
    const label=tr(root.TAFormats.positionById(row.position).label);
    const parts=[label];
    if(row.depth!=null)parts.push(tr('深度')+' '+row.depth,['system','user','assistant'][row.role] ?? String(row.role));
    if(row.outlet)parts.push(row.outlet);
    parts.push('#'+row.rank,tr('顺序')+' '+row.order,'≈ '+row.tokens+' token');
    return parts.join(' · ');
  }
  function lines(parent,label,rows,describe) {
    if(!rows.length)return;
    const header=node('h5',label+' · '+rows.length),list=node('ul',null,'dialogue-lines');
    let offset=0;
    const more=button(tr('显示更多'),append);
    function append() {
      for(const row of rows.slice(offset,offset+30))list.append(node('li',describe(row)));
      offset+=30;
      if(offset>=rows.length)more.remove();
    }
    parent.append(header,list,more);append();
  }
  function showRun(host,label,result) {
    const part=node('section',null,'dialogue-version');
    part.dataset.dialogueStatus=result.status;
    part.append(node('h4',label+' · '+t(result.status)),node('p',t('usage',{tokens:result.tokens,outlet:result.outletTokens}),'help'));
    for(const key of ['missed','unexpected','missing'])
      lines(part,t(key),result[key],row=>nameOf(row)+(row.reason?' · '+tr(row.reason):''));
    lines(part,t('verify'),result.verify,row=>nameOf(row)+' · '+row.reasons.map(key=>tr(key)).join(' · '));
    if(result.checks.length){
      const checks=node('details');
      checks.append(node('summary',t('expect')+' · '+result.checks.length));
      checks.ontoggle=()=>{
        if(checks.open && checks.childElementCount===1)lines(checks,t('local'),result.checks,
          row=>nameOf(row)+' · '+t(row.expected?'on':'off')+' · '+t(row.verdict));
      };
      part.append(checks);
    }
    const order=node('details');
    order.append(node('summary',t('order')+' · '+result.active.length));
    order.ontoggle=()=>{
      if(!order.open || order.childElementCount>1)return;
      if(result.active.length)lines(order,t('local'),result.active,row=>nameOf(row)+' · '+placement(row));
      else order.append(node('p',tr('本次本地模拟未选中条目。'),'help'));
    };
    part.append(order);host.append(part);
  }
  const signed=value=>value>0?'+'+value:String(value);
  function difference(host,delta) {
    host.append(node('p',t('delta',{tokens:signed(delta.tokenDelta),outlet:signed(delta.outletTokenDelta),
      budget:signed(delta.budgetDelta)}),'dialogue-delta'));
    lines(host,t('checkChanges'),delta.checkChanges,row=>nameOf(row.after)+' · '+t(row.before.verdict)+' → '+t(row.after.verdict));
    lines(host,t('added'),delta.added,nameOf);
    lines(host,t('removed'),delta.removed,nameOf);
    lines(host,t('changed'),delta.changed,row=>nameOf(row.after)+' · '+placement(row.before)+' → '+placement(row.after));
    if(!delta.added.length && !delta.removed.length && !delta.changed.length && !delta.checkChanges.length &&
      !delta.tokenDelta && !delta.outletTokenDelta && !delta.budgetDelta)host.append(node('p',t('unchanged'),'help'));
  }
  function reportItem(testCase,versions,before,after,expanded) {
    const item=node('details',null,'dialogue-result'),verdict=t(after.status);
    item.dataset.dialogueCaseResult=String(testCase.id);
    item.dataset.verdict=after.status;
    item.append(node('summary',(testCase.name || t('run'))+' · '+verdict));
    function draw() {
      if(!item.open || item.childElementCount>1)return;
      const content=node('div',null,'dialogue-result-body');
      content.append(node('p',testCase.dialogue,'dialogue-excerpt'));
      if(before)difference(content,root.TADialogueTests.compare(before,after));
      const pair=node('div',null,'ctx-diff');
      if(before)showRun(pair,versions.before.label,before);
      showRun(pair,versions.after.label,after);content.append(pair);item.append(content);
    }
    item.ontoggle=draw;item.open=expanded;draw();return item;
  }
  const published=new WeakMap();
  function checkPublishedReports() {
    const checks=new Map();
    for(const host of document.querySelectorAll('[data-dialogue-published]')){
      const stamp=published.get(host);
      if(!stamp)continue;
      if(!checks.has(stamp.snapshot))checks.set(stamp.snapshot,root.TALibraryDB.assertCurrent(stamp.snapshot));
      checks.get(stamp.snapshot).then(revision=>{
        if(!host.isConnected || published.get(host)!==stamp || stamp.revision==null || revision===stamp.revision)return;
        // An unrelated save in this same window need not hide useful results.
        // Clearly label which manuscript revision the displayed checks used.
        host.dataset.dialoguePublished='earlier';
        stamp.status.textContent=t('earlierReport',{tested:stamp.revision,current:revision});
      },error=>{
        if(!host.isConnected || published.get(host)!==stamp)return;
        published.delete(host);delete host.dataset.dialoguePublished;
        const notice=node('p',error.code==='library-revision'?t('reportStale'):tr(error.message),'help');
        notice.setAttribute('role','alert');host.replaceChildren(notice);
      });
    }
  }
  let monitoring=false;
  function monitorReports(){
    if(monitoring)return;
    monitoring=true;
    root.addEventListener('quilvori-library-changed',checkPublishedReports);
    root.addEventListener('focus',checkPublishedReports);
    root.addEventListener('pageshow',checkPublishedReports);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkPublishedReports();});
  }
  async function saveManuscript(){
    const ui=root.TAUI;
    if(ui.state.save!=='saved' && (!await ui.flush() || ui.state.save!=='saved'))throw Error('dialogue.saveFirst');
  }
  function mountReport(host,checkCurrent) {
    host.dataset.noTranslate='';
    let generation=0;
    function clear(){
      generation++;published.delete(host);delete host.dataset.dialoguePublished;
      host.replaceChildren();host.removeAttribute('aria-busy');
    }
    async function run(cases,getVersions) {
      clear();
      const token=generation;
      const current=()=>host.isConnected && generation===token;
      const status=node('p',t('progress',{done:0,total:cases.length}),'help');
      status.setAttribute('role','status');
      host.append(status);host.setAttribute('aria-busy','true');
      try {
        const ui=root.TAUI,db=root.TALibraryDB,library=ui.state.lib;
        function verifyInputs(revision){
          if(ui.state.lib!==library || ui.state.save!=='saved' || (checkCurrent && !checkCurrent()) ||
            (db.database()?db.revision():root.TAStore.legacyRevision())!==revision)throw Error('dialogue.changedDuringTest');
        }
        await saveManuscript();
        if(!current())return;
        const initialRevision=await root.TALibraryDB.assertCurrent();
        if(!current())return;
        verifyInputs(initialRevision);
        const versions=await getVersions();
        if(!current())return;
        verifyInputs(initialRevision);
        const fragment=document.createDocumentFragment(),counts=new Map();
        let tick=performance.now();
        for(const [i,testCase] of cases.entries()){
          const before=versions.before && root.TADialogueTests.run(versions.before.book,testCase);
          const after=root.TADialogueTests.run(versions.after.book,testCase);
          counts.set(after.status,(counts.get(after.status)||0)+1);
          fragment.append(reportItem(testCase,versions,before,after,cases.length===1));
          if(performance.now()-tick>35 && i+1<cases.length){
            status.textContent=t('progress',{done:i+1,total:cases.length});
            await new Promise(resolve=>setTimeout(resolve,0));
            if(!current())return;
            tick=performance.now();
          }
        }
        // Register before the final read: a foreign commit can notify us after
        // IDB takes the read's snapshot but before its result reaches this task.
        const stamp={snapshot:versions.before?.seq ?? versions.after.seq,status};
        monitorReports();published.set(host,stamp);host.dataset.dialoguePublished='checking';
        const revision=await root.TALibraryDB.assertCurrent(stamp.snapshot);
        if(!current() || published.get(host)!==stamp)return;
        if(revision!==initialRevision)throw new Error('dialogue.changedDuringTest');
        verifyInputs(revision);
        const summary=[t('local'),...Array.from(counts,([key,count])=>t(key)+' '+count)];
        summary.push(t(root.TALibraryDB.database()?'libraryVersion':'windowVersion',{revision}));
        status.textContent=summary.join(' · ');
        stamp.revision=revision;host.dataset.dialoguePublished='current';
        host.append(fragment);
      } catch(error){
        if(current()){
          published.delete(host);delete host.dataset.dialoguePublished;
          status.setAttribute('role','alert');status.textContent=tr(error.message);
        }
      } finally {if(current())host.removeAttribute('aria-busy');}
    }
    return {clear,run};
  }
  root.TADialogueReport={t,tr,node,button,field,mountReport,saveManuscript};
})(globalThis);
