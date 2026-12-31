// Small admin settings kept on the server: the prices (Settings › Prices), the analytics
// "reset" date, the last backup.
//
// Same setup as eventStore: Firestore when FIREBASE_SERVICE_ACCOUNT is set,
// otherwise a local JSON file so dev works with zero setup.

import { noDatabase, localOnly } from './dbGuard.js';
import { PRICE_ITEMS, cleanPrice, pricesFrom } from '../shared/prices.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'settings.json');
const DOC = { collection: 'meta', doc: 'settings' };

// ---- Firestore (shares the app initialised by the other stores, if any) ----
let db = null;
try {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    if (!raw.trim().startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    if (!getApps().length) initializeApp({ credential: cert(JSON.parse(raw)) });
    db = getFirestore();
  }
} catch (e) {
  console.error('[settings] Firestore init failed, falling back to JSON file:', e.message);
  db = null;
}
if (!db) noDatabase('settings', process.env.FIREBASE_SERVICE_ACCOUNT ? 'Firestore init failed' : 'FIREBASE_SERVICE_ACCOUNT not set');

async function read() {
  if (db) {
    const snap = await db.collection(DOC.collection).doc(DOC.doc).get();
    return snap.exists ? snap.data() : {};
  }
  localOnly('settings');
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8') || '{}'); } catch { return {}; }
}

async function write(patch) {
  if (db) {
    await db.collection(DOC.collection).doc(DOC.doc).set(patch, { merge: true });
    return;
  }
  localOnly('settings');
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...(await read()), ...patch }, null, 2));
}

// Analytics reset: the dashboard only counts data from this date (YYYY-MM-DD)
// onward. Nothing is deleted in Google Analytics, so clearing it brings the full
// history back. null = no reset.
export async function getAnalyticsSince() {
  return (await read()).analyticsSince || null;
}

export async function setAnalyticsSince(date) {
  await write({ analyticsSince: date || null });
  return date || null;
}

// Backup (the admin's Backup page): every setting, as saved, for the backup file
export async function getAll() {
  return read();
}
// when the last backup was downloaded, and by whom: { at, by } or null
export async function getLastBackup() {
  return (await read()).lastBackup || null;
}
export async function setLastBackup(by) {
  const lastBackup = { at: new Date().toISOString(), by: String(by || 'admin').slice(0, 120) };
  await write({ lastBackup });
  return lastBackup;
}

// Prices (shared/prices.js): read fresh, since they decide what's charged.
export async function getPrices() {
  const { prices, pricesChanged } = await read();
  return { prices: pricesFrom(prices), changed: pricesChanged || null };
}
const bad = (code) => Object.assign(new Error(code), { code });
/** saves the prices given ({ call30: { usd: 50 } }: only what changed), `was` being what the
 *  page showed for each: changed by someone else meanwhile, nothing is saved (code STALE). An
 *  amount that can't be a price (0, text) is refused whole (code BAD_PRICE). */
export async function setPrices(changes, was, by) {
  const patch = {};
  for (const [id, v] of Object.entries(changes || {})) {
    if (!PRICE_ITEMS.some((i) => i.id === id) || !v || typeof v !== 'object') throw bad('BAD_PRICE');
    for (const [cur, n] of Object.entries(v)) {
      const c = cur === 'idr' || cur === 'usd' ? cleanPrice(n, cur) : undefined;
      if (c === undefined) throw bad('BAD_PRICE');
      (patch[id] ??= {})[cur] = c;
    }
  }
  if (!Object.keys(patch).length) throw bad('BAD_PRICE');
  const apply = (data) => {
    const now = pricesFrom(data.prices);
    for (const [id, v] of Object.entries(patch)) for (const cur of Object.keys(v)) {
      if (was?.[id] && was[id][cur] !== undefined && was[id][cur] !== now[id][cur]) throw bad('STALE');
      now[id] = { ...now[id], [cur]: v[cur] };
    }
    return { prices: now, pricesChanged: { at: new Date().toISOString(), by: String(by || 'admin').slice(0, 120) } };
  };
  if (db) {
    const ref = db.collection(DOC.collection).doc(DOC.doc);
    const saved = await db.runTransaction(async (t) => {
      const snap = await t.get(ref);
      const next = apply(snap.exists ? snap.data() : {});
      t.set(ref, next, { merge: true });
      return next;
    });
    return { prices: saved.prices, changed: saved.pricesChanged };
  }
  const next = apply(await read());
  await write(next);
  return { prices: next.prices, changed: next.pricesChanged };
}
