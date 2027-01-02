// A native document is edited on a copy. Every accepted change uses the same
// guarded library transaction, including restores and model-assisted changes.
(function(root){
  'use strict';
  const core=root.TAChatPresets,history=root.TAChatPresetHistory,stitch=root.TAChatPresetStitch;
  const metadata=root.TAChatPresetUIMeta;
  const ui=()=>root.TAUI,lib=()=>ui().state.lib,t=(key,vars)=>ui().t(key,vars);
  const owner=()=>root.TALibraryDB.identity(),same=core.sameId;
  const find=(rows,id)=>root.TAStore.byId(rows,id);
  const has=(ids,id)=>ids.some(value=>same(value,id));
  const toggle=(ids,id,on)=>on?(has(ids,id)?ids:[...ids,id]):ids.filter(value=>!same(value,id));
  const prompt=(doc,id)=>doc.prompts.find(p=>same(p.identifier,id));
  const scope=doc=>doc.prompt_order.length?stitch.scopeOf(doc):null;
  const roles=new Map([['system','系统消息'],['user','用户消息'],['assistant','助手消息']]);
  const roleText=(role='system')=>roles.has(role)?t(roles.get(role)):role;
  const scopeLabel=id=>String(id)==='100001'?t('全部角色通用')+' (100001)':t('角色专属')+' · '+id;
  const stockMarkers={
    worldInfoBefore:['World Info (before)','chatPreset.marker.worldInfoBefore'],
    personaDescription:['Persona Description','chatPreset.marker.personaDescription'],
    charDescription:['Char Description','chatPreset.marker.charDescription'],
    charPersonality:['Char Personality','chatPreset.marker.charPersonality'],
    scenario:['Scenario','chatPreset.marker.scenario'],
    dialogueExamples:['Chat Examples','chatPreset.marker.dialogueExamples'],
    worldInfoAfter:['World Info (after)','chatPreset.marker.worldInfoAfter'],
    chatHistory:['Chat History','chatPreset.marker.chatHistory'],
  };
  function markerName(p){
    const id=String(p.identifier);
    if(Object.hasOwn(stockMarkers,id) && (!p.name || p.name===stockMarkers[id][0] || p.name===id))
      return t(stockMarkers[id][1]);
    return p.name || id;
  }
  const sameValue=(a,b)=>root.TAStore.sameValue(a,b);
  const textError=error=>t(error.message || 'chatPreset.invalid');
  const warn=error=>ui().toast(textError(error),{kind:'warning'});
  function el(tag,cls,...children){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    for(const item of children)if(item!=null)node.append(item);
    return node;
  }
  function raw(tag,value,cls){
    const node=el(tag,cls,String(value ?? ''));node.dataset.noTranslate='';return node;
  }
  const row=(...items)=>el('div','row cp-actions',...items);
  const group=(...items)=>el('div','cp-grid',...items);
  const label=(title,input)=>el('label','field',el('span','field-label',t(title)),input);
  const info=(key,vars)=>el('p','help',t(key,vars));
  function badge(text,kind='',authored=false){
    const node=authored?raw('span',text,'cp-badge'+(kind?' is-'+kind:'')):el('span','cp-badge'+(kind?' is-'+kind:''),text);
    return node;
  }
  function action(key,title,fn,primary=false,canRun){
    const btn=el('button','btn btn-small'+(primary?' btn-primary':''),t(title));
    btn.type='button';btn.dataset.cp=key;
    btn.onclick=async()=>{
      if(btn.disabled)return;
      btn.disabled=true;
      try{await fn();}catch(error){warn(error);}finally{
        // Readiness can change while a request is in flight.
        btn.disabled=canRun?!canRun():false;
      }
    };
    return btn;
  }
  function input(key,value='',type='text'){
    const node=raw(type==='textarea'?'textarea':'input','');
    if(type!=='textarea')node.type=type;
    node.dataset.cpField=key;node.value=value;return node;
  }
  function menu(key,entries,value){
    const select=el('select');select.dataset.cpField=key;
    for(const [id,name] of entries){
      const item=new Option(String(name),String(id));item.dataset.noTranslate='';select.add(item);
    }
    if(value!=null)select.value=String(value);
    return select;
  }
  function check(key,title,on,change){
    const node=input(key,'','checkbox');node.checked=on;
    node.onchange=()=>change(node.checked);
    return el('label','check',node,el('span',null,t(title)));
  }
  function panel(title,kind,subtitle='',drawer=false,options={}){
    const dialog=el(drawer?'aside':'dialog','cp-dialog qv-glass-panel'+(drawer?' cp-ai-drawer':'')),
      body=el('div','cp-body stack'),status=el('p','cp-message');
    dialog.dataset.cpDialog=kind;dialog.setAttribute('aria-label',t(title));
    status.setAttribute('role','status');status.hidden=true;
    const close=action(drawer?'ai-close':'close','关闭',async()=>{
      if(!options.beforeClose || await options.beforeClose())dismiss();
    });
    const headLeft=el('div','cp-dialog-head-left',el('h2',null,t(title)));
    if(subtitle)headLeft.append(badge(subtitle,'soft',true));
    dialog.append(el('header','cp-header',headLeft,close),status,body);
    const abort=new AbortController();
    function dismiss(){
      abort.abort();
      if(dialog.open)dialog.close();
      dialog.remove();
    }
    if(!drawer)dialog.onclose=dismiss;
    document.body.append(dialog);
    if(!drawer)dialog.showModal();
    function notice(message){status.hidden=false;status.textContent=message;dialog.scrollTop=0;}
    function button(key,title,fn,primary=false,canRun){
      return action(key,title,async()=>{
        if(dialog.getAttribute('aria-busy')==='true')return;
        status.hidden=true;
        try{
          dialog.setAttribute('aria-busy','true');body.inert=true;
          await fn();
        }catch(error){notice(textError(error));}
        finally{body.inert=false;dialog.setAttribute('aria-busy','false');}
      },primary,canRun);
    }
    return {dialog,body,notice,button,signal:abort.signal,close:dismiss};
  }
  const modal=(title,kind,subtitle)=>panel(title,kind,subtitle);
  async function readSource(file){
    if(file.size>16*1024*1024)throw Error('chatPreset.size');
    let text,json;
    try{text=await ui().readText(file);}catch{throw Error('无法读取该文件。');}
    try{json=JSON.parse(text.replace(/^\uFEFF/,''));}
    catch{throw Error('无法解析 JSON。');}
    return {json,name:file.name.replace(/\.json$/i,'')};
  }
  async function pick(onSelect){
    const file=await ui().pickFile('.json,application/json',false);
    if(!file)return;
    onSelect?.();
    const {json,name}=await readSource(file);
    // All JSON pickers, including temporary stitch sources and offline
    // comparisons, must stop before an independent script reaches the library.
    if(root.TAStScriptInspector.isStandaloneScript(json)){
      root.TAChatPresetTools.inspectScript(json);
      return;
    }
    return {json,name};
  }
  function report(stripped,warnings=[]){
    const block=el('details','cp-report',el('summary',null,t('chatPreset.removed',{count:stripped.length})));
    block.dataset.cpReport='';block.open=!!stripped.length || !!warnings.length;
    if(stripped.length)block.append(info('仅列出移除的字段路径，未保存凭据。'),raw('pre',stripped.map(r=>r.path).join('\n')));
    if(warnings.length)block.append(info('请核对以下未匹配或保留字段'),raw('pre',warnings.join('\n')));
    return block;
  }
  const previewLimit=16384;
  // Stop at the display budget, even for a single multi-megabyte string.
  // This is a text preview only. Downloads always use the original document.
  function rawPreview(value){
    const view=el('details','cp-raw-json',el('summary',null,t('查看原始 JSON 数据')));
    view.ontoggle=()=>{
      if(!view.open || view.children.length>1)return;
      let out='';
      const quote=s=>JSON.stringify(s.slice(0,previewLimit+1));
      function write(item,indent){
        if(out.length>previewLimit)return;
        if(item===null || typeof item!=='object'){
          out+=typeof item==='string'?quote(item):String(item);return;
        }
        const array=Array.isArray(item),pad=indent+'  ';
        out+=array?'[':'{';
        let first=true;
        for(const key in item){
          if(!Object.hasOwn(item,key))continue;
          out+=(first?'':',')+'\n'+pad;
          if(!array)out+=quote(key)+': ';
          write(item[key],pad);first=false;
          if(out.length>previewLimit)return;
        }
        if(!first)out+='\n'+indent;
        out+=array?']':'}';
      }
      write(value,'');
      const encoder=new TextEncoder(),bytes=new Uint8Array(previewLimit);
      const clipped=encoder.encodeInto(out,bytes).read<out.length;
      // Reserve the three UTF-8 bytes of the ellipsis without cutting a pair.
      if(clipped)out=out.slice(0,encoder.encodeInto(out,bytes.subarray(3)).read)+'…';
      view.append(raw('pre',out));
      if(clipped)view.append(info('预览已截短。导出不受预览长度限制。'));
    };
    return view;
  }
  function structureSummary(value){
    return info('chatPreset.structureSize',{blocks:value.prompts.length,scopes:value.prompt_order?.length ?? 0});
  }
  function extensionSummary(before,after,compare=true){
    const fields=value=>value && typeof value==='object' && !Array.isArray(value)?value:{};
    const left=fields(before),right=fields(after);
    const entries=[...new Set([...Object.keys(left),...Object.keys(right)])].map(key=>{
      const a=Object.hasOwn(left,key),b=Object.hasOwn(right,key);
      const status=!compare?'':!a?'added':!b?'removed':sameValue(left[key],right[key])?'same':'changed';
      const bytes=a?history.jsonBytes(left[key]):null,next=status==='same'?bytes:b?history.jsonBytes(right[key]):null;
      return {key,status,bytes,next};
    });
    if(!entries.length)return null;
    entries.sort((a,b)=>Number(a.status==='same')-Number(b.status==='same') ||
      Math.max(b.bytes,b.next)-Math.max(a.bytes,a.next));
    const list=el('section','cp-extension-summary',el('strong',null,t('扩展字段')));
    const kinds={added:'已新增',removed:'已移除',changed:'已修改',same:'未变化'};
    const size=bytes=>bytes===null?'—':t('chatPreset.bytes',{bytes});
    let start=0;
    const more=action('more-fields','加载更多',draw);
    function draw(){
      more.remove();
      for(const {key,status,bytes,next} of entries.slice(start,start+20)){
        const line=el('div','cp-extension-field',raw('code',key),
          status?badge(t(kinds[status]),status==='same'?'soft':'warn'):null,
          el('span',null,compare?size(bytes)+' → '+size(next):size(next)));
        line.dataset.cpExtension=key;line.dataset.change=status;list.append(line);
      }
      start+=20;
      if(start<entries.length)list.append(more);
    }
    draw();return list;
  }
  function diff(before,after,{extensions=false,child=false,native=false,base,hasBase=false,migration=false,downloads=[]}={}){
    const versions=[[migration?'个人稿':'修改前',before],[migration?'新原件':'修改后',after]];
    if(hasBase || base!==undefined)versions.push([migration?'旧原件':'共同基线',base]);
    const sizes=versions.map(([,v])=>v===undefined || extensions?0:history.jsonBytes(v));
    const large=extensions || child || sizes.some(bytes=>bytes>previewLimit);
    if(!large){
      const text=v=>v===undefined?t('字段缺失'):typeof v==='string' && !downloads.length?v:JSON.stringify(v,null,2);
      return group(...versions.map(([title,v])=>el('div','cp-diff',info(title),raw('pre',text(v)))));
    }
    const summary=extensions?extensionSummary(before,after):native?extensionSummary(before?.extensions,after?.extensions):null;
    return el('div','stack',summary,group(...versions.map(([title,v],i)=>{
      const side=el('div','cp-diff',info(title));
      if(v===undefined)side.append(info('字段缺失'));
      else{
        if(native)side.append(structureSummary(v));
        if(!extensions || i===2)side.append(info('chatPreset.bytes',{bytes:extensions?history.jsonBytes(v):sizes[i]}));
        side.append(rawPreview(v));
        if(downloads[i])side.append(action('download-version','导出此版本的预设',downloads[i]));
      }
      return side;
    })));
  }
  const drafts=new Map();
  let reportedDirty=false;
  let pending,library,selected,feedback,queued,recentPair,view='shelf',mode='easy',shelfQuery='',shelfFilter='all';
  function reset(){
    if(library!==owner()){
      library=owner();drafts.clear();pending=selected=feedback=queued=recentPair=undefined;view='shelf';mode='easy';shelfQuery='';shelfFilter='all';
      notifyDrafts();
    }
  }
  function liveDrafts(){
    return [...drafts.values()].filter(d=>d.dirty && find(lib().chatPresets,d.base.id));
  }
  function unsaved(){
    reset();
    return liveDrafts().length>0;
  }
  function notifyDrafts(){
    const dirty=liveDrafts().length>0;
    if(dirty===reportedDirty)return;
    reportedDirty=dirty;
    root.dispatchEvent(new Event('quilvori-preset-drafts'));
  }
  function discardUnsaved(){
    reset();
    for(const [key,draft] of drafts)if(draft.dirty)drafts.delete(key);
    notifyDrafts();
    const pane=document.querySelector('[data-prompts-pane="native"]');
    if(pane)render(pane);
  }
  async function saveUnsaved(){
    reset();
    const identity=library,items=liveDrafts();
    // Check every draft before writing the first one, including hidden editors.
    if(document.querySelector('[data-prompts-pane="native"] :invalid') ||
       items.some(d=>!core.valid(d.value)))throw Error('chatPreset.invalid');
    for(const draft of items)guard(draft.base,identity);
    const before=lib();
    try{
      for(const draft of items){
        await save(draft.value,draft.base,'保存预设',identity,{quiet:true});
        if(identity!==owner())throw Error('chatPreset.stale');
      }
    }finally{
      // A later write can fail after earlier drafts were committed. Rebind the
      // editor to the current library while retaining the unsaved copies.
      if(identity===owner() && lib()!==before && ui().state.route==='prompts')ui().renderStage();
    }
  }
  function guard(expected,identity){
    const live=find(lib().chatPresets,expected.id);
    if(identity!==owner() || !live || !sameValue(live,expected))throw Error('chatPreset.stale');
    return live;
  }
  async function save(next,expected,reason,identity,{notice,scopeId,quiet=false}={}){
    if(identity!==owner())throw Error('chatPreset.stale');
    const live=expected?guard(expected,identity):null;
    if(!core.valid(next) || live && !same(live.id,next.id) || !live && find(lib().chatPresets,next.id))
      throw Error('chatPreset.invalid');
    const doc=structuredClone(next);
    if(live && reason!=='恢复预设快照')doc.meta.updatedAt=new Date().toISOString();
    const chatPresets=live?lib().chatPresets.map(p=>p===live?doc:p):[doc,...lib().chatPresets];
    const snapshots=live?[history.createSnapshot(live,t(reason))]:[];
    const before=live && root.TAAbPlaytest.freezePresetSnapshot(live);
    await ui().commitLibrary({...lib(),chatPresets},[],false,null,{chatPresetSnapshots:snapshots});
    if(identity!==owner())return;
    if(before){
      const saved=find(lib().chatPresets,doc.id);
      // A stitch can explicitly target a non-active scope. A manual save
      // can change the active scope itself, so preserve each side's choice.
      recentPair=saved && sameValue(saved,doc)?Object.freeze({identity,presetId:doc.id,reason,before,
        beforeScopeId:scopeId ?? scope(before)?.character_id,scopeId:scopeId ?? scope(saved)?.character_id,
        after:root.TAAbPlaytest.freezePresetSnapshot(saved)}):undefined;
    }
    drafts.delete(String(doc.id));notifyDrafts();
    if(quiet)return;
    selected=doc.id;feedback=notice;view='editor';
    if(ui().state.route==='prompts')ui().renderStage();
    ui().toast(t('预设已保存。'),{kind:'success'});
  }
  function create(name){
    return core.createDefaultChatPreset(name || t('新建预设')+' '+(lib().chatPresets.length+1));
  }
  const workKinds=[
    ['character','characters','characterIds','角色卡','打开角色卡'],
    ['book','worldBooks','worldBookIds','世界书','打开世界书'],
    ['persona','personas','personaIds','玩家人设','打开玩家人设'],
  ];
  function linkedPresetsFor(kind,id){
    const key=workKinds.find(row=>row[0]===kind)?.[2];
    return key?lib().chatPresets.filter(doc=>doc.meta.linkedWorks?.[key]?.some(value=>root.TAStore.sameId(value,id))):[];
  }
  function openPreset(presetId,options={}){
    reset();
    if(presetId!=null && !find(lib().chatPresets,presetId))return warn(Error('chatPreset.stale'));
    // Never put a conversation sample or a work selection in the URL or history.
    pending={identity:library,presetId,options};
    queued=null;
    try{ui().openAddress('prompts.html');}
    finally{pending=null;}
  }
  function mountWorkPresetControl(host,{kind,id}){
    const identity=owner(),docs=linkedPresetsFor(kind,id);
    const current=()=>{
      const work=find(kind==='character'?lib().characters:lib().worldBooks,id);
      if(!work || identity!==owner())throw Error('chatPreset.stale');
      return work;
    };
    const create=action('dedicated',docs.length?'+ 新配一套专属预设':'配专属预设',()=>{
      const work=current(),card=kind==='character'?work:null;
      const book=card?find(lib().worldBooks,card.embeddedBookId ?? card.source?.embeddedBookId):work;
      openPreset(null,{assistant:'architect',dedicated:true,cardId:card?.id,bookId:book?.id});
    });
    create.dataset.workPresetOpen='';
    if(!docs.length){host.append(create);return;}
    const group=el('details','cp-work-presets',el('summary','btn btn-small',t('chatPreset.dedicatedCount',{count:docs.length})));
    group.dataset.workPresets='';
    for(const doc of docs){
      const edit=action('open-dedicated','打开编辑',()=>{current();openPreset(doc.id);});
      edit.dataset.workPresetId=doc.id;
      edit.replaceChildren(raw('span',doc.name));
      group.append(edit);
    }
    group.append(create);
    host.append(group);
  }
  function editLinks(ctx){
    ctx.guard();
    const box=modal('管理关联作品','links',ctx.doc.name),choices=[];
    for(const [kind,bucket,key,title] of workKinds){
      const section=el('section','cp-source',el('strong',null,t(title)));
      const names=root.TAWorkRelations.duplicateNames(lib()[bucket]);
      for(const item of lib()[bucket]){
        const field=input('link-'+kind,item.id,'checkbox');
        field.checked=has(ctx.doc.meta.linkedWorks?.[key] ?? [],item.id);
        choices.push({field,key,bucket,id:item.id});
        section.append(el('label','check',field,raw('span',root.TAWorkPage.itemLabel(item,names))));
      }
      if(lib()[bucket].length)box.body.append(section);
    }
    const save=box.button('save-links','保存关联',async()=>{
      const next=structuredClone(ctx.doc),links={};
      for(const {field,key,bucket,id} of choices)if(field.checked){
        const work=find(lib()[bucket],id);
        if(!work)throw Error('chatPreset.stale');
        if((links[key] ??= []).length>=32)throw Error('每类最多关联 32 个作品。');
        links[key].push(work.id);
      }
      if(Object.keys(links).length)next.meta.linkedWorks=links;
      else delete next.meta.linkedWorks;
      if(!sameValue(next,ctx.doc))await ctx.commit(next,'管理关联作品');
      box.close();
    },true);
    box.body.append(el('div','cp-dialog-foot',save));
  }
  function linkedControl(ctx){
    const {doc}=ctx,manage=action('edit-links','管理关联作品',()=>editLinks(ctx));
    const live=[];
    for(const [kind,bucket,key,,title] of workKinds){
      for(const id of doc.meta.linkedWorks?.[key] ?? []){
        const work=find(lib()[bucket],id);
        if(work)live.push({kind,work,title});
      }
    }
    if(!live.length)return manage;
    const primary=live[0],byKind=kind=>live.find(item=>item.kind===kind)?.work;
    const group=el('details','cp-linked',el('summary',null,el('strong',null,t('关联作品')),
      raw('span',live.map(({work})=>work.name || work.id).join(' · '))));
    group.dataset.cpLinkedWorks='';
    const test=action('test-linked','去试聊检验',()=>{
      ctx.guard();
      return root.NIJANStudio.openPlaytest({kind:primary.kind,id:primary.work.id,bookId:byKind('book')?.id,
        personaId:byKind('persona')?.id,presetKind:'native',presetId:doc.id,scopeId:scope(doc)?.character_id});
    },true);
    if(!doc.prompt_order.length){test.disabled=true;test.title=t('请先添加作用域。');}
    group.append(row(test,manage));
    for(const {kind,work,title} of live){
      const line=row(raw('strong',work.name || work.id),action('open-'+kind,title,()=>
        root.TASearch.open({kind,id:work.id,field:'name',selectOnly:true})));
      if(kind!=='persona')line.append(action('refine-linked','去 AI 精修',()=>root.NIJANStudio.openPair(kind,work.id)));
      group.append(line);
    }
    return group;
  }
  function removePreset(ctx){
    ctx.guard();
    return root.TAIntegrityPanel.remove('chatPresets',ctx.doc,'',ctx.guard);
  }
  function removed(id){
    drafts.delete(String(id));notifyDrafts();
    if(same(recentPair?.presetId,id))recentPair=null;
    if(same(selected,id)){selected=feedback=queued=undefined;view='shelf';}
  }
  function fromFragment(fragment){
    reset();queued=fragment;view='editor';
    ui().openAddress('prompts.html?tab=native');
  }
  function newPreset(identity){
    const box=modal('新建预设','new'),name=input('name',create().name);
    box.body.append(label('预设名称',name),el('div','cp-dialog-foot',box.button('create','新建预设',async()=>{
      await save(create(name.value.trim()),null,'新建预设',identity);box.close();
    },true)));
    name.focus();name.select();
  }
  // Drawer sessions keep a document snapshot across navigation. Other tools
  // also require their originating pane to be mounted.
  function context(identity,doc,pane){
    function targetState(expected=doc){
      if(identity!==owner())return {status:'library-changed',reason:'chatPreset.stale'};
      if(!expected)return {status:'ok'};
      const live=find(lib().chatPresets,expected.id);
      if(!live || !sameValue(live,expected))return {status:'doc-changed',reason:'chatPreset.stale'};
      if(drafts.get(String(expected.id))?.dirty)return {status:'dirty-draft',reason:'请先保存或放弃编辑。'};
      return {status:'ok',live};
    }
    function current(expected=doc){
      if(pane && !pane.isConnected)throw Error('chatPreset.stale');
      const state=targetState(expected);
      if(state.reason)throw Error(state.reason);
      return state.live;
    }
    async function createCopy(next,reason){
      if(identity!==owner() || !doc || !same(next.id,doc.id))throw Error('chatPreset.stale');
      const copy=structuredClone(next),now=new Date().toISOString();
      copy.id=core.uid('chat');
      copy.name+=' · '+t('AI 提案副本');
      Object.assign(copy.meta,{derivedFrom:doc.id,createdAt:now,updatedAt:now});
      delete copy.meta.isTemplate;delete copy.meta.templateSummary;
      if(!core.valid(copy))throw Error('chatPreset.invalid');
      await save(copy,null,reason,identity);
    }
    function open(id,block){
      const target=document.querySelector('[data-prompts-pane="native"]');
      selected=id;view='editor';
      if(!target)ui().openAddress('prompts.html?tab=native');
      const host=target ?? document.querySelector('[data-prompts-pane="native"]');
      if(host){
        render(host,block);
        if(core.isId(block))listFocus(host,block);
      }
    }
    return {doc,identity,guard:current,open,targetState,createCopy,
      session:(source=doc)=>context(identity,source && structuredClone(source)),
      // The editor may have changed while a library-level wizard was open.
      currentEditor:()=>context(identity,view==='editor'?find(lib().chatPresets,selected):null),
      create(next,reason){current();return save(next,null,reason,identity);},
      commit(next,reason,scopeId){current();return save(next,doc,reason,identity,{scopeId});},
      convertTemplate(source){
        current(source);
        const next=structuredClone(source);
        delete next.meta.isTemplate;
        return save(next,source,'转为普通预设',identity);
      },
      locate(id){open(doc.id,id);},
      target(targetId,block){
        if(drafts.get(String(targetId))?.dirty)throw Error('请先保存或放弃编辑。');
        queued=block;open(targetId);
      }};
  }

  function moreTools(entries){
    const trigger=el('button','btn btn-small',t('更多工具 ▾'));
    trigger.type='button';trigger.dataset.cp='more-tools';
    const list=el('div','cp-more-menu qv-glass-panel');
    list.popover='auto';list.id='cp-tools';
    list.setAttribute('aria-label',t('更多工具 ▾'));list.setAttribute('role','group');
    trigger.popoverTargetElement=list;
    trigger.setAttribute('aria-controls',list.id);trigger.setAttribute('aria-expanded','false');
    for(const [key,title,summary,run] of entries){
      const button=action(key,title,()=>{list.hidePopover();return run();});
      button.replaceChildren(el('strong',null,t(title)),el('small',null,t(summary)));
      list.append(button);
    }
    list.addEventListener('beforetoggle',event=>{
      const opening=event.newState==='open';
      trigger.setAttribute('aria-expanded',String(opening));
      if(!opening){
        if(list.contains(document.activeElement))trigger.focus({preventScroll:true});
        return;
      }
      const rect=trigger.getBoundingClientRect();
      list.style.setProperty('--cp-anchor-x',innerWidth-rect.right+'px');
      list.style.setProperty('--cp-anchor-y',rect.bottom+8+'px');
    });
    list.addEventListener('toggle',event=>{
      if(event.newState==='open'){list.scrollTop=0;list.firstElementChild.focus({preventScroll:true});}
    });
    list.onkeydown=event=>{
      const item=event.target;
      if(event.key==='ArrowDown' || event.key==='ArrowUp'){
        event.preventDefault();
        (event.key==='ArrowDown'?item.nextElementSibling || list.firstElementChild:
          item.previousElementSibling || list.lastElementChild).focus();
      }
    };
    return el('div','cp-more',trigger,list);
  }
  async function pickFiles(identity){
    const files=await ui().pickFile('.json,application/json',true);
    if(files)return importFiles(Array.isArray(files)?files:[files],identity);
  }
  function mountDrop(pane,identity){
    pane.ondragover=event=>{
      if(!Array.from(event.dataTransfer.types).includes('Files'))return;
      event.preventDefault();
      event.dataTransfer.dropEffect='copy';
      pane.dataset.cpDrop=t('松开以预览导入的预设');
    };
    pane.ondragleave=event=>{
      if(!pane.contains(event.relatedTarget))delete pane.dataset.cpDrop;
    };
    pane.ondrop=event=>{
      delete pane.dataset.cpDrop;
      const files=Array.from(event.dataTransfer.files);
      if(!files.length)return;
      event.preventDefault();event.stopPropagation();
      importFiles(files,identity).catch(warn);
    };
  }
  async function importFiles(files,identity){
    const valid=[],standalone=[],skipped=[];
    for(const file of files){
      if(identity!==owner())throw Error('chatPreset.stale');
      let data;
      try{data=await readSource(file);}
      catch(error){skipped.push({file:file.name,reason:error.message});continue;}
      if(root.TAStScriptInspector.isStandaloneScript(data.json)){
        standalone.push({file:file.name,json:data.json});continue;
      }
      const result=core.classifyImport(data.json,{name:data.name});
      if(result.kind==='preset')valid.push(result);
      else skipped.push({file:file.name,reason:'chatPreset.invalid'});
    }
    if(!files.length || identity!==owner())return;
    if(files.length>1)return batchImport(identity,valid,standalone,skipped);
    if(standalone.length)return root.TAChatPresetTools.inspectScript(standalone[0].json);
    if(skipped.length)throw Error(skipped[0].reason);
    return importJson(valid[0],identity);
  }
  function batchImport(identity,valid,standalone,skipped){
    const box=modal('批量导入预设','batch-import');
    const stripped=valid.flatMap(item=>item.stripped),warnings=valid.flatMap(item=>item.warnings);
    box.body.append(info('chatPreset.batchSummary',{count:valid.length,scripts:standalone.length,skipped:skipped.length}));
    for(const {preset,scripts} of valid){
      const count=scripts.reduce((sum,item)=>sum+item.count,0);
      box.body.append(row(badge(t('待导入'),'ok'),raw('strong',preset.name+'.json'),
        scripts.length?badge(t('chatPreset.embeddedCount',{count}),'warn'):null));
    }
    if(valid.length)box.body.append(report(stripped,warnings));
    let clean=false;
    if(valid.some(item=>item.scripts.length))
      box.body.append(check('batch-clean','同时去除内嵌脚本（纯净提取原生规则）',false,on=>{clean=on;}));
    for(const {file,json} of standalone)
      box.body.append(row(badge(t('独立脚本'),'soft'),raw('strong',file),
        box.button('inspect-script','只读查看脚本',()=>root.TAChatPresetTools.inspectScript(json))));
    for(const {file,reason} of skipped)
      box.body.append(row(badge(t('已跳过'),'warn'),raw('strong',file),info(reason)));
    if(!valid.length)return;
    const submit=box.button('batch-confirm','确认导入',async()=>{
      if(identity!==owner())throw Error('chatPreset.stale');
      const docs=valid.map(({preset})=>clean?core.stripExtensionScripts(preset).preset:preset);
      const chatPresets=[...docs,...lib().chatPresets];
      if(new Set(chatPresets.map(doc=>String(doc.id))).size!==chatPresets.length)throw Error('chatPreset.stale');
      const chatPresetSnapshots=docs.map(doc=>history.createSnapshot(doc,t('批量导入预设')));
      await ui().commitLibrary({...lib(),chatPresets},[],false,null,{chatPresetSnapshots});
      box.close();
      if(identity!==owner())return;
      selected=docs[0].id;view='shelf';shelfQuery='';shelfFilter='all';
      feedback={stripped,warnings};
      if(ui().state.route==='prompts')ui().renderStage();
      ui().toast(t('chatPreset.importedCount',{count:docs.length}),{kind:'success'});
    },true);
    box.body.append(el('div','cp-dialog-foot',submit));
  }
  function importJson(result,identity){
    const {preset,stripped,warnings,scripts,active,regex}=result;
    const box=modal('导入 ST JSON','import',preset.name);
    box.body.append(raw('strong',preset.name),report(stripped,warnings),info('chatPreset.assets',{active,regex}));
    if(scripts.length)box.body.append(scriptSummary(scripts));
    const submit=async clean=>{
      const copy=clean?core.stripExtensionScripts(preset).preset:preset;
      await save(copy,null,'导入',identity,{notice:{stripped,warnings}});box.close();
    };
    box.body.append(el('div','cp-dialog-foot',
      scripts.length?box.button('import-clean','纯净提取原生规则',()=>submit(true)):null,
      box.button('import-confirm',scripts.length?'保留完整资产':'导入',()=>submit(false),true)));
  }
  function scriptSummary(scripts,explain=true){
    const list=el('section','cp-source stack',el('strong',null,t('内嵌脚本与控制台')));
    for(const item of scripts)list.append(row(raw('code',item.path),info('chatPreset.scriptSize',item)));
    if(explain)list.append(info('去脚本副本保留规则和正则。脚本控制台、按钮及依赖脚本的效果将不可用。'));
    return list;
  }
  function convert(identity){
    const box=modal('复制旧预设','convert'),rows=lib().promptPresets;
    const select=menu('legacy',rows.map(p=>[p.id,p.name])),summary=el('div','stack');
    const update=()=>{
      const source=find(rows,select.value);
      const {preset,changes}=core.convertLegacyPromptPreset(source);
      summary.replaceChildren(info('chatPreset.converted',{markers:changes.addedMarkers.length,
        params:Object.keys(changes.parameters).length,renamed:changes.renamed.length}),report(changes.stripped),
        el('div','cp-dialog-foot',box.button('convert-confirm','复制为原生预设',async()=>{
          if(!sameValue(source,find(lib().promptPresets,source.id)))throw Error('chatPreset.stale');
          await save(preset,null,'复制旧预设',identity);box.close();
        },true)));
    };
    select.onchange=update;
    if(rows.length){box.body.append(label('旧提示词块兼容',select),summary);update();}
    else box.body.append(info('还没有预设'));
  }
  function exportControls(doc,invalidate=()=>{}){
    const {privateCount,scripts,removed}=core.inspectExportPrivacy(doc);
    const panel=el('section','cp-source stack');
    let includePrivate=false,acknowledged=false,stripScripts=false;
    if(privateCount){
      const warning=check('ack-private','我知道酒馆不会继承“仅本地保留”设置',false,on=>{
        acknowledged=on;invalidate();
      });
      warning.hidden=true;
      const safe=el('div','stack',info('chatPreset.excluded',{count:privateCount}));
      if(removed.length)safe.append(info('疑似含私密副本或无法核实，安全导出会移除以下字段。'),
        raw('pre',removed.map(item=>item.path).join('\n')));
      panel.append(safe,check('include-private','个人完整备份（含仅本地保留的规则）',false,on=>{
        includePrivate=on;acknowledged=false;warning.querySelector('input').checked=false;
        warning.hidden=!on;safe.hidden=on;invalidate();
      }),warning);
    }
    if(scripts.length)panel.append(scriptSummary(scripts),check('strip-scripts','导出去脚本副本',false,on=>{
      stripScripts=on;invalidate();
    }));
    panel.hidden=!privateCount && !scripts.length;
    return {panel,options(){
      if(includePrivate && !acknowledged)throw Error('请先确认“仅本地保留”设置的变化。');
      return {includePrivate,stripScripts,excludeUnsafeExtensions:!includePrivate};
    }};
  }
  function downloadNative(filename,data){
    let downloadUrl;
    ui().downloadJson(filename,data,{onUrl:url=>{downloadUrl=url;}});
    ui().showExport(filename,'已请求下载标准 ST 预设 JSON。',undefined,{kind:'preset',downloadUrl});
  }
  function download(doc,verify=()=>{}){
    const identity=owner(),controls=exportControls(doc);
    const send=async()=>{
      await verify();
      if(identity!==owner())throw Error('chatPreset.stale');
      const data=core.exportNativePreset(doc,controls.options());
      downloadNative(ui().safeName(doc.name)+'.json',data);
    };
    if(controls.panel.hidden)return send();
    const box=modal('导出 ST JSON','export',doc.name);
    box.body.append(controls.panel,el('div','cp-dialog-foot',box.button('export-confirm','确认导出',async()=>{
      await send();box.close();
    },true)));
  }
  function protectedCopy(value,current){
    // Current privacy flags cover older snapshots and disk versions too.
    const ids=value.meta.noSendIdentifiers.slice();
    for(const id of current.meta.noSendIdentifiers)if(prompt(value,id) && !has(ids,id))ids.push(id);
    return {...value,meta:{...value.meta,noSendIdentifiers:ids}};
  }
  function versionItem(item,revision,ctx,box){
    const summary=el('summary',null,raw('span',new Date(item.time).toLocaleString()+' · '+item.reason+' · '+item.label),
      badge(t('chatPreset.bytes',{bytes:item.bytes}),'soft'));
    const content=el('div','stack'),details=el('details','cp-version',summary,content);
    details.dataset.cpSnapshot=String(item.id);
    let generation=0;
    details.ontoggle=async()=>{
      const ticket=++generation;
      if(!details.open){content.replaceChildren();return;}
      content.replaceChildren(info('正在读取快照…'));
      try{
        const {value}=await history.load(item,revision);
        if(box.signal.aborted || ticket!==generation || !details.open)return;
        ctx.guard();
        const data={...value.rawParams,prompts:value.prompts,prompt_order:value.prompt_order};
        const verify=async()=>{await history.checkRevision(revision);ctx.guard();};
        content.replaceChildren(structureSummary(value));
        const extensions=extensionSummary(null,data.extensions,false);
        if(extensions)content.append(extensions);
        content.append(rawPreview(data),el('div','cp-dialog-foot',
          box.button('snapshot-export','导出 ST JSON',()=>download(protectedCopy(value,ctx.doc),verify)),
          box.button('restore','恢复预设快照',async()=>{
            await verify();box.signal.throwIfAborted();
            await ctx.commit(value,'恢复预设快照');box.close();
          })));
      }catch(error){
        if(!box.signal.aborted && ticket===generation)content.replaceChildren(el('p','help',textError(error)));
      }
    };
    return details;
  }
  async function versions(ctx,undo=false){
    const {doc}=ctx;
    if(undo){
      const recent=await history.latest(doc.id);
      ctx.guard();
      if(!recent)throw Error('暂无预设快照');
      return ctx.commit(recent.value,'恢复预设快照');
    }
    const first=await history.page(doc.id);ctx.guard();
    const {revision}=first,box=modal('快照历史','history',doc.name),limit=input('limit',first.keep ?? '','number');
    limit.min=1;limit.step=1;
    box.body.append(row(label('保留快照数',limit),box.button('limit','保存上限',async()=>{
      ctx.guard();
      if(!Number.isSafeInteger(limit.valueAsNumber) || limit.valueAsNumber<1)throw Error('chatPreset.invalid');
      await history.setLimit(doc.id,limit.valueAsNumber,revision);
      if(!box.signal.aborted){box.close();await versions(ctx);}
    })),info('降低上限会移除较早的快照。'));
    let before;
    const more=box.button('more-history','加载更多',async()=>{
      const page=await history.page(doc.id,{before,revision});
      if(box.signal.aborted)return;
      ctx.guard();append(page);
    });
    function append(page){
      more.remove();
      for(const item of page.rows)box.body.append(versionItem(item,revision,ctx,box));
      before=page.next;
      if(before)box.body.append(more);
    }
    if(!first.rows.length)box.body.append(info('暂无预设快照'));
    append(first);
  }
  const coreParams=[
    ['temperature','温度','越高文笔越放飞，越低越稳重'],
    ['top_p','Top P','数值越小用词越保守聚焦'],
    ['openai_max_tokens','最大输出','控制 AI 每次最多写多长'],
    ['presence_penalty','存在惩罚','提高后少用重复句式与老词'],
  ];
  const extraParams=[
    ['top_k','Top K',''],['min_p','Min P',''],
    ['frequency_penalty','频率惩罚',''],['repetition_penalty','重复惩罚',''],
    ['openai_max_context','上下文长度',''],['seed','随机种子',''],
  ];
  const tonePresets=[
    {id:'faithful',label:'贴合设定',values:{temperature:0.65,top_p:0.85,presence_penalty:0}},
    {id:'prose',label:'细腻长文',values:{temperature:0.92,top_p:0.90,presence_penalty:0.15}},
    {id:'creative',label:'灵动创意',values:{temperature:1.08,top_p:0.95,presence_penalty:0.25}},
    {id:'clean',label:'清爽少重复',values:{frequency_penalty:0.25,presence_penalty:0.20}},
  ];
  const triggerChoices=[
    ['normal','正常回复'],['continue','续写'],['regenerate','重生成'],['impersonate','代写'],['quiet','静默'],
  ];
  let refreshParameters;
  root.addEventListener?.('quilvori-credential-status',()=>refreshParameters?.());
  function styleTag(doc){
    const temp=doc.rawParams?.temperature;
    if(typeof temp!=='number' || !Number.isFinite(temp))return {label:'默认配置',kind:'soft'};
    if(temp<0.78)return {label:'贴合设定',kind:'ok'};
    if(temp>1.02)return {label:'灵动创意',kind:'warn'};
    return {label:'细腻长文',kind:''};
  }
  function docStats(doc){
    const custom=doc.prompts.filter(p=>!stitch.isMarker(p) && !stitch.isSeparator(p));
    const depth=custom.filter(p=>p.injection_position===1).length;
    const priv=doc.meta.noSendIdentifiers.length;
    const locked=doc.meta.lockedIdentifiers.length;
    const temp=doc.rawParams?.temperature;
    const byId=new Map(custom.map(p=>[String(p.identifier),p])),seen=new Set();
    let excerpt='';
    for(const ref of scope(doc)?.order ?? []){
      const key=String(ref.identifier),p=byId.get(key);
      if(!p || seen.has(key))continue;
      seen.add(key);
      if((ref.enabled ?? p.enabled ?? true) && p.content?.trim() && !has(doc.meta.noSendIdentifiers,p.identifier)){
        excerpt=p.content.trim().slice(0,320);break;
      }
    }
    return {rules:custom.length,depth,priv,locked,temp:temp!=null?String(temp):'—',excerpt};
  }
  function parameters(doc,changed){
    const shell=el('section','paper cp-tone-shell');
    const details=el('details','cp-params',el('summary',null,el('span',null,t('采样与上下文')),el('small','cp-params-cue',t('展开或收起全部采样参数')+' ▾')));
    const coreGrid=group(),extraGrid=group();
    const extraWrap=el('details','cp-params-advanced',el('summary',null,t('更多酒馆高级参数')),extraGrid);
    extraWrap.open=mode==='pro';
    const hints=new Map(),inputs=new Map(),edited=new Set();
    const tonePills=el('div','cp-tone-pills'),toneRead=el('span','cp-tone-summary');
    const toneButtons=[];
    function syncTones(){
      const temp=doc.rawParams?.temperature ?? '—',max=doc.rawParams?.openai_max_tokens ?? '—';
      toneRead.textContent=t('chatPreset.toneSummary',{temp:String(temp),max:String(max)});
      for(const {btn,preset} of toneButtons){
        const active=Object.entries(preset.values).every(([k,v])=>doc.rawParams?.[k]===v);
        btn.setAttribute('aria-pressed',String(active));
      }
    }
    for(const preset of tonePresets){
      const btn=el('button','cp-tone-btn',t(preset.label));
      btn.type='button';btn.dataset.cpTone=preset.id;
      btn.onclick=()=>{
        for(const [k,v] of Object.entries(preset.values)){
          doc.rawParams[k]=v;edited.add(k);
          const ctrl=inputs.get(k);if(ctrl)ctrl.value=String(v);
        }
        refresh();syncTones();changed();
      };
      tonePills.append(btn);toneButtons.push({btn,preset});
    }
    function refresh(){
      const config=root.NIJANModel?.load() ?? {};
      const support=root.TAChatPresetAssembly.resolveSamplingSupport(doc,config.protocol,config.providerId,config);
      for(const [key,hint] of hints){
        const item=support.rows.find(row=>row.key===key);
        hint.dataset.samplingStatus=item?.status ?? '';
        const state=edited.has(key)?'待保存':item?'已保存':'可编辑';
        const wire=item?.wireValue!=null?' · '+item.wireField+' = '+item.wireValue:'';
        hint.textContent=item?t(item.reasonKey)+(wire || ' · '+support.protocol+' · '+key):key+' · '+t(state);
      }
    }
    refreshParameters=()=>{if(details.isConnected)refresh();else refreshParameters=null;};
    details.ontoggle=()=>{if(details.open)refresh();};
    function addParam(host,[key,title,desc]){
      const value=doc.rawParams[key],control=input(key,value ?? '','number');
      control.step='any';inputs.set(key,control);
      const hint=raw('small','','cp-param-hint');hints.set(key,hint);
      control.oninput=()=>{
        if(control.value==='')delete doc.rawParams[key];
        else doc.rawParams[key]=control.valueAsNumber;
        edited.add(key);refresh();syncTones();changed();
      };
      const card=el('div','cp-param-card',label(title,control));
      if(desc)card.append(el('span','cp-param-desc',t(desc)));
      card.append(hint);host.append(card);
    }
    for(const item of coreParams)addParam(coreGrid,item);
    for(const item of extraParams)addParam(extraGrid,item);
    const streamHint=raw('small','','cp-param-hint');hints.set('stream_openai',streamHint);
    extraWrap.append(el('div','cp-param-card',check('stream_openai','流式输出',doc.rawParams.stream_openai===true,on=>{
      doc.rawParams.stream_openai=on;edited.add('stream_openai');refresh();changed();
    }),streamHint));
    details.append(info('参数随预设保存。实际生效取决于酒馆使用的协议与模型。'),coreGrid,extraWrap);
    shell.append(el('div','cp-tone-bar',el('span','cp-tone-label',t('文风速调')),tonePills,toneRead),details);
    refresh();syncTones();
    return shell;
  }
  function posSummary(p,marker){
    if(marker)return t('酒馆自动填入');
    if(p.injection_position===1){
      const d=p.injection_depth ?? 4;
      return d===0?t('紧贴最新一句'):t('chatPreset.depthAgo',{depth:d});
    }
    return mode==='pro'?roleText(p.role):t('按顺序生效');
  }
  // Filtering and folds live on the draft, never in a native preset. Keep
  // the real order even when an explicit group spans non-adjacent rows.
  function sequenceList(draft,items,active,controls,changed,paint,host){
    const doc=draft.value,current=scope(doc),order=current?.order;
    if(!draft.filter || !same(draft.filter.scopeId,current?.character_id))
      draft.filter={scopeId:current?.character_id,query:'',enabled:false,folded:new Set(),matches:new Set()};
    const filter=draft.filter,config=controls?.scope;
    const list=el('div','cp-sequence'),search=input('block-search',filter.query,'search');
    search.placeholder=t('搜索规则名、标识或分组');search.setAttribute('aria-label',search.placeholder);
    const count=badge('','soft');count.setAttribute('role','status');
    const only=check('only-enabled','仅看已启用',filter.enabled,on=>{filter.enabled=on;refresh();});
    search.oninput=()=>{filter.query=search.value;filter.matches.clear();refresh();};
    const heads=[],lines=[],moves=[],groups=new Map();
    const rules=doc.prompts.filter(p=>!stitch.isMarker(p) && !stitch.isSeparator(p)).length;
    const section=(id,name,exclusive=false)=>({id,name,exclusive,total:0,on:0});
    for(const g of config?.groups ?? []){
      const heading=section('group:'+g.id,g.name,g.exclusive);
      for(const id of g.members)groups.set(String(id),heading);
    }
    const folds=()=>filter.query.trim()?filter.matches:filter.folded;
    function foldButton(text,close){
      const btn=el('button','cp-link',t(text));
      btn.type='button';btn.dataset.cp=close?'collapse-all':'expand-all';
      btn.onclick=()=>{
        folds().clear();
        if(close)for(const {heading} of heads)folds().add(heading.id);
        refresh();
      };
      return btn;
    }
    function addHeading(heading,divider){
      const chevron=raw('span','▾','cp-caret'),amount=el('small');
      const btn=el('button','cp-group-head',chevron,raw('strong',heading.name),
        heading.exclusive?badge(t('互斥'),'warn'):null,amount);
      btn.type='button';btn.dataset.cpGroup=heading.id;
      btn.onclick=()=>{
        if(!folds().delete(heading.id))folds().add(heading.id);
        refresh();
      };
      const line=el('div','cp-line cp-heading',btn);
      heads.push({heading,line,btn,amount,chevron,divider,members:[]});list.append(line);
      return line;
    }
    function addMoves(line,i,ref,locked){
      const pair=el('div','cp-move-group');
      for(const by of [-1,1]){
        const title=t(by<0?'上移':'下移'),btn=el('button','btn cp-move-btn',by<0?'↑':'↓');
        btn.type='button';btn.dataset.cp=by<0?'up':'down';
        btn.title=title;btn.setAttribute('aria-label',title);
        const blocked=locked || !order[i+by] || has(doc.meta.lockedIdentifiers,order[i+by].identifier);
        moves.push({btn,blocked});
        btn.onclick=()=>{
          if(btn.disabled)return;
          order.splice(i,1);order.splice(i+by,0,ref);draft.focus=ref.identifier;
          changed();paint();listFocus(host,draft.focus);
        };
        pair.append(btn);
      }
      line.append(pair);
    }
    let heading;
    const seen=new Set();
    for(const [i,item] of items.entries()){
      const {p,row:ref}=item;
      if(!p){
        const line=raw('span','? '+ref.identifier);
        if(config)heading=undefined;
        const entry={line,heading,match:[ref.identifier,heading?.name].join(' ').toLocaleLowerCase(),enabled:false};
        if(heading)heads.at(-1).members.push(entry);
        lines.push(entry);list.append(line);continue;
      }
      const id=p.identifier,key=String(id),marker=stitch.isMarker(p),divider=stitch.isSeparator(p);
      const locked=has(doc.meta.lockedIdentifiers,id),noSend=has(doc.meta.noSendIdentifiers,id);
      const duplicate=seen.has(key),enabled=!!ref && !duplicate && (ref.enabled ?? p.enabled ?? true);
      seen.add(key);
      const select=()=>{draft.focus=id;paint();listFocus(host,id);};
      if(!config && divider && ref){
        heading=section('line:'+i,p.name);
        const line=addHeading(heading,true),edit=el('button','cp-link',t('编辑'));
        edit.type='button';edit.dataset.cpBlock=key;edit.onclick=select;
        edit.setAttribute('aria-pressed',String(item===active));
        line.append(edit);addMoves(line,i,ref,locked);
        continue;
      }
      const next=ref?(config?groups.get(key):heading):undefined;
      if(next && next!==heading)addHeading(next,false);
      heading=next;
      const dotKind=marker || divider?'mute':noSend?'danger':locked?'warn':!enabled?'mute':'';
      const title=marker?(mode==='easy'?t('酒馆自动填入')+' · '+markerName(p):markerName(p)):(p.name || key);
      const titleRow=el('div','cp-select-row',raw('strong',title),marker?null:el('span','cp-dot'+(dotKind?' is-'+dotKind:'')));
      const metas=[divider?t('分隔条'):posSummary(p,marker)];
      if(mode==='pro' && p.injection_position===1)metas.push('@D'+(p.injection_depth ?? 4));
      if(!ref)metas.push(t('未编入'));
      else if(duplicate)metas.push(t('重复引用'));
      else if(!enabled)metas.push(t('已禁用'));
      if(locked)metas.push(t('已锁定'));
      if(noSend)metas.push(t('仅本地保留'));
      const btn=el('button','cp-select'+(!enabled && !marker?' is-off':''),titleRow,
        marker && mode==='easy'?null:raw('small',metas.filter(Boolean).join(' · '),'cp-select-meta'));
      btn.type='button';btn.dataset.cpBlock=key;btn.dataset.marker=String(marker);
      btn.setAttribute('aria-pressed',String(item===active));btn.onclick=select;
      const line=el('div','cp-line',btn);
      if(marker)line.dataset.markerLine='true';
      if(ref && !marker && !divider){
        const control=input('inline-enabled',id,'checkbox'),reason=duplicate?'重复引用':controls.toggleReason(id);
        control.dataset.cpToggle=key;control.checked=enabled;control.disabled=!!reason;
        const caption=t(reason || '启用')+' · '+title;
        control.setAttribute('aria-label',caption);
        const wrap=el('label','cp-inline',control);
        wrap.title=caption;line.prepend(wrap);
        if(reason && !locked && !duplicate)btn.append(el('small','cp-select-meta',t(reason)));
        control.onchange=()=>{
          try{
            doc.prompt_order=controls.toggle(id,control.checked).prompt_order;
            changed();paint();
            const follow=[...host.querySelectorAll('[data-cp-toggle]')].find(n=>same(n.dataset.cpToggle,id));
            (follow?.getClientRects().length?follow:host.querySelector('[data-cp-field=only-enabled]')).focus({preventScroll:true});
          }catch(error){control.checked=enabled;warn(error);}
        };
      }
      if(ref)addMoves(line,i,ref,locked);
      const entry={line,heading,enabled,match:[title,p.name,key,heading?.name].join(' ').toLocaleLowerCase()};
      if(heading){
        heads.at(-1).members.push(entry);
        if(!duplicate && !marker && !divider){heading.total++;if(enabled)heading.on++;}
      }
      lines.push(entry);list.append(line);
    }
    const empty=info('没有匹配的规则');list.append(empty);
    function refresh(){
      const query=filter.query.trim().toLocaleLowerCase(),folded=folds();
      let found=0;
      for(const entry of lines){
        entry.hit=(!filter.enabled || entry.enabled) && entry.match.includes(query);
        if(entry.hit)found++;
        entry.line.hidden=!entry.hit || !!entry.heading && folded.has(entry.heading.id);
      }
      for(const {line,btn,heading,divider,members,amount,chevron} of heads){
        line.hidden=!members.some(m=>m.hit) && !(divider && !filter.enabled && heading.name.toLocaleLowerCase().includes(query));
        const open=!folded.has(heading.id);
        btn.setAttribute('aria-expanded',String(open));chevron.textContent=open?'▾':'▸';
        amount.textContent=heading.on+' / '+heading.total;
      }
      const filtered=!!query || filter.enabled;
      const partial=filtered || heads.some(h=>folded.has(h.heading.id));
      for(const {btn,blocked} of moves)btn.disabled=partial || blocked;
      empty.hidden=!!found || heads.some(h=>!h.line.hidden);
      count.textContent=filtered?t('chatPreset.matchCount',{count:found}):
        t('chatPreset.ruleCount',{count:rules});
    }
    refresh();
    return el('div','cp-seq-col',
      el('div','cp-seq-head',el('strong',null,t('发送给 AI 的规则顺序')),count),search,
      row(only,heads.length?foldButton('全部展开',false):null,heads.length?foldButton('全部折叠',true):null),list);
  }
  function editor(host,draft,changed,ctx){
    const doc=draft.value,current=scope(doc),order=current?.order;
    const controls=current?metadata.controls(doc,current.character_id):null;
    const config=controls?.scope;
    const exclusiveGroup=id=>config?.groups.find(g=>g.exclusive && has(g.members,id));
    const definitions=new Map(doc.prompts.map(p=>[String(p.identifier),p]));
    const ordered=order?.map(row=>({row,p:definitions.get(String(row.identifier))})) ?? [];
    const included=new Set(ordered.map(item=>item.p));
    const form=el('div','stack cp-block-editor');
    const items=[...ordered,...doc.prompts.filter(p=>!included.has(p)).map(p=>({p}))];
    const active=items.find(r=>same(r.p?.identifier,draft.focus)) ??
      items.find(r=>r.p && !stitch.isMarker(r.p) && !stitch.isSeparator(r.p)) ?? items.find(r=>r.p);
    draft.focus=active?.p.identifier;
    const paint=()=>{
      const scroll=host.querySelector('.cp-sequence')?.scrollTop ?? 0;
      editor(host,draft,changed,ctx);
      host.querySelector('.cp-sequence').scrollTop=scroll;
    };
    const put=(p,ref)=>{
      if(!order)return;
      if(ref)order.splice(order.indexOf(ref),1);
      else{
        const occupied=exclusiveGroup(p.identifier)?.members.some(id=>!same(id,p.identifier) && controls.enabled(id));
        order.push({identifier:p.identifier,enabled:!occupied});
      }
      changed();paint();listFocus(host,p.identifier);
    };
    const add=action('add','添加提示块',()=>{
      const p={identifier:core.uid('prompt'),name:t('新提示块'),role:'system',content:'',marker:false,injection_position:0};
      doc.prompts.push(p);order?.push({identifier:p.identifier,enabled:true});draft.focus=p.identifier;draft.filter=null;
      changed();paint();host.querySelector('[data-cp-field=block-name]')?.focus();
    },true);
    const choices=menu('scope',doc.prompt_order.map(s=>[s.character_id,scopeLabel(s.character_id)]),doc.meta.activeScopeId);
    choices.onchange=()=>{
      doc.meta.activeScopeId=stitch.scopeOf(doc,choices.value).character_id;changed();paint();
      host.querySelector('[data-cp-field=scope]').focus();
    };
    const addScope=action('new-scope','添加作用域',()=>{
      const box=modal('添加作用域','scope'),id=input('character_id');
      box.body.append(label('角色 ID',id),el('div','cp-dialog-foot',box.button('scope-confirm','添加作用域',()=>{
        const value=id.value.trim();
        if(!value || doc.prompt_order.some(s=>same(s.character_id,value)))throw Error('chatPreset.collision');
        doc.prompt_order.push({character_id:value,order:structuredClone(order ?? [])});doc.meta.activeScopeId=value;
        box.close();changed();paint();
      },true)));
    });
    const scopeField=label('执行作用域',choices);
    scopeField.classList.add('cp-pro-only');addScope.classList.add('cp-pro-only');
    const easyScopePill=mode==='easy'?badge(scopeLabel(current?.character_id ?? '100001'),'soft',true):null;
    const configure=action('configure','分组与档位配置',()=>{
      const signal=root.TAChatPresetTools.configure(doc,next=>{
        if(!host.isConnected || draft.value!==doc)throw Error('chatPreset.stale');
        if(next===doc || sameValue(doc.rawParams,next.rawParams))return;
        doc.rawParams=next.rawParams;
        draft.filter=null;changed();paint();
      });
      // The original button may have been replaced, and the dialog's close
      // event may be deferred past removal. Restore focus after dismiss().
      signal.addEventListener('abort',()=>queueMicrotask(()=>host.querySelector('[data-cp=configure]')?.focus()),{once:true});
    });
    const status=controls?.status ?? metadata.read(doc).status;
    configure.disabled=!current || status==='unsupported' || status==='invalid';
    const recipes=action('open-recipes','+ 规则积木',()=>{ctx.guard();root.TAChatPresetRecipePanel.open(ctx);});
    const scopeBar=el('div','cp-scope-bar',row(easyScopePill,scopeField,addScope),row(configure,recipes,add));
    const modes=row();
    if(status==='unsupported')modes.append(info('分组配置来自其他版本，已按只读保留。'));
    if(status==='invalid')modes.append(info('分组配置格式有误，已保留原始数据并暂停快捷切换。'));
    if(config){
      const refs=[...config.toggleableIdentifiers,...config.groups.flatMap(g=>g.members),
        ...config.presets.flatMap(p=>[...p.enable,...p.disable])];
      if(refs.some(id=>!controls.resolve(id)))modes.append(info('chatPreset.dangling'));
      if(config.presets.length)modes.append(el('strong',null,t('快捷档位')));
      for(const preset of config.presets){
        const btn=raw('button',preset.name,'cp-tone-btn'),reason=controls.presetReason(preset.id);
        btn.type='button';btn.dataset.cpPreset=String(preset.id);
        if(reason){btn.disabled=true;btn.title=t(reason);}
        const matches=preset.enable.every(id=>controls.enabled(id)) &&
          preset.disable.every(id=>controls.resolve(id) && !controls.enabled(id)) &&
          config.groups.every(g=>!g.exclusive || !g.members.some(id=>has(preset.enable,id)) ||
            g.members.filter(id=>controls.enabled(id)).length===1);
        btn.setAttribute('aria-pressed',String(!reason && matches));
        btn.onclick=()=>{
          try{
            const next=controls.applyPreset(preset.id);
            if(sameValue(doc.prompt_order,next.prompt_order))return;
            doc.prompt_order=next.prompt_order;changed();paint();
            [...host.querySelectorAll('[data-cp-preset]')].find(b=>same(b.dataset.cpPreset,preset.id))?.focus();
          }catch(error){warn(error);}
        };
        modes.append(btn);
      }
    }
    modes.hidden=!modes.childElementCount;
    const sequence=()=>sequenceList(draft,items,active,controls,changed,paint,host);
    const layout=el('div','cp-editor',sequence(),form);
    const proHint=info('主序列按作用域排列。深度内的排序权重由 injection_order 决定。');
    proHint.classList.add('cp-pro-only');
    host.replaceChildren(scopeBar,modes,proHint,layout);
    if(!active)return;
    const {p,row:ref}=active,id=p.identifier,marker=stitch.isMarker(p),locked=has(doc.meta.lockedIdentifiers,id);
    // Authors can edit the native row independently of shortcut permissions.
    // Only an allowed exclusive activation may also change other rows.
    const canAuthorToggle=!!ref && !locked;
    const enabled=check('enabled','启用',!!ref && controls.enabled(id),on=>{
      if(!canAuthorToggle)return;
      try{
        if(on && !marker && !stitch.isSeparator(p) && exclusiveGroup(id) && has(config.toggleableIdentifiers,id))
          doc.prompt_order=controls.toggle(id,true).prompt_order;
        else ref.enabled=on;
        changed();paint();
        host.querySelector('[data-cp-field=enabled]').focus();
      }catch(error){enabled.querySelector('input').checked=!on;warn(error);}
    });
    enabled.querySelector('input').disabled=!canAuthorToggle;
    if(!canAuthorToggle)enabled.title=t(ref?'已锁定':'未编入');
    const tools=el('div','cp-block-toggles',enabled);
    for(const [key,title] of [['lockedIdentifiers','锁定提示块'],['noSendIdentifiers','仅本地保留（不发给 AI）']]){
      tools.append(check(key,title,has(doc.meta[key],id),on=>{
        doc.meta[key]=toggle(doc.meta[key],id,on);changed();paint();
        host.querySelector('[data-cp-field="'+key+'"]').focus();
      }));
    }
    if(!marker && order){
      const move=action('membership',ref?'移出当前序列':'加入当前序列',()=>put(p,ref));
      move.disabled=locked;tools.append(move);
    }
    const idTag=raw('small','ID · '+id,'cp-block-id cp-pro-only');
    form.append(tools,idTag);
    if(marker){
      form.append(el('div','cp-marker-info',raw('strong',markerName(p)),
        info('这里由 SillyTavern 自动填入角色卡、世界书或聊天记录，无需手写正文。'),
        info('系统占位块由酒馆填充，正文只读。')));
      return;
    }
    if(!stitch.isSeparator(p)){
      const local=has(doc.meta.noSendIdentifiers,id),assistant=root.TAChatPresetAIPanel;
      const explain=action('explain-block','✦ AI 白话讲这条',()=>assistant.open(ctx,'explain_block',{id,immediate:true}));
      const revise=action('revise-block','AI 改写 / 拆块',()=>assistant.open(ctx,'revise',{id}));
      const keep=action('save-recipe','存为我的积木',()=>{ctx.guard();root.TAChatPresetRecipePanel.saveBlock(ctx,id);});
      explain.disabled=local || !current;revise.disabled=explain.disabled || locked;keep.disabled=local;
      const strip=el('div','cp-block-actions',explain,revise,keep);
      if(local)strip.append(info('仅本地保留的规则不能发给 AI 或存为积木。'));
      form.append(strip);
    }
    const fields=el('fieldset','stack'),name=input('block-name',p.name ?? ''),content=input('content',p.content ?? '','textarea');
    const role=menu('role',[...new Set([p.role ?? 'system',...roles.keys()])].map(r=>[r,roleText(r)]),p.role);
    const position=menu('position',[[0,t('主序列')],[1,t('绝对深度')]],p.injection_position===1?1:0);
    content.rows=9;fields.disabled=locked;
    const refreshList=()=>{
      const scroll=layout.querySelector('.cp-sequence').scrollTop;
      layout.firstChild.replaceWith(sequence());layout.querySelector('.cp-sequence').scrollTop=scroll;
    };
    name.oninput=()=>{p.name=name.value;changed();refreshList();};
    content.oninput=()=>{
      const divider=stitch.isSeparator(p);
      p.content=content.value;changed();
      if(divider!==stitch.isSeparator(p))refreshList();
    };
    role.onchange=()=>{p.role=role.value;changed();};
    position.onchange=()=>{p.injection_position=Number(position.value);changed();paint();};
    fields.append(group(label('提示块名称',name),label('角色',role)),label('提示块正文',content));

    // Wheelchair 3-card scenario selector synced with injection_position & depth
    const curPos=p.injection_position===1?1:0,curDepth=p.injection_depth ?? 4;
    const posCards=el('div','cp-pos-cards');
    const scenarios=[
      {id:'order',title:'按顺序定调',desc:'按左侧顺序发给 AI，适合总规矩与文风',active:curPos===0,
        apply(){p.injection_position=0;}},
      {id:'mid',title:'聊天中段提醒',desc:'插在倒数第 4 句，防 AI 忘设定',active:curPos===1 && curDepth!==0,
        apply(){p.injection_position=1;if(!p.injection_depth)p.injection_depth=4;}},
      {id:'tail',title:'紧贴最新一句',desc:'最强贴身叮嘱，每轮回复前必看',active:curPos===1 && curDepth===0,
        apply(){p.injection_position=1;p.injection_depth=0;}},
    ];
    for(const item of scenarios){
      const card=el('button','cp-pos-card',el('strong',null,t(item.title)),el('span',null,t(item.desc)));
      card.type='button';card.dataset.cpScenario=item.id;card.setAttribute('aria-pressed',String(item.active));
      card.onclick=()=>{item.apply();changed();paint();};
      posCards.append(card);
    }
    const posField=label('注入位置',position);
    posField.classList.add('cp-pro-only');
    fields.append(el('div','stack',el('span','field-label',t('这条规则放在哪？')),posCards),posField);
    if(p.injection_position===1){
      const numbers=group();
      for(const [key,title,value] of [['injection_depth','注入深度',4],['injection_order','深度内排序权重',100]]){
        const number=input(key,p[key] ?? value,'number');number.step='1';
        if(key==='injection_depth')number.min='0';
        number.oninput=()=>{p[key]=number.valueAsNumber;changed();};
        const f=label(title,number);
        if(key==='injection_order')f.classList.add('cp-pro-only');
        numbers.append(f);
      }
      fields.append(numbers);
    }

    // Advanced options: clickable trigger pills + comma input + stitch source + delete
    const adv=el('details','cp-block-advanced',el('summary',null,t('高级酒馆选项（触发时机 · 同层排序 · 内部标识）')));
    adv.open=mode==='pro' || !!(p.injection_trigger?.length);
    const trigger=input('injection_trigger',(p.injection_trigger || []).join(', '));
    const triggerPills=el('div','cp-trigger-pills');
    const paintTriggerPills=()=>{
      const set=new Set(p.injection_trigger || []);
      for(const btn of triggerPills.children)btn.setAttribute('aria-pressed',String(set.has(btn.dataset.cpTrigger)));
    };
    for(const [code,caption] of triggerChoices){
      const pill=el('button','cp-trigger-pill',t(caption));
      pill.type='button';pill.dataset.cpTrigger=code;
      pill.onclick=()=>{
        const set=new Set(p.injection_trigger || []);
        if(set.has(code))set.delete(code);else set.add(code);
        p.injection_trigger=[...set];trigger.value=p.injection_trigger.join(', ');
        paintTriggerPills();changed();
      };
      triggerPills.append(pill);
    }
    paintTriggerPills();
    trigger.oninput=()=>{
      p.injection_trigger=trigger.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
      paintTriggerPills();changed();
    };
    adv.append(triggerPills,label('触发条件（逗号分隔）',trigger));
    if(p.quilvori_world_entry)adv.append(raw('pre',JSON.stringify(p.quilvori_world_entry,null,2)));
    if(p.quilvori_stitch_source?.name)adv.append(raw('small',t('来源')+' · '+p.quilvori_stitch_source.name));
    fields.append(adv);
    const remove=action('remove','删除提示块',()=>{
      const box=modal('删除提示块','remove',p.name || String(id));
      box.body.append(info('将从所有作用域移除这个提示块。'),raw('strong',p.name || id),
        el('div','cp-dialog-foot',box.button('remove-confirm','删除',()=>{
          doc.prompts=doc.prompts.filter(item=>item!==p);
          for(const s of doc.prompt_order)s.order=s.order.filter(item=>!same(item.identifier,id));
          doc.meta.noSendIdentifiers=toggle(doc.meta.noSendIdentifiers,id,false);
          box.close();changed();paint();
        })));
    });
    remove.classList.add('btn-danger');
    fields.append(el('div','cp-actions',remove));
    form.append(fields);
  }
  function listFocus(host,id){
    const btn=[...host.querySelectorAll('[data-cp-block]')].find(el=>same(el.dataset.cpBlock,id));
    btn?.focus({preventScroll:true});btn?.scrollIntoView({block:'nearest'});
  }
  function transferActions(identity,key,deliver,enabled=true){
    const load=action('import','导入 ST JSON',()=>pickFiles(identity));
    load.title=t('检查文件并另存到书架');
    const send=action(key,'导出 / 同步到酒馆',deliver);
    send.disabled=!enabled;
    return el('div','cp-transfer',load,send);
  }
  function bindingBadge(host,doc,editor){
    if(!root.TAAuthoringPresetPanel)return;
    host.dataset.authoringBadge='';
    host.refreshAuthoringBadge=()=>{
      host.querySelector('[data-base-link]')?.remove();
      const profiles=root.TAAuthoringPreset.bindingsForPreset(lib(),doc.id);
      if(!editor && !profiles.length)return;
      const strip=el('div','cp-base-link');
      strip.dataset.baseLink='';
      if(profiles.length)strip.append(badge(t('底层创作预设使用中'),'ok'));
      if(editor)strip.append(action('base-preset',profiles.length?'管理底层预设':'设为底层创作预设',()=>{
        guard(doc,editor.identity);
        if(!profiles.length && editor.draft.dirty)throw Error('请先保存或放弃编辑。');
        root.TAAuthoringPresetPanel.openSettings(profiles[0],profiles.length?undefined:doc.id);
      }));
      host.append(strip);
    };
    host.refreshAuthoringBadge();
  }
  function savedProposalBar(host,ctx){
    const assistant=root.TAChatPresetAIPanel,summary=assistant?.savedProposalSummary?.();
    if(!summary)return;
    const bar=el('aside','cp-proposal-banner',
      el('div','cp-saved-title',el('strong',null,t('待处理的 AI 预设提案')+' · '+t(summary.tool)),
        raw('span',summary.title),el('small',null,new Date(summary.savedAt).toLocaleString())),
      row(action('restore-saved-proposal','恢复预览并应用',()=>assistant.restoreSavedProposal(ctx),true),
        action('discard-saved-proposal','丢弃暂存提案',()=>assistant.discardSavedProposal())));
    bar.dataset.cpSavedProposal='';
    host.prepend(bar);
  }
  function renderShelf(pane,docs,activeDoc,identity){
    const tools=root.TAChatPresetTools,ctx=context(identity,null,pane);
    const latest=activeDoc ?? docs[0];
    const makeQuickCtx=doc=>context(identity,doc,pane);
    const deliver=doc=>{
      const target=makeQuickCtx(doc);
      target.guard();
      return tools.sync(target);
    };
    const bar=el('div','cp-hero-actions',
      action('open-templates','母版库',()=>root.TAChatPresetTemplates.open(ctx),true),
      action('open-recipes','规则积木超市',()=>root.TAChatPresetRecipePanel.open(ctx)),
      action('ai-hub','✦ AI 预设助手',()=>root.TAChatPresetAIPanel.open(ctx,'architect')),
      transferActions(identity,'shelf-deliver',()=>deliver(latest),!!latest),
      action('new','新建预设',()=>newPreset(identity)));
    function migration(){
      if(!lib().promptPresets.length)return;
      const legacy=action('legacy','查看旧提示词块',()=>ui().openAddress('prompts.html?tab=legacy'));
      legacy.dataset.promptsLegacyLink='';
      pane.append(el('aside','cp-migration',info('旧提示词块可复制到新预设，原文会保留。'),
        action('convert','一键升级为原生预设',()=>convert(identity)),legacy));
    }
    const hero=el('header','cp-hero',
      el('div','cp-hero-copy',
        el('div','cp-hero-kicker',raw('span','✦ '+t('对话预设工坊')),badge(t('酒馆兼容 · 自动剥离密钥'),'soft')),
        el('h2',null,t('管理 AI 怎么说话，拼装顺手的规则积木')),
        el('p',null,t('导入酒馆预设会自动剥离密钥与接口信息；随时一键同步回 SillyTavern。'))),
      bar);
    pane.className='cp-native stack';
    pane.dataset.cpView='shelf';
    pane.replaceChildren(hero);
    savedProposalBar(pane,ctx);
    if(feedback){pane.append(report(feedback.stripped,feedback.warnings));feedback=null;}
    if(!docs.length){
      const empty=el('section','paper cp-empty',el('h3',null,t('还没有原生对话预设')),
        info('从默认预设开始，或导入酒馆的对话补全 JSON。'));
      pane.append(empty);
      if(queued)pane.append(info('新建或导入一份目标预设后即可缝合。'));
      migration();
      return;
    }
    const openDoc=(doc,after)=>{
      selected=doc.id;view='editor';
      render(pane);
      if(after)after();
    };
    // Continue-editing banner
    const lStats=docStats(latest);
    const resumeBtn=el('button','btn btn-small btn-primary',t('进入编辑'));
    resumeBtn.type='button';resumeBtn.dataset.cpOpen=String(latest.id);
    resumeBtn.onclick=()=>openDoc(latest);
    const resumeStitch=action('shelf-stitch','跨预设借块',()=>{
      const ctx=makeQuickCtx(latest);ctx.guard();return tools.stitch(ctx);
    });
    const resumeMap=action('shelf-structure','发送透视',()=>{
      const ctx=makeQuickCtx(latest);ctx.guard();return tools.structure(ctx);
    });
    const resume=el('aside','cp-resume-banner',
      el('div','cp-resume-lead',
        el('span','cp-resume-emblem',raw('span','✦')),
        el('div','cp-resume-meta',
          el('span','cp-resume-kicker',el('span','cp-dot'),t('继续上次编辑')+' · '+scopeLabel(latest.meta.activeScopeId ?? '100001')),
          raw('strong',latest.name),
          raw('small',t('chatPreset.shelfMeta',lStats)))),
      el('div','cp-actions',resumeBtn,resumeStitch,resumeMap));
    pane.append(resume);

    // Search & divider
    const searchInput=el('input');
    searchInput.type='search';searchInput.dataset.cpShelfSearch='';searchInput.value=shelfQuery;
    searchInput.placeholder=t('搜索预设名称或规则内容…');searchInput.setAttribute('aria-label',t('搜索预设名称或规则内容…'));
    const countLabel=badge(t('chatPreset.shelfCount',{count:docs.length}),'soft');
    const filter=menu('shelf-filter',[['all',t('全部')],['work',t('工作预设')],['template',t('📌 我的母版')]],shelfFilter);
    filter.setAttribute('aria-label',t('筛选预设'));
    filter.onchange=()=>{shelfFilter=filter.value;paintCards();};
    const shelfBar=el('div','cp-shelf-bar',filter,countLabel,el('label','cp-shelf-search',raw('span','⌕'),searchInput));
    const divider=el('div','cp-divider',el('i'),raw('span','✦'),el('i'));
    const grid=el('div','cp-shelf-grid');
    pane.append(shelfBar,divider,grid);

    function paintCards(){
      const q=shelfQuery.trim().toLocaleLowerCase();
      const filtered=docs.filter(d=>{
        if(shelfFilter!=='all' && (shelfFilter==='template')!==(d.meta.isTemplate===true))return false;
        if(!q)return true;
        const hay=[d.name,d.meta.templateSummary,...d.prompts.filter(p=>!has(d.meta.noSendIdentifiers,p.identifier)).map(p=>p.name)].join(' ').toLocaleLowerCase();
        return hay.includes(q);
      });
      countLabel.textContent=t('chatPreset.shelfCount',{count:filtered.length});
      grid.replaceChildren();
      if(!filtered.length){
        grid.append(el('section','paper cp-empty',el('p','help',t('没有匹配的预设'))));
        return;
      }
      filtered.forEach((doc,index)=>{
        const stats=docStats(doc),tag=styleTag(doc),dirty=!!drafts.get(String(doc.id))?.dirty;
        const card=el('article','cp-shelf-card'+(same(doc.id,latest.id)?' is-active':''));
        card.dataset.cpCard=String(doc.id);card.dataset.cpTone=String(index%4);
        const topTags=el('div','cp-card-tags',badge(t(tag.label),tag.kind));
        if(doc.meta.isTemplate)topTags.append(badge(t('📌 我的母版'),'warn'));
        bindingBadge(topTags,doc);
        const rightTags=el('div','cp-actions');
        if(dirty)rightTags.append(badge(t('编辑中'),'warn'));
        if(stats.priv)rightTags.append(badge(t('chatPreset.privateCount',{count:stats.priv}),'danger'));
        else if(stats.locked)rightTags.append(badge(t('已保护'),'ok'));
        topTags.append(rightTags);
        const isActive=same(doc.id,latest.id);
        const openBtn=el('button','btn btn-small'+(isActive?' btn-primary':''),t('打开编辑'));
        openBtn.type='button';openBtn.dataset.cpOpen=String(doc.id);
        openBtn.onclick=()=>openDoc(doc);
        const stitchBtn=action('card-stitch','跨预设借块',()=>{
          const ctx=makeQuickCtx(doc);ctx.guard();return tools.stitch(ctx);
        });
        const expBtn=action('card-export','导出 / 同步',()=>deliver(doc));
        const remove=action('card-delete','删除',()=>removePreset(makeQuickCtx(doc)));
        remove.classList.add('cp-danger');
        card.append(...[topTags,raw('h3',doc.name),
          el('small','cp-card-stats',t('chatPreset.shelfMeta',stats)),
          doc.meta.isTemplate && doc.meta.templateSummary?raw('p',doc.meta.templateSummary,'cp-card-excerpt'):
            stats.excerpt?raw('p',stats.excerpt,'cp-card-excerpt'):null,
          el('div','cp-card-foot',openBtn,stitchBtn,expBtn,remove)].filter(Boolean));
        grid.append(card);
      });
    }
    searchInput.oninput=()=>{shelfQuery=searchInput.value;paintCards();};
    paintCards();
    migration();
  }
  // Search restores the address before the prompts view is mounted.
  function selectSearch(presetId,blockId){
    reset();
    queued=null;
    pending={identity:library,presetId,blockId};
  }
  function render(pane,locateId){
    reset();
    const identity=owner(),docs=lib().chatPresets;
    mountDrop(pane,identity);
    const jump=pending?.identity===identity?pending:null;
    pending=null;
    if(jump){
      selected=jump.presetId;
      locateId=jump.blockId ?? locateId;
      view=selected==null?'shelf':'editor';
    }
    const doc=find(docs,selected) ?? docs[0];
    selected=doc?.id;
    function openAssistant(current){
      const options=jump?.options;
      if(!options?.assistant)return;
      try{root.TAChatPresetAIPanel.open(context(identity,current,pane),options.assistant,options);}
      catch(error){warn(error);}
    }
    if(!doc || (view==='shelf' && !queued)){
      renderShelf(pane,docs,doc,identity);
      return openAssistant(null);
    }
    view='editor';
    const tools=root.TAChatPresetTools;
    pane.className='cp-native stack';
    pane.dataset.cpView='editor';
    pane.dataset.cpMode=mode;
    const key=String(doc.id);
    let draft=drafts.get(key);
    // A work deletion or restore changes only the links, even while the rule
    // editor is off-screen. Preserve unsaved text without resurrecting links.
    if(draft?.dirty && !sameValue(draft.base.meta.linkedWorks,doc.meta.linkedWorks)){
      const meta={...draft.base.meta};
      if(doc.meta.linkedWorks)meta.linkedWorks=doc.meta.linkedWorks;
      else delete meta.linkedWorks;
      if(sameValue({...draft.base,meta},doc)){
        draft.base=structuredClone(doc);
        if(meta.linkedWorks)draft.value.meta.linkedWorks=structuredClone(meta.linkedWorks);
        else delete draft.value.meta.linkedWorks;
      }
    }
    if(!draft || !sameValue(draft.base,doc)){
      if(draft?.dirty)warn(Error('chatPreset.stale'));
      draft={base:structuredClone(doc),value:structuredClone(doc),focus:draft?.focus};
      drafts.set(key,draft);notifyDrafts();
    }
    if(core.isId(locateId)){draft.focus=locateId;draft.filter=null;}
    const ctx=context(identity,draft.base,pane);

    const backBtn=action('back-shelf','返回预设书架',()=>{view='shelf';render(pane);});
    const libraryMenu=menu('library',docs.map(p=>[p.id,p.name+(drafts.get(String(p.id))?.dirty?' *':'')]),doc.id);
    libraryMenu.setAttribute('aria-label',t('切换预设'));
    libraryMenu.onchange=()=>{selected=libraryMenu.value;render(pane);};
    const name=input('name',draft.value.name);
    name.setAttribute('aria-label',t('预设名称'));

    const easyBtn=el('button','cp-mode-btn',t('轻松模式')),proBtn=el('button','cp-mode-btn',t('专业模式'));
    easyBtn.type=proBtn.type='button';easyBtn.dataset.cpMode='easy';proBtn.dataset.cpMode='pro';
    easyBtn.setAttribute('aria-pressed',String(mode==='easy'));proBtn.setAttribute('aria-pressed',String(mode==='pro'));
    easyBtn.onclick=()=>{if(mode!=='easy'){mode='easy';render(pane);}};
    proBtn.onclick=()=>{if(mode!=='pro'){mode='pro';render(pane);}};
    const modeToggle=el('div','cp-mode-toggle',easyBtn,proBtn);
    modeToggle.setAttribute('role','group');

    const status=el('span','cp-status');status.setAttribute('role','status');
    const discard=action('discard','放弃编辑',()=>{drafts.delete(key);notifyDrafts();render(pane);});
    const submit=action('save','保存预设',async()=>{
      if(!core.valid(draft.value) || pane.querySelector('input:invalid'))throw Error('chatPreset.invalid');
      await save(draft.value,draft.base,'保存预设',identity);
    },true);
    function update(){
      status.textContent=t(draft.dirty?'待保存':'已保存');
      status.dataset.dirty=String(!!draft.dirty);
      discard.disabled=submit.disabled=!draft.dirty;
    }
    function changed(){
      if(!draft.dirty){draft.dirty=true;notifyDrafts();}
      update();
    }
    name.oninput=()=>{draft.value.name=name.value;changed();};update();

    const invoke=fn=>()=>{ctx.guard();return fn(ctx);};
    const duplicate=async()=>{
      const next=structuredClone(doc),now=new Date().toISOString();
      next.id=core.uid('chat');next.name+=' · '+t('副本');
      Object.assign(next.meta,{derivedFrom:doc.id,createdAt:now,updatedAt:now});
      await save(next,null,'派生副本',identity);
    };
    const templates=root.TAChatPresetTemplates,assistant=root.TAChatPresetAIPanel;
    const focusBar=el('div','cp-focus-actions',
      action('ai-hub','✦ AI 预设助手',()=>assistant.open(ctx),true),
      action('structure','发送透视',invoke(tools.structure)),
      action('stitch','跨预设借块',invoke(tools.stitch)),
      transferActions(identity,'sync',invoke(tools.sync)));
    const more=moreTools([
      ['open-recipes','规则积木超市','挑选并组合写作规则',invoke(root.TAChatPresetRecipePanel.open)],
      ['open-templates','母版库','从现成的规则组合开始',invoke(templates.open)],
      doc.meta.isTemplate?['unmark-template','转为普通预设','保留所有规则，移除母版标记',invoke(templates.unmark)]:
        ['save-as-template','存为我的母版','复制整套规则，供下次使用',invoke(templates.saveAs)],
      ['export','导出 ST JSON','下载酒馆可读的文件',invoke(()=>download(doc,ctx.guard))],
      ['duplicate','派生副本','在副本上尝试修改',invoke(duplicate)],
      ['history','快照历史','比较或恢复以前的版本',invoke(versions)],
      ['undo','撤销上次更改','还原最近一次保存前的内容',invoke(()=>versions(ctx,true))],
      ['migrate','版本迁移','对照新旧版本保留个人修改',invoke(tools.migrate)],
      ['assets','扩展资产','查看配套正则和内嵌脚本',invoke(tools.assets)],
      ...(lib().promptPresets.length?[['convert','复制旧预设','把旧提示词块复制到新预设',()=>convert(identity)]]:[]),
      ['new','新建预设','从默认设置开始',()=>newPreset(identity)],
      ['delete-preset','删除这套预设','移入回收站，可撤销',invoke(removePreset)],
    ]);
    const switcher=el('label','cp-switch',el('span',null,t('切换预设')+' ▾'),libraryMenu);
    const headCard=el('section','paper cp-editor-head',
      el('div','cp-editor-top',
        el('div','cp-editor-id',backBtn,name,switcher),
        el('div','cp-save-cluster',modeToggle,status,submit,discard)),
      el('div','cp-toolbar-split',focusBar,linkedControl(ctx),more));
    bindingBadge(headCard,doc,{identity,draft});
    if(doc.meta.isTemplate){
      const summary=input('template-summary',draft.value.meta.templateSummary ?? '');
      summary.maxLength=400;summary.setAttribute('aria-label',t('母版简介'));summary.placeholder=t('母版简介');
      summary.oninput=()=>{
        draft.value.meta.templateSummary=summary.value;
        summary.setCustomValidity(core.safeLocalText(summary.value) && summary.value.length<=400?'':t('chatPreset.invalid'));
        changed();
      };
      headCard.append(el('div','cp-template-mode',badge(t('📌 母版编辑模式'),'warn'),summary,
        action('derive-template','以此派生工作预设',invoke(templates.derive))));
    }
    const pair=recentPair;
    if(pair && pair.identity===identity && same(pair.presetId,doc.id)){
      headCard.append(el('div','cp-compare-bar',badge(t(pair.reason),'ok'),
        action('preset-ab','去 A/B 试聊对比改前 vs 改后',()=>root.TAChatPresetAIPanel.compare(pair))));
    }

    const host=el('section','paper stack');
    pane.replaceChildren(headCard);
    savedProposalBar(pane,ctx);
    const extraction=tools.extractionResult(ctx);
    if(extraction)pane.append(extraction);
    if(feedback){pane.append(report(feedback.stripped,feedback.warnings));feedback=null;}
    pane.append(parameters(draft.value,changed),host);
    editor(host,draft,changed,ctx);
    if(queued && !draft.dirty){
      const source=queued;queued=null;
      tools.stitch(ctx,source);
    }else if(queued)pane.append(info('请先保存或放弃编辑。'));
    openAssistant(doc);
  }
  root.TAChatPresetPanel={render,selectSearch,unsaved,saveUnsaved,discardUnsaved,fromFragment,removed,linkedPresetsFor,mountWorkPresetControl,openPreset,helpers:{el,raw,row,group,label,input,menu,check,info,badge,action,panel,modal,pick,report,diff,
    t,ui,lib,owner,has,toggle,prompt,scope,find,download,downloadNative,protectedCopy,exportControls,sameValue,roleText,scopeLabel,docStats,markerName,triggerChoices,
    extensionSummary,scriptSummary,savedProposalBar,context}};
})(globalThis);
