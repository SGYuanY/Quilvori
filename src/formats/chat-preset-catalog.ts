// The catalog consists of original, local example documents. A user always
// edits a fresh copy, never the shared document used to create it.
namespace TAChatPresetCatalog {
  type Document=TAChatPresets.ChatPresetDocument;
  const designs=[
    {id:'modern_immersive',name:'现代日常 · 沉浸互动版',summary:'让生活里的小事自然引出下一次选择，适合日常相处与慢热关系。',
      tags:['现代','日常','互动'],temperature:.82,limit:1100,pov:'second_person',pace:'compact',
      focus:'日常里的小转折',rule:'Give the scene a practical clock: a bus about to leave, a pot coming to a boil, a shop closing. Let a routine choice expose a preference. Carry one changed detail into the next exchange.',
      selected:['physical_space','senses','spoken','beats','open_hook','mobile']},
    {id:'epic_fantasy',name:'奇幻古风 · 大世界史诗版',summary:'把行程、阵营与力量的代价写进场景，适合异域冒险和古风群像。',
      tags:['奇幻','古风','群像'],temperature:.87,limit:2400,pov:'limited_third',pace:'expanded',
      focus:'世界法则与代价',rule:'Reveal a law of the setting through its price in time, material or allegiance. Track distance and the speed of news. Give a faction a local representative with a concrete interest before describing its reach.',
      selected:['knowledge','character_anchor','classical','ensemble','physical_space','scene_end']},
    {id:'intimate_emotion',name:'细腻情感 · 人物张力版',summary:'从停顿、言外之意和反常习惯看关系变化，适合双人戏与内心戏。',
      tags:['情感','留白','人物'],temperature:.78,limit:1700,pov:'first_person',pace:'expanded',
      focus:'说出口和没说出口的事',rule:'Give the speaker a private wish and a public reason for speaking. Let the gap show in a choice of address or an interrupted familiar gesture. Move trust by one observable step. Leave the other person free to disagree.',
      selected:['restraint','spoken','character_anchor','senses','specific_detail','scene_end']},
    {id:'mystery_pacing',name:'快节奏剧情 · 悬疑推理版',summary:'把线索与推断分开，按可追溯的因果推进，适合调查、追踪与反转。',
      tags:['悬疑','推理','快节奏'],temperature:.68,limit:1400,pov:'limited_third',pace:'compact',
      focus:'可复查的线索',rule:'Let a clue change one plausible hypothesis. Separate the witness claim from the physical trace. Preserve prior evidence across turns. Reveal the next contradiction through a test the player can choose to pursue.',
      selected:['knowledge','physical_space','brisk','no_echo','open_hook','direct']},
    {id:'lite_fast',name:'极简轻量 · 省 Token 直出版',summary:'用简短的回应推进一个动作，适合移动端和短上下文模型。',
      tags:['轻量','短回复'],temperature:.72,limit:680,pov:'second_person',pace:'compact',
      focus:'单拍推进',rule:'Answer the latest action with one change and a clear opening. Omit setup that both participants already know.',
      selected:['direct','no_echo']},
  ];
  function freeze<T>(value:T):T{
    if(value && typeof value==='object' && !Object.isFrozen(value)){
      for(const child of Object.values(value))freeze(child);
      Object.freeze(value);
    }
    return value;
  }
  const descriptions=freeze(designs.map(({id,name,summary,tags})=>({id,name,summary,tags})));
  const app=globalThis as typeof globalThis & {TAI18n?:{prefs?:{lang?:string}}};
  const docs=new Map<string,Document>();
  export function list(){return descriptions;}
  export function get(id:string){
    const design=designs.find(d=>d.id===id);
    if(!design)return;
    // PresetLayout resolves group and mode labels when it builds the document.
    const key=(app.TAI18n?.prefs?.lang ?? 'zh')+':'+id;
    const cached=docs.get(key);
    if(cached)return cached;
    const {pov,pace,selected,focus,rule,summary,name,tags,limit,temperature}=design;
    const rules=TAChatPresetRecipes.listOfficial().filter(item=>
      item.exclusiveGroup==='pov_mode' || item.exclusiveGroup==='reply_pace' ||
      ['player_agency','chinese',...selected].includes(String(item.id)));
    const off=new Set(rules.filter(item=>(item.exclusiveGroup==='pov_mode' && item.id!==pov) ||
      (item.exclusiveGroup==='reply_pace' && item.id!==pace)).map(item=>String(item.id)));
    const doc=PresetLayout.create([{id:'scene_'+id,name:focus,category:'prose',placement:'main',role:'system',
      content:'<scene_contract>\nWrite the next scene in Chinese with {{char}} and {{user}}. '+rule+'\n</scene_contract>'},...rules],
      {name,asTemplate:true,templateSummary:summary},off);
    doc.id=id;
    doc.meta.tags=[...tags];
    Object.assign(doc.rawParams,{temperature,top_p:.95,openai_max_tokens:limit,openai_max_context:16384});
    docs.set(key,freeze(doc));
    return doc;
  }
  export function instantiate(id:string,options:{name?:string;asTemplate?:boolean;templateSummary?:string}={}){
    const original=get(id);
    if(!original)throw Error('chatPreset.invalid');
    const doc=saveAsTemplate(original,{name:options.name,summary:options.templateSummary});
    if(!options.asTemplate){
      delete doc.meta.isTemplate;
      delete doc.meta.templateSummary;
    }
    return doc;
  }
  export function saveAsTemplate(doc:Document,options:{name?:string;summary?:string}={}){
    if(!TAChatPresets.valid(doc))throw Error('chatPreset.invalid');
    const copy=structuredClone(doc);
    copy.id=TAChatPresets.uid('chat');
    if(options.name!==undefined)copy.name=options.name;
    const meta=copy.meta;
    meta.createdAt=meta.updatedAt=new Date().toISOString();
    meta.derivedFrom=null;
    delete meta.linkedWorks;
    meta.isTemplate=true;
    if(options.summary!==undefined)meta.templateSummary=options.summary;
    if(!TAChatPresets.valid(copy))throw Error('chatPreset.invalid');
    return copy;
  }
  export function createBlankTemplate(name:string,summary?:string){
    return PresetLayout.create([],{name,asTemplate:true,templateSummary:summary});
  }
}
