import React from 'react';
import { FilterMenu, MenuDate, useCloseMenu } from './Filters';

// The admin's one date filter (first on Sales): a word and an arrow ("This month") that
// opens two dates, from … until, with quick ranges under them. Dates are 'YYYY-MM-DD'
// (local); '' leaves that end open (from the start / until today).
//
//   <DateRangeMenu from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** today, 'YYYY-MM-DD' (local) */
export const todayISO = () => iso(new Date());
/** the date n days before today (n = 6: the start of the last 7 days) */
export const daysAgoISO = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
/** the first of this month */
export const monthStartISO = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };

/** the quick ranges under the dates; rolling ones end today, so they're left open at the end */
export const QUICK_RANGES: { label: string; range: () => [string, string] }[] = [
    { label: 'Last 7 days', range: () => [daysAgoISO(6), ''] },
    { label: 'Last 30 days', range: () => [daysAgoISO(29), ''] },
    { label: 'This month', range: () => [monthStartISO(), ''] },
    { label: 'Last month', range: () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), iso(new Date(d.getFullYear(), d.getMonth(), 0))]; } },
    { label: 'This year', range: () => [`${new Date().getFullYear()}-01-01`, ''] },
    { label: 'Any date', range: () => ['', ''] },
];

/** the quick range these dates are on, if any ("Last 30 days") */
export const quickRangeOf = (from: string, to: string) =>
    QUICK_RANGES.find((q) => { const [f, t] = q.range(); return f === from && t === to; })?.label;

const shortDate = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });

/** the dates in words, as the menu's word shows them: "This month", "01 Nov – 30 Nov", "Any date" */
export const dateRangeLabel = (from: string, to: string) => quickRangeOf(from, to)
    || (from && to ? `${shortDate(from)} – ${shortDate(to)}` : from ? `From ${shortDate(from)}` : to ? `Until ${shortDate(to)}` : 'Any date');

/** a quick pick under the dates ("This month", "Any date") */
const DateQuick: React.FC<{ on: boolean; onPick: () => void; children: React.ReactNode }> = ({ on, onPick, children }) => {
    const close = useCloseMenu();
    return (
        <button type="button" onClick={() => { onPick(); close(); }}
            className={`flex-1 rounded-lg px-2 py-1.5 text-left text-[14px] whitespace-nowrap transition-colors ${on ? 'bg-adm-hover font-semibold text-text-light' : 'text-text-subtle hover:text-text-light hover:bg-adm-hover'}`}>
            {children}
        </button>
    );
};

export const DateRangeMenu: React.FC<{
    from: string;
    to: string;
    onChange: (from: string, to: string) => void;
    /** the word turns dark (default: any date is set) */
    active?: boolean;
    /** the first date's heading, e.g. "Booked from" */
    fromLabel?: string;
    untilLabel?: string;
    /** offer "Any date" (left out where a range must have a start, e.g. Analytics) */
    anyDate?: boolean;
    align?: 'start' | 'end';
    icon?: React.ReactNode;
}> = ({ from, to, onChange, active, fromLabel = 'From', untilLabel = 'Until', anyDate = true, align = 'end', icon }) => {
    const quick = anyDate ? QUICK_RANGES : QUICK_RANGES.filter((q) => q.label !== 'Any date');
    const on = quickRangeOf(from, to);
    return (
        <FilterMenu active={active ?? Boolean(from || to)} label={dateRangeLabel(from, to)} align={align} icon={icon} menuClassName="w-64">
            <div className="p-1.5 space-y-3">
                <MenuDate label={fromLabel} value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} />
                <MenuDate label={untilLabel} value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} />
                <div className="grid grid-cols-2 gap-0.5 pt-2 border-t border-adm-line">
                    {quick.map((q) => (
                        <DateQuick key={q.label} on={on === q.label} onPick={() => { const [f, t] = q.range(); onChange(f, t); }}>{q.label}</DateQuick>
                    ))}
                </div>
            </div>
        </FilterMenu>
    );
};

export default DateRangeMenu;
