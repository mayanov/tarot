import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, Loader2, RotateCcw, Check, Undo2, Mail, X, PenLine, Image as ImageIcon, FileDown, ChevronLeft } from 'lucide-react';
import { WA_BTN, WaLogo } from './ui/WhatsApp';
import RowMenu from './ui/RowMenu';
import { waNumberOf } from './WaConfirmButton';
import { emailOf, sayDate } from './lib/format';
import { parseMessage, writeOut, drawPages, downloadPdf, compressPhoto, photoFrom, paraBoxes, PARA_X, YEAR } from './lib/newYearReading';
import { saveNewYearReading, setBookingStatus, saveNewYearPhoto, getNewYearPhoto, deleteNewYearPhoto, type Booking } from '../../services/booking';

// New Year reading, made from its booking: a big popup over the screen it was opened from
// (Orders, Today, a booking's details), so × puts you back on the same row with nothing
// reloaded. Two steps, as the board "New Year reading, step by step":
//   1 Card notes: only the notes, 9 short lines (the name and the 8 notes). Write it out writes
//     the paragraphs and goes straight to the reading. (Writing it all yourself, without AI,
//     is in the ⋯ menu.)
//   2 Reading: the 6 pages as the client will see them, to scroll through; click a paragraph
//     and it becomes a text box in the same place (word count, Rewrite, Done). Beside the
//     pages: the cards photo, the PDF and Send on WhatsApp; Mark as sent finishes the booking.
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
const STEPS = ['Card notes', 'Reading'];
// the 8 notes' labels in Card notes
const NOTE_LABELS = [`Greatest lesson of ${YEAR - 1}`, `What ${YEAR} looks like`, 'Love', 'Love advice', 'Career', 'Career advice', 'Money opportunities', 'Money to watch out for'];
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
const when = (iso: string) => sayDate(new Date(iso), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
// +62 812 0000 1148
const showNumber = (d: string) => (d.startsWith('62') ? `+62 ${d.slice(2, 5)} ${d.slice(5, 9)} ${d.slice(9)}`.trim() : `+${d}`);

const SMALL = 'text-[13px] max-sm:text-[12px] text-text-subtle';
const LINK = 'text-[13px] max-sm:text-[12px] font-semibold text-lilac hover:underline disabled:opacity-40 disabled:no-underline';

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
    const [writingFor, setWritingFor] = useState(0); // seconds since Write it out was pressed
    const [busy, setBusy] = useState(false);
    const [manual, setManual] = useState(false);
    const pageBoxes = useRef<(HTMLDivElement | null)[]>([]);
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

    // the step shown: Card notes (0) until something is written, then the Reading (1)
    const [view, setView] = useState<0 | 1>(() => (saved?.texts?.length === 8 && filled(saved.texts) > 0 ? 1 : 0));
    const stepDone = (k: number) => (k === 0 ? written : done);
    const canGo = (k: number) => (k === 0 ? true : written);
    // the paragraph open as a text box in the pages (null: none)
    const [editing, setEditing] = useState<number | null>(null);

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
        if (editing !== null) return; // (drawn again on Done, so the box doesn't move while typing)
        let off = false;
        const id = window.setTimeout(() => {
            drawPages({ name: name.trim() || ' ', texts: texts.map((x) => x.trim() || ' '), photo })
                .then((c) => { if (!off) setPages(c); })
                .catch(() => { /* the preview tries again on the next change */ });
        }, 500);
        return () => { off = true; window.clearTimeout(id); };
    }, [name, texts, photo, written, editing]);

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
            setEditing(null);
            setView(1);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The writing didn’t work. Try again.', 'error'); }
        setWriting(false);
    };

    const choosePhoto = (f: File | undefined) => {
        if (!f) return;
        const i = new Image();
        i.onload = async () => {
            setPhoto(i);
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
        setName((booking.name || '').trim()); setPoints(EMPTY8()); setTexts(EMPTY8()); setManual(false); setPhoto(null); setPdfSize(0); setView(0); setEditing(null); setUndo(null);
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
    const editingRef = useRef(editing);
    editingRef.current = editing;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="menu"]')) { if (editingRef.current !== null) { e.stopPropagation(); setEditing(null); } else closeRef.current(); } };
        // (on the page, before anything else hears it: an open ⋯ menu takes Escape for itself)
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, []);

    const theme = document.querySelector('.admin-shell[data-theme]')?.getAttribute('data-theme') || 'light';
    const BTN = 'inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-[13px] font-semibold max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px] whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
    const PRIMARY = `${BTN} bg-lilac border border-lilac text-white hover:opacity-90`;
    const OUTLINE = `${BTN} border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover`;
    // a phone's 44px buttons
    const P_BTN = "relative inline-flex items-center justify-center gap-2 h-[36px] rounded-[10px] border text-[15px] max-sm:text-[14px] font-semibold whitespace-nowrap disabled:opacity-50 before:content-[''] before:absolute before:inset-x-0 before:-inset-y-0.5";
    const P_OUT = `${P_BTN} border-adm-line-2 bg-surface-1 text-text-light`;

    // ---- the parts of the popup ----

    const head = (
        <header className="shrink-0 flex items-center justify-between gap-3 px-6 py-4 max-sm:px-4 max-sm:pt-2.5 max-sm:pb-1.5 border-b border-adm-line">
            <h2 className="max-sm:hidden min-w-0 truncate font-serif text-[24px] font-bold text-text-light">New Year Reading · {(name || booking.name || '').trim() || 'No name yet'}</h2>
            {/* on a phone a short title: "Ayu's 2027 reading" */}
            {/* (on the pages, a back arrow to the card notes: the one line on top, the board 'Admin on mobile') */}
            <span className="sm:hidden min-w-0 flex items-center">
                {view === 1 && <button type="button" aria-label="Back to the card notes" onClick={() => { setEditing(null); setView(0); }} className="shrink-0 grid place-items-center w-[40px] h-[44px] -ml-3 text-text-light"><ChevronLeft size={22} /></button>}
                <h2 className="min-w-0 truncate font-serif text-[22px] max-sm:text-[18px] font-bold text-text-light">{first ? `${first}’s ${YEAR} reading` : `${YEAR} reading`}</h2>
            </span>
            <div className="shrink-0 flex items-center gap-3 max-sm:gap-0 max-sm:-mr-2.5">
                <span className={`${SMALL} hidden sm:inline`} aria-live="polite">
                    {save === 'saving' ? 'Saving…' : save === 'error' ? <button type="button" onClick={() => saveNow()} className="font-semibold due-soon-text hover:underline">Not saved · Try again</button>
                        : savedAt ? `Saved ${clock(savedAt)}` : ''}
                </span>
                <RowMenu label="More for this reading" phoneBare items={[
                    ...(!written ? [{ label: 'Write it myself, without AI', icon: <PenLine size={14} />, onSelect: () => { setManual(true); setView(1); setEditing(0); } }] : []),
                    ...(written && pointsDone === 8 ? [{ label: 'Write all 8 again…', icon: <Sparkles size={14} />, onSelect: write, disabled: writing || rewriting !== null }] : []),
                    { label: 'Clear reading…', icon: <RotateCcw size={14} />, onSelect: clearReading },
                ]} />
                <button type="button" aria-label="Close" title="Close: back to where you were" onClick={onClose}
                    className="grid place-items-center w-8 h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover transition-colors max-sm:w-[36px] max-sm:h-[36px] max-sm:border-0 max-sm:bg-transparent"><X size={17} className="max-sm:w-5 max-sm:h-5" /></button>
            </div>
        </header>
    );

    // 1 Card notes —— 2 Reading
    const steps = (
        <ol className={`shrink-0 flex items-center px-6 py-3.5 max-sm:px-4 border-b border-adm-line ${view === 1 ? 'max-sm:hidden' : ''}`} aria-label="Steps">
            {STEPS.map((label, k) => {
                const on = view === k, isDone = stepDone(k) && !on;
                return (
                    <li key={label} className="contents">
                        {k > 0 && <span aria-hidden className={`flex-1 h-0.5 mx-3.5 rounded-full ${stepDone(k - 1) ? 'bg-sage' : 'bg-adm-line'}`} />}
                        <button type="button" onClick={() => { if (canGo(k)) { setEditing(null); setView(k as 0 | 1); } }} disabled={!canGo(k)} aria-current={on ? 'step' : undefined}
                            className="shrink-0 inline-flex items-center gap-[9px] rounded-lg disabled:cursor-default">
                            <span className={`grid place-items-center w-[22px] h-[22px] rounded-full text-[12px] font-bold ${isDone ? 'bg-sage text-white' : on ? 'bg-lilac text-white' : 'border-[1.5px] border-adm-line-2 text-text-subtle'}`}>
                                {isDone ? <Check size={13} strokeWidth={3} /> : k + 1}
                            </span>
                            <span className={`text-[14px] max-sm:text-[13px] ${on ? 'font-bold text-text-light' : isDone ? 'font-semibold text-text-light' : 'font-semibold text-text-subtle'}`}>{label}</span>
                        </button>
                    </li>
                );
            })}
        </ol>
    );

    // ---- step 1: only the notes, 9 short lines ----
    const noteRow = (key: string, label: string, field: React.ReactNode) => (
        <div key={key} className="grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] gap-x-5 gap-y-1 items-center min-h-[52px] py-1 sm:py-0">
            <label htmlFor={`nyr-${key}`} className="text-[14px] max-sm:text-[13px] text-text-light">{label}</label>
            {field}
        </div>
    );
    const INPUT = 'w-full h-9 max-sm:h-[36px] max-sm:rounded-[10px] rounded-lg border border-adm-line-2 bg-surface-1 px-3.5 text-[14px] max-sm:text-[13px] text-text-light placeholder:text-text-subtle/60 focus:border-lilac focus:outline-none focus:ring-2 focus:ring-lilac/15';
    const stepNotes = (
        <div className="flex-1 min-h-0 overflow-y-auto" data-lenis-prevent>
            <div className="w-full max-w-[760px] mx-auto px-6 max-sm:px-4 sm:px-0 pt-5 pb-6">
                {local && (
                    <div className="mb-3 rounded-lg bg-lilac/[0.06] px-3 py-2.5 text-[13.5px] max-sm:text-[12.5px] text-text-light flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="min-w-0 flex-1">A reading from before is kept in this browser{local.name.trim() ? ` (for ${local.name.trim()})` : ''}, {filled(local.texts) ? `${filled(local.texts)} of 8 written` : `${filled(local.points)} of 8 notes in`}.</span>
                        <button type="button" onClick={useLocal} className="font-semibold text-lilac hover:underline">Use it here</button>
                        <button type="button" onClick={dropLocal} className="text-text-subtle hover:text-text-light hover:underline">Delete it</button>
                    </div>
                )}
                {noteRow('name', 'Client’s name', <input id="nyr-name" value={name} onChange={(e) => setName(e.target.value)} onPaste={onPaste} placeholder="As it shows on the cover" className={INPUT} />)}
                {NOTE_LABELS.map((label, i) => noteRow(`p${i}`, label,
                    <input id={`nyr-p${i}`} value={points[i]} onChange={(e) => setAt(setPoints, i, e.target.value)} onPaste={onPaste} placeholder={PARTS[i].hint} className={INPUT} />))}
            </div>
        </div>
    );

    // ---- step 2: the pages, and beside them the photo, the PDF and Send ----

    // a paragraph open in the pages: a text box in the same place
    const openBox = (i: number) => {
        const n = words(texts[i]);
        const count = !n ? 'text-text-subtle' : n > AIM_MAX ? 'text-[#A8452F]' : n < AIM_MIN ? 'due-soon-text' : 'text-text-subtle';
        return (
            <div className="relative z-10 -mx-3.5 px-3 py-2.5 bg-white border-2 border-lilac rounded-[10px] shadow-[0_6px_20px_rgba(31,26,43,0.16)]" onClick={(e) => e.stopPropagation()}>
                {rewriting === i ? (
                    <div className="space-y-2.5 py-1" aria-hidden>{[92, 86, 90, 70, 55].map((w, k) => <div key={k} className="h-2.5 rounded-full bg-lilac/20 animate-pulse" style={{ width: `${w}%` }} />)}</div>
                ) : (
                    <textarea autoFocus value={texts[i]} aria-label={`${PART_NAMES[i]}: paragraph`} placeholder="Write this paragraph here."
                        onChange={(e) => { setAt(setTexts, i, e.target.value); if (undo?.i === i) setUndo(null); }}
                        className="block w-full resize-none [field-sizing:content] min-h-[120px] bg-transparent border-0 p-0 text-[2.96cqw] leading-[1.64] text-[#2c2747] focus:outline-none"
                        style={{ fontFamily: '"NYR Switzer", Inter, sans-serif' }} />
                )}
                <div className="flex items-center justify-between gap-3 mt-2.5 pt-2.5 border-t border-adm-line">
                    <span className={`text-[12.5px] max-sm:text-[12px] tabular-nums ${count}`}>{n} {n === 1 ? 'word' : 'words'}, aim for {AIM_MIN}–{AIM_MAX}</span>
                    <span className="flex items-center gap-3.5">
                        {undo?.i === i && <button type="button" onClick={undoRewrite} className="inline-flex items-center gap-1 text-[13px] max-sm:text-[12px] font-semibold text-text-light hover:underline"><Undo2 size={12} />Undo</button>}
                        <button type="button" onClick={() => rewriteOne(i)} disabled={rewriting !== null || !points[i].trim()}
                            title={points[i].trim() ? 'Write only this paragraph again, from its card note' : 'Add its card note first'} className={LINK}>↻ Rewrite</button>
                        <button type="button" onClick={() => setEditing(null)} className={OUTLINE}>Done</button>
                    </span>
                </div>
            </div>
        );
    };
    // a page, with its paragraphs clickable (pages 2 to 5)
    const pageView = (c: HTMLCanvasElement, k: number) => {
        const boxes = paraBoxes.get(c) || [];
        return (
            <div key={k} className="relative w-full aspect-[9/16] rounded-md bg-[#FBF8F2] [container-type:inline-size] shadow-[0_4px_14px_rgba(31,26,43,0.18)]">
                <div ref={(el) => { pageBoxes.current[k] = el; if (el && el.firstChild !== c) { c.className = 'block w-full h-auto rounded-md'; el.replaceChildren(c); } }} className="absolute inset-0 overflow-hidden rounded-md" />
                {boxes.map((b, j) => {
                    const i = (k - 1) * 2 + j;
                    const style = { left: `${PARA_X.left * 100}%`, right: `${(1 - PARA_X.right) * 100}%`, top: `${b.top * 100}%` };
                    return editing === i ? (
                        <div key={j} className="absolute" style={style}>{openBox(i)}</div>
                    ) : (
                        <button key={j} type="button" onClick={(e) => { e.stopPropagation(); setEditing(i); }} title="Click to change this paragraph" aria-label={`Change ${PART_NAMES[i]}`}
                            className={`absolute -mx-2 -my-1 rounded-md transition-colors hover:bg-lilac/[0.06] hover:ring-2 hover:ring-lilac/40 ${texts[i].trim() ? '' : 'ring-2 ring-dashed ring-lilac/40 bg-lilac/[0.04]'}`}
                            style={{ ...style, height: `max(2.5rem, ${(b.bottom - b.top) * 100}%)`, width: `calc(${(PARA_X.right - PARA_X.left) * 100}% + 1rem)`, right: undefined }}>
                            {!texts[i].trim() && <span className="text-[13px] max-sm:text-[12px] font-semibold text-lilac">Click to write {PART_NAMES[i]}</span>}
                        </button>
                    );
                })}
            </div>
        );
    };
    const sideRow = (label: string, middle: React.ReactNode, action: React.ReactNode, last = false) => (
        <div className={`grid grid-cols-[80px_minmax(0,1fr)] gap-x-3 items-center py-[18px] ${last ? '' : 'border-b border-adm-line'}`}>
            <span className="text-[13px] max-sm:text-[12px] text-text-subtle">{label}</span>
            <span className="min-w-0 text-[14px] max-sm:text-[13px] text-text-light truncate">{middle}</span>
            <span className="col-span-2 mt-3 grid">{action}</span>
        </div>
    );
    const stepReading = (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            <div className="relative md:w-[60%] md:shrink-0 min-h-0 max-sm:flex-1 bg-[#EEE8F4] overflow-y-auto" data-lenis-prevent onClick={() => setEditing(null)}>
                <div className="flex flex-col items-center gap-5 py-6 px-5 max-sm:gap-3.5 max-sm:py-3.5 max-sm:px-4">
                    {writing ? (
                        <div className="w-full max-w-[560px] aspect-[9/16] rounded-md bg-white/70 flex flex-col items-center justify-center gap-3 text-[14px] max-sm:text-[13px] text-text-subtle">
                            <Loader2 size={22} className="animate-spin text-lilac" />{writingStep}
                        </div>
                    ) : pages.length === 6 ? pages.map((c, k) => <div key={k} className="w-full max-w-[560px]">{pageView(c, k)}</div>)
                        : <div className="w-full max-w-[560px] aspect-[9/16] rounded-md bg-white/60 animate-pulse" />}
                </div>
            </div>
            {/* (on a phone these are the buttons at the bottom instead) */}
            <div className="flex-1 min-w-0 px-7 py-1.5 overflow-y-auto max-sm:hidden" data-lenis-prevent>
                {sideRow('Cards photo',
                    photo ? <img src={photo.src} alt="Cards photo" className="block w-[76px] h-[52px] rounded-md object-cover" /> : <span className="text-text-subtle">No photo yet</span>,
                    <button type="button" onClick={() => fileRef.current?.click()} disabled={photoSave === 'saving'} className={OUTLINE}>{photoSave === 'saving' ? 'Saving…' : photo ? 'Change photo' : 'Add photo'}</button>)}
                {sideRow('PDF',
                    pdfSize ? `6 pages, ${(pdfSize / 1048576).toFixed(1)} MB` : '6 pages',
                    <button type="button" onClick={download} disabled={!allWritten || busy} className={OUTLINE}>{busy ? <><Loader2 size={14} className="animate-spin" />Making…</> : 'Download PDF'}</button>)}
                {sideRow('Send to',
                    wa ? showNumber(wa) : email || <span className="text-text-subtle">No WhatsApp or email</span>,
                    sendHref ? (
                        <a href={sendHref} target="_blank" rel="noopener noreferrer" title={`Opens ${wa ? 'the chat' : 'an email'} with a short note typed in; attach the PDF you downloaded`}
                            className={wa ? WA_BTN : OUTLINE}>
                            {wa ? <><WaLogo />WhatsApp</> : <><Mail size={14} />Email</>}
                        </a>
                    ) : <button type="button" disabled className={OUTLINE}>Send</button>, true)}
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => choosePhoto(e.target.files?.[0])} />
            </div>
        </div>
    );

    // the footer
    const missingNotes = points.map((x, i) => (x.trim() ? -1 : i)).filter((i) => i >= 0);
    const footLeft = writing ? (
        <span className="block">
            <span>{writingStep} <span className="text-text-subtle/70">{Math.floor(writingFor)} s, about 25 in all</span></span>
            <span className="mt-1.5 block h-1 w-full max-w-[220px] rounded-full bg-lilac/15 overflow-hidden" aria-hidden>
                <span className="block h-full bg-lilac transition-[width] duration-300 ease-out" style={{ width: `${writingPct}%` }} />
            </span>
        </span>
    ) : view === 0 ? (
        <button type="button" onClick={pasteWhole} className={LINK} title="Fills every card note from your whole message (Name, then 1 to 8)">Paste the whole message</button>
    ) : (
        <button type="button" onClick={() => { setEditing(null); setView(0); }} className={LINK}>‹ Back to card notes</button>
    );
    const footRight = view === 0 ? (
        written ? <button type="button" onClick={() => setView(1)} className={PRIMARY}>Next: Reading</button>
            : <button type="button" onClick={write} disabled={writing || pointsDone < 8} aria-busy={writing}
                title={pointsDone < 8 ? `Fill in all 8 card notes first (${missingNotes.length} to go)` : undefined}
                className={`${PRIMARY} ${writing ? '!opacity-100 !cursor-wait' : ''}`}>{writing && <Loader2 size={15} className="animate-spin" />}{writing ? 'Writing…' : 'Write it out'}</button>
    ) : done ? (<>
        <span className={SMALL}>{sentAt ? `Sent ${when(sentAt)}` : 'Marked done'}</span>
        <button type="button" onClick={onClose} className={PRIMARY}>Close</button>
    </>) : (
        <button type="button" onClick={markSent} disabled={marking || !allWritten} title={!allWritten ? 'Write all 8 paragraphs and the name first' : undefined} className={PRIMARY}>
            {marking && <Loader2 size={15} className="animate-spin" />}Mark as sent
        </button>
    );

    return createPortal(
        <div className="admin-shell fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-3 text-text-light font-sans" data-theme={theme} role="presentation">
            <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
            <div role="dialog" aria-modal="true" aria-label={`New Year Reading for ${(name || booking.name || '').trim()}`}
                className="relative w-full sm:max-w-[70rem] h-[calc(100%-34px)] sm:h-[min(50rem,96vh)] flex flex-col bg-surface-1 border border-adm-line-2 rounded-t-[20px] sm:rounded-[14px] shadow-2xl overflow-hidden">
                {head}
                {steps}
                <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:overflow-hidden" data-lenis-prevent>
                    {view === 0 ? stepNotes : stepReading}
                </div>
                {/* on a phone, on the pages: one row — the cards photo and the PDF as icons, WhatsApp, Mark as sent (the board) */}
                {view === 1 && (
                    <footer className="sm:hidden shrink-0 flex gap-2 px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] border-t border-adm-line bg-surface-1">
                        <button type="button" aria-label={photoSave === 'saving' ? 'Saving the photo' : 'Cards photo'} title="Cards photo" onClick={() => fileRef.current?.click()} disabled={photoSave === 'saving'} className={`${P_OUT} shrink-0 w-[40px]`}>{photoSave === 'saving' ? <Loader2 size={17} className="animate-spin" /> : <ImageIcon size={17} />}</button>
                        <button type="button" aria-label="Download the PDF" title="Download the PDF" onClick={download} disabled={!allWritten || busy} className={`${P_OUT} shrink-0 w-[40px]`}>{busy ? <Loader2 size={17} className="animate-spin" /> : <FileDown size={17} />}</button>
                        {sendHref ? <a href={sendHref} target="_blank" rel="noopener noreferrer" className={`${P_BTN} flex-1 min-w-0 ${wa ? 'bg-[#25D366] border-[#25D366] text-[#1F1A2B]' : 'border-adm-line-2 bg-surface-1 text-text-light'}`}>{wa ? <WaLogo size={16} /> : <Mail size={17} />}{wa ? 'WhatsApp' : 'Email'}</a>
                            : <button type="button" disabled className={`${P_OUT} flex-1 min-w-0`}>Send</button>}
                        {done ? <button type="button" onClick={onClose} className={`${P_BTN} flex-1 min-w-0 bg-lilac border-lilac text-white`}>{sentAt ? `Sent ${when(sentAt)}` : 'Close'}</button>
                            : <button type="button" onClick={markSent} disabled={marking || !allWritten} className={`${P_BTN} flex-1 min-w-0 bg-lilac border-lilac text-white`}>{marking && <Loader2 size={17} className="animate-spin" />}Mark as sent</button>}
                    </footer>
                )}
                <footer className={`shrink-0 flex items-center justify-between gap-4 px-6 py-3.5 max-sm:px-4 border-t border-adm-line bg-adm-hover ${view === 1 ? 'max-sm:hidden' : ''}`}>
                    <div className={`min-w-0 flex-1 ${SMALL}`} aria-live="polite">{footLeft}</div>
                    <div className="shrink-0 flex items-center gap-2.5">{footRight}</div>
                </footer>
            </div>
        </div>,
        document.body,
    );
};

export default NewYearReadingView;
