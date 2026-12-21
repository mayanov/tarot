import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, ImagePlus, Download, Loader2, RotateCcw, Check, Undo2, Mail } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import RowMenu from './ui/RowMenu';
import { waNumberOf } from './WaConfirmButton';
import { emailOf } from './lib/format';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import { parseMessage, writeOut, drawPages, downloadPdf, compressPhoto, photoFrom, YEAR } from './lib/newYearReading';
import { saveNewYearReading, setBookingStatus, saveNewYearPhoto, getNewYearPhoto, deleteNewYearPhoto, type Booking } from '../../services/booking';

// New Year reading, made from its booking (Orders, Today or the booking's details open it):
// the client's name, then the 8 parts, each one a labelled row (the part's title, your short
// points, and, once written, the paragraph you can still change). The pages preview beside it
// and Download PDF binds them; then Mark as sent finishes the booking. The name, points and
// paragraphs are saved on the booking a moment after typing stops; the cards photo is made
// small and saved apart from it (so a sent reading can be shown again); the PDF is never saved. Pasting a whole message (Name, then 1-8) into any box fills every box.

// (before the maker belonged to a booking, a draft was kept in this browser: it can be used
// once for a booking, see `local` below)
const KEEP = 'mt:new-year-reading:v2';
const OLD_KEEP = 'mt:new-year-reading';
const EMPTY8 = () => Array.from({ length: 8 }, () => '');

const GROUPS: { title: string; parts: { label: string; hint: string }[] }[] = [
    { title: 'Looking back & ahead', parts: [
        { label: `Greatest lesson of ${YEAR - 1}`, hint: 'e.g. The Tower: letting go of old plans' },
        { label: `What ${YEAR} looks like`, hint: 'e.g. The Star: healing, hope, a fresh start' },
    ] },
    { title: 'Love', parts: [
        { label: 'What to expect', hint: 'e.g. 2 of Cups: a warm connection' },
        { label: 'Advice', hint: 'e.g. 4 of Swords: rest first, don’t force it' },
    ] },
    { title: 'Career', parts: [
        { label: 'What to expect', hint: 'e.g. 8 of Pentacles: steady growth' },
        { label: 'Advice', hint: 'e.g. Page of Wands: try something new' },
    ] },
    { title: 'Money', parts: [
        { label: 'Opportunities', hint: 'e.g. Ace of Pentacles: a new income' },
        { label: 'Watch out for', hint: 'e.g. 5 of Pentacles: impulse spending' },
    ] },
];

// each part's short name, for "Missing: …" (e.g. Love · Advice)
const PART_NAMES = GROUPS.flatMap((g) => g.parts.map((p) => (g.title === 'Looking back & ahead' ? (p.label.startsWith('Greatest') ? 'Lesson of the year' : 'Year ahead')
    : `${g.title}: ${p.label.charAt(0).toLowerCase()}${p.label.slice(1)}`)));
const STEPS = ['Points', 'Paragraphs', 'PDF & send'];
// how long a paragraph should be to fill its half of a page nicely
const AIM_MIN = 60, AIM_MAX = 100;
const BUSINESS_GMAIL = 'tarotreadingbymayanov@gmail.com';

interface Kept { name: string; points: string[]; texts: string[] }
const kept = (): Kept | null => {
    try {
        const v2 = localStorage.getItem(KEEP);
        if (v2) { const k = JSON.parse(v2); return { name: k.name || '', points: k.points || EMPTY8(), texts: k.texts || EMPTY8() }; }
        // the first version kept two big boxes of text: read them once
        const old = JSON.parse(localStorage.getItem(OLD_KEEP) || '{}');
        const p = parseMessage(old.points || ''), t = parseMessage(old.text || '');
        return { name: p.name, points: p.parts, texts: t.parts };
    } catch { return null; }
};
const forgetKept = () => { try { localStorage.removeItem(KEEP); localStorage.removeItem(OLD_KEEP); } catch { /* ignore */ } };
const filled = (a: string[]) => a.filter((x) => x.trim()).length;
const sameDraft = (x: Kept) => JSON.stringify([x.name, x.points, x.texts]);
const token = () => localStorage.getItem('authToken') || undefined;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

// the same inputs, labels and card titles as Quotes & invoices
const INPUT = 'w-full rounded-lg border border-adm-line-2 bg-white/60 px-3 py-2 text-[15px] leading-relaxed text-text-light placeholder:text-text-subtle/60 focus:border-lilac focus:outline-none';
const LABEL = 'block text-[13.5px] font-semibold text-text-light';
const H2 = 'font-[Alegreya,serif] text-[22px] font-bold text-lilac';
const SMALL = 'text-[13px] text-text-subtle';
// the preview page, its Download button and note share one width: as big as fits beside the parts
const PREVIEW_W = 'w-[min(100%,440px,calc((100vh-21rem)*0.5625))] min-w-[260px]';
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// what the button says while the paragraphs are being written (about 20-30 s), one after another
const WRITING_STEPS = ['Reading your points…', 'Writing General overview…', 'Writing Love…', 'Writing Career…', 'Writing Money & luck…', 'Polishing the words…', 'Almost done…'];

interface Props {
    booking: Booking;
    showToast: (message: string, type: 'success' | 'error') => void;
    onBack: () => void;
    backLabel: string; // the screen it was opened from
    onSaved?: (r: NonNullable<Booking['newYearReading']>) => void; // what was last saved on the booking
}

const NewYearReadingView: React.FC<Props> = ({ booking, showToast, onBack, backLabel, onSaved }) => {
    const saved = booking.newYearReading || null;
    const [name, setName] = useState(() => (saved?.name || '').trim() ? saved!.name : (booking.name || '').trim());
    const [points, setPoints] = useState<string[]>(() => (saved?.points?.length === 8 ? saved.points : EMPTY8()));
    const [texts, setTexts] = useState<string[]>(() => (saved?.texts?.length === 8 ? saved.texts : EMPTY8()));
    // a draft from before, kept in this browser: offered once to a booking that has none of its own
    const [local, setLocal] = useState(() => {
        const k = saved && (filled(saved.points) || filled(saved.texts)) ? null : kept();
        return k && (filled(k.points) || filled(k.texts)) ? k : null;
    });
    // saving on the booking: a moment after typing stops, and right after Write it out
    const [save, setSave] = useState<'saving' | 'saved' | 'error' | null>(saved ? 'saved' : null);
    const [savedAt, setSavedAt] = useState(saved?.updatedAt || '');
    const [sentAt, setSentAt] = useState(saved?.sentAt || '');
    const [done, setDone] = useState(booking.status === 'done');
    const [downloaded, setDownloaded] = useState(false);
    const [marking, setMarking] = useState(false);
    const lastSaved = useRef(sameDraft({ name, points, texts }));
    const onSavedRef = useRef(onSaved);
    onSavedRef.current = onSaved;
    const now = useRef({ name, points, texts });
    now.current = { name, points, texts };
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
    const [photoSave, setPhotoSave] = useState<'saving' | 'error' | null>(null);
    // the photo saved for this booking, if any (one read, when the maker opens)
    useEffect(() => {
        let off = false;
        getNewYearPhoto(booking.id, token()).then((b64) => (b64 ? photoFrom(b64) : null))
            .then((i) => { if (!off && i) setPhoto((p) => p || i); })
            .catch(() => { /* no photo shown: it can be chosen again */ });
        return () => { off = true; };
    }, [booking.id]);
    const [writing, setWriting] = useState(false);
    const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
    const [page, setPage] = useState(0);
    const [writingFor, setWritingFor] = useState(0); // seconds since Write it out was pressed
    const [busy, setBusy] = useState(false);
    const [manual, setManual] = useState(false);
    const previewRef = useRef<HTMLDivElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const headRef = useRef<HTMLDivElement>(null);
    const [stuck, setStuck] = useState(false); // the title bar has scrolled up to the top: show its hairline

    // the admin scrolls inside <main>, not the window
    useEffect(() => {
        const box = headRef.current?.closest('main');
        if (!box) return;
        const on = () => setStuck(box.scrollTop > 8);
        on();
        box.addEventListener('scroll', on, { passive: true });
        return () => box.removeEventListener('scroll', on);
    }, []);

    const saveNow = React.useCallback(async (opts: { sent?: boolean; leaving?: boolean } = {}) => {
        const d = now.current;
        const key = sameDraft(d);
        if (key === lastSaved.current && !opts.sent) return true;
        const was = lastSaved.current;
        lastSaved.current = key;
        if (!opts.leaving) setSave('saving');
        try {
            const r = await saveNewYearReading(booking.id, { ...d, ...(opts.sent ? { sent: true } : {}) }, token(), opts.leaving);
            onSavedRef.current?.(r);
            if (opts.leaving) return true;
            setSavedAt(r.updatedAt);
            if (r.sentAt) setSentAt(r.sentAt);
            setSave('saved');
            return true;
        } catch {
            if (lastSaved.current === key) lastSaved.current = was; // (tried again on the next change, or Try again)
            if (!opts.leaving) setSave('error');
            return false;
        }
    }, [booking.id]);
    useEffect(() => {
        if (sameDraft({ name, points, texts }) === lastSaved.current) return;
        const id = window.setTimeout(() => { saveNow(); }, 2000);
        return () => window.clearTimeout(id);
    }, [name, points, texts, saveNow]);
    // leaving the page (Back, another screen, closing the tab) with a change not saved yet: save it on the way out
    useEffect(() => {
        const out = () => { if (sameDraft(now.current) !== lastSaved.current) saveNow({ leaving: true }); };
        window.addEventListener('pagehide', out);
        return () => { window.removeEventListener('pagehide', out); out(); };
    }, [saveNow]);

    const pointsDone = points.filter((x) => x.trim()).length;
    const textsDone = texts.filter((x) => x.trim()).length;
    const written = textsDone > 0 || manual;
    // while writing: count the seconds (moves the steps and the bar along)
    useEffect(() => {
        if (!writing) { setWritingFor(0); return; }
        const t0 = Date.now();
        const id = window.setInterval(() => setWritingFor((Date.now() - t0) / 1000), 250);
        return () => window.clearInterval(id);
    }, [writing]);
    const writingStep = WRITING_STEPS[Math.min(WRITING_STEPS.length - 1, Math.floor(writingFor / 4))];
    // fills quickly at first, then slows, so it never looks finished before it is
    const writingPct = Math.round(95 * (1 - Math.exp(-writingFor / 12)));
    const canWrite = pointsDone === 8 && !writing;
    const canDownload = !!name.trim() && textsDone === 8 && !busy;

    // redraw the preview a moment after typing stops
    useEffect(() => {
        if (!name.trim() && !written) { setPages([]); return; }
        let off = false;
        const id = window.setTimeout(() => {
            drawPages({ name: name.trim() || ' ', texts: texts.map((x) => x.trim() || ' '), photo })
                .then((c) => { if (!off) setPages(c); })
                .catch(() => { /* the preview tries again on the next change */ });
        }, 500);
        return () => { off = true; window.clearTimeout(id); };
    }, [name, texts, photo, written]);

    // show the chosen page
    useEffect(() => {
        const box = previewRef.current;
        if (!box) return;
        box.replaceChildren();
        const c = pages[page];
        if (c) { c.className = 'w-full h-auto block'; box.appendChild(c); }
    }, [pages, page]);

    const setAt = (set: React.Dispatch<React.SetStateAction<string[]>>, i: number, v: string) =>
        set((a) => a.map((x, k) => (k === i ? v : x)));

    // a whole message pasted into any box fills all of them
    const onPaste = (e: React.ClipboardEvent) => {
        const parsed = parseMessage(e.clipboardData.getData('text'));
        if (parsed.parts.filter(Boolean).length < 2) return;
        e.preventDefault();
        if (parsed.name) setName(parsed.name);
        setPoints(parsed.parts);
        showToast('Your message is filled in.', 'success');
    };

    // one paragraph written again (from all 8 points, so it reads like the rest); the others stay as they are
    const [rewriting, setRewriting] = useState<number | null>(null);
    // the paragraph as it was before the last Rewrite (one Undo), until that box is typed in
    const [undo, setUndo] = useState<{ i: number; text: string } | null>(null);
    const rewriteOne = async (i: number) => {
        if (!points[i].trim()) { showToast('Add the points for this part first.', 'error'); return; }
        if (texts[i].trim() && !window.confirm('Write this paragraph again? Your changes to it will be replaced.')) return;
        setRewriting(i);
        try {
            const t = parseMessage(await writeOut(points)).parts;
            if (!t[i]?.trim()) throw new Error('The writing didn’t work. Try again.');
            setUndo({ i, text: texts[i] });
            setTexts((a) => a.map((x, k) => (k === i ? t[i] : x)));
            now.current = { ...now.current, texts: now.current.texts.map((x, k) => (k === i ? t[i] : x)) };
            saveNow();
        } catch (e) { showToast(e instanceof Error ? e.message : 'The writing didn’t work. Try again.', 'error'); }
        setRewriting(null);
    };

    const undoRewrite = () => {
        if (!undo) return;
        setTexts((a) => a.map((x, k) => (k === undo.i ? undo.text : x)));
        setUndo(null);
    };

    const write = async () => {
        if (written && !window.confirm('Write all 8 again? The paragraphs below will be replaced.')) return;
        setWriting(true);
        try {
            const t = parseMessage(await writeOut(points)).parts;
            setUndo(null);
            setTexts(t);
            setPage(1);
            now.current = { ...now.current, texts: t };
            saveNow();
        } catch (e) { showToast(e instanceof Error ? e.message : 'The writing didn’t work. Try again.', 'error'); }
        setWriting(false);
    };

    const choosePhoto = (f: File | undefined) => {
        if (!f) return;
        const i = new Image();
        i.onload = async () => {
            setPhoto(i); setPage(5);
            // made small and kept with the booking, for the finished reading later
            setPhotoSave('saving');
            try { await saveNewYearPhoto(booking.id, await compressPhoto(i), token()); setPhotoSave(null); }
            catch { setPhotoSave('error'); showToast('The photo is in the pages but wasn’t saved. Choose it again to retry.', 'error'); }
        };
        i.onerror = () => showToast('That photo couldn’t be opened. Try a JPG or PNG.', 'error');
        i.src = URL.createObjectURL(f);
    };

    const download = async () => {
        if (!photo && !window.confirm('No cards photo yet, so the last page will be without it. Download anyway?')) return;
        setBusy(true);
        try {
            await downloadPdf({ name: name.trim(), texts, photo });
            setDownloaded(true);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };

    // Send: her WhatsApp chat (or a Gmail draft) with a short note typed in; the PDF is attached by hand
    const first = ((name || booking.name || '').trim().split(/\s+/)[0]) || '';
    const sendNote = `Hi${first ? ` ${first}` : ''}! Here is your ${YEAR} Tarot Reading ✨ I hope it brings you clarity and good energy for the year ahead. Happy New Year! 🎉`;
    const wa = waNumberOf(booking.contact);
    const email = emailOf(booking.contact);
    const sendHref = wa ? `https://api.whatsapp.com/send?phone=${wa}&text=${encodeURIComponent(sendNote)}`
        : email ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(BUSINESS_GMAIL)}&view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(`Your ${YEAR} Tarot Reading`)}&body=${encodeURIComponent(sendNote)}`
        : '';

    // Mark as sent: the booking is done (the same as Orders' Mark done: no email or message goes
    // to the client; the reminder on your own calendar goes quiet), and the reading notes when
    const markSent = async () => {
        setMarking(true);
        try {
            await setBookingStatus(booking.id, 'done', token());
            setDone(true);
            await saveNow({ sent: true });
            showToast(`${(name || booking.name || 'The reading').trim()} marked sent. It's under Done in Orders.`, 'success');
        } catch { showToast('Could not mark it sent. Try again.', 'error'); }
        setMarking(false);
    };

    // start this booking's reading again: everything cleared, the name back to the booking's
    const clearReading = () => {
        if (!window.confirm('Clear this reading? The points, the written paragraphs and the photo will be cleared, here and on the booking.')) return;
        setName((booking.name || '').trim()); setPoints(EMPTY8()); setTexts(EMPTY8()); setManual(false); setPhoto(null); setPage(0); setDownloaded(false);
        if (fileRef.current) fileRef.current.value = '';
        deleteNewYearPhoto(booking.id, token()).catch(() => { /* (an old photo left behind is replaced by the next one) */ });
    };

    const useLocal = () => {
        if (!local) return;
        if (local.name.trim()) setName(local.name);
        setPoints(local.points.length === 8 ? local.points : EMPTY8());
        setTexts(local.texts.length === 8 ? local.texts : EMPTY8());
        forgetKept();
        setLocal(null);
        showToast('The earlier reading is filled in and saved on this booking.', 'success');
    };
    const dropLocal = () => {
        if (!window.confirm('Delete the earlier reading kept in this browser? It can’t be brought back.')) return;
        forgetKept();
        setLocal(null);
    };

    // where it stands: 0 points, 1 paragraphs, 2 PDF & send (3: sent)
    const step = done ? 3 : !written ? 0 : textsDone < 8 || !name.trim() ? 1 : 2;
    const missingPoints = points.map((x, i) => (x.trim() ? -1 : i)).filter((i) => i >= 0);
    const missingTexts = texts.map((x, i) => (x.trim() ? -1 : i)).filter((i) => i >= 0);
    const missing = step === 0 ? missingPoints : step === 1 ? missingTexts : [];
    const goTo = (i: number) => {
        const el = document.getElementById(step === 0 ? `nyr-p${i}` : `nyr-t${i}`) || document.getElementById(`nyr-p${i}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        window.setTimeout(() => (el as HTMLElement | null)?.focus({ preventScroll: true }), 350);
    };
    const missingLine = missing.length > 0 && missing.length < 8 ? (
        <span>Missing: {missing.map((i, k) => (
            <React.Fragment key={i}>{k > 0 && <span className="mx-1.5 text-text-subtle/60">·</span>}<button type="button" onClick={() => goTo(i)} className="font-semibold text-lilac hover:underline">{PART_NAMES[i]}</button></React.Fragment>
        ))}</span>
    ) : null;

    const saveText = save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' : null;
    const sentText = sentAt ? `Sent ${when(sentAt)}` : done ? 'Marked done' : '';

    const writeHint = writing ? `${Math.floor(writingFor)} s, about 25 in all`
        : pointsDone < 8 ? `${pointsDone} of 8 filled in`
        : written ? 'Your edits are kept unless you write again.' : 'All 8 filled in.';

    return (
        <div className="pt-20 lg:pt-8 px-4 md:px-8">
            {/* stays at the top while scrolling the parts (below the phone's top bar) */}
            <div ref={headRef} className={`sticky top-14 lg:top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-bg-deep border-b ${stuck ? 'border-adm-line-2' : 'border-transparent'}`}>
                <button type="button" onClick={onBack} className="-ml-1 mb-1 inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[13.5px] font-semibold text-text-subtle hover:text-lilac transition-colors">
                    <ChevronLeft size={16} />Back to {backLabel}
                </button>
                <PageHeader title="New Year reading" note="Made for this booking, in 3 steps: type your points for each part, then Write it out; check the paragraphs (Rewrite redoes one); then Download PDF and Mark as sent. The name, points, paragraphs and cards photo are saved with the booking as you type.">
                    {saveText && <span className={`${SMALL} inline-flex items-center gap-1`} aria-live="polite">{save === 'saved' && <Check size={14} className="text-sage" />}{saveText}</span>}
                    {save === 'error' && <button type="button" onClick={() => saveNow()} className="text-[13px] font-semibold due-soon-text hover:underline" aria-live="polite">Not saved · Try again</button>}
                    <RowMenu label="More for this reading" items={[{ label: 'Clear reading…', icon: <RotateCcw size={14} />, onSelect: clearReading }]} />
                </PageHeader>
                <p className={`mt-1 ${SMALL}`}>{[booking.name, booking.ref, booking.paymentStatus === 'paid' ? 'Paid' : 'Not paid yet', sentText].filter(Boolean).join(' · ')}</p>
                {/* the 3 steps: where you are, and how far each is */}
                <ol className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13.5px]" aria-label="Steps">
                    {STEPS.map((label, k) => {
                        const isDone = step > k, on = step === k;
                        const count = k === 0 ? `${pointsDone}/8` : k === 1 ? `${textsDone}/8` : done ? 'sent' : downloaded ? 'downloaded' : '';
                        return (
                            <li key={label} className="inline-flex items-center gap-2" aria-current={on ? 'step' : undefined}>
                                {k > 0 && <span aria-hidden className="w-6 h-px bg-adm-line-2" />}
                                <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11.5px] font-bold ${isDone ? 'bg-sage text-white' : on ? 'bg-lilac text-white' : 'border border-adm-line-2 text-text-subtle'}`}>{isDone ? <Check size={12} strokeWidth={3} /> : k + 1}</span>
                                <span className={on ? 'font-semibold text-text-light' : isDone ? 'text-text-light' : 'text-text-subtle'}>{label}</span>
                                {count && <span className="text-text-subtle tabular-nums">{count}</span>}
                            </li>
                        );
                    })}
                </ol>
            </div>

            <div className="mt-3 flex flex-col xl:flex-row gap-8 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                    <Card className="p-5">
                        <div>
                            <div className="min-w-0">
                                <label htmlFor="nyr-name" className={LABEL}>Client’s name</label>
                                <input id="nyr-name" value={name} onChange={(e) => setName(e.target.value)} onPaste={onPaste} onFocus={() => setPage(0)}
                                    placeholder="As it should show on the cover" className={`${INPUT} mt-1.5`} />
                            </div>
                        </div>
                        <p className={`mt-3 ${SMALL}`}>Tip: paste your whole message (Name, then 1 to 8) into any box and every box fills in.</p>
                        {local && (
                            <div className="mt-3 rounded-lg bg-lilac/[0.06] px-3 py-2.5 text-[13.5px] text-text-light flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span className="min-w-0 flex-1">A reading from before is kept in this browser{local.name.trim() ? ` (for ${local.name.trim()})` : ''}, {filled(local.texts) ? `${filled(local.texts)} of 8 written` : `${filled(local.points)} of 8 points in`}.</span>
                                <button type="button" onClick={useLocal} className="font-semibold text-lilac hover:underline">Use it here</button>
                                <button type="button" onClick={dropLocal} className="text-text-subtle hover:text-text-light hover:underline">Delete it</button>
                            </div>
                        )}
                    </Card>

                    {GROUPS.map((g, gi) => (
                        <Card key={g.title} className="p-5">
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 className={H2}>{g.title}</h2>
                                <span className={SMALL}>Page {gi + 2}</span>
                            </div>
                            <div className="mt-1 divide-y divide-adm-line-2">
                                {g.parts.map((part, pi) => {
                                    const i = gi * 2 + pi;
                                    return (
                                        <div key={i} className="py-4 last:pb-0" onFocus={() => setPage(gi + 1)}>
                                            <label htmlFor={`nyr-p${i}`} className={LABEL}>{part.label}</label>
                                            <textarea id={`nyr-p${i}`} value={points[i]} onChange={(e) => setAt(setPoints, i, e.target.value)} onPaste={onPaste}
                                                rows={2} placeholder={part.hint} className={`${INPUT} mt-1.5 resize-y`} />
                                            {(writing || rewriting === i) && (
                                                <div className="mt-3 space-y-2 py-1" aria-hidden>
                                                    <div className="h-2.5 w-[92%] rounded-full bg-lilac/20 animate-pulse" />
                                                    <div className="h-2.5 w-[85%] rounded-full bg-lilac/20 animate-pulse [animation-delay:150ms]" />
                                                    <div className="h-2.5 w-[60%] rounded-full bg-lilac/20 animate-pulse [animation-delay:300ms]" />
                                                </div>
                                            )}
                                            {written && !writing && rewriting !== i && (
                                                <div className="mt-3">
                                                    <div className={`flex items-center justify-between ${SMALL}`}>
                                                        <label htmlFor={`nyr-t${i}`} className="font-semibold">Written paragraph</label>
                                                        <span className="inline-flex items-center gap-3">
                                                            {texts[i].trim()
                                                                ? <span className={words(texts[i]) > AIM_MAX ? 'text-[#A8452F]' : words(texts[i]) < AIM_MIN ? 'due-soon-text' : ''}
                                                                    title={`Aim for ${AIM_MIN}–${AIM_MAX} words so it fills its part of the page`}>{words(texts[i])} {words(texts[i]) === 1 ? 'word' : 'words'} <span className="text-text-subtle/70">· aim {AIM_MIN}–{AIM_MAX}</span></span>
                                                                : <span>Empty · aim {AIM_MIN}–{AIM_MAX} words</span>}
                                                            {undo?.i === i && <button type="button" onClick={undoRewrite} className="inline-flex items-center gap-1 font-semibold text-text-light hover:underline"><Undo2 size={12} />Undo</button>}
                                                            <button type="button" onClick={() => rewriteOne(i)} disabled={rewriting !== null || !points[i].trim()}
                                                                title={points[i].trim() ? 'Write only this paragraph again, from its points' : 'Add the points first'}
                                                                className="inline-flex items-center gap-1 font-semibold text-lilac hover:underline disabled:opacity-40 disabled:no-underline"><Sparkles size={12} />Rewrite</button>
                                                        </span>
                                                    </div>
                                                    <textarea id={`nyr-t${i}`} value={texts[i]} onChange={(e) => { setAt(setTexts, i, e.target.value); if (undo?.i === i) setUndo(null); }}
                                                        rows={5} placeholder="Write this paragraph here."
                                                        className={`${INPUT} mt-1.5 resize-y bg-lilac/[0.04] ${texts[i].trim() ? '' : 'border-[#A8452F]/50'}`} />
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    ))}

                </div>

                <div className="w-full xl:w-[440px] flex-none xl:sticky xl:top-28 flex flex-col items-center gap-3">
                        <div className={`relative ${PREVIEW_W} aspect-[9/16] rounded overflow-hidden bg-adm-hover shadow-[0_10px_30px_rgba(37,27,58,0.22)]`}>
                            {/* the page itself goes in here (a canvas, put in by hand) */}
                            <div ref={previewRef} role="img" aria-label={`Preview, page ${page + 1} of 6`} className="absolute inset-0" />
                            {!pages.length && <span className="absolute inset-0 flex items-center justify-center px-8 text-center text-[14px] text-text-subtle">Type the name to see the pages here.</span>}
                        </div>
                        <div className="flex items-center gap-2 text-[14px] text-text-subtle">
                            <button type="button" aria-label="Previous page" onClick={() => setPage((k) => Math.max(0, k - 1))} disabled={page === 0}
                                className="p-2 rounded-lg hover:bg-adm-hover disabled:opacity-30"><ChevronLeft size={18} /></button>
                            <span>Page {page + 1} of 6</span>
                            <button type="button" aria-label="Next page" onClick={() => setPage((k) => Math.min(5, k + 1))} disabled={page === 5}
                                className="p-2 rounded-lg hover:bg-adm-hover disabled:opacity-30"><ChevronRight size={18} /></button>
                        </div>

                        {/* the cards photo: on the last page, so it's chosen here, with the PDF */}
                        <div className={`${PREVIEW_W} flex items-center gap-2.5`}>
                            <button type="button" onClick={() => { fileRef.current?.click(); setPage(5); }}
                                className="flex-1 flex items-center gap-2.5 rounded-lg border border-adm-line-2 bg-white/60 px-2 py-1 text-left hover:border-lilac transition-colors">
                                {photo
                                    ? <img src={photo.src} alt="Cards photo" className="h-9 w-9 rounded-md object-cover" />
                                    : <span className="h-9 w-9 rounded-md bg-adm-hover flex items-center justify-center text-text-subtle"><ImagePlus size={17} /></span>}
                                <span className="min-w-0">
                                    <span className="block text-[14px] font-semibold text-lilac">{photoSave === 'saving' ? 'Saving…' : photo ? 'Change cards photo' : 'Add cards photo'}</span>
                                    <span className="block text-[12px] text-text-subtle">For the last page</span>
                                </span>
                            </button>
                            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => choosePhoto(e.target.files?.[0])} />
                        </div>
                        <p className={`${SMALL} text-center ${PREVIEW_W}`}>
                            {!name.trim() ? 'Add the client’s name first.'
                                : textsDone < 8 ? `${textsDone} of 8 paragraphs written.`
                                : done ? (sentAt ? `Sent ${when(sentAt)}.` : 'This booking is marked done.')
                                : downloaded ? `Send it to ${first || 'the client'}, then Mark as sent.`
                                : photo ? 'Ready.' : 'Ready. No cards photo yet.'}
                        </p>
                </div>
            </div>

            {/* pinned to the bottom of the screen the whole way down, to the end of the page (above the
                phone's tab bar): it's the page's last child, so it never scrolls away with the fields. The
                status on the left, the page's one main button on the right. (-mb-4 on a phone: the menu leaves 5rem
                under every page, 1rem more than its tab bar, so the bar would rise that 1rem at the very end) */}
            <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 z-10 mt-8 -mb-4 lg:mb-0 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-bg-deep border-t border-adm-line-2 flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                    <p className={SMALL} aria-live="polite">{!writing && missingLine ? missingLine : writeHint}</p>
                    {writing && (
                        <div className="mt-1.5 h-1 w-full max-w-[220px] rounded-full bg-lilac/15 overflow-hidden" aria-hidden>
                            <div className="h-full bg-lilac transition-[width] duration-300 ease-out" style={{ width: `${writingPct}%` }} />
                        </div>
                    )}
                </div>
                {/* one main button: the step you're on (Write it out → Download PDF → Mark as sent) */}
                <div className="flex items-center gap-2 shrink-0">
                    {!written && !writing && <Button variant="ghost" className="!px-2 sm:!px-4" onClick={() => setManual(true)}>I’ll write them myself</Button>}
                    {step <= 1 ? (
                        <Button onClick={write} disabled={!canWrite || rewriting !== null} aria-busy={writing} className={writing ? '!opacity-100 !cursor-wait' : ''}>
                            {writing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                            {writing ? writingStep : written ? 'Write all 8 again' : 'Write it out'}
                        </Button>
                    ) : (<>
                        <Button variant="ghost" className="!px-2 sm:!px-4" onClick={write} disabled={!canWrite || rewriting !== null}>
                            {writing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}{writing ? writingStep : 'Write all 8 again'}
                        </Button>
                        {downloaded || done ? (<>
                            <Button variant="secondary" onClick={download} disabled={!canDownload}><Download size={16} />{busy ? 'Making…' : 'Download again'}</Button>
                            {sendHref && !done && (
                                <a href={sendHref} target="_blank" rel="noopener noreferrer" title="Opens the chat with a short note typed in; attach the PDF you downloaded"
                                    className="inline-flex items-center justify-center gap-2 h-10 rounded-lg border border-adm-line-2 bg-surface-1 px-4 text-[14px] font-semibold text-text-light hover:bg-adm-hover transition-colors">
                                    {wa ? <FaWhatsapp size={16} /> : <Mail size={16} />}{wa ? 'Send on WhatsApp' : 'Send by email'}
                                </a>
                            )}
                            {!done && <Button onClick={markSent} disabled={marking}>{marking ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Mark as sent</Button>}
                        </>) : (
                            <Button onClick={download} disabled={!canDownload}><Download size={16} />{busy ? 'Making the PDF…' : 'Download PDF'}</Button>
                        )}
                    </>)}
                </div>
            </div>
        </div>
    );
};

export default NewYearReadingView;
