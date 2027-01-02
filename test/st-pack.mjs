import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {supportsTavern} from '../scripts/smoke-first-card-tavern.mjs';
import workshop from '../js/st-pack.js';
import native from '../js/chat-presets.js';
import bundle from '../js/st-bundle.js';
import merge from '../js/st-sync-merge.js';
import '../js/formats.js';
import '../extensions/quilvori-story/pack.js';

const companion=globalThis.TAStPack;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const gate={version:1,id:'light',speaker:'Mara',reveal:'Light the lamp'};
const book={id:0,name:'Harbor',stBookExtensions:{vendor:{foreign:0}},entries:[{
  id:'0',stUid:0,keys:['lamp'],constant:true,content:'The pier',category:'Clue',
  stSettings:{foreign:false},stExtensions:{quilvori_story:gate,vendor:[0,'0']},
}]};
const world=TAFormats.bookToWorldInfo(book);
const card=TAFormats.characterToCard({id:0,name:'Mara',description:'Keeper',stMetadata:{extensions:{vendor:'kept'}}},book);
const qr=TAFormats.qrToExport({id:'0',name:'Signal',replies:[{id:0,label:'Light',message:'Go',stSettings:{id:0,custom:1}}]});
const preset={id:0,name:'Narrative',stOrderCharacterId:'0',disabledIdentifiers:[0],
  blocks:[{id:'0',stIdentifier:'voice',content:'Listen',stSettings:{injection_depth:0}}],
  api_key:'private fixture',workSource:{characterId:0}};
const encode=value=>Buffer.from(JSON.stringify(value));
const png=doc=>TAPng.embedChara(pixel,JSON.stringify(doc));
const assets={files:[
  {path:'characters/Mara.png',bytes:png(card)}, {path:'characters/Mara/joy.png',bytes:pixel},
  {path:'worlds/Harbor.json',bytes:encode(world)}, {path:'QuickReplies/Signal.json',bytes:encode(qr)},
],regex:TAFormats.regexToExport([{id:0,scriptName:'Echo',findRegex:'/a/g',replaceString:'b'}]),presets:[preset],
worldBooks:[{name:'Another',data:{entries:{0:{uid:'0',content:'a'}}}}]};
const sample=workshop.create(assets);

test('the exported native pack is self-contained and identical in the web and companion decoders',()=>{
  const original=JSON.stringify(assets);
  const source=workshop.serialize(assets);
  assert.equal(JSON.stringify(assets),original);
  assert.equal(source.includes('private fixture'),false);
  assert.equal(source.includes('workSource'),false);
  assert.equal(sample.format,'quilvori.st-pack.v1');
  assert.deepEqual(companion.parse(source),sample);
  assert.deepEqual(workshop.parse('\uFEFF'+source),sample);
  const {character,expressions,worldBooks,regexScripts,quickReplySets,promptPresets}=sample;
  const variants=TAPng.cardVariants(companion.bytes(character));
  assert.deepEqual(variants.chara,card);
  assert.deepEqual(variants.ccv3.data,card.data);
  assert.equal(variants.ccv3.spec,'chara_card_v3');
  assert.equal(variants.ccv3.data.character_book.entries[0].extensions.quilvori_story.id,'light');
  assert.deepEqual(Buffer.from(workshop.bytes(expressions[0])),pixel);
  assert.equal(expressions[0].character,'Mara');
  assert.deepEqual(worldBooks[0].data,world);
  assert.equal(worldBooks[0].data.entries['0'].uid,0);
  assert.equal(worldBooks[0].data.entries['0'].extensions.realmweave_category,'Clue');
  assert.equal(worldBooks[0].data.entries['0'].foreign,false);
  assert.deepEqual(worldBooks[0].data.entries['0'].extensions.vendor,[0,'0']);
  assert.equal(worldBooks[1].data.entries[0].uid,'0');
  assert.deepEqual(quickReplySets,[qr]);
  assert.equal(quickReplySets[0].qrList[0].id,0);
  assert.equal(regexScripts[0].id,0);
  const [exported]=promptPresets;
  assert.deepEqual([exported.id,exported.stOrderCharacterId,exported.blocks[0].id,exported.disabledIdentifiers],[0,'0','0',[0]]);
  assert.deepEqual(exported.data,merge.preset(null,[preset],'standalone').data);
  assert.deepEqual(exported.data.prompts.filter(row=>row.marker).map(row=>row.identifier),merge.markerIds);
  for (const [key,value] of Object.entries(sample)) {
    if (key!=='format') assert.deepEqual(companion.parse(JSON.stringify({format:sample.format,[key]:value}))[key],value);
  }
});

const nativeItem=()=>({name:'Harbor',data:{prompts:[{identifier:0,content:'Wind'},{identifier:'00',content:'Other'}],
  prompt_order:[{character_id:'0',order:[{identifier:'0'},{identifier:'00'}]}],
  openai_token_limit_parameter:'max_completion_tokens',
  extensions:{regex_scripts:[{id:'0',scriptName:'Sky',findRegex:'/sky/',replaceString:'mist',disabled:true,vendor:true}]},
  regex_scripts:[{id:'00',scriptName:'Wind',findRegex:'/wind/'}]},
  globalRegexRefs:['extensions.regex_scripts:0','regex_scripts:0']});
const readers=[workshop,companion];
test('v2 presets exclude vendor request overrides and restore them only from the original on disk',()=>{
  const core=native.TAChatPresets;
  const overrides={include_body:'api_key: QA_LOCAL_FICTITIOUS_ONLY',exclude_body:['QA_LOCAL_FICTITIOUS_ONLY']};
  const stable={u:0,body:'Story',bodyText:'Keep'};
  const raw={prompts:[],extensions:{stable,vendor:{openai:overrides}}};
  const {preset,stripped}=core.importNativePreset(raw);
  assert.equal(stripped.length,2);
  const file=core.exportNativePreset(preset,{excludeUnsafeExtensions:true});
  const source=workshop.serialize({chatPresets:[{name:'Local',data:file}]});
  assert.doesNotMatch(source,/QA_LOCAL_FICTITIOUS_ONLY|include_body|exclude_body/);
  for(const reader of readers){
    const incoming=reader.parse(source).chatPresets[0].data;
    assert.deepEqual(incoming.extensions.stable,stable);
    const restored=reader.restorePresetDeviceFields(raw,incoming);
    assert.deepEqual(restored.extensions.vendor.openai,overrides);
    assert.deepEqual(incoming.extensions.vendor.openai,{});
    assert.throws(()=>reader.restorePresetDeviceFields(file,raw),{code:'invalid-preset'});
  }
});

test('first card smoke accepts valid SillyTavern versions from 1.20.2 onward',()=>{
  for(const version of ['1.20.2','1.20.3','1.20.10','1.21.0','2.0.0','1.20.2+local.3','1.20.3-rc.0'])
    assert.equal(supportsTavern(version),true,version);
  for(const version of ['1.20.1','1.20.2-rc.1','1.19.99','0.21.3','1.20','01.20.3','1.20.03','1.21.0-01','1.21.0+','1.21.0.2','v1.20.3',null,2])
    assert.equal(supportsTavern(version),false,String(version));
});

for(const [index,reader] of readers.entries()){
  const side=index?'companion':'workshop';
  const pem='-----BEGIN PRIVATE KEY-----fixture';
  test(side+' restores only local device fields, including masked PEM, by native row identity',()=>{
    const local={api_key:'local',proxy_password:'local',reverse_proxy:'proxy',custom_include_headers:'header',
      chat_completion_source:'custom',custom_model:'model',custom_include_body:'body',custom_exclude_body:'exclude',
      vertexai_region:'region',vertexai_express_project_id:0,azure_deployment_name:'deployment',workers_ai_account_id:'account',
      additional_parameters:{custom:{headers:['private']}},custom_provider_state:{active:{provider:{id:'private'}}}};
    const original={...local,openai_token_limit_parameter:'auto',
      prompts:[{identifier:0,token:'a',content:'old'},{identifier:'00',content:pem}],
      prompt_order:[{character_id:'0',order:[{identifier:'0',password:'b'},{identifier:'00',secret:'c'}]},
        {character_id:'00',order:[],headers:{local:true}}],
      extensions:{vendor:{rows:[[pem],{key:'keep',model:'old'}]},oldOnly:true}};
    const incoming={openai_token_limit_parameter:'max_completion_tokens',
      prompts:[{identifier:'00',content:''},{identifier:'0',content:'new'}],
      prompt_order:[{character_id:'00',order:[]},{character_id:0,order:[{identifier:'00'},{identifier:0}]}],
      extensions:{vendor:{rows:[[''],{key:'keep'}]},newOnly:0}};
    const before=structuredClone([original,incoming]);
    const result=reader.restorePresetDeviceFields(original,incoming);
    assert.deepEqual(result,{...local,...incoming,
      prompts:[{identifier:'00',content:pem},{identifier:'0',content:'new',token:'a'}],
      prompt_order:[{character_id:'00',order:[],headers:{local:true}},
        {character_id:0,order:[{identifier:'00',secret:'c'},{identifier:0,password:'b'}]}],
      extensions:{vendor:original.extensions.vendor,newOnly:0}});
    result.custom_provider_state.active.provider.id='changed';
    assert.deepEqual([original,incoming],before);
  });
  test(side+' refuses uncertain device matches, removed rows, untrusted originals and injected credentials',()=>{
    const restore=reader.restorePresetDeviceFields;
    const original=nativeItem().data;
    original.prompt_order[0].order[0].api_key='local';
    const duplicate=structuredClone(original);
    duplicate.prompt_order[0].order.push({identifier:0});
    const unchanged=nativeItem().data;
    unchanged.prompt_order[0].order.push({identifier:0});
    assert.deepEqual(restore(duplicate,unchanged),duplicate);
    unchanged.prompt_order[0].order.reverse();
    const vendor={prompts:[],extensions:{rows:[{nested:[pem]}]}};
    for(const edit of [{prompts:[]},{prompts:[],extensions:{rows:[{nested:['changed']}]}}])
      assert.throws(()=>restore(vendor,edit),{code:'unalignable-device-fields'});
    const removed=nativeItem().data;
    removed.prompt_order[0].order.shift();
    for(const [prior,next] of [[original,removed],[original,{prompts:[]}],[duplicate,unchanged],
      [{prompts:[{identifier:0,password:'x'}]},{prompts:[{identifier:'00'}]}],
      [{prompts:[{}]},removed],[original,{...removed,api_key:'incoming'}],
      [{prompts:[]},{prompts:[],extensions:{custom_provider_state:{}}}],
      [{prompts:[]},{prompts:[{identifier:0,content:pem}]}]])
      assert.throws(()=>restore(prior,next),{code:'invalid-preset'});
  });
  test(side+' counts restored UTF-8 device fields against the inclusive 16 MiB native limit',()=>{
    const local={prompts:[],api_key:'界'},incoming={prompts:[],extra:'text'};
    local.api_key+='x'.repeat(reader.maxPresetBytes-Buffer.byteLength(JSON.stringify({...local,...incoming})));
    assert.equal(reader.jsonBytes(reader.restorePresetDeviceFields(local,incoming)),reader.maxPresetBytes);
    incoming.extra+='x';
    assert.throws(()=>reader.restorePresetDeviceFields(local,incoming),{code:'size'});
  });
}

test('only native presets require a v2 companion and references never duplicate regex bodies',()=>{
  assert.deepEqual(workshop.create({...assets,chatPresets:[]}),sample);
  assert.equal(Object.hasOwn(sample,'minCompanionVersion'),false);
  const item=nativeItem(),value={chatPresets:[item]},source=workshop.serialize(value);
  const expected={format:'quilvori.st-pack.v2',minCompanionVersion:'1.16.5',chatPresets:[item]};
  assert.deepEqual(workshop.create(value),expected);
  assert.equal(source.split('/sky/').length,2);
  const mixed=workshop.serialize({...assets,...value});
  for(const reader of readers){
    assert.deepEqual(reader.parse(source),expected);
    assert.deepEqual(reader.parse(mixed),{...sample,...expected});
    for(const version of [undefined,1,null,'','1.16','1.16.5-alpha','01.16.5','1.16.05'])
      assert.throws(()=>reader.parse(JSON.stringify({...expected,minCompanionVersion:version})));
    for(const version of ['1.16.6','1.17.0','2.0.0','1.100.0'])
      assert.throws(()=>reader.parse(JSON.stringify({...expected,minCompanionVersion:version})),{code:'upgrade-required'});
    for(const fields of [{chatPresets:[]},{minCompanionVersion:'1.16.5'},{chatPresets:[item]}])
      assert.throws(()=>reader.parse(JSON.stringify({...sample,...fields})));
    assert.throws(()=>reader.parse(JSON.stringify({...expected,chatPresets:[]})));
  }
  const sandbox={TextEncoder,TextDecoder,structuredClone};
  vm.runInNewContext(readFileSync(new URL('../extensions/quilvori-story/pack.js',import.meta.url),'utf8'),sandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.TAStPack.parse(source))),expected);
  assert.deepEqual(Object.keys(sandbox).sort(),['TAStPack','TextDecoder','TextEncoder','structuredClone']);
});

test('both decoders reject hidden connection data, malformed references and cross-list target collisions',()=>{
  const rejectNative=(item,other={},code)=>{
    const doc={...workshop.create({chatPresets:[nativeItem()]}),...other,chatPresets:[item]};
    for(const reader of readers)assert.throws(()=>reader.parse(JSON.stringify(doc)),code?{code}:Error);
  };
  const item=nativeItem(),data=item.data;
  for(const key of ['api_key','reverse_proxy','headers','custom_model','vertexai_region','vertexai_express_project_id',
    'azure_deployment_name','workers_ai_account_id','additional_parameters','custom_provider_state','__proto__','constructor','prototype',
    'include_body','exclude_body','includeBody','excludeBody','vendor_include_body','vendorExcludeBody']){
    const dirty={...item,data:{...data,vendor:[{[key]:{body:'LOCAL_ONLY'}}]}};
    rejectNative(dirty,{},'invalid-preset');
    assert.throws(()=>workshop.serialize({chatPresets:[dirty]}),{code:'invalid-preset'});
  }
  for(const field of ['extra','__proto__','prototype','constructor'])rejectNative({...item,[field]:{}});
  for(const bad of [null,[],{}, {...data,prompts:[{identifier:0},{identifier:'0'}]},
    {...data,content:'-----BEGIN PRIVATE KEY-----'}, {...data,prompt_order:[{character_id:0}]}])
    rejectNative({...item,data:bad});
  for(const name of ['../out','NUL','a/b','foo.','__proto__'])rejectNative({...item,name});
  rejectNative({...item,name:'E\u0301CHO'},{promptPresets:workshop.create({presets:[{...preset,name:'écho'}]}).promptPresets},'duplicate');
  for(const refs of [null,{},'regex_scripts:0',['regex_scripts:00'],['other:0'],['regex_scripts:1'],['extensions.regex_scripts:-1'],
    ['regex_scripts:0','regex_scripts:0'],[data.regex_scripts[0]],['regex_scripts:0\n'],[0]]){
    rejectNative({...item,globalRegexRefs:refs});
  }
  for(const rule of [{findRegex:''},{findRegex:2},{findRegex:'x',disabled:1},{findRegex:'x',placement:['bad']}])
    rejectNative({...item,data:{...data,regex_scripts:[rule]}});
  rejectNative(item,{regexScripts:TAFormats.regexToExport([{id:0,scriptName:'Same',findRegex:'/sky/',replaceString:'mist'}])},'duplicate');
  rejectNative(item,{regexScripts:TAFormats.regexToExport([{id:'other',scriptName:'Copy',findRegex:'/wind/'}])},'duplicate');
});

test('native references validate the first nonempty regex name used by the workshop',()=>{
  const doc=workshop.create({chatPresets:[nativeItem()]});
  const rule=doc.chatPresets[0].data.regex_scripts[0];
  for(const reader of readers){
    Object.assign(rule,{scriptName:'',name:'   '});
    assert.throws(()=>reader.parse(JSON.stringify(doc)),{code:'invalid-preset'});
    rule.scriptName='Wind'; // A valid primary name takes precedence over the blank alias.
    assert.deepEqual(reader.parse(JSON.stringify(doc)),doc);
    Object.assign(rule,{scriptName:'',name:'Wind'});
    assert.deepEqual(reader.parse(JSON.stringify(doc)),doc);
    rule.name='';
    assert.deepEqual(reader.parse(JSON.stringify(doc)),doc);
  }
});

test('v2 counts native presets in both limits and measures the actual ST save and formatted file at 16 MiB',t=>{
  const item={name:'Harbor',data:{prompts:[]}};
  const rows=Array.from({length:4095},(_,i)=>({...item,name:String(i)}));
  const assets={chatPresets:rows,presets:[preset]};
  const limit=workshop.create(assets);
  const full=workshop.serialize({chatPresets:[item]}).padEnd(256*1024*1024,' ');
  for(const reader of readers){
    assert.equal(reader.parse(JSON.stringify(limit)).chatPresets.length,4095);
    assert.throws(()=>reader.parse(JSON.stringify({...limit,chatPresets:[...rows,item]})),{code:'size'});
    assert.equal(reader.maxBytes,256*1024*1024);
    assert.deepEqual(reader.parse(full).chatPresets,[item]);
    assert.throws(()=>reader.parse(full+' '),{code:'size'});
  }
  assert.throws(()=>workshop.serialize({...assets,chatPresets:[...rows,item]}),{code:'size'});
  const max=16*1024*1024,name='海岸',presetData={...nativeItem().data,vendor:Array(10000).fill({rows:[0,'00',null]}),tail:'海'};
  presetData.tail+='a'.repeat(max-Buffer.byteLength(JSON.stringify(presetData)));
  const sizes={compact:Buffer.byteLength(JSON.stringify(presetData)),
    request:Buffer.byteLength(JSON.stringify({apiId:'openai',name,preset:presetData})),
    formatted:Buffer.byteLength(JSON.stringify(presetData,null,4))};
  assert.equal(sizes.compact,max);
  assert.ok(sizes.request>max && sizes.formatted>sizes.request);
  t.diagnostic(JSON.stringify({...sizes,requestRatio:sizes.request/max,formattedRatio:sizes.formatted/max}));
  const source=workshop.serialize({chatPresets:[{name,data:presetData}]});
  for(const reader of readers){
    assert.equal(reader.maxPresetBytes,max);
    assert.deepEqual(reader.presetSizes(name,presetData),sizes);
    assert.equal(reader.parse(source).chatPresets[0].data.tail.length,presetData.tail.length);
    assert.throws(()=>reader.parse(source.replace('"tail":"海','"tail":"海a')),{code:'size'});
  }
  presetData.tail+='a';
  assert.throws(()=>workshop.create({chatPresets:[{name,data:presetData}]}),{code:'size'});
});

test('a V3-only input keeps its authored data and gets a V2 edition for older clients',()=>{
  const v3={...card,spec:'chara_card_v3',spec_version:'3.0',data:{...card.data,group_only_greetings:['Welcome']}};
  const doc=workshop.create({files:[{path:'characters/Mara.png',bytes:png(v3)}]});
  const variants=TAPng.cardVariants(companion.bytes(doc.character));
  assert.deepEqual(variants.ccv3,v3);
  assert.deepEqual(variants.chara.data,v3.data);
  const disabled=workshop.create({presets:[{name:'Off',blocks:[],disabledIdentifiers:[0]}]});
  assert.equal(disabled.promptPresets[0].data.prompts.filter(row=>row.marker).length,9);
  assert.deepEqual(companion.parse(JSON.stringify(disabled)),disabled);
});

function reject(change,code) {
  const doc=structuredClone(sample);
  change(doc);
  for (const pack of [workshop,companion]) {
    assert.throws(()=>pack.parse(JSON.stringify(doc)),code?{code}:Error,String(change));
  }
}
test('native targets reject traversal, control characters, reserved devices and ambiguous replacements',()=>{
  for (const name of ['../root','a\\b','C:temp','LPT1','COM².bin','CONIN$','NUL.txt','aux .json',' .',' a ','.hidden',
    'a\u0001','a\u007f','a\u009f','a\uD800','*','x?y','a"b','bad|target','x'.repeat(251)]) {
    reject(p=>{p.worldBooks[0].name=name;},'invalid-name');
  }
  reject(p=>{p.character.stem='..';});
  reject(p=>{p.expressions[0].character='a/b';});
  reject(p=>{p.expressions[0].name='LPT1.png';});
  reject(p=>{p.quickReplySets[0].name='aux';});
  reject(p=>{p.promptPresets[0].name='../test';});
  reject(p=>{p.worldBooks[1].name='HARBOR';},'duplicate');
  reject(p=>{p.expressions.push({...p.expressions[0],name:'Joy.jpg'});},'duplicate');
  reject(p=>{p.regexScripts.push({...p.regexScripts[0],id:'0',scriptName:'Other'});},'duplicate');
  assert.throws(()=>workshop.create({files:[{path:'settings.json',bytes:encode({})}]}),{code:'invalid-layout'});
});

test('reject damaged metadata, unsafe fields and forged standalone settings before preview',()=>{
  for (const change of [
    p=>{p.format='unknown';},p=>{p.character=null;},p=>{p.worldBooks={};},p=>{p.settings={};},
    p=>{p.character.base64=pixel.toString('base64');},
    p=>{p.character.base64=Buffer.from(png({...card,data:{...card.data,name:'Other'}})).toString('base64');},
    p=>{const raw=workshop.bytes(p.character);raw[20]^=1;p.character.base64=Buffer.from(raw).toString('base64');},
    p=>{p.expressions[0].base64='AA?=';},p=>{p.expressions[0].mime='image/jpeg';},
    p=>{p.expressions[0].base64=Buffer.from('not a PNG').toString('base64');},
    p=>{p.worldBooks[0].data.entries=[];},p=>{p.worldBooks[0].data.entries[0].content=42;},
    p=>{p.regexScripts[0].id={};},p=>{p.regexScripts[0].placement=['scripts'];},
    p=>{p.quickReplySets[0].version=1;},p=>{p.quickReplySets[0].qrList[0].message=null;},
    p=>{p.quickReplySets[0].qrList[0].contextList=[JSON.parse('{"__proto__":{}}')];},
    p=>{p.quickReplySets[0].qrList[0].executeOnUser='yes';},
    p=>{p.promptPresets[0].data.prompts.pop();},p=>{p.promptPresets[0].data.proxy_password='private';},
    p=>{p.promptPresets[0].blocks[0].content='altered';},p=>{p.promptPresets[0].disabledIdentifiers=[false];},
  ]) reject(change);
  assert.throws(()=>companion.parse('{'));
  assert.throws(()=>workshop.create({}));
});

test('limits apply to the UTF-8 document including whitespace and the sum of all assets',()=>{
  assert.equal(workshop.maxBytes,256*1024*1024);
  assert.equal(companion.maxFiles,4096);
  assert.throws(()=>companion.parse(' '.repeat(workshop.maxBytes+1)),{code:'size'});
  const rows=Array.from({length:4096},(_,i)=>({name:String(i),data:{entries:{}}}));
  const full={format:workshop.format,worldBooks:rows};
  assert.equal(companion.parse(JSON.stringify(full)).worldBooks.length,4096);
  assert.throws(()=>companion.parse(JSON.stringify({...full,quickReplySets:[qr]})),{code:'size'});
  const source=JSON.stringify({format:workshop.format,worldBooks:[{name:'海岸',data:world}]});
  const limited={TAStBundle:{...bundle,maxBytes:Buffer.byteLength(source)},TAStSyncMerge:merge,TAStore:globalThis.TAStore,TextEncoder};
  vm.runInNewContext(readFileSync(new URL('../js/st-pack.js',import.meta.url),'utf8'),limited);
  assert.equal(limited.TAStPack.parse(source).worldBooks[0].name,'海岸');
  assert.throws(()=>limited.TAStPack.parse(source+' '),{code:'size'});
});

test('truncated sprites cannot be serialized or accepted for a replacement by either decoder',()=>{
  const broken=pixel.subarray(0,8);
  assert.throws(()=>workshop.serialize({files:[{path:'characters/Mara/joy.png',bytes:broken}]}),{code:'invalid-file'});
  reject(p=>{p.expressions[0].base64=broken.toString('base64');},'invalid-file');
});

test('preset export allows only public block and injection fields, including false and zero',()=>{
  const stSettings={system_prompt:false,injection_depth:0,injection_position:0,injection_order:0,
    forbid_overrides:false,injection_trigger:['normal','continue']};
  const block={id:0,name:'Body',role:'system',kind:'custom',content:'Text',enabled:false,stOrderOmitted:false,stIdentifier:0};
  const input={...block,workSource:{characterName:'PRIVATE'},path:'PRIVATE',
    stSettings:{...stSettings,api_key:'PRIVATE',workSource:{bookId:'PRIVATE'}}};
  const source=workshop.serialize({presets:[{...preset,blocks:[input],disabledIdentifiers:[]}]});
  assert.ok(!source.includes('PRIVATE'));
  const [result]=companion.parse(source).promptPresets;
  assert.deepEqual(result.blocks,[{...block,stSettings}]);
  const native=result.data.prompts.find(row=>row.identifier==='0');
  assert.equal(native.enabled,false);
  for (const [key,value] of Object.entries(stSettings)) assert.deepEqual(native[key],value);
  assert.equal(input.stSettings.api_key,'PRIVATE');
});

test('both decoders normalize decimal Quick Reply IDs and reject values that poison the next allocation',()=>{
  const set={...qr,idIndex:'0',qrList:[{...qr.qrList[0],id:'0'}]};
  const source=JSON.stringify({format:workshop.format,quickReplySets:[set]});
  for (const api of [workshop,companion]) {
    const [parsed]=api.parse(source).quickReplySets;
    assert.equal(parsed.qrList[0].id,0);
    assert.equal(parsed.idIndex,0);
    assert.equal(Math.max(parsed.idIndex,...parsed.qrList.map(row=>row.id))+2,2);
  }
  assert.equal(workshop.create({quickReplySets:[set]}).quickReplySets[0].qrList[0].id,0);
  assert.equal(set.qrList[0].id,'0');
  for (const id of [undefined,null,NaN,'reply-A','-1','',false,'2e1','1.5',-1,Number.MAX_SAFE_INTEGER,'9007199254740992']) {
    reject(p=>{p.quickReplySets[0].qrList[0].id=id;});
  }
  reject(p=>{p.quickReplySets[0].qrList.push({...qr.qrList[0],id:'00'});});
  reject(p=>{p.quickReplySets[0].idIndex=Number.MAX_SAFE_INTEGER;});
});

test('mixed iTXt and tEXt editions yield identical native ST bytes on export and direct receipt',()=>{
  const v3={...card,spec:'chara_card_v3',spec_version:'3.0',
    data:{...card.data,description:'Latest edition',group_only_greetings:['Welcome']}};
  const metadata=Buffer.concat([Buffer.from('iTXtccv3\0\0\0\0\0'),Buffer.from(encode(v3).toString('base64'))]);
  const number=n=>{const out=Buffer.alloc(4);out.writeUInt32BE(n);return out;};
  const original=png(card);
  const mixed=Buffer.concat([original.subarray(0,-12),number(metadata.length-4),metadata,number(TAPng.crc32(metadata)),original.subarray(-12)]);
  const source=workshop.serialize({files:[{path:'characters/Mara.png',bytes:mixed}]});
  const raw=JSON.parse(source);
  raw.character.base64=mixed.toString('base64');
  const expected=TAPng.writeCardVariants(mixed,{});
  for (const api of [workshop,companion]) for (const input of [source,JSON.stringify(raw)]) {
    const bytes=api.bytes(api.parse(input).character);
    assert.deepEqual(bytes,expected);
    const chunks=TAPng.checkedChunks(bytes).filter(chunk=>chunk.type==='tEXt');
    const native=chunks.map(chunk=>Buffer.from(chunk.data).toString('latin1').split('\0'));
    assert.deepEqual(native.map(([key])=>key),['chara','ccv3']);
    assert.deepEqual(JSON.parse(Buffer.from(native[1][1],'base64')),v3);
    assert.deepEqual(api.cardData(bytes),v3);
  }
});

test('live status travels through both PNG editions, native world info and regex without editor receipts',()=>{
  const context=vm.createContext({structuredClone});
  vm.runInContext(readFileSync(new URL('../js/text-analysis.js',import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),context);
  const builder=context.TAStatusBuilder, spec=builder.createLivePreset('rpg');
  const {worldEntry,rules,regexScript,greetingBlock,promptRule}=builder.compileStatusBar(spec);
  const script={id:0,...structuredClone(regexScript)};
  const entry={...structuredClone(worldEntry),id:'0',stUid:0,workSource:{statusBar:true,bookId:0,characterId:'0'}};
  const world={id:0,name:'Camp',entries:[entry]};
  const character={id:'0',name:'Guide',description:'Trail keeper',first_mes:'Dawn\n\n'+greetingBlock,post_history_instructions:promptRule,
    embeddedBookId:'0',stMetadata:{extensions:{vendor:{zero:0},regex_scripts:[script]}},
    statusBar:{version:1,spec,scriptId:'0',bookId:0,worldEntryId:'0',written:{first_mes:greetingBlock},writeWorldEntry:true}};
  const before=JSON.stringify({character,world,script});
  const records=bundle.plan({regexScripts:[script]},character,world,
    {name:'Guide',packs:[],expressions:[],quickReplies:[],worldFile:true,regexScripts:['0']});
  const files=records.filter(r=>!r.script).map(r=>({path:r.path,bytes:r.card?
    png(TAFormats.characterToCard(r.card,r.book)):encode(TAFormats.bookToWorldInfo(r.world))}));
  const source=workshop.serialize({files,regex:TAFormats.regexToExport(records.filter(r=>r.script).map(r=>r.script))});
  const parsed=companion.parse(source);
  assert.deepEqual(parsed,workshop.parse(source));
  assert.equal(parsed.regexScripts[0].id,0);
  assert.match(parsed.regexScripts[0].replaceString,/class="qv-badge"/);
  const info=parsed.worldBooks[0].data.entries[0];
  assert.deepEqual([info.constant,info.disable,info.content,info.depth],[true,false,rules,4]);
  assert.doesNotMatch(source,/"(?:workSource|statusBar|worldEntryId|written)":/);
  const {chara,ccv3}=TAPng.cardVariants(companion.bytes(parsed.character));
  for(const variant of [chara,ccv3]){
    const data=variant.data;
    assert.equal(data.first_mes,character.first_mes);
    assert.equal(data.post_history_instructions,promptRule);
    assert.equal(data.character_book.entries[0].content,rules);
    assert.equal(data.character_book.entries[0].constant,true);
    assert.deepEqual(data.extensions.vendor,{zero:0});
    assert.equal(data.extensions.regex_scripts[0].findRegex,regexScript.findRegex);
    assert.doesNotMatch(JSON.stringify(variant),/"(?:workSource|statusBar|worldEntryId|written)":/);
    const inferred=context.TAStatusLive.inferSpecFromText(data.first_mes);
    assert.equal(inferred.fields.length,spec.fields.length);
    assert.equal(context.TAStatusLive.parseStatusBlock(data.first_mes,inferred).warnings.length,0);
  }
  assert.equal(JSON.stringify({character,world,script}),before);
});

test('an adopted card with LF or CRLF receives each pending status block exactly once',async()=>{
  const env=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder});
  for (const name of ['formats','store','library-actions','entry-impact','text-analysis','authoring-preview','ai-tasks','creation']) {
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  }
  env.TAStBundle=bundle;
  env.TACharacterEditor={makeCardPng:value=>png(env.TAFormats.characterToCard(value))};
  const status=structuredClone(env.TAStatusAI.example);
  const compiled=env.TAStatusBuilder.compileStatusBar(status.status);
  for (const nl of ['\n','\r\n']) {
    const lib=env.TAStore.emptyLibrary();
    const block=text=>('Original\n\n'+text).replaceAll('\n',nl);
    const character={name:'Keeper',description:'Description',first_mes:block(compiled.greetingBlock),
      post_history_instructions:block(compiled.promptRule)};
    const plan=(kind,result)=>({...env.NIJANAI.proposal(lib,'create:'+kind,result),batchId:0,result});
    const plans=[plan('character',{character}),plan('status',status)];
    env.NIJANAI.commit(lib,plans[0]);
    const original=JSON.stringify([lib,plans]);
    const {assets}=await env.TACreationBundle.transfer(lib,plans,'0',s=>s);
    const result=workshop.create(assets);
    const data=workshop.cardData(workshop.bytes(result.character)).data;
    assert.equal(data.first_mes,character.first_mes);
    assert.equal(data.post_history_instructions,character.post_history_instructions);
    assert.equal(data.extensions.regex_scripts.length,1);
    assert.equal(result.regexScripts.length,1);
    assert.equal(JSON.stringify([lib,plans]),original);
  }
});

test('v1 keeps optional expression settings and character set bindings identical in both readers and omits them from old exports',()=>{
  const legacy = workshop.serialize(assets);
  const extra = {expressionConfig:{customLabels:['serene','雨'],folderOverride:'Mara',fallbackExpression:'joy',filterAvailable:false},
    quickReplyBindings:{enableExtension:true,sets:['Signal']}};
  const source=workshop.serialize({...assets,...extra});
  for (const reader of [workshop,companion]) {
    assert.deepEqual(reader.parse(legacy),sample);
    assert.deepEqual(reader.parse(source),{...sample,...extra});
    assert.equal(Object.hasOwn(reader.parse(legacy),'expressionConfig'),false);
    assert.equal(Object.hasOwn(reader.parse(legacy),'quickReplyBindings'),false);
    const result=reader.settings({},{...extra,avatar:'Mara 1.png'});
    assert.deepEqual(result.data.extension_settings.expressionOverrides,[{name:'Mara 1',path:'Mara'}]);
    assert.deepEqual(result.data.extension_settings.quickReplyV2.characterConfigs['Mara 1.png'].setList,[{set:'Signal',isVisible:true}]);
    assert.deepEqual(reader.deriveCustomExpressions(['SADNESS-1.png','BLUE.2.webp']),['blue']);
  }
  assert.equal(workshop.serialize(assets),legacy);
});

test('both decoders reject unbound settings, unsafe names and malformed or oversized config in v1 packs',()=>{
  for (const value of [null,[],1,'yes',{customLabels:1},{customLabels:[null]},{filterAvailable:1},
    {api:1},{avatar:'Other.png'},{filterAvailable:null},{fallbackExpression:false},JSON.parse('{"__proto__":{}}')]) {
    reject(p=>{p.expressionConfig=value;});
  }
  for (const value of [null,false,[],{}, {sets:'Signal'},{sets:[]},{sets:[1]},
    {enableExtension:'true',sets:['Signal']},{sets:['Signal'],avatar:'Mara.png'},JSON.parse('{"constructor":{},"sets":["Signal"]}')]) {
    reject(p=>{p.quickReplyBindings=value;});
  }
  for (const name of ['','  ','A/B','x\\y','NUL','..','a\u001f','bad?','x.','.hidden','a\u0090','\uD800','constructor',
    'prototype','__proto__','toString','x'.repeat(256),'云'.repeat(86)]) {
    reject(p=>{p.expressionConfig={customLabels:[name]};},'invalid-name');
    reject(p=>{p.expressionConfig={folderOverride:name};},'invalid-name');
    reject(p=>{p.expressionConfig={fallbackExpression:name};},'invalid-name');
    reject(p=>{p.quickReplyBindings={sets:[name]};},'invalid-name');
  }
  reject(p=>{p.expressionConfig={customLabels:Array(4097).fill('tone')};},'size');
  reject(p=>{p.quickReplyBindings={sets:Array(4097).fill('Signal')};},'size');
  reject(p=>{p.quickReplyBindings={sets:['S'.repeat(251)]};},'invalid-name');
  reject(p=>{p.expressionConfig={folderOverride:'Missing'};},'invalid-layout');
  reject(p=>{p.quickReplyBindings={sets:['Missing']};},'invalid-layout');
  reject(p=>{delete p.character;p.quickReplyBindings={sets:['Signal']};});
  reject(p=>{delete p.character;p.expressionConfig={folderOverride:'Mara'};});
  assert.throws(()=>workshop.serialize({...assets,expressionConfig:Object.create({customLabels:['X']})}),{code:'invalid-file'});
});

test('the original v1.10.0 main marker and numeric native identifiers import without accepting forged preset data',()=>{
  const current=workshop.create({presets:[{name:'Original',blocks:[
    {id:'main',name:'Voice',content:'Keep my main prompt.'},
    {id:'workshop',stIdentifier:0,content:'Keep zero.'},
    {id:'off',stIdentifier:7,content:'Disabled',enabled:false,stOrderOmitted:true},
  ]}]});
  const legacy=structuredClone(current), value=legacy.promptPresets[0].data;
  value.prompts.find(row=>row.identifier==='main').marker=true;
  for (const row of [...value.prompts,...value.prompt_order[0].order]) {
    if (['0','7'].includes(row.identifier)) row.identifier=Number(row.identifier);
  }
  for (const api of [workshop,companion]) {
    const source=JSON.stringify(legacy);
    const decoded=api.parse(source);
    assert.deepEqual(decoded,current);
    assert.equal(api.preset(null,decoded.promptPresets,'standalone').data.prompts[0].content,'Keep my main prompt.');
    for (const mutate of [
      data=>{data.extra=true;},
      data=>{data.prompts[0].content='Tampered';},
      data=>{data.prompt_order[0].order.find(row=>row.identifier===0).identifier='0';},
    ]) {
      const bad=JSON.parse(source);
      mutate(bad.promptPresets[0].data);
      assert.throws(()=>api.parse(JSON.stringify(bad)),{code:'invalid-preset'});
    }
    assert.throws(()=>api.parse(JSON.stringify({...legacy,expressionConfig:{customLabels:['calm']}})),{code:'invalid-preset'});
  }
});
