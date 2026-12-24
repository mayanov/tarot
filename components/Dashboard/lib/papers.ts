// Quotes & invoices: the papers made in the admin (Money > Quotes & invoices).
// The page is the quotation template Sasa approved (A4, paper and watercolour, logo,
// contacts, notes, signature) as a picture (public/papers/a4.jpg, made from the template
// with its title, number label and bank details taken off), with everything else drawn on
// top here at the template's own places, then bound into a one-page PDF in the browser.
// The bank details are fixed (server/paperStore.js) and can’t be changed on the page.

import { makePdf } from './newYearReading';
import type { Booking } from '../../../services/booking';
import { amountForBooking, nameOf, serviceLabel, serviceTitle } from './format';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';

export type PaperType = 'quotation' | 'invoice' | 'receipt';
export type PaperService = 'event' | 'call' | 'meetup' | 'chat' | 'newyear' | '3card' | '5card' | 'payl';
export type PaperCurrency = 'IDR' | 'USD';
export interface PaperItem { service: string; qty: string; price: number }
export interface Paper {
    id?: string;
    no?: string;
    type: PaperType;
    service: PaperService;
    currency: PaperCurrency;
    issued: string; // 'YYYY-MM-DD'
    client: { name: string; contact: string; event: string };
    sessionDay: string; // 'YYYY-MM-DD' or ''
    sessionTime: string; // '18:00 - 20:00'
    items: PaperItem[];
    paid: number; // an invoice: already paid (DP); a receipt: the amount received (0: what's left of the total)
    payBy: string; // an invoice: pay by this day
    paidBefore?: number; // a receipt: paid earlier (the invoice's DP)
    paidOn?: string; // a receipt: the day it was paid
    method?: string; // a receipt: how (Transfer BCA, QRIS…)
    bookingId?: string;
    fromId?: string; // made from this paper (an invoice from a quotation, a receipt from an invoice)
    createdAt?: string;
    updatedAt?: string;
}
export interface Bank { name: string; account: string; holder: string }

// the same letters as the booking codes
export const SERVICES: { id: PaperService; label: string; letter: string }[] = [
    { id: 'event', label: 'Event', letter: 'E' },
    { id: 'call', label: 'Call', letter: 'C' },
    { id: 'meetup', label: 'Meetup', letter: 'M' },
    { id: 'chat', label: 'Chat', letter: 'H' },
    { id: 'newyear', label: 'New Year Reading', letter: 'N' },
    { id: '3card', label: '3-Card Spread', letter: 'T' },
    { id: '5card', label: '5-Card Deep', letter: 'F' },
    { id: 'payl', label: 'Pay as you like', letter: 'P' },
];
const TAKEN_BEFORE = ['quotation:E-311226-1', 'quotation:E-010127-1'];

export const todayJkt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

export const qtyNumber = (q: string) => {
    const m = /[\d]+(?:[.,]\d+)?/.exec(q || '');
    return m ? Number(m[0].replace(',', '.')) : 1;
};
export const lineTotal = (it: PaperItem) => qtyNumber(it.qty) * (it.price || 0);
export const totalOf = (p: Paper) => p.items.reduce((t, it) => t + lineTotal(it), 0);
/** a receipt: the amount received (if not typed, what's left of the total) */
export const receivedOf = (p: Paper) => (p.type === 'receipt' ? p.paid || Math.max(0, totalOf(p) - (p.paidBefore || 0)) : 0);
export const owedOf = (p: Paper) => Math.max(0, totalOf(p) - (p.type === 'invoice' ? p.paid || 0 : p.type === 'receipt' ? (p.paidBefore || 0) + receivedOf(p) : 0));

/** the receipts made for an invoice */
export const receiptsOf = (inv: Paper, all: Paper[]) => all.filter((x) => x.type === 'receipt' && !!inv.id && x.fromId === inv.id);
/** an invoice: what's been paid so far (its DP and every receipt made for it) */
export const coveredOf = (inv: Paper, all: Paper[]) => (inv.paid || 0) + receiptsOf(inv, all).reduce((t, r) => t + receivedOf(r), 0);
/** a receipt: what it's for */
export const receiptKind = (p: Paper) => (owedOf(p) > 0 ? (p.paidBefore ? 'Part payment' : 'Down payment') : p.paidBefore ? 'Final payment' : 'Paid in full');

export const TYPE_WORD: Record<PaperType, string> = { quotation: 'Quotation', invoice: 'Invoice', receipt: 'Receipt' };
export const TYPE_COLOR: Record<PaperType, string> = { quotation: '#D9A15B', invoice: '#6B3FA0', receipt: '#3E9E6B' };

export const money = (v: number, c: PaperCurrency) => (c === 'IDR'
    ? `Rp ${new Intl.NumberFormat('id-ID').format(Math.round(v))}`
    : `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v)}`);

/** "1 Jan 2027" */
export const longDay = (iso: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short' })} ${y}`;
};
export const sessionText = (p: Paper) => [longDay(p.sessionDay), p.sessionTime.trim()].filter(Boolean).join(', ');

const prefixOf = (p: Paper) => {
    const day = p.sessionDay || p.issued || todayJkt();
    const [y, m, d] = day.split('-');
    return `${SERVICES.find((s) => s.id === p.service)?.letter || 'E'}-${d}${m}${y.slice(2)}`;
};
/** the number it will get when saved (the server gives the final one, by the same rule) */
export const numberFor = (p: Paper, all: Paper[]) => {
    const prefix = prefixOf(p);
    const old = p.id ? all.find((x) => x.id === p.id) : undefined;
    if (old?.no && old.type === p.type && old.no.startsWith(`${prefix}-`)) return old.no;
    if (!old && p.type !== 'quotation' && p.fromId) {
        const q = all.find((x) => x.id === p.fromId);
        if (q?.no?.startsWith(`${prefix}-`) && !all.some((x) => x.type === p.type && x.no === q.no)) return q.no;
    }
    const taken = new Set([...TAKEN_BEFORE, ...all.filter((x) => x.id !== p.id).map((x) => `${x.type}:${x.no}`)]);
    let n = 1;
    while (taken.has(`${p.type}:${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
};

export const blankPaper = (type: PaperType = 'quotation'): Paper => ({
    type, service: 'event', currency: 'IDR', issued: todayJkt(),
    client: { name: '', contact: '', event: '' }, sessionDay: '', sessionTime: '',
    items: [{ service: '', qty: '1', price: 0 }], paid: 0, payBy: '',
    ...(type === 'receipt' ? { paidBefore: 0, paidOn: todayJkt(), method: '' } : {}),
});

// ---- the server ------------------------------------------------------------------------

const call = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`${API_BASE}/api/admin/papers${path}`, {
        ...init, credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('authToken') || ''}` },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'That didn’t work. Try again.');
    return body as T;
};
export const loadPapers = () => call<{ papers: Paper[]; bank: Bank | null }>('');
// one copy for the whole admin (the list, and the papers on a booking's details), kept a
// minute so opening popups doesn't read the database each time; a save or a remove forgets it
let shared: { at: number; job: Promise<{ papers: Paper[]; bank: Bank | null }> } | null = null;
export const loadPapersShared = (maxAgeMs = 60_000) => {
    if (!shared || Date.now() - shared.at > maxAgeMs) {
        const job = loadPapers();
        shared = { at: Date.now(), job };
        job.catch(() => { if (shared?.job === job) shared = null; });
    }
    return shared.job;
};
export const forgetPapers = () => { shared = null; };
export const savePaper = (p: Paper) => call<{ paper: Paper }>('', { method: 'POST', body: JSON.stringify(p) }).then((r) => { forgetPapers(); return r.paper; });
export const removePaper = (id: string) => call<{ ok: true }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((r) => { forgetPapers(); return r; });

// ---- papers from a booking, and the next paper from one ------------------------------

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** a booking, as a paper: who, when, the service and its price, what's been paid */
export function fromBooking(b: Booking, type: PaperType): Paper {
    const a = amountForBooking(b);
    const day = b.eventDate || b.date || '';
    let time = '';
    if (b.time) {
        const [h, m] = b.time.split(':').map(Number);
        time = `${b.time} - ${hhmm(h * 60 + m + (b.durationMin > 0 ? b.durationMin : 30))}`;
    }
    const service = (SERVICES.some((s) => s.id === b.serviceId) ? b.serviceId : 'event') as PaperService;
    const total = a?.amount || 0;
    const paid = b.paymentStatus === 'paid' ? total : b.deposit?.amount || 0;
    return {
        ...blankPaper(type), service, currency: a?.currency === 'USD' ? 'USD' : 'IDR',
        client: { name: nameOf(b, ''), contact: (b.contact || '').replace(/^WA:\s*/i, ''), event: b.serviceId === 'event' ? (b.serviceName || '').replace(/^Event\s*(·\s*)?/i, '') || 'Event' : serviceTitle(b) },
        sessionDay: day, sessionTime: time,
        items: [{ service: serviceLabel(b), qty: '1', price: total }],
        paid: type === 'invoice' ? paid : 0, bookingId: b.id,
        // a receipt made straight from the booking (no invoice): for what was actually paid
        ...(type === 'receipt' ? {
            paid, paidBefore: 0,
            paidOn: ((b.paymentStatus === 'paid' ? b.paidAt : b.deposit?.paidAt) || '') ? new Date((b.paymentStatus === 'paid' ? b.paidAt : b.deposit?.paidAt)!).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) : todayJkt(),
            method: '',
        } : {}),
    };
}

/** a quotation's invoice, or an invoice's receipt (for the next payment): the same client, session and services */
export function nextFrom(x: Paper, all: Paper[]): Paper {
    const { id: _i, no: _n, createdAt: _c, updatedAt: _u, ...rest } = x;
    const base = { ...rest, issued: todayJkt(), fromId: x.id, payBy: '' };
    if (x.type === 'quotation') return { ...base, type: 'invoice', paid: 0 };
    const before = coveredOf(x, all);
    return { ...base, type: 'receipt', paidBefore: before, paid: Math.max(0, totalOf(x) - before) || totalOf(x), paidOn: todayJkt(), method: '' };
}
/** the papers that belong to a booking: made from it, and the ones made from those */
export function papersOfBooking(bookingId: string, all: Paper[]): Paper[] {
    const ids = new Set(all.filter((x) => x.bookingId === bookingId).map((x) => x.id));
    for (let grew = true; grew;) {
        grew = false;
        for (const x of all) if (x.fromId && ids.has(x.fromId) && !ids.has(x.id)) { ids.add(x.id); grew = true; }
    }
    return all.filter((x) => ids.has(x.id));
}
/** where a paper stands, for the Paid / DP paid / Not paid pill (a quotation: none) */
export function paperState(x: Paper, all: Paper[]): 'none' | 'paid' | 'dp' | 'unpaid' {
    if (x.type === 'quotation') return 'none';
    if (x.type === 'invoice') {
        const got = coveredOf(x, all), total = totalOf(x);
        return total > 0 && got >= total ? 'paid' : got > 0 ? 'dp' : 'unpaid';
    }
    return owedOf(x) === 0 ? 'paid' : 'dp';
}

// ---- drawing ---------------------------------------------------------------------------

const PT_W = 595.276, PT_H = 841.89, K = 200 / 72; // A4 in points, drawn at 200 dpi
const NOTE_INK = 'rgba(34, 29, 60, 0.66)', NOTE1_BASE = 759.7;
const INK = '#221D3C', TITLE = '#39234E', LABEL = '#85788F', SOFT = '#646074';
const ALEGREYA = 'PP Alegreya', SWITZER = 'PP Switzer';

let ready: Promise<HTMLImageElement> | null = null;
let notesClean: HTMLImageElement | null = null;
// where notes-clean.jpg goes (pt), and the gentle notes a quotation or an invoice has: the first
// three are about paying (the DP, the rest, no refunds), the last is the reading itself
const NOTES_AT: Box = [47.88, 747.72, 267.12, 74.16];
const NOTE_GAP = 15; // the template's own spacing
const NOTES: string[][] = [
    ['Your date is reserved once the 50% down payment is received.'],
    ['Full payment is due before the event.'],
    ['All payments are non-refundable.'],
    ['Readings are private, for ages 18+, and offer guidance, not certainty.'],
];
function load() {
    if (!ready) {
        ready = (async () => {
            const faces = [
                new FontFace(ALEGREYA, 'url(/fonts/alegreya-latin.woff2)', { weight: '400 900' }),
                new FontFace(ALEGREYA, 'url(/fonts/alegreya-italic-latin.woff2)', { weight: '400 900', style: 'italic' }),
                new FontFace(SWITZER, 'url(/fonts/switzer-400.woff2)', { weight: '400' }),
                new FontFace(SWITZER, 'url(/fonts/switzer-600.woff2)', { weight: '600' }),
            ];
            await Promise.all(faces.map(async (f) => { await f.load(); document.fonts.add(f); }));
            const pic = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
                const i = new Image();
                i.onload = () => ok(i);
                i.onerror = () => fail(new Error('Couldn’t load the paper picture.'));
                i.src = src;
            });
            // notes-clean.jpg: the gentle notes' list as clean paper (made from the template with its text and bullets taken off)
            const [page, clean] = await Promise.all([pic('/papers/a4.jpg'), pic('/papers/notes-clean.jpg')]);
            notesClean = clean;
            return page;
        })();
        ready.catch(() => { ready = null; });
    }
    return ready;
}

// the template's fields, as placed in its PDF (points, from the bottom left)
type Box = [number, number, number, number];
const BOX: Record<string, Box> = {
    no: [51, 618, 289, 638], date: [312, 618, 544, 638],
    name: [51, 505, 289, 524], contact: [312, 505, 544, 524],
    event: [51, 459, 289, 479], session: [312, 459, 544, 479],
    total: [391, 164, 544, 193],
};
const ROW_Y: [number, number][] = [[347, 366], [313, 332], [279, 298]];
const COLS = { service: [51, 329], qty: [340, 380], price: [391, 462], amount: [473, 544] };

type Align = 'left' | 'center' | 'right';
function fit(ctx: CanvasRenderingContext2D, text: string, font: (s: number) => string, size: number, width: number) {
    let s = size;
    ctx.font = font(s);
    while (s > 6 && ctx.measureText(text).width > width) { s -= 0.5; ctx.font = font(s); }
    return s;
}
function field(ctx: CanvasRenderingContext2D, text: string, x1: number, x2: number, y1: number, y2: number, align: Align = 'left', size = 10, bold = false) {
    if (!text) return;
    const font = (s: number) => `${bold ? 600 : 400} ${s}px "${SWITZER}"`;
    const s = fit(ctx, text, font, size, x2 - x1 - 4);
    const base = PT_H - (y1 + (y2 - y1 - s) / 2 + s * 0.22);
    ctx.fillStyle = INK;
    ctx.textAlign = align;
    ctx.fillText(text, align === 'center' ? (x1 + x2) / 2 : align === 'right' ? x2 - 2 : x1 + 2, base);
    ctx.textAlign = 'left';
}
/** small capitals spaced out like the template's labels, the same width "QUOTATION NO." has */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, base: number, color = LABEL) {
    ctx.font = `600 7px "${SWITZER}"`;
    const track = Math.max(0, (56.9 - ctx.measureText('QUOTATION NO.').width) / 12);
    ctx.fillStyle = color;
    let at = x;
    for (const ch of text) { ctx.fillText(ch, at, base); at += ctx.measureText(ch).width + track; }
}

/** the page, drawn (1654 x 2339 px) */
export async function drawPaper(p: Paper, no: string, bank: Bank | null, all: Paper[] = []): Promise<HTMLCanvasElement> {
    const bg = await load();
    const c = document.createElement('canvas');
    c.width = Math.round(PT_W * K); c.height = Math.round(PT_H * K);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bg, 0, 0, c.width, c.height);
    ctx.scale(K, K);
    ctx.textBaseline = 'alphabetic';

    // title, as big as the template's "Quotation" (164.5 pt wide, its top at 128.9 pt)
    ctx.font = `italic 400 50px "${ALEGREYA}"`;
    const size = 50 * 164.5 / ctx.measureText('Quotation').width;
    ctx.font = `italic 400 ${size}px "${ALEGREYA}"`;
    const top = ctx.measureText('Quotation').actualBoundingBoxAscent;
    ctx.fillStyle = TITLE;
    ctx.fillText(TYPE_WORD[p.type], 50.4, 128.9 + top);
    // a receipt says what it's for beside it, smaller: Receipt · Down payment / Final payment
    const kind = p.type === 'receipt' && receiptKind(p) !== 'Paid in full' ? receiptKind(p) : '';
    if (kind) {
        const x0 = 50.4 + ctx.measureText(TYPE_WORD[p.type]).width;
        ctx.font = `italic 400 ${size * 0.48}px "${ALEGREYA}"`;
        ctx.fillText(`  \u00b7  ${kind}`, x0, 128.9 + top);
    }
    label(ctx, `${TYPE_WORD[p.type].toUpperCase()} NO.`, 51.1, 200.3);

    const f = (k: string, text: string) => { const b = BOX[k]; field(ctx, text, b[0], b[2], b[1], b[3]); };
    f('no', no);
    f('date', longDay(p.issued));
    f('name', p.client.name);
    f('contact', p.client.contact);
    f('event', p.client.event);
    f('session', sessionText(p));

    p.items.slice(0, 3).forEach((it, i) => {
        if (!it.service && !it.price) return;
        const [y1, y2] = ROW_Y[i];
        field(ctx, it.service, COLS.service[0], COLS.service[1], y1, y2);
        field(ctx, it.qty, COLS.qty[0], COLS.qty[1], y1, y2, 'center');
        field(ctx, money(it.price || 0, p.currency), COLS.price[0], COLS.price[1], y1, y2, 'right');
        field(ctx, money(lineTotal(it), p.currency), COLS.amount[0], COLS.amount[1], y1, y2, 'right');
    });
    const t = BOX.total;
    field(ctx, money(p.type === 'receipt' ? receivedOf(p) : totalOf(p), p.currency), t[0], t[2], t[1], t[3], 'right', 18, true);

    if (p.type === 'receipt') { drawReceipt(ctx, bg, p, all); return c; }

    // pay to: the bank (fixed, from the server)
    if (bank?.account) {
        ctx.fillStyle = INK;
        ctx.font = `400 16.5px "${ALEGREYA}"`;
        ctx.fillText(`${bank.name} ${bank.account}`.trim(), 51.5, 667.1);
        ctx.fillStyle = SOFT;
        ctx.font = `400 9px "${SWITZER}"`;
        ctx.fillText(bank.holder, 51.5, 681.5);
    }

    // an invoice: what's been paid, what's left, and by when
    if (p.type === 'invoice') {
        const paid = p.paid || 0;
        ctx.textAlign = 'right';
        if (paid > 0) {
            ctx.fillStyle = SOFT;
            ctx.font = `400 9px "${SWITZER}"`;
            ctx.fillText(`Already paid   ${money(paid, p.currency)}`, 542, 693);
            ctx.fillStyle = INK;
            ctx.font = `600 10.5px "${SWITZER}"`;
            ctx.fillText(`Still to pay   ${money(owedOf(p), p.currency)}`, 542, 707);
        }
        ctx.textAlign = 'left';
    }
    if (p.type === 'invoice' && p.payBy) {
        ctx.textAlign = 'left';
        ctx.fillStyle = SOFT;
        ctx.font = `400 9px "${SWITZER}"`;
        ctx.fillText(`Please pay by ${longDay(p.payBy)}`, 51.5, bank?.account ? 695 : 667);
    }
    // the terms, in "A few gentle notes": the first note says how the DP and the rest work
    if (notesClean) {
        const [x, y, w, h] = NOTES_AT;
        ctx.drawImage(notesClean, x, y, w, h);
        ctx.textAlign = 'left';
        ctx.fillStyle = NOTE_INK;
        ctx.font = `400 7.8px "${SWITZER}"`;
        // a wrapped line goes 10 pt under its first
        let base = NOTE1_BASE;
        for (const lines of NOTES) {
            // the template's own bullet, copied from beside its first note
            ctx.drawImage(bg, 50.3 * K, 753.8 * K, 7 * K, 7 * K, 50.3, base - 5.92, 7, 7);
            lines.forEach((t, i) => ctx.fillText(t, 63.8, base + i * 10));
            base += NOTE_GAP + (lines.length - 1) * 10;
        }
    }
    return c;
}

/** a receipt's payment part: "Received with thanks", when and how, what the order came to, and a soft PAID */
function drawReceipt(ctx: CanvasRenderingContext2D, bg: HTMLImageElement, p: Paper, all: Paper[]) {
    // the template's "PAY TO" label, covered with a clean bit of paper from the same row
    const [sx, sy, w, h] = [150, 630, 60, 20];
    ctx.drawImage(bg, sx * K, sy * K, w * K, h * K, 46, sy, w, h);
    label(ctx, 'RECEIVED', 51.1, 642.6);
    ctx.fillStyle = INK;
    ctx.font = `400 16.5px "${ALEGREYA}"`;
    ctx.fillText('Received with thanks', 51.5, 667.1);
    ctx.fillStyle = SOFT;
    ctx.font = `400 9px "${SWITZER}"`;
    ctx.fillText([receiptKind(p), p.paidOn ? `paid on ${longDay(p.paidOn)}` : '', (p.method || '').trim()].filter(Boolean).join(' \u00b7 '), 51.5, 681.5);
    const left = owedOf(p);
    // a DP (or part) receipt: the rest is still to come before the event
    // the receipts this one follows (the same invoice's, made before it)
    const earlier = all
        .filter((x) => x.type === 'receipt' && x.id !== p.id && p.fromId && x.fromId === p.fromId && x.no
            && (!p.createdAt || (x.createdAt || '') < p.createdAt))
        .sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || ''))
        .map((x) => x.no);
    const ref = earlier.length ? ` (receipt${earlier.length > 1 ? 's' : ''} ${earlier.join(', ')})` : '';

    ctx.textAlign = 'right';
    ctx.fillStyle = SOFT;
    ctx.font = `400 9px "${SWITZER}"`;
    ctx.fillText(`Order total   ${money(totalOf(p), p.currency)}`, 542, 693);
    if (p.paidBefore) ctx.fillText(`Paid before   ${money(p.paidBefore, p.currency)}${ref}`, 542, 705);
    if (left > 0) {
        ctx.fillStyle = INK;
        ctx.font = `600 10.5px "${SWITZER}"`;
        ctx.fillText(`Still to pay   ${money(left, p.currency)}`, 542, p.paidBefore ? 718 : 707);
    }
    ctx.textAlign = 'left';

    // the stamp, between the words and the total: DP while something is still owed, PAID once it's all paid
    const stamp = left > 0 ? 'DP' : 'PAID';
    ctx.save();
    ctx.translate(318, 668);
    ctx.rotate(-0.14);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#6B3FA0';
    ctx.strokeStyle = '#6B3FA0';
    ctx.font = `italic 400 28px "${ALEGREYA}"`;
    const wd = ctx.measureText(stamp).width;
    ctx.fillText(stamp, -wd / 2, 9);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-wd / 2 - 10, -17, wd + 20, 34, 6);
    ctx.stroke();
    ctx.restore();
}

/** the PDF (one A4 page) */
export async function paperPdf(p: Paper, no: string, bank: Bank | null, all: Paper[] = []) {
    return makePdf([await drawPaper(p, no, bank, all)], { w: PT_W, h: PT_H });
}
export const fileName = (p: Paper, no: string) =>
    `${TYPE_WORD[p.type]} ${no}${p.client.name ? ` ${p.client.name.replace(/[\\/:*?"<>|]/g, '')}` : ''}.pdf`;
