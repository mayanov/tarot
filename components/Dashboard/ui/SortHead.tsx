import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

// Sorting a table by its column headings: click a heading to sort by it, click it again to
// turn the order around. The heading being sorted by shows an arrow; the others a faint one
// on pointing.
export type SortDir = 'asc' | 'desc';
export type SortState<K extends string> = { key: K; dir: SortDir };

/** the sort and a toggle: a new column starts in its natural order (`first`), the same one flips */
export function useSort<K extends string>(initial: SortState<K>) {
    const [sort, setSort] = useState<SortState<K>>(initial);
    const toggle = (key: K, first: SortDir = 'asc') =>
        setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: first }));
    return [sort, toggle, setSort] as const;
}

/** compares two values for a sort: text by its letters (case ignored), numbers by size; empty last */
export const compare = (a: string | number | null | undefined, b: string | number | null | undefined, dir: SortDir) => {
    const ea = a === null || a === undefined || a === '', eb = b === null || b === undefined || b === '';
    if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
    const r = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'id', { sensitivity: 'base', numeric: true });
    return dir === 'asc' ? r : -r;
};

/** one column heading that sorts */
export function SortHead<K extends string>({ label, k, sort, onSort, first = 'asc', align = 'left', className = '' }: {
    label: React.ReactNode; k: K; sort: SortState<K>; onSort: (k: K, first?: SortDir) => void; first?: SortDir; align?: 'left' | 'right' | 'center'; className?: string;
}) {
    const on = sort.key === k;
    const Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
        <button type="button" onClick={() => onSort(k, first)} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            title={on ? 'Click to turn the order around' : 'Sort by this'}
            className={`group inline-flex items-center gap-1 font-semibold hover:text-text-light transition-colors ${on ? 'text-text-light' : ''} ${align === 'right' ? 'justify-self-end flex-row-reverse' : align === 'center' ? 'justify-self-center' : ''} ${className}`}>
            <span>{label}</span>
            <Icon size={12} className={on ? 'text-lilac' : 'opacity-0 group-hover:opacity-60 transition-opacity'} />
        </button>
    );
}
