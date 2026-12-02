// The old tracker (the Google Sheet's "Master" tab, downloaded as CSV), read in the
// browser for the Import tracker page: every row worked out into the order it becomes,
// and what's worth knowing before anything is saved. Nothing here talks to the server.

export interface ImportRow {
    sheetRow: number;      // the row number in the sheet (1 = its first line)
    date: string;          // 'YYYY-MM-DD'
    name: string;
    phone: string;         // '+62812…' or ''
    serviceId: string;     // chat | call | meetup | special | payl | other
    serviceName: string;   // as the admin stores it: 'Konsultasi via Chat · 1 Pertanyaan'
    amount: number;        // rupiah
    paid: boolean;
    note: string;
    occ: number;           // how many identical rows came before it (keeps true twins apart)
    sheetService: string;  // the service as the sheet wrote it
}
export interface Skipped { sheetRow: number; why: string }
export interface MonthCheck { key: string; label: string; sheet: number; imported: number; rows: number[] }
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
const CALL = 'Panggilan Suara & Video', CHAT = 'Konsultasi via Chat', MEET = 'Sesi Tatap Muka';
const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const SERVICE_MAP: Record<string, { id: string; name: string }> = {
    'call - 30 mins': { id: 'call', name: `${CALL} · 30 Menit` },
    'off hour call 30min': { id: 'call', name: `${CALL} · 30 Menit · Off hours` },
    'call - 1 hour': { id: 'call', name: `${CALL} · 60 Menit` },
    'extra call - 15 minutes': { id: 'call', name: `${CALL} · Tambahan 15 Menit` },
    'bundle call 30min purchase': { id: 'call', name: `${CALL} · Bundle 30 Menit · Purchase` },
    'bundle call 30min usage': { id: 'call', name: `${CALL} · 30 Menit · From bundle` },
    'chat - 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan` },
    'promo chat 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan · Promo` },
    'promo disc 15rb chat 1 question': { id: 'chat', name: `${CHAT} · 1 Pertanyaan · Promo` },
    'chat - 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan` },
    'promo chat 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan · Promo` },
    'promo disc 15rb chat 3 question': { id: 'chat', name: `${CHAT} · 3 Pertanyaan · Promo` },
    'meetup - 1st hour': { id: 'meetup', name: `${MEET} · Jam Pertama` },
    'meetup - next hour': { id: 'meetup', name: `${MEET} · Jam Berikutnya` },
    '2026 meetup next hour': { id: 'meetup', name: `${MEET} · Jam Berikutnya` },
    'extra meetup - 30 mins': { id: 'meetup', name: `${MEET} · Tambahan 30 Menit` },
    '2026 extra meetup - 30 mins': { id: 'meetup', name: `${MEET} · Tambahan 30 Menit` },
    'extra meetup - 45 mins': { id: 'meetup', name: `${MEET} · Tambahan 45 Menit` },
    '2026 extra meetup - 45 mins': { id: 'meetup', name: `${MEET} · Tambahan 45 Menit` },
    'new year reading': { id: 'special', name: 'Edisi Spesial · New Year Reading' },
    'operation happy birthday': { id: 'payl', name: 'Pay as you like · Operation Happy Birthday' },
};
/** how one sheet row's service comes in; `known` is false for a name the list above lacks */
export function mapService(sheetService: string, note: string): { id: string; name: string; known: boolean } {
    const k = key(sheetService);
    if (SERVICE_MAP[k]) return { ...SERVICE_MAP[k], known: true };
    const what = (s: string) => s.replace(/\s*·\s*/g, ', ').trim().slice(0, 120);
    if (k === 'others' || k === 'other') {
        // an event (a market, an office, a party; its deposit and the rest paid after) → Event
        const n = note.trim();
        if (/\bevent\b|\bDP\b|pelunasan/i.test(n)) {
            // 'Event Grand Dafam' → 'Event · Grand Dafam' (the word isn't said twice)
            const which = what(n.replace(/\bevent\b/i, ' ').replace(/\s+/g, ' '));
            return { id: 'event', name: which ? `Event · ${which}` : 'Event', known: true };
        }
        if (/^tips?$/i.test(n)) return { id: 'tip', name: 'Tip', known: true };
        if (/zodiac/i.test(n)) return { id: 'zodiac', name: 'Monthly zodiac reading', known: true };
        if (/chat\s*2\s*pertanyaan/i.test(n)) return { id: 'chat', name: `${CHAT} · 2 Pertanyaan`, known: true };
        if (/chat\s*bule/i.test(n)) return { id: 'chat', name: `${CHAT} · International`, known: true };
        if (/^(additional|extra+)\b.*\b30\s*min/i.test(n)) return { id: 'meetup', name: `${MEET} · Tambahan 30 Menit`, known: true };
        if (/^int(ernational)?\.?\s*call\s*30\s*min/i.test(n)) return { id: 'call', name: `${CALL} · 30 Menit · International`, known: true };
        return { id: 'other', name: what(n) ? `Other · ${what(n)}` : 'Other', known: true };
    }
    if (k === 'event' || k === 'events') return { id: 'event', name: what(note) ? `Event · ${what(note)}` : 'Event', known: true };
    return { id: 'other', name: `Other · ${what(sheetService)}`, known: false };
}
export const IMPORT_GROUP: Record<string, string> = { call: 'Call', chat: 'Chat', meetup: 'Meetup', special: 'Special Edition', payl: 'Pay as you like', event: 'Event', tip: 'Tip', zodiac: 'Monthly zodiac reading', other: 'Other' };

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

export function checkTracker(text: string): TrackerError | TrackerCheck {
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
        if (!s.known) { const k = svc.trim(); unknown.set(k, [...(unknown.get(k) || []), sheetRow]); }
        if (!name) noName.push(sheetRow);
        const paid = key(cell(r, payCol)) === 'paid';
        if (!paid) notPaid.push(sheetRow);
        if (price.empty) emptyPrice.push(sheetRow);
        if (key(svc) === 'bundle call 30min usage' && price.amount === 0) bundleZero++;
        const phone = normPhone(cell(r, phoneCol));
        const id = [date, name || 'No name', phone, s.id, s.name, price.amount, note].join('|');
        const occ = seen.get(id) || 0;
        seen.set(id, occ + 1);
        // a date in another month than the sheet's month column: listed under that month
        if (labelMonth && labelMonth !== date.slice(0, 7)) {
            sheetMonth.get(labelMonth)!.rows.push(sheetRow);
            const there = sheetMonth.get(date.slice(0, 7)) || { sum: 0, rows: [] };
            there.rows.push(sheetRow);
            sheetMonth.set(date.slice(0, 7), there);
        }
        rows.push({ sheetRow, date, name: name || 'No name', phone, serviceId: s.id, serviceName: s.name, amount: price.amount, paid, note, occ, sheetService: svc });
    });

    const importedByMonth = new Map<string, number>();
    rows.forEach((r) => importedByMonth.set(r.date.slice(0, 7), (importedByMonth.get(r.date.slice(0, 7)) || 0) + r.amount));
    const keys = [...new Set([...sheetMonth.keys(), ...importedByMonth.keys()])].sort();
    const months = keys.map((k) => ({ key: k, label: monthLabel(k), sheet: sheetMonth.get(k)?.sum || 0, imported: importedByMonth.get(k) || 0, rows: sheetMonth.get(k)?.rows || [] }));

    const svcMap = new Map<string, { count: number; amount: number }>();
    rows.forEach((r) => { const v = svcMap.get(r.serviceId) || { count: 0, amount: 0 }; v.count++; v.amount += r.amount; svcMap.set(r.serviceId, v); });
    const byService = [...svcMap].map(([id, v]) => ({ id, label: IMPORT_GROUP[id] || id, ...v })).sort((a, b) => b.count - a.count);

    // about how many people: one per phone number, and one per name for those without one
    const people = new Set(rows.map((r) => (r.phone ? `p:${r.phone}` : `n:${key(r.name)}`)));

    return {
        rows, skipped, emptyRows,
        total: rows.reduce((s, r) => s + r.amount, 0),
        customers: people.size,
        byService, months, noName, notPaid, emptyPrice, bundleZero,
        unknown: [...unknown].map(([name, rs]) => ({ name, rows: rs })),
    };
}

/** row numbers said short: '12, 40, 41 and 9 more' */
export const rowList = (rows: number[], max = 8) =>
    rows.length <= max ? rows.join(', ') : `${rows.slice(0, max).join(', ')} and ${rows.length - max} more`;
