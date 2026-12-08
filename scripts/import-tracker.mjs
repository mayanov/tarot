// The old tracker (the Google Sheet's "Master" tab, downloaded as CSV), brought into the
// bookings once, from this machine (on request; there's no admin page for it). The rules are
// in components/Dashboard/lib/trackerImport.ts (written out in docs/tracker-import.md); each
// order is saved as a finished past order, source 'import', so no email, calendar entry,
// reminder or to-do ever comes from it.
//
//   node scripts/import-tracker.mjs check <file.csv>            what would come in (no database)
//   node scripts/import-tracker.mjs dry   <file.csv>            + what the database has already (reads only)
//   node scripts/import-tracker.mjs write <file.csv> [batchId]  saves them, as one import
//   node scripts/import-tracker.mjs undo  <batchId>             takes that import back out
//
// The database: FIREBASE_SERVICE_ACCOUNT, else the key in ~/.mayanov/mayanov-tarot-key.json. The CSV
// holds customer details: keep it outside the repo. Each row's id comes from its contents,
// so running "write" twice adds nothing twice.

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath, pathToFileURL } from 'url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [mode, arg, givenBatch] = process.argv.slice(2);
if (!['check', 'dry', 'write', 'undo'].includes(mode) || !arg) {
    console.error('Usage: node scripts/import-tracker.mjs check|dry|write <file.csv> [batchId]  ·  undo <batchId>');
    process.exit(1);
}

const useDatabase = async () => {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
        const key = path.join(os.homedir(), '.mayanov/mayanov-tarot-key.json');
        if (!fs.existsSync(key)) throw new Error('No ~/.mayanov/mayanov-tarot-key.json (or FIREBASE_SERVICE_ACCOUNT) for the database');
        process.env.FIREBASE_SERVICE_ACCOUNT = fs.readFileSync(key, 'utf8');
    }
    const store = await import(pathToFileURL(path.join(ROOT, 'server/bookingStore.js')).href);
    const { getFirestore } = await import('firebase-admin/firestore');
    return { store, db: getFirestore() };
};

if (mode === 'undo') {
    const { store } = await useDatabase();
    console.log(`Removed ${await store.undoImport(arg, { by: 'import script' })} orders of import ${arg}`);
    process.exit(0);
}

// the rules, compiled from the TypeScript file
const out = path.join(ROOT, 'node_modules/.cache/tracker-import.mjs');
await build({ entryPoints: [path.join(ROOT, 'components/Dashboard/lib/trackerImport.ts')], outfile: out, format: 'esm', bundle: true, logLevel: 'error' });
const { checkTracker } = await import(pathToFileURL(out).href);
// how some customers' "Others" with no note come in (their names: kept outside the repo)
const rulesFile = path.join(os.homedir(), '.mayanov/tracker-customers.json');
const rules = fs.existsSync(rulesFile) ? JSON.parse(fs.readFileSync(rulesFile, 'utf8')) : {};
const c = checkTracker(fs.readFileSync(arg, 'utf8'), rules);
if (c instanceof Error) throw c;

// the order each row becomes (its id comes from its contents, so nothing goes in twice)
const importId = (r) => 'imp_' + crypto.createHash('sha1')
    .update([r.date, r.name, r.phone, r.serviceId, r.serviceName, r.amount, r.note, r.occ].join('|')).digest('hex').slice(0, 20);
const batchId = givenBatch || `tracker-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}`;
const orders = c.rows.map((raw) => {
    const r = {
        date: raw.date, name: String(raw.name || '').trim().slice(0, 120) || 'No name', phone: String(raw.phone || '').replace(/[^\d+]/g, '').slice(0, 20),
        serviceId: raw.serviceId, serviceName: String(raw.serviceName).trim().slice(0, 160), amount: Math.round(raw.amount), note: String(raw.note || '').trim().slice(0, 2000), occ: raw.occ,
    };
    const createdAt = `${r.date}T12:00:00.000Z`;
    return {
        id: importId(r), serviceId: r.serviceId, serviceName: r.serviceName, durationMin: 0, name: r.name, dob: '',
        contact: r.phone ? `WA: ${r.phone}` : '', question: r.note, market: raw.market === 'Global' ? 'Global' : 'ID',
        price: `Rp ${r.amount}`, ...(raw.tip ? { tip: Math.round(raw.tip) } : {}),
        ...(raw.bundleSize ? { bundleSize: raw.bundleSize } : {}), ...(raw.bundleOf ? { bundleOf: raw.bundleOf, bundleCall: raw.bundleCall } : {}), source: 'import', importBatch: batchId, sheetRow: raw.sheetRow, status: 'done',
        paymentStatus: raw.paid ? 'paid' : 'unpaid', ...(raw.paid ? { paidAt: createdAt } : {}), createdAt,
    };
});

// a call used from a Call bundle points at that bundle's order (bundleRef: its id)
const idOfRow = new Map(orders.map((o) => [o.sheetRow, o.id]));
orders.forEach((o) => { if (o.bundleOf) { o.bundleRef = idOfRow.get(o.bundleOf); delete o.bundleOf; } });

const rp = (n) => `Rp ${n.toLocaleString('id-ID')}`;
console.log(`${orders.length} orders, ${rp(c.total)}, about ${c.customers} customers`);
c.byService.forEach((s) => console.log(`  ${s.label}: ${s.count} · ${rp(s.amount)}`));
if (c.bundles.length) console.log(`Call bundles (${c.bundles[0].size} calls each), calls used from each:\n` + c.bundles.map((b) =>
    `  row ${b.sheetRow} (${b.date}): ${b.used.length} of ${b.size}${b.used.length > b.size ? '  ← OVER' : ''}${b.before ? `, ${b.before} used before it was bought` : ''}`).join('\n'));
if (c.worked.length) console.log(`No-note rows placed by their customer's rule (${c.worked.length}):\n` + c.worked.map((w) =>
    `  row ${w.sheetRow} (${w.date}) ${rp(w.amount)} → ${w.service} ${rp(w.price)}${w.tip ? ` + tip ${rp(w.tip)}` : ''}`).join('\n'));
if (c.flagged.length) console.log(`To check: ${c.flagged.map((f) => `row ${f.sheetRow}: ${f.why}`).join('; ')}`);
if (c.held.length) console.log('On hold, not imported:\n' + c.held.map((h) => `  ${h.label}: ${h.rows.length} · ${rp(h.amount)}`).join('\n'));
const off = c.months.filter((m) => m.sheet !== m.imported + m.held || m.rows.length);
console.log(off.length ? `Months that don't match the sheet: ${off.map((m) => m.label).join(', ')}` : 'Every month matches the sheet');
if (c.skipped.length) console.log(`Left out: ${c.skipped.map((s) => `row ${s.sheetRow} (${s.why})`).join('; ')}`);
if (mode === 'check') process.exit(0);

const { store, db } = await useDatabase();
// what an earlier import brought in, by sheet row: the same order is left alone; a row whose
// order the rules have changed since (e.g. a kurang bayar added to its price) is updated in
// place, never added twice
const before = new Map((await db.collection('bookings').where('source', '==', 'import').get()).docs
    .map((d) => [d.data().sheetRow, { id: d.id, ...d.data() }]));
const fresh = [], changed = [];
let there = 0;
orders.forEach((o) => {
    const old = before.get(o.sheetRow);
    if (!old) fresh.push(o);
    // the same if what an update would change is the same (an order updated before keeps
    // its first id; a tip from a later row doesn't change the id)
    else if (old.serviceName === o.serviceName && old.price === o.price && (old.question || '') === (o.question || '')
        && (old.tip || 0) === (o.tip || 0)) there++;
    else changed.push({ o, old });
});
console.log(`Already in the database: ${there}; new: ${fresh.length}; changed since imported: ${changed.length}`
    + `${changed.length ? ` (rows ${changed.map((c) => c.o.sheetRow).join(', ')})` : ''}; imports so far: ${(await store.listImports()).map((m) => `${m.id} (${m.count})`).join(', ') || 'none'}`);
changed.forEach(({ o, old }) => console.log(`  row ${o.sheetRow}: ${old.serviceName} ${old.price}${old.tip ? ` + tip ${old.tip}` : ''} → ${o.serviceName} ${o.price}${o.tip ? ` + tip ${o.tip}` : ''}`));
if (mode === 'dry') process.exit(0);

for (const { o, old } of changed) {
    await store.updateDetails(old.id, { serviceName: o.serviceName, price: o.price, question: o.question, ...(o.tip ? { tip: o.tip } : {}) }, { by: 'import script' });
}
let added = 0, skipped = 0;
for (let i = 0; i < fresh.length; i += 500) {
    const r = await store.importOrders(batchId, fresh.slice(i, i + 500), { fileName: path.basename(arg) });
    added += r.added; skipped += r.skipped;
}
if (changed.length) console.log(`Updated ${changed.length} orders imported before`);
const back = await db.collection('bookings').where('importBatch', '==', batchId).get();
console.log(`Import ${batchId}: ${added} added, ${skipped} already there; read back ${back.size} orders, ${rp(back.docs.reduce((s, d) => s + (d.data().amount || 0), 0))}`);
console.log(`To take it back out: node scripts/import-tracker.mjs undo ${batchId}`);
process.exit(0);
