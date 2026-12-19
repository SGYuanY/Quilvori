// One protocol for prompts, world-book rules and the sandbox. No DOM or library access.
(() => {
  type Values = Record<string,string|number>;
  type Stages = Record<string,StatusStage|null>;
  type WarningCode = 'missing_block'|'unclosed_block'|'multiple_blocks'|'missing_field'|'invalid_number'|
    'out_of_range'|'invalid_enum'|'step_exceeded'|'no_change'|'render_mismatch'|'ceiling_mismatch';
  type Warning = {code:WarningCode; level:'warning'|'error'|'info'; label?:string; key?:string};
  type Change = {label:string;key:string;from:string|number;to:string|number;delta?:number;
    stageFrom?:string|null;stageTo?:string|null};
  type Message = {role:string;content:string;greeting?:boolean};
  type Block = {tag:string;start:number;end:number;body:string;raw:string};
  type Span = [start:number,source:string];
  const {TAStatusBuilder:b,TAStatusPreview:preview}=globalThis as typeof globalThis & {
    TAStatusBuilder:StatusProtocol;
    TAStatusPreview:{markdownParts(text:string):string[];inputLimit:number};
  };
  const {limits}=b;
  const identity:StatusTranslate=key=>key;
  const safe=(value:unknown,limit:number)=>b.wireText(b.line(value,limit));

  function compileRules(spec:StatusBarSpec,t:StatusTranslate=identity) {
    const rows:string[]=[];
    for(const field of spec.fields.slice(0,b.maxFields)){
      const details:string[]=[],rule=safe(field.rule,limits.rule);
      if(rule.trim())details.push(t('更新触发规则')+' · '+rule);
      if(field.type==='enum' && Array.isArray(field.options) && field.options.length){
        const allowed=field.options.slice(0,limits.options).map(option=>'"'+safe(option,limits.option)+'"');
        details.push(t('允许的选项')+' · '+allowed.join(' | '));
      }
      let range='';
      if(field.type==='meter'){
        const {min,max}=b.meterValues(field);
        range=' ['+min+'..'+max+']';
        if(typeof field.stepLimit==='number' && Number.isFinite(field.stepLimit) && field.stepLimit>0)
          details.push(t('单轮最大变化幅度')+' · ±'+field.stepLimit);
        if(Array.isArray(field.stages) && field.stages.length){
          details.push(t('阶段阈值规则表'));
          for(const stage of field.stages.slice(0,limits.stages)){
            if(!stage || !Number.isFinite(stage.min) || !Number.isFinite(stage.max))continue;
            const guidance=safe(stage.guidance,limits.guidance);
            details.push('  ['+stage.min+'..'+stage.max+'] '+safe(stage.label,limits.stageLabel)+(guidance?' · '+guidance:''));
          }
        }
      }
      if(details.length)rows.push('- '+b.wireText(b.labelOf(field,t))+range,...details.map(detail=>'  '+detail));
    }
    return rows.length?[t('动态变量更新规则'),t('以上一轮的值为准，只有剧情触发时才更新。'),...rows].join('\n'):'';
  }

  function compileWorldEntry(spec:StatusBarSpec,t:StatusTranslate=identity) {
    const rules=compileRules(spec,t);
    const title=safe(spec.title,limits.title).trim() || t('当前状态');
    return {comment:t(rules?'动态变量更新规则':'输出格式提示词')+' · '+title,
      content:rules || b.formatPrompt(b.formatBlock(spec,t),'',t),constant:true,enabled:true,
      keys:[] as string[],secondaryKeys:[] as string[],selective:false,order:100,position:'after_char',depth:4,outletName:''};
  }

  function resolveStage(field:StatusField,value:unknown) {
    if(field.type!=='meter' || !Array.isArray(field.stages))return null;
    const n=typeof value==='string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())?Number(value):value;
    if(typeof n!=='number' || !Number.isFinite(n))return null;
    const {min,max}=b.meterValues(field);
    if(n<min || n>max)return null;
    return field.stages.slice(0,limits.stages).find(s=>s && Number.isFinite(s.min) && Number.isFinite(s.max) &&
      s.min<=n && n<=s.max) ?? null;
  }

  // Labels are authored text, not object property paths. An old card may even
  // have two identically named fields or a label such as "__proto__".
  function fieldKeys(spec:StatusBarSpec) {
    const labels=spec.fields.slice(0,b.maxFields).map(field=>field.label);
    const reserved=new Set(labels),seen=new Set<string>();
    return labels.map(label=>{
      if(!seen.has(label)){seen.add(label);return label;}
      let n=2,key;
      do{key=label+' #'+n++;}while(reserved.has(key));
      reserved.add(key);return key;
    });
  }

  // The preview caps Markdown serialization at 256 KiB. For larger messages
  // continue to honor complete code spans, including fences crossing that cap.
  const lineStart=(text:string,at:number)=>/(?:^|[\r\n]) {0,3}$/.test(text.slice(Math.max(0,at-4),at));
  function* longProse(text:string,onFence?:(mark:string)=>void):Generator<Span>{
    const events=/`+|~{3,}/g,inline=/`+/g;
    let offset=0,match;
    while((match=events.exec(text))){
      const mark=match[0],start=match.index;
      let end:RegExpExecArray|null;
      if(mark.length>=3 && lineStart(text,start)){
        const newline=/\r\n?|\n/g;
        newline.lastIndex=events.lastIndex;
        if(!newline.test(text))break;
        const fence=mark[0]==='~'?/^ {0,3}(~{3,})[ \t]*$/gm:/^ {0,3}(`{3,})[ \t]*$/gm;
        fence.lastIndex=newline.lastIndex;
        do{end=fence.exec(text);}while(end && end[1]!.length<mark.length);
        if(!end)onFence?.(mark);
      }else{
        if(mark[0]!=='`' || mark.length>32)continue;
        inline.lastIndex=events.lastIndex;
        do{end=inline.exec(text);}while(end && end[0]!==mark);
        if(!end)continue;
      }
      yield [offset,text.slice(offset,start)];
      offset=events.lastIndex=end?end.index+end[0].length:text.length;
    }
    yield [offset,text.slice(offset)];
  }

  function* proseSpans(text:string,onFence?:(mark:string)=>void):Generator<Span>{
    const parts=preview.markdownParts(text);
    if(parts.length===1 && parts[0]===text){yield [0,text];return;}
    if(text.length>preview.inputLimit){yield* longProse(text,onFence);return;}
    // markdownParts normalizes CRLF and NUL. Only use it for boundaries and
    // always splice the original text, never a normalized copy of the message.
    let cursor=0;
    for(const [i,part] of parts.entries()){
      const start=cursor;
      for(let j=0;j<part.length;j++)if(text[cursor++]==='\r' && text[cursor]==='\n')cursor++;
      if(i%2===0)yield [start,text.slice(start,cursor)];
      else if(onFence && cursor===text.length && lineStart(text,start)){
        const opening=/^(`{3,}|~{3,})[^\n]*\n/.exec(part)?.[1];
        if(!opening)continue;
        const closing=/\n {0,3}(`{3,}|~{3,})[ \t]*$/.exec(part)?.[1];
        if(!closing || !closing.startsWith(opening))onFence(opening);
      }
    }
  }

  // Apply and adoption share the same paragraph boundaries. A copy quoted
  // inside Markdown is an example, never evidence that this bar was installed.
  function updateWrittenText(original:string|undefined,addition:string,previous?:string){
    const conflict=()=>Object.assign(new Error('原状态栏段落已更改或无法唯一定位，已保留原文。'),{code:'status-text-edited'});
    if(previous && (!original || typeof previous!=='string' || !previous.includes('</')))throw conflict();
    if(!original)return addition;
    const normalize=(value:string)=>value.replace(/\r\n?/g,'\n');
    const prior=typeof previous==='string' && previous.includes('</') ? normalize(previous) : '';
    const prefix=original+'\n\n',needle='\n\n'+normalize(addition)+'\n\n';
    let fence='',replacement:{start:number;end:number;value:string}|undefined;
    for(const [offset,source] of proseSpans(prefix,mark=>{fence=mark;})){
      const pad=offset===0?'\n\n':'';
      const bounded=pad+normalize(source);
      if(addition && bounded.includes(needle)){
        if(!prior)return original;
        if(prior!==normalize(addition))throw conflict();
      }
      if(!prior)continue;
      const target='\n\n'+prior+'\n\n',pos=bounded.indexOf(target);
      if(pos<0)continue;
      if(replacement || bounded.indexOf(target,pos+1)>=0)throw conflict();
      // Translate normalized indices back to original code units before splicing.
      let start=0;
      for(let i=0;i<pos+2-pad.length;i++)if(source[start++]==='\r' && source[start]==='\n')start++;
      let end=start;
      for(let i=0;i<prior.length;i++)if(source[end++]==='\r' && source[end]==='\n')end++;
      const value=source.slice(start,end).includes('\r\n')?normalize(addition).replaceAll('\n','\r\n'):addition;
      replacement={start:offset+start,end:offset+end,value};
    }
    if(replacement){
      let before=original.slice(0,replacement.start),after=original.slice(replacement.end);
      if(!addition){
        // Remove only the separator that belonged to the managed paragraph.
        if(before)before=before.replace(/(?:\r\n?|\n){2}$/,'');
        else after=after.replace(/^(?:\r\n?|\n){2}/,'');
      }
      return before+replacement.value+after;
    }
    if(prior)throw conflict();
    return prefix+(fence?fence+'\n\n':'')+addition;
  }

  // A new opening tag supersedes a broken one. Do not pair tags across
  // Markdown boundaries or rescan the suffix for every unmatched opening.
  function scan(text:string,target?:string){
    const blocks:Block[]=[];
    let broken=-1,fence='';
    for(const [offset,source] of proseSpans(text,mark=>{fence=mark;})){
      const tags=/<(\/?)([a-z][a-z0-9_-]{1,23})(>|(?=\s|$))/gi;
      let open:{tag:string;start:number;bodyStart:number}|undefined,match;
      while((match=tags.exec(source))){
        const tag=match[2]!.toLowerCase();
        if(target?tag!==target:b.normalizeTagName(tag)!==tag)continue;
        if(!match[3]){broken=offset+match.index;open=undefined;continue;}
        if(!match[1]){
          if(open)broken=offset+open.start;
          open={tag,start:match.index,bodyStart:tags.lastIndex};
        }else if(open?.tag===tag){
          blocks.push({tag,start:offset+open.start,end:offset+tags.lastIndex,body:source.slice(open.bodyStart,match.index),
            raw:source.slice(open.start,tags.lastIndex)});
          open=undefined;
        }else if(target)broken=offset+match.index;
      }
      if(open)broken=offset+open.start;
    }
    return {blocks,broken,fence};
  }
  function blockRanges(text:string,tagName:string){
    return scan(text,b.normalizeTagName(tagName)).blocks.map(({start,end})=>({start,end}));
  }

  // Decode the wire alphabet exactly once, including escaped ampersands.
  const plain:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"','#39':"'",'#123':'{','#125':'}','#96':'`'};
  const decode=(text:string)=>text.replace(/&(amp|lt|gt|quot|#39|#123|#125|#96);/g,(_,key:string)=>plain[key]!);
  const reading=/^(-?\d{1,7}(?:\.\d{1,3})?)(?:\/(-?\d{1,7}(?:\.\d{1,3})?))?$/;
  const interval=/\[(-?\d{1,7}(?:\.\d{1,3})?)\.\.(-?\d{1,7}(?:\.\d{1,3})?)\][ \t]*$/;

  function inferFields(body:string){
    const fields:StatusField[]=[];
    for(const row of body.split(/\r\n?|\n/)){
      if(!row.trim())continue;
      // Prefer the actual separator over e.g. the colon in "UTC:offset".
      const separator=row.indexOf(': ');
      const key=separator>=0?separator:row.search(/[:：]/);
      if(key<1 || fields.length>=b.maxFields)return null;
      const prefix=decode(row.slice(0,key).trim()),range=interval.exec(prefix);
      const label=(range?prefix.slice(0,range.index):prefix).trim();
      const value=decode(row.slice(key+1).replace(/^ /,''));
      if(!label || label.length>limits.label || value.length>limits.value)return null;
      const meter=reading.exec(value.trim());
      if(range || meter?.[2]){
        const amount=Number(meter?.[1]),max=Number(range?.[2] ?? meter?.[2]);
        const min=range?Number(range[1]):Math.min(0,amount,max-1);
        if(min>=max || min < -limits.number || max>limits.number)return null;
        fields.push({type:'meter',label,min,max,value:meter?Math.max(min,Math.min(max,amount)):min});
      }else fields.push({type:'text',label,value});
    }
    return fields.length?fields:null;
  }
  // A legacy block may supply readings without ever having had an installed
  // rendering script. Do not turn its shorthand into a new protocol failure.
  const inferred=new WeakSet<StatusBarSpec>();
  function inferSpecFromText(text:string,fallbackTag?:string):StatusBarSpec|null{
    const {blocks}=scan(text);
    let fallback:StatusBarSpec|null=null;
    for(let i=blocks.length-1;i>=0;i--){
      const block=blocks[i]!,fields=inferFields(block.body);
      if(!fields)continue;
      const spec:StatusBarSpec={tagName:block.tag,title:block.tag,theme:'minimal',fields};
      inferred.add(spec);
      if(block.tag===(fallbackTag?.toLowerCase() || 'status'))return spec;
      fallback??=spec;
    }
    return fallback;
  }

  function rowValue(row:string,{field,name}:{field:StatusField;name:string}) {
    if(!row.startsWith(name))return null;
    const suffix=row.slice(name.length),colon=suffix.search(/[:：]/);
    if(colon<0)return null;
    const prefix=suffix.slice(0,colon);
    const range=field.type==='meter'?interval.exec(prefix):null;
    if(/[^ \t]/.test(prefix.slice(0,range?.index)))return null;
    // Retain literal spaces in authored text and enum choices. Accept padded
    // values from the flexible display protocol as well.
    const raw=suffix.slice(colon+1).replace(/^ /,'');
    const literal=field.type==='enum'?field.options?.includes(raw):raw===field.value || suffix.startsWith(': ');
    return {range,value:literal?raw:raw.trim()};
  }
  function parseStatusBlock(text:string,spec:StatusBarSpec) {
    return readBlock(scan(text,b.normalizeTagName(spec.tagName)),spec);
  }
  function readBlock({blocks,broken}:ReturnType<typeof scan>,spec:StatusBarSpec,
                     pattern=new RegExp('^'+b.renderPattern(spec)+'$'),consumed?:Map<number,string>) {
    const block=blocks.at(-1);
    const warnings:Warning[]=[],values:Values=Object.create(null),stages:Stages=Object.create(null);
    const result={values,stages,warnings,found:!!block,count:blocks.length,renderable:!!block && pattern.test(block.raw)};
    if(broken>=0)warnings.push({code:'unclosed_block',level:'error'});
    if(blocks.length>1)warnings.push({code:'multiple_blocks',level:'warning'});
    if(!block){
      if(broken<0)warnings.push({code:'missing_block',level:'error'});
      return result;
    }
    const keys=fieldKeys(spec);
    // A complete block follows the order of the schema. If a row was dropped
    // or reordered, prefer longer literal keys over their shorter prefixes.
    const pending=spec.fields.slice(0,b.maxFields).map((field,i)=>({field,key:keys[i]!,name:b.labelOf(field)}));
    const rows=block.body.split(/\r\n?|\n/).map((raw,index)=>({row:decode(raw.trimStart()),index})).filter(item=>item.row);
    if(rows.length!==pending.length || !pending.every((item,i)=>rowValue(rows[i]!.row,item)))
      pending.sort((a,b)=>b.name.length-a.name.length);
    for(const {row,index} of rows){
      if(!pending.length)break;
      for(const [i,item] of pending.entries()){
        const payload=rowValue(row,item);
        if(!payload)continue;
        pending.splice(i,1);
        const {field,key}=item,{label}=field,{range,value}=payload;
        consumed?.set(index,key);
        values[key]=value;stages[key]=null;
        if(field.type==='meter'){
          const {min,max}=b.meterValues(field),match=reading.exec(value.trim());
          const ceiling=Number(match?.[2] ?? max);
          if(!match || ceiling<=min || (range && (Number(range[1])!==min || Number(range[2])!==max))){
            warnings.push({code:'invalid_number',level:'error',key,label});
          }else{
            const n=Number(match[1]);
            values[key]=n;stages[key]=resolveStage(field,n);
            if(ceiling!==max)warnings.push({code:'ceiling_mismatch',level:'warning',key,label});
            if(n<min || n>max || n>ceiling)warnings.push({code:'out_of_range',level:'error',key,label});
          }
        }else if(field.type==='enum' && !field.options?.includes(value)){
          warnings.push({code:'invalid_enum',level:'error',key,label});
        }
        break;
      }
    }
    for(const {field,key} of pending)warnings.push({code:'missing_field',level:'warning',key,label:field.label});
    if(!result.renderable && !inferred.has(spec) && !warnings.some(w=>w.code==='missing_field' || w.code==='invalid_number'))
      warnings.push({code:'render_mismatch',level:'warning'});
    return result;
  }

  function analyzeTimeline(messages:readonly Message[],spec:StatusBarSpec) {
    type Snapshot=ReturnType<typeof parseStatusBlock> & {index:number;turn:number;changes:Change[]};
    const snapshots:Snapshot[]=[],keys=fieldKeys(spec),pattern=new RegExp('^'+b.renderPattern(spec)+'$');
    for(const [index,message] of messages.entries()){
      if(message.role!=='assistant')continue;
      const parsed=readBlock(scan(message.content,b.normalizeTagName(spec.tagName)),spec,pattern),previous=snapshots.at(-1),changes:Change[]=[];
      let comparable=!!previous && keys.length>0;
      if(previous)for(const [i,key] of keys.entries()){
        const field=spec.fields[i]!,label=field.label,from=previous.values[key],to=parsed.values[key];
        if(from===undefined || to===undefined){comparable=false;continue;}
        if(from===to)continue;
        const change:Change={label,key,from,to};
        if(field.type==='meter' && typeof from==='number' && typeof to==='number'){
          change.delta=Math.round((to-from)*1000)/1000;
          change.stageFrom=previous.stages[key]?.label ?? null;
          change.stageTo=parsed.stages[key]?.label ?? null;
          if(field.stepLimit!=null && Math.abs(change.delta)>field.stepLimit)
            parsed.warnings.push({code:'step_exceeded',level:'warning',key,label});
        }
        changes.push(change);
      }
      if(comparable && !changes.length && !parsed.warnings.length)
        parsed.warnings.push({code:'no_change',level:'info'});
      snapshots.push({...parsed,index,turn:snapshots.length,changes});
    }
    return snapshots;
  }

  function renderStatusBlock(spec:StatusBarSpec,values:Values={}) {
    const fields=fieldKeys(spec).map((key,i)=>{
      const field=spec.fields[i]!;
      if(!Object.hasOwn(values,key))return field;
      const value=values[key] ?? field.value;
      if(field.type!=='meter')return {...field,value};
      const bounds=b.meterValues(field);
      return {...field,...bounds,value:typeof value==='string'?value.split('/')[0]!:value};
    });
    return b.formatBlock({...spec,fields});
  }
  function applyStatusOverride(text:string,spec:StatusBarSpec,values:Values={}) {
    const prefix=text?text+'\n\n':'';
    const scanned=scan(prefix,b.normalizeTagName(spec.tagName)),{blocks,broken,fence}=scanned,last=blocks.at(-1);
    if(last && broken<last.start){
      const consumed=new Map<number,string>(),parsed=readBlock(scanned,spec,undefined,consumed);
      for(const {key,level} of parsed.warnings)if(key!==undefined && level==='error')delete parsed.values[key];
      const rendered=renderStatusBlock(spec,{...parsed.values,...values});
      const parts=last.body.split(/(\r\n?|\n)/);
      if(parts.some((row,i)=>i%2===0 && (row || i!==0 && i!==parts.length-1) && !consumed.has(i/2))){
        // Retain unknown, repeated and blank lines byte for byte. Replace
        // only the recognized rows and insert any genuinely missing fields.
        const keys=fieldKeys(spec),lines=rendered.split('\n'),missing=new Set(keys);
        for(const [index,key] of consumed){
          missing.delete(key);
          if(Object.hasOwn(values,key))parts[index*2]=lines[keys.indexOf(key)+1]!;
        }
        const newline=parts[1] || '\n';
        let body=parts.join('');
        for(const key of missing){
          if(!/[\r\n]$/.test(body))body+=newline;
          body+=lines[keys.indexOf(key)+1]+newline;
        }
        return text.slice(0,last.start+last.tag.length+2)+body+text.slice(last.end-last.tag.length-3);
      }
      return text.slice(0,last.start)+rendered+text.slice(last.end);
    }
    // Never guess where an unterminated block ends. Close a dangling Markdown
    // fence before appending, without deleting any of the original text.
    return prefix+(fence?fence+'\n\n':'')+renderStatusBlock(spec,values);
  }
  const compiler:StatusRuleCompiler={compileRules,compileWorldEntry};
  Object.assign(globalThis,{TAStatusLive:{...compiler,resolveStage,fieldKeys,blockRanges,updateWrittenText,inferSpecFromText,parseStatusBlock,
    analyzeTimeline,renderStatusBlock,applyStatusOverride}});
})();
