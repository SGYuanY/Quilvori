import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import navigation from '../electron/navigation.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('surface-craft.css is synced after work-page.css and image-studio.css across all 21 app pages', () => {
  const sharedLink = '<link rel="stylesheet" href="css/surface-craft.css" data-shared>';
  assert.equal(navigation.appPages.length, 21);
  for (const page of navigation.appPages) {
    const html = read(page);
    const workIdx = html.indexOf('href="css/work-page.css"');
    const imageIdx = html.indexOf('href="css/image-studio.css"');
    const craftIdx = html.indexOf(sharedLink);
    assert.ok(workIdx > 0, `${page} loads work-page.css`);
    assert.ok(imageIdx > workIdx, `${page} loads image-studio.css after work-page.css`);
    assert.ok(craftIdx > imageIdx, `${page} loads surface-craft.css after image-studio.css`);
  }
});

test('surface-craft.css delivers 5-layer optical craft, honors imported themes and preserves test invariants', () => {
  const css = read('css/surface-craft.css');
  // 1. Dark + Light material tokens, scoped away from imported SillyTavern themes
  assert.match(css, /body\.room-theme:not\(\.st-imported-theme\)/);
  assert.match(css, /body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)/);
  // 2. Layer L0 archival desk backplate (base64 micro-grain + celestial arcs + ledger grid)
  const grainMatch = css.match(/--sc-grain-url:\s*url\("data:image\/svg\+xml;base64,([^"]+)"\)/);
  assert.ok(grainMatch && Buffer.from(grainMatch[1], 'base64').toString('utf8').includes('feTurbulence'));
  assert.match(css, /--sc-grid-line/);
  assert.match(css, /--sc-arc-gold/);
  // 3. Layer L1 Ex-Libris backplate cards + neutralization of ubiquitous spinning conic rainbow borders
  assert.match(css, /repeating-linear-gradient\(45deg,\s*var\(--sc-lattice-a\)/);
  assert.match(css, /animation:\s*none;/);
  assert.match(css, /body\.room-theme\s+\[data-ab-panel\]::after\s*\{\s*display:\s*none\s*!important;/);
  // 4. Layer L1.5 sculpted bottom action decks & aux docks
  assert.match(css, /\.ai-create\s*>\s*\.row:has\(#ai-create\)/);
  assert.match(css, /:is\(#char-aux-dock,\s*#lore-aux-dock\)/);
  assert.match(css, /\.ws-settings-footer/);
  // 5. Layer L2 carved input wells, base64 select chevron preservation, native dialogs & severity check stripes
  assert.match(css, /--sc-shadow-well/);
  const chevMatch = css.match(/--sc-chev-url:\s*url\("data:image\/svg\+xml;base64,([^"]+)"\)/);
  assert.ok(chevMatch && Buffer.from(chevMatch[1], 'base64').toString('utf8').includes('M6 9l6 6 6-6'));
  assert.match(css, /select:not\(\[multiple\]\):not\(\[size\]\)[^}]*var\(--sc-chev-url\)/);
  assert.match(css, /dialog:is\([\s\S]*?\.authoring-presets[\s\S]*?\.world-blueprint[\s\S]*?\.vision-tool/);
  assert.match(css, /\.finding:has\(\.sev\.error\)/);
  assert.match(css, /\.finding:has\(\.sev\.warn\)/);
  assert.match(css, /\.finding:has\(\.sev\.info\)/);
  // 6. Layer L3 pointer-tracking spotlight restored on buttons + 3D keycap spring + ripple/echo
  assert.match(css, /radial-gradient\([^)]*var\(--qv-bx/);
  assert.match(css, /--sc-spring:\s*cubic-bezier\(0\.34,\s*1\.56,\s*0\.64,\s*1\)/);
  assert.match(css, /@keyframes\s+qv-sc-ripple\b/);
  assert.match(css, /@keyframes\s+qv-sc-btn-echo\b/);
  // 7. Preserves exact paper background invariants for copilot drawer, message center and playtest quick-reply pills
  assert.match(css, /\.modal:not\(\[data-copilot-drawer\]\):not\(\[data-message-center\]\)/);
  assert.doesNotMatch(css, /dialog\.image-studio[^{]*\{[^}]*animation\s*:/);
  assert.match(css, /\[data-playtest-action="quick-reply"\]\s*\{\s*border-radius:\s*999px;/);
  // 8. Strict motion guards for gentle, off and OS prefers-reduced-motion
  assert.match(css, /html\[data-motion="gentle"\]/);
  assert.match(css, /html\[data-motion="off"\]/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('legacy overlays share optical layers, disabled contrast and motion guards outside imported rooms', () => {
  const css=read('css/surface-craft.css');
  const surfaces=css.slice(css.indexOf('body.room-theme:not(.st-imported-theme) #modal-root .modal:not('),
    css.indexOf('/* A disabled control'));
  const disabled=css.slice(css.indexOf('/* A disabled control'),css.indexOf('/* image-studio.css owns motion'));
  for (const selector of ['.modal:not([data-copilot-drawer]):not([data-message-center])','.ws-command','.workspace-peek',
    'dialog.image-studio','dialog.is-review','dialog#st-sync','dialog.qv-message-center','.publication-dialog',
    '.authoring-presets','.world-blueprint','.bp-confirm','.vision-tool','.qc-card-dialog','.extract-dialog','.resource-dialog']) {
    assert.ok(surfaces.split('{')[0].includes(selector),selector+' material');
    assert.ok(disabled.split('{')[0].includes(selector),selector+' disabled controls');
  }
  assert.match(surfaces,/background-image:\s*var\(--qv-panel-layers\)/);
  assert.match(surfaces,/backdrop-filter:\s*var\(--qv-panel-frost\)/);
  assert.match(surfaces,/}\s*body\.room-theme:not\(\.st-imported-theme\) dialog\.qv-message-center\s*\{\s*background-color:\s*var\(--paper\);/);
  for (const token of ['tint','rim','shadow']) assert.ok(surfaces.includes('var(--qv-panel-'+token+')'));
  assert.match(css,/\.modal\.ws-settings\s*\{[^}]*--ink:\s*inherit/);
  assert.match(css,/\.image-studio, .is-review, #st-sync,[^{}]*::backdrop\s*\{[^}]*backdrop-filter:/);
  assert.match(disabled,/:not\(\.st-imported-theme\)[^{]*#rx-body, #rx-side, \.rx-tool/);
  assert.match(disabled,/:disabled\s*\{[^}]*opacity: 1;[^}]*var\(--ink\) 72%[^}]*border: 1px dashed[^}]*cursor: not-allowed/);
  assert.match(disabled,/input\[type="checkbox"\]:disabled[\s\S]*label:has\(> input:disabled\)/);
  for (const guard of ['html[data-motion="off"]','@media (prefers-reduced-motion: reduce)']) {
    assert.match(css.slice(css.lastIndexOf(guard)),/#st-sync[^{}]*\.rx-tool[^}]*animation: none !important/);
  }
});

test('surface-craft.css fixes light-scheme tinted legibility, frosted dialog headers, session input padding, and mode-tab specificity', async () => {
  const css = read('css/surface-craft.css');
  const roomThemeMod = await import('../js/room-theme.js');
  const presets = roomThemeMod.presets || roomThemeMod.default?.presets;

  // 1. Built-in light presets avoid near-black default ink on white while preserving high contrast
  const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = hex => {
    const [r, g, b] = hexRgb(hex).map(c => {
      const n = c / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const id of ['ivory-frost', 'porcelain-sky']) {
    const preset = presets.find(item => item.id === id);
    assert.ok(preset, `light preset ${id} exists`);
    const [r, g, b] = hexRgb(preset.vars.ink);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    assert.ok(chroma >= 40, `${id} uses visibly tinted literary ink rather than harsh black (${preset.vars.ink})`);
    assert.ok(contrast(preset.vars.paper, preset.vars.ink) >= 7, `${id} ink/paper contrast >= 7:1`);
    assert.ok(contrast(preset.vars.lacquer, preset.vars.ink) >= 6, `${id} ink/sidebar contrast >= 6:1`);
  }

  // 2. Light scheme defines harmonized tinted ink tokens and explicit sidebar/folders/settings legibility
  const lightBlock = css.match(/body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(lightBlock, 'light-scheme token block exists');
  assert.match(lightBlock[1], /--ink:\s*color-mix\(in srgb,\s*var\(--brass/);
  assert.match(lightBlock[1], /--ink-soft:\s*color-mix\(in srgb,\s*var\(--brass/);
  assert.match(lightBlock[1], /--muted:\s*color-mix\(in srgb,\s*var\(--brass/);
  assert.match(css, /body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)\s+\.nav\s+\.nav-import\s+\.btn/);
  assert.match(css, /body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)\s+\.nav\s+\.nav-foot\s*>\s*\[data-shell="settings"\]/);
  assert.match(css, /body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)\s+\.workspace-folders\s*>\s*summary/);
  assert.match(css, /body\.room-theme\[data-page-scheme="light"\]:not\(\.st-imported-theme\)\s+#ai-connection/);
  assert.match(css, /\.ai-workbench\s+\.field-label/);

  // 3. Session search input keeps interior padding so placeholder text never collides with borders
  assert.match(css, /\.creation-sessions\s+input:not\(\[type="color"\][^{]*\{[^}]*padding:\s*7px 11px;/);

  // 4. Native dialog .preset-head uses frosted translucent plate instead of a flat opaque bar
  assert.match(css, /body\.room-theme:not\(\.st-imported-theme\)\s+\.preset-head\s*\{[^}]*backdrop-filter:\s*blur\(14px\)/);
  assert.match(css, /border-inline-start:\s*3px solid/);

  // 5. Generic 3D keycap button exclusions live inside :where() so segmented .ai-mode-tabs stay clean
  assert.match(css, /\.btn:where\(:not\(\.qv-copilot-trigger\):not\(\[data-playtest-action="quick-reply"\]\):not\(\.btn-danger\):not\(\.btn-primary\)\)/);
  assert.match(css, /body\.room-theme:not\(\.st-imported-theme\)\s+\.ai-mode-tabs\s*\{[^}]*border-radius:\s*13px;/);
  assert.match(css, /body\.room-theme:not\(\.st-imported-theme\)\s+\.ai-mode-tabs\s+\.btn,\s*\r?\nbody\.room-theme:not\(\.st-imported-theme\)\s+\.ai-mode-tabs\s+\.btn\.btn-primary\s*\{\s*border-radius:\s*9px;/);
});

test('workspace.js tracks rAF pointer spotlight, coordinate ripple and primary echo without changing TAWorkspace API', () => {
  const ws = read('js/workspace.js');
  assert.match(ws, /const spotlightSel =/);
  assert.match(ws, /const rippleSel =/);
  assert.match(ws, /requestAnimationFrame\(flushSpot\)/);
  assert.match(ws, /target\.style\.setProperty\('--qv-bx'/);
  assert.match(ws, /target\.classList\.add\('qv-btn-echo'\)/);
  assert.match(
    ws,
    /root\.TAWorkspace = \{ icon, mount, enhance, openEntity, editWithAI, showPeek, sourceDetails, prepareSettings, playBootSplash, dismissBootSplash \};/,
  );
});

test('frontend luxury refresh delivers 9 distinct organic backplates, F1 frosted sub-plates, S1 matte sidebar, A1 topbar, L1 home auto-hide and monospace studio heading', async () => {
  const craftCss = read('css/surface-craft.css');
  const shimmerCss = read('css/shimmer-layout.css');
  const appCss = read('css/app.css');
  const navSrc = read('src/shell/navigation.js');
  const settingsSrc = read('src/shell/settings.js');
  const homeSrc = read('src/views/home.js');
  const roomThemeMod = await import('../js/room-theme.js');
  const presets = roomThemeMod.presets || roomThemeMod.default?.presets;

  // 1. All 9 presets (including noir-couture) have unique organic feTurbulence+feDiffuseLighting relief SVGs (zero geometric wireframes/dots)
  assert.equal(presets.length, 9);
  const macroPatterns = new Map();
  const microPatterns = new Map();
  for (const preset of presets) {
    const escaped = preset.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const block = craftCss.match(new RegExp(`body\\.room-theme\\[data-theme-preset="${escaped}"\\]:not\\(\\.st-imported-theme\\)\\s*\\{([\\s\\S]*?)\\n\\}`));
    assert.ok(block, `backplate block defined for preset ${preset.id}`);
    const patMatch = block[1].match(/--qv-backplate-pattern:\s*url\("(data:image\/svg\+xml,[^"]+)"\)/);
    const microMatch = block[1].match(/--qv-backplate-micro:\s*url\("(data:image\/svg\+xml,[^"]+)"\)/);
    assert.ok(patMatch, `inline organic SVG macro relief defined for preset ${preset.id}`);
    assert.ok(microMatch, `inline organic SVG micro grain defined for preset ${preset.id}`);
    const decodedMacro = decodeURIComponent(patMatch[1].slice('data:image/svg+xml,'.length));
    assert.match(decodedMacro, /<feTurbulence\b/, `${preset.id} macro uses organic feTurbulence`);
    assert.match(decodedMacro, /<feDiffuseLighting\b/, `${preset.id} macro uses 3D physical feDiffuseLighting`);
    assert.doesNotMatch(decodedMacro, /<path\b|<circle\b|<line\b|<polygon\b/, `${preset.id} macro contains zero wireframe paths or polka dots`);
    macroPatterns.set(preset.id, patMatch[1]);
    microPatterns.set(preset.id, microMatch[1]);
  }
  assert.equal(new Set(macroPatterns.values()).size, 9, 'each of the 9 theme presets uses a distinct organic relief motif');
  assert.equal(new Set(microPatterns.values()).size, 9, 'each of the 9 theme presets uses a distinct micro grain motif');
  assert.match(craftCss, /body\.room-theme:not\(\.st-imported-theme\)\s+\.main\s*\{[\s\S]*?var\(--qv-backplate-micro\)[\s\S]*?var\(--qv-backplate-pattern\)/);

  // 2. S1 independent matte lacquer sidebar decoupled from main backplate + Recycle Bin badge + G1 GitHub Octocat badge
  const navBlock = craftCss.match(/body\.room-theme:not\(\.st-imported-theme\)\s+\.nav\s*\{([\s\S]*?)\n\}/);
  assert.ok(navBlock && navBlock[1].includes('var(--qv-nav-grain)') && !navBlock[1].includes('var(--qv-backplate-pattern)'), 'S1 sidebar uses calm matte grain instead of main backplate');
  assert.match(settingsSrc, /class="btn nav-trash-btn"\s+data-trash-open[\s\S]*?data-trash-badge/);
  assert.match(settingsSrc, /class="qv-github-badge"[\s\S]*?class="qv-octo"\s+width="13"\s+height="13"/);
  assert.match(craftCss, /^\.nav\s+\.nav-foot\s+\.qv-github-badge\s+\.qv-octo\s*\{/m, 'imported ST themes still constrain Octocat icon size');
  assert.match(navSrc, /function paintTrashBadge\b/);

  // 3. Finalized F1 smoked frosted glass sub-plates & carved sunken wells
  assert.match(craftCss, /--qv-glass-a:/);
  assert.match(craftCss, /--qv-frost-grain:\s*url\("data:image\/svg\+xml,/);
  assert.match(craftCss, /backdrop-filter:\s*blur\(var\(--qv-glass-blur\)\)\s+saturate\(var\(--qv-glass-sat\)\)/);
  assert.match(craftCss, /\.theme-workshop\s+\.theme-color-row\s*\{[\s\S]*?var\(--sc-shadow-well\)/);
  assert.match(craftCss, /\.theme-workshop\s+\.theme-detail:has\(>\s*\.qv-theme-split\)/);

  // 4. Contracted analogous edge shimmer replaces 4-color rainbow borders & fixes ID specificity bug in shimmer-layout.css
  const noirBlock = craftCss.match(/body\.room-theme\[data-theme-preset="noir-couture"\]:not\(\.st-imported-theme\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(noirBlock);
  assert.match(noirBlock[1], /--qv-edge-cool:\s*#7ea6ff/);
  assert.match(noirBlock[1], /--qv-edge-mid:\s*#b98eff/);
  assert.match(noirBlock[1], /--qv-edge-warm:\s*#f28ec8/);
  assert.doesNotMatch(shimmerCss, /:is\([^)]*#stage\[data-route="lore"\][^)]*\)::after/);
  const flowBorder = shimmerCss.match(/\.qv-flow-border::before\s*\{([\s\S]*?)\n\}/);
  assert.ok(flowBorder && flowBorder[1].includes('--qv-edge-cool') && flowBorder[1].includes('--qv-edge-mid') && flowBorder[1].includes('--qv-edge-warm'));
  assert.doesNotMatch(flowBorder[1], /--qv-glow-gold|--qv-glow-aqua/);
  const outerFrame = shimmerCss.match(/\/\* Masked conic flowing analogous perimeter[\s\S]*?body\.room-theme \[data-copilot-scope\]::after,[\s\S]*?\{([\s\S]*?)\n\}/);
  assert.ok(outerFrame && outerFrame[1].includes('--qv-edge-cool') && outerFrame[1].includes('--qv-edge-mid') && outerFrame[1].includes('--qv-edge-warm'));
  assert.doesNotMatch(outerFrame[1], /--qv-glow-gold|--qv-glow-aqua/);

  // 5. A1 topbar search dedup + T1 floating rounded shimmer topbar + plain folders caption
  assert.doesNotMatch(settingsSrc, /id="search"/, 'A1 removes redundant global topbar search input');
  assert.match(settingsSrc, /data-workspace="command"/, 'Ctrl K command palette remains the unified cross-page search trigger');
  assert.match(craftCss, /body\.room-theme:not\(\.st-imported-theme\)\s+\.top,\s*\r?\nbody\.room-theme\.collection-page:not\(\.st-imported-theme\)\s+\.top\s*\{[\s\S]*?overflow:\s*visible;[\s\S]*?border-radius:/);
  assert.match(craftCss, /body\.room-theme:not\(\.st-imported-theme\)\s+\.top::after\s*\{[\s\S]*?var\(--qv-edge-cool\)[\s\S]*?var\(--qv-edge-mid\)[\s\S]*?var\(--qv-edge-warm\)/);
  assert.match(craftCss, /body\.room-theme:not\(\.st-imported-theme\)\s+\.top\s+h1\.qc-page-title\s+\.qc-title-pair\s*\{[^}]*flex-direction:\s*row;\s*align-items:\s*baseline;/);
  assert.match(settingsSrc, /class="qv-top-ornament"\s+aria-hidden="true"/);
  assert.match(settingsSrc, /data-shell-caption="本地文件夹"\s+data-caption-plain="true"/);
  assert.match(navSrc, /hasAttribute\('data-caption-plain'\)/);
  assert.match(settingsSrc, /document\.body\.dataset\.themePreset\s*=/);
  assert.match(shimmerCss, /\.qv-palette-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);

  // 6. L1 Collection home auto-hides first-card banner once user authors or edits a card, and removes plain hero links
  assert.match(homeSrc, /function hasUserAuthoredCharacter\b/);
  assert.match(homeSrc, /qv-home-workband/);
  assert.match(homeSrc, /data-first-resume-slot/);
  assert.doesNotMatch(homeSrc, /collection-project|collection-repository/);

  // 7. Studio primary heading ("先写个大概 💭") uses modern monospace stack with Sarasa UI SC fallback
  assert.match(appCss, /--mono:\s*[^;]*Sarasa UI SC[^;]*monospace;/);
  assert.match(craftCss, /\.ws-studio-heading h2,\s*\r?\nhtml:lang\(zh\)\s+\.ws-studio-heading h2\s*\{[^}]*font-family:\s*var\(--mono\);/);
  const xiaoWeiList = shimmerCss.match(/html:lang\(zh\)\s+:is\(([\s\S]*?)\)\s*\{[^}]*var\(--font-display-zh\)/);
  assert.ok(xiaoWeiList && !xiaoWeiList[1].includes('.ws-studio-heading h2'), 'ws-studio-heading h2 removed from ZCOOL XiaoWei list');
});
