// Source rectangles use image pixels. Output dimensions are integer PNG pixels.
(() => {
  type Aspect = '2:3' | '3:4' | '1:1' | 'free';
  type Tier = 'original' | 'standard' | 'compact';
  interface Crop {
    naturalWidth: number; naturalHeight: number; aspect?: Aspect;
    zoom?: number; offsetX?: number; offsetY?: number; maxSide?: number;
  }
  const ratios = {'2:3':2/3, '3:4':3/4, '1:1':1};
  const byteLimits = {original:Infinity, standard:1_000_000, compact:500_000};
  const sides = [1600, 1360, 1152, 960, 800, 672, 560, 448, 352, 256];
  function clamp(value: number | undefined, min: number, max: number, fallback: number) {
    return typeof value === 'number' && !Number.isNaN(value) ? Math.min(max,Math.max(min,value)) : fallback;
  }
  function computeCropRect(input: Crop) {
    const w = Math.floor(clamp(input.naturalWidth,1,0xffffffff,1));
    const h = Math.floor(clamp(input.naturalHeight,1,0xffffffff,1));
    const aspect = input.aspect ?? '2:3';
    const ratio = aspect !== 'free' && Object.hasOwn(ratios,aspect) ? ratios[aspect] : w/h;
    const zoom = clamp(input.zoom,1,4,1);
    const sw = Math.min(w,h*ratio)/zoom, sh = Math.min(h,w/ratio)/zoom;
    const sx = (w-sw)*((clamp(input.offsetX,-1,1,0)+1)/2);
    const sy = (h-sh)*((clamp(input.offsetY,-1,1,0)+1)/2);
    const scale = Math.min(1,clamp(input.maxSide,1,1600,1600)/Math.max(sw,sh));
    return {sx,sy,sw:Math.min(sw,w-sx),sh:Math.min(sh,h-sy),
      width:Math.max(1,Math.round(sw*scale)),height:Math.max(1,Math.round(sh*scale))};
  }
  function planOutputs(input: Crop, tier: Tier = 'standard') {
    const limit = byteLimits[tier];
    const sizes: {width:number; height:number}[] = [];
    for (const side of sides) {
      const {width,height} = computeCropRect({...input,maxSide:Math.min(input.maxSide ?? 1600,side)});
      const last = sizes.at(-1);
      if (width !== last?.width || height !== last.height) sizes.push({width,height});
      if (tier === 'original') break;
    }
    return {sizes,limit};
  }
  Object.assign(globalThis,{TAPortraitStudio:{computeCropRect,planOutputs}});
})();
