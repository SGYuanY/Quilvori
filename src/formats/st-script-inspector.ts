// Bounded text inspection only. Never import a helper script as a preset,
// evaluate its source, load a URL, or decode media embedded in it.
namespace TAStScriptInspector {
  type Row=Record<string,unknown>;
  type Limits={maxBytes?:number;maxChars?:number};
  const ceiling=8*1024*1024;
  const bounded=(value:number|undefined,limit:number,otherwise:number)=>Number.isSafeInteger(value)?
    Math.max(0,Math.min(value!,limit)):otherwise;
  // Read own data properties only, even for a non-JSON caller.
  const field=(value:unknown,key:string)=>value && typeof value==='object'?
    Object.getOwnPropertyDescriptor(value,key)?.value as unknown:undefined;
  export function isStandaloneScript(raw:unknown):raw is Row{
    if(!raw || typeof raw!=='object' || Array.isArray(raw))return false;
    const proto=Object.getPrototypeOf(raw);
    return (!proto || Object.getPrototypeOf(proto)===null) && field(raw,'type')==='script';
  }
  function source(raw:unknown,options:Limits){
    if(!isStandaloneScript(raw))throw Error('chatPreset.notScript');
    const value=field(raw,'content');
    const text=typeof value==='string'?value:'';
    const max=bounded(options.maxBytes,ceiling,ceiling);
    const chars=Math.min(text.length,bounded(options.maxChars,ceiling,ceiling));
    let bytes=0,end=0;
    // Avoid allocating a second, unbounded buffer for UTF-8 measurement.
    while(end<chars){
      const n=text.codePointAt(end)!,width=n>65535?2:1;
      const size=n<=127?1:n<=2047?2:width===2?4:3;
      if(bytes+size>max || end+width>chars)break;
      bytes+=size;end+=width;
    }
    return {text:text.slice(0,end),bytes,charCount:end,truncated:end<text.length};
  }
  function* lines(text:string){
    let start=0,line=1;
    for(const match of text.matchAll(/\r\n|[\r\n]/g)){
      yield {line:line++,text:text.slice(start,match.index)};
      start=match.index!+match[0].length;
    }
    yield {line,text:text.slice(start)};
  }
  const media=/data:((?:image|audio|video)\/[\w.+-]+);base64,([A-Za-z0-9+/]*={0,2})/gi;
  const address=/\bhttps?:\/\/[^\s"'<>\\/]+/gi;
  function hostname(url:string){
    const authority=url.slice(url.indexOf('//')+2).split(/[/?#]/,1)[0]!;
    const host=authority.slice(authority.lastIndexOf('@')+1).replace(/:\d+$/,'').toLowerCase();
    return host.length<=253 && !/[a-z\d-]{64}/.test(host) && /^(?:[a-z\d.-]+|\[[a-f\d:]+\])$/.test(host) &&
      TAChatPresets.safeLocalText(host)?host:'';
  }
  function redactKeys(text:string){
    return text.replace(/-----BEGIN [\w ]+-----[\s\S]*?(?:-----END [\w ]+-----|$)/gi,
      block=>'[redacted]'+block.replace(/[^\r\n]+/g,''));
  }
  function redact(text:string){
    return redactKeys(text).replace(media,'[embedded-data]')
      .replace(/\bhttps?:\/\/[^\s"'<>]+/gi,url=>hostname(url) || '[redacted]')
      .replace(/\bBearer[ \t]+[\w./+=~-]+/gi,'Bearer [redacted]')
      .replace(/((?:api[ _-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret|authorization|token|key)["']?[ \t]*[:=][ \t]*)(?:"[^"\r\n]*"?|'[^'\r\n]*'?|\x60[^\x60\r\n]*\x60?|[^"'\s,;})]+)/gi,'$1[redacted]')
      .replace(/\b(?:sk-|AIza|ghp_)[\w-]{6,}/gi,'[redacted]')
      .replace(/[a-z\d+/_-]{128,}={0,2}/gi,'[embedded-data]');
  }
  const label=(value:unknown)=>typeof value==='string'?redact(value.slice(0,2048)).trim().slice(0,160).replace(/[\ud800-\udbff]$/,''):'';
  function buttonsOf(raw:Row){
    const group=field(raw,'button'),items=field(group,'buttons') ?? field(raw,'buttons') ?? group;
    const buttons:{name:string;enabled:boolean}[]=[];
    if(Array.isArray(items))for(let i=0;i<Math.min(items.length,64);i++){
      const button=field(items,String(i)),name=label(field(button,'name') ?? field(button,'label'));
      if(name)buttons.push({name,enabled:field(group,'enabled')!==false && field(button,'enabled')!==false && field(button,'visible')!==false});
    }
    return buttons;
  }
  const patterns={
    floatingUi:/\b(?:createElement|append|appendChild|insertBefore|insertAdjacentHTML|createRoot|mount|attachShadow|appendTo)\s*\(|\bposition\s*:\s*fixed\b|悬浮(?:窗|面板)/gi,
    networkIntercept:/\bfetch(?:['"]\])?\s*(?:\(|=)|\bXMLHttpRequest\b|\baxios(?:\.|\()/gi,
    presetAccess:/\b(?:(?:get|set|read|write|replace|update|load|import|export|select|save|delete|create|switch|find|list)\w*Preset\w*|presetManager|preset_names|oai_settings)\b/gi,
    regexAccess:/\b(?:\w*Regex(?:Script|Preset|Extension)\w*|regex_scripts?|(?:get|set|replace|run|update)(?:Tavern)?Regex(?:es)?)\b/gi,
    localStorage:/\b(?:localStorage|indexedDB)\b/gi,
    externalHosts:address,
  };
  type Hit={found:boolean;count:number;lines:number[]};
  function heading(text:string){
    const m=/^\s*(?:\/\/+|\/\*+|\*)\s*(.{1,360})$/u.exec(text);
    if(!m)return '';
    const comment=m[1]!.replace(/\s*\*\/$/,'').trim();
    if(!/^(?:[=\-─━#*]{2,}|#\s|第.{1,12}[章节部分]|[\d一二三四五六七八九十]+[.、)．]\s*|\[.{1,60}\]|【.+】)/u.test(comment) &&
        !/^[\p{Script=Han}].{0,44}$/u.test(comment))return '';
    return comment.replace(/^[=\-─━#*\s]+|[=\-─━#*\s]+$/gu,'').slice(0,120);
  }
  export function inspect(raw:unknown,options:Limits={}){
    const {text,...size}=source(raw,options);
    const embeddedMedia={count:0,estimatedBytes:0,byMime:Object.create(null) as Record<string,number>};
    for(const match of text.matchAll(media)){
      const mime=match[1]!.length<=127?match[1]!.toLowerCase():'other',payload=match[2]!;
      embeddedMedia.count++;
      embeddedMedia.byMime[mime]=(embeddedMedia.byMime[mime] ?? 0)+1;
      embeddedMedia.estimatedBytes+=Math.floor(payload.replace(/=+$/,'').length*3/4);
    }
    const kinds=Object.keys(patterns) as (keyof typeof patterns)[];
    const capabilities={} as Record<keyof typeof patterns,Hit>;
    for(const kind of kinds)capabilities[kind]={found:false,count:0,lines:[]};
    const externalHosts=new Set<string>(),seen=new Set<string>(),outline:{line:number;title:string}[]=[];
    let lineCount=0;
    for(const {line,text:row} of lines(redactKeys(text).replace(media,'[embedded-data]'))){
      lineCount=line;
      if(!row)continue;
      for(const kind of kinds){
        const hit=capabilities[kind];
        for(const match of row.matchAll(patterns[kind])){
          if(kind==='externalHosts'){
            const host=hostname(match[0]);
            if(!host || /^(?:localhost|127\.|\[::1\])/.test(host))continue;
            if(externalHosts.size<32)externalHosts.add(host);
          }
          hit.found=true;hit.count++;
          if(hit.lines.length<5 && hit.lines.at(-1)!==line)hit.lines.push(line);
        }
      }
      if(outline.length<300 && row.length<=400){
        const title=heading(redact(row));
        if(title && !seen.has(title)){seen.add(title);outline.push({line,title});}
      }
    }
    const id=field(raw,'id');
    const app=globalThis as typeof globalThis & {TAI18n?:{t(key:string):string}};
    const reason='这是酒馆助手脚本，不能作为含 prompts 和 prompt_order 的对话预设导入。';
    return {name:label(field(raw,'name')),...(TAChatPresets.isId(id)?{id:typeof id==='string'?label(id):id}:{}),
      enabled:field(raw,'enabled')===true,...size,lineCount,whyNotPreset:app.TAI18n?.t(reason) ?? reason,
      buttons:buttonsOf(raw as Row),embeddedMedia,capabilities,externalHosts:[...externalHosts],outline};
  }
  type Range={from:number;to:number}|{startLine:number;endLine:number};
  function snippet(text:string,start=0){
    return text.slice(start,start+240).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g,'');
  }
  export function search(raw:unknown,query:string|number|Range,options:Limits & {limit?:number;contextLines?:number}={}){
    const results:{line:number;text:string;context?:{line:number;text:string}[]}[]=[];
    const limit=bounded(options.limit,100,20),radius=bounded(options.contextLines,5,0);
    const term=typeof query==='string'?query.trim().toLowerCase():'';
    const from=typeof query==='number'?query:typeof query==='object' && query?('from' in query?query.from:query.startLine):0;
    const to=typeof query==='number'?query:typeof query==='object' && query?('to' in query?query.to:query.endLine):0;
    if(!limit || (!term && !(Number.isSafeInteger(from) && from>0 && Number.isSafeInteger(to) && to>=from)))return results;
    const preceding:{line:number;text:string}[]=[];
    // Redact before cropping: a snippet starting inside a key or a long
    // embedded file must not expose a suffix of the original value.
    for(const {line,text} of lines(redact(source(raw,options).text))){
      const context=radius?{line,text:snippet(text)}:undefined;
      if(context)for(let i=results.length-1;i>=0 && line-results[i]!.line<=radius;i--)results[i]!.context!.push(context);
      const at=term?text.toLowerCase().indexOf(term):line>=from && line<=to?0:-1;
      if(at>=0 && results.length<limit){
        const start=Math.max(0,at-70);
        results.push({line,text:snippet(text,start),...(radius?{context:preceding.slice()}:{})});
      }
      if(context){
        preceding.push(context);
        if(preceding.length>radius)preceding.shift();
      }
      if((results.length===limit && line>=results.at(-1)!.line+radius) || (!term && line>=to+radius))break;
    }
    return results;
  }
}
