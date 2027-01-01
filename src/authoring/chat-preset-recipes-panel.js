// The cart stores IDs only. Resolve them against the reviewed edition of
// the user's recipes on every selection and again when committing.
(function(root){
  'use strict';
  const recipes=root.TAChatPresetRecipes,core=root.TAChatPresets;
  const {el,raw,row,group,label,input,menu,info,badge,action,modal,t,ui,lib,owner,has,scope,prompt,
    roleText,sameValue,diff}=root.TAChatPresetPanel.helpers;
  const placements={main:'主提示词',before_history:'聊天记录之前',after_history:'聊天记录之后',at_depth:'深度注入'};
  const categories=()=>recipes.categories().map(({id,name})=>[id,t(name)]);
  const custom=()=>lib().settings.customPresetRecipes ?? [];
  const categoryMenu=value=>menu('recipe-category',categories(),value);
  function checkEdition(identity,prior){
    if(identity!==owner() || !sameValue(prior,custom()))throw Error('chatPreset.stale');
  }
  async function persist(identity,prior,rows){
    checkEdition(identity,prior);
    const settings={...lib().settings};
    if(rows.length)settings.customPresetRecipes=recipes.normalizeCustomRecipes(rows);
    else delete settings.customPresetRecipes;
    await ui().commitLibrary({...lib(),settings});
  }
  function saveBlock(ctx,id){
    const p=prompt(ctx.doc,id),prior=structuredClone(custom());
    const box=modal('存为我的积木','save-recipe'),name=input('recipe-name',p.name ?? ''),category=categoryMenu('prose');
    name.maxLength=120;
    box.body.append(label('提示块名称',name),label('积木分类',category),
      el('div','cp-dialog-foot',box.button('confirm-recipe','保存',async()=>{
        ctx.guard();
        const item=recipes.fromPromptBlock(p,{doc:ctx.doc,name:name.value,category:category.value});
        await persist(ctx.identity,prior,[...prior,item]);
        box.close();ui().toast(t('已存入我的积木。'),{kind:'success'});
      },true)));
    name.focus();
  }
  function edit(item,save){
    const box=modal(item?'编辑积木':'新建积木','edit-recipe');
    const name=input('recipe-name',item?.name),category=categoryMenu(item?.category ?? 'prose');
    const role=menu('recipe-role',['system','user','assistant'].map(key=>[key,roleText(key)]),item?.role);
    const placement=menu('recipe-position',Object.entries(placements).map(([key,title])=>[key,t(title)]),
      item?.placement ?? 'before_history');
    const depth=input('recipe-depth',item?.depth ?? 1,'number'),order=input('recipe-order',item?.order ?? 100,'number');
    depth.min=order.min=0;depth.max=16;order.max=1000;
    const depthFields=group(label('注入深度',depth),label('深度内排序权重',order));
    const text=input('recipe-content',item?.content,'textarea');
    name.maxLength=120;text.rows=7;text.maxLength=12000;
    placement.onchange=()=>{depthFields.hidden=placement.value!=='at_depth';};
    placement.onchange();
    const submit=box.button('confirm-recipe','保存',async()=>{
      const next=recipes.validateCustomRecipe({id:item?.id ?? core.uid('recipe'),name:name.value,content:text.value,
        category:category.value,role:role.value,placement:placement.value,
        ...(item?.exclusiveGroup && item.category===category.value?{exclusiveGroup:item.exclusiveGroup}:{}),
        ...(placement.value==='at_depth'?{depth:depth.valueAsNumber,order:order.valueAsNumber}:{})});
      await save(next);box.close();
    },true);
    box.body.append(label('提示块名称',name),group(label('积木分类',category),label('角色',role),
      label('插入位置',placement)),depthFields,label('提示块正文',text),el('div','cp-dialog-foot',submit));
    name.focus();
  }
  function remove(item,save){
    const box=modal('删除积木','remove-recipe',item.name);
    box.body.append(info('已拼好的预设不会改变。'),el('div','cp-dialog-foot',
      box.button('confirm-delete-recipe','删除',async()=>{await save();box.close();})));
  }
  function preview(ctx,ids,prior,parent){
    const box=modal('追加到当前预设','append-recipes',ctx.doc.name),view=el('section','stack');
    const policy=menu('recipe-policy',[['rename',t('重名时生成新 ID')],['overwrite',t('覆盖同 ID 的共享块')]],'rename');
    const scopeId=scope(ctx.doc).character_id,tools=root.TAChatPresetTools;
    function paint(){
      view.replaceChildren();
      try{
        ctx.guard();checkEdition(ctx.identity,prior);
        const plan=recipes.appendToPreset(ctx.doc,scopeId,ids,{customRecipes:prior,conflictPolicy:policy.value});
        for(const {before,after,id} of plan.changes){
          view.append(row(badge(t(before?'覆盖现有块':'新增规则'),before?'warn':'ok'),raw('strong',after.name),
            raw('small',id)),before?diff(before.content,after.content):raw('pre',after.content));
        }
        if(plan.crossScopeImpacts.length)view.append(info('覆盖共享块会影响引用它的所有作用域。'));
        for(const change of plan.crossScopeImpacts)view.append(tools.impact(change.name+' · '+change.id,change.scopeIds));
        const reviewed=tools.reviewReferences(plan.next,view);
        view.append(el('div','cp-dialog-foot',box.button('apply-recipes','确认追加',async()=>{
          checkEdition(ctx.identity,prior);
          await ctx.commit(reviewed(plan.next),'追加到当前预设',scopeId);
          box.close();parent.close();
        },true)));
      }catch(error){view.append(info(error.message));}
    }
    policy.onchange=paint;
    box.body.append(label('冲突处理',policy),view);paint();
  }

  function open(origin){
    // Saving a custom recipe can remount the stage underneath this dialog.
    const ctx=origin.session(),box=modal('规则积木超市','recipes'),grid=el('div','cp-recipe-grid');
    let prior=structuredClone(custom()),ids=[],mine=false,category='pov';
    const titleOf=item=>recipes.listOfficial().includes(item)?t(item.name):item.name;
    const tabs=el('div','cp-pills'),filters=el('div','cp-pills cp-categories');
    const official=action('official-recipes','官方标准积木',()=>{mine=false;paint();});
    const personal=action('my-recipes','我的积木',()=>{mine=true;paint();});
    tabs.append(official,personal);
    const create=action('new-recipe','新建积木',()=>edit(null,next=>update([...prior,next])));
    const count=badge('','soft'),message=el('span','help');
    message.setAttribute('role','status');
    const clear=action('clear-recipes','清空选择',()=>select([]),false,()=>ids.length>0);
    const assemble=asTemplate=>()=>{
      const next=modal(asTemplate?'拼成我的母版':'拼成新预设','assemble-recipes');
      const name=input('assembled-name',t(asTemplate?'我的母版':'新建预设')+' '+(lib().chatPresets.length+1));
      const note=input('assembled-summary','','textarea');note.maxLength=400;note.rows=3;
      next.body.append(label('预设名称',name));
      if(asTemplate)next.body.append(label('母版简介',note));
      next.body.append(el('div','cp-dialog-foot',next.button('confirm-assemble','保存',async()=>{
        checkEdition(ctx.identity,prior);
        const doc=recipes.assemblePreset(ids,{name:name.value,asTemplate,templateSummary:note.value,customRecipes:prior});
        await ctx.create(doc,asTemplate?'拼成我的母版':'拼成新预设');
        next.close();box.close();
      },true)));
      name.focus();name.select();
    };
    const build=action('assemble-preset','拼成新预设',assemble(false),true);
    const pin=action('assemble-template','拼成我的母版',assemble(true));
    const append=action('append-recipes','追加到当前预设',()=>preview(ctx,ids,prior,box));
    append.hidden=!ctx.doc;
    const foot=el('footer','cp-cart',row(count,clear,message),row(build,pin,append));
    for(const [key,name] of categories()){
      const button=action('recipe-filter','',()=>{category=key;paint();});
      button.dataset.category=key;button.textContent=name;
      filters.append(button);
    }
    async function update(rows){
      await persist(ctx.identity,prior,rows);
      prior=structuredClone(custom());
      const available=new Set(recipes.listAll(prior).map(item=>String(item.id)));
      select(ids.filter(id=>available.has(String(id))));
      paint();
    }
    function select(next){
      const {items,replaced}=recipes.resolveSelection(next,prior);
      ids=items.map(item=>item.id);
      count.textContent=t('chatPreset.chosen',{count:ids.length});
      message.textContent=replaced.length?t('chatPreset.replacedRecipe',{name:titleOf(replaced.at(-1))}):'';
      message.dataset.noTranslate='';
      build.disabled=pin.disabled=clear.disabled=!ids.length;
      append.disabled=!ids.length || !ctx.doc || !scope(ctx.doc);
      for(const node of grid.querySelectorAll('[data-cp-field="recipe-id"]'))
        node.checked=has(ids,node.value);
    }
    function paint(){
      grid.replaceChildren();
      official.setAttribute('aria-pressed',String(!mine));
      personal.setAttribute('aria-pressed',String(mine));
      filters.hidden=mine;create.hidden=!mine;
      for(const button of filters.children)button.setAttribute('aria-pressed',String(button.dataset.category===category));
      const rows=mine?prior:recipes.listOfficial().filter(r=>r.category===category);
      if(!rows.length)grid.append(info('还没有积木。新建一块，或从编辑器保存公开规则。'));
      for(const item of rows){
        const {id,placement}=item,field=input('recipe-id',id,'checkbox');
        field.checked=has(ids,id);
        field.onchange=()=>select(field.checked?[...ids,id]:ids.filter(key=>!core.sameId(key,id)));
        const meta=row(badge(placement==='at_depth'?'@D'+item.depth:t(placements[placement]),placement==='at_depth'?'warn':'soft'));
        if(item.exclusiveGroup)meta.append(badge(t('互斥')+' · '+t(({pov_mode:'叙事视角',reply_pace:'回复篇幅',
          prose_flavor:'文风偏好'})[item.exclusiveGroup])));
        if(mine)meta.append(badge(categories().find(([key])=>key===item.category)[1],'soft'));
        const card=el('article','cp-recipe-card qv-glass-panel',
          el('label','cp-recipe-option',field,raw('strong',titleOf(item))),meta,
          el('details','cp-rule-directory',el('summary',null,t('查看原文')),raw('pre',item.content)));
        card.dataset.cpRecipe=String(id);
        if(mine)card.append(row(action('edit-recipe','编辑积木',()=>edit(item,next=>update(prior.map(r=>r===item?next:r)))),
          action('delete-recipe','删除积木',()=>remove(item,()=>update(prior.filter(r=>r!==item))))));
        grid.append(card);
      }
    }
    box.body.append(el('div','cp-bank-bar',tabs,create),info('勾选即可离线拼装，同组互斥规则以最后选择为准。'),filters,grid,foot);
    paint();select([]);
  }
  root.TAChatPresetRecipePanel={open,saveBlock};
})(globalThis);
