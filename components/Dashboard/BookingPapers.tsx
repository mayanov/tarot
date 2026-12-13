import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Section } from './ui/Dialog';
import { SOFT_BTN, IconButton } from './ui/Button';
import { PaymentPill } from './lib/status';
import { openPaper } from './lib/nav';
import type { Booking } from '../../services/booking';
import {
    type Paper, type Bank, TYPE_WORD, TYPE_COLOR, loadPapersShared, papersOfBooking, paperState, fromBooking, nextFrom,
    totalOf, receivedOf, coveredOf, money, longDay, paperPdf, fileName,
} from './lib/papers';

// A booking's papers, in its details popup: the quotation, invoice and receipts made for it
// (from the booking, and the ones made from those), each to open or download, and the next
// one to make (Make quotation, Make invoice, Make receipt), which opens Quotes & invoices
// with it filled in. Uses the admin's one copy of the papers, so it adds no reads of its own.
// Nothing here changes the booking.

const BookingPapers: React.FC<{ b: Booking; onLeave: () => void }> = ({ b, onLeave }) => {
    const [all, setAll] = useState<Paper[] | null>(null);
    const [bank, setBank] = useState<Bank | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let off = false;
        loadPapersShared().then((r) => { if (!off) { setAll(r.papers); setBank(r.bank); } }).catch(() => { if (!off) setFailed(true); });
        return () => { off = true; };
    }, [b.id]);

    const go = (p: Paper) => { onLeave(); openPaper(p); };
    const download = async (x: Paper) => {
        const url = URL.createObjectURL(await paperPdf(x, x.no!, bank, all || []));
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName(x, x.no!) });
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };

    const mine = all ? papersOfBooking(b.id, all).sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || '')) : [];
    const quote = [...mine].reverse().find((x) => x.type === 'quotation');
    const invoice = [...mine].reverse().find((x) => x.type === 'invoice');
    const owing = invoice && all ? totalOf(invoice) - coveredOf(invoice, all) > 0 : false;

    // what to make next
    const make: { label: string; paper: () => Paper }[] = [];
    if (all) {
        if (!quote && !invoice) make.push({ label: 'Make quotation', paper: () => fromBooking(b, 'quotation') });
        if (!invoice) make.push({ label: 'Make invoice', paper: () => (quote ? nextFrom(quote, all) : fromBooking(b, 'invoice')) });
        if (invoice && owing) make.push({ label: 'Make receipt', paper: () => nextFrom(invoice, all) });
    }

    return (
        <Section title="Quotation, invoice & receipts">
            {failed ? <p className="text-sm text-text-subtle">Couldn’t load the papers just now.</p>
                : !all ? <p className="text-sm text-text-subtle">Loading…</p>
                : mine.length === 0 ? <p className="text-sm text-text-subtle">No quotation, invoice or receipt yet.</p>
                : (
                    <ul className="divide-y divide-adm-line">
                        {mine.map((x) => {
                            const st = paperState(x, all);
                            return (
                                <li key={x.id} className="flex items-center gap-3 py-2.5 first:pt-0 text-sm">
                                    <span aria-hidden className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: TYPE_COLOR[x.type] }} />
                                    <button type="button" onClick={() => go(x)} title="Open it" className="min-w-0 flex-1 text-left hover:text-lilac">
                                        <span className="block truncate text-text-light">{TYPE_WORD[x.type]} {x.no}</span>
                                        <span className="block truncate text-[12.5px] text-text-subtle">{longDay(x.issued)}</span>
                                    </button>
                                    <span className="tabular-nums font-semibold text-text-light whitespace-nowrap">{money(x.type === 'receipt' ? receivedOf(x) : totalOf(x), x.currency)}</span>
                                    {st !== 'none' && <PaymentPill paid={st === 'paid'} dp={st === 'dp'} />}
                                    <IconButton onClick={() => download(x)} aria-label={`Download ${TYPE_WORD[x.type].toLowerCase()} ${x.no}`} title="Download PDF"><Download size={15} /></IconButton>
                                </li>
                            );
                        })}
                    </ul>
                )}
            {make.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {make.map((m) => <button key={m.label} type="button" className={SOFT_BTN} onClick={() => go(m.paper())}>{m.label}</button>)}
                </div>
            )}
        </Section>
    );
};

export default BookingPapers;
