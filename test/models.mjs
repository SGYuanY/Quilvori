import assert from 'node:assert/strict';
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const context = { console, JSON, Object, Array, String, Number, Error, RegExp, URL, fetch: () => { throw new Error('no network'); } };
context.globalThis = context;
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(new URL('../js/model-providers.js',import.meta.url),'utf8'),context,{filename:'model-providers.js'});
vm.runInContext(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../js/model.js'), 'utf8'), context, { filename: 'model.js' });
const names = context.NIJANModel.modelsFromPayload({ data: [{ id: 'alpha' }, { id: 'beta' }] });
const alt = context.NIJANModel.modelsFromPayload({ models: [{ name: 'local' }] });
if (names.join(',') !== 'alpha,beta' || alt.join(',') !== 'local') {
  console.error('FAILED', names, alt);
  process.exit(1);
}
console.log('models payload ok');

const catalog = {models:[
  {name:'models/writer', supportedGenerationMethods:['countTokens','generateContent']},
  {name:'models/embed', supportedGenerationMethods:['embedContent']},
  {name:'models/disabled', supportedGenerationMethods:[]},
  {name:'models/writer'}, {name:'models/legacy'},
]};
assert.deepEqual(Array.from(context.NIJANModel.modelsFromPayload(catalog,'gemini')), ['writer','legacy']);
assert.deepEqual(Array.from(context.NIJANModel.modelsFromPayload({data:[{id:'models/writer'}]},'chat')), ['models/writer']);
console.log('Gemini model names and generation methods ok');

const providers=context.TAModelProviders;
// An independent endpoint table catches a provider accidentally borrowing a
// neighboring preset, including international vs. mainland service domains.
const endpoints={
  openai:'https://api.openai.com/v1',gemini:'https://generativelanguage.googleapis.com/v1beta',
  vertexai:'https://aiplatform.googleapis.com/v1',anthropic:'https://api.anthropic.com/v1',
  xai:'https://api.x.ai/v1',mistral:'https://api.mistral.ai/v1',groq:'https://api.groq.com/openai/v1',
  perplexity:'https://api.perplexity.ai',fireworks:'https://api.fireworks.ai/inference/v1',
  together:'https://api.together.xyz/v1',ai21:'https://api.ai21.com/studio/v1',cohere:'https://api.cohere.ai/v2',
  azure:'',cloudflare:'https://api.cloudflare.com/client/v4/accounts',
  deepseek:'https://api.deepseek.com/v1',moonshot:'https://api.moonshot.cn/v1',zai:'https://api.z.ai/api/paas/v4',
  zhipu:'https://open.bigmodel.cn/api/paas/v4',siliconflow:'https://api.siliconflow.cn/v1',minimax:'https://api.minimaxi.com/v1',
  dashscope:'https://dashscope.aliyuncs.com/compatible-mode/v1',ark:'https://ark.cn-beijing.volces.com/api/v3',
  openrouter:'https://openrouter.ai/api/v1',nanogpt:'https://nano-gpt.com/api/v1',chutes:'https://llm.chutes.ai/v1',
  electronhub:'https://api.electronhub.ai/v1',cometapi:'https://api.cometapi.com/v1',aimlapi:'https://api.aimlapi.com/v1',
  pollinations:'https://gen.pollinations.ai/v1',custom:'','custom-claude':'','custom-gemini':'',
  ollama:'http://localhost:11434/v1',lmstudio:'http://localhost:1234/v1',koboldcpp:'http://localhost:5001/v1',
  llamacpp:'http://localhost:8080/v1',vllm:'http://localhost:8000/v1',tabbyapi:'http://localhost:5000/v1',
};
const native={openai:'auto',gemini:'gemini',vertexai:'gemini',anthropic:'anthropic',cohere:'cohere',
  custom:'auto','custom-claude':'anthropic','custom-gemini':'gemini'};
const sources=['openai','claude','openrouter','ai21','makersuite','vertexai','mistralai','custom','cohere','perplexity','groq',
  'electronhub','chutes','nanogpt','deepseek','aimlapi','xai','pollinations','moonshot','fireworks','cometapi',
  'azure_openai','zai','siliconflow','workers_ai','minimax'];
assert.equal(new Set(providers.providers.map(p=>p.id)).size,providers.providers.length);
assert.deepEqual(Array.from(providers.providers,p=>p.stSource).filter(Boolean).sort(),sources.sort());
for(const name of sources)assert.equal(providers.getProvider(name).stSource,name);
assert.equal(providers.getProvider('__proto__'),undefined);
assert.deepEqual(Array.from(providers.groups,g=>g.id),['international','cloud','china','gateway','local']);
for(const [id,baseUrl] of Object.entries(endpoints)){
  const p=providers.getProvider(id),protocol=native[id] || 'chat';
  assert.equal(p.id,id);assert.equal(p.baseUrl,baseUrl,id);assert.equal(p.protocol,protocol,id);
  assert.equal(p.allowEmptyKey,baseUrl.startsWith('http://localhost:'),id);
  assert.ok(providers.groups.some(g=>g.id===p.group),id);
  const cfg={...providers.defaults,providerId:id,baseUrl:baseUrl || 'https://fixture.invalid',protocol,
    cloudflareAccountId:'fixture',azureDeployment:'writer',model:'writer',key:p.allowEmptyKey?'':'fixture-key'};
  assert.equal(providers.configured(cfg),true,id);
  const wire=protocol==='auto'?'responses':protocol;
  const root=id==='cloudflare'?baseUrl+'/fixture/ai/v1':id==='vertexai'?baseUrl+'/publishers/google':cfg.baseUrl;
  const suffix=id==='azure'?'/openai/deployments/writer/chat/completions?api-version=2024-10-21':
    ({gemini:'/models/writer:streamGenerateContent?alt=sse',anthropic:'/messages',cohere:'/chat',
      responses:'/responses',chat:'/chat/completions'})[wire];
  assert.equal(providers.requestUrl(cfg,wire),root+suffix,id);
  assert.equal(providers.requestUrl(cfg,wire,'models').includes('fixture-key'),false);
}
for(const region of ['global','us-central1','us-east5','europe-west4','asia-northeast1'])
  assert.ok(providers.vertexRegions.includes(region));
console.log(Object.keys(endpoints).length+' provider roots, protocols and all 26 SillyTavern source mappings verified');

for(const name of ['Authorization','PROXY-AUTHORIZATION','Content-Length','Host','api-key','Api_Key','X-Goog-Api-Key',
  'X-API-KEY','Cookie','Origin','Connection','Sec-Test','TE','Transfer-Encoding','constructor','__proto__','X-Header:',' X-Header','X-Bad\nValue']){
  assert.throws(()=>providers.validateHeaders([{name,value:'fixture'}]),{code:'invalid-header'},name);
}
for(const headers of [null,'text',[{}],Array(1),[{name:'X-Name',value:1}],
  [{name:'X-Name',value:'a'},{name:'x-NAME',value:'b'}],
  ...['bad\r\nOther: bad','bad\0value','x'.repeat(8193)].map(value=>[ {name:'X-Name',value} ])]){
  assert.throws(()=>providers.validateHeaders(headers),{code:'invalid-header'});
}
assert.equal(providers.validateHeaders({'X-Client':' Workbench '})[0].value,'Workbench');
for(const baseUrl of ['https://user:password@example.invalid','file:///a','https:/','http://','http://host\\@fixture.invalid',
  'https://example.invalid/x\nY','data:text/plain,test'])assert.throws(()=>
    providers.providerRoot({...providers.defaults,protocol:'chat',baseUrl}),{code:'invalid-url'});
console.log('Protected header names, duplicate and malformed values and invalid endpoint schemes rejected');

const rows=(payload,protocol,provider)=>Array.from(providers.modelsFromPayload(payload,protocol,provider));
assert.deepEqual(rows({result:[{id:42,name:'@cf/fixture'}]},'chat','cloudflare'),['@cf/fixture']);
assert.deepEqual(rows({publisherModels:[{name:'publishers/google/models/gemini-fixture'}]},'gemini','vertexai'),['gemini-fixture']);
assert.deepEqual(rows({models:[{name:'command',endpoints:['chat','embed']},{name:'embedding',endpoints:['embed']}]},'cohere','cohere'),['command']);
assert.deepEqual(rows({models:[{name:'accounts/team/models/writer',contextLength:1024},{name:'embedding',kind:'EMBEDDING_MODEL'}]},
  'chat','fireworks'),['accounts/team/models/writer']);
assert.deepEqual(rows([{name:'pollinations-fixture'}],'chat','pollinations'),['pollinations-fixture']);
console.log('Provider-native model catalog shapes and chat filters verified');
