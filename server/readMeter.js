// Counts the database reads this server makes, per day, so the admin can warn before the
// free plan's 50,000 reads a day run out (and slow its own checks down near the end). The
// day is Google's: it starts at midnight in California (15:00 in Jakarta), when the free
// reads start again. It counts what our code reads (every get, query and transaction read,
// at least 1 each, as Firestore bills them), not the Firebase console's own figure, so it's
// close but not exact.
//
// Counted here in memory, then added to meta/reads_<day> at most every 20 seconds (one
// write each time), and read back with the admin's every-minute housekeeping.

import * as gcf from '@google-cloud/firestore';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

export const DAILY_FREE_READS = 50_000;
const dayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

let pending = 0;
let pendingDay = dayKey();
let lastFlush = 0;
let flushing = null;

export function countReads(n) {
  const day = dayKey();
  if (day !== pendingDay) { pending = 0; pendingDay = day; }
  pending += Math.max(1, n || 0);
  if (Date.now() - lastFlush > 20_000) flushReads().catch(() => { /* next time */ });
}

/** adds what's been counted to today's total (awaited by the admin's housekeeping) */
export async function flushReads() {
  if (flushing) return flushing;
  if (!pending) return;
  const n = pending, day = pendingDay;
  pending = 0;
  lastFlush = Date.now();
  flushing = getFirestore().collection('meta').doc(`reads_${day}`)
    .set({ n: FieldValue.increment(n), day }, { merge: true })
    .catch((e) => { pending += n; throw e; })
    .finally(() => { flushing = null; });
  return flushing;
}

/** today's reads so far (about), or null if it can't be read */
export async function readsToday() {
  try {
    await flushReads();
    const snap = await getFirestore().collection('meta').doc(`reads_${dayKey()}`).get();
    return (snap.exists ? snap.data().n || 0 : 0) + pending;
  } catch { return null; }
}

// every read the server makes goes through these, so they're counted here once
let installed = false;
export function installReadMeter() {
  if (installed) return;
  installed = true;
  const wrap = (proto, name, count) => {
    const orig = proto?.[name];
    if (typeof orig !== 'function') return;
    proto[name] = async function (...args) {
      const out = await orig.apply(this, args);
      try { countReads(count(out, args)); } catch { /* never in the way */ }
      return out;
    };
  };
  const sizeOf = (snap) => (snap && typeof snap.size === 'number' ? snap.size : 1);
  wrap(gcf.Query?.prototype, 'get', (snap) => sizeOf(snap));
  wrap(gcf.DocumentReference?.prototype, 'get', () => 1);
  wrap(gcf.Firestore?.prototype, 'getAll', (docs) => (Array.isArray(docs) ? docs.length : 1));
  wrap(gcf.Transaction?.prototype, 'get', (snap) => sizeOf(snap));
  // a count() asks for 1 read per 1,000 documents counted
  wrap(gcf.AggregateQuery?.prototype, 'get', (snap) => Math.ceil(((snap?.data?.().count) || 0) / 1000));
}
