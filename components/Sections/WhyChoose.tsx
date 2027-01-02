import React from 'react';
import FadeIn from '../UI/FadeIn';
import MaskReveal from '../UI/MaskReveal';
import Testimonials from './Testimonials';
import PencilRule from '../UI/PencilRule';

interface WhyChooseProps {
  isIndonesian?: boolean;
}

interface ReasonItem {
  label: string; // small supporting category
  stat: string;  // the calm headline statement
}

const WhyChoose: React.FC<WhyChooseProps> = ({ isIndonesian = false }) => {
  const reasonsGlobal: ReasonItem[] = [
    { label: 'Empowering', stat: 'Your power, first' },
    { label: 'Warm & safe', stat: 'Therapy meets a best friend' },
    { label: 'Flexible', stat: 'Chat, call, or in person' },
    { label: 'Confidential', stat: 'Stays between us' },
    { label: 'Experienced', stat: 'Reading since 2009' },
    { label: 'Honest', stat: 'The real read, with care' },
  ];

  const reasonsID: ReasonItem[] = [
    { label: 'Empowering', stat: 'Fokus ke langkah nyata' },
    { label: 'Hangat & aman', stat: 'Senyaman curhat ke bestie' },
    { label: 'Fleksibel', stat: 'Chat, call, atau tatap muka' },
    { label: 'Rahasia', stat: 'Berhenti di antara kita' },
    { label: 'Berpengalaman', stat: 'Membaca sejak 2009' },
    { label: 'Jujur', stat: 'Apa adanya, dengan hati' },
  ];

  const reasons = isIndonesian ? reasonsID : reasonsGlobal;

  return (
    <section id="why-choose" className="relative isolate overflow-hidden">
      {/* LIGHT band — white with dark text (no seam lines) */}
      <div className="bg-paper relative isolate overflow-hidden text-ink">
        <div className="relative z-10 mx-auto px-8 pt-14 md:pt-20">
          {/* Lead — centered heading + paragraph */}
          <FadeIn>
            <h2 className="letterpress-lg pb-[0.14em] -mb-[0.14em] font-elegant font-semibold text-ink text-[1.875rem] sm:text-[3.2rem] lg:text-[4rem] leading-[1.02] tracking-[-0.025em] max-w-4xl mx-auto text-center">
              <MaskReveal>{isIndonesian ? 'Kenapa tarot sama Mayanov?' : 'Why work with me?'}</MaskReveal>
            </h2>
            <p className="letterpress-lg mt-6 md:mt-7 max-w-[36rem] mx-auto text-center font-elegant text-ink/80 text-base md:text-[1.35rem] leading-[1.5]">
              {isIndonesian
                ? 'Sesi tarot yang tidak kaku atau menyeramkan — ruang aman untuk bercerita, dengan kesimpulan jelas dan langkah yang bisa kamu ambil.'
                : 'The objectivity of a therapist mixed with the warmth of a best friend — grounded, practical, and centered on you.'}
            </p>
          </FadeIn>

          {/* Editorial list — no cards, no feature icons: calm centered columns (two on
              phones and tablets, three on bigger screens) of big serif statements, each with a small
              lowercase italic label as a quiet kicker above it. Magazine, not a feature grid. */}
          <div className="mt-10 md:mt-20 mx-auto max-w-4xl lg:max-w-6xl grid grid-cols-2 lg:grid-cols-3 gap-x-5 md:gap-x-16 lg:gap-x-14 gap-y-8 md:gap-y-14">
            {reasons.map((reason, index) => (
              <FadeIn key={index} delay={Math.min(index, 6) * 80} dir="up">
                <div className="letterpress-lg group/row text-center">
                  {/* kicker label, pencilled by hand like the card hint above the pricelist
                      (the pencil face is cut down to the letters it needs: add any new ones in scripts/handwriting-fonts.mjs and run it) */}
                  <span className="block w-fit mx-auto -rotate-2 font-['Reenie_Beanie',cursive] lowercase text-moon/80 text-[1.25rem] md:text-[1.6rem] leading-none [filter:url(#pencil-icon)] transition-colors duration-500 group-hover/row:text-moon">
                    {reason.label}
                  </span>
                  {/* the statement does the talking */}
                  <p className="mt-1.5 md:mt-2.5 font-elegant text-ink text-[1.0625rem] md:text-[1.95rem] lg:text-[1.6rem] xl:text-[1.95rem] leading-[1.2] tracking-[-0.015em]">
                    {reason.stat}
                  </p>
                  {/* a short pencil stroke under each, drawn out further on hover */}
                  <PencilRule className="mx-auto mt-3 md:mt-4 w-10 text-moon/45 transition-[width,color] duration-500 group-hover/row:w-20 group-hover/row:text-moon/70" />
                </div>
              </FadeIn>
            ))}
          </div>
        </div>

        {/* ===== Social proof — testimonials merged into this section ===== */}
        <div className="pt-14 md:pt-32 pb-14 md:pb-28">
          <Testimonials isIndonesian={isIndonesian} />
        </div>
      </div>
    </section>
  );
};

export default WhyChoose;
