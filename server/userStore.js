// Admin user store.
//
// Uses Firestore when FIREBASE_SERVICE_ACCOUNT is set (durable + writable in prod);
// otherwise falls back to the local admin_users.csv so dev works with zero setup.
// On first use with an empty Firestore collection, it seeds from the bundled CSV so
// existing admins keep their access. Doc id = email; field = passwordHash (scrypt).
import { noDatabase, localOnly } from './dbGuard.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'node:crypto';
import { hashPassword, verifyPassword } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, 'admin_users.csv');
const COLLECTION = 'admin_users';
const REMOVED = 'admin_removed'; // the names of removed admins, for booking history

// ---- Firestore init (mirrors bookingStore.js) ----
let db = null;
try {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    if (!raw.trim().startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const serviceAccount = JSON.parse(raw);
    if (!getApps().length) initializeApp({ credential: cert(serviceAccount) });
    db = getFirestore();
    console.log('[users] Using Firestore');
  } else {
    console.log('[users] FIREBASE_SERVICE_ACCOUNT not set — using local admin_users.csv');
  }
} catch (e) {
  console.error('[users] Firestore init failed, falling back to CSV:', e.message);
  db = null;
}
if (!db) noDatabase('users', process.env.FIREBASE_SERVICE_ACCOUNT ? 'Firestore init failed' : 'FIREBASE_SERVICE_ACCOUNT not set');

// ---- CSV helpers (fallback store + seed source) ----
function readCsv() {
  if (!fs.existsSync(CSV_PATH)) return [];
  return fs.readFileSync(CSV_PATH, 'utf8')
    .split('\n').slice(1) // skip header
    .map((l) => l.trim()).filter(Boolean)
    .map((l) => { const [email, hash] = l.split(','); return { email: (email || '').trim(), passwordHash: (hash || '').trim() }; })
    .filter((u) => u.email && u.passwordHash);
}
function writeCsv(users) {
  localOnly('users');
  const lines = ['email,password_hash', ...users.map((u) => `${u.email},${u.passwordHash}`)];
  fs.writeFileSync(CSV_PATH, lines.join('\n'));
}

// ---- One-time seed: copy CSV users into an empty Firestore collection ----
let seeded = false;
async function ensureSeeded() {
  if (!db || seeded) return;
  const snap = await db.collection(COLLECTION).limit(1).get();
  if (snap.empty) {
    const csvUsers = readCsv();
    if (csvUsers.length) {
      const batch = db.batch();
      for (const u of csvUsers) batch.set(db.collection(COLLECTION).doc(u.email), { email: u.email, passwordHash: u.passwordHash });
      await batch.commit();
      console.log(`[users] Seeded ${csvUsers.length} admin user(s) into Firestore from CSV`);
    }
  }
  seeded = true;
}

// ---- Public API ----
export async function listUsers() {
  if (db) { await ensureSeeded(); const snap = await db.collection(COLLECTION).get(); return snap.docs.map((d) => d.id); }
  return readCsv().map((u) => u.email);
}

export async function getUser(email) {
  if (db) {
    await ensureSeeded();
    const doc = await db.collection(COLLECTION).doc(email).get();
    return doc.exists ? doc.data() : null;
  }
  return readCsv().find((u) => u.email === email) || null;
}

export async function userCount() {
  if (db) { await ensureSeeded(); const snap = await db.collection(COLLECTION).get(); return snap.size; }
  return readCsv().length;
}

const fail = (code, message) => Object.assign(new Error(message), { code });

/** no other admin signs in with this email (whatever its capitals); says who does */
async function assertFree(email, except = '') {
  const want = email.toLowerCase();
  const taken = (await listUserDetails()).find((u) => u.email !== except && u.email.toLowerCase() === want);
  if (taken) throw fail('EXISTS', `${taken.name || 'Another admin'} already uses this email.`);
}

export async function addUser(email, password, name = '') {
  await assertFree(email);
  const passwordHash = hashPassword(password);
  const createdAt = new Date().toISOString();
  name = cleanName(name);
  forget(email);
  if (db) { await db.collection(COLLECTION).doc(email).set({ email, passwordHash, createdAt, ...(name ? { name } : {}) }); return; }
  const users = readCsv(); users.push({ email, passwordHash }); writeCsv(users);
  localMeta.set(email, { ...localMeta.get(email), createdAt, ...(name ? { name } : {}) });
}

// ---- Who each admin is: a name, since when, last active ----
// name: set in Add an admin / Edit admin. createdAt: saved when added; for admins added
// before it existed, the account's own create time (Firestore keeps one per document).
// lastActiveAt: any signed-in request (verifyToken), written at most every 10 minutes.
// Locally (the CSV) these live in memory only.
const localMeta = new Map();
const localRemoved = new Map();
export const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 60);

/** every admin with their name, since and last active, oldest first */
export async function listUserDetails() {
  let rows;
  if (db) {
    await ensureSeeded();
    const snap = await db.collection(COLLECTION).get();
    rows = snap.docs.map((d) => {
      const u = d.data();
      return { email: d.id, name: u.name || '', since: u.createdAt || d.createTime?.toDate?.().toISOString() || null, lastActive: u.lastActiveAt || null };
    });
  } else {
    rows = readCsv().map((u) => { const m = localMeta.get(u.email) || {}; return { email: u.email, name: m.name || '', since: m.createdAt || null, lastActive: m.lastActiveAt || null }; });
  }
  return rows.sort((a, b) => String(a.since || '').localeCompare(String(b.since || '')));
}

/** Edit admin: name, sign-in email and password in one go (only the fields given). The email
 *  is the document's id, so a new one moves the admin to a new document, in one transaction;
 *  the old email is kept in previousEmails, so booking history still shows their name. */
export async function updateUser(email, { name, newEmail, password } = {}) {
  const to = newEmail && newEmail !== email ? newEmail : email;
  if (!(await getUser(email))) throw fail('NOT_FOUND', 'User not found');
  if (to !== email) await assertFree(to, email);
  const set = {};
  if (typeof name === 'string') set.name = cleanName(name);
  if (password) set.passwordHash = hashPassword(password);
  if (db) {
    const from = db.collection(COLLECTION).doc(email), dest = db.collection(COLLECTION).doc(to);
    await db.runTransaction(async (t) => {
      const cur = await t.get(from);
      if (!cur.exists) throw fail('NOT_FOUND', 'User not found');
      if (to === email) { t.update(from, set); return; }
      if ((await t.get(dest)).exists) throw fail('EXISTS', 'Another admin already uses this email.');
      const old = cur.data();
      t.create(dest, {
        ...old, ...set, email: to,
        createdAt: old.createdAt || cur.createTime.toDate().toISOString(),
        previousEmails: [...new Set([...(old.previousEmails || []), email])].filter((e) => e !== to),
      });
      t.delete(from);
    });
  } else {
    writeCsv(readCsv().map((u) => (u.email === email ? { email: to, passwordHash: set.passwordHash || u.passwordHash } : u)));
    const m = { ...localMeta.get(email) };
    if ('name' in set) m.name = set.name;
    if (to !== email) { m.previousEmails = [...new Set([...(m.previousEmails || []), email])].filter((e) => e !== to); localMeta.delete(email); }
    localMeta.set(to, m);
  }
  forget(email); forget(to);
}

/** email → name for booking history: admins now, their earlier emails, and removed admins */
export async function historyNames() {
  let past, now;
  if (db) {
    await ensureSeeded();
    const [gone, here] = await Promise.all([db.collection(REMOVED).get(), db.collection(COLLECTION).get()]);
    past = gone.docs.map((d) => ({ email: d.id, ...d.data() }));
    now = here.docs.map((d) => ({ ...d.data(), email: d.id }));
  } else {
    past = [...localRemoved.values()];
    now = readCsv().map((u) => ({ ...localMeta.get(u.email), email: u.email }));
  }
  const out = {};
  // later ones win: a removed admin, then earlier emails, then who uses the email now
  for (const u of past) if (u.name) for (const e of [...(u.previousEmails || []), u.email]) out[e.toLowerCase()] = u.name;
  for (const u of now) if (u.name) for (const e of u.previousEmails || []) out[e.toLowerCase()] = u.name;
  for (const u of now) if (u.name) out[u.email.toLowerCase()] = u.name;
  return out;
}

// Is this still an admin? Asked on every signed-in request, so someone removed (or signed in
// with an email that was changed) is signed out. Remembered for 5 minutes per server instance
// to keep database reads few.
export const EXISTS_FOR_MS = 5 * 60_000;
const exists = new Map();
const forget = (email) => { exists.delete(email); };
export async function isAdmin(email, now = Date.now()) {
  if (!email) return false;
  const seen = exists.get(email);
  if (seen && now - seen.at < EXISTS_FOR_MS) return seen.ok;
  const ok = Boolean(await getUser(email));
  if (ok) exists.set(email, { ok, at: now }); // (a no is never remembered: they may be added back)
  return ok;
}

// last active: kept per server instance so a busy dashboard writes once per 10 minutes
export const ACTIVE_EVERY_MS = 10 * 60_000;
const lastTouched = new Map();
export async function touch(email, now = Date.now()) {
  if (!email || now - (lastTouched.get(email) || 0) < ACTIVE_EVERY_MS) return;
  lastTouched.set(email, now);
  const lastActiveAt = new Date(now).toISOString();
  try {
    if (db) await db.collection(COLLECTION).doc(email).update({ lastActiveAt }); // update: never brings back a removed admin
    else localMeta.set(email, { ...localMeta.get(email), lastActiveAt });
  } catch { /* a removed admin or a hiccup: not worth failing the request for */ }
}

/** removes the sign-in; only the name (no password) is kept, for booking history */
export async function deleteUser(email) {
  const u = await getUser(email);
  if (!u) throw fail('NOT_FOUND', 'User not found');
  if (db) {
    const batch = db.batch();
    batch.delete(db.collection(COLLECTION).doc(email));
    if (u.name) batch.set(db.collection(REMOVED).doc(email), { name: u.name, previousEmails: u.previousEmails || [], removedAt: new Date().toISOString() });
    await batch.commit();
  } else {
    const m = localMeta.get(email);
    writeCsv(readCsv().filter((x) => x.email !== email));
    if (m?.name) localRemoved.set(email, { ...m, email });
    localMeta.delete(email);
  }
  forget(email);
}

// ---- Wrong passwords: 5 in a row lock that email for 15 minutes ----
// Kept in Firestore (login_attempts, doc id = a hash of the email) so every server
// instance sees the same count; in memory when running locally. Counts both real and
// unknown emails, so a lock says nothing about which emails are admins.
export const MAX_FAILS = 5;
export const LOCK_MS = 15 * 60_000;
const ATTEMPTS = 'login_attempts';
const memAttempts = new Map();
const attemptKey = (email) => crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');

async function readAttempts(email) {
  const k = attemptKey(email);
  if (db) { const d = await db.collection(ATTEMPTS).doc(k).get(); return d.exists ? d.data() : null; }
  return memAttempts.get(k) || null;
}
async function writeAttempts(email, data) {
  const k = attemptKey(email);
  if (db) { if (data) await db.collection(ATTEMPTS).doc(k).set(data); else await db.collection(ATTEMPTS).doc(k).delete(); return; }
  if (data) memAttempts.set(k, data); else memAttempts.delete(k);
}

/** ms until this email may try again (0 = it may) */
export async function lockedFor(email, now = Date.now()) {
  const a = await readAttempts(email).catch(() => null);
  return a?.lockedUntil && a.lockedUntil > now ? a.lockedUntil - now : 0;
}
/** a wrong password: counts it, and locks the email at the 5th */
export async function recordFailure(email, now = Date.now()) {
  const a = (await readAttempts(email).catch(() => null)) || {};
  // a lock that has run out starts the count again
  const fails = (a.lockedUntil && a.lockedUntil <= now ? 0 : a.fails || 0) + 1;
  await writeAttempts(email, fails >= MAX_FAILS ? { fails: 0, lockedUntil: now + LOCK_MS } : { fails, lockedUntil: 0 }).catch(() => {});
}
/** a right password: the count starts again */
export async function clearFailures(email) {
  await writeAttempts(email, null).catch(() => {});
}

// Verify a login attempt against the stored hash.
export async function verifyLogin(email, password) {
  const user = await getUser(email);
  if (!user || !user.passwordHash) return false;
  return verifyPassword(password, user.passwordHash);
}
