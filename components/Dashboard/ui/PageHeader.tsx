import React from 'react';
import { RefreshCcw, Info } from 'lucide-react';
import { IconButton } from './Button';
import { Tooltip } from './Tooltip';
import { TONE, type Tone } from '../lib/sections';
import { PhoneBar } from './PhoneBar';

// Standard page header (on a phone: a smaller title on one line, the page's button beside it,
// no ⓘ or refresh, as the board 'Admin on mobile'): the title alone (no line above it), an optional ⓘ beside it with
// the finer print in a tooltip (on hover, focus or a tap), and refresh + extra actions on the right.
interface Props {
    title: string;
    note?: React.ReactNode;     // the finer print, behind the ⓘ
    info?: React.ReactNode;     // in place of the ⓘ's tooltip: the page's own ⓘ (a panel)
    tone?: Tone;
    onRefresh?: () => void;
    refreshing?: boolean;
    children?: React.ReactNode; // extra actions on the right (before refresh)
}

// two loose, blurred blots of colour behind the title, like a watercolour wash
export const TitleWash: React.FC<{ tone: Tone }> = ({ tone }) => (
    <span aria-hidden className="pointer-events-none absolute -z-10 -top-5 left-0 h-24 w-60 sm:w-72">
        <span className={`absolute inset-0 rounded-[60%_40%_55%_45%] blur-2xl ${TONE[tone].wash}`} />
        <span className={`absolute left-1/3 top-6 h-16 w-36 sm:w-48 rounded-[45%_55%_40%_60%] blur-2xl ${TONE[tone].wash2}`} />
    </span>
);

// (tone is kept for callers; the plum menu already says where a page belongs)
const PageHeader: React.FC<Props> = ({ title, note, info, onRefresh, refreshing, children }) => {
    return (
        <>
        {/* on a phone: the name and the page's buttons go up into the dark bar (the board 'Admin on mobile', compact) */}
        <PhoneBar title={title}>{children}</PhoneBar>
        <div className="flex flex-row justify-between items-center sm:items-end gap-4 max-sm:hidden">
            <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                    <h1 className="text-[26px] max-sm:text-[20px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light max-sm:truncate">{title}</h1>
                    {info && <span className="max-sm:hidden inline-flex">{info}</span>}
                    {note && (
                        <span className="max-sm:hidden inline-flex"><Tooltip text={note} align="start" size="wide" label="More about this page">
                            <span className="p-1 rounded-full text-text-subtle hover:text-text-light transition-colors"><Info size={16} /></span>
                        </Tooltip></span>
                    )}
                </div>
            </div>
            {(children || onRefresh) && (
                <div className="flex items-center gap-2 shrink-0 whitespace-nowrap max-sm:[&>button]:w-11 max-sm:[&>button]:px-0 max-sm:[&>div>button]:w-11 max-sm:[&>div>button]:px-0">
                    {children}
                    {onRefresh && (
                        <IconButton onClick={onRefresh} title="Refresh" aria-label="Refresh" className="max-sm:hidden">
                            <RefreshCcw size={16} className={refreshing ? 'animate-spin' : ''} />
                        </IconButton>
                    )}
                </div>
            )}
        </div>
        </>
    );
};

export default PageHeader;
