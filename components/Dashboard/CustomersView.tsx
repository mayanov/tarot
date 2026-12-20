import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import { SearchInput } from './ui/Field';
import { FilterBar, FilterMenu, MenuHead, MenuOption, ClearFilters } from './ui/Filters';
import { SortHead, useSort, compare } from './ui/SortHead';

const WHERE = { all: 'Anywhere', ID: 'Indonesia', Global: 'Abroad' } as const;
const SORT = { name: 'A–Z', spent: 'Top spenders', bookings: 'Most bookings', recent: 'Most recent' } as const;
import Dialog, { Section, KV, DialogIconButton } from './ui/Dialog';
import { ShareBar } from './ui/ShareChart';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronRight, MessageSquareText, Copy, X } from 'lucide-react';
import { getAllBookings, updateBookingDetails, Booking, BOOKINGS_CHANGED } from '../../services/booking';
import { InlineLoader } from './ui/InlineLoader';
import { amountForBooking, paymentParts, matchesSearch, fmtMoney, fmtDate, serviceLabel, sessionWhen, fmtPhone, nameOf, birthOf, serviceTitle, serviceGroup, subServiceOf } from './lib/format';
import { PayBadge, StatusBadge } from './lib/status';
import { colorFor } from './lib/serviceColor';
import { extractPhone, normPhone, extractEmail, contactTokens, groupBookings, moneyLabel, eventNames, type Money } from './lib/customers';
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
                <button type="button" onClick={onCancel} className="px-4 py-2 rounded-full text-sm text-text-subtle hover:text-text-light transition-colors">Cancel</button>
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-full bg-lilac text-white text-sm font-semibold hover:bg-lilac/90 disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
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
        <div className={popup ? '' : 'space-y-5 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col'}>
            {!popup && <>
            <PageHeader
                title="Customers"
                tone="money"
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
            <div className="rounded-2xl bg-surface-1 overflow-hidden lg:flex-1 lg:flex lg:flex-col">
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
                            className="w-full block lg:grid lg:grid-cols-[8rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_minmax(0,1fr)_8rem_7.5rem] lg:gap-4 px-4 lg:px-5 py-3 lg:py-3.5 text-left border-b border-adm-line last:border-0 hover:bg-adm-hover transition-colors items-center">
                            {/* narrow screens: name and what they paid, then one grey line with the rest */}
                            <div className="lg:hidden">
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
                // the header, drawn like a booking's: tinted, its pills, the name as a filled label
                const glass = { background: 'color-mix(in srgb, var(--adm-surface-1) 65%, transparent)' };
                const hPill = 'inline-block rounded-full border border-adm-line-2 px-2.5 py-px text-[12px] text-text-subtle';
                const copy = (text: string) => { navigator.clipboard?.writeText(text).catch(() => {}); };
                const boxTitle = (t: string) => <span className="normal-case tracking-normal text-[12px]">{t}</span>;
                const initials = selected.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
                // one figure of the summary, in a row split by hairlines
                const Stat: React.FC<{ label: string; children: React.ReactNode; sub?: React.ReactNode }> = ({ label, children, sub }) => (
                    <div className="min-w-0 px-4 first:pl-0 last:pr-0">
                        <div className="text-[12.5px] text-text-subtle">{label}</div>
                        <div className="mt-0.5 text-[18px] font-bold tracking-[-0.01em] text-text-light tabular-nums leading-snug truncate">{children}</div>
                        {sub && <div className="text-[12.5px] leading-snug tabular-nums mt-0.5">{sub}</div>}
                    </div>
                );
                // Booking history: grouped by the month it was booked, each row with its booking
                // date (as plain text), the service, the session's own date (or when a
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
                    ? { word: b.paymentStatus === 'paid' ? 'Cancelled · paid' : 'Cancelled', cls: 'due-late rounded-full px-2 py-0.5 -my-0.5 text-[12.5px] font-semibold' }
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
                    <Dialog size="xl" fixedBody onClose={() => setSelected(null)} label={`Customer ${selected.name}`} title={nameOf(selected)} accent={PLUM}
                        head={<div>
                            {/* the same header as a booking's: its id and pills, Edit and close on the
                                right, then the name as the label. Everything else is in the body. */}
                            <div className="flex items-center justify-between gap-3 min-h-9">
                                <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <button type="button" onClick={() => copy(selected.clientId)} title="Copy customer id" className="font-mono text-[12px] text-text-subtle hover:text-lilac mr-1">{selected.clientId}</button>
                                    {[...selected.markets].sort().reverse().map((m) => <span key={m} className={hPill} style={glass}>{m === 'ID' ? 'Indonesia' : 'Global'}</span>)}
                                    <span className={hPill} style={glass}>Customer</span>
                                </span>
                                <span className="flex items-center gap-1 -mr-2 shrink-0">
                                    {!editOpen && <button type="button" onClick={() => setEditOpen(true)} className="px-2 py-1 text-[13px] font-semibold text-lilac hover:underline">Edit</button>}
                                    <DialogIconButton label="Close" onClick={() => setSelected(null)}><X size={18} /></DialogIconButton>
                                </span>
                            </div>
                            <div className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                                <span className="font-serif text-[26px] sm:text-[28px] font-bold leading-tight rounded-xl px-3.5 py-0.5 text-white" style={{ background: PLUM }}>{nameOf(selected)}</span>
                                {/* their numbers in the band, beside the name (as a profile's header shows them) */}
                                <span className="flex divide-x divide-black/10 dark:divide-white/10 rounded-[14px] py-2" style={glass}>
                                    {[
                                        { k: 'Bookings', v: <>{liveCount(selected)}</> },
                                        { k: 'Paid', v: lines(spentLabel(selected)) },
                                        { k: 'Unpaid', v: owedLabel(selected) ? <span className="due-soon-text">{lines(owedLabel(selected))}</span> : <span className="text-text-subtle">—</span> },
                                        { k: 'Last booking', v: <>{selected.lastSeen ? fmtDate(selected.lastSeen, true) : '—'}</> },
                                    ].map((t) => (
                                        <span key={t.k} className="px-4 min-w-0">
                                            <span className="block text-[12px] font-semibold text-text-subtle whitespace-nowrap">{t.k}</span>
                                            <span className="block mt-0.5 text-[15px] font-semibold tabular-nums text-text-light whitespace-nowrap leading-snug">{t.v}</span>
                                        </span>
                                    ))}
                                </span>
                            </div>
                        </div>}>
                        {/* one column, the whole sheet scrolling: who they are (the facts on the left,
                            their next session and what they book on the right), then everything
                            they've booked under it, across the full width */}
                        <div className="flex-1 min-h-0 overflow-y-auto" data-lenis-prevent>
                        <div className="grid md:grid-cols-2 md:divide-x divide-adm-line border-b border-adm-line">
                        {/* who they are and how to reach them */}
                        {editOpen ? <EditCustomer key={`edit-${selected.key}`} c={selected} dob={dob || ''} onCancel={() => setEditOpen(false)}
                            onSaved={(firstId) => { setEditOpen(false); pendingRef.current = firstId; load(); }} /> :
                        <div className="shrink-0 px-5 sm:px-6 py-4">
                            {/* the facts, as on a booking: a label on the left, the value on the right */}
                            <div className="grid grid-cols-[104px_1fr] gap-x-3 gap-y-2 items-baseline text-[14px]">
                                <span className="text-[13px] text-text-subtle">WhatsApp</span>
                                <span className="flex items-baseline justify-between gap-3 text-text-light tabular-nums min-w-0">{selected.phone ? <>
                                    <span className="truncate">{fmtPhone(selected.phone)}</span>
                                    <a href={`https://wa.me/${normPhone(selected.phone)}`} target="_blank" rel="noopener noreferrer" title="Open WhatsApp"
                                        className="shrink-0 self-center inline-flex items-center gap-1 rounded-full bg-[#25D366] text-[#0b2e17] px-2.5 py-0.5 text-[12.5px] font-semibold hover:bg-[#1fbe5b]"><FaWhatsapp size={13} />Chat</a>
                                </> : <span className="text-text-subtle">—</span>}</span>
                                <span className="text-[13px] text-text-subtle">Email</span>
                                <span className="flex items-baseline justify-between gap-3 text-text-light min-w-0">{selected.email ? <>
                                    <span className="break-all">{selected.email}</span>
                                    <button type="button" onClick={() => copy(selected.email)} className="shrink-0 text-[13px] font-semibold text-lilac hover:underline">Copy</button>
                                </> : <span className="text-text-subtle">—</span>}</span>
                                {selected.since && <><span className="text-[13px] text-text-subtle">Customer since</span><span className="text-text-light tabular-nums">{fmtDate(selected.since, true)}</span></>}
                                <span className="text-[13px] text-text-subtle">Date of birth</span>
                                <span className="text-text-light tabular-nums">{birth ? <>{birth.text}{birth.age > 0 && <span className="ml-2 text-text-subtle">{birth.age} years</span>}</> : <span className="text-text-subtle">—</span>}</span>
                            </div>
                            {/* different names on the same number or email: kept apart, shown here */}
                            {shared.length > 0 && (
                                <p className="mt-3 text-[12.5px] text-text-subtle">
                                    Same {shared.some((o) => o.contacts.some((t) => t.startsWith('p:') && selected.contacts.includes(t))) ? 'number' : 'email'} as{' '}
                                    {shared.map((o, i) => (
                                        <React.Fragment key={o.key}>{i > 0 && ', '}
                                            <button type="button" onClick={() => setSelected(o)} className="text-lilac hover:underline">{o.name}</button>
                                        </React.Fragment>
                                    ))}
                                </p>
                            )}
                        </div>}

                        <div className="divide-y divide-adm-line border-t border-adm-line md:border-t-0">
                        {/* their next session, the thing to know first */}
                        {next && (
                            <Section className="shrink-0 !py-4">
                                <button type="button" onClick={() => setOpenBooking(next.id)}
                                    className="group w-full flex items-center gap-3 rounded-xl border border-adm-line-2 p-3.5 text-left hover:bg-adm-hover transition-colors">
                                    <span className="grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-lilac/15 text-lilac"><CalendarDays size={16} /></span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[12px] font-semibold text-text-subtle">Next session</span>
                                        <span className="block mt-1 text-[15px] font-semibold text-text-light tabular-nums">{sessionWhen(next)}</span>
                                        <span className="block text-[12.5px] text-text-subtle truncate">{serviceLabel(next)}</span>
                                    </span>
                                    <ChevronRight size={16} className="shrink-0 text-text-subtle group-hover:text-lilac transition-colors" />
                                </button>
                            </Section>
                        )}


                        {/* what they come for: each service, how often (cancelled ones left out), most first */}
                        {tastes.length > 0 && (
                            <Section className="shrink-0 !py-5" title={boxTitle('What they book')}>
                                <div className="pt-1"><ShareBar label="Bookings by service" items={tastes.map(([name, n]) => ({ name, n, color: colorFor(svcOf.get(name) || '') }))} /></div>
                            </Section>
                        )}
                        </div>
                        </div>
                        {/* everything they've booked, newest first: a small table like Sales (column
                            headings, the service with its dot and sub-service, payment and booking as pills) */}
                        <Section title={boxTitle('Booking history')} className="min-w-0 !pt-5 !pb-2">
                            {(() => {
                                const COLS = 'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1.1fr)_7.5rem_6rem_6.5rem] gap-x-4 md:gap-x-5';
                                return (<>
                                    <div className={`hidden md:grid ${COLS} pt-1 pb-2 text-[12px] font-semibold text-text-subtle border-b border-adm-line`}>
                                        <span>Booked</span><span>Service</span><span>Session / sent</span><span className="text-right">Amount</span><span>Payment</span><span>Booking</span>
                                    </div>
                                    {months.map((m) => (
                                        <div key={m.key}>
                                            <div className="pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-subtle">{m.label}</div>
                                            <ol className="divide-y divide-adm-line border-y border-adm-line">
                                                {m.items.map((b) => {
                                                    const amt = amountForBooking(b);
                                                    const booked = jktDay(b.createdAt);
                                                    const p = booked ? dayParts(booked) : null;
                                                    const second = secondDate(b);
                                                    const off = b.status === 'cancelled';
                                                    const sub = subServiceOf(b);
                                                    // their question (or Mayanov's note) stays in the booking; here an icon shows it on pointing
                                                    const said = b.question ? `“${b.question}”` : b.adminNote || '';
                                                    return (
                                                        <li key={b.id}>
                                                            <button type="button" onClick={() => setOpenBooking(b.id)}
                                                                className={`w-full ${COLS} gap-y-1 items-center py-2.5 text-left hover:bg-adm-hover transition-colors ${off ? 'opacity-60' : ''}`}>
                                                                <span className="hidden md:block text-[13px] tabular-nums text-text-subtle whitespace-nowrap">{p ? `${p.n} ${p.mon}` : '—'}</span>
                                                                <span className="min-w-0 flex items-center gap-2">
                                                                    <span aria-hidden className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} />
                                                                    <span className="min-w-0">
                                                                        <span className="flex items-center gap-1.5 text-[14px] font-medium text-text-light">
                                                                            <span className="truncate">{serviceGroup(b)}</span>
                                                                            {said && <span className="shrink-0 text-text-subtle" title={said}><MessageSquareText size={13} aria-hidden /><span className="sr-only">{b.question ? 'Their question: ' : 'Note: '}{said}</span></span>}
                                                                        </span>
                                                                        {sub && <span className="block truncate text-[12.5px] text-text-subtle">{sub}</span>}
                                                                        {/* (on a phone: when, under it) */}
                                                                        <span className="md:hidden block truncate text-[12.5px] text-text-subtle tabular-nums">{[p ? `Booked ${p.n} ${p.mon}` : '', second ? `${second.label} ${second.text}` : ''].filter(Boolean).join(' · ')}</span>
                                                                    </span>
                                                                </span>
                                                                <span className="hidden md:block min-w-0 truncate text-[13px] text-text-light tabular-nums">{second ? second.text : <span className="text-text-subtle">—</span>}</span>
                                                                <span className={`text-[14px] tabular-nums whitespace-nowrap text-right ${off ? 'line-through decoration-1' : 'text-text-light'}`}>{amt ? fmtMoney(amt.amount, amt.currency) : '—'}</span>
                                                                <span className="col-span-2 md:col-span-1 flex md:contents gap-1.5">
                                                                    <span><PayBadge paid={b.paymentStatus === 'paid'} dp={!!b.deposit} /></span>
                                                                    <span><StatusBadge status={b.status} /></span>
                                                                </span>
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ol>
                                        </div>
                                    ))}
                                </>);
                            })()}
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
