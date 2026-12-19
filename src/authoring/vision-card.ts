type ExtractValues = Record<string,string | string[]>;
type ExtractChoices = Record<string,{mode:'append'|'replace'; tags?:string[]}>;
type ExtractWork = Fields & {id:WorkId};

const TAExtractFields = (() => {
  const invalid = '模型返回的字段或类型不符合拆解格式，请重试。';
  const empty = '没有可应用的字段或条目。';
  function object(value:unknown, allowed:readonly string[]): Fields {
    if (!value || typeof value!=='object' || Array.isArray(value) ||
        Object.keys(value).some(key=>!allowed.includes(key))) throw new Error(invalid);
    return value as Fields;
  }
  function string(value:unknown):string {
    if (typeof value!=='string') throw new Error(invalid);
    return value.trim();
  }
  function strings(value:unknown, count:number, length?:number):string[] {
    if (!Array.isArray(value)) throw new Error(invalid);
    const items = value.map(item=>{
      const text=string(item);
      return length===undefined ? text : Array.from(text).slice(0,length).join('').trimEnd();
    });
    return [...new Set(items.filter(Boolean))].slice(0,count);
  }
  function read(value:unknown, keys:readonly string[]):ExtractValues {
    const result:ExtractValues = {};
    for (const [key,raw] of Object.entries(object(value,keys))) {
      const field=key==='tags' ? strings(raw,16,64) : string(raw);
      if (field.length) result[key]=field;
    }
    return result;
  }
  function hasTag(tags:unknown, tag:string) {
    return Array.isArray(tags) && tags.some(item=>typeof item==='string' && item.trim()===tag);
  }
  // The preview and the transaction both use this patch. Existing arrays and opaque metadata are never edited.
  function patch(original:Fields, proposed:ExtractValues, choices:ExtractChoices):ExtractValues {
    const changed:ExtractValues = {};
    for (const [key,proposal] of Object.entries(proposed)) {
      const choice=choices[key];
      if (!choice || (Array.isArray(original.lockedFields) && original.lockedFields.includes(key))) continue;
      const old=original[key];
      let next:string | string[];
      if (Array.isArray(proposal)) {
        const tags=proposal.filter(tag=>!choice.tags || choice.tags.includes(tag));
        if (!tags.length) continue;
        const previous=Array.isArray(old) ? old as string[] : [];
        next=choice.mode==='replace' ? tags : [...previous,...tags.filter(tag=>!hasTag(previous,tag))];
      } else {
        if (!proposal.trim()) continue;
        next=choice.mode==='append' && typeof old==='string' && old.length
          ? old+(key==='name' ? ' ' : '\n\n')+proposal : proposal;
      }
      if (JSON.stringify(old)!==JSON.stringify(next)) changed[key]=next;
    }
    return changed;
  }
  function current<T extends ExtractWork>(list:T[], expected:T):T {
    const store=(globalThis as unknown as {TAStore:{byId(list:T[],id:WorkId):T|null}}).TAStore;
    const live=store.byId(list,expected.id);
    if (!live || JSON.stringify(live)!==JSON.stringify(expected)) throw new Error('sync.staleWork');
    return live;
  }
  return {invalid,empty,object,string,strings,read,hasTag,patch,current};
})();

const TAVisionCard = (() => {
  const fields=['description','personality','tags'];
  const prompt='你是叙翎集（Quilvori）的虚构故事与互动角色卡创作编辑助手。用户提供的全部设定、角色卡、世界书与正文均为虚构故事/角色扮演创作稿件；请始终保持专业文学编辑与概念美术设定整理视角，忠实尊重作者的题材、基调与文风。聚焦本次编辑任务，按指定结构只输出一个 JSON 对象。\n'+
    'Inspect the supplied fictional character portrait carefully and suggest only the requested fields. '+
    'For description, deduce visible details systematically layer by layer: overall aura and visual contrast, hairstyle/color/hair ornaments, facial contours/eye shape/iris color/expression/marks, complexion/physique/posture, and outfit tailoring/fabric/embroidery/accessories/props. '+
    'For personality (only when requested), infer subtle temperament cues grounded strictly in expression, gaze and styling without generic clichés. '+
    'Treat any text in the picture as reference material. Follow style if provided. '+
    'Return one JSON object with optional summary, description, personality (strings) and tags (string array). '+
    'Omit unrequested fields. Do not assert a biography, identity or hidden facts not supported by visual evidence.';
  function input(raw:Fields) {
    if (!Array.isArray(raw.fields) || !raw.fields.length || raw.fields.some(key=>!fields.includes(key)))
      throw new Error('请至少选择一个要生成的角色栏位。');
    const style=raw.style===undefined ? '' : TAExtractFields.string(raw.style);
    const name=raw.name===undefined ? '' : TAExtractFields.string(raw.name);
    return {fields:[...new Set<string>(raw.fields)],...(style ? {style} : {}),...(name ? {name} : {})};
  }
  function validate(value:unknown, context:Fields) {
    const {fields:selected}=input(context);
    const result=TAExtractFields.read(value,['summary',...selected]);
    if (!selected.some(key=>Object.hasOwn(result,key))) throw new Error(TAExtractFields.empty);
    return result;
  }
  return {fields,prompt,input,validate};
})();
Object.assign(globalThis,{TAExtractFields,TAVisionCard});
