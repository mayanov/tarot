// The admin's sign-in, kept going while it's used and ended cleanly when it runs out.
//
// The token lasts 7 days. While the admin is being used (a click or a key), it's renewed
// quietly at most every 30 minutes, so a session in use never runs out. Left unused for 7
// days (a tab open for over a week), it has ended: that's noticed on load, when the tab comes
// back on screen and every minute, and any admin request answered 401 ends it too (one
// place for all of them). Ending it shows the sign-in on top of the page: what's on the
// page (the screen, a half-filled form) stays as it was, and carries on after signing in.

export const SESSION_ENDED = 'mt:session-ended';
const API = import.meta.env.DEV ? 'http://localhost:3001' : '';
const RENEW_AFTER_MS = 30 * 60_000;

type Claims = { email?: string; iat?: number; exp?: number };
function claims(): Claims | null {
  try {
    const tok = localStorage.getItem('authToken');
    if (!tok) return null;
    return JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch { return null; }
}

/** whether the admin is signed in with a token that hasn't run out */
export function sessionValid(): boolean {
  const c = claims();
  return localStorage.getItem('admin_session') === 'true' && typeof c?.exp === 'number' && c.exp * 1000 > Date.now() + 5_000;
}

let ended = false;
let lastEmail = '';
/** who was signed in when it ended (to fill in the sign-in) */
export const endedEmail = () => lastEmail;

/** the sign-in has run out: the token goes and the page asks to sign in again */
export function endSession() {
  if (ended) return;
  ended = true;
  lastEmail = claims()?.email || lastEmail;
  try { localStorage.removeItem('authToken'); localStorage.removeItem('admin_session'); } catch { /* ignore */ }
  window.dispatchEvent(new Event(SESSION_ENDED));
}
/** signed in again */
export function sessionResumed() { ended = false; }

let origFetch: typeof fetch = (input, init) => fetch(input, init);
let lastTry = 0;
async function renew() {
  const tok = localStorage.getItem('authToken');
  if (!tok) return;
  try {
    const res = await origFetch(`${API}/api/admin/renew`, {
      method: 'POST', headers: { Authorization: `Bearer ${tok}` },
    });
    if (res.ok) {
      const { token } = await res.json();
      if (token) localStorage.setItem('authToken', token);
    } else if (res.status === 401) endSession();
  } catch { /* offline: the next click tries again */ }
}
function renewIfDue() {
  if (ended || !sessionValid()) return;
  const iat = claims()?.iat;
  if (iat && Date.now() - iat * 1000 < RENEW_AFTER_MS) return;
  if (Date.now() - lastTry < 60_000) return;
  lastTry = Date.now();
  renew();
}
function check() {
  if (ended) return;
  if (localStorage.getItem('admin_session') !== 'true') return;
  if (!sessionValid()) endSession();
}

let installed = false;
/** started once by the admin page */
export function installSessionGuard() {
  if (installed) return;
  installed = true;
  ended = !sessionValid();
  origFetch = window.fetch.bind(window);
  // every admin request answered 401 (a run-out or unknown token) ends the session
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await origFetch(input, init);
    if (res.status === 401) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (/\/api\//.test(url) && !/\/api\/(login|logout)\b/.test(url)) endSession();
    }
    return res;
  };
  window.setInterval(check, 60_000);
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { check(); renewIfDue(); } });
  window.addEventListener('pointerdown', renewIfDue, { capture: true, passive: true });
  window.addEventListener('keydown', renewIfDue, { capture: true, passive: true });
}
