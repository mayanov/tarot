// Shared formatting + price-parsing helpers for the admin dashboard.
// These were previously copy-pasted into Sales/Customers/Revenue/Bookings; this is
// the single source of truth so a pricing or date-format fix lands everywhere at once.
import { Booking, type ServiceId } from '../../../services/booking';
import { bundleState } from '../../../shared/chatBundle.js';
import { OFFERED_SERVICE_IDS } from '../../../shared/bookingFields.js';

export type Cur = 'IDR' | 'USD';

// Fallback prices for services whose stored serviceName carries no price token.
export const SERVICE_PRICE_FALLBACK: Record<string, string> = {
    newyear: 'Rp 250K', '3card': '$12', '5card': '$20', callGlobal: '$45',
};

// Pull the first money token out of a free-text string, e.g. "Rp 315.000" or "$20".
export const priceToken = (s?: string | null): string | null => {
    if (!s) return null;
    const m = s.match(/Rp\s?[\d.,]+\s?(?:K|JT|jt|rb|RB)?|\$\s?[\d.,]+/);
    return m ? m[0] : null;
};

// Parse a money token into a numeric amount + currency.
export const parseAmount = (token: string | null): { amount: number; currency: Cur } | null => {
    if (!token) return null;
    if (token.includes('$')) {
        const n = parseFloat(token.replace(/[^\d.]/g, ''));
        return Number.isFinite(n) ? { amount: n, currency: 'USD' } : null;
    }
    const m = token.match(/Rp\s?([\d.,]+)\s?(K|JT|jt|rb|RB)?/);
    if (!m) return null;
    const num = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(num)) return null;
    const suffix = (m[2] || '').toLowerCase();
    const mult = suffix === 'jt' ? 1_000_000 : (suffix === 'k' || suffix === 'rb') ? 1_000 : 1;
    return { amount: num * mult, currency: 'IDR' };
};

// Best amount for a booking: explicit price, else a token in the service name, else the fallback.
// What was charged when paid online (Midtrans: rupiah; PayPal: dollars, e.g. "45.00")
// is exact, so it comes first; otherwise the price written in the service name.
export const amountForBooking = (b: Booking): { amount: number; currency: Cur } | null => {
    // saved as numbers (amount + currency); older bookings, from the text below
    if (typeof b.amount === 'number' && Number.isFinite(b.amount) && (b.currency === 'IDR' || b.currency === 'USD')) return { amount: b.amount, currency: b.currency };
    const due = Number(b.amountDue);
    if (due > 0) return { amount: due, currency: b.market === 'ID' ? 'IDR' : 'USD' };
    const fallback = SERVICE_PRICE_FALLBACK[b.serviceId === 'call' && b.market === 'Global' ? 'callGlobal' : b.serviceId];
    return parseAmount(priceToken(b.price) || priceToken(b.serviceName) || fallback || null);
};

/** One payment of a booking, on the day it was (or is to be) paid. Most bookings are one
 *  payment, dated by the order (as the reports always did). An event with a DP is two: the
 *  DP, paid on its own day, and the rest (pelunasan), paid when it's marked paid. */
export interface PayPart { label: string; amount: number; currency: Cur; day: string; paid: boolean }
export const paymentParts = (b: Booking): PayPart[] => {
    const a = amountForBooking(b);
    if (!a) return [];
    const paid = b.paymentStatus === 'paid';
    const dp = b.deposit && b.deposit.amount > 0 && b.deposit.amount < a.amount ? b.deposit : null;
    const tip: PayPart[] = b.tip && b.tip > 0 ? [{ label: 'Tip', amount: b.tip, currency: a.currency, day: b.createdAt || '', paid }] : [];
    if (!dp) return [{ label: 'Price', amount: a.amount, currency: a.currency, day: b.createdAt || '', paid }, ...tip];
    return [
        { label: 'DP', amount: dp.amount, currency: a.currency, day: dp.paidAt || b.createdAt || '', paid: true },
        { label: 'Pelunasan', amount: a.amount - dp.amount, currency: a.currency, day: paid ? b.paidAt || b.createdAt || '' : b.createdAt || '', paid },
        ...tip,
    ];
};
/** what's been paid so far, and what's still owed */
export const paidOwed = (b: Booking) => paymentParts(b).reduce((t, p) => {
    if (p.paid) t.paid += p.amount; else t.owed += p.amount;
    return t;
}, { paid: 0, owed: 0 });

// Search: the words anywhere in the texts (any case), and a phone number however it's
// written: "0812 3456", "+62 812-3456" and "8123456" all find the same person.
export const matchesSearch = (needle: string, ...texts: (string | undefined | null)[]) => {
    const n = needle.trim().toLowerCase();
    if (!n) return true;
    if (texts.some((t) => (t || '').toLowerCase().includes(n))) return true;
    if (/[a-z@]/i.test(n)) return false; // (words, not a number)
    const digits = n.replace(/\D/g, '');
    if (digits.length < 4) return false;
    const core = digits.replace(/^(62|0)/, '');
    return texts.some((t) => (t || '').replace(/\D/g, '').includes(core));
};

// A booking code in words, for the dashboard: "C-42" → "Call · booking no. 42"
// (server/bookingStore.js nextRef). Older random codes → ''.
const REF_SERVICE: Record<string, string> = { C: 'Call', M: 'Meetup', H: 'Chat', N: 'New Year Reading', S: 'New Year Reading', T: '3-Card Spread', F: '5-Card Deep', L: 'Call', P: 'Pay as you like', E: 'Event', G: 'Tip', Z: 'Monthly zodiac', B: 'Call bundle', O: 'Other' };
export const refInWords = (ref?: string) => {
    const m = (ref || '').match(/^([A-Z])-(\d+)$/);
    return m ? `${REF_SERVICE[m[1]] || 'Booking'} · booking no. ${m[2]}` : '';
};

// Money formatting. `compact` yields chart-friendly short forms (e.g. "Rp 1.2jt").
export const fmtIDR = (v: number, compact = false) =>
    compact
        ? (v >= 1_000_000 ? `Rp ${(v / 1_000_000).toFixed(v % 1_000_000 ? 1 : 0)}jt` : `Rp ${Math.round(v / 1000)}rb`)
        : `Rp ${new Intl.NumberFormat('id-ID').format(Math.round(v))}`;
export const fmtUSD = (v: number, compact = false) =>
    compact ? `$${Math.round(v * 100) / 100}` : `$${new Intl.NumberFormat('en-US', Number.isInteger(Math.round(v * 100) / 100) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;
export const fmtMoney = (v: number, c: Cur, compact = false) => (c === 'IDR' ? fmtIDR(v, compact) : fmtUSD(v, compact));

/** the admin's one way to write a date: "28 Dec 26", "Mon, 28 Dec 26", "28 Dec 26, 20:00"
 *  (the year in two digits, Sasa 2026-12-31; papers and messages to clients keep 2026) */
export const sayDate = (d: Date, how: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: '2-digit' }) =>
    d.toLocaleString('en-GB', how).replace('Sept', 'Sep');
/** from one day to another: "8 – 14 Nov 26", "30 Nov – 6 Dec 26", "28 Dec 26 – 3 Jan 27" */
export const fmtRange = (from: string, to: string) => {
    if (from === to) return fmtDate(from);
    const [d, mon, y] = fmtDate(from).split(' '), [, mon2, y2] = fmtDate(to).split(' ');
    return `${y !== y2 ? `${d} ${mon} ${y}` : mon !== mon2 ? `${d} ${mon}` : d} – ${fmtDate(to)}`;
};

// Date formatting: "7 Oct 26". Takes a date-only ISO
// or a full timestamp (slices to the date), and builds from the parts so it never drifts a
// day across time zones.
export const fmtDate = (iso?: string, withYear = false): string => {
    if (!iso) return '—';
    // a full timestamp is read as the day in Jakarta (an evening order in UTC is the next day there)
    const day = iso.length > 10 && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) : iso.slice(0, 10);
    const [y, m, d] = day.split('-').map(Number);
    if (!y || !m || !d) return '—';
    const mon = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short' });
    return `${d} ${mon} ${String(y).slice(2)}`; // always with the year (withYear kept for callers)
};

/** a day said the short way: "today", "tomorrow", "yesterday", "Fri, 13 Nov 26" (Jakarta days) */
export const dayWord = (iso?: string): string => {
    if (!iso) return '';
    const jkt = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const today = jkt(Date.now());
    const day = iso.length > 10 ? jkt(Date.parse(iso)) : iso.slice(0, 10);
    if (day === today) return 'today';
    if (day === jkt(Date.now() + 86_400_000)) return 'tomorrow';
    if (day === jkt(Date.now() - 86_400_000)) return 'yesterday';
    const [y, m, d] = day.split('-').map(Number);
    const wd = new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short' });
    return `${wd}, ${fmtDate(day)}`;
};

/** a name written the way people expect: "sasa chat" → "Sasa Chat" (one typed in capitals
    or mixed case is left as it is) */
export const nameOf = (b: { name?: string }, fallback = '—') => {
    const n = (b.name || '').trim().replace(/\s+/g, ' ');
    if (!n) return fallback;
    return n === n.toLowerCase() ? n.replace(/(^|[\s'-])(\p{L})/gu, (_m, a: string, c: string) => a + c.toUpperCase()) : n;
};

// ---- one way to describe a booking, on every page ----

// Short admin names per service (the same ones the Revenue charts use).
export const SERVICE_NAME: Record<ServiceId, string> = {
    call: 'Call', chat: 'Chat', meetup: 'Meetup', newyear: 'New Year Reading',
    // (the website's Live Session is the global call: a Call with market Global)
    '3card': '3-Card Spread', '5card': '5-Card Deep',
    payl: 'Pay as you like',
    // an event she reads at (added in the dashboard only)
    event: 'Event',
    // its own service, only ever added from the old tracker (not bookable, not in Add booking)
    zodiac: 'Monthly zodiac',
    // 11 calls bought at once, only from the old tracker; the calls used from it are Calls at Rp 0
    bundle: 'Call bundle',
    // only from the old tracker, until Sasa decides what it becomes
    other: 'Other',
};

const isPricePart = (s: string) => /^(Rp|\$)\s?[\d.,]/i.test(s.trim());
const nameParts = (b: Booking) => (b.serviceName || '').split(/\s+[·—]\s+/).map((p) => p.trim()).filter(Boolean);

/** the service on its own: "Chat", "Call", "New Year Reading", "3-Card Spread" */
export const serviceTitle = (b: Booking) => SERVICE_NAME[b.serviceId] || nameParts(b)[0] || b.serviceId || '—';

// For tables, a booking as its service (each of the eight under its own name) and what was
// picked within it: its package or length.
/** the service a table's Service column shows: "Chat", "Call", "New Year Reading", … */
// 3-Card and 5-Card are both readings sent by email: one service, "Email reading", with the
// spread as its sub-service (Sasa, 2026-12-20)
const EMAIL_SPREADS: Record<string, string> = { '3card': '3-Card Spread', '5card': '5-Card Deep' };
export const serviceGroup = (b: Booking) => (EMAIL_SPREADS[b.serviceId] ? 'Email reading' : serviceTitle(b));
/** the eight services on offer as the Service column names them (a session's lengths and a
    chat's packages show up as sub-services with their orders) */
export const ALL_SERVICES: { name: string; subs: string[] }[] = [
    ...OFFERED_SERVICE_IDS.filter((id) => !EMAIL_SPREADS[id]).map((id) => ({ name: SERVICE_NAME[id], subs: [] as string[] })),
    { name: 'Email reading', subs: Object.values(EMAIL_SPREADS) },
];
/** what was picked within it, for the Sub-service column: "1 question", "30 min", or '' */
export const subServiceOf = (b: Booking) => (EMAIL_SPREADS[b.serviceId] || (b.serviceId === 'newyear' ? '' : detailOf(b)));

/** what was bought, short: a session by its length ("Call · 30 min", "Meetup · 1 h"),
    anything else as serviceLabel ("Chat · 1 question", "3-Card Spread") */
export const shortLabel = (b: Booking) => {
    if (!(b.date && b.time && b.durationMin > 0) || b.extraFor) return serviceLabel(b);
    return `${b.serviceId === 'call' ? 'Call' : serviceTitle(b)} · ${detailOf(b)}`;
};

/** the part after the service, for a table's own column: a session's length ("30 min",
    "1 h"), an order's package ("1 question"), or '' */
export const detailOf = (b: Booking) => {
    if (b.date && b.time && b.durationMin > 0 && !b.extraFor) {
        const h = Math.floor(b.durationMin / 60), m = b.durationMin % 60;
        return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
    }
    return packageOf(b);
};

/** a session in a few words: "Call with Tari", "Meetup with Rina", "Live Session with Mia" */
export const sessionTitle = (b: Booking) => `${serviceTitle(b)} with ${nameOf(b, 'someone')}`;

/** a package's name in English for the dashboard (bookings keep the name they were made
    with, which for Indonesia is Indonesian): "3 Pertanyaan" → "3 questions" */
export const packageEn = (p: string) => p
    .replace(/Beli 3 Dapat 5 Pertanyaan/i, 'Buy 3, get 5 questions')
    .replace(/Tambahan\s+(\d+)\s*Menit/i, 'Extra $1 min')
    .replace(/Jam Berikutnya(\s*\(per jam\))?/i, 'Each extra hour')
    .replace(/Jam Pertama/i, 'First hour')
    .replace(/(\d+)\s*Pertanyaan/i, (_m, n: string) => `${n} question${n === '1' ? '' : 's'}`)
    .replace(/(\d+)\s*Menit/i, '$1 min')
    .replace(/(\d+)\s*Jam\b/i, '$1 h');

/** what was picked within it, without the price: "3 questions", "30 min", or '' */
export const packageOf = (b: Booking) => nameParts(b).slice(1).filter((p) => !isPricePart(p)).map(packageEn).join(' · ');

/** "Chat · 3 questions", "Meetup · 2 h", "Live Session" (the price lives in its own column) */
export const serviceLabel = (b: Booking) => (b.serviceId === 'newyear' ? serviceTitle(b) : [serviceTitle(b), packageOf(b)].filter(Boolean).join(' · '));

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** when the session happens: "08 Nov 2026 · 13:00–15:00", or '' for an order without a time */
export const sessionWhen = (b: Booking) => {
    if (!b.date || !b.time) return '';
    const [h, m] = b.time.split(':').map(Number);
    const dur = b.durationMin > 0 ? b.durationMin : 30;
    return `${fmtDate(b.date)} · ${b.time}–${hhmm(h * 60 + m + dur)}`;
};

/** how it was paid: "PayPal", "Midtrans · QRIS", "Transfer / QRIS", "Manual", or '' while unpaid */
export const paymentMethodOf = (b: Booking) => {
    if (b.paymentMethod) {
        return b.paymentMethod.replace(/·\s*(\w+)/, (_, w: string) => `· ${w.length <= 4 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).replace(/_/g, ' ')}`);
    }
    if (b.paymentStatus !== 'paid') return '';
    if (b.source === 'manual' || b.source === 'import') return 'Manual';
    return b.market === 'ID' ? 'Transfer / QRIS' : 'PayPal';
};

/** the booking's amount, formatted ("Rp 220.000", "$45"), or '—' */
export const amountLabel = (b: Booking) => {
    const a = amountForBooking(b);
    return a ? fmtMoney(a.amount, a.currency) : '—';
};
/** the same, short, for phone lists: "Rp 315k" */
export const amountShort = (b: Booking) => {
    const a = amountForBooking(b);
    return a ? fmtShort(a.amount, a.currency) : '—';
};

// The form's contact line is "WA: 0812… · Email: a@b.co"; a manual order may be a bare number.
export const emailOf = (contact?: string) => ((contact || '').match(/[^\s:·<>]+@[^\s·<>]+\.[a-z]{2,}/i) || [])[0] || '';
/** a phone number written one way: "6281294058561" and "081294058561" both → "0812 9405 8561";
    a number with another country code ("+81 90…") is left as it was typed */
export const fmtPhone = (raw: string) => {
    const t = (raw || '').trim();
    let d = t.replace(/\D/g, '');
    if (!d) return t;
    if (t.startsWith('+') && !d.startsWith('62')) return t;
    if (d.startsWith('62')) d = '0' + d.slice(2);
    else if (d.startsWith('8')) d = '0' + d;
    if (!d.startsWith('0') || d.length < 9) return t;
    return [d.slice(0, 4), d.slice(4, 8), d.slice(8)].filter(Boolean).join(' ');
};

export const phoneOf = (contact?: string) => {
    const c = contact || '';
    const wa = (c.match(/WA:\s*([^·]+)/i) || [])[1];
    if (wa) return wa.trim();
    const rest = c.replace(/[^\s:·]+@[^\s·]+/, '').replace(/Email:/i, '').replace(/·/g, ' ').trim();
    return /\d{6,}/.test(rest.replace(/[\s-]/g, '')) ? rest : '';
};

// ---- how long an order (no fixed time) has waited, against what the site promises ----
// 3-Card / 5-Card: "within 24 hours" (Services, FAQ); New Year Reading: "2 hari kerja".
// Chat has no stated deadline. The clock starts when it's paid (paidAt, or the order
// time for one paid in the form).
const PROMISE: Record<string, { hours?: number; workDays?: number }> = {
    '3card': { hours: 24 },
    '5card': { hours: 24 },
    newyear: { workDays: 2 },
    chat: { hours: 6 }, // Mayanov's own target for a chat reply
};
/** how close to due an order turns amber: 2 hours for a chat (6 h in all), 6 for readings */
export const soonMs = (serviceId: string) => (serviceId === 'chat' ? 2 : 6) * HOUR;
const HOUR = 3_600_000;
// Jakarta weekday (0 Sun … 6 Sat) of an instant
const jktDay = (ms: number) => new Date(ms + 7 * HOUR).getUTCDay();
const addWorkDays = (from: number, n: number) => {
    let t = from;
    while (n > 0) { t += 24 * HOUR; const d = jktDay(t); if (d !== 0 && d !== 6) n--; }
    return t;
};
export type OrderClock =
    | { kind: 'unpaid' }
    | { kind: 'waiting'; since: number }
    | { kind: 'due'; since: number; due: number }
    // a chat bundle with no question waiting: nothing is due until they ask the next
    | { kind: 'left'; left: number; total: number };
export const orderClock = (b: Booking): OrderClock => {
    if (b.paymentStatus !== 'paid') return { kind: 'unpaid' };
    const q = bundleState(b);
    if (q && !q.open) return { kind: 'left', left: q.left, total: q.total };
    const since = Date.parse((q && q.askedAt) || b.paidAt || b.createdAt || '') || Date.now();
    const p = PROMISE[b.serviceId];
    if (!p) return { kind: 'waiting', since };
    return { kind: 'due', since, due: p.workDays ? addWorkDays(since, p.workDays) : since + (p.hours || 24) * HOUR };
};
/** '45 min', '5 h', '2 d 3 h' */
export const spanLabel = (ms: number) => {
    const min = Math.max(0, Math.round(ms / 60_000));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    if (h < 48) return `${h} h`;
    const d = Math.floor(h / 24), rest = h % 24;
    return rest ? `${d} d ${rest} h` : `${d} d`;
};

/** a date of birth ('YYYY-MM-DD') in words, with the age today: { text: '12 Mar 1995', age: 31 } (null if none) */
export const birthOf = (dob?: string | null) => {
    const d0 = (dob || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d0)) return null;
    const [y, m, d] = d0.split('-').map(Number);
    const now = new Date();
    const age = now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
    return { text: sayDate(new Date(y, m - 1, d), { day: 'numeric', month: 'short', year: '2-digit' }), age };
};

/** Booked as a session (a call, meetup or event, or a call bundle), not something to write
 *  and send. Orders lists only the rest: readings and chats to answer (Sasa, 2026-12-11). */
const SESSION_SERVICES = new Set(['call', 'meetup', 'event', 'bundle']);
export const isSessionService = (b: Booking) => SESSION_SERVICES.has(b.serviceId);

// Short money for phone lists (the board 'Admin on mobile', compact): rupiah under a million in
// thousands ("Rp 315k"), from a million in juta with one decimal at most ("Rp 1,6jt", "Rp 6jt").
// Dollars as they are. The exact amount stays in popups, forms and documents.
export const fmtShort = (v: number, c: Cur) => {
    if (c !== 'IDR') return fmtUSD(v);
    // thousands as k, millions too: "Rp 250k", "Rp 1.595k" (the board 'Admin on mobile')
    if (Math.abs(v) >= 1_000) return `Rp ${Math.round(v / 1_000).toLocaleString('id-ID')}k`;
    return fmtIDR(v);
};
