import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import FloatingList from './FloatingList';

// The admin's one dropdown (the board "Dates, colours, table text, dropdowns, adding and
// labels"), in place of the computer's own list: a white field 32px tall (44px on a phone) and
// a menu that floats over the popup, the chosen one bold with a tick. The arrows, Enter,
// Escape and typing a first letter work as they do in the computer's own.
export type DropOption = { value: string; label: string; /** a dot in this colour before it */ dot?: string; disabled?: boolean };

/** a form's field: 32px tall, 44px on a phone */
export const FIELD_BOX = 'w-full h-[32px] rounded-[8px] border border-adm-line-2 bg-surface-1 px-[11px] text-[14px] text-text-light placeholder:text-text-subtle focus:border-lilac focus:outline-none max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px]';

export const Dropdown: React.FC<{
    value: string;
    options: DropOption[];
    onChange: (v: string) => void;
    /** what it's for, for screen readers */
    label: string;
    placeholder?: string;
    className?: string;
    /** drawn in place of the field (the coloured status button) */
    trigger?: React.ReactNode;
    triggerClassName?: string;
    triggerStyle?: React.CSSProperties;
    /** a menu at least this wide (px) */
    minWidth?: number;
}> = ({ value, options, onChange, label, placeholder = 'Choose', className = '', trigger, triggerClassName = '', triggerStyle, minWidth }) => {
    const [open, setOpen] = useState(false);
    const [at, setAt] = useState(-1);
    const btn = useRef<HTMLButtonElement>(null);
    const id = useId();
    const now = options.find((o) => o.value === value);
    const show = () => { setAt(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
    const pick = (o?: DropOption) => { if (!o || o.disabled) return; setOpen(false); btn.current?.focus(); if (o.value !== value) onChange(o.value); };
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!btn.current?.contains(t) && !document.getElementById(id)?.contains(t)) setOpen(false);
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [open, id]);
    useEffect(() => { if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [open, at, id]);
    const step = (from: number, by: number) => {
        for (let i = from + by; i >= 0 && i < options.length; i += by) if (!options[i].disabled) return i;
        return from;
    };
    const onKey = (e: React.KeyboardEvent) => {
        if (!open) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        else if (e.key === 'Tab') setOpen(false);
        else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => step(i, 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => step(i, -1)); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(options[at]); }
        else if (e.key.length === 1) {
            const i = [...options.keys()].map((k) => (k + at + 1) % options.length)
                .find((k) => !options[k].disabled && options[k].label.toLowerCase().startsWith(e.key.toLowerCase()));
            if (i !== undefined) setAt(i);
        }
    };
    return (
        <>
            <button ref={btn} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
                aria-activedescendant={open ? `${id}-${at}` : undefined} aria-label={`${label}: ${now?.label || placeholder}`}
                onClick={(e) => { e.stopPropagation(); if (open) setOpen(false); else show(); }} onKeyDown={onKey} style={triggerStyle}
                className={trigger ? triggerClassName : `${FIELD_BOX} flex items-center justify-between gap-2 text-left whitespace-nowrap ${open ? '!border-lilac' : ''} ${now ? '' : '!text-text-subtle'} ${className}`}>
                {trigger || <><span className="min-w-0 truncate">{now?.label || placeholder}</span><ChevronDown size={15} className="shrink-0 text-text-subtle" /></>}
            </button>
            {open && (
                <FloatingList anchor={btn} id={id} minWidth={minWidth} className="!rounded-[10px] !p-[5px]">
                    {options.map((o, i) => (
                        <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled}
                            onMouseEnter={() => setAt(i)} onClick={(e) => { e.stopPropagation(); pick(o); }}
                            className={`flex items-center justify-between gap-2 min-h-[34px] max-sm:min-h-[36px] px-[10px] rounded-[6px] text-[14px] max-sm:text-[14px] font-sans ${o.disabled ? 'text-text-subtle cursor-default' : 'text-text-light cursor-pointer'} ${o.value === value ? 'font-semibold' : 'font-normal'} ${(at === i && !o.disabled) || o.value === value ? 'bg-adm-hover' : ''}`}>
                            <span className="min-w-0 flex items-center gap-2">{o.dot && <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: o.dot }} />}<span className="truncate">{o.label}</span></span>
                            {o.value === value && <Check size={15} className="shrink-0 text-lilac" />}
                        </li>
                    ))}
                </FloatingList>
            )}
        </>
    );
};

export default Dropdown;
