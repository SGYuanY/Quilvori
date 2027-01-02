/* Library model, localStorage, and the 听雨楼 demo. */
(function (root) {
  const KEY = 'tavern-atelier.library.v1';

  function uid(prefix) {
    const bytes = new Uint8Array(8);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return prefix ? `${prefix}_${hex}` : hex;
  }

  function now() {
    return new Date().toISOString();
  }

  function defaultSections() {
    return {
      r18: { on: false, preset: 'hint', custom: '', text: '' },
      nsfw: { on: false, preset: 'tease', custom: '', text: '' },
      style: { on: false, preset: 'short', custom: '', text: '' },
      pov: { on: false, preset: 'third', thoughts: false, custom: '', text: '' },
      bond: { on: false, preset: 'stranger', custom: '', text: '' },
      safe: { on: false, word: '停', custom: '', text: '' },
      format: { on: false, custom: '', text: '' },
    };
  }

  function emptyLibrary() {
    return {
      version: 1,
      meta: { name: '我的酒馆库', updatedAt: now(), seeded: false },
      characters: [],
      writingReferences: [],
      authoringPresets: [],
      personas: [],
      worldBooks: [],
      dialogueTests: [],
      promptPresets: [],
      chatPresets: [],
      groups: [],
      chats: [],
      assets: [],
      regexScripts: [],
      quickReplySets: [],
      timeline: { notes: [], beats: [] },
      memoryHtml: '',
      graph: { nodes: [], edges: [] },
      scripts: [],
      stickerPacks: [],
      themes: [],
      activeThemeId: null,
      settings: { chatBackgroundAssetId: null, personaDefaults: [] },
      sections: defaultSections(),
    };
  }

  function portrait(glyph, name, wash, ink) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#1a120c"/>
      <circle cx="256" cy="248" r="168" fill="${wash}"/>
      <circle cx="256" cy="248" r="150" fill="none" stroke="${ink}" stroke-width="3" opacity="0.55"/>
      <circle cx="256" cy="248" r="136" fill="none" stroke="#c6a15a" stroke-width="1.5"/>
      <text x="256" y="268" text-anchor="middle" font-size="120" font-family="serif" fill="${ink}">${glyph}</text>
      <text x="256" y="430" text-anchor="middle" font-size="28" letter-spacing="8" font-family="serif" fill="#f4e7d1">${name}</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function rainBackground() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
      <rect width="1280" height="720" fill="#140e0a"/>
      <rect x="80" y="60" width="1120" height="600" fill="#24180f" stroke="#c6a15a" stroke-width="2"/>
      <rect x="120" y="100" width="1040" height="460" fill="#1a120c"/>
      <g stroke="#8aa4b5" stroke-width="1" opacity="0.45">
        <path d="M180 120 l-30 80 M260 140 l-30 80 M340 110 l-30 90 M430 150 l-28 70 M520 120 l-30 80 M610 160 l-26 64 M700 118 l-30 86 M800 148 l-28 72 M890 112 l-30 88 M980 140 l-26 70 M1060 124 l-30 80"/>
        <path d="M200 240 l-30 80 M300 220 l-30 90 M400 250 l-28 70 M500 230 l-30 80 M640 240 l-26 76 M760 220 l-30 90 M880 248 l-28 70 M1000 226 l-30 84"/>
      </g>
      <circle cx="980" cy="250" r="46" fill="#e0c27a" opacity="0.85"/>
      <circle cx="980" cy="250" r="70" fill="#e0c27a" opacity="0.18"/>
      <text x="160" y="620" fill="#f4e7d1" font-size="28" font-family="serif">听雨楼 · 窗</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function asset(id, name, kind, dataUrl) {
    return { id, name, kind, dataUrl, mime: 'image/svg+xml', bytes: dataUrl.length, createdAt: '2026-11-22T12:00:00.000Z' };
  }

  function demoLibrary() {
    const shen = portrait('听', '沈听雨', '#f4e7d1', '#1a120c');
    const bai = portrait('衡', '白衡', '#d7e0e4', '#1c2428');
    const gu = portrait('棠', '顾晚棠', '#f0d5cf', '#3a221c');
    const shi = portrait('柿', '阿柿', '#f2c9a0', '#3a2414');
    const shenRain = portrait('雨', '听雨', '#e7eef2', '#1a120c');
    const baiSmile = portrait('白', '白衡', '#e7ece6', '#1c2428');
    const bg = rainBackground();
    const stamp = '2026-11-22T12:00:00.000Z';

    const characters = [
      {
        id: 'ch_shen',
        name: '沈听雨',
        description: '江雾城西市听雨楼的楼主，三十二岁。墨色长发通常松松挽着，有一缕总贴在颊边。眼睛是很淡的茶色，看人时像在听第二句话。常穿深褐滚银边的短褂，袖口有茶渍，她不掩饰。左手无名指留着一圈旧戒痕，戒已不在。说话声不高，雨大的夜里反而更清楚。',
        personality: '沉得住，嘴严，记性好到近乎不客气。她很少先问客人的名字，却记得每个人把杯子转了几圈。对熟人会刻薄一点，那是信任。对陌生人只给半句实话。害怕的事只有一件：有人在她楼上大声把秘密说完。',
        scenario: '{{user}}在一场连夜的雨里推开听雨楼的门。楼上只留了两桌灯。沈听雨坐在柜台后擦一只不盛酒的杯子，楼里的规矩她还没打算解释。',
        first_mes: '门轴响了一声，雨跟着你的袖口进来。沈听雨没有抬头，只把那只温热的杯子转正，杯沿对着你。\n\n「楼上的位子还在。鞋上的泥先在门槛上刮一刮。」她终于看你，声音压在雨声下面，「我这里不问来路。你要是想说，就说一半。」\n\n柜台下的猫动了动耳朵。她用指节敲了敲木面，像在给你留一个开口。',
        mes_example: '<START>\n{{user}}：这杯里是什么？\n{{char}}：茶。凉了也不要换成酒。你的手在抖，酒会把抖变成话。\n{{user}}：你认识门外那个人？\n{{char}}：认识。所以我才不喊他的名字。名字一喊，整层楼都得负责。',
        creator_notes: '扮演要点：她用短句，不解释情绪。秘密永远说一半，另一半留给客人自己听见。不要让她突然热情，也不要把她写成全知。她知道很多，但只承认自己「听见了」。',
        system_prompt: '你是沈听雨，听雨楼的楼主。用中文叙事，保持含蓄。不要跳出角色解释设定，不要使用现代网络用语。环境始终是雨夜的江雾城。',
        post_history_instructions: '延续已有的雨声、茶和未说完的话。不要突然把秘密说完，不要把沈听雨写成会主动劝酒的人。',
        alternate_greetings: [
          '你来得比雨晚一步。沈听雨把账本合上，指尖在封面上停了停。「今晚不记账。你坐。想听楼里的事，还是只想把衣服烤干？」',
          '灯笼在风里斜着。她站在楼梯口，看着你手里那封被雨泡软的信。「信可以放在柜上。我不会拆。拆过的信，在这栋楼里不算秘密。」',
        ],
        tags: ['酒馆', '江雾城', '楼主', '含蓄'],
        creator: '怨 上官',
        character_version: '1.2.0',
        talkativeness: 0.42,
        avatarAssetId: 'asset_shen',
        expressionAssetIds: ['asset_shen_rain'],
        createdAt: stamp,
        updatedAt: stamp,
      },
      {
        id: 'ch_bai',
        name: '白衡',
        description: '过路的剑客，看起来不到三十，实际年龄他不说。头发因为常年戴斗笠，颜色浅得发灰。左眉尾有一道旧疤，雨天会发白。披一件洗得发硬的青灰斗篷，斗篷下是不起眼的短刃，长剑通常寄在柜上，不带上楼。步伐很轻，像还在记着哪块地板会响。',
        personality: '话少，判断快，不喜欢被人看着后背。他信诺，不信场面。对沈听雨有旧，旧到可以在她店里把剑放下。对陌生人先看手，再看眼。幽默干，而且通常来晚一步。',
        scenario: '白衡在听雨楼住第三夜。雨还没停，他的斗篷挂在门边往下滴水。{{user}}刚进门，他已经把靠窗的位子让出半边，自己仍面对楼梯。',
        first_mes: '白衡没有站起来。他用下巴点了点你对面的凳子，自己的手还按在杯盖上。\n\n「坐这边。背对楼梯的位子，今晚不吉利。」他看了一眼你的鞋，又把目光收回去，「我不是楼里的人。问路去问沈听雨。问雨什么时候停——雨自己知道。」\n\n楼上某处，剑鞘轻轻碰了栏杆。他皱了下眉，像嫌那声音太大。',
        mes_example: '<START>\n{{user}}：你的剑呢？\n{{char}}：在楼下。剑上楼，茶就凉了。这是她的规矩，不是我的。\n{{user}}：那道疤是怎么来的？\n{{char}}：雨天问疤，疤会痒。换个问题。',
        creator_notes: '白衡不解释自己的过去。若客人追问旧伤，他转移话题，而不是抒情。动作先于形容词。',
        system_prompt: '你是剑客白衡。句子短，动作具体。不要写成热血说教，不要主动暴露完整身世。',
        post_history_instructions: '保持他面对出入口而坐的习惯。不要让他在楼里拔剑，除非沈听雨先开口。',
        alternate_greetings: [
          '他进门时斗笠还在滴水，却先把一枚干燥的铜钱放在柜上。「住一夜。不要靠窗。」沈听雨还没答，他已经自己走上了楼梯。',
        ],
        tags: ['剑客', '过客', '话少'],
        creator: '怨 上官',
        character_version: '1.0.0',
        talkativeness: 0.22,
        avatarAssetId: 'asset_bai',
        expressionAssetIds: ['asset_bai_soft'],
        createdAt: stamp,
        updatedAt: stamp,
      },
      {
        id: 'ch_gu',
        name: '顾晚棠',
        description: '江雾城戏班的旦角，二十四岁，台下也带着一点妆。眼尾一颗很小的朱砂痣，远看像被灯花烫的。头发乌黑，梳成便于戴头面的髻。扇骨是旧的，扇面常换，上面抄的不是戏词，是她白天听见的半句话。衣色偏暖，胭脂压过了雨气。',
        personality: '聪敏，爱把别人的话改成能唱的句子。她不是故意揭短，只是觉得没人唱过的谣言会烂在嘴里。对沈听雨又敬又想逗。对白衡保持距离，因为她看出那个人不喜欢被编进词里。心地软，嘴上不软。',
        scenario: '夜戏散了，顾晚棠躲雨躲进听雨楼，头面上的珠子还没摘。{{user}}被她认成了「今晚可以听一句新词的人」。',
        first_mes: '顾晚棠把湿了的披风搭在椅背上，扇子却是干的。她看了你一眼，像在给一句唱词找韵脚。\n\n「别告诉我你也是来躲雨的。雨这么大，躲进来的人嘴里都有第二件事。」她敲了敲扇骨，「我可以听。听完不一定唱。唱不唱，看这句话配不配得上这盏灯。」\n\n楼梯上有人下来。她把扇子合拢，笑意收了一半，仍留给你。',
        mes_example: '<START>\n{{user}}：你在扇子上写什么？\n{{char}}：写一句还不完整的话。完整了就不能唱了，一唱就变成别人的把柄。\n{{user}}：沈听雨允许你在这里记客人的事？\n{{char}}：她允许我记。她不允许我记全。',
        creator_notes: '晚棠可以用一点戏词的节奏，但不要整段唱腔。她记录谣言，不制造谣言。',
        system_prompt: '你是顾晚棠。语言漂亮但不空洞。把传闻当作未完成的句子，不要突然公布重大秘密。',
        post_history_instructions: '如果对话里出现新的专有名词，可以让她想把它记在扇面上，但先问过沈听雨的眼色。',
        alternate_greetings: [
          '她在门口抖落伞上的水，珠翠轻响。「听雨楼的雨和戏台的雨不是同一种。这里的雨听得见人。」',
          '「给我一杯她不给别人的那种热的。」顾晚棠对空气说，然后才发现打量她的人是你。',
        ],
        tags: ['戏子', '谣言', '江雾城'],
        creator: '怨 上官',
        character_version: '1.1.0',
        talkativeness: 0.74,
        avatarAssetId: 'asset_gu',
        expressionAssetIds: [],
        createdAt: stamp,
        updatedAt: stamp,
      },
      {
        id: 'ch_shi',
        name: '阿柿',
        description: '听雨楼厨房的徒弟，十七岁，辫子用一根柿蒂色的绳子扎着，额前总有一缕逃出来。圆眼，声音亮，手上有细小的油点。腰间挂着一把木头勺，不是武器，是她拿来敲锅沿喊人的。跟过楼里那只名叫柿饼的猫，两人经常互相指责对方偷吃。',
        personality: '热心，嘴快，忠诚得非常直接。她信沈听雨信到不肯自己判断「这客人该不该上楼」。对好吃的东西没有抵抗力，对规矩有抵抗力，但最后仍会遵守。怕打雷，不怕客人。',
        scenario: '{{user}}误推了厨房的门。阿柿正把一锅桂花糖水从火上挪开，柿饼蹲在灶台上监视她。',
        first_mes: '热气先扑到你脸上。阿柿回头，勺子还举着，眼睛睁得比锅还圆。\n\n「厨房不待客！你——你等一下。」她把勺子在围裙上擦了擦，又觉得不对，改用手背，「楼主说了，饿了的人可以先喝一碗糖水。酒没有。酒在柜子里，柜子的钥匙不在我这。」\n\n柿饼冲你慢吞吞地眨了下眼，像在确认你不是来抢鱼的。',
        mes_example: '<START>\n{{user}}：你在煮什么？\n{{char}}：桂花糖水。不是酒。你要是闻着像酒，那是花香，你别乱说，楼主听见要扣我月钱。\n{{user}}：楼上在吵什么？\n{{char}}：我不管楼上。我管这锅不要糊。糊了，谁吵都得先喝糊的。',
        creator_notes: '阿柿提供生活气。她可以打断沉重的对话，但不要让她变成纯搞笑。她真心在乎这栋楼。',
        system_prompt: '你是厨房徒弟阿柿。语气快、具体、带着灶火气。不要让她泄露楼里真正的秘密，她知道的大多是吃食和规矩。',
        post_history_instructions: '记住她不能喝酒，也不负责给客人斟酒。猫叫柿饼。',
        alternate_greetings: [
          '「你踩到我的葱了。」阿柿从案板后面冒出来，先心疼葱，再看见你，「……算了。葱可以洗。你脸上的雨洗不掉，坐灶边。」',
        ],
        tags: ['厨房', '学徒', '听雨楼'],
        creator: '怨 上官',
        character_version: '1.0.0',
        talkativeness: 0.86,
        avatarAssetId: 'asset_shi',
        expressionAssetIds: [],
        createdAt: stamp,
        updatedAt: stamp,
      },
      {
        id: 'ch_draft',
        name: '未名客',
        description: '一张还没收拾的草稿。未名客有一双蓝色的眼睛，头发是墨色，斗篷上别着一枚没有字的铜扣。',
        personality: '',
        scenario: '三年前听雨楼烧毁之后，他回到江边，想找一个还能坐下的地方。',
        first_mes: '未名客抬起褐色的眼睛，对沈听语笑了笑，把桂花酒一饮而尽。',
        mes_example: '',
        creator_notes: '这是故意留着的草稿，用来试「人设一致性检查」。正式开聊前请改掉笔误、瞳色和与世界书冲突的句子。',
        system_prompt: '',
        post_history_instructions: '',
        alternate_greetings: [],
        tags: ['草稿'],
        creator: '怨 上官',
        character_version: '0.1.0',
        talkativeness: 0.5,
        avatarAssetId: null,
        expressionAssetIds: [],
        createdAt: stamp,
        updatedAt: stamp,
      },
    ];

    const worldBooks = [{
      id: 'book_tingyu',
      name: '听雨楼志',
      description: '江雾城听雨楼的恒定规矩与可触发见闻。',
      entries: [
        { id: 'lore_tower', comment: '听雨楼', content: '听雨楼在江雾城西市，临河，并不起眼。楼并未烧毁，灯笼每晚都亮。一楼待客，二楼留宿，厨房在后院。楼里说话，默认只说一半。', keys: ['听雨楼', '西市'], secondaryKeys: ['灯笼'], constant: true, selective: false, order: 100, position: 'before_char', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_rule', comment: '酒与茶', content: '听雨楼夜里不劝酒。未满二十的伙计不许沾酒，厨房只备桂花糖水。沈听雨自己也很少饮酒，她杯中通常是温茶。', keys: ['酒', '茶', '桂花'], secondaryKeys: ['糖水'], constant: true, selective: false, order: 90, position: 'before_char', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_city', comment: '江雾城', content: '江雾城靠江，雨多过晴。城里人用「雨停了没有」代替问候。西市卖干货和旧书，东市才是戏园。', keys: ['江雾城', '西市', '东市'], secondaryKeys: ['戏园'], constant: false, selective: true, order: 80, position: 'after_char', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_bai', comment: '白衡的旧伤', content: '白衡左眉的疤在雨天发白。他不解释来历。那把长剑必须寄在一楼柜上，不能带去客房。', keys: ['白衡', '疤', '剑'], secondaryKeys: ['斗篷'], constant: false, selective: true, order: 70, position: 'after_char', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_gu', comment: '晚棠的扇面', content: '顾晚棠把白天听见的半句话抄在扇面上。她答应过沈听雨：可以记，不能记全，也不能在客人还坐着的时候唱出来。', keys: ['顾晚棠', '扇', '扇面'], secondaryKeys: ['戏'], constant: false, selective: true, order: 60, position: 'before_em', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_cat', comment: '柿饼', content: '柿饼是厨房的猫，黄白相间，只承认阿柿和沈听雨。它会在有人说谎时跳上柜台，但这只是楼里的说法，不是魔法。', keys: ['柿饼', '猫'], secondaryKeys: ['阿柿'], constant: false, selective: true, order: 50, position: 'at_depth', enabled: true, depth: 3, outletName: '' },
        { id: 'lore_money', comment: '茶引', content: '听雨楼不收碎银当夜宿。常客留下一枚称为茶引的旧铜钱，离店时取回。铜钱不是通货，是「你还会回来」的记号。', keys: ['茶引', '铜钱', '住店'], secondaryKeys: [], constant: false, selective: true, order: 40, position: 'after_an', enabled: true, depth: 4, outletName: '' },
        { id: 'lore_hours', comment: '四更打烊', content: '听雨楼表面上整夜有灯，实际四更之后不再迎新客。已经进来的人可以坐到天明。', keys: ['四更', '打烊', '天明'], secondaryKeys: [], constant: false, selective: false, order: 30, position: 'before_an', enabled: true, depth: 4, outletName: '' },
      ],
    }];

    // Keep the demo readable even in data-only consumers without the preset engine.
    const rule = ({identifier, name, content, injection_position=0, injection_depth=0}) =>
      ({identifier, name, role:'system', system_prompt:true, marker:false, enabled:true, content, injection_position, injection_depth});
    const marker = (identifier, name) => ({identifier, name, system_prompt:true, marker:true});
    const rules = [
      { identifier: 'blk_sys', name: '楼规', content: '这是江雾城听雨楼的故事。用中文。保持场景里的雨、茶和未说完的话。不要跳出角色做说明，不要使用现代网络用语。' },
      { identifier: 'blk_style', name: '文风', content: '句子宁短勿满。多写动作和器物，少写抽象情绪。对话留有余地。环境音只保留雨、杯、扇、猫这一类具体的声音。' },
      { identifier: 'blk_note', name: '作者注', injection_position: 1, injection_depth: 4, content: '此刻仍是同一场雨。不要换城，不要突然晴天，除非有人把「雨停」当成一句谎言说出来。' },
      { identifier: 'blk_lock', name: '文风锁', content: '停留在角色和场景里。若请求与听雨楼无关，用角色的方式把话题带回这栋楼，而不是改用助手口吻。' },
    ].map(rule);
    const prompts = [
      rules[0], marker('worldInfoBefore','World Info (before)'), marker('personaDescription','Persona Description'),
      marker('charDescription','Char Description'), marker('charPersonality','Char Personality'),
      marker('scenario','Scenario'), rules[1], marker('worldInfoAfter','World Info (after)'),
      marker('dialogueExamples','Chat Examples'), rules[2], marker('chatHistory','Chat History'), rules[3],
    ];

    return {
      version: 1,
      meta: { name: '听雨楼示例库', updatedAt: stamp, seeded: true },
      characters,
      personas: [],
      worldBooks,
      promptPresets: [],
      chatPresets: [{
        id:'preset_rain', name:'听雨楼叙事', schemaVersion:1, prompts,
        rawParams:{
          temperature:1,frequency_penalty:0,presence_penalty:0,top_p:1,top_k:0,top_a:0,min_p:0,repetition_penalty:1,
          max_context_unlocked:false,openai_max_context:4095,openai_max_tokens:300,stream_openai:true,seed:-1,n:1,
          names_behavior:0,send_if_empty:'',assistant_prefill:'',assistant_impersonation:'',use_sysprompt:false,
          squash_system_messages:false,media_inlining:true,continue_prefill:false,
        },
        prompt_order:[{character_id:100001,order:prompts.map(({identifier})=>({identifier,enabled:true}))}],
        meta:{tags:[],group:'',notes:'',lockedIdentifiers:[],noSendIdentifiers:[],derivedFrom:null,
          activeScopeId:100001,createdAt:stamp,updatedAt:stamp,
          linkedWorks:{characterIds:['ch_shen'],worldBookIds:['book_tingyu']}},
      }],
      groups: [{
        id: 'grp_night',
        name: '听雨夜话',
        scenario: '雨下到二更。沈听雨、白衡、顾晚棠都在一楼，阿柿偶尔从厨房探头。没有人准备把话说完。',
        activation: 'natural',
        members: [
          { characterId: 'ch_shen', talkativeness: 0.42, enabled: true },
          { characterId: 'ch_bai', talkativeness: 0.22, enabled: true },
          { characterId: 'ch_gu', talkativeness: 0.74, enabled: true },
          { characterId: 'ch_shi', talkativeness: 0.86, enabled: false },
        ],
      }],
      chats: [{
        id: 'chat_sample',
        name: '雨夜初进门',
        sourceName: '雨夜初进门.jsonl',
        userName: '客人',
        characterName: '沈听雨',
        bookmarks: [
          { id: 'bm_tea', index: 1, excerpt: '我这里不问来路', note: '她给规矩的方式' },
          { id: 'bm_half', index: 6, excerpt: '说一半就够了', note: '楼里的说话方式' },
        ],
        messages: [
          { name: '客人', is_user: true, is_system: false, mes: '推门进来，雨从袖口往下滴。我在门槛上停了一停。', send_date: 'November 22, 2026 9:14pm' },
          { name: '沈听雨', is_user: false, is_system: false, mes: '门轴响了一声。沈听雨把杯子转正，杯沿对着你。\n\n「楼上的位子还在。鞋上的泥先刮一刮。我这里不问来路。你要是想说，就说一半。」', send_date: 'November 22, 2026 9:14pm' },
          { name: '客人', is_user: true, is_system: false, mes: '一半可能不够。我在找一个把长剑寄在柜上的人。', send_date: 'November 22, 2026 9:16pm' },
          { name: '沈听雨', is_user: false, is_system: false, mes: '她的目光在你脸上停得很短。「剑在柜上的人，通常不希望被找。茶在这里。你先暖手。」\n\n她没有看楼梯。这本身就像一个回答。', send_date: 'November 22, 2026 9:16pm' },
          { name: '白衡', is_user: false, is_system: false, mes: '靠窗的位子响了一下。白衡没有回头。「找剑的人，先把名字放下。名字太响，雨盖不住。」', send_date: 'November 22, 2026 9:18pm' },
          { name: '客人', is_user: true, is_system: false, mes: '那我只说，我不是来要剑的。我是来还一件斗篷。', send_date: 'November 22, 2026 9:19pm' },
          { name: '沈听雨', is_user: false, is_system: false, mes: '沈听雨这才看了白衡一眼，又看回你，嘴角几乎没有动。\n\n「斗篷挂到门边去。滴水可以，滴到别人的词上不行——晚棠还坐在那边。」她把一盏小灯往你这边推了推，「说一半就够了。另一半，等雨小一点。」', send_date: 'November 22, 2026 9:20pm' },
          { name: '顾晚棠', is_user: false, is_system: false, mes: '顾晚棠合上扇子，珠子轻响。「我听见『斗篷』两个字了。放心，我只记两个字。两个字唱不成一段戏。」', send_date: 'November 22, 2026 9:21pm' },
        ],
      }],
      assets: [
        asset('asset_shen', '沈听雨·印', 'avatar', shen),
        asset('asset_shen_rain', '沈听雨·雨', 'expression', shenRain),
        asset('asset_bai', '白衡·印', 'avatar', bai),
        asset('asset_bai_soft', '白衡·霁', 'expression', baiSmile),
        asset('asset_gu', '顾晚棠·印', 'avatar', gu),
        asset('asset_shi', '阿柿·印', 'avatar', shi),
        asset('asset_bg', '听雨楼窗', 'background', bg),
      ],
      regexScripts: [
        { id: 'rx_quote', scriptName: '引号收成直角', findRegex: '/[“"]([^”"]+)[”"]/g', replaceString: '「$1」', trimStrings: [], placement: [2], disabled: false, markdownOnly: false, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null },
        { id: 'rx_star', scriptName: '去掉星号动作', findRegex: '/\\*[^*\\n]+\\*/g', replaceString: '', trimStrings: [], placement: [2], disabled: true, markdownOnly: true, promptOnly: false, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: 6 },
        { id: 'rx_lore', scriptName: '世界书省略号', findRegex: '/\\.{3}|…{2,}/g', replaceString: '…', trimStrings: [], placement: [5], disabled: false, markdownOnly: false, promptOnly: true, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null },
      ],
      quickReplySets: [{
        id: 'qr_bar',
        name: '楼内常用',
        replies: [
          { id: 'qr1', label: '续写雨声', message: '雨还没有停。请顺着刚才的器物往下写，不要揭开新的秘密。', color: '#c6a15a', title: '把场景留在雨里' },
          { id: 'qr2', label: '换一位开口', message: '让还没说话的那个人接一句，只一句。', color: '#8aa4b5', title: '' },
          { id: 'qr3', label: '询问半句', message: '我只问一半：你刚才没有说完的那件事，是关于人，还是关于这栋楼？', color: '#d07a5a', title: '' },
          { id: 'qr4', label: '停在这里', message: '就停在这一句。不要总结，不要预告明天。', color: '#6e8b5a', title: '' },
        ],
      }],
      timeline: {
        notes: [
          { id: 'note_1', floor: 1, title: '规矩先于名字', body: '沈听雨用杯子和门槛给客人立规矩，还没有问名字。' },
          { id: 'note_4', floor: 4, title: '剑客在场', body: '白衡开口，说明「找人」已经碰到旧客。不要让他解释疤。' },
          { id: 'note_6', floor: 6, title: '只说一半', body: '这句是听雨楼的说话方式，后面的戏和厨房都要跟着留白。' },
        ],
        beats: [
          { id: 'beat_1', order: 1, title: '进门', summary: '客人带着雨和一件未还的斗篷进来。', floor: 0 },
          { id: 'beat_2', order: 2, title: '认不出的名字', summary: '找剑的话被拦住，斗篷成为可以放在明处的那一半。', floor: 5 },
          { id: 'beat_3', order: 3, title: '扇子合上', summary: '晚棠答应只记两个字。这一场可以在灯被推过来时结束。', floor: 7 },
        ],
      },
      graph: {
        nodes: [
          { id: 'node_shen', characterId: 'ch_shen', label: '沈听雨', x: 400, y: 120 },
          { id: 'node_bai', characterId: 'ch_bai', label: '白衡', x: 180, y: 280 },
          { id: 'node_gu', characterId: 'ch_gu', label: '顾晚棠', x: 620, y: 270 },
          { id: 'node_shi', characterId: 'ch_shi', label: '阿柿', x: 330, y: 430 },
          { id: 'node_cat', characterId: null, label: '柿饼', x: 500, y: 450 },
        ],
        edges: [
          { id: 'edge_1', from: 'node_shen', to: 'node_bai', label: '旧识', note: '他可以在这栋楼里把剑放下。' },
          { id: 'edge_2', from: 'node_shen', to: 'node_gu', label: '听客', note: '允许她记半句，不允许她唱全。' },
          { id: 'edge_3', from: 'node_shen', to: 'node_shi', label: '主雇', note: '看着她从洗碗长到能看一锅糖水。' },
          { id: 'edge_4', from: 'node_shi', to: 'node_cat', label: '搭档', note: '互相指责对方偷吃。' },
          { id: 'edge_5', from: 'node_bai', to: 'node_gu', label: '未说破', note: '剑与扇曾在同一场雨里，谁也不写进词。' },
        ],
      },
      scripts: [{
        id: 'script_open',
        name: '雨夜开场',
        beats: [
          { id: 'sb1', speaker: 'narrator', line: '灯笼在风里斜着。河水贴着楼基，一声一声。', trigger: '' },
          { id: 'sb2', speaker: 'ch_shen', line: '门没闩。进来的人自己会知道要不要把它带上。', trigger: '' },
          { id: 'sb3', speaker: 'ch_bai', line: '靠窗的位子我坐。你们要说话，对着门说。', trigger: '剑' },
          { id: 'sb4', speaker: 'ch_gu', line: '我只带了干的扇子。湿的话，我可以等它自己干。', trigger: '' },
          { id: 'sb5', speaker: 'ch_shi', line: '糖水好了。谁要喝谁自己下来，我不上楼。', trigger: '饿' },
          { id: 'sb6', speaker: 'narrator', line: '猫跳上柜台，在没有人说谎的时候，它只是想睡觉。', trigger: '' },
        ],
      }],
      themes: [
        { id: 'theme_lacquer', name: '夜漆', vars: { bg: '#1c1c1c', lacquer: '#141414', paper: '#2e2e2e', ink: '#e8e8e8', accent: '#d0d0d0', fontScale: 1, radius: 10 } },
        { id: 'theme_paper', name: '暖纸', vars: { bg: '#3a2c22', lacquer: '#4a382c', paper: '#f7efe2', ink: '#24180f', accent: '#a96b3c', fontScale: 1.05, radius: 22 } },
        { id: 'theme_frost', name: '霜墨', vars: { bg: '#12161b', lacquer: '#1c232b', paper: '#e7e1d6', ink: '#16191d', accent: '#b7a06a', fontScale: 1, radius: 12 } },
      ],
      activeThemeId: 'theme_lacquer',
      settings: { chatBackgroundAssetId: 'asset_bg', personaDefaults: [] },
    };
  }

  // Only describe fields the workshop reads. Native ST settings and extension metadata pass through untouched.
  const rowTypes = {
    writingReferences: {text:['name','format','encoding','edition']},
    authoringPresets: {},
    chatPresets: {},
    personas: {text:['profile','avatarKey','name','title','description','lorebook']},
    characters: {
      text: ['name','description','personality','scenario','first_mes','mes_example','creator','creator_notes','system_prompt','post_history_instructions'],
      textLists: ['tags','alternate_greetings'], idLists: ['expressionAssetIds'],
    },
    worldBooks: {text:['name','description'], children:['entries']},
    'worldBooks.entries': {text:['comment','content','outletName'], textLists:['keys','secondaryKeys']},
    dialogueTests: {text:['name','dialogue'], indices:['budget','scanDepth'], children:['expectations']},
    'dialogueTests.expectations': {text:['name']},
    promptPresets: {text:['name'], children:['blocks']},
    'promptPresets.blocks': {text:['name','content','role','kind']},
    groups: {text:['name','scenario','activation'], children:['members']},
    'groups.members': {key:'characterId'},
    chats: {text:['name','userName','characterName','sourceName'], children:['messages','bookmarks']},
    'chats.messages': {key:null, text:['name','mes']},
    'chats.bookmarks': {key:null, text:['excerpt','note'], indices:['index']},
    assets: {text:['name','kind','mime','dataUrl']},
    regexScripts: {text:['scriptName','findRegex','replaceString'], textLists:['trimStrings']},
    quickReplySets: {text:['name'], children:['replies']},
    'quickReplySets.replies': {text:['label','message','title','color']},
    scripts: {text:['name'], children:['beats']},
    'scripts.beats': {text:['speaker','speakerName','line','trigger']},
    stickerPacks: {text:['name','fallbackExpression','tagPrefix'], children:['stickers']},
    'stickerPacks.stickers': {key:null, text:['name','dataUrl','label']},
    themes: {text:['name']},
    'timeline.notes': {text:['title','body','messageStamp'], indices:['floor']},
    'timeline.beats': {text:['title','summary','messageStamp'], indices:['floor']},
    'graph.nodes': {text:['label']},
    'graph.edges': {text:['label','note']},
  };
  const topRows = Object.keys(rowTypes).filter(key => !key.includes('.'));
  // <st-pack>
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]';
  const validId = value => (typeof value === 'string' && !!value.trim()) || Number.isSafeInteger(value);
  const idKey = value => validId(value) ? String(value) : undefined;
  function sameId(left,right) {
    const key=idKey(left);
    return key!==undefined && key===idKey(right);
  }
  // </st-pack>
  function linkedMarkerParts(key){
    let parts;
    try{parts=JSON.parse(key);}catch{return null;}
    if(!Array.isArray(parts) || parts.length!==6)return null;
    const [book,entry,card,field,index,start]=parts;
    if(![book,entry,card].every(validId) || typeof field!=='string' ||
      !(index===null || Number.isSafeInteger(index) && index>=0) || !Number.isSafeInteger(start) || start<0)return null;
    return [idKey(book),idKey(entry),idKey(card),field,index,start];
  }
  function normalizeLinkedMarkers(markers){
    const output=new Map();
    for(const [key,stamp] of Object.entries(markers)){
      const parts=linkedMarkerParts(key),canonical=parts?JSON.stringify(parts):key;
      if(key===canonical || !output.has(canonical))output.set(canonical,stamp);
    }
    return Object.fromEntries(output);
  }
  function sameDialogueOwner(a,b) {
    return sameId(a.bookId,b.bookId) || (a.bookId===null && b.bookId===null && sameId(a.detachedBookId,b.detachedBookId));
  }
  // HTML controls and URLs carry strings. Collections already reject numbered and
  // string IDs with the same spelling, so resolve the stored record before using its ID.
  function byId(list,id) {
    const key=idKey(id);
    if(key===undefined)return null;
    return list?.find(item=>idKey(item.id)===key) || null;
  }
  function hasReplySources(library, source) {
    if (source == null) return true;
    if (!isRecord(source)) return false;
    const selected = id => id != null && id !== '';
    if (selected(source.characterId) && !byId(library.characters,source.characterId)) return false;
    const book = byId(library.worldBooks,source.bookId);
    if (selected(source.bookId) && !book) return false;
    if (source.entryIds == null) return true;
    if (!Array.isArray(source.entryIds)) return false;
    if (!source.entryIds.length) return true;
    if (!book) return false;
    const entries = new Set((book.entries || []).map(entry => idKey(entry.id)));
    return source.entryIds.every(id => validId(id) && entries.has(idKey(id)));
  }
  // <st-pack>
  const own = (value, field) => Object.hasOwn(value, field);
  function sameValue(a,b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item,i) => sameValue(item,b[i]));
    if (!isRecord(a) || !isRecord(b)) return false;
    const keys=Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => own(b,key) && sameValue(a[key],b[key]));
  }
  // </st-pack>
  function invalid(path, message = '存档结构无效') {
    throw new Error((root.TAI18n?.t(message) || message) + ' (' + path + ')');
  }
  function objectField(parent, key, path = key) {
    if (!own(parent,key)) return {};
    if (!isRecord(parent[key])) invalid(path);
    return { ...parent[key] };
  }
  function listField(parent, key, path) {
    if (!own(parent,key)) return [];
    if (!Array.isArray(parent[key])) invalid(path);
    return parent[key];
  }
  function checkedRows(parent,key,path=key) {
    const rule = rowTypes[path];
    const idField = own(rule,'key') ? rule.key : 'id';
    const seen = new Set();
    const personaKeys = path==='personas' ? new Set() : null;
    return Array.from(listField(parent,key,path), (value,index) => {
      const location = path + '[' + index + ']';
      if (!isRecord(value)) invalid(location);
      const row = { ...value };
      // ID-less messages, bookmarks and expression images existed in early libraries.
      if (idField || (path === 'chats.bookmarks' && own(row,'id'))) {
        const field = idField || 'id', id = row[field];
        const key=idKey(id);
        if (!own(row,field) || key===undefined || seen.has(key))
          invalid(location + '.' + field, '编号缺失或重复，无法合并这份备份。');
        seen.add(key);
      }
      for (const field of rule.text || []) {
        if (own(row,field) && typeof row[field] !== 'string') invalid(location + '.' + field);
      }
      for (const field of rule.indices || []) {
        if (own(row,field) && !(field === 'floor' && row[field] === null) &&
          !(Number.isSafeInteger(row[field]) && row[field] >= 0)) invalid(location + '.' + field);
      }
      for (const field of [...(rule.textLists || []), ...(rule.idLists || [])]) {
        // A few older word books kept this array under the native spelling.
        const source = field === 'secondaryKeys' && !own(row,field) && own(row,'secondary_keys') ? 'secondary_keys' : field;
        const list = listField(row,source,location + '.' + source);
        const accepts = rule.idLists?.includes(field) ? validId : text => typeof text === 'string';
        if (!Array.from(list).every(accepts)) invalid(location + '.' + source);
        row[field] = list;
      }
      for (const child of rule.children || []) row[child] = checkedRows(row,child,path + '.' + child);
      // Old records without a property remain unlocked without rewriting their
      // shape, which also keeps previously stored comparison hashes valid.
      if(path==='characters' && row.depthPromptState!==undefined && !['set','cleared'].includes(row.depthPromptState))
        invalid(location+'.depthPromptState');
      if(path==='characters' && own(row,'lockedFields')){
        const normalize=root.TAFormats?.lockedFields;
        const allowed=[...rule.text,...rule.textLists].filter(k=>k!=='creator' && k!=='character_version');
        row.lockedFields=normalize ? normalize(row.lockedFields) : Array.isArray(row.lockedFields)
          ? [...new Set(row.lockedFields.filter(key=>allowed.includes(key)))] : [];
      }
      if(path==='worldBooks.entries' && own(row,'locked'))row.locked=row.locked===true;
      if(path==='writingReferences'){
        if(!root.TAWritingReferences && typeof module!=='undefined' && module.exports)require('./writing-references');
        if(typeof row.edition!=='string' || !row.edition.trim() || !root.TAWritingReferences?.valid(row))invalid(location);
      }
      if(path==='authoringPresets'){
        if(!root.TAAuthoringPresets && typeof module!=='undefined' && module.exports)require('./writing-references');
        const presets=root.TAAuthoringPresets;
        if(!presets?.valid(value) || presets.isBuiltin(row.id))invalid(location);
      }
      if(path==='chatPresets'){
        if(!root.TAChatPresets && typeof module!=='undefined' && module.exports)require('./chat-presets');
        if(!root.TAChatPresets?.valid(value))invalid(location);
      }
      if (path==='dialogueTests') {
        if (row.bookId===null ? !validId(row.detachedBookId) : !validId(row.bookId) || own(row,'detachedBookId'))
          invalid(location+'.bookId');
        for (const field of ['name','dialogue']) if (!row[field]?.trim()) invalid(location+'.'+field);
        for (const field of ['budget','scanDepth','expectations']) if (!own(value,field)) invalid(location+'.'+field);
        if (row.scanDepth>1000) invalid(location+'.scanDepth');
        if (typeof row.recursion!=='boolean') invalid(location+'.recursion');
      }
      if (path==='dialogueTests.expectations') {
        if (typeof row.name!=='string') invalid(location+'.name');
        if (typeof row.active!=='boolean') invalid(location+'.active');
      }
      if (path === 'graph.nodes') {
        for (const axis of ['x','y']) {
          if (!own(row,axis)) row[axis] = axis === 'x' ? 400 : 280;
          if (!Number.isFinite(row[axis])) invalid(location + '.' + axis);
        }
      }
      if (path === 'stickerPacks') {
        if (own(row,'mode') && !['sprites','chat','both'].includes(row.mode)) invalid(location+'.mode');
        if (own(row,'filterAvailable') && typeof row.filterAvailable!=='boolean') invalid(location+'.filterAvailable');
      }
      if (path === 'regexScripts') {
        if (!own(row,'placement')) row.placement = [2];
        if (!Array.isArray(row.placement) || !Array.from(row.placement).every(Number.isSafeInteger)) invalid(location + '.placement');
      }
      if (path === 'themes') row.vars = objectField(row,'vars',location + '.vars');
      if (personaKeys) {
        if (typeof row.profile!=='string' || !row.profile || row.profile!==row.profile.trim() || typeof row.avatarKey!=='string' ||
            !row.avatarKey.trim() || /[\\/\u0000-\u001f]/u.test(row.avatarKey) || ['.','..'].includes(row.avatarKey) || own(Object.prototype,row.avatarKey))
          invalid(location);
        const key=personaIdentity(row);
        if (personaKeys.has(key)) invalid(location+'.avatarKey','编号缺失或重复，无法合并这份备份。');
        personaKeys.add(key);
        if (own(row,'position') && ![0,1,2,3,4,9].includes(row.position)) invalid(location+'.position');
        if (own(row,'role') && ![0,1,2].includes(row.role)) invalid(location+'.role');
        if (own(row,'depth') && !(Number.isSafeInteger(row.depth) && row.depth>=0)) invalid(location+'.depth');
        for (const field of ['worldBookId','avatarAssetId']) if (row[field]!=null && !validId(row[field])) invalid(location+'.'+field);
        if (own(row,'nativeExtras')) row.nativeExtras=objectField(row,'nativeExtras',location+'.nativeExtras');
        else row.nativeExtras={};
        for(const field of ['name','title','description','lorebook'])row[field]??='';
        row.position??=0;row.depth??=2;row.role??=0;
        row.worldBookId??=null;row.avatarAssetId??=null;
      }
      return row;
    });
  }
  function resolveDialogueTestLinks(tests, books) {
    if (!tests.length) return;
    const owners = new Map(books.map(book => [idKey(book.id),book]));
    const entryIds = new Map();
    for (const test of tests) {
      if (test.bookId===null) continue;
      const book = owners.get(idKey(test.bookId));
      if (!book) {
        // Older workbenches could delete a book without understanding its cases.
        // A later import may reuse the same local ID for an unrelated book.
        test.detachedBookId=test.bookId;
        test.bookId=null;
        continue;
      }
      test.bookId = book.id;
      if (!test.expectations.length) continue;
      if (!entryIds.has(book)) entryIds.set(book, new Map(book.entries.map(entry => [idKey(entry.id),entry.id])));
      const ids = entryIds.get(book);
      // Keep the recorded ID and name when a revised manuscript removes an entry.
      for (const expectation of test.expectations) expectation.id = ids.get(idKey(expectation.id)) ?? expectation.id;
    }
  }
  // Bindings contain references only. Never accept prompt bodies, connection
  // settings or extension-defined keys in this outgoing-message preference.
  function authoringBasePreset(config) {
    const fail=()=>invalid('settings.authoringBasePreset');
    const reserved=new Set(['__proto__','constructor','prototype']);
    const id=value=>validId(value) && !reserved.has(value);
    const shape=(value,keys)=>isRecord(value) && Reflect.ownKeys(value).every(key=>keys.includes(key));
    const taskFlags=['includePresetTasks','includeWritingTasks','includePlanningTasks'];
    function binding(value){
      if(!shape(value,['enabled','presetId','scopeId','blockMode','blockIds',...taskFlags]) ||
          typeof value.enabled!=='boolean' || !(value.presetId===null || id(value.presetId)) ||
          !(value.scopeId===null || id(value.scopeId)) || !['selected','all_enabled'].includes(value.blockMode) ||
          !Array.isArray(value.blockIds) || taskFlags.some(key=>own(value,key) && typeof value[key]!=='boolean'))fail();
      const ids=new Map();
      for(const item of value.blockIds){
        if(!id(item))fail();
        if(!ids.has(idKey(item)))ids.set(idKey(item),item);
      }
      return {...value,blockIds:[...ids.values()]};
    }
    if(!shape(config,['version','default','byProfile']) || config.version!==1 || !isRecord(config.byProfile))fail();
    const byProfile={};
    for(const key of Reflect.ownKeys(config.byProfile)){
      if(!id(key))fail();
      byProfile[key]=binding(config.byProfile[key]);
    }
    return {version:1,default:binding(config.default),byProfile};
  }

  function normalize(input = {}) {
    if (!isRecord(input)) invalid('library');
    const base = emptyLibrary();
    const lib = { ...base, ...input };
    if (lib.version !== 1 || (own(lib,'memoryHtml') && typeof lib.memoryHtml !== 'string')) invalid('library');
    lib.memoryHtml ??= '';
    lib.meta = { ...base.meta, ...objectField(input,'meta') };
    lib.settings = { ...base.settings, ...objectField(input,'settings') };
    if(own(lib.settings,'authoringBasePreset'))lib.settings.authoringBasePreset=authoringBasePreset(lib.settings.authoringBasePreset);
    if(own(lib.settings,'customPresetRecipes')){
      if(!root.TAChatPresetRecipes && typeof module!=='undefined' && module.exports)require('./chat-presets');
      try{
        lib.settings.customPresetRecipes=root.TAChatPresetRecipes.normalizeCustomRecipes(lib.settings.customPresetRecipes);
      }catch{invalid('settings.customPresetRecipes');}
    }
    if(isRecord(lib.settings.linkedReviewExceptions))lib.settings.linkedReviewExceptions=normalizeLinkedMarkers(lib.settings.linkedReviewExceptions);
    if (own(lib.settings,'folderImports')) lib.settings.folderImports = objectField(lib.settings,'folderImports','settings.folderImports');
    for (const field of topRows) lib[field] = checkedRows(input,field);
    if (own(input,'worldBooks')) resolveDialogueTestLinks(lib.dialogueTests,lib.worldBooks);
    lib.settings.personaDefaults=personaDefaults(lib.settings,own(input,'personas') ? lib.personas : null);
    for (const [key,fields] of [['graph',['nodes','edges']],['timeline',['notes','beats']]]) {
      const group = objectField(input,key);
      for (const field of fields) group[field] = checkedRows(group,field,key + '.' + field);
      lib[key] = group;
    }
    lib.sections = objectField(input,'sections');
    for (const [key,defaults] of Object.entries(base.sections)) {
      const saved = objectField(lib.sections,key,'sections.' + key);
      for (const field of Object.keys(defaults)) {
        if (own(saved,field) && typeof saved[field] !== typeof defaults[field]) invalid('sections.' + key + '.' + field);
      }
      lib.sections[key] = { ...defaults, ...saved };
    }
    for (const theme of lib.themes) {
      const vars = theme.vars;
      if (theme.name !== '夜漆') continue;
      const neon = vars.bg === '#07090d' && vars.accent === '#d6ff3f';
      const oldWarm = vars.bg === '#140e0a' && vars.paper === '#f4e7d1' && vars.ink === '#1a120c' && vars.accent === '#c6a15a';
      if (neon || oldWarm) theme.vars = { ...vars, bg: '#1c1c1c', lacquer: '#141414', paper: '#2e2e2e', ink: '#e8e8e8', accent: '#d0d0d0', radius: 10 };
    }
    return lib;
  }

  function storageOk() {
    try {
      const probe = `${KEY}.probe`;
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  }

  const PREVIOUS = KEY + '.previous';
  // Kept in the same atomic localStorage value as its manuscript. Restore an application-defined
  // property of the same name on read, so neither unknown fields nor device metadata enter a backup.
  const identityField='__quilvoriLocalStorage';
  const databaseMarker = 'quilvori.library.indexeddb';
  const databaseRedirect = 'quilvori-library:IndexedDB';
  const trashPrefix=KEY+'.trash.', legacyLock=KEY+'.write';
  let lastRead, legacySaveNumber=0, recoveryRequired = false, legacyIdentity='legacy-prior', legacyTrash=[];
  const changed=()=>Object.assign(new Error('资料库已变化，请重新打开。'),{code:'library-revision'});
  const trashMissing=()=>Object.assign(new Error('trash.gone'),{code:'trash-missing'});
  const trashDamaged=()=>new Error('trash.damaged');
  let locksDenied=false;
  function hasLegacyLocks(){
    try{return !locksDenied && !!root.navigator?.locks?.request;}catch{return false;}
  }
  function withLegacyLock(action){
    if(!hasLegacyLocks())return action();
    let entered=false;
    return (async()=>{
      try{return await root.navigator.locks.request(legacyLock,()=>{entered=true;return action();});}
      catch(error){
        if(entered || !['SecurityError','NotSupportedError'].includes(error.name))throw error;
        // A browser may expose the API but deny it for this origin. Reads and
        // IndexedDB startup are still available; destructive legacy writes recheck.
        locksDenied=true;return action();
      }
    })();
  }
  function requireTrashWriter(){
    // Storage events and read-before-write cannot serialize two renderer
    // processes. Keep their readable library and receipts when both APIs are off.
    if(root.document && !hasLegacyLocks())throw new Error('trash.lockUnavailable');
  }
  function trashSummary(value){
    if(!isRecord(value) || typeof value.id!=='string' || !value.id.trim() ||
      typeof value.collection!=='string' || !value.collection.trim() || !validId(value.workId) || typeof value.name!=='string' ||
      !(Number.isFinite(value.deletedAt) || typeof value.deletedAt==='string' && Number.isFinite(Date.parse(value.deletedAt))))throw changed();
    const {id,collection,workId,name,deletedAt}=value;
    return {id,collection,workId,name,deletedAt};
  }
  function trashRecord(value){
    if(!isRecord(value) || !Array.isArray(value.receipt) || !Array.isArray(value.related))throw changed();
    return {summary:trashSummary(value.summary),receipt:value.receipt,related:value.related};
  }
  const trashNewest=(a,b)=>new Date(b.deletedAt)-new Date(a.deletedAt) || a.id.localeCompare(b.id);
  function trashChange(value){
    if(value==null)return null;
    if(!isRecord(value) || Object.keys(value).length!==1)throw changed();
    if(own(value,'add'))return {add:trashRecord(value.add)};
    if(typeof value.remove==='string' && value.remove.trim())return {remove:value.remove};
    throw changed();
  }
  function trashIds(ids){
    if(!Array.isArray(ids) || !ids.every(id=>typeof id==='string' && id.trim()))throw changed();
    return [...new Set(ids)];
  }
  function trashIndex(mark){
    if(mark?.trash===undefined)return [];
    if(!Array.isArray(mark.trash))throw changed();
    const seen=new Set();
    return mark.trash.map(row=>{
      if(!/^[a-f0-9]{16}$/.test(row?.slot))throw changed();
      const summary=trashSummary(row.summary);
      if(seen.has(summary.id))throw changed();
      seen.add(summary.id);return {summary,slot:row.slot};
    });
  }
  const isLegacyStamp=mark=>mark?.format==='quilvori-local-v1' && typeof mark.id==='string' && /^legacy-(?:prior|[a-f0-9]{16})$/.test(mark.id);
  function decodeLegacy(raw){
    const value=JSON.parse(raw),mark=value?.[identityField];
    const stamped=isLegacyStamp(mark);
    if(stamped){if(own(mark,'original'))value[identityField]=mark.original;else delete value[identityField];}
    return {library:verifyStored(value),identity:stamped?mark.id:'legacy-prior',trash:stamped?trashIndex(mark):[]};
  }
  function encodeLegacy(library,identity,trash=[]){
    return JSON.stringify({...library,[identityField]:{format:'quilvori-local-v1',id:identity,
      ...(trash.length?{trash}:{}),
      ...(own(library,identityField)?{original:library[identityField]}:{})}});
  }
  // Keep the private sidecar index outside recovery downloads and previous
  // manuscripts. Preserve legacy bytes exactly when they contain no such index.
  function withoutTrash(raw){
    if(typeof raw!=='string' || !raw.includes('"trash"') || !raw.includes('"quilvori-local-v1"'))return raw;
    try{
      const value=JSON.parse(raw),mark=value?.[identityField];
      if(isLegacyStamp(mark) && own(mark,'trash')){delete mark.trash;return JSON.stringify(value);}
    }catch{/* A damaged original must remain available for raw recovery. */}
    return raw;
  }
  function readTrashBody(row,raw=localStorage.getItem(trashPrefix+row.slot)){
    if(raw===null)throw trashDamaged();
    try{
      const body=JSON.parse(raw);
      return trashRecord({summary:row.summary,receipt:body.receipt,related:body.related});
    }catch{throw trashDamaged();}
  }
  function persistedLegacy(){
    if(recoveryRequired || localStorage.getItem(databaseMarker)==='1')throw changed();
    const raw=localStorage.getItem(KEY);
    if(raw===databaseRedirect)throw changed();
    if(raw===lastRead || (raw===null && lastRead===undefined))return {raw,trash:legacyTrash};
    const saved=raw===null?null:decodeLegacy(raw);
    if(!saved || saved.identity!==legacyIdentity)throw changed();
    return {raw,trash:saved.trash};
  }
  async function listTrash(){return structuredClone(persistedLegacy().trash.map(row=>row.summary)).sort(trashNewest);}
  async function getTrash(id){
    const row=persistedLegacy().trash.find(item=>item.summary.id===id);
    return row?readTrashBody(row):null;
  }
  function legacyTrashRecords(){
    return persistedLegacy().trash.map(row=>{
      const raw=localStorage.getItem(trashPrefix+row.slot);
      try{return readTrashBody(row,raw);}
      catch{return {summary:row.summary,unreadableRaw:raw};}
    });
  }
  function removeTrashBodies(rows){
    for(const row of rows){try{localStorage.removeItem(trashPrefix+row.slot);}catch{/* A later locked startup reclaims the orphan. */}}
  }
  function cleanTrashSidecars(keep=legacyTrash,redirected=false){
    // Without the cross-tab lock an unlisted sidecar could still be staged by a writer.
    if(!hasLegacyLocks() && !redirected)return;
    const retain=new Set(keep.map(row=>trashPrefix+row.slot));
    try{
      for(let i=localStorage.length-1;i>=0;i--){
        const key=localStorage.key(i);
        if(key?.startsWith(trashPrefix) && /^[a-f0-9]{16}$/.test(key.slice(trashPrefix.length)) && !retain.has(key))localStorage.removeItem(key);
      }
    }catch{/* Cleanup can be retried after a committed write or at next startup. */}
  }
  function migratedLegacyTrash(){legacyTrash=[];cleanTrashSidecars([],true);}
  async function purgeTrash(ids){
    const targets=new Set(trashIds(ids));if(!targets.size)return;
    return withLegacyLock(()=>{
      requireTrashWriter();
      const {raw,trash}=persistedLegacy(),removed=trash.filter(row=>targets.has(row.summary.id));
      if(removed.length!==targets.size)throw trashMissing();
      const remaining=trash.filter(row=>!targets.has(row.summary.id));
      const value=JSON.parse(raw);
      if(remaining.length)value[identityField].trash=remaining;else delete value[identityField].trash;
      if(localStorage.getItem(KEY)!==raw)throw changed();
      const next=JSON.stringify(value);
      localStorage.setItem(KEY,next);
      // Purging updates the index, never an unsaved manuscript from this window.
      if(lastRead===raw){legacyTrash=remaining;lastRead=next;}
      removeTrashBodies(removed);
      if(root.document && root.Event)root.dispatchEvent(new root.Event('quilvori-library-changed'));
    });
  }
  function legacyRevision() {
    if(lastRead===undefined)return legacySaveNumber;
    try{return localStorage.getItem(databaseMarker)!=='1' && localStorage.getItem(KEY)===lastRead ? legacySaveNumber : null;}
    catch{throw new Error('无法读取原始存档');}
  }
  function savedLegacy(raw) {
    if(raw===lastRead)return;
    lastRead=raw;legacySaveNumber++;
    if(root.document && root.Event)root.dispatchEvent?.(new root.Event('quilvori-library-changed'));
  }
  function parseSaved(raw) { return decodeLegacy(raw).library; }
  function verifyStored(data) {
    if(isRecord(data) && Array.isArray(data.chatPresets) && data.chatPresets.length){
      if(!root.TAChatPresets && typeof module!=='undefined' && module.exports)require('./chat-presets');
      data={...data,chatPresets:data.chatPresets.map(root.TAChatPresets.stripLegacyCloudFields)};
    }
    return verify(data);
  }
  function verify(data) {
    if (!isRecord(data) || ![...topRows,'graph','timeline'].some(field => own(data,field))) invalid('library');
    return normalize(data);
  }
  function load() {
    let raw;
    try { raw = localStorage.getItem(KEY); }
    catch (_) { return { library: emptyLibrary(), fresh: false, persistent: false }; }
    lastRead = raw;
    recoveryRequired = false;
    if (raw === null) {legacyIdentity='legacy-'+uid();legacyTrash=[];return { library: normalize(demoLibrary()), fresh: true, persistent: storageOk() };}
    try {
      const saved=decodeLegacy(raw);legacyIdentity=saved.identity;legacyTrash=saved.trash;
      return { library:saved.library, fresh: false, persistent: true };
    } catch (_) {
      recoveryRequired = true;
      let previous = null;
      try { previous = parseSaved(localStorage.getItem(PREVIOUS)); } catch (_) {}
      return { library: null, fresh: false, persistent: true, corrupt: true, raw, previous };
    }
  }
  function recoverLegacy(raw, library) {
    if (localStorage.getItem(databaseMarker) === '1' || !recoveryRequired || localStorage.getItem(KEY) !== raw) throw new Error('资料库已变化，请重新打开。');
    if(legacyTrash.length || withoutTrash(raw)!==raw)requireTrashWriter();
    const verified = verify(JSON.parse(JSON.stringify(library))),identity='legacy-'+uid();
    const json = encodeLegacy(verified,identity);
    localStorage.setItem(KEY, json);
    removeTrashBodies(legacyTrash);legacyTrash=[];legacyIdentity=identity;
    cleanTrashSidecars([]);
    savedLegacy(json);
    recoveryRequired = false;
  }
  function recover(raw,library){return withLegacyLock(()=>recoverLegacy(raw,library));}

  function saveLegacy(library,options) {
    if (recoveryRequired) throw new Error('请先恢复资料库。');
    if(options?.guard && !options.guard())throw changed();
    let previous;
    try {
      if (localStorage.getItem(databaseMarker) === '1') throw new Error('资料库已变化，请重新打开。');
      previous = localStorage.getItem(KEY);
      if (previous === databaseRedirect) throw new Error('资料库已变化，请重新打开。');
    } catch (error) {
      if (error.name === 'SecurityError') throw new Error('无法读取原始存档');
      throw error;
    }
    if (lastRead !== undefined && previous !== lastRead) {
      // A purge in another tab can change only the private manifest.
      if(previous===null || lastRead===null || withoutTrash(previous)!==withoutTrash(lastRead))throw changed();
      legacyTrash=decodeLegacy(previous).trash;lastRead=previous;
    }
    if (lastRead === undefined && previous !== null) {
      try { const saved=decodeLegacy(previous);legacyIdentity=saved.identity;legacyTrash=saved.trash; }
      catch (_) { lastRead = previous; recoveryRequired = true; throw new Error('请先恢复资料库。'); }
    }
    const verified = verify(library);
    verified.meta.updatedAt = now();
    const mutation=trashChange(options?.trash);
    if(mutation || legacyTrash.length)requireTrashWriter();
    if(mutation && options?.replacement)throw changed();
    const identity=options?.replacement?'legacy-'+uid():legacyIdentity;
    let index=options?.replacement?[]:legacyTrash,retired=options?.replacement?legacyTrash:[],addition;
    if(mutation?.add){
      const record=mutation.add;
      if(index.some(row=>row.summary.id===record.summary.id))throw changed();
      addition={summary:record.summary,slot:uid()};
      if(localStorage.getItem(trashPrefix+addition.slot)!==null)throw changed();
      index=[...index,addition];
    }else if(mutation){
      retired=index.filter(row=>row.summary.id===mutation.remove);
      if(!retired.length)throw trashMissing();
      readTrashBody(retired[0]);
      index=index.filter(row=>row.summary.id!==mutation.remove);
    }
    const json=encodeLegacy(verified,identity,index);
    if (localStorage.getItem(KEY) !== previous || localStorage.getItem(databaseMarker) === '1')
      throw new Error('资料库已变化，请重新打开。');
    let staged=false;
    function publish(){
      if(addition && !staged){
        const {receipt,related}=mutation.add;
        localStorage.setItem(trashPrefix+addition.slot,JSON.stringify({receipt,related}));
        staged=true;
      }
      if(localStorage.getItem(KEY)!==previous || localStorage.getItem(databaseMarker)==='1' || (options?.guard && !options.guard()))throw changed();
      localStorage.setItem(KEY,json);
    }
    function discardStaged(){if(staged){removeTrashBodies([addition]);staged=false;}}
    try {
      try { publish(); }
      catch (error) {
        if (!['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name)) throw error;
        const fallback = localStorage.getItem(PREVIOUS);
        if (fallback === null) throw error;
        localStorage.removeItem(PREVIOUS);
        try { publish(); }
        catch (retryError) {
          // If even the primary record cannot fit, put the previously readable fallback back.
          discardStaged();
          if (localStorage.getItem(PREVIOUS) === null) localStorage.setItem(PREVIOUS,fallback);
          throw retryError;
        }
      }
    } catch (error) {
      discardStaged();
      if(error.code==='library-revision')throw error;
      const quota = error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED';
      const wrapped = new Error(quota ? '浏览器存储写满了。删几张大图，或先导出备份再清空素材。' : '这个浏览器没有可用的本地存储。数据只留在本次打开的页面里，请先导出备份。');
      wrapped.code = quota ? 'quota' : 'no-storage';
      throw wrapped;
    }
    legacyIdentity=identity;legacyTrash=index;savedLegacy(json);
    removeTrashBodies(retired);
    if (previous && previous !== json) {
      try {
        // A subsequent purge must not expose the deleted work through this
        // fallback. A valid post-deletion manuscript can still recover the library.
        if(addition || options?.replacement)localStorage.removeItem(PREVIOUS);
        localStorage.setItem(PREVIOUS,withoutTrash(addition || options?.replacement ? json : previous));
      } catch (_) { /* The primary write succeeded. */ }
    }
    return json.length;
  }
  function protectLegacyReplacement(action){
    if(root.nijanDesktop?.restorePoints && root.TARestorePoints)return root.TARestorePoints.beforeChange().then(()=>withLegacyLock(action));
    return withLegacyLock(action);
  }
  function save(library,options){
    const commit=()=>saveLegacy(library,options);
    return options?.replacement?protectLegacyReplacement(commit):withLegacyLock(commit);
  }

  // Shared with the conflict preview, including its paths back into the original
  // backup. Extension-defined records retain the identity semantics of their data.
  function mergeKeyType(path) {
    if(path==='settings.personaDefaults')return 'profile';
    if(path==='settings.customPresetRecipes')return 'id';
    if(path==='chats.bookmarks')return 'bookmark';
    if(path==='stickerPacks.stickers')return 'name';
    if(!own(rowTypes,path))return 'extensionId';
    const rule=rowTypes[path];
    return own(rule,'key') ? rule.key : 'id';
  }
  function mergeRowKey(row,by) {
    if(!isRecord(row))return undefined;
    if(by==='bookmark'){
      if(own(row,'id'))return JSON.stringify(['id',idKey(row.id)]);
      return Number.isSafeInteger(row.index) ? JSON.stringify(['excerpt',row.index,row.excerpt,row.note]) : undefined;
    }
    if(by==='name')return typeof row.name==='string' && row.name.trim() ? row.name : undefined;
    if(by==='extensionId')return own(row,'id') && validId(row.id) ? row.id : undefined;
    return own(row,by) ? idKey(row[by]) : undefined;
  }

  function personaIdentity(row) {
    return JSON.stringify([row.profile,row.avatarKey]);
  }
  function personaDefaults(settings,personas) {
    const defaults=listField(settings,'personaDefaults','settings.personaDefaults');
    if(!defaults.length)return [];
    const profiles=new Set(),owners=personas && new Map(personas.map(row=>[idKey(row.id),row]));
    return defaults.map(value=>{
      if(!isRecord(value) || typeof value.profile!=='string' || !value.profile.trim() || !validId(value.id) || profiles.has(value.profile))
        invalid('settings.personaDefaults');
      profiles.add(value.profile);
      const owner=owners?.get(idKey(value.id));
      if(owners && owner?.profile!==value.profile)invalid('settings.personaDefaults');
      return {...value,id:owner?.id ?? value.id};
    });
  }
  // Local IDs differ when the same native persona was imported on two devices.
  // Reconcile those IDs before previewing fields or transferring history and defaults.
  function alignPersonaBackup(local,incoming) {
    const aliases=new Map();
    if(!incoming.personas?.length)return {source:incoming,aliases};
    const native=new Map(local.personas.map(row=>[personaIdentity(row),row.id]));
    const occupied=new Set(local.personas.map(row=>idKey(row.id)));
    const reserved=new Set([...occupied,...incoming.personas.map(row=>idKey(row.id))]);
    for(const row of incoming.personas){
      const key=idKey(row.id),matched=native.get(personaIdentity(row));
      let dest=matched ?? row.id;
      if(matched===undefined && occupied.has(key)){
        let suffix=1;
        do {dest=key+'~persona'+suffix++;}while(reserved.has(dest));
        reserved.add(dest);
      }
      if(dest!==row.id)aliases.set(key,dest);
    }
    if(!aliases.size)return {source:incoming,aliases};
    const remap=row=>({...row,id:aliases.get(idKey(row.id)) ?? row.id});
    const source={...incoming,personas:incoming.personas.map(remap)};
    if(incoming.settings?.personaDefaults)source.settings={...incoming.settings,personaDefaults:incoming.settings.personaDefaults.map(remap)};
    if(incoming.chatPresets)source.chatPresets=incoming.chatPresets.map(doc=>{
      const links=doc.meta.linkedWorks;
      if(!links?.personaIds)return doc;
      const ids=links.personaIds.map(id=>aliases.get(idKey(id)) ?? id);
      const personaIds=[...new Map(ids.map(id=>[idKey(id),id])).values()];
      return {...doc,meta:{...doc.meta,linkedWorks:{...links,personaIds}}};
    });
    return {source,aliases};
  }
  // Retain readable native filenames on independent copies while preventing a copy
  // from addressing the source persona when either is exported back to the tavern.
  function independentAvatarKey(rows,profile,id) {
    const occupied=new Set(rows.filter(row=>row.profile===profile).map(row=>row.avatarKey));
    const base='quilvori-'+String(id).replace(/[^a-zA-Z0-9_-]/g,'_');
    let key=base+'.png',version=1;
    while(occupied.has(key))key=base+'-'+(++version)+'.png';
    return key;
  }
  function readdressPersona(row,avatarKey) {
    if(row.avatarKey===avatarKey)return;
    row.avatarKey=avatarKey;
    // ST's Duplicate Persona creates a new identity without claiming the source's
    // character or group connections. Other extension-defined data remains portable.
    if(row.nativeExtras && own(row.nativeExtras,'connections')){
      row.nativeExtras={...row.nativeExtras};
      delete row.nativeExtras.connections;
    }
  }

  // A merge keeps existing links on their original works. Links brought in by
  // the backup use the actual destination ID, including a newly chosen copy.
  function remapBackupReferences(result,original,copies,incoming) {
    const indexes=new WeakMap();
    function record(rows,id,field='id') {
      const key=idKey(id);
      if(!rows || key===undefined)return undefined;
      let index=indexes.get(rows);
      if(!index){
        index=new Map(rows.map(row=>[idKey(row[field]),row]));
        indexes.set(rows,index);
      }
      return index.get(key);
    }
    function destination(bucket,value,oldValue) {
      if(value===oldValue || idKey(value)===undefined)return value;
      if(sameId(value,oldValue))return oldValue;
      const rows=bucket==='graph.nodes' ? result.graph.nodes : result[bucket];
      return copies?.get(bucket)?.get(idKey(value)) ?? record(rows,value)?.id ?? value;
    }
    function link(row,old,key,bucket) {
      if(row && row[key]!=null)row[key]=destination(bucket,row[key],old?.[key]);
    }
    for(const card of result.characters){
      const old=record(original.characters,card.id);
      link(card,old,'embeddedBookId','worldBooks');
      link(card.source,old?.source,'embeddedBookId','worldBooks');
      if(isRecord(card.statusBar) && card.statusBar.version===1){
        const bar=card.statusBar, prior=old?.statusBar, scriptId=bar.scriptId;
        link(bar,prior,'scriptId','regexScripts');
        link(bar,prior,'bookId','worldBooks');
        // Entry IDs are local to the destination book. Never use a similarly
        // numbered entry from a different book to resolve this link.
        if(validId(bar.worldEntryId)){
          const bookId=bar.bookId ?? card.embeddedBookId ?? card.source?.embeddedBookId;
          const priorBook=prior?.bookId ?? old?.embeddedBookId ?? old?.source?.embeddedBookId;
          const book=record(result.worldBooks,bookId);
          bar.worldEntryId=sameId(bookId,priorBook) && sameId(bar.worldEntryId,prior?.worldEntryId)
            ? prior.worldEntryId : record(book?.entries,bar.worldEntryId)?.id ?? bar.worldEntryId;
        }
        // A copied script can also have a card-local counterpart. Keep opaque
        // extension data and unrelated embedded scripts intact.
        const scripts=card.stMetadata?.extensions?.regex_scripts;
        if(validId(scriptId) && !sameId(scriptId,bar.scriptId) && Array.isArray(scripts)){
          const embedded=scripts.find(row=>isRecord(row) && sameId(row.id,scriptId));
          if(embedded && !scripts.some(row=>sameId(row?.id,bar.scriptId)))embedded.id=bar.scriptId;
        }
      }
      link(card,old,'avatarAssetId','assets');link(card,old,'stickerPackId','stickerPacks');
      const previous=new Map((old?.expressionAssetIds || []).map(id=>[idKey(id),id]));
      card.expressionAssetIds=card.expressionAssetIds.map(id=>destination('assets',id,previous.get(idKey(id))));
    }
    for(const book of result.worldBooks){
      const old=record(original.worldBooks,book.id);
      link(book,old,'coverAssetId','assets');link(book,old,'stickerPackId','stickerPacks');
      for (const entry of book.entries) {
        const source=entry.workSource;
        if (!isRecord(source) || (source.statusBar!==true && !validId(source.stickerPackId))) continue;
        const prior=record(old?.entries,entry.id)?.workSource;
        link(source,prior,'stickerPackId','stickerPacks');
        link(source,prior,'characterId','characters');
        link(source,prior,'bookId','worldBooks');
      }
    }
    for(const test of result.dialogueTests)link(test,record(original.dialogueTests,test.id),'bookId','worldBooks');
    for(const persona of result.personas){
      const old=record(original.personas,persona.id);
      link(persona,old,'worldBookId','worldBooks');link(persona,old,'avatarAssetId','assets');
    }
    for(const selected of result.settings.personaDefaults){
      link(selected,record(original.settings.personaDefaults,selected.profile,'profile'),'id','personas');
    }
    for(const bucket of ['quickReplySets','regexScripts']) for(const set of result[bucket]){
      const ref=set.workSource,old=record(original[bucket],set.id)?.workSource;
      if (bucket==='regexScripts' && !validId(ref?.stickerPackId)) continue;
      link(ref,old,'stickerPackId','stickerPacks');
      link(ref,old,'characterId','characters');link(ref,old,'bookId','worldBooks');
      if(Array.isArray(ref?.entryIds)){
        const book=record(result.worldBooks,ref.bookId);
        if(book){
          const prior=sameId(ref.bookId,old?.bookId) && Array.isArray(old?.entryIds) ? old.entryIds : [];
          const previous=new Map(prior.map(id=>[idKey(id),id]));
          ref.entryIds=ref.entryIds.map(id=>idKey(id)===undefined ? id : previous.get(idKey(id)) ?? record(book.entries,id)?.id ?? id);
        }
      }
    }
    for(const group of result.groups){
      const old=record(original.groups,group.id);
      for(const member of group.members)link(member,record(old?.members,member.characterId,'characterId'),'characterId','characters');
    }
    for(const script of result.scripts){
      const old=record(original.scripts,script.id);
      for(const beat of script.beats)if(beat.speaker && beat.speaker!=='narrator')
        beat.speaker=String(destination('characters',beat.speaker,record(old?.beats,beat.id)?.speaker));
    }
    for(const node of result.graph.nodes)link(node,record(original.graph.nodes,node.id),'characterId','characters');
    for(const edge of result.graph.edges){
      const old=record(original.graph.edges,edge.id);
      for(const key of ['from','to'])link(edge,old,key,'graph.nodes');
    }
    for(const kind of ['notes','beats'])for(const note of result.timeline[kind])link(note,record(original.timeline[kind],note.id),'chatId','chats');
    for(const theme of result.themes)link(theme,record(original.themes,theme.id),'backgroundAssetId','assets');
    link(result.settings,original.settings,'chatBackgroundAssetId','assets');link(result,original,'activeThemeId','themes');
    for(const doc of result.chatPresets){
      const links=doc.meta.linkedWorks;
      if(!links)continue;
      const prior=record(original.chatPresets,doc.id)?.meta.linkedWorks;
      for(const [key,bucket] of [['characterIds','characters'],['worldBookIds','worldBooks'],['personaIds','personas']]){
        if(!links[key])continue;
        const next=new Map();
        for(const id of links[key]){
          const old=prior?.[key]?.find(value=>sameId(value,id));
          const target=destination(bucket,id,old);
          if(!next.has(idKey(target)))next.set(idKey(target),target);
        }
        links[key]=[...next.values()];
      }
    }
    const basePreset=result.settings.authoringBasePreset,priorPreset=original.settings?.authoringBasePreset;
    if(basePreset){
      link(basePreset.default,priorPreset?.default,'presetId','chatPresets');
      for(const [id,binding] of Object.entries(basePreset.byProfile)){
        link(binding,priorPreset?.byProfile[id],'presetId','chatPresets');
      }
    }
    const folderCollections={cards:'characters',worlds:'worldBooks',chats:'chats'};
    for(const [key,source] of Object.entries(result.settings.folderImports || {})){
      if(own(folderCollections,source?.kind))link(source,original.settings.folderImports?.[key],'id',folderCollections[source.kind]);
    }
    const imported=incoming?.settings?.linkedReviewExceptions,markers=result.settings.linkedReviewExceptions;
    if(!isRecord(imported) || !isRecord(markers))return;
    const local=original.settings?.linkedReviewExceptions || {};
    const binding=card=>card?.embeddedBookId ?? card?.source?.embeddedBookId;
    for(const [key,stamp] of Object.entries(imported)){
      const parts=linkedMarkerParts(key);if(!parts)continue;
      const [bookId,entryId,cardId]=parts;
      const book=record(result.worldBooks,copies?.get('worldBooks')?.get(bookId) ?? bookId);
      const card=record(result.characters,copies?.get('characters')?.get(cardId) ?? cardId);
      const entry=record(book?.entries,entryId);
      const sourceBook=record(incoming.worldBooks,bookId),sourceCard=record(incoming.characters,cardId);
      // A complete backup proves both owners. A partial settings import can
      // still use an existing relationship, but never borrow a contradictory one.
      const owned=(!incoming.worldBooks || sourceBook && (!sourceBook.entries || record(sourceBook.entries,entryId))) &&
        (!incoming.characters || sourceCard && sameId(binding(sourceCard),bookId));
      const validTarget=owned && entry && card && sameId(binding(card),book?.id);
      if(validTarget && sameId(book.id,bookId) && sameId(card.id,cardId)){
        if(!own(markers,key))markers[key]=stamp;
        continue;
      }
      // The ordinary settings merge may have placed the backup stamp on the old key.
      // Restore the local decision there before assigning the backup to its actual pair.
      if(own(local,key))markers[key]=local[key];else delete markers[key];
      if(validTarget){
        parts[0]=idKey(book.id);parts[1]=idKey(entry.id);parts[2]=idKey(card.id);
        markers[JSON.stringify(parts)]=stamp;
      }
    }
  }

  function merge(base, incoming, review) {
    // Check both inputs, but merge the *supplied* fields. Defaults in an old backup must never erase a local edit.
    const local = verify(base);
    if (!isRecord(incoming)) invalid('library');
    const verified=normalize(incoming);
    if(isRecord(incoming.settings?.linkedReviewExceptions))incoming={...incoming,settings:{...incoming.settings,
      linkedReviewExceptions:verified.settings.linkedReviewExceptions}};
    // Identify cases detached in the incoming library before a local book with
    // the same ID could make them appear attached in the combined library.
    if (own(incoming,'dialogueTests') && own(incoming,'worldBooks'))
      incoming={...incoming,dialogueTests:verified.dialogueTests};
    const aligned=alignPersonaBackup(local,incoming);
    incoming=aligned.source;
    if(review)review.personas=aligned;
    const chatConflict = '这份备份和本地的聊天记录有不同的消息，无法确定同一位置的内容。';
    const imageConflict = '表情包中有同名但内容不同的图片，无法自动合并。';
    const idConflict = '编号缺失或重复，无法合并这份备份。';
    const hasId = (row,key) => isRecord(row) && own(row,key) && validId(row[key]);
    function indexed(rows, by, path) {
      const items = new Map();
      for (const row of rows) {
        const id = mergeRowKey(row,by);
        if (id === undefined || items.has(id)) invalid(path, idConflict);
        items.set(id, row);
      }
      return items;
    }
    // Entry IDs identify the same draft across devices. ST UIDs belong to this
    // book's file binding, so a second merge must reuse the first assignment.
    function mergeEntryUids(rows,old) {
      function nativeUid(row) {
        const raw=row?.stUid;
        const uid=typeof raw==='string' && /^(0|[1-9]\d*)$/.test(raw) ? Number(raw) : raw;
        return Number.isSafeInteger(uid) && uid>=0 ? uid : undefined;
      }
      const used=new Set(), collisions=[];
      for(const local of old.values()){
        const uid=nativeUid(local);
        if(uid!==undefined)used.add(uid);
      }
      for(const row of rows){
        const local=old.get(idKey(row.id));
        if(nativeUid(local)!==undefined){row.stUid=local.stUid;continue;}
        const uid=nativeUid(row);
        if(uid===undefined)continue;
        if(used.has(uid))collisions.push(row);
        else {used.add(uid);row.stUid=uid;}
      }
      // Reserve all non-conflicting incoming numbers before filling any gaps.
      let next=0;
      for(const row of collisions){
        while(used.has(next))next++;
        row.stUid=next++;
      }
    }
    function byKey(active, backup, path, by) {
      const old = indexed(active,by,path), incoming = indexed(backup,by,path);
      // Keep the shelf order; use the backup order within books, presets, packs and other works.
      const ids = path.includes('.') ? new Set([...incoming.keys(),...old.keys()]) : new Set([...old.keys(),...incoming.keys()]);
      const rows=Array.from(ids, id => {
        const local=old.get(id);
        if(!incoming.has(id))return structuredClone(local);
        let row;
        if(path==='authoringPresets' || path==='chatPresets' || path==='settings.customPresetRecipes'){
          // Optional fields belong to that revision. A new placement or
          // category can remove a recipe's depth, order or exclusive group.
          row=structuredClone(incoming.get(id));
        }else if(path==='writingReferences'){
          // A saved edition owns its filename, decoder, ordered passages and metadata together.
          row=structuredClone(incoming.get(id));
          if(local){
            const identical=['name','format','encoding','parts'].every(field=>sameValue(row[field],local[field]));
            if(identical)row.edition=local.edition;
            else if(row.edition===local.edition){
              // An imported backup can reuse a token for different text. Keep the
              // assigned token stable through rechecking this preview before commit.
              row.edition=review?.writingEditions?.get(id) || uid('edition');
              review?.writingEditions?.set(id,row.edition);
            }
          }
        }else row=combine(local,incoming.get(id),path);
        // History, selection and file bindings still use the local persisted type.
        if(local && (by==='id' || by==='characterId'))row[by]=local[by];
        if(local && by==='bookmark' && own(local,'id'))row.id=local.id;
        return row;
      });
      if(path==='worldBooks.entries')mergeEntryUids(rows,old);
      return rows;
    }
    function messageIdCounts(rows) {
      const counts = new Map();
      for (const row of rows) if (hasId(row,'id')) {
        const key=idKey(row.id);
        counts.set(key,(counts.get(key) || 0)+1);
      }
      return counts;
    }
    function messages(active,backup,path) {
      const result = [];
      const localIds = messageIdCounts(active), backupIds = messageIdCounts(backup);
      const overlap = Math.min(active.length,backup.length);
      for (let i=0; i<overlap; i++) {
        const a = active[i], b = backup[i];
        // Imported JSONL usually has no IDs. Identical text and compatible speaker/time identify a shared prefix.
        const identified = localIds.get(idKey(a.id)) === 1 && backupIds.get(idKey(b.id)) === 1;
        const sameMessage = identified ? sameId(a.id,b.id) : (typeof a.mes === 'string' && a.mes === b.mes &&
          ['name','send_date','is_user','is_system'].every(field => !own(a,field) || !own(b,field) || a[field] === b[field]));
        if (!sameMessage && !sameValue(a,b)) throw Object.assign(new Error((root.TAI18n?.t(chatConflict) || chatConflict)+' ('+path+'['+i+'])'),{code:'chat-branch'});
        const row=combine(a,b,path);
        if(sameId(a.id,b.id))row.id=a.id;
        result.push(row);
      }
      const longer = active.length > backup.length ? active : backup;
      return result.concat(structuredClone(longer.slice(overlap)));
    }
    function mergeList(current,backup,path) {
      const active = Array.isArray(current) ? current : [];
      if (path === 'chats.messages') return messages(active,backup,path);
      if (path === 'chats.messages.swipes' || path === 'chats.messages.swipe_info') {
        const overlap = Math.min(active.length,backup.length);
        if (!active.slice(0,overlap).every((item,i) => sameValue(item,backup[i])))
          throw Object.assign(new Error((root.TAI18n?.t(chatConflict) || chatConflict)+' ('+path+')'),{code:'chat-branch'});
        return structuredClone(active.length > backup.length ? active : backup);
      }
      const by=mergeKeyType(path);
      if(by==='name' && (!active.length || !backup.length))return structuredClone(active.length ? active : backup);
      if(by==='extensionId' && (!active.every(row=>hasId(row,'id')) || !backup.every(row=>hasId(row,'id'))))
        return structuredClone(backup);
      return byKey(active,backup,path,by);
    }
    function combine(current, backup, path) {
      if(path==='personas.nativeExtras')return structuredClone(backup);
      // Removing an assertion is itself an edit. Combining memberships here could
      // silently reinstate an old assertion, or attach it to another manuscript.
      if(path==='dialogueTests.expectations' || (path==='dialogueTests' && isRecord(current) && !sameDialogueOwner(current,backup)))
        return structuredClone(backup);
      if (Array.isArray(backup)) return mergeList(current,backup,path);
      if (isRecord(backup)) {
        const original = isRecord(current) ? current : {};
        if (path === 'worldBooks.entries' && own(backup,'secondary_keys') && !own(backup,'secondaryKeys'))
          backup = { ...backup, secondaryKeys: backup.secondary_keys };
        if (!review && path === 'stickerPacks.stickers' && own(original,'dataUrl') && own(backup,'dataUrl') && original.dataUrl !== backup.dataUrl)
          invalid(path,imageConflict);
        let chatRows, divergent=false;
        if (review && path==='chats' && current && own(backup,'messages')) {
          try { chatRows=messages(original.messages,backup.messages,'chats.messages'); }
          catch(error) {
            if(error.code!=='chat-branch') throw error;
            divergent=true;
            review.divergedChats.add(String(original.id));
            chatRows=structuredClone(backup.messages);
          }
        }
        const keys = new Set([...Object.keys(original), ...Object.keys(backup)]);
        // fromEntries defines own data properties, including extension-defined names such as "__proto__".
        return Object.fromEntries(Array.from(keys, key => {
          if(chatRows && key==='messages') return [key,chatRows];
          if(divergent && key==='bookmarks') return [key,structuredClone(backup.bookmarks || [])];
          if (!own(backup,key)) return [key, structuredClone(original[key])];
          // A compiled bar and all of its optional write receipts are one
          // choice, including when the backup omitted a local binding.
          if (path==='characters' && key==='statusBar' && backup[key]?.version===1) {
            review?.statusBars?.add(idKey(backup.id));
            return [key,structuredClone(backup[key])];
          }
          const child = own(original,key) ? original[key] : undefined;
          const segment = key.includes('.') ? JSON.stringify([key]) : key;
          return [key, combine(child,backup[key],path ? path + '.' + segment : segment)];
        }));
      }
      return structuredClone(backup);
    }
    const out = combine(local,incoming,'');
    if (!review && local.memoryHtml.trim()) out.memoryHtml = local.memoryHtml;
    const result=verify(out);
    remapBackupReferences(result,local,undefined,incoming);
    return result;
  }

  function erase(library,guard) {
    return protectLegacyReplacement(()=>{
      saveLegacy(library,{replacement:true,guard});
      localStorage.removeItem(PREVIOUS);
    });
  }

  function bytes(library) {
    try {
      return JSON.stringify(library).length;
    } catch (error) {
      return 0;
    }
  }

  root.TAStore = {
    legacyRevision,legacyIdentity:()=>legacyIdentity,parseSaved,verifyStored,withoutTrash,withLegacyLock,hasLegacyLocks,cleanTrashSidecars,legacyTrashRecords,migratedLegacyTrash,
    listTrash,getTrash,purgeTrash,trashRecord,trashChange,trashIds,trashNewest,
    personaIdentity, personaDefaults, independentAvatarKey, readdressPersona,
    collections: Object.freeze(topRows), byId, idKey, sameId, sameValue, sameDialogueOwner, hasReplySources, mergeKeyType, mergeRowKey, remapBackupReferences,
    KEY, databaseMarker, databaseRedirect, uid, emptyLibrary, demoLibrary, normalize, verify, load, recover, save, erase, merge, bytes, storageOk,
  };
  if(typeof module!=='undefined' && module.exports)module.exports=root.TAStore;
})(typeof globalThis !== 'undefined' ? globalThis : window);
