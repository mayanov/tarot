import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Plus, Trash2 } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Button, { IconButton, SOFT_BTN, PHONE_BTN } from './ui/Button';
import { PHONE_ROW } from './ui/PhoneBar';
import EmptyState from './ui/EmptyState';
import InlineLoader from './ui/InlineLoader';
import { SearchInput } from './ui/Field';
import { FilterBar, ViewTabs, PhoneTabs, PhoneToolbar } from './ui/Filters';
import { SortHead, useSort, compare } from './ui/SortHead';
import { PayBadge } from './lib/status';
import { takePendingPaper } from './lib/nav';
import PaperPopup from './PaperPopup';
import { matchesSearch, fmtShort, sayDate, fmtDate } from './lib/format';
import {
    type Paper, type Bank, type PaperType, TYPE_WORD, TYPE_COLOR, blankPaper, owedOf,
    receiptsOf, leftOf, amountOf, money, loadPapersShared, nextFrom, paperState, removePaper, paperPdf, fileName,
} from './lib/papers';

// Quotes & invoices (Money): the page opens on the list of papers made (quotations, invoices,
// receipts). New ▾ opens the one popup (PaperPopup), where the booking is the first field; a row
// opens that one again. Download PDF saves it (it gets its number then) and makes the file here
// in the browser. From a quotation, Make invoice; from an invoice, Make receipt (bukti bayar).
// A new one being typed stays in this browser until it's saved.

const KEEP = 'mt:paper-draft:v1';
const shortDay = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? sayDate(new Date(`${iso}T00:00:00`), { day: 'numeric', month: 'short', year: '2-digit' }) : '');

const kept = (): Paper => {
    try { const p = JSON.parse(localStorage.getItem(KEEP) || 'null'); if (p?.items) return { ...blankPaper(), ...p }; } catch { /* none */ }
    return blankPaper();
};

type Filter = 'all' | PaperType;
const hasContent = (p: Paper) => !!(p.client.name.trim() || p.items.some((it) => it.service.trim() || it.price));

const PapersView: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [popup, setPopup] = useState<{ start: Paper | null; type: PaperType; resumed?: boolean } | null>(null);
    const [papers, setPapers] = useState<Paper[]>([]);
    const [bank, setBank] = useState<Bank | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    const [q, setQ] = useState('');
    const [newOpen, setNewOpen] = useState(false);

    useEffect(() => {
        // a paper asked for from a booking's details opens straight away
        const asked = takePendingPaper();
        if (asked) setPopup({ start: asked, type: asked.type });
        loadPapersShared().then((r) => { setPapers(r.papers); setBank(r.bank); })
            .catch((e) => showToast(e.message, 'error'))
            .finally(() => setLoaded(true));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // a new one being typed is kept in this browser until it's saved
    const keepDraft = (p: Paper) => { if (hasContent(p)) localStorage.setItem(KEEP, JSON.stringify(p)); };
    const saved = (x: Paper) => {
        setPapers((all) => [x, ...all.filter((y) => y.id !== x.id)]);
        localStorage.removeItem(KEEP);
        setPopup(null);
        showToast(`${TYPE_WORD[x.type]} ${x.no} saved and downloaded.`, 'success');
    };

    const saveFile = async (x: Paper) => {
        const url = URL.createObjectURL(await paperPdf(x, x.no!, bank, papers));
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName(x, x.no!) });
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    const downloadOnly = async (x: Paper) => {
        try { await saveFile(x); } catch (e) { showToast(e instanceof Error ? e.message : 'The PDF couldn’t be made. Try again.', 'error'); }
    };

    // each opens the one popup (the board 'Quotes, invoices and receipts, cleaner'), the booking is chosen in it
    const startNew = (type: PaperType) => { setNewOpen(false); setPopup({ start: null, type }); };
    const resume = () => { const d = kept(); setPopup({ start: d, type: d.type, resumed: true }); };
    const open = (x: Paper) => setPopup({ start: x, type: x.type });
    /** a quotation's invoice, or an invoice's receipt: the same client, session and services */
    const makeFrom = (x: Paper) => { const n = nextFrom(x, papers); setPopup({ start: n, type: n.type }); };
    const remove = async (x: Paper) => {
        if (!window.confirm(`Remove ${TYPE_WORD[x.type].toLowerCase()} ${x.no} for ${x.client.name || 'no name'} from the list? Its number won’t be given out again unless it’s the last one.`)) return;
        try {
            await removePaper(x.id!);
            setPapers((all) => all.filter((y) => y.id !== x.id));
        } catch (e) { showToast(e instanceof Error ? e.message : 'Couldn’t remove it.', 'error'); }
    };

    const draft = useMemo(() => { const d = kept(); return !d.id && hasContent(d) ? d : null; }, [popup]); // eslint-disable-line react-hooks/exhaustive-deps
    // sorted by a column heading (newest first to begin with)
    const [sort, onSort] = useSort<'date' | 'customer' | 'event' | 'paper' | 'amount' | 'status'>({ key: 'date', dir: 'desc' });
    const STATE_ORDER: Record<string, number> = { none: 0, unpaid: 1, dp: 2, paid: 3 };
    const sortVal = (x: Paper): string | number => sort.key === 'date' ? x.issued : sort.key === 'customer' ? x.client.name
        : sort.key === 'event' ? x.client.event
        : sort.key === 'paper' ? `${x.type} ${x.no || ''}` : sort.key === 'amount' ? amountOf(x) * (x.currency === 'USD' ? 16000 : 1)
        : STATE_ORDER[paperState(x, papers)] ?? 9;
    const shown = papers.filter((x) => (filter === 'all' || x.type === filter) && matchesSearch(q, x.client.name, x.client.event, x.client.contact, x.no))
        .sort((a, b) => compare(sortVal(a), sortVal(b), sort.dir));
    const count = (t: PaperType) => papers.filter((x) => x.type === t).length;

    // ---- the list ----------------------------------------------------------------------
    // one fact per column: Date · Paper (its number) · Customer · Event (the widest: names can be long; from lg) · Amount · Status · Action
    const COLS = 'sm:grid-cols-[6.4rem_12rem_minmax(0,1fr)_7.2rem_5rem_7.2rem_10.4rem] min-[1360px]:grid-cols-[6.4rem_12.6rem_minmax(0,1fr)_minmax(0,1.3fr)_7.2rem_5rem_7.2rem_10.4rem]';
    /** where a paper stands: a quotation nothing; an invoice paid, DP paid or not paid; a receipt paid or DP */
    const statusOf = (x: Paper) => {
        const st = paperState(x, papers);
        if (st === 'none') return <span className="text-[14px] max-sm:text-[13px] text-text-subtle">—</span>;
        return <PayBadge paid={st === 'paid'} dp={st === 'dp'} />;
    };
    return (
        <div className="space-y-6 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[44px] max-sm:px-0 max-sm:space-y-0">
            <PageHeader title="Quotes & invoices" note="Every quotation, invoice and receipt (bukti bayar) made here. Add document makes one; click a row to open it again. From a quotation, Make invoice; from an invoice, Make receipt, once for each payment.">
                <div className="relative">
                    <Button onClick={() => setNewOpen((o) => !o)} aria-expanded={newOpen} aria-label="Add document"><Plus size={16} /><span className="max-sm:hidden inline-flex items-center gap-1.5">Add document<ChevronDown size={15} /></span></Button>
                    {newOpen && (
                        <>
                            <button type="button" aria-label="Close" className="fixed inset-0 z-20 cursor-default" onClick={() => setNewOpen(false)} />
                            <div role="menu" className="absolute right-0 z-30 top-full mt-1 w-52 rounded-xl border border-adm-line-2 bg-surface-1 shadow-lg p-1.5">
                                {(['quotation', 'invoice', 'receipt'] as PaperType[]).map((t) => (
                                    <button key={t} type="button" role="menuitem" onClick={() => startNew(t)} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[14px] max-sm:text-[13px] text-text-light hover:bg-adm-hover-2">
                                        <span aria-hidden className="w-2.5 h-2.5 rounded-full" style={{ background: TYPE_COLOR[t] }} />{TYPE_WORD[t]}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </PageHeader>

            {draft && (
                <button type="button" onClick={resume} className={`${SOFT_BTN} max-sm:mx-4 max-sm:my-2.5`}>
                    Continue the {TYPE_WORD[draft.type].toLowerCase()} you were typing{draft.client.name ? ` for ${draft.client.name}` : ''}
                </button>
            )}

            {/* on a phone: tabs that fit (no counts) with Search as an icon (the board 'Admin on mobile', compact) */}
            <PhoneToolbar search={{ value: q, onChange: setQ, placeholder: 'Search name' }}>
                <PhoneTabs bare label="Which papers" value={filter} onChange={setFilter} options={[
                    { id: 'all', label: 'All' }, { id: 'quotation', label: 'Quotations' }, { id: 'invoice', label: 'Invoices' }, { id: 'receipt', label: 'Receipts' },
                ]} />
            </PhoneToolbar>
            <FilterBar className="max-sm:hidden" tabs={<ViewTabs label="Which papers" value={filter} onChange={setFilter} options={[
                { id: 'all', label: 'All', count: papers.length },
                { id: 'quotation', label: 'Quotations', count: count('quotation') },
                { id: 'invoice', label: 'Invoices', count: count('invoice') },
                { id: 'receipt', label: 'Receipts', count: count('receipt') },
            ]} />}>
                <div className="w-[calc(100vw-2rem)] sm:w-64"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, event or number" /></div>
            </FilterBar>

            <div className="rounded-2xl bg-surface-1 overflow-hidden lg:flex-1 lg:flex lg:flex-col max-sm:rounded-none">
                <div className={`hidden sm:grid ${COLS} gap-x-4 px-5 py-3 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle border-b border-adm-line`}>
                    <SortHead label="Date" k="date" sort={sort} onSort={onSort} first="desc" /><SortHead label="Paper" k="paper" sort={sort} onSort={onSort} /><SortHead label="Customer" k="customer" sort={sort} onSort={onSort} /><SortHead label="Event" k="event" sort={sort} onSort={onSort} className="max-[1359px]:hidden" /><SortHead label="Amount" k="amount" sort={sort} onSort={onSort} first="desc" align="right" /><SortHead label="Payment" k="status" sort={sort} onSort={onSort} /><span className="text-right font-semibold">Left to pay</span><span className="text-right font-semibold">Next</span>
                </div>
                {!loaded && <InlineLoader />}
                {loaded && shown.length === 0 && (
                    <div className="lg:flex-1 lg:grid lg:place-items-center">
                        {papers.length === 0
                            ? <EmptyState art="box" title="No papers yet" note="Use Add document to make the first quotation, invoice or receipt." />
                            : <EmptyState art="search" title={q.trim() ? `Nothing matches “${q.trim()}”` : `No ${TYPE_WORD[filter as PaperType]?.toLowerCase() ?? 'paper'}s yet`} note="Try All, or another search." />}
                    </div>
                )}
                {shown.map((x) => {
                    const owed = x.type === 'invoice' ? leftOf(x, papers) : x.type === 'receipt' ? owedOf(x) : 0;
                    const settled = x.type === 'invoice' && owed === 0 && receiptsOf(x, papers).length > 0;
                    const amount = money(amountOf(x), x.currency);
                    const paper = `${TYPE_WORD[x.type]} ${x.no}`;
                    return (
                        <React.Fragment key={x.id}>
                        {/* on a phone: the name, what it is over its date, the amount and a download icon */}
                        <div onClick={() => open(x)} className={`sm:hidden ${PHONE_ROW} border-b border-adm-line last:border-0 cursor-pointer text-[15.5px] max-sm:text-[14px] tabular-nums`}>
                            <div className="flex-1 min-w-0">
                                <div className="flex justify-between gap-3 font-semibold text-text-light"><span className="truncate">{x.client.name || 'No name'}</span><span className="shrink-0">{fmtShort(amountOf(x), x.currency)}</span></div>
                                <div className="mt-[2px] truncate text-[14px] max-sm:text-[13px] text-text-subtle">{TYPE_WORD[x.type]} · {fmtDate(x.issued)}</div>
                            </div>
                            <button type="button" aria-label={`Download ${paper}`} onClick={(e) => { e.stopPropagation(); downloadOnly(x); }}
                                className={`${PHONE_BTN} !min-w-0 w-[40px] !px-0`}><Download size={17} /></button>
                        </div>
                        <div onClick={() => open(x)}
                            className={`max-sm:hidden grid grid-cols-[minmax(0,1fr)_auto] ${COLS} gap-x-4 gap-y-1 items-center px-4 sm:px-5 py-3.5 border-b border-adm-line last:border-0 cursor-pointer transition-colors hover:bg-adm-hover`}>
                            <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-text-light tabular-nums whitespace-nowrap">{shortDay(x.issued)}</span>
                            <span className="hidden sm:flex min-w-0 items-center gap-2 text-[14px] max-sm:text-[13px] text-text-light">
                                <span aria-hidden className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: TYPE_COLOR[x.type] }} />
                                <span className="truncate tabular-nums">{paper}</span>
                            </span>
                            <span className="min-w-0 truncate text-[14px] max-sm:text-[13px] text-text-light">{x.client.name || 'No name'}</span>
                            {/* (on a phone the amount sits beside the name) */}
                            <span className="sm:hidden text-[14px] max-sm:text-[13px] text-right tabular-nums text-text-light whitespace-nowrap">{amount}</span>
                            <span className="hidden min-[1360px]:block min-w-0 truncate text-[14px] max-sm:text-[13px] text-text-light">{x.client.event || <span className="text-text-subtle">—</span>}</span>
                            <span className="sm:hidden col-span-2 flex items-center gap-2 text-[12.5px] max-sm:text-[12px] text-text-subtle min-w-0">
                                <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: TYPE_COLOR[x.type] }} />
                                <span className="truncate">{[paper, shortDay(x.issued), owed > 0 ? `${money(owed, x.currency)} to pay` : ''].filter(Boolean).join(' · ')}</span>
                            </span>
                            <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-right tabular-nums text-text-light whitespace-nowrap">{amount}</span>
                            <span className="hidden sm:block">{statusOf(x)}</span>
                            {/* (empty when there's nothing left) */}
                            <span className="hidden sm:block text-[14px] max-sm:text-[13px] text-right tabular-nums text-text-light whitespace-nowrap">{owed > 0 && paperState(x, papers) !== 'none' && paperState(x, papers) !== 'paid' ? money(owed, x.currency) : ''}</span>
                            <span className="col-span-2 sm:col-span-1 mt-1.5 sm:mt-0 flex items-center sm:justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                {x.type === 'quotation' && <button type="button" className={SOFT_BTN} onClick={() => makeFrom(x)}>Make invoice</button>}
                                {x.type === 'invoice' && !settled && <button type="button" className={SOFT_BTN} onClick={() => makeFrom(x)}>Make receipt</button>}
                                {(x.type === 'receipt' || settled) && <button type="button" className={SOFT_BTN} onClick={() => downloadOnly(x)}><Download size={14} />Download</button>}
                                <IconButton onClick={() => remove(x)} aria-label={`Remove ${x.no}`} title="Remove"><Trash2 size={15} /></IconButton>
                            </span>
                        </div>
                        </React.Fragment>
                    );
                })}
            </div>
            {popup && <PaperPopup key={popup.start?.id || popup.type} start={popup.start} resumed={popup.resumed} type={popup.type} papers={papers} bank={bank}
                onClose={() => setPopup(null)} onSaved={saved} onDraft={keepDraft} />}
        </div>
    );
};

export default PapersView;
