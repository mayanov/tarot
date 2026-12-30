import React, { useEffect, useMemo, useState } from 'react';
import EmptyState from './ui/EmptyState';
import { Plus, Pencil, Trash2, Check, X, ChevronUp, ChevronDown } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import { CONTROL } from './ui/Field';
import InlineLoader from './ui/InlineLoader';
import RowMenu from './ui/RowMenu';
import { fetchEvents, createEvent, updateEvent, deleteEvent, moveEvent, EventItem } from '../../services/events';

// Admin — manage the "Events & Collaborations" list shown on the public site.
// Add an event (year, title, location), edit one in place, move it up/down within
// its year, or delete it.
const FLD = `w-full px-3 py-2 max-sm:h-[44px] max-sm:rounded-[10px] ${CONTROL}`;
const LBL = 'block text-[12.5px] font-medium text-text-subtle mb-1.5';
const thisYear = String(new Date().getFullYear());
// newest year first; within a year, the most recently added first (matches the server)
const sortNewestFirst = (list: EventItem[]) =>
    [...list].sort((a, b) => (+b.year - +a.year) || (((b as any).order ?? 0) - ((a as any).order ?? 0)));

const EventsView: React.FC = () => {
    const [events, setEvents] = useState<EventItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [phoneAdd, setPhoneAdd] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    // add form
    const [draft, setDraft] = useState({ year: thisYear, title: '', loc: '' });
    const [adding, setAdding] = useState(false);

    // inline edit
    const [editId, setEditId] = useState<string | null>(null);
    const [edit, setEdit] = useState({ year: '', title: '', loc: '' });
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError('');
        try { setEvents(await fetchEvents(true)); }
        catch { setError('Could not load events. Is the server running?'); }
        finally { setLoading(false); }
    };
    useEffect(() => { load(); }, []);

    const flash = (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice(''), 2600); };

    const add = async (e: React.FormEvent) => {
        e.preventDefault();
        setAdding(true);
        setError('');
        try {
            const created = await createEvent(draft);
            setEvents((list) => sortNewestFirst([created, ...list]));
            setDraft({ year: draft.year, title: '', loc: '' });
            setPhoneAdd(false);
            load();
            flash('Event added — it’s live on the site.');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not add the event.');
        } finally { setAdding(false); }
    };

    const startEdit = (ev: EventItem) => { setEditId(ev.id!); setEdit({ year: ev.year, title: ev.title, loc: ev.loc }); };
    const saveEdit = async () => {
        if (!editId) return;
        setBusyId(editId);
        setError('');
        try {
            const updated = await updateEvent(editId, edit);
            setEvents((list) => sortNewestFirst(list.map((e) => (e.id === updated.id ? updated : e))));
            setEditId(null);
            load();
            flash('Event updated.');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the event.');
        } finally { setBusyId(null); }
    };

    const remove = async (ev: EventItem) => {
        if (!ev.id || !window.confirm(`Delete “${ev.title}” (${ev.year})? This removes it from the website.`)) return;
        setBusyId(ev.id);
        setError('');
        try {
            await deleteEvent(ev.id);
            setEvents((list) => list.filter((e) => e.id !== ev.id));
            load();
            flash('Event deleted.');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not delete the event.');
        } finally { setBusyId(null); }
    };

    // reorder within the same year — swap with the neighbour on screen right away,
    // then take the server's list
    const move = async (ev: EventItem, dir: 'up' | 'down') => {
        if (!ev.id) return;
        setBusyId(ev.id);
        setError('');
        setEvents((list) => {
            const i = list.indexOf(ev);
            const j = dir === 'up' ? i - 1 : i + 1;
            if (i < 0 || !list[j] || list[j].year !== ev.year) return list;
            const next = [...list];
            [next[i], next[j]] = [next[j], next[i]];
            return next;
        });
        try {
            const { events: fresh } = await moveEvent(ev.id, dir);
            setEvents(fresh);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not move the event.');
            load();
        } finally { setBusyId(null); }
    };

    // group by year (list already comes newest-first)
    const byYear = useMemo(() => {
        const groups: { year: string; items: EventItem[] }[] = [];
        events.forEach((ev) => {
            const g = groups[groups.length - 1];
            if (g && g.year === ev.year) g.items.push(ev);
            else groups.push({ year: ev.year, items: [ev] });
        });
        return groups;
    }, [events]);

    return (
        <div className="space-y-6 max-sm:space-y-3.5 pt-20 lg:pt-8 max-sm:pt-[48px] p-4 md:px-8 pb-16">
            <PageHeader
                title="Site events"
                tone="admin"
                note="Events and collaborations, as listed on the website. Changes go live right away."
                onRefresh={load}
                refreshing={loading}
            >
                {/* on a phone the list comes first; + opens the form (the board 'Admin on mobile') */}
                <div className="sm:hidden"><Button onClick={() => setPhoneAdd((o) => !o)} aria-label="Add an event" aria-expanded={phoneAdd}>{phoneAdd ? <X size={18} /> : <Plus size={18} />}</Button></div>
            </PageHeader>

            {/* ADD */}
            <Card className={`p-5 max-sm:p-4 ${phoneAdd ? '' : 'max-sm:hidden'}`}>
                <h2 className="text-sm font-semibold text-text-light mb-4">Add an event</h2>
                <form onSubmit={add} className="grid gap-4 sm:grid-cols-[7rem_1fr_1fr_auto] sm:items-end">
                    <div>
                        <label className={LBL} htmlFor="ev-year">Year</label>
                        <input id="ev-year" className={FLD} inputMode="numeric" maxLength={4} value={draft.year}
                            onChange={(e) => setDraft({ ...draft, year: e.target.value.replace(/\D/g, '') })} required />
                    </div>
                    <div>
                        <label className={LBL} htmlFor="ev-title">Event / collaboration</label>
                        <input id="ev-title" className={FLD} placeholder="e.g. Halloween Night at …" maxLength={140} value={draft.title}
                            onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
                    </div>
                    <div>
                        <label className={LBL} htmlFor="ev-loc">Venue / partner</label>
                        <input id="ev-loc" className={FLD} placeholder="e.g. Hotel Ciputra Jakarta" maxLength={140} value={draft.loc}
                            onChange={(e) => setDraft({ ...draft, loc: e.target.value })} />
                    </div>
                    <Button type="submit" disabled={adding || !draft.title.trim() || draft.year.length !== 4}>
                        <Plus size={16} /> {adding ? 'Adding…' : 'Add event'}
                    </Button>
                </form>
            </Card>

            {(error || notice) && (
                <p className={`text-sm rounded-lg px-4 py-2.5 ${error ? 'bg-coral/10 text-coral-deep border border-coral/30' : 'bg-lilac/10 text-lilac border border-lilac/25'}`}>
                    {error || notice}
                </p>
            )}

            {/* LIST */}
            <Card className="overflow-hidden">
                {loading && !events.length ? (
                    <InlineLoader />
                ) : !events.length ? (
                    <EmptyState art="box" title="No events yet" note="Add the first one above." />
                ) : (
                    <>
                    {/* Event and Venue side by side, a band per year (on a phone the venue sits under the name) */}
                    <div className="hidden sm:grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_9rem] gap-x-5 px-5 py-3 text-[12.5px] font-semibold text-text-subtle border-b border-adm-line"><span>Event</span><span>Venue</span></div>
                    {byYear.map((g) => (
                        <div key={g.year} className="border-b border-adm-line last:border-0">
                            <div className="flex items-center h-9 px-5 bg-adm-hover border-b border-adm-line text-[13px] font-semibold text-text-light">{g.year}</div>
                            <ul>
                                {g.items.map((ev, idx) => {
                                    const editing = editId === ev.id;
                                    const busy = busyId === ev.id;
                                    return (
                                        <li key={ev.id} className="px-5 py-2 max-sm:px-3.5 max-sm:py-2 border-t border-adm-line first:border-t-0">
                                            {editing ? (
                                                <div className="grid gap-3 sm:grid-cols-[6rem_1fr_1fr_auto] sm:items-center">
                                                    <input className={FLD} aria-label="Year" inputMode="numeric" maxLength={4} value={edit.year}
                                                        onChange={(e) => setEdit({ ...edit, year: e.target.value.replace(/\D/g, '') })} />
                                                    <input className={FLD} aria-label="Event" maxLength={140} value={edit.title}
                                                        onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                                                    <input className={FLD} aria-label="Venue / partner" maxLength={140} value={edit.loc}
                                                        onChange={(e) => setEdit({ ...edit, loc: e.target.value })} />
                                                    <div className="flex gap-2">
                                                        <Button size="sm" onClick={saveEdit} disabled={busy || !edit.title.trim() || edit.year.length !== 4}><Check size={14} /> Save</Button>
                                                        <Button size="sm" variant="secondary" onClick={() => setEditId(null)}><X size={14} /> Cancel</Button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-4 sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_9rem] sm:gap-x-5">
                                                    <div className="min-w-0 flex-1 sm:contents">
                                                        <p className="text-[14px] max-sm:text-[15px] max-sm:font-medium text-text-light truncate">{ev.title}</p>
                                                        <p className={`text-[14px] text-text-light max-sm:text-text-subtle truncate max-sm:mt-0.5 ${ev.loc ? '' : 'max-sm:hidden'}`}>{ev.loc || <span className="text-text-subtle">—</span>}</p>
                                                    </div>
                                                    {/* on a phone: Edit, and the rest in ⋯ (44px each) */}
                                                    <div className="sm:hidden flex items-center gap-1 shrink-0">
                                                        <button onClick={() => startEdit(ev)} disabled={busy} aria-label={`Edit ${ev.title}`}
                                                            className="grid place-items-center w-[44px] h-[44px] rounded-[10px] text-text-subtle disabled:opacity-40"><Pencil size={18} /></button>
                                                        <RowMenu label={`More for ${ev.title}`} phoneBare items={[
                                                            ...(g.items.length > 1 ? [
                                                                { label: 'Move up', icon: <ChevronUp size={14} />, onSelect: () => move(ev, 'up'), disabled: busy || idx === 0 },
                                                                { label: 'Move down', icon: <ChevronDown size={14} />, onSelect: () => move(ev, 'down'), disabled: busy || idx === g.items.length - 1 },
                                                            ] : []),
                                                            { label: 'Delete', icon: <Trash2 size={14} />, onSelect: () => remove(ev), disabled: busy },
                                                        ]} />
                                                    </div>
                                                    <div className="max-sm:hidden flex items-center justify-end gap-1 shrink-0">
                                                        {g.items.length > 1 && (
                                                            <div className="flex items-center mr-1 pr-1 border-r border-adm-line">
                                                                <button onClick={() => move(ev, 'up')} disabled={busy || idx === 0} title="Move up" aria-label={`Move ${ev.title} up`}
                                                                    className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors disabled:opacity-25 disabled:hover:bg-transparent">
                                                                    <ChevronUp size={15} />
                                                                </button>
                                                                <button onClick={() => move(ev, 'down')} disabled={busy || idx === g.items.length - 1} title="Move down" aria-label={`Move ${ev.title} down`}
                                                                    className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors disabled:opacity-25 disabled:hover:bg-transparent">
                                                                    <ChevronDown size={15} />
                                                                </button>
                                                            </div>
                                                        )}
                                                        <button onClick={() => startEdit(ev)} disabled={busy} title="Edit" aria-label={`Edit ${ev.title}`}
                                                            className="p-2 rounded-lg text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors disabled:opacity-40">
                                                            <Pencil size={15} />
                                                        </button>
                                                        <button onClick={() => remove(ev)} disabled={busy} title="Delete" aria-label={`Delete ${ev.title}`}
                                                            className="p-2 rounded-lg text-text-subtle hover:text-coral-deep hover:bg-coral/10 transition-colors disabled:opacity-40">
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                    </>
                )}
            </Card>
        </div>
    );
};

export default EventsView;
