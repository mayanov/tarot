import React, { useEffect, useMemo, useRef, useState } from 'react';
import EmptyState from './ui/EmptyState';
import { RefreshCcw, Check, Plus } from 'lucide-react';
import { getAllBookings, updatePaymentStatus, Booking, BOOKINGS_CHANGED } from '../../services/booking';
import { InlineLoader } from './ui/InlineLoader';
import { amountForBooking as amountOf, paymentParts, matchesSearch, fmtMoney, fmtShort, serviceLabel, serviceTitle, nameOf, serviceGroup, subServiceOf, ALL_SERVICES, sayDate } from './lib/format';
import BookingsView, { AskToPay, AddBookingModal } from './BookingsView';
import WaConfirmButton from './WaConfirmButton';
import EmailConfirmButton from './EmailConfirmButton';
import { PayBadge, StatusBadge } from './lib/status';
import { SortHead, useSort, compare } from './ui/SortHead';
import Button, { IconButton, SOFT_BTN, PHONE_BTN } from './ui/Button';
import { colorFor } from './lib/serviceColor';
import { SearchInput } from './ui/Field';
import { FilterBar, FilterMenu, MenuHead, MenuDivider, MenuOption, ClearFilters, MenuDate, PhoneFilter, PhoneFilterGroup, PhoneChip, PhoneSelect, PhoneToolbar } from './ui/Filters';
import { PhoneBar, PHONE_BAND, PHONE_ROW } from './ui/PhoneBar';
import DateRangeMenu, { monthStartISO as monthStart, dateRangeLabel, quickRangeOf, QUICK_RANGES } from './ui/DateRangeMenu';

// the dates the phone's filter sheet offers as chips (the board 'Admin on mobile')
const PHONE_DATES = (['This month', 'Last month', 'Last 30 days', 'Any date'] as const).map((l): [string, () => [string, string]] => [l, QUICK_RANGES.find((q) => q.label === l)!.range]);

type Market = 'ID' | 'Global';
type Cur = 'IDR' | 'USD';
// the day an order came in, in Jakarta time ('YYYY-MM-DD'; '' when unknown)
const jktDay = (iso?: string) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? new Date(t + 7 * 3600e3).toISOString().slice(0, 10) : ''; };
// newest first: by the day it came in (Jakarta), then on the same day by its booking number,
// highest first (the number only goes up: N-2158 was added after N-2157)
const refNo = (b: Booking) => Number((b.ref || '').match(/(\d+)$/)?.[1] || 0);
const newestFirst = (a: Booking, b: Booking) => jktDay(b.createdAt).localeCompare(jktDay(a.createdAt)) || refNo(b) - refNo(a);

const marketOf = (b: Booking): Market => (b.market === 'ID' ? 'ID' : 'Global');

const PAY = { all: 'All payments', paid: 'Paid', unpaid: 'Not paid' } as const;
const WHERE = { all: 'Anywhere', ID: 'Indonesia', Global: 'Global' } as const;
const SOURCE = { all: 'Any way', booking: 'Booked on the site', manual: 'Added by hand' } as const;
const SalesView: React.FC = () => {
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [showAdd, setShowAdd] = useState(false);
    const [added, setAdded] = useState('');
    useEffect(() => { if (!added) return; const t = setTimeout(() => setAdded(''), 3500); return () => clearTimeout(t); }, [added]);
    const [error, setError] = useState('');
    const [q, setQ] = useState('');
    const [payFilter, setPayFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
    const [serviceFilter, setServiceFilter] = useState<string>('all');
    const [subFilter, setSubFilter] = useState<string>('all');
    const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'booking'>('all');
    // opens on this month (from the 1st, to today); "Any date" shows everything
    const [dateFrom, setDateFrom] = useState<string>(monthStart);
    // the phone's filter sheet: its own two dates are showing
    const [pickDates, setPickDates] = useState(false);
    const [dateTo, setDateTo] = useState<string>('');
    // the booking whose details are open (the same popup as Orders and Schedule)
    const [openId, setOpenId] = useState<string | null>(null);
    const [savingId, setSavingId] = useState<string | null>(null);
    // every order in one list; narrowed to one market by its filter. Rupiah and dollars
    // are still never added together: each total has a line per currency
    const [market, setMarket] = useState<Market | 'all'>('all');

    const load = async () => {
        setLoading(true);
        setError('');
        try {
            const token = localStorage.getItem('authToken') || undefined;
            // only the range picked (from its first day; All time loads everything)
            setBookings(await getAllBookings(token, dateFrom ? { since: dateFrom } : {}));
        } catch (e) {
            setError('Failed to load orders.');
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => { load(); }, [dateFrom]); // eslint-disable-line react-hooks/exhaustive-deps
    // the background sync changed something (a move in Google Calendar, an unpaid booking
    // cancelled): load again, quietly
    const loadRef = useRef(load);
    loadRef.current = load;
    useEffect(() => {
        const again = () => { loadRef.current(); };
        window.addEventListener(BOOKINGS_CHANGED, again);
        return () => window.removeEventListener(BOOKINGS_CHANGED, again);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // This market's orders except cancelled — newest booking date first (API already sorts desc).
    const live = useMemo(() => bookings.filter((b) => b.status !== 'cancelled'), [bookings]);
    const orders = useMemo(() => (market === 'all' ? live : live.filter((b) => marketOf(b) === market)), [live, market]);
    // the currencies on show: both for all markets
    const curs: Cur[] = market === 'ID' ? ['IDR'] : market === 'Global' ? ['USD'] : ['IDR', 'USD'];

    // Every service on offer, as the table's Service column names them (3-Card and 5-Card
    // are both Email), each with its sub-services, and how many orders each has: the
    // ones with none yet are still listed, greyed, so the menu always shows them all.
    const serviceOptions = useMemo(() => {
        const map = new Map<string, Map<string, number>>();
        const count = new Map<string, number>();
        ALL_SERVICES.forEach(({ name, subs }) => map.set(name, new Map(subs.map((x) => [x, 0]))));
        orders.forEach((b) => {
            const s = serviceGroup(b);
            if (!map.has(s)) map.set(s, new Map());
            count.set(s, (count.get(s) || 0) + 1);
            const sub = subServiceOf(b);
            if (sub) map.get(s)!.set(sub, (map.get(s)!.get(sub) || 0) + 1);
        });
        const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
        // lengths in time order ("30 min" before "1 h"), anything else by name
        const mins = (x: string) => { const m = /^(\d+(?:[.,]\d+)?)\s*(min|h|jam|menit)\b/i.exec(x); return m ? parseFloat(m[1].replace(',', '.')) * (/^(h|jam)$/i.test(m[2]) ? 60 : 1) : null; };
        const bySub = (a: { name: string }, b: { name: string }) => {
            const x = mins(a.name), y = mins(b.name);
            return x != null && y != null ? x - y : byName(a.name, b.name);
        };
        return Array.from(map, ([name, subs]) => ({
            name,
            count: count.get(name) || 0,
            subs: Array.from(subs, ([sub, n]) => ({ name: sub, count: n })).sort(bySub),
        })).sort((a, b) => byName(a.name, b.name));
    }, [orders]);

    // The orders the filters pick, all but paid-or-not: the money summary splits these into
    // paid and unpaid, so it always speaks for what the filters are set to.
    const scoped = useMemo(() => {
        const needle = q.trim().toLowerCase();

        return orders.filter((b) => {
            if (serviceFilter !== 'all' && serviceGroup(b) !== serviceFilter) return false;
            if (subFilter !== 'all' && subServiceOf(b) !== subFilter) return false;
            if (sourceFilter !== 'all' && (b.source === 'manual' || b.source === 'import' ? 'manual' : 'booking') !== sourceFilter) return false;
            if (dateFrom || dateTo) {
                // (the day it came in, in Jakarta time)
                const day = jktDay(b.createdAt);
                if (!day) return false;
                if (dateFrom && day < dateFrom) return false;
                if (dateTo && day > dateTo) return false;
            }
            return !needle || matchesSearch(needle, b.name, b.serviceName, serviceLabel(b), b.contact, b.ref, b.adminNote);
        }).sort(newestFirst);
    }, [orders, q, serviceFilter, subFilter, sourceFilter, dateFrom, dateTo]);
    const filtered = useMemo(() => (payFilter === 'all' ? scoped : scoped.filter((b) => (b.paymentStatus || 'unpaid') === payFilter)), [scoped, payFilter]);

    // Paid vs still owed, per currency, for the orders the filters pick.
    const totals = useMemo(() => {
        const t = { paidCount: 0, unpaidCount: 0, paid: { IDR: 0, USD: 0 } as Record<Cur, number>, unpaid: { IDR: 0, USD: 0 } as Record<Cur, number> };
        scoped.forEach((b) => {
            const paid = b.paymentStatus === 'paid';
            paid ? t.paidCount++ : t.unpaidCount++;
            // (an event's DP is money in, its rest still owed)
            paymentParts(b).forEach((p) => { (p.paid ? t.paid : t.unpaid)[p.currency as Cur] += p.amount; });
        });
        return t;
    }, [scoped]);
    const activeFilters = (market !== 'all' ? 1 : 0) + (payFilter !== 'all' ? 1 : 0) + (serviceFilter !== 'all' ? 1 : 0)
        + (sourceFilter !== 'all' ? 1 : 0)
        + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);

    const thisMonth = dateFrom === monthStart() && !dateTo;

    const togglePaid = async (b: Booking) => {
        const next = b.paymentStatus === 'paid' ? 'unpaid' : 'paid';
        setSavingId(b.id);
        setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, paymentStatus: next } : x))); // optimistic
        try {
            const token = localStorage.getItem('authToken') || undefined;
            // the server's copy: marking a session paid also confirms it and sends its invite
            const saved = await updatePaymentStatus(b.id, next, token);
            setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, ...saved } : x)));
        } catch (e) {
            setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, paymentStatus: b.paymentStatus } : x))); // revert
            setError('Could not update payment. Try again.');
        } finally {
            setSavingId(null);
        }
    };

    // newest first, under a heading per month; the day alone in the row ("6 Nov")
    const monthOf = (b: Booking) => jktDay(b.createdAt).slice(0, 7);
    const monthName = (ym: string) => (ym ? new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'No date');
    const dayOf = (iso?: string) => {
        const day = jktDay(iso); // (in Jakarta time)
        if (!day) return '—';
        const [y, m, d] = day.split('-').map(Number);
        return sayDate(new Date(y, m - 1, d), { day: 'numeric', month: 'short', year: '2-digit' });
    };

    // the not-paid ones first (they're what needs doing), then the rest by month
    const unpaidRows = filtered.filter((b) => b.paymentStatus !== 'paid');
    const paidRows = filtered.filter((b) => b.paymentStatus === 'paid');
    const markWa = (id: string) => (f: string, at: string) => setBookings((prev) => prev.map((x) => (x.id === id ? { ...x, [f]: at } : x)));
    const unpaidAll = totals.unpaidCount;
    // The money at a glance, as a small table: what's paid, what's unpaid and both together
    // down the side, rupiah and dollars side by side across (never added together; with a
    // market picked, just its own), then how many orders. Amounts sit right-aligned in
    // their columns so they read straight down; a zero stays grey.
    const summary = [
        { id: 'paid', label: 'Paid', money: totals.paid, count: totals.paidCount },
        { id: 'unpaid', label: 'Not paid', money: totals.unpaid, count: totals.unpaidCount },
        { id: 'all', label: 'Total', money: { IDR: totals.paid.IDR + totals.unpaid.IDR, USD: totals.paid.USD + totals.unpaid.USD } as Record<Cur, number>, count: scoped.length },
    ];
    // what the summary covers, in words: "All time", or "01 Nov – 30 Nov · Email · 3-Card Spread"
    const scopeWords = [
        dateFrom || dateTo ? dateRangeLabel(dateFrom, dateTo) : 'All time',
        market !== 'all' ? WHERE[market] : '',
        sourceFilter !== 'all' ? SOURCE[sourceFilter] : '',
        serviceFilter !== 'all' ? serviceFilter : '',
        subFilter !== 'all' ? subFilter : '',
        q.trim() ? `“${q.trim()}”` : '',
    ].filter(Boolean).join(' · ');
    // on a phone: the summary's heading is the month itself when it's this month ("December 2026")
    const phoneScope = thisMonth && market === 'all' && sourceFilter === 'all' && serviceFilter === 'all' && !q.trim()
        ? new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : scopeWords;
    const phoneActive = payFilter !== 'all' || market !== 'all' || sourceFilter !== 'all' || serviceFilter !== 'all' || subFilter !== 'all' || !thisMonth;
    const clearAll = () => { setPayFilter('all'); setMarket('all'); setServiceFilter('all'); setSubFilter('all'); setSourceFilter('all'); setDateFrom(monthStart()); setDateTo(''); setPickDates(false); };
    // Sorting by a column heading. Newest first is the usual view: not paid at the top, then
    // month by month. Any other order is one plain list.
    type SKey = 'date' | 'ref' | 'customer' | 'service' | 'amount' | 'payment' | 'booking';
    const [sort, onSort] = useSort<SKey>({ key: 'date', dir: 'desc' });
    const grouped = sort.key === 'date' && sort.dir === 'desc';
    const BOOK_ORDER = { pending: 0, confirmed: 1, done: 2, cancelled: 3 } as const;
    const sortedRows = useMemo(() => {
        const val = (b: Booking): string | number => sort.key === 'date' ? jktDay(b.createdAt) : sort.key === 'ref' ? b.ref || ''
            : sort.key === 'customer' ? nameOf(b)
            : sort.key === 'service' ? `${serviceGroup(b)} ${subServiceOf(b) || ''}`
            // (dollars counted at about Rp 16.000, only to put them in order with the rupiah)
            : sort.key === 'amount' ? ((a) => (a ? a.amount * (a.currency === 'USD' ? 16000 : 1) : -1))(amountOf(b))
            : sort.key === 'payment' ? (b.paymentStatus === 'paid' ? 2 : b.deposit ? 1 : 0)
            : BOOK_ORDER[b.status] ?? 9;
        // (the same date: the one added later goes first, or last when oldest first)
        return [...filtered].sort((a, b) => compare(val(a), val(b), sort.dir) || (sort.key === 'date' && sort.dir === 'asc' ? -newestFirst(a, b) : newestFirst(a, b)));
    }, [filtered, sort]); // eslint-disable-line react-hooks/exhaustive-deps

    // The one thing to do for an order, from both its statuses:
    //  not paid → ask to pay, mark paid · done → nothing · a session that's over → nothing ·
    //  paid and still to come → send the confirmation (WhatsApp in Indonesia, email abroad),
    //  or, once it's sent, when it went out
    const actionOf = (b: Booking): React.ReactNode => {
        if (b.paymentStatus !== 'paid') return <>
            <AskToPay iconOnly b={b} onSent={markWa(b.id)} onNote={() => {}} />
            <button type="button" onClick={() => togglePaid(b)} disabled={savingId === b.id} className={SOFT_BTN} title={b.deposit ? 'Mark the rest as paid' : undefined}>Mark paid</button>
        </>;
        if (b.status === 'done' || b.serviceId === 'event' || b.source === 'import') return null;
        if (b.date && b.time && Date.parse(`${b.date}T${b.time}:00+07:00`) < Date.now()) return null;
        if (b.market !== 'ID') return <EmailConfirmButton hideIdle soft b={b} onSent={(at) => setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, paidEmailSentAt: at } : x)))} />;
        if (b.waConfirmSentAt) return <span className="inline-flex items-center gap-1.5 text-[14px] max-sm:text-[13px] text-text-light whitespace-nowrap" title="Confirmation sent on WhatsApp"><Check size={13} />Sent {dayOf(b.waConfirmSentAt)}</span>;
        return <WaConfirmButton direct="confirm" b={b} onSent={markWa(b.id)} />;
    };

    // Date · Customer · Service · Sub-service · Amount · Payment · Booking · Next. On a smaller
    // screen the sub-service goes under the service, and Payment and Booking share a column.
    const COLS = 'sm:grid-cols-[6.5rem_6rem_minmax(0,1.1fr)_minmax(0,1fr)_7.5rem_6.5rem_10rem] xl:grid-cols-[6.3rem_4.8rem_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_7rem_5rem_5.6rem_9.4rem]';
    const row = (b: Booking) => {
        const a = amountOf(b);
        const paid = b.paymentStatus === 'paid';
        const detail = subServiceOf(b);
        const act = actionOf(b);
        return (<React.Fragment key={b.id}>
            {/* on a phone: the name over the service and day, the short amount over paid or not, and
                Mark paid at the right while it isn't (the board 'Admin on mobile', compact; Ask to pay is in the booking) */}
            <div onClick={() => setOpenId(b.id)} className={`sm:hidden ${PHONE_ROW} border-b border-adm-line last:border-0 cursor-pointer`}>
                <div className="min-w-0 flex-1">
                    <div className="truncate text-[15.5px] max-sm:text-[14px] font-semibold text-text-light">{nameOf(b)}</div>
                    <div className="mt-[2px] flex items-center gap-[7px] text-[14px] max-sm:text-[13px] text-text-subtle whitespace-nowrap min-w-0">
                        <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} />
                        <span className="truncate">{serviceGroup(b)}, {dayOf(b.createdAt)}</span>
                    </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[15.5px] max-sm:text-[14px] font-semibold text-text-light">{a ? fmtShort(a.amount, a.currency) : '—'}</div>
                    <div className={`mt-[2px] text-[14px] max-sm:text-[13px] font-semibold ${paid ? 'text-sage' : 'due-soon-text'}`}>{paid ? 'Paid' : b.deposit ? 'DP paid' : 'Not paid'}</div>
                </div>
                {!paid && <button type="button" onClick={(e) => { e.stopPropagation(); togglePaid(b); }} disabled={savingId === b.id} className={PHONE_BTN}>Mark paid</button>}
            </div>
            <div onClick={() => setOpenId(b.id)}
                className={`max-sm:hidden grid grid-cols-[minmax(0,1fr)_auto] ${COLS} gap-x-5 gap-y-1.5 items-center px-4 sm:px-5 py-3 border-b border-adm-line last:border-0 cursor-pointer transition-colors hover:bg-adm-hover`}>
                <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-text-light tabular-nums whitespace-nowrap">{dayOf(b.createdAt)}</span>
                <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-text-light tabular-nums truncate">{b.ref || '—'}</span>
                <span className="min-w-0 truncate text-[14px] max-sm:text-[13px] text-text-light">{nameOf(b)}</span>
                {/* (on a phone the amount sits beside the name) */}
                <span className="sm:hidden text-[14px] max-sm:text-[13px] text-right tabular-nums text-text-light whitespace-nowrap">{a ? fmtMoney(a.amount, a.currency) : '—'}</span>
                <span className="col-span-2 sm:col-span-1 min-w-0 flex items-center gap-2 text-[14px] max-sm:text-[13px] text-text-light">
                    <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} />
                    <span className="min-w-0">
                        <span className="block truncate">{serviceGroup(b)}<span className="sm:hidden text-text-subtle">{detail ? ` · ${detail}` : ''} · {dayOf(b.createdAt)}{b.ref ? ` · ${b.ref}` : ''}</span></span>
                        {detail && <span className="hidden sm:block xl:hidden truncate text-[14px] max-sm:text-[13px] text-text-subtle">{detail}</span>}
                    </span>
                </span>
                <span className="hidden xl:block min-w-0 truncate text-[14px] max-sm:text-[13px] text-text-light">{detail || <span className="text-text-subtle">—</span>}</span>
                <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-right tabular-nums text-text-light whitespace-nowrap">{a ? fmtMoney(a.amount, a.currency) : '—'}</span>
                <span className="col-span-2 sm:col-span-1 flex sm:flex-col xl:contents items-start gap-1.5">
                    <span className="xl:block"><PayBadge paid={paid} dp={!!b.deposit} /></span>
                    <span className="xl:block"><StatusBadge status={b.status} /></span>
                </span>
                <span className="col-span-2 sm:col-span-1 flex flex-wrap sm:flex-nowrap items-center sm:justify-end gap-2 empty:hidden" onClick={(e) => e.stopPropagation()}>
                    {act}
                </span>
            </div>
        </React.Fragment>);
    };
    // (on a phone: a grey band, the count beside the word)
    const phoneHead = (text: string, n: number) => <div className={`sm:hidden ${PHONE_BAND}`}>{text} <span className="font-medium text-text-subtle">{n}</span></div>;
    // (on the computer: the same band as on Orders and Today)
    const groupHead = (text: string, n?: number) => <div className="max-sm:hidden flex items-center gap-2 h-9 px-4 sm:px-5 bg-adm-hover border-b border-adm-line text-[13px] font-semibold text-text-light">{text}{n !== undefined && <span className="font-medium text-text-subtle tabular-nums">{n}</span>}</div>;

    return (
        <div className="space-y-6 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[44px] max-sm:px-0 max-sm:space-y-0">
            <PhoneBar title="Sales">
                <button type="button" onClick={() => setShowAdd(true)} aria-label="Add booking"><Plus size={22} /></button>
            </PhoneBar>
            <div className="max-sm:hidden flex flex-wrap items-center sm:items-end justify-between gap-4">
                <div>
                    <h1 className="text-[26px] max-sm:text-[20px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Sales</h1>
                </div>
                <div className="flex items-center gap-2">
                    <Button onClick={() => setShowAdd(true)} title="Add booking" aria-label="Add booking" className="max-sm:w-[36px] max-sm:px-0">
                        <Plus size={16} /> <span className="hidden sm:inline">Add booking</span>
                    </Button>
                    <IconButton onClick={load} title="Refresh" aria-label="Refresh" className="max-sm:hidden"><RefreshCcw size={16} className={loading ? 'animate-spin' : ''} /></IconButton>
                </div>
            </div>

            {showAdd && (
                <AddBookingModal bookings={bookings} onClose={() => setShowAdd(false)}
                    onCreated={(msg) => { setShowAdd(false); setAdded(msg); load(); }} />
            )}
            {added && <div role="status" className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-[60] px-3 py-2.5 rounded-xl shadow-lg text-sm border bg-sage/15 border-sage/40 text-sage">{added}</div>}
            {error && <div className="text-sm due-late-text bg-red-500/10 border border-red-500/25 rounded-xl px-3 py-2.5">{error}</div>}

            {/* the money at a glance for what the filters pick: paid, unpaid and total, rupiah
                and dollars side by side. A row shows just its orders in the list below
                (the same as the payment filter); picked again, it shows all of them. Solid
                plum with light type (the deep accent: plum in light mode, violet in dark), so it
                stands apart from the list. */}
            {/* on a phone: Paid, Unpaid and Total side by side in one dark strip, short amounts (the board 'Admin on mobile', compact) */}
            <div className="sm:hidden grid grid-cols-3 bg-lilac-dark tabular-nums">
                {summary.map((r) => {
                    const on = r.id !== 'all' && payFilter === r.id;
                    const lines = curs.filter((c) => r.money[c] > 0);
                    return (
                        <button key={r.id} type="button" aria-pressed={on} onClick={() => setPayFilter(r.id === 'all' || on ? 'all' : (r.id as 'paid' | 'unpaid'))}
                            className={`min-w-0 text-left pl-4 pr-1 pt-[7px] pb-2 ${on ? 'bg-white/15' : ''}`}>
                            <span className={`block text-[13px] max-sm:text-[12px] font-semibold ${r.id === 'unpaid' && r.count > 0 ? 'text-amber-300' : 'text-white'}`}>{r.label} {r.count}</span>
                            <span className="block truncate text-[15px] max-sm:text-[14px] font-bold text-white">{fmtShort(lines.length ? r.money[lines[0]] : 0, lines[0] || curs[0])}</span>
                            {lines.slice(1).map((c) => <span key={c} className="block truncate text-[12.5px] max-sm:text-[12px] text-white/75">+ {fmtShort(r.money[c], c)}</span>)}
                        </button>
                    );
                })}
            </div>
            <div className="max-sm:hidden rounded-2xl bg-lilac-dark text-[#E9E3F5] px-4 sm:px-6 py-4 sm:py-5">
                {/* what it covers, then three tiles side by side: paid, unpaid, total. Each says
                    how many orders and the money: rupiah and dollars the same size, one under the
                    other, each only when there is some (a zero isn't worth a line). A tile shows just its orders below;
                    picked again, all of them. */}
                <h2 className="text-[17px] max-sm:text-[15px] font-bold text-white truncate" title={scopeWords}>{scopeWords}</h2>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
                    {summary.map((r) => {
                        const due = r.id === 'unpaid' && r.count > 0;
                        const on = r.id !== 'all' && payFilter === r.id;
                        const lines = curs.filter((c) => r.money[c] > 0);
                        return (
                            <button key={r.id} type="button" aria-pressed={on}
                                onClick={() => setPayFilter(r.id === 'all' || on ? 'all' : (r.id as 'paid' | 'unpaid'))}
                                title={r.id === 'all' || on ? 'Show every order' : `Show only ${r.label.toLowerCase()} orders`}
                                className={`flex flex-col justify-start text-left rounded-xl px-3 sm:px-4 py-3 tabular-nums transition-colors ${on ? 'bg-white/20 ring-1 ring-white/40' : 'bg-white/[0.07] hover:bg-white/[0.12]'}`}>
                                <span className="flex items-baseline justify-between gap-2">
                                    <span className={`text-[13px] max-sm:text-[12px] font-semibold ${due ? 'text-amber-300' : 'text-white/75'}`}>{r.label}</span>
                                    <span className="text-[12.5px] max-sm:text-[12px] text-white/55 whitespace-nowrap">{r.count} order{r.count === 1 ? '' : 's'}</span>
                                </span>
                                {lines.length === 0
                                    ? <span className="mt-1 block text-[20px] max-sm:text-[17px] sm:text-[26px] font-bold tracking-[-0.01em] text-white/40">{fmtMoney(0, curs[0])}</span>
                                    : lines.map((c, k) => (
                                        <span key={c} className={`block whitespace-nowrap tracking-[-0.01em] text-[20px] max-sm:text-[17px] sm:text-[26px] font-bold text-white leading-tight ${k === 0 ? 'mt-1' : ''}`}>
                                            {fmtMoney(r.money[c], c)}
                                        </span>
                                    ))}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* which orders (tabs, left), then the filters (right) */}
            {/* search on the left of the filters' line, the filters on the right */}
            {/* on a phone: what the list covers (opens the filters), then Search and Filter as icons */}
            <PhoneToolbar search={{ value: q, onChange: setQ, placeholder: 'Search name or number' }}
                filter={<PhoneFilter icon count={filtered.length} noun={['order', 'orders']} active={!!phoneActive} onClear={clearAll}>
                    <PhoneFilterGroup label="Date">
                        {PHONE_DATES.map(([label, range]) => {
                            const [f, t] = range();
                            return <PhoneChip key={label} on={!pickDates && dateFrom === f && dateTo === t} onPick={() => { setPickDates(false); setDateFrom(f); setDateTo(t); }}>{label}</PhoneChip>;
                        })}
                        <PhoneChip on={pickDates || !quickRangeOf(dateFrom, dateTo) && !!(dateFrom || dateTo)} onPick={() => setPickDates(true)}>Pick dates</PhoneChip>
                        {(pickDates || !quickRangeOf(dateFrom, dateTo) && !!(dateFrom || dateTo)) && (
                            <div className="w-full grid grid-cols-2 gap-2 pt-1">
                                <MenuDate label="From" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                                <MenuDate label="Until" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                            </div>
                        )}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Payment">
                        {(['all', 'paid', 'unpaid'] as const).map((id) => <PhoneChip key={id} on={payFilter === id} onPick={() => setPayFilter(id)}>{id === 'all' ? 'All' : PAY[id]}</PhoneChip>)}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Market">
                        {(['all', 'ID', 'Global'] as const).map((id) => <PhoneChip key={id} on={market === id} onPick={() => { setMarket(id); setServiceFilter('all'); setSubFilter('all'); }}>{id === 'all' ? 'All' : id === 'ID' ? 'Indonesia' : 'Global'}</PhoneChip>)}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Service">
                        <PhoneSelect value={subFilter !== 'all' ? `${serviceFilter}\u0000${subFilter}` : serviceFilter}
                            onChange={(v) => { const [svc, sub] = v.split('\u0000'); setServiceFilter(svc); setSubFilter(sub || 'all'); }}
                            options={[['all', 'All services'], ...serviceOptions.flatMap(({ name, subs }): [string, string][] => [[name, name], ...subs.map((x): [string, string] => [`${name}\u0000${x.name}`, `${name} · ${x.name}`])])]} />
                    </PhoneFilterGroup>
                </PhoneFilter>}>
                <PhoneFilter label={phoneScope} count={filtered.length} noun={['order', 'orders']} active={!!phoneActive} onClear={clearAll}>
                    <PhoneFilterGroup label="Date">
                        {PHONE_DATES.map(([label, range]) => {
                            const [f, t] = range();
                            return <PhoneChip key={label} on={!pickDates && dateFrom === f && dateTo === t} onPick={() => { setPickDates(false); setDateFrom(f); setDateTo(t); }}>{label}</PhoneChip>;
                        })}
                        <PhoneChip on={pickDates || !quickRangeOf(dateFrom, dateTo) && !!(dateFrom || dateTo)} onPick={() => setPickDates(true)}>Pick dates</PhoneChip>
                        {(pickDates || !quickRangeOf(dateFrom, dateTo) && !!(dateFrom || dateTo)) && (
                            <div className="w-full grid grid-cols-2 gap-2 pt-1">
                                <MenuDate label="From" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                                <MenuDate label="Until" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                            </div>
                        )}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Payment">
                        {(['all', 'paid', 'unpaid'] as const).map((id) => <PhoneChip key={id} on={payFilter === id} onPick={() => setPayFilter(id)}>{id === 'all' ? 'All' : PAY[id]}</PhoneChip>)}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Market">
                        {(['all', 'ID', 'Global'] as const).map((id) => <PhoneChip key={id} on={market === id} onPick={() => { setMarket(id); setServiceFilter('all'); setSubFilter('all'); }}>{id === 'all' ? 'All' : id === 'ID' ? 'Indonesia' : 'Global'}</PhoneChip>)}
                    </PhoneFilterGroup>
                    <PhoneFilterGroup label="Service">
                        <PhoneSelect value={subFilter !== 'all' ? `${serviceFilter}\u0000${subFilter}` : serviceFilter}
                            onChange={(v) => { const [svc, sub] = v.split('\u0000'); setServiceFilter(svc); setSubFilter(sub || 'all'); }}
                            options={[['all', 'All services'], ...serviceOptions.flatMap(({ name, subs }): [string, string][] => [[name, name], ...subs.map((x): [string, string] => [`${name}\u0000${x.name}`, `${name} · ${x.name}`])])]} />
                    </PhoneFilterGroup>
                </PhoneFilter>
            </PhoneToolbar>
            <FilterBar className="max-sm:hidden" tabs={<div className="w-full sm:w-72 pb-1.5"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, ref or note" /></div>}>
                {/* paid or not is a filter like the rest, not a tab */}
                <FilterMenu active={payFilter !== 'all'} label={PAY[payFilter]}>
                    <MenuHead>Payment</MenuHead>
                    {(Object.keys(PAY) as (keyof typeof PAY)[]).map((id) => (
                        <MenuOption key={id} on={payFilter === id} onPick={() => setPayFilter(id)}>
                            <span className="flex-1">{PAY[id]}</span>
                            <span className="font-normal text-text-subtle tabular-nums">{id === 'all' ? scoped.length : id === 'paid' ? totals.paidCount : unpaidAll}</span>
                        </MenuOption>
                    ))}
                </FilterMenu>
                <FilterMenu active={market !== 'all' || sourceFilter !== 'all'}
                    label={market === 'all' && sourceFilter === 'all' ? 'Anywhere'
                        : [market !== 'all' ? WHERE[market] : '', sourceFilter !== 'all' ? SOURCE[sourceFilter] : ''].filter(Boolean).join(' · ')}>
                    <MenuHead>Where they live</MenuHead>
                    {(Object.keys(WHERE) as (keyof typeof WHERE)[]).map((id) => (
                        <MenuOption key={id} on={market === id} onPick={() => { setMarket(id); setServiceFilter('all'); setSubFilter('all'); }}>{WHERE[id]}</MenuOption>
                    ))}
                    <MenuDivider />
                    <MenuHead>How the order came in</MenuHead>
                    {(Object.keys(SOURCE) as (keyof typeof SOURCE)[]).map((id) => (
                        <MenuOption key={id} on={sourceFilter === id} onPick={() => setSourceFilter(id)}>{SOURCE[id]}</MenuOption>
                    ))}
                </FilterMenu>
                {/* one menu for both: each service, with its sub-services tucked in under it */}
                <FilterMenu active={serviceFilter !== 'all'} menuClassName="w-64"
                    label={serviceFilter === 'all' ? 'All services' : [serviceFilter, subFilter !== 'all' ? subFilter : ''].filter(Boolean).join(' · ')}>
                    <MenuOption on={serviceFilter === 'all'} onPick={() => { setServiceFilter('all'); setSubFilter('all'); }}>All services</MenuOption>
                    {serviceOptions.map(({ name, count, subs }) => (
                        <React.Fragment key={name}>
                            <MenuDivider />
                            <MenuOption dim={!count} on={serviceFilter === name && subFilter === 'all'} onPick={() => { setServiceFilter(name); setSubFilter('all'); }}>{name}</MenuOption>
                            {subs.map((x) => (
                                <MenuOption key={x.name} sub dim={!x.count} on={serviceFilter === name && subFilter === x.name} onPick={() => { setServiceFilter(name); setSubFilter(x.name); }}>{x.name}</MenuOption>
                            ))}
                        </React.Fragment>
                    ))}
                </FilterMenu>
                <DateRangeMenu from={dateFrom} to={dateTo} fromLabel="Booked from" onChange={(f, t) => { setDateFrom(f); setDateTo(t); }} />
                <ClearFilters show={!!phoneActive} onClear={clearAll} />
            </FilterBar>

            {/* one list: not paid first, then month by month (on a big screen it reaches the bottom) */}
            <div className="rounded-2xl max-sm:rounded-none bg-surface-1 overflow-hidden lg:flex-1 lg:flex lg:flex-col">
                <div className={`hidden sm:grid ${COLS} gap-x-5 px-5 py-3 text-[12.5px] max-sm:text-[12px] text-text-subtle border-b border-adm-line`}>
                    <SortHead label="Date" k="date" sort={sort} onSort={onSort} first="desc" />
                    <SortHead label="ID" k="ref" sort={sort} onSort={onSort} />
                    <SortHead label="Customer" k="customer" sort={sort} onSort={onSort} />
                    <SortHead label="Service" k="service" sort={sort} onSort={onSort} />
                    <span className="hidden xl:block font-semibold">Sub-service</span>
                    <SortHead label="Amount" k="amount" sort={sort} onSort={onSort} first="desc" align="right" />
                    <span className="xl:hidden flex flex-col items-start gap-0.5">
                        <SortHead label="Payment" k="payment" sort={sort} onSort={onSort} />
                        <SortHead label="Booking" k="booking" sort={sort} onSort={onSort} />
                    </span>
                    <SortHead label="Payment" k="payment" sort={sort} onSort={onSort} className="hidden xl:inline-flex" />
                    <SortHead label="Booking" k="booking" sort={sort} onSort={onSort} className="hidden xl:inline-flex" />
                    <span className="text-right font-semibold">Next</span>
                </div>
                {loading && filtered.length === 0 && <InlineLoader />}
                {!loading && filtered.length === 0 && <div className="lg:flex-1 lg:grid lg:place-items-center"><EmptyState art="search" title={q.trim() ? `No orders match “${q.trim()}”` : 'No orders in these dates'} note="Try other dates or filters, or Any date to see everything." /></div>}
                {grouped ? <>
                    {unpaidRows.length > 0 && <>{phoneHead('Not paid', unpaidRows.length)}{groupHead('Not paid', unpaidRows.length)}{unpaidRows.map(row)}</>}
                    {paidRows.map((b, i) => (
                        <React.Fragment key={b.id}>
                            {(i === 0 || monthOf(paidRows[i - 1]) !== monthOf(b)) && <>{phoneHead(monthName(monthOf(b)), paidRows.filter((x) => monthOf(x) === monthOf(b)).length)}{groupHead(monthName(monthOf(b)))}</>}
                            {row(b)}
                        </React.Fragment>
                    ))}
                </> : sortedRows.map(row)}
            </div>

            {openId && <BookingsView view="detail" openId={openId} onClosed={() => { setOpenId(null); load(); }} />}
        </div>
    );
};

export default SalesView;
