// A booking's money as numbers: `amount` (whole rupiah for IDR, dollars with cents for USD)
// and `currency` ('IDR' | 'USD'). They're worked out from what was saved before them, in
// the same order the dashboard always read it (components/Dashboard/lib/format.ts):
// what was charged online (amountDue: Midtrans rupiah, PayPal "45.00" dollars), else the
// price text ("Rp 300000", "$20"), else a price written in the service name. The old
// `price` text is still written alongside, so older code keeps working.

// the first money token in a text: "Rp 315.000", "Rp 250K", "$20"
const priceToken = (s) => {
  if (!s) return null;
  const m = String(s).match(/Rp\s?[\d.,]+\s?(?:K|JT|jt|rb|RB)?|\$\s?[\d.,]+/);
  return m ? m[0] : null;
};

export function parseToken(token) {
  if (!token) return null;
  if (token.includes('$')) {
    const n = parseFloat(token.replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? { amount: Math.round(n * 100) / 100, currency: 'USD' } : null;
  }
  const m = token.match(/Rp\s?([\d.,]+)\s?(K|JT|jt|rb|RB)?/);
  if (!m) return null;
  const num = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  const suffix = (m[2] || '').toLowerCase();
  const mult = suffix === 'jt' ? 1_000_000 : (suffix === 'k' || suffix === 'rb') ? 1_000 : 1;
  return { amount: Math.round(num * mult), currency: 'IDR' };
}

/** { amount, currency, from } for a booking, or null when nothing in it says the price.
 *  `from`: 'amountDue' | 'price' | 'serviceName' */
export function moneyFrom(b) {
  const due = Number(b?.amountDue);
  if (b?.amountDue !== null && b?.amountDue !== undefined && b?.amountDue !== '' && Number.isFinite(due) && due > 0) {
    const currency = b.market === 'ID' ? 'IDR' : 'USD';
    return { amount: currency === 'IDR' ? Math.round(due) : Math.round(due * 100) / 100, currency, from: 'amountDue' };
  }
  const p = parseToken(priceToken(b?.price));
  if (p) return { ...p, from: 'price' };
  const s = parseToken(priceToken(b?.serviceName));
  if (s) return { ...s, from: 'serviceName' };
  return null;
}

/** the fields to save with a booking: { amount, currency } (or nothing when unknown) */
export function moneyFields(b) {
  const m = moneyFrom(b);
  return m ? { amount: m.amount, currency: m.currency } : {};
}
