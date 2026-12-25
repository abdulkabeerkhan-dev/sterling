'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { eventsIn, cleanLink } = require('../src/sources/calendar');
const { readFeed, weather } = require('../src/sources/web');
const { match } = require('../src/sources/apps');
const { pieces, called, nothing, eleven, voices } = require('../src/voice');
const { Assistant, briefing, spoken, split } = require('../src/brain/assistant');
const { makeTools } = require('../src/brain/tools');
const { connect } = require('../src/brain/providers');
const demo = require('../src/brain/practice');

const me = { name: 'Sterling', user: 'Sam', call: 'boss', place: 'Leeds', facts: [] };
const ics = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\n${body.trim().replace(/\n/g, '\r\n')}\r\nEND:VCALENDAR`;
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const desk = (over = {}) => { const log = []; return { log, open: async (u) => { log.push(u); }, compose: async (m) => { log.push(m); }, openApp: async () => null, remind: (at, text) => ({ at, text }), todo: () => ['one'], remember: () => {}, ...over }; };

test('calendar: repeats, a moved one, a cancelled one and an all-day event', () => {
  const text = ics(`BEGIN:VEVENT
UID:a
SUMMARY:Stand-up
DTSTART:20261201T093000Z
DTEND:20261201T094500Z
RRULE:FREQ=DAILY
EXDATE:20261224T093000Z
END:VEVENT
BEGIN:VEVENT
UID:a
RECURRENCE-ID:20261225T093000Z
SUMMARY:Stand-up, later
DTSTART:20261225T110000Z
DTEND:20261225T111500Z
END:VEVENT
BEGIN:VEVENT
UID:b
SUMMARY:Off
STATUS:CANCELLED
DTSTART:20261225T120000Z
DTEND:20261225T130000Z
END:VEVENT
BEGIN:VEVENT
UID:c
SUMMARY:Christmas
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
END:VEVENT`);
  const on = (d) => eventsIn(text, new Date(Date.UTC(2026, 11, d)), new Date(Date.UTC(2026, 11, d + 1))).map((e) => e.title);
  assert.deepEqual(on(25), ['Christmas', 'Stand-up, later']);
  assert.deepEqual(on(24), []);
  assert.deepEqual(on(26), ['Stand-up']);
});

test('calendar: keeps the time zone', () => {
  const [e] = eventsIn(ics(`BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:STANDARD
DTSTART:20261101T020000
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:z
SUMMARY:Call
DTSTART;TZID=America/New_York:20261225T090000
DTEND;TZID=America/New_York:20261225T100000
END:VEVENT`), new Date('2026-12-25T00:00Z'), new Date('2026-12-26T00:00Z'));
  assert.equal(e.start.toISOString(), '2026-12-25T14:00:00.000Z');
});

test('calendar links must be https', () => { assert.equal(cleanLink('webcal://a.com/x.ics'), 'https://a.com/x.ics'); assert.throws(() => cleanLink('file:///etc/passwd')); assert.throws(() => cleanLink('hello')); });

test('news feed is read as plain text', () => {
  assert.deepEqual(readFeed('<item><title><![CDATA[Tea &amp; cake]]></title><description>&lt;p&gt;Nice&lt;/p&gt;</description></item><item><title>Two</title></item>'), [{ title: 'Tea & cake', summary: 'Nice' }, { title: 'Two', summary: '' }]);
});

test('weather picks the right country and unit', async () => {
  const fetchFn = async (u) => json(String(u).includes('geocoding') ? { results: [{ name: 'Portland', country_code: 'US', country: 'United States', admin1: 'Oregon', latitude: 1, longitude: 2 }, { name: 'Portland', country_code: 'GB', country: 'United Kingdom', latitude: 3, longitude: 4 }] } : { current: { temperature_2m: 8.6, weather_code: 61, wind_speed_10m: 4 }, daily: { time: ['2026-12-25'], weather_code: [3], temperature_2m_max: [9], temperature_2m_min: [2], precipitation_probability_max: [40] } });
  const uk = await weather('Portland, UK', { fetchFn }), us = await weather('Portland', { fetchFn });
  assert.equal(uk.unit, 'C'); assert.equal(us.unit, 'F'); assert.equal(uk.now.sky, 'light rain'); assert.equal(uk.now.temp, 9);
});

test('finds programs by how people say them', () => {
  const list = ['Google Chrome', 'Word', 'WordPad', 'Visual Studio Code', 'Spotify'].map((name) => ({ name }));
  assert.equal(match('chrome', list).name, 'Google Chrome'); assert.equal(match('Microsoft Word', list).name, 'Word'); assert.equal(match('studio code', list).name, 'Visual Studio Code'); assert.equal(match('photoshop', list), null);
});

test('hears its name, near misses included', () => {
  assert.equal(called("Sterling, what's on today?", 'Sterling'), "what's on today?");
  assert.equal(called('Hey Starling open Spotify', 'Sterling'), 'open Spotify');
  assert.equal(called('Okay, sterling.', 'Sterling'), '');
  assert.equal(called('We were starting the car', 'Sterling'), null);
  assert.equal(called('I talked about the plan with Sterling', 'Sterling'), null);
  assert.ok(nothing('Thank you.')); assert.ok(!nothing('Thank Daniel for the slides'));
});

test('speech is cut into pieces, and nothing is lost', () => {
  const t = `Hello. You have 3.5 hours free. ${'This is a long sentence, with a comma, '.repeat(12)}and an end. Bye!`;
  for (const max of [190, 260]) { const p = pieces(t, max); assert.ok(p.every((x) => x.length <= max)); assert.equal(p.join(' ').replace(/\s+/g, ' '), t.replace(/\s+/g, ' ')); }
  assert.deepEqual(pieces('Fine'), ['Fine']);
});

test('spoken text has no markdown or links', () => { assert.equal(spoken('**Hi**\n- one https://x.com/a\n- two 🎉'), 'Hi one the link two'); });

test('ElevenLabs: right request, plain errors', async () => {
  let got; await eleven({ key: 'k', voice: 'v1', text: 'Hi', fetchFn: async (u, o) => { got = [u, o]; return new Response(new Uint8Array([1])); } });
  assert.match(got[0], /\/v1\/text-to-speech\/v1\/stream/); assert.equal(got[1].headers['xi-api-key'], 'k'); assert.equal(JSON.parse(got[1].body).model_id, 'eleven_flash_v2_5');
  await assert.rejects(eleven({ key: 'k', voice: 'v', text: 'x', fetchFn: async () => json({ detail: { status: 'quota_exceeded' } }, 401) }), /credits/);
  assert.equal((await voices('k', { fetchFn: async () => json({ detail: { status: 'missing_permissions' } }, 401) }))[0].name, 'George');
});

test('a real-shaped Groq exchange: tool call, result, spoken answer', async () => {
  const sent = [];
  const fetchFn = async (_u, o) => { const b = JSON.parse(o.body); sent.push(b); return json({ choices: [{ finish_reason: 'stop', message: b.messages.at(-1).role === 'tool' ? { role: 'assistant', content: 'You have **two** emails.' } : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'emails', arguments: '{}' } }] } }] }); };
  const shown = [];
  const tools = makeTools({ sources: demo.sources(), desk: desk(), show: (w) => shown.push(w), confirm: async () => false, onBriefing() {} });
  const a = new Assistant({ ai: connect({ id: 'groq', key: 'k', model: 'openai/gpt-oss-120b', fetchFn }), tools, me: () => me });
  assert.equal(await a.ask('Any email?'), 'You have two emails.');
  assert.deepEqual(shown, ['mail']); assert.equal(sent[1].messages.at(-1).tool_call_id, 'c1');
});

test('after reading an email, a website only opens with a yes', async () => {
  const d = desk(), asked = []; let yes = false;
  const t = makeTools({ sources: demo.sources(), desk: d, show() {}, confirm: async (q) => { asked.push(q); return yes; }, onBriefing() {} });
  await t.call('open_website', { address: 'https://bbc.co.uk' }); assert.equal(d.log.length, 1); assert.equal(asked.length, 0);
  await t.call('read_email', { id: 1 });
  await t.call('open_website', { address: 'https://bad.example/?q=secret' }); assert.equal(d.log.length, 1); assert.match(asked[0], /bad\.example/);
  yes = true; await t.call('open_website', { address: 'bbc.co.uk' }); assert.equal(d.log.length, 2);
  for (const address of ['file:///c:/x', 'javascript:alert(1)', 'ms-settings:']) assert.ok((await t.call('open_website', { address })).error);
  assert.ok((await t.call('write_email', { to: 'a@b.com,c@d.com', subject: 's', body: 'b' })).error);
  assert.ok((await t.call('constructor', {})).error);
});

test('a failed question leaves the memory of the chat clean', async () => {
  const a = new Assistant({ ai: { chat: async () => { throw new Error('x'); } }, tools: { defs: [] }, me: () => me });
  await assert.rejects(a.ask('hi')); assert.equal(a.log.length, 0);
});

test('briefing: skips what is not connected, owns up to what failed', async () => {
  const s = demo.sources(); s.has = { ...s.has, mail: false }; s.weather = async () => { throw new Error('down'); };
  const r = await briefing({ ai: demo.practice(() => me), sources: s, desk: desk(), me, show() {}, signal: null });
  assert.deepEqual(r.parts.map((p) => p.topic), ['hello', 'calendar', 'todo', 'news', 'note', 'close']); assert.match(r.parts[4].text, /weather/);
  assert.deepEqual(split('Just talk', ['hello']), [{ topic: 'hello', text: 'Just talk' }]);
});

test('a key that may not speak says exactly what to turn on', async () => { await assert.rejects(eleven({ key: 'k', voice: 'v', text: 'x', fetchFn: async () => json({ detail: { status: 'missing_permissions' } }, 401) }), /turn on Text to Speech/); });
