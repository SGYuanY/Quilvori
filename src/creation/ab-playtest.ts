// Offline A/B comparison. Only the editor panel can initiate model calls.
(() => {
  type Id = WorkId;
  type Card = LibraryCard & {id:Id; embeddedBookId?:Id|null; source?:{embeddedBookId?:Id|null};
    statusBar?:{version?:number; spec?:unknown; scriptId?:Id}};
  type Book = LibraryBook & {id:Id; entries:LibraryEntry[]};
  type Library = {characters:Card[]; worldBooks:Book[]; personas?:{id:Id}[]; promptPresets?:{id:Id}[]};
  type Selection = {cardId?:Id|null; bookId?:Id|null; personaId?:Id|null; presetId?:Id|null; greetingIndex?:number;
    budget?:number; scanDepth?:number; recursion?:boolean; contextWindow?:number; tokenProfile?:string};
  type Message = {role:'user'|'assistant'|'system'; content:string};
  type Hit = {entry:LibraryEntry; hits?:string[]; secondary?:string[]; reason?:string};
  type Assembly = {totalTokens:number; contextWindow:number; overLimit:boolean;
    blocks:{category:string;role:string;included:boolean;text:string}[];
    simulation:{selected:Hit[]; skipped:Hit[]; verifyInST:{entry:LibraryEntry; reasons:string[]}[]; budgetUsed:number; limit:number}};
  type Warning = {code:string; level:string; key?:string; label?:string};
  type Status = {values:Record<string,string|number>; stages:Record<string,StatusStage|null>; warnings:Warning[]; found:boolean};
  const app=globalThis as typeof globalThis & {
    TAStore:{byId<T extends {id:Id}>(rows:readonly T[]|undefined,id:unknown):T|null; sameId(a:unknown,b:unknown):boolean;
      sameValue(a:unknown,b:unknown):boolean};
    TAStBundle?:{stickerBook(lib:Library,card:Card|null,book:Book|null):Book|null};
    TAStoryTurn?:{captureScene(trace:{speaker:string;messages:{mes:string;is_user:boolean}[]}):unknown};
    TAContextAssembler:{assemble(input:Selection & {card:Card|null;book:Book|null;messages:Message[];storyScene?:unknown;
      persona:{id:Id}|null;preset:{id:Id}|null}):Assembly; toModelMessages(assembly:Assembly):Message[]};
    TAPlaytest:{greetingsOf(card:Card|null):{index:number;text:string}[]};
    TAStatusAI:{validateManual(raw:unknown):StatusBarSpec};
    TAStatusLive:{inferSpecFromText(text:string):StatusBarSpec|null; fieldKeys(spec:StatusBarSpec):string[];
      analyzeTimeline(messages:Message[],spec:StatusBarSpec):Status[]};
  };

  function resolve<T extends {id:Id}>(rows:T[]|undefined,id?:Id|null) {
    if(id==null || id==='')return null;
    const item=app.TAStore.byId(rows,id);
    if(!item)throw Error('playtest.missing');
    return item;
  }
  const binding=(card:Card|null)=>card?.embeddedBookId ?? card?.source?.embeddedBookId;
  function works(lib:Library,cardId:Id|null,bookId?:Id|null){
    const card=resolve(lib.characters,cardId);
    // Explicit null means the author removed the attachment. Never reattach the A book.
    const book=resolve(lib.worldBooks,bookId===undefined?binding(card):bookId);
    if(!card && !book)throw Error('playtest.missing');
    const effective=app.TAStBundle?.stickerBook(lib,card,book) ?? book;
    return {card,book,cardId:card?.id ?? null,bookId:book?.id ?? null,effective};
  }
  function captureBaseline(lib:Library,cardId:Id|null,bookId?:Id|null) {
    const selected=works(lib,cardId,bookId);
    // Copy the actual authored book even when the simulator suppresses a generated sticker instruction.
    const snapshot=structuredClone({...selected,followCard:bookId===undefined});
    const stack:object[]=[snapshot];
    while(stack.length){
      const item=stack.pop()!;
      if(Object.isFrozen(item))continue;
      Object.freeze(item);
      for(const child of Object.values(item))if(child && typeof child==='object')stack.push(child);
    }
    return snapshot;
  }
  type Baseline=ReturnType<typeof captureBaseline>;

  function assemble(work:ReturnType<typeof works>,lib:Library,settings:Selection,userMessage:string){
    const {card,effective:book}=work;
    const greetings=app.TAPlaytest.greetingsOf(card);
    const greeting=greetings.find(row=>row.index===settings.greetingIndex) ?? greetings[0];
    const messages:Message[]=[];
    if(greeting)messages.push({role:'assistant',content:greeting.text});
    if(userMessage.trim())messages.push({role:'user',content:userMessage});
    const storyScene=app.TAStoryTurn?.captureScene({speaker:card?.name ?? '',
      messages:messages.map(m=>({mes:m.content,is_user:m.role==='user'}))});
    const {budget,scanDepth,recursion,contextWindow,tokenProfile}=settings;
    const assembled=app.TAContextAssembler.assemble({card,book,messages,storyScene,budget,scanDepth,recursion,contextWindow,
      tokenProfile,persona:resolve(lib.personas,settings.personaId),preset:resolve(lib.promptPresets,settings.presetId)});
    const {totalTokens,overLimit,simulation}=assembled;
    const verify=new Map(simulation.verifyInST.map(row=>[row.entry,row.reasons]));
    const evidence=({entry,hits,secondary,reason}:Hit)=>({id:entry.id,name:entry.comment || String(entry.id),
      reason:reason || '',keywords:[...(hits || []),...(secondary || [])],verify:verify.get(entry) ?? []});
    // Read only the assistant's dialogue block after macro and outlet expansion.
    // Examples and depth injections may also have the assistant role.
    const opening=assembled.blocks.find(block=>block.included && block.category==='dialogue' && block.role==='assistant');
    return {cardId:work.cardId,bookId:work.bookId,statusInput:statusInput(card,opening?.text ?? '',true),
      modelMessages:app.TAContextAssembler.toModelMessages(assembled),totalTokens,overLimit,contextWindow:assembled.contextWindow,
      budgetUsed:simulation.budgetUsed,limit:simulation.limit,selected:simulation.selected.map(evidence),skipped:simulation.skipped.map(evidence)};
  }
  // A is frozen. Recheck the current side only, without concatenating role
  // labels into the text or treating unrelated metadata as a prompt change.
  function currentInput(sent:ReturnType<typeof assemble>,lib:Library,selection:Selection,userMessage:string){
    const work=works(lib,selection.cardId ?? null,selection.bookId);
    const now=assemble(work,lib,selection,userMessage);
    const same=app.TAStore.sameValue;
    return same(sent.modelMessages,now.modelMessages) && same(sent.statusInput,now.statusInput);
  }

  // Two linear passes keep a readable changed span even for long, almost identical prompts.
  // Do not split a supplementary Unicode character at either highlight boundary.
  function textDiff(a:string,b:string){
    let start=0,endA=a.length,endB=b.length;
    while(start<endA && start<endB && a[start]===b[start])start++;
    const splits=(s:string,i:number)=>i>0 && i<s.length && /[\uD800-\uDBFF]/.test(s[i-1]!) && /[\uDC00-\uDFFF]/.test(s[i]!);
    if(splits(a,start) || splits(b,start))start--;
    while(endA>start && endB>start && a[endA-1]===b[endB-1]){endA--;endB--;}
    if(splits(a,endA) || splits(b,endB)){endA++;endB++;}
    return {changed:a!==b,prefix:a.slice(0,start),removed:a.slice(start,endA),added:b.slice(start,endB),suffix:a.slice(endA)};
  }
  function compareAssembly(baseline:Baseline,liveLib:Library,selection:Selection={},userMessage=''){
    const {cardId=baseline.cardId,bookId=baseline.followCard?undefined:baseline.bookId}=selection;
    const live=works(liveLib,cardId,bookId);
    const a=assemble(baseline,liveLib,selection,userMessage),b=assemble(live,liveLib,selection,userMessage);
    // Entry IDs are unique only inside a book. A different book can also have entry 0.
    const sameBook=app.TAStore.sameId(baseline.bookId,live.bookId);
    const aIds=new Set(a.selected.map(hit=>String(hit.id))),bIds=new Set(b.selected.map(hit=>String(hit.id)));
    const added=b.selected.filter(hit=>!sameBook || !aIds.has(String(hit.id)));
    const removed=a.selected.filter(hit=>!sameBook || !bIds.has(String(hit.id)));
    const kept=b.selected.filter(hit=>sameBook && aIds.has(String(hit.id)));
    const context=(messages:Message[])=>messages.map(m=>'['+m.role+']\n'+m.content).join('\n\n');
    return {a,b,tokenDelta:b.totalTokens-a.totalTokens,lore:{added,removed,kept,skippedA:a.skipped,skippedB:b.skipped},
      context:textDiff(context(a.modelMessages),context(b.modelMessages))};
  }

  function statusInput(card:Card|null,greeting:string,sent=false){
    const saved=card?.statusBar;
    let spec:StatusBarSpec|null=null;
    if(saved?.spec && (saved.version===undefined || saved.version===1)){
      try{spec=app.TAStatusAI.validateManual(saved.spec);}catch{/* Incompatible metadata remains untouched. */}
    }
    return {greeting,spec:spec ?? app.TAStatusLive.inferSpecFromText(greeting),
      checkLayout:sent || !!greeting || saved?.scriptId!=null};
  }
  type StatusInput=ReturnType<typeof statusInput>;
  function latest(input:StatusInput,reply:string,spec:StatusBarSpec){
    const messages:Message[]=[];
    if(input.greeting)messages.push({role:'assistant',content:input.greeting});
    messages.push({role:'assistant',content:reply});
    const result=app.TAStatusLive.analyzeTimeline(messages,spec).at(-1)!;
    // A detached value comparison with no opening or installed script still
    // exposes renderable, but does not diagnose a nonexistent renderer.
    return input.checkLayout ? result : {...result,warnings:result.warnings.filter(w=>w.code!=='render_mismatch')};
  }
  function compareTurns(left:StatusInput,right:StatusInput,replyA:string,replyB:string){
    const live=app.TAStatusLive,text=textDiff(replyA,replyB);
    const ownA=left.spec ?? live.inferSpecFromText(replyA),ownB=right.spec ?? live.inferSpecFromText(replyB);
    const specA=ownA ?? ownB,specB=ownB ?? ownA;
    if(!specA || !specB)return {text,status:null};
    const a=latest(left,replyA,specA),b=latest(right,replyB,specB);
    const keys=new Set([...live.fieldKeys(specA),...live.fieldKeys(specB)]);
    const fields=Array.from(keys,key=>{
      const valueA=a.values[key],valueB=b.values[key];
      const stageA=a.stages[key]?.label,stageB=b.stages[key]?.label;
      return {key,a:valueA,b:valueB,stageA,stageB,changed:valueA!==valueB || stageA!==stageB};
    });
    const warningKey=(w:Warning)=>JSON.stringify([w.code,w.key,w.level]);
    const difference=(left:Warning[],right:Warning[])=>{
      const other=new Set(right.map(warningKey));
      return left.filter(w=>!other.has(warningKey(w)));
    };
    return {text,status:{a,b,fields,warnings:{added:difference(b.warnings,a.warnings),removed:difference(a.warnings,b.warnings)}}};
  }
  function compareReplies(baselineCard:Card|null,liveCard:Card|null,replyA:string,replyB:string){
    const input=(card:Card|null)=>statusInput(card,app.TAPlaytest.greetingsOf(card)[0]?.text ?? '');
    return compareTurns(input(baselineCard),input(liveCard),replyA,replyB);
  }
  Object.assign(globalThis,{TAAbPlaytest:{captureBaseline,compareAssembly,compareReplies,compareTurns,currentInput}});
})();
