import type { AgentSlide } from '../../../services/agent';

// The AI agent's Instagram pictures, put together in the browser from Mayanov's own paintings
// (public/agent: the 22 main tarot cards, small objects, washed papers, the shiba) and skies,
// with the words in Alegreya. The layouts are those of the board 'AI agent', part 1; which
// words go where is decided in server/agentKinds.js.
// A post is 1080 x 1350, a story 1080 x 1920 with its words clear of Instagram's own bars.

/** the very first drafts: one sky, two lines */
export interface PictureWords { kind: 'post' | 'story' | 'seo'; big?: string; small?: string; sky?: number }

const ALEGREYA = 'Agent Alegreya', ITALIC = 'Agent Alegreya Italic', SWITZER = 'Agent Switzer', SIGN = 'Agent Signature';
// the same two skies as the website, each also mirrored for those first drafts
const SKIES = [
    { src: '/skies/twilight-sq.webp', flip: false }, { src: '/sky-dusk-sq.webp', flip: false },
    { src: '/skies/twilight-sq.webp', flip: true }, { src: '/sky-dusk-sq.webp', flip: true },
];

const pics = new Map<string, Promise<HTMLImageElement>>();
const picture = (src: string) => {
    let p = pics.get(src);
    if (!p) {
        p = new Promise<HTMLImageElement>((ok, fail) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = () => { pics.delete(src); fail(new Error('The picture couldn’t be made. Try again.')); };
            i.src = src;
        });
        pics.set(src, p);
    }
    return p;
};
let fonts: Promise<unknown> | null = null;
const loadFonts = () => {
    if (!fonts) {
        fonts = Promise.all([
            new FontFace(ALEGREYA, 'url(/fonts/alegreya-latin.woff2)', { weight: '400 900' }),
            new FontFace(ITALIC, 'url(/fonts/alegreya-italic-latin.woff2)', { weight: '400 900' }),
            new FontFace(SWITZER, 'url(/fonts/switzer-400.woff2)', { weight: '400' }),
            new FontFace(SWITZER, 'url(/fonts/switzer-500.woff2)', { weight: '500' }),
            new FontFace(SIGN, 'url(/fonts/mrs-saint-delafield-159228dc.woff2)', { weight: '400' }),
        ].map(async (f) => { await f.load(); document.fonts.add(f); }));
        fonts.catch(() => { fonts = null; });
    }
    return fonts;
};

/** the words in lines no wider than this, breaking only at spaces */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
    const lines: string[] = [];
    let line = '';
    for (const w of text.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${w}` : w;
        if (line && ctx.measureText(next).width > width) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

async function drawFirst(x: PictureWords): Promise<HTMLCanvasElement> {
    const sky = SKIES[(x.sky || 0) % SKIES.length];
    const [pic] = await Promise.all([picture(sky.src), loadFonts()]);
    const W = 1080, H = x.kind === 'story' ? 1920 : 1350;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    // the sky fills the picture, cut at its sides
    const k = Math.max(W / pic.naturalWidth, H / pic.naturalHeight), w = pic.naturalWidth * k, h = pic.naturalHeight * k;
    ctx.save();
    if (sky.flip) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic, (W - w) / 2, (H - h) / 2, w, h);
    ctx.restore();
    ctx.fillStyle = 'rgba(31,22,56,.38)'; // (so white words read well on the pale clouds too)
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const width = W - 220;
    // big words shrink until they fit in four lines and every word fits the width
    let size = 118, big: string[] = [];
    for (; ; size -= 6) {
        ctx.font = `700 ${size}px "${ALEGREYA}"`;
        big = wrap(ctx, x.big || '', width);
        if (size <= 58 || (big.length <= 4 && big.every((l) => ctx.measureText(l).width <= width))) break;
    }
    const lead = size * 1.12, SMALL = 42, smallLead = SMALL * 1.45, GAP = 30;
    ctx.font = `400 ${SMALL}px "${SWITZER}"`;
    const small = wrap(ctx, x.small || '', width);
    let y = (H - (big.length * lead + (small.length ? GAP + small.length * smallLead : 0))) / 2;
    ctx.font = `700 ${size}px "${ALEGREYA}"`;
    for (const l of big) { ctx.fillText(l, W / 2, y + size * 0.86); y += lead; }
    y += GAP;
    ctx.font = `400 ${SMALL}px "${SWITZER}"`;
    for (const l of small) { ctx.fillText(l, W / 2, y + SMALL); y += smallLead; }
    ctx.font = `400 92px "${SIGN}"`;
    ctx.fillText('Mayanov', W / 2, H - (x.kind === 'story' ? 330 : 92));
    return c;
}

const INK = '#2A2346', PAPER = '#F6F3EE', VIOLET = '#6B3FA0', DEEP = '#4B2A7B', W = 1080, LEFT = 96, WIDE = W - LEFT * 2;
const SKY: Record<string, string> = { twilight: '/skies/twilight.webp', dusk: '/sky-dusk.webp', sunset: '/sky-sunset.webp' };
/** the strong colour that goes with each paper */
const STRONG: Record<string, string> = { lilac: VIOLET, rose: '#B4566A', teal: '#3F7C84', ochre: '#99661B', slate: '#46547F' };

type Ctx = CanvasRenderingContext2D;
interface Line { text: string; size: number; font?: 'serif' | 'italic' | 'sans'; color?: string; lead?: number; max?: number }
const fontOf = (l: Line, size: number) => (l.font === 'sans' ? `500 ${size}px "${SWITZER}"` : l.font === 'italic' ? `500 ${size}px "${ITALIC}"` : `700 ${size}px "${ALEGREYA}"`);

/** lines of about the same length, as a designer would break them: the narrowest width that
 *  still needs no more lines */
function balanced(ctx: Ctx, text: string, width: number) {
    const full = wrap(ctx, text, width);
    if (full.length < 2) return full;
    let lo = width / 2, hi = width;
    while (hi - lo > 8) { const mid = (lo + hi) / 2; if (wrap(ctx, text, mid).length <= full.length && wrap(ctx, text, mid).every((l) => ctx.measureText(l).width <= width)) hi = mid; else lo = mid; }
    return wrap(ctx, text, hi);
}
/** words under one another from y down; the big ones get smaller until all of it ends above
 *  `bottom`. Returns where it ended. */
function stack(ctx: Ctx, lines: Line[], y: number, bottom: number, { x = LEFT, width = WIDE, center = false, gap = 34, middle = false } = {}) {
    const parts = lines.filter((l) => l.text);
    const lay = (k: number) => parts.map((l) => {
        const max = l.max || 9;
        let size = Math.round(l.size * k), rows: string[] = [];
        for (; ; size -= 4) {
            ctx.font = fontOf(l, size);
            rows = l.font === 'sans' ? wrap(ctx, l.text, width) : balanced(ctx, l.text, width);
            if (size <= 30 || (rows.length <= max && rows.every((r) => ctx.measureText(r).width <= width))) break;
        }
        return { l, size, rows, lead: size * (l.lead || (l.font === 'sans' ? 1.42 : l.font === 'italic' ? 1.24 : 1.05)) };
    });
    const tall = (b: ReturnType<typeof lay>) => b.reduce((n, p) => n + p.rows.length * p.lead, 0) + gap * (b.length - 1);
    let k = 1, block = lay(1);
    while (tall(block) > bottom - y && k > 0.5) { k -= 0.05; block = lay(k); }
    if (middle) y += Math.max(0, (bottom - y - tall(block)) / 2);
    ctx.textAlign = center ? 'center' : 'left';
    ctx.textBaseline = 'alphabetic';
    for (const p of block) {
        ctx.font = fontOf(p.l, p.size);
        ctx.fillStyle = p.l.color || INK;
        for (const r of p.rows) { ctx.fillText(r, center ? x + width / 2 : x, y + p.lead / 2 + p.size * 0.32); y += p.lead; }
        y += gap;
    }
    return y - gap;
}
/** a painted piece; w is its width, turned round its middle */
async function piece(ctx: Ctx, name: string, x: number, y: number, w: number, turn = 0) {
    const i = await picture(`/agent/${name}.webp`), h = (w * i.naturalHeight) / i.naturalWidth;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2); ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(i, -w / 2, -h / 2, w, h);
    ctx.restore();
}
// (a card's picture has a little room round it for its shadow: 100 of 136 wide)
const cardAt = (ctx: Ctx, name: string, x: number, y: number, w: number, turn = 0) => piece(ctx, `card-${name}`, x - w * 0.18, y - w * 0.16, w * 1.36, turn);
const artAt = (ctx: Ctx, name: string, x: number, y: number, w: number) => piece(ctx, `art-${name}`, x - w * 0.05, y - w * 0.05, w * 1.1);
function spark(ctx: Ctx, x: number, y: number, r: number, color = PAPER, alpha = 0.85) {
    ctx.save(); ctx.translate(x, y); ctx.scale(r, r); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.fill(new Path2D('M0,-1 C0.06,-0.3 0.3,-0.06 1,0 C0.3,0.06 0.06,0.3 0,1 C-0.06,0.3 -0.3,0.06 -1,0 C-0.3,-0.06 -0.06,-0.3 0,-1 Z'));
    ctx.restore();
}
function sign(ctx: Ctx, color: string) { ctx.font = `400 76px "${SIGN}"`; ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText('Mayanov', LEFT, 1262); }
function digit(ctx: Ctx, n: number, x: number, y: number, size: number, color: string, center = false) { ctx.font = `700 ${size}px "${ALEGREYA}"`; ctx.fillStyle = color; ctx.textAlign = center ? 'center' : 'left'; ctx.fillText(String(n), x, y); }

/** one picture of a post; `last`: nothing to swipe to after it */
export async function drawSlide(s: AgentSlide, last: boolean): Promise<HTMLCanvasElement> {
    const story = s.t === 'ask', H = story ? 1920 : 1350, sky = SKY[s.tone];
    const [ground] = await Promise.all([picture(sky || `/agent/paper-${s.tone}${s.t === 'thought' ? '-low' : ''}.webp`), loadFonts()]);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const k = Math.max(W / ground.naturalWidth, H / ground.naturalHeight), gw = ground.naturalWidth * k, gh = ground.naturalHeight * k;
    ctx.drawImage(ground, (W - gw) / 2, (H - gh) / 2, gw, gh);
    // white words on the dark skies, ink on the sunset and the papers
    const dark = !!sky && s.tone !== 'sunset', on = dark ? PAPER : INK, strong = STRONG[s.tone] || (dark ? PAPER : INK);
    const [a = '', b = '', d = ''] = s.text, foot = 1170; // (the signature and arrow are below)

    if (s.t === 'pickCover') {
        [[120, 470, 14], [1004, 446, 16], [540, 1230, 16]].forEach(([x, y, r]) => spark(ctx, x, y, r));
        stack(ctx, [{ text: a, size: 124, max: 2 }, { text: b, size: 50, font: 'italic', max: 2 }].map((l) => ({ ...l, color: on }) as Line), 96, 440, { center: true, gap: 22, middle: true });
        await cardAt(ctx, 'back', 92, 500, 310, -9); await cardAt(ctx, 'back', 678, 500, 310, 9); await cardAt(ctx, 'back', 385, 470, 310);
        digit(ctx, 1, 218, 1136, 78, on, true); digit(ctx, 2, 540, 1086, 78, on, true); digit(ctx, 3, 862, 1136, 78, on, true);
    } else if (s.t === 'pickCard') {
        digit(ctx, s.n || 1, LEFT, 210, 150, DEEP);
        await cardAt(ctx, s.card!, 330, 92, 420, -2);
        stack(ctx, [{ text: a, size: 44, font: 'sans' }, { text: b, size: 60, font: 'italic', color: VIOLET }], 846, 1205, { center: true });
    } else if (s.t === 'cardCover') {
        await cardAt(ctx, s.card!, 318, 92, 444, 3);
        stack(ctx, [{ text: a, size: 116, color: on, max: 3 }], 880, foot, { center: true, middle: true });
    } else if (s.t === 'idea') {
        stack(ctx, [{ text: a, size: 64, font: 'italic', color: strong }, { text: b, size: 140 }, { text: d, size: 48, font: 'sans' }], 300, foot, { middle: false });
    } else if (s.t === 'cardEnd') {
        await cardAt(ctx, s.card!, LEFT, 104, 260, -4);
        stack(ctx, [{ text: a, size: 64, font: 'italic', color: strong }, { text: b, size: 112 }], 610, foot, { gap: 26 });
    } else if (s.t === 'listCover' || s.t === 'howCover') {
        await artAt(ctx, s.art!, 320, 110, 440);
        stack(ctx, [{ text: a, size: 132, color: sky ? on : s.tone === 'lilac' ? DEEP : INK, max: 4 }, { text: b, size: s.t === 'howCover' ? 62 : 48, font: s.t === 'howCover' ? 'italic' : 'sans', color: on }], 610, foot, { center: s.t === 'howCover', middle: s.t === 'howCover', gap: 28 });
    } else if (s.t === 'listItem') {
        digit(ctx, s.n || 1, LEFT - 8, 470, 420, strong);
        stack(ctx, [{ text: a, size: 118 }], 610, foot);
    } else if (s.t === 'howStep') {
        await artAt(ctx, s.art!, 310, 100, 460);
        digit(ctx, s.n || 1, LEFT, 676, 110, strong);
        stack(ctx, [{ text: a, size: 122, max: 2 }, { text: b, size: 48, font: 'sans' }], 712, foot, { gap: 26 });
    } else if (s.t === 'thought') {
        stack(ctx, [{ text: a, size: 142, color: DEEP }, { text: b, size: 142, font: 'italic', color: s.tone === 'rose' || s.tone === 'lilac' ? STRONG.rose : strong }], 170, 960, { gap: 18 });
    } else if (s.t === 'joke') {
        // the bubble is as tall as its words, its foot just above the shiba
        ctx.font = `700 78px "${ALEGREYA}"`;
        const rows = balanced(ctx, a, WIDE - 112).length, size = rows > 4 ? 64 : 78, h = Math.max(230, Math.min(4, rows) * 86 + 104);
        const top = Math.max(80, 470 - h - 20);
        await piece(ctx, 'shiba', -36, H - 868, 1152); // (the table runs past both sides)
        ctx.fillStyle = '#FBF8F1';
        ctx.beginPath(); ctx.roundRect(LEFT, top, WIDE, h, 52); ctx.fill();
        ctx.beginPath(); ctx.moveTo(540, top + h - 4); ctx.lineTo(604, top + h - 4); ctx.quadraticCurveTo(572, top + h + 20, 582, top + h + 46); ctx.quadraticCurveTo(552, top + h + 28, 540, top + h - 4); ctx.fill();
        stack(ctx, [{ text: a, size }], top + 40, top + h - 40, { x: LEFT + 50, width: WIDE - 100, center: true, middle: true });
    } else { // ask, a story
        [[150, 200, 16], [960, 150, 20], [540, 1690, 14]].forEach(([x, y, r]) => spark(ctx, x, y, r));
        stack(ctx, [{ text: a, size: 128, color: on, max: 3 }], 250, 560, { center: true, middle: true });
        await cardAt(ctx, s.cards![0], 120, 610, 380, -5); await cardAt(ctx, s.cards![1], 580, 610, 380, 5);
        stack(ctx, [{ text: b, size: 72, color: on, max: 1 }], 1280, 1370, { x: 96, width: 428, center: true });
        stack(ctx, [{ text: d, size: 72, color: on, max: 1 }], 1280, 1370, { x: 556, width: 428, center: true });
    }
    if (story || s.t === 'joke') return c;
    if (!last) await piece(ctx, `next-${dark ? 'paper' : 'ink'}`, 852, 1216, 140);
    if (last || s.t === 'pickCover') if (s.t !== 'pickCard') sign(ctx, dark ? PAPER : DEEP);
    return c;
}

type Drawn = PictureWords & { slides?: AgentSlide[] };
/** how many pictures a draft has */
export const pictureCount = (x: Drawn) => x.slides?.length || 1;
/** its n-th picture */
export const drawPicture = (x: Drawn, n = 0) => (x.slides?.length ? drawSlide(x.slides[n], n === x.slides.length - 1) : drawFirst(x));

/** every picture as a JPEG, the form Instagram takes */
export async function pictureFiles(x: Drawn, name: string): Promise<File[]> {
    const many = pictureCount(x), out: File[] = [];
    for (let n = 0; n < many; n++) {
        const c = await drawPicture(x, n);
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
        if (!blob) throw new Error('The picture couldn’t be made. Try again.');
        out.push(new File([blob], `${name}${many > 1 ? `-${n + 1}` : ''}.jpg`, { type: 'image/jpeg' }));
    }
    return out;
}

/** saves them all: on a phone through its own share sheet (Save images), else as downloads */
export async function savePictures(files: File[]) {
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) {
        try { await navigator.share({ files }); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; } // (closed; anything else: download)
    }
    for (const f of files) {
        const url = URL.createObjectURL(f);
        const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        await new Promise((ok) => window.setTimeout(ok, 250)); // (browsers drop downloads started all at once)
    }
}
