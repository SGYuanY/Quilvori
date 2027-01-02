import assert from 'node:assert/strict';
import test from 'node:test';
import {withWorkbench} from './preset-unsaved-guard.mjs';

test('native preset links coexist with legacy prompts and locate the exact editor',async t=>{
  await withWorkbench('prompts',async run=>{
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.chatPresets=[0,'00'].map(id=>TAChatPresets.importNativePreset({
        prompts:[{identifier:0,name:'🌊海风',content:'🌙灯塔',role:'user'},
          {identifier:'00',name:'分支',content:'🌊停靠码头',role:'assistant'},
          {identifier:'chatHistory',marker:true,name:'MemoryMarker'},
          {identifier:'a/b?#',content:'UntitledFixture\r\n🌙\r\n跨行命中'}],
        prompt_order:[{character_id:0,order:[{identifier:0,enabled:true},{identifier:'00',enabled:false}]}],
      },{id,name:'🌊雾港'+id}).preset);
      lib.promptPresets=[{id:0,name:'LegacyName',blocks:[{id:'00',name:'LegacyBlock',content:'LegacyBody',kind:'system',role:'system',enabled:true}]}];
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Keeper',alternate_greetings:['🌊港湾守夜\r\n黎明']}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.renderStage();
      window.hits=query=>[...TASearch.matches(TAUI.state.lib,query)];
      window.visit=target=>{
        TAUI.openAddress(TASearch.href(target));
        const node=document.activeElement,field=node.dataset.cpField ?? node.closest('.dark-select')?.querySelector('select')?.dataset.cpField;
        return [q('[data-cp-field=library]')?.value,q('[data-cp-block][aria-pressed=true]')?.dataset.cpBlock,
          field ?? node.dataset.cpBlock,node.selectionStart ?? null,node.selectionEnd ?? null];
      };
    });
    await t.test('stable ID lookup, parent labels, literal matches and independent native and legacy query parameters',async()=>{
      assert.deepEqual(await run(()=>{
        const title=hits('雾港')[0],block=hits('停靠')[0],legacy=hits('LegacyBody')[0],unnamed=hits('UntitledFixture')[0];
        return [title.target.kind,block.target.kind,block.target.id,block.target.parentId,block.parentTitle,unnamed.title,
          hits('0').some(hit=>hit.target.field==='identifier' && hit.target.id===0),
          ...[title,block,legacy,hits('LegacyName')[0]].map(hit=>TASearch.href(hit.target))];
      }),['chatPreset','chatBlock','00',0,'🌊雾港0','a/b?#',true,
        'prompts.html?tab=native&field=name&from=2&to=4#0','prompts.html?tab=native&field=content&prompt=00&from=2&to=4#0',
        'prompts.html?field=content&block=00&from=0&to=10#0','prompts.html?field=name&from=0&to=10#0']);
      assert.ok(await run(()=>['雾港','海风','停靠','LegacyBody','LegacyName','UntitledFixture'].every(term=>
        hits(term).every(({target})=>{
          const href=TASearch.href(target),url=new URL(href,location.href);
          return TASearch.href(TASearch.address('prompts',url))===href && TASearch.hasAddress('prompts',url);
        }))));
    });
    await t.test('UTF-16 selection and native marker fallback clear conflicting filters without editing the preset',async()=>{
      assert.deepEqual(await run(()=>{
        const name=visit(hits('雾港')[1].target);
        edit('[data-cp-field=block-search]','never match');click('[data-cp-field=only-enabled]');
        const body=visit(hits('停靠')[0].target);
        const filters=[q('[data-cp-field=block-search]').value,q('[data-cp-field=only-enabled]').checked,
          !!q('[data-cp-block="00"]').getClientRects().length];
        const block=visit(hits('海风')[1].target);
        const role=visit(hits('assistant')[0].target);
        const identifier=visit({kind:'chatBlock',id:'0',parentId:'00',field:'identifier'});
        const marker=visit(hits('MemoryMarker')[0].target);
        const missing=TASearch.hasAddress('prompts',new URL('prompts.html?tab=native&prompt=lost#0',location.href));
        return [name,body,filters,block,role,identifier,marker,missing,TAChatPresetPanel.unsaved()];
      }),[['00','0','name',2,4],['0','00','content',2,4],['',false,true],['00','0','block-name',2,4],
        ['0','00','role',null,null],['00','0','0',null,null],['0','chatHistory','chatHistory',null,null],false,false]);
    });
    await t.test('Windows line endings retain source offsets and highlight the matching textarea range',async()=>{
      assert.deepEqual(await run(()=>{
        const {target}=hits('跨行命中')[0],source=TAUI.state.lib.chatPresets[0].prompts.at(-1).content;
        visit(target);
        const node=document.activeElement;
        return [source.slice(target.from,target.to),node.value.slice(node.selectionStart,node.selectionEnd)];
      }),['跨行命中','跨行命中']);
    });
    await t.test('a collapsed alternate greeting reopens before range selection',async()=>{
      assert.deepEqual(await run(()=>{
        const target=hits('港湾')[0].target;
        TAUI.openAddress(TASearch.href(target));click('[data-toggle-greet="0"]');
        const closed=q('[data-toggle-greet]').getAttribute('aria-expanded');
        TASearch.restoreAddress('characters',new URL(TASearch.href(target),location.href));
        TASearch.focus(q('#stage'),'characters');
        const area=document.activeElement;
        return [closed,q('[data-toggle-greet]').getAttribute('aria-expanded'),area.dataset.greet,
          area.selectionStart,area.selectionEnd,area.value.slice(area.selectionStart,area.selectionEnd)];
      }),['false','true','0',2,4,'港湾']);
      assert.deepEqual(await run(()=>{
        TAUI.openAddress(TASearch.href(hits('黎明')[0].target));
        const area=document.activeElement;
        return [area.selectionStart,area.selectionEnd,area.value.slice(area.selectionStart,area.selectionEnd)];
      }),[7,9,'黎明']);
    });
  });
});
