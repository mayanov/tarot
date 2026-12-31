import React, { useRef, useEffect, useState, useCallback } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { X, Check, CalendarDays, Clock, Copy, Mail } from 'lucide-react';
import PencilArrow from '../UI/PencilArrow';
import CelestialMark from '../UI/CelestialMark';
import { PaintSwatch, MarkerFrame, InkLoop, PencilFrame } from '../UI/ButtonInk';
import WatercolorWash from '../UI/WatercolorWash';
import PencilRule from '../UI/PencilRule';
import PaintProgress from '../UI/PaintProgress';
import { paperCut, PaperShadow } from '../UI/PaperEdge';
import { FaWhatsapp } from 'react-icons/fa';
import { SLOT_TIMES, CLOSING_TIME, getTakenSlots, createBooking, slotNeed, OrderInput, Booking, AnswerBy } from '../../services/booking';
import { paypalConfig, PayPalConfig } from '../../services/paypal';
import PayPalButtons from './PayPalButtons';
import { midtransConfig, MidtransConfig, loadSnap, startMidtrans, midtransStatus, releaseMidtrans } from '../../services/midtrans';
import { xenditConfig, XenditConfig, startXendit, xenditStatus, releaseXendit, gatewayLabel } from '../../services/xendit';
import { trackEvent, trackWhatsApp, trackFormStep, trackPaymentIssue, trackBookedVia, FormStep, trackNameOf } from '../../services/analytics';
import { lockPage, unlockPage } from '../UI/scroll';
import { usePrices, loadPrices, offersFor, type Offer, type PriceCurrency } from '../../services/prices';
import { SERVICE_NAMES, packageText, priceText } from '../../shared/prices.js';
import { COUNTRY_CODES, guessCountry, withCountryCode, splitTypedCode } from './countryCodes';

interface BookingModalProps {
  isIndonesian?: boolean;
}

interface ServiceOption {
  id: string;
  name: string;
  meta: string;
  scheduled: boolean; // needs a date & time slot?
  offers: Offer[]; // its packages, at the prices set in the admin (Settings › Prices)
}

// Per-service weekday restrictions for scheduled sessions (0=Sun … 6=Sat).
// The listed days are DISABLED in the date picker.
//   call   → Mon–Fri only (disable Sun, Sat)
//   meetup → Fri & Sun only (disable Mon–Thu, Sat)
// Services not listed here allow any upcoming day.
const DISABLED_DOWS: Record<string, number[]> = {
  call: [0, 6],
  meetup: [1, 2, 3, 4, 6],
};

// Sessions are booked in Jakarta time (WIB, UTC+7): the dates and slots are Jakarta's.
// A global visitor elsewhere sees each time in their own time zone as well.
const instantOf = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00+07:00`);
/** whether this visitor's clock differs from Jakarta's at that moment */
const awayFromJakarta = (iso: string, hhmm = '12:00') => -instantOf(iso, hhmm).getTimezoneOffset() !== 420;
/** a Jakarta slot on the visitor's own clock ('9:00 PM') */
const localClock = (iso: string, hhmm: string) =>
  instantOf(iso, hhmm).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
/** the weekday of a Jakarta date (0 = Sunday), wherever the visitor is */
const jakartaDow = (iso: string) => new Date(`${iso}T12:00:00+07:00`).getUTCDay();
/** the visitor's day before / of / after a date, as ISO dates */
const aroundDay = (d: Date) => [-1, 0, 1].map((o) => toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + o)));
/** the visitor's time zone, as a short name ('GMT-5', 'CET') */
const localZone = (iso: string) =>
  instantOf(iso, '12:00').toLocaleTimeString('en-US', { timeZoneName: 'short' }).split(' ').pop() || '';

const toISODate = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Bookings are for adults only: not yet 18 on today's date.
const isUnder18 = (y: number, m: number, d: number) => new Date(y + 18, m - 1, d) > new Date();

// Add minutes to a 'HH:mm' string → 'HH:mm'.
const addMinutes = (hhmm: string, mins: number) => {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + mins;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

// 'YYYY-MM-DD' → 'dd Mon YYYY' in the visitor's language (29 Agu 1994 / 29 Aug 1994)
const fmtLongDate = (iso: string, lang: 'id' | 'en' = 'en') => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const mon = new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', { month: 'short' });
  return `${String(d).padStart(2, '0')} ${mon} ${y}`;
};

// Payment details shown on the success step (Indonesian market) — only while the API
// has no Midtrans keys; with them, the review step takes the payment itself.
// The QRIS: the code alone (public/payment-qris.png, cropped from the sticker so it
// scans at this size) and the whole sticker to save (public/payment-qris-full.jpg).
const PAYMENT = {
  bankName: 'BCA',
  accountNumber: '2671708182',
  accountHolder: 'Maya Noviana Andriana',
  qrSrc: '/payment-qris.png',
  qrFull: '/payment-qris-full.jpg',
  qrName: 'MAYANOV TAROT',
  waNumber: '6287786280310', // business WhatsApp (same as the footer / floating button)
};

// Indonesian bookings are paid inside the form with Midtrans when its keys are on the
// server (sandbox on staging); without them, QRIS or bank transfer (PAYMENT) and the
// proof sent on WhatsApp. Set this to false to go back to paying by hand.
const MIDTRANS_ON = false;

// Everything read in English is paid with PayPal: its buttons on the review step
// (services/paypal.ts) when the API has PayPal keys; until then the payment is arranged on
// WhatsApp.

// Each service wears its pricelist card's colour and mark, so the picker ties back to
// the cards the visitor just saw.
const SERVICE_LOOK: Record<string, { accent: string; mark: 'constellation' | 'star' | 'sparkle' | 'crescent' | 'sun' }> = {
  newyear: { accent: '#22396F', mark: 'constellation' },
  chat: { accent: '#39234E', mark: 'star' },
  call: { accent: '#CB3B5F', mark: 'sparkle' },
  meetup: { accent: '#F76949', mark: 'crescent' },
};

const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Booking from a pricelist card: the card turns edge-on (in Services), then this form
// turns in from the other side as if printed on the card's back; Back turns it away and
// the card back round. Each half takes TURN_MS (matches Services).
const TURN_MS = 260;
const TURN_AWAY = 'perspective(1600px) rotateY(-90deg)';

const BookingModal: React.FC<BookingModalProps> = () => {
  // One website, in English; the language of the reading is the client's choice in the form,
  // and what they pay in follows it: in Indonesian in rupiah (QRIS / transfer), in English in
  // dollars (PayPal). A service sold in one language only is booked in that one.
  const isIndonesian = false;
  const prices = usePrices();
  const [wanted, setWanted] = useState<PriceCurrency>('usd');
  const [serviceId, setServiceId] = useState<string | null>(null);
  const langOf = (id: string): PriceCurrency => {
    const other = wanted === 'usd' ? 'idr' : 'usd';
    return !offersFor(prices, id, wanted).length && offersFor(prices, id, other).length ? other : wanted;
  };
  const cur: PriceCurrency = serviceId ? langOf(serviceId) : wanted;
  const idr = cur === 'idr';
  const market = idr ? 'ID' : 'Global';
  const [open, setOpen] = useState(false);
  // opened from a pricelist card (which stays open underneath): no backdrop of its own,
  // and the form turns in after the card ('away' → 'in'), or away on Back ('out')
  const [seamless, setSeamless] = useState(false);
  const [turn, setTurn] = useState<'away' | 'in' | 'out' | null>(null);
  const [step, setStep] = useState(0); // 0 service · 1 date/time · 2 details · 3 done
  const [date, setDate] = useState<Date | undefined>();
  const [time, setTime] = useState<string | null>(null);
  // the Jakarta date of the chosen slot: on the global form the calendar is the visitor's
  // own, so a slot on their Monday evening can be Jakarta's Tuesday morning
  const [slotDay, setSlotDay] = useState('');
  // taken slots, per Jakarta date
  const [taken, setTaken] = useState<Record<string, string[]>>({});
  const [pkg, setPkg] = useState<string | null>(null); // the package picked (an offer's id)
  const [answerBy, setAnswerBy] = useState<AnswerBy>('whatsapp'); // a chat: where the answers go
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  // global form: the WhatsApp number's country, picked first (guessed from the browser)
  const [waCountry, setWaCountry] = useState(() => guessCountry());
  // the number as saved and shown: with its country code on the global form ("+44 7700 900123")
  const waNumber = idr ? whatsapp.trim() : withCountryCode(waCountry, whatsapp);
  const [email, setEmail] = useState('');
  // what they'd like to ask (optional); can arrive filled in from an example question
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [ppConfig, setPpConfig] = useState<PayPalConfig | null>(null); // global: PayPal Checkout available?
  const [mtConfig, setMtConfig] = useState<MidtransConfig | null>(null); // ID: Midtrans available?
  const [xdConfig, setXdConfig] = useState<XenditConfig | null>(null); // ID: Mayar or Xendit instead of Midtrans?
  // the payment open right now (Midtrans: its Snap token; Mayar or Xendit: its payment page)
  const mtOrder = useRef<{ orderId: string; token?: string; invoiceUrl?: string } | null>(null);
  // the month of birth can be typed as its number: "8" → August, "1" then "2" → December
  const monthTyped = useRef({ buf: '', at: 0 });
  const typeMonth = (e: React.KeyboardEvent) => {
    if (!/^\d$/.test(e.key)) return;
    e.preventDefault();
    const r = monthTyped.current;
    const now = Date.now();
    let buf = now - r.at < 1200 ? r.buf + e.key : e.key;
    if (Number(buf) > 12 || buf.length > 2) buf = e.key;
    monthTyped.current = { buf, at: now };
    const n = Number(buf);
    if (n >= 1 && n <= 12) setDobMonth(String(n));
  };
  const [payWait, setPayWait] = useState(false); // ID: waiting for a payment to come in
  const [paidHere, setPaidHere] = useState(false); // paid inside the form (the done step says so)
  const [bookedRef, setBookedRef] = useState(''); // the booking's code, shown on the done step
  const [showPay, setShowPay] = useState(false); // reveal payment details on the success step
  const [payTab, setPayTab] = useState<'qris' | 'bank'>('qris');
  const [copied, setCopied] = useState(false);
  const [qrMissing, setQrMissing] = useState(false); // QRIS image not uploaded yet
  // date of birth as three fields (day / month / year); `dob` (YYYY-MM-DD) is derived
  const [dobDay, setDobDay] = useState('');
  const [dobMonth, setDobMonth] = useState('');
  const [dobYear, setDobYear] = useState('');

  const t = (id: string, en: string) => (isIndonesian ? id : en);

  // (only what has a price in one of the two languages is sold)
  const ALL: Omit<ServiceOption, 'name' | 'offers'>[] = [
    { id: 'chat', meta: t('WhatsApp atau email · per pertanyaan', 'WhatsApp or email'), scheduled: false },
    { id: 'call', meta: t('Real-time · pilih durasi', 'Live on Google Meet'), scheduled: true },
    { id: 'meetup', meta: t('Jakarta Selatan', 'South Jakarta'), scheduled: true },
    { id: 'newyear', meta: t('Bacaan tahun baru (PDF)', 'Your year ahead (PDF)'), scheduled: false },
  ];
  const services: ServiceOption[] = ALL
    .map((s) => ({ ...s, name: SERVICE_NAMES[s.id][isIndonesian ? 'idr' : 'usd'], offers: offersFor(prices, s.id, langOf(s.id)) }));
  const onSale = services.filter((s) => s.offers.length > 0);
  const service = services.find((s) => s.id === serviceId) || null;
  // the package picked, at today's price (a service with only one has it picked already)
  const offer = service ? service.offers.find((o) => o.id === pkg) || (service.offers.length === 1 ? service.offers[0] : null) : null;
  const pkgName = (o: Offer) => packageText(o, isIndonesian ? 'idr' : 'usd');

  const reset = useCallback(() => {
    setStep(0); setServiceId(null); setWanted('usd'); setAnswerBy('whatsapp'); setDate(undefined); setTime(null); setPkg(null);
    setName(''); setDob(''); setDobDay(''); setDobMonth(''); setDobYear(''); setWhatsapp(''); setEmail(''); setQuestion(''); setError(''); setSubmitting(false); setShowPay(false); setPayTab('qris'); setCopied(false);
    mtOrder.current = null; setPayWait(false); setPaidHere(false); setBookedRef('');
  }, []);

  // Leaving the review step (back, or closing the form) with a payment still open:
  // it's cancelled and the held slot freed — unless it went through just now.
  const dropOrder = useCallback(() => {
    const open = mtOrder.current;
    if (!open) return;
    mtOrder.current = null;
    setPayWait(false);
    if (open.invoiceUrl) releaseXendit(open.orderId);
    else releaseMidtrans(open.orderId);
  }, []);

  // opened from a pricelist card (still open underneath): closing the form closes that too
  const close = useCallback(() => {
    dropOrder();
    if (returnToCard.current !== null) window.dispatchEvent(new CustomEvent('close-pricelist-card'));
    returnToCard.current = null;
    setOpen(false);
  }, [dropOrder]);

  // keep `dob` in sync with the three fields (only a real, past date counts)
  useEffect(() => {
    const d = parseInt(dobDay, 10), m = parseInt(dobMonth, 10), y = parseInt(dobYear, 10);
    const ok = d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && dobYear.length === 4;
    if (!ok) { setDob(''); return; }
    const dt = new Date(y, m - 1, d);
    if (dt.getDate() !== d || dt > new Date() || isUnder18(y, m, d)) { setDob(''); return; }
    setDob(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }, [dobDay, dobMonth, dobYear]);

  // When the form was opened from a pricelist card, "back" past the first step returns
  // to that card (reopened on its details) instead of the generic service picker.
  const returnToCard = useRef<number | null>(null);
  const goBack = () => {
    if (step === 3) dropOrder();
    const target = step === 3 ? 2 : step === 2 ? (scheduled ? 1 : 0) : 0;
    if (target === 0 && returnToCard.current !== null) {
      if (turn) return;
      const index = returnToCard.current;
      returnToCard.current = null;
      const reopen = () => window.dispatchEvent(new CustomEvent('reopen-pricelist-card', { detail: { index } }));
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { reopen(); setOpen(false); return; }
      // the form turns edge-on, then the card turns back round underneath
      setTurn('out');
      window.setTimeout(() => { reopen(); setOpen(false); setTurn(null); }, TURN_MS);
      return;
    }
    setStep(target);
  };

  // Picking a service inside the form (opened from the header/hero "Pesan", not a
  // pricelist card) counts as seeing that service and clicking Pesan for it, so the
  // admin's booking funnel (opened → Pesan → booked) adds up for every booking.
  const pickService = (s: ServiceOption) => {
    setServiceId(s.id);
    const name = trackNameOf(s.id, 'Global'); // (the language comes later)
    trackEvent('view_item', { item_name: name, market: 'Global' }, 'ViewContent', { content_name: name });
    trackEvent('begin_checkout', { item_name: name, market: 'Global' }, 'InitiateCheckout', { content_name: name });
  };

  // Open via a global event (dispatched by the nav / CTA buttons).
  const onSaleRef = useRef(onSale);
  onSaleRef.current = onSale;
  useEffect(() => {
    const onOpen = (e: Event) => {
      reset();
      const detail = (e as CustomEvent<{ serviceId?: string; returnToCard?: number; question?: string }>).detail;
      if (detail?.question) setQuestion(detail.question);
      returnToCard.current = typeof detail?.returnToCard === 'number' ? detail.returnToCard : null;
      setSeamless(returnToCard.current !== null);
      // from a card: wait edge-on while the card turns away, then turn in
      const turns = returnToCard.current !== null && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTurn(turns ? 'away' : null);
      if (turns) {
        window.setTimeout(() => setTurn('in'), TURN_MS);
        window.setTimeout(() => setTurn((t) => (t === 'in' ? null : t)), TURN_MS * 2 + 80);
      }
      const preset = detail?.serviceId ? onSaleRef.current.find((s) => s.id === detail.serviceId) : undefined;
      if (preset) { setServiceId(preset.id); setStep(preset.scheduled ? 1 : 2); }
      setOpen(true);
      stepsSeen.current = new Set(['open']);
      trackFormStep('open', 'Global', preset && trackNameOf(preset.id, 'Global'));
      // opened from a pricelist card's "Pesan" → counted as a click for that service
      trackEvent('begin_checkout', { item_name: preset ? trackNameOf(preset.id, 'Global') : 'Booking flow', market: 'Global' });
    };
    window.addEventListener('open-booking', onOpen);
    return () => window.removeEventListener('open-booking', onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isIndonesian]);

  // Each step reached, counted once per opening of the form (see trackFormStep): the
  // dashboard lines them up to show where people stop.
  const stepsSeen = useRef<Set<FormStep>>(new Set());
  const reachStep = (s: FormStep) => {
    if (stepsSeen.current.has(s)) return;
    stepsSeen.current.add(s);
    trackFormStep(s, market, service ? trackNameOf(service.id, market) : undefined);
    if (s === 'done') trackBookedVia(market);
  };
  useEffect(() => {
    if (!open) return;
    const s = ([undefined, 'schedule', 'details', 'review', 'done'] as const)[step];
    if (s) reachStep(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  // Lock scroll while open — stops Lenis too, or it keeps scrolling the page behind.
  useEffect(() => {
    if (!open) return;
    lockPage();
    return unlockPage;
  }, [open]);

  // Escape closes the form (and the pricelist card under it, if it came from one)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  useEffect(() => {
    if (!idr) paypalConfig().then(setPpConfig);
    else if (MIDTRANS_ON) {
      xenditConfig().then(setXdConfig);
      midtransConfig().then(setMtConfig);
    }
  }, [idr]);

  // The visitor's own clock, for a call away from Jakarta; a meetup is in Jakarta, so its
  // calendar and times are Jakarta's (as everywhere on the Indonesian form).
  const ownClock = !isIndonesian && serviceId !== 'meetup';

  // Load taken slots when a date is picked.
  useEffect(() => {
    if (!date) { setTaken({}); return; }
    let active = true;
    const days = ownClock ? aroundDay(date) : [toISODate(date)];
    Promise.all(days.map((d) => getTakenSlots(d))).then((lists) => {
      if (active) setTaken(Object.fromEntries(days.map((d, i) => [d, lists[i]])));
    });
    return () => { active = false; };
  }, [date, ownClock]);

  const bookingInput = (s: ServiceOption): OrderInput => ({
    offer: offer?.id || '',
    shownPrice: offer?.amount || 0,
    serviceId: s.id,
    serviceName: [s.name, offer && pkgName(offer)].filter(Boolean).join(' · '),
    date: s.scheduled && jkIso ? jkIso : '',
    time: s.scheduled ? (time || '') : '',
    durationMin: offer?.durationMin || 0,
    name: name.trim(),
    dob: dob,
    contact: [waNumber && `WA: ${waNumber}`, email.trim() && `Email: ${email.trim()}`].filter(Boolean).join(' · '),
    question: question.trim(),
    market,
    ...(s.id === 'chat' ? { answerBy } : {}),
  });

  // The price or the package changed in the admin while the form was open: nothing was
  // booked or charged. The new prices are fetched, and the form says so.
  const priceMoved = (code: string) => {
    if (code !== 'PRICE_CHANGED' && code !== 'NOT_SOLD') return false;
    void loadPrices(true);
    if (code === 'PRICE_CHANGED') setError(t('Harganya baru saja berubah. Cek totalnya lagi, lalu lanjutkan ya.', 'The price has just changed. Please check the new total, then carry on.'));
    else {
      setError(t('Maaf, paket itu sudah tidak tersedia. Pilih yang lain ya.', 'Sorry, that one isn’t available any more. Please pick another.'));
      returnToCard.current = null;
      setPkg(null); setTime(null); setStep(0);
    }
    return true;
  };

  // Paid through PayPal's buttons: the booking is already saved (as paid). Count the
  // sale here, with PayPal's id, and finish in the form, as an Indonesian payment does.
  const paidWithPayPal = (b: Booking) => {
    if (paidHere) return;
    const trackName = trackNameOf(b.serviceId, 'Global');
    const value = Number(b.amountDue) || offer?.amount;
    trackEvent('purchase', { item_name: trackName, market: 'Global', value, currency: 'USD', transaction_id: (b as Booking & { paypalCaptureId?: string }).paypalCaptureId || b.id }, 'Purchase', { value, currency: 'USD', content_name: trackName });
    setBookedRef(b.ref || '');
    setPaidHere(true); setError('');
    setStep(4);
  };

  const payPalFailed = (code: string) => {
    if (priceMoved(code)) return;
    if (code === 'SLOT_TAKEN') {
      // a session's time was taken meanwhile (nothing was charged): pick another
      trackPaymentIssue('slot_taken', 'PayPal', 'Global');
      setError('Sorry, that time was just taken, and you haven’t been charged. Please pick another time.');
      setTime(null);
      setStep(1);
      return;
    }
    trackPaymentIssue(code === 'SAVE_FAILED' ? 'save_failed' : code === 'PAYPAL_SDK' ? 'not_opened' : 'failed', 'PayPal', 'Global');
    setError(code === 'SAVE_FAILED'
    ? 'Your payment went through, but saving your booking failed. Please message me on WhatsApp with your PayPal receipt and I’ll sort it out.'
    : code === 'PAYPAL_SDK'
      ? 'PayPal couldn’t load. Please check your connection and reopen the form.'
      : 'The payment didn’t go through, and you haven’t been charged. Please try again.');
  };

  // ---- Indonesia: Midtrans's payment window on the review step ----
  const paidWithMidtrans = (ref?: string) => {
    if (!service || paidHere) return;
    if (ref) setBookedRef(ref);
    const trackName = trackNameOf(service.id, market);
    const value = offer?.amount;
    trackEvent('purchase', { item_name: trackName, market: 'ID', value, currency: 'IDR', transaction_id: mtOrder.current?.orderId || `bk-${Date.now()}` }, 'Purchase', { value, currency: 'IDR', content_name: trackName });
    mtOrder.current = null;
    setPayWait(false); setPaidHere(true); setError('');
    setStep(4);
  };
  // (`closed`: Midtrans's window was just closed; still unpaid then, it's counted)
  const checkMidtrans = async (closed = false) => {
    const open = mtOrder.current;
    if (!open) return;
    const via = open.invoiceUrl ? gatewayLabel() : 'Midtrans';
    const { state, ref } = await (open.invoiceUrl ? xenditStatus : midtransStatus)(open.orderId);
    if (mtOrder.current !== open) return; // left or restarted meanwhile
    if (state === 'paid') paidWithMidtrans(ref);
    else if (state === 'failed') {
      trackPaymentIssue('failed', via, 'ID');
      mtOrder.current = null; setPayWait(false);
      setError('Pembayaran gagal atau sudah kedaluwarsa, dan belum ada dana yang terpotong. Silakan coba lagi.');
    } else {
      if (closed) trackPaymentIssue('closed', via, 'ID');
      setPayWait(true);
    }
  };
  // Mayar or Xendit: its payment page opens in a new tab (opened right on the click, so it isn't
  // blocked as a pop-up); this form keeps checking and moves on once it's paid
  const payXendit = async () => {
    if (!service) return;
    setError('');
    if (mtOrder.current?.invoiceUrl) { // "Lanjutkan pembayaran": the same invoice again
      window.open(mtOrder.current.invoiceUrl, '_blank');
      setPayWait(true);
      return;
    }
    const tab = window.open('', '_blank');
    setSubmitting(true);
    try {
      mtOrder.current = await startXendit({
        serviceId: service.id,
        offer: offer?.id || '', shownPrice: offer?.amount || 0,
        ...(service.id === 'chat' ? { answerBy } : {}),
        date: service.scheduled && jkIso ? jkIso : '',
        time: service.scheduled ? (time || '') : '',
        name: name.trim(), dob,
        contact: bookingInput(service).contact,
        question: question.trim(),
        phone: waNumber, email: email.trim(),
      });
      const trackName = trackNameOf(service.id, market);
      trackEvent('add_payment_info', { item_name: trackName, market: 'ID' }, 'AddPaymentInfo', { content_name: trackName });
      if (tab) tab.location.href = mtOrder.current.invoiceUrl!;
      else window.location.assign(mtOrder.current.invoiceUrl!); // no new tab: pay here, back after
      setPayWait(true);
    } catch (e) {
      tab?.close();
      if (e instanceof Error && priceMoved(e.message)) return;
      const taken = e instanceof Error && e.message === 'SLOT_TAKEN';
      trackPaymentIssue(taken ? 'slot_taken' : 'not_opened', gatewayLabel(), 'ID');
      if (taken) {
        setError('Maaf, slot itu baru saja terisi. Pilih waktu lain ya.');
        setStep(1);
      } else {
        setError('Pembayaran belum bisa dibuka. Coba lagi sebentar.');
      }
    } finally {
      setSubmitting(false);
    }
  };
  const payMidtrans = async () => {
    if (xdConfig?.enabled) return payXendit();
    if (!service || !mtConfig) return;
    setError(''); setSubmitting(true);
    try {
      const snap = await loadSnap(mtConfig);
      if (!mtOrder.current) {
        mtOrder.current = await startMidtrans({
          serviceId: service.id,
          offer: offer?.id || '', shownPrice: offer?.amount || 0,
          ...(service.id === 'chat' ? { answerBy } : {}),
          date: service.scheduled && jkIso ? jkIso : '',
          time: service.scheduled ? (time || '') : '',
          name: name.trim(), dob,
          contact: bookingInput(service).contact,
          question: question.trim(),
          phone: waNumber, email: email.trim(),
        });
        const trackName = trackNameOf(service.id, market);
        trackEvent('add_payment_info', { item_name: trackName, market: 'ID' }, 'AddPaymentInfo', { content_name: trackName });
      }
      snap.pay(mtOrder.current.token!, {
        onSuccess: () => checkMidtrans(),
        onPending: () => setPayWait(true),
        onError: () => checkMidtrans(),
        onClose: () => checkMidtrans(true),
      });
    } catch (e) {
      if (e instanceof Error && priceMoved(e.message)) return;
      const taken = e instanceof Error && e.message === 'SLOT_TAKEN';
      trackPaymentIssue(taken ? 'slot_taken' : 'not_opened', 'Midtrans', 'ID');
      if (taken) {
        setError('Maaf, slot itu baru saja terisi. Pilih waktu lain ya.');
        setStep(1);
      } else {
        setError('Pembayaran belum bisa dibuka. Coba lagi sebentar.');
      }
    } finally {
      setSubmitting(false);
    }
  };
  // while a payment is open (e.g. a QRIS shown, the window closed), keep asking
  useEffect(() => {
    if (!payWait || step !== 3) return;
    const iv = window.setInterval(() => checkMidtrans(), 4000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payWait, step]);

  const submit = async () => {
    if (!service) return;
    if (service.scheduled && (!date || !time)) return;
    if (!offer) return;
    setSubmitting(true); setError('');
    try {
      const saved = await createBooking(bookingInput(service));
      setBookedRef(saved?.ref || '');
      const trackName = trackNameOf(service.id, market);
      // GA4 only counts a purchase with a transaction id. One read in English isn't bought
      // until it's paid (arranged on WhatsApp from here).
      if (idr) trackEvent('purchase', { item_name: trackName, market: 'ID', transaction_id: `bk-${Date.now()}` }, 'Schedule', { content_name: trackName });
      else trackEvent('add_payment_info', { item_name: trackName, market: 'Global' }, 'AddPaymentInfo', { content_name: trackName });
      setStep(4);
    } catch (err) {
      // nothing was booked: say so and stay where it can be put right (never a fake "booked")
      const code = err instanceof Error ? err.message : '';
      if (priceMoved(code)) return;
      trackPaymentIssue(code === 'SLOT_TAKEN' ? 'slot_taken' : 'failed', 'Manual', market);
      if (code === 'SLOT_TAKEN') {
        setError(t('Maaf, slot itu baru saja terisi. Pilih waktu lain ya.', 'Sorry, that slot was just taken. Please pick another time.'));
        setStep(1);
      } else if (code === 'EMAIL_REQUIRED') {
        setError(t('Email dibutuhkan untuk undangan kalender sesimu. Isi email-mu ya.', 'An email is needed for your calendar invite. Please add yours.'));
        setStep(2);
      } else {
        setError(code === 'NETWORK'
          ? t('Koneksi terputus, booking belum tersimpan. Coba lagi ya.', 'Connection lost, so nothing was booked yet. Please try again.')
          : t('Booking belum tersimpan, ada kendala. Coba lagi sebentar, atau hubungi kami via WhatsApp.', 'Nothing was booked yet, something went wrong. Please try again in a moment, or message us on WhatsApp.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const stepLabels = [t('Jenis Layanan', 'Service Type'), t('Jadwal', 'Schedule'), t('Detail', 'Details'), t('Konfirmasi', 'Review')];
  const needsPackage = (service?.offers.length || 0) > 1;
  // WhatsApp: digits only (with optional +/spaces/hyphens), at least 8 digits; on the
  // global form a country picked and at least 6 digits after its code
  const waDigits = whatsapp.replace(/\D/g, '');
  const whatsappValid = idr ? waDigits.length >= 8 : !!waCountry && waDigits.replace(/^0+/, '').length >= 6;
  // Email is optional, but if given it must look like name@domain.tld. It's needed for the
  // confirmation of anything read in English, a session's calendar invite, and a chat
  // answered by email
  const chat = service?.id === 'chat';
  const byEmail = chat && answerBy === 'email';
  const invited = !!service?.scheduled;
  const emailNeeded = !idr || invited || byEmail;
  const emailValid = (!emailNeeded && email.trim() === '') || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const scheduled = service?.scheduled ?? true;
  const detailsValid = name.trim().length > 1 && dob.trim() !== '' && whatsappValid && emailValid && !!offer;

  // Time slots: the earliest bookable one is 2 hours out (Jakarta time, wherever the
  // visitor is)
  const cutoff = Date.now() + 120 * 60_000;
  const slotsOn = (d: Date) => {
    const local = toISODate(d);
    return (ownClock ? aroundDay(d) : [local])
      .flatMap((iso) => SLOT_TIMES.map((hhmm) => ({ iso, hhmm, at: instantOf(iso, hhmm).getTime() })))
      .filter(({ iso, at }) => at >= cutoff && (!ownClock || (toISODate(new Date(at)) === local
        && !(DISABLED_DOWS[service?.id || ''] || []).includes(jakartaDow(iso)))))
      .sort((a, b) => a.at - b.at);
  };
  const visibleSlots = date ? slotsOn(date) : [];
  // the chosen session's Jakarta date
  const jkIso = time && slotDay ? slotDay : date ? toISODate(date) : '';
  // a global visitor in another time zone: the calendar and times are on their own clock
  const awayZone = ownClock && awayFromJakarta(toISODate(date || new Date())) ? localZone(toISODate(date || new Date())) : '';
  const showLocal = !!awayZone && !!date;

  // Duration for the chosen option — drives the "start–end" slot labels and which
  // starts fit before closing. Until a package is picked, assume its shortest one
  // (e.g. a 1-hour meetup), so a slot never looks open for a session that can't fit.
  const durationMin = scheduled ? offer?.durationMin || Math.min(...(service?.offers.map((o) => o.durationMin) || []), 600) : null;
  const timeRange = (start: string) => (durationMin ? `${start}–${addMinutes(start, durationMin)}` : start);
  // the session on the visitor's clock, with their day ('Mon, 16 Nov · 9:00–9:30 PM GMT-5')
  const localRange = (iso: string, start: string) => {
    const day = instantOf(iso, start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const from = localClock(iso, start);
    const to = localClock(iso, addMinutes(start, durationMin || 30));
    return `${day} · ${from.replace(/ (AM|PM)$/, (m) => (to.endsWith(m.trim()) ? '' : m))}–${to} ${localZone(iso)}`;
  };
  // the session's length, as part of its schedule line ("30 menit", "2 jam", "1 hour")
  const lengthText = (min: number) =>
    isIndonesian
      ? (min % 60 === 0 ? `${min / 60} jam` : `${min} menit`)
      : (min % 60 === 0 ? `${min / 60} hour${min > 60 ? 's' : ''}` : `${min} min`);
  // the schedule row of the summaries: on the visitor's own clock when they're away from
  // Jakarta (Jakarta's time isn't shown to them), with the length (no separate Duration row)
  const scheduleRows = () => {
    if (!scheduled || !date) return null;
    const iso = jkIso;
    const len = durationMin ? ` (${lengthText(durationMin)})` : '';
    const jakarta = `${fmtLongDate(iso, isIndonesian ? 'id' : 'en')} · ${time ? timeRange(time) : ''}`;
    if (!showLocal || !time) return row(t('Jadwal', 'Schedule'), jakarta + len);
    return row(t('Jadwal', 'Schedule'), localRange(iso, time) + len);
  };
  // the service, with its package when it has no time (chat: "· 1 Pertanyaan")
  const serviceLine = () => `${service?.name || ''}${offer && !scheduled && pkgName(offer) ? ` · ${pkgName(offer)}` : ''}`;

  const totalPrice = offer ? priceText(offer.amount, cur) : '';
  // read in English + PayPal keys on the server → paid right here on the review step
  const payInForm = !idr && !!ppConfig?.enabled && !!service;
  const live = service?.id === 'call';
  const inPerson = service?.id === 'meetup';
  const many = chat && (offer?.n || 1) > 1;
  // ID + Midtrans switched on (MIDTRANS_ON) and its keys on the server → paid right here
  // on the review step too; otherwise QRIS / bank transfer and the proof on WhatsApp
  // (Mayar or Xendit when the server has its keys, else Midtrans)
  const midtransHere = MIDTRANS_ON && idr && (!!xdConfig?.enabled || !!mtConfig?.enabled);

  // WhatsApp deep link for the success step — prefilled with the booking so the
  // customer just attaches their payment proof.
  const waServiceLine = `${service?.name || ''}${offer && pkgName(offer) ? ` · ${pkgName(offer)}` : ''}${scheduled && date ? ` · ${jkIso} ${time ? timeRange(time) : ''}` : ''}`;
  const waMessage = isIndonesian
    ? `Halo Mayanov, saya sudah booking:\n• ${waServiceLine}\n• Nama: ${name}\n• Total: ${totalPrice}\n\nIni bukti pembayaran saya 🙏`
    : idr
    ? `Hi Mayanov, I've just booked:\n• ${waServiceLine}${scheduled ? ' (Jakarta time)' : ''}\n• Reading in Indonesian\n• Name: ${name}\n• Total: ${totalPrice}\n\nHere's my payment proof 🙏`
    : `Hi Mayanov, I've just booked:\n• ${waServiceLine}${scheduled ? ' (Jakarta time)' : ''}\n• Name: ${name}\n• Total: ${totalPrice}\n\nHow can I pay? 🙏`;
  const waLink = `https://api.whatsapp.com/send?phone=${PAYMENT.waNumber}&text=${encodeURIComponent(waMessage)}`;
  // already paid here: just a way to reach Mayanov, with the booking for reference
  // the done step's "Email me" (global): to Mayanov, with the booking filled in (its code in
  // the email, not the subject)
  const contactMail = `mailto:tarotreadingbymayanov@gmail.com?subject=${encodeURIComponent('About my booking')}&body=${encodeURIComponent(
    `Hi Mayanov,\n\n\n\n— ${name || ''}\nBooking: ${[waServiceLine, bookedRef].filter(Boolean).join(' · ')}\nEmail: ${email.trim()}\n`)}`;
  const waPaidLink = `https://api.whatsapp.com/send?phone=${PAYMENT.waNumber}&text=${encodeURIComponent(`Halo Mayanov, aku sudah booking & bayar:\n• ${waServiceLine}\n• Nama: ${name}\n\n`)}`;

  // ---- shared bits of the layout ----
  const label = 'letterpress block text-[13px] font-medium text-ink/75 mb-1.5';
  // fields are lines to write on, ruled in pencil (.pencil-field), not boxes; the line
  // darkens to the brand purple while you write on it
  const field = 'letterpress pencil-field w-full bg-transparent px-1 pt-2 pb-2.5 font-elegant text-[17px] text-ink placeholder-ink/30 focus:outline-none';
  // a package or duration: a box sketched round it in pencil, so each choice reads as its
  // own; hovering lays a pale wash in it, and the chosen one is drawn over in purple with
  // the wash left in (put {chipInk(active)} as the first child)
  const chip = (active: boolean) => `group/chip relative isolate flex flex-col items-center justify-center text-center px-2 py-3 transition-colors ${active ? 'text-moon' : 'text-ink/80 hover:text-moon'}`;
  const chipInk = (active: boolean) => (
    <>
      <PaintSwatch className={`text-moon transition-opacity duration-300 ${active ? 'opacity-[0.15]' : 'opacity-0 group-hover/chip:opacity-[0.07]'}`} />
      <PencilFrame className={`transition-colors duration-300 ${active ? 'text-moon' : 'text-ink/30 group-hover/chip:text-ink/50'}`} />
    </>
  );
  // painted on the paper like the site's buttons (a swatch ruled round in marker): put
  // {swatch} as the first child. Not ready yet → only the marker outline, the paint not in
  const primaryBtn = 'group/btn relative isolate inline-flex items-center gap-1.5 px-6 py-2.5 text-cream text-sm font-semibold transition-colors duration-300 disabled:text-ink/40 disabled:pointer-events-none';
  const swatch = (
    <>
      <PaintSwatch className="transition-[color,opacity] duration-300 text-moon group-hover/btn:text-plum group-disabled/btn:opacity-0" />
      <MarkerFrame className="transition-colors duration-300 text-plum group-hover/btn:text-ink group-disabled/btn:text-ink/30" />
    </>
  );
  // something went wrong: said on a rose watercolour wash, not in a tinted box
  const errorNote = (msg: string) => (
    <div role="alert" className="letterpress relative isolate mb-4 px-4 py-3.5 text-sm text-ink leading-relaxed">
      <WatercolorWash className="-z-10" />
      {msg}
    </div>
  );

  // the bottom bar: running total on the left (once known), the next action on the right
  const bottomBar = (action: React.ReactNode) => (
    <div className="sticky bottom-0 z-10 -mx-5 md:-mx-6 -mb-5 mt-6 px-5 md:px-6 py-3.5 bg-paper flex items-center justify-between gap-3">
      <PencilRule weight="fine" className="absolute inset-x-0 top-0 text-ink/30" />
      <div className="min-w-0">
        {totalPrice && (
          <>
            <span className="letterpress block text-[11px] text-ink/50 leading-none">Total</span>
            <span className="letterpress block mt-1 font-serif font-semibold text-lg text-ink leading-none tabular-nums">{totalPrice}</span>
          </>
        )}
      </div>
      {action}
    </div>
  );

  // one "label · value" line in a summary list, ruled off in pencil above (close the
  // list with {rule})
  const rule = <PencilRule weight="fine" className="text-ink/30" />;
  const row = (k: string, v: React.ReactNode) => (
    <>
      {rule}
      <div className="flex items-start justify-between gap-4 py-2.5">
        <span className="letterpress text-sm text-ink/55">{k}</span>
        <span className="letterpress text-sm text-ink font-medium text-right break-words">{v}</span>
      </div>
    </>
  );

  const copyAccount = () => {
    navigator.clipboard?.writeText(PAYMENT.accountNumber).catch(() => { /* ignore */ });
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  // Payment (Indonesian market): QRIS | Transfer Bank as two tabs
  const paymentPanel = () => !idr ? null : (
    <div>
      <div className="letterpress flex gap-6 text-sm font-medium">
        {([['qris', 'QRIS'], ['bank', t('Transfer Bank', 'Bank transfer')]] as const).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPayTab(id)}
            className={`relative pb-1.5 transition-colors ${payTab === id ? 'text-ink' : 'text-ink/50 hover:text-ink'}`}
          >
            {lbl}
            <PencilRule className={`absolute inset-x-0 bottom-0 transition-colors ${payTab === id ? 'text-moon' : 'text-transparent'}`} />
          </button>
        ))}
      </div>
      {payTab === 'qris' ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          {/* the code, printed on a slip of white card laid on the sheet */}
          <div className="relative isolate w-48 h-48">
          <PaperShadow radius="0.5rem" />
          <div className="relative w-full h-full rounded-lg bg-white grid place-items-center overflow-hidden" style={paperCut(37, 8, 12)}>
            <span className="letterpress text-[11px] text-ink/45 text-center px-3">{t('QRIS akan tampil di sini', 'QRIS shown here')}</span>
            {/* hidden via state (not by removing the node), so switching tabs can't trip React */}
            {!qrMissing && <img src={PAYMENT.qrSrc} alt="QRIS" className="absolute inset-0 w-full h-full object-contain bg-white" onError={() => setQrMissing(true)} />}
          </div>
          </div>
          <span className="letterpress text-xs text-ink/55">{PAYMENT.qrName} · {t('scan dengan aplikasi bank atau e-wallet', 'scan with any banking or e-wallet app')}</span>
          {/* on a phone they can't scan their own screen: save the sticker, then pick it in the app */}
          <a href={PAYMENT.qrFull} download="QRIS-Mayanov-Tarot.jpg" target="_blank" rel="noopener" className="letterpress text-sm font-medium text-ink/70 hover:text-ink underline underline-offset-4 transition-colors">
            {t('Simpan gambar QRIS', 'Save the QRIS image')}
          </a>
        </div>
      ) : (
        <div className="relative mt-4">
          {rule}
          <div className="flex items-center justify-between gap-4 py-3.5">
          <div className="min-w-0">
            <div className="letterpress text-xs text-ink/55">{PAYMENT.bankName} · a.n. {PAYMENT.accountHolder}</div>
            <div className="letterpress mt-1 font-serif font-semibold text-lg text-ink tabular-nums tracking-wide">{PAYMENT.accountNumber}</div>
          </div>
          <button type="button" onClick={copyAccount} className="group/copy relative isolate shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink hover:text-moon transition-colors">
            <MarkerFrame className="text-ink/45 transition-colors group-hover/copy:text-moon/80" />
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="letterpress">{copied ? t('Tersalin', 'Copied') : t('Salin', 'Copy')}</span>
          </button>
          </div>
          {rule}
        </div>
      )}
    </div>
  );

  // service picker: the starting price for a row ("mulai Rp 140K")
  const fromPrice = (s: ServiceOption) => (['usd', 'idr'] as const)
    .map((c) => { const all = offersFor(prices, s.id, c).map((o) => o.amount); return all.length ? priceText(Math.min(...all), c) : ''; }).filter(Boolean).join(' · ');
  // the language of the reading, first of all: the prices and the way to pay follow it
  const pickLang = (c: PriceCurrency) => {
    if (c === cur || !service) return;
    setError(''); setWanted(c);
    // the same package in the other language; if it isn't sold there, they pick again
    const now = offersFor(prices, service.id, c), same = now.find((o) => o.id === offer?.id) || (now.length === 1 ? now[0] : null);
    if (!same) setPkg(null);
    if (service.scheduled && same?.durationMin !== offer?.durationMin) setTime(null);
  };
  const langChips = () => {
    const both = ([['usd', 'English', 'Pay with PayPal'], ['idr', 'Indonesian', 'Pay by QRIS or bank transfer']] as const).filter(([c]) => service && offersFor(prices, service.id, c).length > 0);
    return (
      <div className="mb-6">
        <span className={label}>Reading in</span>
        <div className="grid grid-cols-2 gap-3.5">
          {both.map(([c, n, how]) => (
            <button key={c} type="button" onClick={() => pickLang(c)} className={chip(cur === c)} aria-pressed={cur === c}>
              {chipInk(cur === c)}
              <span className="flex flex-col items-center px-2">
                <span className="letterpress font-serif font-semibold text-[15px] leading-snug">{n}</span>
                <span className={`letterpress mt-0.5 text-[12px] leading-snug ${cur === c ? 'text-moon/75' : 'text-ink/50'}`}>{how}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  };
  // the packages, as boxes to pick from (their name over their price)
  const offerChips = (after?: () => void) => (
    <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(${service?.offers.length || 1}, minmax(0, 1fr))` }}>
      {service?.offers.map((o) => {
        const on = offer?.id === o.id;
        return (
          <button key={o.id} type="button" onClick={() => { setPkg(o.id); after?.(); }} className={chip(on)} aria-pressed={on}>
            {chipInk(on)}
            <span className="flex flex-col items-center px-2">
              <span className="letterpress font-serif font-semibold text-[15px] leading-snug">{pkgName(o)}</span>
              <span className={`letterpress mt-0.5 text-[12px] leading-snug ${on ? 'text-moon/75' : 'text-ink/50'}`}>{priceText(o.amount, cur)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
  // read in English: what happens once it's paid, in a sentence and as steps
  const inbox = <>Check your inbox. Your confirmation is on its way to <span className="font-semibold text-ink inline-block max-w-full break-words">{email.trim()}</span></>;
  const questions = many ? 'questions' : 'question', answers = many ? 'answers' : 'answer';
  const afterPaid: { line: React.ReactNode; steps: React.ReactNode[] } = live
    ? { line: <>The Google Meet link comes to {email.trim()}.</>, steps: [inbox, <>The Google Meet link arrives by email before your session.</>, <>Join from that link at your time (below). See you there ✨</>] }
    : inPerson
    ? { line: <>I’ll confirm the place in South Jakarta with you on WhatsApp.</>, steps: [inbox, <>I’ll confirm the place in South Jakarta with you on WhatsApp.</>, <>We meet at your time (below). See you there ✨</>] }
    : byEmail
    ? { line: <>Then reply to my confirmation email with your {questions}, and your {answers} come{many ? '' : 's'} to {email.trim()}.</>, steps: [inbox, <>Reply to that email with your {questions}.</>, <>Your {answers} arrive{many ? '' : 's'} by email.</>] }
    : chat
    ? { line: <>Then send me your {questions} on WhatsApp, and I’ll answer you there.</>, steps: [inbox, <>Send me your {questions} on WhatsApp.</>, <>I’ll answer you there.</>] }
    : { line: <>Your reading then comes as a PDF on WhatsApp within 2 working days.</>, steps: [inbox, <>I’ll sit down with the cards for your year ahead.</>, <>Your reading arrives as a PDF on WhatsApp within <span className="font-semibold text-ink">2 working days</span>.</>] };

  // stepper: "Langkah 2 dari 4 · Jadwal" + a thin progress line
  const seq = scheduled ? [0, 1, 2, 3] : [0, 2, 3];
  const at = seq.indexOf(step);

  return (
    // above the pricelist card reveal (z-300) when opened from it — the card stays open
    // underneath, so its backdrop serves for both
    <div className={`fixed inset-0 ${seamless ? 'z-[310]' : 'z-[200]'} flex items-end sm:items-center justify-center`}>
      {/* backdrop — same as the pricelist card reveal (none of its own over a card) */}
      {/* a night wash laid over the page, the paper's grain showing through it (no screen blur) */}
      <div className="absolute inset-0" style={{ animation: 'tarotFade 0.3s ease' }} onClick={close}>
        {!seamless && (
          <>
            <div className="absolute inset-0 opacity-[0.8]" style={{ background: 'radial-gradient(110% 80% at 18% 0%, #3b2c70 0%, #221747 50%, #120c28 100%)' }} />
            <div className="absolute inset-0 bg-paper mix-blend-multiply opacity-40" />
          </>
        )}
      </div>

      <div
        className={`relative isolate w-full max-h-[92vh] animate-[fade-up_0.45s_cubic-bezier(0.22,1,0.36,1)] transition-[max-width] duration-300 ${turn ? 'pointer-events-none' : ''} ${step === 1 ? 'sm:max-w-xl md:max-w-2xl' : 'sm:max-w-md md:max-w-lg'}`}
        style={
          // over a card it never plays fade-up: it turns in / away instead
          turn === 'away' ? { transform: TURN_AWAY, animation: 'none', transition: 'none' }
          : turn === 'in' ? { transform: 'perspective(1600px) rotateY(0deg)', animation: 'none', transition: `transform ${TURN_MS + 60}ms cubic-bezier(0,0.55,0.45,1)` }
          : turn === 'out' ? { transform: TURN_AWAY, animation: 'none', transition: `transform ${TURN_MS}ms cubic-bezier(0.55,0,1,0.45)` }
          : seamless ? { animation: 'none' } : undefined
        }
      >
        {/* the sheet lies on the table: tight along its edge, a soft shadow under it */}
        <span aria-hidden className="pointer-events-none absolute -z-10 inset-[1px] rounded-[1.2rem] shadow-[0_1px_2px_rgba(20,12,38,0.5)]" />
        <span aria-hidden className="pointer-events-none absolute -z-10 inset-[4%_3%_-1%_3%] rounded-[1.4rem] bg-[rgba(10,6,24,0.5)] blur-[26px] translate-y-3" />
        {/* a sheet of the site's paper, its edge cut by hand */}
        <div className="relative max-h-[92vh] overflow-hidden bg-paper text-ink rounded-[1.1rem]" style={paperCut(23, 20, 28)}>

        {/* scroll only the content (data-lenis-prevent lets this scroll natively) */}
        <div className="relative max-h-[92vh] overflow-y-auto overscroll-contain" data-lenis-prevent>
        {/* header — on the same paper as the form: the title in ink, and the steps as a
            faint pencil line drawn over in purple as far as you've got */}
        <div className="sticky top-0 z-10 bg-paper">
          <div className="flex items-center justify-between gap-4 px-5 md:px-6 pt-4 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              {(step === 1 || step === 2 || step === 3) && (
                <button onClick={goBack} aria-label="Back" className="shrink-0 text-ink hover:text-moon transition-colors">
                  <PencilArrow dir="left" weight="semibold" className="w-5 h-5" />
                </button>
              )}
              {/* the last step speaks for itself: no title above it */}
              {step < 4 && <div className="letterpress font-serif font-semibold text-ink text-[1.2rem] md:text-[1.3rem] leading-tight truncate">
                {step === 0 ? t('Pilih layanan', 'Choose a service') : (service?.name ?? t('Booking Sesi', 'Book a Session'))}
              </div>}
            </div>
            <button onClick={close} aria-label="Close" className="shrink-0 text-ink/50 hover:text-ink transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>
          {step < 4 && (
            <div className="px-5 md:px-6 pb-2">
              <div className="letterpress text-[12px] text-ink/50">
                {t('Langkah', 'Step')} {at + 1} {t('dari', 'of')} {seq.length} · <span className="font-elegant italic text-[14px] text-moon">{stepLabels[step]}</span>
              </div>
              {/* a band painted across the sheet, filled in watercolour as far as you've
                  got: the whole strip laid in pale first, the steps done in the purple */}
              <PaintProgress value={(at + 1) / seq.length} className="mt-1.5" />
            </div>
          )}
        </div>

        <div className="relative px-5 md:px-6 py-5">
          {/* STEP 0 — service: rows with the card's mark + starting price */}
          {step === 0 && (
            <div>
            {error && errorNote(error)}
            <div className="-mx-2">
              {onSale.map((s, i) => {
                const look = SERVICE_LOOK[s.id];
                return (
                  <React.Fragment key={s.id}>
                  {i > 0 && <PencilRule weight="fine" className="text-ink/30" />}
                  <button
                    onClick={() => { setError(''); pickService(s); setPkg(null); setTime(null); setDate(undefined); setStep(s.scheduled ? 1 : 2); }}
                    className="group w-full flex items-center gap-4 text-left px-2 py-3.5"
                  >
                    {/* a drop of the card's colour, painted on */}
                    <span className="relative isolate shrink-0 grid place-items-center w-11 h-11" style={{ color: look?.accent || '#39234E' }}>
                      <PaintSwatch round />
                      <CelestialMark name={look?.mark || 'star'} className="w-5 text-cream" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="letterpress block font-serif font-semibold text-[1.05rem] text-ink group-hover:text-moon transition-colors leading-tight">{s.name}</span>
                      <span className="letterpress block mt-1 text-[13px] text-ink/55 leading-snug">{s.meta}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="letterpress block text-[11px] text-ink/45 leading-none">{(['usd', 'idr'] as const).some((c) => offersFor(prices, s.id, c).length > 1) ? t('mulai', 'from') : '\u00a0'}</span>
                      <span className="letterpress block mt-1 font-serif font-semibold text-ink leading-none">{fromPrice(s)}</span>
                    </span>
                    <PencilArrow weight="semibold" className="w-4 h-4 text-ink group-hover:text-moon group-hover:translate-x-0.5 transition-all" />
                  </button>
                  </React.Fragment>
                );
              })}
            </div>
            </div>
          )}

          {/* STEP 1 — date → duration → time */}
          {step === 1 && (
            <div>
              {langChips()}
              {error && errorNote(error)}

              {(inPerson || (live && isIndonesian)) && (
                <p className="letterpress mb-4 flex items-center gap-2 text-[13px] text-ink/60">
                  <CalendarDays className="w-4 h-4 shrink-0 text-moon" />
                  {inPerson
                    ? t('Sesi tatap muka hanya tersedia hari Jumat & Minggu.', 'In-person sessions are on Fridays and Sundays, in Jakarta time.')
                    : t('Sesi call tersedia hari Senin–Jumat.', 'Call sessions are available Monday–Friday.')}
                </p>
              )}
              {live && !isIndonesian && (
                <p className="letterpress mb-4 flex items-start gap-2 text-[13px] text-ink/60 leading-relaxed">
                  <CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-moon" />
                  <span>{awayZone ? <>The calendar and times are in your time zone ({awayZone}).</> : <>Calls run Monday–Friday, 11:00–20:00 Jakarta time (GMT+7).</>}</span>
                </p>
              )}
              <div className="md:grid md:grid-cols-2 md:gap-6 md:items-start">
                {/* 1. date */}
                <div>
                  <span className={label}>{t('Tanggal', 'Date')}</span>
                  <div className="booking-cal text-ink p-1 flex items-center justify-center">
                    <DayPicker
                      mode="single"
                      selected={date}
                      onSelect={(d) => { setDate(d); setTime(null); }}
                      disabled={ownClock
                        ? [{ before: new Date() }, (d: Date) => slotsOn(d).length === 0]
                        : service && DISABLED_DOWS[service.id]
                        ? [{ before: new Date() }, { dayOfWeek: DISABLED_DOWS[service.id] }]
                        : { before: new Date() }}
                      weekStartsOn={1}
                      components={{ Chevron: ({ orientation }) => <PencilArrow dir={orientation ?? 'right'} weight="medium" className="w-4 h-4 text-ink" /> }}
                    />
                  </div>
                </div>

                <div className="mt-5 md:mt-0">
                  {/* 2. duration — after the date, before the time */}
                  {needsPackage && (
                    <div className="mb-5" style={{ opacity: date ? 1 : 0.45, transition: 'opacity 300ms ease' }}>
                      <span className={label}>{t('Durasi', 'Duration')}</span>
                      {offerChips(() => setTime(null))}
                    </div>
                  )}

                  {/* 3. time */}
                  <span className={`${label} flex items-center gap-1.5`}><Clock className="w-3.5 h-3.5" /> {t('Jam', 'Time')}</span>
                  {!date ? (
                    <p className="letterpress text-sm text-ink/55 py-2">{t('Pilih tanggal dulu untuk melihat jam.', 'Pick a date to see available times.')}</p>
                  ) : !offer ? (
                    <p className="letterpress text-sm text-ink/55 py-2">{t('Pilih durasi dulu untuk melihat jam.', 'Choose a duration to see available times.')}</p>
                  ) : visibleSlots.length === 0 ? (
                    <p className="letterpress text-sm text-ink/55 py-2">{t('Slot hari ini sudah lewat. Silakan pilih tanggal lain ya.', 'No slots left today. Please pick another date.')}</p>
                  ) : (
                    <>
                    <div className="grid grid-cols-3 gap-x-3 gap-y-1.5">
                      {visibleSlots.map(({ iso, hhmm: slot }) => {
                        // Block this start if the session would run past closing time or overlaps a taken slot.
                        // the session plus what it needs round it (rest, or travel for a meetup)
                        const span = slotNeed(service?.id || '', slot, durationMin || 30);
                        const isTaken = addMinutes(slot, durationMin || 30) > CLOSING_TIME || span.some((x) => (taken[iso] || []).includes(x));
                        const chosen = time === slot && jkIso === iso;
                        return (
                          <button
                            key={iso + slot}
                            disabled={isTaken}
                            onClick={() => { setTime(slot); setSlotDay(iso); }}
                            aria-pressed={chosen}
                            className={`group/slot py-1.5 font-serif ${showLocal ? 'text-[14px]' : 'text-[15px]'} font-semibold transition-colors tabular-nums ${isTaken ? 'text-ink/25 line-through decoration-ink/30 cursor-not-allowed' : chosen ? 'text-moon' : 'text-ink/80 hover:text-moon'}`}
                          >
                            <span className="relative isolate inline-block px-3 py-1">
                              {!isTaken && (chosen
                                ? <InkLoop className="text-moon" />
                                : <PaintSwatch round className="text-moon opacity-0 transition-opacity duration-300 group-hover/slot:opacity-[0.12]" />)}
                              <span className="letterpress">{showLocal ? localClock(iso, slot) : slot}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {/* the chosen time, written out with its end */}
                    {time && (
                      <p className="letterpress mt-3 font-elegant italic text-[15px] text-ink/70 leading-snug">
                        {showLocal
                          ? <>Your session: <span className="not-italic font-serif font-semibold text-moon tabular-nums">{localRange(jkIso, time)}</span></>
                          : <>{t('Sesimu', 'Your session')}: <span className="not-italic font-serif font-semibold text-moon tabular-nums">{time} – {addMinutes(time, durationMin || 30)}</span></>}
                      </p>
                    )}
                    </>
                  )}
                </div>
              </div>

              {bottomBar(
                <button onClick={() => setStep(2)} disabled={!date || !time || !offer} className={primaryBtn}>
                  {swatch}
                  <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]">{t('Lanjut', 'Continue')} <PencilArrow press="inherit" weight="semibold" className="w-4 h-4" /></span>
                </button>
              )}
            </div>
          )}

          {/* STEP 2 — details */}
          {step === 2 && (
            <div>
              {error && errorNote(error)}
              {scheduled && date && (
                <p className="letterpress mb-5 flex items-center gap-2 text-[13px] text-ink/60">
                  <CalendarDays className="w-4 h-4 text-moon" />
                  {showLocal && time
                    ? <>{localRange(jkIso, time)}</>
                    : <>{fmtLongDate(jkIso, isIndonesian ? 'id' : 'en')} · {time && timeRange(time)}{offer ? ` · ${pkgName(offer)}` : ''}</>}
                </p>
              )}

              {!scheduled && langChips()}
              <div className="space-y-4">
                {needsPackage && !scheduled && (
                  <div>
                    <span className={label}>{t('Paket', 'Package')}</span>
                    {offerChips()}
                  </div>
                )}
                {chat && (
                  <div>
                    <span className={label}>{t('Jawaban dikirim lewat', 'Get your answers by')}</span>
                    <div className="grid grid-cols-2 gap-3.5">
                      {([['whatsapp', 'WhatsApp'], ['email', 'Email']] as const).map(([v, n]) => (
                        <button key={v} type="button" onClick={() => setAnswerBy(v)} className={chip(answerBy === v)} aria-pressed={answerBy === v}>
                          {chipInk(answerBy === v)}
                          <span className="letterpress font-serif font-semibold text-[15px] leading-snug">{n}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <label className="block">
                  <span className={label}>{t('Nama', 'Name')}</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} type="text" className={field} placeholder={t('Nama kamu', 'Your name')} />
                </label>
                <div>
                  <span className={label}>{t('Tanggal lahir', 'Date of birth')}</span>
                  {/* day / month / year — the month by name, so the order is never ambiguous */}
                  <div className="grid grid-cols-[4.5rem_1fr_5.5rem] gap-2">
                    <input value={dobDay} onChange={(e) => setDobDay(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" aria-label={t('Tanggal', 'Day')} placeholder={t('Tgl', 'Day')} className={`${field} text-center`} />
                    <div className="relative">
                      <select value={dobMonth} onChange={(e) => setDobMonth(e.target.value)} onKeyDown={typeMonth} aria-label={t('Bulan', 'Month')} className={`${field} appearance-none pr-6 ${dobMonth ? '' : 'text-ink/35'}`}>
                        <option value="">{t('Bulan', 'Month')}</option>
                        {(isIndonesian ? MONTHS_ID : MONTHS_EN).map((m, i) => <option key={m} value={String(i + 1)} className="text-ink">{m}</option>)}
                      </select>
                      <PencilArrow dir="down" className={`pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${dobMonth ? 'text-ink' : 'text-ink/35'}`} />
                    </div>
                    <input value={dobYear} onChange={(e) => setDobYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" aria-label={t('Tahun', 'Year')} placeholder={t('Tahun', 'Year')} className={`${field} text-center`} />
                  </div>
                  {dobDay && dobMonth && dobYear.length === 4 && !dob && (
                    <span className="letterpress block mt-1.5 text-xs text-ink/70">
                      {new Date(Number(dobYear), Number(dobMonth) - 1, Number(dobDay) || 1) > new Date()
                        ? t('Tanggal itu belum terjadi. Cek lagi tahunnya ya.', 'That date is in the future. Please check the year.')
                        : isUnder18(Number(dobYear), Number(dobMonth), Number(dobDay)) && new Date(Number(dobYear), Number(dobMonth) - 1, Number(dobDay)).getDate() === Number(dobDay)
                        ? t('Maaf, booking hanya untuk usia 18 tahun ke atas.', 'Sorry, bookings are only for ages 18 and over.')
                        : t('Tanggal lahir tidak valid.', 'That date isn’t valid.')}
                    </span>
                  )}
                </div>
                {idr ? (
                  <label className="block">
                    <span className={label}>WhatsApp</span>
                    <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value.replace(/[^\d+\s-]/g, ''))} type="tel" inputMode="tel" className={field} placeholder={t('cth. 0812 3456 7890', 'e.g. 0812 3456 7890')} />
                    {whatsapp.trim() !== '' && !whatsappValid && (
                      <span className="letterpress block mt-1.5 text-xs text-ink/70">{t('Masukkan nomor telepon yang valid (min. 8 angka).', 'Enter a valid phone number (at least 8 digits).')}</span>
                    )}
                  </label>
                ) : (
                  <div>
                    <span className={label}>WhatsApp</span>
                    {/* country code first, then the number without it */}
                    <div className="grid grid-cols-[5.5rem_1fr] gap-2">
                      <div className="relative">
                        <select value={waCountry} onChange={(e) => setWaCountry(e.target.value)} aria-label="Country code" className={`${field} appearance-none pr-6 !text-transparent`}>
                          <option value="" className="text-ink">Code</option>
                          {COUNTRY_CODES.map(([iso, n, dial]) => <option key={iso} value={iso} className="text-ink">{n} (+{dial})</option>)}
                        </select>
                        {/* the closed picker shows just the code; the list shows the countries */}
                        <span aria-hidden className={`letterpress pointer-events-none absolute inset-0 px-1 pt-2 pb-2.5 font-elegant text-[17px] ${waCountry ? 'text-ink' : 'text-ink/30'}`}>
                          {waCountry ? `+${COUNTRY_CODES.find(([c]) => c === waCountry)?.[2]}` : 'Code'}
                        </span>
                        <PencilArrow dir="down" className={`pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${waCountry ? 'text-ink' : 'text-ink/35'}`} />
                      </div>
                      <input value={whatsapp} onChange={(e) => {
                        // typed with its code ("+44 7700…"): the picker follows and the box keeps the rest
                        const v = e.target.value.replace(/[^\d\s+-]/g, '');
                        const split = splitTypedCode(v, waCountry);
                        if (split) { setWaCountry(split.iso); setWhatsapp(split.rest); } else setWhatsapp(v.startsWith('+') ? v : v.replace(/\+/g, ''));
                      }} type="tel" inputMode="tel" aria-label="WhatsApp number" className={field} placeholder="e.g. 7700 900123" />
                    </div>
                    {whatsapp.trim() !== '' && !whatsappValid && (
                      <span className="letterpress block mt-1.5 text-xs text-ink/70">{waCountry ? 'Enter a valid phone number.' : 'Pick your country code first.'}</span>
                    )}
                  </div>
                )}
                <label className="block">
                  <span className={label}>Email <span className="text-ink/40 font-normal">{byEmail ? t('(jawaban dikirim ke sini)', '(your answers come here)') : invited ? t('(untuk undangan kalender)', '(for your calendar invite)') : emailNeeded ? '(for your confirmation)' : t('(opsional)', '(optional)')}</span></span>
                  <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" className={field} placeholder={t('nama@email.com', 'you@email.com')} />
                  {!emailValid && email.trim() !== '' && (
                    <span className="letterpress block mt-1.5 text-xs text-ink/70">{t('Format email tidak valid (cth. nama@email.com).', 'Invalid email format (e.g. name@email.com).')}</span>
                  )}
                </label>
                {/* no question field: it's asked on WhatsApp, by email, or in the session */}
              </div>

              {bottomBar(
                <button onClick={() => setStep(3)} disabled={!detailsValid} className={primaryBtn}>
                  {swatch}
                  <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]">{t('Lanjut', 'Continue')} <PencilArrow press="inherit" weight="semibold" className="w-4 h-4" /></span>
                </button>
              )}
            </div>
          )}

          {/* STEP 3 — review: one summary list, payment tabs, one line of terms */}
          {step === 3 && (
            <div>
              {error && !payInForm && errorNote(error)}

              <h3 className="letterpress font-serif font-semibold text-ink text-lg">{t('Ringkasan', 'Summary')}</h3>
              <div className="mt-2">
                {row(t('Layanan', 'Service'), serviceLine())}
                {chat && row(t('Jawaban lewat', 'Answers by'), byEmail ? 'Email' : 'WhatsApp')}
                {row('Reading in', idr ? 'Indonesian' : 'English')}
                {scheduleRows()}
                {row(t('Nama', 'Name'), name)}
                {row(t('Tanggal lahir', 'Date of birth'), fmtLongDate(dob, isIndonesian ? 'id' : 'en'))}
                {row('WhatsApp', waNumber)}
                {email.trim() && row('Email', email)}
                {question.trim() && row(t('Pertanyaan', 'Question'), question.trim())}
                {rule}
              </div>

              {midtransHere && (
                <div className="mt-6">
                  <h3 className="letterpress font-serif font-semibold text-ink text-lg mb-1">Pembayaran</h3>
                  <p className="letterpress text-[13px] text-ink/60 leading-relaxed">
                    {payWait
                      ? <>Menunggu pembayaranmu masuk… {xdConfig?.enabled ? 'Selesaikan pembayaran di tab yang baru terbuka, lalu kembali ke sini.' : 'Kalau sudah bayar, tunggu sebentar di sini.'} {scheduled ? 'Jadwalmu kami tahan selama 1 jam.' : ''}</>
                      : <>Bayar {totalPrice} lewat QRIS, e-wallet (GoPay, ShopeePay, dll.), atau transfer bank. Booking-mu langsung tercatat begitu pembayaran masuk.</>}
                  </p>
                </div>
              )}

              {idr && !midtransHere && (
                <div className="mt-6">
                  <h3 className="letterpress font-serif font-semibold text-ink text-lg mb-3">{t('Pembayaran', 'Payment')}</h3>
                  {paymentPanel()}
                  <p className="letterpress mt-4 text-[13px] text-ink/60 leading-relaxed">
                    {invited && t(`Undangan kalender${service?.id === 'meetup' ? '' : ' dan link Google Meet'} dikirim ke email-mu setelah pembayaran kami terima. `, '')}{t('Setelah konfirmasi, kirim bukti pembayaran via WhatsApp. Tanpa pembayaran, booking otomatis dibatalkan.', 'After confirming, send your payment proof via WhatsApp. Without payment, the booking is cancelled automatically.')}
                  </p>
                </div>
              )}

              {payInForm && service ? (
                <div className="mt-6">
                  <h3 className="letterpress font-serif font-semibold text-ink text-lg mb-1">Payment</h3>
                  <p className="letterpress mb-4 text-[13px] text-ink/60 leading-relaxed">
                    Pay {totalPrice} with PayPal or a card. {scheduled ? 'Your time is held while you pay and booked once the payment goes through.' : 'Your booking is made once the payment goes through.'} {afterPaid.line}
                  </p>
                  {error && errorNote(error)}
                  <PayPalButtons config={ppConfig!} input={bookingInput(service)} onStart={() => setError('')} onPaid={paidWithPayPal} onError={payPalFailed} onIssue={(r) => trackPaymentIssue(r, 'PayPal', 'Global')} />
                </div>
              ) : !idr && (
                <p className="letterpress mt-6 text-[13px] text-ink/60 leading-relaxed">
                  {scheduled ? 'This holds your time. ' : ''}I’ll message you on WhatsApp to arrange the payment of {totalPrice}; your booking is confirmed once it’s paid. {afterPaid.line}
                </p>
              )}

              {payInForm ? bottomBar(null) : midtransHere ? bottomBar(
                <button onClick={payMidtrans} disabled={submitting} className={primaryBtn}>
                  {swatch}
                  <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]">{submitting ? 'Membuka pembayaran…' : payWait ? 'Lanjutkan pembayaran' : `Bayar ${totalPrice}`}</span>
                </button>
              ) : bottomBar(
                <button onClick={submit} disabled={submitting || !offer} className={primaryBtn}>
                  {swatch}
                  <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]">{submitting ? t('Menyimpan…', 'Booking…') : t('Konfirmasi', scheduled ? 'Hold my time' : 'Confirm booking')}</span>
                </button>
              )}
            </div>
          )}

          {/* STEP 4 — done */}
          {step === 4 && (
            <div className="text-center py-4">
              {/* a global booking reaching here isn't paid yet (a live session paid on
                  WhatsApp): no tick, no "booked", just the step that's left */}
              {(idr || paidHere) && (
              <div className="relative isolate mx-auto w-14 h-14 grid place-items-center text-moon mb-4">
                <PaintSwatch round className="opacity-[0.16]" />
                <Check className="w-8 h-8" strokeWidth={1.9} />
              </div>
              )}
              <h3 className="letterpress-lg font-serif font-semibold text-2xl text-ink">{paidHere ? t('Booking terkonfirmasi!', `Thank you, ${name || 'friend'} ✨`) : t('Booking diterima!', idr ? 'Booking received!' : 'One last step')}</h3>
              <p className="letterpress mt-2 text-ink/65 leading-relaxed max-w-sm mx-auto text-[15px]">
                {paidHere && !idr
                  ? <>Your {scheduled ? 'session' : 'reading'} is booked. Here’s what happens next.</>
                  : paidHere
                  ? <>Terima kasih, {name || 'kamu'}! Pembayaranmu sudah masuk.<br />{scheduled ? 'Sampai ketemu di sesi nanti ✨' : 'Sampai ngobrol nanti ✨'}</>
                  : isIndonesian
                  ? <>Terima kasih, {name || 'kamu'}. Aku akan menghubungimu via WhatsApp ({whatsapp}) untuk konfirmasi.{invited && <><br />Undangan kalender{service?.id === 'meetup' ? '' : ' & link Google Meet'} dikirim ke {email.trim()} setelah pembayaranmu masuk.</>}{byEmail && <><br />Jawabannya dikirim ke {email.trim()}.</>}</>
                  : <>Thank you, {name || 'friend'}. {idr
                    ? <>Send me your payment proof on WhatsApp and I’ll confirm your booking there. {byEmail ? <>Send your {questions} there too: your {answers} come{many ? '' : 's'} to {email.trim()}.</> : afterPaid.line}</>
                    : <>{scheduled ? 'Your time is held: message' : 'Message'} me on WhatsApp to pay. Your booking is confirmed once it’s paid. {afterPaid.line}</>}</>}
              </p>

              {/* paid from abroad: what happens next, one short step at a time */}
              {paidHere && !idr && (
                <div className="mt-6 text-left">
                  <ol className="space-y-3.5">
                    {afterPaid.steps.map((txt, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <span className="relative isolate shrink-0 w-7 h-7 grid place-items-center font-serif font-semibold text-[14px] text-moon">
                          <PaintSwatch round className="opacity-[0.16]" />{i + 1}
                        </span>
                        <span className="letterpress text-[15px] leading-snug text-ink/75 pt-[3px]">{txt}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="mt-5 text-left">
                {bookedRef && row(t('Kode booking', 'Booking code'), <span className="tracking-[0.06em] tabular-nums select-all">{bookedRef}</span>)}
                {row(t('Layanan', 'Service'), serviceLine())}
                {scheduleRows()}
                {rule}
                <div className="flex items-center justify-between gap-4 py-3">
                  <span className="letterpress text-sm font-medium text-ink">Total</span>
                  <span className="letterpress font-serif font-semibold text-lg text-ink">{totalPrice || '—'}</span>
                </div>
                {rule}
              </div>

              {paidHere && (
                <div className="mt-6 flex flex-col items-center gap-2">
                  {idr ? <>
                  <a href={waPaidLink} target="_blank" rel="noopener noreferrer" onClick={() => trackWhatsApp('after_paid', 'ID')} className={`${primaryBtn} px-8 py-3`}>
                    {swatch}
                    <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]"><span className="inline-flex items-center gap-2"><FaWhatsapp size={18} /> Hubungi via WhatsApp</span></span>
                  </a>
                  <span className="letterpress text-[13px] text-ink/50">Ada yang perlu ditanyakan? Chat aja.</span>
                  </> : <>
                  <button onClick={close} className={`${primaryBtn} px-8 py-3`}>
                    {swatch}
                    <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]">Done</span>
                  </button>
                  {/* the confirmation didn't come, or anything to ask: an email to Mayanov, with the booking filled in */}
                  <span className="letterpress mt-2 text-[13px] text-ink/50">No confirmation email, or a question?</span>
                  <a href={contactMail} onClick={() => trackEvent('contact_email', { market: 'Global', placement: 'booked' })}
                    className="group/mail relative isolate inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-medium text-ink/80 hover:text-ink transition-colors">
                    <PencilFrame className="text-ink/30 group-hover/mail:text-ink/55 transition-colors" />
                    <Mail className="w-4 h-4 text-moon" strokeWidth={1.8} /> Email me
                  </a>
                  </>}
                </div>
              )}

              {!paidHere && <>
              {idr && showPay && <div className="mt-5 text-left">{paymentPanel()}</div>}

              <p className="letterpress mt-5 text-[13px] text-ink/60 max-w-sm mx-auto leading-relaxed">
                {t('Kirim bukti pembayaran via WhatsApp. Tanpa pembayaran, booking otomatis dibatalkan.', idr ? 'Send your payment proof on WhatsApp. Without payment, the booking is cancelled.' : 'Without payment within 1 hour, the booking is cancelled automatically.')}
              </p>

              <div className="mt-5 flex flex-col items-center gap-3">
                <a href={waLink} target="_blank" rel="noopener noreferrer" onClick={() => trackWhatsApp('payment_proof', market)} className={`${primaryBtn} px-8 py-3`}>
                  {swatch}
                  <span className="print-text inline-flex items-center gap-[inherit] py-[0.2em] -my-[0.2em]"><span className="inline-flex items-center gap-2"><FaWhatsapp size={18} /> {t('Kirim Bukti Pembayaran', idr ? 'Send Payment Proof' : 'Arrange Payment')}</span></span>
                </a>
                {idr && (
                  <button onClick={() => setShowPay((v) => !v)} className="letterpress text-sm font-medium text-ink/70 hover:text-ink underline underline-offset-4 transition-colors">
                    {showPay ? t('Sembunyikan detail pembayaran', 'Hide payment details') : t('Lihat detail pembayaran', 'View payment details')}
                  </button>
                )}
              </div>
              </>}
            </div>
          )}
        </div>
        </div>
        </div>
      </div>

    </div>
  );
};

export default BookingModal;
