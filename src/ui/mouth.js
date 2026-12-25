// Speaks a reply piece by piece. It fetches the next piece while the current one plays.
export class Mouth {
  constructor({ fetchVoice, onPiece, onTrouble }) { Object.assign(this, { fetchVoice, onPiece, onTrouble }); this.run = 0; this.fake = 0; }
  get level() {
    if (this.fake) { this.fake *= 0.93; return this.fake * (0.7 + 0.3 * Math.sin(performance.now() / 45)); }
    if (!this.ears || !this.source) return 0;
    this.ears.getFloatTimeDomainData(this.buf); let s = 0; for (const x of this.buf) s += x * x; return Math.min(1, Math.sqrt(s / this.buf.length) * 4.5);
  }
  setup() { if (this.ctx) return; this.ctx = new AudioContext(); this.ears = this.ctx.createAnalyser(); this.ears.fftSize = 1024; this.buf = new Float32Array(1024); this.ears.connect(this.ctx.destination); }
  /** pieces: [{ text, topic }]. Resolves true when all is said, false if stopped. */
  async speak(pieces) {
    this.stop(); this.setup(); const run = this.run; let own = false;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const get = (p) => p && !own ? this.fetchVoice(p.text).then((b) => (b ? this.ctx.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) : null)).catch((e) => ({ trouble: e.message })) : Promise.resolve(null);
    let next = get(pieces[0]);
    for (let i = 0; i < pieces.length; i++) {
      let audio = await next; next = get(pieces[i + 1]);
      if (run !== this.run) return false;
      if (audio?.trouble) { if (!own) this.onTrouble(audio.trouble); own = true; audio = null; }
      this.onPiece(pieces[i], i);
      if (audio) await this.play(audio); else await this.system(pieces[i].text);
      if (run !== this.run) return false;
    }
    return true;
  }
  play(audio) { return new Promise((ok) => { const s = this.ctx.createBufferSource(); s.buffer = audio; s.connect(this.ears); s.onended = () => { if (this.source === s) this.source = null; ok(); }; this.source = s; this.done = ok; s.start(); }); }
  async system(text) {
    const read = 350 + text.split(/\s+/).length * 330;
    const all = window.speechSynthesis?.getVoices() || [];
    if (!all.length) await new Promise((r) => setTimeout(r, 150));
    const list = window.speechSynthesis?.getVoices() || [];
    const best = ['George', 'Ryan', 'Hazel', 'David'].map((n) => list.find((v) => v.name.includes(n) && v.lang.startsWith('en'))).find(Boolean) || list.find((v) => v.lang.startsWith('en'));
    await new Promise((ok) => {
      this.done = ok; this.fake = 0.6;
      if (!best) { const pulse = setInterval(() => { this.fake = 0.35 + Math.random() * 0.55; }, 210); setTimeout(() => { clearInterval(pulse); ok(); }, read); return; }
      const u = this.words = new SpeechSynthesisUtterance(text); u.voice = best; u.rate = 1.05;
      u.onboundary = () => { this.fake = 0.45 + Math.random() * 0.45; }; u.onend = u.onerror = () => ok();
      setTimeout(ok, read * 2 + 4000); // some voices never report the end
      speechSynthesis.speak(u);
    });
    this.fake = 0;
  }
  stop() { this.run++; this.fake = 0; try { this.source?.stop(); } catch { /* already over */ } this.source = null; window.speechSynthesis?.cancel(); this.done?.(); this.done = null; }
}
