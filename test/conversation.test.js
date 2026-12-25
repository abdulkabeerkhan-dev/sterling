'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Conversation } = require('../src/calls/conversation');
const { to48k, openWav } = require('../src/voice');

const RATE = 48000, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const noise = (ms, loud) => { const b = Buffer.alloc(RATE * ms / 1000 * 2); for (let i = 0; i < b.length / 2; i++) b.writeInt16LE((Math.sin(i / 25) + Math.random() - 0.5) * loud, i * 2); return b; };
async function setup(over = {}) {
  const { Cutter } = await import('../src/ui/cut.mjs');
  const log = [], line = { play: (p) => log.push(['play', p.length]), hush: () => log.push(['hush']), hangUp: () => { log.push(['hangUp']); c.stop(); } };
  const c = new Conversation({ line, Cutter, hear: async (w) => { log.push(['heard', w.length]); return 'hi'; }, ask: async () => 'Hello to you.', say: async () => Buffer.alloc(9600 * 5), show: (x) => { if (x.state) log.push([x.state]); }, ...over });
  const feed = (ms, loud) => { const b = noise(ms, loud); for (let i = 0; i < b.length; i += 960) c.sound(b.subarray(i, i + 960)); };
  return { c, log, feed, kinds: () => log.map((x) => x[0]) };
}
test('hears a sentence, answers it, and listens again', async () => {
  const { c, log, feed, kinds } = await setup(); feed(300, 20); feed(1200, 9000); feed(1100, 20); await wait(900); c.stop();
  assert.deepEqual(kinds(), ['thinking', 'heard', 'speaking', 'play', 'listening']);
  assert.ok(Math.abs(log[1][1] / 32000 - 2.4) < 0.6, `${log[1][1] / 32000}s`);
});
test('stops talking when interrupted, but not for a cough', async () => {
  const { c, feed, kinds } = await setup({ say: async () => Buffer.alloc(96000 * 5) }); c.speak('A long story.'); await wait(20);
  feed(200, 9000); feed(1000, 20); assert.ok(!kinds().includes('hush'));
  feed(800, 9000); assert.ok(kinds().includes('hush')); assert.equal(c.state, 'listening'); feed(1000, 20); await wait(30); assert.ok(kinds().includes('heard')); c.stop();
});
test('says goodbye before hanging up', async () => {
  const s = await setup({ ask: async () => { s.c.ending = true; return 'Bye.'; } }); s.feed(900, 9000); s.feed(1100, 20); await wait(900); assert.deepEqual(s.kinds().slice(-2), ['play', 'hangUp']);
});
test('sound conversion keeps its length and pitch', () => {
  const a = Buffer.alloc(48000); for (let i = 0; i < 24000; i++) a.writeInt16LE(Math.sin(i / 10) * 9000, i * 2);
  const b = to48k(a, 24000); assert.equal(b.length, 96000); assert.equal(b.readInt16LE(400), a.readInt16LE(200));
  const h = Buffer.alloc(44); h.write('RIFF'); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.write('data', 36); h.writeUInt32LE(0xffffffff, 40);
  const w = openWav(Buffer.concat([h, a])); assert.equal(w.rate, 24000); assert.equal(w.pcm.length, 48000);
});
