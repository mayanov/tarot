import React, { useEffect, useState } from 'react';
import { Plus, ChevronRight, X } from 'lucide-react';
import Dialog, { DialogIconButton } from './ui/Dialog';
import Button, { BTN } from './ui/Button';
import EmptyState from './ui/EmptyState';
import { SortHead, useSort, compare } from './ui/SortHead';
import { LoaderCard } from './ui/InlineLoader';
import { listAdmins, addAdmin, updateAdmin, removeAdmin, forgetAdminNames, AdminUserError, type AdminUser } from '../../services/adminUsers';
import { PhoneBar } from './ui/PhoneBar';

// Manage users: who can sign in here, with their name, since when, and when they last used
// the dashboard. Tapping a row opens the person (the board "Admin detail, view and edit"):
// just the facts, laid out like a customer's popup, with one Edit. Edit is one form (name,
// email, new password, one Save), the same rows as Add booking and as Add an admin. Remove
// access sits in Edit, asks once in place of the form, and isn't there on yourself.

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
/** in the popup, the whole date: "Now", "19 Dec 2026, 14:20" or 'Not yet' */
const activeFull = (iso: string | null): { text: string; now: boolean } => {
    const a = activeLabel(iso);
    if (a.now || a.text === '—') return a.now ? a : { text: 'Not yet', now: false };
    const time = new Date(iso as string).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
    return { text: `${sinceLabel(iso)}, ${time}`, now: false };
};
const callName = (u: AdminUser) => u.name || u.email;

type Step = { kind: 'add' } | { kind: 'view' | 'edit' | 'remove'; user: AdminUser };

const TITLE = 'font-serif';
// the fields of Add booking: 32px tall, and on a phone 44px with the label above
const F = 'w-full h-8 rounded-lg border bg-surface-1 px-3 text-sm text-text-light placeholder:text-text-subtle focus:outline-none focus:ring-[3px] max-sm:h-[44px] max-sm:rounded-[10px] max-sm:text-[16px]';
const F_OK = 'border-adm-line-2 focus:border-lilac focus:ring-lilac/15';
const F_BAD = 'border-[#C2412D] ring-[3px] ring-[#C2412D]/15 focus:ring-[#C2412D]/15';
const PHONE_FOOT = '!h-[44px] !rounded-[10px] !text-[15px]';
const REMOVE = 'font-semibold due-late-text hover:underline';
const RED = '!bg-[#C2412D] hover:!bg-[#a93624]';

/** one row of the form: its label (left; above on a phone), the field, and a line under it */
const Row: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; note?: string; bad?: string }> = ({ id, label, note, bad, ...input }) => (
    <div className="grid sm:grid-cols-[6rem_minmax(0,1fr)] gap-x-3 py-1.5 max-sm:py-[7px]">
        <label htmlFor={id} className="whitespace-nowrap text-[13px] leading-8 text-text-subtle max-sm:text-[14px] max-sm:leading-normal max-sm:mb-1.5">{label}</label>
        <div className="min-w-0">
            <input id={id} className={`${F} ${bad ? F_BAD : F_OK}`} aria-invalid={bad ? true : undefined} aria-describedby={bad || note ? `${id}-note` : undefined} {...input} />
            {(bad || note) && <p id={`${id}-note`} role={bad ? 'alert' : undefined} className={`mt-1.5 text-[13px] leading-[1.45] ${bad ? 'due-late-text' : 'text-text-subtle'}`}>{bad || note}</p>}
        </div>
    </div>
);

const UsersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [users, setUsers] = useState<AdminUser[] | null>(null);
    // sorted by a column heading
    const [sort, onSort] = useSort<'name' | 'email' | 'since' | 'active'>({ key: 'name', dir: 'asc' });
    const userVal = (u: AdminUser) => sort.key === 'name' ? (u.name || u.email) : sort.key === 'email' ? u.email : sort.key === 'since' ? u.since : u.lastActive;
    const [step, setStep] = useState<Step | null>(null);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    // what went wrong, under its field (or at the form's end)
    const [err, setErr] = useState<{ text: string; field?: 'email' | 'password' } | null>(null);
    const me = myEmail();

    const load = () => listAdmins().then(setUsers).catch(() => setUsers([]));
    useEffect(() => { load(); }, []);

    const open = (s: Step) => {
        setErr(null); setPassword('');
        setName(s.kind === 'add' ? '' : s.user.name);
        setEmail(s.kind === 'add' ? '' : s.user.email);
        setStep(s);
    };
    const close = () => { if (!busy) setStep(null); };

    /** do it, then on to the next step (null closes); what went wrong stays on the form */
    const run = async (work: () => Promise<unknown>, done: string, next: Step | null) => {
        setBusy(true); setErr(null);
        try {
            await work();
            forgetAdminNames();
            showToast(done, 'success');
            setStep(next);
            load();
        } catch (x) {
            setErr({ text: x instanceof Error ? x.message : 'Something went wrong. Try again.', field: x instanceof AdminUserError ? x.field : undefined });
        }
        setBusy(false);
    };
    const add = (e: React.FormEvent) => {
        e.preventDefault();
        run(() => addAdmin(name.trim(), email.trim(), password), `${name.trim() || email.trim()} can sign in now`, null);
    };
    const save = (e: React.FormEvent) => {
        e.preventDefault();
        if (step?.kind !== 'edit') return;
        const u = step.user;
        const n = name.trim(), m = email.trim();
        if (n === u.name && m === u.email && !password) { open({ kind: 'view', user: u }); return; }
        run(() => updateAdmin(u.email, { name: n, newEmail: m, password: password || undefined }), 'Saved', { kind: 'view', user: { ...u, name: n, email: m } });
    };
    const bad = (f: 'email' | 'password') => (err?.field === f ? err.text : undefined);
    const typed = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setErr(null); };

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
                                    <button type="button" onClick={() => open({ kind: 'view', user: u })} aria-label={`Open ${callName(u)}`}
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

            {step?.kind === 'add' && (() => {
                const main = (cls = '') => <Button type="submit" form="admin-form" size="sm" className={cls} disabled={busy}>{busy ? 'Adding…' : 'Add admin'}</Button>;
                const cancel = (cls = '') => <Button type="button" variant="secondary" size="sm" className={cls} onClick={close}>Cancel</Button>;
                return (
                    <Dialog size="person" phoneFit onClose={close} label="Add an admin" title={<span className={TITLE}>Add an admin</span>}
                        phoneFooter={<>{cancel(PHONE_FOOT)}{main(PHONE_FOOT)}</>} footer={<>{cancel()}{main()}</>}>
                        <form id="admin-form" onSubmit={add} className="px-5 sm:px-6 pt-3.5 pb-4 max-sm:px-4 max-sm:pt-0 max-sm:pb-2.5">
                            <Row id="adm-name" label="Name" required autoFocus maxLength={60} value={name} onChange={typed(setName)} />
                            <Row id="adm-email" label="Email" type="email" required value={email} onChange={typed(setEmail)} bad={bad('email')} />
                            <Row id="adm-pw" label="Password" type="text" autoComplete="new-password" required minLength={6} placeholder="At least 6 characters" value={password} onChange={typed(setPassword)} bad={bad('password')} />
                            {err && !err.field && <p role="alert" className="pt-1.5 text-[13px] due-late-text">{err.text}</p>}
                        </form>
                    </Dialog>
                );
            })()}

            {step?.kind === 'view' && (() => {
                const u = step.user;
                const a = activeFull(u.lastActive);
                const facts = [
                    { k: 'Email', v: u.email, cls: 'text-text-light break-all' },
                    { k: 'Last active', v: a.text, cls: a.now ? 'text-sage' : 'text-text-light' },
                ];
                return (
                    <Dialog size="person" phoneFit onClose={close} label={`Admin ${callName(u)}`} title={callName(u)}
                        head={(
                            <div className="flex items-center gap-4 sm:pt-1 max-sm:gap-1 max-sm:-mr-2.5 max-sm:-mb-1">
                                <span aria-hidden className="max-sm:hidden grid place-items-center w-14 h-14 shrink-0 rounded-full text-white font-serif text-[24px] font-bold"
                                    style={{ background: 'linear-gradient(135deg,#8E63C7,#5B3590)' }}>{callName(u).charAt(0).toUpperCase()}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2.5">
                                        <span className="min-w-0 truncate font-serif text-[22px] sm:text-[28px] font-bold leading-[1.15] text-text-light">{callName(u)}</span>
                                        {u.email === me && <span className="shrink-0 rounded-full bg-adm-hover px-2.5 py-0.5 text-[12px] font-semibold text-text-subtle">You</span>}
                                    </div>
                                    <div className="mt-1 max-sm:mt-0.5 text-[13px] max-sm:text-[14px] text-text-subtle tabular-nums">Admin since {sinceLabel(u.since)}</div>
                                </div>
                                <div className="shrink-0 flex items-center gap-1.5 sm:-mr-2 max-sm:gap-0">
                                    <button type="button" onClick={() => open({ kind: 'edit', user: u })} className={`${BTN} max-sm:!border-0 max-sm:!bg-transparent max-sm:!px-2.5 max-sm:!text-lilac`}>Edit</button>
                                    <DialogIconButton label="Close" onClick={close}><X size={18} /></DialogIconButton>
                                </div>
                            </div>
                        )}>
                        <div className="border-t border-adm-line px-5 sm:px-6 py-5 max-sm:px-4 max-sm:pt-2.5 max-sm:pb-7 max-sm:!bg-transparent" style={{ background: 'color-mix(in srgb, #4A3482 4%, var(--adm-surface-1))' }}>
                            <div className="rounded-xl border border-adm-line bg-surface-1 px-4 pt-3.5 pb-1.5 max-sm:border-0 max-sm:rounded-none max-sm:p-0">
                                <div className="mb-1.5 text-[17px] font-bold text-text-light max-sm:hidden">Details</div>
                                {facts.map((f, i) => (
                                    <div key={f.k} className={`flex items-baseline justify-between gap-3 py-2 max-sm:items-center max-sm:justify-start max-sm:min-h-[36px] max-sm:py-0.5 max-sm:border-0 ${i ? 'border-t border-adm-line' : ''}`}>
                                        <span className="shrink-0 text-[13px] text-text-subtle max-sm:w-[100px] max-sm:text-[14px]">{f.k}</span>
                                        <span className={`min-w-0 text-right max-sm:text-left text-[14px] max-sm:text-[15px] tabular-nums ${f.cls}`}>{f.v}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </Dialog>
                );
            })()}

            {step?.kind === 'edit' && (() => {
                const u = step.user;
                const mine = u.email === me;
                const moved = email.trim() !== u.email;
                const back = () => { if (!busy) open({ kind: 'view', user: u }); };
                const main = (cls = '') => <Button type="submit" form="admin-form" size="sm" className={cls} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>;
                const cancel = (cls = '') => <Button type="button" variant="secondary" size="sm" className={cls} onClick={back}>Cancel</Button>;
                const remove = (cls: string) => !mine && <button type="button" disabled={busy} onClick={() => open({ kind: 'remove', user: u })} className={`${REMOVE} ${cls}`}>Remove access</button>;
                return (
                    <Dialog size="person" phoneFit onClose={close} label={`Edit ${callName(u)}`} title={<span className={TITLE}>Edit admin</span>}
                        phoneFooter={<>{cancel(PHONE_FOOT)}{main(PHONE_FOOT)}</>}
                        footer={<>{remove('mr-auto py-1.5 text-[13px]')}{cancel()}{main()}</>}>
                        <form id="admin-form" onSubmit={save} className="px-5 sm:px-6 pt-3.5 pb-4 max-sm:px-4 max-sm:pt-0 max-sm:pb-2.5">
                            <Row id="adm-name" label="Name" autoFocus maxLength={60} value={name} onChange={typed(setName)} />
                            <Row id="adm-email" label="Email" type="email" required value={email} onChange={typed(setEmail)} bad={bad('email')}
                                note={moved ? `${mine ? 'You sign' : `${u.name || 'They'} ${u.name ? 'signs' : 'sign'}`} in with this from now on.${password ? '' : ' Same password.'}` : undefined} />
                            <Row id="adm-pw" label="New password" type="text" autoComplete="new-password" minLength={6} placeholder="Leave empty to keep the current one" value={password} onChange={typed(setPassword)} bad={bad('password')} />
                            {err && !err.field && <p role="alert" className="pt-1.5 text-[13px] due-late-text">{err.text}</p>}
                            {remove('sm:hidden py-[13px] text-[15px]')}
                        </form>
                    </Dialog>
                );
            })()}

            {step?.kind === 'remove' && (() => {
                const u = step.user;
                const who = callName(u);
                const main = (cls = '') => <Button type="button" size="sm" className={`${RED} ${cls}`} disabled={busy}
                    onClick={() => run(() => removeAdmin(u.email), `${who} can’t sign in any more`, null)}>{busy ? 'Removing…' : 'Remove access'}</Button>;
                const keep = (cls = '') => <Button type="button" variant="secondary" size="sm" className={cls} onClick={() => { if (!busy) open({ kind: 'edit', user: u }); }}>Keep</Button>;
                return (
                    <Dialog size="person" phoneFit onClose={close} label={`Remove ${who}?`} title={<span className={TITLE}>Remove {who}?</span>}
                        phoneFooter={<>{keep(PHONE_FOOT)}{main(PHONE_FOOT)}</>} footer={<>{keep()}{main()}</>}>
                        <div className="px-5 sm:px-6 pt-[18px] pb-5 max-sm:px-4 max-sm:pt-2 text-[14px] max-sm:text-[15px] leading-[1.55] text-text-light">
                            {who} is signed out and can’t sign in any more.{u.name ? ' Their name stays in the booking history.' : ''}
                            {err && <p role="alert" className="pt-2 text-[13px] due-late-text">{err.text}</p>}
                        </div>
                    </Dialog>
                );
            })()}
        </div>
    );
};

export default UsersView;
