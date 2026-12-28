import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import { bundleState } from '../../shared/chatBundle.js';
import { SearchInput } from './ui/Field';
import { FilterBar, FilterMenu, MenuHead, MenuOption, ClearFilters, PhoneTabs, PhoneFilter, PhoneFilterGroup, PhoneChip, PhoneToolbar } from './ui/Filters';
import { SortHead, useSort, compare } from './ui/SortHead';

const WHERE = { all: 'Anywhere', ID: 'Indonesia', Global: 'Abroad' } as const;
const SORT = { name: 'A–Z', spent: 'Top spenders', bookings: 'Most bookings', recent: 'Most recent' } as const;
import Dialog, { DialogIconButton } from './ui/Dialog';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Copy, X } from 'lucide-react';
import { getAllBookings, updateBookingDetails, Booking, BOOKINGS_CHANGED } from '../../services/booking';
import { InlineLoader } from './ui/InlineLoader';
import { amountForBooking, paymentParts, matchesSearch, fmtMoney, fmtDate, serviceLabel, sessionWhen, fmtPhone, nameOf, birthOf, serviceTitle, serviceGroup, subServiceOf, fmtShort } from './lib/format';
import { colorFor } from './lib/serviceColor';
import { PayBadge, StatusBadge } from './lib/status';
import { extractPhone, normPhone, extractEmail, contactTokens, groupBookings, moneyLabel, moneyShort, eventNames, type Money } from './lib/customers';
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

// a customer's colour: the admin's plum (a booking takes its service's colour)
const PLUM = '#4A3482';
// a WhatsApp number or email in the header, with a copy button (as on a booking)
const ContactChip: React.FC<{ kind: string; text: string; onCopy: () => void; wa?: string }> = ({ kind, text, onCopy, wa }) => (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-adm-line-2 py-1 pl-3 pr-1.5 text-[14px] text-text-light tabular-nums"
        style={{ background: 'color-mix(in srgb, var(--adm-surface-1) 65%, transparent)' }}>
        <span className="text-[13px] text-text-subtle">{kind}</span>
        <span className="truncate">{text}</span>
        {wa
            ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" aria-label="Open WhatsApp" title="Open WhatsApp"
                className="inline-flex items-center gap-1 rounded-full bg-[#25D366] text-[#0b2e17] px-2.5 py-0.5 text-[12.5px] font-semibold hover:bg-[#1fbe5b]"><FaWhatsapp size={13} />Chat</a>
            : <button type="button" onClick={onCopy} aria-label="Copy" title="Copy" className="grid place-items-center pl-1.5 pr-1 border-l border-adm-line-2 text-text-subtle hover:text-lilac"><Copy size={13} /></button>}
    </span>
);

// Change a customer's name, date of birth, WhatsApp and email: written on every booking of theirs, so
// their bookings, the calendar and the messages all use the new ones.
const EditCustomer: React.FC<{ c: Customer; dob: string; onSaved: (firstId: string) => void; onCancel: () => void }> = ({ c, dob: dob0, onSaved, onCancel }) => {
    const [dob, setDob] = useState(dob0);
    const [name, setName] = useState(c.name === '—' ? '' : c.name);
    const [phone, setPhone] = useState(c.phone);
    const [email, setEmail] = useState(c.email);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const FLD = 'w-full rounded-lg border border-adm-line-2 bg-bg-dark px-3 py-2 text-sm text-text-light focus:border-lilac focus:outline-none';
    const LBL = 'block text-[12.5px] font-medium text-text-subtle mb-1.5';
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const n = name.trim(), p = phone.trim(), m = email.trim();
        if (!n) { setErr('The name is needed.'); return; }
        // each booking's contact, with the old number / email swapped for the new one
        const swap = (contact: string) => {
            let out = contact || '';
            // this booking's own number / email (written as it was typed on it)
            const op = extractPhone(out), oe = extractEmail(out);
            if (op) out = out.split(op).join(p);
            else if (!c.phone && p) out = out ? `${p} · ${out}` : p;
            if (oe) out = out.split(oe).join(m);
            else if (!c.email && m) out = out ? `${out} · ${m}` : m;
            out = out.replace(/WA:\s*(·|$)/i, '$1').replace(/Email:\s*(·|$)/i, '$1');
            return out.replace(/^[\s·,]+|[\s·,]+$/g, '').replace(/(\s*·\s*){2,}/g, ' · ');
        };
        const jobs = c.bookings.map((b) => {
            const f: { name?: string; contact?: string; dob?: string } = {};
            if (b.name && n !== b.name) f.name = n;
            if (dob !== dob0 && dob !== (b.dob || '').slice(0, 10)) f.dob = dob;
            const nc = swap(b.contact || '');
            if (nc !== (b.contact || '')) f.contact = nc;
            return Object.keys(f).length ? { id: b.id, f } : null;
        }).filter(Boolean) as { id: string; f: { name?: string; contact?: string; dob?: string } }[];
        if (!jobs.length) { onCancel(); return; }
        setBusy(true); setErr('');
        const token = localStorage.getItem('authToken') || undefined;
        const failed = (await Promise.allSettled(jobs.map((j) => updateBookingDetails(j.id, j.f, token)))).filter((r) => r.status === 'rejected').length;
        if (failed) { setErr(`${failed} of ${jobs.length} bookings could not be saved. Try again.`); setBusy(false); return; }
        onSaved(c.bookings[0].id);
    };
    return (
        <form onSubmit={save} className="shrink-0 px-5 sm:px-6 py-5 space-y-3">
            <h3 className="text-[12px] font-semibold text-text-subtle">Edit details</h3>
            <div><label className={LBL}>Name</label><input value={name} onChange={(e) => setName(e.target.value)} className={FLD} autoFocus /></div>
            <div><label className={LBL}>Date of birth</label><input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className={FLD} /></div>
            <div><label className={LBL}>WhatsApp</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0812…" className={FLD} /></div>
            <div><label className={LBL}>Email</label><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className={FLD} /></div>
            <p className="text-[12.5px] text-text-subtle">{c.bookings.length === 1 ? 'Changes their booking too.' : `Changes all ${c.bookings.length} of their bookings too.`}</p>
            {err && <p className="text-[12.5px] due-late-text">{err}</p>}
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover">Cancel</button>
                <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] bg-lilac text-white hover:bg-lilac/90">{busy ? 'Saving…' : 'Save'}</button>
            </div>
        </form>
    );
};

// popup: only the customer's details, over whatever screen asked for them (a booking's
// client name), closing back to it; otherwise the whole Customers screen
const CustomersView: React.FC<{ popup?: boolean; onClosed?: () => void }> = ({ popup, onClosed }) => {
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [q, setQ] = useState('');
    // sorted by a column heading (or, on a small screen, the menu): which column and which way
    type CKey = 'id' | 'name' | 'phone' | 'email' | 'bookings' | 'spent' | 'since' | 'recent';
    const [sortBy, onSort, setSortBy] = useSort<CKey>({ key: 'name', dir: 'asc' });
    const sort: keyof typeof SORT | '' = sortBy.key === 'name' && sortBy.dir === 'asc' ? 'name' : sortBy.key === 'spent' && sortBy.dir === 'desc' ? 'spent'
        : sortBy.key === 'bookings' && sortBy.dir === 'desc' ? 'bookings' : sortBy.key === 'recent' && sortBy.dir === 'desc' ? 'recent' : '';
    const setSort = (id: keyof typeof SORT) => setSortBy({ key: id, dir: id === 'name' ? 'asc' : 'desc' });
    // the open customer, by key so it stays open when the bookings load again
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const setSelected = (c: Customer | null) => { setSelectedKey(c ? c.key : null); if (!c && popup) onClosed?.(); };
    // a booking opened from their history, in the same details as Orders and Schedule
    const [openBooking, setOpenBooking] = useState<string | null>(null);
    // the customer's name / WhatsApp / email being changed (on every booking of theirs)
    const [editOpen, setEditOpen] = useState(false);
    // booking history page in the customer popup (7 a page), back to the first for each customer
    const [histPage, setHistPage] = useState(0);
    useEffect(() => { setHistPage(0); }, [selectedKey]);
    useEffect(() => { setEditOpen(false); }, [selectedKey]);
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
            // (signed out: the sign-in shows on top, and it loads again after)
            if (e instanceof Error && e.message === 'HTTP_401') return;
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
                // (an event's DP came in; its rest is owed until it's paid)
                paymentParts(b).forEach((p) => { (p.paid ? c.paid : c.owed)[p.currency] += p.amount; });
                const svc = b.serviceId;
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
            // (and the events they booked: 'FOMO' finds whoever booked the FOMO Market)
            matchesSearch(needle, c.name, c.phone, c.email, ...c.bookings.map((b) => b.contact), ...c.bookings.map((b) => b.adminNote), ...eventNames(c.bookings)));
        const val = (c: Customer): string | number => sortBy.key === 'id' ? c.clientId : sortBy.key === 'name' ? nameOf(c) : sortBy.key === 'phone' ? c.phone
            : sortBy.key === 'email' ? c.email : sortBy.key === 'bookings' ? liveCount(c)
            : sortBy.key === 'spent' ? rank(c.paid) : sortBy.key === 'since' ? c.since : c.lastSeen;
        return [...list].sort((a, b) => compare(val(a), val(b), sortBy.dir) || nameOf(a).localeCompare(nameOf(b), 'id', { sensitivity: 'base' }));
    }, [inMarket, q, sortBy, market]); // eslint-disable-line react-hooks/exhaustive-deps

    const repeatCount = useMemo(() => inMarket.filter((c) => liveCount(c) > 1).length, [inMarket]);

    const spentLabel = (c: Customer) => moneyLabel(c.paid) || '—';
    const owedLabel = (c: Customer) => moneyLabel(c.owed);
    // where they booked, in their details only (the list has the Indonesia / Global switch)
    const MarketTag: React.FC<{ c: Customer; className?: string }> = ({ c, className = 'ml-1.5 text-[11px] font-normal' }) => (
        <span className={`${className} ${c.markets.length > 1 ? 'text-lilac' : 'text-text-subtle'}`}>
            {[...c.markets].sort((a) => (a === 'ID' ? -1 : 1)).map((m) => (m === 'ID' ? 'ID' : 'Global')).join(' · ')}
        </span>
    );

    return (
        <div className={popup ? '' : 'space-y-5 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[48px] max-sm:px-0 max-sm:space-y-0'}>
            {!popup && <>
            <PageHeader
                title="Customers"
                tone="money"
                onRefresh={load}
                refreshing={loading}
            />

            {error && <div className="text-sm text-coral-deep bg-coral/10 border border-coral/30 rounded-xl px-3 py-2.5">{error}</div>}

            {/* as on Sales: search on the left; where they live and the order they're listed in on the right */}
            {/* on a phone: where they live as tabs, Search and Filter (the order) as icons — the board 'Admin on mobile', compact */}
            <PhoneToolbar search={{ value: q, onChange: setQ, placeholder: 'Search name or number' }}
                filter={<PhoneFilter icon count={filtered.length} noun={['customer', 'customers']} active={sort !== 'name'} onClear={() => setSort('name')}>
                    <PhoneFilterGroup label="List them by">
                        {(Object.keys(SORT) as (keyof typeof SORT)[]).map((id) => <PhoneChip key={id} on={sort === id} onPick={() => setSort(id)}>{SORT[id]}</PhoneChip>)}
                    </PhoneFilterGroup>
                </PhoneFilter>}>
                <PhoneTabs bare label="Where they live" value={market} onChange={setMarket} options={[
                    { id: 'all', label: 'All' }, { id: 'ID', label: 'Indonesia' }, { id: 'Global', label: 'Abroad' },
                ]} />
            </PhoneToolbar>
            <FilterBar className="max-sm:hidden" tabs={<div className="w-full sm:w-72 pb-1.5"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or note" /></div>}>
                <FilterMenu active={market !== 'all'} label={WHERE[market]}>
                    <MenuHead>Where they live</MenuHead>
                    {(Object.keys(WHERE) as ('all' | Market)[]).map((id) => (
                        <MenuOption key={id} on={market === id} onPick={() => setMarket(id)}>
                            <span className="flex-1">{WHERE[id]}</span>
                            <span className="text-text-subtle font-normal tabular-nums">{id === 'all' ? customers.length : countIn(id)}</span>
                        </MenuOption>
                    ))}
                </FilterMenu>
{/* (on a big screen the column headings sort instead) */}
                <span className="lg:hidden">                <FilterMenu active={sort !== 'name'} label={sort ? SORT[sort] : 'Sorted'} align="end">
                    <MenuHead>List them by</MenuHead>
                    {(Object.keys(SORT) as (keyof typeof SORT)[]).map((id) => (
                        <MenuOption key={id} on={sort === id} onPick={() => setSort(id)}>{SORT[id]}</MenuOption>
                    ))}
                </FilterMenu></span>
                <ClearFilters show={market !== 'all' || sort !== 'name'} onClear={() => { setMarket('all'); setSort('name'); }} />
            </FilterBar>

            {/* list (on a big screen it reaches the bottom) */}
            <div className="rounded-2xl bg-surface-1 overflow-hidden lg:flex-1 lg:flex lg:flex-col max-sm:rounded-none">
                {/* one line per person; their history is in their details */}
                <div className="hidden lg:grid lg:grid-cols-[8rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_minmax(0,1fr)_8rem_7.5rem] gap-4 px-5 py-3 text-[12.5px] font-semibold text-text-subtle border-b border-adm-line">
                    <SortHead label="ID" k="id" sort={sortBy} onSort={onSort} />
                    <SortHead label="Customer" k="name" sort={sortBy} onSort={onSort} />
                    <SortHead label="WhatsApp" k="phone" sort={sortBy} onSort={onSort} />
                    <SortHead label="Email" k="email" sort={sortBy} onSort={onSort} />
                    <SortHead label="Bookings" k="bookings" sort={sortBy} onSort={onSort} first="desc" align="center" />
                    <SortHead label="Paid" k="spent" sort={sortBy} onSort={onSort} first="desc" align="right" />
                    <SortHead label="Customer since" k="since" sort={sortBy} onSort={onSort} first="desc" align="right" />
                    <SortHead label="Last booking" k="recent" sort={sortBy} onSort={onSort} first="desc" align="right" />
                </div>
                {filtered.length === 0 ? (
                    loading ? <InlineLoader /> : <div className="lg:flex-1 lg:grid lg:place-items-center"><EmptyState art="search" title={q.trim() ? `No one matches “${q.trim()}”` : 'No customers here'} note="Try another name or number, or clear the filters." /></div>
                ) : filtered.map((c) => {
                    const count = liveCount(c);
                    return (
                        <button key={c.key} onClick={() => setSelected(c)}
                            className="w-full block lg:grid lg:grid-cols-[8rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_minmax(0,1fr)_8rem_7.5rem] lg:gap-4 px-4 max-sm:px-4 max-sm:py-[9px] max-sm:min-h-[64px] max-sm:flex max-sm:items-center lg:px-5 py-3 lg:py-3.5 text-left border-b border-adm-line last:border-0 hover:bg-adm-hover transition-colors items-center">
                            {/* narrow screens: name and what they paid, then one grey line with the rest */}
                            {/* a phone: the name and what they paid, then how many bookings over since when */}
                            <div className="sm:hidden w-full flex items-center gap-3 tabular-nums">
                                <div className="flex-1 min-w-0">
                                    <div className="text-[15.5px] font-semibold text-text-light truncate">{nameOf(c)}</div>
                                    <div className="mt-[2px] truncate text-[14px] text-text-subtle">
                                        {eventNames(c.bookings).length > 0 ? `Event · ${eventNames(c.bookings).join(', ')}` : `${count} booking${count === 1 ? '' : 's'}`}, since {fmtDate(c.since, true)}
                                    </div>
                                </div>
                                <div className="shrink-0 text-right">
                                    <div className="text-[15.5px] font-semibold text-text-light whitespace-nowrap">{moneyShort(c.paid) || '—'}</div>
                                    {owedLabel(c) && <div className="text-[14px] due-soon-text whitespace-nowrap">{moneyShort(c.owed)} unpaid</div>}
                                </div>
                            </div>
                            <div className="lg:hidden max-sm:hidden">
                                <div className="flex items-baseline justify-between gap-3">
                                    <span className="text-[14px] text-text-light truncate">{nameOf(c)}</span>
                                    <span className="text-[14px] text-text-light tabular-nums whitespace-nowrap">{spentLabel(c)}</span>
                                </div>
                                {eventNames(c.bookings).length > 0 && <div className="text-[12.5px] text-text-subtle truncate">Event · {eventNames(c.bookings).join(', ')}</div>}
                                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[12.5px] text-text-subtle">
                                    <span className="truncate tabular-nums">{[c.clientId, c.phone ? fmtPhone(c.phone) : c.email, `${count} booking${count === 1 ? '' : 's'}`, `since ${fmtDate(c.since, true)}`].filter(Boolean).join(' · ')}</span>
                                    {owedLabel(c) && <span className="whitespace-nowrap">{owedLabel(c)} unpaid</span>}
                                </div>
                            </div>
                            <div className="hidden lg:block text-[13px] text-text-subtle tabular-nums truncate">{c.clientId}</div>
                            <div className="hidden lg:block min-w-0">
                                <span className="block text-[14px] text-text-light truncate">{nameOf(c)}</span>
                                {/* who booked an event: which one(s), in a grey line under the name */}
                                {eventNames(c.bookings).length > 0 && <span className="block text-[12.5px] text-text-subtle truncate" title={eventNames(c.bookings).join(', ')}>Event · {eventNames(c.bookings).join(', ')}</span>}
                            </div>
                            <div className="hidden lg:block text-[14px] text-text-light tabular-nums truncate">{c.phone ? fmtPhone(c.phone) : '-'}</div>
                            <div className="hidden lg:block text-[14px] text-text-light truncate" title={c.email || undefined}>{c.email || '-'}</div>
                            <div className="hidden lg:block lg:text-center text-[14px] text-text-light tabular-nums">{count}</div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">
                                {spentLabel(c)}
                                {/* what they still owe, only when they do */}
                                {owedLabel(c) && <div className="text-[14px]">{owedLabel(c)} unpaid</div>}
                            </div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">{fmtDate(c.since, true)}</div>
                            <div className="hidden lg:block lg:text-right text-[14px] text-text-light tabular-nums">{fmtDate(c.lastSeen, true)}</div>
                        </button>
                    );
                })}
            </div>

            </>}
            {/* detail modal */}
            {selected && (() => {
                const next = nextOf(selected);
                const shared = sharing(selected);
                const copy = (text: string) => { navigator.clipboard?.writeText(text).catch(() => {}); };
                const BTN = 'inline-flex items-center h-8 px-3 rounded-lg border border-adm-line-2 bg-surface-1 text-[13px] font-semibold text-text-light hover:bg-adm-hover';
                const CARD = 'rounded-xl border border-adm-line bg-surface-1';
                const initials = selected.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
                // Booking history: grouped by the month it was booked, each row with its booking
                // date (as plain text), the service, the session's own date (or when a
                // reading was sent), the amount and one word for how it stands.
                const jktDay = (iso?: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) : '');
                // their chat bundles' questions not used yet (oldest bundle's date)
                const qLeft = selected.bookings.reduce((acc, b) => {
                    const q = b.status !== 'cancelled' && b.paymentStatus === 'paid' ? bundleState(b) : null;
                    if (!q || !q.left) return acc;
                    return { left: acc.left + q.left, since: acc.since && acc.since < (b.paidAt || b.createdAt) ? acc.since : (b.paidAt || b.createdAt) };
                }, { left: 0, since: '' });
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
                    <Dialog size="page" fixedBody phoneNoHead onClose={() => setSelected(null)} label={`Customer ${selected.name}`} title={nameOf(selected)}
                        phoneFooter={editOpen ? undefined : selected.phone
                            ? <a href={`https://wa.me/${normPhone(selected.phone)}`} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-2 h-[44px] rounded-[10px] bg-[#25D366] text-[#1F1A2B] text-[15px] font-semibold"><FaWhatsapp size={18} />WhatsApp</a>
                            : selected.email ? <a href={`mailto:${selected.email}`} className="inline-flex items-center justify-center h-[44px] rounded-[10px] border border-adm-line-2 bg-surface-1 text-[15px] font-semibold text-text-light">Email</a> : undefined}
                        head={<div>
                            {/* who they are: their initials, the name with where they're from, the id and
                                since when under it; how to reach them, Edit and close on the right */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                                <span aria-hidden className="grid place-items-center w-14 h-14 shrink-0 rounded-full text-white font-serif text-[22px] font-bold"
                                    style={{ background: 'linear-gradient(135deg,#8E63C7,#5B3590)' }}>{initials}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                        <span className="font-serif text-[24px] sm:text-[28px] font-bold leading-tight text-text-light truncate">{nameOf(selected)}</span>
                                        {[...selected.markets].sort().reverse().map((m) => (
                                            <span key={m} className="rounded-full bg-adm-hover px-2.5 py-0.5 text-[12px] font-semibold text-text-subtle">{m === 'ID' ? 'Indonesia' : 'Global'}</span>
                                        ))}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-text-subtle tabular-nums">
                                        <button type="button" onClick={() => copy(selected.clientId)} title="Copy customer id" className="inline-flex items-center gap-1 hover:text-lilac">{selected.clientId}<Copy size={11} /></button>
                                        {selected.since && <span>· customer since {fmtDate(selected.since, true)}</span>}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    {selected.phone && (
                                        <a href={`https://wa.me/${normPhone(selected.phone)}`} target="_blank" rel="noopener noreferrer" title="Open WhatsApp"
                                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1fbe5b] text-[#0b2e17] text-[13px] font-semibold"><FaWhatsapp size={15} />WhatsApp</a>
                                    )}
                                    {selected.email && (
                                        <a href={`mailto:${selected.email}`} className={BTN}>Email</a>
                                    )}
                                    {!editOpen && <button type="button" onClick={() => setEditOpen(true)} className={BTN}>Edit</button>}
                                    <DialogIconButton label="Close" onClick={() => setSelected(null)}><X size={18} /></DialogIconButton>
                                </div>
                            </div>
                            {/* their four numbers in a strip, split by hairlines */}
                            <div className="mt-5 -mb-5 grid grid-cols-2 sm:grid-cols-4 border-t border-adm-line">
                                {[
                                    { k: 'Bookings', v: <>{liveCount(selected)}</> },
                                    { k: 'Paid', v: lines(spentLabel(selected)) },
                                    { k: 'Not paid', v: owedLabel(selected) ? <span className="due-soon-text">{lines(owedLabel(selected))}</span> : <span className="text-text-subtle">—</span> },
                                    { k: 'Last booking', v: <>{selected.lastSeen ? fmtDate(selected.lastSeen, true) : '—'}</> },
                                ].map((t, i) => (
                                    <div key={t.k} className={`min-w-0 py-3 ${i % 2 ? 'pl-5 border-l border-adm-line' : i ? 'sm:pl-5 sm:border-l border-adm-line' : ''}`}>
                                        <div className="text-[12.5px] text-text-subtle">{t.k}</div>
                                        <div className="mt-1 text-[18px] font-bold tabular-nums text-text-light leading-snug">{t.v}</div>
                                    </div>
                                ))}
                            </div>
                        </div>}>
                        <div className="flex-1 min-h-0 overflow-y-auto" data-lenis-prevent>
                        {/* on a phone (the board 'Admin on mobile', compact): the name with where they're from and the id,
                            Edit and close; then three numbers on one line, all scrolling with the rest */}
                        <div className="sm:hidden">
                            <div className="flex items-center gap-1 min-h-[58px] pl-4 pr-1.5 py-1.5">
                                <div className="flex-1 min-w-0">
                                    <div className="font-serif text-[22px] font-bold leading-[1.15] text-text-light truncate">{nameOf(selected)}</div>
                                    <div className="text-[14px] text-text-subtle truncate">{[...[...selected.markets].sort().reverse().map((m) => m === 'ID' ? 'Indonesia' : 'Global'), selected.clientId].join(', ')}</div>
                                </div>
                                {!editOpen && <button type="button" onClick={() => setEditOpen(true)} className="shrink-0 h-[44px] px-2.5 text-[15px] font-semibold text-lilac">Edit</button>}
                                <button type="button" aria-label="Close" onClick={() => setSelected(null)} className="grid place-items-center w-[44px] h-[44px] shrink-0 text-text-subtle"><X size={20} /></button>
                            </div>
                            <div className="grid grid-cols-3 border-y border-adm-line">
                                {[
                                    { k: 'Bookings', v: <>{liveCount(selected)}</> },
                                    { k: 'Paid', v: lines(moneyShort(selected.paid) || '—') },
                                    { k: 'Not paid', v: owedLabel(selected) ? <span className="due-soon-text">{lines(moneyShort(selected.owed))}</span> : 'Nothing' },
                                ].map((t, i) => (
                                    <div key={t.k} className={`min-w-0 py-[7px] ${i ? 'pl-3 border-l border-adm-line' : 'pl-4'}`}>
                                        <div className="text-[13.5px] text-text-subtle">{t.k}</div>
                                        <div className="text-[16px] font-bold tabular-nums text-text-light">{t.v}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                        {/* overview, on a soft tint: their details and what they book, side by side */}
                        <div className="border-t border-adm-line px-5 sm:px-6 py-4 max-sm:border-t-0 max-sm:px-4 max-sm:pt-2 max-sm:pb-2.5 max-sm:!bg-transparent" style={{ background: `color-mix(in srgb, ${PLUM} 4%, var(--adm-surface-1))` }}>
                            {editOpen ? (
                                <div className={CARD}>
                                    <EditCustomer key={`edit-${selected.key}`} c={selected} dob={dob || ''} onCancel={() => setEditOpen(false)}
                                        onSaved={(firstId) => { setEditOpen(false); pendingRef.current = firstId; load(); }} />
                                </div>
                            ) : (
                            <div className="grid md:grid-cols-2 gap-4">
                                <div className={`${CARD} px-4 py-3.5 max-sm:!border-0 max-sm:!rounded-none max-sm:!bg-transparent max-sm:!shadow-none max-sm:p-0`}>
                                    <div className="mb-1 text-[17px] font-bold text-text-light max-sm:hidden">Details</div>
                                    {[
                                        { k: 'WhatsApp', v: selected.phone ? fmtPhone(selected.phone) : '' },
                                        { k: 'Email', v: selected.email || '' },
                                        { k: 'Date of birth', v: birth ? `${birth.text}${birth.age > 0 ? ` · ${birth.age}` : ''}` : '' },
                                        // a chat bundle with questions still to use (no expiry): seen as soon as they message
                                        ...(selected.since ? [{ k: 'Customer since', v: fmtDate(selected.since, true), phone: true }] : []),
                                        ...(qLeft.left ? [{ k: 'Questions left', v: <>{qLeft.left} <span className="text-text-subtle">· Chat, bought {fmtDate(qLeft.since, true)}</span></> }] : []),
                                    ].map((r: { k: string; v: React.ReactNode; phone?: boolean }, i) => (
                                        <div key={r.k} className={`flex items-baseline justify-between gap-3 py-2 max-sm:items-center max-sm:justify-start max-sm:min-h-[32px] max-sm:py-0.5 max-sm:border-0 ${r.phone ? 'sm:hidden' : ''} ${i ? 'border-t border-adm-line' : ''}`}>
                                            <span className="shrink-0 text-[13px] text-text-subtle max-sm:w-[112px] max-sm:text-[14px]">{r.k}</span>
                                            <span className="min-w-0 text-right max-sm:text-left text-[14px] max-sm:text-[15px] text-text-light tabular-nums break-all">{r.v || <span className="text-text-subtle"><span className="max-sm:hidden">—</span><span className="sm:hidden">Not given</span></span>}</span>
                                        </div>
                                    ))}
                                    {/* their next session, a click away */}
                                    {next && (
                                        <button type="button" onClick={() => setOpenBooking(next.id)}
                                            className="group w-full flex items-baseline justify-between gap-3 py-2 border-t border-adm-line text-left">
                                            <span className="shrink-0 text-[13px] text-text-subtle">Next session</span>
                                            <span className="min-w-0 inline-flex items-center gap-1 text-[14px] font-semibold text-lilac tabular-nums truncate group-hover:underline">{sessionWhen(next)}<ChevronRight size={14} className="shrink-0" /></span>
                                        </button>
                                    )}
                                    {/* different names on the same number or email: kept apart, shown here */}
                                    {shared.length > 0 && (
                                        <p className="pt-2.5 border-t border-adm-line text-[12.5px] text-text-subtle">
                                            Same {shared.some((o) => o.contacts.some((t) => t.startsWith('p:') && selected.contacts.includes(t))) ? 'number' : 'email'} as{' '}
                                            {shared.map((o, i) => (
                                                <React.Fragment key={o.key}>{i > 0 && ', '}
                                                    <button type="button" onClick={() => setSelected(o)} className="text-lilac hover:underline">{o.name}</button>
                                                </React.Fragment>
                                            ))}
                                        </p>
                                    )}
                                </div>
                                <div className={`${CARD} px-4 py-3.5 max-sm:!border-0 max-sm:!rounded-none max-sm:!bg-transparent max-sm:!shadow-none max-sm:p-0 max-sm:-mx-4 max-sm:px-4 max-sm:pt-2.5 max-sm:border-t-[6px] max-sm:!border-adm-hover max-sm:[&_.grid]:text-[14px]`}>
                                    <div className="mb-3 text-[17px] font-bold text-text-light max-sm:mb-2 max-sm:text-[15px]">What they book</div>
                                    {tastes.length ? (() => {
                                        const total = tastes.reduce((n, [, x]) => n + x, 0);
                                        return (<>
                                            <div className="flex h-4 rounded-full overflow-hidden gap-[3px]" role="img" aria-label="Bookings by service">
                                                {tastes.map(([name, n]) => <span key={name} style={{ flex: n, background: colorFor(svcOf.get(name) || '') }} />)}
                                            </div>
                                            {/* on a phone: one line under the bar, a dot, a short name and the count (the board 'Admin on mobile') */}
                                            <div className="sm:hidden mt-2.5 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[13px] text-text-light">
                                                {tastes.map(([name, n]) => (
                                                    <span key={name} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorFor(svcOf.get(name) || '') }} />
                                                        {name.replace(/ Reading$/, '').replace(/^Pay as you like$/, 'Pay any')} <span className="tabular-nums">{n}</span>
                                                    </span>
                                                ))}
                                            </div>
                                            <div className="mt-2.5 max-sm:hidden">
                                                {tastes.map(([name, n], i) => (
                                                    <div key={name} className={`grid grid-cols-[10px_minmax(0,1fr)_2rem_2.75rem] items-center gap-x-2.5 py-1.5 text-[13px] ${i ? 'border-t border-adm-line' : ''}`}>
                                                        <span className="w-2 h-2 rounded-full" style={{ background: colorFor(svcOf.get(name) || '') }} />
                                                        <span className="truncate text-text-light">{name}</span>
                                                        <span className="text-right tabular-nums text-text-light">{n}</span>
                                                        <span className="text-right tabular-nums text-text-subtle">{Math.round((n / total) * 100)}%</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </>);
                                    })() : <p className="text-[13px] text-text-subtle">Nothing booked yet.</p>}
                                </div>
                            </div>
                            )}
                        </div>
                        {/* booking history: its own white section under a full-width line */}
                        <div className="border-t border-adm-line px-5 sm:px-6 pt-4 pb-5 max-sm:border-t-0 max-sm:px-4 max-sm:pt-0 max-sm:pb-4">
                            <div className="mb-3 text-[17px] font-bold text-text-light max-sm:hidden">Booking history <span className="font-normal text-text-subtle">· {selected.bookings.length}</span></div>
                            {(() => {
                                // as many rows as fit the screen with the page arrows still in view (7 at most)
                                const PER = Math.max(4, Math.min(7, Math.floor(((typeof window !== 'undefined' ? window.innerHeight : 900) * 0.96 - 520) / 42)));
                                const items = months.flatMap((m) => m.items);
                                const pages = Math.max(1, Math.ceil(items.length / PER));
                                const page = Math.min(histPage, pages - 1);
                                const shown = items.slice(page * PER, page * PER + PER);
                                const COLS = 'grid grid-cols-[minmax(0,1fr)_auto_auto] md:grid-cols-[7rem_6.5rem_minmax(0,1.1fr)_minmax(0,1fr)_7.5rem_5.5rem_6rem] gap-x-4 items-center';
                                const arrow = (label: string, to: number, off: boolean, ch: string) => (
                                    <button type="button" aria-label={label} disabled={off} onClick={() => setHistPage(to)}
                                        className="grid place-items-center w-[30px] h-[30px] rounded-lg border border-adm-line-2 bg-surface-1 text-[15px] font-semibold text-text-light hover:bg-adm-hover disabled:text-text-subtle/50 disabled:hover:bg-surface-1">{ch}</button>
                                );
                                const STATUS_WORD: Record<string, [string, string]> = { pending: ['Pending', 'due-soon-text'], confirmed: ['Confirmed', 'text-[#2F7A4F]'], done: ['Done', 'text-[#2C6493]'], cancelled: ['Cancelled', 'text-text-subtle'] };
                                return (<>
                                    {/* on a phone: a card, each booking on two lines (service and amount, then date and status) */}
                                    <div className="sm:hidden -mx-4 px-4 pt-2.5 border-t-[6px] border-adm-hover">
                                        <div className="mb-0.5 text-[15px] font-bold text-text-light">Booking history <span className="font-normal text-text-subtle">· {selected.bookings.length}</span></div>
                                        {shown.map((b, i) => {
                                            const amt = amountForBooking(b);
                                            const day = b.date || jktDay(b.createdAt);
                                            const [word, cls] = STATUS_WORD[b.status] || [b.status, 'text-text-subtle'];
                                            return (
                                                <button key={b.id} type="button" onClick={() => setOpenBooking(b.id)} className={`block w-full min-h-[46px] py-[5px] text-left text-[15px] text-text-light tabular-nums ${i ? 'border-t border-adm-line' : ''}`}>
                                                    <span className="flex justify-between gap-3">
                                                        <span className="min-w-0 flex items-center gap-2"><span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} /><span className="truncate">{serviceGroup(b)}</span></span>
                                                        <span className={`shrink-0 ${b.status === 'cancelled' ? 'text-text-subtle line-through decoration-1' : ''}`}>{amt ? fmtShort(amt.amount, amt.currency) : '—'}</span>
                                                    </span>
                                                    <span className="mt-px ml-4 flex justify-between gap-3 text-[14px] text-text-subtle">
                                                        <span>{day ? fmtDate(day, true) : '—'}</span>
                                                        <span className={`font-semibold ${cls}`}>{word}</span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        {pages > 1 && (
                                            <div className="flex items-center justify-between py-2 border-t border-adm-line text-[14px] text-text-subtle">
                                                <span>{page * PER + 1}–{Math.min(items.length, page * PER + PER)} of {items.length}</span>
                                                <span className="flex gap-2">
                                                    <button type="button" aria-label="Newer bookings" disabled={page === 0} onClick={() => setHistPage(page - 1)} className="grid place-items-center w-[44px] h-[44px] rounded-[10px] border border-adm-line-2 text-[18px] font-semibold text-text-light disabled:text-text-subtle/50">‹</button>
                                                    <button type="button" aria-label="Older bookings" disabled={page >= pages - 1} onClick={() => setHistPage(page + 1)} className="grid place-items-center w-[44px] h-[44px] rounded-[10px] border border-adm-line-2 text-[18px] font-semibold text-text-light disabled:text-text-subtle/50">›</button>
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                    <div className={`${CARD} overflow-hidden max-sm:hidden`}>
                                        <div className={`hidden md:grid ${COLS} px-5 py-3 border-b border-adm-line text-[12.5px] font-semibold text-text-subtle`} style={{ background: `color-mix(in srgb, ${PLUM} 4%, var(--adm-surface-1))` }}>
                                            <span className="text-text-light">Date ↓</span><span>ID</span><span>Service</span><span>Sub-service</span><span className="text-right">Amount</span><span>Payment</span><span>Booking</span>
                                        </div>
                                        <ol className="divide-y divide-adm-line">
                                            {shown.map((b) => {
                                                const amt = amountForBooking(b);
                                                const day = b.date || jktDay(b.createdAt);
                                                const off = b.status === 'cancelled';
                                                return (
                                                    <li key={b.id}>
                                                        <button type="button" onClick={() => setOpenBooking(b.id)}
                                                            className={`w-full ${COLS} px-5 py-2.5 md:py-0 md:h-11 text-left text-[14px] hover:bg-adm-hover transition-colors`}>
                                                            <span className="hidden md:block text-text-subtle tabular-nums whitespace-nowrap">{day ? fmtDate(day, true) : '—'}</span>
                                                            <span className="hidden md:block text-text-subtle truncate">{b.ref || '—'}</span>
                                                            <span className={`min-w-0 flex items-center gap-2 ${off ? 'text-text-subtle' : 'text-text-light'}`}>
                                                                <span aria-hidden className={`w-2 h-2 shrink-0 rounded-full ${off ? 'opacity-50' : ''}`} style={{ background: colorFor(b.serviceId) }} />
                                                                <span className="min-w-0">
                                                                    <span className="block truncate">{serviceGroup(b)}</span>
                                                                    {/* (on a phone: the sub-service and date under it) */}
                                                                    <span className="md:hidden block truncate text-[12.5px] text-text-subtle tabular-nums">{[subServiceOf(b), day ? fmtDate(day, true) : ''].filter(Boolean).join(' · ')}</span>
                                                                </span>
                                                            </span>
                                                            <span className="hidden md:block text-text-subtle truncate">{subServiceOf(b) || '—'}</span>
                                                            <span className={`text-right tabular-nums whitespace-nowrap ${off ? 'text-text-subtle line-through decoration-1' : 'text-text-light'}`}>{amt ? fmtMoney(amt.amount, amt.currency) : '—'}</span>
                                                            <span className={`hidden md:block ${off ? 'opacity-50' : ''}`}><PayBadge paid={b.paymentStatus === 'paid'} dp={!!b.deposit} /></span>
                                                            <span><StatusBadge status={b.status} /></span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ol>
                                        {pages > 1 && (
                                            <div className="flex items-center justify-between px-5 py-2.5 border-t border-adm-line text-[13px] text-text-subtle" style={{ background: `color-mix(in srgb, ${PLUM} 4%, var(--adm-surface-1))` }}>
                                                <span><b className="font-semibold text-text-light tabular-nums">{page * PER + 1}–{Math.min(items.length, page * PER + PER)}</b> of {items.length}</span>
                                                <span className="flex items-center gap-1.5">
                                                    {arrow('Newer bookings', page - 1, page === 0, '‹')}
                                                    {arrow('Older bookings', page + 1, page >= pages - 1, '›')}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </>);
                            })()}
                        </div>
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
