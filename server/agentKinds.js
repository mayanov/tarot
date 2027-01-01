// The kinds of Instagram posts the AI agent can make (board 'AI agent', part 1), what each one
// asks the AI for, and how its answer becomes pictures. The pictures themselves are put
// together in the browser (components/Dashboard/lib/agentPicture.ts) from public/agent.
//
// slide: { t (its layout), text: [the words on it, in order], card | cards, art, tone, n }

/** how long each line on a layout may be; the first line is always needed */
export const LINES = {
  pickCover: [34, 80], pickCard: [140, 80],
  cardCover: [48], idea: [28, 56, 130], cardEnd: [28, 80],
  listCover: [48, 70], listItem: [80],
  howCover: [44, 50], howStep: [30, 120],
  thought: [80, 30], joke: [100], ask: [48, 16, 16],
};

export const TONES = ['lilac', 'rose', 'teal', 'ochre', 'slate'];

// the 22 main cards: what they mean, and (for 'a card explained') what people often think
export const CARDS = {
  fool: ['The Fool', 'mulai hal baru, berani nyoba walau belum tahu semuanya', 'kartu ini berarti kamu bodoh'],
  magician: ['The Magician', 'kamu udah punya modal dan kemampuannya, tinggal dipakai dengan fokus', 'ini soal sulap atau orang yang nipu'],
  priestess: ['The High Priestess', 'dengerin intuisi, ada hal yang belum perlu diomongin', 'ada rahasia gelap yang disembunyiin'],
  empress: ['The Empress', 'merawat, kelimpahan, kasih waktu buat tumbuh', 'kartu ini cuma soal hamil'],
  emperor: ['The Emperor', 'struktur, batasan yang jelas, pegang kendali dengan tenang', 'ini selalu soal bapak atau bos yang galak'],
  hierophant: ['The Hierophant', 'tradisi, belajar dari yang lebih paham, nilai yang kamu pegang', 'kamu harus nurut sama aturan'],
  lovers: ['The Lovers', 'pilihan yang sesuai sama nilai kamu, hubungan yang jujur', 'pasti soal jodoh'],
  chariot: ['The Chariot', 'maju dengan arah yang jelas, ngatur dua keinginan yang beda', 'kamu harus ngebut'],
  strength: ['Strength', 'kuat yang lembut, sabar sama diri sendiri', 'kamu harus kuat terus dan nggak boleh nangis'],
  hermit: ['The Hermit', 'ambil jarak sebentar buat denger diri sendiri', 'kamu bakal sendirian terus'],
  wheel: ['Wheel of Fortune', 'keadaan berputar, ada hal di luar kendali kamu', 'ini kartu hoki'],
  justice: ['Justice', 'jujur, adil, lihat sebab dan akibat', 'kamu bakal kena masalah hukum'],
  hanged: ['The Hanged Man', 'jeda, lihat dari sudut lain, nggak semua harus sekarang', 'ada yang bakal celaka'],
  death: ['Death', 'satu bab selesai, ada tempat buat yang baru', 'ada yang bakal meninggal'],
  temperance: ['Temperance', 'seimbang, pelan-pelan, campur dengan takaran yang pas', 'hidupnya bakal datar aja'],
  devil: ['The Devil', 'kebiasaan atau keterikatan yang bikin susah lepas, dan kamu sebenarnya bisa milih', 'ada setan atau kena guna-guna'],
  tower: ['The Tower', 'yang rapuh runtuh, terus bisa dibangun ulang lebih jujur', 'bakal kena musibah'],
  star: ['The Star', 'harapan, pemulihan, istirahat setelah masa yang berat', 'semua keinginan langsung terkabul'],
  moon: ['The Moon', 'belum jelas, bedain rasa takut sama kenyataan', 'ada yang lagi bohongin kamu'],
  sun: ['The Sun', 'senang yang sederhana, hangat, apa adanya', 'nggak boleh sedih lagi'],
  judgement: ['Judgement', 'evaluasi diri, maafin yang lama, siap dipanggil ke hal baru', 'kamu lagi dihakimi'],
  world: ['The World', 'satu perjalanan selesai, rayain dulu', 'kamu harus keliling dunia'],
};
const PICKABLE = Object.keys(CARDS).filter((k) => !['death', 'devil', 'tower'].includes(k));
const PAIRS = [['moon', 'sun'], ['hermit', 'lovers'], ['strength', 'temperance'], ['hanged', 'chariot'], ['empress', 'emperor'], ['star', 'fool'], ['priestess', 'magician']];

// small paintings, by what they're for (the names the AI may choose from)
export const ARTS = { phone: 'telepon', note: 'catatan dan pensil', spread: 'tiga kartu tarot', candle: 'lilin', cup: 'secangkir kopi', heart: 'hati', book: 'buku', plant: 'tanaman kecil', clock: 'jam', letter: 'surat', door: 'pintu terbuka', coins: 'koin', calendar: 'kalender', bed: 'tempat tidur', star: 'bintang' };

// what's true about each service (from the website). No prices or lengths here: those change.
export const SERVICES = {
  chat: ['Chat', 'Tanya jawab tertulis. Langkahnya: pilih paket pertanyaan di website dan isi data, pilih mau dijawab lewat WhatsApp atau email, kirim cerita singkat dan pertanyaannya lewat WhatsApp, jawabannya dikirim bareng foto kartunya. Cocok buat yang belum siap ngobrol langsung.'],
  call: ['Call', 'Ngobrol langsung lewat WhatsApp Call atau Google Meet, Senin sampai Jumat. Langkahnya: pilih durasi, hari dan jam di website, siapin hal yang mau ditanya, di jamnya kita ngobrol sambil buka kartu. Bebas bertanya selama sesi.'],
  meetup: ['Meetup', 'Ketemu langsung di Jakarta Selatan, hari Jumat dan Minggu. Langkahnya: pilih durasi, hari dan jam di website, siapin cerita dan pertanyaannya, ketemu dan buka kartu bareng.'],
  newyear: ['New Year Reading 2027', 'Bacaan tertulis tentang gambaran tahun 2027, cinta, karier dan keuangan. Langkahnya: pesan di website dan isi data, kartunya dibuka dan ditulis khusus buat kamu, bacaannya dikirim sebagai PDF lewat WhatsApp.'],
};

/** n different ones at random, those used least recently first */
const pickOf = (all, n, used = []) => {
  const age = (k) => { const i = used.indexOf(k); return i < 0 ? 99 : i; };
  return all.map((k) => [k, Math.min(age(k), 30) + Math.random() * 6]).sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
};
const cardsUsed = (list) => list.flatMap((x) => x.cards || (x.slides || []).flatMap((s) => s.cards || (s.card ? [s.card] : [])));
const named = (about) => Object.keys(CARDS).filter((k) => {
  const name = CARDS[k][0].replace(/^The /, '');
  return new RegExp(`\\b${CARDS[k][0].startsWith('The ') ? 'the ' : ''}${name}\\b|\\bkartu ${name}\\b|\\b${name} card\\b`, 'i').test(about || '');
});
const cardLine = (k) => `${CARDS[k][0]}: ${CARDS[k][1]}`;
/** the other papers, starting somewhere new, so the pictures of one post differ */
const papers = (first) => { const i = Math.max(0, TONES.indexOf(first)), r = TONES.includes(first) ? 0 : Math.floor(Math.random() * 5); return TONES.map((_, j) => TONES[(i + r + j) % 5]); };
const artOf = (v, or) => (Object.hasOwn(ARTS, String(v || '').trim()) ? String(v).trim() : or);
const ART_NOTE = `satu dari: ${Object.entries(ARTS).map(([k, v]) => `${k} (${v})`).join(', ')}`;

// each kind: shape, when to use it, what it needs (ready), the fields asked for
// [name, what goes in it, longest], and the pictures made of them
export const LOOKS = {
  pick: {
    shape: 'several', tones: ['twilight', 'dusk'], temper: 'Pick a card: people choose one of three face-down cards and swipe',
    ready: (list, about) => ({ cards: [...new Set([...named(about), ...pickOf(PICKABLE, 3, cardsUsed(list))])].slice(0, 3) }),
    brief: (r) => `Post "pilih satu kartu" dengan 4 gambar: sampul dengan 3 kartu tertutup, lalu satu gambar per kartu.\nKartunya, berurutan: ${r.cards.map((k, i) => `${i + 1}) ${cardLine(k)}`).join('; ')}.\nCaption ngajak orang milih angka 1, 2 atau 3 dan cerita dapat yang mana. JANGAN bocorin kartunya di caption.`,
    fields: [['big', 'judul sampul, ngajak milih satu kartu, 2 sampai 5 kata', 34], ['small', 'satu kalimat ajakan, maksimal 10 kata', 80],
      ...[1, 2, 3].flatMap((n) => [[`say${n}`, `pesan kartu ${n} buat pembaca, 1 atau 2 kalimat pendek, maksimal 18 kata, tanpa nyebut nama kartunya`, 140], [`ask${n}`, `satu pertanyaan refleksi dari kartu ${n}, maksimal 10 kata`, 80]])],
    slides: (v, r, tone) => { const p = papers(); return [{ t: 'pickCover', text: [v.big, v.small], tone }, ...r.cards.map((card, i) => ({ t: 'pickCard', n: i + 1, card, text: [v[`say${i + 1}`], v[`ask${i + 1}`]], tone: p[i] }))]; },
  },
  card: {
    shape: 'several', tones: ['sunset', 'twilight', 'dusk'], temper: 'A card explained: what people think a tarot card means, and what it really means',
    ready: (list, about) => ({ cards: [named(about)[0] || pickOf(Object.keys(CARDS), 1, cardsUsed(list))[0]] }),
    brief: (r) => { const c = CARDS[r.cards[0]]; return `Post yang ngejelasin satu kartu tarot dengan 4 gambar: sampul, yang orang kira, yang sebenarnya, dan satu pertanyaan.\nKartunya ${c[0]}. Arti sebenarnya: ${c[1]}. Yang sering orang kira: ${c[2]}.`; },
    fields: [['big', 'judul sampul yang nyebut nama kartunya dan bikin penasaran, 3 sampai 7 kata', 48], ['wrong', 'yang orang kira, ditulis kayak ucapan orang, 2 sampai 6 kata', 50], ['wrongMore', 'satu kalimat santai kenapa orang mikir gitu, maksimal 16 kata', 130],
      ['right', 'arti yang sebenarnya, 3 sampai 7 kata', 56], ['rightMore', 'satu atau dua kalimat penjelasan yang gampang, maksimal 18 kata', 130], ['ask', 'satu pertanyaan buat diri sendiri dari kartu ini, maksimal 10 kata', 80]],
    slides: (v, r, tone) => { const p = papers(); return [{ t: 'cardCover', card: r.cards[0], text: [v.big], tone },
      { t: 'idea', text: ['Yang orang kira', `“${v.wrong.replace(/^["“”']+|["“”'.]+$/g, '')}”`, v.wrongMore], tone: p[0] }, { t: 'idea', text: ['Yang sebenarnya', v.right, v.rightMore], tone: p[1] },
      { t: 'cardEnd', card: r.cards[0], text: ['Tanya ke diri sendiri', v.ask], tone: p[2] }]; },
  },
  questions: {
    shape: 'several', tones: TONES, temper: 'Questions to keep: three questions for yourself around one theme, made to save',
    ready: () => ({}),
    brief: () => 'Post berisi 3 pertanyaan buat diri sendiri tentang SATU tema, dengan 4 gambar: sampul, lalu satu pertanyaan per gambar. Pertanyaannya harus spesifik dan enak dijawab, jangan umum kayak "apa tujuan hidupmu". Caption ngajak nyimpen post ini.',
    fields: [['big', 'judul sampul, misalnya "3 pertanyaan sebelum tidur", 3 sampai 6 kata', 48], ['small', 'satu baris kecil di sampul, maksimal 9 kata', 70], ['art', ART_NOTE, 12],
      ['q1', 'pertanyaan pertama, dari sudut "aku", 5 sampai 10 kata', 80], ['q2', 'pertanyaan kedua, dari sudut "aku", 5 sampai 10 kata', 80], ['q3', 'pertanyaan ketiga, dari sudut "aku", 5 sampai 10 kata', 80]],
    slides: (v, r, tone) => { const p = papers(tone); return [{ t: 'listCover', art: artOf(v.art, 'candle'), text: [v.big, v.small], tone }, ...[1, 2, 3].map((n) => ({ t: 'listItem', n, text: [v[`q${n}`]], tone: p[n] }))]; },
  },
  service: {
    shape: 'several', tones: ['sunset', 'lilac', 'teal'], temper: 'How a service works: one of Mayanov’s services in three easy steps',
    ready: (list, about, selling) => {
      const on = Object.keys(SERVICES).filter((k) => !selling || selling.includes(k));
      const asked = on.find((k) => new RegExp(`\\b(${{ chat: 'chat', call: 'call|telepon|telpon', meetup: 'meetup|meet up|ketemu|tatap muka', newyear: 'new year|tahun baru' }[k]})\\b`, 'i').test(about || ''));
      return { service: asked || pickOf(on, 1, list.map((x) => x.service).filter(Boolean))[0] };
    },
    brief: (r) => `Post yang ngenalin satu layanan dengan 4 gambar: sampul, lalu 3 langkah gampang.\nLayanannya ${SERVICES[r.service][0]}. Faktanya, dan cuma ini yang boleh dipakai: ${SERVICES[r.service][1]}\nTujuannya bikin orang yang belum pernah jadi nggak deg-degan. Caption nutup dengan link di bio.`,
    fields: [['big', `judul sampul yang nyebut layanannya, kayak ngobrol, 3 sampai 6 kata`, 44], ['small', 'satu baris kecil, maksimal 6 kata', 50],
      ...[1, 2, 3].flatMap((n) => [[`step${n}`, `langkah ${n}, 2 sampai 4 kata`, 30], [`more${n}`, `penjelasan langkah ${n}, 1 atau 2 kalimat, maksimal 16 kata`, 120], [`art${n}`, `gambar buat langkah ${n}, ${n === 1 ? ART_NOTE : 'dari daftar yang sama, jangan sama dengan yang lain'}`, 12]])],
    slides: (v, r, tone) => {
      const cover = { chat: 'letter', call: 'phone', meetup: 'cup', newyear: 'calendar' }[r.service];
      const arts = [];
      [1, 2, 3].forEach((n) => arts.push([artOf(v[`art${n}`], ''), ['calendar', 'note', 'spread'][n - 1], 'star', 'candle', 'heart'].find((a) => a && !arts.includes(a) && a !== cover)));
      const p = papers(tone);
      return [{ t: 'howCover', art: cover, text: [v.big, v.small], tone }, ...[1, 2, 3].map((n) => ({ t: 'howStep', n, art: arts[n - 1], text: [v[`step${n}`], v[`more${n}`]], tone: p[n] }))];
    },
  },
  thought: {
    shape: 'one', tones: TONES, temper: 'One thought: a short, quiet sentence with a small twist',
    ready: () => ({}),
    brief: () => 'Post satu gambar berisi SATU pikiran pendek yang kena, dengan kejutan kecil di baris kedua. Contoh bentuknya (jangan disalin): "Kadang jawabannya bukan iya atau nggak." lalu "Tapi belum." Jangan klise, jangan kayak kata-kata motivasi.',
    fields: [['big', 'kalimat utamanya, 5 sampai 10 kata', 80], ['twist', 'baris kedua yang bikin beda, 1 sampai 4 kata', 30]],
    slides: (v, r, tone) => [{ t: 'thought', text: [v.big, v.twist], tone }],
  },
  joke: {
    shape: 'one', tones: ['dusk', 'twilight', 'sunset'], temper: 'Shiba joke: the shiba tarot reader says something funny and relatable',
    ready: () => ({}),
    brief: () => 'Post satu gambar: seekor shiba pembaca tarot pakai kacamata hitam ngomong satu kalimat lucu di balon kata. Humornya kering, dekat sama keseharian orang yang suka tarot (overthinking, nanya hal yang sama tiga kali, chat nggak dibalas, tanggal tua). Contoh bentuknya (jangan disalin): "Kartunya bilang istirahat, bukan buka chat mantan jam 2 pagi." Lucu tanpa ngejek orangnya.',
    fields: [['line', 'yang diomongin si shiba, satu kalimat, 7 sampai 15 kata', 100]],
    slides: (v, r, tone) => [{ t: 'joke', text: [v.line], tone }],
  },
  ask: {
    shape: 'story', tones: ['twilight', 'dusk'], temper: 'Question story: a light question with two answers, one card each',
    ready: (list) => { const used = cardsUsed(list.slice(0, 20)); return { cards: [...PAIRS].sort((a, b) => used.includes(a[0]) - used.includes(b[0]) || Math.random() - 0.5)[0] }; },
    brief: (r) => `Story satu gambar: satu pertanyaan ringan dengan dua pilihan jawaban, masing-masing di bawah satu kartu.\nKartu kiri ${cardLine(r.cards[0])}. Kartu kanan ${cardLine(r.cards[1])}. Jawabannya harus nyambung sama kartunya. Orang bakal milih lewat poll.`,
    fields: [['big', 'pertanyaannya, 3 sampai 7 kata', 48], ['left', 'jawaban kiri, 1 atau 2 kata', 16], ['right', 'jawaban kanan, 1 atau 2 kata', 16]],
    slides: (v, r, tone) => [{ t: 'ask', cards: r.cards, text: [v.big, v.left, v.right], tone }],
  },
};

const newest = (list) => list.filter((x) => x.look);
/** the kinds that fit a slot ('post' or 'story') and what was asked for ('one', 'several') */
export const looksFor = (kind, shape = '') => Object.keys(LOOKS).filter((k) => (kind === 'story' ? LOOKS[k].shape === 'story' : shape ? LOOKS[k].shape === shape : LOOKS[k].shape !== 'story'));

/** which kind next: never the last one again, the longest unused first, those Sasa skips
 *  less often, and one image and several images taking turns */
export function nextLook(kind, list, { shape = '', not = [] } = {}) {
  const seen = newest(list).filter((x) => (x.kind === 'story') === (kind === 'story'));
  const all = looksFor(kind, shape);
  const can = all.filter((k) => !not.includes(k) && k !== seen[0]?.look);
  const score = (k) => {
    const i = seen.findIndex((x) => x.look === k);
    const skips = seen.slice(0, 24).filter((x) => x.look === k && x.status === 'skipped').length;
    const turn = !shape && seen[0] && LOOKS[seen[0].look]?.shape !== LOOKS[k].shape ? 5 : 0;
    return (i < 0 ? 12 : Math.min(i, 12)) - skips * 3 + turn + Math.random() * 3;
  };
  return (can.length ? can : all).map((k) => [k, score(k)]).sort((a, b) => b[1] - a[1])[0][0];
}
/** its main colour: not the one the last post had */
export const nextTone = (look, list) => {
  const last = newest(list)[0]?.tone;
  const can = LOOKS[look].tones.filter((t) => t !== last);
  return can[Math.floor(Math.random() * can.length)];
};

const DAYS = { '01-01': 'Tahun Baru', '02-14': 'Valentine', '04-21': 'Hari Kartini', '08-17': 'Hari Kemerdekaan Indonesia', '10-31': 'Halloween', '12-22': 'Hari Ibu', '12-25': 'Natal', '12-31': 'malam Tahun Baru' };
/** what's special on a day, for the AI to use if it fits (the moon by its average cycle) */
export function specialDay(day) {
  const out = [];
  if (DAYS[day.slice(5)]) out.push(DAYS[day.slice(5)]);
  const age = (((Date.parse(`${day}T05:00:00Z`) - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000) % 29.530588 + 29.530588) % 29.530588;
  if (age < 1 || age > 28.5) out.push('sekitar bulan baru');
  if (Math.abs(age - 14.77) < 1) out.push('sekitar bulan purnama');
  return out.join(', ');
}
