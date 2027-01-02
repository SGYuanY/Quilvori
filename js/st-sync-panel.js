/* One desktop preview across the editors. Only the selected native payload and
   its revision cross the bridge. No SillyTavern settings are read here. */
(function (root) {
  'use strict';
  const errors={
    'invalid-profile':'themeST.invalidProfile','choose-user':'themeST.chooseUser','unknown-user':'themeST.unknownUser',
    'unsafe-path':'路径包含链接或不安全的文件。请选择实际的本地目录。','unsafe-directory':'目标目录包含链接或已经变更',
    'invalid-settings':'themeST.invalidSettings','invalid-preset':'无法安全合并这份预设，请检查提示词块和顺序。',
    'active-scripts':'目标角色已授权正则。请先在酒馆撤销授权，再导入未经核实的脚本。',
    'invalid-file':'文件内容无效','invalid-name':'文件名不能用于酒馆目录','invalid-layout':'资源包的目录结构无效',
    'size':'同步最多支持 4096 项、256 MiB。','duplicate':'文件名或条目标识重复，请检查所选项目。',
    'unsupported-filesystem':'当前磁盘不支持安全替换文件。','profile-changed':'酒馆文件已更改。请刷新预览后重试。',
    'rollback-conflict':'同步后文件有变动。为保留这些修改，已取消回滚。',
    'invalid-backup':'备份无效或已更改，请检查后重新连接。','recovery-needed':'上次同步尚未结束。请保留备份，核对恢复路径后再继续。',
    'target-busy':'themeST.busy','read-failed':'无法读取酒馆文件，请检查路径和权限。',
    'write-failed':'写入失败，请检查磁盘空间和权限',
  };
  const states={create:'新增',update:'更新',unchanged:'一致跳过'};
  const quickOff='快捷回复插件已整体停用。请在酒馆中手动启用。';
  const manualScope='卡内还有其他正则，请在酒馆中核对并手动授权。';
  const migrate='勾选后将停用并保留以下旧全局规则。';
  const conflict='其他全局规则也使用这些标签。勾选后将停用并保留以下规则。';
  function notices(items,t) {
    const notes=[];
    if (items.some(item=>item.quickDisabled)) notes.push(t(quickOff));
    if (items.some(item=>item.scoped && item.manual)) notes.push(t(manualScope));
    return notes;
  }

  // Count native files once. A settings.json edit or a prompt block inserted into an
  // existing preset updates a file even when every selected setting is new.
  function receipt(items, selected, settingName, t) {
    const chosen=new Set(selected), files=new Map(), settings=[], details=[];
    let expressions=0,replies=0;
    for (const item of items) {
      const {key,path,name,state,kind,identifier}=item;
      if (!chosen.has(key) || state==='unchanged') continue;
      const setting=path==='settings.json' || /\/b\d+$/.test(key);
      files.set(path,setting?'update':state);
      if (setting) {
        settings.push(state);
        if (['customLabel','folderOverride','fallbackExpression','filterAvailable'].includes(kind)) expressions++;
        if (kind==='quickReplySet') replies++;
      }
      const label=settingName(kind,name,identifier,item);
      details.push([t(states[state]),path,label && label!==path && label!==path.split('/').at(-1) ? label : ''].filter(Boolean).join(' · '));
      if (item.scoped) details.push(...[...item.migrations,...item.conflicts].map(name=>t('停用并保留旧全局规则')+' · '+name));
    }
    const filesAdded=[...files.values()].filter(state=>state==='create').length;
    const settingsAdded=settings.filter(state=>state==='create').length;
    return [t('stSync.receiptCounts',{filesAdded,filesUpdated:files.size-filesAdded,
      settingsAdded,settingsUpdated:settings.length-settingsAdded}),
      t('stSync.bindings',{expressions,replies}),...notices(items,t),...details].join('\n');
  }

  function open(options) {
    const bridge=root.nijanDesktop;
    const existing=document.getElementById('st-sync');
    if (existing?.open) return;
    existing?.remove();
    if (!bridge?.stSyncInspect) return;
    const {t,esc}=root.TAUI, profile=root.TAThemeSTPanel;
    const {files=[],regex=[],presets=[],story=false,mode='standalone',choices,note='',
      expressionConfig,quickReplyBindings,clearDepthPrompt}=structuredClone(options);
    const dialog=document.createElement('dialog');
    dialog.id='st-sync';
    dialog.setAttribute('aria-labelledby','st-sync-title');
    const label=key=>esc(t(key));
    const button=(id,key,style='')=>'<button type="button" class="btn '+style+'" data-st-sync="'+id+'">'+label(key)+'</button>';
    const dropdown=(id,key)=>'<label class="field"><span class="field-label">'+label(key)+'</span><select data-st-sync="'+id+'" data-no-translate></select></label>';
    dialog.innerHTML=`
      <header><h2 id="st-sync-title">${label('同步到本机酒馆')}</h2>${button('close','关闭')}</header>
      <div class="st-sync-scroll">
        <div class="st-sync-connect">
          <label class="field"><span class="field-label">${label('themeST.path')}</span>
            <input type="text" data-st-sync="path" data-no-translate autocomplete="off" spellcheck="false">
          </label>
          ${button('browse','themeST.browse')}${button('refresh','themeST.connect')}
        </div>
        <p class="help" data-st-sync="storage" hidden>${label('themeST.rememberFailed')}</p>
        <div class="st-sync-last" data-st-sync="recovery" hidden>
          <span data-st-sync="location" data-no-translate></span>${button('recover','撤销中断的操作')}
        </div>
        <div class="st-sync-options">
          ${dropdown('user','themeST.profile')}
          ${dropdown('mode','提示词同步方式')}
          ${dropdown('preset','目标酒馆预设')}
        </div>
        <p class="help" data-st-sync="note" data-no-translate></p>
        <fieldset data-st-sync="choices" hidden><legend>${choices ? label(choices.type==='regex'?'全局正则脚本':'快捷回复') : ''}</legend></fieldset>
        <label class="check"><input type="checkbox" data-st-sync="story">${label('安装或更新 Quilvori 官方酒馆伴侣（quilvori-story）')}</label>
        <p class="help">${label('整合包可一键导入并激活，还能使用预设快捷开关抽屉、实聊套话雷达、匿名发包诊断和剧情模块。')}</p>
        <section data-st-sync="preview" hidden>
          <h3>${label('同步预览')}<small data-st-sync="summary"></small></h3>
          <div data-st-sync="items"></div>
        </section>
        <p class="help">${label('同步时请勿在酒馆修改设置。若酒馆正在运行，完成后请刷新酒馆页面。')}</p>
        <div class="st-sync-last" hidden><span data-st-sync="last" data-no-translate></span>${button('rollback','回滚上次同步')}</div>
      </div>
      <footer><p role="status" aria-live="polite" data-no-translate data-st-sync="status"></p>${button('apply','执行同步','btn-primary')}</footer>`;
    const node=Object.fromEntries([...dialog.querySelectorAll('[data-st-sync]')].map(el=>[el.dataset.stSync,el]));
    // A modal dialog makes the page toast stack inert and covers it with its backdrop.
    const toasts=document.createElement('div');
    toasts.className='toasts';
    dialog.append(toasts);
    const saved=profile.remembered();
    node.path.value=saved.path;
    node.mode.replaceChildren(new Option(t('独立酒馆预设'),'standalone'),new Option(t('无损合并到现有预设'),'inject'));
    node.mode.value=mode;
    node.mode.parentElement.hidden=!presets.length;
    node.story.checked=story;
    node.note.textContent=note;
    let target=null,last=null,plan=null,pending=null,busy=false;
    const skipped=new Set();
    const choiceInputs=[];
    const raw=(tag,value)=>{
      const el=document.createElement(tag);
      el.dataset.noTranslate=''; el.textContent=value;
      return el;
    };
    if (choices) {
      node.choices.hidden=false;
      for (const row of choices.rows) {
        const line=document.createElement('label'), input=document.createElement('input');
        line.className='check'; input.type='checkbox'; input.value=String(row.id);
        input.checked=root.TAStore.sameId(row.id,choices.currentId);
        line.append(input,raw('span',row.scriptName || row.name || String(row.id)));
        node.choices.append(line);
        choiceInputs.push(input);
      }
    }

    function status(text='',kind='info') {
      node.status.textContent=text;
      node.status.dataset.kind=kind;
    }
    function renderLast(transaction) {
      last=transaction;
      node.last.parentElement.hidden=!last;
      node.last.textContent=last?t('stSync.last',{count:last.count,date:new Date(last.date).toLocaleString(document.documentElement.lang)}):'';
    }
    function invalidate() {
      plan=null;
      node.items.replaceChildren();
      node.preview.hidden=true;
      node.apply.disabled=true;
    }
    function recovery(error) {
      pending=null;
      node.recovery.hidden=!error;
      if (!error) return;
      invalidate(); renderLast(null);
      const user=error.user ?? node.user.value;
      target=null;
      if (error.users?.length) {
        node.user.replaceChildren(...error.users.map(name=>new Option(name,name)));
        node.user.value=user;
        node.user.parentElement.hidden=false;
      }
      node.preset.parentElement.hidden=true;
      node.location.textContent=[user,error.file].filter(Boolean).join(' · ');
      node.recover.hidden=!error.recovery;
      if (error.recovery) {
        pending={input:{path:node.path.value.trim(),user},revision:error.recovery.revision,
          committed:error.recovery.committed,file:error.file,count:error.recovery.count};
        node.recover.textContent=t(error.recovery.committed?'完成清理':'撤销中断的操作');
      }
      status(t(errors['recovery-needed'])+(pending?'':' '+t('无法自动恢复，请保留整个备份目录并手动核对文件。')),'error');
    }
    function clearProfile() {
      invalidate(); renderLast(null); recovery(null);
      target=null;
      node.user.replaceChildren();
      node.preset.replaceChildren();
      node.user.parentElement.hidden=node.preset.parentElement.hidden=node.storage.hidden=true;
      skipped.clear(); status();
    }
    function updateSelection() {
      plan?.refreshDependencies?.();
      const count=node.items.querySelectorAll('input:checked').length;
      node.apply.disabled=busy || !plan || !count;
      node.summary.textContent=t('stSync.selected',{count,total:node.items.childElementCount});
    }
    function settingName(kind,name,identifier,item) {
      if (item.scoped) return [t('角色专属贴纸正则'),identifier,name].join(' · ');
      switch (kind) {
        case 'customLabel': return t('stSync.customLabel',{label:name});
        case 'folderOverride': return t('stSync.folderOverride',{avatar:identifier,folder:name});
        case 'quickReplySet': return t('stSync.quickReplySet',{avatar:identifier,set:name});
        case 'fallbackExpression': return t('stSync.fallback',{label:name});
        case 'filterAvailable': return t('stSync.filterAvailable',{state:t(name==='true'?'启用过滤':'停用过滤')});
        case 'enableExtension': return t('启用酒馆快捷回复扩展');
        default: return name;
      }
    }
    function renderPlan(items) {
      const list=document.createDocumentFragment(), occurrences=new Map();
      const kit=items.filter(item=>item.group==='story'), changed=kit.filter(item=>item.state!=='unchanged');
      const rows=items.filter(item=>item.group!=='story');
      if (kit.length) rows.push({
        group:'story',key:'story',path:'extensions/quilvori-story/',name:'quilvori-story',
        state:!changed.length?'unchanged':changed.length===kit.length && changed.every(row=>row.state==='create')?'create':'update',
      });
      plan.keys=new Map();
      const controls=[], confirmed=new Set();
      for (const item of rows) {
        const {key,name,path,state,identifier,group,replaceCard,kind,requires,conflicts}=item;
        const consent=!!conflicts?.length || !!(replaceCard && requires);
        const line=document.createElement('label'), input=document.createElement('input');
        line.className='check'; line.dataset.state=state;
        if (kind) line.dataset.settingKind=kind;
        // Plan keys can change when another file is selected. Keep the user's
        // exclusions on a rescan, even if an earlier item has disappeared.
        const labelKey=JSON.stringify([path,kind,identifier ?? name,kind==='quickReplySet' ? name : null]);
        const index=occurrences.get(labelKey) || 0;
        occurrences.set(labelKey,index+1);
        const identity=labelKey+index;
        input.type='checkbox'; input.value=key;
        plan.keys.set(key,group==='story'?changed.map(item=>item.key):[key]);
        input.disabled=state==='unchanged';
        input.checked=!input.disabled && !replaceCard && !consent && !skipped.has(identity);
        input.onchange=()=>{
          if (consent) {
            if (input.checked) confirmed.add(key);
            else confirmed.delete(key);
          }
          if (input.checked) skipped.delete(identity);
          else skipped.add(identity);
          updateSelection();
        };
        const badge=document.createElement('span'), details=raw('span',settingName(kind,name,identifier,item) || path);
        badge.className='st-sync-state'; badge.textContent=t(states[state]);
        if (name && name!==path) details.append(raw('small',path));
        const hint=requires && state!=='unchanged' && raw('small','');
        if (hint) details.append(hint);
        controls.push({key,input,requires,hint,identity,state,consent,kind});
        if (item.quickDisabled && kind==='quickReplySet') details.append(raw('small',t(quickOff)));
        if (item.scoped) {
          line.dataset.scoped='';
          if (item.manual) details.append(raw('small',t(manualScope)));
          if (item.migrations.length) details.append(raw('small',t(migrate)+' '+item.migrations.join(' · ')));
          if (consent) {
            const warning=raw('small',t(conflict)+' '+conflicts.join(' · '));
            warning.dataset.kind='error';
            details.append(warning);
          }
        }
        if (group==='story') {
          line.dataset.group=group;
          details.append(raw('small',t('整套安装，跳过一致的文件。')));
          for (const item of kit) details.append(raw('small',item.name+' · '+t(states[item.state])));
        }
        if (replaceCard) {
          const warning=raw('small',t('无法安全合并。勾选将覆盖整张角色卡，可能丢失当前聊天指向、收藏和扩展数据。'));
          warning.dataset.kind='error';
          details.append(warning);
        }
        line.append(input,details,badge);
        list.append(line);
      }
      plan.refreshDependencies=()=>{
        const available=new Set();
        for (const {key,input,requires,hint,identity,state,consent,kind} of controls) {
          const ready=!requires || requires.every(group=>group.some(id=>available.has(id)));
          if (hint) {
            hint.textContent=ready?'':t(kind?'请先勾选此设置所需的资源。':'请先勾选角色贴纸正则所需的全部图片。');
            input.disabled=!ready;
            if (!ready) confirmed.delete(key);
            input.checked=ready && (!consent || confirmed.has(key)) && !skipped.has(identity);
          }
          if (ready && (input.checked || state==='unchanged')) available.add(key);
        }
      };
      node.items.replaceChildren(list);
      node.preview.hidden=false;
      updateSelection();
    }
    function payload() {
      const result={files:[...files],regex:[...regex],presets,story:node.story.checked,
        mode:node.mode.value,presetFile:node.mode.value==='inject'?node.preset.value:''};
      if (expressionConfig!==undefined) result.expressionConfig=expressionConfig;
      if (quickReplyBindings!==undefined) result.quickReplyBindings=quickReplyBindings;
      if (clearDepthPrompt===true) result.clearDepthPrompt=true;
      if (choices) {
        const rows=choices.rows.filter((_,index)=>choiceInputs[index].checked);
        if (choices.type==='regex') result.regex.push(...root.TAFormats.regexToExport(rows));
        else for (const row of rows) {
          const path='QuickReplies/'+root.TAStBundle.quickReplyFilename(row.name);
          result.files.push({path,bytes:new TextEncoder().encode(JSON.stringify(root.TAFormats.qrToExport(row),null,2))});
        }
      }
      return result;
    }
    function checked(result) {
      if (result?.ok!==true) throw result;
      return result;
    }
    async function preview() {
      invalidate();
      if (!node.recovery.hidden) return status(t(errors['recovery-needed']),'error');
      node.preset.parentElement.hidden=!(target && presets.length && node.mode.value==='inject');
      if (!target) return status(t('themeST.needPath'));
      if (!node.preset.parentElement.hidden && !node.preset.value) {
        return status(t(node.preset.options.length>1?'请选择要合并的酒馆预设。':'此用户还没有预设，请切换到独立酒馆预设。'));
      }
      const data=payload();
      if (!data.files.length && !data.regex.length && !presets.length && !data.story &&
          !data.expressionConfig && !data.quickReplyBindings) return status(t('请至少选择一项同步内容。'));
      const result=checked(await bridge.stSyncPlan(target,data));
      plan={data,revision:result.revision,items:result.items};
      renderLast(result.last);
      renderPlan(result.items);
      const summary=result.items.some(item=>item.state!=='unchanged')?t('仅写入勾选项。取消勾选即可保留原内容。'):t('所有内容已一致。');
      status([summary,...notices(result.items,t)].join(' '));
    }
    async function inspect(user=node.user.value) {
      recovery(null);
      const path=node.path.value.trim(), presetFile=node.preset.value;
      const same=target?.path===path && target.user===user;
      if (!same) clearProfile();
      else { invalidate(); renderLast(null); target=null; }
      if (!path) return status(t('themeST.needPath'));
      const result=await bridge.stSyncInspect({path,user});
      const choose=['choose-user','unknown-user'].includes(result?.code);
      if (!choose) checked(result);
      node.user.replaceChildren(...(choose?[new Option(t('themeST.chooseProfile'),'')]:[]),
        ...result.users.map(name=>new Option(name,name)));
      node.user.parentElement.hidden=false;
      if (choose) return status(t(errors[result.code]));
      node.user.value=result.user;
      target={path,user:result.user};
      node.storage.hidden=profile.remember(target);
      renderLast(result.last);
      node.preset.replaceChildren(new Option(t('选择预设文件'),''),...result.presets.map(name=>new Option(name,name)));
      if (same && result.presets.includes(presetFile)) node.preset.value=presetFile;
      else if (result.presets.length===1) node.preset.value=result.presets[0];
      await preview();
    }
    async function during(action,writing=false) {
      if (busy) return;
      busy=true;
      dialog.setAttribute('aria-busy','true');
      const focused=document.activeElement;
      const controls=dialog.querySelectorAll('input:enabled,button:enabled,select:enabled');
      for (const el of controls) el.disabled=true;
      status(t(writing?'正在写入酒馆文件…':'正在扫描酒馆文件…'));
      try { await action(); }
      catch (error) {
        invalidate();
        if (error?.code==='recovery-needed') {
          if (target && !error.recovery) {
            // A failed write can leave a recoverable journal. Ask the main
            // process to authenticate it before offering any operation.
            const current=await bridge.stSyncInspect(target).catch(()=>null);
            if (current?.recovery) return recovery(current);
          }
          return recovery(error);
        }
        if (error?.code==='invalid-backup') renderLast(null);
        const key=errors[error?.code] || errors[writing?'write-failed':'read-failed'];
        const hint=error?.code==='invalid-backup'?' '+t('无法自动恢复，请保留整个备份目录并手动核对文件。'):'';
        status(t(key)+hint+(error?.file?' · '+error.file:''),'error');
      } finally {
        for (const el of controls) el.disabled=false;
        busy=false; updateSelection();
        dialog.setAttribute('aria-busy','false');
        if (dialog.contains(focused) && !focused.disabled) focused.focus({preventScroll:true});
      }
    }
    function notify(operation, message, result) {
      const {rollback,target,details,recovering}=operation;
      const event=recovering ? result?'酒馆同步恢复成功':'酒馆同步恢复失败' :
        rollback ? result?'酒馆回滚成功':'酒馆回滚失败' : result?'酒馆同步成功':'酒馆同步失败';
      const action=recovering ? recovering.committed?'完成清理':'撤销中断的操作' : rollback?'上次同步明细':'本次选择';
      const detail=[message,t('stSync.receiptTarget',{user:target.user}),target.path,t(action),details].join('\n');
      root.TAUI.toast(message,{kind:result?'success':'error',title:t(event),
        category:'storage',event,detail,host:toasts,showDetails:true,syncChanges:details,
        syncRevision:!rollback && result?.count ? result.last?.revision : undefined});
    }
    async function write(rollback,recovering=null) {
      const selected=rollback ? [] : Array.from(node.items.querySelectorAll('input:checked'),el=>plan.keys.get(el.value)).flat();
      // Capture the reviewed revision before inspect() replaces the plan. A rollback may be
      // requested from another editor, so never describe it using that editor's current plan.
      const operation={target:recovering?.input || target,rollback,recovering,details:recovering
        ? [t('stSync.affected',{count:recovering.count}),recovering.file].filter(Boolean).join('\n')
        : rollback ? root.TASystemMessagePanel?.previousSync(last.revision) || t('未找到上次同步的明细。')
        : receipt(plan.items,selected,settingName,t)};
      let result;
      try {
        result=checked(rollback ? await bridge.stSyncRollback(operation.target,
          recovering ? {recover:recovering.revision} : {revision:last.revision})
          : await bridge.stSyncApply(target,plan.data,{revision:plan.revision,selected}));
      } catch (error) {
        const message=t(errors[error?.code] || errors['write-failed'])+(error?.file?' · '+error.file:'');
        notify(operation,message);
        throw error;
      }
      let message=recovering ? t('恢复完成。') : t(rollback?'stSync.rolledBack':'stSync.synced',{count:result.count});
      if (!rollback) {
        const chosen=new Set(selected);
        const changed=plan.items.filter(item=>chosen.has(item.key) && item.state!=='unchanged');
        const sets=changed.filter(item=>item.path.startsWith('QuickReplies/')).length;
        const bindings=changed.filter(item=>item.kind==='quickReplySet').length;
        if (sets || bindings) message+=' '+t('stSync.quickSaved',{sets,bindings});
        message=[message,...notices(plan.items,t)].join(' ');
      }
      invalidate();
      if (result.cleanup) message+=' '+t('清理未完成，请检查列出的路径')+' · .quilvori-st-sync/';
      notify(operation,message,result);
      try { await inspect(operation.target.user); }
      catch (error) {
        // A failed follow-up scan cannot turn a committed write into a failure.
        invalidate();
        if (error?.code==='recovery-needed') {
          recovery(error);
          return status(message+' '+node.status.textContent,'error');
        }
        message+=' '+t(errors[error?.code] || errors['read-failed'])+(error?.file?' · '+error.file:'');
      }
      status(message,'success');
    }
    node.path.oninput=clearProfile;
    node.path.onkeydown=event=>{ if (event.key==='Enter') { event.preventDefault(); node.refresh.click(); } };
    node.refresh.onclick=()=>during(()=>inspect());
    node.browse.onclick=()=>during(async()=>{
      const path=await bridge.themePick();
      if (!path) return status(t('themeST.canceled'));
      node.path.value=path;
      await inspect('');
    });
    node.user.onchange=()=>during(()=>inspect());
    node.mode.onchange=node.preset.onchange=()=>during(preview);
    node.story.onchange=node.choices.onchange=()=>during(preview);
    node.apply.onclick=()=>during(()=>write(false),true);
    node.rollback.onclick=()=>during(()=>write(true),true);
    node.recover.onclick=()=>{ if (pending) return during(()=>write(true,pending),true); };
    node.close.onclick=()=>{ dialog.close(); dialog.remove(); };
    dialog.oncancel=event=>{ if (busy) event.preventDefault(); };
    dialog.onclose=()=>dialog.remove();
    clearProfile();
    document.body.append(dialog);
    dialog.showModal();
    if (saved.path) during(()=>inspect(saved.user));
    else { status(t('themeST.needPath')); node.path.focus(); dialog.setAttribute('aria-busy','false'); }
    return dialog;
  }
  root.TAStSyncPanel={open,receipt};
})(globalThis);
