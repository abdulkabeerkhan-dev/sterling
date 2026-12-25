'use strict';
// Holds a spoken conversation over a call: hear a sentence, think, answer, and stop when interrupted.
const { pieces } = require('../voice');

class Conversation {
  /** line: { play(pcm), hush(), hangUp() }. hear(wav) gives words, ask(words, signal) an answer, say(text) 48 kHz sound. */
  constructor({ line, Cutter, hear, ask, say, show, max = 20 * 6e4, silence = 25e3 }) {
    Object.assign(this, { line, hear, ask, say, show, silence });
    this.state = 'listening'; this.turn = 0; this.ends = 0; this.over = false; this.ending = false; this.rest = Buffer.alloc(0); this.block = new Float32Array(512); this.at = 0; this.nudged = false; this.lastSpoke = Date.now();
    this.cut = new Cutter({ onDone: (wav) => { if (this.state === 'listening') this.take(wav); } });
    this.clock = setInterval(() => this.check(), 1000); this.limit = setTimeout(() => this.close("We've been talking a while, so I'll let you go. Call me back any time."), max);
  }

  set(state) { this.state = state; this.show({ state }); }

  /** 48 kHz sound from the phone. */
  sound(pcm) {
    if (this.over) return;
    const b = this.rest.length ? Buffer.concat([this.rest, pcm]) : pcm, n = Math.floor(b.length / 6);
    for (let i = 0; i < n; i++) {
      this.block[this.at++] = (b.readInt16LE(i * 6) + b.readInt16LE(i * 6 + 2) + b.readInt16LE(i * 6 + 4)) / 98304; // three samples make one at 16 kHz
      if (this.at < 512) continue;
      const level = this.cut.push(this.block); this.block = new Float32Array(512); this.at = 0;
      if (this.state === 'listening') this.show({ level });
      if (this.cut.kept) this.lastSpoke = Date.now();
      // A cough shouldn't stop the voice. A third of a second of speech should.
      if (this.state === 'speaking' && !this.ending && this.cut.kept && this.cut.voiced >= 11) { this.turn++; this.line.hush(); this.set('listening'); }
    }
    this.rest = Buffer.from(b.subarray(n * 6));
  }

  async take(wav) {
    const mine = ++this.turn; this.set('thinking');
    const wait = setTimeout(() => { if (mine === this.turn && !this.over) this.voice('One moment.', mine).catch(() => {}); }, 2200);
    try {
      const words = await this.hear(wav);
      if (mine !== this.turn || this.over) return;
      if (!words) return this.set('listening');
      this.nudged = false; this.show({ said: words });
      const answer = await this.ask(words);
      clearTimeout(wait);
      if (mine !== this.turn || this.over) return;
      await this.speak(answer);
    } catch (e) { clearTimeout(wait); if (mine === this.turn && !this.over) await this.speak(e.friendly || 'Sorry, something went wrong there. Say that again?').catch(() => this.hangUp()); } finally { clearTimeout(wait); }
  }

  /** Fetches and queues the sound. Resolves when it's all queued. */
  async voice(text, mine) {
    const list = pieces(text, 190); let next = list.length ? this.say(list[0]) : null;
    for (let i = 0; i < list.length; i++) {
      const pcm = await next; next = i + 1 < list.length ? this.say(list[i + 1]) : null; next?.catch(() => {});
      if (mine !== this.turn || this.over) return false;
      this.line.play(pcm); this.ends = Math.max(this.ends, Date.now()) + pcm.length / 96;
    }
    return true;
  }

  async speak(text) {
    const mine = ++this.turn; this.cut.reset(); this.set('speaking'); this.show({ reply: text });
    if (!(await this.voice(text, mine))) return;
    while (mine === this.turn && !this.over && Date.now() < this.ends + 150) await new Promise((r) => setTimeout(r, Math.min(200, Math.max(20, this.ends + 150 - Date.now()))));
    if (mine !== this.turn || this.over) return;
    this.lastSpoke = Date.now();
    if (this.ending) return this.hangUp();
    this.set('listening');
  }

  /** Says a last thing, then hangs up. */
  close(words) { if (this.over || this.ending) return; this.ending = true; this.speak(words).catch(() => this.hangUp()); }
  check() {
    if (this.state !== 'listening' || this.cut.kept || Date.now() - this.lastSpoke < this.silence) return;
    if (this.nudged) return this.close("I'll let you go. Bye for now.");
    this.nudged = true; this.speak('Are you still there?').catch(() => this.hangUp());
  }
  hangUp() { if (!this.over) this.line.hangUp(); }
  stop() { this.over = true; this.turn++; clearInterval(this.clock); clearTimeout(this.limit); }
}

module.exports = { Conversation };
