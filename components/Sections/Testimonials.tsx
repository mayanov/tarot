import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import PencilArrow from '../UI/PencilArrow';
import FadeIn from '../UI/FadeIn';
import WatercolorWash from '../UI/WatercolorWash';
import { btnSecondaryLight } from '../UI/buttons';
import ButtonInk from '../UI/ButtonInk';

interface TestimonialsProps {
  isIndonesian?: boolean;
}

const Testimonials: React.FC<TestimonialsProps> = ({ isIndonesian = false }) => {

  const reviewsEN = [
    {
      text: "had a 1 hr call session with Mayanov and it was suuuuper great. she really helped me out when i got stuck on what to ask next and didn't judge my 'stupid' questions (lol, thank u!). i actually feel relieved after the call, not just because of the reading, but because i could pour out everything i was curious about before. thank youuuuu~",
      author: "Dessy A.",
      location: "Google Review"
    },
    {
      text: "maya is such a beautiful soul. she’s also passionate about reading the cards and very accommodating in answering all my questions. and on top of anything, no questions is petty or insignificant. all is welcome and she’s happily to open the cards for us. def a happy client here.",
      author: "Novita P.",
      location: "Google Review"
    },
    {
      text: "Had my first tarot session today and it was such a great experience! It was clear and insightful and I felt super comfortable throughout, will definitely do it again hehe 😆😆",
      author: "Azirah B.",
      location: "Google Review"
    },
    {
      text: "I had an incredibly insightful and helpful tarot reading with Maya. She was able to connect with me on a deep level and interpret the cards in a way that was incredibly relevant to my life. Her guidance was supportive and non-judgmental, and I felt truly seen and heard. Super impressed with her and her sessions were always very healing 🫶🏼 Thank you so much Maya!",
      author: "Sid H.",
      location: "Google Review"
    },
    {
      text: "This is my first tarot reading of my life and I find the reading sessions with Maya really helpful and was a comforting experience. During some of the questions I asked, She is being proactive and kind enough to do additional reading by herself so that I can get the best answer possible",
      author: "Surya",
      location: "Google Review"
    },
    {
      text: "She is the best tarot reader so far, in my opinion. Kak Maya provides explanations that are easy to understand and simple. I feel guided by her...",
      author: "Fahmi P.",
      location: "Google Review"
    },
    {
      text: "very eloquent and structured in interpreting her cards. A good listener and observer, Maya always makes reading sessions straightforwardly eye-opening.",
      author: "Anestya P.",
      location: "Google Review"
    },
    {
      text: "Spot on reading by Maya. Great personality! gives clarity and the whole experience was an eye opening.",
      author: "Nichola N.",
      location: "Google Review"
    },
    {
      text: "love my session with maya! her readings and explanations were very clear. very understanding, no judgement, she helped with some advises as well :) very recommended.",
      author: "Halena R.",
      location: "Google Review"
    },
    {
      text: "Good listener and the readings are on point, giving a concrete examples and advice also! Can talk normally with her, no need to be nervous :D",
      author: "Celine C.",
      location: "Google Review"
    },
    {
      text: "She was so kind, on time, and she kindly helped me to understand the readings. It was really helpful for me to connect the dots. Thank you so much, Maya!",
      author: "Carissa N.",
      location: "Google Review"
    },
    {
      text: "It was a fun experience. I loved how she delivered the messages, so insightful.",
      author: "Vasa A.",
      location: "Google Review"
    },
    {
      text: "She’s so polite, willing to listen to our problems. No judgmental statement from her. She’s really a good reader and a good listener",
      author: "Vivi S.",
      location: "Google Review"
    },
    {
      text: "Hit her up for tarot readings!! She's great at them and super sweet! 😊😊",
      author: "Tasya P.",
      location: "Google Review"
    },
    {
      text: "I don't really trust tarot, except for this one. Top notch reading 👍",
      author: "Astrid D.",
      location: "Local Guide"
    },
    {
      text: "A nice person to talk to, can give a good common sense behind the Tarot reading.. Recommended..",
      author: "Fauke B.",
      location: "Google Review"
    },
    {
      text: "A very heartfelt consultation💗 Tysm Maya!!",
      author: "Naomi L.",
      location: "Google Review"
    }
  ];

  // REAL REVIEWS FROM GOOGLE (Transcribed & Anonymized)
  const reviewsID = [
    {
      text: "Bintangnya cuma Lima aja??? Kurang! Dibacain tarot sama Mayanov tuh kek main \"Dingdong\" pingin nambah koin terus. Seasik itu. Ga mau udahan. Cuy kok ya pas semua bacaannya. Wagelaseh. Mayanov selalu punya jawaban atas segala pertanyaan dan pernyataan. Bikin nyaman kek dipeluk orang yang kita sayang (tsaelah).",
      author: "Rica E.",
      location: "Google Review"
    },
    {
      text: "Kakaknya asik, ramah, blunt tapi ngena banget. Ini lebih ke sesi self improvement sama inner work sih. Seperti ngobrol curhat sama bestie tapi ada kesimpulan yang jelas.",
      author: "Raissa A.",
      location: "Local Guide"
    },
    {
      text: "Terima kasih Mayanov yang sudah menampar aku dengan bacaan tarotnya. Ini pembacaan yg evaluatif dan rasional, Maya juga sampaikan saran-saran yg antisipatif dan make sense berdasarkan bacaan tarotnya.",
      author: "Violla R.",
      location: "Google Review"
    },
    {
      text: "Thank you Maya!!! super seneng bisa dibacain sm Maya, cara memberi masukannya jelas dan eye opening, menenangkan :)",
      author: "Nadya A.",
      location: "Google Review"
    },
    {
      text: "First time reading tarot for me, dan seru bgt bisa sharing sm kak maya! Thank you kak udah bantu kasih saran dan jalan keluar dari masalah yg cukup buntu ini haha.",
      author: "Nadhila S.",
      location: "Google Review"
    },
    {
      text: "Ngobrol sama Maya seperti ngobrol dengan teman lama, walau baru kenal. She's a good listener dan berusaha memberikan saran2 yang mungkin bisa membantu kedepannya.",
      author: "Nana S.",
      location: "Local Guide"
    },
    {
      text: "Very very very helpful biar dikata dari sesi tafsir tarot, malah jadi curhat x gibah berkepanjangan HAHAHA. Lebih ke spiritual guidance nya oke banget, saya sih yes.",
      author: "N. Sadav",
      location: "Google Review"
    },
    {
      text: "My tarot reading with Maya was truly insightful and professional. For me, this reading was more like talking to a therapist. 🥹😆 Maya explained things fluently, contextually, and provided doable solutions.",
      author: "Annisa A.",
      location: "Local Guide"
    },
    {
      text: "Ka maya friendly banget, spt ngobrol sama temen sendiri, cara ngejelasinnya mudah di cerna, bebas nanya apa aja selama 30 menit itu sampe ga terasa sesinya berakhir hehe.",
      author: "Desti R.",
      location: "Google Review"
    },
    {
      text: "VERY ON POINTTTT! very eye-opening indeed dan cara jelasinnya juga very clear jadi cepet paham dan nyambunginnya juga. will for sure do another reading here.",
      author: "Dea A.",
      location: "Google Review"
    },
    {
      text: "Aku suka sih sesi aku yang satu jam...pertama aku kira bakal kelamaan dan awkward tapi lama lama enggak kok dan pertanyaan yang di bisa di tanya banyak banget jadi aku suka. Kartu-kartu yang keluat juga di jelasin dengan baik.",
      author: "Marcello T.",
      location: "Local Guide"
    },
    {
      text: "Thankyou so much mba Maya tlh mendengar keluh kesah saya. Tanpa saya jelaskan secara detail mengenai persoalan saya bacaan kartu mba Maya sngt akurat.",
      author: "Grace T.",
      location: "Google Review"
    },
    {
      text: "I just want to say thank you Mba Maya for the session! Very eye-opening dan jadi makin yakin sama yang udah dijalanin. Will go back to you for another sessions in the future 😁",
      author: "Ayu G.",
      location: "Google Review"
    },
    {
      text: "Sesi tarotnya seru, humble kakaknya , setiap kartu yang dibacakan itu detail dan jelas , enak dan nyaman diajak curhat jadi jatuhnya sesi ngobrolnya juga lebih santai.",
      author: "Yeni O.",
      location: "Google Review"
    },
    {
      text: "Thankyou bgt kakk udah dibacain, puas bgt karna bisa buka pandangan aku yg awalnga kalut jd lebih bisa yakin sm next step nya harus gimana, very helping dan enak bgt ngobrolnya.",
      author: "Hana A.",
      location: "Google Review"
    },
    {
      text: "SPOT ON!!! Cukup dapet clarity yg jelas untuk lebih memahami lebih dalam ttg diri sendiri and what to do.",
      author: "Maharani S.",
      location: "Google Review"
    },
    {
      text: "RELATEEEE! Dan bener-bener ngebuka pikiran bgttt, thankyouuu!🫶🏻",
      author: "Anggie A.",
      location: "Google Review"
    },
    {
      text: "Really helpfulll. Gak cuman readingnya yang oke, tpi bisa juga sambil curcol dan dpt saran juga based on reading. Makasiii kakkk 😊😊",
      author: "Claresta P.",
      location: "Local Guide"
    },
    {
      text: "Kartu yg pertama kali kaka keluarin tentang pertemuan kita itu bener banget, layaknya orang yg melepas rindu. Makasih banyak ya ka Maya ✨💕",
      author: "Ann K.",
      location: "Google Review"
    },
    {
      text: "Sangat membantu dalam memberikan jawaban dari semua pertanyaan yang saya ajukan, memberikan saran dan masukan yang sangat relevan dan memberitahu saya hal-hal apa di dalam diri saya yang harus saya tingkatkan 🙏",
      author: "Putri A.",
      location: "Google Review"
    },
    {
      text: "Enakkk buat ngobrol, dan resonate apa yg dibilang tentang doi. Makasih banyak kak pikiranku jadi terbukaaa",
      author: "Greantea L.",
      location: "Google Review"
    }
  ];

  const reviews = isIndonesian ? reviewsID : reviewsEN;

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // Reset to the first review when the market (and thus the list) changes.
  useEffect(() => { setIndex(0); }, [isIndonesian]);

  // Auto-advance one review every few seconds; pause on hover.
  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % reviews.length), 6800);
    return () => clearInterval(id);
  }, [paused, reviews.length]);

  const go = (dir: number) => setIndex((i) => (i + dir + reviews.length) % reviews.length);

  // Changing review: the old one fades out, then — in the instant nothing is showing
  // — the block takes the new one's height (no animation, so it never lags behind
  // the words; a short review isn't left floating in a long one's space), and the
  // new one fades in.
  const FADE_MS = 260;
  const [shown, setShown] = useState(index);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (index === shown) return;
    setVisible(false);
    const t = window.setTimeout(() => { setShown(index); setVisible(true); }, FADE_MS);
    return () => clearTimeout(t);
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  const quoteRefs = useRef<(HTMLElement | null)[]>([]);
  const [quoteH, setQuoteH] = useState<number>();
  useLayoutEffect(() => {
    const el = quoteRefs.current[shown];
    if (!el) return;
    const measure = () => setQuoteH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown, reviews]);

  return (
    <div id="testimonials" className="relative overflow-hidden isolate text-ink scroll-mt-28">
      {/* intro — a warm, human framing (no star-rating stat) */}
      <FadeIn>
        <div className="mx-auto px-8 max-w-2xl text-center">
          <h2 className="letterpress-lg pb-[0.14em] -mb-[0.14em] font-elegant font-semibold text-ink text-[1.625rem] sm:text-[2.6rem] lg:text-[3rem] leading-[1.06] tracking-[-0.02em]">
            {isIndonesian ? 'Dalam kata mereka' : 'In their own words'}
          </h2>
        </div>
      </FadeIn>

      {/* one quote at a time — a slow, breathing rotation (pause on hover); the
          reviews are stacked, and the block fits the one on show */}
      <div
        className="relative mx-auto px-8 mt-10 md:mt-14"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        {/* one broad watercolour brushstroke swept behind the quote */}
        <div aria-hidden className="pointer-events-none absolute -inset-y-10 md:-inset-y-14 inset-x-0 -z-10 mx-auto max-w-6xl xl:max-w-[86rem] 2xl:max-w-[94rem]">
          <WatercolorWash variant="stroke" />
        </div>
        {/* a large, faint opening quote mark */}
        <div aria-hidden className="pointer-events-none text-center font-elegant text-moon/60 text-[5rem] md:text-[7rem] leading-[0.28] select-none"><span className="print-ink mix-blend-multiply inline-block py-[0.5em] -my-[0.5em]">&ldquo;</span></div>

        <div
          className="relative grid items-start max-w-3xl lg:max-w-4xl xl:max-w-[72rem] 2xl:max-w-[80rem] mx-auto mt-5 md:mt-7"
          style={{ height: quoteH }}
        >
          {reviews.map((r, i) => {
            const active = i === shown && visible;
            return (
              <blockquote
                key={i}
                ref={(el) => { quoteRefs.current[i] = el; }}
                aria-hidden={!active}
                style={{
                  gridArea: '1 / 1',
                  opacity: active ? 1 : 0,
                  filter: active ? 'none' : 'blur(5px)',
                  // once faded out a quote isn't drawn at all: twenty blurred copies
                  // stacked under the shown one were each kept as a layer on phones
                  visibility: active ? 'visible' : 'hidden',
                  // a quick fade with a soft defocus; the next one only comes in once
                  // this one has gone, so the words never overlap
                  transition: `opacity ${FADE_MS}ms ease-out, filter ${FADE_MS}ms ease-out, visibility 0s linear ${active ? 0 : FADE_MS}ms`,
                }}
                className={`flex flex-col items-center text-center ${active ? '' : 'pointer-events-none'}`}
              >
                {/* the customer's own words, in italic: set apart from the headings and Mayanov's voice */}
                <p className="letterpress-lg font-elegant italic text-plum text-[1.125rem] md:text-[1.9rem] leading-[1.42] tracking-[-0.005em]">
                  {r.text}
                </p>
                {/* signed by hand, in the same script as Mayanov's signature in About */}
                <footer className="mt-6 md:mt-8 flex items-center justify-center gap-3 font-elegant">
                  <span className="letterpress text-moon">&mdash;</span>
                  <span className="letterpress-lg inline-block py-[0.3em] -my-[0.3em] px-2 -mx-2 font-signature text-moon text-[1.85rem] md:text-[2.6rem] leading-none">{r.author}</span>
                </footer>
              </blockquote>
            );
          })}
        </div>
      </div>

      {/* the arrows flank the Google button, so they're found in the same place on
          every screen instead of drifting out to the window's edges */}
      <div className="flex items-center justify-center gap-1 sm:gap-5 mt-12 md:mt-16 px-2">
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label={isIndonesian ? 'Sebelumnya' : 'Previous'}
          className="shrink-0 p-2 text-ink/70 hover:text-moon transition-colors duration-500"
        >
          <PencilArrow dir="left" weight="medium" className="w-5 h-5 md:w-6 md:h-6" />
        </button>
        <a
          href="https://share.google/4LrmhpcgHNXX9bTzr"
          target="_blank"
          rel="noopener noreferrer"
          className={`${btnSecondaryLight} inline-flex gap-2 whitespace-nowrap px-5 sm:px-7 py-2.5 sm:py-3 text-[0.9rem] sm:text-[1.05rem]`}
        >
          <ButtonInk kind="secondary" tone="light">
            <span>{isIndonesian ? 'Lihat semua review di Google' : 'Read all reviews on Google'}</span>
          </ButtonInk>
        </a>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label={isIndonesian ? 'Berikutnya' : 'Next'}
          className="shrink-0 p-2 text-ink/70 hover:text-moon transition-colors duration-500"
        >
          <PencilArrow weight="medium" className="w-5 h-5 md:w-6 md:h-6" />
        </button>
      </div>
    </div>
  );
};

export default Testimonials;