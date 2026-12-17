// Serialize a small passive document language. Authored markup is never parsed in the host DOM.
(() => {
  const html = new Set(('details summary table caption thead tbody tfoot tr th td colgroup col div span p br hr '+
    'ul ol li dl dt dd h1 h2 h3 h4 h5 h6 progress meter section article header footer main aside blockquote '+
    'strong b em i u s del small sub sup mark pre code kbd samp a img figure figcaption time ruby rt rp').split(' '));
  const geometry = new Set('g path rect circle ellipse line polyline polygon'.split(' '));
  const voids = new Set(['br','hr','img','col']);
  const discard = new Set(('script iframe object applet form noscript foreignobject template textarea title xmp '+
    'noembed noframes math audio video canvas head').split(' '));
  const limit=256*1024;
  const esc=(s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const entities: Record<string,string> = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'};
  const decode=(s: string) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,8}|#x[\da-f]{1,6});/gi,(all,key: string)=>{
    if (key[0]!=='#') return entities[key.toLowerCase()] ?? all;
    const n=key[1]?.toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
    return n>0 && n<=0x10ffff && !(n>=0xd800 && n<=0xdfff)?String.fromCodePoint(n):'\ufffd';
  });
  const raster=(value: string) => /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+={0,2}$/i.test(value);
  const properties=new Set(('display position inset top right bottom left z-index float clear box-sizing overflow overflow-x overflow-y '+
    'width height min-width max-width min-height max-height inline-size block-size min-inline-size max-inline-size min-block-size max-block-size '+
    'gap row-gap column-gap flex order grid grid-area grid-row grid-column align-items align-content align-self justify-items justify-content justify-self '+
    'place-items place-content place-self color background opacity box-shadow border border-radius outline outline-offset accent-color color-scheme '+
    'font line-height letter-spacing word-spacing text-align text-indent text-shadow text-decoration text-transform text-overflow white-space word-break '+
    'overflow-wrap vertical-align list-style list-style-type list-style-position table-layout border-collapse border-spacing caption-side '+
    'object-fit object-position aspect-ratio transform transform-origin visibility isolation columns column-count column-width '+
    'animation animation-name animation-duration animation-timing-function animation-iteration-count animation-direction animation-delay animation-fill-mode '+
    'backdrop-filter filter').split(' '));
  const family=/^(?:margin|padding|inset)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$|^border-(?:[a-z-]+)$|^background-(?:color|image|size|position|repeat|origin|clip|attachment|blend-mode)$|^flex-(?:grow|shrink|basis|direction|wrap|flow)$|^grid-(?:template(?:-columns|-rows|-areas)?|auto-(?:flow|columns|rows)|(?:row|column)(?:-start|-end|-gap)?|gap)$|^font-(?:size|family|weight|style|variant|stretch)$|^text-decoration-(?:line|color|style|thickness)$/;
  const functions = new Set(('rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark var calc min max clamp '+
    'linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient '+
    'repeat minmax fit-content matrix matrix3d translate translatex translatey translatez translate3d scale scalex scaley scale3d '+
    'rotate rotatex rotatey rotatez skew skewx skewy perspective').split(' '));
  function cssValue(value: string, property = '') {
    if (/[\\@<>{}\u0000-\u0008\u000b\u000e-\u001f]/.test(value)) return false;
    // Remove only individually verified raster URLs before checking the remaining tokens.
    const remaining=value.replace(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^()'"\s]+))\s*\)/gi,
      (token,a: string,b: string,c: string)=>raster(a ?? b ?? c) ? 'none' : token);
    if (/[:;]|\/\//.test(remaining)) return false;
    // These properties have their own function grammar. Reject indirection and URLs here,
    // including local image data, before accepting a whole filter list.
    if (property === 'backdrop-filter') return /^(?:none|blur\(\s*(?:0|(?:\d+(?:\.\d+)?|\.\d+)(?:px|em|rem|pt|vw|vh))\s*\))$/i.test(value);
    if (property === 'filter') {
      if (value.toLowerCase() === 'none') return true;
      const filter = /\s*(?:(?:brightness|saturate)\(\s*(?:\d+(?:\.\d+)?|\.\d+)%?\s*\)|drop-shadow\((?:[-#\w.,% \t]|(?:rgb|rgba|hsl|hsla)\([-\d.,%\s/]+\))+\))/iy;
      let at = 0;
      while (at < value.length) {
        filter.lastIndex = at;
        if (!filter.test(value)) return false;
        at = filter.lastIndex;
      }
      return true;
    }
    // Consume complete identifiers even when there is no following parenthesis.
    // A long CSS variable, font name or color token must still cost a single scan.
    for (const match of remaining.matchAll(/([-\w\u0080-\uffff]+)(\s*\()?/g)) {
      if (!match[2]) continue;
      const fn = match[1]!.toLowerCase();
      if (property === 'animation' || property === 'animation-timing-function') {
        if (!['steps','cubic-bezier','linear'].includes(fn)) return false;
      } else if (!functions.has(fn)) return false;
    }
    return true;
  }
  // Split at CSS punctuation only outside quoted strings and function arguments.
  function boundary(css: string, start: number, stops: string) {
    let quote='', depth=0;
    for (let i=start;i<css.length;i++) {
      const c=css[i]!;
      if (quote) { if (c===quote) quote=''; }
      else if (c==='"' || c==="'") quote=c;
      else if (c==='(') depth++;
      else if (c===')' && depth) depth--;
      else if (!depth && stops.includes(c)) return i;
    }
    return css.length;
  }
  const cleanComments=(css: string)=>css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g,' ');
  function declarations(input: string) {
    const css=cleanComments(input), kept: string[]=[];
    for (let start=0;start<css.length;) {
      const end=boundary(css,start,';'), decl=css.slice(start,end); start=end+1;
      const colon=decl.indexOf(':'); if (colon<1) continue;
      const prop=decl.slice(0,colon).trim(), key=prop.toLowerCase(), value=decl.slice(colon+1).trim();
      if (value && (properties.has(key) || family.test(key) || /^--[\w-]+$/.test(prop)) && cssValue(value,key))
        kept.push(prop+':'+value);
    }
    return kept.join(';');
  }
  function frameSelector(selector: string) {
    return selector.split(',').every(part => {
      const step = part.trim();
      return /^(from|to)$/i.test(step) || /^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(step) && parseFloat(step)<=100;
    });
  }
  function stylesheet(input: string, nesting=0, frames=false): string {
    if (nesting>4) return '';
    const css=cleanComments(input), rules: string[]=[];
    for (let start=0;start<css.length;) {
      const end=boundary(css,start,';{');
      if (end===css.length) break;
      const selector=css.slice(start,end).trim(); start=end+1;
      if (css[end]===';') continue;
      let depth=1, close=start;
      while (depth && close<css.length) {
        close=boundary(css,close,'{}');
        if (close===css.length) break;
        depth+=css[close]==='{'?1:-1; close++;
      }
      if (depth) break;
      const body=css.slice(start,close-1); start=close;
      if (frames) {
        if (frameSelector(selector)) {
          const safe=declarations(body); if (safe) rules.push(selector+'{'+safe+'}');
        }
        continue;
      }
      const name=/^@keyframes\s+((?:-?[a-z_\u0080-\uffff]|--)[\w\u0080-\uffff-]*)$/i.exec(selector)?.[1];
      if (name && !/^(?:none|initial|inherit|unset|revert|revert-layer|default)$/i.test(name)) {
        const nested=stylesheet(body,nesting+1,true); if (nested) rules.push('@keyframes '+name+'{'+nested+'}');
      } else if (/^@media\s+[\w\s():.,%/-]+$/i.test(selector)) {
        const nested=stylesheet(body,nesting+1); if (nested) rules.push(selector+'{'+nested+'}');
      } else if (/^[\w\s.#*:>,+~()\[\]="'^$|\u0080-\uffff-]+$/.test(selector)) {
        const safe=declarations(body); if (safe) rules.push(selector+'{'+safe+'}');
      }
    }
    return rules.join(frames?'':'\n');
  }
  type ImageSource = (src:string) => string | undefined;
  function attributes(source: string, tag: string, svg: boolean, imageSource?: ImageSource) {
    const result: string[]=[], seen=new Set<string>();
    const re=/([^\s"'<>\x2f=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
    let at=0;
    while (at<source.length) {
      if (/\s/.test(source[at]!)) { at++; continue; }
      re.lastIndex=at; const m=re.exec(source);
      if (!m) break;
      at=re.lastIndex;
      const key=m[1]!.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
      const raw=m[2] ?? m[3] ?? m[4] ?? '';
      let value=decode(raw), name=key;
      if (key==='style') { value=declarations(value); if (!value) continue; }
      else if (key==='aria-hidden' && value==='true') { /* decorative ornament */ }
      else if (['id','class','title','lang','dir','aria-label'].includes(key)) { /* inert text */ }
      else if (tag==='img' && key==='src') {
        // Resolve exact local paths only on parsed image elements. In particular,
        // escaped markup in Markdown code never passes through this callback.
        if (imageSource) {
          value=imageSource(raw) ?? '';
          if (!raster(value) && !/^data:image\/avif;base64,[a-z\d+/]+={0,2}$/i.test(value)) continue;
        } else if (!raster(value)) continue;
      }
      else if (tag==='img' && key==='alt') { /* inert text */ }
      else if (tag==='details' && key==='open') { result.push(' open'); continue; }
      else if (['width','height','value','max','min','low','high','optimum','start','colspan','rowspan','span'].includes(key)
        && /^-?[\d.]+%?$/.test(value)) { /* dimensions, tables, progress and meter */ }
      else if (svg && ['viewbox','d','points','cx','cy','r','rx','ry','x','y','x1','y1','x2','y2','stroke-width'].includes(key)
        && /^[\s\d.,+%a-z-]+$/i.test(value)) { if (key==='viewbox') name='viewBox'; }
      else if (svg && (key==='fill' || key==='stroke') && /^(?:#[\da-f]{3,8}|[a-z]+)$/i.test(value)) { /* passive paint */ }
      else continue;
      result.push(' '+name+'="'+esc(value)+'"');
    }
    return result.join('');
  }
  function inlineMarkdown(line: string) {
    return line.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g,(_,a: string,b: string)=>'<strong>'+(a ?? b)+'</strong>')
      .replace(/\*([^*\n]+)\*|(?:^|(?<=\s))_([^_\n]+)_(?!\w)/g,(_,a: string,b: string)=>'<em>'+(a ?? b)+'</em>');
  }
  function markdown(text: string) {
    return text.split('\n').map(line=>{
      const heading=/^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
      if (heading) { const n=heading[1]!.length;return '<h'+n+'>'+inlineMarkdown(heading[2]!)+'</h'+n+'>'; }
      if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return '<hr>';
      const quote=/^ {0,3}&gt;[ \t]?(.*)$/.exec(line);
      return quote?'<blockquote>'+inlineMarkdown(quote[1]!)+'</blockquote>':inlineMarkdown(line);
    }).join('\n');
  }
  function serialize(input: string, imageSource?: ImageSource, onCode?: (start:number,end:number)=>void) {
    const source=input.slice(0,limit).replace(/\u0000/g,'\ufffd').replace(/\r\n?/g,'\n');
    const tokens: string[]=[], chunks: string[]=[], stack: string[]=[];
    // Placeholders keep Markdown out of serialized tags, attributes, style and code.
    function token(markup: string) { chunks.push('\u0000'+tokens.length+'\u0000'); tokens.push(markup); }
    function literal(text: string) {
      const safe=esc(decode(text));
      if (stack.includes('pre') || stack.includes('code')) token(safe); else chunks.push(safe);
    }
    const events=/<!--|<!|<\?|<\/?[a-z]|`+|~{3,}/gi, head=/<(\/?)([a-z][\w:-]*)(?=[\s/>])/iy;
    let pos=0;
    while (pos<source.length) {
      events.lastIndex=pos; const event=events.exec(source);
      if (!event) { literal(source.slice(pos)); break; }
      const at=event.index; literal(source.slice(pos,at)); pos=events.lastIndex;
      if (event[0][0]==='`' || event[0][0]==='~') {
        const mark=event[0];
        const indent=at===0 || /(?:^|\n) {0,3}$/.test(source.slice(Math.max(0,at-4),at));
        const inCode=stack.includes('pre') || stack.includes('code');
        if (mark.length>=3 && indent && !inCode) {
          const lineEnd=source.indexOf('\n',pos);
          if (lineEnd<0) { literal(mark);continue; }
          const fence=mark[0]==='~'?/^ {0,3}(~{3,})[ \t]*$/gm:/^ {0,3}(`{3,})[ \t]*$/gm;
          fence.lastIndex=lineEnd+1;
          let end: RegExpExecArray | null;
          do { end=fence.exec(source); } while (end && end[1]!.length<mark.length);
          token('<pre><code>'+esc(source.slice(lineEnd+1,end?.index ?? source.length))+'</code></pre>');
          pos=end?fence.lastIndex:source.length;
          onCode?.(at,pos);
        } else {
          const closing=/`+/g;
          closing.lastIndex=pos;
          let end: RegExpExecArray | null=null;
          if (mark[0]==='`' && mark.length<=32 && !inCode) {
            do { end=closing.exec(source); } while (end && end[0]!==mark);
          }
          if (!end) literal(mark);
          else {
            token('<code>'+esc(source.slice(pos,end.index))+'</code>');
            pos=closing.lastIndex;onCode?.(at,pos);
          }
        }
        continue;
      }
      if (event[0]==='<!--') { const end=source.indexOf('-->',pos);pos=end<0?source.length:end+3;continue; }
      if (event[0]==='<!' || event[0]==='<?') { const end=source.indexOf('>',pos);pos=end<0?source.length:end+1;continue; }
      head.lastIndex=at; const opening=head.exec(source);
      if (!opening) { literal(source.slice(at,pos));continue; }
      let end=head.lastIndex, quote='';
      for (;end<source.length;end++) {
        const c=source[end]!;
        if (quote) { if (c===quote) quote=''; }
        else if (c==='"' || c==="'") quote=c;
        else if (c==='>') break;
      }
      if (end>=source.length) { literal(source.slice(at));break; }
      pos=end+1;
      const tag=opening[2]!.toLowerCase(), closing=!!opening[1];
      if (closing) {
        const index=stack.lastIndexOf(tag);
        if (index>=0) while (stack.length>index) token('</'+stack.pop()+'>');
        continue;
      }
      if (tag==='style' || discard.has(tag)) {
        const close=new RegExp('</'+tag+'\\s*>','ig');close.lastIndex=pos;
        const stop=close.exec(source);
        if (tag==='style' && !stack.includes('svg')) {
          const safe=stylesheet(source.slice(pos,stop?.index ?? source.length));
          if (safe) token('<style>'+safe+'</style>');
        }
        pos=stop?close.lastIndex:source.length; continue;
      }
      const svg=stack.includes('svg') || tag==='svg';
      if (svg ? tag!=='svg' && !geometry.has(tag) : !html.has(tag)) continue;
      if (stack.length>=96) break;
      token('<'+tag+attributes(source.slice(head.lastIndex,end),tag,svg,imageSource)+'>');
      if (!voids.has(tag)) {
        if (svg && source[end-1]==='/') token('</'+tag+'>'); else stack.push(tag);
      }
    }
    while (stack.length) token('</'+stack.pop()+'>');
    return markdown(chunks.join('')).replace(/\u0000(\d+)\u0000/g,(_,i: string)=>tokens[Number(i)]!);
  }
  function sanitize(input: string) { return serialize(input); }
  // Alternating prose and literal code spans, including their Markdown delimiters.
  // The display Worker must use the very same fence boundaries as the preview.
  function markdownParts(input:string) {
    if(!/`|~{3,}/.test(input))return [input];
    const source=input.slice(0,limit).replace(/\u0000/g,'\ufffd').replace(/\r\n?/g,'\n');
    const parts:string[]=[];
    let offset=0;
    serialize(source,undefined,(start,end)=>{
      parts.push(source.slice(offset,start),source.slice(start,end));offset=end;
    });
    parts.push(source.slice(offset));
    return parts;
  }
  const policy="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none'; connect-src 'none'";
  function srcdoc(input: string, preview: {background?: string; motion?: string; imageSource?: ImageSource} = {}) {
    const palette=preview.background==='dark' ? ':root{color-scheme:dark}body{background:#201d28;color:#f1eaf3}'
      : preview.background==='light' ? ':root{color-scheme:light}body{background:#f5efe6;color:#312c30}' : '';
    const motion=preview.motion==='off' ? '.qv-status{animation:none!important}'
      : preview.motion==='gentle' ? '.qv-status{animation-duration:12s!important}' : '';
    return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
      '<meta name="color-scheme" content="light dark"><style>:root{color-scheme:light dark}body{margin:1rem;font:1rem/1.55 system-ui,sans-serif;'+
      'color:CanvasText;background:Canvas;overflow-wrap:anywhere}img{max-width:100%}pre{white-space:pre-wrap}table{border-collapse:collapse}'+
      'th,td{padding:.2em .45em}summary{cursor:pointer}blockquote{margin-inline:0;padding-inline-start:1em;border-inline-start:3px solid GrayText}'+palette+motion+'</style>'+
      '</head><body>'+serialize(input,preview.imageSource)+'</body></html>';
  }
  Object.assign(globalThis,{TAStatusPreview:{sanitize,srcdoc,markdownParts,inputLimit:limit}});
})();
