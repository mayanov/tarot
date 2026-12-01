import React from 'react';
import PageHeader from './ui/PageHeader';
import { RULE_GROUPS } from './lib/orderRules';

// Order rules: what happens to bookings by itself (cancelling unpaid ones, marking sessions
// done, the emails) and what waits for Mayanov, in one place to look it up. The same rules
// show inside a booking's popup where they apply to it (lib/orderRules bookingRules).

const OrderRulesView: React.FC = () => (
    <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
        <PageHeader title="Order rules" tone="admin"
            note="What the site does to bookings by itself, and what it leaves for you. Each booking's popup also shows the rules that apply to it." />
        <div className="grid gap-4 xl:grid-cols-2 items-start">
            {RULE_GROUPS.map((g) => (
                <section key={g.title} className="rounded-2xl bg-surface-1 p-4 sm:p-5">
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-subtle">{g.title}</h2>
                    <ul className="mt-2 divide-y divide-adm-line">
                        {g.rules.map((r) => (
                            <li key={r.head} className="py-3">
                                <p className="text-[15px] font-semibold text-text-light">{r.head}</p>
                                <p className="mt-0.5 text-[13.5px] leading-relaxed text-text-subtle">{r.body}</p>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    </div>
);

export default OrderRulesView;
