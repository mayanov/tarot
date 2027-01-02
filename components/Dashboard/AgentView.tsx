import React, { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Button, { BTN, PHONE_BTN } from './ui/Button';
import Card from './ui/Card';
import EmptyState from './ui/EmptyState';
import InlineLoader from './ui/InlineLoader';
import { PHONE_BAND, PHONE_ROW } from './ui/PhoneBar';
import { AgentItem, AgentList, loadAgent, runAgent } from '../../services/agent';
import { KIND_COLOR, dayLabel, isLate, kindOf } from './lib/agent';
import { AgentAskPopup, AgentReview } from './AgentPopups';

// AI agent (Daily work): one list of what it made, what waits for Sasa first (the board 'AI
// agent, a new menu for Instagram, ads and SEO', step 1: Instagram and SEO). It prepares and
// Sasa decides; nothing is posted or changed from here.

type Filter = 'all' | 'instagram' | 'seo';
const FILTERS: [Filter, string][] = [['all', 'All'], ['instagram', 'Instagram'], ['seo', 'SEO']];
const GROUPS: [AgentItem['status'], string][] = [['waiting', 'Waiting for you'], ['planned', 'Planned'], ['done', 'Done']];
const byDay = (a: AgentItem, b: AgentItem) => (a.day || '9999').localeCompare(b.day || '9999') || (a.time || '').localeCompare(b.time || '');

const AgentView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [data, setData] = useState<AgentList | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false); // drafts being made
    const [filter, setFilter] = useState<Filter>('all');
    const [openId, setOpenId] = useState('');
    const [asking, setAsking] = useState(false);
    const started = useRef(false);

    const load = async () => {
        setError('');
        try {
            const d = await loadAgent();
            setData(d);
            // the week's drafts or the month's SEO check are due: made now, while the list shows
            if (d.due) {
                setBusy(true);
                const r = await runAgent();
                setData(r);
                if (r.partly) setError('Part of it didn’t work this time. It tries again when you open this page.');
            }
        } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load the list.'); }
        setBusy(false);
    };
    useEffect(() => { if (!started.current) { started.current = true; load(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const items = (data?.items || []).filter((x) => filter === 'all' || (filter === 'seo') === (x.kind === 'seo'));
    const groups = GROUPS.map(([status, label]) => {
        const all = items.filter((x) => x.status === status);
        return { status, label, rows: status === 'done' ? all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10) : all.sort(byDay) };
    }).filter((g) => g.rows.length);
    const open = data?.items.find((x) => x.id === openId);

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8 pb-16 max-sm:pt-[44px] max-sm:px-0 max-sm:space-y-0">
            <PageHeader title="AI agent">
                <Button onClick={() => setAsking(true)} aria-label="Ask for something"><Plus size={16} /><span className="max-sm:hidden">Ask for something</span></Button>
            </PageHeader>

            <div role="group" aria-label="Show" className="flex gap-2 max-sm:px-4 max-sm:py-2.5">
                {FILTERS.map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                        className={`h-[30px] px-3 rounded-[8px] border text-[13px] font-semibold whitespace-nowrap transition-colors max-sm:h-[36px] max-sm:px-3.5 max-sm:rounded-[10px] max-sm:text-[14px] ${filter === id ? 'border-lilac/50 bg-lilac/10 text-lilac' : 'border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover'}`}>{label}</button>
                ))}
            </div>

            {busy && <p role="status" className="text-[14px] max-sm:text-[13px] text-text-subtle max-sm:px-4 max-sm:pb-3">Preparing new drafts. This takes up to a minute.</p>}
            {error && <p role="alert" className="text-[14px] max-sm:text-[13px] due-late-text max-sm:px-4 max-sm:pb-3">{error}</p>}
            {data && !data.ready && !error && <p className="text-[14px] max-sm:text-[13px] due-soon-text max-sm:px-4 max-sm:pb-3">The writing needs the free Cloudflare key, the same one as New Year readings. SEO checks work without it.</p>}

            <Card className="overflow-hidden max-sm:rounded-none">
                {!data ? (error ? <EmptyState art="box" title="Nothing to show" note="Refresh the page to try again." /> : <InlineLoader />)
                    : !groups.length ? (busy ? <InlineLoader /> : <EmptyState art="done" title="Nothing here yet" note="New drafts come every Monday. Ask for something any time." />)
                    : groups.map((g) => (
                        <section key={g.status} aria-label={g.label}>
                            <div className={`sm:hidden ${PHONE_BAND}`}>{g.label} <span className="font-medium text-text-subtle">{g.rows.length}</span></div>
                            <div className="max-sm:hidden flex items-center gap-2 h-9 px-5 bg-adm-hover border-b border-adm-line text-[13px] font-semibold text-text-light">{g.label}<span className="font-medium text-text-subtle tabular-nums">{g.rows.length}</span></div>
                            <ul>
                                {g.rows.map((x) => {
                                    const word = x.status === 'waiting' ? 'Review' : 'Open';
                                    const day = x.day ? <span className={`tabular-nums whitespace-nowrap ${isLate(x) ? 'due-late-text font-semibold' : ''}`}>{dayLabel(x.day)}</span> : null;
                                    const go = () => setOpenId(x.id);
                                    return (
                                        <li key={x.id} onClick={go} className={`border-b border-adm-line cursor-pointer hover:bg-adm-hover transition-colors ${PHONE_ROW} sm:gap-4 sm:px-5 sm:py-2.5`}>
                                            <div className="min-w-0 flex-1">
                                                <p className="flex items-center gap-2 text-[14px] max-sm:text-[14px] font-semibold text-text-light"><span aria-hidden className="w-2.5 h-2.5 max-sm:w-[7px] max-sm:h-[7px] shrink-0 rounded-full" style={{ background: KIND_COLOR[x.kind] }} />{kindOf(x)}</p>
                                                <p className="mt-0.5 pl-[18px] text-[14px] max-sm:text-[13px] text-text-light sm:truncate">{x.title}</p>
                                                {day && <p className="sm:hidden mt-0.5 pl-[18px] text-[13px] max-sm:text-[12px] text-text-subtle">{day}</p>}
                                            </div>
                                            {day && <span className="max-sm:hidden text-[14px] text-text-subtle">{day}</span>}
                                            <button type="button" aria-label={`${word} ${x.title}`} onClick={(e) => { e.stopPropagation(); go(); }} className={`max-sm:hidden ${BTN} w-[84px]`}>{word}</button>
                                            <button type="button" aria-label={`${word} ${x.title}`} onClick={(e) => { e.stopPropagation(); go(); }} className={`sm:hidden ${PHONE_BTN}`}>{word}</button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
            </Card>

            {open && <AgentReview key={open.id} item={open} showToast={showToast} onList={setData} onClose={() => setOpenId('')} />}
            {asking && <AgentAskPopup onClose={() => setAsking(false)} onMade={(d) => { setData(d); setFilter('all'); setAsking(false); showToast(`${d.made === 1 ? 'A draft is' : `${d.made} drafts are`} waiting for you.${d.partly ? ' The others didn’t work this time.' : ''}`, 'success'); }} />}
        </div>
    );
};

export default AgentView;
