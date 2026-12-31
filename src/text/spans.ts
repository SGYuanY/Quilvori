// All offsets refer to the original UTF-16 string, with an exclusive end.
// Scanners never execute source text. Markup and data regions can overlap
// macros (a bare macro in YAML is both protected prose and a diagnostic).
namespace TATextSpans {
  export type Range={start:number;end:number};
  export type Boundary=Range & {incomplete?:boolean;limited?:boolean};
  export type Part=string|Macro;
  export type Macro=Boundary & {kind:'macro'|'comment';depth:number;parentStart?:number;parts:Part[][];
    owner?:'yaml';bare?:boolean};
  export type Template=Boundary & {kind:'ejs';dynamic:boolean;references:(Range & {name:string;path:string})[]};
  type Fault=Boundary & {kind:'invalid'};
  export type Atom=Macro|Template|Fault;
  export const inputLimit=256*1024,maxNodes=16000;
  export const bounded=(value:number|undefined,fallback:number,ceiling:number)=>
    Number.isFinite(value)?Math.max(1,Math.min(ceiling,Math.floor(value!))):fallback;

  export function macroName(node:Macro){
    const part=node.parts[0]!;
    const first=typeof part[0]==='string'?part[0].trim():'';
    if(first.startsWith('//'))return '//';
    return part.length===1?first:'';
  }
  export function outletName(node:Macro){
    if(node.incomplete || node.limited || node.parts.length!==2 || macroName(node).toLowerCase()!=='outlet')return;
    const arg=node.parts[1]!;
    if(!arg.length)return '';
    if(arg.length===1 && typeof arg[0]==='string' && !arg[0].includes('<%'))return arg[0].trim();
  }
  // Renaming prose must also protect literal addresses in examples, comments
  // and text past the evaluation limits. This scan never expands a macro.
  export function* outletRanges(text:string):Generator<Range>{
    for(const hit of text.matchAll(/\{\{\s*outlet\s*::[^{}]+\}\}/gi))
      yield {start:hit.index!,end:hit.index!+hit[0].length};
  }

  // EJS closes at its first delimiter, even inside a JS string. Accept only
  // complete literal arguments; never guess a path from a partial expression.
  function template(source:string,start:number):Template{
    const close=source.indexOf('%>',start+2),stop=close<0?source.length:close;
    const references:Template['references']=[];
    let i=start+2,dynamic=false;
    if('=-_#%'.includes(source[i] ?? ''))i++;
    const space=()=>{while(i<stop && /\s/.test(source[i]!))i++;};
    function quoted(){
      const quote=source[i++]!,begin=i;
      let literal=true;
      while(i<stop){
        const c=source[i++]!;
        if(c===quote)return literal?{start:begin,end:i-1,path:source.slice(begin,i-1)}:undefined;
        if(c==='\\'){literal=false;i++;}
        if(quote==='\x60' && c==='$' && source[i]==='{')literal=false;
      }
    }
    const comment=source[start+2]==='#' || source[start+2]==='%';
    while(!comment && i<stop){
      space();
      if(i>=stop)break;
      if(source[i]===';' || (i===stop-1 && /[-_]/.test(source[i]!))){i++;continue;}
      if(source.startsWith('//',i)){
        while(i<stop && !/[\r\n]/.test(source[i]!))i++;
        continue;
      }
      if(source.startsWith('/*',i)){
        let end=i+2;
        while(end<stop && !source.startsWith('*/',end))end++;
        if(end>=stop){dynamic=true;break;}
        i=end+2;continue;
      }
      if(/['"\x60]/.test(source[i]!)){quoted();dynamic=true;continue;}
      if(!/[\w$]/.test(source[i]!)){dynamic=true;i++;continue;}
      const from=i++;
      while(i<stop && /[\w$]/.test(source[i]!))i++;
      const name=source.slice(from,i).toLowerCase();
      space();
      if(!['getvar','getwi','getglobalvar'].includes(name) || source[i]!=='('){dynamic=true;continue;}
      i++;space();
      const args:Template['references']=[];
      while(i<stop && /['"\x60]/.test(source[i]!)){
        const arg=quoted();
        if(!arg)break;
        args.push({...arg,name});space();
        if(source[i]===')'){
          for(const ref of args)references.push(ref);
          i++;break;
        }
        if(source[i]!==',')break;
        i++;space();
      }
      if(source[i-1]!==')')dynamic=true;
    }
    return {kind:'ejs',start,end:close<0?stop:close+2,references,dynamic:dynamic || close<0,
      ...(close<0 && {incomplete:true})};
  }

  // The authoring linter and its seeded preview use the same tree as the
  // context simulator. Only the simulator treats EJS as opaque at this stage.
  export function parse(input:string,depth=24,report:(code:string,at:number)=>void=()=>{},
      options:{templates?:boolean;fullText?:boolean}={}){
    const source=options.fullText?input:input.slice(0,inputLimit);
    const root:Part[]=[],stack:Macro[]=[],nodes:Macro[]=[],atoms:Atom[]=[],templates:Template[]=[];
    const errors:{code:string;at:number}[]=[];
    function issue(code:string,at:number){errors.push({code,at});report(code,at);}
    let parts=root,cursor=0,count=0,limited=false,incomplete=false;
    const literal=(end:number)=>{if(cursor<end)parts.push(source.slice(cursor,end));};
    const pattern=options.templates?/\{\{|\}\}|::|<%/g:/\{\{|\}\}|::/g;
    const commentHead=/\s*\/\//y;
    let match:RegExpExecArray|null;
    depth=bounded(depth,24,48);
    while((match=pattern.exec(source))){
      const at=match.index,top=stack.at(-1),token=match[0];
      if(token==='::' && !top)continue;
      // Literal closing braces (e.g. nested JSON) are lint evidence only.
      if(token==='}}' && !top){
        if(!options.templates || errors.length<maxNodes)issue('extraClose',at);
        continue;
      }
      if(++count>maxNodes || (token==='{{' && stack.length>=depth)){
        issue('limit',at);limited=true;
        if(!top)atoms.push({kind:'invalid',start:at,end:input.length,limited:true});
        break;
      }
      if(token==='<%'){
        if(stack.some(node=>node.kind==='comment'))continue;
        const item=template(source,at);
        templates.push(item);
        if(!top)atoms.push(item);
        if(item.incomplete){issue('unclosedEjs',at);incomplete=true;}
        pattern.lastIndex=item.end;
        continue;
      }
      literal(at);
      if(token==='{{'){
        commentHead.lastIndex=at+2;
        const comment=commentHead.test(source);
        const node:Macro={kind:comment?'comment':'macro',start:at,end:0,depth:stack.length,
          ...(top && {parentStart:top.start}),parts:[[]]};
        if(!top)atoms.push(node);
        parts.push(node);nodes.push(node);stack.push(node);parts=node.parts[0]!;
      }else if(token==='}}'){
        top!.end=at+2;stack.pop();parts=stack.at(-1)?.parts.at(-1) ?? root;
      }else{
        parts=[];top!.parts.push(parts);
      }
      cursor=at+2;
    }
    if(stack.length){
      for(const open of stack){
        open.end=input.length;
        if(limited || source.length<input.length)open.limited=true;
        else open.incomplete=incomplete=true;
        if(!limited)issue('unclosed',open.start);
      }
      root[root.length-1]=source.slice(stack[0]!.start);
    }else literal(source.length);
    if(!limited && source.length<input.length){
      issue('limit',source.length);limited=true;
      if(!stack.length)atoms.push({kind:'invalid',start:source.length,end:input.length,limited:true});
    }
    return {root,nodes,atoms,templates,errors,limited,incomplete};
  }

  // Structural consumers can traverse long manuscripts. Only expansion uses
  // the 256 KiB input budget; both modes retain nesting and node limits.
  export function expressions(text:string,fullText=false){
    return parse(text,undefined,undefined,{templates:true,fullText});
  }

  export type Code=Boundary & {kind:'fence'|'inline';mark:string;bodyStart:number;bodyEnd:number;info:string};
  // A successful search consumes its entire match. A failed inline search
  // cannot recur for that delimiter length (there are at most 32 lengths).
  export function codeAt(text:string,start:number,mark:string):Code|undefined{
    const after=start+mark.length;
    if(mark.length>=3 && /(?:^|[\r\n]) {0,3}$/.test(text.slice(Math.max(0,start-4),start))){
      const newline=/\r\n?|\n/g;newline.lastIndex=after;
      const lineEnd=newline.exec(text);
      const bodyStart=lineEnd?newline.lastIndex:text.length;
      const info=text.slice(after,lineEnd?.index ?? text.length).trim();
      if(mark[0]==='~' || !info.includes('\x60')){
        const fence=mark[0]==='~'?/^ {0,3}(~{3,})[ \t]*$/gm:/^ {0,3}(\x60{3,})[ \t]*$/gm;
        fence.lastIndex=bodyStart;
        let close:RegExpExecArray|null;
        do{close=fence.exec(text);}while(close && close[1]!.length<mark.length);
        return {kind:'fence',mark,info,start,bodyStart,bodyEnd:close?.index ?? text.length,
          end:close?fence.lastIndex:text.length,...(!close && {incomplete:true})};
      }
    }
    if(mark[0]==='\x60' && mark.length<=32){
      const inline=/\x60+/g;inline.lastIndex=after;
      let close:RegExpExecArray|null;
      while((close=inline.exec(text))){
        if(close[0]===mark)return {kind:'inline',mark,info:'',start,end:inline.lastIndex,bodyStart:after,bodyEnd:close.index};
      }
    }
  }
  export function markdown(text:string){
    const tokens=/\x60+|~{3,}/g,spans:Code[]=[];
    let match:RegExpExecArray|null;
    while((match=tokens.exec(text))){
      const span=codeAt(text,match.index,match[0]);
      if(span){spans.push(span);tokens.lastIndex=span.end;}
    }
    return spans;
  }
  export function* outside(text:string,spans:readonly Range[]):Generator<[number,string]>{
    let cursor=0;
    for(const {start,end} of spans){
      if(start>cursor)yield [cursor,text.slice(cursor,start)];
      cursor=Math.max(cursor,end);
    }
    if(cursor<text.length)yield [cursor,text.slice(cursor)];
  }

  export type Tag=Boundary & {kind:'tag';tag:string;bodyStart:number;bodyEnd:number};
  const tagPattern=/<(\/?)([a-z][a-z0-9_-]{1,23})(>|(?=\s|$))/gi;
  // A new opening supersedes a broken one. Never pair a protocol across a
  // Markdown boundary. Status inference can supply its own tag-name policy.
  export function protocol(text:string,target?:string,accept?:(tag:string)=>boolean,offset=0,
      insideExpression?:(start:number)=>boolean){
    const tags:Tag[]=[];
    let open:Tag|undefined,broken=-1;
    function abandon(end:number){
      if(open){
        open.incomplete=true;open.end=open.bodyEnd=end;
        broken=open.start;open=undefined;
      }
    }
    for(const match of text.matchAll(tagPattern)){
      const tag=match[2]!.toLowerCase(),start=offset+match.index!,end=start+match[0].length;
      if(insideExpression?.(start))continue;
      if(target?tag!==target:accept && !accept(tag))continue;
      if(!match[3]){
        abandon(start);broken=start;
        tags.push({kind:'tag',tag,start,end,bodyStart:end,bodyEnd:end,incomplete:true});
      }else if(!match[1]){
        abandon(start);
        open={kind:'tag',tag,start,end,bodyStart:end,bodyEnd:end};
        tags.push(open);
      }else if(open?.tag===tag){
        open.end=end;open.bodyEnd=start;open=undefined;
      }else if(target)broken=start;
    }
    abandon(offset+text.length);
    return {tags,broken};
  }

  // ST aliases and HTML are prose, even when written as balanced tags.
  const proseNames=new Set(('start user char html head body title base link meta style script noscript template slot '+
    'iframe frame frameset object embed applet form input button select option optgroup textarea fieldset legend '+
    'label output datalist img picture source track audio video canvas svg math plaintext xmp listing noembed '+
    'noframes abbr address area article aside bdi bdo blockquote br caption cite code col colgroup data dd del '+
    'details dfn dialog div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr ins kbd li main '+
    'map mark menu meter nav ol param pre progress rp rt ruby samp search section small span strong sub summary '+
    'sup table tbody td th thead tfoot time tr ul var wbr marquee basefont center font strike big tt').split(' '));
  function proseTags(text:string,code:Code[],atoms:Atom[],names:readonly string[]=[]){
    const declared=new Set(['status',...names.map(name=>name.toLowerCase())]);
    const tags:Tag[]=[];
    let index=0;
    for(const [offset,part] of outside(text,code)){
      // An unknown name only becomes a protocol when paired in this part.
      // In particular, it cannot interrupt a declared status block.
      const pending=new Map<string,Tag[]>();
      for(const match of part.matchAll(tagPattern)){
        if(!match[3])continue;
        const tag=match[2]!.toLowerCase(),start=offset+match.index!,end=start+match[0].length;
        if(proseNames.has(tag))continue;
        while(index<atoms.length && atoms[index]!.end<=start)index++;
        if(index<atoms.length && atoms[index]!.start<=start)continue;
        const stack=pending.get(tag) ?? [];
        if(match[1]){
          const open=stack.pop();
          if(open){open.bodyEnd=start;open.end=end;delete open.incomplete;}
        }else{
          // As in protocol(), a fresh status bar supersedes a broken one.
          const previous=declared.has(tag) && stack.pop();
          if(previous)previous.bodyEnd=previous.end=start;
          const stop=offset+part.length;
          const item:Tag={kind:'tag',tag,start,end:stop,bodyStart:end,bodyEnd:stop,incomplete:true};
          stack.push(item);pending.set(tag,stack);tags.push(item);
        }
      }
    }
    return tags.filter(item=>!item.incomplete || declared.has(item.tag));
  }

  type DataKind='initvar'|'mvu_update'|'yaml'|'json-patch'|'quote';
  type Data=Boundary & {kind:DataKind};
  export type Span=Atom|Code|Tag|Data;
  // Each scanner emits in source order. Linear merge also keeps outer
  // boundaries before inner ones when they have the same starting offset.
  function ordered(left:Span[],right:Span[]){
    const result:Span[]=[];
    let a=0,b=0;
    while(a<left.length && b<right.length){
      const x=left[a]!,y=right[b]!;
      if(x.start<y.start || x.start===y.start && x.end>=y.end){result.push(x);a++;}
      else{result.push(y);b++;}
    }
    return result.concat(left.slice(a),right.slice(b));
  }
  function cover(spans:Span[],joinAdjacent=true){
    const protectedRanges:Range[]=[];
    for(const {start,end} of spans){
      const last=protectedRanges.at(-1);
      if(last && (start<last.end || joinAdjacent && start===last.end))last.end=Math.max(last.end,end);
      else protectedRanges.push({start,end});
    }
    return protectedRanges;
  }
  // Splitting a world-book entry must keep indentation and the closing line
  // break with the fence. Adjacent macros can still be split between them.
  export function literalRanges(text:string,fencesOnly=false){
    const code=markdown(text).filter(span=>!fencesOnly || span.kind==='fence');
    for(const item of code)if(item.kind==='fence'){
      while(item.start && text[item.start-1]===' ')item.start--;
      if(text[item.end]==='\r')item.end++;
      if(text[item.end]==='\n')item.end++;
    }
    if(fencesOnly)return code;
    return cover(ordered(code,expressions(text,true).atoms),false);
  }
  function dialogue(text:string,skip:Range[]){
    const pairs:Record<string,string>={'"':'"',"'":"'",'“':'”','‘':'’','「':'」','『':'』'};
    const blankLine=/[ \t]*[\r\n]/y;
    const result:Data[]=[];
    let waiting='',start=0,index=0;
    for(let i=0;i<text.length;i++){
      while(index<skip.length && skip[index]!.end<=i)index++;
      if(index<skip.length && skip[index]!.start<=i){i=skip[index]!.end-1;continue;}
      const c=text[i]!;
      if(c==='\\'){i++;continue;}
      if(waiting && (c==='\n' || c==='\r' && text[i+1]!=='\n')){
        blankLine.lastIndex=i+1;
        if(blankLine.test(text))waiting='';
      }
      if(c==="'" && /[a-z0-9]/i.test(text[i-1] ?? '') && (!waiting || /[a-z0-9]/i.test(text[i+1] ?? '')))continue;
      if(!waiting && pairs[c]){waiting=pairs[c]!;start=i;}
      else if(c===waiting){result.push({kind:'quote',start,end:i+1});waiting='';}
    }
    return result;
  }

  function sections(text:string,code:Range[]){
    const result:Data[]=[];
    let current:Data|undefined;
    let index=0;
    for(const match of text.matchAll(/\[(\/?)(initvar|mvu_update)\]/gi)){
      while(index<code.length && code[index]!.end<=match.index!)index++;
      if(index<code.length && code[index]!.start<=match.index!)continue;
      const kind=match[2]!.toLowerCase() as 'initvar'|'mvu_update';
      if(match[1]){
        if(current?.kind===kind){current.end=match.index!+match[0].length;current=undefined;}
      }else{
        if(current)current.end=match.index!;
        current={kind,start:match.index!,end:text.length};
        result.push(current);
      }
    }
    return result;
  }
  // YAML block headers allow indicators and a comment, never inline prose.
  const blockScalar=/^[|>](?:[+-][1-9]?|[1-9][+-]?)?(?:[ \t]+(?:#.*)?)?$/;
  function yamlLine(raw:string,start:number){
    const body=raw.trimStart(),spaces=raw.length-body.length;
    const list=/^-(?:[ \t]|$)/.test(body);
    // Marked documents may have keys containing spaces or a macro. Require
    // compact keys when inferring an unmarked mapping in a manuscript.
    const key=/^(?:-[ \t]+)?[\p{L}\p{M}\p{N}_.-]+:(?=[ \t]|$)/u.exec(body);
    const field=key ?? /^[^#:|>\s][^:]*:(?=[ \t]|$)/.exec(body);
    const value=field?body.slice(field[0].length).trimStart():list?body.slice(1).trimStart():body;
    const block=blockScalar.test(value);
    // Speech cues work across alphabets. ST speakers can also exchange short
    // unpunctuated replies. Keep numeric, boolean and null macro keys as data.
    const sentence=!!field && !list && !block && (/^[“‘「『]/.test(value) || /[.!?。！？…]["'”’」』]?\s*$/.test(value));
    const reply=/^\{\{(?:user|char)\}\}:/i.test(body) && /^["']?\p{L}/u.test(value) &&
      !/^(?:true|false|null)(?:[ \t]+(?:#.*)?)?$/i.test(value);
    return {start,end:start+raw.length,body,spaces,list,key:!!key,field:!!field,block,
      empty:!value || value.startsWith('#'),speech:sentence || reply,dialogue:sentence && !key};
  }
  // Delay one line so neither end of a dialogue run can be appended to
  // neighbouring mappings. A single punctuation mark in a value is allowed.
  function* yamlLines(text:string){
    let previous:ReturnType<typeof yamlLine>|undefined;
    for(const match of text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)){
      const line=yamlLine(match[1]!,match.index!);
      if(previous){
        if(previous.speech && line.speech && previous.spaces===line.spaces)previous.dialogue=line.dialogue=true;
        yield previous;
      }
      previous=line;
    }
    if(previous)yield previous;
  }
  // A fence or InitVar owns even a single scalar. In prose, wait for a
  // second structural line before committing a possible mapping.
  function yamlRegions(text:string,code:Code[],sections:Data[]){
    const lines:Data[]=[],docs:Data[]=[],fenced:Data[]=[],init:Data[]=[];
    const fences=code.filter(item=>item.kind==='fence');
    for(const item of fences)if(/^(?:yaml|yml)(?:\s|$)/i.test(item.info))
      fenced.push({kind:'yaml',start:item.bodyStart,end:item.bodyEnd});
    for(const item of sections)if(item.kind==='initvar'){
      const close='[/initvar]',closed=text.slice(item.end-close.length,item.end).toLowerCase()===close;
      init.push({kind:'yaml',start:item.start+'[InitVar]'.length,end:closed?item.end-close.length:item.end});
    }
    // Inline code can be part of a YAML value, including a block scalar.
    const skip=cover(ordered(fences,sections));
    let current:Data|undefined,indent=0,empty=false,scalar=-1,index=0,gap=false;
    let doc:{start:number;scalar:number;evidence:boolean}|undefined;
    for(const line of yamlLines(text)){
      const {start,end,body,spaces,list,key,field,block,dialogue}=line;
      while(index<skip.length && skip[index]!.end<=start+spaces)index++;
      if(index<skip.length && skip[index]!.start<=start+spaces){
        current=undefined;doc=undefined;scalar=-1;continue;
      }
      if(!body){gap=true;continue;}
      const continuation=scalar>=0 && spaces>scalar;
      if(gap && !continuation){current=undefined;scalar=-1;}
      gap=false;
      // A Markdown horizontal rule alone must not hide the manuscript.
      const marker=!spaces && /^(---|\.\.\.)[ \t]*(?:#.*)?$/.exec(body);
      if(marker){
        if(doc?.evidence){
          docs.push({kind:'yaml',start:doc.start,end});doc=undefined;
        }else doc=marker[1]==='---'?{start,scalar:-1,evidence:false}:undefined;
        current=undefined;scalar=-1;continue;
      }
      // Validate the whole candidate between rules. One colon cannot turn
      // a scene into YAML. A scalar's indented text is opaque across gaps.
      if(doc && !(doc.scalar>=0 && spaces>doc.scalar)){
        const flow=/^[\[\]{}]/.test(body) && !body.startsWith('{{');
        const structural=field || list || flow || block || /^\{\{(?:user|char)\}\}[ \t]*(?:#.*)?$/i.test(body);
        if(!spaces && !structural && !body.startsWith('#'))doc=undefined;
        else{
          doc.evidence ||= structural && !dialogue;
          doc.scalar=block?spaces:-1;
        }
      }
      const mapping=key && !dialogue;
      if(current && (continuation || mapping || (spaces>indent && list && (empty || lines.at(-1)===current)))){
        if(lines.at(-1)!==current)lines.push(current);
        current.end=end;
        if(continuation)continue;
      }else{
        current=mapping?{kind:'yaml',start,end}:undefined;
        indent=spaces;
      }
      empty=line.empty;
      scalar=block?spaces:-1;
    }
    const regions=cover(ordered(ordered(lines,docs),ordered(init,fenced)));
    return regions.map(({start,end}):Data=>({kind:'yaml',start,end}));
  }

  // Keys belong to the immediate object. A list may replace its individual
  // patches only if they are direct children separated by commas.
  function patches(text:string,skip:Range[]){
    type Frame={start:number;close:string;from:number;op:boolean;path:boolean;next:number};
    const result:Data[]=[];
    const stack:Frame[]=[],tokens=/[\[\]{}"\\\r\n]/g;
    let quote=-1,index=0,match:RegExpExecArray|null;
    function nonspace(at:number){
      while(at<text.length && /\s/.test(text[at]!))at++;
      return at;
    }
    function finish(end:number,incomplete=false){
      const frame=stack.pop()!,array=frame.close===']';
      if(array){
        if(result.length===frame.from || frame.next!==(incomplete?end:end-1))return;
      }else if(!frame.op || (!frame.path && !incomplete))return;
      result.length=frame.from;
      result.push({kind:'json-patch',start:frame.start,end,...(incomplete && {incomplete})});
      const parent=stack.at(-1);
      if(!array && parent?.close===']' && parent.next===frame.start){
        const after=nonspace(end);
        if(text[after]===','){
          const next=nonspace(after+1);
          parent.next=text[next]==='{' || next===text.length?next:-1;
        }else parent.next=text[after]===']' || after===text.length?after:-1;
      }
    }
    while((match=tokens.exec(text))){
      const c=match[0],at=match.index,frame=stack.at(-1);
      while(index<skip.length && skip[index]!.end<=at)index++;
      if(index<skip.length && skip[index]!.start<=at){tokens.lastIndex=skip[index]!.end;continue;}
      if(quote>=0){
        if(c==='\\'){tokens.lastIndex++;continue;}
        if(c==='\n' || c==='\r')quote=-1;
        if(c==='"'){
          const key=text.slice(quote+1,at);
          if(frame?.close==='}' && (key==='op' || key==='path') && text[nonspace(at+1)]===':')frame[key]=true;
          quote=-1;
        }
      }else if(c==='[' || c==='{'){
        const next=nonspace(at+1);
        if(!frame && text[next]!==(c==='['?'{':'"'))continue;
        stack.push({start:at,close:c==='['?']':'}',from:result.length,op:false,path:false,next});
      }else if(frame && c==='"')quote=at;
      else if(frame?.close===c)finish(at+1);
    }
    while(stack.length)finish(text.length,true);
    return result;
  }

  // A colon inside a comment, quoted string or indented block scalar does
  // not introduce a plain value. Preserve ownership without warning there.
  function yamlLiterals(text:string,yaml:Data[]){
    const ranges:Range[]=[];
    for(const region of yaml){
      let scalar=-1;
      for(const line of text.slice(region.start,region.end).matchAll(/[^\r\n]+/g)){
        const raw=line[0],body=raw.trimStart(),indent=raw.length-body.length,start=region.start+line.index!;
        if(!body)continue;
        if(scalar>=0 && indent>scalar){
          if(raw.includes('{{'))ranges.push({start,end:start+raw.length});
          continue;
        }
        scalar=blockScalar.test(body.replace(/^(?:[^:#]+:|-)[ \t]+/,''))?indent:-1;
        if(!raw.includes('{{'))continue;
        for(const literal of raw.matchAll(/(?:^|[ \t,[{])(?:#.*|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/g)){
          const from=start+literal.index!;
          ranges.push({start:from,end:from+literal[0].length});
        }
      }
    }
    return ranges;
  }
  function ownYaml(text:string,nodes:Macro[],yaml:Data[]){
    const bareMacros:Macro[]=[];
    const literals=nodes.length?yamlLiterals(text,yaml):[];
    let index=0,literal=0;
    for(const node of nodes){
      while(index<yaml.length && yaml[index]!.end<=node.start)index++;
      const region=yaml[index];
      if(!region || region.start>node.start || node.end>region.end)continue;
      node.owner='yaml';
      if(node.depth || node.incomplete || node.limited || !/^(user|char)$/i.test(macroName(node)))continue;
      while(literal<literals.length && literals[literal]!.end<=node.start)literal++;
      if(literal<literals.length && literals[literal]!.start<=node.start){node.bare=false;continue;}
      // A macro opening a plain scalar is hazardous even with a text
      // suffix. A word-internal hyphen is not a sequence indicator.
      let before=node.start-1;
      while(before>=region.start && /[ \t]/.test(text[before]!))before--;
      const list=text[before]==='-' && before+1<node.start &&
        (before===region.start || /[ \t\r\n]/.test(text[before-1]!));
      node.bare=before<region.start || /[:\r\n,[{]/.test(text[before]!) || list;
      if(node.bare)bareMacros.push(node);
    }
    return bareMacros;
  }

  export function scan(text:string,options:{quotes?:boolean;tags?:readonly string[];maxDepth?:number}={}){
    // The expansion cap must not turn trailing prose into code. Structural
    // consumers scan the complete source, still respecting node/depth caps.
    const tree=parse(text,options.maxDepth,undefined,{templates:true,fullText:true});
    if(text.length>inputLimit){
      tree.limited=true;tree.errors.push({code:'limit',at:inputLimit});
      for(const node of tree.nodes)if(node.end>inputLimit)node.limited=true;
      for(const item of tree.templates)if(item.end>inputLimit)item.limited=true;
    }
    const code=markdown(text),tags=proseTags(text,code,tree.atoms,options.tags);
    const invalid=tree.atoms.filter(item=>item.kind==='invalid');
    let spans=ordered(tree.nodes,tree.templates);
    spans=ordered(ordered(spans,invalid),code);
    const skip=cover(spans),data=sections(text,skip),yaml=yamlRegions(text,code,data);
    const bareMacros=ownYaml(text,tree.nodes,yaml);
    for(const group of [tags,data,yaml,patches(text,skip)])spans=ordered(spans,group);
    if(options.quotes)spans=ordered(spans,dialogue(text,cover(spans)));
    const protectedRanges=cover(spans);
    const prose:Range[]=[];
    let start=0;
    for(const item of protectedRanges){
      if(item.start>start)prose.push({start,end:item.start});
      start=item.end;
    }
    if(start<text.length)prose.push({start,end:text.length});
    return {spans,macros:tree.nodes,templates:tree.templates,protectedRanges,prose,bareMacros,
      diagnostics:tree.errors,incomplete:tree.incomplete || spans.some(item=>item.incomplete),limited:tree.limited};
  }
}
