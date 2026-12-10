// New Year Reading: turns Sasa's short points (8 parts) into full paragraphs in Sasa's
// writing style, with Cloudflare Workers AI (free daily allowance; Cloudflare doesn't train
// on what's sent). Nothing is saved: the points go in, the text comes back to the admin page.
// Set on Vercel: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN (Workers AI read + edit),
// optional CLOUDFLARE_AI_MODEL (default @cf/openai/gpt-oss-120b).

const DEFAULT_MODEL = '@cf/openai/gpt-oss-120b';

const PARTS = [
    'Pelajaran terbesar di 2026',
    'Gambaran 2027',
    'Cinta: apa yang bisa diharapkan',
    'Cinta: saran',
    'Karier: apa yang bisa diharapkan',
    'Karier: saran',
    'Keuangan: peluang',
    'Keuangan: yang perlu diwaspadai',
];

const SYSTEM = `Kamu membantu Mayanov, seorang pembaca tarot, menulis "New Year Reading 2027" untuk kliennya.
Mayanov memberi poin-poin singkat (sering dengan nama kartunya) untuk 8 bagian. Tugasmu: tulis setiap bagian menjadi SATU paragraf utuh.

Gaya tulisan:
- Bahasa Indonesia yang hangat, tenang, dan natural. Sapa klien dengan "kamu" (bukan "Anda").
- 60 sampai 90 kata per paragraf, jangan lebih dari 100 kata.
- Sebut nama kartu satu kali saja, secara alami, dalam bahasa Inggris seperti tertulis (misalnya "The Tower mengajarkanmu...", "4 of Swords menyarankanmu...").
- Alur: energi kartunya -> bagaimana itu bisa terasa dalam kehidupan nyata -> saran yang lembut dan praktis.
- Penuh harapan tapi jujur. Jangan menakut-nakuti dan jangan menjanjikan kepastian; pakai kata seperti "kemungkinan", "berpotensi", "ada peluang".
- Hanya pakai poin dari Mayanov dan makna kartunya. Jangan mengarang fakta tentang klien.
- Jangan pakai kata "ramalan" atau "prediksi". Tanpa emoji, tanpa judul, tanpa huruf tebal.

Format jawaban, persis seperti ini dan tanpa teks lain:
1. <paragraf>

2. <paragraf>

... sampai 8.

Contoh satu bagian (poin: "4 of Swords, istirahat dulu, jangan paksa diri"):
4. 4 of Swords menyarankanmu untuk berhenti sejenak sebelum melangkah lagi. Dalam urusan hati, kamu mungkin merasa lelah karena terlalu lama berusaha memahami orang lain. Tidak apa-apa mengambil jarak dan memberi ruang untuk dirimu sendiri. Istirahat bukan berarti menyerah; justru dari tempat yang tenang kamu bisa melihat dengan lebih jernih apa yang benar-benar kamu butuhkan dari sebuah hubungan.`;

export const isSetUp = () => !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_AI_TOKEN);

/** the points as one message: each part named, so the model knows what it's writing */
export function pointsMessage(points) {
    const lines = PARTS.map((t, i) => `${i + 1}. ${t}: ${String(points[i] || '').trim()}`);
    return `Poin dari Mayanov:\n\n${lines.join('\n')}\n\nTulis kedelapan bagian sesuai gaya dan format di atas.`;
}

/** the reply text, whatever shape this model's answer comes in */
function textOf(body) {
    const r = body?.result ?? body;
    const choice = r?.choices?.[0];
    const c = choice?.message?.content ?? choice?.text;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map((x) => x?.text || '').join('');
    if (typeof r?.response === 'string') return r.response;
    if (Array.isArray(r?.output)) {
        return r.output.filter((o) => o?.type === 'message')
            .flatMap((o) => o.content || []).map((x) => x?.text || '').join('');
    }
    return '';
}

/** points[0..7] -> "1. …\n\n2. …" */
export async function writeReading(points) {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_AI_TOKEN;
    const model = process.env.CLOUDFLARE_AI_MODEL || DEFAULT_MODEL;
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model,
            messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: pointsMessage(points) }],
            max_tokens: 6000,
            temperature: 0.7,
        }),
        signal: AbortSignal.timeout(55_000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
        const msg = body?.errors?.[0]?.message || body?.error?.message || `HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
    }
    // drop any thinking the model wrote out, and markdown bold
    const text = textOf(body).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*/g, '').trim();
    if (!text) throw new Error('The AI sent back no text');
    return text;
}
