/* Display-only room palettes. Resolving a theme never changes saved preferences. */
(function (root) {
  'use strict';
  const palettes = {
    collection: ['#171630','#111026','#222146','#2e2c5c','#f4f0ff','#cda8ff'],
    studio: ['#111c33','#0c1528','#1b2b4c','#263b66','#edf4ff','#87c0ff'],
    portrait: ['#251627','#1c101e','#352038','#462b4a','#fcf0f6','#f79ec0'],
    atlas: ['#102422','#0b1b1a','#193734','#234a46','#e8fbf4','#72e0bf'],
    manuscript: ['#241c14','#1b140e','#35291e','#463628','#faf1e4','#f0c378'],
    structure: ['#10212d','#0b1822','#193244','#23455c','#e9f6fc','#72d2ec'],
    reading: ['#24171a','#1b1013','#352227','#472e34','#faeff0','#f0ad98'],
    narrative: ['#211530','#180f24','#312047','#422c5e','#f5ecff','#db9ef0'],
    art: ['#23172b','#1a1020','#332240','#442e54','#f8eefb','#eb9fd8'],
    utility: ['#141d2e','#0f1624','#1f2d45','#2a3d5c','#edf4fc','#95c4f5'],
  };
  const presets = [
    { id: 'room-auto', label: '分区流彩', useRooms: true, swatches: ['#171630', '#193734', '#f79ec0', '#72e0bf'] },
    { id: 'noir-couture', label: '极夜黑曜', useRooms: false, vars: { bg: '#09090c', lacquer: '#050507', paper: '#131318', ink: '#f4f2fa', accent: '#c7b6ff' } },
    { id: 'starlight-amethyst', label: '星夜紫金', useRooms: false, vars: { bg: '#161530', lacquer: '#100f25', paper: '#222146', ink: '#f4f0ff', accent: '#cfaaff' } },
    { id: 'ivory-frost', label: '月白霜雪', useRooms: false, vars: { bg: '#f3eff9', lacquer: '#e8e1f4', paper: '#ffffff', ink: '#463278', accent: '#6d47c2' } },
    { id: 'jade-mist', label: '翡玉秘境', useRooms: false, vars: { bg: '#0f2321', lacquer: '#0a1918', paper: '#183633', ink: '#e8fbf4', accent: '#6ce0bc' } },
    { id: 'sakura-dusk', label: '绯樱暮霞', useRooms: false, vars: { bg: '#251526', lacquer: '#1b0f1c', paper: '#351f37', ink: '#fcf0f6', accent: '#f79ec0' } },
    { id: 'obsidian-amber', label: '曜石琥珀', useRooms: false, vars: { bg: '#221a13', lacquer: '#19130d', paper: '#33271c', ink: '#faf1e4', accent: '#f0c272' } },
    { id: 'porcelain-sky', label: '天青瓷白', useRooms: false, vars: { bg: '#eaf2fb', lacquer: '#dce8f6', paper: '#fbfdff', ink: '#224973', accent: '#286eb0' } },
    { id: 'abyss-sapphire', label: '苍穹海盐', useRooms: false, vars: { bg: '#101b32', lacquer: '#0b1426', paper: '#1a2a4b', ink: '#edf4ff', accent: '#82beff' } },
  ];
  const rooms = {
    home:'collection',studio:'studio',characters:'portrait',personas:'portrait',lore:'atlas',
    sections:'manuscript',prompts:'manuscript',graph:'structure',regex:'structure',quick:'structure',
    chat:'reading',memory:'reading',tutorial:'reading',groups:'narrative',script:'narrative',timeline:'narrative',
    assets:'art',resources:'art',themes:'art',check:'utility',backup:'utility',
  };
  const legacy = [
    {bg:'#1c1c1c',lacquer:'#141414',paper:'#2e2e2e',ink:'#e8e8e8',accent:'#d0d0d0'},
    {bg:'#191b19',lacquer:'#151714',paper:'#212420',ink:'#e7e7dd',accent:'#d6b680'},
    {bg:'#121319',lacquer:'#15161d',paper:'#1d1f29',ink:'#e9e9f0',accent:'#b9a6ec'},
  ];
  const color = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  function isStock(stored = {}) {
    return legacy.some(palette => Object.keys(palette).every(key => !stored[key] || color(stored[key]) === palette[key]));
  }
  function contrastInk(hex) {
    const rgb=hex.slice(1).match(/../g).map(part=>{const n=parseInt(part,16)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});
    const light=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    return (light+.05)/.05 >= 1.05/(light+.05) ? '#000000' : '#ffffff';
  }
  function matchPresetId(useRooms, colors) {
    if (useRooms) return 'room-auto';
    const matched = presets.find(preset => !preset.useRooms && preset.vars &&
      ['bg', 'paper', 'ink', 'accent'].every(key => colors[key] === preset.vars[key].toLowerCase()));
    return matched ? matched.id : 'custom';
  }
  function resolve(route, stored = {}, preference) {
    const room=Object.hasOwn(rooms,route)?rooms[route]:'collection', [bg,lacquer,paper,raised,ink,accent]=palettes[room];
    const useRooms=preference === true || preference !== false && isStock(stored);
    const colors=useRooms ? {bg,lacquer,paper,ink,accent} : {
      bg:color(stored.bg)||bg,lacquer:color(stored.lacquer)||lacquer,paper:color(stored.paper)||paper,
      ink:color(stored.ink)||ink,accent:color(stored.accent)||accent,
    };
    return { room, useRooms, presetId:matchPresetId(useRooms,colors), colors, raised:useRooms?raised:`color-mix(in srgb, ${colors.paper} 88%, ${colors.ink})`,
      onAccent:contrastInk(colors.accent),onSurface:contrastInk(colors.paper),
      railScheme:contrastInk(colors.lacquer)==='#000000'?'light':'dark',
      pageScheme:contrastInk(colors.bg)==='#000000'?'light':'dark',
      fontScale:Number(stored.fontScale)||1,radius:Number.isFinite(Number(stored.radius)) && stored.radius != null ? Math.max(0,Number(stored.radius)) : 14 };
  }
  const api={resolve,isStock,rooms,palettes,presets};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TARoomTheme=api;
})(typeof globalThis!=='undefined'?globalThis:window);
