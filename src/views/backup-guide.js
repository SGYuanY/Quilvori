  // Backups, tutorial and HTML memory. Register the views after all shared state is ready.
  let pendingRestore;
  let exportingBackup = false;
  function paintBackupExport(button) {
    if (!button) return;
    button.disabled = exportingBackup;
    button.setAttribute('aria-busy', String(exportingBackup));
    button.textContent = UI.t(exportingBackup ? '正在导出整库…' : '导出整库');
  }
  function restoreMessage(message){
    // Validators append field addresses to their (worker-side) message keys.
    const field=message.indexOf(' (');
    return field>0 && message.endsWith(')')?UI.t(message.slice(0,field))+message.slice(field):UI.t(message);
  }

  function backup(stage) {
    const lib = UI.state.lib;
    const rows = [
      ['角色', lib.characters.length],
      ['persona.titlePage', lib.personas.length],
      ['世界书', lib.worldBooks.length],
      ['dialogue.cases',lib.dialogueTests.length],
      ['提示词', lib.promptPresets.length],
      ['群', lib.groups.length],
      ['聊天', lib.chats.length],
      ['素材', lib.assets.length],
      ['正则', lib.regexScripts.length],
      ['快捷回复', lib.quickReplySets.length],
      ['剧本', lib.scripts.length],
      ['主题', lib.themes.length],
    ];
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="save-backup" data-current-library>导出整库</button>
      <button type="button" class="btn" id="verify-backup" data-current-library>${UI.esc(UI.t('rehearse.open'))}</button>
      <button type="button" class="btn" id="load-backup" data-current-library>从备份恢复</button>
      <button type="button" class="btn" id="restore-work" data-current-library>恢复单件作品</button>
      <button type="button" class="btn" data-trash-open data-current-library aria-haspopup="dialog">${UI.esc(UI.t('trash.title'))}</button>
      ${Store.hasMigrationBackup ? '<button type="button" class="btn" id="migration-backup">'+UI.esc(UI.t('下载迁移前存档'))+'</button>' : ''}
      <button type="button" class="btn" id="backup-demo">载入示例</button>
      <button type="button" class="btn btn-danger" id="backup-clear">清空库</button>
      ${hint('导出一份带日期的 JSON。恢复时可把文件拖进来，再选替换或合并。')}
    </div>
    ${root.TALibraryDB.database()?`<label class="check"><input type="checkbox" data-backup-sessions>${UI.esc(UI.t('同时备份创作会话和记忆'))}</label>`:''}
    <p class="help" id="backup-note">${UI.esc((lib.settings && lib.settings.backupNote) || '')}</p>
    <div class="paper">
      <p class="eyebrow">LIBRARY</p>
      <h2>${UI.esc(lib.meta.name || '我的酒馆库')}</h2>
      <p>${UI.t('backup.about', { kb: Math.round(Store.bytes(lib) / 1024) })}</p>
      <div class="stats">${rows.map(([label, count]) => `<div class="stat"><b>${count}</b><span>${UI.esc(UI.t(label))}</span></div>`).join('')}</div>
      <p class="help">${UI.t('合并前逐项对比差异；替换会用备份覆盖整个资料库。')}</p>
    </div>`;
    mountPageAssist(stage, 'backup');
    stage.querySelector('[data-trash-open]').onclick=root.TAIntegrityPanel.openTrash;
    root.TAIntegrityPanel.detachedCases(stage,lib);
    root.TAIntegrityPanel.duplicateWorks?.(stage,lib);
    root.TAIntegrityPanel.alternatives(stage,lib);
    root.TAHistoryPanel.mountOverview(stage);
    root.TARestoreVerificationPanel.mount(stage);
    root.TABackupRehearsalPanel.mount(stage,{restoreFile});
    root.TARestorePoints?.mount(stage,restoreFile);
    const pageNote=stage.querySelector('#backup-note');
    async function restoreFile(file,single=false) {
      if(!file || !pageNote.isConnected)return;
      pendingRestore?.abort();
      const controller=new AbortController();pendingRestore=controller;
      const progress=document.createElement('div'),message=document.createElement('span'),cancel=document.createElement('button');
      progress.className='row';progress.dataset.restorePreparing='';
      message.textContent=UI.t('rehearse.prepareRestore');message.setAttribute('role','status');
      cancel.type='button';cancel.className='btn btn-small';cancel.textContent=UI.t('取消');
      const opener=document.activeElement;
      cancel.onclick=()=>{controller.abort();if(opener?.isConnected && opener!==document.body)opener.focus();else stage.querySelector('#load-backup')?.focus();};
      progress.append(message,cancel);pageNote.before(progress);
      const navigation=new MutationObserver(()=>{if(!pageNote.isConnected)controller.abort();});
      navigation.observe(stage,{childList:true});
      let session,previousReport,placeholder;
      try {
        session=await root.TABackupPreviewClient.open(file,single,controller.signal);
        if(controller.signal.aborted || !pageNote.isConnected)return;
        progress.remove();navigation.disconnect();
        async function openWork(){
          const {library,workState,syncHints}=await session.work();
          session.close();
          return root.TAWorkRestorePanel.open(library,workState,file.name,syncHints);
        }
        if(single){await openWork();return;}
        const {counts,mergeError,detached,workCounts,localCounts,copies,copiesWithoutSessions,replaceLoss}=session.summary;
        const restoreSessions=document.createElement('input');
        const review=mergeError?null:root.TAIntegrityPanel.review(session);
        const content=review?.content || document.createElement('div');
        if(detached){
          const note=document.createElement('p');
          note.textContent=UI.t('backup.detachedTitle',{count:detached})+' · '+UI.t('backup.detachedHelp');content.prepend(note);
        }
        if(workCounts){
          const count=s=>UI.t('backup.workCounts',{d:s.drafts,v:s.versions,p:s.limits,r:s.records});
          const details=document.createElement('section');details.className='stack';
          const lines=[UI.t('备份内的工作状态')+' · '+count(workCounts)];
          if(localCounts)lines.push(UI.t('当前设备的工作状态')+' · '+count(localCounts));
          lines.push(UI.t('替换会用备份中的草稿、快照、保留策略和返回记录替换本机对应资料。'));
          if(review)lines.push(UI.t('合并保留双方不同的内容。同编号异文的草稿和返回记录另存，快照保留范围取较宽值。'));
          for(const value of lines){
            const p=document.createElement('p');p.textContent=value;details.append(p);
          }
          if(copies.length || copiesWithoutSessions?.length){
            const box=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');
            const names=()=>restoreSessions.checked ? copies : copiesWithoutSessions ?? copies;
            box.append(summary,list);details.append(box);
            box.ontoggle=()=>{
              if(!box.open || list.childElementCount)return;
              for(const name of names()){const li=document.createElement('li');li.dataset.noTranslate='';li.textContent=name;list.append(li);}
            };
            restoreSessions.onchange=()=>{
              list.replaceChildren();box.hidden=!names().length;
              summary.textContent=UI.t('合并时另存的工作记录')+' · '+names().length;
              box.ontoggle();
            };
            restoreSessions.onchange();
          }
          content.prepend(details);
        }else{
          const note=document.createElement('p');note.textContent=UI.t('此旧版备份只含作品。已有的草稿、版本历史和模型返回记录将保留。');
          content.prepend(note);
        }
        if(session.summary.sessionCount!==undefined){
          const choice=document.createElement('label');choice.className='check';
          restoreSessions.type='checkbox';restoreSessions.dataset.restoreSessions='';
          choice.append(restoreSessions,UI.t('恢复备份中的创作会话和记忆')+' · '+session.summary.sessionCount);
          content.prepend(choice);
        }
        const warning=root.TABackupRehearsalPanel.replaceWarning(replaceLoss);
        const trashNote=document.createElement('p');trashNote.className='help';trashNote.textContent=UI.t('trash.resetWarning');
        content.prepend(trashNote);
        if(warning){
          const note=document.createElement('p');note.className='help';note.dataset.replaceOmissions='';note.textContent=warning;content.prepend(note);
        }
        const response = UI.ask({
          title: '恢复这份备份',
          body: `${UI.t('角色卡')} · ${counts.characters}    ${UI.t('世界书')} · ${counts.worldBooks}    ${UI.t('persona.titlePage')} · ${counts.personas}\n${restoreMessage(mergeError || '合并前逐项对比差异；替换会用备份覆盖整个资料库。')}`,
          content,
          actions: [
            ...(review?[{ id: 'merge', label: '合并进来', kind: 'btn-primary' }]:[]),
            ...((counts.characters || counts.worldBooks || counts.personas)?[{id:'one-work',label:'恢复单件作品'}]:[]),
            { id: 'replace', label: '替换当前库', kind: 'btn-danger' },
            { id: 'no', label: '取消' },
          ],
        });
        const modal=content.closest('.modal');
        const dismiss=()=>{if(modal?.isConnected)modal.querySelector('[data-act=no]')?.click();};
        controller.signal.addEventListener('abort',dismiss,{once:true});
        let answer;
        try{answer=await response;}finally{controller.signal.removeEventListener('abort',dismiss);}
        if(controller.signal.aborted)return;
        if(answer==='one-work'){await openWork();return;}
        if(answer!=='replace' && answer!=='merge')return;
        // The last readback belongs to the earlier restore. While preparing the
        // accepted transaction, avoid presenting that report as its result.
        previousReport=stage.querySelector('[data-restore-verification]');
        if(previousReport){placeholder=document.createComment('previous restore');previousReport.replaceWith(placeholder);}
        if(pageNote.isConnected)pageNote.before(progress);
        const {candidate,expectedState,hints,token}=await session.resolve(answer,review?.choices,restoreSessions.checked);
        session.close();progress.remove();
        const transfer=expectedState?root.TAWorkBackup.transfer({token},expectedState,answer):undefined;
        const keepFocus=document.activeElement===stage.querySelector('#load-backup');
        await UI.commitLibrary(candidate,[],false,null,{transfer,syncHints:hints,resetWorldEditors:answer==='replace',worldSync:answer==='replace'?{reset:true}:undefined});
        if(answer==='replace')root.TAIntegrityPanel.resetUndo();
        const stateToVerify=root.TAWorkBackup.expectedState(expectedState,transfer,root.TALibraryDB.identity());
        const verification=root.TARestoreVerificationPanel.verify(candidate,{mode:answer,state:stateToVerify,hints,expectedToken:transfer?.epoch});
        UI.applyTheme();UI.toast(answer==='replace'?'已替换为备份':'已合并备份');UI.renderStage();
        if(keepFocus)document.querySelector('#load-backup')?.focus();
        await verification;
      }catch(error){if(error.name!=='AbortError')UI.toast(restoreMessage(error.message),{kind:'error'});}
      finally{
        session?.close();navigation.disconnect();progress.remove();
        if(placeholder?.isConnected)placeholder.replaceWith(previousReport);
        if(pendingRestore===controller)pendingRestore=null;
      }
    }
    stage.querySelector('#migration-backup')?.addEventListener('click',async () => {
      try {
        const raw = await Store.migrationBackup();
        if (!raw) throw new Error('资料库已变化，请重新打开。');
        UI.downloadText('Quilvori-before-migration.json',raw);
      } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
    });
    const exportButton = stage.querySelector('#save-backup');
    paintBackupExport(exportButton);
    exportButton.onclick = async () => {
      if (exportingBackup) return;
      exportingBackup = true;
      paintBackupExport(exportButton);
      try{
        let packet;
        const includeSessions=!!stage.querySelector('[data-backup-sessions]')?.checked;
        if(root.TALibraryDB.database()){
          try{
            if(await UI.flush()){
              if(includeSessions && await root.NIJANStudio.flushPersist()===false)throw Error('保存当前会话失败，请重试。');
              const snapshot=await root.TALibraryDB.workingState(true,false,{includeSessions});
              packet=F.backupOf(snapshot.library,snapshot.state,snapshot.syncHints);
            }else{
              const proceed=await UI.ask({title:'当前改动尚未写入',body:'可将当前窗口的作品和设备中已保存的工作记录导出到同一文件。',
                actions:[{id:'export',label:'导出当前窗口'},{id:'cancel',label:'取消'}]});
              if(proceed!=='export')return;
              if(includeSessions && await root.NIJANStudio.flushPersist()===false)throw Error('保存当前会话失败，请重试。');
              const library=structuredClone(UI.state.lib),snapshot=await root.TALibraryDB.workingState(false,true,{includeSessions});
              packet=F.backupOf(library,snapshot.state,snapshot.syncHints);
            }
          }catch(error){
            const choice=await UI.ask({title:'无法读取完整工作状态',body:UI.t(error.message),
              actions:[{id:'works',label:'仅导出当前作品库'},{id:'cancel',label:'取消'}]});
            if(choice!=='works')return;
            packet=F.backupOf(UI.state.lib,null);
          }
        }else packet=F.backupOf(UI.state.lib,null);
        const now = new Date();
        const day = [now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
        const filename = UI.t('backup.filename',{day});
        // Full exports own their transaction snapshot (or a detached copy).
        // A rescue export uses the live manuscript and must capture it synchronously.
        if(packet.workState)UI.downloadBlob(filename,await F.backupBlob(packet));
        else UI.downloadJson(filename,packet);
        UI.toast(packet.workState?'整库已导出':UI.t('已导出作品库，文件仅含当前作品。'));
        UI.showExport(filename, '整库 JSON。回到「整库备份」，拖进来再选替换或合并。');
      }catch(error){UI.toast(UI.t(error.message),{kind:'error'});}
      finally{
        exportingBackup=false;
        paintBackupExport(document.getElementById('save-backup'));
      }
    };
    stage.querySelector('#load-backup').onclick = async () => restoreFile(await UI.pickFile('.json,application/json'));
    stage.querySelector('#restore-work').onclick = async () => restoreFile(await UI.pickFile('.json,application/json'),true);
    stage.querySelector('#backup-demo').onclick = UI.confirmLoadDemo;
    stage.querySelector('#backup-clear').onclick = UI.confirmClear;
    stage.ondragover = (event) => event.preventDefault();
    stage.ondrop = (event) => {
      event.preventDefault();
      restoreFile(event.dataTransfer.files && event.dataTransfer.files[0]);
    };
  }


  function tutorial(stage) {
    const steps = [
      ['打开', '在这个目录运行 python3 -m http.server 8765，或在桌面版运行 npm start。浏览器打开本机 8765。'],
      ['导入', '左侧「导入角色卡」接受 JSON 或带 chara 的 PNG。「导入世界书」接受酒馆 {entries}，也接受条目名、触发关键词、正文。页面上方的虚线框可以直接拖。'],
      ['书写', '角色卡工坊写字段。世界书看板改条目。段落预设会写成真正的作者注、世界书、正则和快捷回复。'],
      ['检查', '人设一致性检查始终做空字段、重复和关键词。配置了模型之后，同一页的「语义检查」才读前后矛盾。'],
      ['导出到酒馆', 'tutorial.stFiles'],
      ['文件夹', '桌面版可以用页面上方的按钮选定人物卡文件夹和世界书文件夹，并读取里面已有的文件。两条路径会写在页面上。'],
    ];
    stage.innerHTML = `<div class="paper stack"><p class="eyebrow">GUIDE</p><h2>从打开到放进酒馆</h2>${steps.map(([title, body], index) => `<section><h3>${index + 1}. ${title}</h3><p data-no-translate>${UI.esc(UI.t(body))}</p></section>`).join('')}<div class="row"><button type="button" class="btn btn-primary" id="walk-demo">用示例走一遍导入、检查和导出</button><a class="btn" href="lore.html">去世界书页</a><a class="btn" href="check.html">去检查页</a></div><div id="walk-out" aria-live="polite"></div></div>`;
    stage.querySelector('#walk-demo').onclick = () => {
      const sample = Store.emptyLibrary();
      const character = {id:'tutorial-card', ...F.cardToCharacter({
        name:'Mira', description:UI.t('tutorial.keeper'), first_mes:UI.t('tutorial.greeting'),
      })};
      const entryName = UI.t('tutorial.beacon');
      const book = {id:'tutorial-book', ...F.worldInfoToBook({name:UI.t('tutorial.logbook'), entries:{
        0:{uid:0, comment:entryName, key:[entryName], content:UI.t('tutorial.signal')},
      }})};
      sample.characters.push(character);
      sample.worldBooks.push(book);
      const findings = F.checkConsistency(sample, character.id, book.id);
      const cardFile = UI.safeName(character.name) + '.json';
      const bookFile = UI.safeName(book.name) + '.json';
      const output = stage.querySelector('#walk-out');
      const lines = [
        UI.t('tutorial.imported', {book:book.name, count:book.entries.length, entry:book.entries[0].comment}),
        UI.t('tutorial.checked', {card:character.name, count:findings.length}),
        UI.t('tutorial.exported', {card:cardFile, book:bookFile}),
      ];
      output.innerHTML = `<ol class="lesson" data-no-translate>${lines.map(line => `<li>${UI.esc(line)}</li>`).join('')}</ol>
        <div class="row"><button class="btn btn-small" type="button" data-sample-card>${UI.esc(UI.t('导出角色卡 JSON'))}</button>
        <button class="btn btn-small" type="button" data-sample-book>${UI.esc(UI.t('导出世界书 JSON'))}</button></div>`;
      output.querySelector('[data-sample-card]').onclick = () => UI.downloadJson(cardFile, F.characterToCard(character));
      output.querySelector('[data-sample-book]').onclick = () => UI.downloadJson(bookFile, F.bookToWorldInfo(book));
    };
  }

  function memory(stage) {
    const lib = UI.state.lib;
    if (typeof lib.memoryHtml !== 'string') lib.memoryHtml = '';
    const steps = [
      ['安装扩展', '在 SillyTavern 打开扩展页。若还没有 JS-Slash-Runner（酒馆助手），用扩展管理器安装并启用。已经装过就只要启用。'],
      ['打开面板', '点聊天页上的酒馆助手按钮，进入脚本。'],
      ['导入文件', '新建一条脚本，类型选 HTML。点导入，选择叙翎集导出的 HTML 记忆文件；如果导入只收 JSON，就把文件内容粘进脚本正文。'],
      ['启用面板', '保存并勾选启用。聊天旁边会出现这块 HTML 记忆面板。以后在叙翎集改完，重新导出，再替换同一条脚本的内容。'],
    ];
    stage.innerHTML = `<div class="stack qv-memory-page">
      <div class="qv-memory-grid">
        <section class="paper stack qv-memory-editor">
          <div class="row qv-memory-actions">
            <button type="button" class="btn" id="memory-import">导入 HTML</button>
            <button type="button" class="btn btn-primary" id="memory-export">导出 HTML</button>
          </div>
          ${UI.field('记忆 HTML', `<textarea id="memory-html" rows="14">${UI.esc(lib.memoryHtml)}</textarea>`)}
          <p class="help">这里写或贴 SillyTavern 记忆扩展用来显示的 HTML 面板。预览在下方，脚本跑在隔离框里。</p>
          <div id="memory-assist"></div>
        </section>
        <section class="paper stack qv-memory-preview-card">
          <h3>预览</h3>
          <iframe id="memory-preview" class="memory-frame" sandbox="allow-scripts" title="HTML 记忆预览"></iframe>
        </section>
      </div>
      <section class="paper stack qv-memory-guide">
        <h3>放进 SillyTavern</h3>
        <ol class="lesson">${steps.map(([title, body], index) => `<li><strong>${index + 1}. ${title}</strong> ${body}</li>`).join('')}</ol>
      </section>
    </div>`;
    const frame = stage.querySelector('#memory-preview');
    const area = stage.querySelector('#memory-html');
    let previewTimer;
    const detached = new MutationObserver(() => { if (!frame.isConnected) cancelPreview(); });
    function cancelPreview() {
      clearTimeout(previewTimer);
      detached.disconnect();
    }
    function paint() {
      cancelPreview();
      if (!frame.isConnected) return;
      if (area.value) { frame.srcdoc = area.value; return; }
      const bg = getComputedStyle(frame).backgroundColor || '#1b151a';
      frame.srcdoc = `<style>html,body{margin:0;height:100%;background:${bg};}</style>`;
    }
    area.addEventListener('input', () => {
      lib.memoryHtml = area.value;
      UI.markDirty('memoryHtml');
      if (!frame.isConnected) { cancelPreview(); return; }
      clearTimeout(previewTimer);
      detached.observe(document.body,{childList:true,subtree:true});
      previewTimer = setTimeout(paint,250);
    });
    paint();
    mountPageAssist(stage, 'memory');
    stage.querySelector('#memory-import').onclick = async () => {
      const original = UI.state.lib.memoryHtml;
      try {
        const file = await UI.pickFile('.html,.json,text/html,application/json');
        if (!file) return;
        const raw = await file.text();
        let html = raw;
        if (/\.json$/i.test(file.name) || raw.trim().startsWith('{')) {
          const data = JSON.parse(raw);
          html = data.html || data.memory || data.content || '';
          if (typeof html !== 'string' || !html) throw new Error('这份 JSON 里没有 html');
        }
        await commitCurrentLibrary(candidate => {
          if (candidate.memoryHtml !== original) throw new Error('资料库已变化，请重新打开。');
          candidate.memoryHtml = html;
        });
        UI.renderStage();
        UI.toast('已导入 HTML 记忆',{kind:'success'});
      } catch (error) {
        if (area.isConnected && area.value !== UI.state.lib.memoryHtml) UI.renderStage();
        UI.toast(UI.t(error.message || '这份记忆读不了'),{kind:'error'});
      }
    };
    stage.querySelector('#memory-export').onclick = () => {
      const filename = '叙翎集-html-memory.html';
      UI.downloadText(filename, area.value || '', 'text/html');
      UI.showExport(filename, 'HTML 记忆文件。按本页步骤放进 SillyTavern 的酒馆助手。');
    };
  }

  function studio(stage) {
    if (root.NIJANStudio) root.NIJANStudio.render(stage);
  }

  root.TALibraryDB.start({
    home, resources: stage => root.TAResourcePanel.render(stage), themes:stage=>root.TAThemeWorkshop.render(stage), studio, characters:root.TACharacterEditor.render, personas:stage=>root.TAPersonaPanel.render(stage), lore:stage=>{root.TAWorldEditor.render(stage);root.TAIntegrityPanel.detachedCases(stage,UI.state.lib,true);}, prompts, groups, chat, assets, regex, quick, timeline, graph, check:root.TAConsistencyPanel.render, script, backup, sections, memory, tutorial,
  });
