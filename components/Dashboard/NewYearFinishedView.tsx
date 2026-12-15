import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Download, PenLine, ImagePlus, Loader2 } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Button from './ui/Button';
import { drawPages, downloadPdf, compressPhoto, photoFrom } from './lib/newYearReading';
import { getNewYearPhoto, saveNewYearPhoto, type Booking } from '../../services/booking';

// A sent New Year reading, as the client got it: the 6 pages drawn again from what was saved
// with the booking (the name, the 8 paragraphs and the cards photo, read once on opening),
// read-only. Download PDF makes the same file again; Edit reading opens the maker (that
// doesn't change when it was sent). A reading sent before photos were kept has none: its
// last page is without it, and Add photo saves one.

const token = () => localStorage.getItem('authToken') || undefined;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const SMALL = 'text-[13px] text-text-subtle';

interface Props {
    booking: Booking;
    showToast: (message: string, type: 'success' | 'error') => void;
    onBack: () => void;
    backLabel: string; // the screen it was opened from
    onEdit: () => void;
}

const NewYearFinishedView: React.FC<Props> = ({ booking, showToast, onBack, backLabel, onEdit }) => {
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

    return (
        <div className="pt-20 lg:pt-8 px-4 md:px-8 pb-10">
            <button type="button" onClick={onBack} className="-ml-1 mb-1 inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[13.5px] font-semibold text-text-subtle hover:text-lilac transition-colors">
                <ChevronLeft size={16} />Back to {backLabel}
            </button>
            <PageHeader title="New Year reading" note="The reading as it was sent, drawn again from what was saved with the booking. Download PDF makes the same file. Edit reading opens the maker; it stays marked sent.">
                <Button variant="ghost" onClick={onEdit}><PenLine size={15} />Edit reading</Button>
                <Button onClick={download} disabled={!ready || busy}>
                    {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}{busy ? 'Making the PDF…' : 'Download PDF'}
                </Button>
            </PageHeader>
            <p className={`mt-1 ${SMALL}`}>{[name, booking.ref, sent].filter(Boolean).join(' · ')}</p>

            {photo === null && (
                <p className="mt-4 rounded-lg bg-lilac/[0.06] px-3 py-2.5 text-[13.5px] text-text-light flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-1">Cards photo wasn’t saved for this one, so the last page is without it.</span>
                    <button type="button" onClick={() => fileRef.current?.click()} disabled={adding}
                        className="inline-flex items-center gap-1.5 font-semibold text-lilac hover:underline disabled:opacity-50">
                        {adding ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}{adding ? 'Saving…' : 'Add photo'}
                    </button>
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => addPhoto(e.target.files?.[0])} />
                </p>
            )}
            {failed && <p className={`mt-4 ${SMALL}`}>The pages couldn’t be drawn. Reload the page to try again.</p>}

            <ol className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-8 max-w-[1040px] mx-auto">
                {Array.from({ length: 6 }, (_, k) => (
                    <li key={k} className="flex flex-col items-center gap-2">
                        <div className="relative w-full max-w-[480px] aspect-[9/16] rounded overflow-hidden bg-adm-hover shadow-[0_10px_30px_rgba(37,27,58,0.22)]">
                            <div ref={(el) => { boxes.current[k] = el; }} role="img" aria-label={`Page ${k + 1} of 6`} className="absolute inset-0" />
                            {!ready && !failed && <span className="absolute inset-0 animate-pulse bg-lilac/[0.06]" aria-hidden />}
                        </div>
                        <span className={SMALL}>Page {k + 1} of 6</span>
                    </li>
                ))}
            </ol>
        </div>
    );
};

export default NewYearFinishedView;
