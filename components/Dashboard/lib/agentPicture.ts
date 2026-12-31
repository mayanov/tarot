// The AI agent's Instagram pictures, drawn in the browser from Mayanov's own skies and type:
// the painted sky, the words in Alegreya with a small line under them, and the signature.
// A post is 1080 x 1350, a story 1080 x 1920 with its words clear of Instagram's own bars.

export interface PictureWords { kind: 'post' | 'story' | 'seo'; big?: string; small?: string; sky?: number }

const ALEGREYA = 'Agent Alegreya', SWITZER = 'Agent Switzer', SIGN = 'Agent Signature';
// the same two skies as the website, each also mirrored (server/agent.js SKIES counts these)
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
            new FontFace(SWITZER, 'url(/fonts/switzer-400.woff2)', { weight: '400' }),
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

export async function drawPicture(x: PictureWords): Promise<HTMLCanvasElement> {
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

/** saves it as a JPEG, the form Instagram takes */
export async function downloadPicture(x: PictureWords, name: string) {
    const c = await drawPicture(x);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
    if (!blob) throw new Error('The picture couldn’t be made. Try again.');
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.jpg` });
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
