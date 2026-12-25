'use strict';
// Finds installed programs through their Start menu shortcuts.
const fs = require('fs');
const path = require('path');

// Programs a voice assistant has no reason to open.
const NEVER = /uninstall|powershell|command prompt|terminal|registry|regedit|recovery|administrative|developer command|git bash|git cmd/i;

function walk(dir, depth = 0, out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const f of list) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (depth < 4) walk(p, depth + 1, out); } else if (/\.(lnk|url|appref-ms)$/i.test(f.name)) { const name = f.name.replace(/\.[^.]+$/, ''); if (!NEVER.test(name) && !NEVER.test(path.basename(dir))) out.push({ name, path: p }); }
  }
  return out;
}

const folders = () => [process.env.ProgramData, process.env.APPDATA].filter(Boolean).map((d) => path.join(d, 'Microsoft', 'Windows', 'Start Menu', 'Programs')).concat(process.env.PUBLIC ? [path.join(process.env.PUBLIC, 'Desktop')] : []);
// These have no Start menu shortcut on every PC, but Windows can always open them.
const BUILT_IN = [['Calculator', 'calculator:'], ['Settings', 'ms-settings:'], ['Camera', 'microsoft.windows.camera:'], ['Clock', 'ms-clock:'], ['Spotify', 'spotify:'], ['WhatsApp', 'whatsapp:']].map(([name, uri]) => ({ name, uri }));

const key = (s) => s.toLowerCase().replace(/\b(the|app|microsoft|google|open|please)\b/g, '').replace(/[^a-z0-9]/g, '');

function match(words, list) {
  const w = key(words) || words.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!w) return null;
  const by = (f) => list.filter((a) => f(key(a.name) || a.name.toLowerCase())).sort((a, b) => a.name.length - b.name.length)[0];
  return by((n) => n === w) || by((n) => n.startsWith(w)) || (w.length > 3 && by((n) => n.includes(w))) || null;
}

const find = (words) => match(words, [...folders().flatMap((d) => walk(d)), ...BUILT_IN]);
module.exports = { find, match, walk };
