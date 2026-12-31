// Compiled together with adapters.ts as a single classic script on every entry page.
namespace TAModelProviders {
  export type Protocol = 'auto' | 'chat' | 'responses' | 'gemini' | 'anthropic' | 'cohere';
  export type WireProtocol = Exclude<Protocol, 'auto'>;
  export type VertexMode = 'express' | 'full' | 'proxy';
  export type Field = 'vertex' | 'azure' | 'cloudflare' | 'openrouter' | 'local' | 'custom';
  export type Group = 'international' | 'cloud' | 'china' | 'gateway' | 'local';
  export type Provider = Readonly<{
    id: string; group: Group; label: string; baseUrl: string; protocol: Protocol;
    allowEmptyKey: boolean; fields: readonly Field[]; stSource?: string;
  }>;
  export type CustomHeader = {name: string; value: string};
  export interface Config {
    providerId: string; baseUrl: string; key: string; protocol: Protocol; model: string;
    temperature: number; maxOutputTokens?: number; allowEmptyKey: boolean; useDesktopProxy: boolean;
    customHeaders: readonly CustomHeader[];
    vertexAuthMode: VertexMode; vertexRegion: string; vertexProjectId: string;
    vertexServiceAccount: string; vertexProxyUrl: string; vertexProxyKey: string;
    azureDeployment: string; azureApiVersion: string; cloudflareAccountId: string;
    openRouterReferer: string; openRouterTitle: string;
  }

  export const groups: readonly {id: Group; label: string}[] = Object.freeze([
    {id:'international',label:'国际主流官方'}, {id:'cloud',label:'云平台与企业端点'},
    {id:'china',label:'国内主流官方'}, {id:'gateway',label:'聚合与中转网关'},
    {id:'local',label:'本地推理后端'},
  ] as const);
  export const vertexRegions = Object.freeze([
    'global','us-central1','us-east1','us-east4','us-east5','us-south1','us-west1','us-west4',
    'northamerica-northeast1','southamerica-east1','europe-west1','europe-west2','europe-west3',
    'europe-west4','europe-west6','europe-west8','europe-west9','europe-north1','europe-central2',
    'asia-northeast1','asia-northeast3','asia-east1','asia-southeast1','asia-south1','australia-southeast1',
  ]);
  export const protocols: readonly Protocol[] = Object.freeze(['auto','responses','chat','gemini','anthropic','cohere']);
  export const efforts = Object.freeze(['auto','none','minimal','low','medium','high','xhigh','max']);
  // The settings list is ordered from least to most reasoning after auto.
  // Auto has no known budget, so never suggest more than low for it.
  export function nextLowerEffort(current:string,protocol:Protocol,supported:readonly string[]=[]):string|null {
    const start=current==='auto'?efforts.indexOf('low'):efforts.indexOf(current)-1;
    for(let i=start;i>0;i--){
      const level=efforts[i]!;
      if(protocol==='cohere' && level!=='none')continue;
      if(!supported.length || supported.includes(level))return level;
    }
    return null;
  }
  export const defaults = Object.freeze({
    providerId:'custom', allowEmptyKey:false, useDesktopProxy:true, customHeaders:Object.freeze([] as CustomHeader[]),
    vertexAuthMode:'express', vertexRegion:'global', vertexProjectId:'', vertexServiceAccount:'',
    vertexProxyUrl:'', vertexProxyKey:'', azureDeployment:'', azureApiVersion:'2024-10-21',
    cloudflareAccountId:'', openRouterReferer:'', openRouterTitle:'',
  });

  // stSource identifies the corresponding SillyTavern chat-completion source, including
  // providers whose historical Quilvori preset ids or display names differ.
  function provider(group: Group, id: string, label: string, baseUrl: string, protocol: Protocol = 'chat',
                    field?: Field, stSource: string | null = id): Provider {
    return Object.freeze({group,id,label,baseUrl,protocol,allowEmptyKey:group === 'local',
      fields:Object.freeze(field ? [field] : []), ...(stSource ? {stSource} : {})});
  }
  export const providers: readonly Provider[] = Object.freeze([
    provider('international','openai','OpenAI','https://api.openai.com/v1','auto'),
    provider('international','gemini','Google AI Studio (Gemini)','https://generativelanguage.googleapis.com/v1beta','gemini',undefined,'makersuite'),
    provider('international','vertexai','Google Vertex AI','https://aiplatform.googleapis.com/v1','gemini','vertex'),
    provider('international','anthropic','Anthropic Claude','https://api.anthropic.com/v1','anthropic',undefined,'claude'),
    provider('international','xai','xAI (Grok)','https://api.x.ai/v1'),
    provider('international','mistral','Mistral AI','https://api.mistral.ai/v1','chat',undefined,'mistralai'),
    provider('international','groq','Groq','https://api.groq.com/openai/v1'),
    provider('international','perplexity','Perplexity','https://api.perplexity.ai'),
    provider('international','fireworks','Fireworks AI','https://api.fireworks.ai/inference/v1'),
    provider('international','together','Together AI','https://api.together.xyz/v1','chat',undefined,null),
    provider('international','ai21','AI21','https://api.ai21.com/studio/v1'),
    provider('international','cohere','Cohere (v2)','https://api.cohere.ai/v2','cohere'),
    provider('cloud','azure','Azure OpenAI','','chat','azure','azure_openai'),
    provider('cloud','cloudflare','Cloudflare Workers AI','https://api.cloudflare.com/client/v4/accounts','chat','cloudflare','workers_ai'),
    provider('china','deepseek','DeepSeek','https://api.deepseek.com/v1'),
    provider('china','moonshot','Moonshot (Kimi)','https://api.moonshot.cn/v1'),
    provider('china','zai','Z.AI / GLM','https://api.z.ai/api/paas/v4'),
    provider('china','zhipu','智谱 GLM','https://open.bigmodel.cn/api/paas/v4','chat',undefined,null),
    provider('china','siliconflow','SiliconFlow','https://api.siliconflow.cn/v1'),
    provider('china','minimax','MiniMax','https://api.minimaxi.com/v1'),
    provider('china','dashscope','阿里云百炼 (DashScope)','https://dashscope.aliyuncs.com/compatible-mode/v1','chat',undefined,null),
    provider('china','ark','火山方舟 (豆包)','https://ark.cn-beijing.volces.com/api/v3','chat',undefined,null),
    provider('gateway','openrouter','OpenRouter','https://openrouter.ai/api/v1','chat','openrouter'),
    provider('gateway','nanogpt','NanoGPT','https://nano-gpt.com/api/v1'),
    provider('gateway','chutes','Chutes','https://llm.chutes.ai/v1'),
    provider('gateway','electronhub','ElectronHub','https://api.electronhub.ai/v1'),
    provider('gateway','cometapi','CometAPI','https://api.cometapi.com/v1'),
    provider('gateway','aimlapi','AIMLAPI','https://api.aimlapi.com/v1'),
    provider('gateway','pollinations','Pollinations','https://gen.pollinations.ai/v1'),
    provider('gateway','custom','OpenAI Compatible','','auto','custom'),
    provider('gateway','custom-claude','Claude Compatible','','anthropic','custom',null),
    provider('gateway','custom-gemini','Gemini Compatible','','gemini','custom',null),
    provider('local','ollama','Ollama','http://localhost:11434/v1','chat','local',null),
    provider('local','lmstudio','LM Studio','http://localhost:1234/v1','chat','local',null),
    provider('local','koboldcpp','KoboldCpp','http://localhost:5001/v1','chat','local',null),
    provider('local','llamacpp','llama.cpp server','http://localhost:8080/v1','chat','local',null),
    provider('local','vllm','vLLM','http://localhost:8000/v1','chat','local',null),
    provider('local','tabbyapi','TabbyAPI','http://localhost:5000/v1','chat','local',null),
  ]);
  const byId = new Map(providers.map(p => [p.id,p]));
  for (const p of providers) if (p.stSource) byId.set(p.stSource,p);
  export function getProvider(id: string): Provider | undefined { return byId.get(id); }
  export function catalogProtocol(protocol: Protocol) {
    return protocol === 'gemini' || protocol === 'anthropic' || protocol === 'cohere' ? protocol : 'openai';
  }
  export function inferProvider(baseUrl: string, protocol: Protocol): string {
    const endpoint = baseUrl.trim().replace(/\/+$/, '');
    // Do not infer special credentials, routing or additional header fields from an old URL.
    return providers.find(p => p.baseUrl && p.baseUrl === endpoint &&
      (!p.fields.length || p.allowEmptyKey || p.id === 'openrouter') &&
      catalogProtocol(p.protocol) === catalogProtocol(protocol))?.id ?? 'custom';
  }
}
