import React, { useEffect, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { drawPages, YEAR } from './lib/newYearReading';
import type { Booking } from '../../services/booking';

// In a booking's popup, a New Year reading whose 8 paragraphs are written: one card, the cover
// as a small thumbnail, "Lestari · 2027 reading", "PDF, 6 pages · Sent 24 Dec" (or "Not sent
// yet") and one button: View PDF (sent: the pages, big, to scroll through) or Check and send
// (written, not sent yet: the maker's Reading step). The cover needs no photo: nothing is fetched.
const NewYearPdfCard: React.FC<{
    booking: Booking;
    sent: boolean;
    onOpen: () => void; // sent: the pages; not sent: the maker
}> = ({ booking, sent, onOpen }) => {
    const r = booking.newYearReading;
    const name = ((r?.name || '').trim() || (booking.name || '').trim());
    const box = useRef<HTMLButtonElement>(null);
    const [drawn, setDrawn] = useState(false);
    useEffect(() => {
        let off = false;
        drawPages({ name: name || ' ', texts: (r?.texts || []).map((x) => x.trim() || ' '), photo: null })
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
    }, [booking.id, name]);
    const sentNote = r?.sentAt ? `Sent ${new Date(r.sentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}` : sent ? 'Done' : 'Not sent yet';
    const btn = 'shrink-0 inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg text-[13.5px] font-semibold whitespace-nowrap transition-colors';

    return (
        <div className="rounded-[14px] border border-adm-line-2 p-3 flex items-center gap-4">
            <button ref={box} type="button" onClick={onOpen} aria-label={sent ? 'View the PDF' : 'Check and send'}
                className={`relative shrink-0 w-[60px] aspect-[9/16] rounded-[3px] overflow-hidden shadow-[0_3px_10px_rgba(31,26,43,0.22)] hover:-translate-y-0.5 transition-transform ${drawn ? '' : 'bg-lilac/15 animate-pulse'}`} />
            <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-text-light truncate">{name} · {YEAR} reading</div>
                <div className="mt-0.5 text-[13px] text-text-subtle">PDF, 6 pages · {sentNote}</div>
            </div>
            {sent ? (
                <button type="button" onClick={onOpen} className={`${btn} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`}><Eye size={15} />View PDF</button>
            ) : (
                <button type="button" onClick={onOpen} className={`${btn} bg-lilac text-white hover:bg-lilac/90`}>Check and send</button>
            )}
        </div>
    );
};

export default NewYearPdfCard;
