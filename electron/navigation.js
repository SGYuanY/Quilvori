/* Keep untrusted web content outside Electron and privileged IPC inside the app. */
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fileURLToPath } = require('node:url');

const APP_PAGES = new Set([
  'index.html', 'studio.html', 'characters.html', 'personas.html', 'lore.html', 'resources.html','themes.html',
  'sections.html', 'prompts.html', 'groups.html', 'chat.html', 'assets.html',
  'regex.html', 'quick.html', 'timeline.html', 'graph.html', 'check.html',
  'script.html', 'backup.html', 'memory.html', 'tutorial.html',
]);
const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

function isTrustedLocalUrl(value, appRoot) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:' || url.hostname || url.username || url.password) return false;
    const file = fileURLToPath(url);
    return canonical(path.dirname(file)) === canonical(appRoot) && APP_PAGES.has(path.basename(file).toLowerCase());
  } catch (_) { return false; }
}

function isTrustedSender(event, appRoot) {
  try {
    const sender = event?.sender, frame = event?.senderFrame;
    return !!sender && !!frame && !sender.isDestroyed() && frame === sender.mainFrame
      && frame.parent === null && isTrustedLocalUrl(frame.url, appRoot);
  } catch (_) { return false; }
}

function safeExternalUrl(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const input = value.trim();
  if (!/^https?:\/\//i.test(input)) return null;
  try {
    const url = new URL(input);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch (_) { return null; }
}

function installNavigationPolicy(webContents, appRoot, openExternal) {
  webContents.on('will-attach-webview', event => event.preventDefault());
  const open = value => {
    const url = safeExternalUrl(value);
    if (!url) return;
    try { openExternal(url)?.catch?.(() => {}); } catch (_) { /* The OS may have no URL handler. */ }
  };
  webContents.setWindowOpenHandler(({ url }) => {
    open(url);
    return { action: 'deny' };
  });
  const navigate = (event, details) => {
    const url = typeof details === 'string' ? details : details?.url || event.url;
    if (isTrustedLocalUrl(url, appRoot)) return;
    event.preventDefault();
    open(url);
  };
  webContents.on('will-navigate', navigate);
  webContents.on('will-redirect', navigate);
  // Blob/data exports use the browser's download path. No will-download handler
  // is installed here, so the application's download attributes keep working.
}

// Only a completed browser download can grant access to its destination.
// The renderer receives an opaque, document-scoped token, never a path.
function createExportRevealStore({ ttlMs = 15 * 60 * 1000, maxEntries = 32, now = Date.now } = {}) {
  const entries = new Map();
  return {
    register(savePath, frame, senderId = frame?.webContents?.id) {
      if (!frame || typeof savePath !== 'string' || !path.isAbsolute(savePath) || savePath.includes('\0')) return null;
      const token = randomUUID();
      entries.set(token, { savePath, frame, senderId, expiresAt: now() + ttlMs });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
      return token;
    },
    resolve(token, frame) {
      const entry = typeof token === 'string' && entries.get(token);
      if (!entry) return null;
      if (entry.expiresAt <= now()) { entries.delete(token); return null; }
      return entry.frame === frame ? entry.savePath : null;
    },
    clearForSender(senderId) {
      for (const [token, entry] of entries) if (entry.senderId === senderId) entries.delete(token);
    },
  };
}

function installDownloadReceipts(win, appRoot, revealStore = null) {
  const sender = win.webContents, downloads = sender.session, senderId = sender.id;
  let generation = 0;
  // A navigation can reuse the WebFrameMain while a save dialog is open.
  function invalidate() {
    generation++;
    revealStore?.clearForSender(senderId);
  }
  function onDownload(_event, item, source) {
    if (source !== sender || sender.isDestroyed()) return;
    const url = item.getURL(), frame = sender.mainFrame;
    if (!url.startsWith('blob:') || !/\.(?:zip|png|json)$/i.test(item.getFilename())) return;
    if (!isTrustedSender({sender, senderFrame:frame}, appRoot)) return;
    const started = generation;
    item.once('done', (_event, state) => {
      if (started !== generation || win.isDestroyed() || !isTrustedSender({sender, senderFrame:frame}, appRoot)) return;
      frame.send('bundles:download-finished', url, state);
      if (state === 'completed' && revealStore) {
        const token = revealStore.register(item.getSavePath?.(), frame, senderId);
        if (token) frame.send('exports:reveal-ready', url, token);
      }
    });
  }
  downloads.on('will-download', onDownload);
  win.once('closed', () => downloads.removeListener('will-download', onDownload));
  return invalidate;
}

module.exports = { appPages: Object.freeze([...APP_PAGES]), isTrustedLocalUrl, isTrustedSender, safeExternalUrl, installNavigationPolicy, installDownloadReceipts, createExportRevealStore };
