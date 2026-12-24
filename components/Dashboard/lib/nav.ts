// Opening one screen's details from another: a booking's details ask for its customer's
// (Customers listens and opens them; the dashboard switches to Customers).
export const OPEN_CUSTOMER = 'mt:open-customer';
let pending: string | null = null;
/** open the customer this booking belongs to */
export const openCustomerOf = (bookingId: string) => {
    pending = bookingId;
    window.dispatchEvent(new Event(OPEN_CUSTOMER));
};
/** the booking whose customer is waiting to be opened (once) */
export const takePendingCustomer = () => { const p = pending; pending = null; return p; };

// a booking's details ask for a paper (a new quotation, invoice or receipt, or one to look
// at): Quotes & invoices opens it in its editor; the dashboard switches there
export const OPEN_PAPER = 'mt:open-paper';
let pendingPaper: import('./papers').Paper | null = null;
export const openPaper = (p: import('./papers').Paper) => {
    pendingPaper = p;
    window.dispatchEvent(new Event(OPEN_PAPER));
};
export const takePendingPaper = () => { const p = pendingPaper; pendingPaper = null; return p; };

// a New Year Reading's booking asks for its reading maker (from Orders, Today or a booking's
// details): the dashboard opens the maker for it, with a way back to where it came from
export const OPEN_NEW_YEAR = 'mt:open-new-year';
let pendingNewYear: import('../../../services/booking').Booking | null = null;
// opts.page: a sent one opens at that page (0-5); opts.maker: the maker, even for a sent one
let pendingNyOpts: { page?: number; maker?: boolean } = {};
export const openNewYearReading = (b: import('../../../services/booking').Booking, opts: { page?: number; maker?: boolean } = {}) => {
    pendingNewYear = b;
    pendingNyOpts = opts;
    window.dispatchEvent(new Event(OPEN_NEW_YEAR));
};
export const takePendingNewYear = () => { const b = pendingNewYear; pendingNewYear = null; return b; };
export const takePendingNewYearOpts = () => { const o = pendingNyOpts; pendingNyOpts = {}; return o; };

/** how a New Year Reading's draft stands, in a few words (null: nothing written yet) */
export const newYearDraftNote = (b: import('../../../services/booking').Booking): string | null => {
    const r = b.newYearReading;
    if (!r) return null;
    const written = (r.texts || []).filter((x) => x.trim()).length;
    const points = (r.points || []).filter((x) => x.trim()).length;
    if (!written && !points && !(r.name || '').trim()) return null;
    return written ? `Draft · ${written} of 8 written` : `Draft · ${points} of 8 points in`;
};

/** a New Year Reading that was sent (or marked done) with its 8 paragraphs written: Open
 *  reading shows the finished pages, not the maker */
export const newYearIsFinished = (b: import('../../../services/booking').Booking) => {
    const r = b.newYearReading;
    return !!(r?.sentAt || b.status === 'done') && (r?.texts || []).filter((x) => x.trim()).length === 8;
};
