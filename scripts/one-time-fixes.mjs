// Two one-time clean-ups of older bookings, run from this machine on request (they used to be
// buttons on the admin's Import tracker page). Both are safe to run again: once done, there's
// nothing left for them to change.
//
//   node scripts/one-time-fixes.mjs prices check        how many bookings have no amount + currency yet
//   node scripts/one-time-fixes.mjs prices apply        fills them in from the price text (adds only)
//   node scripts/one-time-fixes.mjs live-to-call check  how many bookings are still saved as the Live Session
//   node scripts/one-time-fixes.mjs live-to-call apply  makes them a Call (Global), one history line each
//
// The database is the one in service-account.json (or FIREBASE_SERVICE_ACCOUNT); without
// either it works on the local files in server/data.

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [fix, mode] = process.argv.slice(2);
if (!['prices', 'live-to-call'].includes(fix) || !['check', 'apply'].includes(mode)) {
    console.error('Usage: node scripts/one-time-fixes.mjs prices|live-to-call check|apply');
    process.exit(1);
}
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    const key = path.join(ROOT, 'service-account.json');
    if (fs.existsSync(key)) process.env.FIREBASE_SERVICE_ACCOUNT = fs.readFileSync(key, 'utf8');
    else console.log('No service-account.json: using the local files in server/data');
}
const store = await import(pathToFileURL(path.join(ROOT, 'server/bookingStore.js')).href);
const dryRun = mode === 'check';

if (fix === 'prices') {
    const r = await store.backfillMoney({ dryRun });
    console.log(`${r.total} bookings: ${r.alreadyHad} have amount + currency already; ${dryRun ? 'would fill' : 'filled'} ${r.wouldFill}`
        + ` (from amount due ${r.from.amountDue}, price ${r.from.price}, service name ${r.from.serviceName}); no price at all ${r.noPrice}`);
    if (r.unparseable.length) console.log(`Price text it can't read (${r.unparseable.length}): ${r.unparseable.map((u) => `${u.ref || u.id} "${u.price ?? u.amountDue}"`).join('; ')}`);
} else {
    const r = await store.liveToCall({ dryRun, by: 'one-time script' });
    console.log(`${r.found} bookings still saved as the Live Session${dryRun ? '' : `; ${r.changed} are now a Call (Global)`}`);
    r.sample.forEach((b) => console.log(`  ${b.ref || b.id} · ${b.date}`));
}
if (dryRun) console.log('Nothing changed (check). Run with "apply" to make the change.');
process.exit(0);
