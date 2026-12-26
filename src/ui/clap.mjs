// Hears a clap: a sudden, bright crack that dies away at once. Works on loudness alone and never keeps or sends any sound.
const RATE = 16000, F = 64, FRAME = F / RATE * 1000; // each frame is 4 ms
const dB = (x) => 10 * Math.log10(x), LONG = 150, AFTER = 50, BEFORE = 28;

const mean = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i]; return s / (to - from); };

/** A high-pass filter: lets through what's above fc. */
function above(fc) {
  const w = 2 * Math.PI * fc / RATE, c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, n = 1 + a, b0 = (1 + c) / 2 / n, b1 = -(1 + c) / n, a1 = -2 * c / n, a2 = (1 - a) / n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

export class Claps {
  /** onClap runs when you've clapped, with how loud it was. level: how loud your claps are, once it has learned. */
  constructor(onClap, level = 0) { this.onClap = onClap; this.level = level; this.bright = above(800); this.hiss = above(4000); this.reset(); }
  reset() { this.all = []; this.mid = []; this.top = []; this.n = 0; this.sum = [0, 0, 0]; this.k = 0; this.hope = null; this.rest = 0; this.bumps = []; }
  push(block) {
    for (const x of block) {
      const m = this.bright(x), t = this.hiss(x); this.sum[0] += x * x; this.sum[1] += m * m; this.sum[2] += t * t;
      if (++this.k === F) { this.all.push(this.sum[0] / F + 1e-10); this.mid.push(this.sum[1] / F + 1e-10); this.top.push(this.sum[2] / F + 1e-10); this.sum = [0, 0, 0]; this.k = 0; this.n++; if (this.all.length > LONG) { this.all.shift(); this.mid.shift(); this.top.shift(); this.look(); } }
    }
  }
  /** Checks one moment, a fifth of a second late, so it can see how the sound died away. */
  look() {
    const m = this.mid, p = LONG - 1 - AFTER, P = m[p], now = this.n * FRAME;
    if (this.hope) { // talking carries on after a loud start, and a clap doesn't
      if (m[LONG - 1] > this.hope.P / 25) this.hope.busy++;
      if (now >= this.hope.at) { const { P: loud, busy } = this.hope; this.hope = null; if (busy <= 14) { this.rest = now + 1000; this.onClap(loud); } }
    }
    const least = this.level ? Math.max(6e-5, this.level / 8) : 2e-4; if (P < least / 20) return; for (let i = p - 5; i <= p + 5; i++) if (m[i] > P || (i < p && m[i] === P)) return; // only the loudest frame of a bump
    if (mean(m, p - BEFORE, p - 6) > P / 12) return;
    this.bumps = this.bumps.filter((t) => now - t < 1500); this.bumps.push(now);
    if (P < least || !this.check(P, p) || now < this.rest || this.hope || this.bumps.length > 2) return; // typing and music come in runs
    let before = 0; for (let i = 0; i < p - 20; i++) if (m[i] > P / 40) before++;
    if (before > 8) return;
    this.hope = { P, busy: 0, at: now + 150 };
  }
  /** Is this bump shaped like a clap? Knocks are dull, keys are thin and hissy, words last. */
  check(P, p) {
    const m = this.mid, all = mean(this.all, p - 2, p + 12), fall = (a, b) => dB(mean(m, p + a, p + b) / P); let wide = 0; for (let i = p - 3; i < p + 40; i++) if (m[i] > P / 16) wide++;
    const f = this.f = { P: dB(P), calm: dB(mean(m, p - BEFORE, p - 6) / P), wide, bright: mean(m, p - 2, p + 12) / all, hiss: mean(this.top, p - 2, p + 12) / all, d30: fall(6, 10), d80: fall(16, 26), d180: fall(36, 50) };
    return f.wide >= 2 && f.wide <= 30 && f.bright > 0.38 && f.hiss < 0.5 && f.d30 > -34 && f.d30 < -2.5 && f.d80 < -7 && f.d180 < -8;
  }
}
