// Pure calculations shared by the wire transport and the authoring previews.
namespace TAModelProviders {
  type BudgetRequest = {
    task?:string; protocol:WireProtocol; body:Record<string,unknown>; payload?:string;
    config?:Partial<Config> & {reasoningEffort?:string};
    capabilities?:{manual?:number;context?:number;maxTokens?:number};
    reasoningEffort?:string; measuredInputTokens?:number; previousOutputCap?:number;
  };
  // TAContext.balanced, also available in the provider-only VM.
  function estimatePayload(payload:string) {
    let units=0;
    for(const ch of payload){
      if(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(ch))units+=1.4;
      else if(/\p{Extended_Pictographic}/u.test(ch))units+=2;
      else if(/[\p{L}\p{N}_]/u.test(ch))units+=ch.charCodeAt(0)>127 ? .55 : .25;
      else units+=/\s/u.test(ch) ? .23 : .65;
    }
    return Math.ceil(units);
  }
  const positive=(value:unknown)=>typeof value==='number' && Number.isSafeInteger(value) && value>0 ? value : 0;
  export function outlineBatch(count:number,unknown=false){
    return unknown ? Math.min(count,3) : Math.floor(count/2);
  }
  export function fewerPriorEntries<T>(entries:T[]){
    return entries.slice(Math.ceil(entries.length/2));
  }
  export function checkRequestBudget(request:BudgetRequest){
    const {body,protocol,task='',config,capabilities={},measuredInputTokens,previousOutputCap}=request;
    const measured=Number.isSafeInteger(measuredInputTokens) && Number(measuredInputTokens)>=0;
    // A measurement covers the entire input. The fallback counts the complete
    // serialized envelope exactly once, including escaping and system prompts.
    const inputTokens=measured ? measuredInputTokens! : estimatePayload(request.payload ?? JSON.stringify(body));
    const generation=body.generationConfig as Record<string,unknown>|undefined;
    const outputCap=positive(generation?.maxOutputTokens ?? body.maxOutputTokens ?? body.max_output_tokens ??
      body.max_completion_tokens ?? body.max_tokens);
    const scoped=task.startsWith('first-card:') || task.startsWith('world-blueprint:');
    const outputCapOmitted=!outputCap && (scoped || !!previousOutputCap);
    const effort=request.reasoningEffort ?? config?.reasoningEffort ?? 'auto';
    const reserves:Record<string,number>={none:0,minimal:256,low:512,medium:2048,high:4096,xhigh:8192,max:8192};
    const thinking=protocol==='anthropic' ? positive((body.thinking as Record<string,unknown>)?.budget_tokens) :
      reserves[effort] ?? (scoped ? 1024 : 512);
    const minimum=task==='first-card:draft' || task==='world-blueprint:entry' ? 4096 :
      task==='first-card:brief' || task==='world-blueprint:outline' ? 1536 : task==='test' ? 256 : 1024;
    // A provider's explicit completion cap covers reasoning too. After a
    // downgrade keep at least the original allowance and the task minimum.
    const reservedTokens=outputCap || Math.max(positive(previousOutputCap),minimum+thinking);
    const thinkingTokens=protocol==='anthropic' || !outputCap
      ? Math.min(thinking,reservedTokens) : Math.min(thinking,Math.floor(outputCap/2));
    const outputTokens=reservedTokens-thinkingTokens;
    const safetyTokens=Math.max(128,Math.ceil(inputTokens*.05));
    const totalTokens=inputTokens+reservedTokens+safetyTokens;
    const contextWindow=positive(capabilities.manual) || positive(capabilities.context);
    const uncertainWindow=!contextWindow;
    // Retain the general transport's large-document path for existing tools.
    // A new wizard or blueprint with no window report starts with a small sample.
    const windowTokens=contextWindow || (scoped ? Math.min(32768,8192+reservedTokens) : 131072);
    const remainingTokens=windowTokens-totalTokens;
    const uncertainCap=outputCapOmitted && uncertainWindow && (scoped || !positive(capabilities.maxTokens));
    const fits=remainingTokens>=0 && !uncertainCap;
    const status=fits ? (uncertainWindow?'uncertain':'ok') :
      !outputCapOmitted && task.startsWith('world-blueprint:')?'shrink':'pause';
    const reason=!fits && outputCapOmitted ? '接口移除了回复上限，无法确认剩余空间，已暂停。' :
      !fits && uncertainWindow ? '模型窗口未知，请减少资料或填写模型窗口后重试。' :
      !fits ? '请求和预留回复超过可用空间，请减少资料或换用更大窗口。' :
      uncertainWindow ? '模型窗口未知，按小样估算，实际可能放不下。' : '预计可容纳本次请求和回复。';
    return {fits,status,reason,measured,inputTokens,outputTokens,thinkingTokens,reservedTokens,outputCap,
      outputCapOmitted,safetyTokens,totalTokens,contextWindow,windowTokens,remainingTokens,uncertainWindow};
  }
}
