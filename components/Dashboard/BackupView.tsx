import React, { useEffect, useState } from 'react';
import { sayDate } from './lib/format';
import { InlineLoader } from './ui/InlineLoader';
import { adminNames } from '../../services/adminUsers';
import { backupStatus, download, daysSince, daysWord, BACKUP_DONE, type BackupStatus } from '../../services/backup';
import { PhoneBar } from './ui/PhoneBar';

// Backup (the "Backup" board): when the last backup was downloaded, one button for the
// backup itself (one file with everything, to keep in Google Drive) and beside it, quieter,
// the bookings alone for Google Sheets; then what a backup holds, counted. Nothing here
// changes or deletes anything; putting a backup back is done separately, on request.

const fmtDay = (iso: string) => sayDate(new Date(iso), { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Jakarta' });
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
    // what a backup holds: big figure, what it is, a word on it
    const tiles: [string, string, string][] = c ? [
        [n(c.bookings), 'Bookings and orders', 'every one, with its payment'],
        [n(c.history), 'Booking history', `change${c.history === 1 ? '' : 's'} noted`],
        [n(c.events), 'Events', 'on the website'],
        ['✓', 'Settings', 'included'],
        [n(c.admins), 'Admins', 'names and emails, no passwords'],
    ] : [];

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8 pb-16 max-sm:pt-[60px] max-sm:space-y-4">
            <PhoneBar title="Backup" />
            <div>
                <h1 className="max-sm:hidden text-[34px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Backup</h1>
                <p className="mt-1 max-sm:mt-0 text-[15px] max-sm:text-[14px] text-text-subtle">
                    {!status && !failed ? 'Last backup: …'
                        : failed ? 'Couldn’t load when the last backup was.'
                        : last ? <>Last backup: <b className="text-text-light font-semibold">{fmtDay(last.at)}</b> · {daysWord(days!)}{by && <> · by {by}</>}</>
                        : 'No backup yet.'}
                </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <section className="rounded-2xl bg-surface-1 p-5 sm:p-6 flex flex-col">
                    <h2 className="text-[18px] max-sm:text-[16px] font-bold text-text-light">Download backup</h2>
                    <p className="mt-1 flex-1 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">One file with everything below. Keep it in Google Drive; the bell reminds you every two weeks.</p>
                    <button type="button" onClick={() => get('backup')} disabled={!!busy}
                        className="mt-5 self-start inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] max-sm:text-[12.5px] bg-lilac text-white hover:bg-lilac/90">
                        {busy === 'backup' ? 'Preparing…' : 'Download backup'}
                    </button>
                </section>
                <section className="rounded-2xl bg-surface-1 p-5 sm:p-6 flex flex-col">
                    <h2 className="text-[18px] max-sm:text-[16px] font-bold text-text-light">Bookings for Google Sheets</h2>
                    <p className="mt-1 flex-1 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">Just your bookings, one per row, to look through or sort in Google Sheets. Not a backup.</p>
                    <button type="button" onClick={() => get('sheet')} disabled={!!busy}
                        className="mt-5 self-start inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] max-sm:text-[12.5px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover">
                        {busy === 'sheet' ? 'Preparing…' : 'Download for Sheets'}
                    </button>
                </section>
            </div>

            <section className="rounded-2xl bg-surface-1 p-5 sm:p-6">
                <h2 className="text-[18px] max-sm:text-[16px] font-bold text-text-light">What’s in a backup</h2>
                {!c ? (failed ? <p className="pt-3 text-sm text-text-subtle">—</p> : <div className="pt-4"><InlineLoader /></div>) : (
                    <dl className="mt-4 grid gap-3 grid-cols-2 lg:grid-cols-5">
                        {tiles.map(([v, k, sub]) => (
                            <div key={k} className="rounded-xl bg-adm-hover px-4 py-3.5">
                                <dd className="text-[26px] max-sm:text-[20px] font-bold leading-none tabular-nums text-text-light">{v}</dd>
                                <dt className="mt-2 text-[14px] max-sm:text-[13px] font-semibold text-text-light">{k}</dt>
                                <p className="text-[13px] max-sm:text-[12px] text-text-subtle">{sub}</p>
                            </div>
                        ))}
                    </dl>
                )}
            </section>
        </div>
    );
};

export default BackupView;
