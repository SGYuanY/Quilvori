/* Evidence addresses refer to the exact excerpts and draft fields in this request. */
(function(root){
  'use strict';
  const tr=k=>root.TAUI.t(k);
  const fields=['name','description','personality','scenario','first_mes','alternate_greetings','mes_example','system_prompt','post_history_instructions','creator_notes'];
  const prompt=[
    '【本次任务：草稿与参考源一致性核对（source-review）】',
    '核对 fields 中的角色草稿与 writingReferences 中明确选取的片段。',
    '【核对与边界要求】',
    '- facts 核对角色归属和设定；style 仅检查语气节奏，不把其中人物或事件当事实。',
    '- 遵守每个片段所属文件的用途与作者 note；只列有两处原文支持的差异。',
    '【输出 JSON 契约】',
    '只返回：{"findings":[{"source":0,"excerpt":0,"sourceQuote":"参考片段中连续原文","field":"description","draftQuote":"草稿该栏位中连续原文","note":"解释差异与修改建议"}]}',
    '没有差异时返回空 findings。',
  ].join('\n');
  function context(card,selections){
    const values={};
    for(const field of fields){
      if(typeof card[field]==='string')values[field]=card[field];
      else if(Array.isArray(card[field]))values[field]=card[field].filter(v=>typeof v==='string');
    }
    // Source review sends this context directly, without separate selections.
    const session=root.TAWritingSourceSession;
    return session.maskPins({fields:values,writingReferences:session.request(selections)},selections);
  }
  function validate(raw,input){
    if(!Array.isArray(raw.findings))throw Error('writing.badEvidence');
    const findings=[],seen=new Set();
    const {matchQuote}=root.NIJANAI;
    for(const item of raw.findings){
      const src=Number.isSafeInteger(item?.source) && input.writingReferences[item.source];
      const excerpt=src && Number.isSafeInteger(item.excerpt) && src.excerpts[item.excerpt];
      const field=fields.includes(item?.field) && input.fields[item.field];
      if(!excerpt || !field || ![item.sourceQuote,item.draftQuote,item.note].every(x=>typeof x==='string' && x.trim()))continue;
      const source=matchQuote(excerpt.text,item.sourceQuote);
      if(!source)continue;
      let draft;
      for(const value of Array.isArray(field)?field:[field]){
        draft=matchQuote(value,item.draftQuote);
        if(draft)break;
      }
      if(!draft)continue;
      // A reused finding must quote actual manuscript text, including its original punctuation.
      const sourceQuote=source.text,draftQuote=draft.text;
      const key=JSON.stringify([item.source,item.excerpt,item.field,sourceQuote,draftQuote]);
      if(seen.has(key))continue;
      seen.add(key);
      findings.push({source:item.source,excerpt:item.excerpt,field:item.field,sourceQuote,draftQuote,note:item.note});
    }
    if(raw.findings.length && !findings.length)throw Error('writing.badEvidence');
    return {findings,omitted:raw.findings.length-findings.length};
  }
  // A freshness marker covers the full supplied wording. Readback also rechecks both quotations.
  function stamp(input){
    const bytes=new TextEncoder().encode(JSON.stringify(input));
    return bytes.length+':'+root.TAPng.crc32(bytes);
  }
  function forPlan(plan){
    const card=plan.operations.find(op=>op.kind==='add' && op.path[0]==='characters')?.value;
    const report=plan.writingReport;
    if(!report || report.stale || !card)return {stale:true};
    const selections=report.writingSelections??plan.creationInput?.writingSelections;
    if(!root.TAWritingSourceSession.valid(selections) || !selections.length)return {stale:true};
    const input=context(card,selections);
    if(report.stamp!==stamp(input) || !Number.isSafeInteger(report.omitted) || report.omitted<0)return {stale:true};
    try{
      const clean=validate(report,input);
      if(!clean.omitted)return {stamp:report.stamp,findings:clean.findings,omitted:report.omitted,
        ...(report.writingSelections?{writingSelections:root.TAWritingSourceSession.snapshot(selections)}:{})};
    }catch{/* An older or invalid report must not block access to the manuscript. */}
    return {stale:true};
  }
  function afterRevision(previous,next){
    const report=forPlan(previous);
    if(report.stale)return report;
    const checked=report.writingSelections || previous.creationInput.writingSelections;
    const received=next.creationInput?.writingSelections || [];
    if(!root.TAStore.sameValue(root.TAWritingSourceSession.request(checked),root.TAWritingSourceSession.request(received)))return {stale:true};
    // These excerpts now belong to the revision itself; a second copy is unnecessary.
    const {writingSelections:_sources,...result}=report;
    return forPlan({...next,writingReport:result});
  }
  function mount(host,plan,busy,check,revise,retry){
    const selections=plan.creationInput?.writingSelections;
    const card=plan.operations.find(op=>op.kind==='add' && op.path[0]==='characters')?.value;
    const node=(tag,content,authored=false)=>{
      const el=document.createElement(tag);if(content!=null)el.textContent=content;if(authored)el.dataset.noTranslate='';return el;
    };
    const session=root.TAWritingSourceSession,core=root.TAWritingReferences;
    function evidence(sources,key,attribute){
      const details=node('details');details.className='writing-evidence';details.dataset[attribute]='';
      const pinned=sources.some(core.isPin);
      const sent=pinned?session.request(sources):null;
      details.append(node('summary',tr(pinned?'直插原文与锚点':key)));
      for(const [i,source] of sources.filter(row=>row.parts.length).entries()){
        details.append(node('strong',source.name,true),node('small',tr('writing.'+source.use)));
        if(source.note)details.append(node('p',source.note,true));
        if(core.isPin(source)){
          const body=core.pinText(source);
          details.append(node('small',tr('仅向主模型发送摘要与占位符。')),node('blockquote',sent[i].excerpts[0].text,true),
            node('strong',tr(source.patchedText===undefined?'换名后原文':'已确认的直插定稿')),node('blockquote',body,true));
          continue;
        }
        for(const p of source.parts)details.append(node('small',(p.subject?tr('writing.'+p.subject)+' · ':'')+p.label,true),node('blockquote',p.text,true));
      }
      return details;
    }
    if(selections?.length){
      const warnings=session.pinWarnings(plan,selections);
      if(warnings.length){
        const banner=node('details'),work=plan.operations.find(op=>op.kind==='add').value;
        banner.dataset.writingResidue='';banner.className='writing-evidence';
        banner.setAttribute('role','status');
        banner.append(node('summary',tr('直插后仍有旧名')+' · '+warnings.length+(warnings.length===100?'+':'')));
        for(const hit of warnings){
          const row=hit.entryId==null?work:root.TAStore.byId(work.entries,hit.entryId);
          const value=hit.index==null?row[hit.field]:row[hit.field][hit.index];
          const sample=node('blockquote','',true);
          sample.append(value.slice(Math.max(0,hit.start-30),hit.start),node('mark',hit.from,true),value.slice(hit.end,hit.end+30));
          const labels=hit.entryId==null?root.NIJANAI.CARD_FIELDS:root.NIJANAI.ENTRY_FIELDS;
          banner.append(node('small',hit.name+' · '+tr(labels[hit.field])+' · '+(hit.start+1),true),sample);
        }
        host.append(banner);
      }
      host.append(evidence(selections,'writing.sentSources','writingDraftSources'));
    }
    if(!card || plan.operations.some(op=>op.applied))return;
    const button=node('button',tr('writing.review'));button.type='button';button.className='btn btn-small';
    button.dataset.writingReview='';button.disabled=busy;button.onclick=()=>check(plan);host.append(button);
    if(!plan.writingReport)return;
    const report=forPlan(plan);
    if(report.stale){host.append(node('p',tr('writing.reviewOutdated')));return;}
    const result=node('section');result.dataset.writingReport='';result.className='writing-evidence';
    const checkedSources=report.writingSelections || selections;
    if(report.writingSelections)result.append(evidence(checkedSources,'writing.checkedSources','writingReportSources'));
    if(plan.writingReportUnsaved){
      result.append(node('p',tr('writing.reviewNotSaved')));
      const save=node('button',tr('writing.saveReview'));save.type='button';save.className='btn btn-small';
      save.disabled=busy;save.dataset.writingRetryReview='';save.onclick=()=>{save.disabled=true;void retry(plan);};result.append(save);
    }
    if(report.omitted)result.append(node('p',root.TAUI.t('writing.omitted',{count:report.omitted})));
    if(!report.findings.length)result.append(node('p',tr('writing.noDifferences')));
    for(const item of report.findings){
      const source=checkedSources[item.source],part=source?.parts[item.excerpt];
      if(!part)continue;
      const article=node('article');article.className='paper writing-finding';
      article.append(node('strong',source.name+' · '+part.label,true),node('blockquote',item.sourceQuote,true),
        node('strong',tr(root.NIJANAI.CARD_FIELDS[item.field])),node('blockquote',item.draftQuote,true),node('p',item.note,true));
      const use=node('button',tr('writing.useFinding'));use.type='button';use.className='btn btn-small';use.disabled=busy;
      use.dataset.writingUseFinding='';use.onclick=()=>revise(item);article.append(use);result.append(article);
    }
    host.append(result);
  }
  root.TAWritingSourceReview={context,validate,stamp,forPlan,afterRevision,prompt,mount};
})(globalThis);
