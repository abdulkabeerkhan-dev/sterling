'use strict';
// Finds files by name, only inside folders the user picked. It never opens what's in them.
const fs = require('fs');
const path = require('path');

const SKIP = /^(\.|\$|node_modules$|appdata$|__pycache__$|system volume information$)/i;
// Passwords, keys and wallets stay put, whatever anyone asks.
const SECRET = /^\.|\.(pem|key|pfx|p12|ppk|kdbx?|keystore|jks|ovpn|rdp|wallet|env)$|^(id_(rsa|dsa|ecdsa|ed25519)|credentials|secrets?|passwords?|wallet)(\.[a-z0-9]+)?$|(seed|recovery)[ _-]?(phrase|codes?)|password/i;
const FILLER = new Set('a an the my me of for from to on in at and or it is that this please file files document documents doc send latest newest last recent called named laptop phone computer pc'.split(' '));
const SAME = { photo: ['jpg', 'jpeg', 'png', 'heic', 'webp'], picture: ['jpg', 'jpeg', 'png', 'heic', 'webp'], image: ['jpg', 'jpeg', 'png', 'heic', 'webp'], video: ['mp4', 'mov', 'mkv', 'webm'], spreadsheet: ['xlsx', 'xls', 'csv'], excel: ['xlsx', 'xls', 'csv'], word: ['docx', 'doc'], powerpoint: ['pptx', 'ppt'], presentation: ['pptx', 'ppt', 'key'], slides: ['pptx', 'ppt'], deck: ['pptx', 'ppt'], pdf: ['pdf'] };

const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const stem = (w) => (w.length > 4 ? w.replace(/(ies|es|s)$/, (m) => (m === 'ies' ? 'y' : '')) : w);

async function walk(roots, { limit = 80000, ms = 6000 } = {}) {
  const out = [], end = Date.now() + ms, todo = roots.map((r) => [r, 0]);
  let cut = false;
  while (todo.length) {
    if (out.length >= limit || Date.now() > end) { cut = true; break; }
    const [dir, depth] = todo.shift();
    let list = [];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const f of list) {
      if (f.isDirectory()) { if (depth < 10 && !SKIP.test(f.name)) todo.push([path.join(dir, f.name), depth + 1]); } else if (f.isFile() && !SECRET.test(f.name) && !/^(~\$|thumbs\.db|desktop\.ini)/i.test(f.name) && !/\.(tmp|lnk|crdownload|part)$/i.test(f.name)) out.push({ name: f.name, dir, path: path.join(dir, f.name) });
    }
  }
  return { files: out, cut };
}

/** @returns up to 8 files, best match first, then newest first. */
async function find(roots, search) {
  const { files, cut } = await walk(roots);
  const want = words(search || '').filter((w) => !FILLER.has(w)).map(stem);
  const scored = files.map((f) => {
    const name = words(f.name).map(stem), ext = path.extname(f.name).slice(1).toLowerCase(), place = words(path.basename(f.dir)).map(stem);
    let score = 0, hits = 0;
    for (const w of want) {
      const s = name.includes(w) ? 3 : SAME[w]?.includes(ext) ? 2 : w.length > 2 && name.some((n) => n.startsWith(w) || (n.length > 3 && w.startsWith(n))) ? 2 : w.length > 3 && f.name.toLowerCase().includes(w) ? 1.5 : place.includes(w) ? 1 : 0;
      if (s) hits++; score += s;
    }
    return { ...f, score, hits };
  }).filter((f) => !want.length || f.hits >= Math.max(1, Math.ceil(want.length * 0.6)));
  const top = Math.max(0, ...scored.map((f) => f.score));
  let list = want.length ? scored.filter((f) => f.score >= top * 0.6) : scored;
  if (list.length > 400 && want.length) list = list.sort((a, b) => b.score - a.score).slice(0, 400);
  const dated = await Promise.all(list.map(async (f) => { try { const s = await fs.promises.stat(f.path); return { ...f, size: s.size, changed: s.mtime }; } catch { return null; } }));
  return { cut, files: dated.filter(Boolean).sort((a, b) => b.score - a.score || +b.changed - +a.changed).slice(0, 8) };
}

/** Checks again, right before sending, that the real file sits inside a shared folder. */
async function allowed(file, roots) {
  const real = await fs.promises.realpath(file);
  if (SECRET.test(path.basename(real)) || !(await fs.promises.stat(real)).isFile()) return false;
  for (const r of roots) { try { const rel = path.relative(await fs.promises.realpath(r), real); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.split(path.sep).some((p) => SKIP.test(p))) return true; } catch { /* folder is gone */ } }
  return false;
}

module.exports = { find, allowed };
