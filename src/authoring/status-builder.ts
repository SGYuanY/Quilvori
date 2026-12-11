// Pure compiler for the line protocol shared by greetings, prompts and Tavern regex scripts.
(() => {
  type Kind = 'text' | 'meter' | 'badge' | 'fold' | 'note';
  type Theme = 'starlight' | 'parchment' | 'terminal' | 'minimal';
  type Preset = 'romance' | 'rpg' | 'mystery';
  type Translate = (source: string) => string;
  interface Field { type: Kind; label: string; value: string | number; min?: number; max?: number }
  interface StatusBarSpec { title: string; tagName: string; theme: Theme; fields: Field[] }

  const maxFields = 16;
  const limits = {title: 96, label: 64, value: 384, number: 1000000};
  const kinds: Record<Kind, string> = {text:'短文本', meter:'数值进度条', badge:'状态徽章', fold:'折叠栏', note:'提示行'};
  const themes: Record<Theme, string> = {starlight:'星缎暗夜', parchment:'宣纸卷轴', terminal:'终端面板', minimal:'极简清透'};
  const presetNames: Record<Preset, string> = {romance:'日常恋爱', rpg:'冒险系统流', mystery:'古风悬疑'};
  const identity: Translate = text => text;
  const presets: Record<Preset, {theme: Theme; title: string; fields: [Kind,string,string | number,number?][]}> = {
    romance: {theme:'starlight', title:'当前状态', fields:[
      ['text','时间','傍晚六点'], ['text','地点','街角书店'], ['meter','好感度',65,100],
      ['text','衣着','浅蓝衬衫'], ['badge','情绪','雀跃'], ['fold','内心独白','希望雨再下一会儿。'],
    ]},
    rpg: {theme:'terminal', title:'冒险手记', fields:[
      ['text','地点','北境驿站'], ['meter','生命',82,100], ['meter','魔力',30,60],
      ['badge','当前状态','休整中'], ['fold','背包','铜钥匙与地图'], ['fold','任务','找到失踪的信使。'],
    ]},
    mystery: {theme:'parchment', title:'案情札记', fields:[
      ['text','时辰','子时'], ['text','方位','东厢房'], ['meter','信任度',35,100], ['meter','警觉度',70,100],
      ['badge','神色线索','目光闪烁'], ['fold','暗记','窗棂上有半枚墨印。'],
    ]},
  };

  function createPreset(name: Preset = 'romance', t: Translate = identity): StatusBarSpec {
    const preset = Object.hasOwn(presets,name) ? presets[name] : presets.romance;
    return {title:t(preset.title), tagName:'status', theme:preset.theme,
      fields:preset.fields.map(([type,label,value,max]) => type === 'meter'
        ? {type,label:t(label),value,min:0,max:max!}
        : {type,label:t(label),value:t(String(value))})};
  }

  // Raw greetings can be displayed before their display script is installed.
  const reservedTags = new Set(('html head body title base link meta style script noscript template slot iframe frame frameset '+
    'object embed applet form input button select option optgroup textarea fieldset legend label output datalist '+
    'img picture source track audio video canvas svg math plaintext xmp listing noembed noframes '+
    'a abbr address area article aside b bdi bdo blockquote br caption cite code col colgroup data dd del details '+
    'dfn dialog div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i ins kbd li main map '+
    'mark menu meter nav ol p param pre progress q rp rt ruby s samp search section small span strong sub summary '+
    'sup table tbody td th thead tfoot time tr u ul var wbr marquee basefont center font').split(' '));
  function normalizeTagName(value: string) {
    const tag = String(value ?? '').toLowerCase().replace(/[^a-z0-9_-]/g,'').replace(/^[^a-z]+/,'').slice(0,24);
    return tag.length >= 2 && !reservedTags.has(tag) ? tag : 'status';
  }
  function line(value: unknown, limit: number) {
    return String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g,' ').slice(0,limit);
  }
  function number(value: unknown, fallback: number) {
    if (value == null || String(value).trim() === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(Math.max(-limits.number,Math.min(limits.number,n))*1000)/1000 : fallback;
  }
  function meterValues(field: Field) {
    const [raw,denominator] = String(field.value ?? '').split('/');
    const min = Math.min(limits.number-1,number(field.min,0));
    const max = number(denominator,number(field.max,100));
    const upper = max > min ? max : min+1;
    return {min, max:upper, value:Math.max(min,Math.min(upper,number(raw,min)))};
  }

  const entities: Record<string,string> = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
    '{':'&#123;', '}':'&#125;', '`':'&#96;'};
  const wireText = (text: string) => text.replace(/[&<>"'{}`]/g,ch => entities[ch]!);
  const regexLiteral = (text: string) => text.replace(/[.*+?^$()|[\]\\{}\/]/g,ch => '\\'+ch);
  // JS interprets $$ in a replacement template. Tavern scans $1 even inside $$1.
  // Numeric HTML entities keep authored dollars literal in both engines. Captures are inserted only once.
  const replacementLiteral = (text: string) => wireText(text).replace(/\$/g,() => '&#36;');
  const templateLiteral = (text: string) => text.replace(/\$/g,() => '$$');

  const palettes: Record<Theme,string> = {
    starlight:'--paper:linear-gradient(135deg,#29213c,#191625);--ink:#f5eef9;--muted:#ddd0e6;--accent:#ebcb8e;--edge:#8d739c;--well:#473951;border-radius:14px;box-shadow:0 3px 12px #27192c33',
    parchment:'--paper:#f5ecd9;--ink:#332c24;--muted:#615341;--accent:#794824;--edge:#a68a61;--well:#e7dac3;border-radius:3px;font-family:serif',
    terminal:'--paper:#102c2e;--ink:#dff9ed;--muted:#b3d7c9;--accent:#76edc1;--edge:#457e72;--well:#254747;border-radius:5px;font-family:monospace',
    minimal:'--paper:Canvas;--ink:CanvasText;--muted:CanvasText;--accent:AccentColor;--edge:GrayText;--well:color-mix(in srgb,CanvasText 9%,Canvas);border-radius:8px',
  };
  function stylesheet(theme: Theme) {
    return '<style>'+[
      '.qv-status-'+theme+'{'+palettes[theme]+'}',
      '.qv-status{display:grid;gap:.65em;box-sizing:border-box;width:100%;max-width:38em;padding:1em 1.2em;color:var(--ink);background:var(--paper);border:1px solid var(--edge);overflow-wrap:anywhere}',
      '.qv-status h3{margin:0;padding-bottom:.4em;font-size:1.15em;border-bottom:1px solid var(--edge)}',
      '.qv-status code{font:inherit;white-space:pre-wrap;color:inherit;background:transparent;padding:0}',
      '.qv-status .qv-row{display:flex;flex-wrap:wrap;align-items:center;gap:.3em .8em}',
      '.qv-status .qv-label{color:var(--muted);font-weight:600}',
      '.qv-status .qv-badge{padding:.05em .7em;border:1px solid var(--edge);border-radius:2em;background:var(--well)}',
      '.qv-status .qv-track{flex:1 1 6em;max-width:14em;min-width:3em;height:.65em;border-radius:1em;background:var(--well);overflow:hidden}',
      '.qv-status progress{display:block;width:100%;height:100%;accent-color:var(--accent)}',
      '.qv-status .qv-range{display:block;height:100%;background:var(--accent)}',
      '.qv-status .qv-range meter{display:block;width:100%;height:100%;opacity:0}',
      '.qv-status details{padding:.4em .65em;background:var(--well);border-radius:5px}',
      '.qv-status .qv-note{margin:0;color:var(--muted);font-size:.9em}',
    ].join('\n')+'</style>';
  }

  function compileStatusBar(spec: StatusBarSpec, t: Translate = identity) {
    const title = line(spec.title,limits.title).trim() || t('当前状态');
    const tag = normalizeTagName(spec.tagName);
    const theme = Object.hasOwn(themes,spec.theme) ? spec.theme : 'starlight';
    const sample = ['<'+tag+'>'], pattern = ['<'+tag+'>'];
    const html = [templateLiteral(stylesheet(theme)+'<section class="qv-status qv-status-'+theme+'"><h3><code>')+
      replacementLiteral(title)+'</code></h3>'];
    let groups = 0;
    const group = () => '$'+(++groups);
    for (const field of spec.fields.slice(0,maxFields)) {
      const type = Object.hasOwn(kinds,field.type) ? field.type : 'text';
      const label = line(field.label,limits.label).trim() || t(kinds[type]);
      const key = wireText(label), literal = replacementLiteral(label);
      const caption = '<strong class="qv-label"><code>'+literal+'</code></strong>';
      if (type === 'meter') {
        const {min,max,value} = meterValues(field);
        const prefix = key+' ['+min+'..';
        sample.push(prefix+max+']: '+value+'/'+max);
        // The range in the fixed key also supplies a real capture for a bare reading.
        // Only one branch contributes each half of the readout in the replacement.
        const numeric = '-?[0-9]{1,7}(?:\\.[0-9]{1,3})?';
        const upper = min < 0 ? numeric : '(?:[1-9][0-9]{0,6}(?:\\.[0-9]{1,3})?|0\\.0{0,2}[1-9][0-9]{0,2})';
        const endKey = '\\]: ';
        pattern.push(regexLiteral(prefix)+'(?:'+regexLiteral(String(max))+endKey+'('+numeric+')\\/('+upper+')|('+
          regexLiteral(String(max))+')'+endKey+'('+numeric+'))');
        const numerator = group(), denominator = group(), fallbackMax = group(), bare = group();
        const reading = numerator+bare, ceiling = denominator+fallbackMax;
        let bar = min < 0 ? '<progress aria-label="'+literal+'">'+reading+'/'+ceiling+'</progress>'
          : '<progress value="'+reading+'" max="'+ceiling+'" aria-label="'+literal+'"></progress>';
        // A native meter exposes the actual lower bound to assistive technology; progress is its zero-based fallback.
        // Scale the painted portion of the track using only the numerical captures.
        if (min !== 0) bar = '<span class="qv-range" style="width:clamp(0%,calc(100% * ('+reading+' - '+min+') / ('+
          ceiling+' - '+min+')),100%)"><meter min="'+min+'" max="'+ceiling+'" value="'+reading+'" aria-label="'+literal+'">'+bar+'</meter></span>';
        html.push('<div class="qv-row">'+caption+'<span class="qv-track">'+bar+'</span><span>'+reading+'/'+ceiling+'</span></div>');
      } else {
        sample.push(key+': '+wireText(line(field.value,limits.value)));
        // A capture may only become a text node. Angle brackets and line boundaries are never captured.
        pattern.push(regexLiteral(key+': ')+'([^<>\\r\\n]*)');
        const content = '<code>'+group()+'</code>';
        if (type === 'fold') html.push('<details><summary><code>'+literal+'</code></summary>'+content+'</details>');
        else if (type === 'note') html.push('<p class="qv-note">'+caption+' '+content+'</p>');
        else html.push('<div class="qv-row">'+caption+(type === 'badge' ? '<span class="qv-badge">'+content+'</span>' : content)+'</div>');
      }
    }
    sample.push('</'+tag+'>'); pattern.push('<\\/'+tag+'>'); html.push('</section>');
    const source = pattern.join('\\r?\\n'), greetingBlock = sample.join('\n'), replaceString = html.join('');
    const regexScript = {scriptName:title,findRegex:'/'+source+'/g',replaceString,trimStrings:[] as string[],placement:[2],
      disabled:false,markdownOnly:true,promptOnly:false,runOnEdit:false,substituteRegex:0,minDepth:null,maxDepth:null};
    const promptRule = [t('每次回复末尾输出下面的完整状态块。逐行保留标签、键名、顺序和冒号后的空格，只更新值。'),
      t('每个值只占一行。文本中的 &、<、> 写成 &amp;、&lt;、&gt;。数值按范围填写为 当前值/上限。'),greetingBlock].join('\n');
    return {promptRule,regexScript,greetingBlock,sampleRendered:greetingBlock.replace(new RegExp(source,'g'),replaceString)};
  }
  Object.assign(globalThis,{TAStatusBuilder:{kinds,themes,presetNames,limits,maxFields,createPreset,normalizeTagName,compileStatusBar}});
})();
