import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

// A table row's "⋯": the row's other actions in a short menu (the row's one button is the
// next step). The menu is placed on the page, not inside the table, so the table's rounded
// edge never cuts it off; it closes on a pick, a click outside, Escape or scrolling.
export interface RowMenuItem {
    label: React.ReactNode;
    icon?: React.ReactNode;
    /** a quiet word on the right (e.g. "Sent 19 Dec") */
    hint?: React.ReactNode;
    onSelect?: () => void;
    href?: string;
    /** a line above this one */
    divider?: boolean;
    disabled?: boolean;
}

// trigger: a small text link to open it in place of the ⋯ button (e.g. "+ Add")
export const RowMenu: React.FC<{ items: RowMenuItem[]; label?: string; trigger?: React.ReactNode; phoneBare?: boolean }> = ({ items, label = 'More actions', trigger, phoneBare = false }) => {
    const [pos, setPos] = useState<{ top: number; right: number; up: boolean } | null>(null);
    const btn = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!pos) return;
        const close = () => setPos(null);
        const onDown = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', close);
        window.addEventListener('scroll', close, true);
        return () => {
            document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true);
        };
    }, [pos]);
    const toggle = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (pos) { setPos(null); return; }
        const r = btn.current!.getBoundingClientRect();
        const up = r.bottom + items.length * 36 + 24 > window.innerHeight;
        setPos({ top: up ? r.top - 4 : r.bottom + 4, right: Math.max(8, window.innerWidth - r.right), up });
    };
    const row = 'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-left text-[14px] max-sm:text-[13px] text-text-light hover:bg-adm-hover disabled:opacity-45 disabled:hover:bg-transparent';
    return (
        <>
            {trigger ? (
                <button ref={btn} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={!!pos}
                    className="inline-flex items-center gap-1 text-[13px] max-sm:text-[12px] font-semibold text-lilac hover:underline">{trigger}</button>
            ) : <button ref={btn} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={!!pos} aria-label={label} title={label}
                className={`inline-flex items-center justify-center h-[32px] w-[32px] shrink-0 rounded-[8px] border bg-surface-1 transition-colors max-sm:h-[36px] max-sm:w-[36px] max-sm:rounded-[10px] ${phoneBare ? 'max-sm:!border-transparent max-sm:!bg-transparent' : ''} ${pos ? 'border-lilac text-text-light' : 'border-adm-line-2 text-text-subtle hover:bg-adm-hover hover:text-text-light'}`}>
                <MoreHorizontal size={16} className={phoneBare ? 'max-sm:w-[22px] max-sm:h-[22px]' : ''} />
            </button>}
            {pos && (
                <div ref={menu} role="menu" onClick={(e) => e.stopPropagation()}
                    className="fixed z-[120] w-60 rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-1.5"
                    style={{ top: pos.top, right: pos.right, transform: pos.up ? 'translateY(-100%)' : undefined }}>
                    {items.map((it, i) => {
                        const inner = <>
                            {it.icon && <span className="w-4 shrink-0 grid place-items-center text-text-subtle">{it.icon}</span>}
                            <span className="flex-1 min-w-0 truncate">{it.label}</span>
                            {it.hint && <span className="shrink-0 text-[12px] text-text-subtle">{it.hint}</span>}
                        </>;
                        return (
                            <React.Fragment key={i}>
                                {it.divider && <div className="my-1 border-t border-adm-line" />}
                                {it.href
                                    ? <a role="menuitem" href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => setPos(null)} className={row}>{inner}</a>
                                    : <button role="menuitem" type="button" disabled={it.disabled} onClick={() => { setPos(null); it.onSelect?.(); }} className={row}>{inner}</button>}
                            </React.Fragment>
                        );
                    })}
                </div>
            )}
        </>
    );
};

export default RowMenu;
