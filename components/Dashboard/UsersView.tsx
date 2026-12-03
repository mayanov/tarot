import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import Dialog, { FIELD, FIELD_LABEL } from './ui/Dialog';
import EmptyState from './ui/EmptyState';
import { LoaderCard } from './ui/InlineLoader';
import { listAdmins, addAdmin, setAdminName, setAdminPassword, removeAdmin, forgetAdminNames, type AdminUser } from '../../services/adminUsers';

// Manage users (the "Manage users" board): who can sign in here, with their name, since
// when, and when they last used the dashboard. One ··· per row opens a short menu: Edit
// name, Reset password, Remove access; each is its own small step with one button.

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

type Step = { kind: 'add' } | { kind: 'name' | 'password' | 'remove'; user: AdminUser };

const PRIMARY = 'px-5 py-2 rounded-full bg-lilac text-white text-sm font-semibold hover:bg-lilac-dark transition-colors disabled:opacity-50';
const DANGER = 'px-5 py-2 rounded-full bg-[#b42318] text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50';
const QUIET = 'px-4 py-2 rounded-full text-sm text-text-subtle hover:text-text-light transition-colors';

/** the ··· menu on a row */
const RowMenu: React.FC<{ me: boolean; onPick: (k: 'name' | 'password' | 'remove') => void; label: string }> = ({ me, onPick, label }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', away);
        document.addEventListener('keydown', esc);
        return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
    }, [open]);
    const item = (k: 'name' | 'password' | 'remove', text: string, danger = false) => (
        <button type="button" role="menuitem" onClick={() => { setOpen(false); onPick(k); }}
            className={`block w-full text-left px-3.5 py-2.5 rounded-lg text-sm transition-colors hover:bg-adm-hover ${danger ? 'due-late-text' : 'text-text-light'}`}>{text}</button>
    );
    return (
        <div ref={ref} className="relative">
            <button type="button" aria-label={`Actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
                className={`grid place-items-center w-9 h-9 rounded-lg text-lilac transition-colors ${open ? 'bg-lilac/12' : 'hover:bg-lilac/10'}`}>
                <MoreHorizontal size={18} />
            </button>
            {open && (
                <div role="menu" className="absolute right-0 top-10 z-20 w-52 rounded-xl bg-surface-1 border border-adm-line-2 shadow-xl p-1.5">
                    {item('name', 'Edit name')}
                    {item('password', me ? 'Change your password' : 'Reset password')}
                    {!me && <><div className="my-1 mx-2 h-px bg-adm-line" />{item('remove', 'Remove access', true)}</>}
                </div>
            )}
        </div>
    );
};

const UsersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [users, setUsers] = useState<AdminUser[] | null>(null);
    const [step, setStep] = useState<Step | null>(null);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const me = myEmail();

    const load = () => listAdmins().then(setUsers).catch(() => setUsers([]));
    useEffect(() => { load(); }, []);

    const open = (s: Step) => {
        setErr(''); setPassword(''); setEmail('');
        setName(s.kind === 'add' ? '' : s.user.name);
        setStep(s);
    };
    const close = () => { if (!busy) setStep(null); };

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
    const pwShort = password.length > 0 && password.length < 6;

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
                <div>
                    <h1 className="text-[34px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">Manage users</h1>
                    {users && <p className="mt-1 text-sm text-text-subtle">{users.length} {users.length === 1 ? 'person' : 'people'} can sign in to this dashboard</p>}
                </div>
                <button type="button" onClick={() => open({ kind: 'add' })}
                    className="inline-flex items-center gap-2 rounded-xl bg-lilac text-white px-5 py-3 text-[14px] font-semibold hover:bg-lilac/90 transition-colors">
                    <Plus size={17} /><span>Add an admin</span>
                </button>
            </div>

            {users === null ? <LoaderCard /> : users.length === 0 ? <EmptyState art="box" title="No admins yet" /> : (
                <div className="bg-surface-1 rounded-2xl">
                    <div className="hidden md:grid grid-cols-[1.3fr_1.5fr_1fr_1fr_44px] gap-4 px-5 py-2.5 border-b border-adm-line text-[12.5px] font-semibold text-text-subtle">
                        <span>Name</span><span>Email</span><span>Since</span><span>Last active</span><span />
                    </div>
                    <ul className="divide-y divide-adm-line">
                        {users.map((u) => {
                            const mine = u.email === me;
                            const a = activeLabel(u.lastActive);
                            return (
                                <li key={u.email} className="grid grid-cols-[1fr_44px] md:grid-cols-[1.3fr_1.5fr_1fr_1fr_44px] gap-x-4 gap-y-0.5 items-center px-5 py-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <span aria-hidden className="w-9 h-9 shrink-0 rounded-full bg-lilac/12 grid place-items-center text-sm font-bold text-lilac">{callName(u).charAt(0).toUpperCase()}</span>
                                        <div className="min-w-0">
                                            {u.name
                                                ? <span className="text-[14px] font-semibold text-text-light">{u.name}</span>
                                                : <button type="button" onClick={() => open({ kind: 'name', user: u })} className="text-[14px] font-semibold text-lilac hover:text-lilac-dark">Add a name</button>}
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
                                    <RowMenu me={mine} label={callName(u)} onPick={(k) => open({ kind: k, user: u })} />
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

            {step?.kind === 'name' && (
                <Dialog size="sm" onClose={close} title="Edit name" subtitle={<span className="break-all">{step.user.email}</span>}
                    footer={<><button type="button" onClick={close} className={QUIET}>Cancel</button><button type="submit" form="admin-step" disabled={busy} className={PRIMARY}>{busy ? 'Saving…' : 'Save'}</button></>}>
                    <form id="admin-step" onSubmit={(e) => run(e, () => setAdminName(step.user.email, name), 'Name saved')} className="px-5 sm:px-6 py-5">
                        <label htmlFor="adm-name" className={FIELD_LABEL}>Name</label>
                        <input id="adm-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={60} />
                        {err && <p className="mt-2 text-[13px] due-late-text">{err}</p>}
                    </form>
                </Dialog>
            )}

            {step?.kind === 'password' && (
                <Dialog size="sm" onClose={close} title={step.user.email === me ? 'Change your password' : `Reset password for ${callName(step.user)}`}
                    footer={<><button type="button" onClick={close} className={QUIET}>Cancel</button><button type="submit" form="admin-step" disabled={busy || password.length < 6} className={PRIMARY}>{busy ? 'Saving…' : 'Set password'}</button></>}>
                    <form id="admin-step" onSubmit={(e) => run(e, () => setAdminPassword(step.user.email, password), 'Password set')} className="px-5 sm:px-6 py-5">
                        <label htmlFor="adm-pw" className={FIELD_LABEL}>New password</label>
                        <input id="adm-pw" type="text" required minLength={6} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} placeholder="At least 6 characters" />
                        <p className="mt-2 text-[13px] text-text-subtle">{step.user.email === me ? 'Use it next time you sign in.' : `The old one stops working. Tell ${callName(step.user)} the new one.`}</p>
                        {err && <p className="mt-2 text-[13px] due-late-text">{err}</p>}
                    </form>
                </Dialog>
            )}

            {step?.kind === 'remove' && (
                <Dialog size="sm" onClose={close} title={`Remove ${callName(step.user)}?`}
                    footer={<><button type="button" onClick={close} className={QUIET}>Cancel</button><button type="button" disabled={busy} onClick={() => run(null, () => removeAdmin(step.user.email), `${callName(step.user)} can’t sign in any more`)} className={DANGER}>{busy ? 'Removing…' : 'Remove access'}</button></>}>
                    <div className="px-5 sm:px-6 py-5 text-[15px] leading-relaxed text-text-light">
                        {callName(step.user)} won’t be able to sign in any more. Their past changes stay in booking history.
                        {err && <p className="mt-2 text-[13px] due-late-text">{err}</p>}
                    </div>
                </Dialog>
            )}
        </div>
    );
};

export default UsersView;
