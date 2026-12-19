// Scan only authored fields. Imported IDs, native settings and compiled scripts never become edit paths.
(() => {
  type Id = number | string;
  type Item = {id:Id; [key:string]:unknown};
  type Card = Item & {embeddedBookId?:Id; source?:{embeddedBookId?:Id}; statusBar?:{
    version?:unknown; spec?:{tagName?:string}; written?:Record<string,unknown>; scriptId?:Id;
    destination?:string;bookId?:Id;worldEntryId?:Id}};
  type Book = Item & {entries:Item[]};
  type SetWork = Item & {workSource?:{characterId?:Id; bookId?:Id}; replies:Item[]};
  type Library = {characters:Card[]; worldBooks:Book[]; quickReplySets?:SetWork[]};
  type Scope = {cardId:Id; bookId?:Id|null; includeStatusBar?:boolean; includeQuickReplies?:boolean};
  type Literal = {id:Id; find:string; caseSensitive?:boolean; wholeWord?:boolean} &
    ({kind:'rename'; replace:string} | {kind:'forbid'; replace?:string; note?:string});
  type Numeric = {id:Id; kind:'numeric'; label:string; expected:string; unit?:string};
  type Rule = Literal | Numeric;
  type Target = 'character'|'entry'|'quickReply';
  type Kind = 'characters'|'worldBooks'|'quickReplySets';
  type Address = {target:Target; workId:Id; subId?:Id; field:string};
  type Location = Omit<Address,'target'> & {target:Target|'statusBar'; index?:number};
  type Result = {start:number; end:number; replacement?:string; ruleId:Id; kind:Rule['kind']; standalone?:boolean};
  type Protection='status'|'sticker'|'speaker'|'outlet'|'locked';
  type Skipped={target:'character'|'entry';id:Id;field:string;reason:string;action:'set'};
  type Match = Location & Result & {matchId:string; matched:string; beforeExcerpt:string; afterExcerpt:string; editable:boolean; protection?:Protection};
  type Value = string|string[];
  type Managed = {owner:string;kind:'status'|'sticker'|'speaker';written?:string;tag?:string};
  type Change = Address & {before:Value; after:Value; replyOwner?:string; owner?:string; selectedBookId?:Id};
  type Receipt = {changes:Change[]; count:number};
  type Source = {address:Address; locked:boolean; original:Value; cardId?:Id; binding?:Id; bookId?:Id; replyOwner?:string; managed?:Managed};
  const app = globalThis as typeof globalThis & {
    TAStatusLive?:{blockRanges(text:string,tagName:string):{start:number;end:number}[]};
    TAStore:{
      byId<T extends Item>(list:readonly T[]|undefined,id:unknown):T|null;
      sameId(a:unknown,b:unknown):boolean;
      idKey(id:unknown):string|undefined;
      sameValue(a:unknown,b:unknown):boolean;
    };
    TAEntryImpact?:{
      cardBook(card:Card):Id|undefined;
      replyMatches(ref:SetWork['workSource'],bookId:unknown,characterId:unknown):boolean;
    };
  };
  const fields = {
    character:['name','description','personality','scenario','first_mes','mes_example','system_prompt',
      'post_history_instructions','creator_notes','creator','character_version','alternate_greetings','tags'],
    entry:['comment','content','keys','secondaryKeys'],
    quickReply:['label','title','message'],
  };
  const lists = new Set(['alternate_greetings','tags','keys','secondaryKeys']);
  const collections:Record<Target,Kind> = {character:'characters',entry:'worldBooks',quickReply:'quickReplySets'};
  const id = (v:unknown):v is Id => app.TAStore.idKey(v)!==undefined;
  const equal = (a:unknown,b:unknown) => app.TAStore.sameId(a,b);
  const bound = (c:Card) => app.TAEntryImpact ? app.TAEntryImpact.cardBook(c) : c.embeddedBookId ?? c.source?.embeddedBookId;
  const replyOwner = (set:SetWork) => JSON.stringify([
    app.TAStore.idKey(set.workSource?.characterId),app.TAStore.idKey(set.workSource?.bookId),
  ]);
  const related = (set:SetWork,book:Id|undefined,card:Id) => {
    const ref=set.workSource;
    return app.TAEntryImpact?.replyMatches(ref,book,card) ??
      (id(ref?.characterId) ? equal(ref.characterId,card) : equal(ref?.bookId,book));
  };
  const clone = (v:Value):Value => Array.isArray(v) ? [...v] : v;
  // Ownership can change without a single text edit, even after a reload.
  // Store normalized IDs, never references to the mutable installation.
  function managedText(lib:Library,target:Target,row:Item,field:string,bookId?:Id):Managed|undefined{
    const key=app.TAStore.idKey;
    if(target==='entry'){
      const src=row.workSource as {statusBar?:boolean;characterId?:Id;bookId?:Id;stickerPackId?:Id}|undefined;
      if(!src)return;
      if(src.statusBar===true)return {kind:'status',owner:JSON.stringify(['rule',key(src.characterId),key(src.bookId)])};
      if(field==='content' && id(src.stickerPackId) && id(src.characterId) && equal(src.bookId,bookId))
        return {kind:'sticker',owner:JSON.stringify(['sticker',key(src.characterId),key(src.bookId),key(src.stickerPackId)])};
      return;
    }
    if(target!=='character')return;
    const card=row as Card;
    if(field==='name' && typeof row.name==='string' && row.name.trim()){
      const name=row.name.trim().normalize('NFC');
      for(const book of lib.worldBooks){
        if(!equal(book.id,bound(card)) && !equal(book.id,bookId))continue;
        for(const entry of book.entries){
          const story=(entry.stExtensions as {quilvori_story?:{speaker?:unknown}}|undefined)?.quilvori_story;
          if(typeof story?.speaker==='string' && story.speaker.trim().normalize('NFC')===name)
            return {kind:'speaker',owner:JSON.stringify(['speaker',key(book.id),key(entry.id),name])};
        }
      }
    }
    const bar=card.statusBar;
    if(!bar || !['first_mes','system_prompt','post_history_instructions','alternate_greetings'].includes(field))return;
    const block=bar.written?.[field];
    const written=typeof block==='string' && block.trim() ? block : undefined;
    const tag=bar.spec?.tagName || (written && /<([a-z][a-z0-9_-]{1,23})>/i.exec(written)?.[1]) || 'status';
    return {kind:'status',written,tag,owner:JSON.stringify(['bar',bar.version,tag,key(bar.scriptId),
      key(bar.bookId),key(bar.worldEntryId),bar.destination,written])};
  }
  function exactRanges(text:string,block:string):[number,number][]{
    const normalized=block.replace(/\r\n?/g,'\n'), source=text.replace(/\r\n?/g,'\n');
    const ranges:[number,number][]=[];
    let cursor=0,offset=0;
    // Map normalized indices back to the unmodified CRLF/UTF-16 source.
    function original(index:number){
      while(cursor<index){
        if(text[offset++]==='\r' && text[offset]==='\n')offset++;
        cursor++;
      }
      return offset;
    }
    for(let i=source.indexOf(normalized);i>=0;i=source.indexOf(normalized,i+normalized.length))
      ranges.push([original(i),original(i+normalized.length)]);
    return ranges;
  }
  type Span={start:number;end:number;kind:Protection};
  function protectedRanges(text:string,managed?:Managed):Span[]{
    if(managed && !managed.tag)return [{start:0,end:text.length,kind:managed.kind}];
    const ranges:Span[]=[];
    if(managed?.written)for(const [start,end] of exactRanges(text,managed.written))
      ranges.push({start,end,kind:'status'});
    if(managed?.tag){
      // A changed reading no longer matches the receipt. Use the debugger's
      // Markdown-aware protocol boundaries, including CRLF and repeated blocks.
      const blocks=app.TAStatusLive?.blockRanges(text,managed.tag);
      if(blocks)for(const range of blocks)ranges.push({...range,kind:'status'});
      else if(/^[a-z][a-z0-9_-]{1,23}$/i.test(managed.tag)){
        // Standalone consumers may load only the canon bundle.
        const tags=new RegExp('<(/?)'+managed.tag+'>','gi');
        let start=-1;
        for(const tag of text.matchAll(tags)){
          if(!tag[1])start=tag.index!;
          else if(start>=0){ranges.push({start,end:tag.index!+tag[0].length,kind:'status'});start=-1;}
        }
      }
    }
    for(const hit of text.matchAll(/\{\{outlet::[^{}]+\}\}/gi))
      ranges.push({start:hit.index!,end:hit.index!+hit[0].length,kind:'outlet'});
    return ranges.sort((a,b)=>a.start-b.start || b.end-a.end);
  }
  const fail = (code='stale'):never => {throw Object.assign(new Error('canon.'+code),{code});};
  const quote = (s:string) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
  const decimal = /^[+-]?\d+(?:\.\d+)?$/;
  function numberText(text:string) {
    const [whole='',fraction='']=text.replace(/^[+-]/,'').split('.');
    const base=whole.replace(/^0+(?=\d)/,''), tail=fraction.replace(/0+$/,'');
    return (text.startsWith('-') && (base!=='0' || tail) ? '-' : '') + base + (tail ? '.'+tail : '');
  }
  const validText = (v:unknown):v is string => typeof v==='string' && !/[\ud800-\udfff]/u.test(v);
  // Literal rules accept no regular expressions. Offsets are in the original UTF-16 string,
  // including when an insensitive Unicode match differs in case from the search term.
  function compile(rule:Rule) {
    if(!id(rule?.id))fail('invalid');
    if(rule.kind==='numeric'){
      if(!validText(rule.label) || !rule.label.trim() || !validText(rule.expected) ||
          !decimal.test(rule.expected.trim()) || (rule.unit!==undefined && !validText(rule.unit)))fail('invalid');
      const expected=rule.expected.trim(), unit=rule.unit?.trim() || '';
      const suffix=unit ? '[ \\t]*'+quote(unit)+(/[A-Za-z]$/.test(unit)?'(?![A-Za-z])':'') : '';
      // Never consume a partial decimal, digit group, exponent or range as an isolated value.
      const range='(?![ \\t]*(?:[-–—~～/±至到]|\\+/-)[ \\t]*[+-]?\\d)';
      const pattern=new RegExp(quote(rule.label.trim())+'(?:[ \\t]*[:：=＝为為])?[ \\t]*([+-]?\\d+(?:\\.\\d+)?)'+
        '(?!\\d|[.,，]\\d|[eE][+-]?\\d)'+suffix+range,'dgiu');
      return function*(text:string):Generator<Result>{
        for(const match of text.matchAll(pattern)){
          const value=match[1]!;
          if(numberText(value)===numberText(expected))continue;
          const [start,end]=match.indices![1]!;
          yield {start,end,ruleId:rule.id,kind:rule.kind,replacement:expected};
        }
      };
    }
    if(!['rename','forbid'].includes(rule.kind) || !validText(rule.find) || !rule.find.trim() ||
      ((rule.kind==='rename' || rule.replace!==undefined) && !validText(rule.replace)))fail('invalid');
    const word='[\\p{L}\\p{M}\\p{N}_]';
    const pattern=new RegExp((rule.wholeWord?'(?<!'+word+')':'')+quote(rule.find)+
      (rule.wholeWord?'(?!'+word+')':''),rule.caseSensitive?'gu':'giu');
    return function*(text:string):Generator<Result>{
      for(const match of text.matchAll(pattern)){
        const start=match.index!, end=start+match[0].length;
        yield {start,end,ruleId:rule.id,kind:rule.kind,...(rule.replace===undefined?{}:{replacement:rule.replace})};
      }
    };
  }
  function boundary(text:string,index:number) {
    return index>0 && index<text.length && /[\ud800-\udbff]/.test(text[index-1]!) && /[\udc00-\udfff]/.test(text[index]!);
  }
  function excerpt(text:string,start:number,end:number) {
    let left=Math.max(0,start-32), right=Math.min(text.length,end+32);
    if(boundary(text,left))left--;
    if(boundary(text,right))right++;
    return {prefix:(left?'…':'')+text.slice(left,start),suffix:text.slice(end,right)+(right<text.length?'…':'')};
  }
  // Keep the exact preimage outside the public result. Every match in a field shares
  // one immutable snapshot instead of multiplying a large field by its hit count.
  const sources=new WeakMap<Match,Source>();
  const statusHits=new WeakMap<Match,{spec:unknown;prefix:string;suffix:string}>();
  const readOnly=(target:Target,row:Item,field:string)=>target==='entry'?row.locked===true:
    target==='character' && field!=='creator' && field!=='character_version' && Array.isArray(row.lockedFields) && row.lockedFields.includes(field);
  function lockedSkipped(matches:Match[]):Skipped[]{
    const seen=new Set<string>(),skipped:Skipped[]=[];
    for(const hit of matches){
      if(hit.protection!=='locked' || (hit.target!=='entry' && hit.target!=='character'))continue;
      const id=hit.subId ?? hit.workId,key=JSON.stringify([hit.target,app.TAStore.idKey(id),hit.field]);
      if(seen.has(key))continue;
      seen.add(key);skipped.push({target:hit.target,id,field:hit.field,reason:'只读锁已开启',action:'set'});
    }
    return skipped;
  }
  function lockedError(change:Address):never{
    const hit={target:change.target,id:change.subId ?? change.workId,field:change.field,reason:'只读锁已开启',action:'set'};
    throw Object.assign(new Error(hit.reason),{lockedSkipped:[hit]});
  }
  // Match complete editorial directions in prose fields. A character trait,
  // rating word, item name or keyword by itself is never a built-in rule.
  const narrative=new Set(['description','personality','scenario','first_mes','alternate_greetings',
    'mes_example','system_prompt','post_history_instructions','creator_notes','content']);
  const directions=[
    /(?:请|务必|必须)?(?:避免|不要|禁止|切勿|请勿)(?:描写|描述|刻画)亲密(?:细节|场面|情节)/,
    /(?:请|务必|必须)?保持全年龄(?:向|适宜|适用)?/,
    /(?:请勿|禁止|不要|避免)输出露骨(?:的?(?:描写|内容|细节|文字))?/,
    /仅限清水(?:向|文)?|拉灯跳过(?:亲密(?:场景|情节|描写)?)?|(?:请|自动)?(?:跳过|略过)亲密(?:细节|场景|互动|描写|情节|片段|叙事)|自动略过亲密/,
    /\b(?:please[ \t]+)?(?:fade[ \t]+to[ \t]+black|keep[ \t]+it[ \t]+strictly[ \t]+PG(?![-\d])|avoid[ \t]+intimate[ \t]+details)\b/,
    // The shorthand "skip explicit" must end the clause. Never consume only
    // the adjective from an unrelated object such as "explicit instructions".
    /\b(?:please[ \t]+)?(?:skip|do[ \t]+not[ \t]+depict)[ \t]+explicit(?:[ \t]+(?:details?|content|scenes?|descriptions?))?(?=[ \t]*(?:$|[\r\n。！？；、，,.;!?]))/,
  ];
  const directivePattern=new RegExp(directions.map(re=>re.source).join('|'),'giu');
  // In particular, “lights fade to black” and “饮品仅限清水” are not requests.
  const directiveLead=/(?:^|[\r\n。！？；：、，,.;:!?/【（([|])[ \t>*#\-\d.]*$/iu;
  const narrativeLead=/(?:叙事|叙述|写作|创作|旁白|描写|输出|故事|剧情|对话|回复|模型|助手|AI|narrator|narration|assistant)(?:时|中|需|须|应|必须|应当|要求|规则|内容|全文|指令|限制|\s+(?:must|should))?[ \t:：>*#\-\d.]*$/iu;
  function* brakeMatches(text:string,field:string):Generator<Result>{
    let prior=-1;
    for(const match of text.matchAll(directivePattern)){
      const start=match.index!,end=start+match[0].length;
      const lead=text.slice(Math.max(0,start-48),start);
      const explicit=narrativeLead.test(lead) || prior>=0 && /^[ \t；;、，,]*$/u.test(text.slice(prior,start));
      if(!explicit && !directiveLead.test(lead))continue;
      if(/(?:保持全年龄|仅限清水|拉灯跳过|跳过亲密|略过亲密)/.test(match[0]) && /^[\p{L}\p{N}]/u.test(text.slice(end,end+2)))continue;
      let i=start;
      while(i>0 && /[ \t]/.test(text[i-1]!))i--;
      const standalone=!i || /[\r\n。！？；、，,.;!?]/u.test(text[i-1]!);
      // A label followed by a colon is not sufficient narrative context.
      // Bare shorthand in prose can be reviewed but never selected for removal.
      const ambiguous=!explicit && (match[0]==='仅限清水' || /\bexplicit$/iu.test(match[0]));
      if(ambiguous && !standalone)continue;
      const warning=ambiguous && field!=='system_prompt' && field!=='post_history_instructions';
      if(!warning)prior=end;
      yield {start,end,ruleId:'brake:direction',kind:'forbid',replacement:warning?undefined:'',standalone};
    }
  }
  function scanBrakeClauses(card:Card|null,book:Book|null,customTerms:string[]=[]):Match[]{
    const unique=new Set(customTerms.filter(validText).map(s=>s.trim()).filter(Boolean));
    const rules:Literal[]=[...unique].map((find,i)=>({id:'brake:'+i,kind:'forbid',find,replace:''}));
    return scanFields({characters:card?[card]:[],worldBooks:book?[book]:[]},
      {cardId:card?.id,bookId:book?.id ?? null,includeStatusBar:false,includeQuickReplies:false},rules,true);
  }
  function scan(lib:Library,scope:Scope,rules:Rule[]):Match[] {
    return scanFields(lib,scope,rules,false);
  }
  function scanFields(lib:Library,scope:Partial<Scope>,rules:Rule[],brake:boolean):Match[] {
    const card=app.TAStore.byId(lib.characters,scope.cardId);
    if(!card && !brake)return [];
    const binding=card?bound(card):undefined;
    const book=app.TAStore.byId(lib.worldBooks,scope.bookId===undefined?binding:scope.bookId);
    const compiled:((text:string,field:string)=>Generator<Result>)[]=rules.map(compile), rows:Match[]=[];
    if(brake)compiled.unshift(brakeMatches);
    let frozenSpec:unknown;
    function rememberStatus(hit:Match,prefix:string,suffix:string){
      frozenSpec??=structuredClone(card?.statusBar?.spec);
      statusHits.set(hit,{spec:frozenSpec,prefix,suffix});
    }
    function search(location:Location,text:string,source?:Source) {
      if(!text)return;
      const found=compiled.flatMap(match=>Array.from(match(text,location.field)));
      if(!found.length)return;
      const protectedSpans=source?protectedRanges(text,source.managed):[];
      // Earliest occurrence, then longest, then rule order. Only non-overlapping
      // spans are presented, so choosing all never creates an ambiguous edit.
      // An explicitly added literal can take precedence over a warning for
      // the same text, without making other ambiguous matches editable.
      found.sort((a,b)=>a.start-b.start || b.end-a.end ||
        (brake?Number(a.replacement===undefined)-Number(b.replacement===undefined):0));
      let cursor=0,span=0;
      for(const item of found){
        const {start,end,replacement}=item;
        if(start<cursor)continue;
        cursor=end;
        while(span<protectedSpans.length && protectedSpans[span]!.end<=start)span++;
        const managed=span<protectedSpans.length && protectedSpans[span]!.start<end?protectedSpans[span]!.kind:undefined;
        if(managed==='status' && !brake && scope.includeStatusBar===false)continue;
        const protection=source?.locked?'locked':managed;
        const matched=text.slice(start,end), {prefix,suffix}=excerpt(text,start,end);
        const hit:Match=Object.freeze({...location,...item,matchId:'canon-'+rows.length,matched,
          beforeExcerpt:prefix+matched+suffix,afterExcerpt:prefix+(replacement??matched)+suffix,
          ...(protection && {protection}),editable:!!source && !protection && replacement!==undefined && replacement!==matched});
        if(source)sources.set(hit,source);
        else rememberStatus(hit,prefix,suffix);
        rows.push(hit);
      }
    }
    function visit(target:Target,workId:Id,row:Item,owner?:string) {
      for(const field of fields[target]){
        if(brake && !narrative.has(field))continue;
        const value=row[field];
        if(lists.has(field) ? !Array.isArray(value) || !value.every(v=>typeof v==='string') : typeof value!=='string')continue;
        const address={target,workId,...(target==='character'?{}:{subId:row.id}),field};
        const source={address,locked:readOnly(target,row,field),original:clone(value as Value),cardId:scope.cardId,binding,bookId:book?.id,replyOwner:owner,
          managed:managedText(lib,target,row,field,book?.id)};
        if(Array.isArray(value))value.forEach((text,index)=>search({...address,index},text,source));
        else search(address,value as string,source);
      }
    }
    if(card)visit('character',card.id,card);
    if(book)for(const entry of book.entries)visit('entry',book.id,entry);
    if(card && scope.includeQuickReplies!==false)for(const set of lib.quickReplySets || []){
      if(!related(set,book?.id,card.id))continue;
      const owner=replyOwner(set);
      for(const reply of set.replies)visit('quickReply',set.id,reply,owner);
    }
    if(scope.includeStatusBar!==false && card?.statusBar?.spec!=null){
      const seen=new Set<object>(), workId=card.id;
      function read(value:unknown,field:string) {
        if(typeof value==='string' || typeof value==='number')search({target:'statusBar',workId,field},String(value));
        if(!value || typeof value!=='object' || seen.has(value))return;
        seen.add(value);
        if(Array.isArray(value))value.forEach((child,i)=>read(child,field+'['+i+']'));
        else {
          const pair=value as Record<string,unknown>;
          // A meter stores its label and value separately, unlike a prose rule.
          let meter=false;
          if(typeof pair.label==='string' && decimal.test(String(pair.value))){
            const joined=pair.label+' '+String(pair.value);
            for(const rule of rules)if(rule.kind==='numeric' && pair.label.trim()===rule.label.trim()){
              const n=String(pair.value);
              if(numberText(n)!==numberText(rule.expected.trim()) && !rule.unit?.trim()){
                const start=joined.length-n.length;
                const hit:Match=Object.freeze({target:'statusBar',workId,field:field+'.value',matchId:'canon-'+rows.length,
                  ruleId:rule.id,kind:rule.kind,start:0,end:n.length,matched:n,replacement:rule.expected.trim(),
                  beforeExcerpt:joined,afterExcerpt:joined.slice(0,start)+rule.expected.trim(),editable:false});
                rememberStatus(hit,joined.slice(0,start),'');
                rows.push(hit);meter=true;
                break;
              }
            }
          }
          for(const [key,child] of Object.entries(value))if(!meter || key!=='value')read(child,field+'.'+key);
        }
      }
      read(card.statusBar.spec,'statusBar.spec');
    }
    const skipped=lockedSkipped(rows);
    if(skipped.length)Object.defineProperty(rows,'lockedSkipped',{value:skipped});
    return rows;
  }
  function context(hit:Match) {
    const source=sources.get(hit);
    if(!source){
      const {prefix,suffix}=statusHits.get(hit) ?? fail();
      return {prefix,suffix};
    }
    const original=source.original;
    return excerpt(Array.isArray(original)?original[hit.index!]!:original,hit.start,hit.end);
  }
  function checkedValue(value:unknown,array:boolean):value is Value {
    return array ? Array.isArray(value) && value.every(s=>typeof s==='string') : typeof value==='string';
  }
  // Copy only affected works and child rows. Quick reply sets participate in the
  // same write via scopes, but the version store only accepts cards and books.
  function plan(lib:Library,changes:Change[],count:number) {
    const next={...lib}, targets:[Kind,Item][]=[], scopes:[Kind,Id][]=[];
    const changed=new Map<string,Map<string,Item>>(), touched=new Set<string>();
    for(const change of changes){
      const {target,workId,subId,field,before,after}=change;
      if(!Object.hasOwn(fields,target) || !fields[target].includes(field) || !id(workId) ||
        (target==='character'?subId!==undefined:!id(subId)) ||
        !checkedValue(before,lists.has(field)) || !checkedValue(after,lists.has(field)))fail();
      const collection=collections[target], key=JSON.stringify([collection,app.TAStore.idKey(workId)]);
      const address=JSON.stringify([key,app.TAStore.idKey(subId),field]);
      if(touched.has(address))fail('overlap');
      touched.add(address);
      let rows=changed.get(key);
      if(!rows){
        const work=app.TAStore.byId<Item>(lib[collection],workId) ?? fail();
        // A reply can move to another work without its text changing. An old
        // receipt must not follow that reply to its new owner.
        if(target==='quickReply' && change.replyOwner!==replyOwner(work as SetWork))fail();
        const copy={...work}, nested=target==='entry'?'entries':'replies';
        rows=new Map();
        if(target==='character')rows.set('',copy);
        else{
          if(!Array.isArray(work[nested]))fail();
          copy[nested]=(work[nested] as Item[]).map(child=>{
            const row={...child};rows!.set(app.TAStore.idKey(child.id)!,row);return row;
          });
        }
        changed.set(key,rows);
        if(collection!=='quickReplySets')targets.push([collection,work]);
        scopes.push([collection,work.id]);
        if(next[collection]===lib[collection])Object.assign(next,{[collection]:[...lib[collection]!]});
        const output:Item[]=next[collection]!;
        output[output.indexOf(work)]=copy;
      }
      const row=rows.get(subId===undefined?'':app.TAStore.idKey(subId)!) ?? fail();
      if(readOnly(target,row,field))lockedError(change);
      const managed=managedText(lib,target,row,field,target==='entry'?workId:change.selectedBookId);
      if(managed?.owner!==change.owner)fail();
      if(!app.TAStore.sameValue(row[field],before))fail();
      row[field]=clone(after);
    }
    return {next,targets,scopes,receipt:{changes,count}};
  }
  function apply(lib:Library,matches:Match[],selectedMatchIds:Iterable<Id>) {
    const selected=new Set(Array.from(selectedMatchIds,String)), seen=new Set<string>();
    const selectedFields=new Map<Source,Map<number,Match[]>>();
    const checked=new Set<Source>(), children=new Map<string,Map<string,Item>>();
    const checkedSpecs=new Set<unknown>();
    let count=0;
    for(const hit of matches){
      if(seen.has(hit.matchId))fail('overlap');
      seen.add(hit.matchId);
      if(hit.target==='statusBar'){
        const {spec}=statusHits.get(hit) ?? fail();
        if(!checkedSpecs.has(spec)){
          const live=app.TAStore.byId(lib.characters,hit.workId);
          if(!live || !app.TAStore.sameValue(spec,live.statusBar?.spec))fail();
          checkedSpecs.add(spec);
        }
        continue;
      }
      const source=sources.get(hit) ?? fail();
      if(!checked.has(source)){
        checked.add(source);
        const {address,cardId,bookId,binding}=source;
        const card=id(cardId)?app.TAStore.byId(lib.characters,cardId) ?? fail():null;
        if(card){
          const link=bound(card);
          if((id(binding) || id(link)) && !equal(binding,link))fail();
        }else if(address.target!=='entry' || !equal(address.workId,bookId))fail();
        let row:Item;
        if(address.target==='character')row=card ?? fail();
        else{
          const key=JSON.stringify([address.target,app.TAStore.idKey(address.workId)]);
          let index=children.get(key);
          if(!index){
            let rows:Item[];
            if(address.target==='quickReply'){
              const set=app.TAStore.byId(lib.quickReplySets,address.workId) ?? fail();
              if(!id(cardId) || !related(set,bookId,cardId) || replyOwner(set)!==source.replyOwner)fail();
              rows=set.replies;
            }else rows=(app.TAStore.byId(lib.worldBooks,address.workId) ?? fail()).entries;
            index=new Map(rows.map(item=>[app.TAStore.idKey(item.id)!,item]));children.set(key,index);
          }
          row=index.get(app.TAStore.idKey(address.subId)!) ?? fail();
        }
        if(managedText(lib,address.target,row,address.field,bookId)?.owner!==source.managed?.owner ||
           !app.TAStore.sameValue(row[address.field],source.original))fail();
      }
      if(!selected.has(hit.matchId) || !hit.editable)continue;
      const byIndex=selectedFields.get(source) ?? new Map<number,Match[]>();
      const index=hit.index ?? -1, list=byIndex.get(index) || [];
      list.push(hit);byIndex.set(index,list);selectedFields.set(source,byIndex);count++;
    }
    for(const key of selected)if(!seen.has(key))fail();
    const changes:Change[]=[];
    for(const [source,byIndex] of selectedFields){
      const before=source.original;
      let after=clone(before);
      for(const [index,hits] of byIndex){
        const text=Array.isArray(before)?before[index]!:before;
        const chunks:string[]=[];
        let cursor=text.length;
        for(const hit of hits.sort((a,b)=>b.start-a.start)){
          if(hit.end>cursor)fail('overlap');
          if(hit.start<0 || hit.end<=hit.start || text.slice(hit.start,hit.end)!==hit.matched ||
              boundary(text,hit.start) || boundary(text,hit.end) || hit.replacement===undefined)fail();
          // Remove a standalone direction's own trailing delimiter. Keep every
          // adjacent author-written character, line break and custom literal.
          const suffix=text.slice(hit.end,cursor);
          chunks.push(hit.standalone?suffix.replace(/^[。！？；、，,.;!?][ \t]*/u,''):suffix,hit.replacement!);cursor=hit.start;
        }
        const value=text.slice(0,cursor)+chunks.reverse().join('');
        if(Array.isArray(after))after[index]=value;
        else after=value;
      }
      changes.push({...source.address,before:clone(before),after,...(source.replyOwner?{replyOwner:source.replyOwner}:{}),
        ...(source.managed?{owner:source.managed.owner}:{}),
        ...(source.address.target==='character' && source.address.field==='name'?{selectedBookId:source.bookId}:{})});
    }
    const skipped=lockedSkipped(matches);
    return {...plan(lib,changes,count),...(skipped.length?{lockedSkipped:skipped}:{})};
  }
  function undo(lib:Library,receipt:Receipt) {
    if(!Array.isArray(receipt?.changes) || !receipt.changes.length)fail();
    return plan(lib,receipt.changes.map(change=>({...change,before:change.after,after:change.before})),receipt.count);
  }
  function validate(rule:Rule){compile(rule);}
  Object.assign(globalThis,{TACanonLint:{scan,scanBrakeClauses,apply,undo,context,validate,lockedSkipped}});
})();
