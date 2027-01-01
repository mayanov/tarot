// Booking data layer — talks to the Express API (real, shared, server-side store).
//
// In dev, Vite proxies /api → http://localhost:3001. In production set
// VITE_API_BASE to your deployed API origin (e.g. https://mayanov-tarot.onrender.com).
// If the API is unreachable it falls back to localStorage so the UI still works,
// but those bookings are local-only (a console warning is logged).

import type { SERVICE_IDS, STATUSES, PAYMENT_STATUSES, CURRENCIES, MARKETS, SOURCES, CANCEL_REASONS } from '../shared/bookingFields.js';

// The coded fields' values (one list, shared/bookingFields.js; the server refuses others)
export type ServiceId = (typeof SERVICE_IDS)[number];
export type BookingStatus = (typeof STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type Currency = (typeof CURRENCIES)[number];
export type Market = (typeof MARKETS)[number];
export type Source = (typeof SOURCES)[number];
export type CancelReason = (typeof CANCEL_REASONS)[number];

export interface BookingInput {
  serviceId: string; // a ServiceId
  serviceName: string;
  date: string; // 'YYYY-MM-DD'
  time: string; // 'HH:mm'
  durationMin: number; // session length in minutes (drives slot blocking)
  name: string;
  dob: string; // date of birth 'YYYY-MM-DD'
  contact: string;
  question: string;
  market: Market;
  answerBy?: AnswerBy; // a chat: where the customer wants the answer (none: WhatsApp)
}
export type AnswerBy = 'whatsapp' | 'email';

/** what the booking form sends: the package picked (shared/prices.js offers) and the price it
 *  was shown at; the server works out the service, its name, its length and the amount */
export interface OrderInput extends BookingInput { offer: string; shownPrice: number }

// The 15-min grid slots a booking occupies, from its start time and duration (one that
// starts between two holds the quarter hour it starts in), as server/bookingStore.js counts.
export const slotSpan = (start: string, durationMin: number): string[] => {
  if (!start) return [];
  const [h, m] = start.split(':').map(Number);
  const base = h * 60 + m;
  const dur = durationMin && durationMin > 0 ? durationMin : 30;
  const out: string[] = [];
  for (let t = Math.floor(base / 15) * 15; t < base + dur; t += 15) {
    out.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  }
  return out;
};

// What a session needs free around it, as the server counts it (server/bookingStore.js):
// 15 min rest after a call; travel 1 h before and 30 min after a meetup or an event.
export const slotNeed = (serviceId: string, start: string, durationMin: number): string[] => {
  const dur = durationMin && durationMin > 0 ? durationMin : 30;
  if (serviceId === 'meetup' || serviceId === 'event') {
    const [h, m] = start.split(':').map(Number);
    const from = Math.max(0, h * 60 + m - 60);
    return slotSpan(`${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')}`, (h * 60 + m - from) + dur + 30);
  }
  return slotSpan(start, dur + (serviceId === 'call' ? 15 : 0));
};

export interface Booking extends BookingInput {
  serviceId: ServiceId;
  id: string;
  ref?: string; // stable, opaque public reference (e.g. "MYV-3F9A2C7B1D")
  createdAt: string;
  status: BookingStatus;
  gcalEventId?: string;
  /** the booking's calendar entry is one Mayanov made herself (linked, not created by the site) */
  gcalLinked?: boolean;
  price?: string; // explicit price token for manual orders (e.g. "Rp 300000", "$20")
  amount?: number | null; // the price as a number (whole rupiah, or dollars with cents), with…
  currency?: Currency | null; // …its currency (older bookings: worked out from `price`)
  source?: Source; // 'manual': added in the admin (e.g. WhatsApp); 'import': the old tracker; none: the website
  importBatch?: string; // an order brought in from the old tracker (source 'import'): which import
  paymentStatus?: PaymentStatus; // reporting: whether the order has been paid
  tip?: number; // a tip on top of the price, in the booking's currency (the old tracker's tips)
  bundleSize?: number; // a Call bundle: how many calls it holds (11)
  bundleRef?: string; // a call used from a Call bundle: that bundle's booking id…
  bundleCall?: number; // …and which of its calls this was (1–11)
  amountDue?: number | string; // what a paid-online booking cost (Midtrans: rupiah; PayPal: "45.00" dollars)
  waConfirmSentAt?: string; // when the dashboard's WhatsApp confirmation was sent
  waPayAskSentAt?: string;  // when the dashboard's WhatsApp payment request was sent
  paymentMethod?: string; // how it was paid online: 'PayPal', 'Midtrans · qris', …
  paidEmailSentAt?: string; // when the customer was emailed that their payment came through
  inviteOnPay?: boolean; // its calendar invite goes out once it's marked paid
  gcalStale?: boolean | null; // moved here, but its Google Calendar entry still shows the old time
  doneAt?: string | null; // when it was marked done (a reading sent, a session held)
  paidAt?: string; // when it was first marked paid (an order's delivery clock starts there)
  cancelReason?: CancelReason | null; // 'unpaid': not paid within the hour
  autoDoneAt?: string | null; // a session marked done by itself, 30 min after it ended
  extraFor?: string; // (before Dec 2026) extra time on a session (its ref): a record of its own
  extraMinutes?: number;
  extras?: { minutes: number; amount: number; paid: boolean; at: string; by?: string }[]; // extra time added to this order
  owed?: number; // an order paid already: its extra time not paid yet (in the order's currency)
  holdOnly?: boolean; // a slot held while it's paid for online, not a booking yet
  holdUntil?: string | null; // when an unpaid one is let go
  adminNote?: string; // a private note only the dashboard shows
  eventDate?: string; // an event: the day of the event ('YYYY-MM-DD'; not a session date)
  deposit?: { amount: number; paidAt: string } | null; // an event: the DP paid ahead, the rest (pelunasan) due
  qDone?: { asked: string | null; at: string }[]; // a chat bundle: each question answered (shared/chatBundle.js)
  qAskedAt?: string | null; // a chat bundle: when the question waiting now was asked (after the first)
  newYearReading?: NewYearReading | null; // a New Year Reading's draft, written in the admin's reading maker
}

/** a New Year Reading's draft, kept on its booking: the name for the cover, the 8 points and
 *  the 8 written paragraphs (the cards photo is kept apart: saveNewYearPhoto; the PDF is never saved) */
export interface NewYearReading { name: string; points: string[]; texts: string[]; updatedAt: string; sentAt?: string }

// Admin — save a New Year Reading's draft on its booking (only that field changes); `sent`
// also notes when it was sent. `keepalive`: still goes out while the page is being left.
export async function saveNewYearReading(
  id: string, r: { name: string; points: string[]; texts: string[]; sent?: boolean }, token?: string, keepalive = false,
): Promise<NewYearReading> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/new-year-reading`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    keepalive,
    body: JSON.stringify(r),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return (await res.json()).newYearReading;
}

// Admin — a New Year Reading's cards photo (a small JPEG, base64, made by compressPhoto in
// the reading maker), kept apart from the booking so a sent reading can be drawn again
const photoUrl = (id: string) => `${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/new-year-photo`;
const authHeaders = (token?: string) => (token ? { Authorization: `Bearer ${token}` } : {});
export async function saveNewYearPhoto(id: string, data: string, token?: string): Promise<void> {
  const res = await fetch(photoUrl(id), {
    method: 'PUT', credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ data }),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
}
/** the photo's base64 JPEG, or null when none was saved */
export async function getNewYearPhoto(id: string, token?: string): Promise<string | null> {
  const res = await fetch(photoUrl(id), { credentials: 'include', headers: authHeaders(token) });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return (await res.json()).photo?.data || null;
}
export async function deleteNewYearPhoto(id: string, token?: string): Promise<void> {
  const res = await fetch(photoUrl(id), { method: 'DELETE', credentials: 'include', headers: authHeaders(token) });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
}

// Admin — change a booking's status (the same call Orders' Mark done / Mark as sent makes)
export async function setBookingStatus(id: string, status: BookingStatus, token?: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
}

// Admin — fix a booking's details after it's saved (only the fields given change).
export async function updateBookingDetails(
  id: string, fields: { name?: string; contact?: string; amount?: number; adminNote?: string; dob?: string; question?: string; serviceId?: ServiceId; serviceName?: string; unschedule?: boolean; eventDate?: string; time?: string; durationMin?: number }, token?: string,
): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/details`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify(fields),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

// Admin — a booking's change history, oldest first (GET /api/admin/bookings/:id/history).
export interface HistoryEntry {
  at: string;
  by: string; // an admin's email, or 'system' | 'calendar' | 'customer'
  action: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}
export async function getBookingHistory(id: string, token?: string): Promise<HistoryEntry[]> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/history`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return (await res.json()).history || [];
}

// Admin — manually record an order (e.g. taken over WhatsApp) so it appears in
// the schedule, customer list and revenue report.
export interface ManualBookingInput {
  serviceId: string;
  serviceName: string;
  name: string;
  contact: string;
  question?: string;
  amount: number;
  currency: 'IDR' | 'USD';
  orderDate: string; // 'YYYY-MM-DD' — the day the order came in (drives revenue date)
  status: 'pending' | 'confirmed' | 'done';
  paymentStatus?: 'unpaid' | 'paid';
  // Optional: schedule an actual session on the calendar.
  date?: string;
  time?: string;
  durationMin?: number;
  /** an entry already on her Google Calendar that becomes this booking's entry */
  linkEventId?: string;
  /** an event: its day, and the DP already paid (the rest is due) */
  eventDate?: string;
  deposit?: number;
}

export async function createManualBooking(input: ManualBookingInput, token?: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error === 'LINKED' ? 'LINKED' : 'SLOT_TAKEN');
  }
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

// Admin — a call or meetup ran longer: `units` of its add-on (call 15 min, meetup 1 h).
// `keepTime`: only the money is recorded (the time after it is booked).
/** a call or meetup that ran longer: `minutes` more, at `amount` rupiah */
export async function addExtraTime(id: string, extra: { minutes: number; amount: number; paid: boolean; keepTime: boolean }, token?: string): Promise<{ session: Booking }> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/extra`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify(extra),
  });
  if (res.status === 409) throw new Error('SLOT_TAKEN');
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

/** the extra time an order still owed is paid now */
export async function payExtraTime(id: string, token?: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/extra/paid`, {
    method: 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

// Admin — mark an order paid / unpaid (used by the Sales report).
export async function updatePaymentStatus(id: string, paymentStatus: 'unpaid' | 'paid', token?: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify({ paymentStatus }),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

/** an event's payment came in: added to what's paid so far (short of the price: a DP; reaching it: paid) */
export async function recordPayment(id: string, amount: number, token?: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/record-payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify({ amount }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error || `HTTP_${res.status}`);
  }
  return await res.json();
}

// Every quarter hour a session can start, 11:00 to 19:30. Not all are offered: offeredTimes.
export const SLOT_TIMES = Array.from({ length: 35 }, (_, i) => {
  const m = 11 * 60 + i * 15;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
});

// Sessions may run past the last start time, but must end by closing time.
export const CLOSING_TIME = '20:00';

/** The start times to show on a day, given its taken quarter hours: every half hour (free or
 *  not), plus the quarter right after a booking and its rest (11:00–11:30 booked: 11:45 too),
 *  so the next call can follow a 15 min break. A meetup keeps to the half hours. */
export const offeredTimes = (serviceId: string, durationMin: number, taken: Iterable<string>): { time: string; free: boolean }[] => {
  const held = new Set(taken);
  const close = Number(CLOSING_TIME.slice(0, 2)) * 60 + Number(CLOSING_TIME.slice(3));
  return SLOT_TIMES.map((time, i) => {
    const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    return {
      time,
      free: start + durationMin <= close && !slotNeed(serviceId, time, durationMin).some((x) => held.has(x)),
      halfHour: start % 30 === 0,
      followsOn: serviceId !== 'meetup' && i > 0 && held.has(SLOT_TIMES[i - 1]),
    };
  }).filter((x) => x.halfHour || (x.followsOn && x.free)).map(({ time, free }) => ({ time, free }));
};

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';

// ---- localStorage fallback (only used if the API is unreachable) ----
const STORAGE_KEY = 'mayanov_bookings';
const readLocal = (): Booking[] => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
};
const writeLocal = (b: Booking[]) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(b)); } catch { /* ignore */ }
};

export async function getTakenSlots(date: string): Promise<string[]> {
  try {
    const res = await fetch(`${API_BASE}/api/availability?date=${encodeURIComponent(date)}`);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return Array.isArray(data.taken) ? data.taken : [];
  } catch (e) {
    console.warn('[booking] availability API unavailable, using local fallback', e);
    return [...new Set(
      readLocal().filter((b) => b.date === date && b.status !== 'cancelled')
        .flatMap((b) => slotSpan(b.time, b.durationMin)),
    )];
  }
}

/** Saves a booking. Throws SLOT_TAKEN, NOT_SOLD, PRICE_CHANGED, EMAIL_REQUIRED, SAVE_FAILED (the server said no)
 *  or NETWORK: a booking the server didn't keep is never shown as booked. */
export async function createBooking(input: OrderInput): Promise<Booking> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch (e) {
    // only local development without the API keeps it in this browser instead
    if (!import.meta.env.DEV) throw new Error('NETWORK');
    console.warn('[booking] create API unavailable, using local fallback', e);
    return createLocal(input);
  }
  if (res.status === 409) throw new Error((await res.json().catch(() => ({}))).error || 'SLOT_TAKEN');
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error === 'EMAIL_REQUIRED' ? 'EMAIL_REQUIRED' : 'SAVE_FAILED');
  }
  return await res.json();
}

function createLocal(input: BookingInput): Booking {
  const all = readLocal();
  const takenSet = new Set(
    all.filter((b) => b.date === input.date && b.status !== 'cancelled')
      .flatMap((b) => slotSpan(b.time, b.durationMin)),
  );
  if (input.date && input.time && slotSpan(input.time, input.durationMin).some((s) => takenSet.has(s))) {
    throw new Error('SLOT_TAKEN');
  }
  const booking: Booking = {
    ...input,
    serviceId: input.serviceId as ServiceId,
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `bk_${Date.now()}`,
    createdAt: new Date().toISOString(),
    status: 'confirmed',
  };
  all.push(booking);
  writeLocal(all);
  return booking;
}

// Admin — requires the admin JWT (same token the dashboard uses).
/** the day `n` days ago in Jakarta, 'YYYY-MM-DD' (what a screen loads from) */
export const daysAgoISO = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

// The admin keeps its own copy of the bookings (in this browser, until signing out) and asks
// the server only what changed since (GET /api/admin/bookings/changes): a few documents read
// per screen instead of every booking, which the database's free daily reads can't afford
// once the old tracker's 2,000+ orders are in. Screens ask at the same time share one ask.
const CACHE_KEY = 'mt:bookings:v1';
type Copy = { asOf: string; rows: Booking[]; savedAt?: number };
let copy: Copy | null = null;
let asking: Promise<Booking[]> | null = null;
// (the saved copy is read again only when another tab saved a newer one: its time is kept apart)
const AT_KEY = 'mt:bookings:at';
const readCopy = (): Copy | null => {
  try {
    const at = Number(localStorage.getItem(AT_KEY) || 0);
    if (!copy || at > (copy.savedAt || 0)) {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c?.asOf && Array.isArray(c.rows)) copy = c;
    }
  } catch { /* none */ }
  return copy;
};
const keepCopy = (c: Copy) => {
  copy = c;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); localStorage.setItem(AT_KEY, String(c.savedAt || 0)); }
  catch { /* too big for this browser: kept until the page closes */ }
};
/** forgets the admin's copy of the bookings (signing out) */
export function clearBookingsCopy() {
  copy = null;
  try { localStorage.removeItem(CACHE_KEY); localStorage.removeItem(AT_KEY); } catch { /* ignore */ }
}

async function freshBookings(token?: string): Promise<Booking[]> {
  const had = readCopy();
  const res = await fetch(`${API_BASE}/api/admin/bookings/changes${had ? `?after=${encodeURIComponent(had.asOf)}` : ''}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const r: { asOf: string; reset: boolean; bookings?: Booking[]; changed?: Booking[]; deleted?: string[] } = await res.json();
  let rows: Booking[];
  if (r.reset || !had) rows = r.bookings || [];
  else {
    const byId = new Map(had.rows.map((b) => [b.id, b]));
    (r.deleted || []).forEach((id) => byId.delete(id));
    (r.changed || []).forEach((b) => byId.set(b.id, b));
    rows = [...byId.values()];
  }
  rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  keepCopy({ asOf: r.asOf, rows, savedAt: Date.now() });
  return rows;
}

/** the bookings; with `since` ('YYYY-MM-DD') only those made, paid or with a session from
 *  that day on, plus anything still open or unpaid (without it: all of them) */
export async function getAllBookings(token?: string, opts: { since?: string; maxAgeMs?: number } = {}): Promise<Booking[]> {
  // (`maxAgeMs`: a copy another admin tab got that recently will do: one asks, all of them use it)
  let all: Booking[];
  const had = readCopy();
  if (opts.maxAgeMs && had?.savedAt && Date.now() - had.savedAt < opts.maxAgeMs) all = had.rows;
  else {
    if (!asking) asking = freshBookings(token).finally(() => { asking = null; });
    all = await asking;
  }
  syncInBackground(token);
  // bookings being paid for show as pending/unpaid, and as cancelled if never paid; a
  // payment window the customer closed (they usually just try again) is left out
  let list = all.filter((b) => !(b.holdOnly && b.status === 'cancelled' && b.cancelReason !== 'unpaid'));
  const since = opts.since;
  if (since) {
    // the same as the server's getBookingsSince (the old tracker's rows are all finished)
    const live = (b: Booking) => b.source !== 'import' && (b.status === 'pending' || b.status === 'confirmed'
      || (b.paymentStatus !== 'paid' && b.status !== 'cancelled'));
    const recent = (b: Booking) => (b.createdAt || '') >= since || (b.date || '') >= since || (b.eventDate || '') >= since || (b.paidAt || '') >= since;
    list = list.filter((b) => recent(b) || live(b));
  }
  // (a copy for each screen: they may change what they're given)
  return list.map((b) => ({ ...b }));
}

/** fired on window when the background sync changed bookings: the open screen loads them again */
export const BOOKINGS_CHANGED = 'mt:bookings-changed';
/** the database's free reads used today (about), from the housekeeping; null until known */
export let dbReads: { used: number; limit: number } | null = null;
export const READS_CHANGED = 'mt:reads-changed';
// The server's housekeeping (Google Calendar changes read back, unpaid bookings past their
// hour cancelled, missed emails sent) runs after the list has loaded rather than before it,
// at most once a minute from this tab.
let lastSync = 0;
function syncInBackground(token?: string) {
  // (not from a tab in the background: the one on screen does it)
  if (Date.now() - lastSync < 60_000 || (typeof document !== 'undefined' && document.hidden)) return;
  lastSync = Date.now();
  fetch(`${API_BASE}/api/admin/sync`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (typeof d?.reads === 'number') { dbReads = { used: d.reads, limit: d.readsLimit || 50_000 }; window.dispatchEvent(new Event(READS_CHANGED)); }
      if (d?.changed > 0) window.dispatchEvent(new Event(BOOKINGS_CHANGED));
    })
    .catch(() => { /* the next load tries again */ });
}

// Admin — move a booking to a new date/time (drag-and-drop reschedule).
export async function rescheduleBooking(
  id: string, date: string, time: string, durationMin: number | undefined, token?: string,
): Promise<Booking> {
  const res = await fetch(`${API_BASE}/api/admin/bookings/${encodeURIComponent(id)}/reschedule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    body: JSON.stringify({ date, time, durationMin }),
  });
  if (res.status === 409) throw new Error('SLOT_TAKEN');
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return await res.json();
}

export interface CalEvent {
  id: string;
  title: string;
  allDay: boolean;
  busy: boolean;
  date: string;
  time?: string;
  endDate?: string;
  endTime?: string;
}

// Admin — the owner's Google Calendar events between two dates (inclusive).
export async function getCalendarEvents(start: string, end: string, token?: string): Promise<CalEvent[]> {
  const res = await fetch(`${API_BASE}/api/admin/calendar/events?start=${start}&end=${end}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return (await res.json()).events || [];
}

