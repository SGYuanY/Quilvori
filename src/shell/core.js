  // The four shell files share a single private scope in js/ui.js.
  // Routes, work bindings, notifications and library persistence.

  const ROUTES = [
    { id: 'home', mark: '01', label: '收藏室', eyebrow: 'HOME', title: '收藏室', search: false, blurb: 'blurb.home' },
    { id: 'resources', mark: '19', label: '资源目录', eyebrow: 'RESOURCES', title: '资源目录', search: false, blurb: '' },
    { id: 'themes', mark: '20', label: '主题工坊', eyebrow: 'THEMES', title: '主题工坊', search: false, blurb: '' },
    { id: 'studio', mark: '02', label: 'AI 创作', eyebrow: 'STUDIO', title: 'AI 创作', search: false, blurb: 'blurb.studio' },
    { id: 'sections', mark: '03', label: '段落预设', eyebrow: 'SECTIONS', title: '段落预设', search: false, blurb: 'blurb.sections' },
    { id: 'characters', mark: '04', label: '角色卡', eyebrow: 'CARD V2', title: '角色卡', englishTitle: 'Characters', search: true, placeholder: '搜角色、标签', blurb: 'blurb.characters' },
    { id: 'personas', mark: '21', label: 'persona.titlePage', eyebrow: 'PERSONAS', title: 'persona.titlePage', search: false, blurb: '' },
    { id: 'lore', mark: '05', label: '世界书', eyebrow: 'LORE', title: '世界书', englishTitle: 'World Books', search: true, placeholder: '搜条目、关键词', blurb: 'blurb.lore' },
    { id: 'prompts', mark: '06', label: 'chatPreset.pageTitle', eyebrow: 'PRESETS', title: 'chatPreset.pageTitle', englishTitle: 'Chat Presets', search: true, placeholder: '搜预设、规则块', blurb: 'blurb.prompts' },
    { id: 'groups', mark: '07', label: '群聊卡司', eyebrow: 'CAST', title: '群聊卡司', search: true, placeholder: '搜群名', blurb: 'blurb.groups' },
    { id: 'chat', mark: '08', label: '聊天阅览', eyebrow: 'READING', title: '聊天阅览', search: true, placeholder: '搜聊天标题', blurb: 'blurb.chat' },
    { id: 'assets', mark: '09', label: '素材库', eyebrow: 'ASSETS', title: '素材库', search: true, placeholder: '搜素材名', blurb: 'blurb.assets' },
    { id: 'regex', mark: '10', label: '正则脚本', eyebrow: 'REGEX', title: '正则脚本', search: true, placeholder: '搜脚本', blurb: 'blurb.regex' },
    { id: 'quick', mark: '11', label: '快捷回复', eyebrow: 'QUICK', title: '快捷回复', search: true, placeholder: '搜回复', blurb: 'blurb.quick' },
    { id: 'timeline', mark: '12', label: '剧情手记', eyebrow: 'JOURNAL', title: '剧情手记', search: true, placeholder: '搜注记、情节', blurb: '在本机规划情节或标记聊天原文。SillyTavern 的作者注另在聊天中配置，用于向模型注入提示。' },
    { id: 'graph', mark: '13', label: '角色关系图', eyebrow: 'GRAPH', title: '角色关系图', search: false, blurb: 'blurb.graph' },
    { id: 'check', mark: '14', label: '人设一致性检查', eyebrow: 'CHECK', title: '人设一致性检查', search: false, blurb: 'blurb.check' },
    { id: 'script', mark: '15', label: '群聊剧本', eyebrow: 'SCRIPT', title: '群聊剧本', search: true, placeholder: '搜剧本、台词', blurb: 'blurb.script' },
    { id: 'backup', mark: '16', label: '整库备份', eyebrow: 'BACKUP', title: '整库备份', search: false, blurb: 'blurb.backup' },
    { id: 'memory', mark: '17', label: 'HTML 记忆', eyebrow: 'MEMORY', title: 'HTML 记忆', search: false, blurb: 'blurb.memory' },
    { id: 'tutorial', mark: '18', label: '使用教学', eyebrow: 'GUIDE', title: '使用教学', search: false, blurb: 'blurb.tutorial' },
  ];

  const state = {
    lib: null,
    route: 'home',
    query: '',
    persistent: true,
    fresh: false,
    save: 'saved',
    timer: null,
    lab: '“雨还在下。”她把杯子转正。',
    sel: {},
  };

  let views = {};
  let boundWork = null;

  function bindWork(collection, item) {
    boundWork = {collection,item,library:state.lib};
  }
  function guardWorkEvent(event) {
    if (!boundWork || boundWork.library === state.lib) return;
    // These actions read the current library when invoked and revalidate after
    // their picker/dialog completes. Their page can safely survive a replacement.
    if(event.type==='click' && event.target.closest?.('[data-current-library]'))return;
    const {collection,item,library} = boundWork;
    if (collection && library[collection] === state.lib[collection] && (!item || TAStore.byId(state.lib[collection],item.id) === item)) {
      boundWork.library = state.lib;
      return;
    }
    // An async adoption or restore can replace the records still captured by
    // this page's field, chip, gallery or toolbar handlers.
    event.preventDefault();
    event.stopImmediatePropagation();
    renderStage();
    toast(root.TAI18n.t('资料库已变化，请重新打开。'),{kind:'warning'});
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function toast(message, options = {}) {
    const host = options.host || document.getElementById('toasts');
    const messages = root.TASystemMessagePanel;
    const value = messages?.clean(String(message || '')) ?? String(message || '');
    if (!value.trim()) return;
    const t = (text) => root.TAI18n ? root.TAI18n.t(text) : text;
    const kind = options.kind || (/失败|错误|未能|不支持|超时/.test(value) ? 'error' : /^已|成功|完成/.test(value) ? 'success' : 'info');
    const title = (options.title && (messages?.clean(options.title) ?? options.title)) || t({ success: '好了', error: '出了点问题', warning: '请留意', info: '小提醒' }[kind] || '提示');
    const archived = messages?.toast(value, title, kind, options);
    if (!host) return;
    const icon = root.TAWorkspace?.icon(kind === 'success' ? 'checkmark' : kind === 'error' ? 'tutorial' : 'studio') || '';
    const positions = () => new Map([...host.children].map((item) => [item, item.getBoundingClientRect().top]));
    const shift = (before) => before.forEach((top, item) => {
      if (!item.isConnected || item.classList.contains('toast-leaving')) return;
      const distance = top - item.getBoundingClientRect().top;
      if (distance && !matchMedia('(prefers-reduced-motion: reduce)').matches) item.animate([{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    [...host.children].filter((item) => options.id ? item.dataset.toastId === options.id : item.dataset.message === value).forEach((item) => item.dismissToast?.(true));
    const before = positions();
    const node = document.createElement('div');
    node.className = `toast toast-${['success', 'error', 'warning', 'info'].includes(kind) ? kind : 'info'}`;
    node.dataset.message = value;
    if (options.showDetails) node.dataset.noTranslate = '';
    if (archived) node.dataset.messageId = archived.id;
    if (options.id) node.dataset.toastId = options.id;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    node.innerHTML = `<span class="toast-symbol" aria-hidden="true">${icon}</span><div class="toast-content"><strong class="toast-title"></strong><p class="toast-message"></p><div class="toast-actions"></div></div><button type="button" class="toast-close" aria-label="${esc(t('关闭提示'))}">${root.TAWorkspace?.icon('close') || '×'}</button><span class="toast-track" aria-hidden="true"><i></i></span>`;
    node.querySelector('.toast-title').textContent = title;
    const body = node.querySelector('.toast-message'); body.textContent = value;
    const actions = node.querySelector('.toast-actions');
    let leaving = false;
    const duration = Math.max(kind === 'error' ? 8000 : 0, options.duration || Math.min(15000, Math.max(options.action ? 10000 : 5600, value.length * 65)));
    const dismiss = (immediate = false) => {
      if (leaving) return; leaving = true;
      node.inert = true;
      progress.cancel(); node.classList.add('toast-leaving');
      const remove = () => { const prior = positions(); node.remove(); shift(prior); };
      if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) remove(); else setTimeout(remove, 200);
    };
    node.dismissToast = dismiss;
    node.querySelector('.toast-close').onclick = () => dismiss();
    if (options.action?.label && typeof options.action.onClick === 'function') {
      const action = document.createElement('button'); action.type = 'button'; action.className = 'toast-action'; action.textContent = options.action.label;
      action.onclick = () => {
        if (leaving) return;
        dismiss();
        options.action.onClick();
      };
      actions.appendChild(action);
    }
    if ((kind === 'error' || options.showDetails) && archived) {
      const details = document.createElement('button');
      details.type = 'button'; details.className = 'toast-action'; details.dataset.toastDetails = '';
      details.textContent = t('查看详情');
      details.onclick = () => { if (!leaving) { dismiss(); messages.open(archived.id); } };
      actions.append(details);
    }
    if (value.length > 96) {
      const expand = document.createElement('button'); expand.type = 'button'; expand.className = 'toast-expand'; expand.textContent = t('展开'); expand.setAttribute('aria-expanded', 'false');
      expand.onclick = () => { const on = body.classList.toggle('expanded'); expand.textContent = t(on ? '收起' : '展开'); expand.setAttribute('aria-expanded', String(on)); if (on) progress.pause(); };
      actions.appendChild(expand);
    }
    if (!actions.childElementCount) actions.remove();
    host.appendChild(node);
    const progress = node.querySelector('.toast-track i').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration, easing: 'linear', fill: 'forwards' });
    progress.onfinish = () => dismiss();
    node.onpointerenter = () => progress.pause();
    const resume = () => { if (!leaving && !node.matches(':hover') && !node.contains(document.activeElement) && !body.classList.contains('expanded')) progress.play(); };
    node.onpointerleave = resume;
    node.addEventListener('focusin', () => progress.pause());
    node.addEventListener('focusout', () => requestAnimationFrame(resume));
    shift(before);
    [...host.children].filter((item) => !item.classList.contains('toast-leaving')).slice(0, -3).forEach((item) => item.dismissToast?.());
    return { close: dismiss, element: node };
  }

  function dialogTabStops(modal) {
    const selector = 'button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"]';
    return [...modal.querySelectorAll(selector)].filter(node =>
      node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[hidden],[inert]') &&
      node.getClientRects().length && getComputedStyle(node).visibility === 'visible'
    ).sort((a, b) => (a.tabIndex || Number.MAX_SAFE_INTEGER) - (b.tabIndex || Number.MAX_SAFE_INTEGER));
  }

  function ask({ title, body, actions, swipe, content }) {
    return new Promise((resolve) => {
      const host = document.getElementById('modal-root');
      const opener = document.activeElement;
      const authored = body?.matches?.('p[data-no-translate]');
      host.classList.add('show');
      host.innerHTML = `<div class="modal paper" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
        <h3 id="confirm-dialog-title">${esc(title)}</h3>
        <p>${authored ? '' : esc(body)}</p>
        ${swipe ? `<div class="swipe" data-swipe="${esc(swipe)}"><i class="swipe-knob"></i><span>${esc(swipe)}</span></div>` : ''}
        <div class="row">${actions.map((action) => `<button type="button" class="btn ${action.kind || ''}" data-act="${esc(action.id)}">${esc(action.label)}</button>`).join('')}</div>
      </div>`;
      if (authored) host.querySelector('.modal > p').replaceWith(body);
      if (content?.childElementCount) {
        host.querySelector('.modal').classList.add('integrity-dialog');
        host.querySelector('.modal > p').after(content);
      }
      const finish = (value) => {
        host.onclick = host.onkeydown = null;
        host.classList.remove('show');
        host.innerHTML = '';
        if (opener?.isConnected) opener.focus({preventScroll:true});
        resolve(value);
      };
      host.onclick = (event) => { if (event.target === host) finish(null); };
      host.onkeydown = (event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        }
      };
      host.querySelectorAll('[data-act]').forEach((button) => {
        button.onclick = () => finish(button.dataset.act);
      });
      const track = host.querySelector('.swipe');
      if (track) {
        const knob = track.querySelector('.swipe-knob');
        let dragging = false;
        let origin = 0;
        const limit = () => Math.max(24, track.clientWidth - knob.offsetWidth - 6);
        knob.onpointerdown = (event) => {
          dragging = true;
          origin = event.clientX - knob.offsetLeft;
          try { knob.setPointerCapture(event.pointerId); } catch (error) { /* synthetic events have no pointer */ }
        };
        knob.onpointermove = (event) => {
          if (!dragging) return;
          const x = Math.max(3, Math.min(limit(), event.clientX - origin));
          knob.style.left = `${x}px`;
          track.classList.toggle('ready', x > limit() * 0.82);
        };
        knob.onpointerup = () => {
          if (!dragging) return;
          dragging = false;
          const x = parseFloat(knob.style.left) || 0;
          if (x > limit() * 0.82) finish('yes');
          else { knob.style.left = '3px'; track.classList.remove('ready'); }
        };
      }
      if (root.TAI18n) root.TAI18n.localize(host);
      dialogTabStops(host)[0]?.focus();
    });
  }

  function flyPlane(from) {
    if (!from) return;
    const plane = document.createElement('span');
    plane.className = 'plane';
    plane.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 17 L29 6 L18 28 L14 18 Z" fill="#7aa2ff"/><path d="M14 18 L29 6 L16 16 Z" fill="#ff4f9a"/></svg>';
    const rect = from.getBoundingClientRect();
    plane.style.left = `${rect.left + rect.width / 2}px`;
    plane.style.top = `${rect.top}px`;
    document.body.appendChild(plane);
    requestAnimationFrame(() => plane.classList.add('gone'));
    setTimeout(() => plane.remove(), 800);
  }

  function assetById(id) {
    return TAStore.byId(state.lib.assets,id);
  }
  // Very long data URLs block Chromium's image requests during layout. Keep a
  // short URL for each mounted image; exports continue to read the stored bytes.
  const previewUrls=new Map();
  let previewSweep=false;
  function sweepPreviews(){
    if(previewSweep || !previewUrls.size)return;
    previewSweep=true;
    queueMicrotask(()=>{
      previewSweep=false;
      const mounted=new Set();
      for(const img of document.images){const src=img.getAttribute('src');if(src?.startsWith('blob:'))mounted.add(src);}
      const background=document.getElementById('chat-paper')?.dataset.previewBlob;
      if(background)mounted.add(background);
      for(const [source,url] of previewUrls)if(!mounted.has(url)){URL.revokeObjectURL(url);previewUrls.delete(source);}
    });
  }
  function imageUrl(asset){
    const source=asset?.dataUrl || '';
    if(typeof source!=='string' || !/^data:/i.test(source))return '';
    if(source.length<32768 || !URL.createObjectURL)return source;
    let url=previewUrls.get(source);
    if(!url){
      const comma=source.indexOf(','), match=/^data:(image\/[\w.+-]+);base64$/i.exec(source.slice(0,comma));
      if(!match)return source;
      try{
        const payload=source.slice(comma+1);
        let bytes;
        if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(payload);
        else{
          const binary=atob(payload);bytes=new Uint8Array(binary.length);
          for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        }
        url=URL.createObjectURL(new Blob([bytes],{type:match[1]}));previewUrls.set(source,url);
      }catch{return source;}
    }
    sweepPreviews();return url;
  }
  const isPreviewBlob=(asset,url)=>url.startsWith('blob:') && previewUrls.get(asset?.dataUrl)===url;

  function charById(id) {
    return TAStore.byId(state.lib.characters,id);
  }

  function selected(list, id) {
    return TAStore.byId(list,id) || list?.[0] || null;
  }

  function matchQuery(text) {
    const query = state.query.trim().toLowerCase();
    if (!query) return true;
    return String(text || '').toLowerCase().includes(query);
  }

  function paintSave() {
    const pill = document.getElementById('save-pill');
    if (!pill) return;
    const tr = (text) => (root.TAI18n ? root.TAI18n.t(text) : text);
    const unsavedCase=state.save==='saved' && root.TAContextPanel?.hasUnsavedCases?.();
    const unsavedStory=state.save==='saved' && root.TAStoryEditor?.firstPending?.();
    const unsavedPreset=state.save==='saved' && root.TAChatPresetPanel?.unsaved?.();
    const draftLabel=unsavedPreset?'chatPreset.unsaved':unsavedStory?'story.unsaved':unsavedCase?'dialogue.unsavedDraft':null;
    const map = { saved: tr(draftLabel || (state.persistent ? '已保存到本机' : '仅本次打开可用')),
      dirty: tr('待写入'), saving: tr('正在写入…'), error: tr('未能写入') };
    pill.className = `pill${state.save === 'error' ? ' err' : state.save === 'saved' && state.persistent && !draftLabel ? '' : ' dirty'}`;
    pill.innerHTML = `<i></i>${esc(map[state.save] || map.saved)}`;
    const review=document.getElementById('review-window-edits');
    if(review){
      review.hidden=!(revisionConflict && state.save==='error');
      review.textContent=tr('editConflict.open');
      review.onclick=()=>reviewWindowEdits(true);
    }
  }

  let editVersion = 0, replacing = false, pendingSave = null;
  const dirtyScopes = new Map();
  let dirtyWholeLibrary = false;
  let revisionConflict = false, reviewingWindow = false;
  function resetDirty() {
    dirtyScopes.clear();
    dirtyWholeLibrary = false;
    revisionConflict = false;
  }
  function markDirty(field, id, mode) {
    if (typeof field !== 'string') dirtyWholeLibrary = true;
    else {
      const scope = id === undefined ? [field] : [field,id];
      const key=JSON.stringify(scope), existing=dirtyScopes.get(key);
      if (!existing || existing[2]==='metadata') dirtyScopes.set(key,mode==='metadata' ? [...scope,mode] : scope);
    }
    root.TASearch?.invalidate();
    editVersion++;
    state.save = 'dirty';
    paintSave();
    if(field==='sections')paintSectionsLink(document.querySelector('[data-nav="sections"]'));
    if(field==='worldBooks')root.dispatchEvent(new CustomEvent('quilvori-world-edited',{detail:id}));
    if(field==='characters')root.dispatchEvent(new CustomEvent('quilvori-card-edited',{detail:id}));
    clearTimeout(state.timer);
    state.timer = setTimeout(flush, 320);
  }

  // A replacement can invalidate every mounted record. Keep the active text
  // field and caret when the same editor is still visible after refreshing.
  function stagePosition() {
    const stage=document.getElementById('stage'), field=document.activeElement;
    const scroll=stage.scrollTop;
    let selector='', start=null, end=null, direction=null;
    if(stage.contains(field) && field.matches('input,textarea')){
      const attr=['data-field','data-book-field','data-k'].find(name=>field.hasAttribute(name));
      const parent=field.parentElement?.closest('[data-id],[id]');
      const anchor=parent?.id ? '#'+CSS.escape(parent.id) :
        parent?.hasAttribute('data-id') ? '[data-id="'+CSS.escape(parent.dataset.id)+'"]' : '';
      selector=field.id ? '#'+CSS.escape(field.id) : attr ? (anchor?anchor+' ':'')+'['+attr+'="'+CSS.escape(field.getAttribute(attr))+'"]' : '';
      start=field.selectionStart;end=field.selectionEnd;direction=field.selectionDirection;
    }
    return {view:boundWork,selector,start,end,direction,scroll};
  }
  function refreshBoundStage(position) {
    const stage=document.getElementById('stage');
    const {selector,start,end,direction,scroll}=position && position.view===boundWork ? position : stagePosition();
    renderStage();
    const fields=selector?stage.querySelectorAll(selector):[];
    if(fields.length===1){
      fields[0].focus({preventScroll:true});
      if(start!=null && fields[0].selectionStart!=null)fields[0].setSelectionRange(start,end,direction);
    }
    stage.scrollTop=scroll;
  }
  async function reviewWindowEdits(interactive,version=editVersion) {
    if(reviewingWindow || replacing)return false;
    reviewingWindow=true;
    try {
      const db=root.TALibraryDB;
      const review=!dirtyWholeLibrary && await db.reviewEdits(state.lib,[...dirtyScopes.values()],state.replyReference);
      if(version!==editVersion || replacing)return false;
      if(!review){
        if(interactive){
          go('backup');
          toast(root.TAI18n.t('editConflict.structural'),{kind:'warning'});
        }
        return false;
      }
      let selected=new Set();
      if(review.changes.some(change=>change.review)){
        if(!interactive)return false;
        selected=await root.TARecordEditReview.choose(review.changes);
        if(!selected)return false;
      }
      if(version!==editVersion || replacing)throw new Error('资料库已变化，请重新打开。');
      const app=document.getElementById('app'), wasInert=app.inert;
      // Chromium may blur the text field as soon as the busy editor becomes inert.
      const position=stagePosition();
      replacing=true;app.inert=true;
      try {
        const updated=await db.applyReviewedEdits(review,selected,()=>version===editVersion,state.replyReference);
        root.TAContextPanel?.reconcileBooks(state.lib.worldBooks,updated.worldBooks);
        root.TAStoryEditor?.reconcileBooks(state.lib.worldBooks,updated.worldBooks);
        root.TAStoryReplay?.reconcileBooks(updated.worldBooks);
        state.lib=updated;
        resetDirty();state.save='saved';
        root.TASearch?.invalidate();
      }finally{
        replacing=false;app.inert=wasInert;
        if(version!==editVersion && state.save==='dirty'){
          clearTimeout(state.timer);state.timer=setTimeout(flush,0);
        }
      }
      refreshBoundStage(position);
      return true;
    }catch(error){
      if(interactive)toast(root.TAI18n.t(error.message),{kind:'error'});
      return false;
    }finally{reviewingWindow=false;paintSave();}
  }

  async function flush() {
    clearTimeout(state.timer);
    if (replacing) return false;
    if (state.save === 'saved') return true;
    if (pendingSave && pendingSave.version === editVersion) return pendingSave.job;
    const version = editVersion;
    state.save = 'saving'; paintSave();
    const job = (async () => {
      try {
        const scopes = dirtyWholeLibrary ? null : [...dirtyScopes.values()];
        await TAStore.save(state.lib,undefined,undefined,undefined,scopes);
        if (version !== editVersion) return false;
        resetDirty();
        state.save = 'saved';
        root.TASystemMessagePanel?.record({id:'storage-autosave', category:'storage', severity:'success', event:'资料库已保存', summary:root.TAUI.t('资料库已保存'), read:true});
        return true;
      } catch (error) {
        if (version === editVersion) {
          if(error.code==='library-revision'){
            if(!revisionConflict && !replacing && await reviewWindowEdits(false,version))return true;
            if(version!==editVersion)return false;
            revisionConflict=true;
          }
          state.save = 'error'; toast(root.TAI18n.t(error.message),{kind:'error',category:'storage',event:'资料库保存异常'});
        }
        return false;
      } finally { paintSave(); }
    })();
    pendingSave = {version,job};
    try { return await job; }
    finally { if (pendingSave?.job === job) pendingSave = null; }
  }

  async function commitLibrary(candidate, snapshots = [], clearVersions = false, draft = null, options = {}) {
    if (replacing) throw new Error('正在保存，请稍后重试。');
    const app = document.getElementById('app'), wasInert = app.inert, prior = state.save;
    const version = ++editVersion;
    replacing = true; app.inert = true; clearTimeout(state.timer);
    state.save = 'saving'; paintSave();
    try {
      const guard = () => version===editVersion && (!options.session || options.session.guard());
      const scopes=options.scopes && !dirtyWholeLibrary && (prior==='saved' || dirtyScopes.size) ?
        [...dirtyScopes.values(),...options.scopes] : undefined;
      const transfer=options.transfer;
      const replacement=clearVersions || options.resetWorldEditors===true || transfer?.mode==='replace';
      const oldOwner=replacement?root.TALibraryDB?.identity?.():undefined;
      const fileBinding=options.fileBinding ?? options.worldSync;
      if((transfer || options.session || options.importSnapshots?.length || fileBinding?.id!=null) && !root.TALibraryDB?.database())throw new Error('完整工作状态需要 IndexedDB');
      if((transfer || (replacement && !clearVersions)) &&
          (root.NIJANStudio?.running() || root.TATaskActivity?.pending() || root.NIJANOrganizePanel?.running() || root.TABgTaskTray?.running())) {
        throw new Error('请先结束正在运行的任务，再恢复工作状态。');
      }
      const unbound=(options.forbidBoundDeletion ?? []).map(({kind,id})=>({kind,id}));
      for(const {kind,id} of unbound){
        if(await root.TALibraryDB?.workBinding?.(kind,id))
          throw Object.assign(Error('新增内容已有后续引用，请先解除关联再撤销。'),{code:'work-in-use'});
      }
      const imports=options.importSnapshots?.length ? root.TAHistory.importedRows(candidate,options.importSnapshots) : undefined;
      const presetSnapshots=options.chatPresetSnapshots,db=root.TALibraryDB?.database();
      if(presetSnapshots?.length && !db)root.TAChatPresetHistory.checkAppend(presetSnapshots);
      const warning = clearVersions ? await TAStore.erase(candidate,guard) : db ?
        await TAStore.save(candidate,guard,snapshots,draft,scopes,options.restore,transfer,imports,fileBinding,options.syncHints,
          replacement,options.trash,options.session,...(presetSnapshots?.length?[unbound,presetSnapshots]:unbound.length?[unbound]:[])) :
        await TAStore.save(candidate,{replacement,trash:options.trash,guard});
      if(!db)for(const snapshot of presetSnapshots ?? [])await root.TAChatPresetHistory.append(snapshot);
      if (version !== editVersion) throw new Error('资料库已变化，请重新打开。');
      const beforeBooks=state.lib?.worldBooks;
      root.TAContextPanel?.reconcileBooks(beforeBooks,candidate.worldBooks,replacement);
      root.TAStoryEditor?.reconcileBooks(beforeBooks,candidate.worldBooks,replacement);
      root.TAStoryReplay?.reconcileBooks(candidate.worldBooks,replacement);
      if(replacement){
        state.replyReference=null;state.loreUndo?.clear();
        state.regexExamples=null;state.journalScope=null;state.journalJump=null;state.lab='';
        root.TATaskActivity?.clear();root.NIJANOrganizePanel?.clear();root.TALinkedReviewPanel?.clear();
        root.TABgTaskTray?.clear();
        root.TAChatPresetAIPanel?.clearSaved?.(undefined,oldOwner);
        root.TAStatusBuilderPanel?.clear?.();root.TACanonLintPanel?.clear?.();
        root.TAImageStudioPanel?.close?.();
        root.TAImageExpressionPanel?.close?.();
        root.TAExtractPanel?.close?.();
        root.TAVisionCardPanel?.close?.();
        root.TAThemeWorkshop?.reset();
        document.querySelector?.('dialog[data-image-crop][open]')?.close();
        // Cancel old work synchronously. Never hold the committed library or
        // its controls hostage to the separate cache's lock or database.
        void retireImageGallery(oldOwner);
      }
      state.lib = candidate; state.save = 'saved';
      if(replacement){
        root.TAChatPresetPanel?.unsaved?.();
        root.TAEditorCopilotPanel?.reset?.();
      }
      if(replacement && !clearVersions && transfer?.mode!=='replace'){
        root.TAStudioDrafts?.detachReferences?.();
        root.NIJANStudio?.resetAfterClear?.({worksOnly:true});
      }
      const rendered=boundWork;
      if(rendered && !rendered.collection && rendered.library!==candidate){
        // Let the initiating action finish its own focus or navigation first.
        // Otherwise refresh closures on the still-mounted page after a background write.
        setTimeout(()=>{
          if(boundWork===rendered && rendered.library!==state.lib && !replacing)refreshBoundStage();
        },0);
      }
      resetDirty();
      if(draft)root.TAStudioDrafts.committed(draft);
      if(transfer){
        if(transfer.mode==='replace'){
          delete state.sel.persona;root.TAPersonaPanel?.reset();
          root.NIJANStudio?.resetAfterClear?.();
          root.NIJANModel?.clearHistory();
        }
        root.TAStudioDrafts.replace(transfer.data.drafts,transfer.epoch);
        root.TACreationRecords.replace(transfer.data.records,transfer.epoch);
        if(transfer.mode==='merge')root.NIJANStudio?.refreshSavedDrafts();
        root.dispatchEvent(new Event('quilvori-drafts'));
      }
      if(clearVersions){
        delete state.sel.persona;root.TAPersonaPanel?.reset();
        root.NIJANModel?.clearHistory();root.TAStudioDrafts?.reset();root.NIJANStudio?.resetAfterClear?.();
      }
      if (typeof warning === 'string') toast(root.TAI18n.t(warning),{kind:'warning'});
      root.TASearch?.invalidate();
    } catch (error) {
      root.TASystemMessagePanel?.record({category:'storage', severity:'error', event:'资料库保存异常', summary:error.message, detail:error.message});
      if (version === editVersion) state.save = prior === 'saved' ? 'saved' : 'dirty';
      if (state.save === 'dirty') state.timer = setTimeout(flush,320);
      throw error;
    } finally { replacing = false; app.inert = wasInert; paintSave(); }
  }

  async function retireImageGallery(owner) {
    if(!root.TAImageGallery?.clearForLibrary)return;
    let timer,cleaned;
    try{
      cleaned=await Promise.race([
        root.TAImageGallery.clearForLibrary(owner),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(false),350);}),
      ]);
    }catch{cleaned=false;}
    finally{clearTimeout(timer);}
    if(cleaned===false)toast(root.TAI18n.t('旧画廊清理失败，草稿已隔离。'),{kind:'warning'});
  }

  async function commitCurrentLibrary(update) {
    // File reads and confirmation dialogs may outlive the editor that started the operation.
    const candidate = structuredClone(root.TAUI.state.lib);
    update(candidate);
    await root.TAUI.commitLibrary(candidate);
  }
