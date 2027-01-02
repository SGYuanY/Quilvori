  // Appearance, preferences, startup and the public TAUI interface.

  function ensureTheme(lib=state.lib) {
    if (!lib.themes.length) {
      lib.themes.push({ id: 'theme_live', name: '夜漆', vars: { bg: '#1c1c1c', lacquer: '#141414', paper: '#2e2e2e', ink: '#e8e8e8', accent: '#d0d0d0', fontScale: 1, radius: 10 } });
      if (lib===state.lib) markDirty();
    }
    const theme = TAStore.byId(lib.themes,lib.activeThemeId) ?? lib.themes[0];
    if (!TAStore.sameId(lib.activeThemeId,theme.id)) {
      lib.activeThemeId = theme.id;
      if (lib===state.lib) markDirty('activeThemeId');
    }
    if (!theme.vars) theme.vars = {};
    return theme;
  }

  function applyTheme() {
    const theme = state.lib.themes?.length ? TAStore.byId(state.lib.themes,state.lib.activeThemeId) : null;
    const resolved = root.TARoomTheme.resolve(state.route, theme?.vars || {}, theme?.useRoomPalette);
    const style = document.documentElement.style, vars = resolved.colors;
    document.body.classList.add('room-theme');
    document.body.classList.toggle('collection-custom-theme', !resolved.useRooms);
    document.body.dataset.room = resolved.room;
    document.body.dataset.route = state.route;
    document.body.dataset.themePreset = resolved.presetId || (resolved.useRooms ? 'room-auto' : 'custom');
    document.body.dataset.pageScheme = resolved.pageScheme;
    document.body.dataset.railScheme = resolved.railScheme;
    for (const [key,value] of Object.entries({
      bg:vars.bg,lacquer:vars.lacquer,paper:vars.paper,'paper-2':resolved.raised,
      foam:vars.ink,ink:vars.ink,brass:vars.accent,'brass-2':vars.accent,
      'on-accent':resolved.onAccent,'surface-ink':resolved.onSurface,
      'brand-rail-scheme':resolved.railScheme,'brand-page-scheme':resolved.pageScheme,
      'font-scale':String(resolved.fontScale),radius:`${resolved.radius}px`,
      'bubble-radius':`${Math.max(8,resolved.radius-2)}px`,
    })) style.setProperty(`--${key}`,value);
    root.TAThemeAppearance?.apply(theme,state.lib,resolved);
  }

  async function confirmLoadDemo() {
    const answer = await ask({
      title: '载入示例',
      body: root.TAI18n.t('听雨楼的示例会替换当前库里的角色、世界书、聊天和主题。若要留下现在的稿子，请先到「整库备份」导出。')+' '+root.TAI18n.t('trash.resetWarning'),
      actions: [
        { id: 'yes', label: '替换为示例', kind: 'btn-primary' },
        { id: 'no', label: '取消' },
      ],
    });
    if (answer !== 'yes') return;
    try { await commitLibrary(TAStore.normalize(TAStore.demoLibrary()),[],false,null,{resetWorldEditors:true,fileBinding:{reset:true}}); } catch(error) { toast(root.TAI18n.t(error.message),{kind:'error'}); return; }
    root.TAIntegrityPanel?.resetUndo();
    toast('已载入听雨楼示例');
    renderStage();
  }

  async function confirmClear() {
    const answer = await ask({
      title: '清空库',
      body: root.TAI18n.t('清空当前资料库、作品快照、AI 草稿、模型返回记录和本机迁移副本？')+' '+root.TAI18n.t('trash.resetWarning'),
      actions: [
        { id: 'yes', label: '清空', kind: 'btn-danger' },
        { id: 'no', label: '取消' },
      ],
    });
    if (answer !== 'yes') return;
    try { await commitLibrary(TAStore.emptyLibrary(),[],true); } catch(error) { toast(root.TAI18n.t(error.message),{kind:'error'}); return; }
    root.TAIntegrityPanel?.resetUndo();
    toast('库已清空');
    renderStage();
  }

  function openSettings(options = {}) {
    const tr = (text, vars) => (root.TAI18n ? root.TAI18n.t(text, vars) : text);
    if (options.profileId!=null && options.profileId!=='' &&
        !root.NIJANModel.profiles().some(row=>row.id===options.profileId)) {
      toast(tr('本次选择的模型配置已不存在，请重新选择。'),{kind:'error'});
      return false;
    }
    const previousFocus = document.activeElement;
    const returnFocus = options.returnFocus || (()=>previousFocus);
    let saveTimer = null, retryOnInput = !!options.retryOnInput;
    const reopen = (retry = false, keepProfile = false) => {
      clearTimeout(saveTimer);
      host.flushSettings = null;
      const opened=openSettings({returnFocus,retryOnInput:retry,...(keepProfile ? {profileId:options.profileId} : {})});
      if(opened===false)dismiss();
    };
    const prefs = root.TAI18n ? root.TAI18n.prefs : { lang: 'en', teach: true, scale: 1, density: 'comfortable' };
    const host = document.getElementById('modal-root');
    host.flushSettings?.();
    host.classList.add('show');
    host.innerHTML = `<div class="modal paper" role="dialog" aria-modal="true">
      <h3>${tr('设置')}</h3>
      <label class="field"><span class="field-label">${tr('界面语言')}</span>
        <select id="set-lang" data-no-translate>${Object.entries(root.TAI18n.languages).map(([code,label])=>`<option value="${code}">${label}</option>`).join('')}</select>
      </label>
      <label class="check"><input id="set-teach" type="checkbox"> ${tr('显示逐步说明和导入解读')}</label>
      <label class="check"><input id="set-json" type="checkbox"> 书写时用 JSON 互转（默认关闭）</label>
      ${root.TAModelSettingsPanel.markup()}
      <section class="qv-settings-card" id="authoring-base-preset-panel" tabindex="-1"></section>
      <label class="field"><span class="field-label">回复篇幅</span><select id="set-length"><option value="short">短，约 200 字</option><option value="medium">中，约 600 字</option><option value="long">长，约 1500 字</option><option value="custom">自定义字数</option></select></label>
      <label class="field"><span class="field-label">自定义字数</span><input id="set-chars" type="number" min="50" max="8000" step="50"></label>
      <p class="help">篇幅与文风用于新建创作。逻辑检查按原文证据输出，不套用创作篇幅。</p>
      <label class="check stretch"><input id="set-adult" type="checkbox"> 允许成人内容。模型倾向为审核严时，打开也不会写进提示。</label>
      <p class="help">AI 建议先预览，点击应用后保存到对应栏位。可以撤销上一次应用。</p>
      <p class="field-label">主题</p>
      <div id="theme-import-panel" class="stack"></div>
      <div id="theme-palette-section" class="qv-palette-section">
        <span class="field-label">${tr('配色方案')}</span>
        <div id="theme-palette-presets" class="qv-palette-grid" role="group" aria-label="${esc(tr('配色方案'))}"></div>
      </div>
      <label class="check"><input id="set-room-palette" type="checkbox"><span>按功能分区配色</span></label><p class="help">各页面使用专属色调；调整下方颜色后使用自定义配色。</p><label class="field"><span class="field-label">背景</span><input id="set-bg" type="color"></label>
      <label class="field"><span class="field-label">纸色</span><input id="set-paper" type="color"></label>
      <label class="field"><span class="field-label">墨色</span><input id="set-ink" type="color"></label>
      <label class="field"><span class="field-label">强调色</span><input id="set-accent" type="color"></label>
      <label class="field"><span class="field-label">圆角</span><input id="set-radius" type="range" min="0" max="28" step="1"></label>
      <label class="field"><span class="field-label">${tr('界面字号')}</span><input id="set-scale" type="range" min="0.9" max="1.2" step="0.05"></label>
      <label class="field"><span class="field-label">${tr('光标大小')} <b id="set-cursor-n"></b></span><input id="set-cursor" type="range" min="16" max="48" step="2"></label>
      <label class="field"><span class="field-label">${tr('间距')}</span>
        <select id="set-density"><option value="comfortable">${tr('舒适')}</option><option value="compact">${tr('紧凑')}</option></select>
      </label>
      <label class="field"><span class="field-label">${tr('流光动效')}</span>
        <select id="set-motion"><option value="full">${tr('炫彩流光')}</option><option value="gentle">${tr('柔和呼吸')}</option><option value="off">${tr('关闭动态')}</option></select>
      </label>
      <label class="field"><span class="field-label">${tr('开机动画')}</span>
        <select id="set-boot-animation"><option value="full">${tr('星翎启卷（完整）')}</option><option value="fast">${tr('极速启幕')}</option><option value="off">${tr('不播放')}</option></select>
      </label>
      <div class="row"><button type="button" class="btn btn-small" id="set-boot-replay">${tr('预览开机动画')}</button></div>
      <p class="help">${tr('每次全新打开时播放星仪启幕动画，可随时点击跳过。')}</p>
      <div class="row"><span class="qv-settings-version"><span>${tr('当前版本')}</span> <strong data-settings-version data-no-translate>Quilvori v${esc(root.QUILVORI_VERSION)}</strong></span>
        <button type="button" class="btn btn-small" data-copy-version>${tr('复制版本号')}</button><button type="button" class="btn btn-primary" id="set-close">${tr('关闭')}</button></div>
    </div>`;
    host.querySelector('[data-copy-version]').onclick = () => root.TAUI.copyText(root.QUILVORI_VERSION);
    host.querySelector('#set-lang').value = prefs.lang || 'en';
    host.querySelector('#set-teach').checked = prefs.teach !== false;
    host.querySelector('#set-json').checked = !!prefs.jsonMode;
    const connection = root.TAModelSettingsPanel.mount(host,{flushSettings,scheduleSettings,reopen,profileId:options.profileId});
    host.querySelector('#set-length').value = prefs.replyLength || 'medium';
    host.querySelector('#set-chars').value = String(prefs.replyChars || 600);
    host.querySelector('#set-adult').checked = !!prefs.adult;
    const themeChoice = host.querySelector('#set-room-palette');
    const paletteGrid = host.querySelector('#theme-palette-presets');
    const presets = root.TARoomTheme.presets || [];
    const matchPreset = (active, theme) => presets.find((preset) => {
      if (preset.useRooms) return active.useRooms;
      if (active.useRooms || theme?.kind === 'sillytavern') return false;
      const v = preset.vars;
      return ['bg', 'paper', 'ink', 'accent'].every((k) => String(active.colors[k] || '').toLowerCase() === v[k].toLowerCase());
    });
    if (paletteGrid && presets.length) {
      paletteGrid.innerHTML = presets.map((preset) => {
        const dots = preset.useRooms ? preset.swatches : [preset.vars.bg, preset.vars.paper, preset.vars.ink, preset.vars.accent];
        return `<button type="button" class="qv-palette-card" data-palette-preset="${esc(preset.id)}" aria-pressed="false">`
          + `<span class="qv-palette-orbs" aria-hidden="true">${dots.map((hex) => `<i style="background:${esc(hex)}"></i>`).join('')}</span>`
          + `<span class="qv-palette-name">${esc(tr(preset.label))}</span>`
          + `</button>`;
      }).join('');
      paletteGrid.querySelectorAll('[data-palette-preset]').forEach((button) => {
        button.onclick = () => {
          const preset = presets.find((item) => item.id === button.dataset.palettePreset);
          if (!preset) return;
          const theme = ensureTheme();
          if (preset.useRooms) {
            theme.useRoomPalette = true;
          } else {
            theme.useRoomPalette = false;
            Object.assign(theme.vars, preset.vars);
          }
          applyTheme();
          syncThemeInputs();
          markDirty('themes', theme.id);
        };
      });
    }
    const syncThemeInputs = () => {
      const theme=ensureTheme();
      const active = root.TARoomTheme.resolve(state.route, theme.vars, theme.useRoomPalette);
      themeChoice.checked = active.useRooms;
      for (const key of ['bg','paper','ink','accent']) host.querySelector(`#set-${key}`).value = active.colors[key];
      host.querySelector('#set-radius').value = String(active.radius);
      const matched = matchPreset(active, theme);
      paletteGrid?.querySelectorAll('[data-palette-preset]').forEach((button) => {
        const on = matched?.id === button.dataset.palettePreset;
        button.setAttribute('aria-pressed', String(on));
        button.classList.toggle('is-active', on);
      });
    };
    syncThemeInputs();
    root.TAThemeLibrary.mountSettings(host.querySelector('#theme-import-panel'),syncThemeInputs);
    themeChoice.onchange = () => { const theme=ensureTheme(); theme.useRoomPalette = themeChoice.checked; applyTheme(); syncThemeInputs(); markDirty('themes',theme.id); };
    const paintTheme = (key, value) => {
      const theme=ensureTheme(), vars=theme.vars;
      if (key !== 'radius') {
        // Start custom editing from the colors actually displayed, preserving the other choices.
        const active = root.TARoomTheme.resolve(state.route, vars, theme.useRoomPalette);
        if (active.useRooms) Object.assign(vars, active.colors);
        theme.useRoomPalette = false;
        themeChoice.checked = false;
      }
      vars[key] = key === 'radius' ? Number(value) : value;
      applyTheme();
      syncThemeInputs();
      markDirty('themes',theme.id);
    };
    host.querySelector('#set-bg').oninput = (event) => paintTheme('bg', event.target.value);
    host.querySelector('#set-paper').oninput = (event) => paintTheme('paper', event.target.value);
    host.querySelector('#set-ink').oninput = (event) => paintTheme('ink', event.target.value);
    host.querySelector('#set-accent').oninput = (event) => paintTheme('accent', event.target.value);
    host.querySelector('#set-radius').oninput = (event) => paintTheme('radius', event.target.value);
    host.querySelector('#set-scale').value = String(prefs.scale || 1);
    host.querySelector('#set-density').value = prefs.density === 'compact' ? 'compact' : 'comfortable';
    host.querySelector('#set-motion').value = ['full', 'gentle', 'off'].includes(prefs.motion) ? prefs.motion : 'full';
    host.querySelector('#set-boot-animation').value = ['full', 'fast', 'off'].includes(prefs.bootAnimation) ? prefs.bootAnimation : 'full';
    host.querySelector('#set-cursor').value = String(prefs.cursorSize || 32);
    host.querySelector('#set-cursor-n').textContent = String(prefs.cursorSize || 32);
    const preferenceValues = () => ({
      lang:host.querySelector('#set-lang').value, teach:host.querySelector('#set-teach').checked,
      jsonMode:host.querySelector('#set-json').checked, adult:host.querySelector('#set-adult').checked,
      scale:Number(host.querySelector('#set-scale').value), density:host.querySelector('#set-density').value,
      motion:host.querySelector('#set-motion').value, bootAnimation:host.querySelector('#set-boot-animation').value,
      cursorSize:Number(host.querySelector('#set-cursor').value) || 32,
      replyLength:host.querySelector('#set-length').value, replyChars:Number(host.querySelector('#set-chars').value) || 600,
    });
    let lastPrefs = preferenceValues();
    const changes = (before,after) => Object.fromEntries(Object.entries(after).filter(([key,value])=>value!==before[key]));
    function savePreferences() {
      const next = preferenceValues(), patch = changes(lastPrefs,next);
      if (!Object.keys(patch).length) return;
      root.TAI18n.save(patch);
      lastPrefs = next;
      if (['lang','teach','jsonMode'].some(key=>Object.hasOwn(patch,key))) renderStage();
    }
    function flushSettings() {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (!connection.connected()) return;
      savePreferences();
      return connection.save();
    }
    const {guardedFlush} = connection;
    function scheduleSettings() {
      // A correction after a rejected write gives immediate feedback on the retry.
      if (retryOnInput) { retryOnInput=false; guardedFlush(); return; }
      clearTimeout(saveTimer);
      saveTimer = setTimeout(guardedFlush,180);
    }
    for (const id of ['set-lang','set-teach','set-json','set-length','set-adult','set-density','set-motion','set-boot-animation']) {
      host.querySelector('#'+id).onchange = guardedFlush;
    }
    for (const id of ['set-chars','set-scale']) {
      host.querySelector('#'+id).oninput = scheduleSettings;
    }
    host.querySelector('#set-cursor').oninput = ({target}) => {
      host.querySelector('#set-cursor-n').textContent = target.value;
      scheduleSettings();
    };
    const close = async () => {
      try {
        do {
          if (!flushSettings()) {
            if (connection.connected()) toast(connection.validDraft(),{kind:'error'});
            return;
          }
          await connection.settle();
        } while (connection.connected() && saveTimer !== null);
      }
      catch (error) { toast(tr(error.message),{kind:'error'}); }
      dismiss();
    };
    function dismiss(){
      if(!connection.connected())return;
      connection.detach();
      host.flushSettings=null;
      host.classList.remove('show'); host.innerHTML = ''; host.onclick = null;
      const target=returnFocus();
      (target?.isConnected ? target : document.querySelector('[data-shell=settings]'))?.focus();
    }
    host.querySelector('#set-close').onclick = close;
    host.querySelector('#set-boot-replay').onclick = async () => {
      await close();
      if (connection.connected()) return;
      root.TAWorkspace?.playBootSplash?.({ force: true });
    };
    host.flushSettings = guardedFlush;
    host.onclick = (event) => { if (event.target === host) close(); };
    if (root.TAWorkspace) root.TAWorkspace.prepareSettings(host);
    root.TAAuthoringPresetPanel?.mount(host.querySelector('#authoring-base-preset-panel'),options.profileId);
    if (root.TAI18n) root.TAI18n.localize(host);
    connection.finish();
    if (typeof options.focus === 'string') {
      const id = options.focus.startsWith('#') ? options.focus.slice(1) : options.focus;
      const target = id ? host.querySelector('#' + (root.CSS?.escape ? root.CSS.escape(id) : id)) : null;
      if (target?.closest('#settings-writing-panel')) host.querySelector('#settings-writing-tab')?.click();
      if (target) { target.scrollIntoView?.({block:'center'}); target.focus?.(); }
    }
  }

  function mount(registered, loaded = TAStore.load()) {
    views = registered;
    root.TARestorePoints?.start(!!loaded.library && !loaded.corrupt && !loaded.unavailable);
    if (loaded.unavailable) {
      const app = document.getElementById('app');
      app.innerHTML = '<main class="paper recovery"><h1>'+esc(root.TAI18n.t('无法打开本机资料库'))+'</h1><p role="alert"></p><button class="btn">'+esc(root.TAI18n.t('重试'))+'</button></main>';
      app.querySelector('p').textContent=(root.TARestoreVerificationPanel?.pendingStartup?.()?root.TAI18n.t('verifyRestore.unread')+' ':'')+root.TAI18n.t(loaded.message);
      app.querySelector('button').onclick=()=>location.reload();
      root.TARestorePoints?.mount(app.querySelector('.recovery'));return;
    }
    if (loaded.corrupt) {
      const app = document.getElementById('app');
      const t = key => esc(root.TAI18n.t(key));
      app.innerHTML = `<main class="paper recovery"><h1>${t('恢复本机资料库')}</h1><p>${t(loaded.missing ? '未找到已迁移的资料库。请选择备份恢复。' : '存档无法读取。先下载原始数据，再选择可用的备份。')}</p><div class="row">${loaded.missing ? '' : '<button class="btn" data-rescue>'+t('下载原始存档')+'</button>'}<button class="btn" id="verify-backup">${t('rehearse.open')}</button><button class="btn" data-file>${t('从备份恢复')}</button>${loaded.previous ? '<button class="btn" data-previous>' + t('恢复上次保存') + '</button>' : ''}</div><p data-rehearsal-anchor role="status"></p></main>`;
      app.querySelector('[data-rescue]')?.addEventListener('click',()=>downloadText('Quilvori-recovery.json', loaded.raw));
      const modal=document.createElement('div');modal.className=modal.id='modal-root';app.append(modal);
      const verification=root.TARestoreVerificationPanel, storage=root.TALibraryDB;
      if(verification?.pendingStartup?.())app.querySelector('[role="status"]').textContent=root.TAI18n.t('verifyRestore.unread');
      const restore = async (library,workState=null,syncHints,mode='startup',omitted=[]) => {
        const worksOnly=workState && !storage.database();
        const available=worksOnly?null:workState;
        const baseline=available?await storage.replacementGuard():null;
        const choice=await root.TABackupRehearsalPanel.startupSessions(available);
        if(!choice)return;
        const expected=choice.state;
        const prompt=root.TAI18n.t(worksOnly?'verifyRestore.confirmWorksOnly':'用选中的备份恢复资料库？');
        const omissions=root.TABackupRehearsalPanel.startupWarning(omitted,loaded.previous);
        if (!window.confirm([prompt,choice.warning,omissions,root.TAI18n.t('trash.recoveryWarning')].filter(Boolean).join('\n\n'))) return;
        const transfer=expected?root.TAWorkBackup.transfer(baseline,expected,'replace'):null;
        await TAStore.recover(loaded.raw,library,transfer,syncHints);
        app.querySelector('[role="status"]').textContent=root.TAI18n.t('verifyRestore.checking');
        const stateToVerify=root.TAWorkBackup.expectedState(expected,transfer,storage.identity());
        await verification.verify(library,{mode,state:stateToVerify,hints:syncHints,expectedToken:transfer?.epoch});
        if(verification.stageStartup()){location.reload();return;}
        // Some browsers restrict navigation state. Reinitialize the workbench
        // in this document so the full report remains available in memory.
        storage.database()?.close();
        await storage.start(registered);
        if(state.lib)openAddress('backup.html',false);
      };
      let busy=false;
      const run = async action => {
        if(busy)return;
        busy=true;
        const actions=app.querySelectorAll('.recovery > .row button:enabled');for(const button of actions)button.disabled=true;
        try { await action(); }
        catch (error) { const status=app.querySelector('.recovery [role="status"]');if(status)status.textContent=root.TAI18n.t(error.message); }
        finally{busy=false;for(const button of actions)button.disabled=false;}
      };
      async function restoreFile(file) {
        if(!file)return;
        const backup=await root.TAFormats.readBackupFile(file);
        const omitted=root.TABackupCoverage.omitted(backup.library,!!backup.workState);
        await restore(TAStore.verify(backup.library),backup.workState,backup.syncHints,'startup',omitted);
      }
      app.querySelector('[data-file]').onclick=()=>run(async()=>restoreFile(await pickFile('.json,application/json')));
      root.TABackupRehearsalPanel.mount(app.querySelector('.recovery'),{restoreFile:file=>run(()=>restoreFile(file))});
      root.TARestorePoints?.mount(app.querySelector('.recovery'),file=>run(()=>restoreFile(file)));
      app.querySelector('[data-previous]')?.addEventListener('click', () => run(() => restore(loaded.previous,null,undefined,'previous')));
      return;
    }
    state.lib = loaded.library;
    void root.TARestoreVerificationPanel?.resumeStartup?.();
    state.persistent = loaded.persistent;
    state.fresh = loaded.fresh;
    const app = document.getElementById('app');
    const tr = (key) => root.TAI18n ? root.TAI18n.t(key) : key;
    const icon = (name) => root.TAWorkspace ? root.TAWorkspace.icon(name) : '';
    const commandKey = /Mac|iPhone|iPad/i.test(root.navigator?.platform || '') ? '⌘' : 'Ctrl';
    const navButton = (route) => `<button type="button" class="nav-btn" data-nav="${route.id}" data-no-translate>${icon(route.id)}<span class="nav-caption"></span></button>`;
    const primary = ['home', 'resources', 'studio', 'characters', 'personas', 'lore', 'prompts', 'themes'];
    const writing = ['graph', 'check'];
    app.innerHTML = `<div class="shell">
      <aside class="nav">
        <div class="brand" role="img" aria-labelledby="brand-name brand-other" data-no-translate>
          <span class="brand-icon"><img class="mark" src="img/emblem-small.svg?v=1.0.0" alt="" width="48" height="48"></span>
          <span class="qc-brand-lockup"><img class="brand-wordmark" src="img/wordmark-small.svg" alt="" width="116" height="65">
            <span id="brand-name" data-product hidden>Quilvori</span><span id="brand-other" data-product-secondary hidden>叙翎集</span>
          </span>
        </div>
        <div class="nav-import">
          <button type="button" class="btn" data-shell="import-card">导入角色卡</button>
          <button type="button" class="btn" data-shell="import-book">导入世界书</button>
        </div>
        <nav class="nav-list" aria-label="主要导航"><div class="nav-section-label">写东西</div>${primary.map((id) => navButton(ROUTES.find((route) => route.id === id))).join('')}<div class="nav-section-label">理一理</div>${writing.map((id) => navButton(ROUTES.find((route) => route.id === id))).join('')}<details class="nav-tools"><summary data-shell-caption="更多工具" data-no-translate>${icon('more')}<span class="nav-caption"></span>${icon('chevron')}</summary>${ROUTES.filter((route) => ![...primary, ...writing].includes(route.id)).map(navButton).join('')}</details></nav>
        <button type="button" class="rail-label qc-people-toggle" data-people-toggle aria-controls="rail-cast" aria-expanded="true"><span>${tr('人物')}</span><small data-people-count></small>${icon('chevron')}</button>
        <div id="rail-cast" class="rail-cast"></div>
        <div class="nav-foot">
          <button type="button" class="btn nav-trash-btn" data-trash-open data-current-library aria-haspopup="dialog" title="${esc(tr('trash.title'))}">${icon('trash')}<span data-trash-label>${esc(tr('trash.title'))}</span><span class="nav-trash-badge" data-trash-badge data-no-translate hidden></span></button>
          <button type="button" class="btn" data-shell="settings">设置</button>
          <details class="nav-library"><summary>库管理</summary><p class="note">示例会替换当前库。清空只删这台浏览器里的稿。</p><button type="button" class="btn" data-shell="demo">载入示例</button><button type="button" class="btn btn-danger" data-shell="clear">清空库</button></details>
          <div class="nav-foot-meta">
            <div class="nav-local" title="${esc(tr('存放在本机'))}"><i></i><span data-local-label>存放在本机</span></div>
            <a class="qv-github-badge" href="https://github.com/SGYuanY/Quilvori" target="_blank" rel="noopener noreferrer" aria-label="Quilvori · GitHub" title="Quilvori · GitHub" data-no-translate><svg class="qv-octo" width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg><span>GitHub</span><span class="qv-gh-ext" aria-hidden="true">↗</span></a>
          </div>
        </div>
      </aside>
      <div class="main">
        <header class="top">
          <div class="top-title"><button type="button" class="ws-icon-button" data-workspace="sidebar" aria-label="展开或收起导航" title="展开或收起导航" aria-expanded="true">${icon('sidebar')}</button><div><p class="eyebrow" id="eyebrow">HOME</p><h1 id="title" class="qc-page-title"></h1><p class="note" id="blurb"></p></div></div>
          <div class="qv-top-ornament" aria-hidden="true"><span class="qv-top-orn-line"></span><span class="qv-top-orn-gem"></span><span class="qv-top-orn-line"></span></div>
          <div class="top-actions">
            <button type="button" class="ws-command-trigger" data-workspace="command" aria-keyshortcuts="Control+K Meta+K" aria-label="${esc(tr('搜索或跳转'))}" title="${esc(tr('搜索或跳转'))} · ${commandKey}+K">${icon('search')}<kbd class="ws-key" data-no-translate>${commandKey} K</kbd></button>
            <button type="button" class="ws-icon-button" data-workspace="focus" aria-label="专注模式" title="专注模式" aria-pressed="false">${icon('focus')}</button>
            <button type="button" class="ws-icon-button qv-message-trigger" data-shell="messages" aria-haspopup="dialog" aria-label="${esc(tr('系统消息中心'))}" data-has-error="false" data-ai-running="false">${icon('chat')}<span data-messages-badge data-no-translate hidden></span></button>
            <button type="button" class="ws-icon-button" data-workspace="settings" aria-label="设置" title="设置">${icon('settings')}</button>
            <span id="save-pill" class="pill"><i></i></span>
            <button type="button" id="review-window-edits" class="btn btn-small" hidden></button>
          </div>
        </header>
        <details class="workspace-folders"><summary data-shell-caption="本地文件夹" data-caption-plain="true" data-no-translate>${icon('backup')}<span class="nav-caption"></span></summary><div id="folders" class="folders"></div></details>
        <div id="storage-banner"></div>
        <div id="export-slip"></div>
        <div class="stage" id="stage"></div>
      </div>
    </div>
    <div id="modal-root" class="modal-root"></div>
    <div id="toasts" class="toasts"></div>`;
    const people = document.querySelector('[data-people-toggle]');
    people.onclick = () => {
      state.peopleCollapsed = !state.peopleCollapsed;
      people.setAttribute('aria-expanded',String(!state.peopleCollapsed));
      document.getElementById('rail-cast').hidden = state.peopleCollapsed;
      if (!state.peopleCollapsed) paintRail();
    };
    document.querySelectorAll('[data-nav]').forEach((button) => {
      button.onclick = () => go(button.dataset.nav);
    });
    document.querySelector('[data-shell="demo"]').onclick = confirmLoadDemo;
    document.querySelector('[data-shell="clear"]').onclick = confirmClear;
    document.querySelector('[data-shell="import-card"]').onclick = () => { go('characters'); setTimeout(() => document.querySelector('[data-act="import"]')?.click(), 0); };
    document.querySelector('[data-shell="import-book"]').onclick = () => { go('lore'); setTimeout(() => document.querySelector('#import-book')?.click(), 0); };
    document.querySelector('[data-shell="messages"]').onclick = () => root.TASystemMessagePanel.open();
    document.querySelector('[data-shell="settings"]').onclick = openSettings;
    document.querySelector('.nav-foot [data-trash-open]').onclick = (event) => root.TAIntegrityPanel?.openTrash(event);
    if (root.TAI18n) root.TAI18n.apply();
    const editorStage = document.getElementById('stage');
    for (const type of ['click','keydown','input','change','drop']) editorStage.addEventListener(type,guardWorkEvent,true);
    editorStage.addEventListener('input',event=>{
      if(!event.isComposing && event.target.matches('[data-collection-search]'))rememberShelf();
    });
    editorStage.addEventListener('click',event=>{
      if(event.target.closest?.('[data-collection-kind],[data-collection-reset],[data-shelf-pages] button'))rememberShelf();
    });
    editorStage.addEventListener('scrollend',rememberShelf);
    window.addEventListener('quilvori-library-changed', () => { void paintTrashBadge(); });
    window.addEventListener('focus', () => { void paintTrashBadge(); });
    if (!state.persistent) {
      document.getElementById('storage-banner').innerHTML = '<div class="banner">这台浏览器没有把本地存储开放给当前页面。改动只留在这次打开里，离开前请导出整库备份。</div>';
    }
    if(loaded?.draftWarning)toast(root.TAI18n.t('本机草稿暂时无法读取，仍可打开已收录作品。'),{kind:'warning'});
    if(loaded?.archiveWarning)toast(root.TAI18n.t('本机模型返回记录暂时无法读取。'),{kind:'warning'});
    applyTheme();
    if (root.TAWorkspace) root.TAWorkspace.mount();
    window.addEventListener('quilvori-drafts',()=>document.getElementById('stage')?.refreshDraftShelf?.());
    window.addEventListener('quilvori-case-drafts',paintSave);
    window.addEventListener('quilvori-story-drafts',paintSave);
    window.addEventListener('quilvori-preset-drafts',paintSave);
    window.addEventListener('hashchange',followLocation);
    window.addEventListener('popstate',followLocation);
    window.addEventListener('pagehide',rememberShelf);
    document.addEventListener?.('click',event=>{
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link=event.target.closest?.('a[href]');
      if (!link || link.hasAttribute('download') || link.target && link.target !== '_self') return;
      if (openAddress(link.href) || choosingPresetExit) event.preventDefault();
    });
    window.addEventListener('beforeunload', event => {
      document.getElementById('modal-root')?.flushSettings?.();
      const keys=root.NIJANModel?.credentialStatus();
      let blocked=!!((keys?.pending && !keys.issue) || root.TAThemeWorkshop?.unsaved() || root.TATaskActivity?.pending() ||
        root.TAImageStudioPanel?.running?.() || root.TAImageExpressionPanel?.running?.() ||
        root.TAExtractPanel?.running?.() || root.TAVisionCardPanel?.running?.() ||
        root.NIJANStudio?.running() || root.NIJANOrganizePanel?.running() || root.TABgTaskTray?.running() ||
        root.TAChatPresetAIPanel?.hasPendingProposal?.());
      const unsavedCase=root.TAContextPanel?.guardCaseUnload?.() || root.TAStoryEditor?.guardUnload?.() ||
        root.TAChatPresetPanel?.unsaved?.();
      if(state.save!=='saved'){
        if(TAStore.backend!=='indexedDB' && !TAStore.hasLegacyLocks() && !replacing){
          try{TAStore.save(state.lib);state.save='saved';}catch{/* Retain the window for a failed save. */}
        }
        if(state.save!=='saved'){if(!replacing)void flush();blocked=true;}
      }
      // The native choice covers editor drafts only. Pending writes and other
      // active work must keep their own protection even when the author would leave.
      if(unsavedCase && !blocked && !event.defaultPrevented){
        blocked=true;
        if(root.nijanDesktop?.confirmCaseUnload){
          try{blocked=root.nijanDesktop.confirmCaseUnload(document.documentElement.lang)!==true;}catch{/* Keep the draft. */}
        }
      }
      if(blocked){event.preventDefault();event.returnValue='';}
    });
    document.addEventListener?.('visibilitychange', () => {
      if (document.hidden && state.save === 'dirty') void flush();
    });
    if (state.fresh) {
      state.save='dirty'; void flush();
      toast('已载入听雨楼示例。不需要的话可以清空库。');
    }
    paintFolders();
    followLocation();
    root.TAEntryImpactPanel?.resume();
  }

  root.TAUI = {
    hint, readImage, commitCurrentLibrary, bindWork,editingRevision:()=>editVersion,
    ROUTES, state, esc, pageTitleMarkup, toast, ask, dialogTabStops, downloadBlob, downloadText, downloadJson, pickFile, readText, readDataUrl, copyText,
    safeName, assetById, imageUrl, isPreviewBlob, charById, selected, matchQuery, markDirty, flush, commitLibrary, applyTheme, ensureTheme, go, openAddress, setAddress, renderStage, show, flyPlane,
    openSettings, field, fold, mountFolds, area, text, bindFields, picker, bindPicker, empty, confirmLoadDemo, confirmClear, mount,
    t: (key, vars) => (root.TAI18n ? root.TAI18n.t(key, vars) : key),
    estimateLength, mountLengths, showExport, fillLesson, enhanceSelect, readFolders,
  };
