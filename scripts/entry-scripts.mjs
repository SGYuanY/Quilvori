import {readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import navigation from '../electron/navigation.js';

const startMarker = '<!-- Shared scripts (source: index.html) -->';
const endMarker = '<!-- End shared scripts -->';
const scriptTag = /^<script\s+src\s*=\s*(["'])(js\/(?:[\w-]+\/)*[\w-]+\.js)\1\s*>\s*<\/script>$/;
const policyAttribute = /\shttp-equiv\s*=\s*(?:"Content-Security-Policy"|'Content-Security-Policy'|Content-Security-Policy(?=[\s/>]))/i;
const resourceTag = /<!--[\s\S]*?-->|(?:\r?\n[ \t]*)?<(?:meta|link|script)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

// A valueless attribute is present with value "". Consume complete quoted
// values so that text such as title=' src="js/local.js"' is never a source.
function attribute(tag, key) {
  const attrs = tag.replace(/^<\w+/, '');
  for (const [, name, double, single, plain] of attrs.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    if (name.toLowerCase() === key) return double ?? single ?? plain ?? '';
  }
}

function readEntry(root, name) {
  const file = path.join(root, name);
  const html = readFileSync(file, 'utf8');
  const start = html.indexOf(startMarker), end = html.indexOf(endMarker);
  if (start < 0 || end < start || start !== html.lastIndexOf(startMarker) || end !== html.lastIndexOf(endMarker)) {
    throw new Error(name+' must contain exactly one pair of shared script markers.');
  }
  const before = html.slice(0, start + startMarker.length), after = html.slice(end);
  const head = before.match(/<head\b[^>]*>[\s\S]*?<\/head>/i)?.[0];
  if (!head) throw new Error(name+' is missing its head before the shared scripts.');
  let policy;
  const styles = [];
  const withoutPolicy = head.replace(resourceTag, tag => {
    const element = tag.trim();
    if (/^<link\b/i.test(element) && attribute(element,'data-shared') !== undefined) {
      const style = /^<link rel="stylesheet" href="(css\/[\w/-]+\.css)" data-shared>$/.exec(element);
      if (!style) throw new Error(name+' has an invalid shared stylesheet.');
      styles.push(style[1]);
      return '';
    }
    if (!/^<meta\b/i.test(element) || !policyAttribute.test(tag)) return tag;
    if (policy) throw new Error(name+' contains duplicate CSP meta tags.');
    policy = tag.trim();
    return '';
  });
  const block = html.slice(before.length, end);
  const scripts = block.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const tag = scriptTag.exec(line);
    if (!tag) throw new Error(name+' has unexpected content inside its shared scripts block: '+line);
    return tag[2];
  });
  return {name, file, html, before:before.replace(head, () => withoutPolicy), block, after, scripts, policy, styles};
}

export function syncEntryScripts(root, {check = false} = {}) {
  const entries = navigation.appPages.map(name => readEntry(root, name));
  const canonical = entries.find(entry => entry.name === 'index.html');
  if (!canonical.scripts.length) throw new Error('index.html has an empty shared scripts block.');
  if (!canonical.policy || !/\scontent\s*=\s*(?:"\s*[^"\s][^"]*"|'\s*[^'\s][^']*')/i.test(canonical.policy)) {
    throw new Error('index.html must define a nonempty CSP meta tag in its head.');
  }
  const checked = new Set();
  function verifyFile(script, page) {
    if (checked.has(script)) return;
    if (!statSync(path.join(root, script), {throwIfNoEntry:false})?.isFile()) {
      throw new Error(page+' references a missing script: '+script);
    }
    checked.add(script);
  }
  const shared = new Set();
  for (const style of canonical.styles) {
    if (shared.has(style)) throw new Error('Duplicate shared stylesheet in index.html: '+style);
    if (!statSync(path.join(root,style),{throwIfNoEntry:false})?.isFile()) throw new Error('Missing stylesheet: '+style);
    shared.add(style);
  }
  for (const script of canonical.scripts) {
    if (shared.has(script)) throw new Error('Duplicate shared script in index.html: '+script);
    verifyFile(script, canonical.name);
    shared.add(script);
  }

  const expected = canonical.block.replace(/\r\n/g, '\n'), changed = [];
  for (const entry of entries) {
    const outside = entry.before + entry.after;
    for (const match of outside.matchAll(resourceTag)) {
      const tag = match[0].trim();
      if (/^<link\b/i.test(tag) && attribute(tag,'data-shared') !== undefined)
        throw new Error(entry.name+' has a shared stylesheet outside its head.');
      if (!/^<script\b/i.test(tag)) continue;
      const src = attribute(tag,'src')?.split(/[?#]/, 1)[0];
      if (!src || !/^(?:\.\/)?js\/(?:[\w-]+\/)*[\w-]+\.js$/.test(src))
        throw new Error(entry.name+' has a script without a valid src in the packaged js/ directory.');
      if (!/^\s*<\/script\s*>/i.test(outside.slice(match.index+match[0].length)))
        throw new Error(entry.name+' has inline script content outside its block.');
      const script = path.posix.normalize(src);
      if (shared.has(script)) throw new Error(entry.name+' also loads a shared script outside its block: '+script);
      verifyFile(script, entry.name);
    }
    const eol = (entry.block.match(/\r?\n/) || entry.before.match(/\r?\n/))?.[0] ?? '\n';
    // Enforce the policy before the first resource, including on pages that lost the tag.
    const styles = canonical.styles.map(style => '  <link rel="stylesheet" href="'+style+'" data-shared>'+eol).join('');
    const before = entry.before.replace(/<head\b[^>]*>(?:\s*<meta\s+charset\b[^>]*>)?/i,
      start => start + eol + '  ' + canonical.policy).replace(/<\/head>/i, end => styles + end);
    const html = before + expected.replace(/\n/g, eol) + entry.after;
    if (html !== entry.html) changed.push({name:entry.name, file:entry.file, html});
  }
  if (check) {
    if (changed.length) throw new Error('Shared scripts, styles or CSP are stale in '+changed.map(entry => entry.name).join(', ')+'. Run npm run build:formats.');
    return;
  }
  for (const entry of changed) {
    writeFileSync(entry.file, entry.html);
  }
}
