import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { getBookingHistory, Booking, HistoryEntry } from '../../services/booking';
import { adminNames } from '../../services/adminUsers';

// A booking's history, at the bottom of its popup (the "Booking history" board): one quiet
// line with the last change; tapped, it unfolds right there, newest first, the last 3 and
// "Show all" for the rest. Read only. Loaded when the popup opens.

const SHOWN = 3;
const TZ = 'Asia/Jakarta';

// who signed in here (the token's email), so their own changes read "you"
const myEmail = (): string => {
    try {
        const t = localStorage.getItem('authToken') || '';
        return String(JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase();
    } catch { return ''; }
};
const isAdmin = (by: string) => by.includes('@') || by === 'admin';
// the names set in Manage users (email → name); the start of the email until there is one
let NAMES = new Map<string, string>();
const adminName = (by: string, me: string) => {
    if (by.toLowerCase() === me) return 'you';
    const named = NAMES.get(by.toLowerCase());
    if (named) return named;
    const local = by.split('@')[0] || by;
    return local.charAt(0).toUpperCase() + local.slice(1);
};
/** "by Sasa", "on the website", "automatically", "from Google Calendar" */
const whoPhrase = (by: string, me: string) =>
    isAdmin(by) ? `by ${adminName(by, me)}` : by === 'customer' ? 'on the website' : by === 'calendar' ? 'from Google Calendar' : 'automatically';
/** the short word under the time, on the right */
const whoWord = (by: string, me: string) =>
    isAdmin(by) ? adminName(by, me) : by === 'customer' ? 'website' : by === 'calendar' ? 'calendar' : 'automatic';

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });
const whenLabel = (iso: string, now = new Date()) => {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
    if (dayKey(d) === dayKey(now)) return `today ${time}`;
    if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return `yesterday ${time}`;
    return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: TZ })} ${time}`;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// how a value reads
const money = (amount: unknown, currency: unknown, price: unknown): string => {
    if (typeof amount === 'number') return currency === 'USD' ? `$${amount}` : `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
    return price ? String(price) : '—';
};
const dayTime = (date: unknown, time: unknown) => {
    if (!date) return 'no time';
    const d = new Date(`${date}T12:00:00`);
    const day = Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : String(date);
    return time ? `${day} ${time}` : day;
};
const minutes = (v: unknown) => (typeof v === 'number' && v > 0 ? `${v} min` : '—');
const STATUS_WORD: Record<string, string> = { pending: 'pending', confirmed: 'confirmed', done: 'done', cancelled: 'cancelled' };
const short = (v: unknown, n = 60) => { const s = v === null || v === undefined || v === '' ? '—' : String(v); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

type Row = { key: string; dot: string; title: string; detail: string[]; at: string; by: string };

const GREEN = 'bg-sage';
const VIOLET = 'bg-lilac';
const GREY = 'bg-text-subtle/45';

/** one entry as words: a title, old → new lines, and its dot's colour */
function describe(e: HistoryEntry, i: number): Row {
    const c = e.changes || {};
    const has = (f: string) => f in c;
    const from = (f: string) => c[f]?.from;
    const to = (f: string) => c[f]?.to;
    const detail: string[] = [];
    let title = cap(e.action);
    let dot = isAdmin(e.by) ? VIOLET : GREY;

    const moneyLine = () => (has('amount') || has('price'))
        && detail.push(`${money(has('amount') ? from('amount') : undefined, from('currency') ?? to('currency'), from('price'))} → ${money(has('amount') ? to('amount') : undefined, to('currency') ?? from('currency'), to('price'))}`);
    const whenLine = () => (has('date') || has('time'))
        && detail.push(`${dayTime(from('date'), from('time'))} → ${dayTime(to('date') ?? from('date'), to('time') ?? from('time'))}`);
    const lengthLine = () => has('durationMin') && detail.push(`${minutes(from('durationMin'))} → ${minutes(to('durationMin'))}`);

    switch (e.action) {
        case 'created': {
            title = 'Booked';
            dot = isAdmin(e.by) ? VIOLET : GREY;
            const parts = [short(to('serviceName'), 40), minutes(to('durationMin')) !== '—' ? minutes(to('durationMin')) : '',
                money(to('amount'), to('currency'), to('price')), to('paymentStatus') === 'paid' ? 'paid' : 'not paid'];
            detail.push(parts.filter((x) => x && x !== '—').join(' · '));
            break;
        }
        case 'marked paid': case 'paid online':
            title = e.action === 'paid online' ? 'Paid online' : 'Marked paid';
            dot = GREEN;
            detail.push('Not paid → paid');
            break;
        case 'marked unpaid':
            title = 'Marked not paid';
            detail.push('Paid → not paid');
            break;
        case 'rescheduled': case 'moved on the calendar':
            title = has('date') || has('time') ? (e.action === 'moved on the calendar' ? 'Moved on Google Calendar' : 'Moved') : 'Length changed';
            whenLine(); lengthLine();
            break;
        case 'extra time':
            title = 'Extra time added';
            lengthLine();
            break;
        case 'cancelled':
            title = e.by === 'calendar' ? 'Cancelled (removed from Google Calendar)' : 'Cancelled';
            break;
        case 'not paid in time':
            title = 'Cancelled: not paid in time';
            break;
        case 'payment window closed':
            title = 'Payment window closed';
            break;
        case 'session over':
            title = 'Marked done (session over)';
            break;
        case 'set as a call':
            title = 'Now saved as a Call';
            detail.push('Live Session → Call');
            break;
        case 'payment tried again':
            title = 'Payment tried again';
            moneyLine();
            break;
        case 'edited': {
            const what = [has('name') && 'name', (has('price') || has('amount')) && 'price', has('contact') && 'contact', has('adminNote') && 'private note'].filter(Boolean) as string[];
            title = what.length ? `${cap(what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0])} changed` : 'Edited';
            if (has('name')) detail.push(`${short(from('name'), 30)} → ${short(to('name'), 30)}`);
            moneyLine();
            if (has('contact')) detail.push(`${short(from('contact'), 30)} → ${short(to('contact'), 30)}`);
            if (has('adminNote')) detail.push(to('adminNote') ? `“${short(to('adminNote'))}”` : 'Removed');
            break;
        }
        default:
            if (e.action.startsWith('status: ')) {
                const s = e.action.slice(8);
                title = from('status') === 'cancelled' ? 'Brought back' : s === 'done' ? 'Marked done' : `Set to ${STATUS_WORD[s] || s}`;
                if (has('status')) detail.push(`${cap(STATUS_WORD[String(from('status'))] || short(from('status')))} → ${STATUS_WORD[String(to('status'))] || short(to('status'))}`);
            }
    }
    return { key: `${e.at}-${i}`, dot, title, detail: detail.filter(Boolean), at: e.at, by: e.by };
}

export const BookingHistory: React.FC<{ b: Booking; aside?: React.ReactNode }> = ({ b, aside }) => {
    const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState(false);
    const [all, setAll] = useState(false);
    const me = useMemo(myEmail, []);
    const [, setNamesRead] = useState(0);
    useEffect(() => { let live = true; adminNames().then((m) => { NAMES = m; if (live) setNamesRead((n) => n + 1); }); return () => { live = false; }; }, []);
    // read again when the booking itself changes (an edit made in this popup)
    const version = JSON.stringify([b.id, b.status, b.paymentStatus, b.price, b.amount, b.date, b.time, b.durationMin, b.name, b.contact, b.adminNote, b.deposit]);
    useEffect(() => {
        let live = true;
        setFailed(false);
        getBookingHistory(b.id, localStorage.getItem('authToken') || undefined)
            .then((h) => { if (live) setEntries(h); })
            .catch(() => { if (live) { setEntries([]); setFailed(true); } });
        return () => { live = false; };
    }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

    const rows: Row[] = useMemo(() => {
        const list = (entries || []).map(describe);
        // older bookings were made before changes were kept: their making still shows
        if (!(entries || []).some((e) => e.action === 'created') && b.createdAt) {
            const tracker = b.source === 'import';
            list.unshift({
                key: 'made', dot: GREY, at: b.createdAt,
                by: tracker ? 'system' : b.source === 'manual' ? 'admin' : 'customer',
                title: tracker ? 'Imported from the tracker' : 'Booked',
                detail: [],
            });
        }
        return list.reverse(); // newest first
    }, [entries, b.createdAt, b.source]);

    if (entries === null) return null;
    const last = rows[0];
    const whoOf = (r: Row) => (r.title === 'Imported from the tracker' ? '' : r.by === 'admin' ? 'by hand' : whoPhrase(r.by, me));
    const shown = all ? rows : rows.slice(0, SHOWN);

    return (
        <div className="px-5 sm:px-6 py-3">
            <div className="flex items-center gap-3">
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
                className="flex min-w-0 flex-1 items-center justify-between gap-3 py-1 text-left text-[13px] text-text-subtle hover:text-text-light transition-colors">
                <span className="min-w-0">
                    <b className="font-semibold text-text-light">History</b>
                    {open || aside
                        ? ` · ${rows.length} ${rows.length === 1 ? 'change' : 'changes'}`
                        : last && ` · last: ${last.title.toLowerCase()}, ${[whenLabel(last.at), whoOf(last)].filter(Boolean).join(' ')}`}
                </span>
                <ChevronRight size={15} className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
            </button>
            {aside && <span className="shrink-0">{aside}</span>}
            </div>
            {open && (
                <div className="mt-1">
                    {failed && <p className="py-2 text-[13px] text-coral-deep">Couldn’t load the history. Close and open the booking to try again.</p>}
                    <ol className="relative pl-6">
                        <span aria-hidden="true" className="absolute left-[3px] top-4 bottom-4 w-px bg-adm-line-2" />
                        {shown.map((r) => (
                            <li key={r.key} className="relative grid grid-cols-[1fr_auto] items-baseline gap-3 py-2">
                                <span aria-hidden="true" className={`absolute -left-6 top-[13px] w-[7px] h-[7px] rounded-full ${r.dot}`} />
                                <div className="min-w-0">
                                    <div className="text-sm font-semibold text-text-light">{r.title}</div>
                                    {r.detail.map((d, i) => <div key={i} className="mt-0.5 text-[13px] text-text-subtle break-words tabular-nums">{d}</div>)}
                                </div>
                                <div className="text-right text-[12.5px] text-text-subtle whitespace-nowrap tabular-nums">
                                    {cap(whenLabel(r.at))}
                                    {r.title !== 'Imported from the tracker' && <> · {r.by === 'admin' ? 'by hand' : whoWord(r.by, me)}</>}
                                </div>
                            </li>
                        ))}
                    </ol>
                    {!all && rows.length > SHOWN && (
                        <button type="button" onClick={() => setAll(true)} className="mt-1 py-1 text-[13px] font-semibold text-lilac hover:text-lilac-dark transition-colors">
                            Show all {rows.length}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default BookingHistory;
