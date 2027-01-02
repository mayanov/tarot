import React from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import type { DailyVisit } from '../../services/mockAnalytics';
import { fmtDate } from './lib/format';

// Site visits' traffic chart, on its own so the chart library only loads with it.

/** a day on the visits chart, however it arrives ("Dec 25", "20261225", "2026-12-25"): "25 Dec" */
const chartDay = (v: string) => {
    const t = String(v), iso = /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t;
    if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return fmtDate(iso).split(' ').slice(0, 2).join(' ');
    return t.replace(/^([A-Z][a-z]{2}) 0?(\d{1,2})$/, '$2 $1');
};

const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
        // Calculate Total
        const total = payload.reduce((sum: number, entry: any) => sum + (entry.value || 0), 0);

        return (
            <div className="bg-surface-1 border border-adm-line-2 p-4 rounded-xl shadow-xl">
                <p className="text-text-subtle text-[12.5px] max-sm:text-[12px] font-semibold mb-3">{chartDay(label)}</p>
                <div className="space-y-2">
                    {payload.slice(0).reverse().map((entry: any, index: number) => (
                        <div key={index} className="flex items-center justify-between gap-6 text-sm">
                            <div className="flex items-center gap-2">
                                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                                <span className="text-text-subtle">{entry.name}</span>
                            </div>
                            <span className="font-bold text-text-light tabular-nums">{entry.value}</span>
                        </div>
                    ))}
                    <div className="pt-2 border-t border-adm-line-2 flex justify-between items-center gap-6 mt-2">
                        <span className="text-lilac font-semibold text-[12.5px] max-sm:text-[12px]">Total visits</span>
                        <span className="text-lilac font-bold text-[18px] max-sm:text-[16px] tabular-nums">{total}</span>
                    </div>
                </div>
            </div>
        );
    }
    return null;
};

const VisitsChart: React.FC<{ days?: DailyVisit[]; colors: { id: string; global: string } }> = ({ days, colors }) => (
    <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={days} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
                <linearGradient id="colorID" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.id} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={colors.id} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorGlobal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.global} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={colors.global} stopOpacity={0} />
                </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.18)" vertical={false} />
            <XAxis
                dataKey="date"
                tickFormatter={chartDay}
                stroke="#8A879360"
                tick={{ fill: 'var(--adm-axis)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
                dy={10}
            />
            <YAxis
                stroke="#8A879360"
                tick={{ fill: 'var(--adm-axis)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
                type="monotone"
                dataKey="visitsID"
                name="Indonesia"
                stroke={colors.id}
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorID)"
                animationDuration={1500}
            />
            <Area
                type="monotone"
                dataKey="visitsGlobal"
                name="Other countries"
                stroke={colors.global}
                strokeWidth={2}
                strokeDasharray="5 4"
                fillOpacity={1}
                fill="url(#colorGlobal)"
                animationDuration={1500}
            />
        </AreaChart>
    </ResponsiveContainer>
);

export default VisitsChart;
