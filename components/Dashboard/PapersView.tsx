import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronDown, Download, Plus, X } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import Segmented from './ui/Segmented';
import { getAllBookings, type Booking } from '../../services/booking';
import { amountForBooking, matchesSearch, nameOf, serviceLabel, serviceTitle, fmtDate } from './lib/format';
import {
    type Paper, type Bank, type PaperType, type PaperService, SERVICES, TYPE_WORD, TYPE_COLOR, blankPaper, numberFor, totalOf, owedOf,
    receivedOf, receiptsOf, coveredOf, receiptKind, lineTotal, money, longDay, todayJkt, loadPapers, savePaper, removePaper, drawPaper, paperPdf, fileName,
} from './lib/papers';

// Quotes & invoices (Money): the page opens on the list of papers made (quotations, invoices,
// receipts). New opens an empty one; a row opens that one. The editor has the boxes on the
// left and the page beside them, the way it will print; Download PDF saves it (it gets its
// number then) and makes the file here in the browser. From a quotation, Make invoice; from an
// invoice, Make receipt (bukti bayar). A new one being typed stays in this browser until it's saved.

const KEEP = 'mt:paper-draft:v1';
const INPUT = 'w-full rounded-lg border border-adm-line-2 bg-white/60 px-3 py-2 text-[15px] text-text-light placeholder:text-text-subtle/60 focus:border-lilac focus:outline-none';
const LABEL = 'flex flex-col gap-1.5 text-[13.5px] font-semibold text-text-light';
const H2 = 'font-[Alegreya,serif] text-[22px] font-bold text-lilac';

const kept = (): Paper => {
    try { const p = JSON.parse(localStorage.getItem(KEEP) || 'null'); if (p?.items) return { ...blankPaper(), ...p }; } catch { /* none */ }
    return blankPaper();
};
const digits = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;
const plain = (n: number) => (n ? new Intl.NumberFormat('id-ID').format(n) : '');
const amountIn = (v: string, c: Paper['currency']) => (c === 'IDR' ? digits(v) : Number(v.replace(/[^\d.]/g, '')) || 0);
const shownAmount = (n: number, c: Paper['currency']) => (c === 'IDR' ? plain(n) : n ? String(n) : '');
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** a booking, as a paper: who, when, the service and its price, what's been paid */
function fromBooking(b: Booking, type: PaperType): Paper {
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
    };
}

type Filter = 'all' | PaperType;
const hasContent = (p: Paper) => !!(p.client.name.trim() || p.items.some((it) => it.service.trim() || it.price));

const PapersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [p, setP] = useState<Paper>(kept);
    const [editing, setEditing] = useState(false);
    const [papers, setPapers] = useState<Paper[]>([]);
    const [bank, setBank] = useState<Bank | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    const [newOpen, setNewOpen] = useState(false);
    const [find, setFind] = useState('');
    const [findOpen, setFindOpen] = useState(false);
    const [bookings, setBookings] = useState<Booking[] | null>(null);
    const previewRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        loadPapers().then((r) => { setPapers(r.papers); setBank(r.bank); })
            .catch((e) => showToast(e.message, 'error'))
            .finally(() => setLoaded(true));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // a new one being typed is kept in this browser until it's saved
    useEffect(() => { if (editing && !p.id) localStorage.setItem(KEEP, JSON.stringify(p)); }, [p, editing]);

    const no = useMemo(() => numberFor(p, papers), [p, papers]);
    const set = (patch: Partial<Paper>) => setP((x) => ({ ...x, ...patch }));
    const setClient = (k: keyof Paper['client'], v: string) => setP((x) => ({ ...x, client: { ...x.client, [k]: v } }));
    const setItem = (i: number, patch: Partial<Paper['items'][number]>) => setP((x) => ({ ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) }));

    // the page, redrawn a moment after typing stops
    useEffect(() => {
        if (!editing) return;
        let off = false;
        const id = window.setTimeout(() => {
            drawPaper(p, no, bank).then((c) => {
                if (off || !previewRef.current) return;
                c.className = 'w-full h-auto block';
                previewRef.current.replaceChildren(c);
            }).catch(() => { /* tries again on the next change */ });
        }, 300);
        return () => { off = true; window.clearTimeout(id); };
    }, [p, no, bank, editing]);

    // the bookings, only once the search is used (the admin's own copy: no extra reads)
    const openFind = () => {
        setFindOpen(true);
        if (!bookings) getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 120_000 })
            .then((all) => setBookings(all.filter((b) => b.status !== 'cancelled' && b.source !== 'import')))
            .catch(() => setBookings([]));
    };
    const found = useMemo(() => (bookings || []).filter((b) => matchesSearch(find, b.name, b.contact, b.ref, b.serviceName)).slice(0, 8), [bookings, find]);
    const pick = (b: Booking) => {
        setP((x) => {
            const f = fromBooking(b, x.type === 'receipt' ? 'invoice' : x.type);
            return { ...f, type: x.type, issued: x.issued, ...(x.type === 'receipt' ? { paidBefore: f.paid < totalOf(f) ? f.paid : 0, paid: 0, paidOn: x.paidOn || todayJkt(), method: x.method || '' } : {}) };
        });
        setFind(''); setFindOpen(false);
        showToast(`Filled from ${nameOf(b)}’s booking.`, 'success');
    };

    const total = totalOf(p);
    const word = TYPE_WORD[p.type];
    const canSave = !!p.client.name.trim() && p.items.some((it) => it.service.trim() && it.price > 0) && !busy;
    const toTop = () => window.scrollTo({ top: 0 });

    const saveFile = async (x: Paper) => {
        const url = URL.createObjectURL(await paperPdf(x, x.no!, bank));
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName(x, x.no!) });
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    const download = async () => {
        setBusy(true);
        try {
            const saved = await savePaper(p);
            setPapers((all) => [saved, ...all.filter((x) => x.id !== saved.id)]);
            setP(saved);
            localStorage.removeItem(KEEP);
            await saveFile(saved);
            showToast(`${TYPE_WORD[saved.type]} ${saved.no} saved and downloaded.`, 'success');
        } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };
    const downloadOnly = async (x: Paper) => {
        try { await saveFile(x); } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
    };

    const startNew = (type: PaperType) => { setNewOpen(false); setP(blankPaper(type)); setEditing(true); toTop(); };
    const resume = () => { setEditing(true); toTop(); };
    const open = (x: Paper) => { setP(x); setEditing(true); toTop(); };
    const back = () => { setEditing(false); setP((x) => (x.id ? kept() : x)); toTop(); };
    /** a quotation's invoice, or an invoice's receipt: the same client, session and services */
    const makeFrom = (x: Paper) => {
        const { id: _i, no: _n, createdAt: _c, updatedAt: _u, ...rest } = x;
        const base = { ...rest, issued: todayJkt(), fromId: x.id, payBy: '' };
        setP(x.type === 'quotation'
            ? { ...base, type: 'invoice', paid: 0 }
            : (() => {
                // a receipt for the next payment: what's been paid so far (DP and earlier receipts) and what's left
                const before = coveredOf(x, papers);
                return { ...base, type: 'receipt' as const, paidBefore: before, paid: Math.max(0, totalOf(x) - before) || totalOf(x), paidOn: todayJkt(), method: '' };
            })());
        setEditing(true); toTop();
    };
    const remove = async (x: Paper) => {
        if (!window.confirm(`Remove ${TYPE_WORD[x.type].toLowerCase()} ${x.no} for ${x.client.name || 'no name'} from the list? Its number won’t be given out again unless it’s the last one.`)) return;
        try {
            await removePaper(x.id!);
            setPapers((all) => all.filter((y) => y.id !== x.id));
        } catch (e) { showToast(e instanceof Error ? e.message : 'Couldn’t remove it.', 'error'); }
    };

    const draft = useMemo(() => { const d = kept(); return !d.id && hasContent(d) ? d : null; }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
    const shown = papers.filter((x) => filter === 'all' || x.type === filter);
    const count = (t: PaperType) => papers.filter((x) => x.type === t).length;

    // ---- the list ----------------------------------------------------------------------
    if (!editing) return (
        <div className="pt-20 lg:pt-8 p-4 md:px-8 pb-16">
            <PageHeader title="Quotes & invoices" note="Every quotation, invoice and receipt (bukti bayar) made here. New makes one; click a row to open it again. From a quotation, Make invoice; from an invoice, Make receipt: the number stays the same.">
                <div className="relative">
                    <Button onClick={() => setNewOpen((o) => !o)} aria-expanded={newOpen}><Plus size={16} />New<ChevronDown size={15} /></Button>
                    {newOpen && (
                        <>
                            <button type="button" aria-label="Close" className="fixed inset-0 z-20 cursor-default" onClick={() => setNewOpen(false)} />
                            <div className="absolute right-0 z-30 mt-2 w-48 rounded-xl border border-adm-line-2 bg-surface-1 shadow-xl overflow-hidden">
                                {(['quotation', 'invoice', 'receipt'] as PaperType[]).map((t) => (
                                    <button key={t} type="button" onClick={() => startNew(t)} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-[14.5px] hover:bg-adm-hover-2">
                                        <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: TYPE_COLOR[t] }} />New {TYPE_WORD[t].toLowerCase()}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </PageHeader>

            {draft && (
                <button type="button" onClick={resume} className="mt-5 text-[14px] font-semibold text-lilac">
                    Continue the {TYPE_WORD[draft.type].toLowerCase()} you were typing{draft.client.name ? ` for ${draft.client.name}` : ''} →
                </button>
            )}

            <div className="mt-6">
                <Segmented value={filter} onChange={setFilter} options={[
                    { id: 'all', label: 'All', count: papers.length },
                    { id: 'quotation', label: 'Quotations', count: count('quotation') },
                    { id: 'invoice', label: 'Invoices', count: count('invoice') },
                    { id: 'receipt', label: 'Receipts', count: count('receipt') },
                ]} />
            </div>

            <Card className="mt-4 px-5 py-2">
                {!loaded ? <p className="py-4 text-[14px] text-text-subtle">Loading…</p>
                    : shown.length === 0 ? (
                        <p className="py-6 text-[14.5px] text-text-subtle">{papers.length === 0 ? 'No papers yet. Use New to make the first one.' : `No ${filter === 'all' ? 'papers' : `${TYPE_WORD[filter as PaperType].toLowerCase()}s`} yet.`}</p>
                    ) : (
                        <ul className="divide-y divide-adm-line-2">
                            {shown.map((x) => {
                                const owed = x.type === 'invoice' ? Math.max(0, totalOf(x) - coveredOf(x, papers)) : x.type === 'receipt' ? owedOf(x) : 0;
                                const settled = x.type === 'invoice' && owed === 0 && receiptsOf(x, papers).length > 0;
                                const when = longDay(x.sessionDay) || longDay(x.issued);
                                return (
                                    <li key={x.id} className="py-3.5 flex items-center gap-3 text-[14.5px]">
                                        <span aria-hidden className="h-2.5 w-2.5 rounded-full flex-none" style={{ background: TYPE_COLOR[x.type] }} />
                                        <button type="button" onClick={() => open(x)} className="min-w-0 flex-1 text-left group">
                                            <span className="block truncate font-semibold group-hover:text-lilac">{x.client.name || 'No name'}{x.client.event ? ` · ${x.client.event}` : ''}</span>
                                            <span className="block truncate text-[13px] text-text-subtle">
                                                {TYPE_WORD[x.type]} {x.no}{when ? ` · ${when}` : ''}
                                                {x.type === 'receipt' && <span> · {receiptKind(x)}</span>}
                                                {owed > 0 && <span className="text-amber-700"> · {money(owed, x.currency)} still to pay</span>}
                                                {settled && <span className="text-[#3E9E6B] font-semibold"> · Paid in full</span>}
                                            </span>
                                        </button>
                                        <span className="tabular-nums whitespace-nowrap font-semibold">{money(x.type === 'receipt' ? receivedOf(x) : totalOf(x), x.currency)}</span>
                                        <span className="hidden sm:block w-[124px] flex-none text-right">
                                            {x.type === 'quotation' && <Button size="sm" variant="secondary" onClick={() => makeFrom(x)}>Make invoice</Button>}
                                            {x.type === 'invoice' && !settled && <Button size="sm" variant="secondary" onClick={() => makeFrom(x)}>Make receipt</Button>}
                                            {(x.type === 'receipt' || settled) && <Button size="sm" variant="secondary" onClick={() => downloadOnly(x)}><Download size={14} />Download</Button>}
                                        </span>
                                        <button type="button" className="flex-none p-1 text-text-subtle hover:text-coral-deep" onClick={() => remove(x)} aria-label={`Remove ${x.no}`} title="Remove"><X size={16} /></button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
            </Card>
        </div>
    );

    // ---- the editor --------------------------------------------------------------------
    return (
        <div className="pt-20 lg:pt-8 p-4 md:px-8 pb-16">
            <button type="button" onClick={back} className="mb-3 inline-flex items-center gap-1 text-[14px] font-semibold text-text-subtle hover:text-lilac"><ChevronLeft size={16} />All papers</button>
            <PageHeader title={p.id ? `${word} ${p.no}` : `New ${word.toLowerCase()}`} note="Fill in the client and up to 3 services. The number is made for you (service letter, session day, count). Download PDF saves it to the list and makes the file." />

            <div className="mt-6 flex flex-col xl:flex-row gap-8 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                    <Card className="p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            {p.id ? <span className="text-[15px] font-semibold">{word}</span> : (
                                <Segmented value={p.type} onChange={(v) => set({ type: v, ...(v === 'receipt' ? { paidOn: p.paidOn || todayJkt(), paidBefore: p.paidBefore || 0, method: p.method || '' } : {}) })}
                                    options={[{ id: 'quotation', label: 'Quotation' }, { id: 'invoice', label: 'Invoice' }, { id: 'receipt', label: 'Receipt' }]} />
                            )}
                            <span className="text-[14px] text-text-subtle">{word} no. <b className="text-text-light tabular-nums">{no}</b></span>
                        </div>
                        <div className="relative">
                            <input aria-label="Fill from a booking" className={INPUT} value={find} placeholder="Fill from a booking: search a name, number or booking code…"
                                onFocus={openFind} onChange={(e) => { setFind(e.target.value); setFindOpen(true); }}
                                onBlur={() => window.setTimeout(() => setFindOpen(false), 200)} />
                            {findOpen && find.trim() && (
                                <div className="absolute z-20 mt-1 w-full rounded-xl border border-adm-line-2 bg-surface-1 shadow-xl overflow-hidden">
                                    {bookings === null ? <div className="px-4 py-3 text-[14px] text-text-subtle">Loading bookings…</div>
                                        : found.length === 0 ? <div className="px-4 py-3 text-[14px] text-text-subtle">No booking matches.</div>
                                        : found.map((b) => (
                                            <button key={b.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(b)}
                                                className="w-full text-left px-4 py-2.5 hover:bg-adm-hover-2 flex justify-between gap-3 text-[14px]">
                                                <span className="font-semibold truncate">{nameOf(b)} <span className="font-normal text-text-subtle">· {serviceLabel(b)}</span></span>
                                                <span className="text-text-subtle whitespace-nowrap">{fmtDate(b.eventDate || b.date || b.createdAt)}</span>
                                            </button>
                                        ))}
                                </div>
                            )}
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                            <label className={LABEL}>Service
                                <select className={INPUT} value={p.service} onChange={(e) => set({ service: e.target.value as PaperService })}>
                                    {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                                </select>
                            </label>
                            <label className={LABEL}>Date on the {word.toLowerCase()}
                                <input type="date" className={INPUT} value={p.issued} onChange={(e) => set({ issued: e.target.value })} />
                            </label>
                        </div>
                    </Card>

                    <Card className="p-5">
                        <h2 className={H2}>Prepared for</h2>
                        <div className="mt-4 grid sm:grid-cols-2 gap-4">
                            <label className={LABEL}>Name
                                <input className={INPUT} value={p.client.name} onChange={(e) => setClient('name', e.target.value)} placeholder="Who it’s for" />
                            </label>
                            <label className={LABEL}>WhatsApp or email
                                <input className={INPUT} value={p.client.contact} onChange={(e) => setClient('contact', e.target.value)} placeholder="+62 812…" />
                            </label>
                            <label className={`${LABEL} sm:col-span-2`}>Event
                                <input className={INPUT} value={p.client.event} onChange={(e) => setClient('event', e.target.value)} placeholder="e.g. New Year’s Eve at the hotel" />
                            </label>
                            <label className={LABEL}>Session date
                                <input type="date" className={INPUT} value={p.sessionDay} onChange={(e) => set({ sessionDay: e.target.value })} />
                            </label>
                            <label className={LABEL}>Session time
                                <input className={INPUT} value={p.sessionTime} onChange={(e) => set({ sessionTime: e.target.value })} placeholder="18:00 - 20:00" />
                            </label>
                        </div>
                    </Card>

                    <Card className="p-5">
                        <div className="flex items-center justify-between gap-3">
                            <h2 className={H2}>Services</h2>
                            <Segmented size="sm" value={p.currency} onChange={(v) => set({ currency: v })}
                                options={[{ id: 'IDR', label: 'Rp' }, { id: 'USD', label: '$' }]} />
                        </div>
                        <div className="mt-4 hidden sm:grid grid-cols-[1fr_72px_130px_120px_20px] gap-3 text-[13.5px] font-semibold text-text-light">
                            <span>Service</span><span>Qty</span><span>Price</span><span className="text-right">Total</span><span />
                        </div>
                        <div className="mt-1.5 space-y-3">
                            {p.items.map((it, i) => (
                                <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_72px_130px_120px_20px] gap-3 items-center">
                                    <input aria-label={`Service ${i + 1}`} className={`${INPUT} col-span-2 sm:col-span-1`} value={it.service} onChange={(e) => setItem(i, { service: e.target.value })} placeholder="e.g. Event Tarot Reading" />
                                    <input aria-label={`Quantity ${i + 1}`} className={INPUT} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} placeholder="1" />
                                    <input aria-label={`Price ${i + 1}`} inputMode="decimal" className={`${INPUT} tabular-nums`}
                                        value={p.currency === 'IDR' ? plain(it.price) : it.price ? String(it.price) : ''}
                                        onChange={(e) => setItem(i, { price: amountIn(e.target.value, p.currency) })} placeholder={p.currency === 'IDR' ? '700.000' : '50'} />
                                    <span className="text-right tabular-nums text-[15px]">{money(lineTotal(it), p.currency)}</span>
                                    <button type="button" aria-label={`Remove row ${i + 1}`} disabled={p.items.length === 1}
                                        onClick={() => set({ items: p.items.filter((_, k) => k !== i) })}
                                        className="justify-self-end text-text-subtle hover:text-coral-deep disabled:invisible"><X size={16} /></button>
                                </div>
                            ))}
                        </div>
                        <div className="mt-4 pt-4 border-t border-adm-line-2 flex items-center justify-between gap-3 text-[15px]">
                            {p.items.length < 3
                                ? <button type="button" onClick={() => set({ items: [...p.items, { service: '', qty: '1', price: 0 }] })} className="inline-flex items-center gap-1 font-semibold text-lilac"><Plus size={16} />Add a row</button>
                                : <span className="text-[13px] text-text-subtle">The page has room for 3 rows.</span>}
                            <span><span className="text-text-subtle">Total </span><b className="text-[18px] tabular-nums">{money(total, p.currency)}</b></span>
                        </div>
                    </Card>

                    {p.type === 'invoice' && (
                        <Card className="p-5">
                            <h2 className={H2}>Payment</h2>
                            <div className="mt-4 grid sm:grid-cols-3 gap-4">
                                <label className={LABEL}>Already paid (DP)
                                    <input inputMode="decimal" className={`${INPUT} tabular-nums`} value={shownAmount(p.paid, p.currency)}
                                        onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder="0" />
                                </label>
                                <label className={LABEL}>Pay by
                                    <input type="date" className={INPUT} value={p.payBy} onChange={(e) => set({ payBy: e.target.value })} />
                                </label>
                                <div className={LABEL}>Still to pay
                                    <span className="py-2 text-[17px] font-bold tabular-nums">{money(owedOf(p), p.currency)}</span>
                                </div>
                            </div>
                        </Card>
                    )}

                    {p.type === 'receipt' && (
                        <Card className="p-5">
                            <h2 className={H2}>Payment received</h2>
                            <div className="mt-4 grid sm:grid-cols-2 gap-4">
                                <label className={LABEL}>Amount received
                                    <input inputMode="decimal" className={`${INPUT} tabular-nums`} value={shownAmount(p.paid, p.currency)}
                                        onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder={shownAmount(receivedOf({ ...p, paid: 0 }), p.currency) || '0'} />
                                </label>
                                <label className={LABEL}>Paid before (DP)
                                    <input inputMode="decimal" className={`${INPUT} tabular-nums`} value={shownAmount(p.paidBefore || 0, p.currency)}
                                        onChange={(e) => set({ paidBefore: amountIn(e.target.value, p.currency) })} placeholder="0" />
                                </label>
                                <label className={LABEL}>Paid on
                                    <input type="date" className={INPUT} value={p.paidOn || ''} onChange={(e) => set({ paidOn: e.target.value })} />
                                </label>
                                <label className={LABEL}>Paid by
                                    <input className={INPUT} value={p.method || ''} onChange={(e) => set({ method: e.target.value })} placeholder="e.g. Transfer BCA, QRIS" />
                                </label>
                            </div>
                            <p className="mt-4 pt-4 border-t border-adm-line-2 text-[15px] flex justify-between">
                                <span className="text-text-subtle">{receiptKind(p)} · still to pay after this</span>
                                <b className="tabular-nums">{money(owedOf(p), p.currency)}</b>
                            </p>
                        </Card>
                    )}
                </div>

                <div className="w-full xl:w-[440px] flex-none xl:sticky xl:top-6 flex flex-col gap-3">
                    <div ref={previewRef} className="rounded overflow-hidden bg-[#F6F3EE] aspect-[595/842] shadow-[0_10px_30px_rgba(37,27,58,0.22)]" role="img" aria-label={`Preview of the ${word.toLowerCase()}`} />
                    <Button className="w-full !py-3 !text-[15px]" onClick={download} disabled={!canSave}><Download size={17} />Download PDF</Button>
                    {!canSave && !busy && <p className="text-[13px] text-text-subtle text-center">Add a name and at least one service with a price.</p>}
                </div>
            </div>
        </div>
    );
};

export default PapersView;
