import type { Booking } from '../../../services/booking';

// What happens to orders by itself (and what waits for Mayanov), in plain words: the
// "Order rules" page lists them all, and a booking's popup shows the ones that apply to it.
//
// These describe the server's rules; keep them in step when one changes:
//   1 hour to pay ............ server/bookingStore.js PAY_WITHIN_MIN, expireUnpaid
//   done after a session ..... server/bookingStore.js DONE_AFTER_END_MS, completePastSessions
//   rest / travel around ..... server/bookingStore.js SESSION_BUFFER_MIN, TRAVEL_BEFORE_MIN/AFTER
//   when readings are due .... server/promise.js PROMISE (and lib/format PROMISE)
//   emails and reminders ..... server/notices.js
//   bookable hours ........... services/booking.ts SLOT_TIMES, CLOSING_TIME

export type RuleGroup = { title: string; rules: { head: string; body: string }[] };

export const RULE_GROUPS: RuleGroup[] = [
    {
        title: 'Paying',
        rules: [
            { head: 'Global bookings have 1 hour to pay', body: 'A Global booking (PayPal or a payment link) waits as Pending, its time held. Not paid within an hour of booking, it cancels itself and the time is free again.' },
            { head: 'Indonesian bookings wait for you', body: "An Indonesian booking never cancels itself. It stays Not paid until you mark it paid (or cancel it), so ask on WhatsApp and decide." },
            { head: 'Paid late still counts', body: 'A reading that was cancelled for not being paid comes back as soon as you mark it paid, with its due time counted from then.' },
            { head: 'Paid confirms it', body: "Marking a Global booking paid confirms it. For a Call or Meetup, that's also when the calendar invite (and Meet link) goes to the customer." },
        ],
    },
    {
        title: 'When readings are due',
        rules: [
            { head: '3-Card Spread and 5-Card Deep: within 24 hours', body: 'Counted from when it was paid. Older orders only: they are no longer sold.' },
            { head: 'New Year Reading: 2 working days', body: 'Counted from when it was paid; Saturdays and Sundays (Jakarta) are skipped.' },
            { head: 'Chat: within 6 hours', body: "Your own target (the site doesn't promise one)." },
            { head: 'You get a warning', body: 'An email and a calendar alert 5 hours before a reading is due (2 hours for a chat), if it isn’t marked sent yet. Orders turns it amber when it gets close.' },
        ],
    },
    {
        title: 'Sessions',
        rules: [
            { head: 'Bookable 11:00 to 19:30 (Jakarta)', body: 'Every 30 minutes, plus right after a booked call’s 15-minute break. A session must end by 20:00.' },
            { head: 'Breathing room after Calls', body: '15 minutes after each is kept free, so nothing can be booked straight after.' },
            { head: 'Travel round a Meetup or an Event', body: '1 hour before and 30 minutes after are kept free for getting there and back.' },
            { head: 'Your Google Calendar counts', body: 'Anything that makes you busy in your calendar blocks those times on the site too.' },
            { head: 'Done by itself', body: 'A confirmed session is marked Done 30 minutes after it ends. A Pending one (not paid) is left for you to decide.' },
            { head: 'Extra time', body: 'Extra time you add moves the end and is kept as its own line with its own price and Paid switch.' },
        ],
    },
    {
        title: 'Emails that go out by themselves',
        rules: [
            { head: 'To you', body: 'When something is paid on the site, and when a reading is due soon and not sent yet.' },
            { head: 'To Global customers', body: 'A reminder the day before a Call and an hour before (with the Meet link), and a note if you move or cancel their session.' },
            { head: 'Indonesian customers', body: 'Get nothing by email: they’re looked after on WhatsApp, with the buttons in each booking.' },
        ],
    },
    {
        title: 'When the checks run',
        rules: [
            { head: 'Whenever the dashboard is open', body: 'Cancelling bookings not paid in time, marking sessions done, reading back calendar changes and sending timed emails all run when the dashboard loads.' },
            { head: 'And on the scheduled check', body: 'Once the every-few-minutes check is set up, they also happen with nobody looking.' },
        ],
    },
];

const SESSIONS = new Set(['call', 'meetup']);
const jktTime = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });

/** the rules that apply to this booking right now, a short line each */
export function bookingRules(b: Booking, now = Date.now()): string[] {
    const out: string[] = [];
    if (b.extraFor) return out;
    const paid = b.paymentStatus === 'paid';
    const cancelled = b.status === 'cancelled';
    const timed = !!(b.date && b.time);
    const hold = Date.parse(b.holdUntil || '');

    if (cancelled) {
        if (b.cancelReason === 'unpaid') out.push(timed ? 'Cancelled by itself: not paid within 1 hour of booking.' : 'Cancelled by itself: not paid within 1 hour. Marking it paid brings it back.');
        return out;
    }
    if (!paid) {
        if (Number.isFinite(hold)) out.push(hold > now ? `Cancels itself at ${jktTime(hold)} if it isn't paid by then (1 hour to pay).` : 'Past its hour to pay: it cancels at the next check unless you mark it paid.');
        else if (b.market === 'ID') out.push("Indonesian bookings don't cancel themselves: it waits until you mark it paid or cancel it.");
    }
    if (timed && SESSIONS.has(b.serviceId)) {
        if (b.status === 'done' && b.autoDoneAt) out.push('Marked done by itself, 30 minutes after it ended.');
        else if (b.status === 'confirmed') out.push('Marked done by itself 30 minutes after it ends.');
        else if (b.status === 'pending') out.push("Not marked done by itself while it's pending: you decide.");
        if (b.serviceId === 'meetup') out.push('1 hour before and 30 minutes after are kept free for travel.');
        else out.push('15 minutes after it are kept free.');
    }
    if (!timed && paid && b.status !== 'done') {
        const rule = b.serviceId === 'newyear' ? '2 working days' : b.serviceId === 'chat' ? '6 hours' : '24 hours';
        out.push(`Due within ${rule} of payment; you get an email ${b.serviceId === 'chat' ? '2' : '5'} hours before.`);
    }
    return out;
}
