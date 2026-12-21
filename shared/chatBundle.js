// A chat bundle: a Chat bought with more than one question (3, or "Buy 3, get 5"). The
// customer can ask one now and keep the rest for later, with no expiry (Sasa, 2026-12-21).
// The one place the server (server/bookingStore.js, server/promise.js) and the admin
// (Orders, the booking popup, the customer popup) read a bundle's balance from.
//
// Saved on the booking:
//   qDone     [{ asked, at }]  each question answered: when it was asked (null: the first,
//                              asked when they paid) and when it was answered
//   qAskedAt  ISO | null       the question waiting for an answer, after the first: when it
//                              was asked; null: none waiting (they still have some left)
//
// Bundles bought before this was built count as all used (Sasa, 2026-12-21): they have no
// qDone and were made before BUNDLE_TRACK_FROM, so nothing in the database changes.

export const BUNDLE_TRACK_FROM = '2026-12-21T08:23:00.000Z';

/** how many questions a chat was bought with (0: not a chat) */
export function questionsOf(b) {
  if (b?.serviceId !== 'chat') return 0;
  const n = String(b.serviceName || '');
  const promo = n.match(/(?:dapat|get)\s*(\d+)/i);
  if (promo) return Number(promo[1]);
  const m = n.match(/(\d+)\s*(?:pertanyaan|questions?)/i);
  return m ? Number(m[1]) : 1;
}

/** a bundle whose questions are counted one by one (bought from BUNDLE_TRACK_FROM on) */
export function tracksQuestions(b) {
  if (!b || b.source === 'import' || questionsOf(b) < 2) return false;
  return Array.isArray(b.qDone) || (b.createdAt || '') >= BUNDLE_TRACK_FROM;
}

/** a counted bundle's balance (null for anything else):
 *  total, used, left; open: a question is waiting for an answer, asked at askedAt */
export function bundleState(b) {
  if (!tracksQuestions(b)) return null;
  const total = questionsOf(b);
  const done = Array.isArray(b.qDone) ? b.qDone : [];
  const used = Math.min(done.length, total);
  const open = used < total && (used === 0 || !!b.qAskedAt);
  const askedAt = !open ? null : used === 0 ? (b.qAskedAt || b.paidAt || b.createdAt || null) : b.qAskedAt;
  return { total, used, left: total - used, open, askedAt, done };
}
