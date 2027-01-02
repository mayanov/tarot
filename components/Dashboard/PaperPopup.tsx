import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import Dialog from './ui/Dialog';
import Button, { SOFT_BTN } from './ui/Button';
import Segmented from './ui/Segmented';
import { SearchInput } from './ui/Field';
import { getAllBookings, type Booking } from '../../services/booking';
import { matchesSearch, nameOf, serviceLabel, fmtDate } from './lib/format';
import {
    type Paper, type Bank, type PaperType, type PaperService, type InvoiceAsk, SERVICES, TYPE_WORD, numberFor, totalOf, owedOf,
    receiptKind, dueOf, askOf, familyOf, money, todayJkt, savePaper, paperPdf, fileName, drawPaper,
    paperForBooking, blankPaper,
} from './lib/papers';
import Dropdown, { FIELD_BOX } from './ui/Dropdown';
import DateField from './ui/DateField';

// Making a quotation, invoice or receipt (the board 'Quotes, invoices and receipts, cleaner'):
// one popup over the list or the booking, the same places every time. Booking at the top: the
// field picks which one it's for and fills in the rest (the board 'Choose the booking inside
// the form'), with its date and contact under it (Edit opens them), or No booking to type the
// details. Then only the part that paper needs (a quotation its services, an invoice what it
// asks for, a receipt what came in), then the totals, then Download PDF; the real page on the
// right. Once it's downloaded it has its number, so its booking stays.

const INPUT = FIELD_BOX;
const LABEL = 'flex flex-col gap-1.5 text-[12.5px] max-sm:text-[12px] font-medium text-text-subtle';
const H2 = 'font-serif text-[19px] max-sm:text-[17px] font-bold text-lilac';
const digits = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;
const plain = (n: number) => (n ? new Intl.NumberFormat('id-ID').format(n) : '');
const amountIn = (v: string, c: Paper['currency']) => (c === 'IDR' ? digits(v) : Number(v.replace(/[^\d.]/g, '')) || 0);
const shownAmount = (n: number, c: Paper['currency']) => (c === 'IDR' ? plain(n) : n ? String(n) : '');
const METHODS = ['Transfer BCA', 'QRIS', 'Cash'];

const Rows: React.FC<{ rows: [React.ReactNode, React.ReactNode, boolean?][] }> = ({ rows }) => (
    <section className="border-t border-adm-line">
        {rows.map(([a, b, strong], i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2.5 border-b border-adm-line last:border-0 text-[14.5px] max-sm:text-[13px] tabular-nums">
                <span className="text-text-subtle">{a}</span>
                <span className={strong ? 'font-bold text-text-light' : 'font-semibold text-text-light'}>{b}</span>
            </div>
        ))}
    </section>
);

export const PaperPopup: React.FC<{
    /** the paper to show (a new one filled in, or a saved one); null: a new one, its booking not chosen yet */
    start: Paper | null;
    /** start is one that was being typed before: ask before another booking replaces it */
    resumed?: boolean;
    type: PaperType;
    papers: Paper[];
    bank: Bank | null;
    onClose: () => void;
    onSaved: (p: Paper) => void;
    /** a new one being typed: kept in this browser as it changes */
    onDraft?: (p: Paper) => void;
}> = ({ start, resumed, type, papers, bank, onClose, onSaved, onDraft }) => {
    const [p, setP] = useState<Paper>(() => start || blankPaper(type));
    // a new one without a booking: its details are typed here
    const [manual, setManual] = useState(() => !!start && !start.id && !start.bookingId);
    const [editFor, setEditFor] = useState(false);
    // as it was last filled in: anything typed since is asked about before a booking replaces it
    const filled = useRef(resumed ? '' : JSON.stringify(p));
    const [ask, setAsk] = useState<Booking | 'none' | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const previewRef = useRef<HTMLDivElement>(null);

    const no = useMemo(() => numberFor(p, papers), [p, papers]);
    const set = (patch: Partial<Paper>) => setP((x) => ({ ...x, ...patch }));
    const setClient = (k: keyof Paper['client'], v: string) => setP((x) => ({ ...x, client: { ...x.client, [k]: v } }));
    const setItem = (i: number, patch: Partial<Paper['items'][number]>) => setP((x) => ({ ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) }));
    useEffect(() => { if (!p.id) onDraft?.(p); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps

    /** fill the form in from a booking, or empty it for one without */
    const fill = (b: Booking | 'none') => {
        const next = b === 'none' ? blankPaper(type) : paperForBooking(b, type, papers);
        filled.current = JSON.stringify(next);
        setP(next); setManual(b === 'none'); setEditFor(false); setAsk(null); setError('');
    };
    const pick = (b: Booking | 'none') => {
        // (no booking, and none chosen yet: what's typed stays)
        if (b === 'none' && !p.bookingId) { setManual(true); setAsk(null); return; }
        if (b !== 'none' && b.id === p.bookingId) { setAsk(null); return; }
        if (JSON.stringify(p) !== filled.current) setAsk(b); else fill(b);
    };

    // the page, redrawn a moment after typing stops (nothing on it yet: a line saying so)
    const started = !!(p.bookingId || p.client.name.trim() || p.items.some((it) => it.service.trim() || it.price));
    useEffect(() => {
        if (!started) { previewRef.current?.replaceChildren(); return; }
        let off = false;
        const id = window.setTimeout(() => {
            drawPaper(p, no, bank, papers).then((c) => {
                if (off || !previewRef.current) return;
                c.className = 'w-full h-auto block';
                previewRef.current.replaceChildren(c);
            }).catch(() => { /* tries again on the next change */ });
        }, 250);
        return () => { off = true; window.clearTimeout(id); };
    }, [p, no, bank, papers, started]);

    const word = TYPE_WORD[p.type];
    const title = p.id ? `${word} ${p.no}` : `New ${word.toLowerCase()}`;

    const total = totalOf(p);
    const canSave = !!p.client.name.trim() && p.items.some((it) => it.service.trim() && it.price > 0) && !busy;
    const download = async () => {
        setBusy(true); setError('');
        try {
            const saved = await savePaper(p);
            const url = URL.createObjectURL(await paperPdf(saved, saved.no!, bank, [saved, ...papers.filter((x) => x.id !== saved.id)]));
            const a = Object.assign(document.createElement('a'), { href: url, download: fileName(saved, saved.no!) });
            document.body.appendChild(a); a.click(); a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
            onSaved(saved);
        } catch (e) { setError(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.'); }
        setBusy(false);
    };

    // the services, as rows: a quotation's own part; on an invoice or a receipt they sit under Edit
    const services = (
        <div className="space-y-2.5">
            <div className="hidden sm:grid grid-cols-[1fr_56px_130px_20px] gap-2.5 text-[12.5px] max-sm:text-[12px] font-medium text-text-subtle"><span>Service</span><span>Qty</span><span>Price</span><span /></div>
            {p.items.map((it, i) => (
                <div key={i} className="grid grid-cols-[1fr_56px_130px_20px] gap-2.5 items-center max-sm:grid-cols-[1fr_56px_110px_20px]">
                    <input aria-label={`Service ${i + 1}`} className={INPUT} value={it.service} onChange={(e) => setItem(i, { service: e.target.value })} placeholder="e.g. Event Tarot Reading" />
                    <input aria-label={`Quantity ${i + 1}`} className={INPUT} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} placeholder="1" />
                    <input aria-label={`Price ${i + 1}`} inputMode="decimal" className={`${INPUT} tabular-nums`}
                        value={p.currency === 'IDR' ? plain(it.price) : it.price ? String(it.price) : ''}
                        onChange={(e) => setItem(i, { price: amountIn(e.target.value, p.currency) })} placeholder={p.currency === 'IDR' ? '700.000' : '50'} />
                    <button type="button" aria-label={`Remove row ${i + 1}`} disabled={p.items.length === 1}
                        onClick={() => set({ items: p.items.filter((_, k) => k !== i) })}
                        className="justify-self-end text-text-subtle hover:text-coral-deep disabled:invisible"><X size={16} /></button>
                </div>
            ))}
            <div className="flex items-center justify-between gap-3">
                {p.items.length < 3
                    ? <button type="button" onClick={() => set({ items: [...p.items, { service: '', qty: '1', price: 0 }] })} className="inline-flex items-center gap-1 text-[14px] max-sm:text-[13px] font-semibold text-lilac"><Plus size={15} />Add a row</button>
                    : <span className="text-[13px] max-sm:text-[12px] text-text-subtle">The page has room for 3 rows.</span>}
                <Segmented size="sm" value={p.currency} onChange={(v) => set({ currency: v })} options={[{ id: 'IDR', label: 'Rp' }, { id: 'USD', label: '$' }]} />
            </div>
        </div>
    );

    const details = (
        <div className="grid sm:grid-cols-2 gap-3.5">
            <label className={LABEL}>Name<input className={INPUT} value={p.client.name} onChange={(e) => setClient('name', e.target.value)} placeholder="Who it’s for" /></label>
            <label className={LABEL}>WhatsApp or email<input className={INPUT} value={p.client.contact} onChange={(e) => setClient('contact', e.target.value)} placeholder="+62 812…" /></label>
            <label className={`${LABEL} ${p.bookingId ? 'sm:col-span-2' : ''}`}>Event<input className={INPUT} value={p.client.event} onChange={(e) => setClient('event', e.target.value)} placeholder="e.g. New Year’s Eve at the hotel" /></label>
            {!p.bookingId && (
                <label className={LABEL}>Service
                    <Dropdown label="Service" value={p.service} onChange={(v) => set({ service: v as PaperService })} options={SERVICES.filter((x) => !['3card', '5card'].includes(x.id) || x.id === p.service).map((x) => ({ value: x.id, label: x.label }))} />
                </label>
            )}
            <label className={LABEL}>Session date<DateField className={INPUT} value={p.sessionDay} onChange={(e) => set({ sessionDay: e.target.value })} /></label>
            <label className={LABEL}>Session time<input className={INPUT} value={p.sessionTime} onChange={(e) => set({ sessionTime: e.target.value })} placeholder="18:00 - 20:00" /></label>
            {!manual && <label className={LABEL}>Date on the {word.toLowerCase()}<DateField className={INPUT} value={p.issued} onChange={(e) => set({ issued: e.target.value })} /></label>}
        </div>
    );

    // Booking: the field that picks it, then its date and contact (Edit opens the fields), or,
    // without a booking, the fields themselves. A saved paper only shows who it's for.
    const kind = SERVICES.find((s) => s.id === p.service)?.label || '';
    // (the event line of a booking that isn't an event already starts with its service)
    const who = [p.client.name, p.client.event.startsWith(kind) ? p.client.event : [kind, p.client.event].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    const forPart = (
        <section className="space-y-2.5">
            <h3 className={H2}>{p.id && !p.bookingId ? 'For' : 'Booking'}</h3>
            {p.id
                ? <div className="flex items-center min-h-[42px] px-3.5 rounded-[10px] bg-adm-hover-2 text-[15px] max-sm:text-[14px] font-semibold text-text-light">{who}</div>
                : <BookingField value={p.bookingId ? who : manual ? 'No booking' : ''} current={p.bookingId} onPick={pick} />}
            {ask && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] bg-adm-hover-2 px-3.5 py-2.5 text-[14px] max-sm:text-[13px] text-text-light">
                    <span>{ask === 'none' ? 'Clear what you typed?' : 'Replace what you typed with this booking?'}</span>
                    <span className="flex gap-2">
                        <button type="button" className={SOFT_BTN} onClick={() => setAsk(null)}>Keep mine</button>
                        <Button size="sm" onClick={() => fill(ask)}>{ask === 'none' ? 'Clear' : 'Replace'}</Button>
                    </span>
                </div>
            )}
            {manual ? details : (p.bookingId || p.id) && (editFor ? (
                <div className="space-y-4 rounded-xl border border-adm-line-2 p-4">
                    {details}
                    {p.type !== 'quotation' && <div className="pt-3.5 border-t border-adm-line">{services}</div>}
                    {p.client.name.trim() && <button type="button" onClick={() => setEditFor(false)} className="text-[14px] max-sm:text-[13px] font-semibold text-lilac">Done</button>}
                </div>
            ) : (
                <div className="flex items-start justify-between gap-4 px-0.5 text-[14px] max-sm:text-[13px] leading-snug text-text-subtle">
                    <div className="min-w-0 break-words">
                        {[[p.sessionDay && fmtDate(p.sessionDay), p.sessionTime.trim().replace(' - ', ' – ')].filter(Boolean).join(', ') || 'No session date', p.client.contact].filter(Boolean).join(' · ')}
                        {/* no time on it: say so, so it's added before the PDF goes out */}
                        {!p.sessionTime.trim() && <> · <button type="button" onClick={() => setEditFor(true)} className="font-semibold text-lilac hover:underline">No time yet, add it</button></>}
                    </div>
                    <button type="button" onClick={() => setEditFor(true)} className="shrink-0 font-semibold text-lilac">Edit</button>
                </div>
            ))}
        </section>
    );

    return (
        <Dialog onClose={onClose} size="page" label={title}
            title={<span className="flex items-baseline gap-3 flex-wrap">{title}{!p.id && started && <span className="text-[14px] max-sm:text-[13px] font-normal tracking-normal text-text-subtle tabular-nums">{no}</span>}</span>}>
            <div className="flex flex-col md:flex-row gap-7 px-5 sm:px-6 py-5">
                <div className="flex-1 min-w-0 flex flex-col gap-6">
                    {forPart}
                    {(p.type === 'quotation' || manual) && <section className="space-y-2.5"><h3 className={H2}>Services</h3>{services}</section>}
                    {p.type === 'invoice' && <InvoicePart p={p} set={set} />}
                    {p.type === 'receipt' && <ReceiptPart p={p} set={set} />}
                    {p.type === 'quotation' && <Rows rows={[['Total', money(total, p.currency), true]]} />}
                    {p.type === 'invoice' && <InvoiceTotals p={p} papers={papers} set={set} />}
                    {p.type === 'receipt' && <Rows rows={[
                        ['Order total', money(total, p.currency)],
                        ['Paid before', <input key="b" aria-label="Paid before" inputMode="decimal" className={`${FIELD_BOX} !w-36 text-right`} value={shownAmount(p.paidBefore || 0, p.currency)}
                            onChange={(e) => set({ paidBefore: amountIn(e.target.value, p.currency) })} placeholder="0" />],
                        [`Still to pay after this`, money(owedOf(p), p.currency), true],
                    ]} />}
                    <div className="mt-auto space-y-2">
                        {error && <p className="text-[13.5px] max-sm:text-[12.5px] text-coral-deep">{error}</p>}
                        <Button className="w-full !h-auto !py-3 !text-[15px]" onClick={download} disabled={!canSave}>{busy ? 'Making the PDF…' : 'Download PDF'}</Button>
                        {!canSave && !busy && <p className="text-[13px] max-sm:text-[12px] text-text-subtle text-center">{p.bookingId || p.id || manual ? 'Add a name and at least one service with a price.' : 'Choose a booking first, or No booking.'}</p>}
                    </div>
                </div>
                <div className="w-full md:w-[360px] flex-none">
                    <div className="relative md:sticky md:top-0 rounded overflow-hidden bg-[#F6F3EE] aspect-[595/842] shadow-[0_10px_30px_rgba(37,27,58,0.22)]">
                        <div ref={previewRef} role="img" aria-label={`Preview of the ${word.toLowerCase()}`} />
                        {!started && <p className="absolute inset-0 grid place-items-center text-center text-[14px] max-sm:text-[13px] leading-normal text-[#5E5670]"><span>The page appears here<br />as you fill it in</span></p>}
                    </div>
                </div>
            </div>
        </Dialog>
    );
};

/** an invoice's own part: what it asks for, then the amount and by when */
const InvoicePart: React.FC<{ p: Paper; set: (patch: Partial<Paper>) => void }> = ({ p, set }) => {
    const ask = askOf(p), due = dueOf(p), pct = p.dpPct ?? 50;
    const pick = (v: InvoiceAsk) => set({ ask: v, ...(v === 'dp' && p.dpPct === undefined ? { dpPct: 50 } : {}), ...(v === 'final' && !p.payBy ? { payBy: p.sessionDay } : {}) });
    return (
        <section className="space-y-3">
            <h3 className={H2}>This invoice asks for</h3>
            <Segmented value={ask} onChange={pick} options={[{ id: 'dp', label: 'Down payment' }, { id: 'final', label: 'Final payment' }, { id: 'full', label: 'Full amount' }]} />
            <div className={`grid gap-3.5 ${ask === 'dp' ? 'sm:grid-cols-[136px_1fr_1fr]' : 'sm:grid-cols-2'}`}>
                {ask === 'dp' && (
                    <label className={LABEL}>Down payment
                        <Dropdown label="Down payment" value={String(pct)} onChange={(x) => { const v = Number(x); set({ dpPct: v, due: v ? 0 : due }); }}
                            options={[{ value: '30', label: '30%' }, { value: '50', label: '50%' }, { value: '0', label: 'Other amount' }]} />
                    </label>
                )}
                {ask === 'dp' && pct === 0 ? (
                    <label className={LABEL}>Amount to pay now
                        <input inputMode="decimal" className={`${INPUT} tabular-nums font-semibold`} value={shownAmount(p.due || 0, p.currency)}
                            onChange={(e) => set({ due: amountIn(e.target.value, p.currency) })} placeholder="0" />
                    </label>
                ) : (
                    <div className={LABEL}>{ask === 'final' ? 'Final payment to pay' : 'Amount to pay now'}
                        <span className={`${INPUT} flex items-center tabular-nums font-semibold !bg-adm-hover`}>{money(due, p.currency)}</span>
                    </div>
                )}
                <label className={LABEL}>Pay by<DateField className={INPUT} value={p.payBy} onChange={(e) => set({ payBy: e.target.value })} /></label>
            </div>
        </section>
    );
};

/** an invoice's totals: the order, paid so far (the receipts' own, else typed), what's left after this one */
const InvoiceTotals: React.FC<{ p: Paper; papers: Paper[]; set: (patch: Partial<Paper>) => void }> = ({ p, papers, set }) => {
    const total = totalOf(p), paid = p.paid || 0, after = Math.max(0, total - paid - dueOf(p));
    const fromReceipts = familyOf(p, papers).some((x) => x.type === 'receipt' && x.id !== p.id);
    return <Rows rows={[
        ['Order total', money(total, p.currency)],
        ['Paid so far', fromReceipts ? money(paid, p.currency) : (
            <input key="p" aria-label="Paid so far" inputMode="decimal" className={`${FIELD_BOX} !w-36 text-right`} value={shownAmount(paid, p.currency)}
                onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder="0" />
        )],
        ['Left after this payment', money(after, p.currency), true],
    ]} />;
};

/** a receipt's own part: the amount, the day, and how it was paid */
const ReceiptPart: React.FC<{ p: Paper; set: (patch: Partial<Paper>) => void }> = ({ p, set }) => {
    const method = (p.method || '').trim();
    const other = !!method && !METHODS.includes(method);
    const [typing, setTyping] = useState(other);
    const chip = (on: boolean) => `h-9 px-3.5 rounded-full text-[14px] max-sm:text-[13px] font-semibold transition-colors max-sm:h-[36px] ${on ? 'bg-text-light text-bg-deep' : 'bg-adm-hover-2 text-text-light hover:bg-adm-hover-3'}`;
    return (
        <section className="space-y-3">
            <h3 className={H2}>Payment received <span className="font-sans text-[13px] max-sm:text-[12px] font-medium text-text-subtle">· {receiptKind(p).toLowerCase()}</span></h3>
            <div className="grid sm:grid-cols-2 gap-3.5">
                <label className={LABEL}>Amount
                    <input inputMode="decimal" className={`${INPUT} tabular-nums font-semibold`} value={shownAmount(p.paid, p.currency)}
                        onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder="0" />
                </label>
                <label className={LABEL}>Paid on<DateField className={INPUT} value={p.paidOn || ''} onChange={(e) => set({ paidOn: e.target.value })} /></label>
            </div>
            <div className={LABEL}>Paid by
                <div className="flex flex-wrap items-center gap-2">
                    {METHODS.map((m) => <button key={m} type="button" className={chip(!typing && method === m)} onClick={() => { setTyping(false); set({ method: m }); }}>{m}</button>)}
                    <button type="button" className={chip(typing)} onClick={() => { setTyping(true); if (!other) set({ method: '' }); }}>Other</button>
                    {typing && <input autoFocus aria-label="How it was paid" className={`${FIELD_BOX} !w-44`} value={p.method || ''} onChange={(e) => set({ method: e.target.value })} placeholder="e.g. PayPal" />}
                </div>
            </div>
        </section>
    );
};

/** which booking it's for: a field that opens a list to search (coming sessions first), or none */
const BookingField: React.FC<{ value: string; current?: string; onPick: (b: Booking | 'none') => void }> = ({ value, current, onPick }) => {
    const [open, setOpen] = useState(!value); // (nothing chosen yet: the list is open from the start)
    const [bookings, setBookings] = useState<Booking[] | null>(null);
    const [q, setQ] = useState('');
    const [at, setAt] = useState(0);
    const field = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open || bookings) return;
        // the admin's own copy of the bookings (no extra reads when it's fresh)
        getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 120_000 })
            .then((all) => setBookings(all.filter((b) => b.status !== 'cancelled' && b.source !== 'import')))
            .catch(() => setBookings([]));
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    const today = todayJkt();
    const dayOf = (b: Booking) => b.eventDate || b.date || (b.createdAt || '').slice(0, 10);
    // with nothing typed: the coming sessions first, nearest first
    const shown = (bookings || [])
        .filter((b) => (q.trim() ? matchesSearch(q, b.name, b.contact, b.ref, b.serviceName) : dayOf(b) >= today))
        .sort((a, b) => (q.trim() ? dayOf(b).localeCompare(dayOf(a)) : dayOf(a).localeCompare(dayOf(b))))
        .slice(0, 8);
    const close = () => { setOpen(false); setQ(''); setAt(0); field.current?.focus(); };
    const choose = (b: Booking | 'none') => { close(); onPick(b); };
    // the arrows move through the list (No booking is the last one), Enter picks, Escape closes only the list
    const onKey = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, shown.length)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
        else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && bookings) {
            e.preventDefault();
            if (shown[at]) choose(shown[at]); else if (at === shown.length && !q.trim()) choose('none');
        }
    };
    useEffect(() => { list.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
    return (
        <div className="relative" onKeyDown={open ? onKey : undefined}>
            <button ref={field} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={value ? `Booking: ${value}` : 'Choose a booking'} onClick={() => (open ? close() : setOpen(true))}
                className={`w-full flex items-center justify-between gap-2.5 h-[42px] max-sm:h-[44px] px-3.5 rounded-[10px] bg-surface-1 text-left text-[15px] max-sm:text-[14px] focus:outline-none focus-visible:border-lilac ${open ? 'border-2 border-lilac' : 'border border-adm-line-2'} ${value ? 'font-semibold text-text-light' : 'text-text-subtle'}`}>
                <span className="truncate">{value || 'Choose a booking'}</span><ChevronDown size={16} className="shrink-0 text-text-subtle" />
            </button>
            {open && (
                <>
                    <button type="button" tabIndex={-1} aria-label="Close the list" className="fixed inset-0 z-10 cursor-default" onClick={close} />
                    <div className="absolute z-20 left-0 right-0 top-full mt-1.5 p-2 rounded-xl border border-adm-line-2 bg-surface-1 shadow-[0_14px_34px_rgba(37,27,58,0.2)]">
                        <SearchInput autoFocus role="combobox" aria-expanded aria-controls="paper-bookings" aria-activedescendant={`paper-booking-${at}`} aria-label="Search bookings"
                            value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Search a name or booking code" />
                        {!q.trim() && shown.length > 0 && <div className="px-3 pt-2.5 pb-1 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle">Coming up</div>}
                        <div ref={list} id="paper-bookings" role="listbox" aria-label="Bookings" className={`max-h-[209px] max-sm:max-h-[345px] overflow-y-auto overscroll-contain ${q.trim() ? 'mt-1.5' : ''}`}>
                            {bookings === null ? <p className="px-3 py-2.5 text-[14px] max-sm:text-[13px] text-text-subtle">Loading bookings…</p>
                                : shown.length === 0 ? <p className="px-3 py-2.5 text-[14px] max-sm:text-[13px] text-text-subtle">{q.trim() ? 'No booking matches.' : 'No coming sessions. Search a name to find an older one.'}</p>
                                : shown.map((b, i) => (
                                    <button key={b.id} id={`paper-booking-${i}`} type="button" role="option" aria-selected={b.id === current} tabIndex={-1} data-on={i === at || undefined}
                                        onMouseMove={() => i !== at && setAt(i)} onClick={() => choose(b)}
                                        className={`w-full grid grid-cols-[130px_minmax(0,1fr)_auto] items-center gap-x-3 h-[38px] px-3 rounded-lg text-left text-[14px] max-sm:text-[13px] max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:h-auto max-sm:py-2.5 ${i === at ? 'bg-adm-hover-2' : ''}`}>
                                        <span className="truncate font-semibold text-text-light max-sm:text-[14px]">{nameOf(b)}</span>
                                        <span className="truncate text-text-subtle max-sm:row-start-2 max-sm:col-span-2 max-sm:mt-0.5">{serviceLabel(b).replace(/ · /g, ', ')}</span>
                                        <span className="tabular-nums whitespace-nowrap text-text-light max-sm:text-text-subtle">{fmtDate(dayOf(b))}</span>
                                    </button>
                                ))}
                        </div>
                        <div className="mt-1.5 pt-1.5 border-t border-adm-line">
                            <button id={`paper-booking-${shown.length}`} type="button" onClick={() => choose('none')} onMouseMove={() => at !== shown.length && setAt(shown.length)}
                                className={`w-full px-3 py-2 max-sm:py-3 rounded-lg text-left text-[14px] max-sm:text-[13px] font-semibold text-lilac ${at === shown.length ? 'bg-adm-hover-2' : ''}`}>No booking, type the details</button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default PaperPopup;
