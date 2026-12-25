'use strict';
// Two callers, a stand-in Telegram between them, and real sound over a real encrypted connection.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const big = require('big-integer');
const { Api } = require('telegram');
const { Caller, RATE } = require('../src/calls/caller');

const P = Buffer.from('C71CAEB9C6B1C9048E6C522F70F13F73980D40238E3E21C14934D037563D930F48198A0AA7C14058229493D22530F4DBFA336F6E0AC925139543AED44CCE7C3720FD51F69458705AC68CD4FE6B6B13ABDC9746512969328454F18FAF8C595F642477FE96BB2A941D5BCD1D4AC8CC49880708FA9B378E3C4F3A9060BEE67CF9A4A4A695811051907E162753B56B0F6B410DBA74D8A84B2A14B3144E0EF1284754FD17ED950D5965B4B9DD46582DB1178D169C6BC465B0D6FF9CA3928FEF5B9AE4E418FC15E83EBEA0F87FA9FF5EED70050DED2849F47BF959D956850CE929851F0D8115F635B105EE2E4E15D04B2454BF6F4FADF034B10403119CD8E3B92FCC5B', 'hex');

function telegram() {
  const users = {}; let call = null;
  const base = () => ({ id: big(77), accessHash: big(88), date: 1, adminId: big(call.from), participantId: big(call.to) });
  const tell = (id, u) => setTimeout(() => users[id]?.update(u), 5);
  const phone = (id, phoneCall) => tell(id, new Api.UpdatePhoneCall({ phoneCall }));
  const invoke = (me) => async (r) => {
    const other = () => (me === call.from ? call.to : call.from);
    switch (r.className) {
      case 'messages.GetDhConfig': return { g: 3, p: P, random: crypto.randomBytes(256) };
      case 'phone.RequestCall': call = { from: me, to: Number(r.userId.userId) }; phone(call.to, new Api.PhoneCallRequested({ ...base(), gAHash: r.gAHash, protocol: r.protocol })); return { phoneCall: new Api.PhoneCallWaiting({ ...base(), protocol: r.protocol }) };
      case 'phone.AcceptCall': phone(call.from, new Api.PhoneCallAccepted({ ...base(), gB: r.gB, protocol: r.protocol })); return {};
      case 'phone.ConfirmCall': { const done = new Api.PhoneCall({ ...base(), p2pAllowed: true, gAOrB: r.gA, keyFingerprint: r.keyFingerprint, protocol: r.protocol, connections: [], startDate: 1 }); phone(call.to, done); return { phoneCall: done }; }
      case 'phone.SendSignalingData': tell(other(), new Api.UpdatePhoneCallSignalingData({ phoneCallId: big(77), data: r.data })); return true;
      case 'phone.DiscardCall': phone(other(), new Api.PhoneCallDiscarded({ id: big(77), reason: r.reason })); return true;
      default: return true;
    }
  };
  const user = (id, owner, opts = {}) => { const got = { sound: [], ended: null }; let up; got.up = new Promise((r) => { up = r; }); const c = users[id] = new Caller({ invoke: invoke(id), owner, ...opts, on: { ringing() {}, connected: up, sound: (b) => got.sound.push(b), ended: (w) => { got.ended = w; } } }); return [c, got]; };
  return user;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tone = (hz, s) => { const b = Buffer.alloc(RATE * s * 2); for (let i = 0; i < RATE * s; i++) b.writeInt16LE(Math.sin(2 * Math.PI * hz * i / RATE) * 12000, i * 2); return b; };
/** How much of this pitch is in the sound, 0 to 1. */
const has = (chunks, hz) => { const b = Buffer.concat(chunks), n = b.length >> 1; let re = 0, im = 0, e = 1; for (let i = 0; i < n; i++) { const x = b.readInt16LE(i * 2), a = 2 * Math.PI * hz * i / RATE; re += x * Math.cos(a); im += x * Math.sin(a); e += x * x; } return Math.sqrt(2 * (re * re + im * im) / n / e); };

test('a call connects, sound goes both ways, and hanging up ends it', { timeout: 30000 }, async () => {
  const user = telegram(), [a, ga] = user(1, 2), [b, gb] = user(2, 1);
  await a.dial({ id: '2', accessHash: '5' });
  await Promise.race([Promise.all([ga.up, gb.up]), wait(15000).then(() => { throw new Error('never connected'); })]);
  a.play(tone(440, 2)); b.play(tone(880, 2)); await wait(2600);
  assert.ok(gb.sound.length > 100, `heard ${gb.sound.length}`); assert.ok(has(gb.sound.slice(40, 160), 440) > 0.6, `440: ${has(gb.sound.slice(40, 160), 440)}`); assert.ok(has(ga.sound.slice(40, 160), 880) > 0.6);
  a.hangUp(); await wait(100); assert.equal(ga.ended, 'done'); assert.equal(gb.ended, 'hung-up'); assert.equal(b.busy, false);
});
test('a stranger gets hung up on', { timeout: 9000 }, async () => {
  const user = telegram(), [a, ga] = user(3, 2), [b] = user(2, 1);
  await a.dial({ id: '2', accessHash: '5' }); await wait(200); assert.equal(ga.ended, 'declined'); assert.equal(b.busy, false);
});
test('nobody answers', { timeout: 9000 }, async () => { const user = telegram(), [a, ga] = user(1, 2, { ring: 300 }); await a.dial({ id: '9', accessHash: '5' }); await wait(500); assert.equal(ga.ended, 'no-answer'); });
