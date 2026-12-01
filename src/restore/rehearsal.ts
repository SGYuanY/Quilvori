// Project a verified, independently restored library into a report that is safe
// to keep on the backup page. Manuscripts, dialogue and model replies stay in the worker.
(() => {
  type Id = string | number;
  type Named = {id: Id; name?: string};
  type Book = Named & {entries: unknown[]};
  type Dialogue = Named & {bookId: Id | null; detachedBookId?: Id};
  type Library = {characters: Named[]; worldBooks: Book[]; dialogueTests: Dialogue[]} & Record<string, unknown>;
  type WorkState = {drafts: unknown[]; versions: unknown[]; limits: unknown[]; records: unknown[]};
  type CaseStatus = 'pass' | 'fail' | 'review' | 'unasserted' | 'detached';
  type CaseResult = Named & {bookId: Id | null; bookName: string; status: CaseStatus};
  type Expected = {library: Library; workState: WorkState | null; syncHints?: unknown[]};
  type Readback = {library: Library; state: WorkState; syncHints: unknown[]; boundWorks: unknown[]};
  type Verification = {checked: Record<string, number>; differences: unknown[]; attention: unknown[];
    links: Record<string, number>; sharedReaders: {bookId: Id; id: Id}[]; relink: unknown[]; caseBooks: unknown[]};
  type Progress = (event: {phase:'verify'|'cases'; done?:number; total?:number}) => void;
  const app = globalThis as typeof globalThis & {
    TAStore: {collections: readonly string[]};
    TARecoveryVerification: {compare(expected: Library, saved: Library, options: Record<string,unknown>): Verification};
    TADialogueTests: {run(book: Book, testCase: Dialogue): {status: Exclude<CaseStatus,'detached'>}};
  };
  function report(expected: Expected, disk: Readback, omitted: string[], progress: Progress) {
    progress({phase:'verify'});
    const saved=disk.library, state=expected.workState;
    const verification=app.TARecoveryVerification.compare(expected.library,saved,{
      state,diskState:disk.state,hints:expected.syncHints,diskHints:disk.syncHints,boundWorks:disk.boundWorks,
    });
    const books=new Map(saved.worldBooks.map(book=>[String(book.id),book]));
    const cards=new Map(saved.characters.map(card=>[String(card.id),card]));
    const sharedReaders=verification.sharedReaders.map(reader=>({...reader,
      name:cards.get(String(reader.id))?.name ?? '',bookName:books.get(String(reader.bookId))?.name ?? ''}));
    const counts:Record<string,number>={};
    for(const key of app.TAStore.collections){
      const rows=saved[key];
      if(Array.isArray(rows))counts[key]=rows.length;
    }
    counts.worldEntries=saved.worldBooks.reduce((total,book)=>total+book.entries.length,0);
    counts.syncHints=disk.syncHints.length;
    if(state)for(const key of ['drafts','versions','limits','records'] as const)counts[key]=disk.state[key].length;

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
  Object.assign(globalThis,{TARehearsalReport:{report}});
})();
