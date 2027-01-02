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
  const app=globalThis as typeof globalThis & {TAI18n?:{prefs?:{lang?:string};t?(key:string):string}};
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
    return copyDesign(original,options);
  }
  function copyDesign(original:Document,options:{name?:string;asTemplate?:boolean;templateSummary?:string}){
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
  // Writing presets are independent from the five interactive chat designs.
  // The rule bodies are authored material, kept verbatim across UI languages.
  const writingDesigns=[
    {id:'authoring_clean_craft',name:'写卡专用 · 质感与去套话通用版',
      summary:'用职业动作、个人选择与说话习惯写出人物差异。',
      rules:[
        ['具体的生活细节','先找出材料里最能区分这个人的一件事。把性格落在一次有代价的选择上，写清他当时想得到什么，怕失去什么，最后为谁让了一步。人物有彼此矛盾的习惯时，交代各自出现的条件。把职业写进手上的步骤、经常检查的地方、特别在意的差错。材料没有给出具体履历时，保留不确定处，别用凭空补出的往事解释一切。'],
        ['自然的语言','用原文语言的自然语序。让动作找到具体的主语和对象，删去翻译腔的连接词、抽象的程度副词以及可以套在任何人身上的赞美。每处感官描写都要能改变判断或行动。例如潮湿让纸张粘住，他会先分开纸角再翻页。选一处最贴切的触觉、声音或气味，给读者留下辨认的空间。相邻两段换一个观察角度，避免重复解释同一件事。'],
        ['对白与动机','给每个人一套说话习惯。谁爱先报数字，谁先问对方来意，谁遇到难题会改用敬称，都应随处境自然显露。对白里让此刻的目的先行，关系远近从称呼和省略里透出。写世界设定时，说明规矩由谁执行，普通人如何发现规矩变了，违反它会付出什么。沿用已有专名、时间、视角和因果，只在任务指定的栏位里展开。'],
      ]},
    {id:'authoring_literary_restraint',name:'写卡专用 · 冷峻白描与克制张力版',
      summary:'让精确的动词、物件位置和未说出口的话承载张力。',
      rules:[
        ['动作与空间','从已有材料中挑出一个能看见的动作，用最准确的动词写下。先弄清屋里有哪些人，门朝哪里开，光从哪一侧来。盯住手里的东西，从谁手里交到谁手里，放下以后还在原处。下一步动作要接得上距离、姿势与时间。换场时留一个可以确认方位的物件或声音。只写当前视角能知道的事实，保留材料里的未知。'],
        ['留白与张力','紧要处用短句，一句只落一个动作。需要交代因果时，允许句子慢下来。人物犹豫，可以写他把已经收好的工具又摆回桌面。让读者自己发现这一步多余。情绪藏在反常的次序、停顿和改变的称呼里。删去替人物宣告心情的旁白，删去重复描画同一种气氛的比喻。动静之间留一点时间，让先前的选择显出后果。'],
        ['克制的叙述','每句对白都有具体对象，保留他们各自的词汇、身份和知情范围。面对同一件事，有人追问时间，有人只问钥匙在哪。容许答非所问，前提是读者能从细节辨出回避的是什么。写世界规则时，先写一条限制，再写它如何改变日常做法。收束在确实发生的变化上，省去说教、感叹和抒情总结。既有事实与字段用途始终优先。'],
      ]},
  ] as const;
  const writingDescriptions=freeze(writingDesigns.map(({id,name,summary})=>({id,name,summary})));
  export function listAuthoring(){return writingDescriptions;}
  export function getAuthoring(id:string){
    const design=writingDesigns.find(item=>item.id===id);
    if(!design)return;
    const key=(app.TAI18n?.prefs?.lang ?? 'zh')+':'+id;
    const cached=docs.get(key);
    if(cached)return cached;
    const prompts=design.rules.map(([name,content],index)=>({identifier:id+'_'+index,
      name:app.TAI18n?.t?.(name) ?? name,role:'system',content}));
    const order=prompts.map(({identifier})=>({identifier,enabled:true}));
    const {preset}=TAChatPresets.importNativePreset({prompts,prompt_order:[{character_id:100001,order}]},
      {id,name:design.name});
    preset.meta.isTemplate=true;
    preset.meta.templateSummary=design.summary;
    docs.set(key,freeze(preset));
    return preset;
  }
  export function instantiateAuthoring(id:string,options:{name?:string;asTemplate?:boolean;templateSummary?:string}={}){
    const doc=getAuthoring(id);
    if(!doc)throw Error('chatPreset.invalid');
    return copyDesign(doc,options);
  }
  export function createBlankTemplate(name:string,summary?:string){
    return PresetLayout.create([],{name,asTemplate:true,templateSummary:summary});
  }
}
