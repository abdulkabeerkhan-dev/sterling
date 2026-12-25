// Cuts sound into sentences, and packs each one as a WAV file. The window and phone calls both use it.
export function wav(chunks, rate = 16000) {
  const n = chunks.reduce((a, c) => a + c.length, 0), v = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (at, t) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  let at = 44;
  for (const c of chunks) for (const x of c) { v.setInt16(at, Math.max(-1, Math.min(1, x)) * 32767, true); at += 2; }
  return new Uint8Array(v.buffer);
}

const MS = 32; // one block

/** Decides where speech starts and stops from loudness, and learns how loud the room is. */
export class Cutter {
  constructor({ onStart, onDone, onNothing }) { Object.assign(this, { onStart, onDone, onNothing }); this.floor = 0.004; this.reset(); }
  reset() { this.before = []; this.kept = null; this.loud = 0; this.quiet = 0; this.waited = 0; this.voiced = 0; }
  push(block, { patience = 0 } = {}) {
    let sum = 0; for (const x of block) sum += x * x;
    const level = Math.sqrt(sum / block.length), speech = level > Math.max(0.010, this.floor * 3);
    if (!this.kept) {
      this.floor += (Math.min(level, 0.05) - this.floor) * (level < this.floor ? 0.2 : 0.01);
      this.before.push(block); if (this.before.length > 14) this.before.shift(); // keeps the first syllable
      this.loud = speech ? this.loud + 1 : Math.max(0, this.loud - 1);
      this.waited += MS;
      if (this.loud >= 4) { this.kept = this.before; this.before = []; this.quiet = 0; this.voiced = 4; this.onStart?.(); } else if (patience && this.waited > patience) { this.reset(); this.onNothing?.(); }
      return level;
    }
    this.kept.push(block);
    if (speech) { this.quiet = 0; this.voiced++; } else this.quiet += MS;
    if (this.quiet > 900 || this.kept.length * MS > 25000) this.finish();
    return level;
  }
  finish() { const k = this.kept, enough = this.voiced * MS > 220; this.reset(); if (k && enough) this.onDone?.(wav(k)); else this.onNothing?.(); }
}
