(function(root){
  'use strict';
  const core=()=>root.TAClicheRadar,ui=()=>root.TAUI,t=(key,values)=>ui().t(key,values);
  const preferenceKey='quilvori.cliche-radar.v1',pairViews=new WeakMap();
  const categories={reaction:'生理反应',atmosphere:'比喻与氛围',transition:'叙事推进',rhythm:'句式与标点',custom:'自定义监测词'};
  const whitelistLimit=()=>core().defaults.length+core().limits.terms;
  let temporary,saving=false;
  function preferences(){
    let data=temporary;
    if(!data)try{data=JSON.parse(root.localStorage.getItem(preferenceKey) || '{}');}catch{ /* Keep defaults. */ }
    const list=(value,max)=>core().terms(Array.isArray(value)?value:[],max);
    return {ignoreQuotes:data?.ignoreQuotes!==false,customTerms:list(data?.customTerms),whitelist:list(data?.whitelist,whitelistLimit())};
  }
  function persist(data){
    try{root.localStorage.setItem(preferenceKey,JSON.stringify(data));temporary=null;}
    catch{
      temporary=data;
      ui().toast(t('本机无法保存偏好，选项仅在本页生效。'),{kind:'warning'});
    }
  }
  function node(tag,text,cls){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  }
  function authored(tag,text,cls){const el=node(tag,text,cls);el.dataset.noTranslate='';return el;}
  function button(action,label,run){
    const el=node('button',t(label),'btn btn-small');
    el.type='button';el.dataset.radarAction=action;el.onclick=run;
    return el;
  }
  async function save(content,control){
    if(saving || !control.isConnected)return;
    const presets=root.TAAuthoringPresets;
    const error=err=>ui().toast(t(err.message),{kind:'error'});
    saving=control.disabled=true;
    try{
      const receipt=await presets.save({...presets.fresh(),name:t('防套话写作建议'),category:'style_guide',content,
        targetKind:'character_field',targetField:'system_prompt',sourceNames:[]});
      root.TAAuthoringPresetsPanel.rememberReceipt(receipt);
      ui().toast(t('已存为常用创作片段。'),{kind:'success',id:'cliche-radar-save',action:{
        label:t('撤销'),onClick:async()=>{
          try{await presets.undo(receipt);ui().toast(t('预设操作已撤销。'),{kind:'success'});}
          catch(err){error(err);}
        },
      }});
    }catch(err){error(err);}
    finally{saving=control.disabled=false;}
  }
  function draftArea(report){
    const area=node('section',null,'stack');
    const generate=button('draft','生成正向防套话规则草稿',()=>{
      const content=core().buildRuleDraft(report,root.TAI18n.prefs.lang);
      const output=authored('pre',content,'brake-diff'),actions=node('div',null,'row');
      output.dataset.radarDraft='';output.tabIndex=0;
      const store=button('save','存为常用创作片段',()=>save(content,store));
      actions.append(button('copy','复制规则草稿',()=>ui().copyText(content)),store);
      area.replaceChildren(node('strong',t('防套话写作建议')),output,actions);
      output.focus({preventScroll:true});
    });
    area.append(generate);
    return area;
  }

  // Clip the context as well as the mark to this prose span. In particular,
  // never expose a neighbouring private thought as part of a public excerpt.
  function excerpt(hit,{content,label}){
    const {start,end,prose}=hit;
    let left=Math.max(prose.start,start-30),right=Math.min(prose.end,end+30);
    if(left>prose.start && /[\udc00-\udfff]/.test(content[left]))left--;
    if(right<prose.end && /[\udc00-\udfff]/.test(content[right]))right++;
    const line=authored('blockquote');
    line.append(authored('small',label,'help'),node('br'),(left>prose.start?'…':'')+content.slice(left,start),
      authored('mark',content.slice(start,end)),content.slice(end,right)+(right<prose.end?'…':''));
    return line;
  }
  function results(host,report,source,allow){
    const summary=node('p',report.total?t('radar.total',{count:report.total,terms:report.counts.length}):t('本次未检出套话。'),'help');
    summary.dataset.radarTotal=report.total;summary.setAttribute('role','status');host.append(summary);
    if(report.limited)host.append(node('p',t('已达到本地检查上限，部分内容未统计。'),'help'));
    if(!report.total)return;
    host.append(draftArea(report));
    const byTerm=new Map(report.counts.map(item=>[item.id,[]]));
    for(const hit of report.hits)byTerm.get(hit.entry.id).push(hit);
    for(const [category,title] of Object.entries(categories)){
      const entries=report.counts.filter(row=>row.category===category);
      if(!entries.length)continue;
      const group=node('section',null,'stack');
      group.dataset.radarCategory=category;
      group.append(node('strong',t(title)+' · '+entries.reduce((total,item)=>total+item.count,0)));
      for(const {id,term,count} of entries){
        const article=node('article',null,'brake-hit'),row=node('div',null,'row');
        article.dataset.radarTerm=id;
        row.append(authored('bdi',term),node('span','× '+count),button('allow','加入白名单',()=>allow(term)));
        article.append(row);
        const matches=byTerm.get(id),more=button('more','查看更多命中',()=>append(10));
        let shown=0;
        function append(limit){
          more.remove();
          const end=Math.min(shown+limit,matches.length);
          while(shown<end){
            const hit=matches[shown++];
            article.append(excerpt(hit,source(hit.floor)));
          }
          if(shown<matches.length)article.append(more);
        }
        append(2);group.append(article);
      }
      host.append(group);
    }
  }
  function mount(host,kind,state,analyze){
    const panel=node('details',null,'brake-scan'),body=node('div',null,'stack');
    panel.dataset.clicheRadar=kind;
    panel.append(node('summary',t('套话雷达（本地只读）')),body);
    host.append(panel);
    function update(){
      if(!panel.open)return;
      const options=preferences(),{customTerms,whitelist}=options;
      const {report,source}=analyze(options);
      const quotes=node('label',null,'check'),check=node('input');
      check.type='checkbox';check.checked=options.ignoreQuotes;check.dataset.radarQuotes='';
      check.onchange=()=>{options.ignoreQuotes=check.checked;changed();};
      quotes.append(check,node('span',t('跳过引号内的台词')));
      const entry=node('div',null,'row'),input=authored('input');
      input.type='text';input.maxLength=core().limits.termLength;input.dataset.radarInput='';
      input.placeholder=t('按原文添加监测词');input.setAttribute('aria-label',input.placeholder);
      const add=button('add','添加监测词',()=>{
        const term=input.value.trim();
        if(!term)return;
        if(customTerms.length>=core().limits.terms)return full();
        const same=value=>core().key(value)===core().key(term);
        if(customTerms.some(same) || core().defaults.some(row=>same(row.term)))
          return ui().toast(t('已在监测词表中。'),{kind:'info'});
        customTerms.push(term);changed();
      });
      input.onkeydown=event=>{
        if(event.key==='Enter' && !event.isComposing){event.preventDefault();add.click();}
      };
      entry.append(input,add);
      body.replaceChildren(node('p',t(kind==='pair'?'检查所选角色栏位和世界书条目的正文。锁定内容仅供查看。':'只检查已完成的助手回复。'),'help'),quotes,entry);
      function changed(){persist(options);update();}
      function full(){ui().toast(t('词表已满，请先移除部分词条。'),{kind:'warning'});}
      function list(title,terms,action,label){
        if(!terms.length)return;
        body.append(node('strong',t(title)));
        terms.forEach((term,index)=>{
          const row=node('div',null,'row');
          row.append(authored('bdi',term),button(action,label,()=>{terms.splice(index,1);changed();}));
          body.append(row);
        });
      }
      list('自定义监测词',customTerms,'remove','删除监测词');
      list('套话白名单',whitelist,'restore','移出白名单，恢复检测');
      results(body,report,source,term=>{
        if(whitelist.length>=whitelistLimit())return full();
        whitelist.push(term);changed();
      });
    }
    panel.ontoggle=()=>{
      if(!panel.isConnected)return;
      state.open=panel.open;
      if(!panel.open)body.replaceChildren();
      else if(!body.childElementCount)update();
    };
    if(state.open){panel.open=true;update();}
    return update;
  }
  function mountPair(host,selection){
    const state=pairViews.get(selection) || {};
    pairViews.set(selection,state);
    return mount(host,'pair',state,options=>{
      const {cardId,bookId,writeScope,entries}=selection,{characters,worldBooks}=ui().state.lib;
      const {byId,idKey}=root.TAStore,card=byId(characters,cardId),book=byId(worldBooks,bookId);
      const fields=writeScope?.cardFields ?? root.TAPairReview.fields.character;
      const ids=writeScope?.entryIds ?? entries,selected=ids && new Set(ids.map(idKey));
      const rows=[];
      function push(content,label){
        if(typeof content==='string' && content)rows.push({content,label});
      }
      if(card)for(const field of fields){
        if(field==='name' || field==='tags')continue;
        const title=t(root.NIJANAI.CARD_FIELDS[field] || field),value=card[field];
        if(Array.isArray(value))value.forEach((text,i)=>push(text,title+' #'+(i+1)));
        else push(value,title);
      }
      for(const item of book?.entries || [])if(!selected || selected.has(idKey(item.id)))
        push(item.content,t('世界书条目')+' · '+(item.comment || t('未命名'))+' (#'+item.id+')');
      return {report:core().scanMany(rows.map(r=>r.content),options),source:index=>rows[index]};
    });
  }
  function mountPlaytest(host,state,read){
    return mount(host,'playtest',state,options=>{
      const messages=read();
      state.tracker??=core().createTracker();
      return {report:state.tracker.sync(messages,options),
        source:index=>({content:messages[index].content,label:t('radar.floor',{number:index+1})})};
    });
  }
  root.TAClicheRadarPanel={mountPair,mountPlaytest};
})(globalThis);
