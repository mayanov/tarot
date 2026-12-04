import React, { useEffect, useState } from 'react';
import { InlineLoader } from './ui/InlineLoader';
import { adminNames } from '../../services/adminUsers';
import { backupStatus, download, daysSince, daysWord, BACKUP_DONE, type BackupStatus } from '../../services/backup';

// Backup (the "Backup" board): when the last backup was downloaded, one button for the
// backup itself (one file with everything, to keep in Google Drive) and beside it, quieter,
// the bookings alone for Google Sheets; then what a backup holds, counted. Nothing here
// changes or deletes anything; putting a backup back is done separately, on request.

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
const n = (x: number) => x.toLocaleString('en-US');

const BackupView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [status, setStatus] = useState<BackupStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<'backup' | 'sheet' | null>(null);
    const [names, setNames] = useState<Map<string, string>>(new Map());

    const load = () => backupStatus(true).then((s) => { setStatus(s); setFailed(false); }).catch(() => setFailed(true));
    useEffect(() => {
        load();
        adminNames().then(setNames);
        window.addEventListener(BACKUP_DONE, load);
        return () => window.removeEventListener(BACKUP_DONE, load);
    }, []);

    const get = async (what: 'backup' | 'sheet') => {
        setBusy(what);
        try {
            await download(what);
            showToast(what === 'backup' ? 'Backup downloaded. Keep it in Google Drive.' : 'Bookings downloaded. Open the file in Google Sheets.', 'success');
        } catch (e) { showToast(e instanceof Error ? e.message : 'Download failed. Try again.', 'error'); }
        setBusy(null);
    };

    const last = status?.last || null;
    const days = daysSince(last);
    const by = last ? names.get(last.by.toLowerCase()) || last.by : '';
    const c = status?.counts;
    const rows: [string, string][] = c ? [
        ['Bookings and orders', n(c.bookings)],
        ['Booking history', `${n(c.history)} change${c.history === 1 ? '' : 's'}`],
        ['Events', n(c.events)],
        ['Settings', 'included'],
        ['Admins', 'names and emails, no passwords'],
    ] : [];

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
            <div className="max-w-[40rem] rounded-2xl bg-surface-1 px-6 py-7 sm:px-9 sm:py-8">
                <h1 className="text-[34px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Backup</h1>
                <p className="mt-2 text-[15px] text-text-subtle">
                    {!status && !failed ? 'Last backup: …'
                        : failed ? 'Couldn’t load when the last backup was.'
                        : last ? <>Last backup: <b className="text-text-light font-semibold">{fmtDay(last.at)}</b> · {daysWord(days!)}{by && <> · by {by}</>}</>
                        : 'No backup yet.'}
                </p>

                <div className="mt-7 flex flex-col sm:flex-row gap-3">
                    <button type="button" onClick={() => get('backup')} disabled={!!busy}
                        className="rounded-xl bg-lilac text-white px-6 py-3.5 text-[15px] font-semibold hover:bg-lilac/90 transition-colors disabled:opacity-60">
                        {busy === 'backup' ? 'Preparing…' : 'Download backup'}
                    </button>
                    <button type="button" onClick={() => get('sheet')} disabled={!!busy}
                        className="rounded-xl border border-adm-line-2 bg-surface-1 px-5 py-3.5 text-[15px] font-semibold text-text-light hover:bg-adm-hover transition-colors disabled:opacity-60">
                        {busy === 'sheet' ? 'Preparing…' : 'Bookings for Google Sheets'}
                    </button>
                </div>
                <p className="mt-3.5 text-[14px] leading-relaxed text-text-subtle">
                    Backup: one file with everything, keep it in Google Drive. Google Sheets: just a list of your bookings to look through, not a backup.
                </p>

                <div className="mt-7 rounded-xl bg-adm-hover px-5 py-1.5">
                    <div className="pt-2.5 pb-0.5 text-[14px] font-semibold text-text-subtle">What’s in it</div>
                    {!c ? (failed ? <p className="py-3 text-sm text-text-subtle">—</p> : <div className="py-3"><InlineLoader /></div>) : (
                        <dl className="divide-y divide-adm-line">
                            {rows.map(([k, v]) => (
                                <div key={k} className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]">
                                    <dt className="text-text-subtle">{k}</dt>
                                    <dd className="text-right text-text-light tabular-nums">{v}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </div>
            </div>
        </div>
    );
};

export default BackupView;
