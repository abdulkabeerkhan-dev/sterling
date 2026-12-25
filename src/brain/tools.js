'use strict';
// Everything the assistant can do. Each tool returns plain data for the AI to talk about,
// and shows the same data on screen. Nothing here can send, delete or buy anything,
// and anything hard to take back asks the user first.
const { FriendlyError } = require('./providers');

const str = (description) => ({ type: 'string', description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const DEFS = [
  ['calendar', "The user's calendar events. Use for anything about their day, week, meetings or free time.", obj({ from: str('First day, YYYY-MM-DD'), days: { type: 'integer', description: 'How many days, 1 to 31' } }, ['from', 'days'])],
  ['emails', "List emails in the user's inbox: sender and subject. With no search, lists unread ones from the last 3 days.", obj({ search: str('A sender or subject word to look for. Leave empty for unread mail.') })],
  ['read_email', 'Read one email in full. Get its id from emails first.', obj({ id: { type: 'integer' } }, ['id'])],
  ['write_email', 'Open a ready-to-check email in the browser. The user presses send themselves.', obj({ to: str('Email address, or empty if unknown'), subject: str('Subject'), body: str('The full message') }, ['to', 'subject', 'body'])],
  ['write_whatsapp', 'Open WhatsApp with a message ready. The user picks the person and presses send themselves. You cannot read WhatsApp.', obj({ text: str('The message') }, ['text'])],
  ['weather', 'Weather now and for the next 3 days.', obj({ place: str("Town, or empty for the user's own town") })],
  ['headlines', "Today's top news stories.", obj({})],
  ['look_up', 'Look up a person, place or thing on Wikipedia. Use when you are not sure of a fact.', obj({ topic: str('What to look up') }, ['topic'])],
  ['open_app', "Open a program on the user's computer.", obj({ name: str('Program name') }, ['name'])],
  ['open_website', 'Open a website or a web search in the browser. Give one of the two.', obj({ address: str('Full address, starting https://'), search: str('Words to search the web for') })],
  ['remind', 'Set a timer or reminder. It is spoken aloud when the time comes.', obj({ minutes: { type: 'number', description: 'Minutes from now' }, text: str('What to say then') }, ['minutes', 'text'])],
  ['todo', "The user's to-do list.", obj({ action: { type: 'string', enum: ['list', 'add', 'done'] }, text: str('The item, for add and done') }, ['action'])],
  ['remember', 'Save a lasting fact the user asks you to remember.', obj({ fact: str('One short sentence') }, ['fact'])],
  ['briefing', "Give the full spoken morning briefing. Use when the user asks for their briefing or says good morning.", obj({})],
  ['find_files', "Find files on the user's laptop by name, inside the folders they share. Newest first when names match equally.", obj({ search: str('Words from the file name, plus a type like pdf, photo or spreadsheet. Empty for the newest files.') }, ['search'])],
  ['send_to_phone', "Send a file to the user's own phone. Get its id from find_files first. If one file clearly fits, send it without asking. If several fit equally, ask which.", obj({ id: { type: 'integer' } }, ['id'])],
  ['read_file', 'Read a document found with find_files: PDF, Word or text. Use to summarise it or answer questions about it.', obj({ id: { type: 'integer' } }, ['id'])],
  ['open_file', 'Open a file found with find_files on the laptop screen.', obj({ id: { type: 'integer' } }, ['id'])],
  ['computer', 'Change something on the computer. amount is a percent, for volume and brightness.', obj({ action: { type: 'string', enum: ['volume_set', 'volume_up', 'volume_down', 'mute', 'play_pause', 'next', 'previous', 'brightness', 'dark_mode', 'light_mode', 'show_desktop', 'lock', 'sleep', 'restart', 'shut_down', 'cancel_shut_down'] }, amount: { type: 'number' } }, ['action'])],
  ['windows', 'List open windows, or move one. Leave app empty for the window they are using now.', obj({ action: { type: 'string', enum: ['list', 'focus', 'other_screen', 'left', 'right', 'full', 'minimise', 'close'] }, app: str('Program or window name') }, ['action'])],
  ['computer_status', 'How busy the computer is: processor, memory and disk use.', obj({})],
  ['look', "Look at the user's screen, or through the webcam, and answer a question about it.", obj({ at: { type: 'string', enum: ['screen', 'camera'] }, question: str('What to find out') }, ['at', 'question'])],
  ['clipboard', "Read what the user last copied, or put text there for them to paste. For 'translate this' or 'explain what I copied', read it first.", obj({ action: { type: 'string', enum: ['read', 'write'] }, text: str('The text, for write') }, ['action'])],
  ['type_text', 'Type text into the window the user was last in. They confirm first.', obj({ text: str('The text') }, ['text'])],
  ['play_video', 'Play a song or video on YouTube.', obj({ search: str('What to play') }, ['search'])],
  ['tidy_folder', 'Sort loose files in a folder into subfolders by type. They confirm first. undo puts them back.', obj({ action: { type: 'string', enum: ['tidy', 'undo'] }, folder: { type: 'string', enum: ['downloads', 'desktop'] } }, ['action'])],
  ['hand_control', 'Turn on or off moving windows by hand in front of the webcam.', obj({ on: { type: 'boolean' } }, ['on'])],
  ['call_me', "Ring the user's phone over Telegram. Use only when they ask you to call them. To call later, use remind instead.", obj({ opening: str('The first thing to say when they pick up') }, ['opening'])],
  ['hang_up', 'End this phone call. Use after they say goodbye, together with a short goodbye.', obj({})],
].map(([name, description, schema]) => ({ name, description, schema }));

const MORE = { name: 'more_tools', description: 'Get tools for files, windows, sound, brightness, the camera, the screen, the clipboard, typing, videos, tidying and power. Use when no other tool here fits.', schema: obj({}) };
const GROUPS = {
  files: { has: /^(find_files|send_to_phone|read_file|open_file|tidy_folder)$/, say: /\b(files?|folders?|documents?|docs?|pdfs?|photos?|pictures?|spreadsheets?|invoices?|decks?|slides|reports?|cv|contract|send me|downloads?|desktop|tidy|clean|organi[sz]e|sort|undo|summar\w+)\b/i },
  pc: { has: /^(computer|windows|computer_status|look|clipboard|type_text|hand_control)$/, say: /\b(volume|loud\w*|quiet\w*|turn|mute|unmute|sound|music|song|play|pause|skip|next|track|bright\w*|dim\w*|dark|light|desktop|lock|sleep|restart|reboot|shut\w*|computer|laptop|pc|processor|cpu|memory|slow|windows?|screens?|monitors?|close|minimi[sz]e|maximi[sz]e|full|left|right|move|switch|put|bring|look\w*|see|camera|webcam|holding|wearing|cop(y|ied)|clipboard|paste|translate|explain|type|write|hands?)\b/i },
  play: { has: /^play_video$/, say: /\b(play|video|youtube|song|music|watch|listen)\b/i },
};
const day = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dayStart = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); if (!m) throw new Error('Use YYYY-MM-DD.'); return new Date(+m[1], +m[2] - 1, +m[3]); };
const clock = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
const forAi = (e) => ({ title: e.title, day: day(e.start), time: e.allDay ? 'all day' : `${clock(e.start)} to ${clock(e.end)}`, ...(e.where ? { where: e.where } : {}) });

/**
 * sources: where data comes from (real or practice). desk: what touches this computer (open things, saved lists).
 * show(panel, data) puts results on screen. confirm(question) asks for a click or a spoken yes.
 */
function makeTools({ sources, desk, show, confirm, onBriefing, phone, only, line, pc }) {
  let found = [];
  // Once the assistant has read something other people wrote, that text could be trying to steer it.
  let readOutside = false;
  const pick = (id) => { const f = found.find((x) => x.id === id) || found[id - 1]; if (!f) throw new Error('Use find_files first.'); return f; };
  const PC = /^(computer|windows|computer_status|look|clipboard|type_text|play_video|tidy_folder|hand_control)$/;
  const run = {
    async calendar({ from, days }) {
      const a = dayStart(from), n = Math.min(31, Math.max(1, days || 1));
      const list = await sources.calendar(a, new Date(a.getFullYear(), a.getMonth(), a.getDate() + n));
      readOutside = readOutside || list.length > 0;
      show('calendar', { from, days: n, events: list });
      return { events: list.slice(0, 40).map(forAi), total: list.length };
    },
    async emails({ search }) {
      const r = await sources.mails({ search: (search || '').slice(0, 80) });
      readOutside = true; show('mail', { ...r, search });
      return { total: r.total, showing: r.mails.map((m) => ({ id: m.id, from: m.from, subject: m.subject, when: `${day(m.date)} ${clock(m.date)}`, unread: m.unread })) };
    },
    async read_email({ id }) { const m = await sources.readMail(id); readOutside = true; show('letter', m); return { from: m.from, address: m.address, subject: m.subject, text: m.text }; },
    async write_email({ to, subject, body }) {
      const address = String(to || '').trim();
      if (address && !/^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(address)) throw new Error('Give one plain email address, or leave it empty.');
      await desk.compose({ to: address, subject: String(subject).slice(0, 200), body: String(body).slice(0, 1500) });
      show('did', { text: 'Email ready to check' });
      return { opened: true, sent: false, note: 'The user must check it and press send.' };
    },
    async write_whatsapp({ text }) { await desk.open(`https://wa.me/?text=${encodeURIComponent(String(text).slice(0, 1000))}`); show('did', { text: 'WhatsApp message ready' }); return { opened: true, sent: false, note: 'The user must pick the person and press send.' }; },
    async weather({ place }) { const w = await sources.weather(place || ''); show('weather', w); return w; },
    async headlines() { const n = await sources.headlines(); readOutside = true; show('news', n); return n; },
    async look_up({ topic }) { const r = await sources.lookUp(String(topic)); readOutside = true; if (r.found) show('did', { text: `Read about ${r.title}` }); return r; },
    async open_app({ name }) {
      const opened = await desk.openApp(String(name));
      if (!opened) return { opened: false, note: `No program called ${name} on this computer.` };
      show('did', { text: `Opened ${opened}` }); return { opened: true, name: opened };
    },
    async open_website({ address, search }) {
      let url;
      try { url = new URL(address ? (/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`) : `https://www.google.com/search?q=${encodeURIComponent(String(search || '').slice(0, 200))}`); } catch { throw new Error('That is not a web address.'); }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web addresses.');
      if (!address && !search) throw new Error('Give an address or a search.');
      if (readOutside && !(await confirm(`Open ${url.href.slice(0, 300)}?`))) return { opened: false, note: 'The user said no.' };
      await desk.open(url.href); show('did', { text: search && !address ? `Searched for ${search}` : `Opened ${url.hostname}` });
      return { opened: true };
    },
    async remind({ minutes, text }) {
      if (!(minutes > 0 && minutes <= 60 * 24 * 14)) throw new Error('Between now and two weeks.');
      const r = desk.remind(Date.now() + minutes * 6e4, String(text).slice(0, 200)); show('did', { text: `${r.text}, ${clock(r.at)}` });
      return { set: true, at: `${day(r.at)} ${clock(r.at)}` };
    },
    async todo({ action, text }) { const list = desk.todo(action, String(text || '').slice(0, 200)); show('todo', { items: list }); return { open_items: list }; },
    async remember({ fact }) { desk.remember(String(fact).slice(0, 200)); show('did', { text: 'Remembered' }); return { saved: true }; },
    async find_files({ search }) {
      const r = await phone.find(String(search || '').slice(0, 120));
      found = r.files;
      return { files: found.map((f, i) => ({ id: i + 1, name: f.name, folder: f.folder, changed: `${day(f.changed)} ${clock(f.changed)}`, mb: Math.max(0.1, Math.round(f.size / 104857.6) / 10) })), ...(r.cut ? { note: 'There were too many files to check them all.' } : {}) };
    },
    async send_to_phone({ id }) {
      const f = found[id - 1];
      if (!f) throw new Error('Use an id from the last find_files.');
      await phone.send(f.path); show('did', { text: `Sent ${f.name} to your phone` });
      return { sent: true, name: f.name };
    },
    async read_file({ id }) { const f = pick(id), r = await phone.read(f.path); readOutside = true; show('did', { text: `Read ${f.name}` }); return { name: f.name, ...r }; },
    async open_file({ id }) { const f = pick(id); await phone.open(f.path); show('did', { text: `Opened ${f.name}` }); return { opened: true, name: f.name }; },
    async computer({ action, amount }) {
      const ask = { sleep: 'Put this computer to sleep?', restart: 'Restart this computer? Save your work first.', shut_down: 'Shut this computer down? Save your work first.' }[action];
      if (ask && !(await confirm(ask))) return { done: false, note: 'The user said no, or was not at the computer.' };
      const text = await pc.computer(action, amount); show('did', { text }); return { done: true, result: text };
    },
    async windows({ action, app }) {
      if (action === 'list') { readOutside = true; return { windows: pc.windows() }; }
      if (action === 'close') { const w = pc.find(app); if (!w) return { done: false, note: 'No such window.' }; if (!(await confirm(`Close ${w.title.slice(0, 80)}?`))) return { done: false, note: 'The user said no.' }; }
      const w = pc.move(app, action); if (!w) return { done: false, note: 'No such window is open.' };
      show('did', { text: `${w.title.slice(0, 40)}: ${{ focus: 'in front', other_screen: 'other screen', left: 'left half', right: 'right half', full: 'full size', minimise: 'tucked away', close: 'closing' }[action]}` }); return { done: true, window: w.title.slice(0, 90) };
    },
    async computer_status() { const d = pc.status(); show('system', d); return d; },
    async look({ at, question }) { const r = await pc.look(at === 'camera' ? 'camera' : 'screen', String(question || '').slice(0, 300), show); readOutside = true; return { seen: r }; },
    async clipboard({ action, text }) {
      if (action === 'read') { readOutside = true; const t = pc.clipboard.readText().slice(0, 6000); return t ? { text: t } : { text: '', note: 'Nothing copied, or it is not text.' }; }
      pc.clipboard.writeText(String(text || '').slice(0, 6000)); show('did', { text: 'Ready to paste' }); return { copied: true };
    },
    async type_text({ text }) { const t = String(text).slice(0, 4000), w = pc.find(''); if (!w) return { typed: false, note: 'No window to type in.' }; if (!(await confirm(`Type this into ${w.title.slice(0, 50)}? "${t.slice(0, 160)}${t.length > 160 ? '…' : ''}"`))) return { typed: false, note: 'The user said no.' }; await pc.type(t); show('did', { text: 'Typed it' }); return { typed: true }; },
    async play_video({ search }) { const url = await pc.video(String(search).slice(0, 150)); await desk.open(url); show('did', { text: `Playing ${search}` }); return { opened: true, exact_video: url.includes('watch?') }; },
    async tidy_folder({ action, folder }) {
      if (action === 'undo') { const n = await pc.undo(); return { put_back: n }; }
      const dir = pc.folder(folder), plan = await pc.plan(dir); if (!plan.length) return { moved: 0, note: 'Already tidy.' };
      if (!(await confirm(`Sort ${plan.length} loose file${plan.length === 1 ? '' : 's'} in your ${folder === 'desktop' ? 'desktop' : 'downloads'} into folders by type? You can undo it.`))) return { moved: 0, note: 'The user said no.' };
      const moved = await pc.tidy(plan); show('did', { text: `Sorted ${moved} files` }); return { moved, note: 'They can say undo.' };
    },
    async hand_control({ on }) { pc.hands(!!on); return { on: !!on, note: on ? 'Close a fist over a window to grab it, open the hand to drop it, swipe to throw it to the other screen.' : '' }; },
    async call_me({ opening }) { line.dial(String(opening).slice(0, 600)); return { ringing: true }; },
    async hang_up() { line.hangUp(); return { ending: true, note: 'Say a short goodbye now.' }; },
    async briefing() { onBriefing(); return { started: true, note: 'The briefing is about to be spoken. Reply with nothing else.' }; },
  };
  const defs = DEFS.filter((d) => (!only || only.includes(d.name)) && (phone || !/^(find_files|read_file|open_file)$/.test(d.name)) && (d.name !== 'send_to_phone' || (phone && (phone.linked?.() ?? true))) && (pc || !PC.test(d.name)) && (d.name !== 'call_me' || line?.dial) && (d.name !== 'hang_up' || line?.hangUp));
  return {
    defs,
    /** The tools that fit what was said. Fewer tools mean quicker answers, and less of a free plan used up. */
    fit(words) {
      const want = Object.keys(GROUPS).filter((g) => GROUPS[g].say.test(words)), extra = defs.filter((d) => Object.keys(GROUPS).some((g) => GROUPS[g].has.test(d.name)));
      const out = defs.filter((d) => !extra.includes(d) || want.some((g) => GROUPS[g].has.test(d.name)));
      return out.length < defs.length ? [...out, MORE] : out;
    },
    async call(name, args) {
      if (name === MORE.name) return { text: 'All tools are ready now. Use the one that fits.' };
      if (!defs.some((d) => d.name === name)) return { error: true, text: 'There is no such tool.' };
      if (!args || typeof args !== 'object') return { error: true, text: 'The input was not valid JSON. Try again.' };
      try { return { text: JSON.stringify(await run[name](args)) }; } catch (e) { return { error: true, text: e.message || 'It did not work.', friendly: e instanceof FriendlyError }; }
    },
  };
}

module.exports = { makeTools, DEFS, day, clock, forAi };
