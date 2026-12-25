'use strict';
// Turns hand positions from the camera into window moves, and draws a marker over every screen.
const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { Mover, screenAt } = require('./mover');

/** Electron counts in scaled pixels. Windows moves windows in real ones. */
const real = (r) => { const q = process.platform === 'win32' ? screen.dipToScreenRect(null, r) : r; return { x: q.x, y: q.y, w: q.width, h: q.height }; };
const screens = () => screen.getAllDisplays().map((d) => ({ id: d.id, full: real(d.bounds), work: real(d.workArea), dip: d.bounds }));

const idOf = (w) => { const b = w.getNativeWindowHandle(); return b.length >= 8 ? Number(b.readBigInt64LE()) : b.readUInt32LE(); };

class Hand {
  constructor({ pc, tell }) {
    this.tell = tell; this.covers = new Map(); this.on = false;
    this.mover = new Mover({ pc, screens: () => this.map, mine: () => [...this.covers.values()].filter((w) => !w.isDestroyed()).map((w) => idOf(w)) });
    this.map = screens(); this.again = () => { if (this.on) { this.cover(false); this.cover(true); } this.map = screens(); };
  }
  start() { if (this.on) return; this.on = true; this.map = screens(); this.at = this.want = null; this.cover(true); for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(/** @type {any} */ (e), this.again); this.clock = setInterval(() => this.step(), 15); }
  stop() { if (!this.on) return; if (this.at && this.mover.held) this.mover.drop(this.at.x, this.at.y); this.on = false; clearInterval(this.clock); for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.off(/** @type {any} */ (e), this.again); this.cover(false); }
  /** One see-through window per screen. Clicks go straight through them. */
  cover(on) {
    if (!on) { for (const w of this.covers.values()) if (!w.isDestroyed()) w.destroy(); this.covers.clear(); return; }
    for (const d of screen.getAllDisplays()) {
      const w = new BrowserWindow({ ...d.bounds, transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false, title: 'Hand marker', webPreferences: { preload: path.join(__dirname, 'marker-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
      w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'screen-saver'); w.webContents.on('will-navigate', (e) => e.preventDefault());
      w.loadFile(path.join(__dirname, '..', 'ui', 'marker.html')); w.once('ready-to-show', () => { if (!w.isDestroyed()) { w.setBounds(d.bounds); w.showInactive(); } }); this.covers.set(d.id, w);
    }
  }
  /** x and y run from 0 to 1 across all the screens together. */
  saw(h) {
    if (!this.on) return;
    if (!h) { if (!this.lost) this.lost = Date.now(); if (Date.now() - this.lost > 500) { if (this.mover.held && this.at) this.let(); this.want = this.at = null; } return; }
    this.lost = 0; const a = this.map.map((s) => s.full), L = Math.min(...a.map((r) => r.x)), T = Math.min(...a.map((r) => r.y)), R = Math.max(...a.map((r) => r.x + r.w)), B = Math.max(...a.map((r) => r.y + r.h));
    this.want = { x: L + h.x * (R - L), y: T + h.y * (B - T) }; 
    const s = screenAt(this.map, this.want.x, this.want.y).full, keep = (v, lo, hi) => Math.min(hi - 1, Math.max(lo, v)); // screens of different sizes leave gaps, so stay on one
    this.want.x = keep(this.want.x, s.x, s.x + s.w); this.want.y = keep(this.want.y, s.y, s.y + s.h); this.at ||= { ...this.want };
    if (h.grab && !this.grab) { const w = this.mover.grab(this.at.x, this.at.y); this.tell({ did: w ? 'grab' : 'empty', name: w?.title }); }
    if (!h.grab && this.grab) this.let();
    this.grab = h.grab;
    if (h.swipe && !h.grab) { const r = this.mover.toss(h.swipe); if (r) this.tell({ did: 'toss', name: r.window.title, to: r.to, side: r.side }); }
  }
  let() { const r = this.mover.drop(this.at.x, this.at.y); if (r) this.tell({ did: 'drop', name: r.window.title }); }
  /** Runs faster than the camera, so windows glide between readings. */
  step() {
    if (this.at && this.want) { this.at.x += (this.want.x - this.at.x) * 0.34; this.at.y += (this.want.y - this.at.y) * 0.34; if (this.mover.held) this.mover.drag(this.at.x, this.at.y); }
    const on = this.at && screenAt(this.map, this.at.x, this.at.y);
    for (const s of this.map) {
      const w = this.covers.get(s.id); if (!w || w.isDestroyed()) continue;
      const k = s.dip.width / s.full.w, h = this.mover.held, local = (r) => ({ x: (r.x - s.full.x) * k, y: (r.y - s.full.y) * k });
      w.webContents.send('mark', this.at ? { ...local(this.at), here: on.id === s.id, held: h ? { ...local(h), w: h.w * k, h: h.h * k } : null, grab: !!this.grab } : null);
    }
  }
}
module.exports = { Hand, screens, idOf };
