'use strict';
// Places and answers private Telegram calls with one person. Telegram carries the setup; ntgcalls carries the sound.
const { Api } = require('telegram');
const big = require('big-integer');
const N = require('ntgcalls');

const RATE = 48000, FRAME = 960; // 10 ms of 16-bit mono
// ntgcalls takes bytes as plain arrays of numbers.
const A = (b) => Array.from(b);
const n64 = (x) => BigInt(x.toString());
const protocol = () => { const p = N.NTgCalls.getProtocol(); return new Api.PhoneCallProtocol({ minLayer: p.minLayer, maxLayer: p.maxLayer, udpP2p: p.udpP2p, udpReflector: p.udpReflector, libraryVersions: p.libraryVersions }); };
const servers = (list) => list.map((s) => (s.className === 'PhoneConnectionWebrtc'
  ? { id: n64(s.id), ipv4: s.ip, ipv6: s.ipv6, port: s.port, username: s.username, password: s.password, turn: !!s.turn, stun: !!s.stun, tcp: false }
  : { id: n64(s.id), ipv4: s.ip, ipv6: s.ipv6, port: s.port, turn: true, stun: false, tcp: !!s.tcp, peerTag: A(s.peerTag) }));
const SOUND = { mediaSource: N.MediaSource.EXTERNAL, sampleRate: RATE, channelCount: 1, input: '', keepOpen: true };

class Caller {
  /** invoke(request) talks to Telegram. on: { ringing, connected, sound(pcm), ended(why) }. */
  constructor({ invoke, owner, on, ring = 45e3 }) { Object.assign(this, { invoke, owner: String(owner), on, ring }); this.call = null; }

  get busy() { return !!this.call; }

  async begin(outgoing, id) {
    const c = this.call = { outgoing, id, peer: null, early: [], up: false, over: false, out: [], playing: null };
    c.ntg = new N.NTgCalls();
    c.ntg.onSignalingData((_u, data) => { if (c.peer && !c.over) this.invoke(new Api.phone.SendSignalingData({ peer: c.peer, data })).catch(() => {}); });
    c.ntg.onFrames((_u, mode, _d, frames) => { if (mode === N.StreamMode.PLAYBACK && c.up && !c.over) for (const f of frames) this.on.sound(f.data); });
    c.ntg.onConnectionChange((_u, s) => {
      if (c.over) return;
      if (s.state === N.ConnectionState.CONNECTED && !c.up) { c.up = true; clearTimeout(c.timer); c.since = Date.now(); this.pump(c); this.on.connected({ outgoing }); }
      if (s.state === N.ConnectionState.FAILED || s.state === N.ConnectionState.TIMEOUT) this.finish(c, 'lost', new Api.PhoneCallDiscardReasonDisconnect());
    });
    c.timer = setTimeout(() => this.finish(c, 'no-answer', new Api.PhoneCallDiscardReasonMissed()), this.ring);
    const d = await this.invoke(new Api.messages.GetDhConfig({ version: 0, randomLength: 256 }));
    c.dh = { g: d.g, p: A(d.p), random: A(d.random) };
    await c.ntg.createP2pCall(id);
    await c.ntg.setStreamSources(id, N.StreamMode.CAPTURE, { microphone: SOUND });
    await c.ntg.setStreamSources(id, N.StreamMode.PLAYBACK, { microphone: SOUND });
    return c;
  }

  /** user: { id, accessHash } of the person to ring. */
  async dial(user) {
    if (this.call) throw new Error('busy');
    let c;
    try {
      c = await this.begin(true, BigInt(user.id));
      const hash = await c.ntg.initExchange(c.id, c.dh, null);
      const r = await this.invoke(new Api.phone.RequestCall({ userId: new Api.InputUser({ userId: big(user.id), accessHash: big(user.accessHash) }), randomId: Math.floor(Math.random() * 0x7fffffff), gAHash: hash, protocol: protocol() }));
      c.peer = new Api.InputPhoneCall({ id: r.phoneCall.id, accessHash: r.phoneCall.accessHash });
      if (c.over) this.discard(c, new Api.PhoneCallDiscardReasonMissed());
    } catch (e) { this.finish(this.call, 'failed'); throw e; }
  }

  async answer(p) {
    let c;
    try {
      c = await this.begin(false, n64(p.adminId));
      c.peer = new Api.InputPhoneCall({ id: p.id, accessHash: p.accessHash });
      await this.invoke(new Api.phone.ReceivedCall({ peer: c.peer }));
      this.on.ringing?.();
      const gB = await c.ntg.initExchange(c.id, c.dh, A(p.gAHash));
      if (!c.over) await this.invoke(new Api.phone.AcceptCall({ peer: c.peer, gB, protocol: protocol() }));
    } catch (e) { this.finish(this.call, 'failed', new Api.PhoneCallDiscardReasonDisconnect()); throw e; }
  }

  async join(c, x) {
    const v = x.phoneCall || x;
    await c.ntg.connectP2p(c.id, servers(v.connections), v.protocol.libraryVersions, !!v.p2pAllowed, v.customParameters?.data || null);
    c.joined = true;
    for (const d of c.early.splice(0)) await c.ntg.sendSignalingData(c.id, d).catch(() => {});
  }

  /** Give this every Telegram update. */
  async update(u) {
    const c = this.call;
    if (u.className === 'UpdatePhoneCallSignalingData') {
      if (!c?.peer || !u.phoneCallId.equals(c.peer.id)) return;
      const d = A(u.data);
      if (c.joined) await c.ntg.sendSignalingData(c.id, d).catch(() => {}); else c.early.push(d);
      return;
    }
    if (u.className !== 'UpdatePhoneCall') return;
    const p = u.phoneCall;
    if (p.className === 'PhoneCallRequested') {
      // One person can call. Anyone else gets hung up on, and so does a second call.
      if (p.adminId.toString() !== this.owner || c) return this.invoke(new Api.phone.DiscardCall({ peer: new Api.InputPhoneCall({ id: p.id, accessHash: p.accessHash }), duration: 0, reason: c ? new Api.PhoneCallDiscardReasonBusy() : new Api.PhoneCallDiscardReasonHangup(), connectionId: big(0) })).catch(() => {});
      return this.answer(p);
    }
    if (!c?.peer || !p.id.equals(c.peer.id)) return;
    if (p.className === 'PhoneCallDiscarded') return this.finish(c, c.up ? 'hung-up' : p.reason?.className === 'PhoneCallDiscardReasonBusy' ? 'busy' : 'declined');
    try {
      if (p.className === 'PhoneCallAccepted' && c.outgoing) {
        const k = await c.ntg.exchangeKeys(c.id, A(p.gB), 0n);
        await this.join(c, await this.invoke(new Api.phone.ConfirmCall({ peer: c.peer, gA: k.gAOrB, keyFingerprint: big(k.keyFingerprint.toString()), protocol: protocol() })));
      } else if (p.className === 'PhoneCall' && !c.outgoing && !c.joined) {
        await c.ntg.exchangeKeys(c.id, A(p.gAOrB), n64(p.keyFingerprint));
        await this.join(c, p);
      }
    } catch (e) { console.error('Call setup:', e.message); this.finish(c, 'failed', new Api.PhoneCallDiscardReasonDisconnect()); }
  }

  /** Queues 48 kHz mono 16-bit sound to say. */
  play(pcm) { const c = this.call; if (c) for (let i = 0; i < pcm.length; i += FRAME) { const f = Buffer.alloc(FRAME); pcm.copy(f, 0, i, Math.min(i + FRAME, pcm.length)); c.out.push(f); } }
  hush() { if (this.call) this.call.out.length = 0; }

  /** Sends one frame every 10 ms, by the clock, so a slow timer doesn't slow the voice. */
  pump(c) {
    const quiet = Buffer.alloc(FRAME); let sent = 0; const t0 = performance.now();
    c.playing = setInterval(() => {
      const due = Math.floor((performance.now() - t0) / 10) + 2;
      if (due - sent > 50) sent = due - 5; // the computer paused, so skip ahead
      while (sent < due) { sent++; const at = { absoluteCaptureTimestampMs: BigInt(Date.now()), rotation: 0, width: 0, height: 0 }; c.ntg.sendExternalFrame(c.id, N.StreamDevice.MICROPHONE, A(c.out.shift() || quiet), at).catch(() => {}); }
    }, 10);
  }

  hangUp() { if (this.call) this.finish(this.call, 'done', new Api.PhoneCallDiscardReasonHangup()); }

  discard(c, reason) { if (c.peer) this.invoke(new Api.phone.DiscardCall({ peer: c.peer, duration: c.since ? Math.round((Date.now() - c.since) / 1000) : 0, reason, connectionId: big(0) })).catch(() => {}); }

  finish(c, why, reason) {
    if (!c || c.over) return;
    c.over = true; clearTimeout(c.timer); clearInterval(c.playing); if (this.call === c) this.call = null;
    if (reason) this.discard(c, reason);
    c.ntg.stop(c.id).catch(() => {});
    this.on.ended(why, c.since ? Date.now() - c.since : 0);
  }
}

module.exports = { Caller, RATE };
