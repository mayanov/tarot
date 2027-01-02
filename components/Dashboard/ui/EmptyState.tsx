import React from 'react';

// The admin's empty states: a small line drawing in lilac (the same hand as Today's quiet
// day), a short title and a line under it. One drawing per kind of emptiness:
//   moon    no sessions (a crescent over a face-down card)
//   done    all done / caught up (a card with a tick, sparks around it)
//   box     nothing here yet (an open, empty box)
//   search  nothing matches (a lens over a card)
//   coins   no money in this range (a small stack of coins, a star on the loose one)
//   bell    nothing new (a quiet bell)
// Sizes: 'sm' inside a column or a card, 'md' a panel, 'lg' a whole page's worth.

export type EmptyKind = 'moon' | 'done' | 'box' | 'search' | 'coins' | 'bell';

const Spark: React.FC<{ x: number; y: number; r: number; o?: number }> = ({ x, y, r, o = 1 }) => (
    <path d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z`}
        fill="currentColor" opacity={o} />
);
const Dot: React.FC<{ x: number; y: number; r?: number; o?: number }> = ({ x, y, r = 1.5, o = 0.4 }) => (
    <circle cx={x} cy={y} r={r} fill="currentColor" opacity={o} />
);
const line = { stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const thin = { ...line, strokeWidth: 1.2 };

const ART: Record<EmptyKind, React.ReactNode> = {
    moon: <>
        <path d="M146 30a26 26 0 1 0 20 44 21 21 0 1 1-20-44Z" fill="currentColor" fillOpacity="0.16" {...line} />
        <g transform="rotate(-9 96 92)">
            <rect x="72" y="58" width="48" height="72" rx="6" className="fill-surface-1" {...line} />
            <rect x="78" y="64" width="36" height="60" rx="3.5" {...thin} strokeWidth={1} opacity="0.5" />
            <circle cx="96" cy="94" r="9" {...thin} opacity="0.8" />
            <path d="M96 80v-5M96 113v-5M82 94h-5M115 94h-5" {...thin} opacity="0.8" />
        </g>
        <path d="M124 70l30 6-10 58-30-6" {...thin} opacity="0.35" />
        <Spark x={58} y={40} r={6} o={0.7} /><Spark x={178} y={98} r={5} o={0.55} /><Spark x={70} y={118} r={3.5} o={0.4} /><Spark x={120} y={22} r={3} o={0.45} />
        <Dot x={44} y={80} /><Dot x={170} y={40} r={1.4} /><Dot x={188} y={64} r={1.2} o={0.3} />
    </>,
    done: <>
        <g transform="rotate(6 110 84)">
            <rect x="84" y="44" width="52" height="78" rx="6" className="fill-surface-1" {...line} />
            <rect x="90" y="50" width="40" height="66" rx="3.5" {...thin} strokeWidth={1} opacity="0.5" />
            <circle cx="110" cy="83" r="15" fill="currentColor" fillOpacity="0.16" {...line} />
            <path d="M103 83.5l5 5 9.5-10" {...line} strokeWidth={2} />
        </g>
        <Spark x={62} y={52} r={7} o={0.7} /><Spark x={160} y={40} r={5} o={0.55} /><Spark x={166} y={110} r={4} o={0.45} /><Spark x={56} y={112} r={3.5} o={0.4} />
        <Dot x={74} y={30} /><Dot x={182} y={76} r={1.3} /><Dot x={44} y={84} r={1.2} o={0.3} />
    </>,
    box: <>
        <path d="M70 76l40-16 40 16-40 16z" fill="currentColor" fillOpacity="0.12" {...line} />
        <path d="M70 76v40l40 16 40-16V76" className="fill-surface-1" {...line} />
        <path d="M110 92v40" {...thin} opacity="0.6" />
        <path d="M70 76l-14 14 40 16 14-14M150 76l14 14-40 16-14-14" className="fill-surface-1" {...line} />
        <path d="M100 42c4 6 4 10 0 16M120 36c4 7 4 12 0 20" {...thin} opacity="0.45" strokeDasharray="2 4" />
        <Spark x={58} y={44} r={5} o={0.55} /><Spark x={170} y={50} r={6} o={0.65} />
        <Dot x={150} y={30} /><Dot x={48} y={70} r={1.3} o={0.3} />
    </>,
    search: <>
        <g transform="rotate(-8 92 86)">
            <rect x="66" y="48" width="50" height="76" rx="6" className="fill-surface-1" {...line} />
            <path d="M76 66h30M76 76h22M76 86h26" {...thin} opacity="0.45" />
        </g>
        <circle cx="124" cy="78" r="22" fill="currentColor" fillOpacity="0.1" {...line} />
        <path d="M140 94l18 18" {...line} strokeWidth={4} />
        <path d="M116 72q4-6 12-6" {...thin} opacity="0.5" />
        <Spark x={170} y={50} r={5} o={0.55} /><Spark x={54} y={46} r={4} o={0.45} />
        <Dot x={176} y={84} r={1.3} /><Dot x={48} y={100} r={1.2} o={0.3} />
    </>,
    coins: <>
        {[0, 1, 2].map((i) => (
            <g key={i}>
                <ellipse cx="96" cy={112 - i * 14} rx="26" ry="8" className="fill-surface-1" {...line} />
                <path d={`M70 ${112 - i * 14}v6c0 4.4 11.6 8 26 8s26-3.6 26-8v-6`} className="fill-surface-1" {...line} />
            </g>
        ))}
        <ellipse cx="96" cy="84" rx="26" ry="8" fill="currentColor" fillOpacity="0.14" {...line} />
        <circle cx="146" cy="70" r="16" fill="currentColor" fillOpacity="0.12" {...line} />
        <circle cx="146" cy="70" r="11" {...thin} opacity="0.5" />
        <Spark x={146} y={70} r={6} o={0.85} />
        <Spark x={60} y={56} r={5} o={0.55} /><Spark x={172} y={104} r={4} o={0.45} />
        <Dot x={128} y={40} /><Dot x={52} y={96} r={1.2} o={0.3} />
    </>,
    bell: <>
        <path d="M110 44c-16 0-26 12-26 28v18l-8 12h68l-8-12V72c0-16-10-28-26-28Z" fill="currentColor" fillOpacity="0.12" {...line} />
        <path d="M102 108a8 8 0 0 0 16 0" {...line} />
        <path d="M110 38v6" {...line} />
        <path d="M150 52q8 0 12-6M152 64q10 0 16-6" {...thin} opacity="0.4" strokeDasharray="2 4" />
        <Spark x={62} y={52} r={5} o={0.55} /><Spark x={164} y={96} r={4} o={0.45} />
        <Dot x={74} y={30} /><Dot x={56} y={96} r={1.2} o={0.3} />
    </>,
};

export const EmptyArt: React.FC<{ kind: EmptyKind; className?: string }> = ({ kind, className = '' }) => (
    <svg viewBox="0 0 220 150" className={className} fill="none" aria-hidden="true">
        <circle cx="110" cy="80" r="60" fill="currentColor" opacity="0.07" />
        {ART[kind]}
        <path d="M44 140h132" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="2 5" opacity="0.4" />
    </svg>
);

const SIZE = {
    sm: { pad: 'px-4 py-8', art: 'w-32', gap: 'mt-3', title: 'text-[14px] max-sm:text-[13px]', note: 'text-[12.5px] max-sm:text-[12px]' },
    md: { pad: 'px-6 py-10', art: 'w-40 sm:w-44', gap: 'mt-4', title: 'text-[14px] max-sm:text-[13px]', note: 'text-[14px] max-sm:text-[13px]' },
    lg: { pad: 'px-6 py-12 sm:py-16', art: 'w-48 sm:w-56', gap: 'mt-6', title: 'text-[18px] max-sm:text-[15px]', note: 'text-[14px] max-sm:text-[13px]' },
};

export const EmptyState: React.FC<{
    art: EmptyKind;
    title: React.ReactNode;
    note?: React.ReactNode;
    /** something under the text: a pill, a button */
    extra?: React.ReactNode;
    size?: keyof typeof SIZE;
    className?: string;
}> = ({ art, title, note, extra, size = 'md', className = '' }) => {
    const s = SIZE[size];
    return (
        <div className={`flex flex-col items-center text-center ${s.pad} ${className}`}>
            <EmptyArt kind={art} className={`${s.art} text-lilac`} />
            <p className={`${s.gap} ${s.title} font-semibold text-text-light`}>{title}</p>
            {note && <p className={`mt-1 max-w-xs ${s.note} leading-relaxed text-text-subtle`}>{note}</p>}
            {extra && <div className="mt-4">{extra}</div>}
        </div>
    );
};

export default EmptyState;
