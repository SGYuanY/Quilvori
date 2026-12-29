/// <reference lib="dom" />
// Each checkbox addresses one piece of one edition of the author's file.
(() => {
  type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'gb18030';
  type Format = 'txt' | 'json';
  type Segment = string | number;
  type Part = {key:string; label:string; text:string};
  const categories = ['appearance','personality','style','world','other'] as const;
  type Category = typeof categories[number];
  // A null body marks an older, retitled edition whose original file was never stored.
  type Document = {name:string; format:Format; encoding:Encoding; parts:Part[]; category?:Category; body?:string|null};
  const limits = Object.freeze({bytes:2 * 1024 * 1024, parts:4096});
  const maxAddress = 4096, maxDepth = 64, maxDecoded = 8 * limits.bytes;
  const encodings:readonly Encoding[] = ['utf-8','utf-16le','utf-16be','gb18030'];
  const object = (value:unknown):value is Record<string, unknown> =>
    value!==null && typeof value==='object' && !Array.isArray(value);
  function fail(reason:string):never {
    const code='writing.'+reason;
    throw Object.assign(new Error(code),{code});
  }
  function encodingOf(bytes:Uint8Array, requested:string):Encoding {
    if(requested==='auto'){
      if(bytes[0]===0xff && bytes[1]===0xfe)return 'utf-16le';
      if(bytes[0]===0xfe && bytes[1]===0xff)return 'utf-16be';
      return 'utf-8';
    }
    const label=requested.toLowerCase();
    if(label==='gbk')return 'gb18030';
    if(!encodings.includes(label as Encoding))fail('encoding');
    return label as Encoding;
  }
  function decode(bytes:Uint8Array, encoding:Encoding):string {
    let source:string;
    try {source=new TextDecoder(encoding,{fatal:true}).decode(bytes);}
    catch {return fail('encoding');}
    // A BOM-less UTF-16 file can look like valid UTF-8 interspersed with NULs.
    if(/[\x00-\x08\x0e-\x1f]/.test(source))fail('encoding');
    return source;
  }
  function address(format:Format, tokens:readonly (Segment|null)[]):string {
    const key=format+':'+JSON.stringify(tokens);
    if(key.length>maxAddress || tokens.length>maxDepth+2)fail('limit');
    return key;
  }
  function pathLabel(path:readonly Segment[]):string {
    return path.map(key=>typeof key==='number'?'['+key+']':
      key==='' || /[→\[\]\r\n\t]|^\d+$/.test(key)?JSON.stringify(key):key).join(' → ') || '$';
  }
  function partsOf(key:string,format:Format):(Segment|null)[]|null {
    if(!key.startsWith(format+':') || key.length>maxAddress)return null;
    try{
      const p:unknown=JSON.parse(key.slice(format.length+1));
      if(!Array.isArray(p) || p.length>maxDepth+2 || key!==format+':'+JSON.stringify(p))return null;
      if(format==='json' && p.every(v=>typeof v==='string' || Number.isSafeInteger(v) && v>=0))return p;
      if(format==='txt' && p.length>=2 && p.slice(0,-2).every(v=>typeof v==='string') &&
        (p.at(-2)===null || typeof p.at(-2)==='string') && Number.isSafeInteger(p.at(-1)) && p.at(-1)!==0)return p;
    }catch{ /* Invalid stored address. */ }
    return null;
  }
  function textLabel(path:readonly (Segment|null)[]):string {
    const group=path.slice(0,-2) as string[],field=path.at(-2),paragraph=Number(path.at(-1));
    if(typeof field==='string')group.push(field);
    if(field===null || paragraph!==1)group.push('¶'+Math.abs(paragraph));
    return pathLabel(group);
  }
  function add(list:Part[],key:string,label:string,text:string) {
    if(list.length>=limits.parts || label.length>maxAddress)fail('limit');
    list.push({key,label,text});
  }
  const female=/女(?:主角?|主人公|一号|一號)|\b(?:heroine|female (?:lead|protagonist|main character))\b/i;
  const male=/男(?:主角?|主人公|一号|一號)|\b(?:hero|male (?:lead|protagonist|main character))\b/i;
  const exactRole=/^(?:[女男](?:主角?|主人公|一[号號])|(?:the )?(?:heroine|hero|(?:female|male) (?:lead|protagonist|main character)))$/i;
  function heading(line:string):{title:string; level:number}|null {
    const s=line.trim();
    const md=/^(#{1,6})[ \t]*(\S.*)$/.exec(s);
    if(md)return {title:md[2]!.replace(/\s+#+$/,'').trim(),level:md[1]!.length};
    const bracket=/^(?:【([^【】]+)】|\[([^\[\]]+)\])$/.exec(s);
    const colon=/^([^:：。！？!?]{1,80})[:：]\s*$/.exec(s);
    if(bracket || colon){
      const title=(bracket?.[1] || bracket?.[2] || colon?.[1] || '').trim();
      if(title)return {title,level:female.test(title)||male.test(title)?1:bracket?2:3};
    }
    if(/^(?:第[一二三四五六七八九十百千零〇\d]+[章节節卷幕]|chapter\s+\d+\b).{0,50}$/i.test(s) ||
      /^(?:[男女]主(?:角)?(?:外貌|人物|角色)?(?:档案|檔案)?|(?:female|male) lead(?: profile)?)$/i.test(s))return {title:s,level:1};
    return null;
  }
  function textParts(source:string,spans?:[number,number][]):Part[]{
    const list:Part[]=[],stack:{title:string;level:number}[]=[],counts=new Map<string,number>();
    let start=-1,end=0,field:string|null=null;
    function flush(){
      if(start<0)return;
      const path=[...stack.map(v=>v.title),field],parent=JSON.stringify(path);
      const n=(counts.get(parent)||0)+1;counts.set(parent,n);
      const location=[...path,n];
      add(list,address('txt',location),textLabel(location),source.slice(start,end));
      spans?.push([start,end]);
      start=-1;field=null;
    }
    // Track offsets in the original string so multi-line quotations retain CRLF and indentation.
    for(const m of source.matchAll(/[^\r\n]+|\r\n|\r|\n/g)){
      const line=m[0];
      if(line==='\n'||line==='\r'||line==='\r\n'){
        if(start>=0 && m.index!==end)flush();
        continue;
      }
      if(!line.trim()){flush();continue;}
      const h=heading(line);
      if(h){
        flush();while(stack.length && stack.at(-1)!.level>=h.level)stack.pop();
        stack.push(h);continue;
      }
      const named=/^\s*(?:[-*•]\s+)?([^:\uFF1A。！？!?]{1,60})[:：][ \t]*(?!\/\/)(\S.*)$/.exec(line);
      if(named){flush();field=named[1]!.trim();}
      if(start<0)start=m.index;
      end=m.index+line.length;
    }
    flush();
    if(!list.length && source.trim())add(list,address('txt',[null,1]),'¶1',source);
    for(const p of list){
      const path=partsOf(p.key,'txt')!;
      if(path.at(-2)!==null && Number(counts.get(JSON.stringify(path.slice(0,-1))))>1){
        // A negative ordinal marks an explicitly repeated field, including its first
        // occurrence. Later editions must not reuse it solely by field name.
        path[path.length-1]=-Number(path.at(-1));p.key=address('txt',path);p.label=textLabel(path);
      }
    }
    return list;
  }
  const nameField=/^(?:name|full[_ ]?name|character[_ ]?name|display[_ ]?name|姓名|名字|名称|角色名|人物名)$/i;
  const roleField=/^(?:role|character[_ ]?role|角色|定位|身份)$/i;
  const identityField=(key:Segment|undefined)=>typeof key==='string' && (nameField.test(key)||roleField.test(key));
  function identityText(value:string):boolean {
    return value.trim().length>0 && value.length<=80 && !/[\r\n\t→]/.test(value);
  }
  function jsonParts(source:string):Part[]{
    // Native JSON validation also rejects trailing prose. Walk its tokens to retain the
    // exact spelling of numeric values (timestamps and IDs may exceed JS integer precision).
    try {JSON.parse(source);}catch{return fail('json');}
    const tokens=source.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
    const next=():string=>tokens.next().value?.[0] ?? fail('json');
    const list:Part[]=[],paths:Segment[][]=[],names=new Map<string,string[]>();
    function visit(path:Segment[],token:string) {
      if(path.length>maxDepth)fail('limit');
      if(token==='{' || token==='['){
        const array=token==='[',close=array?']':'}',seen=new Set<string>();
        let current=next(),index=0;
        while(current!==close){
          const key:Segment=array?index++:JSON.parse(current);
          if(!array){
            if(seen.has(String(key)))fail('json');
            seen.add(String(key));next(); // colon
          }
          visit([...path,key],array?current:next());
          current=next();
          if(current===',')current=next();
        }
        return;
      }
      const value:string=token[0]==='"'?JSON.parse(token):token;
      if(!value.trim())return;
      const parent=path.slice(0,-1),key=path.at(-1);
      if(typeof parent.at(-1)==='number' && identityField(key) && typeof key==='string' && identityText(value)){
        const id=JSON.stringify(parent),labels=names.get(id)||[];
        if(!labels.includes(value) && labels.length<3)labels.push(value);
        names.set(id,labels);
      }
      add(list,address('json',path),pathLabel(path),value);paths.push(path);
    }
    visit([],next());
    // Only the local picker annotates an array index with its character's name or role.
    for(const [i,path] of paths.entries()){
      const label=path.map((segment,n)=>{
        const namesAt=typeof segment==='number' && names.get(JSON.stringify(path.slice(0,n+1)));
        return pathLabel([segment])+(namesAt?' ('+namesAt.join(' · ')+')':'');
      }).join(' → ') || '$';
      if(label.length>maxAddress)fail('limit');
      list[i]!.label=label;
    }
    return list;
  }
  function categoryOf(value:unknown):Category|undefined {
    const key=typeof value==='string'?value.trim().toLowerCase():'';
    return categories.find(category=>category===key);
  }
  function valid(value:unknown):value is Document {
    if(!object(value) || typeof value.name!=='string' || !value.name.trim() || value.name.length>255 || /[\\/\x00-\x1f]/.test(value.name) ||
      (value.format!=='txt' && value.format!=='json') ||
      (value.body===undefined && !(value.format==='txt'?/\.(?:md|txt)$/i:/\.json$/i).test(value.name)) ||
      (value.body!=null && (typeof value.body!=='string' || value.body.length>limits.bytes || !value.body.trim())) ||
      (value.category!==undefined && categoryOf(value.category)!==value.category) ||
      !encodings.includes(value.encoding as Encoding) || !Array.isArray(value.parts) || !value.parts.length || value.parts.length>limits.parts)return false;
    const seen=new Set<string>();let size=0;
    for(const p of value.parts){
      if(!object(p) || typeof p.key!=='string' || !partsOf(p.key,value.format) || seen.has(p.key) ||
        typeof p.label!=='string' || !p.label || p.label.length>maxAddress || typeof p.text!=='string' || !p.text.trim())return false;
      seen.add(p.key);size+=p.key.length+p.label.length+p.text.length;
      if(size>maxDecoded)return false;
    }
    return true;
  }
  function parse(filename:string,input:Uint8Array|ArrayBuffer,encoding='auto',keepBody=false):Document {
    const name=typeof filename==='string'?filename.split(/[\\/]/).at(-1)?.trim() || '':'';
    const extension=name.toLowerCase().split('.').at(-1);
    if(!name.includes('.') || (extension!=='txt' && extension!=='md' && extension!=='json') || name.length>255 || /[\x00-\x1f]/.test(name))fail('fileType');
    if(input.byteLength>limits.bytes)fail('limit');
    const bytes=ArrayBuffer.isView(input)?new Uint8Array(input.buffer,input.byteOffset,input.byteLength):new Uint8Array(input);
    const used=encodingOf(bytes,encoding),source=decode(bytes,used);
    if(!source.trim())fail('empty');
    const format=extension==='md'?'txt':extension;
    const parts=format==='txt'?textParts(source):jsonParts(source);
    if(!parts.length)fail('empty');
    const doc:Document={name,format,encoding:used,parts,...(keepBody?{body:source}:{})};
    if(!valid(doc))fail('limit');
    return doc;
  }
  function editorSource(doc:Document):{body:string; legacy:boolean} {
    // A backup can edit the authoritative parts without updating the optional
    // source. Never display stale text or restore it over those edited parts.
    if(doc.body!=null){
      try{
        const parsed=doc.format==='json'?jsonParts(doc.body):textParts(doc.body);
        if(parsed.length===doc.parts.length && parsed.every((p,i)=>p.key===doc.parts[i]!.key && p.text===doc.parts[i]!.text))
          return {body:doc.body,legacy:false};
      }catch{ /* Use the saved passages below. */ }
    }
    // Legacy JSON can lack scalar types and empty fields. Only show the saved
    // path and quotation, without any of the picker's added cast annotations.
    const body=select(doc,doc.parts.map(p=>p.key)).map(p=>p.label==='¶1'?p.text:'# '+p.label+'\n'+p.text).join('\n\n');
    return {body,legacy:true};
  }
  function fromText(title:string,body:string,category?:string,prior?:Document):Document {
    const name=typeof title==='string'?title.trim():'';
    if(!name || name.length>255 || /[\\/\x00-\x1f]/.test(name))fail('titleRequired');
    if(typeof body!=='string' || !body.trim())fail('empty');
    const normalized=categoryOf(category);
    // Textareas normalize CRLF. Renaming alone must not re-encode the file,
    // flatten its hierarchy or change its paragraph addresses.
    const lines=(value:string)=>value.replace(/\r\n?/g,'\n');
    const original=prior && editorSource(prior);
    const format=prior && !original?.legacy?prior.format:'txt';
    const source=prior && original && lines(original.body)===lines(body)
      ?{format:prior.format,encoding:prior.encoding,parts:prior.parts,body:original.legacy?null:original.body}
      :parse('reference.'+format,new TextEncoder().encode(body),'utf-8',true);
    const doc={...source,name,...(normalized?{category:normalized}:{})};
    if(!valid(doc))fail('limit');
    return doc;
  }
  function select(doc:Document,keys:readonly string[]):Part[] {
    if(!valid(doc) || !Array.isArray(keys))return [];
    const chosen=new Set(keys);
    return doc.parts.filter(p=>chosen.has(p.key)).map(p=>{
      const location=partsOf(p.key,doc.format)!;
      return {key:p.key,label:doc.format==='json'?pathLabel(location as Segment[]):textLabel(location),text:p.text};
    });
  }

  const normalize=(s:string)=>s.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').toLowerCase().trim();
  function roles(s:string):string[]{
    return [...(female.test(s)?['@female']:[]),...(male.test(s)?['@male']:[])];
  }
  const topics:Record<string,RegExp>={
    appearance:/外貌|外观|外觀|容貌|相貌|长相|長相|\b(?:appearance|looks|physical description)\b/,
    eyes:/眼睛|双眼|雙眼|眼眸|瞳色|瞳孔|眼色|\b(?:eyes?|irises|eyecolor)\b/,
    hair:/发型|髮型|发色|髮色|头发|頭髮|发式|髮式|\b(?:hair|hairstyles?|haircuts?)\b/,
    attire:/衣着|衣著|服装|服裝|服饰|服飾|穿着|穿搭|穿著|衣服|\b(?:attire|outfits?|clothes|clothing|costumes?|dress)\b/,
    skin:/肤色|膚色|皮肤|皮膚|\b(?:skin|complexion)\b/,
    build:/体型|體型|身形|身材|身高|\b(?:build|height|physique)\b/,
    relationship:/关系|關係|交情|羁绊|羈絆|\b(?:relationships?|bonds?|ties|connections?)\b/,
    personality:/性格|脾气|脾氣|\b(?:personality|temperament|disposition)\b/,
    voice:/文风|文風|语气|語氣|口吻|行文|笔调|筆調|\b(?:style|voice|tone|prose)\b/,
    name:/姓名|名字|称呼|稱呼|\b(?:names?|nickname)\b/,
    history:/身世|背景故事|经历|經歷|过去|過去|\b(?:backstory|history|background)\b/,
  };
  const appearance=new Set(['appearance','eyes','hair','attire','skin','build']);
  const tags=(s:string)=>new Set(Object.keys(topics).filter(k=>topics[k]!.test(s)));
  const negative=/不要|不用|不必|不取|别用|別用|不(?:要)?参[考照]|不(?:使用|采用|採用|包括)|忽略|排除|除外|除了|以外|舍弃|捨棄|自由发挥|自由發揮|自行(?:创作|設計|设计|发挥)|另行(?:设计|設計)|\b(?:not|never|ignore|skip|avoid|omit|exclude|except|without|invent|improvise|freestyle|make up|leave out|leave .{0,20} open)\b/;
  const scene=/开场|開場|舞台|场景|場景|世界设定|世界設定|地点|地點|\b(?:opening|scene|setting|location|world)\b/;
  const stop=new Set(('the and of to a an it for in with only use take keep instead where include select set from his her their they him them he she this that as write using part file character card profile text author notes reference follow also place all information field exactly strictly new old give draft heroine hero female male lead protagonist appearance eyes hair appearance personality relationship style setting scene opening'+
    ' 沿用 参考 參考 档案 檔案 设定 設定 资料 資料 角色 人物 角色卡 男主 女主 男主角 女主角 开场 開場 两人 兩人 其中 中的 使用 选取 選取 保留 提供 创作 創作 自行 其他 其它 原文 关于 關於 新增').split(/\s+/));
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
  function keywords(s:string,knownNames:Set<string>):string[]{
    const words=segmenter?Array.from(segmenter.segment(s),v=>v.segment):s.match(/[\p{L}\d]+/gu)||[];
    return [...new Set(words.filter(v=>v.length>=2 && /[\p{L}\d]/u.test(v) && !stop.has(v) && !negative.test(v) && !knownNames.has(v) && !tags(v).size))];
  }
  function wordAt(s:string,word:string):number {
    let i=s.indexOf(word);
    if(!/^[a-z\d ]+$/i.test(word))return i;
    while(i>=0){
      if(!/[a-z\d]/.test(s[i-1] || '') && !/[a-z\d]/.test(s[i+word.length] || ''))return i;
      i=s.indexOf(word,i+1);
    }
    return -1;
  }
  type Clause={owners:string[]; explicit:boolean; exclude:boolean; wanted:Set<string>; words:string[]; all:boolean; strict:boolean; files:string[]; statement:string};
  function sharedSubjects(s:string):{start:number;end:number}|null{
    const compact=/(?:男女|女男)主(?:角|人公)?|\b(?:female and male|male and female|both) leads?\b/.exec(s);
    if(compact)return {start:compact.index,end:compact.index+compact[0].length};
    const f=female.exec(s),m=male.exec(s);
    if(!f || !m)return null;
    const [first,second]=f.index<m.index?[f,m]:[m,f];
    const join=s.slice(first.index+first[0].length,second.index);
    return /^\s*(?:和|与|與|及|以及|跟|、|and|plus|as well as|&)\s*(?:the\s+)?$/i.test(join)
      ?{start:first.index,end:second.index+second[0].length}:null;
  }
  function statements(brief:string):string[]{
    const oneActor:string[]=[];
    const normalized=normalize(brief).replace(/\(([^()\n]*)\)/g,(original,contents:string)=>negative.test(contents)?'，'+contents+'，':original);
    for(const phrase of normalized.split(/[。！？!?;；,，\n]+|\.(?=\s|$)|\bbut\b|但是|但(?=[^，。]{1,16}除外)/)){
      // "her eyes and hair and the hero's relationship" has two subjects.
      // "the hero and heroine's relationship" is one relationship with two participants.
      const separators=/以及|和|与|與|\b(?:and|plus|while)\b|(?=[男女]主(?:只|仅|僅|则|則|请|要))|(?=不要|不用|不参考|忽略|排除|\b(?:except|without|instead of|not)\b)/g;
      const shared=sharedSubjects(phrase);
      let start=0;
      for(const match of phrase.matchAll(separators)){
        const tail=phrase.slice(match.index+match[0].length).trimStart();
        const head=phrase.slice(start,match.index);
        if(shared && match.index>=shared.start && match.index<shared.end)continue;
        if(!tags(head).size)continue;
        const switchesActor=/^(?:the |from (?:the )?|参[考照]|使用)?(?:[男女]主|hero(?:ine)?\b|(?:fe)?male lead\b)/i.test(tail);
        if(switchesActor || (!match[0] && negative.test(tail) && (tags(tail).size || roles(tail).length))){
          oneActor.push(head);start=match.index+match[0].length;
        }
      }
      oneActor.push(phrase.slice(start));
    }
    return oneActor;
  }
  function possessive(statement:string):string {
    const en=statement.match(/\b([a-z]{2,40})['’]s\s+(?:eyes?|hair|appearance|role|relationship|skin|outfit|personality)/);
    if(en && !stop.has(en[1]!))return en[1]!;
    const zh=/(?:只(?:参考|采用|用|取)|参考|选取|采用|沿用|不要|不用|忽略|排除|^)([\p{Script=Han}]{2,8})的(?=眼睛|瞳色|发型|头发|外貌|衣着|性格|关系|肤色)/u.exec(statement.trim());
    const name=zh?.[1]?.replace(/^(?:只(?:参考|采用|用|取)|参考|选取|采用|沿用|不要|不用|忽略|排除)/,'') || '';
    return name && !roles(name).length && !/(?:她|他|档案|资料|两人|角色|这次|人物|里)/.test(name)?name:'';
  }
  function clauses(brief:string,knownNames:Set<string>):Clause[] {
    let active:string[]=[];
    const result:Clause[]=[];
    for(const statement of statements(brief)){
      if(!statement.trim())continue;
      const files:string[]=[];
      const content=statement.replace(/《([^》]+)》|[“"]([^"”]+\.(?:txt|md|json))[”"]|([^\s《》“”",，]+\.(?:txt|md|json))\b/g,(_m,a,b,c)=>{
        if(a || b){files.push(a || b);return ' ';}
        const prefix=(c as string).match(/^(?:请)?(?:参考|使用|选用|采用|导入|排除|忽略|不用|不要)/)?.[0] || '';
        files.push((c as string).slice(prefix.length));return prefix+' ';
      });
      const hits:[number,string][]=[];
      const f=content.search(female),m=content.search(male);
      if(f>=0)hits.push([f,'@female']);if(m>=0)hits.push([m,'@male']);
      for(const name of knownNames){const i=wordAt(content,name);if(i>=0)hits.push([i,name]);}
      hits.sort(([a],[b])=>a-b);
      const explicit=hits[0]?.[1] || possessive(content);
      const personal=/她(?:的|档案|檔案)|\bher\b/.test(content)?'@female':
        /他(?:的|档案|檔案)|\bhis\b/.test(content)?'@male':'';
      const wanted=tags(content);
      if([...wanted].some(k=>k!=='appearance' && appearance.has(k)))wanted.delete('appearance');
      // Two adjacent leads can share a field. A relationship *between* them
      // refers to the first subject unless the brief asks for each perspective.
      const shared=sharedSubjects(content) && (wanted.size!==1 || !wanted.has('relationship') || /都|各自|分别|分別|\b(?:both|each|respective)\b/.test(content));
      const subject=shared?['@female','@male']:explicit?[explicit]:[];
      const owners=subject.length?subject:scene.test(content)||files.length?[]:
        personal && (!active.length || active[0]!.startsWith('@'))?[personal]:active;
      if(subject.length)active=subject;
      result.push({owners,explicit:!!subject.length,exclude:negative.test(content),wanted,words:keywords(content,knownNames),files,statement,
        all:/整份|整篇|全文|全部|所有(?:文件|字段|欄位|栏位|资料)|\b(?:entire|whole|all (?:fields|files|sources))\b/.test(content),
        strict:/只(?:要|用|取|选|选取|参[考照])|仅|僅|\bonly\b/.test(content)});
    }
    return result;
  }
  function documentSubjects(doc:Document){
    const paths=doc.parts.map(p=>partsOf(p.key,doc.format)!);
    const namedOwners=new Map<string,Set<string>>(),knownNames=new Set<string>(),repeated=new Set<string>();
    if(doc.format==='json'){
      for(const [index,path] of paths.entries()){
        const field=path.at(-1),original=doc.parts[index]!.text;
        if(typeof field!=='string' || !identityField(field) || !identityText(original))continue;
        const value=normalize(original),id=JSON.stringify(path.slice(0,-1)),actors=namedOwners.get(id)||new Set<string>();
        if(nameField.test(field)){
          if(knownNames.has(value) && !actors.has(value))repeated.add(value);
          actors.add(value);knownNames.add(value);
        }
        if(exactRole.test(value))for(const role of roles(value))actors.add(role);
        namedOwners.set(id,actors);
      }
    }
    const structuralRoles=(s:string)=>/^(?:与|與|和|给|給|关于|關於)|(?:的(?:母亲|母親|父亲|父親|姐姐|哥哥|朋友|好友|同学|同學))|\b(?:of|with|to|friend|sister|brother|mother|father)\b/.test(s)?[]:roles(s);
    const fileRoles=structuralRoles(normalize(doc.name));
    const ownersAt=(index:number)=>{
      const path=paths[index]!;
      const addressParts=doc.format==='txt'?path.slice(0,-1):path;
      const parents=addressParts.slice(0,-1);
      const owners=new Set<string>();
      // A relationship field can mention another character. Its enclosing character owns it.
      for(let n=parents.length;n>=0;n--){
        const prefix=parents.slice(0,n);
        const identity=namedOwners.get(JSON.stringify(prefix));
        const named=typeof prefix.at(-1)==='string'?structuralRoles(normalize(String(prefix.at(-1)))):[];
        if(identity)for(const actor of identity)owners.add(actor);
        for(const role of named)owners.add(role);
        if(owners.size)break;
      }
      if(!owners.has('@female') && !owners.has('@male')){
        const leaf=addressParts.at(-1);
        const scopeRoles=fileRoles.length===1?fileRoles:typeof leaf==='string'?structuralRoles(normalize(leaf)):[];
        for(const role of scopeRoles)owners.add(role);
      }
      return owners;
    };
    return {paths,ownersAt,knownNames,repeated,namedOwners};
  }
  function roleHints(doc:Document,keys:readonly string[],brief:string):Map<string,'female_lead'|'male_lead'>{
    const hints=new Map<string,'female_lead'|'male_lead'>();
    if(!valid(doc) || !Array.isArray(keys) || !keys.length || typeof brief!=='string' || !brief.trim() || brief.length>32000)return hints;
    const {ownersAt,knownNames,repeated}=documentSubjects(doc),selected=new Set(keys);
    const requested=new Set(clauses(brief,knownNames).filter(q=>q.explicit && !q.exclude).flatMap(q=>q.owners));
    for(const [i,p] of doc.parts.entries()){
      if(!selected.has(p.key))continue;
      const owners=ownersAt(i),female=owners.has('@female'),male=owners.has('@male');
      if(female===male || ![...owners].some(owner=>requested.has(owner) && !repeated.has(owner)))continue;
      hints.set(p.key,female?'female_lead':'male_lead');
    }
    return hints;
  }
  type FormerPart={key:string; text:string; subject?:'female_lead'|'male_lead'};
  function matchesSelection(doc:Document,parts:readonly (FormerPart & {label:string})[]):boolean{
    if(!Array.isArray(parts))return false;
    const current=select(doc,parts.map(p=>p.key));
    if(current.length!==parts.length || !current.every((p,i)=>{
      const old=parts[i]!;
      return old.key===p.key && old.label===p.label && old.text===p.text;
    }))return false;
    if(!parts.some(p=>p.subject))return true;
    const saved=new Map(parts.filter(p=>p.subject).map(p=>[p.key,p.subject]));
    const {ownersAt}=documentSubjects(doc);
    return doc.parts.every((p,i)=>{
      const subject=saved.get(p.key);
      if(!subject)return true;
      const owners=ownersAt(i),f=owners.has('@female'),m=owners.has('@male');
      return f!==m && subject===(f?'female_lead':'male_lead');
    });
  }
  function matchingParts(doc:Document,previous:readonly FormerPart[]):Map<string,FormerPart>{
    const kept=new Map<string,FormerPart>(),ambiguous=new Set<string>();
    if(!valid(doc) || !Array.isArray(previous) || previous.length>limits.parts)return kept;
    const {paths,ownersAt,namedOwners}=documentSubjects(doc);
    type Candidates={count:number; first:number; sameText:Map<string,number>};
    const families=new Map<string,Candidates>();
    // Match the field names and enclosing array structure, but never use an old
    // array index or paragraph ordinal as evidence that the subject is unchanged.
    const family=(path:readonly (Segment|null)[])=>JSON.stringify(doc.format==='txt'?path.slice(0,-1):
      path.map(element=>typeof element==='number'?null:element));
    const hasRoles=previous.some(p=>p?.subject);
    // Count people independently of the fields they still have. A second
    // heroine with no eye colour is still a second possible owner.
    const cast=new Map<string,string|null>();
    if(hasRoles)for(const [address,actors] of namedOwners){
      const path=JSON.parse(address) as Segment[];
      if(typeof path.at(-1)!=='number')continue;
      for(const role of ['@female','@male'])if(actors.has(role)){
        const key=family(path)+role;
        cast.set(key,cast.has(key)?null:address);
      }
    }
    function addCandidate(id:string,i:number,text:string){
      let group=families.get(id);
      if(!group){group={count:0,first:i,sameText:new Map()};families.set(id,group);}
      group.count++;group.sameText.set(text,group.sameText.has(text)?-1:i);
    }
    for(const [i,path] of paths.entries()){
      const id=family(path),text=doc.parts[i]!.text;
      addCandidate(id,i,text);
      if(hasRoles){
        const actors=ownersAt(i),f=actors.has('@female'),m=actors.has('@male');
        if(f!==m)addCandidate(id+(f?'@female':'@male'),i,text);
      }
    }
    for(const old of previous){
      if(!old || typeof old.key!=='string' || typeof old.text!=='string')continue;
      const path=partsOf(old.key,doc.format);
      if(!path)continue;
      if(old.subject!==undefined && old.subject!=='female_lead' && old.subject!=='male_lead')continue;
      const role=old.subject==='female_lead'?'@female':old.subject==='male_lead'?'@male':'';
      const group=families.get(family(path)+role);
      if(!group)continue;
      // An ordinal is not an identity. Multiple cast members with the same
      // role can trade values too, so an exact text hit cannot resolve a tie.
      let ordinal=-1,owner=-1;
      if(doc.format==='json')for(let i=path.length-1;i>=0;i--){
        if(typeof path[i]!=='number')continue;
        if(ordinal<0)ordinal=i;
        if(role && cast.has(family(path.slice(0,i+1))+role)){owner=i;break;}
      }
      if(role && ordinal>=0 && owner<0 && group.count>1)continue;
      const exact=group.sameText.get(old.text);
      let match:number|undefined;
      if(exact!==undefined && exact>=0)match=exact;
      else if(exact===undefined && group.count===1){
        const candidate=paths[group.first]!;
        if(doc.format==='txt'){
          if(path.at(-2)!==null && path.at(-1)===1 && candidate.at(-1)===1)match=group.first;
        }else if(ordinal<0 || owner===ordinal && typeof path.at(-1)==='string')match=group.first;
      }
      if(match!==undefined){
        if(owner>=0 && cast.get(family(path.slice(0,owner+1))+role)!==JSON.stringify(paths[match]!.slice(0,owner+1)))continue;
        const key=doc.parts[match]!.key;
        // An unlabelled legacy excerpt cannot acquire a new cast owner from
        // a single same-text hit. Plain arrays without identities still match.
        if(!role && ordinal>=0 && ownersAt(match).size)continue;
        if(kept.has(key))ambiguous.add(key);
        kept.set(key,old);
      }
    }
    for(const key of ambiguous)kept.delete(key);
    return kept;
  }
  function reselect(doc:Document,previous:readonly FormerPart[],_brief=''):string[]{
    const matches=matchingParts(doc,previous);
    return matches.size?doc.parts.filter(p=>matches.has(p.key)).map(p=>p.key):[];
  }
  function recommend(doc:Document,brief:string):string[]{
    if(!valid(doc) || typeof brief!=='string' || !brief.trim())return [];
    if(brief.length>32000)fail('limit');
    const {paths,ownersAt,knownNames}=documentSubjects(doc);
    const query=clauses(brief,knownNames),allowed=query.filter(q=>!q.exclude),denied=query.filter(q=>q.exclude);
    if(!allowed.length)return [];
    const filename=normalize(doc.name),stem=filename.replace(/\.(?:txt|md|json)$/,'');
    return doc.parts.flatMap((p,index)=>{
      const addressParts=doc.format==='txt'?paths[index]!.slice(0,-1):paths[index]!;
      const leaf=addressParts.at(-1),parents=addressParts.slice(0,-1);
      const owners=ownersAt(index),body=normalize(p.text),field=typeof leaf==='string'?normalize(leaf):'';
      if(!field && !owners.size)for(const role of roles(body))owners.add(role);
      const ownTags=tags(field),bodyTags=tags(body);
      const local=ownTags.size?ownTags:bodyTags;
      const headingTags=tags(normalize(parents.filter(v=>typeof v==='string').join(' ')));
      const label=normalize(addressParts.filter(v=>typeof v==='string').join(' '));
      function matches(q:Clause):boolean{
        if(q.files.length && !q.files.some(file=>file===filename || file===stem))return false;
        if(q.owners.length && !q.owners.some(owner=>owners.has(owner)))return false;
        if(q.all)return q.files.length>0 || q.explicit || wordAt(q.statement,stem)>=0 || /所有文件|全部文件|\ball (?:files|sources)\b/.test(q.statement);
        if(q.files.length && !q.wanted.size && !q.words.length)return true;
        if(q.wanted.size){
          const match=[...q.wanted].some(k=>local.has(k) || (k==='appearance' && ([...local].some(v=>appearance.has(v)) || headingTags.has(k))));
          // Do not volunteer a multi-person paragraph for a single person's traits.
          if(q.owners.length===1 && owners.has('@male') && owners.has('@female') && !q.wanted.has('relationship'))return false;
          if(match && q.strict && !q.exclude && !ownTags.size && [...local].some(k=>!q.wanted.has(k) && !(q.wanted.has('appearance') && appearance.has(k))))return false;
          return match;
        }
        if(q.words.some(word=>wordAt(label,word)>=0 || wordAt(body,word)>=0))return true;
        return q.exclude && q.explicit && !q.words.length;
      }
      return allowed.some(matches) && !denied.some(matches)?[p.key]:[];
    });
  }
  // Draft selections are independent of reusable document editions. Omission
  // of priority retains the original serialized form of older normal/anchor rows.
  type Priority='normal'|'anchor'|'verbatim'|'verbatim-patch';
  type TargetSlot='auto'|'card:description'|'world:new-entry';
  type Replacement={from:string;to:string};
  type PinOptions={priority?:Priority;anchor?:boolean;targetSlot?:TargetSlot;replacements?:Replacement[];patchedText?:string};
  type Excerpt=Part & {separator?:string; leading?:string; trailing?:string};
  type Pin=PinOptions & {parts:Excerpt[]};
  type Residue={from:string;start:number;end:number};
  type Patch={quote:string;replace:string;reason:string;start:number;end:number};
  const validString=(value:unknown):value is string=>typeof value==='string' && !/[\ud800-\udfff]/u.test(value);
  const priority=(row:PinOptions):Priority=>row.priority ?? (row.anchor===true?'anchor':'normal');
  const isPin=(row:PinOptions)=>priority(row)==='verbatim'||priority(row)==='verbatim-patch';
  function validOptions(row:PinOptions):boolean{
    return (row.priority===undefined || ['verbatim','verbatim-patch','anchor','normal'].includes(row.priority)) &&
      (row.targetSlot===undefined || ['auto','card:description','world:new-entry'].includes(row.targetSlot)) &&
      (row.patchedText===undefined || priority(row)==='verbatim-patch' && validString(row.patchedText) &&
         !!row.patchedText.trim() && row.patchedText.length<=maxDecoded) &&
      (row.replacements===undefined || Array.isArray(row.replacements) && row.replacements.length<=128 &&
        row.replacements.every(r=>object(r) && validString(r.from) && r.from.length<=256 && validString(r.to) && r.to.length<=256));
  }
  // Literal matching is left-to-right and longest-first. The callback's result
  // cannot match again or interpret '$&' and other substitution syntax.
  function mapping(rows:readonly Replacement[]):Map<string,string>{
    const values=new Map<string,string>();
    for(const {from,to} of rows)if(from && !values.has(from))values.set(from,to);
    return values;
  }
  function replaceNames(source:string,rows:readonly Replacement[]=[]):string{
    const pairs=mapping(rows);
    if(!pairs.size)return source;
    const pattern=[...pairs.keys()].sort((a,b)=>b.length-a.length)
      .map(s=>s.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('|');
    let length=source.length;
    return source.replace(new RegExp(pattern,'gu'),key=>{
      const value=pairs.get(key)!;
      length+=value.length-key.length;
      if(length>maxDecoded)fail('limit');
      return value;
    });
  }
  function scanOldNames(source:string,rows:readonly Replacement[]=[],limit=Infinity):Residue[]{
    const hits:Residue[]=[];
    // Scan each old spelling independently. Even overlapping nicknames are
    // useful evidence when the author's destination contains an old name.
    for(const from of mapping(rows).keys()){
      for(let at=source.indexOf(from);at>=0 && hits.length<limit;at=source.indexOf(from,at+1))
        hits.push({from,start:at,end:at+from.length});
    }
    return hits.sort((a,b)=>a.start-b.start || b.end-a.end);
  }
  function pinParts(doc:Document,selected:Part[]):Excerpt[]{
    if(!doc.body || !selected.length || doc.format!=='txt')return selected;
    // Reuse the parser's exact offsets. Searching strings would match a
    // repeated line in a heading before its actual selected paragraph.
    const spans:[number,number][]=[],items=textParts(doc.body,spans);
    if(items.length!==spans.length || items.length!==doc.parts.length ||
       items.some((p,i)=>p.key!==doc.parts[i]?.key || p.text!==doc.parts[i]?.text))return selected;
    const rows=new Map<string,Excerpt>(selected.map(p=>[p.key,{...p}]));
    let prior=0,previous=false;
    for(const [i,[start,end]] of spans.entries()){
      const gap=doc.body.slice(prior,start),part=rows.get(items[i]!.key);
      if(part && /^\s+$/u.test(gap)){
        if(i===0)part.leading=gap;
        else if(previous)part.separator=gap;
      }
      if(part && end<doc.body.length && i===spans.length-1){
        const rest=doc.body.slice(end);
        if(/^\s+$/u.test(rest))part.trailing=rest;
      }
      previous=!!part;prior=end;
    }
    return [...rows.values()];
  }
  function pinSource(row:Pin):string{
    return replaceNames(row.parts.map((p,i)=>(i?p.separator??'\n\n':p.leading??'')+p.text+
      (i===row.parts.length-1?p.trailing??'':'')).join(''),row.replacements);
  }
  function pinText(row:Pin):string{
    return priority(row)==='verbatim-patch' && row.patchedText!==undefined?row.patchedText:pinSource(row);
  }
  // Both the initial note and later cross-document masking can put a marker
  // across the excerpt boundary. Cut before that marker, not inside it.
  function trimPinSummary(value:string,limit=200):string{
    if(value.length>limit)for(const match of value.matchAll(/\[\[QV_PIN:\d+\]\]/g)){
      if(match.index>=limit)break;
      if(match.index+match[0].length>limit){limit=match.index;break;}
    }
    return value.slice(0,limit).replace(/[\ud800-\udbff]$/u,'');
  }
  function pinSummary(body:string,note=''):string{
    // Include the author's anchor first. Never give the generator the whole
    // passage even for short excerpts, and never split a surrogate pair.
    const visible=body.replace(/\s+/gu,' ').trim(),chars=Array.from(visible);
    const end=chars.slice(0,Math.min(180,Math.floor(chars.length/2))).join('').length;
    const sample=trimPinSummary(visible,end).trim();
    const summary=trimPinSummary([note.trim(),sample].filter(Boolean).join(' · '));
    return visible && summary.replace(/\s+/gu,' ').includes(visible)?sample:summary;
  }
  const ai=()=> (globalThis as unknown as {
    NIJANAI:{matchQuote(s:string,q:string,unique:boolean):{text:string;omitted:boolean}|null}
  }).NIJANAI;
  // Reject broad edits, ambiguously quoted text and overlapping ranges. A
  // malformed sibling never authorizes rewriting a valid neighbour.
  function validatePatches(source:string,raw:unknown){
    if(!object(raw) || !validString(raw.summary) || !Array.isArray(raw.patches) ||
      Object.keys(raw).some(k=>k!=='summary' && k!=='patches'))return fail('badPatches');
    const candidates:Patch[]=[],overlaps=new Set<Patch>();
    for(const row of raw.patches.slice(0,24)){
      if(!object(row) || Object.keys(row).some(k=>!['quote','replace','reason'].includes(k)) ||
        !validString(row.quote) || row.quote.length>160 || !validString(row.replace) || row.replace.length>240 ||
        !row.replace.trim() || !validString(row.reason) || !row.reason.trim() || row.reason.length>800)continue;
      const hit=ai().matchQuote(source,row.quote,true);
      if(!hit || hit.omitted || hit.text!==row.quote || hit.text===row.replace)continue;
      const start=source.indexOf(hit.text),end=start+hit.text.length;
      if(start<0 || end>source.length || start!==source.lastIndexOf(hit.text))continue;
      const patch={start,end,quote:hit.text,replace:row.replace,reason:row.reason};
      for(const prior of candidates)if(start<prior.end && end>prior.start){
        overlaps.add(prior);overlaps.add(patch);
      }
      candidates.push(patch);
    }
    const patches:Patch[]=[];
    // A short sentence may need a word or two. For long references the total
    // editable span is capped at five percent of the original manuscript.
    let budget=Math.max(Math.floor(source.length/20),Math.min(24,Math.floor(source.length/4)));
    for(const p of candidates){
      if(overlaps.has(p) || p.quote.length>budget || patches.length>=8 ||
        p.replace.length>Math.max(32,p.quote.length*3))continue;
      patches.push(p);budget-=p.quote.length;
    }
    return {summary:raw.summary,patches,omitted:raw.patches.length-patches.length};
  }
  function applyPatches(source:string,patches:readonly Patch[],selected:Iterable<number>):string{
    const picks=new Set(selected);
    const changes=patches.filter((_,i)=>picks.has(i));
    if(changes.length!==picks.size)return fail('badPatches');
    // Re-check offsets against the current in-memory source before splicing.
    const checked=validatePatches(source,{summary:'',patches:changes.map(({quote,replace,reason})=>({quote,replace,reason}))});
    if(checked.omitted || checked.patches.some((p,i)=>p.start!==changes[i]!.start || p.end!==changes[i]!.end))
      return fail('badPatches');
    let start=0,body='';
    for(const p of checked.patches.sort((a,b)=>a.start-b.start)){
      body+=source.slice(start,p.start)+p.replace;start=p.end;
    }
    return body+source.slice(start);
  }

  Object.assign(globalThis,{TAWritingReferences:{limits,parse,valid,fromText,editorSource,categoryOf,select,recommend,roleHints,reselect,matchingParts,matchesSelection,
    priority,isPin,validOptions,replaceNames,scanOldNames,pinParts,pinSource,pinText,pinSummary,trimPinSummary,validatePatches,applyPatches}});
})();
