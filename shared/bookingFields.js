// The fixed values a booking's coded fields can have: the one list for the server (which
// refuses anything else, see checkFields) and the admin (whose types come from here, see
// services/booking.ts). Firestore has no enum type, so they're saved as text; this list is
// what keeps them to these values.

/** what was booked. The website's "Live Session" is saved as a call with market Global */
export const SERVICE_IDS = /** @type {const} */ ([
  'chat', 'call', 'meetup', 'special', '3card', '5card', 'payl', 'event',
  // from the old tracker only (never booked on the site or added in the admin)
  'tip', 'zodiac', 'other',
]);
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
