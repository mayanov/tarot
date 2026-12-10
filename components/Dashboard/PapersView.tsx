import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, X } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import Segmented from './ui/Segmented';
import { getAllBookings, type Booking } from '../../services/booking';
import { amountForBooking, matchesSearch, nameOf, serviceLabel, serviceTitle, fmtDate } from './lib/format';
import {
    type Paper, type Bank, type PaperType, type PaperService, SERVICES, blankPaper, numberFor, totalOf, owedOf, lineTotal,
    money, longDay, loadPapers, savePaper, removePaper, saveBank, drawPaper, paperPdf, fileName,
} from './lib/papers';

// Quotes & invoices (Money): one paper at a time, its boxes on the left and the page beside
// them, the way it will print. Download PDF saves it (it gets its number then) and makes the
// file here in the browser. Under the page, the ones made lately: open one again, or make
// the invoice for a quotation. What's being typed stays in this browser until "Start a new one".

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

const PapersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [p, setP] = useState<Paper>(kept);
    const [papers, setPapers] = useState<Paper[]>([]);
    const [bank, setBank] = useState<Bank | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [bankOpen, setBankOpen] = useState(false);
    const [bankDraft, setBankDraft] = useState<Bank>({ name: 'BCA', account: '', holder: '' });
    const [find, setFind] = useState('');
    const [findOpen, setFindOpen] = useState(false);
    const [bookings, setBookings] = useState<Booking[] | null>(null);
    const previewRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        loadPapers().then((r) => { setPapers(r.papers); setBank(r.bank); if (r.bank) setBankDraft(r.bank); })
            .catch((e) => showToast(e.message, 'error'))
            .finally(() => setLoaded(true));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { localStorage.setItem(KEEP, JSON.stringify(p)); }, [p]);

    const no = useMemo(() => numberFor(p, papers), [p, papers]);
    const set = (patch: Partial<Paper>) => setP((x) => ({ ...x, ...patch }));
    const setClient = (k: keyof Paper['client'], v: string) => setP((x) => ({ ...x, client: { ...x.client, [k]: v } }));
    const setItem = (i: number, patch: Partial<Paper['items'][number]>) => setP((x) => ({ ...x, items: x.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) }));

    // the page, redrawn a moment after typing stops
    useEffect(() => {
        let off = false;
        const id = window.setTimeout(() => {
            drawPaper(p, no, bank).then((c) => {
                if (off || !previewRef.current) return;
                c.className = 'w-full h-auto block';
                previewRef.current.replaceChildren(c);
            }).catch(() => { /* tries again on the next change */ });
        }, 300);
        return () => { off = true; window.clearTimeout(id); };
    }, [p, no, bank]);

    // the bookings, only once the search is used (the admin's own copy: no extra reads)
    const openFind = () => {
        setFindOpen(true);
        if (!bookings) getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 120_000 })
            .then((all) => setBookings(all.filter((b) => b.status !== 'cancelled' && b.source !== 'import')))
            .catch(() => setBookings([]));
    };
    const found = useMemo(() => (bookings || []).filter((b) => matchesSearch(find, b.name, b.contact, b.ref, b.serviceName)).slice(0, 8), [bookings, find]);
    const pick = (b: Booking) => {
        setP((x) => ({ ...fromBooking(b, x.type), issued: x.issued }));
        setFind(''); setFindOpen(false);
        showToast(`Filled from ${nameOf(b)}’s booking.`, 'success');
    };

    const total = totalOf(p);
    const canSave = !!p.client.name.trim() && p.items.some((it) => it.service.trim() && it.price > 0) && !busy;

    const download = async () => {
        if (!bank?.account && !window.confirm('Your bank details aren’t set yet, so Pay to will be empty. Make it anyway?')) return;
        setBusy(true);
        try {
            const saved = await savePaper(p);
            setPapers((all) => [saved, ...all.filter((x) => x.id !== saved.id)]);
            setP(saved);
            const url = URL.createObjectURL(await paperPdf(saved, saved.no!, bank));
            const a = Object.assign(document.createElement('a'), { href: url, download: fileName(saved, saved.no!) });
            document.body.appendChild(a); a.click(); a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
            showToast(`${saved.type === 'invoice' ? 'Invoice' : 'Quotation'} ${saved.no} saved and downloaded.`, 'success');
        } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };

    const startOver = () => {
        if ((p.client.name || p.items.some((it) => it.service)) && !p.id && !window.confirm('Start a new one? What’s typed here will be cleared.')) return;
        setP(blankPaper(p.type));
    };
    const open = (x: Paper) => { setP(x); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    const toInvoice = (q: Paper) => {
        const { id: _i, no: _n, createdAt: _c, updatedAt: _u, ...rest } = q;
        setP({ ...rest, type: 'invoice', issued: blankPaper().issued, fromId: q.id, paid: 0, payBy: '' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const remove = async (x: Paper) => {
        if (!window.confirm(`Remove ${x.type} ${x.no} for ${x.client.name || 'no name'} from the list? Its number won’t be given out again unless it’s the last one.`)) return;
        try {
            await removePaper(x.id!);
            setPapers((all) => all.filter((y) => y.id !== x.id));
            if (p.id === x.id) setP(blankPaper(p.type));
        } catch (e) { showToast(e instanceof Error ? e.message : 'Couldn’t remove it.', 'error'); }
    };
    const keepBank = async () => {
        try { setBank(await saveBank(bankDraft)); setBankOpen(false); showToast('Bank details saved.', 'success'); }
        catch (e) { showToast(e instanceof Error ? e.message : 'Couldn’t save.', 'error'); }
    };

    const typeWord = p.type === 'invoice' ? 'Invoice' : 'Quotation';

    return (
        <div className="pt-20 lg:pt-8 p-4 md:px-8 pb-16">
            <PageHeader title="Quotes & invoices" note="Fill in the client and up to 3 services. The number is made for you (service letter, session day, count). Download PDF saves it to the list below the page.">
                <Button variant="ghost" onClick={startOver}>Start a new one</Button>
            </PageHeader>

            <div className="mt-6 flex flex-col xl:flex-row gap-8 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                    <Card className="p-5">
                        <div className="flex flex-wrap gap-4 items-end">
                            <div className={LABEL}>Paper
                                <Segmented value={p.type} onChange={(v) => set({ type: v })}
                                    options={[{ id: 'quotation', label: 'Quotation' }, { id: 'invoice', label: 'Invoice' }]} />
                            </div>
                            <label className={`${LABEL} w-44`}>Service
                                <select className={INPUT} value={p.service} onChange={(e) => set({ service: e.target.value as PaperService })}>
                                    {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.letter})</option>)}
                                </select>
                            </label>
                            <div className={`${LABEL} w-36`}>{typeWord} number
                                <span className="rounded-lg bg-adm-hover-2 px-3 py-2 text-[15px] font-normal tabular-nums">{no}</span>
                            </div>
                            <label className={`${LABEL} w-40`}>Date
                                <input type="date" className={INPUT} value={p.issued} onChange={(e) => set({ issued: e.target.value })} />
                            </label>
                        </div>
                        <div className="relative mt-4">
                            <label className={LABEL}>Fill from a booking
                                <input className={INPUT} value={find} placeholder="Search a name, number or booking code…"
                                    onFocus={openFind} onChange={(e) => { setFind(e.target.value); setFindOpen(true); }}
                                    onBlur={() => window.setTimeout(() => setFindOpen(false), 200)} />
                            </label>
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
                    </Card>

                    <Card className="p-5">
                        <h2 className={H2}>Prepared for</h2>
                        <div className="mt-3 grid sm:grid-cols-2 gap-4">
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
                        <div className="flex items-baseline justify-between gap-3">
                            <h2 className={H2}>Services</h2>
                            <Segmented size="sm" value={p.currency} onChange={(v) => set({ currency: v })}
                                options={[{ id: 'IDR', label: 'Rupiah' }, { id: 'USD', label: 'Dollars' }]} />
                        </div>
                        <div className="mt-3 hidden sm:grid grid-cols-[1fr_90px_140px_130px_28px] gap-3 text-[13px] font-semibold text-text-subtle">
                            <span>Service</span><span>Qty</span><span>Price ({p.currency === 'IDR' ? 'Rp' : '$'})</span><span className="text-right">Total</span><span />
                        </div>
                        <div className="mt-2 space-y-3">
                            {p.items.map((it, i) => (
                                <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_90px_140px_130px_28px] gap-3 items-center">
                                    <input aria-label={`Service ${i + 1}`} className={`${INPUT} col-span-2 sm:col-span-1`} value={it.service} onChange={(e) => setItem(i, { service: e.target.value })} placeholder="e.g. Event Tarot Reading" />
                                    <input aria-label={`Quantity ${i + 1}`} className={INPUT} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} placeholder="2 hrs" />
                                    <input aria-label={`Price ${i + 1}`} inputMode="decimal" className={`${INPUT} tabular-nums`}
                                        value={p.currency === 'IDR' ? plain(it.price) : it.price ? String(it.price) : ''}
                                        onChange={(e) => setItem(i, { price: p.currency === 'IDR' ? digits(e.target.value) : Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} placeholder="700.000" />
                                    <span className="text-right tabular-nums text-[15px]">{money(lineTotal(it), p.currency)}</span>
                                    <button type="button" aria-label={`Remove row ${i + 1}`} disabled={p.items.length === 1}
                                        onClick={() => set({ items: p.items.filter((_, k) => k !== i) })}
                                        className="justify-self-end text-text-subtle hover:text-coral-deep disabled:opacity-0"><X size={16} /></button>
                                </div>
                            ))}
                        </div>
                        <div className="mt-4 flex items-center justify-between gap-3 text-[15px]">
                            {p.items.length < 3
                                ? <button type="button" onClick={() => set({ items: [...p.items, { service: '', qty: '1', price: 0 }] })} className="inline-flex items-center gap-1 font-semibold text-lilac"><Plus size={16} />Add a row</button>
                                : <span className="text-[13px] text-text-subtle">The page has room for 3 rows.</span>}
                            <span><span className="text-text-subtle">Total </span><b className="text-[17px] tabular-nums">{money(total, p.currency)}</b></span>
                        </div>
                    </Card>

                    {p.type === 'invoice' && (
                        <Card className="p-5">
                            <h2 className={H2}>Payment</h2>
                            <div className="mt-3 grid sm:grid-cols-3 gap-4">
                                <label className={LABEL}>Already paid (DP)
                                    <input inputMode="decimal" className={`${INPUT} tabular-nums`} value={p.currency === 'IDR' ? plain(p.paid) : p.paid ? String(p.paid) : ''}
                                        onChange={(e) => set({ paid: p.currency === 'IDR' ? digits(e.target.value) : Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} placeholder="0" />
                                </label>
                                <div className={LABEL}>Still to pay
                                    <span className="py-2 text-[16px] font-bold text-lilac tabular-nums">{money(owedOf(p), p.currency)}</span>
                                </div>
                                <label className={LABEL}>Pay by
                                    <input type="date" className={INPUT} value={p.payBy} onChange={(e) => set({ payBy: e.target.value })} />
                                </label>
                            </div>
                        </Card>
                    )}
                </div>

                <div className="w-full xl:w-[340px] flex-none space-y-4 xl:sticky xl:top-6">
                    <div ref={previewRef} className="rounded shadow-[0_10px_30px_rgba(37,27,58,0.22)] bg-[#F6F3EE] aspect-[595/842] overflow-hidden" role="img" aria-label={`Preview of the ${typeWord.toLowerCase()}`} />
                    <Button className="w-full !py-3 !text-[15px]" onClick={download} disabled={!canSave}><Download size={17} />Download PDF</Button>
                    {!canSave && !busy && <p className="text-[13px] text-text-subtle text-center">Add a name and at least one service with a price.</p>}

                    <div className="text-[13.5px]">
                        {!bankOpen ? (
                            <div className="flex justify-between gap-2">
                                <span className="text-text-subtle">{bank?.account ? `Pay to: ${bank.name} ${bank.account}` : 'Bank details not set yet'}</span>
                                <button type="button" className="font-semibold text-lilac" onClick={() => setBankOpen(true)}>{bank?.account ? 'Change' : 'Add them'}</button>
                            </div>
                        ) : (
                            <Card className="p-4 space-y-3">
                                <label className={LABEL}>Bank<input className={INPUT} value={bankDraft.name} onChange={(e) => setBankDraft({ ...bankDraft, name: e.target.value })} /></label>
                                <label className={LABEL}>Account number<input className={INPUT} value={bankDraft.account} onChange={(e) => setBankDraft({ ...bankDraft, account: e.target.value })} /></label>
                                <label className={LABEL}>Account holder<input className={INPUT} value={bankDraft.holder} onChange={(e) => setBankDraft({ ...bankDraft, holder: e.target.value })} /></label>
                                <div className="flex gap-2 justify-end"><Button variant="ghost" size="sm" onClick={() => setBankOpen(false)}>Cancel</Button><Button size="sm" onClick={keepBank}>Save</Button></div>
                            </Card>
                        )}
                    </div>

                    <div>
                        <h3 className="text-[14px] font-semibold">Made lately</h3>
                        {!loaded ? <p className="mt-2 text-[13.5px] text-text-subtle">Loading…</p>
                            : papers.length === 0 ? <p className="mt-2 text-[13.5px] text-text-subtle">Nothing yet. Each one you download is kept here.</p>
                            : (
                                <ul className="mt-2 divide-y divide-adm-line-2">
                                    {papers.slice(0, 12).map((x) => (
                                        <li key={x.id} className={`py-2.5 text-[13.5px] ${p.id === x.id ? 'font-semibold' : ''}`}>
                                            <div className="flex items-center justify-between gap-2">
                                                <button type="button" onClick={() => open(x)} className="min-w-0 flex items-center gap-2 text-left hover:text-lilac">
                                                    <span aria-hidden className={`h-2 w-2 rounded-full flex-none ${x.type === 'invoice' ? 'bg-lilac' : 'bg-[#D9A15B]'}`} />
                                                    <span className="truncate">{x.type === 'invoice' ? 'Invoice' : 'Quotation'} · {x.client.name || 'no name'}</span>
                                                </button>
                                                <span className="text-text-subtle tabular-nums whitespace-nowrap">{x.no}</span>
                                            </div>
                                            <div className="mt-0.5 pl-4 flex items-center justify-between gap-2 text-[12.5px] text-text-subtle font-normal">
                                                <span>{money(totalOf(x), x.currency)} · {longDay(x.issued)}</span>
                                                <span className="flex gap-3">
                                                    {x.type === 'quotation' && <button type="button" className="font-semibold text-lilac" onClick={() => toInvoice(x)}>Make invoice</button>}
                                                    <button type="button" className="hover:text-coral-deep" onClick={() => remove(x)} aria-label={`Remove ${x.no}`}>Remove</button>
                                                </span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PapersView;
