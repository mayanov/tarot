import React, { useEffect, useMemo, useState } from 'react';
import PageHeader from './ui/PageHeader';
import Card from './ui/Card';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import { TITLE, PHONE_FOOT } from './ui/FormRow';
import InlineLoader from './ui/InlineLoader';
import { colorFor } from './lib/serviceColor';
import { sayDate } from './lib/format';
import { PRICE_ITEMS, cleanPrice } from '../../shared/prices.js';
import { getAdminPrices, saveAdminPrices, type SavedPrices, type PriceChanges, type PriceCurrency } from '../../services/prices';

// Settings › Prices: what every service costs, for a reading in Indonesian (rupiah) and in
// English (dollars). The website, the booking form, PayPal, Add booking and extra time all
// use these. An empty price isn't sold in that language.
const CURS: { cur: PriceCurrency; name: string; sign: string }[] = [
    { cur: 'idr', name: 'In Indonesian', sign: 'Rp' },
    { cur: 'usd', name: 'In English', sign: '$' },
];
const GROUPS = [
    { name: 'On the website', items: PRICE_ITEMS.filter((i) => !i.extra) },
    { name: 'Extra time, only added by you', items: PRICE_ITEMS.filter((i) => i.extra) },
];
const dots = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, '.');
const usdText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const asTyped = (n: number | null, cur: PriceCurrency) => (n === null ? '' : cur === 'idr' ? dots(String(n)) : usdText(n));
const asPrice = (n: number | null, cur: PriceCurrency) => (n === null ? 'Not sold' : cur === 'idr' ? `Rp ${dots(String(n))}` : `$${usdText(n)}`);
/** what's typed in a field, as a number (null: empty; undefined: not a price) */
const numberOf = (t: string, cur: PriceCurrency) => {
    if (!t.trim()) return null;
    return cleanPrice(cur === 'idr' ? Number(t.replace(/\D/g, '')) : /^\d*\.?\d{0,2}$/.test(t) ? Number(t) : NaN, cur);
};
const keyOf = (id: string, cur: PriceCurrency) => `${id}.${cur}`;
const token = () => localStorage.getItem('authToken') || undefined;

const Dot: React.FC<{ id: string }> = ({ id }) => <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ background: colorFor(id) }} />;

const PricesView: React.FC = () => {
    const [saved, setSaved] = useState<SavedPrices | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [typed, setTyped] = useState<Record<string, string> | null>(null); // the fields, while editing
    const [bad, setBad] = useState<Set<string>>(new Set());
    const [asking, setAsking] = useState(false); // the popup before saving
    const [saving, setSaving] = useState(false);
    const [popError, setPopError] = useState('');

    const load = async () => {
        setError('');
        try { setSaved(await getAdminPrices(token())); }
        catch { setError('Could not load the prices. Please try again.'); }
    };
    useEffect(() => { void load(); }, []);

    const edit = () => {
        if (!saved) return;
        setNotice(''); setError(''); setBad(new Set());
        setTyped(Object.fromEntries(PRICE_ITEMS.flatMap((i) => CURS.map(({ cur }) => [keyOf(i.id, cur), asTyped(saved.prices[i.id][cur], cur)]))));
    };
    const stop = () => { setTyped(null); setBad(new Set()); setError(''); };
    const type = (key: string, cur: PriceCurrency, v: string) => {
        const clean = cur === 'idr' ? dots(v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 9)) : v.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 8);
        setTyped((t) => t && { ...t, [key]: clean });
        setBad((b) => { if (!b.has(key)) return b; const n = new Set(b); n.delete(key); if (!n.size) setError(''); return n; });
    };

    // the prices that are different from what's saved
    const changes = useMemo(() => (!saved || !typed ? [] : PRICE_ITEMS.flatMap((item) => CURS.flatMap(({ cur, name }) => {
        const now = numberOf(typed[keyOf(item.id, cur)], cur), was = saved.prices[item.id][cur];
        return now === was ? [] : [{ item, cur, lang: name, was, now }];
    }))), [saved, typed]);
    const changed = new Set(changes.map((c) => keyOf(c.item.id, c.cur)));

    const check = () => {
        const wrong = changes.filter((c) => c.now === undefined).map((c) => keyOf(c.item.id, c.cur));
        if (wrong.length) {
            setBad(new Set(wrong));
            setError('A price has to be more than 0. To stop selling something, leave it empty.');
            return;
        }
        if (!changes.length) { stop(); return; }
        setPopError(''); setAsking(true);
    };
    const save = async () => {
        if (saving) return;
        setSaving(true); setPopError('');
        const next: PriceChanges = {}, was: PriceChanges = {};
        changes.forEach((c) => {
            next[c.item.id] = { ...next[c.item.id], [c.cur]: c.now };
            was[c.item.id] = { ...was[c.item.id], [c.cur]: c.was };
        });
        try {
            setSaved(await saveAdminPrices(next, was, token()));
            setAsking(false); stop();
            setNotice('Prices saved. The website shows them within a minute.');
            window.setTimeout(() => setNotice(''), 4000);
        } catch (e) {
            if (e instanceof Error && e.message === 'STALE') {
                await load(); // (what's typed stays: the changes are now counted from the new prices)
                setPopError('Someone else just changed one of these prices. The old prices here are up to date now, please check again.');
            } else setPopError('Could not save the prices. Nothing was changed.');
        } finally { setSaving(false); }
    };

    const field = (id: string, name: string, cur: PriceCurrency, sign: string, lang: string) => {
        const key = keyOf(id, cur);
        const tone = bad.has(key) ? 'border-[#C2412D] ring-[3px] ring-[#C2412D]/15' : changed.has(key) ? 'border-lilac shadow-[inset_0_0_0_1px_rgb(var(--adm-accent))]' : 'border-adm-line-2 focus-within:border-lilac focus-within:ring-[3px] focus-within:ring-lilac/15';
        return (
            <label className={`flex items-center gap-1.5 h-[32px] px-2.5 rounded-[8px] border bg-surface-1 text-sm max-sm:h-[36px] max-sm:text-[14px] ${tone}`}>
                <span className="text-text-subtle">{sign}</span>
                <input value={typed?.[key] ?? ''} onChange={(e) => type(key, cur, e.target.value)} inputMode={cur === 'idr' ? 'numeric' : 'decimal'} placeholder="Not sold"
                    aria-label={`${name}, ${lang.toLowerCase()}`} aria-invalid={bad.has(key) || undefined}
                    className="min-w-0 flex-1 bg-transparent text-right tabular-nums text-text-light placeholder:text-text-subtle focus:outline-none" />
            </label>
        );
    };
    const value = (n: number | null, cur: PriceCurrency) => <span className={`tabular-nums ${n === null ? 'text-text-subtle' : ''}`}>{asPrice(n, cur)}</span>;
    const COLS = 'grid grid-cols-[minmax(0,1fr)_150px_150px] gap-x-7 px-[18px]';

    return (
        <div className={`space-y-[18px] max-sm:space-y-3.5 pt-20 lg:pt-8 max-sm:pt-[60px] p-4 md:px-8 max-sm:px-3 ${typed ? 'pb-28 sm:pb-16' : 'pb-16'}`}>
            <PageHeader title="Prices">
                {typed ? (
                    <>
                        <Button variant="secondary" size="sm" className="max-sm:hidden" onClick={stop}>Cancel</Button>
                        <Button size="sm" className="max-sm:hidden" onClick={check}>Save</Button>
                    </>
                ) : (
                    <>
                        {saved?.changed && <span className="mr-2 text-[13px] text-text-subtle max-sm:hidden">Changed {sayDate(new Date(saved.changed.at))} by {saved.changed.by}</span>}
                        <Button size="sm" onClick={edit} disabled={!saved}>Edit prices</Button>
                    </>
                )}
            </PageHeader>

            {(error || notice) && (
                <p role={error ? 'alert' : 'status'} className={`text-sm rounded-lg px-4 py-2.5 ${error ? 'bg-coral/10 text-coral-deep border border-coral/30' : 'bg-lilac/10 text-lilac border border-lilac/25'}`}>
                    {error || notice}
                </p>
            )}

            <Card className="overflow-hidden border border-adm-line-2 !rounded-[14px]">
                {!saved ? (error ? <div className="p-6"><Button variant="secondary" onClick={load}>Try again</Button></div> : <InlineLoader />) : (
                    <>
                    {/* computer: a table, a band per group */}
                    <div className="max-sm:hidden">
                        <div className={`${COLS} items-center h-10 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle`}>
                            <span>Service</span>{CURS.map((c) => <span key={c.cur} className="text-right">{c.name}</span>)}
                        </div>
                        {GROUPS.map((g) => (
                            <React.Fragment key={g.name}>
                                <div className="flex items-center h-[34px] px-[18px] bg-adm-hover border-t border-adm-line text-[13px] max-sm:text-[12px] font-semibold text-text-light">{g.name}</div>
                                {g.items.map((i) => (
                                    <div key={i.id} className={`${COLS} items-center h-[42px] border-t border-adm-line text-sm text-text-light`}>
                                        <span className="flex items-center gap-2.5 min-w-0"><Dot id={i.serviceId} /><span className="truncate">{i.name}</span></span>
                                        {CURS.map(({ cur, name, sign }) => (typed ? <React.Fragment key={cur}>{field(i.id, i.name, cur, sign, name)}</React.Fragment>
                                            : <span key={cur} className="text-right">{value(saved.prices[i.id][cur], cur)}</span>))}
                                    </div>
                                ))}
                            </React.Fragment>
                        ))}
                    </div>
                    {/* phone: each service over its two prices */}
                    <div className="sm:hidden">
                        <div className="grid grid-cols-2 gap-2.5 px-4 py-[11px] bg-adm-hover text-[13px] max-sm:text-[12px] font-semibold text-text-light">{CURS.map((c) => <span key={c.cur}>{c.name}</span>)}</div>
                        {GROUPS.map((g, gi) => (
                            <React.Fragment key={g.name}>
                                {gi > 0 && <div className="px-4 py-[9px] bg-adm-hover border-t border-adm-line text-[13px] max-sm:text-[12px] font-semibold text-text-light">{g.name}</div>}
                                {g.items.map((i) => (
                                    <div key={i.id} className="px-4 py-3 border-t border-adm-line text-[16px] max-sm:text-[14px] text-text-light">
                                        <div className={`flex items-center gap-2.5 ${typed ? 'mb-[9px]' : 'mb-1'}`}><Dot id={i.serviceId} />{i.name}</div>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            {CURS.map(({ cur, name, sign }) => (typed ? <React.Fragment key={cur}>{field(i.id, i.name, cur, sign, name)}</React.Fragment>
                                                : <span key={cur} className="text-[15px] max-sm:text-[14px]">{value(saved.prices[i.id][cur], cur)}</span>))}
                                        </div>
                                    </div>
                                ))}
                            </React.Fragment>
                        ))}
                    </div>
                    </>
                )}
            </Card>

            {/* phone, while editing: the buttons at the bottom, near the thumb */}
            {typed && (
                <div className="sm:hidden fixed inset-x-0 bottom-0 z-[55] flex gap-2.5 px-4 pt-3 pb-[max(22px,env(safe-area-inset-bottom))] border-t border-adm-line bg-surface-1 [&>*]:flex-1">
                    <Button variant="secondary" onClick={stop}>Cancel</Button>
                    <Button onClick={check}>Save</Button>
                </div>
            )}

            {asking && (
                <Dialog size="person" phoneFit onClose={() => { if (!saving) setAsking(false); }} label="Save new prices?"
                    title={<span className={TITLE}>{changes.length === 1 ? 'Save 1 new price?' : `Save ${changes.length} new prices?`}</span>}
                    footer={<>
                        <Button size="sm" variant="secondary" onClick={() => setAsking(false)} disabled={saving}>Cancel</Button>
                        <Button size="sm" onClick={save} disabled={saving || !changes.length}>{saving ? 'Saving…' : 'Save new prices'}</Button>
                    </>}
                    phoneFooter={<>
                        <Button variant="secondary" className={PHONE_FOOT} onClick={() => setAsking(false)} disabled={saving}>Cancel</Button>
                        <Button className={PHONE_FOOT} onClick={save} disabled={saving || !changes.length}>{saving ? 'Saving…' : 'Save new prices'}</Button>
                    </>}>
                    <div className="px-6 py-5 max-sm:px-4 max-sm:py-4">
                        {popError && <p role="alert" className="mb-3 text-[13.5px] max-sm:text-[12.5px] leading-normal due-late-text">{popError}</p>}
                        <table className="w-full border-separate border-spacing-0 border border-adm-line-2 rounded-xl overflow-hidden text-text-light">
                            <thead>
                                <tr className="h-9 text-[12.5px] max-sm:text-[12px] text-text-subtle [&>th]:font-semibold">
                                    <th className="pl-4 text-left">Service</th><th className="px-2 text-right">Old price</th><th className="pr-4 text-right price-new text-lilac w-[148px] max-sm:w-[112px] max-sm:pr-3">New price</th>
                                </tr>
                            </thead>
                            <tbody>
                                {changes.map((c) => (
                                    <tr key={keyOf(c.item.id, c.cur)} className="h-[68px] [&>td]:border-t [&>td]:border-adm-line">
                                        <td className="pl-4 py-2">
                                            <span className="flex items-center gap-[11px]"><Dot id={c.item.serviceId} />
                                                <span><span className="block text-[15.5px] max-sm:text-[14px] font-semibold leading-[1.4]">{c.item.name}</span><span className="block text-[13px] max-sm:text-[12px] leading-[1.4] text-text-subtle">{c.lang}</span></span>
                                            </span>
                                        </td>
                                        <td className={`px-2 text-right text-[15px] max-sm:text-[13px] whitespace-nowrap tabular-nums text-text-subtle ${c.was === null ? '' : 'line-through'}`}>{asPrice(c.was, c.cur)}</td>
                                        <td className="pr-4 text-right price-new text-lilac text-[19px] max-sm:text-[14px] max-sm:pr-3 font-bold whitespace-nowrap tabular-nums">{asPrice(c.now ?? null, c.cur)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <p className="mt-3.5 text-[13.5px] max-sm:text-[12.5px] leading-normal text-text-subtle">For new bookings only. Past orders don’t change.</p>
                    </div>
                </Dialog>
            )}
        </div>
    );
};

export default PricesView;
