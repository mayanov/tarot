// One-time clean-ups of older bookings, run from this machine on request. Safe to run again:
// once done, there's nothing left to change. (Live Session → Call ran on 2026-12-04 and
// is gone: nothing is saved as 'live' any more, and the server refuses it.)
//
//   node scripts/one-time-fixes.mjs prices check   how many bookings have no amount + currency yet
//   node scripts/one-time-fixes.mjs prices apply   fills them in from the price text (adds only)
//   node scripts/one-time-fixes.mjs newyear check  how many bookings are still the old "special" (Edisi Spesial)
//   node scripts/one-time-fixes.mjs newyear apply  makes them the New Year Reading (one history line each)
//
// The database: FIREBASE_SERVICE_ACCOUNT, else the key in ~/.mayanov/mayanov-tarot-key.json
// (the real one, kept outside the repo); without either, the local files in server/data.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [fix, mode] = process.argv.slice(2);
if (!['prices', 'newyear'].includes(fix) || !['check', 'apply'].includes(mode)) {
    console.error('Usage: node scripts/one-time-fixes.mjs prices|newyear check|apply');
    process.exit(1);
}
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    const key = path.join(os.homedir(), '.mayanov/mayanov-tarot-key.json');
    if (fs.existsSync(key)) process.env.FIREBASE_SERVICE_ACCOUNT = fs.readFileSync(key, 'utf8');
    else console.log('No database key: using the local files in server/data');
}
const store = await import(pathToFileURL(path.join(ROOT, 'server/bookingStore.js')).href);
const dryRun = mode === 'check';

if (fix === 'prices') {
    const r = await store.backfillMoney({ dryRun });
    console.log(`${r.total} bookings: ${r.alreadyHad} have amount + currency already; ${dryRun ? 'would fill' : 'filled'} ${r.wouldFill}`
        + ` (from amount due ${r.from.amountDue}, price ${r.from.price}, service name ${r.from.serviceName}); no price at all ${r.noPrice}`);
    if (r.unparseable.length) console.log(`Price text it can't read (${r.unparseable.length}): ${r.unparseable.map((u) => `${u.ref || u.id} "${u.price ?? u.amountDue}"`).join('; ')}`);
} else {
    // the Edisi Spesial was only ever the New Year Reading: it's that service now
    const old = (await store.getAllBookings()).filter((b) => b.serviceId === 'special');
    console.log(`${old.length} bookings still saved as "special": ${old.map((b) => `${b.ref || b.id} (${String(b.createdAt || '').slice(0, 10)})`).join(', ') || 'none'}`);
    if (!dryRun) for (const b of old) await store.updateDetails(b.id, { serviceId: 'newyear' }, { by: 'one-time script' });
    if (!dryRun) console.log(`${old.length} are now the New Year Reading`);
}
if (dryRun) console.log('Nothing changed (check). Run with "apply" to make the change.');
process.exit(0);
