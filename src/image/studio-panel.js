(function(root) {
  'use strict';
  const identity=()=>root.TALibraryDB.identity();
  const entry=()=>document.querySelector('#stage [data-act="image-studio"]');
  const alertChanged='资料库已变化，请重新打开。';
  const errors={
    'invalid-provider':'请重新选择生图服务。',
    'invalid-url':'检查服务地址。仅本机回环地址可用 HTTP。',
    'invalid-key':'请填写密钥。仅本机 SD 和 ComfyUI 可免密钥。',
    'invalid-header':'检查自定义请求头，不能覆盖受保护的字段。',
    'invalid-service-account':'请填写有效的服务账号 JSON。',
    'invalid-vertex':'请核对 Vertex 的项目、区域与鉴权方式。',
    'desktop-required':'完整 OAuth2 鉴权需要桌面版。',
    'no-model':'请填写模型 ID。',
    'invalid-params':'请检查提示词、画幅和参数范围。',
    'invalid-reference':'请检查参考图数量、大小和参考模式。',
    'unsupported-reference':'此配置无法传递参考图。请更换服务或检查工作流的图片绑定。',
    'invalid-workflow':'请检查 API 格式工作流及节点路径。',
    'invalid-image':'图片格式无效或无法解码。',
    'image-invalid':'图片格式无效或无法解码。',
    'unsafe-url':'已阻止不安全的图片地址。',
    'browser-url':'浏览器无法安全下载远程图片，请使用桌面版或 Base64 输出。',
    redirect:'已阻止服务重定向，请直接填写最终地址。',
    'invalid-zip':'生图服务返回的压缩包无效。',
    'too-large':'图片或响应超出大小限制。',
    'response-limit':'图片或响应超出大小限制。',
    'safety-blocked':'服务已拦截本次请求，请调整提示词或参考图。',
    quota:'配额不足或请求过于频繁，请稍后再试。',
    'auth-failed':'鉴权失败，请检查密钥与访问权限。',
    'protocol-error':'服务返回格式不符，请核对模型和协议。',
    'request-failed':'请求失败，请检查服务地址和模型。',
    network:'连接失败，请检查网络、服务地址与跨域设置。',
    timeout:'请求超时，请检查服务状态。',
    cancelled:'已停止本次任务。',
    'credential-unavailable':'无法读写加密凭证，请检查本机安全存储。',
    'profile-invalid':'请检查配置名称和必填项。',
    'profile-changed':'配置已变化，请重新打开工坊。',
    'connection-changed':'文本模型连接已变化，请重新确认提炼范围。',
    'library-changed':alertChanged,
    'library-revision':alertChanged,
    'gallery-changed':'草稿或固定状态已变化，请核对后再删除。',
    'gallery-storage':'无法读写草稿，请检查本机存储空间。',
    'gallery-limit':'草稿空间不足，请取消固定或删除部分图片。',
    'wallpaper-format':'请选择 PNG、JPEG 或 WebP 壁纸。',
    'wallpaper-dimensions':'图片尺寸过大或无效。',
    'wallpaper-save-size':'压缩后图片仍然过大。',
    'wallpaper-decode':'图片无法解码。',
    'wallpaper-webp':'无法生成有效的 WebP 壁纸，请换一张草稿。',
    'wallpaper-stale':'主题已在其他位置更改，请重新打开。',
    'prompt-empty':'请先勾选有内容的创作素材。',
    'no-prompt':'填写正向提示词后再生成。',
    'unsafe-input':'请移除提示词或工作流中的凭证。',
    'stale-draft':'请选择其他草稿，原图已变化。',
    'prompt-failed':'提炼失败，请检查文本模型或手动填写提示词。',
    'card.localPortrait':'图片格式无效或无法解码。',
    '版本库存储不可用':'版本库存储不可用',
    '资料库已变化，请重新打开。':alertChanged,
    'sync.staleWork':'sync.staleWork',
  };
  const errorKey=code=>Object.hasOwn(errors,code)?errors[code]:'操作失败，请检查配置与本机存储。';
  function seedText({seed,seedSource}) {
    const {t}=root.TAUI;
    if (root.TAImageAdapters.validSeed(seed)) {
      if (seedSource==='actual') return t('image.actualSeed',{seed});
      if (seedSource==='requested') return t('image.requestedSeed',{seed});
    }
    return t('种子未知');
  }
  const metrics=image=>root.TAUI.t('image.metrics',{width:image.width,height:image.height,
    kb:(image.bytes/1024).toFixed(1),seed:seedText(image)});
  const bindings=[
    ['prompt','正向提示词','6.inputs.text'],['negative','负向提示词','7.inputs.text'],
    ['seed','随机种子','3.inputs.seed'],['width','图像宽度','5.inputs.width'],
    ['height','图像高度','5.inputs.height'],['count','生成张数','5.inputs.batch_size'],
    ['image','参考图文件名','10.inputs.image'],['steps','采样步数','3.inputs.steps'],['cfg','提示词引导系数','3.inputs.cfg'],
  ];
  const sizes={'1:1':[1024,1024],'2:3':[768,1152],'3:2':[1152,768],'3:4':[768,1024],'4:3':[1024,768],
    '4:5':[768,960],'5:4':[960,768],'9:16':[576,1024],'16:9':[1024,576],'21:9':[1344,576]};
  const ratioLabels={'2:3':'2:3 竖卡','3:4':'3:4 半身','1:1':'1:1 头像','16:9':'16:9 宽屏场景','21:9':'21:9 超宽场景'};
  const raster=url=>typeof url==='string' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(url);
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  let current;

  // Keep the description outside the collapsible picker. A credentials event
  // can change the notice, but only a new click can confirm a new recipient.
  function sourceConsent(get,id) {
    const model=root.NIJANModel;
    let confirmed=model.connectionIdentity();
    get('craft').setAttribute('aria-describedby',id);
    function update() {
      const connection=model.connectionIdentity();
      get('source-note').textContent=root.TAUI.t(connection!=null?
        '仅将勾选的内容交给文本模型提炼。':'未配置文本模型，将在本机拼装提示词。');
      if(connection!=null && connection!==confirmed)get('sources').open=true;
      return connection;
    }
    function count() {
      const text=root.TAUI.t('image.sources',{count:get('checks').querySelectorAll('input:checked').length});
      get('source-count').textContent=get('source-total').textContent=text;
    }
    get('checks').onchange=count;
    root.addEventListener('quilvori-credential-status',update);
    return {
      count,
      ready(){confirmed=update();if(confirmed!=null)get('sources').open=true;},
      capture(){
        const expected=update();
        if(expected!==confirmed)fail('connection-changed');
        return expected;
      },
      changed(){confirmed=update();get('sources').open=true;},
      close(){root.removeEventListener('quilvori-credential-status',update);},
    };
  }

  // Keep a one-click undo bound to the exact library, version and assets the author approved.
  function saved(kind,original,updated,message) {
    const ui=root.TAUI, store=root.TAStore, history=root.TAHistory;
    const owner=identity(), before=structuredClone(original), after=structuredClone(updated);
    const field=kind==='characters'?'avatarAssetId':'coverAssetId';
    const image=id=>store.byId(ui.state.lib.assets,id)?.dataUrl;
    const prior=image(before[field]), approved=image(after[field]);
    const seq=history.snapshotSeq(updated);
    offerUndo(message,async()=>{
      const row=seq!=null && await history.get(seq);
      if (owner!==identity() || !row || row.kind!==kind || !store.sameId(row.id,before.id) ||
          !store.sameValue(row.value,before) || !store.sameValue(store.byId(ui.state.lib[kind],after.id),after) ||
          prior!==image(before[field]) || approved!==image(after[field])) fail('library-changed');
      await history.restore(row,after);
    });
  }
  function offerUndo(message,apply) {
    const ui=root.TAUI;
    ui.toast(message,{kind:'success',id:'image-undo',duration:15000,action:{
      label:ui.t('撤销本次采纳'),onClick:async()=>{
        try {
          await apply(); ui.renderStage(); entry()?.focus({preventScroll:true});
          ui.toast(ui.t('已撤销本次采纳。'),{kind:'success'});
        } catch { ui.toast(ui.t('作品、素材或快照已变化，无法直接撤销。'),{kind:'warning'}); }
      },
    }});
  }
  function assetSaved(asset) {
    const owner=identity(), approved=structuredClone(asset);
    offerUndo(root.TAUI.t('已收入素材库。'),async()=>{
      const ui=root.TAUI, lib=ui.state.lib, actions=root.TALibraryActions;
      if (identity()!==owner || !root.TAStore.sameValue(root.TAStore.byId(lib.assets,approved.id),approved)) fail('library-changed');
      const plan=actions.plan(lib,'assets',approved.id);
      if (plan.refs.length || root.TAThemeWorkshop?.referencesAsset(approved.id)) fail('library-changed');
      const {library,trash}=actions.remove(lib,plan);
      await ui.commitLibrary(library,[],false,null,{trash:{add:trash}});
    });
  }

  function open({mode='asset',targetId,opener,worldBookId,themeDraft,onAdopt,prompt=''}={}) {
    if (current?.task.restore()) return;
    current?.close();
    const ui=root.TAUI, store=root.TAStore, {esc,t}=ui;
    const providers=root.TAImageProviders, client=root.TAImageClient, gallery=root.TAImageGallery, craft=root.TAImagePromptCraft;
    const character=mode==='character', world=mode==='world', wallpaper=mode==='wallpaper';
    const kind=character?'characters':world?'worldBooks':null;
    const owner=identity(), selectedId=()=>ui.state.sel[character?'character':'book'];
    const route=ui.state.route, selection=selectedId();
    const work=kind && store.byId(ui.state.lib[kind],targetId ?? selection);
    if (kind && !work) { ui.toast(t(alertChanged),{kind:'warning'}); return; }
    const original=work && structuredClone(work), oldId=character?work.avatarAssetId:world?work.coverAssetId:null;
    const oldImage=store.byId(ui.state.lib.assets,oldId)?.dataUrl;
    const docs=structuredClone(ui.state.lib.writingReferences || []), visual=craft.visualReferences(docs);
    const preferred=new Set(visual), sources=[...visual,...docs.filter(row=>!preferred.has(row))];
    const dialog=document.createElement('dialog');
    dialog.className='image-studio'; dialog.setAttribute('aria-labelledby','image-studio-title');
    const label=key=>esc(t(key)), icon=name=>root.TAWorkspace.icon(name);
    const button=(key,text,cls='',symbol='')=>`<button type="button" data-is="${key}" class="btn ${cls}">${symbol?icon(symbol):''}${label(text)}</button>`;
    const field=(text,control,cls='')=>`<label class="is-field ${cls}"><span>${label(text)}</span>${control}</label>`;
    const input=(key,attrs='')=>`<input data-is="${key}" autocomplete="off" spellcheck="false" data-no-translate ${attrs}>`;
    const area=(key,rows,attrs='')=>`<textarea data-is="${key}" autocomplete="off" data-no-translate spellcheck="false" rows="${rows}" ${attrs}></textarea>`;
    const number=(key,min,max,value,step=1)=>input(key,`type="number" min="${min}" max="${max}" step="${step}" value="${value}" required`);
    const option=(value,name,raw=false)=>`<option value="${esc(value)}"${raw?' data-no-translate':''}>${raw?esc(name):label(name)}</option>`;
    const select=(key,choices)=>`<select data-is="${key}">${choices.map(([id,name])=>option(id,name)).join('')}</select>`;
    const check=(key,text)=>`<label class="is-check">${input(key,'type="checkbox"')}<span>${label(text)}</span></label>`;
    const providerOptions=providers.groups.map(group=>`<optgroup label="${label(group.label)}">${providers.providers
      .filter(item=>item.group===group.id).map(item=>option(item.id,item.label)).join('')}</optgroup>`).join('');
    const modelHint=label('选择或输入模型 ID');
    const title=character?'角色立绘':world?'世界书封面':wallpaper?'AI 生成壁纸':'素材库';
    const assetKinds={avatar:'头像',expression:'表情',background:'背景 / 壁纸'};
    const repeated=wallpaper && root.TAWorkRelations.duplicateNames(ui.state.lib.worldBooks);
    const cards=ui.state.lib.characters, duplicates=root.TAWorkRelations.duplicateNames(cards);
    dialog.innerHTML=`
      <header class="is-heading">
        <span class="is-mark">${icon('themes')}</span>
        <div><h2 id="image-studio-title">${label('AI 绘卷工坊')}</h2><p>${label(title)}${work || themeDraft?` · <b data-no-translate>${esc((work || themeDraft).name)}</b>`:''}</p></div>
        ${button('minimize','收起到后台','btn-small')}
        ${button('close','关闭','btn-small','close')}
      </header>
      <div class="is-scroll" data-is="body">
        <details class="is-config" data-is="config">
          <summary>${icon('settings')}<strong>${label('生图配置')}</strong><span data-is="summary" data-no-translate></span>${icon('chevron')}</summary>
          <div class="is-config-body is-stack">
            <div class="is-row">
              ${field('命名配置','<select data-is="profile" data-no-translate></select>','is-grow')}
              ${button('new-profile','新建配置','btn-small','plus')}
              ${button('remove-profile','删除配置','btn-small btn-danger')}
            </div>
            <div class="is-grid is-three">
              ${field('配置名称',input('name','maxlength="80" type="text"'))}
              ${field('生图服务',`<select data-is="provider">${providerOptions}</select>`)}
              ${field('生图模型',input('model',`list="is-models" placeholder="${modelHint}" maxlength="256"`))}
              <datalist id="is-models" data-no-translate></datalist>
            </div>
            <div class="is-grid is-three" data-is="vertex">
              ${field('鉴权方式',select('vertexAuthMode',[['express','Express'],['proxy','代理模式'],['full','完整 OAuth2']]))}
              ${field('Vertex 区域',select('vertexRegion',root.TAModelProviders.vertexRegions.map(value=>[value,value])))}
              ${field('项目 ID（可选）',input('vertexProjectId'))}
              ${field('代理地址',input('vertexProxyUrl','type="url"'))}
              ${field('代理密钥',input('vertexProxyKey','type="password"'))}
            </div>
            <div class="is-grid">
              ${field('服务地址',input('baseUrl','type="url" maxlength="2048"'))}
              ${field('密钥或令牌',input('key','type="password"'))}
              ${field('服务账号 JSON',area('vertexServiceAccount',3,'class="is-private" maxlength="65536"'))}
            </div>
            <details class="is-extra" data-is="extras">
              <summary>${label('自定义请求头')}</summary>
              ${field('每行填写一个请求头',area('customHeaders',2,'class="is-private" maxlength="16384" placeholder="X-Route: v1"'))}
            </details>
            <div class="is-stack" data-is="comfy">
              ${field('ComfyUI 工作流（API 格式 JSON）',area('workflow',4,'class="is-mono"'))}
              <div class="is-row">${button('import','导入工作流','btn-small')}${input('workflow-file','type="file" accept=".json,application/json" hidden')}
                <p class="is-note is-grow">${label('填写节点与字段路径。正向提示词必填，使用参考图时还需绑定图片。')}</p></div>
              <div class="is-grid is-three">${bindings.map(([key,text,hint])=>field(text,input('bind-'+key,`placeholder="${hint}"`))).join('')}</div>
            </div>
            <div class="is-row">
              <p class="is-note is-grow" data-is="security"></p>
              ${check('clearSecrets','不沿用已存凭证')}
              ${button('connect','测试连接','btn-small')}${button('save-profile','保存配置','btn-primary btn-small','checkmark')}
            </div>
          </div>
        </details>
        <div class="is-workspace">
          <section class="is-stack is-compose">
            <h3>${icon('studio')}${label('画面设定')}</h3>
            <div class="is-row is-vision-tools">
              ${button('vision-prompt','看图反推生图提示词','btn-small','eye')}
              ${!character && cards.length?field('目标角色卡','<select data-is="vision-card">'+
                option('','不选用')+cards.map(card=>option(card.id,root.TAWorkPage.itemLabel(card,duplicates),true)).join('')+'</select>','is-grow'):''}
              ${button('vision-consistency','图文一致性核对','btn-small')}
              ${button('expressions','批量表情差分','btn-small')}
            </div>
            ${wallpaper?field('场景世界书（可选）',`<select data-is="world-book">${option('','自由写词')}${
              ui.state.lib.worldBooks.map(book=>option(book.id,root.TAWorkPage.itemLabel(book,repeated),true)).join('')}</select>`):''}
            <details class="is-sources" data-is="sources">
              <summary>${label('提炼素材')}<span data-is="source-count"></span>${icon('chevron')}</summary>
              <div data-is="checks">${world || wallpaper?'<div data-is="book-checks"></div>':''}</div>
            </details>
            <p class="is-note" data-is="source-info" id="is-source-info">
              <span data-is="source-note"></span> <strong data-is="source-total"></strong>
            </p>
            <div class="is-row">
              ${field('提示词风格',select('style',[['natural','自然语言'],['tags','标签式']]),'is-grow')}
              ${button('craft',wallpaper?'提炼场景氛围提示词':'从外貌档案或设定提炼提示词','btn-small','quick')}
            </div>
            ${field('正向提示词',area('prompt',4,`placeholder="${label('描写人物、场景、光线和构图…')}"`))}
            ${field('负向提示词',area('negativePrompt',2,`placeholder="${label('不希望画面中出现的内容…')}"`))}
            <div class="is-row">
              ${field('参考图',`<select data-is="asset-source"></select>`,'is-grow')}
              ${button('use-current',world?'用当前封面':'用当前头像','btn-small')}
              ${button('upload','上传参考图','btn-small','plus')}
              ${input('files','type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" multiple hidden')}
            </div>
            <div class="is-row" data-is="references"></div>
            <p class="is-note" data-is="ref-note" role="alert" hidden></p>
            <div class="is-grid" data-is="reference-settings">
              ${field('参考模式',select('referenceMode',[['character_reference','精准角色参考'],['img2img','图生图'],['vibe_transfer','风格迁移']]))}
              ${field('参考强度',number('strength',0,1,0.6,0.01))}
              ${field('保真度',number('fidelity',0,1,1,0.01))}
              ${field('噪声量',number('noise',0,1,0,0.01))}
            </div>
            <h3>${icon('settings')}${label('画幅与参数')}</h3>
            <div class="is-grid">
              ${field('画幅比例',select('aspectRatio',[...providers.ratios.map(id=>[id,ratioLabels[id] || id]),['custom','自定义宽高']]))}
              ${field('生成张数',select('count',[1,2,3,4].map(n=>[n,String(n)])))}
              ${field('图像宽度',number('width',64,4096,768))}
              ${field('图像高度',number('height',64,4096,1152))}
              ${field('输出分辨率',select('imageSize',['1K','2K','4K'].map(n=>[n,n])))}
              ${field('采样步数',number('steps',1,150,28))}
              ${field('提示词引导系数',number('cfg',0,30,5,0.1))}
              ${field('采样器',input('sampler','list="is-samplers" maxlength="128"'))}
              <datalist id="is-samplers" data-no-translate></datalist>
              ${field('随机种子',input('seed',`type="number" min="0" max="4294967295" step="1" placeholder="${label('每次随机')}"`))}
            </div>
            <div class="is-row">${check('lock','锁定种子')}${check('transparent','提示模型使用透明背景')}</div>
            <p class="is-note" data-is="parameters-note"></p>
          </section>
          <section class="is-stack is-proof" data-is="proof">
            <div class="is-row"><h3 class="is-grow">${icon('assets')}${label('草稿画廊')}<small data-is="quota"></small></h3>
              ${button('clear','清空草稿','btn-small')}</div>
            <p class="is-note">${label('草稿仅存于本机。预览并确认后才会写入作品。')}</p>
            <div class="is-empty" data-is="empty">${icon('assets')}<strong>${label('生成的图片将在这里并排展示。')}</strong>
              <p>${label('最多保留 24 张或 24 MiB。超限将移除最早的未固定草稿。')}</p></div>
            <div data-is="gallery"></div>
            <p class="is-note" data-is="temporary" hidden>${label('仅本轮预览。关闭或再次生成前，请下载或采纳未保存的图片。')}</p>
            <div class="is-stack" data-is="selection" hidden>
              <button type="button" data-is="zoom" aria-label="${label('放大预览')}"><img alt="">${icon('focus')}</button>
              <div class="is-row is-middle"><div class="is-grow"><b data-is="model-used" data-no-translate></b>
                <p class="is-note" data-is="metrics"></p></div>
                ${button('reuse','复用参数','btn-small')}${button('pin','固定草稿','btn-small')}${button('remove','删除草稿','btn-small btn-danger')}</div>
              ${kind?button('adopt',character?'裁切并设为角色立绘':'设为世界书封面','btn-primary',character?'characters':'lore'):''}
              ${wallpaper?button('adopt','采纳为当前主题壁纸','btn-primary','themes'):''}
              ${world || mode==='asset'?check('compress-wallpaper','按主题壁纸规格压缩（≤ 500 KB）'):''}
              <div class="is-row">
                ${wallpaper?'':field('素材种类',select('kind',Object.entries(assetKinds)),'is-grow')+
                  button('asset','收入素材库',kind?'':'btn-primary','assets')}
                ${button('download','下载 PNG')}
              </div>
            </div>
          </section>
        </div>
      </div>
      <footer class="is-row is-middle">
        <p data-is="status" role="status" aria-live="polite" class="is-grow"></p>
        ${button('stop','停止生成','btn-danger')}${button('generate','开始生成','btn-primary','quick')}
      </footer>`;
    const get=key=>dialog.querySelector(`[data-is="${key}"]`);
    const consent=sourceConsent(get,'is-source-info');
    const value=key=>get(key).value.trim(), set=(key,v)=>{get(key).value=v??'';};
    const show=(key,visible)=>{(get(key).closest('label') || get(key)).hidden=!visible;};
    const status=(text='',tone='')=>{get('status').textContent=text; get('status').dataset.tone=tone;};
    let profile, controller, selected, dismiss, working=false, pickedDraft, promptReady=false, saving=false;
    let references=[], latest=new Set(), temporary=[];
    const mounted=()=>dialog.open && dialog.isConnected;
    const task=root.TABgTaskTray.panel({dialog,opener,button:get('minimize'),label:'AI 绘卷工坊',route,
      target:route===(character?'characters':'lore')?original:null,
      detail:()=>get('status').textContent,close,guard:unchanged,
      onOpen(){
        warnIfStale();
        (controller?get('stop'):selected?get('zoom'):get('prompt')).focus();
      }});
    const alive=()=>dialog.isConnected && (dialog.open || task.hidden) && owner===identity();
    function live() {
      if (!alive()) fail('library-changed');
      controller?.signal.throwIfAborted();
    }
    function unchanged() {
      if (!alive()) return false;
      if (!kind) return !wallpaper || !scene || store.sameValue(store.byId(ui.state.lib.worldBooks,scene.id),scene);
      return store.sameValue(store.byId(ui.state.lib[kind],original.id),original) &&
        store.byId(ui.state.lib.assets,oldId)?.dataUrl===oldImage;
    }
    function warnIfStale() {
      const text=get('status').textContent, warning=t('sync.staleWork');
      if (!task.valid() && !text.includes(warning)) status([text,warning].filter(Boolean).join(' '),'warning');
    }
    function currentTarget() {
      live();
      const expected=task.restoredId ?? selection;
      if (!task.valid() || !task.hidden && (ui.state.route!==route ||
          store.idKey(selectedId())!==store.idKey(expected))) fail('sync.staleWork');
      return store.byId(ui.state.lib[kind],original.id);
    }
    function close() {
      if (current?.dialog!==dialog) return;
      current=null; task.dispose();
      controller?.abort(); dismiss?.();
      if (dialog.open) dialog.close();
      consent.close();
      references=[];temporary=[];latest.clear();selected=null;
      for (const key of Object.keys(secrets)) set(key,'');
      dialog.remove();
      if (!task.hidden) (opener?.isConnected?opener:entry())?.focus({preventScroll:true});
    }
    function updateGenerate() {
      get('generate').disabled=working || get('ref-note').dataset.code==='unsupported-reference';
    }
    function minimizeState() {
      task.sync(controller,promptReady || !!selected && latest.size>0,!!dismiss || working && !controller);
    }
    function lock(busy,cancellable=false) {
      working=busy; get('body').inert=busy;
      updateGenerate();
      get('stop').disabled=!cancellable; get('close').disabled=busy && !cancellable;
      dialog.setAttribute('aria-busy',String(busy));
      minimizeState();
    }
    async function run(action,progress='',cancellable=false) {
      if (working || dismiss || !mounted()) return;
      const focus=document.activeElement;
      if (cancellable) task.reset();
      controller=cancellable?new AbortController():null;
      lock(true,cancellable); status(progress?t(progress):'');
      if (controller) get('stop').focus({preventScroll:true});
      try {
        live(); await action(controller?.signal);
        if (cancellable && alive()) {
          warnIfStale();
          task.finish(get('status').textContent);
        }
      } catch (err) {
        if (!alive()) return;
        const code=typeof err?.code==='string'?err.code:
          controller?.signal.aborted || err?.name==='AbortError'?'cancelled':String(err?.message || '');
        if (code==='connection-changed') consent.changed();
        if (code==='profile-changed') {
          await client.refresh();
          if (!alive()) return;
          loadProfile(client.active());
        }
        const message=code==='profile-changed'?(client.locked()?errors['credential-unavailable']:'生图配置已刷新，请核对后重试。'):errorKey(code);
        status(t(message),
          code==='cancelled'?'':code==='connection-changed'?'warning':'error');
        if (cancellable) task.fail(get('status').textContent);
        if (/invalid-(url|header|key|service-account|vertex|workflow)|no-model|auth-failed|profile-/.test(code)) {
          get('config').open=true; get('body').scrollTop=0;
        }
      } finally {
        controller=null; saving=false;
        if (alive()) lock(false);
        if (mounted()) {
          if (focus?.isConnected && dialog.contains(focus) && !focus.closest('[hidden]')) focus.focus({preventScroll:true});
          if (!dialog.contains(document.activeElement)) get('close').focus({preventScroll:true});
        }
      }
    }

    function review(title,images=[],detail='',danger=false,zoom=false,themeAsset=null) {
      return new Promise(resolve=>{
        const box=document.createElement('dialog');
        box.className='is-review'+(zoom?' is-zoom':''); box.setAttribute('aria-labelledby','is-review-title');
        box.innerHTML=`<h3 id="is-review-title">${label(title)}</h3>
          ${detail?`<p data-no-translate>${esc(detail)}</p>`:''}<div class="is-review-images"></div>
          <div class="is-row">${button('back',zoom?'关闭':'取消')}${zoom?'':button('confirm','确认',danger?'btn-danger':'btn-primary')}</div>`;
        for (const [source,caption] of images) {
          if (!raster(source)) continue;
          const figure=document.createElement('figure');
          figure.innerHTML=`<img alt=""><figcaption>${label(caption)}</figcaption>`;
          figure.querySelector('img').src=source; box.querySelector('.is-review-images').append(figure);
        }
        if (themeAsset) {
          const previewBox=box.querySelector('.is-review-images');
          box.classList.add('is-wallpaper-review');
          previewBox.className='theme-sample'; previewBox.dataset.is='wallpaper-preview';
          root.TAThemeLibrary.sample(previewBox,themeDraft,themeAsset);
        }
        const focus=document.activeElement;
        const finish=accepted=>{
          dismiss=null; box.close(); box.remove(); minimizeState();
          if (focus?.isConnected) focus.focus({preventScroll:true});
          resolve(accepted);
        };
        dismiss=()=>finish(false); minimizeState();
        box.oncancel=event=>{event.preventDefault(); finish(false);};
        box.querySelector('[data-is="back"]').onclick=dismiss;
        if (!zoom) box.querySelector('[data-is="confirm"]').onclick=()=>finish(true);
        dialog.append(box); box.showModal();
      });
    }
    const provider=()=>providers.getProvider(value('provider'));
    const session=()=>({profileId:profile?.id,revision:profile?.revision,clearSecrets:get('clearSecrets').checked});
    function enteredCredentials() {
      const customHeaders=value('customHeaders').split(/\r?\n/).filter(line=>line.trim()).map(line=>{
        const split=line.indexOf(':');
        if (split<1) fail('invalid-header');
        return {name:line.slice(0,split).trim(),value:line.slice(split+1).trim()};
      });
      return {key:value('key'),vertexProxyKey:value('vertexProxyKey'),vertexServiceAccount:value('vertexServiceAccount'),customHeaders};
    }
    function workflowFields() {
      return {workflow:value('workflow'),
        bindings:Object.fromEntries(bindings.map(([key])=>[key,value('bind-'+key)]).filter(([,path])=>path))};
    }
    function config(credentials=enteredCredentials()) {
      const providerId=value('provider'), model=value('model');
      const result={providerId,model,customHeaders:credentials.customHeaders};
      if (providerId==='vertexai') {
        const vertexAuthMode=value('vertexAuthMode');
        result.vertexAuthMode=vertexAuthMode;
        if (vertexAuthMode==='proxy') Object.assign(result,{vertexProxyUrl:value('vertexProxyUrl'),vertexProxyKey:value('vertexProxyKey')});
        else {
          result.vertexRegion=value('vertexRegion');
          if (vertexAuthMode==='full') result.vertexServiceAccount=value('vertexServiceAccount');
          else Object.assign(result,{key:value('key'),vertexProjectId:value('vertexProjectId')});
        }
      } else Object.assign(result,{baseUrl:value('baseUrl'),key:value('key')});
      if (providerId==='comfyui') {
        Object.assign(result,workflowFields());
        if (result.workflow) client.checkWorkflow(result.workflow,credentials);
      }
      return result;
    }
    function referenceNote() {
      const note=get('ref-note'), providerId=value('provider');
      const plan=references.length && providers.referencePlan({providerId,model:value('model'),
        ...(providerId==='comfyui'?workflowFields():{})});
      const code=plan && !plan.supported?plan.code:'';
      note.hidden=!code; note.dataset.code=code; note.dataset.tone=code?'error':'';
      note.textContent=code?t(errorKey(code)):'';
      updateGenerate();
    }
    function summary() {
      get('summary').textContent=[value('name'),t(provider().label),value('model')].filter(Boolean).join(' · ');
      referenceNote();
    }
    const secrets={key:'hasKey',vertexServiceAccount:'hasAccount',vertexProxyKey:'hasProxyKey',customHeaders:'hasHeaders'};
    function credentials(wipe=false) {
      const stored=profile?.config;
      const same=providers.sameCredentialScope(stored,{providerId:value('provider'),baseUrl:value('baseUrl'),
        vertexAuthMode:value('vertexAuthMode'),vertexProxyUrl:value('vertexProxyUrl')});
      const reuse=same && !get('clearSecrets').checked;
      for (const [key,flag] of Object.entries(secrets)) {
        if (wipe) set(key,'');
        get(key).placeholder=reuse && profile[flag]?t('已加密保存，留空沿用'):key==='customHeaders'?'X-Route: v1':'';
      }
      show('clearSecrets',!!same && Object.values(secrets).some(flag=>profile[flag]));
      get('security').textContent=client.locked()?t(errors['credential-unavailable']):
        t(client.storage==='desktop'?'凭证使用操作系统加密保存。':'凭证使用本机不可导出的 AES-GCM 密钥保存。');
    }
    function options() {
      const id=value('provider'), vertex=id==='vertexai', nano=vertex || id==='gemini';
      const sd=id==='sdwebui', comfy=id==='comfyui', silicon=id==='siliconflow', novel=id==='novelai', auth=value('vertexAuthMode');
      const redraw=value('referenceMode')==='img2img';
      show('vertex',vertex); show('baseUrl',!vertex); show('key',!vertex || auth==='express');
      show('vertexProjectId',auth==='express'); show('vertexRegion',auth!=='proxy');
      show('vertexProxyUrl',auth==='proxy'); show('vertexProxyKey',auth==='proxy');
      show('vertexServiceAccount',vertex && auth==='full');
      show('comfy',comfy); show('model',!comfy);
      show('reference-settings',references.length>0 && (novel || sd));
      show('referenceMode',novel); show('fidelity',novel && !redraw); show('noise',novel && redraw);
      show('sampler',novel || sd); show('steps',novel || sd || comfy || silicon); show('cfg',novel || sd || comfy || silicon);
      show('transparent',novel || nano); show('imageSize',nano);
      show('width',!nano || value('aspectRatio')==='custom'); show('height',!nano || value('aspectRatio')==='custom');
      const note=get('parameters-note');
      note.textContent=t(comfy?'仅已绑定的参数会替换工作流中的原值。':'模型可能调整尺寸或忽略种子，实际结果以服务返回为准。');
      note.hidden=sd || novel;
      get('connect').textContent=t(sd?'拉取模型与采样器':'测试连接');
      summary();
    }
    function listModels(models,samplers=[]) {
      const update=(id,items)=>dialog.querySelector('#'+id).replaceChildren(...items.map(item=>new Option(item,item)));
      update('is-models',models); update('is-samplers',samplers);
    }
    function setProvider(data) {
      set('provider',data.providerId);
      const item=provider(), novel=item.id==='novelai';
      set('model',data.model ?? item.models[0] ?? '');
      set('baseUrl',data.baseUrl ?? item.baseUrl);
      set('vertexAuthMode',data.vertexAuthMode || 'express'); set('vertexRegion',data.vertexRegion || 'global');
      for (const key of ['vertexProjectId','vertexProxyUrl','workflow']) set(key,data[key]);
      for (const [key] of bindings) set('bind-'+key,data.bindings?.[key]);
      set('sampler',novel?'k_euler_ancestral':'');
      listModels(item.models,novel?['k_euler_ancestral','k_euler','k_dpmpp_2m','k_dpmpp_sde']:[]);
      get('clearSecrets').checked=false;
      options(); credentials(true);
    }
    function loadProfile(row) {
      profile=row; const profiles=client.profiles();
      get('profile').innerHTML=(row?'':option('','新建配置'))+profiles.map(item=>option(item.id,item.name,true)).join('');
      set('profile',row?.id); set('name',row?.name); setProvider(row?.config || {providerId:'novelai'});
      get('remove-profile').disabled=!row || client.locked(); get('save-profile').disabled=client.locked();
      get('profile').disabled=!profiles.length; get('extras').open=!!row?.hasHeaders;
    }
    get('profile').onchange=()=>run(async()=>{
      try { await client.select(value('profile')); live(); loadProfile(client.active()); }
      catch (error) { set('profile',profile?.id); throw error; }
    });
    get('new-profile').onclick=()=>{loadProfile(null); status(); get('name').focus();};
    get('provider').onchange=()=>{setProvider({providerId:value('provider')}); status();};
    get('vertexAuthMode').onchange=()=>{options(); credentials(true);};
    for (const key of ['baseUrl','vertexProxyUrl']) get(key).oninput=()=>credentials(true);
    get('clearSecrets').onchange=()=>credentials();
    get('name').oninput=get('model').oninput=get('model').onchange=summary;
    get('workflow').oninput=get('workflow').onchange=referenceNote;
    for (const [key] of bindings) get('bind-'+key).oninput=get('bind-'+key).onchange=referenceNote;
    get('save-profile').onclick=()=>run(async()=>{
      const row=await client.save({id:profile?.id,revision:profile?.revision,name:value('name') || t(provider().label),
        config:config(),clearSecrets:get('clearSecrets').checked});
      live(); loadProfile(row); status(t('生图配置已保存。'),'ok');
    });
    get('remove-profile').onclick=()=>run(async()=>{
      if (!profile || !await review('删除此配置及其凭证？',[],profile.name,true)) return;
      live(); await client.remove(profile.id,profile.revision); live(); loadProfile(client.active()); status(t('生图配置已删除。'),'ok');
    });
    get('connect').onclick=()=>run(async signal=>{
      const {models,samplers}=await client.connect(config(),{signal,...session()});
      live();
      if (value('provider')==='sdwebui') {
        listModels(models,samplers);
        if (!value('model')) set('model',models[0]);
        if (!value('sampler')) set('sampler',samplers[0]);
        summary(); status(t('image.catalog',{models:models.length,samplers:samplers.length}),'ok');
      } else status(t('服务已响应。'),'ok');
    },'正在测试连接…',true);
    get('import').onclick=()=>get('workflow-file').click();
    get('workflow-file').onchange=()=>run(async()=>{
      const file=get('workflow-file').files[0]; set('workflow-file','');
      if (!file) return;
      if (file.size>1024*1024) fail('invalid-workflow');
      const source=await file.text(); live();
      client.checkWorkflow(source,enteredCredentials()); set('workflow',source); referenceNote();
      status(t('工作流导入后，请核对所有节点与参数再生成。'));
    });

    function checkSource(type,id,text,checked=false,authored=false) {
      return `<label class="is-check"><input type="checkbox" data-${type}="${esc(id)}" ${checked?'checked':''}>
        <span${authored?' data-no-translate':''}>${authored?esc(text):label(text)}</span></label>`;
    }
    const sourceList=get('checks');
    const characterFields=[['description','角色描述'],['personality','性格'],['tags','标签']];
    if (character) sourceList.innerHTML=characterFields.filter(([key])=>original[key]?.length)
      .map(([key,name])=>checkSource('field',key,name,true)).join('');
    if (sources.length) sourceList.insertAdjacentHTML('beforeend',`<strong>${label('已保存的参考档案')}</strong>`+
      sources.map(row=>checkSource('writing',row.id,row.name,false,true)).join(''));
    const chosen=type=>[...sourceList.querySelectorAll(`[data-${type}]:checked`)].map(node=>node.dataset[type]);
    let scene=world?original:null;
    function showSources() {
      if (wallpaper) scene=structuredClone(store.byId(ui.state.lib.worldBooks,get('world-book').value));
      if (world || wallpaper) get('book-checks').innerHTML=
        (scene?.description?checkSource('field','description','世界书描述',world):'')+
        (scene?.entries || []).filter(row=>row.content).map(item=>checkSource('entry',item.id,
          item.comment || item.content.slice(0,55),world && store.sameId(item.id,ui.state.sel.entry),true)).join('');
      const available=!!sourceList.querySelector('input');
      show('sources',available); show('style',available); show('craft',available);
      show('source-info',available);
      get('sources').open=available && (root.NIJANModel.configured() || sources.length>0 || world || wallpaper);
      consent.count();
    }
    if (wallpaper) {
      set('world-book',store.byId(ui.state.lib.worldBooks,worldBookId)?.id);
      get('world-book').onchange=showSources;
    }
    showSources();
    function verifySource() {
      if (kind) currentTarget();
      if (wallpaper && scene && !store.sameValue(store.byId(ui.state.lib.worldBooks,scene.id),scene)) fail('sync.staleWork');
    }
    // The vision model gets one visibly previewed image. Keep the image
    // engine's credentials, workflow and other references inside this sheet.
    function visionSources(includeCurrent) {
      const choices=references.map((ref,index)=>({...ref,label:t('参考图')+' '+(index+1)}));
      if (includeCurrent && oldImage) choices.push({label:world?'当前封面':'用当前头像',name:original.name,dataUrl:oldImage});
      // An old gallery item is highlighted automatically at startup. Only an
      // explicit choice or a fresh generation should become a default image.
      if (selected) choices.push({label:'已选草稿',name:selected.name,dataUrl:selected.dataUrl,
        manual:!latest.has(selected.id) && !store.sameId(pickedDraft,selected.id)});
      return choices;
    }
    const checkVision=()=>{live();verifySource();};
    function previewPrompt(positive,negative) {
      checkVision();
      set('prompt',positive);
      if (negative!==undefined) set('negativePrompt',negative);
      get('config').open=false;
      get('prompt').scrollIntoView({block:'nearest'});
      status(t('提示词已提炼，可继续修改。'),'ok');
    }
    get('vision-prompt').onclick=()=>run(()=>{
      checkVision();
      root.TAVisionCardPanel.openPrompt({opener:get('vision-prompt'),sources:visionSources(true),check:checkVision,
        providerId:value('provider'),model:value('model'),
        onApply:result=>previewPrompt(result.positivePrompt,result.negativePrompt)});
    });
    const targetPicker=get('vision-card');
    const visionCard=()=>character?original:targetPicker && store.byId(cards,targetPicker.value);
    function targetActions() {
      const enabled=!!visionCard();
      show('vision-consistency',!!cards.length);
      get('vision-consistency').disabled=!enabled;
      show('expressions',!document.querySelector('dialog.expression-panel[open]'));
      get('expressions').disabled=!enabled && !world;
      get('expressions').title=enabled || world?'':t('先选定一张卡或一本书');
    }
    if (targetPicker) {
      set('vision-card',store.byId(cards,ui.state.sel.character)?.id ?? cards[0]?.id);
      targetPicker.onchange=targetActions;
    }
    targetActions();
    get('vision-consistency').onclick=()=>run(()=>{
      checkVision();
      root.TAVisionCardPanel.openConsistency({opener:get('vision-consistency'),card:visionCard(),check:checkVision,
        sources:visionSources(false),onRedraw:correction=>previewPrompt([value('prompt'),correction].filter(Boolean).join('\n'))});
    });
    get('expressions').onclick=()=>{
      if (working || dismiss || !world && !visionCard()) return;
      const id=visionCard()?.id;
      root.TAImageExpressionPanel.open({collection:world?'worldBooks':'characters',targetId:world?original.id:id,
        otherId:world?id:undefined,opener:get('expressions')});
    };
    get('craft').onclick=()=>run(async signal=>{
      const expectedConnection=consent.capture(),credentials=enteredCredentials();
      verifySource();
      const fields=chosen('field'), writingReferences=chosen('writing').map(id=>{
        const row=store.byId(sources,id);
        if (!row || !store.sameValue(store.byId(ui.state.lib.writingReferences,id),row)) fail('library-changed');
        return row;
      });
      const result=await craft.craft({
        character:character?original:undefined,fields,writingReferences,
        world:scene && fields.includes('description')?scene:undefined,
        entries:scene?chosen('entry').map(id=>store.byId(scene.entries,id)):[],
        style:value('style'),signal,expectedConnection,credentials,
      });
      live();
      if (!task.active) verifySource();
      promptReady=true;
      const suffix=wallpaper?(value('style')==='tags'?', ':' ')+t('宽幅构图，环境光影，层次分明，为聊天气泡留出简洁的背景。'):'';
      set('prompt',result.prompt+suffix); set('negativePrompt',result.negativePrompt);
      status(t(result.source==='local'?'已在本机拼装提示词，可继续修改。':'提示词已提炼，可继续修改。'),'ok');
    },'正在提炼提示词…',true);

    function paintReferences() {
      const list=get('references'); list.replaceChildren();
      for (const [index,ref] of references.entries()) {
        const item=document.createElement('figure'); item.innerHTML=`<img alt=""><figcaption data-no-translate></figcaption>
          <button type="button" data-is="remove-reference" aria-label="${esc(t('image.removeRef',{name:ref.name}))}">${icon('close')}</button>`;
        item.querySelector('img').src=ref.dataUrl;
        item.querySelector('figcaption').textContent=ref.name;
        item.querySelector('button').onclick=()=>{
          references.splice(index,1); paintReferences(); get('upload').focus({preventScroll:true});
        };
        list.append(item);
      }
      if (references.length) {
        list.insertAdjacentHTML('beforeend',button('clear-references','清除参考图','btn-small'));
        get('clear-references').onclick=()=>{
          references=[]; paintReferences(); get('upload').focus({preventScroll:true});
        };
      }
      list.hidden=!references.length; options();
    }
    function checkCount(nextCount) {
      if (nextCount>4 || nextCount>1 && (['comfyui','siliconflow'].includes(value('provider')) ||
          value('provider')==='novelai' && value('referenceMode')==='img2img')) fail('invalid-reference');
    }
    async function addReferences(items) {
      const next=references.concat(items);
      checkCount(next.length);
      providers.validateParams({prompt:'-',references:next});
      for (const item of items) {
        item.dataUrl=await client.reference(item.dataUrl);
        live();
      }
      providers.validateParams({prompt:'-',references:next});
      live(); references=next; paintReferences();
    }
    get('upload').onclick=()=>get('files').click();
    get('files').onchange=()=>run(async()=>{
      const files=[...get('files').files]; set('files','');
      checkCount(files.length+references.length);
      if (files.some(file=>file.size>16*1024*1024) || files.reduce((n,f)=>n+f.size,0)>32*1024*1024) fail('too-large');
      const items=[];
      for (const file of files) {
        const dataUrl=root.TAImageAdapters.dataUrl(new Uint8Array(await file.arrayBuffer()));
        live(); items.push({name:file.name,dataUrl});
      }
      await addReferences(items);
    });
    const assetSource=get('asset-source');
    assetSource.innerHTML=option('','从素材库选图')+ui.state.lib.assets.filter(item=>raster(item.dataUrl))
      .map(item=>option(item.id,item.name,true)).join('');
    show('use-current',raster(oldImage));
    function useAsset(id) {
      const item=store.byId(ui.state.lib.assets,id);
      if (!item) fail('library-changed');
      return addReferences([{name:item.name,dataUrl:item.dataUrl}]);
    }
    get('use-current').onclick=()=>run(()=>{currentTarget(); return useAsset(oldId);});
    assetSource.onchange=()=>run(()=>{
      const id=assetSource.value; assetSource.value='';
      if (id!=='') return useAsset(id);
    });
    get('referenceMode').onchange=options;

    function changeSize() {
      const dims=sizes[value('aspectRatio')];
      if (dims) { set('width',dims[0]); set('height',dims[1]); }
      options();
    }
    get('aspectRatio').onchange=changeSize;
    get('width').oninput=get('height').oninput=()=>set('aspectRatio','custom');
    get('seed').oninput=()=>{get('lock').checked=!!value('seed');};
    get('lock').onchange=()=>{
      set('seed',get('lock').checked?value('seed') || crypto.getRandomValues(new Uint32Array(1))[0]:'');
    };
    function parameters(credentials) {
      const prompt=value('prompt'), negativePrompt=value('negativePrompt');
      if (!prompt) fail('no-prompt');
      client.assertSafe(prompt,credentials); client.assertSafe(negativePrompt,credentials);
      checkCount(references.length);
      const params={prompt,negativePrompt,references,aspectRatio:value('aspectRatio'),count:Number(value('count')),
        transparent:!get('transparent').closest('label').hidden && get('transparent').checked,
        referenceMode:value('referenceMode'),imageSize:value('imageSize'),sampler:value('sampler')};
      for (const name of ['width','height','steps','cfg','seed','strength','fidelity','noise']) {
        if (name==='seed' && !get('lock').checked) continue;
        const control=get(name);
        if (control.closest('[hidden]') && !['width','height'].includes(name)) continue;
        if (!control.validity.valid) fail('invalid-params');
        if (control.value!=='') params[name]=control.valueAsNumber;
      }
      return params;
    }

    function choose(draft) {
      selected=draft;
      get('selection').hidden=!draft;
      for (const node of get('gallery').querySelectorAll('[data-draft-id]'))
        node.setAttribute('aria-pressed',String(node.dataset.draftId===draft?.id));
      const image=get('zoom').querySelector('img');
      if (!draft) {image.removeAttribute('src');return;}
      image.src=draft.dataUrl;
      get('model-used').textContent=draft.model || t(providers.getProvider(draft.providerId)?.label || '生图模型');
      get('metrics').textContent=metrics(draft);
      get('pin').hidden=!!draft.temporary;
      get('pin').textContent=t(draft.pinned?'取消固定':'固定草稿');
      get('pin').setAttribute('aria-pressed',String(draft.pinned));
    }
    function tile(draft,index) {
      const node=document.createElement('button');
      node.type='button'; node.dataset.is='preview'; node.dataset.draftId=draft.id;
      if (draft.temporary) node.dataset.temporary='';
      node.setAttribute('aria-label',t('image.preview',{index,seed:seedText(draft)})+(draft.temporary?' · '+t('未保存的图片'):''));
      node.innerHTML=`<img alt="" loading="lazy"><span data-no-translate>${draft.pinned?icon('pin'):''}${String(index).padStart(2,'0')}</span>`;
      node.querySelector('img').src=draft.dataUrl;
      node.onclick=()=>{if (!working && !dismiss && node.isConnected) {pickedDraft=draft.id;choose(draft);}};
      return node;
    }
    function renderGallery(rows,id,unavailable=false) {
      live();
      const drafts=[...rows,...temporary].filter(row=>raster(row.dataUrl));
      latest=new Set(drafts.filter(row=>latest.has(row.id)).map(row=>row.id));
      const grid=get('gallery');
      grid.replaceChildren(); grid.hidden=!drafts.length;
      get('clear').disabled=!drafts.length; get('empty').hidden=!!drafts.length;
      get('quota').textContent=unavailable?'':rows.length+' / '+gallery.limits.count;
      get('temporary').hidden=!temporary.length;
      let index=0;
      for (const recent of [true,false]) {
        const group=drafts.filter(row=>latest.has(row.id)===recent);
        if (!group.length) continue;
        const title=document.createElement('h4'), row=document.createElement('div');
        title.textContent=t(recent?'本轮生成':'历史草稿'); row.className='is-tiles';
        row.append(...group.map(item=>tile(item,++index)));
        grid.append(title,row);
      }
      choose(drafts.find(row=>row.id===id) || drafts[0]);
    }
    async function paintGallery(id=selected?.id) {
      try { renderGallery(await gallery.list(),id); }
      catch (error) {
        if (error.code!=='gallery-storage') throw error;
        await client.assertLibrary(owner);
        renderGallery([],id,true);
        status(t(errors['gallery-storage']),'warning');
      }
    }
    async function deliver(images,credentials,partial,total) {
      // A stopped serial request can still have fully decoded earlier frames.
      // The save itself is a separate, non-cancellable step.
      saving=true; controller=null; live(); lock(true); status(t('正在保存草稿…'));
      task.update(get('status').textContent);
      await client.assertLibrary(owner); live(); client.assertResults(images);
      let next=[],rows=[],readFailed=false,problem;
      try { next=await gallery.add(images,credentials); }
      catch (error) {
        if (!['gallery-limit','gallery-storage'].includes(error.code)) throw error;
        problem=error.code;
      }
      live();
      try { rows=await gallery.list(); }
      catch (error) {
        if (error.code!=='gallery-storage') throw error;
        problem=error.code; readFailed=true;
      }
      live(); await client.assertLibrary(owner); live(); client.assertResults(images);
      // At most four verified frames can belong to this generation. Discard
      // the previous in-memory previews and never count them as durable rows.
      const persisted=new Set(rows.map(row=>row.id));
      const stored=next.filter(row=>persisted.has(row.id));
      // Equal pixels and unknown seeds can occur more than once in a batch.
      const remainingRows=stored.slice();
      temporary=images.filter(image=>{
        const index=remainingRows.findIndex(row=>row.seed===image.seed && row.seedSource===image.seedSource && row.dataUrl===image.dataUrl);
        if (index<0) return true;
        remainingRows.splice(index,1); return false;
      })
        .map(image=>({...image,id:store.uid('preview'),temporary:true}));
      const batch=[...stored,...temporary];
      latest=new Set(batch.map(row=>row.id));
      renderGallery(rows,batch[0]?.id,readFailed);
      get('config').open=false;
      get('gallery').scrollTop=0; get('body').scrollTop=0;
      if (matchMedia('(max-width: 830px)').matches) get('proof').scrollIntoView({block:'start'});
      const notes=[];
      if (partial) {
        const remaining=total-images.length;
        if (remaining>0) {
          set('count',remaining);
          if (get('lock').checked) set('seed',(get('seed').valueAsNumber+images.length)>>>0);
        }
        notes.push(t('image.partial',{done:images.length,total,reason:t(errorKey(partial))}));
      }
      if (temporary.length) notes.push(t(problem==='gallery-storage'?
        '草稿存储异常，请在关闭前下载本轮图片。':errors['gallery-limit']));
      status(notes.join(' ') || t('image.generated',{count:stored.length}),notes.length?'warning':'ok');
    }
    get('generate').onclick=()=>run(async signal=>{
      if (kind) currentTarget();
      const credentials=enteredCredentials(),params=parameters(credentials);
      let images,partial;
      try { images=await client.generate(config(credentials),params,{signal,...session(),credentials}); }
      catch (error) {
        if (!error.partial?.length) throw error;
        images=error.partial; partial=error.code;
      }
      await deliver(images,credentials,partial,params.count);
    },'正在生成图片…',true);
    get('stop').onclick=()=>{task.reset(); controller?.abort(); get('stop').disabled=true; minimizeState();};
    get('clear').onclick=()=>run(async()=>{
      if (!await review('清空所有生图草稿，包括固定的图片？',[],'',true)) return;
      live(); await gallery.clear(); temporary=[]; latest.clear(); await paintGallery();
      status(t('生图草稿已清空。'),'ok');
    });
    get('remove').onclick=()=>run(async()=>{
      if (!selected) return;
      if (selected.temporary) {
        temporary=temporary.filter(row=>row!==selected);
        return paintGallery();
      }
      for (let attempt=0;attempt<2;attempt++) {
        const expected=selected;
        if (expected.pinned && !await review('删除这张固定草稿？',[[expected.dataUrl,'已选草稿']],'',true)) return;
        live();
        try { await gallery.remove(expected.id,expected); return paintGallery(); }
        catch (error) {
          if (error.code!=='gallery-changed') throw error;
          await paintGallery(expected.id);
          status(t(errors['gallery-changed']),'warning');
          if (expected.pinned || !selected?.pinned || expected.id!==selected.id ||
            expected.dataUrl!==selected.dataUrl || expected.createdAt!==selected.createdAt) return;
        }
      }
    });
    get('pin').onclick=()=>run(async()=>{
      if (!selected || selected.temporary) return;
      await gallery.pin(selected.id,!selected.pinned); await paintGallery();
    });
    get('zoom').onclick=()=>{if (selected && !working && !dismiss) review('放大预览',[[selected.dataUrl,'已选草稿']],metrics(selected),false,true);};
    get('reuse').onclick=()=>{
      if (!selected || working || dismiss) return;
      const {params,seed,model,providerId}=selected;
      for (const key of ['prompt','negativePrompt','aspectRatio','width','height','count','steps','cfg','sampler','imageSize','referenceMode','strength','fidelity','noise'])
        if (params[key]!=null) set(key,params[key]);
      const dims=sizes[value('aspectRatio')];
      if (!dims || dims[0]!==params.width || dims[1]!==params.height) set('aspectRatio','custom');
      if (model && providerId===value('provider')) set('model',model);
      set('seed',seed);
      get('lock').checked=selected.seedSource==='actual' && root.TAImageAdapters.validSeed(seed);
      get('transparent').checked=!!params.transparent; options();
      get('config').open=false; get('body').scrollTop=0; get('prompt').focus({preventScroll:true});
      status(t('参数已复用，请核对当前服务和参考图。'),'ok');
    };
    async function checkedDraft(row=selected) {
      if (!row || !raster(row.dataUrl) || !await root.TAPortraitImage.readable(row.dataUrl)) fail('invalid-image');
      const exists=row.temporary?temporary.includes(row):
        (await gallery.list()).some(item=>item.id===row.id && item.dataUrl===row.dataUrl);
      await client.assertLibrary(owner); live();
      if (!exists || row!==selected) fail('stale-draft');
      return row;
    }
    get('download').onclick=()=>run(async()=>{
      const draft=await checkedDraft(), {png}=await root.TAPortraitImage.read(draft.dataUrl);
      live(); ui.downloadBlob(ui.safeName(draft.name),new Blob([png],{type:'image/png'}));
    });
    async function prepareWallpaper(choice) {
      status(t('正在压缩壁纸…'));
      const {png}=await root.TAPortraitImage.read((await checkedDraft(choice)).dataUrl);
      live();
      const {mime,dataUrl,width,height,bytes}=await root.TAWallpaperImport.prepare(png);
      live(); status();
      const asset={id:store.uid('asset'),kind:'background',name:choice.name.replace(/\.png$/i,'.webp'),
        mime,dataUrl,width,height,bytes,createdAt:new Date().toISOString()};
      if (mime!=='image/webp' || bytes>root.TAWallpaperImport.MAX_SAVED_BYTES ||
          !root.TAThemeAppearance.wallpaperUrl(asset)) fail('wallpaper-webp');
      return asset;
    }
    async function adopt(cover) {
      const type=cover || wallpaper?'background':value('kind');
      const choice=selected;
      const compress=wallpaper || !cover && type==='background' && get('compress-wallpaper')?.checked;
      const prepared=compress?await prepareWallpaper(choice):null;
      const preview=wallpaper?[]:[[prepared?.dataUrl || choice.dataUrl,'已选草稿']];
      if (cover && raster(oldImage)) preview.unshift([oldImage,'当前封面']);
      const title=wallpaper?'确认采纳为当前主题壁纸？':cover?'确认设为世界书封面？':'确认收入素材库？';
      const detail=prepared?t('image.wallpaperMetrics',{width:prepared.width,height:prepared.height,kb:(prepared.bytes/1024).toFixed(1)}):
        cover?original.name:t(assetKinds[type]);
      if (!await review(title,preview,detail,false,false,wallpaper?prepared:null)) return;
      const item=await checkedDraft(choice), lib=ui.state.lib;
      if (!task.valid()) fail('sync.staleWork');
      if (wallpaper) {
        if (!onAdopt || await onAdopt(prepared)===false) fail('wallpaper-stale');
        close(); return;
      }
      const asset=prepared || {id:store.uid('asset'),name:item.name,kind:type,dataUrl:item.dataUrl,
        mime:'image/png',bytes:item.bytes,createdAt:new Date().toISOString()};
      const next={...lib,assets:[asset,...lib.assets]};
      let updated;
      if (cover) {
        const before=currentTarget();
        updated={...before,coverAssetId:asset.id,updatedAt:asset.createdAt};
        next.worldBooks=lib.worldBooks.map(book=>book===before?updated:book);
        await root.TAHistory.commitWorks(next,[['worldBooks',original]],
          {reason:'采纳世界书封面前',historyRequired:true,recordChanges:true});
      } else {
        await ui.commitLibrary(next);
        if (ui.state.route==='assets') {ui.state.sel.asset=asset.id; ui.state.assetKind=type;}
      }
      if (owner!==identity()) return;
      close(); ui.renderStage(); entry()?.focus({preventScroll:true});
      if (cover) saved('worldBooks',original,updated,t('已设为世界书封面。'));
      else assetSaved(asset);
    }
    if (get('compress-wallpaper')) get('kind').onchange=()=>show('compress-wallpaper',value('kind')==='background');
    if (!wallpaper) get('asset').onclick=()=>run(()=>adopt(false));
    if (wallpaper) get('adopt').onclick=()=>run(()=>adopt(false));
    else if (kind) get('adopt').onclick=()=>run(async()=>{
      if (world) return adopt(true);
      const item=await checkedDraft(), card=currentTarget(), button=opener?.isConnected?opener:entry();
      close(); root.TAPortraitStudioPanel.open(card,button,{name:item.name,dataUrl:item.dataUrl});
    });
    get('close').onclick=close;
    dialog.oncancel=event=>{
      event.preventDefault();
      if (!working || !get('stop').disabled) close();
    };
    dialog.onclose=()=>{if (!task.hidden && !dialog.open) close();};
    dialog.onkeydown=event=>{
      event.stopPropagation();
      if (event.key!=='Tab') return;
      const box=dialog.querySelector('dialog[open]');
      const stops=box?[...box.querySelectorAll('button')]:ui.dialogTabStops(dialog);
      if (stops.length && document.activeElement===(event.shiftKey?stops[0]:stops.at(-1))) {
        event.preventDefault(); (event.shiftKey?stops.at(-1):stops[0]).focus();
      }
    };
    current={dialog,close,task,running:()=>!!controller || saving}; document.body.append(dialog); dialog.showModal();
    return run(async()=>{
      await Promise.all([client.refresh(),root.NIJANModel.ready]); live();
      consent.ready();
      loadProfile(client.active()); get('config').open=!profile;
      if (prompt) {set('prompt',prompt);get('config').open=false;}
      set('aspectRatio',world || wallpaper?'16:9':character?'2:3':'1:1'); changeSize();
      if (!wallpaper) set('kind',character?'avatar':'background');
      paintReferences(); await paintGallery();
    });

  }
  root.TAImageStudioPanel={open,running:()=>!!current?.running(),close:()=>current?.close(),saved,errorKey,sourceConsent,metrics};
})(globalThis);
