import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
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

    // as the board "Booking detail, documents": a box titled Documents with "+ Make ▾" (the
    // same 3 choices every time, each filled in from the paper before it when there is one,
    // else from the booking), then only the documents that exist, one row each: what it is,
    // its date, the amount and Download. Click a row to open it.
    const makeItems: RowMenuItem[] = all ? [
        { label: 'Quotation', onSelect: () => go(fromBooking(b, 'quotation')) },
        { label: 'Invoice', onSelect: () => go(quote ? nextFrom(quote, all) : fromBooking(b, 'invoice')) },
        { label: 'Receipt', onSelect: () => go(invoice ? nextFrom(invoice, all) : fromBooking(b, 'receipt')) },
    ] : [];
    const receipts = mine.filter((x) => x.type === 'receipt');
    const name = (x: Paper) => {
        if (x.type !== 'receipt') return TYPE_WORD[x.type];
        if (paperState(x, all || []) === 'dp') return 'Receipt, down payment';
        return receipts.length > 1 || (x.paidBefore || 0) > 0 ? 'Receipt, final payment' : 'Receipt, full payment';
    };
    const ordered = [quote, invoice, ...receipts].filter(Boolean) as Paper[];

    return (
        <div className="px-5 sm:px-6 pb-4">
            <div className="rounded-[14px] border border-adm-line-2 px-[18px] pt-2.5 pb-1.5">
                <div className="flex items-center justify-between h-6">
                    <span className="text-[12px] font-semibold text-text-subtle">Documents</span>
                    {all && <RowMenu label="Make a document" trigger={<>+ Make <ChevronDown size={13} /></>} items={makeItems} />}
                </div>
                {failed ? <p className="py-2 text-[13.5px] text-text-subtle">Couldn’t load the documents just now.</p>
                    : !all ? <p className="py-2 text-[13.5px] text-text-subtle">Loading…</p>
                    : ordered.length > 0 && <div className="divide-y divide-adm-line">{ordered.map((x) => (
                        <div key={x.id} role="button" tabIndex={0} onClick={() => go(x)} onKeyDown={(e) => { if (e.key === 'Enter') go(x); }} title="Open it"
                            className="grid grid-cols-[minmax(0,1fr)_120px_140px_96px] items-center h-[46px] text-[14px] text-text-light tabular-nums cursor-pointer hover:text-lilac">
                            <span className="truncate">{name(x)}</span>
                            <span className="whitespace-nowrap">{longDay(x.issued)}</span>
                            <span className="whitespace-nowrap text-right pr-5">{money(x.type === 'receipt' ? receivedOf(x) : totalOf(x), x.currency)}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); download(x); }} aria-label={`Download ${TYPE_WORD[x.type].toLowerCase()} ${x.no}`}
                                className="w-full h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-[13px] font-semibold text-text-light hover:bg-adm-hover">Download</button>
                        </div>
                    ))}</div>}
            </div>
        </div>
    );
};

export default BookingPapers;
