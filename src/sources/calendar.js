'use strict';
// Reads calendars from their private iCal links. Google, Outlook and Apple all offer one.
const ICAL = require('ical.js');
const { FriendlyError } = require('../brain/providers');

function cleanLink(link) {
  let u;
  try { u = new URL(String(link).trim().replace(/^webcals?:/i, 'https:')); } catch { throw new FriendlyError("That calendar link doesn't look right. Copy the whole address, starting with https."); }
  if (u.protocol !== 'https:') throw new FriendlyError('The calendar link must start with https.');
  return u.href;
}

/** @returns events that overlap [from, to), sorted by start. */
function eventsIn(text, from, to) {
  let root;
  try { root = new ICAL.Component(ICAL.parse(text)); } catch { throw new FriendlyError("That link opened, but it isn't a calendar. Check you copied the iCal address."); }
  for (const z of root.getAllSubcomponents('vtimezone')) { const tz = new ICAL.Timezone(z); if (!ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz.tzid, tz); }
  const all = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  const moved = new Map();
  for (const e of all) if (e.isRecurrenceException()) moved.set(e.uid, [...(moved.get(e.uid) || []), e]);
  const out = [];
  const add = (item, start, end) => {
    if (String(item.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return;
    const s = start.toJSDate(), e = end ? end.toJSDate() : s;
    if (s >= to || (e <= from && !(+s === +e && s >= from))) return;
    out.push({ title: item.summary || 'Busy', start: s, end: e, allDay: !!start.isDate, where: String(item.location || '').split('\n')[0].slice(0, 120) });
  };
  for (const e of all) {
    if (e.isRecurrenceException()) continue;
    if (!e.isRecurring()) { if (e.startDate) add(e, e.startDate, e.endDate); continue; }
    for (const x of moved.get(e.uid) || []) e.relateException(x);
    const it = e.iterator();
    for (let n = 0; n < 20000; n++) {
      const t = it.next();
      if (!t || t.toJSDate() >= to) break;
      const d = e.getOccurrenceDetails(t);
      add(d.item, d.startDate, d.endDate);
    }
    // A repeat moved from after the window into it.
    for (const x of moved.get(e.uid) || []) if (x.recurrenceId.toJSDate() >= to) add(x, x.startDate, x.endDate);
  }
  for (const [uid, list] of moved) if (!all.some((e) => e.uid === uid && !e.isRecurrenceException())) for (const x of list) add(x, x.startDate, x.endDate);
  return out.sort((a, b) => +a.start - +b.start);
}

async function events(links, from, to, { fetchFn = fetch } = {}) {
  const lists = await Promise.all(links.map(async (l) => {
    let res;
    try { res = await fetchFn(cleanLink(l), { signal: AbortSignal.timeout(20e3) }); } catch (e) { if (e instanceof FriendlyError) throw e; throw new FriendlyError("I can't reach your calendar. Check your internet."); }
    if (!res.ok) throw new FriendlyError(`Your calendar link didn't open (${res.status}). Copy it again from your calendar's settings.`);
    return eventsIn(await res.text(), from, to);
  }));
  return lists.flat().sort((a, b) => +a.start - +b.start);
}

module.exports = { events, eventsIn, cleanLink };
