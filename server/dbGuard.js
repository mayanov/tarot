// The local files (server/data/*.json, admin_users.csv) are for development only. On the
// hosted site a missing or broken database connection must never fall back to them:
// Vercel throws those files away, so whatever was saved there would quietly vanish.
// Each store reports here when it has no database; the API then answers 503
// "Database unavailable" (server/index.js) and the file helpers refuse to run.
export const HOSTED = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');

// TEST_MODE=1: the test site. Nothing goes out from it (no email, no Google Calendar, no real
// payment: see mailer, googleCalendar and the payment files), and it never opens the real
// database: given the real project's key by mistake, it has no database at all (503) rather
// than touching real bookings. (A Firebase project id isn't a secret.)
export const TEST_MODE = process.env.TEST_MODE === '1';
const REAL_PROJECT = 'mayanov-tarot'; // the one the site uses (FIREBASE_SERVICE_ACCOUNT on Vercel)
if (TEST_MODE) {
  // the test database's key sits beside the real one (FIREBASE_SERVICE_ACCOUNT stays as it
  // is, for going live: remove TEST_MODE and the site is back on the real database)
  if (process.env.FIREBASE_SERVICE_ACCOUNT_TEST) process.env.FIREBASE_SERVICE_ACCOUNT = process.env.FIREBASE_SERVICE_ACCOUNT_TEST;
  else delete process.env.FIREBASE_SERVICE_ACCOUNT;
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  try {
    if (raw && !raw.trim().startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    const project = raw ? JSON.parse(raw).project_id : '';
    if (project === REAL_PROJECT) {
      delete process.env.FIREBASE_SERVICE_ACCOUNT;
      console.error('[test] TEST_MODE is on but FIREBASE_SERVICE_ACCOUNT is the REAL database: not using it');
    } else console.log(`[test] TEST_MODE on: database ${project || '(none)'}; email, calendar and real payments are off`);
  } catch { delete process.env.FIREBASE_SERVICE_ACCOUNT; }
}

const down = new Set();

/** a store has no database: on the hosted site it's marked down (and logged loudly) */
export function noDatabase(store, why) {
  if (!HOSTED) return;
  down.add(store);
  console.error(`[${store}] DATABASE UNAVAILABLE on the hosted site (${why}). Not using the local file: the API answers 503 until this is fixed.`);
}

/** the stores with no database, on the hosted site (empty when all is well, and in dev) */
export const storesDown = () => [...down];

/** guards the local-file helpers: never on the hosted site */
export function localOnly(store) {
  if (!HOSTED) return;
  const e = new Error(`DB_UNAVAILABLE (${store})`);
  e.code = 'DB_UNAVAILABLE';
  throw e;
}
