/* Transient per-panel profile choice. Values are opaque IDs, never configurations. */
(function(root){
  'use strict';
  const tr=key=>root.TAI18n?.t?.(key) ?? root.TAUI?.t?.(key) ?? key;
  function refresh(field,profileId,disabled) {
    const select=field.querySelector('[data-profile-id]');
    if (!select) return;
    const chosen=profileId ?? select.value, rows=root.NIJANModel.listProfiles();
    const menu=JSON.stringify([chosen,rows,tr('跟随全局配置')]);
    if (field.menu!==menu) {
      field.menu=menu;
      select.replaceChildren();
      const add=(id,name,unavailable=false)=>{
        const option=document.createElement('option');
        option.value=id;
        option.textContent=name;
        option.disabled=unavailable;
        option.dataset.noTranslate='';
        select.append(option);
      };
      add('',tr('跟随全局配置'));
      for (const row of rows) add(row.id,[row.name,row.model,!row.ready && tr('未就绪')].filter(Boolean).join(' · '),!row.ready);
      // If a profile disappears, keep the error visible. Falling back could
      // send the author's work to a different recipient without consent.
      if (chosen && !rows.some(row=>row.id===chosen)) add(chosen,tr('模型配置已失效'),true);
      select.value=chosen;
    }
    if (disabled!==undefined) select.disabled=!!disabled;
  }
  function create({profileId='',onChange,label='本次模型',disabled=false}={}) {
    const field=document.createElement('label'),caption=document.createElement('span'),select=document.createElement('select');
    field.className='field';
    field.dataset.profilePicker='';
    caption.className='field-label';
    caption.textContent=tr(label);
    select.dataset.profileId='';
    select.dataset.noTranslate='';
    field.append(caption,select);
    refresh(field,profileId,disabled);
    select.onchange=()=>onChange?.(select.value);
    select.onfocus=select.onpointerdown=()=>refresh(field);
    return field;
  }
  root.TAProfilePicker={create,refresh};
})(globalThis);
