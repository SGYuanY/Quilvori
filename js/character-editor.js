/* Character card editor, gallery and native PNG export. */
(function (root) {
  const UI = root.TAUI;
  const F = root.TAFormats;
  const Store = root.TAStore;
  const cardImportTip='更新酒馆已有角色时，打开该角色，选「更多 → 替换 / 更新 → 从文件替换」。新角色可在「角色管理」导入 PNG 或 JSON。';
  const {mountGalleryPager}=root.TACollectionControls;
  const {showReading,mountChips,mountSticker,exportStickerFiles,mountJson}=root.TAWorkEditorTools;

  function stamp() { return new Date().toISOString(); }

  function blankCharacter() {
    return {
      id: Store.uid('ch'), name: '新角色', description: '', personality: '', scenario: '',
      first_mes: '', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '',
      alternate_greetings: [], tags: [], creator: '', character_version: '1.0.0', talkativeness: 0.5,
      avatarAssetId: null, expressionAssetIds: [], createdAt: stamp(), updatedAt: stamp(),
    };
  }

  async function importCharacterFile(file) {
    if (!file) return;
    try {
      const {card,book,avatarOmitted,cancelled,reused}=await root.TAFolderImport.importDocument('character',file);
      if(cancelled)return;
      if(reused){
        await root.TASearch.open({kind:'character',id:card.id,field:'name',selectOnly:true});
        UI.toast(UI.t('已打开库中已有作品'),{kind:'success'});return;
      }
      UI.state.cardImportId = UI.state.sel.character = card.id;
      if (book) UI.state.bookImportId = book.id;
      UI.renderStage();
      UI.toast(avatarOmitted ? UI.t('PNG 太大，没有收进素材库，卡面文字已经导入') : UI.t('角色卡已导入'),{kind:avatarOmitted?'warning':'success'});
    } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
  }

  function drawSeal(ctx, name) {
    ctx.fillStyle = '#1a120c';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#c6a15a';
    ctx.lineWidth = 6;
    ctx.strokeRect(28, 28, 456, 456);
    ctx.strokeRect(40, 40, 432, 432);
    ctx.fillStyle = '#f4e7d1';
    ctx.font = '150px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(name || '名').slice(0, 1), 256, 236);
    ctx.font = '28px serif';
    ctx.fillStyle = '#c6a15a';
    ctx.fillText(String(name || '未命名').slice(0, 8), 256, 400);
  }

  function depthNote(character){
    const note=character.stMetadata?.extensions?.depth_prompt;
    return {
      prompt:character.depthPromptState!=='cleared' && typeof note?.prompt==='string'?note.prompt:'',
      depth:Number.isSafeInteger(note?.depth) && note.depth>=0?note.depth:4,
      role:['system','user','assistant'].includes(note?.role)?note.role:'system',
    };
  }
  function writeNote(metadata,note){
    const extensions=metadata.extensions ??= {};
    extensions.depth_prompt={...extensions.depth_prompt,...note};
  }
  function mountDepthNote(form,character){
    const host=form.querySelector('[data-fold="depth_prompt"] .fold-body');
    const note=depthNote(character);
    const text=host.querySelector('[data-depth-prompt]'),depth=host.querySelector('[data-depth-value]');
    const role=host.querySelector('[data-depth-role]'),status=host.querySelector('[data-depth-state]');
    const presets=[...host.querySelectorAll('[data-depth-quick]')];
    text.value=note.prompt;depth.value=String(note.depth);role.value=note.role;
    function paint(){
      status.dataset.depthState=character.depthPromptState ?? 'unedited';
      status.textContent=UI.t(character.depthPromptState==='cleared'?'已主动清空':
        character.depthPromptState==='set'?'已设置':'未编辑');
      for(const btn of presets)btn.setAttribute('aria-pressed',String(Number(btn.dataset.depthQuick)===note.depth));
    }
    function update(clear=false){
      if(clear)text.value='';
      if(depth.validity.valid && Number.isSafeInteger(depth.valueAsNumber))note.depth=depth.valueAsNumber;
      note.role=role.value;
      if(!clear && !text.value.trim() && !note.prompt.trim() && !character.depthPromptState)return;
      note.prompt=text.value.trim()?text.value:'';
      character.depthPromptState=note.prompt?'set':'cleared';
      const meta=character.stMetadata ??= {};
      writeNote(meta,note);
      if(meta.pngAlternate)writeNote(meta.pngAlternate,note);
      character.updatedAt=stamp();paint();UI.markDirty('characters',character.id);
    }
    text.oninput=role.onchange=()=>update();
    depth.oninput=()=>{if(depth.validity.valid && Number.isSafeInteger(depth.valueAsNumber))update();};
    depth.onblur=()=>{depth.value=String(note.depth);paint();};
    for(const btn of presets)btn.onclick=()=>{
      note.depth=Number(btn.dataset.depthQuick);depth.value=String(note.depth);paint();update();
    };
    host.querySelector('[data-clear-depth-prompt]').onclick=()=>update(true);
    paint();
  }

  async function makeCardPng(character, book) {
    function write(png) {
      const primary = F.characterToCard(character,book);
      const alternate = character.stMetadata?.pngAlternate;
      if (!alternate) return root.TAPng.embedChara(png,JSON.stringify(primary));
      // Rebuild the shared manuscript and book from the current editor for
      // each edition. Only the opaque metadata comes from its own import.
      const other = F.characterToCard({...character,stMetadata:alternate},book);
      if(character.depthPromptState){
        const note=depthNote(character);
        writeNote(primary.data,note);writeNote(other.data,note);
      }
      const variants = alternate.keyword === 'ccv3' ? {chara:primary,ccv3:other} : {chara:other,ccv3:primary};
      for (const [key,version] of [['chara','2'],['ccv3','3']]) {
        const spec = 'chara_card_v'+version;
        if (variants[key].spec !== spec) Object.assign(variants[key],{spec,spec_version:version+'.0'});
      }
      return root.TAPng.writeCardVariants(png,variants);
    }
    if (character.avatarAssetId != null && character.avatarAssetId !== '') {
      const avatar = UI.assetById(character.avatarAssetId);
      const {png} = await root.TAPortraitImage.read(avatar?.dataUrl || '');
      return write(png);
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    drawSeal(ctx, character.name);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('浏览器没有给出 PNG');
    return write(new Uint8Array(await blob.arrayBuffer()));
  }

  function cardExport(character) {
    return root.TASystemMessagePanel?.beginExport({kind:'character',id:character.id,name:character.name});
  }

  async function exportCharacterPng(character, book, options = {}) {
    const transaction = cardExport(character), filename = UI.safeName(character.name)+'.png';
    let downloadUrl;
    await UI.downloadBlob(filename, new Blob([await makeCardPng(character,book)], { type: 'image/png' }),
      {transaction,onUrl:url=>{downloadUrl=url;},waitForSave:!!options.waitForSave});
    return {filename,transaction,downloadUrl};
  }

  async function exportCharacterJson(character,book,includeExpressions) {
    const transaction = cardExport(character);
    const filename = UI.safeName(character.name)+'.json';
    const pack = Store.byId(UI.state.lib.stickerPacks,character.stickerPackId);
    let downloadUrl;
    try {
      const card = F.characterToCard(character,book);
      UI.downloadJson(filename,card,{transaction,onUrl:url=>{downloadUrl=url;}});
    } catch (error) {
      UI.toast(UI.t('export.cardFailed',{reason:UI.t(error.message)}),{kind:'error',transaction});
      return;
    }
    const requested = UI.t('export.cardRequested',{format:'JSON'}), message = requested+' '+UI.t(cardImportTip);
    UI.showExport(filename,message,transaction,{kind:'character',downloadUrl});
    UI.toast(requested,{kind:'info',transaction});
    if (pack && includeExpressions) await exportStickerFiles(pack,character.name,{filename,message,transaction,downloadUrl});
  }

  function portraitRecovery(toolbar,character,bookOf) {
    const exportButton = toolbar.querySelector('[data-act=png]');
    const active = () => toolbar.isConnected && !exportButton.disabled && Store.sameId(UI.state.sel.character,character.id);
    let panel;
    return error => {
      if (error?.code !== 'card.localPortrait' || !active()) return false;
      if (!panel?.isConnected) {
        panel = document.createElement('section');
        panel.className = 'card-portrait-recovery'; panel.tabIndex = -1;
        panel.innerHTML = '<p role="alert">'+UI.esc(UI.t('card.localPortrait'))+'</p><div class="row">'+
          '<button type="button" class="btn" data-portrait-replace>'+UI.esc(UI.t('card.reselectPortrait'))+'</button>'+
          '<button type="button" class="btn" data-portrait-json>'+UI.esc(UI.t('card.saveText'))+'</button></div>';
        toolbar.querySelector('.work-export-guide').before(panel);
        panel.querySelector('[data-portrait-json]').onclick = () => {
          const live = Store.byId(UI.state.lib.characters,character.id);
          if (live && active()) return exportCharacterJson(live,bookOf(),false);
        };
        const replace = panel.querySelector('[data-portrait-replace]');
        replace.onclick = async () => {
          const previousId = character.avatarAssetId, oldImage = UI.assetById(previousId)?.dataUrl;
          replace.disabled = true;
          try {
            const file = await UI.pickFile('image/*');
            if (!file || !active()) return;
            const {png} = await root.TAPortraitImage.read(file);
            const asset = await root.TACardPortraits.makeAsset(Store.uid('asset'),file.name,png);
            if (!active()) return;
            const lib = UI.state.lib;
            if (Store.byId(lib.characters,character.id) !== character || character.avatarAssetId !== previousId ||
                UI.assetById(previousId)?.dataUrl !== oldImage) throw new Error('sync.staleWork');
            const updated = {...character,avatarAssetId:asset.id,updatedAt:stamp()};
            delete updated.folderAvatarPending;
            await root.TAHistory.commitWorks({...lib,assets:[...lib.assets,asset],
              characters:lib.characters.map(card => card === character ? updated : card)},[['characters',character]],
              {reason:'更换头像前',recordChanges:true});
            if (active()) UI.renderStage();
            UI.toast(UI.t('card.portraitReplaced'),{kind:'success'});
          } catch (err) {
            if (active()) UI.toast(UI.t(err.code || err.message),{kind:'error'});
          } finally {replace.disabled=false;}
        };
      }
      panel.focus({preventScroll:true}); panel.scrollIntoView({block:'nearest'});
      return true;
    };
  }

  // Folding belongs to the current editor, never to the exported card.
  const greetingFolds=new WeakMap();
  function mountGreetings(form,card,refresh){
    const host=form.querySelector('#greetings'),first=form.querySelector('textarea[data-field="first_mes"]');
    const lines=card.alternate_greetings,locks=root.TAWorkLocks;
    // HTML parsing removes a leading newline after a textarea start tag.
    first.value=card.first_mes ?? '';
    const folded=greetingFolds.get(lines) || lines.map(()=>false);
    greetingFolds.set(lines,folded);
    const t=key=>UI.t(key),long=line=>line.length>=180;
    const blocked=fields=>{
      const live=Store.byId(UI.state.lib.characters,card.id);
      const hits=fields.filter(field=>locks.locked(live,field)).map(field=>({target:'character',id:card.id,field}));
      if(hits.length){UI.toast(locks.blocked(hits).message,{kind:'warning'});return true;}
      if(live!==card || !Store.sameId(UI.state.sel.character,card.id) || UI.state.route!=='characters'){
        UI.toast(t('开场白或当前角色已变化，未覆盖新内容。'),{kind:'warning'});
        return true;
      }
      return false;
    };
    const editable=()=>!blocked(['alternate_greetings']);
    function changed(){
      card.updatedAt=stamp();
      if(host.isConnected)refresh();
      else UI.renderStage();
      UI.markDirty('characters',card.id);
    }
    function swap(index){
      [card.first_mes,lines[index]]=[lines[index],card.first_mes];
      if(host.isConnected){
        first.value=card.first_mes;
        const meter=first.nextElementSibling;
        if(meter?.classList.contains('len'))meter.textContent=root.TAContextPanel.sizeText(UI.estimateLength(first.value));
        first.dispatchEvent(new Event('change',{bubbles:true}));
        paint();
      }
      changed();
    }
    function promote(index){
      const fields=['first_mes','alternate_greetings'];
      if(blocked(fields))return;
      swap(index);
      const primary=card.first_mes,alternate=lines[index];
      host.querySelector('[data-promote-greet="'+index+'"]').focus();
      UI.toast(t('已与主开场白互换。'),{kind:'success',id:'promote-greeting',action:{label:t('撤销'),onClick(){
        if(blocked(fields))return;
        if(card.first_mes!==primary || card.alternate_greetings!==lines || lines[index]!==alternate)
          return UI.toast(t('开场白或当前角色已变化，未覆盖新内容。'),{kind:'warning'});
        swap(index);
      }}});
    }
    function move(index,step){
      const dest=index+step;
      if(dest<0 || dest>=lines.length || !editable())return;
      [lines[index],lines[dest]]=[lines[dest],lines[index]];
      [folded[index],folded[dest]]=[folded[dest],folded[index]];
      paint();changed();
      const row=host.querySelectorAll('.greeting-card')[dest];
      const direction=row.querySelector(step<0?'[data-move-greet=up]':'[data-move-greet=down]');
      (direction.disabled?row.querySelector('[data-move-greet]:enabled'):direction).focus();
    }
    function button(attr,value,label,click,disabled=false){
      const node=document.createElement('button');
      node.type='button';node.className='btn btn-small';
      node.dataset[attr]=String(value);node.textContent=t(label);
      node.disabled=disabled;node.onclick=click;
      return node;
    }
    const all=button('toggleAllGreets','','',()=>{
      const expand=folded.some(Boolean),onlyLong=lines.some(long);
      lines.forEach((line,i)=>{folded[i]=!expand && (!onlyLong || long(line));});
      host.querySelectorAll('.greeting-card').forEach(paintFold);
      paintAll();
    });
    function paintAll(){
      const hasLong=lines.some(long),expand=folded.some(Boolean);
      all.hidden=lines.length<2 && !hasLong && !expand;
      all.textContent=t(expand?'展开全部':hasLong?'折叠全部长开场':'折叠全部');
    }
    function paintFold(row,index){
      const closed=!!folded[index],line=lines[index],toggle=row.querySelector('[data-toggle-greet]');
      toggle.textContent=t(closed?'展开':'收起');
      toggle.setAttribute('aria-expanded',String(!closed));
      toggle.setAttribute('aria-label',toggle.textContent+' · '+row.querySelector('label').textContent);
      row.querySelector('.greeting-edit').hidden=closed;
      const summary=row.querySelector('.greeting-summary');
      summary.hidden=!closed;
      if(closed){
        summary.querySelector('span').textContent=line.replace(/\s+/g,' ').trim();
        summary.querySelector('small').textContent=UI.t('editor.greetingLength',{count:line.length});
      }
    }
    function paint(){
      const locked=locks.locked(card,'alternate_greetings');
      host.replaceChildren(all);
      lines.forEach((line,index)=>{
        const row=document.createElement('article');
        row.className='greeting-card';
        row.innerHTML='<div class="greeting-head"><label></label></div>'+
          '<div class="greeting-summary"><span data-no-translate></span><small></small></div>'+
          '<div class="greeting-edit"><textarea data-no-translate rows="3"></textarea></div>';
        const area=row.querySelector('textarea'),head=row.querySelector('.greeting-head'),label=head.querySelector('label');
        area.id=label.htmlFor='greeting-'+index;
        area.dataset.greet=String(index);area.value=line;area.readOnly=locked;
        label.textContent=UI.t('editor.greetingNumber',{index:index+1});
        area.oninput=()=>{
          if(!editable())return;
          lines[index]=area.value;paintAll();changed();
        };
        const toggle=button('toggleGreet',index,'',()=>{
          folded[index]=!folded[index];paintFold(row,index);paintAll();
        });
        const remove=button('dropGreet',index,'删除',()=>{
          if(!editable())return;
          lines.splice(index,1);folded.splice(index,1);paint();changed();
        },locked);
        remove.classList.add('btn-danger');
        head.append(toggle);
        for(const [direction,step,key] of [['up',-1,'上移'],['down',1,'下移']]){
          const arrow=button('moveGreet',direction,key,()=>move(index,step),locked || index+step<0 || index+step>=lines.length);
          arrow.title=t(key);arrow.textContent=step<0?'↑':'↓';head.append(arrow);
        }
        head.append(button('promoteGreet',index,'设为主开场白',()=>promote(index),
          locked || locks.locked(card,'first_mes')),remove);
        for(const btn of head.querySelectorAll('button:not([data-toggle-greet])'))
          btn.setAttribute('aria-label',(btn.title || btn.textContent)+' · '+label.textContent);
        paintFold(row,index);host.append(row);
      });
      const add=button('addGreet','','添加备用开场',()=>{
        if(!editable())return;
        lines.push('');folded.push(false);paint();changed();
        host.querySelector('[data-greet="'+(lines.length-1)+'"]').focus();
      },locked);
      add.id='add-greet';host.append(add);
      paintAll();UI.mountLengths(host);
      host.dispatchEvent(new Event('change',{bubbles:true}));
    }
    paint();
  }

  function characters(stage) {
    const lib = UI.state.lib;
    const list = UI.state.query.trim() ? lib.characters.filter(character => UI.matchQuery([
      character.name, (character.tags || []).join(' '), character.description, character.personality,
    ].join('\n'))) : lib.characters;
    const character = UI.selected(list,UI.state.sel.character);
    UI.bindWork('characters',character);
    if (character) UI.state.sel.character = character.id;
    const books = lib.worldBooks;
    const duplicateBooks=root.TAWorkRelations.duplicateNames(books);
    const galleryOn = UI.state.cardView === 'gallery';
    stage.innerHTML = `${!galleryOn && character ? '<button type="button" class="qc-current-card" aria-haspopup="dialog" data-switch-card></button>' : ''}<div class="toolbar qv-card-toolbar">
      <div class="qv-card-bar-main">
        <div class="qv-view-switch" role="group">
          <button type="button" class="btn${galleryOn ? ' btn-primary' : ''}" data-act="view-gallery">画廊</button>
          <button type="button" class="btn${galleryOn ? '' : ' btn-primary'}" data-act="view-edit">编辑</button>
        </div>
        <div class="qv-bar-group qv-bar-core">
          <button type="button" class="btn btn-primary" data-act="new">新建角色</button>
          <button type="button" class="btn" data-act="import">导入 JSON / PNG</button>
          <button type="button" class="btn" data-act="dup" ${character ? '' : 'disabled'}>复制</button>
          <button type="button" class="btn btn-danger" data-act="del" ${character ? '' : 'disabled'}>删除</button>
        </div>
      </div>
      <div class="qv-card-bar-secondary">
        ${!galleryOn ? `<div class="qv-bar-group qv-bar-studio">
          ${character ? `<button type="button" class="btn" data-act="portrait-studio" aria-haspopup="dialog">${UI.esc(UI.t('裁剪与头像预览'))}</button>
          <button type="button" class="btn" data-act="publish-kit" aria-haspopup="dialog">${UI.esc(UI.t('发卡打包与宣传图'))}</button>` : ''}
          <button type="button" class="btn" data-act="lore-extractor" aria-haspopup="dialog">${UI.esc(UI.t('长文本拆卡'))}</button>
        </div>` : ''}
        <div class="qv-bar-group qv-bar-export">
          <label class="dark-muted">导出时附带<select id="attach-book"><option value="">不附带世界书</option>${books.map((book) => `<option value="${UI.esc(book.id)}" data-no-translate>${UI.esc(root.TAWorkPage.itemLabel(book,duplicateBooks))}</option>`).join('')}</select></label>
          <button type="button" class="btn btn-primary" data-act="json" ${character ? '' : 'disabled'}>导出 JSON</button>
          <button type="button" class="btn btn-primary" data-act="png" ${character ? '' : 'disabled'}>导出 PNG</button>
        </div>
      </div>
      ${character ? `<p class="note work-export-guide">${UI.esc(UI.t(cardImportTip))}</p>` : ''}
    </div>
    <div id="char-body"></div>
    <section class="qv-aux-dock" id="char-aux-dock">
      <div class="dropwell"><div><strong>把角色卡拖到这里</strong><span>JSON，或带 chara 数据的 PNG。</span></div><button type="button" class="btn btn-primary" id="card-drop-btn">选择文件</button></div>
      <div id="sticker-host"></div><div id="json-host"></div>
    </section>`;
    const cardLinkButton = document.createElement('button'); cardLinkButton.type = 'button'; cardLinkButton.className = 'btn'; cardLinkButton.dataset.cardLinkImport = ''; cardLinkButton.textContent = UI.t('链接导入');
    cardLinkButton.onclick = () => root.TALinkImportPanel.open({ kind: 'character' }); stage.querySelector('[data-act="import"]').insertAdjacentElement('afterend', cardLinkButton);
    const body = stage.querySelector('#char-body');
    const extract=stage.querySelector('[data-act="lore-extractor"]');
    if (extract) extract.onclick=()=>root.TALoreExtractorPanel.open({route:'characters',card:character,
      book:Store.byId(UI.state.lib.worldBooks,character?.embeddedBookId ?? character?.source?.embeddedBookId)},extract);
    const switcher = stage.querySelector('[data-switch-card]');
    if (switcher) {
      stage.querySelector('.toolbar').before(switcher);
      root.TACollectionControls.currentCard(switcher,character);
      switcher.onclick = () => root.TACollectionControls.chooseCard(switcher,list,character.id,id=>
        root.TASearch.open({kind:'character',id,field:'name',selectOnly:true}));
    }
    stage.querySelector('[data-act="view-gallery"]').onclick = () => { UI.state.cardView = 'gallery'; UI.renderStage(); };
    stage.querySelector('[data-act="view-edit"]').onclick = () => { UI.state.cardView = 'edit'; UI.renderStage(); };
    const duplicateCharacter = (source) => {
      const copy = structuredClone(source);
      delete copy.shelfPinned;
      delete copy.creationSource;
      delete copy.creationRecordKeys;
      delete copy.creationPeerKeys;
      copy.id = Store.uid('ch');
      // A duplicate keeps its rendered status bar, not control of the source
      // card's global script or its managed entry in the shared world book.
      const bar = copy.statusBar;
      if (bar?.version === 1) {
        const scripts = copy.stMetadata?.extensions?.regex_scripts;
        const embedded = Array.isArray(scripts) ? scripts.filter(row=>Store.sameId(row?.id,bar.scriptId)) : [];
        delete bar.scriptId;
        for (const script of embedded) script.id = Store.uid('rx');
        if (embedded.length === 1) bar.scriptId = embedded[0].id;
        delete bar.worldEntryId;
        delete bar.worldEntrySnapshot;
        bar.writeWorldEntry = false;
      }
      copy.name = `${source.name} 的副本`;
      copy.createdAt = stamp();
      copy.updatedAt = stamp();
      lib.characters.unshift(copy);
      if (galleryOn) UI.state.characterGallery.page = 0;
      UI.state.sel.character = copy.id;
      UI.setAddress(root.TASearch.href({kind:'character',id:copy.id,field:'name',selectOnly:true}));
      UI.markDirty();
      UI.renderStage();
    };
    stage.querySelector('[data-act="new"]').onclick = () => {
      const created = blankCharacter();
      lib.characters.unshift(created);
      UI.markDirty();
      root.TASearch.open({kind:'character',id:created.id,field:'name'});
    };
    mountSticker(stage, character);
    mountJson(stage, 'card', character);
    const importCard = async (file) => importCharacterFile(file || await UI.pickFile('.json,.png,application/json,image/png'));
    stage.querySelector('[data-act="import"]').onclick = () => importCard();
    stage.querySelector('#card-drop-btn').onclick = () => importCard();
    stage.ondragover = (event) => { event.preventDefault(); stage.querySelector('.dropwell')?.classList.add('hot'); };
    stage.ondragleave = (event) => { if (!stage.contains(event.relatedTarget)) stage.querySelector('.dropwell')?.classList.remove('hot'); };
    stage.ondrop = (event) => { event.preventDefault(); stage.querySelector('.dropwell')?.classList.remove('hot'); importCharacterFile(event.dataTransfer.files && event.dataTransfer.files[0]); };
    if (!character) {
      body.appendChild(UI.empty(lib.characters.length ? '没有符合的角色' : '还没有角色', '新建一张，或把酒馆导出的 JSON、PNG 拖到这页。', '', null));
      return;
    }
    stage.querySelector('[data-act="dup"]').onclick = () => duplicateCharacter(character);
    stage.querySelector('[data-act="del"]').onclick = () => root.TAIntegrityPanel.remove('characters',character,'这张卡会从本机库里拿走。已经导出的文件还在。');
    const toolbar = stage.querySelector('.toolbar');
    const bookOf = () => Store.byId(UI.state.lib.worldBooks,stage.querySelector('#attach-book').value);
    const recoverPortrait = portraitRecovery(toolbar,character,bookOf);
    root.TAHistoryPanel.mount(toolbar,'characters',character);
    let workLinks;
    if(!galleryOn){
      const crop=toolbar.querySelector('[data-act="portrait-studio"]'), publish=toolbar.querySelector('[data-act="publish-kit"]');
      root.TACreationSessionsPanel.workLink(toolbar.querySelector('.qv-card-bar-main'),'character',character.id);
      crop.onclick=()=>root.TAPortraitStudioPanel.open(character,crop);
      publish.onclick=()=>root.TAPublishKitPanel.open(character,bookOf(),publish,makeCardPng);
      root.TACardSyncPanel.mount(toolbar,character,recoverPortrait);
      root.TAFileSyncPanel.mountQuickExport(toolbar,character,'characters');
      workLinks=root.TAWorkPage.editorLinks(toolbar,'character',character);
      const tools=toolbar.querySelector('.qv-card-bar-main');
      root.TAAuthoringPresetsPanel.mountOpen(tools,{cardId:character.id,targetKind:'character_field'});
      root.TAChatPresetPanel.mountWorkPresetControl(tools,{kind:'character',id:character.id});
    }
    const attached = Store.byId(books,character.embeddedBookId ?? character.source?.embeddedBookId);
    if (attached) stage.querySelector('#attach-book').value = attached.id;
    root.TAStBundle.mount(stage,character,bookOf,makeCardPng,recoverPortrait);
    const charAux = stage.querySelector('#char-aux-dock');
    if (charAux) {
      const drop = charAux.querySelector('.dropwell');
      for (const panel of [stage.querySelector('#st-bundle'), stage.querySelector('.revision-panel')]) {
        if (panel) charAux.insertBefore(panel, drop);
      }
    }
    stage.querySelector('#attach-book').addEventListener('change', () => {
      character.embeddedBookId = bookOf()?.id ?? ''; UI.markDirty('characters',character.id);
      if(workLinks){workLinks.remove();workLinks=root.TAWorkPage.editorLinks(toolbar,'character',character);}
    });
    stage.querySelector('[data-act="json"]').onclick = () => exportCharacterJson(character,bookOf(),true);
    stage.querySelector('[data-act="png"]').onclick = () => exportCharacterPng(character, bookOf()).then(({filename,transaction,downloadUrl}) => {
      const message = UI.t('export.cardRequested', {format:'PNG'});
      if(toolbar.isConnected) toolbar.querySelector('.card-portrait-recovery')?.remove();
      UI.showExport(filename, message+' '+UI.t(cardImportTip),transaction,{kind:'character',downloadUrl});
      UI.toast(message, {kind:'info',transaction});
    }).catch(error => {
      if(!recoverPortrait(error)) UI.toast(UI.t('export.cardFailed',{reason:UI.t(error.message)}),{kind:'error'});
    });
    if (galleryOn) {
      const prefs = UI.state.characterGallery ||= {query:'',page:0};
      const assetsById = new Map(lib.assets.map(asset=>[Store.idKey(asset.id),asset]));
      const labels = new Map();
      body.innerHTML = `<div class="row"><label class="field"><span class="field-label">${UI.t('搜索藏品、作者、标签')}</span><input type="search" data-gallery-search value="${UI.esc(prefs.query)}" autocomplete="off"></label><nav data-card-pages hidden></nav></div><div class="gallery"></div>`;
      const grid = body.querySelector('.gallery'), search = body.querySelector('[data-gallery-search]');
      const currentLabel=document.createElement('span');currentLabel.className='help';currentLabel.id='gallery-current-character';currentLabel.setAttribute('role','status');
      currentLabel.dataset.noTranslate='';search.closest('label').after(currentLabel);
      const targetControls=stage.querySelectorAll('[data-act="view-edit"],[data-act="json"],[data-act="png"],[data-act="dup"],[data-act="del"],#attach-book');
      for(const control of targetControls)control.setAttribute('aria-describedby',currentLabel.id);
      const targetPanels=stage.querySelectorAll('#st-bundle,.revision-panel,#sticker-host,#json-host');
      const showPage = mountGalleryPager(body.querySelector('[data-card-pages]'),prefs,items => {
        const visible=items.some(item=>Store.sameId(item.id,character.id));
        for(const control of targetControls)control.disabled=!visible;
        for(const panel of targetPanels)panel.hidden=!visible;
        if(!visible)toolbar.querySelector('.card-portrait-recovery')?.remove();
        currentLabel.textContent=visible ? UI.t('当前角色')+' · '+root.TAIntegrityPanel.displayName(character) : UI.t('请在画廊中选择角色卡。');
        grid.innerHTML = items.map(item => {
          const avatar = assetsById.get(Store.idKey(item.avatarAssetId)), name = UI.esc(root.TAIntegrityPanel.displayName(item));
          const face = avatar ? `<img alt="" src="${UI.esc(UI.imageUrl(avatar))}" loading="lazy" decoding="async">` : `<div class="seal-fallback" data-no-translate>${UI.esc((item.name || '名').slice(0,1))}</div>`;
          return `<article class="paper gallery-card${Store.sameId(item.id,character.id) ? ' on' : ''}">
            <button type="button" class="gallery-open" data-open-card="${UI.esc(item.id)}"${Store.sameId(item.id,character.id)?' aria-current="true"':''} aria-label="${UI.esc(UI.t('打开编辑'))} · ${name}">${face}</button>
            <div class="gallery-meta"><strong data-no-translate>${name}</strong><div class="row"><button type="button" class="btn btn-small" data-dup-card="${UI.esc(item.id)}" aria-label="${UI.esc(UI.t('复制'))} · ${name}">${UI.t('复制')}</button></div></div>
          </article>`;
        }).join('') || `<p class="help" role="status">${UI.t('没有找到这件藏品')}</p>`;
      });
      const filter = reset => {
        const term = prefs.query.trim().toLocaleLowerCase();
        const matches = !term ? list : list.filter(item => {
          if (!labels.has(item.id)) labels.set(item.id,[item.name,item.creator,item.description,item.personality,item.scenario,...(item.tags || [])].join(' ').toLocaleLowerCase());
          return labels.get(item.id).includes(term);
        });
        showPage(matches,reset);
      };
      search.oninput = () => { prefs.query = search.value; filter(true); };
      grid.onclick = event => {
        const open = event.target.closest('[data-open-card]'), duplicate = event.target.closest('[data-dup-card]');
        if (open) { root.TASearch.open({kind:'character',id:open.dataset.openCard,field:'name',selectOnly:true}); }
        else if (duplicate) {
          const source = Store.byId(lib.characters,duplicate.dataset.dupCard);
          if (source) duplicateCharacter(source);
        }
      };
      filter(false);
      return;
    }
    const avatars = lib.assets.filter(asset => asset.kind === 'avatar' || asset.kind === 'expression' || Store.sameId(asset.id,character.avatarAssetId));
    body.innerHTML = `<div class="work">
      <div class="paper stack folds" id="char-form">
        ${UI.fold('name', '名字', UI.text('name', character.name))}
        ${UI.fold('creator', '创作者', UI.text('creator', character.creator))}
        ${UI.fold('character_version', '版本', UI.text('character_version', character.character_version))}
        ${UI.fold('tags', '标签', '<div id="char-tags" class="chips"></div>', '回车添加')}
        ${UI.fold('avatarAssetId', '头像', `<select data-field="avatarAssetId"><option value="">无</option>${avatars.map((asset) => `<option value="${UI.esc(asset.id)}"${Store.sameId(asset.id,character.avatarAssetId) ? ' selected' : ''}>${UI.esc(asset.name)}</option>`).join('')}</select>`, '图片在素材库上传')}
        ${UI.fold('talkativeness', '话多程度', `<input data-field="talkativeness" type="range" min="0" max="1" step="0.05" value="${F.talkativeness(character.talkativeness)}">`, '0 很少开口，1 很爱说话。群聊导出时带上这个数。')}
        ${UI.fold('description', '描述', UI.area('description', character.description, 6) +
          `<button type="button" class="btn btn-small" data-act="vision-appearance" aria-haspopup="dialog" ${character.description?.trim()?'hidden':''}>${UI.esc(UI.t('精准外貌与穿搭档案拆解'))}</button>`)}
        ${UI.fold('personality', UI.t('workPage.personality'), UI.area('personality', character.personality, 4))}
        ${UI.fold('scenario', '情景', UI.area('scenario', character.scenario, 4))}
        ${UI.fold('first_mes', '开场白', UI.area('first_mes', character.first_mes, 6))}
        ${UI.fold('greetings', '备用开场', '<div id="greetings" class="greeting-list"></div>', '点「添加」再写。导出为备用开场白。')}
        ${UI.fold('mes_example', '对话示例', UI.area('mes_example', character.mes_example, 5), '可用 {{char}} 与 {{user}}')}
        ${UI.fold('creator_notes', '创作者备注', UI.area('creator_notes', character.creator_notes, 3))}
        ${UI.fold('system_prompt', UI.t('workPage.mainPrompt'), UI.area('system_prompt', character.system_prompt, 3), UI.t('workPage.promptHelp'))}
        ${UI.fold('depth_prompt',UI.t('角色深度注'),`
          <p class="cp-depth-intro">${UI.esc(UI.t('每轮发给 AI 前都会自动塞进聊天里的「贴身提醒」，用来防 OOC、稳文风或强调当下规矩。'))}</p>
          <div class="cp-depth-head"><p class="cp-depth-state" data-depth-state role="status"></p>
            <div class="cp-depth-presets" role="group" aria-label="${UI.esc(UI.t('快捷深度'))}">
              <button type="button" class="btn btn-small" data-depth-quick="0">${UI.esc(UI.t('紧贴最新一句'))} (@D0)</button>
              <button type="button" class="btn btn-small" data-depth-quick="2">${UI.esc(UI.t('chatPreset.depthAgo',{depth:2}))} (@D2)</button>
              <button type="button" class="btn btn-small" data-depth-quick="4">${UI.esc(UI.t('聊天中段提醒'))} (@D4)</button>
            </div></div>
          <label class="field"><span class="field-label">${UI.esc(UI.t('贴身叮嘱内容'))}</span><textarea rows="4" data-no-translate data-depth-prompt></textarea></label>
          <div class="grid-2"><label class="field"><span class="field-label">${UI.esc(UI.t('注入深度'))}</span><input data-depth-value type="number" min="0" step="1" required></label>
          <label class="field"><span class="field-label">${UI.esc(UI.t('角色'))}</span><select data-depth-role>${[['system','系统消息'],['user','用户消息'],['assistant','助手消息']]
            .map(([value,key])=>'<option value="'+value+'">'+UI.esc(UI.t(key))+'</option>').join('')}</select></label></div>
          <div class="cp-depth-foot"><small class="help">${UI.esc(UI.t('清空后同步酒馆不会再被旧值复活。'))}</small>
            <button type="button" class="btn btn-small btn-danger" data-clear-depth-prompt>${UI.esc(UI.t('清空角色深度注'))}</button></div>`)}
        ${UI.fold('post_history_instructions', UI.t('workPage.postHistory'), UI.area('post_history_instructions', character.post_history_instructions, 3), '放在对话历史之后，给模型的补充指令。')}
      </div>
      <aside class="paper card-preview" id="char-preview"></aside>
    </div>`;
    for(const field of ['description','personality','scenario','first_mes','system_prompt','post_history_instructions']){
      const save=root.TAAuthoringPresetsPanel.captureButton(field,()=>root.TAAuthoringPresetsPanel.saveCard(character,field));
      body.querySelector('[data-field="'+field+'"]').after(save);
    }
    const preview = body.querySelector('#char-preview');
    preview.innerHTML = `<div data-preview-face></div>
        <div class="row" data-avatar-actions>
          <button type="button" class="btn btn-small btn-primary" data-act="image-studio" aria-haspopup="dialog">${UI.esc(UI.t('✦ AI 绘卷生图'))}</button>
          <button type="button" class="btn btn-small" data-act="image-expressions" aria-haspopup="dialog">${UI.esc(UI.t('批量表情差分'))}</button>
          <button type="button" class="btn btn-small" data-act="vision-consistency" aria-haspopup="dialog">${UI.esc(UI.t('图文一致性核对'))}</button>
          <button type="button" class="btn btn-small" data-act="vision-card" aria-haspopup="dialog">${UI.esc(UI.t('立绘反推设定'))}</button>
        </div><p class="eyebrow">CHARACTER · V2</p>
        <h2 id="prev-name" data-no-translate></h2>
        <div class="tags" id="prev-tags"></div>
        <p class="clamp" id="prev-desc" data-no-translate></p>
        <div class="bubble" id="prev-mes" data-no-translate></div>
        <div data-greeting-preview></div>
        <a class="btn btn-small" data-sb-card-link href="${UI.esc(root.TAStatusBuilderPanel.address(character.id))}">${UI.esc(UI.t('搭建状态栏'))}</a>
        <p class="muted" id="prev-meta" data-no-translate></p>
        <div id="card-lesson"></div>
        <div id="card-import"></div>`;
    const appearance=body.querySelector('[data-act="vision-appearance"]');
    appearance.onclick=()=>root.TAVisionCardPanel.openAppearance({card:character,opener:appearance});
    const avatarTools={
      'image-studio':opener=>root.TAImageStudioPanel.open({mode:'character',targetId:character.id,opener}),
      'image-expressions':opener=>root.TAImageExpressionPanel.open({collection:'characters',targetId:character.id,opener}),
      'vision-consistency':opener=>root.TAVisionCardPanel.openConsistency({card:character,opener}),
      'vision-card':opener=>root.TAVisionCardPanel.open(character,opener),
    };
    for(const opener of preview.querySelectorAll('[data-avatar-actions] button'))opener.onclick=()=>avatarTools[opener.dataset.act](opener);
    const macroPreview=root.TAAuthoringPreview.mountEditor(preview.querySelector('[data-greeting-preview]'),{lib,card:character});
    let portrait;
    const paintPreview = () => {
      const avatar = UI.assetById(character.avatarAssetId);
      const face = preview.querySelector('[data-preview-face]');
      const next=avatar ? UI.imageUrl(avatar) : (character.name || '名').slice(0,1);
      if(portrait!==next){
        portrait=next;
        const node=document.createElement(avatar?'img':'div');
        node.className=avatar?'avatar':'avatar seal-fallback';
        if(avatar){node.alt='';node.src=next;}else node.textContent=next;
        face.replaceChildren(node);
      }
      preview.querySelector('#prev-name').textContent = character.name || '未命名';
      preview.querySelector('#prev-tags').innerHTML = (character.tags || []).map((tag) => `<span class="tag">${UI.esc(tag)}</span>`).join('');
      preview.querySelector('#prev-desc').textContent = character.description || '描述还空着。';
      preview.querySelector('#prev-mes').textContent = character.first_mes || '还没有开场白。';
      const credit=character.creator || UI.t('未署名'),version=character.character_version || UI.t('无版本');
      preview.querySelector('#prev-meta').textContent = `${credit} · ${version} · ${UI.t('话多')} ${F.talkativeness(character.talkativeness).toFixed(2)}`;
      const attached=bookOf(),data=F.characterToCard(character).data;
      const clip = (value) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim();
        return text ? (text.length > 42 ? `${text.slice(0, 42)}…` : text) : '空';
      };
      UI.fillLesson(preview.querySelector('#card-lesson'), [
        data.name ? UI.t('card.name', { name: data.name }) : UI.t('card.nameEmpty'),
        clip(data.personality) !== '空' ? UI.t('card.personality', { text: clip(data.personality) }) : UI.t('card.personalityEmpty'),
        clip(data.scenario) !== '空' ? UI.t('card.scenario', { text: clip(data.scenario) }) : UI.t('card.scenarioEmpty'),
        clip(data.first_mes) !== '空' ? UI.t('card.first', { text: clip(data.first_mes) }) : UI.t('card.firstEmpty'),
        data.alternate_greetings.length ? UI.t('card.greetings', { count: data.alternate_greetings.length, text: clip(data.alternate_greetings[0]) }) : UI.t('card.greetingsEmpty'),
        clip(data.mes_example) !== '空' ? UI.t('card.example', { text: clip(data.mes_example) }) : UI.t('card.exampleEmpty'),
        clip(data.system_prompt) !== '空' ? UI.t('card.system', { text: clip(data.system_prompt) }) : UI.t('card.systemEmpty'),
        UI.t('card.post', { text: clip(data.post_history_instructions) }),
        UI.t('card.notes', { text: clip(data.creator_notes), tags: data.tags.length ? data.tags.join('、') : UI.t('没有') }),
        UI.t('card.talk', { n: data.extensions.talkativeness }),
        attached ? UI.t('card.book', { name: attached.name || UI.t('未命名'), count: attached.entries.length }) : UI.t('card.bookNone'),
        UI.t('card.spec'),
      ]);
      const importedCard = Store.sameId(UI.state.cardImportId,character.id) ? F.explainCard(character) : null;
      showReading(preview.querySelector('#card-import'), UI.t('import.cardTitle'), importedCard);
    };
    stage.querySelector('#attach-book').onchange=paintPreview;
    paintPreview();
    UI.state.openFold ||= {};
    if (!UI.state.openFold.char) UI.state.openFold.char = 'description';
    mountDepthNote(body.querySelector('#char-form'),character);
    UI.mountFolds(body.querySelector('#char-form'), 'char');
    UI.bindFields(body, character, (key) => {
      if(key==='description')appearance.hidden=!!character.description?.trim();
      if (key === 'avatarAssetId') {
        character.avatarAssetId = UI.assetById(character.avatarAssetId)?.id ?? null;
        toolbar.querySelector('.card-portrait-recovery')?.remove();
      }
      character.updatedAt = stamp();
      paintPreview();
      macroPreview.refresh();
      if (switcher && (key==='name' || key==='avatarAssetId')) root.TACollectionControls.currentCard(switcher,character);
    },['characters',character.id]);
    mountChips(body.querySelector('#char-tags'), character.tags, '添加标签', paintPreview,['characters',character.id]);
    const form=body.querySelector('#char-form');
    mountGreetings(form,character,()=>{paintPreview();macroPreview.refresh();});
    root.TAWorkLocks.mountCard(form,character);
    // Read-only authors can still expand and collapse previews.
    form.querySelectorAll('[data-toggle-greet],[data-toggle-all-greets]').forEach(btn=>{btn.disabled=false;});
    UI.mountLengths(body);
    root.TAContextPanel.mountCharacter(body,character);
    const charCtx = body.querySelector(':scope > .ctx-panel');
    if (charCtx && charAux) charAux.insertBefore(charCtx, charAux.querySelector('.dropwell'));
    const studio=toolbar.querySelector('.qv-bar-studio');
    root.TAAbPlaytestPanel.mountEditorSplit(stage,{toolbar:studio,
      getCard:()=>Store.byId(UI.state.lib.characters,character.id),getBook:bookOf});
  }

  root.TACharacterEditor = {render:characters,create:blankCharacter,exportPng:exportCharacterPng,makeCardPng};
})(globalThis);
