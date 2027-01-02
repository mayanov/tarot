import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Instagram } from 'lucide-react';
import { FaWhatsapp, FaTiktok } from 'react-icons/fa';
import { trackEvent, trackWhatsApp, trackBookClick } from '../../services/analytics';
import { usePrices, fromText } from '../../services/prices';
import { SERVICE_NAMES } from '../../shared/prices.js';
import { smoothScrollTo, smoothScrollToId, lockPage, unlockPage } from '../UI/scroll';
import { btnPrimaryDark, btnPrimaryLight } from '../UI/buttons';
import ButtonInk, { MarkerFrame } from '../UI/ButtonInk';
import PencilRule from '../UI/PencilRule';
import CelestialMark from '../UI/CelestialMark';
import LogoMark from '../UI/LogoMark';
import { MoonWatermark, moonNow } from './MenuMoon';

interface HeaderProps {
  isIndonesian?: boolean;
  /** a page with no sky under the bar (e.g. the 404): the bar sits on its paper from the start */
  paper?: boolean;
  /** a page without the booking form (e.g. the 404): no Pesan buttons or service rows */
  noBooking?: boolean;
}

interface NavItem {
  name: string;
  id: string;
  children?: { name: string; id: string }[];
}

// Menu motion: opening, the paper wipes down over the site (WIPE_MS) and the links rise
// in one by one as it settles; closing, the paper lifts at once, its edge sweeping up
// from the bottom, and everything on it rises away with it, bottom first (the last
// link before the first, the top row last), each just ahead of the edge.
const WIPE_MS = 700;
const WIPE_EASE = 'cubic-bezier(0.76,0,0.24,1)';
const OUT_LINK_AT = 60;  // the last link leaves this long after the bottom row
const OUT_LINK_STEP = 25;
const OUT_TOP_AT = 260;  // the top row (brand + close), last
// the links: each line slides up into place from behind its own baseline (a mask),
// one after another, starting while the paper is still coming down
const LINE_IN_AT = 260;
const LINE_STEP = 60;

// The services in the menu — the same mark and starting price as their pricelist
// card, for a reading in English and in Indonesian (a short name for the phone chips);
// picking one opens its card. One without any price isn't sold, so it isn't listed.
type MenuService = { id: string; short: { idr: string; usd: string }; mark: 'constellation' | 'star' | 'sparkle' | 'crescent' };
const MENU_SERVICES: MenuService[] = [
  { id: 'newyear', short: { idr: 'New Year Reading', usd: 'New Year Reading' }, mark: 'constellation' },
  { id: 'chat', short: { idr: 'Chat', usd: 'Chat' }, mark: 'star' },
  { id: 'call', short: { idr: 'Call / Video', usd: 'Call / Video' }, mark: 'sparkle' },
  { id: 'meetup', short: { idr: 'Tatap Muka', usd: 'In Person' }, mark: 'crescent' },
];

const Header: React.FC<HeaderProps> = ({ isIndonesian = false, paper = false, noBooking = false }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const onPaper = (isScrolled || paper) && !menuOpen; // the bar is on its paper strip
  const [closing, setClosing] = useState(false); // the paper lifting, its links rising away with it
  const [openCount, setOpenCount] = useState(0); // (each opening plays the links in afresh)
  const closingRef = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const closeMenu = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    setMenuOpen(false); // the paper starts lifting now
    closeTimer.current = window.setTimeout(() => { setClosing(false); closingRef.current = false; }, WIPE_MS);
  };
  // opening again mid-close cancels the close (the links come straight back)
  // the section on screen when the menu opens (marked in the index)
  const [activeId, setActiveId] = useState<string | null>(null);
  const openMenu = () => {
    const mid = window.innerHeight * 0.4;
    setActiveId(navLinks.map((l) => l.id).filter((id) => {
      const el = document.getElementById(id);
      return el && el.getBoundingClientRect().top <= mid;
    }).pop() ?? null);
    window.clearTimeout(closeTimer.current);
    closingRef.current = false;
    setClosing(false);
    setMenuOpen(true);
    setOpenCount((n) => n + 1);
  };

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 50);
    handleScroll();
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Lock scroll while the menu overlay is open (released as soon as it starts closing,
  // so a picked section can scroll into place under the lifting paper); close on Escape.
  // (the shared, counted lock, so booking a service from the menu — the form locks the
  // page as the menu closes — doesn't get unlocked by the menu)
  useEffect(() => {
    if (!menuOpen || closing) return;
    lockPage();
    return unlockPage;
  }, [menuOpen, closing]);
  // a section picked in the menu scrolls only once the lock above has been released:
  // releasing restarts Lenis, which would cancel a scroll already under way
  const pendingScroll = useRef<(() => void) | null>(null);
  const afterUnlock = (scroll: () => void) => {
    if (!menuOpen) { scroll(); return; }
    pendingScroll.current = scroll;
    closeMenu();
  };
  useEffect(() => {
    if (!closing || !pendingScroll.current) return;
    const scroll = pendingScroll.current;
    pendingScroll.current = null;
    scroll();
  }, [closing]);
  // keyboard: focus moves into the menu as it opens (onto the panel itself, so no ring
  // shows on a close button nobody pressed), Tab stays
  // inside it while open, and focus goes back to the menu button once it has closed
  const overlayRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const t = window.setTimeout(() => overlayRef.current?.focus({ preventScroll: true }), LINE_IN_AT);
    return () => {
      window.clearTimeout(t);
      if (overlayRef.current?.contains(document.activeElement)) menuBtnRef.current?.focus({ preventScroll: true });
    };
  }, [menuOpen]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!menuOpen) return;
      if (e.key === 'Escape') { closeMenu(); return; }
      if (e.key !== 'Tab' || !overlayRef.current) return;
      const items = [...overlayRef.current.querySelectorAll<HTMLElement>('button, a[href]')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === overlayRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollToSection = (id: string) => afterUnlock(() => {
    const found = smoothScrollToId(id, 80);
    if (!found) window.location.href = `/#${id}`;
  });

  // "Pesan": take visitors to the service cards. On wider screens frame the
  // "Pilih layanan tarotmu" heading together with the whole card spread (centred when
  // there's room), instead of stopping at the section's top padding.
  const goToServices = () => {
    const title = document.querySelector<HTMLElement>('#services h2');
    const cards = document.getElementById('pricelist');
    if (window.matchMedia('(min-width: 768px)').matches && title && cards) {
      afterUnlock(() => {
        const top = title.getBoundingClientRect().top + window.scrollY;
        const bottom = cards.getBoundingClientRect().bottom + window.scrollY;
        const gap = Math.max(96, (window.innerHeight - (bottom - top)) / 2);
        smoothScrollTo(Math.max(0, top - gap));
      });
      return;
    }
    scrollToSection('services');
  };

  // a service from the menu: its pricelist card is drawn over the menu as it closes,
  // turning to its details (booking is one step further, from the card)
  const showService = (id: string) => {
    trackBookClick('menu_reading', isIndonesian ? 'ID' : 'Global');
    closeMenu();
    window.dispatchEvent(new CustomEvent('open-pricelist-card', { detail: { serviceId: id } }));
  };
  const prices = usePrices();
  const cur = isIndonesian ? 'idr' as const : 'usd' as const;
  const menuServices = MENU_SERVICES
    .map((sv) => ({ ...sv, name: SERVICE_NAMES[sv.id][cur], short: sv.short[cur], price: [fromText(prices, sv.id, 'usd'), fromText(prices, sv.id, 'idr')].filter(Boolean).join(' · ') }))
    .filter((sv) => sv.price);
  // tonight's moon, worked out again each time the menu opens
  const moon = useMemo(() => moonNow(), [menuOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // the rows that fade/rise in (and out) with the links
  const rowAnim = (inAt: number, outAt = 0) => ({
    className: closing ? 'animate-[navOut_0.25s_cubic-bezier(0.5,0,0.75,0)_both]' : menuOpen ? 'animate-[navSlide_0.6s_cubic-bezier(0.22,1,0.36,1)_both]' : 'opacity-0',
    style: { animationDelay: `${closing ? outAt : inAt}ms` },
  });

  const handleLogoClick = () => {
    if (window.location.pathname === '/' || window.location.pathname === '/index.html') {
      smoothScrollTo(0);
    } else {
      window.location.href = '/';
    }
  };

  const navLinks: NavItem[] = [
    { name: isIndonesian ? 'Tentang' : 'About', id: 'about' },
    {
      name: isIndonesian ? 'Layanan' : 'Services',
      id: 'services',
      children: isIndonesian ? [
        { name: 'New Year Reading', id: 'service-newyear' },
        { name: 'Chat', id: 'service-chat' },
        { name: 'Call/Video Call', id: 'service-call' },
        { name: 'Meetup', id: 'service-meetup' }
      ] : undefined
    },
    { name: isIndonesian ? 'Kenapa Mayanov?' : 'Values', id: 'why-choose' },
    { name: isIndonesian ? 'Testimony' : 'Reviews', id: 'testimonials' },
    { name: isIndonesian ? 'Events & Collaborations' : 'Track Record', id: 'events' },
    { name: isIndonesian ? 'FAQ' : 'FAQ', id: 'faq' },
  ];

  // The floating bar's marks stay cream throughout; on scroll an indigo watercolour
  // band fades in behind them (readable over both the light and dark sections).

  // Brand mark — badge always; full wordmark eases in once scrolled.
  const Wordmark: React.FC<{ onDark?: boolean }> = ({ onDark = true }) => (
    <div className="flex items-center gap-2 cursor-pointer group whitespace-nowrap" onClick={handleLogoClick}>
      {/* the logo mark (handwritten M on a watercolour moon); it tilts a little on hover */}
      <LogoMark onDark={onDark} className={`w-9 h-9 shrink-0 transition-transform duration-500 group-hover:-rotate-6 ${onDark ? '[filter:drop-shadow(0_1px_6px_rgba(0,0,0,0.35))]' : ''}`} />
      <span className={`overflow-hidden whitespace-nowrap transition-[max-width] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isScrolled || menuOpen ? 'max-w-[220px]' : 'max-w-0'}`}>
        <span className={`letterpress pl-0.5 text-lg font-serif font-medium ${onDark ? 'on-dark text-cream' : 'text-ink'}`}>
          Mayanov <span className={onDark ? 'text-cream/60' : 'text-ink/50'}>Tarot</span>
        </span>
      </span>
    </div>
  );

  return (
    <>
      <header className="boot-hide fixed inset-x-0 top-0 z-50">
        {/* once scrolled, a strip of the site's paper with a pencil line drawn under it
            (fades in); the bar's text turns to ink to sit on it */}
        <div aria-hidden className={`bg-paper pointer-events-none absolute inset-0 transition-opacity duration-500 ${onPaper ? 'opacity-100' : 'opacity-0'}`}>
          <PencilRule className="absolute inset-x-0 bottom-0 text-ink/35" />
        </div>

        <div className="relative mx-auto px-8 flex justify-between items-center py-2.5 md:py-3">
          {/* LEFT — brand (hidden while the overlay owns the top row) */}
          <div className={`transition-opacity duration-300 ${menuOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
            <Wordmark onDark={!onPaper} />
          </div>

          {/* RIGHT — the Pesan/Menu pair (joined) */}
          <div className={`flex items-stretch gap-2.5 transition-opacity duration-300 ${menuOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
            {/* one 'Pesan' pill + a bare menu icon (no second pill) */}
            <div className="flex items-center gap-4">
              {!noBooking && <button
                onClick={() => { trackBookClick('nav', isIndonesian ? 'ID' : 'Global'); goToServices(); }}
                className={`${onPaper ? btnPrimaryLight : `${btnPrimaryDark} drop-shadow-[0_5px_12px_rgba(0,0,0,0.28)]`} hidden sm:inline-flex px-6 py-2.5 text-[15px] whitespace-nowrap`}
              >
                <ButtonInk kind="primary" tone={onPaper ? 'light' : 'dark'}>
                  {isIndonesian ? 'Pesan' : 'Book'}
                </ButtonInk>
              </button>}

              <button
                ref={menuBtnRef}
                onClick={openMenu}
                aria-label={isIndonesian ? 'Buka menu' : 'Open menu'}
                aria-expanded={menuOpen}
                className={`group inline-flex items-center justify-center p-1.5 transition-colors duration-500 ${onPaper ? 'text-ink' : 'text-cream [filter:drop-shadow(0_1px_8px_rgba(0,0,0,0.55))]'}`}
              >
                {/* two pencil strokes, a little uneven, the shorter one drawn out to full
                    length on hover (#pencil-icon, index.html) */}
                <svg aria-hidden viewBox="0 0 24 12" className="block w-6 h-3 overflow-visible [filter:url(#pencil-icon)]" fill="none" stroke="currentColor" strokeLinecap="round">
                  <line x1="0.6" y1="2.3" x2="23.4" y2="1.6" strokeWidth="1.7" />
                  <line x1="0.6" y1="9.6" x2="23.2" y2="10.1" strokeWidth="1.6" className="origin-right [transform-box:fill-box] scale-x-[0.65] group-hover:scale-x-100 transition-transform duration-500" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Full-screen editorial menu overlay — on the site's paper texture */}
      <div
        className={`bg-paper fixed inset-0 z-[110] overflow-hidden outline-none ${menuOpen && !closing ? '' : 'pointer-events-none'}`}
        style={{
          // a wipe from the top edge: the paper is drawn down over the site and lifted
          // back up; hidden (visibility) only once it has lifted
          clipPath: menuOpen ? 'inset(0 0 0 0)' : 'inset(0 0 100% 0)',
          visibility: menuOpen ? 'visible' : 'hidden',
          transition: `clip-path ${WIPE_MS}ms ${WIPE_EASE}, visibility 0s linear ${menuOpen ? 0 : WIPE_MS}ms`,
        }}
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        aria-hidden={!menuOpen}
        inert={!menuOpen}
        tabIndex={-1}
      >
        {/* tonight's moon, printed faintly into the paper — behind the services on wide
            screens, low in the corner on phones; it rises and turns into place as the
            paper comes down */}
        <div aria-hidden className="pointer-events-none absolute aspect-square w-[92vw] -right-[34vw] bottom-[12dvh] sm:w-[62vw] sm:-right-[14vw] lg:w-[min(38rem,76vh)] lg:right-[calc(14rem-min(38rem,76vh)/2)] lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2">
          <div
            className={`w-full h-full ${closing ? 'animate-[moonOut_0.35s_ease-in_both]' : menuOpen ? 'animate-[moonRise_1.8s_cubic-bezier(0.22,1,0.36,1)_both]' : 'opacity-0'}`}
            style={{ animationDelay: closing ? '0ms' : '220ms' }}
          >
            <MoonWatermark moon={moon} className="w-full h-full text-ink" />
          </div>
        </div>

        <div className="relative h-full mx-auto px-8 flex flex-col">
          {/* Top row — brand + close (in with the paper's leading edge, out with the links) */}
          <div
            className={`flex items-center justify-between py-4 md:py-5 shrink-0 ${closing ? 'animate-[navOut_0.25s_cubic-bezier(0.5,0,0.75,0)_both]' : menuOpen ? 'animate-[navSlide_0.6s_cubic-bezier(0.22,1,0.36,1)_both]' : 'opacity-0'}`}
            style={{ animationDelay: closing ? `${OUT_TOP_AT}ms` : '160ms' }}
          >
            <Wordmark onDark={false} />
            <button
              onClick={closeMenu}
              aria-label={isIndonesian ? 'Tutup menu' : 'Close menu'}
              className="group inline-flex items-center justify-center -mr-2 p-2 text-ink"
            >
              {/* a pencilled cross, turning a quarter on hover */}
              <svg aria-hidden viewBox="0 0 20 20" className="block w-5 h-5 overflow-visible [filter:url(#pencil-icon)] transition-transform duration-500 group-hover:rotate-90" fill="none" stroke="currentColor" strokeLinecap="round">
                <line x1="1.2" y1="1.6" x2="18.8" y2="18.3" strokeWidth="1.5" />
                <line x1="18.6" y1="1.2" x2="1.5" y2="18.7" strokeWidth="1.4" />
              </svg>
            </button>
          </div>

          {/* Main — the section index (left) and, on wide screens, the services (right) */}
          <div key={openCount} className="flex-1 min-h-0 overflow-y-auto lg:grid lg:grid-cols-[1fr_minmax(20rem,24rem)] lg:gap-16 xl:gap-24 lg:items-center pt-[2.5dvh] pb-[2dvh] sm:py-8">
          <nav className="flex flex-col justify-start lg:justify-center">
            <ul className="group/nav">
              {navLinks.map((link, i) => {
                const active = link.id === activeId;
                return (
                <li
                  key={link.name}
                  className="transition-opacity duration-500 lg:group-hover/nav:opacity-35 lg:hover:!opacity-100"
                >
                  <button
                    onClick={() => scrollToSection(link.id)}
                    aria-current={active ? 'true' : undefined}
                    className="group/link w-full flex items-center py-[1.1dvh] sm:py-2.5 text-left"
                  >
                    {/* the mask (with room below for descenders, and to the right for the name's
                        hover step and italic overhang) and the line sliding in it */}
                    <span className="block overflow-hidden pb-[0.14em] -mb-[0.14em] lg:pr-8 lg:-mr-8">
                      <span
                        className={`flex items-baseline gap-3 sm:gap-5 transition-colors duration-500 group-hover/link:text-moon ${active ? 'text-moon' : 'text-ink'} ${closing ? 'animate-[lineOut_0.26s_cubic-bezier(0.5,0,0.75,0)_both]' : menuOpen ? 'animate-[lineIn_0.85s_cubic-bezier(0.22,1,0.36,1)_both]' : 'translate-y-[115%]'}`}
                        style={{ animationDelay: `${closing ? OUT_LINK_AT + (navLinks.length - 1 - i) * OUT_LINK_STEP : LINE_IN_AT + i * LINE_STEP}ms` }}
                      >
                        {/* index number, like the FAQ list — on hover (desktop) it lifts away
                            and a small star takes its place, while the name steps forward */}
                        <span className={`letterpress relative w-6 sm:w-8 shrink-0 font-elegant italic text-[0.8rem] sm:text-sm tabular-nums ${active ? 'text-moon' : 'text-ink/35'}`}>
                          <span className="inline-block transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] lg:group-hover/link:-translate-y-2 lg:group-hover/link:opacity-0">{String(i + 1).padStart(2, '0')}</span>
                          <CelestialMark name="sparkle" className="print-ink absolute left-0 top-1/2 w-3.5 text-moon opacity-0 translate-y-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] lg:group-hover/link:opacity-100 lg:group-hover/link:-translate-y-1/2" />
                        </span>
                        <span className={`letterpress-lg pb-[0.14em] -mb-[0.14em] pr-[0.12em] -mr-[0.12em] font-elegant font-medium text-[clamp(1.2rem,3.4dvh,1.625rem)] sm:text-[3rem] md:text-[3.8rem] lg:text-[clamp(2.4rem,4.2vw,3.8rem)] leading-[1.1] tracking-[-0.025em] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] lg:group-hover/link:translate-x-3 ${active ? 'italic' : ''}`}>{link.name}</span>
                      </span>
                    </span>
                  </button>
                </li>
                );
              })}
            </ul>

            {/* phones / tablets: the services as a row of chips under the index */}
            {!noBooking && <div className={`lg:hidden mt-[2.5dvh] sm:mt-7 ${rowAnim(LINE_IN_AT + navLinks.length * LINE_STEP).className}`} style={rowAnim(LINE_IN_AT + navLinks.length * LINE_STEP).style}>
              <p className="letterpress font-elegant italic text-sm text-ink/45 mb-2">{isIndonesian ? 'Langsung pesan' : 'Book directly'}</p>
              <div className="flex flex-wrap gap-2">
                {menuServices.map((sv) => (
                  <button key={sv.id} type="button" onClick={() => showService(sv.id)} className="group/chip relative isolate inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] text-ink hover:text-moon transition-colors">
                    <MarkerFrame className="text-ink/40 transition-colors group-hover/chip:text-moon/80" />
                    <CelestialMark name={sv.mark} className="print-ink w-3 text-moon" />
                    {sv.short}
                  </button>
                ))}
              </div>
            </div>}
          </nav>

          {/* wide screens: book a service directly, plus the practical bits — set in the
              index's own type (serif names, italic small print, hairlines), no badges */}
          {/* (its rows come in one after another, like the index; the hover dimming sits on
              the buttons, since the rows' entrance animation holds their opacity) */}
          {!noBooking && <aside className="hidden lg:block">
            <p className={`letterpress font-elegant italic text-sm text-ink/45 ${rowAnim(LINE_IN_AT + 180, 160).className}`} style={rowAnim(LINE_IN_AT + 180, 160).style}>{isIndonesian ? 'Langsung pesan sesi' : 'Book a reading'}</p>
            <ul className="mt-3 group/svs">
              {menuServices.map((sv, j) => (
                <li key={sv.id} className={`${rowAnim(LINE_IN_AT + 240 + j * LINE_STEP, 140 - j * 20).className}`} style={rowAnim(LINE_IN_AT + 240 + j * LINE_STEP, 140 - j * 20).style}>
                  <PencilRule weight="fine" className="text-ink/30" />
                  <button type="button" onClick={() => showService(sv.id)} className="group/sv w-full flex items-baseline gap-3 py-3.5 text-left transition-[opacity,padding] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/svs:opacity-40 hover:!opacity-100 hover:pl-2">
                    <CelestialMark name={sv.mark} className="print-ink w-3.5 shrink-0 self-center text-ink/35 transition-colors duration-300 group-hover/sv:text-moon" />
                    <span className="letterpress flex-1 min-w-0 font-elegant font-medium text-ink text-[1.45rem] leading-tight tracking-[-0.01em] transition-colors duration-300 group-hover/sv:text-moon">{sv.name}</span>
                    <span className="letterpress shrink-0 font-elegant italic text-ink/50 text-[0.95rem] whitespace-nowrap">{isIndonesian ? 'mulai' : 'from'} {sv.price}</span>
                  </button>
                  {j === menuServices.length - 1 && <PencilRule weight="fine" className="text-ink/30" />}
                </li>
              ))}
            </ul>
          </aside>}
          </div>

          {/* Bottom — socials + book */}
          <div className={`relative shrink-0 pt-4 pb-5 md:py-6 flex flex-row items-center justify-between gap-5 ${closing ? 'animate-[navOut_0.25s_cubic-bezier(0.5,0,0.75,0)_both]' : menuOpen ? 'animate-[navSlide_0.6s_cubic-bezier(0.22,1,0.36,1)_both]' : 'opacity-0'}`} style={{ animationDelay: closing ? '0ms' : `${LINE_IN_AT + navLinks.length * LINE_STEP + 80}ms` }}>
            <PencilRule className="absolute inset-x-0 top-0 text-ink/30" />
            <span className="hidden sm:block" />

            <div className="flex flex-1 sm:flex-none items-center justify-between sm:justify-end gap-6 sm:gap-7">
              {/* socials — plain ink icons, no containers */}
              <nav className="flex items-center gap-6" aria-label="Social">
                <a
                  href="https://www.instagram.com/mayanov_/" target="_blank" rel="noopener noreferrer"
                  onClick={() => trackEvent('social_click', { platform: 'Instagram', market: isIndonesian ? 'ID' : 'Global' }, 'ViewContent', { content_name: 'Instagram', content_category: isIndonesian ? 'ID' : 'Global' })}
                  aria-label="Instagram" className="text-ink/60 hover:text-moon transition-all duration-500 hover:-translate-y-0.5">
                  <Instagram className="print-ink w-5 h-5" strokeWidth={1.7} />
                </a>
                <a
                  href="https://www.tiktok.com/@mayanov_" target="_blank" rel="noopener noreferrer"
                  onClick={() => trackEvent('social_click', { platform: 'TikTok', market: isIndonesian ? 'ID' : 'Global' }, 'ViewContent', { content_name: 'TikTok', content_category: isIndonesian ? 'ID' : 'Global' })}
                  aria-label="TikTok" className="text-ink/60 hover:text-moon transition-all duration-500 hover:-translate-y-0.5">
                  <span className="print-ink inline-flex"><FaTiktok size={18} /></span>
                </a>
                <a
                  href="https://wa.me/6287786280310?text=Halo%20Mayanov%2C%20saya%20ingin%20bertanya%20mengenai%20tarot%20reading" target="_blank" rel="noopener noreferrer"
                  onClick={() => trackWhatsApp('menu', isIndonesian ? 'ID' : 'Global')}
                  aria-label="WhatsApp" className="text-ink/60 hover:text-moon transition-all duration-500 hover:-translate-y-0.5">
                  <span className="print-ink inline-flex"><FaWhatsapp size={20} /></span>
                </a>
              </nav>

              {!noBooking && <button
                onClick={() => { trackBookClick('menu', isIndonesian ? 'ID' : 'Global'); goToServices(); }}
                className={`${btnPrimaryLight} inline-flex group gap-3 px-6 sm:px-8 py-2.5 sm:py-3.5 text-[0.95rem] sm:text-[1.05rem]`}
              >
                <ButtonInk kind="primary" tone="light">
                  {isIndonesian ? 'Pesan Sesi' : 'Book a Reading'}
                </ButtonInk>
              </button>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default Header;
