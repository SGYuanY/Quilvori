(function(root) {
  'use strict';
  const label=key=>root.TAUI.esc(root.TAUI.t(key));
  const authored=value=>root.TAUI.esc(value ?? '');
  const display=value=>Array.isArray(value)?value.join('\n'):value ?? '';

  function fields(host, original, proposed, isNew) {
    const locks=isNew?[]:root.TAFormats.lockedFields(original.lockedFields);
    const rows=Object.entries(proposed).filter(([key])=>!locks.includes(key));
    host.innerHTML=rows.map(([key,value])=>`<fieldset data-review-field="${key}">
      <legend><label class="check"><input type="checkbox" data-select data-field="${key}" checked>
        ${label(root.NIJANAI.CARD_FIELDS[key])}</label></legend>
      ${isNew?'':`<label class="field">${label('写入方式')}<select data-mode="${key}">
        <option value="append">${label('追加到原内容末尾')}</option><option value="replace">${label('替换该栏位')}</option>
      </select></label>`}
      ${isNew && key==='name'?`<label class="field">${label('角色名')}<input data-card-name data-no-translate value="${authored(value)}"></label>`:''}
      ${key==='tags'?value.map((tag,i)=>`<label class="check"><input type="checkbox" data-select data-tag="${i}" checked>
        <span data-no-translate>${authored(tag)}</span></label>`).join(''):''}
      <div class="extract-diff">${isNew?'':`<div><small>${label('原稿')}</small><pre data-no-translate>${authored(display(original[key]))}</pre></div>`}
        <div><small>${label('应用后')}</small><pre data-after data-no-translate></pre></div></div></fieldset>`).join('');
    const lockedSkipped=Object.keys(proposed).filter(key=>locks.includes(key)).map(field=>
      ({target:'character',field,id:original.id,reason:'只读锁已开启',action:'set'}));
    if(lockedSkipped.length)root.TAWorkLocks.skipped(host,{lockedSkipped},{card:original});
    return () => {
      const values={...proposed}, choices={};
      for (const row of host.querySelectorAll('[data-review-field]')) {
        const key=row.dataset.reviewField, enabled=row.querySelector('[data-field]').checked;
        const mode=row.querySelector('[data-mode]')?.value || 'replace';
        const choice={mode};
        if (key==='tags') {
          choice.tags=[];
          for (const input of row.querySelectorAll('[data-tag]')) {
            const tag=values.tags[Number(input.dataset.tag)];
            const existing=mode==='append' && root.TAExtractFields.hasTag(original.tags,tag);
            input.parentElement.hidden=!!existing;
            input.disabled=!enabled || !!existing;
            if (!existing && input.checked) choice.tags.push(tag);
          }
        }
        if (key==='name' && isNew) values.name=row.querySelector('[data-card-name]').value.trim();
        if (enabled) choices[key]=choice;
      }
      const patch=root.TAExtractFields.patch(original,values,choices);
      for (const row of host.querySelectorAll('[data-review-field]')) {
        const key=row.dataset.reviewField;
        row.querySelector('[data-after]').textContent=display(patch[key] ?? original[key]);
      }
      return patch;
    };
  }

  function dialogFor(title, opener, formMarkup) {
    const ui=root.TAUI, model=root.NIJANModel, {t}=ui;
    const dialog=document.createElement('dialog');
    dialog.className='publication-dialog extract-dialog';
    dialog.setAttribute('aria-labelledby','extract-title');
    dialog.innerHTML=`<header><h2 id="extract-title">${label(title)}</h2>
      <button class="btn" type="button" data-x="close">${label('关闭')}</button></header>
      <fieldset class="extract-input studio-stack" data-x="form">${formMarkup}</fieldset>
      <p data-x="hint" class="help" aria-live="polite"></p>
      <div class="extract-actions"><button type="button" class="btn" data-x="settings" hidden>${label('设置')}</button>
        <button type="button" class="btn btn-primary" data-x="run">${label('生成预览')}</button>
        <button type="button" class="btn" data-x="stop" hidden>${label('停止')}</button></div>
      <section data-x="review" hidden><div class="extract-actions">
        <button type="button" class="btn" data-x="all">${label('全选')}</button>
        <button type="button" class="btn" data-x="none">${label('全不选')}</button>
        <output data-x="count" aria-live="polite"></output></div><div class="studio-stack" data-x="items"></div></section>
      <footer><p role="status" data-x="status"></p>
        <button type="button" class="btn btn-primary" data-x="apply" hidden>${label('应用所选内容')}</button></footer>`;
    document.body.append(dialog);
    const get=key=>dialog.querySelector('[data-x="'+key+'"]');
    let hooks, controller, readSelection, saving=false, inSettings=false;
    function updateSelection() {
      if (!readSelection) return;
      const {fields:patch,entries}=readSelection(), fieldCount=Object.keys(patch).length;
      const content=[...Object.values(patch).flat(),...entries.flatMap(row=>[row.content,...row.keys,...row.secondaryKeys])].join('\n');
      const {tokens}=root.TAContext.estimate(content);
      get('count').textContent=t('extract.selection',{fields:fieldCount,entries:entries.length,tokens});
      get('apply').disabled=saving || !fieldCount && !entries.length;
    }
    function refresh() {
      const error=hooks.problem(), configured=model.configured();
      get('hint').textContent=[...(!configured?[t('先在设置里连接，并选一个模型。')]:[]),...(error?[t(error)]:[])].join(' ');
      get('settings').hidden=configured;
      get('form').disabled=!!controller || saving;
      get('run').disabled=!!controller || saving || !configured || !!error;
      get('stop').hidden=!controller;
      get('close').disabled=saving;
      get('review').inert=saving;
      get('review').hidden=get('apply').hidden=!readSelection;
      updateSelection();
    }
    function invalidate() {
      readSelection=null;
      get('items').replaceChildren(); get('status').textContent='';
      refresh();
    }
    function report(error) {
      if (dialog.open) get('status').textContent=t(error.message==='资料库已变化，请重新打开。'?'sync.staleWork':error.message);
    }
    function start(actions) {
      hooks=actions;
      get('form').addEventListener('input',invalidate);
      get('form').addEventListener('change',invalidate);
      get('items').addEventListener('input',updateSelection);
      get('items').addEventListener('change',updateSelection);
      for (const key of ['all','none']) get(key).onclick=()=>{
        for (const item of get('items').querySelectorAll('[data-select]')) item.checked=key==='all';
        updateSelection();
      };
      get('settings').onclick=()=>{
        inSettings=true;dialog.close();
        ui.openSettings({returnFocus:()=>{
          inSettings=false;
          if (!opener.isConnected) {dialog.remove();return null;}
          dialog.showModal();refresh();return get('run').disabled ? get('close') : get('run');
        }});
      };
      get('run').onclick=async()=>{
        if (saving || controller || hooks.problem() || !model.configured()) return;
        invalidate();
        const request=new AbortController();controller=request;
        refresh();get('status').textContent=t('正在等待模型…');
        try {
          hooks.check();
          const result=await hooks.request(request.signal);
          if (request.signal.aborted || !dialog.open) return;
          hooks.check();
          readSelection=hooks.preview(get('items'),result);get('status').textContent='';
        } catch (error) { if (!request.signal.aborted) report(error); }
        finally { controller=null;if (dialog.open) refresh(); }
      };
      get('stop').onclick=()=>{
        controller?.abort();get('status').textContent=t('已停止，原稿已保留。');
      };
      get('apply').onclick=async()=>{
        if (!readSelection || saving || controller || get('apply').disabled) return;
        saving=true;refresh();
        try {
          hooks.check();
          const selection=readSelection();
          const after=await hooks.commit(selection);
          dialog.close();after();ui.toast(t('已应用所选内容'),{kind:'success'});
        } catch (error) {report(error);}
        finally {saving=false;if (dialog.open) refresh();}
      };
      get('close').onclick=()=>dialog.close();
      dialog.oncancel=event=>{if (saving) event.preventDefault();};
      dialog.onclose=()=>{
        if (inSettings || dialog.open) return;
        controller?.abort();dialog.remove();
        if (opener.isConnected) opener.focus();
      };
      dialog.showModal();refresh();
      model.ready.then(()=>{if (dialog.open) refresh();});
    }
    return {dialog,get,start,invalidate,refresh,report};
  }
  root.TAExtractPanel={dialogFor,fields,label,authored};
})(globalThis);
