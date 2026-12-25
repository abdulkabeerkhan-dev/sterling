'use strict';
// Volume, brightness, windows, screenshots and tidying up. Fixed commands only: nothing here runs text the AI wrote.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { FriendlyError } = require('../brain/providers');
const { Mover } = require('./mover');

const run = (file, args) => /** @type {Promise<string>} */ (new Promise((ok, no) => execFile(file, args, { windowsHide: true, timeout: 12e3 }, (e, out) => (e ? no(e) : ok(String(out))))));
const shell = (script) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
const KEY = { mute: 0xad, down: 0xae, up: 0xaf, next: 0xb0, previous: 0xb1, play_pause: 0xb3, win: 0x5b, d: 0x44, ctrl: 0x11, v: 0x56 };
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KIND = { Pictures: 'jpg jpeg png gif webp heic svg bmp', Videos: 'mp4 mov mkv webm avi', Music: 'mp3 wav flac m4a ogg', Documents: 'pdf doc docx txt md rtf odt', Spreadsheets: 'xls xlsx csv ods', Slides: 'ppt pptx key odp', Archives: 'zip rar 7z tar gz', Installers: 'exe msi' };
const kindOf = (name) => { const e = path.extname(name).slice(1).toLowerCase(); return Object.keys(KIND).find((k) => KIND[k].split(' ').includes(e)) || null; };

/** Works out a tidy-up without touching anything. */
async function planTidy(dir) {
  const plan = [];
  for (const f of await fs.promises.readdir(dir, { withFileTypes: true })) { const k = f.isFile() && !f.name.startsWith('.') && kindOf(f.name); if (k) plan.push({ from: path.join(dir, f.name), to: path.join(dir, k, f.name) }); }
  return plan;
}
/** Moves files, never over the top of another one. Returns what it did, so it can be undone. */
async function moveAll(plan) {
  const done = [];
  for (const m of plan) {
    let to = m.to; const { dir, name, ext } = path.parse(m.to);
    for (let i = 2; fs.existsSync(to); i++) to = path.join(dir, `${name} (${i})${ext}`);
    try { await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.rename(m.from, to); done.push({ from: m.from, to }); } catch { /* open in another program: leave it */ }
  }
  return done;
}
const undoMoves = async (done) => {
  const back = await moveAll(done.map((m) => ({ from: m.to, to: m.from })));
  for (const d of new Set(done.map((m) => path.dirname(m.to)))) await fs.promises.rmdir(d).catch(() => {}); // only goes if it's empty
  return back.length;
};

class Control {
  /** pc: windows.js. screens(): from hand.js. mine(): Sterling's own window ids. */
  constructor({ pc, screens, mine, clipboard }) { this.pc = pc; this.clipboard = clipboard; this.mover = new Mover({ pc, screens, mine }); this.last = null; }
  need() { if (this.pc.missing) throw new FriendlyError('I can only do that on Windows.'); }
  tap(k, times = 1) { for (let i = 0; i < times; i++) this.pc.press(k); }

  async computer(action, amount) {
    this.need(); const n = Math.min(100, Math.max(0, Math.round(Number(amount) || 0)));
    switch (action) {
      case 'volume_set': this.tap(KEY.down, 50); this.tap(KEY.up, Math.round(n / 2)); return `Volume ${n}%`; // each press is 2%
      case 'volume_up': this.tap(KEY.up, Math.max(1, Math.round((n || 10) / 2))); return 'Louder';
      case 'volume_down': this.tap(KEY.down, Math.max(1, Math.round((n || 10) / 2))); return 'Quieter';
      case 'mute': this.tap(KEY.mute); return 'Sound on or off';
      case 'play_pause': case 'next': case 'previous': this.tap(KEY[action]); return { play_pause: 'Play or pause', next: 'Next track', previous: 'Previous track' }[action];
      case 'show_desktop': this.pc.press(KEY.win, KEY.d); return 'Showing the desktop';
      case 'brightness': try { await shell(`$ErrorActionPreference='Stop'; Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]1;Brightness=[byte]${n}} | Out-Null`); } catch { throw new FriendlyError("This screen doesn't let me change its brightness. Laptop screens do, most monitors don't."); } return `Brightness ${n}%`;
      case 'dark_mode': case 'light_mode': { const v = action === 'dark_mode' ? '0' : '1'; for (const k of ['AppsUseLightTheme', 'SystemUsesLightTheme']) await run('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', k, '/t', 'REG_DWORD', '/d', v, '/f']); return action === 'dark_mode' ? 'Dark mode' : 'Light mode'; }
      case 'lock': this.pc.lock(); return 'Locked';
      case 'sleep': setTimeout(() => this.pc.sleep(), 4000); return 'Going to sleep';
      case 'restart': await run('shutdown.exe', ['/r', '/t', '20']); return 'Restarting in 20 seconds';
      case 'shut_down': await run('shutdown.exe', ['/s', '/t', '20']); return 'Shutting down in 20 seconds';
      case 'cancel_shut_down': await run('shutdown.exe', ['/a']).catch(() => {}); return 'Shutdown cancelled';
      default: throw new Error('No such action.');
    }
  }

  find(name) {
    const all = this.pc.list(this.mover.mine()), w = words(name); if (!w || /^(this|it|window|this window|current|app)$/.test(w)) return all.find((x) => !x.small) || null;
    return all.find((x) => words(x.app) === w) || all.find((x) => words(x.title).includes(w) || words(x.app).includes(w.replace(/ /g, ''))) || all.find((x) => w.split(' ').some((p) => p.length > 3 && `${words(x.title)} ${words(x.app)}`.includes(p))) || null;
  }
  windows() { this.need(); return this.pc.list(this.mover.mine()).slice(0, 20).map((w) => ({ app: w.app, title: w.title.slice(0, 90), minimised: w.small })); }
  move(name, action) {
    this.need(); const w = this.find(name); if (!w) return null;
    if (w.small && action !== 'close') { this.pc.show(w.id, 'restore'); Object.assign(w, this.pc.rect(w.id), { small: false }); }
    if (action === 'other_screen') { const here = this.mover.screenOf(w), all = this.mover.screens(); if (all.length < 2) throw new FriendlyError('I can only see one screen.'); this.mover.send(w, all[(all.findIndex((s) => s.id === here.id) + 1) % all.length]); this.pc.focus(w.id); }
    if (action === 'left' || action === 'right' || action === 'full') { this.mover.snap(w, action); this.pc.focus(w.id); }
    if (action === 'focus') this.pc.focus(w.id);
    if (action === 'minimise') this.pc.show(w.id, 'minimise');
    if (action === 'close') this.pc.close(w.id);
    return w;
  }
  /** Pastes into the window you were last in, then puts your clipboard back. */
  async type(text) {
    this.need(); const w = this.find(''); if (!w) throw new FriendlyError("I can't see a window to type in.");
    const kept = this.clipboard.readText(); this.pc.focus(w.id); await new Promise((r) => setTimeout(r, 250));
    this.clipboard.writeText(text); this.pc.press(KEY.ctrl, KEY.v); await new Promise((r) => setTimeout(r, 500)); if (kept) this.clipboard.writeText(kept); else this.clipboard.clear?.(); return w;
  }
  plan(dir) { return planTidy(dir); }
  async tidy(plan) { this.last = await moveAll(plan); return this.last.length; }
  async undo() { if (!this.last?.length) return 0; const n = await undoMoves(this.last); this.last = null; return n; }
}
const about = () => ({ computer: os.hostname(), on_for_hours: Math.round(os.uptime() / 360) / 10 });
module.exports = { Control, planTidy, moveAll, undoMoves, about, words };
