import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import { SearchInput } from './ui/Field';
import { FilterBar, FilterMenu, MenuHead, MenuOption, ClearFilters } from './ui/Filters';

const WHERE = { all: 'Anywhere', ID: 'Indonesia', Global: 'Abroad' } as const;
const SORT = { name: 'A–Z', spent: 'Top spenders', bookings: 'Most bookings', recent: 'Most recent' } as const;
import Dialog, { Section, KV } from './ui/Dialog';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { getAllBookings, Booking, BOOKINGS_CHANGED } from '../../services/booking';
import { InlineLoader } from './ui/InlineLoader';
import { amountForBooking, matchesSearch, fmtMoney, fmtDate, serviceLabel, sessionWhen, fmtPhone, nameOf, birthOf, serviceTitle } from './lib/format';
import { colorFor } from './lib/serviceColor';
import { extractPhone, normPhone, extractEmail, contactTokens, groupBookings, moneyLabel, type Money } from './lib/customers';
import { firstNameKey } from './lib/calendarEntry';
import { OPEN_CUSTOMER, takePendingCustomer } from './lib/nav';
import BookingsView from './BookingsView';
import { FaWhatsapp } from 'react-icons/fa';

// Stable, opaque client id derived from the identity key (phone/email) — same client
// always gets the same id, and it never exposes the raw phone number.
const clientIdFor = (key: string) => {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < key.length; i++) {
        const ch = key.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const n = (h2 >>> 0) * 4294967296 + (h1 >>> 0);
    return 'CL-' + n.toString(36).toUpperCase().padStart(9, '0').slice(0, 9);
};

type Market = 'ID' | 'Global';
interface Customer {
    key: string;
    clientId: string;
    name: string;
    phone: string;
    email: string;
    bookings: Booking[];
    paid: Money;    // what they've actually paid, per currency (never converted)
    owed: Money;    // booked but not paid yet
    markets: Market[]; // where they've booked: Indonesia, Global or both
    lastSeen: string;
    firstSeen: string;
    since: string;  // the day of their first booking that wasn't cancelled
    services: string[];
    contacts: string[]; // their phone/email tokens, to find others with the same ones
}
const marketOf = (b: Booking): Market => (b.market === 'ID' ? 'ID' : 'Global');
// only to put customers in order (Top spenders) when rupiah and dollars are both in play:
// a rough rate, never shown or used for any total
const ORDER_RATE = 16_000;

const CustomersView: React.FC = () => {
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [q, setQ] = useState('');
    const [sort, setSort] = useState<keyof typeof SORT>('name');
    // the open customer, by key so it stays open when the bookings load again
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const setSelected = (c: Customer | null) => setSelectedKey(c ? c.key : null);
    // a booking opened from their history, in the same details as Orders and Schedule
    const [openBooking, setOpenBooking] = useState<string | null>(null);
    // a booking's details asked for its customer ("Rina · 2 bookings →"): the booking id
    const pendingRef = useRef<string | null>(takePendingCustomer());
    useEffect(() => {
        const on = () => { pendingRef.current = takePendingCustomer(); setTick((t) => t + 1); };
        window.addEventListener(OPEN_CUSTOMER, on);
        return () => window.removeEventListener(OPEN_CUSTOMER, on);
    }, []);
    const [tick, setTick] = useState(0);
    // everyone, or those who've booked in one market (a customer of both is in both)
    const [market, setMarket] = useState<'all' | Market>('all');

    const load = async () => {
        setLoading(true); setError('');
        try {
            const token = localStorage.getItem('authToken') || undefined;
            setBookings(await getAllBookings(token));
        } catch (e) {
            if (e instanceof Error && e.message === 'HTTP_401') {
                try { localStorage.removeItem('admin_session'); localStorage.removeItem('authToken'); } catch { /* ignore */ }
                window.location.reload(); return;
            }
            setError('Could not load data. Make sure you are logged in and the server is reachable.');
        } finally { setLoading(false); }
    };
    useEffect(() => { load(); }, []);
    // the background sync changed something (a move in Google Calendar, an unpaid booking
    // cancelled): load again, quietly
    const loadRef = useRef(load);
    loadRef.current = load;
    useEffect(() => {
        const again = () => { loadRef.current(); };
        window.addEventListener(BOOKINGS_CHANGED, again);
        return () => window.removeEventListener(BOOKINGS_CHANGED, again);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // a client's bookings that weren't cancelled
    const liveCount = (c: Customer) => c.bookings.filter((b) => b.status !== 'cancelled').length;

    const customers = useMemo<Customer[]>(() => {
        const out: Customer[] = [];
        // Every booking, cancelled ones too, so a client's history is whole; only people
        // with a real booking (paid, or confirmed/done) are listed.
        for (const group of groupBookings(bookings)) {
            // newest first, so the name and number are the latest ones
            const list = [...group].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            const real = list.some((b) => b.status !== 'cancelled' && (b.paymentStatus === 'paid' || b.status === 'confirmed' || b.status === 'done'));
            if (!real) continue;
            const phone = list.map((b) => extractPhone(b.contact)).find(Boolean) || '';
            const email = list.map((b) => extractEmail(b.contact)).find(Boolean) || '';
            const key = normPhone(phone) || email.toLowerCase() || `id:${list[0].id}`;
            const contacts = [...new Set(list.flatMap(contactTokens))];
            const c: Customer = { key, clientId: '', name: list.find((b) => b.name)?.name || '—', phone, email, bookings: list,
                paid: { IDR: 0, USD: 0 }, owed: { IDR: 0, USD: 0 }, markets: [], lastSeen: '', firstSeen: '', since: '', services: [], contacts };
            for (const b of list) {
                if (b.status === 'cancelled') continue; // in their history, not in the money or services
                if (!c.markets.includes(marketOf(b))) c.markets.push(marketOf(b));
                // "paid" is money that came in; an unpaid booking only counts as owed
                const amt = amountForBooking(b);
                if (amt) (b.paymentStatus === 'paid' ? c.paid : c.owed)[amt.currency] += amt.amount;
                // (a Live Session is the global call: one Call, not two)
                const svc = b.serviceId === 'live' ? 'call' : b.serviceId;
                if (!c.services.includes(svc)) c.services.push(svc);
            }
            c.markets.sort(); // 'Global' before 'ID' alphabetically; shown as ID first below
            const dates = list.map((b) => (b.createdAt || '').slice(0, 10)).filter(Boolean).sort();
            c.firstSeen = dates[0] || '';
            c.lastSeen = dates[dates.length - 1] || '';
            c.since = list.filter((b) => b.status !== 'cancelled').map((b) => (b.createdAt || '').slice(0, 10)).filter(Boolean).sort()[0] || c.firstSeen;
            out.push(c);
        }
        // two people on one number get keys of their own (with the first name); someone alone
        // on theirs keeps the same client id as before
        const perKey = new Map<string, number>();
        out.forEach((c) => perKey.set(c.key, (perKey.get(c.key) || 0) + 1));
        out.forEach((c) => {
            if ((perKey.get(c.key) || 0) > 1) c.key = `${c.key}|${firstNameKey(c.name) || c.bookings[0].id}`;
            c.clientId = clientIdFor(c.key);
        });
        return out;
    }, [bookings]);
    const selected = useMemo(() => customers.find((c) => c.key === selectedKey) || null, [customers, selectedKey]);
    useEffect(() => {
        const id = pendingRef.current;
        if (!id || !customers.length) return;
        const c = customers.find((x) => x.bookings.some((b) => b.id === id));
        if (c) { pendingRef.current = null; setSelectedKey(c.key); }
    }, [customers, tick]);
    // their nearest session still to come (a call, meetup or live)
    const nextOf = (c: Customer) => {
        const now = Date.now();
        return c.bookings
            .filter((b) => b.date && b.time && b.status !== 'cancelled' && b.status !== 'done' && Date.parse(`${b.date}T${b.time}:00+07:00`) > now)
            .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
    };
    // the other people who share a phone number or email with this one
    const sharing = (c: Customer) => customers.filter((o) => o !== c && o.contacts.some((t) => c.contacts.includes(t)));
    const inMarket = useMemo(() => (market === 'all' ? customers : customers.filter((c) => c.markets.includes(market))), [customers, market]);
    const countIn = (m: Market) => customers.filter((c) => c.markets.includes(m)).length;
    // what Top spenders orders by: the tab's own currency, or both (roughly) under All
    const rank = (m: Money) => (market === 'ID' ? m.IDR : market === 'Global' ? m.USD : m.IDR + m.USD * ORDER_RATE);

    const filtered = useMemo(() => {
        const needle = q.trim().toLowerCase();
        let list = inMarket;
        if (needle) list = list.filter((c) =>
            matchesSearch(needle, c.name, c.phone, c.email, ...c.bookings.map((b) => b.contact), ...c.bookings.map((b) => b.adminNote)));
        return [...list].sort((a, b) =>
            sort === 'name' ? nameOf(a).localeCompare(nameOf(b), 'id', { sensitivity: 'base' })
            : sort === 'recent' ? b.lastSeen.localeCompare(a.lastSeen)
                : sort === 'bookings' ? liveCount(b) - liveCount(a)
                    : (rank(b.paid) - rank(a.paid)) || (rank(b.owed) - rank(a.owed)));
    }, [inMarket, q, sort, market]); // eslint-disable-line react-hooks/exhaustive-deps

    const repeatCount = useMemo(() => inMarket.filter((c) => liveCount(c) > 1).length, [inMarket]);

    const spentLabel = (c: Customer) => moneyLabel(c.paid) || '—';
    const owedLabel = (c: Customer) => moneyLabel(c.owed);
    // where they booked, in their details only (the list has the Indonesia / Global switch)
    const MarketTag: React.FC<{ c: Customer; className?: string }> = ({ c, className = 'ml-1.5 text-[0.65rem] font-normal' }) => (
        <span className={`${className} ${c.markets.length > 1 ? 'text-lilac' : 'text-text-subtle'}`}>
            {[...c.markets].sort((a) => (a === 'ID' ? -1 : 1)).map((m) => (m === 'ID' ? 'ID' : 'Global')).join(' · ')}
        </span>
    );

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
            <PageHeader
                title="Customers"
                tone="people"
                onRefresh={load}
                refreshing={loading}
            />

            {error && <div className="text-sm text-coral-deep bg-coral/10 border border-coral/30 rounded-xl px-3 py-2.5">{error}</div>}

            {/* as on Sales: search on the left; where they live and the order they're listed in on the right */}
            <FilterBar tabs={<div className="w-full sm:w-72 pb-1.5"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or note" /></div>}>
                <FilterMenu active={market !== 'all'} label={WHERE[market]}>
                    <MenuHead>Where they live</MenuHead>
                    {(Object.keys(WHERE) as ('all' | Market)[]).map((id) => (
                        <MenuOption key={id} on={market === id} onPick={() => setMarket(id)}>
                            <span className="flex-1">{WHERE[id]}</span>
                            <span className="text-text-subtle font-normal tabular-nums">{id === 'all' ? customers.length : countIn(id)}</span>
                        </MenuOption>
                    ))}
                </FilterMenu>
                <FilterMenu active={sort !== 'name'} label={SORT[sort]} align="end">
                    <MenuHead>List them by</MenuHead>
                    {(Object.keys(SORT) as (keyof typeof SORT)[]).map((id) => (
                        <MenuOption key={id} on={sort === id} onPick={() => setSort(id)}>{SORT[id]}</MenuOption>
                    ))}
                </FilterMenu>
                <ClearFilters show={market !== 'all' || sort !== 'name'} onClear={() => { setMarket('all'); setSort('name'); }} />
            </FilterBar>

            {/* list */}
            <div className="rounded-2xl bg-surface-1 overflow-hidden">
                {/* one line per person; their history is in their details */}
                <div className="hidden lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_minmax(0,1fr)_7.5rem_7rem] gap-4 px-5 py-3 text-[13px] font-semibold text-text-subtle border-b border-adm-line">
                    <div>Customer</div>
                    <div>WhatsApp</div>
                    <div>Email</div>
                    <div className="text-center">Bookings</div>
                    <div className="text-right">Paid</div>
                    <div className="text-right">Customer since</div>
                    <div className="text-right">Last booking</div>
                </div>
                {filtered.length === 0 ? (
                    loading ? <InlineLoader /> : <EmptyState art="search" title={q.trim() ? `No one matches “${q.trim()}”` : 'No customers here'} note="Try another name or number, or clear the filters." />
                ) : filtered.map((c) => {
                    const count = liveCount(c);
                    return (
                        <button key={c.key} onClick={() => setSelected(c)}
                            className="w-full block lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_minmax(0,1fr)_7.5rem_7rem] lg:gap-4 px-4 lg:px-5 py-3 lg:py-3.5 text-left border-b border-adm-line last:border-0 hover:bg-adm-hover transition-colors items-center">
                            {/* narrow screens: name and what they paid, then one grey line with the rest */}
                            <div className="lg:hidden">
                                <div className="flex items-baseline justify-between gap-3">
                                    <span className="text-[14px] text-text-light truncate">{nameOf(c)}</span>
                                    <span className="text-[14px] text-text-light tabular-nums whitespace-nowrap">{spentLabel(c)}</span>
                                </div>
                                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-text-subtle">
                                    <span className="truncate tabular-nums">{[c.phone ? fmtPhone(c.phone) : c.email, `${count} booking${count === 1 ? '' : 's'}`, `since ${fmtDate(c.since)}`].filter(Boolean).join(' · ')}</span>
                                    {owedLabel(c) && <span className="whitespace-nowrap">{owedLabel(c)} unpaid</span>}
                                </div>
                            </div>
                            <div className="hidden lg:block min-w-0">
                                <span className="block text-[14px] text-text-light truncate">{nameOf(c)}</span>
                            </div>
                            <div className="hidden lg:block text-[14px] text-text-light tabular-nums truncate">{c.phone ? fmtPhone(c.phone) : '-'}</div>
                            <div className="hidden lg:block text-[14px] text-text-light truncate" title={c.email || undefined}>{c.email || '-'}</div>
                            <div className="hidden lg:block lg:text-center text-[14px] text-text-light tabular-nums">{count}</div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">
                                {spentLabel(c)}
                                {/* what they still owe, only when they do */}
                                {owedLabel(c) && <div className="text-[14px]">{owedLabel(c)} unpaid</div>}
                            </div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">{fmtDate(c.since)}</div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">{fmtDate(c.lastSeen)}</div>
                        </button>
                    );
                })}
            </div>

            {/* detail modal */}
            {selected && (() => {
                const next = nextOf(selected);
                const shared = sharing(selected);
                const initials = selected.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
                // one figure of the summary, in a row split by hairlines
                const Stat: React.FC<{ label: string; children: React.ReactNode; sub?: React.ReactNode }> = ({ label, children, sub }) => (
                    <div className="min-w-0 px-4 first:pl-0 last:pr-0">
                        <div className="text-[12.5px] text-text-subtle">{label}</div>
                        <div className="mt-0.5 text-[20px] font-bold tracking-[-0.01em] text-text-light tabular-nums leading-snug truncate">{children}</div>
                        {sub && <div className="text-[11px] leading-snug tabular-nums mt-0.5">{sub}</div>}
                    </div>
                );
                // Booking history: grouped by the month it was booked, each row with its booking
                // date (a small calendar stub), the service, the session's own date (or when a
                // reading was sent), the amount and one word for how it stands.
                const jktDay = (iso?: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) : '');
                const dayParts = (day: string) => { const d = new Date(day + 'T00:00:00'); return { n: d.getDate(), mon: d.toLocaleDateString('en-US', { month: 'short' }), wk: d.toLocaleDateString('en-GB', { weekday: 'short' }) }; };
                const history = [...selected.bookings].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                const months: { key: string; label: string; items: Booking[] }[] = [];
                history.forEach((b) => {
                    const day = jktDay(b.createdAt) || b.date || '';
                    const key = day.slice(0, 7);
                    let m = months[months.length - 1];
                    if (!m || m.key !== key) {
                        m = { key, label: day ? new Date(day + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'No date', items: [] };
                        months.push(m);
                    }
                    m.items.push(b);
                });
                // one word: cancelled, not paid, or where it's at (paid is the norm, so it goes unsaid)
                const standing = (b: Booking) => b.status === 'cancelled'
                    ? { word: b.paymentStatus === 'paid' ? 'Cancelled · paid' : 'Cancelled', cls: 'due-late rounded-full px-2 py-0.5 -my-0.5 text-[12px] font-semibold' }
                    : b.paymentStatus !== 'paid' ? { word: 'Not paid', cls: 'due-soon-text font-semibold' }
                        : b.status === 'done' ? { word: 'Done', cls: 'text-text-subtle' }
                            : b.status === 'confirmed' ? { word: 'Confirmed', cls: 'text-sage font-medium' }
                                : { word: 'Pending', cls: 'text-coral-deep font-medium' };
                // the second date: the session's day and time, or the day a reading was sent
                const secondDate = (b: Booking) => {
                    if (b.date && b.time) { const p = dayParts(b.date); return { label: 'Session', text: `${p.wk} ${p.n} ${p.mon} · ${sessionWhen(b).split(' · ')[1] || b.time}` }; }
                    const sent = b.status === 'done' ? jktDay(b.doneAt) : '';
                    if (sent) { const p = dayParts(sent); return { label: b.serviceId === 'chat' ? 'Answered' : 'Sent', text: `${p.wk} ${p.n} ${p.mon}` }; }
                    return null;
                };
                // date of birth, as given on their newest booking that has one (with their age today)
                const dob = [...selected.bookings].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
                    .map((b) => (b.dob || '').slice(0, 10)).find((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
                const birth = birthOf(dob);
                // rupiah and dollars on a line each ("Rp 1.065.000 + $44" doesn't fit a third of the column)
                const svcOf = new Map<string, string>();
                const tastes = [...selected.bookings.filter((b) => b.status !== 'cancelled' && !b.extraFor)
                    .reduce((m, b) => { const t = serviceTitle(b); svcOf.set(t, b.serviceId); return m.set(t, (m.get(t) || 0) + 1); }, new Map<string, number>())]
                    .sort((a, b) => b[1] - a[1]);
                const lines = (label: string) => label.split(' + ').map((x, i) => <span key={i} className="block truncate">{x}</span>);
                return (
                    <Dialog size="xl" fixedBody onClose={() => setSelected(null)} label={`Customer ${selected.name}`}
                        title={<span className="flex items-center gap-3.5">
                            <span className="grid place-items-center w-12 h-12 shrink-0 rounded-full bg-lilac/15 text-lilac font-bold tracking-[-0.01em] text-lg">{initials}</span>
                            {/* the name, and under it their id and where they're from */}
                            <span className="min-w-0">
                                <span className="block truncate">{nameOf(selected)}</span>
                                <span className="block mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-subtle"><span title="Customer id">{selected.clientId}</span> · <MarketTag c={selected} className="" /></span>
                            </span>
                        </span>}>
                        {/* two columns on a wide screen: who they are on the left, everything they've
                            booked on the right (scrolling on its own, as tall as the popup); on a phone
                            one after the other, the whole sheet scrolling */}
                        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden" data-lenis-prevent>
                        <div className="md:w-[32rem] shrink-0 divide-y divide-adm-line md:overflow-y-auto md:border-r md:border-adm-line">
                        {/* who they are and how to reach them */}
                        <Section className="shrink-0 md:!px-7 md:!py-5 [&>div]:text-[15px] [&>div]:min-h-[2.6rem] [&>div>span:last-child]:font-medium" title="Details">
                            {birth && <KV label="Date of birth"><span className="tabular-nums">{birth.text}</span>{birth.age > 0 && <span className="text-text-subtle">{birth.age} years</span>}</KV>}
                            {/* the number, and beside it the button that opens a chat */}
                            {selected.phone && <KV label="WhatsApp">
                                <span className="tabular-nums whitespace-nowrap">{fmtPhone(selected.phone)}</span>
                                <a href={`https://wa.me/${normPhone(selected.phone)}`} target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] font-medium bg-[#25D366] text-[#0b2e17] hover:bg-[#1fbe5b] transition-colors">
                                    <FaWhatsapp size={13} />Message
                                </a>
                            </KV>}
                            {selected.email && <KV label="Email"><a href={`mailto:${selected.email}`} className="text-lilac hover:underline break-all">{selected.email}</a></KV>}
                            {!selected.phone && !selected.email && <p className="text-sm text-text-subtle">No contact saved.</p>}
                            {selected.since && <KV label="Customer since"><span className="tabular-nums">{fmtDate(selected.since)}</span></KV>}
                            {selected.lastSeen && <KV label="Last booking"><span className="tabular-nums">{fmtDate(selected.lastSeen)}</span></KV>}
                            {/* different names on the same number or email: kept apart, shown here */}
                            {shared.length > 0 && (
                                <p className="mt-2 text-xs text-text-subtle">
                                    Same {shared.some((o) => o.contacts.some((t) => t.startsWith('p:') && selected.contacts.includes(t))) ? 'number' : 'email'} as{' '}
                                    {shared.map((o, i) => (
                                        <React.Fragment key={o.key}>{i > 0 && ', '}
                                            <button type="button" onClick={() => setSelected(o)} className="text-lilac hover:underline">{o.name}</button>
                                        </React.Fragment>
                                    ))}
                                </p>
                            )}
                        </Section>

                        {/* their next session, the thing to know first */}
                        {next && (
                            <Section className="shrink-0 md:!px-7 md:!py-5" title="Next session">
                                <button type="button" onClick={() => setOpenBooking(next.id)}
                                    className="group w-full flex items-center gap-3 rounded-xl border border-lilac/30 bg-lilac/[0.06] px-3.5 py-3 text-left hover:bg-lilac/10 transition-colors">
                                    <span className="grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-lilac/15 text-lilac"><CalendarDays size={16} /></span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-medium text-text-light tabular-nums">{sessionWhen(next)}</span>
                                        <span className="block text-xs text-text-subtle truncate">{serviceLabel(next)}</span>
                                    </span>
                                    <ChevronRight size={16} className="shrink-0 text-text-subtle group-hover:text-lilac transition-colors" />
                                </button>
                            </Section>
                        )}

                        <Section className="shrink-0 md:!px-7 md:!py-5" title="Summary">
                            <div className="grid grid-cols-[0.7fr_1fr_1fr] divide-x divide-adm-line">
                                <Stat label="Bookings" sub={selected.bookings.length > liveCount(selected) ? <span className="text-text-subtle">+{selected.bookings.length - liveCount(selected)} cancelled</span> : undefined}>{liveCount(selected)}</Stat>
                                <Stat label="Paid">{lines(spentLabel(selected))}</Stat>
                                <Stat label="Unpaid">{owedLabel(selected) ? <span className="text-coral-deep">{lines(owedLabel(selected))}</span> : <span className="text-text-subtle font-normal">—</span>}</Stat>
                            </div>
                        </Section>

                        {/* what they come for: each service, how often (cancelled ones left out), most first */}
                        {tastes.length > 0 && (
                            <Section className="shrink-0 md:!px-7 md:!py-5" title="What they book">
                                {/* one bar split by service, each part its share, in the service's colour;
                                    the names and counts on a line or two under it */}
                                {(() => {
                                    const total = tastes.reduce((t, [, k]) => t + k, 0);
                                    return (<>
                                        <div className="flex h-3 gap-0.5 rounded-full overflow-hidden" role="img"
                                            aria-label={tastes.map(([name, n]) => `${name} ${n}`).join(', ')}>
                                            {tastes.map(([name, n]) => (
                                                <div key={name} className="h-full first:rounded-l-full last:rounded-r-full" title={`${name} · ${n} (${Math.round((n / total) * 100)}%)`}
                                                    style={{ flexGrow: n, flexBasis: 0, background: colorFor(svcOf.get(name) || '') }} />
                                            ))}
                                        </div>
                                        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[14px]">
                                            {tastes.map(([name, n]) => (
                                                <li key={name} className="inline-flex items-center gap-1.5 min-w-0">
                                                    <span className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(svcOf.get(name) || '') }} aria-hidden />
                                                    <span className="truncate text-text-light">{name}</span>
                                                    <span className="tabular-nums text-text-subtle">{n}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </>);
                                })()}
                            </Section>
                        )}
                        </div>
                        {/* everything they've booked, newest first */}
                        <Section title="Booking history" aside={<span className="text-[11px] text-text-subtle">by booking date, newest first</span>}
                            className="flex-1 min-w-0 md:min-h-0 flex flex-col !pb-0 border-t border-adm-line md:border-t-0">
                            <div className="flex-1 md:min-h-0 md:overflow-y-auto overscroll-contain -mx-5 sm:-mx-6 px-5 sm:px-6 pb-4 space-y-4" data-lenis-prevent>
                                {months.map((m) => (
                                    <div key={m.key}>
                                        {/* the month stays at the top while its bookings scroll under it */}
                                        <div className="sticky top-0 z-10 -mx-1 px-1 py-1 bg-surface-1 text-[12px] font-medium text-text-subtle">{m.label}</div>
                                        <ol className="divide-y divide-adm-line">
                                            {m.items.map((b) => {
                                                const amt = amountForBooking(b);
                                                const booked = jktDay(b.createdAt);
                                                const p = booked ? dayParts(booked) : null;
                                                const second = secondDate(b);
                                                const st = standing(b);
                                                const off = b.status === 'cancelled';
                                                return (
                                                    <li key={b.id}>
                                                        <button type="button" onClick={() => setOpenBooking(b.id)}
                                                            className="w-full flex items-start gap-3 rounded-lg px-2 py-2.5 -mx-2 text-left hover:bg-adm-hover transition-colors">
                                                            {/* booked on: a small calendar stub */}
                                                            <span className={`w-10 shrink-0 rounded-md border text-center leading-none py-1 ${off ? 'border-dashed border-red-400/60 bg-red-500/[0.05]' : 'border-adm-line'}`} title="Booked on">
                                                                <span className="block text-[14px] font-semibold tabular-nums text-text-light">{p ? p.n : '–'}</span>
                                                                <span className="block mt-0.5 text-[9.5px] uppercase tracking-wider text-text-subtle">{p ? p.mon : ''}</span>
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="flex items-baseline justify-between gap-3">
                                                                    <span className={`text-[13.5px] truncate ${off ? 'text-text-subtle' : 'text-text-light'}`}>{serviceLabel(b)}</span>
                                                                    <span className={`text-[13.5px] tabular-nums whitespace-nowrap ${off ? 'text-text-subtle line-through decoration-1' : 'text-text-light'}`}>{amt ? fmtMoney(amt.amount, amt.currency) : '—'}</span>
                                                                </span>
                                                                <span className="mt-0.5 flex items-baseline justify-between gap-3 text-[12px]">
                                                                    <span className="text-text-subtle tabular-nums truncate">{second ? <>{second.label} <span className={off ? '' : 'text-text-light'}>{second.text}</span></> : null}</span>
                                                                    <span className={`whitespace-nowrap ${st.cls}`}>{st.word}</span>
                                                                </span>
                                                                {(b.question || b.adminNote) && (
                                                                    <span className={`mt-1 block text-[12px] text-text-subtle line-clamp-2 ${b.question ? 'font-serif italic' : ''}`}>{b.question ? `“${b.question}”` : b.adminNote}</span>
                                                                )}
                                                            </span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ol>
                                    </div>
                                ))}
                            </div>
                        </Section>
                        </div>
                    </Dialog>
                );
            })()}
            {openBooking && (
                <BookingsView view="detail" openId={openBooking}
                    onClosed={() => { setOpenBooking(null); load(); }}
                    onCustomer={() => setOpenBooking(null)} />
            )}
        </div>
    );
};

export default CustomersView;
