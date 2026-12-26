// The marker that follows your hand over the desktop, and the frame around a window you're holding.
const v = document.querySelector('canvas'), c = v.getContext('2d'), TAU = Math.PI * 2;
document.fonts.load('600 20px Saira');
const NAME = { peace: 'Talk to me', three: 'Play or pause', horns: 'Desktop', thumbUp: 'Yes', thumbDown: 'No' };
let m = null, fade = 0, hold = 0, box = null, last = 0, idle = true;
window.mark((x) => { if (x) { m = x; if (x.held) box = x.held; } m = x ? x : m && { ...m, gone: true }; if (idle) { idle = false; requestAnimationFrame(draw); } });
function draw(ms) {
  const dt = Math.min(0.05, (ms - last) / 1000); last = ms; const dpr = devicePixelRatio, w = innerWidth, h = innerHeight;
  if (v.width !== Math.round(w * dpr)) { v.width = Math.round(w * dpr); v.height = Math.round(h * dpr); }
  fade += ((m && !m.gone && m.here ? 1 : 0) - fade) * (1 - Math.exp(-dt * 12)); hold += ((m && !m.gone && m.held ? 1 : 0) - hold) * (1 - Math.exp(-dt * 14));
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  if (fade < 0.01 && hold < 0.01) { idle = true; return; }
  const t = ms / 1000, ink = m.grab ? [111, 240, 182] : [180, 156, 245], col = (a) => `rgba(${ink},${a})`;
  if (box && hold > 0.01) { // corners around the window, and a soft edge on the screen it will land on
    c.strokeStyle = col(hold); c.lineWidth = 3; const L = 34, { x, y } = box, r = x + box.w, b = y + box.h, o = 6;
    c.beginPath(); for (const [X, Y, sx, sy] of [[x - o, y - o, 1, 1], [r + o, y - o, -1, 1], [x - o, b + o, 1, -1], [r + o, b + o, -1, -1]]) { c.moveTo(X + sx * L, Y); c.lineTo(X, Y); c.lineTo(X, Y + sy * L); } c.stroke();
    c.strokeStyle = col(hold * 0.35); c.lineWidth = 1; c.strokeRect(x - o, y - o, box.w + o * 2, box.h + o * 2);
    if (m.here) { c.strokeStyle = col(hold * 0.5); c.lineWidth = 6; c.strokeRect(3, 3, w - 6, h - 6); }
  }
  if (m.two && hold > 0.01) { // a line between your hands while you stretch
    c.globalAlpha = hold; c.strokeStyle = col(0.9); c.lineWidth = 2; c.setLineDash([10, 8]); c.lineDashOffset = -t * 40; c.beginPath(); c.moveTo(m.x, m.y); c.lineTo(m.two.x, m.two.y); c.stroke(); c.setLineDash([]);
    c.lineWidth = 3; for (let i = 0; i < 3; i++) { const a = -t * 1.4 + i * TAU / 3; c.beginPath(); c.arc(m.two.x, m.two.y, 25, a, a + 1.5); c.stroke(); } c.fillStyle = '#fff'; c.beginPath(); c.arc(m.two.x, m.two.y, 6, 0, TAU); c.fill(); c.globalAlpha = 1;
  }
  if (fade > 0.01) {
    const R = m.grab ? 25 : 38; c.save(); c.translate(m.x, m.y); c.globalAlpha = fade;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, R * 2); g.addColorStop(0, col(0.4)); g.addColorStop(1, col(0)); c.fillStyle = g; c.fillRect(-R * 2, -R * 2, R * 4, R * 4);
    c.strokeStyle = 'rgba(21,12,28,.55)'; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.stroke(); // keeps it clear on white pages
    c.strokeStyle = col(1); c.lineWidth = 3; for (let i = 0; i < 3; i++) { const a = t * 1.4 + i * TAU / 3; c.beginPath(); c.arc(0, 0, R, a, a + 1.5); c.stroke(); }
    c.lineWidth = 1.5; for (let i = 0; i < 2; i++) { const a = -t * 2 + i * Math.PI; c.beginPath(); c.arc(0, 0, R + 9, a, a + 0.8); c.stroke(); }
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, m.grab ? 6 : 3.5, 0, TAU); c.fill();
    if (m.sign) { c.strokeStyle = 'rgba(21,12,28,.6)'; c.lineWidth = 9; c.beginPath(); c.arc(0, 0, R + 20, 0, TAU); c.stroke(); c.strokeStyle = '#ffc163'; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, R + 20, -TAU / 4, -TAU / 4 + m.sign.part * TAU); c.stroke(); } // fills up while you hold a sign
    if (m.turning) { const dir = m.note?.dir || 1; c.strokeStyle = '#ff8fa3'; c.lineWidth = 5; for (let i = 0; i < 12; i++) { const a = dir * t * 3 + i * TAU / 12; c.globalAlpha = fade * (0.25 + 0.75 * i / 12); c.beginPath(); c.arc(0, 0, R + 22, a, a + 0.3); c.stroke(); } c.globalAlpha = fade; }
    const words = m.sign ? NAME[m.sign.name] : m.note?.text;
    if (words) { c.font = '600 22px Saira'; const W = c.measureText(words).width, side = m.x > w - W - 130 ? -1 : 1, x = side > 0 ? R + 40 : -R - 40 - W; c.fillStyle = 'rgba(21,12,28,.82)'; c.fillRect(x - 12, -20, W + 24, 40); c.fillStyle = m.sign ? '#ffc163' : '#fff'; c.textBaseline = 'middle'; c.fillText(words, x, 1); }
    c.restore();
  }
  requestAnimationFrame(draw);
}
