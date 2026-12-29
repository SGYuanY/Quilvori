// Project a verified, independently restored library into a report that is safe
// to keep on the backup page. Manuscripts, dialogue and model replies stay in the worker.
(() => {
  type Id = string | number;
  type Named = {id: Id; name?: string};
  type Book = Named & {entries: unknown[]};
  type Dialogue = Named & {bookId: Id | null; detachedBookId?: Id};
  type Library = {characters: Named[]; worldBooks: Book[]; dialogueTests: Dialogue[]} & Record<string, unknown>;
  type WorkState = {drafts: unknown[]; versions: unknown[]; limits: unknown[]; records: unknown[];
    chatPresetHistory?:TAChatPresetHistory.State};
  type CaseStatus = 'pass' | 'fail' | 'review' | 'unasserted' | 'detached';
  type CaseResult = Named & {bookId: Id | null; bookName: string; status: CaseStatus};
  type Expected = {library: Library; workState: WorkState | null; syncHints?: unknown[]};
  type Readback = {library: Library; state: WorkState; syncHints: unknown[]; boundWorks: unknown[]};
  type Verification = {checked: Record<string, number>; differences: unknown[]; attention: unknown[];
    links: Record<string, number>; sharedReaders: {bookId: Id; id: Id}[]; relink: unknown[]; caseBooks: unknown[]};
  type Progress = (event: {phase:'verify'|'cases'; done?:number; total?:number}) => void;
  const app = globalThis as typeof globalThis & {
    TAStore: {collections: readonly string[]};
    TARecoveryVerification: {readback(expected:Library,saved:Library,options:Record<string,unknown>,fallback?:(blob:Blob)=>Promise<boolean>):Promise<Verification>};
    TADialogueTests: {run(book: Book, testCase: Dialogue): {status: Exclude<CaseStatus,'detached'>}};
  };
  const nestedContent=['timeline.notes','timeline.beats','graph.nodes','graph.edges'];
  const workFields=['drafts','versions','limits','records'];
  function member(value:unknown,key:string):unknown {
    return value && typeof value==='object' && Object.hasOwn(value,key)?(value as Record<string,unknown>)[key]:undefined;
  }
  function valueAt(library:unknown,field:string):unknown {
    const [key,child]=field.split('.');
    const parent=member(library,key!);
    return child===undefined?parent:member(parent,child);
  }
  // Inspect the file before TAStore.verify supplies default arrays and empty HTML.
  // Presence of an empty array or an empty string is an explicit saved choice.
  function omitted(rawLibrary:unknown,hasWorkState:boolean):string[] {
    const fields=[...app.TAStore.collections,...nestedContent,'memoryHtml'];
    const absent=fields.filter(key=>valueAt(rawLibrary,key)===undefined);
    return hasWorkState?absent:absent.concat(workFields);
  }
  function contentCount(library:unknown,key:string):number {
    const value=valueAt(library,key);
    if(key==='memoryHtml')return typeof value==='string' && value.length>0?1:0;
    return Array.isArray(value)?value.length:0;
  }
  function replaceLoss(absent:string[],localLibrary:unknown):Record<string,number> {
    const counts:Record<string,number>={};
    for(const key of absent){
      // Works-only restores explicitly preserve drafts, versions, policies and responses.
      if(workFields.includes(key))continue;
      const n=contentCount(localLibrary,key);
      if(n)counts[key]=n;
    }
    return counts;
  }
  async function report(expected:Expected,disk:Readback,omitted:string[],progress:Progress,fallback?:(blob:Blob)=>Promise<boolean>) {
    progress({phase:'verify'});
    const saved=disk.library, state=expected.workState;
    const verification=await app.TARecoveryVerification.readback(expected.library,saved,{
      state,diskState:disk.state,hints:expected.syncHints,diskHints:disk.syncHints,boundWorks:disk.boundWorks,
    },fallback);
    const books=new Map(saved.worldBooks.map(book=>[String(book.id),book]));
    const cards=new Map(saved.characters.map(card=>[String(card.id),card]));
    const sharedReaders=verification.sharedReaders.map(reader=>({...reader,
      name:cards.get(String(reader.id))?.name ?? '',bookName:books.get(String(reader.bookId))?.name ?? ''}));
    const counts:Record<string,number>={};
    for(const key of app.TAStore.collections){
      const rows=saved[key];
      if(Array.isArray(rows))counts[key]=rows.length;
    }
    for(const key of [...nestedContent,'memoryHtml'])counts[key]=contentCount(saved,key);
    counts.worldEntries=saved.worldBooks.reduce((total,book)=>total+book.entries.length,0);
    counts.syncHints=disk.syncHints.length;
    if(state)for(const key of ['drafts','versions','limits','records'] as const)counts[key]=disk.state[key].length;
    if(state && disk.state.chatPresetHistory){
      counts.chatPresetHistory=disk.state.chatPresetHistory.snapshots.length;
      counts.chatPresetHistoryLimits=disk.state.chatPresetHistory.limits.length;
    }

    const cases:CaseResult[]=[],total=saved.dialogueTests.length;
    let lastNotice=0;
    progress({phase:'cases',done:0,total});
    for(const [index,testCase] of saved.dialogueTests.entries()){
      const book=testCase.bookId==null?undefined:books.get(String(testCase.bookId));
      const status=book?app.TADialogueTests.run(book,testCase).status:'detached';
      cases.push({id:testCase.id,name:testCase.name ?? '',bookId:book?.id ?? testCase.detachedBookId ?? testCase.bookId,
        bookName:book?.name ?? '',status});
      const time=Date.now();
      if(index+1===total || time-lastNotice>=100){progress({phase:'cases',done:index+1,total});lastNotice=time;}
    }
    return {format:state?'complete':'works',omitted,counts,verification:{...verification,sharedReaders},cases};
  }
  Object.assign(globalThis,{TABackupCoverage:{omitted,replaceLoss},TARehearsalReport:{report}});
})();
