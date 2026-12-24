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
