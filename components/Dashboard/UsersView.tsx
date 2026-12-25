import React, { useEffect, useState } from 'react';
import { Plus, ChevronRight } from 'lucide-react';
import Dialog, { FIELD, FIELD_LABEL } from './ui/Dialog';
import EmptyState from './ui/EmptyState';
import { SortHead, useSort, compare } from './ui/SortHead';
import { LoaderCard } from './ui/InlineLoader';
import { listAdmins, addAdmin, setAdminName, setAdminPassword, removeAdmin, forgetAdminNames, type AdminUser } from '../../services/adminUsers';
import { PhoneBar } from './ui/PhoneBar';

// Manage users (the "Manage users" board): who can sign in here, with their name, since
// when, and when they last used the dashboard. Tapping a row opens the person, view first:
// their name big, then one fact per line. Edit beside Name turns that line into a field;
// Reset password (your own: Change your password) becomes one short step in place; Remove
// access sits apart at the bottom and asks once. Your own row has no Remove access.

const TZ = 'Asia/Jakarta';
const ACTIVE_NOW_MS = 10 * 60_000;

const myEmail = (): string => {
    try {
        const t = localStorage.getItem('authToken') || '';
        return String(JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '');
    } catch { return ''; }
};
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });
const sinceLabel = (iso: string | null) => {
    const d = iso ? new Date(iso) : null;
    return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '—';
};
/** "Now", "Today 14:20", "Yesterday 09:05", "9 days ago", "12 Oct 2026", or '—' */
const activeLabel = (iso: string | null, now = Date.now()): { text: string; now: boolean } => {
    const d = iso ? new Date(iso) : null;
    if (!d || !Number.isFinite(d.getTime())) return { text: '—', now: false };
    const ago = now - d.getTime();
    if (ago < ACTIVE_NOW_MS) return { text: 'Now', now: true };
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
    if (day(d) === day(new Date(now))) return { text: `Today ${time}`, now: false };
    if (day(d) === day(new Date(now - 86_400_000))) return { text: `Yesterday ${time}`, now: false };
    const days = Math.round(ago / 86_400_000);
    if (days < 30) return { text: `${days} days ago`, now: false };
    return { text: sinceLabel(iso), now: false };
};
const callName = (u: AdminUser) => u.name || u.email;

type Step = { kind: 'add' } | { kind: 'person'; user: AdminUser };
/** what the person popup is doing: just showing, or one line being changed */
type Mode = 'view' | 'name' | 'pw' | 'remove';

const PRIMARY = 'px-5 py-2 rounded-full bg-lilac text-white text-sm font-semibold hover:bg-lilac-dark transition-colors disabled:opacity-50';
const SMALL_PRIMARY = 'shrink-0 px-4 py-2 rounded-full bg-lilac text-white text-sm font-semibold hover:bg-lilac-dark transition-colors disabled:opacity-50';
const DANGER = 'px-5 py-2 rounded-full bg-[#b42318] text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50';
const QUIET = 'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover';
const LINK = 'shrink-0 text-sm font-semibold text-lilac hover:text-lilac-dark';

const UsersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [users, setUsers] = useState<AdminUser[] | null>(null);
    // sorted by a column heading
    const [sort, onSort] = useSort<'name' | 'email' | 'since' | 'active'>({ key: 'name', dir: 'asc' });
    const userVal = (u: AdminUser) => sort.key === 'name' ? (u.name || u.email) : sort.key === 'email' ? u.email : sort.key === 'since' ? u.since : u.lastActive;
    const [step, setStep] = useState<Step | null>(null);
    const [mode, setMode] = useState<Mode>('view');
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const me = myEmail();

    const load = () => listAdmins().then(setUsers).catch(() => setUsers([]));
    useEffect(() => { load(); }, []);

    const open = (s: Step) => {
        setErr(''); setPassword(''); setEmail(''); setMode('view');
        setName(s.kind === 'add' ? '' : s.user.name);
        setStep(s);
    };
    const close = () => { if (!busy) setStep(null); };
    const to = (m: Mode) => {
        if (busy) return;
        setErr(''); setPassword('');
        if (step?.kind === 'person') setName(step.user.name);
        setMode(m);
    };

    /** do it, then close the popup (adding or removing someone) */
    const run = async (e: React.FormEvent | null, work: () => Promise<unknown>, done: string) => {
        e?.preventDefault();
        setBusy(true); setErr('');
        try {
            await work();
            forgetAdminNames();
            showToast(done, 'success');
            setStep(null);
            load();
        } catch (x) { setErr(x instanceof Error ? x.message : 'Something went wrong. Try again.'); }
        setBusy(false);
    };
    /** do it, then stay on the person with the line back to how it reads */
    const change = async (e: React.FormEvent, work: () => Promise<unknown>, done: string, user?: AdminUser) => {
        e.preventDefault();
        setBusy(true); setErr('');
        try {
            await work();
            forgetAdminNames();
            showToast(done, 'success');
            if (user) setStep({ kind: 'person', user });
            setMode('view'); setPassword('');
            load();
        } catch (x) { setErr(x instanceof Error ? x.message : 'Something went wrong. Try again.'); }
        setBusy(false);
    };
    const pwShort = password.length > 0 && password.length < 6;

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8 max-sm:pt-[60px] max-sm:space-y-4">
            <PhoneBar title="Manage users">
                <button type="button" onClick={() => open({ kind: 'add' })} aria-label="Add an admin"><Plus size={22} /></button>
            </PhoneBar>
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 max-sm:[&>button]:hidden">
                <div>
                    <h1 className="max-sm:hidden text-[34px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Manage users</h1>
                    {users && <p className="mt-1 text-sm text-text-subtle">{users.length} {users.length === 1 ? 'person' : 'people'} can sign in to this dashboard</p>}
                </div>
                <button type="button" onClick={() => open({ kind: 'add' })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] bg-lilac text-white hover:bg-lilac/90">
                    <Plus size={17} /><span>Add an admin</span>
                </button>
            </div>

            {users === null ? <LoaderCard /> : users.length === 0 ? <EmptyState art="box" title="No admins yet" /> : (
                <div className="bg-surface-1 rounded-2xl overflow-hidden">
                    <div className="hidden md:grid grid-cols-[1.3fr_1.5fr_1fr_1fr_32px] gap-4 px-5 py-2.5 border-b border-adm-line text-[12.5px] font-semibold text-text-subtle">
                        <SortHead label="Name" k="name" sort={sort} onSort={onSort} /><SortHead label="Email" k="email" sort={sort} onSort={onSort} /><SortHead label="Since" k="since" sort={sort} onSort={onSort} first="desc" /><SortHead label="Last active" k="active" sort={sort} onSort={onSort} first="desc" /><span />
                    </div>
                    <ul className="divide-y divide-adm-line">
                        {[...users].sort((a, b) => compare(userVal(a), userVal(b), sort.dir)).map((u) => {
                            const mine = u.email === me;
                            const a = activeLabel(u.lastActive);
                            return (
                                <li key={u.email}>
                                    {/* the whole row opens the person */}
                                    <button type="button" onClick={() => open({ kind: 'person', user: u })} aria-label={`Open ${callName(u)}`}
                                        className="w-full text-left grid grid-cols-[1fr_32px] md:grid-cols-[1.3fr_1.5fr_1fr_1fr_32px] gap-x-4 gap-y-0.5 items-center px-5 py-3 hover:bg-adm-hover transition-colors">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span aria-hidden className="w-9 h-9 shrink-0 rounded-full bg-lilac/10 grid place-items-center text-sm font-bold text-lilac">{callName(u).charAt(0).toUpperCase()}</span>
                                            <div className="min-w-0">
                                                {u.name
                                                    ? <span className="text-[14px] font-semibold text-text-light">{u.name}</span>
                                                    : <span className="text-[14px] font-semibold text-lilac">Add a name</span>}
                                                {mine && <span className="text-[12.5px] text-text-subtle"> · you</span>}
                                                {/* on a phone the other facts sit under the name */}
                                                <div className="md:hidden text-[12.5px] text-text-subtle truncate">{u.email}</div>
                                                <div className="md:hidden text-[12.5px] text-text-subtle">Since {sinceLabel(u.since)} · Last active <span className={a.now ? 'text-sage font-medium' : ''}>{a.text}</span></div>
                                            </div>
                                        </div>
                                        <span className="hidden md:block text-[14px] text-text-subtle truncate">{u.email}</span>
                                        <span className="hidden md:block text-[14px] text-text-light tabular-nums">{sinceLabel(u.since)}</span>
                                        <span className={`hidden md:flex items-center gap-2 text-[14px] tabular-nums ${a.now ? 'text-sage font-medium' : 'text-text-subtle'}`}>
                                            {a.now && <span aria-hidden className="w-2 h-2 rounded-full bg-sage" />}{a.text}
                                        </span>
                                        <ChevronRight aria-hidden size={18} className="justify-self-end text-text-subtle" />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
            <p className="text-[12.5px] text-text-subtle">Last active is the last time they used the dashboard, kept to within 10 minutes.</p>

            {step?.kind === 'add' && (
                <Dialog size="sm" onClose={close} title="Add an admin" subtitle="They can sign in to this dashboard with these"
                    footer={<><button type="button" onClick={close} className={QUIET}>Cancel</button><button type="submit" form="admin-step" disabled={busy || pwShort} className={PRIMARY}>{busy ? 'Adding…' : 'Add admin'}</button></>}>
                    <form id="admin-step" onSubmit={(e) => run(e, () => addAdmin(name.trim(), email.trim(), password), `${name.trim() || email.trim()} can sign in now`)} className="px-5 sm:px-6 py-5 space-y-4">
                        <div><label htmlFor="adm-name" className={FIELD_LABEL}>Name</label><input id="adm-name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={60} /></div>
                        <div><label htmlFor="adm-email" className={FIELD_LABEL}>Email</label><input id="adm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="name@example.com" /></div>
                        <div><label htmlFor="adm-pw" className={FIELD_LABEL}>Password</label><input id="adm-pw" type="text" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} placeholder="At least 6 characters" /></div>
                        {err && <p className="text-[13px] due-late-text">{err}</p>}
                    </form>
                </Dialog>
            )}

            {step?.kind === 'person' && (() => {
                const u = step.user;
                const mine = u.email === me;
                const who = callName(u);
                const row = 'flex items-center justify-between gap-4 py-3 border-b border-adm-line last:border-b-0 text-sm';
                const key = 'shrink-0 w-24 text-text-subtle';
                const EDIT_ROW = 'py-3 border-b border-adm-line last:border-b-0 text-sm';
                return (
                    <Dialog size="md" onClose={close} title={u.name || u.email} subtitle={mine ? 'Admin · you' : 'Admin'}
                        footer={mine ? undefined : mode === 'remove' ? (
                            <div className="w-full flex flex-wrap items-center justify-between gap-3">
                                <span className="text-sm text-text-light">{who} can’t sign in any more. Remove?</span>
                                <span className="flex gap-2">
                                    <button type="button" onClick={() => to('view')} className={QUIET}>Keep</button>
                                    <button type="button" disabled={busy} onClick={() => run(null, () => removeAdmin(u.email), `${who} can’t sign in any more`)} className={DANGER}>{busy ? 'Removing…' : 'Remove'}</button>
                                </span>
                            </div>
                        ) : (
                            <div className="w-full flex justify-start">
                                <button type="button" onClick={() => to('remove')} className="py-2 text-sm font-semibold due-late-text hover:underline">Remove access</button>
                            </div>
                        )}>
                        <div className="px-5 sm:px-6 py-1">
                            {mode === 'name' ? (
                                <form onSubmit={(e) => change(e, () => setAdminName(u.email, name), 'Name saved', { ...u, name: name.trim() })} className={EDIT_ROW}>
                                    <label htmlFor="adm-name" className="block text-text-subtle mb-1.5">Name</label>
                                    <input id="adm-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={60} placeholder="Their name" />
                                    <div className="mt-2.5 flex justify-end gap-2">
                                        <button type="button" onClick={() => to('view')} className={QUIET}>Cancel</button>
                                        <button type="submit" disabled={busy || name.trim() === u.name} className={SMALL_PRIMARY}>{busy ? 'Saving…' : 'Save'}</button>
                                    </div>
                                </form>
                            ) : (
                                <div className={row}>
                                    <span className={key}>Name</span>
                                    <span className="flex min-w-0 items-center gap-4">
                                        <span className={`truncate ${u.name ? 'text-text-light' : 'text-text-subtle'}`}>{u.name || 'No name yet'}</span>
                                        <button type="button" onClick={() => to('name')} className={LINK}>{u.name ? 'Edit' : 'Add'}</button>
                                    </span>
                                </div>
                            )}
                            <div className={row}><span className={key}>Email</span><span className="min-w-0 text-right text-text-light break-all">{u.email}</span></div>
                            <div className={row}><span className={key}>Admin since</span><span className="text-text-light">{sinceLabel(u.since)}</span></div>
                            <div className={row}><span className={key}>Last active</span><span className={activeLabel(u.lastActive).now ? 'text-sage font-medium' : 'text-text-light'}>{activeLabel(u.lastActive).text}</span></div>
                            {mode === 'pw' ? (
                                <form onSubmit={(e) => change(e, () => setAdminPassword(u.email, password), mine ? 'Password changed. Use the new one next time.' : `Password set. Tell ${who} the new one.`)} className={EDIT_ROW}>
                                    <label htmlFor="adm-pw" className="block text-text-subtle mb-1.5">{mine ? 'Your new password' : 'New password'}</label>
                                    <input id="adm-pw" type="text" autoFocus autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} placeholder="At least 6 characters" />
                                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                                        <p className={`text-[12.5px] ${pwShort ? 'due-late-text' : 'text-text-subtle'}`}>
                                            {pwShort ? 'At least 6 characters.' : mine ? 'The old one stops working.' : `The old one stops working. Tell ${who} the new one.`}
                                        </p>
                                        <span className="ml-auto flex gap-2">
                                            <button type="button" onClick={() => to('view')} className={QUIET}>Cancel</button>
                                            <button type="submit" disabled={busy || password.length < 6} className={SMALL_PRIMARY}>{busy ? 'Setting…' : 'Set password'}</button>
                                        </span>
                                    </div>
                                </form>
                            ) : (
                                <div className={row}>
                                    <span className={key}>Password</span>
                                    <span className="flex items-center gap-4">
                                        <span aria-label="hidden" className="tracking-[2px] text-text-subtle">••••••••</span>
                                        <button type="button" onClick={() => to('pw')} className={LINK}>{mine ? 'Change your password' : 'Reset password'}</button>
                                    </span>
                                </div>
                            )}
                            {err && <p className="pb-3 text-[13px] due-late-text">{err}</p>}
                        </div>
                    </Dialog>
                );
            })()}
        </div>
    );
};

export default UsersView;
