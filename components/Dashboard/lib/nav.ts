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
