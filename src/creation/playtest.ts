// Transcript operations have no storage, transport or DOM dependencies.
(() => {
  type Id = WorkId;
  type Role = 'system'|'user'|'assistant';
  type Reply = {content:string; reasoning?:string};
  type Swipe = Reply & {turn?:Turn; inspection?:Inspection};
  type Message = Reply & {role:Role; greeting?:boolean; swipes?:Swipe[]; swipeIndex?:number};
  type WireMessage = {role:Role; content:string};
  type Card = LibraryCard & {id:Id;stickerPackId?:Id;expressionAssetIds?:Id[]};
  type Entry = LibraryEntry & {id:Id};
  type Book = Omit<LibraryBook,'entries'> & {id:Id;stickerPackId?:Id;entries:Entry[]};
  type Persona = {id:Id; name?:string; description?:string; position?:number; depth?:number; role?:number};
  type Preset = Parameters<typeof TAPromptPresets.presetToExport>[0] & {id:Id};
  type Library = {characters:Card[];worldBooks:Book[];personas:Persona[];promptPresets:Preset[];
    chatPresets?:TAChatPresets.ChatPresetDocument[]};
  type ImageSource = {name?:string;label?:string;dataUrl?:string};
  type ExpressionLibrary = {
    assets?: (ImageSource & {id:Id})[];
    stickerPacks?: {id:Id;mode?:string;stickers?:ImageSource[];fallbackExpression?:string}[];
  };
  type Expression = {file:string;label:string;tag?:string;stem:string;src:string;dataUrl:string;fallback:boolean};
  type StickerScript = {workSource?:{stickerPackId?:Id;characterId?:Id;bookId?:Id};replaceString:string};
  const images=globalThis as typeof globalThis & {
    atob(value:string):string;
    TAStBundle:{maxBytes:number;expressionFilename(row:ImageSource):string;portableStem(name:string,fallback:string):string;
      stickerTags(rows:{file:string;label:string}[]):string[];
      stickerForFolder(script:StickerScript,pack:{stickers?:ImageSource[]},stem:string):StickerScript;
      stickerBook(lib:Library,card:Card|null,book:Book|null):Book|null;
      checkImage(path:string,bytes:Uint8Array):unknown};
    TAStSyncMerge:{expressionLabel(file:string):string;stickerKey(tag:string):string};
    TAStatusPreview:{markdownParts(input:string):string[];
      srcdoc(text:string,options:{motion?:string;imageSource(src:string):string|undefined}):string};
  };
  const verified=new WeakMap<ImageSource,{source:string;valid:boolean}>();
  // Never let a library URL reach a browser element before validating both the
  // declared media type and the actual byte container. No fetch or SVG decoder.
  function safeExpression(image:ImageSource) {
    const source=image?.dataUrl;
    if(typeof source!=='string' || !source)return false;
    const known=verified.get(image);
    if(known?.source===source)return known.valid;
    let valid=false;
    try{
      const mime=/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.exec(source);
      const data=mime && source.slice(mime[0].length);
      if(mime && data && data.length<=Math.ceil(images.TAStBundle.maxBytes/3)*4 && !(data.length%4) &&
          /^[a-z\d+/]+={0,2}$/i.test(data)){
        const bytes=Uint8Array.from(images.atob(data),c=>c.charCodeAt(0));
        images.TAStBundle.checkImage('expression.'+mime[1],bytes);
        valid=true;
      }
    }catch{ /* A malformed old attachment stays in the library without being displayed. */ }
    verified.set(image,{source,valid});
    return valid;
  }
  const folded=(value:string)=>value.normalize('NFC').toLowerCase();
  function expressionRows(lib:ExpressionLibrary,card:Card|null,
      book?:{stickerPackId?:Id}|null):Expression[] {
    if(!card)return [];
    const folder=images.TAStBundle.portableStem(card.name ?? '','character');
    const rows:Expression[]=[],seen=new Set<ImageSource>();
    function append(image:ImageSource|null,fallback?:string){
      if(!image || seen.has(image) || !safeExpression(image))return;
      seen.add(image);
      try{
        const file=images.TAStBundle.expressionFilename(image),label=images.TAStSyncMerge.expressionLabel(file);
        const src='/characters/'+encodeURIComponent(folder)+'/'+encodeURIComponent(file);
        const row={file,label,stem:file.slice(0,file.lastIndexOf('.')),src,dataUrl:image.dataUrl!,
          fallback:!!fallback && folded(fallback)===folded(label)};
        verified.set(row,{source:row.dataUrl,valid:true});
        rows.push(row);
        return row;
      }catch{ /* Ignore unusable file names, preserving other valid expressions. */ }
    }
    for(const id of [card.stickerPackId,book?.stickerPackId]){
      const pack=app.TAStore.byId(lib.stickerPacks ?? [],id);
      const start=rows.length,labels=[];
      for(const image of pack?.stickers ?? []){
        const row=append(image,pack?.mode==='chat'?undefined:pack?.fallbackExpression);
        if(row)labels.push({file:row.file,label:image.label || row.label});
      }
      images.TAStBundle.stickerTags(labels).forEach((tag,i)=>{rows[start+i]!.tag=tag;});
    }
    for(const id of card.expressionAssetIds ?? [])append(app.TAStore.byId(lib.assets ?? [],id));
    return rows;
  }
  function expressionMatcher(rows:Expression[]){
    // Leave free prose alone. Besides explicit sticker tokens, authors commonly
    // mark emotions with [joy], :joy:, <emotion>joy</emotion> or a standalone tag.
    const labels=new Map<string,Expression>(),{stickerKey}=images.TAStSyncMerge;
    const register=(key:string,row:Expression)=>{
      if(!labels.has(stickerKey(key)))labels.set(stickerKey(key),row);
    };
    // A named variant can also be a previous image's filename stem.
    for(const row of rows)if(row.tag)register(row.tag,row);
    for(const row of rows)for(const key of [row.label,row.stem,row.file])register(key,row);
    return (text:string)=>{
      if(!rows.length || !text)return;
      if(/`|~{3,}/.test(text))text=images.TAStatusPreview.markdownParts(text).filter((_,i)=>!(i%2)).join('\n');
      const tags=/\[(?:(?:表情|情绪|情感|sticker|emotion|expression|mood)\s*[:：]\s*)?((?:\[[^[\]\r\n]{0,255}\]|[^[\]\r\n]){1,255})\]|<(?:emotion|expression|mood|情绪|表情)>([^<>\r\n]{1,255})<\/(?:emotion|expression|mood|情绪|表情)>|<(?:emotion|expression|mood|情绪|表情)[:：]([^<>\r\n]{1,255})>|:([^:\s]{1,255}):/giu;
      let matched:Expression|undefined;
      for(const token of text.matchAll(tags)){
        const key=(token[1] ?? token[2] ?? token[3] ?? token[4])!.trim();
        matched=labels.get(stickerKey(key)) ?? matched;
      }
      return matched ?? (text.length<=260 ? labels.get(stickerKey(text.trim())) : undefined);
    };
  }
  function stickerScript(lib:ExpressionLibrary,card:Card|null,book:Book|null,script:StickerScript){
    const source=script.workSource,{byId,sameId}=app.TAStore;
    const pack=byId(lib.stickerPacks ?? [],source?.stickerPackId);
    if(!card || !source || !pack || !['chat','both'].includes(pack.mode ?? '') ||
        !sameId(source.characterId,card.id) || source.bookId!=null && !sameId(source.bookId,book?.id) ||
        !(sameId(pack.id,card.stickerPackId) || sameId(pack.id,book?.stickerPackId)))return;
    if(!pack.stickers?.length)throw Error('stale-sticker-script');
    const stem=images.TAStBundle.portableStem(card.name ?? '','character');
    return images.TAStBundle.stickerForFolder(script,pack,stem);
  }
  // The regex Worker already expanded each numbered capture. Only resolve the
  // workshop's two literal condition values, never arbitrary SillyTavern macros.
  function stickerBranches(text:string) {
    return text.replace(/\{\{if::(\[?)::(<img class="quilvori-sticker" src="\/characters\/[^"<>/]+\/[^"<>/]+" alt="[^"<>]*">)\}\}/g,
      (_,chosen:string,image:string)=>chosen?image:'');
  }
  function stickerDocument(text:string,rows:Expression[],motion?:string) {
    const preview=images.TAStatusPreview;
    const available=new Map<string,string|null>();
    for(const row of rows){
      if(!safeExpression(row))continue;
      // Never guess which of two different images with the same native path to show.
      if(!available.has(row.src))available.set(row.src,row.dataUrl);
      else if(available.get(row.src)!==row.dataUrl)available.set(row.src,null);
    }
    let remaining=32*1024*1024;
    return preview.srcdoc(text,{motion,imageSource(src){
      const image=available.get(src) ?? (safeExpression({dataUrl:src})?src:undefined);
      if(!image || image.length>remaining)return;
      remaining-=image.length;
      return image;
    }});
  }

  type Choice = 'reveal'|'alternative';
  type Rule = {version:1;id:string;speaker:string;reveal:string;alternative:string};
  type Marker = {version:1;ruleId:string;choice:Choice;text:string};
  type StoryChoice = {index:number;bookId:Id;entryId:Id;marker:Marker};
  type Scene = {version:1;speaker:string;lengths:number[];events:{index:number;marker:Marker}[]};
  type Controls = {budget:number;scanDepth:number;recursion:boolean;contextWindow:number};
  type Selection = Controls & {cardId:Id|null;bookId:Id|null;personaId:Id|null;presetId:Id|null;greetingIndex:number;manualBook:boolean;
    presetKind?:'none'|'legacy'|'native';scopeId?:Id|null;trigger?:string};
  type Hit = {entry:Entry;reason?:string;hits?:string[];secondary?:string[];activation?:string;cost:number};
  type Size = {tokens:number;share:number};
  type Assembly = {byCategory:Record<string,Size>;totalTokens:number;contextWindow:number;overLimit:boolean;
    blocks:{id:string;included:boolean;text:string;role:Role;slot:string;source:{field:string;itemId?:Id};omittedReason:string}[];
    outlets:{name:string;references:string[]}[];
    simulation:{selected:Hit[];skipped:Hit[];verifyInST:{entry:Entry;reasons:string[]}[];budgetUsed:number;limit:number}};
  type Expectation = {id:Id;name:string;active:boolean};
  type Evidence = {id:Id;name:string;kind:'constant'|'triggered'|'skipped';reason:string;hits:string[];verify:string[];tokens?:number};
  type Inspection = {bookId?:Id|null;modelMessages:WireMessage[];byCategory:Record<string,Size>;totalTokens:number;contextWindow:number;
    overLimit:boolean;budgetUsed:number;limit:number;entries:Evidence[]};
  type Turn = Controls & {bookId:Id|null;inputCount:number;storyScene?:Scene;expectations:Expectation[];savedId?:Id};
  type Session = Selection & {version:1;storyChoices:StoryChoice[];messages:Message[];turns:Turn[];lastInspection?:Inspection};
  const app=globalThis as typeof globalThis & {
    TAStore:{byId<T extends {id:Id}>(rows:readonly T[],id:unknown):T|null;idKey(id:unknown):string|undefined;
      sameId(a:unknown,b:unknown):boolean;sameValue(a:unknown,b:unknown):boolean};
    TAStoryRules?:{rule(e:Entry):Rule|null;authoredEnabled(e:Entry):boolean;marker(r:Rule,c:Choice,text:string):Marker|null;
      decision(r:Rule,m:unknown[],speaker:string):{status:string}};
    TAStoryTurn:{captureScene(trace:{speaker:string;messages:{mes:string;is_user:boolean;extra?:{quilvori_story_event:Marker}}[]}):Scene};
    TAContextAssembler:{assemble(input:Controls & {card:Card|null;book:Book|null;persona:Persona|null;preset:Preset|null;
      chatPreset?:TAChatPresets.ChatPresetDocument|null;scopeId?:Id|null;trigger?:string;
      messages:WireMessage[];storyScene?:Scene}):Assembly;toModelMessages(assembled:Assembly):WireMessage[]};
  };
  const validId=(value:unknown):value is Id=>typeof value==='string' && !!value.trim() || typeof value==='number' && Number.isSafeInteger(value);
  const integer=(value:unknown):value is number=>typeof value==='number' && Number.isSafeInteger(value) && value>=0;
  function greetingsOf(card:LibraryCard|null|undefined) {
    return [card?.first_mes,...(card?.alternate_greetings ?? [])].flatMap((text,index)=>
      typeof text==='string' && text.trim() ? [{index,text}] : []);
  }
  function createSession(selection:Partial<Selection>={},card?:Card|null):Session {
    const greetings=greetingsOf(card), greeting=greetings.find(g=>g.index===selection.greetingIndex) ?? greetings[0];
    return {version:1,cardId:card?.id ?? selection.cardId ?? null,bookId:selection.bookId ?? null,personaId:selection.personaId ?? null,
      presetId:selection.presetId ?? null,manualBook:selection.manualBook===true,greetingIndex:greeting?.index ?? 0,
      ...(selection.presetKind && {presetKind:selection.presetKind,scopeId:selection.scopeId ?? null}),
      ...(selection.trigger && {trigger:selection.trigger}),
      contextWindow:integer(selection.contextWindow) && selection.contextWindow>0 ? selection.contextWindow : 8192,
      budget:integer(selection.budget)?selection.budget:2048,scanDepth:Math.min(integer(selection.scanDepth)?selection.scanDepth:2,1000),
      recursion:selection.recursion===true,storyChoices:[],turns:[],messages:greeting?[{role:'assistant',content:greeting.text,greeting:true}]:[]};
  }
  function appendUser(session:Session,text:string):Session {
    if(!text.trim())throw Error('playtest.empty');
    return {...session,messages:[...session.messages,{role:'user',content:text}]};
  }
  function branches(book:Book|null,speaker:string) {
    const rules=app.TAStoryRules;
    if(!book || !rules)return [];
    const choices=book.entries.flatMap(entry=>{
      const rule=rules.rule(entry);
      return rule?[{entryId:entry.id,name:entry.comment || String(entry.id),rule,
        enabled:rules.authoredEnabled(entry) && rules.decision(rule,[],speaker).status!=='other-speaker'}]:[];
    });
    const seen=new Set<string>(),duplicates=new Set<string>();
    for(const {rule} of choices){if(seen.has(rule.id))duplicates.add(rule.id);seen.add(rule.id);}
    return choices.map(row=>({...row,enabled:row.enabled && !duplicates.has(row.rule.id)}));
  }
  function chooseStory(session:Session,book:Book,entryId:Id,choice:Choice,speaker:string):Session {
    if(!app.TAStore.sameId(session.bookId,book.id))throw Error('playtest.stale');
    const action=branches(book,speaker).find(b=>app.TAStore.sameId(b.entryId,entryId));
    const marker=action?.enabled && app.TAStoryRules?.marker(action.rule,choice,action.rule[choice]);
    if(!marker || !action)throw Error('playtest.stale');
    return {...appendUser(session,marker.text),storyChoices:[...session.storyChoices,
      {bookId:book.id,entryId:action.entryId,index:session.messages.length,marker}]};
  }
  function resolve<T extends {id:Id}>(rows:T[],id:Id|null):T|null {
    const item=app.TAStore.byId(rows,id);
    if(id!=null && !item)throw Error('playtest.missing');
    return item;
  }
  function buildTurn(session:Session,library:Library,modelConfig:Parameters<typeof TAChatPresetAssembly.resolveSamplingSupport>[3]={}) {
    const card=resolve(library.characters,session.cardId);
    const book=images.TAStBundle.stickerBook(library,card,resolve(library.worldBooks,session.bookId));
    const persona=resolve(library.personas,session.personaId);
    const kind=session.presetKind ?? 'legacy';
    const preset=kind==='legacy'?resolve(library.promptPresets,session.presetId):null;
    const chatPreset=kind==='native'?resolve(library.chatPresets ?? [],session.presetId):null;
    if(kind==='native' && !chatPreset)throw Error('playtest.missing');
    const support=chatPreset?TAChatPresetAssembly.resolveSamplingSupport(chatPreset,modelConfig.protocol,modelConfig.providerId,modelConfig):null;
    const messages=session.messages.map(({role,content})=>({role,content}));
    const speaker=card?.name ?? '';
    const actions=new Map(branches(book,speaker).filter(b=>b.enabled).map(b=>[b.rule.id,b]));
    const storyChoices=session.storyChoices.filter(c=>{
      const message=messages[c.index],action=actions.get(c.marker.ruleId);
      return app.TAStore.sameId(c.bookId,book?.id) && app.TAStore.sameId(c.entryId,action?.entryId) &&
        message?.role==='user' && message.content===c.marker.text && action?.rule[c.marker.choice]===c.marker.text;
    });
    const markers=new Map(storyChoices.map(c=>[c.index,c.marker]));
    const storyScene=app.TAStoryRules ? app.TAStoryTurn.captureScene({speaker,messages:messages.map((m,i)=>{
      const marker=markers.get(i);
      return {mes:m.content,is_user:m.role==='user',...(marker?{extra:{quilvori_story_event:marker}}:{})};
    })}):undefined;
    const {budget,scanDepth,recursion,contextWindow}=session;
    const assembled=app.TAContextAssembler.assemble({card,book,persona,preset,chatPreset,scopeId:session.scopeId,
      trigger:session.trigger,messages,budget,scanDepth,recursion,contextWindow,storyScene});
    const modelMessages=app.TAContextAssembler.toModelMessages(assembled);
    const {selected,skipped,verifyInST}=assembled.simulation;
    // Runtime-only evidence is a warning, not a reproducible assertion. A quiet turn
    // can still test a definite negative, such as a branch that should stay locked.
    const uncertain=new Set(verifyInST.map(row=>row.entry));
    const expected=(entry:Entry,active:boolean)=>({id:entry.id,name:entry.comment || String(entry.id),active});
    const activated=selected.filter(hit=>!uncertain.has(hit.entry)).map(hit=>expected(hit.entry,true));
    const absent=activated.length?undefined:skipped.find(hit=>!uncertain.has(hit.entry));
    const turn:Turn={bookId:book?.id ?? null,inputCount:messages.length,budget,scanDepth,recursion,contextWindow,storyScene,
      expectations:absent?[expected(absent.entry,false)]:activated};
    return {...turn,assembled,modelMessages,storyChoices,...(support && {sampling:support.wireSampling})};
  }
  type Built = ReturnType<typeof buildTurn>;
  function inspect(built:Built):Inspection {
    const {byCategory,totalTokens,contextWindow,overLimit,simulation}=built.assembled;
    const verify=new Map(simulation.verifyInST.map(row=>[row.entry,row.reasons]));
    const sent=new Set(built.assembled.blocks.filter(b=>b.included).map(b=>b.id));
    const unused=new Set(built.assembled.outlets.filter(o=>!o.references.some(id=>sent.has(id))).map(o=>o.name));
    const omitted=new Map(built.assembled.blocks.filter(b=>!b.included && b.source.field==='entry')
      .map(b=>[app.TAStore.idKey(b.source.itemId),b.omittedReason]));
    const row=({entry,reason,hits,secondary,activation,cost}:Hit,active:boolean):Evidence=>({
      id:entry.id,name:entry.comment || String(entry.id),kind:active?(entry.constant?'constant':'triggered'):'skipped',
      reason:reason || activation || (!active?'规则未满足':entry.constant?'常驻生效':'命中关键词'),
      hits:[...(hits || []),...(secondary || [])],verify:verify.get(entry) || [],tokens:cost,
    });
    // A trigger may consume budget without adding text to the final messages.
    const selected=simulation.selected.map(hit=>{
      const entry=hit.entry;
      const reason=entry.position==='outlet' && entry.outletName && unused.has(entry.outletName)
        ? 'assembler.unused' : omitted.get(app.TAStore.idKey(entry.id));
      return reason ? row({...hit,reason},false) : row(hit,true);
    });
    return {bookId:built.bookId,modelMessages:built.modelMessages,byCategory,totalTokens,contextWindow,overLimit,budgetUsed:simulation.budgetUsed,limit:simulation.limit,
      entries:[...selected,...simulation.skipped.map(hit=>row(hit,false))]};
  }
  // Keep original greeting indices, including blanks, and the book actually
  // used by a saved turn even when the next turn selects another book.
  function editTarget(session:Session,choice:string,inspection?:Inspection){
    if(choice==='card' && validId(session.cardId))return {kind:'character',id:session.cardId,field:'name'};
    if(choice==='book' && validId(session.bookId))return {kind:'book',id:session.bookId,field:'name'};
    if(choice.startsWith('entry:') && validId(choice.slice(6))){
      const parentId=inspection?.bookId ?? session.bookId;
      if(validId(parentId))return {kind:'entry',parentId,id:choice.slice(6),field:'content'};
    }else if(validId(session.cardId)){
      const id=session.cardId;
      if(choice==='opening')return session.greetingIndex
        ? {kind:'character',id,field:'alternate_greetings',index:session.greetingIndex-1}
        : {kind:'character',id,field:'first_mes'};
      if(['description','personality','scenario'].includes(choice))return {kind:'character',id,field:choice};
    }
    throw Error('playtest.missing');
  }
  function finishTurn(session:Session,built:Built,text:string,reasoning='',inspection=inspect(built)):Session {
    if(!text.trim() || built.inputCount!==session.messages.length)throw Error('playtest.stale');
    const {bookId,inputCount,budget,scanDepth,recursion,contextWindow,storyScene,expectations}=built;
    return {...session,messages:[...session.messages,{role:'assistant',content:text,...(reasoning?{reasoning}:{})}],
      turns:[...session.turns,{bookId,inputCount,budget,scanDepth,recursion,contextWindow,storyScene,expectations}],lastInspection:inspection};
  }
  function before(session:Session,index:number):Session {
    const turns=session.turns.filter(turn=>turn.inputCount<index);
    return {...session,messages:session.messages.slice(0,index),turns,storyChoices:session.storyChoices.filter(c=>c.index<index),
      lastInspection:turns.length===session.turns.length?session.lastInspection:undefined};
  }
  function regenerateState(session:Session):Session {
    const index=session.messages.length-1,last=session.messages[index];
    if(last?.role==='user')return session;
    if(last?.role!=='assistant' || last.greeting || session.messages[index-1]?.role!=='user')throw Error('playtest.noReply');
    return before(session,index);
  }
  function latestSwipe(session:Session):Swipe {
    const index=session.messages.length-1,reply=session.messages[index],turn=session.turns.at(-1);
    if(reply?.role!=='assistant' || reply.greeting)throw Error('playtest.noReply');
    // Editing a reply drops its request snapshot. Never borrow an earlier turn's evidence.
    return {content:reply.content,...(reply.reasoning!==undefined?{reasoning:reply.reasoning}:{}),
      ...(turn?.inputCount===index?{turn,inspection:session.lastInspection}:{})};
  }
  function addSwipe(session:Session,built:Built,text:string,reasoning='',inspection=inspect(built)):Session {
    const previous=session.messages.at(-1)?.swipes ?? [latestSwipe(session)];
    const next=finishTurn(regenerateState(session),built,text,reasoning,inspection);
    const swipes=[...previous,latestSwipe(next)];
    return {...next,messages:[...next.messages.slice(0,-1),{...next.messages.at(-1)!,swipes,swipeIndex:previous.length}]};
  }
  function selectSwipe(session:Session,index:number,swipeIndex:number):Session {
    const message=session.messages[index],swipes=message?.swipes,selected=swipes?.[swipeIndex];
    if(!integer(index) || !integer(swipeIndex) || !message || !selected)throw Error('playtest.stale');
    if(message.swipeIndex===swipeIndex)return session;
    // As with editing, later requests depended on the replaced answer.
    const base=before(session,index),{turn,inspection,content,reasoning}=selected;
    return {...base,messages:[...base.messages,{role:'assistant',content,...(reasoning!==undefined?{reasoning}:{}),swipes,swipeIndex}],
      turns:turn?[...base.turns,turn]:base.turns,lastInspection:inspection};
  }
  function markCaseSaved(session:Session,id:Id):Session {
    const turn=session.turns.at(-1);
    if(!turn || !session.lastInspection || !validId(id))throw Error('playtest.stale');
    const saved={...turn,savedId:id};
    const messages=session.messages.map((message,index)=>index===turn.inputCount && message.swipes ?
      {...message,swipes:message.swipes.map((candidate,i)=>i===message.swipeIndex?{...candidate,turn:saved}:candidate)}:message);
    return {...session,messages,turns:[...session.turns.slice(0,-1),saved]};
  }
  type ExampleOptions = {card?:Card;persona?:Persona|null;user?:string;assistant?:string};
  function previewExample(session:Session,index:number,options:ExampleOptions={}) {
    const player=session.messages[index-1],reply=session.messages[index];
    if(!validId(session.cardId) || !integer(index) || player?.role!=='user' || reply?.role!=='assistant' ||
        reply.greeting || !player.content.trim() || !reply.content.trim())throw Error('playtest.stale');
    const user=options.user ?? player.content,assistant=options.assistant ?? reply.content;
    const block='<START>\n{{user}}: '+user+'\n{{char}}: '+assistant;
    // Send the same pair through the example parser and literal history. Both
    // paths expand speaker macros, but only examples may split a message.
    const messages:WireMessage[]=[{role:'user',content:user},{role:'assistant',content:assistant}];
    const {blocks}=app.TAContextAssembler.assemble({...session,book:null,preset:null,persona:options.persona ?? null,
      card:{id:session.cardId,name:options.card?.name,mes_example:block},messages});
    const turns=(slot:string)=>blocks.filter(b=>b.slot===slot && b.included).map(b=>({role:b.role,content:b.text.replaceAll('\r\n','\n')}));
    const parsed=turns('examples'),safe=parsed.length===2 && app.TAStore.sameValue(parsed,turns('history'));
    return {block,parsed,safe};
  }
  function appendExample(session:Session,index:number,previous='',options:ExampleOptions={}):string {
    const {block,safe}=previewExample(session,index,options);
    if(!safe)throw Error('playtest.exampleSplit');
    const separator=previous && !previous.endsWith('\n')?'\n':'';
    return previous+separator+block;
  }
  function editMessage(session:Session,index:number,text:string):Session {
    const original=session.messages[index];
    if(!integer(index) || !original || !text.trim())throw Error('playtest.empty');
    if(text===original.content)return session;
    const next=before(session,index);
    return {...next,messages:[...next.messages,{role:original.role,content:text,...(original.greeting?{greeting:true}:{})}]};
  }
  function toDialogueTest(session:Session,turn:Turn,book:Book,uid:(prefix:string)=>Id) {
    if(!book || !app.TAStore.sameId(book.id,turn.bookId) || !integer(turn.inputCount) || turn.inputCount>session.messages.length)
      throw Error('playtest.stale');
    const input=session.messages.slice(0,turn.inputCount),dialogue=input.map(m=>m.content).join('\n');
    if(!dialogue.trim())throw Error('playtest.empty');
    const sample=input.slice().reverse().find(m=>m.role==='user') ?? input[input.length-1]!;
    const expectations=turn.expectations.map(row=>{
      const entry=app.TAStore.byId(book.entries,row.id);if(!entry)throw Error('playtest.stale');
      return {...row,id:entry.id};
    });
    return {id:uid('case'),bookId:book.id,name:[book.name,sample.content.trim().split(/\r?\n/)[0]?.slice(0,60)].filter(Boolean).join(' · '),
      dialogue,budget:turn.budget,scanDepth:turn.scanDepth,recursion:turn.recursion,expectations,
      ...(turn.storyScene?{storyScene:turn.storyScene}:{})};
  }
  const object=(v:unknown):v is Record<string,unknown>=>v!==null && typeof v==='object' && !Array.isArray(v);
  const message=(v:unknown)=>object(v) && typeof v.role==='string' && ['system','user','assistant'].includes(v.role) && typeof v.content==='string';
  const textList=(v:unknown)=>Array.isArray(v) && v.every(x=>typeof x==='string');
  const controlValues=(v:Record<string,unknown>)=>integer(v.budget) && integer(v.scanDepth) && v.scanDepth<=1000 &&
    typeof v.recursion==='boolean' && integer(v.contextWindow) && v.contextWindow>0;
  const isMarker=(v:unknown)=>object(v) && v.version===1 && typeof v.ruleId==='string' && typeof v.text==='string' &&
    (v.choice==='reveal' || v.choice==='alternative');
  function isScene(v:unknown) {
    return object(v) && v.version===1 && typeof v.speaker==='string' && Array.isArray(v.lengths) && v.lengths.every(integer) &&
      Array.isArray(v.events) && v.events.every(e=>object(e) && integer(e.index) && isMarker(e.marker));
  }
  function isInspection(v:unknown) {
    return object(v) && (v.bookId==null || validId(v.bookId)) &&
      [v.totalTokens,v.contextWindow,v.budgetUsed,v.limit].every(integer) && typeof v.overLimit==='boolean' &&
      Array.isArray(v.modelMessages) && v.modelMessages.every(message) && object(v.byCategory) &&
      Object.values(v.byCategory).every(s=>object(s) && integer(s.tokens) && typeof s.share==='number' && Number.isFinite(s.share)) &&
      Array.isArray(v.entries) && v.entries.every(e=>object(e) && validId(e.id) && typeof e.name==='string' &&
        (e.tokens===undefined || integer(e.tokens)) && ['constant','triggered','skipped'].includes(String(e.kind)) &&
        typeof e.reason==='string' && textList(e.hits) && textList(e.verify));
  }
  function isTurn(t:unknown,count:number):t is Turn {
    return object(t) && controlValues(t) && (t.bookId===null || validId(t.bookId)) &&
      integer(t.inputCount) && t.inputCount<count && (t.storyScene===undefined || isScene(t.storyScene)) &&
      (t.savedId===undefined || validId(t.savedId)) && Array.isArray(t.expectations) &&
      t.expectations.every(e=>object(e) && validId(e.id) && typeof e.name==='string' && typeof e.active==='boolean');
  }
  function validSwipes(m:Record<string,unknown>,index:number,previous:unknown,turn:Turn|undefined) {
    if(m.swipes===undefined)return m.swipeIndex===undefined;
    if(m.role!=='assistant' || m.greeting || !object(previous) || previous.role!=='user' ||
        !Array.isArray(m.swipes) || m.swipes.length<2 || !integer(m.swipeIndex) || m.swipeIndex>=m.swipes.length)return false;
    const selected=m.swipes[m.swipeIndex];
    return m.swipes.every((s,i)=>object(s) && typeof s.content==='string' && !!s.content.trim() &&
      (s.reasoning===undefined || typeof s.reasoning==='string') &&
      (s.turn===undefined ? i===0 && s.inspection===undefined :
        isTurn(s.turn,index+1) && s.turn.inputCount===index && (i===0 && s.inspection===undefined || isInspection(s.inspection)))) &&
      selected.content===m.content && selected.reasoning===m.reasoning && app.TAStore.sameValue(selected.turn,turn);
  }
  function validSession(v:unknown):v is Session {
    if(!object(v) || v.version!==1 || !controlValues(v) || !integer(v.greetingIndex) || typeof v.manualBook!=='boolean' ||
        (v.presetKind!==undefined && (typeof v.presetKind!=='string' || !['none','legacy','native'].includes(v.presetKind))) ||
        (v.scopeId!=null && !validId(v.scopeId)) || (v.trigger!==undefined && typeof v.trigger!=='string') ||
        ![v.cardId,v.bookId,v.personaId,v.presetId].every(id=>id===null || validId(id)) ||
        !Array.isArray(v.messages) || !Array.isArray(v.turns))return false;
    const count=v.messages.length,turns=new Map<number,Turn>();
    let last=-1;
    for(const turn of v.turns){
      if(!isTurn(turn,count) || turn.inputCount<=last)return false;
      last=turn.inputCount;
      const reply=v.messages[last];
      if(!object(reply) || reply.role!=='assistant' || reply.greeting)return false;
      turns.set(turn.inputCount,turn);
    }
    if(v.lastInspection!==undefined){
      if(last<0 || !isInspection(v.lastInspection))return false;
      const reply=v.messages[last];
      if(Array.isArray(reply.swipes) && !app.TAStore.sameValue(reply.swipes[reply.swipeIndex]?.inspection,v.lastInspection))return false;
    }
    return v.messages.every((m,i,rows)=>message(m) && (m.reasoning===undefined || typeof m.reasoning==='string') &&
        validSwipes(m,i,rows[i-1],turns.get(i))) &&
      Array.isArray(v.storyChoices) && v.storyChoices.every(c=>object(c) && integer(c.index) && c.index<count &&
        validId(c.bookId) && validId(c.entryId) && isMarker(c.marker));
  }
  Object.assign(globalThis,{TAPlaytest:{safeExpression,expressionRows,expressionMatcher,stickerScript,stickerBranches,stickerDocument,
    greetingsOf,createSession,appendUser,branches,chooseStory,buildTurn,inspect,editTarget,finishTurn,
    regenerateState,addSwipe,selectSwipe,markCaseSaved,previewExample,appendExample,editMessage,toDialogueTest,validSession}});
})();
