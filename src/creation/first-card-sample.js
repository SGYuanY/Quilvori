/* Original offline manuscripts. These are authored examples, independent
   of the interface language, installed models and the user's library. */
(function(root){
  'use strict';
  root.TAI18n?.add?.({},{
    'first.keywordConflict':{
      zh:'「{slot}」中的锁定原句包含另一处地点的全部关键词（{words}）。请更换锁定位置或调整原句。',
      en:'The quotes locked in “{slot}” contain all keywords for the other location ({words}). Move them or edit the quotes.',
      ja:'「{slot}」に固定した原文に、もう一方の場所のキーワード（{words}）がすべて含まれています。固定先か原文を変更してください。',
      ru:'В цитатах раздела «{slot}» встречаются все ключевые слова другого места ({words}). Перенесите цитаты или измените их.',
      ko:'‘{slot}’에 잠근 원문에 다른 장소의 키워드({words})가 모두 있습니다. 잠금 위치를 옮기거나 원문을 수정하세요.',
      th:'ข้อความที่ล็อกใน “{slot}” มีคำสำคัญของอีกสถานที่ครบทุกคำ ({words}) โปรดย้ายตำแหน่งล็อกหรือแก้ไขข้อความ',
    },
  });
  function ferry(en){
    const [title,name,genre,tone,player,role]=en
      ? ['The Ferry and the Pharmacy','Lin Qiu','Riverside mystery','Quiet suspense','A courier on the night route','Apprentice apothecary']
      : ['渡口与药铺','林秋','江畔悬疑','雨夜里的温情与疑云','接下夜班的送信人','驻守河街的药铺学徒'];
    const [pier,shop]=en?['Reed Ferry','Rainbell Pharmacy']:['芦花渡口','听雨药铺'];
    const brief={genre,tone,player,characters:[{name,role}],locations:[pier,shop].map(place=>({name:place,keywords:[place]})),
      limitations:[],clarifications:[]};
    const character=en?{
      name,description:'Lin Qiu grew up counting the brass bells on passing boats. Her father disappeared on the last crossing a year ago. Tonight his handwriting has surfaced on a medicine parcel.',
      personality:'She checks details twice. When she is afraid she recites the names of herbs under her breath.',
      scenario:'You carry a sealed parcel addressed to a boat that sank last autumn.',
      first_mes:'At Reed Ferry a single brass bell sounds from the empty river. Lin cups a hand around your lantern. “Before you take that boat, may I see who signed for the parcel?”',
      alternate_greetings:['The shutters of Rainbell Pharmacy rattle. Lin sets two identical parcels on the counter. “One came in with you. The other was here when I unlocked the door. Which seal did you press?”'],
    }:{
      name,description:'林秋在河街学了三年药，听得出每条船的铜铃声。父亲一年前随末班船失踪，今晚她却在药包上认出了他的字。',
      personality:'核过两遍才肯落笔。越是害怕，越爱小声背药名。碰上拿不准的事，她会先问同行人的意见。',
      scenario:'你替人跑一趟夜路，手里的药包指名要送上一条去年秋天就沉了的船。',
      first_mes:'芦花渡口的缆绳绷紧了。河面上空荡荡的，却有一声铜铃从雨里传来。林秋用手护住你的灯，盯着药包上的字。“等一等，上船前，能让我看看落款吗？”',
      alternate_greetings:['听雨药铺里只点着一盏灯。林秋把两个一模一样的药包并排搁在柜台上。“一个是你带来的，一个在我开门前就摆在这儿了。”她把印泥推到你面前，“你按的是哪枚印？”'],
    };
    const facts=en?[
      'The last boat leaves at dusk. The ferryman ties its bell with red thread before he goes home. Tonight the thread is cut.',
      'Every outgoing parcel bears a carved plum seal. A chipped petal marks the old seal that went missing last autumn.',
    ]:[
      '末班船在日落时收缆，船夫离开前会用红线缠住铃舌。今晚石阶上留着半截新剪断的红线。',
      '出柜的药包都盖梅花印。旧印缺一瓣，去年秋天就不见了。新印五瓣齐全，收在柜台下的木匣里。',
    ];
    const world={name:title,entries:brief.locations.map(({name,keywords},i)=>({comment:name,keys:[...keywords],content:facts[i]}))};
    return {brief,candidate:{character,world}};
  }

  // Only use words present in the original greeting. Author quotes may now
  // mention the other location, but must never activate its lore as well.
  function chooseKeywords(en,state,{character,world}){
    const choices=en?[['Reed Ferry','brass bell','lantern'],['Rainbell Pharmacy','counter','shutters']]:
      [['芦花渡口','缆绳','河面'],['听雨药铺','柜台','印泥']];
    const greetings=[character.first_mes,character.alternate_greetings[0]].map(text=>text.toLowerCase());
    choices.forEach((words,i)=>{
      const key=words.find(word=>greetings[i].includes(word.toLowerCase()) && !greetings[1-i].includes(word.toLowerCase()));
      if(!key){
        const from=state.openings[1-i].slot,to=state.openings[i].slot;
        const quotes=state.lockedQuotes.filter(q=>q.slot===from && words.some(word=>q.text.toLowerCase().includes(word.toLowerCase())));
        throw Object.assign(Error('first.keywordConflict'),{code:'offline-keywords',from,to,words,quotes});
      }
      state.brief.locations[i].keywords=[key];
      world.entries[i].keys=[key];
    });
  }
  function create(library,idea='',options={}){
    const en=options.language==='en' || (!options.language && !!idea.trim() && !/\p{Script=Han}/u.test(idea));
    const {brief,candidate}=ferry(en);
    const settings={...options,idea,batchId:options.batchId ?? root.TAStore.uid('first'),source:idea.trim()?'idea':'sample'};
    if(idea.trim())candidate.character.scenario=idea;
    // Switching to the offline manuscript keeps earlier decisions and request usage.
    if(options.firstCard)brief.limitations=options.firstCard.brief.limitations;
    const firstCard=root.TAFirstCard.project(brief,settings);
    if(options.firstCard)firstCard.clarifications=structuredClone(options.firstCard.clarifications);
    for(const {slot,text} of firstCard.lockedQuotes){
      const {character,world}=candidate;
      const entry=world.entries.find((_,i)=>slot==='entries['+i+'].content');
      const target=entry || (slot==='alternate_greetings[0]' ? character.alternate_greetings : character);
      const key=entry?'content':target===character?slot:0;
      if(!target[key].includes(text))target[key]+='\n'+text;
    }
    chooseKeywords(en,firstCard,candidate);
    return root.TAFirstCard.build(library,firstCard,candidate,settings);
  }
  root.TAFirstCardSample={create,ferry,chooseKeywords};
})(globalThis);
