// Offline workshop -> native SillyTavern -> cold restart -> independent revision.
// All user data, Chrome profiles and server code live under one temporary root.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {browserDownloads} from './smoke-browser-downloads.mjs';
import {client,debugPort,until} from './smoke-chromium.mjs';
import {startTestTavern} from './smoke-test-tavern.mjs';
import '../js/png.js';

export function supportsTavern(version){
  const match=typeof version==='string' &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/.exec(version);
  if(!match || match[4]?.split('.').some(part=>/^0\d+$/.test(part)))return false;
  const [,major,minor,patch]=match.map(Number);
  return major>1 || (major===1 && (minor>20 || (minor===20 && (patch>2 || (patch===2 && !match[4])))));
}

const source=(process.argv[2]==='--st-source'?process.argv[3]:process.argv[2]) || process.env.QUILVORI_ST_TEST_CHECKOUT;
const chrome=process.env.CHROME_BIN || (process.platform==='win32'
  ? path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe')
  : process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
let scratch;

async function withBrowser(url,profile,exercise){
  const port=await debugPort(),dir=path.join(scratch,profile);
  const proc=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu',
    '--disable-background-networking','--lang=en-US','--disable-extensions',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
    '--user-data-dir='+dir,'--remote-debugging-port='+port,url],{cwd:scratch,stdio:'ignore',windowsHide:true});
  let launchError,tab;
  const exit=new Promise(resolve=>{
    proc.once('exit',resolve);
    proc.once('error',error=>{launchError=error;resolve();});
  });
  try{
    const page=await until(async()=>{
      if(launchError)throw launchError;
      if(proc.exitCode!==null)throw Error('Chrome exited with code '+proc.exitCode);
      const response=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1500)}).catch(()=>null);
      return response?.ok && (await response.json()).find(p=>p.type==='page' && p.url===url);
    },profile+' browser');
    const downloadPath=path.join(scratch,'downloads');
    await mkdir(downloadPath,{recursive:true});
    const downloads=browserDownloads(downloadPath);
    tab=await client(page.webSocketDebuggerUrl,downloads);
    await tab.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath,eventsEnabled:true});
    return await exercise(tab,downloads);
  }catch(error){
    if(tab)console.error(profile,await tab.evaluate(()=>({
      dialog:document.querySelector('dialog[open],#modal-root.show')?.innerText.slice(0,300),
      notice:document.querySelector('[data-first-status],#toast-container')?.innerText.slice(0,300),
    })).catch(()=>null),tab.exceptions.slice(-2));
    throw error;
  }finally{
    if(tab){await tab.send('Browser.close').catch(()=>{});tab.socket.close();}
    await Promise.race([exit,delay(3500,undefined,{ref:false})]);
    if(!launchError && proc.exitCode===null && proc.signalCode===null){proc.kill();await exit;}
  }
}

async function workshop(tab,downloads){
  const ready=selector=>until(()=>tab.evaluate(q=>!!document.querySelector(q+':not(:disabled)'),selector),selector);
  async function click(q){
    await ready(q);
    await tab.evaluate(selector=>document.querySelector(selector).click(),q);
  }
  const action=name=>click('[data-first-action="'+name+'"]');
  const current=()=>tab.evaluate(async()=>{
    const row=await TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
    const {card,book}=TACreationSessions.currentWorks(row);
    return {id:row.id,delivery:row.firstCard.delivery,card,book,filename:TAUI.safeName(card.name)+'.png'};
  });
  async function exportOne(filename){
    await action('adopt');
    await ready('[data-first-action="png"]');
    const initial=await current();
    assert.ok(initial.card.lockedFields.includes('description'));
    assert.deepEqual(initial.delivery,{generated:true,adopted:true,exported:false,stVerified:false});
    await action('png');
    const bytes=await readFile(await downloads.nextPath(initial.filename));
    await ready('#modal-root [data-act="first-saved"]');
    assert.equal((await current()).delivery.exported,false,'Downloading alone must not advance the session');
    const doc=JSON.parse(TAPng.readChara(bytes));
    assert.doesNotMatch(JSON.stringify(doc),/"(?:lockedFields|locked|lockedQuotes|draftRevision|firstCard|delivery|boundWorks)"\s*:/);
    const {name,first_mes,alternate_greetings,character_book:book}=doc.data;
    assert.equal(name,initial.card.name);assert.equal(book.name,initial.book.name);
    const greetings=[first_mes,...alternate_greetings];
    assert.equal(greetings.length,2);assert.equal(book.entries.length,2);
    assert.deepEqual(greetings,[initial.card.first_mes,...initial.card.alternate_greetings]);
    for(const [i,text] of greetings.entries()){
      assert.ok(text.includes(book.entries[i].keys[0]) && !text.includes(book.entries[1-i].keys[0]));
      assert.equal(book.entries[i].content,initial.book.entries[i].content);
    }
    const file=path.join(scratch,filename);
    await writeFile(file,bytes,{flag:'wx'});
    await click('#modal-root [data-act="first-saved"]');
    await ready('[data-first-milestone="exported"][data-done="true"]');
    const saved=await current();
    assert.equal(saved.id,initial.id);assert.deepEqual(saved.delivery,{...initial.delivery,exported:true});
    return {file,name,greetings,world:book.name,entries:book.entries,session:saved.id};
  }

  await ready('[data-first-start]');
  await tab.evaluate(()=>{
    document.querySelector('[data-boot-skip]')?.click();
    TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true});TAI18n.apply();TAUI.renderStage();
  });
  await click('[data-first-start] a[href*="first-card-sample"]');
  await action('background');
  await until(()=>tab.evaluate(()=>!document.querySelector('[data-first-passage="description"] button')),'locked description');
  const original=await exportOne('original.png');
  assert.equal(original.world,'渡口与药铺');
  await action('copy');
  await click('[data-first-passage="alternate_greetings[0]"] [data-first-action="edit"]');
  const revision=original.greetings[1]+' 门外传来三声轻叩。';
  await tab.evaluate(value=>{
    const field=document.querySelector('[data-first-field="manual"]');
    field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));
  },revision);
  await action('compare');await action('apply');
  await until(()=>tab.evaluate(text=>document.querySelector('[data-first-passage="alternate_greetings[0]"] p')?.textContent===text,
    revision),'revised second greeting');
  const copy=await exportOne('revision.png');
  assert.notEqual(copy.session,original.session);assert.notEqual(copy.name,original.name);assert.notEqual(copy.world,original.world);
  assert.deepEqual(copy.greetings,[original.greetings[0],revision]);
  assert.deepEqual(copy.entries.map(e=>e.content),original.entries.map(e=>e.content));
  console.log('Two confirmed PNG downloads, distinct cards and books, no private locks. Only greeting 2 was revised.');
  return {original,copy};
}

function loopback(requests){
  return createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'local-sample'}]}));
    if(req.method!=='POST' || req.url!=='/v1/chat/completions')return res.writeHead(404).end();
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const n=requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.end(JSON.stringify({object:'chat.completion',id:String(n),choices:[
      {index:0,finish_reason:'stop',message:{role:'assistant',content:'Sample reply '+n}},
    ]}));
  });
}

async function withTavern(reuse,exercise){
  const server=await startTestTavern(source,scratch,{reuse});
  try{
    const app=path.join(scratch,'test-tavern'),user=path.dirname(server.worlds);
    const {version}=JSON.parse(await readFile(path.join(app,'package.json'),'utf8'));
    assert.ok(supportsTavern(version),'Expected SillyTavern >= 1.20.2, found '+version);
    server.version=version;
    for(const folder of [path.join(app,'public','scripts','extensions','third-party'),path.join(user,'extensions')]){
      const names=await readdir(folder).catch(error=>{if(error.code!=='ENOENT')throw error;return [];});
      assert.deepEqual(names.filter(name=>!name.startsWith('.')),[],'No third-party extensions');
    }
    if(!reuse){
      const file=path.join(user,'settings.json'),settings=JSON.parse(await readFile(file,'utf8'));
      await writeFile(file,JSON.stringify({...settings,firstRun:false}));
    }
    return await withBrowser(server.origin+'/',reuse?'cold-start':'first-run',async tab=>{
      await until(()=>tab.evaluate(()=>{
        const ctx=window.SillyTavern?.getContext?.();
        return ctx?.eventSource?.autoFireLastArgs?.has(ctx.eventTypes.APP_READY) &&
          window.jQuery?._data(document.querySelector('#world_editor_select'),'events')?.change?.length;
      }),'SillyTavern '+version+' ready',75000);
      return exercise(server,tab);
    });
  }finally{await server.close();}
}

async function verifyNative(server,card,avatar){
  const {data}=await server.readCard(avatar);
  assert.equal(data.name,card.name);
  assert.equal(data.extensions.world,card.world);
  assert.deepEqual([data.first_mes,...data.alternate_greetings],card.greetings);
  const entries=Object.values((await server.read(card.world)).entries);
  assert.equal(entries.length,2);
  for(const {keys,content} of card.entries){
    assert.ok(entries.some(e=>!e.disable && e.content===content && e.key.includes(keys[0])));
  }
}

async function importPng(server,tab,card){
  await tab.evaluate(()=>{SillyTavern.getContext().powerUserSettings.world_import_dialog=true;});
  const {root}=await tab.send('DOM.getDocument');
  const {nodeId}=await tab.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#character_import_file'});
  assert.ok(nodeId);
  await tab.send('DOM.setFileInputFiles',{nodeId,files:[card.file]});
  const {avatar,index}=await until(()=>tab.evaluate(name=>{
    const {characters}=SillyTavern.getContext(),index=characters.findIndex(c=>c.name===name);
    if(index>=0 && !document.querySelector('#character_import_file').files.length)return {index,avatar:characters[index].avatar};
  },card.name),'native PNG import');
  await tab.evaluate(async index=>{await SillyTavern.getContext().selectCharacterById(index);},index);
  await until(()=>tab.evaluate(()=>{
    const ok=document.querySelector('dialog[open] .popup-button-ok');
    if(!ok || !/embedded World\/Lorebook/i.test(ok.closest('dialog').textContent))return false;
    ok.click();return true;
  }),'first-use embedded lore confirmation');
  await until(()=>tab.evaluate(name=>!document.querySelector('dialog[open]') &&
    SillyTavern.getContext().getWorldInfoNames().includes(name),card.world),'world import');
  await until(async()=> (await server.readCard(avatar)).data?.extensions?.world===card.world &&
    Object.keys((await server.read(card.world)).entries).length===2,'persisted embedded book');
  await verifyNative(server,card,avatar);
  console.log('SillyTavern',server.version,'linked',avatar,'to',card.world,'after native confirmation.');
  return avatar;
}

async function exerciseGreetings(server,tab,card,avatar,requests,url){
  await tab.evaluate(async url=>{
    const wi=await import('/scripts/world-info.js'),ctx=SillyTavern.getContext();
    wi.updateWorldInfoSettings({world_info_depth:4,world_info_min_activations:0,world_info_budget:100,world_info_budget_cap:2048},[]);
    await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_SETTINGS_UPDATED);
    if(wi.selected_world_info.length)throw Error('Unexpected global lore');
    const app=await import('/script.js'),{oai_settings}=await import('/scripts/openai.js');
    app.changeMainAPI('openai');
    Object.assign(oai_settings,{chat_completion_source:'custom',custom_url:url,custom_model:'local-sample',
      stream_openai:false,n:1,send_if_empty:'',custom_include_body:'',custom_include_headers:''});
    app.setOnlineStatus('local-sample');
  },url);
  const chats=[];
  for(const [i,greeting] of card.greetings.entries()){
    if(i===1)await tab.evaluate(async()=>{
      const app=await import('/script.js');
      await app.doNewChat();await SillyTavern.getContext().swipe.right();
    });
    const name=await until(()=>tab.evaluate(text=>{
      const ctx=SillyTavern.getContext();
      return ctx.chat.length===1 && ctx.chat[0].mes===text && ctx.getCurrentChatId();
    },greeting),'greeting '+(i+1));
    assert.ok(!chats.includes(name));chats.push(name);
    // Neither the user's message nor the loopback reply supplies a trigger.
    await tab.evaluate(()=>{
      const input=document.querySelector('#send_textarea');
      input.value='我点点头，等她继续说。';input.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('#send_but').click();
    });
    const request=await until(()=>requests[i],'native completion '+(i+1));
    const prompt=JSON.stringify(request.messages);
    for(const j of [0,1]){
      assert.equal(prompt.includes(card.greetings[j]),j===i,'selected greeting');
      assert.equal(prompt.includes(card.entries[j].content),j===i,'lore for '+card.entries[j].comment);
    }
    const reply='Sample reply '+(i+1);
    await until(()=>tab.evaluate(async text=>{
      const ctx=SillyTavern.getContext(),app=await import('/script.js');
      return ctx.chat.at(-1)?.mes===text && !app.is_send_press && !app.isChatSaving;
    },reply),'finished conversation');
    await tab.evaluate(async()=>{await SillyTavern.getContext().saveChat();});
    await until(async()=> (await server.readChat(avatar,name)).at(-1)?.mes===reply,'saved chat');
    console.log('Greeting',i+1,'activated only',card.entries[i].comment);
  }
  return chats;
}

async function snapshot(server,card,avatar,chats){
  await verifyNative(server,card,avatar);
  const paths=[path.join(server.cards,avatar),path.join(server.worlds,card.world+'.json')];
  assert.equal(chats.length,2);
  for(const [i,name] of chats.entries()){
    const messages=await server.readChat(avatar,name);
    assert.ok(messages.some(m=>m.mes===card.greetings[i]));
    assert.equal(messages.at(-1).mes,'Sample reply '+(i+1));
    paths.push(path.join(server.chats,path.parse(avatar).name,name+'.jsonl'));
  }
  return Promise.all(paths.map(file=>readFile(file)));
}

async function run(){
  const {original,copy}=await withBrowser(new URL('../index.html',import.meta.url).href,'workshop',workshop);
  const requests=[],model=loopback(requests);
  model.listen(0,'127.0.0.1');await once(model,'listening');
  try{
    const url='http://127.0.0.1:'+model.address().port+'/v1';
    const {avatar,chats,bytes}=await withTavern(false,async(server,tab)=>{
      const avatar=await importPng(server,tab,original);
      const chats=await exerciseGreetings(server,tab,original,avatar,requests,url);
      return {avatar,chats,bytes:await snapshot(server,original,avatar,chats)};
    });
    await withTavern(true,async(server,tab)=>{
      async function unchanged(step){
        const files=await snapshot(server,original,avatar,chats);
        files.forEach((file,i)=>assert.ok(file.equals(bytes[i]),step+' changed '+['card','world','chat 1','chat 2'][i]));
        console.log(step+' preserved all four original files byte for byte.');
      }
      await unchanged('Cold restart of ST and Chrome');
      assert.notEqual(await importPng(server,tab,copy),avatar);
      await unchanged('Import of the revised copy');
    });
    assert.equal(requests.length,2);
  }finally{
    model.closeAllConnections();await new Promise(resolve=>model.close(resolve));
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!source)throw Error('Pass --st-source <SillyTavern 1.20.2+ checkout with installed dependencies>.');
  const parent=await realpath(os.tmpdir()),prefix='quilvori-first-card-';
  scratch=await mkdtemp(path.join(parent,prefix));
  try{
    await run();
  }finally{
    const target=await realpath(scratch);
    assert.equal(target,scratch);
    assert.equal(path.dirname(target),parent);
    assert.ok(path.basename(target).startsWith(prefix) && path.basename(target).length===prefix.length+6);
    await rm(target,{recursive:true,force:true,maxRetries:8,retryDelay:250});
  }
}
