import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseMessage, writeOut, drawPages, makePdf, PART_NAMES, YEAR } from './lib/newYearReading';

// New Year reading (the "New Year Reading maker" board): one page, three steps.
// 1 the points (same message Sasa used to send: Name, then 1-8) -> Write it out,
// 2 the written text (editable), 3 the cards photo; the pages preview beside them and
// Download PDF. Nothing is saved on the server: the two boxes are kept in this browser
// until "Start a new reading", the photo only while the page is open.

const KEEP = 'mt:new-year-reading';
const BOX = 'w-full rounded-xl border border-adm-line-2 bg-surface-1 px-4 py-3 text-[15px] leading-relaxed text-text-light focus:border-lilac focus:outline-none';
const STEP = 'font-[Alegreya,serif] text-[26px] font-bold text-lilac leading-none';
const EXAMPLE = `Name: \n1. \n2. \n3. \n4. \n5. \n6. \n7. \n8. `;

const kept = (): { points: string; text: string } => {
    try { return { points: '', text: '', ...JSON.parse(localStorage.getItem(KEEP) || '{}') }; } catch { return { points: '', text: '' }; }
};

const NewYearReadingView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [points, setPoints] = useState(() => kept().points || EXAMPLE);
    const [text, setText] = useState(() => kept().text);
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
    const [photoName, setPhotoName] = useState('');
    const [writing, setWriting] = useState(false);
    const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
    const [page, setPage] = useState(0);
    const [busy, setBusy] = useState(false);
    const previewRef = useRef<HTMLDivElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => { localStorage.setItem(KEEP, JSON.stringify({ points, text })); }, [points, text]);

    const p = useMemo(() => parseMessage(points), [points]);
    const t = useMemo(() => parseMessage(text), [text]);
    const missingPoints = p.parts.map((x, i) => (x ? 0 : i + 1)).filter(Boolean);
    const missingText = t.parts.map((x, i) => (x ? 0 : i + 1)).filter(Boolean);
    const canWrite = !missingPoints.length && !writing;
    const canDownload = !!p.name && !missingText.length && !busy;

    // redraw the preview a moment after typing stops
    useEffect(() => {
        if (!text.trim()) { setPages([]); return; }
        let off = false;
        const id = window.setTimeout(() => {
            drawPages({ name: p.name || ' ', texts: t.parts.map((x) => x || ' '), photo })
                .then((c) => { if (!off) setPages(c); })
                .catch(() => { /* the preview tries again on the next change */ });
        }, 500);
        return () => { off = true; window.clearTimeout(id); };
    }, [p.name, t, photo, text]);

    // show the chosen page
    useEffect(() => {
        const box = previewRef.current;
        if (!box) return;
        box.replaceChildren();
        const c = pages[page];
        if (c) { c.className = 'w-full h-auto block'; box.appendChild(c); }
    }, [pages, page]);

    const write = async () => {
        if (text.trim() && !window.confirm('Write it out again? The text in box 2 will be replaced.')) return;
        setWriting(true);
        try {
            setText(await writeOut(p.parts));
            setPage(1);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The writing didn’t work. Try again.', 'error'); }
        setWriting(false);
    };

    const choosePhoto = (f: File | undefined) => {
        if (!f) return;
        const url = URL.createObjectURL(f);
        const i = new Image();
        i.onload = () => { setPhoto(i); setPhotoName(f.name); setPage(5); };
        i.onerror = () => showToast('That photo couldn’t be opened. Try a JPG or PNG.', 'error');
        i.src = url;
    };

    const download = async () => {
        setBusy(true);
        try {
            const c = await drawPages({ name: p.name, texts: t.parts, photo });
            const blob = await makePdf(c);
            const url = URL.createObjectURL(blob);
            const a = Object.assign(document.createElement('a'), { href: url, download: `${p.name} New Year ${YEAR} Reading.pdf` });
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
        setBusy(false);
    };

    const startOver = () => {
        if (!window.confirm('Start a new reading? Both boxes and the photo will be cleared.')) return;
        setPoints(EXAMPLE); setText(''); setPhoto(null); setPhotoName(''); setPage(0);
        if (fileRef.current) fileRef.current.value = '';
    };

    const Step: React.FC<{ n: number; title: string; sub?: string }> = ({ n, title, sub }) => (
        <div className="flex items-baseline gap-3">
            <span className={STEP}>{n}</span>
            <div><h2 className="text-[18px] font-bold text-text-light">{title}</h2>{sub && <p className="text-[14px] text-text-subtle">{sub}</p>}</div>
        </div>
    );

    return (
        <div className="pt-20 lg:pt-8 p-4 md:px-8 pb-16">
            <div className="flex items-end justify-between gap-4">
                <h1 className="text-[34px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">New Year reading</h1>
                <button type="button" onClick={startOver} className="text-[14px] font-semibold text-lilac hover:underline">Start a new reading</button>
            </div>

            <div className="mt-6 flex flex-col xl:flex-row gap-8">
                <div className="flex-1 min-w-0 space-y-4">
                    <Step n={1} title="Your points" sub="Same as your message: Name, then 1 to 8." />
                    <textarea value={points} onChange={(e) => setPoints(e.target.value)} rows={10} spellCheck={false}
                        aria-label="Your points" className={BOX} />
                    <div className="flex flex-wrap items-center gap-3">
                        <button type="button" onClick={write} disabled={!canWrite}
                            className="rounded-xl bg-lilac text-white px-6 py-3 text-[15px] font-semibold hover:bg-lilac/90 transition-colors disabled:opacity-50">
                            {writing ? 'Writing…' : 'Write it out'}
                        </button>
                        <span className="text-[14px] text-text-subtle">
                            {writing ? 'About 20 seconds' : !p.name ? 'Add the name on the first line' : missingPoints.length ? `Still empty: ${missingPoints.join(', ')}` : 'About 20 seconds'}
                        </span>
                    </div>

                    <div className="pt-4"><Step n={2} title="The written text" sub="Appears here by itself. Change any word you like." /></div>
                    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14}
                        aria-label="The written text" placeholder="The full text will appear here." className={BOX} />
                    {text.trim() && missingText.length > 0 && (
                        <p className="text-[14px] text-[#A8452F]">Missing in the text: {missingText.map((n) => `${n} (${PART_NAMES[n - 1]})`).join(', ')}</p>
                    )}

                    <div className="pt-4"><Step n={3} title="Cards photo" /></div>
                    <div className="flex items-center gap-4">
                        {photo && <img src={photo.src} alt="" className="h-14 w-20 rounded-lg object-cover" />}
                        <button type="button" onClick={() => fileRef.current?.click()} className="text-[15px] font-semibold text-lilac hover:underline">
                            {photo ? 'Change photo' : 'Choose photo'}
                        </button>
                        {photoName && <span className="text-[14px] text-text-subtle truncate">{photoName}</span>}
                        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => choosePhoto(e.target.files?.[0])} />
                    </div>
                </div>

                <div className="xl:w-[340px] flex-none flex flex-col items-center gap-3 xl:pt-12">
                    <div className="relative w-[300px] aspect-[9/16] rounded overflow-hidden bg-adm-hover shadow-[0_10px_30px_rgba(37,27,58,0.22)]">
                        {/* the page itself goes in here (a canvas, put in by hand) */}
                        <div ref={previewRef} role="img" aria-label={`Preview, page ${page + 1} of 6`} className="absolute inset-0" />
                        {!pages.length && <span className="absolute inset-0 flex items-center justify-center px-8 text-center text-[14px] text-text-subtle">The pages show here once there’s text.</span>}
                    </div>
                    <div className="flex items-center gap-2 text-[14px] text-text-subtle">
                        <button type="button" aria-label="Previous page" onClick={() => setPage((k) => Math.max(0, k - 1))} disabled={page === 0}
                            className="p-2 rounded-lg hover:bg-adm-hover disabled:opacity-30"><ChevronLeft size={18} /></button>
                        <span>Page {page + 1} of 6</span>
                        <button type="button" aria-label="Next page" onClick={() => setPage((k) => Math.min(5, k + 1))} disabled={page === 5}
                            className="p-2 rounded-lg hover:bg-adm-hover disabled:opacity-30"><ChevronRight size={18} /></button>
                    </div>
                    <button type="button" onClick={download} disabled={!canDownload}
                        className="w-[300px] rounded-xl bg-lilac text-white px-6 py-3 text-[15px] font-semibold hover:bg-lilac/90 transition-colors disabled:opacity-50">
                        {busy ? 'Making the PDF…' : 'Download PDF'}
                    </button>
                    {!photo && text.trim() && <p className="text-[13px] text-text-subtle">No cards photo yet: the last page will be without it.</p>}
                </div>
            </div>
        </div>
    );
};

export default NewYearReadingView;
