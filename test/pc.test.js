'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Mover } = require('../src/pc/mover');
const { Control, planTidy, moveAll, undoMoves } = require('../src/pc/control');
const { makeTools } = require('../src/brain/tools');
const { Assistant } = require('../src/brain/assistant');
const { readFile } = require('../src/sources/read');
const { see } = require('../src/sources/see');

const TWO = [{ id: 1, full: { x: 0, y: 0, w: 1920, h: 1080 }, work: { x: 0, y: 0, w: 1920, h: 1040 } }, { id: 2, full: { x: 1920, y: 0, w: 2560, h: 1440 }, work: { x: 1920, y: 0, w: 2560, h: 1400 } }];
function fakePc(list) {
  const log = [], win = list.map((w) => ({ small: false, big: false, edge: { l: 0, t: 0, r: 0, b: 0 }, ...w }));
  const by = (id) => win.find((w) => w.id === id);
  return { log, win, list: (skip = []) => win.filter((w) => !skip.includes(w.id)).map((w) => ({ ...w })), rect: (id) => ({ ...by(id) }), gone: (id) => !by(id), place(id, x, y, w, h) { Object.assign(by(id), { x, y, ...(w ? { w, h } : {}) }); }, show(id, how) { log.push(how); by(id).big = how === 'maximise'; by(id).small = how === 'minimise'; }, focus(id) { log.push(`focus ${id}`); }, close(id) { log.push(`close ${id}`); }, press(...k) { log.push(k); }, lock() {}, sleep() {} };
}
const doc = { id: 7, title: 'Report.docx - Word', app: 'WINWORD', x: 100, y: 100, w: 800, h: 600 }, chrome = { id: 8, title: 'News - Google Chrome', app: 'chrome', x: 50, y: 50, w: 1200, h: 800 };

test('grabbing, dragging and dropping carries a window to the other screen', () => {
  const pc = fakePc([doc, chrome]), m = new Mover({ pc, screens: () => TWO });
  assert.equal(m.grab(500, 400).id, 7); m.drag(2600, 500); assert.deepEqual([pc.win[0].x, pc.win[0].y], [2200, 200]);
  const r = m.drop(2600, 500); assert.equal(r.screen.id, 2); assert.equal(m.held, null); assert.equal(m.grab(4000, 1300), null);
});
test('a window dropped half off the edge is pulled back in', () => { const pc = fakePc([doc]), m = new Mover({ pc, screens: () => TWO }); m.grab(110, 110); m.drag(4470, 1390); m.drop(4470, 1390); const w = pc.win[0]; assert.ok(w.x + w.w <= 4480 && w.y + w.h <= 1400); });
test('a full-screen window goes full screen again where you drop it', () => { const pc = fakePc([{ ...doc, x: 0, y: 0, w: 1920, h: 1040, big: true }]), m = new Mover({ pc, screens: () => TWO }); m.grab(960, 500); assert.ok(pc.win[0].w < 1300); m.drag(3000, 600); m.drop(3000, 600); assert.ok(pc.win[0].big && pc.win[0].x > 1920); });
test('a throw goes to the other screen, beside or above, or to half of the only one', () => {
  let pc = fakePc([doc]), m = new Mover({ pc, screens: () => TWO }); assert.equal(m.toss('right').to, 'screen'); assert.ok(pc.win[0].x >= 1920); assert.equal(m.toss('left').to, 'screen'); assert.ok(pc.win[0].x < 1920);
  const STACK = [TWO[0], { id: 2, full: { x: 300, y: -720, w: 1280, h: 720 }, work: { x: 300, y: -720, w: 1280, h: 680 } }]; pc = fakePc([doc]); m = new Mover({ pc, screens: () => STACK });
  m.toss('up'); assert.ok(pc.win[0].y < 0 && pc.win[0].y + pc.win[0].h <= -40 && pc.win[0].x >= 300); m.toss('down'); assert.ok(pc.win[0].y >= 0);
  m.grab(pc.win[0].x + 5, pc.win[0].y + 5); m.drag(900, -400); assert.equal(m.drop(900, -400).screen.id, 2);
  const three = [...TWO, { id: 3, full: { x: 0, y: -1080, w: 1920, h: 1080 }, work: { x: 0, y: -1080, w: 1920, h: 1080 } }]; m = new Mover({ pc: fakePc([doc]), screens: () => three }); assert.equal(m.beside(three[0], 'up').id, 3); assert.equal(m.beside(three[0], 'right').id, 2); assert.equal(m.beside(three[0], 'left'), null);
  pc = fakePc([doc]); m = new Mover({ pc, screens: () => [TWO[0]] }); assert.equal(m.toss('right').to, 'half'); assert.equal(pc.win[0].x, 960);
});
test('finds windows by how people say them, and moves them', () => {
  const pc = fakePc([doc, chrome, { id: 9, title: 'Sterling', app: 'Sterling', x: 0, y: 0, w: 9, h: 9 }]), c = new Control({ pc, screens: () => TWO, mine: () => [9], clipboard: null });
  assert.equal(c.find('Chrome').id, 8); assert.equal(c.find('google chrome').id, 8); assert.equal(c.find('the report').id, 7); assert.equal(c.find('Sterling'), null); assert.equal(c.find('').id, 7); assert.equal(c.find('spotify'), null);
  c.move('chrome', 'other_screen'); assert.ok(pc.win[1].x >= 1920);
});
test('tidies a folder without overwriting, and undoes it', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tidy-')); fs.mkdirSync(path.join(d, 'Pictures')); fs.writeFileSync(path.join(d, 'Pictures', 'a.png'), 'old');
  for (const f of ['a.png', 'b.pdf', 'c.xyz']) fs.writeFileSync(path.join(d, f), f);
  const done = await moveAll(await planTidy(d)); assert.equal(done.length, 2); assert.equal(fs.readFileSync(path.join(d, 'Pictures', 'a.png'), 'utf8'), 'old'); assert.ok(fs.existsSync(path.join(d, 'Pictures', 'a (2).png'))); assert.ok(fs.existsSync(path.join(d, 'c.xyz')));
  await undoMoves(done); assert.equal(fs.readFileSync(path.join(d, 'a.png'), 'utf8'), 'a.png'); assert.ok(!fs.existsSync(path.join(d, 'Documents')));
});
const kit = (yes, pc) => { const asked = [], did = []; const t = makeTools({ sources: {}, desk: { open: async (u) => did.push(u) }, show() {}, confirm: async (q) => { asked.push(q); return yes; }, onBriefing() {}, pc: { computer: async (a) => { did.push(a); return a; }, find: () => ({ title: 'Report' }), move: (n, a) => { did.push(a); return { title: 'Report' }; }, type: async (x) => did.push(x), clipboard: { readText: () => 'hola', writeText() {} }, plan: async () => [1, 2], folder: () => '/x', tidy: async () => did.push('tidy'), ...pc } }); return { t, asked, did }; };
test('asks before anything hard to take back, and stops at no', async () => {
  const { t, asked, did } = kit(false);
  for (const [n, a] of [['computer', { action: 'shut_down' }], ['computer', { action: 'restart' }], ['computer', { action: 'sleep' }], ['windows', { action: 'close', app: 'report' }], ['type_text', { text: 'hi' }], ['tidy_folder', { action: 'tidy', folder: 'downloads' }]]) await t.call(n, a);
  assert.equal(asked.length, 6); assert.deepEqual(did, []);
  await t.call('computer', { action: 'mute' }); await t.call('windows', { action: 'other_screen', app: '' }); assert.deepEqual(did, ['mute', 'other_screen']); assert.equal(asked.length, 6);
});
test('after reading the clipboard, opening a website needs a yes', async () => { const { t, asked } = kit(false); await t.call('clipboard', { action: 'read' }); await t.call('open_website', { address: 'https://example.com' }); assert.equal(asked.length, 1); });
test('sends only the tools that fit, and can ask for the rest', async () => {
  const { t } = kit(true), names = (w) => t.fit(w).map((d) => d.name);
  assert.ok(!names("what's the weather").includes('computer') && names("what's the weather").includes('more_tools')); assert.ok(names('move chrome to the other screen').includes('windows')); assert.ok(names('play some jazz').includes('play_video'));
  const seen = []; let n = 0; const ai = { small: true, chat: async ({ tools }) => { seen.push(tools.length); return n++ ? { text: 'ok', calls: [], raw: {} } : { text: '', calls: [{ id: '1', name: 'more_tools', args: {} }], raw: {} }; } };
  await new Assistant({ ai, tools: t, me: () => ({ name: 'S' }) }).ask('hello'); assert.ok(seen[1] > seen[0]);
});
test('reads text, and refuses what it can\'t', async () => { const f = path.join(os.tmpdir(), 'r.txt'); fs.writeFileSync(f, 'one\n\n\n\ntwo'); assert.deepEqual(await readFile(f), { text: 'one\n\ntwo', cut: false }); fs.writeFileSync(`${f}.bin`, 'x'); await assert.rejects(readFile(`${f}.bin`), /can't read/); });
test('reads Word and PDF files', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-'));
  const body = 'BT /F1 12 Tf 20 100 Td (Sales rose nine percent) Tj ET', objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${body.length}>>stream\n${body}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let s = '%PDF-1.4\n'; const at = objs.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj${o}endobj\n`; return p; }); const x = s.length; s += `xref\n0 6\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  fs.writeFileSync(path.join(d, 'a.pdf'), s); assert.match((await readFile(path.join(d, 'a.pdf'))).text, /Sales rose nine percent/);
  const JSZip = require('jszip'), z = new JSZip(); z.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'); z.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'); z.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello from Word</w:t></w:r></w:p></w:body></w:document>');
  fs.writeFileSync(path.join(d, 'a.docx'), await z.generateAsync({ type: 'nodebuffer' })); assert.equal((await readFile(path.join(d, 'a.docx'))).text, 'Hello from Word'); 
});
test('looks at a picture and hides the thinking', async () => { let sent; const out = await see({ key: 'k', image: Buffer.from('x'), question: 'What?', fetchFn: async (_u, o) => { sent = JSON.parse(o.body); return new Response(JSON.stringify({ choices: [{ message: { content: '<think>hm</think>A mug.' } }] })); } }); assert.equal(out, 'A mug.'); assert.match(sent.messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/); });
test('reads fists, open hands and swipes', async () => {
  const { Gestures } = await import('../src/ui/hands.js');
  const make = (open, cx) => { const p = Array.from({ length: 21 }, () => ({ x: cx, y: 0.7, z: 0 })); [5, 9, 13, 17].forEach((b, i) => { const x = cx - 0.06 + i * 0.04; p[b] = { x, y: 0.5, z: 0 }; p[b + 1] = { x, y: 0.42, z: 0 }; p[b + 2] = { x, y: open ? 0.36 : 0.5, z: 0 }; p[b + 3] = { x, y: open ? 0.3 : 0.56, z: 0 }; }); p[4] = { x: cx + 0.15, y: 0.55, z: 0 }; return p; };
  const g = new Gestures(); let r; for (let i = 0; i < 5; i++) r = g.read(make(true, 0.5), 1.33, i * 33); assert.ok(r.open && !r.grab);
  r = g.read(make(false, 0.5), 1.33, 200); assert.ok(!r.grab, 'one frame is not enough'); for (let i = 0; i < 4; i++) r = g.read(make(false, 0.5), 1.33, 233 + i * 33); assert.ok(r.grab);
  g.read(make(true, 0.5), 1.33, 400); r = g.read(make(false, 0.5), 1.33, 433); assert.ok(r.grab, 'one bad frame must not drop it'); for (let i = 0; i < 6; i++) r = g.read(make(true, 0.5), 1.33, 466 + i * 33); assert.ok(!r.grab);
  const run = (path) => { const h = new Gestures(), out = []; path.forEach(([x, y], i) => { const p = make(true, x).map((q) => ({ ...q, y: q.y + y })); const v = h.read(p, 1.33, 1000 + i * 30); if (v.swipe) out.push(v.swipe); }); return out; };
  const hold = (x, y, n) => Array.from({ length: n }, () => [x, y]), go = (from, to, n) => Array.from({ length: n }, (_, i) => [from[0] + (to[0] - from[0]) * i / (n - 1), from[1] + (to[1] - from[1]) * i / (n - 1)]);
  assert.deepEqual(run([...hold(0.8, 0, 18), ...go([0.8, 0], [0.35, 0], 8), ...hold(0.35, 0, 8)]), ['right'], 'moving left in the picture is your right');
  assert.deepEqual(run([...hold(0.5, 0.2, 18), ...go([0.5, 0.2], [0.5, -0.2], 8), ...hold(0.5, -0.2, 8)]), ['up']);
  assert.deepEqual(run([...go([0.5, 0.45], [0.5, 0], 8), ...hold(0.5, 0, 12)]), [], 'raising your hand is not a swipe');
  assert.deepEqual(run([...hold(0.5, 0, 18), ...go([0.5, 0], [0.5, 0.45], 8)]), [], 'lowering your hand is not a swipe');
});
/** A made-up hand. up: which of index, middle, ring and little finger stand. thumb: 'in', 'up' or 'down'. */
const shape = (up, { x = 0.5, y = 0, thumb = 'in', tip } = {}) => { const p = Array.from({ length: 21 }, () => ({ x, y: 0.7 + y, z: 0 })); [5, 9, 13, 17].forEach((b, i) => { const X = x - 0.06 + i * 0.04; for (const [k, Y] of [[0, 0.5], [1, 0.42], [2, up[i] ? 0.36 : 0.5], [3, up[i] ? 0.3 : 0.56]]) p[b + k] = { x: X, y: Y + y, z: 0 }; }); p[4] = thumb === 'up' ? { x: x - 0.06, y: 0.3 + y, z: 0 } : thumb === 'down' ? { x: x - 0.06, y: 0.75 + y, z: 0 } : { x: x - 0.02, y: 0.52 + y, z: 0 }; if (tip) p[8] = { ...tip, z: 0 }; return p; };
const O = [1, 1, 1, 1], F = [0, 0, 0, 0];
test('holding a sign fires once, and a quick one does nothing', async () => {
  const { Gestures } = await import('../src/ui/hands.js');
  const acts = (hand, frames) => { const g = new Gestures(), out = []; let grabbed = false; for (let i = 0; i < frames; i++) { const r = g.read(hand, 1.33, 1000 + i * 33); if (r.act) out.push(r.act); grabbed ||= r.grab; } return [out.join(), grabbed]; };
  for (const [hand, act] of [[shape([1, 1, 0, 0]), 'listen'], [shape([1, 1, 1, 0]), 'play'], [shape([1, 0, 0, 1]), 'desktop'], [shape(F, { thumb: 'up' }), 'yes'], [shape(F, { thumb: 'down' }), 'no']]) { assert.deepEqual(acts(hand, 90), [act, false]); assert.deepEqual(acts(hand, 12), ['', false]); }
  assert.deepEqual(acts(shape(F), 60), ['', true]); assert.deepEqual(acts(shape(O), 60), ['', false]); assert.deepEqual(acts(shape([1, 0, 0, 0]), 60), ['', false]);
});
test('a finger circle turns the volume, clockwise for louder, and a still or shaking finger does not', async () => {
  const { Gestures } = await import('../src/ui/hands.js');
  const steps = (path) => { const g = new Gestures(); let n = 0; for (let i = 0; i < 90; i++) n += g.read(shape([1, 0, 0, 0], { tip: path(i) }), 1.33, i * 33).turn; return n; };
  const round = (dir) => (i) => ({ x: 0.44 - 0.05 * Math.cos(dir * i * 0.3), y: 0.25 + 0.06 * Math.sin(dir * i * 0.3) }); // the picture is mirrored
  assert.ok(steps(round(1)) > 15, `${steps(round(1))}`); assert.ok(steps(round(-1)) < -15);
  assert.equal(steps((i) => ({ x: 0.44 + (i % 3) * 0.003, y: 0.3 })), 0); assert.equal(steps((i) => ({ x: 0.44 + (i % 2 ? 0.05 : -0.05), y: 0.3 })), 0);
});
test('two fists stretch a window, and either hand can lead', async () => {
  const { Pair } = await import('../src/ui/hands.js'); const p = new Pair(); let r;
  for (let i = 0; i < 6; i++) r = p.read([shape(O, { x: 0.7 }), shape(O, { x: 0.3 })], 1.33, i * 33); assert.ok(r && !r.grab && !r.two);
  for (let i = 6; i < 12; i++) r = p.read([shape(O, { x: 0.7 }), shape(F, { x: 0.3 })], 1.33, i * 33); assert.ok(r.grab && !r.two && r.x > 0.5, 'the hand that grabs leads');
  for (let i = 12; i < 18; i++) r = p.read(i % 2 ? [shape(F, { x: 0.3 }), shape(F, { x: 0.7 })] : [shape(F, { x: 0.7 }), shape(F, { x: 0.3 })], 1.33, i * 33); assert.ok(r.two && r.x > 0.5 && r.two.x < 0.5, 'the camera may list them in any order');
  for (let i = 18; i < 24; i++) r = p.read([shape(F, { x: 0.3 }), shape(O, { x: 0.7 })], 1.33, i * 33); assert.ok(r.grab && !r.two);
  const pc = fakePc([doc]), m = new Mover({ pc, screens: () => TWO }); m.grab(500, 400); m.stretch({ x: 400, y: 400 }, { x: 600, y: 400 }); assert.equal(Math.round(pc.win[0].w), 800);
  m.stretch({ x: 350, y: 400 }, { x: 650, y: 400 }); assert.equal(Math.round(pc.win[0].w), 1200); assert.equal(Math.round(pc.win[0].h), 900); assert.equal(Math.round(pc.win[0].x + 600), 500);
  m.stretch({ x: 100, y: 400 }, { x: 1500, y: 400 }); assert.ok(pc.win[0].w <= 1920 && pc.win[0].h <= 1040); m.stretch({ x: 490, y: 400 }, { x: 510, y: 400 }); assert.ok(pc.win[0].w >= 320);
  const w = { ...pc.win[0] }; m.relax(510, 400); m.drag(510, 400); assert.equal(Math.round(pc.win[0].x), Math.round(w.x));
});
