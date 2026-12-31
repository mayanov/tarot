// The AI agent's words: Instagram drafts and Google texts in Mayanov's voice, with the same
// free AI as the New Year readings (Cloudflare Workers AI, newYearWriter.js).

import { askAI, isSetUp } from './newYearWriter.js';
import { LOOKS, SERVICES, looksFor, nextLook, nextTone, specialDay } from './agentKinds.js';
import { getPrices } from './settingsStore.js';
import { offersOf } from '../shared/prices.js';

export { isSetUp };

const SYSTEM = (selling) => `Kamu content creator yang nulis konten Instagram untuk Mayanov, seorang tarot reader di Indonesia (akun @mayanov_).

Tentang Mayanov, ini SATU-SATUNYA fakta yang boleh dipakai:
- Layanan: ${[...selling.map((k) => SERVICES[k][0]), 'tampil di event'].join(', ')}. Booking lewat link di bio.
- Gaya bacaannya: jujur, hangat, analitis. Tarot dipakai buat refleksi dan lihat pilihan, bukan buat meramal nasib.

Gaya tulisan:
- Bahasa Indonesia sehari-hari yang natural, kayak ngobrol sama teman dekat. Panggil pembaca "kamu". Boleh "nggak", "banget", "aja", "kayaknya", dan istilah Inggris yang umum.
- Hangat dan tenang, kadang sedikit lucu. Kalimat pendek dan konkret, dari kejadian sehari-hari. JANGAN kaku, formal, klise, atau kayak iklan.
- Tanpa emoji, tanpa hashtag, tanpa huruf tebal, tanpa HURUF BESAR SEMUA.
- Kalau permintaannya jelas minta bahasa Inggris, tulis dalam bahasa Inggris dengan gaya yang sama.

Larangan:
- JANGAN ngarang harga, promo, diskon, jadwal, jumlah slot, testimoni, atau cerita klien.
- JANGAN janji hasil atau kepastian soal masa depan. Jangan pakai kata "ramalan" atau "prediksi".
- JANGAN nakut-nakutin, dan jangan sok tahu kondisi pribadi pembaca (kesehatan, keuangan, hubungan). Jangan bahas kematian, kehamilan, penyakit, atau judi sebagai hal yang bisa dibaca.

Jawab HANYA dengan satu JSON object, tanpa teks lain.`;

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

async function askFor(system, user, ok, maxTokens, { tries = 2, timeout = 26_000, temperature = 0.8 } = {}) {
  // a second try when the answer isn't the JSON asked for (it happens now and then)
  for (let i = 0; i < tries; i++) {
    const got = jsonIn(await askAI([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens, temperature, timeout }));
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

const clean = (v) => String(v ?? '').replace(/\r/g, '').replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/(^|\s)#\w+/g, '$1').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
// what must never be in a draft: promises, prices and promos nobody gave it
const NEVER = /\b(ramal\w*|prediksi\w*|diskon|promo|gratis|testimoni|dijamin|pasti (akan|bakal)|rp\s?\d)/i;

/** one version, or null when a line is missing, too long or says what it may not */
function version(got, look, kind) {
  const src = Array.isArray(got) ? got[0] : got;
  if (!src || typeof src !== 'object') return null;
  const v = { title: cut(clean(src.title), 80), caption: kind === 'story' ? '' : cut(clean(src.caption), 1500) };
  if (!v.title || (kind !== 'story' && v.caption.length < 40)) return null;
  for (const [name, , max] of LOOKS[look].fields) {
    const s = clean(src[name]);
    if (/^art\d?$/.test(name)) { v[name] = s; continue; }
    if (!s || s.length > max) return null;
    v[name] = s;
  }
  return NEVER.test(Object.values(v).join(' ').replace(/tanpa prediksi|bukan (ramalan|prediksi)/gi, '')) ? null : v;
}

// three versions are written, each from its own side; the best one is kept
const SIDES = ['Tulis yang hangat dan jujur.', 'Tulis yang sedikit lucu dan dekat sama keseharian.', 'Tulis yang bikin orang berhenti dan mikir.'];
const best = async (versions, brief) => {
  if (versions.length < 2) return versions[0];
  try {
    const n = await askFor(
      'Kamu editor konten Instagram Mayanov, tarot reader yang gayanya hangat, santai dan jujur. Pilih versi yang paling bikin orang berhenti scroll, paling natural bahasa Indonesianya, paling spesifik, dan paling nyambung sama permintaannya. Jangan pilih yang klise, kaku, janggal, atau menjanjikan sesuatu. Jawab HANYA dengan JSON: {"best": nomor}',
      `Permintaan:\n${brief}\n\n${versions.map((v, i) => `Versi ${i + 1}:\n${JSON.stringify(v)}`).join('\n\n')}`,
      (got) => (versions[Number(got.best) - 1] ? { i: Number(got.best) - 1 } : null), 40, { tries: 1, timeout: 9_000, temperature: 0.1 });
    return versions[n.i];
  } catch { return versions[0]; } // (all of them passed the checks, so the first is fine too)
};

/** one post of a kind -> { title, caption, look, tone, slides, service } */
async function writeOne({ slot, look, idea, about, tone, ready, list, selling }) {
  const started = Date.now(), L = LOOKS[look];
  const near = specialDay(slot.day);
  const brief = [
    L.brief(ready),
    about && `Permintaan dari Mayanov (ini topiknya, ikutin):\n"""${about}"""`,
    idea && `Ide buat post ini: ${idea}`,
    `Dipasang ${slot.day}${near ? `, ${near} (pakai cuma kalau nyambung)` : ''}.`,
  ].filter(Boolean).join('\n\n');
  const shape = `Isi JSON-nya persis seperti ini:\n{\n${[['title', 'nama singkat post ini dalam bahasa Inggris, 3 sampai 7 kata'], ...L.fields,
    ...(slot.kind === 'story' ? [] : [['caption', 'caption-nya, 40 sampai 80 kata, 2 atau 3 paragraf pendek dipisah \\n\\n. Kalimat pertama bikin orang berhenti scroll. Jangan cuma ngulang tulisan di gambar']])].map(([k, what]) => `  "${k}": "${what}"`).join(',\n')}\n}`;
  const one = (side, timeout) => askFor(SYSTEM(selling), [brief, side, lessons(list), shape].filter(Boolean).join('\n\n'), (got) => version(got, look, slot.kind), 900, { tries: 1, timeout, temperature: 0.85 });
  const got = await Promise.allSettled(SIDES.map((s) => one(s, 26_000)));
  let good = got.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!good.length) {
    // the free limit or a wrong key stops everything; otherwise once more, if there's time
    const why = got.find((r) => r.reason?.status)?.reason;
    if (why || Date.now() - started > 28_000) throw why || got[0].reason;
    good = [await one(SIDES[0], 16_000)];
  }
  const v = await best(good, brief);
  return { title: v.title, caption: v.caption, look, tone, ...(ready.service ? { service: ready.service } : {}), slides: L.slides(v, ready, tone) };
}

/** which kind and idea for each post Sasa asked for; without the AI's help, taking turns */
async function plan(slots, about, list, shape) {
  const can = looksFor('post', shape);
  const turns = () => { const l = [...list]; return slots.map((s) => { const look = nextLook(s.kind, l, { shape }); l.unshift({ look, kind: s.kind }); return { look }; }); };
  if (slots[0].kind === 'story') return turns();
  try {
    const got = await askFor(
      `Kamu ahli strategi konten Instagram untuk Mayanov, tarot reader. Pilih bentuk yang paling cocok buat idenya. Bentuk yang ada:\n${can.map((k) => `- ${k}: ${LOOKS[k].temper}`).join('\n')}\n\nJawab HANYA dengan JSON: {"posts": [{"look": "nama bentuk", "idea": "isi post-nya dalam satu kalimat bahasa Indonesia"}]}`,
      `Permintaan: """${about}"""\nJumlah post: ${slots.length}.${slots.length > 1 ? ' Tiap post idenya beda dan bentuknya beda-beda, jangan ada dua bentuk sama berurutan. Urutkan supaya enak diikuti dari awal sampai akhir.' : ''}`,
      (x) => { const p = Array.isArray(x) ? x : x.posts; return Array.isArray(p) && p.length >= slots.length ? p : null; }, 150 + slots.length * 90, { tries: 1, timeout: 11_000, temperature: 0.5 });
    const l = [...list];
    return slots.map((s, i) => {
      let look = can.includes(got[i]?.look) ? got[i].look : nextLook('post', l, { shape });
      if (i && look === l[0].look && can.length > 1) look = nextLook('post', l, { shape });
      l.unshift({ look, kind: 'post' });
      return { look, idea: cut(clean(got[i]?.idea), 240) };
    });
  } catch (e) { if (e.status === 429 || e.status === 401 || e.status === 403) throw e; return turns(); }
}

/** the services sold in Indonesian now (Settings › Prices): posts only name these */
export async function onSale() {
  const ids = offersOf((await getPrices()).prices, 'idr').map((o) => o.serviceId);
  return Object.keys(SERVICES).filter((k) => ids.includes(k));
}

/** slots: [{ kind: 'post'|'story', day }] -> as many drafts, in the same order (null: that one
 *  didn't work). shape: '', 'one' or 'several'; not: kinds to leave out; look: this kind */
export async function writePosts(slots, about, list, { shape = '', not = [], look = '' } = {}) {
  if (!slots.length) return [];
  const selling = await onSale();
  let plans;
  if (look) plans = slots.map(() => ({ look }));
  else if (about && !not.length) plans = await plan(slots, about, list, shape);
  else { const l = [...list]; plans = slots.map((s) => { const x = { look: nextLook(s.kind, l, { shape, not }) }; l.unshift({ look: x.look, kind: s.kind }); return x; }); }
  if (!selling.length) plans.forEach((p) => { if (p.look === 'service') p.look = 'questions'; });
  // the colours take turns too, and so do the cards inside one batch
  const l = [...list];
  const jobs = plans.map((p, i) => { 
    const tone = nextTone(p.look, l), ready = LOOKS[p.look].ready(l, `${p.idea || ''} ${about || ''}`, selling);
    l.unshift({ look: p.look, tone, ...ready });
    return writeOne({ slot: slots[i], ...p, about, tone, ready, list, selling });
  });
  const got = await Promise.allSettled(jobs);
  if (got.every((r) => r.status === 'rejected')) throw got[0].reason;
  got.forEach((r) => { if (r.status === 'rejected') console.error('[agent] a draft failed:', r.reason?.message); });
  return got.map((r) => (r.status === 'fulfilled' ? r.value : null));
}

const SEO_SYSTEM = `Kamu membantu Mayanov, tarot reader di Indonesia (tarotreadingbymayanov.com), supaya websitenya lebih gampang ditemukan di Google.
Situsnya satu halaman, dengan layanan ${Object.values(SERVICES).map((s) => s[0]).join(', ')}, dan event.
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
