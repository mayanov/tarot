// The local files (server/data/*.json, admin_users.csv) are for development only. On the
// hosted site a missing or broken database connection must never fall back to them:
// Vercel throws those files away, so whatever was saved there would quietly vanish.
// Each store reports here when it has no database; the API then answers 503
// "Database unavailable" (server/index.js) and the file helpers refuse to run.
export const HOSTED = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');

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
