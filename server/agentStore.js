// What the AI agent has made (Daily work > AI agent): Instagram drafts and SEO fixes. All of
// it lives in ONE document (meta/agent), so the page costs one read, as with the papers.
// { list: [item], week: 'YYYY-MM-DD' (the Monday last drafted for), month: 'YYYY-MM' (the last
//   SEO check), claims: { week: ms, month: ms } (a run that's busy now) }

import { noDatabase, localOnly } from './dbGuard.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'agent.json');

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
  console.error('[agent] Firestore init failed:', e.message);
  db = null;
}
if (!db) noDatabase('agent', process.env.FIREBASE_SERVICE_ACCOUNT ? 'Firestore init failed' : 'FIREBASE_SERVICE_ACCOUNT not set');

const ref = () => db.collection('meta').doc('agent');
const readFile = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8') || '{}'); } catch { return {}; } };

// everything open is kept; of what's finished or skipped, the newest 80 (it learns from those)
const KEEP_CLOSED = 80;
const trim = (list) => {
  let closed = 0;
  return list.filter((x) => x.status === 'waiting' || x.status === 'planned' || ++closed <= KEEP_CLOSED);
};

export async function read() {
  if (db) { const s = await ref().get(); return { list: [], ...(s.exists ? s.data() : {}) }; }
  localOnly('agent');
  return { list: [], ...readFile() };
}

/** changes the document in one go: fn gets a copy and returns the new one (or null: leave it) */
export async function update(fn) {
  const apply = (d) => {
    const next = fn({ claims: {}, ...d, list: d.list || [] });
    return next && { ...next, list: trim(next.list) };
  };
  if (db) {
    return db.runTransaction(async (t) => {
      const s = await t.get(ref());
      const next = apply(s.exists ? s.data() : {});
      if (next) t.set(ref(), JSON.parse(JSON.stringify(next))); // (drops undefined, which Firestore refuses)
      return next;
    });
  }
  localOnly('agent');
  const next = apply(readFile());
  if (next) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  }
  return next;
}
