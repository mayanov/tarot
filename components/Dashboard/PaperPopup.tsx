import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Dialog from './ui/Dialog';
import Button from './ui/Button';
import Segmented from './ui/Segmented';
import { CONTROL, SearchInput, Select } from './ui/Field';
import { getAllBookings, type Booking } from '../../services/booking';
import { matchesSearch, nameOf, serviceLabel } from './lib/format';
import {
    type Paper, type Bank, type PaperType, type PaperService, type InvoiceAsk, SERVICES, TYPE_WORD, numberFor, totalOf, owedOf,
    receiptKind, dueOf, askOf, familyOf, money, longDay, todayJkt, savePaper, paperPdf, fileName, drawPaper,
    paperForBooking, sessionText, blankPaper,
} from './lib/papers';

// Making a quotation, invoice or receipt (the board 'Quotes, invoices and receipts, cleaner'):
// one popup over the list or the booking, the same places every time. For at the top (the
// client and event as one short box, Edit opens them), then only the part that paper needs
// (a quotation its services, an invoice what it asks for, a receipt what came in), then the
// totals, then Download PDF; the real page on the right. Started from New with no booking, it
// first asks which booking it's for (or none).

const INPUT = `w-full px-3 py-2 ${CONTROL}`;
const LABEL = 'flex flex-col gap-1.5 text-[12.5px] font-medium text-text-subtle';
const H2 = 'font-serif text-[19px] font-bold text-lilac';
const digits = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;
const plain = (n: number) => (n ? new Intl.NumberFormat('id-ID').format(n) : '');
const amountIn = (v: string, c: Paper['currency']) => (c === 'IDR' ? digits(v) : Number(v.replace(/[^\d.]/g, '')) || 0);
const shownAmount = (n: number, c: Paper['currency']) => (c === 'IDR' ? plain(n) : n ? String(n) : '');
const METHODS = ['Transfer BCA', 'QRIS', 'Cash'];

const Rows: React.FC<{ rows: [React.ReactNode, React.ReactNode, boolean?][] }> = ({ rows }) => (
    <section className="border-t border-adm-line">
        {rows.map(([a, b, strong], i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2.5 border-b border-adm-line last:border-0 text-[14.5px] tabular-nums">
                <span className="text-text-subtle">{a}</span>
                <span className={strong ? 'font-bold text-text-light' : 'font-semibold text-text-light'}>{b}</span>
            </div>
        ))}
    </section>
);

export const PaperPopup: React.FC<{
    /** the paper to show (a new one filled in, or a saved one); null: ask for the booking first */
    start: Paper | null;
    type: PaperType;
    papers: Paper[];
    bank: Bank | null;
    onClose: () => void;
    onSaved: (p: Paper) => void;
    /** a new one being typed: kept in this browser as it changes */
    onDraft?: (p: Paper) => void;
}> = ({ start, type, papers, bank, onClose, onSaved, onDraft }) => {
    const [p, setP] = useState<Paper | null>(start);
    const [editFor, setEditFor] = useState(() => !!start && !start.id && !start.client.name.trim());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const previewRef = useRef<HTMLDivElement>(null);

    const no = useMemo(() => (p ? numberFor(p, papers) : ''), [p, papers]);
    const set = (patch: Partial<Paper>) => setP((x) => (x ? { ...x, ...patch } : x));
    const setClient = (k: keyof Paper['client'], v: string) => setP((x) => (x ? { ...x, client: { ...x.client, [k]: v } } : x));
    const setItem = (i: number, patch: Partial<Paper['items'][number]>) => setP((x) => (x ? { ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) } : x));
    useEffect(() => { if (p && !p.id) onDraft?.(p); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps

    // the page, redrawn a moment after typing stops
    useEffect(() => {
        if (!p) return;
        let off = false;
        const id = window.setTimeout(() => {
            drawPaper(p, no, bank, papers).then((c) => {
                if (off || !previewRef.current) return;
                c.className = 'w-full h-auto block';
                previewRef.current.replaceChildren(c);
            }).catch(() => { /* tries again on the next change */ });
        }, 250);
        return () => { off = true; window.clearTimeout(id); };
    }, [p, no, bank, papers]);

    const word = TYPE_WORD[p?.type || type];
    const title = p?.id ? `${word} ${p.no}` : `New ${word.toLowerCase()}`;

    if (!p) return <PickBooking type={type} papers={papers} onClose={onClose} onPick={(x, open) => { setP(x); setEditFor(open); }} />;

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
            <div className="hidden sm:grid grid-cols-[1fr_56px_130px_20px] gap-2.5 text-[12.5px] font-medium text-text-subtle"><span>Service</span><span>Qty</span><span>Price</span><span /></div>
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
                    ? <button type="button" onClick={() => set({ items: [...p.items, { service: '', qty: '1', price: 0 }] })} className="inline-flex items-center gap-1 text-[14px] font-semibold text-lilac"><Plus size={15} />Add a row</button>
                    : <span className="text-[13px] text-text-subtle">The page has room for 3 rows.</span>}
                <Segmented size="sm" value={p.currency} onChange={(v) => set({ currency: v })} options={[{ id: 'IDR', label: 'Rp' }, { id: 'USD', label: '$' }]} />
            </div>
        </div>
    );

    // For: one short box (Edit opens the fields)
    const forBox = (
        <section className="space-y-2.5">
            <h3 className={H2}>For</h3>
            {editFor ? (
                <div className="space-y-4 rounded-xl border border-adm-line-2 p-4">
                    <div className="grid sm:grid-cols-2 gap-3.5">
                        <label className={LABEL}>Name<input className={INPUT} value={p.client.name} onChange={(e) => setClient('name', e.target.value)} placeholder="Who it’s for" /></label>
                        <label className={LABEL}>WhatsApp or email<input className={INPUT} value={p.client.contact} onChange={(e) => setClient('contact', e.target.value)} placeholder="+62 812…" /></label>
                        <label className={`${LABEL} sm:col-span-2`}>Event<input className={INPUT} value={p.client.event} onChange={(e) => setClient('event', e.target.value)} placeholder="e.g. New Year’s Eve at the hotel" /></label>
                        <label className={LABEL}>Session date<input type="date" className={INPUT} value={p.sessionDay} onChange={(e) => set({ sessionDay: e.target.value })} /></label>
                        <label className={LABEL}>Session time<input className={INPUT} value={p.sessionTime} onChange={(e) => set({ sessionTime: e.target.value })} placeholder="18:00 - 20:00" /></label>
                        {!p.bookingId && (
                            <label className={LABEL}>Service
                                <Select className="w-full" value={p.service} onChange={(e) => set({ service: e.target.value as PaperService })}>
                                    {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                                </Select>
                            </label>
                        )}
                        <label className={LABEL}>Date on the {word.toLowerCase()}<input type="date" className={INPUT} value={p.issued} onChange={(e) => set({ issued: e.target.value })} /></label>
                    </div>
                    {p.type !== 'quotation' && <div className="pt-3.5 border-t border-adm-line">{services}</div>}
                    {p.client.name.trim() && <button type="button" onClick={() => setEditFor(false)} className="text-[14px] font-semibold text-lilac">Done</button>}
                </div>
            ) : (
                <div className="flex items-start justify-between gap-4 rounded-xl bg-adm-hover-2 px-4 py-3">
                    <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-text-light">{[p.client.name, p.client.event].filter(Boolean).join(' · ')}</div>
                        <div className="mt-0.5 text-[13.5px] text-text-subtle">
                            {[sessionText(p) || 'No session date', p.client.contact].filter(Boolean).join(' · ')}
                            {/* no time on it: say so, so it's added before the PDF goes out */}
                            {!p.sessionTime.trim() && <> · <button type="button" onClick={() => setEditFor(true)} className="font-semibold text-lilac hover:underline">No time yet, add it</button></>}
                        </div>
                    </div>
                    <button type="button" onClick={() => setEditFor(true)} className="shrink-0 text-[14px] font-semibold text-lilac">Edit</button>
                </div>
            )}
        </section>
    );

    return (
        <Dialog onClose={onClose} size="page" label={title}
            title={<span className="flex items-baseline gap-3 flex-wrap">{title}{!p.id && <span className="text-[14px] font-normal tracking-normal text-text-subtle tabular-nums">{no}</span>}</span>}>
            <div className="flex flex-col md:flex-row gap-7 px-5 sm:px-6 py-5">
                <div className="flex-1 min-w-0 flex flex-col gap-6">
                    {forBox}
                    {p.type === 'quotation' && <section className="space-y-2.5"><h3 className={H2}>Services</h3>{services}</section>}
                    {p.type === 'invoice' && <InvoicePart p={p} set={set} />}
                    {p.type === 'receipt' && <ReceiptPart p={p} set={set} />}
                    {p.type === 'quotation' && <Rows rows={[['Total', money(total, p.currency), true]]} />}
                    {p.type === 'invoice' && <InvoiceTotals p={p} papers={papers} set={set} />}
                    {p.type === 'receipt' && <Rows rows={[
                        ['Order total', money(total, p.currency)],
                        ['Paid before', <input key="b" aria-label="Paid before" inputMode="decimal" className={`w-36 px-3 py-1.5 text-right ${CONTROL}`} value={shownAmount(p.paidBefore || 0, p.currency)}
                            onChange={(e) => set({ paidBefore: amountIn(e.target.value, p.currency) })} placeholder="0" />],
                        [`Still to pay after this`, money(owedOf(p), p.currency), true],
                    ]} />}
                    <div className="mt-auto space-y-2">
                        {error && <p className="text-[13.5px] text-coral-deep">{error}</p>}
                        <Button className="w-full !h-auto !py-3 !text-[15px]" onClick={download} disabled={!canSave}>{busy ? 'Making the PDF…' : 'Download PDF'}</Button>
                        {!canSave && !busy && <p className="text-[13px] text-text-subtle text-center">Add a name and at least one service with a price.</p>}
                    </div>
                </div>
                <div className="w-full md:w-[360px] flex-none">
                    <div ref={previewRef} className="md:sticky md:top-0 rounded overflow-hidden bg-[#F6F3EE] aspect-[595/842] shadow-[0_10px_30px_rgba(37,27,58,0.22)]" role="img" aria-label={`Preview of the ${word.toLowerCase()}`} />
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
            <div className={`grid gap-3.5 ${ask === 'dp' ? 'sm:grid-cols-[120px_1fr_1fr]' : 'sm:grid-cols-2'}`}>
                {ask === 'dp' && (
                    <label className={LABEL}>Down payment
                        <Select className="w-full" value={String(pct)} onChange={(e) => { const v = Number(e.target.value); set({ dpPct: v, due: v ? 0 : due }); }}>
                            <option value="50">50%</option><option value="30">30%</option><option value="0">Other amount</option>
                        </Select>
                    </label>
                )}
                {ask === 'dp' && pct === 0 ? (
                    <label className={LABEL}>Amount to pay now
                        <input inputMode="decimal" className={`${INPUT} tabular-nums font-semibold`} value={shownAmount(p.due || 0, p.currency)}
                            onChange={(e) => set({ due: amountIn(e.target.value, p.currency) })} placeholder="0" />
                    </label>
                ) : (
                    <div className={LABEL}>{ask === 'final' ? 'Final payment to pay' : 'Amount to pay now'}
                        <span className={`${INPUT} tabular-nums font-semibold text-text-light bg-adm-hover`}>{money(due, p.currency)}</span>
                    </div>
                )}
                <label className={LABEL}>Pay by<input type="date" className={INPUT} value={p.payBy} onChange={(e) => set({ payBy: e.target.value })} /></label>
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
            <input key="p" aria-label="Paid so far" inputMode="decimal" className={`w-36 px-3 py-1.5 text-right ${CONTROL}`} value={shownAmount(paid, p.currency)}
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
    const chip = (on: boolean) => `h-9 px-3.5 rounded-full text-[14px] font-semibold transition-colors max-sm:h-[40px] ${on ? 'bg-text-light text-bg-deep' : 'bg-adm-hover-2 text-text-light hover:bg-adm-hover-3'}`;
    return (
        <section className="space-y-3">
            <h3 className={H2}>Payment received <span className="font-sans text-[13px] font-medium text-text-subtle">· {receiptKind(p).toLowerCase()}</span></h3>
            <div className="grid sm:grid-cols-2 gap-3.5">
                <label className={LABEL}>Amount
                    <input inputMode="decimal" className={`${INPUT} tabular-nums font-semibold`} value={shownAmount(p.paid, p.currency)}
                        onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder="0" />
                </label>
                <label className={LABEL}>Paid on<input type="date" className={INPUT} value={p.paidOn || ''} onChange={(e) => set({ paidOn: e.target.value })} /></label>
            </div>
            <div className={LABEL}>Paid by
                <div className="flex flex-wrap items-center gap-2">
                    {METHODS.map((m) => <button key={m} type="button" className={chip(!typing && method === m)} onClick={() => { setTyping(false); set({ method: m }); }}>{m}</button>)}
                    <button type="button" className={chip(typing)} onClick={() => { setTyping(true); if (!other) set({ method: '' }); }}>Other</button>
                    {typing && <input autoFocus aria-label="How it was paid" className={`w-44 px-3 py-1.5 ${CONTROL}`} value={p.method || ''} onChange={(e) => set({ method: e.target.value })} placeholder="e.g. PayPal" />}
                </div>
            </div>
        </section>
    );
};

/** started from New: which booking is it for? (or none) */
const PickBooking: React.FC<{ type: PaperType; papers: Paper[]; onClose: () => void; onPick: (p: Paper, openFor: boolean) => void }> = ({ type, papers, onClose, onPick }) => {
    const [bookings, setBookings] = useState<Booking[] | null>(null);
    const [q, setQ] = useState('');
    useEffect(() => {
        // the admin's own copy of the bookings (no extra reads when it's fresh)
        getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 120_000 })
            .then((all) => setBookings(all.filter((b) => b.status !== 'cancelled' && b.source !== 'import')))
            .catch(() => setBookings([]));
    }, []);
    const today = todayJkt();
    const dayOf = (b: Booking) => b.eventDate || b.date || (b.createdAt || '').slice(0, 10);
    // with nothing typed: the coming sessions first, nearest first
    const shown = (bookings || [])
        .filter((b) => (q.trim() ? matchesSearch(q, b.name, b.contact, b.ref, b.serviceName) : dayOf(b) >= today))
        .sort((a, b) => (q.trim() ? dayOf(b).localeCompare(dayOf(a)) : dayOf(a).localeCompare(dayOf(b))))
        .slice(0, 8);
    const word = TYPE_WORD[type];
    return (
        <Dialog onClose={onClose} size="lg" title={`New ${word.toLowerCase()}`}>
            <div className="px-5 sm:px-6 py-5 space-y-3">
                <h3 className={H2}>Which booking is it for?</h3>
                <SearchInput autoFocus aria-label="Search bookings" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name or booking code…" />
                <div className="divide-y divide-adm-line">
                    {bookings === null ? <p className="py-3 text-[14px] text-text-subtle">Loading bookings…</p>
                        : shown.length === 0 ? <p className="py-3 text-[14px] text-text-subtle">{q.trim() ? 'No booking matches.' : 'No coming sessions. Search a name to find an older one.'}</p>
                        : shown.map((b) => (
                            <button key={b.id} type="button" onClick={() => onPick(paperForBooking(b, type, papers), false)}
                                className="w-full flex justify-between gap-3 py-2.5 px-1 text-left text-[14.5px] hover:text-lilac">
                                <span className="min-w-0 truncate"><b className="font-semibold">{nameOf(b)}</b> <span className="text-text-subtle">· {serviceLabel(b)}</span></span>
                                <span className="shrink-0 text-text-subtle tabular-nums">{longDay(dayOf(b))}</span>
                            </button>
                        ))}
                </div>
                <button type="button" onClick={() => onPick(blankPaper(type), true)} className="text-[14px] font-semibold text-lilac">Make it without a booking</button>
            </div>
        </Dialog>
    );
};

export default PaperPopup;
