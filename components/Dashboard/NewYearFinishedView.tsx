import React, { useEffect, useRef, useState } from 'react';
import { sayDate } from './lib/format';
import { createPortal } from 'react-dom';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { drawPages, downloadPdf, compressPhoto, photoFrom } from './lib/newYearReading';
import { getNewYearPhoto, saveNewYearPhoto, type Booking } from '../../services/booking';

// A sent New Year reading, as the client got it: the 6 pages drawn again from what was saved
// with the booking (the name, the 8 paragraphs and the cards photo, read once on opening),
// read-only. Download PDF makes the same file again; Edit reading opens the maker (that
// doesn't change when it was sent). A reading sent before photos were kept has none: its
// last page is without it, and Add photo saves one.

const token = () => localStorage.getItem('authToken') || undefined;
const when = (iso: string) => sayDate(new Date(iso), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

interface Props {
    booking: Booking;
    showToast: (message: string, type: 'success' | 'error') => void;
    onBack: () => void;
    onEdit: () => void;
    startPage?: number; // opens scrolled to this page (0-5)
}

const NewYearFinishedView: React.FC<Props> = ({ booking, showToast, onBack, onEdit, startPage = 0 }) => {
    const r = booking.newYearReading;
    const name = ((r?.name || '').trim() || (booking.name || '').trim());
    const texts = r?.texts || [];
    // undefined: still loading; null: none saved
    const [photo, setPhoto] = useState<HTMLImageElement | null | undefined>(undefined);
    const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const boxes = useRef<(HTMLDivElement | null)[]>([]);
    const jumped = useRef(false);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let off = false;
        getNewYearPhoto(booking.id, token()).then((b64) => (b64 ? photoFrom(b64) : null))
            .then((i) => { if (!off) setPhoto(i); })
            .catch(() => { if (!off) setPhoto(null); });
        return () => { off = true; };
    }, [booking.id]);

    useEffect(() => {
        if (photo === undefined) return;
        let off = false;
        drawPages({ name: name || ' ', texts: texts.map((x) => x.trim() || ' '), photo })
            .then((c) => { if (!off) setPages(c); })
            .catch(() => { if (!off) setFailed(true); });
        return () => { off = true; };
        // (drawn again when an edit made in the maker comes back saved)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [photo, name, JSON.stringify(texts)]);

    // each page's canvas goes in its own frame
    useEffect(() => {
        pages.forEach((c, k) => {
            const box = boxes.current[k];
            if (!box) return;
            c.className = 'w-full h-auto block';
            box.replaceChildren(c);
        });
        // opened from a page's thumbnail: there, once the pages are in
        if (pages.length === 6 && startPage > 0 && !jumped.current) {
            jumped.current = true;
            boxes.current[startPage]?.parentElement?.scrollIntoView({ block: 'start' });
        }
    }, [pages]);

    const download = async () => {
        setBusy(true);
        try { await downloadPdf({ name, texts, photo: photo || null }); }
        catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };

    const addPhoto = (f: File | undefined) => {
        if (!f) return;
        const i = new Image();
        i.onload = async () => {
            setAdding(true);
            try {
                await saveNewYearPhoto(booking.id, await compressPhoto(i), token());
                setPhoto(i);
                showToast('Cards photo saved with this reading.', 'success');
            } catch { showToast('The photo couldn’t be saved. Try again.', 'error'); }
            setAdding(false);
        };
        i.onerror = () => showToast('That photo couldn’t be opened. Try a JPG or PNG.', 'error');
        i.src = URL.createObjectURL(f);
    };

    const sent = r?.sentAt ? `Sent ${when(r.sentAt)}` : 'Marked done';
    const ready = pages.length === 6;

    // Escape closes
    const closeRef = useRef(onBack);
    closeRef.current = onBack;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []);
    // which page is on screen, for the "3 / 6" in the bar
    const scroller = useRef<HTMLDivElement>(null);
    const [at, setAt] = useState(1);
    const onScroll = () => {
        const box = scroller.current;
        if (!box) return;
        const mid = box.getBoundingClientRect().top + box.clientHeight / 2;
        let k = 1;
        boxes.current.forEach((el, i) => { if (el && el.getBoundingClientRect().top < mid) k = i + 1; });
        setAt(k);
    };
    const theme = document.querySelector('.admin-shell[data-theme]')?.getAttribute('data-theme') || 'light';
    const barBtn = 'inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg border border-[#DCD5E6] bg-white text-[13px] max-sm:text-[12px] font-semibold text-[#1F1A2B] whitespace-nowrap hover:bg-[#F4F0F8] transition-colors disabled:opacity-50';

    // like opening a PDF: the pages one under another on a dark backdrop, scrolled through;
    // a slim bar on top with who it's for, the page you're on, Edit, Download and Close
    return createPortal(
        <div className="admin-shell fixed inset-0 z-[90] flex flex-col font-sans text-white" data-theme={theme} role="dialog" aria-modal="true" aria-label={`New Year Reading for ${name}`}>
            <div className="absolute inset-0 bg-[#3A3446]" onClick={onBack} aria-hidden />
            <header className="relative shrink-0 flex items-center justify-between gap-3 px-[18px] py-3 bg-[#2B2636]">
                <div className="min-w-0">
                    <h2 className="truncate text-[14px] max-sm:text-[13px] font-semibold text-white">{name}</h2>
                    <span className="block truncate text-[12.5px] max-sm:text-[12px] text-[#BDB4C9]">{sent}</span>
                </div>
                <span className="absolute left-1/2 -translate-x-1/2 text-[13px] max-sm:text-[12px] text-[#BDB4C9] tabular-nums">{at} / 6</span>
                <div className="shrink-0 flex items-center gap-2.5">
                    <button type="button" onClick={onEdit} className={barBtn}>Edit reading</button>
                    <button type="button" onClick={download} disabled={!ready || busy} className={barBtn}>
                        {busy && <Loader2 size={14} className="animate-spin" />}{busy ? 'Making…' : 'Download PDF'}
                    </button>
                    <button type="button" onClick={onBack} aria-label="Close" title="Close" className="grid place-items-center w-8 h-8 rounded-lg border border-[#DCD5E6] bg-white text-[#1F1A2B] hover:bg-[#F4F0F8]"><X size={17} /></button>
                </div>
            </header>
            <div ref={scroller} onScroll={onScroll} className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain" data-lenis-prevent onClick={(e) => { if (e.target === e.currentTarget) onBack(); }}>
                {photo === null && (
                    <p className="mx-auto mt-5 w-[min(92vw,560px)] rounded-lg bg-white/10 px-3.5 py-2.5 text-[13.5px] max-sm:text-[12.5px] text-white/85 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="min-w-0 flex-1">The cards photo wasn’t saved for this one, so the last page is without it.</span>
                        <button type="button" onClick={() => fileRef.current?.click()} disabled={adding}
                            className="inline-flex items-center gap-1.5 font-semibold text-white hover:underline disabled:opacity-50">
                            {adding ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}{adding ? 'Saving…' : 'Add photo'}
                        </button>
                        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => addPhoto(e.target.files?.[0])} />
                    </p>
                )}
                {failed && <p className="mt-5 text-center text-[13.5px] max-sm:text-[12.5px] text-white/70">The pages couldn’t be drawn. Close and open it again to retry.</p>}
                <ol className="flex flex-col items-center gap-6 py-6 sm:py-8" onClick={(e) => { if (e.target === e.currentTarget) onBack(); }}>
                    {Array.from({ length: 6 }, (_, k) => (
                        <li key={k} className="relative w-[min(92vw,560px)] aspect-[9/16] rounded-[3px] overflow-hidden bg-white/5 shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
                            <div ref={(el) => { boxes.current[k] = el; }} role="img" aria-label={`Page ${k + 1} of 6`} className="absolute inset-0" />
                            {!ready && !failed && <span className="absolute inset-0 animate-pulse bg-white/[0.06]" aria-hidden />}
                        </li>
                    ))}
                </ol>
            </div>
        </div>,
        document.body,
    );
};

export default NewYearFinishedView;
