'use strict';
// Ears (Groq Whisper) and voices (ElevenLabs, Groq, or the computer's own).
const { FriendlyError } = require('./brain/providers');

const GEORGE = 'JBFqnCBsd6RMkjVDRZzb'; // an ElevenLabs default voice, British
const GROQ_VOICES = ['daniel', 'troy', 'austin', 'hannah', 'diana', 'autumn'];
const EL = 'https://api.elevenlabs.io', GROQ = 'https://api.groq.com/openai/v1';

const reach = async (what, fetchFn, url, opts) => { try { return await fetchFn(url, opts); } catch (e) { if (opts.signal?.aborted && e.name !== 'TimeoutError') throw new Error('stopped'); throw new FriendlyError(`I can't reach ${what}. Check your internet.`); } };
const timed = (signal, ms) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);

async function elevenError(res) {
  const d = (await res.json().catch(() => ({}))).detail || {};
  const status = String(d.status || d.code || ''), said = String(d.message || '');
  if (/quota/.test(status) || res.status === 402 && /credit|quota/i.test(said)) return new FriendlyError("You've used up this month's ElevenLabs voice credits.");
  if (/permission/.test(status)) return Object.assign(new FriendlyError("This key isn't allowed to speak. In ElevenLabs, edit the key and turn on Text to Speech and Voices, then paste it again."), { limited: true });
  if (res.status === 401) return new FriendlyError("ElevenLabs didn't accept your key. Paste it again in Settings.");
  if (res.status === 402 || res.status === 403) return new FriendlyError("Your ElevenLabs plan can't use that voice here. Pick another one in Settings.");
  if (res.status === 429) return new FriendlyError('ElevenLabs is busy right now.');
  return new FriendlyError(`ElevenLabs had a problem (${res.status}). ${said.slice(0, 120)}`);
}

/** The voices this account can use. A key without the voices permission still gets George. */
async function voices(key, { fetchFn = fetch } = {}) {
  const out = [];
  for (const type of ['default', 'non-default']) {
    const res = await reach('ElevenLabs', fetchFn, `${EL}/v2/voices?page_size=100&voice_type=${type}`, { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(15e3) });
    if (!res.ok) { const e = await elevenError(res); if (/** @type {any} */ (e).limited) return [{ id: GEORGE, name: 'George', about: 'British' }]; throw e; }
    for (const v of (await res.json()).voices || []) if (!out.some((x) => x.id === v.voice_id)) out.push({ id: v.voice_id, name: String(v.name).split(' - ')[0], about: [v.labels?.accent, v.labels?.gender].filter(Boolean).join(', ') });
  }
  return out;
}

async function eleven({ key, voice, text, signal, format = 'mp3_44100_128', fetchFn = fetch }) {
  const res = await reach('ElevenLabs', fetchFn, `${EL}/v1/text-to-speech/${encodeURIComponent(voice || GEORGE)}/stream?output_format=${format}`, {
    method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, signal: timed(signal, 30e3), body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }) });
  if (!res.ok) throw await elevenError(res);
  return new Uint8Array(await res.arrayBuffer());
}

async function groqVoice({ key, voice, text, signal, fetchFn = fetch }) {
  const res = await reach('Groq', fetchFn, `${GROQ}/audio/speech`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, signal: timed(signal, 30e3), body: JSON.stringify({ model: 'canopylabs/orpheus-v1-english', voice: GROQ_VOICES.includes(voice) ? voice : 'daniel', input: text, response_format: 'wav' }) });
  if (!res.ok) {
    const why = String((await res.json().catch(() => ({}))).error?.message || '');
    throw new FriendlyError(res.status === 429 ? "You've hit Groq's voice limit for now." : /terms/i.test(why) ? "Groq wants you to accept this voice's terms first. Open its page in the Groq console." : `Groq's voice had a problem (${res.status}).`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/** Any 16-bit mono sound to the 48 kHz that calls use. */
function to48k(pcm, rate) {
  const n = pcm.length >> 1, out = Buffer.alloc(Math.floor(n * 48000 / rate) * 2);
  for (let i = 0; i < out.length / 2; i++) { const x = i * rate / 48000, a = Math.floor(x), p = pcm.readInt16LE(a * 2), q = a + 1 < n ? pcm.readInt16LE(a * 2 + 2) : p; out.writeInt16LE(Math.round(p + (q - p) * (x - a)), i * 2); }
  return out;
}

/** Finds the sound inside a WAV file. */
function openWav(b) {
  let at = 12, rate = 24000, channels = 1;
  while (at + 8 <= b.length) {
    const id = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') { channels = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); }
    if (id === 'data') { const d = b.subarray(at + 8, Math.min(b.length, at + 8 + size)), n = d.length >> 1; if (channels === 1) return { rate, pcm: d.subarray(0, n * 2) }; const m = Buffer.alloc(Math.floor(n / channels) * 2); for (let i = 0; i < m.length / 2; i++) m.writeInt16LE(d.readInt16LE(i * channels * 2), i * 2); return { rate, pcm: m }; }
    at += 8 + size + (size & 1);
  }
  throw new FriendlyError("Groq's voice sent something I can't play.");
}

/** Splits a reply into pieces to speak. The first is short, so speech starts sooner. */
function pieces(text, max = 260) {
  const out = [];
  for (const s of String(text).trim().split(/(?<=[.!?]["')\]]*)\s+/)) {
    const last = out[out.length - 1];
    if (out.length && (last.length < 12 || (out.length > 1 && last.length + s.length < 140))) out[out.length - 1] += ` ${s}`; else out.push(s);
  }
  const cut = (s) => { if (s.length <= max) return [s]; const at = Math.max(s.lastIndexOf(', ', max - 1) + 1, 0) || s.lastIndexOf(' ', max) || max; return [s.slice(0, at), ...cut(s.slice(at))]; };
  return out.flatMap((s) => cut(s.trim())).map((s) => s.trim()).filter(Boolean);
}

async function hear({ key, wav, name, signal, fetchFn = fetch }) {
  const form = new FormData();
  form.set('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  form.set('model', 'whisper-large-v3-turbo'); form.set('language', 'en'); form.set('temperature', '0'); form.set('response_format', 'json');
  form.set('prompt', `${name}, what's on today?`);
  const res = await reach('Groq', fetchFn, `${GROQ}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: timed(signal, 25e3) });
  if (!res.ok) throw new FriendlyError(res.status === 401 ? "Groq didn't accept your key. Paste it again in Settings." : res.status === 429 ? "You've hit Groq's listening limit. Wait a minute, or type to me." : `Groq couldn't listen just now (${res.status}).`);
  return String((await res.json()).text || '').trim();
}

const distance = (a, b) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; };

/** Did they say the name near the start? Returns the words after it, or null. */
function called(text, name) {
  const words = String(text).split(/\s+/).filter(Boolean), n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const slack = n.length >= 5 ? 1 : 0;
  for (let i = 0; i < Math.min(4, words.length); i++) for (const two of [1, 2]) {
    if (i + two > words.length) continue;
    const w = words.slice(i, i + two).join('').toLowerCase().replace(/['’]s\b/, '').replace(/[^a-z0-9]/g, '');
    if (w && w[0] === n[0] && distance(w, n) <= (two === 1 ? slack : 0)) return words.slice(i + two).join(' ').replace(/^[,.!?\s]+/, '');
  }
  return null;
}

/** Whisper writes these when it hears a room and no words. */
const nothing = (text) => /^\W*$|^\W*(thank you( (so|very) much)?|thanks for watching|bye|you|\[?music\]?|\(.*\)|subtitles by.*)\W*$/i.test(text);

module.exports = { to48k, openWav, voices, eleven, groqVoice, hear, pieces, called, nothing, GROQ_VOICES };
