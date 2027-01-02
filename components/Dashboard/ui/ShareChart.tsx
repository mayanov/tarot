import React, { useState } from 'react';

// Shares of a whole without a legend: a bar split into parts (ShareBar) or a ring
// (ShareDonut), and one line under it naming the biggest part, or the part under the
// pointer (tapped, on a phone). The rest only shows up when it's asked for.
//
//   <ShareBar label="Bookings by service" items={[{ name: 'Chat', n: 2, color: '#…' }]} />

export type SharePart = { name: string; n: number; color: string };

const usePick = () => {
    const [on, setOn] = useState<number | null>(null);
    const bind = (i: number) => ({ onMouseEnter: () => setOn(i), onFocus: () => setOn(i), onClick: () => setOn(i) });
    return { on, setOn, bind };
};

/** the line under a chart: "● Mostly Chat · 2 · 67%", or the picked part without "Mostly" */
const ShareLine: React.FC<{ items: SharePart[]; on: number | null; total: number; unit?: (n: number) => string; lead?: string }> = ({ items, on, total, unit, lead = 'Mostly' }) => {
    const x = items[on ?? 0];
    if (!x) return null;
    return (
        <p className="mt-2 flex items-center gap-1.5 text-[14px] max-sm:text-[13px] min-w-0" aria-live="polite">
            <span className="w-2 h-2 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
            {on == null && items.length > 1 && lead && <span className="text-text-subtle">{lead}</span>}
            <span className="truncate text-text-light font-medium">{x.name}</span>
            <span className="tabular-nums text-text-subtle whitespace-nowrap">· {unit ? unit(x.n) : x.n} · {Math.round((x.n / total) * 100)}%</span>
        </p>
    );
};

const sorted = (items: SharePart[]) => items.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);

export const ShareBar: React.FC<{ items: SharePart[]; label: string; unit?: (n: number) => string; lead?: string; keepOrder?: boolean; every?: boolean }> = ({ items: raw, label, unit, lead, keepOrder, every }) => {
    const items = keepOrder ? raw.filter((x) => x.n > 0) : sorted(raw);
    const { on, setOn, bind } = usePick();
    const total = items.reduce((t, x) => t + x.n, 0);
    if (!total) return null;
    // the line names the biggest part when nothing is picked (in its own order, the first)
    const big = keepOrder ? items.reduce((b, x, i) => (x.n > items[b].n ? i : b), 0) : 0;
    return (
        <div onMouseLeave={() => setOn(null)}>
            <div className="flex h-3 gap-0.5" role="list" aria-label={label}>
                {items.map((x, i) => (
                    <button key={x.name} type="button" role="listitem" aria-label={`${x.name}: ${unit ? unit(x.n) : x.n} (${Math.round((x.n / total) * 100)}%)`} {...bind(i)}
                        className={`h-full first:rounded-l-full last:rounded-r-full transition-opacity ${on != null && on !== i ? 'opacity-35' : ''}`}
                        style={{ flexGrow: x.n, flexBasis: 0, background: x.color }} />
                ))}
            </div>
            {/* `every`: each part named under the bar, side by side (for two or three parts) */}
            {every ? (
                <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[14px] max-sm:text-[13px]">
                    {items.map((x) => (
                        <span key={x.name} className="flex items-center gap-1.5 min-w-0">
                            <span className="w-2 h-2 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
                            <span className="truncate text-text-light font-medium">{x.name}</span>
                            <span className="tabular-nums text-text-subtle whitespace-nowrap">· {unit ? unit(x.n) : x.n} · {Math.round((x.n / total) * 100)}%</span>
                        </span>
                    ))}
                </div>
            ) : <ShareLine items={items} on={on ?? big} total={total} unit={unit} lead={on == null ? lead : ''} />}
        </div>
    );
};

/** a ring split into parts, the total in the middle (or the picked part's) */
export const ShareDonut: React.FC<{ items: SharePart[]; label: string; sub: (n: number) => string; unit?: (n: number) => string }> = ({ items: raw, label, sub, unit }) => {
    const items = sorted(raw);
    const { on, setOn, bind } = usePick();
    const total = items.reduce((t, x) => t + x.n, 0);
    if (!total) return null;
    const size = 148, r = 58, sw = 20, c = 2 * Math.PI * r;
    const gap = items.length > 1 ? 3 : 0;
    let at = 0;
    const mid = on == null ? total : items[on].n;
    return (
        <div className="flex flex-col items-center" onMouseLeave={() => setOn(null)}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${items.map((x) => `${x.name} ${x.n}`).join(', ')}`} className="shrink-0">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={sw} className="stroke-adm-hover" />
                <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
                    {items.map((x, i) => {
                        const share = x.n / total;
                        const len = Math.max(0, share * c - gap);
                        const el = <circle key={x.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={x.color} strokeWidth={on === i ? sw + 4 : sw}
                            strokeDasharray={`${len} ${c}`} strokeDashoffset={-at} {...bind(i)}
                            className={`cursor-pointer transition-opacity ${on != null && on !== i ? 'opacity-35' : ''}`} style={{ pointerEvents: 'stroke' }} />;
                        at += share * c;
                        return el;
                    })}
                </g>
                <text x={size / 2} y={size / 2 + 1} textAnchor="middle" className="fill-text-light" style={{ fontSize: 18, fontWeight: 700 }}>{mid}</text>
                <text x={size / 2} y={size / 2 + 18} textAnchor="middle" className="fill-text-subtle" style={{ fontSize: 11 }}>{sub(mid)}</text>
            </svg>
            <ShareLine items={items} on={on} total={total} unit={unit} />
        </div>
    );
};
