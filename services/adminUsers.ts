// The admins who can sign in to the dashboard: Manage users, and the names booking
// history shows ("marked paid by Dimas").

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
const token = () => localStorage.getItem('authToken') || '';

export interface AdminUser { email: string; name: string; since: string | null; lastActive: string | null }

/** what went wrong, and which field it's about (shown under it) */
export class AdminUserError extends Error {
  constructor(message: string, public field?: 'email' | 'password') { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    cache: 'no-store',
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, field } = data as { error?: string; field?: 'email' | 'password' };
    throw new AdminUserError(error || 'Something went wrong. Try again.', field);
  }
  return data as T;
}

export const listAdmins = () => call<AdminUser[]>('/api/users/details');
export const addAdmin = (name: string, email: string, password: string) =>
  call('/api/users/add', { method: 'POST', body: JSON.stringify({ name, email, password }) });
/** Edit admin: name, email and (when given) a new password. Changing your own email comes
 *  back with a fresh pass, kept here so you stay signed in. */
export const updateAdmin = async (email: string, f: { name: string; newEmail: string; password?: string }) => {
  const { token: fresh } = await call<{ token?: string }>('/api/users/update', { method: 'POST', body: JSON.stringify({ email, ...f }) });
  if (fresh) localStorage.setItem('authToken', fresh);
};
export const removeAdmin = (email: string) =>
  call('/api/users', { method: 'DELETE', body: JSON.stringify({ email }) });

// email → name (earlier emails and removed admins too), read once per page load (booking
// history asks for it on every popup)
let names: Promise<Map<string, string>> | null = null;
export const adminNames = () => (names ||= call<Record<string, string>>('/api/users/names')
  .then((o) => new Map(Object.entries(o)))
  .catch(() => { names = null; return new Map<string, string>(); }));
export const forgetAdminNames = () => { names = null; };
