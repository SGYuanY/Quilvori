// Requests belong to their callers. The tray only owns their foreground
// visibility, cancellation and the identity checks needed before a write.
(function(root){
  'use strict';
  const tasks=new Map();
  const tr=(key,vars)=>root.TAUI?.t?.(key,vars) ?? root.TAI18n?.t?.(key,vars) ?? key;
  const identity=()=>root.TALibraryDB?.identity?.();
  const current=task=>tasks.get(task.id)===task;
  const title=task=>tr('bgTask.'+task.status,{name:task.label});
  const toastId=task=>'bg-task-'+task.id;
  let tray,observer;
  function resize(){
    if(tray)document.body.style.setProperty('--qv-tray-height',tray.offsetHeight+'px');
  }
  function paint(task){
    if(typeof document==='undefined' || !document.body)return;
    if(!task.minimized || !current(task)){
      task.node?.remove();
      task.node=null;
      if(tray && !tray.childElementCount){
        observer?.disconnect();
        tray.remove();
        tray=observer=null;
        document.body.classList.remove('has-bg-tasks');
        document.body.style.removeProperty('--qv-tray-height');
      }
      resize();
      return;
    }
    if(!tray){
      tray=document.createElement('aside');
      tray.id='qv-bg-task-tray';
      tray.className='qv-bg-tray';
      tray.setAttribute('role','region');
      tray.setAttribute('aria-label',tr('后台任务'));
      document.body.append(tray);
      document.body.classList.add('has-bg-tasks');
      if(root.ResizeObserver){
        observer=new ResizeObserver(resize);
        observer.observe(tray);
      }
    }
    if(!task.node){
      const item=document.createElement('div'), open=document.createElement('button'), close=document.createElement('button');
      item.className='qv-bg-task';
      item.dataset.taskId=task.id;
      open.type=close.type='button';
      open.className='qv-bg-open';
      close.className='qv-bg-close';
      open.dataset.noTranslate='';
      open.append(document.createElement('strong'),document.createElement('small'));
      open.onclick=()=>restore(task);
      close.onclick=()=>remove(task);
      item.append(open,close);
      tray.append(item);
      task.node=item;
    }
    const [open,close]=task.node.children;
    task.node.dataset.status=task.status;
    open.firstChild.textContent=title(task);
    open.lastChild.textContent=task.detail;
    open.lastChild.hidden=!task.detail;
    close.textContent=tr(task.status==='running'?'取消':'关闭');
    close.setAttribute('aria-label',tr(task.status==='running'?'bgTask.cancel':'bgTask.close',{name:task.label}));
    resize();
  }
  function dismissToast(task){
    if(typeof document==='undefined')return;
    for(const node of document.getElementById('toasts')?.children || []){
      if(node.dataset.toastId===toastId(task))node.dismissToast?.(true);
    }
  }
  function minimize(task){
    if(!current(task) || task.minimized)return;
    task.minimized=true;
    try{task.onHide?.();}finally{paint(task);}
  }
  function restore(task){
    if(!current(task) || !task.minimized)return;
    if(task.route && root.TAUI?.state?.route!==task.route && root.TAUI?.go?.(task.route)===false)return;
    if(!current(task))return;
    task.minimized=false;
    dismissToast(task);
    paint(task);
    task.onOpen?.();
  }
  function verifyTarget(task){
    const stale=()=>({ok:false,reason:tr('目标已更改，请重新检查后再应用。')});
    if(!task || !current(task) || task.controller.signal.aborted)return stale();
    try{
      // Normal transactions may replace the in-memory tree without
      // replacing the library. A known DB identity takes precedence.
      if(task.owner!=null ? task.owner!==identity() : task.libraryRef!==root.TAUI?.state?.lib)return stale();
      if(!task.guard)return {ok:true};
      const check=task.guard();
      if(check===true || check?.ok===true)return {ok:true};
      return check?.ok===false && check.reason ? {ok:false,reason:check.reason} : stale();
    }catch{return stale();}
  }
  function remove(task){
    if(!current(task))return;
    tasks.delete(task.id);
    task.controller.signal.removeEventListener('abort',task.abort);
    dismissToast(task);
    paint(task);
    try{
      if(task.status==='running'){
        task.controller.abort();
        task.onCancel?.();
      }
    }finally{
      if(!task.minimized)task.onHide?.();
    }
  }
  function settle(task,status,detail){
    if(!current(task) || task.status!=='running')return;
    task.controller.signal.removeEventListener('abort',task.abort);
    task.status=status;
    task.detail=typeof detail==='string'?detail:'';
    paint(task);
    if(task.minimized)root.TAUI?.toast?.(title(task),{id:toastId(task),kind:status==='ready'?'success':'error',
      action:{label:tr(status==='ready'?'查看结果':'查看详情'),onClick:()=>restore(task)}});
  }
  function register(spec={}){
    const id=String(spec.id ?? root.crypto.randomUUID());
    if(tasks.has(id))throw Error(tr('任务已在运行。'));
    const controller=spec.controller ?? new AbortController();
    const task={...spec,id,controller,label:spec.label || spec.kind || tr('后台任务'),detail:spec.detail || '',
      libraryRef:spec.libraryRef ?? root.TAUI?.state?.lib,owner:spec.libraryRef==null?identity():null,
      minimized:false,status:'running',node:null,abort:()=>remove(task)};
    tasks.set(id,task);
    if(controller.signal.aborted)remove(task);
    else controller.signal.addEventListener('abort',task.abort,{once:true});
    // Always compare the task object, not just the ID. A late callback
    // from a previous request must never settle a retry with the same ID.
    return {id,signal:controller.signal,
      update(patch){
        if(!current(task) || task.status!=='running')return;
        if(typeof patch==='string')task.detail=patch;
        if(typeof patch?.label==='string')task.label=patch.label;
        if(typeof patch?.detail==='string')task.detail=patch.detail;
        paint(task);
      },
      minimize:()=>minimize(task),restore:()=>restore(task),verifyTarget:()=>verifyTarget(task),
      finish:detail=>settle(task,'ready',detail),fail:detail=>settle(task,'error',detail),
      cancel:()=>remove(task),dismiss:()=>remove(task)};
  }
  function each(action){
    for(const task of [...tasks.values()]){
      try{action(task);}catch{/* One panel must not block navigation or other panels' cleanup. */}
    }
  }
  root.TABgTaskTray=Object.freeze({register,running:()=>[...tasks.values()].some(task=>task.status==='running'),
    restore:id=>tasks.has(String(id)) && restore(tasks.get(String(id))),verifyTarget:id=>verifyTarget(tasks.get(String(id))),
    hideForNavigation:()=>each(minimize),clear:()=>each(remove)});
})(globalThis);
