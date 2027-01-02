import assert from 'node:assert/strict';
import test from 'node:test';
import {withWorkbench} from './preset-unsaved-guard.mjs';

test('alternate greetings preserve text, order, locks and focus',async t=>{
  await withWorkbench('characters',async run=>{
    const long='\n{{user}}\r\n'+'風'.repeat(230);
    await run(async long=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'灯塔',first_mes:'',alternate_greetings:['短句',long,'末尾']},
        {...TACharacterEditor.create(),id:'00',name:'另一位'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.openAddress('characters.html?field=alternate_greetings&index=0#0');
      window.current=()=>TAStore.byId(TAUI.state.lib.characters,'0');
      window.row=i=>q('[data-greet="'+i+'"]').closest('.greeting-card');
      window.undo=()=>click('[data-toast-id=promote-greeting]:not(.toast-leaving) .toast-action');
    },long);
    await t.test('all start open, collapse only long entries, toggle one, retain state and exact bytes on move',async()=>{
      assert.deepEqual(await run(()=>{
        const rows=()=>[0,1,2].map(i=>!!row(i).querySelector('textarea').offsetWidth);
        const initial=rows();
        const boundary=[row(0).querySelector('[data-move-greet=up]').disabled,row(2).querySelector('[data-move-greet=down]').disabled];
        click('[data-toggle-all-greets]');
        const collapsed=rows(),summary=row(1).querySelector('.greeting-summary');
        const details=[summary.querySelector('[data-no-translate]').textContent.startsWith('{{user}} 風'),
          summary.querySelector('small').textContent,row(1).querySelector('.len').offsetWidth];
        row(1).querySelector('[data-move-greet=up]').click();
        const moved=[rows(),row(0).contains(document.activeElement),document.activeElement.dataset.moveGreet];
        row(0).querySelector('[data-move-greet=down]').click();
        const back=[rows(),row(1).contains(document.activeElement),document.activeElement.dataset.moveGreet];
        click('[data-toggle-greet="2"]');const one=rows();
        click('[data-toggle-all-greets]');
        return [initial,boundary,collapsed,details,moved,back,one,rows(),current().alternate_greetings,!!current().updatedAt];
      }),[[true,true,true],[true,true],[true,false,true],[true,long.length+' 字',0],
        [[false,true,true],true,'down'],[[true,false,true],true,'down'],[true,false,false],
        [true,true,true],['短句',long,'末尾'],true]);
    });
    await t.test('promotion swaps with an empty first message, updates preview and meter, and undoes losslessly',async()=>{
      assert.deepEqual(await run(()=>{
        const first=q('textarea[data-field=first_mes]'),meter=first.nextElementSibling;
        const empty=meter.textContent;
        click('[data-promote-greet="1"]');
        const after=[current().first_mes,current().alternate_greetings[1],first.value,q('#prev-mes').textContent,
          meter.textContent!==empty,q('[data-greet="1"]').value];
        undo();
        return [after,current().first_mes,current().alternate_greetings[1],meter.textContent===empty];
      }),[[long,'',long.replaceAll('\r\n','\n'),long,true,''],'',long,true]);
    });
    await t.test('a redraw of the same card preserves a leading newline and still permits undo',async()=>{
      assert.deepEqual(await run(()=>{
        click('[data-promote-greet="1"]');TAUI.renderStage();
        const text=q('textarea[data-field=first_mes]').value;
        undo();
        return [text,current().first_mes,q('textarea[data-field=first_mes]').value,current().alternate_greetings[1]];
      }),[long.replaceAll('\r\n','\n'),'','',long]);
    });
    await t.test('either read-only lock denies the action even if the button is re-enabled',async()=>{
      for(const field of ['first_mes','alternate_greetings']){
        assert.deepEqual(await run(field=>{
          const card=current();card.lockedFields=[field];TAUI.renderStage();
          const promote=q('[data-promote-greet="0"]'),disabled=promote.disabled;
          promote.disabled=false;promote.click();
          const result=[disabled,card.first_mes,card.alternate_greetings[0],q('#toasts').textContent.includes('只读锁')];
          card.lockedFields=[];TAUI.renderStage();return result;
        },field),[true,'','短句',true],field);
      }
    });
    await t.test('later edits, a new lock or selecting a different card invalidate undo',async()=>{
      assert.deepEqual(await run(()=>{
        click('[data-promote-greet="0"]');edit('[data-greet="0"]','手写');undo();
        const afterEdit=[current().first_mes,current().alternate_greetings[0]];
        click('[data-promote-greet="0"]');edit('[data-field=first_mes]','新主开场');undo();
        const afterMain=[current().first_mes,current().alternate_greetings[0]];
        click('[data-promote-greet="0"]');current().lockedFields=['first_mes'];undo();
        const locked=current().first_mes;current().lockedFields=[];
        click('[data-promote-greet="0"]');TAUI.openAddress('characters.html#00');undo();
        return [afterEdit,afterMain,locked,current().first_mes,TAUI.state.sel.character,
          q('#toasts').textContent.includes('未覆盖新内容')];
      }),[['短句','手写'],['新主开场','短句'],'短句','新主开场','00',true]);
    });
    await t.test('new action labels and templates are complete in all six locales',async()=>{
      const keys=["设为主开场白","已与主开场白互换。","开场白或当前角色已变化，未覆盖新内容。","折叠全部长开场","折叠全部","展开全部","editor.greetingLength","chatPreset.unsaved","草稿只在当前窗口保留。离开前要保存所有预设修改吗？","保存并离开","保留草稿并离开","放弃修改并离开","留在当前页","无法读取该文件。","无法解析 JSON。","松开以预览导入的预设","批量导入预设","待导入","独立脚本","只读查看脚本","同时去除内嵌脚本（纯净提取原生规则）","确认导入","chatPreset.batchSummary","chatPreset.embeddedCount","chatPreset.importedCount","预设规则块","标识"];
      assert.deepEqual(await run(keys=>{
        const {templates,phrases}=TAI18n.catalog(),bad=[];
        for(const key of keys){
          const row=templates[key] || phrases[key],zh=templates[key]?.zh || key;
          const tokens=s=>(s.match(/\{\w+\}/g) || []).sort().join();
          for(const lang of ['zh','en','ja','ru','ko','th']){
            const value=lang==='zh'?zh:row?.[lang];
            if(!value?.trim() || tokens(value)!==tokens(zh) || (lang!=='zh' && value===zh))bad.push([key,lang]);
          }
        }
        return bad;
      },keys),[]);
    });
  });
});
