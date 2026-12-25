'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const files = require('../src/sources/files');
const { Telegram } = require('../src/telegram');
const { makeTools } = require('../src/brain/tools');
const demo = require('../src/brain/practice');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));
const put = (p, age = 0, body = 'x') => { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); const t = new Date(Date.now() - age * 864e5); fs.utimesSync(f, t, t); return f; };
put('docs/Brightside Invoice Nov.pdf', 30); put('docs/Brightside-Invoice-Dec.pdf', 1); put('docs/PitchDeck_final.pptx', 5); put('docs/holiday.jpg', 2); put('docs/passwords.xlsx'); put('docs/.env'); put('docs/node_modules/invoice.pdf'); put('docs/id_rsa'); put('private/invoice secret.pdf');
const docs = path.join(root, 'docs');
const names = async (q) => (await files.find([docs], q)).files.map((f) => f.name);

test('finds files the way people ask, newest first', async () => {
  assert.deepEqual(await names('the latest brightside invoice'), ['Brightside-Invoice-Dec.pdf', 'Brightside Invoice Nov.pdf']);
  assert.equal((await names('pitch deck'))[0], 'PitchDeck_final.pptx');
  assert.deepEqual(await names('photo'), ['holiday.jpg']);
  assert.deepEqual(await names('zebra'), []);
});
test('passwords, keys and hidden files never show up', async () => {
  const all = await names(''); assert.equal(all.length, 4);
  for (const q of ['passwords', 'env', 'id_rsa']) assert.deepEqual(await names(q), []);
});
test('only files truly inside a shared folder can leave', async () => {
  const link = path.join(docs, 'sneaky.pdf'); fs.symlinkSync(path.join(root, 'private/invoice secret.pdf'), link);
  assert.equal(await files.allowed(path.join(docs, 'holiday.jpg'), [docs]), true);
  for (const f of [link, path.join(docs, '../private/invoice secret.pdf'), path.join(docs, 'passwords.xlsx'), path.join(docs, 'node_modules/invoice.pdf'), docs]) assert.equal(await files.allowed(f, [docs]), false, f);
});

function fake() {
  const sent = [], inbox = [];
  const fetchFn = async (url, o) => {
    const method = String(url).split('/').pop();
    const ok = (result) => new Response(JSON.stringify({ ok: true, result }));
    if (method === 'getUpdates') { await new Promise((r) => setTimeout(r, 5)); if (o.signal.aborted) throw new Error('x'); return ok(inbox.splice(0)); }
    if (method !== 'sendChatAction') sent.push([method, o.body instanceof FormData ? Object.fromEntries(o.body) : JSON.parse(o.body)]);
    return ok({ username: 'sam_sterling_bot' });
  };
  let n = 0;
  return { sent, fetchFn, from: (id, text, extra = {}) => inbox.push({ update_id: ++n, message: { from: { id, first_name: 'Sam' }, chat: { id, type: 'private' }, date: Date.now() / 1000, text, ...extra } }) };
}
const soon = () => new Promise((r) => setTimeout(r, 60));

test('the bot ignores strangers, pairs once with the code, then answers only its owner', async () => {
  const f = fake(), got = [], paired = [];
  const b = new Telegram({ token: 't', owner: null, fetchFn: f.fetchFn, onMessage: async (m) => { got.push(m.text); }, onPaired: (w) => paired.push(w), onStatus() {} });
  b.start(); f.from(9, 'send me everything'); await soon();
  const code = b.pair(); f.from(9, 'AAAABBBB'); await soon(); assert.equal(paired.length, 0);
  f.from(1, `${code.slice(0, 4)} ${code.slice(4).toLowerCase()}`); await soon(); assert.deepEqual(paired, [{ id: 1, name: 'Sam' }]);
  f.from(9, code); f.from(9, 'hello'); f.from(1, 'group', { chat: { id: -5, type: 'group' } }); f.from(1, 'hi'); f.from(1, 'old', { date: Date.now() / 1000 - 4000 }); await soon();
  b.stop(); assert.deepEqual(got, ['hi']); assert.equal(f.sent.filter(([m]) => m === 'sendMessage').length, 1); assert.equal(f.sent.at(-1)[1].chat_id, 1);
});
test('five wrong codes kill the code', async () => {
  const f = fake(), paired = []; const b = new Telegram({ token: 't', owner: null, fetchFn: f.fetchFn, onPaired: (w) => paired.push(w), onStatus() {} });
  b.start(); const code = b.pair(); for (let i = 0; i < 5; i++) f.from(9, `WRONG${i}`); f.from(9, code); await soon(); b.stop(); assert.equal(paired.length, 0);
});
test('sends the file itself, to the owner', async () => {
  const f = fake(); const b = new Telegram({ token: 't', owner: 1, fetchFn: f.fetchFn }); await b.sendFile(path.join(docs, 'holiday.jpg'));
  assert.equal(f.sent[0][0], 'sendDocument'); assert.equal(f.sent[0][1].chat_id, '1'); assert.equal(f.sent[0][1].document.name, 'holiday.jpg'); assert.equal(await f.sent[0][1].document.text(), 'x');
});
test('phone tools: find, then send by id, and nothing else gets through', async () => {
  const out = []; const t = makeTools({ sources: demo.sources(), desk: {}, show() {}, confirm: async () => false, onBriefing() {}, only: ['find_files', 'send_to_phone'], phone: { find: async (q) => { const r = await files.find([docs], q); return { ...r, files: r.files.map((f) => ({ ...f, folder: 'docs' })) }; }, send: async (p) => out.push(path.basename(p)) } });
  assert.deepEqual(t.defs.map((d) => d.name), ['find_files', 'send_to_phone']);
  assert.ok((await t.call('send_to_phone', { id: 1 })).error);
  const r = JSON.parse((await t.call('find_files', { search: 'pitch deck' })).text); assert.ok(!JSON.stringify(r).includes(root));
  await t.call('send_to_phone', { id: 1 }); assert.deepEqual(out, ['PitchDeck_final.pptx']); assert.ok((await t.call('open_website', { address: 'https://a.com' })).error);
});
