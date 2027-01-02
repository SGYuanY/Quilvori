import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {unzipSync} from 'fflate';
import storyFiles from '../electron/story-files.js';
import {uiRuns} from '../scripts/test-ui.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('\r\n','\n');
const languages=['zh','en','ja','ru','ko','th'];
test('the delivery checklist selects each registered UI phase exactly once',()=>{
  const turn=[['story-turn-records','story-turn-ui.cjs']];
  assert.deepEqual(uiRuns(['story-turn']),turn);
  assert.deepEqual(uiRuns(['story-turn-records','story-turn']),turn);
  assert.deepEqual(uiRuns(['v1165-p11-delivery','story-turn']),[
    ['v1165-p11-delivery','../scripts/ui/v1165-p11-delivery-ui.cjs'],...turn,
  ]);
});

test('the installer and downloadable Companion ZIP ship identical allowlisted files at the legacy path',async()=>{
  const manifest=JSON.parse(read('extensions/quilvori-story/manifest.json'));
  assert.equal(manifest.display_name,'Quilvori Companion');
  const env=vm.createContext({Blob,atob});
  vm.runInContext(read('js/story-kit.js'),env);
  let archive;
  env.TAStoryKit.download({t:key=>key,showExport(){},downloadBlob(name,blob){
    assert.equal(name,'Quilvori-ST-story.zip');
    archive=blob;
  }});
  const files=unzipSync(new Uint8Array(await archive.arrayBuffer())),entries=storyFiles.flatten();
  assert.deepEqual(Object.keys(files).sort(),entries.map(([dest])=>dest).sort());
  for(const [dest,source] of entries){
    assert.match(dest,/^quilvori-story\/[^/]+$/);
    assert.deepEqual(Buffer.from(files[dest]),Buffer.from(read(source)),dest);
  }
  assert.deepEqual(JSON.parse(new TextDecoder().decode(files['quilvori-story/manifest.json'])),manifest);
  const strings=new TextDecoder().decode(files['quilvori-story/strings.js']);
  const titles=[...strings.matchAll(/'companionModules': '([^']+)'/g)].map(m=>m[1]);
  assert.deepEqual(titles.sort(),['叙翎集官方酒馆伴侣（Quilvori Companion）','Quilvori Companion',
    'Quilvori 公式酒場コンパニオン','Официальный компаньон Quilvori','Quilvori 공식 선술집 컴패니언',
    'Quilvori Companion อย่างเป็นทางการ'].sort());
});

class Element {
  constructor(tag){this.tag=tag;this.dataset={};this.children=[];}
  setAttribute(key,value){this[key]=value;}
  insertBefore(node,before){
    node.parentNode=this;
    this.children.splice(before?this.children.indexOf(before):this.children.length,0,node);
  }
  append(...items){for(const item of items)this.insertBefore(item);}
  appendChild(item){this.append(item);}
  replaceChildren(...items){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...items);}
  remove(){const parent=this.parentNode;parent.children.splice(parent.children.indexOf(this),1);this.parentNode=null;}
  click(){return this.onclick?.();}
  find(key){
    if(Object.hasOwn(this.dataset,key))return this;
    for(const child of this.children){const found=child.find(key);if(found)return found;}
  }
}
function fixture({storage=new Map(),desktop,legacy=false}={}){
  const host=new Element('div'),toasts=[],reports=[],events=[];
  let serial=0;
  const env=vm.createContext({
    document:{body:new Element('body'),documentElement:{style:{setProperty(){}},dataset:{}},querySelectorAll:()=>[],
      createElement:tag=>new Element(tag),getElementById:id=>id==='export-slip'?host:null,dispatchEvent:event=>events.push(event)},
    CustomEvent:class {constructor(type,{detail}){this.type=type;this.detail=detail;}},
    Blob,URL:{createObjectURL:()=>'blob:'+(++serial),revokeObjectURL(){}},setTimeout(){},addEventListener(){},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    nijanDesktop:desktop,TASystemMessagePanel:{exported:(...args)=>reports.push(args)},
  });
  const script=file=>vm.runInContext(read(file),env,{filename:file});
  script('js/i18n.js');
  script('js/ui.js');
  const previous=new Set(Object.keys(env.TAI18n.catalog().phrases));
  if(!legacy){
    script('src/authoring/export-slip-phrases.js');
    script('src/authoring/export-slip.js');
  }
  env.TAUI.toast=message=>toasts.push(message);
  return {env,host,ui:env.TAUI,toasts,reports,events,previous,storage};
}
const cases=[
  ['characters','sample.png','character',2],['characters','sample.json','character',2],
  ['lore','book.json','world',2],['regex','rule.json','regex',2],['prompts','preset.json','preset',3],
  ['characters','sample.quilvori-st.json','pack',3],['lore','Quilvori-ST-story.zip','companion',2],
];
test('web receipts translate six distinct guides without changing the filename, summary or transaction',()=>{
  const {env,ui,host,reports,previous}=fixture();
  const {phrases}=env.TAI18n.catalog();
  const added=Object.keys(phrases).filter(key=>!previous.has(key));
  assert.ok(added.length>=19);
  for(const key of added)for(const lang of languages){
    const value=phrases[key][lang];
    assert.ok(value?.trim(),key+' '+lang);
    assert.deepEqual(value.match(/\{\w+\}/g)??[],key.match(/\{\w+\}/g)??[]);
    if(lang!=='zh')assert.notEqual(value,key);
  }
  const transaction={},summary='Original <text> & 书架';
  for(const lang of languages){
    env.TAI18n.save({lang});
    const distinct=new Set();
    for(const [route,file,kind,count] of cases){
      ui.state.route=route;
      ui.showExport(file,summary,transaction);
      const [slip]=host.children,[name,description]=slip.children;
      assert.deepEqual([slip.className,slip.role,name.tag,name.textContent,description.tag,description.textContent],
        ['export-slip','status','b',file,'span',summary]);
      assert.equal(name.dataset.noTranslate,'');assert.equal(description.dataset.noTranslate,'');
      assert.deepEqual(reports.at(-1),[file,summary,true,transaction]);
      const steps=host.find('exportSteps');
      assert.equal(steps.tag,'ol');assert.equal(steps.dataset.exportSteps,kind);assert.equal(steps.children.length,count);
      for(const item of steps.children)assert.ok(added.some(key=>phrases[key][lang]===item.textContent),item.textContent);
      distinct.add(steps.children[0].textContent);
      assert.equal(host.find('exportReveal'),undefined);
      host.find('close').click();assert.equal(host.children.length,0);
    }
    assert.equal(distinct.size,6);
  }
  ui.state.route='backup';ui.showExport('backup.json','summary');
  assert.equal(host.find('exportSteps'),undefined);
  ui.showExport('custom.json','summary',undefined,{kind:'preset'});
  assert.equal(host.find('exportSteps').dataset.exportSteps,'preset');
});

test('hideExportGuide requires a boolean, persists on nijan-ui and can expand once or restore the default',()=>{
  const storage=new Map([['nijan-ui',JSON.stringify({lang:'ko',hideExportGuide:'true',keep:7})]]);
  const a=fixture({storage});
  const show=({ui})=>ui.showExport('test.json','summary',undefined,{kind:'world'});
  show(a);assert.ok(a.host.find('exportSteps'));
  a.host.find('exportQuiet').click();
  assert.equal(a.host.find('exportSteps'),undefined);
  const b=fixture({storage});
  assert.equal(b.env.TAI18n.prefs.hideExportGuide,true);
  show(b);b.host.find('exportShowGuide').click();assert.ok(b.host.find('exportSteps'));
  show(b);assert.equal(b.host.find('exportSteps'),undefined);
  b.host.find('exportShowGuide').click();b.host.find('exportRestoreGuide').click();
  const c=fixture({storage});show(c);assert.ok(c.host.find('exportSteps'));
  assert.equal(c.env.TAI18n.prefs.hideExportGuide,false);assert.equal(c.env.TAI18n.prefs.keep,7);
  assert.deepEqual([...storage.keys()],['nijan-ui']);
});

test('only the latest matching blob can add a reveal button, with a localized failure and no stale callbacks',async()=>{
  const listeners=new Map(),cancelled=[],opened=[];
  const {ui,host,toasts,events}=fixture({desktop:{
    onExportReveal(url,fn){listeners.set(url,fn);return ()=>cancelled.push(url);},
    async revealExport(token){opened.push(token);return {ok:token==='valid'};},
    waitForBundleDownload:async()=> 'cancelled',
  }});
  const file='same.json';
  function save(){
    let downloadUrl;
    assert.equal(ui.downloadJson(file,{}, {onUrl:url=>{downloadUrl=url;}}),undefined);
    ui.showExport(file,'receipt',undefined,{downloadUrl,kind:'preset'});
    return listeners.get(downloadUrl);
  }
  const old=save(),recent=save();
  assert.deepEqual(cancelled,['blob:1']);
  old('stale');assert.equal(host.find('exportReveal'),undefined);
  recent('expired');const failed=host.find('exportReveal');
  await failed.click();assert.equal(failed.disabled,true);
  assert.deepEqual(toasts,[ui.t('无法定位文件，文件可能已移动或链接已过期。')]);
  ui.downloadJson(file,{});listeners.get('blob:3')('valid');
  ui.showExport(file,'receipt',undefined,{downloadUrl:'blob:2'});
  assert.equal(host.find('exportReveal'),undefined);
  ui.showExport(file,'receipt',undefined,{downloadUrl:'blob:3'});
  ui.showExport(file,'late older result',undefined,{downloadUrl:'blob:2'});
  assert.equal(host.children[0].children[1].textContent,'receipt');
  await host.find('exportReveal').click();assert.equal(host.find('exportReveal').disabled,false);
  assert.deepEqual(opened,['expired','valid']);
  const pending=save();host.find('close').click();pending('after-dismissal');
  assert.equal(host.children.length,0);
  await assert.rejects(ui.downloadJson(file,{},{waitForSave:true}),{code:'download-cancelled'});
  assert.equal(events.length,4);assert.equal(host.find('exportReveal'),undefined);
});
test('an expression report can refresh only its own card JSON receipt, before or after the token',async()=>{
  for(const early of [false,true]){
    const listeners=new Map(),opened=[];
    const {ui,host}=fixture({desktop:{
      onExportReveal(url,callback){listeners.set(url,callback);return ()=>{};},
      async revealExport(token){opened.push(token);return {ok:true};},
    }});
    const file='same.json',transaction={};
    const report=(downloadUrl,summary)=>ui.showExport(file,summary,transaction,{kind:'character',downloadUrl});
    ui.downloadJson(file,{});
    report('blob:1','Card');
    if(early)listeners.get('blob:1')('first');
    report('blob:1','Card and stickers');
    if(!early)listeners.get('blob:1')('first');
    assert.equal(host.children[0].children[1].textContent,'Card and stickers');
    assert.equal(host.find('exportSteps').dataset.exportSteps,'character');
    await host.find('exportReveal').click();
    ui.downloadJson(file,{});
    report('blob:2','New card');
    report('blob:1','Older sticker result');
    assert.equal(host.find('exportReveal'),undefined);
    assert.equal(host.children[0].children[1].textContent,'New card');
    listeners.get('blob:2')('second');await host.find('exportReveal').click();
    assert.deepEqual(opened,['first','second']);
  }
});

test('a standalone shell keeps escaped legacy receipts and the translated system message',()=>{
  const {env,ui,host,reports}=fixture({legacy:true});
  const close={};host.querySelector=selector=>{assert.equal(selector,'[data-close]');return close;};
  env.TAI18n.save({lang:'en'});
  ui.showExport('<unsafe>.json','知道了');
  assert.match(host.innerHTML,/&lt;unsafe&gt;\.json/);
  assert.ok(host.innerHTML.includes('<span data-no-translate>'+ui.t('知道了')+'</span>'));
  assert.deepEqual(reports,[['<unsafe>.json',ui.t('知道了'),true,undefined]]);
  close.onclick();assert.equal(host.innerHTML,'');
});
