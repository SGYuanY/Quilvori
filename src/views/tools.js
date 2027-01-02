  // Regular expression workshop and quick replies.
  const regexScopeHelp='单文件包导入酒馆「全局正则」并启用后，对所有角色生效。若只用于一张卡，请写入卡内并在酒馆允许该卡的局部正则。';
  root.TAI18n?.add?.({
    '编辑消息时也运行':{
      zh:'编辑消息时也运行',en:'Also run when editing messages',ja:'メッセージの編集時にも実行',
      ru:'Применять и при редактировании сообщений',ko:'메시지를 편집할 때도 실행',th:'เรียกใช้เมื่อแก้ไขข้อความด้วย',
    },
    [regexScopeHelp]:{
      zh:regexScopeHelp,
      en:'Import the single-file pack into Global Regex in SillyTavern and enable it for all characters. For one character, embed the script in the card and allow its scoped regex in SillyTavern.',
      ja:'単一ファイルのパックを SillyTavern の「グローバル正規表現」に読み込んで有効にすると、全キャラクターに適用されます。1 枚だけに使う場合は、カードに書き込み、SillyTavern でそのカードのローカル正規表現を許可してください。',
      ru:'Импортируйте пакет одним файлом в «Глобальные регулярные выражения» SillyTavern и включите правило для всех персонажей. Для одного персонажа запишите правило в карточку и разрешите для неё локальные правила в SillyTavern.',
      ko:'단일 파일 패키지를 SillyTavern의 ‘전역 정규식’에 가져와 활성화하면 모든 캐릭터에 적용됩니다. 한 캐릭터에만 적용하려면 카드에 정규식을 저장하고 SillyTavern에서 해당 카드의 로컬 정규식을 허용하세요.',
      th:'เมื่อนำเข้าแพ็กไฟล์เดียวใน “นิพจน์ปรกติส่วนกลาง” ของ SillyTavern แล้วเปิดใช้ กฎจะมีผลกับทุกตัวละคร หากต้องการใช้กับการ์ดใบเดียว ให้บันทึกกฎลงในการ์ดและอนุญาตนิพจน์ปรกติเฉพาะการ์ดนั้นใน SillyTavern',
    },
  });

  function mountRegexEmbedding(panel,script) {
    const select=panel.querySelector('select'), button=panel.querySelector('button');
    const cards=UI.state.lib.characters, duplicates=root.TAWorkRelations.duplicateNames(cards);
    for (const card of cards) {
      const option=new Option(root.TAWorkPage.itemLabel(card,duplicates),String(card.id));
      option.dataset.noTranslate='';select.add(option);
    }
    select.onchange=()=>{button.disabled=!Store.byId(UI.state.lib.characters,select.value);};
    select.onchange();
    button.onclick=async()=>{
      const lib=UI.state.lib, card=Store.byId(lib.characters,select.value), current=Store.byId(lib.regexScripts,script.id);
      if (!card || !current || button.disabled) return;
      button.disabled=true;
      try {
        // Match this library script on later edits, but write native extension
        // fields into the card, never the editor's storage or ownership keys.
        const {stExtras,stId,workSource,backupCopyOf,backupCopyIndex,...local}=current;
        const native=stExtras ? {...F.regexToFile([current])[0],id:current.id} : local;
        const changed={...root.TARegexWorkshop.embedInCard(card,native),updatedAt:new Date().toISOString()};
        const next={...lib,characters:lib.characters.map(row=>Store.sameId(row.id,card.id) ? changed : row)};
        await root.TAHistory.commitWorks(next,[['characters',card]],{reason:'写入角色卡内置正则',historyRequired:true,
          recordChanges:true,scopes:[['characters',card.id]]});
        UI.toast(UI.t('内置正则已写入角色卡。'),{kind:'success'});
      } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
      finally {select.onchange();}
    };
  }

  function mountRegexChain(panel,sample) {
    const get=name=>panel.querySelector('[data-regex-chain-'+name+']');
    const runner=root.TARegexRunner.createRunner(), list=get('list'), steps=get('steps'), out=get('out'), stop=get('stop');
    let generation=0;
    function cancel() {
      generation++;runner.cancel();stop.hidden=true;
    }
    function refresh() {
      cancel();
      const selected=new Set([...list.querySelectorAll('input:checked')].map(box=>box.value));
      list.replaceChildren();
      for (const script of UI.state.lib.regexScripts.filter(row=>!row.disabled)) {
        const label=document.createElement('label'), box=document.createElement('input'), name=document.createElement('span');
        label.className='check';box.type='checkbox';box.value=String(script.id);box.checked=selected.has(box.value);
        name.dataset.noTranslate='';name.textContent=script.scriptName;
        label.append(box,name);list.append(label);
      }
    }
    stop.onclick=()=>{cancel();out.textContent=UI.t('正则串联已停止。');};
    get('all').onclick=()=>{for(const box of list.querySelectorAll('input'))box.checked=true;};
    get('run').onclick=async()=>{
      cancel();steps.replaceChildren();
      const scripts=[...list.querySelectorAll('input:checked')].map(box=>Store.byId(UI.state.lib.regexScripts,box.value))
        .filter(script=>script && !script.disabled);
      if (!scripts.length) {out.textContent=UI.t('未选择串联脚本。');return;}
      const current=generation, active=()=>current===generation && panel.isConnected;
      stop.hidden=false;out.textContent=UI.t('正在试跑正则…');
      const report=(script,trial)=>{
        const step=document.createElement('li');step.dataset.noTranslate='';
        const status=trial.ok ? UI.t(trial.matches.length?'命中':'未命中') : UI.t(trial.error);
        step.textContent=UI.t('regexWorkshop.step',{step:steps.childElementCount+1,name:script.scriptName,status});
        steps.append(step);
      };
      try {
        const output=await root.TARegexWorkshop.runChain(runner,scripts,sample.value,report,active);
        if(active())out.textContent=output;
      } catch(error) {if(active())out.textContent=UI.t(error.message);}
      finally {if(active())stop.hidden=true;}
    };
    refresh();
    return refresh;
  }

  function mountRegexRevision(panel,script,sample) {
    const activity=root.TATaskActivity, key='regex:revise/'+Store.idKey(script.id), job=activity.state(key);
    const get=name=>panel.querySelector('[data-regex-revise-'+name+']');
    const brief=get('brief'), expected=get('expected'), go=get('go'), apply=get('apply'), stop=get('stop');
    const preview=get('preview'), status=get('status'), live=()=>Store.byId(UI.state.lib.regexScripts,script.id);
    brief.value=job.prompt;expected.value=job.expected ?? '';
    brief.oninput=()=>{job.prompt=brief.value;};expected.oninput=()=>{job.expected=expected.value;};
    let shown;
    function paint() {
      const plan=job.result, pending=job.phase==='running';
      go.disabled=pending || !!job.applying;stop.hidden=!pending;
      preview.hidden=!plan;apply.hidden=!plan;
      const stale=plan && !Store.sameValue(live(),plan.original);
      apply.disabled=!plan || stale || pending || !!job.applying;
      const phases={running:'正在生成…',saved:'修改已保存',stopped:'已停止请求，原稿保持原样。'};
      status.textContent=UI.t(stale ? '当前正则在 AI 返回期间已被手改，请重新检查后再采用。' : job.error || phases[job.phase] ||
        (plan?.expected && plan.expected!==plan.trial.after ? '试跑输出与期望不同。' : ''));
      if (!plan || shown===plan) return;
      shown=plan;get('sample').textContent=plan.sample;
      for(const [column,value,output] of [['before',plan.original,plan.trial.before.ok ? plan.trial.before.output : UI.t(plan.trial.before.error)],
        ['after',plan.regex,plan.trial.after]]) {
        get(column+'-find').textContent=value.findRegex;
        get(column+'-replace').textContent=value.replaceString ?? '';
        get(column+'-output').textContent=output;
      }
    }
    activity.watch(panel,()=>key,paint);
    for (const event of ['input','change']) panel.closest('#rx-body').addEventListener(event,()=>{if(job.result)paint();});
    stop.onclick=()=>activity.cancel(job);
    go.onclick=()=>{
      if(!activity.modelReady(job,go))return;
      if(!brief.value.trim()){status.textContent=UI.t('先写下要求。');brief.focus();return;}
      const current=live();
      if(!current)return;
      const original=structuredClone(current), context={
        brief:brief.value.trim(),regex:{scriptName:original.scriptName,findRegex:original.findRegex,replaceString:original.replaceString ?? ''},
        sample:sample.value,...(expected.value!==''?{expected:expected.value}:{}),
      };
      job.result=null;
      return activity.start(job,async signal=>{
        const result=await root.NIJANModel.runTask('regex:revise',context,{label:UI.t('让 AI 帮我改这条正则'),signal});
        return {...result,original,sample:context.sample,expected:context.expected};
      });
    };
    apply.onclick=async()=>{
      const plan=job.result;
      if (!plan || job.applying || !Store.sameValue(live(),plan.original)) {paint();return;}
      job.applying=true;paint();
      try {
        const lib=UI.state.lib;
        const next={...lib,regexScripts:lib.regexScripts.map(row=>Store.sameId(row.id,script.id)?{...row,...plan.regex}:row)};
        await root.TAHistory.commitWorks(next,[['regexScripts',plan.original]],{reason:'采用 AI 正则修改前',
          historyRequired:true,recordChanges:true,scopes:[['regexScripts',script.id]]});
        job.result=null;job.phase='saved';job.error='';
        if(panel.isConnected)UI.renderStage();
        UI.toast(UI.t('修改已保存'),{kind:'success'});
      } catch(error) {job.error=UI.t(error.message);}
      finally {job.applying=false;activity.notify(job);}
    };
  }

  function regex(stage) {
    const lib = UI.state.lib;
    // Standalone entry pages carry a query; in-app navigation stores the same query in the route fragment.
    const fragment = root.location.hash.slice(1);
    const search = fragment.startsWith('/') ? new URLSearchParams(fragment.split('?')[1]).get('fields') : root.location.search;
    const params = new URLSearchParams(search || '');
    if (params.get('tool') === 'status-builder') return root.TAStatusBuilderPanel.mount(stage,{cardId:params.get('card')});
    const importHelp = UI.t('保存到本机后，可导出当前脚本的 JSON，再到 SillyTavern「扩展 → Regex → 导入」选择该文件。');
    const list = lib.regexScripts.filter((script) => UI.matchQuery(script.scriptName + script.findRegex));
    const script = Store.byId(list,UI.state.sel.regex) || list[0] || null;
    if (script) UI.state.sel.regex = script.id;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="new-rx">新建脚本</button>
      <a class="btn" data-sb-launch href="regex.html?tool=status-builder">${UI.esc(UI.t('状态栏工坊'))}</a>
      <button type="button" class="btn" id="import-rx">导入 JSON</button>
      <button type="button" class="btn" id="export-current-rx" ${script ? '' : 'disabled'}>导出当前脚本</button>
      <button type="button" class="btn" id="export-rx" ${lib.regexScripts.length ? '' : 'disabled'}>导出全部</button>
      <button type="button" class="btn btn-danger" id="del-rx" ${script ? '' : 'disabled'}>删除</button>
    </div><p class="help regex-export-help">${UI.esc(importHelp)}</p>${UI.picker(list, script && script.id, (item) => (item.disabled ? '停用' : '启用'))}<div id="rx-body"></div>`;
    mountTavernSync(stage,'regex',script,lib.regexScripts);
    mountPageAssist(stage, 'regex');
    UI.bindPicker(stage, (id) => { UI.state.sel.regex = id; UI.renderStage(); });
    stage.querySelector('#new-rx').onclick = () => {
      const created = { id: Store.uid('rx'), scriptName: '新脚本', findRegex: '', replaceString: '', trimStrings: [], placement: [2], disabled: false, markdownOnly: false, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null };
      lib.regexScripts.unshift(created);
      UI.markDirty();
      root.TASearch.open({kind:'regex',id:created.id,field:'findRegex'});
    };
    if (script) stage.querySelector('#export-current-rx').onclick = () => {
      const filename=UI.safeName(script.scriptName)+'.json';
      const transaction=root.TASystemMessagePanel?.beginExport(null);
      UI.downloadJson(filename,F.regexToFile([script])[0],{transaction});
      UI.showExport(filename,importHelp,transaction,{kind:'regex'});
    };
    stage.querySelector('#export-rx').onclick = () => {
      const transaction=root.TASystemMessagePanel?.beginExport(null);
      UI.downloadJson('regex-scripts.json', F.regexToFile(lib.regexScripts),{transaction});
      UI.toast('已导出正则数组');
      UI.showExport('regex-scripts.json',importHelp,transaction,{kind:'regex'});
    };
    stage.querySelector('#import-rx').onclick = async () => {
      try {
        const file = await UI.pickFile('.json,application/json');
        if (!file) return;
        const scripts = F.regexFromImport(await parseJsonFile(file));
        if (!scripts.length) throw new Error('请选择包含正则脚本的 SillyTavern JSON 文件。');
        scripts.forEach(item => { item.id = Store.uid('rx'); });
        await commitCurrentLibrary(candidate => { candidate.regexScripts = candidate.regexScripts.concat(scripts); });
        if(stage.querySelector('#rx-body'))root.TASearch.open({kind:'regex',id:scripts[0].id,field:'findRegex'});
      } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
    };
    if (!script) { stage.querySelector('#rx-body').appendChild(UI.empty('还没有脚本', '新建一条，或导入酒馆的正则 JSON。', '', null)); return; }
    stage.querySelector('#del-rx').onclick = () => deleteWork('regexScripts',script);
    const body = stage.querySelector('#rx-body');
    const label=key=>UI.esc(UI.t(key));
    const comparisons=['before','after'].map((side,index)=>`<section><h4>${label(index?'修改后':'修改前')}</h4>
      ${[['find','正则查找式'],['replace','替换'],['output','试跑输出']].map(([key,caption])=>
        `<span class="field-label">${label(caption)}</span><pre class="snippet" data-no-translate data-regex-revise-${side}-${key}></pre>`).join('')}</section>`).join('');
    body.innerHTML = `<div class="work"><div class="paper stack">
      ${UI.field('名称', UI.text('scriptName', script.scriptName))}
      ${UI.field('查找', UI.text('findRegex', script.findRegex), '可写 /表达式/gi ，或不加斜杠')}
      <p class="help" id="rx-error"></p>
      <fieldset class="rx-flags"><legend>${label('匹配选项')}</legend><div class="row">${Object.entries(root.TARegexWorkshop.flags)
        .map(([flag,caption])=>`<label class="check"><input type="checkbox" data-rx-flag="${flag}"><span>${label(caption)}</span></label>`).join('')}</div></fieldset>
      ${UI.field('替换', UI.area('replaceString', script.replaceString,3), '可用 $1')}
      ${script.trimStrings?.length ? `<details><summary>裁剪字符串</summary>${script.trimStrings.map((value, index) => `<label class="field"><span>#${index + 1}</span><textarea rows="2" data-trim-index="${index}">${UI.esc(value)}</textarea></label>`).join('')}</details>` : ''}
      <div class="stack" id="places">${F.PLACEMENTS.map((place) => `<label class="check"><input type="checkbox" value="${place.id}" ${(script.placement || []).includes(place.id) ? 'checked' : ''}>${place.label}</label>`).join('')}<span class="help">勾选这则脚本作用的位置，与酒馆一致。</span></div>
      <label class="check"><input data-field="disabled" type="checkbox" ${script.disabled ? 'checked' : ''}>停用</label>
      <label class="check"><input data-field="markdownOnly" type="checkbox" ${script.markdownOnly ? 'checked' : ''}>仅 Markdown 显示</label>
      <label class="check"><input data-field="promptOnly" type="checkbox" ${script.promptOnly ? 'checked' : ''}>仅提示词</label>
      <label class="check"><input data-field="runOnEdit" type="checkbox" ${script.runOnEdit ? 'checked' : ''}>${label('编辑消息时也运行')}</label>
      <div class="grid-2">${UI.field('最小深度', `<input data-field="minDepth" type="number" value="${script.minDepth ?? ''}">`)}${UI.field('最大深度', `<input data-field="maxDepth" type="number" value="${script.maxDepth ?? ''}">`)}</div>
      <details class="rx-tool" data-regex-embed><summary>${label('写入角色卡内置正则')}</summary>
        <p class="help" data-regex-scope-help>${label(regexScopeHelp)}</p>
        ${UI.field(label('目标角色卡'),`<select data-regex-card><option value="">${label('选择目标角色卡')}</option></select>`)}
        <button type="button" class="btn" style="max-width:100%;white-space:normal;overflow-wrap:anywhere" data-regex-embed-go>${label('写入角色卡内置正则')}</button></details>
      <details class="rx-tool" data-regex-revise><summary>${label('让 AI 帮我改这条正则')}</summary>
        ${UI.field(label('用一句话描述要改什么'),'<textarea rows="3" data-regex-revise-brief data-no-translate></textarea>')}
        ${UI.field(label('可选的期望输出'),'<textarea rows="2" data-regex-revise-expected data-no-translate></textarea>')}
        <div class="row"><button type="button" class="btn" data-regex-revise-go>${label('请求 AI 修改')}</button>
        <button type="button" class="btn btn-small" data-regex-revise-stop hidden>${label('停止')}</button></div>
        <p class="model-progress" data-regex-revise-status role="status"></p>
        <div data-regex-revise-preview hidden><span class="field-label">${label('原文示例')}</span>
          <pre class="snippet" data-regex-revise-sample data-no-translate></pre><div class="rx-compare">${comparisons}</div></div>
        <button type="button" class="btn btn-primary" data-regex-revise-apply disabled hidden>${label('采用修改')}</button></details>
    </div><aside class="paper stack" id="rx-side"><p class="eyebrow">表达式</p><div id="rx-read"></div><p class="eyebrow">试一句</p>
      ${hint('贴一行字。下面给出匹配、捕获组和替换结果，不写入库。')}<textarea id="lab" rows="6" data-no-translate data-nolen>${UI.esc(UI.state.lab || '')}</textarea>
      <div class="row"><button type="button" class="btn" id="run-rx">试跑</button><button type="button" class="btn" id="stop-rx" hidden>停止试跑</button>
      <button type="button" class="btn btn-small" data-regex-fill-example>${label('一键填入示例')}</button></div>
      <pre id="lab-out" class="snippet" data-no-translate role="status"></pre>
      <details class="rx-tool" open><summary>${label('命中高亮预览')}</summary><pre data-regex-highlight data-no-translate class="regex-highlight"></pre></details>
      <details class="rx-tool" data-regex-chain><summary>${label('多条正则串联试跑')}</summary>
        <p class="help">${label('选择要串联的正则')}</p><div data-regex-chain-list></div>
        <div class="row"><button type="button" class="btn btn-small" data-regex-chain-all>${label('全选已启用正则')}</button>
          <button type="button" class="btn btn-primary" data-regex-chain-run>${label('运行串联试跑')}</button>
          <button type="button" class="btn btn-small" data-regex-chain-stop hidden>${label('停止试跑')}</button></div>
        <ol data-regex-chain-steps></ol><span class="field-label">${label('串联结果')}</span><pre data-regex-chain-out data-no-translate class="snippet" role="status"></pre></details>
    </aside></div>`;
    for (const input of body.querySelectorAll('[data-field=scriptName],[data-field=findRegex],[data-field=replaceString],[data-trim-index]')) input.dataset.noTranslate='';
    body.querySelectorAll('[data-trim-index]').forEach(node => { node.oninput = () => { script.trimStrings[Number(node.dataset.trimIndex)] = node.value; UI.markDirty('regexScripts',script.id); }; });
    const runner = root.TARegexRunner.createRunner();
    const sampleInput = body.querySelector('#lab'), stop = body.querySelector('#stop-rx');
    const out = body.querySelector('#lab-out');
    const workshop=root.TARegexWorkshop;
    const findInput=body.querySelector('[data-field=findRegex]');
    const flagBoxes=[...body.querySelectorAll('[data-rx-flag]')];
    function syncFlagBoxes() {
      const parsed=F.splitRegexInput(findInput.value);
      for (const box of flagBoxes) {
        box.checked=(parsed.flags ?? '').includes(box.dataset.rxFlag);box.disabled=!!parsed.error;
      }
    }
    for (const box of flagBoxes) box.onchange=()=>{
      findInput.value=workshop.updateFlag(findInput.value,box.dataset.rxFlag,box.checked);
      findInput.dispatchEvent(new Event('input',{bubbles:true}));
    };
    findInput.addEventListener('input',syncFlagBoxes);
    syncFlagBoxes();
    const modeHost=document.createElement('div');
    out.before(modeHost);
    const rendered=root.TAAuthoringPreview.mountOutput(modeHost,out,'纯文本');
    let generation = 0, timer;
    function paintRegex(trial, sample) {
      rendered.set(sample && trial.ok ? trial.replaced : null);
      const highlight=body.querySelector('[data-regex-highlight]'), parts=document.createDocumentFragment();
      let cursor=0,index=0;
      if (sample && trial.ok) {
        for (const [start,length] of trial.ranges ?? trial.matches.map(hit=>[hit.index,hit.text.length])) {
          parts.append(document.createTextNode(sample.slice(cursor,start)));
          const mark=document.createElement('mark');
          mark.dataset.matchNumber=String(++index);mark.textContent=sample.slice(start,start+length);
          parts.append(mark);cursor=start+length;
        }
        parts.append(document.createTextNode(sample.slice(cursor)));
      }
      highlight.replaceChildren(parts);
      const read = body.querySelector('#rx-read');
      const error = body.querySelector('#rx-error');
      if (!String(script.findRegex || '').trim()) {
        error.textContent = '';
        UI.fillLesson(read, ['写下查找式后，这里按书写顺序讲每一截：字面、转义、字符类、锚点、量词、或者、分组和标志。']);
      } else {
        error.textContent = trial.ok ? '' : UI.t(trial.error);
        const steps = [...(trial.steps || [])];
        if (!trial.ok) steps.push(UI.t(trial.error));
        else if (!trial.groups.length) steps.push(UI.t('这则表达式没有捕获组。括号如果写成 (?: )，只分组，不记成绩。'));
        else steps.push(UI.t('rx.groups', { count: trial.groups.length, list: trial.groups.map((group) => group.name ? UI.t('rx.groupNamed', { n: group.index, name: group.name }) : UI.t('rx.group', { n: group.index })).join('、') }));
        UI.fillLesson(read, steps);
      }
      if (!sample) {
        out.textContent = UI.t('输入样例以预览匹配和替换。');
        return;
      }
      if (!trial.ok) {
        out.textContent = UI.t(trial.error);
        return;
      }
      if (!trial.matches.length) {
        out.textContent = UI.t('没有匹配。')+'\n'+trial.replaced;
        return;
      }
      const lines = [];
      trial.matches.forEach((match, index) => {
        lines.push(UI.t('匹配')+' '+(index+1)+' · '+UI.t('位置')+' '+(match.index+1)+' · '+match.text);
        match.groups.forEach((group) => {
          const who = group.name ? UI.t('rx.groupNamed',{n:group.index,name:group.name}) : UI.t('rx.group',{n:group.index});
          lines.push(who+' · '+group.value);
        });
      });
      if (trial.moreMatches) lines.push(UI.t('仅列出前八处匹配。'));
      else if (trial.unmatched.length) lines.push(UI.t('未匹配文本')+'\n'+trial.unmatched.join(' · '));
      lines.push(UI.t('替换结果')+'\n'+trial.replaced);
      out.textContent = lines.join('\n');
    }
    function stopTrial() {
      generation++;
      rendered.set(null);
      body.querySelector('[data-regex-highlight]').replaceChildren();
      clearTimeout(timer);
      runner.cancel();
      stop.hidden = true;
    }
    function schedule(immediate = false) {
      stopTrial();
      const current = generation, sample = sampleInput.value;
      const run = async () => {
        if (!body.isConnected) return;
        stop.hidden = false;
        out.textContent = UI.t('正在试跑正则…');
        try {
          const replacement = F.workshopReplacement(script.replaceString,script.trimStrings);
          const [trial] = await runner.run(script.findRegex,[sample],replacement,{includeRanges:true});
          if (generation === current && body.isConnected) paintRegex(trial,sample);
        } catch (error) {
          if (generation === current && body.isConnected) out.textContent = UI.t(error.message);
        } finally {
          if (generation === current) stop.hidden = true;
        }
      };
      if (immediate) run(); else timer = setTimeout(run,140);
    }
    UI.bindFields(body, script, (key) => {
      if (key === 'minDepth' || key === 'maxDepth') script[key] = script[key] === '' ? null : Number(script[key]);
      if (key === 'findRegex' || key === 'replaceString') schedule();
      if (key === 'disabled' || key==='scriptName') refreshChain();
    },['regexScripts',script.id]);
    body.querySelectorAll('#places input').forEach((box) => {
      box.onchange = () => {
        script.placement = [...body.querySelectorAll('#places input:checked')].map((item) => Number(item.value));
        UI.markDirty('regexScripts',script.id);
      };
    });
    sampleInput.oninput = () => { UI.state.lab = sampleInput.value; schedule(); };
    body.querySelector('#run-rx').onclick = () => schedule(true);
    stop.onclick = () => { stopTrial(); out.textContent = UI.t('正则试跑已取消。'); };
    body.querySelector('[data-regex-fill-example]').onclick=()=>{
      sampleInput.value=workshop.exampleForScript(script,UI.t);UI.state.lab=sampleInput.value;schedule(true);
    };
    const refreshChain=mountRegexChain(body.querySelector('[data-regex-chain]'),sampleInput);
    mountRegexEmbedding(body.querySelector('[data-regex-embed]'),script);
    mountRegexRevision(body.querySelector('[data-regex-revise]'),script,sampleInput);
    root.TAHistoryPanel.mount(body.querySelector('[data-regex-revise]'),'regexScripts',script);
    schedule(true);
  }

  function quick(stage) {
    const lib = UI.state.lib;
    const sets = lib.quickReplySets.filter((set) => UI.matchQuery(set.name + set.replies.map((reply) => reply.label).join(' ')));
    const set = UI.selected(sets, UI.state.sel.qr);
    if (set) UI.state.sel.qr = set.id;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="new-qr">手动新建回复集</button>
      <button type="button" class="btn" id="import-qr">导入 JSON</button>
      <button type="button" class="btn btn-primary" id="export-qr" ${set ? '' : 'disabled'}>导出这套</button>
      <button type="button" class="btn btn-danger" id="del-qr" ${set ? '' : 'disabled'}>删除</button>
      <span class="help authoring-export-help" data-export-guide>${UI.esc(UI.t(root.TACreationAssist.guide('quick').destination))}</span>
    </div>${UI.picker(sets, set && set.id, (item) => `${item.replies.length} 条`)}<div id="qr-body"></div>`;
    mountTavernSync(stage,'quick',set,lib.quickReplySets);
    mountPageAssist(stage, 'quick');
    root.TACreationAssist.selectedReply(stage,set);
    UI.bindPicker(stage, (id) => { UI.state.sel.qr = id; UI.renderStage(); });
    stage.querySelector('#new-qr').onclick = () => {
      const created = { id: Store.uid('qrset'), name: UI.t('新的快捷回复'), replies: [] };
      lib.quickReplySets.unshift(created);
      UI.state.sel.qr = created.id;
      UI.markDirty();
      UI.go('quick');stage.querySelector('#qr-body [data-field=name]')?.focus();
    };
    const importReplies = stage.querySelector('#import-qr');
    importReplies.onclick = async () => {
      try {
        const file = await UI.pickFile('.json,application/json');
        if (!file) return;
        const imported = F.qrFromImport(await parseJsonFile(file));
        imported.id = Store.uid('qrset');
        imported.replies.forEach((reply) => { reply.id = Store.uid('qr'); });
        await commitCurrentLibrary(candidate => candidate.quickReplySets.unshift(imported));
        if (importReplies.isConnected) UI.state.sel.qr = imported.id;
        UI.renderStage();
      } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
    };
    if (!set) { stage.querySelector('#qr-body').appendChild(UI.empty('还没有快捷回复', '做一组可以复制进输入框的短句。', '', null)); return; }
    stage.querySelector('#export-qr').onclick = () => {
      const filename = `${UI.safeName(set.name)}.json`;
      const transaction=root.TASystemMessagePanel?.beginExport(null);
      UI.downloadJson(filename, F.qrToExport(set),{transaction});
      UI.toast(UI.t('已导出快捷回复集'),{kind:'success'});
      UI.showExport(filename, UI.t(root.TACreationAssist.guide('quick').destination),transaction);
    };
    stage.querySelector('#del-qr').onclick = () => deleteWork('quickReplySets',set);
    const body = stage.querySelector('#qr-body');
    body.innerHTML = `<div class="paper stack">${UI.field('套名', UI.text('name', set.name))}
      <div id="qr-list">${set.replies.map((reply) => `<div class="paper" data-id="${UI.esc(reply.id)}" style="padding:10px">
        <div class="row"><input data-k="label" value="${UI.esc(reply.label)}" placeholder="按钮文字"><input data-k="color" type="color" value="${UI.esc(reply.color || '#c6a15a')}"><button type="button" class="btn btn-small" data-copy>复制内容</button><button type="button" class="btn btn-small btn-danger" data-del>删除</button></div>
        <textarea data-k="message" rows="3">${UI.esc(reply.message)}</textarea>
      </div>`).join('')}</div>
      <button type="button" class="btn" id="add-qr">添加一条</button><div id="qr-lesson" data-no-translate></div></div>`;
    UI.bindFields(body, set, null,['quickReplySets',set.id]);
    UI.mountLengths(body);
    const paintQrLesson = () => {
      const exported = F.qrToExport(set);
      const steps = [UI.t('qr.lead', { name: exported.name, color: exported.color || UI.t('空') })];
      if (!exported.qrList.length) steps.push(UI.t('这一套还没有句子。添加后，每一条变成 qrList 里的一项。'));
      exported.qrList.forEach((item, index) => {
        const message = String(item.message || '').replace(/\s+/g, ' ').trim();
        steps.push(UI.t('qr.item', { n: index + 1, label: item.label || UI.t('空'), text: message ? message.slice(0, 40) : UI.t('空'), color: item.atelierColor || UI.t('空') }));
      });
      UI.fillLesson(body.querySelector('#qr-lesson'), steps);
    };
    paintQrLesson();
    body.querySelectorAll('[data-id]').forEach((row) => {
      const reply = Store.byId(set.replies,row.dataset.id);
      row.querySelectorAll('[data-k]').forEach((node) => {
        node.addEventListener('input', () => { reply[node.dataset.k] = node.value; UI.markDirty('quickReplySets',set.id); paintQrLesson(); });
      });
      row.querySelector('[data-copy]').onclick = () => UI.copyText(reply.message || '');
      row.querySelector('[data-del]').onclick = () => { set.replies = set.replies.filter((item) => item.id !== reply.id); UI.markDirty('quickReplySets',set.id); UI.renderStage(); };
    });
    body.querySelector('#add-qr').onclick = () => {
      set.replies.push({ id: Store.uid('qr'), label: UI.t('新回复'), message: '', color: '#c6a15a', title: '' });
      UI.markDirty('quickReplySets',set.id);
      UI.renderStage();
      stage.querySelector('#qr-list > :last-child [data-k=label]')?.focus();
    };
  }
