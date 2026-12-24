import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Section } from './ui/Dialog';
import { SOFT_BTN, IconButton } from './ui/Button';
import { openPaper } from './lib/nav';
import type { Booking } from '../../services/booking';
import {
    type Paper, type Bank, TYPE_WORD, loadPapersShared, papersOfBooking, paperState, fromBooking, nextFrom,
    totalOf, receivedOf, coveredOf, money, longDay, paperPdf, fileName,
} from './lib/papers';

// A booking's papers, in its details popup: the quotation, invoice and receipts made for it
// (from the booking, and the ones made from those), each to open or download, and the next
// one to make in its own row (Make invoice, Make receipt), which opens Quotes & invoices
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
    const makeQuote = all && !quote && !invoice ? () => go(fromBooking(b, 'quotation')) : null;
    const makeInvoice = all && !invoice ? () => go(quote ? nextFrom(quote, all) : fromBooking(b, 'invoice')) : null;
    const makeReceipt = all && invoice && owing ? () => go(nextFrom(invoice, all)) : null;

    // the papers in their order, quotation → invoice → receipts, one row each in the same
    // columns (what it is and its date · the amount · where it stands · open and download);
    // a step not made yet is a quiet row with its Make button in the same place. They share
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
    const todo = (label: string, make: (() => void) | null, note: string) => (
        <li key={label} className={`${COLS} py-2.5`}>
            <span className="min-w-0">
                <span className="block text-[14px] text-text-subtle">{label}</span>
                <span className="block text-[12.5px] text-text-subtle/70">{note}</span>
            </span>
            <span />
            <span className="col-span-2 flex justify-end">
                {make && <button type="button" className={`${SOFT_BTN} !h-8 !px-3 !text-[13px]`} onClick={make}>Make {label.toLowerCase()}</button>}
            </span>
        </li>
    );

    return (
        <Section title={no ? `Papers · ${no}` : 'Papers'}>
            {failed ? <p className="text-sm text-text-subtle">Couldn’t load the papers just now.</p>
                : !all ? <p className="text-sm text-text-subtle">Loading…</p>
                : (
                    <ul className="divide-y divide-adm-line -mt-1">
                        {quote ? row(quote) : !invoice && todo('Quotation', makeQuote, 'Not made yet')}
                        {invoice ? row(invoice) : todo('Invoice', makeInvoice, 'Not made yet')}
                        {receipts.map(row)}
                        {invoice && (makeReceipt || !receipts.length) && todo('Receipt', makeReceipt, receipts.length ? 'For the rest of the payment' : 'Not made yet')}
                    </ul>
                )}
        </Section>
    );
};

export default BookingPapers;
