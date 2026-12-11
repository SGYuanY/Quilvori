// Local simulation only. Each expansion owns its clock, PRNG and two variable scopes.
(() => {
  type Values = Readonly<Record<string, string | number>>;
  type Options = {
    fields?: Values; variables?: Values; globals?: Values; seed?: string | number;
    now?: number | string | Date; locale?: string; timeZone?: string;
    maxDepth?: number; maxRounds?: number; maxOutput?: number;
  };
  type Issue = {code: string; severity: 'warning' | 'info'; line: number; column: number;
    snippet: string; name?: string; suggestion?: string};
  type Macro = {start: number; end: number; parts: Part[][]};
  type Part = string | Macro;
  const fieldNames = 'char user persona description personality scenario mesExamples mesExamplesRaw'.split(' ');
  const dateNames = new Set(['time','date','weekday']);
  const variable = /^(set|get|add)(global)?var$/;
  const names = [...fieldNames, ...dateNames, ...(
    'trim newline random pick setvar getvar addvar setglobalvar getglobalvar addglobalvar outlet '+
    'group groupNotMuted notChar charPrompt charInstruction charDescription charPersonality charScenario charDepthPrompt '+
    'charCreatorNotes charFirstMessage charVersion systemPrompt original model isMobile lastGenerationType hasExtension '+
    'lastMessage lastMessageId lastUserMessage lastCharMessage firstIncludedMessageId firstDisplayedMessageId '+
    'lastSwipeId currentSwipeId allChatRange isotime isodate datetimeformat idleDuration timeDiff space noop '+
    'if else /if input maxPrompt maxContext maxResponse reverse roll banned incvar decvar hasvar deletevar '+
    'setvarkey getvarkey incglobalvar decglobalvar hasglobalvar deleteglobalvar setglobalvarkey getglobalvarkey'
  ).split(' ')];
  const known = new Map(names.map(name => [name.toLowerCase(),name]));
  const inputLimit = 256 * 1024, maxIssues = 100, maxNodes = 16000;
  const bounded = (value: number | undefined, fallback: number, ceiling: number) =>
    Number.isFinite(value) ? Math.max(1,Math.min(ceiling,Math.floor(value!))) : fallback;

  // A stack keeps separators inside nested arguments attached to the correct macro.
  function parse(source: string, depth: number, report: (code: string, at: number) => void) {
    const root: Part[] = [], stack: Macro[] = [];
    let parts = root, cursor = 0, nodes = 0, limited = false;
    const literal = (end: number) => { if (cursor < end) parts.push(source.slice(cursor,end)); };
    for (const match of source.matchAll(/\{\{|\}\}|::/g)) {
      const at = match.index!, top = stack.at(-1);
      if (match[0] === '::' && !top) continue;
      if (match[0] === '}}' && !top) { report('extraClose',at); continue; }
      if (++nodes > maxNodes || (match[0] === '{{' && stack.length >= depth)) {
        report('limit',at); limited = true; break;
      }
      literal(at);
      if (match[0] === '{{') {
        const macro: Macro = {start:at,end:0,parts:[[]]};
        parts.push(macro); stack.push(macro); parts = macro.parts[0]!;
      } else if (match[0] === '}}') {
        top!.end = at + 2; stack.pop(); parts = stack.at(-1)?.parts.at(-1) ?? root;
      } else {
        parts = []; top!.parts.push(parts);
      }
      cursor = at + 2;
    }
    if (stack.length) {
      if (!limited) for (const open of stack) report('unclosed',open.start);
      root[root.length - 1] = source.slice(stack[0]!.start);
    } else literal(source.length);
    return {root,limited};
  }
  function macroName(node: Macro) {
    const part = node.parts[0]!;
    const first = typeof part[0] === 'string' ? part[0].trim() : '';
    if (first.startsWith('//')) return '//';
    return part.length === 1 ? first : '';
  }
  // Optimal string alignment includes adjacent transpositions such as chra / char.
  function distance(a: string, b: string) {
    let previous = Array.from({length:b.length+1},(_,i)=>i), older = previous;
    for (let i=1;i<=a.length;i++) {
      const row = [i];
      for (let j=1;j<=b.length;j++) {
        let cost = Math.min(previous[j]!+1,row[j-1]!+1,previous[j-1]!+Number(a[i-1] !== b[j-1]));
        if (i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1]) cost=Math.min(cost,older[j-2]!+1);
        row.push(cost);
      }
      older=previous; previous=row;
    }
    return previous[b.length]!;
  }
  function suggestion(name: string) {
    if (!name || name.length > 32) return undefined;
    let best: string | undefined, score = name.length < 4 ? 2 : 3;
    for (const [key,display] of known) {
      if (Math.abs(key.length-name.length) >= score) continue;
      const cost = distance(name,key);
      if (cost < score) { best=display; score=cost; if (cost===1) break; }
    }
    return best;
  }
  function createLinter(options: Options = {}) {
    const local = new Set(Object.keys(options.variables ?? {})), global = new Set(Object.keys(options.globals ?? {}));
    return (input: string): Issue[] => {
      if (!input.includes('{{') && !input.includes('}}')) return [];
      const source = input.slice(0,inputLimit), issues: Issue[] = [], lines = [0];
      for (const m of source.matchAll(/\r\n|[\r\n]/g)) lines.push(m.index!+m[0].length);
      function report(code: string, at: number, name?: string, hint?: string) {
        if (issues.length >= maxIssues) return;
        let lo=0, hi=lines.length;
        while (lo+1<hi) { const mid=(lo+hi)>>>1; if (lines[mid]!<=at) lo=mid; else hi=mid; }
        const start=lines[lo]!;
        issues.push({code,severity:code==='uninitialized'?'info':'warning',line:lo+1,column:at-start+1,
          snippet:source.slice(Math.max(start,at-24),Math.min(lines[lo+1] ?? source.length,at+72)).trimEnd(),name,suggestion:hint});
      }
      const tree = parse(source,bounded(options.maxDepth,24,48),report);
      if (input.length>source.length) report('limit',source.length);
      function visit(parts: Part[]) {
        for (const node of parts) {
          if (typeof node==='string') continue;
          const spelling=macroName(node), name=spelling.toLowerCase();
          if (name==='//') continue;
          for (const part of node.parts.slice(1)) visit(part);
          const op=variable.exec(name), arg=node.parts[1];
          if (op && arg?.length===1 && typeof arg[0]==='string') {
            const key=arg[0].trim(), scope=op[2]?global:local;
            if (op[1]!=='get') scope.add(key);
            else if (!scope.has(key)) report('uninitialized',node.start,key);
          } else if (!known.has(name) && issues.length<maxIssues) {
            report('unknown',node.start,spelling.slice(0,64),suggestion(name));
          }
        }
      }
      visit(tree.root);
      issues.sort((a,b)=>a.line-b.line || a.column-b.column);
      // Report character columns, including when an emoji occupies two UTF-16 units.
      let lastLine=0, offset=0, column=1;
      for (const issue of issues) {
        const start=lines[issue.line-1]!, target=start+issue.column-1;
        if (lastLine!==issue.line) { lastLine=issue.line;offset=start;column=1; }
        while (offset < target) {
          offset += source.codePointAt(offset)! > 0xffff ? 2 : 1;
          column++;
        }
        issue.column=column;
      }
      return issues;
    };
  }
  function prng(seed: Options['seed']) {
    let state=2166136261;
    for (const c of String(seed ?? 'Quilvori')) state=Math.imul(state ^ c.charCodeAt(0),16777619);
    return () => { state=(Math.imul(state,1664525)+1013904223)>>>0; return state/4294967296; };
  }
  function expand(input: string, options: Options = {}) {
    const maxDepth=bounded(options.maxDepth,24,48), rounds=bounded(options.maxRounds,8,16);
    const maxOutput=bounded(options.maxOutput,65536,131072);
    const fields=new Map(fieldNames.map(name=>[name.toLowerCase(),'']));
    fields.set('char','Character'); fields.set('user','User');
    for (const [key,value] of Object.entries(options.fields ?? {})) {
      const name=key.toLowerCase();
      if (fields.has(name)) fields.set(name,String(value));
    }
    const local=new Map(Object.entries(options.variables ?? {})), global=new Map(Object.entries(options.globals ?? {}));
    const random=prng(options.seed), clock=new Date(options.now ?? Date.now()), dates=new Map<string,string>();
    let limited=false, work=0;
    function dateValue(name: string) {
      if (!dates.has(name)) {
        const format: Intl.DateTimeFormatOptions = name==='time'?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:
          name==='date'?{dateStyle:'long'}:{weekday:'long'};
        dates.set(name,Number.isFinite(clock.getTime()) ? new Intl.DateTimeFormat(options.locale ?? 'en',
          {...format,timeZone:options.timeZone ?? 'UTC'}).format(clock) : '');
      }
      return dates.get(name)!;
    }
    function render(source: string, depth: number, round: number): string {
      if (source.length>inputLimit) { source=source.slice(0,inputLimit); limited=true; }
      work+=source.length;
      if (depth>=maxDepth || round>=rounds || work>inputLimit*8) {
        limited=true; return source.slice(0,maxOutput);
      }
      const tree=parse(source,maxDepth-depth,()=>{});
      if (tree.limited) { limited=true; return source.slice(0,maxOutput); }
      function renderParts(parts: Part[], level: number) {
        let result='', trimNext=false;
        for (const part of parts) {
          let value: string;
          if (typeof part==='string') value=part;
          else {
            const name=macroName(part).toLowerCase(), args=part.parts.slice(1);
            const arg=(i: number): string => args[i] ? renderParts(args[i]!,level+1) : '';
            if (name==='trim') { result=result.trimEnd(); trimNext=true; continue; }
            if (name==='//') continue;
            const op=variable.exec(name);
            if (name==='newline') value='\n';
            else if (fields.has(name)) {
              value=fields.get(name)!;
              if (value.includes('{{')) value=render(value,depth+level+1,round+1);
            } else if (dateNames.has(name)) value=dateValue(name);
            else if (name==='random' || name==='pick') value=arg(Math.floor(random()*args.length)).trim();
            else if (op) {
              const scope=op[2]?global:local, key=arg(0).trim(), stored=String(scope.get(key) ?? '');
              if (op[1]==='get') {
                value=stored.includes('{{') ? render(stored,depth+level+1,round+1) : stored;
              } else {
                let next=arg(1);
                if (op[1]==='add') next=Number.isFinite(Number(stored)) && Number.isFinite(Number(next))
                  ? String(Number(stored)+Number(next)) : stored+next;
                if (next.length>maxOutput) limited=true;
                scope.set(key,next.slice(0,maxOutput)); value='';
              }
            } else value=source.slice(part.start,part.end);
          }
          if (trimNext) { value=value.trimStart(); trimNext=!value.length; }
          work+=Math.min(value.length,maxOutput);
          if (work>inputLimit*8) { limited=true; break; }
          const room=maxOutput-result.length;
          if (value.length>room) { result+=value.slice(0,room); limited=true; break; }
          result+=value;
        }
        return result;
      }
      return renderParts(tree.root,0);
    }
    const text=render(input,0,0);
    return {text,limited};
  }
  Object.assign(globalThis,{TAMacros:{lint:(input: string,options?: Options)=>createLinter(options)(input),createLinter,expand}});
})();
