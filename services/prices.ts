// The prices on the website: Settings › Prices in the admin (shared/prices.js has the list).
// Asked for once per visit and shown from this browser's last copy until then; without the
// API (the static live site) the built-in prices stand.
import { useEffect, useState } from 'react';
import { DEFAULT_PRICES, pricesFrom, offersOf, priceText } from '../shared/prices.js';
import type { Prices, Offer } from '../shared/prices.js';

export type { Prices, Offer };
export type PriceCurrency = 'idr' | 'usd';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
const KEY = 'mt:prices';

let current: Prices = (() => {
  try { const c = localStorage.getItem(KEY); if (c) return pricesFrom(JSON.parse(c)); } catch { /* none */ }
  return pricesFrom(DEFAULT_PRICES);
})();
const watching = new Set<(p: Prices) => void>();
let asked: Promise<Prices> | null = null;

/** the prices now; `fresh`: asked again, past every copy (after one turned out changed) */
export function loadPrices(fresh = false): Promise<Prices> {
  if (asked && !fresh) return asked;
  asked = fetch(`${API_BASE}/api/prices${fresh ? `?fresh=${Date.now()}` : ''}`)
    .then((r) => { if (!r.ok) throw new Error(`HTTP_${r.status}`); return r.json(); })
    .then((d) => {
      if (!d?.prices) throw new Error('NO_PRICES');
      current = pricesFrom(d.prices);
      try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage blocked */ }
      watching.forEach((f) => f(current));
      return current;
    })
    .catch(() => { asked = null; return current; });
  return asked;
}

/** the prices as last known (no asking) */
export const pricesNow = (): Prices => current;

/** the prices, kept up to date in the component (`fresh`: asked again as it opens: the admin's forms) */
export function usePrices(fresh = false): Prices {
  const [p, setP] = useState(current);
  useEffect(() => {
    watching.add(setP);
    setP(current);
    void loadPrices(fresh);
    return () => { watching.delete(setP); };
  }, [fresh]);
  return p;
}

/** a service's packages sold in this currency */
export const offersFor = (p: Prices, serviceId: string, cur: PriceCurrency): Offer[] =>
  offersOf(p, cur).filter((o) => o.serviceId === serviceId);
/** its lowest price as written on the site ('Rp 140K'), or '' when it isn't sold */
export const fromText = (p: Prices, serviceId: string, cur: PriceCurrency): string => {
  const all = offersFor(p, serviceId, cur).map((o) => o.amount);
  return all.length ? priceText(Math.min(...all), cur) : '';
};

// ---- the admin's page (Settings › Prices) ----
export interface SavedPrices { prices: Prices; changed: { at: string; by: string } | null }
const auth = (token?: string): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

export async function getAdminPrices(token?: string): Promise<SavedPrices> {
  const res = await fetch(`${API_BASE}/api/admin/prices`, { headers: auth(token), credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return res.json();
}
export type PriceChanges = Record<string, { idr?: number | null; usd?: number | null }>;
/** saves only what changed; `was`: what this page showed for them (throws STALE if someone changed one meanwhile) */
export async function saveAdminPrices(changes: PriceChanges, was: PriceChanges, token?: string): Promise<SavedPrices> {
  const res = await fetch(`${API_BASE}/api/admin/prices`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth(token) },
    credentials: 'include',
    body: JSON.stringify({ changes, was }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || `HTTP_${res.status}`);
  current = pricesFrom(d.prices); asked = null;
  watching.forEach((f) => f(current));
  return d;
}
