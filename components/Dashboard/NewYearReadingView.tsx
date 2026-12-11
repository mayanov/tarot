import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, ImagePlus, Download, Check, Loader2 } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import { parseMessage, writeOut, drawPages, makePdf, YEAR } from './lib/newYearReading';

// New Year reading: the client's name, then the 8 parts, each one a labelled row (the part's
// title, your short points, and, once written, the paragraph you can still change). The pages
// preview beside it and Download PDF binds them. Nothing is saved on the server: the name,
// points and text stay in this browser until "Start a new reading", the photo only while the
// page is open. Pasting a whole message (Name, then 1-8) into any box fills every box.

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

interface Kept { name: string; points: string[]; texts: string[] }
const kept = (): Kept => {
    try {
        const v2 = localStorage.getItem(KEEP);
        if (v2) { const k = JSON.parse(v2); return { name: k.name || '', points: k.points || EMPTY8(), texts: k.texts || EMPTY8() }; }
        // the first version kept two big boxes of text: read them once
        const old = JSON.parse(localStorage.getItem(OLD_KEEP) || '{}');
        const p = parseMessage(old.points || ''), t = parseMessage(old.text || '');
        return { name: p.name, points: p.parts, texts: t.parts };
    } catch { return { name: '', points: EMPTY8(), texts: EMPTY8() }; }
};

const INPUT = 'w-full rounded-lg border border-adm-line-2 bg-white/60 px-3 py-2 text-[15px] leading-relaxed text-text-light placeholder:text-text-subtle/60 focus:border-lilac focus:outline-none';
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// what the button says while the paragraphs are being written (about 20-30 s), one after another
const WRITING_STEPS = ['Reading your points…', 'Writing General overview…', 'Writing Love…', 'Writing Career…', 'Writing Money & luck…', 'Polishing the words…', 'Almost done…'];

const NewYearReadingView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const first = useMemo(kept, []);
    const [name, setName] = useState(first.name);
    const [points, setPoints] = useState<string[]>(first.points);
    const [texts, setTexts] = useState<string[]>(first.texts);
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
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

    useEffect(() => { localStorage.setItem(KEEP, JSON.stringify({ name, points, texts })); }, [name, points, texts]);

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

    const write = async () => {
        if (written && !window.confirm('Write all 8 again? The paragraphs below will be replaced.')) return;
        setWriting(true);
        try {
            setTexts(parseMessage(await writeOut(points)).parts);
            setPage(1);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The writing didn’t work. Try again.', 'error'); }
        setWriting(false);
    };

    const choosePhoto = (f: File | undefined) => {
        if (!f) return;
        const i = new Image();
        i.onload = () => { setPhoto(i); setPage(5); };
        i.onerror = () => showToast('That photo couldn’t be opened. Try a JPG or PNG.', 'error');
        i.src = URL.createObjectURL(f);
    };

    const download = async () => {
        setBusy(true);
        try {
            const c = await drawPages({ name: name.trim(), texts, photo });
            const url = URL.createObjectURL(await makePdf(c));
            const a = Object.assign(document.createElement('a'), { href: url, download: `${name.trim()} New Year ${YEAR} Reading.pdf` });
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };

    const startOver = () => {
        if (!window.confirm('Start a new reading? The name, points, text and photo will be cleared.')) return;
        setName(''); setPoints(EMPTY8()); setTexts(EMPTY8()); setManual(false); setPhoto(null); setPage(0);
        if (fileRef.current) fileRef.current.value = '';
    };

    const writeHint = writing ? 'Writing all 8 paragraphs, about 20 seconds…'
        : pointsDone < 8 ? `${pointsDone} of 8 filled in`
        : written ? 'Your edits below are kept unless you write again.' : 'All 8 filled in. Ready to write.';

    return (
        <div className="pt-20 lg:pt-8 p-4 md:px-8 pb-16">
            {/* stays at the top while scrolling the parts (below the phone's top bar) */}
            <div ref={headRef} className={`sticky top-14 lg:top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-bg-deep transition-shadow ${stuck ? 'shadow-[0_8px_16px_-14px_rgba(37,27,58,0.35)] border-b border-adm-line-2' : 'border-b border-transparent'}`}>
                <PageHeader title="New Year reading" note="Type the client’s name and your points for each part. Tip: paste your whole message (Name, then 1 to 8) into any box and it fills them all.">
                    <Button variant="ghost" onClick={startOver}>Start a new reading</Button>
                </PageHeader>
            </div>

            <div className="mt-3 flex flex-col xl:flex-row gap-8 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                    <Card className="p-5">
                        <div className="flex flex-col sm:flex-row gap-5">
                            <div className="flex-1 min-w-0">
                                <label htmlFor="nyr-name" className="block text-[15px] font-semibold text-text-light">Client’s name</label>
                                <input id="nyr-name" value={name} onChange={(e) => setName(e.target.value)} onPaste={onPaste} onFocus={() => setPage(0)}
                                    placeholder="As it should show on the cover" className={`${INPUT} mt-2 text-[18px] font-semibold`} />
                            </div>
                            {/* the cards photo, for the last page, chosen at the start with the name */}
                            <div className="sm:w-[220px] flex-none">
                                <span className="block text-[15px] font-semibold text-text-light">Cards photo</span>
                                <button type="button" onClick={() => { fileRef.current?.click(); setPage(5); }}
                                    className="mt-2 w-full flex items-center gap-3 rounded-xl border border-dashed border-adm-line-3 px-3 py-2 text-left hover:border-lilac hover:bg-lilac/[0.04] transition-colors">
                                    {photo
                                        ? <img src={photo.src} alt="Cards photo" className="h-10 w-10 rounded-md object-cover" />
                                        : <span className="h-10 w-10 rounded-md bg-adm-hover flex items-center justify-center text-text-subtle"><ImagePlus size={18} /></span>}
                                    <span className="text-[14px] font-semibold text-lilac">{photo ? 'Change photo' : 'Add photo'}</span>
                                </button>
                                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => choosePhoto(e.target.files?.[0])} />
                            </div>
                        </div>
                        <p className="mt-3 text-[13px] text-text-subtle">Tip: paste your whole message (Name, then 1 to 8) into any box and every box fills in.</p>
                    </Card>

                    {GROUPS.map((g, gi) => (
                        <Card key={g.title} className="p-5">
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 className="font-[Alegreya,serif] text-[22px] font-bold text-lilac">{g.title}</h2>
                                <span className="text-[12.5px] text-text-subtle">Page {gi + 2}</span>
                            </div>
                            <div className="mt-2 divide-y divide-adm-line-2">
                                {g.parts.map((part, pi) => {
                                    const i = gi * 2 + pi;
                                    return (
                                        <div key={i} className="py-4 first:pt-2 last:pb-0" onFocus={() => setPage(gi + 1)}>
                                            <div className="flex items-center gap-2">
                                                {points[i].trim()
                                                    ? <Check size={15} className="text-lilac shrink-0" aria-hidden />
                                                    : <span className="h-[15px] w-[15px] shrink-0 rounded-full border border-adm-line-3" aria-hidden />}
                                                <label htmlFor={`nyr-p${i}`} className="text-[15px] font-semibold text-text-light">{part.label}</label>
                                            </div>
                                            <textarea id={`nyr-p${i}`} value={points[i]} onChange={(e) => setAt(setPoints, i, e.target.value)} onPaste={onPaste}
                                                rows={2} placeholder={part.hint} className={`${INPUT} mt-2 resize-y`} />
                                            {writing && (
                                                <div className="mt-3 space-y-2 rounded-xl bg-lilac/[0.05] p-3" aria-hidden>
                                                    <div className="h-2.5 w-[92%] rounded-full bg-lilac/20 animate-pulse" />
                                                    <div className="h-2.5 w-[85%] rounded-full bg-lilac/20 animate-pulse [animation-delay:150ms]" />
                                                    <div className="h-2.5 w-[60%] rounded-full bg-lilac/20 animate-pulse [animation-delay:300ms]" />
                                                </div>
                                            )}
                                            {written && !writing && (
                                                <div className="mt-3">
                                                    <div className="flex items-center justify-between text-[12.5px] text-text-subtle">
                                                        <label htmlFor={`nyr-t${i}`}>Written paragraph</label>
                                                        <span className={words(texts[i]) > 100 ? 'text-[#A8452F]' : ''}>{texts[i].trim() ? `${words(texts[i])} words` : 'Empty'}</span>
                                                    </div>
                                                    <textarea id={`nyr-t${i}`} value={texts[i]} onChange={(e) => setAt(setTexts, i, e.target.value)}
                                                        rows={5} placeholder="Write this paragraph here."
                                                        className={`${INPUT} mt-1 resize-y bg-lilac/[0.04] ${texts[i].trim() ? '' : 'border-[#A8452F]/50'}`} />
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    ))}

                    {/* stays at the bottom while scrolling the parts (above the phone's tab bar) */}
                    <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 z-10 -mx-2 px-2 py-3 bg-bg-deep border-t border-adm-line-2 shadow-[0_-8px_16px_-14px_rgba(37,27,58,0.35)] flex flex-wrap items-center gap-4">
                        <Button onClick={write} disabled={!canWrite} aria-busy={writing}
                            className={`relative overflow-hidden px-6 py-3 text-[15px] ${writing ? 'min-w-[260px] !opacity-100 !cursor-wait' : ''}`}>
                            {writing && (
                                <span aria-hidden className="absolute inset-y-0 left-0 bg-white/15 transition-[width] duration-300 ease-out" style={{ width: `${writingPct}%` }} />
                            )}
                            <span className="relative flex items-center gap-2">
                                {writing ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
                                <span aria-live="polite">{writing ? writingStep : written ? 'Write all 8 again' : 'Write it out'}</span>
                            </span>
                        </Button>
                        <span className="text-[14px] text-text-subtle">{writing ? `${Math.floor(writingFor)} s · usually 20 to 30 seconds` : writeHint}</span>
                        {!written && !writing && (
                            <button type="button" onClick={() => setManual(true)} className="text-[14px] text-lilac hover:underline">
                                or write them yourself
                            </button>
                        )}
                    </div>
                </div>

                <div className="w-full xl:w-[480px] flex-none xl:sticky xl:top-24">
                    <Card className="p-5 flex flex-col items-center gap-3">
                        <div className="relative w-[min(100%,440px,calc((100vh-17.5rem)*0.5625))] min-w-[260px] aspect-[9/16] rounded overflow-hidden bg-adm-hover shadow-[0_10px_30px_rgba(37,27,58,0.22)]">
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

                        <Button onClick={download} disabled={!canDownload} className="w-full py-3 text-[15px]">
                            <Download size={17} />{busy ? 'Making the PDF…' : 'Download PDF'}
                        </Button>
                        <p className="text-[13px] text-text-subtle text-center">
                            {!name.trim() ? 'Add the client’s name first.'
                                : textsDone < 8 ? `${textsDone} of 8 paragraphs written.`
                                : photo ? 'Ready.' : 'Ready. No cards photo yet, so the last page will be without it.'}
                        </p>
                    </Card>
                </div>
            </div>
        </div>
    );
};

export default NewYearReadingView;
