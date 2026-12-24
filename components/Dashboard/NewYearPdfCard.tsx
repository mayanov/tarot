import React, { useEffect, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { drawPages, YEAR } from './lib/newYearReading';
import type { Booking } from '../../services/booking';

// In a booking's popup, a finished New Year reading shown as the PDF it is: the cover as a
// small thumbnail, "6 pages · Sent 24 Dec", and View PDF, which opens the pages to scroll
// through. The cover is drawn from what was saved (it needs no photo, so nothing is fetched).
const NewYearPdfCard: React.FC<{ booking: Booking; sentNote: string; onView: () => void }> = ({ booking, sentNote, onView }) => {
    const r = booking.newYearReading;
    const box = useRef<HTMLButtonElement>(null);
    const [drawn, setDrawn] = useState(false);
    useEffect(() => {
        let off = false;
        const name = ((r?.name || '').trim() || (booking.name || '').trim()) || ' ';
        drawPages({ name, texts: (r?.texts || []).map((x) => x.trim() || ' '), photo: null })
            .then((pages) => {
                const c = pages[0];
                if (off || !c || !box.current) return;
                c.className = 'absolute inset-0 w-full h-full';
                box.current.replaceChildren(c);
                setDrawn(true);
            })
            .catch(() => { /* the card still works without its thumbnail */ });
        return () => { off = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [booking.id]);

    return (
        <div className="rounded-[14px] border border-adm-line-2 p-3 flex items-center gap-4">
            <button ref={box} type="button" onClick={onView} aria-label="View the PDF"
                className={`relative shrink-0 w-[60px] aspect-[9/16] rounded-[3px] overflow-hidden shadow-[0_3px_10px_rgba(31,26,43,0.22)] hover:-translate-y-0.5 transition-transform ${drawn ? '' : 'bg-lilac/15 animate-pulse'}`} />
            <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-text-light truncate">{booking.newYearReading?.name?.trim() || booking.name} · {YEAR} reading</div>
                <div className="mt-0.5 text-[13px] text-text-subtle">PDF, 6 pages{sentNote ? ` · ${sentNote}` : ''}</div>
            </div>
            <button type="button" onClick={onView}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg text-[13.5px] font-semibold whitespace-nowrap border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover transition-colors">
                <Eye size={15} />View PDF
            </button>
        </div>
    );
};

export default NewYearPdfCard;
