import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronDown, Download, Plus, Trash2, X } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button, { IconButton, SOFT_BTN, PHONE_BTN } from './ui/Button';
import { PHONE_ROW } from './ui/PhoneBar';
import EmptyState from './ui/EmptyState';
import InlineLoader from './ui/InlineLoader';
import { CONTROL, SearchInput, Select } from './ui/Field';
import { FilterBar, ViewTabs, PhoneTabs, PhoneToolbar } from './ui/Filters';
import { SortHead, useSort, compare } from './ui/SortHead';
import { PayBadge } from './lib/status';
import { takePendingPaper } from './lib/nav';
import Segmented from './ui/Segmented';
import { getAllBookings, type Booking } from '../../services/booking';
import { matchesSearch, nameOf, serviceLabel, fmtDate, fmtShort } from './lib/format';
import {
    type Paper, type Bank, type PaperType, type PaperService, SERVICES, TYPE_WORD, TYPE_COLOR, blankPaper, numberFor, totalOf, owedOf,
    receivedOf, receiptsOf, receiptKind, dueOf, leftOf, amountOf, askOf, invoiceFor, familyOf, type InvoiceAsk, lineTotal, money, longDay, todayJkt, loadPapersShared, savePaper, fromBooking, nextFrom, paperState, removePaper, drawPaper, paperPdf, fileName,
} from './lib/papers';

// Quotes & invoices (Money): the page opens on the list of papers made (quotations, invoices,
// receipts). New opens an empty one; a row opens that one. The editor has the boxes on the
// left and the page beside them, the way it will print; Download PDF saves it (it gets its
// number then) and makes the file here in the browser. From a quotation, Make invoice; from an
// invoice, Make receipt (bukti bayar). A new one being typed stays in this browser until it's saved.

const KEEP = 'mt:paper-draft:v1';
// the admin's own field and label look (as in Events and Add booking)
const INPUT = `w-full px-3 py-2 ${CONTROL}`;
const LABEL = 'flex flex-col gap-1.5 text-[12.5px] font-medium text-text-subtle';
const H2 = 'text-sm font-semibold text-text-light';
const shortDay = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const kept = (): Paper => {
    try { const p = JSON.parse(localStorage.getItem(KEEP) || 'null'); if (p?.items) return { ...blankPaper(), ...p }; } catch { /* none */ }
    return blankPaper();
};
const digits = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;
const plain = (n: number) => (n ? new Intl.NumberFormat('id-ID').format(n) : '');
const amountIn = (v: string, c: Paper['currency']) => (c === 'IDR' ? digits(v) : Number(v.replace(/[^\d.]/g, '')) || 0);
const shownAmount = (n: number, c: Paper['currency']) => (c === 'IDR' ? plain(n) : n ? String(n) : '');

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
    const [q, setQ] = useState('');
    const [newOpen, setNewOpen] = useState(false);
    const [find, setFind] = useState('');
    const [findOpen, setFindOpen] = useState(false);
    const [bookings, setBookings] = useState<Booking[] | null>(null);
    const previewRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // a paper asked for from a booking's details opens straight away
        const asked = takePendingPaper();
        if (asked) { setP(asked); setEditing(true); }
        loadPapersShared().then((r) => { setPapers(r.papers); setBank(r.bank); })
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
            drawPaper(p, no, bank, papers).then((c) => {
                if (off || !previewRef.current) return;
                c.className = 'w-full h-auto block';
                previewRef.current.replaceChildren(c);
            }).catch(() => { /* tries again on the next change */ });
        }, 300);
        return () => { off = true; window.clearTimeout(id); };
    }, [p, no, bank, editing, papers]);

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
            if (x.type === 'invoice') return invoiceFor({ ...f, issued: x.issued }, papers);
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
        const url = URL.createObjectURL(await paperPdf(x, x.no!, bank, papers));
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
        setP(nextFrom(x, papers));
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
    // sorted by a column heading (newest first to begin with)
    const [sort, onSort] = useSort<'date' | 'customer' | 'event' | 'paper' | 'amount' | 'status'>({ key: 'date', dir: 'desc' });
    const STATE_ORDER: Record<string, number> = { none: 0, unpaid: 1, dp: 2, paid: 3 };
    const sortVal = (x: Paper): string | number => sort.key === 'date' ? x.issued : sort.key === 'customer' ? x.client.name
        : sort.key === 'event' ? x.client.event
        : sort.key === 'paper' ? `${x.type} ${x.no || ''}` : sort.key === 'amount' ? amountOf(x) * (x.currency === 'USD' ? 16000 : 1)
        : STATE_ORDER[paperState(x, papers)] ?? 9;
    const shown = papers.filter((x) => (filter === 'all' || x.type === filter) && matchesSearch(q, x.client.name, x.client.event, x.client.contact, x.no))
        .sort((a, b) => compare(sortVal(a), sortVal(b), sort.dir));
    const count = (t: PaperType) => papers.filter((x) => x.type === t).length;

    // ---- the list ----------------------------------------------------------------------
    // one fact per column: Date · Paper (its number) · Customer · Event (the widest: names can be long; from lg) · Amount · Status · Action
    const COLS = 'sm:grid-cols-[5rem_13.5rem_minmax(0,1fr)_8rem_9.5rem_9rem] lg:grid-cols-[5rem_13.5rem_minmax(0,1fr)_minmax(0,1.6fr)_8rem_9.5rem_9rem]';
    /** where a paper stands: a quotation nothing; an invoice paid, DP paid or not paid; a receipt paid or DP */
    const statusOf = (x: Paper, owed: number) => {
        const st = paperState(x, papers);
        if (st === 'none') return <span className="text-[14px] text-text-subtle">—</span>;
        // partly paid: the pill, and what's still to pay under it
        return (
            <span className="flex flex-col items-start gap-0.5">
                <PayBadge paid={st === 'paid'} dp={st === 'dp'} />
                {st !== 'paid' && owed > 0 && <span className="text-[12.5px] tabular-nums text-text-subtle whitespace-nowrap">{money(owed, x.currency)} left</span>}
            </span>
        );
    };
    if (!editing) return (
        <div className="space-y-6 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[48px] max-sm:px-0 max-sm:space-y-0">
            <PageHeader title="Quotes & invoices" note="Every quotation, invoice and receipt (bukti bayar) made here. New makes one; click a row to open it again. From a quotation, Make invoice; from an invoice, Make receipt, once for each payment.">
                <div className="relative">
                    <Button onClick={() => setNewOpen((o) => !o)} aria-expanded={newOpen} aria-label="New"><Plus size={16} /><span className="max-sm:hidden inline-flex items-center gap-1.5">New<ChevronDown size={15} /></span></Button>
                    {newOpen && (
                        <>
                            <button type="button" aria-label="Close" className="fixed inset-0 z-20 cursor-default" onClick={() => setNewOpen(false)} />
                            <div role="menu" className="absolute right-0 z-30 top-full mt-1 w-52 rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-1.5">
                                {(['quotation', 'invoice', 'receipt'] as PaperType[]).map((t) => (
                                    <button key={t} type="button" role="menuitem" onClick={() => startNew(t)} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[14px] text-text-light hover:bg-adm-hover-2">
                                        <span aria-hidden className="w-2.5 h-2.5 rounded-full" style={{ background: TYPE_COLOR[t] }} />New {TYPE_WORD[t].toLowerCase()}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </PageHeader>

            {draft && (
                <button type="button" onClick={resume} className={`${SOFT_BTN} max-sm:mx-4 max-sm:my-2.5`}>
                    Continue the {TYPE_WORD[draft.type].toLowerCase()} you were typing{draft.client.name ? ` for ${draft.client.name}` : ''}
                </button>
            )}

            {/* on a phone: tabs that fit (no counts) with Search as an icon (the board 'Admin on mobile', compact) */}
            <PhoneToolbar search={{ value: q, onChange: setQ, placeholder: 'Search name' }}>
                <PhoneTabs bare label="Which papers" value={filter} onChange={setFilter} options={[
                    { id: 'all', label: 'All' }, { id: 'quotation', label: 'Quotations' }, { id: 'invoice', label: 'Invoices' }, { id: 'receipt', label: 'Receipts' },
                ]} />
            </PhoneToolbar>
            <FilterBar className="max-sm:hidden" tabs={<ViewTabs label="Which papers" value={filter} onChange={setFilter} options={[
                { id: 'all', label: 'All', count: papers.length },
                { id: 'quotation', label: 'Quotations', count: count('quotation') },
                { id: 'invoice', label: 'Invoices', count: count('invoice') },
                { id: 'receipt', label: 'Receipts', count: count('receipt') },
            ]} />}>
                <div className="w-[calc(100vw-2rem)] sm:w-64"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, event or number" /></div>
            </FilterBar>

            <div className="rounded-2xl bg-surface-1 overflow-hidden lg:flex-1 lg:flex lg:flex-col max-sm:rounded-none">
                <div className={`hidden sm:grid ${COLS} gap-x-4 px-5 py-3 text-[12.5px] font-semibold text-text-subtle border-b border-adm-line`}>
                    <SortHead label="Date" k="date" sort={sort} onSort={onSort} first="desc" /><SortHead label="Paper" k="paper" sort={sort} onSort={onSort} /><SortHead label="Customer" k="customer" sort={sort} onSort={onSort} /><SortHead label="Event" k="event" sort={sort} onSort={onSort} className="hidden lg:inline-flex" /><SortHead label="Amount" k="amount" sort={sort} onSort={onSort} first="desc" align="right" /><SortHead label="Status" k="status" sort={sort} onSort={onSort} /><span className="text-right font-semibold">Action</span>
                </div>
                {!loaded && <InlineLoader />}
                {loaded && shown.length === 0 && (
                    <div className="lg:flex-1 lg:grid lg:place-items-center">
                        {papers.length === 0
                            ? <EmptyState art="box" title="No papers yet" note="Use New to make the first quotation, invoice or receipt." />
                            : <EmptyState art="search" title={q.trim() ? `Nothing matches “${q.trim()}”` : `No ${TYPE_WORD[filter as PaperType]?.toLowerCase() ?? 'paper'}s yet`} note="Try All, or another search." />}
                    </div>
                )}
                {shown.map((x) => {
                    const owed = x.type === 'invoice' ? leftOf(x, papers) : x.type === 'receipt' ? owedOf(x) : 0;
                    const settled = x.type === 'invoice' && owed === 0 && receiptsOf(x, papers).length > 0;
                    const amount = money(amountOf(x), x.currency);
                    const paper = `${TYPE_WORD[x.type]} ${x.no}`;
                    return (
                        <React.Fragment key={x.id}>
                        {/* on a phone: the name, what it is over its date, the amount and a download icon */}
                        <div onClick={() => open(x)} className={`sm:hidden ${PHONE_ROW} border-b border-adm-line last:border-0 cursor-pointer text-[15.5px] tabular-nums`}>
                            <div className="flex-1 min-w-0">
                                <div className="flex justify-between gap-3 font-semibold text-text-light"><span className="truncate">{x.client.name || 'No name'}</span><span className="shrink-0">{fmtShort(amountOf(x), x.currency)}</span></div>
                                <div className="mt-[2px] truncate text-[14px] text-text-subtle">{TYPE_WORD[x.type]} · {longDay(x.issued)}</div>
                            </div>
                            <button type="button" aria-label={`Download ${paper}`} onClick={(e) => { e.stopPropagation(); downloadOnly(x); }}
                                className={`${PHONE_BTN} !min-w-0 w-[40px] !px-0`}><Download size={17} /></button>
                        </div>
                        <div onClick={() => open(x)}
                            className={`max-sm:hidden grid grid-cols-[minmax(0,1fr)_auto] ${COLS} gap-x-4 gap-y-1 items-center px-4 sm:px-5 py-3.5 border-b border-adm-line last:border-0 cursor-pointer transition-colors hover:bg-adm-hover`}>
                            <span className="hidden sm:block text-[14px] text-text-light tabular-nums">{shortDay(x.issued)}</span>
                            <span className="hidden sm:flex min-w-0 items-center gap-2 text-[14px] text-text-light">
                                <span aria-hidden className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: TYPE_COLOR[x.type] }} />
                                <span className="truncate tabular-nums">{paper}</span>
                            </span>
                            <span className="min-w-0 truncate text-[14px] text-text-light">{x.client.name || 'No name'}</span>
                            {/* (on a phone the amount sits beside the name) */}
                            <span className="sm:hidden text-[14px] text-right tabular-nums text-text-light whitespace-nowrap">{amount}</span>
                            <span className="hidden lg:block min-w-0 text-[14px] text-text-light leading-snug">{x.client.event || '—'}</span>
                            <span className="sm:hidden col-span-2 flex items-center gap-2 text-[12.5px] text-text-subtle min-w-0">
                                <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: TYPE_COLOR[x.type] }} />
                                <span className="truncate">{[paper, shortDay(x.issued), owed > 0 ? `${money(owed, x.currency)} to pay` : ''].filter(Boolean).join(' · ')}</span>
                            </span>
                            <span className="hidden sm:block text-[14px] text-right tabular-nums text-text-light whitespace-nowrap">{amount}</span>
                            <span className="hidden sm:block">{statusOf(x, owed)}</span>
                            <span className="col-span-2 sm:col-span-1 mt-1.5 sm:mt-0 flex items-center sm:justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                {x.type === 'quotation' && <button type="button" className={SOFT_BTN} onClick={() => makeFrom(x)}>Make invoice</button>}
                                {x.type === 'invoice' && !settled && <button type="button" className={SOFT_BTN} onClick={() => makeFrom(x)}>Make receipt</button>}
                                {(x.type === 'receipt' || settled) && <button type="button" className={SOFT_BTN} onClick={() => downloadOnly(x)}><Download size={14} />Download</button>}
                                <IconButton onClick={() => remove(x)} aria-label={`Remove ${x.no}`} title="Remove"><Trash2 size={15} /></IconButton>
                            </span>
                        </div>
                        </React.Fragment>
                    );
                })}
            </div>
        </div>
    );

    // ---- the editor --------------------------------------------------------------------
    return (
        <div className="pt-20 lg:pt-8 max-sm:pt-[38px] p-4 md:px-8 pb-16">
            <button type="button" onClick={back} className="mb-3 inline-flex items-center gap-1 text-[14px] font-semibold text-text-subtle hover:text-lilac"><ChevronLeft size={16} />All papers</button>
            <PageHeader title={p.id ? `${word} ${p.no}` : `New ${word.toLowerCase()}`} note="Fill in the client and up to 3 services. The number is made for you (service letter, session day, count). Download PDF saves it to the list and makes the file." />

            <div className="mt-6 flex flex-col xl:flex-row gap-8 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                    <Card className="p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            {p.id ? <span className="text-sm font-semibold text-text-light">{word}</span> : (
                                <Segmented value={p.type} onChange={(v) => (v === 'invoice' ? setP(invoiceFor({ ...p, type: v }, papers)) : set({ type: v, ...(v === 'receipt' ? { paidOn: p.paidOn || todayJkt(), paidBefore: p.paidBefore || 0, method: p.method || '' } : {}) }))}
                                    options={[{ id: 'quotation', label: 'Quotation' }, { id: 'invoice', label: 'Invoice' }, { id: 'receipt', label: 'Receipt' }]} />
                            )}
                            <span className="text-sm text-text-subtle">{word} no. <b className="text-text-light tabular-nums">{no}</b></span>
                        </div>
                        <div className="relative">
                            <SearchInput aria-label="Fill from a booking" value={find} placeholder="Fill from a booking: search a name, number or booking code…"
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
                                <Select className="w-full" value={p.service} onChange={(e) => set({ service: e.target.value as PaperService })}>
                                    {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                                </Select>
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
                        <div className="mt-4 hidden sm:grid grid-cols-[1fr_72px_130px_120px_20px] gap-3 text-[12.5px] font-medium text-text-subtle">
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
                                    <span className="text-right tabular-nums text-sm text-text-light">{money(lineTotal(it), p.currency)}</span>
                                    <button type="button" aria-label={`Remove row ${i + 1}`} disabled={p.items.length === 1}
                                        onClick={() => set({ items: p.items.filter((_, k) => k !== i) })}
                                        className="justify-self-end text-text-subtle hover:text-coral-deep disabled:invisible"><X size={16} /></button>
                                </div>
                            ))}
                        </div>
                        <div className="mt-4 pt-4 border-t border-adm-line flex items-center justify-between gap-3 text-sm">
                            {p.items.length < 3
                                ? <button type="button" onClick={() => set({ items: [...p.items, { service: '', qty: '1', price: 0 }] })} className="inline-flex items-center gap-1 font-semibold text-lilac"><Plus size={16} />Add a row</button>
                                : <span className="text-[13px] text-text-subtle">The page has room for 3 rows.</span>}
                            <span><span className="text-text-subtle">Total </span><b className="text-[16px] tabular-nums text-text-light">{money(total, p.currency)}</b></span>
                        </div>
                    </Card>

                    {p.type === 'invoice' && <InvoicePayment p={p} papers={papers} set={set} />}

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
                            <p className="mt-4 pt-4 border-t border-adm-line text-sm flex justify-between">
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

/** an invoice's payment (the board 'Down payment invoice, step by step'): first what it asks for,
 *  then the amount follows; paid so far comes from the booking and its receipts */
const InvoicePayment: React.FC<{ p: Paper; papers: Paper[]; set: (patch: Partial<Paper>) => void }> = ({ p, papers, set }) => {
    const ask = askOf(p), total = totalOf(p), paid = p.paid || 0, due = dueOf(p);
    const after = Math.max(0, total - paid - due);
    const pct = p.dpPct ?? 50;
    // once there are receipts, paid so far is theirs and can't be typed over
    const fromReceipts = familyOf(p, papers).some((x) => x.type === 'receipt' && x.id !== p.id);
    const row = 'flex items-center justify-between gap-3';
    const pick = (v: InvoiceAsk) => set({ ask: v, ...(v === 'dp' && p.dpPct === undefined ? { dpPct: 50 } : {}), ...(v === 'final' && !p.payBy ? { payBy: p.sessionDay } : {}) });
    return (
        <Card className="p-5">
            <h2 className={H2}>This invoice asks for</h2>
            <Segmented className="mt-3" value={ask} onChange={pick}
                options={[{ id: 'dp', label: 'Down payment' }, { id: 'final', label: 'Final payment' }, { id: 'full', label: 'Full amount' }]} />
            <div className="mt-4 grid sm:grid-cols-3 gap-4">
                {ask === 'dp' && (
                    <label className={LABEL}>Down payment
                        <Select className="w-full" value={String(pct)} onChange={(e) => { const v = Number(e.target.value); set({ dpPct: v, due: v ? 0 : due }); }}>
                            <option value="50">50%</option><option value="30">30%</option><option value="0">Other amount</option>
                        </Select>
                    </label>
                )}
                {ask === 'dp' && pct === 0 ? (
                    <label className={LABEL}>Amount to pay now
                        <input inputMode="decimal" className={`${INPUT} tabular-nums`} value={shownAmount(p.due || 0, p.currency)}
                            onChange={(e) => set({ due: amountIn(e.target.value, p.currency) })} placeholder="0" />
                    </label>
                ) : (
                    <div className={LABEL}>{ask === 'final' ? 'Final payment to pay' : 'Amount to pay now'}
                        <span className="py-2 text-[15px] font-semibold tabular-nums text-text-light">{money(due, p.currency)}</span>
                    </div>
                )}
                <label className={LABEL}>Pay by
                    <input type="date" className={INPUT} value={p.payBy} onChange={(e) => set({ payBy: e.target.value })} />
                </label>
            </div>
            <div className="mt-4 pt-4 border-t border-adm-line space-y-2 text-sm tabular-nums">
                <p className={row}><span className="text-text-subtle">Order total{p.bookingId ? ', from the booking' : ''}</span><span className="text-text-light">{money(total, p.currency)}</span></p>
                <div className={row}>
                    <span className="text-text-subtle">Paid so far{fromReceipts ? ', from the receipts' : ''}</span>
                    {fromReceipts ? <span className="text-text-light">{money(paid, p.currency)}</span> : (
                        <input aria-label="Paid so far" inputMode="decimal" className={`w-36 px-3 py-1.5 text-right ${CONTROL}`} value={shownAmount(paid, p.currency)}
                            onChange={(e) => set({ paid: amountIn(e.target.value, p.currency) })} placeholder="0" />
                    )}
                </div>
                <p className={row}><span className="text-text-subtle">Left after this payment</span><b className="text-text-light">{money(after, p.currency)}</b></p>
            </div>
        </Card>
    );
};

export default PapersView;
