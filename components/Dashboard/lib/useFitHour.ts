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
            // where the calendar starts and ends inside the scrolling page (not on screen)
            const top = el.getBoundingClientRect().top - (isDoc ? 0 : box.top) + scroller.scrollTop;
            const bottom = top + el.offsetHeight;
            // the room left under it to the page's end (its panel's padding, the page's):
            // kept, but no more than 120px, so a long list beside or below it doesn't shrink it
            // (measured to the end of the page's content, not the scroll height, which is never
            // less than the screen and so would count the empty space too)
            const page = scroller.firstElementChild as HTMLElement | null;
            const end = page ? page.getBoundingClientRect().bottom - (isDoc ? 0 : box.top) + scroller.scrollTop : scroller.scrollHeight;
            const below = Math.min(120, Math.max(0, end - bottom));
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
