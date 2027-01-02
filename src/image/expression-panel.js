(function(root) {
  'use strict';
  const identity=()=>root.TALibraryDB.identity();
  const entry=()=>document.querySelector('#stage [data-act="image-expressions"]');
  const reason='采纳所选表情';
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const changed=()=>fail('library-changed');
  const errors={
    'invalid-label':'标签无效，请检查路径字符、保留字、点、连字符、双花括号和长度。',
    'duplicate-label':'标签重复，已忽略大小写和 Unicode 写法差异。',
    'ambiguous-conflict':'同名项不唯一，请选择添加差分后缀或跳过。',
    'bad-reference':'已选参考图无效，请重新选择或清除。',
    'no-profile':'请选择已保存的生图配置，或打开绘卷工坊新建。',
    'no-selection':'请先选择要生成的表情。',
    'no-output':'请勾选可采纳的表情。',
    'empty-name':'请填写表情包名称。',
    'invalid-pack':'请先修正标记有误的图片。',
    'missing-target':'请先选择目标角色和世界书。',
    'export-conflict':'关联作品的导出文件冲突，请改用差分后缀或新建表情包。',
  };
  const errorKey=code=>Object.hasOwn(errors,code)?errors[code]:root.TAImageStudioPanel.errorKey(code);
  const statuses={pending:'等待生成',running:'正在生成',done:'已完成',failed:'生成失败',skipped:'已跳过'};
  const outcomes={add:'新增',replace:'覆盖',variant:'差分后缀',skip:'跳过'};
  let current;

  function refresh() {
    const stage=document.getElementById('stage'), scroll=stage.scrollTop;
    const opened=entry()?.closest('details')?.open;
    root.TAUI.renderStage();
    const button=entry(), details=button?.closest('details');
    if (opened && details) details.open=true;
    stage.scrollTop=scroll;
    (stage.querySelector('#st-bundle') || stage).dispatchEvent(new CustomEvent('quilvori:stickers-changed',{bubbles:true}));
    button?.focus({preventScroll:true});
  }

  // A pack can be shared. Never roll back a later binding, a copied instruction
  // or a hand-edited rule, even if the image bytes still match.
  function connections(lib,id) {
    const matches=row=>root.TAStore.sameId(row.stickerPackId,id);
    return {
      cards:lib.characters.filter(matches).map(row=>row.id),
      books:lib.worldBooks.filter(matches).map(row=>row.id),
      entries:lib.worldBooks.flatMap(book=>book.entries.filter(row=>row.workSource && matches(row.workSource)).map(row=>[book.id,row])),
      scripts:lib.regexScripts.filter(row=>row.workSource && matches(row.workSource)),
    };
  }

  function changes(lib,next) {
    const rows=[];
    for (const key of ['stickerPacks','characters','worldBooks','regexScripts']) {
      // Linking may rebuild an unchanged book. A pack-only edit keeps its
      // own before/after bytes without consuming a manuscript history slot.
      for (const [index,after] of next[key].entries()) {
        const before=lib[key][index];
        if (!root.TAStore.sameValue(before,after)) rows.push({key,before,after});
      }
    }
    return structuredClone(rows);
  }

  const targets=(rows,field)=>rows.filter(row=>row.before && row.key!=='stickerPacks').map(row=>[row.key,row[field]]);
  function offerUndo({epoch,packId,rows,relations,previousPack,kind,owner,ids}) {
    const {TAUI:ui,TAStore:store,TAHistory:history}=root;
    const saved=targets(rows,'before');
    async function undo() {
      if (epoch!==identity() || ids.some(id=>id==null)) changed();
      const snapshots=await Promise.all(ids.map(id=>history.get(id)));
      for (const [index,[kind,before]] of saved.entries()) {
        const row=snapshots[index];
        if (!row || row.kind!==kind || row.reason!==reason || !store.sameId(row.id,before.id) ||
            !store.sameValue(row.value,before)) changed();
      }
      const lib=ui.state.lib, next={...lib};
      if (epoch!==identity() || !store.sameValue(relations,connections(lib,packId)) ||
          !store.sameValue(store.byId(lib[kind],owner.id),owner)) changed();
      if (previousPack && !store.sameValue(store.byId(lib.stickerPacks,previousPack.id),previousPack)) changed();
      for (const {key,before,after} of rows) {
        const live=store.byId(next[key],after.id);
        if (!store.sameValue(live,after)) changed();
        if (key==='regexScripts' && !before && lib.characters.some(card=>store.sameId(card.statusBar?.scriptId,after.id))) changed();
        if (key==='worldBooks') {
          const added=after.entries.filter(entry=>!store.byId(before.entries,entry.id)).map(entry=>entry.id);
          if (added.length && root.TAEntryImpact.referencesEntries(lib,after.id,added,ui.state.replyReference)) changed();
        }
        next[key]=before?next[key].map(row=>row===live?before:row):next[key].filter(row=>row!==live);
      }
      const restore=snapshots.length?{seq:ids[0],entity:snapshots[0].entity}:undefined;
      await history.commitWorks(next,targets(rows,'after'),{reason:'撤销本次采纳',historyRequired:true,recordChanges:true,restore});
      if (epoch===identity()) {
        refresh(); ui.toast(ui.t('已撤销本次采纳。'),{kind:'success'});
      }
    }
    ui.toast(ui.t('表情已采纳。'),{kind:'success',id:'image-expression-undo',duration:15000,action:{
      label:ui.t('撤销本次采纳'),onClick:()=>undo().catch(()=>{
        ui.toast(ui.t('作品、素材或快照已变化，无法直接撤销。'),{kind:'warning'});
      }),
    }});
  }

  function open({collection,targetId,otherId,opener}={}) {
    if (current?.task.restore()) return;
    current?.close();
    const ui=root.TAUI, {esc,t}=ui, store=root.TAStore, engine=root.TAImageExpressions;
    const client=root.TAImageClient, craft=root.TAImagePromptCraft, tools=root.TAWorkEditorTools;
    const epoch=identity(), route=ui.state.route, lib=ui.state.lib;
    const world=collection==null?route==='lore':collection==='worldBooks';
    const kind=world?'worldBooks':'characters', other=world?'characters':'worldBooks';
    const selection=()=>ui.state.sel[world?'book':'character'], initial=selection();
    const owner=structuredClone(store.byId(lib[kind],targetId ?? initial));
    if (!owner) {ui.toast(t('先选定一张卡或一本书'),{kind:'warning'}); return;}
    const original=structuredClone(store.byId(lib.stickerPacks,owner.stickerPackId));
    const linked=world?root.TAWorkRelations.readers(lib,owner.id):[];
    const preferred=otherId ?? (world?(linked.length===1?linked[0].id:null):root.TAEntryImpact.cardBook(owner));
    const options=lib[other], duplicates=root.TAWorkRelations.duplicateNames(options);
    const docs=structuredClone(lib.writingReferences || []), visual=new Set(craft.visualReferences(docs));
    const sources=[...visual,...docs.filter(row=>!visual.has(row))];
    const label=key=>esc(t(key)), icon=name=>root.TAWorkspace.icon(name);
    const button=(key,text,cls='btn-small',symbol='')=>`<button type="button" class="btn ${cls}" data-ix="${key}">${symbol?icon(symbol):''}${label(text)}</button>`;
    const field=(text,control,cls='')=>`<label class="is-field ${cls}"><span>${label(text)}</span>${control}</label>`;
    const input=(key,attrs='')=>`<input data-ix="${key}" data-no-translate autocomplete="off" spellcheck="false" ${attrs}>`;
    const area=(key,rows)=>`<textarea data-ix="${key}" data-no-translate autocomplete="off" rows="${rows}" maxlength="65536"></textarea>`;
    const option=(id,text,raw=false)=>`<option value="${esc(id)}"${raw?' data-no-translate':''}>${raw?esc(text):label(text)}</option>`;
    const select=(key,items)=>`<select data-ix="${key}">${items.map(([id,name])=>option(id,name)).join('')}</select>`;
    const check=(key,text)=>`<label class="is-check">${input(key,'type="checkbox"')}<span>${label(text)}</span></label>`;
    const appearance='ST 立绘表情差分', chibi='Q 版聊天贴纸';
    const dialog=document.createElement('dialog');
    dialog.className='image-studio expression-panel';
    dialog.setAttribute('aria-labelledby','ix-title');
    dialog.innerHTML=`
      <header class="is-heading">
        <span class="is-mark">${icon('characters')}</span>
        <div><h2 id="ix-title">${label('AI 批量生成表情/贴纸')}</h2><p data-no-translate>${esc(owner.name)}</p></div>
        ${button('minimize','收起到后台')}
        ${button('close','关闭','btn-small','close')}
      </header>
      <div class="is-scroll" data-ix="body">
        <div class="is-row">
          ${field('命名配置','<select data-ix="profile" data-no-translate></select>','is-grow')}
          ${button('config','AI 绘卷工坊','btn-small','settings')}
          ${field('表情样式',select('mode',[['sprites',appearance],['chibi',chibi]]),'is-grow ix-modes')}
          ${check('transparent','提示模型使用透明背景')}
        </div>
        <div class="is-workspace">
          <section class="is-stack is-compose">
            ${field(world?'目标角色':'目标世界书',`<select data-ix="target">${option('','不选用')}${options.map(row=>
              option(row.id,root.TAWorkPage.itemLabel(row,duplicates),true)).join('')}</select>`)}
            <div class="is-row is-middle">
              <figure class="ix-reference" data-ix="reference" hidden><img alt=""><figcaption data-no-translate></figcaption></figure>
              <div class="is-grow is-stack">
                ${field('参考图','<select data-ix="asset-source"></select>')}
                <div class="is-row">
                  ${button('use-current','用当前头像')}${button('upload','上传参考图','btn-small','plus')}
                  ${input('files','type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden')}
                  ${button('clear','清除参考图')}
                </div>
              </div>
            </div>
            <p class="is-note" data-ix="ref-note"></p>
            <details class="is-sources" data-ix="sources">
              <summary>${label('提炼素材')}<span data-ix="source-count"></span>${icon('chevron')}</summary>
              <div data-ix="checks" data-is="checks"></div>
            </details>
            <p class="is-note" data-ix="source-info" id="ix-source-info">
              <span data-ix="source-note"></span> <strong data-ix="source-total"></strong>
            </p>
            <div class="is-row is-middle">
              <h3 class="is-grow">${icon('studio')}${label('基础外观词')}</h3>
              ${button('craft','从外貌档案或设定提炼提示词','btn-small','quick')}
            </div>
            ${field('正向提示词',area('prompt',2))}
            <details class="is-extra"><summary>${label('表情叠加模板')} · ${label('负向提示词')}</summary>
              <div class="is-stack">${field('表情叠加模板',area('template',3))}${field('负向提示词',area('negative',2))}</div>
            </details>
            <h3>${icon('assets')}${label('表情选集')}<small data-ix="count"></small></h3>
            <div class="is-row">
              ${button('common','常用 6 表情')}${button('extended','情绪扩展 12 表情')}
              ${button('all','全部 28 标准表情')}${button('none','清空选择')}
            </div>
            <div class="ix-matrix" data-ix="matrix"></div>
            <div class="ix-custom" data-ix="custom-list"></div>
            <div class="is-row">
              ${field('自定义表情标签',input('custom','type="text"'),'is-grow')}
              ${button('add','添加标签','btn-small','plus')}
            </div>
          </section>
          <section class="is-stack is-proof" data-ix="proof">
            <div class="is-row is-middle"><h3 class="is-grow">${icon('focus')}${label('批量预览与采纳')}</h3>
              <span class="ix-mode" data-ix="mode-label"></span></div>
            <p class="is-note">${label('仅保留本轮预览。关闭前请采纳需要的图片。')}</p>
            <progress data-ix="progress" value="0" max="1" aria-label="${label('批量预览与采纳')}"></progress>
            <p class="is-note" data-ix="summary" aria-live="polite"></p>
            <div class="ix-grid" data-ix="review"></div>
            <div class="is-grid">
              ${field('写入表情包',select('destination',[...(original?[['current','当前表情包']]:[]),['new','新建并绑定']]))}
              ${field('表情模式',select('pack-mode',[['sprites','原生立绘差分'],['chat','聊天内嵌表情包'],['both','立绘和聊天同时启用']]))}
              ${field('输出档位',select('tier',[['standard','标准（≤ 1 MB）'],['compact','紧凑（≤ 500 KB）'],['original','原画质（最长边 1600 px）']]))}
              ${field('同名处理',select('strategy',[['variant','保留两张，添加差分后缀'],['replace','覆盖同名项'],['skip','跳过同名项']]))}
            </div>
            ${field('表情包名称',input('name','type="text"'))}
            ${check('link','同时生成/更新配套贴纸规则与显示正则')}
            <p class="is-note" data-ix="warning" role="alert" hidden></p>
          </section>
        </div>
      </div>
      <footer class="is-row is-middle">
        <p data-ix="status" class="is-grow" role="status" aria-live="polite"></p>
        ${button('stop','停止生成','btn-danger')}${button('generate','开始生成','btn-primary','quick')}
        ${button('adopt',reason,'btn-primary','checkmark')}
      </footer>`;

    const get=(key,node=dialog)=>node.querySelector(`[data-ix="${key}"]`);
    const consent=root.TAImageStudioPanel.sourceConsent(get,'ix-source-info');
    const value=key=>get(key).value, set=(key,v)=>{get(key).value=v??'';};
    const show=(key,visible)=>{(get(key).closest('label') || get(key)).hidden=!visible;};
    const status=(message='',tone='')=>{get('status').textContent=message; get('status').dataset.tone=tone;};
    const mounted=()=>dialog.open && dialog.isConnected;
    const items=new Map(), custom=new Set(), selected=new Set();
    let busy=false, controller, batch, stopped=false, dismiss, profile, reference, invalidReference=false;
    let character, avatar, mode='sprites', configDialog, tileSerial=0, promptReady=false;
    const task=root.TABgTaskTray.panel({dialog,opener,button:get('minimize'),label:'AI 批量生成表情/贴纸',route,
      target:route===(world?'lore':'characters')?owner:null,
      detail:()=>get('status').textContent || get('summary').textContent,close,guard:unchanged,
      onOpen(){
        if (!task.valid()) status(t('sync.staleWork'),'warning');
        (controller?get('stop'):!get('adopt').disabled?get('adopt'):get('prompt')).focus();
      }});
    const alive=()=>dialog.isConnected && (dialog.open || task.hidden) && epoch===identity();
    function live() {
      if (!alive()) changed();
      controller?.signal.throwIfAborted();
    }
    function unchanged() {
      const library=ui.state.lib;
      return alive() && store.sameValue(store.byId(library[kind],owner.id),owner) &&
        store.sameValue(store.byId(library.stickerPacks,owner.stickerPackId),original) &&
        (!character || store.sameValue(store.byId(library.characters,character.id),character) &&
          store.byId(library.assets,character.avatarAssetId)?.dataUrl===avatar) &&
        (reference?.id==null || store.byId(library.assets,reference.id)?.dataUrl===reference.source);
    }
    function checkTarget() {
      live();
      const expected=task.restoredId ?? initial;
      if (!task.valid() || ui.state.route!==route || store.idKey(selection())!==store.idKey(expected)) fail('sync.staleWork');
    }
    function close() {
      if (current?.dialog!==dialog) return;
      current=null; task.dispose();
      controller?.abort(); batch?.stop(); dismiss?.();
      if (configDialog?.open) root.TAImageStudioPanel.close();
      if (dialog.open) dialog.close();
      consent.close(); items.clear(); selected.clear(); reference=null; dialog.remove();
      if (!task.hidden) (opener?.isConnected?opener:entry())?.focus({preventScroll:true});
    }
    function minimizeState() {
      task.sync(controller,promptReady || [...items.values()].some(row=>row.output),!!dismiss || busy && (stopped || !controller));
    }
    function lock(working,canStop=false) {
      busy=working; get('body').inert=busy;
      dialog.setAttribute('aria-busy',String(busy));
      get('stop').disabled=!canStop; get('close').disabled=busy && !canStop;
      minimizeState(); actions();
    }
    async function run(action,canStop=false) {
      if (busy || dismiss || !mounted()) return;
      if (canStop) task.reset();
      controller=canStop?new AbortController():null;
      stopped=false;
      const focus=document.activeElement;
      status(); lock(true,canStop);
      if (canStop) get('stop').focus({preventScroll:true});
      try {
        if (canStop) checkTarget(); else live();
        await action(controller?.signal);
        if (canStop && alive()) {
          if (!task.valid()) status(t('sync.staleWork'),'warning');
          const detail=get('status').textContent;
          if (batch && batch.items.every(row=>row.status!=='done')) task.fail(detail);
          else task.finish(detail);
        }
      } catch (error) {
        if (!dialog.isConnected) return;
        if (epoch!==identity()) {close(); return;}
        const code=typeof error?.code==='string'?error.code:
          controller?.signal.aborted || error?.name==='AbortError'?'cancelled':error?.message;
        if (code==='work-locked' && error.lockedSkipped?.length) {
          status(root.TAWorkLocks.blocked(error.lockedSkipped).message,'error'); task.fail(get('status').textContent); return;
        }
        if (code==='connection-changed') consent.changed();
        if (code==='profile-changed') {
          await client.refresh();
          if (!alive()) return;
          profiles();
        }
        const message=code==='profile-changed'?(client.locked()?errorKey('credential-unavailable'):'生图配置已刷新，请核对后重试。'):errorKey(code);
        status(t(message),
          code==='cancelled'?'':code==='connection-changed'?'warning':'error');
        if (canStop) task.fail(get('status').textContent);
      } finally {
        batch=null; controller=null;
        if (alive()) lock(false);
        if (mounted()) {
          if (focus?.isConnected && dialog.contains(focus) && !focus.closest('[hidden]')) focus.focus({preventScroll:true});
          if (!dialog.contains(document.activeElement)) get('close').focus({preventScroll:true});
        }
      }
    }

    // The workshop itself is modal. Render its questions in the top layer,
    // including the exact same ambiguous-entry chooser as manual linking.
    function review(title,body='',content,confirm='确认',danger=false,blocked=false) {
      return new Promise(resolve=>{
        const box=document.createElement('dialog'), focus=document.activeElement;
        box.className='is-review ix-review'+(!confirm?' is-zoom':'');
        box.setAttribute('aria-labelledby','ix-review-title');
        box.innerHTML=`<h3 id="ix-review-title">${label(title)}</h3>${body?`<p data-no-translate>${esc(body)}</p>`:''}
          <div class="is-row">${button('back',confirm?'取消':'关闭','')}
            ${confirm?button('confirm',confirm,danger?'btn-danger':'btn-primary'):''}</div>`;
        if (content) box.lastElementChild.before(content);
        const finish=accepted=>{
          if (!dismiss) return;
          dismiss=null; box.close(); box.remove(); minimizeState();
          if (focus?.isConnected) focus.focus({preventScroll:true});
          resolve(accepted);
        };
        dismiss=()=>finish(false); minimizeState();
        box.oncancel=event=>{event.preventDefault(); event.stopPropagation(); finish(false);};
        get('back',box).onclick=dismiss;
        if (confirm) {
          get('confirm',box).disabled=blocked;
          get('confirm',box).onclick=()=>finish(true);
        }
        dialog.append(box); box.showModal();
      });
    }

    function profiles() {
      profile=client.active();
      const rows=client.profiles();
      get('profile').innerHTML=rows.map(row=>option(row.id,[row.name,row.config.model].filter(Boolean).join(' · '),true)).join('')
        || option('','新建配置');
      set('profile',profile?.id); get('profile').disabled=!rows.length;
      get('profile').title=get('profile').selectedOptions[0]?.textContent ?? '';
      referenceNote();
      if (!profile) status(t(errorKey(client.locked()?'credential-unavailable':'no-profile')),'warning');
    }
    get('profile').onchange=()=>run(async()=>{
      try {await client.select(value('profile')); live();}
      finally {if (mounted()) profiles();}
    });
    get('config').onclick=()=>run(async()=>{
      const ready=root.TAImageStudioPanel.open({mode:'asset',opener:get('config')});
      const box=document.querySelector('dialog.image-studio[open]:not(.expression-panel)');
      if (!box) return;
      configDialog=box;
      // The native close event is queued. Keep the outer operation busy until
      // its refresh has finished so it cannot erase a later adoption warning.
      const closed=new Promise(resolve=>box.addEventListener('close',function done(){
        if (box.isConnected) return;
        box.removeEventListener('close',done); resolve();
      }));
      await ready;
      if (box.open) {
        box.querySelector('[data-is="config"]').open=true;
        box.querySelector('[data-is="body"]').scrollTop=0;
        box.querySelector('[data-is="name"]').focus({preventScroll:true});
      }
      await closed;
      configDialog=null;
      if (!mounted() || epoch!==identity()) return;
      await client.refresh();live();profiles();
    });

    const assets=lib.assets.filter(item=>/^data:image\/(?:png|jpeg|webp);base64,/i.test(item.dataUrl));
    get('asset-source').innerHTML=option('','从素材库选图')+assets.map(row=>option(row.id,row.name,true)).join('');
    function referenceNote() {
      const plan=profile && reference && engine.referencePlan(profile.config);
      const code=invalidReference?'bad-reference':plan && !plan.supported?plan.code:'';
      const note=get('ref-note');
      note.textContent=code?t(errorKey(code)):plan?t('参考模式')+' · ':'';
      if (plan && !code) {
        const method=document.createElement('span');
        if (plan.mode==='character_reference') method.textContent=t('精准角色参考');
        else if (plan.mode==='img2img') method.textContent=t('图生图');
        else {method.dataset.noTranslate=''; method.textContent=plan.mode;}
        note.append(method);
      }
      note.dataset.referenceMode=plan?.mode || '';
      note.dataset.tone=code?'error':'';
      note.dataset.code=code || ''; note.hidden=!note.textContent;
      show('clear',!!reference || invalidReference);
      actions();
    }
    function paintReference() {
      const box=get('reference'), image=box.querySelector('img');
      if (reference) image.src=reference.dataUrl; else image.removeAttribute('src');
      box.querySelector('figcaption').textContent=reference?.name ?? '';
      box.hidden=!reference; referenceNote();
    }
    async function useReference(item) {
      reference=null; invalidReference=!!item; paintReference();
      if (!item) return;
      const {dataUrl,name,id}=item;
      const clean=await client.reference(dataUrl);
      live();
      reference={dataUrl:clean,name,id,source:dataUrl}; invalidReference=false;
      paintReference();
    }
    async function useAsset(id) {
      const asset=store.byId(ui.state.lib.assets,id);
      if (!asset) {invalidReference=true; reference=null; paintReference(); fail('bad-reference');}
      await useReference(asset);
    }
    const hasPortrait=()=>store.idKey(character?.avatarAssetId)!==undefined;
    get('asset-source').onchange=()=>run(async()=>{
      const id=value('asset-source'); set('asset-source','');
      if (id!=='') await useAsset(id);
    });
    get('use-current').onclick=()=>run(()=>useAsset(character.avatarAssetId));
    get('clear').onclick=()=>run(()=>useReference(null));
    get('upload').onclick=()=>get('files').click();
    get('files').onchange=()=>run(async()=>{
      const [file]=get('files').files; set('files','');
      if (!file) return;
      // A new but unreadable upload must never submit the previous portrait.
      reference=null; invalidReference=true; paintReference();
      if (file.size>16*1024*1024) fail('too-large');
      const dataUrl=root.TAImageAdapters.dataUrl(new Uint8Array(await file.arrayBuffer()));
      live(); await useReference({name:file.name,dataUrl});
    });

    const checks=get('checks');
    async function portrait() {
      character=world?structuredClone(store.byId(ui.state.lib.characters,value('target'))):owner;
      avatar=store.byId(ui.state.lib.assets,character?.avatarAssetId)?.dataUrl;
      checks.innerHTML=(character?.description?check('description','角色描述'):'')+sources.map(row=>
        `<label class="is-check"><input type="checkbox" data-writing="${esc(row.id)}"><span data-no-translate>${esc(row.name)}</span></label>`).join('');
      if (get('description')) get('description').checked=true;
      consent.count();
      show('use-current',hasPortrait());
      show('sources',!!checks.childElementCount); show('craft',!!checks.childElementCount);
      show('source-info',!!checks.childElementCount);
      get('sources').open=!!sources.length || root.NIJANModel.configured();
      if (hasPortrait()) await useAsset(character.avatarAssetId);
      else await useReference(null);
    }
    get('craft').onclick=()=>run(async signal=>{
      const expectedConnection=consent.capture();
      if (character && !store.sameValue(store.byId(ui.state.lib.characters,character.id),character)) fail('sync.staleWork');
      const fields=get('description')?.checked?['description']:[];
      const writingReferences=Array.from(checks.querySelectorAll('[data-writing]:checked'),node=>{
        const row=store.byId(sources,node.dataset.writing);
        if (!row || !store.sameValue(store.byId(ui.state.lib.writingReferences,row.id),row)) fail('sync.staleWork');
        return row;
      });
      status(t('正在提炼提示词…'));
      const result=await craft.craft({character,fields,writingReferences,signal,expectedConnection});
      live(); promptReady=true; set('prompt',result.prompt); set('negative',result.negativePrompt);
      status(t(result.source==='local'?'已在本机拼装提示词，可继续修改。':'提示词已提炼，可继续修改。'),'ok');
    },true);

    function actions() {
      get('generate').disabled=busy || !!get('ref-note').dataset.code || !profile || !selected.size;
      get('adopt').disabled=busy || ![...selected].some(label=>items.get(label)?.accepted);
    }
    const chosen=()=>[...selected].map(label=>items.get(label));
    function updateProgress() {
      const rows=chosen();
      const count=state=>rows.filter(row=>row.status===state).length;
      const done=count('done'), failed=count('failed'), skipped=count('skipped');
      const progress=get('progress');
      progress.max=rows.length || 1; progress.value=done+failed+skipped;
      get('summary').textContent=t('image.expressionProgress',{done,total:rows.length,failed,skipped});
      get('count').textContent=t('image.expressionCount',{count:rows.length,limit:engine.maxItems});
      actions();
    }
    const destination=()=>value('destination')==='current'?original:null;
    const plan=rows=>engine.plan(rows.map(item=>item.label),destination(),value('strategy'));
    function describeImpact(impact) {
      const names=rows=>rows.map(row=>row.name+' (#'+row.id+')').join(' · ');
      return [t('导出名将改变，以下作品会受到影响。'),
        impact.renames.map(({from,to})=>from+' → '+to).join(' · '),
        impact.cards.length && t('目标角色')+' · '+names(impact.cards),
        impact.books.length && t('目标世界书')+' · '+names(impact.books),
        impact.lockedSkipped?.length?root.TAWorkLocks.blocked(impact.lockedSkipped).message:
        impact.conflict?t(errors['export-conflict']):
        impact.blocked?t('部分规则已手改或无法确认归属。请保留原导出名，改用差分后缀或新建包。'):
        impact.updates.length && t('确认后将同步更新这些作品的自动贴纸规则和正则。')].filter(Boolean).join('\n');
    }
    function paintPlan() {
      const rows=chosen(), warning=get('warning');
      warning.hidden=true; warning.textContent='';
      for (const {tile} of rows) {
        get('file',tile).textContent=''; get('conflict',tile).textContent='';
        get('previous',tile).hidden=true; get('previous',tile).textContent='';
        get('conflict',tile).hidden=true;
        delete get('conflict',tile).dataset.conflict;
      }
      try {
        const candidates=rows.filter(row=>row.accepted || !row.output && row.status==='pending');
        const planned=plan(candidates);
        for (const row of planned) {
          const {tile}=items.get(row.label), badge=get('conflict',tile);
          badge.hidden=false; badge.dataset.conflict=row.status; badge.textContent=t(outcomes[row.status]);
          get('file',tile).textContent=row.file;
          if (row.previous && row.previous!==row.file) {
            const previous=get('previous',tile);
            previous.hidden=false; previous.textContent=t('image.existingFile',{file:row.previous});
          }
        }
        const impact=previewImpact(ui.state.lib,destination(),planned);
        if (impact) {
          warning.hidden=false; warning.dataset.noTranslate=''; warning.dataset.tone=impact.blocked?'error':'warning';
          warning.textContent=describeImpact(impact);
        }
      } catch (error) {
        warning.hidden=false; warning.textContent=t(errorKey(error.code)); warning.dataset.tone='error';
      }
      actions();
    }
    function paintTile(row) {
      const {tile,output}=row, zoom=get('zoom',tile);
      tile.dataset.status=row.status; tile.dataset.code=row.code ?? '';
      const info=get('state',tile), failed=row.status==='failed';
      info.textContent=t(statuses[row.status]); info.dataset.tone=failed?'error':row.status==='done'?'ok':'';
      const message=get('message',tile);
      const prior=output && ['skipped','failed'].includes(row.status);
      message.textContent=[failed?t(errorKey(row.code)):'',prior?t('这次重试未完成，仍可采纳上一张图。'):''].filter(Boolean).join(' ');
      message.hidden=!message.textContent;
      get('retry',tile).hidden=row.status==='pending' || row.status==='running';
      get('accept',tile).checked=!!row.accepted;
      get('accept',tile).closest('label').hidden=!output;
      zoom.hidden=!output;
      if (output) {
        const image=zoom.querySelector('img');
        if (image.getAttribute('src')!==output.dataUrl) image.src=output.dataUrl;
        zoom.title=root.TAImageStudioPanel.metrics(output);
      } else zoom.querySelector('img').removeAttribute('src');
    }
    function createItem(name) {
      const tile=document.createElement('article');
      const id='ix-expression-'+(++tileSerial);
      tile.className='ix-tile'; tile.dataset.item=name;
      tile.setAttribute('aria-labelledby',id);
      tile.innerHTML=`<div class="is-row is-middle"><b class="is-grow ix-title" id="${id}" data-no-translate>${esc(name)}</b>
        <span class="ix-status" data-ix="state"></span></div>
        <button type="button" data-ix="zoom" class="ix-zoom" hidden><span hidden>${label('放大预览')}</span><img alt=""></button>
        <p data-ix="message" class="is-note" hidden></p>
        <p data-ix="previous" class="ix-file" data-no-translate hidden></p>
        <div class="is-row is-middle"><span class="ix-badge" data-ix="conflict"></span>
          <span class="ix-file is-grow" data-ix="file" data-no-translate></span></div>
        <details class="is-extra"><summary>${label('单张微调')}</summary>
          ${field('专属提示词',area('tweak',2))}
          ${field('随机种子',input('seed',`type="number" min="0" max="4294967295" step="1" placeholder="${label('每次随机')}"`))}
        </details>
        <div class="is-row is-middle">${check('accept','选择采纳')}${button('retry','重试')}</div>`;
      // Keep translated verbs separate from literal, author-defined labels.
      for (const key of ['zoom','accept','retry']) {
        const control=get(key,tile);
        const verb=key==='accept'?control.nextElementSibling:key==='zoom'?control.firstElementChild:control;
        verb.id=id+'-'+key;
        control.setAttribute('aria-labelledby',verb.id+' '+id);
      }
      const row={label:name,tile,status:'pending',accepted:false};
      get('accept',tile).onchange=event=>{row.accepted=event.target.checked; paintPlan();};
      get('retry',tile).onclick=()=>generate(row);
      get('zoom',tile).onclick=()=>{
        const figure=document.createElement('figure');
        figure.innerHTML=`<img alt=""><figcaption data-no-translate>${esc(name)} · ${esc(get('zoom',tile).title)}</figcaption>`;
        figure.querySelector('img').src=row.output.dataUrl;
        return review('放大预览','',figure,null);
      };
      paintTile(row);
      return row;
    }
    function paintSelected() {
      for (const checkbox of dialog.querySelectorAll('[data-expression]')) checkbox.checked=selected.has(checkbox.dataset.expression);
      for (const name of selected) if (!items.has(name)) items.set(name,createItem(name));
      get('review').replaceChildren(...chosen().map(row=>row.tile));
      updateProgress(); paintPlan();
    }
    function maxedOut() {status(t('image.expressionLimit',{limit:engine.maxItems}),'warning');}
    function chip(name,standard) {
      const node=document.createElement('label');
      node.className='ix-chip'; node.title=name;
      if (!standard) node.dataset.noTranslate='';
      node.innerHTML=`<input type="checkbox" data-expression="${esc(name)}">
        <span${standard?'':' data-no-translate'}>${standard?label(engine.labelKey(name)):esc(name)}</span>`;
      node.querySelector('input').onchange=event=>{
        status();
        if (event.target.checked && selected.size===engine.maxItems) {
          event.target.checked=false; maxedOut(); return;
        }
        if (event.target.checked) selected.add(name); else selected.delete(name);
        paintSelected();
      };
      return node;
    }
    get('matrix').append(...engine.standard.map(name=>chip(name,true)));
    function preset(key) {
      selected.clear();
      for (const name of engine.presets[key] || []) selected.add(name);
      paintSelected(); status();
    }
    for (const key of ['common','extended','all','none']) get(key).onclick=()=>preset(key);
    get('add').onclick=()=>{
      try {
        const name=engine.validateLabel(value('custom'),[...engine.standard,...custom]);
        if (selected.size>=engine.maxItems || custom.size>=engine.maxItems) {maxedOut(); return;}
        const holder=document.createElement('div');
        holder.className='is-row is-middle';
        holder.innerHTML=button('remove','移除标签');
        holder.prepend(chip(name,false)); get('custom-list').append(holder);
        get('remove',holder).onclick=()=>run(async()=>{
          if (items.get(name)?.output && !await review('移除此标签也会清除对应预览，继续吗？',name,null,'移除标签',true)) return;
          live(); custom.delete(name); selected.delete(name); items.delete(name); holder.remove(); paintSelected();
        });
        custom.add(name); selected.add(name); set('custom',''); status(); paintSelected(); get('custom').focus();
      } catch (error) {status(t(errorKey(error.code)),'error');}
    };
    get('custom').onkeydown=event=>{
      if (event.key==='Enter' && !event.isComposing) {event.preventDefault(); get('add').click();}
    };

    const transparent=()=>mode==='chibi' && get('transparent').checked;
    const templates=new Map();
    const templateKey=()=>mode+'-'+transparent();
    function template() {set('template',templates.get(templateKey()) ?? engine.template(mode,transparent()));}
    get('template').oninput=()=>templates.set(templateKey(),value('template'));
    get('transparent').onchange=template;
    function layout(initialMode) {
      dialog.dataset.mode=mode; get('mode-label').textContent=t(mode==='chibi'?chibi:appearance);
      show('transparent',mode==='chibi');
      set('pack-mode',initialMode || (mode==='chibi'?'chat':'sprites'));
      template(); packSettings();
    }
    get('mode').onchange=()=>run(async()=>{
      const next=value('mode'); set('mode',mode);
      if (mode===next) return;
      if ([...items.values()].some(row=>row.output) && !await review('切换样式将清空当前预览，继续吗？','',null,'确认',true)) return;
      live();
      mode=next; set('mode',mode);
      for (const row of items.values()) {
        Object.assign(row,{status:'pending',accepted:false,code:'',output:null}); paintTile(row);
      }
      updateProgress(); layout();
    });
    function packSettings() {
      show('name',!destination());
      const linkable=value('pack-mode')!=='sprites' && !!store.byId(options,value('target'));
      show('target',world || value('pack-mode')!=='sprites');
      show('link',linkable);
      if (!linkable) get('link').checked=false;
      get('strategy').disabled=!destination();
      paintPlan();
    }
    get('pack-mode').onchange=get('destination').onchange=get('strategy').onchange=packSettings;
    get('target').onchange=()=>run(async()=>{
      get('link').checked=false; packSettings(); if (world) await portrait();
    });
    function generate(single) {
      return run(async signal=>{
        if (!profile) fail('no-profile');
        if (invalidReference) fail('bad-reference');
        const queue=single?[single]:chosen();
        if (!queue.length) fail('no-selection');
        const requests=queue.map(({label,tile})=>{
          const control=get('seed',tile);
          if (!control.validity.valid) fail('invalid-params');
          return {label,prompt:get('tweak',tile).value.trim(),seed:control.value===''?undefined:control.valueAsNumber};
        });
        if (!single && queue.some(row=>row.output) &&
            !await review('重新生成会替换已有预览，继续吗？','',null,'确认',true)) return;
        checkTarget();
        batch=engine.createBatch({
          config:profile.config,profileId:profile.id,revision:profile.revision,mode,transparent:transparent(),base:value('prompt').trim(),
          template:value('template').trim(),negativePrompt:value('negative').trim(),reference:reference?.dataUrl,signal,
          items:requests,onChange:item=>{
            if (!alive()) return;
            const row=items.get(item.label);
            row.status=item.status; row.code=item.code;
            if (item.output) {row.output=item.output; row.accepted=true;}
            paintTile(row); updateProgress(); status(get('summary').textContent);
            task.update(get('summary').textContent);
            if (mounted() && item.status==='running') {
              const grid=get('review'), tile=row.tile.getBoundingClientRect(), bounds=grid.getBoundingClientRect();
              if (tile.top<bounds.top || tile.bottom>bounds.bottom) grid.scrollTop+=tile.top-bounds.top;
            }
          },
        });
        for (const row of queue) {row.status='pending'; row.code=''; paintTile(row);}
        updateProgress();
        if (matchMedia('(max-width:830px)').matches) get('proof').scrollIntoView({block:'start'});
        if (single) await batch.retry(single.label,requests[0]); else await batch.run();
        live(); paintPlan();
        const failed=queue.some(row=>row.status==='failed');
        if (batch.halt) {
          const auth=batch.halt.code==='auth-failed';
          status(t(auth?'鉴权失败，批量生成已停止。请检查密钥和权限后逐张重试。':
            '服务限流或暂不可用，批量生成已停止。请稍后逐张重试。')+' '+get('summary').textContent,auth?'error':'warning');
        } else status(stopped?t('已停止生成，已完成的图片仍可采纳。'):get('summary').textContent,failed?'warning':'ok');
        if (!single) get('review').scrollTop=0;
      },true);
    }
    get('generate').onclick=()=>generate();
    get('stop').onclick=()=>{
      task.reset(); stopped=true; minimizeState();
      if (batch) batch.stop(); else controller?.abort();
      get('stop').disabled=true;
    };

    function sharedReview(content,impact) {
      const note=document.createElement('div');
      note.dataset.ix='impact'; note.dataset.noTranslate='';
      for (const text of describeImpact(impact).split('\n')) {
        const line=document.createElement('p'); line.textContent=text; note.append(line);
      }
      content.append(note);
      const choices=document.createElement('div'); choices.className='is-row';
      choices.innerHTML=button('keep-variant','改用差分后缀')+button('keep-new','新建包保留原别名');
      for (const [key,field,choice] of [['keep-variant','strategy','variant'],['keep-new','destination','new']]) {
        get(key,choices).onclick=()=>{
          dismiss(); set(field,choice);
          if (impact.blocked) {
            get('link').checked=false;
            if (choice==='variant') set('pack-mode',original.mode);
          }
          packSettings();
        };
      }
      content.append(choices);
    }
    // Use the same selected packs, native expressions and scoped rules as
    // the default ST export, including a pack inherited through a book.
    function checkExports(library,packId) {
      for (const card of library.characters) {
        const book=store.byId(library.worldBooks,root.TAEntryImpact.cardBook(card));
        const packs=[card.stickerPackId,book?.stickerPackId].filter(id=>store.idKey(id)!==undefined);
        if (!packs.some(id=>store.sameId(id,packId))) continue;
        const regexScripts=library.regexScripts.filter(({workSource:s})=>s?.stickerPackId!=null &&
          store.sameId(s.characterId,card.id) && (s.bookId==null || store.sameId(s.bookId,book?.id))).map(s=>s.id);
        const assets=new Set((card.expressionAssetIds || []).map(id=>store.byId(library.assets,id)).filter(Boolean));
        const expressions=Array.from(assets,asset=>asset.id);
        try {
          const records=root.TAStBundle.plan(library,card,book,{name:root.TAStBundle.portableStem(card.name,'character'),
            packs,expressions,regexScripts,quickReplies:[],worldFile:true});
          const stems=new Set();
          for (const {image} of records) if (image) {
            const file=root.TAStBundle.expressionFilename(image);
            const {stem}=tools.stickerKeys(file,file);
            if (stems.has(stem)) fail('export-conflict');
            stems.add(stem);
          }
        } catch {fail('export-conflict');}
      }
    }

    function previewImpact(library,pack,planned) {
      const impact=engine.packImpact(library,pack,planned);
      if (!impact || impact.blocked) return impact;
      const updated={...pack,mode:value('pack-mode'),stickers:engine.stickersFor(pack,planned)};
      const stickerPacks=library.stickerPacks.map(row=>store.sameId(row.id,pack.id)?updated:row);
      try {checkExports(engine.applyRules({...library,stickerPacks},impact),pack.id);}
      catch {return {...impact,blocked:true,conflict:true};}
      return impact;
    }

    async function adopt() {
      checkTarget();
      const library=ui.state.lib, revision=ui.editingRevision(), pack=destination();
      const target=store.byId(library[other],value('target')), outputMode=value('pack-mode');
      const link=get('link').checked && outputMode!=='sprites';
      if (link && !target) fail('missing-target');
      const snapshot=structuredClone(target);
      const name=pack?pack.name:value('name').trim();
      if (!pack && !name) fail('empty-name');
      const accepted=chosen().filter(row=>row.output && row.accepted);
      const planned=plan(accepted), writes=planned.filter(row=>row.status!=='skip');
      if (!planned.length) fail('no-output');
      const packId=pack?.id ?? store.uid('pack');
      const impact=previewImpact(library,pack,planned);
      const relations=structuredClone(connections(library,packId));
      function guard() {
        checkTarget();
        if (library!==ui.state.lib || ui.editingRevision()!==revision ||
            !store.sameValue(store.byId(library.stickerPacks,packId),pack) ||
            !store.sameValue(connections(library,packId),relations) ||
            (impact && !store.sameValue(impact,previewImpact(library,pack,planned))) ||
            (link && !store.sameValue(store.byId(library[other],target.id),snapshot))) fail('sync.staleWork');
      }
      guard();
      const replaced=writes.filter(row=>row.status==='replace').length;
      const summary=t('image.expressionConfirm',{added:writes.length-replaced,
        variants:writes.filter(row=>row.status==='variant').length,replaced,skipped:planned.length-writes.length});
      if (!writes.length) {status(summary,'warning'); return;}
      const content=document.createElement('div');
      content.className='is-stack';
      const names=[owner.name,name,link?target.name:''].filter(Boolean);
      content.innerHTML=`<b data-no-translate>${esc(names.join(' · '))}</b>
        <p>${esc(get('destination').selectedOptions[0].textContent)} · ${esc(get('pack-mode').selectedOptions[0].textContent)} · ${esc(get('tier').selectedOptions[0].textContent)}</p>
        ${link?`<p>${label('同时生成/更新配套贴纸规则与显示正则')}</p>`:''}`;
      if (impact) sharedReview(content,impact);
      const confirm=impact?.updates.length?'确认覆盖并同步自动规则':reason;
      if (!await review('确认采纳表情',summary,content,confirm,replaced>0,impact?.blocked) || impact?.blocked) return;
      guard(); status(t('正在压缩表情…'));
      const images=await engine.compress(writes.map(row=>items.get(row.label).output),value('tier'));
      guard();
      const stickers=engine.stickersFor(pack,writes,images);
      if (tools.inspectStickers(stickers).some(row=>row.error)) fail('invalid-pack');
      if (stickers.reduce((n,image)=>n+(image.dataUrl.length-image.dataUrl.indexOf(',')-1)*.75,0)>root.TAStBundle.maxBytes) fail('too-large');
      const updated={...pack,id:packId,name,mode:outputMode,stickers};
      const packs=library.stickerPacks;
      let next={...library,stickerPacks:pack?packs.map(row=>store.sameId(row.id,packId)?updated:row):[...packs,updated]};
      if (!pack) next[kind]=library[kind].map(row=>store.sameId(row.id,owner.id)?{...row,stickerPackId:packId}:row);
      if (impact) next=engine.applyRules(next,impact);
      const alreadyLinked=impact?.updates.some(item=>store.sameId(item.characterId,world?target?.id:owner.id) &&
        store.sameId(item.bookId,world?owner.id:target?.id));
      const createLink=link && !alreadyLinked;
      const changeMode=!!pack && pack.mode!==outputMode;
      if (createLink || changeMode) {
        const author=store.byId(next[kind],owner.id),partner=store.byId(next[other],target?.id);
        next=await tools.linkStickers(updated,world?partner:author,world?author:partner,
          {library:next,link:createLink,changeMode,prompt:review});
        if (next===false) {status(); return;}
      }
      if (pack) checkExports(next,packId);
      guard();
      const rows=changes(library,next);
      if (!rows.length) {status(t('与当前稿相同'));return;}
      const after=structuredClone(connections(next,packId));
      const approved=structuredClone(store.byId(next[kind],owner.id));
      await root.TAHistory.commitWorks(next,targets(rows,'before'),{reason,recordChanges:true,historyRequired:true});
      if (epoch!==identity()) return;
      const ids=targets(rows,'after').map(([collection,row])=>root.TAHistory.snapshotSeq(store.byId(next[collection],row.id)));
      close(); refresh();
      offerUndo({epoch,packId,rows,relations:after,previousPack:pack?null:original,kind,owner:approved,ids});
    }
    get('adopt').onclick=()=>run(adopt);
    get('close').onclick=close;
    dialog.oncancel=event=>{
      event.preventDefault();
      if (!busy || !get('stop').disabled) close();
    };
    dialog.onclose=()=>{if (!task.hidden && !dialog.open) close();};
    dialog.onkeydown=event=>{
      event.stopPropagation();
      if (event.key!=='Tab') return;
      const stops=ui.dialogTabStops(dialog.querySelector('dialog[open]') || dialog);
      if (stops.length && document.activeElement===(event.shiftKey?stops[0]:stops.at(-1))) {
        event.preventDefault(); (event.shiftKey?stops.at(-1):stops[0]).focus();
      }
    };
    current={dialog,close,task,running:()=>!!controller};
    set('target',store.byId(options,preferred)?.id);
    set('name',[owner.name,t('一套表情')].filter(Boolean).join(' · '));
    preset('common'); layout(original?.mode);
    document.body.append(dialog); dialog.showModal();
    return run(async()=>{
      await Promise.all([client.refresh(),root.NIJANModel.ready]); live();
      profiles(); consent.ready(); await portrait();
    });
  }

  root.TAImageExpressionPanel={open,running:()=>!!current?.running(),close:()=>current?.close()};
})(globalThis);
