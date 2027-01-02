import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// Phone or not (below Tailwind's sm, 640px), kept up to date when the window changes.
const PHONE_Q = '(max-width: 639px)';
export const usePhone = () => {
    const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(PHONE_Q).matches);
    useEffect(() => {
        const m = window.matchMedia(PHONE_Q);
        const on = () => setPhone(m.matches);
        on();
        m.addEventListener('change', on);
        return () => m.removeEventListener('change', on);
    }, []);
    return phone;
};

// On a phone the page's name and its buttons (+) sit in the dark bar at the top, beside the bell
// (the board 'Admin on mobile', compact: "One bar on top"). Renders nothing on bigger screens.
export const PhoneBar: React.FC<{ title: React.ReactNode; children?: React.ReactNode }> = ({ title, children }) => {
    const phone = usePhone();
    const [slots, setSlots] = useState<{ t: HTMLElement | null; a: HTMLElement | null }>({ t: null, a: null });
    useEffect(() => {
        if (phone) setSlots({ t: document.getElementById('phone-bar-title'), a: document.getElementById('phone-bar-actions') });
    }, [phone]);
    if (!phone || !slots.t) return null;
    return (
        <>
            {createPortal(<span className="block truncate">{title}</span>, slots.t)}
            {children && slots.a && createPortal(children, slots.a)}
        </>
    );
};

// A plain white icon button for the dark bar: no box, 44px to tap.
export const BAR_BTN = 'grid place-items-center w-[44px] h-[44px] shrink-0 rounded-[10px] text-white/85 hover:text-white active:bg-white/10 transition-colors';

// A group's band in a phone list (edge to edge, "Due today 3"), a little taller than the board's.
export const PHONE_BAND = 'block px-4 py-[5px] bg-adm-hover text-[13.5px] max-sm:text-[12.5px] font-bold text-text-light';
// A phone list row: two lines, about 64px, edge to edge.
export const PHONE_ROW = 'flex items-center gap-3 min-h-[56px] px-4 py-[7px]';
