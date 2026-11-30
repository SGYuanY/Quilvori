// Match files within their native collection. A content match is evidence for
// the author to review; only a device-local grant can identify an existing slot.
(() => {
  type Kind = 'characters' | 'worldBooks';
  type Id = string | number;
  type Change = 'local' | 'disk' | 'conflict';
  type Comparison = 'first' | 'matched' | 'local' | 'disk' | 'both' | 'conflict';
  type Reason = 'bound' | 'hash' | 'filename' | 'title' | null;
  interface FileInfo {
    kind: Kind; key: string; name: string; title: string; aliases?: string[]; hash?: string | null;
  }
  interface Locator { name?: string; hash?: string | null; }
  interface Match {
    candidates: FileInfo[]; candidateCount: number; file: FileInfo | null; reason: Reason;
    sameEdition: boolean;
  }
  const workKey = (kind: Kind, id: Id) => JSON.stringify([kind,String(id)]);
  const folded = (name: string) => name.trim().normalize('NFC').toLowerCase();
  const stem = (name: string) => name.replace(/\.(?:png|json)$/i,'');
  const isHash = (hash: unknown): hash is string => typeof hash==='string' && /^[0-9a-f]{64}$/.test(hash);

  function index(files: FileInfo[]) {
    type Index = Map<string,FileInfo[]>;
    const hashes: Index = new Map(), names: Index = new Map(), titles: Index = new Map();
    const overlap=new Map<string,number>();
    function add(table: Index, kind: Kind, value: string, file: FileInfo) {
      if (!value) return;
      const key=workKey(kind,value), matches=table.get(key);
      if (matches) matches.push(file);
      else table.set(key,[file]);
    }
    for (const file of files) {
      const name=folded(file.name);
      if (isHash(file.hash)) {
        add(hashes,file.kind,file.hash,file);
        const key=JSON.stringify([file.kind,file.hash,name]);
        overlap.set(key,(overlap.get(key) || 0)+1);
      }
      add(names,file.kind,name,file);
      const labels=[file.title,stem(file.name),...(file.aliases || [])];
      for (const title of new Set(labels.map(folded))) add(titles,file.kind,title,file);
    }
    return function match(kind: Kind, title: string, locator?: Locator | null, bound?: FileInfo | null): Match {
      if (bound) return {file:bound,candidates:[bound],candidateCount:1,reason:'bound',sameEdition:false};
      const hashed=isHash(locator?.hash) ? hashes.get(workKey(kind,locator.hash)) : undefined;
      const expectedName=folded(locator?.name || '');
      const named=expectedName ? names.get(workKey(kind,expectedName)) : undefined;
      // An unchanged copy can coexist with an edited file under its original name.
      // A duplicate fingerprint, even under a new name, must stay in the choices.
      const primary=hashed || named || titles.get(workKey(kind,folded(title))) || [];
      const shared=hashed && named ? overlap.get(JSON.stringify([kind,locator?.hash,expectedName])) || 0 : 0;
      const candidateCount=hashed && named ? hashed.length+named.length-shared : primary.length;
      const file=candidateCount===1 ? primary[0]! : null;
      const reason=hashed ? 'hash' : named ? 'filename' : candidateCount ? 'title' : null;
      const sameEdition=!!(file && hashed?.length===1 && file.name===locator?.name);
      // Large groups of duplicate files share their index arrays. Materialize
      // a mixed group only when the author opens this particular work's choices.
      return {file,candidateCount,reason,sameEdition,get candidates(){
        if(!hashed || !named || shared===named.length)return primary;
        if(shared===hashed.length)return named;
        return [...new Set([...named,...hashed])];
      }};
    };
  }
  function classify(hasBase: boolean, rows: ReadonlyArray<{kind: Change}>) {
    const counts={local:0,disk:0,conflict:0};
    for (const row of rows) counts[row.kind]++;
    let status: Comparison='matched';
    if (!hasBase) status='first';
    else if (counts.conflict) status='conflict';
    else if (counts.local && counts.disk) status='both';
    else if (counts.local) status='local';
    else if (counts.disk) status='disk';
    return {status,counts};
  }
  Object.assign(globalThis,{TASyncOverview:{workKey,index,classify}});
})();
