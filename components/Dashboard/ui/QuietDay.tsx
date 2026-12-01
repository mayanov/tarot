import React from 'react';

// Today with no sessions: instead of an empty hour grid, a small drawing (a crescent moon
// over a tarot card, a few stars) and a line or two of text. Drawn in lines in the admin's
// lilac, so it sits quietly in both light and dark mode.

const Spark: React.FC<{ x: number; y: number; r: number; o?: number }> = ({ x, y, r, o = 1 }) => (
    <path d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z`}
        fill="currentColor" opacity={o} />
);

export const QuietDayArt: React.FC<{ className?: string }> = ({ className = '' }) => (
    <svg viewBox="0 0 220 150" className={className} fill="none" aria-hidden="true">
        {/* the night: a soft round glow */}
        <circle cx="110" cy="78" r="62" fill="currentColor" opacity="0.07" />
        {/* the moon */}
        <path d="M146 30a26 26 0 1 0 20 44 21 21 0 1 1-20-44Z" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        {/* a card, face down, resting at a tilt */}
        <g transform="rotate(-9 96 92)">
            <rect x="72" y="58" width="48" height="72" rx="6" className="fill-surface-1" stroke="currentColor" strokeWidth="1.6" />
            <rect x="78" y="64" width="36" height="60" rx="3.5" stroke="currentColor" strokeWidth="1" opacity="0.5" />
            <circle cx="96" cy="94" r="9" stroke="currentColor" strokeWidth="1.2" opacity="0.8" />
            <path d="M96 80v-5M96 113v-5M82 94h-5M115 94h-5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
        </g>
        {/* a second card behind, just its edge */}
        <path d="M124 70l30 6-10 58-30-6" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.35" />
        {/* stars */}
        <Spark x={58} y={40} r={6} o={0.7} />
        <Spark x={178} y={98} r={5} o={0.55} />
        <Spark x={70} y={118} r={3.5} o={0.4} />
        <Spark x={120} y={22} r={3} o={0.45} />
        <circle cx="44" cy="80" r="1.6" fill="currentColor" opacity="0.4" />
        <circle cx="170" cy="40" r="1.4" fill="currentColor" opacity="0.4" />
        <circle cx="188" cy="64" r="1.2" fill="currentColor" opacity="0.3" />
        {/* the table */}
        <path d="M40 140h140" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="2 5" opacity="0.4" />
    </svg>
);

/** the panel's content on a day with no sessions */
export const QuietDay: React.FC<{ note?: React.ReactNode; next?: React.ReactNode }> = ({ note, next }) => (
    <div className="flex flex-col items-center text-center px-6 py-12 sm:py-16">
        <QuietDayArt className="w-48 sm:w-56 text-lilac" />
        <p className="mt-6 text-[17px] font-semibold text-text-light">No sessions today</p>
        {note && <p className="mt-1.5 max-w-xs text-[14px] leading-relaxed text-text-subtle">{note}</p>}
        {next && <p className="mt-5 rounded-full bg-adm-hover px-3.5 py-1.5 text-[13px] text-text-subtle">{next}</p>}
    </div>
);

export default QuietDay;
