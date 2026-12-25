// The big round display. A shell of light turns in the middle, and the rings around it show real things:
// the outer arcs are processor and memory use, the dots count the seconds, and the bars follow the voice.
export const LIGHT = { idle: [180, 156, 245], listening: [111, 240, 182], thinking: [255, 193, 99], speaking: [255, 143, 163] };
const TAU = Math.PI * 2, rand = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);

/** Points on a ball, evenly spread. */
const dots = Array.from({ length: 620 }, (_, i) => { const y = 1 - (i + 0.5) / 310, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r, rand()]; });
/** Short curved strips at different depths, like pages of light. */
const strips = Array.from({ length: 84 }, () => ({ lat: Math.asin(rand() * 1.84 - 0.92), from: rand() * TAU, long: 0.12 + rand() * rand() * 1.1, r: 0.62 + rand() * 0.44, pace: (rand() - 0.5) * 0.9, wide: rand() < 0.22 ? 3.4 : 1.1, a: 0.25 + rand() * 0.6 }));

export function hud(canvas, get) {
  const c = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let light = [...LIGHT.idle], level = 0, t = 0, last = 0, spin = 0, tight = 0, shown = true, frame = 0, began = 0, scale = 1, slow = 0, cpu = 0, mem = 0;
  const bars = new Float32Array(72);

  function draw(ms) {
    began ||= ms; const dt = Math.min(0.05, (ms - last) / 1000 || 0.016); last = ms;
    const { state, loud, stats, at, panels } = get(), k = 1 - Math.exp(-dt * 5), quiet = calm.matches ? 0.2 : 1;
    light = light.map((x, i) => x + (LIGHT[state][i] - x) * k);
    level += (loud - level) * (1 - Math.exp(-dt * (loud > level ? 24 : 8)));
    tight += ((state === 'thinking' ? 1 : 0) - tight) * k;
    cpu += ((stats?.cpu ?? 0) - cpu) * (1 - Math.exp(-dt * 3)); mem += ((stats?.memory ?? 0) - mem) * (1 - Math.exp(-dt * 3));
    t += dt * quiet; spin += dt * quiet * (0.16 + level * 0.5 + tight * 1.3);
    const dpr = Math.min(devicePixelRatio, 1.75) * scale, w = canvas.clientWidth, h = canvas.clientHeight, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const R = at.r, x0 = at.x, y0 = at.y, [r, g, b] = light.map(Math.round), ink = (a) => `rgba(${r},${g},${b},${a})`, pale = (a) => `rgba(247,242,250,${a})`;
    // It draws itself in over the first two seconds.
    const age = calm.matches ? 9 : (ms - began) / 1000, grow = (from, len = 0.9) => { const x = Math.min(1, Math.max(0, (age - from) / len)); return 1 - (1 - x) ** 3; };

    c.globalCompositeOperation = 'lighter'; c.lineCap = 'butt';
    const glow = c.createRadialGradient(x0, y0, 0, x0, y0, R * 1.7); glow.addColorStop(0, ink(0.3 + level * 0.22)); glow.addColorStop(0.42, ink(0.1 + level * 0.08)); glow.addColorStop(1, ink(0)); c.fillStyle = glow; c.fillRect(x0 - R * 1.7, y0 - R * 1.7, R * 3.4, R * 3.4);

    const arc = (rad, a, len, wide, alpha, halo = true) => { if (len <= 0) return; if (halo) { c.lineWidth = wide + 7; c.strokeStyle = ink(alpha * 0.13); c.beginPath(); c.arc(x0, y0, rad, a, a + len); c.stroke(); } c.lineWidth = wide; c.strokeStyle = ink(alpha); c.beginPath(); c.arc(x0, y0, rad, a, a + len); c.stroke(); };
    const ticks = (rad, n, long, wide, alpha, turn, skip) => { c.lineWidth = wide; c.strokeStyle = ink(alpha); c.beginPath(); for (let i = 0; i < n; i++) { if (skip?.(i)) continue; const a = turn + i / n * TAU, l = typeof long === 'function' ? long(i) : long; c.moveTo(x0 + Math.cos(a) * rad, y0 + Math.sin(a) * rad); c.lineTo(x0 + Math.cos(a) * (rad + l), y0 + Math.sin(a) * (rad + l)); } c.stroke(); };

    // Lines from the core to each panel.
    const g0 = grow(1.1, 0.8);
    if (g0 > 0) for (const p of panels) {
      const a = p.on ? 0.95 : 0.3, side = p.x < x0 ? -1 : 1, ang = Math.atan2((p.y - y0) * 0.75, (p.x - x0)), sx = x0 + Math.cos(ang) * R * 1.2, sy = y0 + Math.sin(ang) * R * 1.2, mx = p.x - side * Math.min(46, Math.abs(p.x - sx) * 0.4);
      c.strokeStyle = ink(a * g0); c.lineWidth = p.on ? 1.8 : 1; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + (mx - sx) * g0, sy + (p.y - sy) * g0); if (g0 > 0.98) c.lineTo(p.x, p.y); c.stroke();
      c.fillStyle = ink(a * g0); c.beginPath(); c.arc(sx, sy, p.on ? 4 : 2.5, 0, TAU); c.fill();
      if (p.on) { const q = (t * 0.9) % 1, z = q < 0.6 ? [sx + (mx - sx) * q / 0.6, sy + (p.y - sy) * q / 0.6] : [mx + (p.x - mx) * (q - 0.6) / 0.4, p.y]; c.fillStyle = pale(0.95); c.beginPath(); c.arc(z[0], z[1], 2.6, 0, TAU); c.fill(); }
    }

    // Seconds, one dot each.
    const now = new Date(), sec = now.getSeconds() + now.getMilliseconds() / 1000, g1 = grow(0.2);
    for (let i = 0; i < 60 * g1; i++) { const a = -TAU / 4 + i / 60 * TAU, near = (sec - i + 60) % 60, big = i % 5 === 0; c.fillStyle = ink(i <= sec ? (near < 3 ? 1 - near * 0.18 : 0.62) : 0.17); c.beginPath(); c.arc(x0 + Math.cos(a) * R * 1.16, y0 + Math.sin(a) * R * 1.16, (big ? 2.4 : 1.5) + (near < 1 ? 1.4 : 0), 0, TAU); c.fill(); }

    // Processor on the left, memory on the right.
    const gauge = (mid, v, dir) => { const span = 1.15, a = mid - dir * span / 2; c.lineWidth = 7; c.strokeStyle = ink(0.13); c.beginPath(); c.arc(x0, y0, R * 1.065, mid - span / 2, mid + span / 2); c.stroke(); const l = span * v / 100 * grow(0.5); if (l > 0.004) { arc(R * 1.065, dir > 0 ? a : a - l, l, 7, 0.92); const e = a + dir * l; c.fillStyle = pale(0.95); c.save(); c.translate(x0 + Math.cos(e) * R * 1.065, y0 + Math.sin(e) * R * 1.065); c.rotate(e); c.fillRect(-7, -1, 14, 2); c.restore(); } };
    if (stats) {
      gauge(Math.PI, cpu, 1); gauge(0, mem, -1); const big = Math.max(13, R * 0.062), low = y0 + Math.sin(0.72) * R * 1.065 + big; c.fillStyle = pale(0.85 * g1); c.font = `500 ${big}px Saira`;
      c.textAlign = 'right'; c.fillText(`${Math.round(cpu)}%`, x0 - R * 0.86, low + big * 1.5); c.textAlign = 'left'; c.fillText(`${Math.round(mem)}%`, x0 + R * 0.86, low + big * 1.5); c.font = `400 ${big * 0.82}px Saira`; c.fillStyle = ink(0.95 * g1); c.textAlign = 'right'; c.fillText('Processor', x0 - R * 0.86, low + big * 2.6); c.textAlign = 'left'; c.fillText('Memory', x0 + R * 0.86, low + big * 2.6);
    }

    // The turning rings.
    const g2 = grow(0.1), u = spin;
    ticks(R * 0.975, 180, (i) => (i % 15 === 0 ? 13 : i % 5 === 0 ? 8 : 4), 1, 0.5 * g2, -t * 0.02);
    for (const [a, l] of [[0, 1.25], [1.7, 0.5], [2.6, 1.7], [4.75, 0.28], [5.3, 0.62]]) arc(R * 0.915, a + u * 0.8, l * g2, 9, 0.62);
    for (const [a, l] of [[0.4, 0.9], [2.2, 2.3], [5, 0.55]]) arc(R * 0.868, a - u * 1.25, l * g2, 2, 0.85);
    ticks(R * 0.80, 96, 7, 3.2, 0.42 * g2, u * 0.45, (i) => i % 16 > 10);
    arc(R * 0.775, -u * 0.5, TAU * 0.8 * g2, 1, 0.45, false);
    for (let i = 0; i < 3; i++) { const a = u * 1.6 + i * TAU / 3; c.fillStyle = ink(0.95 * g2); c.beginPath(); c.moveTo(x0 + Math.cos(a) * R * 0.845, y0 + Math.sin(a) * R * 0.845); c.lineTo(x0 + Math.cos(a + 0.035) * R * 0.815, y0 + Math.sin(a + 0.035) * R * 0.815); c.lineTo(x0 + Math.cos(a - 0.035) * R * 0.815, y0 + Math.sin(a - 0.035) * R * 0.815); c.fill(); }

    // Voice bars, mirrored so they swell evenly.
    c.lineWidth = Math.max(2, R * 0.013); c.strokeStyle = ink(0.9); c.beginPath();
    for (let i = 0; i < 72; i++) { const q = Math.min(i, 72 - i) / 36, want = level * (0.35 + 0.65 * Math.abs(Math.sin(q * 9 + t * 11) * Math.sin(q * 23 - t * 7.3))) * (1.1 - q * 0.45) + 0.02; bars[i] += (want - bars[i]) * (1 - Math.exp(-dt * 26)); const a = -TAU / 4 + i / 72 * TAU, r0 = R * 0.745, r1 = r0 - R * 0.21 * bars[i] * g2; c.moveTo(x0 + Math.cos(a) * r0, y0 + Math.sin(a) * r0); c.lineTo(x0 + Math.cos(a) * r1, y0 + Math.sin(a) * r1); }
    c.stroke();

    // The shell of light.
    const S = R * (0.5 - tight * 0.07 + level * 0.045) * grow(0, 1.2), tilt = 0.42 + Math.sin(t * 0.23) * 0.16, ct = Math.cos(tilt), st = Math.sin(tilt), yaw = u * 0.9;
    const put = (x, y, z, k) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), X = x * cy + z * sy, Z = z * cy - x * sy, Y = y * ct - Z * st, D = y * st + Z * ct; const f = k * S * (1 + D * 0.16); return [x0 + X * f, y0 - Y * f, D]; };
    for (const [x, y, z, s] of dots) { const push = 1 + level * 0.26 * Math.sin(s * 40 + t * 9) * s, [X, Y, D] = put(x, y, z, push), a = 0.2 + (D + 1) * 0.36, size = 0.9 + (D + 1) * 0.75 * (0.5 + s); c.fillStyle = s > 0.93 ? pale(a) : ink(a); c.fillRect(X - size / 2, Y - size / 2, size, size); }
    for (const s of strips) { const cl = Math.cos(s.lat), sl = Math.sin(s.lat), a0 = s.from + t * s.pace, n = Math.max(3, Math.ceil(s.long * 11)), rad = s.r + level * 0.12 * Math.sin(s.from * 5 + t * 6); let depth = 0; c.beginPath(); for (let i = 0; i <= n; i++) { const a = a0 + s.long * i / n, [X, Y, D] = put(Math.cos(a) * cl, sl, Math.sin(a) * cl, rad); depth += D; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); } depth /= n + 1; c.lineWidth = s.wide * (1 + depth * 0.3); c.strokeStyle = ink(s.a * (0.25 + (depth + 1) * 0.42)); c.stroke(); }
    const core = c.createRadialGradient(x0, y0, 0, x0, y0, S * 0.62); core.addColorStop(0, pale(0.5 + level * 0.4)); core.addColorStop(0.18, ink(0.5 + level * 0.3)); core.addColorStop(1, ink(0)); c.fillStyle = core; c.beginPath(); c.arc(x0, y0, Math.max(0, S * 0.62), 0, TAU); c.fill();
    c.globalCompositeOperation = 'source-over';

    // On a slow computer, draw fewer pixels before dropping frames.
    if (dt > 0.024) slow++; else slow = Math.max(0, slow - 0.5);
    if (slow > 30 && scale > 0.55) { scale -= 0.15; slow = 0; }
  }
  const loop = (ms) => { frame = 0; if (!shown) return; draw(ms); frame = requestAnimationFrame(loop); };
  frame = requestAnimationFrame(loop);
  return { draw, visible(on) { shown = on; if (on && !frame) frame = requestAnimationFrame(loop); } };
}
