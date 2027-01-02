import React, { useEffect, useRef, useState } from 'react';
import { trackBookClick } from '../../services/analytics';
import { smoothScrollToId, touchScreen, cssScrollTimeline } from '../UI/scroll';
import CelestialMark from '../UI/CelestialMark';
import { btnPrimaryDark } from '../UI/buttons';
import ButtonInk from '../UI/ButtonInk';
import Background from '../Layout/Background';
import { REVEAL_FLIGHT_MS } from '../Layout/Loader';

interface HeroProps {
  isIndonesian?: boolean;
}

// a long, soft settle: the content drifts up into place rather than snapping
const EASE = 'cubic-bezier(0.22,1,0.36,1)';

// Soft fade-and-rise for each hero piece — opacity + transform only, so it's fully
// GPU-composited. Defined OUTSIDE Hero so it isn't re-created (and remounted, which
// skipped the transition) on every render.
const Rise: React.FC<{ shown: boolean; children: React.ReactNode; delay?: number; className?: string }> = ({ shown, children, delay = 0, className = '' }) => (
  <div
    className={className}
    style={{
      opacity: shown ? 1 : 0,
      transform: shown ? 'translateY(0)' : 'translateY(14px)',
      transition: `opacity 1.4s cubic-bezier(0.4,0,0.2,1) ${delay}ms, transform 1.8s ${EASE} ${delay}ms`,
      willChange: 'opacity, transform',
    }}
  >
    {children}
  </div>
);

const Hero: React.FC<HeroProps> = ({ isIndonesian = false }) => {
  const [shown, setShown] = useState(false);
  const heroRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<HTMLDivElement>(null);
  const moonRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  // on a phone the same choreography runs as CSS scroll-driven animations (index.css,
  // .hero-sd-*), or not at all where the browser can't
  const [touch] = useState(touchScreen);
  const sd = touch && cssScrollTimeline() ? ' hero-sd' : '';

  // Scroll choreography — as the hero scrolls away:
  //  • the starry sky stays almost pinned, so the About sheet (rounded top, sits
  //    above) slides up OVER it like a card laid on top, dimming the sky as it goes;
  //  • everything else — moon, title, subtitle, CTA — rises up and fades out, each
  //    piece a touch faster than the one below it so they lift off in a gentle cascade.
  // Transform/opacity only, so it stays on the compositor.
  useEffect(() => {
    const stage = skyRef.current;
    const el = contentRef.current;
    if (!stage || !el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || touch) return;
    let raf = 0;
    const lift = (node: HTMLElement | null, y: number, speed: number, fadeBy: number) => {
      if (!node) return;
      node.style.transform = `translate3d(0, ${(-y * speed).toFixed(1)}px, 0)`;
      node.style.opacity = Math.max(0, 1 - y / fadeBy).toFixed(3);
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const h = window.innerHeight || 1;
        const y = window.scrollY;
        if (y > h * 1.3) return; // hero is long gone — nothing to update
        const p = Math.min(Math.max(y / h, 0), 1);
        const e = p * p * (3 - 2 * p); // smoothstep

        // the sky stays (nearly) put while the page slides over it
        stage.style.transform = `translate3d(0, ${(y * 0.92).toFixed(1)}px, 0)`;
        if (dimRef.current) dimRef.current.style.opacity = (e * 0.6).toFixed(3);

        // the masthead scrolls with the page and lifts a little extra, fading out
        lift(moonRef.current, y, 0.45, h * 0.35);
        lift(titleRef.current, y, 0.3, h * 0.5);
        lift(subRef.current, y, 0.22, h * 0.42);
        lift(ctaRef.current, y, 0.15, h * 0.38);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  // Hold the entrance until the loader's aperture opens, so the hero animates
  // INTO the reveal instead of being already static behind it. Falls back to a
  // timer in case the reveal event is missed (e.g. no loader / hot reload).
  useEffect(() => {
    let done = false;
    const play = () => { if (!done) { done = true; setShown(true); } };
    window.addEventListener('mt:reveal', play, { once: true });
    const t = window.setTimeout(play, 5000);
    return () => { window.removeEventListener('mt:reveal', play); clearTimeout(t); };
  }, []);


  return (
    <section
      ref={heroRef}
      id="hero"
      className="relative min-h-screen flex flex-col items-center justify-center text-center overflow-hidden isolate text-cream pt-28 md:pt-32 pb-16 md:pb-20"
    >
      {/* the night-sky backdrop, scoped to the hero (so a pinned footer behind the
          page can't show through a transparent hero) */}
      <div ref={skyRef} className={`absolute inset-0 -z-10 will-change-transform${sd && ' hero-sd-stage'}`}>
        <Background />
      </div>

      {/* MASTHEAD — a calm, centered stack under a quiet crescent moon. */}
      <div ref={contentRef} className="relative z-10 w-full mx-auto px-8 flex flex-col items-center">
        {/* the crescent takes over from the loader's moon as it lands here */}
        <div style={{ opacity: shown ? 1 : 0, transition: `opacity 700ms ease ${REVEAL_FLIGHT_MS - 300}ms` }}>
          <div ref={moonRef} data-hero-moon className={`will-change-transform${sd && ' hero-sd-lift'}`} style={{ ['--fade' as string]: '35vh', ['--speed' as string]: 0.45 }}>
          {/* its sparkle is pencilled on once the loader's moon has waned into it */}
          <CelestialMark name="crescent" sparkleIn={shown ? REVEAL_FLIGHT_MS - 100 : false} className="w-11 md:w-[3.4rem] text-cream/85 mb-7 md:mb-9 [filter:drop-shadow(0_6px_34px_rgba(6,4,14,0.55))]" />
          </div>
        </div>

        <div ref={titleRef} className={`will-change-transform${sd && ' hero-sd-lift'}`} style={{ ['--fade' as string]: '50vh', ['--speed' as string]: 0.3 }}>

          <h1
            data-hero-title
            className="letterpress-lg pb-[0.14em] -mb-[0.14em] font-serif font-medium uppercase whitespace-nowrap leading-[0.95] tracking-[-0.01em] text-[clamp(1.7rem,8.6vw,7.6rem)] text-cream"
            // shown at once when the loader hands over: its name is drawn right here,
            // in the same type, so the title is already in place
            style={{ opacity: shown ? 1 : 0 }}
          >
            Mayanov Tarot
          </h1>
        </div>

        <Rise shown={shown} delay={Math.max(0, REVEAL_FLIGHT_MS - 550)}>
          <div ref={subRef} className={`will-change-transform${sd && ' hero-sd-lift'}`} style={{ ['--fade' as string]: '42vh', ['--speed' as string]: 0.22 }}>
          <p className="letterpress-lg mt-7 md:mt-9 font-elegant font-medium leading-[1.2] md:leading-[1.14] tracking-[-0.01em] text-[1.15rem] sm:text-[1.6rem] md:text-[1.95rem] lg:text-[2.2rem] xl:text-[2.45rem] text-cream max-w-[20ch] md:max-w-none md:whitespace-nowrap">
            {isIndonesian ? (
              <>Pandangan <span className="italic">jernih</span> untuk langkah berikutnya.</>
            ) : (
              <>A <span className="italic">clearer</span> view of what comes next.</>
            )}
          </p>
          </div>
        </Rise>

        <Rise shown={shown} delay={REVEAL_FLIGHT_MS - 300}>
          <div ref={ctaRef} className={`mt-8 md:mt-9 will-change-transform${sd && ' hero-sd-lift'}`} style={{ ['--fade' as string]: '38vh', ['--speed' as string]: 0.15 }}>
            <a
              href="#services"
              onClick={(e) => { e.preventDefault(); trackBookClick('hero', isIndonesian ? 'ID' : 'Global'); smoothScrollToId('services', 80); }}
              className={`${btnPrimaryDark} inline-flex group gap-3 px-8 py-3 md:py-3.5 text-[0.95rem] md:text-[1.05rem]`}
            >
              <ButtonInk kind="primary" tone="dark">
                {isIndonesian ? 'Pesan Sesi' : 'Book a Reading'}
              </ButtonInk>
            </a>
          </div>
        </Rise>
      </div>

      {/* dims the hero as the next section slides over it, so the overlap reads as depth */}
      <div ref={dimRef} aria-hidden className={`pointer-events-none absolute inset-0 z-20 bg-[#07061a] opacity-0${sd && ' hero-sd-dim'}`} />
    </section>
  );
};

export default Hero;
