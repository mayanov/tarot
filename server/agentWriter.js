// The AI agent's words: Instagram drafts and Google texts in Mayanov's voice, with the same
// free AI as the New Year readings (Cloudflare Workers AI, newYearWriter.js).

import { askAI, isSetUp } from './newYearWriter.js';

export { isSetUp };

const SYSTEM = `Kamu menulis draft konten Instagram untuk Mayanov, seorang tarot reader di Indonesia (akun @mayanov_).

Tentang Mayanov, ini SATU-SATUNYA fakta yang boleh dipakai:
- Layanan: Chat (tanya lewat chat), Call (sesi telepon), Meetup (ketemu langsung), New Year Reading 2027 (bacaan tertulis tentang cinta, karier, dan keuangan), 3-Card Spread dan 5-Card Deep (bacaan tertulis lewat email), dan tampil di event.
- Booking lewat link di bio.
- Gaya bacaannya: jujur, hangat, analitis. Tarot dipakai buat refleksi dan lihat pilihan, bukan buat meramal nasib.

Gaya tulisan:
- Bahasa Indonesia sehari-hari yang natural, kayak ngobrol sama teman dekat. Panggil pembaca "kamu". Boleh "nggak", "banget", "aja", "kayaknya", dan istilah Inggris yang umum.
- Hangat dan tenang, kadang sedikit lucu. Kalimat pendek. JANGAN kaku, formal, atau kayak iklan.
- Tanpa emoji, tanpa hashtag, tanpa huruf tebal, tanpa HURUF BESAR SEMUA.
- Kalau permintaannya jelas minta bahasa Inggris, tulis dalam bahasa Inggris dengan gaya yang sama.

Larangan:
- JANGAN ngarang harga, promo, diskon, jadwal, jumlah slot, testimoni, atau cerita klien.
- JANGAN janji hasil atau kepastian soal masa depan. Jangan pakai kata "ramalan" atau "prediksi".
- JANGAN nakut-nakutin, dan jangan sok tahu kondisi pribadi pembaca (kesehatan, keuangan, hubungan).

Tiap draft isinya:
- "title": nama singkat dalam bahasa Inggris buat daftar admin, 3 sampai 7 kata.
- "big": tulisan besar di gambar, 2 sampai 6 kata.
- "small": satu baris kecil di bawahnya, maksimal 9 kata.
- "caption": caption-nya, 40 sampai 90 kata, dibagi 2 atau 3 paragraf pendek (pisahkan dengan \\n\\n). Kalimat pertama harus bikin orang berhenti scroll. Untuk story, caption diisi "".

Jawab HANYA dengan JSON array, tanpa teks lain.`;

const cut = (v, max) => {
  const s = String(v ?? '').replace(/\r/g, '').trim();
  if (s.length <= max) return s;
  return s.slice(0, max).replace(/\s+\S*$/, '');
};

/** the JSON in an answer, whatever the model wrote around it */
export function jsonIn(text) {
  const tries = [text, (/\[[\s\S]*\]/.exec(text) || [])[0], (/\{[\s\S]*\}/.exec(text) || [])[0]];
  for (const t of tries) {
    if (!t) continue;
    // (line breaks written straight inside a string aren't valid JSON: made \n first)
    for (const x of [t, t.replace(/"(?:[^"\\]|\\.)*"/g, (q) => q.replace(/\n/g, '\\n'))]) {
      try { return JSON.parse(x); } catch { /* the next way */ }
    }
  }
  return null;
}

async function askFor(system, user, ok, maxTokens) {
  // a second try when the answer isn't the JSON asked for (it happens now and then); both
  // together stay under the server's 60 seconds
  for (let i = 0; i < 2; i++) {
    const got = jsonIn(await askAI([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens, temperature: 0.8, timeout: 26_000 }));
    const good = got && ok(got);
    if (good) return good;
  }
  throw new Error('The AI answer could not be read');
}

/** what Sasa liked and changed, skipped and already has, so the next ones fit better */
function lessons(list) {
  const seen = list.filter((x) => x.kind !== 'seo');
  const edited = seen.filter((x) => x.edited && x.caption && x.status !== 'skipped').slice(0, 3);
  const skipped = seen.filter((x) => x.status === 'skipped').slice(0, 8);
  const recent = seen.filter((x) => x.status !== 'skipped').slice(0, 12);
  return [
    edited.length && `Caption yang sudah diperbaiki sendiri oleh Mayanov. Tiru gayanya, jangan disalin:\n${edited.map((x) => `"""${x.caption}"""`).join('\n')}`,
    skipped.length && `Ide yang ditolak Mayanov, jangan bikin yang mirip:\n${skipped.map((x) => `- ${x.title}`).join('\n')}`,
    recent.length && `Sudah pernah dibuat, jangan diulang:\n${recent.map((x) => `- ${x.title}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

/** slots: [{ kind: 'post'|'story', day }] -> the same number of { title, big, small, caption } */
export async function writePosts(slots, about, list) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const user = [
    `Hari ini ${today}. Buat ${slots.length} draft, berurutan:`,
    slots.map((s, i) => `${i + 1}. ${s.kind === 'story' ? 'Story' : 'Post'} untuk ${s.day}`).join('\n'),
    about
      ? `Permintaan dari Mayanov (ini topiknya):\n"""${about}"""`
      : 'Topiknya beda-beda: satu yang bikin orang mikir atau refleksi, satu yang ngenalin salah satu layanan, satu yang ringan dan dekat sama keseharian.',
    lessons(list),
  ].filter(Boolean).join('\n\n');
  return askFor(SYSTEM, user, (got) => {
    const arr = Array.isArray(got) ? got : Array.isArray(got.drafts) ? got.drafts : [got];
    if (arr.length < slots.length) return null;
    const out = slots.map((s, i) => ({
      title: cut(arr[i]?.title, 80), big: cut(arr[i]?.big, 60), small: cut(arr[i]?.small, 90),
      caption: s.kind === 'story' ? '' : cut(arr[i]?.caption, 1500),
    }));
    return out.every((x, i) => x.title && x.big && (slots[i].kind === 'story' || x.caption)) ? out : null;
  }, 500 + slots.length * 450);
}

const SEO_SYSTEM = `Kamu membantu Mayanov, tarot reader di Indonesia (tarotreadingbymayanov.com), supaya websitenya lebih gampang ditemukan di Google.
Situsnya satu halaman, dengan layanan Chat, Call, Meetup, New Year Reading 2027, 3-Card Spread, 5-Card Deep, dan event.
JANGAN ngarang data pencarian, angka, peringkat, harga, atau testimoni. Jangan janji hasil.
Jawab HANYA dengan satu JSON object, nilainya dalam bahasa Inggris yang sederhana, kecuali teks untuk website boleh bahasa Indonesia:
{"title": "nama perbaikannya, 4 sampai 8 kata", "found": "apa yang bisa lebih baik, 1 atau 2 kalimat", "change": "apa persisnya yang diubah, termasuk teks barunya, maksimal 90 kata"}`;

/** an SEO idea Sasa asked for -> { title, found, change } */
export const writeSeo = (about, page) => askFor(SEO_SYSTEM,
  `Judul di Google sekarang: "${page?.title || '(tidak diketahui)'}"\nDeskripsi sekarang: "${page?.description || '(tidak diketahui)'}"\n\nPermintaan dari Mayanov:\n"""${about}"""`,
  (got) => {
    const x = Array.isArray(got) ? got[0] : got;
    const out = { title: cut(x?.title, 90), found: cut(x?.found, 500), change: cut(x?.change, 900) };
    return out.title && out.found && out.change ? out : null;
  }, 700);
