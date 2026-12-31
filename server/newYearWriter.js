// New Year Reading: turns Sasa's short points (8 parts) into full paragraphs in Sasa's
// writing style, with Cloudflare Workers AI (free daily allowance; Cloudflare doesn't train
// on what's sent). Nothing is saved: the points go in, the text comes back to the admin page.
// Set on Vercel: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN (Workers AI read + edit),
// optional CLOUDFLARE_AI_MODEL (default @cf/meta/llama-3.3-70b-instruct-fp8-fast).

// Llama 3.3 70B writes more natural, casual Indonesian than gpt-oss (which came out stiff)
const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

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

const SYSTEM = `Kamu membantu Mayanov, seorang tarot reader, menulis "New Year Reading 2027" untuk kliennya.
Mayanov kasih poin-poin singkat (biasanya dengan nama kartunya) untuk 8 bagian. Tugasmu: tulis tiap bagian jadi SATU paragraf.

Gaya tulisan, ini yang paling penting:
- Tulis seperti Mayanov lagi ngobrol santai sama teman dekat: hangat, akrab, apa adanya. Kalimatnya pendek-pendek dan enak dibaca.
- Pakai bahasa Indonesia sehari-hari yang natural, panggil klien "kamu". Boleh pakai kata santai seperti "nggak", "banget", "kok", "aja", "lagi", "kayaknya", "buat" secukupnya, dan istilah Inggris yang biasa dipakai sehari-hari (misalnya overthinking, healing, move on, fun) kalau terasa pas.
- JANGAN pakai bahasa kaku, formal, atau seperti terjemahan. Hindari: "Anda", "tersebut", "senantiasa", "dalam hal", "mengenai", "oleh karena itu", "selain itu", "namun demikian", "hendaknya", "niscaya", "diharapkan", "individu".
- Setiap paragraf 85 sampai 100 kata (5 sampai 7 kalimat). Jangan lebih pendek dari 85 kata, dan jangan lebih dari 100 kata supaya muat di halamannya.
- Sebut nama kartu satu kali aja, dengan nama Inggrisnya (misalnya "The Tower", "4 of Swords"), secara natural di dalam kalimat.
- Alurnya: apa arti kartunya -> kira-kira kejadiannya di hidup nyata seperti apa -> saran yang simpel dan bisa langsung dilakukan.
- Kembangkan tiap poin: jelaskan arti kartunya, kasih gambaran situasi nyata yang mungkin kamu alami, lalu 1-2 saran yang konkret.
- Positif tapi jujur. Jangan nakut-nakutin dan jangan menjanjikan kepastian (pakai "kemungkinan", "bisa jadi", "ada peluang").
- Pakai cuma poin dari Mayanov dan arti kartunya. Jangan ngarang fakta tentang klien.
- Jangan pakai kata "ramalan" atau "prediksi". Tanpa emoji, tanpa judul, tanpa huruf tebal.

Contoh gaya yang diinginkan:
Poin: "The Tower, rencana berantakan, belajar ikhlas"
Tulisan: "Tahun 2026 kayaknya banyak ngajarin kamu soal melepas. The Tower muncul sebagai tanda ada rencana yang berantakan di luar kendalimu, dan jujur aja, itu pasti nggak gampang. Mungkin ada hal yang kamu pegang erat banget, tapi akhirnya harus lepas juga. Dari situ kamu belajar ikhlas dan jadi lebih tahu mana yang memang layak dipertahankan dan mana yang cuma bikin capek. Kadang sesuatu memang harus runtuh dulu, supaya kamu bisa bangun lagi dengan pondasi yang lebih kuat. Jadi pelan-pelan aja dan kasih apresiasi buat dirimu yang udah bertahan sejauh ini."

Poin: "4 of Swords, istirahat dulu, jangan dipaksa"
Tulisan: "Soal karier, 4 of Swords minta kamu buat rehat sebentar. Kalau belakangan ini kamu ngerasa capek, kehabisan ide, atau kerja terus tapi nggak ke mana-mana, itu tanda badan dan pikiranmu butuh jeda. Nggak apa-apa kok berhenti dulu dan ambil napas, ini bukan berarti kamu kalah. Jangan maksain diri cuma karena takut ketinggalan dari orang lain. Pakai waktu ini buat mikir ulang apa yang sebenarnya kamu mau, dan cari kegiatan kecil yang bikin semangatmu balik lagi. Keputusan yang diambil dengan kepala dingin biasanya jauh lebih matang daripada yang buru-buru."

Format jawaban, persis seperti ini dan tanpa teks lain sebelum atau sesudahnya:
1. <paragraf>

2. <paragraf>

... sampai 8.`;

export const isSetUp = () => !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_AI_TOKEN);

/** the points as one message: each part named, so the model knows what it's writing */
export function pointsMessage(points) {
    const lines = PARTS.map((t, i) => `${i + 1}. ${t}: ${String(points[i] || '').trim()}`);
    return `Poin dari Mayanov:\n\n${lines.join('\n')}\n\nTulis kedelapan bagian dengan gaya santai dan natural seperti contoh, dalam format di atas.`;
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

/** one question to the free AI (also the AI agent's, server/agentWriter.js) -> its text */
export async function askAI(messages, { maxTokens = 4000, temperature = 0.8, timeout = 55_000 } = {}) {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_AI_TOKEN;
    const model = process.env.CLOUDFLARE_AI_MODEL || DEFAULT_MODEL;
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature }),
        signal: AbortSignal.timeout(timeout),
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

/** points[0..7] -> "1. …\n\n2. …" */
export const writeReading = (points) => askAI([{ role: 'system', content: SYSTEM }, { role: 'user', content: pointsMessage(points) }]);
