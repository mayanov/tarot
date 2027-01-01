// Server-side booking store.
//
// Uses Firestore when FIREBASE_SERVICE_ACCOUNT is set (durable, cloud, shared);
// otherwise falls back to a local JSON file so dev works with zero setup.
// One document per slot (id = `${date}_${time}`) guarantees no double-booking.

import { noDatabase, localOnly } from './dbGuard.js';
import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import * as gcal from './googleCalendar.js';
import { moneyFrom, moneyFields } from './money.js';
import { checkFields } from '../shared/bookingFields.js';
import { bundleState } from '../shared/chatBundle.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'bookings.json');
const COLLECTION = 'bookings';
// Past orders brought in from the old tracker (POST /api/admin/import) are saved with all
// the other bookings, marked source 'import' (ids 'imp_…', and the import they came in with,
// importBatch). Every check that acts on bookings (reminders, the timed emails, unpaid
// holds, sessions marked done, the calendar sync, free slots) leaves those out: fromTracker.
// (They used to be in a collection of their own, importedBookings: moved here once, below.)
const OLD_IMPORT_COLLECTION = 'importedBookings';
const IMPORTS_FILE = path.join(DATA_DIR, 'imports.json');
export const fromTracker = (b) => b?.source === 'import';
// What changed since a time, so the admin keeps its own copy of the bookings and reads only
// those (GET /api/admin/bookings/changes) instead of all of them on every screen: every
// write to a booking stamps updatedAt; a booking deleted (moved to another id) leaves a
// note in bookingDeletes; a change to many at once (an import taken back out) notes a reset
// in meta/bookingsReset, and the admin then reads them all again.
const DELETES = 'bookingDeletes';
const nowIso = () => new Date().toISOString();
const fresh_ = () => ({ updatedAt: nowIso() });
const goneRef = (id) => db.collection(DELETES).doc(String(id).replace(/\//g, '_'));
const gone_ = (id) => ({ id, deletedAt: nowIso() });
// Every change to a booking (who, when, what from → to): one document each, in
// bookingHistory, found by the booking's code (ref), which stays the same when the booking
// moves to another time (its document id doesn't).
const HISTORY = 'bookingHistory';
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

const slotId = (date, time) => `${date}_${time}`;
// Stable, opaque public reference for a booking — random (not derived from date/time),
// so it never leaks schedule info and survives reschedules. e.g. "MYV-3F9A2C7B1D".
const genRef = () => 'MYV-' + crypto.randomBytes(5).toString('hex').toUpperCase();

// A booking's code: the service's letter and a running number, C-42 is the 42nd booking,
// a call (M meetup, H chat, N New Year Reading, T 3-card, F 5-card; S and L on older ones). Short to say over
// WhatsApp; numbers never repeat (the emails' send-once keys use the code).
const SERVICE_LETTER = { call: 'C', meetup: 'M', chat: 'H', newyear: 'N', '3card': 'T', '5card': 'F', payl: 'P', event: 'E', zodiac: 'Z', bundle: 'B', other: 'O' };
const REF_PATTERN = /^[A-Z]-(\d+)$/;
async function nextRef(data) {
  try {
    let n;
    if (db) {
      // one counter for all bookings, counted in a transaction so no two share a number
      const ref = db.collection('counters').doc('bookingRef');
      n = await db.runTransaction(async (t) => {
        const snap = await t.get(ref);
        const next = (snap.exists ? snap.data().n || 0 : 0) + 1;
        t.set(ref, { n: next });
        return next;
      });
    } else {
      n = readAll().reduce((max, b) => Math.max(max, Number((b.ref || '').match(REF_PATTERN)?.[1] || 0)), 0) + 1;
    }
    return `${SERVICE_LETTER[data.serviceId] || 'X'}-${n}`;
  } catch (e) {
    console.error('[bookings] booking code failed, using a random one:', e.message);
    return genRef();
  }
}

// The 15-min grid slots a booking occupies, from its start time + duration (one that starts
// between two, set in the admin or on Google Calendar, holds the quarter hour it starts in).
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const occupiedSlots = (time, durationMin) => {
  if (!time) return [];
  const start = toMin(time);
  const dur = durationMin && durationMin > 0 ? durationMin : 30;
  const out = [];
  for (let t = Math.floor(start / 15) * 15; t < start + dur; t += 15) out.push(toHHMM(t));
  return out;
};

// Extra breathing time (minutes) reserved AFTER a session, per service. Those slots
// become unavailable for the next booking too, so sessions aren't back-to-back.
const SESSION_BUFFER_MIN = { call: 15, live: 15 };
const bufferFor = (b) => SESSION_BUFFER_MIN[b?.serviceId] || 0;
// A meetup (and an event, eventSlots) also needs the travel there and back (the same 1 h before / 30 min after as its
// travel blocks on the calendar, server/googleCalendar.js), so that time has to be free
// when it's booked, and stays blocked for others once it is.
const TRAVEL_BEFORE_MIN = 60;
const TRAVEL_AFTER_MIN = 30;
const isMeetup = (b) => (b?.serviceId || '') === 'meetup' || /tatap muka/i.test(b?.serviceName || '');
// The grid slots a booking needs at a given start: its length + rest, or with travel round a meetup.
const footprintAt = (b, time, durationMin) => {
  if (!time) return [];
  const dur = durationMin && durationMin > 0 ? durationMin : 30;
  if (!isMeetup(b)) return occupiedSlots(time, dur + bufferFor(b));
  return occupiedSlots(toHHMM(Math.max(0, toMin(time) - TRAVEL_BEFORE_MIN)), TRAVEL_BEFORE_MIN + dur + TRAVEL_AFTER_MIN);
};
// A booking's full footprint on the grid.
const footprintSlots = (b) => footprintAt(b, b.time, b.durationMin);

// A booking being paid for is pending + unpaid, with an hour to pay (holdUntil). Paid in
// time, it's confirmed; not paid by then, it's cancelled (expireUnpaid) and its slot freed.
// ('awaiting_payment' is how older holds were saved.)
export const PAY_WITHIN_MIN = 60;
export const payBy = () => new Date(Date.now() + PAY_WITHIN_MIN * 60_000).toISOString();
const unpaidExpired = (b) => b.paymentStatus !== 'paid'
  && (b.status === 'pending' || b.status === 'awaiting_payment')
  && !!b.holdUntil && Date.parse(b.holdUntil) < Date.now();
const blocksSlot = (b) => b.status !== 'cancelled' && !unpaidExpired(b);

// ---- Firestore init (only if a service account is provided) ----
let db = null;
try {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    // Accept the JSON directly, or base64-encoded JSON (easier to store in env vars).
    if (!raw.trim().startsWith('{')) {
      raw = Buffer.from(raw, 'base64').toString('utf8');
    }
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const serviceAccount = JSON.parse(raw);
    if (!getApps().length) initializeApp({ credential: cert(serviceAccount) });
    db = getFirestore();
    // Async bookings (chat/email/New Year Reading) have no date/time — let Firestore skip
    // undefined fields instead of throwing.
    db.settings({ ignoreUndefinedProperties: true });
    // every database read counted, for the admin's daily-reads warning (server/readMeter.js)
    (await import('./readMeter.js')).installReadMeter();
    console.log('[bookings] Using Firestore');
  } else {
    console.log('[bookings] FIREBASE_SERVICE_ACCOUNT not set — using local JSON file store');
  }
} catch (e) {
  console.error('[bookings] Firestore init failed, falling back to JSON file:', e.message);
  db = null;
}
if (!db) noDatabase('bookings', process.env.FIREBASE_SERVICE_ACCOUNT ? 'Firestore init failed' : 'FIREBASE_SERVICE_ACCOUNT not set');

const docRef = (id) => db.collection(COLLECTION).doc(id);

// ---- once: the old tracker's rows moved in with the other bookings ----
// Copied, then the old copy deleted, in the same batch; a booking already saved under the
// same id is never overwritten (that row stays where it was, and is reported). Runs once
// (the 'once' document), on the first read after this version is deployed.
const MERGE_FLAG = 'merge_imported_v1';
let merging = null;
function ensureMerged() {
  if (!db) return Promise.resolve();
  if (!merging) merging = mergeImported().catch((e) => { merging = null; console.error('[bookings] moving the imported rows failed (tried again next time):', e.message); });
  return merging;
}
async function mergeImported() {
  const flag = db.collection('once').doc(MERGE_FLAG);
  if ((await flag.get()).exists) return;
  const snap = await db.collection(OLD_IMPORT_COLLECTION).get();
  let moved = 0;
  const kept = [];
  const CHUNK = 200; // (two writes each: the copy and the delete)
  for (let i = 0; i < snap.docs.length; i += CHUNK) {
    const docs = snap.docs.slice(i, i + CHUNK);
    const there = await db.getAll(...docs.map((d) => docRef(d.id)));
    const batch = db.batch();
    docs.forEach((d, j) => {
      if (there[j].exists) { kept.push(d.id); return; }
      batch.create(docRef(d.id), { ...d.data(), source: 'import', ...fresh_() });
      batch.delete(d.ref);
      moved++;
    });
    await batch.commit();
  }
  try { await flag.create({ at: new Date().toISOString(), moved, kept }); } catch (e) { if (!(e.code === 6 || /already exists/i.test(e.message))) throw e; }
  // (the old in-memory list's version number, no longer used)
  try { await db.collection('counters').doc('imports').delete(); } catch { /* fine */ }
  if (kept.length) console.error('[bookings] imported rows NOT moved (a booking has the same id):', kept.join(', '));
  console.log(`[bookings] old tracker rows moved into bookings: ${moved}`);
}

// ---- change history ----
// What's compared: the fields a person reads or changes (not the calendar's ids, sent-at
// stamps and the like).
const TRACKED = ['serviceId', 'status', 'paymentStatus', 'paidAt', 'date', 'time', 'durationMin', 'serviceName', 'price', 'amount', 'currency',
  'amountDue', 'owed', 'deposit', 'name', 'contact', 'adminNote', 'cancelReason', 'eventDate', 'slotClash', 'qDone', 'qAskedAt'];
const blank = (v) => (v === undefined || v === '' ? null : v);
const same = (x, y) => JSON.stringify(blank(x)) === JSON.stringify(blank(y));
/** { field: { from, to } } for each tracked field that differs */
export function diffOf(before, after) {
  const changes = {};
  for (const f of TRACKED) if (!same(before?.[f], after?.[f])) changes[f] = { from: blank(before?.[f]), to: blank(after?.[f]) };
  return changes;
}
function readHistory() {
  localOnly('bookings');
  try { return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8') || '[]'); } catch { return []; }
}
async function writeHistory(entry) {
  try {
    if (db) { await db.collection(HISTORY).add(entry); return; }
    ensure();
    fs.writeFileSync(HISTORY_FILE, JSON.stringify([...readHistory(), entry], null, 2));
  } catch (e) { console.error('[bookings] saving the change history failed:', entry.bookingId, e.message); }
}
/** notes a change (best effort: never stops the change itself). Nothing is noted when no
 *  tracked field changed; `before` null: the booking was just made. */
async function logChange(before, after, by, action) {
  const b = after || before;
  if (!b) return;
  const changes = diffOf(before, after);
  if (before && !Object.keys(changes).length) return;
  await writeHistory({
    at: new Date().toISOString(), by: String(by || 'system').slice(0, 120), action,
    bookingId: b.id, bookingRef: b.ref || null, changes,
    ...(before && after && before.id !== after.id ? { fromId: before.id } : {}),
  });
}
// runs a change and notes what it did, read before and after
async function logged(id, by, action, run) {
  const before = await getBooking(id).catch(() => null);
  const result = await run();
  if (result && before) {
    const after = (await getBooking(result.id || id).catch(() => null)) || result;
    await logChange(before, after, by, action);
  }
  return result;
}

/** a booking's changes, oldest first: by its id or its code. null when neither is known. */
export async function getHistory(idOrRef) {
  const b = await getBooking(idOrRef);
  const ref = b?.ref || idOrRef;
  let rows;
  if (db) {
    const [byRef, byId] = await Promise.all([
      db.collection(HISTORY).where('bookingRef', '==', ref).get(),
      db.collection(HISTORY).where('bookingId', '==', idOrRef).get(),
    ]);
    rows = [...new Map([...byRef.docs, ...byId.docs].map((d) => [d.id, d.data()])).values()];
  } else {
    rows = readHistory().filter((e) => e.bookingRef === ref || e.bookingId === idOrRef);
  }
  if (!b && !rows.length) return null;
  rows.sort((x, y) => (x.at || '').localeCompare(y.at || ''));
  return { id: b?.id || null, ref: b?.ref || (rows[0]?.bookingRef ?? null), history: rows };
}

// ---- JSON fallback helpers ----
function ensure() {
  localOnly('bookings');
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '[]');
}
function readAll() {
  ensure();
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8') || '[]'); } catch { return []; }
}
function writeAll(list) {
  ensure();
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2));
}

// An event with a time (eventDate + time, no session date: not on Google Calendar) holds its
// time too, with the same travel round it as a meetup. Looked up by its own day and the day
// before, for one that goes on past midnight.
const dayBefore = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const eventDays = (date) => [dayBefore(date), date];
/** what an event holds on that day: every quarter hour of it and its travel */
const eventSlots = (b, date) => {
  if (b.serviceId !== 'event' || b.date || !b.eventDate || !/^\d{2}:\d{2}$/.test(b.time || '')) return [];
  if (!eventDays(date).includes(b.eventDate) || fromTracker(b) || !blocksSlot(b)) return [];
  const start = toMin(b.time) - (b.eventDate === date ? 0 : 1440);
  const end = start + (b.durationMin > 0 ? b.durationMin : 60) + TRAVEL_AFTER_MIN;
  const from = start - TRAVEL_BEFORE_MIN;
  const out = [];
  for (let t = Math.max(0, Math.floor(from / 15) * 15); t < Math.min(end, 1440); t += 15) out.push(toHHMM(t));
  return out;
};

// Slots occupied by bookings in our own store (no Google Calendar).
export async function dbTakenSlots(date) {
  let rows, events;
  if (db) {
    const all = db.collection(COLLECTION);
    const [day, ev] = await Promise.all([all.where('date', '==', date).get(), all.where('eventDate', 'in', eventDays(date)).get()]);
    rows = day.docs.map((d) => d.data());
    events = ev.docs.map((d) => d.data());
  } else {
    const all = readAll();
    rows = all.filter((b) => b.date === date);
    events = all.filter((b) => b.eventDate);
  }
  const set = new Set();
  rows.filter((b) => !fromTracker(b) && blocksSlot(b))
    .forEach((b) => footprintSlots(b).forEach((s) => set.add(s)));
  events.forEach((b) => eventSlots(b, date).forEach((s) => set.add(s)));
  return set;
}

const slotTaken = () => { const e = new Error('SLOT_TAKEN'); e.code = 'SLOT_TAKEN'; return e; };

// Slots she's busy in on Google Calendar (checked before a booking is saved; the calendar
// can't be part of a database transaction).
async function calendarBusy(date) {
  try { return new Set(await gcal.getBusySlots(date)); } catch (e) {
    console.error('[bookings] calendar busy merge failed:', e.message);
    return new Set();
  }
}

// Taking time on a day, safely: the check that it's free and the save happen in ONE
// Firestore transaction. Every one of them also writes that day's lock document
// (dayLocks/{date}), so two at the same moment on the same day can't both pass the check:
// Firestore makes the second start again, it then sees the first, and gets SLOT_TAKEN.
// `ignoreId`: the booking itself (moved, restored or paid), not counted against itself.
// `targetId`: the document it will be saved under; something old there (a cancelled or
// expired booking) is kept aside under an id of its own, never an active one.
async function onFreeTime({ date, wanted, ignoreId = null, targetId = null }, write) {
  return db.runTransaction(async (t) => {
    const lockRef = db.collection('dayLocks').doc(date);
    const [, day, events, target] = await Promise.all([
      t.get(lockRef),
      t.get(db.collection(COLLECTION).where('date', '==', date)),
      t.get(db.collection(COLLECTION).where('eventDate', 'in', eventDays(date))),
      targetId ? t.get(docRef(targetId)) : Promise.resolve(null),
    ]);
    const taken = new Set(day.docs.map((d) => d.data())
      .filter((b) => b.id !== ignoreId && !fromTracker(b) && blocksSlot(b))
      .flatMap((b) => footprintSlots(b)));
    events.docs.forEach((d) => eventSlots(d.data(), date).forEach((s) => taken.add(s)));
    if (wanted.some((x) => taken.has(x))) throw slotTaken();
    if (target?.exists && target.id !== ignoreId) {
      const old = target.data();
      if (blocksSlot(old)) throw slotTaken(); // (never push an active booking aside)
      const moved = asideOf(old, target.id);
      t.set(docRef(moved.id), { ...moved, ...fresh_() });
      t.delete(target.ref);
      t.set(goneRef(target.id), gone_(target.id));
    }
    t.set(lockRef, { at: new Date().toISOString() });
    return write(t);
  });
}

export async function getTakenSlots(date) {
  const set = await dbTakenSlots(date);
  // Two-way sync: also block slots the owner is busy in Google Calendar.
  try {
    (await gcal.getBusySlots(date)).forEach((s) => set.add(s));
  } catch (e) {
    console.error('[bookings] calendar busy merge failed:', e.message);
  }
  return [...set];
}

// Move a scheduled booking to a new date/time (and optionally duration).
// Availability is checked against our own store only (excluding this booking),
// so the owner can freely rearrange even over their own calendar event.
// opts.skipCalendar avoids pushing back to Google (used when the change CAME from Google).
export const rescheduleBooking = (id, target, opts = {}) =>
  logged(id, opts.by, opts.action || 'rescheduled', () => _rescheduleBooking(id, target, opts));
async function _rescheduleBooking(id, { date, time, durationMin }, opts = {}) {
  const booking = await getBooking(id);
  if (!booking) return null;
  if (!date || !time) { const e = new Error('BAD_TARGET'); e.code = 'BAD_TARGET'; throw e; }

  const dur = durationMin && durationMin > 0 ? Math.round(durationMin) : (booking.durationMin || 30);
  const newId = slotId(date, time);
  const wanted = footprintAt(booking, time, dur);

  const updated = { ...booking, id: newId, date, time, durationMin: dur };

  if (db) {
    // checked (against every booking but itself) and moved in one transaction
    await onFreeTime({ date, wanted, ignoreId: booking.id, targetId: newId }, (t) => {
      if (newId !== booking.id) {
        t.set(docRef(newId), { ...updated, ...fresh_() });
        t.delete(docRef(booking.id));
        t.set(goneRef(booking.id), gone_(booking.id));
      } else {
        t.update(docRef(newId), { date, time, durationMin: dur, ...fresh_() });
      }
    });
  } else {
    // Availability from our store, minus this booking's current footprint.
    const taken = await dbTakenSlots(date);
    // (a cancelled booking holds nothing, so there's nothing of its own to take off)
    if (booking.date === date && blocksSlot(booking)) footprintSlots(booking).forEach((s) => taken.delete(s));
    if (wanted.some((s) => taken.has(s))) throw slotTaken();
    if (newId !== booking.id) await keepAside(newId);
    const list = readAll().filter((b) => b.id !== booking.id && b.id !== newId);
    list.push(updated);
    writeAll(list);
  }

  if (!opts.skipCalendar && updated.gcalEventId) {
    // If Google won't move its entry, the booking keeps the time chosen here and remembers
    // its calendar entry is behind (gcalStale): the calendar read-back then tries the move
    // again instead of taking the old time from Google and moving the booking back.
    let pushed = false;
    try { pushed = await gcal.updateEvent(updated.gcalEventId, updated, { notify: !opts.quiet }); } catch (e) { console.error('[bookings] calendar update failed:', e.message); }
    if (!pushed || booking.gcalStale) {
      updated.gcalStale = pushed ? null : true;
      try { await patch(newId, { gcalStale: updated.gcalStale }); } catch (e) { console.error('[bookings] saving calendar state failed:', e.message); }
    }
    // Meetup travel blocks move with the session: drop the old ones, recreate at the new time.
    try {
      if (booking.gcalTransportIds?.length) await gcal.deleteEvents(booking.gcalTransportIds);
      const transportIds = await gcal.createTransportEvents(updated);
      updated.gcalTransportIds = transportIds.length ? transportIds : null;
      if (db) {
        await docRef(newId).update({ gcalTransportIds: updated.gcalTransportIds, ...fresh_() });
      } else {
        const list = readAll();
        const row = list.find((r) => r.id === newId);
        if (row) { row.gcalTransportIds = updated.gcalTransportIds; writeAll(list); }
      }
    } catch (e) { console.error('[bookings] transport reschedule failed:', e.message); }
  }
  return updated;
}

// A session's id is its date and time, so a new booking (or one moved) at a time an
// old cancelled booking had would overwrite it. The old one is kept instead, under an
// id of its own, so cancelled bookings are never lost. (Only called once the time has
// been checked free, so whatever is there no longer holds it.)
const asideOf = (old, id) => ({
  ...old,
  id: `${id}~${crypto.randomBytes(3).toString('hex')}`,
  // (an unpaid booking past its hour that hadn't been marked cancelled yet)
  ...(old.status !== 'cancelled' ? { status: 'cancelled', cancelReason: old.cancelReason || 'unpaid' } : {}),
});
// (the local-file store's version; with Firestore this happens inside onFreeTime)
async function keepAside(id) {
  const old = db ? (await docRef(id).get()).data() : readAll().find((b) => b.id === id);
  if (!old) return;
  const moved = asideOf(old, id);
  if (db) {
    await docRef(moved.id).set({ ...moved, ...fresh_() });
    await docRef(id).delete();
    await goneRef(id).set(gone_(id));
  } else {
    const all = readAll().filter((b) => b.id !== id);
    all.push(moved);
    writeAll(all);
  }
}

/** saves a new booking; `by`: who made it (an admin's email, 'customer' on the site) */
export async function createBooking(input, { by = 'customer' } = {}) {
  const booking = await _createBooking(input);
  await logChange(null, booking, by, 'created');
  return booking;
}
async function _createBooking(input) {
  // `skipCalendar` (admin manual records) and any overrides are pulled out;
  // the rest is stored as-is. createdAt/status may be supplied (manual back-dated
  // orders); otherwise they default to now / confirmed.
  // `linkEventId`: an entry already on Mayanov's Google Calendar (a session she put in
  // herself) becomes this booking's entry, so nothing new is added to her calendar.
  const { skipCalendar: skip = false, linkEventId, ...data } = input;
  const skipCalendar = skip || Boolean(linkEventId);
  if (linkEventId) { data.gcalEventId = linkEventId; data.gcalLinked = true; }
  // Scheduled services reserve a unique slot; async ones (chat, email, New Year Reading) don't.
  const hasSlot = Boolean(data.date && data.time);
  const id = hasSlot
    ? slotId(data.date, data.time)
    : 'bk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const booking = {
    ...data,
    // its money as numbers too (amount + currency), from what it was given
    ...(typeof data.amount === 'number' && data.currency ? {} : moneyFields(data)),
    id,
    ref: await nextRef(data),
    createdAt: data.createdAt || new Date().toISOString(),
    status: data.status || 'confirmed',
    paymentStatus: data.paymentStatus === 'paid' ? 'paid' : 'unpaid',
  };

  checkFields(booking, { whole: true });

  // A scheduled booking blocks every 15-min slot it spans; reject if any overlap.
  const wanted = hasSlot ? footprintAt(data, data.time, data.durationMin) : [];

  if (db) {
    const ref = docRef(id);
    if (linkEventId) {
      const dup = await db.collection(COLLECTION).where('gcalEventId', '==', linkEventId).get();
      if (dup.docs.some((d) => d.data().status !== 'cancelled')) { const err = new Error('LINKED'); err.code = 'LINKED'; throw err; }
    }
    if (hasSlot) {
      // her Google Calendar first (a linked entry is itself busy there, so then it's skipped),
      // then the bookings: checked and saved together, so two at once can't both get the time
      if (!linkEventId) {
        const busy = await calendarBusy(data.date);
        if (wanted.some((s) => busy.has(s))) throw slotTaken();
      }
      await onFreeTime({ date: data.date, wanted, targetId: id }, (t) => { t.set(ref, { ...booking, ...fresh_() }); });
    } else {
      await ref.set({ ...booking, ...fresh_() });
    }
    if (!skipCalendar) {
      const eventId = await gcal.createEvent(booking);
      if (eventId) { booking.gcalEventId = eventId; await ref.update({ gcalEventId: eventId, ...fresh_() }); }
      const transportIds = await gcal.createTransportEvents(booking);
      if (transportIds.length) { booking.gcalTransportIds = transportIds; await ref.update({ gcalTransportIds: transportIds, ...fresh_() }); }
    }
    return booking;
  }

  const all = readAll();
  if (linkEventId && all.some((b) => b.gcalEventId === linkEventId && b.status !== 'cancelled')) {
    const err = new Error('LINKED'); err.code = 'LINKED'; throw err;
  }
  if (hasSlot) {
    const taken = await dbTakenSlots(data.date);
    if (wanted.some((s) => taken.has(s))) {
      const err = new Error('SLOT_TAKEN'); err.code = 'SLOT_TAKEN'; throw err;
    }
  }
  if (hasSlot) await keepAside(id);
  const cleaned = hasSlot ? readAll() : all;
  cleaned.push(booking);
  writeAll(cleaned);
  if (!skipCalendar) {
    const eventId = await gcal.createEvent(booking);
    if (eventId) booking.gcalEventId = eventId;
    const transportIds = await gcal.createTransportEvents(booking);
    if (transportIds.length) booking.gcalTransportIds = transportIds;
    if (eventId || transportIds.length) writeAll(cleaned);
  }
  return booking;
}

// Reverse sync from Google Calendar (runs on admin dashboard load). For each active
// booking that carries a Google event id:
//   - event deleted  -> cancel the booking (timed sessions only)
//   - event moved     -> reschedule the booking to the event's new time
// Returns the number of bookings changed.
export async function reconcileWithCalendar() {
  if (!gcal.calendarStatus().enabled) return 0;
  const all = await activeBookings();
  let changed = 0;

  // Only active bookings that carry an event id need checking — fetch their current
  // calendar state in PARALLEL (was sequential, one slow round-trip per booking).
  const candidates = all.filter((b) => b.gcalEventId);
  const infos = await Promise.all(
    candidates.map((b) => gcal.eventInfo(b.gcalEventId).catch(() => ({ status: 'unknown' }))),
  );

  for (let i = 0; i < candidates.length; i++) {
    const b = candidates[i];
    const info = infos[i];
    if (info.status === 'deleted') {
      // Deleting a timed session cancels it; async reminders are managed in admin.
      if (b.date && b.time) { await updateStatus(b.id, 'cancelled', { by: 'calendar' }); changed++; }
    } else if (info.status === 'exists' && info.scheduled && b.date && b.time && b.gcalStale) {
      // moved here but Google didn't take it: the booking's time wins, try the calendar again
      try {
        if (await gcal.updateEvent(b.gcalEventId, b)) { await patch(b.id, { gcalStale: null }); console.log('[bookings] calendar caught up:', b.id); }
      } catch (e) { console.error('[bookings] calendar retry failed:', e.message); }
    } else if (info.status === 'exists' && info.scheduled && b.date && b.time) {
      const movedTime = info.date !== b.date || info.time !== b.time;
      const dur = b.gcalLinked ? info.durTotal : info.durationMin;
      const movedDur = dur && Math.abs(dur - (b.durationMin || 0)) >= 5;
      if (movedTime || movedDur) {
        try {
          await rescheduleBooking(b.id, { date: info.date, time: info.time, durationMin: dur || b.durationMin }, { skipCalendar: true, by: 'calendar', action: 'moved on the calendar' });
          await gcal.alignRest(b.gcalEventId); // an invite's rest follows it
          changed++;
        } catch (e) { console.error('[bookings] reverse reschedule skipped:', e.message); }
      }
    }
  }
  // Clean up any transport blocks whose meetup is no longer active (cancelled,
  // done, or gone) so stale travel times don't keep slots blocked. Re-read only if
  // something changed; otherwise reuse the list we already have.
  try {
    const fresh = changed > 0 ? await activeBookings() : all;
    const activeIds = fresh
      .filter((b) => b.date && b.time)
      .map((b) => b.id);
    await gcal.sweepOrphanTransport(activeIds);
  } catch (e) { console.error('[bookings] transport sweep failed:', e.message); }
  return changed;
}

// Give any legacy booking that predates the ref field a stable ref (persisted once).
async function backfillRefs(rows) {
  const missing = rows.filter((r) => !r.ref);
  if (!missing.length) return rows;
  missing.forEach((r) => { r.ref = genRef(); });
  try {
    if (db) {
      const batch = db.batch();
      missing.forEach((r) => batch.update(docRef(r.id), { ref: r.ref, ...fresh_() }));
      await batch.commit();
    } else {
      const all = readAll();
      const byId = new Map(missing.map((r) => [r.id, r.ref]));
      all.forEach((b) => { if (byId.has(b.id)) b.ref = byId.get(b.id); });
      writeAll(all);
    }
  } catch (e) { console.error('[bookings] ref backfill failed:', e.message); }
  return rows;
}

// the open ones (pending or confirmed), never the old tracker's: what the calendar sync checks
async function activeBookings() {
  const rows = db
    ? (await db.collection(COLLECTION).where('status', 'in', ['pending', 'confirmed']).get()).docs.map((d) => d.data())
    : readAll().filter((b) => b.status === 'pending' || b.status === 'confirmed');
  return rows.filter((b) => !fromTracker(b));
}

export async function getAllBookings() {
  let rows;
  if (db) {
    await ensureMerged();
    rows = (await db.collection(COLLECTION).orderBy('createdAt', 'desc').get()).docs.map((d) => d.data());
  } else {
    rows = readAll().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  return backfillRefs(rows);
}

// The bookings a screen needs from `since` ('YYYY-MM-DD') on, instead of all of them:
// made, paid or with a session on/after that day, plus everything still open (pending or
// confirmed) or not paid yet, whatever its age. Older finished ones stay out.
export async function getBookingsSince(since) {
  // (the old tracker's rows are all finished: only those in the range)
  const live = (b) => !fromTracker(b) && (b.status === 'pending' || b.status === 'confirmed'
    || (b.paymentStatus !== 'paid' && b.status !== 'cancelled'));
  const recent = (b) => (b.createdAt || '') >= since || (b.date || '') >= since || (b.paidAt || '') >= since;
  let rows;
  if (db) {
    await ensureMerged();
    const c = db.collection(COLLECTION);
    const [made, dated, paid, open, unpaid] = await Promise.all([
      c.where('createdAt', '>=', since).get(),
      c.where('date', '>=', since).get(),
      c.where('paidAt', '>=', since).get(),
      c.where('status', 'in', ['pending', 'confirmed']).get(),
      c.where('paymentStatus', '==', 'unpaid').get(),
    ]);
    const byId = new Map();
    [made, dated, paid, open, unpaid].forEach((snap) => snap.docs.forEach((d) => byId.set(d.id, d.data())));
    rows = [...byId.values()].filter((b) => recent(b) || live(b));
  } else {
    rows = readAll().filter((b) => recent(b) || live(b));
  }
  rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return backfillRefs(rows);
}

/**
 * What changed since `after` (an asOf this gave before): the bookings written since and the
 * ids deleted since, or `reset` when everything must be read again (also with no `after`:
 * then `bookings` is all of them). `asOf` is a little before now, so a write still being
 * saved while this reads is picked up next time (reading one twice does no harm).
 */
export async function bookingChanges(after) {
  const asOf = new Date(Date.now() - 2 * 60_000).toISOString();
  if (!db) return { asOf, reset: true, bookings: await getAllBookings() };
  let reset = !after;
  if (!reset) {
    const r = await db.collection('meta').doc('bookingsReset').get();
    reset = r.exists && (r.data().at || '') > after;
  }
  if (reset) return { asOf, reset: true, bookings: await getAllBookings() };
  await ensureMerged();
  const [changed, deleted] = await Promise.all([
    db.collection(COLLECTION).where('updatedAt', '>', after).get(),
    db.collection(DELETES).where('deletedAt', '>', after).get(),
  ]);
  return {
    asOf, reset: false,
    changed: await backfillRefs(changed.docs.map((d) => d.data())),
    deleted: deleted.docs.map((d) => d.data().id),
  };
}

// Set a booking's payment status ('unpaid' | 'paid'). Reporting-only — no calendar side effects.
// Marking a call / meetup / live session paid also sends its held-back invite (below).
export const updatePayment = (id, paymentStatus, { by } = {}) =>
  logged(id, by, paymentStatus === 'paid' ? 'marked paid' : 'marked unpaid', () => _updatePayment(id, paymentStatus));
// an event paid in parts: what's been paid so far (every part added up) and when the latest
// part came in, kept as its DP; the rest (pelunasan) stays owed until it's marked paid
export const recordPartPayment = (id, paidSoFar, { by } = {}) =>
  logged(id, by, 'recorded a part payment', async () => {
    const b = await getBooking(id);
    if (!b) return null;
    const deposit = { amount: paidSoFar, paidAt: new Date().toISOString() };
    await patch(id, { deposit });
    return { ...b, deposit };
  });
async function _updatePayment(id, paymentStatus) {
  const ps = paymentStatus === 'paid' ? 'paid' : 'unpaid';
  let b;
  if (db) {
    const ref = docRef(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    // when it was first marked paid: an order's delivery clock starts there
    const paidAt = ps === 'paid' && !snap.data().paidAt ? { paidAt: new Date().toISOString() } : {};
    // (marked paid: its extra time too)
    const extrasPaid = ps === 'paid' && snap.data().owed ? { owed: 0, extras: (snap.data().extras || []).map((x) => ({ ...x, paid: true })) } : {};
    await ref.update({ paymentStatus: ps, ...paidAt, ...extrasPaid, ...fresh_() });
    b = { ...snap.data(), paymentStatus: ps, ...paidAt, ...extrasPaid };
  } else {
    const all = readAll();
    b = all.find((x) => x.id === id);
    if (!b) return null;
    b.paymentStatus = ps;
    if (ps === 'paid' && !b.paidAt) b.paidAt = new Date().toISOString();
    if (ps === 'paid' && b.owed) { b.owed = 0; b.extras = (b.extras || []).map((x) => ({ ...x, paid: true })); }
    writeAll(all);
  }
  if (ps !== 'paid') return b;
  // an order paid by hand: its calendar entry moves to when the reading is due, with its alert
  if (!b.holdOnly) await gcal.syncReading(b.gcalEventId, b);
  // a booking still in its payment step, marked paid by hand: confirmed like a paid one
  if (b.holdOnly && await holdStillFree(b)) return _confirmPaidHold(b, {});
  // a global booking waits for its payment (confirmOnPay): paid → confirmed. A reading
  // cancelled for not being paid within the hour comes back once it's marked paid.
  const lateReading = b.status === 'cancelled' && b.cancelReason === 'unpaid' && !b.date;
  if (b.confirmOnPay && (b.status === 'pending' || lateReading) && !b.inviteOnPay) {
    const fields = { status: 'confirmed', confirmOnPay: false, cancelReason: null };
    await patch(b.id, fields);
    // a reading cancelled for not being paid in time lost its calendar entry when it was
    // cancelled: it gets a new one now, at the moment it's due, with its 5-hour alert
    if (lateReading && !b.gcalEventId) {
      try {
        const eventId = await gcal.createEvent({ ...b, ...fields });
        if (eventId) { fields.gcalEventId = eventId; await patch(b.id, { gcalEventId: eventId }); }
      } catch (e) { console.error('[bookings] calendar entry for late-paid reading failed:', b.id, e.message); }
    }
    return { ...b, ...fields };
  }
  return sendHeldInvite(b);
}

// A call, meetup or live session booked on the site waits for its payment before the
// customer is invited (inviteOnPay, set by POST /api/bookings): until then it's pending,
// with a plain event on Mayanov's calendar holding the time. Once paid, that event is
// swapped for the real invite (Meet link for calls and live), and the booking confirmed.
// The new event is made before the old one goes, so the calendar sync never sees the
// session vanish and cancels it. Once per booking.
async function sendHeldInvite(b) {
  if (!b?.inviteOnPay || b.paymentStatus !== 'paid' || b.status === 'cancelled' || !b.date || !b.time) return b;
  if (!(await claimOnce(`invite_${b.ref || b.id}`))) return b;
  const fields = { inviteOnPay: false, ...(b.status === 'pending' ? { status: 'confirmed' } : {}) };
  const oldEventId = b.gcalEventId;
  try {
    const eventId = await gcal.createEvent({ ...b, ...fields });
    if (eventId) fields.gcalEventId = eventId;
    await patch(b.id, fields);
    if (eventId && oldEventId) await gcal.deleteEvent(oldEventId);
  } catch (e) {
    console.error('[bookings] invite after payment failed:', b.id, e.message);
    await patch(b.id, fields);
  }
  return { ...b, ...fields };
}

export const updateStatus = (id, status, { by } = {}) =>
  logged(id, by, status === 'cancelled' ? 'cancelled' : `status: ${status}`, () => _updateStatus(id, status));
async function _updateStatus(id, status) {
  checkFields({ status });
  const current = db ? (await docRef(id).get()).data() : readAll().find((x) => x.id === id);
  if (current?.status === 'cancelled' && status !== 'cancelled') return restoreBooking(current, status);
  if (db) {
    const ref = docRef(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    const prev = snap.data();
    // when it was marked done (Today counts what's been done today); un-done clears it
    const doneAt = status === 'done' && prev.status !== 'done' ? new Date().toISOString() : status !== 'done' ? null : prev.doneAt ?? null;
    await ref.update({ status, doneAt, ...fresh_() });
    // Cancelling frees the slot — remove the Google Calendar event(s) too.
    // (an entry she made herself and linked stays on her calendar: she removes it if she wants)
    if (status === 'cancelled') {
      if (prev.gcalEventId && !prev.gcalLinked) await gcal.deleteEvent(prev.gcalEventId);
      if (prev.gcalTransportIds?.length) await gcal.deleteEvents(prev.gcalTransportIds);
      await gcal.deleteTransportForBooking(id); // catch any not in the stored ids
      await ref.update({ gcalEventId: prev.gcalLinked ? prev.gcalEventId : null, gcalTransportIds: null, ...fresh_() });
    }
    if (status !== 'cancelled' && (status === 'done') !== (prev.status === 'done')) await gcal.syncReading(prev.gcalEventId, { ...prev, status });
    return { ...prev, status, doneAt };
  }
  const all = readAll();
  const b = all.find((x) => x.id === id);
  if (!b) return null;
  const wasDone = b.status === 'done';
  b.status = status;
  b.doneAt = status === 'done' && !wasDone ? new Date().toISOString() : status !== 'done' ? null : b.doneAt ?? null;
  // an order's calendar entry: done switches its alert off, un-done puts it back
  if (status !== 'cancelled' && (status === 'done') !== wasDone) await gcal.syncReading(b.gcalEventId, b);
  if (status === 'cancelled') {
    if (b.gcalEventId && !b.gcalLinked) await gcal.deleteEvent(b.gcalEventId);
    if (b.gcalTransportIds?.length) await gcal.deleteEvents(b.gcalTransportIds);
    await gcal.deleteTransportForBooking(b.id); // catch any not in the stored ids
    if (!b.gcalLinked) b.gcalEventId = null;
    b.gcalTransportIds = null;
  }
  writeAll(all);
  return b;
}

// A cancelled booking brought back (its status changed in the dashboard): only if its
// time is still free, so nothing is double-booked; then it's a normal booking again,
// back on the calendar.
async function restoreBooking(b, status) {
  const fields = { status, cancelReason: null, holdUntil: null, holdOnly: false };
  if (db && b.date && b.time) {
    // its time checked and taken back in one transaction
    await onFreeTime({ date: b.date, wanted: footprintSlots(b), ignoreId: b.id }, (t) => { t.update(docRef(b.id), { ...fields, ...fresh_() }); });
  } else {
    if (b.date && b.time) {
      const taken = await dbTakenSlots(b.date); // (a cancelled booking isn't counted)
      if (footprintSlots(b).some((s) => taken.has(s))) throw slotTaken();
    }
    await patch(b.id, fields);
  }
  const restored = { ...b, ...fields };
  if (b.date && b.time && !b.gcalEventId) {
    try {
      const eventId = await gcal.createEvent(restored);
      const transportIds = await gcal.createTransportEvents(restored);
      const cal = { ...(eventId ? { gcalEventId: eventId } : {}), ...(transportIds.length ? { gcalTransportIds: transportIds } : {}) };
      if (Object.keys(cal).length) { await patch(b.id, cal); Object.assign(restored, cal); }
    } catch (e) { console.error('[bookings] calendar for restored booking failed:', e.message); }
  }
  return restored;
}

async function findBy(field, value) {
  if (db) {
    const snap = await db.collection(COLLECTION).where(field, '==', value).limit(1).get();
    return snap.empty ? null : snap.docs[0].data();
  }
  return readAll().find((b) => b[field] === value) || null;
}

// a change to the price (price text or what's charged online) updates amount + currency too
function withMoney(current, fields) {
  if (!current || !('price' in fields || 'amountDue' in fields)) return fields;
  const m = moneyFrom({ ...current, ...fields });
  return { ...fields, amount: m ? m.amount : null, currency: m ? m.currency : null };
}

async function patch(id, fields) {
  checkFields(fields);
  if (db) {
    await docRef(id).update({ ...fields, ...fresh_() });
    return;
  }
  const all = readAll();
  const b = all.find((x) => x.id === id);
  if (b) { Object.assign(b, fields); writeAll(all); }
}

// A New Year Reading's draft, kept on its booking (newYearReading: the client's name as on
// the cover, the 8 points and the 8 written paragraphs, when it was last saved and when it was
// sent). The admin saves it a moment after typing stops, so: one read (the booking) and one
// write (only this field). Not in the change history, apart from one line the first time.
/** null: no such booking; 'NOT_NEWYEAR': a booking of another service */
export async function saveNewYearReading(id, { name, points, texts, sent }, { by } = {}) {
  const current = await getBooking(id);
  if (!current) return null;
  if (current.serviceId !== 'newyear') return 'NOT_NEWYEAR';
  const at = nowIso();
  const before = current.newYearReading || null;
  const sentAt = sent ? at : before?.sentAt || null;
  const reading = { name, points, texts, updatedAt: at, ...(sentAt ? { sentAt } : {}) };
  if (db) await docRef(id).update({ newYearReading: reading, updatedAt: at });
  else {
    const all = readAll();
    const b = all.find((x) => x.id === id);
    if (!b) return null;
    b.newYearReading = reading;
    b.updatedAt = at;
    writeAll(all);
  }
  if (!before) {
    await writeHistory({
      at, by: String(by || 'admin').slice(0, 120), action: 'New Year reading draft started',
      bookingId: current.id, bookingRef: current.ref || null, changes: {},
    });
  }
  return { ...current, newYearReading: reading, updatedAt: at };
}

// A New Year Reading's cards photo, so the finished reading can be drawn again later: a JPEG
// made small in the admin's browser (well under Firestore's 1 MB a document), kept apart in
// newYearPhotos/{bookingId}, never on the booking. Nothing that lists or follows bookings
// reads this collection: only opening one reading does (one read), and Backup leaves it out.
const PHOTOS = 'newYearPhotos';
const PHOTOS_FILE = path.join(DATA_DIR, 'newYearPhotos.json');
const photoRef = (id) => db.collection(PHOTOS).doc(String(id).replace(/\//g, '_'));
function readPhotos() {
  localOnly('bookings');
  try { return JSON.parse(fs.readFileSync(PHOTOS_FILE, 'utf8') || '{}'); } catch { return {}; }
}
function writePhotos(all) {
  ensure();
  fs.writeFileSync(PHOTOS_FILE, JSON.stringify(all));
}
/** null: no such booking; 'NOT_NEWYEAR': a booking of another service */
export async function saveNewYearPhoto(id, data) {
  const current = await getBooking(id);
  if (!current) return null;
  if (current.serviceId !== 'newyear') return 'NOT_NEWYEAR';
  const photo = { data, updatedAt: nowIso() };
  if (db) await photoRef(id).set(photo);
  else { const all = readPhotos(); all[id] = photo; writePhotos(all); }
  return { updatedAt: photo.updatedAt };
}
/** the photo ({ data, updatedAt }) or null */
export async function getNewYearPhoto(id) {
  if (db) { const snap = await photoRef(id).get(); return snap.exists ? snap.data() : null; }
  return readPhotos()[id] || null;
}
export async function deleteNewYearPhoto(id) {
  if (db) { await photoRef(id).delete(); return; }
  const all = readPhotos();
  if (all[id]) { delete all[id]; writePhotos(all); }
}

/** Admin edits: a booking's name, contact, price or private note (fields already checked) */
// A session changed into a reading (its Edit: Call → Chat…): no date, time or length any
// more, so its slot is free again; its calendar entry becomes the reading's (when it's due)
// and a meetup's travel blocks go.
export async function unscheduleToReading(id, fields, { by } = {}) {
  const current = await getBooking(id);
  if (!current) return null;
  await patch(id, withMoney(current, { ...fields, date: '', time: '', durationMin: 0, gcalTransportIds: null }));
  const after = await getBooking(id);
  await logChange(current, after, by, 'edited');
  try {
    if (current.gcalTransportIds?.length) await gcal.deleteEvents(current.gcalTransportIds);
    if (after?.gcalEventId) await gcal.syncReading(after.gcalEventId, after);
  } catch (e) { console.error('[bookings] calendar after session → reading failed:', e.message); }
  return after;
}

export async function updateDetails(id, fields, { by } = {}) {
  const current = await getBooking(id);
  if (!current) return null;
  await patch(id, withMoney(current, fields));
  const after = await getBooking(id);
  await logChange(current, after, by, 'edited');
  return after;
}

// A chat bundle's questions (shared/chatBundle.js): "answered" counts one used (the last one
// marks the order done), "asked" starts the clock on the next one, "undo" takes back the last
// answer (and brings a finished bundle back). Its calendar entry moves with the clock.
const QUESTION_ACTIONS = { answered: 'question answered', asked: 'new question', undo: 'answer undone' };
const badQuestion = (msg) => Object.assign(new Error(msg), { code: 'BAD_FIELD' });
/** null: no such booking */
export async function updateQuestions(id, action, { by } = {}) {
  if (!QUESTION_ACTIONS[action]) throw badQuestion('Unknown action');
  return logged(id, by, QUESTION_ACTIONS[action], async () => {
    const b = await getBooking(id);
    if (!b) return null;
    const q = bundleState(b);
    if (!q) throw badQuestion('Not a chat bundle');
    const now = new Date().toISOString();
    const qDone = [...q.done];
    let qAskedAt = b.qAskedAt ?? null;
    let status = null;
    if (action === 'answered') {
      if (q.used >= q.total) throw badQuestion('Every question is used');
      qDone.push({ asked: q.used === 0 ? null : q.askedAt || null, at: now });
      qAskedAt = null;
      if (qDone.length >= q.total && b.status !== 'done') status = 'done';
    } else if (action === 'asked') {
      if (q.open || q.used >= q.total) throw badQuestion('A question is already waiting');
      qAskedAt = now;
    } else {
      if (!qDone.length) throw badQuestion('Nothing to undo');
      const last = qDone.pop();
      qAskedAt = qDone.length ? last.asked || now : null;
      if (b.status === 'done') status = 'confirmed';
    }
    await patch(id, { qDone, qAskedAt });
    if (status) await _updateStatus(id, status);
    const after = await getBooking(id);
    if (!status && after) await gcal.syncReading(after.gcalEventId, after);
    return after;
  });
}

// Extra time on a call or meetup is part of the same order (not an order of its own): its
// price goes up by the extra, its name says what was added ("… + Tambahan 30 Menit") and
// each extension is kept in `extras` ({ minutes, amount, paid, at, by }), so they can still
// be counted. An order already paid whose extra isn't paid yet owes it: `owed` (rupiah),
// until the extra is marked paid (payExtras) or the whole order is marked paid again.
/** adds `minutes` at `amount` to the order (its length is changed separately) */
export async function addExtraToOrder(id, { minutes, amount, label, paid }, { by } = {}) {
  const current = await getBooking(id);
  if (!current) return null;
  const now = moneyFrom(current);
  const total = (now ? now.amount : 0) + amount;
  const wasPaid = current.paymentStatus === 'paid';
  const extra = { minutes, amount, paid: !wasPaid || paid, at: new Date().toISOString(), ...(by ? { by } : {}) };
  const fields = {
    serviceName: `${current.serviceName || ''} + ${label}`.trim().slice(0, 300),
    price: now?.currency === 'USD' ? `$${Math.round(total * 100) / 100}` : `Rp ${total}`,
    amountDue: null, // (what was charged online is no longer the whole price)
    extras: [...(current.extras || []), extra],
    ...(wasPaid && !paid ? { owed: (current.owed || 0) + amount } : {}),
  };
  await patch(id, withMoney(current, fields));
  const after = await getBooking(id);
  await logChange(current, after, by, `extra time +${minutes} min`);
  return after;
}

/** what an order still owed for its extra time is paid now */
export async function payExtras(id, { by } = {}) {
  const current = await getBooking(id);
  if (!current) return null;
  await patch(id, { owed: 0, extras: (current.extras || []).map((x) => ({ ...x, paid: true })) });
  const after = await getBooking(id);
  await logChange(current, after, by, 'extra time paid');
  return after;
}

/** the booking a Midtrans payment belongs to (its hold), or null */
export const findByMidtransOrder = (orderId) => findBy('midtransOrderId', orderId);
/** the booking a Xendit invoice belongs to (its hold), by our order id, or null */
export const findByXenditOrder = (orderId) => findBy('xenditOrderId', orderId);
/** notes the Xendit invoice opened for a hold */
export const setXenditInvoice = (id, invoiceId) => patch(id, { xenditInvoiceId: invoiceId });
/** the booking a Mayar payment request belongs to (its hold), by our order id, or null */
export const findByMayarOrder = (orderId) => findBy('mayarOrderId', orderId);
/** the hold a Mayar payment request (or its transaction) was opened for, or null */
export const findByMayarInvoice = async (id) => (await findBy('mayarInvoiceId', id)) || findBy('mayarTxId', id);
/** notes the Mayar payment request opened for a hold */
export const setMayarInvoice = (id, invoiceId, txId) => patch(id, { mayarInvoiceId: invoiceId, ...(txId ? { mayarTxId: txId } : {}) });
/** a booking waiting for its online payment, moved on to a new try (a new order id, the
 *  details as given now); its hour to pay doesn't start again */
export const updateHold = (id, fields) => logged(id, 'customer', 'payment tried again', async () => {
  await patch(id, withMoney(await getBooking(id), fields));
  return { id };
});
/** the booking (or hold) a PayPal order belongs to, or null */
export const findByPayPalOrder = (orderId) => findBy('paypalOrderId', orderId);

/** whether a hold's slot is still its own: unexpired, or expired with nobody in it since
 *  (a payment landing just after the hour, even once it's been cancelled for it, still counts) */
export async function holdStillFree(hold) {
  if (!hold) return false;
  if (hold.status === 'cancelled' && hold.cancelReason !== 'unpaid') return false;
  if (hold.status !== 'cancelled' && (!hold.holdUntil || Date.parse(hold.holdUntil) >= Date.now())) return true;
  if (!hold.date || !hold.time) return true; // an email reading holds no time
  const taken = new Set(await getTakenSlots(hold.date)); // (an expired hold isn't counted)
  return !footprintSlots(hold).some((s) => taken.has(s));
}

// A held booking whose payment has gone through: it becomes a real one — confirmed,
// paid, shown in the dashboard, and on the calendar (holds stay off it). Safe to call
// twice (the webhook and the visitor's own check can both land).
// Claims a one-time step (e.g. confirming one payment): true for the first caller only,
// even when two arrive together (Midtrans's notice and the visitor's own status check).
const claimedLocally = new Set();
export async function claimOnce(key) {
  if (db) {
    try { await db.collection('once').doc(key).create({ at: new Date().toISOString() }); return true; }
    catch (e) { if (e.code === 6 || /already exists/i.test(e.message)) return false; throw e; }
  }
  if (claimedLocally.has(key)) return false;
  claimedLocally.add(key);
  return true;
}

export const confirmPaidHold = (booking, payment) =>
  logged(booking.id, 'system', 'paid online', () => _confirmPaidHold(booking, payment));
async function _confirmPaidHold(booking, payment) {
  if (!booking.holdOnly) return booking;
  const fields = { status: 'confirmed', paymentStatus: 'paid', holdOnly: false, holdUntil: null, cancelReason: null, ...payment };
  // the other caller is confirming it right now: same result, without a second invite/message
  if (!(await claimOnce(`confirm_${booking.id}_${booking.midtransOrderId || booking.xenditOrderId || booking.mayarOrderId || booking.paypalOrderId || ''}`))) return { ...booking, ...fields };
  if (db && booking.date && booking.time) {
    // its time checked and confirmed in one transaction. The money has come in either way,
    // so if someone else has the time by now (a payment landing long after its hour) it's
    // still saved as paid, marked slotClash for her to sort out, never dropped.
    try {
      await onFreeTime({ date: booking.date, wanted: footprintSlots(booking), ignoreId: booking.id }, (t) => { t.update(docRef(booking.id), { ...fields, ...fresh_() }); });
    } catch (e) {
      if (e.code !== 'SLOT_TAKEN') throw e;
      console.error('[bookings] PAID BUT ITS TIME IS TAKEN, saved with slotClash:', booking.id);
      fields.slotClash = true;
      await patch(booking.id, fields);
    }
  } else {
    await patch(booking.id, fields);
  }
  const confirmed = { ...booking, ...fields };
  try {
    const eventId = await gcal.createEvent(confirmed);
    const transportIds = await gcal.createTransportEvents(confirmed);
    const cal = { ...(eventId ? { gcalEventId: eventId } : {}), ...(transportIds.length ? { gcalTransportIds: transportIds } : {}) };
    if (Object.keys(cal).length) { await patch(booking.id, cal); Object.assign(confirmed, cal); }
  } catch (e) { console.error('[bookings] calendar for paid booking failed:', e.message); }
  return confirmed;
}

// notes when something was sent for a booking (field → now)
async function stamp(id, field) {
  const at = new Date().toISOString();
  if (db) {
    const ref = docRef(id);
    if (!(await ref.get()).exists) return null;
    await ref.update({ [field]: at, updatedAt: at });
    return { id, [field]: at };
  }
  const all = readAll();
  const b = all.find((x) => x.id === id);
  if (!b) return null;
  b[field] = at;
  writeAll(all);
  return { id, [field]: at };
}

/** Admin sent the booking confirmation from their own WhatsApp (the dashboard's button) */
export const markWhatsAppConfirmed = (id) => stamp(id, 'waConfirmSentAt');

/** Admin asked for the payment from their own WhatsApp (the dashboard's "Ask to pay") */
export const markWhatsAppPayAsked = (id) => stamp(id, 'waPayAskSentAt');

/** The customer was emailed that their payment came through (server/mailer.js) */
export const markPaidEmailSent = (id) => stamp(id, 'paidEmailSentAt');

/** an unpaid hold whose payment window was closed or failed: the slot is free again
 *  (these are left out of the dashboard; the customer usually just tries again) */
export async function releaseHold(booking, reason = 'closed') {
  if (!booking.holdOnly || booking.status === 'cancelled') return;
  await logged(booking.id, 'system', 'payment window closed', async () => {
    await patch(booking.id, { status: 'cancelled', cancelReason: reason });
    return { id: booking.id };
  });
}

/** Cancels every booking still unpaid an hour after it was made (its holdUntil).
 *  Run before the dashboard lists bookings; returns how many were cancelled. */
export async function expireUnpaid() {
  const rows = db
    ? (await db.collection(COLLECTION).where('status', 'in', ['pending', 'awaiting_payment']).get()).docs.map((d) => d.data())
    : readAll();
  let n = 0;
  for (const b of rows.filter((x) => !fromTracker(x) && unpaidExpired(x))) {
    try {
      await logged(b.id, 'system', 'not paid in time', async () => {
        // a booking that put a hold on the calendar (a live session on a payment link) loses it too
        if (!b.holdOnly) await _updateStatus(b.id, 'cancelled');
        await patch(b.id, { status: 'cancelled', cancelReason: 'unpaid' });
        return { id: b.id };
      });
      n++;
    } catch (e) { console.error('[bookings] cancelling unpaid booking failed:', b.id, e.message); }
  }
  return n;
}

// A session (call, meetup, live) that has ended becomes Done by itself, so Orders, Sales
// and the calendar's colours don't wait for her to tick it. Only confirmed ones: a pending
// session (not paid, not settled) is left for her to decide. Half an hour after its end,
// in case it ran over (extra time she adds moves the end anyway).
const SESSION_SERVICES = new Set(['call', 'meetup']);
const DONE_AFTER_END_MS = 30 * 60_000;
/** the Jakarta time a session ends, in ms (NaN without a date and time) */
export const sessionEndOf = (b) => {
  if (!b?.date || !b?.time) return NaN;
  return Date.parse(`${b.date}T${b.time}:00+07:00`) + (b.durationMin > 0 ? b.durationMin : 60) * 60_000;
};
export const sessionOver = (b, now = Date.now()) => b?.status === 'confirmed' && SESSION_SERVICES.has(b.serviceId)
  && !b.holdOnly && !b.extraFor && sessionEndOf(b) + DONE_AFTER_END_MS <= now;

/** marks every confirmed session that is over as done; returns how many */
export async function completePastSessions(now = Date.now()) {
  const rows = db
    ? (await db.collection(COLLECTION).where('status', '==', 'confirmed').get()).docs.map((d) => d.data())
    : readAll();
  let n = 0;
  for (const b of rows.filter((x) => !fromTracker(x) && sessionOver(x, now))) {
    // (patch, not updateStatus: nothing to change in the calendar, and no email goes out)
    try {
      await patch(b.id, { status: 'done', autoDoneAt: new Date(now).toISOString() });
      await logChange(b, { ...b, status: 'done' }, 'system', 'session over');
      n++;
    } catch (e) { console.error('[bookings] marking session done failed:', b.id, e.message); }
  }
  return n;
}

/** Records that a notice went out for a booking (field → now): reminders, the owner's alerts */
export const markSent = (id, field) => stamp(id, field);

/** The bookings the timed checks look at (server/notices.js): sessions today or tomorrow
 *  (Jakarta dates) and orders from the last week. Two small queries, so a check every
 *  few minutes stays cheap however many bookings pile up over the years. */
export async function bookingsToWatch(now = Date.now()) {
  const day = (ms) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10); // Jakarta date
  const days = [day(now), day(now + 86_400_000)];
  const since = new Date(now - 7 * 86_400_000).toISOString();
  let rows;
  if (db) {
    const [a, b] = await Promise.all([
      db.collection(COLLECTION).where('date', 'in', days).get(),
      db.collection(COLLECTION).where('createdAt', '>=', since).get(),
    ]);
    rows = [...a.docs, ...b.docs].map((d) => d.data()).filter((x) => !fromTracker(x));
  } else {
    rows = readAll().filter((b) => !fromTracker(b) && (days.includes(b.date) || (b.createdAt || '') >= since));
  }
  return [...new Map(rows.map((b) => [b.id, b])).values()];
}

/** Lets go of a claim (claimOnce) whose step didn't happen, so it can be tried again */
export async function releaseClaim(key) {
  if (db) { try { await db.collection('once').doc(key).delete(); } catch (e) { console.error('[bookings] release claim failed:', key, e.message); } return; }
  claimedLocally.delete(key);
}

/** one booking by id, or null */
export async function getBooking(id) {
  if (db) { await ensureMerged(); const snap = await docRef(id).get(); return snap.exists ? snap.data() : null; }
  return readAll().find((b) => b.id === id) || null;
}

// ---- the old tracker, brought in once (POST /api/admin/import) ----
// Past orders arrive as finished records: no calendar entry, no email, no WhatsApp. Each
// row's id is worked out from its contents (by the server's caller), so uploading the
// same file again adds nothing twice. Rows already there are skipped.
const WRITE_CHUNK = 450; // a Firestore batch takes up to 500 writes
function readImports() {
  localOnly('bookings');
  try { return JSON.parse(fs.readFileSync(IMPORTS_FILE, 'utf8') || '[]'); } catch { return []; }
}
function writeImports(list) { ensure(); fs.writeFileSync(IMPORTS_FILE, JSON.stringify(list, null, 2)); }

/** saves a chunk of imported orders (each with its id); returns { added, skipped } */
export async function importOrders(batchId, rows, { fileName = '' } = {}) {
  if (!rows.length) return { added: 0, skipped: 0 };
  rows.forEach((r) => { if (typeof r.amount !== 'number') Object.assign(r, moneyFields(r)); checkFields(r, { whole: true }); });
  const letter = (r) => SERVICE_LETTER[r.serviceId] || 'X';
  if (db) {
    await ensureMerged();
    const snaps = await db.getAll(...rows.map((r) => docRef(r.id)));
    const have = new Set(snaps.filter((s) => s.exists).map((s) => s.id));
    const fresh = rows.filter((r) => !have.has(r.id));
    if (fresh.length) {
      // one block of booking numbers for the whole chunk, in one transaction
      const counter = db.collection('counters').doc('bookingRef');
      const start = await db.runTransaction(async (t) => {
        const snap = await t.get(counter);
        const n = snap.exists ? snap.data().n || 0 : 0;
        t.set(counter, { n: n + fresh.length });
        return n + 1;
      });
      fresh.forEach((r, i) => { r.ref = `${letter(r)}-${start + i}`; });
      for (let i = 0; i < fresh.length; i += WRITE_CHUNK) {
        const batch = db.batch();
        fresh.slice(i, i + WRITE_CHUNK).forEach((r) => batch.set(docRef(r.id), { ...r, ...fresh_() }));
        await batch.commit();
      }
    }
    // (an import that added nothing, the same file a second time, isn't listed)
    if (!fresh.length) return { added: 0, skipped: rows.length };
    const metaRef = db.collection('imports').doc(batchId);
    const meta = (await metaRef.get()).data();
    await metaRef.set({
      id: batchId,
      createdAt: meta?.createdAt || new Date().toISOString(),
      fileName: meta?.fileName || String(fileName).slice(0, 160),
      count: (meta?.count || 0) + fresh.length,
      skipped: (meta?.skipped || 0) + (rows.length - fresh.length),
    });
    return { added: fresh.length, skipped: rows.length - fresh.length };
  }
  const all = readAll();
  const have = new Set(all.map((b) => b.id));
  const fresh = rows.filter((r) => !have.has(r.id));
  let n = all.reduce((max, b) => Math.max(max, Number((b.ref || '').match(REF_PATTERN)?.[1] || 0)), 0);
  fresh.forEach((r) => { r.ref = `${letter(r)}-${++n}`; });
  if (!fresh.length) return { added: 0, skipped: rows.length };
  writeAll([...all, ...fresh]);
  const list = readImports();
  const meta = list.find((m) => m.id === batchId);
  if (meta) { meta.count += fresh.length; meta.skipped = (meta.skipped || 0) + rows.length - fresh.length; }
  else list.push({ id: batchId, createdAt: new Date().toISOString(), fileName: String(fileName).slice(0, 160), count: fresh.length, skipped: rows.length - fresh.length });
  writeImports(list);
  return { added: fresh.length, skipped: rows.length - fresh.length };
}

/** the imports made so far, newest first: { id, createdAt, fileName, count } */
export async function listImports() {
  const list = db ? (await db.collection('imports').get()).docs.map((d) => d.data()) : readImports();
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** takes one import back out: exactly the orders it added; returns how many */
export async function undoImport(batchId, { by } = {}) {
  let removed;
  if (db) {
    await ensureMerged();
    const snap = await db.collection(COLLECTION).where('importBatch', '==', batchId).get();
    const docs = snap.docs.filter((d) => fromTracker(d.data())); // (only ever the tracker's rows)
    for (let i = 0; i < docs.length; i += WRITE_CHUNK) {
      const batch = db.batch();
      docs.slice(i, i + WRITE_CHUNK).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await db.collection('imports').doc(batchId).delete();
    await db.collection('meta').doc('bookingsReset').set({ at: nowIso(), why: `import ${batchId} undone` });
    removed = docs.length;
  } else {
    const all = readAll();
    const keep = all.filter((b) => !(fromTracker(b) && b.importBatch === batchId));
    writeAll(keep);
    writeImports(readImports().filter((m) => m.id !== batchId));
    removed = all.length - keep.length;
  }
  // one note for the whole import taken out (not one per row)
  await writeHistory({ at: new Date().toISOString(), by: String(by || 'system').slice(0, 120), action: 'import undone', bookingId: `import:${batchId}`, bookingRef: null, changes: {}, removed });
  return removed;
}

// One-time: amount + currency on bookings saved before they existed, worked out from their
// price / amountDue / service name. Only adds those two fields (never changes or removes
// anything), skips any booking that has them already (so it can run again safely).
// `dryRun`: only counts. Returns what it found.
export async function backfillMoney({ dryRun = true } = {}) {
  const report = { dryRun, total: 0, alreadyHad: 0, filled: 0, from: { amountDue: 0, price: 0, serviceName: 0 }, noPrice: 0, unparseable: [] };
  const work = [];
  const look = (b, where) => {
    report.total++;
    if (typeof b.amount === 'number' && b.currency) { report.alreadyHad++; return; }
    const m = moneyFrom(b);
    if (m) { report.from[m.from]++; work.push({ id: b.id, where, amount: m.amount, currency: m.currency }); return; }
    const hasText = [b.price, b.amountDue].some((v) => v !== undefined && v !== null && String(v).trim() !== '');
    if (hasText) report.unparseable.push({ id: b.id, ref: b.ref || '', price: b.price ?? null, amountDue: b.amountDue ?? null });
    else report.noPrice++;
  };
  if (db) {
    await ensureMerged();
    (await db.collection(COLLECTION).get()).docs.forEach((d) => look({ ...d.data(), id: d.id }, COLLECTION));
  } else {
    readAll().forEach((b) => look(b, 'file'));
  }
  report.filled = dryRun ? 0 : work.length;
  report.wouldFill = work.length;
  if (dryRun || !work.length) return report;
  if (db) {
    for (let i = 0; i < work.length; i += WRITE_CHUNK) {
      const batch = db.batch();
      work.slice(i, i + WRITE_CHUNK).forEach((w) => batch.update(db.collection(w.where).doc(w.id), { amount: w.amount, currency: w.currency, ...fresh_() }));
      await batch.commit();
    }
  } else {
    const all = readAll();
    const byId = new Map(work.map((w) => [w.id, w]));
    all.forEach((b) => { const w = byId.get(b.id); if (w) { b.amount = w.amount; b.currency = w.currency; } });
    writeAll(all);
  }
  return report;
}

// ---- the Backup page ----
/** every change ever noted, oldest first (for the backup file) */
export async function getAllHistory() {
  const rows = db ? (await db.collection(HISTORY).get()).docs.map((d) => d.data()) : (() => { try { return readHistory(); } catch { return []; } })();
  return rows.sort((x, y) => (x.at || '').localeCompare(y.at || ''));
}
/** how many bookings and noted changes there are (Firestore counts them without reading each) */
export async function counts() {
  if (db) {
    const [b, h] = await Promise.all([db.collection(COLLECTION).count().get(), db.collection(HISTORY).count().get()]);
    return { bookings: b.data().count, history: h.data().count };
  }
  let history = 0;
  try { history = readHistory().length; } catch { /* none yet */ }
  return { bookings: readAll().length, history };
}
