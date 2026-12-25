'use strict';
// A private Telegram bot. It answers one person: whoever typed the code shown on this computer.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { FriendlyError } = require('./brain/providers');

const API = 'https://api.telegram.org';
const MAX_SEND = 50 * 1024 * 1024, STALE = 5 * 60;
const newCode = () => { const set = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.randomBytes(8), (b) => set[b % set.length]).join(''); };

class Telegram {
  /** onMessage({ text, voice }) handles one request from the owner. onPaired(owner) saves who that is. */
  constructor({ token, owner, onMessage, onPaired, onStatus, fetchFn = fetch }) {
    Object.assign(this, { token, owner, onMessage, onPaired, onStatus, fetchFn });
    this.stopper = new AbortController(); this.code = null; this.queue = Promise.resolve(); this.waiting = 0;
  }

  async call(method, body, { ms = 30e3 } = {}) {
    for (let tries = 0; ; tries++) {
      let res;
      const form = body instanceof FormData;
      try { res = await this.fetchFn(`${API}/bot${this.token}/${method}`, { method: 'POST', ...(form ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }), signal: AbortSignal.any([this.stopper.signal, AbortSignal.timeout(ms)]) }); } catch { throw Object.assign(new FriendlyError("I can't reach Telegram. Check your internet."), { net: true }); }
      const d = await res.json().catch(() => ({}));
      if (d.ok) return d.result;
      if (res.status === 429 && tries < 3) { await new Promise((r) => setTimeout(r, Math.min(60, d.parameters?.retry_after || 3) * 1000)); continue; }
      if (res.status === 401 || res.status === 404) throw Object.assign(new FriendlyError("Telegram didn't accept that token. Copy it again from BotFather."), { dead: true });
      if (res.status === 409) throw Object.assign(new FriendlyError('Something else is using this bot. Close the other copy of Sterling.'), { clash: true });
      throw new FriendlyError(`Telegram had a problem (${res.status}). ${String(d.description || '').slice(0, 120)}`);
    }
  }

  async check() { const m = await this.call('getMe'); this.name = m.username; return m; }

  /** A one-time code. It dies after ten minutes, or after five wrong tries. */
  pair() { this.code = { value: newCode(), until: Date.now() + 10 * 6e4, tries: 0 }; return this.code.value; }

  start() { this.loop(); }
  stop() { this.stopper.abort(); }

  async loop() {
    let offset = 0, fails = 0;
    while (!this.stopper.signal.aborted) {
      try {
        if (!this.name) await this.check();
        const list = await this.call('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] }, { ms: 65e3 });
        if (fails) this.onStatus?.('on'); fails = 0;
        for (const u of list) { offset = u.update_id + 1; if (u.message) this.take(u.message); }
      } catch (e) {
        if (this.stopper.signal.aborted) return;
        fails++; this.onStatus?.(e.dead ? 'dead' : 'off', e.message);
        if (e.dead) return;
        await new Promise((r) => { const t = setTimeout(r, Math.min(60, 2 ** fails) * 1000); this.stopper.signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
      }
    }
  }

  take(m) {
    if (m.chat?.type !== 'private' || !m.from || m.from.is_bot || m.from.id !== m.chat.id) return; // no groups
    if (this.owner !== m.from.id) return this.tryPair(m);
    if (Date.now() / 1000 - m.date > STALE) { if (!this.toldStale) { this.toldStale = true; this.say("I was offline when you sent that. Ask me again if you still need it.").catch(() => {}); } return; }
    if (this.waiting >= 5) return;
    this.waiting++;
    this.queue = this.queue.then(() => this.handle(m)).catch((e) => console.error('Phone:', e.message)).finally(() => { this.waiting--; });
  }

  tryPair(m) {
    const c = this.code, said = String(m.text || '').replace(/^\/start\s*/i, '').replace(/[\s-]/g, '').toUpperCase();
    if (!c || !said || Date.now() > c.until) return; // strangers get silence
    const a = Buffer.from(said.padEnd(16).slice(0, 16)), b = Buffer.from(c.value.padEnd(16));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) { this.code = null; this.owner = m.from.id; this.onPaired({ id: m.from.id, name: m.from.first_name || 'you' }); return; }
    if (++c.tries >= 5) { this.code = null; this.onStatus?.('code-gone'); }
  }

  async handle(m) {
    const typing = () => this.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    typing(); const t = setInterval(typing, 4500);
    try {
      if (m.voice || m.audio) {
        const v = m.voice || m.audio;
        if ((v.duration || 0) > 120 || (v.file_size || 0) > 8e6) return await this.say('Keep voice notes under two minutes, please.');
        return await this.onMessage({ voice: await this.fetchFile(v.file_id) });
      }
      const text = String(m.text || '').trim().slice(0, 2000);
      if (/^\/(start|help)\b/i.test(text)) return await this.say('Ask me anything, by text or voice note. Try "Send me the pitch deck" or "What\'s on today?"');
      if (!text) return await this.say("I can read messages and hear voice notes. I can't take files yet.");
      return await this.onMessage({ text });
    } catch (e) { if (!(e instanceof FriendlyError)) console.error(e); await this.say(e instanceof FriendlyError ? e.message : 'Something went wrong there. Try that again.').catch(() => {}); } finally { clearInterval(t); }
  }

  async fetchFile(id) {
    const f = await this.call('getFile', { file_id: id });
    const res = await this.fetchFn(`${API}/file/bot${this.token}/${f.file_path}`, { signal: AbortSignal.timeout(30e3) }).catch(() => null);
    if (!res?.ok) throw new FriendlyError("I couldn't download that voice note. Send it again.");
    return new Uint8Array(await res.arrayBuffer());
  }

  say(text) { return this.call('sendMessage', { chat_id: this.owner, text: String(text).slice(0, 4000), link_preview_options: { is_disabled: true } }); }

  sendVoice(mp3) { const f = new FormData(); f.set('chat_id', String(this.owner)); f.set('voice', new Blob([mp3], { type: 'audio/mpeg' }), 'sterling.mp3'); return this.call('sendVoice', f, { ms: 60e3 }); }

  async sendFile(file) {
    const { size } = await fs.promises.stat(file);
    if (size > MAX_SEND) throw new FriendlyError(`That file is ${Math.round(size / 1048576)} MB. Telegram lets me send up to 50.`);
    if (!size) throw new FriendlyError('That file is empty.');
    let blob;
    try { blob = await fs.openAsBlob(file); await blob.slice(0, 1).arrayBuffer(); } catch { throw new FriendlyError("I can't open that file. Close it on the laptop, then ask again."); }
    const f = new FormData(); f.set('chat_id', String(this.owner)); f.set('document', blob, path.basename(file));
    await this.call('sendDocument', f, { ms: 10 * 6e4 });
  }
}

module.exports = { Telegram };
