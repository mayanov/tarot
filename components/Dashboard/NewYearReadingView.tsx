import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Sparkles, Loader2, RotateCcw, Check, Undo2, Mail, X } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import RowMenu from './ui/RowMenu';
import { waNumberOf } from './WaConfirmButton';
import { emailOf } from './lib/format';
import Button from './ui/Button';
import { parseMessage, writeOut, drawPages, downloadPdf, compressPhoto, photoFrom, YEAR } from './lib/newYearReading';
import { saveNewYearReading, setBookingStatus, saveNewYearPhoto, getNewYearPhoto, deleteNewYearPhoto, type Booking } from '../../services/booking';

// New Year reading, made from its booking: a big popup over the screen it was opened from
// (Orders, Today, a booking's details), so × puts you back on the same row with nothing
// reloaded. Two steps:
//   1 Reading: a list down the left (Name & card notes, then the 8 parts, ticked when
//     written). Name & card notes has the name and all 8 short notes on one screen; Write it
//     out writes the 8 paragraphs (or "Skip AI" to write them yourself). Each part shows its
//     card note, its paragraph, a word count and Rewrite this part; the preview turns to its page.
//   2 PDF & send: the cards photo, Download PDF, Send on WhatsApp (or email); Mark as sent
//     finishes the booking and closes the popup.
// The name, notes and paragraphs are saved on the booking a moment after typing stops; the
// cards photo is made small and saved apart from it; the PDF is never saved.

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
const PARTS = GROUPS.flatMap((g, gi) => g.parts.map((p) => ({ ...p, group: g.title, gi })));
// each part's short name, for "Missing: …" and the Previous / Next buttons (Love · Advice)
const PART_NAMES = PARTS.map((p) => (p.gi === 0 ? (p.label.startsWith('Greatest') ? 'Lesson of the year' : 'Year ahead') : `${p.group} · ${p.label}`));
const STEPS = ['Reading', 'PDF & send'];
// how long a paragraph should be to fill its half of a page nicely
const AIM_MIN = 85, AIM_MAX = 100;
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
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
// +62 812 0000 1148
const showNumber = (d: string) => (d.startsWith('62') ? `+62 ${d.slice(2, 5)} ${d.slice(5, 9)} ${d.slice(9)}`.trim() : `+${d}`);

const FIELD = 'w-full rounded-lg border border-adm-line-2 bg-surface-1 px-3 py-[5px] text-[14px] leading-[1.5] text-text-light placeholder:text-text-subtle/60 focus:border-lilac focus:outline-none focus:ring-2 focus:ring-lilac/15';
const SMALL = 'text-[13px] text-text-subtle';
const GROUP_HEAD = 'text-[15px] font-bold text-text-light pt-2 pb-0.5';
const LINK = 'text-[13px] font-semibold text-lilac hover:underline disabled:opacity-40 disabled:no-underline';
// the preview page: as tall as the popup allows (the pages are 9:16)
const PREVIEW = 'h-[calc(min(50rem,96vh)-17.5rem)] min-h-[300px] aspect-[9/16]';

// what the footer says while the paragraphs are being written (about 20-30 s), one after another
const WRITING_STEPS = ['Reading your card notes…', 'Writing Looking back & ahead…', 'Writing Love…', 'Writing Career…', 'Writing Money…', 'Polishing the words…', 'Almost done…'];

interface Props {
    booking: Booking;
    showToast: (message: string, type: 'success' | 'error') => void;
    onClose: () => void;
    onSaved?: (r: NonNullable<Booking['newYearReading']>) => void; // what was last saved on the booking
}

const NewYearReadingView: React.FC<Props> = ({ booking, showToast, onClose, onSaved }) => {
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
    const [pdfSize, setPdfSize] = useState(0); // bytes of the last PDF downloaded (0: not yet)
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
    // closing the popup (or the tab) with a change not saved yet: save it on the way out
    useEffect(() => {
        const out = () => { if (sameDraft(now.current) !== lastSaved.current) saveNow({ leaving: true }); };
        window.addEventListener('pagehide', out);
        return () => { window.removeEventListener('pagehide', out); out(); };
    }, [saveNow]);

    const pointsDone = filled(points);
    const textsDone = filled(texts);
    const written = textsDone > 0 || manual;
    const allWritten = textsDone === 8 && !!name.trim();

    // the step shown: where the reading stands when it opens, then wherever you go
    const [view, setView] = useState<0 | 1 | 2>(() => {
        const t = saved?.texts?.length === 8 ? filled(saved.texts) : 0;
        return t === 0 ? 0 : t === 8 ? 2 : 1;
    });
    // step 2's open part: the first one not written yet
    const [open, setOpen] = useState(() => { const k = texts.findIndex((x) => !x.trim()); return k < 0 ? 0 : k; });
    // two steps: Reading (the name and card notes, then the 8 paragraphs) and PDF & send
    const stepOf = view === 2 ? 1 : 0;
    const stepDone = (k: number) => (k === 0 ? allWritten : done);
    const canGo = (k: number) => (k === 0 ? true : allWritten);
    const goStep = (k: number) => setView(k === 1 ? 2 : textsDone > 0 ? 1 : 0);
    // the preview turns to the page of what you're on
    useEffect(() => {
        if (view === 1) setPage(PARTS[open].gi + 1);
        else if (view === 2) setPage(5);
    }, [view, open]);

    // while writing: count the seconds (moves the words and the bar along)
    useEffect(() => {
        if (!writing) { setWritingFor(0); return; }
        const t0 = Date.now();
        const id = window.setInterval(() => setWritingFor((Date.now() - t0) / 1000), 250);
        return () => window.clearInterval(id);
    }, [writing]);
    const writingStep = WRITING_STEPS[Math.min(WRITING_STEPS.length - 1, Math.floor(writingFor / 4))];
    // fills quickly at first, then slows, so it never looks finished before it is
    const writingPct = Math.round(95 * (1 - Math.exp(-writingFor / 12)));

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
    }, [pages, page, view]);

    const setAt = (set: React.Dispatch<React.SetStateAction<string[]>>, i: number, v: string) =>
        set((a) => a.map((x, k) => (k === i ? v : x)));

    // a whole message (Name, then 1 to 8) fills every box
    const fillFrom = (text: string) => {
        const parsed = parseMessage(text);
        if (parsed.parts.filter(Boolean).length < 2) return false;
        if (parsed.name) setName(parsed.name);
        setPoints(parsed.parts);
        showToast('Your message is filled in.', 'success');
        return true;
    };
    const onPaste = (e: React.ClipboardEvent) => { if (fillFrom(e.clipboardData.getData('text'))) e.preventDefault(); };
    const pasteWhole = async () => {
        try {
            const t = await navigator.clipboard.readText();
            if (!fillFrom(t)) showToast('Copy your whole message first (Name, then 1 to 8), then try again.', 'error');
        } catch { showToast('Paste your whole message into any box below and every box fills in.', 'error'); }
    };

    // one paragraph written again (from all 8 notes, so it reads like the rest); the others stay as they are
    const [rewriting, setRewriting] = useState<number | null>(null);
    // the paragraph as it was before the last Rewrite (one Undo), until that box is typed in
    const [undo, setUndo] = useState<{ i: number; text: string } | null>(null);
    const rewriteOne = async (i: number) => {
        if (!points[i].trim()) { showToast('Add the card note for this part first.', 'error'); return; }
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
        if (textsDone > 0 && !window.confirm('Write all 8 again? Every paragraph will be replaced.')) return;
        setWriting(true);
        try {
            const t = parseMessage(await writeOut(points)).parts;
            setUndo(null);
            setTexts(t);
            now.current = { ...now.current, texts: t };
            saveNow();
            setOpen(0);
            setView(1);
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
        try { setPdfSize(await downloadPdf({ name: name.trim(), texts, photo })); }
        catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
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
    // to the client; the reminder on your own calendar goes quiet), the reading notes when, and
    // the popup closes: you're back on Orders for the next one
    const markSent = async () => {
        setMarking(true);
        try {
            await setBookingStatus(booking.id, 'done', token());
            setDone(true);
            await saveNow({ sent: true });
            showToast(`${(name || booking.name || 'The reading').trim()} marked sent. It's under Done in Orders.`, 'success');
            onClose();
        } catch { showToast('Could not mark it sent. Try again.', 'error'); }
        setMarking(false);
    };

    // start this booking's reading again: everything cleared, the name back to the booking's
    const clearReading = () => {
        if (!window.confirm('Clear this reading? The card notes, the paragraphs and the photo will be cleared, here and on the booking.')) return;
        setName((booking.name || '').trim()); setPoints(EMPTY8()); setTexts(EMPTY8()); setManual(false); setPhoto(null); setPage(0); setPdfSize(0); setView(0); setOpen(0); setUndo(null);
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

    // Escape closes (it saves on the way out)
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="menu"]')) closeRef.current(); };
        // (on the page, before anything else hears it: an open ⋯ menu takes Escape for itself)
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []);

    const missingNotes = points.map((x, i) => (x.trim() ? -1 : i)).filter((i) => i >= 0);
    const missingTexts = texts.map((x, i) => (x.trim() ? -1 : i)).filter((i) => i >= 0);
    const focusNote = (i: number) => { const el = document.getElementById(`nyr-p${i}`); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); window.setTimeout(() => el?.focus({ preventScroll: true }), 300); };
    const missingLine = (list: number[], go: (i: number) => void) => (
        <span>Missing: {list.map((i, k) => (
            <React.Fragment key={i}>{k > 0 && <span className="mr-1.5">,</span>}<button type="button" onClick={() => go(i)} className="font-semibold text-lilac hover:underline">{PART_NAMES[i]}</button></React.Fragment>
        ))}</span>
    );

    const theme = document.querySelector('.admin-shell[data-theme]')?.getAttribute('data-theme') || 'light';

    // ---- the parts of the popup ----

    const head = (
        <header className="shrink-0 flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-adm-line">
            <h2 className="min-w-0 truncate text-[22px] sm:text-[24px] font-bold tracking-[-0.02em] text-text-light">New Year reading · {(name || booking.name || '').trim() || 'No name yet'}</h2>
            <div className="shrink-0 flex items-center gap-3">
                <span className={`${SMALL} hidden sm:inline`} aria-live="polite">
                    {save === 'saving' ? 'Saving…' : save === 'error' ? <button type="button" onClick={() => saveNow()} className="font-semibold due-soon-text hover:underline">Not saved · Try again</button>
                        : savedAt ? `Saved ${clock(savedAt)}` : ''}
                </span>
                <RowMenu label="More for this reading" items={[
                    ...(written && pointsDone === 8 ? [{ label: 'Write all 8 again…', icon: <Sparkles size={14} />, onSelect: write, disabled: writing || rewriting !== null }] : []),
                    { label: 'Clear reading…', icon: <RotateCcw size={14} />, onSelect: clearReading },
                ]} />
                <button type="button" aria-label="Close" title="Close: back to where you were" onClick={onClose}
                    className="grid place-items-center w-8 h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors"><X size={17} /></button>
            </div>
        </header>
    );

    const steps = (
        <ol className="shrink-0 flex items-center gap-3 px-5 sm:px-6 py-3.5 border-b border-adm-line overflow-x-auto" aria-label="Steps">
            {STEPS.map((label, k) => {
                const isDone = stepDone(k) && stepOf !== k, on = stepOf === k;
                return (
                    <li key={label} className="contents">
                        {k > 0 && <span aria-hidden className={`h-0.5 w-8 sm:w-14 shrink-0 rounded-full ${stepDone(k - 1) ? 'bg-sage' : 'bg-adm-line-2'}`} />}
                        <button type="button" onClick={() => canGo(k) && goStep(k)} disabled={!canGo(k)} aria-current={on ? 'step' : undefined}
                            className="shrink-0 inline-flex items-center gap-2.5 rounded-lg disabled:cursor-default">
                            <span className={`grid place-items-center w-[22px] h-[22px] rounded-full text-[12px] font-bold ${isDone ? 'bg-sage text-white' : on ? 'bg-lilac text-white' : 'border-[1.5px] border-adm-line-2 text-text-subtle'}`}>
                                {isDone ? <Check size={13} strokeWidth={3} /> : k + 1}
                            </span>
                            <span className={`text-[14px] ${on ? 'font-bold text-text-light' : isDone ? 'font-semibold text-text-light' : 'font-semibold text-text-subtle'}`}>{label}</span>
                        </button>
                    </li>
                );
            })}
        </ol>
    );

    const preview = (
        <div className="flex flex-col items-center gap-3">
            <div className={`relative ${PREVIEW} rounded-md overflow-hidden bg-adm-hover shadow-[0_4px_14px_rgba(31,26,43,0.18)]`}>
                {/* the page itself goes in here (a canvas, put in by hand) */}
                <div ref={previewRef} role="img" aria-label={`Preview, page ${page + 1} of 6`} className="absolute inset-0" />
                {!pages.length && <span className="absolute inset-0 flex items-center justify-center px-8 text-center text-[13.5px] text-text-subtle">Type the name to see the pages here.</span>}
            </div>
            <div className="flex items-center justify-center gap-3.5 text-[13px] text-text-subtle">
                <button type="button" aria-label="Previous page" onClick={() => setPage((k) => Math.max(0, k - 1))} disabled={page === 0}
                    className="grid place-items-center h-8 px-3 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover disabled:opacity-40"><ChevronLeft size={15} /></button>
                <span className="tabular-nums">Page {page + 1} of 6</span>
                <button type="button" aria-label="Next page" onClick={() => setPage((k) => Math.min(5, k + 1))} disabled={page === 5}
                    className="grid place-items-center h-8 px-3 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover disabled:opacity-40"><ChevronRight size={15} /></button>
            </div>
        </div>
    );

    const noteRow = (label: React.ReactNode, field: React.ReactNode, cols = 'sm:grid-cols-[160px_minmax(0,1fr)]') => (
        <div className={`grid grid-cols-1 ${cols} items-start gap-x-3.5 gap-y-1 py-[2px]`}>
            <span className="text-[13px] text-text-subtle sm:pt-[7px]">{label}</span>
            {field}
        </div>
    );

    // the list down the left of the Reading step: the name & card notes, then the 8 parts
    const notesDone = !!name.trim() && pointsDone === 8;
    const partsNav = (
        <nav className="hidden md:block w-[230px] shrink-0 overflow-y-auto" aria-label="The 8 parts" data-lenis-prevent>
            {/* first: the name and all 8 card notes on one screen */}
            <button type="button" onClick={() => setView(0)} aria-current={view === 0 ? 'true' : undefined}
                className={`mt-1 w-full flex items-center gap-2.5 h-[34px] px-2.5 rounded-lg text-left text-[14px] transition-colors ${view === 0 ? 'bg-lilac/10 text-lilac font-semibold' : 'text-text-light hover:bg-adm-hover'}`}>
                {notesDone && view !== 0 ? <span className="grid place-items-center w-4 h-4 shrink-0 rounded-full bg-sage text-white"><Check size={10} strokeWidth={3.5} /></span>
                    : <span className={`w-4 h-4 shrink-0 rounded-full ${view === 0 ? 'border-[5px] border-lilac' : 'border-[1.5px] border-adm-line-3'}`} />}
                <span className="truncate">Name &amp; card notes</span>
            </button>
            {GROUPS.map((gr, gi) => (
                <React.Fragment key={gr.title}>
                    <div className="text-[12.5px] font-semibold text-text-subtle px-2.5 pt-3 pb-1">{gr.title}</div>
                    {gr.parts.map((part, pi) => {
                        const i = gi * 2 + pi, on = view === 1 && i === open, ok = !!texts[i].trim();
                        return (
                            <button key={i} type="button" onClick={() => { setOpen(i); setView(1); }} aria-current={on ? 'true' : undefined}
                                className={`w-full flex items-center gap-2.5 h-[34px] px-2.5 rounded-lg text-left text-[14px] transition-colors ${on ? 'bg-lilac/10 text-lilac font-semibold' : 'text-text-light hover:bg-adm-hover'}`}>
                                {ok && !on ? <span className="grid place-items-center w-4 h-4 shrink-0 rounded-full bg-sage text-white"><Check size={10} strokeWidth={3.5} /></span>
                                    : <span className={`w-4 h-4 shrink-0 rounded-full ${on ? 'border-[5px] border-lilac' : 'border-[1.5px] border-adm-line-3'}`} />}
                                <span className="truncate">{part.label}</span>
                            </button>
                        );
                    })}
                </React.Fragment>
            ))}
        </nav>
    );

    // step 1: the name and the 8 card notes, all on one screen
    const stepNotes = (
        <div className="flex-1 min-h-0 flex gap-7 px-5 sm:px-6 pt-2.5 pb-5">
            {partsNav}
            <div className="flex-1 min-w-0 md:overflow-y-auto md:pr-2" data-lenis-prevent>
                {local && (
                    <div className="mt-3 rounded-lg bg-lilac/[0.06] px-3 py-2.5 text-[13.5px] text-text-light flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="min-w-0 flex-1">A reading from before is kept in this browser{local.name.trim() ? ` (for ${local.name.trim()})` : ''}, {filled(local.texts) ? `${filled(local.texts)} of 8 written` : `${filled(local.points)} of 8 notes in`}.</span>
                        <button type="button" onClick={useLocal} className="font-semibold text-lilac hover:underline">Use it here</button>
                        <button type="button" onClick={dropLocal} className="text-text-subtle hover:text-text-light hover:underline">Delete it</button>
                    </div>
                )}
                <div className={GROUP_HEAD}>Client</div>
                {noteRow(<label htmlFor="nyr-name">Client’s name</label>,
                    <input id="nyr-name" value={name} onChange={(e) => setName(e.target.value)} onPaste={onPaste} onFocus={() => setPage(0)}
                        placeholder="As it should show on the cover" className={FIELD} />)}
                {GROUPS.map((g, gi) => (
                    <React.Fragment key={g.title}>
                        <div className={GROUP_HEAD}>{g.title}</div>
                        {g.parts.map((part, pi) => {
                            const i = gi * 2 + pi;
                            return <React.Fragment key={i}>{noteRow(<label htmlFor={`nyr-p${i}`}>{part.label}</label>,
                                <textarea id={`nyr-p${i}`} value={points[i]} onChange={(e) => setAt(setPoints, i, e.target.value)} onPaste={onPaste} onFocus={() => setPage(gi + 1)}
                                    rows={1} placeholder={part.hint} className={`${FIELD} resize-none [field-sizing:content] min-h-[33px]`} />)}</React.Fragment>;
                        })}
                    </React.Fragment>
                ))}
            </div>
            <div className="hidden lg:block shrink-0 pt-3">{preview}</div>
        </div>
    );

    // step 2: one part open at a time
    const g = PARTS[open];
    const n = words(texts[open]);
    const stepParagraphs = (
        <div className="flex-1 min-h-0 flex gap-7 px-5 sm:px-6 pt-2.5 pb-5">
            {partsNav}
            {/* the open part: its name, its card note (a quiet line, still editable), the paragraph filling
                the space, and under it the word count and Rewrite. The list on the left (or the arrows) moves
                between parts. */}
            <div className="flex-1 min-w-0 pt-3.5 flex flex-col min-h-[420px] md:min-h-0">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-[13px] text-text-subtle">{g.group}</div>
                        <h3 className="mt-0.5 text-[20px] font-bold leading-tight text-text-light">{g.label}</h3>
                    </div>
                    <div className="shrink-0 flex items-center gap-2 text-[13px] text-text-subtle">
                        <button type="button" aria-label="Previous part" title={open > 0 ? PART_NAMES[open - 1] : 'Name & card notes'} onClick={() => (open === 0 ? setView(0) : setOpen(open - 1))} className="grid place-items-center w-8 h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover disabled:opacity-35 disabled:hover:bg-surface-1"><ChevronLeft size={15} /></button>
                        <span className="tabular-nums w-[74px] text-center">Part {open + 1} of 8</span>
                        <button type="button" aria-label="Next part" title={open < 7 ? PART_NAMES[open + 1] : undefined} onClick={() => setOpen(open + 1)} disabled={open === 7} className="grid place-items-center w-8 h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover disabled:opacity-35 disabled:hover:bg-surface-1"><ChevronRight size={15} /></button>
                    </div>
                </div>
                <label className="mt-3 flex items-center gap-2.5 text-[13.5px]">
                    <span className="shrink-0 text-text-subtle">Card note</span>
                    <input id={`nyr-p${open}`} value={points[open]} onChange={(e) => setAt(setPoints, open, e.target.value)} placeholder={g.hint}
                        className="flex-1 min-w-0 bg-transparent border-0 border-b border-transparent hover:border-adm-line-2 focus:border-lilac focus:outline-none py-1 text-text-light placeholder:text-text-subtle/60" />
                </label>
                <div className="mt-2.5 flex-1 min-h-[200px] flex">
                    {(writing || rewriting === open) ? (
                        <div className="flex-1 rounded-lg border border-adm-line-2 px-3 py-3 space-y-2.5" aria-hidden>
                            {[92, 86, 90, 70, 88, 55].map((w, k) => <div key={k} className="h-2.5 rounded-full bg-lilac/20 animate-pulse" style={{ width: `${w}%`, animationDelay: `${k * 120}ms` }} />)}
                        </div>
                    ) : (
                        <textarea id={`nyr-t${open}`} aria-label="Paragraph" value={texts[open]} onChange={(e) => { setAt(setTexts, open, e.target.value); if (undo?.i === open) setUndo(null); }}
                            placeholder="Write this paragraph here." className={`${FIELD} flex-1 h-full resize-none !py-2.5 !leading-[1.65]`} />
                    )}
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                    <span className={`text-[13px] ${!n ? 'text-text-subtle' : n > AIM_MAX ? 'text-[#A8452F]' : n < AIM_MIN ? 'due-soon-text' : 'text-text-subtle'}`}
                        title={`Aim for ${AIM_MIN}–${AIM_MAX} words so it fills its half of the page`}>
                        {n ? `${n} ${n === 1 ? 'word' : 'words'}` : 'Empty'} · aim for {AIM_MIN}–{AIM_MAX}
                    </span>
                    <span className="inline-flex items-center gap-4">
                        {undo?.i === open && <button type="button" onClick={undoRewrite} className="inline-flex items-center gap-1 text-[13px] font-semibold text-text-light hover:underline"><Undo2 size={12} />Undo</button>}
                        <button type="button" onClick={() => rewriteOne(open)} disabled={rewriting !== null || writing || !points[open].trim()}
                            title={points[open].trim() ? 'Write only this paragraph again, from its card note; your other paragraphs stay as they are' : 'Add the card note first'}
                            className={LINK}>↻ Rewrite this part</button>
                    </span>
                </div>
            </div>
            <div className="hidden lg:block shrink-0 pt-3.5">{preview}</div>
        </div>
    );

    // step 3: three rows, one button each
    const sendRow = (label: string, middle: React.ReactNode, action: React.ReactNode, last = false) => (
        <div className={`grid grid-cols-[96px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)_184px] items-center gap-x-3 gap-y-2 py-3 sm:py-0 sm:h-[76px] ${last ? '' : 'border-b border-adm-line'}`}>
            <span className="text-[13px] text-text-subtle">{label}</span>
            <span className="min-w-0 text-[14px] text-text-light truncate">{middle}</span>
            <span className="col-span-2 sm:col-span-1 grid [&>*]:w-full">{action}</span>
        </div>
    );
    const stepSend = (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-9 px-5 sm:px-6 pt-2 pb-5 overflow-y-auto md:overflow-visible" data-lenis-prevent>
            <div className="flex-1 min-w-0">
                {sendRow('Cards photo',
                    photo ? <img src={photo.src} alt="Cards photo" className="block w-[76px] h-[52px] rounded-md object-cover" /> : <span className="text-text-subtle">No photo yet</span>,
                    <Button variant="secondary" size="sm" onClick={() => { fileRef.current?.click(); setPage(5); }} disabled={photoSave === 'saving'}>
                        {photoSave === 'saving' ? 'Saving…' : photo ? 'Change photo' : 'Add photo'}
                    </Button>)}
                {sendRow('PDF',
                    pdfSize ? `6 pages, ${(pdfSize / 1048576).toFixed(1)} MB` : '6 pages',
                    <Button variant="secondary" size="sm" onClick={download} disabled={!allWritten || busy}>{busy ? <><Loader2 size={14} className="animate-spin" />Making…</> : pdfSize ? 'Download again' : 'Download PDF'}</Button>)}
                {sendRow('Send to',
                    wa ? showNumber(wa) : email || <span className="text-text-subtle">No WhatsApp or email on this booking</span>,
                    sendHref ? (
                        <a href={sendHref} target="_blank" rel="noopener noreferrer" title={`Opens ${wa ? 'her chat' : 'an email'} with a short note typed in; attach the PDF you downloaded`}
                            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors ${wa ? 'bg-[#25D366] hover:bg-[#1fbe5b] text-[#0b2e17]' : 'border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'}`}>
                            {wa ? <FaWhatsapp size={15} /> : <Mail size={15} />}{wa ? 'Send on WhatsApp' : 'Send by email'}
                        </a>
                    ) : <Button variant="secondary" size="sm" disabled>Send</Button>, true)}
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => choosePhoto(e.target.files?.[0])} />
            </div>
            <div className="shrink-0 pt-2 flex justify-center">{preview}</div>
        </div>
    );

    // the footer: what's left on the left, the step's one main button on the right
    const footLeft = writing ? (
        <span className="block">
            <span>{writingStep} <span className="text-text-subtle/70">{Math.floor(writingFor)} s, about 25 in all</span></span>
            <span className="mt-1.5 block h-1 w-full max-w-[220px] rounded-full bg-lilac/15 overflow-hidden" aria-hidden>
                <span className="block h-full bg-lilac transition-[width] duration-300 ease-out" style={{ width: `${writingPct}%` }} />
            </span>
        </span>
    ) : view === 0 ? (
        pointsDone > 0 && pointsDone < 8 ? missingLine(missingNotes, focusNote)
            : <button type="button" onClick={pasteWhole} className={LINK} title="Fills every box from your whole message (Name, then 1 to 8)">Paste the whole message</button>
    ) : view === 1 ? (
        missingTexts.length ? missingLine(missingTexts, setOpen) : !name.trim() ? 'Add the client’s name in Name & card notes.' : 'All 8 written.'
    ) : (
        <button type="button" onClick={() => setView(1)} className={LINK}>‹ Back to paragraphs</button>
    );
    const footRight = view === 0 ? (<>
        {!written && !writing && <Button variant="secondary" onClick={() => { setManual(true); setOpen(0); setView(1); }}>Skip AI, I’ll write them</Button>}
        <Button onClick={textsDone > 0 ? () => setView(allWritten ? 2 : 1) : write} disabled={writing || (textsDone === 0 && pointsDone < 8)}
            title={pointsDone < 8 && !written ? 'Fill in all 8 card notes first' : undefined} aria-busy={writing} className={writing ? '!opacity-100 !cursor-wait' : ''}>
            {writing ? <><Loader2 size={15} className="animate-spin" />Writing…</> : textsDone > 0 ? (allWritten ? 'Next: PDF & send' : 'Next: the paragraphs') : 'Write it out'}
        </Button>
    </>) : view === 1 ? (
        <Button onClick={() => setView(2)} disabled={!allWritten || writing || rewriting !== null}>Next: PDF &amp; send</Button>
    ) : done ? (<>
        <span className={SMALL}>{sentAt ? `Sent ${when(sentAt)}` : 'Marked done'}</span>
        <Button onClick={onClose}>Close</Button>
    </>) : (
        <Button onClick={markSent} disabled={marking}>{marking && <Loader2 size={15} className="animate-spin" />}Mark as sent</Button>
    );

    return createPortal(
        <div className="admin-shell fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-3 text-text-light font-sans" data-theme={theme} role="presentation">
            <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
            <div role="dialog" aria-modal="true" aria-label={`New Year reading for ${(name || booking.name || '').trim()}`}
                className="relative w-full sm:max-w-[70rem] h-[94vh] sm:h-[min(50rem,96vh)] flex flex-col bg-surface-1 border border-adm-line-2 rounded-t-2xl sm:rounded-[14px] shadow-2xl overflow-hidden">
                {head}
                {steps}
                <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:overflow-hidden" data-lenis-prevent>
                    {view === 0 ? stepNotes : view === 1 ? stepParagraphs : stepSend}
                </div>
                <footer className="shrink-0 flex items-center justify-between gap-4 px-5 sm:px-6 py-3.5 border-t border-adm-line bg-adm-hover">
                    <div className={`min-w-0 flex-1 ${SMALL}`} aria-live="polite">{footLeft}</div>
                    <div className="shrink-0 flex items-center gap-2.5">{footRight}</div>
                </footer>
            </div>
        </div>,
        document.body,
    );
};

export default NewYearReadingView;
