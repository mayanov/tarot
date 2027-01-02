import React, { useEffect, useMemo, useState } from 'react';
import EmptyState from './ui/EmptyState';
import { Plus, Pencil, Trash2, ChevronUp, ChevronDown } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button, { BTN } from './ui/Button';
import Dialog from './ui/Dialog';
import FormRow, { TITLE, PHONE_FOOT } from './ui/FormRow';
import InlineLoader from './ui/InlineLoader';
import RowMenu from './ui/RowMenu';
import { fetchEvents, createEvent, updateEvent, deleteEvent, moveEvent, EventItem } from '../../services/events';

// Admin — manage the "Events & Collaborations" list shown on the public site.
// Adding and editing one (year, event, venue) is a popup, as everywhere in the admin; the
// rest (move it up/down within its year, delete it) is in its row's ⋯.
type Form = { id?: string; year: string; title: string; loc: string };
const thisYear = String(new Date().getFullYear());
// newest year first; within a year, the most recently added first (matches the server)
const sortNewestFirst = (list: EventItem[]) =>
    [...list].sort((a, b) => (+b.year - +a.year) || (((b as any).order ?? 0) - ((a as any).order ?? 0)));

const EventsView: React.FC = () => {
    const [events, setEvents] = useState<EventItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    // the popup: a new event, or one being edited (id)
    const [form, setForm] = useState<Form | null>(null);
    const [formError, setFormError] = useState('');
    const [saving, setSaving] = useState(false);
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

    const openForm = (ev?: EventItem) => { setFormError(''); setForm(ev ? { id: ev.id, year: ev.year, title: ev.title, loc: ev.loc } : { year: thisYear, title: '', loc: '' }); };
    const typed = (k: 'year' | 'title' | 'loc') => (e: React.ChangeEvent<HTMLInputElement>) => {
        const v = k === 'year' ? e.target.value.replace(/\D/g, '') : e.target.value;
        setForm((f) => f && { ...f, [k]: v }); setFormError('');
    };
    const closeForm = () => { if (!saving) setForm(null); };
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form || saving) return;
        const { id, ...fields } = form;
        if (fields.year.length !== 4 || !fields.title.trim()) { setFormError(fields.title.trim() ? 'The year needs four numbers.' : 'Type the event’s name.'); return; }
        setSaving(true); setFormError(''); setError('');
        try {
            const saved = id ? await updateEvent(id, fields) : await createEvent(fields);
            setEvents((list) => sortNewestFirst(id ? list.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...list]));
            setForm(null);
            load();
            flash(id ? 'Event updated.' : 'Event added. It’s live on the site.');
        } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Could not save the event.');
        } finally { setSaving(false); }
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
        <div className="space-y-6 max-sm:space-y-3.5 pt-20 lg:pt-8 max-sm:pt-[44px] p-4 md:px-8 pb-16">
            <PageHeader
                title="Site events"
                tone="admin"
                note="Events and collaborations, as listed on the website. Changes go live right away."
                onRefresh={load}
                refreshing={loading}
            >
                <Button onClick={() => openForm()} aria-label="Add event"><Plus size={16} /><span className="max-sm:hidden">Add event</span></Button>
            </PageHeader>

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
                    <EmptyState art="box" title="No events yet" note="Add the first one with Add event." />
                ) : (
                    <>
                    {/* Event and Venue side by side, a band per year (on a phone the venue sits under the name) */}
                    <div className="hidden sm:grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_120px] gap-x-5 px-5 py-3 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle border-b border-adm-line"><span>Event</span><span>Venue</span></div>
                    {byYear.map((g) => (
                        <div key={g.year} className="border-b border-adm-line last:border-0">
                            <div className="flex items-center h-9 px-5 bg-adm-hover border-b border-adm-line text-[13px] max-sm:text-[12px] font-semibold text-text-light">{g.year}</div>
                            <ul>
                                {g.items.map((ev, idx) => {
                                    const busy = busyId === ev.id;
                                    const more = [
                                        ...(g.items.length > 1 ? [
                                            { label: 'Move up', icon: <ChevronUp size={14} />, onSelect: () => move(ev, 'up'), disabled: busy || idx === 0 },
                                            { label: 'Move down', icon: <ChevronDown size={14} />, onSelect: () => move(ev, 'down'), disabled: busy || idx === g.items.length - 1 },
                                        ] : []),
                                        { label: 'Delete', icon: <Trash2 size={14} />, onSelect: () => remove(ev), disabled: busy },
                                    ];
                                    return (
                                        <li key={ev.id} className="px-5 py-2 max-sm:px-3.5 max-sm:py-2 border-t border-adm-line first:border-t-0">
                                                <div className="flex items-center gap-4 sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_120px] sm:gap-x-5">
                                                    <div className="min-w-0 flex-1 sm:contents">
                                                        <p className="text-[14px] max-sm:text-[14px] max-sm:font-medium text-text-light truncate">{ev.title}</p>
                                                        <p className={`text-[14px] max-sm:text-[13px] text-text-light max-sm:text-text-subtle truncate max-sm:mt-0.5 ${ev.loc ? '' : 'max-sm:hidden'}`}>{ev.loc || <span className="text-text-subtle">—</span>}</p>
                                                    </div>
                                                    {/* on a phone: Edit, and the rest in ⋯ (44px each) */}
                                                    <div className="sm:hidden flex items-center gap-1 shrink-0">
                                                        <button onClick={() => openForm(ev)} disabled={busy} aria-label={`Edit ${ev.title}`}
                                                            className="grid place-items-center w-[44px] h-[44px] rounded-[10px] text-text-subtle disabled:opacity-40"><Pencil size={18} /></button>
                                                        <RowMenu label={`More for ${ev.title}`} phoneBare items={more} />
                                                    </div>
                                                    <div className="max-sm:hidden flex items-center justify-end gap-1.5">
                                                        <button type="button" onClick={() => openForm(ev)} disabled={busy} aria-label={`Edit ${ev.title}`} className={BTN}>Edit</button>
                                                        <RowMenu label={`More for ${ev.title}`} items={more} />
                                                    </div>
                                                </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                    </>
                )}
            </Card>

            {form && (() => {
                const word = form.id ? 'Edit event' : 'Add event';
                const main = (cls = '') => <Button type="submit" form="event-form" size="sm" className={cls} disabled={saving}>{saving ? 'Saving…' : form.id ? 'Save' : 'Add event'}</Button>;
                const cancel = (cls = '') => <Button type="button" variant="secondary" size="sm" className={cls} onClick={closeForm}>Cancel</Button>;
                return (
                    <Dialog size="person" phoneFit onClose={closeForm} label={word} title={<span className={TITLE}>{word}</span>}
                        phoneFooter={<>{cancel(PHONE_FOOT)}{main(PHONE_FOOT)}</>} footer={<>{cancel()}{main()}</>}>
                        <form id="event-form" noValidate onSubmit={save} className="px-5 sm:px-6 pt-3.5 pb-4 max-sm:px-4 max-sm:pt-0 max-sm:pb-2.5">
                            <FormRow id="ev-year" label="Year" inputMode="numeric" maxLength={4} value={form.year} onChange={typed('year')} />
                            <FormRow id="ev-title" label="Event" autoFocus maxLength={140} placeholder="Halloween Night at…" value={form.title} onChange={typed('title')} />
                            <FormRow id="ev-loc" label="Venue" maxLength={140} placeholder="Hotel Ciputra Jakarta" value={form.loc} onChange={typed('loc')} />
                            {formError && <p role="alert" className="pt-1.5 text-[13px] max-sm:text-[12px] due-late-text">{formError}</p>}
                        </form>
                    </Dialog>
                );
            })()}
        </div>
    );
};

export default EventsView;
