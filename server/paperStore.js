// Quotations and invoices made in the admin (Money > Quotes & invoices). All of them live in
// ONE document (meta/papers, a short record each) so the page costs one read, and the bank
// details shown on them in meta/settings (kept out of the code: the repo is public).
//
// A paper's number: the service's letter, the session day (DDMMYY) and a count for that
// letter and day, from 1 (E-311226-1), the rule used since the first quotation. Quotations
// and invoices count apart; an invoice made from a quotation keeps its number.

import { noDatabase, localOnly } from './dbGuard.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'papers.json');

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
  console.error('[papers] Firestore init failed:', e.message);
  db = null;
}
if (!db) noDatabase('papers', process.env.FIREBASE_SERVICE_ACCOUNT ? 'Firestore init failed' : 'FIREBASE_SERVICE_ACCOUNT not set');

const ref = () => db.collection('meta').doc('papers');
const settingsRef = () => db.collection('meta').doc('settings');

// numbers given out by hand before this page existed (Dec 2026), so they're never reused
const TAKEN_BEFORE = ['quotation:E-311226-1', 'quotation:E-010127-1'];

export const LETTERS = { event: 'E', call: 'C', meetup: 'M', chat: 'H', newyear: 'N', '3card': 'T', '5card': 'F', payl: 'P' };
const TYPES = ['quotation', 'invoice'];

const str = (v, max = 200) => String(v ?? '').slice(0, max).trim();
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

function readFile() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8') || '{}'); } catch { return {}; }
}
function writeFile(d) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(d, null, 2));
}

/** every paper (newest first) and the bank details */
export async function getAll() {
  if (db) {
    const [p, s] = await Promise.all([ref().get(), settingsRef().get()]);
    const list = (p.exists && p.data().list) || [];
    return { papers: list, bank: (s.exists && s.data().bank) || null };
  }
  localOnly('papers');
  const d = readFile();
  return { papers: d.list || [], bank: d.bank || null };
}

export async function setBank(bank) {
  const b = { name: str(bank?.name, 80), account: str(bank?.account, 60), holder: str(bank?.holder, 80) };
  if (db) await settingsRef().set({ bank: b }, { merge: true });
  else { localOnly('papers'); const d = readFile(); d.bank = b; writeFile(d); }
  return b;
}

/** what a paper may hold, cleaned */
function clean(p) {
  const type = TYPES.includes(p?.type) ? p.type : 'quotation';
  const service = Object.keys(LETTERS).includes(p?.service) ? p.service : 'event';
  const items = (Array.isArray(p?.items) ? p.items : []).slice(0, 3)
    .map((it) => ({ service: str(it?.service, 120), qty: str(it?.qty, 20) || '1', price: num(it?.price) }))
    .filter((it) => it.service || it.price);
  return {
    type, service,
    currency: p?.currency === 'USD' ? 'USD' : 'IDR',
    issued: isDay(p?.issued) ? p.issued : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }),
    client: { name: str(p?.client?.name, 120), contact: str(p?.client?.contact, 120), event: str(p?.client?.event, 120) },
    sessionDay: isDay(p?.sessionDay) ? p.sessionDay : '',
    sessionTime: str(p?.sessionTime, 40),
    items,
    paid: type === 'invoice' ? num(p?.paid) : 0,
    payBy: type === 'invoice' && isDay(p?.payBy) ? p.payBy : '',
    bookingId: str(p?.bookingId, 80),
    fromId: str(p?.fromId, 40),
  };
}

const prefixOf = (c) => {
  const day = c.sessionDay || c.issued;
  const [y, m, d] = day.split('-');
  return `${LETTERS[c.service]}-${d}${m}${y.slice(2)}`;
};
/** the next free number for this type and prefix */
function nextNo(list, type, prefix) {
  const taken = new Set([...TAKEN_BEFORE, ...list.map((x) => `${x.type}:${x.no}`)]);
  let n = 1;
  while (taken.has(`${type}:${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** saves a paper (new, or changes to one), giving it its number; returns it */
export async function save(input, by) {
  const c = clean(input);
  const id = str(input?.id, 40);
  const apply = (list) => {
    const now = new Date().toISOString();
    const at = id ? list.findIndex((x) => x.id === id) : -1;
    const old = at >= 0 ? list[at] : null;
    const prefix = prefixOf(c);
    let no;
    if (old && old.type === c.type && old.no.startsWith(`${prefix}-`)) no = old.no;
    else if (!old && c.type === 'invoice' && c.fromId) {
      // an invoice made from a quotation keeps the quotation's number, if it's still free
      const q = list.find((x) => x.id === c.fromId);
      no = q && q.no.startsWith(`${prefix}-`) && !list.some((x) => x.type === 'invoice' && x.no === q.no) ? q.no : nextNo(list, c.type, prefix);
    } else no = nextNo(list.filter((x) => x.id !== id), c.type, prefix);
    const paper = { ...c, id: old?.id || crypto.randomBytes(6).toString('hex'), no, createdAt: old?.createdAt || now, updatedAt: now, by: str(by, 120) };
    const out = old ? list.map((x, i) => (i === at ? paper : x)) : [paper, ...list];
    return { out, paper };
  };
  if (db) {
    return db.runTransaction(async (t) => {
      const snap = await t.get(ref());
      const { out, paper } = apply((snap.exists && snap.data().list) || []);
      t.set(ref(), { list: out }, { merge: true });
      return paper;
    });
  }
  localOnly('papers');
  const d = readFile();
  const { out, paper } = apply(d.list || []);
  d.list = out; writeFile(d);
  return paper;
}

export async function remove(id) {
  const drop = (list) => list.filter((x) => x.id !== id);
  if (db) {
    return db.runTransaction(async (t) => {
      const snap = await t.get(ref());
      t.set(ref(), { list: drop((snap.exists && snap.data().list) || []) }, { merge: true });
    });
  }
  localOnly('papers');
  const d = readFile(); d.list = drop(d.list || []); writeFile(d);
}
