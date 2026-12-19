/* A rehearsal belongs to the selected backup in this window. The restore
   button hands that same File to the ordinary, separately confirmed importer. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), t=(key,vars)=>tr('rehearse.'+key,vars);
  const workStateKinds=['drafts','versions','limits','records'];
  const manuscriptParts=['timeline.notes','timeline.beats','graph.nodes','graph.edges','memoryHtml'];
  const namedCounts=new Set(['worldEntries','syncHints',...manuscriptParts]);
  const primaryCounts=['characters','worldBooks','worldEntries','assets','chats','dialogueTests',...manuscriptParts,...workStateKinds];
  const failures=new Set(['invalid','quota','unavailable','filePage','readback','cleanup']);
  let current,selection=0;
  const languages=['zh','en','ja','ru','ko','th'];
  const phrase=(...values)=>Object.fromEntries(languages.map((lang,i)=>[lang,values[i]]));
  const keep='保留本机的创作会话和记忆。';
  root.TAI18n?.add?.({
    [keep]:phrase(keep,'Keep the writing sessions and notes on this device.','この端末の創作セッションとメモを保持します。','Сохранить сеансы работы и заметки на этом устройстве.','이 기기의 창작 세션과 메모를 유지합니다.','เก็บเซสชันการเขียนและบันทึกในเครื่องไว้'),
  },{
    'rehearse.replaceSessions':phrase('勾选后将用备份中的 {count} 条创作会话及其记忆覆盖本机的全部创作会话和记忆。','Selecting this option replaces all local writing sessions and notes with {count} sessions and their notes from the backup.','選択すると、この端末の創作セッションとメモをすべて、バックアップの {count} 件のセッションとメモに置き換えます。','При выборе этой опции все локальные сеансы работы и заметки будут заменены сеансами из копии ({count}) и их заметками.','선택하면 이 기기의 모든 창작 세션과 메모를 백업의 세션 {count}개와 해당 메모로 교체합니다.','เมื่อเลือกตัวเลือกนี้ เซสชันการเขียนและบันทึกทั้งหมดในเครื่องจะถูกแทนที่ด้วย {count} เซสชันและบันทึกจากสำเนาสำรอง'),
    'rehearse.emptySessions':phrase('备份中有 {count} 条创作会话。选择替换将清空本机的全部创作会话和记忆。','This backup contains {count} writing sessions. Replacing them will erase all local writing sessions and notes.','バックアップの創作セッションは {count} 件です。置き換えると、この端末の創作セッションとメモがすべて消去されます。','Число сеансов работы в копии — {count}. При замене все локальные сеансы и заметки будут удалены.','백업에 창작 세션이 {count}개 있습니다. 교체하면 이 기기의 모든 창작 세션과 메모가 삭제됩니다.','สำเนาสำรองนี้มีเซสชันการเขียน {count} เซสชัน การแทนที่จะล้างเซสชันการเขียนและบันทึกทั้งหมดในเครื่อง'),
  });

  function node(tag,text,cls){
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function kindName(kind){
    if(namedCounts.has(kind))return t(kind);
    const key=root.TABackupReview.typeNames[kind];
    return tr(key || 'verifyRestore.'+kind);
  }
  function named(id,name){
    return [name,id==null || id===''?'':'(#'+id+')'].filter(Boolean).join(' ');
  }
  function replaceWarning(loss,source='current'){
    const items=Object.entries(loss).filter(([,n])=>n>0).map(([kind,n])=>kindName(kind)+' × '+n);
    return items.length?t(source==='previous'?'previousLoss':'replaceLoss',{items:items.join(' · ')}):'';
  }
  function startupWarning(omitted,previous){
    const fields=omitted.filter(kind=>!workStateKinds.includes(kind));
    if(!fields.length)return '';
    const warning=t('unknownLoss',{items:fields.map(kindName).join(' · ')});
    const known=previous && replaceWarning(root.TABackupCoverage.replaceLoss(fields,previous),'previous');
    return known?warning+'\n'+known:warning;
  }
  async function startupSessions(state){
    if(!state?.creationSessions)return {state};
    const count=state.creationSessions.length;
    const warning=t(count?'replaceSessions':'emptySessions',{count});
    const content=node('div',null,'stack'),choice=node('label',null,'check'),box=node('input');
    box.type='checkbox';box.dataset.restoreSessions='';box.checked=false;
    choice.append(box,tr('恢复备份中的创作会话和记忆')+' · '+count);
    content.append(choice,node('p',warning,'help'));
    const answer=await ui().ask({title:tr('恢复这份备份'),body:tr(keep),content,
      actions:[{id:'continue',label:tr('下一步'),kind:'btn-primary'},{id:'no',label:tr('取消')}]});
    if(answer!=='continue')return null;
    if(box.checked)return {state,warning};
    const selected={...state};delete selected.creationSessions;
    return {state:selected,warning:tr(keep)};
  }
  function findingText(item){
    const parts=[kindName(item.target.kind),named(item.target.id,item.target.name)];
    if(item.field)parts.push(item.field);
    if(item.sourceBook)parts.push(kindName('worldBooks'),named(item.sourceBook.id,item.sourceBook.name));
    if(item.sourceBook===null)parts.push(tr('verifyRestore.replyNoBook'));
    parts.push(tr('verifyRestore.'+item.reason),named(item.relatedId));
    return parts.filter(Boolean).join(' · ');
  }
  function addList(container,key,items,render,note){
    if(!items.length)return;
    const details=node('details'),head=node('summary',t(key)+' · '+items.length);
    if(note)head.append(node('small',note,'rehearsal-case-counts'));
    const list=node('ul'),more=node('button',tr('显示更多'),'btn btn-small');
    details.dataset.rehearsalList=key;more.type='button';more.hidden=true;
    function append(focus){
      const start=list.childElementCount,chunk=items.slice(start,start+25);
      const rows=chunk.map(item=>{const li=node('li');render(li,item);return li;});
      list.append(...rows);
      more.hidden=list.childElementCount>=items.length;
      if(focus && rows.length){rows[0].tabIndex=-1;rows[0].focus();}
    }
    details.ontoggle=()=>{if(details.open && !list.childElementCount)append(false);};
    more.onclick=()=>append(true);
    details.append(head,list,more);container.append(details);
  }
  function reportBody(container,report){
    const {counts,verification,cases}=report;
    const missing=new Set(report.omitted || []);
    if(report.format==='works')for(const kind of workStateKinds)missing.add(kind);
    if(missing.has('worldBooks'))missing.add('worldEntries');
    const stats=node('dl',null,'rehearsal-counts');
    for(const kind of new Set([...primaryCounts,...Object.keys(counts)])){
      if(missing.has(kind) || !Object.hasOwn(counts,kind) || (!counts[kind] && !primaryCounts.includes(kind)))continue;
      const cell=node('div'),term=node('dt',kindName(kind)),count=node('dd',counts[kind]);
      count.dataset.rehearsalCount=kind;cell.append(term,count);stats.append(cell);
    }
    container.append(stats);
    if(missing.size){
      const line=node('p',t('omitted',{items:[...missing].map(kindName).join(' · ')}),'help');
      line.dataset.rehearsalOmitted=[...missing].join(' ');container.append(line);
    }
    for(const key of ['differences','attention'])addList(container,key,verification[key],(li,item)=>{li.textContent=findingText(item);});
    addList(container,'shared',verification.sharedReaders,(li,row)=>{
      li.textContent=[kindName('worldBooks'),named(row.bookId,row.bookName),kindName('characters'),named(row.id,row.name)].join(' · ');
    });
    addList(container,'fileHints',verification.relink,(li,row)=>{
      li.textContent=[kindName(row.kind),named(row.id,row.name)].join(' · ');
    });
    if(cases.length){
      const totals=new Map();
      const label=key=>key==='detached'?tr('verifyRestore.detached'):tr('dialogue.'+key);
      for(const row of cases)totals.set(row.status,(totals.get(row.status) || 0)+1);
      const summary=[...totals].map(([key,n])=>label(key)+' · '+n).join(' / ');
      addList(container,'cases',cases,(li,row)=>{
        li.dataset.rehearsalCase=String(row.id);li.dataset.verdict=row.status;
        const owner=named(row.bookId,row.bookName);
        li.textContent=[owner && kindName('worldBooks')+' · '+owner,named(row.id,row.name),label(row.status)].filter(Boolean).join(' · ');
      },summary);
    }
  }

  function paint(){
    const panel=document.querySelector('[data-backup-rehearsal]');
    if(!panel)return;
    if(current && current.identity!==root.TALibraryDB.identity())abandon();
    const launcher=document.getElementById('verify-backup'),job=current;
    const busy=job?.state==='running' || job?.state==='cancelling';
    launcher.disabled=!!(busy || job?.reviewing);
    panel.hidden=!job;
    if(!job){
      delete panel.dataset.rehearsalState;
      panel.querySelector('[data-rehearsal-file]').textContent='';
      panel.querySelector('[data-rehearsal-results]').replaceChildren();
      return;
    }
    const old=panel.dataset.rehearsalState;
    panel.dataset.rehearsalState=job.state;
    const status=panel.querySelector('[data-rehearsal-status]'),progress=panel.querySelector('progress');
    const results=panel.querySelector('[data-rehearsal-results]'),cancel=panel.querySelector('[data-rehearsal-cancel]');
    const restore=panel.querySelector('[data-rehearsal-restore]'),dismiss=panel.querySelector('[data-rehearsal-dismiss]');
    const focused=document.activeElement;
    panel.querySelector('[data-rehearsal-file]').textContent=job.name;
    cancel.hidden=!busy;cancel.disabled=job.state==='cancelling';
    restore.hidden=job.state!=='complete';restore.disabled=!!job.reviewing;
    dismiss.hidden=busy;dismiss.disabled=!!job.reviewing;
    progress.hidden=!busy;
    const {phase,done,total}=job.progress;
    const measured=Number.isSafeInteger(done) && Number.isSafeInteger(total) && total>0;
    if(measured){progress.max=total;progress.value=done;}else progress.removeAttribute('value');
    let text;
    if(job.state==='cancelling')text=t('cancelling');
    else if(job.state==='running')text=t('phase.'+phase)+(measured?' · '+done+' / '+total:'');
    else if(job.state==='error')text=t('error.'+job.error);
    else if(job.state==='cancelled')text=t('cancelled');
    else{
      const {differences,attention}=job.report.verification;
      text=t(differences.length?'different':'matched');
      if(attention.length)text+=' '+t('reviewItems',{count:attention.length});
    }
    status.setAttribute('role',job.state==='error'?'alert':'status');
    if(status.textContent!==text)status.textContent=text;
    if(old!==job.state){
      results.replaceChildren();
      if(job.state==='complete')reportBody(results,job.report);
    }
    if(panel.contains(focused) && (focused.hidden || focused.disabled))status.focus({preventScroll:true});
  }
  function abandon(){
    selection++;
    const previous=current;current=null;
    if(previous){previous.file=null;previous.controller?.abort();}
  }
  async function choose(launcher){
    const order=++selection,identity=root.TALibraryDB.identity();
    let file;
    try{file=await ui().pickFile('.json,application/json');}
    catch{if(order===selection && launcher.isConnected)ui().toast(t('pickError'),{kind:'error'});return;}
    if(!file || order!==selection || !launcher.isConnected || identity!==root.TALibraryDB.identity())return;
    const controller=new AbortController();
    const job={state:'running',name:file.name,identity,controller,progress:{phase:'read'},file:null,report:null};
    current=job;paint();
    document.querySelector('[data-rehearsal-heading]')?.focus();
    try{
      const report=await root.TABackupRehearsal.run(file,{signal:controller.signal,onProgress:progress=>{
        if(job===current){job.progress=progress;paint();}
      }});
      if(job!==current)return;
      if(controller.signal.aborted)job.state='cancelled';
      else{job.report=report;job.file=file;job.state='complete';}
    }catch(error){
      if(job!==current)return;
      if(error?.name==='AbortError')job.state='cancelled';
      else{job.error=failures.has(error?.code)?error.code:'readback';job.state='error';}
    }finally{
      job.controller=null;
      if(job===current)paint();
    }
  }
  function mount(stage,{restoreFile}){
    const launcher=stage.querySelector('#verify-backup');
    if(!launcher)return;
    if(current && current.identity!==root.TALibraryDB.identity())abandon();
    const panel=node('section',null,'paper stack backup-rehearsal');
    panel.dataset.backupRehearsal='';panel.dataset.noTranslate='';panel.hidden=true;
    const heading=node('h3',t('title')),file=node('strong'),status=node('p'),progress=node('progress');
    heading.dataset.rehearsalHeading='';heading.tabIndex=-1;heading.id='backup-rehearsal-heading';
    panel.setAttribute('aria-labelledby',heading.id);
    file.dataset.rehearsalFile='';status.dataset.rehearsalStatus='';status.tabIndex=-1;status.id='backup-rehearsal-status';
    status.setAttribute('role','status');progress.setAttribute('aria-labelledby',status.id);
    const results=node('div',null,'rehearsal-results'),actions=node('div',null,'row');
    results.dataset.rehearsalResults='';
    const cancel=node('button',tr('取消'),'btn btn-small'),restore=node('button',t('reviewRestore'),'btn btn-primary'),dismiss=node('button',t('dismiss'),'btn btn-small');
    for(const button of [cancel,restore,dismiss])button.type='button';
    cancel.dataset.rehearsalCancel='';restore.dataset.rehearsalRestore='';dismiss.dataset.rehearsalDismiss='';
    restore.dataset.currentLibrary='';actions.append(cancel,restore,dismiss);
    panel.append(heading,file,node('p',t('scope'),'help'),status,progress,results,actions);
    stage.querySelector('[data-rehearsal-anchor],#backup-note').after(panel);
    launcher.onclick=()=>choose(launcher);
    cancel.onclick=()=>{
      if(current?.state!=='running')return;
      current.state='cancelling';current.controller.abort();paint();
    };
    dismiss.onclick=()=>{abandon();paint();launcher.focus();};
    restore.onclick=async()=>{
      const job=current;
      if(job?.state!=='complete' || !job.file || job.reviewing)return;
      if(job.identity!==root.TALibraryDB.identity()){abandon();paint();launcher.focus();return;}
      const library=ui().state.lib;
      job.reviewing=true;paint();
      try{await restoreFile(job.file);}
      catch{ui().toast(t('restoreError'),{kind:'error'});}
      finally{
        job.reviewing=false;
        if(current===job){
          if(ui().state.lib!==library)abandon();
          paint();
          const here=document.querySelector('[data-rehearsal-restore]');
          if(current && here && !here.hidden && (document.activeElement===document.body || document.activeElement?.matches('[data-rehearsal-status]')))here.focus({preventScroll:true});
        }
      }
    };
    paint();
  }
  root.addEventListener?.('pagehide',abandon);
  root.addEventListener?.('pageshow',paint);
  root.TABackupRehearsalPanel={mount,replaceWarning,startupWarning,startupSessions};
})(globalThis);
