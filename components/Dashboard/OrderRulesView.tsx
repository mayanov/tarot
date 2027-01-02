import React from 'react';
import { ArrowRight, ArrowDown } from 'lucide-react';
import PageHeader from './ui/PageHeader';
import { RULE_GROUPS } from './lib/orderRules';

// Order rules: what happens to bookings by itself (cancelling unpaid ones, marking sessions
// done, the emails) and what waits for Mayanov, in one place to look it up. On top, the
// same rules as one simple flow (the "Order rules as a flow chart" board): four steps, only
// step 2 goes two ways; two notes for what happens before the day; four plain facts. The
// written rules stay below. A booking's popup shows the ones that apply to it
// (lib/orderRules bookingRules).

type Kind = 'auto' | 'you' | 'paid' | 'cancel' | 'ask';
const BOX: Record<Kind, string> = {
    auto: 'bg-adm-hover border-transparent',
    you: 'bg-surface-1 border-lilac',
    paid: 'bg-sage/15 border-sage',
    cancel: 'bg-red-500/10 border-transparent',
    ask: 'bg-surface-1 border-dashed border-adm-line-3',
};
const TITLE: Record<Kind, string> = { auto: 'text-text-light', you: 'text-text-light', paid: 'text-sage', cancel: 'due-late-text', ask: 'text-text-light' };

/** a step on the main line, with its arrow to the next one */
const StepBox: React.FC<{ n: number; title: string; sub?: React.ReactNode; kind: Kind; arrow?: string; noDown?: boolean; className?: string }> = ({ n, title, sub, kind, arrow, noDown, className = '' }) => (
    <div className={`relative ${className}`}>
        <div className={`lg:h-full rounded-2xl border-[1.5px] px-5 py-4 ${BOX[kind]}`}>
            <div className="text-[12.5px] max-sm:text-[12px] font-semibold text-text-subtle">Step {n}</div>
            <div className={`mt-0.5 text-[20px] max-sm:text-[17px] font-bold leading-tight ${TITLE[kind]}`}>{title}</div>
            {sub && <div className="mt-1.5 text-[14px] max-sm:text-[13px] leading-snug text-text-subtle">{sub}</div>}
        </div>
        {arrow !== undefined && (
            <>
                {/* across on a wide screen, down on a narrow one */}
                <span aria-hidden className="hidden lg:flex absolute top-1/2 -right-[2.1rem] -translate-y-1/2 w-8 flex-col items-center text-text-subtle">
                    {arrow && <span className="text-[12px] font-semibold text-sage leading-none mb-0.5">{arrow}</span>}
                    <ArrowRight size={18} />
                </span>
                {!noDown && <span aria-hidden className="lg:hidden flex justify-center py-1.5 text-text-subtle"><ArrowDown size={18} /></span>}
            </>
        )}
    </div>
);

const Branch: React.FC<{ title: string; kind: Kind; children: React.ReactNode; className?: string }> = ({ title, kind, children, className = '' }) => (
    <div className={`rounded-2xl border-[1.5px] px-5 py-4 ${BOX[kind]} ${className}`}>
        <div className={`text-[16px] max-sm:text-[14px] font-bold leading-snug ${TITLE[kind]}`}>{title}</div>
        <p className="mt-1.5 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">{children}</p>
    </div>
);

const Note: React.FC<{ title: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, children, className = '' }) => (
    <div className={`border-l-[3px] border-adm-line-2 pl-4 py-1 ${className}`}>
        <div className="text-[16px] max-sm:text-[14px] font-bold text-text-light">{title}</div>
        <p className="mt-1.5 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">{children}</p>
    </div>
);

const KEY: [Kind, string][] = [['auto', 'By itself'], ['you', 'You do it'], ['paid', 'Paid'], ['cancel', 'Cancelled']];

const FACTS: [string, string][] = [
    ['Breaks', '15 minutes free after each Call, and 1 hour before and 30 minutes after a Meetup or an Event for travel.'],
    ['Open hours', 'People can book from 11:00 to 19:30 (Jakarta), and every session ends by 20:00.'],
    ['Your Google Calendar', 'If you are busy there, that time can’t be booked.'],
    ['Not paid', 'Indonesian bookings and ones you add never cancel or finish by themselves: you decide. Global ones cancel after 1 hour.'],
];

const Flow: React.FC = () => (
    <section className="rounded-2xl bg-surface-1 p-4 sm:p-6" aria-label="Order rules as a flow">
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] max-sm:text-[12px] text-text-subtle">
            {KEY.map(([k, label]) => (
                <span key={k} className="inline-flex items-center gap-2"><span aria-hidden className={`w-4 h-3 rounded border-[1.5px] ${BOX[k]}`} />{label}</span>
            ))}
        </div>

        {/* one line on a wide screen (two rows: the steps, then what hangs under them); a
            single column in step order on a narrow one */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-4 lg:gap-x-10 lg:gap-y-0">
            <StepBox n={1} title="Someone books" sub="the time is held for them" kind="auto" arrow="" className="lg:col-start-1 lg:row-start-1" />
            <StepBox n={2} title="Paid?" kind="ask" arrow="yes" noDown className="lg:col-start-2 lg:row-start-1" />
            <div className="lg:col-start-1 lg:col-span-2 lg:row-start-2 lg:mt-3">
                <div className="flex items-center justify-center gap-1.5 py-2 text-[13px] max-sm:text-[12px] font-semibold due-late-text"><ArrowDown size={16} aria-hidden />not yet</div>
                <div className="grid gap-3 sm:grid-cols-2 lg:gap-6">
                    <Branch title="Global: 1 hour to pay" kind="cancel">or it cancels itself and the time is free again. Mark it paid later and it comes back.</Branch>
                    <Branch title="Indonesian, or added by you" kind="you">waits for you to mark it paid (or cancel it). Never cancels itself.</Branch>
                </div>
                <span aria-hidden className="lg:hidden flex justify-center py-1.5 text-text-subtle"><ArrowDown size={18} /></span>
            </div>
            <StepBox n={3} title="Confirmed" sub="the time is theirs" kind="paid" arrow="" className="lg:col-start-3 lg:row-start-1" />
            <StepBox n={4} title="Done" sub={<>sessions: by itself, 30 min after<br />readings: when you mark it sent</>} kind="auto" className="lg:col-start-4 lg:row-start-1" />
            <div className="mt-4 lg:mt-[3.25rem] lg:col-start-3 lg:col-span-2 lg:row-start-2 grid gap-4 sm:grid-cols-2 lg:gap-6 content-start">
                <Note title={<>Sessions <span className="font-medium text-text-subtle">· Call, Meetup</span></>}>The Meet link and email reminders go out by themselves.</Note>
                <Note title="Readings">Send within 24 h (New Year Reading: 2 working days, Chat: 6 h). You get a heads-up 5 h before (Chat: 2 h).</Note>
            </div>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {FACTS.map(([t, body]) => (
                <div key={t} className="border-t border-adm-line pt-3">
                    <div className="text-[14px] max-sm:text-[13px] font-bold text-text-light">{t}</div>
                    <p className="mt-1 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">{body}</p>
                </div>
            ))}
        </div>
    </section>
);

const OrderRulesView: React.FC = () => (
    <div className="space-y-5 pt-20 lg:pt-8 max-sm:pt-[44px] p-4 md:px-8">
        <PageHeader title="Order rules" tone="admin"
            note="What the site does to bookings by itself, and what it leaves for you. Each booking's popup also shows the rules that apply to it." />
        <Flow />
        <h2 className="pt-3 text-[18px] max-sm:text-[16px] font-bold text-text-light">Every rule, written out</h2>
        <div className="grid gap-4 xl:grid-cols-2 items-start">
            {RULE_GROUPS.map((g) => (
                <section key={g.title} className="rounded-2xl bg-surface-1 p-4 sm:p-5">
                    <h3 className="text-[15px] max-sm:text-[14px] font-bold text-text-light">{g.title}</h3>
                    <ul className="mt-2 divide-y divide-adm-line">
                        {g.rules.map((r) => (
                            <li key={r.head} className="py-3">
                                <p className="text-[14px] max-sm:text-[13px] font-semibold text-text-light">{r.head}</p>
                                <p className="mt-0.5 text-[14px] max-sm:text-[13px] leading-relaxed text-text-subtle">{r.body}</p>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    </div>
);

export default OrderRulesView;
