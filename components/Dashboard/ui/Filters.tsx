import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';

// The admin's one way of narrowing a list, as Payments first had it: a line with the
// views as underlined tabs on the left, and the filters on the right, each a word and
// a little arrow (grey until something is picked) that opens a short menu; "Clear"
// appears once any filter is set.
//
//   <FilterBar tabs={<ViewTabs … />}>
//     <FilterMenu label="Anywhere" active={…}>
//       <MenuHead>Where they live</MenuHead>
//       <MenuOption on={…} onPick={…}>Indonesia</MenuOption>
//     </FilterMenu>
//     <ClearFilters show={…} onClear={…} />
//   </FilterBar>

/** the line itself: views on the left, filters on the right, a rule underneath */
export const FilterBar: React.FC<{ tabs?: React.ReactNode; children?: React.ReactNode; className?: string }> = ({ tabs, children, className = '' }) => (
    <div className={`flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-adm-line ${className}`}>
        {tabs ?? <span />}
        {children && <div className="flex flex-wrap items-center gap-2 pb-2">{children}</div>}
    </div>
);

export interface TabOption<T extends string> {
    id: T;
    label: React.ReactNode;
    /** shown beside the label (hidden at 0); 'due' colours it like something waiting */
    count?: number | null;
    tone?: 'due' | 'muted';
}

/** the views: underlined tabs, the picked one dark and bold */
export function ViewTabs<T extends string>({ value, options, onChange, label }: {
    value: T;
    options: TabOption<T>[];
    onChange: (v: NoInfer<T>) => void;
    /** what the tabs choose, for screen readers */
    label: string;
}) {
    return (
        <div role="tablist" aria-label={label} className="flex gap-6">
            {options.map((o) => {
                const on = o.id === value;
                return (
                    <button key={o.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(o.id)}
                        className={`-mb-px inline-flex items-center gap-2 border-b-2 py-2.5 text-[14px] whitespace-nowrap transition-colors ${on ? 'border-lilac font-semibold text-text-light' : 'border-transparent font-medium text-text-subtle hover:text-text-light'}`}>
                        {o.label}
                        {/* the count in a small soft badge (amber when it's work waiting) */}
                        {o.count != null && o.count > 0 && (
                            <span className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-1.5 rounded-full text-[12px] font-semibold tabular-nums ${o.tone === 'due' ? 'bg-amber-500/15 due-soon-text' : on ? 'bg-lilac/10 text-lilac' : 'bg-adm-hover-2 text-text-subtle'}`}>{o.count}</span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

// a menu's options close it once picked
const CloseMenu = createContext<() => void>(() => {});

/** one filter: its word and arrow, and the short menu it opens (closed again on a
 *  pick, a click outside or Escape) */
export const FilterMenu: React.FC<{
    /** what it's set to now, e.g. "Anywhere" or "Indonesia · Booked on the site" */
    label: React.ReactNode;
    /** something other than "all" is picked: the word turns dark */
    active?: boolean;
    /** which edge of the word the menu lines up with; 'end' for the last one on the line */
    align?: 'start' | 'end';
    /** a wider menu (e.g. one holding a calendar) */
    menuClassName?: string;
    icon?: React.ReactNode;
    /** as a form's field (full width, the label on the left, the arrow on the right) */
    field?: boolean;
    children: React.ReactNode;
}> = ({ label, active = false, align = 'start', menuClassName = 'w-56', icon, field = false, children }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    // as a form's field, the menu floats over the form (on the popup's own layer), like a
    // dropdown: the popup doesn't grow and the menu isn't cut off at its edge
    const [float, setFloat] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
    useLayoutEffect(() => {
        if (!open || !field) return;
        const place = () => {
            const r = ref.current?.getBoundingClientRect();
            if (!r) return;
            const below = window.innerHeight - r.bottom;
            const up = below < 260 && r.top > below;
            setFloat({ top: up ? r.top - 4 : r.bottom + 4, left: r.left, width: r.width, up });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
    }, [open, field]);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => { const t = e.target as Node; if (ref.current && !ref.current.contains(t) && !menuRef.current?.contains(t)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [open]);
    // (on a phone a start-aligned menu opens to the right of its word, an end-aligned one
    // to its left, so none runs off the screen)
    const edge = align === 'start' ? 'left-0 sm:left-auto sm:right-0' : 'right-0';
    return (
        <div ref={ref} className={field ? 'relative w-full' : 'relative'}>
            <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
                className={field
                    ? `w-full flex items-center justify-between gap-2 h-8 px-3 rounded-lg border bg-surface-1 text-sm text-left max-sm:h-[40px] max-sm:rounded-[10px] max-sm:text-[16px] transition-colors ${open ? 'border-lilac' : 'border-adm-line-2 hover:bg-adm-hover'} ${active ? 'text-text-light' : 'text-text-subtle'}`
                    : `inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[13px] font-semibold whitespace-nowrap transition-colors max-sm:h-[44px] max-sm:rounded-[10px] max-sm:text-[15px] ${active ? 'border-lilac/60 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'}`}>
                <span className="min-w-0 truncate inline-flex items-center gap-1.5">{icon}{label}</span><ChevronDown size={14} className={`shrink-0 transition-transform ${field ? 'text-text-subtle' : ''} ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && !field && (
                <div role="menu" className={`absolute z-30 top-full mt-1 ${edge} max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-1.5 ${menuClassName}`}>
                    <CloseMenu.Provider value={() => setOpen(false)}>{children}</CloseMenu.Provider>
                </div>
            )}
            {open && field && float && createPortal(
                <div ref={menuRef} role="menu" style={{ top: float.top, left: float.left, width: float.width, transform: float.up ? 'translateY(-100%)' : undefined }}
                    className={`fixed z-[130] max-h-[60vh] overflow-y-auto rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-1.5 ${menuClassName}`}>
                    <CloseMenu.Provider value={() => setOpen(false)}>{children}</CloseMenu.Provider>
                </div>,
                (ref.current?.closest('.admin-shell') as HTMLElement | null) || document.body,
            )}
        </div>
    );
};

/** a small grey heading inside a menu */
export const MenuHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div className="px-2.5 pt-2 pb-1 text-[12.5px] text-text-subtle">{children}</div>
);

/** a line between groups in a menu */
export const MenuDivider: React.FC = () => <div className="my-1 border-t border-adm-line" />;

/** one choice in a menu, ticked when it's the one picked; picking it closes the menu
 *  (keepOpen leaves it open, e.g. for a choice that shows more fields below) */
export const MenuOption: React.FC<{ on: boolean; onPick: () => void; keepOpen?: boolean; /** a choice inside the one above it (a sub-service under its service) */ sub?: boolean; /** nothing behind it yet (e.g. a service with no orders): greyed, still pickable */ dim?: boolean; children: React.ReactNode }> = ({ on, onPick, keepOpen, sub, dim, children }) => {
    const close = useContext(CloseMenu);
    return (
        <button type="button" role="menuitemradio" aria-checked={on} onClick={() => { onPick(); if (!keepOpen) close(); }}
            className={`w-full flex items-center justify-between gap-2 py-1.5 rounded-md text-left hover:bg-adm-hover ${sub ? 'pl-6 pr-2.5 text-[14px] text-text-subtle hover:text-text-light' : 'px-2.5 text-[14px] text-text-light'} ${dim && !on ? 'opacity-45' : ''} ${on ? 'font-semibold !text-text-light' : ''}`}>
            {children}{on && <Check size={14} className="text-lilac shrink-0" />}
        </button>
    );
};

/** closes the menu it's in (for a menu's own buttons, like "Show these dates") */
export const useCloseMenu = () => useContext(CloseMenu);

/** a date picked inside a menu */
export const MenuDate: React.FC<{ label: string } & React.InputHTMLAttributes<HTMLInputElement>> = ({ label, ...rest }) => (
    <label className="block">
        <span className="block text-[12.5px] text-text-subtle mb-1">{label}</span>
        <input type="date" {...rest}
            className="w-full px-2.5 py-2 rounded-lg border border-adm-line-2 bg-bg-dark text-sm text-text-light focus:border-lilac focus:outline-none cursor-pointer" />
    </label>
);

/** "Clear", once any filter is set */
export const ClearFilters: React.FC<{ show: boolean; onClear: () => void }> = ({ show, onClear }) => show ? (
    <button type="button" onClick={onClear} className="py-2 text-[14px] font-medium text-lilac hover:underline">Clear</button>
) : null;

// ---- on a phone (the board 'Admin on mobile') ----

/** the views on a phone: plain words with their counts, the picked one violet and underlined */
export function PhoneTabs<T extends string>({ value, options, onChange, label, bare = false }: {
    value: T;
    options: TabOption<T>[];
    onChange: (v: NoInfer<T>) => void;
    label: string;
    /** inside a PhoneToolbar: no line of its own, 44px tall */
    bare?: boolean;
}) {
    return (
        <div role="tablist" aria-label={label} className={`flex overflow-x-auto ${bare ? 'gap-[18px] min-w-0 [&>button]:h-[44px] [scrollbar-width:none]' : 'gap-[22px] border-b border-adm-line-2'}`}>
            {options.map((o) => {
                const on = o.id === value;
                return (
                    <button key={o.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(o.id)}
                        className={`h-[42px] shrink-0 inline-flex items-center gap-1.5 text-[15px] whitespace-nowrap ${on ? 'font-bold text-lilac shadow-[inset_0_-2px_0_rgb(var(--adm-accent))]' : 'font-medium text-text-subtle'}`}>
                        {o.label}{o.count != null && o.count > 0 ? ` ${o.count}` : ''}
                    </button>
                );
            })}
        </div>
    );
}

/** one choice in the phone's filter sheet: a 44px chip, violet when picked */
export const PhoneChip: React.FC<{ on: boolean; onPick: () => void; children: React.ReactNode }> = ({ on, onPick, children }) => (
    <button type="button" aria-pressed={on} onClick={onPick}
        className={`h-[44px] px-3.5 rounded-[10px] border text-[15px] font-medium whitespace-nowrap ${on ? 'border-lilac/40 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light'}`}>{children}</button>
);

/** a group of choices in the sheet: its grey name, then the chips */
export const PhoneFilterGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="px-4 pt-3.5 pb-0.5">
        <div className="mb-2 text-[14px] text-text-subtle">{label}</div>
        <div className="flex flex-wrap gap-2">{children}</div>
    </div>
);

/** the phone's Filter button, and the sheet it opens from the bottom: every filter at
 *  once, changed as they're tapped; Show closes it, Clear puts them all back */
export const PhoneFilter: React.FC<{
    /** how many rows the filters leave, for the Show button */
    count: number;
    noun: [string, string];
    active?: boolean;
    onClear: () => void;
    children: React.ReactNode;
    /** just the icon, no box (on a PhoneToolbar) */
    icon?: boolean;
    /** or opened by these words, e.g. "December 2026 ▾" */
    label?: React.ReactNode;
}> = ({ count, noun, active = false, onClear, children, icon = false, label }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);
    return (
        <>
            {label ? (
                <button ref={ref} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
                    className="min-w-0 h-[44px] inline-flex items-center gap-1 text-[15px] font-bold text-text-light whitespace-nowrap"><span className="truncate">{label}</span><ChevronDown size={16} className="shrink-0" /></button>
            ) : icon ? (
                <button ref={ref} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={active ? 'Filter, on' : 'Filter'}
                    className={`relative shrink-0 grid place-items-center w-[44px] h-[44px] rounded-[10px] active:bg-adm-hover ${active ? 'text-lilac' : 'text-text-light'}`}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 7h16" /><path d="M7 12h10" /><path d="M10 17h4" /></svg>
                    {active && <span aria-hidden className="absolute top-[9px] right-[9px] w-2 h-2 rounded-full bg-lilac" />}
                </button>
            ) : (
            <button ref={ref} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
                className={`shrink-0 inline-flex items-center gap-2 h-[44px] px-4 rounded-[10px] border text-[15px] font-semibold whitespace-nowrap ${active ? 'border-lilac/40 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light'}`}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><path d="M4 7h16" /><path d="M7 12h10" /><path d="M10 17h4" /></svg>Filter
            </button>
            )}
            {open && createPortal(
                <div className="admin-shell fixed inset-0 z-[95] flex flex-col justify-end text-text-light font-sans"
                    data-theme={document.querySelector('.admin-shell[data-theme]')?.getAttribute('data-theme') || 'light'}>
                    <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-hidden />
                    <div role="dialog" aria-modal="true" aria-label="Filter" className="relative h-[calc(100%-150px)] flex flex-col bg-surface-1 rounded-t-[20px] overflow-hidden">
                        <div className="shrink-0 flex items-center justify-between pl-4 pr-1.5 pt-2.5 pb-1.5 border-b border-adm-line-2">
                            <span className="font-serif text-[24px] font-bold">Filter</span>
                            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="grid place-items-center w-[44px] h-[44px] text-text-subtle"><X size={20} /></button>
                        </div>
                        <div className="flex-1 min-h-0 overflow-y-auto pb-4">{children}</div>
                        <div className="shrink-0 flex gap-2 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-adm-line-2">
                            <button type="button" onClick={onClear} className="flex-1 h-[44px] rounded-[10px] border border-adm-line-2 bg-surface-1 text-[15px] font-semibold">Clear</button>
                            <button type="button" onClick={() => setOpen(false)} className="flex-[1.8] h-[44px] rounded-[10px] bg-lilac text-white text-[15px] font-semibold">Show {count} {count === 1 ? noun[0] : noun[1]}</button>
                        </div>
                    </div>
                </div>,
                (ref.current?.closest('.admin-shell') as HTMLElement | null) || document.body,
            )}
        </>
    );
};

/** a list's pick-one field inside the sheet (e.g. the service): the phone's own menu */
export const PhoneSelect: React.FC<{ value: string; onChange: (v: string) => void; options: [string, string][] }> = ({ value, onChange, options }) => (
    <div className="relative w-full">
        <select value={value} onChange={(e) => onChange(e.target.value)}
            className="w-full h-[44px] appearance-none pl-3 pr-9 rounded-[10px] border border-adm-line-2 bg-surface-1 text-[16px] text-text-light">
            {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-subtle" />
    </div>
);

/** a phone list's one row of controls (the board 'Admin on mobile', compact): the tabs (or what
 *  the list is, e.g. the month), then Search and Filter as icons at the right. Search opens a
 *  field under the row, and stays open while something is typed. */
export const PhoneToolbar: React.FC<{
    children: React.ReactNode;
    search?: { value: string; onChange: (v: string) => void; placeholder: string };
    filter?: React.ReactNode;
    className?: string;
}> = ({ children, search, filter, className = '' }) => {
    const [open, setOpen] = useState(false);
    const shown = open || !!search?.value;
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => { if (open) input.current?.focus(); }, [open]);
    return (
        <div className={`sm:hidden bg-surface-1 border-b border-adm-line ${className}`}>
            <div className="flex items-center gap-2 pl-4 pr-1.5">
                <div className="min-w-0 flex-1 flex items-center">{children}</div>
                {search && (
                    <button type="button" onClick={() => setOpen((o) => !o)} aria-label="Search" aria-expanded={shown}
                        className={`shrink-0 grid place-items-center w-[44px] h-[44px] rounded-[10px] active:bg-adm-hover ${search.value ? 'text-lilac' : 'text-text-light'}`}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14" /><path d="M16 16l4 4" /></svg>
                    </button>
                )}
                {filter}
            </div>
            {search && shown && (
                <div className="flex items-center gap-2 px-4 pb-2.5">
                    <input ref={input} type="search" value={search.value} onChange={(e) => search.onChange(e.target.value)} placeholder={search.placeholder}
                        className="min-w-0 flex-1 h-[44px] px-3 rounded-[10px] border border-adm-line-2 bg-bg-dark text-[16px] text-text-light focus:border-lilac focus:outline-none" />
                    <button type="button" onClick={() => { search.onChange(''); setOpen(false); }} className="shrink-0 h-[44px] px-1.5 text-[15px] font-semibold text-lilac">Cancel</button>
                </div>
            )}
        </div>
    );
};
