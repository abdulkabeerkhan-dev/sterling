'use strict';
const test = require('node:test'), assert = require('node:assert');
const R = 16000; let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
/** A room with sounds in it. Each sound is [when, seconds, maker]. */
const room = (secs, ...sounds) => { const x = Float32Array.from({ length: R * secs }, () => noise() * 0.001); for (const [at, len, f] of sounds) for (let i = 0; i < len * R; i++) x[Math.floor(at * R) + i] += f(i / R); return x; };
const clap = (loud = 0.6) => { let was = 0, now = 0; return (t) => { was = now; now = noise(); const n = (now + was) * 0.6 * loud; return t < 0.001 ? n * t * 1000 : n * (0.95 * Math.exp(-t / 0.012) + 0.05 * Math.exp(-t / 0.08)); }; };
const knock = (t) => 0.7 * Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t / 0.03);
const vowel = (t) => 0.25 * Math.min(1, t * 200) * [1, 2, 3, 5, 9, 14].reduce((s, k) => s + Math.sin(2 * Math.PI * 130 * k * t) / Math.sqrt(k), 0);
test('one clap counts once, and knocks, words and quiet snaps do not', async () => {
  const { Claps } = await import('../src/ui/clap.mjs');
  const count = (x, level = 0.03) => { let n = 0; const c = new Claps(() => n++, level); for (let i = 0; i + 512 <= x.length; i += 512) c.push(x.subarray(i, i + 512)); return n; };
  assert.equal(count(room(2, [1, 0.5, clap()])), 1); assert.equal(count(room(5, [1, 0.5, clap()], [3.5, 0.5, clap()])), 2);
  assert.equal(count(room(2)), 0); assert.equal(count(room(2, [1, 0.3, knock])), 0); assert.equal(count(room(2, [1, 0.5, vowel])), 0);
  assert.equal(count(room(2, [1, 0.5, clap(0.05)])), 0, 'a much quieter snap is not your clap');
  assert.ok(count(room(4, ...Array.from({ length: 18 }, (_, i) => [0.5 + i * 0.17, 0.3, clap()]))) <= 1, 'a burst of clapping counts once at most');
});
test('it learns how loud your clap is', async () => {
  const { Claps } = await import('../src/ui/clap.mjs'); let loud = 0; const c = new Claps((l) => { loud = l; }); const x = room(2, [1, 0.5, clap(0.3)]); for (let i = 0; i + 512 <= x.length; i += 512) c.push(x.subarray(i, i + 512)); assert.ok(loud > 0.002 && loud < 0.1, String(loud));
});
