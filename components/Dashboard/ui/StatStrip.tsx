import React from 'react';

// A row of figures in one panel, split by hairlines instead of a box each. A figure can
// have a line per currency (rupiah over dollars, never added together), each with a small
// note beside it (a change, a date), and a quiet line under it. On a wide screen the
// currencies sit side by side, split by a hairline, each note under its figure.
export interface Stat {
    label: string;
    lines: { key: string; value: string; note?: React.ReactNode }[];
    foot?: string;
}

const StatStrip: React.FC<{ stats: Stat[]; layout: 'three' | 'four' }> = ({ stats, layout }) => (
    <div className={`grid border-y border-adm-line max-sm:bg-surface-1 max-sm:border-t-0 ${layout === 'three' ? 'grid-cols-3 [&>*+*]:border-l' : 'grid-cols-2 lg:grid-cols-4 [&>*:nth-child(even)]:border-l lg:[&>*+*]:border-l max-lg:[&>*:nth-child(n+3)]:border-t'} [&>*]:border-adm-line`}>
        {stats.map((s) => (
            <div key={s.label} className="min-w-0 px-3 py-4 sm:px-5 sm:first:pl-0 max-sm:pl-4 max-sm:pr-1 max-sm:py-[7px]">
                <div className="text-[12.5px] max-sm:text-[12.5px] text-text-subtle truncate">{s.label}</div>
                <div className="mt-2 max-sm:mt-0.5 space-y-1 xl:space-y-0 xl:flex xl:gap-5 xl:[&>*+*]:border-l xl:[&>*+*]:border-adm-line xl:[&>*+*]:pl-5">
                    {s.lines.map((l) => (
                        // the note goes under the figure when there's no room beside it
                        <div key={l.key} className="flex flex-wrap items-baseline gap-x-2 xl:flex-col xl:items-start xl:gap-0.5 min-w-0">
                            <span className="text-[16px] max-sm:text-[14px] sm:text-[26px] font-bold tracking-[-0.02em] text-text-light tabular-nums whitespace-nowrap leading-tight">{l.value}</span>
                            {l.note && <span className="text-[11px] max-sm:text-[12px] text-text-subtle whitespace-nowrap">{l.note}</span>}
                        </div>
                    ))}
                </div>
                {s.foot && <div className="mt-1 text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle truncate">{s.foot}</div>}
            </div>
        ))}
    </div>
);

export default StatStrip;
