import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { drawPages, downloadPdf, photoFrom } from './lib/newYearReading';
import { getNewYearPhoto, type Booking } from '../../services/booking';

// In a booking's popup, a New Year reading whose 8 paragraphs are written, as the board
// "Booking detail, PDF ready": the 6 real pages, small, in a row.
//   sent:  a box "Reading": click a page and it opens big at that page; Open reading, Download PDF
//   ready (written, not sent yet): the Next step box, "Check the reading and send it": the
//          same pages; Check and send (opens the maker's Reading step), Download PDF
const PAGE_NAMES = ['Cover', 'General overview', 'My love life', 'My career', 'Money and luck', 'Your cards'];
const token = () => localStorage.getItem('authToken') || undefined;

const NewYearPdfCard: React.FC<{
    booking: Booking;
    sent: boolean;
    onOpen: (page: number) => void; // sent: the pages, at this page; ready: the maker
    onSend: () => void; // ready: Check and send
    onError: (msg: string) => void;
}> = ({ booking, sent, onOpen, onSend, onError }) => {
    const r = booking.newYearReading;
    const name = ((r?.name || '').trim() || (booking.name || '').trim()) || ' ';
    const texts = (r?.texts || []).map((x) => x.trim() || ' ');
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
    const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
    const [busy, setBusy] = useState(false);
    const boxes = useRef<(HTMLButtonElement | null)[]>([]);

    useEffect(() => {
        let off = false;
        (async () => {
            const p = await getNewYearPhoto(booking.id, token()).then((b64) => (b64 ? photoFrom(b64) : null)).catch(() => null);
            if (off) return;
            setPhoto(p);
            const c = await drawPages({ name, texts, photo: p });
            if (!off) setPages(c);
        })().catch(() => { /* the boxes stay plain; the buttons still work */ });
        return () => { off = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [booking.id, JSON.stringify(texts), name]);
    useEffect(() => {
        pages.forEach((c, k) => {
            const el = boxes.current[k];
            if (!el) return;
            c.className = 'block w-full h-full';
            el.replaceChildren(c);
        });
    }, [pages]);

    const download = async () => {
        setBusy(true);
        try { await downloadPdf({ name, texts, photo }); }
        catch (e) { onError(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.'); }
        setBusy(false);
    };

    const btn = 'w-full inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors disabled:opacity-50';
    const outline = `${btn} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`;
    const primary = `${btn} border border-lilac bg-lilac text-white hover:bg-lilac/90`;

    return (
        <div className="rounded-[14px] border border-adm-line-2 px-[18px] pt-3.5 pb-4">
            <div className="mb-2 text-[12px] font-semibold text-text-subtle">{sent ? 'Reading' : 'Next step'}</div>
            {!sent && <div className="mb-3 text-[16px] font-semibold text-text-light">Check the reading and send it</div>}
            <div className="flex justify-between gap-2">
                {PAGE_NAMES.map((t, k) => (
                    <button key={k} ref={(el) => { boxes.current[k] = el; }} type="button" onClick={() => onOpen(k)} aria-label={`Open ${t}`} title={t}
                        className={`flex-1 max-w-[92px] aspect-[92/164] rounded-md overflow-hidden ring-1 ring-adm-line-2 shadow-[0_3px_8px_rgba(31,26,43,0.12)] hover:-translate-y-0.5 transition-transform ${pages.length ? '' : 'bg-lilac/10 animate-pulse'}`} />
                ))}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3.5">
                {sent ? <button type="button" onClick={() => onOpen(0)} className={outline}>Open reading</button>
                    : <button type="button" onClick={onSend} className={primary}>Check and send</button>}
                <button type="button" onClick={download} disabled={busy} className={outline}>{busy && <Loader2 size={14} className="animate-spin" />}{busy ? 'Making…' : 'Download PDF'}</button>
            </div>
        </div>
    );
};

export default NewYearPdfCard;
