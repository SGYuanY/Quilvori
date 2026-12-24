'use strict';
// Work against the mounted editors, the regex worker and a disposable IndexedDB.
// Only the operating system's file picker is replaced with in-memory files.
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('v1140-wave3',async({win,open,run,wait,click,input,download})=>{
  const api=win.webContents.debugger,remote=[];
  const languages=['zh','en','ja','ru','ko','th'];
  win.webContents.session.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(?:https?|wss?|ftp):/i.test(url);
    if(outside)remote.push(new URL(url).hostname);
    done({cancel:outside});
  });
  const ready=q=>wait(q=>{
    const el=document.querySelector(q);
    return !!el?.getClientRects().length && !el.matches(':disabled') && !el.closest('[inert]');
  },'visible and enabled '+q,q);
  const press=async q=>{await ready(q);await click(q);};
  const choose=(q,value)=>run((q,value)=>{
    const el=document.querySelector(q);
    if(!el || el.matches(':disabled'))throw Error('Missing selector '+q);
    el.value=value;
    if(el.value!==value)throw Error('Missing '+value+' in '+q);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,value);
  const language=lang=>run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
  const fits=async(label,selectors)=>{
    for(const width of [390,1440]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const errors=await run(async selectors=>{
        await document.fonts.ready;
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const issues=[];
        for(const el of document.querySelectorAll('html,#stage,'+selectors)){
          if(el.clientWidth && el.scrollWidth>el.clientWidth+1)
            issues.push([el.id||el.className||el.tagName,el.clientWidth,el.scrollWidth]);
        }
        return issues;
      },selectors);
      assert.deepEqual(errors,[],label+' at '+width+'px '+JSON.stringify(errors));
    }
  };
  const rows=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.authoringPresets);
  const count=n=>wait(n=>!document.querySelector('#app').inert && TAUI.state.save==='saved' &&
    TAUI.state.lib.authoringPresets.length===n,'saved preset count '+n,n);
  const toast=fragment=>wait(text=>Array.from(document.querySelectorAll('#toasts .toast-message'))
    .some(el=>el.textContent.includes(text)),'toast '+fragment,fragment);
  const warning=fragment=>wait(text=>document.querySelector('[data-preset-status].preset-warning:not([hidden])')
    ?.textContent.includes(text),'preset warning '+fragment,fragment);
  const dialog='dialog.authoring-presets[open]';
  const closeDialog=async()=>{
    await press(dialog+' [data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'closed preset library');
  };
  const upload=async(name,data)=>{
    await ready('[data-preset-import]');
    const accept=await run((name,body)=>{
      const picker=TAUI.pickFile;
      let accept;
      TAUI.pickFile=async types=>{
        TAUI.pickFile=picker;accept=types;
        const type=name.endsWith('.json')?'application/json':name.endsWith('.txt')?'text/plain':'text/markdown';
        return new File([body],name,{type});
      };
      document.querySelector('[data-preset-import]').click();
      return accept;
    },name,typeof data==='string'?data:JSON.stringify(data));
    assert.deepEqual(accept.split(',').sort(),['.json','.md','.txt','application/json','text/markdown','text/plain']);
  };
  // Exercise the retained data controller directly, without restoring a UI entry.
  const saveSection=field=>run(async key=>{await TASections.render(document.getElementById('stage')).savePresets(key);},field);
  const openLibrary=()=>run(()=>{TAAuthoringPresetsPanel.open();});
  const noPresetActions=async()=>assert.equal(await run(()=>!!document.querySelector(
    '[data-save-section-preset],[data-save-all-section-presets],[data-open-section-presets]')),false);
  const picker='[data-preset-import-confirm]';
  const promptFile={prompts:[
    {identifier:'main',name:'设置',content:'保留 <b>雾港</b> 和 {{char}}。\r\n  第二行。'},
    {identifier:'charDescription',marker:true,name:'占位'},
    {identifier:'note',name:'留空',content:' \n'},
    {identifier:'scene',name:'航道',content:'雾散后启航。'},
    {identifier:'delay',name:'延后',content:'等到日出。'},
  ]};
  const formFit='dialog[open],.preset-body,.preset-head,.preset-grid,.preset-actions,.preset-warning,dialog[open] .btn';
  const editSwitch='#rx-body [data-field=runOnEdit]';
  const getLabels=qs=>run(qs=>qs.map(q=>document.querySelector(q).textContent.trim()),qs);
  const variants=new Map();
  function remember(keys,labels){
    labels.forEach((text,i)=>{
      assert.ok(text,keys[i]);
      if(!variants.has(keys[i]))variants.set(keys[i],new Set());
      variants.get(keys[i]).add(text);
    });
  }

  await open('sections');
  api.attach('1.3');
  try{
    await run(async()=>{
      TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true});TAI18n.apply();
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'林微'}];
      lib.worldBooks=[{id:'0',name:'雾港',entries:[]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.renderStage();
    });
    const catalog=await run(langs=>{
      const {phrases,templates}=TAI18n.catalog(),errors=[];
      const tokens=s=>(s.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)||[]).sort().join('|');
      for(const [group,rows] of Object.entries({phrases,templates})){
        for(const [key,row] of Object.entries(rows)){
          const base=group==='phrases'?key:row.zh;
          for(const lang of langs){
            const text=lang==='zh'?base:row[lang];
            if(!text?.trim() || tokens(text)!==tokens(base))errors.push([key,lang]);
          }
        }
      }
      return {errors,phrases:Object.keys(phrases).length,templates:Object.keys(templates).length};
    },languages);
    assert.deepEqual(catalog.errors,[]);
    console.log('Six locales and placeholders:',catalog.phrases,'phrases,',catalog.templates,'templates.');

    // Save a live edit before autosave. A subsequent section edit must use
    // the new library and leave the first snapshot available in the panel.
    await noPresetActions();
    await saveSection();await toast('请先启用');assert.deepEqual(await rows(),[]);
    await press('[data-sec=style]');
    await press('[data-section-group=style] .section-custom > summary');
    assert.ok(await run(()=>['[data-live=style]','[data-custom=style]','[data-word]'].every(q=>
      document.querySelector(q).hasAttribute('data-no-translate'))));
    const original='只写雾港的见闻。';
    await input('[data-custom=style]',original);
    await saveSection('style');await count(1);
    const [first]=await rows();
    assert.deepEqual([first.content,first.targetKind,first.targetField,first.category],
      [original,'character_field','system_prompt','style_guide']);
    await input('[data-live=style]','  '+original+'\n');
    await saveSection('style');await toast('已有相同内容');
    assert.deepEqual(await rows(),[first]);
    await press('[data-sec=safe]');await input('[data-word]','暂停');
    await press('[data-sec=bond]');await input('[data-live=bond]',original);
    await saveSection();await count(3);await toast('已保存 2 条（跳过 1 条已有内容）');
    const sections=await rows(),safe=sections.find(p=>p.category==='world_axiom');
    assert.deepEqual(sections.at(-1),first);
    assert.deepEqual([safe.targetKind,safe.entryMeta.constant,safe.entryMeta.order,safe.entryMeta.keys],
      ['world_entry',true,1,['暂停']]);
    assert.ok(safe.content.includes('暂停'));
    assert.ok(sections.some(p=>p.content===original && p.targetKind==='world_entry' && p.entryMeta.order===20));
    await saveSection();await toast('都已在预设库中');
    await input('[data-live=style]','改写后的文风。');
    assert.ok(await run(()=>TAUI.flush()));
    await open('sections');
    assert.equal(await run(()=>document.querySelector('[data-live=style]').value),'改写后的文风。');
    assert.deepEqual(await rows(),sections);
    await openLibrary();await ready('[data-preset-new]');
    assert.equal(await run(()=>document.querySelectorAll('[data-preset-edit]').length),3);
    console.log('UAT-1 single and batch saves, duplicate notices, independent sections and persisted originals passed.');

    // An error keeps the draft editable and the committed library unchanged.
    await press('[data-preset-new]');
    const save='[data-preset-save]';
    await press(save);await warning('预设名称');
    await input('[data-preset-name]','航线');await press(save);await warning('预设正文');
    await input('[data-preset-content]','林微在雾港等船。');
    await input('[data-preset-source-names]','林微\n林微');await press(save);await warning('重复');
    await input('[data-preset-source-names]','林微');
    await choose('[data-preset-kind]','world_entry');
    await press('.preset-body details > summary');await choose('[data-preset-position]','outlet');
    await press(save);await warning('出口');
    assert.equal(await run(()=>document.querySelector('[data-preset-content]').value),'林微在雾港等船。');
    await fits('invalid form',formFit);await press('[data-preset-back]');
    await upload('语法.json','{"prompts": [');await warning('JSON 语法');
    await upload('空白.json',{prompts:[{marker:true},{content:' '}]});await warning('没有可导入');
    await upload('其他.json',{version:1});await warning('格式不受支持');
    await upload('无效.json','{"prompts":[{"content":"雾港","extensions":{"constructor":{}}}]}');
    await warning('不安全');
    assert.deepEqual(await rows(),sections);
    console.log('UAT-2 name, body, alias, outlet, syntax, empty and unsupported file diagnostics passed.');

    const selection=()=>run(()=>Array.from(document.querySelectorAll('[data-preset-import-row]'),el=>el.checked));
    const startPrompts=async()=>{
      await upload('雾港.json',promptFile);await ready(picker);
      assert.deepEqual(await selection(),[true,true,true]);
      await press('.preset-body article details > summary');
      await ready('[data-preset-import-preview="0"]');
      const preview=await run(()=>{
        const title=document.querySelector('[data-preset-import-row="0"]').closest('label').querySelector('[data-no-translate]');
        const content=document.querySelector('[data-preset-import-preview="0"]');
        TAI18n.localize(document.querySelector('.preset-body'));
        return [title.textContent,content.textContent,content.hasAttribute('data-no-translate'),content.childElementCount];
      });
      assert.deepEqual(preview,['设置',promptFile.prompts[0].content,true,0]);
    };
    await startPrompts();
    await press('[data-preset-import-none]');assert.deepEqual(await selection(),[false,false,false]);
    assert.ok(await run(()=>document.querySelector('[data-preset-import-confirm]').disabled));
    await press('[data-preset-import-all]');assert.deepEqual(await selection(),[true,true,true]);
    await press('[data-preset-import-row="2"]');
    await choose('[data-preset-import-category]','persona_pattern');
    await choose('[data-preset-import-kind]','world_entry');
    await choose('[data-preset-import-kind]','character_field');
    await choose('[data-preset-field]','personality');
    assert.deepEqual(await selection(),[true,true,false]);
    assert.deepEqual(await rows(),sections);
    await press(picker);await count(5);
    const imported=await rows();
    assert.deepEqual(imported.slice(0,2).map(p=>[p.name,p.content,p.category,p.targetKind,p.targetField]),
      [0,3].map(i=>[promptFile.prompts[i].name,promptFile.prompts[i].content,'persona_pattern','character_field','personality']));
    assert.deepEqual(imported.slice(2),sections);
    await press('[data-preset-undo]');await count(3);assert.deepEqual(await rows(),sections);
    const blocks=Array.from({length:27},(_,id)=>({id,name:'灯塔 '+id,content:'航标 '+id}));
    await upload('灯塔.json',{blocks});
    await press('[data-preset-import-none]');await press('[data-preset-import-more]');
    assert.deepEqual(await selection(),Array(blocks.length).fill(false));
    await press('[data-preset-import-row="26"]');await press(picker);await count(4);
    const [only]=await rows();
    assert.deepEqual([only.name,only.content,only.category,only.targetField],['灯塔 26','航标 26','style_guide','system_prompt']);
    await press('[data-preset-undo]');await count(3);assert.deepEqual(await rows(),sections);
    console.log('UAT-2 prompt selection, literal preview, bulk destination changes and single-step undo passed.');

    const entry={uid:0,comment:'航标',content:'苏岚点亮航标。',key:['雾港'],keysecondary:['日出'],constant:false,selective:true,
      selectiveLogic:2,caseSensitive:false,matchWholeWords:true,disable:false,position:7,depth:0,order:0,outletName:'harbor'};
    await upload('航海.json',{entries:{0:entry,1:{uid:1,comment:'码头',content:'静候。'},2:{uid:2,content:''}}});
    await ready(picker);
    assert.deepEqual(await selection(),[true,true]);
    assert.equal(await run(()=>document.querySelector('[data-preset-import-kind]').value),'world_entry');
    await press('[data-preset-import-row="1"]');await press(picker);await count(4);
    const [world]=await rows();
    assert.deepEqual([world.targetKind,world.name,world.content],['world_entry',entry.comment,entry.content]);
    const expected={constant:false,keys:['雾港'],secondaryKeys:['日出'],selective:true,selectiveLogic:2,
      caseSensitive:false,matchWholeWords:true,position:'outlet',depth:0,order:0,outletName:'harbor'};
    for(const [key,value] of Object.entries(expected))assert.deepEqual(world.entryMeta[key],value,key);
    await press('[data-preset-apply]');await choose('[data-preset-book]','0');
    await press('[data-preset-preview]');await press('[data-preset-commit]');await ready('[data-preset-undo]');
    const native=await run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary();
      return Object.values(TAFormats.bookToWorldInfo(TAStore.byId(library.worldBooks,0)).entries)[0];
    });
    for(const key of ['key','keysecondary','selective','constant','selectiveLogic','caseSensitive','matchWholeWords',
      'outletName','position','depth','order','content'])assert.deepEqual(native[key],entry[key],key);
    await press('[data-preset-undo]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===0,'world entry undo');
    const beforeRepair=await rows();
    await upload('出口.json',{entries:[entry,{...entry,uid:1,comment:'外港',outletName:''}]});
    const repair='[data-preset-import-outlet]';
    await ready(repair);await press(picker);await warning('缺少出口名');
    assert.deepEqual(await rows(),beforeRepair);
    assert.ok(await run(q=>document.activeElement===document.querySelector(q) &&
      document.activeElement.hasAttribute('data-no-translate'),repair));
    await press('[data-preset-import-row="1"]');
    assert.ok(await run(q=>!document.querySelector(q).getClientRects().length,repair));
    await press('[data-preset-import-row="1"]');await ready(repair);
    await input(repair,'outer');await press(picker);await count(beforeRepair.length+2);
    assert.deepEqual((await rows()).slice(0,2).map(row=>row.entryMeta.outletName),['harbor','outer']);
    await press('[data-preset-undo]');await count(beforeRepair.length);assert.deepEqual(await rows(),beforeRepair);
    console.log('UAT-2 world selection, trigger flags, numeric zero, native export and rollback passed.');

    for(const [file,body] of [['雾港.手记.txt','  逐字保留。\r\n第二行。\r\n'],['设置.md','# 航线\n\n{{char}} 与 <b>雾港</b>。\n']]){
      const prior=await rows(),name=file.slice(0,file.lastIndexOf('.'));
      await upload(file,body);await ready(save);
      assert.deepEqual(await run(()=>['name','content'].map(k=>{
        const field=document.querySelector('[data-preset-'+k+']');
        return [field.value,field.hasAttribute('data-no-translate')];
      })),[[name,true],[body.replaceAll('\r\n','\n'),true]]);
      assert.deepEqual(await rows(),prior);
      await press(save);await count(prior.length+1);
      const [saved]=await rows();
      assert.deepEqual([saved.name,saved.content],[name,body]);
    }
    await closeDialog();
    console.log('UAT-2 TXT and Markdown prefill waited for confirmation and preserved exact text.');

    // Check the translated controls in context, with an authored name that
    // is also a translatable UI phrase. Preview and cancel must be read-only.
    const beforeLocales=await rows();
    for(const lang of languages){
      await language(lang);await ready('[data-live=style]');await noPresetActions();
      remember(['single','all','open'],await run(()=>['savePreset','saveAllPresets','openPresets'].map(key=>TAUI.t('sections.'+key))));
      await fits('sections '+lang,'.section-workshop,.section-group,.section-outputs');
      await openLibrary();await startPrompts();
      remember(['import','none','select'],await getLabels([picker,'[data-preset-import-none]','[data-preset-import-all]']));
      await fits('picker '+lang,formFit+',.preset-body article,.preset-body label,[data-preset-import-preview]');
      await closeDialog();
    }
    assert.deepEqual(await rows(),beforeLocales);

    // Save from the actual status builder, then feed the exported script to
    // the workshop worker. The two matches must consume exactly their blocks.
    await language('zh');await open('regex');
    await press('[data-sb-launch]');await press('[data-sb-preset=rpg]');
    await input('[data-sb-title]','雾港航海志');
    const [block,pattern,replacement]=await getLabels(['greetingBlock','findRegex','replaceString'].map(k=>'[data-sb-source='+k+']'));
    const fence='```';
    const loose=block.replaceAll(': ',' \t：\t').replaceAll('\n','  \n\n\t');
    const fenced=fence+'xml\n'+loose+'\n'+fence;
    const sample='出港前。\n'+block+'\n航行中。\n'+fenced+'\n到达。';
    await press('[data-sb-save]');await press('[data-sb-open]');await ready(editSwitch);
    const exported=JSON.parse((await download('#export-current-rx')).bytes.toString('utf8'));
    assert.deepEqual([exported.scriptName,exported.findRegex,exported.replaceString,exported.runOnEdit,
      exported.markdownOnly,exported.promptOnly],['雾港航海志',pattern,replacement,true,true,false]);
    await input('#lab',sample);await press('#run-rx');
    await wait(()=>document.querySelectorAll('[data-regex-highlight] mark').length===2,'two status worker matches');
    const rendered=block.replace(new RegExp(pattern.slice(1,-2),'g'),replacement);
    assert.ok(rendered.includes('<progress value="82" max="100"'));
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-regex-highlight] mark')].map(el=>el.textContent)),[block,fenced]);
    assert.ok(await run(expected=>document.querySelector('#lab-out').textContent.endsWith(expected),
      '出港前。\n'+rendered+'\n航行中。\n'+rendered+'\n到达。'));
    console.log('UAT-3 native JSON and worker matched plain and fenced status blocks without consuming surrounding prose.');

    await press('#new-rx');await ready(editSwitch);
    const checked=()=>run(q=>document.querySelector(q).checked,editSwitch);
    assert.equal(await checked(),true);
    await input('#rx-body [data-field=scriptName]','雾港灯塔');
    await input('#rx-body [data-field=findRegex]','/灯塔/g');
    for(const value of [false,true]){
      await press(editSwitch);assert.ok(await run(()=>TAUI.flush()));
      await open('regex');await ready(editSwitch);
      assert.equal(await checked(),value);
      const file=JSON.parse((await download('#export-current-rx')).bytes.toString('utf8'));
      assert.deepEqual([file.scriptName,file.runOnEdit],['雾港灯塔',value]);
    }
    for(const lang of languages){
      await language(lang);await press('[data-regex-embed] > summary');
      const help='[data-regex-embed] [data-regex-scope-help]';
      await ready(help);
      const labels=await getLabels(['#rx-body label:has([data-field=runOnEdit])',help]);
      remember(['edit','scope'],labels);
      if(lang==='zh'){
        assert.match(labels[0],/编辑消息时也运行/);
        assert.match(labels[1],/全局正则/);assert.match(labels[1],/局部正则/);
      }
      assert.equal(await checked(),true);
      await fits('regex '+lang,'#rx-body,#rx-body .work,[data-regex-embed],[data-regex-embed-go],'+help);
    }
    for(const [field,values] of variants)assert.equal(values.size,languages.length,field+' localized in all six languages');
    assert.deepEqual(remote,[]);
    console.log('UAT-3 new scripts, both edit settings, reload and export passed. All three views fit 390/1440px in six languages.');
  }catch(error){
    if(!win.isDestroyed())console.error(await run(()=>({
      lang:document.documentElement.lang,route:TAUI.state.route,width:innerWidth,save:TAUI.state.save,
      count:TAUI.state.lib.authoringPresets.length,preset:document.querySelector('[data-preset-status]')?.textContent,
      title:document.querySelector('#preset-title')?.textContent,toast:document.querySelector('#toasts')?.innerText.slice(-240),
      regex:document.querySelector('#lab-out')?.textContent.slice(0,160),
    })).catch(()=>null));
    throw error;
  }finally{
    if(api.isAttached())api.detach();
  }
});
