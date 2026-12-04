// Fills the test site's database with the setup it needs from the real one, and nothing
// else: the admins (to sign in), the settings, the public events list and the counters.
// No bookings, no booking history, no imports: no customer data ever goes to the test site.
//
//   node scripts/seed-test-db.mjs <real-key.json> <test-key.json>          what it would copy
//   node scripts/seed-test-db.mjs <real-key.json> <test-key.json> --write  copies it
//
// The real database is only read. The test one must be another Firebase project.

import fs from 'fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const [realPath, testPath, flag] = process.argv.slice(2);
if (!realPath || !testPath) {
    console.error('Usage: node scripts/seed-test-db.mjs <real-key.json> <test-key.json> [--write]');
    process.exit(1);
}
const realKey = JSON.parse(fs.readFileSync(realPath, 'utf8'));
const testKey = JSON.parse(fs.readFileSync(testPath, 'utf8'));
if (realKey.project_id === testKey.project_id) throw new Error('Both keys are the same project: the test database must be a different one');
if (testKey.project_id === 'mayanov-dashboard') throw new Error('The second key is the real database');

const real = getFirestore(initializeApp({ credential: cert(realKey) }, 'real'));
const test = getFirestore(initializeApp({ credential: cert(testKey) }, 'test'));

// setup only (every other collection, bookings above all, stays behind)
const COPY = ['admin_users', 'meta', 'events', 'counters'];

for (const name of COPY) {
    const snap = await real.collection(name).get();
    console.log(`${name}: ${snap.size} document${snap.size === 1 ? '' : 's'}`);
    if (flag !== '--write') continue;
    for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = test.batch();
        snap.docs.slice(i, i + 400).forEach((d) => batch.set(test.collection(name).doc(d.id), d.data()));
        await batch.commit();
    }
}
console.log(flag === '--write' ? `Copied into ${testKey.project_id}.` : `Nothing copied yet (add --write). From ${realKey.project_id} to ${testKey.project_id}.`);
process.exit(0);
