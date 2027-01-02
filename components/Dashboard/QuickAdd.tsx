import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { createManualBooking, getCalendarEvents, type Booking, type CalEvent } from '../../services/booking';
import { usePrices } from '../../services/prices';
import { offersOf, offerName } from '../../shared/prices.js';
import type { Offer } from '../../shared/prices.js';
import DateField from './ui/DateField';
import { colorFor } from './lib/serviceColor';
import { fmtShort } from './lib/format';
import { CHIP, CustomerFields, EV_PAY, F8, endOf, fmtAmt, onlyDigits, rupiah, spanMin, toHHMM, toMin, useClients, useCustomerPick, type EvPay, type WhoSoFar } from './AddBookingParts';

// Adding a booking from the calendar itself (the board 'Add a booking by dragging on the
// calendar'): press on an empty time, drag to its end, let go, and a small popup beside it
// asks who it's for. Only what has a time: a call, a meetup, an event. Nothing is saved
// until Add booking.

/** the time being picked on a calendar: `open` once let go (the popup shows), `n` counts the drags */
export type SlotDraft = { iso: string; start: number; dur: number; svc: Svc | null; open: boolean; n: number };
type Svc = 'call' | 'meetup' | 'event';
/** everything picked in the small popup, for the full Add booking */
export type BookingDraft = {
    serviceId: Svc; currency: 'IDR' | 'USD'; durationMin: number; date: string; time: string; who: WhoSoFar;
    payment: 'paid' | 'unpaid'; eventName: string; price: string; evPay: EvPay; evDp: string;
};

/** that session has ended already (times are Jakarta's) */
export const isOver = (date: string, time: string, dur: number) => Date.parse(`${date}T${time}:00+07:00`) + dur * 60_000 < Date.now();

const PX = 48 / 60;      // the calendars' hour is 48px tall
const HALF = 30;
const DAY = 24 * 60;
const clock = (min: number) => toHHMM(((min % DAY) + DAY) % DAY);
const down = (m: number) => Math.floor(m / HALF) * HALF, up = (m: number) => Math.ceil(m / HALF) * HALF;
const down15 = (m: number) => Math.floor(m / 15) * 15, up15 = (m: number) => Math.ceil(m / 15) * 15;

// ---- choosing the time -----------------------------------------------------------------
/** the pointer on a day's column ([data-slots], inside the box that scrolls, [data-hours]):
 *  a mouse drags at once; a finger holds first (a quick swipe still scrolls, a tap is 30 min) */
export function useSlotDrag(slot: SlotDraft | null, setSlot: React.Dispatch<React.SetStateAction<SlotDraft | null>>) {
    const now = useRef(slot);
    now.current = slot;
    const end = useRef<(() => void) | null>(null);
    useEffect(() => () => end.current?.(), []);

    const follow = (e: React.PointerEvent, col: HTMLElement, iso: string, resizing: SlotDraft | null) => {
        end.current?.();
        const before = now.current;
        const box = col.closest<HTMLElement>('[data-hours]');
        const touch = e.pointerType === 'touch';
        const from = { x: e.clientX, y: e.clientY };
        let y = e.clientY, on = false, hold = 0, edge = 0;
        const at = () => Math.max(0, Math.min(DAY, (y - col.getBoundingClientRect().top) / PX));
        const first = resizing ? resizing.start : Math.min(DAY - HALF, down(at()));
        const draw = () => {
            const m = at();
            const start = resizing || m >= first ? first : Math.round(m / HALF) * HALF;
            const stop = m >= first ? Math.max(first + HALF, Math.round(m / HALF) * HALF) : first + HALF;
            setSlot((s) => (s && !s.open && s.iso === iso && s.start === start && s.dur === stop - start ? s
                : { iso, start, dur: stop - start, svc: null, open: false, n: before?.n || 0 }));
        };
        const begin = () => {
            on = true;
            (document.activeElement as HTMLElement | null)?.blur?.();
            if (touch) navigator.vibrate?.(10);
            draw();
            // (near the top or bottom edge the hours scroll along)
            edge = window.setInterval(() => {
                if (!box) return;
                const r = box.getBoundingClientRect(), bottom = Math.min(r.bottom, window.innerHeight);
                const by = y < r.top + 24 ? -12 : y > bottom - 24 ? 12 : 0;
                if (by) { box.scrollTop += by; draw(); }
            }, 40);
        };
        const done = () => {
            window.clearTimeout(hold); window.clearInterval(edge);
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', letGo);
            window.removeEventListener('pointercancel', drop); window.removeEventListener('touchmove', still);
            window.removeEventListener('keydown', key, true); window.removeEventListener('contextmenu', menu);
            end.current = null;
        };
        const move = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!on) { if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 8) done(); return; }
            y = ev.clientY; draw();
        };
        const letGo = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!on) draw(); // a tap: 30 minutes
            done();
            setSlot((s) => s && { ...s, open: true, n: s.n + 1 });
        };
        // stopped (Esc, or the phone took the finger over): as it was before
        const drop = () => { const was = on; done(); if (was) setSlot(before); };
        const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); drop(); } };
        const still = (ev: TouchEvent) => { if (on && ev.cancelable) ev.preventDefault(); };
        const menu = (ev: Event) => { if (touch) ev.preventDefault(); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', letGo);
        window.addEventListener('pointercancel', drop); window.addEventListener('touchmove', still, { passive: false });
        window.addEventListener('keydown', key, true); window.addEventListener('contextmenu', menu);
        end.current = done;
        if (!touch || resizing) { e.preventDefault(); begin(); } else hold = window.setTimeout(begin, 350);
    };
    return {
        /** on a day's column */
        onDay: (iso: string) => (e: React.PointerEvent<HTMLElement>) => {
            // (not on a booking or an entry already there: that opens it, or moves it)
            if (e.button !== 0 || (e.target as Element).closest('button, a, [data-item]')) return;
            follow(e, e.currentTarget, iso, null);
        },
        /** the round handle at the block's end (phones) */
        onHandle: (e: React.PointerEvent<HTMLElement>) => {
            e.stopPropagation();
            const col = e.currentTarget.closest<HTMLElement>('[data-slots]');
            if (col && now.current) follow(e, col, now.current.iso, now.current);
        },
    };
}

const SOLID: Record<Svc | 'none', string> = { none: '#4A3482', call: '#2C6493', meetup: '#2F7A4D', event: '#A5502A' };
/** the time being picked, drawn on its day; a meetup or event with its travel round it */
export const DraftBlocks: React.FC<{ slot: SlotDraft; onHandle?: (e: React.PointerEvent<HTMLElement>) => void }> = ({ slot, onHandle }) => {
    const { start, dur, svc, open } = slot;
    const stop = Math.min(DAY, start + dur);
    const h = Math.max(20, (stop - start) * PX - 3);
    const travel = (a: number, b: number, words: string) => b > a && (
        <div className="absolute left-1 right-1 z-[21] rounded-md border border-dashed px-1.5 py-0.5 text-[12px] leading-[1.35] overflow-hidden whitespace-nowrap pointer-events-none blk-travel"
            style={{ top: a * PX, height: (b - a) * PX - 3 }}>{words}</div>
    );
    return (<>
        {(svc === 'meetup' || svc === 'event') && travel(Math.max(0, start - 60), start, 'Travel there')}
        {(svc === 'meetup' || svc === 'event') && travel(stop, Math.min(DAY, stop + 30), 'Travel back')}
        <div data-draft className={`absolute left-1 right-1 z-[22] rounded-md px-2 text-white text-[12.5px] max-sm:text-[12px] leading-[1.35] pointer-events-none shadow-[0_6px_16px_rgba(31,26,43,.28)] ${h < 30 ? 'py-[2px]' : 'py-[5px]'}`}
            style={{ top: start * PX, height: h, background: SOLID[svc || 'none'] }}>
            <div className="overflow-hidden h-full">
                <div className="font-semibold whitespace-nowrap tabular-nums">{clock(start)} – {clock(start + dur)}</div>
                {h >= 36 && <div className="truncate">New {svc || 'booking'}</div>}
            </div>
            {open && onHandle && (
                <span onPointerDown={onHandle} aria-hidden className="sm:hidden absolute right-1 -bottom-[22px] w-[44px] h-[44px] grid place-items-center pointer-events-auto touch-none">
                    <span className="w-[13px] h-[13px] rounded-full bg-white border-[3px]" style={{ borderColor: SOLID[svc || 'none'] }} />
                </span>
            )}
        </div>
    </>);
};

// ---- what's in the way -----------------------------------------------------------------
type Busy = { from: number; to: number; text: string; cal: boolean };
/** the time a session needs, with the rest after a call and the travel round a meetup or event (as the server counts it) */
const need = (svc: string, start: number, dur: number): [number, number] =>
    svc === 'meetup' || svc === 'event' ? [Math.max(0, start - 60), start + dur + 30] : [start, start + dur + (svc === 'call' ? 15 : 0)];
const dayAfter = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** everything on that day, a booking or one of her own calendar entries */
const busyOn = (day: string, bookings: Booking[], entries: CalEvent[]): Busy[] => [
    ...bookings.flatMap((b): Busy[] => {
        if (b.status === 'cancelled' || b.source === 'import' || b.extraFor || !b.time) return [];
        const who = b.name || 'Another booking', text = `${who} is at ${b.time}.`;
        if (b.date) { if (b.date !== day) return []; const [from, to] = need(b.serviceId, toMin(b.time), b.durationMin || 30); return [{ from, to, text, cal: false }]; }
        if (b.serviceId !== 'event' || !b.eventDate) return [];
        const [from, to] = need('event', toMin(b.time), b.durationMin || 60);
        if (b.eventDate === day) return [{ from, to, text, cal: false }];
        // (one that went on past midnight)
        return dayAfter(b.eventDate) === day && to > DAY ? [{ from: 0, to: to - DAY, text: `${who} is until ${clock(to - 30)}.`, cal: false }] : [];
    }),
    ...entries.flatMap((e): Busy[] => {
        const last = e.endDate || e.date;
        if (!e.time || e.date > day || last < day) return [];
        const from = e.date === day ? toMin(e.time) : 0;
        const to = last !== day ? DAY : e.endTime ? toMin(e.endTime) : from + 60;
        return to > from ? [{ from: down15(from), to: up15(to), text: e.date === day ? `${e.title} is at ${e.time}.` : `${e.title} is until ${e.endTime}.`, cal: true }] : [];
    }),
].sort((a, b) => a.from - b.from);

/** why it can't be then, or '' when it can */
const clash = (busy: Busy[], svc: string, start: number, dur: number) => {
    if (svc !== 'event' && start + dur > DAY) return 'It would end after midnight.';
    const [from, to] = need(svc, start, dur);
    // (her own calendar is counted by the quarter hour, as the server does)
    return busy.find((b) => (b.cal ? down15(from) < b.to && up15(to) > b.from : from < b.to && to > b.from))?.text || '';
};

// ---- the popup --------------------------------------------------------------------------
type Len = Offer & { cur: 'idr' | 'usd'; key: string };
const lenName = (min: number) => (min < 60 ? `${min} min` : `${min / 60} hour${min === 60 ? '' : 's'}`);
const F = `${F8} !h-[40px] sm:!text-[15px]`;
const C = (on: boolean) => `${CHIP(on)} !h-[38px] sm:!text-[14px] sm:!px-3.5 max-sm:!h-[32px] max-sm:!px-3`;
const OFF = '!border-dashed !border-adm-line-2 !bg-adm-hover !text-text-subtle line-through cursor-not-allowed';

/** a time always written 24-hour ("15:00"), whatever the computer's own way: typed as 15, 1530 or
 *  15:30, or stepped by the half hour with the arrows; on a phone a tap opens its own picker */
const TimeField: React.FC<{ value: string; onChange: (t: string) => void; label: string; phone: boolean }> = ({ value, onChange, label, phone }) => {
    const [text, setText] = useState(value);
    useEffect(() => setText(value), [value]);
    const read = (t: string) => {
        const m = t.trim().match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/);
        return m && Number(m[1]) < 24 && Number(m[2] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : '';
    };
    const box = `${F} !px-2 !w-[68px] max-sm:!w-[76px] text-center tabular-nums`;
    if (phone) return (
        <span className={`relative inline-flex items-center justify-center focus-within:!border-lilac ${box}`}>{value}
            <input type="time" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={label} className="absolute inset-0 w-full h-full opacity-0" />
        </span>
    );
    return (
        <input inputMode="numeric" value={text} aria-label={label} maxLength={5} className={box} onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => { setText(e.target.value); if (/^\d{2}:?\d{2}$/.test(e.target.value) && read(e.target.value)) onChange(read(e.target.value)); }}
            onBlur={() => { const t = read(text); if (t) onChange(t); setText(t || value); }}
            onKeyDown={(e) => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                onChange(clock(e.key === 'ArrowUp' ? down(toMin(value)) + HALF : up(toMin(value)) - HALF));
            }} />
    );
};

const QuickAdd: React.FC<{
    slot: SlotDraft; setSlot: React.Dispatch<React.SetStateAction<SlotDraft | null>>;
    bookings: Booking[];
    /** her own calendar, for the days on the screen; any other day is asked for here */
    entries: CalEvent[]; knows: (iso: string) => boolean; ownOf: (events: CalEvent[]) => CalEvent[];
    onMore: (d: BookingDraft) => void; onCreated: (msg: string) => void;
}> = ({ slot, setSlot, bookings, entries, knows, ownOf, onMore, onCreated }) => {
    const prices = usePrices(true);
    const lens = useMemo(() => (['idr', 'usd'] as const).flatMap((cur) => offersOf(prices, cur)
        .filter((o) => o.durationMin > 0).map((o): Len => ({ ...o, cur, key: `${cur}:${o.id}` }))), [prices]);
    const clients = useClients(bookings);
    const who = useCustomerPick(clients);
    const [date, setDate] = useState(slot.iso);
    const [time, setTime] = useState(clock(slot.start));
    const [evEnd, setEvEnd] = useState(clock(slot.start + slot.dur));
    const [span, setSpan] = useState(slot.dur); // as dragged
    const [svc, setSvc] = useState<Svc>(slot.dur > 60 ? 'meetup' : 'call');
    const [lenKey, setLenKey] = useState<string | null>(null);
    const [payment, setPayment] = useState<'paid' | 'unpaid'>('paid');
    const [eventName, setEventName] = useState('');
    const [price, setPrice] = useState('');
    const [evPay, setEvPay] = useState<EvPay>('unpaid');
    const [evDp, setEvDp] = useState('');
    const [busyNow, setBusyNow] = useState(false);
    const [err, setErr] = useState('');

    // another day than the calendar shows: her own entries of that day
    const [other, setOther] = useState<{ day: string; list: CalEvent[] } | null>(null);
    useEffect(() => {
        if (!date || knows(date) || other?.day === date) return;
        let live = true;
        getCalendarEvents(date, date, localStorage.getItem('authToken') || undefined)
            .then((list) => { if (live) setOther({ day: date, list }); }).catch(() => { /* the server checks it too */ });
        return () => { live = false; };
    }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
    const busy = useMemo(() => busyOn(date, bookings, other?.day === date ? ownOf(other.list) : entries), [date, bookings, entries, other]); // eslint-disable-line react-hooks/exhaustive-deps

    const okTime = /^\d{2}:\d{2}$/.test(time) && /^\d{4}-\d{2}-\d{2}$/.test(date);
    const start = okTime ? toMin(time) : slot.start;
    const why = (o: Len) => clash(busy, o.serviceId, start, o.durationMin);
    const of = (s: Svc) => lens.filter((o) => o.serviceId === s);
    const isEvent = svc === 'event';
    // the length that goes with the time dragged: half an hour or an hour is a call, longer a
    // meetup in whole hours; when that doesn't fit, the longest that does
    const want = svc === 'call' ? (span <= 30 ? 30 : 60) : Math.min(3, Math.ceil(span / 60)) * 60;
    const auto = [...of(svc)].sort((a, b) => (a.cur === b.cur ? b.durationMin - a.durationMin : a.cur === 'idr' ? -1 : 1))
        .filter((o) => o.durationMin <= want && !why(o))[0];
    const len = isEvent ? undefined : of(svc).find((o) => o.key === lenKey) || auto;
    const currency: 'IDR' | 'USD' = len?.cur === 'usd' ? 'USD' : 'IDR';
    const evDur = spanMin(time, evEnd);
    const dur = isEvent ? evDur || span : len?.durationMin || want;

    // a new drag moves it: its day, time and length (the rest stays as filled in)
    const drags = useRef(slot.n);
    useEffect(() => {
        if (!slot.open || drags.current === slot.n) return;
        drags.current = slot.n;
        setDate(slot.iso); setTime(clock(slot.start)); setEvEnd(clock(slot.start + slot.dur)); setSpan(slot.dur); setLenKey(null); setErr('');
        if (svc !== 'event') setSvc(slot.dur > 60 ? 'meetup' : 'call');
    }, [slot.n, slot.open]); // eslint-disable-line react-hooks/exhaustive-deps
    // and the block on the calendar follows what's picked here
    useEffect(() => {
        if (!slot.open || drags.current !== slot.n || !okTime) return;
        setSlot((s) => (s && s.open && s.n === drags.current && (s.iso !== date || s.start !== start || s.dur !== dur || s.svc !== svc) ? { ...s, iso: date, start, dur, svc } : s));
    }, [date, start, dur, svc, okTime, slot.open, slot.n]); // eslint-disable-line react-hooks/exhaustive-deps

    const pickSvc = (s: Svc) => {
        if (s === svc) return;
        if (s === 'event') setEvEnd(endOf(time, span));
        setSvc(s); setLenKey(null); setErr('');
    };

    // what doesn't fit is crossed out, with what's in the way
    const noFit = (s: Svc) => s !== 'event' && of(s).length > 0 && of(s).every((o) => why(o));
    const note = (() => {
        if (!okTime) return '';
        if (isEvent) { const c = evDur ? clash(busy, 'event', start, evDur) : ''; return c && `In the way: ${c}`; }
        const all = of(svc), bad = all.filter((o) => why(o));
        if (!bad.length) { const o = svc === 'call' ? 'meetup' : 'call'; return noFit(o) ? `A ${o} doesn’t fit: ${why(of(o)[0])}` : ''; }
        const mins = (l: Len[]) => [...new Set(l.map((o) => o.durationMin))].sort((a, b) => a - b);
        const good = mins(all.filter((o) => !why(o))), no = mins(bad);
        const reason = why(bad.reduce((a, b) => (b.durationMin < a.durationMin ? b : a)));
        return `${!good.length ? `A ${svc} doesn’t fit` : good.length === 1 ? `Only ${lenName(good[0])} fits` : `${no.map(lenName).join(' and ')} ${no.length > 1 ? 'don’t' : 'doesn’t'} fit`}: ${reason}`;
    })();

    const total = Number(price) || 0, dp = Number(evDp) || 0;
    const ready = okTime && Boolean(who.name) && (isEvent
        ? Boolean(eventName.trim()) && total > 0 && evDur > 0 && (evPay !== 'dp' || (dp > 0 && dp < total))
        : Boolean(len) && !why(len!));
    const add = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!ready || busyNow) return;
        setBusyNow(true); setErr('');
        const token = localStorage.getItem('authToken') || undefined;
        const orderDate = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
        try {
            if (isEvent) {
                const ev = eventName.trim().replace(/\s*·\s*/g, ', '), tel = who.contact;
                await createManualBooking({
                    serviceId: 'event', serviceName: `Event · ${ev}`, name: who.name, contact: tel ? (/^(WA|Email):/i.test(tel) ? tel : `WA: ${tel}`) : '',
                    amount: total, currency: 'IDR', orderDate, status: 'done', paymentStatus: evPay === 'paid' ? 'paid' : 'unpaid',
                    eventDate: date, time, durationMin: evDur, ...(evPay === 'dp' ? { deposit: dp } : {}),
                }, token);
                onCreated(`Event added: ${ev}`);
            } else {
                await createManualBooking({
                    serviceId: svc, serviceName: offerName(len!, len!.cur), name: who.name, contact: who.contact,
                    amount: len!.amount, currency, orderDate, status: isOver(date, time, len!.durationMin) ? 'done' : 'confirmed', paymentStatus: payment,
                    date, time, durationMin: len!.durationMin,
                }, token);
                onCreated('Booking added');
            }
        } catch (e2) {
            setErr(e2 instanceof Error && e2.message === 'SLOT_TAKEN' ? 'That time is taken, by a booking or your own calendar.' : 'It wasn’t saved. Try again.');
            setBusyNow(false);
        }
    };
    const more = () => onMore({ serviceId: svc, currency, durationMin: dur, date, time, who: who.soFar, payment, eventName, price, evPay, evDp });

    // ---- where it sits: beside the block, or on a phone a sheet at the bottom with the day scrolled above it
    const wrap = useRef<HTMLDivElement>(null);
    const [phone, setPhone] = useState(() => window.innerWidth < 640);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const [tall, setTall] = useState(0);
    const block = () => [...document.querySelectorAll<HTMLElement>('[data-draft]')].find((x) => x.offsetParent);
    useLayoutEffect(() => {
        const el = wrap.current;
        if (!el) return;
        const measure = () => { setTall(el.offsetHeight); setPhone(window.innerWidth < 640); };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el); window.addEventListener('resize', measure);
        return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
    }, []);
    useLayoutEffect(() => {
        const r = slot.open && !phone && block()?.getBoundingClientRect();
        if (!r || !wrap.current) return;
        const w = wrap.current.offsetWidth, vw = window.innerWidth;
        const left = r.right + 12 + w <= vw - 12 ? r.right + 12 : r.left - 12 - w >= 12 ? r.left - 12 - w : vw - w - 16;
        setPos({ left, top: r.top - 90 });
    }, [slot.n, slot.open, phone]); // eslint-disable-line react-hooks/exhaustive-deps
    const boxRef = useRef<HTMLElement | null>(null);
    useEffect(() => () => { if (boxRef.current) boxRef.current.style.paddingBottom = ''; }, []);
    useEffect(() => {
        const b = slot.open && phone && tall ? block() : null;
        const box = b?.closest<HTMLElement>('[data-hours]');
        if (!b || !box) return;
        boxRef.current = box;
        box.style.paddingBottom = `${tall}px`; // (so the evening can come up too)
        const r = b.getBoundingClientRect(), top = box.getBoundingClientRect().top + 16, bottom = window.innerHeight - tall - 28;
        const by = r.height > bottom - top || r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
        if (by) box.scrollTo({ top: box.scrollTop + by, behavior: 'smooth' });
    }, [slot.open, slot.start, slot.dur, slot.iso, phone, tall]); // eslint-disable-line react-hooks/exhaustive-deps

    // closed by Esc, or by a click anywhere else while nothing is filled in yet
    const close = () => setSlot(null);
    const empty = !who.name && !who.query && !eventName && !price;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) close(); };
        const onDown = (e: PointerEvent) => {
            const t = e.target as Element;
            if (!empty || wrap.current?.contains(t)) return;
            if (t.closest('[data-hours]') && !t.closest('button, [data-item]')) return; // (a new time, or scrolling)
            close();
        };
        window.addEventListener('keydown', onKey); document.addEventListener('pointerdown', onDown);
        return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
    }, [empty]); // eslint-disable-line react-hooks/exhaustive-deps
    // (on a phone the keyboard waits until a field is tapped)
    const [settled, setSettled] = useState(false);
    useEffect(() => setSettled(true), []);

    const row = (label: string, field: React.ReactNode) => (
        <div className="grid grid-cols-[84px_minmax(0,1fr)] max-sm:grid-cols-[72px_minmax(0,1fr)] gap-x-2 items-start py-[6px] max-sm:py-[4px]">
            <span className="text-[14px] max-sm:text-[13px] leading-[40px] text-text-subtle">{label}</span>
            <div className="min-w-0 flex flex-wrap items-center gap-2 min-h-[40px]">{field}</div>
        </div>
    );
    const dateField = (cls: string) => <DateField weekday value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" className={`${F} ${cls}`} />;
    const timeField = (v: string, set: (t: string) => void, label: string) => <TimeField value={v} onChange={set} label={label} phone={phone} />;
    const theme = document.querySelector('.admin-shell[data-theme]')?.getAttribute('data-theme') || 'light';
    const shown = of(svc);
    const words = isEvent ? 'Add event' : 'Add booking';
    return createPortal(
        <div ref={wrap} data-theme={theme} role="dialog" aria-label="Add booking"
            className={`admin-shell fixed z-[80] font-sans text-text-light ${phone ? 'inset-x-0 bottom-0' : 'w-[480px]'} ${slot.open && (phone || pos) ? '' : 'opacity-0 pointer-events-none'}`}
            style={phone ? undefined : { left: pos?.left ?? 0, top: Math.max(12, Math.min(pos?.top ?? 12, window.innerHeight - tall - 12)) }}>
            <form onSubmit={add} className="bg-surface-1 rounded-[14px] max-sm:rounded-b-none max-sm:rounded-t-[20px] overflow-hidden max-h-[calc(100vh-24px)] max-sm:max-h-[78vh] flex flex-col shadow-[0_0_0_1px_var(--adm-line-2,rgba(31,26,43,.14)),0_16px_40px_rgba(31,26,43,.24)]">
                <div aria-hidden className="sm:hidden w-10 h-1 rounded-full bg-adm-line-3 mx-auto mt-2" />
                <header className="shrink-0 flex items-center justify-between pl-6 pr-4 pt-4 pb-2 max-sm:px-4 max-sm:pt-0 max-sm:pb-0 max-sm:h-[36px]">
                    <h2 className="font-serif text-[26px] font-bold leading-tight max-sm:font-sans max-sm:text-[17px]">Add booking</h2>
                    <button type="button" aria-label="Close" onClick={close} className="grid place-items-center w-[36px] h-[36px] rounded-lg border border-adm-line-2 text-text-subtle hover:bg-adm-hover max-sm:w-[36px] max-sm:h-[36px] max-sm:-mr-3 max-sm:border-0"><X size={phone ? 20 : 17} /></button>
                </header>
                <div className="min-h-0 overflow-y-auto overscroll-contain px-6 pb-4 max-sm:px-4 max-sm:pb-0" data-lenis-prevent>
                    <CustomerFields who={who} row={row} usd={currency === 'USD'} small autoFocus={!phone || settled} placeholder="Search name or number" />
                    {row('Service', (['call', 'meetup', 'event'] as const).filter((s) => s === 'event' || of(s).length > 0).map((s) => {
                        const no = noFit(s) && s !== svc;
                        return (
                            <button key={s} type="button" disabled={no} onClick={() => pickSvc(s)} aria-pressed={svc === s} title={no ? `Doesn’t fit: ${why(of(s)[0])}` : undefined} className={`${C(svc === s)} ${no ? OFF : ''}`}>
                                <span aria-hidden className="w-2 h-2 rounded-full mr-[7px]" style={{ background: colorFor(s) }} />{s[0].toUpperCase() + s.slice(1)}
                            </button>
                        );
                    }))}
                    {isEvent && row('Event', <input value={eventName} onChange={(e) => setEventName(e.target.value)} maxLength={100} placeholder="e.g. Office party, Artotel" aria-label="Event name" className={F} />)}
                    {!isEvent && row('Length', <>
                        <div className="w-full grid grid-cols-3 gap-2 max-sm:gap-[6px]">
                            {shown.map((o) => {
                                const no = Boolean(why(o)), on = len?.key === o.key && !no;
                                const usdOnly = o.cur === 'usd' && shown.filter((x) => x.cur === 'usd').length === 1;
                                return (
                                    <button key={o.key} type="button" disabled={no} onClick={() => setLenKey(o.key)} aria-pressed={on} title={no ? why(o) : undefined}
                                        aria-label={`${o.cur === 'usd' ? 'Global, ' : ''}${lenName(o.durationMin)}, ${fmtAmt(o.amount, o.cur === 'usd' ? 'USD' : 'IDR')}`}
                                        className={`min-w-0 h-[54px] max-sm:h-[36px] px-3 max-sm:px-2 rounded-lg max-sm:rounded-[10px] border text-left leading-[1.25] transition-colors ${on ? 'border-lilac/60 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'} ${no ? OFF : ''}`}>
                                        <span className="block truncate text-[14px] max-sm:text-[13px] font-semibold">{usdOnly ? 'Global' : o.cur === 'usd' ? `Global ${lenName(o.durationMin)}` : lenName(o.durationMin)}</span>
                                        <span className="block truncate text-[13px] max-sm:text-[12px] tabular-nums">{phone ? fmtShort(o.amount, o.cur === 'usd' ? 'USD' : 'IDR') : fmtAmt(o.amount, o.cur === 'usd' ? 'USD' : 'IDR')}</span>
                                    </button>
                                );
                            })}
                        </div>
                        {note && <p className="w-full -mt-0.5 text-[13px] max-sm:text-[12px] leading-[1.4] due-soon-text">{note}</p>}
                    </>)}
                    {isEvent && phone ? <>
                        {row('Date', dateField(''))}
                        {row('Time', <>{timeField(time, setTime, 'Start time')}<span className="text-text-subtle">–</span>{timeField(evEnd, setEvEnd, 'End time')}</>)}
                    </> : row('When', <>
                        {dateField(isEvent ? '!w-[150px]' : '!w-[160px] max-sm:!w-[164px]')}
                        {timeField(time, setTime, isEvent ? 'Start time' : 'Time')}
                        {isEvent ? <><span className="text-text-subtle -mx-0.5">–</span>{timeField(evEnd, setEvEnd, 'End time')}</>
                            : <span className="max-sm:hidden text-[14px] text-text-subtle tabular-nums">to {clock(start + dur)}</span>}
                    </>)}
                    {isEvent && note && <p className="pl-[92px] max-sm:pl-[80px] pb-1 text-[13px] max-sm:text-[12px] leading-[1.4] due-soon-text">{note}</p>}
                    {isEvent && row('Price', <input inputMode="numeric" value={rupiah(price)} onChange={(e) => setPrice(onlyDigits(e.target.value))} placeholder="Rp 0" aria-label="Price" className={`${F} !w-[170px] max-sm:!w-[150px] tabular-nums`} />)}
                    {row('Payment', isEvent
                        ? EV_PAY.map((p) => <button key={p.id} type="button" onClick={() => setEvPay(p.id)} aria-pressed={evPay === p.id} className={C(evPay === p.id)}>{phone && p.id === 'paid' ? 'Paid' : p.label}</button>)
                        : (['paid', 'unpaid'] as const).map((p) => <button key={p} type="button" onClick={() => setPayment(p)} aria-pressed={payment === p} className={C(payment === p)}>{p === 'paid' ? 'Paid' : 'Not paid'}</button>))}
                    {isEvent && evPay === 'dp' && row('DP', <>
                        <input inputMode="numeric" value={rupiah(evDp)} onChange={(e) => setEvDp(onlyDigits(e.target.value))} placeholder="Rp 0" aria-label="DP" className={`${F} !w-[170px] max-sm:!w-[150px] tabular-nums`} />
                        {total > 0 && dp >= total && <span className="text-[13px] max-sm:text-[12px] due-late-text">Less than the price</span>}
                    </>)}
                    {err && <p role="alert" className="pt-1 text-[13px] max-sm:text-[12px] due-late-text">{err}</p>}
                </div>
                <footer className="shrink-0 flex items-center justify-between gap-2.5 px-6 py-[14px] border-t border-adm-line bg-adm-hover max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(14px,env(safe-area-inset-bottom))] max-sm:border-t-0 max-sm:bg-transparent">
                    <button type="button" onClick={more} className="text-[14px] font-semibold text-lilac hover:underline max-sm:h-[36px] max-sm:px-3.5 max-sm:rounded-[10px] max-sm:border max-sm:border-adm-line-2 max-sm:text-[14px] max-sm:text-text-light max-sm:no-underline">More options</button>
                    <button type="submit" disabled={!ready || busyNow} className="h-[40px] px-5 rounded-lg bg-lilac text-white text-[14px] font-semibold hover:bg-lilac/90 disabled:opacity-50 max-sm:flex-1 max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px]">{busyNow ? 'Adding…' : words}</button>
                </footer>
            </form>
        </div>,
        document.body,
    );
};

export default QuickAdd;
