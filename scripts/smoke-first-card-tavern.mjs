// Native round trip. Only the archived ST distribution, its installed modules
// and a fresh disposable data root participate. No companion is installed.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {browserDownloads} from './smoke-browser-downloads.mjs';
import {client,debugPort,until} from './smoke-chromium.mjs';
import {startTestTavern} from './smoke-test-tavern.mjs';
import '../js/png.js';

const checkout=(process.argv[2]==='--st-source'?process.argv[3]:process.argv[2]) || process.env.QUILVORI_ST_TEST_CHECKOUT;
if(!checkout)throw Error('Pass --st-source followed by a SillyTavern checkout with installed npm modules.');
const chrome=process.env.CHROME_BIN || (process.platform==='win32'
  ? path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe')
  : process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
const workshop=new URL('../index.html',import.meta.url).href;
const prefix='quilvori-first-card-',scratch=await mkdtemp(path.join(os.tmpdir(),prefix));

async function provider(){
  const requests=[];
  const http=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture-model'}]}));
    if(req.url!=='/v1/chat/completions' || req.method!=='POST')return res.writeHead(404).end();
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const index=requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.end(JSON.stringify({id:String(index),object:'chat.completion',choices:[
      {index:0,message:{role:'assistant',content:'Native fixture reply '+index},finish_reason:'stop'},
    ]}));
  });
  http.listen(0,'127.0.0.1');await once(http,'listening');
  return {requests,url:'http://127.0.0.1:'+http.address().port+'/v1',
    close(){http.closeAllConnections();return new Promise(resolve=>http.close(resolve));}};
}

async function launch(url,profile){
  const port=await debugPort(),downloads=path.join(scratch,'downloads');
  await mkdir(downloads,{recursive:true});
  const proc=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
    '--user-data-dir='+path.join(scratch,profile),'--remote-debugging-port='+port,url],
  {cwd:scratch,stdio:'ignore',windowsHide:true});
  let error,tab;
  const exited=new Promise(resolve=>{
    proc.once('error',e=>{error=e;resolve();});proc.once('exit',resolve);
  });
  async function close(){
    if(tab){await tab.send('Browser.close').catch(()=>{});tab.socket.close();}
    await Promise.race([exited,delay(3000,undefined,{ref:false})]);
    if(proc.exitCode===null && proc.signalCode===null && !error){proc.kill();await exited;}
  }
  try{
    const target=await until(async()=>{
      if(error)throw error;
      if(proc.exitCode!==null)throw Error('Chrome exited with code '+proc.exitCode);
      const list=await fetch('http://127.0.0.1:'+port+'/json/list').catch(()=>null);
      return list?.ok && (await list.json()).find(t=>t.type==='page' && t.url===url);
    },'isolated Chrome');
    const transfers=browserDownloads(downloads);
    tab=await client(target.webSocketDebuggerUrl,transfers);
    await tab.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:downloads,eventsEnabled:true});
    return {tab,transfers,close};
  }catch(err){await close();throw err;}
}

async function exportCards({tab,transfers}){
  const ready=q=>until(()=>tab.evaluate(q=>!!document.querySelector(q+':not(:disabled)'),q),q);
  async function click(q){
    await ready(q);
    await tab.evaluate(q=>document.querySelector(q).click(),q);
  }
  const action=name=>click('[data-first-action="'+name+'"]');
  await ready('[data-first-start]');
  await tab.evaluate(()=>{
    TAI18n.save({lang:'zh',hideStarterGuide:true,motion:'off'});TAI18n.apply();TAUI.renderStage();
  });
  await click('[data-first-start] a[href*="first-card-sample"]');
  await action('background');
  await until(()=>tab.evaluate(()=>!document.querySelector('[data-first-passage="description"] button')),'locked draft');
  async function adopt(){
    await action('adopt');await ready('[data-first-action="png"]');
    const name=await tab.evaluate(async()=>{
      const row=await TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
      const {card}=TACreationSessions.currentWorks(row);
      if(!card.lockedFields?.includes('description'))throw Error('Missing test lock');
      return TAUI.safeName(card.name)+'.png';
    });
    await action('png');
    const bytes=await readFile(await transfers.nextPath(name));
    const doc=JSON.parse(TAPng.readChara(bytes));
    assert.doesNotMatch(JSON.stringify(doc),/"(?:lockedFields|locked)"\s*:/);
    const {name:character,first_mes,alternate_greetings,character_book:book}=doc.data;
    const openings=[first_mes,alternate_greetings[0]],entries=book.entries;
    assert.equal(entries.length,2);
    openings.forEach((text,i)=>assert.ok(text.includes(entries[i].keys[0]) && !text.includes(entries[1-i].keys[0])));
    const file=path.join(scratch,name);
    await writeFile(file,bytes,{flag:'wx'});
    await click('#modal-root [data-act="first-saved"]');
    await ready('[data-first-milestone="exported"][data-done="true"]');
    return {file,character,book:book.name,openings,entries};
  }
  const first=await adopt();
  assert.equal(first.book,'渡口与药铺');
  await action('copy');
  await click('[data-first-passage="alternate_greetings[0]"] [data-first-action="edit"]');
  const revision=first.openings[1]+' 门外传来三声轻叩。';
  await tab.evaluate(text=>{
    const input=document.querySelector('[data-first-field="manual"]');
    input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));
  },revision);
  await action('compare');await action('apply');
  await until(()=>tab.evaluate(text=>document.querySelector('[data-first-passage="alternate_greetings[0]"]')?.textContent.includes(text),revision),'independent revision');
  const copy=await adopt();
  assert.notEqual(copy.character,first.character);assert.notEqual(copy.book,first.book);
  assert.deepEqual(copy.openings,[first.openings[0],revision]);
  console.log('Quilvori exported two independent embedded PNGs without internal locks:',first.character,copy.character);
  return {first,copy};
}

async function prepare(server){
  const user=path.dirname(server.worlds),settings=path.join(user,'settings.json');
  for(const folder of [path.join(user,'extensions'),path.join(scratch,'test-tavern','public','scripts','extensions','third-party')]){
    const files=await readdir(folder).catch(e=>{if(e.code!=='ENOENT')throw e;return [];});
    assert.deepEqual(files.filter(f=>!f.startsWith('.')),[],'No third-party extensions');
  }
  const prefs=JSON.parse(await readFile(settings,'utf8'));
  prefs.firstRun=false;
  await writeFile(settings,JSON.stringify(prefs));
}
async function openTavern(server,profile){
  const browser=await launch(server.origin+'/',profile);
  try{
    await until(()=>browser.tab.evaluate(()=>{
      if(!window.jQuery?._data(document.querySelector('#world_editor_select'),'events')?.change?.length)return false;
      const c=window.SillyTavern?.getContext?.();
      return c?.eventSource?.autoFireLastArgs?.has(c.eventTypes.APP_READY);
    }),'native SillyTavern ready',75000);
    return browser;
  }catch(err){await browser.close();throw err;}
}

async function importCard(server,tab,card){
  // Exercise ST's actual character picker and its first-use lore confirmation.
  await tab.evaluate(()=>{SillyTavern.getContext().powerUserSettings.world_import_dialog=true;});
  const {root}=await tab.send('DOM.getDocument');
  const {nodeId}=await tab.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#character_import_file'});
  assert.ok(nodeId);
  await tab.send('DOM.setFileInputFiles',{nodeId,files:[card.file]});
  const selection=await until(()=>tab.evaluate(name=>{
    const c=SillyTavern.getContext(),index=c.characters.findIndex(ch=>ch.name===name);
    if(index>=0 && !document.querySelector('#character_import_file').files.length)return {index,avatar:c.characters[index].avatar};
  },card.character),'native PNG import');
  await tab.evaluate(async id=>{await SillyTavern.getContext().selectCharacterById(id);},selection.index);
  await until(()=>tab.evaluate(()=>{
    const popup=document.querySelector('dialog[open] .popup-button-ok');
    if(!popup || !/embedded World\/Lorebook/i.test(popup.closest('dialog').textContent))return false;
    popup.click();return true;
  }),'ST embedded lore confirmation');
  const avatar=selection.avatar;
  // The PNG already names the book. Await ST's asynchronous confirmation
  // handler and the actual world file as well as the character link.
  await until(()=>tab.evaluate(name=>!document.querySelector('dialog[open]') &&
    SillyTavern.getContext().getWorldInfoNames().includes(name),card.book),'native world import');
  await until(async()=> (await server.readCard(avatar)).data?.extensions?.world===card.book &&
    Object.keys((await server.read(card.book)).entries).length===2,'saved native world link');
  await inspect(server,card,avatar);
  console.log('Native PNG import and first-use lore confirmation linked',avatar,'to',card.book);
  return avatar;
}
async function inspect(server,card,avatar){
  const {data}=await server.readCard(avatar),world=await server.read(card.book);
  assert.equal(data.name,card.character);
  assert.equal(data.extensions.world,card.book);
  assert.deepEqual([data.first_mes,data.alternate_greetings[0]],card.openings);
  assert.equal(Object.keys(world.entries).length,2);
  for(const entry of card.entries)assert.ok(Object.values(world.entries)
    .some(row=>row.content===entry.content && row.key.includes(entry.keys[0]) && !row.disable));
}

async function chats(server,tab,model,card,avatar){
  await tab.evaluate(async url=>{
    const wi=await import('/scripts/world-info.js'),c=SillyTavern.getContext();
    wi.updateWorldInfoSettings({world_info_depth:4,world_info_min_activations:0,world_info_budget:100,world_info_budget_cap:2048},[]);
    await c.eventSource.emit(c.eventTypes.WORLDINFO_SETTINGS_UPDATED);
    if(wi.selected_world_info.length)throw Error('Global books must be empty');
    const app=await import('/script.js'),{oai_settings:settings}=await import('/scripts/openai.js');
    app.changeMainAPI('openai');
    Object.assign(settings,{chat_completion_source:'custom',custom_url:url,custom_model:'fixture-model',
      stream_openai:false,send_if_empty:'',n:1,custom_include_body:'',custom_include_headers:''});
    app.setOnlineStatus('fixture-model');
  },model.url);
  const names=[];
  for(const i of [0,1]){
    if(i)await tab.evaluate(async()=>{
      const app=await import('/script.js');await app.doNewChat();
      await SillyTavern.getContext().swipe.right();
    });
    const name=await until(()=>tab.evaluate(text=>{
      const c=SillyTavern.getContext();
      return c.chat.length===1 && c.chat[0].mes===text && c.getCurrentChatId();
    },card.openings[i]),'native greeting '+(i+1));
    assert.ok(!names.includes(name));names.push(name);
    await tab.evaluate(()=>{
      const field=document.querySelector('#send_textarea');
      field.value='我点点头，等她继续说。';field.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('#send_but').click();
    });
    const request=await until(()=>model.requests[i],'loopback completion '+(i+1));
    const prompt=JSON.stringify(request.messages);
    assert.ok(prompt.includes(card.openings[i]) && !prompt.includes(card.openings[1-i]),'Only the chosen greeting is present');
    assert.ok(prompt.includes(card.entries[i].content),'Missing '+card.entries[i].comment);
    assert.ok(!prompt.includes(card.entries[1-i].content),'Cross-triggered '+card.entries[1-i].comment);
    await until(()=>tab.evaluate(async reply=>{
      const c=SillyTavern.getContext(),app=await import('/script.js');
      return c.chat.at(-1)?.mes===reply && !app.is_send_press && !app.isChatSaving;
    },'Native fixture reply '+(i+1)),'completed native chat');
    await tab.evaluate(async()=>{await SillyTavern.getContext().saveChat();});
    await until(async()=> (await server.readChat(avatar,name)).at(-1)?.mes==='Native fixture reply '+(i+1),'saved chat');
    console.log('Captured native prompt '+(i+1)+':',card.entries[i].comment,'only.');
  }
  return names;
}

async function snapshot(server,avatar,card,names){
  await inspect(server,card,avatar);
  const files=[path.join(server.cards,avatar),path.join(server.worlds,card.book+'.json')];
  for(const [i,name] of names.entries()){
    const chat=await server.readChat(avatar,name);
    assert.ok(chat.some(m=>m.mes===card.openings[i]));
    assert.equal(chat.at(-1).mes,'Native fixture reply '+(i+1));
    files.push(path.join(server.chats,path.parse(avatar).name,name+'.jsonl'));
  }
  return Promise.all(files.map(file=>readFile(file)));
}

let server,browser,model;
try{
  browser=await launch(workshop,'workshop');
  const {first,copy}=await exportCards(browser);
  await browser.close();browser=null;
  model=await provider();server=await startTestTavern(checkout,scratch);
  await prepare(server);
  console.log('Isolated SillyTavern',JSON.parse(await readFile(path.join(scratch,'test-tavern','package.json'),'utf8')).version,'without third-party extensions.');
  browser=await openTavern(server,'st-first');
  const avatar=await importCard(server,browser.tab,first);
  const names=await chats(server,browser.tab,model,first,avatar);
  await browser.close();browser=null;
  const baseline=await snapshot(server,avatar,first,names);
  await server.close();server=null;
  server=await startTestTavern(checkout,scratch,{reuse:true});
  browser=await openTavern(server,'st-restart');
  assert.deepEqual(await snapshot(server,avatar,first,names),baseline);
  console.log('Server and Chrome restart preserved the card, linked world and both saved chats.');
  const second=await importCard(server,browser.tab,copy);
  assert.notEqual(second,avatar);
  await browser.close();browser=null;
  assert.deepEqual(await snapshot(server,avatar,first,names),baseline);
  assert.equal(model.requests.length,2);
  console.log('Revised copy imported independently. All four original files are byte-identical.');
}catch(error){
  if(browser)console.error(await browser.tab.evaluate(()=>({
    dialog:document.querySelector('dialog[open]')?.innerText?.slice(0,400),toast:document.querySelector('#toast-container')?.innerText,
    wizard:document.querySelector('[data-first-status]')?.textContent,
  })).catch(()=>null),browser.tab.exceptions.slice(-2));
  else console.error(await readFile(path.join(scratch,'test-tavern.log'),'utf8').then(log=>log.slice(-1000),()=>''));
  throw error;
}finally{
  if(browser)await browser.close();
  if(server)await server.close();
  if(model)await model.close();
  const target=await realpath(scratch);
  assert.equal(path.dirname(target),await realpath(os.tmpdir()));
  assert.ok(path.basename(target).startsWith(prefix));
  await rm(target,{recursive:true,force:true,maxRetries:8,retryDelay:250});
}
