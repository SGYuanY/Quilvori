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
