// Pure calculations shared by the wire transport and the authoring previews.
namespace TAModelProviders {
  type BudgetRequest = {
    task?:string; presetMode?:string; protocol:WireProtocol; body:Record<string,unknown>; payload?:string;
    config?:Partial<Config> & {reasoningEffort?:string};
    capabilities?:{manual?:number;context?:number;maxTokens?:number};
    reasoningEffort?:string; measuredInputTokens?:number; previousOutputCap?:number;
  };
  // TAContext.balanced, also available in the provider-only VM.
  export function estimatePayload(payload:string) {
    let units=0;
    for(const ch of payload){
      if(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(ch))units+=1.4;
      else if(/\p{Extended_Pictographic}/u.test(ch))units+=2;
      else if(/[\p{L}\p{N}_]/u.test(ch))units+=ch.charCodeAt(0)>127 ? .55 : .25;
      else units+=/\s/u.test(ch) ? .23 : .65;
    }
    return Math.ceil(units);
  }
  // Only replace native image blocks, never a similar-looking string in
  // authored text. The wire object and the payload sent to the provider stay intact.
  function estimateInput({body,payload,protocol}:BudgetRequest){
    const turns=protocol==='gemini'?body.contents:protocol==='responses'?body.input:body.messages;
    const images=new Map<object,object>();
    if(Array.isArray(turns))for(const turn of turns){
      const parts=protocol==='gemini'?turn?.parts:turn?.content;
      if(!Array.isArray(parts))continue;
      for(const part of parts){
        if(protocol==='gemini' && part?.inlineData?.mimeType?.startsWith('image/')){
          images.set(part,{...part,inlineData:{...part.inlineData,data:''}});
        }else if(protocol==='anthropic' && part?.type==='image' && part.source?.type==='base64'){
          images.set(part,{...part,source:{...part.source,data:''}});
        }else if((protocol==='chat' && part?.type==='image_url') || (protocol==='responses' && part?.type==='input_image')){
          const url=part.type==='input_image'?part.image_url:part.image_url?.url;
          const prefix=typeof url==='string' && (/^data:image\/[\w.+-]+;base64,/i.exec(url)?.[0] || url);
          if(prefix)images.set(part,{...part,image_url:part.type==='input_image'?prefix:{...part.image_url,url:prefix}});
        }
      }
    }
    if(!images.size)return estimatePayload(payload ?? JSON.stringify(body));
    let count=0;
    const envelope=JSON.stringify(body,(_key,value)=>{
      const image=typeof value==='object' && images.get(value);
      if(!image)return value;
      count++;
      return image;
    });
    return estimatePayload(envelope)+count*1600;
  }
  const positive=(value:unknown)=>typeof value==='number' && Number.isSafeInteger(value) && value>0 ? value : 0;
  const smallSample=(task:string)=>task.startsWith('first-card:') || task.startsWith('chat-preset:');
  const scopedTask=(task:string)=>smallSample(task) || task.startsWith('world-blueprint:') || task==='pair-review:plan';
  function effortReserve(task:string,effort:string){
    const reserves:Record<string,number>={none:0,minimal:256,low:512,medium:2048,high:4096,xhigh:8192,max:8192};
    const tokens=Object.hasOwn(reserves,effort) ? reserves[effort]! : scopedTask(task) ? 1024 : 512;
    return task==='test' ? Math.min(tokens,512) : tokens;
  }
  type OutputBudgetRequest=Pick<BudgetRequest,'task'|'protocol'|'config'|'capabilities'|'reasoningEffort'> & {observedOutputCap?:number};
  export const planningFloor=2048;
  export function textTarget(cap:number,thinking:number){
    return Math.max(1,Math.floor((cap-Math.min(thinking,Math.floor(cap/2)))*.65));
  }
  // This estimates the target *text*, not the wire completion cap. Keep the
  // actual cap for preflight, including the provider's reasoning allowance.
  export function safeOutputBudget(request:OutputBudgetRequest){
    const {task='',protocol,config,capabilities}=request;
    const manual=positive(config?.maxOutputTokens),model=positive(capabilities?.maxTokens);
    const limit=manual || model || 16384,observed=positive(request.observedOutputCap);
    const source:'observed'|'manual'|'model'|'conservative'=observed && observed<limit ? 'observed' :
      manual ? 'manual' : model ? 'model' : 'conservative';
    const effectiveMaxOutput=Math.min(limit,observed || Infinity);
    const effort=request.reasoningEffort ?? config?.reasoningEffort ?? 'auto';
    const thinkingReserve=protocol==='anthropic' ? claudeThinking(task,effort,effectiveMaxOutput) :
      Math.min(effortReserve(task,effort),Math.floor(effectiveMaxOutput/2));
    const headroom=Math.max(1,effectiveMaxOutput-thinkingReserve);
    const safeOutputTokens=Math.min(headroom,Math.max(planningFloor,textTarget(effectiveMaxOutput,thinkingReserve)));
    return {effectiveMaxOutput,thinkingReserve,safeOutputTokens,source};
  }
  export function outlineBatch(count:number,unknown=false){
    return unknown ? Math.min(count,3) : Math.floor(count/2);
  }
  const outlineTextTokens=(count:number)=>640*Math.min(12,count);
  export function outlineAllowance(count:number){return 512+outlineTextTokens(count);}
  export function fitsOutlineOutput(count:number,budget:Pick<ReturnType<typeof safeOutputBudget>,
      'effectiveMaxOutput'|'thinkingReserve'|'safeOutputTokens'>){
    const {effectiveMaxOutput,thinkingReserve,safeOutputTokens}=budget;
    // The adapter clamps a single slot to the gateway cap. The complete
    // serialized request still has to pass the context check independently.
    if(count===1)return effectiveMaxOutput>=1024;
    return outlineAllowance(count)<=effectiveMaxOutput &&
      outlineTextTokens(count)<=Math.min(safeOutputTokens,effectiveMaxOutput-thinkingReserve);
  }
  export function fewerPriorEntries<T>(entries:T[]){
    return entries.slice(Math.ceil(entries.length/2));
  }
  type EntryReport=Pick<ReturnType<typeof checkRequestBudget>,'reservedTokens'|'remainingTokens'|'fits'|'thinkingTokens'>;
  export function smallerEntryLimit(report:EntryReport){
    if(report.fits || report.remainingTokens===null || report.remainingTokens>=0)return;
    const limit=report.reservedTokens+report.remainingTokens;
    return limit>=4096 && limit-report.thinkingTokens>=2048 ? limit : undefined;
  }
  export function checkRequestBudget(request:BudgetRequest){
    const {body,protocol,task='',config,capabilities={},measuredInputTokens,previousOutputCap}=request;
    const measured=Number.isSafeInteger(measuredInputTokens) && Number(measuredInputTokens)>=0;
    // A measurement covers the entire input. The fallback counts the complete
    // serialized envelope exactly once, including escaping and system prompts.
    const inputTokens=measured ? measuredInputTokens! : estimateInput(request);
    const generation=body.generationConfig as Record<string,unknown>|undefined;
    const outputCap=positive(generation?.maxOutputTokens ?? body.maxOutputTokens ?? body.max_output_tokens ??
      body.max_completion_tokens ?? body.max_tokens);
    const scoped=scopedTask(task);
    const outputCapOmitted=!outputCap && (scoped || !!previousOutputCap);
    const effort=request.reasoningEffort ?? config?.reasoningEffort ?? 'auto';
    const thinking=protocol==='anthropic' ? positive((body.thinking as Record<string,unknown>)?.budget_tokens) :
      effortReserve(task,effort);
    const minimum=['first-card:draft','world-blueprint:entry','world-blueprint:entry-continue'].includes(task) ? 4096 :
      ['first-card:brief','world-blueprint:outline','pair-review:plan'].includes(task) ? 1536 : task==='test' ? 256 : 1024;
    // A provider's explicit completion cap covers reasoning too. After a
    // downgrade keep at least the original allowance and the task minimum.
    const reservedTokens=outputCap || Math.max(positive(previousOutputCap),minimum+thinking);
    const thinkingTokens=protocol==='anthropic' || !outputCap
      ? Math.min(thinking,reservedTokens) : Math.min(thinking,Math.floor(outputCap/2));
    const outputTokens=reservedTokens-thinkingTokens;
    const safetyTokens=Math.max(128,Math.ceil(inputTokens*.05));
    const totalTokens=inputTokens+reservedTokens+safetyTokens;
    const manual=positive(capabilities.manual),reported=positive(capabilities.context);
    const contextWindow=task.startsWith('chat-preset:') && manual && reported ? Math.min(manual,reported) : manual || reported;
    const uncertainWindow=!contextWindow;
    // Planning reads the same manuscript as a single review (transport guard).
    // A fixed blueprint ceiling lets a smaller reply free space for the input.
    const windowTokens=contextWindow || (
      smallSample(task) ? Math.min(32768,8192+reservedTokens) :
      task.startsWith('world-blueprint:') || outputCapOmitted ? 131072 : null
    );
    const remainingTokens=windowTokens===null ? null : windowTokens-totalTokens;
    const uncertainCap=outputCapOmitted && uncertainWindow && scoped;
    const shortText=task.startsWith('chat-preset:') && typeof TAChatPresetAI!=='undefined' &&
      TAChatPresetAI.isPresetTask(task,request.presetMode) &&
      textTarget(reservedTokens,thinkingTokens)<TAChatPresetAI.minimumText(task,request.presetMode);
    const fits=(remainingTokens===null || remainingTokens>=0) && !uncertainCap && !shortText;
    const status=fits ? (uncertainWindow?'uncertain':'ok') :
      !outputCapOmitted && task.startsWith('world-blueprint:')?'shrink':'pause';
    const reason=!fits && outputCapOmitted ? '接口移除了回复上限，无法确认剩余空间，已暂停。' :
      shortText ? '正文预算不足，请降低推理强度、缩小选择范围或提高回复上限。' :
      !fits && uncertainWindow ? '模型窗口未知，请减少资料或填写模型窗口后重试。' :
      !fits ? '请求和预留回复超过可用空间，请减少资料或换用更大窗口。' :
      uncertainWindow ? '模型窗口未知，按小样估算，实际可能放不下。' : '预计可容纳本次请求和回复。';
    return {fits,status,reason,measured,inputTokens,outputTokens,thinkingTokens,reservedTokens,outputCap,
      outputCapOmitted,safetyTokens,totalTokens,contextWindow,windowTokens,remainingTokens,uncertainWindow};
  }
}
