import React, { useEffect, useRef, useState } from 'react';
import { Upload, Check, AlertTriangle, Undo2, FileSpreadsheet } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import { fmtIDR, fmtDate } from './lib/format';
import { colorFor } from './lib/serviceColor';
import { checkTracker, rowList, TrackerError, type TrackerCheck } from './lib/trackerImport';
import { importTrackerRows, listImports, undoImport, backfillMoney, liveToCall, BOOKINGS_CHANGED, type ImportBatch, type MoneyBackfill, type LiveToCall } from '../../services/booking';

// Import tracker: the old Google Sheet tracker brought in once. Three steps, the same as
// the design: choose the file (nothing is sent), check what it holds (read here, in the
// browser), then import. Past orders come in as finished records: no emails, no WhatsApp,
// nothing on Google Calendar. Each import can be taken back out (Undo).

const CHUNK = 500;
const token = () => localStorage.getItem('authToken') || undefined;
const newBatchId = () => `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const H2 = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-text-subtle';

// One-time: older bookings get their price saved as a number too (amount + currency), so
// reports stop reading it from text. Check first (only counts); Fill in appears only when
// every price could be read. It adds those two fields and changes nothing else.
const MoneyFields: React.FC = () => {
    const [r, setR] = useState<MoneyBackfill | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const run = async (dryRun: boolean) => {
        setBusy(true); setErr('');
        try { setR(await backfillMoney(dryRun, token())); } catch { setErr('Could not run it. Try again.'); }
        setBusy(false);
    };
    const n = (x: number) => x.toLocaleString('en-US');
    return (
        <section className="rounded-2xl bg-surface-1 p-4 sm:p-6">
            <h2 className={H2}>Prices as numbers (once)</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-text-subtle">Older bookings keep their price as text. This saves it as a number too, so the reports read it directly. It only adds the number; nothing else changes.</p>
            {r && (
                <div className="mt-3 text-[14px] leading-relaxed text-text-light" aria-live="polite">
                    {r.dryRun ? (
                        <p>{n(r.total)} bookings: {n(r.alreadyHad)} done already, <b>{n(r.wouldFill)}</b> to fill in{r.noPrice ? `, ${n(r.noPrice)} with no price saved (left as they are)` : ''}{r.unparseable.length ? `, ${n(r.unparseable.length)} whose price can't be read` : ''}.</p>
                    ) : <p className="text-sage font-semibold">Done: {n(r.filled)} bookings filled in.</p>}
                    {r.unparseable.length > 0 && (
                        <ul className="mt-2 text-[12.5px] text-text-subtle">
                            {r.unparseable.slice(0, 20).map((u) => <li key={u.id}>{u.ref || u.id}: “{String(u.price ?? u.amountDue)}”</li>)}
                        </ul>
                    )}
                </div>
            )}
            {err && <p className="mt-2 text-[13px] due-late-text">{err}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(true)}>{busy ? 'Checking…' : 'Check'}</Button>
                {r?.dryRun && r.wouldFill > 0 && r.unparseable.length === 0 && (
                    <Button size="sm" disabled={busy} onClick={() => run(false)}>Fill in {n(r.wouldFill)}</Button>
                )}
            </div>
        </section>
    );
};

// One-time: the Live Session is the global call. Older bookings still saved as a Live
// Session become a Call (Global), keeping their number (L-…) and the name the customer
// booked under. Check first (only counts), then Change.
const LiveAsCall: React.FC = () => {
    const [r, setR] = useState<LiveToCall | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const run = async (dryRun: boolean) => {
        setBusy(true); setErr('');
        try {
            setR(await liveToCall(dryRun, token()));
            if (!dryRun) window.dispatchEvent(new Event(BOOKINGS_CHANGED));
        } catch { setErr('Could not run it. Try again.'); }
        setBusy(false);
    };
    return (
        <section className="rounded-2xl bg-surface-1 p-4 sm:p-6">
            <h2 className={H2}>Live Session → Call (once)</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-text-subtle">A Live Session is a Call for a Global customer. Older ones are still saved as a Live Session; this makes them Calls like the rest. Their numbers stay, and the website still says Live Session.</p>
            {r && (
                <div className="mt-3 text-[14px] leading-relaxed text-text-light" aria-live="polite">
                    {r.dryRun
                        ? (r.found ? <p><b>{r.found}</b> {r.found === 1 ? 'booking is' : 'bookings are'} still saved as a Live Session.</p> : <p className="text-sage font-semibold">Nothing to change: every one is a Call already.</p>)
                        : <p className="text-sage font-semibold">Done: {r.changed} {r.changed === 1 ? 'booking is' : 'bookings are'} now a Call.</p>}
                    {r.dryRun && r.sample.length > 0 && (
                        <ul className="mt-2 text-[12.5px] text-text-subtle">
                            {r.sample.map((b) => <li key={b.id}>{[b.ref || b.id, b.name, b.date].filter(Boolean).join(' · ')}</li>)}
                            {r.found > r.sample.length && <li>and {r.found - r.sample.length} more</li>}
                        </ul>
                    )}
                </div>
            )}
            {err && <p className="mt-2 text-[13px] due-late-text">{err}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(true)}>{busy ? 'Checking…' : 'Check'}</Button>
                {r?.dryRun && r.found > 0 && <Button size="sm" disabled={busy} onClick={() => run(false)}>Change {r.found} to Call</Button>}
            </div>
        </section>
    );
};

const ImportView: React.FC<{ onCustomers?: () => void }> = ({ onCustomers }) => {
    const [past, setPast] = useState<ImportBatch[] | null>(null);
    const [drag, setDrag] = useState(false);
    const [err, setErr] = useState('');
    const [file, setFile] = useState<{ name: string; check: TrackerCheck } | null>(null);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [result, setResult] = useState<{ batchId: string; added: number; skipped: number } | null>(null);
    const [undoing, setUndoing] = useState<string | null>(null);
    const [note, setNote] = useState('');
    const input = useRef<HTMLInputElement>(null);

    const loadPast = () => listImports(token()).then(setPast).catch(() => setPast([]));
    useEffect(() => { loadPast(); }, []);

    const read = async (f?: File | null) => {
        setErr(''); setNote('');
        if (!f) return;
        if (!/\.csv$/i.test(f.name) && f.type !== 'text/csv') { setErr('That isn’t a .csv file. In the sheet: File › Download › Comma-separated values (.csv).'); return; }
        const res = checkTracker(await f.text());
        if (res instanceof TrackerError) { setErr(res.message); return; }
        if (!res.rows.length) { setErr('No orders found in that file.'); return; }
        setFile({ name: f.name, check: res });
    };

    const close = () => { if (progress) return; setFile(null); setResult(null); if (input.current) input.current.value = ''; };

    const run = async () => {
        if (!file) return;
        const rows = file.check.rows.map(({ sheetService: _s, ...r }) => r);
        const batchId = newBatchId();
        setErr('');
        setProgress({ done: 0, total: rows.length });
        let added = 0, skipped = 0;
        try {
            for (let i = 0; i < rows.length; i += CHUNK) {
                const r = await importTrackerRows(batchId, rows.slice(i, i + CHUNK), file.name, token());
                added += r.added; skipped += r.skipped;
                setProgress({ done: Math.min(rows.length, i + CHUNK), total: rows.length });
            }
            setResult({ batchId, added, skipped });
        } catch (e) {
            // what got in stays in (as part of this import, so Undo takes it out); trying again skips it
            setErr(`The import stopped part way (${added} saved): ${e instanceof Error ? e.message : 'error'}. Press Import again to bring in the rest; nothing is added twice.`);
        }
        setProgress(null);
        window.dispatchEvent(new Event(BOOKINGS_CHANGED));
        loadPast();
    };

    const undo = async (id: string) => {
        if (!window.confirm('Take this import back out? Every order it brought in is removed from Orders, Customers, Sales and the Money report.')) return;
        setUndoing(id);
        try {
            const n = await undoImport(id, token());
            setNote(`${n.toLocaleString('en-US')} imported orders removed.`);
            if (result?.batchId === id) { setResult(null); setFile(null); }
            window.dispatchEvent(new Event(BOOKINGS_CHANGED));
        } catch { setNote('Undo failed. Try again.'); }
        setUndoing(null);
        loadPast();
    };

    const c = file?.check;
    // a month matches when what comes in plus what's on hold is the sheet's total
    const issues = c ? c.months.filter((m) => m.sheet !== m.imported + m.held || m.rows.length) : [];

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
            <PageHeader title="Import tracker" tone="admin"
                note="Bring in your old Google Sheet tracker, once. Its orders join the ones made on the site: in Orders (as done), Customers, Sales and the Money report." />

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-start">
                <section className="rounded-2xl bg-surface-1 p-4 sm:p-6">
                    <h2 className={H2}>Bring in your old tracker</h2>
                    <ol className="mt-3 space-y-2.5">
                        {[
                            <>Open the tracker in Google Sheets and go to the <b className="text-text-light">Master</b> tab.</>,
                            <><b className="text-text-light">File › Download › Comma-separated values (.csv)</b>. It downloads just that tab.</>,
                            <>Drop the file here, or choose it. You’ll see what’s in it before anything is saved.</>,
                        ].map((t, i) => (
                            <li key={i} className="flex gap-3 text-[14px] leading-relaxed text-text-subtle">
                                <span className="shrink-0 w-6 h-6 rounded-full bg-lilac/10 text-lilac text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
                                <span>{t}</span>
                            </li>
                        ))}
                    </ol>
                    <label
                        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                        onDragLeave={() => setDrag(false)}
                        onDrop={(e) => { e.preventDefault(); setDrag(false); read(e.dataTransfer.files?.[0]); }}
                        className={`mt-5 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-10 cursor-pointer transition-colors ${drag ? 'border-lilac bg-lilac/10' : 'border-adm-line-2 hover:border-adm-line-3 bg-adm-hover'}`}>
                        <Upload size={22} className="text-lilac" />
                        <span className="text-[15px] font-semibold text-text-light">Drop the .csv here</span>
                        <span className="text-[13px] text-text-subtle">or <span className="text-lilac font-semibold underline underline-offset-2">choose the file</span></span>
                        <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
                    </label>
                    {err && !file && <p role="alert" className="mt-3 flex gap-2 text-[13.5px] text-coral-deep"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{err}</p>}
                    <p className="mt-4 text-[13px] leading-relaxed text-text-subtle">
                        <b className="text-text-light">Nothing is saved until you press Import.</b> Past orders come in as finished records: no emails, no WhatsApp, nothing added to Google Calendar.
                    </p>
                </section>

                <section className="rounded-2xl bg-surface-1 p-4 sm:p-6">
                    <h2 className={H2}>Past imports</h2>
                    {note && <p className="mt-2 text-[13px] text-text-subtle" aria-live="polite">{note}</p>}
                    {past === null ? <p className="mt-3 text-[14px] text-text-subtle">Loading…</p>
                        : !past.length ? <p className="mt-3 text-[14px] text-text-subtle">None yet.</p>
                            : (
                                <ul className="mt-2 divide-y divide-adm-line">
                                    {past.map((p) => (
                                        <li key={p.id} className="py-3 flex items-center gap-3">
                                            <FileSpreadsheet size={18} className="shrink-0 text-text-subtle" />
                                            <div className="min-w-0 flex-1">
                                                <p className="text-[14px] font-semibold text-text-light truncate">{p.count.toLocaleString('en-US')} orders</p>
                                                <p className="text-[12.5px] text-text-subtle truncate">{[fmtDate(p.createdAt), p.fileName].filter(Boolean).join(' · ')}</p>
                                            </div>
                                            <Button variant="secondary" size="sm" disabled={undoing === p.id} onClick={() => undo(p.id)}>
                                                <Undo2 size={14} />{undoing === p.id ? 'Removing…' : 'Undo'}
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                </section>

                <MoneyFields />
                <LiveAsCall />
            </div>

            {file && c && (
                <Dialog size={result ? "lg" : "xl"} onClose={close} eyebrow={result ? 'Done' : 'Check before importing'}
                    title={result ? (result.added ? `${result.added.toLocaleString('en-US')} orders imported` : 'Nothing new to import') : file.name}
                    subtitle={result
                        ? result.added ? <>They’re in Orders, Customers, Sales and the Money report.{result.skipped ? ` ${result.skipped.toLocaleString('en-US')} were already here, so they were left as they were.` : ''}</>
                            : <>All {result.skipped.toLocaleString('en-US')} orders in this file are already here, so nothing was added.</>
                        : <>{c.rows.length.toLocaleString('en-US')} orders · about {c.customers.toLocaleString('en-US')} customers · {fmtIDR(c.total)}</>}
                    footer={result ? <>
                        {result.added > 0 && <Button variant="ghost" disabled={undoing === result.batchId} onClick={() => undo(result.batchId)}><Undo2 size={15} />Undo this import</Button>}
                        <span className="flex-1" />
                        <Button variant="secondary" onClick={close}>Close</Button>
                        {onCustomers && <Button onClick={() => { close(); onCustomers(); }}>See customers</Button>}
                    </> : <>
                        <span className="flex-1 min-w-[10rem] text-[12.5px] text-text-subtle">No emails, no calendar</span>
                        <Button variant="secondary" disabled={!!progress} onClick={close}>Back</Button>
                        <Button disabled={!!progress} onClick={run}>
                            {progress ? `Importing ${progress.done.toLocaleString('en-US')} of ${progress.total.toLocaleString('en-US')}…` : `Import ${c.rows.length.toLocaleString('en-US')} orders`}
                        </Button>
                    </>}>
                    {err && <p role="alert" className="px-5 sm:px-6 py-3 flex gap-2 text-[13.5px] text-coral-deep"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{err}</p>}
                    {!result && (
                        <div className="px-5 sm:px-6 py-5 grid gap-8 md:grid-cols-2">
                            <div className="space-y-8">
                                <section>
                                    <h3 className={H2}>How they come in</h3>
                                    <ul className="mt-2 divide-y divide-adm-line">
                                        {c.byService.map((s) => (
                                            <li key={s.id} className="py-2 flex items-center gap-3 text-[14px]">
                                                <span aria-hidden className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: colorFor(s.id) }} />
                                                <span className="flex-1 text-text-light">{s.label}</span>
                                                <span className="tabular-nums text-text-subtle">{s.count.toLocaleString('en-US')}</span>
                                                <span className="w-32 text-right tabular-nums text-text-light">{fmtIDR(s.amount)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                                <section>
                                    <h3 className={H2}>Worth knowing</h3>
                                    <ul className="mt-2 space-y-2 text-[13.5px] leading-relaxed text-text-subtle">
                                        {c.noName.length > 0 && <li><b className="text-text-light">{c.noName.length} with no name</b> come in as “No name” (rows {rowList(c.noName)}).</li>}
                                        {c.notPaid.length > 0 && <li><b className="text-text-light">{c.notPaid.length} still not paid</b> {c.notPaid.length === 1 ? 'stays' : 'stay'} marked not paid in Sales (rows {rowList(c.notPaid)}). They won’t show in your to do list.</li>}
                                        {c.bundleZero > 0 && <li><b className="text-text-light">{c.bundleZero} bundle calls at Rp 0</b>: the bundle was paid when it was bought, so each call used from it counts as Rp 0.</li>}
                                        {c.emptyPrice.length > 0 && <li><b className="text-text-light">{c.emptyPrice.length} with no price</b> come in at Rp 0 (rows {rowList(c.emptyPrice)}).</li>}
                                        {c.unknown.map((u) => <li key={u.name}><b className="text-text-light">“{u.name}”</b> isn’t a service the admin knows, so its {u.rows.length} order{u.rows.length === 1 ? '' : 's'} come{u.rows.length === 1 ? 's' : ''} in as Other (rows {rowList(u.rows)}).</li>)}
                                        {c.skipped.length > 0 && <li className="text-coral-deep"><b>{c.skipped.length} row{c.skipped.length === 1 ? '' : 's'} left out</b>: {c.skipped.slice(0, 6).map((s) => `row ${s.sheetRow}, ${s.why}`).join('; ')}{c.skipped.length > 6 ? `; and ${c.skipped.length - 6} more` : ''}. Fix {c.skipped.length === 1 ? 'it' : 'them'} in the sheet and download it again to bring them in.</li>}
                                        {c.tips.some((t) => t.into) && <li><b className="text-text-light">{c.tips.filter((t) => t.into).length} tip{c.tips.filter((t) => t.into).length === 1 ? '' : 's'}</b> added to that customer’s order the same day (rows {rowList(c.tips.filter((t) => t.into).map((t) => t.sheetRow))}).{c.tips.some((t) => !t.into) && ` ${c.tips.filter((t) => !t.into).length} with no order that day come in as a Tip.`}</li>}
                                        {c.deposits.length > 0 && <li><b className="text-text-light">{c.deposits.length} event{c.deposits.length === 1 ? '' : 's'} paid in two</b> (DP, then pelunasan) come{c.deposits.length === 1 ? 's in as one' : ' in as one each'} (rows {c.deposits.map((d) => d.rows.join(' + ')).join(', ')}).</li>}
                                        <li>{c.emptyRows.toLocaleString('en-US')} empty rows skipped.</li>
                                    </ul>
                                </section>
                                {c.held.length > 0 && (
                                    <section>
                                        <h3 className={H2}>On hold, not imported</h3>
                                        <p className="mt-1 text-[12.5px] text-text-subtle">Left out until you decide what they are. They stay in the sheet; nothing is lost.</p>
                                        <ul className="mt-2 divide-y divide-adm-line">
                                            {c.held.map((h) => (
                                                <li key={h.label} className="py-2 text-[14px]">
                                                    <div className="flex items-center gap-3">
                                                        <span className="flex-1 text-text-light">{h.label}</span>
                                                        <span className="tabular-nums text-text-subtle">{h.rows.length.toLocaleString('en-US')}</span>
                                                        <span className="w-32 text-right tabular-nums text-text-light">{fmtIDR(h.amount)}</span>
                                                    </div>
                                                    <div className="text-[12px] text-text-subtle">rows {rowList(h.rows, 6)}</div>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                )}
                            </div>
                            <section>
                                <h3 className={H2}>Month by month</h3>
                                <p className="mt-1 text-[12.5px] text-text-subtle">{issues.length ? `${issues.length} month${issues.length === 1 ? '' : 's'} to look at` : 'Every month matches the sheet'}</p>
                                <div className="mt-2 grid grid-cols-[1fr_auto_auto_1.25rem] gap-x-4 text-[13px]">
                                    <span className="py-1.5 text-text-subtle">Month</span>
                                    <span className="py-1.5 text-right text-text-subtle">In the sheet</span>
                                    <span className="py-1.5 text-right text-text-subtle">Imported</span>
                                    <span />
                                    {c.months.map((m) => {
                                        const ok = m.sheet === m.imported + m.held && !m.rows.length;
                                        return (
                                            <React.Fragment key={m.key}>
                                                <span className={`py-1.5 border-t border-adm-line ${ok ? 'text-text-light' : 'text-coral-deep font-semibold'}`}>
                                                    {m.label}
                                                    {!ok && m.rows.length > 0 && <span className="block text-[12px] font-normal">rows {rowList(m.rows, 6)}</span>}
                                                    {m.held > 0 && <span className="block text-[12px] font-normal text-text-subtle">+ {fmtIDR(m.held)} on hold</span>}
                                                </span>
                                                <span className="py-1.5 border-t border-adm-line text-right tabular-nums text-text-subtle">{fmtIDR(m.sheet)}</span>
                                                <span className={`py-1.5 border-t border-adm-line text-right tabular-nums ${ok ? 'text-text-light' : 'text-coral-deep font-semibold'}`}>{fmtIDR(m.imported)}</span>
                                                <span className="py-1.5 border-t border-adm-line flex justify-end">{ok ? <Check size={15} className="text-emerald-600" aria-label="matches" /> : <AlertTriangle size={15} className="text-coral-deep" aria-label="differs" />}</span>
                                            </React.Fragment>
                                        );
                                    })}
                                </div>
                            </section>
                        </div>
                    )}
                    {result && result.added > 0 && (
                        <div className="px-5 sm:px-6 py-6 text-[14px] leading-relaxed text-text-subtle">
                            <p>Nothing was sent to anyone and nothing was added to Google Calendar. Changed your mind? <b className="text-text-light">Undo this import</b> takes out exactly these orders, and nothing else. You can also undo it later from Past imports.</p>
                        </div>
                    )}
                </Dialog>
            )}
        </div>
    );
};

export default ImportView;
