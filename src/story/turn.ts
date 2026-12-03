// Data exchanged by the ST companion. Imported receipts are local, untrusted JSON.
(() => {
  type Row = Record<string, unknown>;
  type Marker = {version:1; ruleId:string; choice:'reveal'|'alternative'; text:string};
  type Message = {name:string; is_user:boolean; mes:string; extra?:{quilvori_story_event:Marker}};
  type Entry = {world:string; uid:string|number; ruleId:string; title:string; status:string;
    choice:'reveal'|'alternative'|null; turn:number|null; activation:string; injection:string; evidence:string; legacyExcerpt?:string; reason?:'budget'};
  type Trace = {format:'quilvori-story-turn'; version:1; origin:'captured'|'reconstructed';
    historyStatus:'captured'|'changed'|'reconstructed'; speaker:string; model:string; turn:number; swipe:number;
    evidenceSource?:'st-world-info-message'; reply:string; messages:Message[]; entries:Entry[]};
  type Scene = {version:1; speaker:string; lengths:number[]; events:{index:number; marker:Marker}[]};
  const record = (v:unknown):v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
  const string = (v:unknown):v is string => typeof v === 'string';
  const index = (v:unknown):v is number => typeof v === 'number' && Number.isSafeInteger(v) && v>=0;
  const invalid = ():never => {throw Error('storyTurn.invalid');};
  const oneOf = (v:unknown, values:string[]):v is string => typeof v==='string' && values.includes(v);
  const app = globalThis as typeof globalThis & {TAStoryRules:{rule(entry:unknown):{id:string}|null}};

  function event(value:unknown, text:string):Marker|undefined {
    if (!record(value) || value.version!==1 || !string(value.ruleId) || !value.ruleId ||
        (value.choice!=='reveal' && value.choice!=='alternative') || value.text!==text || !text) return;
    return {version:1,ruleId:value.ruleId,choice:value.choice,text};
  }
  function message(value:unknown):Message {
    if (!record(value) || !string(value.mes) || !string(value.name) || typeof value.is_user!=='boolean') return invalid();
    const marker=value.is_user && value.is_system!==true && record(value.extra) && event(value.extra.quilvori_story_event,value.mes);
    return {mes:value.mes,name:value.name,is_user:value.is_user,...(marker?{extra:{quilvori_story_event:marker}}:{})};
  }
  function entry(value:unknown,sourced:boolean):Entry {
    if (!record(value) || !string(value.world) || !(string(value.uid)||index(value.uid)) ||
        !string(value.ruleId) || !string(value.title) || !string(value.evidence) ||
        !oneOf(value.status,['locked','eligible','other-speaker','disabled','invalid']) ||
        !oneOf(value.activation,['activated','not-activated','unverified']) ||
        !oneOf(value.injection,['confirmed','not-injected','unverified']) ||
        (value.injection==='confirmed' && (value.activation!=='activated' || value.status!=='eligible' || !value.evidence)) ||
        !(value.choice===null || value.choice==='reveal' || value.choice==='alternative') ||
        !(value.turn===null || index(value.turn) && value.turn>0)) return invalid();
    const legacyClaim = !sourced && value.injection==='confirmed';
    const legacyExcerpt = legacyClaim ? value.evidence : value.legacyExcerpt;
    return {world:value.world,uid:value.uid,ruleId:value.ruleId,title:value.title,status:value.status,
      choice:value.choice,turn:value.turn,activation:value.activation,injection:legacyClaim?'unverified':value.injection,
      evidence:legacyClaim?'':value.evidence,...(string(legacyExcerpt) && legacyExcerpt ? {legacyExcerpt} : {}),
      ...(value.reason==='budget' && value.status==='eligible' && value.activation==='not-activated'?{reason:'budget'}:{})};
  }
  function read(value:unknown):Trace {
    if (!record(value) || value.format!=='quilvori-story-turn' || value.version!==1 ||
        !(value.origin==='captured' || value.origin==='reconstructed') ||
        !(value.historyStatus==='captured' || value.historyStatus==='changed' || value.historyStatus==='reconstructed') ||
        (value.origin==='reconstructed') !== (value.historyStatus==='reconstructed') ||
        !string(value.speaker) || !string(value.model) || !string(value.reply) ||
        !index(value.turn) || value.turn<1 || !index(value.swipe) || !Array.isArray(value.entries) ||
        !Array.isArray(value.messages)) return invalid();
    const sourced=value.origin==='captured' && value.evidenceSource==='st-world-info-message';
    return {format:'quilvori-story-turn',version:1,origin:value.origin,historyStatus:value.historyStatus,
      ...(sourced?{evidenceSource:'st-world-info-message'}:{}),
      speaker:value.speaker,model:value.model,turn:value.turn,swipe:value.swipe,reply:value.reply,
      entries:value.entries.map(row=>entry(row,sourced)),messages:value.messages.map(message)};
  }
  function captureScene(trace:Trace):Scene {
    const events:Scene['events']=[];
    const lengths=trace.messages.map((line,index)=>{
      const marker=line.extra?.quilvori_story_event;
      if (marker) events.push({index,marker:{...marker}});
      return line.mes.length;
    });
    return {version:1,speaker:trace.speaker,lengths,events};
  }
  // The dialogue is already stored in the case. Store message boundaries and
  // explicit actions only. This preserves multiline turns without a second transcript.
  function restoreScene(scene:unknown, dialogue:string) {
    if (!record(scene) || scene.version!==1 || !string(scene.speaker) || !Array.isArray(scene.lengths) ||
        !Array.isArray(scene.events)) return null;
    const messages:{mes:string; is_user?:boolean; extra?:{quilvori_story_event:Marker}}[]=[];
    let offset=0;
    for (const length of scene.lengths) {
      if (!index(length) || (messages.length && dialogue[offset++]!=='\n') || length>dialogue.length-offset) return null;
      messages.push({mes:dialogue.slice(offset,offset+length)});offset+=length;
    }
    if (offset!==dialogue.length) return null;
    for (const item of scene.events) {
      if (!record(item) || !index(item.index)) return null;
      const row=messages[item.index],marker=row && event(item.marker,row.mes);
      if (!row || row.extra || !marker) return null;
      row.is_user=true;
      row.extra={quilvori_story_event:marker};
    }
    return {speaker:scene.speaker,messages};
  }
  type LocalEntry = {id:string|number;comment?:string};
  type Book = {name?:string;entries:LocalEntry[]};
  function matches(trace:Trace,book:Book) {
    const local=new Map<string, LocalEntry|null>(),byId=new Map<string, Entry[]>(),result=new Map<LocalEntry,Entry>();
    for (const entry of book.entries) {
      const id=app.TAStoryRules.rule(entry)?.id;
      if (id) local.set(id,local.has(id)?null:entry);
    }
    for (const entry of trace.entries) {
      const rows=byId.get(entry.ruleId);
      if (rows) rows.push(entry); else byId.set(entry.ruleId,[entry]);
    }
    for (const [id,entry] of local) {
      if (!entry) continue;
      const found=byId.get(id) || [], sameWorld=found.filter(row=>row.world===book.name);
      const row=sameWorld.length===1?sameWorld[0]:found.length===1?found[0]:null;
      if (row) result.set(entry,row);
    }
    return result;
  }
  function expectations(trace:Trace,book:Book) {
    if (trace.origin!=='captured' || trace.historyStatus!=='captured') return [];
    return [...matches(trace,book)].flatMap(([local,row])=>{
      if (row.activation==='unverified' || row.status==='invalid') return [];
      return [{id:local.id,name:local.comment || row.title,active:row.activation==='activated'}];
    });
  }
  Object.assign(globalThis,{TAStoryTurn:{read,captureScene,restoreScene,matches,expectations}});
})();
