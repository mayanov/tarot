// The admins who can sign in to the dashboard: Manage users, and the names booking
// history shows ("marked paid by Dimas").

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
const token = () => localStorage.getItem('authToken') || '';

export interface AdminUser { email: string; name: string; since: string | null; lastActive: string | null }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    cache: 'no-store',
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || 'Something went wrong. Try again.');
  return data as T;
}

export const listAdmins = () => call<AdminUser[]>('/api/users/details');
export const addAdmin = (name: string, email: string, password: string) =>
  call('/api/users/add', { method: 'POST', body: JSON.stringify({ name, email, password }) });
export const setAdminName = (email: string, name: string) =>
  call('/api/users/name', { method: 'POST', body: JSON.stringify({ email, name }) });
export const setAdminPassword = (email: string, password: string) =>
  call('/api/users/reset-password', { method: 'POST', body: JSON.stringify({ email, password }) });
export const removeAdmin = (email: string) =>
  call('/api/users', { method: 'DELETE', body: JSON.stringify({ email }) });

// email → name, read once per page load (booking history asks for it on every popup)
let names: Promise<Map<string, string>> | null = null;
export const adminNames = () => (names ||= listAdmins()
  .then((l) => new Map(l.filter((u) => u.name).map((u) => [u.email.toLowerCase(), u.name])))
  .catch(() => { names = null; return new Map<string, string>(); }));
export const forgetAdminNames = () => { names = null; };
