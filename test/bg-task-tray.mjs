import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture(){
  const toasts=[],opened=[],state={route:'home',lib:{}};
  const context=vm.createContext({crypto:webcrypto,AbortController,clearTimeout,setTimeout,
    TAUI:{state,t:(key,vars)=>key+' '+(vars?.name ?? ''),go:id=>{state.route=id;opened.push(id);},
      toast:(text,options)=>toasts.push({text,...options})}});
  vm.runInContext(read('js/authoring-preview.js'),context);
  return {context,toasts,opened,state,tray:context.TABgTaskTray};
}

test('navigation minimizes once, background completion restores its route and never cancels',()=>{
  const {tray,opened,toasts}=fixture();
  const handle=tray.register({id:0,label:'Draft',route:'studio',onHide:()=>opened.push('hide'),onOpen:()=>opened.push('open')});
  assert.throws(()=>tray.register({id:'0'}));
  assert.ok(tray.running());
  tray.hideForNavigation();tray.hideForNavigation();
  handle.update('4 / 5');
  assert.equal(handle.signal.aborted,false);
  assert.deepEqual(opened,['hide']);
  handle.finish();handle.fail();
  assert.equal(tray.running(),false);
  assert.equal(toasts.length,1);
  assert.equal(toasts[0].kind,'success');
  assert.equal(toasts[0].id,'bg-task-0');
  toasts[0].action.onClick();
  assert.deepEqual(opened,['hide','studio','open']);
  assert.equal(handle.signal.aborted,false);
  handle.dismiss();
  assert.equal(handle.verifyTarget().ok,false);
});

test('error, external abort, stale completion and reused IDs stay isolated across concurrent tasks',()=>{
  const {tray,toasts}=fixture();
  let cancelled=0,restores=0;
  const controller=new AbortController();
  const failed=tray.register({id:'err',onOpen:()=>restores++});
  const old=tray.register({id:'retry',controller,onCancel:()=>cancelled++});
  tray.hideForNavigation();failed.fail('offline');
  assert.equal(toasts[0].kind,'error');
  toasts[0].action.onClick();
  assert.equal(restores,1);
  assert.ok(tray.running());
  controller.abort();old.cancel();
  assert.equal(cancelled,1);
  const next=tray.register({id:'retry',onCancel:()=>cancelled++});
  next.minimize();
  old.finish();old.cancel();old.restore();
  assert.equal(next.signal.aborted,false);
  assert.ok(tray.running());
  next.cancel();
  assert.ok(next.signal.aborted);
  assert.equal(toasts.length,1);
  assert.equal(cancelled,2);
  const other=tray.register({onHide(){throw Error('unmounted');}});
  const pending=tray.register({onCancel:()=>cancelled++});
  tray.clear();
  assert.ok(other.signal.aborted && pending.signal.aborted);
  assert.equal(cancelled,3);
  assert.equal(tray.running(),false);
  assert.equal(tray.verifyTarget('err').ok,false);
});

test('write-back requires a live library identity and an unchanged target, including after completion',()=>{
  const {tray,state,context}=fixture();
  let owner='one',guard=true;
  const ref=tray.register({id:'early'});
  state.lib={};
  assert.equal(ref.verifyTarget().ok,false);
  context.TALibraryDB={identity:()=>owner};
  const job=tray.register({id:'write',guard:()=>guard});
  job.finish();state.lib={};
  assert.equal(tray.verifyTarget('write').ok,true);
  guard=false;
  assert.equal(job.verifyTarget().ok,false);
  guard={ok:false,reason:'deleted'};
  assert.deepEqual(plain(job.verifyTarget()),guard);
  guard=true;owner='two';
  assert.equal(job.verifyTarget().ok,false);
  const failed=tray.register({guard:()=>{throw Error('disposed');}});
  assert.equal(failed.verifyTarget().ok,false);
});

test('shell blocks work-state transfers and replacement before touching storage',async()=>{
  const {context,tray}=fixture();
  const app={inert:false};
  Object.assign(context,{document:{getElementById:id=>id==='app'?app:null},
    TALibraryDB:{database:()=>true},TAStore:{save:()=>assert.fail('save while pending')},addEventListener(){}});
  vm.runInContext(read('js/ui.js'),context);
  const task=tray.register({id:'saving'});
  for(const options of [{transfer:{mode:'merge'}},{resetWorldEditors:true}]){
    await assert.rejects(context.TAUI.commitLibrary({},[],false,null,options),/请先结束正在运行/);
    assert.equal(app.inert,false);
  }
  assert.ok(tray.running());
  assert.match(read('src/shell/settings.js'),/beforeunload[\s\S]*?TABgTaskTray\?\.running\(\)/);
  task.cancel();
  assert.ok(!tray.running());
});

test('tray labels and template variables match across all six languages',()=>{
  let count=0;
  vm.runInNewContext(read('src/authoring/bg-task-tray-phrases.js'),{TAI18n:{add(phrases,templates){
    const slots=s=>s.match(/\{\w+\}/g)?.sort() || [];
    for(const row of Object.values({...phrases,...templates})){
      count++;
      for(const lang of ['zh','en','ja','ru','ko','th']){
        assert.ok(row[lang]?.trim());assert.deepEqual(slots(row[lang]),slots(row.zh));
      }
    }
  }}});
  assert.ok(count>=10);
});

test('only a user closing a finished capsule needs confirmation, even across repeated clicks and recycled IDs',async()=>{
  const {context,tray}=fixture();
  const nodes=new Map();
  function node(){
    const children=[];
    return {children,dataset:{},style:{setProperty(){},removeProperty(){}},classList:{add(){},remove(){}},
      setAttribute(){},get childElementCount(){return children.length;},
      get firstChild(){return children[0];},get lastChild(){return children.at(-1);},
      append(...items){for(const item of items){item.parent=this;children.push(item);if(item.id)nodes.set(item.id,item);}},
      remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);nodes.delete(this.id);}};
  }
  context.document={body:node(),getElementById:id=>nodes.get(id),createElement:node};
  const close=()=>nodes.get('qv-bg-task-tray').firstChild.lastChild.onclick();
  let asked=0,dismissed=0,resolve;
  const register=()=>{
    const handle=tray.register({id:'proposal',confirmDismiss:()=>{asked++;return new Promise(done=>{resolve=done;});},
      onDismiss:()=>{dismissed++;}});
    handle.minimize();return handle;
  };
  const ready=register();ready.finish();
  assert.equal(tray.running(),false);
  const first=close();await close();assert.equal(asked,1);
  resolve(false);await first;assert.ok(ready.verifyTarget().ok);assert.equal(dismissed,0);
  const second=close();resolve(true);await second;
  assert.equal(dismissed,1);assert.ok(!ready.verifyTarget().ok);
  const running=register();assert.ok(tray.running());await close();assert.ok(running.signal.aborted);
  const replaced=register();replaced.finish();
  const pending=close();replaced.dismiss();
  const other=register();other.finish();resolve(true);await pending;
  assert.ok(other.verifyTarget().ok);other.release();
  const last=register();last.finish();tray.clear();
  assert.equal(asked,3);assert.equal(dismissed,3);assert.equal(tray.running(),false);
  assert.match(read('src/shell/settings.js'),/beforeunload[\s\S]*?TABgTaskTray\?\.running\(\)[\s\S]*?TAChatPresetAIPanel\?\.hasPendingProposal\?\.\(\)/);
});
