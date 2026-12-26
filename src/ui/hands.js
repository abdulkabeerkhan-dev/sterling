// Watches your hand through the camera. The picture stays inside this window and is never saved or sent.
export const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/** Signs you hold still for a moment, and what each one does. */
export const SIGNS = { peace: 'listen', three: 'play', horns: 'desktop', thumbUp: 'yes', thumbDown: 'no' };
const HOLD = 700, STEP = 0.7; // milliseconds, and how far round a circle one step of volume is

/** Reads gestures from 21 points on a hand. Kept apart from the camera so it can be tested. */
export class Gestures {
  constructor() { this.reset(); }
  reset() { this.grab = false; this.votes = 0; this.trail = []; this.rest = 0; this.p = null; this.since = 0; this.next = null; this.sign = null; this.from = 0; this.miss = 0; this.done = false; this.tip = null; this.way = null; this.round = 0; this.turning = false; }
  /** points: x and y from 0 to 1, across a camera picture of the given width/height. now: milliseconds. */
  read(points, shape, now) {
    const q = points.map((p) => ({ x: (1 - p.x) * shape, y: p.y, z: (p.z || 0) * shape })); // mirrored, so your right is right
    const palm = gap(q[0], q[9]) || 1e-6, folded = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, joint]) => gap(q[tip], q[0]) < gap(q[joint], q[0]) * 1.02);
    // A thumb standing clear of a closed hand is a thumbs up or down, not a grab. While you're holding a window, it's only a loose thumb.
    const [index, middle, ring, little] = folded, shut = index && [middle, ring, little].filter(Boolean).length >= 2, knuckles = [5, 9, 13, 17].map((i) => q[i].y);
    const thumb = !this.grab && shut && gap(q[4], q[5]) > palm * 0.55 ? (q[4].y < Math.min(...knuckles) - palm * 0.3 ? 'thumbUp' : q[4].y > Math.max(...knuckles) + palm * 0.3 ? 'thumbDown' : null) : null;
    const fist = shut && !thumb, sign = this.grab ? null : thumb || (!index && !middle && ring && little ? 'peace' : !index && !middle && !ring && little ? 'three' : !index && middle && ring && !little ? 'horns' : !index && middle && ring && little ? 'point' : null);
    const pinch = !sign && gap(q[4], q[8]) / palm < (this.grab ? 0.5 : 0.3) && !folded[1], open = folded.every((f) => !f) && !pinch;
    // It takes a few frames in a row to change its mind, so one bad reading doesn't drop your window.
    const want = fist || pinch; this.votes = want === this.grab ? 0 : this.votes + 1; if (this.votes >= (this.grab ? 4 : 3)) { this.grab = want; this.votes = 0; this.trail = []; }
    const mid = [0, 5, 9, 13, 17].reduce((a, i) => ({ x: a.x + q[i].x / 5, y: a.y + q[i].y / 5 }), { x: 0, y: 0 }); mid.x /= shape;
    // Slow hands get smoothed more, so the marker holds still when you do.
    if (this.p) { const v = Math.hypot(mid.x - this.p.x, mid.y - this.p.y), k = Math.min(1, 0.28 + v * 14); this.p = { x: this.p.x + (mid.x - this.p.x) * k, y: this.p.y + (mid.y - this.p.y) * k }; } else this.p = mid;
    let swipe = null;
    if (!open || this.grab) { this.trail = []; this.since = 0; this.next = null; } else {
      this.since ||= now; this.trail.push({ ...mid, now }); this.trail = this.trail.filter((s) => now - s.now < 320); const a = this.trail[0], dx = mid.x - a.x, dy = mid.y - a.y;
      // Raising or lowering your hand isn't a swipe. So it must be up for a moment first, and still be in view just after.
      if (this.next) { if (now - this.next.at > 130) { if (mid.y > 0.12 && mid.y < 0.86) swipe = this.next.way; this.next = null; this.rest = now + 1200; this.trail = []; } } else if (now > this.rest && now - this.since > 450 && now - a.now > 60) {
        const way = Math.abs(dx) > 0.3 && Math.abs(dx) > Math.abs(dy) * 1.6 ? (dx > 0 ? 'right' : 'left') : Math.abs(dy) > 0.3 && Math.abs(dy) > Math.abs(dx) * 1.6 ? (dy > 0 ? 'down' : 'up') : null;
        if (way) this.next = { way, at: now };
      }
    }
    const act = this.hold(sign, mid, now), turn = this.circle(sign === 'point' && { x: q[8].x / palm, y: q[8].y / palm }, now);
    // The middle of the picture reaches every corner, so you never have to stretch.
    const span = (v, lo, hi) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return { x: span(this.p.x, 0.16, 0.84), y: span(this.p.y, 0.2, 0.78), grab: this.grab, open, swipe, sign: this.sign, held: this.sign && !this.done && SIGNS[this.sign] ? Math.min(1, (now - this.from) / HOLD) : 0, act, turn, turning: this.turning };
  }
  /** Fires once when a sign has been held still for long enough. */
  hold(sign, mid, now) {
    if (sign !== this.sign) { if (this.sign && ++this.miss < 4) return null; this.sign = sign; this.from = now; this.miss = 0; this.done = false; this.spot = mid; return null; }
    this.miss = 0; if (!sign || this.done || !SIGNS[sign]) return null;
    if (Math.hypot(mid.x - this.spot.x, mid.y - this.spot.y) > 0.09) { this.spot = mid; this.from = now; return null; }
    if (now - this.from < HOLD) return null; this.done = true; return SIGNS[sign];
  }
  /** Follows a fingertip drawing circles. Adds up how far it has turned, so a wobble cancels itself out. Clockwise is louder. */
  circle(tip, now) {
    if (!tip) { if (this.tip && now - this.tip.now > 250) { this.tip = this.way = null; this.round = 0; this.turning = false; } return 0; }
    if (!this.tip) { this.tip = { ...tip, now }; return 0; }
    const dx = tip.x - this.tip.x, dy = tip.y - this.tip.y, far = Math.hypot(dx, dy);
    if (far < 0.12) { if (now - this.tip.now > 450) { this.way = null; this.round = 0; this.turning = false; this.tip = { ...tip, now }; } return 0; }
    const way = Math.atan2(dy, dx); let by = this.way === null ? 0 : way - this.way; if (by > Math.PI) by -= 2 * Math.PI; if (by < -Math.PI) by += 2 * Math.PI;
    this.way = way; this.tip = { ...tip, now }; if (Math.abs(by) > 2.2) { this.round = 0; return 0; } // straight back on itself is a shake, not a turn
    this.round += by; if (!this.turning) { if (Math.abs(this.round) < 3.6) return 0; this.turning = true; this.round = 0; return 0; }
    const steps = Math.trunc(this.round / STEP); this.round -= steps * STEP; return steps;
  }
}

/** Follows up to two hands. The first one leads. The second only helps to stretch a window. */
export class Pair {
  constructor() { this.lead = new Gestures(); this.help = new Gestures(); this.reset(); }
  reset() { this.lead.reset(); this.help.reset(); this.a = this.b = null; this.seenA = this.seenB = 0; }
  /** hands: up to two lists of 21 points. Returns null when the leading hand is out of view. */
  read(hands, shape, now) {
    const near = (p, spot) => Math.hypot(p[9].x - spot.x, p[9].y - spot.y); let one = null, two = null;
    if (this.a && now - this.seenA > 600) { this.lead.reset(); this.a = null; } if (this.b && now - this.seenB > 400) { this.help.reset(); this.b = null; }
    if (hands.length === 2) { [one, two] = hands; const swap = this.a ? near(two, this.a) < near(one, this.a) : this.b ? near(one, this.b) < near(two, this.b) : false; if (swap) [one, two] = [two, one]; } else if (hands.length) { if (this.b && this.a && near(hands[0], this.b) < near(hands[0], this.a)) two = hands[0]; else one = hands[0]; }
    let h = null, other = null;
    if (two) { other = this.help.read(two, shape, now); this.b = { ...two[9] }; this.seenB = now; }
    if (one) { h = this.lead.read(one, shape, now); this.a = { ...one[9] }; this.seenA = now; } else { this.lead.next = null; if (this.help.grab && !this.lead.grab && other) { this.swap(); h = other; one = two; other = null; } }
    // Whichever hand grabs first takes the lead, so it doesn't matter which one you raised first.
    if (h && other && other.grab && !h.grab) { this.swap(); [h, other] = [other, h]; [one, two] = [two, one]; }
    if (h && other) { h.swipe = null; h.act = h.act || other.act; if (!h.held && other.held) { h.held = other.held; h.sign = other.sign; } if (!h.turning) { h.turn = other.turn; h.turning = other.turning; } if (h.grab && other.grab) h.two = { x: other.x, y: other.y }; }
    return h && { ...h, points: [one, two].filter(Boolean) };
  }
  swap() { [this.lead, this.help] = [this.help, this.lead]; [this.a, this.b] = [this.b, this.a]; [this.seenA, this.seenB] = [this.seenB, this.seenA]; }
}

export class Hands {
  constructor({ onHand, model }) { this.onHand = onHand; this.model = model; this.on = false; this.g = new Pair(); }
  async start() {
    const { FilesetResolver, HandLandmarker } = await import('../../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs');
    if (!this.finder) {
      const set = await FilesetResolver.forVisionTasks(new URL('../../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url).href), modelAssetBuffer = await this.model();
      this.make = (delegate) => HandLandmarker.createFromOptions(set, { baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.55, minHandPresenceConfidence: 0.6 });
      this.finder = await this.make('GPU').catch(() => { this.settled = true; return this.make('CPU'); });
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 } }, audio: false });
    this.video = Object.assign(document.createElement('video'), { srcObject: this.stream, muted: true, playsInline: true }); await this.video.play();
    this.stream.getVideoTracks()[0].onended = () => { if (this.on) { this.stop(); this.onHand(null, null, 'gone'); } };
    await this.pickFaster(); this.g.reset(); this.on = true; this.last = -1; this.look();
  }
  /** Some graphics chips are slower at this than the processor, so time both once. */
  async pickFaster() {
    if (this.settled) return; this.settled = true;
    const time = (f) => { let best = 1e9; const from = performance.now(); for (let i = 0; i < 5 && (i < 2 || performance.now() - from < 500); i++) { const a = performance.now(); f.detectForVideo(this.video, a); best = Math.min(best, performance.now() - a); } return best; };
    const gpu = time(this.finder); if (gpu < 22) return;
    const other = await this.make('CPU'), cpu = time(other); if (cpu < gpu) { this.finder.close(); this.finder = other; } else other.close();
  }
  look() {
    if (!this.on) return;
    const v = this.video, now = performance.now();
    if (v.currentTime !== this.last && v.videoWidth) {
      this.last = v.currentTime; let r = null; try { r = this.finder.detectForVideo(v, now); } catch (e) { console.warn(e); }
      const h = this.g.read(r?.landmarks || [], v.videoWidth / v.videoHeight, now); this.onHand(h, h?.points || null);
    }
    setTimeout(() => this.look(), 12); // a timer keeps going when another window covers this one
  }
  stop() { this.on = false; for (const t of this.stream?.getTracks() || []) t.stop(); this.stream = null; }
}
