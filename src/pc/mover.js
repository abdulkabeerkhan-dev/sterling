'use strict';
// Decides what a window should do. It works out the sums; windows.js does the moving. All positions are real screen pixels.

const inside = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const far = (r, x, y) => Math.max(r.x - x, 0, x - r.x - r.w) ** 2 + Math.max(r.y - y, 0, y - r.y - r.h) ** 2;
/** The screen a point is on, or the nearest one. */
const screenAt = (screens, x, y) => screens.reduce((a, b) => (far(b.full, x, y) < far(a.full, x, y) ? b : a));
const middle = (r) => [r.x + r.w / 2, r.y + r.h / 2];

class Mover {
  /** pc: windows.js. screens(): [{ id, full, work }]. mine(): window ids to leave alone. */
  constructor({ pc, screens, mine = () => [] }) { Object.assign(this, { pc, screens, mine }); this.held = null; }
  all() { return this.pc.list(this.mine()).filter((w) => !w.small); }
  front() { return this.all()[0] || null; }
  screenOf(w) { return screenAt(this.screens(), ...middle(w)); }

  /** The next screen on that side, or null. */
  beside(from, side) {
    const [fx] = middle(from.full);
    return this.screens().filter((s) => s.id !== from.id && (side === 'left' ? middle(s.full)[0] < fx : middle(s.full)[0] > fx)).sort((a, b) => Math.abs(middle(a.full)[0] - fx) - Math.abs(middle(b.full)[0] - fx))[0] || null;
  }

  /** Moves a window to a screen, keeping its place and share of the space. */
  send(w, to) {
    const from = this.screenOf(w), a = from.work, b = to.work;
    if (w.big) this.pc.show(w.id, 'restore');
    const r = w.big ? { ...w, w: a.w * 0.7, h: a.h * 0.75, x: a.x + a.w * 0.15, y: a.y + a.h * 0.12 } : w;
    const W = Math.min(b.w, r.w * Math.min(1, b.w / a.w)), H = Math.min(b.h, r.h * Math.min(1, b.h / a.h));
    const x = b.x + Math.min(b.w - W, Math.max(0, (r.x - a.x) / a.w * b.w)), y = b.y + Math.min(b.h - H, Math.max(0, (r.y - a.y) / a.h * b.h));
    this.pc.place(w.id, x, y, W, H);
    if (w.big) this.pc.show(w.id, 'maximise');
  }
  snap(w, where) {
    if (w.big || w.small) this.pc.show(w.id, 'restore');
    if (where === 'full') return this.pc.show(w.id, 'maximise');
    const s = this.screenOf(w).work, half = Math.round(s.w / 2);
    this.pc.place(w.id, where === 'right' ? s.x + half : s.x, s.y, where === 'right' ? s.w - half : half, s.h);
  }
  /** A throw goes to the next screen. With no screen on that side, the window takes that half. */
  toss(side, w = this.front()) {
    if (!w) return null;
    const to = this.beside(this.screenOf(w), side);
    if (to) this.send(w, to); else this.snap(w, side);
    return { window: w, to: to ? 'screen' : 'half', side };
  }

  /** Takes hold of the window under the hand. */
  grab(x, y) {
    const w = this.all().find((v) => inside(v, x, y)); if (!w) return null;
    this.held = { ...w, dx: x - w.x, dy: y - w.y, was: w.big };
    if (w.big) { // a full-screen window shrinks into the hand first, as it does with a mouse
      this.pc.show(w.id, 'restore'); const s = this.screenOf(w).work, W = Math.round(s.w * 0.6), H = Math.round(s.h * 0.62);
      Object.assign(this.held, { w: W, h: H, dx: W * (x - w.x) / w.w, dy: H * (y - w.y) / w.h }); this.pc.place(w.id, x - this.held.dx, y - this.held.dy, W, H);
    }
    this.pc.focus(w.id); return this.held;
  }
  drag(x, y) { const h = this.held; if (!h) return null; if (this.pc.gone(h.id)) { this.held = null; return null; } h.x = x - h.dx; h.y = y - h.dy; this.pc.place(h.id, h.x, h.y); return h; }
  drop(x, y) {
    const h = this.held; this.held = null; if (!h || this.pc.gone(h.id)) return null;
    const to = screenAt(this.screens(), x, y), now = { ...h, ...this.pc.rect(h.id), big: false }, s = to.work;
    if (h.was) { this.pc.place(h.id, s.x + s.w * 0.2, s.y + s.h * 0.19, s.w * 0.6, s.h * 0.62); this.pc.show(h.id, 'maximise'); } else {
      const W = Math.min(now.w, s.w), H = Math.min(now.h, s.h); // never leave it hanging off the edge
      this.pc.place(h.id, Math.min(s.x + s.w - W, Math.max(s.x, x - h.dx)), Math.min(s.y + s.h - H, Math.max(s.y, y - h.dy)), W, H);
    }
    return { window: h, screen: to };
  }
}
module.exports = { Mover, screenAt };
