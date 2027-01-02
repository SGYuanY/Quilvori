/* Per-profile connection editor. The shell owns scheduling and the non-model preferences. */
(function(root) {
  'use strict';
  const providers = root.TAModelProviders;
  const quick = ['openai','gemini','anthropic','deepseek','openrouter','ollama'];
  const tr = (key, vars) => root.TAI18n.t(key, vars);
  const esc = value => root.TAUI.esc(value);
  function markup() {
    const label = key => esc(tr(key));
    const field = (id, title, type='text', placeholder='') => `<label class="field">
      <span class="field-label">${label(title)}</span>
      <input id="${id}" type="${type}" autocomplete="off" spellcheck="false" data-no-translate placeholder="${esc(placeholder)}"></label>`;
    const menu = providers.groups.map(group => `<optgroup label="${label(group.label)}">${providers.providers
      .filter(provider => provider.group===group.id)
      .map(provider => `<option value="${provider.id}" data-no-translate>${esc(providers.providerLabel(provider))}</option>`).join('')}</optgroup>`).join('');
    return `<p class="field-label" data-model-heading>${label('模型接入')}</p>
      <label class="field"><span class="field-label">${label('模型配置')}</span><select id="connection-profiles" data-no-translate></select></label>
      <div class="row"><input id="profile-name" type="text" aria-label="${label('配置名称')}" placeholder="${label('配置名称')}" data-no-translate>
        <button class="btn" id="add-profile" type="button">${label('新建配置')}</button></div>
      <div class="row qv-profile-actions">
        <button class="btn btn-small" id="rename-profile" type="button">${label('重命名')}</button>
        <button class="btn btn-small" id="duplicate-profile" type="button">${label('复制配置')}</button>
        <button class="btn btn-small" id="delete-profile" type="button">${label('删除配置')}</button>
      </div>
      <label class="field"><span class="field-label">${label('轻量任务快模型')}</span>
        <select id="model-fast-profile" aria-describedby="model-fast-profile-help" data-no-translate></select></label>
      <small class="help" id="model-fast-profile-help">${label('用于整理、提问、灵感和预设解读等轻量任务。手动指定的模型优先。')}</small>
      <div class="field" role="group" aria-labelledby="model-provider-label">
        <label for="set-provider" class="field-label" id="model-provider-label">${label('模型提供方')}</label>
        <select id="set-provider" aria-describedby="model-profile-hint" data-no-translate>${menu}</select>
        <div class="row" role="group" aria-label="${label('快捷填充服务商')}">${quick.map(id=>
          `<button type="button" class="btn btn-small" data-provider="${id}" data-no-translate>${esc(providers.getProvider(id).label)}</button>`).join('')}</div>
        <small class="help" id="model-profile-hint" hidden>${label('切换提供方会保留此配置的密钥和请求头。要单独保存另一套凭据，请新建配置。')}</small>
        <small class="help" id="model-provider-hint" role="status" data-no-translate hidden></small>
      </div>
      ${field('set-base','接口地址','text','https://api.openai.com/v1')}
      <label class="field"><span class="field-label">${label('接口协议')}</span><select id="set-protocol">
        <option value="auto">${label('自动（优先 Responses）')}</option>
        <option value="responses" data-no-translate>Responses</option><option value="chat" data-no-translate>Chat Completions</option>
        <option value="gemini">${label('Gemini（官方原生）')}</option>
        <option value="anthropic">${label('Claude（Anthropic 原生）')}</option>
        <option value="cohere" data-no-translate>Cohere v2</option>
      </select></label>
      <div id="model-specific" class="stack">
        <div data-fields="vertex" class="stack" hidden>
          <label class="field"><span class="field-label">${label('鉴权方式')}</span>
            <select id="vertex-auth-mode">
              <option value="express" data-no-translate>${label('Express · API 密钥')}</option>
              <option value="full" data-no-translate>${label('Full · 服务账号 JSON')}</option>
              <option value="proxy">${label('反向代理')}</option>
            </select></label>
          <label class="field"><span class="field-label">${label('区域')}</span><select id="vertex-region" data-no-translate>
            ${providers.vertexRegions.map(region=>`<option>${region}</option>`).join('')}</select></label>
          ${field('vertex-project-id','项目 ID（可选）')}
          <div id="vertex-full" class="stack" hidden>
            <p class="help" id="vertex-desktop-warning" hidden>${label('Vertex AI 完整模式需要桌面版。网页版请改用 Express 或反向代理。')}</p>
            <div id="vertex-secrets" class="stack">
              ${field('vertex-service-account','粘贴服务账号 JSON','password')}
              <div class="row">
                <input type="file" id="vertex-json-file" accept=".json,application/json" hidden>
                <button type="button" id="vertex-import" class="btn btn-small">${label('导入 JSON 文件')}</button>
                <button type="button" id="vertex-clear" class="btn btn-small">${label('清除服务账号')}</button>
              </div>
              <p class="help" id="vertex-account-status" role="status" data-no-translate></p>
            </div>
          </div>
          <div id="vertex-proxy" class="stack" hidden>
            ${field('vertex-proxy-url','反代地址')}
            ${field('vertex-proxy-key','反代密钥','password')}
          </div>
        </div>
        <div data-fields="azure" class="stack" hidden>
          ${field('azure-deployment','部署名')}
          ${field('azure-api-version','API 版本','text',providers.defaults.azureApiVersion)}
        </div>
        <div data-fields="cloudflare" hidden>${field('cloudflare-account-id','Cloudflare 账户 ID')}</div>
        <div data-fields="openrouter" class="stack" hidden>
          ${field('openrouter-referer','HTTP-Referer（可选）','text','https://example.org')}
          ${field('openrouter-title','X-Title（可选）','text','Quilvori')}
        </div>
        <label class="check" data-fields="custom" hidden>
          <input type="checkbox" id="model-allow-empty-key">${label('允许本地地址免密钥连接')}</label>
      </div>
      ${field('set-key','密钥','password')}
      <div id="model-advanced" class="stack">
        <label class="check"><input id="model-prefix-cache" type="checkbox">${label('启用服务端前缀缓存优化')}</label>
        <label class="check"><input id="use-desktop-proxy" type="checkbox">${label('通过桌面主进程请求，避免跨域限制')}</label>
        <details class="ws-assist-details" id="model-headers">
          <summary>${label('额外请求头')}</summary>
          <div class="stack">
            <div id="model-header-list" class="stack"></div>
            <p id="model-header-error" role="status" class="help" hidden></p>
            <div class="row"><button type="button" class="btn btn-small" id="model-header-add">${label('添加请求头')}</button></div>
          </div>
        </details>
      </div>
      <div class="row"><small class="help" id="model-key-status" role="status" data-no-translate></small><button type="button" class="btn btn-small" id="model-key-retry" hidden>${tr('重试')}</button><button type="button" class="btn btn-small" id="model-key-rebuild" aria-controls="model-key-rebuild-review" aria-expanded="false" hidden>${tr('重建模型连接')}</button></div>
      <div id="model-key-rebuild-review" hidden><p class="help" data-no-translate></p><div class="row"><button type="button" class="btn btn-primary" id="model-key-rebuild-confirm">${tr('确认')}</button><button type="button" class="btn" id="model-key-rebuild-cancel">${tr('取消')}</button></div></div>
      <div class="row"><button type="button" class="btn btn-primary" id="set-connect">${label('连接')}</button></div>
      <p id="model-connect-status" role="status" class="help" data-no-translate>${label('点连接后，从接口列出的模型里选一个。不用手填名称。')}</p>
      <label class="field"><span class="field-label">${label('手动输入模型 ID')}</span><input id="model-id" type="text" data-no-translate autocomplete="off"></label>
      <p id="model-target-profile-note" class="help" role="status" data-no-translate hidden></p>
      <label class="field"><span class="field-label">${label('上下文窗口（手动，token）')}</span><input id="model-window" type="number" min="1" placeholder="${label('留空跟随接口')}"></label>
      <div id="model-window-presets" class="row" role="group" aria-label="${label('快捷填入上下文窗口')}">
        <button type="button" class="btn btn-small" data-window-preset="">${label('跟随接口')}</button>
        <button type="button" class="btn btn-small" data-window-preset="32768" data-no-translate>32768</button>
        <button type="button" class="btn btn-small" data-window-preset="65536" data-no-translate>65536</button>
        <button type="button" class="btn btn-small" data-window-preset="128000" data-no-translate>128000</button>
        <button type="button" class="btn btn-small" data-window-preset="200000" data-no-translate>200000</button>
      </div>
      <label class="field"><span class="field-label">${label('单次最大输出（手动，token）')}</span><input id="model-max-output" type="number" min="1024" max="131072" placeholder="${label('留空跟随接口')}" aria-describedby="model-max-output-help"></label>
      <div id="model-max-output-presets" class="row" role="group" aria-label="${label('快捷填入单次最大输出')}">
        <button type="button" class="btn btn-small" data-output-preset="">${label('跟随接口')}</button>
        <button type="button" class="btn btn-small" data-output-preset="16384" data-no-translate>16384</button>
        <button type="button" class="btn btn-small" data-output-preset="32768" data-no-translate>32768</button>
        <button type="button" class="btn btn-small" data-output-preset="65536" data-no-translate>65536</button>
        <button type="button" class="btn btn-small" data-output-preset="131072" data-no-translate>131072</button>
      </div>
      <p id="model-max-output-help" class="help">${label('留空时由模型接口按原生上限输出；遇到截断可手动设为 32768 / 65536 或点下方快捷值。')}</p>
      <p id="model-info" class="help"></p>
      <label class="field"><span class="field-label">${label('空闲等待（分钟）')}</span><input id="model-idle-minutes" type="number" min="1" max="60" step="1" aria-describedby="model-idle-help"></label>
      <p id="model-idle-help" class="help">${label('默认 5 分钟。每次收到接口数据都会重新计时，长时间静默的模型可延长等待。')}</p>
      <label class="field" hidden><span class="field-label">${label('搜索模型 ID（最多显示 300 个匹配项）')}</span><input id="model-filter" type="search" autocomplete="off" data-no-translate></label>
      <label class="field"><span class="field-label">${label('选用模型')}</span><select id="set-model" data-no-translate disabled><option value="">${label('先点连接')}</option></select></label>
      <label class="field"><span class="field-label">${label('推理强度')}</span><select id="set-reasoning"><option value="auto">${label('跟随模型（默认）')}</option><option value="none">${label('关闭推理 · none')}</option><option value="minimal">${label('极低 · minimal')}</option><option value="low">${label('低 · low')}</option><option value="medium">${label('中 · medium')}</option><option value="high">${label('高 · high')}</option><option value="xhigh">${label('极高 · xhigh')}</option><option value="max">${label('最高 · max')}</option></select></label>
      <p class="help" id="model-reasoning-help"></p>
      <label class="field"><span class="field-label">${label('测试一句')}</span><input id="set-ping" type="text" data-no-translate value="${label('请只回复：收到')}"></label>
      <div class="row"><button type="button" class="btn" id="set-test">${label('发送测试')}</button></div>
      <p id="set-reply" class="help" role="status" data-no-translate>${label('还没有发送。')}</p>
      <label class="field"><span class="field-label">${label('模型倾向')}</span><select id="set-profile"><option value="default">${label('默认中文')}</option><option value="weak-zh">${label('中文弱，用英文提示')}</option><option value="weak-en">${label('英文弱，用中文提示')}</option><option value="strict">${label('审核严，不含 18+')}</option></select></label>
      <label class="field"><span class="field-label">${label('温度')}</span><input id="set-temp" type="range" min="0" max="2" step="0.1"></label>`;
  }

  function mount(host,{flushSettings,scheduleSettings,reopen,profileId:requestedProfileId}) {
    const {toast,flyPlane}=root.TAUI, api=root.NIJANModel;
    const allProfiles=api.profiles(), activeId=allProfiles.find(row=>row.active)?.id;
    const targeted=requestedProfileId!=null && requestedProfileId!=='';
    if(targeted && !allProfiles.some(row=>row.id===requestedProfileId))
      throw Object.assign(new Error(tr('本次选择的模型配置已不存在，请重新选择。')),{code:'profile-missing'});
    const profileId=targeted ? requestedProfileId : activeId;
    const editingTarget=targeted && profileId!==activeId;
    const model=api.load(requestedProfileId);
    const field=id=>host.querySelector('#'+id);
    const targetNote=field('model-target-profile-note');
    if (targetNote) {
      const targetRow=allProfiles.find(row=>row.id===profileId);
      targetNote.hidden=!editingTarget;
      targetNote.textContent=editingTarget && targetRow ? tr('model.editingTargetProfile',{name:targetRow.name}) : '';
    }
    const choices=field('connection-profiles'), modelId=field('model-id'), windowInput=field('model-window');
    const nameInput=field('profile-name'),fast=field('model-fast-profile'),removeProfile=field('delete-profile');
    function paintFastProfile(){
      const rows=api.listProfiles(),selected=api.fastProfileId();
      const add=(id,label,disabled=false)=>{
        const option=document.createElement('option');
        option.value=id;option.textContent=label;option.disabled=disabled;
        fast.append(option);
      };
      fast.replaceChildren();
      add('',tr('跟随全局主模型'));
      for(const row of rows)add(row.id,[row.name,row.model,!row.ready && tr('未就绪')].filter(Boolean).join(' · '),!row.ready);
      if(selected && !rows.some(row=>row.id===selected))add(selected,tr('未就绪'),true);
      fast.value=selected;
    }
    const outputInput=field('model-max-output');
    const provider=field('set-provider'), protocol=field('set-protocol'), base=field('set-base');
    const mode=field('vertex-auth-mode'), proxy=field('use-desktop-proxy'), allowEmpty=field('model-allow-empty-key');
    const connectStatus=field('model-connect-status'), reply=field('set-reply');
    const desktop=!!root.nijanDesktop?.modelRequest;
    const values={
      'set-provider':'providerId', 'set-base':'baseUrl', 'set-key':'key', 'model-id':'model', 'set-protocol':'protocol',
      'set-reasoning':'reasoningEffort', 'set-profile':'profile', 'set-temp':'temperature',
      'vertex-auth-mode':'vertexAuthMode', 'vertex-region':'vertexRegion', 'vertex-project-id':'vertexProjectId',
      'vertex-proxy-url':'vertexProxyUrl','vertex-proxy-key':'vertexProxyKey',
      'azure-deployment':'azureDeployment', 'azure-api-version':'azureApiVersion',
      'cloudflare-account-id':'cloudflareAccountId', 'openrouter-referer':'openRouterReferer',
      'openrouter-title':'openRouterTitle',
    };
    for (const [id,key] of Object.entries(values)) field(id).value=model[key] ?? '';
    proxy.checked=model.useDesktopProxy;
    const prefixCache=field('model-prefix-cache');prefixCache.checked=model.prefixCache!==false;
    allowEmpty.checked=model.allowEmptyKey;
    proxy.parentElement.hidden=!desktop;
    const connected=()=>keyNote.isConnected;
    const keyInput=host.querySelector('#set-key'), keyNote=host.querySelector('#model-key-status'), keyRetry=host.querySelector('#model-key-retry');
    const keyRebuild=host.querySelector('#model-key-rebuild'),review=host.querySelector('#model-key-rebuild-review');
    const confirmRebuild=host.querySelector('#model-key-rebuild-confirm'),cancelRebuild=host.querySelector('#model-key-rebuild-cancel');
    const modelGeneration=api.credentialStatus().generation;
    const connect=field('set-connect'), test=field('set-test');
    let requestVersion=0, testController, connectController;
    function resetRequests() {
      requestVersion++;
      testController?.abort();
      connectController?.abort();
      testController=connectController=null;
      const status=api.credentialStatus();
      test.disabled=connect.disabled=status.locked || status.opening;
      reply.textContent='';
      connectStatus.textContent=tr('点连接后，从接口列出的模型里选一个。不用手填名称。');
    }
    function currentRequest(version) {
      return connected() && requestVersion===version && api.credentialStatus().generation===modelGeneration &&
        api.profiles().some(row=>row.id===profileId && (targeted || row.active));
    }
    let reviewedToken=null,rebuilding=false;
    function paintKeyStatus(){
      const status=api.credentialStatus();
      keyNote.textContent=tr(status.issue || (status.opening?'正在解锁保存的密钥…':status.pending?'正在保护模型密钥…':
        root.nijanDesktop?'模型密钥由操作系统保护。':'模型密钥使用此浏览器的本地加密密钥保护。'));
      if (status.catalogWarning && !status.issue && !status.opening && !status.pending)
        keyNote.textContent+=' '+tr(status.catalogWarning);
      keyRetry.hidden=!status.issue;
      keyRetry.disabled=status.opening;
      keyRebuild.hidden=!status.recoverable;
      const restoring=status.recoveryKind==='restore';
      keyRebuild.textContent=tr(restoring?'恢复已保存的连接':'重建模型连接');
      review.querySelector('p').textContent=restoring?
        tr('model.recoverSavedCount',{count:status.recoveryCount}):
        tr('原配置将留在此设备。请重新填写模型地址和密钥。');
      if(reviewedToken!==status.recoveryToken || !status.recoverable)reviewedToken=null;
      review.hidden=reviewedToken==null;
      keyRebuild.setAttribute('aria-expanded',String(!review.hidden));
      const locked=status.opening || status.locked;
      removeProfile.disabled=locked || api.profiles().length<=1;
      paintFastProfile();
      for(const el of host.querySelectorAll('#settings-model-panel input,#settings-model-panel select,#settings-model-panel button')){
        if([keyRetry,keyRebuild,confirmRebuild,cancelRebuild].includes(el))continue;
        if(locked)el.disabled=true;
      }
    }
    function keyEvent(){
      if(!keyNote.isConnected){root.removeEventListener('quilvori-credential-status',keyEvent);return;}
      const status=api.credentialStatus();
      if (status.generation!==modelGeneration) resetRequests();
      if(!status.opening && status.generation!==modelGeneration){queueMicrotask(refreshCredentialsForm);return;}
      paintKeyStatus();
    }
    if(host.keyStatusListener)root.removeEventListener('quilvori-credential-status',host.keyStatusListener);
    host.keyStatusListener=keyEvent;
    root.addEventListener('quilvori-credential-status',keyEvent);
    keyRetry.onclick=async()=>{try{await api.retryCredentials();}catch(_){}refreshCredentialsForm();};
    keyRebuild.onclick=()=>{
      reviewedToken=api.credentialStatus().recoveryToken;paintKeyStatus();
      if(!review.hidden)cancelRebuild.focus();
    };
    cancelRebuild.onclick=()=>{reviewedToken=null;paintKeyStatus();keyRebuild.focus();};
    confirmRebuild.onclick=async()=>{
      const token=reviewedToken;reviewedToken=null;
      rebuilding=true;
      const job=api.rebuildCredentials(token);paintKeyStatus();
      try{await job;if(host.classList.contains('show'))host.querySelector('#set-base')?.focus();}
      catch(error){if(keyNote.isConnected){paintKeyStatus();keyRetry.focus();toast(tr(error.message),{kind:'error'});}}
      finally{rebuilding=false;}
    };
    choices.innerHTML = api.profiles().map(row=>`<option value="${esc(row.id)}" ${row.id===profileId?'selected':''}>${esc(row.name)}</option>`).join('');
    function restoreSetting(error) {
      if (keyNote.isConnected) {
        const tab = host.querySelector('[data-settings-tab][aria-selected="true"]')?.id;
        const focus = document.activeElement?.id;
        reopen(true, targeted);
        if (tab) document.getElementById(tab)?.click();
        if (focus) document.getElementById(focus)?.focus();
      }
      toast(tr(error.message),{kind:'error', category:'ai', event:'模型连接异常', settings:true});
    }
    const guardSetting = handler => event => {
      try { return handler(event); }
      catch (error) { restoreSetting(error); }
    };
    function refreshCredentialsForm() {
      if (!keyNote.isConnected) return;
      // Only an explicit rebuild can replace an unavailable target with a fresh form.
      const keepProfile=targeted && (!rebuilding || api.profiles().some(row=>row.id===profileId));
      try { flushSettings(); reopen(false, keepProfile); }
      catch (error) { restoreSetting(error); }
    }
    const changeProfile = fn => guardSetting(() => {
      if (!flushSettings()) {choices.value=profileId; return;}
      resetRequests();fn();reopen();
      root.NIJANStudio?.paintConnection?.();
      root.TAAuthoringPresetPanel?.refreshBadge();
    });
    choices.onchange = changeProfile(()=>api.selectProfile(choices.value));
    host.querySelector('#add-profile').onclick = changeProfile(()=>api.newProfile(host.querySelector('#profile-name').value));
    field('rename-profile').onclick=guardSetting(()=>{
      if(!nameInput.value.trim()){
        nameInput.value=allProfiles.find(row=>row.id===profileId).name;
        nameInput.focus();nameInput.select();
        return;
      }
      if(!flushSettings())return;
      resetRequests();
      api.renameProfile(profileId,nameInput.value);
      reopen(false,targeted);
      root.NIJANStudio?.paintConnection?.();
    });
    field('duplicate-profile').onclick=changeProfile(()=>api.duplicateProfile(profileId,nameInput.value));
    fast.onchange=guardSetting(()=>{
      const selected=fast.value;
      if(!flushSettings()){paintFastProfile();return;}
      api.setFastProfile(selected);
    });
    removeProfile.onclick=async()=>{
      const ui=root.TAUI,lib=ui.state.lib;
      try{
        if(!flushSettings())return;
        await api.flushCredentials();
        if(!connected() || api.credentialStatus().generation!==modelGeneration)return;
        const overrides=lib.settings.authoringBasePreset?.byProfile;
        const bound=overrides && Object.hasOwn(overrides,profileId);
        const body=document.createElement('p');
        body.dataset.noTranslate='';
        const name=allProfiles.find(row=>row.id===profileId).name;
        body.textContent=[tr('model.confirmDelete',{name}),
          api.fastProfileId()===profileId && tr('轻量任务将改为跟随全局主模型。'),
          bound && tr('此配置的底层创作预设绑定也会移除。')].filter(Boolean).join(' ');
        // ask() reuses the modal root. Retire this form before replacing it.
        detach();
        host.flushSettings=null;
        const answer=await ui.ask({title:tr('删除配置'),body,actions:[
          {id:'cancel',label:tr('取消')},{id:'delete',label:tr('删除配置'),kind:'btn-danger'}]});
        if(answer==='delete'){
          if(ui.state.lib!==lib || api.credentialStatus().generation!==modelGeneration ||
              lib.settings.authoringBasePreset?.byProfile!==overrides)throw Error(tr('另一窗口已修改模型配置。请重新打开工作台再编辑。'));
          api.deleteProfile(profileId);
          if(bound){delete overrides[profileId];ui.markDirty('settings');}
          await api.flushCredentials();
        }
        reopen(false,answer!=='delete' && targeted);
        root.NIJANStudio?.paintConnection?.();
        root.TAAuthoringPresetPanel?.refreshBadge();
      }catch(error){
        if(!connected() && !host.classList.contains('show'))reopen(false,false);
        toast(tr(error.message),{kind:'error'});
      }
    };
    function saveModel(patch) {
      const rows = api.profiles();
      if (api.credentialStatus().generation !== modelGeneration ||
          !rows.some(row=>row.id===profileId && (targeted || row.active)))
        throw new Error('另一窗口已修改模型配置。请重新打开工作台再编辑。');
      return api.save(patch, requestedProfileId);
    }
    windowInput.value = model.contextWindow || '';
    outputInput.value = model.maxOutputTokens || '';
    function paintPresets(input,attribute) {
      const current = input.value.trim();
      for (const btn of host.querySelectorAll('['+attribute+']')) {
        const active = btn.getAttribute(attribute) === current;
        btn.setAttribute('aria-pressed', String(active));
        btn.classList.toggle('btn-primary', active);
      }
    }
    const paintWindowPresets = () => paintPresets(windowInput,'data-window-preset');
    const paintOutputPresets = () => paintPresets(outputInput,'data-output-preset');
    paintWindowPresets();paintOutputPresets();
    const idleInput = host.querySelector('#model-idle-minutes');
    idleInput.value = model.idleMinutes;
    const paintInfo = () => {
      const info = api.capabilities(profileId), unknown = tr('接口未提供');
      host.querySelector('#model-info').textContent = [
        tr('接口上下文')+' · '+(info.context || unknown),
        tr('最大输出（token）')+' · '+(info.maxTokens || unknown),
        tr('创作请求上限（字符）')+' · '+api.requestLimit(info.context,profileId),
        tr('支持的推理强度')+' · '+(info.efforts.join(', ') || unknown),
        tr('推荐推理强度')+' · '+(info.recommended || unknown),
      ].join('  |  ');
      const budget=api.outputBudget('pair-review',profileId),observed=api.observedOutput(profileId);
      const sources={manual:'手动设置',model:'接口目录上报',observed:'本会话实测上限',estimated:'本会话截断估算（无用量）',conservative:'保守默认值'};
      const line=document.createElement('span');
      line.dataset.modelBudget=budget.source;
      const hard=budget.source==='estimated'?api.outputBudget('pair-review',profileId,{measuredOnly:true}):budget;
      line.textContent=tr('model.batchBudget',{limit:hard.effectiveMaxOutput,source:tr(sources[hard.source]),
        thinking:hard.thinkingReserve,safe:Math.min(budget.safeOutputTokens,hard.effectiveMaxOutput-hard.thinkingReserve)});
      const infoPanel=field('model-info');
      infoPanel.append(document.createElement('br'),line);
      if(observed.tokens){
        const peak=document.createElement('span');peak.dataset.modelObserved='';
        peak.textContent=observed.kind==='estimated'
          ? tr(sources.estimated)+' · '+tr('model.estimatedPeak',{count:observed.estimated})
          : tr('model.observedPeak',{count:observed.measured});
        const reset=document.createElement('button');
        reset.type='button';reset.className='btn btn-small';reset.dataset.modelObservedReset='';
        reset.textContent=tr('重置本会话上限');
        const {opening,locked}=api.credentialStatus();
        reset.disabled=opening || locked;
        reset.onclick=()=>{
          api.clearObservedOutput(profileId);
          paintInfo();
          root.NIJANStudio?.paintConnection?.();
          outputInput.focus();
        };
        infoPanel.append(document.createElement('br'),peak,' ',reset);
      }
      infoPanel.append(document.createElement('br'),tr('创作长卡时，优先选择上下文窗口充足、单次输出较长且支持分批续写的模型。'));
      const reasoningHelp = {
        gemini:'模型提供的思考摘要可在 AI 创作的任务记录中查看。可用推理档位取决于 Gemini 模型。',
        anthropic:'Claude 按所选强度分配思考预算。选择跟随模型或关闭时，不启用扩展思考。',
        cohere:'Cohere 支持跟随模型或关闭推理。',
      };
      const reasoning=field('set-reasoning');
      for (const option of reasoning.options)
        option.disabled=protocol.value==='cohere' && !['auto','none'].includes(option.value);
      host.querySelector('#model-reasoning-help').textContent = tr(reasoningHelp[protocol.value] ||
        '较高强度通常需要更长时间。可用档位取决于模型和接口，默认不额外发送推理参数。');
    };
    function paintModels(names, selected) {
      const pick=field('set-model'), filter=field('model-filter');
      filter.closest('label').hidden=names.length<=300;
      filter.value='';
      const paint=()=>{
        const query=filter.value.trim().toLowerCase();
        const matches=query ? names.filter(name=>name.toLowerCase().includes(query)) : names;
        const visible=matches.slice(0,300);
        if (selected && matches.includes(selected) && !visible.includes(selected)) {
          visible.pop();
          visible.unshift(selected);
        }
        pick.disabled=!visible.length;
        pick.replaceChildren(new Option(tr(names.length?'选择模型':'先点连接'),''),
          ...visible.map(name=>new Option(name,name)));
        if (visible.includes(selected)) pick.value=selected;
      };
      filter.oninput=paint;
      paint();
    }
    const selectedModelId = config => config.protocol === 'gemini' ? providers.geminiModelId(config.model) : config.model;
    const selected = selectedModelId(model);
    paintModels([...new Set([...api.rememberedModels({current:true,profileId:requestedProfileId}),selected].filter(Boolean))],selected);
    paintInfo();

    function paintProvider() {
      const item=providers.getProvider(provider.value);
      const vertex=item.id==='vertexai', full=vertex && mode.value==='full', reverse=vertex && mode.value==='proxy';
      for (const row of host.querySelectorAll('[data-fields]')) row.hidden=!item.fields.includes(row.dataset.fields);
      field('model-specific').hidden=!item.fields.some(name=>name!=='local');
      base.closest('label').hidden=vertex || item.id==='cloudflare';
      base.placeholder=item.id==='azure'?'https://example.openai.azure.com':'https://api.openai.com/v1';
      keyInput.closest('label').hidden=full || reverse;
      protocol.disabled=vertex || item.id==='cohere' || item.id==='cloudflare';
      for (const option of protocol.options)
        option.disabled=item.id==='azure' && providers.catalogProtocol(option.value)!=='openai';
      field('vertex-region').closest('label').hidden=reverse;
      field('vertex-project-id').closest('label').hidden=mode.value!=='express';
      field('vertex-full').hidden=!full;
      field('vertex-proxy').hidden=!reverse;
      field('vertex-desktop-warning').hidden=desktop;
      field('vertex-secrets').hidden=!desktop;
      proxy.disabled=full;
      proxy.checked=full || desktopPreference;
      field('model-profile-hint').hidden=!(keyInput.value.trim() || field('vertex-proxy-key').value.trim() ||
        headers.childElementCount || account);
      const hint=field('model-provider-hint');
      hint.hidden=true;
      if (item.allowEmptyKey && !keyInput.value.trim()) {
        hint.hidden=false;
        hint.textContent=tr(item.id==='ollama'?'Ollama 密钥可留空，无需填写占位词 ollama。':'本地模型无需占位密钥。');
      } else if (item.fields.includes('custom') && allowEmpty.checked && !providers.isLocalEndpoint(base.value)) {
        hint.hidden=false;
        hint.textContent=tr('免密钥仅适用于本机和局域网地址。');
      }
    }
    let desktopPreference=model.useDesktopProxy;

    const headers=field('model-header-list'), headerError=field('model-header-error');
    function addHeader({name='',value=''}={}) {
      const row=document.createElement('div');
      row.className='row qv-inline-grow';
      row.innerHTML=`<input data-header-name type="text" data-no-translate autocomplete="off" spellcheck="false"
          aria-label="${esc(tr('请求头名称'))}" placeholder="${esc(tr('请求头名称'))}">
        <input data-header-value data-no-translate type="password" autocomplete="off"
          aria-label="${esc(tr('请求头值'))}" placeholder="${esc(tr('请求头值'))}">
        <button type="button" class="btn btn-small" data-header-remove>${esc(tr('移除请求头'))}</button>`;
      headers.append(row);
      const [keyInput,valueInput,remove]=row.children;
      keyInput.value=name; valueInput.value=value;
      keyInput.oninput=valueInput.oninput=scheduleTarget;
      remove.onclick=guardSetting(()=>{row.remove();flushSettings();field('model-header-add').focus();});
      return keyInput;
    }
    for (const header of model.customHeaders) addHeader(header);
    field('model-headers').open=!!model.customHeaders.length;
    field('model-header-add').onclick=()=>addHeader().focus();
    function readHeaders() {
      const rows=Array.from(headers.children, row=>({
        name:row.querySelector('[data-header-name]').value,
        value:row.querySelector('[data-header-value]').value,
      })).filter(({name,value})=>name || value);
      try {
        const result=providers.validateHeaders(rows);
        headerError.hidden=true;
        return result;
      } catch (error) {
        headerError.textContent=error.message;
        headerError.hidden=false;
        return null;
      }
    }

    const accountInput=field('vertex-service-account'), accountStatus=field('vertex-account-status');
    const fileInput=field('vertex-json-file');
    let account=model.vertexServiceAccount, importVersion=0, accountError='';
    function paintAccount() {
      if (accountError) accountStatus.textContent=accountError;
      else if (!account) accountStatus.textContent=tr('粘贴或导入后将自动读取项目 ID。');
      else {
        try {
          const {projectId}=providers.serviceAccount(account);
          accountStatus.textContent=tr('model.accountProject',{project:projectId});
        } catch (error) { accountStatus.textContent=error.message; }
      }
      field('vertex-clear').hidden=!account && !accountError;
      field('vertex-clear').textContent=tr(accountError?'撤销本次输入':'清除服务账号');
    }
    // Never put a decrypted account back into the DOM. A bad replacement leaves the saved account intact.
    function replaceAccount(text) {
      resetRequests();
      accountInput.value='';
      accountError='';
      try {
        providers.serviceAccount(text);
        account=text;
      } catch (error) { accountError=error.message; }
      paintAccount();
      guardedFlush();
    }
    paintAccount();
    paintProvider();
    accountInput.oninput=()=>{importVersion++; replaceAccount(accountInput.value);};
    field('vertex-import').onclick=()=>fileInput.click();
    fileInput.onchange=async()=>{
      const file=fileInput.files[0];
      if (!file) return;
      fileInput.value='';
      const version=++importVersion;
      let text='';
      try {
        if (file.size<=65536) text=await file.text();
      } catch { /* Present one safe error, without the filename or parser diagnostics. */ }
      if (connected() && version===importVersion && provider.value==='vertexai' && mode.value==='full') replaceAccount(text);
    };
    field('vertex-clear').onclick=()=>{
      importVersion++;
      if (!accountError) account='';
      accountError=''; accountInput.value='';
      paintAccount(); guardedFlush();
    };

    function connectionValues() {
      const result={};
      for (const [id,key] of Object.entries(values)) {
        const raw=field(id).value;
        result[key]=id==='set-temp' ? Number(raw) : field(id).type==='password' ? raw : raw.trim();
      }
      return {...result,contextWindow:Number(windowInput.value) || 0,allowEmptyKey:allowEmpty.checked,
        maxOutputTokens:Number(outputInput.value) || 0,
        useDesktopProxy:desktopPreference,prefixCache:prefixCache.checked,vertexServiceAccount:account};
    }
    // Compare with what the browser displayed. Opening settings must never rewrite a stored profile.
    let last=connectionValues(), lastHeaders=JSON.stringify(model.customHeaders);
    function save() {
      const next=connectionValues(), customHeaders=readHeaders();
      const patch=Object.fromEntries(Object.entries(next).filter(([key,value])=>value!==last[key]));
      if (customHeaders && JSON.stringify(customHeaders)!==lastHeaders) patch.customHeaders=customHeaders;
      if (Object.keys(patch).length) {
        const saved=saveModel(patch);
        windowInput.value=saved.contextWindow || '';
        outputInput.value=saved.maxOutputTokens || '';
        paintWindowPresets();paintOutputPresets();
        last=connectionValues();
        if (customHeaders) lastHeaders=JSON.stringify(customHeaders);
        if (Object.keys(patch).some(key=>!['reasoningEffort','profile','temperature','contextWindow','maxOutputTokens','prefixCache'].includes(key))) {
          resetRequests();
          paintModels(api.rememberedModels({current:true,profileId:requestedProfileId}),selectedModelId(saved));
        }
        paintProvider();
        paintKeyStatus();
        paintInfo();
        field('authoring-base-preset-panel')?.refreshPreview?.();
        root.NIJANStudio?.paintConnection?.();
      }
      return !!customHeaders && !(provider.value==='vertexai' && mode.value==='full' && accountError);
    }
    const guardedFlush=guardSetting(flushSettings);
    // Invalidate immediately, even before the debounced settings write.
    function scheduleTarget() { resetRequests(); scheduleSettings(); }
    function normalizeEffort() {
      const reasoning=field('set-reasoning');
      if (protocol.value==='cohere' && !['auto','none'].includes(reasoning.value)) reasoning.value='auto';
    }
    function chooseProvider(id) {
      const item=providers.getProvider(id);
      if (!item) return;
      importVersion++;
      provider.value=item.id;
      base.value=item.baseUrl;
      protocol.value=item.protocol;
      normalizeEffort();
      paintProvider();
      guardedFlush();
    }
    for (const button of host.querySelectorAll('[data-provider]')) button.onclick=()=>chooseProvider(button.dataset.provider);
    provider.onchange=()=>chooseProvider(provider.value);
    for (const id of Object.keys(values)) {
      if (id==='set-provider') continue;
      if (field(id).tagName==='SELECT') field(id).onchange=guardedFlush;
      else field(id).oninput=id==='set-temp' ? scheduleSettings : scheduleTarget;
    }
    protocol.onchange=()=>{normalizeEffort();guardedFlush();};
    allowEmpty.onchange=guardedFlush;
    prefixCache.onchange=guardedFlush;
    proxy.onchange=()=>{desktopPreference=proxy.checked;guardedFlush();};
    windowInput.oninput=()=>{paintWindowPresets();if(windowInput.validity.valid)scheduleSettings();};
    windowInput.onchange=()=>{paintWindowPresets();guardedFlush();};
    for (const btn of host.querySelectorAll('[data-window-preset]')) {
      btn.onclick = () => { windowInput.value = btn.dataset.windowPreset; paintWindowPresets(); guardedFlush(); };
    }
    // Do not replace a partially typed number with 1024 while the author pauses.
    outputInput.oninput=()=>{paintOutputPresets();if(outputInput.validity.valid)scheduleSettings();};
    outputInput.onchange=()=>{paintOutputPresets();guardedFlush();};
    for (const btn of host.querySelectorAll('[data-output-preset]')) {
      btn.onclick = () => { outputInput.value = btn.dataset.outputPreset; paintOutputPresets(); guardedFlush(); };
    }
    host.querySelector('#set-model').onchange = guardSetting(({target}) => {
      modelId.value = target.value;
      windowInput.value = outputInput.value = '';
      paintWindowPresets();paintOutputPresets();
      flushSettings();
    });
    modelId.oninput = () => { windowInput.value=outputInput.value=''; paintWindowPresets(); paintOutputPresets(); scheduleTarget(); };
    idleInput.onchange = guardSetting(() => {
      if (!idleInput.validity.valid) { idleInput.reportValidity(); return; }
      flushSettings();
      idleInput.value = saveModel({idleMinutes:idleInput.value}).idleMinutes;
    });

    function validDraft() {
      if (!headerError.hidden) {
        field('model-headers').open=true;
        return headerError.textContent;
      }
      return accountError;
    }
    function problem(target,detail,taskId) {
      const safe=root.TASystemMessagePanel?.clean(detail) ?? detail;
      target.textContent=safe;
      toast(safe,{kind:'error',category:'ai',taskId,settings:true,...(!taskId && {event:'模型连接异常'})});
    }
    function readyToSend(target) {
      try {
        if (flushSettings()) return true;
        problem(target,validDraft());
      } catch (error) { restoreSetting(error); }
      return false;
    }
    connect.onclick=async()=>{
      if (connect.disabled || !readyToSend(connectStatus)) return;
      const version=requestVersion;
      connectController=new AbortController();
      connect.disabled=true;
      connectStatus.textContent=tr('正在读取模型列表…');
      try {
        const {provider,protocol,models,selectedModel}=await api.connect({signal:connectController.signal,profileId:requestedProfileId});
        if (!currentRequest(version)) return;
        const message=tr('model.connected',{provider,count:models.length});
        const selected=selectedModel || tr('未选用');
        const detail=[message,tr('接口协议')+' · '+protocol,tr('选用模型')+' · '+selected].join('\n');
        toast(message,{kind:'success',category:'ai',event:'模型连接成功',title:tr('模型连接成功'),detail,
          models,model:selectedModel,protocol,settings:true,showDetails:true});
        paintModels(models,selectedModel);
        paintInfo();
        connectStatus.textContent=models.length ? message : tr('连上了，但接口没有返回模型。');
      } catch (error) { if (currentRequest(version)) problem(connectStatus,error.message || tr('连接失败')); }
      finally {
        if (currentRequest(version)) {
          connectController=null;
          if (!api.credentialStatus().locked && !api.credentialStatus().opening) connect.disabled=false;
        }
      }
    };
    test.onclick=async()=>{
      if (test.disabled || !readyToSend(reply)) return;
      let config;
      try { config=api.load(requestedProfileId); }
      catch (error) { restoreSetting(error); return; }
      if (!config.model) return problem(reply,tr('先选择一个模型。'));
      flyPlane(test);
      test.disabled=true;
      reply.textContent=tr('正在发送…');
      const version=requestVersion;
      testController=new AbortController();
      const {signal}=testController;
      try {
        const text=await api.testMessage(field('set-ping').value,{signal,profileId:requestedProfileId});
        if (!currentRequest(version)) return;
        const task=api.recordFor(signal);
        const name=providers.providerLabel(providers.getProvider(config.providerId));
        const message=tr('model.tested',{provider:name,model:config.model});
        const protocol=task?.protocol || config.protocol;
        const detail=[message,tr('接口协议')+' · '+protocol].join('\n');
        toast(message,{kind:'success',category:'ai',event:'模型测试成功',title:tr('模型测试成功'),taskId:task?.id,detail,
          model:config.model,protocol,showDetails:true});
        const safe=root.TASystemMessagePanel?.clean(text) ?? text;
        reply.textContent=safe.trim() ? tr('收到回复：')+'\n'+safe : tr('没有收到回复。');
      } catch (error) {
        if (currentRequest(version)) problem(reply,error.message || tr('没有收到回复。'),api.recordFor(signal)?.id);
      }
      finally {
        if (currentRequest(version)) {
          testController=null;
          if (!api.credentialStatus().locked && !api.credentialStatus().opening) test.disabled=false;
        }
      }
    };
    function finish() {
      // The workspace groups the legacy fields into cards. Keep dependent fields in their card.
      protocol.closest('.field').after(field('model-specific'));
      keyInput.closest('.field').after(field('model-advanced'));
      field('set-model').closest('.field').before(field('model-filter').closest('.field'));
      for(const input of [windowInput,outputInput]){
        const label=input.closest('label'),column=document.createElement('div');
        column.className='field';
        label.before(column);
        column.append(label,field(input.id+'-presets'));
      }
      paintKeyStatus();
      if (api.credentialStatus().opening) api.ready.then(refreshCredentialsForm);
    }
    async function settle() {
      const status=api.credentialStatus();
      if (!status.locked && !status.opening) await api.flushCredentials();
    }
    function detach() {
      resetRequests();
      root.removeEventListener('quilvori-credential-status',keyEvent);
      host.keyStatusListener=null;
    }
    return {save,connected,finish,settle,detach,guardedFlush,validDraft};
  }
  root.TAModelSettingsPanel={markup,mount};
})(globalThis);
