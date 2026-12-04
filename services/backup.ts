// The admin's Backup page and the bell's two-week reminder: when the last backup was
// downloaded (and by whom), what's in one, and the two downloads.

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';
const token = () => localStorage.getItem('authToken') || '';

export interface LastBackup { at: string; by: string }
export interface BackupStatus {
  last: LastBackup | null;
  counts?: { bookings: number; history: number; events: number; admins: number };
}
/** a download finished: the page and the bell read the new date */
export const BACKUP_DONE = 'mayanov:backup-done';
/** the bell asks for a backup when the last one is this old (or there's none yet) */
export const BACKUP_EVERY_MS = 14 * 24 * 3_600_000;

export async function backupStatus(withCounts = false): Promise<BackupStatus> {
  const res = await fetch(`${API_BASE}/api/admin/backup/status${withCounts ? '?counts=1' : ''}`, {
    cache: 'no-store', credentials: 'include', headers: { Authorization: `Bearer ${token()}` },
  });
  if (!res.ok) throw new Error('Couldn’t load the backup details.');
  return res.json();
}

/** downloads the backup (everything, .json) or the bookings (a .csv for Google Sheets) */
export async function download(what: 'backup' | 'sheet'): Promise<void> {
  const path = what === 'backup' ? '/api/admin/backup' : '/api/admin/backup/bookings.csv';
  const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store', credentials: 'include', headers: { Authorization: `Bearer ${token()}` } });
  if (!res.ok) throw new Error(what === 'backup' ? 'The backup didn’t download. Try again.' : 'The bookings didn’t download. Try again.');
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1]
    || (what === 'backup' ? 'mayanov-backup.json' : 'mayanov-bookings.csv');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  if (what === 'backup') window.dispatchEvent(new Event(BACKUP_DONE));
}

/** whole days since the last backup (null: never) */
export const daysSince = (last: LastBackup | null, now = Date.now()) =>
  last ? Math.max(0, Math.floor((now - Date.parse(last.at)) / 86_400_000)) : null;
export const daysWord = (d: number) => (d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
/** time for a backup: none yet, or the last one is two weeks old */
export const backupDue = (last: LastBackup | null, now = Date.now()) =>
  !last || now - Date.parse(last.at) >= BACKUP_EVERY_MS;
