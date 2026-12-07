// The old tracker (the Google Sheet's "Master" tab, downloaded as CSV), read for
// scripts/import-tracker.mjs: every row worked out into the order it becomes, and what's
// worth knowing before anything is saved. Nothing here talks to the database.

export interface ImportRow {
    sheetRow: number;      // the row number in the sheet (1 = its first line)
    date: string;          // 'YYYY-MM-DD'
    name: string;
    phone: string;         // '+62812…' or ''
    serviceId: string;     // chat | call | meetup | newyear | 5card | event | zodiac | bundle | other ('tip' only until it's put on its order)
    market: 'ID' | 'Global'; // Global: an English-site customer (5-Card Deep, an international call)
    serviceName: string;   // as the admin stores it: 'Konsultasi via Chat · 1 Pertanyaan'
    amount: number;        // rupiah
    tip?: number;          // a tip on top (rupiah): its own row in the sheet, put on this order
    bundleSize?: number;   // a Call bundle bought: how many calls it holds
    bundleOf?: number;     // a call used from a bundle: the sheet row of the bundle it came from…
    bundleCall?: number;   // …and which of its calls it was
    paid: boolean;
    note: string;
    occ: number;           // how many identical rows came before it (keeps true twins apart)
    sheetService: string;  // the service as the sheet wrote it
}
/** a Call bundle bought, and the calls used from it (`before`: used before it was bought) */
export interface BundleUse { sheetRow: number; date: string; name: string; size: number; used: number[]; before: number }
export interface Skipped { sheetRow: number; why: string }
export interface MonthCheck { key: string; label: string; sheet: number; imported: number; held: number; rows: number[] }
/** rows kept out until Mayanov decides what they are (the sheet's money still adds up with them) */
export interface Held { label: string; rows: number[]; amount: number }
export interface TrackerCheck {
    rows: ImportRow[];
    skipped: Skipped[];
    emptyRows: number;
    total: number;
    customers: number;
    byService: { id: string; label: string; count: number; amount: number }[];
    months: MonthCheck[];
    noName: number[];
    notPaid: number[];
    emptyPrice: number[];
    bundleZero: number;
    unknown: { name: string; rows: number[] }[];
    held: Held[];
    tips: { sheetRow: number; into: number | null }[];   // into: the row the tip was added to
    bundles: BundleUse[];                                 // each Call bundle bought and its calls
    worked: Worked[];                                     // no-note rows placed by their customer's rule
    flagged: { sheetRow: number; why: string }[];         // …and those the rule couldn't place (stay Other)
    deposits: { rows: number[]; into: number }[];         // an event's DP and pelunasan, made one
}

// ---- CSV, read properly: quoted fields, commas and line breaks inside quotes ----
export function parseCsv(text: string): string[][] {
    const out: string[][] = [];
    let row: string[] = [], cell = '', q = false;
    const t = text.replace(/^﻿/, '');
    for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (q) {
            if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
            else cell += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && t[i + 1] === '\n') i++;
            row.push(cell); out.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); out.push(row); }
    return out;
}

// ---- the services: the sheet's names → how the admin stores them ----
/** calls in one Call bundle (Sasa, 2026-12-07) */
export const BUNDLE_SIZE = 11;
const CALL = 'Panggilan Suara & Video', CHAT = 'Konsultasi via Chat', MEET = 'Sesi Tatap Muka';
const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
type Mapped = { id: string; name: string; note?: string; hold?: string; market?: 'Global' };
// meetup next hour: the old Rp 300K and the 2026 Rp 360K are both Jam Berikutnya, at the
// price paid; held: not brought in until Mayanov says what it is (listed in the check)
const SERVICE_MAP: Record<string, Mapped> = {
    'call - 30 mins': { id: 'call', name: `${CALL} · 30 Menit` },
    'off hour call 30min': { id: 'call', name: `${CALL} · 30 Menit`, note: 'off hours' },
    'call - 1 hour': { id: 'call', name: `${CALL} · 60 Menit` },
    'extra call - 15 minutes': { id: 'call', name: `${CALL} · Tambahan 15 Menit` },
    // a Call bundle (11 calls, no longer sold) is its own service; each call used from it is
    // a 30-min Call at Rp 0, linked to the bundle it came from (see BUNDLE_SIZE)
    'bundle call 30min purchase': { id: 'bundle', name: `Call bundle · ${BUNDLE_SIZE} calls` },
    'bundle call 30min usage': { id: 'call', name: `${CALL} · 30 Menit`, note: 'From bundle' },
    'chat - 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan` },
    // a promo: the same chat at the price paid
    'promo chat 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan` },
    'promo disc 15rb chat 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan` },
    'chat - 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan` },
    'promo chat 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan` },
    'promo disc 15rb chat 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan` },
    'meetup - 1st hour': { id: 'meetup', name: `${MEET} · Jam Pertama` },
    'meetup - next hour': { id: 'meetup', name: `${MEET} · Jam Berikutnya` },
    '2026 meetup next hour': { id: 'meetup', name: `${MEET} · Jam Berikutnya` },
    'extra meetup - 30 mins': { id: 'meetup', name: `${MEET} · Tambahan 30 Menit` },
    '2026 extra meetup - 30 mins': { id: 'meetup', name: `${MEET} · Tambahan 30 Menit` },
    'extra meetup - 45 mins': { id: 'meetup', name: `${MEET} · Tambahan 45 Menit` },
    '2026 extra meetup - 45 mins': { id: 'meetup', name: `${MEET} · Tambahan 45 Menit` },
    'new year reading': { id: 'newyear', name: 'New Year Reading' },
    'operation happy birthday': { id: 'payl', name: 'Pay as you like', note: 'Birthday promo' },
};
/** how one sheet row's service comes in; `known` is false for a name the list above lacks */
export function mapService(sheetService: string, note: string): Mapped & { known: boolean } {
    const k = key(sheetService);
    if (SERVICE_MAP[k]) return { ...SERVICE_MAP[k], known: true };
    const what = (s: string) => s.replace(/\s*·\s*/g, ', ').trim().slice(0, 120);
    if (k === 'others' || k === 'other') {
        // an event (a market, an office, a party; its deposit and the rest paid after) → Event
        const n = note.trim();
        if (!n) return { id: 'other', name: 'Other', note: 'no note in the tracker', known: true };
        if (/\bevent\b|\bDP\b|pelunasan/i.test(n)) {
            // 'Event Grand Dafam' → 'Event · Grand Dafam' (the word isn't said twice); a
            // deposit and the rest paid ('DP event X', 'pelunasan event X') name one event
            const which = what(n.replace(/\b(event|DP|pelunasan)\b/gi, ' ').replace(/\s+/g, ' '));
            return { id: 'event', name: which ? `Event · ${which}` : 'Event', known: true };
        }
        if (/^tips?$/i.test(n)) return { id: 'tip', name: 'Tip', known: true };
        if (/zodiac/i.test(n)) return { id: 'zodiac', name: 'Monthly zodiac', known: true };
        // the rest of an order's price, paid after: added to that order (see below)
        if (/kurang\s*bayar/i.test(n)) return { id: 'shortfall', name: 'Kurang bayar', known: true };
        if (/chat\s*2\s*pertanyaan/i.test(n)) return { id: 'chat', name: `${CHAT} · 2 Pertanyaan`, known: true };
        // an English-site customer: 'chat bule $20', '20$' → 5-Card Deep
        if (/chat\s*bule|^\$\s*20$|^20\s*\$$/i.test(n)) return { id: '5card', name: '5-Card Deep', market: 'Global', known: true };
        if (/^(additional|extra+)\b.*\b30\s*min/i.test(n)) return { id: 'meetup', name: `${MEET} · Tambahan 30 Menit`, known: true };
        if (/^int(ernational)?\.?\s*call\s*30\s*min/i.test(n)) return { id: 'call', name: `${CALL} · 30 Menit`, market: 'Global', known: true };
        return { id: 'other', name: what(n) ? `Other · ${what(n)}` : 'Other', known: true };
    }
    if (k === 'event' || k === 'events') return { id: 'event', name: what(note) ? `Event · ${what(note)}` : 'Event', known: true };
    return { id: 'other', name: `Other · ${what(sheetService)}`, known: false };
}
export const IMPORT_GROUP: Record<string, string> = { call: 'Call', chat: 'Chat', meetup: 'Meetup', newyear: 'New Year Reading', '5card': '5-Card Deep', payl: 'Pay as you like', event: 'Event', zodiac: 'Monthly zodiac', bundle: 'Call bundle', other: 'Other' };

// ---- the cells ----
const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12,
};
const iso = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
/** '27-Dec-2023', '10 Mar 2024', '2023-12-27', '27/12/2023' → '2023-12-27' (null if not a date) */
export function parseDate(raw: string): string | null {
    const s = raw.trim();
    let m = s.match(/^(\d{1,2})[\s\-/.]+([A-Za-z]{3,})\.?[\s\-/.,]+(\d{2,4})$/);
    if (m) {
        const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
        const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
        return mon ? iso(y, mon, +m[1]) : null;
    }
    m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m) { const mon = MONTHS[m[1].slice(0, 3).toLowerCase()]; return mon ? iso(+m[3], mon, +m[2]) : null; }
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return iso(+m[3], +m[2], +m[1]);
    return null;
}
/** 'Rp360,000', 'Rp 1.234.107', '360000', 'Rp17,084.00' → rupiah; '' → 0 (empty); null if it isn't a price */
export function parsePrice(raw: string): { amount: number; empty: boolean } | null {
    let s = raw.trim().replace(/^(rp|idr)\.?/i, '').replace(/\s/g, '');
    if (!s || s === '-') return { amount: 0, empty: true };
    if (/[^\d.,]/.test(s)) return null;
    s = s.replace(/[.,]\d{1,2}$/, ''); // cents
    const d = s.replace(/[.,]/g, '');
    if (!d) return null;
    const n = Number(d);
    return Number.isFinite(n) ? { amount: n, empty: false } : null;
}
/** '+6281…', '6281…', '0812…', '81…' → '+6281…'; another country's number keeps its code */
export function normPhone(raw: string): string {
    const t = raw.trim();
    let d = t.replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (!t.startsWith('+') && d.startsWith('8') && d.length >= 9 && d.length <= 12) d = '62' + d;
    return '+' + d;
}
// the sheet's own month column: '2401 (Jan 2024)' → '2024-01'
const monthOfLabel = (raw: string) => {
    const m = raw.trim().match(/^(\d{2})(\d{2})\b/);
    return m && +m[2] >= 1 && +m[2] <= 12 ? `20${m[1]}-${m[2]}` : null;
};
const monthLabel = (k: string) => {
    const [y, m] = k.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};

// ---- the whole file ----
export class TrackerError extends Error {}

/** how a customer's "Others" with no note come in (Mayanov's word, kept outside the repo
 *  with the customers' names: ~/.mayanov/tracker-customers.json, keyed by name):
 *  'closest': the service whose price is the nearest at or below the amount, the rest a tip;
 *  a service id ('call60'): that service, the rest a tip */
export type CustomerRule = 'closest' | keyof typeof PRICED;
// the services and the prices the sheet used for them (the same 2024–2026), for the rules above
const PRICED = {
    chat1: { id: 'chat', name: `${CHAT} · 1 Pertanyaan`, price: 140_000 },
    call30: { id: 'call', name: `${CALL} · 30 Menit`, price: 220_000 },
    chat3: { id: 'chat', name: `${CHAT} · 3 Pertanyaan`, price: 315_000 },
    call60: { id: 'call', name: `${CALL} · 60 Menit`, price: 360_000 },
    meetup: { id: 'meetup', name: `${MEET} · Jam Pertama`, price: 450_000 },
};
// a longer meetup: the first hour, then next hours (Rp 300,000 each) and an extra 30 or 45
// minutes (Rp 180,000 / Rp 225,000): the sheet's meetup prices until the 2026 ones (June 2026)
const MEETUPS = (() => {
    const out: { id: string; name: string; price: number }[] = [];
    for (let next = 0; next <= 6; next++) {
        for (const [extra, add] of [['', 0], ['Tambahan 30 Menit', 180_000], ['Tambahan 45 Menit', 225_000]] as const) {
            const parts = ['Jam Pertama', ...(next ? [`${next} Jam Berikutnya`] : []), ...(extra ? [extra] : [])];
            out.push({ id: 'meetup', name: `${MEET} · ${parts.join(' + ')}`, price: 450_000 + next * 300_000 + add });
        }
    }
    return out;
})();
/** a no-note row worked out by its customer's rule: what it was, and the rest as a tip */
export interface Worked { sheetRow: number; date: string; amount: number; service: string; price: number; tip: number }

/** what one "Others" row was, by its sheet row (Mayanov, per row): 'tip' (a tip on the same
 *  person's order that day), or 'extra:<what>' / 'extra+tip:<what>' (more time on that order:
 *  all of it, or its usual price and the rest a tip) */
export type RowRule = 'tip' | `extra:${string}` | `extra+tip:${string}`;
// the usual price of more time, by the service it's added to and the day: a meetup hour was
// Rp 300,000 and is Rp 360,000 since the 2026 prices (June 2026); less time is that hour's
// share (30 min half of it) (Mayanov, 2026-12-07)
const MEETUP_HOUR_2026_FROM = '2026-06-10';
const extraPrice = (service: string, what: string, date: string): number | undefined => {
    if (service === 'call') return what === 'Tambahan 15 Menit' ? 110_000 : undefined;
    if (service !== 'meetup') return undefined;
    const hour = date >= MEETUP_HOUR_2026_FROM ? 360_000 : 300_000;
    const hours: Record<string, number> = { 'Tambahan 30 Menit': 0.5, 'Tambahan 45 Menit': 0.75, 'Jam Berikutnya': 1, 'Tambahan 1,5 Jam': 1.5 };
    return hours[what] !== undefined ? Math.round(hour * hours[what]) : undefined;
};
export interface Rules { customers?: Record<string, CustomerRule>; rows?: Record<string, RowRule> }

export function checkTracker(text: string, { customers = {}, rows: rowRules = {} }: Rules = {}): TrackerError | TrackerCheck {
    const grid = parseCsv(text);
    const headAt = grid.findIndex((r) => r.some((c) => key(c) === 'service'));
    if (headAt < 0) return new TrackerError('No “Service” column found. Is this the Master tab, downloaded as .csv?');
    const head = grid[headAt].map(key);
    const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
    const svcCol = col('service');
    const nameCol = col('name', 'customer', 'nama');
    const phoneCol = col('phone number', 'phone', 'whatsapp', 'wa', 'no hp', 'nomor');
    const priceCol = col('price', 'amount', 'harga');
    const payCol = col('payment status', 'payment', 'status');
    const noteCol = col('notes', 'note', 'catatan');
    // two "Month" columns: the sheet's month ('2401 (Jan 2024)') and the date itself
    const monthish = head.map((h, i) => (h === 'month' || h === 'date' || h === 'tanggal' ? i : -1)).filter((i) => i >= 0);
    const body = grid.slice(headAt + 1);
    const sample = (i: number) => body.slice(0, 200).map((r) => r[i] || '').filter((v) => v.trim());
    const labelCol = monthish.find((i) => sample(i).some((v) => monthOfLabel(v))) ?? -1;
    const dateCol = monthish.find((i) => i !== labelCol && sample(i).some((v) => parseDate(v))) ?? -1;
    if (dateCol < 0) return new TrackerError('No date column found (the second “Month” column, with dates like 27-Dec-2023).');
    if (priceCol < 0) return new TrackerError('No “Price” column found.');

    const cell = (r: string[], i: number) => (i >= 0 ? (r[i] || '').trim() : '');
    const rows: ImportRow[] = [];
    const skipped: Skipped[] = [];
    const sheetMonth = new Map<string, { sum: number; rows: number[] }>();
    const seen = new Map<string, number>();
    let emptyRows = 0;
    const noName: number[] = [], notPaid: number[] = [], emptyPrice: number[] = [];
    const unknown = new Map<string, number[]>();
    const held = new Map<string, Held>();
    const heldByMonth = new Map<string, number>();
    let bundleZero = 0;

    body.forEach((r, i) => {
        const sheetRow = headAt + i + 2;
        const rawDate = cell(r, dateCol), name = cell(r, nameCol), svc = cell(r, svcCol), rawPrice = cell(r, priceCol);
        if (!rawDate && !name) {
            // a row with nothing in it (or only a leftover month label / service)
            if (r.some((c) => c.trim()) && rawPrice && parsePrice(rawPrice)?.amount) skipped.push({ sheetRow, why: 'a price but no date or name' });
            else emptyRows++;
            return;
        }
        const price = parsePrice(rawPrice);
        const labelMonth = labelCol >= 0 ? monthOfLabel(cell(r, labelCol)) : null;
        const date = parseDate(rawDate);
        const monthKey = labelMonth || date?.slice(0, 7) || null;
        if (monthKey) {
            const m = sheetMonth.get(monthKey) || { sum: 0, rows: [] };
            m.sum += price?.amount || 0;
            sheetMonth.set(monthKey, m);
        }
        const skip = (why: string) => { skipped.push({ sheetRow, why }); if (monthKey) sheetMonth.get(monthKey)!.rows.push(sheetRow); };
        if (!date) return skip(rawDate ? `date “${rawDate}” not understood` : 'no date');
        if (!price) return skip(`price “${rawPrice}” not understood`);
        if (!svc) return skip('no service');
        const note = cell(r, noteCol);
        const s = mapService(svc, note);
        if (s.hold) {
            const h = held.get(s.hold) || { label: s.hold, rows: [], amount: 0 };
            h.rows.push(sheetRow); h.amount += price.amount;
            held.set(s.hold, h);
            heldByMonth.set(date.slice(0, 7), (heldByMonth.get(date.slice(0, 7)) || 0) + price.amount);
            return;
        }
        if (!s.known) { const k = svc.trim(); unknown.set(k, [...(unknown.get(k) || []), sheetRow]); }
        if (!name) noName.push(sheetRow);
        const paid = key(cell(r, payCol)) === 'paid';
        if (!paid) notPaid.push(sheetRow);
        if (price.empty) emptyPrice.push(sheetRow);
        if (key(svc) === 'bundle call 30min usage' && price.amount === 0) bundleZero++;
        const phone = normPhone(cell(r, phoneCol));
        const fullNote = [note, s.note].filter(Boolean).join(' · ');
        const id = [date, name || 'No name', phone, s.id, s.name, price.amount, fullNote].join('|');
        const occ = seen.get(id) || 0;
        seen.set(id, occ + 1);
        // a date in another month than the sheet's month column: listed under that month
        if (labelMonth && labelMonth !== date.slice(0, 7)) {
            sheetMonth.get(labelMonth)!.rows.push(sheetRow);
            const there = sheetMonth.get(date.slice(0, 7)) || { sum: 0, rows: [] };
            there.rows.push(sheetRow);
            sheetMonth.set(date.slice(0, 7), there);
        }
        rows.push({ sheetRow, date, name: name || 'No name', phone, serviceId: s.id, serviceName: s.name, market: s.market || 'ID', amount: price.amount, paid, note: fullNote, occ, sheetService: svc });
    });

    // the money per month, counted before tips and deposits are put together (so each
    // still counts in the month the sheet has it)
    const importedByMonth = new Map<string, number>();
    rows.forEach((r) => importedByMonth.set(r.date.slice(0, 7), (importedByMonth.get(r.date.slice(0, 7)) || 0) + r.amount));

    const rp = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;
    // an "Others" with no note, for a customer Mayanov has a rule for: the service it was, and
    // what's left over as its tip (a row the rule can't place stays Other, listed in `flagged`)
    const worked: Worked[] = [], flagged: { sheetRow: number; why: string }[] = [];
    // a row Mayanov said what it was: a tip, or more time on the order just before it
    rows.forEach((r) => {
        const rule = rowRules[String(r.sheetRow)];
        if (!rule) return;
        if (rule === 'tip') { Object.assign(r, { serviceId: 'tip', serviceName: 'Tip', note: '' }); return; }
        const [kind, what] = [rule.slice(0, rule.indexOf(':')), rule.slice(rule.indexOf(':') + 1)];
        Object.assign(r, { serviceId: kind === 'extra+tip' ? 'extra+tip' : 'extra', serviceName: what, note: '' });
    });
    const rules = new Map(Object.entries(customers).map(([n, r]) => [key(n), r]));
    rows.forEach((r) => {
        const rule = rules.get(key(r.name));
        if (!rule || r.serviceId !== 'other' || r.note !== 'no note in the tracker') return;
        // (the longest meetup there is for the money, rather than the first hour and a big tip)
        const fits = [...Object.values(PRICED), ...MEETUPS].filter((p) => p.price <= r.amount);
        const svc = rule === 'closest'
            ? fits.sort((a, b) => b.price - a.price)[0]
            : PRICED[rule].price <= r.amount ? PRICED[rule] : undefined;
        // below the customer's set service: a tip on that customer's order before it (Mayanov)
        if (!svc && rule !== 'closest') {
            Object.assign(r, { serviceId: 'tip', serviceName: 'Tip', note: '' });
            worked.push({ sheetRow: r.sheetRow, date: r.date, amount: r.amount, service: 'Tip on the order before it', price: 0, tip: r.amount });
            return;
        }
        if (!svc) { flagged.push({ sheetRow: r.sheetRow, why: `${rp(r.amount)} is below ${rule === 'closest' ? 'every price' : `${PRICED[rule].name} (${rp(PRICED[rule].price)})`}` }); return; }
        const tip = r.amount - svc.price;
        Object.assign(r, { serviceId: svc.id, serviceName: svc.name, amount: svc.price, note: 'worked out from the price' });
        if (tip) r.tip = (r.tip || 0) + tip;
        worked.push({ sheetRow: r.sheetRow, date: r.date, amount: svc.price + tip, service: svc.name, price: svc.price, tip });
    });
    const gone = new Set<ImportRow>();
    // a tip isn't a service: it goes on that customer's order the same day (the nearest row
    // above, else below) as its tip; one with no such order is held
    const tips: { sheetRow: number; into: number | null }[] = [];
    rows.forEach((t, i) => {
        const merging = ['tip', 'shortfall', 'extra', 'extra+tip'];
        if (!merging.includes(t.serviceId)) return;
        const same = (r: ImportRow) => r !== t && !gone.has(r) && !merging.includes(r.serviceId) && r.date === t.date && key(r.name) === key(t.name) && t.name !== 'No name';
        let into: ImportRow | undefined;
        for (let j = i - 1; j >= 0 && !into; j--) if (same(rows[j])) into = rows[j];
        for (let j = i + 1; j < rows.length && !into; j++) if (same(rows[j])) into = rows[j];
        if (!into) {
            const label = t.serviceId === 'tip' ? 'Tips with no order' : t.serviceId === 'shortfall' ? 'Kurang bayar with no order' : 'More time with no order';
            const h = held.get(label) || { label, rows: [], amount: 0 };
            h.rows.push(t.sheetRow); h.amount += t.amount;
            held.set(h.label, h);
            const m = t.date.slice(0, 7);
            importedByMonth.set(m, (importedByMonth.get(m) || 0) - t.amount);
            heldByMonth.set(m, (heldByMonth.get(m) || 0) + t.amount);
            gone.add(t);
            if (t.serviceId === 'tip') tips.push({ sheetRow: t.sheetRow, into: null });
            return;
        }
        // kurang bayar: the rest of that order's price, so it goes on its price (the money stays
        // in the same month); a tip stays apart from the price
        if (t.serviceId === 'shortfall') {
            into.amount += t.amount;
            into.note = [into.note, `kurang bayar ${rp(t.amount)} paid after`].filter(Boolean).join(' · ');
        } else if (t.serviceId === 'extra' || t.serviceId === 'extra+tip') {
            // more time: the same order, longer ('Sesi Tatap Muka · Jam Pertama + Tambahan 30 Menit')
            const usual = extraPrice(into.serviceId, t.serviceName, t.date);
            const price = t.serviceId === 'extra' ? t.amount : Math.min(usual ?? t.amount, t.amount);
            if (t.serviceId === 'extra+tip' && usual === undefined) flagged.push({ sheetRow: t.sheetRow, why: `no usual price for ${t.serviceName}: all of it counted as the time, no tip` });
            else if (t.serviceId === 'extra+tip' && usual! > t.amount) flagged.push({ sheetRow: t.sheetRow, why: `${rp(t.amount)} is below the usual ${rp(usual!)}: all of it counted as the time, no tip` });
            else if (t.serviceId === 'extra' && usual !== t.amount) flagged.push({ sheetRow: t.sheetRow, why: `${t.serviceName} at ${rp(t.amount)} (the usual price ${usual ? rp(usual) : 'isn\'t in the sheet'}): saved at the price paid` });
            into.serviceName = `${into.serviceName} + ${t.serviceName}`;
            into.amount += price;
            if (t.amount > price) into.tip = (into.tip || 0) + t.amount - price;
            worked.push({ sheetRow: t.sheetRow, date: t.date, amount: t.amount, service: `${t.serviceName} on row ${into.sheetRow} → ${into.serviceName}`, price, tip: t.amount - price });
        } else into.tip = (into.tip || 0) + t.amount;
        if (!t.paid) into.paid = false;
        gone.add(t);
        if (t.serviceId !== 'tip') return;
        tips.push({ sheetRow: t.sheetRow, into: into.sheetRow });
    });
    // an event's deposit and the rest paid ('DP …' and 'pelunasan …'): one event, on the deposit's day
    const deposits: { rows: number[]; into: number }[] = [];
    rows.forEach((dp) => {
        if (dp.serviceId !== 'event' || gone.has(dp) || !/\bDP\b/i.test(dp.note)) return;
        const rest = rows.find((r) => r !== dp && !gone.has(r) && r.serviceId === 'event' && r.serviceName === dp.serviceName && /pelunasan/i.test(r.note));
        if (!rest) return;
        dp.note = `DP ${rp(dp.amount)} + pelunasan ${rp(rest.amount)}${rest.date !== dp.date ? ` (${rest.date})` : ''}`;
        dp.amount += rest.amount;
        dp.paid = dp.paid && rest.paid;
        gone.add(rest);
        deposits.push({ rows: [dp.sheetRow, rest.sheetRow], into: dp.sheetRow });
    });
    // a Call bundle's calls: one customer's calls from bundles, in the sheet's order, fill
    // that customer's bundles in the order bought, 11 each (the sheet's "dah terakhir" on row 1154 is
    // the 99th call: the last of the 9th bundle). A call can come a little before the next
    // bundle was paid for; `before` counts those
    const bundles: BundleUse[] = [];
    const byCustomer = new Map<string, { bought: ImportRow[]; used: ImportRow[] }>();
    rows.forEach((r) => {
        const isBuy = r.serviceId === 'bundle', isUse = key(r.sheetService) === 'bundle call 30min usage';
        if (!isBuy && !isUse) return;
        if (isBuy) r.bundleSize = BUNDLE_SIZE;
        const c = byCustomer.get(key(r.name)) || { bought: [], used: [] };
        (isBuy ? c.bought : c.used).push(r);
        byCustomer.set(key(r.name), c);
    });
    byCustomer.forEach(({ bought, used }) => {
        const list = bought.map((b) => ({ sheetRow: b.sheetRow, date: b.date, name: b.name, size: BUNDLE_SIZE, used: [] as number[], before: 0 }));
        bundles.push(...list);
        used.forEach((u, i) => {
            const n = Math.floor(i / BUNDLE_SIZE);
            const into = list[n];
            if (!into) {
                // more calls than the customer's bundles hold: kept out
                const h = held.get('Bundle calls with no bundle left') || { label: 'Bundle calls with no bundle left', rows: [], amount: 0 };
                h.rows.push(u.sheetRow); h.amount += u.amount;
                held.set(h.label, h);
                const m = u.date.slice(0, 7);
                importedByMonth.set(m, (importedByMonth.get(m) || 0) - u.amount);
                heldByMonth.set(m, (heldByMonth.get(m) || 0) + u.amount);
                gone.add(u);
                return;
            }
            u.bundleOf = into.sheetRow;
            u.bundleCall = (i % BUNDLE_SIZE) + 1;
            u.note = [u.note, `call ${u.bundleCall} of ${BUNDLE_SIZE}, bundle bought ${into.date}`].join(' · ');
            into.used.push(u.sheetRow);
            if (u.date < into.date) into.before++;
        });
    });
    const kept = rows.filter((r) => !gone.has(r));
    // (the same row twice in the sheet stays twice; worked out again after the merging)
    const twins = new Map<string, number>();
    kept.forEach((r) => {
        const id = [r.date, r.name, r.phone, r.serviceId, r.serviceName, r.amount, r.note].join('|');
        r.occ = twins.get(id) || 0;
        twins.set(id, r.occ + 1);
    });
    rows.length = 0;
    rows.push(...kept);
    const keys = [...new Set([...sheetMonth.keys(), ...importedByMonth.keys(), ...heldByMonth.keys()])].sort();
    const months = keys.map((k) => ({ key: k, label: monthLabel(k), sheet: sheetMonth.get(k)?.sum || 0, imported: importedByMonth.get(k) || 0, held: heldByMonth.get(k) || 0, rows: sheetMonth.get(k)?.rows || [] }));

    const svcMap = new Map<string, { count: number; amount: number }>();
    rows.forEach((r) => { const v = svcMap.get(r.serviceId) || { count: 0, amount: 0 }; v.count++; v.amount += r.amount + (r.tip || 0); svcMap.set(r.serviceId, v); });
    const byService = [...svcMap].map(([id, v]) => ({ id, label: IMPORT_GROUP[id] || id, ...v })).sort((a, b) => b.count - a.count);

    // about how many people: one per phone number, and one per name for those without one
    const people = new Set(rows.map((r) => (r.phone ? `p:${r.phone}` : `n:${key(r.name)}`)));

    return {
        rows, skipped, emptyRows,
        total: rows.reduce((s, r) => s + r.amount + (r.tip || 0), 0),
        customers: people.size,
        byService, months, noName, notPaid, emptyPrice, bundleZero,
        unknown: [...unknown].map(([name, rs]) => ({ name, rows: rs })),
        held: [...held.values()],
        tips, deposits, bundles, worked, flagged,
    };
}

/** row numbers said short: '12, 40, 41 and 9 more' */
export const rowList = (rows: number[], max = 8) =>
    rows.length <= max ? rows.join(', ') : `${rows.slice(0, max).join(', ')} and ${rows.length - max} more`;
