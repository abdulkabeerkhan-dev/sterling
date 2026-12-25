'use strict';
// Practice mode: made-up people and prepared answers, so anyone can try the app without a key.
const { day, clock } = require('./tools');

const at = (h, m = 0, d = 0) => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + d, h, m); };
const event = (title, h, m, mins, where = '', d = 0) => ({ title, start: at(h, m, d), end: new Date(+at(h, m, d) + mins * 6e4), allDay: false, where });

function sources() {
  const events = [event('Team stand-up', 9, 30, 15, 'Video call'), event('Coffee with Priya Shah', 11, 0, 45, 'Corner Cup, King Street'), event('Quarterly numbers with Daniel', 14, 0, 60, 'Meeting room 2'), event('Pick up Mia from football', 16, 45, 30, 'Oakfield School'), event('Dentist', 10, 0, 30, 'Mill Lane Dental', 1), event('Dinner at the Hartleys', 19, 0, 150, '', 1)];
  const ago = (mins) => new Date(Date.now() - mins * 6e4);
  const mails = [
    { id: 1, from: 'Daniel Reed', address: 'daniel@example.com', subject: 'Slides for this afternoon', date: ago(35), unread: true, text: "Morning,\n\nThe slides are nearly there. Could you check the sales figures on page four before our two o'clock? I think March is missing the wholesale orders.\n\nDaniel" },
    { id: 2, from: 'Priya Shah', address: 'priya@example.com', subject: 'Running ten minutes late', date: ago(80), unread: true, text: "Hi! The train's slow today, so I'll be there about ten past eleven. Save me a seat by the window?\n\nPriya" },
    { id: 3, from: 'Oakfield School', address: 'office@example.com', subject: 'Football ends at 4.45 today', date: ago(190), unread: true, text: 'Dear parents,\n\nPractice finishes at 4.45 today, not 5. Please collect from the side gate.\n\nThe school office' },
    { id: 4, from: 'Northline Rail', address: 'news@example.com', subject: '20% off your next trip', date: ago(400), unread: true, text: 'Book by Sunday and save.' },
  ];
  return {
    has: { weather: true, calendar: true, mail: true, news: true },
    async calendar(a, b) { return events.filter((e) => e.start < b && e.end > a); },
    async mails({ search }) { const s = (search || '').toLowerCase(), l = s ? mails.filter((m) => `${m.from} ${m.subject}`.toLowerCase().includes(s)) : mails; return { total: l.length, mails: l }; },
    async readMail(id) { const m = mails.find((x) => x.id === id); if (!m) throw new Error('No such email.'); return m; },
    async weather(place) { return { place: place || 'London', country: 'United Kingdom', unit: 'C', now: { temp: 9, sky: 'partly cloudy', wind_mph: 11 }, days: [[12, 6, 'light showers', 55], [11, 5, 'partly cloudy', 20], [13, 7, 'mostly clear', 5], [10, 4, 'overcast', 30]].map(([high, low, sky, rain_chance], i) => ({ date: day(at(12, 0, i)), high, low, sky, rain_chance })) }; },
    async headlines() { return { source: 'Practice News', items: [{ title: 'City opens its first car-free high street', summary: '' }, { title: 'Scientists map a new deep-sea reef', summary: '' }, { title: 'Small bakeries see their best year in a decade', summary: '' }] }; },
    async lookUp(topic) { return { found: false, topic }; },
  };
}

const BRIEFING = ({ call }) => {
  const h = new Date().getHours(), c = call ? `, ${call}` : '';
  return `[[hello]] Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${c}. Here's your day.
[[weather]] It's nine degrees in London, with light showers later. Take a coat you don't mind getting wet.
[[calendar]] You have four things on. Stand-up at half past nine, coffee with Priya at eleven, and Daniel's numbers at two. Then you're picking Mia up from football at quarter to five.
[[mail]] Four unread emails, and two matter. Daniel wants you to check the sales figures on page four before two o'clock. And Priya's train is slow, so she'll be ten minutes late.
[[todo]] Your to-do list is on screen.
[[news]] From Practice News: a city has opened its first car-free high street, and small bakeries are having their best year in a decade. I'd call that a reason for a croissant.
[[close]] That's everything. I'm here if you need me.`;
};

/** Stands in for the AI. It picks tools by keyword and talks from their real output. */
function practice(me) {
  let n = 0;
  const use = (name, args) => ({ text: '', calls: [{ id: `p${++n}`, name, args }], raw: null });
  const say = (text) => ({ text, calls: [], raw: null });
  const count = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || n;
  const answer = ({ name, text, error }, words) => {
    if (error) return text;
    const d = JSON.parse(text);
    if (name === 'calendar') return d.events.length ? `You have ${d.events.length === 1 ? 'one thing' : `${count(d.events.length)} things`} on. ${d.events.map((e) => `${e.title}, ${e.time.split(' to ')[0]}`).join('. ')}.` : 'Nothing at all. Enjoy it.';
    if (name === 'emails') { const hit = d.showing[0]; return !hit ? "I can't find any emails like that." : d.showing.length === 1 ? `There's one from ${hit.from}, about ${hit.subject.toLowerCase()}.` : `You have ${count(d.total)} unread. The newest is from ${hit.from}: ${hit.subject.toLowerCase()}. ${d.showing[1].from} wrote too.`; }
    if (name === 'read_email') return `${d.from} says: ${d.text.replace(/\n+/g, ' ')}`;
    if (name === 'weather') return `It's ${d.now.temp} degrees and ${d.now.sky} in ${d.place}, with a high of ${d.days[0].high}. ${d.days[0].rain_chance > 40 ? 'Take an umbrella.' : 'You can leave the umbrella at home.'}`;
    if (name === 'headlines') return `The top story is this: ${d.items[0].title}. Also, ${d.items[1].title.toLowerCase()}.`;
    if (name === 'open_app') return d.opened ? `Opening ${d.name}.` : d.note;
    if (name === 'open_website') return d.opened ? "It's open in your browser." : "All right, I'll leave it.";
    if (name === 'remind') return `Done. I'll tell you at ${d.at.split(' ').slice(1).join(' ')}.`;
    if (name === 'todo') return d.open_items.length ? `Your list has ${d.open_items.length === 1 ? 'one item' : `${count(d.open_items.length)} items`}: ${d.open_items.join(', ')}.` : 'Your list is empty.';
    if (name === 'write_email' || name === 'write_whatsapp') return "It's ready on your screen. Check it, then press send.";
    if (name === 'windows') return d.done ? 'There you go.' : "I can't see that window.";
    if (name === 'computer') return d.done ? `${d.result}.` : "All right, I'll leave it.";
    if (name === 'computer_status') return `The processor is at ${d.cpu} percent, and memory is at ${d.memory} percent. ${d.cpu > 80 ? "It's working hard." : 'Everything looks calm.'}`;
    if (name === 'hand_control') return d.on ? 'Hand control is on. Close your fist on a window to grab it.' : 'Hand control is off.';
    if (name === 'play_video') return 'Playing it now.';
    if (name === 'remember') return "I'll remember that.";
    return words;
  };
  return {
    label: 'Practice', said: () => null,
    async chat({ messages, tools }) {
      await new Promise((r) => setTimeout(r, 500));
      const last = messages[messages.length - 1];
      if (!tools) { const has = JSON.parse(last.text); return say(BRIEFING(me()).split('\n').filter((l) => { const t = l.match(/\[\[(\w+)/)[1]; return t === 'hello' || t === 'close' || has[t]; }).join('\n')); }
      if (last.role === 'tool') {
        const r = last.results[0];
        if (r.name === 'emails' && !r.error) { const d = JSON.parse(r.text), q = [...messages].reverse().find((m) => m.role === 'user').text; if (/\bread\b|what did|what does|say/i.test(q) && d.showing.length === 1) return use('read_email', { id: d.showing[0].id }); }
        return say(answer(r, 'Done.'));
      }
      const w = last.text, l = w.toLowerCase(); let m;
      if (/hand (control|tracking)/.test(l)) return use('hand_control', { on: !/\boff\b|stop/.test(l) });
      if ((m = w.match(/(?:move|send|put|throw) (.+?) (?:to|on|onto) (?:the |my )?(?:other|second|next) (?:screen|monitor)/i))) return use('windows', { action: 'other_screen', app: m[1] });
      if ((m = w.match(/volume (?:to|at) (\d+)/i))) return use('computer', { action: 'volume_set', amount: Number(m[1]) });
      if (/how.*(computer|laptop|pc|system)|system status|diagnostic/.test(l)) return use('computer_status', {});
      if ((m = w.match(/^play (.+)/i))) return use('play_video', { search: m[1] });
      if ((m = w.match(/(?:search|google)(?: the web)?(?: for)? (.+)/i))) return use('open_website', { search: m[1] });
      if (/briefing|brief me|good morning/.test(l)) return use('briefing', {});
      if ((m = l.match(/(?:remind me|timer|alarm).*?(\d+|a|one|two|five|ten|twenty|thirty) (second|minute|hour)/))) { const q = { a: 1, one: 1, two: 2, five: 5, ten: 10, twenty: 20, thirty: 30 }[m[1]] || Number(m[1]); const what = w.match(/\bto (.+?)(?: in (?:\d+|a|\w+) (?:second|minute|hour)s?)?[.?!]?$/i)?.[1]; return use('remind', { minutes: q * { second: 1 / 60, minute: 1, hour: 60 }[m[2]], text: what || 'Your time is up' }); }
      if ((m = w.match(/(?:add|put) (.+?) (?:to|on) (?:my|the) (?:to-?\s?do )?list/i))) return use('todo', { action: 'add', text: m[1] });
      if (/to-?\s?do|my list/.test(l)) return use('todo', { action: 'list' });
      if ((m = w.match(/remember (?:that )?(.+)/i))) return use('remember', { fact: m[1] });
      if (/whats\s?app/.test(l) && /message|write|send|tell/.test(l)) return use('write_whatsapp', { text: w.match(/(?:saying|that|tell \w+) (.+)/i)?.[1] || 'Hello!' });
      if (/(?:write|draft|reply|send).*(?:email|mail|daniel|priya)|reply to/.test(l)) return use('write_email', { to: /priya/.test(l) ? 'priya@example.com' : 'daniel@example.com', subject: /priya/.test(l) ? 'Re: Running ten minutes late' : 'Re: Slides for this afternoon', body: /priya/.test(l) ? "No problem at all. I'll save you the window seat.\n\nSee you soon" : "Thanks Daniel. I'll check page four and add the wholesale orders before two.\n\nSpeak soon" });
      if (/mail|inbox|daniel|priya|wrote/.test(l)) return use('emails', { search: /daniel/.test(l) ? 'daniel' : /priya/.test(l) ? 'priya' : '' });
      if (/weather|\brain|umbrella|cold|warm/.test(l)) return use('weather', { place: '' });
      if (/tomorrow/.test(l)) return use('calendar', { from: day(at(0, 0, 1)), days: 1 });
      if (/calendar|day|meeting|schedule|diary|on today/.test(l)) return use('calendar', { from: day(at(0)), days: 1 });
      if (/news|headline/.test(l)) return use('headlines', {});
      if ((m = w.match(/open (?:up )?(.+?)[.?!]*$/i))) return /\.\w{2,}|website/.test(m[1]) ? use('open_website', { address: m[1].replace(/ ?website/, '').replace(/\s/g, '') }) : use('open_app', { name: m[1] });
      if (/what time|the time/.test(l)) return say(`It's ${clock(new Date())}.`);
      if (/who are you|your name/.test(l)) return say(`I'm ${me().name}. I look after your day, so you can get on with it.`);
      return say("I'm in practice mode, so I only know a few tricks. Ask about your day, your email, the news, or how your computer is doing.");
    },
  };
}

module.exports = { practice, sources };
