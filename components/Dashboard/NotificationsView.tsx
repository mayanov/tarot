import React, { useMemo, useState } from 'react';
import { sayDate } from './lib/format';
import EmptyState from './ui/EmptyState';
import { CheckCheck, Sparkles, Wallet, XCircle, RefreshCcw, X, Clock, AlertCircle, CalendarClock, CheckCircle2, DatabaseBackup } from 'lucide-react';
import BookingsView from './BookingsView';
import TodoCard from './TodoCard';
import { BOOKINGS_CHANGED, type Booking } from '../../services/booking';
import { dayHeading, todosFrom, type Note, type NoteKind, type NoteStep, type Todo } from './lib/notifications';

// The bell's panel. On top, the to do list: every reading or chat still to send and
// every session in the next day, as cards, soonest deadline first; a reading is ticked
// off right here (marked done). Below, the latest: one line per booking, its status
// changing in place (waiting for payment, paid, due soon, overdue, cancelled) with its
// stages under it, so a booking never piles up several notifications. Clicking anything
// opens that booking's details.
const REMINDER: NoteKind[] = ['dueSoon', 'overdue', 'session'];
const ICON: Record<NoteKind, React.ComponentType<{ size?: number; className?: string }>> = {
    new: Sparkles, awaiting: Wallet, cancelled: XCircle, dueSoon: Clock, overdue: AlertCircle, session: CalendarClock, done: CheckCircle2,
};
const TONE: Record<Note['tone'], { icon: string; pill: string }> = {
    accent: { icon: 'text-lilac bg-lilac/10', pill: 'text-lilac bg-lilac/10' },
    soon: { icon: 'due-soon-text bg-gold-accent/15', pill: 'due-soon-text bg-gold-accent/15' },
    late: { icon: 'due-late-text bg-red-500/10', pill: 'due-late-text bg-red-500/10' },
    quiet: { icon: 'text-text-subtle bg-adm-hover', pill: 'text-text-subtle bg-adm-hover' },
    ok: { icon: 'text-sage bg-sage/15', pill: 'text-sage bg-sage/15' },
};
const STEP_BAR: Record<NoteStep['state'], string> = {
    done: 'bg-sage', now: 'bg-lilac', next: 'bg-adm-line-2', late: 'bg-red-500/80',
};
const STEP_TEXT: Record<NoteStep['state'], string> = {
    done: 'text-text-subtle', now: 'text-text-light font-semibold', next: 'text-text-subtle opacity-70', late: 'due-late-text font-semibold',
};
const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const ago = (t: number, now: number) => {
    const min = Math.round((now - t) / 60_000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h ago`;
    return clock(t);
};

/** the backup reminder (the "Backup" board): shown when the last one is two weeks old */
export interface BackupNote { days: number | null; busy: boolean; onDownload: () => void }

const NotificationsView: React.FC<{
    bookings: Booking[]; notes: Note[]; now: number; seenAt: number; loading: boolean; refreshing: boolean;
    onRefresh: () => void; onMarkAll: () => void; onClose: () => void; backup?: BackupNote | null;
    reads?: { used: number; limit: number } | null;
}> = ({ bookings, notes, now, seenAt, loading, refreshing, onRefresh, onMarkAll, onClose, backup, reads }) => {
    const [openId, setOpenId] = useState<string | null>(null);
    const [ticked, setTicked] = useState<Set<string>>(new Set()); // marked done, on its way out
    const [err, setErr] = useState('');
    const todos = useMemo(() => todosFrom(bookings, now), [bookings, now]);
    // a to do card is new when the reminder for it hasn't been seen yet
    const freshIds = useMemo(() => new Set(notes.filter((n) => REMINDER.includes(n.kind) && n.at > seenAt).map((n) => n.bookingId)), [notes, seenAt]);
    const unread = notes.filter((n) => n.at > seenAt).length + (backup ? 1 : 0) + (reads ? 1 : 0);
    const days = useMemo(() => {
        const out: { heading: string; items: Note[] }[] = [];
        const inTodo = new Set(todos.map((t) => t.b.id));
        for (const n of notes.filter((x) => !inTodo.has(x.bookingId))) {
            const h = dayHeading(n.at, now);
            if (out[out.length - 1]?.heading === h) out[out.length - 1].items.push(n);
            else out.push({ heading: h, items: [n] });
        }
        return out;
    }, [notes, now, todos]);

    const tick = async (t: Todo) => {
        setErr('');
        setTicked((s) => new Set(s).add(t.b.id));
        try {
            const token = localStorage.getItem('authToken');
            const res = await fetch(`/api/admin/bookings/${t.b.id}/status`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({ status: 'done' }),
            });
            if (!res.ok) throw new Error();
            window.setTimeout(() => window.dispatchEvent(new Event(BOOKINGS_CHANGED)), 600); // let the tick show first
        } catch {
            setTicked((s) => { const n = new Set(s); n.delete(t.b.id); return n; });
            setErr(`Couldn’t mark ${t.b.name || 'it'} done. Try again.`);
        }
    };

    const card = (t: Todo) => (
        <li key={t.b.id}>
            <TodoCard t={t} now={now} done={ticked.has(t.b.id)} fresh={freshIds.has(t.b.id)} onOpen={() => setOpenId(t.b.id)} onTick={() => tick(t)} />
        </li>
    );

    const stepTime = (t: number) => (dayHeading(t, now) === 'Today' ? clock(t) : sayDate(new Date(t), { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Jakarta' }));
    // one booking: who and what, its status with the amount, and a three-step track
    const feedItem = (n: Note) => {
        const Icon = ICON[n.kind];
        const fresh = n.at > seenAt;
        return (
            <li key={n.id}>
                <button onClick={() => setOpenId(n.bookingId)} className="w-full text-left flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-adm-hover">
                    <span className={`shrink-0 h-9 w-9 max-sm:h-[28px] max-sm:w-[28px] [&_svg]:max-sm:w-[14px] rounded-full flex items-center justify-center ${TONE[n.tone].icon}`}><Icon size={16} /></span>
                    <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 truncate text-[14px] max-sm:text-[13px] leading-snug">
                                <span className={`${fresh ? 'font-semibold' : 'font-medium'} text-text-light`}>{n.name}</span>
                                <span className="text-text-subtle"> · {n.service}</span>
                            </span>
                            <span className="shrink-0 flex items-center gap-1.5 text-[12.5px] max-sm:text-[12px] text-text-subtle whitespace-nowrap">
                                {ago(n.at, now)}
                                {fresh && <span aria-label="new" className="h-2 w-2 max-sm:h-[6px] max-sm:w-[6px] rounded-full bg-lilac" />}
                            </span>
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] max-sm:text-[12px]">
                            <span className={`px-2 py-0.5 rounded-full text-[12.5px] max-sm:text-[12px] font-semibold whitespace-nowrap ${TONE[n.tone].pill}`}>{n.status}</span>
                            {n.amount && <span className="font-semibold text-text-light tabular-nums">{n.amount}</span>}
                            {n.detail && <span className="text-text-subtle">{n.detail}</span>}
                        </span>
                        {/* the three steps: a short bar each, its name under it */}
                        <span className="mt-2.5 grid grid-cols-3 gap-1.5" aria-label={n.steps.map((st) => st.label).join(', ')}>
                            {n.steps.map((st, i) => (
                                <span key={i} className="min-w-0" title={st.at ? `${st.label} · ${stepTime(st.at)}` : st.label}>
                                    <span className={`block h-1 rounded-full ${STEP_BAR[st.state]}`} />
                                    <span className={`block mt-1 text-[11px] leading-tight break-words ${STEP_TEXT[st.state]}`}>{st.label}</span>
                                </span>
                            ))}
                        </span>
                    </span>
                </button>
            </li>
        );
    };

    const left = todos.filter((t) => !ticked.has(t.b.id)).length;
    return (
        <div className="flex flex-col h-full min-h-0">
            <div className="shrink-0 flex items-center gap-1 pl-4 pr-2 h-14 border-b border-adm-line bg-surface-1">
                <h2 className="font-bold tracking-[-0.01em] text-lg max-sm:text-[15px] text-text-light">Notifications</h2>
                {unread > 0 && <span className="ml-1.5 px-1.5 py-px rounded-full bg-coral-deep/12 text-coral-deep text-[11px] font-semibold">{unread} new</span>}
                <span className="flex-1" />
                {unread > 0 && (
                    <button onClick={onMarkAll} title="Mark all read" aria-label="Mark all read" className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors">
                        <CheckCheck size={17} />
                    </button>
                )}
                <button onClick={onRefresh} title="Refresh" aria-label="Refresh" className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors">
                    <RefreshCcw size={16} className={refreshing ? 'animate-spin' : ''} />
                </button>
                <button onClick={onClose} title="Close" aria-label="Close" className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors">
                    <X size={18} />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto bg-bg-deep/60" data-lenis-prevent>
                {/* the database's free reads for today running low (they start again at 15:00) */}
                {reads && (
                    <div className="flex items-center gap-3 px-4 py-3.5 bg-surface-1 border-b border-adm-line">
                        <span className="shrink-0 h-9 w-9 max-sm:h-[28px] max-sm:w-[28px] [&_svg]:max-sm:w-[14px] rounded-full flex items-center justify-center text-amber-600 bg-amber-500/15"><DatabaseBackup size={16} /></span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-[14px] max-sm:text-[13px] font-semibold text-text-light">Database: {Math.round((reads.used / reads.limit) * 100)}% of today's free reads used</span>
                            <span className="block text-[12.5px] max-sm:text-[12px] text-text-subtle">
                                {reads.used >= reads.limit * 0.8 ? 'The admin now checks every 5 minutes instead of every minute. ' : ''}Close admin tabs you don't need. It starts again at 15:00.
                            </span>
                        </span>
                    </div>
                )}
                {/* one quiet line: time for a backup (gone once it's downloaded) */}
                {backup && (
                    <div className="flex items-center gap-3 px-4 py-3.5 bg-surface-1 border-b border-adm-line">
                        <span className="shrink-0 h-9 w-9 max-sm:h-[28px] max-sm:w-[28px] [&_svg]:max-sm:w-[14px] rounded-full flex items-center justify-center text-lilac bg-lilac/10"><DatabaseBackup size={16} /></span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-[14px] max-sm:text-[13px] font-semibold text-text-light">Time for a backup</span>
                            <span className="block text-[12.5px] max-sm:text-[12px] text-text-subtle">{backup.days === null ? 'No backup yet' : `Last one ${backup.days === 1 ? 'yesterday' : `${backup.days} days ago`}`}</span>
                        </span>
                        <button type="button" onClick={backup.onDownload} disabled={backup.busy}
                            className="shrink-0 px-3 py-1.5 rounded-lg text-[14px] max-sm:text-[13px] font-semibold text-lilac hover:bg-lilac/10 transition-colors disabled:opacity-60">
                            {backup.busy ? 'Preparing…' : 'Download'}
                        </button>
                    </div>
                )}
                {loading ? <p className="px-4 py-10 text-center text-sm text-text-subtle">Loading…</p> : <>
                    <section className="px-3 pt-4 pb-4">
                        <div className="px-1 pb-2.5 flex items-baseline justify-between">
                            <h3 className="text-[17px] max-sm:text-[14px] font-bold text-text-light">To do</h3>
                            {left > 0 && <span className="text-[12.5px] max-sm:text-[12px] text-text-subtle">{left} left</span>}
                        </div>
                        {err && <p className="mb-2 px-1 text-[12.5px] max-sm:text-[12px] due-late-text">{err}</p>}
                        {todos.length ? <ul className="divide-y divide-adm-line">{todos.map(card)}</ul> : (
                            <EmptyState art="done" size="sm" title="All caught up" note="Nothing to send, and no session in the next day." />
                        )}
                    </section>

                    <section className="bg-surface-1 border-t border-adm-line pb-3 min-h-[40%]">
                        <h3 className="px-4 pt-4 pb-1 text-[17px] max-sm:text-[14px] font-bold text-text-light">Latest</h3>
                        {days.length === 0 ? (
                            <EmptyState art="bell" size="sm" title="Nothing new" note="No bookings in the last two weeks." />
                        ) : days.map((d) => (
                            <div key={d.heading}>
                                <p className="px-4 pt-4 pb-1 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle">{d.heading}</p>
                                <ul className="divide-y divide-adm-line">{d.items.map(feedItem)}</ul>
                            </div>
                        ))}
                    </section>
                </>}
            </div>

            {openId && <BookingsView view="detail" openId={openId} onClosed={() => { setOpenId(null); onRefresh(); }} />}
        </div>
    );
};

export default NotificationsView;
