import { hud } from './hud.js';
import { Hands, BONES } from './hands.js';
import { Ear, ClapEar } from './ear.js';
import { wav } from './cut.mjs';
import { Mouth } from './mouth.js';

const S = window.sterling, $ = (q, at = document) => at.querySelector(q), $$ = (q, at = document) => [...at.querySelectorAll(q)];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
let st, onCall = false, callLevel = 0, mode = 'idle', followUntil = 0, began = 0, asking = false, hearing = false, turn = 0;

const setMode = (m) => {
  if (!onCall) { $('#stop').textContent = 'Stop'; $('#words').disabled = $('#brief').disabled = false; }
  mode = m; document.body.dataset.state = m === 'waiting' ? 'idle' : m;
  $('#stop').hidden = !(m === 'thinking' || m === 'speaking'); $('#send').hidden = !$('#stop').hidden;
  $('#status').textContent = m === 'listening' ? 'Listening' : m === 'thinking' ? 'Thinking' : m === 'speaking' ? '' : m === 'waiting' ? `Say "${st.name}"${st.clap ? ' or clap' : ''}` : st?.ears ? (st.clap ? 'Clap, tap or press space to talk' : 'Press space or tap to talk') : 'Type below to talk';
};
const say = (t) => { $('#says').textContent = t; };
const you = (t) => { $('#you').textContent = t; };
let noteTimer; const did = (t) => { $('#did').textContent = t; clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('#did').textContent = ''; }, 6000); };

const mouth = new Mouth({ fetchVoice: (t) => S.say(t), onPiece: (p) => { say(p.text); light(p.topic); }, onTrouble: (m) => did(`${m} Using your computer's voice.`) });
const ear = new Ear({
  onStart() { began = Date.now(); if (ear.mode === 'wake') $('#status').textContent = 'Hearing you'; else setMode('listening'); },
  async onDone(wav) {
    if (hearing) return;
    const m = ear.mode, mine = turn; hearing = true; ear.pause(); if (m === 'direct') setMode('thinking');
    try {
      const r = await S.hear(wav, m === 'wake' && began > followUntil && !asking ? 'wake' : 'direct');
      if (mine !== turn) return;
      hearing = false;
      if (asking && r.said) { if (/\b(yes|yeah|yep|sure|go ahead|do it|open it)\b/i.test(r.said)) return S.confirm(true); if (/\b(no|nope|don't|stop|cancel)\b/i.test(r.said)) return S.confirm(false); }
      if (r.words === null) return rest();
      if (r.words === '') { followUntil = Date.now() + 9000; you(st.name); say(`Yes${st.call ? `, ${st.call}` : ''}?`); return rest(); }
      ask(r.words);
    } catch (e) { hearing = false; if (mine !== turn) return; say(e.message); rest(); }
  },
  onNothing() { if (ear.mode === 'direct' && mode === 'listening') { ear.pause(); rest(); } else if (mode === 'waiting') setMode('waiting'); },
});

/** Back to waiting. In hands-free mode the microphone stays open for the name. */
function rest() {
  if (hearing || onCall) return;
  if (st.handsFree && st.ears) { ear.mode = 'wake'; ear.listen().then(() => { if (mode !== 'speaking' && mode !== 'thinking') setMode('waiting'); }).catch(micTrouble); if (mode !== 'thinking') setMode('waiting'); } else { ear.release(); setMode('idle'); }
}
function micTrouble(e) { console.warn(e); st.handsFree = false; $('#hands').checked = false; ear.release(); setMode('idle'); say("I can't use your microphone. Check it's plugged in and allowed in Windows privacy settings, or type to me."); }

async function talk() {
  if (onCall) return;
  if (mode === 'listening') return ear.finish();
  if (mode === 'speaking' || mode === 'thinking') hush();
  if (!st.ears) { say(st.practice ? 'Type to me, or add a Groq key in Settings so I can hear you.' : 'I need your Groq key to hear you. Add it in Settings, or type to me.'); $('#words').focus(); return; }
  try { ear.mode = 'direct'; await ear.listen(7000); you(''); say(''); setMode('listening'); } catch (e) { micTrouble(e); }
}
function hush() { turn++; hearing = false; S.stop(); mouth.stop(); endBriefing(); }
/** Panels that only appear when asked for. */
const tuck = () => { for (const k of ['screen', 'system']) $(`article[data-topic=${k}]`).hidden = true; };
function ask(words) { turn++; tuck(); hearing = false; mouth.stop(); endBriefing(); ear.pause(); you(words); say(''); setMode('thinking'); S.ask(words).catch((e) => { say(e.message); rest(); }); }
const brief = () => { turn++; tuck(); mouth.stop(); ear.pause(); you(''); say(''); setMode('thinking'); S.brief(); };

function light(topic) { for (const a of $$('article')) a.classList.toggle('on', a.dataset.topic === topic); layout(); }
function endBriefing() { document.body.classList.remove('briefing'); if (!document.body.classList.contains('focus')) light(''); }

async function reply(r) {
  if (onCall) return;
  const mine = ++turn; ear.pause(); setMode('speaking');
  document.body.classList.toggle('briefing', !!r.briefing);
  if (r.briefing) document.body.classList.remove('focus');
  const focus = $('article.on')?.dataset.topic;
  const ok = await mouth.speak(r.parts.flatMap((p) => p.pieces.map((text) => ({ text, topic: r.briefing ? p.topic : focus }))));
  if (mine !== turn || !ok) return;
  endBriefing(); followUntil = r.alarm || r.failed ? 0 : Date.now() + 6000; mode = 'idle'; rest();
}

const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
const list = (items, make) => el('ul', {}, ...items.map(make));
const draw = {
  weather: (w) => [el('div', { className: 'temp' }, el('strong', { textContent: `${w.now.temp}°` }), el('span', { textContent: w.now.sky[0].toUpperCase() + w.now.sky.slice(1) })), el('p', { className: 'none', textContent: `${w.place}. High ${w.days[0].high}°, low ${w.days[0].low}°, ${w.days[0].rain_chance ?? 0}% chance of rain` })],
  calendar: (c) => [c.events.length ? list(c.events.slice(0, 6), (e) => el('li', { className: new Date(e.end) < new Date() ? 'past' : '' }, el('time', { textContent: c.days > 1 ? new Date(e.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) : e.allDay ? 'All day' : time(e.start) }), el('div', {}, el('b', { textContent: e.title, title: e.title }), e.where ? el('span', { textContent: e.where }) : null))) : el('p', { className: 'none', textContent: 'Nothing on.' })],
  mail: (m) => [m.mails.length ? list(m.mails.slice(0, 3), (x) => el('li', { className: 'one' }, el('b', { textContent: x.from }), el('span', { textContent: x.subject, title: x.subject }))) : el('p', { className: 'none', textContent: m.search ? 'No match.' : 'No unread email.' })],
  letter: (m) => [el('div', { className: 'letter', tabIndex: 0 }, el('b', { textContent: m.from }), el('b', { textContent: m.subject }), m.text)],
  news: (n) => [list(n.items.slice(0, innerHeight > 960 ? 3 : 2), (x) => el('li', { className: 'one wrap' }, x.title))],
  todo: (t) => [t.items.length ? list(t.items.slice(0, 3), (x) => el('li', { className: 'one wrap' }, x)) : el('p', { className: 'none', textContent: 'All done.' })],
};
draw.screen = (x) => [el('img', { src: x.src, alt: x.camera ? 'What the camera saw' : 'Your screen' })];
draw.system = (x) => { stats = { ...stats, ...x }; return meters(); };
const titles = { screen: (x) => (x.camera ? 'Through your camera' : 'Your screen'), calendar: (c) => (!c.from ? 'Today' : c.days > 1 ? 'Coming up' : c.from === new Date().toLocaleDateString('en-CA') ? 'Today' : new Date(`${c.from}T12:00`).toLocaleDateString('en-GB', { weekday: 'long' })), mail: (m) => (m.search ? `Email about "${m.search}"` : m.total ? `Email, ${m.total} unread` : 'Email') };
function panel(which, data) {
  if (which === 'did') return did(data.text);
  const topic = which === 'letter' ? 'mail' : which, a = $(`article[data-topic=${topic}]`); a.hidden = false;
  $('.body', a).replaceChildren(...(data.problem ? [el('p', { className: 'none', textContent: data.problem })] : draw[which](data)));
  if (!data.problem && titles[which]) $('h2', a).textContent = titles[which](data);
  if (mode === 'thinking') { document.body.classList.add('focus'); light(topic); }
}
function emptyPanels() {
  const need = { weather: ['Add your town', 'place'], calendar: ['Connect your calendar', 'calendars'], mail: ['Connect your email', 'mail'] };
  for (const [k, [words, where]] of Object.entries(need)) if (!st.has[k]) $(`article[data-topic=${k}] .body`).replaceChildren(el('button', { textContent: words, onclick: () => openSettings(where) }));
  $('article[data-topic=news]').hidden = !st.has.news;
}

/** Requests from the phone show here too, unless you're in the middle of something. */
let phoneTurn = 0;
function fromPhone(x) {
  if (onCall) return;
  if (x.said) { if (mode !== 'idle' && mode !== 'waiting') { phoneTurn = 0; did(`From your phone: ${x.said}`); return; } phoneTurn = ++turn; ear.pause(); you(`From your phone: ${x.said}`); say(''); setMode('thinking'); return; }
  if (phoneTurn !== turn || mode !== 'thinking') return;
  say(x.reply ? (x.reply.length > 220 ? `${x.reply.slice(0, 200).replace(/\s\S*$/, '')}…` : x.reply) : ''); document.body.classList.remove('focus'); light(''); mode = 'idle'; rest();
}
async function decode(bytes) {
  try {
    const a = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const off = new OfflineAudioContext(1, Math.ceil(a.duration * 16000), 16000), src = off.createBufferSource(); src.buffer = a; src.connect(off.destination); src.start();
    S.decoded(wav([(await off.startRendering()).getChannelData(0)]));
  } catch { S.decoded(null); }
}

/** A phone call takes over the screen until it ends. */
function call(x) {
  if (x.began) { turn++; hearing = false; mouth.stop(); endBriefing(); ear.release(); onCall = true; you(''); say(''); setMode('listening'); }
  if (!onCall) return;
  if (x.over) { onCall = false; document.body.classList.remove('focus'); light(''); mode = 'idle'; did('Call ended'); return rest(); }
  if (x.level !== undefined) callLevel = x.level;
  if (x.said) { you(x.said); say(''); }
  if (x.reply) say(x.reply.length > 220 ? `${x.reply.slice(0, 200).replace(/\s\S*$/, '')}…` : x.reply);
  if (x.state) setMode(x.state);
  $('#status').textContent = `On a call with ${st.phone.who || 'you'}`; $('#stop').hidden = false; $('#stop').textContent = 'Hang up'; $('#send').hidden = true; $('#words').disabled = $('#brief').disabled = true;
}

S.on((x) => {
  if (x.type === 'call') return call(x);
  if (x.type === 'phone') fromPhone(x);
  if (x.type === 'decode') decode(x.bytes);
  if (x.type === 'state') { refresh(x.state); if (sheet.open) { if (x.state.phone.on) $('#pair-code').hidden = true; phoneRows(); callRows(); } }
  if (x.type === 'reply') reply(x);
  if (x.type === 'panel') panel(x.which, x.data);
  if (x.type === 'thinking' && mode !== 'thinking') { turn++; mouth.stop(); ear.pause(); setMode('thinking'); }
  if (x.type === 'note') did(x.text);
  if (x.type === 'hands') handControl(x.on);
  if (x.type === 'moved') { const n = (x.name || '').length > 34 ? `${x.name.slice(0, 32)}…` : x.name; trailNote = Date.now() + 1800; $('#hand-tip').textContent = x.did === 'grab' ? `Got ${n}` : x.did === 'drop' ? `Dropped ${n}` : x.did === 'toss' ? x.to === 'screen' ? `Threw ${n} to the other screen` : `Moved ${n}` : 'Nothing there to grab'; }
  if (x.type === 'stats') { stats = { ...stats, ...x }; if (!$('article[data-topic=system]').hidden) $('article[data-topic=system] .body').replaceChildren(...meters()); }
  if (x.type === 'photo') takePhoto();
  if (x.type === 'visible') ball.visible(x.on);
  if (x.type === 'confirm') { asking = !!x.question; $('#ask').hidden = !asking; $('#ask span').textContent = x.question || ''; if (asking) { $('[data-yes]').focus(); if (st.handsFree && st.ears) { ear.mode = 'wake'; ear.listen().catch(micTrouble); } } else ear.pause(); }
});

let stats = null, plan = null;
/** Where the round display and the panels sit. Measured only when something moves. */
function layout() {
  const m = $('.middle').getBoundingClientRect(), wide = innerWidth > 900, r = Math.min(m.width / 2.42, (m.height - (wide ? 34 : 24)) / 2.42);
  const panels = wide ? $$('article').filter((a) => a.offsetWidth).map((a) => { const b = a.getBoundingClientRect(), left = b.left < m.left; return { x: left ? b.right : b.left, y: b.top + 1, on: a.classList.contains('on') }; }) : [];
  plan = { at: { x: m.left + m.width / 2, y: m.top + (m.height - 28) / 2, r }, panels };
}
setInterval(layout, 250); addEventListener('resize', layout); layout();
const ball = hud($('#hud'), () => ({ ...plan, stats, state: document.body.dataset.state, loud: onCall ? (mode === 'speaking' ? 0.3 + 0.3 * Math.abs(Math.sin(performance.now() / 170) * Math.sin(performance.now() / 410)) : mode === 'listening' ? Math.min(1, callLevel * 7) : 0) : mode === 'speaking' ? mouth.level : mode === 'listening' || mode === 'waiting' ? Math.min(1, ear.level * 7) * (mode === 'waiting' ? 0.35 : 1) : 0 }));

$('#touch').onclick = talk;
$('#type').onsubmit = (e) => { e.preventDefault(); const w = $('#words').value.trim(); if (!w) return; $('#words').value = ''; ask(w); };
$('#brief').onclick = brief;
$('#stop').onclick = () => { if (onCall) return S.hangUp(); hush(); mode = 'idle'; rest(); };
$('[data-yes]').onclick = () => S.confirm(true); $('[data-no]').onclick = () => S.confirm(false);
$('#hands').onchange = async (e) => {
  if (onCall) { st = await S.save({ handsFree: e.target.checked }); return; }
  if (e.target.checked && !st.ears) { e.target.checked = false; say('I need your Groq key to hear you. Add it in Settings.'); return; }
  st = await S.save({ handsFree: e.target.checked }); if (mode === 'idle' || mode === 'waiting') rest(); else if (!st.handsFree) ear.pause();
};
/* Clap to talk */
let learning = null;
const claps = new ClapEar({
  onClap(loud) {
    if (learning) return learning(loud);
    if (!st.clap || onCall || $('dialog[open]') || mode === 'listening' || mode === 'thinking') return;
    turn++; hearing = false; S.clapped().catch(() => {}); did('Heard your clap'); talk();
  },
  onLost() { if (learning) learning(0); else clapTrouble(); },
});
function clapTrouble(e) { if (e) console.warn(e); claps.stop(); st.clap = false; $('#clap').checked = false; if (mode === 'idle' || mode === 'waiting') setMode(mode); say("I can't use your microphone to hear claps. Check it's plugged in and allowed in Windows privacy settings."); }
/** The microphone is only open for claps while the switch is on. */
async function clapReady() { $('#clap').checked = !!(st.clap && st.ears) || !!learning; if (learning) return; if (!st.clap || !st.ears) return claps.stop(); claps.level = st.clapLevel; try { await claps.start(); if (!st.clap) claps.stop(); } catch (e) { clapTrouble(e); } }
$('#clap').onchange = async (e) => {
  const on = e.target.checked;
  if (!on) { learning?.(0, true); st = await S.save({ clap: false }); claps.stop(); if (mode === 'idle' || mode === 'waiting') setMode(mode); return; }
  if (!st.ears) { e.target.checked = false; say('I need your Groq key to hear you. Add it in Settings.'); return; }
  if (mode === 'speaking' || mode === 'thinking') { hush(); mode = 'idle'; rest(); }
  claps.level = 0; let timer; const heard = new Promise((r) => { learning = (loud, quit) => r({ loud, quit }); timer = setTimeout(() => r({ loud: 0 }), 15000); });
  try { await claps.start(); } catch (err) { clearTimeout(timer); learning = null; return clapTrouble(err); }
  you(''); say('Clap once, from where you usually sit or stand.');
  const { loud, quit } = await heard; clearTimeout(timer); learning = null; if (quit) { say(''); return; }
  if (!loud) { claps.stop(); $('#clap').checked = false; say("I didn't hear a clap. Turn the switch on and try again, a little louder or closer."); return; }
  st = await S.save({ clap: true, clapLevel: loud }); claps.level = loud; say('Got it. Clap whenever you want me.'); if (mode === 'idle' || mode === 'waiting') setMode(mode);
};
addEventListener('keydown', (e) => {
  if ($('dialog[open]')) return;
  if (e.key === 'Escape') { if (mode !== 'idle' && mode !== 'waiting') $('#stop').onclick(); }
  if (e.code === 'Space' && !e.repeat && !e.target.closest('input,button:not(#touch),select')) { e.preventDefault(); talk(); }
  if (e.key === 'F11') S.full();
});
/* Hand control */
const view = $('#hand-view'), pen = view.getContext('2d'), KEY = () => getComputedStyle(document.body).getPropertyValue('--key');
let trailNote = 0;
const hands = new Hands({ model: () => S.handModel(), onHand(h, points, why) {
  if (why === 'gone') { did('Your camera went away'); return handControl(false); }
  S.hand(h && { x: h.x, y: h.y, grab: h.grab, two: h.two, sign: h.sign, held: !asking && /^thumb/.test(h.sign) ? 0 : h.held, turning: h.turning, swipe: h.swipe });
  const doing = !h ? '' : h.two ? 'stretch' : h.grab ? 'grab' : h.turning ? 'point' : h.sign || ''; for (const li of $$('#signs li')) li.classList.toggle('on', li.dataset.sign.split(' ').includes(doing));
  if (h?.act) handSign(h.act); if (h?.turn) S.handAct('volume', h.turn).catch(() => {});
  pen.clearRect(0, 0, 560, 320); if (!points?.length) { if (Date.now() > trailNote) $('#hand-tip').textContent = 'Hold your hand up to the camera.'; return; }
  const at = (p) => [(1 - p.x) * 400 + 80, p.y * 300 + 10]; pen.strokeStyle = h.grab ? '#6ff0b6' : KEY(); pen.lineWidth = 3; pen.lineCap = 'round'; pen.fillStyle = '#f7f2fa';
  for (const one of points) { pen.beginPath(); for (const [a, b] of BONES) { pen.moveTo(...at(one[a])); pen.lineTo(...at(one[b])); } pen.stroke(); for (const p of one) { pen.beginPath(); pen.arc(...at(p), 4.5, 0, 7); pen.fill(); } }
  if (Date.now() > trailNote) $('#hand-tip').textContent = h.two ? 'Stretching. Move your hands apart or together.' : h.grab ? 'Holding. Open your hand to drop.' : h.turning ? 'Turning the volume.' : '';
} });
function handSign(act) {
  if ((act === 'yes' || act === 'no') && !asking) return; // thumbs only count when there's a question
  S.handAct(act).catch((e) => did(e.message)); if (act === 'yes' || act === 'no') S.confirm(act === 'yes'); else if (act === 'listen' && mode !== 'listening') talk();
}
let handBusy = false;
async function handControl(on) {
  if (handBusy) return; handBusy = true; const b = $('#hand'); b.disabled = true; b.textContent = on ? 'Starting camera…' : 'Hand control';
  try { if (on) { await S.handOn(true); await hands.start(); } else { hands.stop(); await S.handOn(false); } } catch (e) { on = false; hands.stop(); S.handOn(false).catch(() => {}); console.warn(e); did(e.name === 'NotFoundError' ? "I can't find a camera." : e.name === 'NotAllowedError' || e.name === 'NotReadableError' ? "I can't use your camera. Close other apps that use it, and check Windows privacy settings." : e.message); }
  handBusy = false; b.disabled = false; b.textContent = on ? 'Stop hand control' : 'Hand control'; b.setAttribute('aria-pressed', on); document.body.classList.toggle('hands', on); $('article[data-topic=hand]').hidden = !on; layout();
}
async function takePhoto() {
  let stream = null, own = null;
  try {
    let v = hands.on ? hands.video : null;
    if (!v) { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } }, audio: false }); v = own = Object.assign(document.createElement('video'), { srcObject: stream, muted: true }); await own.play(); await new Promise((r) => setTimeout(r, 900)); } // cameras need a moment to adjust to the light
    const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight }); c.getContext('2d').drawImage(v, 0, 0);
    S.photo(new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))).arrayBuffer()));
  } catch (e) { console.warn(e); S.photo(null); } finally { for (const t of stream?.getTracks() || []) t.stop(); }
}
$('#hand').onclick = () => handControl(!hands.on);

let battery = null; navigator.getBattery?.().then((b) => { battery = b; });
function meters() {
  const rows = [['Processor', stats.cpu], ['Memory', stats.memory], ['Disk', stats.disk], ...(battery && !(battery.charging && battery.level === 1) ? [[battery.charging ? 'Charging' : 'Battery', Math.round(battery.level * 100)]] : [])].filter((r) => r[1] !== null && r[1] !== undefined);
  return [el('div', { className: 'meters' }, ...rows.flatMap(([n, v]) => { const i = el('i'); i.style.setProperty('--v', `${v}%`); return [el('span', { textContent: n }), i, `${v}%`]; }))];
}
const tick = () => { const n = new Date(); $('#clock').textContent = n.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); $('#date').textContent = n.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
tick(); setInterval(tick, 1000);
let tall = false;
$('#shape').onclick = () => { tall = !tall; $('#shape').textContent = tall ? 'Wide shape' : 'Phone shape'; S.shape(tall); };
$('#full').onclick = () => S.full();
$('#practice-off').onclick = async () => { hush(); await refresh(await S.practice(false)); mode = 'idle'; rest(); say(''); you(''); if (!st.ready) openSettings('groq'); };

async function refresh(x) {
  const lost = st?.practice !== x.practice; st = x;
  $('#name').textContent = document.title = st.name; $('#words').placeholder = st.practice ? 'Try: what did Daniel say?' : `Ask ${st.name} anything`; $('#words').setAttribute('aria-label', `Type to ${st.name}`);
  $('#practice-off').hidden = !st.practice; $('#hands').checked = st.handsFree && st.ears; clapReady();
  if (lost && !st.practice) for (const k of ['weather', 'calendar', 'mail', 'todo', 'news']) $(`article[data-topic=${k}] .body`).replaceChildren();
  emptyPanels(); if (mode === 'idle' || mode === 'waiting') setMode(mode);
}

/* Settings */
const sheet = $('#settings');
async function openSettings(where) {
  fill(); if (!sheet.open) sheet.showModal();
  const at = where === 'place' ? $('[data-save=place]') : where ? $(`[data-connect=${where}]`) : null;
  if (at) { at.scrollIntoView({ block: 'center' }); (at.matches('input') ? at : $('input', at)).focus({ preventScroll: true }); }
  try { const v = await S.voices(); if (v.length) $('[data-save=elevenVoice]').replaceChildren(...v.map((x) => new Option(x.about ? `${x.name}, ${x.about}` : x.name, x.id, false, x.id === (st.elevenVoice || 'JBFqnCBsd6RMkjVDRZzb')))); } catch (e) { tell($('[data-connect=eleven]'), e.message, true); }
}
function fill() {
  $('[data-save=brain]').replaceChildren(...st.brains.map((b) => new Option(b.label, b.id))); const b = st.brains.find((x) => x.id === st.brain);
  $('[data-save=model]').replaceChildren(...b.models.map(([id, n]) => new Option(n, id))); $('[data-save=groqVoice]').replaceChildren(...st.groqVoices.map((v) => new Option(v[0].toUpperCase() + v.slice(1), v)));
  for (const i of $$('[data-save]')) { const v = st[i.dataset.save]; if (i.type === 'checkbox') i.checked = v; else if (i.dataset.save !== 'elevenVoice') i.value = v; }
  $('#other-key').hidden = st.brain === 'groq'; $('#other-key').dataset.connect = st.brain; $('#other-key .a').dataset.link = st.brain; $('#el-row').hidden = !st.hasEleven; $('#gr-row').hidden = !st.ears;
  const on = { groq: st.ears, eleven: st.hasEleven, mail: st.mail.on, calendars: st.calendars > 0, telegram: st.phone.bot }; phoneRows(); callRows();
  $('[data-address]').value ||= st.mail.address;
  for (const c of $$('[data-connect]')) { const k = c.dataset.connect, yes = k in on ? on[k] : b.hasKey; if (yes && !$('.said', c).textContent) tell(c, 'Connected.'); $('[data-off]', c)?.remove(); if (yes) { const off = el('button', { type: 'button', textContent: 'Disconnect', onclick: async () => { const s = await S.disconnect(k); $('.said', c).textContent = ''; await refresh(s); fill(); } }); off.dataset.off = ''; $('.row', c).append(off); } }
  $('#facts').hidden = !st.facts.length; $('#facts ul').replaceChildren(...st.facts.map((f) => el('li', {}, f, el('button', { type: 'button', textContent: 'Forget', onclick: async () => { await refresh(await S.save({ forgetFact: f })); fill(); } }))));
}
function phoneRows() {
  const p = st.phone, c = $('fieldset[data-connect=telegram]');
  $('#pairing').hidden = !p.bot; $('#awake-row').hidden = !p.on; $('#pair').textContent = p.on ? 'Link a different phone' : $('#pair-code').hidden ? 'Link my phone' : 'Get a new code';
  $('#pair-words').textContent = p.on ? `Linked to ${p.who}. Nobody else gets an answer.` : $('#pair-code').hidden ? 'Press the button, then send the code to your bot. That locks it to you.' : `Send this code to ${p.link ? `@${p.link}` : 'your bot'} in Telegram. It lasts ten minutes.`;
  if (p.problem) tell(c, p.problem, true); else if (p.on) tell(c, 'Connected.');
  $('#shared').replaceChildren(...st.shared.map((d) => el('li', {}, d, el('button', { type: 'button', textContent: 'Stop sharing', onclick: async () => { await refresh(await S.save({ unshare: d })); phoneRows(); } }))));
}
function callRows() {
  const c = st.calls, box = $('#calls'); box.hidden = !st.phone.on || !st.calls.offered;
  $('#calls-in').hidden = c.on; $('#calls-on').hidden = !c.on; $('#call-now').disabled = c.state !== 'ready' || !c.met;
  const name = c.name || c.phone ? `${c.name || 'Sterling'}${c.phone ? `, ${c.phone}` : ''}` : 'the spare account';
  $('#calls-now').textContent = !c.on ? c.words || '' : c.state === 'ready' ? (c.met ? `Ready. Call ${name} from Telegram on your phone, or press the button.` : `Almost there. On your phone, save ${name} as a contact, then send it any message in Telegram, so we can meet.`) : c.state === 'trouble' ? c.words : 'Connecting to Telegram…';
}
const callWork = (button, fn) => { $(button).onclick = async (e) => { const b = e.currentTarget; b.disabled = true; tell($('#calls'), ''); try { await fn(Object.fromEntries($$('[data-c]').map((i) => [i.dataset.c, i.value]))); } catch (err) { tell($('#calls'), err.message, true); } finally { b.disabled = false; if (button === '#call-now') callRows(); } }; };
callWork('#calls-code', async (v) => { tell($('#calls'), 'Asking Telegram…'); const words = await S.callsCode(v); tell($('#calls'), words); $('#calls-step2').hidden = false; $('#calls-pass').hidden = true; $('[data-c=code]').focus(); });
callWork('#calls-sign', async (v) => { tell($('#calls'), 'Signing in…'); const r = await S.callsSignIn(v); if (r.password) { $('#calls-pass').hidden = false; $('[data-c=password]').focus(); return tell($('#calls'), 'This account has a password too. Add it, then sign in.'); } for (const i of $$('[data-c]')) i.value = ''; $('#calls-step2').hidden = true; tell($('#calls'), ''); await refresh(r.state); callRows(); });
callWork('#call-now', async () => { await S.callNow(); tell($('#calls'), 'Ringing your phone…'); });
callWork('#calls-off', async () => { await refresh(await S.callsOff()); callRows(); });
const share = (usual) => async () => { await refresh(await S.share(usual)); phoneRows(); };
$('#share-usual').onclick = share(true); $('#share-pick').onclick = share(false);
$('#pair').onclick = async () => { const code = await S.pair(); await refresh(await S.state()); $('#pair-code').textContent = `${code.slice(0, 4)} ${code.slice(4)}`; $('#pair-code').hidden = false; phoneRows(); };
const tell = (c, words, bad = false) => { const p = $('.said', c); p.textContent = words; p.classList.toggle('bad', bad); };
for (const i of $$('[data-save]')) i.onchange = async () => { await refresh(await S.save({ [i.dataset.save]: i.type === 'checkbox' ? i.checked : i.value })); fill(); if (['place', 'news'].includes(i.dataset.save)) S.glance(); };
for (const c of $$('[data-connect],#other-key')) $('[data-go]', c).onclick = async (e) => {
  const go = e.target, box = $('[data-value]', c); go.disabled = true; tell(c, 'Checking…');
  try { const r = await S.connect(c.dataset.connect, { value: box.value, address: $('[data-address]', c)?.value, host: $('[data-host]', c)?.value }); box.value = ''; tell(c, r.said); await refresh(r.state); fill(); if (c.dataset.connect === 'eleven') openSettings(); } catch (err) { tell(c, err.message, true); } finally { go.disabled = false; }
};
document.addEventListener('click', (e) => { const l = e.target.closest?.('[data-link]')?.dataset.link; if (l) S.link(l); });
$('#open-settings').onclick = () => openSettings();
$('#hear-voice').onclick = () => mouth.speak([{ text: `Hello${st.call ? `, ${st.call}` : ''}. I'm ${st.name}. This is how I'll sound.` }]);
sheet.onclose = () => { mouth.stop(); if (st.ready && !st.seen) S.save({ seen: true }); if (mode === 'idle' || mode === 'waiting') rest(); };

$('#w-practice').onclick = async () => { $('#welcome').close(); await S.save({ seen: true }); await refresh(await S.practice(true)); say('Press Brief me, or type a question.'); };
$('#w-setup').onclick = async () => { $('#welcome').close(); await S.save({ seen: true }); refresh(await S.state()); openSettings('groq'); };

refresh(await S.state()).then(() => { if (!st.seen && !st.ready) $('#welcome').showModal(); else if (!st.ready) say('Add your Groq key in Settings to begin.'); S.glance(); rest(); });
