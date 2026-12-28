import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import EmptyState from './ui/EmptyState';
import { ChevronLeft, ChevronRight, ChevronDown, Plus, ArrowRight, Pencil, Mail, Check, RefreshCcw, CalendarDays, Send, Wallet, PenLine, Phone, Users, MessageSquare, Copy, X, Info } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import Dialog, { DialogIconButton, Section } from './ui/Dialog';
import PageHeader from './ui/PageHeader';
import { PhoneBar, PHONE_BAND, PHONE_ROW } from './ui/PhoneBar';
import { useFitRoom, fitHour } from './lib/useFitHour';
import QuietDay from './ui/QuietDay';
import Button, { IconButton, SOFT_BTN, PHONE_BTN } from './ui/Button';
import Card from './ui/Card';
import { FilterBar, ViewTabs, FilterMenu, MenuOption, PhoneTabs, PhoneFilter, PhoneFilterGroup, PhoneSelect, PhoneToolbar } from './ui/Filters';
import { SortHead, useSort, compare } from './ui/SortHead';
import { SearchInput } from './ui/Field';
import RowMenu, { type RowMenuItem } from './ui/RowMenu';
import FloatingList from './ui/FloatingList';
import { getAllBookings, daysAgoISO, rescheduleBooking, getCalendarEvents, createManualBooking, updatePaymentStatus, recordPayment, addExtraTime, payExtraTime, updateBookingDetails, BOOKINGS_CHANGED, Booking, CalEvent, SLOT_TIMES, CLOSING_TIME, slotNeed, type ServiceId } from '../../services/booking';
import { LoaderCard } from './ui/InlineLoader';
import WaConfirmButton, { waNumberOf, paymentRequestText, sendWaConfirmation, type WaField } from './WaConfirmButton';
import EmailConfirmButton from './EmailConfirmButton';
import BookingHistory from './BookingHistory';
import { amountForBooking, amountShort, fmtShort, paidOwed, paymentParts, refInWords, packageEn, SERVICE_NAME, fmtDate, fmtMoney, dayWord, nameOf, sessionTitle, shortLabel, detailOf, serviceTitle, serviceGroup, subServiceOf, packageOf, serviceLabel, amountLabel, paymentMethodOf, phoneOf, emailOf, orderClock, spanLabel, fmtPhone, soonMs, isSessionService } from './lib/format';
import { StatusSelect, StatusButton, PaymentPill, TimePill } from './lib/status';
import { sameCustomer, groupBookings, normPhone as waNumber, moneyLabel, eventNames, type Money } from './lib/customers';
import { openCustomerOf, openNewYearReading, newYearDraftNote } from './lib/nav';
import NewYearPdfCard from './NewYearPdfCard';
import BookingPapers from './BookingPapers';
import { replyLink } from './lib/reply';
import { bundleState } from '../../shared/chatBundle.js';
import { colorFor } from './lib/serviceColor';
import { readingTodo, orderTodo, type Todo } from './lib/notifications';
import { isSessionTitle, nameFromTitle, entryMinutes, serviceFromTitle, matchCustomers } from './lib/calendarEntry';

// Services offered — id drives revenue colour/stacking; name is the display label.
const MANUAL_SERVICES: { id: ServiceId; name: string }[] = [
    { id: 'chat', name: 'Konsultasi via Chat' },
    { id: 'call', name: 'Panggilan Suara & Video' },
    { id: 'meetup', name: 'Sesi Tatap Muka' },
    { id: 'newyear', name: 'New Year Reading' },
    { id: '3card', name: '3-Card Spread' },
    { id: '5card', name: '5-Card Deep' },
    // any amount, typed in by hand (no packages)
    { id: 'payl', name: 'Pay as you like' },
    // an event she reads at (a market, an office, a party): never booked on the site, only here;
    // named by the event, any amount, who booked it as the customer, no time
    { id: 'event', name: 'Event' },
];

// Packages per service (from the public pricelist) — picking one prefills the price.
type SvcOpt = { label: string; amount: number; currency: 'IDR' | 'USD'; durationMin?: number };
const SERVICE_OPTIONS: Record<string, SvcOpt[]> = {
    chat: [
        { label: '1 Pertanyaan', amount: 140000, currency: 'IDR' },
        { label: '3 Pertanyaan', amount: 315000, currency: 'IDR' },
    ],
    call: [
        { label: '30-Min Call', amount: 220000, currency: 'IDR', durationMin: 30 },
        { label: '60-Min Call', amount: 360000, currency: 'IDR', durationMin: 60 },
        // the global call (the Live Session on the English site): 30 min only, in dollars
        { label: 'Global · 30-Min Call', amount: 45, currency: 'USD', durationMin: 30 },
        // Admin-only add-on — intentionally NOT on the public pricelist.
        { label: 'Tambahan 15 Menit', amount: 110000, currency: 'IDR', durationMin: 15 },
    ],
    meetup: [
        { label: 'Jam Pertama', amount: 450000, currency: 'IDR', durationMin: 60 },
        { label: 'Jam Berikutnya (per jam)', amount: 360000, currency: 'IDR', durationMin: 60 },
        // admin-only add-ons, like the call's Tambahan 15 Menit
        { label: 'Tambahan 30 Menit', amount: 180000, currency: 'IDR', durationMin: 30 },
        { label: 'Tambahan 45 Menit', amount: 225000, currency: 'IDR', durationMin: 45 },
    ],
    newyear: [{ label: 'New Year Reading', amount: 250000, currency: 'IDR' }],
    '3card': [{ label: '3-Card Spread', amount: 12, currency: 'USD' }],
    '5card': [{ label: '5-Card Deep', amount: 20, currency: 'USD' }],
};

// Add booking's choices: extra time (Tambahan …) is added later, on the booking itself
const addOptions = (id: string) => (SERVICE_OPTIONS[id] || []).filter((o) => !/^Tambahan/.test(o.label));

// Pull a display phone / a canonical key out of a free-text contact field
// (matches how CustomersView groups clients, so the two stay in sync).
const extractPhone = (contact?: string) => {
    if (!contact) return '';
    const m = contact.match(/WA:\s*([+\d][\d\s-]*)/i);
    return (m ? m[1] : (contact.match(/[+]?\d[\d\s-]{6,}/)?.[0] || '')).trim();
};
const normPhone = (p: string) => p.replace(/\D/g, '');
const fmtAmt = (n: number, c: 'IDR' | 'USD') => c === 'USD' ? `$${n}` : `Rp ${n.toLocaleString('id-ID')}`;
const fmtOptPrice = (o: SvcOpt) => fmtAmt(o.amount, o.currency);
// an option's name in a word or two for the phone's boxes: "30-Min Call" → "30 min", "Global 30-Min Call" → "Global"
const optShort = (label: string) => /^global\b/i.test(label) ? 'Global'
    : packageEn(label).replace(' · ', ' ').replace(/(\d+)-Min\b/i, '$1 min').replace(/\s+(Call|Meetup|Chat|Live Session)$/i, '');

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;


const toISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
};
const startOfWeek = (d: Date) => {
    const x = new Date(d);
    const dow = (x.getDay() + 6) % 7; // Monday = 0
    x.setDate(x.getDate() - dow);
    x.setHours(0, 0, 0, 0);
    return x;
};
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fmtHour = (h: number) => `${String(h).padStart(2, '0')}:00`;
// 'YYYY-MM-DD' → 'dd Mon YYYY' (e.g. 08 Sep 2026)

// Grid window: covers all bookable starts (11:00–19:30) and their durations (sessions end by 20:00).
// (all 24 hours, like Google Calendar — the board 'Schedule, 24 hours')
const DAY_START = 0;
const DAY_END = 24 * 60;
const GRID_HOURS = (DAY_END - DAY_START) / 60;
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 + 1 }, (_, i) => DAY_START / 60 + i);
// an hour 48px tall, as in Google Calendar
const HOUR_PX = 48;
// where a day calendar opens: now a third of the way down when it's today, else 08:00
const openAt = (box: HTMLElement | null, showsToday: boolean, now: number) => {
    if (!box) return;
    const jkt = new Date(now + 7 * 3_600_000);
    const nowMin = jkt.getUTCHours() * 60 + jkt.getUTCMinutes();
    box.scrollTop = showsToday ? Math.max(0, (nowMin / 60) * HOUR_PX - box.clientHeight / 3) : 8 * HOUR_PX;
};
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const FLD = "w-full rounded-lg border border-adm-line-2 bg-bg-dark px-3 py-2 text-sm text-text-light focus:border-lilac focus:outline-none";
const LBL = "block text-[12.5px] font-medium text-text-subtle mb-1.5";
/** an event's length from its start and end time ('19:00', '23:00'), past midnight too; 0 when either is missing */
const spanMin = (start: string, end: string) => {
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return 0;
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const d = m(end) - m(start);
    return d > 0 ? d : d + 1440;
};
/** an event's end time from its start and length */
const endOf = (start?: string, dur?: number) => {
    if (!start || !/^\d{2}:\d{2}$/.test(start) || !dur) return '';
    const t = (Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + dur) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

// Sessions with a time of their own (they go on the calendar); readings and chats don't.
const TIMED = new Set(['call', 'meetup']);
const CHIP_NAME: Record<string, string> = {
    chat: 'Chat', call: 'Call', meetup: 'Meetup', newyear: 'New Year', '3card': '3-Card', '5card': '5-Card', payl: 'Pay as you like', event: 'Event',
};
// the Service dropdown's names
const SERVICE_LONG: Record<string, string> = {
    chat: 'Chat', call: 'Call', meetup: 'Meetup', newyear: 'New Year Reading', '3card': '3-Card Spread', '5card': '5-Card Deep', payl: 'Pay as you like', event: 'Event',
};
const chipCls = (on: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition-colors ${on ? 'border-lilac bg-lilac text-white' : 'border-adm-line-2 text-text-light hover:border-lilac/60'}`;
type Client = { key: string; name: string; contact: string; phone: string; email: string; count: number; events: string[] };
// a phone written any way (0812…, 62812…, +62 812…) → the same digits
const phoneTail = (p: string) => normPhone(p).replace(/^(62|0)/, '');
const dayShort = (iso: string) => parseISO(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
// what's still owed: an event with its DP in asks for the rest
const restLabel = (b: Booking) => {
    if (!b.deposit) return amountLabel(b);
    const a = amountForBooking(b);
    return a ? `rest ${fmtMoney(paidOwed(b).owed, a.currency)}` : amountLabel(b);
};
// '12 Oct' (a payment's day)
const fmtDayMon = (iso: string) => {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '';
};
const bookingsWord = (n: number) => `${n} booking${n === 1 ? '' : 's'}`;

// Who it may be: name words that start with what's typed first, then a name containing it,
// a phone with those digits, an email; then the calendar-style guess ("ika" → "Ika Putri").
const searchClients = (q: string, clients: Client[], max = 6): Client[] => {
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

// Add booking › Event: an event she reads at (never booked on the site). Laid out as the
// "Add an event" board: the event, who (name and phone, saved as a customer), its day, the
// price, and how much is paid: nothing yet, a DP (the rest due later), or all of it.
// No time, no calendar entry, no emails.
const rupiah = (digits: string) => (digits ? `Rp ${Number(digits).toLocaleString('id-ID')}` : '');
const onlyDigits = (v: string) => v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
// (the add-booking board: sections with a 17px title, fields 32px tall like the filters, choices as filter buttons)
const SEC = 'px-5 sm:px-6 pt-4 pb-1 max-sm:px-4 max-sm:pt-0 max-sm:first:pt-2.5';
// (on a phone no section titles: the labels on the left say it all — the board 'Admin on mobile', compact)
const SEC_T = 'text-[17px] font-bold text-text-light max-sm:hidden';
const F8 = 'w-full h-8 rounded-lg border border-adm-line-2 bg-surface-1 px-3 text-sm text-text-light focus:border-lilac focus:outline-none max-sm:h-[40px] max-sm:rounded-[10px] max-sm:text-[16px]';
const CHIP = (on: boolean) => `inline-flex items-center h-8 px-3 rounded-lg border text-[13px] font-semibold whitespace-nowrap transition-colors max-sm:h-[36px] max-sm:rounded-[10px] max-sm:px-3.5 max-sm:text-[15px] max-sm:font-medium ${on ? 'border-lilac/60 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'}`;
type EvPay = 'unpaid' | 'dp' | 'paid';
const EV_PAY: { id: EvPay; label: string }[] = [
    { id: 'unpaid', label: 'Not paid yet' }, { id: 'dp', label: 'DP paid' }, { id: 'paid', label: 'Paid in full' },
];
// Modal to record a booking taken manually (e.g. over WhatsApp). With `fromEntry`, it turns
// a session Mayanov put in her Google Calendar herself into a booking: its time comes from
// the entry, and the entry itself becomes the booking's (nothing new on her calendar).
// Laid out in the order she thinks of it: who, what, when, paid, then anything unusual
// tucked under "More options".
export const AddBookingModal: React.FC<{ bookings: Booking[]; fromEntry?: CalEvent; onClose: () => void; onCreated: (msg: string) => void }> = ({ bookings, fromEntry, onClose, onCreated }) => {
    const today = toISO(new Date());
    const entrySvc = fromEntry ? serviceFromTitle(fromEntry.title) : null;
    const entryMin = fromEntry ? entryMinutes(fromEntry) : 0;
    // the package closest to the entry's length (a 60-min call, not a 30-min one)
    const entryIdx = entrySvc
        ? Math.max(0, addOptions(entrySvc).reduce((best, o, i, arr) =>
            Math.abs((o.durationMin || 0) - entryMin) < Math.abs((arr[best].durationMin || 0) - entryMin) ? i : best, 0))
        : 0;
    // (nothing but the services until one is picked; a calendar entry already says which)
    const [serviceId, setServiceId] = useState<string>(entrySvc || '');
    const [detailIdx, setDetailIdx] = useState(entryIdx);
    const [customAmount, setCustomAmount] = useState('');
    const [customCur, setCustomCur] = useState<'IDR' | 'USD'>('IDR');
    const [tip, setTip] = useState('');
    const [orderDate, setOrderDate] = useState(fromEntry?.date || today);
    const [statusSet, setStatusSet] = useState<'confirmed' | 'done' | 'pending' | null>(null);
    const [payment, setPayment] = useState<'paid' | 'unpaid'>('paid');
    const [question, setQuestion] = useState('');
    const [eventName, setEventName] = useState('');
    const [evDate, setEvDate] = useState(today);
    // an event's start and end time (no calendar entry, no emails: an event has no session date)
    const [evStart, setEvStart] = useState('');
    const [evEnd, setEvEnd] = useState('');
    const [evPay, setEvPay] = useState<EvPay>('unpaid');
    const [evDp, setEvDp] = useState('');
    const [showNote, setShowNote] = useState(false);
    const [phoneTip, setPhoneTip] = useState(false);
    const [showDate, setShowDate] = useState(false);
    const [schedule, setSchedule] = useState(Boolean(fromEntry) || TIMED.has(serviceId));
    const [date, setDate] = useState(fromEntry?.date || today);
    const [time, setTime] = useState(fromEntry?.time || '11:00');
    const [durationMin, setDurationMin] = useState(fromEntry ? String(entryMin) : '60');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');

    // Everyone who ever booked, one per phone (or contact), newest first. The page opening this
    // may hold only recent bookings (Orders: 90 days, Sales: this month), so all of them are read here.
    const [everyone, setEveryone] = useState<Booking[]>(bookings);
    useEffect(() => {
        let live = true;
        getAllBookings(localStorage.getItem('authToken') || undefined, { maxAgeMs: 60_000 })
            .then((all) => { if (live && all.length) setEveryone(all); }).catch(() => { /* the page's own list will do */ });
        return () => { live = false; };
    }, []);
    const clients = useMemo(() => {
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

    // ── Customer: one search box. Pick someone, or "+ New customer" to type their details.
    // (a name only from an entry that looks like a session: "Finalize Website" isn't anyone)
    const guess = fromEntry && isSessionTitle(fromEntry.title) ? nameFromTitle(fromEntry.title) : '';
    const guessExact = guess ? clients.find((c) => c.name.trim().toLowerCase() === guess.toLowerCase()) : undefined;
    const [picked, setPicked] = useState<Client | null>(guessExact || null);
    const [creating, setCreating] = useState(false);
    // the field the customer suggestions float under
    const searchRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState(guessExact ? '' : guess);
    const [guessed, setGuessed] = useState(Boolean(guess) && !guessExact);
    const [open, setOpen] = useState(false);
    const [hi, setHi] = useState(0);
    const [name, setName] = useState('');
    const [contact, setContact] = useState('');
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

    // ── Service and package: the price comes from the package; Pay as you like is typed in.
    const opts = addOptions(serviceId);
    const isEvent = serviceId === 'event';
    // any amount, typed in: Pay as you like and an event
    const payl = serviceId === 'payl' || isEvent;
    const opt: SvcOpt | undefined = payl
        ? { label: '', amount: Math.max(0, Number(customAmount) || 0), currency: customCur }
        : opts[detailIdx] || opts[0];
    const baseAmount = opt?.amount || 0;
    const currency: 'IDR' | 'USD' = opt?.currency || 'IDR';
    const tipNum = Math.max(0, Number(tip) || 0);
    const total = baseAmount + tipNum;
    const pickService = (id: string) => {
        if (id === serviceId) return;
        // (the customer is chosen the same way for every service, an event too: it stays as picked)
        if (id === 'event' && !fromEntry) {
            if (customAmount) setCustomAmount(String(Math.round(Number(customAmount) * (customCur === 'USD' ? 0 : 1)) || ''));
        } else if (serviceId === 'event' && !fromEntry) {
            if (customAmount) setCustomCur('IDR');
        }
        setServiceId(id);
        setDetailIdx(0);
        if (!fromEntry) setSchedule(TIMED.has(id));
    };

    // Picking a timed session prefills its duration for calendar scheduling (a calendar
    // entry keeps its own length: that's when the session really is).
    useEffect(() => {
        if (!fromEntry && opt?.durationMin) setDurationMin(String(opt.durationMin));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serviceId, detailIdx]);

    // ── When: for sessions; Pay as you like may have one too (off unless switched on).
    // (an event is recorded without a time: who booked it, which event, the amount)
    const showWhen = !fromEntry && !isEvent && (TIMED.has(serviceId) || payl);
    const sessionDate = fromEntry ? fromEntry.date : schedule && showWhen ? date : '';
    // a session already over is Done unless she says otherwise
    // (an event without a time is just its money, so it's done)
    const status = statusSet || ((sessionDate && sessionDate < today) || (isEvent && !sessionDate) ? 'done' : 'confirmed');
    const STATUS_LABEL = { confirmed: 'Confirmed', done: 'Done', pending: 'Pending' } as const;

    const ready = Boolean(customerName) && baseAmount > 0;

    // ── An event (the "Add an event" board): the event, who, its day, the price, and how
    // much is paid (nothing yet, a DP with the rest due, or all of it). No time, no emails.
    const evTotal = Number(onlyDigits(customAmount)) || 0;
    const evDpNum = Number(evDp) || 0;
    const evRest = Math.max(0, evTotal - evDpNum);
    const evValidDate = /^\d{4}-\d{2}-\d{2}$/.test(evDate);
    const evReady = Boolean(eventName.trim() && customerName && evTotal > 0 && evValidDate && (evPay !== 'dp' || (evDpNum > 0 && evDpNum < evTotal)));
    const submitEvent = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr('');
        if (!eventName.trim()) { setErr('Type which event it is.'); return; }
        if (!customerName) { setErr('Pick the customer, or add a new one.'); return; }
        if (evTotal <= 0) { setErr('Type the price.'); return; }
        if (evPay === 'dp' && !(evDpNum > 0 && evDpNum < evTotal)) { setErr('The DP should be less than the price.'); return; }
        setBusy(true);
        try {
            const token = localStorage.getItem('authToken') || undefined;
            const ev = eventName.trim().replace(/\s*·\s*/g, ', ');
            const tel = customerContact;
            await createManualBooking({
                serviceId: 'event', serviceName: `Event · ${ev}`,
                name: customerName, contact: tel ? (/^(WA|Email):/i.test(tel) ? tel : `WA: ${tel}`) : '',
                amount: evTotal, currency: 'IDR', orderDate: today, status: 'done',
                paymentStatus: evPay === 'paid' ? 'paid' : 'unpaid',
                eventDate: evDate, ...(evPay === 'dp' ? { deposit: evDpNum } : {}),
                ...(evStart ? { time: evStart, durationMin: spanMin(evStart, evEnd) } : {}),
            }, token);
            onCreated(`Event added: ${ev}`);
        } catch {
            setErr('Failed to add the event.');
            setBusy(false);
        }
    };
    const eventForm = isEvent && !fromEntry;

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErr('');
        if (!customerName) { setErr(creating ? 'Type the customer’s name.' : 'Pick a customer, or add a new one.'); return; }
        if (baseAmount <= 0) { setErr(payl ? 'Type in the amount they pay.' : 'Pick a package.'); return; }
        setBusy(true);
        try {
            const token = localStorage.getItem('authToken') || undefined;
            const svc = MANUAL_SERVICES.find((s) => s.id === serviceId) || MANUAL_SERVICES[0];
            const detailLabel = opt?.label || '';
            // (the global call is saved as the English site names it, the Live Session)
            const serviceName = isEvent ? (eventName.trim() ? `Event · ${eventName.trim().replace(/\s*·\s*/g, ', ')}` : 'Event')
                : serviceId === 'call' && currency === 'USD' ? 'Live Session'
                : detailLabel && detailLabel !== svc.name ? `${svc.name} · ${detailLabel}` : svc.name;
            // Tip is folded into the recorded amount so the revenue report reflects
            // what the client actually paid; it's also noted for reference.
            const tipNote = tipNum > 0 ? `Tip ${fmtAmt(tipNum, currency)}` : '';
            const notes = [question.trim(), tipNote].filter(Boolean).join(' · ');
            await createManualBooking({
                serviceId, serviceName,
                name: customerName, contact: customerContact, question: notes,
                amount: total, currency, orderDate, status, paymentStatus: payment,
                ...(fromEntry
                    ? { date: fromEntry.date, time: fromEntry.time, durationMin: entryMin, linkEventId: fromEntry.id }
                    : schedule && showWhen ? { date, time, durationMin: Number(durationMin) || 60 } : {}),
            }, token);
            onCreated(fromEntry ? 'Booking added, linked to your calendar entry' : 'Booking added');
        } catch (e2) {
            const m = e2 instanceof Error ? e2.message : '';
            setErr(m === 'LINKED' ? 'That calendar entry is already a booking.'
                : m === 'SLOT_TAKEN' ? 'Another booking is already at that time.' : 'Failed to add booking.');
            setBusy(false);
        }
    };

    // the board's layout: a section is a 17px title over rows of grey label left, field right
    const optLabel = serviceId === 'chat' ? 'Questions' : serviceId === 'call' || serviceId === 'meetup' ? 'Length' : 'Option';
    // (on a phone: a 76px label beside 44px fields, the board 'Admin on mobile')
    // the tip: on a computer a small field after the price; on a phone "+ Tip" first, the field once tapped
    const tipField = <>
        {!phoneTip && !tip && <button type="button" onClick={() => setPhoneTip(true)} className="sm:hidden h-[40px] px-3 rounded-[10px] border border-adm-line-2 bg-surface-1 text-[15px] font-semibold text-text-light">+ Tip</button>}
        <span className={`ml-2 text-[13px] text-text-subtle ${!phoneTip && !tip ? 'max-sm:hidden' : 'max-sm:ml-0 max-sm:text-[14px]'}`}>Tip</span>
        <input type="number" min="0" step="any" value={tip} onChange={(e) => setTip(e.target.value)} placeholder="0" aria-label="Tip" autoFocus={phoneTip && !tip}
            className={`${F8} !w-24 tabular-nums ${!phoneTip && !tip ? 'max-sm:hidden' : ''}`} />
    </>;
    const row = (label: string, field: React.ReactNode, first = false, cls = '') => (
        <div className={`grid grid-cols-[72px_minmax(0,1fr)] sm:grid-cols-[6rem_minmax(0,1fr)] gap-x-2 sm:gap-x-3 items-start py-[3px] sm:py-1.5 ${cls}`}>
            <span className="text-[14px] leading-[40px] sm:text-[13px] sm:leading-8 text-text-subtle">{label}</span>
            <div className="min-w-0 flex flex-wrap items-center gap-2">{field}</div>
        </div>
    );

    return (
        <Dialog size="wide" onClose={onClose}
            title={fromEntry ? 'Turn into a booking' : 'Add booking'}
            phoneFooter={<button type="submit" form="add-booking" disabled={busy || !serviceId || (eventForm ? !evReady : !ready)}
                className="h-[44px] rounded-[10px] bg-lilac text-white text-[15px] font-semibold disabled:opacity-50">
                {busy ? 'Adding…' : eventForm ? 'Add event' : fromEntry ? 'Turn into booking' : 'Add booking'}</button>}
            footer={<>
                {/* the extras, on the footer's left so the form stays short */}
                {serviceId && !eventForm && (!showNote || !showDate) && (
                    <span className="mr-auto max-sm:hidden flex flex-wrap gap-4">
                        {!showNote && <button type="button" onClick={() => setShowNote(true)} className="text-[13px] font-semibold text-lilac hover:underline">+ Note</button>}
                        {!showDate && <button type="button" onClick={() => setShowDate(true)} className="text-[13px] font-semibold text-lilac hover:underline">+ Booked on another day</button>}
                    </span>
                )}
                <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
                <Button type="submit" form="add-booking" disabled={busy || !serviceId || (eventForm ? !evReady : !ready)}>
                    {busy ? 'Adding…' : eventForm ? 'Add event' : fromEntry ? 'Turn into booking' : 'Add booking'}
                </Button>
            </>}>
                <form id="add-booking" onSubmit={eventForm ? submitEvent : submit} className="divide-y divide-adm-line max-sm:divide-y-0 max-sm:pb-3.5">
                    {fromEntry && (
                        <div className="px-5 sm:px-6 py-4 text-[13px] text-text-subtle leading-relaxed">
                            <div className="text-sm text-text-light font-medium">“{fromEntry.title}”</div>
                            <div className="mt-0.5">{fmtDate(fromEntry.date)} · {fromEntry.time}–{fromEntry.endTime || toHHMM(toMin(fromEntry.time || '00:00') + entryMin)} ({entryMin} min)</div>
                            <div className="mt-1.5">Your calendar entry stays as it is and becomes this booking's entry.</div>
                        </div>
                    )}

                    {/* one column, kept compact so a booking fits without scrolling */}
                    <div className="divide-y divide-adm-line max-sm:divide-y-0">
                    <div className="divide-y divide-adm-line max-sm:divide-y-0">
                    {/* Customer: first, before the service */}
                        <section className={SEC}>
                            <div className={SEC_T}>Customer</div>
                            {picked ? row('Name', (
                                <div className="flex-1 min-w-0 flex items-center justify-between gap-3 h-8 px-3 rounded-lg border border-adm-line-2 bg-surface-1 max-sm:h-[40px] max-sm:rounded-[10px]">
                                    <span className="min-w-0 truncate text-sm max-sm:text-[16px] text-text-light">{picked.name}{(picked.phone || picked.email) && <span className="max-sm:hidden text-text-subtle"> · {picked.phone ? fmtPhone(picked.phone) : picked.email}</span>}</span>
                                    <button type="button" onClick={change} className="shrink-0 text-[13px] max-sm:text-[14px] font-semibold text-lilac hover:underline">Change</button>
                                </div>
                            ), true) : creating ? (<>
                                {row('Name', <div className="flex-1 min-w-0 flex items-center gap-3">
                                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Name" autoFocus={!name} className={F8} />
                                    <button type="button" onClick={change} className="shrink-0 text-[13px] font-semibold text-lilac hover:underline">Find existing</button>
                                </div>, true)}
                                {row(currency === 'USD' ? 'Email' : 'WhatsApp', <input value={contact} onChange={(e) => setContact(e.target.value)} autoFocus={Boolean(name)}
                                    placeholder={currency === 'USD' ? 'name@email.com' : '0812…'} aria-label={currency === 'USD' ? 'Email' : 'WhatsApp'} className={F8} />)}
                            </>) : row('Name', (
                                <div className="relative flex-1 min-w-0">
                                    {guessed && <div className="mb-1.5 text-[12.5px] text-text-subtle">From your calendar: <span className="text-text-light">“{guess}”</span>. Pick who it is, or add them.</div>}
                                    <input ref={searchRef} value={query} autoFocus autoComplete="off" placeholder="Search name or number, or add a new one" aria-label="Search or add customer"
                                        onChange={(e) => { setQuery(e.target.value); setGuessed(false); setOpen(true); setHi(0); }}
                                        onFocus={(e) => { setOpen(true); if (guessed) e.currentTarget.select(); }}
                                        onBlur={() => setOpen(false)} onKeyDown={onSearchKey}
                                        role="combobox" aria-expanded={open} aria-controls="mt-customer-list" className={F8} />
                                    {open && (
                                        <FloatingList anchor={searchRef} id="mt-customer-list">
                                            {!query.trim() && results.length > 0 && <li className="px-3 pt-1 pb-0.5 text-[12px] text-text-subtle">Recent</li>}
                                            {results.map((c, i) => (
                                                <li key={c.key} role="option" aria-selected={hi === i}
                                                    onMouseDown={(e) => { e.preventDefault(); choose(c); }} onMouseEnter={() => setHi(i)}
                                                    className={`px-3 py-2 cursor-pointer flex items-baseline justify-between gap-3 ${hi === i ? 'bg-adm-hover' : ''}`}>
                                                    <span className="min-w-0 truncate text-sm text-text-light">{c.name}</span>
                                                    <span className="text-[13px] text-text-subtle whitespace-nowrap tabular-nums">{c.phone ? fmtPhone(c.phone) : c.email}</span>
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
                        </section>
                    {/* Service */}
                    <section className={SEC}>
                        <div className={SEC_T}>Service</div>
                        {row('Service', <div className="flex-1 min-w-0" id="add-service">
                            <FilterMenu field active={Boolean(serviceId)} menuClassName="" label={serviceId
                                ? <><span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(serviceId) }} />{EMAIL_IDS.includes(serviceId) ? 'Email reading' : SERVICE_LONG[serviceId] || SERVICE_NAME[serviceId] || serviceId}</>
                                : 'Choose a service'}>
                                {MANUAL_SERVICES.filter((s) => s.id !== '5card').map((sv) => {
                                    const id = sv.id === '3card' ? 'email' : sv.id;
                                    const on = id === 'email' ? EMAIL_IDS.includes(serviceId) : serviceId === sv.id;
                                    return (
                                        <MenuOption key={id} on={on} onPick={() => pickService(id === 'email' ? (EMAIL_IDS.includes(serviceId) ? serviceId : '3card') : sv.id)}>
                                            <span className="inline-flex items-center gap-2"><span aria-hidden className="w-2 h-2 rounded-full" style={{ background: colorFor(id === 'email' ? '3card' : sv.id) }} />{id === 'email' ? 'Email reading' : SERVICE_LONG[sv.id] || sv.name}</span>
                                        </MenuOption>
                                    );
                                })}
                            </FilterMenu>
                        </div>, true)}
                        {isEvent && row('Event', <input value={eventName} onChange={(e) => setEventName(e.target.value)} maxLength={100} autoFocus={eventForm}
                            placeholder="e.g. Halloween at Hotel Ciputra" aria-label="Event name" className={F8} />)}
                        {EMAIL_IDS.includes(serviceId) && row('Spread', <>
                            {EMAIL_IDS.map((id) => { const o = SERVICE_OPTIONS[id]?.[0]; return (
                                <button key={id} type="button" onClick={() => pickService(id)} aria-pressed={serviceId === id} className={CHIP(serviceId === id)}>
                                    {SERVICE_NAME[id as ServiceId]}{o && <span className="ml-1.5 font-normal opacity-80 tabular-nums">{fmtOptPrice(o)}</span>}
                                </button>
                            ); })}
                        </>)}
                        {!eventForm && !payl && opts.length > 1 && row(optLabel, <>
                            {opts.map((o, i) => (
                                <button key={i} type="button" onClick={() => setDetailIdx(i)} aria-pressed={detailIdx === i} className={`${CHIP(detailIdx === i)} max-sm:grow max-sm:basis-[calc(33.333%-6px)] max-sm:min-w-0 max-sm:!h-[44px] max-sm:flex-col max-sm:items-start max-sm:justify-center max-sm:gap-px max-sm:px-2.5 max-sm:text-left max-sm:!font-semibold`}>
                                    {/* (on a phone three the same size side by side: a short name over the price in k — "30 min", "Rp 220k") */}
                                    <span className="max-sm:hidden">{packageEn(o.label).replace(' · ', ' ')}</span><span className="sm:hidden max-w-full truncate text-[14px] leading-[1.15]">{optShort(o.label)}</span><span className="ml-1.5 font-normal opacity-80 tabular-nums max-sm:ml-0 max-sm:text-[13px] max-sm:leading-[1.15] max-sm:font-medium max-sm:opacity-100"><span className="max-sm:hidden">{fmtOptPrice(o)}</span><span className="sm:hidden">{fmtShort(o.amount, o.currency)}</span></span>
                                </button>
                            ))}
                        </>)}
                    </section>

                    {!serviceId && <div className="px-5 sm:px-6 py-4 text-[13px] text-text-subtle">The rest appears once a service is picked.</div>}

                    </div>
                    <div className="divide-y divide-adm-line max-sm:divide-y-0">
                    {/* When: an event's day; a session's day, time and length (a calendar entry already has its own) */}
                    {serviceId && (eventForm || showWhen) && (
                        <section className={SEC}>
                            <div className={SEC_T}>When</div>
                            {eventForm ? row('Date', <>
                                <input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} aria-label="Date" className={`${F8} !w-48 max-sm:!w-auto max-sm:flex-1 max-sm:min-w-0`} />
                                <input type="time" step={900} value={evStart} onChange={(e) => setEvStart(e.target.value)} aria-label="Start time" className={`${F8} !w-32 max-sm:!w-[110px]`} />
                                <span className="text-text-subtle">–</span>
                                <input type="time" step={900} value={evEnd} onChange={(e) => setEvEnd(e.target.value)} aria-label="End time" className={`${F8} !w-32 max-sm:!w-[110px]`} />
                            </>, true) : (<>
                                {schedule && row('Date', <>
                                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={`${F8} !w-48 max-sm:!w-auto max-sm:flex-1 max-sm:min-w-0`} />
                                    <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" className={`${F8} !w-32 max-sm:!w-[122px]`} />
                                    <span className="relative max-sm:hidden">
                                        <input type="number" min="15" step="15" value={durationMin} onChange={(e) => setDurationMin(e.target.value)} aria-label="Minutes" className={`${F8} !w-24 pr-10`} />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle pointer-events-none">min</span>
                                    </span>
                                </>, true)}
                                {/* on a phone the date and time share a row (the board); no minutes row (the length sets them) */}
                                {row('Calendar', <>
                                    <button type="button" onClick={() => setSchedule(true)} aria-pressed={schedule} className={CHIP(schedule)}><span className="sm:hidden">Put on</span><span className="max-sm:hidden">Put on the calendar</span></button>
                                    <button type="button" onClick={() => setSchedule(false)} aria-pressed={!schedule} className={CHIP(!schedule)}>{payl ? 'No session time' : <><span className="sm:hidden">Leave off</span><span className="max-sm:hidden">Not on the calendar</span></>}</button>
                                </>, !schedule)}
                            </>)}
                        </section>
                    )}

                    {/* Payment and status */}
                    {serviceId && (
                        <section className={SEC}>
                            <div className={SEC_T}><span className="sm:hidden">Payment</span><span className="max-sm:hidden">Payment and status</span></div>
                            {eventForm ? (<>
                                {row('Price', <input inputMode="numeric" value={rupiah(onlyDigits(customAmount))} onChange={(e) => setCustomAmount(onlyDigits(e.target.value))} placeholder="Rp 3.000.000" aria-label="Price" className={`${F8} !w-52 tabular-nums`} />, true)}
                                {row('Payment', <>{EV_PAY.map((p) => (
                                    <button key={p.id} type="button" onClick={() => setEvPay(p.id)} aria-pressed={evPay === p.id} className={CHIP(evPay === p.id)}>{p.label}</button>
                                ))}</>)}
                                {evPay === 'dp' && row('DP', <>
                                    <input inputMode="numeric" value={rupiah(evDp)} onChange={(e) => setEvDp(onlyDigits(e.target.value))} autoFocus
                                        placeholder="Rp 1.500.000" aria-label="DP amount" className={`${F8} !w-52 tabular-nums`} />
                                    {evTotal > 0 && <span className={`text-[13px] ${evDpNum >= evTotal ? 'due-late-text' : 'text-text-subtle'}`}>{evDpNum >= evTotal ? 'More than the price' : `${rupiah(String(evRest))} left to pay`}</span>}
                                </>)}
                            </>) : (<>
                                {row('Price', payl ? <>
                                    <span className="inline-flex rounded-lg border border-adm-line-2 bg-surface-1 p-0.5 shrink-0" role="group" aria-label="Currency">
                                        {(['IDR', 'USD'] as const).map((c) => (
                                            <button key={c} type="button" onClick={() => setCustomCur(c)} aria-pressed={customCur === c}
                                                className={`h-[26px] px-2.5 rounded-md text-[13px] font-semibold transition-colors ${customCur === c ? 'bg-lilac/10 text-lilac' : 'text-text-subtle hover:text-text-light'}`}>{c === 'IDR' ? 'Rp' : '$'}</button>
                                        ))}
                                    </span>
                                    <input type="number" min="0" step={customCur === 'USD' ? '0.01' : '1000'} inputMode="decimal" value={customAmount}
                                        onChange={(e) => setCustomAmount(e.target.value)} placeholder={customCur === 'USD' ? 'e.g. 30' : 'e.g. 200000'}
                                        aria-label="Amount they pay" className={`${F8} !w-32 tabular-nums`} />
                                    {tipField}
                                </> : <>
                                    <span className="text-sm font-semibold text-text-light tabular-nums max-sm:flex-1 max-sm:flex max-sm:items-center max-sm:h-[40px] max-sm:px-3 max-sm:rounded-[10px] max-sm:border max-sm:border-adm-line-2 max-sm:text-[16px] max-sm:font-normal">{fmtAmt(baseAmount, currency)}</span>
                                    {tipField}
                                </>, true)}
                                {tipNum > 0 && <div className="-mt-1.5 pb-1.5 pl-[84px] sm:pl-[6.75rem] text-[12.5px] text-text-subtle tabular-nums">total {fmtAmt(total, currency)}</div>}
                                {row('Payment', <>{(['paid', 'unpaid'] as const).map((p) => (
                                    <button key={p} type="button" onClick={() => setPayment(p)} aria-pressed={payment === p} className={CHIP(payment === p)}>{p === 'paid' ? 'Paid' : 'Not paid yet'}</button>
                                ))}</>)}
                                {row('Booking', <>{(['confirmed', 'pending', 'done'] as const).map((st) => (
                                    <button key={st} type="button" onClick={() => setStatusSet(st)} aria-pressed={status === st} className={CHIP(status === st)}>{STATUS_LABEL[st]}</button>
                                ))}</>)}
                                {/* on a phone the extras sit here, under the form (the button stays at the bottom) */}
                                {(!showNote || !showDate) && <div className="sm:hidden flex gap-[22px] pt-1.5">
                                    {!showNote && <button type="button" onClick={() => setShowNote(true)} className="h-[44px] text-[14px] font-semibold text-lilac">+ Note</button>}
                                    {!showDate && <button type="button" onClick={() => setShowDate(true)} className="h-[44px] text-[14px] font-semibold text-lilac">+ Booked on another day</button>}
                                </div>}
                                {showDate && row('Booked on', <>
                                    <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} aria-label="Booking date" className={`${F8} !w-48 max-sm:!w-full`} />
                                    <span className="text-[13px] text-text-subtle">revenue counts on this day</span>
                                </>)}
                                {showNote && row('Note', <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} autoFocus placeholder="Anything to remember about this booking" aria-label="Note"
                                    className="w-full rounded-lg border border-adm-line-2 bg-surface-1 px-3 py-1.5 text-sm text-text-light focus:border-lilac focus:outline-none max-sm:rounded-[10px] max-sm:py-2.5" />)}
                            </>)}
                        </section>
                    )}

                    </div>
                    </div>

                    {err && <div className="px-5 sm:px-6 py-3"><div className="text-sm text-coral-deep bg-coral/10 border border-coral/30 rounded-lg px-3 py-2">{err}</div></div>}

                </form>
        </Dialog>
    );
};

// One view behind two menu items: Schedule (sessions with a time, on the week grid)
// and Orders (readings and chats with no fixed time). Kept as one component so the
// bookings load once and switching between the two is instant.
// The Due column: one short line, the same as Today's "Readings to send" (dueText):
// "21 h left · Tue 14:41", "Waiting 3 d", grey until it matters (amber under 6 h or a chat
// waiting over a day, red once late). The exact date is in the details.
// A chat bundle's questions as dots, one per question: ● used, ○ still left, then "2 left"
// (Orders' Questions column and the booking popup's Questions box, the same everywhere)
const QuestionDots: React.FC<{ used: number; total: number; label?: string; title?: string }> = ({ used, total, label, title }) => {
    const left = Math.max(0, total - used);
    return (
        <span className="inline-flex items-center gap-2 whitespace-nowrap" title={title || `${used} of ${total} questions used, ${left} left`}>
            <span className={`inline-flex ${total > 5 ? 'gap-[3px]' : 'gap-1'}`} aria-hidden>
                {Array.from({ length: total }, (_, i) => <span key={i} className={`${total > 5 ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full ${i < used ? 'bg-lilac' : 'border border-lilac/50'}`} />)}
            </span>
            <span className="text-[13.5px] tabular-nums text-text-subtle">{label ?? (left ? `${left} left` : 'all used')}</span>
        </span>
    );
};
const ClockNote: React.FC<{ b: Booking; now: number }> = ({ b, now }) => {
    const d = dueText(b, now);
    // the time left (or late) as a pill, the day after it in grey
    const [head, ...rest] = d.text.split(' · ');
    if (!/ (left|late)$/.test(head)) return <div className={`text-sm tabular-nums whitespace-nowrap ${d.cls}`}>{d.text}</div>;
    const tone = d.cls.includes('late') ? 'late' : d.cls.includes('soon') ? 'soon' : 'ok';
    return <div className="text-sm tabular-nums whitespace-nowrap text-text-subtle"><TimePill tone={tone}>{head}</TimePill>{rest.length > 0 && <span className="ml-1.5">{rest.join(' · ')}</span>}</div>;
};
// rounded, the way you'd say it: '45 min', '21 h' (under two days), then '3 d'
const leftLabel = (ms: number) => {
    const min = Math.max(0, Math.round(ms / 60_000));
    if (min < 60) return `${min} min`;
    const h = Math.round(min / 60);
    return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
};
// most urgent first: due soonest, then the longest waiting, then the unpaid (newest first)
const urgency = (b: Booking) => {
    const c = orderClock(b);
    return c.kind === 'due' ? c.due : c.kind === 'waiting' ? c.since + 24 * 3_600_000 : Number.MAX_SAFE_INTEGER;
};

// A cancelled session brought back at another date/time (its own may be booked since):
// pick a free time, then it's moved there and restored, back on the calendar.
const RestoreAt: React.FC<{ b: Booking; bookings: Booking[]; onDone: (msg: string) => void }> = ({ b, bookings, onDone }) => {
    const [date, setDate] = useState(b.date >= toISO(new Date()) ? b.date : toISO(new Date()));
    const [time, setTime] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const dur = b.durationMin || 30;
    // times on that day other bookings already hold (with their rest / travel time)
    const held = useMemo(() => new Set(bookings
        .filter((x) => x.id !== b.id && x.date === date && x.time && x.status !== 'cancelled')
        .flatMap((x) => slotNeed(x.serviceId, x.time, x.durationMin || 30))), [bookings, date, b.id]);
    const free = (t: string) => toMin(t) + dur <= toMin(CLOSING_TIME) && !slotNeed(b.serviceId, t, dur).some((s) => held.has(s));
    const restore = async () => {
        if (!date || !time) return;
        setBusy(true); setErr('');
        try {
            const token = localStorage.getItem('authToken') || undefined;
            const moved = await rescheduleBooking(b.id, date, time, dur, token);
            const status = b.paymentStatus === 'paid' ? 'confirmed' : 'pending';
            const res = await fetch(`/api/admin/bookings/${encodeURIComponent(moved.id)}/status`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({ status }),
            });
            if (res.status === 409) throw new Error('SLOT_TAKEN');
            if (!res.ok) throw new Error('FAILED');
            onDone(`Moved to ${fmtDate(date)} · ${time} and restored (${status}).`);
        } catch (e) {
            setErr(e instanceof Error && e.message === 'SLOT_TAKEN' ? 'That time was just taken. Pick another.' : 'Could not restore it. Try again.');
        } finally { setBusy(false); }
    };
    return (
        <div className="space-y-2 pt-3 mt-1 border-t border-adm-line">
            <div className="text-sm text-text-light">Bring it back at another time</div>
            <div className="grid grid-cols-2 gap-2">
                <input type="date" value={date} min={toISO(new Date())} onChange={(e) => { setDate(e.target.value); setTime(''); }} className={FLD} aria-label="New date" />
                <select value={time} onChange={(e) => setTime(e.target.value)} className={FLD} aria-label="New time">
                    <option value="">Time…</option>
                    {SLOT_TIMES.map((t) => <option key={t} value={t} disabled={!free(t)}>{t}{free(t) ? '' : ' · booked'}</option>)}
                </select>
            </div>
            {err && <p className="text-[12.5px] text-coral">{err}</p>}
            <Button onClick={restore} disabled={!date || !time || busy}>{busy ? 'Restoring…' : 'Move & restore'}</Button>
        </div>
    );
};

// Entries the site puts on her calendar itself around a session (the rest after it, the
// travel to a meetup): part of a booking, never one of their own.
const isHelperEntry = (e: CalEvent) => /^\s*(☕|🚗)/u.test(e.title || '');
// her own timed, busy entries that aren't already a booking's: drawn grey
const ownEntries = (events: CalEvent[], bookings: Booking[]) => {
    const linked = new Set(bookings.filter((b) => b.status !== 'cancelled').map((b) => b.gcalEventId).filter(Boolean));
    return events.filter((e) => !e.allDay && e.busy && e.time && !linked.has(e.id));
};
const dayLabel = (iso: string, todayISO: string) => {
    const d = parseISO(iso);
    const rel = iso === todayISO ? 'Today' : iso === toISO(addDays(parseISO(todayISO), 1)) ? 'Tomorrow' : '';
    const date = d.toLocaleDateString('en-GB', { weekday: rel ? 'short' : 'long', day: 'numeric', month: 'short', year: 'numeric' });
    return rel ? `${rel} · ${date}` : date;
};
// The Schedule's colours (index.css): the colour is the service, the style is the status
// (solid confirmed, striped pending, faded done, dashed: on her calendar, not booked yet).
// a Live Session is the global call: a call, in the call's colour
type SvcKey = 'call' | 'meetup' | 'other';
const svcKey = (serviceId?: string): SvcKey => (serviceId === 'call' ? 'call' : serviceId === 'meetup' ? 'meetup' : 'other');
const blockClass = (b: Booking) => `svc-${svcKey(b.serviceId)} blk blk-${b.status === 'pending' ? 'pending' : b.status === 'done' ? 'done' : 'confirmed'}`;
const STATUS_WORD: Partial<Record<Booking['status'], string>> = { pending: 'Pending', done: 'Done ✓' };

// What the colours and styles mean, under the grid.
const ScheduleKey: React.FC = () => (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[12.5px] text-text-subtle">
        {([['call', 'Call'], ['meetup', 'Meetup'], ['other', 'Readings & other']] as const).map(([k, label]) => (
            <span key={k} className={`svc-${k} inline-flex items-center gap-1.5`}><span className="svc-dot w-2.5 h-2.5 rounded-sm" />{label}</span>
        ))}
        <span className="key-sep text-text-subtle/40">|</span>
        <span className="svc-call inline-flex items-center gap-1.5"><span className="blk blk-confirmed w-4 h-3 rounded-sm" />Confirmed</span>
        <span className="svc-call inline-flex items-center gap-1.5"><span className="blk blk-pending w-4 h-3 rounded-sm" />Pending</span>
        <span className="svc-call inline-flex items-center gap-1.5"><span className="blk blk-done w-4 h-3 rounded-sm" />Done</span>
        <span className="svc-call inline-flex items-center gap-1.5"><span className="blk-entry w-4 h-3 rounded-sm" />Not booked yet</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-4 h-3 rounded-sm blk-personal" />Personal</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />Not paid</span>
    </div>
);

// the Schedule's ⓘ: a light panel with what the colours mean and the note on cancelled
// sessions (the board 'Schedule, 24 hours': nothing below the calendar)
const InfoPanel: React.FC<{ children: React.ReactNode; align?: 'start' | 'end'; label: string }> = ({ children, align = 'start', label }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
    }, [open]);
    return (
        <span ref={ref} className="relative inline-flex">
            <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}
                className="grid place-items-center w-8 h-8 max-sm:w-[40px] max-sm:h-[40px] rounded-full text-text-subtle hover:text-text-light transition-colors"><Info size={17} /></button>
            {open && (
                <span role="dialog" aria-label={label}
                    className={`absolute z-40 top-full mt-1.5 ${align === 'end' ? 'right-0' : 'left-0'} w-[min(26rem,calc(100vw-1.5rem))] max-sm:fixed max-sm:left-3 max-sm:right-3 max-sm:top-[150px] max-sm:w-auto rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-3.5 text-left text-[13px] font-normal leading-relaxed text-text-light [&_.justify-center]:justify-start [&_.key-sep]:hidden`}>
                    {children}
                </span>
            )}
        </span>
    );
};

// One day of the calendar (Today, and the Schedule on a phone): hours down the side, each session a block
// as tall as it lasts (the Schedule's colours: colour = service, style = status), her own
// calendar entries next to them, and a line at the time it is now.
const DayTimeline: React.FC<{
    iso: string; bookings: Booking[]; entries: CalEvent[]; now: number;
    onBooking: (id: string) => void; onEntry: (e: CalEvent) => void;
}> = ({ iso, bookings, entries, now, onBooking, onEntry }) => {
    type Item = { id: string; start: number; end: number; k: 'b'; b: Booking } | { id: string; start: number; end: number; k: 'e'; e: CalEvent };
    const items: Item[] = [
        ...bookings.filter((b) => b.date === iso && b.time && b.status !== 'cancelled')
            .map((b): Item => ({ id: b.id, start: toMin(b.time), end: toMin(b.time) + (b.durationMin > 0 ? b.durationMin : 60), k: 'b', b })),
        ...entries.filter((e) => e.date === iso && e.time)
            .map((e): Item => ({ id: e.id, start: toMin(e.time!), end: e.endTime && (!e.endDate || e.endDate === e.date) ? Math.max(toMin(e.endTime), toMin(e.time!) + 15) : toMin(e.time!) + 60, k: 'e', e })),
    ].sort((a, b) => a.start - b.start || b.end - a.end);
    // side by side where they overlap: each item a lane, each group of overlapping items
    // shares the width
    const lane = new Map<string, number>(), lanesOf = new Map<string, number>();
    let group: Item[] = [], groupEnd = -1, ends: number[] = [];
    const close = () => { const n = Math.max(1, ends.length); group.forEach((it) => lanesOf.set(it.id, n)); group = []; ends = []; };
    for (const it of items) {
        if (it.start >= groupEnd) { close(); groupEnd = -1; }
        let l = ends.findIndex((e) => e <= it.start);
        if (l < 0) { l = ends.length; ends.push(it.end); } else ends[l] = it.end;
        lane.set(it.id, l); group.push(it); groupEnd = Math.max(groupEnd, it.end);
    }
    close();
    // all 24 hours, 48px each; only the hours scroll, down to the bottom of the screen
    // (on a phone, down to the bar of buttons at the bottom: the page's own padding keeps its room)
    const from = 0, to = 24 * 60;
    const [fitRef, room] = useFitRoom(0);
    const hourH = HOUR_PX;
    const boxRef = useRef<HTMLDivElement | null>(null);
    const y = (min: number) => ((min - from) / 60) * hourH;
    const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
    // now, in Jakarta
    const jkt = new Date(now + 7 * 3_600_000);
    const nowMin = jkt.getUTCHours() * 60 + jkt.getUTCMinutes();
    const showNow = jkt.toISOString().slice(0, 10) === iso && nowMin >= from && nowMin <= to;
    // (opens near now on today, at 08:00 on another day)
    const [opened, setOpened] = useState('');
    useLayoutEffect(() => {
        if (room == null || opened === iso) return;
        openAt(boxRef.current, showNow, now); setOpened(iso);
    }, [iso, room]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div ref={(el) => { fitRef(el); boxRef.current = el; }} className="overflow-y-auto overscroll-contain px-3" style={{ height: Math.max(280, room ?? 560) }} data-lenis-prevent>
            <div className="relative" style={{ height: y(to) + 12, marginTop: 10 }}>
                {hours.filter((h) => h > 0 && h < to).map((h) => (
                    <div key={h} className="absolute left-0 right-0 flex items-start" style={{ top: y(h) }}>
                        <span className="w-11 shrink-0 -mt-[7px] pr-2 text-right text-[0.65rem] tabular-nums text-text-subtle">{toHHMM(h)}</span>
                        <span className="flex-1 border-t border-adm-line" />
                    </div>
                ))}
                <div className="absolute top-0 bottom-0 left-12 right-1">
                    {items.map((it) => {
                        const top = y(it.start), height = Math.max(26, y(it.end) - y(it.start) - 2);
                        const n = lanesOf.get(it.id) || 1, l = lane.get(it.id) || 0;
                        const pos = { top: top + 1, height, left: `calc(${(l / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` };
                        const span = `${toHHMM(it.start)}–${toHHMM(it.end)}`;
                        const roomy = height >= 44, tight = height < 40;
                        if (it.k === 'b') {
                            const b = it.b;
                            return (
                                <button key={it.id} type="button" onClick={() => onBooking(b.id)} style={pos}
                                    className={`absolute rounded-md px-2 py-1 text-left overflow-hidden hover:ring-2 hover:ring-lilac/50 transition ${blockClass(b)} text-text-light`}>
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[12.5px] font-semibold truncate">{b.status === 'done' ? '✓ ' : ''}{b.name || '—'}</span>
                                        {/* a short session: everything on one line */}
                                        {tight && <span className="text-[0.7rem] text-text-subtle truncate tabular-nums">{span} · {serviceTitle(b)}</span>}
                                        {b.paymentStatus !== 'paid' && <span className="shrink-0 ml-auto text-[0.65rem] font-semibold text-coral-deep">Unpaid</span>}
                                    </div>
                                    {!tight && <div className="text-[0.7rem] text-text-subtle truncate tabular-nums">{span}{roomy ? '' : ` · ${serviceTitle(b)}`}</div>}
                                    {roomy && <div className="text-[0.7rem] text-text-subtle truncate">{serviceLabel(b)}{STATUS_WORD[b.status] ? ` · ${STATUS_WORD[b.status]}` : ''}</div>}
                                </button>
                            );
                        }
                        const e = it.e;
                        // the site's own rest / travel around a session: shown, faint, not clickable
                        if (isHelperEntry(e)) return (
                            <div key={it.id} style={pos} title={`${span} · ${e.title}`}
                                className="absolute rounded-md px-2 py-0.5 overflow-hidden pointer-events-none opacity-50 blk-personal">
                                <div className="text-[0.65rem] truncate personal-text">{e.title}</div>
                            </div>
                        );
                        const session = isSessionTitle(e.title);
                        return (
                            <button key={it.id} type="button" onClick={() => onEntry(e)} style={pos}
                                title={`${span} · ${e.title} (your Google Calendar). Click to turn it into a booking.`}
                                className={`absolute rounded-md px-2 py-1 text-left overflow-hidden transition ${session ? `svc-${serviceFromTitle(e.title)} blk-entry bg-surface-1 hover:ring-2 hover:ring-lilac/50` : 'blk-personal border border-black/10 opacity-60 hover:opacity-100'}`}>
                                <div className="text-[12.5px] font-medium truncate text-text-light">{e.title}</div>
                                <div className="text-[0.7rem] truncate tabular-nums" style={session ? { color: 'rgb(var(--svc))' } : undefined}>
                                    {span}{session ? ' · not booked yet' : ''}
                                </div>
                            </button>
                        );
                    })}
                    {showNow && (
                        <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top: y(nowMin) }}>
                            <div className="relative border-t-2" style={{ borderColor: '#e5484d' }}>
                                <span className="absolute -left-1 -top-[5px] w-2 h-2 rounded-full" style={{ background: '#e5484d' }} />
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// A call or meetup that ran longer: pick how much longer (a meetup by the half hour, a
// call by 15 minutes), see when it now ends, and the price for that time (which can be
// changed). It's part of the same order: its price goes up, its name says what was added,
// and the session gets longer here and on the calendar. An order paid already shows the
// extra as still to pay until it's marked paid. If the time after it is booked, only the
// money can be recorded. (Extra time saved as orders of their own before is still listed.)
const EXTRA: Record<string, { rate: number; per: number; step: number }> = {
    call: { rate: 110000, per: 15, step: 15 },   // Rp 110.000 per 15 minutes
    meetup: { rate: 360000, per: 60, step: 30 }, // Rp 360.000 per hour
};
// '1 h 30 min', '45 min', '2 h'
const durLabel = (min: number) => {
    const h = Math.floor(min / 60), m = min % 60;
    return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
};
const ExtraTime: React.FC<{
    b: Booking; extras: Booking[]; onDone: (msg: string) => void;
    onToggle: (x: Booking) => void; payBusy: string | null;
    open: boolean; setOpen: (v: boolean) => void;
}> = ({ b, extras, onDone, onToggle, payBusy, open, setOpen }) => {
    // (extras: the separate extra-time orders made before it became part of the order)
    // (what was added and what's still owed show elsewhere in the popup: the Length and Paid
    // facts, and the step to do; this is the form, opened from the popup's "+ Extra time")
    const x = EXTRA[b.serviceId];
    const [minutes, setMinutes] = useState(x?.step === 30 ? 60 : 15);
    const [price, setPrice] = useState<string | null>(null); // null: the rate for the time
    // (an order already paid: the extra is owed until it's paid; an unpaid order: it's
    // simply part of what's to pay)
    const orderPaid = b.paymentStatus === 'paid';
    const [paid, setPaid] = useState(false);
    const [busy, setBusy] = useState(false);
    const [clash, setClash] = useState(false);
    const [err, setErr] = useState('');
    if (!x || (!open && !extras.length)) return null;
    const rated = Math.round((x.rate * minutes) / x.per);
    const amount = price === null ? rated : Number(price) || 0;
    const start = b.time ? toMin(b.time) : 0;
    const booked = b.durationMin || 60;
    const change = (d: number) => { setMinutes((m) => Math.max(x.step, Math.min(480, m + d))); setClash(false); };
    const add = async (keepTime: boolean) => {
        setBusy(true); setErr('');
        try {
            const { session } = await addExtraTime(b.id, { minutes, amount, paid, keepTime }, localStorage.getItem('authToken') || undefined);
            const end = session.durationMin ? toHHMM(toMin(session.time) + session.durationMin) : '';
            onDone((keepTime ? `+${durLabel(minutes)} added to the order (the time stays as it was).` : `+${durLabel(minutes)} added. The session now ends at ${end}.`)
                + (orderPaid && !paid ? ` ${fmtAmt(amount, 'IDR')} still to pay.` : ''));
            setClash(false); setOpen(false); setPrice(null);
        } catch (e) {
            if (e instanceof Error && e.message === 'SLOT_TAKEN') setClash(true);
            else setErr('Could not add it. Try again.');
        } finally { setBusy(false); }
    };
    const stepBtn = 'h-9 w-9 grid place-items-center rounded-lg border border-adm-line-2 text-text-light hover:bg-adm-hover-2 disabled:opacity-40 transition-colors';
    return (
        <Section title="Extra time">
            <div className="space-y-2.5">
            {extras.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-text-light">{e.extraMinutes ? `+${durLabel(e.extraMinutes)}` : 'Extra time'}
                        <span className="ml-2 text-text-subtle tabular-nums">{amountLabel(e)}</span></span>
                    <PaymentPill paid={e.paymentStatus === 'paid'} onToggle={() => onToggle(e)} busy={payBusy === e.id} />
                </div>
            ))}
            {open && (
                <div className="rounded-xl border border-adm-line-2 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-sm text-text-light">How much longer?</span>
                        <span className="flex items-center gap-2">
                            <button type="button" onClick={() => change(-x.step)} disabled={minutes <= x.step} aria-label={`${x.step} minutes less`} className={stepBtn}><span className="text-lg leading-none">−</span></button>
                            <span className="min-w-[6.5rem] text-center font-bold tracking-[-0.01em] text-lg text-text-light tabular-nums">+{durLabel(minutes)}</span>
                            <button type="button" onClick={() => change(x.step)} disabled={minutes >= 480} aria-label={`${x.step} minutes more`} className={stepBtn}><Plus size={16} /></button>
                        </span>
                    </div>
                    {b.time && (
                        <p className="text-[12.5px] text-text-subtle">
                            {durLabel(booked)} → <span className="text-text-light font-semibold">{durLabel(booked + minutes)}</span> in all · ends {toHHMM(start + booked + minutes)} instead of {toHHMM(start + booked)}
                        </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2 text-sm text-text-light">
                            Price
                            <span className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-text-subtle">Rp</span>
                                <input type="number" min="0" step="1000" inputMode="numeric" value={price === null ? String(rated) : price}
                                    onChange={(e) => setPrice(e.target.value)}
                                    className="w-36 rounded-lg border border-adm-line-2 bg-bg-dark pl-9 pr-2 py-1.5 text-sm text-text-light tabular-nums focus:border-lilac focus:outline-none" />
                            </span>
                        </label>
                        {price !== null && Number(price) !== rated
                            ? <button type="button" onClick={() => setPrice(null)} className="text-[12.5px] text-lilac hover:underline">Use the usual {fmtAmt(rated, 'IDR')}</button>
                            : <span className="text-[12.5px] text-text-subtle">{fmtAmt(x.rate, 'IDR')} per {x.per === 60 ? 'hour' : `${x.per} min`}</span>}
                    </div>
                    {orderPaid ? (
                        <label className="flex items-center gap-2 text-sm text-text-light cursor-pointer select-none">
                            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="accent-lilac w-4 h-4" />
                            The extra is paid already
                        </label>
                    ) : (
                        <p className="text-[12.5px] text-text-subtle">Added to the order's price (not paid yet).</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                        <Button onClick={() => add(false)} disabled={busy}>{busy ? 'Adding…' : `Add +${durLabel(minutes)} · ${fmtAmt(amount, 'IDR')}`}</Button>
                        <button type="button" onClick={() => { setOpen(false); setPrice(null); setClash(false); }} className="px-3 py-2 text-sm text-text-subtle hover:text-text-light">Cancel</button>
                    </div>
                    {clash && (
                        <div className="text-[12.5px] text-text-subtle space-y-1.5">
                            <p>Another booking starts before {toHHMM(start + booked + minutes)}, so the session can't get that long on the calendar.</p>
                            <button type="button" onClick={() => add(true)} disabled={busy} className="text-lilac font-semibold hover:underline">Record the price only</button>
                        </div>
                    )}
                    {err && <p className="text-[12.5px] text-coral">{err}</p>}
                </div>
            )}
            </div>
        </Section>
    );
};

// Edit a booking: what belongs to this booking only. Whose booking it is (picked from the
// customers), the service and its package, when the session is, and the price. A customer's
// own name, number and birthday are changed on the customer, not here.
type ClientOpt = { label: string; name: string; contact: string };
// the services a booking can be switched between: sessions among sessions (they have a time
// in the calendar), readings and chats among themselves
const SESSION_SVCS = ['call', 'meetup'];
// the two spreads read by email: one service, Email reading, with the spread as its sub-service
const EMAIL_IDS = ['3card', '5card'];
// a contact as it reads: the number spaced out, or the email
const showContact = (c: string) => { const t = c.replace(/^(WA|Email):\s*/i, '').trim(); return /^[+\d][\d\s-]{6,}$/.test(t) ? fmtPhone(t) : t; };
const MESSAGE_SVCS = ['chat', 'newyear', '3card', '5card', 'payl'];
const BookingEdit: React.FC<{ b: Booking; clients: ClientOpt[]; onSaved: (b: Booking) => void; onCancel: () => void }> = ({ b, clients, onSaved, onCancel }) => {
    const own = { label: [b.name, b.contact].filter(Boolean).join(' · '), name: b.name || '', contact: b.contact || '' };
    const [client, setClient] = useState<ClientOpt>(clients.find((c) => c.name === own.name && c.contact === own.contact) || own);
    const [q, setQ] = useState('');
    const [listOpen, setListOpen] = useState(false);
    const hits = useMemo(() => {
        const t = q.trim().toLowerCase(), d = t.replace(/\D/g, '');
        const out = !t ? clients : clients.filter((c) => c.name.toLowerCase().includes(t) || (d.length >= 3 && c.contact.replace(/\D/g, '').includes(d)) || c.contact.toLowerCase().includes(t));
        return out.slice(0, 40);
    }, [q, clients]);

    const imported = b.source === 'import';
    // the service and its sub-service, grouped as Sales shows them: a session (Call, Meetup)
    // or a reading (Chat, New Year Reading, Email reading, Pay as you like). Email reading's
    // sub-services are the spreads; the others' are their packages (30 min, 1 question…).
    // every service on offer (not an event or a bundle): a session can become a reading and
    // back; a session needs a date and time, a reading drops them
    const groups: { key: string; name: string; ids: string[] }[] = [...SESSION_SVCS, ...MESSAGE_SVCS].includes(b.serviceId)
        ? [{ key: 'call', name: SERVICE_NAME.call, ids: ['call'] }, { key: 'meetup', name: SERVICE_NAME.meetup, ids: ['meetup'] },
            { key: 'chat', name: 'Chat', ids: ['chat'] }, { key: 'newyear', name: 'New Year Reading', ids: ['newyear'] },
            { key: 'email', name: 'Email reading', ids: ['3card', '5card'] }, { key: 'payl', name: 'Pay as you like', ids: ['payl'] }]
        : [];
    const canService = !imported && !b.bundleRef && groups.length > 0;
    // (not the add-on extra time: that's added from the booking itself)
    const optsFor = (id: string) => (SERVICE_OPTIONS[id] || []).filter((o) => (b.currency === 'USD') === (o.currency === 'USD') && !/^Tambahan/.test(o.label));
    type Sub = { key: string; id: string; opt?: SvcOpt; label: string };
    const subsOf = (g?: { ids: string[] }): Sub[] => (g?.ids || []).flatMap((id) => {
        const os = optsFor(id);
        if (g!.ids.length > 1) return [{ key: id, id, opt: os[0], label: SERVICE_NAME[id as ServiceId] || id }];
        return os.filter((o) => o.label !== (SERVICE_NAME[id as ServiceId] || '')).map((o, i) => ({ key: `${id}:${i}`, id, opt: o, label: packageEn(o.label) }));
    });
    const startGroup = groups.find((g) => g.ids.includes(b.serviceId));
    const startSub = subsOf(startGroup).find((x) => x.id === b.serviceId && (!x.opt || startGroup!.ids.length > 1 || (b.serviceName || '').endsWith(x.opt.label)))?.key || '';
    const [grp, setGrp] = useState(startGroup?.key || '');
    const [subKey, setSubKey] = useState(startSub);
    const group = groups.find((g) => g.key === grp);
    const subs = subsOf(group);
    // a session (Call, Meetup) has a date and time; a reading hasn't
    const wasTimed = !!(b.date && b.time) && !imported && b.serviceId !== 'event';
    const timed = canService ? SESSION_SVCS.includes(group?.ids[0] || '') : wasTimed;
    const toReading = canService && wasTimed && !timed;
    const [date, setDate] = useState(b.date || '');
    const [time, setTime] = useState(b.time || '');
    // an event: its day, start and end time (kept on the booking only: no calendar entry, no emails)
    const isEvt = b.serviceId === 'event' && !imported;
    const [evDay, setEvDay] = useState(b.eventDate || '');
    const [evStart, setEvStart] = useState(b.serviceId === 'event' ? b.time || '' : '');
    const [evEnd, setEvEnd] = useState(b.serviceId === 'event' ? endOf(b.time, b.durationMin) : '');
    const cur = amountForBooking(b);
    const canPrice = !b.bundleRef && b.serviceId !== 'event';
    const [amount, setAmount] = useState(cur ? String(cur.amount) : '');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const pickGroup = (k: string) => {
        setGrp(k);
        const only = subsOf(groups.find((g) => g.key === k));
        setSubKey(only.length === 1 ? only[0].key : '');
        if (only.length === 1 && only[0].opt) setAmount(String(only[0].opt.amount));
    };
    const pickSub = (x: Sub) => { setSubKey(x.key); if (x.opt) setAmount(String(x.opt.amount)); };

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const f: { name?: string; contact?: string; amount?: number; serviceId?: ServiceId; serviceName?: string; unschedule?: boolean; eventDate?: string; time?: string; durationMin?: number } = {};
        if (isEvt) {
            if (evDay !== (b.eventDate || '')) f.eventDate = evDay;
            const dur = evStart ? spanMin(evStart, evEnd) : 0;
            if (evStart !== (b.time || '') || dur !== (b.time ? b.durationMin || 0 : 0)) { f.time = evStart; f.durationMin = dur; }
        }
        if (client.name && client.name !== b.name) f.name = client.name;
        if (client.contact !== (b.contact || '')) f.contact = client.contact;
        const sub = subs.find((x) => x.key === subKey);
        const svcChanged = canService && (grp !== startGroup?.key || subKey !== startSub);
        const o = sub?.opt;
        if (svcChanged) {
            if (subs.length > 0 && !sub) { setErr('Pick a sub-service.'); return; }
            const id = sub?.id || group!.ids[0];
            const base = MANUAL_SERVICES.find((x) => x.id === id)!;
            f.serviceId = id as ServiceId;
            f.serviceName = id === 'call' && b.currency === 'USD' ? 'Live Session' : o && o.label !== base.name ? `${base.name} · ${o.label}` : base.name;
        }
        const amt = Number(amount);
        if (canPrice && amount !== '' && Number.isFinite(amt) && amt >= 0 && amt !== cur?.amount) f.amount = amt;
        const newDur = svcChanged && o?.durationMin && timed ? o.durationMin : undefined;
        const moved = timed && (!wasTimed || date !== b.date || time !== b.time || (!!newDur && newDur !== b.durationMin));
        if (toReading) f.unschedule = true;
        if (moved && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))) { setErr('Pick a date and a time.'); return; }
        if (!Object.keys(f).length && !moved) { onCancel(); return; }
        setBusy(true); setErr('');
        const token = localStorage.getItem('authToken') || undefined;
        try {
            let out = b;
            if (moved) out = await rescheduleBooking(b.id, date, time, newDur || b.durationMin || undefined, token);
            // (a move gives a session a new id: the details go on the booking as it is now)
            if (Object.keys(f).length) out = await updateBookingDetails(out.id, f, token);
            onSaved(out);
        } catch (x) {
            setErr(x instanceof Error && x.message === 'SLOT_TAKEN' ? 'That time is already taken.' : 'Could not save. Try again.');
            setBusy(false);
        }
    };
    const chip = (on: boolean) => `rounded-lg border px-3 py-1.5 text-left transition-colors ${on ? 'border-lilac bg-lilac/10' : 'border-adm-line-2 hover:border-lilac/60'}`;
    return (
        <form onSubmit={save} className="px-5 sm:px-6 py-4 space-y-4">
            <div className="text-[12px] font-semibold text-text-subtle">Edit booking</div>

            {/* whose booking: the chosen client as a card; Change opens a search with a list under it */}
            <div>
                <label className={LBL}>Client</label>
                {!listOpen ? (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-adm-line-2 px-3 py-2">
                        <span className="min-w-0">
                            <span className="block text-sm text-text-light truncate">{client.name || 'No name'}</span>
                            {client.contact && <span className="block text-[12.5px] text-text-subtle truncate tabular-nums">{showContact(client.contact)}</span>}
                        </span>
                        <button type="button" onClick={() => { setQ(''); setListOpen(true); }} className="shrink-0 text-[13px] font-semibold text-lilac hover:underline">Change</button>
                    </div>
                ) : (
                    <div className="rounded-lg border border-lilac/60 overflow-hidden">
                        <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="Search a name or number"
                            className="w-full bg-transparent px-3 py-2 text-sm text-text-light border-b border-adm-line focus:outline-none" />
                        <ul className="max-h-56 overflow-y-auto overscroll-contain divide-y divide-adm-line" data-lenis-prevent>
                            {hits.map((c) => (
                                <li key={c.label}>
                                    <button type="button" onClick={() => { setClient(c); setListOpen(false); }}
                                        className={`w-full px-3 py-2 text-left hover:bg-adm-hover ${c.label === client.label ? 'bg-lilac/10' : ''}`}>
                                        <span className="block text-sm text-text-light truncate">{c.name}</span>
                                        {c.contact && <span className="block text-[12.5px] text-text-subtle truncate tabular-nums">{showContact(c.contact)}</span>}
                                    </button>
                                </li>
                            ))}
                            {!hits.length && <li className="px-3 py-2 text-[13px] text-text-subtle">No one found.</li>}
                        </ul>
                        <div className="flex justify-end border-t border-adm-line px-3 py-1.5">
                            <button type="button" onClick={() => setListOpen(false)} className="text-[13px] text-text-subtle hover:text-text-light">Keep {client.name ? client.name.split(' ')[0] : 'as is'}</button>
                        </div>
                    </div>
                )}
                <p className="mt-1 text-[12px] text-text-subtle">To change a client's own name or number, edit them in Customers.</p>
            </div>

            {canService && <div>
                <label className={LBL}>Service</label>
                <div className="flex flex-wrap gap-1.5">
                    {groups.map((g) => (
                        <button key={g.key} type="button" onClick={() => pickGroup(g.key)} aria-pressed={grp === g.key} className={chip(grp === g.key)}>
                            <span className="text-sm text-text-light">{g.name}</span>
                        </button>
                    ))}
                </div>
            </div>}
            {toReading && <p className="-mt-2 text-[12.5px] text-text-subtle">A reading has no time: its date and time are taken off and the slot is free again.</p>}
            {canService && timed && !wasTimed && <p className="-mt-2 text-[12.5px] text-text-subtle">A session needs a date and time: pick them below.</p>}
            {canService && subs.length > 0 && <div>
                <label className={LBL}>Sub-service</label>
                <div className="flex flex-wrap gap-1.5">
                    {subs.map((x) => (
                        <button key={x.key} type="button" onClick={() => pickSub(x)} aria-pressed={subKey === x.key} className={chip(subKey === x.key)}>
                            <div className="text-sm text-text-light">{x.label}</div>
                            {x.opt && <div className="text-[12.5px] text-text-subtle tabular-nums">{fmtMoney(x.opt.amount, x.opt.currency)}</div>}
                        </button>
                    ))}
                </div>
            </div>}

            {isEvt && <div className="grid grid-cols-3 gap-3">
                <div><label className={LBL}>Date</label><input type="date" value={evDay} onChange={(e) => setEvDay(e.target.value)} className={FLD} /></div>
                <div><label className={LBL}>Start</label><input type="time" step={900} value={evStart} onChange={(e) => setEvStart(e.target.value)} className={FLD} /></div>
                <div><label className={LBL}>End</label><input type="time" step={900} value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className={FLD} /></div>
            </div>}
            {timed && <div className="grid grid-cols-2 gap-3">
                <div><label className={LBL}>Date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FLD} /></div>
                <div><label className={LBL}>Time</label><input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className={FLD} /></div>
            </div>}
            {canPrice && <div>
                <label className={LBL}>Price ({b.currency === 'USD' || b.market === 'Global' ? '$' : 'Rp'})</label>
                <input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className={FLD} />
            </div>}
            {err && <p className="text-[12.5px] due-late-text">{err}</p>}
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover">Cancel</button>
                <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
            </div>
        </form>
    );
};

// Change a booking's price after it's saved (the name and contact are changed on the customer)
const PriceEdit: React.FC<{ b: Booking; onSaved: (b: Booking) => void; onCancel: () => void }> = ({ b, onSaved, onCancel }) => {
    const cur = amountForBooking(b);
    const [amount, setAmount] = useState(cur ? String(cur.amount) : '');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const amt = Number(amount);
        if (amount === '' || !Number.isFinite(amt) || amt < 0) { setErr('Type a price.'); return; }
        if (amt === cur?.amount) { onCancel(); return; }
        setBusy(true); setErr('');
        try { onSaved(await updateBookingDetails(b.id, { amount: amt }, localStorage.getItem('authToken') || undefined)); }
        catch { setErr('Could not save. Try again.'); setBusy(false); }
    };
    return (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
            <span className="text-text-subtle">{b.market === 'ID' ? 'Rp' : '$'}</span>
            <input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus
                className="w-32 rounded-lg border border-adm-line-2 bg-surface-1 px-2.5 py-1 text-[14px] text-text-light focus:outline-none focus:ring-2 focus:ring-lilac/40" />
            <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-8 px-3 text-[13px] bg-lilac text-white hover:bg-lilac/90">{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={onCancel} className="text-[13px] text-text-subtle hover:text-text-light">Cancel</button>
            {err && <span className="w-full text-[12.5px] due-late-text">{err}</span>}
        </form>
    );
};

// An event's payment: "Record payment" opens a box for the amount that came in (what's still
// owed to begin with). Less than that: kept as a part payment, the rest stays owed; all of
// it: paid. "Paid in full" beside it skips the typing.
const RecordPayment: React.FC<{ b: Booking; owed: number; currency: 'IDR' | 'USD'; busy: boolean; onFull: () => void; onSaved: (b: Booking, msg: string) => void; startOpen?: boolean }> = ({ b, owed, currency, busy, onFull, onSaved, startOpen = false }) => {
    const [open, setOpen] = useState(startOpen);
    const [amount, setAmount] = useState(String(owed));
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState('');
    const btn = 'h-[42px] w-full inline-flex items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors disabled:opacity-50';
    if (!open) return (
        <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => { setAmount(String(owed)); setErr(''); setOpen(true); }} className={`${btn} bg-lilac text-white hover:bg-lilac/90`}>Record payment</button>
            <button type="button" onClick={onFull} disabled={busy} className={`${btn} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`}>Paid in full</button>
        </div>
    );
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const amt = Number(amount);
        if (!Number.isFinite(amt) || amt <= 0) { setErr('Type the amount that came in.'); return; }
        if (amt > owed) { setErr(`That's more than what's left (${fmtMoney(owed, currency)}).`); return; }
        setSaving(true); setErr('');
        try {
            const saved = await recordPayment(b.id, amt, localStorage.getItem('authToken') || undefined);
            onSaved(saved, amt >= owed ? 'Paid in full.' : `${fmtMoney(amt, currency)} recorded. ${fmtMoney(owed - amt, currency)} still to pay.`);
            setOpen(false);
        } catch { setErr('Could not save it. Try again.'); }
        finally { setSaving(false); }
    };
    const left = owed - (Number(amount) || 0);
    return (
        <form onSubmit={save} className="grid gap-2">
            <label className="text-[13px] font-semibold text-text-subtle">Amount received
                <span className="mt-1 flex items-center gap-2">
                    <span className="text-[14px] text-text-subtle">{currency === 'IDR' ? 'Rp' : '$'}</span>
                    <input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus
                        className="w-full rounded-lg border border-adm-line-2 bg-surface-1 px-3 py-2 text-[15px] tabular-nums text-text-light focus:outline-none focus:ring-2 focus:ring-lilac/40" />
                </span>
            </label>
            <span className="text-[12.5px] text-text-subtle tabular-nums">
                {left > 0 && left < owed ? `${fmtMoney(left, currency)} will still be to pay.` : left === 0 ? 'This pays it in full.' : `Still to pay now: ${fmtMoney(owed, currency)}.`}
            </span>
            {err && <span className="text-[12.5px] due-late-text">{err}</span>}
            <div className="grid gap-2 sm:grid-cols-2">
                <button type="submit" disabled={saving} className={`${btn} bg-lilac text-white hover:bg-lilac/90`}>{saving ? 'Saving…' : 'Save payment'}</button>
                <button type="button" onClick={() => setOpen(false)} className={`${btn} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`}>Cancel</button>
            </div>
        </form>
    );
};

// A private note on a booking, only shown here ("prefers English", "follow up in March"):
// the note and an Edit beside its name; editing, a box to type in (opened from "+ Note").
const PrivateNote: React.FC<{ b: Booking; onSaved: (b: Booking) => void; open: boolean; setOpen: (v: boolean) => void }> = ({ b, onSaved, open, setOpen }) => {
    const [note, setNote] = useState(b.adminNote || '');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    if (!open && !b.adminNote) return null;
    const save = async () => {
        if (note.trim() === (b.adminNote || '')) { setOpen(false); return; }
        setBusy(true); setErr('');
        try { onSaved(await updateBookingDetails(b.id, { adminNote: note.trim() }, localStorage.getItem('authToken') || undefined)); setOpen(false); }
        catch { setErr('Could not save the note.'); }
        finally { setBusy(false); }
    };
    return (
        <div className="px-5 sm:px-6 py-3.5">
            <div className="flex items-baseline justify-between gap-3 mb-1.5">
                <span className="text-[12px] font-semibold text-text-subtle">Note <span className="font-normal">· only you see this</span></span>
                {!open && <button type="button" onClick={() => { setNote(b.adminNote || ''); setOpen(true); }} className="text-[13px] font-semibold text-lilac hover:underline">Edit</button>}
            </div>
            {open ? (
                <>
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Anything to remember about this booking" aria-label="Note" className={FLD} autoFocus />
                    <div className="mt-1.5 flex items-center justify-end gap-3">
                        {err && <span className="text-[12.5px] text-coral">{err}</span>}
                        <button type="button" onClick={() => { setNote(b.adminNote || ''); setOpen(false); }} className="text-[12.5px] text-text-subtle hover:text-text-light">Cancel</button>
                        <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save note'}</Button>
                    </div>
                </>
            ) : <p className="text-[14px] text-text-light whitespace-pre-wrap">{b.adminNote}</p>}
        </div>
    );
};

// A reading waiting on Today: who and what on the left (the price small under it), when
// it's due on the right in one line, coloured only when it's close or late, and a Done
// button (everything here is confirmed already, so a status menu would only repeat it).
const dueText = (b: Booking, now: number): { text: string; cls: string } => {
    const c = orderClock(b);
    if (c.kind === 'unpaid') return { text: 'Not paid yet', cls: 'text-text-subtle' };
    // a chat has no promised time: it turns amber after a day, since nothing else warns
    if (c.kind === 'left') return { text: `${c.left} question${c.left === 1 ? '' : 's'} left`, cls: 'text-text-subtle' };
    if (c.kind === 'waiting') return { text: `Waiting ${leftLabel(now - c.since)}`, cls: now - c.since > 24 * 3_600_000 ? 'due-soon-text' : 'text-text-subtle' };
    const left = c.due - now;
    const at = new Date(c.due);
    const sameDay = (x: Date, y: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) === y.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
    const when = sameDay(at, new Date(now)) ? `today ${time}` : `${at.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Jakarta' })} ${time}`;
    if (left < 0) return { text: `${leftLabel(-left)} late`, cls: 'due-late-text font-semibold' };
    return { text: `${leftLabel(left)} left · ${when}`, cls: left < soonMs(b.serviceId) ? 'due-soon-text font-semibold' : 'text-text-subtle' };
};
// The details' top line for a reading or chat still to send: the exact time it's due and
// how long is left ("Due Tue 10 Nov, 14:41 · 21 h left"), or how long a chat has waited.
const detailDue = (b: Booking, now: number): { text: string; cls: string } | null => {
    if ((b.date && b.time) || b.extraFor || b.status === 'done' || b.status === 'cancelled') return null;
    const c = orderClock(b);
    if (c.kind === 'unpaid' || c.kind === 'left') return null;
    const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).replace(/,(?= \d{2}:)/, ',');
    if (c.kind === 'waiting') {
        const late = now - c.since > 24 * 3_600_000;
        return { text: `Waiting ${leftLabel(now - c.since)} · paid ${fmt(c.since)}`, cls: late ? 'due-soon-text' : 'text-text-subtle' };
    }
    const left = c.due - now;
    if (left < 0) return { text: `${leftLabel(-left)} late · was due ${fmt(c.due)}`, cls: 'due-late-text font-semibold' };
    return { text: `Due ${fmt(c.due)} · ${leftLabel(left)} left`, cls: left < soonMs(b.serviceId) ? 'due-soon-text font-semibold' : 'text-text-subtle' };
};
// "Chat · 1 question" for "sasa chat" is just "1 question": the name already says it
const serviceAfterName = (b: Booking) => {
    const title = serviceTitle(b), pkg = packageOf(b);
    return (b.name || '').toLowerCase().includes(title.toLowerCase().split(/[\s/-]/)[0]) && pkg ? pkg : serviceLabel(b);
};
// A line on Today's lists: something not paid yet.
// Ask an unpaid customer to pay, in one click: on WhatsApp when there's a number (the
// total, BCA and QRIS), else a Gmail draft to their address with the same message
const BUSINESS_GMAIL = 'tarotreadingbymayanov@gmail.com';
export const AskToPay: React.FC<{ b: Booking; onSent: (field: WaField, at: string) => void; onNote: (text: string, kind: 'ok' | 'err') => void; big?: boolean; short?: boolean; secondary?: boolean; iconOnly?: boolean; label?: string }> = ({ b, onSent, onNote, big, short, secondary, iconOnly, label }) => {
    // short: just the channel (Today's row already says "Ask Lee to pay")
    if (waNumberOf(b.contact)) return <WaConfirmButton direct="pay" big={big} short={short} secondary={secondary} iconOnly={iconOnly} label={label} b={b} onSent={onSent} onNote={onNote} />;
    const email = emailOf(b.contact);
    if (!email) return null;
    const href = `https://mail.google.com/mail/?authuser=${encodeURIComponent(BUSINESS_GMAIL)}&view=cm&fs=1&to=${encodeURIComponent(email)}`
        + `&su=${encodeURIComponent('Your booking with Mayanov Tarot')}&body=${encodeURIComponent(paymentRequestText(b))}`;
    if (label) return <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={`Opens a Gmail draft to ${email} with the total`} className={PHONE_BTN}>{label}</a>;
    return (
        <a href={href} target="_blank" rel="noopener noreferrer" title={`Opens a Gmail draft to ${email} with the total`}
            className={big && secondary ? 'w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light px-4 text-[14px] font-semibold hover:bg-adm-hover transition-colors'
                : big ? 'w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-lilac text-white px-4 text-[14px] font-semibold hover:bg-lilac/90 transition-colors'
                : iconOnly ? 'inline-flex items-center justify-center h-8 w-8 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover transition-colors disabled:opacity-50'
                : SOFT_BTN} aria-label={iconOnly ? 'Ask to pay by email' : undefined}>
            <Mail size={big ? 16 : 14} />{iconOnly ? null : big && secondary ? 'Send payment details' : big ? `Ask ${(b.name || '').trim().split(/\s+/)[0] || 'them'} to pay by email` : short ? 'Email' : 'Ask to pay'}
        </a>
    );
};

const TodayLine: React.FC<{ b: Booking; onOpen: () => void; children?: React.ReactNode; note: React.ReactNode }> = ({ b, onOpen, children, note }) => (
    // on a phone the buttons go on a line of their own, so the name isn't squeezed
    <div onClick={onOpen} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 px-4 py-3 cursor-pointer hover:bg-adm-hover transition-colors">
        <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-text-light truncate">{b.name || '—'} <span className="font-normal text-text-subtle">· {serviceLabel(b)}</span></div>
            {note}
        </div>
        <div className="shrink-0 text-right text-sm font-semibold text-text-light tabular-nums whitespace-nowrap">{amountLabel(b)}</div>
        {children && <div className="shrink-0 basis-full sm:basis-auto flex justify-end" onClick={(e) => e.stopPropagation()}>{children}</div>}
    </div>
);

// view 'detail': only one booking's details popup (openId), for another screen (Sales) to
// open the same details as Orders and Schedule; onClosed when it's closed.
const BookingsView: React.FC<{ view: 'today' | 'calendar' | 'orders' | 'detail'; onOpen?: (v: 'calendar' | 'orders') => void; openId?: string; onClosed?: () => void; onCustomer?: () => void }> = ({ view: tab, onOpen, openId, onClosed, onCustomer }) => {
    // the hours of Today's calendar and the Schedule's week fill the screen down to its bottom
    const [todayFitRef, todayRoom] = useFitRoom();
    const [weekFitRef, weekRoom] = useFitRoom(1280);
    const HOUR_H = HOUR_PX; // px per hour on the week (48, as in Google Calendar)
    const weekBox = useRef<HTMLDivElement | null>(null);
    const GRID_H = GRID_HOURS * HOUR_H;
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [weekStart, setWeekStart] = useState<Date>(() => startOfWeek(new Date()));
    // what's loaded: the last 90 days (and anything open or unpaid), further back as the
    // Schedule goes there, or everything once Orders' "Load older" is pressed
    const [since, setSince] = useState(() => daysAgoISO(90));
    const [full, setFull] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(openId || null);
    const [ticking, setTicking] = useState<Set<string>>(new Set()); // readings being ticked off on Orders
    // Today: a ticked to-do waits a few seconds (with Undo) before it's saved, because marking
    // a session paid also confirms it and sends the invite, which can't be taken back
    const [pendingTick, setPendingTick] = useState<Record<string, 'sent' | 'paid'>>({});
    const tickTimers = useRef<Record<string, number>>({});
    const detailOnly = tab === 'detail';
    useEffect(() => { if (detailOnly && !selectedId) onClosed?.(); }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
    const [editing, setEditing] = useState(false);
    useEffect(() => { setEditing(false); setEditBooking(false); }, [selectedId]);
    // the whole booking being edited (its client, time, price, question)
    const [editBooking, setEditBooking] = useState(false);
    // everyone who has booked, to pick a booking's client from (their newest name and contact)
    const clientOpts = useMemo(() => {
        const seen = new Set<string>();
        return groupBookings(bookings).map((g) => [...g].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || ''))[0])
            .filter((x) => x.name)
            .map((x) => ({ label: [x.name, x.contact].filter(Boolean).join(' · '), name: x.name!, contact: x.contact || '' }))
            .filter((o) => !seen.has(o.label) && seen.add(o.label))
            .sort((x, y) => x.label.localeCompare(y.label));
    }, [bookings]);
    // the popup's two small forms (a note, extra time), closed again for each booking
    const [noteOpen, setNoteOpen] = useState(false);
    const [extraOpen, setExtraOpen] = useState(false);
    // on a phone: Record payment (an event's) was tapped at the bottom, its form shows in the popup
    const [phonePay, setPhonePay] = useState(false);
    const [restoreOpen, setRestoreOpen] = useState(false);
    useEffect(() => { setNoteOpen(false); setExtraOpen(false); setRestoreOpen(false); setPhonePay(false); }, [selectedId]);
    // a booking saved on the server: its new copy replaces the old one here
    const replaceBooking = (u: Booking) => setBookings((prev) => prev.map((x) => (x.id === u.id ? { ...x, ...u } : x)));
    const [orderView, setOrderView] = useState<'active' | 'done' | 'cancelled'>('active');
    // Orders' Done and Cancelled lanes: the latest few, or all of them
    const [laneAll, setLaneAll] = useState<Record<string, boolean>>({});
    // Orders' table: search, service filter and sort (by how close it's due, first)
    const [orderQ, setOrderQ] = useState('');
    const [orderSvc, setOrderSvc] = useState('all');
    const [orderSort, onOrderSort, setOrderSortTo] = useSort<'due' | 'customer' | 'service' | 'ref'>({ key: 'due', dir: 'asc' });
    const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
    const [calEvents, setCalEvents] = useState<CalEvent[]>([]);
    const [showAdd, setShowAdd] = useState(false);
    // a session from her own calendar being turned into a booking
    const [fromEntry, setFromEntry] = useState<CalEvent | null>(null);
    // her calendar for Today (today and the six days after it)
    const [soonEvents, setSoonEvents] = useState<CalEvent[]>([]);
    // Drag-to-reschedule state for the weekly grid.
    const [drag, setDrag] = useState<null | { id: string; originDay: number; originStart: number; dur: number; curDay: number; curStart: number; moved: boolean }>(null);
    const gridRef = useRef<HTMLDivElement | null>(null);
    const dragStart = useRef({ x: 0, y: 0, colW: 100 });

    const flash = (text: string, kind: 'ok' | 'err') => { setNotice({ text, kind }); setTimeout(() => setNotice(null), 3000); };

    const loadedOnce = useRef(false);
    const load = async () => {
        setLoading(true);
        setError('');
        try {
            const token = localStorage.getItem('authToken') || undefined;
            // (one booking's popup for another screen: it may be an old one, so all of them)
            setBookings(await getAllBookings(token, detailOnly || full ? {} : { since }));
        } catch (e) {
            // (signed out: the sign-in shows on top, and it loads again after)
            if (e instanceof Error && e.message === 'HTTP_401') return;
            setError('Could not load bookings. Make sure you are logged in and the server is reachable.');
        } finally {
            setLoading(false);
            // (on opening, the effects below already ask for the calendar: only a reload asks again)
            if (loadedOnce.current && !detailOnly) {
                fetchEvents(weekStart);
                if (tab === 'today') fetchSoon();
            }
            loadedOnce.current = true;
        }
    };

    useEffect(() => { load(); }, [since, full]); // eslint-disable-line react-hooks/exhaustive-deps
    // the background sync changed something (a move in Google Calendar, an unpaid booking
    // cancelled): load again, quietly
    const loadRef = useRef(load);
    loadRef.current = load;
    useEffect(() => {
        const again = () => { loadRef.current(); };
        window.addEventListener(BOOKINGS_CHANGED, again);
        return () => window.removeEventListener(BOOKINGS_CHANGED, again);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Pull the owner's Google Calendar events for the visible week (context around bookings).
    const fetchEvents = async (ws: Date) => {
        try {
            const token = localStorage.getItem('authToken') || undefined;
            setCalEvents(await getCalendarEvents(toISO(ws), toISO(addDays(ws, 6)), token));
        } catch { setCalEvents([]); }
    };
    useEffect(() => {
        if (detailOnly) return;
        fetchEvents(weekStart);
        // a week further back than what's loaded: load from there
        if (toISO(weekStart) < since) setSince(toISO(weekStart));
    }, [weekStart]); // eslint-disable-line react-hooks/exhaustive-deps
    const fetchSoon = async () => {
        try {
            const t = new Date();
            setSoonEvents(await getCalendarEvents(toISO(t), toISO(addDays(t, 6)), localStorage.getItem('authToken') || undefined));
        } catch { setSoonEvents([]); }
    };
    useEffect(() => { if (tab === 'today') fetchSoon(); }, [tab]);

    const changeStatus = async (id: string, status: Booking['status']): Promise<boolean> => {
        try {
            const token = localStorage.getItem('authToken');
            const res = await fetch(`/api/admin/bookings/${id}/status`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({ status }),
            });
            // a cancelled session can't come back onto a time that's been booked since
            if (res.status === 409) { flash('That time has been booked since. Pick another time in its details to bring it back.', 'err'); setSelectedId(id); return false; }
            if (!res.ok) { flash('Could not change the status.', 'err'); return false; }
            setBookings((prev) => prev.map((b) => (b.id === id ? { ...b, status, doneAt: status === 'done' ? (b.status === 'done' ? b.doneAt : new Date().toISOString()) : null, ...(status !== 'cancelled' ? { cancelReason: null } : {}) } : b)));
            return true;
        } catch { flash('Could not change the status.', 'err'); return false; }
    };

    // mark a booking paid / unpaid (the same switch as on Sales)
    const [payBusy, setPayBusy] = useState<string | null>(null);
    const togglePaid = async (b: Booking) => {
        const next = b.paymentStatus === 'paid' ? 'unpaid' : 'paid';
        setPayBusy(b.id);
        setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, paymentStatus: next } : x)));
        try {
            // the server's copy: marking a session paid also confirms it and sends its invite
            const saved = await updatePaymentStatus(b.id, next, localStorage.getItem('authToken') || undefined);
            setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, ...saved } : x)));
            if (saved.inviteOnPay === false && b.inviteOnPay) flash('Paid. Confirmed and the calendar invite is sent.', 'ok');
        } catch {
            setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, paymentStatus: b.paymentStatus } : x)));
            flash('Could not update payment. Try again.', 'err');
        } finally { setPayBusy(null); }
    };

    // the confirmation went out from Mayanov's WhatsApp: show it on the booking
    // a WhatsApp message went out (the confirmation, or the payment request)
    const markWa = (id: string, field: WaField, at: string) =>
        setBookings((prev) => prev.map((x) => (x.id === id ? { ...x, [field]: at } : x)));
    // a chat bundle's questions: answered one, they asked the next, or take back the last answer
    const [qBusy, setQBusy] = useState<string | null>(null);
    const questionsAct = async (b: Booking, action: 'answered' | 'asked' | 'undo') => {
        setQBusy(b.id);
        try {
            const token = localStorage.getItem('authToken');
            const res = await fetch(`/api/admin/bookings/${encodeURIComponent(b.id)}/questions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({ action }),
            });
            if (!res.ok) { flash('Could not save it. Try again.', 'err'); return; }
            const u: Booking = await res.json();
            setBookings((prev) => prev.map((x) => (x.id === u.id ? { ...x, ...u } : x)));
            const q = bundleState(u);
            const who = b.name || 'Their chat';
            if (action === 'answered') flash(u.status === 'done' ? `${who}: all ${q?.total ?? ''} questions answered. It's under Done.`.replace('  ', ' ')
                : `${who}: ${q?.used} of ${q?.total} used. It waits under Questions left.`, 'ok');
            else if (action === 'asked') flash(`${who} asked a new question. The 6-hour clock is on.`, 'ok');
            else flash('Last answer taken back.', 'ok');
        } catch { flash('Could not save it. Try again.', 'err'); } finally { setQBusy(null); }
    };
    const markEmailSent = (id: string, at: string) =>
        setBookings((prev) => prev.map((x) => (x.id === id ? { ...x, paidEmailSentAt: at } : x)));

    // ---- drag-to-reschedule (weekly grid) ----
    const beginDrag = (e: React.PointerEvent, b: Booking, di: number) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const body = gridRef.current;
        const colW = body ? (body.getBoundingClientRect().width - 56) / 7 : 100;
        dragStart.current = { x: e.clientX, y: e.clientY, colW };
        const start = toMin(b.time);
        setDrag({ id: b.id, originDay: di, originStart: start, dur: b.durationMin && b.durationMin > 0 ? b.durationMin : 30, curDay: di, curStart: start, moved: false });
    };

    useEffect(() => {
        if (!drag) return;
        const onMove = (e: PointerEvent) => {
            const { x, y, colW } = dragStart.current;
            const dMin = Math.round(((e.clientY - y) / HOUR_H) * 60 / 30) * 30;
            const dCol = Math.round((e.clientX - x) / colW);
            const curStart = clamp(drag.originStart + dMin, DAY_START, DAY_END - drag.dur);
            const curDay = clamp(drag.originDay + dCol, 0, 6);
            const moved = curStart !== drag.originStart || curDay !== drag.originDay;
            if (curStart !== drag.curStart || curDay !== drag.curDay || moved !== drag.moved) {
                setDrag((d) => d && ({ ...d, curStart, curDay, moved }));
            }
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            const d = drag;
            if (!d.moved) { setSelectedId(d.id); setDrag(null); return; }
            const newDate = toISO(addDays(weekStart, d.curDay));
            const newTime = toHHMM(d.curStart);
            setBookings((prev) => prev.map((b) => (b.id === d.id ? { ...b, date: newDate, time: newTime } : b)));
            setDrag(null);
            (async () => {
                try {
                    const token = localStorage.getItem('authToken') || undefined;
                    const moved = await rescheduleBooking(d.id, newDate, newTime, undefined, token);
                    flash(moved.gcalStale
                        ? `Moved to ${newTime}. Google Calendar didn't take the change yet, so it may still show the old time. It will try again.`
                        : 'Booking moved.', moved.gcalStale ? 'err' : 'ok');
                } catch (err) {
                    flash(err instanceof Error && err.message === 'SLOT_TAKEN' ? 'That slot is taken — reverted.' : 'Move failed — reverted.', 'err');
                } finally { load(); }
            })();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
    }, [drag, weekStart]);

    const scheduled = useMemo(() => bookings.filter((b) => b.date && b.time), [bookings]);
    // Cancelled sessions are dropped from the calendar entirely.
    const calendarSessions = useMemo(() => scheduled.filter((b) => b.status !== 'cancelled'), [scheduled]);
    const orders = useMemo(
        () => bookings.filter((b) => !(b.date && b.time) && !b.extraFor && !isSessionService(b)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        [bookings],
    );
    const activeOrders = useMemo(
        () => orders.filter((b) => b.status !== 'done' && b.status !== 'cancelled').sort((a, b) => urgency(a) - urgency(b)),
        [orders],
    );
    // the clocks on Orders move on by themselves
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        setNow(Date.now());
        const iv = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(iv);
    }, [tab]);
    const doneOrders = useMemo(() => orders.filter((b) => b.status === 'done'), [orders]);
    // every cancelled booking, sessions and readings alike, newest first: kept, never deleted
    const cancelledBookings = useMemo(
        () => bookings.filter((b) => b.status === 'cancelled').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        [bookings],
    );

    // Jump to the week of the nearest upcoming session once data loads.
    useEffect(() => {
        if (!calendarSessions.length) return;
        const todayISO = toISO(new Date());
        const upcoming = [...new Set(calendarSessions.map((b) => b.date))].filter((d) => d >= todayISO).sort();
        if (upcoming.length) setWeekStart(startOfWeek(parseISO(upcoming[0])));
    }, [calendarSessions.length]); // eslint-disable-line react-hooks/exhaustive-deps

    const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
    // the day the phone's calendar shows: picked in the week strip; today when it's this
    // week, else the week's first day
    const [pickDay, setPickDay] = useState<string | null>(null);
    const dayShown = pickDay && weekDays.some((d) => toISO(d) === pickDay) ? pickDay
        : weekDays.some((d) => toISO(d) === toISO(new Date())) ? toISO(new Date()) : toISO(weekDays[0]);
    const byDay = useMemo(() => {
        const map: Record<string, Booking[]> = {};
        calendarSessions.forEach((b) => { (map[b.date] ||= []).push(b); });
        return map;
    }, [calendarSessions]);

    // External Google Calendar events (timed, busy) — excluding our own booking events,
    // which are already drawn as session blocks. Grouped by day for the grid.
    const weekEntries = useMemo(() => ownEntries(calEvents, bookings), [calEvents, bookings]);
    const gcalByDay = useMemo(() => {
        const map: Record<string, CalEvent[]> = {};
        weekEntries.forEach((e) => { (map[e.date] ||= []).push(e); });
        return map;
    }, [weekEntries]);
    const soonEntries = useMemo(() => ownEntries(soonEvents, bookings), [soonEvents, bookings]);
    // Today's lists: readings waiting (paid, most urgent first), and what's not paid yet
    // (still to come or still open; the newest first)
    const readingsDue = useMemo(() => activeOrders.filter((b) => orderClock(b).kind !== 'unpaid'), [activeOrders]);
    const unpaid = useMemo(() => {
        const t = toISO(new Date());
        return bookings
            // (a past order from the old tracker still marked not paid isn't one to chase from here)
            .filter((b) => b.paymentStatus !== 'paid' && b.status !== 'cancelled' && b.source !== 'import' && !(b.date && b.time && b.date < t && b.status === 'done'))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }, [bookings]);

    const selectedBooking = useMemo(() => bookings.find((b) => b.id === selectedId) || null, [bookings, selectedId]);
    const todayISO = toISO(new Date());
    const weekLabel = `${weekDays[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – ${weekDays[6].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;

    // the status as one pill; pick another from its menu
    const StatusControl: React.FC<{ b: Booking }> = ({ b }) => (
        <StatusSelect status={b.status} onChange={(s) => s !== b.status && changeStatus(b.id, s)} />
    );


    const scheduleNote = (
        <span className="block space-y-2.5">
            <span className="block">Click a session for its details, drag it to move it. Grey is your own calendar: click a session there to make it a booking.</span>
            <span className="block"><ScheduleKey /></span>
            <span className="block">Cancelled sessions leave the calendar and free their time. They're kept under Orders → Cancelled.</span>
        </span>
    );
    // the week opens near now (a third of the way down) when it's this week, else at 08:00
    const [weekOpened, setWeekOpened] = useState('');
    useLayoutEffect(() => {
        const key = toISO(weekStart);
        if (weekRoom == null || weekOpened === key || tab !== 'calendar' || !weekBox.current) return;
        openAt(weekBox.current, weekDays.some((d) => toISO(d) === toISO(new Date())), Date.now()); setWeekOpened(key);
    }, [weekStart, weekRoom, tab, loading]); // eslint-disable-line react-hooks/exhaustive-deps
    const navBtn = 'grid place-items-center w-8 h-8 max-sm:w-[40px] max-sm:h-[40px] max-sm:rounded-[10px] rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover transition-colors';
    // a day back or on (the week follows when it's crossed)
    const stepDay = (n: number) => {
        const next = addDays(parseISO(dayShown), n);
        const iso = toISO(next);
        if (!weekDays.some((d) => toISO(d) === iso)) setWeekStart(startOfWeek(next));
        setPickDay(iso);
    };

    const initialLoading = loading && bookings.length === 0;

    return (
        <div className={detailOnly ? '' : 'space-y-5 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[48px] max-sm:px-0 max-sm:space-y-0'}>
            {!detailOnly && tab === 'today' && <PhoneBar title="Today">
                <button type="button" onClick={() => setShowAdd(true)} aria-label="Add booking"><Plus size={22} /></button>
            </PhoneBar>}
            {!detailOnly && tab === 'today' && (
                <div className="max-sm:hidden flex items-center sm:items-end justify-between gap-4">
                    <div>
                        <h1 className="text-[26px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Today</h1>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <IconButton onClick={load} title="Refresh" aria-label="Refresh" className="max-sm:hidden"><RefreshCcw size={16} className={loading ? 'animate-spin' : ''} /></IconButton>
                        <button type="button" onClick={() => setShowAdd(true)} aria-label="Add booking" className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] bg-lilac text-white hover:bg-lilac/90 max-sm:h-[44px] max-sm:w-[44px] max-sm:px-0 max-sm:rounded-[10px]">
                            <Plus size={17} /><span className="hidden sm:inline">New booking</span>
                        </button>
                    </div>
                </div>
            )}
            {!detailOnly && tab !== 'today' && <PageHeader
                title={tab === 'calendar' ? 'Schedule' : 'Orders'}
                tone="work"
                info={tab === 'calendar' ? <InfoPanel label="What the colours mean">{scheduleNote}</InfoPanel> : undefined}
                note={tab === 'calendar' ? undefined
                    : 'Readings and chats have no fixed time; each has until when it’s due. Click one for its details, tick its circle once it’s sent.'}
                onRefresh={load}
                refreshing={loading}
            >
                <Button onClick={() => setShowAdd(true)} title="Add booking">
                    <Plus size={16} /> <span className="hidden sm:inline">Add booking</span>
                </Button>
            </PageHeader>}

            {(showAdd || fromEntry) && (
                <AddBookingModal
                    key={fromEntry?.id || 'new'}
                    bookings={bookings}
                    fromEntry={fromEntry || undefined}
                    onClose={() => { setShowAdd(false); setFromEntry(null); }}
                    onCreated={(msg) => { setShowAdd(false); setFromEntry(null); flash(msg, 'ok'); load(); }}
                />
            )}

            {error && !detailOnly && <div className="text-sm text-red-300 bg-red-500/10 border border-red-400/25 rounded-xl px-3 py-2.5">{error}</div>}

            {notice && (
                <div className={`fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-[60] px-3 py-2.5 rounded-xl shadow-lg text-sm border ${notice.kind === 'ok' ? 'bg-sage/15 border-sage/40 text-sage' : 'bg-coral/15 border-coral/40 text-coral-deep'}`}>
                    {notice.text}
                </div>
            )}

            {initialLoading && !detailOnly && <LoaderCard />}

            {/* ---------------- CALENDAR — weekly time grid ---------------- */}
            {!initialLoading && tab === 'calendar' && (
                <div className="space-y-5 max-sm:space-y-0">
                    <div className="rounded-2xl bg-surface-1 border border-adm-line overflow-hidden max-sm:rounded-none max-sm:border-x-0 max-sm:border-t-0">
                        {/* week nav */}
                        <div className="flex items-center justify-between px-3 py-2.5 border-b border-adm-line">
                            {/* (a week at a time on the computer; a day at a time where the strip of days shows — the board) */}
                            <div className="flex items-center gap-2">
                                <button aria-label="Previous week" className={`${navBtn} max-xl:hidden`} onClick={() => setWeekStart(addDays(weekStart, -7))}><ChevronLeft size={16} /></button>
                                <button aria-label="Previous day" className={`${navBtn} xl:hidden`} onClick={() => stepDay(-1)}><ChevronLeft size={16} /></button>
                                <button className="px-3 h-8 max-sm:h-[40px] max-sm:rounded-[10px] max-sm:text-[15px] rounded-lg border border-adm-line-2 bg-surface-1 text-text-light text-[13px] font-semibold hover:bg-adm-hover transition-colors" onClick={() => { setWeekStart(startOfWeek(new Date())); setPickDay(null); setWeekOpened(''); }}>Today</button>
                                <button aria-label="Next week" className={`${navBtn} max-xl:hidden`} onClick={() => setWeekStart(addDays(weekStart, 7))}><ChevronRight size={16} /></button>
                                <button aria-label="Next day" className={`${navBtn} xl:hidden`} onClick={() => stepDay(1)}><ChevronRight size={16} /></button>
                            </div>
                            <h2 className="max-xl:hidden text-text-light font-semibold text-sm">{weekLabel}</h2>
                            <span className="xl:hidden flex items-center gap-1">
                                <h2 className="text-text-light font-semibold text-[15px] tabular-nums">{parseISO(dayShown).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/^(\w+) /, '$1, ')}</h2>
                                <span className="sm:hidden -mr-1.5 inline-flex"><InfoPanel align="end" label="What the colours mean">{scheduleNote}</InfoPanel></span>
                            </span>
                        </div>

                        {/* on a phone: the week as a strip of days, and the day picked as a calendar */}
                        <div className="xl:hidden">
                            <div className="grid grid-cols-7 gap-1 px-2 py-2 border-b border-adm-line">
                                {weekDays.map((d, i) => {
                                    const iso = toISO(d);
                                    const on = iso === dayShown;
                                    const isToday = iso === todayISO;
                                    const n = calendarSessions.filter((b) => b.date === iso && b.time).length;
                                    return (
                                        <button key={iso} onClick={() => setPickDay(iso)} aria-pressed={on} aria-label={`${WEEKDAYS[i]} ${d.getDate()}${n ? `, ${n} session${n > 1 ? 's' : ''}` : ''}`}
                                            className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-colors ${on ? 'bg-lilac text-white' : isToday ? 'bg-lilac/10 text-lilac' : 'text-text-light hover:bg-adm-hover'}`}>
                                            <span className={`text-[11px] ${on ? 'text-white/85' : 'text-text-subtle'}`}>{WEEKDAYS[i].slice(0, 3)}</span>
                                            <span className="text-[15px] font-bold tracking-[-0.01em] leading-none">{d.getDate()}</span>
                                            <span className={`h-1 w-1 rounded-full ${n ? (on ? 'bg-white' : 'bg-lilac') : 'bg-transparent'}`} />
                                        </button>
                                    );
                                })}
                            </div>
                            <DayTimeline iso={dayShown} bookings={calendarSessions} entries={weekEntries} now={now}
                                onBooking={setSelectedId} onEntry={setFromEntry} />
                        </div>

                        {/* grid */}
                        <div className="hidden xl:block overflow-x-auto">
                            <div className="min-w-[760px]">
                                {/* day headers (they stay on top; only the hours scroll under them) */}
                                <div className="grid border-b border-adm-line overflow-y-hidden" style={{ gridTemplateColumns: '3.5rem repeat(7, minmax(0,1fr))', scrollbarGutter: 'stable' }}>
                                    <div />
                                    {weekDays.map((d, i) => {
                                        const isToday = toISO(d) === todayISO;
                                        return (
                                            <div key={i} className={`py-2 text-center border-l border-adm-line ${isToday ? 'bg-lilac/10' : ''}`}>
                                                <div className={`text-[12px] ${isToday ? 'text-lilac' : 'text-text-subtle'}`}>{WEEKDAYS[i]}</div>
                                                <div className={`text-lg font-bold tracking-[-0.01em] ${isToday ? 'text-lilac' : 'text-text-light'}`}>{d.getDate()}</div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* body: time gutter + 7 day columns, 24 hours, scrolling to the bottom of the window */}
                                <div ref={(el) => { weekFitRef(el); weekBox.current = el; }} className="overflow-y-auto overscroll-contain" style={{ height: Math.max(320, weekRoom ?? 640), scrollbarGutter: 'stable' }} data-lenis-prevent>
                                <div ref={gridRef} className="grid relative select-none" style={{ gridTemplateColumns: '3.5rem repeat(7, minmax(0,1fr))' }}>
                                    {/* time gutter */}
                                    <div className="relative" style={{ height: GRID_H }}>
                                        {HOURS.filter((h) => h > DAY_START / 60 && h < DAY_END / 60).map((h) => (
                                            <div key={h} className="absolute right-2 -translate-y-1/2 text-[0.65rem] text-text-subtle tabular-nums" style={{ top: (h - DAY_START / 60) * HOUR_H }}>{fmtHour(h)}</div>
                                        ))}
                                    </div>

                                    {/* day columns */}
                                    {weekDays.map((day, di) => {
                                        const dayISO = toISO(day);
                                        const isToday = dayISO === todayISO;
                                        const sessions = (byDay[dayISO] || []);
                                        return (
                                            <div key={di} className={`relative border-l border-adm-line ${isToday ? 'bg-lilac/[0.04]' : ''}`} style={{ height: GRID_H }}>
                                                {/* hour lines */}
                                                {HOURS.map((h) => (
                                                    <div key={h} className="absolute left-0 right-0 border-t border-adm-line" style={{ top: (h - DAY_START / 60) * HOUR_H }} />
                                                ))}
                                                {/* now: a red line across today (as on the phone, and in Google Calendar) */}
                                                {isToday && (() => {
                                                    const j = new Date(now + 7 * 3_600_000);
                                                    const m = j.getUTCHours() * 60 + j.getUTCMinutes();
                                                    return (
                                                        <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: ((m - DAY_START) / 60) * HOUR_H }}>
                                                            <div className="relative border-t-2" style={{ borderColor: '#e5484d' }}>
                                                                <span className="absolute -left-1 -top-[5px] w-2 h-2 rounded-full" style={{ background: '#e5484d' }} />
                                                            </div>
                                                        </div>
                                                    );
                                                })()}
                                                {/* Google Calendar events (read-only context, behind sessions) */}
                                                {(gcalByDay[dayISO] || []).map((e) => {
                                                    const s = toMin(e.time!);
                                                    const en = (e.endTime && e.endDate === dayISO) ? toMin(e.endTime) : (e.endTime ? DAY_END : s + 30);
                                                    const top = clamp(((s - DAY_START) / 60) * HOUR_H, 0, GRID_H);
                                                    const bottom = clamp(((en - DAY_START) / 60) * HOUR_H, 0, GRID_H);
                                                    if (bottom <= 0 || top >= GRID_H) return null;
                                                    const height = Math.max(16, bottom - top - 2);
                                                    const span = `${e.time}${e.endTime ? `–${e.endTime}` : ''} · ${e.title}`;
                                                    // the site's own rest / travel entries are part of a booking: not clickable
                                                    if (isHelperEntry(e)) return (
                                                        <div key={e.id} title={span}
                                                            className="absolute left-1 right-1 rounded-md border border-black/10 px-1.5 py-0.5 overflow-hidden pointer-events-none z-0 opacity-60 blk-personal"
                                                            style={{ top, height }}>
                                                            {height > 18 && <div className="text-[10px] font-medium truncate leading-tight personal-text">{e.title}</div>}
                                                        </div>
                                                    );
                                                    // a session she typed in (looks like one): stronger, with a dashed edge;
                                                    // a personal entry (gym, lunch): faint. Both can be made a booking.
                                                    const session = isSessionTitle(e.title);
                                                    return (
                                                        <button key={e.id} type="button" onClick={() => setFromEntry(e)}
                                                            title={`${span} (your Google Calendar). Click to turn it into a booking.`}
                                                            className={`group absolute left-1 right-1 rounded-md px-1.5 py-0.5 overflow-hidden text-left z-0 transition hover:ring-2 hover:ring-lilac/60 ${session ? `svc-${serviceFromTitle(e.title)} blk-entry bg-surface-1` : 'blk-personal border border-black/10 opacity-55 hover:opacity-100'}`}
                                                            style={{ top, height }}>
                                                            <div className="text-[8px] font-bold uppercase tracking-wider leading-none" style={session ? { color: 'rgb(var(--svc))' } : undefined}>
                                                                {session ? <>Not booked yet<span className="hidden group-hover:inline"> · add</span></> : 'Busy'}
                                                            </div>
                                                            {height > 22 && <div className={`text-[10px] font-medium truncate leading-tight mt-0.5 ${session ? 'text-text-light' : 'personal-text'}`}>{e.title}</div>}
                                                        </button>
                                                    );
                                                })}
                                                {/* session blocks */}
                                                {sessions.map((b) => {
                                                    const start = toMin(b.time);
                                                    const dur = b.durationMin && b.durationMin > 0 ? b.durationMin : 30;
                                                    const top = Math.max(0, ((start - DAY_START) / 60) * HOUR_H);
                                                    const height = Math.max(22, (dur / 60) * HOUR_H - 3);
                                                    const endMin = start + dur;
                                                    const endStr = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
                                                    return (
                                                        <div
                                                            key={b.id}
                                                            onPointerDown={(e) => beginDrag(e, b, di)}
                                                            title={`${b.time}–${endStr} · ${serviceLabel(b)} · ${b.name}${b.paymentStatus === 'paid' ? '' : ' · unpaid'} — click for details, drag to reschedule`}
                                                            className={`absolute left-1 right-1 rounded-md border px-1.5 py-1 text-left overflow-hidden transition-shadow cursor-grab active:cursor-grabbing touch-none ${blockClass(b)} text-text-light ${selectedId === b.id ? 'ring-2 ring-black/60' : ''} ${drag?.id === b.id ? 'opacity-30' : ''}`}
                                                            style={{ top, height }}
                                                        >
                                                            {b.paymentStatus !== 'paid' && <span title="Not paid" className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />}
                                                            {height < 34 ? (
                                                                // a 30-minute session: one line, the time and who
                                                                <div className="text-[10px] font-semibold leading-tight truncate pr-2">{b.status === 'done' && '✓ '}<span className="tabular-nums opacity-80">{b.time}</span> {b.name}</div>
                                                            ) : (
                                                                <>
                                                                    <div className="text-[9px] font-semibold leading-none tabular-nums opacity-90 pr-2">{b.status === 'done' && '✓ '}{b.time}–{endStr}{b.status === 'pending' && ' · pending'}</div>
                                                                    <div className="text-[11px] font-semibold leading-tight truncate mt-0.5">{b.name}</div>
                                                                    {height > 44 && <div className="text-[10px] leading-tight truncate opacity-90">{serviceLabel(b)}</div>}
                                                                </>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    })}
                                    {drag && drag.moved && (
                                        <div className="absolute z-30 pointer-events-none rounded-md border-2 border-lilac bg-lilac/25 px-1.5 py-1 overflow-hidden shadow-lg"
                                            style={{
                                                left: `calc(3.5rem + (100% - 3.5rem) * ${drag.curDay} / 7 + 2px)`,
                                                width: `calc((100% - 3.5rem) / 7 - 8px)`,
                                                top: ((drag.curStart - DAY_START) / 60) * HOUR_H,
                                                height: Math.max(22, (drag.dur / 60) * HOUR_H - 3),
                                            }}>
                                            <div className="text-[9px] font-bold tabular-nums text-lilac leading-none">{toHHMM(drag.curStart)}–{toHHMM(drag.curStart + drag.dur)}</div>
                                        </div>
                                    )}
                                </div>
                                </div>
                            </div>
                        </div>
                    </div>


                </div>
            )}

            {/* ---------------- TODAY — the day as one list in time order ---------------- */}
            {!initialLoading && tab === 'today' && (() => {
                const tomorrowISO = toISO(addDays(new Date(), 1));
                const at = (iso: string, hhmm: string) => Date.parse(`${iso}T${hhmm}:00+07:00`);
                const dayOf = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
                const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
                const todos = readingsDue.map((b) => readingTodo(b, now)).filter((t): t is Todo => !!t);
                const UNDO_MS = 5000;
                const dropPending = (id: string) => setPendingTick((p) => { const n = { ...p }; delete n[id]; return n; });
                const startTick = (b: Booking, kind: 'sent' | 'paid') => {
                    setPendingTick((p) => ({ ...p, [b.id]: kind }));
                    tickTimers.current[b.id] = window.setTimeout(async () => {
                        delete tickTimers.current[b.id];
                        if (kind === 'sent') await changeStatus(b.id, 'done'); else await togglePaid(b);
                        dropPending(b.id);
                    }, UNDO_MS);
                };
                const undoTick = (id: string) => {
                    window.clearTimeout(tickTimers.current[id]);
                    delete tickTimers.current[id];
                    dropPending(id);
                };
                // a deadline said as a time: "Due by 14:56 · 2 h left", "Was due Sat 14 Nov 14:56 · 2 d late"
                const dueText = (t: Todo): React.ReactNode => {
                    if (!Number.isFinite(t.at)) return t.pill;
                    const d = dayOf(t.at);
                    const day = d === todayISO ? '' : `${d === tomorrowISO ? 'tomorrow' : parseISO(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} `;
                    const left = t.at - now;
                    return left <= 0
                        ? <>Was due {day}{clock(t.at)} <TimePill tone="late" className="ml-1">{spanLabel(-left)} late</TimePill></>
                        : <>Due by {day}{clock(t.at)} <TimePill tone={t.tone === 'soon' ? 'soon' : 'ok'} className="ml-1">{spanLabel(left)} left</TimePill></>;
                };
                const dot = (id?: string, dashed = false) => dashed
                    ? <span aria-hidden className="mt-[7px] w-2.5 h-2.5 shrink-0 rounded-full border-2 border-dashed" style={{ borderColor: colorFor(id) }} />
                    : <span aria-hidden className="mt-[7px] w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: colorFor(id) }} />;

                // 1. TO DO: only what's waiting on her. Readings and chats to answer, then orders
                // not paid yet. One bold line saying what to do, one grey line saying how close it is.
                // (name, sub and phone: the same row on a phone, one line each and the button at the right)
                type Job = { key: string; b: Booking; rank: number; title: string; when: React.ReactNode; actions: React.ReactNode; done: 'sent' | 'paid'; name: string; sub: React.ReactNode; phone: React.ReactNode };
                const jobs: Job[] = [
                    ...todos.map((t): Job => {
                        const reply = replyLink(t.b);
                        // a New Year Reading: its one button opens the reading maker
                        const ny = t.b.serviceId === 'newyear';
                        const draft = ny ? newYearDraftNote(t.b) : null;
                        const left = Number.isFinite(t.at) ? t.at - now : NaN;
                        return {
                            key: t.b.id, b: t.b, done: 'sent',
                            rank: t.tone === 'late' ? 0 : t.tone === 'soon' ? 1 : 2,
                            title: t.title,
                            name: nameOf(t.b, 'Someone'),
                            sub: <>{shortLabel(t.b)}{Number.isFinite(left) && <TimePill tone={left <= 0 ? 'late' : t.tone === 'soon' ? 'soon' : 'ok'}>{spanLabel(Math.abs(left))} {left <= 0 ? 'late' : 'left'}</TimePill>}</>,
                            phone: ny ? <button type="button" onClick={() => openNewYearReading(t.b)} className={PHONE_BTN}>{draft ? 'Continue' : 'Write'}</button>
                                : reply && <a href={reply.href} target="_blank" rel="noopener noreferrer" className={PHONE_BTN}>{reply.kind === 'email' ? 'Email' : 'Reply'}</a>,
                            when: <><span>{dueText(t)}</span>{draft && ` · ${draft}`}</>,
                            actions: ny ? <button type="button" onClick={() => openNewYearReading(t.b)} className={SOFT_BTN}>
                                <PenLine size={14} />{draft ? 'Continue' : 'Write reading'}
                            </button> : reply && <a href={reply.href} target="_blank" rel="noopener noreferrer" className={SOFT_BTN}
                                title={reply.kind === 'email' ? `Open ${reply.to}'s emails in Gmail` : `Open ${t.b.name || 'their'} WhatsApp chat`}>
                                {reply.kind === 'email' ? <Mail size={14} /> : <FaWhatsapp size={14} />}{reply.kind === 'email' ? 'Email' : 'WhatsApp'}
                            </a>,
                        };
                    }),
                    ...unpaid.map((b): Job => ({
                        key: `pay-${b.id}`, b, rank: 3, done: 'paid',
                        title: `Ask ${(nameOf(b) || 'them').split(/\s+/)[0]} to pay`,
                        name: nameOf(b, 'Someone'),
                        // (what's left to pay: after a down payment only the rest — the board 'Admin on mobile')
                        sub: (() => { const o = paidOwed(b).owed; const c = amountForBooking(b)?.currency || 'IDR'; return o > 0 ? fmtShort(o, c) : amountShort(b); })(),
                        phone: <AskToPay b={b} label="Ask" onSent={(f, at2) => markWa(b.id, f, at2)} onNote={flash} />,
                        when: <>{[shortLabel(b), restLabel(b)].filter(Boolean).join(' · ')}{b.date && b.time ? ` · ${dayWord(b.date)} ${b.time}` : ''}</>,
                        actions: <AskToPay short b={b} onSent={(f, at2) => markWa(b.id, f, at2)} onNote={flash} />,
                    })),
                ].sort((x, y) => x.rank - y.rank);
                const lateCount = todos.filter((t) => t.tone === 'late').length;
                const onToday = (iso?: string | null) => !!iso && dayOf(Date.parse(iso)) === todayISO;
                // what's been done today: readings and chats sent, and orders she marked paid (not ones
                // paid at checkout, which never waited on her). A reading paid and sent today shows once, as sent.
                const sentToday = (b: Booking) => !(b.date && b.time) && b.status === 'done' && onToday(b.doneAt);
                const paidToday = (b: Booking) => b.paymentStatus === 'paid' && onToday(b.paidAt) && Date.parse(b.paidAt!) - (Date.parse(b.createdAt || '') || 0) > 15 * 60_000;
                const doneJobs = bookings.filter((b) => b.status !== 'cancelled' && !pendingTick[b.id] && (sentToday(b) || paidToday(b)))
                    .map((b) => {
                        const sent = sentToday(b);
                        const t = Date.parse((sent ? b.doneAt : b.paidAt)!);
                        const name = nameOf(b, 'someone');
                        return {
                            b, t, sent,
                            title: sent ? (b.serviceId === 'chat' ? `Answered ${name}’s chat` : `Sent ${name}’s reading`) : `${name.split(/\s+/)[0]} paid`,
                            when: `${sent ? 'Sent' : 'Paid'} ${clock(t)} · ${[shortLabel(b), sent ? '' : amountLabel(b)].filter(Boolean).join(' · ')}`,
                        };
                    })
                    .sort((x, y) => y.t - x.t);
                const doneToday = doneJobs.length;
                // un-done: a reading goes back to To send, an order back to Waiting for payment
                const reopen = async (b: Booking, sent: boolean) => {
                    if (sent) { if (await changeStatus(b.id, 'confirmed')) flash(`${b.name || 'It'}'s back in To send.`, 'ok'); }
                    else { await togglePaid(b); flash(`${b.name || 'It'}'s back in Waiting for payment.`, 'ok'); }
                };
                const pendingCount = jobs.filter((j) => pendingTick[j.b.id]).length;
                const doneCount = doneToday + pendingCount;
                const totalCount = doneToday + jobs.length;

                // 2. COMING UP: sessions today and tomorrow (and ones only in her calendar), just
                // the time and who. Asking to pay lives in To do, so these rows have no buttons.
                type Slot = { key: string; at: number; day: string; b?: Booking; e?: CalEvent };
                const slots: Slot[] = [
                    ...calendarSessions.filter((b) => !b.extraFor && b.date === todayISO)
                        .map((b): Slot => ({ key: b.id, at: at(b.date, b.time), day: b.date, b })),
                    ...soonEntries.filter((e) => e.time && !isHelperEntry(e) && isSessionTitle(e.title) && e.date === todayISO)
                        .map((e): Slot => ({ key: e.id, at: at(e.date, e.time!), day: e.date, e })),
                ].sort((x, y) => x.at - y.at);
                const isOver = (s: Slot) => !!s.b && (s.b.status === 'done' || s.at + (s.b.durationMin || 60) * 60_000 < now);
                const todaySlots = slots.filter((s) => s.day === todayISO);
                const sessionsLeft = todaySlots.filter((s) => s.b && !isOver(s)).length;

                // ---- the calendar: today as an hour grid, sessions placed at their time ----
                const mins = (t: number) => { const [h, m] = clock(t).split(':').map(Number); return h * 60 + m; };
                const durOf = (s: Slot) => s.b?.durationMin || 60;
                const startH = Math.min(9, ...todaySlots.map((s) => Math.floor(mins(s.at) / 60)));
                const endH = Math.max(19, ...todaySlots.map((s) => Math.ceil((mins(s.at) + durOf(s)) / 60)));
                const HOUR = todayRoom == null ? 52 : Math.min(140, Math.max(36, todayRoom / (endH - startH))); // px per hour (not rounded down, so no pixels are lost at the bottom)
                const nowMin = mins(now);
                const block = (s: Slot, placed: boolean) => {
                    const svc = s.b?.serviceId || (s.e ? serviceFromTitle(s.e.title) : '');
                    const c = colorFor(svc);
                    const over = isOver(s);
                    const end = clock(s.at + durOf(s) * 60_000);
                    const short = placed && durOf(s) < 45;
                    return (
                        <div key={s.key} onClick={() => s.b && setSelectedId(s.b.id)}
                            className={`${placed ? 'absolute left-14 right-0' : ''} overflow-hidden rounded-lg px-3 ${short ? 'py-1 flex items-baseline gap-2' : 'py-2'} ${s.b ? 'cursor-pointer hover:brightness-95' : 'border border-dashed'} ${over ? 'opacity-50' : ''}`}
                            style={{
                                ...(placed ? { top: ((mins(s.at) - startH * 60) / 60) * HOUR + 1, height: Math.max(26, (durOf(s) / 60) * HOUR - 3) } : {}),
                                ...(s.b ? { background: `color-mix(in srgb, ${c} 16%, transparent)`, boxShadow: `inset 3px 0 0 ${c}` } : { borderColor: c }),
                            }}>
                            <div className={`truncate text-[14px] font-semibold leading-snug ${s.e ? 'text-text-subtle' : 'text-text-light'} ${over ? 'line-through' : ''}`}>{s.b ? sessionTitle(s.b) : s.e!.title}</div>
                            <div className="truncate text-[12.5px] leading-snug text-text-subtle">
                                {!placed && <span className="font-semibold text-text-light tabular-nums">{clock(s.at)}–{end} · </span>}
                                {s.b ? <>{placed ? `${clock(s.at)}–${end}` : durLabel(durOf(s))}{s.b.paymentStatus !== 'paid' && <> · <span className="due-soon-text font-semibold">not paid</span></>}</>
                                    : <>only in your calendar · <button type="button" onClick={(ev) => { ev.stopPropagation(); setFromEntry(s.e!); }} className="font-semibold text-lilac hover:underline">make it a booking</button></>}
                            </div>
                        </div>
                    );
                };

                // ---- the to-do list, grouped by how urgent ----
                const groups: { id: string; label: string; hint: string; icon: React.ReactNode; chip: string; items: Job[] }[] = [
                    { id: 'send', label: 'To send', hint: lateCount ? `Readings and chats · ${lateCount} late, at the top` : 'Readings and chats, soonest first', icon: <Send size={14} />, chip: 'bg-lilac/10 text-lilac', items: jobs.filter((j) => j.rank <= 2) },
                    { id: 'pay', label: 'Waiting for payment', hint: 'Tick when the money is in', icon: <Wallet size={15} />, chip: 'bg-amber-400/15 due-soon-text', items: jobs.filter((j) => j.rank === 3) },
                ].filter((g) => g.items.length);

                return (
                    <div className="space-y-6 max-sm:space-y-0">
                        {/* the day in one sentence, instead of a row of numbers (on a phone the lists say it) */}
                        <p className="max-sm:hidden text-[14px] text-text-subtle"><span className="sm:hidden">
                            {jobs.length ? <><b className="text-text-light">{jobs.length} {jobs.length === 1 ? 'thing' : 'things'} to do</b>{lateCount > 0 && <>, <b className="due-late-text">{lateCount} late</b></>}</> : <b className="text-text-light">Nothing to do</b>}
                            , {sessionsLeft ? `${sessionsLeft} ${sessionsLeft === 1 ? 'session' : 'sessions'} today` : 'no sessions today'}
                        </span><span className="max-sm:hidden">
                            {jobs.length ? <><b className="text-text-light">{jobs.length} {jobs.length === 1 ? 'thing' : 'things'} to do</b>{lateCount > 0 && <>, <span className="due-late-text font-semibold">{lateCount} late</span></>}</> : <b className="text-text-light">Nothing to do</b>}
                            {' · '}{sessionsLeft ? `${sessionsLeft} ${sessionsLeft === 1 ? 'session' : 'sessions'} left today` : 'no more sessions today'}
                        </span></p>

                        <div className="grid gap-6 max-sm:gap-0 lg:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-start">
                            {/* LEFT: the calendar (on a phone: short rows under To do instead) */}
                            <section aria-label="Your day" className="max-sm:hidden order-2 lg:order-1 min-w-0">
                                {/* the heading sits above the panel, like To do's */}
                                <h2 className="flex items-baseline gap-2 text-[18px] font-semibold text-text-light">Today
                                    <span className="font-normal text-text-subtle">{parseISO(todayISO).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></h2>
                                <div className="mt-3 rounded-2xl bg-surface-1 p-4 sm:p-5">
                                {todaySlots.length === 0 ? (() => {
                                    // no sessions at all today: a drawing instead of an empty grid, and when the next one is
                                    const next = calendarSessions.filter((b) => !b.extraFor && b.date > todayISO)
                                        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))[0];
                                    // (as tall as the calendar would be, so the panel keeps its place on the page)
                                    return (
                                        <div ref={todayFitRef} className="flex flex-col items-center justify-center" style={{ minHeight: (endH - startH) * HOUR }}>
                                            <QuietDay
                                                note={jobs.length ? 'A good day to catch up on what’s in To do.' : 'Nothing booked and nothing waiting. Enjoy the quiet.'}
                                                next={next && <>Next session <b className="font-semibold text-text-light">{dayShort(next.date)} · {next.time}</b> · {nameOf(next, 'someone')}</>} />
                                        </div>
                                    );
                                })() : (
                                <div ref={todayFitRef} className="relative" style={{ height: (endH - startH) * HOUR }}>
                                    {Array.from({ length: endH - startH + 1 }, (_, i) => (
                                        <div key={i} className="absolute left-0 right-0 flex items-start" style={{ top: i * HOUR }}>
                                            <span className="w-12 -mt-2 text-right pr-2 text-[12.5px] tabular-nums text-text-subtle">{String(startH + i).padStart(2, '0')}:00</span>
                                            <span className="flex-1 border-t border-adm-line" />
                                        </div>
                                    ))}
                                    {nowMin >= startH * 60 && nowMin <= endH * 60 && (
                                        <div className="absolute left-12 right-0 z-10 flex items-center pointer-events-none" style={{ top: ((nowMin - startH * 60) / 60) * HOUR }}>
                                            <span className="-ml-1 w-2 h-2 rounded-full bg-red-500" /><span className="flex-1 border-t-2 border-red-500" />
                                        </div>
                                    )}
                                    {todaySlots.map((s) => block(s, true))}
                                </div>
                                )}
                                </div>
                            </section>

                            {/* RIGHT: what's waiting on her, most urgent first */}
                            <section aria-label="To do" className="order-1 lg:order-2 min-w-0">
                                <div className="max-sm:hidden flex items-baseline justify-between gap-3">
                                    <h2 className="text-[18px] font-semibold text-text-light">To do</h2>
                                    {totalCount > 0 && jobs.length > 0 && <span className="text-[12.5px] text-text-subtle tabular-nums"><b className="text-text-light">{doneCount} of {totalCount}</b> done today</span>}
                                </div>
                                {totalCount > 0 && jobs.length > 0 && (
                                    <div className="max-sm:hidden mt-2 h-1.5 rounded-full bg-adm-hover-2 overflow-hidden" aria-hidden>
                                        <div className="h-full rounded-full bg-sage transition-[width] duration-500" style={{ width: `${(doneCount / totalCount) * 100}%` }} />
                                    </div>
                                )}
                                {jobs.length === 0 && (
                                    <div className="mt-3 rounded-2xl bg-surface-1 max-sm:mx-4">
                                        <EmptyState art="done" title="All done for today"
                                            note={<>{doneToday ? `You finished ${doneToday} ${doneToday === 1 ? 'thing' : 'things'} today. ` : ''}Every reading is sent and every order is paid.</>} />
                                    </div>
                                )}
                                <div className="mt-3 max-sm:mt-0">
                                {/* on a phone: edge to edge, a band per group and one row each, the button at the right
                                    (the board 'Admin on mobile', compact); then today's sessions and what's done */}
                                <div className="sm:hidden bg-surface-1">
                                {groups.map((g) => (
                                    <div key={`${g.id}-phone`}>
                                        <div className={PHONE_BAND}>{g.label} <span className="font-medium text-text-subtle">{g.items.length}</span></div>
                                        {g.items.map((j, k) => {
                                            const done = !!pendingTick[j.b.id];
                                            return (
                                                <div key={j.key} onClick={() => setSelectedId(j.b.id)}
                                                    className={`flex items-center gap-2.5 min-h-[64px] pl-1.5 pr-4 py-[9px] cursor-pointer ${k ? 'border-t border-adm-line' : ''} ${j.rank === 0 && !done ? 'bg-red-500/[0.05]' : ''}`}>
                                                    <button type="button" onClick={(ev) => { ev.stopPropagation(); if (done) undoTick(j.b.id); else startTick(j.b, j.done); }}
                                                        aria-label={done ? `Undo: ${j.b.name || 'this booking'}` : `Mark ${j.done}: ${j.b.name || 'this booking'}`}
                                                        className="grid place-items-center w-[40px] h-[44px] shrink-0">
                                                        <span className={`grid place-items-center w-6 h-6 rounded-full border-2 ${done ? 'bg-sage border-sage text-white' : 'border-adm-line-3 text-transparent'}`}><Check size={13} strokeWidth={3} /></span>
                                                    </button>
                                                    <div className="min-w-0 flex-1">
                                                        <div className={`truncate text-[15.5px] font-semibold ${done ? 'line-through text-text-subtle' : 'text-text-light'}`}>{j.name}</div>
                                                        <div className="mt-[2px] flex items-center gap-[7px] whitespace-nowrap overflow-hidden text-[14px] text-text-subtle">{done ? <>Marked {j.done}</> : j.sub}</div>
                                                    </div>
                                                    <span onClick={(ev) => ev.stopPropagation()} className="shrink-0">
                                                        {done ? <button type="button" onClick={() => undoTick(j.b.id)} className={PHONE_BTN}>Undo</button> : j.phone}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ))}
                                {todaySlots.length > 0 && <div>
                                    <div className={PHONE_BAND}>Sessions today <span className="font-medium text-text-subtle">{todaySlots.length}</span></div>
                                    {todaySlots.map((sl, k) => (
                                        <div key={`${sl.key}-phone`} onClick={() => sl.b ? setSelectedId(sl.b.id) : setFromEntry(sl.e!)}
                                            className={`flex items-center gap-3 h-[48px] px-4 cursor-pointer ${k ? 'border-t border-adm-line' : ''} ${isOver(sl) ? 'text-text-subtle' : 'text-text-light'}`}>
                                            <span className="w-[42px] shrink-0 text-[15px] font-semibold tabular-nums">{clock(sl.at)}</span>
                                            <span className={`min-w-0 flex-1 truncate text-[15px] ${isOver(sl) ? 'line-through' : ''}`}>{sl.b ? nameOf(sl.b, 'someone') : sl.e!.title}</span>
                                            <span className="shrink-0 flex items-center gap-[7px] text-[14px] text-text-subtle">
                                                <span className="w-2 h-2 rounded-full" style={{ background: colorFor(sl.b?.serviceId || serviceFromTitle(sl.e?.title || '')) }} />
                                                {sl.b ? shortLabel(sl.b) : 'Your calendar'}
                                            </span>
                                        </div>
                                    ))}
                                </div>}
                                {doneJobs.length > 0 && <details className="group">
                                    <summary className={`${PHONE_BAND} list-none cursor-pointer [&::-webkit-details-marker]:hidden`}>Done today <span className="font-medium text-text-subtle">{doneJobs.length} <span className="inline-block transition-transform group-open:rotate-180">▾</span></span></summary>
                                    {doneJobs.map((d, k) => (
                                        <div key={`${d.b.id}-done`} onClick={() => setSelectedId(d.b.id)}
                                            className={`flex items-center gap-3 min-h-[56px] px-4 py-2 cursor-pointer ${k ? 'border-t border-adm-line' : ''}`}>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[15px] text-text-light">{d.title}</span>
                                                <span className="block truncate text-[14px] text-text-subtle">{d.when}</span>
                                            </span>
                                            <button type="button" onClick={(ev) => { ev.stopPropagation(); reopen(d.b, d.sent); }} className={PHONE_BTN}>Undo</button>
                                        </div>
                                    ))}
                                </details>}
                                </div>
                                <div className="max-sm:hidden space-y-4">
                                {groups.map((g) => (
                                    <div key={g.id} className="rounded-2xl bg-surface-1 overflow-hidden">
                                        <div className="flex items-center gap-3 px-4 pt-4 pb-2">
                                            <span className={`grid place-items-center w-8 h-8 shrink-0 rounded-full ${g.chip}`}>{g.icon}</span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-center gap-2 text-[14px] font-semibold text-text-light">{g.label}
                                                    <span className="rounded-full bg-adm-hover-2 px-2 py-px text-[12.5px] font-semibold tabular-nums text-text-subtle">{g.items.length}</span></span>
                                                <span className="block text-[12.5px] text-text-subtle">{g.hint}</span>
                                            </span>
                                        </div>
                                        <ul className="px-4 pb-1">
                                            {g.items.map((j) => {
                                                const done = !!pendingTick[j.b.id];
                                                const late = j.rank === 0;
                                                return (
                                                    <li key={j.key} onClick={() => setSelectedId(j.b.id)}
                                                        className={`group flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 py-3 border-t border-adm-line cursor-pointer ${late && !done ? 'bg-red-500/[0.04] -mx-4 px-4' : ''}`}>
                                                        <button type="button" onClick={(ev) => { ev.stopPropagation(); if (done) undoTick(j.b.id); else startTick(j.b, j.done); }}
                                                            aria-label={done ? `Undo: ${j.b.name || 'this booking'}` : `Mark ${j.done}: ${j.b.name || 'this booking'}`} title={done ? 'Undo' : `Mark ${j.done}`}
                                                            className={`grid place-items-center w-6 h-6 shrink-0 rounded-full border-2 transition-colors ${done ? 'bg-sage border-sage text-white' : 'border-adm-line-3 text-transparent hover:border-sage hover:text-sage'}`}>
                                                            <Check size={13} strokeWidth={3} />
                                                        </button>
                                                        <span className="min-w-0 flex-1">
                                                            <span className={`block text-[14px] font-semibold leading-snug group-hover:underline ${done ? 'line-through text-text-subtle' : 'text-text-light'}`}>{j.title}</span>
                                                            <span className={`block text-[12.5px] leading-snug text-text-subtle ${done ? 'opacity-60' : ''}`}>{j.when}</span>
                                                        </span>
                                                        <span onClick={(ev) => ev.stopPropagation()} className="w-full sm:w-auto pl-9 sm:pl-0 flex items-center gap-1 shrink-0">
                                                            {done
                                                                ? <span role="status" className="text-[12.5px] text-text-subtle">Marked {j.done} · <button type="button" onClick={() => undoTick(j.b.id)} className="font-semibold text-lilac hover:underline">Undo</button></span>
                                                                : j.actions}
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ))}
                                </div>
                                </div>

                                {/* done today: still there, but quiet, under what's left */}
                                {doneJobs.length > 0 && (
                                    <div className="max-sm:hidden mt-4 rounded-2xl bg-surface-1 overflow-hidden">
                                        <div className="flex items-center gap-3 px-4 pt-4 pb-2">
                                            <span className="grid place-items-center w-8 h-8 shrink-0 rounded-full bg-sage/15 text-sage"><Check size={15} strokeWidth={2.5} /></span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-center gap-2 text-[14px] font-semibold text-text-light">Done today
                                                    <span className="rounded-full bg-adm-hover-2 px-2 py-px text-[12.5px] font-semibold tabular-nums text-text-subtle">{doneJobs.length}</span></span>
                                                <span className="block text-[12.5px] text-text-subtle">Sent and paid today, newest first</span>
                                            </span>
                                        </div>
                                        <ul className="px-4 pb-1">
                                            {doneJobs.map((d) => (
                                                <li key={d.b.id} onClick={() => setSelectedId(d.b.id)}
                                                    className="group flex items-center gap-3 py-3 border-t border-adm-line cursor-pointer">
                                                    <button type="button" onClick={(ev) => { ev.stopPropagation(); reopen(d.b, d.sent); }}
                                                        aria-label={`Not done yet: ${d.b.name || 'this booking'}`} title={d.sent ? 'Not sent yet: put it back' : 'Not paid yet: put it back'}
                                                        className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-sage/20 text-sage hover:bg-adm-hover-2 hover:text-text-subtle transition-colors"><Check size={13} strokeWidth={3} /></button>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block text-[14px] leading-snug text-text-subtle line-through decoration-text-subtle/50 group-hover:underline">{d.title}</span>
                                                        <span className="block text-[12.5px] leading-snug text-text-subtle/70">{d.when}</span>
                                                    </span>
                                                    <button type="button" onClick={(ev) => { ev.stopPropagation(); reopen(d.b, d.sent); }} disabled={payBusy === d.b.id}
                                                        className="shrink-0 h-8 px-2 rounded-lg text-[12.5px] text-text-subtle hover:text-lilac hover:bg-lilac/10 transition-colors disabled:opacity-50">Undo</button>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </section>
                        </div>
                    </div>
                );
            })()}

            {/* selected booking (session or order): the details, in one popup (the "Booking detail,
                every state" board, Dec 2026): a tinted header (booking number, market, source; the
                service and the name as two labels; the contact to copy), three steps with their
                date and time, the facts, then only the boxes this booking needs */}
            {selectedBooking && (() => {
                const b = selectedBooking;
                const email = emailOf(b.contact);
                const phone = phoneOf(b.contact);
                const timed = !!(b.date && b.time);
                // a call or meetup (an old one from the tracker may have no time)
                const session = timed || b.serviceId === 'call' || b.serviceId === 'meetup';
                const endStr = timed && b.durationMin ? toHHMM(toMin(b.time) + b.durationMin) : '';
                const toCustomer = () => { if (onCustomer) onCustomer(); else { openCustomerOf(b.id); setSelectedId(null); } };
                const mine = sameCustomer(b, bookings.filter((x) => !x.extraFor));
                const real = mine.some((x) => x.status !== 'cancelled' && (x.paymentStatus === 'paid' || x.status === 'confirmed' || x.status === 'done'));
                const isEv = b.serviceId === 'event';
                const evName = (b.serviceName || '').replace(/^Event\s*(·\s*)?/i, '').trim();
                const paid = b.paymentStatus === 'paid';
                const cancelled = b.status === 'cancelled';
                const done = b.status === 'done';
                const imported = b.source === 'import';
                const startMs = timed ? Date.parse(`${b.date}T${b.time}:00+07:00`) : 0;
                const over = done || (timed && startMs + (b.durationMin || 60) * 60_000 < now);
                const first = nameOf(b, '').split(' ')[0] || 'them';
                const owed = b.owed || 0;
                const evParts = isEv ? paymentParts(b) : [];
                const evOwed = evParts.filter((x) => !x.paid).reduce((s, x) => s + x.amount, 0);
                const ny = b.serviceId === 'newyear';
                const nyr = b.newYearReading;
                const nyDraft = ny ? newYearDraftNote(b) : null;
                const openNy = () => { setSelectedId(null); openNewYearReading(b); };
                const bundleFrom = b.bundleRef ? bookings.find((x) => x.id === b.bundleRef) : undefined;
                const bundleCalls = b.bundleSize ? bookings.filter((x) => x.bundleRef === b.id && x.status !== 'cancelled')
                    .sort((x, y) => `${y.date}${y.time}`.localeCompare(`${x.date}${x.time}`)) : [];

                // dates: "16 Dec 2026, 10:10" (Jakarta), a day alone when there's no time
                const at = (iso?: string | null) => {
                    if (!iso) return '';
                    const t = Date.parse(iso);
                    if (!Number.isFinite(t)) return '';
                    return iso.length <= 10 ? parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
                        : new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
                };
                const sessionAt = timed ? `${parseISO(b.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${b.time}` : '';
                const wday = (d: string) => parseISO(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
                const whenLong = b.date ? `${wday(b.date)}${b.time ? `, ${b.time}${endStr ? ` – ${endStr}` : ''}` : ''}` : '';

                // what it is: the service as the first label, in its colour (calls and meetups
                // blue and brown, chats and readings by message green, email readings violet)
                const kindLabel = isEv ? 'Event' : b.serviceId === 'bundle' ? 'Call bundle' : b.serviceId === 'call' ? 'Call'
                    : b.serviceId === 'meetup' ? 'Meetup' : b.serviceId === 'chat' ? 'Chat' : ny ? 'New Year Reading'
                    : b.serviceId === 'payl' ? 'Pay as you like' : b.serviceId === '3card' || b.serviceId === '5card' ? 'Email reading'
                    : b.serviceId === 'other' ? 'Other' : serviceTitle(b);
                const tone = isEv ? '#8A6A1F' : b.serviceId === 'meetup' ? '#9A4A26'
                    : b.serviceId === 'call' || b.serviceId === 'bundle' ? '#2C6493'
                    : b.serviceId === '3card' || b.serviceId === '5card' ? '#6B3FA0'
                    : b.serviceId === 'other' ? '#6B6478' : '#2C7A6E';
                const sourceWord = imported ? 'Old tracker' : b.gcalLinked ? 'Google Calendar' : b.source === 'manual' ? 'Added by you' : 'Website';
                const pill = 'inline-block rounded-full border border-adm-line-2 px-2.5 py-px text-[12px] text-text-subtle';
                const glass = { background: 'color-mix(in srgb, var(--adm-surface-1) 65%, transparent)' };
                const copy = (text: string, what: string) => navigator.clipboard?.writeText(text).then(() => flash(`${what} copied.`, 'ok'), () => {});
                const contactShown = phone ? fmtPhone(phone) : email;
                const label = 'rounded-[9px] px-[11px] py-[3px] sm:rounded-xl sm:px-3.5 sm:py-0.5 text-white';
                const head = (
                    <div>
                        {/* on a phone (the board 'Admin on mobile', compact): the chips and close on one line, then the status, where it's from and Edit */}
                        <div className="sm:hidden">
                            <div className="flex items-start gap-2">
                                <div className="flex-1 min-w-0 pt-[7px] flex flex-wrap items-center gap-1.5 font-serif text-[19px] font-bold leading-tight">
                                    <span className={label} style={{ background: tone }}>{kindLabel}</span>
                                    {isEv ? <span className={label} style={{ background: tone }}>{evName || 'Event'}</span>
                                        : real ? <button type="button" onClick={toCustomer} title={`Open ${nameOf(b)} on Customers`} className={label} style={{ background: tone }}>{nameOf(b, 'No name')}</button>
                                        : <span className={label} style={{ background: tone }}>{nameOf(b, 'No name')}</span>}
                                </div>
                                <span className="-mr-2.5 shrink-0"><DialogIconButton label="Close" onClick={() => setSelectedId(null)}><X size={20} /></DialogIconButton></span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2.5 min-h-[32px]">
                                <StatusButton status={b.status} onChange={(s) => s !== b.status && changeStatus(b.id, s)} />
                                <span className="flex-1 min-w-0 truncate text-[14px] text-text-subtle">{[b.market === 'ID' ? 'Indonesia' : 'Global', b.ref].filter(Boolean).join(', ')}</span>
                                {!editBooking && <button type="button" onClick={() => setEditBooking(true)} className="shrink-0 h-[44px] -my-1.5 -mr-1 px-1 text-[15px] font-semibold text-lilac">Edit</button>}
                            </div>
                        </div>
                        <div className="max-sm:hidden flex items-center justify-between gap-3 min-h-9">
                            <span className="max-sm:hidden flex flex-wrap items-center gap-1.5 min-w-0">
                                {b.ref && <button type="button" onClick={() => copy(b.ref!, b.ref!)} title="Copy booking number"
                                    className="font-mono text-[12px] text-text-subtle hover:text-lilac mr-1">{b.ref}</button>}
                                <span className={pill} style={glass}>{b.market === 'ID' ? 'Indonesia' : 'Global'}</span>
                                <span className={pill} style={glass}>{sourceWord}</span>
                            </span>
                            <span className="flex items-center gap-1 -mr-2 shrink-0">
                                {<span className="mr-1.5 max-sm:hidden"><StatusButton status={b.status} onChange={(s) => s !== b.status && changeStatus(b.id, s)} /></span>}
                                {!editBooking && <button type="button" onClick={() => setEditBooking(true)} className="px-2 py-1 text-[13px] font-semibold text-lilac hover:underline max-sm:h-[44px] max-sm:text-[15px]">Edit</button>}
                                <DialogIconButton label="Close" onClick={() => setSelectedId(null)}><X size={18} /></DialogIconButton>
                            </span>
                        </div>
                        <div className="max-sm:hidden mt-1.5 sm:mt-2 flex flex-wrap items-center gap-1.5 sm:gap-2.5 font-serif text-[22px] sm:text-[28px] font-bold leading-tight">
                            <span className={label} style={{ background: tone }}>{kindLabel}</span>
                            {isEv ? <span className={label} style={{ background: tone }}>{evName || 'Event'}</span>
                                : real ? <button type="button" onClick={toCustomer} title={`Open ${nameOf(b)} on Customers`} className={`${label} hover:opacity-90`} style={{ background: tone }}>{nameOf(b, 'No name')}</button>
                                : <span className={label} style={{ background: tone }}>{nameOf(b, 'No name')}</span>}
                        </div>
                        {(contactShown || isEv) && (
                            <div className="max-sm:hidden mt-2.5 inline-flex max-w-full items-center gap-2 rounded-full border border-adm-line-2 py-1 pl-3 pr-1.5 text-[14px] text-text-light tabular-nums" style={glass}>
                                {isEv && <><span className="truncate">{nameOf(b, 'No client')}</span>{contactShown && <span className="text-text-subtle">·</span>}</>}
                                {contactShown && <>
                                    <span className="text-[13px] text-text-subtle">{phone ? 'WhatsApp' : 'Email'}</span>
                                    <span className="truncate">{contactShown}</span>
                                    {phone
                                        ? <a href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noopener noreferrer" aria-label="Open WhatsApp" title="Open WhatsApp"
                                            className="inline-flex items-center gap-1 rounded-full bg-[#25D366] text-[#0b2e17] px-2.5 py-0.5 text-[12.5px] font-semibold hover:bg-[#1fbe5b]"><FaWhatsapp size={13} />Chat</a>
                                        : <button type="button" onClick={() => copy(email, 'Email')} aria-label="Copy" title="Copy"
                                            className="grid place-items-center pl-1.5 pr-1 border-l border-adm-line-2 text-text-subtle hover:text-lilac"><Copy size={13} /></button>}
                                </>}
                            </div>
                        )}
                    </div>
                );

                // the three steps, each with its date and time: booked, paid, then the session (or
                // when it's due, or done). The one to act on is filled; an amount owed is amber.
                type Step = { title: string; sub: string; tone: 'done' | 'now' | 'owed' | 'later' };
                const c = orderClock(b);
                const dueMs = c.kind === 'due' ? c.due : 0;
                // a chat bundle: its questions, one by one (null for anything else)
                const qs = cancelled ? null : bundleState(b);
                const s1: Step = { title: b.serviceId === 'bundle' ? '✓ Bought' : '✓ Booked', sub: imported ? (b.serviceId === 'bundle' && b.date ? at(b.date) : 'date unknown') : at(b.createdAt), tone: 'done' };
                const s2: Step = b.bundleRef ? { title: '✓ Paid', sub: 'with bundle', tone: 'done' }
                    : isEv && b.deposit && evOwed > 0 ? { title: 'DP paid', sub: at(b.deposit.paidAt), tone: 'owed' }
                    : isEv && evOwed > 0 ? { title: 'Not paid', sub: '', tone: 'owed' }
                    : !paid ? { title: 'Not paid', sub: '', tone: 'owed' }
                    : owed > 0 ? { title: 'Partly paid', sub: at(b.paidAt), tone: 'owed' }
                    : { title: '✓ Paid', sub: imported ? (b.serviceId === 'bundle' && b.date ? at(b.date) : 'date unknown') : at(b.paidAt) || at(b.createdAt), tone: 'done' };
                const doneWord = session ? '✓ Session done' : ny || b.serviceId === '3card' || b.serviceId === '5card' ? '✓ Sent'
                    : b.serviceId === 'chat' || b.serviceId === 'payl' ? '✓ Answered' : '✓ Done';
                const s3: Step = b.serviceId === 'bundle'
                    ? { title: 'Calls', sub: bundleCalls[0] ? `last ${at(bundleCalls[0].date)}${bundleCalls[0].time ? `, ${bundleCalls[0].time}` : ''}` : 'none yet', tone: 'now' }
                    : done ? { title: doneWord, sub: imported ? (b.date ? at(b.date) : 'date unknown') : timed ? sessionAt : at(b.doneAt) || (b.date ? at(b.date) : ''), tone: 'done' }
                    : isEv ? { title: 'Event', sub: b.eventDate ? `${at(b.eventDate)}${b.time ? `, ${b.time}` : ''}` : 'no date yet', tone: s2.tone === 'done' ? 'now' : 'later' }
                    : timed ? { title: over ? '✓ Session done' : 'Session', sub: sessionAt, tone: over ? 'done' : s2.tone === 'done' ? 'now' : 'later' }
                    : qs && !qs.open ? { title: `${qs.left} left`, sub: 'no question yet', tone: 'later' }
                    : { title: ny ? ((nyr?.texts || []).filter((t) => t.trim()).length === 8 ? 'Send by' : 'Write by') : b.serviceId === '3card' || b.serviceId === '5card' ? 'To send by' : 'Answer by', sub: dueMs ? at(new Date(dueMs).toISOString()) : '', tone: paid ? 'now' : 'later' };
                const STEP_CLS: Record<Step['tone'], [string, string, string]> = {
                    done: ['bg-sage/15', 'text-sage', 'text-sage/80'],
                    owed: ['bg-amber-500/15', 'due-soon-text', 'text-text-subtle'],
                    now: ['bg-lilac', 'text-white', 'text-white/80'],
                    later: ['bg-adm-hover', 'text-text-subtle', 'text-text-subtle/80'],
                };
                // a cancelled booking keeps its steps, but nothing is waiting on it any more
                const steps = cancelled ? [s1, s2, { ...s3, tone: s3.tone === 'done' ? 'done' : 'later' } as Step] : [s1, s2, s3];
                // on a phone: three boxes side by side, the date over the time, so nothing is cut off
                const stepTwo = (x: string) => { const m = x.match(/^(.*\d{4}), (\d{2}:\d{2}.*)$/); return m ? <>{m[1]}<br />{m[2]}</> : x || ' '; };
                // (the third step on a phone: "05:50, 3 h left" or "19:00, 4 hours", so no Due or When line repeats it)
                // (short so it's never cut off: "2 d" from a day on, "3 h" under a day, "40 min" under an hour)
                const shortSpan = (ms: number) => ms >= 86_400_000 ? `${Math.floor(ms / 86_400_000)} d` : spanLabel(ms);
                const hoursWord = (min: number) => durLabel(min).replace(/^1 h$/, '1 hour').replace(/^(\d+) h$/, '$1 hours');
                const phoneSub = (st: Step, i: number) => i !== 2 || !st.sub ? st.sub
                    : isEv && !done && b.eventDate && b.time && b.durationMin ? `${st.sub}, ${hoursWord(b.durationMin)}`
                    : dueMs && !done && !cancelled && /\d{2}:\d{2}$/.test(st.sub) ? `${st.sub}, ${shortSpan(Math.abs(dueMs - now))} ${dueMs >= now ? 'left' : 'late'}`
                    : st.sub;
                const stepper = (<>
                    <div className="sm:hidden flex gap-1 px-4 pt-3.5">
                        {steps.map((st, i) => {
                            const [bg, t, sub] = STEP_CLS[st.tone];
                            return (
                                <div key={i} className={`flex-1 min-w-0 rounded-[9px] px-2.5 py-2 ${bg}`}>
                                    <div className={`text-[14px] font-bold truncate ${t}`}>{st.title}</div>
                                    <div className={`mt-0.5 text-[13px] leading-[1.4] whitespace-nowrap overflow-hidden tabular-nums ${sub}`}>{stepTwo(phoneSub(st, i))}</div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="max-sm:hidden grid grid-cols-3 px-5 sm:px-6 py-4">
                        {steps.map((st, i) => {
                            const [bg, t, sub] = STEP_CLS[st.tone];
                            const clip = i === 0 ? 'polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)'
                                : i === 1 ? 'polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%, 14px 50%)'
                                : 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 14px 50%)';
                            return (
                                <div key={i} className={`min-w-0 ${bg} ${i === 0 ? 'rounded-l-[10px] pl-3 pr-[18px]' : i === 1 ? '-ml-2 pl-6 pr-[18px]' : '-ml-2 rounded-r-[10px] pl-6 pr-3'} py-2`} style={{ clipPath: clip }}>
                                    <div className={`text-[13px] font-semibold whitespace-nowrap truncate ${t}`}>{st.title}</div>
                                    <div className={`text-[12px] whitespace-nowrap truncate tabular-nums ${sub}`}>{st.sub || ' '}</div>
                                </div>
                            );
                        })}
                    </div>
                </>);
                const cancelWhy = b.cancelReason === 'unpaid' ? 'not paid in time' : '';
                const cancelRow = (
                    <div className="px-5 sm:px-6 pt-4">
                        <div className="flex items-center justify-between gap-3 rounded-[10px] bg-red-500/10 px-3.5 py-2.5">
                            <span className="flex items-center gap-2 text-[13.5px]">
                                <span aria-hidden className="w-2 h-2 rounded-full bg-red-500" />
                                <span className="font-semibold due-late-text">Cancelled</span>
                                {cancelWhy && <span className="text-text-subtle">{cancelWhy}</span>}
                            </span>
                            {timed && !restoreOpen && <button type="button" onClick={() => setRestoreOpen(true)} className="text-[13px] font-semibold text-lilac hover:underline">Bring it back</button>}
                        </div>
                    </div>
                );

                // the facts: a label on the left, the value on the right, only what this booking has
                const canExtra = timed && !cancelled && !imported && !b.bundleRef && !!EXTRA[b.serviceId] && b.market !== 'Global' && (!b.currency || b.currency === 'IDR');
                const tag = (text: string, kind: 'paid' | 'owed' | 'time') => (
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap ${kind === 'paid' ? 'bg-sage/15 text-sage' : kind === 'owed' ? 'bg-amber-500/15 due-soon-text' : 'bg-lilac/10 text-lilac'}`}>{text}</span>
                );
                const left = dueMs ? dueMs - now : 0;
                const leftWords = (ms: number) => {
                    const h = Math.floor(ms / 3_600_000), d = Math.floor(h / 24);
                    return ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : d >= 2 ? `${d} days${h % 24 ? ` ${h % 24} hours` : ''}` : `${h} hour${h === 1 ? '' : 's'}`;
                };
                const priceTag = b.bundleRef ? null
                    : isEv ? (evOwed > 0 ? tag(`${fmtMoney(evOwed, 'IDR')} to pay`, 'owed') : tag('paid', 'paid'))
                    : owed > 0 ? tag(`${fmtMoney(owed, 'IDR')} to pay`, 'owed')
                    : paid ? tag('paid', 'paid') : tag('not paid yet', 'owed');
                const service = session || isEv || ny ? '' : b.serviceId === 'bundle' ? `${b.bundleSize} calls`
                    : b.serviceId === 'chat' || b.serviceId === 'payl' ? (packageOf(b) || (b.serviceId === 'payl' ? '1 question' : ''))
                    : b.serviceId === '3card' ? '3-Card Spread' : b.serviceId === '5card' ? '5-Card Deep' : subServiceOf(b);
                const facts: { k: string; v: React.ReactNode; aside?: React.ReactNode }[] = [];
                if (timed || (isEv && b.eventDate)) facts.push({ k: 'When', v: isEv ? `${wday(b.eventDate!)}${b.time ? `, ${b.time}${endStr ? ` – ${endStr}` : ''}` : ''}` : whenLong });
                else if (imported && b.date && b.serviceId !== 'bundle') facts.push({ k: 'When', v: whenLong });
                if (dueMs && !cancelled) facts.push({ k: 'Due', v: <>{at(new Date(dueMs).toISOString()).replace(/^/, new Date(dueMs).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Jakarta' }) + ' ')}{!done && <TimePill className="ml-2" tone={left < 0 ? 'late' : left < soonMs(b.serviceId) ? 'soon' : 'ok'}>{left >= 0 ? `${leftWords(left)} left` : `${leftWords(-left)} late`}</TimePill>}</> });
                if (b.durationMin && (session || isEv)) facts.push({ k: 'Duration', v: durLabel(b.durationMin).replace(/^1 h$/, '1 hour').replace(/^(\d+) h$/, '$1 hours'),
                    aside: canExtra && !extraOpen ? <button type="button" onClick={() => setExtraOpen(true)} className="text-[13px] font-semibold text-lilac hover:underline">Add extra time</button> : undefined });
                // a paid booking can be set back to not paid (a mistake, a payment that bounced)
                const canUnpay = paid && !b.bundleRef && !isEv && !imported;
                facts.push({ k: 'Price', v: b.bundleRef
                    ? <button type="button" onClick={() => bundleFrom && setSelectedId(bundleFrom.id)} className="text-left hover:text-lilac">From {bundleFrom ? `${nameOf(bundleFrom, 'the')}'s` : 'a'} bundle{b.bundleCall ? `, call ${b.bundleCall} of ${bundleFrom?.bundleSize || 11}` : ''}</button>
                    : editing ? <PriceEdit key={`price-${b.id}`} b={b} onCancel={() => setEditing(false)}
                        onSaved={(u) => { replaceBooking(u); setEditing(false); flash('Price saved.', 'ok'); }} />
                    : <>{isEv ? amountLabel(b) : <button type="button" onClick={() => setEditing(true)} title="Change the price" className="hover:text-lilac hover:underline decoration-dotted underline-offset-4">{amountLabel(b)}</button>}{priceTag}</>,
                    aside: !editing && (b.tip || canUnpay) ? <span className="flex items-center gap-3">
                        {b.tip ? <span className="text-[13px] text-text-subtle">Tip <span className="text-text-light tabular-nums">{fmtMoney(b.tip, amountForBooking(b)?.currency || 'IDR')}</span></span> : null}
                        {canUnpay && <button type="button" disabled={payBusy === b.id} onClick={() => { if (window.confirm(`Mark ${first}'s booking as not paid?`)) togglePaid(b); }} className="text-[13px] font-semibold text-lilac hover:underline disabled:opacity-50">Mark not paid</button>}
                    </span> : undefined });
                if (service) facts.push({ k: 'Sub-service', v: service });

                // the next step: what to do now and its buttons (none when nothing is left)
                const btn = 'h-[42px] w-full inline-flex items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors disabled:opacity-50';
                const primary = `${btn} bg-lilac text-white hover:bg-lilac/90`;
                const secondary = `${btn} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`;
                const payOwed = async () => {
                    try { await payExtraTime(b.id, localStorage.getItem('authToken') || undefined); flash('Extra time marked paid.', 'ok'); load(); }
                    catch { flash('Could not save it. Try again.', 'err'); }
                };
                const markSent = async () => { if (await changeStatus(b.id, 'done')) flash(`${b.name || 'Reading'} marked ${doneWord.replace('✓ ', '').toLowerCase()}.`, 'ok'); };
                const reply = !timed ? replyLink(b) : null;
                const canConfirm = b.market === 'ID' ? !!waNumberOf(b.contact) : !!email;
                const confirmSent = b.market === 'ID' ? !!b.waConfirmSentAt : !!b.paidEmailSentAt;
                const askPay = <AskToPay big secondary b={b} onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} />;
                const nextStep: { title: string; buttons: React.ReactNode[] } | null = cancelled || b.extraFor || b.bundleRef ? null
                    : isEv ? (evOwed > 0 ? { title: b.deposit ? `Get the final payment${b.eventDate ? ` by ${parseISO(b.eventDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}` : `Get ${first}'s payment`,
                        buttons: [<RecordPayment key={`rp-${b.id}-${evOwed}`} b={b} owed={evOwed} currency={amountForBooking(b)?.currency || 'IDR'} busy={payBusy === b.id}
                            onFull={() => togglePaid(b)} onSaved={(u, msg) => { replaceBooking(u); flash(msg, 'ok'); }} />] } : null)
                    : b.serviceId === 'bundle' ? (!paid ? { title: `Get ${first}'s payment`, buttons: [<button key="p" type="button" onClick={() => togglePaid(b)} disabled={payBusy === b.id} className={primary}>Mark paid</button>, <div key="a">{askPay}</div>] } : null)
                    : !paid ? { title: `Get ${first}'s payment`, buttons: [<button key="p" type="button" onClick={() => togglePaid(b)} disabled={payBusy === b.id} className={primary}>Mark paid</button>, <div key="a">{askPay}</div>] }
                    : owed > 0 ? { title: b.serviceId === 'meetup' ? 'Collect the extra hour' : 'Collect the extra time', buttons: [<button key="p" type="button" onClick={payOwed} className={primary}>Mark paid</button>] }
                    : qs && !done ? (qs.open
                        ? { title: `Answer question ${qs.used + 1} of ${qs.total} on WhatsApp`,
                            buttons: [<button key="d" type="button" disabled={qBusy === b.id} onClick={() => questionsAct(b, 'answered')} className={primary}><Check size={16} />Answered 1</button>,
                                ...(reply && reply.kind !== 'email' ? [<div key="r"><WaConfirmButton big secondary withOpen b={b} onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} /></div>] : [])] }
                        : { title: `Waiting for ${first}'s next question · ${qs.left} left`,
                            buttons: [<button key="a" type="button" disabled={qBusy === b.id} onClick={() => questionsAct(b, 'asked')} className={primary}><MessageSquare size={16} />New question</button>,
                                ...(reply && reply.kind !== 'email' ? [<div key="r"><WaConfirmButton big secondary withOpen b={b} onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} /></div>] : [])] })
                    : !timed && !done ? (ny
                        ? { title: `Finish the reading${nyDraft ? ` · ${nyDraft.replace(/^Draft · /, 'draft, ')}` : ''}`, buttons: [<button key="n" type="button" onClick={openNy} className={primary}><PenLine size={16} />{nyDraft ? 'Continue' : 'Write reading'}</button>] }
                        : { title: b.serviceId === '3card' || b.serviceId === '5card' ? 'Send the reading by email' : `Answer ${service && /\d/.test(service) ? service : 'the question'} on WhatsApp`.replace('1 questions', '1 question'),
                            buttons: [<button key="d" type="button" onClick={markSent} className={primary}><Check size={16} />{doneWord.replace('✓ ', 'Mark ').replace('Answered', 'answered').replace('Sent', 'sent').replace('Done', 'done')}</button>,
                                ...(reply ? [reply.kind === 'email'
                                    ? <a key="r" href={reply.href} target="_blank" rel="noopener noreferrer" className={secondary}><Mail size={16} />Open email</a>
                                    // WhatsApp: a menu to pick what to send (the chat as it is, the confirmation, ask to pay)
                                    : <div key="r"><WaConfirmButton big secondary withOpen b={b} onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} /></div>] : [])] })
                    : timed && !over && canConfirm && !confirmSent ? { title: 'Send the confirmation', buttons: [<div key="c">{b.market === 'ID'
                        ? <WaConfirmButton big withOpen b={b} onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} />
                        : <EmailConfirmButton b={b} onSent={(t) => markEmailSent(b.id, t)} />}</div>] }
                    : null;
                const boxHead = 'text-[12px] font-semibold text-text-subtle';
                // ---- on a phone (the board 'Admin on mobile') ----
                // the facts, one per line: who to reach first, the due time with its pill at the right
                const dueAt = dueMs ? at(new Date(dueMs).toISOString()) : '';
                const phoneTag = b.bundleRef ? null
                    : isEv ? (evOwed > 0 ? tag(`${fmtShort(evOwed, 'IDR')} to pay`, 'owed') : tag('paid', 'paid'))
                    : owed > 0 ? tag(`${fmtShort(owed, 'IDR')} to pay`, 'owed')
                    : paid ? tag('paid', 'paid') : tag('not paid yet', 'owed');
                // (the steps already show the session or event time and how long is left, and the Questions
                // box what was bought: those lines aren't repeated here — the board 'Admin on mobile')
                const phoneFacts: { k: string; v: React.ReactNode; aside?: React.ReactNode }[] = [
                    ...(isEv ? [{ k: 'Client', v: nameOf(b, 'No client') }, ...(contactShown ? [{ k: 'PIC', v: contactShown }] : [])]
                        : contactShown ? [{ k: phone ? 'WhatsApp' : 'Email', v: contactShown }] : []),
                    ...facts.filter((f) => !(isEv && f.k === 'Duration') && f.k !== 'Due' && !(f.k === 'When' && (isEv || timed)) && !(f.k === 'Sub-service' && qs))
                        .map((f) => f.k === 'Price' && !b.bundleRef && !editing
                            ? { ...f, v: <>{isEv ? amountShort(b) : <button type="button" onClick={() => setEditing(true)} title="Change the price">{amountShort(b)}</button>}{phoneTag}</> }
                            : f),
                ];
                // the main buttons, at the bottom near the thumb: WhatsApp, then the next step
                const PB = 'h-[40px] inline-flex items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-semibold whitespace-nowrap disabled:opacity-50';
                const P_PRI = `${PB} bg-lilac text-white`;
                const waLink = phone ? <a key="wa" href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noopener noreferrer" className={`${PB} bg-[#25D366] text-[#1F1A2B]`}><FaWhatsapp size={18} />WhatsApp</a> : null;
                const nyWrittenAll = (nyr?.texts || []).filter((t) => t.trim()).length === 8;
                const phoneNext: React.ReactNode = cancelled || b.extraFor || b.bundleRef ? null
                    : isEv ? (evOwed > 0 ? <button key="m" type="button" onClick={() => setPhonePay(true)} className={P_PRI}>Record payment</button> : null)
                    : !paid ? <button key="m" type="button" onClick={() => togglePaid(b)} disabled={payBusy === b.id} className={P_PRI}>Mark paid</button>
                    : owed > 0 ? <button key="m" type="button" onClick={payOwed} className={P_PRI}>Mark paid</button>
                    : qs && !done ? (qs.open
                        ? <button key="m" type="button" disabled={qBusy === b.id} onClick={() => questionsAct(b, 'answered')} className={P_PRI}>Answered 1</button>
                        : <button key="m" type="button" disabled={qBusy === b.id} onClick={() => questionsAct(b, 'asked')} className={P_PRI}>New question</button>)
                    : !timed && !done ? (ny ? (nyWrittenAll && !nyr?.sentAt ? null : <button key="m" type="button" onClick={openNy} className={P_PRI}>{nyDraft ? 'Continue' : 'Write reading'}</button>)
                        : <button key="m" type="button" onClick={markSent} className={P_PRI}>{doneWord.replace('✓ ', 'Mark ').replace('Answered', 'answered').replace('Sent', 'sent').replace('Done', 'done')}</button>)
                    : null;
                // not paid yet: the WhatsApp button asks them to pay
                const phoneWa = !paid && !isEv && !b.bundleRef && !cancelled ? <AskToPay key="wa" b={b} label="Ask to pay" onSent={(f, t) => markWa(b.id, f, t)} onNote={flash} /> : waLink;
                const phoneFooter = editBooking ? null : (phoneNext || phoneWa) ? <>{phoneWa}{phoneNext}</> : null;
                // a New Year reading with all 8 written, not sent yet: its pages are the next step
                const nyReady = ny && !cancelled && !done && !nyr?.sentAt && !!nextStep?.title.startsWith('Finish the reading')
                    && (nyr?.texts || []).filter((t) => t.trim()).length === 8;
                return (
                    <Dialog onClose={() => setSelectedId(null)} label={`${kindLabel} ${isEv ? evName : b.name || ''}`}
                        size="wide" phoneFit title={kindLabel} accent={tone} head={head} phoneFooter={phoneFooter}>
                        {editBooking ? (
                            <BookingEdit key={`edit-${b.id}`} b={b} clients={clientOpts} onCancel={() => setEditBooking(false)}
                                onSaved={(u) => { replaceBooking(u); setEditBooking(false); flash('Saved.', 'ok'); load(); }} />
                        ) : (<>
                            <div>{cancelled && cancelRow}{stepper}</div>
                            <div className="px-5 sm:px-6 py-4 space-y-4 max-sm:px-4 max-sm:py-3 max-sm:space-y-3">
                                {(phoneFacts.length > 0 || facts.length > 0) && <div className="max-sm:-mt-1">
                                {phoneFacts.length > 0 && (
                                    <div className="sm:hidden">
                                        {phoneFacts.map((f) => (
                                            <div key={f.k} className="flex items-center gap-2 min-h-[40px] text-[15px] text-text-light tabular-nums">
                                                <span className="w-[86px] shrink-0 text-[14px] text-text-subtle">{f.k}</span>
                                                <span className="min-w-0 flex items-center gap-2 [&>*]:min-w-0">{f.v}</span>
                                                {f.aside && <span className="ml-auto shrink-0 text-[14px]">{f.aside}</span>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {facts.length > 0 && (
                                    <div className="max-sm:hidden grid grid-cols-[84px_1fr] gap-x-3 gap-y-2 items-baseline">
                                        {facts.map((f) => (
                                            <React.Fragment key={f.k}>
                                                <span className="text-[13px] text-text-subtle">{f.k}</span>
                                                <span className="flex items-baseline justify-between gap-3 text-[14px] text-text-light tabular-nums min-w-0">
                                                    <span className="min-w-0">{f.v}</span>{f.aside}
                                                </span>
                                            </React.Fragment>
                                        ))}
                                    </div>
                                )}
                                </div>}
                                {nyReady ? (
                                    // written, not sent yet: the reading's card with Check and send (the board "Booking detail, PDF ready")
                                    <NewYearPdfCard booking={b} sent={false} onOpen={() => { setSelectedId(null); openNewYearReading(b, { maker: true }); }} />
                                ) : nextStep && (
                                    // (on a phone its button is at the bottom instead; an event's payment form shows here once tapped)
                                    <div className={`rounded-[14px] border border-adm-line-2 px-4 py-3.5 ${phoneNext ? 'max-sm:hidden' : ''}`}>
                                        <div className={`${boxHead} mb-2`}>Next step</div>
                                        <div className="text-[16px] font-semibold text-text-light">{nextStep.title}</div>
                                        <div className={`mt-3.5 grid gap-2 ${nextStep.buttons.length > 1 ? 'sm:grid-cols-2' : ''}`}>{nextStep.buttons}</div>
                                    </div>
                                )}
                                {phonePay && isEv && evOwed > 0 && (
                                    <div className="sm:hidden rounded-[14px] border border-adm-line-2 px-4 py-3.5">
                                        <RecordPayment key={`rp-phone-${b.id}-${evOwed}`} startOpen b={b} owed={evOwed} currency={amountForBooking(b)?.currency || 'IDR'} busy={payBusy === b.id}
                                            onFull={() => togglePaid(b)} onSaved={(u, msg) => { replaceBooking(u); setPhonePay(false); flash(msg, 'ok'); }} />
                                    </div>
                                )}
                                {ny && !cancelled && (done || nyr?.sentAt) && nyr?.texts?.filter((t) => t.trim()).length === 8 ? (
                                    <NewYearPdfCard booking={b} sent onOpen={openNy} />
                                ) : ny && !cancelled && (done || nyr?.sentAt) && (
                                    <div className="rounded-[14px] border border-adm-line-2 px-4 py-3.5 flex items-center justify-between gap-3">
                                        <span><span className={`${boxHead} block`}>Reading</span>
                                            <span className="text-[13.5px] text-text-subtle">{nyr?.texts?.filter((t) => t.trim()).length === 8 ? 'PDF ready (8 of 8 parts)' : nyDraft || 'Not written here'}</span></span>
                                        <button type="button" onClick={openNy} className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover"><PenLine size={15} />Open reading</button>
                                    </div>
                                )}
                                {qs && (
                                    <div className="sm:hidden">
                                        <div className="flex items-center justify-between gap-3 min-h-[28px] text-[15px] font-bold text-text-light">Questions<span className="text-[14px] font-normal text-text-subtle">{qs.left} left</span></div>
                                        {/* the questions side by side, each with its time (the board) */}
                                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                                            {Array.from({ length: qs.total }, (_, i) => {
                                                const d = qs.done[i];
                                                const waiting = !d && qs.open && i === qs.used;
                                                return (
                                                    <div key={i} className="grow basis-[calc(33.333%-4px)] min-w-0 rounded-[9px] border border-adm-line-2 px-2.5 py-[7px]">
                                                        <div className="text-[14px] font-semibold text-text-light truncate">Question {i + 1}</div>
                                                        <div className="text-[12.5px] text-text-subtle tabular-nums truncate">
                                                            {d ? `answered ${new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}` : waiting ? (dueMs ? `due ${new Date(dueMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}` : 'asked') : 'not asked yet'}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                                {qs && (
                                    <div className="max-sm:hidden rounded-[14px] border border-adm-line-2 px-4 py-3.5">
                                        <div className={`${boxHead} mb-2 max-sm:mb-1 max-sm:text-[14px] flex justify-between gap-3`}>Questions<span className="sm:hidden">{qs.left} left</span></div>
                                        <div className="max-sm:hidden flex items-center justify-between gap-3">
                                            {/* the same dots as on Orders */}
                                            <QuestionDots used={qs.used} total={qs.total} />
                                            {qs.used > 0 && <button type="button" disabled={qBusy === b.id} onClick={() => { if (window.confirm('Take back the last answer? It counts as not answered again.')) questionsAct(b, 'undo'); }}
                                                className="text-[13px] font-semibold text-lilac hover:underline disabled:opacity-50">Undo last</button>}
                                        </div>
                                        <ul className="mt-2 divide-y divide-adm-line">
                                            {Array.from({ length: qs.total }, (_, i) => {
                                                const d = qs.done[i];
                                                const waiting = !d && qs.open && i === qs.used;
                                                const t = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '';
                                                return (
                                                    <li key={i} className="flex items-center justify-between gap-3 py-2 text-[13.5px] max-sm:min-h-[40px] max-sm:py-0">
                                                        <span className={`max-sm:text-[15px] ${d || waiting ? 'text-text-light' : 'text-text-subtle max-sm:text-text-light'}`}>Question {i + 1}</span>
                                                        {/* (on a phone just its time: "due 05:50", "answered 24 Dec") */}
                                                        <span className="sm:hidden tabular-nums text-[14px] text-text-subtle text-right">
                                                            {d ? `answered ${new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}` : waiting ? (dueMs ? `due ${new Date(dueMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}` : 'asked') : 'not asked yet'}
                                                        </span>
                                                        <span className="max-sm:hidden tabular-nums text-text-subtle text-right">
                                                            {d ? `answered ${t(d.at)}` : waiting ? `asked ${t(qs.askedAt)}${dueMs ? ` · due ${new Date(dueMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}` : ''}` : 'not asked yet'}
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}
                                {b.serviceId === 'bundle' && (
                                    <div className="rounded-[14px] border border-adm-line-2 px-4 py-3.5">
                                        <div className={`${boxHead} mb-2`}>Calls</div>
                                        <div className="flex gap-1 mb-2" aria-hidden>{Array.from({ length: b.bundleSize || 11 }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < bundleCalls.length ? 'bg-lilac' : 'bg-adm-hover-2'}`} />)}</div>
                                        <div className="text-[13.5px] font-semibold text-text-light">{bundleCalls.length} of {b.bundleSize} calls used · {Math.max(0, (b.bundleSize || 0) - bundleCalls.length)} left</div>
                                        <ul className="mt-2 divide-y divide-adm-line">
                                            {bundleCalls.map((x) => (
                                                <li key={x.id}><button type="button" onClick={() => setSelectedId(x.id)} className="w-full flex items-center justify-between gap-3 py-2 text-[13.5px] hover:text-lilac">
                                                    <span>Call {x.bundleCall || ''}</span><span className="tabular-nums text-text-subtle">{at(x.date)}{x.time ? `, ${x.time}` : ''} ›</span></button></li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>

                            {/* an event's quotation, invoice and receipts */}
                            {isEv && <BookingPapers b={b} onLeave={() => { setSelectedId(null); onCustomer?.(); }} />}

                            {canExtra && (
                                <ExtraTime key={`extra-${b.id}`} b={b} extras={bookings.filter((x) => x.extraFor && x.extraFor === (b.ref || b.id))}
                                    open={extraOpen} setOpen={setExtraOpen}
                                    onDone={(msg) => { flash(msg, 'ok'); load(); }} onToggle={togglePaid} payBusy={payBusy} />
                            )}

                            {cancelled && timed && restoreOpen && (
                                <Section>
                                    <RestoreAt key={`restore-${b.id}`} b={b} bookings={bookings}
                                        onDone={(msg) => { setSelectedId(null); flash(msg, 'ok'); load(); }} />
                                </Section>
                            )}

                            <PrivateNote key={`note-${b.id}`} b={b} open={noteOpen} setOpen={setNoteOpen} onSaved={(u) => { replaceBooking(u); flash('Note saved.', 'ok'); }} />

                            <BookingHistory key={`history-${b.id}`} b={b}
                                phoneAction={!b.adminNote && !noteOpen ? <button type="button" onClick={() => setNoteOpen(true)} className="h-[40px] -my-2 text-[14px] font-semibold text-lilac">+ Note</button> : undefined} />

                            {/* a note to add (the status menu is in the header) */}
                            {!b.adminNote && !noteOpen && <div className="max-sm:hidden flex items-center px-5 sm:px-6 py-3">
                                <button type="button" onClick={() => setNoteOpen(true)} className="inline-flex items-center gap-1 text-[13px] text-text-subtle hover:text-lilac transition-colors"><Plus size={14} />Note</button>
                            </div>}
                        </>)}
                    </Dialog>
                );
            })()}

            {/* ---------------- ORDERS (no fixed time): one table ---------------- */}
            {!initialLoading && tab === 'orders' && (() => {
                // One table, as on Sales. Tabs for To do / Done / Cancelled. To do is grouped by how
                // close each order is (Late, Due today, Later), then Not paid yet and a chat
                // bundle's Questions left. Each row has one button, the next step; the rest is in ⋯.
                const LANE_MAX = 25;
                const todayJkt = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
                const lists = {
                    active: activeOrders,
                    done: doneOrders,
                    cancelled: cancelledBookings.filter((b) => !(b.date && b.time) && !b.extraFor && !isSessionService(b)),
                };
                const GROUPS = ['Late', 'Due today', 'Later', 'Not paid yet', 'Questions left'] as const;
                type Group = (typeof GROUPS)[number];
                const groupOf = (b: Booking): Group => {
                    const c = orderClock(b);
                    if (c.kind === 'unpaid') return 'Not paid yet';
                    if (c.kind === 'left') return 'Questions left';
                    if (c.kind !== 'due') return 'Later';
                    if (c.due <= now) return 'Late';
                    return new Date(c.due).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) === todayJkt ? 'Due today' : 'Later';
                };
                const dueAt = (b: Booking) => { const c = orderClock(b); return c.kind === 'due' ? c.due : Number.MAX_SAFE_INTEGER; };
                const dayAt = (b: Booking) => (orderView === 'done' ? b.doneAt || b.createdAt : b.createdAt) || '';
                const tabList = lists[orderView];
                const svcNames = [...new Set(tabList.map((b) => serviceGroup(b)))].sort();
                const needle = orderQ.trim().toLowerCase();
                const rows = tabList
                    .filter((b) => orderSvc === 'all' || serviceGroup(b) === orderSvc)
                    .filter((b) => !needle || [nameOf(b), b.ref, b.contact].some((x) => (x || '').toLowerCase().includes(needle)))
                    .sort((a, b) => {
                        const d = orderSort.dir;
                        if (orderSort.key === 'customer') return compare(nameOf(a), nameOf(b), d);
                        if (orderSort.key === 'service') return compare(`${serviceGroup(a)} ${subServiceOf(a)}`, `${serviceGroup(b)} ${subServiceOf(b)}`, d);
                        if (orderSort.key === 'ref') return compare(a.ref, b.ref, d);
                        if (orderView !== 'active') return compare(dayAt(a), dayAt(b), d);
                        const g = GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b));
                        return (d === 'asc' ? 1 : -1) * (g || dueAt(a) - dueAt(b) || (a.createdAt || '').localeCompare(b.createdAt || ''));
                    });
                const grouped = orderView === 'active' && orderSort.key === 'due' && orderSort.dir === 'asc';
                const all = laneAll[orderView] || orderView === 'active';
                const shown = all ? rows : rows.slice(0, LANE_MAX);
                const tickDone = async (b: Booking) => {
                    setTicking((x) => new Set(x).add(b.id));
                    if (await changeStatus(b.id, 'done')) flash(`${b.name || 'Order'} marked done. It's under Done.`, 'ok');
                    setTicking((x) => { const n = new Set(x); n.delete(b.id); return n; });
                };
                const emailConfirm = async (b: Booking) => {
                    const to = emailOf(b.contact);
                    if (!to || !window.confirm(`Email the booking confirmation to ${to}?`)) return;
                    try {
                        const token = localStorage.getItem('authToken');
                        const r = await fetch(`/api/admin/bookings/${encodeURIComponent(b.id)}/email-confirm`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} });
                        const data = await r.json().catch(() => ({}));
                        if (r.ok && data.paidEmailSentAt) { markEmailSent(b.id, data.paidEmailSentAt); flash('Confirmation emailed.', 'ok'); }
                        else flash('Could not send the email. Try again.', 'err');
                    } catch { flash('Could not send the email. Try again.', 'err'); }
                };
                const sentDay = (iso?: string | null) => iso ? `Sent ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}` : undefined;
                const COLS = 'sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(9rem,0.8fr)_minmax(0,0.9fr)_10.5rem_5.5rem_11.5rem]';
                // a group's title: a slim tinted band across the table (like Linear's grouped lists),
                // the count in a small pill beside it
                const groupHead = (text: string, count: number, note?: string) => (<React.Fragment key={`head-${text}`}>
                    {/* on a phone: a grey band, the count beside the word */}
                    <div className={`sm:hidden ${PHONE_BAND}`}>{text} <span className="font-medium text-text-subtle">{count}</span></div>
                    <div className="max-sm:hidden flex items-center justify-between gap-3 px-4 sm:px-5 h-9 bg-adm-hover border-b border-adm-line">
                        <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-text-light">{text}<span className="inline-flex items-center justify-center min-w-[22px] h-[20px] px-1.5 rounded-full bg-surface-1 border border-adm-line text-[12px] font-semibold text-text-subtle tabular-nums">{count}</span></span>
                        {note && <span className="text-[12.5px] text-text-subtle">{note}</span>}
                    </div>
                </React.Fragment>);
                const row = (b: Booking) => {
                    const todo = orderView === 'active';
                    const t = todo ? orderTodo(b, now) : null;
                    const unpaid = b.paymentStatus !== 'paid';
                    const q = bundleState(b);
                    const qLeft = !!q && !q.open && todo;
                    const ny = b.serviceId === 'newyear' && todo && !unpaid;
                    const draft = ny ? newYearDraftNote(b) : null;
                    const reply = todo && !unpaid && !ny ? replyLink(b) : null;
                    const busy = ticking.has(b.id) || qBusy === b.id;
                    const sub = subServiceOf(b);
                    // the Progress column: a chat bundle's questions, or how far a New Year Reading is written
                    const nyr = b.serviceId === 'newyear' ? b.newYearReading : null;
                    const nyWritten = (nyr?.texts || []).filter((x) => x.trim()).length;
                    const nyPoints = (nyr?.points || []).filter((x) => x.trim()).length;
                    // a booking not paid yet: when they were last asked to pay sits in Progress
                    const askedPay = todo && unpaid && b.waPayAskSentAt ? <span className="text-[13.5px] text-text-subtle whitespace-nowrap">Asked {fmtDate(b.waPayAskSentAt)}</span> : null;
                    const meter = askedPay ? askedPay : q ? <QuestionDots used={q.used} total={q.total} />
                        : nyr && (nyWritten || nyPoints) ? <QuestionDots used={nyWritten || nyPoints} total={8}
                            label={nyWritten ? `${nyWritten}/8 written` : `${nyPoints}/8 points`} title={draft || undefined} />
                        : null;
                    // the left cell: how close it's due (To do), else the day it was done / ordered
                    const when = !todo ? <span className="text-text-subtle">{fmtDate(dayAt(b))}</span>
                        : qLeft ? null
                        : unpaid ? <TimePill tone="soon">Not paid</TimePill>
                        : t && / (left|late)$/.test(t.pill) ? <TimePill tone={t.tone === 'calm' ? 'ok' : t.tone}>{t.pill}</TimePill>
                        : <span className="text-text-subtle">{t?.pill}</span>;
                    // the one button: the next step
                    const main: React.ReactNode = !todo ? null
                        : unpaid ? <AskToPay b={b} onSent={(f, at) => markWa(b.id, f, at)} onNote={flash} />
                        : ny ? <button type="button" onClick={() => openNewYearReading(b)} className={SOFT_BTN}><PenLine size={14} />{draft ? 'Continue' : 'Write reading'}</button>
                        : q ? (q.open
                            ? <button type="button" disabled={busy} onClick={() => questionsAct(b, 'answered')} className={SOFT_BTN} title={q.left === 1 ? 'The last question: marks the chat done' : 'Count one question as used'}><Check size={14} />Answered 1</button>
                            : <button type="button" disabled={busy} onClick={() => questionsAct(b, 'asked')} className={SOFT_BTN} title="They asked their next question: starts the 6-hour clock"><MessageSquare size={14} />New question</button>)
                        : reply ? <a href={reply.href} target="_blank" rel="noopener noreferrer" className={SOFT_BTN}>{reply.kind === 'email' ? <Mail size={14} /> : <FaWhatsapp size={14} />}{reply.kind === 'email' ? 'Send by email' : 'Reply'}</a>
                        : <button type="button" disabled={busy} onClick={() => tickDone(b)} className={SOFT_BTN}><Check size={14} />Mark done</button>;
                    // the rest, in ⋯
                    const wa = waNumberOf(b.contact);
                    const items: RowMenuItem[] = [];
                    if (todo) {
                        if (!unpaid && !ny && !q && reply) items.push({ label: 'Mark done', icon: <Check size={14} />, onSelect: () => tickDone(b), disabled: busy });
                        if (q && reply && reply.kind !== 'email') items.push({ label: 'Open WhatsApp chat', icon: <FaWhatsapp size={14} />, href: reply.href });
                        if (q && q.used > 0) items.push({ label: 'Undo last answer', icon: <RefreshCcw size={14} />, onSelect: () => { if (window.confirm('Take back the last answer? It counts as not answered again.')) questionsAct(b, 'undo'); } });
                        if (unpaid) items.push({ label: 'Mark paid', icon: <Wallet size={14} />, onSelect: () => togglePaid(b), disabled: payBusy === b.id });
                        if (unpaid && wa) items.push({ label: 'Open WhatsApp chat', icon: <FaWhatsapp size={14} />, href: `https://api.whatsapp.com/send?phone=${wa}` });
                        if (!unpaid && b.market === 'ID' && wa) items.push({ label: 'Send confirmation', icon: <Send size={14} />, hint: sentDay(b.waConfirmSentAt),
                            onSelect: () => { sendWaConfirmation(b).then((r) => { if (r) markWa(b.id, r.field, r.at); }); } });
                        if (!unpaid && b.market !== 'ID' && emailOf(b.contact)) items.push({ label: 'Email confirmation', icon: <Mail size={14} />, hint: sentDay(b.paidEmailSentAt), onSelect: () => emailConfirm(b) });
                    }
                    items.push({ label: 'Open booking', icon: <ArrowRight size={14} />, onSelect: () => setSelectedId(b.id), divider: items.length > 0 });
                    // on a phone: the name and how close it's due, the service under it, the one button at the right
                    const phoneMain: React.ReactNode = !todo ? null
                        : unpaid ? <AskToPay b={b} label="Ask" onSent={(f, at) => markWa(b.id, f, at)} onNote={flash} />
                        : ny ? <button type="button" onClick={() => openNewYearReading(b)} className={PHONE_BTN}>{draft ? 'Continue' : 'Write'}</button>
                        : q ? (q.open
                            ? <button type="button" disabled={busy} onClick={() => questionsAct(b, 'answered')} className={PHONE_BTN}>Answered 1</button>
                            : <button type="button" disabled={busy} onClick={() => questionsAct(b, 'asked')} className={PHONE_BTN}>New question</button>)
                        : reply ? <a href={reply.href} target="_blank" rel="noopener noreferrer" className={PHONE_BTN}>{reply.kind === 'email' ? 'Email' : 'Reply'}</a>
                        : <button type="button" disabled={busy} onClick={() => tickDone(b)} className={PHONE_BTN}>Mark done</button>;
                    const phoneSvc = [q ? serviceGroup(b) : sub || serviceGroup(b),
                        q && todo ? `${q.left} ${q.left === 1 ? 'question' : 'questions'} left` : nyWritten && nyWritten < 8 && todo ? `${nyWritten} of 8` : ''].filter(Boolean).join(', ');
                    return (
                        <React.Fragment key={b.id}>
                        <div role="button" tabIndex={0} onClick={() => setSelectedId(b.id)}
                            className={`sm:hidden ${PHONE_ROW} border-b border-adm-line last:border-0 cursor-pointer ${busy ? 'opacity-60' : ''} ${orderView === 'cancelled' ? 'opacity-75' : ''}`}>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-[15.5px] font-semibold text-text-light whitespace-nowrap"><span className="truncate">{nameOf(b)}</span>{when && <span className="shrink-0 text-[13px] font-semibold">{when}</span>}</div>
                                <div className="mt-[2px] flex items-center gap-[7px] text-[14px] text-text-subtle whitespace-nowrap">
                                    <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} />
                                    <span className="truncate">{phoneSvc}</span>
                                </div>
                            </div>
                            {phoneMain && <span className="shrink-0" onClick={(e) => e.stopPropagation()}>{phoneMain}</span>}
                        </div>
                        <div role="button" tabIndex={0} onClick={() => setSelectedId(b.id)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setSelectedId(b.id); }}
                            className={`max-sm:hidden grid grid-cols-[minmax(0,1fr)_auto] ${COLS} gap-x-5 gap-y-1.5 items-center px-4 sm:px-5 py-3 sm:py-2.5 sm:min-h-[52px] border-b border-adm-line last:border-0 cursor-pointer transition-colors hover:bg-adm-hover ${busy ? 'opacity-60' : ''} ${orderView === 'cancelled' ? 'opacity-75' : ''}`}>
                            <span className="hidden sm:block text-[14px] tabular-nums whitespace-nowrap">{when}</span>
                            <span className="min-w-0 truncate text-[14px] text-text-light">{nameOf(b)}</span>
                            {/* (on a phone the time sits beside the name) */}
                            <span className="sm:hidden text-[13px] tabular-nums whitespace-nowrap text-right">{when}</span>
                            <span className="col-span-2 sm:col-span-1 min-w-0 flex items-center gap-2 text-[14px] text-text-light">
                                <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: colorFor(b.serviceId) }} />
                                <span className="truncate">{serviceGroup(b)}<span className="sm:hidden text-text-subtle">{sub ? ` · ${sub}` : ''}{b.ref ? ` · ${b.ref}` : ''}</span></span>
                                {meter && <span className="sm:hidden">{meter}</span>}
                            </span>
                            <span className="hidden sm:block min-w-0 truncate text-[14px] text-text-subtle">{sub}</span>
                            <span className="hidden sm:block">{meter}</span>
                            <span className="hidden sm:block text-[13px] text-text-subtle/80 tabular-nums truncate">{b.ref}</span>
                            <span className="col-span-2 sm:col-span-1 flex items-center sm:justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                                {main && <span className="w-full sm:w-[8rem] [&_svg]:hidden [&>*]:w-full [&_button]:w-full [&_a]:w-full [&_button]:justify-center [&_a]:justify-center">{main}</span>}
                                {(todo || items.length > 1) && <RowMenu items={items} label={`More for ${nameOf(b)}`} />}
                            </span>
                        </div>
                        </React.Fragment>
                    );
                };
                const empty = orderView === 'active' ? 'Nothing waiting. All orders are answered.' : orderView === 'done' ? 'No finished orders yet.' : 'Nothing cancelled.';
                const tabOpts = ([['active', 'To do'], ['done', 'Done'], ['cancelled', 'Cancelled']] as const).map(([id, label]) => ({ id, label, count: lists[id].length, tone: id === 'active' ? 'due' as const : undefined }));
                const pickTab = (v: 'active' | 'done' | 'cancelled') => { setOrderView(v); setOrderSortTo({ key: 'due', dir: v === 'active' ? 'asc' : 'desc' }); };
                return (<>
                    {/* on a phone: one row, the tabs with Search and Filter as icons (the board 'Admin on mobile', compact) */}
                    <PhoneToolbar search={{ value: orderQ, onChange: setOrderQ, placeholder: 'Search name or ID' }}
                        filter={<PhoneFilter icon count={rows.length} noun={['order', 'orders']} active={orderSvc !== 'all'} onClear={() => setOrderSvc('all')}>
                            <PhoneFilterGroup label="Service">
                                <PhoneSelect value={orderSvc} onChange={setOrderSvc} options={[['all', 'All services'], ...svcNames.map((n): [string, string] => [n, n])]} />
                            </PhoneFilterGroup>
                        </PhoneFilter>}>
                        <PhoneTabs bare label="Which orders" value={orderView} onChange={pickTab} options={tabOpts} />
                    </PhoneToolbar>
                    <FilterBar className="max-sm:hidden" tabs={<ViewTabs label="Which orders" value={orderView} onChange={(v) => { setOrderView(v); setOrderSortTo({ key: 'due', dir: v === 'active' ? 'asc' : 'desc' }); }}
                        options={([['active', 'To do'], ['done', 'Done'], ['cancelled', 'Cancelled']] as const).map(([id, label]) => ({ id, label, count: lists[id].length, tone: id === 'active' ? 'due' as const : undefined }))} />}>
                        <div className="w-full sm:w-60"><SearchInput value={orderQ} onChange={(e) => setOrderQ(e.target.value)} placeholder="Search name or ID" /></div>
                        <FilterMenu active={orderSvc !== 'all'} align="end" label={orderSvc === 'all' ? 'All services' : orderSvc}>
                            <MenuOption on={orderSvc === 'all'} onPick={() => setOrderSvc('all')}>All services</MenuOption>
                            {svcNames.map((n) => <MenuOption key={n} on={orderSvc === n} onPick={() => setOrderSvc(n)}>{n}</MenuOption>)}
                        </FilterMenu>
                    </FilterBar>
                    {/* the table ends after its last row (only an empty list fills the page, to centre its note) */}
                    <div className={`rounded-2xl max-sm:rounded-none bg-surface-1 overflow-hidden ${rows.length === 0 ? 'lg:flex-1 lg:flex lg:flex-col' : ''}`}>
                        <div className={`hidden sm:grid ${COLS} gap-x-5 px-5 py-3 text-[12.5px] text-text-subtle border-b border-adm-line`}>
                            <SortHead label={orderView === 'active' ? 'Due' : orderView === 'done' ? 'Done' : 'Ordered'} k="due" sort={orderSort} onSort={onOrderSort} first={orderView === 'active' ? 'asc' : 'desc'} />
                            <SortHead label="Customer" k="customer" sort={orderSort} onSort={onOrderSort} />
                            <SortHead label="Service" k="service" sort={orderSort} onSort={onOrderSort} />
                            <span className="font-semibold">Sub-service</span>
                            <span className="font-semibold">Progress</span>
                            <SortHead label="ID" k="ref" sort={orderSort} onSort={onOrderSort} />
                            <span className="text-right font-semibold">{orderView === 'active' ? 'Next' : ''}</span>
                        </div>
                        {rows.length === 0 && <div className="py-6 lg:flex-1 lg:grid lg:place-items-center"><EmptyState size="sm" art={needle ? 'search' : orderView === 'active' ? 'done' : 'box'} title={needle ? `No orders match “${orderQ.trim()}”` : empty} /></div>}
                        {grouped ? GROUPS.map((g) => {
                            const list = shown.filter((b) => groupOf(b) === g);
                            return list.length ? <React.Fragment key={g}>{groupHead(g, list.length, g === 'Questions left' ? 'waiting for them to ask' : undefined)}{list.map(row)}</React.Fragment> : null;
                        }) : shown.map(row)}
                        {orderView !== 'active' && (rows.length > LANE_MAX || !full) && (
                            <div className="flex justify-center gap-6 py-3 border-t border-adm-line">
                                {rows.length > LANE_MAX && <button type="button" onClick={() => setLaneAll((x) => ({ ...x, [orderView]: !x[orderView] }))} className="text-[14px] font-medium text-lilac hover:underline">{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
                                {!full && <button type="button" onClick={() => { setLaneAll((x) => ({ ...x, [orderView]: true })); setFull(true); }} disabled={loading} className="text-[14px] font-medium text-text-subtle hover:text-lilac hover:underline disabled:opacity-50">{loading ? 'Loading…' : 'Load older'}</button>}
                            </div>
                        )}
                    </div>
                </>);
            })()}
        </div>
    );
};

export default BookingsView;
