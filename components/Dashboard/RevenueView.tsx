import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import Segmented from './ui/Segmented';
import { FilterBar, ViewTabs, PhoneTabs } from './ui/Filters';
import DateRangeMenu, { daysAgoISO, quickRangeOf } from './ui/DateRangeMenu';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { colorFor } from './lib/serviceColor';
import { CalendarDays } from 'lucide-react';
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getAllBookings, Booking, BOOKINGS_CHANGED } from '../../services/booking';
import { LoaderCard } from './ui/InlineLoader';
import StatStrip from './ui/StatStrip';
import { ShareBar, ShareDonut } from './ui/ShareChart';
import { Cur as Currency, paymentParts, fmtMoney, fmtShort, SERVICE_NAME } from './lib/format';
import { groupBookings } from './lib/customers';
import { openCustomerOf } from './lib/nav';

type Gran = 'day' | 'week';
// each service under its own name (the same as everywhere in the admin)
const SERVICE_LABEL: Record<string, string> = SERVICE_NAME;

const toISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = (d: Date) => { const x = new Date(d); const dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); x.setHours(0, 0, 0, 0); return x; };
const dayLabel = (iso: string) => { const d = parseISO(iso); return `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleDateString('en-US', { month: 'short' })}`; };
const daysBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
// '12 Oct – 10 Nov', with the year when it isn't this one
const rangeLabel = (a: string, b: string) => {
    const y = new Date().getFullYear();
    const one = (iso: string, withYear: boolean) => { const d = parseISO(iso); return `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}${withYear ? ` ${d.getFullYear()}` : ''}`; };
    const showYear = true; void y; // dates always carry the year
    return a === b ? one(a, showYear) : `${one(a, showYear)} – ${one(b, showYear)}`;
};
// an axis label: '360rb', '1.2jt', '$45' (the currency is in the chart's title)
const axisMoney = (v: number, c: Currency) => (v === 0 ? '0' : fmtMoney(v, c, true).replace('Rp ', ''));
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

type Row = { b: Booking; day: string; serviceId: string; amount: number };
type Bucket = { key: string; label: string };
type StackRow = { key: string; label: string; total: number;[svc: string]: number | string };

// Build stacked rows: each bucket gets a per-service revenue sum (missing = 0).
const buildStacked = (rows: Row[], buckets: Bucket[], bucketOf: (day: string) => string, services: string[]): StackRow[] => {
    const map = new Map<string, Record<string, number>>();
    rows.forEach((r) => {
        const k = bucketOf(r.day);
        const rec = map.get(k) || {};
        rec[r.serviceId] = (rec[r.serviceId] || 0) + r.amount;
        map.set(k, rec);
    });
    return buckets.map((bk) => {
        const rec = map.get(bk.key) || {};
        const out: StackRow = { key: bk.key, label: bk.label, total: 0 };
        services.forEach((s) => { out[s] = rec[s] || 0; out.total = (out.total as number) + (rec[s] || 0); });
        return out;
    });
};

const RevenueView: React.FC = () => {
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    // a phone: fewer dates under the charts, so they don't run into each other
    const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches);
    useEffect(() => {
        const mq = window.matchMedia('(max-width: 639px)');
        const on = () => setPhone(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    // money in the tiles and chart headings: short on a phone ("Rp 9,2jt")
    const money = (v: number, c: Currency) => (phone ? fmtShort(v, c) : fmtMoney(v, c));
    const [error, setError] = useState('');
    // the range: from … until ('' = open: since the first paid booking / until today); opens on the last 30 days
    const [from, setFrom] = useState(() => daysAgoISO(29));
    const [to, setTo] = useState('');
    // by day or by week: picked from the range's length unless chosen on the chart
    const [granPick, setGranPick] = useState<Gran | null>(null);
    // which market the report shows: Indonesia (rupiah) or Global (dollars), one at a time
    const [mkt, setMkt] = useState<Currency>('IDR');

    const load = async () => {
        setLoading(true); setError('');
        try {
            const token = localStorage.getItem('authToken') || undefined;
            setBookings(await getAllBookings(token));
        } catch (e) {
            // (signed out: the sign-in shows on top, and it loads again after)
            if (e instanceof Error && e.message === 'HTTP_401') return;
            setError('Could not load data. Make sure you are logged in and the server is reachable.');
        } finally { setLoading(false); }
    };
    useEffect(() => { load(); }, []);
    // the background sync changed something (a move in Google Calendar, an unpaid booking
    // cancelled): load again, quietly
    const loadRef = useRef(load);
    loadRef.current = load;
    useEffect(() => {
        const again = () => { loadRef.current(); };
        window.addEventListener(BOOKINGS_CHANGED, again);
        return () => window.removeEventListener(BOOKINGS_CHANGED, again);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Paid bookings (cancelled left out), each in its own currency: rupiah and dollars are
    // never added together or converted, so the page shows both side by side.
    // (each payment on its own day: an event's DP when it came in, the rest when it's paid)
    const paidRows = useMemo(() => bookings
        .filter((b) => b.status !== 'cancelled')
        .flatMap((b) => paymentParts(b).filter((p) => p.paid)
            .map((p) => ({ b, day: (p.day || '').slice(0, 10), amt: { amount: p.amount, currency: p.currency } })))
        .filter((r) => r.amt.amount > 0 && r.day), [bookings]);

    // The range, in real dates (so the chip can say them).
    const firstDay = useMemo(() => paidRows.map((r) => r.day).sort()[0] || toISO(new Date()), [paidRows]);
    const startISO = from || firstDay;
    const endISO = to || toISO(new Date());
    const gran: Gran = granPick || (daysBetween(startISO, endISO) > 62 ? 'week' : 'day');

    // each person (the same grouping as Customers) and when they first paid, so a booking can
    // be told apart as someone's first or someone coming back
    const people = useMemo(() => {
        const of = new Map<string, number>();
        const first: string[] = [];
        const name: string[] = [];
        groupBookings(bookings).forEach((g, i) => {
            g.forEach((b) => of.set(b.id, i));
            first[i] = g.filter((b) => b.status !== 'cancelled').flatMap((b) => paymentParts(b).filter((p) => p.paid).map((p) => p.day)).filter(Boolean).sort()[0] || '';
            name[i] = [...g].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || '')).find((b) => b.name)?.name || '—';
        });
        return { of, first, name };
    }, [bookings]);

    // Visits: each booking that wasn't cancelled and has something paid (calls from a
    // bundle count too, though they're Rp 0), on the day of its first payment, in its currency.
    // What Coming back, Regulars and Worth a message are worked out from.
    const visits = useMemo(() => bookings
        .filter((b) => b.status !== 'cancelled')
        .map((b) => {
            const parts = paymentParts(b).filter((p) => p.paid && p.day);
            if (!parts.length) return null;
            return {
                b, p: people.of.get(b.id) ?? -1, currency: parts[0].currency as Currency,
                day: parts.map((x) => x.day.slice(0, 10)).sort()[0], amount: parts.reduce((t, x) => t + x.amount, 0),
            };
        })
        .filter((v): v is NonNullable<typeof v> => !!v && v.p >= 0), [bookings, people]);
    // everyone's number of visits, all markets together (so a one-timer is one in both)
    const visitsAll = useMemo(() => {
        const n = new Map<number, number>();
        visits.forEach((v) => n.set(v.p, (n.get(v.p) || 0) + 1));
        return n;
    }, [visits]);

    // everything for one currency: totals, the charts, each service's bookings, what wasn't
    // collected, and new against returning customers
    const report = (currency: Currency) => {
        const allRows: Row[] = paidRows.filter((r) => r.amt!.currency === currency)
            .map((r) => ({ b: r.b, day: r.day, serviceId: r.b.serviceId, amount: r.amt!.amount }));
        // services present, ordered by total revenue (stack order + legend)
        const tot = new Map<string, number>();
        allRows.forEach((r) => tot.set(r.serviceId, (tot.get(r.serviceId) || 0) + r.amount));
        const services = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

        const inRange = (day: string) => day >= startISO && day <= endISO;
        const rangeRows = allRows.filter((r) => inRange(r.day));
        const total = rangeRows.reduce((sum, r) => sum + r.amount, 0);
        // (bookings, not payments: an event's DP and its rest are one booking)
        const count = new Set(rangeRows.map((r) => r.b.id)).size;
        const avg = count ? total / count : 0;

        // each service's money, bookings and share in the range (Most booked counts the bookings)
        const bySvc = new Map<string, { amount: number; count: number }>();
        const seen = new Set<string>();
        rangeRows.forEach((r) => { const x = bySvc.get(r.serviceId) || { amount: 0, count: 0 }; x.amount += r.amount; if (!seen.has(r.b.id)) { seen.add(r.b.id); x.count++; } bySvc.set(r.serviceId, x); });
        const earners = [...bySvc.entries()].map(([id, x]) => ({ id, ...x, share: total ? x.amount / total : 0 })).sort((a, b) => b.amount - a.amount);

        // daily / weekly stacked series across the range (continuous buckets)
        let series: StackRow[] = [];
        if (endISO >= startISO) {
            const buckets: Bucket[] = [];
            const step = gran === 'week' ? 7 : 1;
            let d = gran === 'week' ? startOfWeek(parseISO(startISO)) : parseISO(startISO);
            const end = parseISO(endISO);
            let guard = 0;
            while (d <= end && guard++ < 800) { buckets.push({ key: toISO(d), label: dayLabel(toISO(d)) }); d = addDays(d, step); }
            const bucketOf = (day: string) => gran === 'week' ? toISO(startOfWeek(parseISO(day))) : day;
            if (rangeRows.length) series = buildStacked(rangeRows, buckets, bucketOf, services);
        }

        // the last 12 months, always (this month marked as so far)
        const now = new Date();
        const months: Bucket[] = [];
        for (let k = 11; k >= 0; k--) {
            const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
            // 'Dec', 'Jan 26', 'Feb': the year only where it starts (and on the first month)
            const short = d.toLocaleDateString('en-US', { month: 'short' });
            months.push({ key: monthKey(d), label: k === 11 || d.getMonth() === 0 ? `${short} ${String(d.getFullYear()).slice(2)}` : short });
        }
        const monthlySeries = allRows.length ? buildStacked(allRows, months, (day) => day.slice(0, 7), services) : [];
        const thisMonth = (monthlySeries[11]?.total as number) || 0;
        const yearTotal = monthlySeries.reduce((sum, m) => sum + (m.total as number), 0);
        const monthSvc = new Map<string, number>();
        allRows.filter((r) => r.day.slice(0, 7) >= months[0].key).forEach((r) => monthSvc.set(r.serviceId, (monthSvc.get(r.serviceId) || 0) + r.amount));


        // the people who paid in the range: new (their first paid booking is in it) or
        // came back (they'd paid before it), and the five who spent most
        const perPerson = new Map<number, number>();
        rangeRows.forEach((r) => {
            const p = people.of.get(r.b.id) ?? -1;
            perPerson.set(p, (perPerson.get(p) || 0) + r.amount);
        });
        const cameBack = [...perPerson.keys()].filter((p) => p >= 0 && !!people.first[p] && people.first[p].slice(0, 10) < startISO).length;
        const customers = { all: perPerson.size, cameBack, fresh: perPerson.size - cameBack };
        const top = [...perPerson.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
            .map(([p, amount]) => ({ name: p >= 0 ? people.name[p] : '—', amount }));

        // the same number of days just before the range, to compare with (not for 'all time')
        const len = daysBetween(startISO, endISO) + 1;
        const prevStart = toISO(addDays(parseISO(startISO), -len));
        const prevEnd = toISO(addDays(parseISO(startISO), -1));
        const prevRows = from ? allRows.filter((r) => r.day >= prevStart && r.day <= prevEnd) : [];
        const prevPeople = new Set(prevRows.map((r) => people.of.get(r.b.id) ?? -1));
        const prevFresh = [...prevPeople].filter((p) => p >= 0 && !!people.first[p] && people.first[p].slice(0, 10) >= prevStart).length;
        const prevTotal = prevRows.reduce((t, r) => t + r.amount, 0);
        const prevCount = new Set(prevRows.map((r) => r.b.id)).size;
        const prev = prevRows.length ? { total: prevTotal, count: prevCount, avg: prevCount ? prevTotal / prevCount : 0, fresh: prevFresh, days: len } : null;

        // the money of the new and of those who came back
        let freshMoney = 0, backMoney = 0;
        perPerson.forEach((amt, p) => {
            if (p >= 0 && !!people.first[p] && people.first[p].slice(0, 10) < startISO) backMoney += amt; else freshMoney += amt;
        });

        // each person's visits in this market, in order
        const mine = new Map<number, typeof visits>();
        visits.filter((v) => v.currency === currency).forEach((v) => (mine.get(v.p) || mine.set(v.p, []).get(v.p)!).push(v));
        mine.forEach((l) => l.sort((a, b) => a.day.localeCompare(b.day)));

        // Coming back: of the people whose first visit was in a month, how many came again
        // within 6 months; only months at least 6 months over, the last 12 of them
        const today = toISO(new Date());
        const cohorts = new Map<string, { n: number; back: number }>();
        mine.forEach((l) => {
            const f = l[0].day;
            const ripe = toISO(addDays(parseISO(`${f.slice(0, 7)}-01`), 31 + 183));
            if (ripe > today) return;
            const c = cohorts.get(f.slice(0, 7)) || { n: 0, back: 0 };
            c.n++;
            if (l.slice(1).some((v) => daysBetween(f, v.day) <= 183)) c.back++;
            cohorts.set(f.slice(0, 7), c);
        });
        const monthName = (k: string) => { const [y, m] = k.split('-').map(Number); return `${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' })} ${String(y).slice(2)}`; };
        const keys = [...cohorts.keys()].sort();
        const comeBack = keys.slice(-12).map((k) => ({ key: k, label: monthName(k), ...cohorts.get(k)!, rate: cohorts.get(k)!.back / cohorts.get(k)!.n }));
        // the latest three months together, and the same three a year before
        const pool = (ks: string[]) => { const t = ks.reduce((a, k) => { const c = cohorts.get(k); return c ? { n: a.n + c.n, back: a.back + c.back } : a; }, { n: 0, back: 0 }); return t.n ? t.back / t.n : null; };
        const last3 = keys.slice(-3);
        const yearBefore = last3.map((k) => { const [y, m] = k.split('-'); return `${Number(y) - 1}-${m}`; });
        const backRate = { now: pool(last3), before: pool(yearBefore) };

        // Regulars: the most visits in this market, all time
        const regulars = [...mine.entries()]
            .map(([p, l]) => ({ name: people.name[p], visits: l.length, last: l[l.length - 1], paid: l.reduce((t, v) => t + v.amount, 0) }))
            .filter((x) => x.visits > 1)
            .sort((a, b) => b.visits - a.visits || b.paid - a.paid).slice(0, 5);

        // Worth a message: one visit ever (any market), here, 3 to 12 months ago; newest first
        const winBack = [...mine.entries()]
            .filter(([p, l]) => visitsAll.get(p) === 1 && l.length === 1)
            .map(([p, l]) => ({ name: people.name[p], v: l[0], ago: daysBetween(l[0].day, today) }))
            .filter((x) => x.ago >= 90 && x.ago <= 365)
            .sort((a, b) => a.ago - b.ago);

        // (the best day or week said with its year, unlike the chart's short axis labels)
        const withYear = (x: { key?: unknown; label: string }) => typeof x.key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.key) ? `${x.label.replace(/^0/, '')} ${x.key.slice(0, 4)}` : x.label;
        const best = series.reduce((m, x) => ((x.total as number) > m.value ? { label: withYear(x as { key?: unknown; label: string }), value: x.total as number } : m), { label: '—', value: 0 });
        return {
            currency, services, count, total, avg, series, monthlySeries, monthSvc, thisMonth, yearTotal, best,
            earners, customers, top, prev, freshMoney, backMoney, comeBack, backRate, regulars, winBack,
        };
    };
    const reports = useMemo(() => (['IDR', 'USD'] as Currency[]).map(report),
        [paidRows, bookings, people, visits, visitsAll, from, startISO, endISO, gran]); // eslint-disable-line react-hooks/exhaustive-deps
    type Report = ReturnType<typeof report>;

    const StackTooltip = ({ active, payload, label, currency }: any) => {
        if (!active || !payload || !payload.length) return null;
        const rows = payload.filter((p: any) => p.value > 0);
        const tot = rows.reduce((s: number, p: any) => s + p.value, 0);
        return (
            <div className="rounded-xl bg-surface-1 border border-adm-line-2 shadow-lg px-3 py-2 text-[12.5px]">
                <div className="font-semibold text-text-light mb-1">{label}</div>
                {rows.map((p: any) => (
                    <div key={p.dataKey} className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: p.color }} />{SERVICE_LABEL[p.dataKey] || p.dataKey}</span>
                        <span className="tabular-nums text-text-light">{fmtMoney(p.value, currency)}</span>
                    </div>
                ))}
                {rows.length > 1 && <div className="flex justify-between gap-4 mt-1 pt-1 border-t border-adm-line-2 font-semibold"><span>Total</span><span className="tabular-nums">{fmtMoney(tot, currency)}</span></div>}
            </div>
        );
    };

    const axis = { tick: { fontSize: 11, fill: 'var(--adm-axis)' }, axisLine: false, tickLine: false } as const;
    // stacked bars by service; `soFar` lightens the last bar (a month still going)
    const Bars = ({ data, currency, services, soFar }: { data: StackRow[]; currency: Currency; services: string[]; soFar?: boolean }) => {
        const most = phone ? 5 : 12;
        const tick = data.length > (phone ? 6 : 14) ? Math.ceil(data.length / most) - 1 + (phone ? 0 : 1) : 0;
        return (
            <div className="relative h-[240px] max-sm:h-[150px] xl:h-auto xl:flex-1 xl:min-h-[240px]"><div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(128,128,128,0.14)" vertical={false} />
                    <XAxis dataKey="label" {...axis} interval={tick} />
                    <YAxis {...axis} tickFormatter={(v) => (phone && v !== 0 ? fmtShort(v, currency).replace('Rp ', '') : axisMoney(v, currency))} width={44} tickCount={4} />
                    <Tooltip cursor={{ fill: 'rgba(128,128,128,0.08)' }} content={<StackTooltip currency={currency} />} />
                    {services.map((id, i) => (
                        <Bar key={id} dataKey={id} stackId="rev" fill={colorFor(id)} name={SERVICE_LABEL[id] || id} maxBarSize={32}
                            radius={i === services.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}>
                            {soFar && data.map((_, k) => <Cell key={k} fillOpacity={k === data.length - 1 ? 0.45 : 1} />)}
                        </Bar>
                    ))}
                </BarChart>
            </ResponsiveContainer>
            </div></div>
        );
    };

    const curName = (c: Currency) => (c === 'IDR' ? 'Rupiah' : 'Dollars');
    // a card: what it shows, then the answer (the figure) before the chart or list
    const Card: React.FC<{ title: string; currency?: Currency; figure?: string; note?: React.ReactNode; extra?: React.ReactNode; phoneExtra?: React.ReactNode; children: React.ReactNode }> = ({ title, currency, figure, note, extra, phoneExtra, children }) => (
        <div className="rounded-2xl bg-surface-1 p-4 sm:p-5 min-w-0 flex flex-col max-sm:rounded-none max-sm:px-4 max-sm:pt-2.5 max-sm:pb-3 max-sm:border-t-[6px] max-sm:border-adm-hover">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 mb-3 max-sm:flex-nowrap max-sm:items-center max-sm:mb-1.5 max-sm:min-h-[32px]">
                <div className="min-w-0">
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-subtle max-sm:text-[15px] max-sm:font-bold max-sm:normal-case max-sm:tracking-normal max-sm:text-text-light">{title}{currency && <span className="font-normal normal-case tracking-normal"> · {curName(currency)}</span>}</h2>
                    {figure !== undefined && (
                        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 max-sm:hidden">
                            <span className="text-[22px] sm:text-[26px] font-bold tracking-[-0.02em] text-text-light tabular-nums">{figure}</span>
                            {note && <span className="text-[12.5px] text-text-subtle inline-flex items-baseline gap-1.5">{note}</span>}
                        </div>
                    )}
                </div>
                {extra && <div className={`flex items-center gap-2 ${phoneExtra ? 'max-sm:hidden' : ''}`}>{extra}</div>}
                {phoneExtra && <div className="sm:hidden shrink-0 flex items-center">{phoneExtra}</div>}
                {/* (on a phone the figure is a quiet note at the right, when there's room) */}
                {!extra && figure !== undefined && <span className="sm:hidden shrink-0 text-[14px] text-text-subtle tabular-nums">{figure}{note ? <> {note}</> : null}</span>}
            </div>
            <div className="flex-1 min-h-0 flex flex-col">{children}</div>
        </div>
    );
    const Empty = ({ text }: { text: string }) => <div className="flex-1 grid place-items-center"><EmptyState art="coins" size="sm" title={text} /></div>;
    const Seg = <T extends string>(p: { value: T; options: { id: T; label: string }[]; onChange: (v: NoInfer<T>) => void }) => <Segmented size="sm" {...p} />;

    // Most booked: each service by how many paid bookings it had in the range, both markets
    // together (a booking counts the same whatever it was paid in)
    // by service (each of the eight on its own; a Live Session is a Call)
    // One per market: Indonesia (paid in rupiah) and Global (paid in dollars)
    const booked = reports.map((r) => {
        const by = new Map<string, number>();
        r.earners.forEach((x) => by.set(x.id, (by.get(x.id) || 0) + x.count));
        const total = [...by.values()].reduce((a, b) => a + b, 0);
        return {
            market: r.currency === 'IDR' ? 'Indonesia' : 'Global',
            total,
            rows: [...by].map(([id, count]) => ({ id, name: SERVICE_LABEL[id] || id, color: colorFor(id), count, share: total ? count / total : 0 }))
                .sort((a, b) => b.count - a.count),
        };
    });

    const initialLoading = loading && bookings.length === 0;

    return (
        <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8 lg:min-h-full lg:flex lg:flex-col max-sm:pt-[48px] max-sm:px-0 max-sm:space-y-0">
            <PageHeader
                title="Money report"
                tone="site"
                note="Bookings marked paid (cancelled left out), counted on the day they were ordered. Indonesia (rupiah) and Global (dollars) each on their own tab, never added together. Marking payments is under Sales; who your customers are is under Customers."
                onRefresh={load}
                refreshing={loading}
            />

            {error && <div className="text-sm text-red-600 bg-red-500/10 border border-red-400/25 rounded-xl px-3 py-2.5">{error}</div>}

            {initialLoading && <LoaderCard />}

            {!initialLoading && (<>
            {/* Indonesia or Global (one market at a time, so rupiah and dollars never sit side by
                side), and the range, as the filters on Sales; on a line that stays under the top
                bar while scrolling */}
            {/* on a phone: one row under the top bar, the market as tabs and the range at the right (the board 'Admin on mobile', compact) */}
            <div className="sm:hidden sticky top-[48px] z-20 flex items-center gap-2 pl-4 pr-1.5 bg-surface-1 border-b border-adm-line">
                <div className="min-w-0 flex-1"><PhoneTabs bare label="Which market" value={mkt} onChange={setMkt} options={[{ id: 'IDR', label: 'Indonesia' }, { id: 'USD', label: 'Global' }]} /></div>
                <span className="shrink-0 [&_button]:border-0 [&_button]:bg-transparent [&_button]:font-semibold [&_button]:px-2"><DateRangeMenu from={from} to={to} active={quickRangeOf(from, to) !== 'Last 30 days'} onChange={(f, t) => { setFrom(f); setTo(t); setGranPick(null); }} /></span>
            </div>
            <div className="max-sm:hidden sticky top-14 lg:top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 bg-bg-deep/85 backdrop-blur-md">
                <FilterBar tabs={<ViewTabs label="Which market" value={mkt} onChange={setMkt}
                    options={[{ id: 'IDR', label: 'Indonesia' }, { id: 'USD', label: 'Global' }]} />}>
                    <span className="text-[12.5px] text-text-subtle">{rangeLabel(startISO, endISO)}</span>
                    <DateRangeMenu from={from} to={to} active={quickRangeOf(from, to) !== 'Last 30 days'} icon={<CalendarDays size={15} className="mr-0.5" />}
                        onChange={(f, t) => { setFrom(f); setTo(t); setGranPick(null); }} />
                </FilterBar>
            </div>

            {(() => {
                const r = reports.find((x) => x.currency === mkt)!;
                const m = booked[reports.indexOf(r)];
                const c = r.customers;
                const where = mkt === 'IDR' ? 'in Indonesia' : 'from abroad';
                // a change against the same number of days before: '+9%' or '+14', green up, red down
                const before = r.prev ? `vs the ${r.prev.days} ${r.prev.days === 1 ? 'day' : 'days'} before` : '';
                const vs = (now: number, was: number | undefined, pct?: boolean) => {
                    if (was === undefined || !r.prev) return undefined;
                    if (pct && !was) return undefined;
                    const d = pct ? Math.round(((now - was) / was) * 100) : Math.round(now - was);
                    const txt = `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}${pct ? '%' : ''}`;
                    return <span><span className={d > 0 ? 'text-emerald-600' : d < 0 ? 'text-coral-deep' : ''}>{txt}</span><span className="max-sm:hidden"> {before}</span></span>;
                };
                const ago = (days: number) => `${Math.max(1, Math.round(days / 30.4))} mo`;
                const shortDay = (iso: string) => { const d = parseISO(iso); return `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })} ${d.getFullYear()}`; };
                return (<>
            <StatStrip layout="four" stats={[
                { label: 'Total revenue', lines: [{ key: r.currency, value: money(r.total, r.currency), note: vs(r.total, r.prev?.total, true) }] },
                { label: 'Paid bookings', lines: [{ key: r.currency, value: String(r.count), note: vs(r.count, r.prev?.count) }] },
                { label: 'Avg order', lines: [{ key: r.currency, value: money(r.avg, r.currency), note: vs(r.avg, r.prev?.avg, true) }] },
                { label: `Best ${gran}`, lines: [{ key: r.currency, value: money(r.best.value, r.currency), note: r.best.value > 0 ? r.best.label : undefined }] },
            ]} />

            {/* the money in the range, by day or week, and the last 12 months (this month
                lighter, still going); each stacked by service */}
            <div className="grid gap-4 max-sm:gap-0 xl:grid-cols-2 xl:flex-1 xl:min-h-[22rem]">
                <Card title="Money over time" figure={money(r.total, r.currency)}
                    note={<span>in this range</span>}
                    extra={<Seg value={gran} options={[{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }]} onChange={setGranPick} />}
                    phoneExtra={(['day', 'week'] as const).map((g) => (
                        <button key={g} type="button" aria-pressed={gran === g} onClick={() => setGranPick(g)}
                            className={`h-[44px] -my-2 px-2 text-[14px] ${gran === g ? 'font-bold text-lilac' : 'text-text-subtle'}`}>{g === 'day' ? 'Day' : 'Week'}</button>
                    ))}>
                    {r.total === 0 ? <Empty text={`Nothing paid ${where} in this range.`} />
                        : <>
                            <Bars data={r.series} currency={r.currency} services={r.services} />
                        </>}
                </Card>
                <Card title="Last 12 months" figure={money(r.thisMonth, r.currency)}
                    note={<span>this month so far</span>}>
                    {r.yearTotal === 0 ? <Empty text={`Nothing paid ${where} in the last 12 months.`} /> : <>
                        <Bars data={r.monthlySeries} currency={r.currency} services={r.services} soFar />
                    </>}
                </Card>
            </div>

            {/* most booked in the range: the services by their number of bookings (not money),
                a donut and its ranking; then who booked, and who spent most */}
            <div className="grid gap-4 max-sm:gap-0 xl:grid-cols-3">
                <Card title="Most booked" phoneExtra={m.total ? <span className="text-[14px] text-text-subtle">{m.total} {m.total === 1 ? 'booking' : 'bookings'}</span> : undefined}>
                    {/* on a phone: one short row each, a bar for its share (the board 'Admin on mobile', compact) */}
                    {!!m.total && <div className="sm:hidden -mt-0.5">{m.rows.map((x) => (
                        <div key={x.id} className="flex items-center gap-[9px] h-[36px] text-[15px] text-text-light">
                            <span aria-hidden className="w-2 h-2 shrink-0 rounded-full" style={{ background: x.color }} />
                            <span className="w-[136px] shrink-0 truncate">{x.name}</span>
                            <span className="flex-1 h-2 rounded bg-adm-hover-2 overflow-hidden"><span className="block h-full rounded" style={{ width: `${Math.round(x.share * 100)}%`, background: x.color }} /></span>
                            <span className="w-6 shrink-0 text-right tabular-nums">{x.count}</span>
                        </div>
                    ))}</div>}
                    {!m.total ? <Empty text="Nothing paid in this range." /> : (
                        <div className="max-sm:hidden"><ShareDonut label={m.market} items={m.rows.map((x) => ({ name: x.name, n: x.count, color: x.color }))}
                            sub={(n) => (n === 1 ? 'booking' : 'bookings')} unit={(n) => `${n} ${n === 1 ? 'booking' : 'bookings'}`} /></div>
                    )}
                </Card>
                <Card title="Customers">
                    {!r.count ? <Empty text="Nothing paid in this range." /> : (
                        <div>
                            <div className="flex items-baseline gap-2">
                                <span className="text-[26px] font-bold tracking-[-0.02em] text-text-light tabular-nums">{c.all}</span>
                                <span className="text-[12.5px] text-text-subtle">{c.all === 1 ? 'person booked' : 'people booked'}</span>
                            </div>
                            <div className="mt-3">
                                <div className="text-[12.5px] text-text-subtle mb-1.5">People</div>
                                <ShareBar label="New or back again" keepOrder lead="" every
                                    items={[{ name: 'New', n: c.fresh, color: 'rgb(var(--sec-people))' }, { name: 'Came back', n: c.cameBack, color: 'rgb(var(--sec-money))' }]} />
                            </div>
                            <div className="mt-4">
                                <div className="text-[12.5px] text-text-subtle mb-1.5">Money</div>
                                <ShareBar label="Money from new and returning" keepOrder lead="" every unit={(n) => fmtMoney(n, r.currency, true)}
                                    items={[{ name: 'New', n: r.freshMoney, color: 'rgb(var(--sec-people))' }, { name: 'Came back', n: r.backMoney, color: 'rgb(var(--sec-money))' }]} />
                            </div>
                            <div className="mt-4 pt-3 border-t border-adm-line space-y-1 text-[13px] text-text-subtle">
                                {c.cameBack > 0 && c.fresh > 0 && <p>Someone coming back spent {fmtMoney(r.backMoney / c.cameBack, r.currency)} on average, a new person {fmtMoney(r.freshMoney / c.fresh, r.currency)}.</p>}
                                {r.prev && <p>{c.fresh} new {c.fresh === 1 ? 'person' : 'people'}, {vs(c.fresh, r.prev.fresh)}.</p>}
                            </div>
                        </div>
                    )}
                </Card>
                <Card title="Top customers">
                    {!r.count ? <Empty text="Nothing paid in this range." /> : (
                        <ol className="divide-y divide-adm-line">
                            {r.top.map((t, i) => (
                                <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-[14px]">
                                    <span className="flex items-baseline gap-2.5 min-w-0"><span className="text-text-subtle tabular-nums w-3">{i + 1}</span><span className="truncate text-text-light font-medium">{t.name}</span></span>
                                    <span className="tabular-nums font-semibold text-text-light whitespace-nowrap">{fmtMoney(t.amount, r.currency)}</span>
                                </li>
                            ))}
                        </ol>
                    )}
                </Card>
            </div>

            {/* who keeps coming back, all time in this market (the range doesn't change these) */}
            <div className="grid gap-4 max-sm:gap-0 xl:grid-cols-3">
                <Card title="Coming back" figure={r.backRate.now == null ? undefined : `${Math.round(r.backRate.now * 100)}%`}
                    note={r.backRate.now == null ? undefined : <span>book again within 6 months{r.backRate.before != null ? ` · ${Math.round(r.backRate.before * 100)}% a year earlier` : ''}</span>}>
                    {!r.comeBack.length ? <Empty text="Not enough history yet." /> : (
                        <div>
                            <div className="flex items-end gap-1 h-[96px] border-b border-adm-line" role="img"
                                aria-label={`Booked again within 6 months, by month of first booking: ${r.comeBack.map((x) => `${x.label} ${Math.round(x.rate * 100)}%`).join(', ')}`}>
                                {r.comeBack.map((x, i) => {
                                    const top = Math.max(...r.comeBack.map((y) => y.rate)) || 1;
                                    return <span key={x.key} title={`${x.label}: ${x.back} of ${x.n} came back (${Math.round(x.rate * 100)}%)`}
                                        className="flex-1 rounded-t-[3px]" style={{ height: `${Math.max(3, (x.rate / top) * 100)}%`, background: 'rgb(var(--sec-money))', opacity: i === r.comeBack.length - 1 ? 1 : 0.45 }} />;
                                })}
                            </div>
                            <div className="mt-1.5 flex justify-between text-[12px] text-text-subtle tabular-nums">
                                <span>First booked {r.comeBack[0].label}</span><span>{r.comeBack[r.comeBack.length - 1].label}</span>
                            </div>
                            <p className="mt-3 text-[12.5px] text-text-subtle">By the month of each person's first booking, once 6 months have passed. All time, not only this range.</p>
                        </div>
                    )}
                </Card>
                <Card title="Regulars">
                    {!r.regulars.length ? <Empty text="No one has come back yet." /> : (
                        <div>
                            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 text-[12px] text-text-subtle pb-1.5">
                                <span>All time</span><span>Visits</span><span>Last</span><span className="text-right">Paid</span>
                            </div>
                            <ol className="divide-y divide-adm-line border-t border-adm-line">
                                {r.regulars.map((t) => (
                                    <li key={t.last.b.id}>
                                        <button type="button" onClick={() => openCustomerOf(t.last.b.id)}
                                            className="w-full grid grid-cols-[1fr_auto_auto_auto] gap-x-4 items-baseline py-2 text-[14px] text-left hover:bg-adm-hover rounded-md">
                                            <span className="truncate text-text-light font-medium">{t.name}</span>
                                            <span className="tabular-nums text-text-light text-right">{t.visits}</span>
                                            <span className={`tabular-nums whitespace-nowrap ${daysBetween(t.last.day, toISO(new Date())) > 90 ? 'text-coral-deep' : 'text-text-subtle'}`}
                                                title={daysBetween(t.last.day, toISO(new Date())) > 90 ? 'Not seen for over 3 months' : undefined}>{shortDay(t.last.day)}</span>
                                            <span className="tabular-nums font-semibold text-text-light whitespace-nowrap text-right">{fmtMoney(t.paid, r.currency, true)}</span>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    )}
                </Card>
                <Card title="Worth a message" figure={r.winBack.length ? String(r.winBack.length) : undefined}
                    note={r.winBack.length ? <span>booked once, 3 to 12 months ago, not back since</span> : undefined}>
                    {!r.winBack.length ? <Empty text="No one to win back right now." /> : (
                        <ol className="divide-y divide-adm-line border-t border-adm-line max-h-[232px] overflow-y-auto">
                            {r.winBack.map((x) => (
                                <li key={x.v.b.id}>
                                    <button type="button" onClick={() => openCustomerOf(x.v.b.id)}
                                        className="w-full grid grid-cols-[1fr_auto_auto] gap-x-4 items-baseline py-2 text-[14px] text-left hover:bg-adm-hover rounded-md">
                                        <span className="truncate text-text-light font-medium">{x.name}</span>
                                        <span className="truncate text-text-subtle">{SERVICE_LABEL[x.v.b.serviceId] || x.v.b.serviceId} · {shortDay(x.v.day)}</span>
                                        <span className="tabular-nums text-text-subtle whitespace-nowrap text-right">{ago(x.ago)}</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    )}
                </Card>
            </div>
                </>);
            })()}
            </>)}

            {loading && <p className="text-center text-sm text-text-subtle">Loading…</p>}
        </div>
    );
};

export default RevenueView;
