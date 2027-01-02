import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Layout/Header';
import Hero from './components/Sections/Hero';
import About from './components/Sections/About';
import WhyChoose from './components/Sections/WhyChoose';
import TarotIntro from './components/Sections/TarotIntro';
import Footer from './components/Layout/Footer';
import WatercolorSky from './components/Layout/WatercolorSky';
import Loader from './components/Layout/Loader';
import { paintsMayStart } from './components/UI/introGate';
import SectionTracker from './components/UI/SectionTracker';
import { trackEvent, setUserProperties, trackPageView, trackWhatsApp } from './services/analytics';
import { clearBookingsCopy, BOOKINGS_CHANGED } from './services/booking';
import { installSessionGuard, sessionResumed, endedEmail, SESSION_ENDED } from './services/adminSession';
import { initLenis, destroyLenis, initParallax, destroyParallax, smoothScrollTo, smoothScrollToId, touchScreen, cssScrollTimeline } from './components/UI/scroll';
import MoonPhaseDivider from './components/UI/MoonPhaseDivider';
import { tornBottom, paperCut, TornPaper } from './components/UI/PaperEdge';
import ButtonInk, { PaintSwatch } from './components/UI/ButtonInk';
import CelestialMark from './components/UI/CelestialMark';
import PencilRule from './components/UI/PencilRule';
import { btnPrimaryLight } from './components/UI/buttons';
import { RefreshCw } from 'lucide-react';
import PencilArrow from './components/UI/PencilArrow';
import { FaWhatsapp } from 'react-icons/fa';

// The sections further down arrive as their own code. They're mounted with an ordinary
// update once all four are in, not through Suspense: React draws a Suspense boundary's
// content as a low-priority job it starts over whenever anything else updates, and
// behind the loader something updates every frame (its drawing), so they could sit
// unmounted until the loader had finished, their washes and photos still to come.
type Lower = {
  Services: typeof import('./components/Sections/Services').default;
  Interlude: typeof import('./components/Sections/Interlude').default;
  Events: typeof import('./components/Sections/Events').default;
  FAQ: typeof import('./components/Sections/FAQ').default;
};
let lowerLoad: Promise<Lower> | null = null;
const loadLower = () => (lowerLoad ??= Promise.all([
  import('./components/Sections/Services'),
  import('./components/Sections/Interlude'),
  import('./components/Sections/Events'),
  import('./components/Sections/FAQ'),
]).then(([s, i, e, f]) => ({ Services: s.default, Interlude: i.default, Events: e.default, FAQ: f.default })));
const useLower = () => {
  const [lower, setLower] = useState<Lower | null>(null);
  useEffect(() => {
    let live = true;
    const tryLoad = (): void => { loadLower().then((m) => { if (live) setLower(m); }, () => { lowerLoad = null; if (live) window.setTimeout(tryLoad, 2000); }); };
    tryLoad();
    return () => { live = false; };
  }, []);
  return lower;
};
const AnalyticsDashboard = React.lazy(() => import('./components/Dashboard/AnalyticsDashboard'));
const AdminLogin = React.lazy(() => import('./components/Admin/AdminLogin'));
const NotFound = React.lazy(() => import('./components/Layout/NotFound'));
const ThankYou = React.lazy(() => import('./components/Layout/ThankYou'));
// the booking form (with its date picker and date libraries) is the heaviest thing on the
// page and nobody needs it until they press a button, so it's fetched once the intro is
// over (BookingGate) rather than with the first script
const BookingModal = React.lazy(() => import('./components/Booking/BookingModal'));

/**
 * Mounts the booking form once its code is wanted: quietly in the background after the
 * intro, or at once if someone asks for it first. The form listens for 'open-booking'
 * itself, so a request that came in before it existed is held and sent again once it's
 * mounted (Resend runs after the form's own effects, as its later sibling).
 */
const BookingGate: React.FC<{ isIndonesian: boolean }> = ({ isIndonesian }) => {
  const [wanted, setWanted] = useState(false);
  const pending = useRef<CustomEvent | null>(null);
  useEffect(() => {
    if (wanted) return;
    const onOpen = (e: Event) => { pending.current = e as CustomEvent; setWanted(true); };
    window.addEventListener('open-booking', onOpen);
    // (a late call after it's already wanted just sets the same state again)
    // the form's code is fetched behind the loader, so it opens at once
    paintsMayStart().then(() => {
      const ric = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
      if (ric) ric(() => setWanted(true)); else window.setTimeout(() => setWanted(true), 1500);
    });
    return () => window.removeEventListener('open-booking', onOpen);
  }, [wanted]);
  if (!wanted) return null;
  return (
    <React.Suspense fallback={null}>
      <BookingModal isIndonesian={isIndonesian} />
      <Resend pending={pending} />
    </React.Suspense>
  );
};
const Resend: React.FC<{ pending: React.MutableRefObject<CustomEvent | null> }> = ({ pending }) => {
  useEffect(() => {
    const e = pending.current;
    pending.current = null;
    if (e) window.dispatchEvent(new CustomEvent('open-booking', { detail: e.detail }));
  }, [pending]);
  return null;
};


// Helper to fetch with timeout
const fetchWithTimeout = async (url: string, timeout = 2500) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(id);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
};

function App() {
  const [isIndonesian, setIsIndonesian] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isGeoError, setIsGeoError] = useState<boolean>(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [isDevOverride, setIsDevOverride] = useState<boolean>(false);
  const lower = useLower();

  // Footer "scroll-reveal": the footer is pinned behind the page; the content gets a
  // bottom margin equal to the footer's height, so scrolling to the end slides the
  // content up and uncovers the footer.
  const footerRef = useRef<HTMLDivElement>(null);
  const footerInnerRef = useRef<HTMLDivElement>(null);
  const footerSkyRef = useRef<HTMLDivElement>(null);
  const [footerH, setFooterH] = useState(0);
  const [reduceMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  // on a phone the reveal runs as a CSS scroll-driven animation over the last
  // footer-height of the scroll (index.css, .footer-sd-*), or not at all
  const [footerMotion] = useState<'js' | 'css' | 'none'>(() =>
    reduceMotion ? 'none' : !touchScreen() ? 'js' : cssScrollTimeline() ? 'css' : 'none');
  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const measure = () => setFooterH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [isIndonesian, isLoading]);

  // Animate the footer as it's uncovered: its content rises + fades into place and
  // the sky behind it parallaxes a touch — so the reveal doesn't feel plain.
  useEffect(() => {
    if (footerMotion !== 'js' || footerH <= 0) return;
    let raf = 0;
    const update = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const rp = Math.min(Math.max((window.scrollY - (maxScroll - footerH)) / footerH, 0), 1);
      const e = rp * rp * (3 - 2 * rp); // smoothstep
      if (footerInnerRef.current) {
        footerInnerRef.current.style.transform = `translateY(${((1 - e) * 64).toFixed(1)}px)`;
        footerInnerRef.current.style.opacity = (0.12 + e * 0.88).toFixed(3);
      }
      if (footerSkyRef.current) {
        footerSkyRef.current.style.transform = `scale(1.1) translateY(${((1 - e) * -26).toFixed(1)}px)`;
      }
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(raf); };
  }, [footerMotion, footerH]);

  // Define location check as a reusable function so we can retry from UI
  const performLocationCheck = async () => {
    setIsLoading(true);
    setIsGeoError(false);

    try {
      const params = new URLSearchParams(window.location.search);

      // 0. MANUAL REGION OVERRIDE (user picked a version via the switcher)
      // Highest priority so their choice sticks across reloads, in dev and prod.
      // An explicit ?geo= param still wins for testing.
      const regionOverride = localStorage.getItem('region_override');
      if (regionOverride && !params.has('geo')) {
        const isID = regionOverride === 'id';
        console.log(`[GEO] Using manual region override: ${isID ? 'Indonesia' : 'Global'}`);
        setIsIndonesian(isID);
        setIsLoading(false);
        setUserProperties({
          country: isID ? 'Indonesia (Manual)' : 'Global (Manual)',
          source: 'manual_override'
        });
        trackPageView({
          page_path: isID ? '/id' : '/en',
          page_title: isID ? 'Mayanov Tarot (Indonesia)' : 'Mayanov Tarot (Global)'
        });
        return;
      }

      // 1. CHECK CACHE FIRST
      const cachedCountry = localStorage.getItem('user_country');
      if (cachedCountry && !params.has('geo') && !import.meta.env.DEV) {
        console.log(`[GEO] Using cached location: ${cachedCountry}`);
        const isID = cachedCountry === 'ID';
        setIsIndonesian(isID);
        setIsLoading(false);
        setUserProperties({
          country: isID ? 'Indonesia (Cached)' : (cachedCountry || 'Global (Cached)'),
          source: 'cache'
        });
        trackPageView({
          page_path: isID ? '/id' : '/en',
          page_title: isID ? 'Mayanov Tarot (Indonesia)' : 'Mayanov Tarot (Global)'
        });
        return;
      }

      // 2. SIMULATION MODES
      if (params.get('simulate_geo_error') === 'true') {
        throw new Error("Simulated Geo Error");
      }

      if (import.meta.env.DEV || params.has('geo')) {
        const geoParam = params.get('geo');
        if (geoParam === 'id' || geoParam === 'global') {
          const isID = geoParam === 'id';
          console.log(`[DEV MODE] 🔒 Overriding location to: ${isID ? 'Indonesia' : 'Global'}`);
          setIsIndonesian(isID);
          setIsDevOverride(true);
          setUserProperties({ country: isID ? 'Indonesia (Dev)' : 'Global (Dev)', status: 'DEV_OVERRIDE' });
          trackPageView({
            page_path: isID ? '/id' : '/en',
            page_title: isID ? 'Mayanov Tarot (Indonesia)' : 'Mayanov Tarot (Global)'
          });
          setIsLoading(false);
          return;
        }
      }

      // 3. REAL LOCATION CHECK (Waterfall)
      let countryCode = '';
      let city = '';
      let source = '';

      // Attempt 1: get.geojs.io
      try {
        console.log('Attempting GeoJS...');
        const data = await fetchWithTimeout('https://get.geojs.io/v1/ip/geo.json', 2500);
        countryCode = data.country_code;
        city = data.city;
        source = 'geojs';
      } catch (e) {
        console.warn('GeoJS failed, trying ipapi.co...');
        // Attempt 2: ipapi.co
        try {
          const data = await fetchWithTimeout('https://ipapi.co/json/', 2500);
          countryCode = data.country_code; // ipapi uses country_code
          city = data.city;
          source = 'ipapi';
        } catch (e2) {
          console.warn('ipapi.co failed, trying ip-api.com...');
          // Attempt 3: ipwho.is (Backup 2 - HTTPS enabled)
          try {
            // ipwho.is returns 'country_code'
            const data = await fetchWithTimeout('https://ipwho.is/', 2500);
            if (!data.success) throw new Error("ipwho.is failed");
            countryCode = data.country_code;
            city = data.city;
            source = 'ipwhois';
          } catch (e3) {
            console.error('All Geo providers failed.');
            throw new Error("All Geo Providers Failed");
          }
        }
      }

      // Process Success
      const isID = countryCode === 'ID';
      setIsIndonesian(isID);

      // Cache the result
      localStorage.setItem('user_country', countryCode || 'Global');

      console.log(`[GEO] Detected: ${countryCode} via ${source}`);
      setUserProperties({
        country: isID ? 'Indonesia' : (countryCode || 'Global'),
        city: city || 'Unknown',
        source: source
      });
      // Send Virtual Page View to distinguish traffic in Dashboard
      trackPageView({
        page_path: isID ? '/id' : '/en',
        page_title: isID ? 'Mayanov Tarot (Indonesia)' : 'Mayanov Tarot (Global)'
      });

    } catch (error) {
      console.error("Critical Location Failure:", error);
      setIsGeoError(true);
      trackEvent('error', { type: 'geo_failure' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      const v = window.scrollY > 500;
      setShowBackToTop((prev) => (prev === v ? prev : v));
    };

    performLocationCheck();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Smooth inertia scrolling (Lenis) + global background parallax for the whole page.
  useEffect(() => {
    initLenis();
    initParallax();
    return () => { destroyLenis(); destroyParallax(); };
  }, []);

  // A link to a section (#faq): index.html holds the hash back so the loader can hand
  // off to the hero first; once the hero's entrance is done (the loader unlocks
  // scrolling), glide down to that section.
  useEffect(() => {
    const id = (window as any).__startHash as string | undefined;
    if (!id) return;
    const go = () => {
      (window as any).__startHash = undefined;
      history.replaceState(history.state, '', `${location.pathname}${location.search}#${id}`);
      smoothScrollToId(id, 80);
    };
    window.addEventListener('mt:unlocked', go, { once: true });
    return () => window.removeEventListener('mt:unlocked', go);
  }, []);

  const scrollToTop = () => {
    smoothScrollTo(0);
  };

  // Let the visitor switch between the Global and Indonesian versions.
  // Persists the choice so it sticks on reload; updates live without a full reload.
  const handleSwitchRegion = (toID: boolean) => {
    if (toID === isIndonesian) return;
    try {
      localStorage.setItem('region_override', toID ? 'id' : 'global');
      localStorage.setItem('user_country', toID ? 'ID' : 'Global');
    } catch { /* ignore storage errors */ }
    setIsIndonesian(toID);
    trackEvent(
      'select_content',
      { content_type: 'region_switch', item_id: toID ? 'ID' : 'Global' },
      'ViewContent',
      { content_name: 'Region Switch', content_category: toID ? 'ID' : 'Global' }
    );
    trackPageView({
      page_path: toID ? '/id' : '/en',
      page_title: toID ? 'Mayanov Tarot (Indonesia)' : 'Mayanov Tarot (Global)'
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ------------------------------------------------------------
  // 1. ADMIN / DASHBOARD ROUTING (Bypasses Geo Check)
  // ------------------------------------------------------------
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(() => {
    try {
      if (localStorage.getItem('admin_session') !== 'true') return false;
      // Only stay "logged in" while the JWT is still present and unexpired,
      // otherwise the dashboard shows but every admin API call 401s.
      const tok = localStorage.getItem('authToken');
      if (!tok) return false;
      const payload = JSON.parse(atob(tok.split('.')[1]));
      return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
    } catch {
      return false;
    }
  });
  const path = window.location.pathname;

  // Legacy query param support
  const params = new URLSearchParams(window.location.search);
  const isDashboardMode = params.get('dashboard') === 'true' || path === '/admin';

  // The admin's sign-in ran out (services/adminSession): asked again on top of the page, so
  // what's on it stays as it was. Opened after it ran out: the sign-in says so.
  const [sessionEnded, setSessionEnded] = useState(false);
  const [endedBefore] = useState(() => { try { return localStorage.getItem('admin_session') === 'true' && !isAdminLoggedIn; } catch { return false; } });
  useEffect(() => {
    if (!isDashboardMode) return;
    installSessionGuard();
    const ended = () => setSessionEnded(true);
    window.addEventListener(SESSION_ENDED, ended);
    return () => window.removeEventListener(SESSION_ENDED, ended);
  }, [isDashboardMode]);

  if (isDashboardMode) {
    const handleAdminLogin = () => {
      localStorage.setItem('admin_session', 'true');
      sessionResumed();
      setIsAdminLoggedIn(true);
      if (sessionEnded) {
        setSessionEnded(false);
        // whatever couldn't load while signed out loads now
        window.dispatchEvent(new Event(BOOKINGS_CHANGED));
      }
    };
    const ENDED_NOTE = 'Your session ended. Please log in again.';

    const handleAdminLogout = async () => {
      const base = import.meta.env.DEV ? 'http://localhost:3001' : '';
      try {
        await fetch(`${base}/api/logout`, { method: 'POST', credentials: 'include' });
      } catch (e) {
        console.error("Logout failed", e);
      }
      localStorage.removeItem('authToken');
      localStorage.removeItem('admin_session');
      clearBookingsCopy();
      setIsAdminLoggedIn(false);
      // Optional: Reset other states if needed, but unmounting Dashboard does it.
    };

    // If authenticating for admin
    if (path === '/admin' && !isAdminLoggedIn) {
      return (
        <React.Suspense fallback={<div className="min-h-screen bg-bg-dark" />}>
          <AdminLogin onLogin={handleAdminLogin} notice={endedBefore ? ENDED_NOTE : undefined} />
        </React.Suspense>
      );
    }
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-bg-dark" />}>
        <AnalyticsDashboard onLogout={handleAdminLogout} />
        {sessionEnded && <AdminLogin onLogin={handleAdminLogin} notice={ENDED_NOTE} email={endedEmail()} overlay />}
      </React.Suspense>
    );
  }

  // ------------------------------------------------------------
  // 2. MAIN APP LOGIC (Geo Checks only happen here)
  // ------------------------------------------------------------
  if (isGeoError) {
    return (
      // the site's paper, a printed crescent, the message set like a heading, and a
      // painted button to try again
      <div className="min-h-screen flex flex-col items-center justify-center bg-paper text-ink px-6 text-center">
        <CelestialMark name="crescent" className="print-ink w-12 text-moon/80" />
        <h2 className="letterpress-lg mt-5 font-elegant font-semibold text-ink text-[2rem] leading-tight tracking-[-0.01em]">Something went wrong</h2>
        <PencilRule collapse={false} className="mt-3 w-14 text-moon/50" />
        <p className="letterpress mt-3 max-w-sm text-ink/65 leading-relaxed">
          We couldn't load the page. Please check your connection and try again.
        </p>
        <button onClick={performLocationCheck} className={`${btnPrimaryLight} inline-flex mt-7 px-7 py-3 text-[1.05rem]`}>
          <ButtonInk kind="primary" tone="light">
            <RefreshCw className="w-4 h-4" /> Try Again
          </ButtonInk>
        </button>
      </div>
    );
  }

  // ------------------------------------------------------------
  // 3. 404 NOT FOUND CHECK
  // ------------------------------------------------------------
  // We only allow root /, /index.html, and /admin (handled above).
  // Everything else is a 404.
  // Note: Anchors (#section) do not change pathname.
  const isNotFound = !['/', '/index.html'].includes(path) && !path.endsWith('.html');

  // Back from PayPal after paying for a global reading (the return URL set on the
  // PayPal payment links): the thank-you page instead of the home page.
  const paid = params.get('payment_success');
  if (paid === '3card' || paid === '5card' || paid === 'live') {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-cream" />}>
        <ThankYou reading={paid} />
      </React.Suspense>
    );
  }

  if (isNotFound) {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-cream" />}>
        <NotFound isIndonesian={isIndonesian} />
      </React.Suspense>
    );
  }

  return (
    <div className="min-h-screen relative font-sans text-cream selection:bg-ink/20">
      <Loader ready={!isLoading} isIndonesian={isIndonesian} />

      <Header isIndonesian={isIndonesian} onSwitchRegion={handleSwitchRegion} />

      {/* DEV MODE INDICATOR */}
      {isDevOverride && (
        <div className="fixed bottom-4 left-4 z-[9999] bg-red-600 text-white px-4 py-2 rounded-md shadow-lg text-xs font-bold font-mono pointer-events-none opacity-80">
          DEV MODE: {isIndonesian ? 'INDONESIA' : 'GLOBAL'} VIEW
        </div>
      )}

      <main className="relative z-10" style={{ marginBottom: footerH }}>
        {/* the page's paper, its bottom edge torn where it lifts off the footer's sky,
            with a faint shadow along the tear */}
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-x-0 bottom-[-3px] h-14 [filter:blur(5px)]">
            <div className="h-full" style={{ ...tornBottom, background: 'rgba(6,4,20,0.5)' }} />
          </div>
          <TornPaper edge="bottom" />
        </div>
        <SectionTracker isIndonesian={isIndonesian} />
        <Hero isIndonesian={isIndonesian} />
        <About isIndonesian={isIndonesian} />
        <TarotIntro isIndonesian={isIndonesian} />

        {!lower ? <div className="h-96" /> : (<>
          <lower.Services isIndonesian={isIndonesian} />
          {/* Dark cosmic pull-quote as a deliberate break between the pricelist and
              the "why" section — so two white panels never touch, and WhyChoose rises
              over a dark section (its rounded-corner peek reveals sky, not a notch). */}
          <lower.Interlude isIndonesian={isIndonesian} />
          <WhyChoose isIndonesian={isIndonesian} />
          <lower.Events isIndonesian={isIndonesian} />
          {/* a quiet break between Events and the FAQ — a hairline with moon phases */}
          <MoonPhaseDivider className="pt-6 md:pt-10" />
          <lower.FAQ isIndonesian={isIndonesian} />
        </>)}
      </main>

      {/* Night-sky Footer, PINNED behind the page (scroll-reveal): the content above
          has a bottom margin equal to this footer's height, so scrolling to the end
          slides the page up and uncovers the footer sitting here. */}
      <div
        ref={footerRef}
        className="fixed bottom-0 inset-x-0 z-0 isolate"
      >
        {/* a watercolour purple sky, painted inline (no photo to fetch). It reaches up
            past the footer's top, so the page's rounded corners show sky, not a gap. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -top-20 md:-top-28 -z-10 overflow-hidden">
          <WatercolorSky
            skyRef={footerSkyRef}
            className={`absolute inset-0 will-change-transform${footerMotion === 'css' ? ' footer-sd-sky' : ''}`}
            style={{ transform: 'scale(1.1)', ['--footer-h' as string]: `${footerH}px` }}
          />
          {/* a light veil so the cream text keeps its contrast over the paler washes */}
          <div
            className="absolute inset-0"
            style={{ background: 'linear-gradient(180deg, rgba(20,12,38,0.1) 0%, rgba(20,12,38,0.05) 50%, rgba(20,12,38,0.28) 100%)' }}
          />
        </div>

        <div
          ref={footerInnerRef}
          className={`relative p-3 sm:p-5 md:p-6 will-change-transform${footerMotion === 'css' ? ' footer-sd-inner' : ''}`}
          style={footerMotion === 'js' ? { opacity: 0.12 } : footerMotion === 'css' ? { ['--footer-h' as string]: `${footerH}px` } : undefined}
        >
          <Footer isIndonesian={isIndonesian} />
        </div>
      </div>

      <BookingGate isIndonesian={isIndonesian} />

      {/* Floating Action Buttons */}
      <div className="boot-hide fixed bottom-6 right-6 z-[100] flex flex-col gap-4 items-end">
        {showBackToTop && (
          // a drop of indigo ink with a pencilled arrow on it; centred over the
          // larger WhatsApp drop below (mr-1.5 = half the difference in size)
          <button
            onClick={scrollToTop}
            className="group/btn relative isolate grid place-items-center w-11 h-11 mr-1.5 max-sm:w-[38px] max-sm:h-[38px] max-sm:mr-1 text-cream drop-shadow-[0_1px_1.5px_rgba(20,12,40,0.4)] transition-transform duration-300 hover:-translate-y-1"
            title="Back to Top"
          >
            <PaintSwatch round className="transition-colors duration-300 text-[#1c1a4c] group-hover/btn:text-moon" />
            <PencilArrow dir="up" press="pencil" weight="semibold" className="w-5 h-5" />
          </button>
        )}

        {/* WhatsApp — on both versions, in the brand purple; hover shows a label */}
        <WhatsAppFab isIndonesian={isIndonesian} />
      </div>
    </div>
  );
}

// Floating WhatsApp button: a painted drop of the brand purple, cream icon. Calm:
// no looping animation — a label slides out only on hover.
const WhatsAppFab: React.FC<{ isIndonesian: boolean }> = ({ isIndonesian }) => {
  const text = isIndonesian
    ? 'Halo Mayanov, saya ingin bertanya mengenai tarot reading'
    : "Hi Mayanov, I'd like to ask about a tarot reading";
  const label = isIndonesian ? 'Tanya via WhatsApp' : 'Chat on WhatsApp';
  const market = isIndonesian ? 'ID' : 'Global';
  return (
    <a
      href={`https://wa.me/6287786280310?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackWhatsApp('floating', market)}
      aria-label={label}
      className="group relative flex items-center justify-end"
    >
      {/* the label: a little slip of paper, hand-cut, lying on the page */}
      <span className="mr-3 drop-shadow-[0_1px_1.5px_rgba(20,12,40,0.35)] opacity-0 translate-x-3 pointer-events-none transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:opacity-100 group-hover:translate-x-0">
        <span className="block whitespace-nowrap rounded-md bg-paper text-ink font-elegant italic text-[15px] px-3.5 py-2" style={paperCut(41, 8, 12)}>
          {label}
        </span>
      </span>
      {/* a drop of the brand purple, a pair with the back-to-top drop */}
      <span className="relative isolate grid place-items-center w-14 h-14 max-sm:w-[46px] max-sm:h-[46px] text-cream drop-shadow-[0_1px_1.5px_rgba(57,35,78,0.45)]">
        <PaintSwatch round className="transition-colors duration-300 text-moon group-hover:text-plum" />
        <span className="print-ink inline-flex"><FaWhatsapp size={24} className="max-sm:w-5 max-sm:h-5" /></span>
      </span>
    </a>
  );
};

export default App;