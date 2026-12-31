import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// A suggestions list under a field, floating over everything (as a dropdown does): it
// doesn't make its popup taller and isn't cut off at the popup's edge. Placed on the
// popup's own layer (the closest .admin-shell, which carries the theme), at the field's
// position, and above the field when there's no room below.
export const FloatingList: React.FC<{ anchor: React.RefObject<HTMLElement | null>; maxHeight?: number; /** at least this wide (px), for a small button */ minWidth?: number; id?: string; className?: string; children: React.ReactNode }> = ({ anchor, maxHeight = 288, minWidth = 0, id, className = '', children }) => {
    const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
    useLayoutEffect(() => {
        const place = () => {
            const el = anchor.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            const up = window.innerHeight - r.bottom < Math.min(maxHeight, 200) + 12 && r.top > window.innerHeight - r.bottom;
            setPos({ top: up ? r.top - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, minWidth) - 8)), width: Math.max(r.width, minWidth), up });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
    }, [anchor, maxHeight, minWidth]);
    const host = (anchor.current?.closest('.admin-shell') as HTMLElement | null) || document.body;
    if (!pos) return null;
    return createPortal(
        <ul id={id} role="listbox" style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight, transform: pos.up ? 'translateY(-100%)' : undefined }}
            className={`fixed z-[130] overflow-y-auto rounded-lg border border-adm-line-2 bg-surface-1 shadow-xl py-1 ${className}`}>
            {children}
        </ul>,
        host,
    );
};

export default FloatingList;
