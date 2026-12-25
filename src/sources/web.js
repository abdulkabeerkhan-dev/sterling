'use strict';
// Weather, headlines and quick facts. None of these need a key.
const { FriendlyError } = require('../brain/providers');

async function get(url, { fetchFn = fetch, what, as = 'json' }) {
  let res;
  try { res = await fetchFn(url, { signal: AbortSignal.timeout(12e3), headers: { 'user-agent': 'SterlingAssistant/0.1' } }); } catch { throw new FriendlyError(`I can't reach ${what}. Check your internet.`); }
  if (res.status === 429) throw new FriendlyError(`${what[0].toUpperCase() + what.slice(1)} says it's had too many requests. Try again later.`);
  if (!res.ok) throw new FriendlyError(`${what} isn't answering right now (${res.status}).`);
  return as === 'json' ? res.json() : res.text();
}

const SKY = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail' };

async function findPlace(name, fetchFn) {
  // The search only knows town names, so "London, UK" becomes London with a hint.
  const [town, ...hint] = name.split(',').map((s) => s.trim()).filter(Boolean);
  if (!town) throw new FriendlyError('Tell me which town you mean.');
  const r = await get(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&format=json&name=${encodeURIComponent(town)}`, { fetchFn, what: 'the weather service' });
  const list = r.results || [];
  if (!list.length) throw new FriendlyError(`I can't find a town called ${town}.`);
  const h = hint.join(' ').toLowerCase();
  const code = { uk: 'gb', england: 'gb', scotland: 'gb', wales: 'gb', usa: 'us', america: 'us' }[h] || h;
  const hit = h && list.find((p) => [p.country_code, p.country, p.admin1, p.admin2].some((x) => x && (x.toLowerCase() === code || x.toLowerCase() === h)));
  const p = hit || list[0];
  return { name: p.name, region: p.admin1 || '', country: p.country || '', code: p.country_code || '', lat: p.latitude, lon: p.longitude };
}

async function weather(place, { fetchFn, units } = {}) {
  const p = await findPlace(place, fetchFn);
  const f = units ? units === 'f' : p.code === 'US';
  const q = new URLSearchParams({ latitude: String(p.lat), longitude: String(p.lon), timezone: 'auto', forecast_days: '4', current: 'temperature_2m,weather_code,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', temperature_unit: f ? 'fahrenheit' : 'celsius', wind_speed_unit: 'mph' });
  const r = await get(`https://api.open-meteo.com/v1/forecast?${q}`, { fetchFn, what: 'the weather service' });
  return {
    place: p.name, country: p.country, unit: f ? 'F' : 'C',
    now: { temp: Math.round(r.current.temperature_2m), sky: SKY[r.current.weather_code] || 'mixed', wind_mph: Math.round(r.current.wind_speed_10m) },
    days: r.daily.time.map((d, i) => ({ date: d, high: Math.round(r.daily.temperature_2m_max[i]), low: Math.round(r.daily.temperature_2m_min[i]), sky: SKY[r.daily.weather_code[i]] || 'mixed', rain_chance: r.daily.precipitation_probability_max[i] })),
  };
}

const FEEDS = { uk: ['BBC News', 'https://feeds.bbci.co.uk/news/rss.xml'], us: ['NPR', 'https://feeds.npr.org/1001/rss.xml'], ca: ['CBC News', 'https://www.cbc.ca/webfeed/rss/rss-topstories'], world: ['BBC World', 'https://feeds.bbci.co.uk/news/world/rss.xml'] };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (s) => { const x = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'); const un = (t) => t.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => { if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }); return un(un(x).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); };

function readFeed(xml, limit = 6) {
  const out = [];
  for (const m of String(xml).matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)) {
    const tag = (t) => plain(m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]);
    const title = tag('title');
    if (title && !out.some((x) => x.title === title)) out.push({ title: title.slice(0, 200), summary: tag('description').slice(0, 240) });
    if (out.length >= limit) break;
  }
  return out;
}

async function headlines(where = 'uk', { fetchFn } = {}) {
  const [source, url] = FEEDS[where] || FEEDS.uk;
  const items = readFeed(await get(url, { fetchFn, what: source, as: 'text' }));
  if (!items.length) throw new FriendlyError(`${source} sent no headlines.`);
  return { source, items };
}

async function lookUp(topic, { fetchFn } = {}) {
  const api = 'https://en.wikipedia.org/w/api.php?format=json&action=query';
  const s = await get(`${api}&list=search&srlimit=1&srsearch=${encodeURIComponent(topic.slice(0, 80))}`, { fetchFn, what: 'Wikipedia' });
  const hit = s.query?.search?.[0];
  if (!hit) return { found: false };
  const r = await get(`${api}&prop=extracts&exintro=1&explaintext=1&pageids=${hit.pageid}`, { fetchFn, what: 'Wikipedia' });
  return { found: true, title: hit.title, source: 'Wikipedia', text: String(r.query?.pages?.[hit.pageid]?.extract || '').slice(0, 1800) };
}

module.exports = { weather, headlines, lookUp, readFeed, FEEDS };
