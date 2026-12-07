// The fixed values a booking's coded fields can have: the one list for the server (which
// refuses anything else, see checkFields) and the admin (whose types come from here, see
// services/booking.ts). Firestore has no enum type, so they're saved as text; this list is
// what keeps them to these values.

/** what was booked: the eight services (Sasa, 2026-12-04). The website's "Live Session" is
 *  saved as a call with market Global. A tip isn't a service: it's `tip` on the booking */
export const SERVICE_IDS = /** @type {const} */ ([
  'call', 'chat', 'meetup', 'newyear', '3card', '5card', 'payl', 'event',
  // Monthly zodiac: a service of its own, but never booked on the website or added in the
  // admin (only from the old tracker)
  'zodiac',
  // Call bundle: 11 calls bought at once (no longer sold); only from the old tracker. The
  // calls used from it are Calls at no charge, linked to it (bundleRef)
  'bundle',
  // only from the old tracker, until Sasa decides what it becomes
  'other',
]);
/** the eight on offer (the admin's Add booking, reports) */
export const OFFERED_SERVICE_IDS = /** @type {const} */ (['call', 'chat', 'meetup', 'newyear', '3card', '5card', 'payl', 'event']);
export const STATUSES = /** @type {const} */ (['pending', 'confirmed', 'done', 'cancelled']);
export const PAYMENT_STATUSES = /** @type {const} */ (['unpaid', 'paid']);
export const CURRENCIES = /** @type {const} */ (['IDR', 'USD']);
export const MARKETS = /** @type {const} */ (['ID', 'Global']);
/** how it came in: on the website (no source), added in the admin, or from the old tracker */
export const SOURCES = /** @type {const} */ (['manual', 'import']);
/** why it was cancelled by the system: not paid in time, closed, payment failed */
export const CANCEL_REASONS = /** @type {const} */ (['unpaid', 'closed', 'failed']);

/** each coded field and its values; empty (undefined/null) is fine for the ones that may be */
const FIELDS = {
  serviceId: { values: SERVICE_IDS, required: true },
  status: { values: STATUSES, required: true },
  paymentStatus: { values: PAYMENT_STATUSES, required: true },
  currency: { values: CURRENCIES },
  market: { values: MARKETS },
  source: { values: SOURCES },
  cancelReason: { values: CANCEL_REASONS },
};

/**
 * Throws (code 'BAD_FIELD') if any coded field given is not one of its values.
 * `whole`: a whole booking (its required fields must be there); otherwise only the fields given.
 * @param {Record<string, unknown>} b
 * @param {{ whole?: boolean }} [opts]
 */
export function checkFields(b, { whole = false } = {}) {
  for (const [field, { values, required }] of Object.entries(FIELDS)) {
    const has = Object.prototype.hasOwnProperty.call(b, field);
    if (!has && !(whole && required)) continue;
    const v = b[field];
    if ((v === undefined || v === null) && !required) continue;
    if (!/** @type {readonly unknown[]} */ (values).includes(v)) {
      const e = new Error(`${field} can't be "${v ?? ''}": it must be one of ${values.join(', ')}`);
      // @ts-ignore
      e.code = 'BAD_FIELD';
      throw e;
    }
  }
}
