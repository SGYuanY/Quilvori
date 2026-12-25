// The portable part of a character session. Object IDs identify creative
// slots, never library records. Only boundWorks can address an adopted work.
interface FirstCardState {
  version:1;
  step:'brief'|'clarify'|'draft'|'revise'|'playtest'|'delivery';
  source:'blank'|'sample'|'idea';
  brief:{
    genre:string; tone:string; player:string;
    characters:{id:string|number;name:string;role:string}[];
    locations:{id:string|number;name:string;keywords:string[];entryId:string|number}[];
    limitations:('variables'|'inventory'|'dice'|'staging')[];
  };
  lockedQuotes:{slot:string;text:string}[];
  clarifications:{question:string;recommendation:string;answer:string;skipped:boolean}[];
  openings:{id:string|number;slot:string;label:string;revision:string|null}[];
  budget:{maxRequests:number;usedRequests:number;outcomeUnknown:boolean};
  delivery:{generated:boolean;adopted:boolean;exported:boolean;stVerified:boolean};
}

(() => {
  type Id=string|number;
  type Row=Record<string,unknown>;
  type Person={name:string;role:string};
  type Place={name:string;keywords:string[]};
  type Brief={genre:string;tone:string;player:string;characters:Person[];locations:Place[];
    limitations:FirstCardState['brief']['limitations'];clarifications:{question:string;recommendation:string}[]};
  type Card={name:string;description:string;personality:string;scenario:string;first_mes:string;alternate_greetings:string[]};
  type Entry={comment:string;content:string;keys:string[]};
  type Candidate={character:Card;world:{name:string;entries:Entry[]}};
  type Work={id:Id;lockedFields?:string[];createdAt?:string;updatedAt?:string};
  type Book={name:string;entries:(Entry & {id:Id;locked?:boolean})[]};
  type Library={characters:(Work & Partial<Card>)[];worldBooks:(Work & Partial<Book>)[]};
  type Plan<T>={id:string;batchId:string;task:string;scope:string;createdAt:string;locked?:boolean;
    draftRevision?:string;draftSaveError?:string;lockedFields?:string[];lockedEntryIds?:Id[];
    operations:[{key:string;kind:string;path:string[];value:T & Work;applied?:boolean;rejected?:boolean}]};
  type Draft={batchId:string;firstCard:FirstCardState;plans:[
    Plan<Card> & {result:{character:Card}},Plan<Book> & {result:{world:Candidate['world']}}]};
  type Options={batchId?:Id;source?:FirstCardState['source'];idea?:string;maxRequests?:number;
    lockedQuotes?:FirstCardState['lockedQuotes'];createdAt?:string};
  type Context=Options & {library?:Library;firstCard?:FirstCardState;draft?:Draft;target?:Row};
  const root=globalThis as unknown as {
    TAStore:{uid(prefix:string):string;idKey(value:unknown):string|undefined;sameId(a:unknown,b:unknown):boolean;
      byId<T extends {id:Id}>(list:T[],id:unknown):T|null;emptyLibrary():Library};
    NIJANAI:{proposal(lib:Library,task:'create:character',result:{character:Card},context:Row):Plan<Card>;
      proposal(lib:Library,task:'create:world',result:{world:Candidate['world']},context:Row):Plan<Book>;
      validate(task:string,raw:unknown,context:Context):unknown};
    TAI18n?:{t(key:string):string;add?(entries:Record<string,Record<string,string>>):void};
    structuredClone<T>(input:T):T;
  };
  const store=()=>root.TAStore;
  const warning='目前只能生成故事草稿，变量、库存、掷骰和演出不会自动运行。';
  const exhausted='本轮请求次数已用完，可以继续手动编辑。',unknown='上次请求结果未知，已暂停自动重试。';
  root.TAI18n?.add?.({[warning]:{
    zh:warning,en:'This creates a story draft only. Variables, inventory, dice rolls and stage effects will not run automatically.',
    ja:'現在は物語の下書きのみ作成します。変数、所持品、ダイスロール、演出は自動で動作しません。',
    ru:'Создаётся только черновик истории. Переменные, инвентарь, броски кубиков и сценические эффекты не работают автоматически.',
    ko:'현재는 이야기 초안만 만듭니다. 변수, 소지품, 주사위 굴림, 연출은 자동으로 실행되지 않습니다.',
    th:'ตอนนี้สร้างได้เฉพาะร่างเรื่อง ตัวแปร คลังสิ่งของ การทอยลูกเต๋า และเอฟเฟกต์ฉากจะไม่ทำงานอัตโนมัติ',
  },[exhausted]:{
    zh:exhausted,en:'This round has reached its request limit. You can keep editing by hand.',
    ja:'今回のリクエスト回数が上限に達しました。手動で編集を続けられます。',
    ru:'Лимит запросов на этот раунд исчерпан. Можно продолжить правку вручную.',
    ko:'이번 요청 횟수를 모두 사용했습니다. 직접 편집은 계속할 수 있습니다.',
    th:'ใช้จำนวนคำขอของรอบนี้ครบแล้ว คุณยังแก้ไขด้วยตนเองได้',
  },[unknown]:{
    zh:unknown,en:'The last request has an unknown outcome. Automatic retries are paused.',
    ja:'前回のリクエスト結果が不明なため、自動再試行を停止しました。',
    ru:'Результат последнего запроса неизвестен. Автоматические повторы приостановлены.',
    ko:'지난 요청의 결과를 알 수 없어 자동 재시도를 중지했습니다.',
    th:'ไม่ทราบผลของคำขอล่าสุด จึงหยุดลองใหม่อัตโนมัติไว้ชั่วคราว',
  }});
  function check(ok:unknown,code='invalid-result'):asserts ok {
    if(!ok)throw Object.assign(Error(code==='budget'?exhausted:code==='outcome-unknown'?unknown:code==='invalid-session'?'创作会话格式无效。':
      code==='stale'?'原稿在预览后发生了变化，请重新生成建议。':
      code==='locked'?'只读锁已开启':'模型没有返回有效的结果对象。'),{code});
  }
  const text=(v:unknown):v is string=>typeof v==='string' && !/[\u0000\ufffd\ud800-\udfff]|data\s*:\s*image\/[^,]*;\s*base64\s*,/iu.test(v);
  const filled=(v:unknown):v is string=>text(v) && !!v.trim();
  const key=(v:unknown):v is Id=>store().idKey(v)!==undefined && (typeof v==='number' || filled(v) && !/^draftrev_/i.test(v));
  const array=(v:unknown):v is unknown[]=>Array.isArray(v);
  const distinct=(list:unknown[])=>new Set(list.map(store().idKey)).size===list.length;
  const shape=(v:unknown,keys:string):v is Row=>!!v && typeof v==='object' && !array(v) &&
    keys.split(' ').length===Object.keys(v).length && keys.split(' ').every(k=>Object.hasOwn(v,k));
  const fields=['description','personality','scenario'] as const;
  const slot=(index:number)=>index===0?'first_mes':'alternate_greetings['+(index-1)+']';
  const limits={
    variables:/变量|變量|变数|變數|変数|переменн|변수|ตัวแปร|\b(?:variables?|mvu)\b/i,
    inventory:/库存|背包|物品栏|庫存|物品欄|所持品|インベントリ|инвентар|인벤토리|소지품|คลังสิ่งของ|\binventory\b/i,
    dice:/掷骰|擲骰|骰子|投骰|ダイス|サイコロ|бросок кубик|броски кубик|주사위|ลูกเต๋า|\b(?:dice|roll a die|d20)\b/i,
    staging:/演出|立绘|立繪|分镜|分鏡|立ち絵|сценическ|무대 효과|연출|เอฟเฟกต์ฉาก|\b(?:cg|galgame|staging|stage effects)\b/i,
  };
  const fold=(word:string)=>word.trim().toLowerCase();
  function projection(v:Row,saved:boolean){
    return filled(v.genre) && filled(v.tone) && filled(v.player) &&
      array(v.characters) && v.characters.length>0 && v.characters.every(person=>
        shape(person,saved?'id name role':'name role') && filled(person.name) && filled(person.role) && (!saved || key(person.id))) &&
      array(v.locations) && v.locations.length===2 && v.locations.every((place):place is Place=>
        shape(place,saved?'id name keywords entryId':'name keywords') && filled(place.name) &&
        array(place.keywords) && place.keywords.length>0 && place.keywords.every(filled) &&
        (!saved || key(place.id) && key(place.entryId))) &&
      distinct(v.locations.flatMap(place=>place.keywords.map(fold))) &&
      array(v.limitations) && v.limitations.every(item=>text(item) && Object.hasOwn(limits,item)) && distinct(v.limitations);
  }
  function questions(value:unknown,saved:boolean){
    return array(value) && value.length<=3 && value.every(q=>shape(q,saved?'question recommendation answer skipped':'question recommendation') &&
      filled(q.question) && filled(q.recommendation) && (!saved || text(q.answer) && typeof q.skipped==='boolean'));
  }
  // A compact change detector over the exact UTF-16 text, independent of
  // timestamps, draft shelf tokens, locale and the IndexedDB owner.
  function revision(value:string){
    let a=2166136261,b=5381;
    for(let i=0;i<value.length;i++){
      const unit=value.charCodeAt(i);
      a=Math.imul(a^unit,16777619);b=Math.imul(b,33)^unit;
    }
    return [value.length,a>>>0,b>>>0].map(n=>n.toString(36)).join('-');
  }
  function openingsChanged(state:FirstCardState,card:Partial<Card>){
    const greetings=[card.first_mes,...card.alternate_greetings ?? []];
    return state.openings.length!==greetings.length || state.openings.some((o,i)=>o.revision!==revision(greetings[i] ?? ''));
  }
  function keywordPreview(entry:Partial<Entry> & {enabled?:boolean},text=''){
    const opening=text.toLowerCase();
    const keys=(entry.keys ?? []).map(k=>k.trim()).filter(Boolean);
    return {keys,hits:entry.enabled===false?[]:keys.filter(k=>opening.includes(k.toLowerCase()))};
  }
  function normalize(value:unknown):FirstCardState{
    const invalid='invalid-session';
    check(shape(value,'version step source brief lockedQuotes clarifications openings budget delivery') &&
      value.version===1 && text(value.step) && ['brief','clarify','draft','revise','playtest','delivery'].includes(value.step) &&
      text(value.source) && ['blank','sample','idea'].includes(value.source) &&
      shape(value.brief,'genre tone player characters locations limitations') && projection(value.brief,true) &&
      questions(value.clarifications,true),invalid);
    const {openings,budget,delivery}=value;
    check(shape(budget,'maxRequests usedRequests outcomeUnknown') && typeof budget.maxRequests==='number' &&
      Number.isSafeInteger(budget.maxRequests) && typeof budget.usedRequests==='number' && Number.isSafeInteger(budget.usedRequests) &&
      budget.usedRequests>=0 && budget.usedRequests<=budget.maxRequests && typeof budget.outcomeUnknown==='boolean',invalid);
    check(shape(delivery,'generated adopted exported stVerified') && Object.values(delivery).every(flag=>typeof flag==='boolean') &&
      (!delivery.stVerified || delivery.exported) && (!delivery.exported || delivery.adopted) && (!delivery.adopted || delivery.generated),invalid);
    check(array(openings) && openings.length>=2 && openings.every((o,i)=>shape(o,'id slot label revision') &&
      key(o.id) && o.slot===slot(i) && filled(o.label) && (o.revision===null?!delivery.adopted:
        text(o.revision) && /^[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$/.test(o.revision))),invalid);
    const state=value as unknown as FirstCardState;
    check(distinct([...state.brief.characters.map(p=>p.id),...state.brief.locations.flatMap(p=>[p.id,p.entryId]),
      ...state.openings.map(o=>o.id)]),invalid);
    const slots=new Set<string>([...fields,...state.openings.map(o=>o.slot),'entries[0].content','entries[1].content']);
    check(array(value.lockedQuotes) && value.lockedQuotes.every(q=>shape(q,'slot text') && text(q.slot) && slots.has(q.slot) && filled(q.text)),invalid);
    return root.structuredClone(state);
  }
  function project(value:unknown,options:Context={}){
    check(shape(value,'genre tone player characters locations limitations clarifications') &&
      projection(value,false) && questions(value.clarifications,false));
    const {genre,tone,player,characters,locations,limitations,clarifications}=value as unknown as Brief;
    const prior=options.firstCard && normalize(options.firstCard);
    check(!prior?.delivery.generated,'stale');
    const namespace=store().idKey(options.batchId ?? store().uid('first'));
    check(namespace && key(namespace));
    const local=(kind:string,i:number)=>namespace+':'+kind+':'+i;
    const detected=Object.keys(limits).filter(k=>limits[k as keyof typeof limits].test(options.idea ?? ''));
    return normalize({version:1,source:options.source ?? prior?.source ?? 'idea',step:clarifications.length?'clarify':'draft',
      brief:{genre,tone,player,limitations:[...new Set([...limitations,...detected])],
        characters:characters.map((p,i)=>({...p,id:prior?.brief.characters[i]?.id ?? local('person',i)})),
        locations:locations.map((p,i)=>({...p,id:prior?.brief.locations[i]?.id ?? local('place',i),
          entryId:prior?.brief.locations[i]?.entryId ?? local('entry',i)}))},
      lockedQuotes:prior?.lockedQuotes ?? options.lockedQuotes ?? [],clarifications:clarifications.map(q=>({...q,answer:'',skipped:false})),
      openings:locations.map((p,i)=>({id:prior?.openings[i]?.id ?? local('opening',i),slot:slot(i),label:p.name,revision:null})),
      budget:prior?.budget ?? {maxRequests:options.maxRequests ?? 3,usedRequests:0,outcomeUnknown:false},
      delivery:{generated:false,adopted:false,exported:false,stVerified:false}});
  }
  function detach(state:FirstCardState,lostCard=true){
    const next=normalize(state);
    if(lostCard)for(const o of next.openings)o.revision=null;
    Object.assign(next.delivery,{adopted:false,exported:false,stVerified:false});
    return next;
  }
  function indexOpenings(state:FirstCardState,card:Partial<Card>){
    const texts=[card.first_mes,...card.alternate_greetings ?? []];
    state.openings.forEach((o,i)=>{o.revision=filled(texts[i])?revision(texts[i]):null;});
  }
  function bind(state:FirstCardState,bound:{characterId:Id|null;bookId:Id|null},library:Library,adopted:boolean){
    const card=store().byId(library.characters,bound.characterId),book=store().byId(library.worldBooks,bound.bookId);
    const next=detach(state,false);
    if(card)indexOpenings(next,card);
    next.delivery.adopted=!!(adopted && card && book && next.delivery.generated && next.openings.every(o=>o.revision));
    return next;
  }
  function locks(state:FirstCardState,card:Card,source:Entry[]|Book){
    const values=new Map<string,string>(fields.map(field=>[field,card[field]]));
    values.set(slot(0),card.first_mes);
    card.alternate_greetings.forEach((v,i)=>values.set(slot(i+1),v));
    state.brief.locations.forEach(({entryId},i)=>{
      const entry=Array.isArray(source)?source[i]:store().byId(source.entries,entryId);
      if(entry)values.set('entries['+i+'].content',entry.content);
    });
    for(const quote of state.lockedQuotes)check(values.get(quote.slot)?.includes(quote.text),'locked');
  }
  // Verify the add operations, not the cached model reply. A manual edit
  // can change a keyword, so only generation uses candidate().
  function verifyDraft(value:FirstCardState,plans:Draft['plans']){
    const state=normalize(value);
    check(state.delivery.generated && !state.delivery.adopted && plans.length===2,'stale');
    const actor=plans.find(p=>p.task==='create:character'),world=plans.find(p=>p.task==='create:world');
    check(actor && world && store().sameId(actor.batchId,world.batchId),'stale');
    for(const plan of [actor,world]){
      const op=plan.operations?.[0];
      check(plan.operations?.length===1 && op?.kind==='add' && !op.applied && !op.rejected && op.path?.length===1 &&
        op.path?.[0]===(plan===actor?'characters':'worldBooks') && key(op.value?.id),'stale');
    }
    const card=actor.operations[0].value as Card,book=world.operations[0].value as Book;
    check(Array.isArray(card.alternate_greetings) && Array.isArray(book.entries),'stale');
    const greetings=[card.first_mes,...card.alternate_greetings];
    check(greetings.length===state.openings.length && state.openings.every((o,i)=>o.revision!==null && filled(greetings[i]) &&
      revision(greetings[i]!)===o.revision),'stale');
    check(state.brief.locations.every(p=>store().byId(book.entries,p.entryId)),'stale');
    locks(state,card,book);
    return true;
  }
  function candidate(value:unknown,state:FirstCardState):asserts value is Candidate{
    check(shape(value,'character world') && shape(value.character,'name description personality scenario first_mes alternate_greetings') &&
      shape(value.world,'name entries') && filled(value.world.name));
    const {character:card,world}=value;
    check(filled(card.name) && fields.every(field=>filled(card[field])) && filled(card.first_mes) &&
      array(card.alternate_greetings) && card.alternate_greetings.length===1 && card.alternate_greetings.every(filled) &&
      array(world.entries) && world.entries.length===2 && state.openings.length===2);
    const greetings=[card.first_mes,...card.alternate_greetings].map(text=>text.toLowerCase());
    world.entries.forEach((e,i)=>{
      check(shape(e,'comment content keys') && filled(e.comment) && filled(e.content) &&
        array(e.keys) && e.keys.length>0 && e.keys.every(filled));
      const allowed=new Set(state.brief.locations[i]!.keywords.map(fold)),keys=e.keys.map(fold);
      check(keys.every(k=>allowed.has(k) && !greetings[1-i]!.includes(k)) && keys.some(k=>greetings[i]!.includes(k)));
    });
    locks(state,card as unknown as Card,world.entries as Entry[]);
  }
  function identify(library:Library,draft:Draft,createdAt:string,entryIds?:Map<string,Id>){
    const {batchId,firstCard,plans}=draft;
    plans.forEach((plan,i)=>{
      const kind=i?'world':'character';
      const op=plan.operations[0],work=op.value;
      const prefix=batchId+':'+kind;
      work.id=prefix+':work';op.key=prefix+':add';
      check(!store().byId(i?library.worldBooks:library.characters,work.id),'stale');
      if('entries' in work){
        work.entries.forEach((entry,n)=>{
          const key=store().idKey(entry.id)!;
          entry.id=entryIds ? entryIds.get(key) ?? store().uid('entry') : firstCard.brief.locations[n]!.entryId;
          entryIds?.set(key,entry.id);
        });
        if(entryIds && plan.lockedEntryIds)plan.lockedEntryIds=plan.lockedEntryIds.map(id=>entryIds.get(store().idKey(id)!) ?? id);
      }
      else work.createdAt=work.updatedAt=createdAt;
      Object.assign(plan,{id:prefix+':plan',batchId,createdAt,scope:'create:'+batchId+':'+kind});
    });
    indexOpenings(firstCard,plans[0].operations[0].value);
    firstCard.step='revise';firstCard.delivery.generated=true;
    return draft;
  }
  function build(library:Library,initial:FirstCardState,value:unknown,options:Options={}):Draft{
    const firstCard=normalize(initial);
    check(!firstCard.delivery.adopted,'stale');
    candidate(value,firstCard);
    const batchId=store().idKey(options.batchId ?? firstCard.openings[0]!.id);
    check(batchId && key(batchId));
    const card={character:root.structuredClone(value.character)},world={world:root.structuredClone(value.world)};
    const creationInput={brief:options.idea ?? '',modules:['character','world'],
      questions:firstCard.clarifications.map(q=>q.question),
      answers:firstCard.clarifications.map(q=>({question:q.question,answer:q.skipped?q.recommendation:q.answer}))};
    const plans:Draft['plans']=[
      Object.assign(root.NIJANAI.proposal(library,'create:character',card,creationInput),{result:card,creationInput}),
      Object.assign(root.NIJANAI.proposal(library,'create:world',world,creationInput),{result:world,creationInput:root.structuredClone(creationInput)}),
    ];
    return identify(library,{batchId,firstCard,plans},options.createdAt ?? plans[0].createdAt);
  }
  // Fork only a pending draft. An adopted preview is no longer authoritative.
  function saveAs(library:Library,draft:Draft){
    const next=root.structuredClone(draft),state=next.firstCard=normalize(next.firstCard);
    check(!state.delivery.adopted && next.plans.every(p=>!p.operations[0].applied),'stale');
    const [actor,book]=next.plans;
    locks(state,actor.operations[0].value,book.operations[0].value);
    next.batchId=store().uid('first');
    for(const plan of next.plans){delete plan.draftRevision;delete plan.draftSaveError;}
    for(const person of state.brief.characters)person.id=store().uid('person');
    // Library edits may have reordered, removed or added entries. Only the
    // original location IDs carry the two opening/quote associations.
    const entryIds=new Map<string,Id>();
    for(const place of state.brief.locations){
      const id=store().uid('entry');
      entryIds.set(store().idKey(place.entryId)!,id);
      place.id=store().uid('place');place.entryId=id;
    }
    for(const opening of state.openings)opening.id=store().uid('opening');
    return identify(library,next,new Date().toISOString(),entryIds);
  }
  function revise(draft:Draft,target:Row,value:unknown):Draft{
    check(shape(value,'text') && filled(value.text) && target && typeof target==='object' && 'revision' in target);
    const expected=target.revision;
    const selects=(field:string):boolean=>shape(target,field+' revision');
    const next=root.structuredClone(draft),[actor,book]=next.plans;
    const state=next.firstCard=normalize(next.firstCard),card=actor.operations[0].value,world=book.operations[0].value;
    check(state.delivery.generated && !state.delivery.adopted && !actor.operations[0].applied && !book.operations[0].applied,'stale');
    const current=(text:string)=>check(expected===revision(text),'stale');
    const unlocked=(field:string)=>check(!actor.locked && !actor.lockedFields?.includes(field) && !card.lockedFields?.includes(field),'locked');
    if(selects('openingId')){
      const opening=store().byId(state.openings,target.openingId);
      check(opening && opening.revision===target.revision,'stale');
      const index=state.openings.indexOf(opening);
      unlocked(index?'alternate_greetings':'first_mes');
      if(index===0){
        current(card.first_mes);
        actor.result.character.first_mes=card.first_mes=value.text;
      }else{
        const previous=card.alternate_greetings[index-1];
        check(filled(previous),'stale');current(previous);
        actor.result.character.alternate_greetings[index-1]=card.alternate_greetings[index-1]=value.text;
      }
      opening.revision=revision(value.text);
    }else if(selects('entryId')){
      const entry=store().byId(world.entries,target.entryId);
      check(entry,'stale');
      check(!book.locked && !entry.locked && !book.lockedEntryIds?.some(id=>store().sameId(id,entry.id)),'locked');
      current(entry.content);
      book.result.world.entries[world.entries.indexOf(entry)]!.content=entry.content=value.text;
    }else{
      check(selects('field') && fields.some(f=>f===target.field));
      const field=target.field as typeof fields[number];
      unlocked(field);current(card[field]);
      actor.result.character[field]=card[field]=value.text;
    }
    locks(state,card,world);
    return next;
  }
  function validate(task:string,result:unknown,context:Context={}){
    if(task==='first-card:brief')return project(result,context);
    if(task==='first-card:draft'){
      check(context.firstCard);
      return build(context.library ?? store().emptyLibrary(),context.firstCard,result,context);
    }
    check(task==='first-card:revise' && context.draft && context.target);
    const {draft,firstCard}=context;
    if(firstCard)check(firstCard.openings.length===draft.firstCard.openings.length &&
      firstCard.openings.every((o,i)=>store().sameId(o.id,draft.firstCard.openings[i]?.id) &&
        o.revision===draft.firstCard.openings[i]?.revision),'stale');
    return revise(firstCard?{...draft,firstCard}:draft,context.target,result);
  }
  function extendBudget(state:FirstCardState,extra=3){
    const next=normalize(state),budget=next.budget;
    check(!next.delivery.adopted && budget.usedRequests>=budget.maxRequests,'stale');
    check(Number.isSafeInteger(extra) && extra>0 && extra<=10 && Number.isSafeInteger(budget.maxRequests+extra),'invalid-session');
    budget.maxRequests+=extra;
    return next;
  }
  // One local request slot per wizard. Its identity is deliberately never
  // serialized. A lost response spends a request and requires a user decision.
  function requests(){
    let active:{task:string;stamp:string}|undefined;
    function take(token:unknown,state:FirstCardState){
      check(active && active===token,'stale');
      const {task,stamp}=active;active=undefined;
      check(stamp===revision(JSON.stringify(state)),'stale');
      return task;
    }
    return {
      begin(state:FirstCardState,task:string){
        const next=normalize(state),budget=next.budget;
        check(['first-card:brief','first-card:draft','first-card:revise'].includes(task));
        check(!budget.outcomeUnknown,'outcome-unknown');
        check(budget.usedRequests<budget.maxRequests,'budget');
        budget.usedRequests++;
        const token=active=Object.freeze({task,stamp:revision(JSON.stringify(next))});
        return {token,state:next};
      },
      cancel(){active=undefined;},
      disconnect(token:unknown,state:FirstCardState){
        take(token,state);
        const next=normalize(state);next.budget.outcomeUnknown=true;return next;
      },
      receive(token:unknown,state:FirstCardState,raw:string,context:Context={}){
        const task=take(token,state);
        return root.NIJANAI.validate(task,raw,{...context,firstCard:state});
      },
    };
  }
  const notice=(state:FirstCardState)=>state.brief.limitations.length?root.TAI18n?.t(warning) ?? warning:'';
  Object.assign(globalThis,{TAFirstCard:{normalize,project,build,saveAs,verifyDraft,revise,validate,requests,revision,notice,detach,bind,
    keywordPreview,openingsChanged,extendBudget}});
})();
