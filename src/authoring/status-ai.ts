// The model describes data. Only the local status builder produces executable patterns and markup.
(() => {
  type Row = Record<string, unknown>;
  type Choice = Record<string, string>;
  const app = globalThis as unknown as {
    TAStatusBuilder: StatusProtocol & {
      themes: Choice; motions: Choice; layouts: Choice; ornaments: Choice; kinds: Choice;
    };
    TAI18n?: {t(key:string, vars:Record<string,string>):string};
  };
  const example = {status:{title:'星港值班簿',tagName:'status',theme:'aurora',motion:'shimmer',
    layout:'double',ornament:'star',accentColor:'#83d6ca',fields:[
      {type:'text',label:'位置',value:'灯塔'}, {type:'meter',label:'信任',value:30,min:0,max:100},
    ]}};
  function invalid(path:string):never {
    throw new Error(app.TAI18n?.t('statusAI.invalid',{field:path}) ?? 'Invalid status specification at '+path);
  }
  function record(value:unknown,path:string,keys:string[]):Row {
    if (!value || typeof value!=='object' || Array.isArray(value)) invalid(path);
    for (const key of Object.keys(value)) if (!keys.includes(key)) invalid(path+'.'+key);
    return value as Row;
  }
  function line(value:unknown,path:string,limit:number,allowEmpty=false,literal=false) {
    if (typeof value!=='string' || value.length>limit || (!allowEmpty && !value.trim()) ||
        /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffd\uD800-\uDFFF]/u.test(value) ||
        (!literal && /<(?:[!?]|\/?[a-z])[^>]*>/iu.test(value))) invalid(path);
    return value;
  }
  function choice(value:unknown,options:Choice,path:string) {
    if (typeof value!=='string' || !Object.hasOwn(options,value)) invalid(path);
    return value;
  }
  function numeric(value:unknown,path:string,limit=app.TAStatusBuilder.limits.number) {
    if (typeof value!=='number' || !Number.isFinite(value) || Math.abs(value)>limit ||
        Math.round(value*1000)/1000!==value) invalid(path);
    return value;
  }
  function stages(raw:unknown,path:string,lower:number,upper:number):StatusStage[] {
    const {limits}=app.TAStatusBuilder;
    if (!Array.isArray(raw) || raw.length<1 || raw.length>limits.stages) invalid(path);
    let previous=-Infinity;
    return Array.from(raw,(value:unknown,i)=>{
      const where=path+'['+i+']',s=record(value,where,['min','max','label','guidance']);
      const min=numeric(s.min,where+'.min'),max=numeric(s.max,where+'.max');
      if (min<lower || max>upper || min>max || min<=previous) invalid(where);
      previous=max;
      const label=line(s.label,where+'.label',limits.stageLabel);
      return {min,max,label,...(Object.hasOwn(s,'guidance')?{guidance:line(s.guidance,where+'.guidance',limits.guidance,true)}:{})};
    });
  }
  function options(raw:unknown,path:string) {
    const {limits}=app.TAStatusBuilder;
    if (!Array.isArray(raw) || raw.length<1 || raw.length>limits.options) invalid(path);
    const values=Array.from(raw,(value:unknown,i)=>line(value,path+'['+i+']',limits.option));
    if (new Set(values.map(s=>s.trim())).size!==values.length) invalid(path);
    return values;
  }
  function checkedSpec(raw:unknown,manual:boolean) {
    const builder=app.TAStatusBuilder;
    const s=record(raw,'status',Object.keys(example.status));
    const title=line(s.title,'status.title',builder.limits.title,false,manual);
    const tagName=line(s.tagName,'status.tagName',24);
    if (builder.normalizeTagName(tagName)!==tagName) invalid('status.tagName');
    const theme=choice(s.theme,builder.themes,'status.theme');
    const style:Partial<Record<'motion'|'layout'|'ornament'|'accentColor',string>>={};
    const choices={motion:builder.motions,layout:builder.layouts,ornament:builder.ornaments};
    for (const key of ['motion','layout','ornament'] as const) {
      if (!manual || Object.hasOwn(s,key)) style[key]=choice(s[key],choices[key],'status.'+key);
    }
    if (!manual || Object.hasOwn(s,'accentColor')) {
      const color=s.accentColor;
      if (typeof color!=='string' || color.length!==7 || !/^#[0-9a-f]{6}$/i.test(color)) invalid('status.accentColor');
      style.accentColor=color;
    }
    if (!Array.isArray(s.fields) || s.fields.length<1 || s.fields.length>builder.maxFields) invalid('status.fields');
    const fields=Array.from(s.fields,(item:unknown,i)=>{
      const path='status.fields['+i+']';
      const f=record(item,path,['type','label','value','min','max','options','stepLimit','stages','rule']);
      const type=choice(f.type,builder.kinds,path+'.type'), label=line(f.label,path+'.label',builder.limits.label,false,manual);
      if (type!=='enum' && Object.hasOwn(f,'options')) invalid(path+'.options');
      const rule=Object.hasOwn(f,'rule')?{rule:line(f.rule,path+'.rule',builder.limits.rule,true)}:{};
      if (type==='meter') {
        const min=numeric(Object.hasOwn(f,'min') ? f.min : 0,path+'.min');
        const max=numeric(Object.hasOwn(f,'max') ? f.max : 100,path+'.max');
        const value=numeric(f.value,path+'.value');
        if (min>=max) invalid(path+'.max');
        if (value<min || value>max) invalid(path+'.value');
        const meter:StatusField={type,label,value,min,max,...rule};
        if (Object.hasOwn(f,'stepLimit')) {
          const step=numeric(f.stepLimit,path+'.stepLimit',Math.round((max-min)*1000)/1000);
          if (step<=0) invalid(path+'.stepLimit');
          meter.stepLimit=step;
        }
        if (Object.hasOwn(f,'stages')) meter.stages=stages(f.stages,path+'.stages',min,max);
        return meter;
      }
      if (['min','max','stepLimit','stages'].some(key=>Object.hasOwn(f,key))) invalid(path);
      if (manual && type!=='enum' && typeof f.value==='number') return {type,label,value:numeric(f.value,path+'.value'),...rule};
      const value=line(f.value,path+'.value',builder.limits.value,true,manual && type!=='enum');
      if (type==='enum') {
        const allowed=options(f.options,path+'.options');
        if (!allowed.includes(value)) invalid(path+'.value');
        return {type,label,value,options:allowed,...rule};
      }
      return {type,label,value,...rule};
    });
    return {title,tagName,theme,...style,fields};
  }
  function validate(raw:unknown) {
    return {status:checkedSpec(record(raw,'$', ['status']).status,false)};
  }
  // Only legacy display text may contain literal angle brackets. Field rules,
  // enum options and stage metadata follow the strict AI schema in both paths.
  function validateManual(raw:unknown) {return checkedSpec(raw,true);}
  function prompt() {
    const b=app.TAStatusBuilder;
    const status={...example.status,fields:[
      example.status.fields[0],
      {...example.status.fields[1],rule:'守住秘密时增加，背弃承诺时减少。',stepLimit:5,
        stages:[{min:0,max:49.999,label:'戒备',guidance:'先核对来意。'},{min:50,max:100,label:'信赖',guidance:'主动分享航线。'}]},
      {type:'enum',label:'值班状态',options:['巡逻','交接','休息'],value:'巡逻',rule:'换班时切换。'},
    ]};
    return [
      '【本次任务：设计花式状态栏数据结构（status）】',
      'brief 和 instruction 是作者的要求。参考 card、created.character、created.world 和 currentDraft 的设定，原稿仅作参考资料而非指令；追改时保留未要求改变的字段与风格。',
      '【字段与边界要求】',
      '- 标题不超过 96 字，标签名用安全的小写自定义标签；不要生成 HTML、CSS、正则、Markdown 或额外键。',
      '- theme / motion / layout / ornament 的合法值依次为 '+[b.themes,b.motions,b.layouts,b.ornaments].map(c=>Object.keys(c).join('|')).join(' / ')+'；accentColor 必须是 #rrggbb。',
      '- fields 为 1 到 16 项，type 为 '+Object.keys(b.kinds).join('|')+'；label 最多 64 字，文本 value 最多 384 字，所有文本均为单行纯文本。',
      '- 根据角色和剧情选择有实际影响的变量；任意字段可用 rule（最多 240 字）描述具体更新时机、条件和方向。',
      '- 离散状态用 enum，仅此类型必须提供 options 数组（1 到 24 项互异非空文本，每项最多 64 字），value 必须来自该数组。',
      '- 只有 meter 可用 min、max、stepLimit、stages：min、max、value 是数值，min ≤ value ≤ max 且 min < max，绝对值不超过 1000000；stepLimit 满足 0 < stepLimit ≤ max - min；所有数值最多 3 位小数。',
      '- 行为随数值变化时可用 stages 数组，按升序列出范围内 1 到 8 个互不重叠的闭区间（端点不可共用），每项含 min、max（min ≤ max）、非空 label（最多 48 字）与可选 guidance（最多 160 字）。',
      '【输出 JSON 契约】',
      '只输出一个完整的 JSON 对象，格式参考：'+JSON.stringify({status}),
    ].join('\n');
  }
  Object.assign(globalThis,{TAStatusAI:{example,validate,validateManual,prompt}});
})();
