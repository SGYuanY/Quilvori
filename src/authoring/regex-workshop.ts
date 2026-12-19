// Shared by the status builder and regex editor. Authored patterns run only in the disposable Worker.
(() => {
  type Fields = Record<string,unknown>;
  interface Script extends Fields {id?: string | number; scriptName?: string; findRegex:string; replaceString?:string; disabled?:boolean}
  interface Trial {ok:boolean; replaced:string; matches:unknown[]; error:string}
  interface Runner {run(pattern:string,samples:string[],replacement:string):Promise<Trial[]>; cancel():void}
  type Split = {source?:string; flags?:string; error?:string; empty?:boolean};
  const app = globalThis as unknown as {
    TAStore:{sameId(a:unknown,b:unknown):boolean};
    TAFormats:{splitRegexInput(value:string):Split};
    structuredClone<T>(value:T):T;
  };
  const record = (value:unknown):value is Fields => !!value && typeof value==='object' && !Array.isArray(value);
  const flags = {g:'全局全部替换',i:'忽略大小写',m:'按行首尾匹配',s:'点号跨行匹配'};
  function updateFlag(input:string,flag:keyof typeof flags,checked:boolean) {
    const parsed=app.TAFormats.splitRegexInput(input);
    if (parsed.error || !Object.hasOwn(flags,flag)) return input;
    const next=new Set(parsed.flags ?? '');
    if (checked) next.add(flag); else next.delete(flag);
    // Only escape unescaped delimiters. Preserve bare literal whitespace and existing escape pairs.
    const source=(parsed.source ?? '').replace(/\\[^\r\n]|[/\r\n]/g,token => {
      if (token==='/') return '\\/';
      if (token==='\r') return '\\r';
      return token==='\n' ? '\\n' : token;
    });
    return '/'+source+'/'+[...'gimsuy'].filter(key=>next.has(key)).join('');
  }

  const scenes = {
    think:{label:'隐藏模型思考标签',findRegex:'/<think>[\\s\\S]*?<\\/think>/gi',replaceString:''},
    thought:{label:'把括号心理改为斜体',findRegex:'/[(（]([^()（）\\r\\n]+)[)）]/g',replaceString:'*$1*'},
    status:{label:'隐藏状态标签',findRegex:'/<status>[\\s\\S]*?<\\/status>/gi',replaceString:''},
    blank:{label:'删除多余连续空行',findRegex:'/\\r?\\n(?:[ \\t]*\\r?\\n){2,}/g',replaceString:'\n\n'},
    action:{label:'去掉动作包裹星号',findRegex:'/\\*([^*\\r\\n]+)\\*/g',replaceString:'$1'},
  };
  type Scene=keyof typeof scenes;
  function sceneExample(key:Scene,t:(s:string)=>string) {
    const line=t('雨停了。'), thought=t('也许该出发了。');
    let original:string, expected=line;
    switch (key) {
      case 'think': case 'status':
        original='<'+key+'>'+thought+'\n'+line+'</'+key+'>'+line; break;
      case 'thought': original='('+thought+') '+line; expected='*'+thought+'* '+line; break;
      case 'blank': original=line+'\n\n\n\n'+thought; expected=line+'\n\n'+thought; break;
      case 'action': original='*'+thought+'* '+line; expected=thought+' '+line; break;
    }
    return {...scenes[key],original,expected,unchanged:line};
  }
  function exampleForScript(script:Script,t:(s:string)=>string) {
    const expression=script.findRegex, source=app.TAFormats.splitRegexInput(expression).source ?? expression;
    const byScene=Object.entries(scenes).find(([,rule])=>rule.findRegex===expression);
    if (byScene) return sceneExample(byScene[0] as Scene,t).original;
    const tag=/<([a-z][\w-]*)>/i.exec(source)?.[1];
    const line=t('雨停了。');
    if (tag) return '<'+tag+'>'+line+'</'+tag+'>'+line;
    if (source.includes('\\*')) return '*'+line+'*';
    if (source.includes('“') || source.includes('"')) return '“'+line+'”';
    if (source.includes('…')) return line+'……';
    // Construct a short candidate for common literal, prefix, digit and word patterns.
    const example=source.replace(/^\^|\$$/g,'').replace(/\[([^\]]+)\]/g,(_,chars:string)=>chars.startsWith('^')?'a':chars[0]!)
      .replace(/\\([dwsntr])|\\(.)/g,(_,special:string,literal:string)=>({d:'1',w:'A',s:' ',n:'\n',t:'\t',r:'\r'}[special] ?? literal))
      .replace(/(.)\{(\d+)(?:,\d*)?\}/g,(_,char:string,min:string)=>char.repeat(Math.min(32,Number(min))))
      .replace(/\(\?:|[()?*+]/g,'').split('|')[0] ?? '';
    return example || line;
  }

  function withScript(extensions:Fields|undefined,script:Script,matchName:boolean) {
    const stored=extensions?.regex_scripts;
    if (stored!=null && !Array.isArray(stored)) throw new Error('卡内正则列表格式异常，未写入。');
    const scripts:unknown[]=[...(stored ?? [])];
    let index=scripts.findIndex(row=>record(row) && app.TAStore.sameId(row.id,script.id));
    if (index<0 && matchName && script.scriptName) index=scripts.findIndex(row=>record(row) && row.scriptName===script.scriptName);
    const incoming=app.structuredClone(script), previous=scripts[index];
    if (index>=0 && record(previous)) scripts[index]={...previous,...incoming,id:previous.id ?? incoming.id};
    else scripts.push(incoming);
    return {...extensions,regex_scripts:scripts};
  }
  function embedInCard<T extends {stMetadata?:{extensions?:Fields;pngAlternate?:{extensions?:Fields}}}>(card:T,script:Script,{matchName=true}={}) {
    const metadata=card.stMetadata, alternate=metadata?.pngAlternate;
    // Match within each edition so native IDs, other rules and vendor fields stay local.
    const next={...metadata,extensions:withScript(metadata?.extensions,script,matchName)};
    if (alternate) next.pngAlternate={...alternate,extensions:withScript(alternate.extensions,script,matchName)};
    return {...card,stMetadata:next};
  }

  async function runChain(runner:Runner,scripts:readonly Script[],sample:string,
    onStep:(script:Script,trial:Trial)=>void,active:()=>boolean) {
    let output=sample;
    for (const script of scripts) {
      if (!active()) throw new Error('正则串联已停止。');
      if (script.disabled) continue;
      const [trial]=await runner.run(script.findRegex,[output],script.replaceString ?? '');
      if (!active()) throw new Error('正则串联已停止。');
      onStep(script,trial!);
      if (!trial!.ok) throw new Error(trial!.error);
      output=trial!.replaced;
    }
    return output;
  }
  function validateRevision(result:unknown) {
    if (!record(result) || Object.keys(result).length!==1 || !record(result.regex))
      throw new Error('模型返回的正则修改格式不正确。');
    const {findRegex,replaceString,scriptName}=result.regex;
    if (typeof findRegex!=='string' || !findRegex.length || typeof replaceString!=='string' ||
      scriptName!==undefined && typeof scriptName!=='string' ||
      Object.keys(result.regex).some(key=>!['scriptName','findRegex','replaceString'].includes(key)))
      throw new Error('模型返回的正则修改格式不正确。');
    // The current name, ID and all Tavern switches remain owned by the script.
    return {regex:{findRegex,replaceString}};
  }
  async function compareRevision(runner:Runner,before:Script,after:Script,sample:string) {
    // A broken original can still be repaired. The proposal must compile and finish its own trial.
    const [updated]=await runner.run(after.findRegex,[sample],after.replaceString ?? '');
    if (!updated?.ok) throw new Error(updated?.error || '正则表达式无法编译。');
    let original;
    try {
      [original]=await runner.run(before.findRegex,[sample],before.replaceString ?? '');
    } catch (error) {
      original={ok:false,error:(error as Error).message,replaced:''};
    }
    return {before:{ok:original!.ok,error:original!.error,output:original!.replaced},after:updated.replaced};
  }
  Object.assign(globalThis,{TARegexWorkshop:{flags,updateFlag,scenes,sceneExample,exampleForScript,embedInCard,runChain,validateRevision,compareRevision}});
})();
