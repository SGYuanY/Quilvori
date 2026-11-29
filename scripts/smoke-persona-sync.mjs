import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';

const profile='default-user',key='quilvori-reader-a.png',twin='quilvori-reader-b.png';
const prior={name:'Aster',title:'Passenger',description:'Carries the crossing ledger.',position:0,depth:2,role:0,lorebook:''};
const revised={name:'Aster at sea',title:'Harbor pilot',description:'Records {{user}} and "tide | chart".\nWaits for the ferry.',
  position:4,depth:5,role:1,lorebook:'Quilvori persona ledger'};
const twinNote='Same name, different avatar and private journal.';
const newcomer={name:'Aster',title:'Sounding keeper',description:'{{user}} records the depth before each landing.',position:4,depth:6,role:2,lorebook:revised.lorebook};
const portrait={width:48,height:32,colors:[[35,84,121],[224,159,71]]};

async function exportNewIdentity({read,click,until,download},scratch) {
  // Exercise a third identity through the public editor, including its separately saved PNG.
  await read((profile,twin)=>{
    const row=TAUI.state.lib.personas.find(item=>item.profile===profile && item.avatarKey===twin);
    TAUI.openAddress(TASearch.href({kind:'persona',id:row.id,field:'name',selectOnly:true}));
  },profile,twin);
  await until(()=>read(twin=>TAStore.byId(TAUI.state.lib.personas,TAUI.state.sel.persona)?.avatarKey===twin,twin),'the existing default candidate');
  if(!await read(()=>document.querySelector('[data-persona-default]').checked))await click('[data-persona-default]');
  await until(()=>read(profile=>TAPersonas.defaultId(TAUI.state.lib,profile)===TAUI.state.sel.persona && TAUI.state.save==='saved',profile),'the profile default before adding a player');
  await click('[data-persona-new]');
  const avatar=await until(()=>read((profile,existing)=>{
    const row=TAStore.byId(TAUI.state.lib.personas,TAUI.state.sel.persona);
    return row?.profile===profile && !existing.includes(row.avatarKey) && document.querySelector('#persona-form') && row.avatarKey;
  },profile,[key,twin]),'newly created player persona');
  assert.match(avatar,/^persona_[0-9a-f]+\.png$/);
  await read(async(persona,portrait)=>{
    const set=(field,value,event)=>{
      const el=document.querySelector('#persona-form [data-field="'+field+'"]');
      el.value=String(value);el.dispatchEvent(new Event(event,{bubbles:true}));
    };
    for(const field of ['name','title','description'])set(field,persona[field],'input');
    set('position',persona.position,'change');set('depth',persona.depth,'input');set('role',persona.role,'change');
    set('worldBookId','persona-smoke-book','change');
    if(!await TAUI.flush())throw Error('The new player fields could not be saved.');
    const original=TAUI.pickFile;
    TAUI.pickFile=async()=>{
      TAUI.pickFile=original;
      const c=document.createElement('canvas');c.width=portrait.width;c.height=portrait.height;
      const ctx=c.getContext('2d');portrait.colors.forEach((rgb,i)=>{
        ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(i*c.width/2,0,c.width/2,c.height);
      });
      return new File([await new Promise(ok=>c.toBlob(ok,'image/png'))],'harbor-reader.png',{type:'image/png'});
    };
  },newcomer,portrait);
  await click('[data-persona-portrait-import]');
  await until(()=>read(()=>!!document.querySelector('[data-persona-preview] img') && !document.querySelector('[data-persona-portrait-export]').disabled),'the new player portrait attached to the library');
  await click('[data-persona-portrait-export]');
  const png=await download(avatar);
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[portrait.width,portrait.height]);
  await click('[data-persona-export]');
  const filename='personas_'+profile+'.json',bytes=await download(filename);
  const backup=JSON.parse(bytes.toString('utf8'));
  assert.equal(backup.personas[avatar],newcomer.name);assert.equal(backup.default_persona,twin);
  const {name,...fields}=newcomer;
  for(const [field,value] of Object.entries(fields))assert.equal(backup.persona_descriptions[avatar][field],value);
  assert.equal(backup.personas[twin],newcomer.name);
  // Give the native file picker the original JSON filename and the exact downloaded bytes.
  const backupFile=path.join(scratch,filename);
  await writeFile(backupFile,bytes,{flag:'wx'});
  return {avatar,png,backup:backupFile};
}

async function verifyDirectoryHandle({read,click,until},profile,key,original) {
  // Browser automation supplies a directory handle; the later fallback exercise
  // passes real OS files through Chromium and verifies the completed download.
  await read((profile,text)=>{
    const previousPicker=window.showDirectoryPicker,download=TAUI.downloadText;
    window.personaDirectoryFixture={text,reads:0,output:null,wrong:false,restore(){
      if(previousPicker)window.showDirectoryPicker=previousPicker;else delete window.showDirectoryPicker;
      TAUI.downloadText=download;delete window.personaDirectoryFixture;
    }};
    const state=window.personaDirectoryFixture;
    window.showDirectoryPicker=async()=>({name:state.wrong?'other-user':profile,
      async getFileHandle(name){if(name!=='settings.json')throw Error('Unexpected settings target');return {
        async getFile(){state.reads++;return new File([state.text],name,{type:'application/json'});}
      };}
    });
    TAUI.downloadText=(name,text)=>{if(name!=='settings.json')throw Error('Unexpected download');state.output=text;};
  },profile,original);
  try{
    await read(()=>{window.personaDirectoryFixture.wrong=true;});
    await click('[data-persona-sync-pick]');
    await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.profile')),'wrong folder rejected');
    assert.equal(await read(()=>window.personaDirectoryFixture.reads),0);
    await read(()=>{window.personaDirectoryFixture.wrong=false;});
    await click('[data-persona-sync-pick]');
    await until(()=>read(()=>!!document.querySelector('[data-persona-sync-field=title]')),'directory-handle comparison');
    await read(()=>{for(const checkbox of document.querySelectorAll('[data-persona-sync-field]'))if(checkbox.dataset.personaSyncField!=='title')checkbox.click();});
    await click('[data-persona-sync-apply]');
    const output=await until(()=>read(()=>window.personaDirectoryFixture.output),'partial download from the selected directory handle');
    const expected=JSON.parse(original);expected.power_user.persona_descriptions[key].title=revised.title;
    assert.deepEqual(JSON.parse(output),expected);assert.equal(await read(()=>window.personaDirectoryFixture.reads),2);
    await read(()=>{window.personaDirectoryFixture.text+=' ';window.personaDirectoryFixture.output=null;});
    await click('[data-persona-sync-apply]');
    await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.stale')),'fresh handle detects another editor');
    assert.equal(await read(()=>window.personaDirectoryFixture.output),null);
  }finally{await read(()=>window.personaDirectoryFixture?.restore());}
}

export async function personaSyncFixture({scratch,web,tavern}) {
  const directory=tavern?path.dirname(tavern.worlds):path.join(scratch,'persona-fixture',profile);
  await mkdir(directory,{recursive:true});
  // Chromium's directory-input fallback is also used on browsers without file-system handles.
  const picked=web?path.join(scratch,'browser-persona-files',profile):directory;
  if(web)await mkdir(picked,{recursive:true});
  const settings=path.join(directory,'settings.json'),input=path.join(picked,'settings.json');
  let exported,lockedChat;
  async function choose({send}) {
    const {root}=await send('DOM.getDocument');
    const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-persona-sync-file]'});
    assert.ok(nodeId,'persona file picker exists');
    await send('DOM.setFileInputFiles',{nodeId,files:[web?picked:input]});
  }
  async function exercise(ctx,card) {
    const {read,click,waitFor,until,download}=ctx;
    const doc=tavern?JSON.parse(await readFile(settings,'utf8')):{power_user:{personas:{},persona_descriptions:{}}};
    const p=doc.power_user;
    p.personas ||= {};p.persona_descriptions ||= {};
    doc.user_avatar=key;doc.username=prior.name;
    p.personas[key]=prior.name;p.personas[twin]=prior.name;p.default_persona=twin;
    const connection={type:'character',id:card.filename};
    const {name,...oldDescriptor}=prior;
    p.persona_descriptions[key]={...oldDescriptor,connections:[connection],fixture_extension:{edition:13}};
    p.persona_descriptions[twin]={description:twinNote};
    Object.assign(p,{persona_description:prior.description,persona_description_position:0,
      persona_description_lorebook:'',persona_description_depth:2,persona_description_role:0});
    doc.firstRun=false;doc.quilvoriTestMarker={data:'opaque setting in isolated profile'};
    const oldText=JSON.stringify(doc,null,2)+'\n',changedOutside=oldText.replace('opaque setting in isolated profile','a newer setting from another editor');
    await writeFile(settings,oldText);if(web)await writeFile(input,oldText);
    if(tavern){
      const avatars=path.join(directory,'User Avatars');
      await Promise.all([key,twin].map(id=>copyFile(path.join(avatars,'user-default.png'),path.join(avatars,id))));
      await tavern.write(revised.lorebook,{entries:{0:{uid:0,key:['ledger'],content:'A narrow tidal crossing.',comment:'Ledger'}}});
      const log=await tavern.readChat(card.filename,card.chat);
      log[0].chat_metadata.persona=key;await tavern.writeChat(card.filename,card.chat,log);
    }
    const id=await read(async(profile,key,twin,prior,revised,twinNote)=>{
      const lib=TAUI.state.lib;
      const book={id:'persona-smoke-book',name:revised.lorebook,entries:[]};
      const next={...lib,worldBooks:[...lib.worldBooks,book]};
      const {name,...descriptor}=revised;
      const item=TAPersonas.asRow(profile,key,name,descriptor,next);
      const sibling=TAPersonas.asRow(profile,twin,prior.name,{description:twinNote},next);
      await TAUI.commitLibrary({...next,personas:[...lib.personas,item,sibling]});
      await TAUI.openAddress(TASearch.href({kind:'persona',id:item.id,field:'name',selectOnly:true}));
      return item.id;
    },profile,key,twin,prior,revised,twinNote);
    await waitFor('[data-persona-sync-file]');
    await read(()=>{
      document.querySelector('[data-persona-sync]').open=true;
      // CDP supplies a genuine OS-selected File. Keep interactive system dialogs out of unattended QA.
      document.querySelector('[data-persona-sync-file]').click=()=>{};
    });
    if(web)await verifyDirectoryHandle(ctx,profile,key,oldText);
    async function compare(){
      await choose(ctx);
      await until(()=>read(()=>!!document.querySelector('[data-persona-sync-field="description"]')),'settings comparison for the selected avatar');
    }
    async function apply(){
      await click('[data-persona-sync-apply]');
      if(web)await choose(ctx);
    }
    await compare();
    assert.equal(await read(()=>document.querySelectorAll('[data-persona-sync-field]').length),7);
    await writeFile(input,changedOutside);if(web)await writeFile(settings,changedOutside);
    await apply();
    await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.stale')),'stale settings rejected');
    assert.equal(await readFile(input,'utf8'),changedOutside);
    await compare();
    if(!web){
      await apply();
      await until(()=>read(()=>!document.querySelector('[data-persona-sync-undo]').hidden),'recoverable native persona write');
      await click('[data-persona-sync-undo]');
      await click('[data-act="restore-persona-file"]');
      await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.restored')),'native persona settings restored');
      assert.equal(await readFile(settings,'utf8'),changedOutside);
    }
    await apply();
    if(web){
      await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.downloaded')),'revised settings download');
      assert.equal(await readFile(settings,'utf8'),changedOutside);
      await writeFile(settings,await download('settings.json'));
    }else await until(()=>read(()=>document.querySelector('[data-persona-sync-status]').textContent===TAUI.t('personaSync.written')),'final native update');
    const after=JSON.parse(await readFile(settings,'utf8'));
    const expected=JSON.parse(changedOutside),power=expected.power_user;
    expected.username=revised.name;power.personas[key]=revised.name;
    const {name:unused,...descriptor}=revised;Object.assign(power.persona_descriptions[key],descriptor);
    Object.assign(power,{persona_description:revised.description,persona_description_role:revised.role,persona_description_position:revised.position,
      persona_description_lorebook:revised.lorebook,persona_description_depth:revised.depth});
    assert.deepEqual(after,expected);
    assert.equal(await read(id=>TAUI.state.lib.personas.find(row=>row.id===id).worldBookId,id),'persona-smoke-book');
    exported=await exportNewIdentity(ctx,scratch);
    lockedChat=card;
    await read(()=>TAUI.go('home'));
    console.log('Updated an existing player persona through the packaged UI, checking the selected avatar, stale file and original profile settings.');
  }
  async function verifyTavern(tab,until) {
    const result=await until(()=>tab.evaluate(async(key,twin)=>{
      const ctx=window.SillyTavern?.getContext();
      if(!ctx?.chatMetadata?.persona || ctx.chatMetadata.persona!==key)return null;
      const get=async arg=>JSON.parse((await ctx.executeSlashCommandsWithOptions('/persona-get'+arg)).pipe);
      return {active:await get(''),original:await get(' persona='+key),twin:await get(' persona='+twin),
        lock:ctx.chatMetadata.persona};
    },key,twin),'the existing locked player and both avatar keys in the real SillyTavern client',35000);
    assert.equal(result.lock,key);assert.deepEqual(result.active,result.original);
    for(const [field,value] of Object.entries(revised))assert.equal(result.original[field],value,field);
    assert.equal(result.original.avatar,key);assert.equal(result.original.default,false);
    assert.equal(result.original.connections.length,1);assert.equal(result.twin.name,prior.name);
    assert.equal(result.twin.avatar,twin);assert.equal(result.twin.default,true);assert.equal(result.twin.description,twinNote);
    const book=await tavern.read(result.original.lorebook);
    assert.equal(book.entries[0].comment,'Ledger');
    console.log('Reopened the original chat-locked persona in SillyTavern, including its world book, injection settings, same-name sibling and default identity.');
    const avatars=path.join(directory,'User Avatars');
    const priorImages=await Promise.all([key,twin].map(id=>readFile(path.join(avatars,id))));
    const chatFile=path.join(tavern.chats,path.parse(lockedChat.filename).name,lockedChat.chat+'.jsonl'),priorChatBytes=await readFile(chatFile);
    const chat=await tavern.readChat(lockedChat.filename,lockedChat.chat);
    assert.equal(chat[0].chat_metadata.persona,key);
    assert.equal(await tab.evaluate(id=>Object.hasOwn(window.SillyTavern.getContext().powerUserSettings.personas,id),exported.avatar),false);
    const {root}=await tab.send('DOM.getDocument');
    const {nodeId}=await tab.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#personas_restore_input'});
    assert.ok(nodeId,'the native Restore Personas file input');
    await tab.send('DOM.setFileInputFiles',{nodeId,files:[exported.backup]});
    await until(()=>tab.evaluate(id=>{
      const p=window.SillyTavern.getContext().powerUserSettings;
      return p.persona_descriptions[id]?.description && !document.querySelector('#personas_restore_input').value;
    },exported.avatar),'the new avatar and descriptor imported by the native Persona Management panel');
    const added=await tab.evaluate(async(id,base64,twin)=>{
      const ctx=window.SillyTavern.getContext();
      const update=await ctx.executeSlashCommandsWithOptions('/persona-update persona="'+id+'" avatar="data:image/png;base64,'+base64+'" avatarPromptResize=false');
      if(update.isError || update.pipe!==id)throw Error('SillyTavern did not update the selected avatar.');
      const read=async target=>JSON.parse((await ctx.executeSlashCommandsWithOptions('/persona-get'+(target?' persona='+target:''))).pipe);
      const image=await fetch('/User%20Avatars/'+encodeURIComponent(id),{cache:'reload'}),bitmap=await createImageBitmap(await image.blob());
      const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
      const g=c.getContext('2d');g.drawImage(bitmap,0,0);bitmap.close();
      const pixels=g.getImageData(0,0,c.width,c.height);
      const hash=await crypto.subtle.digest('SHA-256',pixels.data);
      return {newPlayer:await read(id),active:await read(),sibling:await read(twin),lock:ctx.chatMetadata.persona,
        width:c.width,height:c.height,pixelHash:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')};
    },exported.avatar,exported.png.toString('base64'),twin);
    const expectedPixels=Buffer.alloc(portrait.width*portrait.height*4);
    for(let y=0;y<portrait.height;y++)for(let x=0;x<portrait.width;x++){
      const rgb=portrait.colors[x<portrait.width/2?0:1];expectedPixels.set([...rgb,255],4*(y*portrait.width+x));
    }
    assert.deepEqual([added.width,added.height],[portrait.width,portrait.height]);
    assert.equal(added.pixelHash,createHash('sha256').update(expectedPixels).digest('hex'));
    assert.equal(added.newPlayer.avatar,exported.avatar);assert.equal(added.newPlayer.default,false);
    for(const [field,value] of Object.entries(newcomer))assert.equal(added.newPlayer[field],value,field);
    assert.deepEqual(added.active,result.active);assert.deepEqual(added.sibling,result.twin);assert.equal(added.lock,key);
    assert.deepEqual(await tavern.readChat(lockedChat.filename,lockedChat.chat),chat);
    assert.deepEqual(await readFile(chatFile),priorChatBytes);
    assert.deepEqual(await Promise.all([key,twin].map(id=>readFile(path.join(avatars,id)))),priorImages);
    const saved=await until(async()=>{
      const p=JSON.parse(await readFile(settings,'utf8')).power_user;
      return p.persona_descriptions[exported.avatar]?.title===newcomer.title && p;
    },'the native player restore persisted to the isolated profile');
    assert.equal(saved.default_persona,twin);assert.equal(saved.persona_descriptions[twin].description,twinNote);
    assert.deepEqual(saved.persona_descriptions[key].fixture_extension,{edition:13});
    console.log('Imported the exported Persona JSON through SillyTavern, applied its separately exported PNG and verified every portrait pixel, the saved fields, the original chat and the default persona.');
  }
  return {exercise,verifyTavern};
}
