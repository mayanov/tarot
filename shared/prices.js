// What every service costs, in both currencies: the one list the website, the booking
// form, PayPal and the admin read. Mayanov changes the amounts on Settings › Prices (kept
// in the database, server/settingsStore.js); DEFAULT_PRICES is what counts until then.
//
// Each price has two: `idr` (a reading in Indonesian, whole rupiah) and `usd` (a reading in
// English, dollars, cents allowed). null: not sold in that language. 0 is never a price.

/** the lines of the Prices page, in its order. `extra`: only ever added by Mayanov */
export const PRICE_ITEMS = [
  { id: 'newyear', serviceId: 'newyear', name: 'New Year Reading' },
  { id: 'chat1', serviceId: 'chat', name: 'Chat, 1 question' },
  { id: 'chat3', serviceId: 'chat', name: 'Chat, 3 questions' },
  { id: 'call30', serviceId: 'call', name: 'Call, 30 min' },
  { id: 'call60', serviceId: 'call', name: 'Call, 60 min' },
  { id: 'meet1', serviceId: 'meetup', name: 'Meetup, first hour' },
  { id: 'meetNext', serviceId: 'meetup', name: 'Meetup, each extra hour' },
  { id: 'callX15', serviceId: 'call', name: 'Call, extra 15 min', extra: true },
  { id: 'meetX30', serviceId: 'meetup', name: 'Meetup, extra 30 min', extra: true },
  { id: 'meetX45', serviceId: 'meetup', name: 'Meetup, extra 45 min', extra: true },
];

/** @typedef {{ idr: number | null, usd: number | null }} Price */
/** @typedef {Record<string, Price>} Prices */

/** @type {Prices} */
export const DEFAULT_PRICES = {
  newyear: { idr: 250000, usd: null },
  chat1: { idr: 140000, usd: null },
  chat3: { idr: 315000, usd: null },
  call30: { idr: 220000, usd: 45 },
  call60: { idr: 360000, usd: null },
  meet1: { idr: 450000, usd: null },
  meetNext: { idr: 360000, usd: null },
  callX15: { idr: 110000, usd: null },
  meetX30: { idr: 180000, usd: null },
  meetX45: { idr: 225000, usd: null },
};

const MAX = { idr: 100_000_000, usd: 10_000 };
/** a price as it may be saved: null (not sold), or a number above 0; undefined when it's neither
 *  @param {unknown} v @param {'idr' | 'usd'} cur @returns {number | null | undefined} */
export function cleanPrice(v, cur) {
  if (v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = cur === 'idr' ? Math.round(v) : Math.round(v * 100) / 100;
  return n > 0 && n <= MAX[cur] ? n : undefined;
}

/** the saved prices over the defaults (anything unreadable: the default)
 *  @param {any} saved @returns {Prices} */
export function pricesFrom(saved) {
  /** @type {Prices} */
  const out = {};
  for (const { id } of PRICE_ITEMS) {
    const idr = cleanPrice(saved?.[id]?.idr, 'idr'), usd = cleanPrice(saved?.[id]?.usd, 'usd');
    out[id] = { idr: idr === undefined ? DEFAULT_PRICES[id].idr : idr, usd: usd === undefined ? DEFAULT_PRICES[id].usd : usd };
  }
  return out;
}

/** @typedef {{ id: string, serviceId: string, n: number, amount: number, durationMin: number }} Offer */
/** what can be booked on the website in this currency: each package with its price
 *  (n: questions, minutes or hours). What isn't sold isn't in it.
 *  @param {Prices} p @param {'idr' | 'usd'} cur @returns {Offer[]} */
export function offersOf(p, cur) {
  const at = (/** @type {string} */ id) => p[id]?.[cur] ?? null;
  const first = at('meet1'), next = at('meetNext');
  const hours = (/** @type {number} */ h) => (first === null || (h > 1 && next === null) ? null : Math.round((first + (h - 1) * (next || 0)) * 100) / 100);
  /** @type {[string, string, number, number | null, number][]} */
  const all = [
    ['newyear', 'newyear', 1, at('newyear'), 0],
    ['chat1', 'chat', 1, at('chat1'), 0], ['chat3', 'chat', 3, at('chat3'), 0],
    ['call30', 'call', 30, at('call30'), 30], ['call60', 'call', 60, at('call60'), 60],
    ['meet1', 'meetup', 1, hours(1), 60], ['meet2', 'meetup', 2, hours(2), 120], ['meet3', 'meetup', 3, hours(3), 180],
  ];
  return all.flatMap(([id, serviceId, n, amount, durationMin]) => (amount === null ? [] : [{ id, serviceId, n, amount, durationMin }]));
}
/** one of them, or null when it isn't sold @param {Prices} p @param {'idr' | 'usd'} cur @param {unknown} id */
export const offerOf = (p, cur, id) => offersOf(p, cur).find((o) => o.id === id) || null;

/** a price as the website writes it: "Rp 220K", "Rp 1,17JT", "$45", "$12.50"
 *  @param {number} n @param {'idr' | 'usd'} cur */
export function priceText(n, cur) {
  if (cur === 'usd') return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
  if (n >= 1_000_000 && n % 10_000 === 0) return `Rp ${String(n / 1_000_000).replace('.', ',')}JT`;
  if (n < 1_000_000 && n % 1000 === 0) return `Rp ${n / 1000}K`;
  return `Rp ${String(n).replace(/\B(?=(\d{3})+$)/g, '.')}`;
}

// ---- extra time, added by Mayanov to a session that ran longer ----
/** the lengths that can be added, up to 8 hours: a call by 15 minutes; a meetup by 30 or 45
 *  minutes and by the hour @param {string} serviceId @returns {number[]} */
export function extraLengths(serviceId) {
  if (serviceId === 'call') return Array.from({ length: 32 }, (_, i) => (i + 1) * 15);
  if (serviceId !== 'meetup') return [];
  return Array.from({ length: 33 }, (_, i) => i * 15).filter((m) => m > 0 && m % 60 !== 15);
}
/** what that much extra time costs, or null when it has no price (it's typed in then)
 *  @param {Prices} p @param {string} serviceId @param {number} min @param {'idr' | 'usd'} cur @returns {number | null} */
export function extraPrice(p, serviceId, min, cur) {
  const at = (/** @type {string} */ id) => p[id]?.[cur] ?? null;
  const cents = (/** @type {number} */ n) => Math.round(n * 100) / 100;
  if (serviceId === 'call') { const r = at('callX15'); return r === null ? null : cents(r * (min / 15)); }
  if (serviceId !== 'meetup') return null;
  const h = Math.floor(min / 60), rest = min % 60;
  const hour = h ? at('meetNext') : 0;
  const part = rest === 30 ? at('meetX30') : rest === 45 ? at('meetX45') : rest === 0 ? 0 : null;
  return hour === null || part === null ? null : cents(h * hour + part);
}

// ---- how a booking is named (by the server, on the booking, its emails and the calendar) ----
/** @type {Record<string, { idr: string, usd: string }>} */
export const SERVICE_NAMES = {
  newyear: { idr: 'New Year Reading 2027', usd: 'New Year Reading 2027' },
  chat: { idr: 'Konsultasi via Chat', usd: 'Chat Reading' },
  call: { idr: 'Panggilan Suara & Video', usd: 'Voice & Video Call' },
  meetup: { idr: 'Sesi Tatap Muka', usd: 'In-Person Session' },
};
/** a package's own words: '3 Pertanyaan', '30 min', '2 hours' ('' for the New Year Reading)
 *  @param {Offer} o @param {'idr' | 'usd'} lang */
export function packageText(o, lang) {
  const s = o.n > 1 ? 's' : '';
  if (o.serviceId === 'chat') return lang === 'idr' ? `${o.n} Pertanyaan` : `${o.n} question${s}`;
  if (o.serviceId === 'call') return lang === 'idr' ? `${o.n} Menit` : `${o.n} min`;
  if (o.serviceId === 'meetup') return lang === 'idr' ? `${o.n} Jam` : `${o.n} hour${s}`;
  return '';
}
/** 'Konsultasi via Chat · 3 Pertanyaan' @param {Offer} o @param {'idr' | 'usd'} lang */
export const offerName = (o, lang) => [SERVICE_NAMES[o.serviceId][lang], packageText(o, lang)].filter(Boolean).join(' · ');
