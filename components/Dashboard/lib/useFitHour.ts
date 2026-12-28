import { useLayoutEffect, useState } from 'react';

// The height of an hour on a day calendar (Today, Schedule), so the hours shown fill the
// screen down to its bottom edge: taller on a tall screen, shorter on a laptop, never
// below `min` or above `max`. On a phone (narrower than `fromWidth`) the calendar keeps
// `fallback`, since it sits under other things there and scrolls with the page.
//
//   const [ref, room] = useFitRoom();
//   const hourPx = fitHour(room, 10, 52);
//   <div ref={ref} style={{ height: 10 * hourPx }}>…</div>

/** px per hour: the room shared out over the hours, or the fallback (no room measured, a phone) */
export const fitHour = (room: number | null, hours: number, fallback: number, min = 36, max = 140) =>
    room == null || hours <= 0 ? fallback : Math.floor(Math.min(max, Math.max(min, room / hours)));

// the page that scrolls: the admin's <main> (a box that only scrolls sideways, like the
// week's, doesn't count), or the window
const scrollerOf = (el: HTMLElement): HTMLElement => el.closest('main') || document.documentElement;

/** the height free for a calendar, from its top to the bottom of the screen (null on a phone) */
export function useFitRoom(fromWidth = 1024) {
    const [el, setEl] = useState<HTMLElement | null>(null);
    const [room, setRoom] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (!el) return;
        const scroller = scrollerOf(el);
        const fit = () => {
            if (window.innerWidth < fromWidth || !el.isConnected) { setRoom(null); return; }
            const box = scroller.getBoundingClientRect();
            const isDoc = scroller === document.documentElement;
            // where the calendar starts inside the scrolling page (not on screen)
            const top = el.getBoundingClientRect().top - (isDoc ? 0 : box.top) + scroller.scrollTop;
            // the room kept under it: only its parents' own bottom padding, borders and
            // margins up to the page (not the page's empty space, which would be counted
            // too, since the page is at least as tall as the screen)
            let below = 0;
            const page = scroller.firstElementChild;
            for (let p = el.parentElement; p && p !== scroller; p = p.parentElement) {
                const cs = getComputedStyle(p);
                below += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0)
                    + (p === page ? 0 : parseFloat(cs.marginBottom) || 0);
            }
            // and what comes after the page in the scroller: the room kept for the phone's bottom bar
            for (let n = page?.nextElementSibling; n; n = n.nextElementSibling) below += (n as HTMLElement).offsetHeight || 0;
            const next = Math.floor((isDoc ? window.innerHeight : scroller.clientHeight) - top - below);
            setRoom((cur) => (cur != null && Math.abs(cur - next) < 2 ? cur : next));
        };
        fit();
        window.addEventListener('resize', fit);
        // things above it appearing or going (a notice, a loaded list) move it down or up
        const ro = new ResizeObserver(fit);
        if (scroller.firstElementChild) ro.observe(scroller.firstElementChild);
        return () => { window.removeEventListener('resize', fit); ro.disconnect(); };
    }, [el, fromWidth]);
    return [setEl, room] as const;
}
