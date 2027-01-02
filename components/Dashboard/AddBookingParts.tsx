import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import FloatingList from './ui/FloatingList';
import { getAllBookings, Booking } from '../../services/booking';
import { eventNames } from './lib/customers';
import { emailOf, fmtPhone } from './lib/format';
import { matchCustomers } from './lib/calendarEntry';

// What the two ways of adding a booking share: the full Add booking (BookingsView.tsx) and
// the small one that opens from a time dragged on the calendar (QuickAdd.tsx).

// Pull a display phone / a canonical key out of a free-text contact field
// (matches how CustomersView groups clients, so the two stay in sync).
export const extractPhone = (contact?: string) => {
    if (!contact) return '';
    const m = contact.match(/WA:\s*([+\d][\d\s-]*)/i);
    return (m ? m[1] : (contact.match(/[+]?\d[\d\s-]{6,}/)?.[0] || '')).trim();
};
export const normPhone = (p: string) => p.replace(/\D/g, '');
export const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** an event's length from its start and end time ('19:00', '23:00'), past midnight too; 0 when either is missing */
export const spanMin = (start: string, end: string) => {
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return 0;
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const d = m(end) - m(start);
    return d > 0 ? d : d + 1440;
};
/** an event's end time from its start and length */
export const endOf = (start?: string, dur?: number) => {
    if (!start || !/^\d{2}:\d{2}$/.test(start) || !dur) return '';
    const t = (Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + dur) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export type Client = { key: string; name: string; contact: string; phone: string; email: string; count: number; events: string[] };
// a phone written any way (0812…, 62812…, +62 812…) → the same digits
export const phoneTail = (p: string) => normPhone(p).replace(/^(62|0)/, '');

// Who it may be: name words that start with what's typed first, then a name containing it,
// a phone with those digits, an email; then the calendar-style guess ("ika" → "Ika Putri").
export const searchClients = (q: string, clients: Client[], max = 6): Client[] => {
    const t = q.trim().toLowerCase();
    if (!t) return clients.slice(0, 5); // the most recent
    const digits = phoneTail(t);
    const scored = clients.map((c) => {
        const n = c.name.toLowerCase();
        let s = 0;
        if (n.split(/\s+/).some((w) => w.startsWith(t)) || n.startsWith(t)) s = 3;
        else if (n.includes(t)) s = 2;
        else if (digits.length >= 3 && phoneTail(c.phone).includes(digits)) s = 2;
        else if (c.email.toLowerCase().includes(t) || c.contact.toLowerCase().includes(t) || c.events.some((e) => e.toLowerCase().includes(t))) s = 1;
        return { c, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.c.count - a.c.count).map((x) => x.c);
    matchCustomers(q, clients.filter((c) => c.name)).forEach((c) => { if (!scored.includes(c)) scored.push(c); });
    return scored.slice(0, max);
};

export const fmtAmt = (n: number, c: 'IDR' | 'USD') => c === 'USD' ? `$${n}` : `Rp ${n.toLocaleString('id-ID')}`;
export const rupiah = (digits: string) => (digits ? `Rp ${Number(digits).toLocaleString('id-ID')}` : '');
export const onlyDigits = (v: string) => v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
export const F8 = 'w-full h-8 rounded-lg border border-adm-line-2 bg-surface-1 px-3 text-sm text-text-light focus:border-lilac focus:outline-none max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px]';
export const CHIP = (on: boolean) => `inline-flex items-center h-8 px-3 rounded-lg border text-[13px] font-semibold whitespace-nowrap transition-colors max-sm:h-[32px] max-sm:rounded-[10px] max-sm:px-3.5 max-sm:text-[14px] max-sm:font-medium ${on ? 'border-lilac/60 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'}`;
export type EvPay = 'unpaid' | 'dp' | 'paid';
export const EV_PAY: { id: EvPay; label: string }[] = [
    { id: 'unpaid', label: 'Not paid' }, { id: 'dp', label: 'DP paid' }, { id: 'paid', label: 'Paid in full' },
];

// Everyone who ever booked, one per phone (or contact), newest first. The page opening this
// may hold only recent bookings (Orders: 90 days, Sales: this month), so all of them are read here.
export const useClients = (bookings: Booking[]): Client[] => {
    const [everyone, setEveryone] = useState<Booking[]>(bookings);
    useEffect(() => {
        let live = true;
        getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 60_000 })
            .then((all) => { if (live && all.length) setEveryone(all); }).catch(() => { /* the page's own list will do */ });
        return () => { live = false; };
    }, []);
    return useMemo(() => {
        const map = new Map<string, Client>();
        [...everyone].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).forEach((b) => {
            if (b.extraFor) return; // extra time is part of a session, not another booking
            const phone = extractPhone(b.contact);
            const key = normPhone(phone) || (b.contact || '').trim().toLowerCase();
            if (!key) return;
            const c = map.get(key) || { key, name: b.name || '', contact: b.contact || '', phone, email: emailOf(b.contact), count: 0, events: [] };
            c.count++;
            // the events they booked, so typing "FOMO" finds who booked the FOMO Market
            eventNames([b]).forEach((e) => { if (!c.events.includes(e)) c.events.push(e); });
            map.set(key, c);
        });
        return [...map.values()].filter((c) => c.name);
    }, [everyone]);
};

/** the customer as chosen so far (handed from the small popup to the full one) */
export type WhoSoFar = { picked: Client | null; creating: boolean; query: string; typedName: string; typedContact: string };
// One search box: pick someone, or "+ New customer" to type their details.
export const useCustomerPick = (clients: Client[], start: { picked?: Client | null; query?: string; guess?: string } = {}, kept?: WhoSoFar) => {
    const [picked, setPicked] = useState<Client | null>(kept ? kept.picked : start.picked || null);
    const [creating, setCreating] = useState(kept?.creating || false);
    const [query, setQuery] = useState(kept?.query ?? start.query ?? '');
    const [guessed, setGuessed] = useState(!kept && Boolean(start.query));
    const [open, setOpen] = useState(false);
    const [hi, setHi] = useState(0);
    const [name, setName] = useState(kept?.typedName || '');
    const [contact, setContact] = useState(kept?.typedContact || '');
    const results = useMemo(() => searchClients(query, clients), [query, clients]);
    const choose = (c: Client | null) => {
        setOpen(false);
        setGuessed(false);
        if (c) { setPicked(c); setCreating(false); return; }
        setCreating(true); setName(query.trim()); setContact('');
    };
    const change = () => { setPicked(null); setCreating(false); setQuery(''); setOpen(true); setHi(0); };
    const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
        const n = results.length + 1; // + New customer
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((hi + 1) % n); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setHi((hi - 1 + n) % n); }
        else if (e.key === 'Enter') { e.preventDefault(); choose(hi < results.length ? results[hi] : null); }
        else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
    };
    const customerName = picked ? picked.name : creating ? name.trim() : '';
    const customerContact = picked ? picked.contact : creating ? contact.trim() : '';
    return {
        guess: start.guess || '', picked, creating, query, guessed, open, hi, results, typedName: name, typedContact: contact,
        /** who it is, as it's saved ('' until someone is picked or typed) */
        name: customerName, contact: customerContact,
        setQuery, setGuessed, setOpen, setHi, setName, setContact, choose, change, onSearchKey,
        soFar: { picked, creating, query, typedName: name, typedContact: contact } as WhoSoFar,
    };
};

export const CustomerFields: React.FC<{
    who: ReturnType<typeof useCustomerPick>;
    row: (label: string, field: React.ReactNode, first?: boolean) => React.ReactNode;
    usd: boolean; autoFocus?: boolean; placeholder?: string;
    /** the small popup's 40px fields */
    small?: boolean;
}> = ({ who, row, usd, autoFocus = false, placeholder = 'Search name or number, or add a new one', small }) => {
    const { picked, creating, query, guessed, open, hi, results, typedName: name, typedContact: contact, setQuery, setGuessed, setOpen, setHi, setName, setContact, choose, change, onSearchKey } = who;
    // the field the customer suggestions float under
    const ref = useRef<HTMLInputElement>(null);
    const field = small ? `${F8} !h-[40px] sm:!text-[15px]` : F8;
    return (<>
        {picked ? row('Name', (
            <div className={`flex-1 min-w-0 flex items-center justify-between gap-3 ${small ? 'h-[40px]' : 'h-8'} px-3 rounded-lg border border-adm-line-2 bg-surface-1 max-sm:h-[36px] max-sm:rounded-[10px]`}>
                <span className={`min-w-0 truncate ${small ? 'text-[15px] max-sm:text-[14px]' : 'text-sm'} max-sm:text-[14px] text-text-light`}>{picked.name}{(picked.phone || picked.email) && <span className="max-sm:hidden text-text-subtle"> · {picked.phone ? fmtPhone(picked.phone) : picked.email}</span>}</span>
                <button type="button" onClick={change} className="shrink-0 text-[13px] max-sm:text-[13px] font-semibold text-lilac hover:underline">Change</button>
            </div>
        ), true) : creating ? (<>
            {row('Name', <div className="flex-1 min-w-0 flex items-center gap-3">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Name" autoFocus={!name && autoFocus} className={field} />
                <button type="button" onClick={change} className="shrink-0 text-[13px] max-sm:text-[12px] font-semibold text-lilac hover:underline">Find existing</button>
            </div>, true)}
            {row(usd ? 'Email' : 'WhatsApp', <input value={contact} onChange={(e) => setContact(e.target.value)} autoFocus={Boolean(name) && autoFocus}
                placeholder={usd ? 'name@email.com' : '0812…'} aria-label={usd ? 'Email' : 'WhatsApp'} className={field} />)}
        </>) : row('Name', (
            <div className="relative flex-1 min-w-0">
                {guessed && <div className="mb-1.5 text-[12.5px] max-sm:text-[12px] text-text-subtle">From your calendar: <span className="text-text-light">“{who.guess}”</span>. Pick who it is, or add them.</div>}
                <input ref={ref} value={query} autoFocus={autoFocus} autoComplete="off" placeholder={placeholder} aria-label="Search or add customer"
                    onChange={(e) => { setQuery(e.target.value); setGuessed(false); setOpen(true); setHi(0); }}
                    onClick={() => setOpen(true)} onFocus={(e) => { if (!small) setOpen(true); if (guessed) e.currentTarget.select(); }}
                    onBlur={() => setOpen(false)} onKeyDown={onSearchKey}
                    role="combobox" aria-expanded={open} aria-controls="mt-customer-list" className={field} />
                {open && (
                    <FloatingList anchor={ref} id="mt-customer-list">
                        {!query.trim() && results.length > 0 && <li className="px-3 pt-1 pb-0.5 text-[12px] text-text-subtle">Recent</li>}
                        {results.map((c, i) => (
                            <li key={c.key} role="option" aria-selected={hi === i}
                                onMouseDown={(e) => { e.preventDefault(); choose(c); }} onMouseEnter={() => setHi(i)}
                                className={`px-3 py-2 cursor-pointer flex items-baseline justify-between gap-3 ${hi === i ? 'bg-adm-hover' : ''}`}>
                                <span className="min-w-0 truncate text-sm text-text-light">{c.name}</span>
                                <span className="text-[13px] max-sm:text-[12px] text-text-subtle whitespace-nowrap tabular-nums">{c.phone ? fmtPhone(c.phone) : c.email}</span>
                            </li>
                        ))}
                        <li role="option" aria-selected={hi === results.length}
                            onMouseDown={(e) => { e.preventDefault(); choose(null); }} onMouseEnter={() => setHi(results.length)}
                            className={`px-3 py-2 cursor-pointer text-sm text-lilac flex items-center gap-1.5 ${results.length ? 'border-t border-adm-line' : ''} ${hi === results.length ? 'bg-adm-hover' : ''}`}>
                            <Plus size={14} className="shrink-0" /><span className="truncate">New customer{query.trim() ? <> “<span className="font-medium">{query.trim()}</span>”</> : ''}</span>
                        </li>
                    </FloatingList>
                )}
            </div>
        ), true)}
    </>);
};
