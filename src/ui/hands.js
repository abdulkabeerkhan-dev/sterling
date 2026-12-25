// Watches your hand through the camera. The picture stays inside this window and is never saved or sent.
export const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/** Reads gestures from 21 points on a hand. Kept apart from the camera so it can be tested. */
export class Gestures {
  constructor() { this.reset(); }
  reset() { this.grab = false; this.votes = 0; this.trail = []; this.rest = 0; this.p = null; this.since = 0; this.next = null; }
  /** points: x and y from 0 to 1, across a camera picture of the given width/height. now: milliseconds. */
  read(points, shape, now) {
    const q = points.map((p) => ({ x: (1 - p.x) * shape, y: p.y, z: (p.z || 0) * shape })); // mirrored, so your right is right
    const palm = gap(q[0], q[9]) || 1e-6, folded = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, joint]) => gap(q[tip], q[0]) < gap(q[joint], q[0]) * 1.02);
    const fist = folded.slice(1).filter(Boolean).length >= 2 && folded.filter(Boolean).length >= 3, pinch = gap(q[4], q[8]) / palm < (this.grab ? 0.5 : 0.3) && !folded[1], open = folded.every((f) => !f) && !pinch;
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
    // The middle of the picture reaches every corner, so you never have to stretch.
    const span = (v, lo, hi) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return { x: span(this.p.x, 0.16, 0.84), y: span(this.p.y, 0.2, 0.78), grab: this.grab, open, swipe };
  }
}

export class Hands {
  constructor({ onHand, model }) { this.onHand = onHand; this.model = model; this.on = false; this.g = new Gestures(); }
  async start() {
    const { FilesetResolver, HandLandmarker } = await import('../../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs');
    if (!this.finder) {
      const set = await FilesetResolver.forVisionTasks(new URL('../../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url).href), modelAssetBuffer = await this.model();
      this.make = (delegate) => HandLandmarker.createFromOptions(set, { baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.55, minHandPresenceConfidence: 0.6 });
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
      const points = r?.landmarks?.[0]; if (points) this.onHand(this.g.read(points, v.videoWidth / v.videoHeight, now), points); else { this.g.next = null; if (this.seen && now - this.seen > 600) this.g.reset(); this.onHand(null, null); } if (points) this.seen = now;
    }
    setTimeout(() => this.look(), 12); // a timer keeps going when another window covers this one
  }
  stop() { this.on = false; for (const t of this.stream?.getTracks() || []) t.stop(); this.stream = null; }
}
