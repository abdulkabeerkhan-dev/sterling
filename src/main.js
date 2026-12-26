'use strict';
const { app, BrowserWindow, ipcMain, shell, safeStorage, Menu, Tray, nativeImage, dialog, powerSaveBlocker, powerMonitor, clipboard, desktopCapturer } = require('electron');
const fs = require('fs');
const path = require('path');
const { PROVIDERS, connect, FriendlyError } = require('./brain/providers');
const { Assistant, briefing } = require('./brain/assistant');
const { makeTools } = require('./brain/tools');
const demo = require('./brain/practice');
const web = require('./sources/web');
const cal = require('./sources/calendar');
const mail = require('./sources/mail');
const apps = require('./sources/apps');
const speech = require('./voice');
const files = require('./sources/files');
const { stats } = require('./stats');
const { Hand, screens, idOf } = require('./pc/hand');
const { Control, about } = require('./pc/control');
const { readFile } = require('./sources/read');
const { see, video } = require('./sources/see');
const pc = process.platform === 'win32' ? require('./pc/windows') : require('./pc/none');
const { Telegram } = require('./telegram');
const childProcess = require('child_process');
const { Conversation } = require('./calls/conversation');

const ICON = path.join(__dirname, 'ui', 'icon.png');
const QUIET = process.argv.includes('--quiet');
let win, tray, quitting = false, settings = {}, practice = false, assistant = null, running = null, answer = null, voiceList = null;
let practiceTodo = [], practiceFacts = [];
const timers = new Map();

const file = () => path.join(app.getPath('userData'), 'settings.json');
function load() { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } }
function store() { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(`${file()}.new`, JSON.stringify(settings, null, 2)); fs.renameSync(`${file()}.new`, file()); }

/** Keys, the email password and calendar links are locked with Windows' own encryption. The window never gets them back. */
function secret(name) {
  const locked = settings.locked?.[name];
  if (locked) { try { return safeStorage.decryptString(Buffer.from(locked, 'base64')); } catch { /* saved by another Windows user */ } }
  return PROVIDERS[name] ? process.env[PROVIDERS[name].env] || '' : '';
}
function lock(name, value) {
  if (!safeStorage.isEncryptionAvailable()) throw new FriendlyError("This computer can't lock secrets safely, so I didn't save it.");
  settings.locked = { ...settings.locked, [name]: safeStorage.encryptString(value).toString('base64') };
  store();
}

const send = (x) => { if (win && !win.isDestroyed()) win.webContents.send('sterling', x); };
const me = () => ({ name: settings.name || 'Sterling', user: settings.user || '', call: settings.call || '', place: settings.place || '', facts: practice ? practiceFacts : settings.facts || [] });
const brain = () => (PROVIDERS[settings.brain] ? settings.brain : 'groq');
const model = () => settings.models?.[brain()] || PROVIDERS[brain()].models[0][0];
const links = () => secret('calendars').split('\n').filter(Boolean);
const account = () => ({ address: settings.mail?.address || '', host: settings.mail?.host || '', password: secret('mail') });

const real = {
  get has() { return { weather: !!settings.place, calendar: links().length > 0, mail: !!(settings.mail?.address && secret('mail')), news: settings.news !== 'none' }; },
  async calendar(a, b) { if (!links().length) throw new FriendlyError('Your calendar is not connected yet. You can add it in Settings.'); return cal.events(links(), a, b); },
  async mails(q) { if (!real.has.mail) throw new FriendlyError('Your email is not connected yet. You can add it in Settings.'); return mail.list(account(), q); },
  async readMail(id) { if (!real.has.mail) throw new FriendlyError('Your email is not connected yet.'); return mail.read(account(), id); },
  async weather(place) { const p = place || settings.place; if (!p) throw new FriendlyError('I need your town first. You can add it in Settings.'); return web.weather(p); },
  headlines: () => web.headlines(settings.news && settings.news !== 'none' ? settings.news : 'uk'),
  lookUp: (t) => web.lookUp(t),
};
let source = real;

const open = async (url) => { if (!/^https?:\/\//i.test(url)) throw new Error('Only web addresses.'); await shell.openExternal(url); };
function ring(r) {
  const left = r.at - Date.now();
  timers.set(r.id, setTimeout(() => {
    if (left > 2e9) return ring(r); // timers can't run longer than 24 days
    timers.delete(r.id); settings.reminders = (settings.reminders || []).filter((x) => x.id !== r.id); store();
    const words = `${me().call ? `${me().call}, a reminder` : 'A reminder'}: ${r.text}.`;
    if (settings.callReminders && !practice && dial(words)) return;
    show(); send({ type: 'reply', alarm: true, parts: [part('note', words)] });
  }, Math.max(500, Math.min(left, 2e9))));
}
const desk = {
  open,
  async compose({ to, subject, body }) {
    const gmail = !settings.mail?.address || /@(gmail|googlemail)\.com$/i.test(settings.mail.address);
    const q = `${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    await shell.openExternal(gmail ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${q}` : `mailto:${encodeURIComponent(to)}?subject=${q}`);
  },
  async openApp(name) {
    if (process.platform !== 'win32') return null;
    const hit = apps.find(name);
    if (!hit) return null;
    if (hit.uri) await shell.openExternal(hit.uri); else { const why = await shell.openPath(hit.path); if (why) throw new FriendlyError(`${hit.name} wouldn't open.`); }
    return hit.name;
  },
  remind(at, text) { const r = { id: `${Date.now()}-${Math.random()}`, at, text: text.replace(/[.!?\s]+$/, '') }; settings.reminders = [...(settings.reminders || []), r]; store(); ring(r); return r; },
  todo(action, text) {
    let list = practice ? practiceTodo : settings.todo || [];
    if (action === 'add' && text) list = [...list, text];
    if (action === 'done') { const l = text.toLowerCase(), hit = list.find((x) => x.toLowerCase() === l) || list.find((x) => x.toLowerCase().includes(l) || l.includes(x.toLowerCase())); if (!l || !hit) throw new Error('No such item on the list.'); list = list.filter((x) => x !== hit); }
    if (practice) practiceTodo = list; else if (action !== 'list') { settings.todo = list; store(); }
    return list;
  },
  remember(fact) { if (practice) practiceFacts = [...practiceFacts, fact]; else { settings.facts = [...(settings.facts || []), fact].slice(-40); store(); } },
};

const engine = () => { const v = settings.voice || 'auto'; if (v !== 'system' && v !== 'groq' && secret('eleven')) return 'eleven'; if (v !== 'system' && v !== 'eleven' && secret('groq') && (v === 'groq' || !practice)) return 'groq'; return 'system'; };
const part = (topic, text) => ({ topic, text, pieces: speech.pieces(text, engine() === 'groq' ? 190 : 260) });
const panel = (which, data) => send({ type: 'panel', which, data });
const confirm = (question) => new Promise((ok) => {
  if (running?.signal.aborted) return ok(false);
  answer = (yes) => { answer = null; send({ type: 'confirm', question: null }); ok(yes); };
  running?.signal.addEventListener('abort', () => answer?.(false), { once: true });
  send({ type: 'confirm', question });
});

/* Hand control. The camera only opens while this is on, and it always starts off. */
const hand = { it: null };

/* This computer */
let photo = null, seeing = false;
const control = new Control({ pc, screens, clipboard, mine: () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).map(idOf) });
const pcDesk = Object.assign(control, {
  status: () => ({ ...stats(), ...about() }),
  video,
  folder: (name) => app.getPath(name === 'desktop' ? 'desktop' : 'downloads'),
  hands: (on) => send({ type: 'hands', on }),
  /** Takes one picture, shows it on screen, and asks about it. Nothing is kept. */
  async look(at, question, show) {
    const key = secret('groq'); if (!key) throw new FriendlyError('I need your Groq key to look at things. Add it in Settings.');
    let image;
    if (at === 'camera') {
      seeing = true;
      try { image = await new Promise((ok, no) => { const t = setTimeout(() => no(new FriendlyError("Your camera didn't answer.")), 12e3); photo = (b) => { clearTimeout(t); photo = null; if (b) ok(Buffer.from(b)); else no(new FriendlyError("I can't use your camera. Check it's plugged in, and that no other app is using it.")); }; send({ type: 'photo' }); }); } finally { seeing = false; photo = null; }
    } else {
      const w = control.find(''), here = w && control.mover.screenOf(w), all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1600, height: 1000 } });
      const s = all.find((x) => here && x.display_id === String(here.id)) || all[0]; if (!s || s.thumbnail.isEmpty()) throw new FriendlyError("I couldn't see your screen."); image = s.thumbnail.toJPEG(78);
    }
    show('screen', { src: `data:image/jpeg;base64,${image.toString('base64')}`, camera: at === 'camera' });
    return see({ key, image, question, signal: running?.signal });
  },
});

/* Phone */
const PHONE_TOOLS = ['calendar', 'emails', 'read_email', 'weather', 'headlines', 'look_up', 'open_app', 'remind', 'todo', 'remember', 'briefing', 'find_files', 'send_to_phone', 'read_file', 'computer', 'computer_status', 'look'];
let bot = null, botStatus = '', phoneAssistant = null, phoneBrief = false, awake = null, heardVoice = null, toldTray = false;
const shared = () => (settings.shared || []).filter((d) => fs.existsSync(d));
const phoneDesk = {
  async find(search) {
    if (!shared().length) throw new FriendlyError('No folders are shared yet. Pick some in Settings, under Files.');
    const r = await files.find(shared(), search);
    return { cut: r.cut, files: r.files.map((f) => ({ ...f, folder: path.basename(f.dir) })) };
  },
  linked: () => !!bot?.owner,
  async mustBeShared(file) { if (!(await files.allowed(file, shared()).catch(() => false))) throw new FriendlyError("That file isn't in a folder you share with me."); },
  async read(file) { await phoneDesk.mustBeShared(file); return readFile(file); },
  async open(file) {
    await phoneDesk.mustBeShared(file);
    if (!/\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|rtf|od[tsp]|jpe?g|png|gif|webp|heic|bmp|mp4|mov|mkv|webm|avi|mp3|wav|m4a|flac)$/i.test(file)) throw new FriendlyError("I only open documents, pictures, music and videos.");
    const why = await shell.openPath(file); if (why) throw new FriendlyError("That file wouldn't open.");
  },
  async send(file) {
    if (!bot?.owner) throw new FriendlyError('Your phone is not connected yet. You can add it in Settings.');
    if (!(await files.allowed(file, shared()).catch(() => false))) throw new FriendlyError("I can't send that file. It isn't in a folder you share.");
    await bot.sendFile(file);
  },
};
/** The window turns a voice note into the plain WAV that the hearing service takes. */
const toWav = (bytes) => new Promise((ok, no) => {
  const t = setTimeout(() => { heardVoice = null; no(new FriendlyError("I couldn't play that voice note. Try typing it.")); }, 20e3);
  heardVoice = (wav) => { clearTimeout(t); heardVoice = null; if (wav) ok(wav); else no(new FriendlyError("I couldn't play that voice note. Try typing it.")); };
  send({ type: 'decode', bytes });
});
async function fromPhone({ text: typed, voice }) {
  if (practice) return bot.say("I'm in a practice run on your laptop. End it there first.");
  let words = typed;
  if (voice) {
    const key = secret('groq');
    if (!key) throw new FriendlyError('I need your Groq key to hear voice notes. Add it in Settings on your laptop.');
    words = await speech.hear({ key, wav: await toWav(voice), name: me().name });
    if (speech.nothing(words)) return bot.say("I couldn't make out any words. Try again?");
    words = speech.called(words, me().name) || words;
  }
  send({ type: 'phone', said: words });
  let say = '';
  try {
    phoneBrief = false;
    phoneAssistant ||= new Assistant({ ai: getAi(), me: () => ({ ...me(), onPhone: true }), tools: makeTools({ sources: real, desk, show: panel, confirm: async () => false, onBriefing: () => { phoneBrief = true; }, phone: phoneDesk, pc: pcDesk, only: [...PHONE_TOOLS, 'call_me'], line: { dial: (w) => { if (!dial(w)) throw new FriendlyError('Calls are not set up yet. You can do that in Settings on your laptop.'); } } }) });
    say = await phoneAssistant.ask(words);
    if (phoneBrief) say = (await briefing({ ai: getAi(), sources: real, desk, me: me(), show: panel, signal: null })).parts.map((p) => p.text).join('\n\n');
    say ||= 'Done.';
    await bot.say(say);
  } finally { send({ type: 'phone', reply: say }); }
  if (voice && secret('eleven') && say.length < 1500) try { await bot.sendVoice(await speech.eleven({ key: secret('eleven'), voice: settings.elevenVoice, text: say })); } catch (e) { console.error('Voice note:', e.message); }
}
/* Calls. Sterling's own Telegram account rings yours, or picks up when you ring it. */
// Real calls work in tests, but haven't been proved on a Windows PC yet. Set STERLING_CALLS=1 to try them.
const CALLS = process.env.STERLING_CALLS === '1';
let callLogin = null, calls = null, callInfo = { state: 'off', words: '' }, talk = null, opening = '', reply = null, dialled = false;
const callSound = async (words) => {
  const el = async () => speech.to48k(Buffer.from(await speech.eleven({ key: secret('eleven'), voice: settings.elevenVoice, text: words, format: 'pcm_24000' })), 24000);
  const gr = async () => { const w = speech.openWav(Buffer.from(await speech.groqVoice({ key: secret('groq'), voice: settings.groqVoice, text: words }))); return speech.to48k(w.pcm, w.rate); };
  if (secret('eleven') && settings.voice !== 'groq') { try { return await el(); } catch (e) { console.error('Call voice:', e.message); } }
  return gr();
};
const callState = (now, words = '') => { callInfo = { ...callInfo, state: now, words }; send({ type: 'state', state: state() }); };
function toCalls(m) { if (calls?.connected) calls.send(m, () => {}); }
/** Sends one request to the calls process and waits for its answer. */
const askCalls = (m, ...good) => new Promise((ok, no) => {
  if (reply) return no(new FriendlyError('Still working on the last step.'));
  const t = setTimeout(() => { reply = null; no(new FriendlyError("Telegram didn't answer. Check your internet, then try again.")); }, 60e3);
  reply = (x) => { if (x.type === 'problem' ? ![m.type, 'all'].includes(x.during) : !good.includes(x.type)) return; clearTimeout(t); reply = null; if (x.type === 'problem') no(new FriendlyError(x.words)); else ok(x); };
  runCalls(); toCalls(m);
});
const startHelper = (file, node) => childProcess.fork(file, [], { execPath: node, execArgv: [], windowsHide: true, stdio: app.isPackaged ? ['ignore', 'ignore', 'ignore', 'ipc'] : ['ignore', 'inherit', 'inherit', 'ipc'] });
function runCalls() {
  if (calls) return;
  // The download carries its own Node beside the app. From the source folder, it uses the Node you started it with.
  const own = path.join(process.resourcesPath, 'calls');
  const p = calls = app.isPackaged ? startHelper(path.join(own, 'worker.js'), path.join(own, 'node.exe')) : startHelper(path.join(__dirname, 'calls', 'worker.js'), process.env.npm_node_execpath || 'node');
  p.on('error', (e) => { console.error('Calls:', e.message); p.emit('exit'); });
  p.on('message', fromCalls);
  p.on('exit', () => { if (calls !== p) return; calls = null; endTalk(); if (dialled) missed("The call didn't connect."); reply?.({ type: 'problem', during: 'all', words: 'The call engine stopped. Try again.' }); if (secret('calls') && callInfo.state !== 'dead') { callState('trouble', 'Calls stopped. Trying again in a minute.'); setTimeout(startCalls, 6e4); } });
}
function startCalls() {
  if (!CALLS || !secret('calls') || !settings.phone) return;
  const old = calls; calls = null; old?.kill();
  runCalls(); callState('starting');
  const { apiId, apiHash, session } = JSON.parse(secret('calls'));
  toCalls({ type: 'start', session, apiId, apiHash, ownerId: settings.phone.id, known: settings.callPeer });
}
function stopCalls() { const p = calls; calls = null; p?.kill(); endTalk(); dialled = false; callState(secret('calls') ? 'waiting' : 'off'); }
function endTalk() { if (!talk) return; talk.stop(); talk = null; send({ type: 'call', over: true }); }
async function fromCalls(x) {
  reply?.(x);
  if (x.type === 'sound') return talk?.sound(Buffer.from(x.pcm, 'base64'));
  if (x.type === 'met') { settings.callPeer = x.peer; store(); callInfo.met = true; return send({ type: 'state', state: state() }); }
  if (x.type === 'ready') { callInfo = { name: x.name, phone: x.phone, username: x.username, met: x.met }; return callState('ready'); }
  if (x.type === 'problem' && x.during === 'start') { if (x.dead) { delete settings.locked.calls; store(); } return callState(x.dead ? 'dead' : 'trouble', x.words); }
  if (x.type === 'problem' && x.during === 'dial') return missed(x.words);
  if (x.type === 'connected') return beginTalk();
  if (x.type === 'ended') { const spoke = !!talk; endTalk(); if (dialled && !spoke) missed(x.why === 'no-answer' || x.why === 'declined' || x.why === 'busy' ? '' : "The call didn't connect."); dialled = false; opening = ''; }
}
/** A call that didn't land becomes a message, so nothing gets lost. */
function missed(why) { const w = opening; dialled = false; opening = ''; if (bot?.owner && w) bot.say(`I tried to call you.${why ? ` ${why}` : ''}\n\n${w}`).catch(() => {}); send({ type: 'note', text: why || "You didn't pick up, so I sent a message." }); }
const canCall = () => callInfo.state === 'ready' && !!settings.callPeer && !!(secret('eleven') || secret('groq'));
function dial(words) { if (!canCall() || talk || dialled) return false; dialled = true; opening = words; toCalls({ type: 'dial' }); return true; }
async function beginTalk() {
  const { Cutter } = await import('./ui/cut.mjs');
  running?.abort(); answer?.(false);
  const line = { play: (pcm) => toCalls({ type: 'play', pcm: pcm.toString('base64') }), hush: () => toCalls({ type: 'hush' }), hangUp: () => toCalls({ type: 'hangUp' }) };
  const mine = () => talk; let wants = false, bye = false, who = null;
  const t = talk = new Conversation({ line, Cutter, say: callSound, show: (x) => send({ type: 'call', ...x }),
    hear: async (wav) => { const w = await speech.hear({ key: secret('groq'), wav: Buffer.from(wav), name: me().name }); return speech.nothing(w) ? '' : w; },
    ask: async (words) => {
      try {
        who ||= new Assistant({ ai: getAi(), me: () => ({ ...me(), onCall: true }), tools: makeTools({ sources: real, desk, show: panel, confirm: async () => false, onBriefing: () => { wants = true; }, phone: phoneDesk, pc: pcDesk, only: [...PHONE_TOOLS, 'hang_up'], line: { hangUp: () => { bye = true; } } }) });
        if (first) { who.log.push({ role: 'user', text: 'Hello?' }, { role: 'assistant', raw: getAi().said(first), text: first, calls: [] }); first = ''; }
        wants = false; let say = await who.ask(words);
        if (wants) say = (await briefing({ ai: getAi(), sources: real, desk, me: me(), show: panel, signal: null })).parts.map((p) => p.text).join(' ');
        if (bye && mine() === t) { t.ending = true; say ||= 'Bye for now.'; }
        return say || 'Done.';
      } catch (e) { if (e instanceof FriendlyError) throw Object.assign(new Error(e.message), { friendly: e.message }); console.error(e); throw e; }
    } });
  let first = opening || `Hello${me().call ? `, ${me().call}` : ''}. ${me().name} here.`;
  opening = ''; dialled = false;
  send({ type: 'call', began: true });
  if (practice) return t.close("I'm in a practice run on your laptop. End it there first, then call me back.");
  t.speak(first).catch((e) => { console.error('Call voice:', e.message); bot?.say(`I couldn't speak on that call. ${e instanceof FriendlyError ? e.message : ''}`).catch(() => {}); t.hangUp(); });
}

/** Stops a plugged-in laptop dozing off while the phone link is on. The screen can still go dark. */
function stayAwake() {
  const want = !!bot?.owner && settings.awake !== false && !powerMonitor.isOnBatteryPower();
  if (want && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  if (!want && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
}
function startBot() {
  bot?.stop(); bot = null; botStatus = '';
  const token = secret('telegram');
  if (token) {
    const b = bot = new Telegram({ token, owner: settings.phone?.id || null, onMessage: fromPhone,
      onPaired(who) { if (settings.callPeer && settings.callPeer.id !== String(who.id)) delete settings.callPeer; settings.phone = who; store(); startCalls(); phoneAssistant = null; assistant = null; stayAwake(); b.say(`Connected. Hello, ${who.name}. Try "Send me the pitch deck" or "What's on today?"`).catch(() => {}); send({ type: 'state', state: state() }); },
      onStatus(s, why) { if (b !== bot) return; botStatus = s === 'on' ? '' : s === 'code-gone' ? 'Too many wrong codes. Get a new one.' : why; send({ type: 'state', state: state() }); } });
    b.start();
  }
  stayAwake();
}

function getAi() {
  if (practice) return demo.practice(me);
  const key = secret(brain());
  if (!key) throw new FriendlyError(`Add your ${PROVIDERS[brain()].label} key in Settings first, or try a practice run.`);
  return connect({ id: brain(), key, model: model(), onWait: (ms, why) => send({ type: 'note', text: `Waiting ${Math.ceil(ms / 1000)} seconds for ${why}.` }) });
}
let wantsBriefing = false;
const getAssistant = () => {
  if (!assistant) assistant = new Assistant({ ai: getAi(), me, tools: makeTools({ sources: source, desk, show: panel, confirm, onBriefing: () => { wantsBriefing = true; }, phone: practice ? null : phoneDesk, pc: pcDesk, line: { dial: (w) => { if (!dial(w)) throw new FriendlyError('Calls are not set up yet. You can do that in Settings.'); } } }) });
  return assistant;
};

async function work(fn) {
  running?.abort();
  const mine = running = new AbortController();
  send({ type: 'thinking' });
  try { await fn(mine.signal); } catch (e) {
    if (mine.signal.aborted) return;
    if (!(e instanceof FriendlyError)) console.error(e);
    send({ type: 'reply', failed: true, parts: [part('note', e instanceof FriendlyError ? e.message : 'Something went wrong there. Try that again.')] });
  } finally { if (running === mine) running = null; }
}
const brief = async (signal) => { const r = await briefing({ ai: getAi(), sources: source, desk, me: me(), show: panel, signal }); if (!signal.aborted) send({ type: 'reply', briefing: true, parts: r.parts.map((p) => part(p.topic, p.text)) }); };

/** Fills the panels without speaking. */
async function glance() {
  const t = new Date(), a = new Date(t.getFullYear(), t.getMonth(), t.getDate()), b = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1), has = source.has, src = source;
  const go = (which, p) => p.then((d) => { if (src === source) panel(which, d); }).catch((e) => { if (src === source) panel(which, { problem: e instanceof FriendlyError ? e.message : 'This did not load.' }); });
  panel('todo', { items: desk.todo('list') });
  await Promise.all([has.weather && go('weather', src.weather('')), has.calendar && go('calendar', src.calendar(a, b).then((events) => ({ days: 1, events }))), has.mail && go('mail', src.mails({})), has.news && go('news', src.headlines())].filter(Boolean));
}

function state() {
  return {
    name: me().name, user: settings.user || '', call: settings.call || '', place: settings.place || '', news: settings.news || 'uk', brain: brain(), model: model(),
    brains: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, models: p.models, hasKey: !!secret(id) })),
    ears: !!secret('groq'), hasEleven: !!secret('eleven'), voice: settings.voice || 'auto', engine: engine(), elevenVoice: settings.elevenVoice || '', groqVoice: settings.groqVoice || 'daniel', groqVoices: speech.GROQ_VOICES,
    mail: { address: settings.mail?.address || '', on: real.has.mail }, calendars: links().length, briefAt: settings.briefAt || '', startup: !!settings.startup, handsFree: !!settings.handsFree, clap: !!settings.clap, clapLevel: settings.clapLevel || 0,
    phone: { on: !!settings.phone && !!secret('telegram'), bot: !!secret('telegram'), who: settings.phone?.name || '', link: bot?.name || '', problem: botStatus }, calls: { ...callInfo, offered: CALLS, on: !!secret('calls'), met: !!settings.callPeer, voice: !!(secret('eleven') || secret('groq')) }, callReminders: !!settings.callReminders, callMorning: !!settings.callMorning, shared: settings.shared || [], awake: settings.awake !== false,
    facts: settings.facts || [], has: source.has, practice, ready: !!secret(brain()), seen: !!settings.seen, windows: process.platform === 'win32',
  };
}

const text = (x, n) => String(x ?? '').trim().slice(0, n);
const LINKS = { groq: PROVIDERS.groq.keyUrl, claude: PROVIDERS.claude.keyUrl, xai: PROVIDERS.xai.keyUrl, eleven: 'https://elevenlabs.io/app/settings/api-keys', gmail: 'https://myaccount.google.com/apppasswords', telegramapi: 'https://my.telegram.org/apps', gcal: 'https://calendar.google.com/calendar/r/settings', botfather: 'https://t.me/BotFather', groqvoice: 'https://console.groq.com/playground?model=canopylabs/orpheus-v1-english' };
const handlers = {
  state, glance,
  save(x) {
    for (const [k, n] of [['name', 24], ['user', 40], ['call', 24], ['place', 80]]) if (k in x) settings[k] = text(x[k], n);
    if ('news' in x && (web.FEEDS[x.news] || x.news === 'none')) settings.news = x.news;
    if (PROVIDERS[x.brain]) settings.brain = x.brain;
    if (x.model && PROVIDERS[brain()].models.some(([m]) => m === x.model)) settings.models = { ...settings.models, [brain()]: x.model };
    if (['auto', 'eleven', 'groq', 'system'].includes(x.voice)) settings.voice = x.voice;
    if ('elevenVoice' in x) settings.elevenVoice = text(x.elevenVoice, 60);
    if (speech.GROQ_VOICES.includes(x.groqVoice)) settings.groqVoice = x.groqVoice;
    if ('briefAt' in x && /^(\d\d:\d\d)?$/.test(x.briefAt)) settings.briefAt = x.briefAt;
    if ('handsFree' in x) settings.handsFree = !!x.handsFree;
    if ('clap' in x) settings.clap = !!x.clap;
    if (x.clapLevel > 0 && x.clapLevel <= 1) settings.clapLevel = Number(x.clapLevel);
    if ('awake' in x) { settings.awake = !!x.awake; stayAwake(); }
    for (const k of ['callReminders', 'callMorning']) if (k in x) settings[k] = !!x[k];
    if ('unshare' in x) settings.shared = (settings.shared || []).filter((d) => d !== x.unshare);
    if ('seen' in x) settings.seen = true;
    if ('startup' in x) { settings.startup = !!x.startup; if (process.platform === 'win32' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startup, args: ['--quiet'] }); }
    if ('forgetFact' in x) settings.facts = (settings.facts || []).filter((f) => f !== x.forgetFact);
    store(); assistant = null; phoneAssistant = null; return state();
  },
  /** Checks a key or a connection first, and saves it only if it works. */
  async connect(what, v) {
    const value = text(v.value, 4000);
    if (!value) throw new FriendlyError('Paste it in the box first.');
    let said = 'Connected.';
    if (what === 'eleven') { const found = await speech.voices(value); await speech.eleven({ key: value, voice: found.find((v) => v.name === 'George')?.id || found[0]?.id, text: 'Ready.' }); voiceList = found; lock('eleven', value); said = voiceList.length === 1 ? 'Connected with one voice, George. To pick others, let the key read Voices too.' : `Connected. You have ${voiceList.length} voices to pick from.`; } else if (PROVIDERS[what]) {
      await connect({ id: what, key: value, model: settings.models?.[what] || PROVIDERS[what].models[0][0] }).chat({ system: 'Reply with the word ready.', messages: [{ role: 'user', text: 'Ready?' }], maxTokens: 400 }); lock(what, value);
    } else if (what === 'mail') {
      const address = text(v.address, 120), host = text(v.host, 120);
      const r = await mail.list({ address, host, password: value }, { limit: 1 });
      lock('mail', value); settings.mail = { address, host }; said = `Connected. You have ${r.total} unread from the last 3 days.`;
    } else if (what === 'calendars') {
      const all = value.split(/\s+/).map(cal.cleanLink), from = new Date();
      const r = await cal.events(all, from, new Date(+from + 7 * 864e5));
      lock('calendars', all.join('\n')); said = `Connected. You have ${r.length} ${r.length === 1 ? 'event' : 'events'} in the next 7 days.`;
    } else if (what === 'telegram') {
      if (!/^\d+:[\w-]{30,}$/.test(value)) throw new FriendlyError("That doesn't look like a bot token. It has numbers, a colon, then letters.");
      const m = await new Telegram({ token: value }).check();
      lock('telegram', value); delete settings.phone; store(); startBot(); stopCalls(); bot.name = m.username;
      return { said: `Found your bot, @${m.username}. Now link your phone below.`, state: state() };
    } else throw new Error('No');
    store(); assistant = null; phoneAssistant = null; practice = false; source = real; glance();
    return { said, state: state() };
  },
  disconnect(what) { if (settings.locked) delete settings.locked[what]; if (what === 'mail') delete settings.mail; if (what === 'telegram') { delete settings.phone; store(); startBot(); stopCalls(); } store(); assistant = null; phoneAssistant = null; return state(); },
  async callsCode(x) {
    const apiId = text(x.apiId, 12), apiHash = text(x.apiHash, 40), phone = text(x.phone, 24).replace(/[\s()-]/g, '');
    if (!settings.phone) throw new FriendlyError('Link your phone above first, so I know who may call.');
    if (!/^\d{3,12}$/.test(apiId) || !/^[a-f0-9]{32}$/i.test(apiHash)) throw new FriendlyError('The API ID is a number, and the API hash is 32 letters and numbers. Copy both again.');
    if (!/^\+\d{7,15}$/.test(phone)) throw new FriendlyError('Start the number with + and the country code.');
    const r = await askCalls({ type: 'code', apiId, apiHash, phone }, 'code-sent'); callLogin = { apiId, apiHash };
    return r.inApp ? "Telegram sent a code to the spare account's Telegram app." : 'Telegram sent a code to the spare number.';
  },
  async callsSignIn(x) {
    if (!callLogin) throw new FriendlyError('Send the code first.');
    const r = await askCalls({ type: 'signIn', code: text(x.code, 10).replace(/\D/g, ''), password: String(x.password || ''), ownerId: settings.phone?.id }, 'signed-in', 'need-password');
    if (r.type === 'need-password') return { password: true };
    lock('calls', JSON.stringify({ ...callLogin, session: r.session })); callLogin = null; delete settings.callPeer; store(); startCalls();
    return { state: state() };
  },
  callsOff() { toCalls({ type: 'logout' }); if (settings.locked) delete settings.locked.calls; delete settings.callPeer; store(); callInfo = { state: 'off', words: '' }; return state(); },
  callNow() { if (!dial(`Hello${me().call ? `, ${me().call}` : ''}. ${me().name} here. The line works.`)) throw new FriendlyError('Calls are not ready yet.'); },
  handOn(on) { if (on && pc.missing) throw new FriendlyError('Hand control needs Windows.'); hand.it ||= new Hand({ pc, tell: (x) => send({ type: 'moved', ...x }) }); if (on) hand.it.start(); else hand.it.stop(); },
  photo(b) { photo?.(b instanceof Uint8Array && b.length < 6e6 ? b : null); },
  /** What a hand sign does to the computer. The window handles listening, yes and no itself. */
  async handAct(what, by) {
    if (!hand.it?.on) return; const n = Math.max(-6, Math.min(6, Math.trunc(Number(by) || 0)));
    if (what === 'volume' && n) { control.tap(n > 0 ? 0xaf : 0xae, Math.abs(n)); hand.it.say(n > 0 ? 'Louder' : 'Quieter', Math.sign(n)); }
    if (what === 'play') { await control.computer('play_pause'); hand.it.say('Play or pause'); }
    if (what === 'desktop') { await control.computer('show_desktop'); hand.it.say('Desktop'); }
    if (what === 'listen' || what === 'yes' || what === 'no') hand.it.say({ listen: 'Listening', yes: 'Yes', no: 'No' }[what]);
  },
  /** A clap brings Sterling back if it's minimised or waiting in the tray. */
  clapped() { if (win && (win.isMinimized() || !win.isVisible())) show(); },
  handModel: () => fs.readFileSync(path.join(__dirname, 'ui', 'hand', 'hand_landmarker.task')),
  hangUp() { talk?.hangUp(); },
  pair() { if (!bot) throw new FriendlyError('Connect your bot first.'); delete settings.phone; store(); bot.owner = null; stopCalls(); stayAwake(); return bot.pair(); },
  decoded(wav) { heardVoice?.(wav instanceof Uint8Array ? wav : null); },
  /** Picks folders the phone may ask for files from. */
  async share(usual) {
    let add = [];
    if (usual) add = ['documents', 'desktop', 'downloads'].map((n) => app.getPath(/** @type {any} */ (n))).filter((d) => fs.existsSync(d));
    else { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'], title: 'Pick folders I can find files in', buttonLabel: 'Share these' }); add = r.canceled ? [] : r.filePaths; }
    settings.shared = [...new Set([...(settings.shared || []), ...add])]; store(); return state();
  },
  async voices() { if (!voiceList && secret('eleven')) voiceList = await speech.voices(secret('eleven')); return voiceList || []; },
  practice(on) { running?.abort(); practice = !!on; practiceTodo = ['Book the train to Bath', 'Send Daniel the March figures']; practiceFacts = []; source = practice ? demo.sources() : real; assistant = null; glance(); return state(); },
  ask(words) { const w = text(words, 2000); if (!w) return; work(async (signal) => { wantsBriefing = false; const say = await getAssistant().ask(w, signal); if (signal.aborted) return; if (wantsBriefing) return brief(signal); send({ type: 'reply', parts: [part('talk', say || 'Done.')] }); }); },
  brief() { work(brief); },
  stop() { running?.abort(); answer?.(false); },
  confirm(yes) { answer?.(!!yes); },
  /** mode 'wake' only answers when they say the name. */
  async hear(wav, mode) {
    const key = secret('groq');
    if (!key) throw new FriendlyError('I need your Groq key to hear you. Add it in Settings, or type to me.');
    if (!(wav instanceof Uint8Array) || wav.length > 8e6) throw new Error('No');
    const said = await speech.hear({ key, wav, name: me().name });
    if (speech.nothing(said)) return { said: '', words: null };
    const after = speech.called(said, me().name);
    return { said, words: mode === 'wake' ? after : after || said };
  },
  async say(words) {
    const w = text(words, 400), e = engine();
    if (e === 'eleven') return speech.eleven({ key: secret('eleven'), voice: settings.elevenVoice, text: w });
    if (e === 'groq') return speech.groqVoice({ key: secret('groq'), voice: settings.groqVoice, text: w });
    return null;
  },
  link(id) { if (Object.hasOwn(LINKS, id)) shell.openExternal(LINKS[id]); },
  shape(tall) { win.unmaximize(); win.setFullScreen(false); if (tall) win.setContentSize(540, 960); else win.setContentSize(1360, 820); win.center(); },
  full() { win.setFullScreen(!win.isFullScreen()); },
};

function show() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

/** Speaks the morning briefing once a day, at the time they picked or up to two hours after. */
function morning() {
  const [h, m] = (settings.briefAt || '').split(':').map(Number);
  if (!settings.briefAt || practice || running) return;
  const t = new Date(), today = t.toDateString(), due = +new Date(t.getFullYear(), t.getMonth(), t.getDate(), h, m);
  if (settings.briefedOn === today || +t < due || +t > due + 2 * 36e5 || !secret(brain())) return;
  settings.briefedOn = today; store();
  if (settings.callMorning && canCall()) { briefing({ ai: getAi(), sources: real, desk, me: me(), show: panel, signal: null }).then((r) => { if (!dial(r.parts.map((p) => p.text).join(' '))) work(brief); }).catch(() => work(brief)); return; }
  show(); work(brief);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.on('second-instance', show);
  app.whenReady().then(() => {
    settings = load();
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({ width: 1360, height: 860, minWidth: 400, minHeight: 600, backgroundColor: '#150c1c', title: 'Sterling', icon: ICON, show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    win.once('ready-to-show', () => { if (!QUIET) win.show(); });
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    const micOnly = (contents, permission, details) => contents === wc && permission === 'media' && (hand.it?.on || seeing || !(details?.mediaTypes || []).includes('video') && details?.mediaType !== 'video');
    ipcMain.on('hand', (e, h) => {
      if (e.senderFrame !== wc.mainFrame || !hand.it) return; const n = (v) => Math.min(1, Math.max(0, Number(v) || 0)), at = (p) => ({ x: n(p.x), y: n(p.y) });
      try { hand.it.saw(h && { ...at(h), grab: !!h.grab, two: h.two ? at(h.two) : null, sign: String(h.sign || ''), held: n(h.held), turning: !!h.turning, swipe: ['left', 'right', 'up', 'down'].includes(h.swipe) ? h.swipe : null }); } catch (err) { console.error('Hand:', err.message); }
    });
    wc.session.setPermissionRequestHandler((c, p, done, d) => done(micOnly(c, p, d)));
    wc.session.setPermissionCheckHandler((c, p, _o, d) => micOnly(c, p, d));
    for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, async (e, ...a) => {
      if (e.senderFrame !== wc.mainFrame) throw new Error('No');
      try { return { ok: await /** @type {any} */ (fn)(...a) }; } catch (err) { if (!(err instanceof FriendlyError)) console.error(err); return { error: err instanceof FriendlyError ? err.message : 'Something went wrong. Try again.' }; }
    });
    for (const [ev, on] of [['minimize', false], ['hide', false], ['restore', true], ['show', true]]) win.on(/** @type {any} */ (ev), () => send({ type: 'visible', on }));
    win.on('close', (e) => { if ((settings.startup || settings.phone) && !quitting) { e.preventDefault(); win.hide(); if (!toldTray && process.platform === 'win32') { toldTray = true; tray.displayBalloon({ title: `${me().name} is still running`, content: 'Find it by the clock. Right-click it to quit.' }); } } });
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setToolTip('Sterling');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { label: 'Give my briefing', click: () => { show(); work(brief); } }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', show);
    for (const r of settings.reminders || []) ring(r);
    wc.once('did-finish-load', () => { startBot(); startCalls(); });
    setInterval(() => { if (win.isVisible() && !win.isMinimized()) send({ type: 'stats', ...stats() }); }, 2000);
    powerMonitor.on('on-ac', stayAwake); powerMonitor.on('on-battery', stayAwake);
    wc.once('did-finish-load', () => setTimeout(() => { morning(); setInterval(morning, 20e3); }, 1500));
  });
  app.on('before-quit', () => { quitting = true; hand.it?.stop(); });
  app.on('window-all-closed', () => app.quit());
}
