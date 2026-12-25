'use strict';
// How busy this computer is.
const fs = require('fs');
const os = require('os');

const sum = () => os.cpus().reduce((a, c) => { const all = Object.values(c.times).reduce((x, y) => x + y, 0); return { all: a.all + all, idle: a.idle + c.times.idle }; }, { all: 0, idle: 0 });
let last = sum(), cpu = 0;

function stats() {
  const now = sum(), all = now.all - last.all;
  if (all > 0) { cpu = Math.round(100 * (1 - (now.idle - last.idle) / all)); last = now; }
  let disk = null;
  try { const d = fs.statfsSync(process.platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/'); disk = Math.round(100 * (1 - d.bavail / d.blocks)); } catch { /* no reading */ }
  return { cpu, memory: Math.round(100 * (1 - os.freemem() / os.totalmem())), disk };
}
module.exports = { stats };
