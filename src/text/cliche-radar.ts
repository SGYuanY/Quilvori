// SPDX-License-Identifier: GPL-3.0-only
// Original editorial examples. Matches are suggestions, never replacements.
namespace TAClicheRadar {
  export type Language='zh'|'en'|'ja'|'ru'|'ko'|'th';
  type Category='reaction'|'atmosphere'|'transition'|'rhythm'|'custom';
  type Entry={id:string;lang:Language|'custom';category:Category;term:string;hint:string};
  type Advice=Record<Category|'repeat',string>;
  const advice:Record<Language,Advice>={
    zh:{
      reaction:'用角色正在做的事表现情绪，例如写出手里的杯子停在了哪里。',
      atmosphere:'选一个视角人物能听见或触到的细节，让它随场景变化。',
      transition:'让上一个动作的后果引出下一步选择。',
      rhythm:'按动作的节奏变化句长，在人物犹豫处留出停顿。',
      custom:'根据说话人的身份和当下的目的选择措辞。',
      repeat:'检查这些表达的重复使用',
    },
    en:{
      reaction:'Show emotion through an unfinished action, such as where a cup stops on its way to the lips.',
      atmosphere:'Choose a sound or texture the viewpoint character notices and let it change with the scene.',
      transition:'Let the consequence of one action lead to the next choice.',
      rhythm:'Vary sentence length with the action and pause where the character hesitates.',
      custom:'Choose words that fit the speaker and what they want right now.',
      repeat:'Watch for repetition of these expressions',
    },
    ja:{
      reaction:'口元へ運ぶカップがどこで止まったかなど、動作の変化で感情を描く。',
      atmosphere:'視点人物が気づく音や手触りを一つ選び、場面とともに変化させる。',
      transition:'直前の行動がもたらした結果から、次の選択を導く。',
      rhythm:'動きに合わせて文の長さを変え、人物が迷うところで間を置く。',
      custom:'話し手の立場やその場の目的に合った言葉を選ぶ。',
      repeat:'繰り返しに気をつけたい表現',
    },
    ru:{
      reaction:'Покажите чувство через прерванное движение, например на каком расстоянии от губ замерла чашка.',
      atmosphere:'Выберите звук или ощущение, доступное герою, и покажите, как оно меняется по ходу сцены.',
      transition:'Пусть последствия поступка подведут героя к следующему выбору.',
      rhythm:'Меняйте длину фраз в такт действию и делайте паузу в момент сомнения.',
      custom:'Подберите слова с учётом того, кто говорит и чего хочет сейчас.',
      repeat:'Следите за повторами этих выражений',
    },
    ko:{
      reaction:'입으로 가져가던 찻잔이 어디서 멈췄는지처럼 동작의 변화로 감정을 보여 주세요.',
      atmosphere:'시점 인물이 감지한 소리나 촉감을 하나 골라 장면에 따라 달라지게 하세요.',
      transition:'앞선 행동의 결과가 다음 선택으로 이어지게 하세요.',
      rhythm:'행동에 맞춰 문장 길이를 바꾸고 인물이 망설이는 순간에 여백을 주세요.',
      custom:'화자의 입장과 지금 원하는 것에 어울리는 표현을 고르세요.',
      repeat:'반복에 유의할 표현',
    },
    th:{
      reaction:'แสดงอารมณ์ผ่านท่าทางที่ชะงัก เช่น ถ้วยหยุดอยู่ตรงไหนก่อนถึงริมฝีปาก',
      atmosphere:'เลือกเสียงหรือสัมผัสที่ตัวละครรับรู้ได้ แล้วให้รายละเอียดนั้นเปลี่ยนไปตามฉาก',
      transition:'ใช้ผลของการกระทำก่อนหน้าพาไปสู่การตัดสินใจครั้งต่อไป',
      rhythm:'ปรับความยาวของประโยคตามจังหวะการกระทำและเว้นช่วงเมื่อตัวละครลังเล',
      custom:'เลือกถ้อยคำให้เหมาะกับผู้พูดและสิ่งที่ต้องการในขณะนั้น',
      repeat:'ระวังการใช้ถ้อยคำเหล่านี้ซ้ำ',
    },
  };

  function group(lang:Language,category:Exclude<Category,'custom'>,terms:Record<string,string>):Entry[]{
    return Object.entries(terms).map(([key,term])=>Object.freeze({id:lang+'.'+key,lang,category,term,hint:advice[lang][category]}));
  }
  export const defaults=Object.freeze([
    ...group('zh','reaction',{pupils:'瞳孔骤缩',lips:'嘴角勾起',heart:'心头一紧',breath:'呼吸一滞',
      fingers:'指节泛白',eyes:'眼底闪过',spine:'脊背发凉',throat:'喉结滚动',air:'倒吸一口凉气',beat:'心跳漏了一拍'}),
    ...group('zh','atmosphere',{frozen:'空气仿佛凝固',stone:'一颗石子投入',lake:'平静的湖面',time:'时间仿佛静止',
      silence:'死一般的寂静',needle:'落针可闻',voice:'声音低沉而沙哑',smile:'意味深长的笑'}),
    ...group('zh','transition',{moment:'就在这时',sudden:'说时迟那时快',later:'不知过了多久',
      next:'下一秒',expected:'果不其然',pause:'片刻之后',end:'话音刚落',twist:'殊不知'}),
    ...group('zh','rhythm',{doubt:'毫无疑问',say:'不得不说',reason:'不知为何',pauseMarks:'…………',dash:'————',shout:'！！！'}),
    ...group('en','reaction',{chill:'a shiver ran down',heart:'heart skipped a beat',breath:'breath hitched',
      eyes:'eyes widened',knuckles:'knuckles turned white',jaw:'jaw clenched',lip:'a smirk tugged at',exhale:"a breath she didn't know she was holding"}),
    ...group('en','atmosphere',{air:'the air was thick with',tension:'the tension was palpable',silence:'deafening silence',
      time:'time stood still',storm:'a storm of emotions',velvet:'like liquid velvet',weight:'hung in the air'}),
    ...group('en','transition',{moment:'in that moment',sudden:'all of a sudden',later:'after what felt like an eternity',
      next:'in the blink of an eye',pause:'for a long moment',turn:'just then',warning:'without warning'}),
    ...group('en','rhythm',{words:'needless to say',notice:'it was as if',reply:'before he could respond',
      whisper:'barely above a whisper',shout:'!!!',pauseMarks:'......'}),
    ...group('ja','reaction',{breath:'息を呑んだ',heart:'胸が締め付けられた',eyes:'目を見開いた'}),
    ...group('ja','atmosphere',{time:'時が止まったかのよう',air:'空気が凍りついた'}),
    ...group('ja','transition',{moment:'その瞬間',next:'次の瞬間',silence:'しばらくの沈黙の後'}),
    ...group('ja','rhythm',{words:'言うまでもなく',reason:'なぜだろうか'}),
    ...group('ru','reaction',{heart:'сердце ушло в пятки',breath:'перехватило дыхание',chill:'по спине пробежал холодок'}),
    ...group('ru','atmosphere',{silence:'повисла тишина',time:'время словно остановилось'}),
    ...group('ru','transition',{moment:'в этот момент',next:'в следующее мгновение'}),
    ...group('ru','rhythm',{words:'само собой разумеется',doubt:'вне всякого сомнения'}),
    ...group('ko','reaction',{breath:'숨을 삼켰다',heart:'심장이 철렁 내려앉았다',eyes:'눈이 휘둥그레졌다'}),
    ...group('ko','atmosphere',{air:'공기가 얼어붙었다',time:'시간이 멈춘 듯'}),
    ...group('ko','transition',{moment:'그 순간',next:'바로 그때'}),
    ...group('ko','rhythm',{words:'말할 것도 없이',reason:'왠지 모르게'}),
    ...group('th','reaction',{heart:'หัวใจเต้นรัว',breath:'กลั้นหายใจ',chill:'ขนลุกซู่'}),
    ...group('th','atmosphere',{time:'ราวกับเวลาหยุดนิ่ง',silence:'ความเงียบเข้าปกคลุม'}),
    ...group('th','transition',{moment:'ในขณะนั้น',next:'ทันใดนั้น'}),
    ...group('th','rhythm',{words:'ไม่ต้องสงสัยเลยว่า',reason:'ด้วยเหตุผลบางอย่าง'}),
  ]);
  export const limits=Object.freeze({characters:TATextSpans.inputLimit,hits:4096,floors:8192,terms:128,termLength:64});
  export type Options={ignoreQuotes?:boolean;tags?:readonly string[];customTerms?:readonly string[];whitelist?:readonly string[];
    branchId?:string|number};
  export type Message={role:string;content?:string;streaming?:boolean;swipeIndex?:number;swipe?:number;
    toolCalls?:unknown;tool_calls?:unknown;reasoning?:unknown};
  type Match=TATextSpans.Range & {entry:Entry;prose:TATextSpans.Range};
  type Hit=Match & {floor:number;swipe:number};
  type Count=Entry & {count:number};
  export type Report={total:number;hits:Hit[];counts:Count[];limited:boolean};
  const privateTags=['think','thinking','thought','reasoning','analysis','tool_call','tool_response','function_calls','invoke'];
  const fold=(s:string)=>s.normalize('NFC').toLowerCase().replaceAll('’',"'");
  export const key=(s:string)=>fold(s.trim());
  export function terms(values:readonly string[]=[],max:number=limits.terms){
    const result=new Map<string,string>();
    for(const term of values.slice(0,max)){
      if(typeof term!=='string' || term.length>limits.termLength || !term.trim() || /[\r\n]/.test(term))continue;
      if(!result.has(key(term)))result.set(key(term),term.trim().normalize('NFC'));
    }
    return [...result.values()];
  }

  const maxIsolationPasses=8;
  type Marker=TATextSpans.Range & {tag:string;closing:boolean;single:boolean;namedCall:boolean;until?:number};
  function completeLiteral(span:TATextSpans.Span){
    return !span.incomplete && !span.limited && (span.kind==='inline' || span.kind==='fence' ||
      span.kind==='macro' || span.kind==='comment' || span.kind==='ejs');
  }
  // Pair by name, never across complete code or expression literals.
  // A bare mention may share the outer block's only closing tag.
  // A named invocation needs a closing tag of its own.
  function envelopes(markers:Marker[],spans:TATextSpans.Span[]){
    let index=0,literalEnd=0;
    const tags=markers.filter(({start})=>{
      while(index<spans.length && spans[index]!.start<=start){
        const span=spans[index++]!;
        if(completeLiteral(span))literalEnd=Math.max(literalEnd,span.end);
      }
      return start>=literalEnd;
    });
    const ends=new Map<string,number[]>(),nearest=new Map<string,number>();
    for(let i=tags.length-1;i>=0;i--){
      const marker=tags[i]!,{tag,end}=marker;
      if(marker.single){marker.until=end;continue;}
      if(marker.closing){
        if(!ends.has(tag))ends.set(tag,[]);
        ends.get(tag)!.push(end);nearest.set(tag,end);
      }else{
        marker.until=ends.get(tag)?.pop() ?? nearest.get(tag);
        if(marker.namedCall)nearest.delete(tag);
      }
    }
    const hidden:TATextSpans.Range[]=[],spills:TATextSpans.Range[]=[],unfinished:number[]=[];
    let protectedUntil=0,covered=0;
    index=0;
    for(const {start,until,closing} of tags){
      if(closing || start<covered)continue;
      // All shared protections apply outside. Discard stale spans that
      // originated inside the previous block, including unclosed macros.
      while(index<spans.length && spans[index]!.start<=start){
        const span=spans[index++]!;
        if(span.start>=covered)protectedUntil=Math.max(protectedUntil,span.end);
        else if(span.end>covered && spills.at(-1)?.end!==covered)spills.push(hidden.at(-1)!);
      }
      if(start<protectedUntil)continue;
      if(until===undefined)unfinished.push(start);
      else{hidden.push({start,end:until});covered=until;}
    }
    return {hidden,unfinished,spills};
  }
  // Treat each verified block as one token on subsequent passes. A
  // closing tag quoted inside its now blanked code cannot become active.
  function isolate(markers:Marker[],ranges:TATextSpans.Range[]){
    let index=0;
    const result:Marker[]=[];
    for(const marker of markers){
      while(index<ranges.length && ranges[index]!.end<=marker.start)index++;
      const block=ranges[index];
      if(!block || marker.start<block.start)result.push(marker);
      else if(marker.start===block.start)result.push({...marker,single:true,end:block.end});
    }
    return result;
  }
  // One space per UTF-16 unit, preserving line breaks and original offsets.
  function mask(text:string,ranges:TATextSpans.Range[]){
    const parts:string[]=[];
    let cursor=0;
    for(const {start,end} of ranges){
      parts.push(text.slice(cursor,start),text.slice(start,end).replace(/[^\r\n]/g,' '));
      cursor=end;
    }
    parts.push(text.slice(cursor));
    return parts.join('');
  }
  function regions(source:string,options:Options){
    const tags=privateTags.concat(terms(options.tags).map(key));
    const declared=new Set(['status',...tags]),markers:Marker[]=[];
    const policy={quotes:options.ignoreQuotes!==false,tags};
    // Neutralize just the opening angle so a quoted "<think>" cannot
    // consume its closing quote before the shared dialogue scanner sees it.
    const neutral=source.replace(/<(\/?)([a-z][\w-]{1,23})(?=[\s/>]|$)([^<>]*)(>?)/gi,
      (token,slash:string,name:string,attributes:string,closed:string,start:number)=>{
        const tag=name.toLowerCase();
        if(!declared.has(tag) || slash && !closed)return token;
        markers.push({start,end:start+token.length,tag,closing:!!slash,single:!!closed && attributes.trimEnd().endsWith('/'),
          namedCall:tag==='invoke' && /\bname\s*=/i.test(attributes)});
        return '_'+token.slice(1);
      });
    const first=TATextSpans.scan(neutral,policy);
    if(!markers.length)return {region:first,hidden:[]};
    let tokens=markers,view=neutral,blocks=envelopes(tokens,first.spans);
    // A quote or broken fence crossing a close can shift the boundaries
    // inside the next block. Resolve all such spans together. Bound work
    // on chains of malformed blocks and never display an uncertain tail.
    for(let pass=0;blocks.spills.length;pass++){
      if(pass===maxIsolationPasses){
        const stop=blocks.spills[0]!.start;
        blocks.hidden=blocks.hidden.filter(block=>block.end<=stop);
        blocks.hidden.push({start:stop,end:source.length});
        break;
      }
      tokens=isolate(tokens,blocks.spills);
      view=mask(view,blocks.spills);
      blocks=envelopes(tokens,TATextSpans.scan(view,policy).spans);
    }
    const {hidden,unfinished}=blocks;
    if(!hidden.length && !unfinished.length)return {region:first,hidden};
    const masked=hidden.length?mask(neutral,hidden):neutral;
    const region=hidden.length?TATextSpans.scan(masked,policy):first;
    if(blocks.spills.length)region.limited=true;
    // Recheck unmatched openers after isolating complete blocks. A broken
    // quote in an earlier block may have hidden the real dialogue boundary.
    if(unfinished.length){
      const {prose}=policy.quotes?region:TATextSpans.scan(masked,{tags,quotes:true});
      let index=0;
      for(const start of unfinished){
        while(index<prose.length && prose[index]!.end<=start)index++;
        if(index===prose.length || prose[index]!.start>start)continue;
        while(hidden.length && hidden.at(-1)!.start>start)hidden.pop();
        hidden.push({start,end:source.length});break;
      }
    }
    return {region,hidden};
  }
  function* proseRanges(region:ReturnType<typeof TATextSpans.scan>,hidden:TATextSpans.Range[]){
    let index=0;
    for(const span of region.prose){
      let {start,end}=span;
      while(index<hidden.length && hidden[index]!.start<end){
        const block=hidden[index]!;
        if(block.start>start)yield {start,end:block.start};
        start=Math.max(start,block.end);
        if(start>=end)break;
        index++;
      }
      if(start<end)yield {start,end};
    }
  }

  // A bounded literal trie keeps work per position independent of the number
  // of monitored phrases. Input never becomes a regular expression.
  type Trie={next:Map<string,Trie>;entry?:Entry};
  function dictionary(custom:string[]){
    const root:Trie={next:new Map()};
    function add(entry:Entry){
      let node=root;
      const word=key(entry.term);
      for(let i=0;i<word.length;i++){
        const c=word[i]!;
        if(!node.next.has(c))node.next.set(c,{next:new Map()});
        node=node.next.get(c)!;
      }
      node.entry??=Object.freeze(entry);
    }
    defaults.forEach(add);
    for(const term of custom)add({id:'custom.'+key(term),term,lang:'custom',category:'custom',hint:advice.zh.custom});
    return root;
  }

  // Map normalized UTF-16 boundaries back to source offsets. A composed
  // character consumes its whole combining sequence, including Hangul Jamo.
  function coordinates(source:string){
    if(!/[\p{M}\u1100-\u11ff\u0130]/u.test(source)){
      const text=fold(source);
      if(text.length===source.length)return {text};
    }
    const offsets:number[]=[0],chunks:string[]=[];
    for(const match of source.matchAll(/[\u1100-\u1112][\u1161-\u1175][\u11a8-\u11c2]?|[\uac00-\ud7a3][\u11a8-\u11c2]|.\p{M}{0,64}/gsu)){
      const raw=match[0],part=fold(raw);
      chunks.push(part);
      for(let i=1;i<part.length;i++)offsets.push(part.length===raw.length?match.index!+i:-1);
      offsets.push(match.index!+raw.length);
    }
    return {text:chunks.join(''),offsets};
  }
  const wordLetter=/[\p{Script=Latin}\p{Script=Cyrillic}]/u;
  function joinsWord(text:string,start:number,end:number){
    // A combining mark may survive NFC. On the right it extends the
    // matched word. On the left, follow it back to its base character.
    if(end<text.length){
      const next=String.fromCodePoint(text.codePointAt(end)!);
      if(wordLetter.test(next) || /\p{M}/u.test(next))return true;
    }
    while(start>0){
      start--;
      if(start && /[\udc00-\udfff]/.test(text[start]!))start--;
      const c=String.fromCodePoint(text.codePointAt(start)!);
      if(!/\p{M}/u.test(c))return wordLetter.test(c);
    }
    return false;
  }
  function inspect(source:string,options:Options,root:Trie){
    const hits:Match[]=[],until=new Map<string,number>();
    const {region,hidden}=regions(source,options);
    for(const prose of proseRanges(region,hidden)){
      const {text,offsets}=coordinates(source.slice(prose.start,prose.end));
      const position=(i:number)=>prose.start+(offsets?.[i] ?? i);
      for(let i=0;i<text.length;i++){
        let node=root.next.get(text[i]!);
        if(!node || offsets?.[i]===-1)continue;
        const start=position(i);
        for(let j=i+1;node;node=node.next.get(text[j++]!)){
          const entry=node.entry;
          if(!entry || offsets?.[j]===-1 || start<(until.get(entry.id) ?? 0))continue;
          if((entry.lang==='en' || entry.lang==='ru') && wordLetter.test(entry.term) &&
              joinsWord(text,i,j))continue;
          if(hits.length===limits.hits)return {hits,limited:true};
          const end=position(j);
          hits.push({entry,prose,start,end});
          until.set(entry.id,end);
        }
      }
    }
    return {hits,limited:region.limited};
  }
  type Raw=ReturnType<typeof inspect>;
  type Row={floor:number;swipe:number;raw:Raw};
  type Active={rows:Row[];limited:boolean};
  type Reader=(source:string,floor:number,swipe:number)=>Raw;
  function collect(items:readonly (Message|string)[],read:Reader,proseOnly=false):Active{
    const rows:Row[]=[];
    let characters=0,hitCount=0,limited=items.length>limits.floors;
    const hasCalls=(calls:unknown)=>Array.isArray(calls)?calls.length>0:!!calls;
    for(let floor=0;floor<Math.min(items.length,limits.floors);floor++){
      const item=items[floor];
      let source,swipe=0;
      if(proseOnly && typeof item==='string')source=item;
      else{
        if(typeof item==='string' || item?.role!=='assistant' || item.streaming ||
            hasCalls(item.toolCalls) || hasCalls(item.tool_calls))continue;
        source=item.content;
        swipe=item.swipeIndex ?? item.swipe ?? 0;
      }
      if(typeof source!=='string' || !source)continue;
      // Never truncate in the middle of a quote, tag or other protected region.
      if(source.length+characters>limits.characters){limited=true;continue;}
      characters+=source.length;
      const raw=read(source,floor,swipe);
      if(raw.limited)limited=true;
      if(hitCount+raw.hits.length>limits.hits){
        rows.push({floor,swipe,raw:{hits:raw.hits.slice(0,limits.hits-hitCount),limited:true}});
        limited=true;break;
      }
      rows.push({floor,swipe,raw});
      hitCount+=raw.hits.length;
    }
    return {rows,limited};
  }
  function project(active:Active,whitelist?:readonly string[]):Report{
    const ignored=new Set(terms(whitelist,limits.terms+defaults.length).map(key));
    const hits:Hit[]=[],byId=new Map<string,Count>();
    for(const {floor,swipe,raw} of active.rows){
      for(const {entry,prose,start,end} of raw.hits){
        if(ignored.has(key(entry.term)))continue;
        hits.push({entry,prose:{...prose},start,end,floor,swipe});
        const row=byId.get(entry.id);
        if(row)row.count++;
        else byId.set(entry.id,{...entry,count:1});
      }
    }
    const counts=[...byId.values()].sort((a,b)=>b.count-a.count);
    return {hits,counts,total:hits.length,limited:active.limited};
  }
  export function scanMany(texts:readonly string[],options:Options={}){
    const root=dictionary(terms(options.customTerms));
    return project(collect(texts,text=>inspect(text,options,root),true),options.whitelist);
  }
  export function scan(text:string,options:Options={}){return scanMany([text],options);}
  export function recompute(activeMessages:readonly Message[],options:Options={}){
    const root=dictionary(terms(options.customTerms));
    return project(collect(activeMessages,text=>inspect(text,options,root)),options.whitelist);
  }

  // The host owns history. Each sync supplies just the active branch and its
  // selected swipes, so deletions and truncated turns cannot survive a sync.
  // Cache raw results by branch/floor/swipe, never reasoning or tool payloads.
  export function createTracker(initial:Options={}){
    type Saved={source:string;raw:Raw};
    const cache=new Map<string,Saved>();
    let size=0,matches=0,signature='',root:Trie;
    let active:Active={rows:[],limited:false},options=initial;
    function clear(){
      cache.clear();size=matches=0;
      active={rows:[],limited:false};
    }
    function evict(id:string,saved:Saved){
      cache.delete(id);
      size-=saved.source.length;
      matches-=saved.raw.hits.length;
    }
    // An explicit options object is a fresh view of the branch, including
    // defaults for any options removed since the last synchronization.
    function sync(messages:readonly Message[],next?:Options){
      if(next)options={...initial,...next};
      const custom=terms(options.customTerms),tags=terms(options.tags);
      const policy=JSON.stringify([custom,tags,options.ignoreQuotes!==false]);
      if(signature!==policy){
        clear();signature=policy;root=dictionary(custom);
      }
      const branch=String(options.branchId ?? '');
      active=collect(messages,(source,floor,swipe)=>{
        const id=JSON.stringify([branch,floor,swipe]);
        const saved=cache.get(id);
        if(saved)evict(id,saved);
        const raw=saved?.source===source?saved.raw:inspect(source,options,root);
        cache.set(id,{source,raw});
        size+=source.length;
        matches+=raw.hits.length;
        while(size>2*limits.characters || matches>2*limits.hits || cache.size>2*limits.floors){
          const [oldest,row]=cache.entries().next().value!;
          evict(oldest,row);
        }
        return raw;
      });
      return snapshot();
    }
    function snapshot(){return project(active,options.whitelist);}
    function setWhitelist(whitelist:readonly string[]){
      options={...options,whitelist};
      return snapshot();
    }
    return {sync,snapshot,setWhitelist,clear};
  }

  export function buildRuleDraft(report:Report,lang:Language='zh'){
    const selected=report.counts.slice(0,8);
    if(!selected.length)return '';
    const copy=Object.hasOwn(advice,lang)?advice[lang]:advice.zh;
    const tips=[...new Set(selected.map(({category})=>copy[category]))];
    return [...tips,'',copy.repeat,...selected.map(item=>'• '+item.term)].join('\n');
  }
}
