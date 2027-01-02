import React from 'react';
import { ChevronDown } from 'lucide-react';
import Dropdown from '../ui/Dropdown';
import { Booking } from '../../../services/booking';

// Booking status and payment across the admin: a small coloured dot and a plain word,
// so a row reads calmly and colour only marks what needs attention.
export const STATUS_DOT: Record<Booking['status'], string> = {
    pending: 'bg-coral-deep',
    confirmed: 'bg-sage',
    done: 'bg-blue',
    cancelled: 'bg-mauve',
};
// kept for the calendar's tinted blocks and anything that wants the old tint
export const STATUS_STYLE: Record<Booking['status'], string> = {
    pending: 'bg-coral/15 text-coral-deep border-coral/40',
    confirmed: 'bg-sage/15 text-sage border-sage/45',
    done: 'bg-blue/15 text-blue border-blue/45',
    cancelled: 'bg-mauve/15 text-mauve border-mauve/45',
};

export const STATUSES: Booking['status'][] = ['pending', 'confirmed', 'done', 'cancelled'];
const NAME: Record<Booking['status'], string> = { pending: 'Pending', confirmed: 'Confirmed', done: 'Done', cancelled: 'Cancelled' };

const Dot: React.FC<{ cls: string }> = ({ cls }) => <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${cls}`} />;

/** the status as a dot and a word (read-only) */
export const StatusPill: React.FC<{ status: Booking['status']; className?: string }> = ({ status, className = '' }) => (
    <span className={`inline-flex items-center gap-1.5 text-[14px] max-sm:text-[13px] text-text-light whitespace-nowrap ${className}`}>
        <Dot cls={STATUS_DOT[status]} />{NAME[status]}
    </span>
);

const OPTIONS = () => STATUSES.map((v) => ({ value: v, label: NAME[v], dot: SOLID[v] }));

/** the status as a dot and a word; click it to pick another */
export const StatusSelect: React.FC<{ status: Booking['status']; onChange: (s: Booking['status']) => void; className?: string }> = ({ status, onChange, className = '' }) => (
    <Dropdown label="Status" value={status} options={OPTIONS()} onChange={(v) => onChange(v as Booking['status'])} minWidth={180}
        triggerClassName={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[14px] max-sm:text-[13px] text-text-light hover:bg-adm-hover-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-lilac/40 ${className}`}
        trigger={<><Dot cls={STATUS_DOT[status]} />{NAME[status]}<ChevronDown size={12} className="text-text-subtle" /></>} />
);

/** Paid / Unpaid; a button that flips it when `onToggle` is given. Unpaid is the one in colour. */
export const PaymentPill: React.FC<{ paid: boolean; onToggle?: () => void; busy?: boolean; dp?: boolean }> = ({ paid, onToggle, busy, dp }) => {
    // paid in green; not paid in amber, the colour of money still to come in
    const cls = `inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[14px] max-sm:text-[13px] font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${paid ? 'text-sage' : 'due-soon-text'}`;
    const inner = <><Dot cls={paid ? 'bg-sage' : 'bg-amber-500'} />{paid ? 'Paid' : dp ? 'DP paid' : 'Not paid'}</>;
    return onToggle
        ? <button type="button" onClick={(e) => { e.stopPropagation(); onToggle(); }} disabled={busy} title={paid ? 'Mark not paid' : 'Mark paid'} className={`${cls} hover:bg-adm-hover-2`}>{inner}</button>
        : <span className={cls}>{inner}</span>;
};

// solid colours for the big status button in a booking's header, so the status is seen at a glance
export const SOLID: Record<Booking['status'], string> = { pending: '#B26B12', confirmed: '#2F7A4F', done: '#2C6493', cancelled: '#C2412D' };

/** the status as a solid coloured button (white word on the status colour); click it to pick another */
export const StatusButton: React.FC<{ status: Booking['status']; onChange: (s: Booking['status']) => void }> = ({ status, onChange }) => (
    <Dropdown label="Status" value={status} options={OPTIONS()} onChange={(v) => onChange(v as Booking['status'])} minWidth={180} triggerStyle={{ background: SOLID[status] }}
        triggerClassName="inline-flex items-center gap-1.5 h-[28px] pl-3 pr-2.5 rounded-full text-[13px] max-sm:text-[12px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-lilac/60"
        trigger={<>{NAME[status]}<ChevronDown size={14} /></>} />
);

/** how long is left, or how late: a small pill, lilac while there's time, amber when it's
 *  close, red once late (the same pill on a booking, in Orders and on Today) */
export const TimePill: React.FC<{ tone: 'ok' | 'soon' | 'late'; children: React.ReactNode; className?: string }> = ({ tone, children, className = '' }) => (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap tabular-nums ${tone === 'late' ? 'bg-red-500/10 due-late-text' : tone === 'soon' ? 'bg-amber-500/15 due-soon-text' : 'bg-lilac/10 text-lilac'} ${className}`}>{children}</span>
);

// the two statuses as plain coloured words (no pill), in the same colours as the status
// button: green is settled, amber is waiting on something, blue is finished, red is cancelled
const wordCls = 'inline-block text-[14px] max-sm:text-[13px] font-medium whitespace-nowrap';
/** the booking's status as a coloured word: Pending, Confirmed, Done, Cancelled */
export const StatusBadge: React.FC<{ status: Booking['status']; className?: string }> = ({ status, className = '' }) => (
    <span className={`${wordCls} ${className}`} style={{ color: SOLID[status] }}>{NAME[status]}</span>
);
/** the payment as a coloured word: Paid, Not paid, or DP paid (an event's deposit in, the rest owed) */
export const PayBadge: React.FC<{ paid: boolean; dp?: boolean; className?: string }> = ({ paid, dp, className = '' }) => (
    <span className={`${wordCls} ${className}`} style={{ color: paid ? SOLID.confirmed : SOLID.pending }}>{paid ? 'Paid' : dp ? 'DP paid' : 'Not paid'}</span>
);
