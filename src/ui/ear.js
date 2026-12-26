// Listens through the microphone.
import { Cutter } from './cut.mjs';
import { Claps } from './clap.mjs';

export class Ear {
  constructor(events) { this.cut = new Cutter(events); this.open = false; this.level = 0; this.patience = 0; }
  async start() {
    if (this.ctx) return;
    this.starting ||= (async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule('mic-worklet.js');
      const node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 });
      ctx.createMediaStreamSource(stream).connect(node);
      node.port.onmessage = (e) => { if (this.open) this.level = this.cut.push(e.data, { patience: this.patience }); else this.level = 0; };
      this.stream = stream; this.ctx = ctx;
    })();
    try { await this.starting; } finally { this.starting = null; }
  }
  async listen(patience = 0) { await this.start(); this.patience = patience; this.cut.reset(); this.open = true; }
  pause() { this.open = false; this.level = 0; this.cut.reset(); }
  finish() { if (this.cut.kept) this.cut.finish(); else { this.pause(); this.cut.onNothing?.(); } }
  /** Lets go of the microphone, so Windows stops showing it as in use. */
  release() { this.pause(); this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close(); this.ctx = this.stream = null; }
}

/** Waits for a clap. It has its own microphone settings, because noise removal wipes claps out. The sound never leaves the window. */
export class ClapEar {
  constructor({ onClap, onLost }) { this.claps = new Claps(onClap); this.onLost = onLost; }
  set level(x) { this.claps.level = x; }
  get on() { return !!this.ctx; }
  async start() {
    if (this.ctx) return;
    this.starting ||= (async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext({ sampleRate: 16000 }); await ctx.audioWorklet.addModule('mic-worklet.js');
      const node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 }); ctx.createMediaStreamSource(stream).connect(node);
      this.claps.reset(); node.port.onmessage = (e) => this.claps.push(e.data); stream.getTracks()[0].onended = () => { this.stop(); this.onLost(); };
      this.stream = stream; this.ctx = ctx;
    })();
    try { await this.starting; } finally { this.starting = null; }
  }
  stop() { this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); this.ctx?.close(); this.ctx = this.stream = null; }
}
