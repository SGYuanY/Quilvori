/* Local rules and a session-scoped undo for one committed set of edits. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI, store=()=>root.TAStore, core=()=>root.TACanonLint;
  const t=(key,vars)=>ui().t(key,vars), esc=value=>ui().esc(value), label=key=>esc(t(key));
  const identity=()=>root.TALibraryDB.identity();
  const undoKey='quilvori.canon-lint.undo.v1';
  const kinds={rename:'残留旧名',forbid:'违禁或冲突词',numeric:'数值一致'};
  const protectedLabels={locked:'只读锁已开启',speaker:'剧情分支使用了此角色名，请先核对说话人。',sticker:'贴纸指令只读',outlet:'出口宏只读'};
  let saved, draft, generation=0;

  function clear(){
    generation++;
    draft=undefined;
    remember(null);
  }

  function remember(value){
    saved=value;
    try{
      if(value)root.sessionStorage.setItem(undoKey,JSON.stringify(value));
      else root.sessionStorage.removeItem(undoKey);
      return true;
    }catch{
      try{root.sessionStorage.removeItem(undoKey);}catch{ /* Session storage is unavailable. */ }
      return false;
    }
  }
  function lastUndo(){
    if(saved===undefined){
      try{saved=JSON.parse(root.sessionStorage.getItem(undoKey) || 'null');}
      catch{saved=null;}
    }
    if(saved && (saved.library!==identity() || !Array.isArray(saved.receipt?.changes)))remember(null);
    return saved;
  }
  function sourceKey({card,book}){return JSON.stringify([identity(),store().idKey(card?.id),store().idKey(book?.id)]);}
  function appearances(select){
    const options=[];
    for(const doc of ui().state.lib.writingReferences || []){
      if(doc.category!=='appearance')continue;
      const group=document.createElement('optgroup');group.label=doc.name;
      for(const part of doc.parts){
        for(const raw of part.text.split(/\r\n?|\n/)){
          const line=raw.replace(/^\s*(?:[-*•]\s+)?/,'').trim();
          if(!line)continue;
          const label=part.label?.split(' → ').at(-1)?.trim();
          const labeled=doc.format==='json' && label && /^[+-]?\d/.test(line)?label+' '+line:line;
          const number=/^([^\d:：=＝，,。.!！?？\r\n]{1,60}?)[ \t]*[:：=＝]?[ \t]*([+-]?\d+(?:\.\d+)?)[ \t]*([\p{L}%°]*)(?:[，,。.!！?？;；](?!\d)|$)/u.exec(labeled);
          const named=/^[^:：]{1,60}[:：]\s*(.+)$/.exec(line);
          if(number && number[1].trim()){
            options.push({kind:'numeric',label:number[1].trim(),expected:number[2],unit:number[3]});
          }else options.push({kind:'rename',replace:named?.[1] || line});
          group.append(new Option(line,String(options.length-1)));
        }
      }
      if(group.childElementCount)select.append(group);
    }
    return options;
  }
  function describe(rule){
    if(rule.kind==='numeric')return rule.label+' = '+rule.expected+(rule.unit?' '+rule.unit:'');
    const value=rule.replace===undefined?'':' → '+rule.replace;
    return rule.find+value+(rule.note?' · '+rule.note:'')+
      (rule.wholeWord?' · '+t('完整词匹配'):'')+(rule.caseSensitive?' · '+t('区分字母大小写'):'');
  }
  function mount(host,selection){
    const key=sourceKey(selection()), {card}=selection();
    if(draft?.key!==key)draft={key,rules:[],notice:''};
    const state=draft, previous=lastUndo();
    host.dataset.noTranslate='';
    host.innerHTML=`<section class="paper canon-form">
      <div class="canon-heading"><div><h3>${label('设定铁律')}</h3><p class="help">${label('只在本机检查。添加规则后，逐项核对替换前后的原文。')}</p></div>
        <label class="canon-field"><span>${label('快速填入')}</span><select id="canon-prefill" data-no-translate>
          <option value="">${label('从卡名或外貌档案选择')}</option><option value="card">${label('用当前卡名作新称呼')}</option>
        </select></label></div>
      <form id="canon-rule">
        <div class="canon-fields">
          <label class="canon-field"><span>${label('检查规则')}</span><select id="canon-kind">${Object.entries(kinds).map(([value,key])=>`<option value="${value}">${label(key)}</option>`).join('')}</select></label>
          <label class="canon-field" data-literal><span>${label('查找原文')}</span><input id="canon-find" type="text" data-no-translate></label>
          <label class="canon-field" data-literal><span id="canon-replace-label">${label('替换为')}</span><input id="canon-replace" type="text" data-no-translate></label>
          <label class="canon-field" data-forbid hidden><span>${label('冲突说明（可选）')}</span><input id="canon-note" type="text" data-no-translate></label>
          <label class="canon-field" data-number hidden><span>${label('数值标签')}</span><input id="canon-label" type="text" data-no-translate></label>
          <label class="canon-field" data-number hidden><span>${label('正确数值')}</span><input id="canon-expected" type="text" inputmode="decimal" data-no-translate></label>
          <label class="canon-field" data-number hidden><span>${label('单位（可选）')}</span><input id="canon-unit" type="text" data-no-translate></label>
          <button type="submit" class="btn" id="canon-add">${label('添加规则')}</button>
        </div>
        <div class="canon-toggles" data-literal>
          <label class="check"><input type="checkbox" id="canon-case">${label('区分字母大小写')}</label>
          <label class="check"><input type="checkbox" id="canon-whole">${label('完整词匹配')}</label>
        </div>
      </form>
      <div id="canon-rules"></div>
      <div class="canon-toggles">
        <label class="check"><input type="checkbox" id="canon-quick" checked>${label('包含关联快捷回复')}</label>
        <label class="check"><input type="checkbox" id="canon-bar" checked>${label('检查状态栏（只读）')}</label>
        <button type="button" class="btn btn-primary" id="canon-scan">${label('运行铁律巡检')}</button>
        <button type="button" class="btn" id="canon-undo" hidden>${label('撤销本次批量修改')}</button>
      </div>
      <p id="canon-status" role="status" tabindex="-1"></p>
    </section>
    <div id="canon-review" class="canon-toggles" hidden>
      <label class="check"><input type="checkbox" id="canon-select-all">${label('全选可替换项')}</label>
      <output id="canon-count"></output>
      <button type="button" class="btn btn-primary" id="canon-apply">${label('应用所选替换')}</button>
    </div>
    <div id="canon-results"></div>`;
    const at=id=>host.querySelector('#canon-'+id);
    const kind=at('kind'), status=at('status'), results=at('results'), scan=at('scan');
    const toggle=at('select-all'), apply=at('apply'), undo=at('undo'), prefill=at('prefill');
    const options=appearances(prefill);
    const chosen=new Set();
    let matches=[], editable=[], busy=false;
    const current=()=>host.isConnected && key===sourceKey(selection()) && draft===state;
    function reset(){
      matches=[];editable=[];chosen.clear();results.replaceChildren();at('review').hidden=true;
      status.textContent='';
    }
    function updateKind(){
      host.querySelectorAll('[data-literal]').forEach(item=>{item.hidden=kind.value==='numeric';});
      host.querySelectorAll('[data-number]').forEach(item=>{item.hidden=kind.value!=='numeric';});
      host.querySelector('[data-forbid]').hidden=kind.value!=='forbid';
      at('replace-label').textContent=t(kind.value==='forbid'?'替换为（留空仅告警）':'替换为');
    }
    function paintRules(){
      const list=at('rules');list.replaceChildren();
      for(const rule of state.rules){
        const row=document.createElement('div');row.className='canon-rule';
        const type=document.createElement('strong'), text=document.createElement('span');
        type.textContent=t(kinds[rule.kind]);text.textContent=describe(rule);text.dataset.noTranslate='';
        const remove=document.createElement('button');remove.type='button';remove.className='btn btn-small';
        remove.textContent=t('删除规则');remove.dataset.canonRemove=rule.id;
        remove.onclick=()=>{
          state.rules.splice(state.rules.indexOf(rule),1);reset();paintRules();
          kind.focus();
        };
        row.append(type,text,remove);list.append(row);
      }
      scan.disabled=!card || !state.rules.length;
    }
    kind.onchange=updateKind;
    prefill.onchange=()=>{
      if(!prefill.value)return;
      const item=prefill.value==='card'?{kind:'rename',replace:card?.name || ''}:options[Number(prefill.value)];
      kind.value=item.kind;updateKind();
      for(const field of ['label','expected','unit','find','replace','note'])at(field).value=item[field] || '';
      at(item.kind==='numeric'?'label':'find').focus();prefill.value='';
    };
    at('rule').onsubmit=event=>{
      event.preventDefault();
      const rule={id:store().uid('rule'),kind:kind.value};
      if(rule.kind==='numeric'){
        for(const field of ['label','expected','unit'])rule[field]=at(field).value.trim();
      }else{
        rule.find=at('find').value;rule.caseSensitive=at('case').checked;rule.wholeWord=at('whole').checked;
        if(rule.kind==='rename' || at('replace').value)rule.replace=at('replace').value;
        if(rule.kind==='forbid')rule.note=at('note').value.trim();
      }
      try{
        if(rule.kind==='rename' && !rule.replace.trim())throw Error('canon.invalid');
        core().validate(rule);
      }catch{
        status.textContent=t('canon.invalid');return;
      }
      state.rules.push(rule);reset();paintRules();
      for(const field of ['label','expected','unit','find','replace','note'])at(field).value='';
      at(rule.kind==='numeric'?'label':'find').focus();
    };
    function paintCount(){
      toggle.checked=chosen.size>0 && chosen.size===editable.length;
      toggle.indeterminate=chosen.size>0 && !toggle.checked;
      toggle.disabled=!editable.length;
      at('count').textContent=t('canon.chosen',{chosen:chosen.size,total:editable.length});
      apply.disabled=!chosen.size;
    }
    function resultTitle(hit){
      const lib=ui().state.lib, byId=store().byId;
      const card=byId(lib.characters,hit.workId);
      if(hit.target==='statusBar')return [t('状态栏'),card?.name,hit.field].join(' · ');
      let type,work,sub,field;
      if(hit.target==='quickReply'){
        type=t('快捷回复');work=byId(lib.quickReplySets,hit.workId);
        sub=byId(work?.replies,hit.subId)?.label;
        field=t({label:'回复按钮文字',title:'回复提示标题',message:'回复消息'}[hit.field]);
      }else{
        const meta=root.TASearch.types[hit.target];
        type=t(meta.label);field=t(meta.fields[hit.field]);
        if(hit.target==='entry'){
          work=byId(lib.worldBooks,hit.workId);sub=byId(work?.entries,hit.subId)?.comment;
        }else work=card;
      }
      return [type,work?.name,sub,field+(hit.index==null?'':' ['+(hit.index+1)+']')].filter(Boolean).join(' · ');
    }
    function paintResults(){
      let offset=0;
      const more=document.createElement('button');
      more.type='button';more.className='btn';more.textContent=t('显示更多');
      function append(){
        more.remove();
        const list=document.createDocumentFragment();
        for(const hit of matches.slice(offset,offset+50)){
          const row=document.createElement('article');row.className='paper canon-hit';
          row.dataset.canonTarget=hit.target;row.dataset.canonField=hit.field;row.dataset.noTranslate='';
          const {prefix,suffix}=core().context(hit), title=resultTitle(hit);
          const rule=state.rules.find(rule=>store().sameId(rule.id,hit.ruleId));
          row.innerHTML=`<header><label class="check"><input type="checkbox" data-canon-match="${esc(hit.matchId)}"${hit.editable?'':' disabled'}><strong>${esc(title)}</strong></label>
            <small>${label(kinds[hit.kind])}${hit.editable?'':' · '+label(protectedLabels[hit.protection] || '仅告警')}</small></header>
            ${rule?.note?`<p>${esc(rule.note)}</p>`:''}
            <div class="canon-diff"><p>${esc(prefix)}<mark>${esc(hit.matched)}</mark>${esc(suffix)}</p>
              ${hit.replacement!=null?`<p>${esc(prefix)}<ins>${esc(hit.replacement)}</ins>${esc(suffix)}</p>`:''}</div>`;
          const box=row.querySelector('input');box.checked=chosen.has(hit.matchId);
          box.onchange=()=>{if(!hit.editable)return;if(box.checked)chosen.add(hit.matchId);else chosen.delete(hit.matchId);paintCount();};
          list.append(row);
        }
        offset+=50;
        results.append(list);if(offset<matches.length)results.append(more);
      }
      more.onclick=append;append();
      root.TAWorkLocks.skipped(results,matches,{...selection(),disabled:busy,retry:hit=>{
        // This tool runs entirely on the device. Rescan only the unlocked
        // destination, then let the author inspect the proposed replacements.
        state.retry={hit,quick:at('quick').checked,bar:at('bar').checked};
        ui().renderStage();
      }});
      at('review').hidden=!matches.length;paintCount();
    }
    toggle.onchange=()=>{
      chosen.clear();if(toggle.checked)for(const hit of editable)chosen.add(hit.matchId);
      for(const box of results.querySelectorAll('[data-canon-match]'))box.checked=chosen.has(box.dataset.canonMatch);
      paintCount();
    };
    at('quick').onchange=at('bar').onchange=reset;
    scan.onclick=()=>{
      reset();
      if(!current())return;
      const {card,book}=selection();
      if(!card)return;
      try{
        matches=core().scan(ui().state.lib,{cardId:card.id,bookId:book?.id ?? null,
          includeQuickReplies:at('quick').checked,includeStatusBar:at('bar').checked},state.rules);
        const retry=state.retry?.hit;
        if(retry){
          matches=matches.filter(hit=>hit.target===retry.target && store().sameId(hit.subId ?? hit.workId,retry.id) && hit.field===retry.field);
          delete state.retry;
        }
        editable=matches.filter(hit=>hit.editable);
        status.textContent=t('canon.summary',{total:matches.length,editable:editable.length});
        paintResults();
      }catch(error){status.textContent=t(error.message);}
    };
    async function save(revert){
      if(busy || !current())return;
      const epoch=generation,library=identity();
      busy=true;host.inert=true;
      try{
        if(!await ui().flush())throw Error('canon.stale');
        await root.TALibraryDB.assertCurrent();
        if(!current() || host.hidden || (revert && (previous!==lastUndo() || previous.key!==key)))throw Error('canon.stale');
        const lib=ui().state.lib;
        const change=revert?core().undo(lib,previous.receipt):core().apply(lib,matches,chosen);
        if(!change.scopes.length)return;
        await root.TAHistory.commitWorks(change.next,change.targets,{
          reason:t(revert?'撤销铁律替换前':'铁律批量替换前'),recordChanges:true,scopes:change.scopes,
        });
        if(epoch!==generation || library!==identity())return;
        const kept=remember(revert?null:{key,library,receipt:change.receipt});
        state.notice=t(revert?'已撤销本次批量修改。':'canon.applied',{count:change.receipt.count});
        if(!kept && !revert)state.notice+=' '+t('撤销记录仅在当前页面有效，刷新后将失效。');
        if(current())ui().renderStage();
      }catch(error){
        status.textContent=t(error.message);
      }finally{busy=false;host.inert=false;}
    }
    apply.onclick=()=>save(false);
    undo.hidden=previous?.key!==key;undo.onclick=()=>save(true);
    paintRules();
    status.textContent=card?state.notice:t('还没有角色卡可检查');state.notice='';
    if(state.retry){at('quick').checked=state.retry.quick;at('bar').checked=state.retry.bar;scan.onclick();}
  }
  root.TACanonLintPanel={mount,clear};
})(globalThis);
