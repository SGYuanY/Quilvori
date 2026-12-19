// Pure compiler for the line protocol shared by greetings, prompts and Tavern regex scripts.
type StatusTranslate = (source: string) => string;
interface StatusStage { min: number; max: number; label: string; guidance?: string }
interface StatusField {
  type: 'text' | 'meter' | 'enum' | 'badge' | 'fold' | 'note';
  label: string; value: string | number; min?: number; max?: number;
  options?: string[]; stepLimit?: number; stages?: StatusStage[]; rule?: string;
}
interface StatusBarSpec {
  title: string; tagName: string; fields: StatusField[];
  theme: 'starlight' | 'parchment' | 'terminal' | 'minimal' | 'aurora' | 'phone' | 'cyber' | 'scroll' | 'gothic' | 'bento';
  motion?: 'none' | 'shimmer' | 'breathe'; layout?: 'single' | 'double';
  ornament?: 'none' | 'star' | 'feather' | 'heart' | 'corner'; accentColor?: string;
}
interface StatusProtocol {
  maxFields: number;
  limits: Record<'title'|'label'|'value'|'number'|'option'|'options'|'rule'|'stages'|'stageLabel'|'guidance',number>;
  normalizeTagName(value:string):string;
  labelOf(field:StatusField,t?:StatusTranslate):string;
  meterValues(field:StatusField):{min:number;max:number;value:number};
  wireText(text:string):string;
  line(value:unknown,limit:number):string;
  formatBlock(spec:StatusBarSpec,t?:StatusTranslate):string;
  formatPrompt(block:string,rules:string,t:StatusTranslate):string;
  renderPattern(spec:StatusBarSpec,t?:StatusTranslate):string;
}
interface StatusRuleCompiler {
  compileRules(spec:StatusBarSpec,t:StatusTranslate):string;
  compileWorldEntry(spec:StatusBarSpec,t:StatusTranslate):LibraryEntry;
}

(() => {
  type Kind = StatusField['type'];
  type Theme = StatusBarSpec['theme'];
  type Motion = NonNullable<StatusBarSpec['motion']>;
  type Layout = NonNullable<StatusBarSpec['layout']>;
  type Ornament = NonNullable<StatusBarSpec['ornament']>;
  type Preset = 'romance' | 'rpg' | 'mystery';
  type LivePreset = 'romance' | 'rpg';
  const app = globalThis as typeof globalThis & {TAStatusLive:StatusRuleCompiler};

  const maxFields = 16;
  const limits = {title:96,label:64,value:384,number:1000000,options:24,option:64,rule:240,stages:8,stageLabel:48,guidance:160};
  const kinds: Record<Kind, string> = {text:'短文本', meter:'数值进度条', enum:'枚举状态', badge:'状态徽章', fold:'折叠栏', note:'提示行'};
  const themes: Record<Theme, string> = {
    starlight:'星缎暗夜', parchment:'宣纸卷轴', terminal:'终端面板', minimal:'极简清透',
    aurora:'极光流光玻璃', phone:'手机界面风', cyber:'赛博霓虹 HUD', scroll:'古风烫金卷轴',
    gothic:'哥特暗金彩窗', bento:'双栏拼图卡片',
  };
  const motions: Record<Motion, string> = {none:'关闭动效', shimmer:'流光扫过', breathe:'柔和呼吸'};
  const layouts: Record<Layout, string> = {single:'单栏', double:'双栏网格'};
  const ornaments: Record<Ornament, string> = {none:'无装饰', star:'星芒', feather:'羽毛', heart:'桃心', corner:'角花'};
  const presetNames: Record<Preset, string> = {romance:'日常恋爱', rpg:'冒险系统流', mystery:'古风悬疑'};
  const livePresetNames: Record<LivePreset,string> = {romance:'恋爱进展',rpg:'冒险生存'};
  const identity: StatusTranslate = text => text;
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

  function createPreset(name: Preset = 'romance', t: StatusTranslate = identity): StatusBarSpec {
    const preset = Object.hasOwn(presets,name) ? presets[name] : presets.romance;
    return {title:t(preset.title), tagName:'status', theme:preset.theme,
      fields:preset.fields.map(([type,label,value,max]) => type === 'meter'
        ? {type,label:t(label),value,min:0,max:max!}
        : {type,label:t(label),value:t(String(value))})};
  }

  function createLivePreset(name:LivePreset='romance',t:StatusTranslate=identity):StatusBarSpec {
    const adventure=name==='rpg';
    const spec=createPreset(adventure?'rpg':'romance',t);
    const stage=(min:number,max:number,label:string,guidance:string)=>({min,max,label:t(label),guidance:t(guidance)});
    const meter=spec.fields.find(field=>field.type==='meter')!;
    meter.stepLimit=adventure?20:5;
    meter.rule=t(adventure?'受伤时减少，治疗时恢复。':'守约时增加，失信时减少。');
    meter.stages=adventure ? [
      stage(0,19.999,'濒危','尽快寻求救治。'),stage(20,59.999,'受伤','谨慎行动，优先恢复。'),stage(60,100,'健康','可以继续探索。'),
    ] : [
      stage(0,29.999,'陌生','保持礼貌距离。'),stage(30,69.999,'熟稔','主动分享近况。'),stage(70,100,'亲密','坦诚表达牵挂。'),
    ];
    const state=spec.fields.find(field=>field.type==='badge')!;
    state.type='enum';
    state.options=[String(state.value),t(adventure?'探索中':'平静'),t(adventure?'战斗中':'失落')];
    state.rule=t(adventure?'按当前行动切换。':'随本轮互动调整情绪。');
    return {...spec,layout:'single',motion:'none',ornament:adventure?'corner':'heart',accentColor:adventure?'#76edc1':'#ebcb8e'};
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
  function meterValues(field: StatusField) {
    const [raw,denominator] = String(field.value ?? '').split('/');
    // Static scripts retain their historical one-unit fallback. For live
    // meters a valid fractional range may occupy the last unit of the scale.
    const dynamic=field.rule!==undefined || field.stages!==undefined || field.stepLimit!==undefined;
    const lower=number(field.min,0);
    const max = number(denominator,number(field.max,100));
    const min=dynamic && lower<max ? lower : Math.min(limits.number-1,lower);
    const upper = max > min ? max : min+1;
    return {min, max:upper, value:Math.max(min,Math.min(upper,number(raw,min)))};
  }

  const entities: Record<string,string> = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
    '{':'&#123;', '}':'&#125;', '`':'&#96;'};
  const wireText = (text: string) => text.replace(/[&<>"'{}`]/g,ch => entities[ch]!);
  function labelOf(field:StatusField,t:StatusTranslate=identity) {
    return line(field.label,limits.label).trim() || t(Object.hasOwn(kinds,field.type)?kinds[field.type]:kinds.text);
  }
  // Use the same encoder for the generated sample and manual sandbox overrides.
  function formatBlock(spec:StatusBarSpec,t:StatusTranslate=identity) {
    const tag=normalizeTagName(spec.tagName),rows=['<'+tag+'>'];
    for(const field of spec.fields.slice(0,maxFields)){
      const key=wireText(labelOf(field,t));
      if(field.type==='meter'){
        const {min,max,value}=meterValues(field);
        rows.push(key+' ['+min+'..'+max+']: '+value+'/'+max);
      }else rows.push(key+': '+wireText(line(field.value,limits.value)));
    }
    return [...rows,'</'+tag+'>'].join('\n');
  }
  function formatPrompt(block:string,rules:string,t:StatusTranslate) {
    return [t('每次回复末尾输出下面的完整状态块。逐行保留标签、键名、顺序和冒号后的空格，只更新值。'),
      t('每个值只占一行。文本中的 &、<、> 写成 &amp;、&lt;、&gt;。数值按范围填写为 当前值/上限。'),
      ...(rules?[rules]:[]),block].join('\n');
  }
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
    aurora:'--paper:linear-gradient(135deg,#132c38,#293a62 54%,#34264b);--ink:#effcff;--muted:#c4e4e8;--accent:#83f3df;--edge:#6bc7c9;--well:#263d5d;border-radius:18px;box-shadow:0 4px 20px #07192266',
    phone:'--paper:#f5f7fb;--ink:#182033;--muted:#5c6680;--accent:#6b6ff5;--edge:#cdd4e5;--well:#e8ecf5;border-radius:22px;font-family:system-ui,sans-serif',
    cyber:'--paper:linear-gradient(135deg,#0c1020,#15133a);--ink:#f5f4ff;--muted:#b8c1e8;--accent:#53f3ff;--edge:#a35cff;--well:#1b2050;border-radius:2px;box-shadow:0 0 18px #754cff66',
    scroll:'--paper:linear-gradient(135deg,#5e3216,#8a531f 48%,#42220f);--ink:#ffedbd;--muted:#e4c683;--accent:#ffd66d;--edge:#d7a653;--well:#70451e;border-radius:5px;font-family:serif;box-shadow:inset 0 0 0 3px #d7a65366',
    gothic:'--paper:linear-gradient(135deg,#15131d,#292130);--ink:#f6e8ce;--muted:#cfb9a1;--accent:#d5aa5a;--edge:#8f6b48;--well:#302638;border-radius:9px;box-shadow:inset 0 0 24px #0008',
    bento:'--paper:#f0f4f1;--ink:#1b2926;--muted:#5d7069;--accent:#d36e4c;--edge:#9cb5aa;--well:#dfeae3;border-radius:16px',
  };
  const glyphs = {star:'✦', feather:'🪶', heart:'♥', corner:'❧'};
  const skinDetails: Partial<Record<Theme,string>> = {
    aurora:'.qv-status-aurora{backdrop-filter:blur(12px);background:linear-gradient(115deg,#265f656e,#45346c98),var(--paper)}',
    phone:'.qv-status-phone h3{margin-inline:auto;padding:.25em 1.15em;border:0;border-radius:2em;background:var(--ink);color:var(--well)}',
    cyber:'.qv-status-cyber h3{letter-spacing:.12em;border-bottom:2px dashed var(--accent);text-shadow:0 0 .45em var(--accent)}',
    scroll:'.qv-status-scroll h3{border-block:3px double var(--accent);text-align:center;padding:.35em}',
    gothic:'.qv-status-gothic h3{border-radius:50% 50% 0 0;text-align:center;padding:.85em .5em .45em;background:repeating-linear-gradient(65deg,#522d42 0 1.6em,#806446 1.65em 1.72em,#293443 1.8em 3.4em)}',
    bento:'.qv-status-bento .qv-row,.qv-status-bento details,.qv-status-bento .qv-note{border-radius:12px;background:var(--well);padding:.65em .8em}',
  };
  function stylesheet(theme: Theme, spec: StatusBarSpec) {
    const rules = [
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
    ];
    if (skinDetails[theme]) rules.push(skinDetails[theme]!);
    if (spec.layout === 'double') rules.push('.qv-status-double{grid-template-columns:repeat(2,minmax(0,1fr))}', '.qv-status-double h3{grid-column:1/-1}');
    if (spec.ornament && Object.hasOwn(glyphs,spec.ornament))
      rules.push('.qv-status .qv-ornament{float:right;margin-inline-start:.5em;color:var(--accent)}');
    if (spec.motion === 'shimmer') rules.push(
      '@keyframes qv-shimmer{from{background-position:180% 0}to{background-position:-80% 0}}',
      '.qv-status-motion-shimmer{background:linear-gradient(110deg,transparent 38%,#ffffff34 50%,transparent 62%),var(--paper);background-size:220% 100%,100% 100%;animation:qv-shimmer 7s linear infinite}');
    if (spec.motion === 'breathe') rules.push(
      '@keyframes qv-breathe{from{filter:brightness(1)}50%{filter:brightness(1.13)}to{filter:brightness(1)}}',
      '.qv-status-motion-breathe{animation:qv-breathe 4.5s ease-in-out infinite}');
    if (spec.motion === 'shimmer' || spec.motion === 'breathe')
      rules.push('@media (prefers-reduced-motion: reduce){.qv-status-motion-'+spec.motion+'{animation:none}}');
    return '<style>'+rules.join('\n')+'</style>';
  }

  // Legacy syntax is reconstructed only to recognize an untouched bound
  // script. Both generations share the same wire escaping and meter captures.
  function patternFor(spec: StatusBarSpec, t: StatusTranslate, legacy: boolean) {
    const tag = normalizeTagName(spec.tagName);
    const start = '<'+tag+'>', end = '<\\/'+tag+'>';
    const nextLine = '[ \\t]*(?:\\r?\\n[ \\t]*)+';
    // Give padding a single possible split from the value, even on an empty
    // line. Otherwise a later missing field can retry every run of spaces.
    const separator = legacy ? ': ' : '[ \\t]*[:：][ \\t]*(?![ \\t])';
    const pattern = [start];
    for (const field of spec.fields.slice(0,maxFields)) {
      const key=regexLiteral(wireText(labelOf(field,t)));
      if(field.type==='meter'){
        const {min,max}=meterValues(field);
        const prefix=key+(legacy?' ':'[ \\t]*')+regexLiteral('['+min+'..');
        // The range in the fixed key supplies a real capture for a bare reading.
        const numeric = '-?[0-9]{1,7}(?:\\.[0-9]{1,3})?';
        const upper = min < 0 ? numeric : '(?:[1-9][0-9]{0,6}(?:\\.[0-9]{1,3})?|0\\.0{0,2}[1-9][0-9]{0,2})';
        const endKey = '\\]'+separator;
        pattern.push(prefix+'(?:'+regexLiteral(String(max))+endKey+'('+numeric+')\\/('+upper+')|('+
          regexLiteral(String(max))+')'+endKey+'('+numeric+'))');
      }else{
        // Text nodes cannot contain angle brackets or span lines. Leave any
        // trailing horizontal padding to nextLine, including for empty values.
        pattern.push(key+separator+(legacy?'([^<>\\r\\n]*)':'((?:[^<>\\r\\n]*[^<>\\r\\n \\t])?)'));
      }
    }
    pattern.push(end);
    if(legacy)return pattern.join('\\r?\\n');
    // Validate and capture the rows once, keeping all template group numbers.
    // Then consume exactly that tag pair (values cannot contain < or >), either
    // bare or with two matching fences on their own immediately adjacent lines.
    const open = (mark: string) => '(?<![^\\n])[ \\t]*'+mark+'(?:[ \\t]*[\\w+#.-]+)?[ \\t]*\\r?\\n[ \\t]*';
    const close = (mark: string) => '[ \\t]*\\r?\\n[ \\t]*'+mark+'[ \\t]*(?=\\r?\\n|$)';
    const marks = ['```','~~~'], block = start+'[^<>]*'+end;
    const validate = '(?=(?:'+open('(?:'+marks.join('|')+')')+')?'+pattern.join(nextLine)+')';
    return validate+'(?:'+[block,...marks.map(mark=>open(mark)+block+close(mark))].join('|')+')';
  }
  function renderPattern(spec: StatusBarSpec, t: StatusTranslate = identity) {
    return patternFor(spec,t,false);
  }
  function legacyFindRegex(spec: StatusBarSpec, t: StatusTranslate = identity) {
    return '/'+patternFor(spec,t,true)+'/g';
  }
  function compileStatusBar(spec: StatusBarSpec, t: StatusTranslate = identity) {
    const title = line(spec.title,limits.title).trim() || t('当前状态');
    const theme = Object.hasOwn(themes,spec.theme) ? spec.theme : 'starlight';
    const classes = ['qv-status','qv-status-'+theme];
    if (spec.layout === 'double') classes.push('qv-status-double');
    if (spec.motion === 'shimmer' || spec.motion === 'breathe') classes.push('qv-status-motion-'+spec.motion);
    const accent = typeof spec.accentColor === 'string' && spec.accentColor.length === 7 && /^#[\da-f]{6}$/i.test(spec.accentColor)
      ? ' style="--accent:'+spec.accentColor+'"' : '';
    const ornament = spec.ornament && spec.ornament !== 'none' && Object.hasOwn(glyphs,spec.ornament)
      ? '<span class="qv-ornament" aria-hidden="true">'+glyphs[spec.ornament]+'</span>' : '';
    const html = [templateLiteral(stylesheet(theme,spec)+'<section class="'+classes.join(' ')+'"'+accent+'><h3>'+ornament+'<code>')+
      replacementLiteral(title)+'</code></h3>'];
    let groups = 0;
    const group = () => '$'+(++groups);
    for (const field of spec.fields.slice(0,maxFields)) {
      const type = Object.hasOwn(kinds,field.type) ? field.type : 'text';
      const label = labelOf(field,t);
      const literal = replacementLiteral(label);
      const caption = '<strong class="qv-label"><code>'+literal+'</code></strong>';
      if (type === 'meter') {
        const {min} = meterValues(field);
        // Only one branch contributes each half of the readout in the replacement.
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
        const content = '<code>'+group()+'</code>';
        if (type === 'fold') html.push('<details><summary><code>'+literal+'</code></summary>'+content+'</details>');
        else if (type === 'note') html.push('<p class="qv-note">'+caption+' '+content+'</p>');
        else html.push('<div class="qv-row">'+caption+(type === 'badge' || type === 'enum' ? '<span class="qv-badge">'+content+'</span>' : content)+'</div>');
      }
    }
    html.push('</section>');
    const source = renderPattern(spec,t), greetingBlock = formatBlock(spec,t), replaceString = html.join('');
    const regexScript = {scriptName:title,findRegex:'/'+source+'/g',replaceString,trimStrings:[] as string[],placement:[2],
      disabled:false,markdownOnly:true,promptOnly:false,runOnEdit:true,substituteRegex:0,minDepth:null,maxDepth:null};
    const rules=app.TAStatusLive.compileRules(spec,t),worldEntry=app.TAStatusLive.compileWorldEntry(spec,t);
    const promptRule=formatPrompt(greetingBlock,rules,t);
    return {promptRule,regexScript,greetingBlock,sampleRendered:greetingBlock.replace(new RegExp(source,'g'),replaceString),rules,worldEntry};
  }
  const protocol:StatusProtocol={limits,maxFields,normalizeTagName,labelOf,meterValues,wireText,line,formatBlock,formatPrompt,renderPattern};
  Object.assign(globalThis,{TAStatusBuilder:{...protocol,kinds,themes,motions,layouts,ornaments,presetNames,livePresetNames,
    createPreset,createLivePreset,compileStatusBar,legacyFindRegex}});
})();
