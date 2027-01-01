import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';

function setup(){
  const children=[];
  const document={createElement:()=>({dataset:{},append(...items){children.push(...items);}})};
  const app=vm.createContext({document,structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Date});
  for(const name of ['chat-presets','formats','store','entry-impact','library-actions','integrity-panel'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app);
  const {TAStore:S,TALibraryActions:actions,TAIntegrityPanel:panel}=app;
  const data=S.emptyLibrary(),doc=S.demoLibrary().chatPresets[0];
  doc.id=0;doc.meta.linkedWorks={characterIds:['0','00'],worldBookIds:[0],personaIds:['0']};
  data.chatPresets=[doc];
  data.characters=[{id:0,name:'Rain'},{id:'00',name:'Fog'},{id:'1',name:'Wind'}];
  data.worldBooks=[{id:'0',name:'Harbor',entries:[]}];
  data.personas=[{id:0,profile:'writer',avatarKey:'reader',name:'Reader'}];
  const binding={enabled:true,presetId:'0',scopeId:0,blockMode:'selected',blockIds:[0,'00'],includePresetTasks:true};
  data.settings.authoringBasePreset={version:1,default:binding,byProfile:{
    writer:{...binding,enabled:false,presetId:0,blockMode:'all_enabled'},other:{...binding,presetId:'00'},
  }};
  return {lib:S.verify(data),app,S,actions,panel,children};
}
const plain=value=>JSON.parse(JSON.stringify(value));
const equals=(a,b)=>assert.deepEqual(plain(a),plain(b));

test('preset deletion detaches matching bindings only and restores their exact fields atomically',()=>{
  const {lib,S,actions:a}=setup(),plan=a.plan(lib,'chatPresets','0');
  equals(plan.refs.map(r=>r.type),['authoringBaseDefault','authoringBaseProfile']);
  const {library,receipt,trash}=a.remove(lib,plan);
  assert.equal(S.verify(library).chatPresets.length,0);
  const base=library.settings.authoringBasePreset;
  const reset={enabled:false,presetId:null,scopeId:null,blockIds:[]};
  equals(base.default,{...lib.settings.authoringBasePreset.default,...reset});
  equals(base.byProfile.writer,{...lib.settings.authoringBasePreset.byProfile.writer,...reset});
  equals(base.byProfile.other,lib.settings.authoringBasePreset.byProfile.other);
  assert.equal(receipt.at(-1).attachments,undefined);
  equals(trash.related.filter(r=>r.type==='linkedWork').map(r=>r.location[1]),['Rain','Fog','Harbor','Reader']);
  assert.equal(a.previewTrash(library,trash).canRestore,true);
  equals(a.undo(library,receipt),lib);
  equals(S.verify(a.restoreTrash(library,trash)),lib);
  base.byProfile.writer.presetId='00';
  assert.equal(a.previewTrash(library,trash).canRestore,false);
  assert.throws(()=>a.restoreTrash(library,trash),/trash.changedLink/);
  assert.equal(library.chatPresets.length,0);
  lib.settings.authoringBasePreset.default.blockIds.push('changed');
  assert.throws(()=>a.remove(lib,plan),/资料库已变化/);
});

test('reverse links handle zero, empty keys and replacement without duplicate IDs',()=>{
  for(const [bucket,key] of [['characters','characterIds'],['worldBooks','worldBookIds'],['personas','personaIds']]){
    const {lib,S,actions:a}=setup();
    const plan=a.plan(lib,bucket,'0'),{library,trash}=a.remove(lib,plan,'unlink');
    const linked=S.verify(library).chatPresets[0].meta.linkedWorks;
    if(bucket==='characters')equals(linked[key],['00']);
    else assert.ok(!Object.hasOwn(linked,key));
    equals(a.restoreTrash(library,trash),lib);
    if(bucket==='characters')for(const [id,expected] of [['00',['00']],[1,['00','1']]]){
      const result=a.remove(lib,plan,'replace',id);
      equals(S.verify(result.library).chatPresets[0].meta.linkedWorks.characterIds,expected);
      equals(a.undo(result.library,result.receipt),lib);
    }
    lib.chatPresets[0].meta.linkedWorks={[key]:[0]};
    const last=a.remove(lib,a.plan(lib,bucket,0));
    assert.ok(!Object.hasOwn(last.library.chatPresets[0].meta,'linkedWorks'));
    equals(a.restoreTrash(last.library,last.trash),lib);
  }
});

test('a deleted linked work does not block restoring a preset or change its receipt',()=>{
  const {lib,S,actions:a}=setup(),removed=a.remove(lib,a.plan(lib,'chatPresets',0));
  const {library}=a.remove(removed.library,a.plan(removed.library,'characters','0'));
  const before=structuredClone(removed.trash);
  assert.ok(a.previewTrash(library,removed.trash).canRestore);
  const restored=S.verify(a.restoreTrash(library,removed.trash));
  equals(restored.chatPresets[0].meta.linkedWorks,{characterIds:['00'],worldBookIds:[0],personaIds:['0']});
  equals(removed.trash,before);
});

test('trash excerpts ignore private blocks, separators and markers including numeric identifiers',()=>{
  const {lib,panel}=setup(),doc=lib.chatPresets[0];
  doc.prompts=[{identifier:0,content:'private'},{identifier:'charDescription',content:'marker'},
    {identifier:'divider',name:'---',content:''},{identifier:'00',content:'public'}];
  doc.meta.noSendIdentifiers=['0'];
  const excerpt=()=>panel.trashExcerpt('chatPresets',doc);
  assert.equal(excerpt().textContent,'public');
  assert.ok(Object.hasOwn(excerpt().dataset,'noTranslate'));
  doc.meta.noSendIdentifiers.push('00');assert.equal(excerpt(),null);
  doc.meta.templateSummary='template';assert.equal(excerpt().textContent,'template');
});

test('confirmation, baseline checks and 15-second undo use the committed trash transaction',async()=>{
  const {lib,S,app,panel,children}=setup(),events=[],toasts=[];
  let binding={file:'local.json'},answer='no',fail=false,trash;
  app.TALibraryDB={database:()=>true,identity:()=>1,readChatPresetSync:async()=>binding,
    async clearChatPresetSync(id){assert.equal(id,0);events.push('clear');binding=null;}};
  S.getTrash=async id=>trash?.summary.id===id?trash:null;
  const ui=app.TAUI={state:{lib},t:key=>key,toast:(msg,options)=>toasts.push({msg,...options}),renderStage(){},
    async ask(){if(answer==='stale'){binding={file:'other.json'};return 'yes';}return answer;},
    async commitLibrary(next,_,clear,draft,options){
      if(fail)throw Error('failed');
      events.push(options.trash.add?'add':'restore');
      if(options.trash.remove)assert.equal(options.trash.remove,trash.summary.id);
      trash=options.trash.add;ui.state.lib=S.verify(next);
    }};
  const del=()=>panel.remove('chatPresets',lib.chatPresets[0]);
  await del();
  assert.ok(children.some(n=>n.textContent==='local.json'));
  assert.ok(children.some(n=>n.textContent?.includes('Rain')));
  answer='stale';await del();assert.match(toasts.at(-1).msg,/资料库已变化/);
  answer='yes';fail=true;await del();assert.equal(toasts.at(-1).msg,'failed');
  assert.deepEqual(events,[]);
  fail=false;await del();
  assert.deepEqual(events,['add','clear']);assert.equal(ui.state.lib.chatPresets.length,0);
  const undo=toasts.at(-1);assert.equal(undo.duration,15000);
  await undo.action.onClick();assert.deepEqual(events,['add','clear','restore']);
  equals(ui.state.lib,lib);assert.equal(binding,null);
  await undo.action.onClick();assert.equal(toasts.at(-1).msg,'trash.gone');
});
