// Native regex assets are data. Only the workshop's disposable Worker may
// evaluate a pattern. Opaque helper/console fields never leave the inventory.
namespace TAChatPresetAssets {
  type Document=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Fields=Record<string,unknown>;
  type Script=Fields & {stId?:Id;scriptName:string;findRegex:string;replaceString:string;
    placement:number[];disabled:boolean;stExtras?:Fields};
  type Saved=Script & {id:Id};
  type Asset={key:string;path:string;index:number;bytes:number;name?:string;script?:Script;error?:string};
  type Selection={key:string;action:'skip'|'new'|'overwrite';target?:Id};
  type Edit={before?:Saved;after:Saved};
  const app=globalThis as typeof globalThis & {
    TAFormats:{regexFromImport(value:unknown):Script[]};
    TAStore:{sameValue(a:unknown,b:unknown):boolean};
  };
  const {sameId,isId}=TAChatPresets;
  const object=(v:unknown):v is Fields=>!!v && typeof v==='object' && !Array.isArray(v);
  const integer=(v:unknown)=>Number.isSafeInteger(v) ||
    typeof v==='string' && /^-?\d+$/.test(v) && Number.isSafeInteger(Number(v));
  // The generic importer filters nonnumeric placements. Reject malformed
  // rows before extraction or referring to one by its address in a pack.
  export function validRegex(value:unknown):value is Fields{
    if(!object(value) || typeof value.findRegex!=='string' || !value.findRegex.trim())return false;
    const placement=value.placement;
    return (placement==null || (Array.isArray(placement)?placement.every(integer):integer(placement))) &&
      ['minDepth','maxDepth','substituteRegex'].every(key=>value[key]==null || value[key]==='' || integer(value[key])) &&
      ['scriptName','name','replaceString'].every(key=>value[key]==null || typeof value[key]==='string') &&
      ['disabled','markdownOnly','promptOnly','runOnEdit'].every(key=>value[key]==null || typeof value[key]==='boolean') &&
      (value.id==null || isId(value.id)) && (value.trimStrings==null ||
        Array.isArray(value.trimStrings) && value.trimStrings.every(s=>typeof s==='string'));
  }
  // </st-pack> No workshop conversion, history or extraction in the companion.
  function check(ok:unknown,key='chatPreset.stale'):asserts ok{
    if(!ok)throw Error(key);
  }
  function owners(raw:Fields){
    const list=[{path:'regex_scripts',owner:raw}];
    if(object(raw.extensions))list.unshift({path:'extensions.regex_scripts',owner:raw.extensions});
    return list;
  }
  function inspect(path:string,value:unknown,index:number):Asset{
    const item:Asset={path,index,key:path+':'+index,bytes:TAChatPresetHistory.jsonBytes(value)};
    if(index<0)return {...item,error:'chatPreset.badRegexList'};
    if(!object(value))return {...item,error:'chatPreset.badRegex'};
    const name=value.scriptName || value.name;
    if(typeof name==='string')item.name=name;
    if(typeof value.findRegex!=='string' || !value.findRegex.trim())return {...item,error:'chatPreset.noPattern'};
    try{
      check(validRegex(value));
      const [script]=app.TAFormats.regexFromImport([value]);
      check(script && script.placement.every(Number.isSafeInteger) && Number.isFinite(script.substituteRegex));
      return {...item,script:structuredClone(script)};
    }catch{return {...item,error:'chatPreset.badRegex'};}
  }
  function regexAssets(raw:Fields){
    const items:Asset[]=[];
    for(const {path,owner} of owners(raw)){
      if(!Object.hasOwn(owner,'regex_scripts'))continue;
      const list=owner.regex_scripts;
      if(!Array.isArray(list))items.push(inspect(path,list,-1));
      else list.forEach((value,i)=>items.push(inspect(path,value,i)));
    }
    return items;
  }
  export function inventory(raw:Fields){
    return {items:regexAssets(raw),scripts:TAChatPresets.scriptAssets(raw)};
  }
  export function duplicates(script:Script,existing:Saved[]){
    return existing.filter(row=>isId(script.stId) && sameId(script.stId,row.stId) ||
      row.findRegex===script.findRegex && row.replaceString===script.replaceString);
  }
  // Resolve selections against the document again. The UI passes only source
  // addresses and explicit decisions, never a replacement script body.
  export function planExtraction(doc:Document,existing:Saved[],choices:Selection[],remove=false){
    check(TAChatPresets.valid(doc),'chatPreset.invalid');
    const items=new Map(regexAssets(doc.rawParams).map(item=>[item.key,item]));
    const edits:Edit[]=[],taken=new Set<string>(),accepted=new Set<string>();
    for(const {key,action,target} of choices){
      if(action==='skip')continue;
      const script=items.get(key)?.script;
      check(script && !accepted.has(key),'chatPreset.badRegex');
      accepted.add(key);
      const before=action==='overwrite'?duplicates(script,existing).find(row=>sameId(row.id,target)):undefined;
      check(action==='new' || before);
      const id=before?.id ?? TAChatPresets.uid('rx');
      check(!taken.has(String(id)),'chatPreset.repeatTarget');
      check(before || !existing.some(row=>sameId(row.id,id)));
      taken.add(String(id));
      const after={...before,...script,id,stExtras:{...before?.stExtras,...script.stExtras}};
      edits.push({before,after});
    }
    check(edits.length,'chatPreset.noExtraction');
    const preset=remove?structuredClone(doc):doc;
    if(remove){
      for(const {path,owner} of owners(preset.rawParams)){
        if(Array.isArray(owner.regex_scripts))
          owner.regex_scripts=owner.regex_scripts.filter((_,i)=>!accepted.has(path+':'+i));
      }
      preset.meta.updatedAt=new Date().toISOString();
    }
    const replacements=new Map(edits.map(edit=>[String(edit.after.id),edit.after]));
    const regexScripts=existing.map(row=>replacements.get(String(row.id)) ?? row);
    for(const edit of edits)if(!edit.before)regexScripts.push(edit.after);
    // Detached pre/post images catch in-place edits as well as replacements.
    const receipt=structuredClone({edits,expected:preset,previous:remove?doc:null});
    return {preset,regexScripts,receipt};
  }
  export function undoExtraction(doc:Document,existing:Saved[],receipt:ReturnType<typeof planExtraction>['receipt']){
    const {edits,expected,previous}=receipt;
    check(app.TAStore.sameValue(doc,expected));
    const changed=new Map(edits.map(edit=>[String(edit.after.id),edit]));
    const regexScripts:Saved[]=[];
    for(const row of existing){
      const key=String(row.id),edit=changed.get(key);
      if(!edit){regexScripts.push(row);continue;}
      check(app.TAStore.sameValue(row,edit.after));
      changed.delete(key);
      if(edit.before)regexScripts.push(structuredClone(edit.before));
    }
    check(!changed.size);
    return {regexScripts,preset:previous?structuredClone(previous):doc};
  }
}
