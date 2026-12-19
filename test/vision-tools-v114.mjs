import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const pixel={mimeType:'image/png',width:1,height:1,
  data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA/gAAAAASUVORK5CYII='};
const description='林微头戴银色发簪，身披浅青斗篷。';
const prompt={positivePrompt:'silver hairpin, teal cloak',negativePrompt:'blur',styleNotes:'淡彩',appearanceAnchors:['银色发簪']};
const appearance={summary:'苏岚的衣着',appearanceText:'深蓝斗篷，衣摆绣雾港的潮纹。',tags:['斗篷','潮纹']};
const finding={dimension:'斗篷',cardText:'浅青斗篷',imageObservation:'深蓝斗篷',status:'conflict',suggestion:'核对斗篷颜色'};
const consistency={summary:'斗篷颜色不同。',findings:[finding]};
function fixture() {
  const stored={active:'main',profiles:[
    {id:'main',name:'雾港',config:{providerId:'openai',protocol:'chat',model:'global'}},
    {id:'vision',name:'画稿',config:{protocol:'anthropic',baseUrl:'https://example.invalid/v1',model:'claude-vision',key:'synthetic-vision-value'}},
  ]};
  const calls=[], replies=[], writes=[];
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,AbortController,setTimeout,clearTimeout,
    TextEncoder,TextDecoder,URL,atob,btoa,Uint8Array,
    localStorage:{getItem:key=>key==='nijan-model'?JSON.stringify(stored):null,setItem:key=>writes.push(key)},
    fetch:async(_url,{body})=>{
      calls.push(JSON.parse(body));
      assert.ok(replies.length,'unexpected vision request');
      return Response.json({content:[{type:'text',text:replies.shift()}],stop_reason:'end_turn'});
    }});
  for(const module of ['formats','store','context-tools','authoring-preview','organize','pair-review','work-outcomes',
    'ai-tasks','creative-dialogue','creation-output','creation-records','writing-references','model-providers','model'])
    vm.runInContext(read('js/'+module+'.js'),env,{filename:module});
  return {env,core:env.TAVisionCard,model:env.NIJANModel,ai:env.NIJANAI,calls,replies,writes};
}

test('vision prompts keep the editorial role, select the image engine locally and omit unrelated work',()=>{
  const {core,ai}=fixture();
  for (const [providerId,model,engine,promptStyle] of [
    ['novelai','nai-diffusion-5-full','NovelAI','novelai_tags'],
    ['gemini','gemini-image','Gemini','natural_language'],
    ['vertexai','gemini-image','Gemini','natural_language'],
    ['openai','gpt-image-1','OpenAI Images','natural_language'],
    ['sdwebui','local','Stable Diffusion','weighted_tags'],
    ['siliconflow','black-forest-labs/FLUX.1-dev','FLUX','weighted_tags'],
    ['comfyui','','ComfyUI','weighted_tags'],
  ]) {
    const input={providerId,model,key:'omit',baseUrl:'omit',description,notes:'omit'};
    assert.deepEqual(plain(core.toolInput('vision:prompt',input)),{engine,promptStyle});
  }
  assert.deepEqual(plain(core.toolInput('vision:appearance',{description,personality:'omit'})),{});
  assert.deepEqual(plain(core.toolInput('vision:consistency',{description,name:'omit',source:'omit'})),{description});
  assert.throws(()=>core.toolInput('vision:consistency',{description:'  '}));
  for (const [task,role] of [['vision:prompt','概念美术指导'],['vision:appearance','首席美术编辑'],['vision:consistency','视觉监修编辑']]) {
    const prose=ai.prompt(task,{});
    assert.match(prose,/叙翎集.*虚构故事.*互动角色卡创作编辑助手/);
    assert.ok(prose.includes(role));
  }
  assert.match(ai.prompt('vision:prompt'),/线稿.*主光源.*构图.*外貌.*面料.*适配/);
  assert.match(ai.prompt('vision:appearance'),/气场.*发质.*眼型.*体态.*刺绣/);
  assert.match(ai.prompt('vision:consistency'),/missing_in_image/);
});

test('each visual result requires all fields, rejects hidden data and verifies original quoted evidence',()=>{
  const {ai,core}=fixture(), context={description};
  for (const [task,output] of [['vision:prompt',prompt],['vision:appearance',appearance],['vision:consistency',consistency]]) {
    assert.deepEqual(plain(ai.validate(task,output,context)),output);
    for (const key of Object.keys(output)) {
      const missing={...output}; delete missing[key];
      assert.throws(()=>ai.validate(task,missing,context));
      assert.throws(()=>ai.validate(task,{...output,[key]:true},context));
    }
    for (const invalid of [null,[],{...output,source:'omit'},{...output,status:'needs_input'}])
      assert.throws(()=>ai.validate(task,invalid,context));
  }
  for (const patch of [{positivePrompt:''},{negativePrompt:0},{appearanceAnchors:[null]},{styleNotes:'data:image/png;base64,aA=='}])
    assert.throws(()=>core.validateTool('vision:prompt',{...prompt,...patch}));
  for (const patch of [{tags:'单色'},{tags:[1]},{appearanceText:'  '},{appearanceText:'x'.repeat(65537)}])
    assert.throws(()=>core.validateTool('vision:appearance',{...appearance,...patch}));
  for (const patch of [{status:'unknown'},{cardText:'不存在的原文'},{dimension:null},{id:0},{suggestion:''},{imageObservation:[]}])
    assert.throws(()=>ai.validate('vision:consistency',{...consistency,findings:[{...finding,...patch}]},context));
  const findings=[{...finding,status:'match',suggestion:''},{...finding,status:'missing_in_image'}];
  assert.deepEqual(plain(ai.validate('vision:consistency',{...consistency,findings},context).findings),findings);
  assert.throws(()=>core.validateTool('vision:other',{}));
});

test('one-off image tasks send one image on the selected profile, with no Claude cache or image data in task history',async()=>{
  const {model,calls,replies,writes}=fixture();
  await model.ready;
  const options={images:[pixel],profileId:'vision'};
  for (const [task,input,wire,output] of [
    ['vision:prompt',{providerId:'novelai',model:'local-only'},{engine:'NovelAI',promptStyle:'novelai_tags'},prompt],
    ['vision:appearance',{name:'local-only'},{},appearance],
    ['vision:consistency',{description:description.repeat(130),extra:'local-only'},{description:description.repeat(130)},consistency],
  ]) {
    const n=calls.length;
    await assert.rejects(model.runTask(task,input,{profileId:'vision'}));
    await assert.rejects(model.runTask(task,input,{...options,images:[{...pixel,mimeType:'image/svg+xml'}]}));
    assert.equal(calls.length,n);
    replies.push(JSON.stringify(output));
    assert.deepEqual(plain(await model.runTask(task,input,options)),output);
    assert.equal(calls.length,n+1);
    const body=calls.at(-1), content=body.messages[0].content;
    assert.equal(body.model,'claude-vision');assert.equal(content.length,2);
    assert.equal(content[0].type,'image');assert.equal(content[0].source.data,pixel.data);
    assert.deepEqual(JSON.parse(content[1].text),wire);
    assert.doesNotMatch(JSON.stringify(body),/cache_control|local-only|synthetic-vision-value/);
    const history=JSON.stringify(model.history());
    assert.ok(!history.includes(pixel.data));assert.doesNotMatch(history,/synthetic-vision-value/);
    replies.push(JSON.stringify({...output,unknown:true}));
    await assert.rejects(model.runTask(task,input,options));
    assert.equal(model.history().at(-1).status,'error');
  }
  assert.equal(model.profiles().find(row=>row.active).id,'main');
  assert.deepEqual(writes,[]);
});

test('appearance references can be pinned verbatim and card filling observes locks, revisions and mixed zero IDs',()=>{
  const {env}=fixture(), {TAWritingReferences:refs,TAWritingSourceSession:session,TAExtractFields:fields}=env;
  const doc={...refs.fromText(appearance.summary,appearance.appearanceText,'appearance'),priority:'verbatim',targetSlot:'card:description'};
  const {changed:[saved]}=session.updateDocuments([],[{doc,category:'appearance'}]);
  const pin=session.select(saved,saved.parts.map(row=>row.key),saved);
  assert.equal(saved.category,'appearance');assert.equal(refs.pinText(pin),appearance.appearanceText);
  assert.equal(session.request([pin])[0].placeholder,'[[QV_PIN:1]]');
  const card={id:0,name:'林微',description}, proposed={description:appearance.appearanceText}, choices={description:{mode:'append'}};
  assert.deepEqual(plain(fields.patch({...card,lockedFields:['description']},proposed,choices)),{});
  assert.equal(fields.patch(card,proposed,choices).description,description+'\n\n'+appearance.appearanceText);
  assert.equal(fields.current([card],card),card);
  assert.equal(env.TAStore.byId([card],'0'),card);
  assert.throws(()=>fields.current([{...card,description:'新稿'}],card),/sync.staleWork/);
});

test('image navigation and vision tools register complete six-language labels',()=>{
  const rows={};
  for (const source of ['src/authoring/ai-extract-phrases.js','src/image/phrases.js'])
    vm.runInNewContext(read(source),{TAI18n:{add:(phrases,templates)=>Object.assign(rows,phrases,templates)}});
  for (const key of ['✦ AI 绘卷工坊','AI 绘卷与批量表情','看图反推生图提示词','精准外貌与穿搭档案拆解',
    '图文一致性核对','带修正词去绘卷重绘立绘','发给协同精修改卡文','标记为原文直插块']) assert.ok(rows[key],key);
  const tokens=value=>(value.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)||[]).sort();
  for (const [key,row] of Object.entries(rows)) {
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
    for (const value of Object.values(row)) {assert.ok(value.trim(),key);assert.deepEqual(tokens(value),tokens(row.zh),key);}
  }
});
