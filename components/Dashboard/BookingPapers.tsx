import React, { useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { Section } from './ui/Dialog';
import { IconButton } from './ui/Button';
import { RowMenu, type RowMenuItem } from './ui/RowMenu';
import { openPaper } from './lib/nav';
import type { Booking } from '../../services/booking';
import {
    type Paper, type Bank, TYPE_WORD, loadPapersShared, papersOfBooking, paperState, fromBooking, nextFrom,
    totalOf, receivedOf, coveredOf, money, longDay, paperPdf, fileName,
} from './lib/papers';

// A booking's papers, in its details popup: the quotation, invoice and receipts made for it
// (from the booking, and the ones made from those), each to open or download, and the next
// one to make from "+ Make" in the heading (quotation, invoice or receipt), which opens Quotes & invoices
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

    // "+ Make" in the heading: any of the three, each made from the paper before it when
    // there is one (an invoice from the quotation, a receipt from the invoice), else from the
    // booking; the one that comes next is marked "next"
    const nextType = !quote && !invoice ? 'quotation' : !invoice ? 'invoice' : owing ? 'receipt' : null;
    const makeItems: RowMenuItem[] = all ? [
        { label: 'Quotation', hint: nextType === 'quotation' ? 'next' : quote ? 'made' : undefined, onSelect: () => go(fromBooking(b, 'quotation')) },
        { label: 'Invoice', hint: nextType === 'invoice' ? 'next' : invoice ? 'made' : undefined, onSelect: () => go(quote ? nextFrom(quote, all) : fromBooking(b, 'invoice')) },
        { label: 'Receipt', hint: nextType === 'receipt' ? 'next' : invoice && !owing ? 'all paid' : undefined, onSelect: () => go(invoice ? nextFrom(invoice, all) : fromBooking(b, 'receipt')) },
    ] : [];

    // the papers in their order, quotation → invoice → receipts, one row each in the same
    // columns (what it is and its date · the amount · where it stands · open and download);
    // "+ Make" in the heading makes any of them. They share
    // one number, so it's shown once, in the heading.
    const receipts = mine.filter((x) => x.type === 'receipt');
    const no = (invoice || quote || receipts[0])?.no;
    const stand = (x: Paper): { word: string; tone: string } => {
        const st = paperState(x, all || []);
        if (x.type === 'quotation') return { word: invoice ? 'Accepted' : 'Sent', tone: 'text-text-subtle' };
        if (x.type === 'receipt') return { word: st === 'paid' ? 'In full' : 'Deposit', tone: 'text-text-subtle' };
        if (st === 'paid') return { word: 'Paid', tone: 'text-sage' };
        const left = totalOf(x) - coveredOf(x, all || []);
        return { word: st === 'dp' ? `${money(left, x.currency)} left` : 'Not paid', tone: 'due-soon-text' };
    };
    const COLS = 'grid grid-cols-[minmax(0,1fr)_auto_116px_64px] items-center gap-x-4';
    const row = (x: Paper) => {
        const sd = stand(x);
        return (
            <li key={x.id} className={`${COLS} py-2.5`}>
                <button type="button" onClick={() => go(x)} title="Open it" className="min-w-0 text-left group">
                    <span className="block text-[14px] font-semibold text-text-light group-hover:text-lilac">{TYPE_WORD[x.type]}</span>
                    <span className="block truncate text-[12.5px] text-text-subtle">{longDay(x.issued)}{x.type === 'receipt' && x.method ? ` · ${x.method}` : ''}</span>
                </button>
                <span className="text-right tabular-nums text-[14px] text-text-light whitespace-nowrap">{money(x.type === 'receipt' ? receivedOf(x) : totalOf(x), x.currency)}</span>
                <span className={`text-[13px] font-medium whitespace-nowrap ${sd.tone}`}>{sd.word}</span>
                <span className="flex justify-end gap-1">
                    <IconButton onClick={() => download(x)} aria-label={`Download ${TYPE_WORD[x.type].toLowerCase()} ${x.no}`} title="Download PDF"><Download size={15} /></IconButton>
                </span>
            </li>
        );
    };
    return (
        <Section title={no ? `Papers · ${no}` : 'Papers'} aside={all && (
            <RowMenu label="Make a paper" trigger={<><Plus size={14} />Make</>} items={makeItems} />
        )}>
            {failed ? <p className="text-sm text-text-subtle">Couldn’t load the papers just now.</p>
                : !all ? <p className="text-sm text-text-subtle">Loading…</p>
                : !mine.length ? <p className="text-[13.5px] text-text-subtle">None yet.</p>
                : (
                    <ul className="divide-y divide-adm-line -mt-1">
                        {quote && row(quote)}
                        {invoice && row(invoice)}
                        {receipts.map(row)}
                    </ul>
                )}
        </Section>
    );
};

export default BookingPapers;
