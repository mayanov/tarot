// New Year Reading maker: reads Sasa's message (Name + parts 1-8), draws the 6 branded pages
// on canvases in the browser and binds them into a PDF. Same look as the hand-made ones
// (new-year-reading/template/build.mjs in the project files): the skies, titles, footers and
// pencil divider are pictures made from that template (public/new-year-reading/), and the
// client's name, the text and the cards photo are drawn on top here, at the template's sizes.
// The cards photo is made small here (compressPhoto) and saved apart from the booking, so a
// sent reading can be drawn again (NewYearFinishedView).

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
const ASSETS = '/new-year-reading';

export const YEAR = 2027;
export const PART_NAMES = [
    'Greatest lesson of 2026', 'What 2027 looks like', 'Love, what to expect', 'Love, advice',
    'Career, what to expect', 'Career, advice', 'Money, opportunities', 'Money, watch out',
];
const HEADINGS = [
    `My greatest lesson of ${YEAR - 1}`, `What does my ${YEAR} look like?`,
    'What to expect in love', 'Advice for me in love',
    'What to expect in my career', 'Advice for me in my career',
    'Opportunities for me', 'Watch out for these things',
];

export interface Parsed { name: string; parts: string[] }

/** "Name: …" and the parts 1-8 ("1.", "1)", "1. Greatest lesson: …"), any wording around them */
export function parseMessage(msg: string): Parsed {
    const lines = msg.replace(/\r/g, '').split('\n');
    let name = '';
    const parts: string[][] = Array.from({ length: 8 }, () => []);
    let cur = -1;
    for (const line of lines) {
        const n = /^\s*(?:name|nama)\s*:\s*(.*)$/i.exec(line);
        if (n) { name = n[1].trim(); cur = -1; continue; }
        const m = /^\s*\**\s*([1-8])\s*[.)]\s*\**\s*(.*)$/.exec(line);
        if (m) {
            cur = Number(m[1]) - 1;
            let rest = m[2];
            // a label before a colon ("Greatest lesson of 2026: …") is dropped
            const label = /^([^:]{0,60}):\s*(.*)$/.exec(rest);
            if (label && !/[.!?]/.test(label[1])) rest = label[2];
            parts[cur] = rest ? [rest] : [];
            continue;
        }
        if (cur >= 0) parts[cur].push(line);
    }
    return { name, parts: parts.map((p) => p.join(' ').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()) };
}

/** the 8 points -> the 8 paragraphs, as "1. …\n\n2. …" */
export async function writeOut(points: string[]): Promise<string> {
    const res = await fetch(`${API_BASE}/api/admin/new-year-reading/write`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('authToken') || ''}` },
        body: JSON.stringify({ points }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The writing didn’t work this time. Try again in a minute.');
    return body.text as string;
}

// ---- drawing ------------------------------------------------------------------------------

const W = 1080, H = 1920, S = 1.5; // page size in the template's px; drawn at 1.5x (1620 x 2880)
const VIOLET = '#6B3FA0', TEXT = '#2c2747';
const ALEGREYA = 'NYR Alegreya', SWITZER = 'NYR Switzer';

let ready: Promise<Record<string, HTMLImageElement>> | null = null;
const img = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => fail(new Error(`Couldn’t load ${src}`));
    i.src = src;
});
/** fonts and the template pictures, loaded once */
function load() {
    if (!ready) {
        ready = (async () => {
            const faces = [
                new FontFace(ALEGREYA, `url(/fonts/alegreya-latin.woff2)`, { weight: '400 900' }),
                new FontFace(ALEGREYA, `url(/fonts/alegreya-italic-latin.woff2)`, { weight: '400 900', style: 'italic' }),
                new FontFace(SWITZER, `url(/fonts/switzer-400.woff2)`, { weight: '400' }),
            ];
            await Promise.all(faces.map(async (f) => { await f.load(); document.fonts.add(f); }));
            const names = ['cover', 'section-1', 'section-2', 'section-3', 'section-4', 'end', 'divider'];
            const pics = await Promise.all(names.map((n) => img(`${ASSETS}/${n}.${n === 'divider' ? 'png' : 'jpg'}`)));
            return Object.fromEntries(names.map((n, k) => [n, pics[k]]));
        })();
        ready.catch(() => { ready = null; });
    }
    return ready;
}

function canvas() {
    const c = document.createElement('canvas');
    c.width = W * S; c.height = H * S;
    const ctx = c.getContext('2d')!;
    ctx.scale(S, S);
    return { c, ctx };
}

/** where the baseline goes for text in a CSS line box of this height starting at top */
function baseline(ctx: CanvasRenderingContext2D, top: number, lineHeight: number) {
    const m = ctx.measureText('Hg');
    const a = m.fontBoundingBoxAscent, d = m.fontBoundingBoxDescent;
    return top + (lineHeight - (a + d)) / 2 + a;
}

/** greedy line breaking; the first `indentLines` lines are narrower (the drop cap) */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, indent: number, indentLines: number) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
        const max = lines.length < indentLines ? width - indent : width;
        const next = line ? `${line} ${w}` : w;
        if (line && ctx.measureText(next).width > max) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

interface Para { cap: string; capW: number; lines: string[]; size: number; lh: number }
// a paragraph laid out like the template: 32px Switzer, line-height 1.64, 860px wide, with a
// 104px Alegreya drop cap floated over the first two lines
function layout(ctx: CanvasRenderingContext2D, text: string, size: number): Para {
    const t = text.trim();
    const cap = t.charAt(0), rest = t.slice(1);
    ctx.font = `700 104px "${ALEGREYA}"`;
    const capW = ctx.measureText(cap).width + 6 - 2;
    ctx.font = `400 ${size}px "${SWITZER}"`;
    const lh = size * 1.64;
    const capLines = Math.ceil((104 * 0.8 + 9) / lh);
    // the first line starts right after the cap, without a space
    const lines = wrap(ctx, rest, 860, capW, capLines);
    return { cap, capW, lines, size, lh };
}
function drawPara(ctx: CanvasRenderingContext2D, p: Para, top: number) {
    ctx.fillStyle = VIOLET;
    ctx.font = `700 104px "${ALEGREYA}"`;
    ctx.fillText(p.cap, 110 - 2, baseline(ctx, top + 9, 104 * 0.8));
    ctx.fillStyle = TEXT;
    ctx.font = `400 ${p.size}px "${SWITZER}"`;
    const capLines = Math.ceil((104 * 0.8 + 9) / p.lh);
    p.lines.forEach((l, k) => ctx.fillText(l, 110 + (k < capLines ? p.capW : 0), baseline(ctx, top + k * p.lh, p.lh)));
    return top + p.lines.length * p.lh;
}

/** where each paragraph sits on a drawn page, as fractions of the page (for clicking a
 *  paragraph in the pages to change it): top and bottom; left and right are PARA_X */
export const paraBoxes = new WeakMap<HTMLCanvasElement, { top: number; bottom: number }[]>();
export const PARA_X = { left: 110 / W, right: (110 + 860) / W };

function sectionPage(pics: Record<string, HTMLImageElement>, i: number, texts: [string, string]) {
    const { c, ctx } = canvas();
    ctx.drawImage(pics[`section-${i + 1}`], 0, 0, W, H);
    // long readings: smaller text on that page until it clears the footer (as the template)
    let size = 32, a: Para, b: Para, bottom: number;
    const H2 = 46 * 1.2, GAP = 22, DIV_TOP = 50, DIV_H = 40, DIV_BOTTOM = 46, START = 610;
    for (;;) {
        a = layout(ctx, texts[0], size);
        b = layout(ctx, texts[1], size);
        bottom = START + H2 + GAP + a.lines.length * a.lh + DIV_TOP + DIV_H + DIV_BOTTOM + H2 + GAP + b.lines.length * b.lh;
        if (bottom <= 1740 || size <= 25) break;
        size -= 0.5;
    }
    let y = START;
    const heading = (t: string) => {
        ctx.fillStyle = VIOLET;
        ctx.font = `italic 600 46px "${ALEGREYA}"`;
        ctx.fillText(t, 110, baseline(ctx, y, H2));
        y += H2 + GAP;
    };
    heading(HEADINGS[i * 2]);
    const t0 = y;
    y = drawPara(ctx, a, y);
    const b0 = y;
    y += DIV_TOP;
    ctx.drawImage(pics.divider, 260, y, 560, DIV_H);
    y += DIV_H + DIV_BOTTOM;
    heading(HEADINGS[i * 2 + 1]);
    const t1 = y;
    const b1 = drawPara(ctx, b, y);
    paraBoxes.set(c, [{ top: t0 / H, bottom: b0 / H }, { top: t1 / H, bottom: b1 / H }]);
    return c;
}

function coverPage(pics: Record<string, HTMLImageElement>, name: string) {
    const { c, ctx } = canvas();
    ctx.drawImage(pics.cover, 0, 0, W, H);
    let size = 120;
    ctx.font = `italic 600 ${size}px "${ALEGREYA}"`;
    while (ctx.measureText(name).width > 960 && size > 60) { size -= 4; ctx.font = `italic 600 ${size}px "${ALEGREYA}"`; }
    ctx.fillStyle = VIOLET;
    ctx.textAlign = 'center';
    ctx.font = `italic 600 120px "${ALEGREYA}"`;
    const base = baseline(ctx, 1472, 132); // the baseline of the template's 120px line
    ctx.font = `italic 600 ${size}px "${ALEGREYA}"`;
    ctx.fillText(name, W / 2, base);
    return c;
}

function endPage(pics: Record<string, HTMLImageElement>, photo: HTMLImageElement | null) {
    const { c, ctx } = canvas();
    ctx.drawImage(pics.end, 0, 0, W, H);
    if (photo) {
        const x = 130, y = 520, s = 820, r = 6;
        // cover-fit the photo into the square, rounded corners, soft shadow
        const k = Math.max(s / photo.naturalWidth, s / photo.naturalHeight);
        const sw = s / k, sh = s / k;
        const sx = (photo.naturalWidth - sw) / 2, sy = (photo.naturalHeight - sh) / 2;
        const path = new Path2D();
        path.roundRect(x, y, s, s, r);
        ctx.save();
        ctx.shadowColor = 'rgba(34,29,60,.18)';
        ctx.shadowBlur = 30 * S;
        ctx.shadowOffsetY = 18 * S;
        ctx.fillStyle = '#fff';
        ctx.fill(path);
        ctx.restore();
        ctx.save();
        ctx.clip(path);
        ctx.filter = 'saturate(0.95)';
        ctx.drawImage(photo, sx, sy, sw, sh, x, y, s, s);
        ctx.restore();
    }
    return c;
}

// ---- the cards photo, made small to be saved (well under Firestore's 1 MB a document) -----

export const PHOTO_MAX_B64 = 400_000; // characters of base64 aimed for (the server takes up to 600 000)
/** a picture -> a JPEG as base64 (no data: prefix), long side at most 1400 px, quality lowered
 *  (then the size) until it fits PHOTO_MAX_B64 */
export async function compressPhoto(src: HTMLImageElement, maxB64 = PHOTO_MAX_B64): Promise<string> {
    let side = 1400;
    for (;;) {
        const k = Math.min(1, side / Math.max(src.naturalWidth, src.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(src.naturalWidth * k));
        c.height = Math.max(1, Math.round(src.naturalHeight * k));
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#fff'; // (a see-through PNG: white behind it, not black)
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(src, 0, 0, c.width, c.height);
        for (const q of [0.8, 0.7, 0.6, 0.5]) {
            const b64 = c.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, '');
            if (b64.length <= maxB64) return b64;
        }
        if (side <= 500) throw new Error('That photo couldn’t be made small enough. Try another one.');
        side = Math.round(side * 0.8);
    }
}
/** a saved photo (base64 JPEG) as a picture to draw */
export const photoFrom = (b64: string) => img(`data:image/jpeg;base64,${b64}`);

/** the PDF's file name */
export const pdfName = (name: string) => `${name.trim()} New Year ${YEAR} Reading.pdf`;
/** the pages, bound and downloaded */
export async function downloadPdf(r: Reading): Promise<number> {
    const blob = await makePdf(await drawPages(r));
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: pdfName(r.name) });
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return blob.size; // (bytes, shown beside the PDF)
}

export interface Reading { name: string; texts: string[]; photo: HTMLImageElement | null }

/** the 6 pages, drawn */
export async function drawPages(r: Reading): Promise<HTMLCanvasElement[]> {
    const pics = await load();
    const t = r.texts;
    return [
        coverPage(pics, r.name),
        sectionPage(pics, 0, [t[0], t[1]]),
        sectionPage(pics, 1, [t[2], t[3]]),
        sectionPage(pics, 2, [t[4], t[5]]),
        sectionPage(pics, 3, [t[6], t[7]]),
        endPage(pics, r.photo),
    ];
}

// ---- the PDF: one JPEG per page, 810 x 1440 pt (the template's 1080 x 1920 px) -------------

const jpeg = (c: HTMLCanvasElement) => new Promise<Uint8Array>((ok, fail) =>
    c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a))) : fail(new Error('Couldn’t make the page picture'))), 'image/jpeg', 0.86));

/** the pages as a PDF, each page one JPEG filling a page of `size` points (default: the reading's) */
export async function makePdf(pages: HTMLCanvasElement[], size: { w: number; h: number } = { w: 810, h: 1440 }): Promise<Blob> {
    const jpgs = await Promise.all(pages.map(jpeg));
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let len = 0;
    const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
    const obj = (n: number) => { offsets[n] = len; put(`${n} 0 obj\n`); };
    const PW = size.w, PH = size.h;
    const n = pages.length;
    // 1 catalog, 2 pages, then per page: page, contents, image
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1); put('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    obj(2); put(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, k) => `${3 + k * 3} 0 R`).join(' ')}] >>\nendobj\n`);
    pages.forEach((c, k) => {
        const p = 3 + k * 3;
        obj(p); put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>\nendobj\n`);
        const draw = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
        obj(p + 1); put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
        obj(p + 2); put(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgs[k].length} >>\nstream\n`);
        put(jpgs[k]); put('\nendstream\nendobj\n');
    });
    const total = 3 + n * 3;
    const xref = len;
    put(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let k = 1; k < total; k++) put(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
    put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
